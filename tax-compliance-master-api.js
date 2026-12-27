"use strict";

const ExcelJS = require("exceljs");
const gstEngine = require("./gst-engine");
const { searchHsnSac } = require("./hsn-sac-catalog");

// =====================================================================
// TAX CLASSIFICATION MASTER (TCM-01) & GST DISPLAY REGISTER (GST-REG)
// Structured GST Rate Classification fields:
//   1. supply_type (SERVICES | GOODS)
//   2. internal_code (Mapping Code — searchable & addable)
//   3. classification_name (searchable & addable)
//   4. tax_type (searchable & addable)
//   5. hsn_sac_code (CBIC catalog + company saved lookup)
//   6. description (searchable & addable)
//   7. taxability_status (TAXABLE | EXEMPT | NIL_RATED | NON_GST | NEITHER_SUPPLY)
//      + Conditional: charge_mechanism (FCM | RCM) when TAXABLE
//      + Conditional: schedule_iii_para (PARA_1..PARA_10) when NEITHER_SUPPLY
//      + Conditional: non_gst_reason (SEC_9_1_ALCOHOLIC_LIQUOR | SEC_9_2_PETROLEUM_FIVE) when NON_GST
//   8. effective_from (strictly ISO YYYY-MM-DD, UI displays DD-MM-YYYY)
//   9. igst_rate, cgst_rate (auto), sgst_rate (auto), cess_rate (standalone)
//  10. Separate Legal Source fields:
//      act_name, section_no, notification_no, schedule_sl_no, circular_no, evidence_date (ISO YYYY-MM-DD)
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

const CHARGE_MECHANISMS = [
  { code: "FCM", label: "FCM (Forward Charge — Supplier Pays)" },
  { code: "RCM", label: "RCM (Reverse Charge — Recipient Pays)" },
  { code: "NA", label: "N/A (Non-Taxable)" }
];
const CHARGE_CODES = CHARGE_MECHANISMS.map(x => x.code);

const SCHEDULE_III_PARAS = [
  { code: "PARA_1", label: "Para 1 — Services by employee to employer in course of employment" },
  { code: "PARA_2", label: "Para 2 — Services by any court or Tribunal" },
  { code: "PARA_3", label: "Para 3 — Functions performed by MPs, MLAs, Panchayats, Constitutional posts" },
  { code: "PARA_4", label: "Para 4 — Funeral, burial, crematorium or mortuary services" },
  { code: "PARA_5", label: "Para 5 — Sale of land & completed building (subject to Sch II)" },
  { code: "PARA_6", label: "Para 6 — Actionable claims (other than specified actionable claims)" },
  { code: "PARA_7", label: "Para 7 — Supply of goods from non-taxable territory to another non-taxable territory" },
  { code: "PARA_8", label: "Para 8 — Warehoused goods before home consumption / high sea sales" },
  { code: "PARA_9", label: "Para 9 — Activity of apportionment of co-insurance premium (by lead insurer)" },
  { code: "PARA_10", label: "Para 10 — Services by insurer to reinsurer (ceding commission)" }
];
const SCH_III_CODES = SCHEDULE_III_PARAS.map(x => x.code);

const NON_GST_REASONS = [
  { code: "SEC_9_1_ALCOHOLIC_LIQUOR", label: "Sec 9(1) — Alcoholic Liquor for Human Consumption / ENA" },
  { code: "SEC_9_2_PETROLEUM_FIVE", label: "Sec 9(2) — 5 Petroleum Products (Crude, Petrol, HSD, ATF, Natural Gas)" }
];
const NON_GST_CODES = NON_GST_REASONS.map(x => x.code);

const TAX_SOURCE_TYPES = [
  { code: "ACT", label: "ACT" },
  { code: "SECTION", label: "SECTION" },
  { code: "NOTIFICATION", label: "NOTIFICATION" },
  { code: "CIRCULAR", label: "CIRCULAR" }
];
const VERIFY_STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED"];

const SECTION_DEFS = {
  gst_service_item: {
    key: "gst_service_item",
    label: "GST Rate Classification",
    table: "public.tcm_gst_service_item",
    prefix: "GSI-",
    exportFile: "GST-Rate-Classification",
    description: "Simple Excel-style GST Rate Classification with HSN/SAC lookup, FCM/RCM, conditional Schedule III/Non-GST fields, ISO effective dates & structured legal sources.",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto GSG/GSI", width: 12, readOnly: true },
      { key: "supply_type", header: "Type of Supply *", hint: "SERVICES / GOODS", width: 15, required: true, options: ["SERVICES", "GOODS"] },
      { key: "internal_code", header: "Mapping Code", hint: "Search/Add code", width: 15 },
      { key: "applicable_tags", header: "Applicable Ledgers / Tags", hint: "Comma-separated tags", width: 24 },
      { key: "classification_name", header: "Classification Name *", hint: "Search/Add name", width: 28, required: true },
      { key: "tax_type", header: "Tax Type *", hint: "Search/Add type", width: 20, required: true },
      { key: "hsn_sac_code", header: "HSN / SAC Code", hint: "e.g. 996511 / 8708", width: 15 },
      { key: "description", header: "Description of Goods / Services", hint: "Searchable & addable", width: 34 },
      { key: "taxability_status", header: "Taxability Status *", hint: "TAXABLE/EXEMPT/NIL_RATED/NON_GST/NEITHER_SUPPLY", width: 19, required: true, options: TAXABILITY_CODES },
      { key: "charge_mechanism", header: "RCM / Charge (FCM/RCM)", hint: "FCM/RCM if TAXABLE else NA", width: 17, options: CHARGE_CODES },
      { key: "schedule_iii_para", header: "Schedule III Para", hint: "Required if NEITHER_SUPPLY (PARA_1..PARA_10)", width: 18, options: ["", ...SCH_III_CODES] },
      { key: "non_gst_reason", header: "Non-GST Reason", hint: "Required if NON_GST", width: 26, options: ["", ...NON_GST_CODES] },
      { key: "effective_from", header: "Applicable From (YYYY-MM-DD) *", hint: "ISO YYYY-MM-DD", width: 18, required: true, date: true },
      { key: "igst_rate", header: "IGST %", hint: "Editable if TAXABLE", width: 9, numeric: true },
      { key: "cgst_rate", header: "CGST %", hint: "Auto IGST/2", width: 9, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST %", hint: "Auto IGST/2", width: 9, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Default 0", width: 9, numeric: true },
      { key: "act_name", header: "Act", hint: "e.g. CGST Act, 2017", width: 18 },
      { key: "section_no", header: "Section", hint: "e.g. Sec 9(1) / Sec 9(3)", width: 16 },
      { key: "notification_no", header: "Notification No.", hint: "Req. for TAXABLE/EXEMPT/NIL_RATED", width: 22 },
      { key: "schedule_sl_no", header: "Schedule & Sl. No.", hint: "Req. for TAXABLE/EXEMPT/NIL_RATED", width: 20 },
      { key: "circular_no", header: "Circular No. (Optional)", hint: "Optional circular", width: 20 },
      { key: "evidence_date", header: "Source / Notification Date (YYYY-MM-DD)", hint: "ISO YYYY-MM-DD", width: 20, date: true }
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
      charge_mechanism: "FCM",
      effective_from: "2022-07-18",
      igst_rate: 12,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "03/2022-CT(R)",
      schedule_sl_no: "Heading 9965 Sl. 9(iii)",
      circular_no: "177/09/2022-TRU",
      evidence_date: "2022-07-13"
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
      charge_mechanism: "RCM",
      effective_from: "2017-07-01",
      igst_rate: 5,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(3)",
      notification_no: "11/2017-CT(R) & 13/2017-CT(R)",
      schedule_sl_no: "Heading 9965 Sl. 9(iii) / Sl. 1",
      circular_no: "",
      evidence_date: "2017-06-28"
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
      charge_mechanism: "FCM",
      effective_from: "2017-07-01",
      igst_rate: 18,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "11/2017-CT(R)",
      schedule_sl_no: "Heading 9967 Sl. 11(ii)",
      circular_no: "",
      evidence_date: "2017-06-28"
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
      charge_mechanism: "NA",
      schedule_iii_para: "PARA_1",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 7(2) r/w Schedule III, Para 1",
      notification_no: "",
      schedule_sl_no: "Schedule III, Para 1",
      circular_no: "",
      evidence_date: "2017-07-01"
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
      charge_mechanism: "NA",
      non_gst_reason: "SEC_9_2_PETROLEUM_FIVE",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(2)",
      notification_no: "",
      schedule_sl_no: "",
      circular_no: "",
      evidence_date: "2017-07-01"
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
      charge_mechanism: "FCM",
      effective_from: "2017-07-01",
      igst_rate: 28,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "01/2017-CT(R)",
      schedule_sl_no: "Schedule IV Sl. 170",
      circular_no: "",
      evidence_date: "2017-06-28"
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
      charge_mechanism: "FCM",
      effective_from: "2017-07-01",
      igst_rate: 28,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "01/2017-CT(R)",
      schedule_sl_no: "Schedule IV Sl. 46",
      circular_no: "",
      evidence_date: "2017-06-28"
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
      charge_mechanism: "NA",
      effective_from: "2017-07-01",
      igst_rate: 0,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 11(1)",
      notification_no: "02/2017-CT(R)",
      schedule_sl_no: "Exempt Sch. Sl. 104",
      circular_no: "",
      evidence_date: "2017-06-28"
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
function normalizeTaxability(raw) {
  const rawTax = cleanText(raw.taxability_status, 30).toUpperCase().replace(/\s+/g, "_");
  if (TAXABILITY_CODES.includes(rawTax)) return rawTax;
  if (cleanText(raw.gst_applicable, 4).toUpperCase() === "NO") {
    const excl = cleanText(raw.exclusion_section, 40).toUpperCase();
    return excl === "SCHEDULE_III" ? "NEITHER_SUPPLY" : "NON_GST";
  }
  const legacyType = cleanText(raw.tax_type, 24).toUpperCase().replace(/\s+/g, "_");
  if (TAXABILITY_CODES.includes(legacyType)) return legacyType;
  return "TAXABLE";
}

function validateSectionPayload(sectionKey, raw = {}) {
  const eff = toIsoDate(raw.effective_from);
  if (sectionKey === "gst_service_item") {
    if (!eff) throw httpErr(400, "APPLICABLE FROM DATE IS REQUIRED IN ISO YYYY-MM-DD FORMAT");

    const st = cleanText(raw.supply_type, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(st)) throw httpErr(400, "TYPE OF SUPPLY MUST BE SERVICES OR GOODS");

    const name = cleanText(raw.classification_name, 200);
    if (!name) throw httpErr(400, "CLASSIFICATION NAME IS REQUIRED");

    const taxability = normalizeTaxability(raw);
    const taxTypeLabel = cleanText(raw.tax_type, 120) || (st === "GOODS" ? "Goods" : "Services");
    const hsn = cleanText(raw.hsn_sac_code, 20);
    if (hsn && !/^\d{2}(\d{2}(\d{2}(\d{2})?)?)?$/.test(hsn)) {
      throw httpErr(400, "HSN / SAC CODE MUST BE 2, 4, 6, OR 8 DIGITS ONLY");
    }
    if (taxability !== "NEITHER_SUPPLY" && !hsn) {
      throw httpErr(400, "HSN / SAC CODE IS REQUIRED (2, 4, 6, OR 8 DIGITS)");
    }

    const isTaxable = taxability === "TAXABLE";
    const needsNotif = ["TAXABLE", "EXEMPT", "NIL_RATED"].includes(taxability);

    // Charge mechanism (FCM | RCM) required for TAXABLE
    let chargeMech = cleanText(raw.charge_mechanism, 10).toUpperCase();
    if (isTaxable) {
      if (!["FCM", "RCM"].includes(chargeMech)) throw httpErr(400, "CHARGE MECHANISM (FCM OR RCM) IS REQUIRED FOR TAXABLE SUPPLIES");
    } else {
      chargeMech = "NA";
    }

    // Conditional Schedule III Para (required for NEITHER_SUPPLY)
    let schPara = cleanText(raw.schedule_iii_para, 20).toUpperCase().replace(/\s+/g, "_");
    if (taxability === "NEITHER_SUPPLY") {
      if (!SCH_III_CODES.includes(schPara)) throw httpErr(400, "SCHEDULE III PARA (PARA_1 TO PARA_10) IS REQUIRED FOR NEITHER_SUPPLY");
    } else {
      schPara = "";
    }

    // Conditional Non-GST Reason (required for NON_GST)
    let nonGstReason = cleanText(raw.non_gst_reason, 40).toUpperCase();
    if (taxability === "NON_GST") {
      if (!NON_GST_CODES.includes(nonGstReason)) throw httpErr(400, "NON-GST REASON (SEC_9_1_ALCOHOLIC_LIQUOR OR SEC_9_2_PETROLEUM_FIVE) IS REQUIRED FOR NON_GST");
    } else {
      nonGstReason = "";
    }

    // Structured Legal Source fields (no single dropdown, no RULE source)
    const actName = cleanText(raw.act_name, 120) || "CGST Act, 2017";
    const sectionNo = cleanText(raw.section_no, 80);
    const notifNo = cleanText(raw.notification_no, 160);
    const schedSlNo = cleanText(raw.schedule_sl_no, 160);
    const circularNo = cleanText(raw.circular_no, 160);
    const srcDateRaw = cleanText(raw.evidence_date ?? raw.source_date, 30);
    const srcDate = srcDateRaw ? toIsoDate(srcDateRaw) : null;
    if (srcDateRaw && !srcDate) throw httpErr(400, "SOURCE / NOTIFICATION DATE MUST BE VALID ISO YYYY-MM-DD");

    if (needsNotif) {
      if (!notifNo) throw httpErr(400, `NOTIFICATION NO. IS REQUIRED FOR ${taxability}`);
      if (!schedSlNo) throw httpErr(400, `SCHEDULE & SL. NO. IS REQUIRED FOR ${taxability}`);
    }

    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    const rawCgstSupplied = raw.cgst_rate !== undefined && raw.cgst_rate !== null && String(raw.cgst_rate).trim() !== "";
    const rawSgstSupplied = raw.sgst_rate !== undefined && raw.sgst_rate !== null && String(raw.sgst_rate).trim() !== "";
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "IGST % MUST BE 0–100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "CESS % MUST BE 0–400");
    if (isTaxable && (rawCgstSupplied || rawSgstSupplied)) {
      const cVal = toNum(raw.cgst_rate, 0);
      const sVal = toNum(raw.sgst_rate, 0);
      if (Number.isNaN(cVal) || Number.isNaN(sVal)) throw httpErr(400, "CGST % AND SGST % MUST BE VALID NUMBERS");
      if (Math.abs((cVal + sVal) - rawIgst) > 0.02) {
        throw httpErr(400, `GST RATE MISMATCH: CGST (${cVal}) + SGST (${sVal}) must equal IGST (${rawIgst})`);
      }
    }
    const split = isTaxable ? autoSplitGst(rawIgst) : { igst_rate: 0, cgst_rate: 0, sgst_rate: 0 };

    // Applicable tags / ledgers (multi-select comma-separated)
    const rawTags = Array.isArray(raw.applicable_tags)
      ? raw.applicable_tags
      : String(raw.applicable_tags ?? "").split(",");
    const applicableTags = Array.from(new Set(rawTags.map(t => cleanText(t, 80)).filter(Boolean))).join(", ");

    // Backward-compat derived columns
    const gstApplicable = (taxability === "NON_GST" || taxability === "NEITHER_SUPPLY") ? "NO" : "YES";
    const exclusionSection = taxability === "NEITHER_SUPPLY" ? "SCHEDULE_III"
      : taxability === "NON_GST" ? (nonGstReason === "SEC_9_1_ALCOHOLIC_LIQUOR" ? "ALCOHOLIC_LIQUOR" : "SEC_9_2_PETROLEUM_FIVE")
      : taxability === "EXEMPT" ? "NOTIFICATION_EXEMPT" : "NONE";
    const derivedRef = notifNo || (schPara ? `Schedule III ${schPara.replace("_", " ")}` : nonGstReason) || sectionNo;
    const reqStatus = cleanText(raw.verification_status, 24).toUpperCase();
    const verificationStatus = VERIFY_STATUSES.includes(reqStatus) ? reqStatus : (derivedRef ? "APPROVED" : "DRAFT");

    return {
      gst_applicable: gstApplicable,
      exclusion_section: exclusionSection,
      supply_type: st,
      internal_code: cleanText(raw.internal_code, 60).toUpperCase(),
      applicable_tags: applicableTags,
      classification_name: name,
      tax_type: taxTypeLabel,
      hsn_sac_code: hsn,
      description: cleanText(raw.description, 800),
      taxability_status: taxability,
      charge_mechanism: chargeMech,
      schedule_iii_para: schPara,
      non_gst_reason: nonGstReason,
      effective_from: eff,
      igst_rate: split.igst_rate,
      cgst_rate: split.cgst_rate,
      sgst_rate: split.sgst_rate,
      cess_rate: isTaxable ? round2(rawCess) : 0,
      act_name: actName,
      section_no: sectionNo,
      notification_no: notifNo,
      schedule_sl_no: schedSlNo,
      circular_no: circularNo,
      evidence_source_type: notifNo ? "NOTIFICATION" : circularNo ? "CIRCULAR" : sectionNo ? "SECTION" : "ACT",
      evidence_ref_no: derivedRef,
      evidence_date: srcDate,
      evidence_link: cleanText(raw.evidence_link, 300),
      evidence_summary: cleanText(raw.evidence_summary, 600),
      verification_status: verificationStatus,
      approval_remarks: cleanText(raw.approval_remarks, 400),
      rate_notification_no: notifNo || derivedRef,
      is_active: raw.is_active !== false
    };
  }

  const fallbackEff = eff || new Date().toISOString().slice(0, 10);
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
      effective_from: fallbackEff, description: cleanText(raw.description, 1000),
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
      effective_from: fallbackEff, description: cleanText(raw.description, 1000),
      is_active: raw.is_active !== false
    };
  }

  throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
}

function attachRateStatus(rows, asOfDate = new Date().toISOString().slice(0, 10)) {
  const cutoffIso = toIsoDate(asOfDate) || new Date().toISOString().slice(0, 10);
  const groups = new Map();
  for (const r of rows) {
    const taxability = TAXABILITY_CODES.includes(String(r.taxability_status || "").toUpperCase())
      ? String(r.taxability_status).toUpperCase()
      : normalizeTaxability(r);
    const effIso = toIsoDate(r.effective_from) || String(r.effective_from || "").slice(0, 10);
    const srcIso = r.evidence_date ? (toIsoDate(r.evidence_date) || String(r.evidence_date).slice(0, 10)) : "";
    const charge = r.charge_mechanism || (taxability === "TAXABLE" ? "FCM" : "NA");
    const hsnKey = String(r.hsn_sac_code || "").trim().toUpperCase();
    const mapKey = String(r.internal_code || r.classification_name || "").trim().toUpperCase();
    const chargeKey = String(charge || "NA").trim().toUpperCase();
    const key = `${hsnKey}::${mapKey}::${chargeKey}`;
    const enriched = {
      ...r,
      taxability_status: taxability,
      charge_mechanism: charge,
      schedule_iii_para: r.schedule_iii_para || "",
      non_gst_reason: r.non_gst_reason || "",
      act_name: r.act_name || "CGST Act, 2017",
      section_no: r.section_no || "",
      notification_no: r.notification_no || (taxability === "TAXABLE" || taxability === "EXEMPT" || taxability === "NIL_RATED" ? (r.rate_notification_no || "") : ""),
      schedule_sl_no: r.schedule_sl_no || "",
      circular_no: r.circular_no || "",
      effective_from: effIso,
      evidence_date: srcIso,
      rate_status: "HISTORY"
    };
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(enriched);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => {
      if (b.effective_from !== a.effective_from) return b.effective_from.localeCompare(a.effective_from);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    let activeAssigned = false;
    for (const item of list) {
      if (item.effective_from > cutoffIso) item.rate_status = "UPCOMING";
      else if (!activeAssigned) { item.rate_status = "ACTIVE"; activeAssigned = true; }
      else item.rate_status = "HISTORY";
      out.push(item);
    }
  }
  out.sort((a, b) => {
    const order = { ACTIVE: 0, UPCOMING: 1, HISTORY: 2 };
    const oa = order[a.rate_status] ?? 9;
    const ob = order[b.rate_status] ?? 9;
    if (oa !== ob) return oa - ob;
    if (b.effective_from !== a.effective_from) return b.effective_from.localeCompare(a.effective_from);
    return Number(b.id || 0) - Number(a.id || 0);
  });
  return out;
}

function buildSuggestions(rows, draftOpts = []) {
  const uniq = arr => Array.from(new Set(arr.map(x => String(x || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const draftsByKey = {};
  for (const d of (draftOpts || [])) {
    if (!draftsByKey[d.field_key]) draftsByKey[d.field_key] = [];
    draftsByKey[d.field_key].push(d.field_value);
  }
  const tagVals = [];
  for (const r of rows) {
    String(r.applicable_tags || "").split(",").forEach(t => { if (t.trim()) tagVals.push(t.trim()); });
  }
  return {
    mappingCodes: uniq([...rows.map(r => r.internal_code), ...(draftsByKey.internal_code || [])]),
    applicableTags: uniq(["Freight Income", "Fuel Expense", "Vehicle Repair", "Tyre Purchase", "Godown Rent", "Salary & Wages", "Insurance Premium", "Driver Welfare", ...tagVals, ...(draftsByKey.applicable_tags || [])]),
    classificationNames: uniq([...rows.map(r => r.classification_name), ...(draftsByKey.classification_name || [])]),
    taxTypes: uniq(["Goods", "Services", "GTA Freight Service", "Warehousing Service", "Vehicle Spare Parts", "Tyres & Tubes", "Petroleum Fuel (Non-GST)", "Schedule III Non-Supply", "Exempt Goods", "Exempt Services", "Repair & Maintenance", "Insurance", "Consultancy / Audit", "Rent / Lease", ...rows.map(r => r.tax_type), ...(draftsByKey.tax_type || [])]),
    hsnCodes: uniq([...rows.map(r => r.hsn_sac_code), ...(draftsByKey.hsn_sac_code || [])]),
    descriptions: uniq([...rows.map(r => r.description), ...(draftsByKey.description || [])]),
    acts: uniq(["CGST Act, 2017", "IGST Act, 2017", "UTGST Act, 2017", "GST (Compensation to States) Act, 2017", ...rows.map(r => r.act_name), ...(draftsByKey.act_name || [])]),
    sections: uniq(["Sec 9(1)", "Sec 9(2)", "Sec 9(3)", "Sec 9(4)", "Sec 9(5)", "Sec 11(1)", "Sec 7(2) r/w Schedule III, Para 1", "Sec 16(1) IGST", ...rows.map(r => r.section_no), ...(draftsByKey.section_no || [])]),
    notifications: uniq(["01/2017-CT(R)", "02/2017-CT(R)", "11/2017-CT(R)", "12/2017-CT(R)", "13/2017-CT(R)", "03/2022-CT(R)", ...rows.map(r => r.notification_no), ...(draftsByKey.notification_no || [])]),
    scheduleSlNos: uniq(["Heading 9965 Sl. 9(iii)", "Heading 9965 Sl. 9(iii) / Sl. 1", "Heading 9967 Sl. 11(ii)", "Schedule III, Para 1", "Schedule IV Sl. 170", "Schedule IV Sl. 46", "Exempt Sch. Sl. 104", ...rows.map(r => r.schedule_sl_no), ...(draftsByKey.schedule_sl_no || [])]),
    circulars: uniq(["177/09/2022-TRU", ...rows.map(r => r.circular_no), ...(draftsByKey.circular_no || [])])
  };
}

function mergeHsnLookup(query, supplyType, companyRows = []) {
  const q = String(query || "").trim().toLowerCase();
  const st = String(supplyType || "").trim().toUpperCase();
  const seen = new Set();
  const results = [];

  for (const r of companyRows) {
    const code = String(r.hsn_sac_code || "").trim();
    if (!code) continue;
    if (st && (st === "GOODS" || st === "SERVICES") && r.supply_type !== st) continue;
    const desc = String(r.description || r.classification_name || "").trim();
    if (q && !code.toLowerCase().includes(q) && !desc.toLowerCase().includes(q) && !String(r.classification_name || "").toLowerCase().includes(q)) continue;
    const k = `${r.supply_type}:${code}`;
    if (seen.has(k)) continue;
    seen.add(k);
    results.push({ code, type: r.supply_type, description: desc, defaultRate: Number(r.igst_rate || 0), source: "COMPANY_SAVED" });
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
    .filter(r => (toIsoDate(r.effective_from) || String(r.effective_from || "").slice(0, 10)) <= dateStr)
    .sort((a, b) => {
      const da = toIsoDate(a.effective_from) || String(a.effective_from || "").slice(0, 10);
      const db = toIsoDate(b.effective_from) || String(b.effective_from || "").slice(0, 10);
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
    charge_mechanism: best.charge_mechanism || ((best.taxability_status || normalizeTaxability(best)) === "TAXABLE" ? "FCM" : "NA"),
    schedule_iii_para: best.schedule_iii_para || "",
    non_gst_reason: best.non_gst_reason || "",
    igst_rate: Number(best.igst_rate || 0),
    cgst_rate: Number(best.cgst_rate || 0),
    sgst_rate: Number(best.sgst_rate || 0),
    cess_rate: Number(best.cess_rate || 0),
    effective_from: toIsoDate(best.effective_from) || String(best.effective_from || "").slice(0, 10),
    as_of_date: dateStr,
    act_name: best.act_name || "CGST Act, 2017",
    section_no: best.section_no || "",
    notification_no: best.notification_no || best.evidence_ref_no || "",
    schedule_sl_no: best.schedule_sl_no || "",
    circular_no: best.circular_no || "",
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
      chargeMechanisms: CHARGE_MECHANISMS,
      scheduleIIIParas: SCHEDULE_III_PARAS,
      nonGstReasons: NON_GST_REASONS,
      taxSourceTypes: TAX_SOURCE_TYPES,
      verifyStatuses: VERIFY_STATUSES
    }
  };
}

async function buildWorkbook(sectionKey, rows = [], mode = "template") {
  const def = SECTION_DEFS[sectionKey];
  if (!def) throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  const isGst = sectionKey === "gst_service_item";
  const sheetName = isGst ? "GST_Master_Upload" : def.label.replace(/[^\w\s-]/g, "").slice(0, 30);

  if (mode === "template") {
    const ins = wb.addWorksheet("Instructions");
    ins.columns = [{ header: "Section", key: "k", width: 30 }, { header: "Details / Rule", key: "v", width: 84 }];
    ins.getRow(1).eachCell(cell => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });
    ins.getRow(1).height = 24;
    const guide = [
      ["Screen", `${def.label} (TCM-01)`],
      ["Upload Sheet", `Fill your data in the '${sheetName}' sheet starting from Row 2. Do not rename column headers.`],
      ["Mandatory Fields (*)", def.columns.filter(c => c.required).map(c => c.header).join(", ")],
      ["Nature of Supply Dropdown", "SERVICES or GOODS (use dropdown in sheet)."],
      ["Taxability Dropdown", "TAXABLE | EXEMPT | NIL_RATED | NON_GST | NEITHER_SUPPLY"],
      ["RCM / Charge Dropdown", "FCM (Forward Charge) | RCM (Reverse Charge) | NA (Non-Taxable)"],
      ["HSN / SAC Format", "Digits only — 2, 4, 6, or 8 digits (e.g. 996511 or 8708). Required unless NEITHER_SUPPLY."],
      ["Date Format", "ISO YYYY-MM-DD (e.g. 2026-04-01) or DD-MM-YYYY."],
      ["GST Rate Rule", "IGST % must be 0–100. If CGST/SGST are provided, CGST + SGST must equal IGST."],
      ["Applicable Ledgers / Tags", "Optional comma-separated tags (e.g. Freight Income, GTA Expense)."],
      ["Import Behavior", "Valid rows are validated in preview and imported as DRAFT status by default."]
    ];
    guide.forEach(([k, v]) => ins.addRow({ k, v }));
    ins.eachRow((row, idx) => {
      if (idx === 1) return;
      row.eachCell(cell => {
        cell.border = { top: { style: "thin", color: { argb: "FFCBD5E1" } }, bottom: { style: "thin", color: { argb: "FFCBD5E1" } }, left: { style: "thin", color: { argb: "FFCBD5E1" } }, right: { style: "thin", color: { argb: "FFCBD5E1" } } };
        cell.alignment = { vertical: "middle", wrapText: true };
      });
    });
  }

  const exportCols = mode === "export"
    ? [...def.columns,
        { key: "verification_status", header: "Status", width: 16 },
        { key: "effective_from", header: "Effective Date", width: 15, date: true },
        { key: "evidence_ref_no", header: "Evidence Ref", width: 26 }
      ]
    : def.columns.filter(c => !c.readOnly || c.key === "cgst_rate" || c.key === "sgst_rate");

  const ws = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 1 }] });
  const colsToWrite = exportCols;

  const h = ws.getRow(1);
  colsToWrite.forEach((c, i) => {
    const cell = h.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 10.5, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.readOnly ? "FF334155" : "FF193247" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { top: { style: "thin", color: { argb: "FF0F2130" } }, bottom: { style: "medium", color: { argb: "FF0F2130" } }, left: { style: "thin", color: { argb: "FF334155" } }, right: { style: "thin", color: { argb: "FF334155" } } };
  });
  h.height = 30;

  if (mode === "template") {
    const sample = isGst ? {
      supply_type: "SERVICES",
      internal_code: "SRV-SAMPLE-18",
      applicable_tags: "Freight Income, Logistics",
      classification_name: "Sample Logistics Service",
      tax_type: "GTA Freight Service",
      hsn_sac_code: "996511",
      description: "Sample road freight service row — replace or delete before uploading",
      taxability_status: "TAXABLE",
      charge_mechanism: "FCM",
      schedule_iii_para: "",
      non_gst_reason: "",
      effective_from: "2026-04-01",
      igst_rate: 18,
      cgst_rate: 9,
      sgst_rate: 9,
      cess_rate: 0,
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "11/2017-CT(R)",
      schedule_sl_no: "Heading 9965 Sl. 9(iii)",
      circular_no: "",
      evidence_date: "2026-04-01"
    } : (PRESETS[sectionKey]?.[0] || {});
    const sr = ws.getRow(2);
    colsToWrite.forEach((c, idx) => {
      const val = sample[c.key];
      const cell = sr.getCell(idx + 1);
      cell.value = c.numeric ? Number(val || 0) : (val ?? "");
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F9FF" } };
      cell.font = { size: 10, color: { argb: "FF0F2130" } };
      cell.border = { bottom: { style: "thin", color: { argb: "FFCBD5E1" } }, left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } } };
    });
  } else if (rows.length) {
    rows.forEach((rec, i) => {
      const dr = ws.getRow(i + 2);
      const stripe = i % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
      colsToWrite.forEach((c, idx) => {
        const val = rec[c.key];
        const cell = dr.getCell(idx + 1);
        cell.value = c.numeric ? Number(val || 0) : sanitizeExcelText(c.date ? (toIsoDate(val) || "") : (val ?? ""));
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: stripe } };
        cell.font = { size: 10, color: { argb: "FF0F2130" } };
        cell.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } }, left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } } };
      });
    });
  }

  // Auto-fit column widths
  colsToWrite.forEach((c, i) => {
    let maxLen = String(c.header || "").length + 2;
    for (let r = 2; r <= Math.min(ws.rowCount, 500); r++) {
      const v = ws.getRow(r).getCell(i + 1).value;
      const len = String(v ?? "").length;
      if (len > maxLen) maxLen = len;
    }
    ws.getColumn(i + 1).width = Math.max(c.width || 12, Math.min(48, maxLen + 2));
  });

  // Hidden lists for Excel dropdown validations (Nature of Supply, Taxability, RCM, etc.)
  const listWs = wb.addWorksheet("_LISTS", { state: "veryHidden" });
  colsToWrite.forEach((c, i) => {
    if (Array.isArray(c.options) && c.options.length) {
      c.options.forEach((opt, rIdx) => { listWs.getCell(rIdx + 1, i + 1).value = opt; });
      const colL = ws.getColumn(i + 1).letter;
      for (let r = 2; r <= Math.max(250, rows.length + 50); r++) {
        ws.getCell(r, i + 1).dataValidation = {
          type: "list",
          allowBlank: !c.required,
          formulae: [`_LISTS!$${colL}$1:$${colL}$${c.options.length}`]
        };
      }
    }
  });

  const meta = wb.addWorksheet("_TCM_META", { state: "veryHidden" });
  meta.addRow(["module", "TCM-01"]);
  meta.addRow(["section_key", sectionKey]);
  meta.addRow(["version", "2"]);
  return wb;
}

async function buildErrorReportWorkbook(def, invalidRows = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  const ws = wb.addWorksheet("Import_Errors", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Excel Row #", key: "rowNum", width: 14 },
    { header: "HSN / SAC", key: "hsn", width: 16 },
    { header: "Classification Name", key: "name", width: 32 },
    { header: "Validation Error Message", key: "reason", width: 70 }
  ];
  ws.getRow(1).eachCell(cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF8C1D18" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  ws.getRow(1).height = 24;
  invalidRows.forEach(err => {
    ws.addRow({
      rowNum: err.rowNum || err.row || "",
      hsn: err.hsn || "",
      name: err.name || "",
      reason: err.reason || err.message || "Validation error"
    });
  });
  return wb;
}

async function parseWorkbook(sectionKey, buf, opts = {}) {
  const def = SECTION_DEFS[sectionKey];
  if (!def) throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const meta = wb.getWorksheet("_TCM_META");
  if (meta) {
    let found = "";
    meta.eachRow(row => {
      if (String(row.getCell(1).value || "").trim().toLowerCase() === "section_key") found = String(row.getCell(2).value || "").trim().toLowerCase();
    });
    if (found && found !== sectionKey) throw httpErr(400, `WRONG TEMPLATE! Expected "${sectionKey}", got "${found}".`);
  }

  const ws = wb.getWorksheet("GST_Master_Upload")
    || wb.worksheets.find(s => !s.name.startsWith("_") && s.name.toLowerCase() !== "instructions")
    || wb.worksheets[0];
  if (!ws) throw httpErr(400, "No data worksheet found inside Excel file.");

  // Map headers flexibly (supports new 1-row template, export sheet, and legacy 2-header template)
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const headerMap = {};
  const colAliases = {};
  def.columns.forEach(c => {
    colAliases[norm(c.key)] = c.key;
    colAliases[norm(c.header)] = c.key;
  });
  colAliases["natureofsupply"] = "supply_type";
  colAliases["natureofsupplyservicesgoods"] = "supply_type";
  colAliases["typeofsupply"] = "supply_type";
  colAliases["taxability"] = "taxability_status";
  colAliases["rcm"] = "charge_mechanism";
  colAliases["chargefcmrcm"] = "charge_mechanism";
  colAliases["rcmchargefcmrcm"] = "charge_mechanism";
  colAliases["hsnsac"] = "hsn_sac_code";
  colAliases["hsncode"] = "hsn_sac_code";
  colAliases["applicablefrom"] = "effective_from";
  colAliases["effectivedate"] = "effective_from";
  colAliases["applicableledgerstags"] = "applicable_tags";

  const hdrRow = ws.getRow(1);
  hdrRow.eachCell((cell, colNum) => {
    const key = colAliases[norm(cell.value)];
    if (key) headerMap[colNum] = key;
  });

  // Detect legacy 2-header-row template (row 2 has hint text like "ISO YYYY-MM-DD")
  const row2Text = String(ws.getRow(2).values?.join(" ") || "");
  const startRow = /Search\/Add|Auto GSG|Editable if TAXABLE/i.test(row2Text) ? 3 : 2;
  const forceDraft = String(opts.importStatus || "DRAFT").toUpperCase() === "DRAFT";

  const validRows = [], invalidRows = [];
  for (let r = startRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = {};
    let hasAny = false;
    if (Object.keys(headerMap).length >= 3) {
      Object.entries(headerMap).forEach(([colNum, key]) => {
        const raw = row.getCell(Number(colNum)).value;
        const val = raw instanceof Date ? raw.toISOString().slice(0, 10) : (raw && typeof raw === "object" && raw.result !== undefined ? raw.result : raw);
        const s = val === null || val === undefined ? "" : String(val).trim();
        if (s !== "" && key !== "record_code") hasAny = true;
        obj[key] = s;
      });
    } else {
      def.columns.forEach((c, idx) => {
        const raw = row.getCell(idx + 1).value;
        const val = raw instanceof Date ? raw.toISOString().slice(0, 10) : (raw && typeof raw === "object" && raw.result !== undefined ? raw.result : raw);
        const s = val === null || val === undefined ? "" : String(val).trim();
        if (s !== "" && !c.readOnly) hasAny = true;
        obj[c.key] = s;
      });
    }
    if (!hasAny) continue;
    if (validRows.length + invalidRows.length >= MAX_IMPORT_ROWS) break;
    try {
      const checked = validateSectionPayload(sectionKey, obj);
      if (forceDraft && sectionKey === "gst_service_item") checked.verification_status = "DRAFT";
      validRows.push({ rowNum: r, data: checked });
    } catch (e) {
      invalidRows.push({
        rowNum: r,
        hsn: cleanText(obj.hsn_sac_code, 20),
        name: cleanText(obj.classification_name || obj.title, 120),
        reason: e.message
      });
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
          verified_by: "SYSTEM_PRESET", verified_at: now,
          is_system_preset: true, version: 1,
          created_by: "SYSTEM_PRESET", updated_by: "SYSTEM_PRESET", created_at: now, updated_at: now
        });
      }
    }
    demoStores.set(cid, { sections, seq, draftValues: [] });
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
    if (req.method === "GET" && urlPath === base + "/meta") return sendJson(res, 200, getMeta());
    if (req.method === "GET" && urlPath === base + "/hsn-lookup") {
      const u = new URL(req.url, "http://localhost");
      return sendJson(res, 200, { success: true, items: mergeHsnLookup(u.searchParams.get("q") || "", u.searchParams.get("supply_type") || "", st.sections.gst_service_item) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-suggestions") {
      return sendJson(res, 200, { success: true, ...buildSuggestions(st.sections.gst_service_item, st.draftValues) });
    }
    if (req.method === "POST" && urlPath === base + "/draft-value") {
      const d = await readBody(req);
      const fk = cleanText(d.field_key, 80);
      const fv = cleanText(d.field_value, 400);
      if (!fk || !fv) return deny(res, 400, "FIELD KEY AND VALUE REQUIRED");
      if (!st.draftValues.some(x => x.field_key === fk && x.field_value.toLowerCase() === fv.toLowerCase())) {
        st.draftValues.push({ field_key: fk, field_value: fv, status: "DRAFT" });
      }
      return sendJson(res, 200, { success: true, field_key: fk, field_value: fv, status: "DRAFT" });
    }
    if (req.method === "GET" && urlPath === base + "/gst-rate-lookup") {
      const u = new URL(req.url, "http://localhost");
      const match = lookupEffectiveRate(st.sections.gst_service_item, u.searchParams.get("hsn") || "", u.searchParams.get("date") || new Date().toISOString().slice(0, 10));
      return sendJson(res, 200, { success: true, found: Boolean(match), rate: match });
    }

    if (req.method === "GET" && urlPath === base + "/gst-register") {
      const u = new URL(req.url, "http://localhost");
      const dir = String(u.searchParams.get("direction") || "").toUpperCase();
      const rows = (gstStore?.gstTx || []).filter(t => {
        if (dir === "OUTWARD") return t.voucher_type === "SALES";
        if (dir === "INWARD") return t.voucher_type === "PURCHASE";
        return true;
      });
      return sendJson(res, 200, {
        success: true, rows,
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

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx|error-report\.xlsx))?$/);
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
    if ((req.method === "POST" || req.method === "GET") && sub === "export.xlsx") {
      const d = req.method === "POST" ? await readBody(req).catch(() => ({})) : {};
      const idSet = Array.isArray(d?.ids) && d.ids.length ? new Set(d.ids.map(Number)) : null;
      const list = idSet ? rows.filter(r => idSet.has(Number(r.id))) : rows;
      const wb = await buildWorkbook(sectionKey, sectionKey === "gst_service_item" ? attachRateStatus(list) : list, "export");
      return sendXlsx(res, `${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "error-report.xlsx") {
      const d = await readBody(req).catch(() => ({}));
      const wb = await buildErrorReportWorkbook(def, Array.isArray(d?.errors) ? d.errors : []);
      return sendXlsx(res, `${def.exportFile}-Error-Report.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "import.xlsx") {
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const importStatus = String(d?.importStatus || "DRAFT").toUpperCase() === "APPROVED" ? "APPROVED" : "DRAFT";
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseWorkbook(sectionKey, buf, { importStatus });
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      const now = new Date().toISOString();
      let importedCount = 0;
      for (const vr of parsed.validRows) {
        const code = nextDemoCode(rows, codePrefixFor(sectionKey, vr.data));
        rows.unshift({ id: st.seq[sectionKey]++, company_id: cid, record_code: code, ...vr.data, verification_status: importStatus, verified_by: actor, verified_at: now, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now });
        importedCount++;
      }
      return sendJson(res, 201, { success: true, mode: "commit", importedCount, importStatus, invalidRows: parsed.invalidRows, message: `Imported ${importedCount} row(s) as ${importStatus} into ${def.label}.` });
    }
    if (req.method === "POST" && sub === "bulk-delete") {
      const d = await readBody(req);
      const idList = (Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isFinite(n) && n > 0);
      if (!idList.length) return deny(res, 400, "NO ROWS SELECTED");
      const idSet = new Set(idList);
      const protectedRows = [];
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (!idSet.has(Number(rows[i].id))) continue;
        if (rows[i].is_system_preset) { protectedRows.push({ id: rows[i].id, code: rows[i].record_code, reason: "Read-only system preset" }); continue; }
        rows.splice(i, 1); deletedCount++;
      }
      return sendJson(res, 200, { success: true, deletedCount, protected: protectedRows, message: `Deleted ${deletedCount} row(s)` + (protectedRows.length ? `. ${protectedRows.length} system preset(s) are locked and cannot be deleted.` : ".") });
    }
    if (req.method === "GET" && !recId && !sub) {
      const u = new URL(req.url, "http://localhost");
      const asOf = toIsoDate(u.searchParams.get("as_of")) || new Date().toISOString().slice(0, 10);
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(rows, asOf) : rows;
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, as_of: asOf, rows: outRows,
        suggestions: sectionKey === "gst_service_item" ? buildSuggestions(rows, st.draftValues) : null,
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
      const rec = { id: st.seq[sectionKey]++, company_id: cid, record_code: code, ...val, verified_by: actor, verified_at: now, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now };
      rows.unshift(rec);
      return sendJson(res, 201, { success: true, record: rec, message: `Saved ${code}.` });
    }
    if (recId && req.method === "POST" && sub === "clone") {
      const src = rows.find(r => Number(r.id) === recId);
      if (!src) return deny(res, 404, "RECORD NOT FOUND");
      const code = nextDemoCode(rows, codePrefixFor(sectionKey, src));
      const now = new Date().toISOString();
      const clone = { ...src, id: st.seq[sectionKey]++, record_code: code, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now };
      if (clone.classification_name) clone.classification_name += " (Copy)";
      rows.unshift(clone);
      return sendJson(res, 201, { success: true, record: clone, message: `Cloned ${src.record_code} → ${code}.` });
    }
    if (recId && req.method === "PATCH" && !sub) {
      const rec = rows.find(r => Number(r.id) === recId);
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
  gst_service_item: [
    "gst_applicable","exclusion_section","supply_type","internal_code","applicable_tags","classification_name",
    "description","hsn_sac_code","taxability_status","charge_mechanism","schedule_iii_para",
    "non_gst_reason","act_name","section_no","notification_no","schedule_sl_no","circular_no",
    "evidence_source_type","evidence_ref_no","evidence_date","evidence_link","evidence_summary",
    "verification_status","approval_remarks","tax_type","igst_rate","cgst_rate","sgst_rate",
    "cess_rate","rate_notification_no","effective_from","is_active"
  ],
  accounting_standards: ["standard_type","standard_number","title","applicability","authority_ref","effective_from","description","is_active"],
  companies_act: ["category","section_no","title","applicability","filing_form","effective_from","description","is_active"]
};

let schemaReady = false;
async function ensureSchema(pool) {
  if (schemaReady) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS public.tcm_accounting_standards (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, standard_type TEXT NOT NULL, standard_number TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL', effective_from DATE NOT NULL, authority_ref TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_companies_act (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, category TEXT NOT NULL, section_no TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL_COMPANIES', filing_form TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_gst_service_item (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, gst_applicable TEXT NOT NULL, exclusion_section TEXT NOT NULL DEFAULT 'NONE', supply_type TEXT NOT NULL, internal_code TEXT NOT NULL DEFAULT '', applicable_tags TEXT NOT NULL DEFAULT '', classification_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', hsn_sac_code TEXT NOT NULL DEFAULT '', taxability_status TEXT NOT NULL DEFAULT 'TAXABLE', charge_mechanism TEXT NOT NULL DEFAULT 'FCM', schedule_iii_para TEXT NOT NULL DEFAULT '', non_gst_reason TEXT NOT NULL DEFAULT '', act_name TEXT NOT NULL DEFAULT 'CGST Act, 2017', section_no TEXT NOT NULL DEFAULT '', notification_no TEXT NOT NULL DEFAULT '', schedule_sl_no TEXT NOT NULL DEFAULT '', circular_no TEXT NOT NULL DEFAULT '', evidence_source_type TEXT NOT NULL DEFAULT 'NOTIFICATION', evidence_ref_no TEXT NOT NULL DEFAULT '', evidence_date DATE NULL, evidence_link TEXT NOT NULL DEFAULT '', evidence_summary TEXT NOT NULL DEFAULT '', verification_status TEXT NOT NULL DEFAULT 'DRAFT', verified_by TEXT NOT NULL DEFAULT '', verified_at TIMESTAMPTZ NULL, approval_remarks TEXT NOT NULL DEFAULT '', tax_type TEXT NOT NULL DEFAULT 'Goods', igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0, rate_notification_no TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS applicable_tags TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS taxability_status TEXT NOT NULL DEFAULT 'TAXABLE'`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS charge_mechanism TEXT NOT NULL DEFAULT 'FCM'`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS schedule_iii_para TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS non_gst_reason TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS act_name TEXT NOT NULL DEFAULT 'CGST Act, 2017'`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS section_no TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS notification_no TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS schedule_sl_no TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE public.tcm_gst_service_item ADD COLUMN IF NOT EXISTS circular_no TEXT NOT NULL DEFAULT ''`,
    `CREATE TABLE IF NOT EXISTS public.erp_tcm_draft_values (draft_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, field_key VARCHAR(80) NOT NULL, field_value VARCHAR(400) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'DRAFT', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, field_key, field_value))`
  ];
  for (const s of ddl) await pool.query(s);
  schemaReady = true;
}

const seededPg = new Set();
async function seedPg(pool, cid) {
  if (seededPg.has(cid)) return;
  // Clean up any stale duplicate system preset row for LED-SALARY marked NON_GST
  await pool.query(
    `DELETE FROM public.tcm_gst_service_item WHERE company_id=$1 AND is_system_preset=TRUE AND internal_code='LED-SALARY' AND record_code <> 'GSI-0004'`,
    [cid]
  ).catch(() => {});
  for (const key of SECTION_KEYS) {
    const def = SECTION_DEFS[key];
    const cols = PG_COLS[key];
    for (const p of (PRESETS[key] || [])) {
      const val = validateSectionPayload(key, p);
      const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, p.record_code, ...cols.map(c => val[c]), true, "SYSTEM_PRESET", "SYSTEM_PRESET"];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      if (key === "gst_service_item") {
        // Heal legacy preset rows (e.g., ITEM-HSD -> NON_GST, LED-SALARY -> NEITHER_SUPPLY) while never touching custom rows
        const updates = cols.map(c => `${c}=EXCLUDED.${c}`).join(",");
        await pool.query(
          `INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph})
           ON CONFLICT (company_id, record_code) DO UPDATE SET ${updates}, updated_by='SYSTEM_PRESET', updated_at=NOW()
           WHERE ${def.table}.is_system_preset = TRUE`,
          vals
        );
      } else {
        await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) ON CONFLICT (company_id, record_code) DO NOTHING`, vals);
      }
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
      const r = await pool.query("SELECT DISTINCT supply_type, hsn_sac_code, description, classification_name, igst_rate FROM public.tcm_gst_service_item WHERE company_id=$1 AND hsn_sac_code <> '' LIMIT 500", [cid]);
      return sendJson(res, 200, { success: true, items: mergeHsnLookup(u.searchParams.get("q") || "", u.searchParams.get("supply_type") || "", r.rows) });
    }
    if (req.method === "GET" && urlPath === base + "/gst-suggestions") {
      const r = await pool.query("SELECT internal_code, applicable_tags, classification_name, tax_type, hsn_sac_code, description, act_name, section_no, notification_no, schedule_sl_no, circular_no, evidence_ref_no FROM public.tcm_gst_service_item WHERE company_id=$1 LIMIT 2000", [cid]);
      const dv = await pool.query("SELECT field_key, field_value FROM public.erp_tcm_draft_values WHERE company_id=$1 ORDER BY field_value", [cid]).catch(() => ({ rows: [] }));
      return sendJson(res, 200, { success: true, ...buildSuggestions(r.rows, dv.rows) });
    }
    if (req.method === "POST" && urlPath === base + "/draft-value") {
      const d = await readBody(req);
      const fk = cleanText(d.field_key, 80);
      const fv = cleanText(d.field_value, 400);
      const allowedKeys = new Set(["internal_code","applicable_tags","classification_name","tax_type","hsn_sac_code","description","act_name","section_no","notification_no","schedule_sl_no","circular_no"]);
      if (!allowedKeys.has(fk) || !fv) return deny(res, 400, "INVALID FIELD KEY OR EMPTY VALUE");
      await pool.query(
        `INSERT INTO public.erp_tcm_draft_values (company_id, field_key, field_value, status, created_by)
         VALUES ($1,$2,$3,'DRAFT',$4)
         ON CONFLICT (company_id, field_key, field_value) DO NOTHING`,
        [cid, fk, fv, actor]
      );
      return sendJson(res, 200, { success: true, field_key: fk, field_value: fv, status: "DRAFT" });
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

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx|error-report\.xlsx))?$/);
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
    if ((req.method === "POST" || req.method === "GET") && sub === "export.xlsx") {
      const d = req.method === "POST" ? await readBody(req).catch(() => ({})) : {};
      const ids = Array.isArray(d?.ids) && d.ids.length ? d.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0) : null;
      const r = ids
        ? await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id = ANY($2::bigint[]) ORDER BY id DESC`, [cid, ids])
        : await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY id DESC`, [cid]);
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(r.rows) : r.rows;
      const wb = await buildWorkbook(sectionKey, outRows, "export");
      return sendXlsx(res, `${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "error-report.xlsx") {
      const d = await readBody(req).catch(() => ({}));
      const wb = await buildErrorReportWorkbook(def, Array.isArray(d?.errors) ? d.errors : []);
      return sendXlsx(res, `${def.exportFile}-Error-Report.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && sub === "import.xlsx") {
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const importStatus = String(d?.importStatus || "DRAFT").toUpperCase() === "APPROVED" ? "APPROVED" : "DRAFT";
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseWorkbook(sectionKey, buf, { importStatus });
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      let importedCount = 0;
      for (const vr of parsed.validRows) {
        const code = await nextPgCode(pool, def, cid, codePrefixFor(sectionKey, vr.data));
        const rowData = { ...vr.data };
        if (sectionKey === "gst_service_item") rowData.verification_status = importStatus;
        const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
        const vals = [cid, code, ...cols.map(c => rowData[c]), false, actor, actor];
        const ph = vals.map((_, i) => `$${i + 1}`).join(",");
        await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph})`, vals);
        importedCount++;
      }
      return sendJson(res, 201, { success: true, mode: "commit", importedCount, importStatus, invalidRows: parsed.invalidRows, message: `Imported ${importedCount} row(s) as ${importStatus} into ${def.label}.` });
    }
    if (req.method === "POST" && sub === "bulk-delete") {
      const d = await readBody(req);
      const ids = (Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
      if (!ids.length) return deny(res, 400, "NO ROWS SELECTED");
      const pr = await pool.query(`SELECT id, record_code FROM ${def.table} WHERE company_id=$1 AND id=ANY($2::bigint[]) AND is_system_preset=TRUE`, [cid, ids]);
      const del = await pool.query(`DELETE FROM ${def.table} WHERE company_id=$1 AND id=ANY($2::bigint[]) AND is_system_preset=FALSE RETURNING id`, [cid, ids]);
      return sendJson(res, 200, { success: true, deletedCount: del.rowCount, protected: pr.rows.map(x => ({ id: x.id, code: x.record_code, reason: "Read-only system preset" })), message: `Deleted ${del.rowCount} row(s)` + (pr.rowCount ? `. ${pr.rowCount} system preset(s) are locked and cannot be deleted.` : ".") });
    }
    if (req.method === "GET" && !recId && !sub) {
      const u = new URL(req.url, "http://localhost");
      const asOf = toIsoDate(u.searchParams.get("as_of")) || new Date().toISOString().slice(0, 10);
      const r = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY is_system_preset DESC, id DESC`, [cid]);
      const dv = sectionKey === "gst_service_item"
        ? await pool.query("SELECT field_key, field_value FROM public.erp_tcm_draft_values WHERE company_id=$1 ORDER BY field_value", [cid]).catch(() => ({ rows: [] }))
        : { rows: [] };
      const outRows = sectionKey === "gst_service_item" ? attachRateStatus(r.rows, asOf) : r.rows;
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, as_of: asOf, rows: outRows,
        suggestions: sectionKey === "gst_service_item" ? buildSuggestions(r.rows, dv.rows) : null,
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

module.exports = { SECTION_DEFS, getMeta, ensureSchema, ensureDemoTcm, buildWorkbook, parseWorkbook, buildErrorReportWorkbook, handle, handleDemo };
