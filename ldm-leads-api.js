"use strict";

/**
 * RAJA ERP — LDM-01 Lead Management API (Clean 12-Field Spec)
 *
 * - Reuses existing public.leads and public.lead_sources (LSM-01) tables — NO duplicate lead table!
 * - Links Type of Enquiry dropdown to ETP-01 (public.erp_std_master_records, master_slug='enquiry_type') in Group 03.
 * - Provides deterministic, zero-AI Company Name core normalization (strips M/s, Pvt Ltd, (P) Ltd, Private Limited, Ltd, LLP, etc.).
 * - 3-level duplicate engine + red-flag rejection + separate tab routing:
 *     bucket = "new"       -> Clean lead ready for Lead Register
 *     bucket = "duplicate" -> Level-2 exact fingerprint, Mobile+Email match, Mobile match, or Email match
 *     bucket = "possible"  -> Level-3 core Company Name match across same/different sources (for review)
 *     bucket = "rejected"  -> Empty row, missing BOTH Mobile & Email (Red Flag), invalid Source ID, invalid Email/Mobile, or Level-1 Source+Ref block
 * - Generates Lead_Import_Template.xlsx with real Excel Data Validation dropdowns + live VLOOKUP formulas:
 *     =IF(B2="","",IFERROR(VLOOKUP(B2,LSM_01_Sources!$A$2:$B$<N>,2,FALSE),"INVALID SOURCE ID"))
 */

const crypto = require("crypto");
const ExcelJS = require("exceljs");
const { registerResource } = require("./security-registry");
const BULK_DELETE_CHUNK_SIZE = 250;

const DEFAULT_SOURCES = [
  { source_code: "SRC-001", source_name: "Market Survey", source_description: "Field or market survey data collection" },
  { source_code: "SRC-002", source_name: "Customer Referral", source_description: "Referred by existing customer" },
  { source_code: "SRC-003", source_name: "Business Directory", source_description: "Directory / Yellow Pages / B2B listing" },
  { source_code: "SRC-004", source_name: "Website Enquiry", source_description: "Inbound lead from website" },
  { source_code: "SRC-005", source_name: "Google Search", source_description: "Organic / paid search lead" },
  { source_code: "SRC-006", source_name: "LinkedIn", source_description: "LinkedIn outreach or inbound" },
  { source_code: "SRC-007", source_name: "Social Media", source_description: "Facebook / Instagram / X / WhatsApp" },
  { source_code: "SRC-008", source_name: "Email Enquiry", source_description: "Direct email inquiry" },
  { source_code: "SRC-009", source_name: "Telephone Enquiry", source_description: "Inbound phone call" },
  { source_code: "SRC-010", source_name: "Business Agent", source_description: "Introduced by broker / business agent" },
  { source_code: "SRC-011", source_name: "Tender / RFQ", source_description: "Tender portal or RFQ invitation" },
  { source_code: "SRC-012", source_name: "Exhibition / Trade Fair", source_description: "Expo, seminar or trade event" },
  { source_code: "SRC-013", source_name: "Direct Walk-in", source_description: "Office / branch walk-in" },
  { source_code: "SRC-014", source_name: "Other Sources", source_description: "Miscellaneous channel" }
];

const DEFAULT_ENQUIRY_TYPES = [
  { code: "ENQ-001", name: "Transportation Service" },
  { code: "ENQ-002", name: "Warehousing Service" },
  { code: "ENQ-003", name: "3PL Service" },
  { code: "ENQ-004", name: "CFA Service" },
  { code: "ENQ-005", name: "Supply Chain Management" },
  { code: "ENQ-006", name: "International Freight Forwarding" },
  { code: "ENQ-007", name: "Material Handling" },
  { code: "ENQ-008", name: "Multiple Services" },
  { code: "ENQ-009", name: "Other Services" },
  { code: "ENQ-010", name: "Requirement Not Identified" }
];

let schemaReady = false;
let schemaPromise = null;

// Clean per-company in-memory store ONLY when running without DB env vars (preview mode)
const memStores = new Map();
function getMemStore(cid) {
  const k = String(cid || 1);
  if (!memStores.has(k)) {
    memStores.set(k, {
      seq: { lead: 0, src: DEFAULT_SOURCES.length, enq: DEFAULT_ENQUIRY_TYPES.length },
      sources: DEFAULT_SOURCES.map((s, i) => ({
        source_id: i + 1,
        source_code: s.source_code,
        source_name: s.source_name,
        source_description: s.source_description,
        status: "Active"
      })),
      enquiryTypes: DEFAULT_ENQUIRY_TYPES.map((e, i) => ({
        record_id: i + 1,
        code: e.code,
        name: e.name,
        status: "ACTIVE"
      })),
      leads: []
    });
  }
  return memStores.get(k);
}

function cleanStr(v, max = 250) {
  if (v === undefined || v === null) return "";
  return String(v).replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanText(v, max = 2000) {
  if (v === undefined || v === null) return "";
  return String(v).trim().slice(0, max);
}

function safeExcelCell(v) {
  const s = v === undefined || v === null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function isDbActive(pool, hasDatabaseConfig) {
  return Boolean(hasDatabaseConfig && pool && typeof pool.query === "function");
}

function actorName(user) {
  return cleanStr(user?.full_name || user?.name || user?.username || "System", 120) || "System";
}

function actorId(user) {
  const n = Number(user?.user_id || user?.id || 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normMobile(v) {
  const d = String(v || "").replace(/\D+/g, "");
  if (!d) return "";
  if (d.length > 10 && d.startsWith("91")) return d.slice(-10);
  if (d.length > 10 && d.startsWith("0")) return d.replace(/^0+/, "").slice(-10);
  return d.length > 10 ? d.slice(-10) : d;
}

function isValidMobile(v) {
  if (!v) return true; // optional individually
  const d = normMobile(v);
  return d.length >= 7 && d.length <= 15;
}

function normEmail(v) {
  const s = String(v || "").trim().toLowerCase();
  if (!s) return "";
  return s;
}

function isValidEmail(v) {
  if (!v) return true; // optional individually
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim());
}

/**
 * Deterministic Company Name core normalizer (ZERO AI needed!).
 * Strips honorific prefixes (M/s, Messrs, Shri, The, etc.) and trailing entity suffixes
 * (Private Limited, Pvt Ltd, (P) Ltd, Limited, Ltd, LLP, OPC, Inc, Corp, Co, etc.).
 * Does NOT do single-word partial matching — requires exact core company name equality!
 *
 * Examples:
 *   "M/s. Raja Logistics (P) Ltd."       -> "rajalogistics"
 *   "RAJA LOGISTICS PRIVATE LIMITED"     -> "rajalogistics"
 *   "Raja Logistics Pvt. Ltd"            -> "rajalogistics"
 *   "Raja Logistics"                     -> "rajalogistics"
 *   "Raja Logistics Express"             -> "rajalogisticsexpress" (DISTINCT — not false-matched!)
 */
function normCompanyCore(val) {
  let s = String(val || "").toLowerCase().trim();
  if (!s) return "";
  s = s.replace(/&/g, " and ");
  s = s.replace(/\(p\)\s*\.?\s*ltd\.?/gi, " ");
  s = s.replace(/\(pvt\)\s*\.?\s*ltd\.?/gi, " ");
  s = s.replace(/[().,/\\'"`\-_]+/g, " ");
  s = s.replace(/\s+/g, " ").trim();

  // Strip leading honorifics repeatedly
  const prefixRe = /^(?:m\s+s|ms|messrs|shri|sri|smt|mr|mrs|dr|the)\s+/i;
  let guard = 0;
  while (prefixRe.test(s) && guard++ < 4) {
    s = s.replace(prefixRe, "").trim();
  }

  // Strip trailing legal entity suffixes repeatedly (e.g., "pvt ltd", "private limited", "llp")
  const suffixRe = /\s+(?:private\s+limited|pvt\s+limited|private\s+ltd|pvt\s+ltd|p\s+ltd|p\s+limited|pvtltd|limited\s+liability\s+partnership|l\s+l\s+p|llp|limited|ltd|one\s+person\s+company|opc|incorporated|inc|corporation|corp|company|co|enterprises?\s+pvt\s+ltd)$/i;
  guard = 0;
  while (suffixRe.test(s) && guard++ < 5) {
    s = s.replace(suffixRe, "").trim();
  }
  return s.replace(/[^a-z0-9]/g, "");
}

function normPlain(v) {
  return String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Deterministic Level-2 duplicate fingerprint.
 * Excludes lead_id, upload date, collection date, and remarks so re-uploading the exact
 * same lead 100 times produces the exact same SHA-256 hash.
 */
function buildDuplicateFingerprint({ source_code, business_name, contact_person, mobile_number, email_id, address }) {
  const parts = [
    normPlain(source_code),
    normCompanyCore(business_name),
    normPlain(contact_person),
    normMobile(mobile_number),
    normEmail(email_id),
    normPlain(address)
  ];
  if (parts.slice(1).every((p) => !p)) return "";
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 48);
}

function formatLeadCode(n) {
  const d = new Date();
  const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
  return `LD-${ym}-${String(n).padStart(4, "0")}`;
}

function parseDateIso(v) {
  if (!v) return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Support DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${String(dmy[2]).padStart(2, "0")}-${String(dmy[1]).padStart(2, "0")}`;
    return Number.isNaN(new Date(iso).getTime()) ? null : iso;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function readCellText(cell) {
  if (!cell) return "";
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v.result !== undefined && v.result !== null) return String(v.result).trim();
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text || "").join("").trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.formula && v.result === undefined) return "";
  }
  return String(v).trim();
}

/**
 * 3-Level Duplicate + Red-Flag Classification
 * Returns:
 *   { bucket: "new" | "duplicate" | "possible" | "rejected", level: 0|1|2|3, reason: string, matched_lead_code: string, matched_lead_id: number|null }
 */
function classifyCandidate(candidate, existingPool, sourceMapByCode, { isUpdateMode = false } = {}) {
  const srcCode = cleanStr(candidate.source_code, 40).toUpperCase();
  const srcRef = cleanStr(candidate.source_record_ref, 180);
  const biz = cleanStr(candidate.business_name, 240);
  const person = cleanStr(candidate.contact_person, 180);
  const mobileRaw = cleanStr(candidate.mobile_number, 60);
  const emailRaw = cleanStr(candidate.email_id, 180);
  const addr = cleanText(candidate.address, 1500);

  // Empty check
  if (!biz && !person && !mobileRaw && !emailRaw && !addr) {
    return { bucket: "rejected", level: 0, reason: "RED FLAG: Completely empty row", matched_lead_code: "", matched_lead_id: null };
  }

  // Conditional identity check
  if (!biz && !person && !mobileRaw && !emailRaw) {
    return { bucket: "rejected", level: 0, reason: "RED FLAG: Missing Company Name, Contact Person, Mobile & Email", matched_lead_code: "", matched_lead_id: null };
  }

  // User strict rule: if BOTH Mobile and Email are missing -> Red Flag & reject!
  if (!mobileRaw && !emailRaw) {
    return { bucket: "rejected", level: 0, reason: "RED FLAG: Both Mobile Number and Email ID are missing", matched_lead_code: "", matched_lead_id: null };
  }

  // Source ID check (must exist & be Active in LSM-01)
  if (!srcCode) {
    return { bucket: "rejected", level: 0, reason: "RED FLAG: Source ID is mandatory (select active source from LSM-01)", matched_lead_code: "", matched_lead_id: null };
  }
  if (!sourceMapByCode.has(srcCode)) {
    return { bucket: "rejected", level: 0, reason: `RED FLAG: Invalid / Inactive Source ID "${srcCode}" (must be Active in LSM-01)`, matched_lead_code: "", matched_lead_id: null };
  }

  // Enquiry Type check (if supplied, must exist & be Active in ETP-01)
  if (candidate.enquiry_type_invalid) {
    return { bucket: "rejected", level: 0, reason: `RED FLAG: Invalid / Inactive Type of Enquiry "${candidate.enquiry_type_invalid}" (must be Active in ETP-01)`, matched_lead_code: "", matched_lead_id: null };
  }

  // Format checks
  if (mobileRaw && !isValidMobile(mobileRaw)) {
    return { bucket: "rejected", level: 0, reason: `RED FLAG: Invalid Mobile Number "${mobileRaw}"`, matched_lead_code: "", matched_lead_id: null };
  }
  if (emailRaw && !isValidEmail(emailRaw)) {
    return { bucket: "rejected", level: 0, reason: `RED FLAG: Invalid Email ID "${emailRaw}"`, matched_lead_code: "", matched_lead_id: null };
  }

  const cCore = normCompanyCore(biz);
  const cMob = normMobile(mobileRaw);
  const cEmail = normEmail(emailRaw);
  const cRefLow = srcRef.toLowerCase();
  const cFp = buildDuplicateFingerprint({ source_code: srcCode, business_name: biz, contact_person: person, mobile_number: mobileRaw, email_id: emailRaw, address: addr });

  if (isUpdateMode) {
    return { bucket: "new", level: 0, reason: "Ready for update match", matched_lead_code: "", matched_lead_id: null };
  }

  let possibleMatch = null;
  const selfId = Number(candidate.exclude_lead_id || 0);

  for (const ex of existingPool) {
    if (selfId && Number(ex.lead_id) === selfId) continue;
    if (ex.record_status && ex.record_status !== "Active") continue;

    const exSrc = cleanStr(ex.source_code, 40).toUpperCase();
    const exRefLow = cleanStr(ex.source_record_ref, 180).toLowerCase();
    const exMob = normMobile(ex.contact_number || ex.mobile_number);
    const exEmail = normEmail(ex.email_id || ex.email);
    const exCore = normCompanyCore(ex.company_name || ex.business_name);
    const exFp = ex.duplicate_fingerprint || buildDuplicateFingerprint({
      source_code: exSrc,
      business_name: ex.company_name || ex.business_name,
      contact_person: ex.contact_person_name || ex.contact_person,
      mobile_number: exMob,
      email_id: exEmail,
      address: ex.address
    });
    const refLabel = ex.lead_code || ex._rowLabel || "Existing Lead";

    // Level 1: Company Scope + Source ID + Source Record Reference -> BLOCK (rejected)
    if (cRefLow && exRefLow && exSrc === srcCode && exRefLow === cRefLow) {
      return {
        bucket: "rejected",
        level: 1,
        reason: `LEVEL 1 BLOCK: Same Source Record Reference (${srcCode} / ${srcRef}) already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }

    // Level 2A: Exact normalized fingerprint match -> DUPLICATE tab
    if (cFp && exFp && cFp === exFp) {
      return {
        bucket: "duplicate",
        level: 2,
        reason: `LEVEL 2 EXACT DUPLICATE: Identical record already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }

    // Level 2B: Mobile + Email BOTH match -> DUPLICATE tab
    if (cMob && exMob && cMob.length >= 7 && cMob === exMob && cEmail && exEmail && cEmail === exEmail) {
      return {
        bucket: "duplicate",
        level: 2,
        reason: `DUPLICATE [Mobile + Email]: Matches ${refLabel} (${mobileRaw} / ${emailRaw})`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }

    // Level 2C: Mobile Number match -> DUPLICATE tab ("ek hi rakkhenge baki ko hatayenge")
    if (cMob && exMob && cMob.length >= 7 && cMob === exMob) {
      return {
        bucket: "duplicate",
        level: 2,
        reason: `DUPLICATE [Mobile Number]: Same mobile (${mobileRaw}) already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }

    // Level 2D: Email ID match -> DUPLICATE tab
    if (cEmail && exEmail && cEmail === exEmail) {
      return {
        bucket: "duplicate",
        level: 2,
        reason: `DUPLICATE [Email ID]: Same email (${emailRaw}) already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }

    // Level 3: Exact normalized Core Company Name match (strips M/s, Pvt Ltd, (P) Ltd, Private Limited, Ltd, LLP)
    if (!possibleMatch && cCore && exCore && cCore.length >= 2 && cCore === exCore) {
      possibleMatch = {
        bucket: "possible",
        level: 3,
        reason: `POSSIBLE DUPLICATE [Company Name]: "${biz}" matches "${ex.company_name || ex.business_name}" (${refLabel})`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null
      };
    }
  }

  if (possibleMatch) return possibleMatch;
  return { bucket: "new", level: 0, reason: "Ready to import", matched_lead_code: "", matched_lead_id: null };
}

function isDbUnavailableError(err) {
  const code = String(err?.code || "").toUpperCase();
  return [
    "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "EPIPE",
    "57P01", "57P02", "57P03", "08000", "08001", "08003", "08004",
    "08006", "53300", "53400", "57014"
  ].includes(code) || /connection terminated|connection refused|too many clients|server closed the connection/i.test(String(err?.message || ""));
}

async function getTableColumns(qClient, bareTableName) {
  const reg = await qClient.query(`SELECT to_regclass($1) IS NOT NULL AS tbl_exists`, [`public.${bareTableName}`]);
  if (!reg.rows[0]?.tbl_exists) return null;
  const colsRes = await qClient.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [bareTableName]
  );
  return new Set(colsRes.rows.map((r) => String(r.column_name || "").toLowerCase()));
}

async function ensureSchema(pool) {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const leadsReg = await pool.query(`SELECT to_regclass('public.leads') IS NOT NULL AS tbl_exists`).catch(() => ({ rows: [{ tbl_exists: false }] }));
    if (leadsReg.rows[0]?.tbl_exists) {
      const alters = [
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_code VARCHAR(40) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_record_ref VARCHAR(180) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_id VARCHAR(180) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS enquiry_type_code VARCHAR(40) DEFAULT 'ENQ-010'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS enquiry_type_name VARCHAR(160) DEFAULT 'Requirement Not Identified'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS collection_date DATE`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS duplicate_fingerprint VARCHAR(128) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS record_status VARCHAR(32) NOT NULL DEFAULT 'Active'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS duplicate_reason TEXT DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS matched_lead_code VARCHAR(40) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS remarks TEXT DEFAULT ''`
      ];
      for (const q of alters) {
        try {
          await pool.query(q);
        } catch (altErr) {
          console.warn("[LDM-SCHEMA-ALTER]", altErr?.code || "", altErr?.message || altErr);
        }
      }
      try {
        await pool.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_source_ref_active
          ON public.leads (company_id, UPPER(TRIM(COALESCE(source_code,''))), LOWER(TRIM(source_record_ref)))
          WHERE COALESCE(TRIM(source_record_ref), '') <> '' AND COALESCE(record_status, 'Active') = 'Active'
        `);
      } catch (idxErr) {
        console.warn("[LDM-SCHEMA-UX-REF]", idxErr?.code || "", idxErr?.message || idxErr);
      }
      try {
        await pool.query(`
          CREATE INDEX IF NOT EXISTS ix_leads_dup_fp
          ON public.leads (company_id, duplicate_fingerprint)
          WHERE COALESCE(duplicate_fingerprint, '') <> ''
        `);
      } catch (idxErr) {
        console.warn("[LDM-SCHEMA-IX-FP]", idxErr?.code || "", idxErr?.message || idxErr);
      }
    } else {
      console.warn("[LDM-SCHEMA] public.leads table does not exist yet; skipping LDM-01 alters.");
    }

    try {
      const srcReg = await pool.query(`SELECT to_regclass('public.lead_sources') IS NOT NULL AS tbl_exists`);
      if (srcReg.rows[0]?.tbl_exists) {
        const srcAlters = [
          `ALTER TABLE public.lead_sources ADD COLUMN IF NOT EXISTS source_description TEXT NOT NULL DEFAULT ''`,
          `ALTER TABLE public.lead_sources ADD COLUMN IF NOT EXISTS modified_by VARCHAR(120)`,
          `ALTER TABLE public.lead_sources ADD COLUMN IF NOT EXISTS modified_by_user_id BIGINT`,
          `ALTER TABLE public.lead_sources ADD COLUMN IF NOT EXISTS modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
        ];
        for (const q of srcAlters) {
          try { await pool.query(q); } catch (altErr) {
            console.warn("[LDM-SCHEMA-SRC-ALTER]", altErr?.code || "", altErr?.message || altErr);
          }
        }
      }
    } catch (srcChkErr) {
      console.warn("[LDM-SCHEMA-SRC]", srcChkErr?.code || "", srcChkErr?.message || srcChkErr);
    }

    try {
      const rbacChk = await pool.query(`
        SELECT
          (to_regclass('public.erp_modules') IS NOT NULL
           AND to_regclass('public.erp_resources') IS NOT NULL
           AND to_regclass('public.erp_actions') IS NOT NULL
           AND to_regclass('public.erp_resource_actions') IS NOT NULL) AS ready
      `);
      if (rbacChk.rows[0]?.ready) {
        await registerResource(pool, {
          moduleCode: "MST",
          moduleName: "MASTER",
          moduleOrder: 3,
          resourceCode: "MST_LEAD_SOURCE",
          resourceName: "Lead Source Master (LSM-01)",
          resourceType: "FORM",
          resourceOrder: 12,
          actions: [
            { code: "VIEW", name: "View", order: 1 },
            { code: "ENTRY", name: "Create / Entry", order: 2 },
            { code: "EDIT", name: "Edit", order: 3 },
            { code: "DELETE", name: "Delete", order: 4 }
          ]
        });
        await registerResource(pool, {
          moduleCode: "CRM",
          moduleName: "CRM",
          moduleOrder: 2,
          resourceCode: "CRM_LEAD",
          resourceName: "Lead Management (LDM-01)",
          resourceType: "FORM",
          resourceOrder: 6,
          actions: [
            { code: "VIEW", name: "View", order: 1 },
            { code: "ENTRY", name: "Create / Entry", order: 2 },
            { code: "EDIT", name: "Edit", order: 3 },
            { code: "DELETE", name: "Delete", order: 4 }
          ]
        });
      }
    } catch (regErr) {
      console.warn("[LDM-RBAC-REG]", regErr?.code || "", regErr?.message || regErr);
    }

    if (leadsReg.rows[0]?.tbl_exists) {
      schemaReady = true;
    }
  })().catch((err) => {
    console.warn("[LDM-SCHEMA-INIT]", err?.code || "", err?.message || err);
  }).finally(() => {
    schemaPromise = null;
  });
  return schemaPromise;
}

const seededEnqCompanies = new Set();
async function seedEnquiryTypesIfEmpty(pool, cid, meId = null) {
  const key = String(cid);
  if (seededEnqCompanies.has(key)) return;
  seededEnqCompanies.add(key);
  try {
    const chk = await pool.query(`SELECT COUNT(*)::int AS n FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug='enquiry_type'`, [cid]);
    if (Number(chk.rows[0]?.n || 0) > 0) return;
    for (const e of DEFAULT_ENQUIRY_TYPES) {
      await pool.query(
        `INSERT INTO public.erp_std_master_records (company_id, master_slug, record_code, record_name, data, status, created_by, updated_by)
         VALUES ($1,'enquiry_type',$2,$3,$4::jsonb,'ACTIVE',$5,$5)
         ON CONFLICT (company_id, master_slug, record_code) DO NOTHING`,
        [cid, e.code, e.name, JSON.stringify({ enquiry_type_code: e.code, enquiry_type_name: e.name, description: "Default CRM enquiry type (ETP-01)" }), meId]
      );
    }
  } catch (err) {
    console.warn("[LDM-ETP01-SEED]", err?.message || err);
  }
}

async function seedDefaultMastersIfEmpty(pool, cid, meName, meId) {
  // Non-destructive: ON CONFLICT DO NOTHING so existing user masters are NEVER overwritten!
  for (const s of DEFAULT_SOURCES) {
    try {
      await pool.query(
        `INSERT INTO public.lead_sources (company_id, source_code, source_name, source_description, status, created_by, created_by_user_id)
         VALUES ($1,$2,$3,$4,'Active',$5,$6)
         ON CONFLICT DO NOTHING`,
        [cid, s.source_code, s.source_name, s.source_description, meName, meId]
      );
    } catch {}
  }
  await seedEnquiryTypesIfEmpty(pool, cid, meId);
}

async function fetchMasters(pool, cid, dbActive, meName, meId) {
  if (!dbActive) {
    const st = getMemStore(cid);
    return {
      sources: st.sources.filter((s) => String(s.status || "Active").toUpperCase() === "ACTIVE"),
      enquiryTypes: st.enquiryTypes.filter((e) => String(e.status || "ACTIVE").toUpperCase() === "ACTIVE")
    };
  }
  const srcCheck = await pool.query(`SELECT COUNT(*)::int AS n FROM public.lead_sources WHERE company_id=$1`, [cid]);
  const enqCheck = await pool.query(`SELECT COUNT(*)::int AS n FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug='enquiry_type'`, [cid]).catch(() => ({ rows: [{ n: 0 }] }));
  if (Number(srcCheck.rows[0]?.n || 0) === 0 || Number(enqCheck.rows[0]?.n || 0) === 0) {
    await seedDefaultMastersIfEmpty(pool, cid, meName, meId);
  }
  const sr = await pool.query(
    `SELECT source_id, source_code, source_name, source_description, status
     FROM public.lead_sources
     WHERE company_id=$1 AND COALESCE(UPPER(status),'ACTIVE') = 'ACTIVE'
     ORDER BY source_code ASC, source_name ASC`,
    [cid]
  );
  const er = await pool.query(
    `SELECT record_id, record_code AS code, record_name AS name, status
     FROM public.erp_std_master_records
     WHERE company_id=$1 AND master_slug='enquiry_type' AND UPPER(status) = 'ACTIVE'
     ORDER BY record_code ASC, record_name ASC`,
    [cid]
  ).catch(() => ({ rows: [] }));

  return { sources: sr.rows || [], enquiryTypes: er.rows || [] };
}

async function fetchAllLeads(pool, cid, dbActive) {
  if (!dbActive) return getMemStore(cid).leads;
  const r = await pool.query(
    `SELECT lead_id, lead_code, source_id, source_code, lead_source, source_record_ref,
            company_name, contact_person_name, contact_number, email_id, address,
            enquiry_type_code, enquiry_type_name, collection_date, remarks,
            duplicate_fingerprint, record_status, duplicate_reason, matched_lead_code,
            created_by, created_at, updated_at
     FROM public.leads
     WHERE company_id=$1
     ORDER BY lead_id DESC
     LIMIT 5000`,
    [cid]
  );
  return r.rows || [];
}

function normalizeOutRow(r) {
  return {
    lead_id: Number(r.lead_id),
    lead_code: r.lead_code || "",
    source_id: r.source_id ? Number(r.source_id) : null,
    source_code: r.source_code || "",
    source_name: r.lead_source || r.source_name || "",
    source_record_ref: r.source_record_ref || "",
    business_name: r.company_name || r.business_name || "",
    contact_person: r.contact_person_name || r.contact_person || "",
    mobile_number: r.contact_number || r.mobile_number || "",
    email_id: r.email_id || r.email || "",
    address: r.address || "",
    enquiry_type_code: r.enquiry_type_code || "ENQ-010",
    enquiry_type_name: r.enquiry_type_name || "Requirement Not Identified",
    collection_date: r.collection_date ? String(r.collection_date).slice(0, 10) : "",
    remarks: r.remarks || r.latest_remark || "",
    record_status: r.record_status || "Active",
    duplicate_reason: r.duplicate_reason || "",
    matched_lead_code: r.matched_lead_code || "",
    created_by: r.created_by || "",
    created_at: r.created_at || "",
    updated_at: r.updated_at || ""
  };
}

/**
 * Generates Lead_Import_Template.xlsx with:
 * - Sheet 1: Lead_Import (exact 12 columns, Excel Data Validation dropdowns, LIVE VLOOKUP formulas for Source Name!)
 * - Sheet 2: LSM_01_Sources (exhaustive pull from Lead Source Master!)
 * - Sheet 3: Enquiry_Types (exhaustive pull from ETP-01 Group 03 Master!)
 * - Sheet 4: Instructions
 */
async function buildLeadTemplateWorkbook(sources, enquiryTypes) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.calcProperties.fullCalcOnLoad = true;

  // Sheet 1: Lead_Import
  const ws = wb.addWorksheet("Lead_Import");
  ws.columns = [
    { header: "Lead ID", key: "lead_id", width: 18 },
    { header: "Source ID", key: "source_id", width: 14 },
    { header: "Source Name", key: "source_name", width: 26 },
    { header: "Source Record Reference", key: "source_record_ref", width: 24 },
    { header: "Customer / Company Name", key: "business_name", width: 30 },
    { header: "Contact Person Name", key: "contact_person", width: 24 },
    { header: "Mobile Number", key: "mobile_number", width: 18 },
    { header: "Email ID", key: "email_id", width: 26 },
    { header: "Address", key: "address", width: 34 },
    { header: "Type of Enquiry", key: "enquiry_type", width: 30 },
    { header: "Lead Collection Date", key: "collection_date", width: 20 },
    { header: "Remarks", key: "remarks", width: 28 }
  ];

  // Header styling
  const hdr = ws.getRow(1);
  hdr.height = 24;
  hdr.eachCell((cell, col) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    const isAuto = col === 1 || col === 3;
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: isAuto ? "FF334155" : (col === 2 ? "FF0F766E" : "FF193247") }
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } }
    };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];

  // Sheet 2: LSM_01_Sources (exhaustive master pull)
  const wsSrc = wb.addWorksheet("LSM_01_Sources");
  wsSrc.columns = [
    { header: "Source ID", key: "source_code", width: 16 },
    { header: "Source Name", key: "source_name", width: 30 },
    { header: "Status", key: "status", width: 12 },
    { header: "Description", key: "source_description", width: 42 }
  ];
  wsSrc.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  wsSrc.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  wsSrc.views = [{ state: "frozen", ySplit: 1 }];
  const safeSources = sources.length ? sources : DEFAULT_SOURCES.map((s) => ({ ...s, status: "Active" }));
  safeSources.forEach((s) => {
    wsSrc.addRow({
      source_code: safeExcelCell(s.source_code),
      source_name: safeExcelCell(s.source_name),
      status: safeExcelCell(s.status || "Active"),
      source_description: safeExcelCell(s.source_description || "")
    });
  });
  const srcEndRow = Math.max(2, safeSources.length + 1);

  // Sheet 3: Enquiry_Types (exhaustive pull from ETP-01 Group 03)
  const wsEnq = wb.addWorksheet("Enquiry_Types");
  wsEnq.columns = [
    { header: "Code", key: "code", width: 14 },
    { header: "Enquiry Type / Service Name", key: "name", width: 36 },
    { header: "Status", key: "status", width: 12 }
  ];
  wsEnq.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  wsEnq.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  wsEnq.views = [{ state: "frozen", ySplit: 1 }];
  const safeEnq = enquiryTypes.length ? enquiryTypes : DEFAULT_ENQUIRY_TYPES.map((e) => ({ ...e, status: "ACTIVE" }));
  safeEnq.forEach((e) => {
    wsEnq.addRow({
      code: safeExcelCell(e.code),
      name: safeExcelCell(e.name),
      status: safeExcelCell(e.status || "ACTIVE")
    });
  });
  const enqEndRow = Math.max(2, safeEnq.length + 1);

  // Add LIVE VLOOKUP formulas + dropdown data validations on rows 2..501
  for (let r = 2; r <= 501; r++) {
    // Col A: Auto-generated note styling
    const aCell = ws.getCell(`A${r}`);
    aCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    aCell.font = { color: { argb: "FF64748B" } };

    // Col B: Source ID dropdown from LSM_01_Sources!A2:A<srcEndRow>
    const bCell = ws.getCell(`B${r}`);
    bCell.dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`LSM_01_Sources!$A$2:$A$${srcEndRow}`],
      showErrorMessage: true,
      errorTitle: "Invalid Source ID",
      error: "Select a valid Source ID from LSM-01 Lead Source Master (see LSM_01_Sources tab)."
    };

    // Col C: LIVE VLOOKUP formula auto-capturing Source Name!
    const cCell = ws.getCell(`C${r}`);
    cCell.value = {
      formula: `IF(B${r}="","",IFERROR(VLOOKUP(B${r},LSM_01_Sources!$A$2:$B$${srcEndRow},2,FALSE),"INVALID SOURCE ID"))`,
      result: ""
    };
    cCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0FDF4" } };
    cCell.font = { color: { argb: "FF166534" }, bold: true };

    // Col G: Mobile Number stored as text so Excel never uses scientific notation
    ws.getCell(`G${r}`).numFmt = "@";

    // Col J: Type of Enquiry dropdown from Enquiry_Types!B2:B<enqEndRow>
    ws.getCell(`J${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Enquiry_Types!$B$2:$B$${enqEndRow}`],
      showErrorMessage: true,
      errorTitle: "Invalid Enquiry Type",
      error: "Select a valid Type of Enquiry from the Enquiry_Types tab (ETP-01 Master)."
    };

    // Col K: Date format
    ws.getCell(`K${r}`).numFmt = "yyyy-mm-dd";
  }

  // Sheet 4: Instructions
  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ header: "Rule / Field", key: "rule", width: 32 }, { header: "Details", key: "detail", width: 82 }];
  ins.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ins.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  const notes = [
    ["Lead ID (Col A)", "Leave BLANK for new leads — system auto-generates LD-YYYYMM-XXXX on import. Fill only when using Update Existing Lead mode."],
    ["Source ID (Col B) *", "Select from dropdown (linked live to LSM-01 Lead Source Master / LSM_01_Sources tab). Mandatory."],
    ["Source Name (Col C)", "DO NOT edit! Auto-populated via live VLOOKUP formula when Source ID is entered in Col B."],
    ["Source Record Reference (Col D)", "Optional stable channel ID (e.g., tender no., RFQ id, directory ID). Same Company + Source ID + Reference is strictly blocked (Level 1)."],
    ["Mobile / Email (Col G & H)", "RED FLAG rule: Rows missing BOTH Mobile Number AND Email ID are automatically rejected."],
    ["Duplicate Rules (Auto-Separated Tabs)", "Duplicate Mobile Number, Duplicate Email ID, Mobile+Email match, or Exact Fingerprint match go straight to the Duplicate Leads tab. Normalized Company Name match (ignoring M/s, Pvt Ltd, (P) Ltd, Private Limited, Ltd, LLP) goes to Possible Duplicates for review."],
    ["Type of Enquiry (Col J)", "Select from dropdown (ETP-01 Master in Group 03). Blank defaults to 'Requirement Not Identified'."],
    ["Lead Collection Date (Col K)", "Optional date in YYYY-MM-DD format."]
  ];
  notes.forEach(([rule, detail]) => ins.addRow({ rule, detail }));

  return wb.xlsx.writeBuffer();
}

async function buildExportWorkbook(rows, sheetTitle = "Lead_Register") {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet(sheetTitle.slice(0, 31));
  ws.columns = [
    { header: "Lead ID", key: "lead_code", width: 16 },
    { header: "Source ID", key: "source_code", width: 12 },
    { header: "Source Name", key: "source_name", width: 22 },
    { header: "Source Record Reference", key: "source_record_ref", width: 22 },
    { header: "Customer / Company Name", key: "business_name", width: 28 },
    { header: "Contact Person Name", key: "contact_person", width: 22 },
    { header: "Mobile Number", key: "mobile_number", width: 16 },
    { header: "Email ID", key: "email_id", width: 24 },
    { header: "Address", key: "address", width: 32 },
    { header: "Type of Enquiry", key: "enquiry_type_name", width: 26 },
    { header: "Lead Collection Date", key: "collection_date", width: 18 },
    { header: "Remarks", key: "remarks", width: 26 },
    { header: "Status", key: "record_status", width: 12 },
    { header: "Duplicate / Reject Reason", key: "duplicate_reason", width: 38 },
    { header: "Matched Lead", key: "matched_lead_code", width: 16 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) {
    ws.addRow({
      lead_code: safeExcelCell(r.lead_code),
      source_code: safeExcelCell(r.source_code),
      source_name: safeExcelCell(r.source_name),
      source_record_ref: safeExcelCell(r.source_record_ref),
      business_name: safeExcelCell(r.business_name),
      contact_person: safeExcelCell(r.contact_person),
      mobile_number: safeExcelCell(r.mobile_number),
      email_id: safeExcelCell(r.email_id),
      address: safeExcelCell(r.address),
      enquiry_type_name: safeExcelCell(r.enquiry_type_name),
      collection_date: safeExcelCell(r.collection_date),
      remarks: safeExcelCell(r.remarks),
      record_status: safeExcelCell(r.record_status),
      duplicate_reason: safeExcelCell(r.duplicate_reason),
      matched_lead_code: safeExcelCell(r.matched_lead_code)
    });
  }
  return wb.xlsx.writeBuffer();
}

function mapExcelRow(ws, row, colMap, sourceMapByCode, enquiryMapByName, enquiryMapByCode) {
  const item = {
    lead_code: "",
    source_code: "",
    source_name: "",
    source_record_ref: "",
    business_name: "",
    contact_person: "",
    mobile_number: "",
    email_id: "",
    address: "",
    enquiry_type_code: "ENQ-010",
    enquiry_type_name: "Requirement Not Identified",
    collection_date: "",
    remarks: ""
  };
  let hasAny = false;
  Object.entries(colMap).forEach(([col, key]) => {
    const val = readCellText(row.getCell(Number(col)));
    if (val) hasAny = true;
    if (key === "enquiry_type_raw") {
      item._enqRaw = val;
    } else if (key === "collection_date") {
      item.collection_date = parseDateIso(row.getCell(Number(col)).value) || "";
    } else {
      item[key] = cleanStr(val, key === "address" || key === "remarks" ? 1500 : 240);
    }
  });
  if (!hasAny) return null;

  // Normalize Source ID & auto-resolve Source Name from LSM-01 (even if formula cached result was blank!)
  item.source_code = cleanStr(item.source_code, 40).toUpperCase();
  if (item.source_code && sourceMapByCode.has(item.source_code)) {
    item.source_name = sourceMapByCode.get(item.source_code).source_name;
  }

  // Normalize Enquiry Type strictly against Active ETP-01 records (accept code OR name)
  const er = cleanStr(item._enqRaw || "", 160);
  if (er) {
    const byCode = enquiryMapByCode.get(er.toUpperCase());
    const byName = enquiryMapByName.get(er.toLowerCase());
    if (byCode) {
      item.enquiry_type_code = byCode.code;
      item.enquiry_type_name = byCode.name;
    } else if (byName) {
      item.enquiry_type_code = byName.code;
      item.enquiry_type_name = byName.name;
    } else {
      item.enquiry_type_code = "";
      item.enquiry_type_name = er;
      item.enquiry_type_invalid = er;
    }
  }
  delete item._enqRaw;
  return item;
}

async function handleRequest(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess, hasDatabaseConfig, securityEngine } = ctx;
  if (!(urlPath === "/api/ldm-leads" || urlPath.startsWith("/api/ldm-leads/"))) return false;

  const parsedUrl = new URL(req.url, "http://localhost");
  const method = req.method;
  const dbActive = isDbActive(pool, hasDatabaseConfig);
  const cid = Number(session?.companyId || req.headers["x-company-id"] || parsedUrl.searchParams.get("company_id") || (session?.isDemo ? 1 : 0));

  if (!cid) return deny(res, 400, "SELECT AN ACTIVE COMPANY FIRST");
  if (dbActive && typeof hasCompanyAccess === "function" && !(await hasCompanyAccess(user, cid))) {
    return deny(res, 403, "NO ACCESS TO SELECTED COMPANY");
  }

  try {
    if (dbActive) await ensureSchema(pool);
    const meName = actorName(user);
    const meId = actorId(user);

    // 1. Meta (LSM-01 Sources + ETP-01 Enquiry Types + Counts)
    if (method === "GET" && urlPath === "/api/ldm-leads/meta") {
      const [{ sources, enquiryTypes }, allLeads] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchAllLeads(pool, cid, dbActive)
      ]);
      const counts = {
        active: allLeads.filter((l) => (l.record_status || "Active") === "Active").length,
        duplicate: allLeads.filter((l) => l.record_status === "Duplicate").length,
        rejected: allLeads.filter((l) => l.record_status === "Rejected").length
      };
      return sendJson(res, 200, { success: true, sources, enquiryTypes, counts });
    }

    // 2. Quick-Add Enquiry Type directly into ETP-01 (Group 03 Master)
    if (method === "POST" && urlPath === "/api/ldm-leads/enquiry-types") {
      const b = await readBody(req, 64 * 1024);
      const name = cleanStr(b.name, 160);
      if (!name) return deny(res, 400, "Enquiry Type name is required.");
      if (!dbActive) {
        const st = getMemStore(cid);
        const dup = st.enquiryTypes.find((e) => e.name.toLowerCase() === name.toLowerCase());
        if (dup) return sendJson(res, 200, { success: true, item: dup, existing: true });
        const code = cleanStr(b.code, 40).toUpperCase() || `ENQ-${String(++st.seq.enq).padStart(3, "0")}`;
        const item = { record_id: st.seq.enq, code, name, status: "ACTIVE" };
        st.enquiryTypes.push(item);
        return sendJson(res, 201, { success: true, item });
      }
      const ex = await pool.query(
        `SELECT record_id, record_code AS code, record_name AS name, status FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug='enquiry_type' AND LOWER(TRIM(record_name))=LOWER(TRIM($2)) LIMIT 1`,
        [cid, name]
      );
      if (ex.rowCount) return sendJson(res, 200, { success: true, item: ex.rows[0], existing: true });
      const seq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(record_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug='enquiry_type'`, [cid]);
      const code = cleanStr(b.code, 40).toUpperCase() || `ENQ-${String(Number(seq.rows[0]?.n || 1)).padStart(3, "0")}`;
      const ins = await pool.query(
        `INSERT INTO public.erp_std_master_records (company_id, master_slug, record_code, record_name, data, status, created_by, updated_by)
         VALUES ($1,'enquiry_type',$2,$3,$4::jsonb,'ACTIVE',$5,$5)
         RETURNING record_id, record_code AS code, record_name AS name, status`,
        [cid, code, name, JSON.stringify({ enquiry_type_code: code, enquiry_type_name: name }), meId]
      );
      return sendJson(res, 201, { success: true, item: ins.rows[0] });
    }

    // 3. Quick-Add Lead Source directly into LSM-01 (public.lead_sources)
    if (method === "POST" && urlPath === "/api/ldm-leads/sources") {
      const b = await readBody(req, 64 * 1024);
      const sourceName = cleanStr(b.source_name || b.name, 120);
      const requestedCode = cleanStr(b.source_code || b.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      const sourceDesc = cleanStr(b.source_description || b.description, 300);
      if (!sourceName) return deny(res, 400, "Source Name is required.");
      if (!dbActive) {
        const st = getMemStore(cid);
        const dup = st.sources.find((s) => s.source_name.toLowerCase() === sourceName.toLowerCase());
        if (dup) {
          if (String(dup.status || "Active").toUpperCase() !== "ACTIVE") {
            return deny(res, 409, `Lead Source "${dup.source_name}" (${dup.source_code}) already exists as Inactive. Activate it in LSM-01.`);
          }
          return sendJson(res, 200, { success: true, item: dup, existing: true });
        }
        if (requestedCode) {
          const dupCode = st.sources.find((s) => String(s.source_code || "").toUpperCase() === requestedCode);
          if (dupCode) return deny(res, 409, `Source ID ${requestedCode} already exists (${dupCode.source_name}).`);
        }
        let maxN = 0;
        for (const s of st.sources) {
          const m = String(s.source_code || "").match(/^SRC-(\d+)$/i);
          if (m) maxN = Math.max(maxN, Number(m[1]));
        }
        const source_code = requestedCode || `SRC-${String(maxN + 1).padStart(3, "0")}`;
        st.seq.src = Math.max(st.seq.src + 1, maxN + 1);
        const item = { source_id: st.seq.src, source_code, source_name: sourceName, source_description: sourceDesc, status: "Active" };
        st.sources.push(item);
        return sendJson(res, 201, { success: true, item });
      }
      try {
        const srcCols = await getTableColumns(pool, "lead_sources");
        if (!srcCols) {
          return sendJson(res, 503, {
            success: false,
            message: "Lead Source Master table (public.lead_sources) is not initialized yet.",
            error: "Lead Source Master table (public.lead_sources) is not initialized yet."
          });
        }
        const ex = await pool.query(
          `SELECT source_id, source_code, source_name, ${srcCols.has("source_description") ? "source_description" : "''::text AS source_description"}, status FROM public.lead_sources WHERE company_id=$1 AND LOWER(TRIM(source_name))=LOWER(TRIM($2)) LIMIT 1`,
          [cid, sourceName]
        );
        if (ex.rowCount) {
          const row = ex.rows[0];
          if (String(row.status || "Active").toUpperCase() !== "ACTIVE") {
            return deny(res, 409, `Lead Source "${row.source_name}" (${row.source_code}) already exists as Inactive. Activate it in LSM-01.`);
          }
          return sendJson(res, 200, { success: true, item: row, existing: true });
        }
        if (requestedCode) {
          const exCode = await pool.query(
            `SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id=$1 AND UPPER(TRIM(source_code))=$2 LIMIT 1`,
            [cid, requestedCode]
          );
          if (exCode.rowCount) {
            return deny(res, 409, `Source ID ${requestedCode} already exists (${exCode.rows[0].source_name}).`);
          }
        }
        const seq = await pool.query(
          `SELECT COALESCE(MAX(NULLIF((regexp_match(source_code,'^SRC-([0-9]+)$','i'))[1],'')::bigint),0)+1 AS n FROM public.lead_sources WHERE company_id=$1`,
          [cid]
        );
        const sourceCode = requestedCode || `SRC-${String(Number(seq.rows[0]?.n || 1)).padStart(3, "0")}`;
        const cols = ["company_id", "source_code", "source_name", "status"];
        const vals = [cid, sourceCode, sourceName, "Active"];
        const optionalPairs = [
          ["source_description", sourceDesc],
          ["created_by", meName],
          ["created_by_user_id", meId],
          ["modified_by", meName],
          ["modified_by_user_id", meId]
        ];
        for (const [col, val] of optionalPairs) {
          if (srcCols.has(col)) {
            cols.push(col);
            vals.push(val);
          }
        }
        const placeholders = vals.map((_, i) => `$${i + 1}`).join(",");
        const retDesc = srcCols.has("source_description") ? "source_description" : "''::text AS source_description";
        const ins = await pool.query(
          `INSERT INTO public.lead_sources (${cols.join(", ")})
           VALUES (${placeholders})
           RETURNING source_id, source_code, source_name, ${retDesc}, status`,
          vals
        );
        return sendJson(res, 201, { success: true, item: ins.rows[0] });
      } catch (srcErr) {
        if (srcErr?.code === "23505") {
          return deny(res, 409, "A Lead Source with this Source ID or Source Name already exists in LSM-01.");
        }
        throw srcErr;
      }
    }

    // 4. Download Lead_Import_Template.xlsx (with LIVE VLOOKUP formulas!)
    if (method === "GET" && urlPath === "/api/ldm-leads/excel/template.xlsx") {
      const { sources, enquiryTypes } = await fetchMasters(pool, cid, dbActive, meName, meId);
      const buf = Buffer.from(await buildLeadTemplateWorkbook(sources, enquiryTypes));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="Lead_Import_Template.xlsx"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 5. Export Register / Duplicate / Rejected tab to Excel
    if (method === "GET" && urlPath === "/api/ldm-leads/excel/export.xlsx") {
      const statusTab = cleanStr(parsedUrl.searchParams.get("status") || "Active", 24);
      const all = await fetchAllLeads(pool, cid, dbActive);
      const rows = all.map(normalizeOutRow).filter((r) => statusTab === "All" ? true : r.record_status === statusTab);
      const label = statusTab === "Duplicate" ? "Duplicate_Leads" : (statusTab === "Rejected" ? "Rejected_RedFlags" : "Lead_Register");
      const buf = Buffer.from(await buildExportWorkbook(rows, label));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="RAJA_ERP_${label}.xlsx"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 6. Export Excel Upload Preview Bucket (e.g., Duplicate/Rejected rows download)
    if (method === "POST" && urlPath === "/api/ldm-leads/excel/export-bucket.xlsx") {
      const b = await readBody(req, 4 * 1024 * 1024);
      const rows = Array.isArray(b.rows) ? b.rows : [];
      const label = cleanStr(b.label || "Filtered_Leads", 31).replace(/[^\w\-]/g, "_") || "Filtered_Leads";
      const buf = Buffer.from(await buildExportWorkbook(rows, label));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="RAJA_ERP_${label}.xlsx"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 7. List Leads (status=Active | Duplicate | Rejected)
    if (method === "GET" && urlPath === "/api/ldm-leads") {
      const statusTab = cleanStr(parsedUrl.searchParams.get("status") || "Active", 24);
      const q = cleanStr(parsedUrl.searchParams.get("q"), 120).toLowerCase();
      const sourceCode = cleanStr(parsedUrl.searchParams.get("source_code"), 40).toUpperCase();
      const enquiryCode = cleanStr(parsedUrl.searchParams.get("enquiry_type_code"), 40).toUpperCase();
      const all = await fetchAllLeads(pool, cid, dbActive);
      const counts = {
        active: all.filter((l) => (l.record_status || "Active") === "Active").length,
        duplicate: all.filter((l) => l.record_status === "Duplicate").length,
        rejected: all.filter((l) => l.record_status === "Rejected").length
      };
      const rows = all.map(normalizeOutRow).filter((r) => {
        if (statusTab !== "All" && r.record_status !== statusTab) return false;
        if (sourceCode && r.source_code.toUpperCase() !== sourceCode) return false;
        if (enquiryCode && r.enquiry_type_code.toUpperCase() !== enquiryCode) return false;
        if (q) {
          const hay = [r.lead_code, r.source_code, r.source_name, r.source_record_ref, r.business_name, r.contact_person, r.mobile_number, r.email_id, r.address, r.enquiry_type_name, r.duplicate_reason].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return sendJson(res, 200, { success: true, leads: rows, counts });
    }

    // 8. Live Duplicate Check for Entry Form
    if (method === "POST" && urlPath === "/api/ldm-leads/check-duplicate") {
      const b = await readBody(req, 256 * 1024);
      const [{ sources }, all] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchAllLeads(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const result = classifyCandidate(b || {}, all, sourceMapByCode);
      return sendJson(res, 200, { success: true, result });
    }

    // 9. Create Single Lead (respects 3-level duplicate + red-flag rules)
    if (method === "POST" && urlPath === "/api/ldm-leads") {
      const b = await readBody(req, 256 * 1024);
      const [{ sources, enquiryTypes }, all] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchAllLeads(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const srcCode = cleanStr(b.source_code, 40).toUpperCase();
      const srcObj = sourceMapByCode.get(srcCode) || null;
      const enqCodeRaw = cleanStr(b.enquiry_type_code, 40).toUpperCase();
      const enqNameRaw = cleanStr(b.enquiry_type_name, 160);
      const enqMatched = enquiryTypes.find((e) =>
        (enqCodeRaw && String(e.code).toUpperCase() === enqCodeRaw) ||
        (enqNameRaw && String(e.name).toLowerCase() === enqNameRaw.toLowerCase())
      ) || null;
      const enqInvalid = (enqCodeRaw || enqNameRaw) && !enqMatched ? (enqNameRaw || enqCodeRaw) : "";
      const enqObj = enqMatched
        || (!enqInvalid ? (enquiryTypes.find((e) => String(e.code).toUpperCase() === "ENQ-010") || enquiryTypes[0] || { code: "", name: "" }) : { code: "", name: enqNameRaw });

      const candidate = {
        source_code: srcCode,
        source_record_ref: cleanStr(b.source_record_ref, 180),
        business_name: cleanStr(b.business_name, 240),
        contact_person: cleanStr(b.contact_person, 180),
        mobile_number: cleanStr(b.mobile_number, 60),
        email_id: cleanStr(b.email_id, 180),
        address: cleanText(b.address, 1500),
        enquiry_type_code: enqObj.code,
        enquiry_type_name: enqObj.name,
        enquiry_type_invalid: enqInvalid,
        collection_date: parseDateIso(b.collection_date),
        remarks: cleanText(b.remarks, 1500)
      };

      const check = classifyCandidate(candidate, all, sourceMapByCode);
      const forceAllowPossible = Boolean(b.confirm_possible);
      const autoRoute = b.autoRoute !== false; // ERP automatically routes duplicates & red flags!
      const saveToBucket = Boolean(b.save_to_bucket);

      if (check.bucket === "rejected" && !saveToBucket) {
        if (autoRoute && candidate.source_code && (candidate.business_name || candidate.contact_person || candidate.mobile_number || candidate.email_id)) {
          // Automatically log Red Flag row (e.g. missing both mobile & email / level-1 block / invalid source) into Rejected tab
          const rejReason = check.reason;
          const rejFp = buildDuplicateFingerprint(candidate);
          const nowIso = new Date().toISOString();
          if (!dbActive) {
            const st = getMemStore(cid);
            const leadId = ++st.seq.lead;
            const row = {
              lead_id: leadId, company_id: cid, lead_code: formatLeadCode(leadId),
              source_id: srcObj?.source_id || null, source_code: srcCode, lead_source: srcObj?.source_name || "",
              source_record_ref: candidate.source_record_ref, company_name: candidate.business_name,
              contact_person_name: candidate.contact_person, contact_number: candidate.mobile_number,
              email_id: candidate.email_id, address: candidate.address,
              enquiry_type_code: candidate.enquiry_type_code, enquiry_type_name: candidate.enquiry_type_name,
              collection_date: candidate.collection_date, remarks: candidate.remarks,
              duplicate_fingerprint: rejFp, record_status: "Rejected",
              duplicate_reason: rejReason, matched_lead_code: check.matched_lead_code || "",
              created_by: meName, created_at: nowIso, updated_at: nowIso
            };
            st.leads.unshift(row);
            return sendJson(res, 201, { success: true, autoRouted: true, bucket: "rejected", message: rejReason, lead: normalizeOutRow(row) });
          }
          const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
          const leadCode = formatLeadCode(Number(seqRes.rows[0]?.n || 1));
          const ins = await pool.query(
            `INSERT INTO public.leads (
              company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
              company_name, contact_person_name, contact_number, email_id, address,
              enquiry_type_code, enquiry_type_name, collection_date, remarks,
              duplicate_fingerprint, record_status, duplicate_reason, matched_lead_code,
              entry_method, created_by, created_by_user_id, updated_by
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Rejected',$17,$18,'ldm_v4',$19,$20,$19) RETURNING *`,
            [cid, leadCode, srcObj?.source_id || null, srcCode, srcObj?.source_name || "", candidate.source_record_ref,
              candidate.business_name, candidate.contact_person, candidate.mobile_number, candidate.email_id, candidate.address,
              candidate.enquiry_type_code, candidate.enquiry_type_name, candidate.collection_date, candidate.remarks,
              rejFp, rejReason, check.matched_lead_code || "", meName, meId]
          );
          return sendJson(res, 201, { success: true, autoRouted: true, bucket: "rejected", message: rejReason, lead: normalizeOutRow(ins.rows[0]) });
        }
        return sendJson(res, 400, { success: false, bucket: "rejected", level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code });
      }
      if (check.bucket === "duplicate" && !saveToBucket) {
        if (autoRoute) {
          const dupReason = check.reason;
          const dupFp = buildDuplicateFingerprint(candidate);
          const nowIso = new Date().toISOString();
          if (!dbActive) {
            const st = getMemStore(cid);
            const leadId = ++st.seq.lead;
            const row = {
              lead_id: leadId, company_id: cid, lead_code: formatLeadCode(leadId),
              source_id: srcObj?.source_id || null, source_code: srcCode, lead_source: srcObj?.source_name || "",
              source_record_ref: candidate.source_record_ref, company_name: candidate.business_name,
              contact_person_name: candidate.contact_person, contact_number: candidate.mobile_number,
              email_id: candidate.email_id, address: candidate.address,
              enquiry_type_code: candidate.enquiry_type_code, enquiry_type_name: candidate.enquiry_type_name,
              collection_date: candidate.collection_date, remarks: candidate.remarks,
              duplicate_fingerprint: dupFp, record_status: "Duplicate",
              duplicate_reason: dupReason, matched_lead_code: check.matched_lead_code || "",
              created_by: meName, created_at: nowIso, updated_at: nowIso
            };
            st.leads.unshift(row);
            return sendJson(res, 201, { success: true, autoRouted: true, bucket: "duplicate", message: dupReason, lead: normalizeOutRow(row) });
          }
          const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
          const leadCode = formatLeadCode(Number(seqRes.rows[0]?.n || 1));
          const ins = await pool.query(
            `INSERT INTO public.leads (
              company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
              company_name, contact_person_name, contact_number, email_id, address,
              enquiry_type_code, enquiry_type_name, collection_date, remarks,
              duplicate_fingerprint, record_status, duplicate_reason, matched_lead_code,
              entry_method, created_by, created_by_user_id, updated_by
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Duplicate',$17,$18,'ldm_v4',$19,$20,$19) RETURNING *`,
            [cid, leadCode, srcObj?.source_id || null, srcCode, srcObj?.source_name || "", candidate.source_record_ref,
              candidate.business_name, candidate.contact_person, candidate.mobile_number, candidate.email_id, candidate.address,
              candidate.enquiry_type_code, candidate.enquiry_type_name, candidate.collection_date, candidate.remarks,
              dupFp, dupReason, check.matched_lead_code || "", meName, meId]
          );
          return sendJson(res, 201, { success: true, autoRouted: true, bucket: "duplicate", message: dupReason, lead: normalizeOutRow(ins.rows[0]) });
        }
        return sendJson(res, 409, { success: false, bucket: "duplicate", level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code });
      }
      if (check.bucket === "possible" && !forceAllowPossible && !saveToBucket) {
        return sendJson(res, 409, { success: false, bucket: "possible", level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code });
      }

      const recordStatus = (check.bucket === "duplicate" && saveToBucket)
        ? "Duplicate"
        : ((check.bucket === "rejected" && saveToBucket) ? "Rejected" : "Active");
      const fp = buildDuplicateFingerprint(candidate);
      const nowIso = new Date().toISOString();

      if (!dbActive) {
        const st = getMemStore(cid);
        const leadId = ++st.seq.lead;
        const row = {
          lead_id: leadId,
          company_id: cid,
          lead_code: formatLeadCode(leadId),
          source_id: srcObj?.source_id || null,
          source_code: srcCode,
          lead_source: srcObj?.source_name || "",
          source_record_ref: candidate.source_record_ref,
          company_name: candidate.business_name,
          contact_person_name: candidate.contact_person,
          contact_number: candidate.mobile_number,
          email_id: candidate.email_id,
          address: candidate.address,
          enquiry_type_code: candidate.enquiry_type_code,
          enquiry_type_name: candidate.enquiry_type_name,
          collection_date: candidate.collection_date,
          remarks: candidate.remarks,
          duplicate_fingerprint: fp,
          record_status: recordStatus,
          duplicate_reason: recordStatus === "Active" ? "" : check.reason,
          matched_lead_code: recordStatus === "Active" ? "" : check.matched_lead_code,
          created_by: meName,
          created_at: nowIso,
          updated_at: nowIso
        };
        st.leads.unshift(row);
        return sendJson(res, 201, { success: true, lead: normalizeOutRow(row), bucket: check.bucket });
      }

      const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
      const leadCode = formatLeadCode(Number(seqRes.rows[0]?.n || 1));
      const ins = await pool.query(
        `INSERT INTO public.leads (
          company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
          company_name, contact_person_name, contact_number, email_id, address,
          enquiry_type_code, enquiry_type_name, collection_date, remarks,
          duplicate_fingerprint, record_status, duplicate_reason, matched_lead_code,
          entry_method, created_by, created_by_user_id, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'ldm_v4',$20,$21,$20)
        RETURNING *`,
        [cid, leadCode, srcObj?.source_id || null, srcCode, srcObj?.source_name || "", candidate.source_record_ref,
          candidate.business_name, candidate.contact_person, candidate.mobile_number, candidate.email_id, candidate.address,
          candidate.enquiry_type_code, candidate.enquiry_type_name, candidate.collection_date, candidate.remarks,
          fp, recordStatus, recordStatus === "Active" ? "" : check.reason, recordStatus === "Active" ? "" : check.matched_lead_code,
          meName, meId]
      );
      return sendJson(res, 201, { success: true, lead: normalizeOutRow(ins.rows[0]), bucket: check.bucket });
    }

    // 10. Excel Upload Preview & Commit (4 clean tabs!)
    if (method === "POST" && urlPath === "/api/ldm-leads/excel/upload") {
      const b = await readBody(req, 8 * 1024 * 1024);
      const fileBase64 = String(b.fileBase64 || "").trim();
      const mode = String(b.mode || "preview").toLowerCase(); // preview | commit | update
      const includePossible = Boolean(b.includePossible);
      const saveSkippedToTabs = b.saveSkippedToTabs !== false; // default true so Duplicate/Rejected tabs populate!

      if (!fileBase64) return deny(res, 400, "Excel file data is required.");
      const buf = Buffer.from(fileBase64.includes(",") ? fileBase64.split(",").pop() : fileBase64, "base64");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.getWorksheet("Lead_Import") || wb.worksheets[0];
      if (!ws) return deny(res, 400, "No worksheet found in uploaded Excel file.");

      const mapHeader = (h) => {
        const k = cleanStr(h, 80).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (/^leadid/.test(k)) return "lead_code";
        if (/^sourceid|^sourcecode/.test(k)) return "source_code";
        if (/^sourcename|^leadsource/.test(k)) return "source_name";
        if (/sourcerecord|sourceref/.test(k)) return "source_record_ref";
        if (/customer|companyname|businessname/.test(k)) return "business_name";
        if (/contactperson/.test(k)) return "contact_person";
        if (/mobile|phone|contactnumber/.test(k)) return "mobile_number";
        if (/email/.test(k)) return "email_id";
        if (/address/.test(k)) return "address";
        if (/typeofenquiry|enquirytype|service/.test(k)) return "enquiry_type_raw";
        if (/collectiondate|leaddate/.test(k)) return "collection_date";
        if (/remark/.test(k)) return "remarks";
        return "";
      };

      const colMap = {};
      ws.getRow(1).eachCell((cell, col) => {
        const key = mapHeader(readCellText(cell));
        if (key) colMap[col] = key;
      });
      if (!Object.keys(colMap).length) {
        return deny(res, 400, "Unrecognized Excel headers. Download Lead_Import_Template.xlsx first.");
      }

      const [{ sources, enquiryTypes }, existing] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchAllLeads(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const enquiryMapByName = new Map(enquiryTypes.map((e) => [String(e.name).toLowerCase(), e]));
      const enquiryMapByCode = new Map(enquiryTypes.map((e) => [String(e.code).toUpperCase(), e]));

      const seenPool = [...existing];
      const buckets = { newRows: [], duplicateRows: [], possibleRows: [], rejectedRows: [] };

      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const mapped = mapExcelRow(ws, row, colMap, sourceMapByCode, enquiryMapByName, enquiryMapByCode);
        if (!mapped) return;
        const resClass = classifyCandidate(mapped, seenPool, sourceMapByCode, { isUpdateMode: mode === "update" });
        const enrichedRow = {
          row_no: rowNum,
          ...mapped,
          bucket: resClass.bucket,
          level: resClass.level,
          duplicate_reason: resClass.reason,
          matched_lead_code: resClass.matched_lead_code
        };
        if (resClass.bucket === "new") {
          buckets.newRows.push(enrichedRow);
          // Add to seenPool so subsequent rows in THIS SAME Excel collide cleanly (ek hi rakhenge, baki ko hatayenge!)
          seenPool.push({
            lead_id: null,
            lead_code: `ROW-${rowNum}`,
            _rowLabel: `Row #${rowNum}`,
            source_code: mapped.source_code,
            source_record_ref: mapped.source_record_ref,
            company_name: mapped.business_name,
            contact_person_name: mapped.contact_person,
            contact_number: mapped.mobile_number,
            email_id: mapped.email_id,
            address: mapped.address,
            record_status: "Active"
          });
        } else if (resClass.bucket === "duplicate") {
          buckets.duplicateRows.push(enrichedRow);
        } else if (resClass.bucket === "possible") {
          buckets.possibleRows.push(enrichedRow);
          seenPool.push({
            lead_id: null,
            lead_code: `ROW-${rowNum}`,
            _rowLabel: `Row #${rowNum}`,
            source_code: mapped.source_code,
            source_record_ref: mapped.source_record_ref,
            company_name: mapped.business_name,
            contact_person_name: mapped.contact_person,
            contact_number: mapped.mobile_number,
            email_id: mapped.email_id,
            address: mapped.address,
            record_status: "Active"
          });
        } else {
          buckets.rejectedRows.push(enrichedRow);
        }
      });

      const summary = {
        totalUploaded: buckets.newRows.length + buckets.duplicateRows.length + buckets.possibleRows.length + buckets.rejectedRows.length,
        newCount: buckets.newRows.length,
        duplicateCount: buckets.duplicateRows.length,
        possibleCount: buckets.possibleRows.length,
        rejectedCount: buckets.rejectedRows.length
      };

      if (mode === "preview") {
        return sendJson(res, 200, {
          success: true,
          mode: "preview",
          summary,
          newRows: buckets.newRows,
          duplicateRows: buckets.duplicateRows,
          possibleRows: buckets.possibleRows,
          rejectedRows: buckets.rejectedRows
        });
      }

      // Commit mode: insert clean new (+ optionally possible), save Duplicate & Rejected rows into their separate DB tabs
      let inserted = 0, updated = 0, savedDuplicates = 0, savedRejected = 0;
      const nowIso = new Date().toISOString();

      const insertRecord = async (r, recordStatus) => {
        const srcObj = sourceMapByCode.get(String(r.source_code || "").toUpperCase()) || null;
        const fp = buildDuplicateFingerprint(r);
        if (!dbActive) {
          const st = getMemStore(cid);
          const leadId = ++st.seq.lead;
          st.leads.unshift({
            lead_id: leadId,
            company_id: cid,
            lead_code: formatLeadCode(leadId),
            source_id: srcObj?.source_id || null,
            source_code: r.source_code || "",
            lead_source: srcObj?.source_name || r.source_name || "",
            source_record_ref: r.source_record_ref || "",
            company_name: r.business_name || "",
            contact_person_name: r.contact_person || "",
            contact_number: r.mobile_number || "",
            email_id: r.email_id || "",
            address: r.address || "",
            enquiry_type_code: r.enquiry_type_code || "ENQ-010",
            enquiry_type_name: r.enquiry_type_name || "Requirement Not Identified",
            collection_date: r.collection_date || null,
            remarks: r.remarks || "",
            duplicate_fingerprint: fp,
            record_status: recordStatus,
            duplicate_reason: recordStatus === "Active" ? "" : r.duplicate_reason,
            matched_lead_code: recordStatus === "Active" ? "" : r.matched_lead_code,
            created_by: meName,
            created_at: nowIso,
            updated_at: nowIso
          });
          return;
        }
        const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
        const leadCode = formatLeadCode(Number(seqRes.rows[0]?.n || 1));
        await pool.query(
          `INSERT INTO public.leads (
            company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
            company_name, contact_person_name, contact_number, email_id, address,
            enquiry_type_code, enquiry_type_name, collection_date, remarks,
            duplicate_fingerprint, record_status, duplicate_reason, matched_lead_code,
            entry_method, created_by, created_by_user_id, updated_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'excel_ldm_v4',$20,$21,$20)`,
          [cid, leadCode, srcObj?.source_id || null, r.source_code || "", srcObj?.source_name || r.source_name || "", r.source_record_ref || "",
            r.business_name || "", r.contact_person || "", r.mobile_number || "", r.email_id || "", r.address || "",
            r.enquiry_type_code || "ENQ-010", r.enquiry_type_name || "Requirement Not Identified", r.collection_date || null, r.remarks || "",
            fp, recordStatus, recordStatus === "Active" ? "" : r.duplicate_reason, recordStatus === "Active" ? "" : r.matched_lead_code,
            meName, meId]
        );
      };

      if (mode === "update") {
        for (const r of buckets.newRows) {
          const matchLead = existing.find((ex) =>
            (r.lead_code && ex.lead_code === r.lead_code) ||
            (r.source_record_ref && ex.source_code === r.source_code && String(ex.source_record_ref || "").toLowerCase() === r.source_record_ref.toLowerCase())
          );
          if (!matchLead) continue;
          const srcObj = sourceMapByCode.get(String(r.source_code || "").toUpperCase()) || null;
          const fp = buildDuplicateFingerprint(r);
          if (!dbActive) {
            Object.assign(matchLead, {
              source_id: srcObj?.source_id || matchLead.source_id,
              source_code: r.source_code || matchLead.source_code,
              lead_source: srcObj?.source_name || matchLead.lead_source,
              company_name: r.business_name || matchLead.company_name,
              contact_person_name: r.contact_person || matchLead.contact_person_name,
              contact_number: r.mobile_number || matchLead.contact_number,
              email_id: r.email_id || matchLead.email_id,
              address: r.address || matchLead.address,
              enquiry_type_code: r.enquiry_type_code || matchLead.enquiry_type_code,
              enquiry_type_name: r.enquiry_type_name || matchLead.enquiry_type_name,
              collection_date: r.collection_date || matchLead.collection_date,
              remarks: r.remarks || matchLead.remarks,
              duplicate_fingerprint: fp,
              updated_at: nowIso
            });
          } else {
            await pool.query(
              `UPDATE public.leads SET source_id=$1, source_code=$2, lead_source=$3, company_name=$4, contact_person_name=$5, contact_number=$6, email_id=$7, address=$8, enquiry_type_code=$9, enquiry_type_name=$10, collection_date=$11, remarks=$12, duplicate_fingerprint=$13, updated_by=$14, updated_at=NOW()
               WHERE company_id=$15 AND lead_id=$16`,
              [srcObj?.source_id || matchLead.source_id, r.source_code || matchLead.source_code, srcObj?.source_name || matchLead.lead_source, r.business_name || matchLead.company_name, r.contact_person || matchLead.contact_person_name, r.mobile_number || matchLead.contact_number, r.email_id || matchLead.email_id, r.address || matchLead.address, r.enquiry_type_code || matchLead.enquiry_type_code, r.enquiry_type_name || matchLead.enquiry_type_name, r.collection_date || matchLead.collection_date, r.remarks || matchLead.remarks, fp, meName, cid, matchLead.lead_id]
            );
          }
          updated++;
        }
        return sendJson(res, 200, { success: true, mode: "update", updated, summary });
      }

      for (const r of buckets.newRows) { await insertRecord(r, "Active"); inserted++; }
      if (includePossible) {
        for (const r of buckets.possibleRows) { await insertRecord(r, "Active"); inserted++; }
      }
      if (saveSkippedToTabs) {
        for (const r of buckets.duplicateRows) { await insertRecord(r, "Duplicate"); savedDuplicates++; }
        for (const r of buckets.rejectedRows) { await insertRecord(r, "Rejected"); savedRejected++; }
      }

      return sendJson(res, 200, {
        success: true,
        mode: "commit",
        inserted,
        savedDuplicates,
        savedRejected,
        summary
      });
    }

    const fetchTabCounts = async (qClient) => {
      if (!dbActive) {
        const list = getMemStore(cid).leads;
        return {
          active: list.filter((l) => (l.record_status || "Active") === "Active").length,
          duplicate: list.filter((l) => l.record_status === "Duplicate").length,
          rejected: list.filter((l) => l.record_status === "Rejected").length
        };
      }
      const cr = await qClient.query(
        `SELECT
           COUNT(*) FILTER (WHERE COALESCE(record_status,'Active') = 'Active')::int AS active,
           COUNT(*) FILTER (WHERE record_status = 'Duplicate')::int AS duplicate,
           COUNT(*) FILTER (WHERE record_status = 'Rejected')::int AS rejected
         FROM public.leads
         WHERE company_id = $1`,
        [cid]
      );
      const row = cr.rows[0] || {};
      return {
        active: Number(row.active || 0),
        duplicate: Number(row.duplicate || 0),
        rejected: Number(row.rejected || 0)
      };
    };

    const canDeleteLeads = async () => {
      if (session?.isDemo) return true;
      if (user?.is_super_admin === true) return true;
      if (user?.is_company_admin === true) return true;
      const roleStr = String(user?.role || user?.role_code || "").toUpperCase();
      if (/^(SUPER_ADMIN|COMPANY_ADMIN|ADMIN)$/.test(roleStr)) return true;
      if (dbActive && securityEngine && typeof securityEngine.checkPermission === "function" && user?.user_id) {
        try {
          const allowed = await securityEngine.checkPermission(pool, user.user_id, cid, "CRM_LEAD", "DELETE");
          return Boolean(allowed);
        } catch (permErr) {
          console.warn("[LDM-RBAC-DELETE]", permErr?.code || "", permErr?.message || permErr);
          return false;
        }
      }
      return true;
    };

    const normalizeTabStatus = (rawTab, rawStatus) => {
      const s = String(rawStatus || "").trim().toLowerCase();
      const t = String(rawTab || "").trim().toLowerCase();
      if (s === "active" || s === "register" || t === "register" || t === "active") return "Active";
      if (s === "duplicate" || s === "duplicates" || t === "duplicates" || t === "duplicate") return "Duplicate";
      if (s === "rejected" || t === "rejected") return "Rejected";
      if (s === "all" || t === "all") return "All";
      return "";
    };

    const selectMatchingLeadIds = async (statusName, filters = {}) => {
      const q = cleanStr(filters?.q, 120);
      const sourceCode = cleanStr(filters?.source_code, 40).toUpperCase();
      const enquiryCode = cleanStr(filters?.enquiry_type_code, 40).toUpperCase();
      if (!dbActive) {
        const qLow = q.toLowerCase();
        return getMemStore(cid).leads
          .map((r) => ({ raw: r, out: normalizeOutRow(r) }))
          .filter(({ out }) => {
            if (statusName !== "All" && out.record_status !== statusName) return false;
            if (sourceCode && out.source_code.toUpperCase() !== sourceCode) return false;
            if (enquiryCode && out.enquiry_type_code.toUpperCase() !== enquiryCode) return false;
            if (qLow) {
              const hay = [
                out.lead_code, out.source_code, out.source_name, out.source_record_ref,
                out.business_name, out.contact_person, out.mobile_number, out.email_id,
                out.address, out.enquiry_type_name, out.duplicate_reason
              ].join(" ").toLowerCase();
              if (!hay.includes(qLow)) return false;
            }
            return true;
          })
          .map(({ raw }) => Number(raw.lead_id))
          .filter((n) => Number.isSafeInteger(n) && n > 0);
      }
      const where = ["company_id = $1"];
      const params = [cid];
      if (statusName !== "All") {
        params.push(statusName);
        where.push(`COALESCE(record_status, 'Active') = $${params.length}`);
      }
      if (sourceCode) {
        params.push(sourceCode);
        where.push(`UPPER(TRIM(COALESCE(source_code, ''))) = $${params.length}`);
      }
      if (enquiryCode) {
        params.push(enquiryCode);
        where.push(`UPPER(TRIM(COALESCE(enquiry_type_code, ''))) = $${params.length}`);
      }
      if (q) {
        params.push(`%${q}%`);
        const p = `$${params.length}`;
        where.push(`(
          COALESCE(lead_code,'') ILIKE ${p} OR
          COALESCE(source_code,'') ILIKE ${p} OR
          COALESCE(lead_source,'') ILIKE ${p} OR
          COALESCE(source_record_ref,'') ILIKE ${p} OR
          COALESCE(company_name,'') ILIKE ${p} OR
          COALESCE(contact_person_name,'') ILIKE ${p} OR
          COALESCE(contact_number,'') ILIKE ${p} OR
          COALESCE(email_id,'') ILIKE ${p} OR
          COALESCE(address,'') ILIKE ${p} OR
          COALESCE(enquiry_type_name,'') ILIKE ${p} OR
          COALESCE(duplicate_reason,'') ILIKE ${p}
        )`);
      }
      const idRes = await pool.query(`SELECT lead_id FROM public.leads WHERE ${where.join(" AND ")}`, params);
      return [...new Set(idRes.rows.map((r) => Number(r.lead_id)).filter((n) => Number.isSafeInteger(n) && n > 0))];
    };

    const findLinkedLeadBlockers = async (qClient, idList) => {
      const checks = [
        ["public.lead_field_visits", "lead_field_visits", "Field Visit"],
        ["public.lead_field_visit_routes", "lead_field_visit_routes", "Field Visit Route"],
        ["public.enquiries", "enquiries", "Enquiry"]
      ];
      const blockers = new Map();
      for (const [qualifiedName, bareName, label] of checks) {
        let savepointOpen = false;
        try {
          await qClient.query("SAVEPOINT ldm_fk_chk");
          savepointOpen = true;
          const reg = await qClient.query(`SELECT to_regclass($1) AS tbl`, [qualifiedName]);
          if (!reg.rows[0]?.tbl) {
            await qClient.query("RELEASE SAVEPOINT ldm_fk_chk");
            continue;
          }
          const colRes = await qClient.query(
            `SELECT column_name
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1 AND column_name IN ('lead_id', 'company_id')`,
            [bareName]
          );
          const colSet = new Set(colRes.rows.map((r) => String(r.column_name || "").toLowerCase()));
          if (!colSet.has("lead_id")) {
            await qClient.query("RELEASE SAVEPOINT ldm_fk_chk");
            continue;
          }
          const hasCompanyId = colSet.has("company_id");
          for (let i = 0; i < idList.length; i += BULK_DELETE_CHUNK_SIZE) {
            const chunk = idList.slice(i, i + BULK_DELETE_CHUNK_SIZE);
            const rr = hasCompanyId
              ? await qClient.query(
                  `SELECT DISTINCT lead_id FROM ${qualifiedName} WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
                  [cid, chunk]
                )
              : await qClient.query(
                  `SELECT DISTINCT lead_id FROM ${qualifiedName} WHERE lead_id = ANY($1::bigint[])`,
                  [chunk]
                );
            for (const row of rr.rows) {
              const lid = Number(row.lead_id);
              if (!blockers.has(lid)) blockers.set(lid, new Set());
              blockers.get(lid).add(label);
            }
          }
          await qClient.query("RELEASE SAVEPOINT ldm_fk_chk");
        } catch (fkErr) {
          if (savepointOpen) {
            try { await qClient.query("ROLLBACK TO SAVEPOINT ldm_fk_chk"); } catch {}
            try { await qClient.query("RELEASE SAVEPOINT ldm_fk_chk"); } catch {}
          }
          console.warn("[LDM-FK-CHECK]", qualifiedName, fkErr?.code || "", fkErr?.message || fkErr);
        }
      }
      return blockers;
    };

    const lookupBlockedLeadCodes = async (qClient, blockedIds) => {
      if (!blockedIds.length) return [];
      const sampleIds = blockedIds.slice(0, 100);
      try {
        const codesRes = await qClient.query(
          `SELECT lead_id, lead_code FROM public.leads WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
          [cid, sampleIds]
        );
        return codesRes.rows.map((r) => r.lead_code || `#${r.lead_id}`);
      } catch {
        return sampleIds.map((id) => `#${id}`);
      }
    };

    const deleteLeadsInTx = async (idsToDelete) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '60000'");
        const blockers = await findLinkedLeadBlockers(client, idsToDelete);
        const blockedIds = idsToDelete.filter((id) => blockers.has(id));
        const unblockedIds = idsToDelete.filter((id) => !blockers.has(id));
        const blockedLeadCodes = await lookupBlockedLeadCodes(client, blockedIds);

        let deletedCount = 0;
        let chunks = 0;
        for (let i = 0; i < unblockedIds.length; i += BULK_DELETE_CHUNK_SIZE) {
          const chunk = unblockedIds.slice(i, i + BULK_DELETE_CHUNK_SIZE);
          const del = await client.query(
            `DELETE FROM public.leads WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
            [cid, chunk]
          );
          deletedCount += del.rowCount || 0;
          chunks++;
        }
        const counts = await fetchTabCounts(client);
        await client.query("COMMIT");
        const skippedBlockedCount = blockedIds.length;
        const message = skippedBlockedCount > 0
          ? `Deleted ${deletedCount} lead(s); skipped ${skippedBlockedCount} lead(s) linked to Field Visits or Enquiries.`
          : `Deleted ${deletedCount} lead(s).`;
        return {
          deleted: deletedCount,
          deletedCount,
          requested: idsToDelete.length,
          chunks,
          skippedBlockedCount,
          blockedIds,
          blockedLeadCodes,
          counts,
          message
        };
      } catch (txErr) {
        try { await client.query("ROLLBACK"); } catch {}
        if (txErr?.code === "23503") {
          return {
            deleted: 0,
            deletedCount: 0,
            requested: idsToDelete.length,
            chunks: 0,
            skippedBlockedCount: idsToDelete.length,
            blockedIds: idsToDelete,
            blockedLeadCodes: [],
            counts: null,
            fkError: true,
            message: "Cannot delete: one or more selected leads are referenced by Field Visits or Enquiries."
          };
        }
        throw txErr;
      } finally {
        client.release();
      }
    };

    // 10b. Bulk Delete selected leads OR { deleteAllInTab: true, tab, filters } (250-ID chunks, company-scoped tx)
    if (method === "POST" && urlPath === "/api/ldm-leads/bulk-delete") {
      if (!(await canDeleteLeads())) {
        return deny(res, 403, "You do not have permission to delete leads (CRM_LEAD DELETE).");
      }
      const b = await readBody(req, 4 * 1024 * 1024);
      let ids = [];
      if (b.deleteAllInTab === true) {
        const statusName = normalizeTabStatus(b.tab, b.record_status);
        if (!statusName) return deny(res, 400, "Invalid tab status for deleteAllInTab.");
        ids = await selectMatchingLeadIds(statusName, b.filters || {});
      } else {
        const rawList = Array.isArray(b.ids) ? b.ids : (Array.isArray(b.lead_ids) ? b.lead_ids : (Array.isArray(b.leadIds) ? b.leadIds : []));
        ids = [...new Set(rawList.map((x) => Number(x)).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one lead to delete.");
      }

      if (!ids.length) {
        const counts = await fetchTabCounts(dbActive ? pool : null);
        return sendJson(res, 200, {
          success: true,
          deleted: 0,
          deletedCount: 0,
          requested: 0,
          chunks: 0,
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: "No matching leads found to delete."
        });
      }

      if (!dbActive) {
        const st = getMemStore(cid);
        const idSet = new Set(ids);
        const before = st.leads.length;
        st.leads = st.leads.filter((l) => !idSet.has(Number(l.lead_id)));
        const deletedCount = before - st.leads.length;
        const counts = await fetchTabCounts(null);
        return sendJson(res, 200, {
          success: true,
          deleted: deletedCount,
          deletedCount,
          requested: ids.length,
          chunks: 1,
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: `Deleted ${deletedCount} lead(s).`
        });
      }

      const out = await deleteLeadsInTx(ids);
      return sendJson(res, 200, {
        success: !out.fkError,
        deleted: out.deletedCount,
        deletedCount: out.deletedCount,
        requested: out.requested,
        chunks: out.chunks,
        skippedBlockedCount: out.skippedBlockedCount,
        blockedIds: out.blockedIds,
        blockedLeadCodes: out.blockedLeadCodes,
        counts: out.counts || await fetchTabCounts(pool),
        message: out.message,
        ...(out.fkError ? { code: "FK_RESTRICT", error: out.message } : {})
      });
    }

    // 10c. Clear all leads in a specific tab (Active | Duplicate | Rejected | All)
    if (method === "POST" && urlPath === "/api/ldm-leads/clear-tab") {
      if (!(await canDeleteLeads())) {
        return deny(res, 403, "You do not have permission to delete leads (CRM_LEAD DELETE).");
      }
      const b = await readBody(req, 64 * 1024);
      const stName = normalizeTabStatus(b.tab, b.record_status || "Active");
      if (!stName) return deny(res, 400, "Invalid tab status.");
      const tabIds = await selectMatchingLeadIds(stName, b.filters || {});
      if (!tabIds.length) {
        const counts = await fetchTabCounts(dbActive ? pool : null);
        return sendJson(res, 200, {
          success: true,
          deleted: 0,
          deletedCount: 0,
          requested: 0,
          chunks: 0,
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: "No records found in this tab."
        });
      }
      if (!dbActive) {
        const st = getMemStore(cid);
        const idSet = new Set(tabIds);
        const before = st.leads.length;
        st.leads = st.leads.filter((l) => !idSet.has(Number(l.lead_id)));
        const deletedCount = before - st.leads.length;
        const counts = await fetchTabCounts(null);
        return sendJson(res, 200, {
          success: true,
          deleted: deletedCount,
          deletedCount,
          requested: tabIds.length,
          chunks: 1,
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: `Deleted ${deletedCount} lead(s).`
        });
      }
      const out = await deleteLeadsInTx(tabIds);
      return sendJson(res, 200, {
        success: !out.fkError,
        deleted: out.deletedCount,
        deletedCount: out.deletedCount,
        requested: out.requested,
        chunks: out.chunks,
        skippedBlockedCount: out.skippedBlockedCount,
        blockedIds: out.blockedIds,
        blockedLeadCodes: out.blockedLeadCodes,
        counts: out.counts || await fetchTabCounts(pool),
        message: out.message,
        ...(out.fkError ? { code: "FK_RESTRICT", error: out.message } : {})
      });
    }

    // 11. Single Lead Update / Restore / Delete
    const idMatch = urlPath.match(/^\/api\/ldm-leads\/(\d+)(?:\/(status))?$/);
    if (!idMatch) return deny(res, 404, "LDM-01 ENDPOINT NOT FOUND");
    const leadId = Number(idMatch[1]);
    const sub = idMatch[2] || "";

    if (method === "PUT" && !sub) {
      const b = await readBody(req, 256 * 1024);
      const { sources, enquiryTypes } = await fetchMasters(pool, cid, dbActive, meName, meId);
      const srcCode = cleanStr(b.source_code, 40).toUpperCase();
      const srcObj = sources.find((s) => s.source_code.toUpperCase() === srcCode) || null;
      const enqCodeRaw = cleanStr(b.enquiry_type_code, 40).toUpperCase();
      const enqNameRaw = cleanStr(b.enquiry_type_name, 160);
      const enqMatched = enquiryTypes.find((e) =>
        (enqCodeRaw && String(e.code).toUpperCase() === enqCodeRaw) ||
        (enqNameRaw && String(e.name).toLowerCase() === enqNameRaw.toLowerCase())
      ) || null;
      if (!srcObj) return deny(res, 400, "Select a valid Active Source ID from LSM-01 Lead Source Master.");
      if ((enqCodeRaw || enqNameRaw) && !enqMatched) return deny(res, 400, "Select a valid Active Enquiry Type from ETP-01 Enquiry Type Master.");
      const enqObj = enqMatched || enquiryTypes.find((e) => String(e.code).toUpperCase() === "ENQ-010") || enquiryTypes[0] || { code: "", name: "" };
      const fields = {
        source_id: srcObj.source_id,
        source_code: srcObj.source_code,
        lead_source: srcObj.source_name,
        source_record_ref: cleanStr(b.source_record_ref, 180),
        company_name: cleanStr(b.business_name, 240),
        contact_person_name: cleanStr(b.contact_person, 180),
        contact_number: cleanStr(b.mobile_number, 60),
        email_id: cleanStr(b.email_id, 180),
        address: cleanText(b.address, 1500),
        enquiry_type_code: enqObj.code,
        enquiry_type_name: enqObj.name,
        collection_date: parseDateIso(b.collection_date),
        remarks: cleanText(b.remarks, 1500)
      };
      const fp = buildDuplicateFingerprint({ ...fields, business_name: fields.company_name, contact_person: fields.contact_person_name, mobile_number: fields.contact_number });
      if (!dbActive) {
        const row = getMemStore(cid).leads.find((l) => Number(l.lead_id) === leadId);
        if (!row) return deny(res, 404, "LEAD NOT FOUND");
        Object.assign(row, fields, { duplicate_fingerprint: fp, updated_at: new Date().toISOString() });
        return sendJson(res, 200, { success: true, lead: normalizeOutRow(row) });
      }
      const r = await pool.query(
        `UPDATE public.leads SET source_id=$1, source_code=$2, lead_source=$3, source_record_ref=$4, company_name=$5, contact_person_name=$6, contact_number=$7, email_id=$8, address=$9, enquiry_type_code=$10, enquiry_type_name=$11, collection_date=$12, remarks=$13, duplicate_fingerprint=$14, updated_by=$15, updated_at=NOW()
         WHERE company_id=$16 AND lead_id=$17 RETURNING *`,
        [fields.source_id, fields.source_code, fields.lead_source, fields.source_record_ref, fields.company_name, fields.contact_person_name, fields.contact_number, fields.email_id, fields.address, fields.enquiry_type_code, fields.enquiry_type_name, fields.collection_date, fields.remarks, fp, meName, cid, leadId]
      );
      return r.rowCount ? sendJson(res, 200, { success: true, lead: normalizeOutRow(r.rows[0]) }) : deny(res, 404, "LEAD NOT FOUND");
    }

    if (method === "POST" && sub === "status") {
      const b = await readBody(req, 64 * 1024);
      const nextSt = ["Active", "Duplicate", "Rejected"].includes(b.record_status) ? b.record_status : "";
      if (!nextSt) return deny(res, 400, "Invalid record_status.");
      const reason = cleanText(b.reason, 500);
      if (!dbActive) {
        const row = getMemStore(cid).leads.find((l) => Number(l.lead_id) === leadId);
        if (!row) return deny(res, 404, "LEAD NOT FOUND");
        row.record_status = nextSt;
        if (reason) row.duplicate_reason = reason;
        row.updated_at = new Date().toISOString();
        return sendJson(res, 200, { success: true, lead: normalizeOutRow(row) });
      }
      const r = await pool.query(
        `UPDATE public.leads SET record_status=$1, duplicate_reason=CASE WHEN $2<>'' THEN $2 ELSE duplicate_reason END, updated_by=$3, updated_at=NOW()
         WHERE company_id=$4 AND lead_id=$5 RETURNING *`,
        [nextSt, reason, meName, cid, leadId]
      );
      return r.rowCount ? sendJson(res, 200, { success: true, lead: normalizeOutRow(r.rows[0]) }) : deny(res, 404, "LEAD NOT FOUND");
    }

    if (method === "DELETE" && !sub) {
      if (!(await canDeleteLeads())) {
        return deny(res, 403, "You do not have permission to delete leads (CRM_LEAD DELETE).");
      }
      if (!dbActive) {
        const st = getMemStore(cid);
        const before = st.leads.length;
        st.leads = st.leads.filter((l) => Number(l.lead_id) !== leadId);
        if (st.leads.length === before) return deny(res, 404, "LEAD NOT FOUND");
        const counts = await fetchTabCounts(null);
        return sendJson(res, 200, { success: true, deleted: 1, deletedCount: 1, skippedBlockedCount: 0, blockedLeadCodes: [], counts });
      }
      const out = await deleteLeadsInTx([leadId]);
      if (out.skippedBlockedCount > 0 && out.deletedCount === 0) {
        return sendJson(res, 409, {
          success: false,
          code: "FK_RESTRICT",
          deleted: 0,
          deletedCount: 0,
          skippedBlockedCount: out.skippedBlockedCount,
          blockedIds: out.blockedIds,
          blockedLeadCodes: out.blockedLeadCodes,
          counts: out.counts || await fetchTabCounts(pool),
          message: out.message,
          error: out.message
        });
      }
      if (!out.deletedCount) return deny(res, 404, "LEAD NOT FOUND");
      return sendJson(res, 200, {
        success: true,
        deleted: out.deletedCount,
        deletedCount: out.deletedCount,
        skippedBlockedCount: 0,
        blockedLeadCodes: [],
        counts: out.counts,
        message: out.message
      });
    }

    return deny(res, 405, "METHOD NOT ALLOWED");
  } catch (err) {
    console.error("[LDM-LEADS-API]", err?.code || "", err?.message || err);
    const pgCode = String(err?.code || "");
    const status = err?.statusCode
      || (isDbUnavailableError(err) ? 503
        : (pgCode === "23505" || pgCode === "23503" ? 409
          : (pgCode === "22P02" ? 400 : 500)));
    const msg = err?.message || "LDM-01 request failed.";
    return sendJson(res, status, {
      success: false,
      code: pgCode || undefined,
      message: msg,
      error: msg
    });
  }
}

module.exports = {
  ensureSchema,
  handleRequest,
  normCompanyCore,
  normMobile,
  normEmail,
  buildDuplicateFingerprint,
  classifyCandidate,
  buildLeadTemplateWorkbook,
  DEFAULT_SOURCES,
  DEFAULT_ENQUIRY_TYPES,
  seedEnquiryTypesIfEmpty
};
