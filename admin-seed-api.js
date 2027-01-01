"use strict";

/**
 * Reusable Background-Job Admin Data Seeder API
 *
 * Routes (Super Admin session required; optional ADMIN_SEED_TOKEN verified with crypto.timingSafeEqual):
 *   GET  /api/admin/seed/masters        — Safe allowlist of Standard Masters ({ slug, code, title })
 *   POST /api/admin/seed/pincodes       — HTTP 202 { jobId } background GeoNames India IN.zip sync into PIN-01
 *   POST /api/admin/seed/master-batch   — Stream up to 500 rows per call into any Standard Master
 *   GET  /api/admin/seed/jobs/:jobId    — Poll background job progress (Cache-Control: no-store)
 *
 * Security notes:
 *   - Uses server's existing pg Pool / process.env credentials. Never returns DB host, user, password, or env vars.
 *   - GeoNames download host is strictly allowlisted (download.geonames.org over HTTPS only).
 *   - ZIP extraction enforces PK magic header, compressed cap (25 MB), and uncompressed cap (80 MB).
 */

const crypto = require("crypto");
const https = require("https");
const zlib = require("zlib");
const { SCHEMAS, BY_SLUG } = require("./std-masters-schema");
const geoPincodeApi = require("./geo-pincode-api");

const GEONAMES_HOST = "download.geonames.org";
const GEONAMES_IN_URL = "https://download.geonames.org/export/zip/IN.zip";
const MAX_REDIRECTS = 3;
const DOWNLOAD_TIMEOUT_MS = 30000;
const MAX_ZIP_BYTES = 25 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 80 * 1024 * 1024;
const BATCH_HARD_CAP = 500;
const MAX_STORED_JOBS = 50;
const PIN_RE = /^\d{6}$/;
const JOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

// Extra GeoNames India admin_name1 aliases mapped to our 36-entry dictionary
const GEONAMES_STATE_ALIASES = {
  "nct of delhi": "Delhi",
  "nct": "Delhi",
  "orissa": "Odisha",
  "uttaranchal": "Uttarakhand",
  "pondicherry": "Puducherry",
  "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
  "dadra & nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman & diu": "Dadra and Nagar Haveli and Daman and Diu",
  "jammu & kashmir": "Jammu and Kashmir",
  "andaman & nicobar islands": "Andaman and Nicobar Islands",
  "andaman and nicobar": "Andaman and Nicobar Islands",
  "telengana": "Telangana",
  "tamilnadu": "Tamil Nadu",
  "chattisgarh": "Chhattisgarh"
};

const jobs = new Map();

function cleanStr(v, max = 240) {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function sanitizeErrorMessage(err) {
  const raw = String(err?.message || err || "Seeder operation failed");
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[redacted-db-url]")
    .replace(/(password|passwd|pwd|secret|token)\s*[:=]\s*[^\s,;'"&]+/gi, "$1=[redacted]")
    .slice(0, 300);
}

function numericActorId(userId) {
  const n = Number(userId);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function safeTimingEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (!ba.length || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyOptionalSeedToken(req) {
  const configured = String(process.env.ADMIN_SEED_TOKEN || "").trim();
  const supplied = String(req?.headers?.["x-admin-seed-token"] || "").trim();
  if (!configured) return { ok: true, reason: "" };
  if (!supplied) return { ok: true, reason: "" }; // Super Admin session already required; token checked when supplied
  if (!safeTimingEqual(supplied, configured)) {
    return { ok: false, reason: "INVALID ADMIN SEED TOKEN" };
  }
  return { ok: true, reason: "" };
}

function pruneJobs() {
  if (jobs.size <= MAX_STORED_JOBS) return;
  const entries = [...jobs.entries()].sort((a, b) => String(a[1].startedAt || "").localeCompare(String(b[1].startedAt || "")));
  while (jobs.size > MAX_STORED_JOBS && entries.length) {
    const [id, job] = entries.shift();
    if (job.status === "running" || job.status === "queued") continue;
    jobs.delete(id);
  }
}

function createJob(kind, companyId) {
  pruneJobs();
  const jobId = `seed_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
  const job = {
    jobId,
    kind,
    companyId,
    status: "queued",
    processed: 0,
    total: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null
  };
  jobs.set(jobId, job);
  return job;
}

function publicJobView(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    processed: job.processed,
    total: job.total,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error
  };
}

function resolveIndianState(rawState, rawCode = "") {
  const low = cleanStr(rawState, 120).toLowerCase();
  const mappedName = GEONAMES_STATE_ALIASES[low] || rawState;
  return geoPincodeApi.resolveStateMeta(mappedName, rawCode);
}

/**
 * Downloads an HTTPS resource strictly from download.geonames.org with timeout & size caps.
 */
function downloadGeoNamesZip(urlStr = GEONAMES_IN_URL, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return reject(new Error("Invalid GeoNames URL"));
    }
    if (parsed.protocol !== "https:" || parsed.hostname !== GEONAMES_HOST) {
      return reject(new Error("Blocked disallowed download host"));
    }

    const req = https.get(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        headers: { "User-Agent": "RajaLogisticsERP/1.0" },
        timeout: DOWNLOAD_TIMEOUT_MS
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) return reject(new Error("Too many redirects while downloading IN.zip"));
          const nextUrl = new URL(res.headers.location, parsed).toString();
          return downloadGeoNamesZip(nextUrl, redirectsLeft - 1).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`GeoNames download failed with HTTP ${res.statusCode}`));
        }
        const chunks = [];
        let total = 0;
        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > MAX_ZIP_BYTES) {
            req.destroy();
            return reject(new Error("Downloaded ZIP exceeded 25 MB safety limit"));
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("GeoNames download timed out"));
    });
    req.on("error", reject);
  });
}

/**
 * Verifies PK header and extracts IN.txt (or first .txt file) using Central Directory + Node zlib.
 */
function extractTxtFromZipBuffer(zipBuf, preferredName = "IN.txt") {
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    throw new Error("Invalid ZIP archive: file too small");
  }
  if (zipBuf[0] !== 0x50 || zipBuf[1] !== 0x4b) {
    throw new Error("Invalid ZIP archive: missing PK signature header");
  }

  // Locate End of Central Directory (EOCD: 0x06054b50) scanning backwards (max comment 65535 bytes)
  const minOffset = Math.max(0, zipBuf.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: Central Directory not found");
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;
  let fallbackEntry = null;
  let targetEntry = null;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const fileName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    const entry = { fileName, method, compSize, uncompSize, localOffset };
    if (fileName.toUpperCase() === preferredName.toUpperCase()) {
      targetEntry = entry;
      break;
    }
    if (!fallbackEntry && fileName.toLowerCase().endsWith(".txt") && !fileName.toLowerCase().includes("readme")) {
      fallbackEntry = entry;
    }
  }

  const chosen = targetEntry || fallbackEntry;
  if (!chosen) {
    throw new Error("No PIN text data file found inside ZIP archive");
  }
  if (chosen.uncompSize > MAX_UNCOMPRESSED_BYTES) {
    throw new Error("ZIP entry exceeds 80 MB uncompressed safety limit");
  }
  if (chosen.localOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(chosen.localOffset) !== 0x04034b50) {
    throw new Error("Corrupted ZIP local file header");
  }

  const lNameLen = zipBuf.readUInt16LE(chosen.localOffset + 26);
  const lExtraLen = zipBuf.readUInt16LE(chosen.localOffset + 28);
  const dataStart = chosen.localOffset + 30 + lNameLen + lExtraLen;
  const dataEnd = dataStart + chosen.compSize;
  if (dataEnd > zipBuf.length) {
    throw new Error("Corrupted ZIP compressed payload bounds");
  }

  const compSlice = zipBuf.subarray(dataStart, dataEnd);
  let outBuf;
  if (chosen.method === 0) {
    outBuf = compSlice;
  } else if (chosen.method === 8) {
    outBuf = zlib.inflateRawSync(compSlice, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } else {
    throw new Error(`Unsupported ZIP compression method: ${chosen.method}`);
  }
  return outBuf.toString("utf8");
}

/**
 * Parses tab-separated GeoNames India text into unique 6-digit PIN records.
 */
function parseGeoNamesIndiaText(txt) {
  const byPin = new Map();
  const lines = String(txt || "").split(/\r?\n/);

  for (const line of lines) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 4) continue;
    const countryIso = cleanStr(parts[0], 8).toUpperCase();
    if (countryIso && countryIso !== "IN") continue;
    const pin = cleanStr(parts[1], 10);
    if (!PIN_RE.test(pin)) continue;

    const placeName = cleanStr(parts[2], 180);
    const adminName1 = cleanStr(parts[3], 120);
    const adminCode1 = cleanStr(parts[4], 16);
    const adminName2 = cleanStr(parts[5], 120);
    const adminName3 = cleanStr(parts[7], 120);
    const st = resolveIndianState(adminName1, adminCode1);

    const existing = byPin.get(pin);
    if (existing) {
      if (placeName && !existing.areas.includes(placeName) && existing.areas.length < 25) {
        existing.areas.push(placeName);
      }
      if (!existing.district_name && adminName2) existing.district_name = adminName2;
      if (!existing.state_name && st.state_name) {
        existing.state_name = st.state_name;
        existing.state_code = st.state_code;
        existing.gst_state_code = st.gst_state_code;
      }
      continue;
    }

    const area_name = placeName || adminName3 || adminName2 || pin;
    const city_name = cleanStr(adminName3 || adminName2 || placeName, 120);
    const district_name = cleanStr(adminName2 || city_name, 120);
    byPin.set(pin, {
      pin_code: pin,
      area_name,
      areas: placeName ? [placeName] : [],
      city_name,
      district_name,
      state_name: st.state_name || adminName1,
      state_code: st.state_code,
      gst_state_code: st.gst_state_code,
      country_name: "India",
      country_iso: "IN",
      currency_code: "INR",
      currency_name: "Indian Rupee",
      geo_source: "geonames"
    });
  }

  return [...byPin.values()];
}

/**
 * Multi-row parameterized upsert into public.erp_std_master_records.
 */
async function upsertStdMasterBatch(pool, cid, masterSlug, records, userId = null) {
  if (!records.length) return 0;
  const uid = numericActorId(userId);
  const params = [];
  const tuples = [];

  records.forEach((rec, idx) => {
    const b = idx * 8;
    params.push(
      cid,
      masterSlug,
      rec.record_code,
      rec.record_name,
      JSON.stringify(rec.data || {}),
      rec.status || "ACTIVE",
      rec.evidence_ref || "ADMIN_SEED",
      uid
    );
    tuples.push(
      `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::jsonb, $${b + 6}, $${b + 7}, 'Seeded via Admin Bulk Data Seeder', $${b + 8}, $${b + 8}, NOW(), NOW())`
    );
  });

  const sql = `
    INSERT INTO public.erp_std_master_records
      (company_id, master_slug, record_code, record_name, data, status, evidence_ref, remarks, created_by, updated_by, created_at, updated_at)
    VALUES ${tuples.join(",\n")}
    ON CONFLICT (company_id, master_slug, record_code) DO UPDATE SET
      record_name = COALESCE(NULLIF(EXCLUDED.record_name, ''), public.erp_std_master_records.record_name),
      data = public.erp_std_master_records.data || EXCLUDED.data,
      status = EXCLUDED.status,
      evidence_ref = EXCLUDED.evidence_ref,
      updated_by = COALESCE(EXCLUDED.updated_by, public.erp_std_master_records.updated_by),
      updated_at = NOW()
    RETURNING record_id
  `;
  const r = await pool.query(sql, params);
  return r.rowCount ?? records.length;
}

function normalizeGenericRow(schema, raw) {
  if (!raw || typeof raw !== "object") return null;
  const slug = schema.slug;
  const statusRaw = cleanStr(raw.status || "ACTIVE", 16).toUpperCase();
  const status = ["ACTIVE", "DRAFT", "INACTIVE"].includes(statusRaw) ? statusRaw : "ACTIVE";

  if (slug === "pin_code") {
    const pin = cleanStr(raw.pin_code || raw.pincode || raw.record_code || raw.code || raw.postal_code, 10);
    if (!PIN_RE.test(pin)) return null;
    const rawState = cleanStr(raw.state_name || raw.state || raw.admin_name1, 120);
    const rawAbbr = cleanStr(raw.state_code || raw.admin_code1, 16);
    const st = resolveIndianState(rawState, rawAbbr);
    const area_name = cleanStr(raw.area_name || raw.place_name || raw.record_name || raw.name || raw.city_name || pin, 240);
    const city_name = cleanStr(raw.city_name || raw.city || raw.admin_name3 || raw.district_name || area_name, 120);
    const district_name = cleanStr(raw.district_name || raw.district || raw.admin_name2 || city_name, 120);
    const areas = Array.isArray(raw.areas) ? raw.areas.map((a) => cleanStr(a, 180)).filter(Boolean).slice(0, 25) : (area_name ? [area_name] : []);
    return {
      record_code: pin,
      record_name: area_name,
      status,
      evidence_ref: cleanStr(raw.evidence_ref || "ADMIN_SEED:PIN", 160),
      data: {
        pin_code: pin,
        area_name,
        areas,
        city_name,
        city: city_name,
        district_name,
        district: district_name,
        state_name: st.state_name || rawState,
        state: st.state_name || rawState,
        state_code: st.state_code || rawAbbr.toUpperCase(),
        gst_state_code: cleanStr(raw.gst_state_code || st.gst_state_code, 4),
        country_name: cleanStr(raw.country_name || raw.country || "India", 80) || "India",
        country: cleanStr(raw.country_name || raw.country || "India", 80) || "India",
        country_iso: cleanStr(raw.country_iso || "IN", 8).toUpperCase() || "IN",
        currency_code: cleanStr(raw.currency_code || raw.currency || "INR", 12).toUpperCase() || "INR",
        currency_name: cleanStr(raw.currency_name || "Indian Rupee", 80) || "Indian Rupee",
        geo_source: cleanStr(raw.geo_source || "admin_seed", 40)
      }
    };
  }

  const codeField = schema.codeField || "code";
  const nameField = schema.nameField || "name";
  const record_code = cleanStr(raw.record_code || raw[codeField] || raw.code, 80);
  if (!record_code) return null;
  const record_name = cleanStr(raw.record_name || raw[nameField] || raw.name || record_code, 240);
  const srcData = raw.data && typeof raw.data === "object" ? { ...raw.data } : { ...raw };
  delete srcData.record_id;
  delete srcData.company_id;
  delete srcData.master_slug;
  delete srcData.status;
  delete srcData.evidence_ref;
  if (!srcData[codeField]) srcData[codeField] = record_code;
  if (!srcData[nameField]) srcData[nameField] = record_name;
  return {
    record_code,
    record_name,
    status,
    evidence_ref: cleanStr(raw.evidence_ref || `ADMIN_SEED:${schema.code}`, 160),
    data: srcData
  };
}

function runPinCodeSeedJob(job, pool, cid, userId, opts = {}) {
  setImmediate(async () => {
    job.status = "running";
    try {
      const downloadFn = opts.downloadZip || (() => downloadGeoNamesZip(GEONAMES_IN_URL));
      const zipBuf = await downloadFn();
      const txt = extractTxtFromZipBuffer(zipBuf, "IN.txt");
      const parsedPins = parseGeoNamesIndiaText(txt);
      if (!parsedPins.length) {
        throw new Error("No valid 6-digit Indian PIN codes parsed from GeoNames IN.zip");
      }
      job.total = parsedPins.length;

      for (let i = 0; i < parsedPins.length; i += BATCH_HARD_CAP) {
        const chunk = parsedPins.slice(i, i + BATCH_HARD_CAP).map((p) => ({
          record_code: p.pin_code,
          record_name: p.area_name,
          status: "ACTIVE",
          evidence_ref: "GEONAMES:IN.zip",
          data: {
            pin_code: p.pin_code,
            area_name: p.area_name,
            areas: p.areas,
            city_name: p.city_name,
            city: p.city_name,
            district_name: p.district_name,
            district: p.district_name,
            state_name: p.state_name,
            state: p.state_name,
            state_code: p.state_code,
            gst_state_code: p.gst_state_code,
            country_name: p.country_name,
            country: p.country_name,
            country_iso: p.country_iso,
            currency_code: p.currency_code,
            currency_name: p.currency_name,
            geo_source: "geonames"
          }
        }));
        await upsertStdMasterBatch(pool, cid, "pin_code", chunk, userId);
        job.processed += chunk.length;
      }

      job.status = "completed";
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      job.status = "failed";
      job.error = sanitizeErrorMessage(err);
      job.finishedAt = new Date().toISOString();
    }
  });
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  res.setHeader("Cache-Control", "no-store");

  // Enforce Super Admin session auth
  if (user?.is_super_admin !== true) {
    return deny(res, 403, "SUPERADMIN ONLY: BULK DATA SEEDER REQUIRES SYSTEM SUPERADMIN ACCESS.");
  }

  // Optional ADMIN_SEED_TOKEN verification using constant-time comparison
  const tokenCheck = verifyOptionalSeedToken(req);
  if (!tokenCheck.ok) {
    return deny(res, 403, tokenCheck.reason);
  }

  // GET /api/admin/seed/masters
  if (req.method === "GET" && urlPath === "/api/admin/seed/masters") {
    const masters = (SCHEMAS || [])
      .map((s) => ({ slug: s.slug, code: s.code, title: s.title, codeField: s.codeField, nameField: s.nameField }))
      .sort((a, b) => (a.slug === "pin_code" ? -1 : b.slug === "pin_code" ? 1 : a.title.localeCompare(b.title)));
    return sendJson(res, 200, { success: true, masters });
  }

  // GET /api/admin/seed/jobs/:jobId
  const jobMatch = urlPath.match(/^\/api\/admin\/seed\/jobs\/([^/]+)\/?$/i);
  if (req.method === "GET" && jobMatch) {
    const jobId = decodeURIComponent(jobMatch[1]).trim();
    if (!JOB_ID_RE.test(jobId)) {
      return sendJson(res, 400, { success: false, error: "INVALID JOB ID", message: "INVALID JOB ID" });
    }
    const job = jobs.get(jobId);
    if (!job) {
      return sendJson(res, 404, { success: false, error: "SEED JOB NOT FOUND", message: "SEED JOB NOT FOUND" });
    }
    return sendJson(res, 200, { success: true, ...publicJobView(job) });
  }

  // POST /api/admin/seed/pincodes
  if (req.method === "POST" && urlPath === "/api/admin/seed/pincodes") {
    let body = {};
    try {
      body = typeof readBody === "function" ? await readBody(req, 64 * 1024) : {};
    } catch {
      body = {};
    }
    if (!pool || typeof pool.query !== "function") {
      return sendJson(res, 503, { success: false, error: "DATABASE UNAVAILABLE", message: "DATABASE UNAVAILABLE" });
    }
    const requestedCid = Number(body?.companyId) || 0;
    const cid = typeof resolveAuthorizedCompanyId === "function"
      ? await resolveAuthorizedCompanyId(req, user, session, requestedCid || undefined)
      : (requestedCid || Number(session?.company_id) || 1);
    if (!cid) {
      return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST.");
    }

    const job = createJob("pin_code_geonames", cid);
    runPinCodeSeedJob(job, pool, cid, user?.user_id || null, ctx._testHooks || {});
    return sendJson(res, 202, { success: true, jobId: job.jobId, status: job.status });
  }

  // POST /api/admin/seed/master-batch
  if (req.method === "POST" && urlPath === "/api/admin/seed/master-batch") {
    if (!pool || typeof pool.query !== "function") {
      return sendJson(res, 503, { success: false, error: "DATABASE UNAVAILABLE", message: "DATABASE UNAVAILABLE" });
    }
    let body;
    try {
      body = await readBody(req, 4 * 1024 * 1024);
    } catch {
      return sendJson(res, 400, { success: false, error: "INVALID OR OVERSIZED JSON BODY", message: "INVALID OR OVERSIZED JSON BODY" });
    }

    const masterSlug = cleanStr(body?.masterSlug, 64);
    const schema = BY_SLUG[masterSlug];
    if (!schema) {
      return sendJson(res, 400, { success: false, error: `UNKNOWN MASTER SLUG: ${masterSlug}`, message: `UNKNOWN MASTER SLUG: ${masterSlug}` });
    }

    const rawRows = Array.isArray(body?.rows) ? body.rows : null;
    if (!rawRows || !rawRows.length) {
      return sendJson(res, 400, { success: false, error: "rows MUST BE A NON-EMPTY ARRAY", message: "rows MUST BE A NON-EMPTY ARRAY" });
    }
    if (rawRows.length > BATCH_HARD_CAP) {
      return sendJson(res, 400, {
        success: false,
        error: `MAXIMUM ${BATCH_HARD_CAP} ROWS PER HTTP CALL`,
        message: `MAXIMUM ${BATCH_HARD_CAP} ROWS PER HTTP CALL`
      });
    }

    const requestedCid = Number(body?.companyId) || 0;
    const cid = typeof resolveAuthorizedCompanyId === "function"
      ? await resolveAuthorizedCompanyId(req, user, session, requestedCid || undefined)
      : (requestedCid || Number(session?.company_id) || 1);
    if (!cid) {
      return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST.");
    }

    const batchSize = Math.min(Math.max(Number(body?.batchSize) || BATCH_HARD_CAP, 1), BATCH_HARD_CAP);
    const dedup = new Map();
    let skipped = 0;
    for (const raw of rawRows) {
      const norm = normalizeGenericRow(schema, raw);
      if (!norm) {
        skipped++;
        continue;
      }
      dedup.set(norm.record_code, norm);
    }
    const cleanRows = [...dedup.values()];
    if (!cleanRows.length) {
      return sendJson(res, 400, {
        success: false,
        error: "NO VALID ROWS IN BATCH",
        message: "NO VALID ROWS IN BATCH",
        received: rawRows.length,
        skipped
      });
    }

    try {
      let upserted = 0;
      for (let i = 0; i < cleanRows.length; i += batchSize) {
        const chunk = cleanRows.slice(i, i + batchSize);
        upserted += await upsertStdMasterBatch(pool, cid, masterSlug, chunk, user?.user_id || null);
      }
      return sendJson(res, 200, {
        success: true,
        masterSlug,
        received: rawRows.length,
        processed: cleanRows.length,
        upserted,
        skipped
      });
    } catch (err) {
      const safeMsg = sanitizeErrorMessage(err);
      return sendJson(res, 500, { success: false, error: safeMsg, message: safeMsg });
    }
  }

  return deny(res, 404, "ADMIN SEED ENDPOINT NOT FOUND");
}

module.exports = {
  handle,
  extractTxtFromZipBuffer,
  parseGeoNamesIndiaText,
  resolveIndianState,
  upsertStdMasterBatch,
  verifyOptionalSeedToken,
  _jobs: jobs
};
