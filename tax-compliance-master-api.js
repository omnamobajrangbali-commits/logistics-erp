"use strict";

const ExcelJS = require("exceljs");
const gstEngine = require("./gst-engine");
const { searchHsnSac } = require("./hsn-sac-catalog");

// =====================================================================
// TAX CLASSIFICATION MASTER (TCM-01) & GST DISPLAY REGISTER (GST-REG)
// Clean 6-Folder Structure under 03 · MASTER -> TAX CLASSIFICATION:
//   1. GST Classification -> GST Rate Classification (simple Excel form)
//   2. Income Tax Classification -> existing TAX-01 (TDS & TCS Master)
//   3. Com Act Classification (placeholder — form pending)
//   4. PTAX Compliance Classification (placeholder — form pending)
//   5. EPFO Compliance Classification (placeholder — form pending)
//   6. ESIC Compliance Classification (placeholder — form pending)
// =====================================================================

const MAX_IMPORT_ROWS = 2000;

const TAXABILITY_STATUSES = [
  { code: "TAXABLE", label: "TAXABLE" },
  { code: "EXEMPT", label: "EXEMPT" },
  { code: "NIL_RATED", label: "NIL_RATED" },
  { code: "NON_GST", label: "NON_GST" },
  { code: "NEITHER_SUPPLY", label: "NEITHER_SUPPLY" }
];
const TAXABILITY_CODES = TAXABILITY_STATUSES.map(x => x.code);

const TAX_SOURCE_TYPES = [
  { code: "ACT", label: "ACT" },
  { code: "SECTION", label: "SECTION" },
  { code: "NOTIFICATION", label: "NOTIFICATION" },
  { code: "CIRCULAR", label: "CIRCULAR" },
  { code: "RULE", label: "RULE" }
];
const SOURCE_CODE_MAP = {
  CBIC_NOTIFICATION: "NOTIFICATION",
  GST_COUNCIL_CIRCULAR: "CIRCULAR",
  TARIFF_SCHEDULE: "ACT",
  EXPLANATORY_NOTES: "ACT",
  AAR_RULING: "CIRCULAR",
  CA_OPINION: "SECTION",
  NONE: "NOTIFICATION"
};
const TAX_SOURCE_CODES = TAX_SOURCE_TYPES.map(x => x.code);

const EXCLUSION_SECTIONS = [
  { code: "NONE", label: "None" },
  { code: "SCHEDULE_III", label: "Schedule III — Neither Goods nor Services" },
  { code: "SEC_9_2_PETROLEUM_FIVE", label: "Sec 9(2) — 5 Petroleum Goods" },
  { code: "ALCOHOLIC_LIQUOR", label: "Sec 9(1) — Alcoholic Liquor" },
  { code: "NOTIFICATION_EXEMPT", label: "Exempted by Notification (Sec 11)" },
  { code: "OUT_OF_SCOPE", label: "Outside GST Scope" }
];

const VERIFY_STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED"];

const SECTION_DEFS = {
  gst_service_item: {
    key: "gst_service_item",
    label: "GST Rate Classification",
    table: "public.tcm_gst_service_item",
    prefix: "GSI-",
    exportFile: "GST-Rate-Classification",
    description: "Simple Excel-style GST Rate Classification with HSN/SAC lookup, taxability, date-effective rate history & tax % source.",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto GSG/GSI", width: 12, readOnly: true },
      { key: "supply_type", header: "Type of Supply *", hint: "SERVICES / GOODS", width: 16, required: true, options: ["SERVICES", "GOODS"] },
      { key: "internal_code", header: "Mapping Code", hint: "Search/Add code", width: 16 },
      { key: "classification_name", header: "Classification Name *", hint: "Search/Add name", width: 28, required: true },
      { key: "tax_type", header: "Tax Type *", hint: "Search/Add type", width: 20, required: true },
      { key: "hsn_sac_code", header: "HSN / SAC Code", hint: "e.g. 996511 / 8708", width: 15 },
      { key: "description", header: "Description of Goods / Services", hint: "Searchable & addable", width: 36 },
      { key: "taxability_status", header: "Taxability Status *", hint: "TAXABLE/EXEMPT/NIL_RATED/NON_GST/NEITHER_SUPPLY", width: 20, required: true, options: TAXABILITY_CODES },
      { key: "effective_from", header: "Applicable From *", hint: "YYYY-MM-DD", width: 15, required: true, date: true },
      { key: "igst_rate", header: "IGST %", hint: "Editable if TAXABLE", width: 10, numeric: true },
      { key: "cgst_rate", header: "CGST %", hint: "Auto IGST/2", width: 10, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST %", hint: "Auto IGST/2", width: 10, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Default 0", width: 10, numeric: true },
      { key: "evidence_source_type", header: "Tax % Source *", hint: "ACT/SECTION/NOTIFICATION/CIRCULAR/RULE", width: 18, options: TAX_SOURCE_CODES },
      { key: "evidence_ref_no", header: "Source Ref No.", hint: "e.g. 11/2017-CT(R)", width: 22 },
      { key: "evidence_date", header: "Source Date", hint: "YYYY-MM-DD", width: 14, date: true },
      { key: "evidence_summary", header: "Source Remarks / Link", hint: "Optional note", width: 28 }
    ]
  },
  accounting_standards: {
    key: "accounting_standards",
    label: "Accounting Standards",
    table: "public.tcm_accounting_standards",
    prefix: "AS-",
    exportFile: "TCM-Accounting-Standards",
    description: "Ind AS, Accounting Standards (AS), ICDS & Guidance Notes directory.",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto AS-0001", width: 13, readOnly: true },
      { key: "standard_type", header: "Type *", hint: "IND_AS/AS/ICDS", width: 15, required: true, options: ["IND_AS", "AS", "ICDS", "GUIDANCE_NOTE"] },
      { key: "standard_number", header: "Standard No. *", hint: "e.g. Ind AS 16", width: 16, required: true },
      { key: "title", header: "Title *", hint: "Standard title", width: 32, required: true },
      { key: "applicability", header: "Applicability", hint: "ALL/COMPANIES", width: 16 },
      { key: "authority_ref", header: "Authority / MCA Ref", hint: "MCA Notification", width: 22 },
      { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "description", header: "Description", hint: "Summary / scope", width: 34 }
    ]
  },
  companies_act: {
    key: "companies_act",
    label: "Companies Act",
    table: "public.tcm_companies_act",
    prefix: "CA-",
    exportFile: "TCM-Companies-Act",
    description: "Companies Act, 2013 Sections, Rules, Schedules & Secretarial Standards.",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto CA-0001", width: 13, readOnly: true },
      { key: "category", header: "Category *", hint: "SECTION/RULE/SCHEDULE", width: 20, required: true, options: ["SECTION", "RULE", "SCHEDULE", "SECRETARIAL_STD", "MCA_NOTIFICATION"] },
      { key: "section_no", header: "Section / Ref *", hint: "e.g. Sec 123 / Sch II", width: 18, required: true },
      { key: "title", header: "Title *", hint: "Requirement title", width: 32, required: true },
      { key: "applicability", header: "Applicability", hint: "PVT/PUBLIC/ALL", width: 18 },
      { key: "filing_form", header: "MCA Form", hint: "e.g. AOC-4 / MGT-7", width: 16 },
      { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "description", header: "Description", hint: "Legal summary", width: 34 }
    ]
  }
};

const SECTION_KEYS = Object.keys(SECTION_DEFS);

const PRESETS = {
  gst_service_item: [
    {
      record_code: "GSI-0001",
      supply_type: "SERVICES",
      internal_code: "SRV-GTA-12",
      classification_name: "GTA Road Freight (12% FCM)",
      tax_type: "GTA Freight Service",
      hsn_sac_code: "996511",
      description: "Road transport services of goods by GTA opting for Forward Charge (with ITC)",
      taxability_status: "TAXABLE",
      effective_from: "2022-07-18",
      igst_rate: 12,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "03/2022-CT(R)",
      evidence_date: "2022-07-13",
      evidence_summary: "Heading 9965(iii): Road transport by GTA paying 12% (CGST 6% + SGST 6%)"
    },
    {
      record_code: "GSI-0002",
      supply_type: "SERVICES",
      internal_code: "SRV-GTA-05",
      classification_name: "GTA Road Freight (5% RCM)",
      tax_type: "GTA Freight Service",
      hsn_sac_code: "996511",
      description: "Road transport services of goods by GTA under 5% Reverse Charge (no ITC)",
      taxability_status: "TAXABLE",
      effective_from: "2017-07-01",
      igst_rate: 5,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "11/2017-CT(R) & 13/2017-CT(R)",
      evidence_date: "2017-06-28",
      evidence_summary: "Heading 9965(iii): 5% GST payable by specified recipient under RCM"
    },
    {
      record_code: "GSI-0003",
      supply_type: "SERVICES",
      internal_code: "SRV-WH-RENT",
      classification_name: "Warehouse & Godown Storage",
      tax_type: "Warehousing Service",
      hsn_sac_code: "996729",
      description: "Other storage and warehousing services (godown / yard rent)",
      taxability_status: "TAXABLE",
      effective_from: "2017-07-01",
      igst_rate: 18,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "11/2017-CT(R)",
      evidence_date: "2017-06-28",
      evidence_summary: "Heading 9967: Storage and warehousing services @ 18%"
    },
    {
      record_code: "GSI-0004",
      supply_type: "SERVICES",
      internal_code: "LED-SALARY",
      classification_name: "Employee Salary & Wages",
      tax_type: "Schedule III Non-Supply",
      hsn_sac_code: "",
      description: "Services by an employee to the employer in the course of employment",
      taxability_status: "NEITHER_SUPPLY",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      evidence_source_type: "ACT",
      evidence_ref_no: "CGST Act, 2017 — Schedule III Para 1",
      evidence_date: "2017-07-01",
      evidence_summary: "Neither a supply of goods nor a supply of services"
    },
    {
      record_code: "GSG-0001",
      supply_type: "GOODS",
      internal_code: "ITEM-HSD",
      classification_name: "High Speed Diesel (HSD)",
      tax_type: "Petroleum Fuel (Non-GST)",
      hsn_sac_code: "27101944",
      description: "Automotive High Speed Diesel (HSD) — outside GST under Sec 9(2)",
      taxability_status: "NON_GST",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      evidence_source_type: "SECTION",
      evidence_ref_no: "CGST Act Sec 9(2)",
      evidence_date: "2017-07-01",
      evidence_summary: "5 petroleum goods excluded from GST until Council recommends"
    },
    {
      record_code: "GSG-0002",
      supply_type: "GOODS",
      internal_code: "ITEM-PARTS",
      classification_name: "Commercial Vehicle Spare Parts",
      tax_type: "Vehicle Spare Parts",
      hsn_sac_code: "8708",
      description: "Parts and accessories of motor vehicles of headings 8701 to 8705",
      taxability_status: "TAXABLE",
      effective_from: "2017-07-01",
      igst_rate: 28,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "01/2017-CT(R) Sch IV Sl 170",
      evidence_date: "2017-06-28",
      evidence_summary: "Motor vehicle parts and accessories @ 28% (CGST 14% + SGST 14%)"
    },
    {
      record_code: "GSG-0003",
      supply_type: "GOODS",
      internal_code: "ITEM-TYRE",
      classification_name: "Commercial Truck Tyres",
      tax_type: "Tyres & Tubes",
      hsn_sac_code: "40112010",
      description: "New pneumatic tyres of rubber used on buses or lorries (Radial)",
      taxability_status: "TAXABLE",
      effective_from: "2017-07-01",
      igst_rate: 28,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "01/2017-CT(R) Sch IV",
      evidence_date: "2017-06-28",
      evidence_summary: "New pneumatic rubber tyres for commercial vehicles @ 28%"
    },
    {
      record_code: "GSG-0004",
      supply_type: "GOODS",
      internal_code: "ITEM-ELEC",
      classification_name: "Electrical Energy / Electricity",
      tax_type: "Exempt Goods",
      hsn_sac_code: "27160000",
      description: "Electrical energy (exempt from GST)",
      taxability_status: "EXEMPT",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "02/2017-CT(R) Sl 104",
      evidence_date: "2017-06-28",
      evidence_summary: "Electrical energy exempt across India"
    }
  ],
  accounting_standards: [
    { record_code: "AS-0001", standard_type: "IND_AS", standard_number: "Ind AS 16", title: "Property, Plant and Equipment (Vehicles & Fleet)", applicability: "IND_AS_COMPANIES", authority_ref: "MCA Notif. 2015", effective_from: "2016-04-01", description: "Recognition, depreciation, componentization and derecognition." }
  ],
  companies_act: [
    { record_code: "CA-0001", category: "SCHEDULE", section_no: "Schedule II", title: "Useful Lives to Compute Depreciation (Motor Lorries / Buses)", applicability: "ALL_COMPANIES", filing_form: "AOC-4", effective_from: "2014-04-01", description: "Commercial vehicles / motor lorries used in hire business: 6 years useful life." }
  ]
};

function httpErr(code, msg) { return Object.assign(new Error(msg), { statusCode: code }); }
function cleanText(v, max = 300) { return String(v ?? "").trim().slice(0, max); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function toNum(v, def = 0) {
  if (v === undefined || v === null || String(v).trim() === "") return def;
  const n = Number(String(v).replace(/[%,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}
function toIsoDate(v) {
  const s = cleanText(v, 30);
  if (!s) return "";
  if (gstEngine.isIsoDate(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return gstEngine.isIsoDate(iso) ? iso : "";
  }
  return "";
}
function sanitizeExcelText(v) {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}
function autoSplitGst(igst) {
  const rate = Math.max(0, Math.min(100, round2(igst)));
  const half = round2(rate / 2);
  return { igst_rate: rate, cgst_rate: half, sgst_rate: half };
}
function codePrefixFor(sectionKey, data = {}) {
  if (sectionKey === "gst_service_item") return data.supply_type === "GOODS" ? "GSG-" : "GSI-";
  return SECTION_DEFS[sectionKey].prefix;
}
function normalizeSourceType(raw) {
  const s = cleanText(raw, 40).toUpperCase();
  if (!s) return "NOTIFICATION";
  if (TAX_SOURCE_CODES.includes(s)) return s;
  if (SOURCE_CODE_MAP[s]) return SOURCE_CODE_MAP[s];
  return "NOTIFICATION";
}
function normalizeTaxability(raw) {
  const rawTax = cleanText(raw.taxability_status, 30).toUpperCase().replace(/\s+/g, "_");
  if (TAXABILITY_CODES.includes(rawTax)) return rawTax;
  // Back-compat with older gst_applicable + exclusion_section payloads
  if (cleanText(raw.gst_applicable, 4).toUpperCase() === "NO") {
    const excl = cleanText(raw.exclusion_section, 40).toUpperCase();
    return excl === "SCHEDULE_III" ? "NEITHER_SUPPLY" : "NON_GST";
  }
  const legacyType = cleanText(raw.tax_type, 24).toUpperCase().replace(/\s+/g, "_");
  if (TAXABILITY_CODES.includes(legacyType)) return legacyType;
  return "TAXABLE";
}

function validateSectionPayload(sectionKey, raw = {}) {
  const eff = toIsoDate(raw.effective_from) || new Date().toISOString().slice(0, 10);

  if (sectionKey === "gst_service_item") {
    const st = cleanText(raw.supply_type, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(st)) throw httpErr(400, "TYPE OF SUPPLY MUST BE SERVICES OR GOODS");

    const name = cleanText(raw.classification_name, 200);
    if (!name) throw httpErr(400, "CLASSIFICATION NAME IS REQUIRED");

    const taxability = normalizeTaxability(raw);
    const taxTypeLabel = cleanText(raw.tax_type, 120) || (st === "GOODS" ? "Goods" : "Services");
    const hsn = cleanText(raw.hsn_sac_code, 20);
    const isTaxable = taxability === "TAXABLE";

    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "IGST % MUST BE 0–100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "CESS % MUST BE 0–400");
    const split = isTaxable ? autoSplitGst(rawIgst) : { igst_rate: 0, cgst_rate: 0, sgst_rate: 0 };

    const srcType = normalizeSourceType(raw.evidence_source_type);
    const srcRef = cleanText(raw.evidence_ref_no, 160);
    const srcDate = toIsoDate(raw.evidence_date) || null;
    const srcSummary = cleanText(raw.evidence_summary, 600);
    const srcLink = cleanText(raw.evidence_link, 300);

    // Derive legacy columns cleanly so older queries/registers stay consistent
    const gstApplicable = (taxability === "NON_GST" || taxability === "NEITHER_SUPPLY") ? "NO" : "YES";
    const exclusionSection = taxability === "NEITHER_SUPPLY" ? "SCHEDULE_III"
      : taxability === "NON_GST" ? (cleanText(raw.exclusion_section, 40).toUpperCase() || "SEC_9_2_PETROLEUM_FIVE")
      : taxability === "EXEMPT" ? "NOTIFICATION_EXEMPT"
      : "NONE";
    const verificationStatus = srcRef ? "APPROVED" : "DRAFT";

    return {
      gst_applicable: gstApplicable,
      exclusion_section: exclusionSection,
      supply_type: st,
      internal_code: cleanText(raw.internal_code, 60).toUpperCase(),
      classification_name: name,
      tax_type: taxTypeLabel,
      hsn_sac_code: hsn,
      description: cleanText(raw.description, 800),
      taxability_status: taxability,
      effective_from: eff,
      igst_rate: split.igst_rate,
      cgst_rate: split.cgst_rate,
      sgst_rate: split.sgst_rate,
      cess_rate: isTaxable ? round2(rawCess) : 0,
      evidence_source_type: srcType,
      evidence_ref_no: srcRef,
      evidence_date: srcDate,
      evidence_link: srcLink,
      evidence_summary: srcSummary,
      verification_status: verificationStatus,
      approval_remarks: cleanText(raw.approval_remarks, 400),
      rate_notification_no: srcRef,
      is_active: raw.is_active !== false
    };
  }

  if (sectionKey === "accounting_standards") {
    const stType = cleanText(raw.standard_type, 20).toUpperCase() || "IND_AS";
    if (!["IND_AS", "AS", "ICDS", "GUIDANCE_NOTE"].includes(stType)) throw httpErr(400, "INVALID STANDARD TYPE");
    const num = cleanText(raw.standard_number, 40);
    const title = cleanText(raw.title, 200);
    if (!num || !title) throw httpErr(400, "STANDARD NO. AND TITLE ARE REQUIRED");
    return {
      standard_type: stType, standard_number: num, title,
      applicability: cleanText(raw.applicability, 60) || "ALL",
      authority_ref: cleanText(raw.authority_ref, 120),
      effective_from: eff, description: cleanText(raw.description, 1000),
      is_active: raw.is_active !== false
    };
  }

  if (sectionKey === "companies_act") {
    const cat = cleanText(raw.category, 30).toUpperCase() || "SECTION";
    if (!["SECTION", "RULE", "SCHEDULE", "SECRETARIAL_STD", "MCA_NOTIFICATION"].includes(cat)) throw httpErr(400, "INVALID CATEGORY");
    const sec = cleanText(raw.section_no, 60);
    const title = cleanText(raw.title, 200);
    if (!sec || !title) throw httpErr(400, "SECTION/REF AND TITLE ARE REQUIRED");
    return {
      category: cat, section_no: sec, title,
      applicability: cleanText(raw.applicability, 60) || "ALL_COMPANIES",
      filing_form: cleanText(raw.filing_form, 60),
      effective_from: eff, description: cleanText(raw.description, 1000),
      is_active: raw.is_active !== false
    };
  }

  throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
}

// Compute date-effective rate status per HSN/SAC + classification group:
// ACTIVE = latest effective_from <= asOfDate ("jab tak naya date nehi aata tab tak yehi rate padega system")
// UPCOMING = effective_from > asOfDate
// HISTORY = superseded by a newer ACTIVE row
function attachRateStatus(rows, asOfDate = new Date().toISOString().slice(0, 10)) {
  const groups = new Map();
  for (const r of rows) {
    const taxability = r.taxability_status || normalizeTaxability(r);
    const key = r.hsn_sac_code
      ? `HSN:${String(r.hsn_sac_code).trim().toUpperCase()}::${String(r.internal_code || r.classification_name || "").trim().toUpperCase()}`
      : `NAME:${String(r.internal_code || r.classification_name || r.id).trim().toUpperCase()}`;
    const enriched = {
      ...r,
      taxability_status: taxability,
      evidence_source_type: normalizeSourceType(r.evidence_source_type),
      rate_status: "HISTORY"
    };
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(enriched);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => {
      const da = String(a.effective_from || "").slice(0, 10);
      const db = String(b.effective_from || "").slice(0, 10);
      if (db !== da) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    let activeAssigned = false;
    for (const item of list) {
      const eff = String(item.effective_from || "").slice(0, 10);
      if (eff > asOfDate) {
        item.rate_status = "UPCOMING";
      } else if (!activeAssigned) {
        item.rate_status = "ACTIVE";
        activeAssigned = true;
      } else {
        item.rate_status = "HISTORY";
      }
      out.push(item);
    }
  }
  out.sort((a, b) => {
    const order = { ACTIVE: 0, UPCOMING: 1, HISTORY: 2 };
    const oa = order[a.rate_status] ?? 9;
    const ob = order[b.rate_status] ?? 9;
    if (oa !== ob) return oa - ob;
    const da = String(a.effective_from || "").slice(0, 10);
    const db = String(b.effective_from || "").slice(0, 10);
    if (db !== da) return db.localeCompare(da);
    return Number(b.id || 0) - Number(a.id || 0);
  });
  return out;
}

function buildSuggestions(rows) {
  const uniq = arr => Array.from(new Set(arr.map(x => String(x || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  return {
    mappingCodes: uniq(rows.map(r => r.internal_code)),
    classificationNames: uniq(rows.map(r => r.classification_name)),
    taxTypes: uniq(["Goods", "Services", "GTA Freight Service", "Warehousing Service", "Vehicle Spare Parts", "Tyres & Tubes", "Petroleum Fuel (Non-GST)", "Schedule III Non-Supply", "Exempt Goods", "Exempt Services", "Repair & Maintenance", "Insurance", "Consultancy / Audit", "Rent / Lease", ...rows.map(r => r.tax_type)]),
    hsnCodes: uniq(rows.map(r => r.hsn_sac_code)),
    descriptions: uniq(rows.map(r => r.description)),
    sourceRefs: uniq(rows.map(r => r.evidence_ref_no))
  };
}

function mergeHsnLookup(query, supplyType, companyRows = []) {
  const q = String(query || "").trim().toLowerCase();
  const st = String(supplyType || "").trim().toUpperCase();
  const seen = new Set();
  const results = [];

  // Company saved codes come first (highest priority)
  for (const r of companyRows) {
    const code = String(r.hsn_sac_code || "").trim();
    if (!code) continue;
    if (st && (st === "GOODS" || st === "SERVICES") && r.supply_type !== st) continue;
    const desc = String(r.description || r.classification_name || "").trim();
    if (q && !code.toLowerCase().includes(q) && !desc.toLowerCase().includes(q) && !String(r.classification_name || "").toLowerCase().includes(q)) continue;
    const k = `${r.supply_type}:${code}`;
    if (seen.has(k)) continue;
    seen.add(k);
    results.push({
      code,
      type: r.supply_type,
      description: desc,
      defaultRate: Number(r.igst_rate || 0),
      source: "COMPANY_SAVED"
    });
    if (results.length >= 25) return results;
  }

  for (const item of searchHsnSac(q, st, 30)) {
    const k = `${item.type}:${item.code}`;
    if (seen.has(k)) continue;
    seen.add(k);
    results.push(item);
    if (results.length >= 25) break;
  }
  return results;
}

function lookupEffectiveRate(rows, hsn, asOfDate) {
  const targetHsn = String(hsn || "").trim().toUpperCase();
  const dateStr = toIsoDate(asOfDate) || new Date().toISOString().slice(0, 10);
  if (!targetHsn) return null;
  const matches = rows
    .filter(r => String(r.hsn_sac_code || "").trim().toUpperCase() === targetHsn)
    .filter(r => String(r.effective_from || "").slice(0, 10) <= dateStr)
    .sort((a, b) => {
      const da = String(a.effective_from || "").slice(0, 10);
      const db = String(b.effective_from || "").slice(0, 10);
      if (db !== da) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
  if (!matches.length) return null;
  const best = matches[0];
  return {
    record_code: best.record_code,
    hsn_sac_code: best.hsn_sac_code,
    supply_type: best.supply_type,
    classification_name: best.classification_name,
    tax_type: best.tax_type,
    taxability_status: best.taxability_status || normalizeTaxability(best),
    igst_rate: Number(best.igst_rate || 0),
    cgst_rate: Number(best.cgst_rate || 0),
    sgst_rate: Number(best.sgst_rate || 0),
    cess_rate: Number(best.cess_rate || 0),
    effective_from: String(best.effective_from || "").slice(0, 10),
    as_of_date: dateStr,
    evidence_source_type: normalizeSourceType(best.evidence_source_type),
    evidence_ref_no: best.evidence_ref_no || "",
    history_count: rows.filter(r => String(r.hsn_sac_code || "").trim().toUpperCase() === targetHsn).length
  };
}

function getMeta() {
  return {
    success: true,
    sections: SECTION_KEYS.map(k => ({
      key: k, label: SECTION_DEFS[k].label, table: SECTION_DEFS[k].table,
      prefix: SECTION_DEFS[k].prefix, description: SECTION_DEFS[k].description,
      columns: SECTION_DEFS[k].columns
    })),
    enums: {
      supplyTypes: ["SERVICES", "GOODS"],
      taxabilityStatuses: TAXABILITY_STATUSES,
      taxSourceTypes: TAX_SOURCE_TYPES,
      exclusionSections: EXCLUSION_SECTIONS,
      verifyStatuses: VERIFY_STATUSES
    }
  };
}

async function buildWorkbook(sectionKey, rows = [], mode = "template") {
  const def = SECTION_DEFS[sectionKey];
  if (!def) throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  const meta = wb.addWorksheet("_TCM_META", { state: "veryHidden" });
  meta.addRow(["module", "TCM-01"]);
  meta.addRow(["section_key", sectionKey]);
  const ws = wb.addWorksheet(def.label.replace(/[^\w\s-]/g, "").slice(0, 30), { views: [{ state: "frozen", ySplit: 2 }] });
  ws.columns = def.columns.map(c => ({ width: c.width || 18 }));
  const h = ws.getRow(1);
  def.columns.forEach((c, i) => {
    const cell = h.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 10, color: { argb: "FF0F2942" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.readOnly ? "FFE2E8F0" : "FFDCEBFA" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  h.height = 28;
  const hi = ws.getRow(2);
  def.columns.forEach((c, i) => {
    const cell = hi.getCell(i + 1);
    cell.value = c.hint || "";
    cell.font = { italic: true, size: 9, color: { argb: "FF475569" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
  });
  const listWs = wb.addWorksheet("_LISTS", { state: "veryHidden" });
  def.columns.forEach((c, i) => {
    if (Array.isArray(c.options) && c.options.length) {
      c.options.forEach((opt, rIdx) => { listWs.getCell(rIdx + 1, i + 1).value = opt; });
      const colL = ws.getColumn(i + 1).letter;
      for (let r = 3; r <= Math.max(200, rows.length + 50); r++) {
        ws.getCell(r, i + 1).dataValidation = { type: "list", allowBlank: !c.required, formulae: [`_LISTS!$${colL}$1:$${colL}$${c.options.length}`] };
      }
    }
  });
  if (mode === "export" && rows.length) {
    rows.forEach((rec, i) => {
      const dr = ws.getRow(i + 3);
      def.columns.forEach((c, idx) => {
        const val = rec[c.key];
        dr.getCell(idx + 1).value = c.numeric ? Number(val || 0) : sanitizeExcelText(val ?? "");
      });
    });
  }
  return wb;
}

async function parseWorkbook(sectionKey, buf) {
  const def = SECTION_DEFS[sectionKey];
  if (!def) throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const meta = wb.getWorksheet("_TCM_META");
  if (!meta) throw httpErr(400, `INVALID EXCEL TEMPLATE. Download the official "${def.label}" template first.`);
  let found = "";
  meta.eachRow(row => {
    if (String(row.getCell(1).value || "").trim().toLowerCase() === "section_key") found = String(row.getCell(2).value || "").trim().toLowerCase();
  });
  if (found !== sectionKey) throw httpErr(400, `WRONG TEMPLATE! Expected "${sectionKey}", got "${found || "UNKNOWN"}".`);

  const ws = wb.worksheets.find(s => !s.name.startsWith("_")) || wb.worksheets[0];
  const validRows = [], invalidRows = [];
  for (let r = 3; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = {};
    let hasAny = false;
    def.columns.forEach((c, idx) => {
      const raw = row.getCell(idx + 1).value;
      const val = raw instanceof Date ? raw.toISOString().slice(0, 10) : (raw && typeof raw === "object" && raw.result !== undefined ? raw.result : raw);
      const s = val === null || val === undefined ? "" : String(val).trim();
      if (s !== "" && !c.readOnly) hasAny = true;
      obj[c.key] = s;
    });
    if (!hasAny) continue;
    if (validRows.length + invalidRows.length >= MAX_IMPORT_ROWS) break;
    try {
      validRows.push({ rowNum: r, data: validateSectionPayload(sectionKey, obj) });
    } catch (e) {
      invalidRows.push({ rowNum: r, reason: e.message });
    }
  }
  return { section_key: sectionKey, validRows, invalidRows, summary: { total: validRows.length + invalidRows.length, valid: validRows.length, invalid: invalidRows.length } };
}

function sendXlsx(res, fileName, buf) {
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(buf);
  return true;
}

// =====================================================================
// IN-MEMORY PREVIEW STORE
// =====================================================================
const demoStores = new Map();
function ensureDemoTcm(cid) {
  if (!demoStores.has(cid)) {
    const sections = {};
    const seq = {};
    const now = new Date().toISOString();
    for (const key of SECTION_KEYS) {
      sections[key] = [];
      seq[key] = 1;
      for (const p of (PRESETS[key] || [])) {
        const val = validateSectionPayload(key, p);
        sections[key].push({
          id: seq[key]++, company_id: cid, record_code: p.record_code, ...val,
          verified_by: val.evidence_ref_no ? "SYSTEM_PRESET" : "",
          verified_at: val.evidence_ref_no ? now : null,
          is_system_preset: true, version: 1,
          created_by: "SYSTEM_PRESET", updated_by: "SYSTEM_PRESET", created_at: now, updated_at: now
        });
      }
    }
    demoStores.set(cid, { sections, seq });
  }
  return demoStores.get(cid);
}

function nextDemoCode(rows, prefix) {
  let max = 0;
  for (const r of rows) {
    const s = String(r.record_code || "");
    if (s.startsWith(prefix)) {
      const n = Number(s.slice(prefix.length).replace(/\D/g, ""));
      if (Number.isFinite(n)) max = Math.max(max, n);
    }
  }
  return prefix + String(max + 1).padStart(4, "0");
}

async function handleDemo({ req, res, urlPath, cid, actor, gstStore, readBody, sendJson, deny }) {
  const base = "/api/tax-compliance";
  if (!urlPath.startsWith(base)) return false;
  const st = ensureDemoTcm(cid);

  try {
    if (req.method === "GET" && urlPath === base + "/meta") {
      return sendJson(res, 200, getMeta());
    }
    if (req.method === "GET" && urlPath === base + "/hsn-lookup") {
      const u = new URL(req.url, "http://localhost");
      const q = u.searchParams.get("q") || "";
      const stype = u.searchParams.get("supply_type") || "";
      return sendJson(res, 200, { success: true, items: mergeHsnLookup(q, stype, st.sections.gst_service_item) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-suggestions") {
      return sendJson(res, 200, { success: true, ...buildSuggestions(st.sections.gst_service_item) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-rate-lookup") {
      const u = new URL(req.url, "http://localhost");
      const hsn = u.searchParams.get("hsn") || "";
      const dateStr = u.searchParams.get("date") || new Date().toISOString().slice(0, 10);
      const match = lookupEffectiveRate(st.sections.gst_service_item, hsn, dateStr);
      return sendJson(res, 200, { success: true, found: Boolean(match), rate: match });
    }

    // GST Transaction Display Register (06 · TAX & REGULATORY)
    if (req.method === "GET" && urlPath === base + "/gst-register") {
      const u = new URL(req.url, "http://localhost");
      const dir = String(u.searchParams.get("direction") || "").toUpperCase();
      const txList = (gstStore?.gstTx || []).filter(t => {
        if (dir === "OUTWARD") return t.voucher_type === "SALES";
        if (dir === "INWARD") return t.voucher_type === "PURCHASE";
        return true;
      });
      const verifiedHsn = new Map(st.sections.gst_service_item.filter(x => x.hsn_sac_code).map(x => [x.hsn_sac_code, x.verification_status]));
      const rows = txList.map(t => ({
        ...t,
        hsn_verification_status: verifiedHsn.get(String(t.hsn_sac_code || "")) || "UNVERIFIED"
      }));
      return sendJson(res, 200, {
        success: true,
        rows,
        counts: {
          total: rows.length,
          outward: rows.filter(r => r.voucher_type === "SALES").length,
          inward: rows.filter(r => r.voucher_type === "PURCHASE").length,
          pending: rows.filter(r => (r.reconciliation_status || "PENDING") === "PENDING").length
        }
      });
    }
    const rStatusMatch = urlPath.match(/^\/api\/tax-compliance\/gst-register\/(\d+)\/status$/);
    if (rStatusMatch && req.method === "POST") {
      const idNum = Number(rStatusMatch[1]);
      const d = await readBody(req);
      const tx = (gstStore?.gstTx || []).find(t => t.id === idNum);
      if (!tx) return deny(res, 404, "GST TRANSACTION NOT FOUND");
      const nextSt = cleanText(d.reconciliation_status, 24).toUpperCase();
      if (!["PENDING", "MATCHED", "MISMATCH", "HOLD", "REVERSED"].includes(nextSt)) return deny(res, 400, "INVALID RECONCILIATION STATUS");
      tx.reconciliation_status = nextSt;
      tx.recon_remarks = cleanText(d.recon_remarks, 300);
      return sendJson(res, 200, { success: true, row: tx });
    }

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "TAX CLASSIFICATION ENDPOINT NOT FOUND");
    const sectionKey = m[1];
    const def = SECTION_DEFS[sectionKey];
    if (!def) return deny(res, 404, `UNKNOWN SECTION "${sectionKey}"`);
    const rows = st.sections[sectionKey];
    const recId = m[2] ? Number(m[2]) : null;
    const sub = m[3] || m[4] || "";

    if (req.method === "GET" && sub === "template.xlsx") {
      const wb = await buildWorkbook(sectionKey, [], "template");
      return sendXlsx(res, `${def.exportFile}-Template.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "export.xlsx") {
      const d = await readBody(req).catch(() => ({}));
      const idSet = Array.isArray(d?.ids) && d.ids.length ? new Set(d.ids.map(Number)) : null;
      const list = idSet ? rows.filter(r => idSet.has(r.id)) : rows;
      const wb = await buildWorkbook(sectionKey, sectionKey === "gst_service_item" ? attachRateStatus(list) : list, "export");
      return sendXlsx(res, `${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "import.xlsx") {
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseWorkbook(sectionKey, buf);
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      const now = new Date().toISOString();
      let importedCount = 0;
      for (const vr of parsed.validRows) {
        const code = nextDemoCode(rows, codePrefixFor(sectionKey, vr.data));
        rows.unshift({ id: st.seq[sectionKey]++, company_id: cid, record_code: code, ...vr.data, verified_by: vr.data.evidence_ref_no ? actor : "", verified_at: vr.data.evidence_ref_no ? now : null, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now });
        importedCount++;
      }
      return sendJson(res, 201, { success: true, mode: "commit", importedCount, invalidRows: parsed.invalidRows, message: `Uploaded ${importedCount} row(s) into ${def.label}.` });
    }
    if (req.method === "POST" && sub === "bulk-delete") {
      const d = await readBody(req);
      const idSet = new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number));
      const protectedRows = [];
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (!idSet.has(rows[i].id)) continue;
        if (rows[i].is_system_preset) { protectedRows.push({ id: rows[i].id, code: rows[i].record_code, reason: "Read-only preset" }); continue; }
        rows.splice(i, 1); deletedCount++;
      }
      return sendJson(res, 200, { success: true, deletedCount, protected: protectedRows, message: `Deleted ${deletedCount} row(s)` + (protectedRows.length ? `. ${protectedRows.length} preset(s) protected.` : ".") });
    }
    if (req.method === "GET" && !recId && !sub) {
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(rows) : rows;
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, rows: outRows,
        suggestions: sectionKey === "gst_service_item" ? buildSuggestions(rows) : null,
        counts: {
          total: outRows.length,
          active: sectionKey === "gst_service_item" ? outRows.filter(r => r.rate_status === "ACTIVE").length : outRows.length,
          presets: outRows.filter(r => r.is_system_preset).length,
          custom: outRows.filter(r => !r.is_system_preset).length
        }
      });
    }
    if (req.method === "POST" && !recId && !sub) {
      const d = await readBody(req);
      const val = validateSectionPayload(sectionKey, d);
      const code = nextDemoCode(rows, codePrefixFor(sectionKey, val));
      const now = new Date().toISOString();
      const rec = {
        id: st.seq[sectionKey]++, company_id: cid, record_code: code, ...val,
        verified_by: val.evidence_ref_no ? actor : "",
        verified_at: val.evidence_ref_no ? now : null,
        is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now
      };
      rows.unshift(rec);
      return sendJson(res, 201, { success: true, record: rec, message: `Saved ${code}.` });
    }
    if (recId && req.method === "POST" && sub === "clone") {
      const src = rows.find(r => r.id === recId);
      if (!src) return deny(res, 404, "RECORD NOT FOUND");
      const code = nextDemoCode(rows, codePrefixFor(sectionKey, src));
      const now = new Date().toISOString();
      const clone = { ...src, id: st.seq[sectionKey]++, record_code: code, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now };
      if (clone.classification_name) clone.classification_name += " (Copy)";
      rows.unshift(clone);
      return sendJson(res, 201, { success: true, record: clone, message: `Cloned ${src.record_code} → ${code}.` });
    }
    if (recId && req.method === "PATCH" && !sub) {
      const rec = rows.find(r => r.id === recId);
      if (!rec) return deny(res, 404, "RECORD NOT FOUND");
      if (rec.is_system_preset) return deny(res, 403, `READ_ONLY_PRESET: ${rec.record_code} cannot be edited. Click Clone first.`);
      const d = await readBody(req);
      const val = validateSectionPayload(sectionKey, { ...rec, ...d });
      Object.assign(rec, val, { version: (rec.version || 1) + 1, updated_by: actor, updated_at: new Date().toISOString() });
      return sendJson(res, 200, { success: true, record: rec, message: `Updated ${rec.record_code}.` });
    }
    return deny(res, 404, "TAX CLASSIFICATION ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "TAX CLASSIFICATION ERROR");
  }
}

// =====================================================================
// POSTGRES SCHEMA & HANDLER
// =====================================================================
const PG_COLS = {
  gst_service_item: ["gst_applicable","exclusion_section","supply_type","internal_code","classification_name","description","hsn_sac_code","taxability_status","evidence_source_type","evidence_ref_no","evidence_date","evidence_link","evidence_summary","verification_status","approval_remarks","tax_type","igst_rate","cgst_rate","sgst_rate","cess_rate","rate_notification_no","effective_from","is_active"],
  accounting_standards: ["standard_type","standard_number","title","applicability","authority_ref","effective_from","description","is_active"],
  companies_act: ["category","section_no","title","applicability","filing_form","effective_from","description","is_active"]
};

let schemaReady = false;
async function ensureSchema(pool) {
  if (schemaReady) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS public.tcm_accounting_standards (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, standard_type TEXT NOT NULL, standard_number TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL', effective_from DATE NOT NULL, authority_ref TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_companies_act (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, category TEXT NOT NULL, section_no TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL_COMPANIES', filing_form TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_gst_service_item (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, gst_applicable TEXT NOT NULL, exclusion_section TEXT NOT NULL DEFAULT 'NONE', supply_type TEXT NOT NULL, internal_code TEXT NOT NULL DEFAULT '', classification_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', hsn_sac_code TEXT NOT NULL DEFAULT '', taxability_status TEXT NOT NULL DEFAULT 'TAXABLE', evidence_source_type TEXT NOT NULL DEFAULT 'NOTIFICATION', evidence_ref_no TEXT NOT NULL DEFAULT '', evidence_date DATE NULL, evidence_link TEXT NOT NULL DEFAULT '', evidence_summary TEXT NOT NULL DEFAULT '', verification_status TEXT NOT NULL DEFAULT 'DRAFT', verified_by TEXT NOT NULL DEFAULT '', verified_at TIMESTAMPTZ NULL, approval_remarks TEXT NOT NULL DEFAULT '', tax_type TEXT NOT NULL DEFAULT 'Goods', igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0, rate_notification_no TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS taxability_status TEXT NOT NULL DEFAULT 'TAXABLE'`
  ];
  for (const s of ddl) await pool.query(s);
  schemaReady = true;
}

const seededPg = new Set();
async function seedPg(pool, cid) {
  if (seededPg.has(cid)) return;
  for (const key of SECTION_KEYS) {
    const def = SECTION_DEFS[key];
    const cols = PG_COLS[key];
    for (const p of (PRESETS[key] || [])) {
      const val = validateSectionPayload(key, p);
      const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, p.record_code, ...cols.map(c => val[c]), true, "SYSTEM_PRESET", "SYSTEM_PRESET"];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) ON CONFLICT (company_id, record_code) DO NOTHING`, vals);
    }
  }
  seededPg.add(cid);
}

async function nextPgCode(pool, def, cid, prefix) {
  const r = await pool.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(record_code, '^.*[^0-9]', ''), '')::BIGINT), 0) AS max_num
     FROM ${def.table} WHERE company_id=$1 AND record_code LIKE $2`,
    [cid, prefix + "%"]
  );
  return prefix + String(Number(r.rows[0]?.max_num || 0) + 1).padStart(4, "0");
}

async function handle({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId }) {
  const base = "/api/tax-compliance";
  if (!urlPath.startsWith(base)) return false;
  await ensureSchema(pool);
  const cid = resolveAuthorizedCompanyId ? await resolveAuthorizedCompanyId(req, user, session, pool) : Number(req.headers["x-company-id"] || session?.companyId || 1);
  if (!cid) return deny(res, 400, "ACTIVE COMPANY REQUIRED");
  await seedPg(pool, cid);
  const actor = String(user?.username || user?.user_id || "USER");

  try {
    if (req.method === "GET" && urlPath === base + "/meta") return sendJson(res, 200, getMeta());

    if (req.method === "GET" && urlPath === base + "/hsn-lookup") {
      const u = new URL(req.url, "http://localhost");
      const q = u.searchParams.get("q") || "";
      const stype = u.searchParams.get("supply_type") || "";
      const r = await pool.query("SELECT DISTINCT supply_type, hsn_sac_code, description, classification_name, igst_rate FROM public.tcm_gst_service_item WHERE company_id=$1 AND hsn_sac_code <> '' LIMIT 500", [cid]);
      return sendJson(res, 200, { success: true, items: mergeHsnLookup(q, stype, r.rows) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-suggestions") {
      const r = await pool.query("SELECT internal_code, classification_name, tax_type, hsn_sac_code, description, evidence_ref_no FROM public.tcm_gst_service_item WHERE company_id=$1 LIMIT 2000", [cid]);
      return sendJson(res, 200, { success: true, ...buildSuggestions(r.rows) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-rate-lookup") {
      const u = new URL(req.url, "http://localhost");
      const hsn = u.searchParams.get("hsn") || "";
      const dateStr = u.searchParams.get("date") || new Date().toISOString().slice(0, 10);
      const r = await pool.query("SELECT * FROM public.tcm_gst_service_item WHERE company_id=$1 AND UPPER(hsn_sac_code)=UPPER($2)", [cid, String(hsn).trim()]);
      const match = lookupEffectiveRate(r.rows, hsn, dateStr);
      return sendJson(res, 200, { success: true, found: Boolean(match), rate: match });
    }

    if (req.method === "GET" && urlPath === base + "/gst-register") {
      const u = new URL(req.url, "http://localhost");
      const dir = String(u.searchParams.get("direction") || "").toUpperCase();
      const params = [cid];
      let where = "t.company_id = $1";
      if (dir === "OUTWARD") { params.push("SALES"); where += " AND t.voucher_type = $2"; }
      else if (dir === "INWARD") { params.push("PURCHASE"); where += " AND t.voucher_type = $2"; }
      const r = await pool.query(
        `SELECT t.*, v.voucher_no, g.gl_code, g.account_name AS ledger_name, c.classification_code, c.classification_name
         FROM public.gst_transaction_details t
         LEFT JOIN public.finance_vouchers v ON v.id = t.voucher_id
         LEFT JOIN public.gl_accounts g ON g.id = t.ledger_id
         LEFT JOIN public.gst_classifications c ON c.id = t.gst_classification_id
         WHERE ${where} ORDER BY t.transaction_date DESC, t.id DESC LIMIT 500`,
        params
      ).catch(() => ({ rows: [] }));
      return sendJson(res, 200, {
        success: true, rows: r.rows,
        counts: {
          total: r.rows.length,
          outward: r.rows.filter(x => x.voucher_type === "SALES").length,
          inward: r.rows.filter(x => x.voucher_type === "PURCHASE").length,
          pending: r.rows.filter(x => (x.reconciliation_status || "PENDING") === "PENDING").length
        }
      });
    }
    const rStatusMatch = urlPath.match(/^\/api\/tax-compliance\/gst-register\/(\d+)\/status$/);
    if (rStatusMatch && req.method === "POST") {
      const idNum = Number(rStatusMatch[1]);
      const d = await readBody(req);
      const nextSt = cleanText(d.reconciliation_status, 24).toUpperCase();
      if (!["PENDING", "MATCHED", "MISMATCH", "HOLD", "REVERSED"].includes(nextSt)) return deny(res, 400, "INVALID RECONCILIATION STATUS");
      const upd = await pool.query("UPDATE public.gst_transaction_details SET reconciliation_status=$3 WHERE company_id=$1 AND id=$2 RETURNING *", [cid, idNum, nextSt]);
      if (!upd.rowCount) return deny(res, 404, "TRANSACTION NOT FOUND");
      return sendJson(res, 200, { success: true, row: upd.rows[0] });
    }

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "TAX CLASSIFICATION ENDPOINT NOT FOUND");
    const sectionKey = m[1];
    const def = SECTION_DEFS[sectionKey];
    if (!def) return deny(res, 404, `UNKNOWN SECTION "${sectionKey}"`);
    const cols = PG_COLS[sectionKey];
    const recId = m[2] ? Number(m[2]) : null;
    const sub = m[3] || m[4] || "";

    if (req.method === "GET" && sub === "template.xlsx") {
      const wb = await buildWorkbook(sectionKey, [], "template");
      return sendXlsx(res, `${def.exportFile}-Template.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "export.xlsx") {
      const d = await readBody(req).catch(() => ({}));
      const ids = Array.isArray(d?.ids) && d.ids.length ? d.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0) : null;
      const r = ids
        ? await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id = ANY($2::bigint[]) ORDER BY id DESC`, [cid, ids])
        : await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY id DESC`, [cid]);
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(r.rows) : r.rows;
      const wb = await buildWorkbook(sectionKey, outRows, "export");
      return sendXlsx(res, `${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "import.xlsx") {
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseWorkbook(sectionKey, buf);
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      let importedCount = 0;
      for (const vr of parsed.validRows) {
        const code = await nextPgCode(pool, def, cid, codePrefixFor(sectionKey, vr.data));
        const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
        const vals = [cid, code, ...cols.map(c => vr.data[c]), false, actor, actor];
        const ph = vals.map((_, i) => `$${i + 1}`).join(",");
        await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph})`, vals);
        importedCount++;
      }
      return sendJson(res, 201, { success: true, mode: "commit", importedCount, invalidRows: parsed.invalidRows, message: `Uploaded ${importedCount} row(s) into ${def.label}.` });
    }
    if (req.method === "POST" && sub === "bulk-delete") {
      const d = await readBody(req);
      const ids = (Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
      if (!ids.length) return deny(res, 400, "NO IDS SELECTED");
      const pr = await pool.query(`SELECT id, record_code FROM ${def.table} WHERE company_id=$1 AND id=ANY($2::bigint[]) AND is_system_preset=TRUE`, [cid, ids]);
      const del = await pool.query(`DELETE FROM ${def.table} WHERE company_id=$1 AND id=ANY($2::bigint[]) AND is_system_preset=FALSE RETURNING id`, [cid, ids]);
      return sendJson(res, 200, { success: true, deletedCount: del.rowCount, protected: pr.rows.map(x => ({ id: x.id, code: x.record_code, reason: "Read-only preset" })), message: `Deleted ${del.rowCount} row(s)` + (pr.rowCount ? `. ${pr.rowCount} preset(s) protected.` : ".") });
    }
    if (req.method === "GET" && !recId && !sub) {
      const r = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY is_system_preset DESC, id DESC`, [cid]);
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(r.rows) : r.rows;
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, rows: outRows,
        suggestions: sectionKey === "gst_service_item" ? buildSuggestions(r.rows) : null,
        counts: {
          total: outRows.length,
          active: sectionKey === "gst_service_item" ? outRows.filter(x => x.rate_status === "ACTIVE").length : outRows.length,
          presets: outRows.filter(x => x.is_system_preset).length,
          custom: outRows.filter(x => !x.is_system_preset).length
        }
      });
    }
    if (req.method === "POST" && !recId && !sub) {
      const d = await readBody(req);
      const val = validateSectionPayload(sectionKey, d);
      const code = await nextPgCode(pool, def, cid, codePrefixFor(sectionKey, val));
      const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, code, ...cols.map(c => val[c]), false, actor, actor];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return sendJson(res, 201, { success: true, record: ins.rows[0], message: `Saved ${code}.` });
    }
    if (recId && req.method === "POST" && sub === "clone") {
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const src = srcRes.rows[0];
      const code = await nextPgCode(pool, def, cid, codePrefixFor(sectionKey, src));
      const copy = { ...src };
      if (copy.classification_name) copy.classification_name += " (Copy)";
      const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, code, ...cols.map(c => copy[c]), false, actor, actor];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return sendJson(res, 201, { success: true, record: ins.rows[0], message: `Cloned ${src.record_code} → ${code}.` });
    }
    if (recId && req.method === "PATCH" && !sub) {
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const rec = srcRes.rows[0];
      if (rec.is_system_preset) return deny(res, 403, `READ_ONLY_PRESET: ${rec.record_code} cannot be edited. Click Clone first.`);
      const d = await readBody(req);
      const val = validateSectionPayload(sectionKey, { ...rec, ...d });
      const sets = cols.map((c, i) => `${c}=$${i + 3}`).join(",");
      const upd = await pool.query(`UPDATE ${def.table} SET ${sets}, version=version+1, updated_by=$${cols.length + 3}, updated_at=NOW() WHERE company_id=$1 AND id=$2 AND is_system_preset=FALSE RETURNING *`, [cid, recId, ...cols.map(c => val[c]), actor]);
      return sendJson(res, 200, { success: true, record: upd.rows[0], message: `Updated ${upd.rows[0].record_code}.` });
    }
    return deny(res, 404, "TAX CLASSIFICATION ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "TAX CLASSIFICATION ERROR");
  }
}

module.exports = { SECTION_DEFS, getMeta, ensureSchema, ensureDemoTcm, handle, handleDemo };
