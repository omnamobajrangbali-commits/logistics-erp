"use strict";

/**
 * RAJA ERP — CRM Lead & Action Management API (v3, Generic Multi-Business)
 * Reuses existing LSM-01 (lead_sources), Employees/Users, PIN-01 (DB-only),
 * and PRT-01 (party_master). Keeps all legacy /api/leads routes intact.
 *
 * Security:
 * - All SQL queries are strictly parameterized ($1, $2, ...).
 * - File attachments enforce MIME allowlist, 2 MB cap, and safe download headers.
 * - Zero external HTTP calls (PIN-01 lookup is DB-only).
 */

const ExcelJS = require("exceljs");

const FUNNEL_STAGES = [
  "New Lead",
  "Contact Attempted",
  "Contact Established",
  "Business Verification",
  "Requirement Identified",
  "Qualified",
  "Quotation",
  "Negotiation",
  "Won",
  "Customer Onboarding"
];
const SIDE_STAGES = ["On Hold", "Lost", "Disqualified"];
const ALL_STAGES = [...FUNNEL_STAGES, ...SIDE_STAGES];
const REASON_REQUIRED_STAGES = new Set(["On Hold", "Lost", "Disqualified"]);
const TERMINAL_STAGES = new Set(["Lost", "Disqualified"]);
const CONVERTED_STAGES = new Set(["Won", "Customer Onboarding"]);

const ACTION_TYPES = [
  "Phone Call",
  "Email",
  "WhatsApp",
  "Meeting",
  "Site Visit",
  "Address Verification",
  "Document Collection",
  "Follow-up"
];

const ACTION_STATUSES = [
  "Pending",
  "In Progress",
  "Completed",
  "Rescheduled",
  "Cancelled",
  "Overdue"
];

const ACTION_PRIORITIES = ["Low", "Medium", "High", "Urgent"];

const PHONE_CALL_OUTCOMES = [
  "Connected",
  "Not Answered",
  "Busy",
  "Wrong Number",
  "Callback Requested",
  "Meeting Scheduled"
];

const GENERAL_OUTCOMES = [
  "Completed",
  "Response Received",
  "Awaiting Response",
  "Information Collected",
  "Documents Received",
  "Verified",
  "Follow-up Required",
  "Not Reachable",
  "Declined"
];

const INTEREST_LEVELS = [
  "Not Assessed",
  "Cold",
  "Warm",
  "Hot",
  "Interested",
  "Not Interested"
];

const ADDRESS_TYPES = [
  "Registered Office",
  "Head Office",
  "Factory",
  "Warehouse",
  "Branch",
  "Other"
];

const VERIFICATION_METHODS = [
  "Phone Confirmation",
  "Physical Visit",
  "Document Verification",
  "Online Verification"
];

const VERIFICATION_STATUSES = [
  "Pending",
  "Partially Verified",
  "Verified",
  "Rejected"
];

const QUALIFICATION_STATUSES = [
  "Pending",
  "In Discovery",
  "Qualified",
  "Not Qualified"
];

const SERVICE_TEMPLATES = {
  "": [],
  "General Trading / Supply": [
    { key: "product_category", label: "Product Category", type: "text" },
    { key: "delivery_terms", label: "Delivery Terms", type: "text" },
    { key: "order_size", label: "Typical Order Size", type: "text" }
  ],
  "Logistics & Transportation": [
    { key: "cargo_type", label: "Cargo / Material Type", type: "text" },
    { key: "origin_destination", label: "Origin / Destination Lanes", type: "text" },
    { key: "vehicle_requirement", label: "Vehicle / Capacity Type", type: "text" },
    { key: "load_type", label: "Load Type (FTL / PTL)", type: "text" }
  ],
  "Warehousing & Distribution": [
    { key: "storage_area", label: "Required Storage Area (Sq.Ft / Pallets)", type: "text" },
    { key: "temperature_control", label: "Storage Type (Ambient / Cold)", type: "text" },
    { key: "inventory_sku_count", label: "Approx. SKU Count", type: "text" }
  ],
  "Manufacturing / Job Work": [
    { key: "process_type", label: "Manufacturing / Process Type", type: "text" },
    { key: "raw_material_scope", label: "Material Scope", type: "text" },
    { key: "quality_standard", label: "Quality / Certification Standard", type: "text" }
  ],
  "IT / Software / Consulting": [
    { key: "project_scope", label: "Project Scope / Modules", type: "text" },
    { key: "deployment_mode", label: "Deployment Mode (Cloud / On-Prem)", type: "text" },
    { key: "user_seat_count", label: "Expected Users / Seats", type: "text" }
  ],
  "Facility / Maintenance Services": [
    { key: "site_count", label: "Number of Sites / Locations", type: "text" },
    { key: "contract_duration", label: "Expected Contract Term", type: "text" },
    { key: "sla_expectation", label: "Service Window / SLA", type: "text" }
  ]
};

const ALLOWED_ATTACHMENT_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

let schemaReady = false;
let schemaPromise = null;

// Clean empty in-memory store ONLY used when running without DB env vars in preview mode.
const memoryStores = new Map();
function getMemoryStore(companyId) {
  const key = String(companyId || 1);
  if (!memoryStores.has(key)) {
    memoryStores.set(key, {
      seq: { lead: 0, contact: 0, action: 0, activity: 0, verification: 0, requirement: 0, history: 0, party: 0 },
      leads: [],
      contacts: [],
      actions: [],
      activities: [],
      verifications: [],
      requirements: [],
      stageHistory: [],
      parties: []
    });
  }
  return memoryStores.get(key);
}

function cleanStr(v, max = 250) {
  if (v === undefined || v === null) return "";
  return String(v).replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanText(v, max = 4000) {
  if (v === undefined || v === null) return "";
  return String(v).trim().slice(0, max);
}

function safeExcelCell(val) {
  const s = val === undefined || val === null ? "" : String(val);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function normPhone(v) {
  const d = String(v || "").replace(/\D+/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

function normEmail(v) {
  const s = String(v || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : "";
}

function normBizName(v) {
  let s = String(v || "").toLowerCase().trim();
  if (!s) return "";
  s = s.replace(/&/g, " and ").replace(/[().,/_-]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/\b(?:private\s+limited|pvt\s+limited|private\s+ltd|pvt\s+ltd|p\s+ltd|llp|limited|ltd)\s*$/i, "");
  return s.replace(/[^a-z0-9]/g, "");
}

function actorName(user) {
  return cleanStr(user?.full_name || user?.name || user?.username || "System", 120) || "System";
}

function actorId(user) {
  const n = Number(user?.user_id || user?.id || 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function isDbActive(pool, hasDatabaseConfig) {
  return Boolean(hasDatabaseConfig && pool && typeof pool.query === "function");
}

function computeActionEffectiveStatus(row, nowMs = Date.now()) {
  const st = String(row?.action_status || "Pending");
  if (st === "Completed" || st === "Cancelled" || st === "Rescheduled") return st;
  if (row?.planned_at) {
    const t = new Date(row.planned_at).getTime();
    if (!Number.isNaN(t) && t < nowMs) return "Overdue";
  }
  return st;
}

function startOfTodayMs() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function endOfTodayMs() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

function isValidIsoOrDateTime(v) {
  if (!v) return false;
  const d = new Date(v);
  return !Number.isNaN(d.getTime());
}

function toIsoOrNull(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function sanitizeAttachment(obj) {
  if (!obj || typeof obj !== "object") return { name: "", mime: "", data: "" };
  const name = cleanStr(obj.name || obj.fileName || "", 180).replace(/[^\w.\- ()]/g, "_");
  const mime = cleanStr(obj.mime || obj.mimeType || "", 120).toLowerCase();
  const rawData = typeof obj.data === "string" ? obj.data.trim() : "";
  if (!name || !rawData) return { name: "", mime: "", data: "" };
  const b64 = rawData.includes(",") ? rawData.split(",").pop().trim() : rawData;
  if (!ALLOWED_ATTACHMENT_MIMES.has(mime)) {
    const err = new Error("Unsupported attachment file type. Allowed: PDF, PNG, JPG, WEBP, TXT, XLSX, DOCX.");
    err.statusCode = 400;
    throw err;
  }
  const approxBytes = Math.floor((b64.length * 3) / 4);
  if (approxBytes > MAX_ATTACHMENT_BYTES) {
    const err = new Error("Attachment exceeds 2 MB maximum limit.");
    err.statusCode = 400;
    throw err;
  }
  return { name, mime, data: b64 };
}

function makeLeadCode(seqNum) {
  const d = new Date();
  const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
  return `LD-${ym}-${String(seqNum).padStart(4, "0")}`;
}

function normalizeVerificationComputed(row) {
  const method = String(row.verification_method || "Phone Confirmation");
  const status = String(row.verification_status || "Pending");
  const isPhysicallyVerified = method === "Physical Visit" && status === "Verified";
  let verification_badge = status;
  if (status === "Verified" && method === "Phone Confirmation") {
    verification_badge = "Phone Confirmed (Physical Pending)";
  } else if (status === "Verified" && method === "Physical Visit") {
    verification_badge = "Physically Verified";
  } else if (status === "Verified" && method === "Document Verification") {
    verification_badge = "Document Verified";
  } else if (status === "Verified" && method === "Online Verification") {
    verification_badge = "Online Verified";
  }
  return { ...row, is_physically_verified: isPhysicallyVerified, verification_badge };
}

async function ensureSchema(pool) {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const alterLeadCols = [
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_reference VARCHAR(180) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS designation VARCHAR(140) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email VARCHAR(180) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS interested_service VARCHAR(160) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS assigned_executive VARCHAR(140) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS assigned_executive_id BIGINT`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lead_status VARCHAR(40) DEFAULT 'Active'`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS initial_remarks TEXT DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS next_followup_at TIMESTAMPTZ`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS stage_reason VARCHAR(200) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS stage_remarks TEXT DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS converted_party_id BIGINT`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS converted_party_code VARCHAR(40) DEFAULT ''`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ`,
      `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS converted_by VARCHAR(120) DEFAULT ''`
    ];
    for (const q of alterLeadCols) {
      await pool.query(q);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_contacts (
        contact_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        contact_name VARCHAR(180) NOT NULL,
        designation VARCHAR(140) DEFAULT '',
        department VARCHAR(140) DEFAULT '',
        mobile_number VARCHAR(60) DEFAULT '',
        alternate_phone VARCHAR(60) DEFAULT '',
        email VARCHAR(180) DEFAULT '',
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        is_decision_maker BOOLEAN NOT NULL DEFAULT FALSE,
        remarks TEXT DEFAULT '',
        created_by VARCHAR(120) DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_actions (
        action_id BIGSERIAL PRIMARY KEY,
        action_code VARCHAR(40) NOT NULL,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        action_type VARCHAR(60) NOT NULL,
        planned_at TIMESTAMPTZ,
        description TEXT DEFAULT '',
        assigned_person VARCHAR(140) DEFAULT '',
        assigned_user_id BIGINT,
        priority VARCHAR(24) NOT NULL DEFAULT 'Medium',
        action_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
        reminder_at TIMESTAMPTZ,
        remarks TEXT DEFAULT '',
        completed_at TIMESTAMPTZ,
        completed_by VARCHAR(120) DEFAULT '',
        rescheduled_from_id BIGINT,
        rescheduled_to_at TIMESTAMPTZ,
        cancel_reason TEXT DEFAULT '',
        created_by VARCHAR(120) DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_activities (
        activity_id BIGSERIAL PRIMARY KEY,
        activity_code VARCHAR(40) NOT NULL,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        related_action_id BIGINT,
        activity_type VARCHAR(60) NOT NULL,
        actual_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        performed_by VARCHAR(120) DEFAULT '',
        performed_by_user_id BIGINT,
        contact_person VARCHAR(180) DEFAULT '',
        activity_outcome VARCHAR(100) DEFAULT '',
        customer_interest VARCHAR(40) DEFAULT 'Not Assessed',
        discussion_details TEXT DEFAULT '',
        new_info_received TEXT DEFAULT '',
        next_action TEXT DEFAULT '',
        next_followup_date TIMESTAMPTZ,
        attachment_name VARCHAR(200) DEFAULT '',
        attachment_mime VARCHAR(120) DEFAULT '',
        attachment_data TEXT DEFAULT '',
        remarks TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_verifications (
        verification_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        address_type VARCHAR(60) NOT NULL DEFAULT 'Registered Office',
        complete_address TEXT DEFAULT '',
        country VARCHAR(100) DEFAULT 'India',
        state VARCHAR(120) DEFAULT '',
        district VARCHAR(120) DEFAULT '',
        city VARCHAR(120) DEFAULT '',
        pin_code VARCHAR(16) DEFAULT '',
        contact_person VARCHAR(180) DEFAULT '',
        verification_method VARCHAR(60) NOT NULL DEFAULT 'Phone Confirmation',
        verification_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
        verification_date DATE,
        verified_by VARCHAR(120) DEFAULT '',
        verified_by_user_id BIGINT,
        evidence_name VARCHAR(200) DEFAULT '',
        evidence_mime VARCHAR(120) DEFAULT '',
        evidence_data TEXT DEFAULT '',
        observations TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_requirements (
        requirement_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        nature_of_business VARCHAR(200) DEFAULT '',
        interested_service VARCHAR(160) DEFAULT '',
        requirement_description TEXT DEFAULT '',
        estimated_volume VARCHAR(160) DEFAULT '',
        frequency VARCHAR(120) DEFAULT '',
        expected_start_date DATE,
        decision_maker VARCHAR(180) DEFAULT '',
        commercial_expectations TEXT DEFAULT '',
        special_requirements TEXT DEFAULT '',
        service_details JSONB NOT NULL DEFAULT '{}'::jsonb,
        attachment_name VARCHAR(200) DEFAULT '',
        attachment_mime VARCHAR(120) DEFAULT '',
        attachment_data TEXT DEFAULT '',
        qualification_status VARCHAR(40) DEFAULT 'Pending',
        updated_by VARCHAR(120) DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, lead_id)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.crm_lead_stage_history (
        history_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
        from_stage VARCHAR(60) DEFAULT '',
        to_stage VARCHAR(60) NOT NULL,
        reason VARCHAR(200) DEFAULT '',
        remarks TEXT DEFAULT '',
        party_id BIGINT,
        party_code VARCHAR(40) DEFAULT '',
        changed_by VARCHAR(120) DEFAULT '',
        changed_by_user_id BIGINT,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_lead_actions_lead ON public.crm_lead_actions(company_id, lead_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_lead_activities_lead ON public.crm_lead_activities(company_id, lead_id, actual_at DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_lead_verif_lead ON public.crm_lead_verifications(company_id, lead_id)`);
    schemaReady = true;
  })().finally(() => {
    schemaPromise = null;
  });
  return schemaPromise;
}

function getDuplicateMatches(candidate, existingLeads, excludeLeadId = 0) {
  const cBiz = normBizName(candidate.business_name || candidate.company_name);
  const cPhone = normPhone(candidate.mobile_number || candidate.contact_number);
  const cEmail = normEmail(candidate.email);
  const matches = [];
  for (const ex of existingLeads) {
    if (excludeLeadId && Number(ex.lead_id) === Number(excludeLeadId)) continue;
    if (ex.is_archived) continue;
    const reasons = [];
    const eBiz = normBizName(ex.company_name || ex.business_name);
    const ePhone = normPhone(ex.contact_number || ex.mobile_number);
    const eEmail = normEmail(ex.email);
    if (cBiz && eBiz && cBiz === eBiz) reasons.push("Business Name");
    if (cPhone && ePhone && cPhone.length >= 7 && cPhone === ePhone) reasons.push("Mobile Number");
    if (cEmail && eEmail && cEmail === eEmail) reasons.push("Email Address");
    if (reasons.length) {
      matches.push({
        lead_id: ex.lead_id,
        lead_code: ex.lead_code,
        business_name: ex.company_name || ex.business_name || "",
        contact_person_name: ex.contact_person_name || "",
        mobile_number: ex.contact_number || ex.mobile_number || "",
        email: ex.email || "",
        lead_stage: ex.lead_stage || "New Lead",
        assigned_executive: ex.assigned_executive || "",
        created_at: ex.created_at,
        matched_on: reasons,
        confidence: reasons.length >= 2 ? "HIGH" : "POSSIBLE"
      });
    }
  }
  return matches.slice(0, 15);
}

function normalizeLeadRow(r, actionsForLead = [], activitiesForLead = [], verifsForLead = [], reqForLead = null) {
  const nowMs = Date.now();
  const effActions = actionsForLead.map((a) => ({ ...a, effective_status: computeActionEffectiveStatus(a, nowMs) }));
  const pendingActions = effActions.filter((a) => ["Pending", "In Progress", "Overdue"].includes(a.effective_status));
  const overdueActions = effActions.filter((a) => a.effective_status === "Overdue");
  const nextActionObj = [...pendingActions]
    .filter((a) => a.planned_at)
    .sort((a, b) => new Date(a.planned_at).getTime() - new Date(b.planned_at).getTime())[0] || pendingActions[0] || null;

  const sortedActs = [...activitiesForLead].sort((a, b) => new Date(b.actual_at || b.created_at).getTime() - new Date(a.actual_at || a.created_at).getTime());
  const lastAct = sortedActs[0] || null;

  const verifNorm = verifsForLead.map(normalizeVerificationComputed);
  const pendingVerifCount = verifNorm.filter((v) => v.verification_status === "Pending" || v.verification_status === "Partially Verified").length;
  const physicallyVerifiedCount = verifNorm.filter((v) => v.is_physically_verified).length;
  const verifiedCount = verifNorm.filter((v) => v.verification_status === "Verified").length;

  let leadStage = cleanStr(r.lead_stage || "New Lead", 60) || "New Lead";
  if (leadStage === "CALL_VERIFICATION") leadStage = "New Lead";
  if (leadStage === "OPEN") leadStage = "Contact Established";
  if (leadStage === "CLOSED") leadStage = "Lost";

  return {
    lead_id: Number(r.lead_id),
    lead_code: r.lead_code || "",
    source_id: r.source_id ? Number(r.source_id) : null,
    lead_source: r.lead_source || "",
    source_reference: r.source_reference || "",
    business_name: r.company_name || r.business_name || "",
    company_name: r.company_name || r.business_name || "",
    contact_person_name: r.contact_person_name || "",
    designation: r.designation || "",
    mobile_number: r.contact_number || r.mobile_number || "",
    contact_number: r.contact_number || r.mobile_number || "",
    email: r.email || "",
    address: r.address || "",
    interested_service: r.interested_service || "",
    assigned_executive: r.assigned_executive || "",
    assigned_executive_id: r.assigned_executive_id ? Number(r.assigned_executive_id) : null,
    lead_stage: leadStage,
    lead_status: r.lead_status || "Active",
    initial_remarks: r.initial_remarks || "",
    stage_reason: r.stage_reason || "",
    stage_remarks: r.stage_remarks || "",
    converted_party_id: r.converted_party_id ? Number(r.converted_party_id) : null,
    converted_party_code: r.converted_party_code || "",
    converted_at: r.converted_at || null,
    converted_by: r.converted_by || "",
    created_by: r.created_by || "",
    created_at: r.created_at || new Date().toISOString(),
    updated_at: r.updated_at || r.created_at || new Date().toISOString(),
    pending_action_count: pendingActions.length,
    overdue_action_count: overdueActions.length,
    next_followup_at: nextActionObj?.planned_at || r.next_followup_at || null,
    next_action_summary: nextActionObj ? `${nextActionObj.action_type}${nextActionObj.description ? " — " + nextActionObj.description : ""}` : "",
    last_activity_at: lastAct?.actual_at || r.last_followup_at || null,
    last_activity_summary: lastAct ? `${lastAct.activity_type}: ${lastAct.activity_outcome || "Logged"}` : "",
    activity_count: activitiesForLead.length,
    verification_count: verifNorm.length,
    pending_verification_count: pendingVerifCount,
    verified_address_count: verifiedCount,
    physically_verified_count: physicallyVerifiedCount,
    qualification_status: reqForLead?.qualification_status || "Pending"
  };
}

function matchesFilterView(lead, view, currentUserName, currentUserId) {
  const v = String(view || "all").toLowerCase();
  const tStart = startOfTodayMs();
  const tEnd = endOfTodayMs();
  const st = lead.lead_stage;
  if (v === "my") {
    const execLow = String(lead.assigned_executive || "").toLowerCase();
    const uLow = String(currentUserName || "").toLowerCase();
    if (currentUserId && lead.assigned_executive_id === currentUserId) return true;
    return Boolean(uLow && execLow && execLow === uLow);
  }
  if (v === "new") return st === "New Lead";
  if (v === "active") return !TERMINAL_STAGES.has(st) && !CONVERTED_STAGES.has(st) && st !== "On Hold";
  if (v === "today") {
    if (!lead.next_followup_at) return false;
    const ms = new Date(lead.next_followup_at).getTime();
    return ms >= tStart && ms <= tEnd;
  }
  if (v === "overdue") return lead.overdue_action_count > 0;
  if (v === "pending_verification") {
    if (lead.pending_verification_count > 0) return true;
    return st === "Business Verification" && lead.verified_address_count === 0;
  }
  if (v === "qualified") return st === "Qualified" || lead.qualification_status === "Qualified";
  if (v === "lost") return st === "Lost" || st === "Disqualified";
  if (v === "converted") return Boolean(lead.converted_party_id) || CONVERTED_STAGES.has(st);
  return true;
}

function computeDashboard(leads, actions) {
  const tStart = startOfTodayMs();
  const tEnd = endOfTodayMs();
  const nowMs = Date.now();
  const totalLeads = leads.length;
  const newLeads = leads.filter((l) => l.lead_stage === "New Lead").length;
  const activeLeads = leads.filter((l) => !TERMINAL_STAGES.has(l.lead_stage) && !CONVERTED_STAGES.has(l.lead_stage) && l.lead_stage !== "On Hold").length;
  const todaysFollowups = leads.filter((l) => l.next_followup_at && (() => {
    const ms = new Date(l.next_followup_at).getTime();
    return ms >= tStart && ms <= tEnd;
  })()).length;
  const overdueFollowups = actions.filter((a) => computeActionEffectiveStatus(a, nowMs) === "Overdue").length;
  const overdueLeadCount = leads.filter((l) => l.overdue_action_count > 0).length;
  const pendingVerifications = leads.filter((l) => l.pending_verification_count > 0 || (l.lead_stage === "Business Verification" && l.verified_address_count === 0)).length;
  const qualifiedLeads = leads.filter((l) => l.lead_stage === "Qualified" || l.qualification_status === "Qualified").length;
  const convertedCustomers = leads.filter((l) => Boolean(l.converted_party_id) || CONVERTED_STAGES.has(l.lead_stage)).length;
  const lostLeads = leads.filter((l) => l.lead_stage === "Lost" || l.lead_stage === "Disqualified").length;
  const conversionPct = totalLeads > 0 ? Number(((convertedCustomers / totalLeads) * 100).toFixed(1)) : 0;

  const srcMap = new Map();
  const execMap = new Map();
  for (const l of leads) {
    const sKey = l.lead_source || "Unspecified";
    if (!srcMap.has(sKey)) srcMap.set(sKey, { source: sKey, total: 0, qualified: 0, converted: 0, lost: 0 });
    const sr = srcMap.get(sKey);
    sr.total++;
    if (l.lead_stage === "Qualified" || l.qualification_status === "Qualified") sr.qualified++;
    if (l.converted_party_id || CONVERTED_STAGES.has(l.lead_stage)) sr.converted++;
    if (l.lead_stage === "Lost" || l.lead_stage === "Disqualified") sr.lost++;

    const eKey = l.assigned_executive || "Unassigned";
    if (!execMap.has(eKey)) execMap.set(eKey, { executive: eKey, total: 0, active: 0, overdue: 0, converted: 0 });
    const ex = execMap.get(eKey);
    ex.total++;
    if (!TERMINAL_STAGES.has(l.lead_stage) && !CONVERTED_STAGES.has(l.lead_stage)) ex.active++;
    if (l.overdue_action_count > 0) ex.overdue++;
    if (l.converted_party_id || CONVERTED_STAGES.has(l.lead_stage)) ex.converted++;
  }

  return {
    totalLeads,
    newLeads,
    activeLeads,
    todaysFollowups,
    overdueFollowups,
    overdueLeadCount,
    pendingVerifications,
    qualifiedLeads,
    convertedCustomers,
    lostLeads,
    conversionPct,
    sourcePerformance: [...srcMap.values()].sort((a, b) => b.total - a.total),
    executivePerformance: [...execMap.values()].sort((a, b) => b.total - a.total)
  };
}

async function fetchSourcesAndExecutives(pool, cid, dbActive) {
  const sources = [];
  const executives = [];
  if (!dbActive) {
    return { sources, executives };
  }
  try {
    const r = await pool.query(
      `SELECT source_id, source_name, source_code, status FROM public.lead_sources WHERE company_id=$1 AND COALESCE(UPPER(status),'ACTIVE') <> 'INACTIVE' ORDER BY source_name`,
      [cid]
    );
    for (const row of r.rows || []) {
      sources.push({ id: Number(row.source_id), name: row.source_name, code: row.source_code || "" });
    }
  } catch {}
  try {
    const s2 = await pool.query(
      `SELECT record_id, record_code, record_name FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug='lead_source' AND status <> 'INACTIVE' ORDER BY record_name`,
      [cid]
    );
    const seen = new Set(sources.map((s) => String(s.name || "").toLowerCase()));
    for (const row of s2.rows || []) {
      if (!seen.has(String(row.record_name || "").toLowerCase())) {
        sources.push({ id: Number(row.record_id), name: row.record_name, code: row.record_code || "" });
      }
    }
  } catch {}
  try {
    const e1 = await pool.query(
      `SELECT employee_id, employee_name, employee_code FROM public.employees WHERE company_id=$1 AND COALESCE(LOWER(status),'active') <> 'inactive' ORDER BY employee_name LIMIT 300`,
      [cid]
    );
    for (const row of e1.rows || []) {
      executives.push({ id: Number(row.employee_id), name: row.employee_name, code: row.employee_code || "" });
    }
  } catch {}
  try {
    const u1 = await pool.query(
      `SELECT user_id, username, COALESCE(full_name, username) AS full_name FROM public.users WHERE COALESCE(is_active, TRUE) = TRUE ORDER BY username LIMIT 200`
    );
    const seen = new Set(executives.map((e) => String(e.name || "").toLowerCase()));
    for (const row of u1.rows || []) {
      const nm = cleanStr(row.full_name || row.username, 120);
      if (nm && !seen.has(nm.toLowerCase())) {
        executives.push({ id: Number(row.user_id), name: nm, code: row.username || "" });
      }
    }
  } catch {}
  return { sources, executives };
}

async function loadCompanyDataset(pool, cid, dbActive) {
  if (!dbActive) {
    const st = getMemoryStore(cid);
    return {
      leads: st.leads,
      actions: st.actions,
      activities: st.activities,
      verifications: st.verifications,
      requirements: st.requirements
    };
  }
  const [lr, ar, actr, vr, rr] = await Promise.all([
    pool.query(`SELECT * FROM public.leads WHERE company_id=$1 AND COALESCE(is_archived, FALSE)=FALSE ORDER BY created_at DESC LIMIT 2000`, [cid]),
    pool.query(`SELECT * FROM public.crm_lead_actions WHERE company_id=$1 ORDER BY planned_at ASC NULLS LAST, action_id DESC LIMIT 5000`, [cid]),
    pool.query(`SELECT activity_id, activity_code, lead_id, related_action_id, activity_type, actual_at, performed_by, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, remarks, created_at FROM public.crm_lead_activities WHERE company_id=$1 ORDER BY actual_at DESC, activity_id DESC LIMIT 5000`, [cid]),
    pool.query(`SELECT verification_id, lead_id, address_type, complete_address, country, state, district, city, pin_code, contact_person, verification_method, verification_status, verification_date, verified_by, evidence_name, evidence_mime, observations, created_at, updated_at FROM public.crm_lead_verifications WHERE company_id=$1 ORDER BY verification_id DESC LIMIT 5000`, [cid]),
    pool.query(`SELECT requirement_id, lead_id, nature_of_business, interested_service, qualification_status FROM public.crm_lead_requirements WHERE company_id=$1`, [cid])
  ]);
  return {
    leads: lr.rows || [],
    actions: ar.rows || [],
    activities: actr.rows || [],
    verifications: vr.rows || [],
    requirements: rr.rows || []
  };
}

function enrichLeads(ds) {
  const actByLead = new Map();
  const histByLead = new Map();
  const verByLead = new Map();
  const reqByLead = new Map();
  for (const a of ds.actions) {
    const k = Number(a.lead_id);
    if (!actByLead.has(k)) actByLead.set(k, []);
    actByLead.get(k).push(a);
  }
  for (const h of ds.activities) {
    const k = Number(h.lead_id);
    if (!histByLead.has(k)) histByLead.set(k, []);
    histByLead.get(k).push(h);
  }
  for (const v of ds.verifications) {
    const k = Number(v.lead_id);
    if (!verByLead.has(k)) verByLead.set(k, []);
    verByLead.get(k).push(v);
  }
  for (const r of ds.requirements) reqByLead.set(Number(r.lead_id), r);
  return ds.leads.map((l) =>
    normalizeLeadRow(
      l,
      actByLead.get(Number(l.lead_id)) || [],
      histByLead.get(Number(l.lead_id)) || [],
      verByLead.get(Number(l.lead_id)) || [],
      reqByLead.get(Number(l.lead_id)) || null
    )
  );
}

async function buildTemplateWorkbook(sources = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("LEAD_IMPORT");
  ws.columns = [
    { header: "Business Name", key: "business_name", width: 28 },
    { header: "Contact Person Name", key: "contact_person_name", width: 24 },
    { header: "Designation", key: "designation", width: 18 },
    { header: "Mobile Number", key: "mobile_number", width: 18 },
    { header: "Email Address", key: "email", width: 26 },
    { header: "Lead Source", key: "lead_source", width: 20 },
    { header: "Source Reference", key: "source_reference", width: 20 },
    { header: "Available Business Address", key: "address", width: 32 },
    { header: "Interested Service", key: "interested_service", width: 24 },
    { header: "Assigned Executive", key: "assigned_executive", width: 22 },
    { header: "Lead Status", key: "lead_status", width: 14 },
    { header: "Initial Remarks", key: "initial_remarks", width: 30 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ header: "Rule", key: "r", width: 32 }, { header: "Details", key: "d", width: 78 }];
  ins.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ins.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  ins.addRow({ r: "Minimum Required Fields", d: "Provide at least one identifiable field: Business Name, Contact Person Name, Mobile Number, or Email Address. GSTIN/PAN/bank details are NOT required at lead stage." });
  ins.addRow({ r: "Duplicate Detection", d: "Server checks Business Name, Mobile Number, and Email Address. Potential duplicates are flagged for review and never auto-merged." });
  ins.addRow({ r: "Lead Source (LSM-01)", d: sources.length ? sources.map((s) => s.name).join(", ") : "Configure active sources in LSM-01 Lead Source Master." });
  return wb.xlsx.writeBuffer();
}

async function buildExportWorkbook(leads = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("CRM_Lead_Register");
  ws.columns = [
    { header: "Lead ID", key: "lead_code", width: 16 },
    { header: "Created Date", key: "created_at", width: 19 },
    { header: "Stage", key: "lead_stage", width: 22 },
    { header: "Business Name", key: "business_name", width: 28 },
    { header: "Contact Person", key: "contact_person_name", width: 22 },
    { header: "Designation", key: "designation", width: 16 },
    { header: "Mobile", key: "mobile_number", width: 16 },
    { header: "Email", key: "email", width: 24 },
    { header: "Lead Source", key: "lead_source", width: 18 },
    { header: "Source Ref", key: "source_reference", width: 18 },
    { header: "Interested Service", key: "interested_service", width: 22 },
    { header: "Assigned Executive", key: "assigned_executive", width: 20 },
    { header: "Last Activity", key: "last_activity_at", width: 19 },
    { header: "Next Follow-up", key: "next_followup_at", width: 19 },
    { header: "Pending Actions", key: "pending_action_count", width: 15 },
    { header: "Overdue Actions", key: "overdue_action_count", width: 15 },
    { header: "Verifications", key: "verified_address_count", width: 14 },
    { header: "Qualification", key: "qualification_status", width: 16 },
    { header: "Converted Party", key: "converted_party_code", width: 16 },
    { header: "Remarks", key: "initial_remarks", width: 28 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const l of leads) {
    ws.addRow({
      lead_code: safeExcelCell(l.lead_code),
      created_at: safeExcelCell(l.created_at ? new Date(l.created_at).toISOString().slice(0, 16).replace("T", " ") : ""),
      lead_stage: safeExcelCell(l.lead_stage),
      business_name: safeExcelCell(l.business_name),
      contact_person_name: safeExcelCell(l.contact_person_name),
      designation: safeExcelCell(l.designation),
      mobile_number: safeExcelCell(l.mobile_number),
      email: safeExcelCell(l.email),
      lead_source: safeExcelCell(l.lead_source),
      source_reference: safeExcelCell(l.source_reference),
      interested_service: safeExcelCell(l.interested_service),
      assigned_executive: safeExcelCell(l.assigned_executive),
      last_activity_at: safeExcelCell(l.last_activity_at ? new Date(l.last_activity_at).toISOString().slice(0, 16).replace("T", " ") : ""),
      next_followup_at: safeExcelCell(l.next_followup_at ? new Date(l.next_followup_at).toISOString().slice(0, 16).replace("T", " ") : ""),
      pending_action_count: Number(l.pending_action_count || 0),
      overdue_action_count: Number(l.overdue_action_count || 0),
      verified_address_count: Number(l.verified_address_count || 0),
      qualification_status: safeExcelCell(l.qualification_status),
      converted_party_code: safeExcelCell(l.converted_party_code),
      initial_remarks: safeExcelCell(l.initial_remarks)
    });
  }
  return wb.xlsx.writeBuffer();
}

async function handleRequest(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess, hasDatabaseConfig } = ctx;
  if (!(urlPath === "/api/crm-leads" || urlPath.startsWith("/api/crm-leads/"))) return false;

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

    // 1. Meta options
    if (method === "GET" && urlPath === "/api/crm-leads/meta") {
      const { sources, executives } = await fetchSourcesAndExecutives(pool, cid, dbActive);
      return sendJson(res, 200, {
        success: true,
        currentUser: { id: meId, name: meName },
        sources,
        executives,
        funnelStages: FUNNEL_STAGES,
        sideStages: SIDE_STAGES,
        allStages: ALL_STAGES,
        reasonRequiredStages: [...REASON_REQUIRED_STAGES],
        actionTypes: ACTION_TYPES,
        actionStatuses: ACTION_STATUSES,
        actionPriorities: ACTION_PRIORITIES,
        phoneCallOutcomes: PHONE_CALL_OUTCOMES,
        generalOutcomes: GENERAL_OUTCOMES,
        interestLevels: INTEREST_LEVELS,
        addressTypes: ADDRESS_TYPES,
        verificationMethods: VERIFICATION_METHODS,
        verificationStatuses: VERIFICATION_STATUSES,
        qualificationStatuses: QUALIFICATION_STATUSES,
        serviceTemplates: SERVICE_TEMPLATES
      });
    }

    // 2. Excel template download
    if (method === "GET" && urlPath === "/api/crm-leads/excel/template.xlsx") {
      const { sources } = await fetchSourcesAndExecutives(pool, cid, dbActive);
      const buf = Buffer.from(await buildTemplateWorkbook(sources));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="RAJA_ERP_CRM_Lead_Template.xlsx"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 3. Excel register export
    if (method === "GET" && urlPath === "/api/crm-leads/excel/export.xlsx") {
      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const enriched = enrichLeads(ds);
      const view = parsedUrl.searchParams.get("view") || "all";
      const q = cleanStr(parsedUrl.searchParams.get("q"), 120).toLowerCase();
      const stageFilter = cleanStr(parsedUrl.searchParams.get("stage"), 60);
      const filtered = enriched.filter((l) => {
        if (!matchesFilterView(l, view, meName, meId)) return false;
        if (stageFilter && l.lead_stage !== stageFilter) return false;
        if (q) {
          const hay = [l.lead_code, l.business_name, l.contact_person_name, l.mobile_number, l.email, l.lead_source, l.assigned_executive, l.interested_service].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const buf = Buffer.from(await buildExportWorkbook(filtered));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="RAJA_ERP_CRM_Lead_Register.xlsx"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // 4. Dashboard & MIS
    if (method === "GET" && urlPath === "/api/crm-leads/dashboard") {
      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const enriched = enrichLeads(ds);
      return sendJson(res, 200, { success: true, dashboard: computeDashboard(enriched, ds.actions) });
    }

    // 5. Lead Register (with search & filter views)
    if (method === "GET" && urlPath === "/api/crm-leads") {
      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const enriched = enrichLeads(ds);
      const view = parsedUrl.searchParams.get("view") || "all";
      const q = cleanStr(parsedUrl.searchParams.get("q"), 120).toLowerCase();
      const stage = cleanStr(parsedUrl.searchParams.get("stage"), 60);
      const source = cleanStr(parsedUrl.searchParams.get("source"), 120);
      const executive = cleanStr(parsedUrl.searchParams.get("executive"), 120);
      const rows = enriched.filter((l) => {
        if (!matchesFilterView(l, view, meName, meId)) return false;
        if (stage && l.lead_stage !== stage) return false;
        if (source && l.lead_source !== source) return false;
        if (executive && l.assigned_executive !== executive) return false;
        if (q) {
          const hay = [l.lead_code, l.business_name, l.contact_person_name, l.mobile_number, l.email, l.lead_source, l.source_reference, l.assigned_executive, l.interested_service, l.address].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return sendJson(res, 200, {
        success: true,
        leads: rows,
        totalCount: enriched.length,
        dashboard: computeDashboard(enriched, ds.actions)
      });
    }

    // 6. Duplicate check
    if (method === "POST" && urlPath === "/api/crm-leads/check-duplicate") {
      const body = await readBody(req, 512 * 1024);
      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const matches = getDuplicateMatches(body || {}, ds.leads, Number(body?.exclude_lead_id || 0));
      return sendJson(res, 200, { success: true, matches });
    }

    // 7. Create New Lead (minimum identifiable info only)
    if (method === "POST" && urlPath === "/api/crm-leads") {
      const b = await readBody(req, 512 * 1024);
      const businessName = cleanStr(b.business_name || b.company_name, 240);
      const contactPerson = cleanStr(b.contact_person_name, 180);
      const mobile = cleanStr(b.mobile_number || b.contact_number, 60);
      const email = cleanStr(b.email, 180);
      if (!businessName && !contactPerson && !mobile && !email) {
        return deny(res, 400, "Enter at least one identifiable field: Business Name, Contact Person, Mobile Number, or Email Address.");
      }
      if (email && !normEmail(email)) {
        return deny(res, 400, "Enter a valid Email Address or leave it blank.");
      }
      const leadSource = cleanStr(b.lead_source, 120);
      const sourceId = Number(b.source_id) > 0 ? Number(b.source_id) : null;
      const sourceRef = cleanStr(b.source_reference, 180);
      const designation = cleanStr(b.designation, 140);
      const address = cleanText(b.address, 1500);
      const service = cleanStr(b.interested_service, 160);
      const execName = cleanStr(b.assigned_executive, 140) || meName;
      const execId = Number(b.assigned_executive_id) > 0 ? Number(b.assigned_executive_id) : meId;
      const status = ["Active", "On Hold", "Inactive"].includes(cleanStr(b.lead_status, 40)) ? cleanStr(b.lead_status, 40) : "Active";
      const remarks = cleanText(b.initial_remarks, 2000);
      const allowDup = Boolean(b.confirm_duplicate);

      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const duplicates = getDuplicateMatches({ business_name: businessName, mobile_number: mobile, email }, ds.leads);
      if (duplicates.length && !allowDup) {
        return sendJson(res, 409, {
          success: false,
          code: "DUPLICATE_LEAD_FOUND",
          message: "Possible duplicate lead(s) found. Review before creating — records are never merged automatically.",
          duplicates
        });
      }

      const nowIso = new Date().toISOString();
      if (!dbActive) {
        const st = getMemoryStore(cid);
        const leadId = ++st.seq.lead;
        const leadCode = makeLeadCode(leadId);
        const row = {
          lead_id: leadId,
          company_id: cid,
          lead_code: leadCode,
          source_id: sourceId,
          lead_source: leadSource,
          source_reference: sourceRef,
          company_name: businessName,
          contact_person_name: contactPerson,
          designation,
          contact_number: mobile,
          email,
          address,
          interested_service: service,
          assigned_executive: execName,
          assigned_executive_id: execId,
          lead_stage: "New Lead",
          lead_status: status,
          initial_remarks: remarks,
          created_by: meName,
          created_at: nowIso,
          updated_at: nowIso
        };
        st.leads.unshift(row);
        if (contactPerson) {
          st.contacts.push({
            contact_id: ++st.seq.contact,
            company_id: cid,
            lead_id: leadId,
            contact_name: contactPerson,
            designation,
            department: "",
            mobile_number: mobile,
            alternate_phone: "",
            email,
            is_primary: true,
            is_decision_maker: false,
            remarks: "Primary lead contact",
            created_by: meName,
            created_at: nowIso,
            updated_at: nowIso
          });
        }
        st.stageHistory.unshift({
          history_id: ++st.seq.history,
          company_id: cid,
          lead_id: leadId,
          from_stage: "",
          to_stage: "New Lead",
          reason: "Initial Lead Creation",
          remarks,
          changed_by: meName,
          changed_at: nowIso
        });
        return sendJson(res, 201, { success: true, lead: normalizeLeadRow(row) });
      }

      const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
      const leadCode = makeLeadCode(Number(seqRes.rows[0]?.n || 1));
      const ins = await pool.query(
        `INSERT INTO public.leads (
          company_id, lead_code, source_id, lead_source, source_reference,
          company_name, contact_person_name, designation, contact_number, email,
          address, interested_service, assigned_executive, assigned_executive_id,
          lead_stage, lead_status, initial_remarks, entry_method, created_by, created_by_user_id, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'New Lead',$15,$16,'crm_v3',$17,$18,$17)
        RETURNING *`,
        [cid, leadCode, sourceId, leadSource, sourceRef, businessName, contactPerson, designation, mobile, email, address, service, execName, execId, status, remarks, meName, meId]
      );
      const created = ins.rows[0];
      if (contactPerson) {
        await pool.query(
          `INSERT INTO public.crm_lead_contacts (company_id, lead_id, contact_name, designation, mobile_number, email, is_primary, remarks, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE,'Primary lead contact',$7)`,
          [cid, created.lead_id, contactPerson, designation, mobile, email, meName]
        );
      }
      await pool.query(
        `INSERT INTO public.crm_lead_stage_history (company_id, lead_id, from_stage, to_stage, reason, remarks, changed_by, changed_by_user_id)
         VALUES ($1,$2,'','New Lead','Initial Lead Creation',$3,$4,$5)`,
        [cid, created.lead_id, remarks, meName, meId]
      );
      return sendJson(res, 201, { success: true, lead: normalizeLeadRow(created) });
    }

    // 8. Excel Import (with validation & duplicate detection)
    if (method === "POST" && urlPath === "/api/crm-leads/excel/import") {
      const body = await readBody(req, 6 * 1024 * 1024);
      const b64 = String(body?.fileBase64 || "").trim();
      const mode = String(body?.mode || "preview").toLowerCase();
      if (!b64) return deny(res, 400, "Excel file data is required.");
      const buf = Buffer.from(b64.includes(",") ? b64.split(",").pop() : b64, "base64");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.getWorksheet("LEAD_IMPORT") || wb.worksheets[0];
      if (!ws) return deny(res, 400, "No worksheet found in uploaded Excel file.");

      const mapHeader = (h) => {
        const k = cleanStr(h, 80).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (/businessname|companyname/.test(k)) return "business_name";
        if (/contactperson|contactname/.test(k)) return "contact_person_name";
        if (/designation/.test(k)) return "designation";
        if (/mobile|phone|contactnumber/.test(k)) return "mobile_number";
        if (/email/.test(k)) return "email";
        if (/sourceref/.test(k)) return "source_reference";
        if (/leadsource|source/.test(k)) return "lead_source";
        if (/address/.test(k)) return "address";
        if (/service/.test(k)) return "interested_service";
        if (/executive|assigned/.test(k)) return "assigned_executive";
        if (/status/.test(k)) return "lead_status";
        if (/remark/.test(k)) return "initial_remarks";
        return "";
      };

      const colMap = {};
      ws.getRow(1).eachCell((cell, col) => {
        const k = mapHeader(cell.text || cell.value);
        if (k) colMap[col] = k;
      });
      if (!Object.keys(colMap).length) {
        return deny(res, 400, "Unrecognized headers. Download the CRM Lead Template first.");
      }

      const ds = await loadCompanyDataset(pool, cid, dbActive);
      const validRows = [];
      const errors = [];
      const seenPool = [...ds.leads];

      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const item = {};
        let hasAny = false;
        Object.entries(colMap).forEach(([col, key]) => {
          const v = cleanStr(row.getCell(Number(col)).text || row.getCell(Number(col)).value, key === "address" || key === "initial_remarks" ? 1000 : 240);
          if (v) hasAny = true;
          item[key] = v;
        });
        if (!hasAny) return;
        if (!item.business_name && !item.contact_person_name && !item.mobile_number && !item.email) {
          errors.push({ row: rowNum, message: "Provide at least Business Name, Contact Person, Mobile, or Email." });
          return;
        }
        if (item.email && !normEmail(item.email)) {
          errors.push({ row: rowNum, message: `Invalid email address "${item.email}".` });
          return;
        }
        const dups = getDuplicateMatches(item, seenPool);
        if (dups.length) {
          errors.push({ row: rowNum, message: `Possible duplicate (${dups[0].matched_on.join(" + ")}) with ${dups[0].lead_code || dups[0].business_name}` });
          return;
        }
        validRows.push({ row: rowNum, ...item });
        seenPool.push({ lead_id: -rowNum, company_name: item.business_name, contact_number: item.mobile_number, email: item.email, lead_code: `ROW-${rowNum}` });
      });

      if (mode !== "commit") {
        return sendJson(res, 200, {
          success: true,
          mode: "preview",
          totalRows: validRows.length + errors.length,
          validCount: validRows.length,
          errorCount: errors.length,
          validRows: validRows.slice(0, 200),
          errors
        });
      }

      let inserted = 0;
      const nowIso = new Date().toISOString();
      for (const r of validRows) {
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const leadId = ++st.seq.lead;
          const row = {
            lead_id: leadId,
            company_id: cid,
            lead_code: makeLeadCode(leadId),
            lead_source: r.lead_source || "",
            source_reference: r.source_reference || "",
            company_name: r.business_name || "",
            contact_person_name: r.contact_person_name || "",
            designation: r.designation || "",
            contact_number: r.mobile_number || "",
            email: r.email || "",
            address: r.address || "",
            interested_service: r.interested_service || "",
            assigned_executive: r.assigned_executive || meName,
            assigned_executive_id: meId,
            lead_stage: "New Lead",
            lead_status: "Active",
            initial_remarks: r.initial_remarks || "",
            created_by: meName,
            created_at: nowIso,
            updated_at: nowIso
          };
          st.leads.unshift(row);
          if (row.contact_person_name) {
            st.contacts.push({
              contact_id: ++st.seq.contact,
              company_id: cid,
              lead_id: leadId,
              contact_name: row.contact_person_name,
              designation: row.designation,
              mobile_number: row.contact_number,
              email: row.email,
              is_primary: true,
              is_decision_maker: false,
              created_by: meName,
              created_at: nowIso,
              updated_at: nowIso
            });
          }
          inserted++;
        } else {
          const seqRes = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(lead_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.leads WHERE company_id=$1`, [cid]);
          const leadCode = makeLeadCode(Number(seqRes.rows[0]?.n || 1));
          const ins = await pool.query(
            `INSERT INTO public.leads (
              company_id, lead_code, lead_source, source_reference, company_name,
              contact_person_name, designation, contact_number, email, address,
              interested_service, assigned_executive, assigned_executive_id,
              lead_stage, lead_status, initial_remarks, entry_method, created_by, created_by_user_id, updated_by
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'New Lead','Active',$14,'excel_v3',$15,$16,$15)
            RETURNING lead_id`,
            [cid, leadCode, r.lead_source || "", r.source_reference || "", r.business_name || "", r.contact_person_name || "", r.designation || "", r.mobile_number || "", r.email || "", r.address || "", r.interested_service || "", r.assigned_executive || meName, meId, r.initial_remarks || "", meName, meId]
          );
          if (r.contact_person_name) {
            await pool.query(
              `INSERT INTO public.crm_lead_contacts (company_id, lead_id, contact_name, designation, mobile_number, email, is_primary, created_by)
               VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7)`,
              [cid, ins.rows[0].lead_id, r.contact_person_name, r.designation || "", r.mobile_number || "", r.email || "", meName]
            );
          }
          inserted++;
        }
      }
      return sendJson(res, 200, { success: true, mode: "commit", inserted, errorCount: errors.length, errors });
    }

    // Requirement attachment download
    const reqAttMatch = urlPath.match(/^\/api\/crm-leads\/(\d+)\/requirements\/attachment$/);
    if (method === "GET" && reqAttMatch) {
      const rLeadId = Number(reqAttMatch[1]);
      let row = null;
      if (!dbActive) {
        row = getMemoryStore(cid).requirements.find((r) => Number(r.lead_id) === rLeadId) || null;
      } else {
        const rr = await pool.query(`SELECT attachment_name, attachment_mime, attachment_data FROM public.crm_lead_requirements WHERE company_id=$1 AND lead_id=$2 LIMIT 1`, [cid, rLeadId]);
        row = rr.rows?.[0] || null;
      }
      if (!row || !row.attachment_data) return deny(res, 404, "REQUIREMENT ATTACHMENT NOT FOUND");
      const buf = Buffer.from(row.attachment_data, "base64");
      res.writeHead(200, {
        "Content-Type": ALLOWED_ATTACHMENT_MIMES.has(row.attachment_mime) ? row.attachment_mime : "application/octet-stream",
        "Content-Disposition": `attachment; filename="${String(row.attachment_name || "requirement").replace(/[^\w.\-]/g, "_")}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    }

    // Lead-scoped routes
    const leadMatch = urlPath.match(/^\/api\/crm-leads\/(\d+)(?:\/([^/]+))?(?:\/(\d+))?(?:\/([^/]+))?$/);
    if (!leadMatch) return deny(res, 404, "CRM LEAD ENDPOINT NOT FOUND");

    const leadId = Number(leadMatch[1]);
    const section = leadMatch[2] || "";
    const subId = leadMatch[3] ? Number(leadMatch[3]) : 0;
    const subAction = leadMatch[4] || "";

    const getLeadRow = async () => {
      if (!dbActive) return getMemoryStore(cid).leads.find((l) => Number(l.lead_id) === leadId) || null;
      const r = await pool.query(`SELECT * FROM public.leads WHERE company_id=$1 AND lead_id=$2 LIMIT 1`, [cid, leadId]);
      return r.rows?.[0] || null;
    };

    const existingLead = await getLeadRow();
    if (!existingLead) return deny(res, 404, "LEAD NOT FOUND");

    // 9. GET /api/crm-leads/:id (Full workspace detail)
    if (method === "GET" && !section) {
      let contacts = [], actions = [], activities = [], verifications = [], requirement = null, stageHistory = [];
      if (!dbActive) {
        const st = getMemoryStore(cid);
        contacts = st.contacts.filter((c) => Number(c.lead_id) === leadId);
        actions = st.actions.filter((a) => Number(a.lead_id) === leadId);
        activities = st.activities.filter((a) => Number(a.lead_id) === leadId).map(({ attachment_data, ...rest }) => ({ ...rest, has_attachment: Boolean(attachment_data) }));
        verifications = st.verifications.filter((v) => Number(v.lead_id) === leadId).map(({ evidence_data, ...rest }) => ({ ...rest, has_evidence: Boolean(evidence_data) }));
        const reqRow = st.requirements.find((r) => Number(r.lead_id) === leadId) || null;
        if (reqRow) { const { attachment_data, ...rest } = reqRow; requirement = { ...rest, has_attachment: Boolean(attachment_data) }; }
        stageHistory = st.stageHistory.filter((h) => Number(h.lead_id) === leadId);
      } else {
        const [cR, aR, hR, vR, rqR, shR] = await Promise.all([
          pool.query(`SELECT * FROM public.crm_lead_contacts WHERE company_id=$1 AND lead_id=$2 ORDER BY is_primary DESC, contact_id ASC`, [cid, leadId]),
          pool.query(`SELECT * FROM public.crm_lead_actions WHERE company_id=$1 AND lead_id=$2 ORDER BY planned_at ASC NULLS LAST, action_id DESC`, [cid, leadId]),
          pool.query(`SELECT activity_id, activity_code, lead_id, related_action_id, activity_type, actual_at, performed_by, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, (COALESCE(attachment_data,'') <> '') AS has_attachment, remarks, created_at FROM public.crm_lead_activities WHERE company_id=$1 AND lead_id=$2 ORDER BY actual_at DESC, activity_id DESC`, [cid, leadId]),
          pool.query(`SELECT verification_id, lead_id, address_type, complete_address, country, state, district, city, pin_code, contact_person, verification_method, verification_status, verification_date, verified_by, evidence_name, evidence_mime, (COALESCE(evidence_data,'') <> '') AS has_evidence, observations, created_at, updated_at FROM public.crm_lead_verifications WHERE company_id=$1 AND lead_id=$2 ORDER BY verification_id DESC`, [cid, leadId]),
          pool.query(`SELECT requirement_id, lead_id, nature_of_business, interested_service, requirement_description, estimated_volume, frequency, expected_start_date, decision_maker, commercial_expectations, special_requirements, service_details, attachment_name, attachment_mime, (COALESCE(attachment_data,'') <> '') AS has_attachment, qualification_status, updated_by, created_at, updated_at FROM public.crm_lead_requirements WHERE company_id=$1 AND lead_id=$2 LIMIT 1`, [cid, leadId]),
          pool.query(`SELECT * FROM public.crm_lead_stage_history WHERE company_id=$1 AND lead_id=$2 ORDER BY changed_at DESC, history_id DESC`, [cid, leadId])
        ]);
        contacts = cR.rows || [];
        actions = aR.rows || [];
        activities = hR.rows || [];
        verifications = vR.rows || [];
        requirement = rqR.rows?.[0] || null;
        stageHistory = shR.rows || [];
      }
      const nowMs = Date.now();
      return sendJson(res, 200, {
        success: true,
        lead: normalizeLeadRow(existingLead, actions, activities, verifications, requirement),
        contacts,
        actions: actions.map((a) => ({ ...a, effective_status: computeActionEffectiveStatus(a, nowMs) })),
        activities,
        verifications: verifications.map(normalizeVerificationComputed),
        requirement,
        stageHistory
      });
    }

    // 10. PUT /api/crm-leads/:id (Update Lead Info)
    if (method === "PUT" && !section) {
      const b = await readBody(req, 512 * 1024);
      const businessName = cleanStr(b.business_name ?? existingLead.company_name, 240);
      const contactPerson = cleanStr(b.contact_person_name ?? existingLead.contact_person_name, 180);
      const mobile = cleanStr(b.mobile_number ?? existingLead.contact_number, 60);
      const email = cleanStr(b.email ?? existingLead.email, 180);
      if (!businessName && !contactPerson && !mobile && !email) {
        return deny(res, 400, "Lead must retain at least one identifiable field.");
      }
      if (email && !normEmail(email)) return deny(res, 400, "Invalid email address.");
      const fields = {
        source_id: b.source_id !== undefined ? (Number(b.source_id) > 0 ? Number(b.source_id) : null) : existingLead.source_id,
        lead_source: cleanStr(b.lead_source ?? existingLead.lead_source, 120),
        source_reference: cleanStr(b.source_reference ?? existingLead.source_reference, 180),
        company_name: businessName,
        contact_person_name: contactPerson,
        designation: cleanStr(b.designation ?? existingLead.designation, 140),
        contact_number: mobile,
        email,
        address: cleanText(b.address ?? existingLead.address, 1500),
        interested_service: cleanStr(b.interested_service ?? existingLead.interested_service, 160),
        assigned_executive: cleanStr(b.assigned_executive ?? existingLead.assigned_executive, 140),
        assigned_executive_id: b.assigned_executive_id !== undefined ? (Number(b.assigned_executive_id) > 0 ? Number(b.assigned_executive_id) : null) : existingLead.assigned_executive_id,
        lead_status: cleanStr(b.lead_status ?? existingLead.lead_status, 40) || "Active",
        initial_remarks: cleanText(b.initial_remarks ?? existingLead.initial_remarks, 2000)
      };
      if (!dbActive) {
        Object.assign(existingLead, fields, { updated_at: new Date().toISOString() });
        return sendJson(res, 200, { success: true, lead: normalizeLeadRow(existingLead) });
      }
      const r = await pool.query(
        `UPDATE public.leads SET
          source_id=$1, lead_source=$2, source_reference=$3, company_name=$4, contact_person_name=$5,
          designation=$6, contact_number=$7, email=$8, address=$9, interested_service=$10,
          assigned_executive=$11, assigned_executive_id=$12, lead_status=$13, initial_remarks=$14,
          updated_by=$15, updated_at=NOW()
         WHERE company_id=$16 AND lead_id=$17 RETURNING *`,
        [fields.source_id, fields.lead_source, fields.source_reference, fields.company_name, fields.contact_person_name, fields.designation, fields.contact_number, fields.email, fields.address, fields.interested_service, fields.assigned_executive, fields.assigned_executive_id, fields.lead_status, fields.initial_remarks, meName, cid, leadId]
      );
      return sendJson(res, 200, { success: true, lead: normalizeLeadRow(r.rows[0]) });
    }

    // 11. Stage transition
    if (method === "POST" && section === "stage") {
      const b = await readBody(req, 256 * 1024);
      const nextStage = cleanStr(b.stage, 60);
      if (!ALL_STAGES.includes(nextStage)) return deny(res, 400, "Invalid lead stage.");
      const reason = cleanStr(b.reason, 200);
      const remarks = cleanText(b.remarks, 1500);
      if (REASON_REQUIRED_STAGES.has(nextStage) && !reason && !remarks) {
        return deny(res, 400, `Reason or remarks required to move lead to "${nextStage}".`);
      }
      const fromStage = existingLead.lead_stage || "New Lead";
      if (!dbActive) {
        const st = getMemoryStore(cid);
        existingLead.lead_stage = nextStage;
        existingLead.stage_reason = reason;
        existingLead.stage_remarks = remarks;
        existingLead.updated_at = new Date().toISOString();
        st.stageHistory.unshift({
          history_id: ++st.seq.history,
          company_id: cid,
          lead_id: leadId,
          from_stage: fromStage,
          to_stage: nextStage,
          reason,
          remarks,
          changed_by: meName,
          changed_at: new Date().toISOString()
        });
        return sendJson(res, 200, { success: true, lead: normalizeLeadRow(existingLead) });
      }
      const r = await pool.query(
        `UPDATE public.leads SET lead_stage=$1, stage_reason=$2, stage_remarks=$3, updated_by=$4, updated_at=NOW() WHERE company_id=$5 AND lead_id=$6 RETURNING *`,
        [nextStage, reason, remarks, meName, cid, leadId]
      );
      await pool.query(
        `INSERT INTO public.crm_lead_stage_history (company_id, lead_id, from_stage, to_stage, reason, remarks, changed_by, changed_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [cid, leadId, fromStage, nextStage, reason, remarks, meName, meId]
      );
      return sendJson(res, 200, { success: true, lead: normalizeLeadRow(r.rows[0]) });
    }

    // 12. Contact Persons CRUD
    if (section === "contacts") {
      if (method === "POST" && !subId) {
        const b = await readBody(req, 256 * 1024);
        const name = cleanStr(b.contact_name, 180);
        if (!name) return deny(res, 400, "Contact Person Name is required.");
        const row = {
          contact_name: name,
          designation: cleanStr(b.designation, 140),
          department: cleanStr(b.department, 140),
          mobile_number: cleanStr(b.mobile_number, 60),
          alternate_phone: cleanStr(b.alternate_phone, 60),
          email: cleanStr(b.email, 180),
          is_primary: Boolean(b.is_primary),
          is_decision_maker: Boolean(b.is_decision_maker),
          remarks: cleanText(b.remarks, 1000)
        };
        if (!dbActive) {
          const st = getMemoryStore(cid);
          if (row.is_primary) st.contacts.filter((c) => c.lead_id === leadId).forEach((c) => { c.is_primary = false; });
          const created = { contact_id: ++st.seq.contact, company_id: cid, lead_id: leadId, ...row, created_by: meName, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
          st.contacts.push(created);
          return sendJson(res, 201, { success: true, contact: created });
        }
        if (row.is_primary) await pool.query(`UPDATE public.crm_lead_contacts SET is_primary=FALSE WHERE company_id=$1 AND lead_id=$2`, [cid, leadId]);
        const r = await pool.query(
          `INSERT INTO public.crm_lead_contacts (company_id, lead_id, contact_name, designation, department, mobile_number, alternate_phone, email, is_primary, is_decision_maker, remarks, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [cid, leadId, row.contact_name, row.designation, row.department, row.mobile_number, row.alternate_phone, row.email, row.is_primary, row.is_decision_maker, row.remarks, meName]
        );
        return sendJson(res, 201, { success: true, contact: r.rows[0] });
      }
      if (method === "DELETE" && subId) {
        if (!dbActive) {
          const st = getMemoryStore(cid);
          st.contacts = st.contacts.filter((c) => !(Number(c.lead_id) === leadId && Number(c.contact_id) === subId));
          return sendJson(res, 200, { success: true });
        }
        await pool.query(`DELETE FROM public.crm_lead_contacts WHERE company_id=$1 AND lead_id=$2 AND contact_id=$3`, [cid, leadId, subId]);
        return sendJson(res, 200, { success: true });
      }
    }

    // 13. Planned Actions (Create, Complete, Reschedule, Cancel)
    if (section === "actions") {
      if (method === "POST" && !subId) {
        const b = await readBody(req, 256 * 1024);
        const actionType = ACTION_TYPES.includes(b.action_type) ? b.action_type : "Follow-up";
        const plannedAt = toIsoOrNull(b.planned_at);
        const priority = ACTION_PRIORITIES.includes(b.priority) ? b.priority : "Medium";
        const status = ACTION_STATUSES.includes(b.action_status) ? b.action_status : "Pending";
        const row = {
          action_type: actionType,
          planned_at: plannedAt,
          description: cleanText(b.description, 1500),
          assigned_person: cleanStr(b.assigned_person, 140) || existingLead.assigned_executive || meName,
          assigned_user_id: Number(b.assigned_user_id) > 0 ? Number(b.assigned_user_id) : meId,
          priority,
          action_status: status,
          reminder_at: toIsoOrNull(b.reminder_at),
          remarks: cleanText(b.remarks, 1500),
          rescheduled_from_id: Number(b.rescheduled_from_id) > 0 ? Number(b.rescheduled_from_id) : null
        };
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const id = ++st.seq.action;
          const created = { action_id: id, action_code: `ACT-${String(id).padStart(6, "0")}`, company_id: cid, lead_id: leadId, ...row, created_by: meName, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
          st.actions.push(created);
          return sendJson(res, 201, { success: true, action: { ...created, effective_status: computeActionEffectiveStatus(created) } });
        }
        const seq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(action_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_actions WHERE company_id=$1`, [cid]);
        const code = `ACT-${String(Number(seq.rows[0]?.n || 1)).padStart(6, "0")}`;
        const r = await pool.query(
          `INSERT INTO public.crm_lead_actions (action_code, company_id, lead_id, action_type, planned_at, description, assigned_person, assigned_user_id, priority, action_status, reminder_at, remarks, rescheduled_from_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
          [code, cid, leadId, row.action_type, row.planned_at, row.description, row.assigned_person, row.assigned_user_id, row.priority, row.action_status, row.reminder_at, row.remarks, row.rescheduled_from_id, meName]
        );
        return sendJson(res, 201, { success: true, action: { ...r.rows[0], effective_status: computeActionEffectiveStatus(r.rows[0]) } });
      }

      if (method === "POST" && subId && subAction === "complete") {
        const b = await readBody(req, 3 * 1024 * 1024);
        const outcome = cleanStr(b.activity_outcome || "Completed", 100);
        const interest = INTEREST_LEVELS.includes(b.customer_interest) ? b.customer_interest : "Not Assessed";
        const discussion = cleanText(b.discussion_details, 3000);
        const newInfo = cleanText(b.new_info_received, 2000);
        const nextActDesc = cleanText(b.next_action, 500);
        const nextFollowAt = toIsoOrNull(b.next_followup_date);
        const contactPerson = cleanStr(b.contact_person || existingLead.contact_person_name, 180);
        const remarks = cleanText(b.remarks, 1500);
        const att = sanitizeAttachment(b.attachment);
        const nowIso = new Date().toISOString();

        if (!dbActive) {
          const st = getMemoryStore(cid);
          const act = st.actions.find((a) => Number(a.lead_id) === leadId && Number(a.action_id) === subId);
          if (!act) return deny(res, 404, "ACTION NOT FOUND");
          act.action_status = "Completed";
          act.completed_at = nowIso;
          act.completed_by = meName;
          act.updated_at = nowIso;
          const hid = ++st.seq.activity;
          const hist = {
            activity_id: hid, activity_code: `HIST-${String(hid).padStart(6, "0")}`, company_id: cid, lead_id: leadId,
            related_action_id: subId, activity_type: act.action_type, actual_at: toIsoOrNull(b.actual_at) || nowIso,
            performed_by: meName, performed_by_user_id: meId, contact_person: contactPerson, activity_outcome: outcome,
            customer_interest: interest, discussion_details: discussion, new_info_received: newInfo,
            next_action: nextActDesc, next_followup_date: nextFollowAt,
            attachment_name: att.name, attachment_mime: att.mime, attachment_data: att.data, remarks, created_at: nowIso
          };
          st.activities.unshift(hist);
          let nextActionCreated = null;
          if (b.create_next_action && (nextActDesc || nextFollowAt)) {
            const nid = ++st.seq.action;
            nextActionCreated = {
              action_id: nid, action_code: `ACT-${String(nid).padStart(6, "0")}`, company_id: cid, lead_id: leadId,
              action_type: ACTION_TYPES.includes(b.next_action_type) ? b.next_action_type : "Follow-up",
              planned_at: nextFollowAt, description: nextActDesc, assigned_person: act.assigned_person || meName,
              priority: act.priority || "Medium", action_status: "Pending", remarks: "", created_by: meName, created_at: nowIso, updated_at: nowIso
            };
            st.actions.push(nextActionCreated);
          }
          return sendJson(res, 200, { success: true, action: act, activity: { ...hist, attachment_data: undefined, has_attachment: Boolean(att.data) }, nextAction: nextActionCreated });
        }

        const actRes = await pool.query(
          `UPDATE public.crm_lead_actions SET action_status='Completed', completed_at=NOW(), completed_by=$1, updated_at=NOW()
           WHERE company_id=$2 AND lead_id=$3 AND action_id=$4 RETURNING *`,
          [meName, cid, leadId, subId]
        );
        if (!actRes.rowCount) return deny(res, 404, "ACTION NOT FOUND");
        const act = actRes.rows[0];
        const hSeq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(activity_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_activities WHERE company_id=$1`, [cid]);
        const hCode = `HIST-${String(Number(hSeq.rows[0]?.n || 1)).padStart(6, "0")}`;
        const hIns = await pool.query(
          `INSERT INTO public.crm_lead_activities (activity_code, company_id, lead_id, related_action_id, activity_type, actual_at, performed_by, performed_by_user_id, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, attachment_data, remarks)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING activity_id, activity_code, lead_id, related_action_id, activity_type, actual_at, performed_by, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, (COALESCE(attachment_data,'') <> '') AS has_attachment, remarks, created_at`,
          [hCode, cid, leadId, subId, act.action_type, toIsoOrNull(b.actual_at) || nowIso, meName, meId, contactPerson, outcome, interest, discussion, newInfo, nextActDesc, nextFollowAt, att.name, att.mime, att.data, remarks]
        );
        let nextActionCreated = null;
        if (b.create_next_action && (nextActDesc || nextFollowAt)) {
          const nSeq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(action_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_actions WHERE company_id=$1`, [cid]);
          const nCode = `ACT-${String(Number(nSeq.rows[0]?.n || 1)).padStart(6, "0")}`;
          const nIns = await pool.query(
            `INSERT INTO public.crm_lead_actions (action_code, company_id, lead_id, action_type, planned_at, description, assigned_person, assigned_user_id, priority, action_status, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Pending',$10) RETURNING *`,
            [nCode, cid, leadId, ACTION_TYPES.includes(b.next_action_type) ? b.next_action_type : "Follow-up", nextFollowAt, nextActDesc, act.assigned_person || meName, act.assigned_user_id || meId, act.priority || "Medium", meName]
          );
          nextActionCreated = nIns.rows[0];
        }
        return sendJson(res, 200, { success: true, action: act, activity: hIns.rows[0], nextAction: nextActionCreated });
      }

      if (method === "POST" && subId && subAction === "reschedule") {
        const b = await readBody(req, 256 * 1024);
        const nextDt = toIsoOrNull(b.planned_at);
        if (!nextDt) return deny(res, 400, "New planned date & time is required to reschedule.");
        const remarks = cleanText(b.remarks, 1500);
        const nowIso = new Date().toISOString();
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const act = st.actions.find((a) => Number(a.lead_id) === leadId && Number(a.action_id) === subId);
          if (!act) return deny(res, 404, "ACTION NOT FOUND");
          act.action_status = "Rescheduled";
          act.rescheduled_to_at = nextDt;
          act.updated_at = nowIso;
          const nid = ++st.seq.action;
          const nextAct = {
            action_id: nid, action_code: `ACT-${String(nid).padStart(6, "0")}`, company_id: cid, lead_id: leadId,
            action_type: act.action_type, planned_at: nextDt, description: cleanText(b.description || act.description, 1500),
            assigned_person: act.assigned_person, priority: act.priority, action_status: "Pending",
            remarks, rescheduled_from_id: subId, created_by: meName, created_at: nowIso, updated_at: nowIso
          };
          st.actions.push(nextAct);
          return sendJson(res, 200, { success: true, action: act, nextAction: nextAct });
        }
        const actRes = await pool.query(
          `UPDATE public.crm_lead_actions SET action_status='Rescheduled', rescheduled_to_at=$1, updated_at=NOW()
           WHERE company_id=$2 AND lead_id=$3 AND action_id=$4 RETURNING *`,
          [nextDt, cid, leadId, subId]
        );
        if (!actRes.rowCount) return deny(res, 404, "ACTION NOT FOUND");
        const act = actRes.rows[0];
        const nSeq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(action_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_actions WHERE company_id=$1`, [cid]);
        const nCode = `ACT-${String(Number(nSeq.rows[0]?.n || 1)).padStart(6, "0")}`;
        const nIns = await pool.query(
          `INSERT INTO public.crm_lead_actions (action_code, company_id, lead_id, action_type, planned_at, description, assigned_person, assigned_user_id, priority, action_status, remarks, rescheduled_from_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Pending',$10,$11,$12) RETURNING *`,
          [nCode, cid, leadId, act.action_type, nextDt, cleanText(b.description || act.description, 1500), act.assigned_person, act.assigned_user_id, act.priority, remarks, subId, meName]
        );
        return sendJson(res, 200, { success: true, action: act, nextAction: nIns.rows[0] });
      }

      if (method === "POST" && subId && subAction === "cancel") {
        const b = await readBody(req, 256 * 1024);
        const reason = cleanText(b.reason || b.remarks, 1000);
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const act = st.actions.find((a) => Number(a.lead_id) === leadId && Number(a.action_id) === subId);
          if (!act) return deny(res, 404, "ACTION NOT FOUND");
          act.action_status = "Cancelled";
          act.cancel_reason = reason;
          act.updated_at = new Date().toISOString();
          return sendJson(res, 200, { success: true, action: act });
        }
        const r = await pool.query(
          `UPDATE public.crm_lead_actions SET action_status='Cancelled', cancel_reason=$1, updated_at=NOW()
           WHERE company_id=$2 AND lead_id=$3 AND action_id=$4 RETURNING *`,
          [reason, cid, leadId, subId]
        );
        return r.rowCount ? sendJson(res, 200, { success: true, action: r.rows[0] }) : deny(res, 404, "ACTION NOT FOUND");
      }
    }

    // 14. Activity History (APPEND-ONLY — never overwritten!)
    if (section === "activities") {
      if (method === "GET" && subId && subAction === "attachment") {
        let row = null;
        if (!dbActive) {
          row = getMemoryStore(cid).activities.find((a) => Number(a.lead_id) === leadId && Number(a.activity_id) === subId) || null;
        } else {
          const r = await pool.query(`SELECT attachment_name, attachment_mime, attachment_data FROM public.crm_lead_activities WHERE company_id=$1 AND lead_id=$2 AND activity_id=$3 LIMIT 1`, [cid, leadId, subId]);
          row = r.rows?.[0] || null;
        }
        if (!row || !row.attachment_data) return deny(res, 404, "ATTACHMENT NOT FOUND");
        const buf = Buffer.from(row.attachment_data, "base64");
        res.writeHead(200, {
          "Content-Type": ALLOWED_ATTACHMENT_MIMES.has(row.attachment_mime) ? row.attachment_mime : "application/octet-stream",
          "Content-Disposition": `attachment; filename="${String(row.attachment_name || "attachment").replace(/[^\w.\-]/g, "_")}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store"
        });
        res.end(buf);
        return true;
      }

      if (method === "POST" && !subId) {
        const b = await readBody(req, 3 * 1024 * 1024);
        const activityType = ACTION_TYPES.includes(b.activity_type) ? b.activity_type : "Phone Call";
        const outcome = cleanStr(b.activity_outcome, 100);
        if (!outcome) return deny(res, 400, "Activity Outcome is required.");
        const interest = INTEREST_LEVELS.includes(b.customer_interest) ? b.customer_interest : "Not Assessed";
        const actualAt = toIsoOrNull(b.actual_at) || new Date().toISOString();
        const att = sanitizeAttachment(b.attachment);
        const row = {
          related_action_id: Number(b.related_action_id) > 0 ? Number(b.related_action_id) : null,
          activity_type: activityType,
          actual_at: actualAt,
          performed_by: cleanStr(b.performed_by, 120) || meName,
          performed_by_user_id: meId,
          contact_person: cleanStr(b.contact_person || existingLead.contact_person_name, 180),
          activity_outcome: outcome,
          customer_interest: interest,
          discussion_details: cleanText(b.discussion_details, 3000),
          new_info_received: cleanText(b.new_info_received, 2000),
          next_action: cleanText(b.next_action, 500),
          next_followup_date: toIsoOrNull(b.next_followup_date),
          attachment_name: att.name,
          attachment_mime: att.mime,
          attachment_data: att.data,
          remarks: cleanText(b.remarks, 1500)
        };
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const id = ++st.seq.activity;
          const created = { activity_id: id, activity_code: `HIST-${String(id).padStart(6, "0")}`, company_id: cid, lead_id: leadId, ...row, created_at: new Date().toISOString() };
          st.activities.unshift(created);
          if (b.create_next_action && (row.next_action || row.next_followup_date)) {
            const nid = ++st.seq.action;
            st.actions.push({
              action_id: nid, action_code: `ACT-${String(nid).padStart(6, "0")}`, company_id: cid, lead_id: leadId,
              action_type: ACTION_TYPES.includes(b.next_action_type) ? b.next_action_type : "Follow-up",
              planned_at: row.next_followup_date, description: row.next_action, assigned_person: existingLead.assigned_executive || meName,
              priority: "Medium", action_status: "Pending", remarks: "", created_by: meName, created_at: new Date().toISOString(), updated_at: new Date().toISOString()
            });
          }
          const { attachment_data, ...safe } = created;
          return sendJson(res, 201, { success: true, activity: { ...safe, has_attachment: Boolean(attachment_data) } });
        }
        const hSeq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(activity_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_activities WHERE company_id=$1`, [cid]);
        const hCode = `HIST-${String(Number(hSeq.rows[0]?.n || 1)).padStart(6, "0")}`;
        const ins = await pool.query(
          `INSERT INTO public.crm_lead_activities (activity_code, company_id, lead_id, related_action_id, activity_type, actual_at, performed_by, performed_by_user_id, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, attachment_data, remarks)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
           RETURNING activity_id, activity_code, lead_id, related_action_id, activity_type, actual_at, performed_by, contact_person, activity_outcome, customer_interest, discussion_details, new_info_received, next_action, next_followup_date, attachment_name, attachment_mime, (COALESCE(attachment_data,'') <> '') AS has_attachment, remarks, created_at`,
          [hCode, cid, leadId, row.related_action_id, row.activity_type, row.actual_at, row.performed_by, row.performed_by_user_id, row.contact_person, row.activity_outcome, row.customer_interest, row.discussion_details, row.new_info_received, row.next_action, row.next_followup_date, row.attachment_name, row.attachment_mime, row.attachment_data, row.remarks]
        );
        if (b.create_next_action && (row.next_action || row.next_followup_date)) {
          const nSeq = await pool.query(`SELECT COALESCE(MAX(NULLIF((regexp_match(action_code,'([0-9]+)$'))[1],'')::bigint),0) + 1 AS n FROM public.crm_lead_actions WHERE company_id=$1`, [cid]);
          const nCode = `ACT-${String(Number(nSeq.rows[0]?.n || 1)).padStart(6, "0")}`;
          await pool.query(
            `INSERT INTO public.crm_lead_actions (action_code, company_id, lead_id, action_type, planned_at, description, assigned_person, assigned_user_id, priority, action_status, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Medium','Pending',$9)`,
            [nCode, cid, leadId, ACTION_TYPES.includes(b.next_action_type) ? b.next_action_type : "Follow-up", row.next_followup_date, row.next_action, existingLead.assigned_executive || meName, existingLead.assigned_executive_id || meId, meName]
          );
        }
        return sendJson(res, 201, { success: true, activity: ins.rows[0] });
      }
    }

    // 15. Business & Address Verification (multiple addresses; phone confirmation != physically verified)
    if (section === "verifications") {
      if (method === "GET" && subId && subAction === "evidence") {
        let row = null;
        if (!dbActive) {
          row = getMemoryStore(cid).verifications.find((v) => Number(v.lead_id) === leadId && Number(v.verification_id) === subId) || null;
        } else {
          const r = await pool.query(`SELECT evidence_name, evidence_mime, evidence_data FROM public.crm_lead_verifications WHERE company_id=$1 AND lead_id=$2 AND verification_id=$3 LIMIT 1`, [cid, leadId, subId]);
          row = r.rows?.[0] || null;
        }
        if (!row || !row.evidence_data) return deny(res, 404, "EVIDENCE FILE NOT FOUND");
        const buf = Buffer.from(row.evidence_data, "base64");
        res.writeHead(200, {
          "Content-Type": ALLOWED_ATTACHMENT_MIMES.has(row.evidence_mime) ? row.evidence_mime : "application/octet-stream",
          "Content-Disposition": `attachment; filename="${String(row.evidence_name || "evidence").replace(/[^\w.\-]/g, "_")}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store"
        });
        res.end(buf);
        return true;
      }

      if (method === "POST" && !subId) {
        const b = await readBody(req, 3 * 1024 * 1024);
        const addrType = ADDRESS_TYPES.includes(b.address_type) ? b.address_type : "Registered Office";
        const methodName = VERIFICATION_METHODS.includes(b.verification_method) ? b.verification_method : "Phone Confirmation";
        const status = VERIFICATION_STATUSES.includes(b.verification_status) ? b.verification_status : "Pending";
        const ev = sanitizeAttachment(b.evidence);
        const row = {
          address_type: addrType,
          complete_address: cleanText(b.complete_address, 1500),
          country: cleanStr(b.country || "India", 100),
          state: cleanStr(b.state, 120),
          district: cleanStr(b.district, 120),
          city: cleanStr(b.city, 120),
          pin_code: cleanStr(b.pin_code, 16),
          contact_person: cleanStr(b.contact_person || existingLead.contact_person_name, 180),
          verification_method: methodName,
          verification_status: status,
          verification_date: isValidIsoOrDateTime(b.verification_date) ? String(b.verification_date).slice(0, 10) : (status === "Verified" ? new Date().toISOString().slice(0, 10) : null),
          verified_by: cleanStr(b.verified_by, 120) || (status !== "Pending" ? meName : ""),
          verified_by_user_id: status !== "Pending" ? meId : null,
          evidence_name: ev.name,
          evidence_mime: ev.mime,
          evidence_data: ev.data,
          observations: cleanText(b.observations, 2000)
        };
        if (!row.complete_address && !row.city && !row.pin_code) {
          return deny(res, 400, "Enter an address, city, or PIN code.");
        }
        if (!dbActive) {
          const st = getMemoryStore(cid);
          const created = { verification_id: ++st.seq.verification, company_id: cid, lead_id: leadId, ...row, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
          st.verifications.unshift(created);
          const { evidence_data, ...safe } = created;
          return sendJson(res, 201, { success: true, verification: normalizeVerificationComputed({ ...safe, has_evidence: Boolean(evidence_data) }) });
        }
        const ins = await pool.query(
          `INSERT INTO public.crm_lead_verifications (company_id, lead_id, address_type, complete_address, country, state, district, city, pin_code, contact_person, verification_method, verification_status, verification_date, verified_by, verified_by_user_id, evidence_name, evidence_mime, evidence_data, observations)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
           RETURNING verification_id, lead_id, address_type, complete_address, country, state, district, city, pin_code, contact_person, verification_method, verification_status, verification_date, verified_by, evidence_name, evidence_mime, (COALESCE(evidence_data,'') <> '') AS has_evidence, observations, created_at, updated_at`,
          [cid, leadId, row.address_type, row.complete_address, row.country, row.state, row.district, row.city, row.pin_code, row.contact_person, row.verification_method, row.verification_status, row.verification_date, row.verified_by, row.verified_by_user_id, row.evidence_name, row.evidence_mime, row.evidence_data, row.observations]
        );
        return sendJson(res, 201, { success: true, verification: normalizeVerificationComputed(ins.rows[0]) });
      }

      if (method === "DELETE" && subId) {
        if (!dbActive) {
          const st = getMemoryStore(cid);
          st.verifications = st.verifications.filter((v) => !(Number(v.lead_id) === leadId && Number(v.verification_id) === subId));
          return sendJson(res, 200, { success: true });
        }
        await pool.query(`DELETE FROM public.crm_lead_verifications WHERE company_id=$1 AND lead_id=$2 AND verification_id=$3`, [cid, leadId, subId]);
        return sendJson(res, 200, { success: true });
      }
    }

    // 16. Customer Requirement Identification
    if (method === "PUT" && section === "requirements") {
      const b = await readBody(req, 3 * 1024 * 1024);
      const qStatus = QUALIFICATION_STATUSES.includes(b.qualification_status) ? b.qualification_status : "Pending";
      const serviceDetails = b.service_details && typeof b.service_details === "object" && !Array.isArray(b.service_details) ? b.service_details : {};
      const att = sanitizeAttachment(b.attachment);
      const row = {
        nature_of_business: cleanStr(b.nature_of_business, 200),
        interested_service: cleanStr(b.interested_service, 160),
        requirement_description: cleanText(b.requirement_description, 3000),
        estimated_volume: cleanStr(b.estimated_volume, 160),
        frequency: cleanStr(b.frequency, 120),
        expected_start_date: isValidIsoOrDateTime(b.expected_start_date) ? String(b.expected_start_date).slice(0, 10) : null,
        decision_maker: cleanStr(b.decision_maker, 180),
        commercial_expectations: cleanText(b.commercial_expectations, 2000),
        special_requirements: cleanText(b.special_requirements, 2000),
        service_details: serviceDetails,
        qualification_status: qStatus,
        updated_by: meName
      };
      if (!dbActive) {
        const st = getMemoryStore(cid);
        let existing = st.requirements.find((r) => Number(r.lead_id) === leadId);
        if (existing) {
          Object.assign(existing, row, att.data ? { attachment_name: att.name, attachment_mime: att.mime, attachment_data: att.data } : {}, { updated_at: new Date().toISOString() });
        } else {
          existing = { requirement_id: ++st.seq.requirement, company_id: cid, lead_id: leadId, ...row, attachment_name: att.name, attachment_mime: att.mime, attachment_data: att.data, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
          st.requirements.push(existing);
        }
        const { attachment_data, ...safe } = existing;
        return sendJson(res, 200, { success: true, requirement: { ...safe, has_attachment: Boolean(attachment_data) } });
      }
      const r = await pool.query(
        `INSERT INTO public.crm_lead_requirements (company_id, lead_id, nature_of_business, interested_service, requirement_description, estimated_volume, frequency, expected_start_date, decision_maker, commercial_expectations, special_requirements, service_details, attachment_name, attachment_mime, attachment_data, qualification_status, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17)
         ON CONFLICT (company_id, lead_id) DO UPDATE SET
           nature_of_business=EXCLUDED.nature_of_business,
           interested_service=EXCLUDED.interested_service,
           requirement_description=EXCLUDED.requirement_description,
           estimated_volume=EXCLUDED.estimated_volume,
           frequency=EXCLUDED.frequency,
           expected_start_date=EXCLUDED.expected_start_date,
           decision_maker=EXCLUDED.decision_maker,
           commercial_expectations=EXCLUDED.commercial_expectations,
           special_requirements=EXCLUDED.special_requirements,
           service_details=EXCLUDED.service_details,
           attachment_name=CASE WHEN EXCLUDED.attachment_data <> '' THEN EXCLUDED.attachment_name ELSE public.crm_lead_requirements.attachment_name END,
           attachment_mime=CASE WHEN EXCLUDED.attachment_data <> '' THEN EXCLUDED.attachment_mime ELSE public.crm_lead_requirements.attachment_mime END,
           attachment_data=CASE WHEN EXCLUDED.attachment_data <> '' THEN EXCLUDED.attachment_data ELSE public.crm_lead_requirements.attachment_data END,
           qualification_status=EXCLUDED.qualification_status,
           updated_by=EXCLUDED.updated_by,
           updated_at=NOW()
         RETURNING requirement_id, lead_id, nature_of_business, interested_service, requirement_description, estimated_volume, frequency, expected_start_date, decision_maker, commercial_expectations, special_requirements, service_details, attachment_name, attachment_mime, (COALESCE(attachment_data,'') <> '') AS has_attachment, qualification_status, updated_by, created_at, updated_at`,
        [cid, leadId, row.nature_of_business, row.interested_service, row.requirement_description, row.estimated_volume, row.frequency, row.expected_start_date, row.decision_maker, row.commercial_expectations, row.special_requirements, JSON.stringify(row.service_details), att.name, att.mime, att.data, row.qualification_status, row.updated_by]
      );
      return sendJson(res, 200, { success: true, requirement: r.rows[0] });
    }

    // 17. Approved Conversion -> Link to existing PRT-01 Party Master (no duplicate customer creation)
    if (method === "POST" && section === "convert") {
      if (existingLead.converted_party_id) {
        return sendJson(res, 200, {
          success: true,
          alreadyConverted: true,
          partyId: Number(existingLead.converted_party_id),
          partyCode: existingLead.converted_party_code || "",
          message: `Lead already linked to Party ${existingLead.converted_party_code}.`
        });
      }
      const b = await readBody(req, 256 * 1024);
      const legalName = cleanStr(b.legal_name || existingLead.company_name || existingLead.contact_person_name, 240);
      if (!legalName) return deny(res, 400, "Business Name or Legal Name is required to convert to PRT-01 Party Master.");
      const remarks = cleanText(b.remarks, 1500);
      const fromStage = existingLead.lead_stage || "Qualified";
      const nowIso = new Date().toISOString();

      if (!dbActive) {
        const st = getMemoryStore(cid);
        let party = st.parties.find((p) => normBizName(p.legal_name) === normBizName(legalName));
        let reused = true;
        if (!party) {
          reused = false;
          const pid = ++st.seq.party;
          party = { party_id: pid, party_code: `PTY-${String(pid).padStart(6, "0")}`, legal_name: legalName, primary_phone: existingLead.contact_number || "", primary_email: existingLead.email || "" };
          st.parties.push(party);
        }
        existingLead.converted_party_id = party.party_id;
        existingLead.converted_party_code = party.party_code;
        existingLead.converted_at = nowIso;
        existingLead.converted_by = meName;
        existingLead.lead_stage = "Customer Onboarding";
        st.stageHistory.unshift({
          history_id: ++st.seq.history,
          company_id: cid,
          lead_id: leadId,
          from_stage: fromStage,
          to_stage: "Customer Onboarding",
          reason: reused ? "Linked to Existing Party (PRT-01)" : "Converted to New Customer Party (PRT-01)",
          remarks,
          party_id: party.party_id,
          party_code: party.party_code,
          changed_by: meName,
          changed_at: nowIso
        });
        return sendJson(res, 200, { success: true, reused, partyId: party.party_id, partyCode: party.party_code, lead: normalizeLeadRow(existingLead) });
      }

      // PostgreSQL: check existing PRT-01 party first to avoid duplicates
      const dupParty = await pool.query(
        `SELECT party_id, party_code FROM public.party_master
         WHERE company_id=$1 AND (LOWER(TRIM(legal_name))=LOWER(TRIM($2))
           OR ($3 <> '' AND COALESCE(primary_phone,'')=$3)
           OR ($4 <> '' AND LOWER(COALESCE(primary_email,''))=LOWER($4)))
         LIMIT 1`,
        [cid, legalName, cleanStr(existingLead.contact_number, 30), cleanStr(existingLead.email, 180)]
      );

      let partyId, partyCode, reused = false;
      if (dupParty.rowCount) {
        partyId = Number(dupParty.rows[0].party_id);
        partyCode = dupParty.rows[0].party_code;
        reused = true;
      } else {
        const seqRes = await pool.query(
          `SELECT COALESCE(MAX(NULLIF((regexp_match(party_code,'([0-9]+)$'))[1],'')::bigint),0)+1 AS n FROM public.party_master WHERE company_id=$1 AND party_code LIKE 'PTY-%'`,
          [cid]
        );
        partyCode = `PTY-${String(Number(seqRes.rows[0]?.n || 1)).padStart(6, "0")}`;
        const pIns = await pool.query(
          `INSERT INTO public.party_master (company_id, party_code, legal_name, trade_name, primary_phone, primary_email, party_status, remarks, created_by_user_id, updated_by_user_id)
           VALUES ($1,$2,$3,$3,$4,$5,'Active',$6,$7,$7) RETURNING party_id`,
          [cid, partyCode, legalName, cleanStr(existingLead.contact_number, 30) || null, cleanStr(existingLead.email, 180) || null, `Converted from CRM Lead ${existingLead.lead_code}. ${remarks}`.trim(), meId]
        );
        partyId = Number(pIns.rows[0].party_id);
      }

      // Ensure CUSTOMER role on PRT-01 party
      await pool.query(
        `INSERT INTO public.party_roles (company_id, party_id, role_code, is_primary, is_active)
         VALUES ($1,$2,'CUSTOMER',TRUE,TRUE)
         ON CONFLICT (company_id, party_id, role_code) DO UPDATE SET is_active=TRUE`,
        [cid, partyId]
      );

      // Copy contacts & verified addresses only when creating a fresh party
      if (!reused) {
        const cRows = await pool.query(`SELECT * FROM public.crm_lead_contacts WHERE company_id=$1 AND lead_id=$2`, [cid, leadId]);
        for (const c of cRows.rows || []) {
          await pool.query(
            `INSERT INTO public.party_contacts (company_id, party_id, contact_name, designation, department, phone, alternate_phone, email, is_primary, remarks, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)`,
            [cid, partyId, c.contact_name, c.designation || null, c.department || null, c.mobile_number || null, c.alternate_phone || null, c.email || null, Boolean(c.is_primary), c.remarks || null]
          );
        }
        const vRows = await pool.query(`SELECT * FROM public.crm_lead_verifications WHERE company_id=$1 AND lead_id=$2 AND verification_status='Verified'`, [cid, leadId]);
        for (let i = 0; i < (vRows.rows || []).length; i++) {
          const v = vRows.rows[i];
          await pool.query(
            `INSERT INTO public.party_addresses (company_id, party_id, address_type, address_label, address_line1, city, district, state, pincode, country, is_primary, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE)`,
            [cid, partyId, v.address_type, `${v.address_type} (${v.verification_method})`, v.complete_address || v.city || "-", v.city || null, v.district || null, v.state || null, v.pin_code || null, v.country || "India", i === 0]
          );
        }
      }

      const upd = await pool.query(
        `UPDATE public.leads SET lead_stage='Customer Onboarding', converted_party_id=$1, converted_party_code=$2, converted_at=NOW(), converted_by=$3, updated_by=$3, updated_at=NOW()
         WHERE company_id=$4 AND lead_id=$5 RETURNING *`,
        [partyId, partyCode, meName, cid, leadId]
      );
      await pool.query(
        `INSERT INTO public.crm_lead_stage_history (company_id, lead_id, from_stage, to_stage, reason, remarks, party_id, party_code, changed_by, changed_by_user_id)
         VALUES ($1,$2,$3,'Customer Onboarding',$4,$5,$6,$7,$8,$9)`,
        [cid, leadId, fromStage, reused ? "Linked to Existing Party (PRT-01)" : "Converted to New Customer Party (PRT-01)", remarks, partyId, partyCode, meName, meId]
      );
      return sendJson(res, 200, { success: true, reused, partyId, partyCode, lead: normalizeLeadRow(upd.rows[0]) });
    }

    return deny(res, 405, "METHOD NOT ALLOWED");
  } catch (err) {
    console.error("[CRM-LEAD-V3]", err?.code || "", err?.message || err);
    return sendJson(res, err?.statusCode || 500, {
      success: false,
      message: err?.message || "CRM Lead request failed."
    });
  }
}

module.exports = {
  ensureSchema,
  handleRequest,
  FUNNEL_STAGES,
  SIDE_STAGES,
  ACTION_TYPES,
  ACTION_STATUSES,
  PHONE_CALL_OUTCOMES,
  VERIFICATION_METHODS,
  VERIFICATION_STATUSES
};
