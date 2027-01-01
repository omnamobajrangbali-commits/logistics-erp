"use strict";

/**
 * Live India PIN-Code Auto-Fetch & Single Geography Root (PIN-01) Service.
 *
 * - Authenticated, company-scoped lookup: DB cache (erp_std_master_records) first,
 *   then free no-key APIs server-side:
 *     Primary:  https://api.postalpincode.in/pincode/{pin}
 *     Fallback: https://api.zippopotam.us/in/{pin}
 * - Maps all 36 Indian States & Union Territories to state_code + 2-digit GST state code.
 * - Auto-upserts resolved PINs into PIN-01 (status='ACTIVE') for instant offline reuse.
 * - Never deletes or drops legacy CTR-01 / STE-01 / DST-02 / CTY-02 DB rows.
 */

const PIN_RE = /^\d{6}$/;
const UPSTREAM_TIMEOUT_MS = 5000;
const MEM_CACHE_MAX = 1000;
const memCache = new Map();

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

function cleanStr(v, max = 200) {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function resolveStateMeta(rawState, rawAbbr = "") {
  const key = cleanStr(rawState, 120).toLowerCase();
  const abbrKey = cleanStr(rawAbbr, 20).toLowerCase();
  const hit = STATE_LOOKUP.get(key) || (abbrKey ? STATE_LOOKUP.get(abbrKey) : null);
  if (hit) {
    return {
      state_name: hit.name,
      state_code: hit.code,
      gst_state_code: hit.gst
    };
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
  // Prefer a meaningful Block / Taluk / Division / District rather than "NA"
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

async function fetchJsonWithTimeout(url, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "User-Agent": "RAJA-ERP-PinLookup/1.0"
      },
      signal: ctrl.signal
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromPostalPincode(pin) {
  const url = `https://api.postalpincode.in/pincode/${pin}`;
  const json = await fetchJsonWithTimeout(url, UPSTREAM_TIMEOUT_MS);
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

async function fetchFromZippopotam(pin) {
  const url = `https://api.zippopotam.us/in/${pin}`;
  const json = await fetchJsonWithTimeout(url, UPSTREAM_TIMEOUT_MS);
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

function normalizeDbPinRecord(pin, row) {
  const d = row?.data && typeof row.data === "object" ? row.data : {};
  const rawState = cleanStr(d.state_name || d.state || "", 120);
  const st = resolveStateMeta(rawState, d.state_code || "");
  const area_name = cleanStr(d.area_name || row?.record_name || "", 180);
  const areas = uniqueStrings([
    ...(Array.isArray(d.areas) ? d.areas : []),
    area_name
  ]);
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
    ...(d.currency_id ? { currency_id: d.currency_id } : {}),
    source: "db"
  };
}

function isUsableDbPin(payload) {
  return Boolean(payload && (payload.city_name || payload.district_name) && payload.state_name);
}

async function findActiveCurrency(pool, cid, code = "INR") {
  if (!pool || typeof pool.query !== "function") return null;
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

async function upsertPinRecord(pool, cid, payload, userId = null) {
  if (!pool || typeof pool.query !== "function" || !cid || !PIN_RE.test(payload.pin_code)) return null;
  try {
    const cur = await findActiveCurrency(pool, cid, payload.currency_code || "INR");
    const data = {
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
    const recordName = payload.area_name || payload.city_name || payload.district_name || payload.pin_code;
    const res = await pool.query(
      `INSERT INTO public.erp_std_master_records
         (company_id, master_slug, record_code, record_name, data, status, evidence_ref, remarks, created_by, updated_by, created_at, updated_at)
       VALUES
         ($1, 'pin_code', $2, $3, $4::jsonb, 'ACTIVE', $5, 'Auto-fetched via live PIN lookup', $6, $6, NOW(), NOW())
       ON CONFLICT (company_id, master_slug, record_code) DO UPDATE SET
         record_name = COALESCE(NULLIF(EXCLUDED.record_name, ''), public.erp_std_master_records.record_name),
         data = public.erp_std_master_records.data || EXCLUDED.data,
         status = 'ACTIVE',
         updated_by = COALESCE(EXCLUDED.updated_by, public.erp_std_master_records.updated_by),
         updated_at = NOW()
       RETURNING record_id`,
      [cid, payload.pin_code, recordName.slice(0, 240), JSON.stringify(data), `GEO:${payload.source}`, userId || null]
    );
    return {
      record_id: res.rows?.[0]?.record_id ? Number(res.rows[0].record_id) : null,
      currency_id: cur ? Number(cur.record_id) : null
    };
  } catch (err) {
    console.warn("[PIN-GEO] upsert warning:", err?.code || "", err?.message || err);
    return null;
  }
}

function setMemCache(key, val) {
  if (memCache.size >= MEM_CACHE_MAX) {
    const firstKey = memCache.keys().next().value;
    if (firstKey !== undefined) memCache.delete(firstKey);
  }
  memCache.set(key, { val, ts: Date.now() });
}

/**
 * Core resolver shared by GET /api/geo/pincode/:pin and Excel import.
 */
async function resolvePincode(pool, cid, rawPin, opts = {}) {
  const pin = String(rawPin ?? "").trim();
  if (!PIN_RE.test(pin)) {
    const err = new Error("INVALID PIN CODE. ENTER EXACTLY 6 DIGITS.");
    err.statusCode = 400;
    throw err;
  }
  const forceRefresh = Boolean(opts.refresh);
  const skipPersist = Boolean(opts.skipPersist);
  const cacheKey = `${cid || "demo"}|${pin}`;

  // 1. Check PostgreSQL PIN-01 cache first (unless refresh=1)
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
          return { ...normalized, record_id: Number(dbRes.rows[0].record_id) };
        }
      }
    } catch (err) {
      console.warn("[PIN-GEO] DB lookup warning:", err?.code || "", err?.message || err);
    }
  }

  // In-memory cache fallback (helpful in preview/no-DB mode and burst repeats)
  if (!forceRefresh) {
    const hit = memCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 6 * 60 * 60 * 1000) {
      return { ...hit.val };
    }
  }

  // 2. Fetch live from free no-key APIs server-side (primary -> fallback)
  let payload = null;
  let primaryErr = null;
  try {
    payload = await fetchFromPostalPincode(pin);
  } catch (err) {
    primaryErr = err;
    console.warn(`[PIN-GEO] postalpincode.in failed for ${pin}:`, err?.message || err);
  }

  if (!payload) {
    try {
      payload = await fetchFromZippopotam(pin);
    } catch (err) {
      console.warn(`[PIN-GEO] zippopotam.us failed for ${pin}:`, err?.message || err);
      const outErr = new Error(
        `PIN CODE ${pin} NOT FOUND ONLINE (${primaryErr?.message || err?.message || "timeout"}).`
      );
      outErr.statusCode = 404;
      throw outErr;
    }
  }

  // 3. Upsert fetched record into PIN-01 so future lookups work offline/instantly
  if (!skipPersist && pool && typeof pool.query === "function" && cid) {
    const saved = await upsertPinRecord(pool, cid, payload, opts.userId || null);
    if (saved?.record_id) payload.record_id = saved.record_id;
    if (saved?.currency_id) payload.currency_id = saved.currency_id;
  }

  setMemCache(cacheKey, payload);
  return payload;
}

/**
 * Convenience helper for Excel import parsers (never throws on network miss).
 */
async function resolvePinForImport(pool, cid, rawPin) {
  const pin = String(rawPin ?? "").trim();
  if (!PIN_RE.test(pin)) return null;
  try {
    return await resolvePincode(pool, cid, pin, { refresh: false });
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

    // Load legacy geo tables once (read-only) to enrich PIN-01 rows in place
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
 * Route handler for GET /api/geo/pincode/:pin
 */
async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, sendJson, deny, resolveAuthorizedCompanyId, skipPersist } = ctx;
  if (req.method !== "GET") return deny(res, 405, "METHOD NOT ALLOWED");
  const match = String(urlPath || "").match(/^\/api\/geo\/pincode\/([^/]+)\/?$/i);
  if (!match) return deny(res, 404, "PIN LOOKUP ENDPOINT NOT FOUND");

  const pin = decodeURIComponent(match[1]).trim();
  if (!PIN_RE.test(pin)) {
    return deny(res, 400, "INVALID PIN CODE. PLEASE ENTER A 6-DIGIT INDIAN PIN CODE.");
  }

  let cid = null;
  if (typeof resolveAuthorizedCompanyId === "function") {
    cid = await resolveAuthorizedCompanyId(req, user, session);
  }
  const parsed = new URL(req.url, "http://localhost");
  const refresh = parsed.searchParams.get("refresh") === "1" || parsed.searchParams.get("refresh") === "true";

  try {
    const data = await resolvePincode(pool, cid, pin, {
      refresh,
      skipPersist: Boolean(skipPersist),
      userId: user?.user_id || null
    });
    res.setHeader("Cache-Control", "no-store");
    return sendJson(res, 200, { success: true, ...data });
  } catch (err) {
    res.setHeader("Cache-Control", "no-store");
    return deny(res, err?.statusCode || 502, err?.message || "UNABLE TO FETCH PIN CODE DETAILS");
  }
}

module.exports = {
  INDIAN_STATE_MAP,
  resolveStateMeta,
  resolvePincode,
  resolvePinForImport,
  ensurePinBackfill,
  handle
};
