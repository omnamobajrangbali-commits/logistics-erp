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
const ADMIN_DELETE_BATCH_SIZE = 2000;
const ADMIN_DELETE_SYNC_LIMIT = 10000;
const ADMIN_DELETE_JOB_TTL_MS = 60 * 60 * 1000;
const ADMIN_DELETE_JOBS = new Map();
const LDM_API_CACHE_TTL_MS = 30 * 1000;
const LDM_API_CACHE_MAX_COMPANIES = 20;
const LDM_META_CACHE = new Map();

function getCachedMeta(cid) {
  const key = String(cid);
  const entry = LDM_META_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > LDM_API_CACHE_TTL_MS) {
    LDM_META_CACHE.delete(key);
    return null;
  }
  return entry.data;
}

function setCachedMeta(cid, data) {
  const key = String(cid);
  if (LDM_META_CACHE.has(key)) LDM_META_CACHE.delete(key);
  LDM_META_CACHE.set(key, { at: Date.now(), data });
  while (LDM_META_CACHE.size > LDM_API_CACHE_MAX_COMPANIES) {
    const oldestKey = LDM_META_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    LDM_META_CACHE.delete(oldestKey);
  }
}

const LDM_TEMPLATE_CACHE = new Map();

function getCachedTemplate(cid) {
  const key = String(cid);
  const entry = LDM_TEMPLATE_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > LDM_API_CACHE_TTL_MS) {
    LDM_TEMPLATE_CACHE.delete(key);
    return null;
  }
  return entry.buf;
}

function setCachedTemplate(cid, buf) {
  const key = String(cid);
  if (LDM_TEMPLATE_CACHE.has(key)) LDM_TEMPLATE_CACHE.delete(key);
  LDM_TEMPLATE_CACHE.set(key, { at: Date.now(), buf });
  while (LDM_TEMPLATE_CACHE.size > LDM_API_CACHE_MAX_COMPANIES) {
    const oldestKey = LDM_TEMPLATE_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    LDM_TEMPLATE_CACHE.delete(oldestKey);
  }
}

function invalidateLdmMetaCache(cid) {
  if (cid === undefined || cid === null) {
    LDM_META_CACHE.clear();
    LDM_TEMPLATE_CACHE.clear();
    return;
  }
  const key = String(cid);
  LDM_META_CACHE.delete(key);
  LDM_TEMPLATE_CACHE.delete(key);
}

const READONLY_POST_PATHS = new Set([
  "/api/ldm-leads/excel/export-bucket.xlsx",
  "/api/ldm-leads/excel/validation-report.xlsx",
  "/api/ldm-leads/check-duplicate"
]);

function quotePgIdent(ident) {
  const s = String(ident || "");
  if (!s || s.length > 128 || s.includes("\0")) {
    throw new Error(`Unsafe SQL identifier: ${s}`);
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function pruneDeleteJobs() {
  const now = Date.now();
  for (const [id, job] of ADMIN_DELETE_JOBS.entries()) {
    const ts = Number(job.finishedAtMs || job.startedAtMs || 0);
    if (job.status !== "running" && now - ts > ADMIN_DELETE_JOB_TTL_MS) {
      ADMIN_DELETE_JOBS.delete(id);
    }
  }
  if (ADMIN_DELETE_JOBS.size > 100) {
    const entries = [...ADMIN_DELETE_JOBS.entries()]
      .filter(([, j]) => j.status !== "running")
      .sort((a, b) => Number(a[1].startedAtMs || 0) - Number(b[1].startedAtMs || 0));
    while (ADMIN_DELETE_JOBS.size > 100 && entries.length) {
      const [oldId] = entries.shift();
      ADMIN_DELETE_JOBS.delete(oldId);
    }
  }
}

const PG_FK_DISCOVERY_SQL = `
  SELECT
    c.relname AS child_table,
    a.attname AS fk_column,
    a.attnotnull AS attnotnull,
    EXISTS (
      SELECT 1
      FROM pg_attribute ca
      WHERE ca.attrelid = c.oid
        AND ca.attname = 'company_id'
        AND ca.attnum > 0
        AND NOT ca.attisdropped
    ) AS has_company_id
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_class ref_c ON ref_c.oid = con.confrelid
  JOIN pg_namespace ref_n ON ref_n.oid = ref_c.relnamespace
  JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS ck(attnum, ord) ON TRUE
  JOIN LATERAL unnest(con.confkey) WITH ORDINALITY AS rk(attnum, ord) ON rk.ord = ck.ord
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ck.attnum
  JOIN pg_attribute ra ON ra.attrelid = ref_c.oid AND ra.attnum = rk.attnum
  WHERE con.contype = 'f'
    AND n.nspname = 'public'
    AND ref_n.nspname = 'public'
    AND ref_c.relname = 'leads'
    AND ra.attname = 'lead_id'
    AND NOT a.attisdropped
    AND NOT ra.attisdropped
  ORDER BY c.relname, a.attname
`;

async function discoverLeadForeignKeys(qClient) {
  const fkRes = await qClient.query(PG_FK_DISCOVERY_SQL);
  const seen = new Set();
  const discovered = [];
  for (const row of fkRes.rows || []) {
    const childTable = String(row.child_table || "").trim();
    const fkColumn = String(row.fk_column || "").trim();
    if (!childTable || !fkColumn || childTable === "leads") continue;
    const key = `${childTable}.${fkColumn}`;
    if (seen.has(key)) continue;
    seen.add(key);
    discovered.push({
      child_table: childTable,
      fk_column: fkColumn,
      attnotnull: Boolean(row.attnotnull),
      has_company_id: Boolean(row.has_company_id)
    });
  }
  return discovered;
}

function buildSqlTabClause(tabRaw) {
  const t = String(tabRaw || "all").trim().toLowerCase();
  if (!t || t === "all" || t === "register" || t === "all_leads" || t === "all_company") {
    return "COALESCE(workflow_stage, '') <> 'DISCARDED'";
  }
  if (t === "active") {
    return "COALESCE(workflow_stage, '') <> 'DISCARDED' AND record_status = 'Active'";
  }
  if (t === "duplicate_review" || t === "duplicates" || t === "duplicate") {
    return "(workflow_stage = 'DUPLICATE_REVIEW' OR (COALESCE(workflow_stage, '') = '' AND record_status = 'Duplicate'))";
  }
  if (t === "data_correction" || t === "rejected") {
    return "(workflow_stage = 'DATA_CORRECTION' OR (COALESCE(workflow_stage, '') = '' AND record_status = 'Rejected'))";
  }
  if (t === "new_uncontacted" || t === "new") {
    return "workflow_stage = 'NEW_UNCONTACTED'";
  }
  if (t === "awaiting_response" || t === "awaiting") {
    return "workflow_stage IN ('AWAITING_RESPONSE', 'DEFERRED')";
  }
  if (t === "deferred") {
    return "workflow_stage = 'DEFERRED'";
  }
  if (t === "responded") {
    return "workflow_stage = 'RESPONDED'";
  }
  if (t === "qualification") {
    return "workflow_stage = 'QUALIFICATION'";
  }
  if (t === "qualified") {
    return "workflow_stage = 'QUALIFIED'";
  }
  if (t === "disqualified") {
    return "workflow_stage = 'DISQUALIFIED'";
  }
  return null;
}

function buildLeadScopePredicate(companyId, scope, opts = {}) {
  const params = [companyId];
  const clauses = ["company_id = $1"];
  const normalizedScope = String(scope || "ids").trim().toLowerCase();

  if (normalizedScope === "all_company") {
    return { whereSql: clauses.join(" AND "), params };
  }

  if (normalizedScope === "ids") {
    const ids = [...new Set(
      (Array.isArray(opts.ids) ? opts.ids : [])
        .map((x) => Number(x))
        .filter((n) => Number.isSafeInteger(n) && n > 0)
    )];
    if (!ids.length) return { error: "Select at least one valid lead ID to delete." };
    params.push(ids);
    clauses.push(`lead_id = ANY($${params.length}::bigint[])`);
    return { whereSql: clauses.join(" AND "), params, ids };
  }

  if (normalizedScope === "tab" || normalizedScope === "filtered") {
    const tabClause = buildSqlTabClause(opts.tab || opts.record_status || "all");
    if (!tabClause) return { error: "Invalid tab status for delete scope." };
    clauses.push(tabClause);

    if (normalizedScope === "filtered" && opts.filters && typeof opts.filters === "object") {
      const f = opts.filters;
      const q = cleanStr(f.q, 120);
      if (q) {
        params.push(`%${q}%`);
        const p = `$${params.length}`;
        clauses.push(`(
          COALESCE(lead_code,'') ILIKE ${p} OR
          COALESCE(company_name,'') ILIKE ${p} OR
          COALESCE(contact_person_name,'') ILIKE ${p} OR
          COALESCE(contact_number,'') ILIKE ${p} OR
          COALESCE(email_id,'') ILIKE ${p} OR
          COALESCE(source_code,'') ILIKE ${p} OR
          COALESCE(lead_source,'') ILIKE ${p} OR
          COALESCE(duplicate_reason,'') ILIKE ${p} OR
          COALESCE(closure_reason,'') ILIKE ${p} OR
          COALESCE(remarks,'') ILIKE ${p}
        )`);
      }
      const sourceId = Number(f.sourceId || f.source_id || 0);
      if (Number.isSafeInteger(sourceId) && sourceId > 0) {
        params.push(sourceId);
        clauses.push(`source_id = $${params.length}`);
      } else {
        const sourceCode = cleanStr(f.source_code || f.sourceCode, 40).toUpperCase();
        if (sourceCode) {
          params.push(sourceCode);
          clauses.push(`UPPER(COALESCE(source_code,'')) = $${params.length}`);
        }
      }
      const enqTypeId = cleanStr(f.enquiryTypeId || f.enquiry_type_code || f.enquiryTypeCode, 40).toUpperCase();
      if (enqTypeId) {
        params.push(enqTypeId);
        clauses.push(`UPPER(COALESCE(enquiry_type_code,'')) = $${params.length}`);
      }
      const empId = Number(f.assigned_employee_id || f.employeeId || 0);
      if (Number.isSafeInteger(empId) && empId > 0) {
        params.push(empId);
        clauses.push(`assigned_employee_id = $${params.length}`);
      }
      const dateFrom = parseDateIso(f.date_from || f.dateFrom);
      if (dateFrom) {
        params.push(dateFrom);
        clauses.push(`COALESCE(collection_date, created_at::date) >= $${params.length}::date`);
      }
      const dateTo = parseDateIso(f.date_to || f.dateTo);
      if (dateTo) {
        params.push(dateTo);
        clauses.push(`COALESCE(collection_date, created_at::date) <= $${params.length}::date`);
      }
      const followUp = String(f.pending_followup || f.followUp || "").trim().toLowerCase();
      if (followUp === "overdue") {
        clauses.push(`follow_up_at IS NOT NULL AND follow_up_at < NOW() AND COALESCE(workflow_stage,'') NOT IN ('QUALIFIED','DISQUALIFIED','DISCARDED')`);
      } else if (followUp === "deferred") {
        clauses.push(`workflow_stage = 'DEFERRED'`);
      } else if (followUp === "today") {
        clauses.push(`follow_up_at IS NOT NULL AND follow_up_at::date = CURRENT_DATE`);
      } else if (followUp === "pending" || followUp === "1") {
        clauses.push(`follow_up_at IS NOT NULL`);
      }
      const stageFilter = cleanStr(f.workflow_stage, 32).toUpperCase();
      if (stageFilter && WORKFLOW_STAGES.has(stageFilter)) {
        params.push(stageFilter);
        clauses.push(`workflow_stage = $${params.length}`);
      }
    }
    return { whereSql: clauses.join(" AND "), params };
  }

  return { error: "Invalid delete scope. Use 'ids', 'tab', 'filtered', or 'all_company'." };
}

function hasActiveFilterObject(filters) {
  if (!filters || typeof filters !== "object") return false;
  return Boolean(
    cleanStr(filters.q, 120) ||
    Number(filters.sourceId || filters.source_id || 0) > 0 ||
    cleanStr(filters.source_code || filters.sourceCode, 40) ||
    cleanStr(filters.enquiryTypeId || filters.enquiry_type_code || filters.enquiryTypeCode, 40) ||
    Number(filters.assigned_employee_id || filters.employeeId || 0) > 0 ||
    parseDateIso(filters.date_from || filters.dateFrom) ||
    parseDateIso(filters.date_to || filters.dateTo) ||
    cleanStr(filters.pending_followup || filters.followUp, 32) ||
    cleanStr(filters.workflow_stage, 32)
  );
}

function formatBatchDeleteMessage({ deletedCount, skippedBlockedCount, detachedCounts }) {
  const detachEntries = Object.entries(detachedCounts || {}).filter(([, n]) => Number(n) > 0);
  const detachSummary = detachEntries.length
    ? ` (detached/cleaned refs: ${detachEntries.map(([tbl, n]) => `${tbl}=${n}`).join(", ")})`
    : "";
  if (skippedBlockedCount > 0) {
    return `Deleted ${deletedCount} lead(s); skipped ${skippedBlockedCount} lead(s) linked to child records.${detachSummary}`;
  }
  return `Deleted ${deletedCount} lead(s).${detachSummary}`;
}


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

const DEFAULT_EMPLOYEES = [
  { employee_id: 1, employee_code: "EMP-001", full_name: "Rajesh Sharma", designation: "CRM Manager" },
  { employee_id: 2, employee_code: "EMP-002", full_name: "Priya Nair", designation: "Inside Sales Executive" },
  { employee_id: 3, employee_code: "EMP-003", full_name: "Amit Verma", designation: "Business Development" },
  { employee_id: 4, employee_code: "EMP-004", full_name: "Sneha Kulkarni", designation: "Lead Qualification Analyst" }
];

const WORKFLOW_STAGES = new Set([
  "NEW_UNCONTACTED",
  "AWAITING_RESPONSE",
  "RESPONDED",
  "QUALIFICATION",
  "QUALIFIED",
  "DISQUALIFIED",
  "DEFERRED",
  "DUPLICATE_REVIEW",
  "DATA_CORRECTION",
  "DISCARDED"
]);

const ACTIVITY_METHODS = new Set(["Call", "Email", "Visit"]);
const CALL_OUTCOMES = [
  "Connected",
  "Connected — Positive",
  "Connected — Quote Requested",
  "Connected — Call Back Later",
  "No Answer",
  "Busy",
  "Switched Off",
  "Not Reachable",
  "Invalid Number",
  "Wrong Number",
  "Callback Requested",
  "Voicemail Left",
  "Gatekeeper Blocked"
];
const EMAIL_OUTCOMES = [
  "Sent",
  "Response Received",
  "Interested — Replied",
  "Rate Requested",
  "Auto-Reply / Out of Office",
  "Bounced",
  "Invalid Email",
  "Unsubscribed / Opt-out"
];
const VISIT_OUTCOMES = [
  "Person Met",
  "Meeting Completed",
  "Quote Requested",
  "Person Unavailable",
  "Gate Denied",
  "Rescheduled",
  "Incorrect Address",
  "Office Closed"
];
const OUTCOMES_BY_METHOD = {
  Call: CALL_OUTCOMES,
  Email: EMAIL_OUTCOMES,
  Visit: VISIT_OUTCOMES
};
const DISQUALIFY_REASONS = [
  "Invalid Contact",
  "Wrong Number / Not Relevant",
  "Incorrect Information",
  "Irrelevant Business",
  "Permanently Not Interested",
  "Budget / Price Mismatch",
  "Competitor Contract Active",
  "Service Not Offered (Lane/Mode)",
  "Too Small Volume",
  "Duplicate Lead",
  "Company Closed / Inactive",
  "No Response After Max Attempts",
  "Location Out of Service Area",
  "Payment / Credit Risk",
  "Other Reason"
];
const VERIFICATION_STATUSES = [
  "Pending Verification",
  "Format Checked Only",
  "Partially Verified",
  "Verified",
  "Verified Working (Call)",
  "Verified Working (Email)",
  "Verified Working (Visit)",
  "Awaiting Confirmation",
  "Needs Correction",
  "Invalid Contact",
  "Duplicate Confirmed",
  "Do Not Contact"
];
const TIME_OF_DAY_SLOTS = [
  "Early Morning (05:00–07:00)",
  "Morning (07:00–09:00)",
  "Morning Office Start (09:00–10:30)",
  "Late Morning (10:30–12:00)",
  "Noon / Midday (12:00–13:30)",
  "Lunch Hours (13:00–14:30)",
  "Early Afternoon (14:00–15:30)",
  "Afternoon (15:00–16:30)",
  "Late Afternoon (16:30–18:00)",
  "Evening (18:00–19:30)",
  "Late Evening (19:30–21:00)",
  "Night (21:00–23:00)",
  "Late Night (23:00–05:00)",
  "Business Hours (09:00–18:00)",
  "First Half (Before 13:00)",
  "Second Half (After 13:00)",
  "Next Working Day",
  "Weekend",
  "Any Time",
  "Flexible / Client Convenience"
];
const DEFAULT_DESIGNATIONS = [
  "Owner / Proprietor",
  "Managing Director (MD)",
  "Director",
  "CEO / Founder",
  "CFO",
  "COO",
  "Vice President (VP)",
  "General Manager (GM)",
  "Operations Manager",
  "Logistics Manager",
  "Supply Chain Manager",
  "Dispatch Manager",
  "Warehouse Manager",
  "Fleet Manager",
  "Procurement / Purchase Manager",
  "Purchase Head",
  "Admin Manager",
  "Sales Manager",
  "Branch Manager",
  "Plant Head",
  "Factory Manager",
  "Commercial Manager",
  "Finance / Accounts Manager",
  "Import / Export Manager",
  "Project Manager",
  "Executive / Coordinator",
  "Dispatch Executive",
  "Purchase Executive",
  "Accounts Executive",
  "Reception / Front Desk",
  "Office Assistant",
  "Broker / Agent",
  "Other"
];
const CUSTOM_OPTION_CATEGORIES = new Set([
  "time_slot",
  "designation",
  "verification_status",
  "disqualify_reason",
  "outcome_call",
  "outcome_email",
  "outcome_visit"
]);

let schemaReady = false;
let schemaPromise = null;

// Clean per-company in-memory store ONLY when running without DB env vars (preview mode)
const memStores = new Map();
function getMemStore(cid) {
  const k = String(cid || 1);
  if (!memStores.has(k)) {
    memStores.set(k, {
      seq: { lead: 0, src: DEFAULT_SOURCES.length, enq: DEFAULT_ENQUIRY_TYPES.length, act: 0, hist: 0, opt: 0, emp: DEFAULT_EMPLOYEES.length },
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
      employees: DEFAULT_EMPLOYEES.map((emp) => ({ ...emp })),
      customOptions: [],
      leads: [],
      activities: [],
      history: []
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

// Strictly normalize empty/whitespace source_record_ref to SQL NULL (prevents ux_leads_company_source_ref_active collisions)
function normSourceRefSql(v, max = 180) {
  const s = cleanStr(v, max);
  return s ? s : null;
}

function sourceRefKey(sourceCode, ref) {
  const sc = cleanStr(sourceCode, 40).toUpperCase();
  const r = cleanStr(ref, 180).toLowerCase();
  return r ? `${sc}||${r}` : "";
}

function isSourceRefUniqueError(err) {
  if (String(err?.code || "") !== "23505") return false;
  const msg = `${err?.constraint || ""} ${err?.message || ""} ${err?.detail || ""}`.toLowerCase();
  return msg.includes("ux_leads_company_source_ref_active") || msg.includes("source_record_ref");
}

function appendRefToRemarks(remarks, origRef) {
  const ref = cleanStr(origRef, 180);
  const base = cleanText(remarks, 1500);
  if (!ref) return base;
  const tag = `[Orig Source Ref: ${ref}]`;
  if (base.includes(tag)) return base;
  return base ? `${base} ${tag}`.slice(0, 1800) : tag;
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
 * Pure-JS deterministic fuzzy similarity between two normalized company names (ZERO external AI APIs).
 * Combines Dice bigram similarity and normalized Levenshtein ratio for spelling variations.
 */
function levenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const prev = new Array(n + 1);
  const curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function diceBigramSimilarity(a, b) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const bigrams = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let inter = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      inter++;
      bigrams.set(bg, cnt - 1);
    }
  }
  return (2 * inter) / ((a.length - 1) + (b.length - 1));
}

function fuzzyCompanySimilarity(rawA, rawB) {
  const a = normCompanyCore(rawA);
  const b = normCompanyCore(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  if (minLen < 5 || maxLen / minLen > 1.45) return 0;
  const levRatio = 1 - (levenshteinDistance(a, b) / maxLen);
  const dice = diceBigramSimilarity(a, b);
  return Math.max(levRatio, dice);
}

function parseDateTimeIso(v) {
  if (!v) return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  const s = String(v).trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function hasUsableMobile(val, isInvalidFlag = false) {
  if (isInvalidFlag) return false;
  const raw = cleanStr(val, 60);
  if (!raw) return false;
  return isValidMobile(raw) && normMobile(raw).length >= 7;
}

function hasUsableEmail(val, isInvalidFlag = false) {
  if (isInvalidFlag) return false;
  const raw = cleanStr(val, 180);
  if (!raw) return false;
  return isValidEmail(raw);
}

function computeContactStatuses(r) {
  const primMob = cleanStr(r.contact_number || r.mobile_number, 60);
  const altMob = cleanStr(r.alternate_mobile, 60);
  const primEm = cleanStr(r.email_id || r.email, 180);
  const altEm = cleanStr(r.alternate_email, 180);

  let mobileStatus = String(r.mobile_verified_status || "").toUpperCase();
  if (!mobileStatus || mobileStatus === "PENDING") {
    if (r.mobile_invalid) mobileStatus = "INVALID_CONFIRMED";
    else if (!primMob) mobileStatus = "MISSING";
    else if (!isValidMobile(primMob)) mobileStatus = "INVALID_FORMAT";
    else mobileStatus = "FORMAT_ONLY";
  } else if (mobileStatus === "FORMAT_ONLY" || mobileStatus === "MISSING" || mobileStatus === "INVALID_FORMAT") {
    if (r.mobile_invalid) mobileStatus = "INVALID_CONFIRMED";
    else if (!primMob) mobileStatus = "MISSING";
    else if (!isValidMobile(primMob)) mobileStatus = "INVALID_FORMAT";
    else mobileStatus = "FORMAT_ONLY";
  }

  let emailStatus = String(r.email_verified_status || "").toUpperCase();
  if (!emailStatus || emailStatus === "PENDING") {
    if (r.email_invalid) emailStatus = "INVALID_CONFIRMED";
    else if (!primEm) emailStatus = "MISSING";
    else if (!isValidEmail(primEm)) emailStatus = "INVALID_FORMAT";
    else emailStatus = "FORMAT_ONLY";
  } else if (emailStatus === "FORMAT_ONLY" || emailStatus === "MISSING" || emailStatus === "INVALID_FORMAT") {
    if (r.email_invalid) emailStatus = "INVALID_CONFIRMED";
    else if (!primEm) emailStatus = "MISSING";
    else if (!isValidEmail(primEm)) emailStatus = "INVALID_FORMAT";
    else emailStatus = "FORMAT_ONLY";
  }

  const usablePrimaryMob = mobileStatus === "VERIFIED_WORKING" || mobileStatus === "FORMAT_ONLY";
  const usableAltMob = hasUsableMobile(altMob, false);
  const usablePrimaryEm = emailStatus === "VERIFIED_WORKING" || emailStatus === "FORMAT_ONLY";
  const usableAltEm = hasUsableEmail(altEm, false);

  return {
    mobile_verified_status: mobileStatus,
    email_verified_status: emailStatus,
    has_usable_mobile: usablePrimaryMob || usableAltMob,
    has_usable_email: usablePrimaryEm || usableAltEm,
    has_any_usable_contact: usablePrimaryMob || usableAltMob || usablePrimaryEm || usableAltEm,
    recommended_channel: (usablePrimaryMob || usableAltMob) ? "Call" : ((usablePrimaryEm || usableAltEm) ? "Email" : "None")
  };
}

function deriveWorkflowStage(r) {
  const rawStage = String(r.workflow_stage || "").toUpperCase().trim();
  if (rawStage && WORKFLOW_STAGES.has(rawStage)) return rawStage;
  const rs = String(r.record_status || "Active");
  if (rs === "Duplicate") return "DUPLICATE_REVIEW";
  if (rs === "Rejected") return "DATA_CORRECTION";
  const cs = computeContactStatuses(r);
  return cs.has_any_usable_contact ? "NEW_UNCONTACTED" : "DATA_CORRECTION";
}

function stageToRecordStatus(stage) {
  if (stage === "DUPLICATE_REVIEW" || stage === "DISCARDED") return "Duplicate";
  if (stage === "DATA_CORRECTION") return "Rejected";
  return "Active";
}

function isFollowUpOverdue(r) {
  const fu = r.follow_up_at;
  if (!fu) return false;
  const st = deriveWorkflowStage(r);
  if (st === "QUALIFIED" || st === "DISQUALIFIED" || st === "DISCARDED" || st === "DUPLICATE_REVIEW") return false;
  const ts = new Date(fu).getTime();
  return !Number.isNaN(ts) && ts < Date.now();
}

const TRACKED_DIFF_FIELDS = [
  ["business_name", "Company Name"],
  ["contact_person", "Contact Person"],
  ["contact_person_designation", "Designation"],
  ["mobile_number", "Primary Mobile"],
  ["alternate_mobile", "Alternate Mobile"],
  ["email_id", "Primary Email"],
  ["alternate_email", "Alternate Email"],
  ["address", "Address"],
  ["nature_of_business", "Nature of Business"],
  ["enquiry_type_name", "Enquiry Type"],
  ["business_requirement", "Business Requirement"],
  ["verification_status", "Verification Status"],
  ["next_action", "Next Action"],
  ["assigned_employee_name", "Assigned Employee"],
  ["follow_up_at", "Follow-up Date"],
  ["remarks", "Remarks"]
];

function snapshotLead(r) {
  const out = {};
  for (const [k] of TRACKED_DIFF_FIELDS) {
    out[k] = r[k] === undefined || r[k] === null ? "" : String(r[k]);
  }
  out.source_code = String(r.source_code || "");
  out.source_name = String(r.source_name || r.lead_source || "");
  out.source_record_ref = String(r.source_record_ref || "");
  return out;
}

function diffSnapshots(beforeObj, afterObj) {
  const changes = [];
  if (!beforeObj || !afterObj) return changes;
  for (const [key, label] of TRACKED_DIFF_FIELDS) {
    const bv = String(beforeObj[key] ?? "").trim();
    const av = String(afterObj[key] ?? "").trim();
    if (bv !== av) changes.push({ field: key, label, from: bv, to: av });
  }
  return changes;
}

function buildSideBySideDiff(existing, incoming) {
  const fields = [
    ["source_code", "Source ID"],
    ["source_name", "Source Name"],
    ["source_record_ref", "Source Ref"],
    ["business_name", "Company Name"],
    ["contact_person", "Contact Person"],
    ["mobile_number", "Mobile Number"],
    ["email_id", "Email ID"],
    ["address", "Address"],
    ["enquiry_type_name", "Type of Enquiry"],
    ["collection_date", "Collection Date"],
    ["remarks", "Remarks"]
  ];
  return fields.map(([key, label]) => {
    const ev = String(existing[key] ?? "").trim();
    const iv = String(incoming[key] ?? "").trim();
    let matchStatus = "both_empty";
    if (ev && iv) {
      if (key === "business_name") {
        matchStatus = normCompanyCore(ev) === normCompanyCore(iv) ? "match" : (fuzzyCompanySimilarity(ev, iv) >= 0.84 ? "similar" : "different");
      } else if (key === "mobile_number") {
        matchStatus = normMobile(ev) === normMobile(iv) ? "match" : "different";
      } else if (key === "email_id") {
        matchStatus = normEmail(ev) === normEmail(iv) ? "match" : "different";
      } else {
        matchStatus = ev.toLowerCase() === iv.toLowerCase() ? "match" : "different";
      }
    } else if (ev || iv) {
      matchStatus = iv && !ev ? "incoming_only" : "existing_only";
    }
    return { field: key, label, existing: ev, incoming: iv, status: matchStatus };
  });
}

/**
 * Deterministic Multi-Level Duplicate + Data Quality Classification (ZERO external AI APIs).
 * Returns:
 *   { bucket: "new" | "duplicate" | "possible" | "rejected", level: 0|1|2|3, flagType, reason, matched_lead_code, matched_lead_id, similarity, target_stage }
 */
function classifyCandidate(candidate, existingPool, sourceMapByCode, { isUpdateMode = false, seenActiveRefs = null } = {}) {
  const srcCode = cleanStr(candidate.source_code, 40).toUpperCase();
  const srcRef = normSourceRefSql(candidate.source_record_ref, 180) || "";
  const biz = cleanStr(candidate.business_name, 240);
  const person = cleanStr(candidate.contact_person, 180);
  const mobileRaw = cleanStr(candidate.mobile_number, 60);
  const altMobileRaw = cleanStr(candidate.alternate_mobile, 60);
  const emailRaw = cleanStr(candidate.email_id, 180);
  const altEmailRaw = cleanStr(candidate.alternate_email, 180);
  const addr = cleanText(candidate.address, 1500);

  if (!biz && !person && !mobileRaw && !emailRaw && !addr) {
    return { bucket: "rejected", level: 0, flagType: "EMPTY_ROW", target_stage: "DATA_CORRECTION", reason: "DATA CORRECTION: Completely empty row", matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }

  if (!biz && !person && !mobileRaw && !emailRaw) {
    return { bucket: "rejected", level: 0, flagType: "MISSING_IDENTITY", target_stage: "DATA_CORRECTION", reason: "DATA CORRECTION: Missing Company Name, Contact Person, Mobile & Email", matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }

  if (!srcCode) {
    return { bucket: "rejected", level: 0, flagType: "MISSING_SOURCE", target_stage: "DATA_CORRECTION", reason: "DATA CORRECTION: Source ID is mandatory (select active source from LSM-01)", matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }
  if (!sourceMapByCode.has(srcCode)) {
    return { bucket: "rejected", level: 0, flagType: "INVALID_SOURCE", target_stage: "DATA_CORRECTION", reason: `DATA CORRECTION: Invalid / Inactive Source ID "${srcCode}" (must be Active in LSM-01)`, matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }
  if (candidate.enquiry_type_invalid) {
    return { bucket: "rejected", level: 0, flagType: "INVALID_ENQUIRY_TYPE", target_stage: "DATA_CORRECTION", reason: `DATA CORRECTION: Invalid / Inactive Type of Enquiry "${candidate.enquiry_type_invalid}" (must be Active in ETP-01)`, matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }

  // Usability check — format validation ONLY (never implies confirmed working!)
  const mobOk = hasUsableMobile(mobileRaw, false) || hasUsableMobile(altMobileRaw, false);
  const emOk = hasUsableEmail(emailRaw, false) || hasUsableEmail(altEmailRaw, false);
  const mobInvalidFormat = Boolean(mobileRaw && !isValidMobile(mobileRaw));
  const emInvalidFormat = Boolean(emailRaw && !isValidEmail(emailRaw));

  if (!mobileRaw && !emailRaw && !altMobileRaw && !altEmailRaw) {
    return { bucket: "rejected", level: 0, flagType: "MISSING_CONTACT", target_stage: "DATA_CORRECTION", reason: "DATA CORRECTION: Both Mobile Number and Email ID are missing", matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }
  if (!mobOk && !emOk) {
    const parts = [];
    if (mobInvalidFormat) parts.push(`Invalid Mobile "${mobileRaw}"`);
    if (emInvalidFormat) parts.push(`Invalid Email "${emailRaw}"`);
    return { bucket: "rejected", level: 0, flagType: "UNUSABLE_CONTACT", target_stage: "DATA_CORRECTION", reason: `DATA CORRECTION: No usable contact details (${parts.join(", ") || "missing valid phone/email"})`, matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }

  if (isUpdateMode) {
    return { bucket: "new", level: 0, flagType: "", target_stage: "NEW_UNCONTACTED", reason: "Ready for update match", matched_lead_code: "", matched_lead_id: null, similarity: 0 };
  }

  const cCore = normCompanyCore(biz);
  const cMob = normMobile(mobileRaw);
  const cEmail = normEmail(emailRaw);
  const cRefKey = sourceRefKey(srcCode, srcRef);
  const cFp = buildDuplicateFingerprint({ source_code: srcCode, business_name: biz, contact_person: person, mobile_number: mobileRaw, email_id: emailRaw, address: addr });

  let possibleMatch = null;
  let fuzzyMatch = null;
  const selfId = Number(candidate.exclude_lead_id || 0);

  // Fast O(1) active Source+Ref check aligned with ux_leads_company_source_ref_active (ignores workflow_stage)
  if (cRefKey && seenActiveRefs && seenActiveRefs.has(cRefKey)) {
    const owner = seenActiveRefs.get(cRefKey);
    if (!selfId || Number(owner?.lead_id || 0) !== selfId) {
      const refLabel = owner?.lead_code || owner?._rowLabel || "Existing Lead";
      return {
        bucket: "duplicate",
        level: 1,
        flagType: "DUPLICATE_SOURCE_REF",
        target_stage: "DUPLICATE_REVIEW",
        reason: `DUPLICATE SOURCE REF: ${srcCode} / ${srcRef} already exists in ${refLabel} (routed to Duplicate Review)`,
        matched_lead_code: refLabel,
        matched_lead_id: owner?.lead_id || null,
        similarity: 1
      };
    }
  }

  for (const ex of existingPool) {
    if (selfId && Number(ex.lead_id) === selfId) continue;
    const exStatus = String(ex.record_status || "Active");
    const exStage = String(ex.workflow_stage || "").toUpperCase();
    const exSrc = cleanStr(ex.source_code, 40).toUpperCase();
    const exRefKey = sourceRefKey(exSrc, ex.source_record_ref);
    const refLabel = ex.lead_code || ex._rowLabel || "Existing Lead";

    // Level 1: Exact Company + Source ID + Source Record Ref across ALL Active rows (matches ux_leads_company_source_ref_active!)
    if (cRefKey && exRefKey && exStatus === "Active" && exRefKey === cRefKey) {
      return {
        bucket: "duplicate",
        level: 1,
        flagType: "DUPLICATE_SOURCE_REF",
        target_stage: "DUPLICATE_REVIEW",
        reason: `DUPLICATE SOURCE REF: ${srcCode} / ${srcRef} already exists in ${refLabel} (routed to Duplicate Review)`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    }

    if (exStatus !== "Active" || exStage === "DISCARDED" || exStage === "DUPLICATE_REVIEW") continue;

    const exMob = normMobile(ex.contact_number || ex.mobile_number);
    const exEmail = normEmail(ex.email_id || ex.email);
    const exBiz = ex.company_name || ex.business_name || "";
    const exCore = normCompanyCore(exBiz);
    const exFp = ex.duplicate_fingerprint || buildDuplicateFingerprint({
      source_code: exSrc,
      business_name: exBiz,
      contact_person: ex.contact_person_name || ex.contact_person,
      mobile_number: exMob,
      email_id: exEmail,
      address: ex.address
    });

    // Level 2A: Identical normalized lead data -> skip repeated record
    if (cFp && exFp && cFp === exFp) {
      return {
        bucket: "duplicate",
        level: 2,
        flagType: "EXACT",
        target_stage: "DUPLICATE_REVIEW",
        reason: `EXACT DUPLICATE: Identical normalized record already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    }

    // Level 2B: Exact Mobile + Email match -> strong duplicate flag
    if (cMob && exMob && cMob.length >= 7 && cMob === exMob && cEmail && exEmail && cEmail === exEmail) {
      return {
        bucket: "duplicate",
        level: 2,
        flagType: "STRONG_MOBILE_EMAIL",
        target_stage: "DUPLICATE_REVIEW",
        reason: `STRONG DUPLICATE [Mobile + Email]: Matches ${refLabel} (${mobileRaw} / ${emailRaw})`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    }

    // Level 2C: Exact Mobile match -> strong duplicate flag
    if (cMob && exMob && cMob.length >= 7 && cMob === exMob) {
      return {
        bucket: "duplicate",
        level: 2,
        flagType: "STRONG_MOBILE",
        target_stage: "DUPLICATE_REVIEW",
        reason: `STRONG DUPLICATE [Mobile]: Same mobile (${mobileRaw}) already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    }

    // Level 2D: Exact Email match -> strong duplicate flag
    if (cEmail && exEmail && cEmail === exEmail) {
      return {
        bucket: "duplicate",
        level: 2,
        flagType: "STRONG_EMAIL",
        target_stage: "DUPLICATE_REVIEW",
        reason: `STRONG DUPLICATE [Email]: Same email (${emailRaw}) already exists in ${refLabel}`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    }

    // Level 3A: Normalized Core Company Name match -> possible duplicate flag
    if (!possibleMatch && cCore && exCore && cCore.length >= 2 && cCore === exCore) {
      possibleMatch = {
        bucket: "possible",
        level: 3,
        flagType: "POSSIBLE_NAME",
        target_stage: "DUPLICATE_REVIEW",
        reason: `POSSIBLE DUPLICATE [Company Name]: "${biz}" matches "${exBiz}" (${refLabel})`,
        matched_lead_code: refLabel,
        matched_lead_id: ex.lead_id || null,
        similarity: 1
      };
    } else if (!possibleMatch && cCore && exCore) {
      // Level 3B: Fuzzy Company Name spelling variation (zero AI)
      const sim = fuzzyCompanySimilarity(biz, exBiz);
      if (sim >= 0.84 && (!fuzzyMatch || sim > fuzzyMatch.similarity)) {
        fuzzyMatch = {
          bucket: "possible",
          level: 3,
          flagType: "FUZZY_NAME",
          target_stage: "DUPLICATE_REVIEW",
          reason: `POSSIBLE DUPLICATE [Fuzzy Name ${Math.round(sim * 100)}%]: "${biz}" resembles "${exBiz}" (${refLabel})`,
          matched_lead_code: refLabel,
          matched_lead_id: ex.lead_id || null,
          similarity: Number(sim.toFixed(3))
        };
      }
    }
  }

  if (possibleMatch) return possibleMatch;
  if (fuzzyMatch) return fuzzyMatch;
  const warnFormat = (mobInvalidFormat || emInvalidFormat)
    ? ` (note: ${mobInvalidFormat ? "primary mobile format invalid; using email" : "primary email format invalid; using mobile"})`
    : "";
  return {
    bucket: "new",
    level: 0,
    flagType: "",
    target_stage: "NEW_UNCONTACTED",
    reason: `Ready to route → New / Uncontacted${warnFormat}`,
    matched_lead_code: "",
    matched_lead_id: null,
    similarity: 0
  };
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
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_record_ref VARCHAR(180) DEFAULT NULL`,
        `ALTER TABLE public.leads ALTER COLUMN source_record_ref SET DEFAULT NULL`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_id VARCHAR(180) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS enquiry_type_code VARCHAR(40) DEFAULT 'ENQ-010'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS enquiry_type_name VARCHAR(160) DEFAULT 'Requirement Not Identified'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS collection_date DATE`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS duplicate_fingerprint VARCHAR(128) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS record_status VARCHAR(32) NOT NULL DEFAULT 'Active'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS duplicate_reason TEXT DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS matched_lead_code VARCHAR(40) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS remarks TEXT DEFAULT ''`,
        // Additive Lead Management Workflow columns (non-destructive, nullable / safe defaults)
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS workflow_stage VARCHAR(40) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS duplicate_flag_type VARCHAR(40) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS matched_lead_id BIGINT`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS contact_person_designation VARCHAR(120) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS alternate_mobile VARCHAR(60) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS alternate_email VARCHAR(180) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS nature_of_business VARCHAR(240) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS business_requirement TEXT DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS mobile_invalid BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_invalid BOOLEAN NOT NULL DEFAULT FALSE`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS mobile_verified_status VARCHAR(32) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_verified_status VARCHAR(32) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS verification_status VARCHAR(48) DEFAULT 'Pending Verification'`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS next_action VARCHAR(240) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS follow_up_at TIMESTAMPTZ`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS assigned_employee_id BIGINT`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS assigned_employee_name VARCHAR(160) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS closure_outcome VARCHAR(32) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS closure_reason VARCHAR(160) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS closure_remarks TEXT DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS closed_by VARCHAR(120) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS original_snapshot JSONB`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS last_activity_outcome VARCHAR(80) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS communication_time_slot VARCHAR(80) DEFAULT ''`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS follow_up_date DATE`,
        `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS follow_up_time_slot VARCHAR(80) DEFAULT ''`
      ];
      for (const q of alters) {
        try {
          await pool.query(q);
        } catch (altErr) {
          console.warn("[LDM-SCHEMA-ALTER]", altErr?.code || "", altErr?.message || altErr);
        }
      }
      // Internal child tables use ON DELETE CASCADE so deleting leads never gets blocked by workflow logs
      const childDdls = [
        `CREATE TABLE IF NOT EXISTS public.ldm_lead_activities (
          activity_id BIGSERIAL PRIMARY KEY,
          activity_code VARCHAR(40) NOT NULL DEFAULT '',
          company_id BIGINT NOT NULL,
          lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
          lead_code VARCHAR(40) DEFAULT '',
          communication_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          communication_date DATE,
          time_of_day_slot VARCHAR(80) DEFAULT '',
          method VARCHAR(24) NOT NULL,
          contact_person VARCHAR(180) DEFAULT '',
          contact_detail_used VARCHAR(180) DEFAULT '',
          outcome VARCHAR(80) NOT NULL,
          discussion_remarks TEXT DEFAULT '',
          next_action VARCHAR(240) DEFAULT '',
          follow_up_at TIMESTAMPTZ,
          follow_up_date DATE,
          follow_up_time_slot VARCHAR(80) DEFAULT '',
          assigned_employee_id BIGINT,
          assigned_employee_name VARCHAR(160) DEFAULT '',
          routed_from_stage VARCHAR(40) DEFAULT '',
          routed_to_stage VARCHAR(40) DEFAULT '',
          recorded_by VARCHAR(120) DEFAULT '',
          recorded_by_user_id BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
        `ALTER TABLE public.ldm_lead_activities ADD COLUMN IF NOT EXISTS communication_date DATE`,
        `ALTER TABLE public.ldm_lead_activities ADD COLUMN IF NOT EXISTS time_of_day_slot VARCHAR(80) DEFAULT ''`,
        `ALTER TABLE public.ldm_lead_activities ADD COLUMN IF NOT EXISTS follow_up_date DATE`,
        `ALTER TABLE public.ldm_lead_activities ADD COLUMN IF NOT EXISTS follow_up_time_slot VARCHAR(80) DEFAULT ''`,
        `CREATE INDEX IF NOT EXISTS ix_ldm_act_company_lead ON public.ldm_lead_activities (company_id, lead_id, communication_at DESC)`,
        `CREATE TABLE IF NOT EXISTS public.ldm_lead_history (
          history_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
          lead_code VARCHAR(40) DEFAULT '',
          event_type VARCHAR(48) NOT NULL,
          from_stage VARCHAR(40) DEFAULT '',
          to_stage VARCHAR(40) DEFAULT '',
          reason TEXT DEFAULT '',
          changes_json JSONB,
          actor_name VARCHAR(120) DEFAULT '',
          actor_user_id BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
        `CREATE INDEX IF NOT EXISTS ix_ldm_hist_company_lead ON public.ldm_lead_history (company_id, lead_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS public.ldm_custom_options (
          option_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          category VARCHAR(48) NOT NULL,
          value VARCHAR(160) NOT NULL,
          created_by VARCHAR(120) DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS ux_ldm_custom_opt_ci ON public.ldm_custom_options (company_id, category, LOWER(TRIM(value)))`
      ];
      for (const ddl of childDdls) {
        try {
          await pool.query(ddl);
        } catch (ddlErr) {
          console.warn("[LDM-SCHEMA-CHILD]", ddlErr?.code || "", ddlErr?.message || ddlErr);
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

async function fetchEmployees(pool, cid, dbActive) {
  if (!dbActive) {
    return getMemStore(cid).employees || DEFAULT_EMPLOYEES;
  }
  try {
    const cols = await getTableColumns(pool, "employees");
    if (!cols) return [];
    const nameCol = cols.has("full_name") ? "full_name" : (cols.has("employee_name") ? "employee_name" : (cols.has("name") ? "name" : "''::text"));
    const idCol = cols.has("employee_id") ? "employee_id" : (cols.has("id") ? "id" : null);
    if (!idCol) return [];
    const codeCol = cols.has("employee_code") ? "employee_code" : "''::text";
    const desigCol = cols.has("designation") ? "designation" : "''::text";
    const activeClause = cols.has("status") ? `AND UPPER(COALESCE(status,'ACTIVE')) IN ('ACTIVE','CONFIRMED','PROBATION')` : "";
    const companyClause = cols.has("company_id") ? `WHERE company_id = $1 ${activeClause}` : (activeClause ? `WHERE 1=1 ${activeClause}` : "");
    const params = cols.has("company_id") ? [cid] : [];
    const r = await pool.query(
      `SELECT ${idCol} AS employee_id, ${codeCol} AS employee_code, ${nameCol} AS full_name, ${desigCol} AS designation
       FROM public.employees ${companyClause}
       ORDER BY ${nameCol} ASC
       LIMIT 5000`,
      params
    );
    return (r.rows || []).filter((e) => e.full_name);
  } catch (err) {
    console.warn("[LDM-EMP-FETCH]", err?.code || "", err?.message || err);
    return [];
  }
}

function dedupeCi(list) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    const v = cleanStr(item, 160);
    if (!v) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

async function fetchMergedWorkflowOptions(pool, cid, dbActive) {
  const rows = !dbActive
    ? (getMemStore(cid).customOptions || [])
    : (await pool.query(
        `SELECT category, value FROM public.ldm_custom_options WHERE company_id=$1 ORDER BY value ASC`,
        [cid]
      ).catch(() => ({ rows: [] }))).rows || [];

  const byCat = {};
  for (const r of rows) {
    const c = String(r.category || "").toLowerCase();
    if (!byCat[c]) byCat[c] = [];
    byCat[c].push(r.value);
  }

  return {
    outcomesByMethod: {
      Call: dedupeCi([...CALL_OUTCOMES, ...(byCat.outcome_call || [])]),
      Email: dedupeCi([...EMAIL_OUTCOMES, ...(byCat.outcome_email || [])]),
      Visit: dedupeCi([...VISIT_OUTCOMES, ...(byCat.outcome_visit || [])])
    },
    disqualifyReasons: dedupeCi([...DISQUALIFY_REASONS, ...(byCat.disqualify_reason || [])]),
    verificationStatuses: dedupeCi([...VERIFICATION_STATUSES, ...(byCat.verification_status || [])]),
    timeSlots: dedupeCi([...TIME_OF_DAY_SLOTS, ...(byCat.time_slot || [])]),
    designations: dedupeCi([...DEFAULT_DESIGNATIONS, ...(byCat.designation || [])])
  };
}

async function ensureCustomOption(pool, cid, dbActive, category, value, actor = "System") {
  const cat = String(category || "").toLowerCase();
  const val = cleanStr(value, 160);
  if (!CUSTOM_OPTION_CATEGORIES.has(cat) || !val) return false;
  const builtin = cat === "time_slot" ? TIME_OF_DAY_SLOTS
    : cat === "designation" ? DEFAULT_DESIGNATIONS
    : cat === "verification_status" ? VERIFICATION_STATUSES
    : cat === "disqualify_reason" ? DISQUALIFY_REASONS
    : cat === "outcome_call" ? CALL_OUTCOMES
    : cat === "outcome_email" ? EMAIL_OUTCOMES
    : cat === "outcome_visit" ? VISIT_OUTCOMES
    : [];
  if (builtin.some((x) => x.toLowerCase() === val.toLowerCase())) return false;
  if (!dbActive) {
    const st = getMemStore(cid);
    if (!Array.isArray(st.customOptions)) st.customOptions = [];
    if (st.customOptions.some((o) => o.category === cat && String(o.value).toLowerCase() === val.toLowerCase())) return false;
    st.customOptions.push({ option_id: ++st.seq.opt, company_id: cid, category: cat, value: val, created_by: actor });
    invalidateLdmMetaCache(cid);
    return true;
  }
  const ins = await pool.query(
    `INSERT INTO public.ldm_custom_options (company_id, category, value, created_by)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (company_id, category, LOWER(TRIM(value))) DO NOTHING`,
    [cid, cat, val, cleanStr(actor, 120)]
  ).catch(() => ({ rowCount: 0 }));
  if (ins.rowCount > 0) invalidateLdmMetaCache(cid);
  return ins.rowCount > 0;
}

function outcomeCategoryForMethod(methodName) {
  const m = String(methodName || "Call").toLowerCase();
  if (m === "email") return "outcome_email";
  if (m === "visit") return "outcome_visit";
  return "outcome_call";
}

function classifyActivityOutcomeRoute(leadRow, methodName, outcome, nextMobInvalid, nextEmailInvalid) {
  const prevStage = deriveWorkflowStage(leadRow);
  let nextMobStatus = String(leadRow.mobile_verified_status || "");
  let nextEmailStatus = String(leadRow.email_verified_status || "");
  let mobInv = Boolean(nextMobInvalid);
  let emInv = Boolean(nextEmailInvalid);
  let nextStage = prevStage;
  const outLow = String(outcome || "").toLowerCase();

  if (methodName === "Call") {
    if (/^connected/i.test(outcome)) {
      nextMobStatus = "VERIFIED_WORKING";
      mobInv = false;
      nextStage = "RESPONDED";
    } else if (/invalid number|wrong number/i.test(outLow)) {
      mobInv = true;
      nextMobStatus = "INVALID_CONFIRMED";
      const hasAltMob = hasUsableMobile(leadRow.alternate_mobile, false);
      const hasEm = hasUsableEmail(leadRow.email_id, emInv) || hasUsableEmail(leadRow.alternate_email, false);
      nextStage = (hasAltMob || hasEm) ? "AWAITING_RESPONSE" : "DATA_CORRECTION";
    } else if (!["QUALIFIED", "DISQUALIFIED", "QUALIFICATION"].includes(prevStage)) {
      nextStage = "AWAITING_RESPONSE";
    }
  } else if (methodName === "Email") {
    if (/response received|replied|interested|rate requested/i.test(outLow)) {
      nextEmailStatus = "VERIFIED_WORKING";
      emInv = false;
      nextStage = "RESPONDED";
    } else if (/bounced|invalid email/i.test(outLow)) {
      emInv = true;
      nextEmailStatus = /bounced/i.test(outLow) ? "BOUNCED" : "INVALID_CONFIRMED";
      const hasMob = hasUsableMobile(leadRow.contact_number, mobInv) || hasUsableMobile(leadRow.alternate_mobile, false);
      const hasAltEm = hasUsableEmail(leadRow.alternate_email, false);
      nextStage = (hasMob || hasAltEm) ? "AWAITING_RESPONSE" : "DATA_CORRECTION";
    } else if (!["QUALIFIED", "DISQUALIFIED", "QUALIFICATION", "RESPONDED"].includes(prevStage)) {
      nextStage = "AWAITING_RESPONSE";
    }
  } else if (methodName === "Visit") {
    if (/person met|meeting completed|quote requested/i.test(outLow)) {
      nextStage = "RESPONDED";
    } else if (/incorrect address/i.test(outLow)) {
      const csAfter = computeContactStatuses({ ...leadRow, mobile_invalid: mobInv, email_invalid: emInv });
      nextStage = csAfter.has_any_usable_contact
        ? (["QUALIFIED", "DISQUALIFIED", "QUALIFICATION"].includes(prevStage) ? prevStage : "AWAITING_RESPONSE")
        : "DATA_CORRECTION";
    } else if (!["QUALIFIED", "DISQUALIFIED", "QUALIFICATION"].includes(prevStage)) {
      nextStage = "AWAITING_RESPONSE";
    }
  }
  return { nextStage, nextMobStatus, nextEmailStatus, mobInv, emInv };
}

async function fetchAllLeads(pool, cid, dbActive) {
  if (!dbActive) return getMemStore(cid).leads;
  const r = await pool.query(
    `SELECT *
     FROM public.leads
     WHERE company_id=$1
     ORDER BY lead_id DESC
     LIMIT 5000`,
    [cid]
  );
  return r.rows || [];
}

// Lean projection for fast duplicate screening & Excel upload (far lower latency & RAM than SELECT *)
async function fetchLeadsForDedup(pool, cid, dbActive) {
  if (!dbActive) return getMemStore(cid).leads;
  const r = await pool.query(
    `SELECT lead_id, lead_code, source_id, source_code, lead_source, source_record_ref,
            company_name, contact_person_name, contact_number, email_id, address,
            duplicate_fingerprint, record_status, workflow_stage,
            enquiry_type_code, enquiry_type_name, collection_date, remarks
     FROM public.leads
     WHERE company_id=$1
     ORDER BY lead_id DESC
     LIMIT 10000`,
    [cid]
  );
  return r.rows || [];
}

function buildActiveRefMap(rows) {
  const map = new Map();
  for (const ex of rows || []) {
    if (String(ex.record_status || "Active") !== "Active") continue;
    const key = sourceRefKey(ex.source_code, ex.source_record_ref);
    if (key && !map.has(key)) {
      map.set(key, { lead_id: ex.lead_id || null, lead_code: ex.lead_code || ex._rowLabel || "Existing Lead" });
    }
  }
  return map;
}

function normalizeOutRow(r) {
  const cs = computeContactStatuses(r);
  const stage = deriveWorkflowStage(r);
  const overdue = isFollowUpOverdue({ ...r, workflow_stage: stage });
  return {
    lead_id: Number(r.lead_id),
    lead_code: r.lead_code || "",
    source_id: r.source_id ? Number(r.source_id) : null,
    source_code: r.source_code || "",
    source_name: r.lead_source || r.source_name || "",
    source_record_ref: r.source_record_ref || "",
    business_name: r.company_name || r.business_name || "",
    contact_person: r.contact_person_name || r.contact_person || "",
    contact_person_designation: r.contact_person_designation || "",
    mobile_number: r.contact_number || r.mobile_number || "",
    alternate_mobile: r.alternate_mobile || "",
    email_id: r.email_id || r.email || "",
    alternate_email: r.alternate_email || "",
    address: r.address || "",
    nature_of_business: r.nature_of_business || "",
    enquiry_type_code: r.enquiry_type_code || "ENQ-010",
    enquiry_type_name: r.enquiry_type_name || "Requirement Not Identified",
    business_requirement: r.business_requirement || "",
    collection_date: r.collection_date ? String(r.collection_date).slice(0, 10) : "",
    remarks: r.remarks || r.latest_remark || "",
    record_status: r.record_status || "Active",
    workflow_stage: stage,
    duplicate_flag_type: r.duplicate_flag_type || "",
    duplicate_reason: r.duplicate_reason || "",
    matched_lead_code: r.matched_lead_code || "",
    matched_lead_id: r.matched_lead_id ? Number(r.matched_lead_id) : null,
    mobile_invalid: Boolean(r.mobile_invalid),
    email_invalid: Boolean(r.email_invalid),
    mobile_verified_status: cs.mobile_verified_status,
    email_verified_status: cs.email_verified_status,
    has_usable_mobile: cs.has_usable_mobile,
    has_usable_email: cs.has_usable_email,
    has_any_usable_contact: cs.has_any_usable_contact,
    recommended_channel: cs.recommended_channel,
    verification_status: r.verification_status || "Pending Verification",
    next_action: r.next_action || "",
    follow_up_at: r.follow_up_at ? String(r.follow_up_at) : "",
    follow_up_date: r.follow_up_date ? String(r.follow_up_date).slice(0, 10) : (r.follow_up_at ? String(r.follow_up_at).slice(0, 10) : ""),
    follow_up_time_slot: r.follow_up_time_slot || "",
    communication_time_slot: r.communication_time_slot || "",
    is_overdue: overdue,
    assigned_employee_id: r.assigned_employee_id ? Number(r.assigned_employee_id) : null,
    assigned_employee_name: r.assigned_employee_name || "",
    closure_outcome: r.closure_outcome || "",
    closure_reason: r.closure_reason || "",
    closure_remarks: r.closure_remarks || "",
    closed_at: r.closed_at ? String(r.closed_at) : "",
    closed_by: r.closed_by || "",
    original_snapshot: r.original_snapshot || null,
    last_activity_at: r.last_activity_at ? String(r.last_activity_at) : "",
    last_activity_outcome: r.last_activity_outcome || "",
    // Explicitly separated status semantics (never derived from imported remarks)
    mobile_format_status: (() => {
      const m = cleanStr(r.contact_number || r.mobile_number, 60);
      if (!m) return "Missing";
      return isValidMobile(m) ? "Valid Format" : "Invalid Format";
    })(),
    email_format_status: (() => {
      const e = cleanStr(r.email_id || r.email, 180);
      if (!e) return "Missing";
      return isValidEmail(e) ? "Valid Format" : "Invalid Format";
    })(),
    contact_verification_status: (() => {
      if (cs.mobile_verified_status === "VERIFIED_WORKING" || cs.email_verified_status === "VERIFIED_WORKING") return "Verified Working";
      if (cs.mobile_verified_status === "INVALID_CONFIRMED" && (cs.email_verified_status === "BOUNCED" || cs.email_verified_status === "INVALID_CONFIRMED")) return "Invalid Confirmed";
      if (cs.mobile_verified_status === "INVALID_CONFIRMED") return "Mobile Invalid Confirmed";
      if (cs.email_verified_status === "BOUNCED" || cs.email_verified_status === "INVALID_CONFIRMED") return "Email Bounced / Invalid";
      return "Unverified";
    })(),
    communication_outcome: (r.last_activity_at && r.last_activity_outcome) ? String(r.last_activity_outcome) : "No Activity Logged",
    is_contacted: Boolean(r.last_activity_at),
    qualification_outcome: stage === "QUALIFIED" ? "Qualified" : (stage === "DISQUALIFIED" ? "Disqualified" : (stage === "DEFERRED" ? "Deferred" : "Pending")),
    created_by: r.created_by || "",
    created_at: r.created_at || "",
    updated_at: r.updated_at || ""
  };
}

function computeWorkflowCounts(rows) {
  const c = {
    all: 0,
    duplicate_review: 0,
    data_correction: 0,
    new_uncontacted: 0,
    awaiting_response: 0,
    responded: 0,
    qualification: 0,
    qualified: 0,
    disqualified: 0,
    deferred: 0,
    overdue: 0,
    // Legacy aliases preserved for backward compatibility
    active: 0,
    duplicate: 0,
    rejected: 0
  };
  for (const r of rows) {
    const stage = deriveWorkflowStage(r);
    const rs = String(r.record_status || "Active");
    if (stage === "DISCARDED") continue;
    c.all++;
    if (rs === "Active") c.active++;
    if (rs === "Duplicate") c.duplicate++;
    if (rs === "Rejected") c.rejected++;
    if (stage === "DUPLICATE_REVIEW") c.duplicate_review++;
    else if (stage === "DATA_CORRECTION") c.data_correction++;
    else if (stage === "NEW_UNCONTACTED") c.new_uncontacted++;
    else if (stage === "AWAITING_RESPONSE") c.awaiting_response++;
    else if (stage === "RESPONDED") c.responded++;
    else if (stage === "QUALIFICATION") c.qualification++;
    else if (stage === "QUALIFIED") c.qualified++;
    else if (stage === "DISQUALIFIED") c.disqualified++;
    else if (stage === "DEFERRED") {
      c.deferred++;
    }
    if (isFollowUpOverdue({ ...r, workflow_stage: stage })) c.overdue++;
  }
  return c;
}

function matchesTabFilter(out, tabKey, includeDeferredInAwaiting = true) {
  const t = String(tabKey || "all").trim().toLowerCase();
  if (out.workflow_stage === "DISCARDED") return false;
  if (t === "all" || t === "register" || t === "all_leads") return true;
  if (t === "active") return out.record_status === "Active";
  if (t === "duplicate_review" || t === "duplicates" || t === "duplicate") return out.workflow_stage === "DUPLICATE_REVIEW";
  if (t === "data_correction" || t === "rejected") return out.workflow_stage === "DATA_CORRECTION";
  if (t === "new_uncontacted" || t === "new") return out.workflow_stage === "NEW_UNCONTACTED";
  if (t === "awaiting_response" || t === "awaiting") {
    return out.workflow_stage === "AWAITING_RESPONSE" || (includeDeferredInAwaiting && out.workflow_stage === "DEFERRED");
  }
  if (t === "deferred") return out.workflow_stage === "DEFERRED";
  if (t === "responded") return out.workflow_stage === "RESPONDED";
  if (t === "qualification") return out.workflow_stage === "QUALIFICATION";
  if (t === "qualified") return out.workflow_stage === "QUALIFIED";
  if (t === "disqualified") return out.workflow_stage === "DISQUALIFIED";
  return true;
}

function applyLeadFiltersAndSort(rows, params = {}) {
  const tabKey = String(params.tab || params.stage || params.status || "all").trim().toLowerCase();
  const q = cleanStr(params.q, 120).toLowerCase();
  const sourceCode = cleanStr(params.source_code, 40).toUpperCase();
  const enquiryCode = cleanStr(params.enquiry_type_code, 40).toUpperCase();
  const empId = Number(params.assigned_employee_id || 0);
  const empName = cleanStr(params.assigned_employee_name, 120).toLowerCase();
  const dateFrom = parseDateIso(params.date_from);
  const dateTo = parseDateIso(params.date_to);
  const followUpFilter = String(params.pending_followup || "").trim().toLowerCase();
  const stageFilter = String(params.workflow_stage || "").trim().toUpperCase();
  const sort = String(params.sort || "newest").trim().toLowerCase();

  const todayIso = new Date().toISOString().slice(0, 10);
  const filtered = rows.filter((r) => {
    if (!matchesTabFilter(r, tabKey, true)) return false;
    if (stageFilter && r.workflow_stage !== stageFilter) return false;
    if (sourceCode && r.source_code.toUpperCase() !== sourceCode) return false;
    if (enquiryCode && r.enquiry_type_code.toUpperCase() !== enquiryCode) return false;
    if (empId > 0 && Number(r.assigned_employee_id || 0) !== empId) return false;
    if (empName && !String(r.assigned_employee_name || "").toLowerCase().includes(empName)) return false;
    if (dateFrom || dateTo) {
      const dStr = (r.collection_date || String(r.created_at || "").slice(0, 10));
      if (dateFrom && dStr && dStr < dateFrom) return false;
      if (dateTo && dStr && dStr > dateTo) return false;
    }
    if (followUpFilter) {
      if (followUpFilter === "overdue" && !r.is_overdue) return false;
      else if (followUpFilter === "deferred" && r.workflow_stage !== "DEFERRED") return false;
      else if (followUpFilter === "today" && String(r.follow_up_at || "").slice(0, 10) !== todayIso) return false;
      else if ((followUpFilter === "1" || followUpFilter === "pending") && !r.follow_up_at) return false;
    }
    if (q) {
      const hay = [
        r.lead_code, r.source_code, r.source_name, r.source_record_ref,
        r.business_name, r.contact_person, r.mobile_number, r.alternate_mobile,
        r.email_id, r.alternate_email, r.address, r.enquiry_type_name,
        r.duplicate_reason, r.workflow_stage, r.assigned_employee_name,
        r.closure_reason, r.next_action, r.nature_of_business
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "oldest") return a.lead_id - b.lead_id;
    if (sort === "company_asc") return String(a.business_name || "").localeCompare(String(b.business_name || ""));
    if (sort === "followup_asc") {
      const fa = a.follow_up_at ? new Date(a.follow_up_at).getTime() : Number.MAX_SAFE_INTEGER;
      const fb = b.follow_up_at ? new Date(b.follow_up_at).getTime() : Number.MAX_SAFE_INTEGER;
      return fa - fb;
    }
    if (sort === "updated_desc") {
      return new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime();
    }
    return b.lead_id - a.lead_id;
  });
  return filtered;
}

async function appendHistory(pool, cid, dbActive, entry) {
  const nowIso = new Date().toISOString();
  if (!dbActive) {
    const st = getMemStore(cid);
    const hid = ++st.seq.hist;
    st.history.unshift({
      history_id: hid,
      company_id: cid,
      lead_id: Number(entry.lead_id),
      lead_code: entry.lead_code || "",
      event_type: entry.event_type || "UPDATED",
      from_stage: entry.from_stage || "",
      to_stage: entry.to_stage || "",
      reason: entry.reason || "",
      changes_json: entry.changes_json || [],
      actor_name: entry.actor_name || "System",
      actor_user_id: entry.actor_user_id || null,
      created_at: nowIso
    });
    return;
  }
  try {
    await pool.query(
      `INSERT INTO public.ldm_lead_history
        (company_id, lead_id, lead_code, event_type, from_stage, to_stage, reason, changes_json, actor_name, actor_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [
        cid,
        Number(entry.lead_id),
        entry.lead_code || "",
        entry.event_type || "UPDATED",
        entry.from_stage || "",
        entry.to_stage || "",
        entry.reason || "",
        JSON.stringify(entry.changes_json || []),
        entry.actor_name || "System",
        entry.actor_user_id || null
      ]
    );
  } catch (err) {
    console.warn("[LDM-HISTORY-INSERT]", err?.code || "", err?.message || err);
  }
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
    { header: "Workflow Stage", key: "workflow_stage", width: 20 },
    { header: "Source ID", key: "source_code", width: 12 },
    { header: "Source Name", key: "source_name", width: 22 },
    { header: "Source Record Reference", key: "source_record_ref", width: 22 },
    { header: "Customer / Company Name", key: "business_name", width: 28 },
    { header: "Contact Person Name", key: "contact_person", width: 22 },
    { header: "Designation", key: "contact_person_designation", width: 18 },
    { header: "Mobile Number", key: "mobile_number", width: 16 },
    { header: "Mobile Status", key: "mobile_verified_status", width: 18 },
    { header: "Alternate Mobile", key: "alternate_mobile", width: 16 },
    { header: "Email ID", key: "email_id", width: 24 },
    { header: "Email Status", key: "email_verified_status", width: 18 },
    { header: "Alternate Email", key: "alternate_email", width: 22 },
    { header: "Address", key: "address", width: 30 },
    { header: "Nature of Business", key: "nature_of_business", width: 22 },
    { header: "Type of Enquiry", key: "enquiry_type_name", width: 24 },
    { header: "Business Requirement", key: "business_requirement", width: 26 },
    { header: "Verification Status", key: "verification_status", width: 20 },
    { header: "Assigned Employee", key: "assigned_employee_name", width: 20 },
    { header: "Next Action", key: "next_action", width: 22 },
    { header: "Follow-up Date", key: "follow_up_at", width: 20 },
    { header: "Last Activity Outcome", key: "last_activity_outcome", width: 20 },
    { header: "Closure Outcome", key: "closure_outcome", width: 16 },
    { header: "Closure Reason", key: "closure_reason", width: 24 },
    { header: "Lead Collection Date", key: "collection_date", width: 18 },
    { header: "Remarks", key: "remarks", width: 26 },
    { header: "Status", key: "record_status", width: 12 },
    { header: "Duplicate / Correction Reason", key: "duplicate_reason", width: 38 },
    { header: "Matched Lead", key: "matched_lead_code", width: 16 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) {
    ws.addRow({
      lead_code: safeExcelCell(r.lead_code),
      workflow_stage: safeExcelCell(r.workflow_stage),
      source_code: safeExcelCell(r.source_code),
      source_name: safeExcelCell(r.source_name),
      source_record_ref: safeExcelCell(r.source_record_ref),
      business_name: safeExcelCell(r.business_name),
      contact_person: safeExcelCell(r.contact_person),
      contact_person_designation: safeExcelCell(r.contact_person_designation),
      mobile_number: safeExcelCell(r.mobile_number),
      mobile_verified_status: safeExcelCell(r.mobile_verified_status),
      alternate_mobile: safeExcelCell(r.alternate_mobile),
      email_id: safeExcelCell(r.email_id),
      email_verified_status: safeExcelCell(r.email_verified_status),
      alternate_email: safeExcelCell(r.alternate_email),
      address: safeExcelCell(r.address),
      nature_of_business: safeExcelCell(r.nature_of_business),
      enquiry_type_name: safeExcelCell(r.enquiry_type_name),
      business_requirement: safeExcelCell(r.business_requirement),
      verification_status: safeExcelCell(r.verification_status),
      assigned_employee_name: safeExcelCell(r.assigned_employee_name),
      next_action: safeExcelCell(r.next_action),
      follow_up_at: safeExcelCell(r.follow_up_at ? String(r.follow_up_at).slice(0, 16).replace("T", " ") : ""),
      last_activity_outcome: safeExcelCell(r.last_activity_outcome),
      closure_outcome: safeExcelCell(r.closure_outcome),
      closure_reason: safeExcelCell(r.closure_reason),
      collection_date: safeExcelCell(r.collection_date),
      remarks: safeExcelCell(r.remarks),
      record_status: safeExcelCell(r.record_status),
      duplicate_reason: safeExcelCell(r.duplicate_reason),
      matched_lead_code: safeExcelCell(r.matched_lead_code)
    });
  }
  return wb.xlsx.writeBuffer();
}

async function buildValidationReportWorkbook(reportRows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("Import_Validation_Report");
  ws.columns = [
    { header: "Excel Row #", key: "row_no", width: 12 },
    { header: "Result", key: "bucket", width: 16 },
    { header: "Target Tab / Stage", key: "target_stage", width: 22 },
    { header: "Flag Type", key: "flag_type", width: 22 },
    { header: "Matched Lead", key: "matched_lead_code", width: 18 },
    { header: "Source ID", key: "source_code", width: 14 },
    { header: "Company Name", key: "business_name", width: 28 },
    { header: "Mobile", key: "mobile_number", width: 16 },
    { header: "Email", key: "email_id", width: 24 },
    { header: "Exact Reason / Validation Message", key: "reason", width: 52 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of reportRows) {
    ws.addRow({
      row_no: Number(r.row_no || 0),
      bucket: safeExcelCell(String(r.bucket || "").toUpperCase()),
      target_stage: safeExcelCell(r.target_stage || ""),
      flag_type: safeExcelCell(r.flagType || r.flag_type || ""),
      matched_lead_code: safeExcelCell(r.matched_lead_code || ""),
      source_code: safeExcelCell(r.source_code || ""),
      business_name: safeExcelCell(r.business_name || ""),
      mobile_number: safeExcelCell(r.mobile_number || ""),
      email_id: safeExcelCell(r.email_id || ""),
      reason: safeExcelCell(r.duplicate_reason || r.reason || "")
    });
  }
  return wb.xlsx.writeBuffer();
}

async function buildActivityTemplateWorkbook(employees, wfMeta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("Activity_Qualification_Import");
  ws.columns = [
    { header: "Lead ID *", key: "lead_code", width: 16 },
    { header: "Activity Date (YYYY-MM-DD)", key: "communication_date", width: 22 },
    { header: "Time of Day Slot", key: "time_of_day_slot", width: 28 },
    { header: "Method (Call/Email/Visit)", key: "method", width: 20 },
    { header: "Outcome", key: "outcome", width: 26 },
    { header: "Contact Detail Used", key: "contact_detail_used", width: 22 },
    { header: "Person Spoken / Contacted", key: "contact_person", width: 22 },
    { header: "Designation", key: "contact_person_designation", width: 24 },
    { header: "Assigned Employee (EMP-01)", key: "assigned_employee", width: 26 },
    { header: "Next Action", key: "next_action", width: 24 },
    { header: "Next Follow-up Date (YYYY-MM-DD)", key: "follow_up_date", width: 24 },
    { header: "Follow-up Time Slot", key: "follow_up_time_slot", width: 28 },
    { header: "Discussion Remarks", key: "discussion_remarks", width: 32 },
    { header: "Verification Status", key: "verification_status", width: 24 },
    { header: "Nature of Business", key: "nature_of_business", width: 22 },
    { header: "Business Requirement", key: "business_requirement", width: 28 },
    { header: "Closure Outcome (Qualified/Disqualified/Deferred)", key: "closure_outcome", width: 30 },
    { header: "Qualification / Disqualification Reason", key: "closure_reason", width: 28 },
    { header: "Closure Remarks", key: "closure_remarks", width: 28 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2B4C" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const addRefSheet = (name, headerColor, cols, items) => {
    const sh = wb.addWorksheet(name);
    sh.columns = cols;
    sh.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sh.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: headerColor } };
    sh.views = [{ state: "frozen", ySplit: 1 }];
    items.forEach((it) => sh.addRow(it));
    return Math.max(2, items.length + 1);
  };

  const empItems = (employees || []).map((e) => ({
    code: safeExcelCell(e.employee_code || ""),
    name: safeExcelCell(e.full_name || ""),
    desig: safeExcelCell(e.designation || "")
  }));
  const empEnd = addRefSheet("Employees_EMP01", "FF0F766E", [
    { header: "Code", key: "code", width: 14 },
    { header: "Employee Name", key: "name", width: 28 },
    { header: "Designation", key: "desig", width: 24 }
  ], empItems.length ? empItems : [{ code: "", name: "(Add employees in EMP-01)", desig: "" }]);

  const slotEnd = addRefSheet("Time_Slots", "FF1D4ED8", [{ header: "Time of Day Slot", key: "v", width: 32 }], (wfMeta.timeSlots || TIME_OF_DAY_SLOTS).map((v) => ({ v: safeExcelCell(v) })));
  const allOutcomes = dedupeCi([
    ...(wfMeta.outcomesByMethod?.Call || []),
    ...(wfMeta.outcomesByMethod?.Email || []),
    ...(wfMeta.outcomesByMethod?.Visit || [])
  ]);
  const outEnd = addRefSheet("Outcomes", "FF7C3AED", [{ header: "Outcome", key: "v", width: 30 }], allOutcomes.map((v) => ({ v: safeExcelCell(v) })));
  const desigEnd = addRefSheet("Designations", "FF0369A1", [{ header: "Designation", key: "v", width: 30 }], (wfMeta.designations || DEFAULT_DESIGNATIONS).map((v) => ({ v: safeExcelCell(v) })));
  const verEnd = addRefSheet("Verification_Statuses", "FF15803D", [{ header: "Verification Status", key: "v", width: 28 }], (wfMeta.verificationStatuses || VERIFICATION_STATUSES).map((v) => ({ v: safeExcelCell(v) })));
  const rsnEnd = addRefSheet("Closure_Reasons", "FFB45309", [{ header: "Qualification / Disqualification Reason", key: "v", width: 34 }], (wfMeta.disqualifyReasons || DISQUALIFY_REASONS).map((v) => ({ v: safeExcelCell(v) })));

  for (let r = 2; r <= 301; r++) {
    ws.getCell(`B${r}`).numFmt = "yyyy-mm-dd";
    ws.getCell(`K${r}`).numFmt = "yyyy-mm-dd";
    ws.getCell(`C${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Time_Slots!$A$2:$A$${slotEnd}`] };
    ws.getCell(`D${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"Call,Email,Visit"`] };
    ws.getCell(`E${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Outcomes!$A$2:$A$${outEnd}`] };
    ws.getCell(`H${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Designations!$A$2:$A$${desigEnd}`] };
    ws.getCell(`I${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Employees_EMP01!$B$2:$B$${empEnd}`] };
    ws.getCell(`L${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Time_Slots!$A$2:$A$${slotEnd}`] };
    ws.getCell(`N${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Verification_Statuses!$A$2:$A$${verEnd}`] };
    ws.getCell(`Q${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"Qualified,Disqualified,Deferred"`] };
    ws.getCell(`R${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Closure_Reasons!$A$2:$A$${rsnEnd}`] };
  }

  addRefSheet("Instructions", "FF193247", [
    { header: "Section / Column", key: "col", width: 34 },
    { header: "Where Data Goes & Rules", key: "rule", width: 82 }
  ], [
    { col: "Lead ID *", rule: "Required existing Lead Code (e.g. LD-202701-0001). Matches row in public.leads." },
    { col: "Activity Date + Time of Day Slot", rule: "Separate Date (YYYY-MM-DD) & Day Slot (Morning, Afternoon, Evening, etc.) -> saved to public.ldm_lead_activities. New custom Time Slots are auto-added to dropdowns!" },
    { col: "Method + Outcome", rule: "Call / Email / Visit -> logs activity & auto-routes lead stage (Connected/Person Met/Response Received -> Responded; Invalid/Bounced -> Data Correction or Awaiting; others -> Awaiting Response). New custom Outcomes are auto-added!" },
    { col: "Designation + Verification Status", rule: "Updates public.leads contact/verification fields. Any new Designation or Verification Status typed in Excel is automatically saved to company dropdowns!" },
    { col: "Assigned Employee (EMP-01)", rule: "Matches by Employee Name or Code from Employees_EMP01 tab -> updates Lead Owner & Activity Owner." },
    { col: "Closure Outcome + Reason", rule: "Qualified -> Qualified tab | Disqualified (Reason required) -> Disqualified tab | Deferred (Follow-up Date required) -> Deferred/Nurture tab. New custom Reasons are auto-added!" },
    { col: "Audit History", rule: "Every row writes an immutable audit log entry in public.ldm_lead_history." }
  ]);
  return wb.xlsx.writeBuffer();
}

async function buildActivityExportWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("Lead_Activities");
  ws.columns = [
    { header: "Activity ID", key: "activity_code", width: 14 },
    { header: "Lead ID", key: "lead_code", width: 16 },
    { header: "Activity Date", key: "communication_date", width: 14 },
    { header: "Time of Day Slot", key: "time_of_day_slot", width: 26 },
    { header: "Method", key: "method", width: 10 },
    { header: "Outcome", key: "outcome", width: 24 },
    { header: "Contact Person", key: "contact_person", width: 20 },
    { header: "Contact Detail Used", key: "contact_detail_used", width: 22 },
    { header: "Assigned Employee", key: "assigned_employee_name", width: 22 },
    { header: "Next Action", key: "next_action", width: 24 },
    { header: "Follow-up Date", key: "follow_up_date", width: 14 },
    { header: "Follow-up Time Slot", key: "follow_up_time_slot", width: 26 },
    { header: "From Stage", key: "routed_from_stage", width: 18 },
    { header: "To Stage", key: "routed_to_stage", width: 18 },
    { header: "Discussion Remarks", key: "discussion_remarks", width: 34 },
    { header: "Recorded By", key: "recorded_by", width: 16 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2B4C" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const a of rows || []) {
    ws.addRow({
      activity_code: safeExcelCell(a.activity_code),
      lead_code: safeExcelCell(a.lead_code),
      communication_date: safeExcelCell(a.communication_date ? String(a.communication_date).slice(0, 10) : (a.communication_at ? String(a.communication_at).slice(0, 10) : "")),
      time_of_day_slot: safeExcelCell(a.time_of_day_slot || ""),
      method: safeExcelCell(a.method),
      outcome: safeExcelCell(a.outcome),
      contact_person: safeExcelCell(a.contact_person),
      contact_detail_used: safeExcelCell(a.contact_detail_used),
      assigned_employee_name: safeExcelCell(a.assigned_employee_name),
      next_action: safeExcelCell(a.next_action),
      follow_up_date: safeExcelCell(a.follow_up_date ? String(a.follow_up_date).slice(0, 10) : (a.follow_up_at ? String(a.follow_up_at).slice(0, 10) : "")),
      follow_up_time_slot: safeExcelCell(a.follow_up_time_slot || ""),
      routed_from_stage: safeExcelCell(a.routed_from_stage),
      routed_to_stage: safeExcelCell(a.routed_to_stage),
      discussion_remarks: safeExcelCell(a.discussion_remarks),
      recorded_by: safeExcelCell(a.recorded_by)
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

  const isMutating = method !== "GET" && method !== "HEAD" && !READONLY_POST_PATHS.has(urlPath);
  if (isMutating) invalidateLdmMetaCache(cid);

  try {
    if (dbActive) await ensureSchema(pool);
    const meName = actorName(user);
    const meId = actorId(user);

    const fetchTabCounts = async (qClient) => {
      if (!dbActive) {
        return computeWorkflowCounts(getMemStore(cid).leads);
      }
      const aggRes = await qClient.query(
        `SELECT
           COUNT(*) FILTER (WHERE COALESCE(workflow_stage,'') <> 'DISCARDED')::bigint AS all_cnt,
           COUNT(*) FILTER (WHERE COALESCE(workflow_stage,'') <> 'DISCARDED' AND record_status = 'Active')::bigint AS active_cnt,
           COUNT(*) FILTER (WHERE COALESCE(workflow_stage,'') <> 'DISCARDED' AND record_status = 'Duplicate')::bigint AS duplicate_cnt,
           COUNT(*) FILTER (WHERE COALESCE(workflow_stage,'') <> 'DISCARDED' AND record_status = 'Rejected')::bigint AS rejected_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'DUPLICATE_REVIEW' OR (COALESCE(workflow_stage,'') = '' AND record_status = 'Duplicate'))::bigint AS duplicate_review_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'DATA_CORRECTION' OR (COALESCE(workflow_stage,'') = '' AND record_status = 'Rejected'))::bigint AS data_correction_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'NEW_UNCONTACTED')::bigint AS new_uncontacted_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'AWAITING_RESPONSE')::bigint AS awaiting_response_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'RESPONDED')::bigint AS responded_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFICATION')::bigint AS qualification_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFIED')::bigint AS qualified_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'DISQUALIFIED')::bigint AS disqualified_cnt,
           COUNT(*) FILTER (WHERE workflow_stage = 'DEFERRED')::bigint AS deferred_cnt,
           COUNT(*) FILTER (WHERE follow_up_at IS NOT NULL AND follow_up_at < NOW() AND COALESCE(workflow_stage,'') NOT IN ('QUALIFIED','DISQUALIFIED','DISCARDED'))::bigint AS overdue_cnt
         FROM public.leads
         WHERE company_id = $1`,
        [cid]
      );
      const r = aggRes.rows[0] || {};
      return {
        all: Number(r.all_cnt || 0),
        duplicate_review: Number(r.duplicate_review_cnt || 0),
        data_correction: Number(r.data_correction_cnt || 0),
        new_uncontacted: Number(r.new_uncontacted_cnt || 0),
        awaiting_response: Number(r.awaiting_response_cnt || 0),
        responded: Number(r.responded_cnt || 0),
        qualification: Number(r.qualification_cnt || 0),
        qualified: Number(r.qualified_cnt || 0),
        disqualified: Number(r.disqualified_cnt || 0),
        deferred: Number(r.deferred_cnt || 0),
        overdue: Number(r.overdue_cnt || 0),
        active: Number(r.active_cnt || 0),
        duplicate: Number(r.duplicate_cnt || 0),
        rejected: Number(r.rejected_cnt || 0)
      };
    };

    // 1. Meta (LSM-01 Sources + ETP-01 Enquiry Types + Employees + Tab Workflow Counts, 30s cached)
    if (method === "GET" && urlPath === "/api/ldm-leads/meta") {
      const forceRefresh = parsedUrl.searchParams.get("refresh") === "1";
      const cached = forceRefresh ? null : getCachedMeta(cid);
      if (cached) {
        return sendJson(res, 200, cached);
      }
      const [{ sources, enquiryTypes }, employees, counts, workflowMeta] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchEmployees(pool, cid, dbActive),
        fetchTabCounts(pool),
        fetchMergedWorkflowOptions(pool, cid, dbActive)
      ]);
      const payload = {
        success: true,
        sources,
        enquiryTypes,
        employees,
        counts,
        workflowMeta
      };
      setCachedMeta(cid, payload);
      return sendJson(res, 200, payload);
    }

    // 1b. Quick-Add Custom Dropdown Option (time_slot | designation | verification_status | disqualify_reason | outcome_call | outcome_email | outcome_visit)
    if (method === "POST" && urlPath === "/api/ldm-leads/options") {
      const b = await readBody(req, 32 * 1024);
      const category = cleanStr(b.category, 48).toLowerCase();
      const value = cleanStr(b.value, 160);
      if (!CUSTOM_OPTION_CATEGORIES.has(category)) return deny(res, 400, "Invalid option category.");
      if (!value) return deny(res, 400, "Option value is required.");
      await ensureCustomOption(pool, cid, dbActive, category, value, meName);
      const workflowMeta = await fetchMergedWorkflowOptions(pool, cid, dbActive);
      return sendJson(res, 201, { success: true, category, value, workflowMeta });
    }

    // 1c. Quick-Add Employee directly into EMP-01 (public.employees or preview memStore)
    if (method === "POST" && urlPath === "/api/ldm-leads/employees") {
      const b = await readBody(req, 32 * 1024);
      const fullName = cleanStr(b.full_name || b.name, 160);
      const designation = cleanStr(b.designation, 120);
      if (!fullName) return deny(res, 400, "Employee name is required.");
      if (designation) await ensureCustomOption(pool, cid, dbActive, "designation", designation, meName);
      if (!dbActive) {
        const st = getMemStore(cid);
        const dup = st.employees.find((e) => String(e.full_name || "").toLowerCase() === fullName.toLowerCase());
        if (dup) return sendJson(res, 200, { success: true, employee: dup, employees: st.employees, existing: true });
        const id = ++st.seq.emp;
        const emp = { employee_id: id, employee_code: `EMP-${String(id).padStart(3, "0")}`, full_name: fullName, designation };
        st.employees.push(emp);
        return sendJson(res, 201, { success: true, employee: emp, employees: st.employees });
      }
      const cols = await getTableColumns(pool, "employees");
      if (!cols) return deny(res, 400, "EMP-01 employees table is not initialized yet.");
      const nameCol = cols.has("full_name") ? "full_name" : (cols.has("employee_name") ? "employee_name" : (cols.has("name") ? "name" : null));
      const idCol = cols.has("employee_id") ? "employee_id" : (cols.has("id") ? "id" : null);
      if (!nameCol || !idCol) return deny(res, 400, "Unsupported employees table structure.");
      const ex = await pool.query(
        `SELECT ${idCol} AS employee_id, ${cols.has("employee_code") ? "employee_code" : "''::text AS employee_code"}, ${nameCol} AS full_name, ${cols.has("designation") ? "designation" : "''::text AS designation"}
         FROM public.employees
         WHERE ${cols.has("company_id") ? "company_id=$1 AND " : ""}LOWER(TRIM(${nameCol}))=LOWER(TRIM($${cols.has("company_id") ? 2 : 1}))
         LIMIT 1`,
        cols.has("company_id") ? [cid, fullName] : [fullName]
      );
      if (ex.rowCount) {
        const employees = await fetchEmployees(pool, cid, true);
        return sendJson(res, 200, { success: true, employee: ex.rows[0], employees, existing: true });
      }
      const seqRes = cols.has("employee_code")
        ? await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(employee_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.employees${cols.has("company_id") ? " WHERE company_id=$1" : ""}`, cols.has("company_id") ? [cid] : [])
        : { rows: [{ n: 1 }] };
      const empCode = `EMP-${String(Number(seqRes.rows[0]?.n || 1)).padStart(3, "0")}`;
      const insCols = [];
      const insVals = [];
      const addCol = (col, val) => { if (cols.has(col)) { insCols.push(col); insVals.push(val); } };
      addCol("company_id", cid);
      addCol("employee_code", empCode);
      addCol(nameCol, fullName);
      addCol("designation", designation);
      addCol("status", "ACTIVE");
      addCol("created_by", meName);
      const ph = insVals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(
        `INSERT INTO public.employees (${insCols.join(",")}) VALUES (${ph})
         RETURNING ${idCol} AS employee_id, ${cols.has("employee_code") ? "employee_code" : "''::text AS employee_code"}, ${nameCol} AS full_name, ${cols.has("designation") ? "designation" : "''::text AS designation"}`,
        insVals
      );
      invalidateLdmMetaCache(cid);
      const employees = await fetchEmployees(pool, cid, true);
      return sendJson(res, 201, { success: true, employee: ins.rows[0], employees });
    }

    // 1d. Activity / Follow-up / Verification / Qualification Excel Template (8 sheets!)
    if (method === "GET" && urlPath === "/api/ldm-leads/activity/excel/template.xlsx") {
      const [employees, wfMeta] = await Promise.all([
        fetchEmployees(pool, cid, dbActive),
        fetchMergedWorkflowOptions(pool, cid, dbActive)
      ]);
      const buf = Buffer.from(await buildActivityTemplateWorkbook(employees, wfMeta));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="Lead_Activity_Import_Template.xlsx"',
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 1e. Export All Logged Activities (.xlsx)
    if (method === "GET" && urlPath === "/api/ldm-leads/activity/excel/export.xlsx") {
      const rows = !dbActive
        ? getMemStore(cid).activities
        : (await pool.query(
            `SELECT * FROM public.ldm_lead_activities WHERE company_id=$1 ORDER BY communication_at DESC, activity_id DESC LIMIT 10000`,
            [cid]
          ).catch(() => ({ rows: [] }))).rows || [];
      const buf = Buffer.from(await buildActivityExportWorkbook(rows));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Activities.xlsx"',
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 1e-b. Activity Excel Row-wise Validation Report (.xlsx)
    if (method === "POST" && urlPath === "/api/ldm-leads/activity/excel/validation-report.xlsx") {
      const b = await readBody(req, 8 * 1024 * 1024);
      const reportRows = Array.isArray(b.rows) ? b.rows : [];
      const wb = new ExcelJS.Workbook();
      wb.creator = "RAJA ERP";
      const ws = wb.addWorksheet("Activity_Validation_Report");
      ws.columns = [
        { header: "Excel Row", key: "row_no", width: 11 },
        { header: "Lead ID", key: "lead_code", width: 16 },
        { header: "Company Name", key: "company", width: 28 },
        { header: "Status", key: "status", width: 12 },
        { header: "From Stage", key: "from_stage", width: 20 },
        { header: "To Stage", key: "to_stage", width: 20 },
        { header: "Planned Action", key: "action", width: 32 },
        { header: "New Dropdown Options", key: "new_options_text", width: 30 },
        { header: "Validation Detail", key: "message", width: 42 }
      ];
      ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2B4C" } };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      reportRows.forEach((r) => {
        const st = String(r.status || "READY").toUpperCase();
        const row = ws.addRow({
          row_no: r.row_no || "",
          lead_code: safeExcelCell(r.lead_code || ""),
          company: safeExcelCell(r.company || ""),
          status: st,
          from_stage: safeExcelCell(r.from_stage || ""),
          to_stage: safeExcelCell(r.to_stage || ""),
          action: safeExcelCell(r.action || ""),
          new_options_text: safeExcelCell(Array.isArray(r.new_options) ? r.new_options.join("; ") : (r.new_options_text || "")),
          message: safeExcelCell(r.message || "")
        });
        const fillArgb = st === "ERROR" ? "FFFEE2E2" : (st === "WARNING" ? "FFFEF3C7" : "FFDCFCE7");
        const fontArgb = st === "ERROR" ? "FF991B1B" : (st === "WARNING" ? "FF92400E" : "FF166534");
        row.getCell(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
        row.getCell(4).font = { bold: true, color: { argb: fontArgb } };
      });
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="Activity_Validation_Report.xlsx"',
        "Content-Length": buf.length
      });
      res.end(buf);
      return true;
    }

    // 1f. Activity / Follow-up / Verification / Qualification Excel Preview & Commit (auto-adds new custom dropdown options!)
    if (method === "POST" && urlPath === "/api/ldm-leads/activity/excel/upload") {
      const b = await readBody(req, 8 * 1024 * 1024);
      const fileBase64 = String(b.fileBase64 || "").trim();
      const mode = String(b.mode || "preview").toLowerCase();
      if (!fileBase64) return deny(res, 400, "Excel file data is required.");
      const buf = Buffer.from(fileBase64.includes(",") ? fileBase64.split(",").pop() : fileBase64, "base64");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.getWorksheet("Activity_Qualification_Import") || wb.worksheets[0];
      if (!ws) return deny(res, 400, "No worksheet found in uploaded Activity Excel.");

      const mapActHdr = (h) => {
        const k = cleanStr(h, 80).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (/^leadid|^leadcode/.test(k)) return "lead_code";
        if (/activitydate|commdate|communicationdate/.test(k)) return "communication_date";
        if (/timeofdayslot|activityslot|timeslot|commtimeslot/.test(k) && !/follow/.test(k)) return "time_of_day_slot";
        if (/^method/.test(k)) return "method";
        if (/^outcome$/.test(k)) return "outcome";
        if (/contactdetail/.test(k)) return "contact_detail_used";
        if (/personspoken|contactperson/.test(k)) return "contact_person";
        if (/designation/.test(k)) return "contact_person_designation";
        if (/assignedemp|owner/.test(k)) return "assigned_employee";
        if (/nextaction/.test(k)) return "next_action";
        if (/followupdate/.test(k)) return "follow_up_date";
        if (/followuptime|followupslot/.test(k)) return "follow_up_time_slot";
        if (/discussion|activityremark/.test(k)) return "discussion_remarks";
        if (/verificationstatus/.test(k)) return "verification_status";
        if (/natureofbusiness/.test(k)) return "nature_of_business";
        if (/businessrequirement|requirement/.test(k)) return "business_requirement";
        if (/closureoutcome|qualificationoutcome/.test(k)) return "closure_outcome";
        if (/closurereason|disqualif|reason/.test(k)) return "closure_reason";
        if (/closureremark/.test(k)) return "closure_remarks";
        return "";
      };
      const colMap = {};
      ws.getRow(1).eachCell((cell, col) => {
        const key = mapActHdr(readCellText(cell));
        if (key) colMap[col] = key;
      });
      if (!Object.values(colMap).includes("lead_code")) {
        return deny(res, 400, "Unrecognized Activity Excel headers. Download Lead_Activity_Import_Template.xlsx first.");
      }

      const [leadsAll, employees, wfMeta] = await Promise.all([
        fetchLeadsForDedup(pool, cid, dbActive),
        fetchEmployees(pool, cid, dbActive),
        fetchMergedWorkflowOptions(pool, cid, dbActive)
      ]);
      const leadByCode = new Map(leadsAll.map((l) => [String(l.lead_code || "").trim().toUpperCase(), l]));
      const empByName = new Map(employees.map((e) => [String(e.full_name || "").trim().toLowerCase(), e]));
      const empByCode = new Map(employees.filter((e) => e.employee_code).map((e) => [String(e.employee_code).trim().toUpperCase(), e]));

      const previewRows = [];
      const validRows = [];
      const newCustomOptions = [];
      const seenOpt = new Set();
      const noteOpt = (cat, val, rowNewOpts) => {
        const v = cleanStr(val, 160);
        if (!v) return;
        const existingList = cat === "time_slot" ? wfMeta.timeSlots
          : cat === "designation" ? wfMeta.designations
          : cat === "verification_status" ? wfMeta.verificationStatuses
          : cat === "disqualify_reason" ? wfMeta.disqualifyReasons
          : cat === "outcome_call" ? wfMeta.outcomesByMethod.Call
          : cat === "outcome_email" ? wfMeta.outcomesByMethod.Email
          : wfMeta.outcomesByMethod.Visit;
        if (!existingList.some((x) => x.toLowerCase() === v.toLowerCase())) {
          rowNewOpts.push(`${cat}: ${v}`);
          const k = `${cat}||${v.toLowerCase()}`;
          if (!seenOpt.has(k)) {
            seenOpt.add(k);
            newCustomOptions.push({ category: cat, value: v });
          }
        }
      };

      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const r = {};
        const rawDates = {};
        let hasAny = false;
        Object.entries(colMap).forEach(([col, key]) => {
          const cellVal = row.getCell(Number(col)).value;
          if (key === "communication_date" || key === "follow_up_date") {
            const rawTxt = cleanStr(readCellText(row.getCell(Number(col))), 80);
            rawDates[key] = rawTxt;
            r[key] = parseDateIso(cellVal) || "";
            if (rawTxt || r[key]) hasAny = true;
          } else {
            r[key] = cleanStr(readCellText(row.getCell(Number(col))), key.includes("remark") || key.includes("requirement") ? 1500 : 180);
            if (r[key]) hasAny = true;
          }
        });
        if (!hasAny) return;

        const lc = String(r.lead_code || "").toUpperCase();
        const leadRow = leadByCode.get(lc);
        const companyLabel = leadRow ? (leadRow.company_name || leadRow.business_name || "") : "";
        const errs = [];
        const warns = [];
        const rowNewOpts = [];

        if (!leadRow) {
          errs.push(`Lead ID "${lc || "(blank)"}" not found in active leads.`);
        }
        if (rawDates.communication_date && !r.communication_date) {
          errs.push(`Invalid Activity Date "${rawDates.communication_date}" (use YYYY-MM-DD).`);
        }
        if (rawDates.follow_up_date && !r.follow_up_date) {
          errs.push(`Invalid Follow-up Date "${rawDates.follow_up_date}" (use YYYY-MM-DD).`);
        }
        const rawMethod = cleanStr(r.method, 40);
        const methodNorm = rawMethod ? (rawMethod.charAt(0).toUpperCase() + rawMethod.slice(1).toLowerCase()) : "";
        if (rawMethod && !ACTIVITY_METHODS.has(methodNorm)) {
          errs.push(`Invalid Method "${rawMethod}" (use Call, Email, or Visit).`);
        }
        const methodName = ACTIVITY_METHODS.has(methodNorm) ? methodNorm : (r.outcome ? "Call" : "");
        if (!rawMethod && r.outcome) {
          warns.push("Method blank — defaulting to Call.");
        }
        const closureLow = String(r.closure_outcome || "").toLowerCase();
        if (closureLow && !["qualified", "disqualified", "deferred", "nurture", "deferred / nurture"].includes(closureLow)) {
          errs.push(`Invalid Closure Outcome "${r.closure_outcome}" (use Qualified, Disqualified, or Deferred).`);
        }
        if (closureLow === "disqualified" && !r.closure_reason) {
          errs.push("Disqualified requires a Closure Reason.");
        }
        if (/^(deferred|nurture)/.test(closureLow) && !r.follow_up_date) {
          errs.push("Deferred / Nurture requires a valid Follow-up Date.");
        }

        const empRaw = cleanStr(r.assigned_employee, 160);
        const empMatch = empRaw ? (empByCode.get(empRaw.toUpperCase()) || empByName.get(empRaw.toLowerCase()) || null) : null;
        if (empRaw && !empMatch) {
          warns.push(`Employee "${empRaw}" not in EMP-01 (current owner kept unchanged).`);
        }

        if (errs.length) {
          previewRows.push({
            row_no: rowNum,
            lead_code: lc,
            company: companyLabel,
            status: "ERROR",
            from_stage: leadRow ? deriveWorkflowStage(leadRow) : "",
            to_stage: "",
            action: "Blocked",
            new_options: [],
            message: errs.join(" ")
          });
          return;
        }

        if (r.time_of_day_slot) noteOpt("time_slot", r.time_of_day_slot, rowNewOpts);
        if (r.follow_up_time_slot) noteOpt("time_slot", r.follow_up_time_slot, rowNewOpts);
        if (r.contact_person_designation) noteOpt("designation", r.contact_person_designation, rowNewOpts);
        if (r.verification_status) noteOpt("verification_status", r.verification_status, rowNewOpts);
        if (r.closure_reason) noteOpt("disqualify_reason", r.closure_reason, rowNewOpts);
        if (methodName && r.outcome) noteOpt(outcomeCategoryForMethod(methodName), r.outcome, rowNewOpts);
        if (rowNewOpts.length) warns.push(`Will auto-add: ${rowNewOpts.join(", ")}`);

        const fromStage = deriveWorkflowStage(leadRow);
        let toStage = fromStage;
        if (methodName && r.outcome) {
          const rt = classifyActivityOutcomeRoute(leadRow, methodName, r.outcome, Boolean(leadRow.mobile_invalid), Boolean(leadRow.email_invalid));
          toStage = rt.nextStage;
        }
        if (closureLow === "qualified") toStage = "QUALIFIED";
        else if (closureLow === "disqualified") toStage = "DISQUALIFIED";
        else if (/^(deferred|nurture)/.test(closureLow)) toStage = "DEFERRED";

        const actionTxt = [
          r.outcome ? `${methodName}: ${r.outcome}` : "",
          r.verification_status ? `Verify: ${r.verification_status}` : "",
          r.closure_outcome ? `Close: ${r.closure_outcome}` : ""
        ].filter(Boolean).join(" | ") || "Update details";

        validRows.push({ row_no: rowNum, leadRow, r, methodName, empMatch });
        previewRows.push({
          row_no: rowNum,
          lead_code: lc,
          company: companyLabel,
          status: warns.length ? "WARNING" : "READY",
          from_stage: fromStage,
          to_stage: toStage,
          action: actionTxt,
          new_options: rowNewOpts,
          message: warns.length ? warns.join(" | ") : "Valid — ready to apply"
        });
      });

      const summary = {
        total: previewRows.length,
        readyCount: previewRows.filter((p) => p.status === "READY").length,
        warningCount: previewRows.filter((p) => p.status === "WARNING").length,
        validTotal: validRows.length,
        errorCount: previewRows.filter((p) => p.status === "ERROR").length,
        newOptionsCount: newCustomOptions.length
      };

      if (mode === "preview") {
        return sendJson(res, 200, {
          success: true,
          mode: "preview",
          summary,
          newCustomOptions,
          rows: previewRows,
          validationReport: previewRows
        });
      }

      // Commit mode — auto-register new custom options first, then apply all valid rows cleanly!
      for (const opt of newCustomOptions) {
        await ensureCustomOption(pool, cid, dbActive, opt.category, opt.value, meName);
      }
      let activitiesLogged = 0, leadsUpdated = 0;
      const nowIso = new Date().toISOString();
      for (const item of validRows) {
        const { leadRow, r, methodName, empMatch } = item;
        const leadId = Number(leadRow.lead_id);
        const prevStage = deriveWorkflowStage(leadRow);
        let nextStage = prevStage;
        let nextMobStatus = String(leadRow.mobile_verified_status || "");
        let nextEmailStatus = String(leadRow.email_verified_status || "");
        let mobInv = Boolean(leadRow.mobile_invalid);
        let emInv = Boolean(leadRow.email_invalid);
        const commDate = r.communication_date || nowIso.slice(0, 10);
        const commIso = parseDateTimeIso(commDate) || nowIso;
        const fuDate = r.follow_up_date || null;
        const fuIso = fuDate ? (parseDateTimeIso(fuDate) || null) : null;
        const empId = empMatch ? Number(empMatch.employee_id) : (Number(leadRow.assigned_employee_id) || null);
        const empName = empMatch ? empMatch.full_name : (leadRow.assigned_employee_name || "");

        if (methodName && r.outcome) {
          const rt = classifyActivityOutcomeRoute(leadRow, methodName, r.outcome, mobInv, emInv);
          nextStage = rt.nextStage;
          nextMobStatus = rt.nextMobStatus;
          nextEmailStatus = rt.nextEmailStatus;
          mobInv = rt.mobInv;
          emInv = rt.emInv;
        }
        const closureLow = String(r.closure_outcome || "").toLowerCase();
        let closureLabel = leadRow.closure_outcome || "";
        if (closureLow === "qualified") { nextStage = "QUALIFIED"; closureLabel = "Qualified"; }
        else if (closureLow === "disqualified") { nextStage = "DISQUALIFIED"; closureLabel = "Disqualified"; }
        else if (/^(deferred|nurture)/.test(closureLow)) { nextStage = "DEFERRED"; closureLabel = "Deferred / Nurture"; }

        if (!dbActive) {
          const st = getMemStore(cid);
          if (methodName && r.outcome) {
            const aid = ++st.seq.act;
            st.activities.unshift({
              activity_id: aid, activity_code: `ACT-${String(aid).padStart(5, "0")}`,
              company_id: cid, lead_id: leadId, lead_code: leadRow.lead_code || "",
              communication_at: commIso, communication_date: commDate, time_of_day_slot: r.time_of_day_slot || "",
              method: methodName, contact_person: r.contact_person || leadRow.contact_person_name || "",
              contact_detail_used: r.contact_detail_used || "", outcome: r.outcome,
              discussion_remarks: r.discussion_remarks || "", next_action: r.next_action || "",
              follow_up_at: fuIso, follow_up_date: fuDate, follow_up_time_slot: r.follow_up_time_slot || "",
              assigned_employee_id: empId, assigned_employee_name: empName,
              routed_from_stage: prevStage, routed_to_stage: nextStage,
              recorded_by: meName, recorded_by_user_id: meId, created_at: nowIso
            });
            activitiesLogged++;
          }
          Object.assign(leadRow, {
            workflow_stage: nextStage,
            record_status: stageToRecordStatus(nextStage),
            mobile_invalid: mobInv, email_invalid: emInv,
            mobile_verified_status: nextMobStatus || leadRow.mobile_verified_status,
            email_verified_status: nextEmailStatus || leadRow.email_verified_status,
            contact_person_designation: r.contact_person_designation || leadRow.contact_person_designation,
            verification_status: r.verification_status || leadRow.verification_status,
            nature_of_business: r.nature_of_business || leadRow.nature_of_business,
            business_requirement: r.business_requirement || leadRow.business_requirement,
            next_action: r.next_action || leadRow.next_action,
            follow_up_at: fuIso || leadRow.follow_up_at,
            follow_up_date: fuDate || leadRow.follow_up_date,
            follow_up_time_slot: r.follow_up_time_slot || leadRow.follow_up_time_slot,
            communication_time_slot: r.time_of_day_slot || leadRow.communication_time_slot,
            assigned_employee_id: empId, assigned_employee_name: empName,
            closure_outcome: closureLabel,
            closure_reason: r.closure_reason || leadRow.closure_reason,
            closure_remarks: r.closure_remarks || leadRow.closure_remarks,
            last_activity_at: (methodName && r.outcome) ? commIso : leadRow.last_activity_at,
            last_activity_outcome: (methodName && r.outcome) ? `${methodName}: ${r.outcome}` : leadRow.last_activity_outcome,
            updated_at: nowIso
          });
          leadsUpdated++;
        } else {
          if (methodName && r.outcome) {
            const seqAct = await pool.query(`SELECT COALESCE(MAX(activity_id),0)+1 AS n FROM public.ldm_lead_activities`);
            const actCode = `ACT-${String(Number(seqAct.rows[0]?.n || 1)).padStart(5, "0")}`;
            await pool.query(
              `INSERT INTO public.ldm_lead_activities (
                activity_code, company_id, lead_id, lead_code, communication_at, communication_date, time_of_day_slot,
                method, contact_person, contact_detail_used, outcome, discussion_remarks, next_action,
                follow_up_at, follow_up_date, follow_up_time_slot, assigned_employee_id, assigned_employee_name,
                routed_from_stage, routed_to_stage, recorded_by, recorded_by_user_id
              ) VALUES ($1,$2,$3,$4,$5::timestamptz,$6::date,$7,$8,$9,$10,$11,$12,$13,$14::timestamptz,$15::date,$16,$17::bigint,$18,$19,$20,$21,$22)`,
              [actCode, cid, leadId, leadRow.lead_code || "", commIso, commDate, r.time_of_day_slot || "",
               methodName, r.contact_person || leadRow.contact_person_name || "", r.contact_detail_used || "", r.outcome,
               r.discussion_remarks || "", r.next_action || "", fuIso, fuDate, r.follow_up_time_slot || "",
               empId, empName, prevStage, nextStage, meName, meId]
            );
            activitiesLogged++;
          }
          await pool.query(
            `UPDATE public.leads
             SET workflow_stage=$1::text, record_status=$2::text, mobile_invalid=$3::boolean, email_invalid=$4::boolean,
                 mobile_verified_status=COALESCE(NULLIF($5::text,''), mobile_verified_status),
                 email_verified_status=COALESCE(NULLIF($6::text,''), email_verified_status),
                 contact_person_designation=COALESCE(NULLIF($7::text,''), contact_person_designation),
                 verification_status=COALESCE(NULLIF($8::text,''), verification_status),
                 nature_of_business=COALESCE(NULLIF($9::text,''), nature_of_business),
                 business_requirement=COALESCE(NULLIF($10::text,''), business_requirement),
                 next_action=COALESCE(NULLIF($11::text,''), next_action),
                 follow_up_at=COALESCE($12::timestamptz, follow_up_at),
                 follow_up_date=COALESCE($13::date, follow_up_date),
                 follow_up_time_slot=COALESCE(NULLIF($14::text,''), follow_up_time_slot),
                 communication_time_slot=COALESCE(NULLIF($15::text,''), communication_time_slot),
                 assigned_employee_id=COALESCE($16::bigint, assigned_employee_id),
                 assigned_employee_name=COALESCE(NULLIF($17::text,''), assigned_employee_name),
                 closure_outcome=COALESCE(NULLIF($18::text,''), closure_outcome),
                 closure_reason=COALESCE(NULLIF($19::text,''), closure_reason),
                 closure_remarks=COALESCE(NULLIF($20::text,''), closure_remarks),
                 last_activity_at=COALESCE($21::timestamptz, last_activity_at),
                 last_activity_outcome=COALESCE(NULLIF($22::text,''), last_activity_outcome),
                 updated_by=$23::text, updated_at=NOW()
             WHERE company_id=$24::bigint AND lead_id=$25::bigint`,
            [
              nextStage, stageToRecordStatus(nextStage), mobInv, emInv,
              nextMobStatus, nextEmailStatus, r.contact_person_designation || "", r.verification_status || "",
              r.nature_of_business || "", r.business_requirement || "", r.next_action || "",
              fuIso, fuDate, r.follow_up_time_slot || "", r.time_of_day_slot || "",
              empId, empName, closureLabel || "", r.closure_reason || "", r.closure_remarks || "",
              (methodName && r.outcome) ? commIso : null,
              (methodName && r.outcome) ? `${methodName}: ${r.outcome}` : "",
              meName, cid, leadId
            ]
          );
          leadsUpdated++;
        }
        await appendHistory(pool, cid, dbActive, {
          lead_id: leadId, lead_code: leadRow.lead_code || "", event_type: "ACTIVITY_EXCEL_IMPORT",
          from_stage: prevStage, to_stage: nextStage,
          reason: `Excel row #${item.row_no}: ${[r.outcome ? `${methodName}: ${r.outcome}` : "", r.verification_status ? `Verify: ${r.verification_status}` : "", r.closure_outcome ? `Close: ${r.closure_outcome}` : ""].filter(Boolean).join(" | ") || "Updated"}`,
          actor_name: meName, actor_user_id: meId
        });
      }
      invalidateLdmMetaCache(cid);
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 200, {
        success: true,
        mode: "commit",
        activitiesLogged,
        leadsUpdated,
        skippedErrors: summary.errorCount,
        warningCount: summary.warningCount,
        newOptionsAdded: newCustomOptions.length,
        summary,
        counts,
        rows: previewRows,
        validationReport: previewRows
      });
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

    // 4. Download Lead_Import_Template.xlsx (with LIVE VLOOKUP formulas, 30s cached per company!)
    if (method === "GET" && urlPath === "/api/ldm-leads/excel/template.xlsx") {
      let buf = getCachedTemplate(cid);
      if (!buf) {
        const { sources, enquiryTypes } = await fetchMasters(pool, cid, dbActive, meName, meId);
        buf = Buffer.from(await buildLeadTemplateWorkbook(sources, enquiryTypes));
        setCachedTemplate(cid, buf);
      }
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="Lead_Import_Template.xlsx"',
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 5. Export Filtered Register / Workflow Tab to Excel
    if (method === "GET" && urlPath === "/api/ldm-leads/excel/export.xlsx") {
      const all = await fetchAllLeads(pool, cid, dbActive);
      const qParams = Object.fromEntries(parsedUrl.searchParams.entries());
      const tabKey = cleanStr(qParams.tab || qParams.status || "all", 40);
      const rows = applyLeadFiltersAndSort(all.map(normalizeOutRow), qParams);
      const label = tabKey.replace(/[^\w\-]/g, "_") || "Lead_Register";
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

    // 6b. Export Import Validation Report (.xlsx)
    if (method === "POST" && urlPath === "/api/ldm-leads/excel/validation-report.xlsx") {
      const b = await readBody(req, 6 * 1024 * 1024);
      const reportRows = Array.isArray(b.rows) ? b.rows : [];
      const buf = Buffer.from(await buildValidationReportWorkbook(reportRows));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="RAJA_ERP_Import_Validation_Report.xlsx"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 6z. Dedicated Lead Summary endpoint (KPIs + source-wise, employee-wise, date-wise breakdowns)
    if (method === "GET" && urlPath === "/api/ldm-leads/summary") {
      if (dbActive) {
        const counts = await fetchTabCounts(pool);
        const [srcRes, empRes, dateRes] = await Promise.all([
          pool.query(
            `SELECT
               COALESCE(NULLIF(source_code,''), 'UNSET') AS source_code,
               COALESCE(NULLIF(lead_source,''), 'Unspecified') AS source_name,
               COUNT(*)::bigint AS total,
               COUNT(*) FILTER (WHERE workflow_stage = 'NEW_UNCONTACTED')::bigint AS new_cnt,
               COUNT(*) FILTER (WHERE workflow_stage IN ('AWAITING_RESPONSE','DEFERRED'))::bigint AS awaiting_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'RESPONDED')::bigint AS responded_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFICATION')::bigint AS qualification_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFIED')::bigint AS qualified_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DISQUALIFIED')::bigint AS disqualified_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DUPLICATE_REVIEW' OR (COALESCE(workflow_stage,'')='' AND record_status='Duplicate'))::bigint AS duplicate_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DATA_CORRECTION' OR (COALESCE(workflow_stage,'')='' AND record_status='Rejected'))::bigint AS correction_cnt
             FROM public.leads
             WHERE company_id = $1 AND COALESCE(workflow_stage,'') <> 'DISCARDED'
             GROUP BY 1, 2
             ORDER BY total DESC, source_code ASC
             LIMIT 100`,
            [cid]
          ),
          pool.query(
            `SELECT
               COALESCE(assigned_employee_id, 0)::bigint AS employee_id,
               COALESCE(NULLIF(assigned_employee_name,''), 'Unassigned') AS employee_name,
               COUNT(*)::bigint AS total,
               COUNT(*) FILTER (WHERE workflow_stage = 'NEW_UNCONTACTED')::bigint AS new_cnt,
               COUNT(*) FILTER (WHERE workflow_stage IN ('AWAITING_RESPONSE','DEFERRED'))::bigint AS awaiting_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'RESPONDED')::bigint AS responded_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFIED')::bigint AS qualified_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DISQUALIFIED')::bigint AS disqualified_cnt,
               COUNT(*) FILTER (WHERE follow_up_at IS NOT NULL AND follow_up_at < NOW() AND COALESCE(workflow_stage,'') NOT IN ('QUALIFIED','DISQUALIFIED','DISCARDED'))::bigint AS overdue_cnt
             FROM public.leads
             WHERE company_id = $1 AND COALESCE(workflow_stage,'') <> 'DISCARDED'
             GROUP BY 1, 2
             ORDER BY total DESC, employee_name ASC
             LIMIT 100`,
            [cid]
          ),
          pool.query(
            `SELECT
               COALESCE(collection_date, created_at::date)::text AS date_key,
               COUNT(*)::bigint AS total,
               COUNT(*) FILTER (WHERE workflow_stage = 'NEW_UNCONTACTED')::bigint AS new_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DUPLICATE_REVIEW' OR (COALESCE(workflow_stage,'')='' AND record_status='Duplicate'))::bigint AS duplicate_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'DATA_CORRECTION' OR (COALESCE(workflow_stage,'')='' AND record_status='Rejected'))::bigint AS correction_cnt,
               COUNT(*) FILTER (WHERE workflow_stage = 'QUALIFIED')::bigint AS qualified_cnt
             FROM public.leads
             WHERE company_id = $1 AND COALESCE(workflow_stage,'') <> 'DISCARDED'
             GROUP BY 1
             ORDER BY 1 DESC
             LIMIT 31`,
            [cid]
          )
        ]);
        const toNumRow = (row, strKeys) => {
          const out = {};
          for (const [k, v] of Object.entries(row)) out[k] = strKeys.includes(k) ? String(v || "") : Number(v || 0);
          return out;
        };
        return sendJson(res, 200, {
          success: true,
          counts,
          bySource: (srcRes.rows || []).map((r) => toNumRow(r, ["source_code", "source_name"])),
          byEmployee: (empRes.rows || []).map((r) => toNumRow(r, ["employee_name"])),
          byDate: (dateRes.rows || []).map((r) => toNumRow(r, ["date_key"]))
        });
      }

      // In-memory preview aggregation
      const all = await fetchAllLeads(pool, cid, false);
      const counts = computeWorkflowCounts(all);
      const srcMap = new Map();
      const empMap = new Map();
      const dateMap = new Map();
      for (const raw of all) {
        const r = normalizeOutRow(raw);
        if (r.workflow_stage === "DISCARDED") continue;
        const sk = r.source_code || "UNSET";
        if (!srcMap.has(sk)) srcMap.set(sk, { source_code: sk, source_name: r.source_name || "Unspecified", total: 0, new_cnt: 0, awaiting_cnt: 0, responded_cnt: 0, qualification_cnt: 0, qualified_cnt: 0, disqualified_cnt: 0, duplicate_cnt: 0, correction_cnt: 0 });
        const sRow = srcMap.get(sk);
        sRow.total++;
        if (r.workflow_stage === "NEW_UNCONTACTED") sRow.new_cnt++;
        else if (r.workflow_stage === "AWAITING_RESPONSE" || r.workflow_stage === "DEFERRED") sRow.awaiting_cnt++;
        else if (r.workflow_stage === "RESPONDED") sRow.responded_cnt++;
        else if (r.workflow_stage === "QUALIFICATION") sRow.qualification_cnt++;
        else if (r.workflow_stage === "QUALIFIED") sRow.qualified_cnt++;
        else if (r.workflow_stage === "DISQUALIFIED") sRow.disqualified_cnt++;
        else if (r.workflow_stage === "DUPLICATE_REVIEW") sRow.duplicate_cnt++;
        else if (r.workflow_stage === "DATA_CORRECTION") sRow.correction_cnt++;

        const ek = Number(r.assigned_employee_id || 0);
        const eKey = `${ek}:${r.assigned_employee_name || "Unassigned"}`;
        if (!empMap.has(eKey)) empMap.set(eKey, { employee_id: ek, employee_name: r.assigned_employee_name || "Unassigned", total: 0, new_cnt: 0, awaiting_cnt: 0, responded_cnt: 0, qualified_cnt: 0, disqualified_cnt: 0, overdue_cnt: 0 });
        const eRow = empMap.get(eKey);
        eRow.total++;
        if (r.workflow_stage === "NEW_UNCONTACTED") eRow.new_cnt++;
        else if (r.workflow_stage === "AWAITING_RESPONSE" || r.workflow_stage === "DEFERRED") eRow.awaiting_cnt++;
        else if (r.workflow_stage === "RESPONDED") eRow.responded_cnt++;
        else if (r.workflow_stage === "QUALIFIED") eRow.qualified_cnt++;
        else if (r.workflow_stage === "DISQUALIFIED") eRow.disqualified_cnt++;
        if (r.is_overdue) eRow.overdue_cnt++;

        const dk = r.collection_date || String(r.created_at || "").slice(0, 10) || "Unspecified";
        if (!dateMap.has(dk)) dateMap.set(dk, { date_key: dk, total: 0, new_cnt: 0, duplicate_cnt: 0, correction_cnt: 0, qualified_cnt: 0 });
        const dRow = dateMap.get(dk);
        dRow.total++;
        if (r.workflow_stage === "NEW_UNCONTACTED") dRow.new_cnt++;
        else if (r.workflow_stage === "DUPLICATE_REVIEW") dRow.duplicate_cnt++;
        else if (r.workflow_stage === "DATA_CORRECTION") dRow.correction_cnt++;
        else if (r.workflow_stage === "QUALIFIED") dRow.qualified_cnt++;
      }
      return sendJson(res, 200, {
        success: true,
        counts,
        bySource: [...srcMap.values()].sort((a, b) => b.total - a.total || a.source_code.localeCompare(b.source_code)),
        byEmployee: [...empMap.values()].sort((a, b) => b.total - a.total || a.employee_name.localeCompare(b.employee_name)),
        byDate: [...dateMap.values()].sort((a, b) => b.date_key.localeCompare(a.date_key)).slice(0, 31)
      });
    }

    // 7. List Leads (supports all workflow tabs + filters + sort + optional pagination)
    if (method === "GET" && urlPath === "/api/ldm-leads") {
      const all = await fetchAllLeads(pool, cid, dbActive);
      const counts = computeWorkflowCounts(all);
      const qParams = Object.fromEntries(parsedUrl.searchParams.entries());
      const rows = applyLeadFiltersAndSort(all.map(normalizeOutRow), qParams);
      const hasPagination = parsedUrl.searchParams.has("page") || parsedUrl.searchParams.has("pageSize");
      if (hasPagination) {
        const pageSize = Math.min(200, Math.max(10, Number(parsedUrl.searchParams.get("pageSize") || 50)));
        const total = rows.length;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const page = Math.min(totalPages, Math.max(1, Number(parsedUrl.searchParams.get("page") || 1)));
        const start = (page - 1) * pageSize;
        const paged = rows.slice(start, start + pageSize);
        return sendJson(res, 200, {
          success: true,
          leads: paged,
          counts,
          pagination: { page, pageSize, total, totalPages }
        });
      }
      return sendJson(res, 200, { success: true, leads: rows, counts, pagination: { page: 1, pageSize: rows.length || 50, total: rows.length, totalPages: 1 } });
    }

    // 7b. Side-by-Side Duplicate Review Queue
    if (method === "GET" && urlPath === "/api/ldm-leads/duplicates") {
      const all = await fetchAllLeads(pool, cid, dbActive);
      const normalized = all.map(normalizeOutRow);
      const counts = computeWorkflowCounts(all);
      const byId = new Map(normalized.map((r) => [r.lead_id, r]));
      const byCode = new Map(normalized.filter((r) => r.lead_code).map((r) => [r.lead_code, r]));
      const q = cleanStr(parsedUrl.searchParams.get("q"), 120).toLowerCase();

      const dupRows = normalized.filter((r) => {
        if (r.workflow_stage !== "DUPLICATE_REVIEW") return false;
        if (!q) return true;
        const hay = [r.lead_code, r.business_name, r.contact_person, r.mobile_number, r.email_id, r.duplicate_reason, r.matched_lead_code, r.duplicate_flag_type].join(" ").toLowerCase();
        return hay.includes(q);
      });

      const pairs = dupRows.map((incoming) => {
        let existing = (incoming.matched_lead_id && byId.get(incoming.matched_lead_id))
          || (incoming.matched_lead_code && byCode.get(incoming.matched_lead_code))
          || null;
        if (!existing) {
          // Fallback deterministic match lookup for legacy duplicate rows
          const incMob = normMobile(incoming.mobile_number);
          const incEm = normEmail(incoming.email_id);
          const incCore = normCompanyCore(incoming.business_name);
          existing = normalized.find((cand) => {
            if (cand.lead_id === incoming.lead_id) return false;
            if (cand.workflow_stage === "DUPLICATE_REVIEW" || cand.workflow_stage === "DISCARDED") return false;
            if (incMob && incMob.length >= 7 && normMobile(cand.mobile_number) === incMob) return true;
            if (incEm && normEmail(cand.email_id) === incEm) return true;
            if (incCore && incCore.length >= 2 && normCompanyCore(cand.business_name) === incCore) return true;
            return false;
          }) || null;
        }
        const diffFields = existing ? buildSideBySideDiff(existing, incoming) : [];
        const confirmedDuplicate = ["EXACT", "SOURCE_REF", "STRONG_MOBILE_EMAIL", "STRONG_MOBILE", "STRONG_EMAIL"].includes(String(incoming.duplicate_flag_type || "").toUpperCase())
          || /EXACT DUPLICATE|STRONG DUPLICATE|LEVEL 1 BLOCK|DUPLICATE \[Mobile|DUPLICATE \[Email/i.test(String(incoming.duplicate_reason || ""));
        return {
          incoming,
          existing,
          diffFields,
          confirmedDuplicate
        };
      });

      return sendJson(res, 200, { success: true, pairs, counts });
    }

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

    // 7c. Duplicate Resolution Actions (mark_unique | merge_new | discard | bulk_discard)
    if (method === "POST" && urlPath === "/api/ldm-leads/duplicates/resolve") {
      const b = await readBody(req, 256 * 1024);
      const action = String(b.action || "").trim().toLowerCase();
      const nowIso = new Date().toISOString();

      if (action === "bulk_discard") {
        if (!(await canDeleteLeads())) return deny(res, 403, "You do not have permission to discard duplicates.");
        const all = await fetchAllLeads(pool, cid, dbActive);
        const rawIds = Array.isArray(b.ids) ? b.ids.map((x) => Number(x)).filter((n) => Number.isSafeInteger(n) && n > 0) : [];
        const idFilter = new Set(rawIds);
        const targets = all.map(normalizeOutRow).filter((r) => {
          if (r.workflow_stage !== "DUPLICATE_REVIEW") return false;
          if (idFilter.size > 0 && !idFilter.has(r.lead_id)) return false;
          const isConfirmed = ["EXACT", "SOURCE_REF", "STRONG_MOBILE_EMAIL", "STRONG_MOBILE", "STRONG_EMAIL"].includes(String(r.duplicate_flag_type || "").toUpperCase())
            || /EXACT DUPLICATE|STRONG DUPLICATE|LEVEL 1 BLOCK|DUPLICATE \[Mobile|DUPLICATE \[Email/i.test(String(r.duplicate_reason || ""));
          return idFilter.size > 0 ? true : isConfirmed;
        });
        if (!targets.length) {
          return sendJson(res, 200, { success: true, discarded: 0, counts: computeWorkflowCounts(all), message: "No confirmed duplicate records found to discard." });
        }
        const targetIds = targets.map((t) => t.lead_id);
        if (!dbActive) {
          const st = getMemStore(cid);
          const tSet = new Set(targetIds);
          st.leads.forEach((l) => {
            if (tSet.has(Number(l.lead_id))) {
              l.workflow_stage = "DISCARDED";
              l.record_status = "Duplicate";
              l.closure_reason = cleanStr(b.reason || "Confirmed Duplicate Discarded", 160);
              l.updated_at = nowIso;
            }
          });
          for (const t of targets) {
            await appendHistory(pool, cid, false, {
              lead_id: t.lead_id, lead_code: t.lead_code, event_type: "DUPLICATE_DISCARDED",
              from_stage: "DUPLICATE_REVIEW", to_stage: "DISCARDED",
              reason: b.reason || "Bulk discarded confirmed duplicate", actor_name: meName, actor_user_id: meId
            });
          }
          return sendJson(res, 200, { success: true, discarded: targetIds.length, counts: computeWorkflowCounts(st.leads), message: `Discarded ${targetIds.length} confirmed duplicate(s).` });
        }
        for (let i = 0; i < targetIds.length; i += BULK_DELETE_CHUNK_SIZE) {
          const chunk = targetIds.slice(i, i + BULK_DELETE_CHUNK_SIZE);
          await pool.query(
            `UPDATE public.leads
             SET workflow_stage='DISCARDED', record_status='Duplicate', closure_reason=$1, updated_by=$2, updated_at=NOW()
             WHERE company_id=$3 AND lead_id = ANY($4::bigint[])`,
            [cleanStr(b.reason || "Confirmed Duplicate Discarded", 160), meName, cid, chunk]
          );
        }
        for (const t of targets.slice(0, 100)) {
          await appendHistory(pool, cid, true, {
            lead_id: t.lead_id, lead_code: t.lead_code, event_type: "DUPLICATE_DISCARDED",
            from_stage: "DUPLICATE_REVIEW", to_stage: "DISCARDED",
            reason: b.reason || "Bulk discarded confirmed duplicate", actor_name: meName, actor_user_id: meId
          });
        }
        const refreshed = await fetchAllLeads(pool, cid, true);
        return sendJson(res, 200, { success: true, discarded: targetIds.length, counts: computeWorkflowCounts(refreshed), message: `Discarded ${targetIds.length} confirmed duplicate(s).` });
      }

      const incomingId = Number(b.incoming_lead_id || b.lead_id || 0);
      if (!Number.isSafeInteger(incomingId) || incomingId <= 0) {
        return deny(res, 400, "Valid incoming_lead_id is required.");
      }

      if (action === "mark_unique") {
        const all = await fetchAllLeads(pool, cid, dbActive);
        const row = all.find((l) => Number(l.lead_id) === incomingId);
        if (!row) return deny(res, 404, "Duplicate lead not found.");
        const cs = computeContactStatuses(row);
        const nextStage = cs.has_any_usable_contact ? "NEW_UNCONTACTED" : "DATA_CORRECTION";
        const nextRecordStatus = stageToRecordStatus(nextStage);
        const reason = cleanStr(b.reason || "Reviewed & marked unique", 240);
        if (!dbActive) {
          row.workflow_stage = nextStage;
          row.record_status = nextRecordStatus;
          row.duplicate_flag_type = "";
          row.duplicate_reason = "";
          row.matched_lead_code = "";
          row.matched_lead_id = null;
          row.updated_at = nowIso;
        } else {
          await pool.query(
            `UPDATE public.leads
             SET workflow_stage=$1, record_status=$2, duplicate_flag_type='', duplicate_reason='', matched_lead_code='', matched_lead_id=NULL, updated_by=$3, updated_at=NOW()
             WHERE company_id=$4 AND lead_id=$5`,
            [nextStage, nextRecordStatus, meName, cid, incomingId]
          );
        }
        await appendHistory(pool, cid, dbActive, {
          lead_id: incomingId, lead_code: row.lead_code || "", event_type: "MARKED_UNIQUE",
          from_stage: "DUPLICATE_REVIEW", to_stage: nextStage, reason, actor_name: meName, actor_user_id: meId
        });
        const refreshed = await fetchAllLeads(pool, cid, dbActive);
        return sendJson(res, 200, {
          success: true,
          routedTo: nextStage,
          counts: computeWorkflowCounts(refreshed),
          message: `Marked ${row.lead_code} as Unique → routed to ${nextStage === "DATA_CORRECTION" ? "Data Correction Queue" : "New / Uncontacted Leads"}.`
        });
      }

      if (action === "discard") {
        if (!(await canDeleteLeads())) return deny(res, 403, "You do not have permission to discard duplicates.");
        const all = await fetchAllLeads(pool, cid, dbActive);
        const row = all.find((l) => Number(l.lead_id) === incomingId);
        if (!row) return deny(res, 404, "Duplicate lead not found.");
        const reason = cleanStr(b.reason || "Discarded as duplicate", 240);
        if (!dbActive) {
          row.workflow_stage = "DISCARDED";
          row.record_status = "Duplicate";
          row.closure_reason = reason;
          row.updated_at = nowIso;
        } else {
          await pool.query(
            `UPDATE public.leads SET workflow_stage='DISCARDED', record_status='Duplicate', closure_reason=$1, updated_by=$2, updated_at=NOW()
             WHERE company_id=$3 AND lead_id=$4`,
            [reason, meName, cid, incomingId]
          );
        }
        await appendHistory(pool, cid, dbActive, {
          lead_id: incomingId, lead_code: row.lead_code || "", event_type: "DUPLICATE_DISCARDED",
          from_stage: "DUPLICATE_REVIEW", to_stage: "DISCARDED", reason, actor_name: meName, actor_user_id: meId
        });
        const refreshed = await fetchAllLeads(pool, cid, dbActive);
        return sendJson(res, 200, { success: true, counts: computeWorkflowCounts(refreshed), message: `Discarded duplicate ${row.lead_code}.` });
      }

      if (action === "merge_new") {
        const existingId = Number(b.existing_lead_id || 0);
        const mergeFields = Array.isArray(b.fields) ? b.fields : [];
        if (!Number.isSafeInteger(existingId) || existingId <= 0) {
          return deny(res, 400, "Valid existing_lead_id is required to merge.");
        }
        const all = await fetchAllLeads(pool, cid, dbActive);
        const incRow = all.find((l) => Number(l.lead_id) === incomingId);
        const exRow = all.find((l) => Number(l.lead_id) === existingId);
        if (!incRow || !exRow) return deny(res, 404, "Incoming or existing lead not found.");

        const incOut = normalizeOutRow(incRow);
        const exOut = normalizeOutRow(exRow);
        const allowedMap = {
          source_record_ref: "source_record_ref",
          business_name: "company_name",
          contact_person: "contact_person_name",
          mobile_number: "contact_number",
          alternate_mobile: "alternate_mobile",
          email_id: "email_id",
          alternate_email: "alternate_email",
          address: "address",
          remarks: "remarks"
        };
        const chosen = mergeFields.length ? mergeFields : Object.keys(allowedMap);
        const updates = {};
        const changeLog = [];
        const beforeSnap = exRow.original_snapshot || snapshotLead(exOut);
        for (const fKey of chosen) {
          if (!allowedMap[fKey]) continue;
          const dbCol = allowedMap[fKey];
          const newVal = String(incOut[fKey] || "").trim();
          const oldVal = String(exOut[fKey] || "").trim();
          if (!newVal || newVal === oldVal) continue;
          if (!mergeFields.length && oldVal) continue; // Default safe merge only fills blank fields
          if (fKey === "remarks" && oldVal) {
            updates[dbCol] = `${oldVal}\n[Merged from ${incOut.lead_code}]: ${newVal}`.slice(0, 2000);
          } else {
            updates[dbCol] = newVal;
          }
          changeLog.push({ field: fKey, label: fKey, from: oldVal, to: String(updates[dbCol]) });
        }
        if (!dbActive) {
          if (!exRow.original_snapshot) exRow.original_snapshot = beforeSnap;
          Object.assign(exRow, updates, { updated_at: nowIso });
          incRow.workflow_stage = "DISCARDED";
          incRow.record_status = "Duplicate";
          incRow.closure_reason = `Merged into ${exOut.lead_code}`;
          incRow.updated_at = nowIso;
        } else {
          if (Object.keys(updates).length) {
            const setParts = [];
            const vals = [];
            Object.entries(updates).forEach(([col, val]) => {
              vals.push(val);
              setParts.push(`${col} = $${vals.length}`);
            });
            vals.push(JSON.stringify(beforeSnap));
            setParts.push(`original_snapshot = COALESCE(original_snapshot, $${vals.length}::jsonb)`);
            vals.push(meName, cid, existingId);
            await pool.query(
              `UPDATE public.leads SET ${setParts.join(", ")}, updated_by=$${vals.length - 2}, updated_at=NOW()
               WHERE company_id=$${vals.length - 1} AND lead_id=$${vals.length}`,
              vals
            );
          }
          await pool.query(
            `UPDATE public.leads SET workflow_stage='DISCARDED', record_status='Duplicate', closure_reason=$1, updated_by=$2, updated_at=NOW()
             WHERE company_id=$3 AND lead_id=$4`,
            [`Merged into ${exOut.lead_code}`, meName, cid, incomingId]
          );
        }
        await appendHistory(pool, cid, dbActive, {
          lead_id: existingId, lead_code: exOut.lead_code, event_type: "MERGED_FROM_DUPLICATE",
          from_stage: exOut.workflow_stage, to_stage: exOut.workflow_stage,
          reason: `Merged ${changeLog.length} field(s) from ${incOut.lead_code}`,
          changes_json: changeLog, actor_name: meName, actor_user_id: meId
        });
        await appendHistory(pool, cid, dbActive, {
          lead_id: incomingId, lead_code: incOut.lead_code, event_type: "DUPLICATE_MERGED_OUT",
          from_stage: "DUPLICATE_REVIEW", to_stage: "DISCARDED",
          reason: `Merged into ${exOut.lead_code}`, actor_name: meName, actor_user_id: meId
        });
        const refreshed = await fetchAllLeads(pool, cid, dbActive);
        return sendJson(res, 200, {
          success: true,
          mergedFieldCount: changeLog.length,
          counts: computeWorkflowCounts(refreshed),
          message: `Merged ${changeLog.length} field(s) from ${incOut.lead_code} into ${exOut.lead_code}.`
        });
      }

      return deny(res, 400, "Unsupported duplicate resolution action.");
    }

    // 8. Live Duplicate Check for Entry Form
    if (method === "POST" && urlPath === "/api/ldm-leads/check-duplicate") {
      const b = await readBody(req, 256 * 1024);
      const [{ sources }, all] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchLeadsForDedup(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const seenActiveRefs = buildActiveRefMap(all);
      const result = classifyCandidate(b || {}, all, sourceMapByCode, { seenActiveRefs });
      return sendJson(res, 200, { success: true, result });
    }

    // 9. Create Single Lead (same deterministic validation, duplicate detection & auto-routing as Excel upload)
    if (method === "POST" && urlPath === "/api/ldm-leads") {
      const b = await readBody(req, 256 * 1024);
      const [{ sources, enquiryTypes }, all] = await Promise.all([
        fetchMasters(pool, cid, dbActive, meName, meId),
        fetchLeadsForDedup(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const seenActiveRefs = buildActiveRefMap(all);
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

      const origSrcRef = normSourceRefSql(b.source_record_ref, 180);
      const candidate = {
        source_code: srcCode,
        source_record_ref: origSrcRef,
        business_name: cleanStr(b.business_name, 240),
        contact_person: cleanStr(b.contact_person, 180),
        mobile_number: cleanStr(b.mobile_number, 60),
        alternate_mobile: cleanStr(b.alternate_mobile, 60),
        email_id: cleanStr(b.email_id, 180),
        alternate_email: cleanStr(b.alternate_email, 180),
        address: cleanText(b.address, 1500),
        enquiry_type_code: enqObj.code,
        enquiry_type_name: enqObj.name,
        enquiry_type_invalid: enqInvalid,
        collection_date: parseDateIso(b.collection_date),
        remarks: cleanText(b.remarks, 1500)
      };

      const check = classifyCandidate(candidate, all, sourceMapByCode, { seenActiveRefs });
      const forceAllowPossible = Boolean(b.confirm_possible);
      const autoRoute = b.autoRoute !== false;
      const saveToBucket = Boolean(b.save_to_bucket);

      const persistNewLead = async (targetStage, flagType, reason, matchedCode, matchedId, entryMethod = "ldm_v4") => {
        const recordStatus = stageToRecordStatus(targetStage);
        const isDupRef = flagType === "DUPLICATE_SOURCE_REF" || flagType === "SOURCE_REF";
        const refToStore = isDupRef ? null : normSourceRefSql(candidate.source_record_ref, 180);
        const remarksToStore = isDupRef && origSrcRef ? appendRefToRemarks(candidate.remarks, origSrcRef) : candidate.remarks;
        const fp = buildDuplicateFingerprint(candidate);
        const cs = computeContactStatuses({ contact_number: candidate.mobile_number, email_id: candidate.email_id, alternate_mobile: candidate.alternate_mobile, alternate_email: candidate.alternate_email });
        const snap = snapshotLead({ ...candidate, source_name: srcObj?.source_name || "", source_record_ref: origSrcRef || "" });
        if (isDupRef && origSrcRef) snap.duplicate_source_ref = origSrcRef;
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
            source_record_ref: refToStore,
            company_name: candidate.business_name,
            contact_person_name: candidate.contact_person,
            contact_number: candidate.mobile_number,
            alternate_mobile: candidate.alternate_mobile,
            email_id: candidate.email_id,
            alternate_email: candidate.alternate_email,
            address: candidate.address,
            enquiry_type_code: candidate.enquiry_type_code,
            enquiry_type_name: candidate.enquiry_type_name,
            collection_date: candidate.collection_date,
            remarks: remarksToStore,
            duplicate_fingerprint: fp,
            record_status: recordStatus,
            workflow_stage: targetStage,
            duplicate_flag_type: flagType || "",
            duplicate_reason: targetStage === "NEW_UNCONTACTED" ? "" : reason,
            matched_lead_code: targetStage === "NEW_UNCONTACTED" ? "" : (matchedCode || ""),
            matched_lead_id: targetStage === "NEW_UNCONTACTED" ? null : (matchedId || null),
            mobile_invalid: false,
            email_invalid: false,
            mobile_verified_status: cs.mobile_verified_status,
            email_verified_status: cs.email_verified_status,
            verification_status: cs.has_any_usable_contact ? "Format Checked Only" : "Needs Correction",
            original_snapshot: snap,
            created_by: meName,
            created_at: nowIso,
            updated_at: nowIso
          };
          st.leads.unshift(row);
          await appendHistory(pool, cid, false, {
            lead_id: leadId, lead_code: row.lead_code, event_type: "CREATED",
            from_stage: "", to_stage: targetStage,
            reason: targetStage === "NEW_UNCONTACTED" ? "Manual lead created & routed to New / Uncontacted" : reason,
            actor_name: meName, actor_user_id: meId
          });
          return row;
        }
        const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
        const leadCode = formatLeadCode(Number(seqRes.rows[0]?.n || 1));
        const runInsert = (stStage, stStatus, stFlag, stReason, stRef, stRemarks, stSnap) => pool.query(
          `INSERT INTO public.leads (
            company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
            company_name, contact_person_name, contact_number, alternate_mobile, email_id, alternate_email, address,
            enquiry_type_code, enquiry_type_name, collection_date, remarks,
            duplicate_fingerprint, record_status, workflow_stage, duplicate_flag_type, duplicate_reason,
            matched_lead_code, matched_lead_id, mobile_verified_status, email_verified_status,
            verification_status, original_snapshot, entry_method, created_by, created_by_user_id, updated_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28::jsonb,$29,$30,$31,$30)
          RETURNING *`,
          [
            cid, leadCode, srcObj?.source_id || null, srcCode, srcObj?.source_name || "", stRef,
            candidate.business_name, candidate.contact_person, candidate.mobile_number, candidate.alternate_mobile, candidate.email_id, candidate.alternate_email, candidate.address,
            candidate.enquiry_type_code, candidate.enquiry_type_name, candidate.collection_date, stRemarks,
            fp, stStatus, stStage, stFlag || "", stStage === "NEW_UNCONTACTED" ? "" : stReason,
            stStage === "NEW_UNCONTACTED" ? "" : (matchedCode || ""), stStage === "NEW_UNCONTACTED" ? null : (matchedId || null),
            cs.mobile_verified_status, cs.email_verified_status,
            cs.has_any_usable_contact ? "Format Checked Only" : "Needs Correction",
            JSON.stringify(stSnap), entryMethod, meName, meId
          ]
        );
        let ins;
        try {
          ins = await runInsert(targetStage, recordStatus, flagType, reason, refToStore, remarksToStore, snap);
        } catch (insErr) {
          if (isSourceRefUniqueError(insErr)) {
            const fbSnap = { ...snap, duplicate_source_ref: origSrcRef || "" };
            const fbReason = `DUPLICATE SOURCE REF: ${srcCode} / ${origSrcRef || ""} already exists (routed to Duplicate Review)`;
            ins = await runInsert("DUPLICATE_REVIEW", stageToRecordStatus("DUPLICATE_REVIEW"), "DUPLICATE_SOURCE_REF", fbReason, null, appendRefToRemarks(candidate.remarks, origSrcRef), fbSnap);
          } else {
            throw insErr;
          }
        }
        const created = ins.rows[0];
        await appendHistory(pool, cid, true, {
          lead_id: created.lead_id, lead_code: created.lead_code, event_type: "CREATED",
          from_stage: "", to_stage: created.workflow_stage || targetStage,
          reason: (created.workflow_stage || targetStage) === "NEW_UNCONTACTED" ? "Manual lead created & routed to New / Uncontacted" : (created.duplicate_reason || reason),
          actor_name: meName, actor_user_id: meId
        });
        return created;
      };

      // Route duplicate Source Record Reference cleanly to Duplicate Review (never HTTP 409!)
      if ((check.flagType === "DUPLICATE_SOURCE_REF" || check.flagType === "SOURCE_REF") && !saveToBucket) {
        const row = await persistNewLead("DUPLICATE_REVIEW", "DUPLICATE_SOURCE_REF", check.reason, check.matched_lead_code, check.matched_lead_id);
        return sendJson(res, 201, { success: true, autoRouted: true, bucket: "duplicate", routedTo: "DUPLICATE_REVIEW", message: check.reason, lead: normalizeOutRow(row) });
      }

      if (check.bucket === "rejected" && !saveToBucket) {
        if (autoRoute && candidate.source_code && (candidate.business_name || candidate.contact_person || candidate.mobile_number || candidate.email_id)) {
          const row = await persistNewLead("DATA_CORRECTION", check.flagType, check.reason, check.matched_lead_code, check.matched_lead_id);
          return sendJson(res, 201, { success: true, autoRouted: true, bucket: "rejected", routedTo: "DATA_CORRECTION", message: check.reason, lead: normalizeOutRow(row) });
        }
        return sendJson(res, 400, { success: false, bucket: "rejected", level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code });
      }

      if (check.bucket === "duplicate" && !saveToBucket) {
        if (autoRoute) {
          const row = await persistNewLead("DUPLICATE_REVIEW", check.flagType, check.reason, check.matched_lead_code, check.matched_lead_id);
          return sendJson(res, 201, { success: true, autoRouted: true, bucket: "duplicate", routedTo: "DUPLICATE_REVIEW", message: check.reason, lead: normalizeOutRow(row) });
        }
        return sendJson(res, 409, { success: false, bucket: "duplicate", level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code });
      }

      if (check.bucket === "possible" && !forceAllowPossible && !saveToBucket) {
        return sendJson(res, 409, { success: false, bucket: "possible", flagType: check.flagType, level: check.level, message: check.reason, matched_lead_code: check.matched_lead_code, matched_lead_id: check.matched_lead_id, similarity: check.similarity });
      }

      const finalStage = saveToBucket
        ? (check.bucket === "rejected" ? "DATA_CORRECTION" : "DUPLICATE_REVIEW")
        : "NEW_UNCONTACTED";
      const created = await persistNewLead(finalStage, finalStage === "NEW_UNCONTACTED" ? "" : check.flagType, check.reason, check.matched_lead_code, check.matched_lead_id);
      return sendJson(res, 201, { success: true, lead: normalizeOutRow(created), bucket: check.bucket, routedTo: finalStage });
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
        fetchLeadsForDedup(pool, cid, dbActive)
      ]);
      const sourceMapByCode = new Map(sources.map((s) => [String(s.source_code).toUpperCase(), s]));
      const enquiryMapByName = new Map(enquiryTypes.map((e) => [String(e.name).toLowerCase(), e]));
      const enquiryMapByCode = new Map(enquiryTypes.map((e) => [String(e.code).toUpperCase(), e]));

      const seenPool = [...existing];
      const seenActiveRefs = buildActiveRefMap(existing);
      const buckets = { newRows: [], duplicateRows: [], possibleRows: [], rejectedRows: [] };
      const validationReport = [];

      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const mapped = mapExcelRow(ws, row, colMap, sourceMapByCode, enquiryMapByName, enquiryMapByCode);
        if (!mapped) return;
        // Strictly normalize empty/whitespace source_record_ref to null
        const origRef = normSourceRefSql(mapped.source_record_ref, 180);
        mapped.source_record_ref = origRef;

        const resClass = classifyCandidate(mapped, seenPool, sourceMapByCode, {
          isUpdateMode: mode === "update",
          seenActiveRefs
        });
        const isDupRef = resClass.flagType === "DUPLICATE_SOURCE_REF" || resClass.flagType === "SOURCE_REF";
        const enrichedRow = {
          row_no: rowNum,
          ...mapped,
          source_record_ref: isDupRef ? null : origRef,
          original_source_record_ref: origRef,
          bucket: isDupRef ? "duplicate" : resClass.bucket,
          level: resClass.level,
          flagType: isDupRef ? "DUPLICATE_SOURCE_REF" : (resClass.flagType || ""),
          target_stage: isDupRef ? "DUPLICATE_REVIEW" : (resClass.target_stage || "NEW_UNCONTACTED"),
          similarity: resClass.similarity || 0,
          duplicate_reason: resClass.reason,
          matched_lead_code: resClass.matched_lead_code,
          matched_lead_id: resClass.matched_lead_id || null
        };
        validationReport.push({
          row_no: rowNum,
          bucket: enrichedRow.bucket,
          target_stage: enrichedRow.target_stage,
          flag_type: enrichedRow.flagType,
          matched_lead_code: resClass.matched_lead_code || "",
          source_code: mapped.source_code || "",
          business_name: mapped.business_name || "",
          mobile_number: mapped.mobile_number || "",
          email_id: mapped.email_id || "",
          reason: resClass.reason || ""
        });
        const refKey = sourceRefKey(mapped.source_code, origRef);
        if (enrichedRow.bucket === "new") {
          buckets.newRows.push(enrichedRow);
          if (refKey) seenActiveRefs.set(refKey, { lead_id: null, lead_code: `ROW-${rowNum}`, _rowLabel: `Row #${rowNum}` });
          seenPool.push({
            lead_id: null,
            lead_code: `ROW-${rowNum}`,
            _rowLabel: `Row #${rowNum}`,
            source_code: mapped.source_code,
            source_record_ref: origRef,
            company_name: mapped.business_name,
            contact_person_name: mapped.contact_person,
            contact_number: mapped.mobile_number,
            email_id: mapped.email_id,
            address: mapped.address,
            record_status: "Active",
            workflow_stage: "NEW_UNCONTACTED"
          });
        } else if (enrichedRow.bucket === "duplicate") {
          buckets.duplicateRows.push(enrichedRow);
        } else if (enrichedRow.bucket === "possible") {
          buckets.possibleRows.push(enrichedRow);
          if (refKey) seenActiveRefs.set(refKey, { lead_id: null, lead_code: `ROW-${rowNum}`, _rowLabel: `Row #${rowNum}` });
          seenPool.push({
            lead_id: null,
            lead_code: `ROW-${rowNum}`,
            _rowLabel: `Row #${rowNum}`,
            source_code: mapped.source_code,
            source_record_ref: origRef,
            company_name: mapped.business_name,
            contact_person_name: mapped.contact_person,
            contact_number: mapped.mobile_number,
            email_id: mapped.email_id,
            address: mapped.address,
            record_status: "Active",
            workflow_stage: "NEW_UNCONTACTED"
          });
        } else {
          // Ensure rejected rows never keep a colliding active ref either
          if (refKey && seenActiveRefs.has(refKey)) {
            enrichedRow.source_record_ref = null;
          }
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
          rejectedRows: buckets.rejectedRows,
          validationReport
        });
      }

      if (mode === "update") {
        let updated = 0;
        const nowIso = new Date().toISOString();
        for (const r of buckets.newRows) {
          const origRefLow = (r.original_source_record_ref || "").toLowerCase();
          const matchLead = existing.find((ex) =>
            (r.lead_code && ex.lead_code === r.lead_code) ||
            (origRefLow && ex.source_code === r.source_code && String(ex.source_record_ref || "").trim().toLowerCase() === origRefLow)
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
        return sendJson(res, 200, { success: true, mode: "update", updated, summary, validationReport });
      }

      // Build flat commit plan — duplicate source_record_ref routes to DUPLICATE_REVIEW with SQL NULL ref + preserved metadata!
      const commitItems = [];
      const commitSeenRefs = buildActiveRefMap(existing);
      let skippedRepeated = 0;

      const enqueueCommitItem = (r, targetStage, forceDupRef = false) => {
        const srcObj = sourceMapByCode.get(String(r.source_code || "").toUpperCase()) || null;
        const origRef = normSourceRefSql(r.original_source_record_ref ?? r.source_record_ref, 180);
        const refKey = sourceRefKey(r.source_code, origRef);
        let effStage = targetStage;
        let effFlag = effStage === "NEW_UNCONTACTED" ? "" : (r.flagType || "");
        let effReason = effStage === "NEW_UNCONTACTED" ? "" : (r.duplicate_reason || "");
        let refToStore = origRef;
        let isDupRef = forceDupRef || effFlag === "DUPLICATE_SOURCE_REF" || effFlag === "SOURCE_REF";

        // Second-line safety check against active refs inside batch & DB
        if (origRef && refKey && commitSeenRefs.has(refKey)) {
          isDupRef = true;
          effStage = "DUPLICATE_REVIEW";
          effFlag = "DUPLICATE_SOURCE_REF";
          const owner = commitSeenRefs.get(refKey);
          effReason = effReason || `DUPLICATE SOURCE REF: ${r.source_code || ""} / ${origRef} already exists in ${owner?.lead_code || "Existing Lead"} (routed to Duplicate Review)`;
        }
        if (isDupRef) {
          refToStore = null;
        } else if (origRef && refKey) {
          commitSeenRefs.set(refKey, { lead_id: null, lead_code: `ROW-${r.row_no}` });
        }
        const remarksToStore = isDupRef && origRef ? appendRefToRemarks(r.remarks, origRef) : (r.remarks || "");
        const cs = computeContactStatuses({ contact_number: r.mobile_number, email_id: r.email_id });
        const snap = snapshotLead({ ...r, source_name: srcObj?.source_name || r.source_name || "", source_record_ref: origRef || "" });
        if (isDupRef && origRef) snap.duplicate_source_ref = origRef;
        commitItems.push({
          row_no: r.row_no,
          src_id: srcObj?.source_id || null,
          src_code: r.source_code || "",
          src_name: srcObj?.source_name || r.source_name || "",
          orig_ref: origRef,
          ref_to_store: refToStore,
          business_name: r.business_name || "",
          contact_person: r.contact_person || "",
          mobile_number: r.mobile_number || "",
          email_id: r.email_id || "",
          address: r.address || "",
          enquiry_type_code: r.enquiry_type_code || "ENQ-010",
          enquiry_type_name: r.enquiry_type_name || "Requirement Not Identified",
          collection_date: r.collection_date || null,
          remarks: remarksToStore,
          fp: buildDuplicateFingerprint(r),
          record_status: stageToRecordStatus(effStage),
          workflow_stage: effStage,
          flag_type: effFlag,
          dup_reason: effReason,
          matched_lead_code: effStage === "NEW_UNCONTACTED" ? "" : (r.matched_lead_code || ""),
          matched_lead_id: effStage === "NEW_UNCONTACTED" ? null : (r.matched_lead_id || null),
          mob_status: cs.mobile_verified_status,
          em_status: cs.email_verified_status,
          ver_status: cs.has_any_usable_contact ? "Format Checked Only" : "Needs Correction",
          snap
        });
      };

      for (const r of buckets.newRows) enqueueCommitItem(r, "NEW_UNCONTACTED");
      for (const r of buckets.possibleRows) {
        if (includePossible) enqueueCommitItem(r, "NEW_UNCONTACTED");
        else if (saveSkippedToTabs) enqueueCommitItem(r, "DUPLICATE_REVIEW");
      }
      if (saveSkippedToTabs) {
        for (const r of buckets.duplicateRows) {
          // Skip exact repeated imports cleanly; route DUPLICATE_SOURCE_REF & all other duplicates to DUPLICATE_REVIEW!
          if (r.flagType === "EXACT") {
            skippedRepeated++;
            continue;
          }
          enqueueCommitItem(r, "DUPLICATE_REVIEW", r.flagType === "DUPLICATE_SOURCE_REF" || r.flagType === "SOURCE_REF");
        }
        for (const r of buckets.rejectedRows) {
          enqueueCommitItem(r, "DATA_CORRECTION");
        }
      }

      let inserted = 0, savedDuplicates = 0, savedCorrections = 0;
      const tallyStage = (stg) => {
        if (stg === "NEW_UNCONTACTED") inserted++;
        else if (stg === "DUPLICATE_REVIEW") savedDuplicates++;
        else savedCorrections++;
      };
      const nowIso = new Date().toISOString();

      if (!dbActive) {
        const st = getMemStore(cid);
        for (const item of commitItems) {
          const leadId = ++st.seq.lead;
          const leadCode = formatLeadCode(leadId);
          st.leads.unshift({
            lead_id: leadId,
            company_id: cid,
            lead_code: leadCode,
            source_id: item.src_id,
            source_code: item.src_code,
            lead_source: item.src_name,
            source_record_ref: item.ref_to_store,
            company_name: item.business_name,
            contact_person_name: item.contact_person,
            contact_number: item.mobile_number,
            email_id: item.email_id,
            address: item.address,
            enquiry_type_code: item.enquiry_type_code,
            enquiry_type_name: item.enquiry_type_name,
            collection_date: item.collection_date,
            remarks: item.remarks,
            duplicate_fingerprint: item.fp,
            record_status: item.record_status,
            workflow_stage: item.workflow_stage,
            duplicate_flag_type: item.flag_type,
            duplicate_reason: item.dup_reason,
            matched_lead_code: item.matched_lead_code,
            matched_lead_id: item.matched_lead_id,
            mobile_invalid: false,
            email_invalid: false,
            mobile_verified_status: item.mob_status,
            email_verified_status: item.em_status,
            verification_status: item.ver_status,
            original_snapshot: item.snap,
            created_by: meName,
            created_at: nowIso,
            updated_at: nowIso
          });
          st.history.push({
            history_id: ++st.seq.hist,
            company_id: cid,
            lead_id: leadId,
            lead_code: leadCode,
            event_type: "EXCEL_IMPORT",
            from_stage: "",
            to_stage: item.workflow_stage,
            reason: item.workflow_stage === "NEW_UNCONTACTED" ? `Excel row #${item.row_no} imported → New / Uncontacted` : item.dup_reason,
            actor_name: meName,
            actor_user_id: meId,
            created_at: nowIso
          });
          tallyStage(item.workflow_stage);
        }
      } else {
        // Fast batched multi-row INSERT inside a single transaction with SAVEPOINT fallback for 23505 collisions!
        const INSERT_COLS = `company_id, lead_code, source_id, source_code, lead_source, source_record_ref,
          company_name, contact_person_name, contact_number, email_id, address,
          enquiry_type_code, enquiry_type_name, collection_date, remarks,
          duplicate_fingerprint, record_status, workflow_stage, duplicate_flag_type, duplicate_reason,
          matched_lead_code, matched_lead_id, mobile_verified_status, email_verified_status,
          verification_status, original_snapshot, entry_method, created_by, created_by_user_id, updated_by`;
        const rowValues = (item, leadCode) => [
          cid, leadCode, item.src_id, item.src_code, item.src_name, item.ref_to_store,
          item.business_name, item.contact_person, item.mobile_number, item.email_id, item.address,
          item.enquiry_type_code, item.enquiry_type_name, item.collection_date, item.remarks,
          item.fp, item.record_status, item.workflow_stage, item.flag_type, item.dup_reason,
          item.matched_lead_code, item.matched_lead_id, item.mob_status, item.em_status,
          item.ver_status, JSON.stringify(item.snap), "excel_ldm_v4", meName, meId, meName
        ];
        const buildRowPlaceholders = (rowIdx, colCount) => {
          const base = rowIdx * colCount;
          const parts = [];
          for (let c = 1; c <= colCount; c++) {
            parts.push(c === 26 ? `$${base + c}::jsonb` : `$${base + c}`);
          }
          return `(${parts.join(",")})`;
        };

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const seqRes = await client.query(
            `SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0) AS n
             FROM public.leads WHERE company_id=$1`,
            [cid]
          );
          let nextNum = Number(seqRes.rows[0]?.n || 0);
          const historyEntries = [];
          const BATCH_SIZE = 100;
          const COL_COUNT = 30;

          for (let start = 0; start < commitItems.length; start += BATCH_SIZE) {
            const slice = commitItems.slice(start, start + BATCH_SIZE);
            const batchCodes = slice.map(() => formatLeadCode(++nextNum));
            const spBatch = `sp_ldm_b_${start}`;
            await client.query(`SAVEPOINT ${spBatch}`);
            try {
              const params = [];
              const placeholders = [];
              for (let i = 0; i < slice.length; i++) {
                placeholders.push(buildRowPlaceholders(i, COL_COUNT));
                params.push(...rowValues(slice[i], batchCodes[i]));
              }
              const ins = await client.query(
                `INSERT INTO public.leads (${INSERT_COLS}) VALUES ${placeholders.join(",")} RETURNING lead_id, lead_code, workflow_stage`,
                params
              );
              await client.query(`RELEASE SAVEPOINT ${spBatch}`);
              for (let i = 0; i < ins.rows.length; i++) {
                const dbRow = ins.rows[i];
                const it = slice[i];
                tallyStage(dbRow.workflow_stage || it.workflow_stage);
                historyEntries.push({
                  lead_id: dbRow.lead_id,
                  lead_code: dbRow.lead_code,
                  to_stage: dbRow.workflow_stage || it.workflow_stage,
                  reason: (dbRow.workflow_stage || it.workflow_stage) === "NEW_UNCONTACTED"
                    ? `Excel row #${it.row_no} imported → New / Uncontacted`
                    : (it.dup_reason || `Excel row #${it.row_no} routed → ${it.workflow_stage}`)
                });
              }
            } catch (batchErr) {
              await client.query(`ROLLBACK TO SAVEPOINT ${spBatch}`);
              if (String(batchErr?.code || "") !== "23505") {
                throw batchErr;
              }
              // Row-by-row SAVEPOINT fallback so a single 23505 row never aborts the batch!
              for (let i = 0; i < slice.length; i++) {
                const it = slice[i];
                const lc = batchCodes[i];
                const spRow = `sp_ldm_r_${start}_${i}`;
                await client.query(`SAVEPOINT ${spRow}`);
                try {
                  const singleIns = await client.query(
                    `INSERT INTO public.leads (${INSERT_COLS}) VALUES ${buildRowPlaceholders(0, COL_COUNT)} RETURNING lead_id, lead_code, workflow_stage`,
                    rowValues(it, lc)
                  );
                  await client.query(`RELEASE SAVEPOINT ${spRow}`);
                  const dbRow = singleIns.rows[0];
                  tallyStage(dbRow.workflow_stage || it.workflow_stage);
                  historyEntries.push({
                    lead_id: dbRow.lead_id,
                    lead_code: dbRow.lead_code,
                    to_stage: dbRow.workflow_stage || it.workflow_stage,
                    reason: (dbRow.workflow_stage || it.workflow_stage) === "NEW_UNCONTACTED"
                      ? `Excel row #${it.row_no} imported → New / Uncontacted`
                      : (it.dup_reason || `Excel row #${it.row_no} routed → ${it.workflow_stage}`)
                  });
                } catch (rowErr) {
                  await client.query(`ROLLBACK TO SAVEPOINT ${spRow}`);
                  if (String(rowErr?.code || "") !== "23505") {
                    throw rowErr;
                  }
                  const fbItem = {
                    ...it,
                    ref_to_store: null,
                    workflow_stage: "DUPLICATE_REVIEW",
                    record_status: stageToRecordStatus("DUPLICATE_REVIEW"),
                    flag_type: "DUPLICATE_SOURCE_REF",
                    dup_reason: `DUPLICATE SOURCE REF: ${it.src_code || ""} / ${it.orig_ref || ""} already exists (routed to Duplicate Review)`,
                    remarks: appendRefToRemarks(it.remarks, it.orig_ref),
                    snap: { ...it.snap, duplicate_source_ref: it.orig_ref || "" }
                  };
                  const fbIns = await client.query(
                    `INSERT INTO public.leads (${INSERT_COLS}) VALUES ${buildRowPlaceholders(0, COL_COUNT)} RETURNING lead_id, lead_code, workflow_stage`,
                    rowValues(fbItem, lc)
                  );
                  await client.query(`RELEASE SAVEPOINT ${spRow}`);
                  const dbRow = fbIns.rows[0];
                  tallyStage("DUPLICATE_REVIEW");
                  historyEntries.push({
                    lead_id: dbRow.lead_id,
                    lead_code: dbRow.lead_code,
                    to_stage: "DUPLICATE_REVIEW",
                    reason: fbItem.dup_reason
                  });
                }
              }
            }
          }

          // Batched history insert (200 rows/query instead of 500 sequential round-trips)
          const HIST_BATCH = 200;
          for (let hStart = 0; hStart < historyEntries.length; hStart += HIST_BATCH) {
            const hSlice = historyEntries.slice(hStart, hStart + HIST_BATCH);
            const hParams = [];
            const hVals = [];
            for (let j = 0; j < hSlice.length; j++) {
              const b = j * 7;
              hVals.push(`($${b + 1},$${b + 2},$${b + 3},'EXCEL_IMPORT','',$${b + 4},$${b + 5},$${b + 6},$${b + 7})`);
              hParams.push(cid, hSlice[j].lead_id, hSlice[j].lead_code, hSlice[j].to_stage, hSlice[j].reason, meName, meId);
            }
            if (hVals.length) {
              await client.query(
                `INSERT INTO public.ldm_lead_history (company_id, lead_id, lead_code, event_type, from_stage, to_stage, reason, actor_name, actor_user_id)
                 VALUES ${hVals.join(",")}`,
                hParams
              );
            }
          }

          await client.query("COMMIT");
        } catch (txErr) {
          try { await client.query("ROLLBACK"); } catch {}
          throw txErr;
        } finally {
          client.release();
        }
      }

      return sendJson(res, 200, {
        success: true,
        mode: "commit",
        inserted,
        savedDuplicates,
        savedRejected: savedCorrections,
        savedCorrections,
        skippedRepeated,
        summary,
        validationReport
      });
    }

    const canAdminForceDetach = async () => {
      if (session?.isDemo) return true;
      if (user?.is_super_admin === true) return true;
      if (user?.is_company_admin === true) return true;
      const roleStr = String(user?.role || user?.role_code || "").toUpperCase();
      if (/^(SUPER_ADMIN|COMPANY_ADMIN|ADMIN)$/.test(roleStr)) return true;
      if (dbActive && securityEngine && typeof securityEngine.checkPermission === "function" && user?.user_id) {
        try {
          return Boolean(await securityEngine.checkPermission(pool, user.user_id, cid, "CRM_LEAD", "DELETE"));
        } catch (permErr) {
          console.warn("[LDM-RBAC-FORCE-DETACH]", permErr?.code || "", permErr?.message || permErr);
          return false;
        }
      }
      return false;
    };

    const applyDynamicFkCleanupForBatch = async (qClient, fkRefs, batchIds, detachedCounts) => {
      for (const fk of fkRefs) {
        const tblIdent = quotePgIdent(fk.child_table);
        const colIdent = quotePgIdent(fk.fk_column);
        if (!fk.attnotnull) {
          const upd = fk.has_company_id
            ? await qClient.query(
                `UPDATE public.${tblIdent} SET ${colIdent} = NULL WHERE company_id = $1 AND ${colIdent} = ANY($2::bigint[])`,
                [cid, batchIds]
              )
            : await qClient.query(
                `UPDATE public.${tblIdent} SET ${colIdent} = NULL WHERE ${colIdent} = ANY($1::bigint[])`,
                [batchIds]
              );
          if (upd.rowCount > 0) {
            detachedCounts[fk.child_table] = (detachedCounts[fk.child_table] || 0) + upd.rowCount;
          }
        } else {
          const del = fk.has_company_id
            ? await qClient.query(
                `DELETE FROM public.${tblIdent} WHERE company_id = $1 AND ${colIdent} = ANY($2::bigint[])`,
                [cid, batchIds]
              )
            : await qClient.query(
                `DELETE FROM public.${tblIdent} WHERE ${colIdent} = ANY($1::bigint[])`,
                [batchIds]
              );
          if (del.rowCount > 0) {
            detachedCounts[fk.child_table] = (detachedCounts[fk.child_table] || 0) + del.rowCount;
          }
        }
      }
    };

    const findLinkedLeadBlockersDynamic = async (qClient, fkRefs, batchIds) => {
      const blockers = new Set();
      for (const fk of fkRefs) {
        // Internal cascade tables do not block lead deletion
        if (fk.child_table === "ldm_lead_activities" || fk.child_table === "ldm_lead_history") continue;
        const tblIdent = quotePgIdent(fk.child_table);
        const colIdent = quotePgIdent(fk.fk_column);
        const rr = fk.has_company_id
          ? await qClient.query(
              `SELECT DISTINCT ${colIdent} AS lid FROM public.${tblIdent} WHERE company_id = $1 AND ${colIdent} = ANY($2::bigint[])`,
              [cid, batchIds]
            )
          : await qClient.query(
              `SELECT DISTINCT ${colIdent} AS lid FROM public.${tblIdent} WHERE ${colIdent} = ANY($1::bigint[])`,
              [batchIds]
            );
        for (const row of rr.rows || []) {
          const lid = Number(row.lid);
          if (Number.isSafeInteger(lid) && lid > 0) blockers.add(lid);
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

    const executeSetBasedDelete = async ({ whereSql, params, forceDetach, onProgress }) => {
      let deletedCount = 0;
      let chunks = 0;
      const detachedCounts = {};
      const allBlockedIds = [];
      const seenBlockedSet = new Set();
      let fkRefs = null;

      while (true) {
        const client = await pool.connect();
        let inTx = false;
        try {
          await client.query("BEGIN");
          inTx = true;
          await client.query("SET LOCAL statement_timeout = '30000'");

          if (fkRefs === null) {
            fkRefs = await discoverLeadForeignKeys(client);
          }

          let selWhere = whereSql;
          let selParams = params;
          if (!forceDetach && allBlockedIds.length > 0) {
            selParams = [...params, allBlockedIds];
            selWhere = `${whereSql} AND NOT (lead_id = ANY($${selParams.length}::bigint[]))`;
          }

          const batchRes = await client.query(
            `SELECT lead_id
             FROM public.leads
             WHERE ${selWhere}
             ORDER BY lead_id
             LIMIT ${ADMIN_DELETE_BATCH_SIZE}
             FOR UPDATE SKIP LOCKED`,
            selParams
          );
          const batchIds = (batchRes.rows || [])
            .map((r) => Number(r.lead_id))
            .filter((n) => Number.isSafeInteger(n) && n > 0);

          if (!batchIds.length) {
            await client.query("COMMIT");
            inTx = false;
            break;
          }

          let idsToDelete = batchIds;
          if (forceDetach) {
            await applyDynamicFkCleanupForBatch(client, fkRefs, batchIds, detachedCounts);
          } else {
            const blockedInBatch = await findLinkedLeadBlockersDynamic(client, fkRefs, batchIds);
            idsToDelete = [];
            for (const lid of batchIds) {
              if (blockedInBatch.has(lid)) {
                if (!seenBlockedSet.has(lid)) {
                  seenBlockedSet.add(lid);
                  allBlockedIds.push(lid);
                }
              } else {
                idsToDelete.push(lid);
              }
            }
          }

          if (idsToDelete.length > 0) {
            const del = await client.query(
              `DELETE FROM public.leads WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
              [cid, idsToDelete]
            );
            deletedCount += Number(del.rowCount || 0);
            chunks++;
          }

          await client.query("COMMIT");
          inTx = false;

          if (typeof onProgress === "function") {
            onProgress({ deletedCount, detachedCounts, skippedBlockedCount: allBlockedIds.length, chunks });
          }

          // If non-admin batch had zero deletable rows and fewer than limit, we are done
          if (!idsToDelete.length && batchIds.length < ADMIN_DELETE_BATCH_SIZE) {
            break;
          }
        } catch (txErr) {
          if (inTx) {
            try { await client.query("ROLLBACK"); } catch {}
          }
          throw txErr;
        } finally {
          client.release();
        }
      }

      const counts = await fetchTabCounts(pool);
      const blockedLeadCodes = allBlockedIds.length ? await lookupBlockedLeadCodes(pool, allBlockedIds) : [];
      const skippedBlockedCount = allBlockedIds.length;
      const message = formatBatchDeleteMessage({ deletedCount, skippedBlockedCount, detachedCounts });
      return {
        deleted: deletedCount,
        deletedCount,
        chunks,
        detachedCounts,
        skippedBlockedCount,
        blockedIds: allBlockedIds.slice(0, 200),
        blockedLeadCodes,
        counts,
        message
      };
    };

    const normalizeDeleteRequestBody = (b = {}, defaultScope = "ids") => {
      const confirmDelete = b.confirmDelete === true;
      const forceDetach = b.forceDetach === true;
      let scope = String(b.scope || "").trim().toLowerCase();
      if (!scope) {
        if (b.deleteAllInTab === true || defaultScope === "tab") {
          scope = hasActiveFilterObject(b.filters) ? "filtered" : "tab";
        } else {
          scope = "ids";
        }
      }
      const rawIds = Array.isArray(b.ids) ? b.ids : (Array.isArray(b.lead_ids) ? b.lead_ids : (Array.isArray(b.leadIds) ? b.leadIds : []));
      return {
        confirmDelete,
        forceDetach,
        scope,
        ids: rawIds,
        tab: b.tab || b.record_status || "all",
        filters: b.filters && typeof b.filters === "object" ? b.filters : {}
      };
    };

    const handleSetBasedDeleteEndpoint = async (b, defaultScope = "ids") => {
      if (!(await canDeleteLeads())) {
        return deny(res, 403, "You do not have permission to delete leads (CRM_LEAD DELETE).");
      }
      const reqSpec = normalizeDeleteRequestBody(b, defaultScope);
      if (!reqSpec.confirmDelete) {
        return deny(res, 400, "Explicit confirmation required: confirmDelete: true is missing.");
      }
      if (reqSpec.forceDetach && !(await canAdminForceDetach())) {
        return deny(res, 403, "forceDetach requires Super Admin, Company Admin, or explicit CRM_LEAD DELETE permission.");
      }

      if (!dbActive) {
        const st = getMemStore(cid);
        let matchIds;
        if (reqSpec.scope === "all_company") {
          matchIds = st.leads.map((l) => Number(l.lead_id));
        } else if (reqSpec.scope === "ids") {
          const idSet = new Set(reqSpec.ids.map((x) => Number(x)).filter((n) => Number.isSafeInteger(n) && n > 0));
          if (!idSet.size) return deny(res, 400, "Select at least one valid lead ID to delete.");
          matchIds = st.leads.filter((l) => idSet.has(Number(l.lead_id))).map((l) => Number(l.lead_id));
        } else if (reqSpec.scope === "tab" || reqSpec.scope === "filtered") {
          const tabKey = String(reqSpec.tab || "all").trim().toLowerCase();
          if (!buildSqlTabClause(tabKey)) return deny(res, 400, "Invalid tab status for delete scope.");
          const normalized = st.leads.map(normalizeOutRow);
          const matched = reqSpec.scope === "filtered"
            ? applyLeadFiltersAndSort(normalized, { ...reqSpec.filters, tab: tabKey })
            : normalized.filter((r) => matchesTabFilter(r, tabKey, true));
          matchIds = matched.map((r) => Number(r.lead_id));
        } else {
          return deny(res, 400, "Invalid delete scope. Use 'ids', 'tab', 'filtered', or 'all_company'.");
        }

        const totalMatched = matchIds.length;
        if (totalMatched === 0) {
          const counts = await fetchTabCounts(null);
          return sendJson(res, 200, {
            success: true,
            status: "completed",
            deleted: 0,
            deletedCount: 0,
            totalMatched: 0,
            requested: 0,
            chunks: 0,
            detachedCounts: {},
            skippedBlockedCount: 0,
            blockedIds: [],
            blockedLeadCodes: [],
            counts,
            message: "No matching leads found to delete."
          });
        }

        const delSet = new Set(matchIds);
        const before = st.leads.length;
        st.leads = st.leads.filter((l) => !delSet.has(Number(l.lead_id)));
        const deletedCount = before - st.leads.length;
        if (Array.isArray(st.activities)) st.activities = st.activities.filter((a) => !delSet.has(Number(a.lead_id)));
        if (Array.isArray(st.history)) st.history = st.history.filter((h) => !delSet.has(Number(h.lead_id)));
        const counts = await fetchTabCounts(null);
        return sendJson(res, 200, {
          success: true,
          status: "completed",
          deleted: deletedCount,
          deletedCount,
          totalMatched,
          requested: totalMatched,
          chunks: Math.max(1, Math.ceil(deletedCount / ADMIN_DELETE_BATCH_SIZE)),
          detachedCounts: {},
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: `Deleted ${deletedCount} lead(s).`
        });
      }

      const pred = buildLeadScopePredicate(cid, reqSpec.scope, {
        ids: reqSpec.ids,
        tab: reqSpec.tab,
        filters: reqSpec.filters
      });
      if (pred.error) return deny(res, 400, pred.error);

      const countRes = await pool.query(
        `SELECT COUNT(*)::bigint AS cnt FROM public.leads WHERE ${pred.whereSql}`,
        pred.params
      );
      const totalMatched = Number(countRes.rows[0]?.cnt || 0);
      if (totalMatched === 0) {
        const counts = await fetchTabCounts(pool);
        return sendJson(res, 200, {
          success: true,
          status: "completed",
          deleted: 0,
          deletedCount: 0,
          totalMatched: 0,
          requested: 0,
          chunks: 0,
          detachedCounts: {},
          skippedBlockedCount: 0,
          blockedIds: [],
          blockedLeadCodes: [],
          counts,
          message: "No matching leads found to delete."
        });
      }

      // Large sets (> 10,000 rows): run bounded batch engine inside in-process background job -> HTTP 202
      if (totalMatched > ADMIN_DELETE_SYNC_LIMIT) {
        pruneDeleteJobs();
        const jobId = crypto.randomBytes(12).toString("hex");
        const job = {
          jobId,
          companyId: cid,
          status: "running",
          totalMatched,
          deletedCount: 0,
          detachedCounts: {},
          skippedBlockedCount: 0,
          chunks: 0,
          counts: null,
          message: `Deleting 0 / ${totalMatched} lead(s)...`,
          error: null,
          code: null,
          startedAtMs: Date.now(),
          finishedAtMs: null
        };
        ADMIN_DELETE_JOBS.set(jobId, job);

        setImmediate(async () => {
          try {
            const out = await executeSetBasedDelete({
              whereSql: pred.whereSql,
              params: pred.params,
              forceDetach: reqSpec.forceDetach,
              onProgress: ({ deletedCount, detachedCounts, skippedBlockedCount, chunks }) => {
                job.deletedCount = deletedCount;
                job.detachedCounts = Object.assign({}, detachedCounts);
                job.skippedBlockedCount = skippedBlockedCount;
                job.chunks = chunks;
                job.message = `Deleted ${deletedCount} / ${totalMatched} lead(s)...`;
              }
            });
            job.status = "completed";
            job.deletedCount = out.deletedCount;
            job.detachedCounts = out.detachedCounts;
            job.skippedBlockedCount = out.skippedBlockedCount;
            job.chunks = out.chunks;
            job.counts = out.counts;
            job.message = out.message;
            job.finishedAtMs = Date.now();
          } catch (jobErr) {
            console.error("[LDM-DELETE-JOB]", jobId, jobErr?.code || "", jobErr?.message || jobErr);
            job.status = "failed";
            job.error = jobErr?.message || "Background delete job failed.";
            job.code = jobErr?.code || null;
            job.message = job.error;
            job.finishedAtMs = Date.now();
          }
        });

        return sendJson(res, 202, {
          success: true,
          jobId,
          status: "running",
          totalMatched,
          deletedCount: 0,
          detachedCounts: {},
          message: `Background delete started for ${totalMatched} lead(s).`
        });
      }

      // Small/medium sets (<= 10,000 rows): execute synchronously in bounded 2000-row tx batches -> HTTP 200
      const out = await executeSetBasedDelete({
        whereSql: pred.whereSql,
        params: pred.params,
        forceDetach: reqSpec.forceDetach
      });
      return sendJson(res, 200, {
        success: true,
        status: "completed",
        deleted: out.deletedCount,
        deletedCount: out.deletedCount,
        totalMatched,
        requested: totalMatched,
        chunks: out.chunks,
        detachedCounts: out.detachedCounts,
        skippedBlockedCount: out.skippedBlockedCount,
        blockedIds: out.blockedIds,
        blockedLeadCodes: out.blockedLeadCodes,
        counts: out.counts,
        message: out.message
      });
    };

    // 10a. Poll background delete job progress (Cache-Control: no-store, company-scoped)
    const jobMatch = urlPath.match(/^\/api\/ldm-leads\/delete-jobs\/([a-fA-F0-9_-]{8,64})$/);
    if (method === "GET" && jobMatch) {
      res.setHeader("Cache-Control", "no-store");
      const job = ADMIN_DELETE_JOBS.get(jobMatch[1]);
      if (!job || Number(job.companyId) !== Number(cid)) {
        return sendJson(res, 404, { success: false, error: "Delete job not found.", message: "Delete job not found." });
      }
      return sendJson(res, 200, {
        success: job.status !== "failed",
        jobId: job.jobId,
        status: job.status,
        deletedCount: job.deletedCount,
        totalMatched: job.totalMatched,
        detachedCounts: job.detachedCounts,
        skippedBlockedCount: job.skippedBlockedCount,
        chunks: job.chunks,
        counts: job.counts,
        message: job.message,
        error: job.error,
        code: job.code
      });
    }

    // 10b. Bounded set-based Bulk Delete ({ scope, ids, tab, filters, forceDetach, confirmDelete: true })
    if (method === "POST" && urlPath === "/api/ldm-leads/bulk-delete") {
      const b = await readBody(req, 512 * 1024);
      return await handleSetBasedDeleteEndpoint(b, "ids");
    }

    // 10c. Clear tab using the same bounded set-based delete engine
    if (method === "POST" && urlPath === "/api/ldm-leads/clear-tab") {
      const b = await readBody(req, 64 * 1024);
      return await handleSetBasedDeleteEndpoint(b, "tab");
    }

    // 11. Single Lead Update / Restore / Workflow Actions / Delete
    const idMatch = urlPath.match(/^\/api\/ldm-leads\/(\d+)(?:\/(status|correct|history|activities|verify|close|reopen))?$/);
    if (!idMatch) return deny(res, 404, "LDM-01 ENDPOINT NOT FOUND");
    const leadId = Number(idMatch[1]);
    const sub = idMatch[2] || "";

    const loadSingleLead = async () => {
      if (!dbActive) {
        return getMemStore(cid).leads.find((l) => Number(l.lead_id) === leadId) || null;
      }
      const r = await pool.query(`SELECT * FROM public.leads WHERE company_id=$1 AND lead_id=$2 LIMIT 1`, [cid, leadId]);
      return r.rows[0] || null;
    };

    const canReopenClosedLead = async () => {
      if (session?.isDemo) return true;
      if (user?.is_super_admin === true || user?.is_company_admin === true) return true;
      const roleStr = String(user?.role || user?.role_code || "").toUpperCase();
      if (/^(SUPER_ADMIN|COMPANY_ADMIN|ADMIN|MANAGER|CRM_MANAGER)$/.test(roleStr)) return true;
      if (dbActive && securityEngine && typeof securityEngine.checkPermission === "function" && user?.user_id) {
        try {
          return Boolean(await securityEngine.checkPermission(pool, user.user_id, cid, "CRM_LEAD", "EDIT"));
        } catch {
          return false;
        }
      }
      return true;
    };

    // 11a. History & Unlimited Contact Activities
    if (method === "GET" && sub === "history") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const lead = normalizeOutRow(leadRow);
      const original = lead.original_snapshot || null;
      const diffFromOriginal = original ? diffSnapshots(original, lead) : [];
      if (!dbActive) {
        const st = getMemStore(cid);
        const activities = st.activities.filter((a) => Number(a.lead_id) === leadId);
        const history = st.history.filter((h) => Number(h.lead_id) === leadId);
        return sendJson(res, 200, { success: true, lead, activities, history, originalSnapshot: original, diffFromOriginal });
      }
      const [actRes, histRes] = await Promise.all([
        pool.query(`SELECT * FROM public.ldm_lead_activities WHERE company_id=$1 AND lead_id=$2 ORDER BY communication_at DESC, activity_id DESC`, [cid, leadId]).catch(() => ({ rows: [] })),
        pool.query(`SELECT * FROM public.ldm_lead_history WHERE company_id=$1 AND lead_id=$2 ORDER BY created_at DESC, history_id DESC`, [cid, leadId]).catch(() => ({ rows: [] }))
      ]);
      return sendJson(res, 200, {
        success: true,
        lead,
        activities: actRes.rows || [],
        history: histRes.rows || [],
        originalSnapshot: original,
        diffFromOriginal
      });
    }

    // 11b. Record Contact Activity (Call / Email / Visit) with Exact Outcome Routing
    if (method === "POST" && sub === "activities") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 128 * 1024);
      const methodName = cleanStr(b.method, 24);
      const outcome = cleanStr(b.outcome, 80);
      if (!ACTIVITY_METHODS.has(methodName)) return deny(res, 400, "Method must be Call, Email, or Visit.");
      if (!outcome) return deny(res, 400, "Outcome is required.");
      // Auto-register any new custom Outcome / Time Slot so dropdown stays searchable & addable!
      const commSlot = cleanStr(b.time_of_day_slot, 80);
      const fuSlot = cleanStr(b.follow_up_time_slot, 80);
      await Promise.all([
        ensureCustomOption(pool, cid, dbActive, outcomeCategoryForMethod(methodName), outcome, meName),
        commSlot ? ensureCustomOption(pool, cid, dbActive, "time_slot", commSlot, meName) : Promise.resolve(false),
        fuSlot ? ensureCustomOption(pool, cid, dbActive, "time_slot", fuSlot, meName) : Promise.resolve(false)
      ]);

      const commDate = parseDateIso(b.communication_date || b.communication_at) || new Date().toISOString().slice(0, 10);
      const commAt = parseDateTimeIso(b.communication_at || commDate) || new Date().toISOString();
      const followUpDate = parseDateIso(b.follow_up_date || b.follow_up_at);
      const followUpAt = followUpDate ? (parseDateTimeIso(b.follow_up_at || followUpDate) || null) : null;
      const contactPerson = cleanStr(b.contact_person || leadRow.contact_person_name, 180);
      const contactDetailUsed = cleanStr(b.contact_detail_used, 180);
      const discussionRemarks = cleanText(b.discussion_remarks, 2000);
      const nextAction = cleanStr(b.next_action, 240);
      const empId = Number(b.assigned_employee_id || leadRow.assigned_employee_id || 0) || null;
      const empName = cleanStr(b.assigned_employee_name || leadRow.assigned_employee_name, 160);

      const prevStage = deriveWorkflowStage(leadRow);
      const routed = classifyActivityOutcomeRoute(leadRow, methodName, outcome, leadRow.mobile_invalid, leadRow.email_invalid);
      const nextStage = routed.nextStage;
      const nextMobStatus = routed.nextMobStatus;
      const nextEmailStatus = routed.nextEmailStatus;
      const nextMobInvalid = routed.mobInv;
      const nextEmailInvalid = routed.emInv;

      const nextRecordStatus = stageToRecordStatus(nextStage);
      const dupReasonIfCorrection = nextStage === "DATA_CORRECTION"
        ? `DATA CORRECTION: ${methodName} — ${outcome} (no usable contact left)`
        : "";
      const nowIso = new Date().toISOString();
      let activityRecord = null;
      let updatedLead = null;

      if (!dbActive) {
        const st = getMemStore(cid);
        const aid = ++st.seq.act;
        activityRecord = {
          activity_id: aid,
          activity_code: `ACT-${String(aid).padStart(5, "0")}`,
          company_id: cid,
          lead_id: leadId,
          lead_code: leadRow.lead_code || "",
          communication_at: commAt,
          communication_date: commDate,
          time_of_day_slot: commSlot,
          method: methodName,
          contact_person: contactPerson,
          contact_detail_used: contactDetailUsed,
          outcome,
          discussion_remarks: discussionRemarks,
          next_action: nextAction,
          follow_up_at: followUpAt,
          follow_up_date: followUpDate,
          follow_up_time_slot: fuSlot,
          assigned_employee_id: empId,
          assigned_employee_name: empName,
          routed_from_stage: prevStage,
          routed_to_stage: nextStage,
          recorded_by: meName,
          recorded_by_user_id: meId,
          created_at: nowIso
        };
        st.activities.unshift(activityRecord);
        Object.assign(leadRow, {
          workflow_stage: nextStage,
          record_status: nextRecordStatus,
          mobile_invalid: nextMobInvalid,
          email_invalid: nextEmailInvalid,
          mobile_verified_status: nextMobStatus || leadRow.mobile_verified_status,
          email_verified_status: nextEmailStatus || leadRow.email_verified_status,
          next_action: nextAction || leadRow.next_action,
          follow_up_at: followUpAt !== null ? followUpAt : leadRow.follow_up_at,
          follow_up_date: followUpDate || leadRow.follow_up_date,
          follow_up_time_slot: fuSlot || leadRow.follow_up_time_slot,
          communication_time_slot: commSlot || leadRow.communication_time_slot,
          assigned_employee_id: empId,
          assigned_employee_name: empName,
          last_activity_at: commAt,
          last_activity_outcome: `${methodName}: ${outcome}`,
          duplicate_reason: dupReasonIfCorrection || (leadRow.duplicate_reason || ""),
          updated_at: nowIso
        });
        updatedLead = leadRow;
      } else {
        const seqAct = await pool.query(`SELECT COALESCE(MAX(activity_id),0)+1 AS n FROM public.ldm_lead_activities`);
        const actCode = `ACT-${String(Number(seqAct.rows[0]?.n || 1)).padStart(5, "0")}`;
        const aIns = await pool.query(
          `INSERT INTO public.ldm_lead_activities (
            activity_code, company_id, lead_id, lead_code, communication_at, communication_date, time_of_day_slot,
            method, contact_person, contact_detail_used, outcome, discussion_remarks, next_action,
            follow_up_at, follow_up_date, follow_up_time_slot, assigned_employee_id, assigned_employee_name,
            routed_from_stage, routed_to_stage, recorded_by, recorded_by_user_id
          ) VALUES ($1,$2,$3,$4,$5::timestamptz,$6::date,$7,$8,$9,$10,$11,$12,$13,$14::timestamptz,$15::date,$16,$17::bigint,$18,$19,$20,$21,$22)
          RETURNING *`,
          [actCode, cid, leadId, leadRow.lead_code || "", commAt, commDate, commSlot, methodName, contactPerson, contactDetailUsed, outcome, discussionRemarks, nextAction, followUpAt, followUpDate, fuSlot, empId, empName, prevStage, nextStage, meName, meId]
        );
        activityRecord = aIns.rows[0];
        // Consistent parameter casts — eliminates PostgreSQL 42P08 "inconsistent types deduced for parameter $1"!
        const lUpd = await pool.query(
          `UPDATE public.leads
           SET workflow_stage=$1::text,
               record_status=$2::text,
               mobile_invalid=$3::boolean,
               email_invalid=$4::boolean,
               mobile_verified_status=COALESCE(NULLIF($5::text,''), mobile_verified_status),
               email_verified_status=COALESCE(NULLIF($6::text,''), email_verified_status),
               next_action=COALESCE(NULLIF($7::text,''), next_action),
               follow_up_at=COALESCE($8::timestamptz, follow_up_at),
               follow_up_date=COALESCE($9::date, follow_up_date),
               follow_up_time_slot=COALESCE(NULLIF($10::text,''), follow_up_time_slot),
               communication_time_slot=COALESCE(NULLIF($11::text,''), communication_time_slot),
               assigned_employee_id=COALESCE($12::bigint, assigned_employee_id),
               assigned_employee_name=COALESCE(NULLIF($13::text,''), assigned_employee_name),
               last_activity_at=$14::timestamptz,
               last_activity_outcome=$15::text,
               duplicate_reason=COALESCE(NULLIF($16::text,''), duplicate_reason),
               updated_by=$17::text,
               updated_at=NOW()
           WHERE company_id=$18::bigint AND lead_id=$19::bigint
           RETURNING *`,
          [
            nextStage, nextRecordStatus, nextMobInvalid, nextEmailInvalid,
            nextMobStatus, nextEmailStatus, nextAction,
            followUpAt, followUpDate, fuSlot, commSlot,
            empId, empName, commAt, `${methodName}: ${outcome}`,
            dupReasonIfCorrection, meName, cid, leadId
          ]
        );
        updatedLead = lUpd.rows[0];
      }

      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId,
        lead_code: leadRow.lead_code || "",
        event_type: "ACTIVITY_RECORDED",
        from_stage: prevStage,
        to_stage: nextStage,
        reason: `${methodName} · ${outcome}${discussionRemarks ? ` — ${discussionRemarks}` : ""}`,
        actor_name: meName,
        actor_user_id: meId
      });
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 201, {
        success: true,
        activity: activityRecord,
        lead: normalizeOutRow(updatedLead),
        routedTo: nextStage,
        counts,
        message: `Activity recorded (${methodName}: ${outcome}) → ${nextStage.replace(/_/g, " ")}.`
      });
    }

    // 11c. Data Correction Queue Fix -> Auto-routes to NEW_UNCONTACTED when usable contact exists
    if (method === "POST" && sub === "correct") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 128 * 1024);
      const { sources } = await fetchMasters(pool, cid, dbActive, meName, meId);
      const srcCode = cleanStr(b.source_code || leadRow.source_code, 40).toUpperCase();
      const srcObj = sources.find((s) => s.source_code.toUpperCase() === srcCode) || null;
      if (!srcObj) return deny(res, 400, "Select a valid Active Source ID from LSM-01 before routing.");

      const newMob = b.mobile_number !== undefined ? cleanStr(b.mobile_number, 60) : String(leadRow.contact_number || "");
      const newAltMob = b.alternate_mobile !== undefined ? cleanStr(b.alternate_mobile, 60) : String(leadRow.alternate_mobile || "");
      const newEm = b.email_id !== undefined ? cleanStr(b.email_id, 180) : String(leadRow.email_id || "");
      const newAltEm = b.alternate_email !== undefined ? cleanStr(b.alternate_email, 180) : String(leadRow.alternate_email || "");

      const mobChanged = normMobile(newMob) !== normMobile(leadRow.contact_number);
      const emChanged = normEmail(newEm) !== normEmail(leadRow.email_id);
      const mobInvalid = mobChanged ? false : Boolean(leadRow.mobile_invalid);
      const emInvalid = emChanged ? false : Boolean(leadRow.email_invalid);
      const mobUsable = hasUsableMobile(newMob, mobInvalid) || hasUsableMobile(newAltMob, false);
      const emUsable = hasUsableEmail(newEm, emInvalid) || hasUsableEmail(newAltEm, false);
      if (!mobUsable && !emUsable) {
        return deny(res, 400, "Provide at least one valid Mobile Number or Email ID before moving out of Data Correction Queue.");
      }

      const cs = computeContactStatuses({
        contact_number: newMob,
        alternate_mobile: newAltMob,
        email_id: newEm,
        alternate_email: newAltEm,
        mobile_invalid: mobInvalid,
        email_invalid: emInvalid,
        mobile_verified_status: mobChanged ? "FORMAT_ONLY" : leadRow.mobile_verified_status,
        email_verified_status: emChanged ? "FORMAT_ONLY" : leadRow.email_verified_status
      });
      const beforeOut = normalizeOutRow(leadRow);
      const beforeSnap = leadRow.original_snapshot || snapshotLead(beforeOut);
      const nextStage = "NEW_UNCONTACTED";
      const fp = buildDuplicateFingerprint({
        source_code: srcObj.source_code,
        business_name: b.business_name !== undefined ? cleanStr(b.business_name, 240) : leadRow.company_name,
        contact_person: b.contact_person !== undefined ? cleanStr(b.contact_person, 180) : leadRow.contact_person_name,
        mobile_number: newMob,
        email_id: newEm,
        address: b.address !== undefined ? cleanText(b.address, 1500) : leadRow.address
      });

      const updFields = {
        source_id: srcObj.source_id,
        source_code: srcObj.source_code,
        lead_source: srcObj.source_name,
        company_name: b.business_name !== undefined ? cleanStr(b.business_name, 240) : leadRow.company_name,
        contact_person_name: b.contact_person !== undefined ? cleanStr(b.contact_person, 180) : leadRow.contact_person_name,
        contact_number: newMob,
        alternate_mobile: newAltMob,
        email_id: newEm,
        alternate_email: newAltEm,
        address: b.address !== undefined ? cleanText(b.address, 1500) : leadRow.address,
        mobile_invalid: mobInvalid,
        email_invalid: emInvalid,
        mobile_verified_status: cs.mobile_verified_status,
        email_verified_status: cs.email_verified_status,
        verification_status: "Format Checked Only",
        workflow_stage: nextStage,
        record_status: "Active",
        duplicate_flag_type: "",
        duplicate_reason: "",
        duplicate_fingerprint: fp
      };

      let savedRow = null;
      if (!dbActive) {
        if (!leadRow.original_snapshot) leadRow.original_snapshot = beforeSnap;
        Object.assign(leadRow, updFields, { updated_at: new Date().toISOString() });
        savedRow = leadRow;
      } else {
        const uRes = await pool.query(
          `UPDATE public.leads
           SET source_id=$1, source_code=$2, lead_source=$3, company_name=$4, contact_person_name=$5,
               contact_number=$6, alternate_mobile=$7, email_id=$8, alternate_email=$9, address=$10,
               mobile_invalid=$11, email_invalid=$12, mobile_verified_status=$13, email_verified_status=$14,
               verification_status='Format Checked Only', workflow_stage='NEW_UNCONTACTED', record_status='Active',
               duplicate_flag_type='', duplicate_reason='', duplicate_fingerprint=$15,
               original_snapshot=COALESCE(original_snapshot, $16::jsonb), updated_by=$17, updated_at=NOW()
           WHERE company_id=$18 AND lead_id=$19 RETURNING *`,
          [updFields.source_id, updFields.source_code, updFields.lead_source, updFields.company_name, updFields.contact_person_name,
            updFields.contact_number, updFields.alternate_mobile, updFields.email_id, updFields.alternate_email, updFields.address,
            mobInvalid, emInvalid, cs.mobile_verified_status, cs.email_verified_status, fp, JSON.stringify(beforeSnap), meName, cid, leadId]
        );
        savedRow = uRes.rows[0];
      }
      const afterOut = normalizeOutRow(savedRow);
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId,
        lead_code: afterOut.lead_code,
        event_type: "DATA_CORRECTED",
        from_stage: beforeOut.workflow_stage,
        to_stage: nextStage,
        reason: cleanStr(b.reason || "Contact details corrected & routed to New / Uncontacted", 240),
        changes_json: diffSnapshots(beforeOut, afterOut),
        actor_name: meName,
        actor_user_id: meId
      });
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 200, { success: true, lead: afterOut, routedTo: nextStage, counts, message: `Corrected ${afterOut.lead_code} → moved to New / Uncontacted Leads.` });
    }

    // 11d. Lead Verification & Qualification (preserves original_snapshot & logs field-level diff)
    if (method === "POST" && sub === "verify") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 256 * 1024);
      const { enquiryTypes } = await fetchMasters(pool, cid, dbActive, meName, meId);
      const enqCodeRaw = cleanStr(b.enquiry_type_code, 40).toUpperCase();
      const enqNameRaw = cleanStr(b.enquiry_type_name, 160);
      const enqMatched = (enqCodeRaw || enqNameRaw)
        ? enquiryTypes.find((e) => (enqCodeRaw && e.code.toUpperCase() === enqCodeRaw) || (enqNameRaw && e.name.toLowerCase() === enqNameRaw.toLowerCase()))
        : null;
      if ((enqCodeRaw || enqNameRaw) && !enqMatched) {
        return deny(res, 400, "Select a valid Active Enquiry Type from ETP-01.");
      }

      const beforeOut = normalizeOutRow(leadRow);
      const origSnap = leadRow.original_snapshot || snapshotLead(beforeOut);
      const prevStage = beforeOut.workflow_stage;
      const moveToQualification = b.move_to_qualification !== false && !["QUALIFIED", "DISQUALIFIED"].includes(prevStage);
      const nextStage = moveToQualification ? "QUALIFICATION" : prevStage;
      const verStatus = cleanStr(b.verification_status, 80) || leadRow.verification_status || "Pending Verification";
      const desigVal = b.contact_person_designation !== undefined ? cleanStr(b.contact_person_designation, 120) : (leadRow.contact_person_designation || "");
      const followUpDate = b.follow_up_date !== undefined ? parseDateIso(b.follow_up_date || b.follow_up_at) : (b.follow_up_at !== undefined ? parseDateIso(b.follow_up_at) : (leadRow.follow_up_date ? String(leadRow.follow_up_date).slice(0, 10) : null));
      const followUpAt = b.follow_up_at !== undefined || b.follow_up_date !== undefined ? (followUpDate ? parseDateTimeIso(b.follow_up_at || followUpDate) : null) : (leadRow.follow_up_at || null);
      const fuSlot = b.follow_up_time_slot !== undefined ? cleanStr(b.follow_up_time_slot, 80) : (leadRow.follow_up_time_slot || "");
      await Promise.all([
        verStatus ? ensureCustomOption(pool, cid, dbActive, "verification_status", verStatus, meName) : Promise.resolve(false),
        desigVal ? ensureCustomOption(pool, cid, dbActive, "designation", desigVal, meName) : Promise.resolve(false),
        fuSlot ? ensureCustomOption(pool, cid, dbActive, "time_slot", fuSlot, meName) : Promise.resolve(false)
      ]);
      const empId = b.assigned_employee_id !== undefined ? (Number(b.assigned_employee_id) || null) : (leadRow.assigned_employee_id || null);
      const empName = b.assigned_employee_name !== undefined ? cleanStr(b.assigned_employee_name, 160) : (leadRow.assigned_employee_name || "");

      const upd = {
        company_name: b.business_name !== undefined ? cleanStr(b.business_name, 240) : leadRow.company_name,
        contact_person_name: b.contact_person !== undefined ? cleanStr(b.contact_person, 180) : leadRow.contact_person_name,
        contact_person_designation: desigVal,
        contact_number: b.mobile_number !== undefined ? cleanStr(b.mobile_number, 60) : leadRow.contact_number,
        alternate_mobile: b.alternate_mobile !== undefined ? cleanStr(b.alternate_mobile, 60) : (leadRow.alternate_mobile || ""),
        email_id: b.email_id !== undefined ? cleanStr(b.email_id, 180) : leadRow.email_id,
        alternate_email: b.alternate_email !== undefined ? cleanStr(b.alternate_email, 180) : (leadRow.alternate_email || ""),
        address: b.address !== undefined ? cleanText(b.address, 1500) : leadRow.address,
        nature_of_business: b.nature_of_business !== undefined ? cleanStr(b.nature_of_business, 240) : (leadRow.nature_of_business || ""),
        enquiry_type_code: enqMatched ? enqMatched.code : leadRow.enquiry_type_code,
        enquiry_type_name: enqMatched ? enqMatched.name : leadRow.enquiry_type_name,
        business_requirement: b.business_requirement !== undefined ? cleanText(b.business_requirement, 2000) : (leadRow.business_requirement || ""),
        verification_status: verStatus,
        next_action: b.next_action !== undefined ? cleanStr(b.next_action, 240) : (leadRow.next_action || ""),
        follow_up_at: followUpAt,
        follow_up_date: followUpDate,
        follow_up_time_slot: fuSlot,
        assigned_employee_id: empId,
        assigned_employee_name: empName,
        remarks: b.remarks !== undefined ? cleanText(b.remarks, 1500) : (leadRow.remarks || ""),
        workflow_stage: nextStage,
        record_status: stageToRecordStatus(nextStage)
      };

      let savedRow = null;
      if (!dbActive) {
        if (!leadRow.original_snapshot) leadRow.original_snapshot = origSnap;
        Object.assign(leadRow, upd, { updated_at: new Date().toISOString() });
        savedRow = leadRow;
      } else {
        const uRes = await pool.query(
          `UPDATE public.leads
           SET company_name=$1, contact_person_name=$2, contact_person_designation=$3, contact_number=$4,
               alternate_mobile=$5, email_id=$6, alternate_email=$7, address=$8, nature_of_business=$9,
               enquiry_type_code=$10, enquiry_type_name=$11, business_requirement=$12,
               verification_status=$13, next_action=$14, follow_up_at=$15::timestamptz,
               follow_up_date=$16::date, follow_up_time_slot=$17::text,
               assigned_employee_id=$18::bigint, assigned_employee_name=$19, remarks=$20,
               workflow_stage=$21::text, record_status=$22::text,
               original_snapshot=COALESCE(original_snapshot, $23::jsonb),
               updated_by=$24::text, updated_at=NOW()
           WHERE company_id=$25::bigint AND lead_id=$26::bigint RETURNING *`,
          [
            upd.company_name, upd.contact_person_name, upd.contact_person_designation, upd.contact_number,
            upd.alternate_mobile, upd.email_id, upd.alternate_email, upd.address, upd.nature_of_business,
            upd.enquiry_type_code, upd.enquiry_type_name, upd.business_requirement,
            upd.verification_status, upd.next_action, upd.follow_up_at,
            upd.follow_up_date, upd.follow_up_time_slot,
            upd.assigned_employee_id, upd.assigned_employee_name, upd.remarks,
            upd.workflow_stage, upd.record_status, JSON.stringify(origSnap),
            meName, cid, leadId
          ]
        );
        savedRow = uRes.rows[0];
      }
      const afterOut = normalizeOutRow(savedRow);
      const changes = diffSnapshots(beforeOut, afterOut);
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId,
        lead_code: afterOut.lead_code,
        event_type: "VERIFIED_UPDATED",
        from_stage: prevStage,
        to_stage: nextStage,
        reason: `Verification updated (${changes.length} field change(s))`,
        changes_json: changes,
        actor_name: meName,
        actor_user_id: meId
      });
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 200, { success: true, lead: afterOut, changes, counts, message: `Saved verification details for ${afterOut.lead_code}.` });
    }

    // 11e. Lead Closure (Qualified | Disqualified | Deferred / Nurture)
    if (method === "POST" && sub === "close") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 64 * 1024);
      const outcomeRaw = cleanStr(b.outcome, 40).toLowerCase();
      const reason = cleanStr(b.reason, 160);
      const remarks = cleanText(b.remarks, 1500);
      const nextAction = cleanStr(b.next_action, 240);
      const followUpDate = parseDateIso(b.follow_up_date || b.follow_up_at);
      const followUpAt = followUpDate ? (parseDateTimeIso(b.follow_up_at || followUpDate) || null) : null;
      const fuSlot = cleanStr(b.follow_up_time_slot, 80);
      const hasEmp = b.assigned_employee_id !== undefined || b.assigned_employee_name !== undefined;
      const empId = hasEmp ? (Number(b.assigned_employee_id) || null) : (Number(leadRow.assigned_employee_id) || null);
      const empName = hasEmp ? cleanStr(b.assigned_employee_name, 160) : (leadRow.assigned_employee_name || "");
      await Promise.all([
        reason ? ensureCustomOption(pool, cid, dbActive, "disqualify_reason", reason, meName) : Promise.resolve(false),
        fuSlot ? ensureCustomOption(pool, cid, dbActive, "time_slot", fuSlot, meName) : Promise.resolve(false)
      ]);

      let nextStage = "";
      let outcomeLabel = "";
      if (outcomeRaw === "qualified") {
        nextStage = "QUALIFIED";
        outcomeLabel = "Qualified";
      } else if (outcomeRaw === "disqualified") {
        if (!reason) return deny(res, 400, "Disqualification reason is mandatory.");
        nextStage = "DISQUALIFIED";
        outcomeLabel = "Disqualified";
      } else if (outcomeRaw === "deferred" || outcomeRaw === "nurture" || outcomeRaw === "deferred / nurture") {
        if (!followUpDate && !followUpAt) return deny(res, 400, "A follow-up date is mandatory for Deferred / Nurture leads.");
        nextStage = "DEFERRED";
        outcomeLabel = "Deferred / Nurture";
      } else {
        return deny(res, 400, "Closure outcome must be Qualified, Disqualified, or Deferred / Nurture.");
      }

      const prevStage = deriveWorkflowStage(leadRow);
      const isDeferred = nextStage === "DEFERRED";
      const nowIso = new Date().toISOString();
      let savedRow = null;
      if (!dbActive) {
        Object.assign(leadRow, {
          workflow_stage: nextStage,
          record_status: "Active",
          closure_outcome: outcomeLabel,
          closure_reason: reason,
          closure_remarks: remarks,
          next_action: nextAction || leadRow.next_action,
          follow_up_at: followUpAt || leadRow.follow_up_at,
          follow_up_date: followUpDate || leadRow.follow_up_date,
          follow_up_time_slot: fuSlot || leadRow.follow_up_time_slot,
          assigned_employee_id: empId,
          assigned_employee_name: empName,
          closed_at: isDeferred ? null : nowIso,
          closed_by: meName,
          updated_at: nowIso
        });
        savedRow = leadRow;
      } else {
        // Explicit casts avoid PostgreSQL 42P08 "inconsistent types deduced for parameter $1"!
        const uRes = await pool.query(
          `UPDATE public.leads
           SET workflow_stage=$1::text, record_status='Active', closure_outcome=$2::text, closure_reason=$3::text, closure_remarks=$4::text,
               next_action=COALESCE(NULLIF($5::text,''), next_action),
               follow_up_at=COALESCE($6::timestamptz, follow_up_at),
               follow_up_date=COALESCE($7::date, follow_up_date),
               follow_up_time_slot=COALESCE(NULLIF($8::text,''), follow_up_time_slot),
               closed_at=CASE WHEN $9::boolean THEN NULL ELSE NOW() END,
               closed_by=$10::text, updated_by=$10::text, updated_at=NOW(),
               assigned_employee_id=CASE WHEN $11::boolean THEN $12::bigint ELSE assigned_employee_id END,
               assigned_employee_name=CASE WHEN $11::boolean THEN $13::text ELSE assigned_employee_name END
           WHERE company_id=$14::bigint AND lead_id=$15::bigint RETURNING *`,
          [nextStage, outcomeLabel, reason, remarks, nextAction, followUpAt, followUpDate, fuSlot, isDeferred, meName, hasEmp, empId, empName, cid, leadId]
        );
        savedRow = uRes.rows[0];
      }
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId,
        lead_code: leadRow.lead_code || "",
        event_type: nextStage === "DEFERRED" ? "DEFERRED" : "LEAD_CLOSED",
        from_stage: prevStage,
        to_stage: nextStage,
        reason: `${outcomeLabel}${reason ? ` — ${reason}` : ""}${remarks ? ` (${remarks})` : ""}`,
        actor_name: meName,
        actor_user_id: meId
      });
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 200, { success: true, lead: normalizeOutRow(savedRow), counts, message: `${leadRow.lead_code} marked as ${outcomeLabel}.` });
    }

    // 11f. Reopen Closed Lead (authorized users only, mandatory reason)
    if (method === "POST" && sub === "reopen") {
      if (!(await canReopenClosedLead())) {
        return deny(res, 403, "You do not have permission to reopen closed leads.");
      }
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 64 * 1024);
      const reason = cleanStr(b.reason, 400);
      if (!reason) return deny(res, 400, "A reason is required to reopen a closed lead.");
      const prevStage = deriveWorkflowStage(leadRow);
      const targetStage = WORKFLOW_STAGES.has(String(b.target_stage || "").toUpperCase())
        ? String(b.target_stage).toUpperCase()
        : "QUALIFICATION";
      let savedRow = null;
      if (!dbActive) {
        Object.assign(leadRow, {
          workflow_stage: targetStage,
          record_status: "Active",
          closure_outcome: "",
          closure_reason: "",
          closure_remarks: "",
          closed_at: null,
          closed_by: "",
          updated_at: new Date().toISOString()
        });
        savedRow = leadRow;
      } else {
        const uRes = await pool.query(
          `UPDATE public.leads
           SET workflow_stage=$1, record_status='Active', closure_outcome='', closure_reason='', closure_remarks='',
               closed_at=NULL, closed_by='', updated_by=$2, updated_at=NOW()
           WHERE company_id=$3 AND lead_id=$4 RETURNING *`,
          [targetStage, meName, cid, leadId]
        );
        savedRow = uRes.rows[0];
      }
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId, lead_code: leadRow.lead_code || "", event_type: "LEAD_REOPENED",
        from_stage: prevStage, to_stage: targetStage, reason, actor_name: meName, actor_user_id: meId
      });
      const counts = await fetchTabCounts(dbActive ? pool : null);
      return sendJson(res, 200, { success: true, lead: normalizeOutRow(savedRow), counts, message: `Reopened ${leadRow.lead_code} → ${targetStage.replace(/_/g, " ")}.` });
    }

    if (method === "PUT" && !sub) {
      const existingRow = await loadSingleLead();
      if (!existingRow) return deny(res, 404, "LEAD NOT FOUND");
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
      const beforeOut = normalizeOutRow(existingRow);
      const origSnap = existingRow.original_snapshot || snapshotLead(beforeOut);
      const fields = {
        source_id: srcObj.source_id,
        source_code: srcObj.source_code,
        lead_source: srcObj.source_name,
        source_record_ref: normSourceRefSql(b.source_record_ref, 180),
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
      let savedRow = null;
      if (!dbActive) {
        if (!existingRow.original_snapshot) existingRow.original_snapshot = origSnap;
        Object.assign(existingRow, fields, { duplicate_fingerprint: fp, updated_at: new Date().toISOString() });
        savedRow = existingRow;
      } else {
        const r = await pool.query(
          `UPDATE public.leads SET source_id=$1, source_code=$2, lead_source=$3, source_record_ref=$4, company_name=$5, contact_person_name=$6, contact_number=$7, email_id=$8, address=$9, enquiry_type_code=$10, enquiry_type_name=$11, collection_date=$12, remarks=$13, duplicate_fingerprint=$14, original_snapshot=COALESCE(original_snapshot, $15::jsonb), updated_by=$16, updated_at=NOW()
           WHERE company_id=$17 AND lead_id=$18 RETURNING *`,
          [fields.source_id, fields.source_code, fields.lead_source, fields.source_record_ref, fields.company_name, fields.contact_person_name, fields.contact_number, fields.email_id, fields.address, fields.enquiry_type_code, fields.enquiry_type_name, fields.collection_date, fields.remarks, fp, JSON.stringify(origSnap), meName, cid, leadId]
        );
        savedRow = r.rows[0];
      }
      const afterOut = normalizeOutRow(savedRow);
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId, lead_code: afterOut.lead_code, event_type: "EDITED",
        from_stage: beforeOut.workflow_stage, to_stage: afterOut.workflow_stage,
        reason: "Lead details updated", changes_json: diffSnapshots(beforeOut, afterOut),
        actor_name: meName, actor_user_id: meId
      });
      return sendJson(res, 200, { success: true, lead: afterOut });
    }

    if (method === "POST" && sub === "status") {
      const leadRow = await loadSingleLead();
      if (!leadRow) return deny(res, 404, "LEAD NOT FOUND");
      const b = await readBody(req, 64 * 1024);
      const nextSt = ["Active", "Duplicate", "Rejected"].includes(b.record_status) ? b.record_status : "";
      if (!nextSt) return deny(res, 400, "Invalid record_status.");
      const reason = cleanText(b.reason, 500);
      const prevStage = deriveWorkflowStage(leadRow);
      const cs = computeContactStatuses(leadRow);
      const nextStage = nextSt === "Duplicate"
        ? "DUPLICATE_REVIEW"
        : (nextSt === "Rejected" ? "DATA_CORRECTION" : (cs.has_any_usable_contact ? "NEW_UNCONTACTED" : "DATA_CORRECTION"));
      const finalRecordStatus = stageToRecordStatus(nextStage);
      let savedRow = null;
      if (!dbActive) {
        leadRow.record_status = finalRecordStatus;
        leadRow.workflow_stage = nextStage;
        if (reason) leadRow.duplicate_reason = reason;
        leadRow.updated_at = new Date().toISOString();
        savedRow = leadRow;
      } else {
        const r = await pool.query(
          `UPDATE public.leads SET record_status=$1::text, workflow_stage=$2::text, duplicate_reason=COALESCE(NULLIF($3::text,''), duplicate_reason), updated_by=$4::text, updated_at=NOW()
           WHERE company_id=$5::bigint AND lead_id=$6::bigint RETURNING *`,
          [finalRecordStatus, nextStage, reason, meName, cid, leadId]
        );
        savedRow = r.rows[0];
      }
      await appendHistory(pool, cid, dbActive, {
        lead_id: leadId, lead_code: leadRow.lead_code || "", event_type: "STATUS_CHANGED",
        from_stage: prevStage, to_stage: nextStage, reason: reason || `Moved to ${nextStage}`,
        actor_name: meName, actor_user_id: meId
      });
      return sendJson(res, 200, { success: true, lead: normalizeOutRow(savedRow), counts: await fetchTabCounts(dbActive ? pool : null) });
    }

    if (method === "DELETE" && !sub) {
      if (!(await canDeleteLeads())) {
        return deny(res, 403, "You do not have permission to delete leads (CRM_LEAD DELETE).");
      }
      const forceDetachParam = String(parsedUrl.searchParams.get("forceDetach") || "").toLowerCase() === "true";
      if (forceDetachParam && !(await canAdminForceDetach())) {
        return deny(res, 403, "forceDetach requires Super Admin, Company Admin, or explicit CRM_LEAD DELETE permission.");
      }
      if (!dbActive) {
        const st = getMemStore(cid);
        const before = st.leads.length;
        st.leads = st.leads.filter((l) => Number(l.lead_id) !== leadId);
        if (st.leads.length === before) return deny(res, 404, "LEAD NOT FOUND");
        if (Array.isArray(st.activities)) st.activities = st.activities.filter((a) => Number(a.lead_id) !== leadId);
        if (Array.isArray(st.history)) st.history = st.history.filter((h) => Number(h.lead_id) !== leadId);
        const counts = await fetchTabCounts(null);
        return sendJson(res, 200, {
          success: true,
          deleted: 1,
          deletedCount: 1,
          detachedCounts: {},
          skippedBlockedCount: 0,
          blockedLeadCodes: [],
          counts,
          message: "Deleted 1 lead(s)."
        });
      }
      const pred = buildLeadScopePredicate(cid, "ids", { ids: [leadId] });
      const out = await executeSetBasedDelete({
        whereSql: pred.whereSql,
        params: pred.params,
        forceDetach: forceDetachParam
      });
      if (out.skippedBlockedCount > 0 && out.deletedCount === 0) {
        return sendJson(res, 409, {
          success: false,
          code: "FK_RESTRICT",
          deleted: 0,
          deletedCount: 0,
          detachedCounts: out.detachedCounts,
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
        detachedCounts: out.detachedCounts,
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
  } finally {
    if (isMutating) invalidateLdmMetaCache(cid);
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
