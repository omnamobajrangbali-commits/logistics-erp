"use strict";

/**
 * Live India PIN-Code Auto-Fetch & Single Geography Root (PIN-01) Service.
 *
 * 5-Layer Free No-Key Fallback Chain (all external calls strictly server-side, 5000ms timeout):
 *   Layer 1: PostgreSQL PIN-01 Cache (erp_std_master_records, instant offline reuse)
 *   Layer 2: India Post Community JSON (https://api.postalpincode.in/pincode/{pin})
 *   Layer 3: Zippopotam.us             (https://api.zippopotam.us/in/{pin})
 *   Layer 4: OpenStreetMap Nominatim   (1100ms per-request pacing, User-Agent: RajaLogisticsERP/1.0)
 *   Layer 5: Deterministic Offline 2/3-Digit Indian PIN Prefix Fallback (never overwrites verified DB rows)
 *
 * Bulk Endpoint: POST /api/geo/pincode/bulk
 *   - Deduplicates & validates 6-digit PINs (capped at 200 per request)
 *   - Resolves DB cache in ONE query
 *   - Fetches uncached PINs with max 4 concurrent workers + 150ms jitter + in-flight dedup
 *   - Batch-upserts newly verified API rows (50 rows/batch) into PIN-01
 */

const PIN_RE = /^\d{6}$/;
const UPSTREAM_TIMEOUT_MS = 5000;
const NOMINATIM_MIN_GAP_MS = 1100;
const BULK_MAX_PINS = 200;
const BULK_CONCURRENCY = 4;
const BULK_BATCH_JITTER_MS = 150;
const BULK_UPSERT_CHUNK = 50;

const POS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;      // 6h for verified API hits
const FALLBACK_CACHE_TTL_MS = 10 * 60 * 1000;     // 10m for prefix fallback / misses
const MEM_CACHE_MAX = 2000;

const memCache = new Map();
const inFlightMap = new Map();
let nominatimLastCallAt = 0;
let nominatimQueue = Promise.resolve();

// Complete 36-entry Indian State / Union Territory dictionary (28 States + 8 UTs)
const INDIAN_STATE_MAP = [
  { gst: "01", code: "JK", name: "Jammu and Kashmir", aliases: ["jammu & kashmir", "j&k", "j & k"] },
  { gst: "02", code: "HP", name: "Himachal Pradesh", aliases: [] },
  { gst: "03", code: "PB", name: "Punjab", aliases: [] },
  { gst: "04", code: "CH", name: "Chandigarh", aliases: [] },
  { gst: "05", code: "UK", name: "Uttarakhand", aliases: ["uttaranchal", "ua"] },
  { gst: "06", code: "HR", name: "Haryana", aliases: [] },
  { gst: "07", code: "DL", name: "Delhi", aliases: ["nct of delhi", "new delhi", "delhi (nct)"] },
  { gst: "08", code: "RJ", name: "Rajasthan", aliases: [] },
  { gst: "09", code: "UP", name: "Uttar Pradesh", aliases: [] },
  { gst: "10", code: "BR", name: "Bihar", aliases: [] },
  { gst: "11", code: "SK", name: "Sikkim", aliases: [] },
  { gst: "12", code: "AR", name: "Arunachal Pradesh", aliases: [] },
  { gst: "13", code: "NL", name: "Nagaland", aliases: [] },
  { gst: "14", code: "MN", name: "Manipur", aliases: [] },
  { gst: "15", code: "MZ", name: "Mizoram", aliases: [] },
  { gst: "16", code: "TR", name: "Tripura", aliases: [] },
  { gst: "17", code: "ML", name: "Meghalaya", aliases: [] },
  { gst: "18", code: "AS", name: "Assam", aliases: [] },
  { gst: "19", code: "WB", name: "West Bengal", aliases: ["w. bengal", "w bengal"] },
  { gst: "20", code: "JH", name: "Jharkhand", aliases: [] },
  { gst: "21", code: "OD", name: "Odisha", aliases: ["orissa", "or"] },
  { gst: "22", code: "CG", name: "Chhattisgarh", aliases: ["chattisgarh", "ct"] },
  { gst: "23", code: "MP", name: "Madhya Pradesh", aliases: [] },
  { gst: "24", code: "GJ", name: "Gujarat", aliases: [] },
  { gst: "26", code: "DN", name: "Dadra and Nagar Haveli and Daman and Diu", aliases: [
    "dadra & nagar haveli and daman & diu",
    "dadra and nagar haveli",
    "dadra & nagar haveli",
    "daman and diu",
    "daman & diu",
    "dd",
    "dnh"
  ] },
  { gst: "27", code: "MH", name: "Maharashtra", aliases: [] },
  { gst: "29", code: "KA", name: "Karnataka", aliases: [] },
  { gst: "30", code: "GA", name: "Goa", aliases: [] },
  { gst: "31", code: "LD", name: "Lakshadweep", aliases: [] },
  { gst: "32", code: "KL", name: "Kerala", aliases: [] },
  { gst: "33", code: "TN", name: "Tamil Nadu", aliases: ["tamilnadu"] },
  { gst: "34", code: "PY", name: "Puducherry", aliases: ["pondicherry"] },
  { gst: "35", code: "AN", name: "Andaman and Nicobar Islands", aliases: ["andaman & nicobar islands", "andaman and nicobar", "andaman & nicobar"] },
  { gst: "36", code: "TS", name: "Telangana", aliases: ["tg"] },
  { gst: "37", code: "AP", name: "Andhra Pradesh", aliases: [] },
  { gst: "38", code: "LA", name: "Ladakh", aliases: [] }
];

const STATE_LOOKUP = new Map();
for (const entry of INDIAN_STATE_MAP) {
  STATE_LOOKUP.set(entry.name.toLowerCase(), entry);
  STATE_LOOKUP.set(entry.code.toLowerCase(), entry);
  STATE_LOOKUP.set(entry.gst, entry);
  for (const a of entry.aliases) STATE_LOOKUP.set(a.toLowerCase(), entry);
}

// Layer 5 — 3-digit overrides checked before 2-digit prefix map
const PREFIX_3_MAP = {
  "160": "CH",
  "194": "LA",
  "244": "UK", "245": "UK", "246": "UK", "247": "UK", "248": "UK", "249": "UK", "262": "UK", "263": "UK",
  "396": "DN",
  "403": "GA",
  "605": "PY",
  "682": "KL",
  "737": "SK",
  "744": "AN",
  "790": "AR", "791": "AR", "792": "AR",
  "793": "ML", "794": "ML",
  "795": "MN",
  "796": "MZ",
  "797": "NL", "798": "NL",
  "799": "TR",
  "814": "JH", "815": "JH", "816": "JH", "825": "JH", "826": "JH", "827": "JH", "828": "JH", "829": "JH",
  "831": "JH", "832": "JH", "833": "JH", "834": "JH", "835": "JH"
};

const PREFIX_2_MAP = {
  "11": "DL",
  "12": "HR", "13": "HR",
  "14": "PB", "15": "PB", "16": "PB",
  "17": "HP",
  "18": "JK", "19": "JK",
  "20": "UP", "21": "UP", "22": "UP", "23": "UP", "24": "UP", "25": "UP", "26": "UP", "27": "UP", "28": "UP",
  "30": "RJ", "31": "RJ", "32": "RJ", "33": "RJ", "34": "RJ",
  "36": "GJ", "37": "GJ", "38": "GJ", "39": "GJ",
  "40": "MH", "41": "MH", "42": "MH", "43": "MH", "44": "MH",
  "45": "MP", "46": "MP", "47": "MP", "48": "MP",
  "49": "CG",
  "50": "TS",
  "51": "AP", "52": "AP", "53": "AP",
  "56": "KA", "57": "KA", "58": "KA", "59": "KA",
  "60": "TN", "61": "TN", "62": "TN", "63": "TN", "64": "TN",
  "67": "KL", "68": "KL", "69": "KL",
  "70": "WB", "71": "WB", "72": "WB", "73": "WB", "74": "WB",
  "75": "OD", "76": "OD", "77": "OD",
  "78": "AS", "79": "AS",
  "80": "BR", "81": "BR", "82": "BR", "83": "JH", "84": "BR", "85": "BR"
};

function cleanStr(v, max = 200) {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function resolveStateMeta(rawState, rawAbbr = "") {
  const key = cleanStr(rawState, 120).toLowerCase();
  const abbrKey = cleanStr(rawAbbr, 20).toLowerCase();
  const hit = STATE_LOOKUP.get(key) || (abbrKey ? STATE_LOOKUP.get(abbrKey) : null);
  if (hit) {
    return { state_name: hit.name, state_code: hit.code, gst_state_code: hit.gst };
  }
  return {
    state_name: cleanStr(rawState, 120),
    state_code: cleanStr(rawAbbr, 10).toUpperCase(),
    gst_state_code: ""
  };
}

function uniqueStrings(arr) {
  const seen = new Set();
  const out = [];
  for (const item of arr || []) {
    const s = cleanStr(item, 180);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

function pickCityName(postOffices) {
  if (!Array.isArray(postOffices) || !postOffices.length) return "";
  const bad = new Set(["na", "n/a", "none", "-", "nil", ""]);
  for (const po of postOffices) {
    const blk = cleanStr(po?.Block, 120);
    if (blk && !bad.has(blk.toLowerCase())) return blk;
  }
  for (const po of postOffices) {
    const div = cleanStr(po?.Division, 120);
    if (div && !bad.has(div.toLowerCase())) return div;
  }
  for (const po of postOffices) {
    const dst = cleanStr(po?.District, 120);
    if (dst && !bad.has(dst.toLowerCase())) return dst;
  }
  return cleanStr(postOffices[0]?.Name, 120);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJsonWithTimeout(url, opts = {}, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "RajaLogisticsERP/1.0",
        ...(opts.headers || {})
      },
      signal: ctrl.signal
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

// Layer 2: api.postalpincode.in
async function fetchFromPostalPincode(pin) {
  const json = await fetchJsonWithTimeout(`https://api.postalpincode.in/pincode/${pin}`);
  const first = Array.isArray(json) ? json[0] : null;
  if (!first || String(first.Status || "").toLowerCase() !== "success") {
    throw new Error(first?.Message || "No records found in postalpincode.in");
  }
  const offices = Array.isArray(first.PostOffice) ? first.PostOffice : [];
  if (!offices.length) throw new Error("Empty PostOffice list");

  const areas = uniqueStrings(offices.map((o) => o?.Name));
  const area_name = areas[0] || "";
  const city_name = pickCityName(offices);
  const district_name = cleanStr(offices.find((o) => cleanStr(o?.District))?.District || offices[0]?.District, 120);
  const rawState = cleanStr(offices.find((o) => cleanStr(o?.State))?.State || offices[0]?.State, 120);
  const st = resolveStateMeta(rawState);

  return {
    pin_code: pin,
    area_name,
    areas,
    city_name: city_name || district_name || area_name,
    district_name: district_name || city_name,
    state_name: st.state_name,
    state_code: st.state_code,
    gst_state_code: st.gst_state_code,
    country_name: "India",
    country_iso: "IN",
    currency_code: "INR",
    currency_name: "Indian Rupee",
    source: "postalpincode"
  };
}

// Layer 3: api.zippopotam.us
async function fetchFromZippopotam(pin) {
  const json = await fetchJsonWithTimeout(`https://api.zippopotam.us/in/${pin}`);
  const places = Array.isArray(json?.places) ? json.places : [];
  if (!places.length) throw new Error("No places found in zippopotam.us");

  const areas = uniqueStrings(places.map((p) => p?.["place name"]));
  const area_name = areas[0] || "";
  const rawState = cleanStr(places[0]?.state, 120);
  const rawAbbr = cleanStr(places[0]?.["state abbreviation"], 10);
  const st = resolveStateMeta(rawState, rawAbbr);

  return {
    pin_code: pin,
    area_name,
    areas,
    city_name: area_name,
    district_name: area_name,
    state_name: st.state_name,
    state_code: st.state_code,
    gst_state_code: st.gst_state_code,
    country_name: cleanStr(json?.country || "India", 80) || "India",
    country_iso: cleanStr(json?.["country abbreviation"] || "IN", 8).toUpperCase() || "IN",
    currency_code: "INR",
    currency_name: "Indian Rupee",
    source: "zippopotam"
  };
}

// Layer 4: OpenStreetMap Nominatim (respects 1100ms minimum pacing & RajaLogisticsERP/1.0 User-Agent)
function scheduleNominatim(fn) {
  const run = async () => {
    const elapsed = Date.now() - nominatimLastCallAt;
    if (elapsed < NOMINATIM_MIN_GAP_MS) {
      await sleep(NOMINATIM_MIN_GAP_MS - elapsed);
    }
    nominatimLastCallAt = Date.now();
    return fn();
  };
  const next = nominatimQueue.then(run, run);
  nominatimQueue = next.catch(() => {});
  return next;
}

async function fetchFromNominatim(pin) {
  return scheduleNominatim(async () => {
    const url = `https://nominatim.openstreetmap.org/search?postalcode=${pin}&countrycodes=in&format=jsonv2&addressdetails=1&limit=5`;
    const json = await fetchJsonWithTimeout(url, {
      headers: { "User-Agent": "RajaLogisticsERP/1.0" }
    });
    const list = Array.isArray(json) ? json : [];
    if (!list.length) throw new Error("No records found in Nominatim");

    const areas = uniqueStrings(
      list.map((it) => {
        const a = it?.address || {};
        return a.suburb || a.neighbourhood || a.village || a.town || a.city_district || a.city || it?.name || "";
      })
    );
    const addr = list[0]?.address || {};
    const city_name = cleanStr(addr.city || addr.town || addr.village || addr.suburb || addr.county || "", 120);
    const district_name = cleanStr(addr.state_district || addr.county || city_name, 120);
    const rawState = cleanStr(addr.state || "", 120);
    const st = resolveStateMeta(rawState);

    if (!st.state_name && !city_name) throw new Error("Incomplete address returned by Nominatim");

    return {
      pin_code: pin,
      area_name: areas[0] || city_name || pin,
      areas: areas.length ? areas : (city_name ? [city_name] : []),
      city_name: city_name || district_name || areas[0] || "",
      district_name: district_name || city_name,
      state_name: st.state_name,
      state_code: st.state_code,
      gst_state_code: st.gst_state_code,
      country_name: "India",
      country_iso: "IN",
      currency_code: "INR",
      currency_name: "Indian Rupee",
      source: "nominatim"
    };
  });
}

// Layer 5: Deterministic offline 2/3-digit Indian PIN prefix fallback
function resolvePrefixFallback(pin) {
  if (!PIN_RE.test(pin)) return null;
  const p3 = pin.slice(0, 3);
  const p2 = pin.slice(0, 2);
  let stateCode = PREFIX_3_MAP[p3] || PREFIX_2_MAP[p2] || null;
  if (pin.startsWith("68255")) stateCode = "LD"; // Lakshadweep islands
  if (!stateCode) return null;
  const st = resolveStateMeta(stateCode, stateCode);
  return {
    pin_code: pin,
    area_name: "",
    areas: [],
    city_name: "",
    district_name: "",
    state_name: st.state_name,
    state_code: st.state_code,
    gst_state_code: st.gst_state_code,
    country_name: "India",
    country_iso: "IN",
    currency_code: "INR",
    currency_name: "Indian Rupee",
    source: "prefix_fallback"
  };
}

function normalizeDbPinRecord(pin, row) {
  const d = row?.data && typeof row.data === "object" ? row.data : {};
  const rawState = cleanStr(d.state_name || d.state || "", 120);
  const st = resolveStateMeta(rawState, d.state_code || "");
  const area_name = cleanStr(d.area_name || row?.record_name || "", 180);
  const areas = uniqueStrings([...(Array.isArray(d.areas) ? d.areas : []), area_name]);
  const city_name = cleanStr(d.city_name || d.city || "", 120);
  const district_name = cleanStr(d.district_name || d.district || "", 120);
  const country_name = cleanStr(d.country_name || d.country || "India", 80) || "India";
  const country_iso = cleanStr(d.country_iso || (country_name.toLowerCase() === "india" ? "IN" : ""), 8).toUpperCase() || "IN";
  const currency_code = cleanStr(d.currency_code || d.currency || "INR", 12).toUpperCase() || "INR";
  const currency_name = cleanStr(d.currency_name || (currency_code === "INR" ? "Indian Rupee" : currency_code), 80);

  return {
    pin_code: pin,
    area_name,
    areas,
    city_name,
    district_name,
    state_name: st.state_name || rawState,
    state_code: cleanStr(d.state_code || st.state_code, 10).toUpperCase(),
    gst_state_code: cleanStr(d.gst_state_code || st.gst_state_code, 4),
    country_name,
    country_iso,
    currency_code,
    currency_name,
    geo_source: cleanStr(d.geo_source || "db", 40),
    ...(d.currency_id ? { currency_id: d.currency_id } : {}),
    source: "db"
  };
}

function isUsableDbPin(payload) {
  return Boolean(payload && payload.geo_source !== "prefix_fallback" && (payload.state_name || payload.city_name || payload.district_name));
}

async function findActiveCurrency(pool, cid, code = "INR") {
  if (!pool || typeof pool.query !== "function" || !cid) return null;
  try {
    const r = await pool.query(
      `SELECT record_id, record_code, record_name
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'currency' AND UPPER(record_code) = UPPER($2) AND status <> 'INACTIVE'
       ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, record_id
       LIMIT 1`,
      [cid, code]
    );
    return r.rows?.[0] || null;
  } catch {
    return null;
  }
}

function numericActorId(userId) {
  const n = Number(userId);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function buildPinJsonPayload(payload, cur) {
  return {
    pin_code: payload.pin_code,
    area_name: payload.area_name,
    areas: payload.areas,
    city_name: payload.city_name,
    city: payload.city_name,
    district_name: payload.district_name,
    district: payload.district_name,
    state_name: payload.state_name,
    state: payload.state_name,
    state_code: payload.state_code,
    gst_state_code: payload.gst_state_code,
    country_name: payload.country_name,
    country: payload.country_name,
    country_iso: payload.country_iso,
    currency_code: payload.currency_code || (cur?.record_code || "INR"),
    currency_name: payload.currency_name || (cur?.record_name || "Indian Rupee"),
    geo_source: payload.source,
    ...(cur ? { currency_id: Number(cur.record_id) } : {})
  };
}

/**
 * Persists verified API results ONLY (never overwrites a verified DB row with prefix_fallback).
 */
async function upsertVerifiedPinBatch(pool, cid, payloads, userId = null) {
  const verified = (payloads || []).filter((p) => p && PIN_RE.test(p.pin_code) && p.source !== "prefix_fallback");
  if (!verified.length || !pool || typeof pool.query !== "function" || !cid) return 0;

  const cur = await findActiveCurrency(pool, cid, "INR");
  const uid = numericActorId(userId);
  let savedCount = 0;

  for (let i = 0; i < verified.length; i += BULK_UPSERT_CHUNK) {
    const chunk = verified.slice(i, i + BULK_UPSERT_CHUNK);
    const params = [];
    const tuples = [];
    chunk.forEach((p, idx) => {
      const base = idx * 6;
      const data = buildPinJsonPayload(p, cur);
      const recordName = cleanStr(p.area_name || p.city_name || p.district_name || p.pin_code, 240);
      params.push(cid, p.pin_code, recordName, JSON.stringify(data), `GEO:${p.source}`, uid);
      tuples.push(`($${base + 1}, 'pin_code', $${base + 2}, $${base + 3}, $${base + 4}::jsonb, 'ACTIVE', $${base + 5}, 'Auto-fetched via live PIN lookup', $${base + 6}, $${base + 6}, NOW(), NOW())`);
    });
    try {
      const r = await pool.query(
        `INSERT INTO public.erp_std_master_records
           (company_id, master_slug, record_code, record_name, data, status, evidence_ref, remarks, created_by, updated_by, created_at, updated_at)
         VALUES ${tuples.join(",\n")}
         ON CONFLICT (company_id, master_slug, record_code) DO UPDATE SET
           record_name = COALESCE(NULLIF(EXCLUDED.record_name, ''), public.erp_std_master_records.record_name),
           data = public.erp_std_master_records.data || EXCLUDED.data,
           status = 'ACTIVE',
           evidence_ref = EXCLUDED.evidence_ref,
           updated_by = COALESCE(EXCLUDED.updated_by, public.erp_std_master_records.updated_by),
           updated_at = NOW()
         RETURNING record_id`,
        params
      );
      savedCount += r.rowCount ?? chunk.length;
    } catch (err) {
      console.warn("[PIN-GEO] batch upsert warning:", err?.code || "", err?.message || err);
    }
  }
  return savedCount;
}

function getMemCache(key) {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return hit.val;
}

function setMemCache(key, val, ttlMs) {
  if (memCache.size >= MEM_CACHE_MAX) {
    const firstKey = memCache.keys().next().value;
    if (firstKey !== undefined) memCache.delete(firstKey);
  }
  memCache.set(key, { val, expiresAt: Date.now() + ttlMs });
}

/**
 * Executes Layers 2 -> 3 -> 4 -> 5 with in-flight deduplication per PIN.
 */
async function fetchOnlineWithFallback(pin, opts = {}) {
  const providers = opts.providers || {
    postalpincode: fetchFromPostalPincode,
    zippopotam: fetchFromZippopotam,
    nominatim: fetchFromNominatim
  };

  // Deduplicate simultaneous upstream requests for the same PIN
  if (!opts.providers && inFlightMap.has(pin)) {
    return inFlightMap.get(pin);
  }

  const work = (async () => {
    const chain = [
      ["postalpincode", providers.postalpincode],
      ["zippopotam", providers.zippopotam],
      ["nominatim", providers.nominatim]
    ];
    for (const [name, fn] of chain) {
      if (typeof fn !== "function") continue;
      try {
        const result = await fn(pin);
        if (result && result.state_name) {
          return { ...result, source: result.source || name };
        }
      } catch (err) {
        console.warn(`[PIN-GEO] ${name} failed for ${pin}:`, err?.message || err);
      }
    }

    // Layer 5 — Deterministic offline Indian PIN prefix fallback
    const prefix = resolvePrefixFallback(pin);
    if (prefix) return prefix;

    const outErr = new Error(`PIN CODE ${pin} NOT FOUND ACROSS ALL PROVIDERS.`);
    outErr.statusCode = 404;
    throw outErr;
  })();

  if (!opts.providers) {
    inFlightMap.set(pin, work);
    work.finally(() => inFlightMap.delete(pin)).catch(() => {});
  }
  return work;
}

/**
 * Core single-PIN resolver.
 * By default in dbOnly mode (child forms & Excel imports), resolves STRICTLY
 * from PostgreSQL PIN-01 and NEVER hits external postal APIs.
 * Layers 2 -> 3 -> 4 -> 5 execute ONLY when opts.dbOnly is false (PIN-01 / Admin seeder).
 */
async function resolvePincode(pool, cid, rawPin, opts = {}) {
  const pin = String(rawPin ?? "").trim();
  if (!PIN_RE.test(pin)) {
    const err = new Error("INVALID PIN CODE. ENTER EXACTLY 6 DIGITS.");
    err.statusCode = 400;
    throw err;
  }
  const dbOnly = Boolean(opts.dbOnly);
  const forceRefresh = !dbOnly && Boolean(opts.refresh);
  const skipPersist = Boolean(opts.skipPersist);
  const cacheKey = `${cid || "demo"}|${pin}`;

  // Layer 1 — PostgreSQL PIN-01 table (authoritative source)
  if (!forceRefresh && pool && typeof pool.query === "function" && cid) {
    try {
      const dbRes = await pool.query(
        `SELECT record_id, record_code, record_name, data, status
         FROM public.erp_std_master_records
         WHERE company_id = $1 AND master_slug = 'pin_code' AND record_code = $2
         LIMIT 1`,
        [cid, pin]
      );
      if (dbRes.rowCount) {
        const normalized = normalizeDbPinRecord(pin, dbRes.rows[0]);
        if (isUsableDbPin(normalized)) {
          return { ...normalized, record_id: Number(dbRes.rows[0].record_id), source: "db" };
        }
      }
    } catch (err) {
      console.warn("[PIN-GEO] DB lookup warning:", err?.code || "", err?.message || err);
    }
  }

  // Strict DB-only mode: NEVER call external APIs or prefix fallbacks for child forms
  if (dbOnly) {
    const err = new Error(`Add PIN ${pin} in PIN-01 first`);
    err.statusCode = 404;
    err.code = "PIN_NOT_FOUND";
    throw err;
  }

  if (!forceRefresh && !opts.providers) {
    const cached = getMemCache(cacheKey);
    if (cached) return { ...cached };
  }

  // Layers 2 -> 3 -> 4 -> 5 (PIN-01 create/sync & Admin Bulk Seeder ONLY)
  const payload = await fetchOnlineWithFallback(pin, opts);

  // Only persist verified API rows (never overwrite DB with prefix_fallback)
  if (!skipPersist && payload.source !== "prefix_fallback" && pool && typeof pool.query === "function" && cid) {
    await upsertVerifiedPinBatch(pool, cid, [payload], opts.userId || null);
  }

  if (!opts.providers) {
    const ttl = payload.source === "prefix_fallback" ? FALLBACK_CACHE_TTL_MS : POS_CACHE_TTL_MS;
    setMemCache(cacheKey, payload, ttl);
  }
  return payload;
}

/**
 * Bulk resolver used by POST /api/geo/pincode/bulk and Excel imports.
 * - Single SQL query for all cached PINs
 * - Controlled concurrency (4 workers max, 150ms jitter between batches)
 * - In-flight dedup across duplicate PINs
 * - Batch upsert (50 rows/batch) for newly verified API results
 */
async function resolvePincodesBulk(pool, cid, rawPins, opts = {}) {
  const inputList = Array.isArray(rawPins) ? rawPins : [];
  const dbOnly = Boolean(opts.dbOnly);
  const validSet = new Set();
  let invalid = 0;
  for (const item of inputList) {
    const s = String(item ?? "").trim();
    if (!s) continue;
    if (!PIN_RE.test(s)) {
      invalid++;
      continue;
    }
    validSet.add(s);
  }

  const maxPins = opts.unlimited ? validSet.size : Math.min(validSet.size, BULK_MAX_PINS);
  const pins = [...validSet].slice(0, maxPins);
  const results = {};
  const missingPins = [];
  const stats = { total: pins.length, fromDb: 0, fromApi: 0, fromPrefixFallback: 0, notFound: 0, invalid };
  if (!pins.length) return { results, missingPins, stats };

  const missing = new Set(pins);

  // Step 1: ONE parameterized SQL query for all PINs in PostgreSQL PIN-01
  if ((dbOnly || !opts.refresh) && pool && typeof pool.query === "function" && cid) {
    try {
      const dbRes = await pool.query(
        `SELECT record_id, record_code, record_name, data, status
         FROM public.erp_std_master_records
         WHERE company_id = $1 AND master_slug = 'pin_code' AND record_code = ANY($2::text[])`,
        [cid, pins]
      );
      for (const row of dbRes.rows || []) {
        const pin = cleanStr(row.record_code, 6);
        const normalized = normalizeDbPinRecord(pin, row);
        if (isUsableDbPin(normalized)) {
          results[pin] = { ...normalized, record_id: Number(row.record_id), source: "db" };
          missing.delete(pin);
          stats.fromDb++;
        }
      }
    } catch (err) {
      console.warn("[PIN-GEO] bulk DB query warning:", err?.code || "", err?.message || err);
    }
  }

  // Strict DB-only mode: zero external HTTP calls; return unmatched PINs for clear row errors
  if (dbOnly) {
    for (const pin of missing) missingPins.push(pin);
    stats.notFound = missingPins.length;
    return { results, missingPins, stats };
  }

  // Check in-memory positive cache for remaining PINs
  const uncachedList = [];
  for (const pin of missing) {
    const cacheKey = `${cid || "demo"}|${pin}`;
    const hit = !opts.refresh && !opts.providers ? getMemCache(cacheKey) : null;
    if (hit && hit.source !== "prefix_fallback") {
      results[pin] = { ...hit };
      stats.fromDb++;
    } else {
      uncachedList.push(pin);
    }
  }

  // Step 2: Controlled concurrency (4 workers max) with 150ms jitter between batches
  const toPersist = [];
  for (let i = 0; i < uncachedList.length; i += BULK_CONCURRENCY) {
    if (i > 0) await sleep(BULK_BATCH_JITTER_MS);
    const batch = uncachedList.slice(i, i + BULK_CONCURRENCY);
    await Promise.all(
      batch.map(async (pin) => {
        try {
          const payload = await fetchOnlineWithFallback(pin, opts);
          results[pin] = payload;
          if (payload.source === "prefix_fallback") {
            stats.fromPrefixFallback++;
          } else {
            stats.fromApi++;
            toPersist.push(payload);
          }
          if (!opts.providers) {
            setMemCache(
              `${cid || "demo"}|${pin}`,
              payload,
              payload.source === "prefix_fallback" ? FALLBACK_CACHE_TTL_MS : POS_CACHE_TTL_MS
            );
          }
        } catch {
          missingPins.push(pin);
          invalid++;
        }
      })
    );
  }

  // Step 3: Batch upsert verified API results (50 rows per batch)
  if (!opts.skipPersist && toPersist.length && pool && typeof pool.query === "function" && cid) {
    await upsertVerifiedPinBatch(pool, cid, toPersist, opts.userId || null);
  }

  return { results, missingPins, stats };
}

/**
 * Convenience single-PIN helper for imports (DB-only — never calls external HTTP APIs).
 */
async function resolvePinForImport(pool, cid, rawPin) {
  const pin = String(rawPin ?? "").trim();
  if (!PIN_RE.test(pin)) return null;
  try {
    return await resolvePincode(pool, cid, pin, { refresh: false, dbOnly: true });
  } catch {
    return null;
  }
}

/**
 * Idempotent startup backfill: enriches existing PIN-01 rows from legacy
 * CTY-02, DST-02, STE-01, CTR-01, and CUR-01 rows WITHOUT deleting any row.
 */
async function ensurePinBackfill(pool) {
  if (!pool || typeof pool.query !== "function") return { updated: 0 };
  try {
    const pinRes = await pool.query(`
      SELECT record_id, company_id, record_code, record_name, data
      FROM public.erp_std_master_records
      WHERE master_slug = 'pin_code'
    `);
    if (!pinRes.rowCount) return { updated: 0 };

    const legacyRes = await pool.query(`
      SELECT company_id, master_slug, record_code, record_name, data
      FROM public.erp_std_master_records
      WHERE master_slug IN ('city', 'district', 'state', 'country', 'currency')
    `);

    const byCoSlug = new Map();
    const put = (co, slug, row) => {
      const k = `${co}|${slug}`;
      if (!byCoSlug.has(k)) byCoSlug.set(k, new Map());
      const m = byCoSlug.get(k);
      if (row.record_code) m.set(String(row.record_code).trim().toLowerCase(), row);
      if (row.record_name) m.set(String(row.record_name).trim().toLowerCase(), row);
    };
    for (const r of legacyRes.rows || []) put(r.company_id, r.master_slug, r);

    const findLegacy = (co, slug, val) => {
      const key = cleanStr(val, 160).toLowerCase();
      if (!key) return null;
      return byCoSlug.get(`${co}|${slug}`)?.get(key) || null;
    };

    let updated = 0;
    for (const row of pinRes.rows) {
      const d = row.data && typeof row.data === "object" ? { ...row.data } : {};
      const cityRow = findLegacy(row.company_id, "city", d.city_name || d.city);
      const distRow = findLegacy(row.company_id, "district", d.district_name || d.district || cityRow?.data?.district);
      const stateRow = findLegacy(row.company_id, "state", d.state_name || d.state || distRow?.data?.state || cityRow?.data?.state);
      const countryRow = findLegacy(row.company_id, "country", d.country_name || d.country || stateRow?.data?.country || "India");
      const curCode = cleanStr(d.currency_code || countryRow?.data?.currency || "INR", 12).toUpperCase() || "INR";
      const curRow = findLegacy(row.company_id, "currency", curCode);

      const rawStateName = cleanStr(d.state_name || stateRow?.record_name || d.state || "", 120);
      const st = resolveStateMeta(rawStateName, d.state_code || stateRow?.record_code || "");

      const next = {
        ...d,
        pin_code: cleanStr(d.pin_code || row.record_code, 10),
        area_name: cleanStr(d.area_name || row.record_name, 180),
        areas: uniqueStrings([...(Array.isArray(d.areas) ? d.areas : []), d.area_name || row.record_name]),
        city_name: cleanStr(d.city_name || cityRow?.record_name || d.city || "", 120),
        district_name: cleanStr(d.district_name || distRow?.record_name || d.district || "", 120),
        state_name: st.state_name || rawStateName,
        state_code: cleanStr(d.state_code || st.state_code || stateRow?.record_code || "", 10).toUpperCase(),
        gst_state_code: cleanStr(d.gst_state_code || stateRow?.data?.gst_state_code || st.gst_state_code || "", 4),
        country_name: cleanStr(d.country_name || countryRow?.record_name || d.country || "India", 80) || "India",
        country_iso: cleanStr(
          d.country_iso || countryRow?.record_code || ((d.country_name || d.country || "India").toLowerCase() === "india" ? "IN" : ""),
          8
        ).toUpperCase() || "IN",
        currency_code: curCode,
        currency_name: cleanStr(d.currency_name || curRow?.record_name || (curCode === "INR" ? "Indian Rupee" : curCode), 80)
      };

      const changed =
        next.city_name !== cleanStr(d.city_name, 120) ||
        next.district_name !== cleanStr(d.district_name, 120) ||
        next.state_name !== cleanStr(d.state_name, 120) ||
        next.state_code !== cleanStr(d.state_code, 10) ||
        next.gst_state_code !== cleanStr(d.gst_state_code, 4) ||
        next.country_name !== cleanStr(d.country_name, 80) ||
        next.country_iso !== cleanStr(d.country_iso, 8) ||
        next.currency_code !== cleanStr(d.currency_code, 12);

      if (changed) {
        await pool.query(
          `UPDATE public.erp_std_master_records SET data = $2::jsonb, updated_at = NOW() WHERE record_id = $1`,
          [row.record_id, JSON.stringify(next)]
        );
        updated++;
      }
    }
    return { updated };
  } catch (err) {
    console.warn("[PIN-GEO] backfill warning:", err?.code || "", err?.message || err);
    return { updated: 0 };
  }
}

/**
 * Route handler for GET /api/geo/pincode/:pin and POST /api/geo/pincode/bulk
 */
async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId, skipPersist } = ctx;
  res.setHeader("Cache-Control", "no-store");

  let cid = null;
  if (typeof resolveAuthorizedCompanyId === "function") {
    cid = await resolveAuthorizedCompanyId(req, user, session);
  }

  // POST /api/geo/pincode/bulk
  if (req.method === "POST" && /^\/api\/geo\/pincode\/bulk\/?$/i.test(String(urlPath || ""))) {
    let body = {};
    try {
      body = typeof readBody === "function" ? await readBody(req, 2 * 1024 * 1024) : {};
    } catch {
      return sendJson(res, 400, { success: false, error: "INVALID JSON BODY", message: "INVALID JSON BODY" });
    }
    const rawPins = Array.isArray(body?.pins) ? body.pins : [];
    const uniqueValid = [...new Set(rawPins.map((v) => String(v ?? "").trim()).filter((v) => PIN_RE.test(v)))];
    if (uniqueValid.length > BULK_MAX_PINS) {
      return sendJson(res, 400, {
        success: false,
        error: `MAXIMUM ${BULK_MAX_PINS} UNIQUE PIN CODES PER BULK REQUEST.`,
        message: `MAXIMUM ${BULK_MAX_PINS} UNIQUE PIN CODES PER BULK REQUEST.`
      });
    }
    const scopeRaw = String(body?.scope || body?.master || "").trim().toLowerCase();
    const allowOnline = scopeRaw === "pin_code" || scopeRaw === "pin-01" || body?.allowOnline === true;
    const out = await resolvePincodesBulk(pool, cid, rawPins, {
      refresh: allowOnline && Boolean(body?.refresh),
      dbOnly: !allowOnline,
      skipPersist: Boolean(skipPersist),
      userId: user?.user_id || null
    });
    return sendJson(res, 200, { success: true, ...out });
  }

  // GET /api/geo/pincode/:pin
  if (req.method !== "GET") return deny(res, 405, "METHOD NOT ALLOWED");
  const match = String(urlPath || "").match(/^\/api\/geo\/pincode\/([^/]+)\/?$/i);
  if (!match) return deny(res, 404, "PIN LOOKUP ENDPOINT NOT FOUND");

  const pin = decodeURIComponent(match[1]).trim();
  if (!PIN_RE.test(pin)) {
    return sendJson(res, 400, {
      success: false,
      error: "INVALID PIN CODE. PLEASE ENTER A 6-DIGIT INDIAN PIN CODE.",
      message: "INVALID PIN CODE. PLEASE ENTER A 6-DIGIT INDIAN PIN CODE."
    });
  }

  const parsed = new URL(req.url, "http://localhost");
  const scopeParam = String(parsed.searchParams.get("scope") || parsed.searchParams.get("master") || "").trim().toLowerCase();
  const explicitDbOnly = parsed.searchParams.get("dbOnly") === "1" || parsed.searchParams.get("dbOnly") === "true";
  const allowOnline = !explicitDbOnly && (
    scopeParam === "pin_code" ||
    scopeParam === "pin-01" ||
    parsed.searchParams.get("allowOnline") === "1"
  );
  const refresh = allowOnline && (parsed.searchParams.get("refresh") === "1" || parsed.searchParams.get("refresh") === "true");

  try {
    const data = await resolvePincode(pool, cid, pin, {
      refresh,
      dbOnly: !allowOnline,
      skipPersist: Boolean(skipPersist),
      userId: user?.user_id || null
    });
    return sendJson(res, 200, { success: true, ...data });
  } catch (err) {
    return sendJson(res, err?.statusCode || 502, {
      success: false,
      code: err?.code || "PIN_LOOKUP_FAILED",
      error: err?.message || "UNABLE TO FETCH PIN CODE DETAILS",
      message: err?.message || "UNABLE TO FETCH PIN CODE DETAILS"
    });
  }
}

module.exports = {
  INDIAN_STATE_MAP,
  resolveStateMeta,
  resolvePrefixFallback,
  resolvePincode,
  resolvePincodesBulk,
  resolvePinForImport,
  ensurePinBackfill,
  handle
};
