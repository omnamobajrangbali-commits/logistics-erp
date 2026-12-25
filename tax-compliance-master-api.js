"use strict";

const ExcelJS = require("exceljs");
const gstEngine = require("./gst-engine");

// =====================================================================
// TAX COMPLIANCE MASTER (TCM-01) & GST DISPLAY REGISTER (GST-REG)
// 1. Income Tax -> embeds existing TAX-01 (TDS/TCS Master) — zero dup
// 2. Accounting Standards (Ind AS / AS / ICDS)
// 3. Companies Act (Sections / Rules / Schedules)
// 4. GST Statutory Classification (4 Levels):
//      L1: Service & Item Ledger (GST Applicable?, Exclusion Sec,
//          HSN/SAC Evidence & Approval Workflow, Tax Type, Predefined Rate)
//      L2: Recipient & Supplier Level (Party Reg, POS Rule, RCM, LUT)
//      L3: Voucher Level (Doc Type, E-Invoice, E-Way Bill, GSTR Tables)
//      L4: Transaction Level (Live GST Display Register under Tax & Regulatory)
// =====================================================================

const MAX_IMPORT_ROWS = 2000;

const EXCLUSION_SECTIONS = [
  { code: "NONE", label: "None (GST Applicable)" },
  { code: "SCHEDULE_III", label: "Schedule III — Neither Goods nor Services (e.g. Salary, Land, Court Fee)" },
  { code: "SEC_9_2_PETROLEUM_FIVE", label: "Sec 9(2) — 5 Petroleum Goods (Crude, Petrol, HSD/Diesel, ATF, Natural Gas)" },
  { code: "ALCOHOLIC_LIQUOR", label: "Sec 9(1) — Alcoholic Liquor for Human Consumption" },
  { code: "NOTIFICATION_EXEMPT", label: "Exempted by CBIC Notification (Sec 11)" },
  { code: "OUT_OF_SCOPE", label: "Outside GST Scope / Non-Supply" }
];

const EVIDENCE_SOURCES = [
  { code: "NONE", label: "Not Provided" },
  { code: "CBIC_NOTIFICATION", label: "CBIC Rate / Tariff Notification" },
  { code: "GST_COUNCIL_CIRCULAR", label: "GST Council / CBIC Circular" },
  { code: "TARIFF_SCHEDULE", label: "Customs Tariff / HSN Explanatory Notes" },
  { code: "AAR_RULING", label: "Advance Ruling (AAR / AAAR)" },
  { code: "CA_OPINION", label: "CA / Legal Tax Opinion" },
  { code: "EXPLANATORY_NOTES", label: "Scheme of Classification of Services (SAC)" }
];

const VERIFY_STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED"];

const TAX_TYPES = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST"];

const SECTION_DEFS = {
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
  },
  gst_service_item: {
    key: "gst_service_item",
    label: "L1 · Service & Item Ledger",
    table: "public.tcm_gst_service_item",
    prefix: "GSI-",
    exportFile: "TCM-GST-L1-Service-Item",
    description: "Level 1 statutory classification for Service & Item Ledgers with mandatory HSN/SAC source evidence & approval workflow.",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto GSG/GSI", width: 13, readOnly: true },
      { key: "gst_applicable", header: "GST Applicable? *", hint: "YES / NO", width: 16, required: true, options: ["YES", "NO"] },
      { key: "exclusion_section", header: "Exclusion Section", hint: "If GST=NO (Sch III/Sec 9(2))", width: 26, options: EXCLUSION_SECTIONS.map(x => x.code) },
      { key: "supply_type", header: "Type of Supply *", hint: "GOODS / SERVICES", width: 16, required: true, options: ["GOODS", "SERVICES"] },
      { key: "internal_code", header: "Mapping Code", hint: "Your ledger/item code", width: 16 },
      { key: "classification_name", header: "Classification Name *", hint: "Goods / Service name", width: 28, required: true },
      { key: "hsn_sac_code", header: "HSN / SAC Code", hint: "Verified code", width: 16 },
      { key: "tax_type", header: "Tax Type *", hint: "TAXABLE/EXEMPT/NIL/NON_GST", width: 16, required: true, options: TAX_TYPES },
      { key: "igst_rate", header: "IGST %", hint: "Editable %", width: 10, numeric: true },
      { key: "cgst_rate", header: "CGST %", hint: "Auto IGST/2", width: 10, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST %", hint: "Auto IGST/2", width: 10, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Default 0", width: 10, numeric: true },
      { key: "evidence_source_type", header: "Evidence Source", hint: "Notification/Circular/AAR", width: 22, options: EVIDENCE_SOURCES.map(x => x.code) },
      { key: "evidence_ref_no", header: "Evidence Ref No.", hint: "e.g. 11/2017-CT(R)", width: 20 },
      { key: "evidence_date", header: "Evidence Date", hint: "YYYY-MM-DD", width: 14, date: true },
      { key: "evidence_link", header: "Evidence Link / File", hint: "CBIC URL / doc ref", width: 24 },
      { key: "evidence_summary", header: "Evidence Proof / Wording", hint: "Exact tariff basis", width: 28 },
      { key: "verification_status", header: "HSN Approval", hint: "DRAFT/APPROVED", width: 15, options: VERIFY_STATUSES },
      { key: "rate_notification_no", header: "Rate Notification", hint: "Rate ref no.", width: 18 },
      { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 15, required: true, date: true },
      { key: "description", header: "Description", hint: "Optional notes", width: 26 }
    ]
  },
  gst_party_level: {
    key: "gst_party_level",
    label: "L2 · Recipient & Supplier",
    table: "public.tcm_gst_party_level",
    prefix: "GPL-",
    exportFile: "TCM-GST-L2-Party-Level",
    description: "Level 2 GST rules attached to Customer/Supplier ledgers (Registration type, Place of Supply Rule, RCM, LUT).",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto GPL-0001", width: 13, readOnly: true },
      { key: "classification_name", header: "Party Classification *", hint: "e.g. Regular Supplier", width: 28, required: true },
      { key: "party_role", header: "Party Role *", hint: "SUPPLIER/RECIPIENT/BOTH", width: 16, required: true, options: ["SUPPLIER", "RECIPIENT", "BOTH"] },
      { key: "registration_type", header: "Registration Type *", hint: "REGULAR/UNREG/SEZ/COMPOSITION", width: 22, required: true, options: ["REGULAR", "COMPOSITION", "UNREGISTERED", "SEZ_UNIT", "SEZ_DEVELOPER", "ISD", "ECO", "GOVT_TDS", "OVERSEAS"] },
      { key: "default_pos_rule", header: "Place of Supply Rule", hint: "Party-level POS", width: 26, options: gstEngine.POS_TREATMENTS },
      { key: "rcm_applicable", header: "RCM Trigger?", hint: "YES/NO/CONDITIONAL", width: 14, options: ["NO", "YES", "CONDITIONAL"] },
      { key: "lut_bond_applicable", header: "LUT / Bond?", hint: "YES / NO", width: 13, options: ["NO", "YES"] },
      { key: "zero_rated_eligible", header: "Zero-Rated?", hint: "YES / NO", width: 13, options: ["NO", "YES"] },
      { key: "section_ref", header: "Section / Rule Ref", hint: "Sec 10/12/13/9(3)", width: 20 },
      { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 15, required: true, date: true },
      { key: "remarks", header: "Remarks", hint: "Optional note", width: 26 }
    ]
  },
  gst_voucher_level: {
    key: "gst_voucher_level",
    label: "L3 · Voucher Level",
    table: "public.tcm_gst_voucher_level",
    prefix: "GVL-",
    exportFile: "TCM-GST-L3-Voucher-Level",
    description: "Level 3 document/voucher GST rules (Document Type, E-Invoice IRN, E-Way Bill threshold, GSTR-1/3B mapping).",
    columns: [
      { key: "record_code", header: "ID", hint: "Auto GVL-0001", width: 13, readOnly: true },
      { key: "classification_name", header: "Voucher Class Name *", hint: "e.g. Tax Invoice B2B", width: 28, required: true },
      { key: "voucher_type", header: "Voucher / Doc Type *", hint: "TAX_INVOICE/CREDIT_NOTE", width: 24, required: true, options: ["TAX_INVOICE", "BILL_OF_SUPPLY", "CREDIT_NOTE", "DEBIT_NOTE", "RECEIPT_VOUCHER", "PAYMENT_VOUCHER_RCM", "REFUND_VOUCHER", "DELIVERY_CHALLAN", "SELF_INVOICE_RCM"] },
      { key: "direction", header: "Direction *", hint: "OUTWARD/INWARD/BOTH", width: 15, required: true, options: ["OUTWARD", "INWARD", "BOTH"] },
      { key: "einvoice_required", header: "E-Invoice?", hint: "YES/NO/CONDITIONAL", width: 14, options: ["NO", "YES", "CONDITIONAL"] },
      { key: "eway_bill_required", header: "E-Way Bill?", hint: "YES/NO/CONDITIONAL", width: 14, options: ["NO", "YES", "CONDITIONAL"] },
      { key: "eway_threshold", header: "EWB Threshold (₹)", hint: "Default 50000", width: 16, numeric: true },
      { key: "gstr1_table", header: "GSTR-1 Table", hint: "e.g. 4A / 9B / 8", width: 14 },
      { key: "gstr3b_table", header: "GSTR-3B Table", hint: "e.g. 3.1(a) / 4(A)(5)", width: 16 },
      { key: "rcm_voucher", header: "RCM Voucher?", hint: "YES / NO", width: 13, options: ["NO", "YES"] },
      { key: "section_ref", header: "Section / Rule Ref", hint: "Sec 31 / Rule 48", width: 18 },
      { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 15, required: true, date: true },
      { key: "remarks", header: "Remarks", hint: "Optional note", width: 24 }
    ]
  }
};

const SECTION_KEYS = Object.keys(SECTION_DEFS);

const PRESETS = {
  accounting_standards: [
    { record_code: "AS-0001", standard_type: "IND_AS", standard_number: "Ind AS 16", title: "Property, Plant and Equipment (Vehicles & Fleet)", applicability: "IND_AS_COMPANIES", authority_ref: "MCA Notif. 2015", effective_from: "2016-04-01", description: "Recognition, depreciation, componentization (e.g. Truck Body vs Chassis) and derecognition." },
    { record_code: "AS-0002", standard_type: "IND_AS", standard_number: "Ind AS 115", title: "Revenue from Contracts with Customers (Freight)", applicability: "IND_AS_COMPANIES", authority_ref: "MCA Notif. 2018", effective_from: "2018-04-01", description: "Revenue recognition timing for logistics & freight services." },
    { record_code: "AS-0003", standard_type: "AS", standard_number: "AS 10", title: "Property, Plant and Equipment (Revised)", applicability: "NON_IND_AS", authority_ref: "ICAI / MCA", effective_from: "2016-04-01", description: "Historical cost, residual value & useful life depreciation for non-Ind AS companies." },
    { record_code: "AS-0004", standard_type: "AS", standard_number: "AS 9", title: "Revenue Recognition", applicability: "NON_IND_AS", authority_ref: "ICAI / MCA", effective_from: "1991-04-01", description: "Completed service contract / proportionate completion for freight." }
  ],
  companies_act: [
    { record_code: "CA-0001", category: "SCHEDULE", section_no: "Schedule II", title: "Useful Lives to Compute Depreciation (Motor Lorries / Buses)", applicability: "ALL_COMPANIES", filing_form: "AOC-4", effective_from: "2014-04-01", description: "Commercial vehicles / motor lorries used in hire business: 6 years useful life (8 yrs otherwise); 5% residual cap." },
    { record_code: "CA-0002", category: "SECTION", section_no: "Sec 128", title: "Books of Account to be Kept by Company", applicability: "ALL_COMPANIES", filing_form: "AOC-4", effective_from: "2014-04-01", description: "Mandatory double-entry accrual accounting & 8-year record retention + audit trail." },
    { record_code: "CA-0003", category: "SECTION", section_no: "Sec 139", title: "Appointment of Statutory Auditors", applicability: "ALL_COMPANIES", filing_form: "ADT-1", effective_from: "2014-04-01", description: "Auditor appointment for 5 years and MCA intimation in Form ADT-1." },
    { record_code: "CA-0004", category: "SECTION", section_no: "Sec 92", title: "Annual Return Filing", applicability: "ALL_COMPANIES", filing_form: "MGT-7 / 7A", effective_from: "2014-04-01", description: "Annual return within 60 days from AGM." }
  ],
  gst_service_item: [
    { record_code: "GSI-0001", gst_applicable: "YES", exclusion_section: "NONE", supply_type: "SERVICES", internal_code: "SRV-GTA-12", classification_name: "GTA Road Freight Service (12% FCM)", description: "Goods Transport Agency opting for Forward Charge with full ITC.", hsn_sac_code: "996511", tax_type: "TAXABLE", igst_rate: 12, cess_rate: 0, evidence_source_type: "CBIC_NOTIFICATION", evidence_ref_no: "03/2022-CT(R)", evidence_date: "2022-07-13", evidence_link: "https://cbic-gst.gov.in", evidence_summary: "Heading 9965(iii): Road transport of goods by GTA exercising option to pay tax @ 12% (6+6).", verification_status: "APPROVED", rate_notification_no: "03/2022-CT(R)", effective_from: "2022-07-18" },
    { record_code: "GSI-0002", gst_applicable: "YES", exclusion_section: "NONE", supply_type: "SERVICES", internal_code: "SRV-GTA-05", classification_name: "GTA Road Freight Service (5% RCM / No ITC)", description: "Goods Transport Agency under 5% Reverse Charge.", hsn_sac_code: "996511", tax_type: "TAXABLE", igst_rate: 5, cess_rate: 0, evidence_source_type: "CBIC_NOTIFICATION", evidence_ref_no: "11/2017-CT(R)", evidence_date: "2017-06-28", evidence_link: "https://cbic-gst.gov.in", evidence_summary: "Heading 9965(iii) r/w Notif 13/2017-CT(R) — 5% GST payable by specified recipient under RCM.", verification_status: "APPROVED", rate_notification_no: "11/2017-CT(R)", effective_from: "2017-07-01" },
    { record_code: "GSG-0001", gst_applicable: "NO", exclusion_section: "SEC_9_2_PETROLEUM_FIVE", supply_type: "GOODS", internal_code: "ITEM-HSD", classification_name: "High Speed Diesel (HSD / Motor Spirit)", description: "Petroleum product outside GST under Sec 9(2).", hsn_sac_code: "2710", tax_type: "NON_GST", igst_rate: 0, cess_rate: 0, evidence_source_type: "TARIFF_SCHEDULE", evidence_ref_no: "CGST Act Sec 9(2)", evidence_date: "2017-07-01", evidence_link: "", evidence_summary: "High speed diesel, motor spirit, crude, ATF & natural gas excluded from GST until Council recommends.", verification_status: "APPROVED", rate_notification_no: "Sec 9(2)", effective_from: "2017-07-01" },
    { record_code: "GSI-0003", gst_applicable: "NO", exclusion_section: "SCHEDULE_III", supply_type: "SERVICES", internal_code: "LED-SALARY", classification_name: "Employee Salary & Wages (Schedule III)", description: "Services by employee to employer in course of employment.", hsn_sac_code: "", tax_type: "NON_GST", igst_rate: 0, cess_rate: 0, evidence_source_type: "EXPLANATORY_NOTES", evidence_ref_no: "CGST Act Sch III Para 1", evidence_date: "2017-07-01", evidence_link: "", evidence_summary: "Neither a supply of goods nor a supply of services under Schedule III Para 1.", verification_status: "APPROVED", rate_notification_no: "Schedule III", effective_from: "2017-07-01" },
    { record_code: "GSG-0002", gst_applicable: "YES", exclusion_section: "NONE", supply_type: "GOODS", internal_code: "ITEM-PARTS", classification_name: "Commercial Vehicle Spare Parts", description: "Tyre, engine & chassis spare parts.", hsn_sac_code: "8708", tax_type: "TAXABLE", igst_rate: 28, cess_rate: 0, evidence_source_type: "CBIC_NOTIFICATION", evidence_ref_no: "01/2017-CT(R)", evidence_date: "2017-06-28", evidence_link: "https://cbic-gst.gov.in", evidence_summary: "Schedule IV Sl 170: Parts & accessories of motor vehicles of headings 8701 to 8705.", verification_status: "PENDING_REVIEW", rate_notification_no: "01/2017-CT(R)", effective_from: "2017-07-01" }
  ],
  gst_party_level: [
    { record_code: "GPL-0001", classification_name: "Regular Registered Domestic Party", party_role: "BOTH", registration_type: "REGULAR", default_pos_rule: "LOCATION_OF_RECIPIENT", rcm_applicable: "NO", lut_bond_applicable: "NO", zero_rated_eligible: "NO", section_ref: "Sec 10 / 12", effective_from: "2017-07-01", remarks: "Standard B2B party with valid 15-char GSTIN." },
    { record_code: "GPL-0002", classification_name: "GTA / Unregistered Transporter (RCM)", party_role: "SUPPLIER", registration_type: "UNREGISTERED", default_pos_rule: "LOCATION_OF_RECIPIENT", rcm_applicable: "YES", lut_bond_applicable: "NO", zero_rated_eligible: "NO", section_ref: "Sec 9(3) / Notif 13/2017", effective_from: "2017-07-01", remarks: "Self-invoice & recipient RCM liability applicable." },
    { record_code: "GPL-0003", classification_name: "SEZ Unit / Overseas Export Client", party_role: "RECIPIENT", registration_type: "SEZ_UNIT", default_pos_rule: "EXPORT_OUTSIDE_INDIA", rcm_applicable: "NO", lut_bond_applicable: "YES", zero_rated_eligible: "YES", section_ref: "IGST Act Sec 16", effective_from: "2017-07-01", remarks: "Zero-rated supply with LUT or payment of IGST." }
  ],
  gst_voucher_level: [
    { record_code: "GVL-0001", classification_name: "B2B Tax Invoice (Outward Sales)", voucher_type: "TAX_INVOICE", direction: "OUTWARD", einvoice_required: "CONDITIONAL", eway_bill_required: "CONDITIONAL", eway_threshold: 50000, gstr1_table: "4A", gstr3b_table: "3.1(a)", rcm_voucher: "NO", section_ref: "Sec 31(1) / Rule 48(4)", effective_from: "2017-07-01", remarks: "E-Invoice required if AATO > ₹5 Cr (excl. exempt entities)." },
    { record_code: "GVL-0002", classification_name: "RCM Self-Invoice & Payment Voucher", voucher_type: "SELF_INVOICE_RCM", direction: "INWARD", einvoice_required: "NO", eway_bill_required: "NO", eway_threshold: 0, gstr1_table: "—", gstr3b_table: "3.1(d) / 4(A)(3)", rcm_voucher: "YES", section_ref: "Sec 31(3)(f)/(g)", effective_from: "2017-07-01", remarks: "Used when purchasing notified RCM services from unregistered vendors." },
    { record_code: "GVL-0003", classification_name: "Credit Note (Sales Return / Rate Diff)", voucher_type: "CREDIT_NOTE", direction: "OUTWARD", einvoice_required: "CONDITIONAL", eway_bill_required: "NO", eway_threshold: 0, gstr1_table: "9B", gstr3b_table: "3.1(a) net", rcm_voucher: "NO", section_ref: "Sec 34(1)", effective_from: "2017-07-01", remarks: "Reduces outward taxable liability." }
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

function validateSectionPayload(sectionKey, raw = {}) {
  const eff = toIsoDate(raw.effective_from) || new Date().toISOString().slice(0, 10);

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

  if (sectionKey === "gst_service_item") {
    const app = cleanText(raw.gst_applicable, 4).toUpperCase() === "NO" ? "NO" : "YES";
    let excl = cleanText(raw.exclusion_section, 40).toUpperCase() || "NONE";
    if (app === "NO" && (excl === "NONE" || !EXCLUSION_SECTIONS.some(x => x.code === excl))) {
      throw httpErr(400, "WHEN GST APPLICABLE = NO, YOU MUST SELECT AN EXCLUSION SECTION (e.g. SCHEDULE III or SEC 9(2) FIVE PETROLEUM GOODS).");
    }
    if (app === "YES") excl = "NONE";

    const st = cleanText(raw.supply_type, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(st)) throw httpErr(400, "TYPE OF SUPPLY MUST BE GOODS OR SERVICES");
    const name = cleanText(raw.classification_name, 200);
    if (!name) throw httpErr(400, "CLASSIFICATION NAME IS REQUIRED");

    const hsn = cleanText(raw.hsn_sac_code, 20);
    const srcType = cleanText(raw.evidence_source_type, 40).toUpperCase() || "NONE";
    const srcRef = cleanText(raw.evidence_ref_no, 120);
    const srcSummary = cleanText(raw.evidence_summary, 600);
    const verStatus = VERIFY_STATUSES.includes(cleanText(raw.verification_status, 20).toUpperCase())
      ? cleanText(raw.verification_status, 20).toUpperCase() : "DRAFT";

    // Strong guard: cannot mark APPROVED without source evidence!
    if (verStatus === "APPROVED" && (srcType === "NONE" || !srcRef)) {
      throw httpErr(400, "CANNOT APPROVE HSN/SAC WITHOUT EVIDENCE SOURCE TYPE AND REFERENCE NUMBER.");
    }

    let taxType = cleanText(raw.tax_type, 20).toUpperCase() || (app === "NO" ? "NON_GST" : "TAXABLE");
    if (!TAX_TYPES.includes(taxType)) throw httpErr(400, `INVALID TAX TYPE "${taxType}"`);
    if (app === "NO") taxType = "NON_GST";

    const isZero = app === "NO" || taxType !== "TAXABLE";
    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "IGST % MUST BE 0–100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "CESS % MUST BE 0–400");
    const split = isZero ? { igst_rate: 0, cgst_rate: 0, sgst_rate: 0 } : autoSplitGst(rawIgst);

    return {
      gst_applicable: app, exclusion_section: excl, supply_type: st,
      internal_code: cleanText(raw.internal_code, 40).toUpperCase(),
      classification_name: name, description: cleanText(raw.description, 600),
      hsn_sac_code: hsn,
      evidence_source_type: EVIDENCE_SOURCES.some(x => x.code === srcType) ? srcType : "NONE",
      evidence_ref_no: srcRef,
      evidence_date: toIsoDate(raw.evidence_date) || null,
      evidence_link: cleanText(raw.evidence_link, 300),
      evidence_summary: srcSummary,
      verification_status: verStatus,
      approval_remarks: cleanText(raw.approval_remarks, 400),
      tax_type: taxType,
      igst_rate: split.igst_rate, cgst_rate: split.cgst_rate, sgst_rate: split.sgst_rate,
      cess_rate: isZero ? 0 : round2(rawCess),
      rate_notification_no: cleanText(raw.rate_notification_no, 100),
      effective_from: eff, is_active: raw.is_active !== false
    };
  }

  if (sectionKey === "gst_party_level") {
    const name = cleanText(raw.classification_name, 200);
    if (!name) throw httpErr(400, "PARTY CLASSIFICATION NAME IS REQUIRED");
    const role = cleanText(raw.party_role, 16).toUpperCase() || "BOTH";
    if (!["SUPPLIER", "RECIPIENT", "BOTH"].includes(role)) throw httpErr(400, "INVALID PARTY ROLE");
    const reg = cleanText(raw.registration_type, 30).toUpperCase() || "REGULAR";
    return {
      classification_name: name, party_role: role, registration_type: reg,
      default_pos_rule: cleanText(raw.default_pos_rule, 40).toUpperCase() || "LOCATION_OF_RECIPIENT",
      rcm_applicable: ["YES", "NO", "CONDITIONAL"].includes(cleanText(raw.rcm_applicable, 16).toUpperCase()) ? cleanText(raw.rcm_applicable, 16).toUpperCase() : "NO",
      lut_bond_applicable: cleanText(raw.lut_bond_applicable, 4).toUpperCase() === "YES" ? "YES" : "NO",
      zero_rated_eligible: cleanText(raw.zero_rated_eligible, 4).toUpperCase() === "YES" ? "YES" : "NO",
      section_ref: cleanText(raw.section_ref, 120),
      effective_from: eff, remarks: cleanText(raw.remarks, 500),
      is_active: raw.is_active !== false
    };
  }

  if (sectionKey === "gst_voucher_level") {
    const name = cleanText(raw.classification_name, 200);
    if (!name) throw httpErr(400, "VOUCHER CLASSIFICATION NAME IS REQUIRED");
    const dir = cleanText(raw.direction, 16).toUpperCase() || "OUTWARD";
    if (!["OUTWARD", "INWARD", "BOTH"].includes(dir)) throw httpErr(400, "INVALID DIRECTION");
    const thr = toNum(raw.eway_threshold, 50000);
    if (Number.isNaN(thr) || thr < 0) throw httpErr(400, "E-WAY THRESHOLD MUST BE >= 0");
    return {
      classification_name: name,
      voucher_type: cleanText(raw.voucher_type, 40).toUpperCase() || "TAX_INVOICE",
      direction: dir,
      einvoice_required: ["YES", "NO", "CONDITIONAL"].includes(cleanText(raw.einvoice_required, 16).toUpperCase()) ? cleanText(raw.einvoice_required, 16).toUpperCase() : "NO",
      eway_bill_required: ["YES", "NO", "CONDITIONAL"].includes(cleanText(raw.eway_bill_required, 16).toUpperCase()) ? cleanText(raw.eway_bill_required, 16).toUpperCase() : "NO",
      eway_threshold: round2(thr),
      gstr1_table: cleanText(raw.gstr1_table, 30),
      gstr3b_table: cleanText(raw.gstr3b_table, 30),
      rcm_voucher: cleanText(raw.rcm_voucher, 4).toUpperCase() === "YES" ? "YES" : "NO",
      section_ref: cleanText(raw.section_ref, 120),
      effective_from: eff, remarks: cleanText(raw.remarks, 500),
      is_active: raw.is_active !== false
    };
  }

  throw httpErr(404, `UNKNOWN SECTION "${sectionKey}"`);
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
      exclusionSections: EXCLUSION_SECTIONS,
      evidenceSources: EVIDENCE_SOURCES,
      verifyStatuses: VERIFY_STATUSES,
      taxTypes: TAX_TYPES,
      posRules: gstEngine.POS_TREATMENTS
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
          verified_by: val.verification_status === "APPROVED" ? "SYSTEM_PRESET" : "",
          verified_at: val.verification_status === "APPROVED" ? now : null,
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
    // Level 4: Unified GST Display Register (Tax & Regulatory Module -> GST Submodule)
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

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone|verify))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "TAX COMPLIANCE ENDPOINT NOT FOUND");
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
      const wb = await buildWorkbook(sectionKey, idSet ? rows.filter(r => idSet.has(r.id)) : rows, "export");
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
        rows.unshift({ id: st.seq[sectionKey]++, company_id: cid, record_code: code, ...vr.data, verified_by: "", verified_at: null, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now });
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
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, table: def.table, rows,
        counts: {
          total: rows.length,
          presets: rows.filter(r => r.is_system_preset).length,
          custom: rows.filter(r => !r.is_system_preset).length,
          approved: sectionKey === "gst_service_item" ? rows.filter(r => r.verification_status === "APPROVED").length : rows.length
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
        verified_by: val.verification_status === "APPROVED" ? actor : "",
        verified_at: val.verification_status === "APPROVED" ? now : null,
        is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now
      };
      rows.unshift(rec);
      return sendJson(res, 201, { success: true, record: rec, message: `Saved ${code} in ${def.label}.` });
    }
    if (recId && req.method === "POST" && sub === "clone") {
      const src = rows.find(r => r.id === recId);
      if (!src) return deny(res, 404, "RECORD NOT FOUND");
      const code = nextDemoCode(rows, codePrefixFor(sectionKey, src));
      const now = new Date().toISOString();
      const clone = { ...src, id: st.seq[sectionKey]++, record_code: code, is_system_preset: false, version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now };
      if (clone.classification_name) clone.classification_name += " (Copy)";
      if (clone.title) clone.title += " (Copy)";
      rows.unshift(clone);
      return sendJson(res, 201, { success: true, record: clone, message: `Cloned ${src.record_code} → ${code}.` });
    }
    if (recId && req.method === "POST" && sub === "verify" && sectionKey === "gst_service_item") {
      const rec = rows.find(r => r.id === recId);
      if (!rec) return deny(res, 404, "RECORD NOT FOUND");
      const d = await readBody(req);
      const status = cleanText(d.verification_status, 20).toUpperCase();
      if (!VERIFY_STATUSES.includes(status)) return deny(res, 400, "INVALID STATUS");
      const evSource = cleanText(d.evidence_source_type ?? rec.evidence_source_type, 40).toUpperCase() || "NONE";
      const evRef = cleanText(d.evidence_ref_no ?? rec.evidence_ref_no, 160);
      const evDate = d.evidence_date !== undefined ? (cleanText(d.evidence_date, 20) || null) : rec.evidence_date;
      const evLink = d.evidence_link !== undefined ? cleanText(d.evidence_link, 500) : rec.evidence_link;
      const evSummary = d.evidence_summary !== undefined ? cleanText(d.evidence_summary, 500) : rec.evidence_summary;
      if (!EVIDENCE_SOURCES.some(x => x.code === evSource)) return deny(res, 400, "INVALID EVIDENCE SOURCE TYPE");
      if (status === "APPROVED" && (evSource === "NONE" || !evRef)) {
        return deny(res, 400, "CANNOT APPROVE HSN/SAC WITHOUT EVIDENCE SOURCE TYPE AND REFERENCE NO.");
      }
      rec.evidence_source_type = evSource;
      rec.evidence_ref_no = evRef;
      rec.evidence_date = evDate;
      rec.evidence_link = evLink;
      rec.evidence_summary = evSummary;
      rec.verification_status = status;
      rec.approval_remarks = cleanText(d.approval_remarks, 400);
      rec.verified_by = actor;
      rec.verified_at = new Date().toISOString();
      rec.version = (rec.version || 1) + 1;
      return sendJson(res, 200, { success: true, record: rec, message: `${rec.record_code} marked ${status}.` });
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
    return deny(res, 404, "TAX COMPLIANCE ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "TAX COMPLIANCE ERROR");
  }
}

// =====================================================================
// POSTGRES SCHEMA & HANDLER
// =====================================================================
const PG_COLS = {
  accounting_standards: ["standard_type","standard_number","title","applicability","authority_ref","effective_from","description","is_active"],
  companies_act: ["category","section_no","title","applicability","filing_form","effective_from","description","is_active"],
  gst_service_item: ["gst_applicable","exclusion_section","supply_type","internal_code","classification_name","description","hsn_sac_code","evidence_source_type","evidence_ref_no","evidence_date","evidence_link","evidence_summary","verification_status","approval_remarks","tax_type","igst_rate","cgst_rate","sgst_rate","cess_rate","rate_notification_no","effective_from","is_active"],
  gst_party_level: ["classification_name","party_role","registration_type","default_pos_rule","rcm_applicable","lut_bond_applicable","zero_rated_eligible","section_ref","effective_from","remarks","is_active"],
  gst_voucher_level: ["classification_name","voucher_type","direction","einvoice_required","eway_bill_required","eway_threshold","gstr1_table","gstr3b_table","rcm_voucher","section_ref","effective_from","remarks","is_active"]
};

let schemaReady = false;
async function ensureSchema(pool) {
  if (schemaReady) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS public.tcm_accounting_standards (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, standard_type TEXT NOT NULL, standard_number TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL', effective_from DATE NOT NULL, authority_ref TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_companies_act (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, category TEXT NOT NULL, section_no TEXT NOT NULL, title TEXT NOT NULL, applicability TEXT NOT NULL DEFAULT 'ALL_COMPANIES', filing_form TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, description TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_gst_service_item (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, gst_applicable TEXT NOT NULL, exclusion_section TEXT NOT NULL DEFAULT 'NONE', supply_type TEXT NOT NULL, internal_code TEXT NOT NULL DEFAULT '', classification_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', hsn_sac_code TEXT NOT NULL DEFAULT '', evidence_source_type TEXT NOT NULL DEFAULT 'NONE', evidence_ref_no TEXT NOT NULL DEFAULT '', evidence_date DATE NULL, evidence_link TEXT NOT NULL DEFAULT '', evidence_summary TEXT NOT NULL DEFAULT '', verification_status TEXT NOT NULL DEFAULT 'DRAFT', verified_by TEXT NOT NULL DEFAULT '', verified_at TIMESTAMPTZ NULL, approval_remarks TEXT NOT NULL DEFAULT '', tax_type TEXT NOT NULL DEFAULT 'TAXABLE', igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0, rate_notification_no TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_gst_party_level (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, classification_name TEXT NOT NULL, party_role TEXT NOT NULL, registration_type TEXT NOT NULL, default_pos_rule TEXT NOT NULL DEFAULT 'LOCATION_OF_RECIPIENT', rcm_applicable TEXT NOT NULL DEFAULT 'NO', lut_bond_applicable TEXT NOT NULL DEFAULT 'NO', zero_rated_eligible TEXT NOT NULL DEFAULT 'NO', section_ref TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, remarks TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`,
    `CREATE TABLE IF NOT EXISTS public.tcm_gst_voucher_level (id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, record_code TEXT NOT NULL, classification_name TEXT NOT NULL, voucher_type TEXT NOT NULL, direction TEXT NOT NULL, einvoice_required TEXT NOT NULL DEFAULT 'NO', eway_bill_required TEXT NOT NULL DEFAULT 'NO', eway_threshold NUMERIC(14,2) NOT NULL DEFAULT 50000, gstr1_table TEXT NOT NULL DEFAULT '', gstr3b_table TEXT NOT NULL DEFAULT '', rcm_voucher TEXT NOT NULL DEFAULT 'NO', section_ref TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL, remarks TEXT NOT NULL DEFAULT '', is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (company_id, record_code))`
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

    if (req.method === "GET" && urlPath === base + "/gst-register") {
      const u = new URL(req.url, "http://localhost");
      const dir = String(u.searchParams.get("direction") || "").toUpperCase();
      const params = [cid];
      let where = "t.company_id = $1";
      if (dir === "OUTWARD") { params.push("SALES"); where += ` AND t.voucher_type = $2`; }
      else if (dir === "INWARD") { params.push("PURCHASE"); where += ` AND t.voucher_type = $2`; }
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

    const m = urlPath.match(/^\/api\/tax-compliance\/([a-z_]+)(?:\/(\d+)(?:\/(clone|verify))?|\/(bulk-delete|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "TAX COMPLIANCE ENDPOINT NOT FOUND");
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
      const wb = await buildWorkbook(sectionKey, r.rows, "export");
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
      return sendJson(res, 200, {
        success: true, section_key: sectionKey, label: def.label, table: def.table, rows: r.rows,
        counts: { total: r.rows.length, presets: r.rows.filter(x => x.is_system_preset).length, custom: r.rows.filter(x => !x.is_system_preset).length, approved: sectionKey === "gst_service_item" ? r.rows.filter(x => x.verification_status === "APPROVED").length : r.rows.length }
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
      return sendJson(res, 201, { success: true, record: ins.rows[0], message: `Saved ${code} in ${def.label}.` });
    }
    if (recId && req.method === "POST" && sub === "clone") {
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const src = srcRes.rows[0];
      const code = await nextPgCode(pool, def, cid, codePrefixFor(sectionKey, src));
      const copy = { ...src };
      if (copy.classification_name) copy.classification_name += " (Copy)";
      if (copy.title) copy.title += " (Copy)";
      const allCols = ["company_id", "record_code", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, code, ...cols.map(c => copy[c]), false, actor, actor];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return sendJson(res, 201, { success: true, record: ins.rows[0], message: `Cloned ${src.record_code} → ${code}.` });
    }
    if (recId && req.method === "POST" && sub === "verify" && sectionKey === "gst_service_item") {
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const rec = srcRes.rows[0];
      const d = await readBody(req);
      const status = cleanText(d.verification_status, 20).toUpperCase();
      if (!VERIFY_STATUSES.includes(status)) return deny(res, 400, "INVALID STATUS");
      const evSource = cleanText(d.evidence_source_type ?? rec.evidence_source_type, 40).toUpperCase() || "NONE";
      const evRef = cleanText(d.evidence_ref_no ?? rec.evidence_ref_no, 160);
      const evDate = d.evidence_date !== undefined ? (cleanText(d.evidence_date, 20) || null) : rec.evidence_date;
      const evLink = d.evidence_link !== undefined ? cleanText(d.evidence_link, 500) : rec.evidence_link;
      const evSummary = d.evidence_summary !== undefined ? cleanText(d.evidence_summary, 500) : rec.evidence_summary;
      if (!EVIDENCE_SOURCES.some(x => x.code === evSource)) return deny(res, 400, "INVALID EVIDENCE SOURCE TYPE");
      if (status === "APPROVED" && (evSource === "NONE" || !evRef)) {
        return deny(res, 400, "CANNOT APPROVE HSN/SAC WITHOUT EVIDENCE SOURCE TYPE AND REFERENCE NO.");
      }
      const upd = await pool.query(
        `UPDATE ${def.table} SET evidence_source_type=$3, evidence_ref_no=$4, evidence_date=$5, evidence_link=$6, evidence_summary=$7, verification_status=$8, approval_remarks=$9, verified_by=$10, verified_at=NOW(), version=version+1 WHERE company_id=$1 AND id=$2 RETURNING *`,
        [cid, recId, evSource, evRef, evDate, evLink, evSummary, status, cleanText(d.approval_remarks, 400), actor]
      );
      return sendJson(res, 200, { success: true, record: upd.rows[0], message: `${rec.record_code} marked ${status}.` });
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
    return deny(res, 404, "TAX COMPLIANCE ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "TAX COMPLIANCE ERROR");
  }
}

module.exports = { SECTION_DEFS, getMeta, ensureSchema, ensureDemoTcm, handle, handleDemo };
