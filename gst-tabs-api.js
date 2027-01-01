"use strict";

const ExcelJS = require("exceljs");
const excelCache = require("./excel-response-cache");
const gstEngine = require("./gst-engine");

// =====================================================================
// ISOLATED GST CLASSIFICATION TABS ENGINE & API
// Exact 1-to-1 mapping: tab_key -> dedicated DB table, state slice,
// validation rules, read-only system presets, optimistic version lock,
// override log (never mutates originals), and strict per-tab Excel I/O.
// =====================================================================

const MAX_IMPORT_ROWS = 2000;

const OUTWARD_TYPES = [
  { code: "OUTWARD_TAXABLE", gstr3b: "3.1(a)", label: "(a) Outward Taxable supplies (other than zero rated, nil rated and exempted)" },
  { code: "OUTWARD_ZERO_RATED", gstr3b: "3.1(b)", label: "(b) Outward Taxable supplies (zero rated)" },
  { code: "OUTWARD_NIL_EXEMPT", gstr3b: "3.1(c)", label: "(c) Other Outward supplies (Nil rated, exempted)" },
  { code: "OUTWARD_NON_GST", gstr3b: "3.1(e)", label: "(e) Non-GST Outward supplies" }
];

const INWARD_ITC_AVAIL = [
  { code: "NOT_APPLICABLE", gstr3b: "5", label: "Not Applicable (Non-GST / Exempt)" },
  { code: "IMPORT_OF_GOODS", gstr3b: "4(A)(1)", label: "(1) Import of goods" },
  { code: "IMPORT_OF_SERVICES", gstr3b: "4(A)(2)", label: "(2) Import of services" },
  { code: "INWARD_RCM", gstr3b: "4(A)(3)", label: "(3) Inward supplies liable to reverse charge (other than 1 & 2 above)" },
  { code: "INWARD_ISD", gstr3b: "4(A)(4)", label: "(4) Inward supplies from ISD" },
  { code: "ALL_OTHER_ITC", gstr3b: "4(A)(5)", label: "(5) All other ITC" }
];

const INWARD_ITC_REVERSED = [
  { code: "NONE", label: "None (Full ITC Availed)" },
  { code: "RULE_38", label: "(1) As per rules 38" },
  { code: "RULE_42", label: "(2) As per rule 42" },
  { code: "RULE_43", label: "(3) As per rule 43" },
  { code: "SECTION_17_5", label: "(4) 17(5) As per section" },
  { code: "OTHERS", label: "(5) Others" }
];

const ZERO_RATED_OPTS = [
  { code: "NOT_APPLICABLE", label: "Not Applicable" },
  { code: "WITH_PAYMENT_OF_TAX", label: "With Payment of Tax" },
  { code: "WITHOUT_PAYMENT_LUT_BOND", label: "Without Payment (LUT / Bond)" }
];

const EXPORT_SEZ_OPTS = [
  { code: "NOT_APPLICABLE", label: "Not Applicable (Domestic)" },
  { code: "EXPORT_GOODS", label: "Export of Goods" },
  { code: "EXPORT_SERVICES", label: "Export of Services" },
  { code: "SEZ_WITH_TAX", label: "SEZ Supply (With Tax)" },
  { code: "SEZ_WITHOUT_TAX", label: "SEZ Supply (Without Tax / LUT)" },
  { code: "DEEMED_EXPORT", label: "Deemed Export" }
];

const SECTION_RULE_CATS = [
  { code: "CGST_SECTION", label: "CGST Act Section" },
  { code: "CGST_RULE", label: "CGST Rules" },
  { code: "SCHEDULE_I", label: "Schedule I (Without Consideration)" },
  { code: "SCHEDULE_II", label: "Schedule II (Goods vs Services)" },
  { code: "SCHEDULE_III", label: "Schedule III (Neither Goods nor Services)" },
  { code: "VALUATION_RULE", label: "Valuation Rule (Sec 15 / Rules 27–35)" },
  { code: "NOTIFICATION", label: "GST Notification / Circular" }
];

const OVERRIDE_STATUSES = ["PENDING", "APPROVED", "APPLIED", "REJECTED"];

// Exact isolated tab registry (7 writable tables + 1 read-only return prep screen)
const TAB_DEFS = {
  outward: {
    tab_key: "outward",
    label: "Outward Supply",
    group: "FORMS",
    table: "public.gst_tab_outward",
    codeField: "classification_code",
    description: "GSTR-1 / 3.1 Outward supply classifications. Auto ID: OG0001 (Goods) / OS0001 (Services). No Place of Supply Rule here.",
    returnBucket: "GSTR-1 / GSTR-3B Table 3.1",
    exportFile: "GST-Outward-Tab",
    columns: [
      { key: "classification_code", header: "Classification ID", hint: "Auto OG/OS", width: 16, readOnly: true },
      { key: "nature_of_supply", header: "Nature of Supply *", hint: "GOODS / SERVICES", width: 16, required: true, options: ["GOODS", "SERVICES"] },
      { key: "classification_name", header: "Classification *", hint: "Display name", width: 30, required: true },
      { key: "type_of_supply", header: "Type of Supply *", hint: "GSTR-3B 3.1", width: 32, required: true, options: OUTWARD_TYPES.map(x => x.code) },
      { key: "hsn_code", header: "HSN Code", hint: "Goods only", width: 14 },
      { key: "sac_code", header: "SAC Code", hint: "Services only", width: 14 },
      { key: "zero_rated_classification", header: "Zero Rated Classification", hint: "Open for (b) only", width: 24, options: ZERO_RATED_OPTS.map(x => x.code) },
      { key: "export_sez_classification", header: "Export / SEZ Classification", hint: "Open for (b) only", width: 24, options: EXPORT_SEZ_OPTS.map(x => x.code) },
      { key: "igst_rate", header: "IGST %", hint: "Editable %", width: 11, numeric: true },
      { key: "cgst_rate", header: "CGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Editable %", width: 11, numeric: true },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "remarks", header: "Remarks", hint: "Optional", width: 24 }
    ]
  },
  inward: {
    tab_key: "inward",
    label: "Inward Supply",
    group: "FORMS",
    table: "public.gst_tab_inward",
    codeField: "classification_code",
    description: "Inward ITC / RCM / Reversals classifications. Auto ID: IG0001 (Goods) / IS0001 (Services).",
    returnBucket: "GSTR-3B Table 4 / RCM / Reversals",
    exportFile: "GST-Inward-Tab",
    columns: [
      { key: "classification_code", header: "Classification ID", hint: "Auto IG/IS", width: 16, readOnly: true },
      { key: "nature_of_supply", header: "Nature of Supply *", hint: "GOODS / SERVICES", width: 16, required: true, options: ["GOODS", "SERVICES"] },
      { key: "classification_name", header: "Classification *", hint: "Display name", width: 30, required: true },
      { key: "eligible_itc", header: "4. Eligible ITC", hint: "YES / NO", width: 14, options: ["YES", "NO"] },
      { key: "itc_available_type", header: "(A) ITC Available *", hint: "Table 4(A)(1-5)", width: 28, required: true, options: INWARD_ITC_AVAIL.map(x => x.code) },
      { key: "hsn_code", header: "HSN Code", hint: "Goods only", width: 14 },
      { key: "sac_code", header: "SAC Code", hint: "Services only", width: 14 },
      { key: "igst_rate", header: "IGST %", hint: "Editable %", width: 11, numeric: true },
      { key: "cgst_rate", header: "CGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Editable %", width: 11, numeric: true },
      { key: "is_proportionate_ineligible", header: "Proportionate / Ineligible?", hint: "NO = Full ITC", width: 22, options: ["NO", "YES"] },
      { key: "is_common_gst_itc", header: "Common GST ITC?", hint: "YES / NO", width: 16, options: ["NO", "YES"] },
      { key: "itc_reversed_type", header: "(B) ITC Reversed", hint: "38/42/43/17(5)/Others", width: 24, options: INWARD_ITC_REVERSED.map(x => x.code) },
      { key: "effective_from", header: "Applicable Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "remarks", header: "Remarks", hint: "Optional", width: 24 }
    ]
  },
  section_rules: {
    tab_key: "section_rules",
    label: "Section & Rule",
    group: "FORMS",
    table: "public.gst_tab_section_rules",
    codeField: "rule_code",
    description: "Independent CGST Act Sections, Rules, Schedules I/II/III, and Valuation Rules master (Auto ID: SR-0001).",
    returnBucket: "Statutory Reference Master",
    exportFile: "GST-Section-Rules-Tab",
    columns: [
      { key: "rule_code", header: "Rule ID", hint: "Auto SR-0001", width: 14, readOnly: true },
      { key: "category", header: "Category *", hint: "Section/Rule/Schedule", width: 22, required: true, options: SECTION_RULE_CATS.map(x => x.code) },
      { key: "rule_title", header: "Rule / Section Title *", hint: "Short name", width: 32, required: true },
      { key: "legal_reference", header: "Legal Reference", hint: "e.g. Sec 15(1)", width: 22 },
      { key: "applies_to", header: "Applies To", hint: "OUTWARD/INWARD/BOTH", width: 18, options: ["BOTH", "OUTWARD", "INWARD"] },
      { key: "tax_effect", header: "Tax Effect", hint: "STANDARD/ZERO/NO_SUPPLY", width: 20 },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "description", header: "Description", hint: "Law details", width: 36 }
    ]
  },
  eway_config: {
    tab_key: "eway_config",
    label: "E-Way Bill Config",
    group: "FORMS",
    table: "public.gst_tab_eway_config",
    codeField: "config_code",
    description: "Independent E-Way Bill threshold & document type configuration (Auto ID: EWB-0001).",
    returnBucket: "E-Way Bill Compliance",
    exportFile: "GST-EWay-Bill-Tab",
    columns: [
      { key: "config_code", header: "Config ID", hint: "Auto EWB-0001", width: 15, readOnly: true },
      { key: "config_name", header: "Config Name *", hint: "Rule name", width: 30, required: true },
      { key: "eway_applicable", header: "Applicable?", hint: "YES / NO", width: 13, options: ["YES", "NO"] },
      { key: "threshold_amount", header: "Threshold (₹)", hint: "Default 50000", width: 15, numeric: true },
      { key: "supply_type", header: "Supply Type", hint: "OUTWARD / INWARD", width: 16, options: ["OUTWARD", "INWARD"] },
      { key: "sub_supply_type", header: "Sub Supply Type", hint: "SUPPLY/EXPORT/JOB_WORK", width: 20, options: gstEngine.EWAY_SUB_SUPPLY_TYPES },
      { key: "doc_type", header: "Doc Type", hint: "TAX_INVOICE/CHALLAN", width: 18, options: gstEngine.EWAY_DOC_TYPES },
      { key: "exempt_reason", header: "Exemption Reason", hint: "If Applicable=NO", width: 26 },
      { key: "legal_reference", header: "Legal Reference", hint: "Rule 138", width: 20 },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true }
    ]
  },
  einvoice_config: {
    tab_key: "einvoice_config",
    label: "E-Invoice Config",
    group: "FORMS",
    table: "public.gst_tab_einvoice_config",
    codeField: "config_code",
    description: "Independent E-Invoice (IRN/QR) applicability & document configuration (Auto ID: EINV-0001).",
    returnBucket: "E-Invoice / IRP Compliance",
    exportFile: "GST-EInvoice-Tab",
    columns: [
      { key: "config_code", header: "Config ID", hint: "Auto EINV-0001", width: 15, readOnly: true },
      { key: "config_name", header: "Config Name *", hint: "Rule name", width: 30, required: true },
      { key: "einvoice_applicable", header: "Applicable?", hint: "YES / NO", width: 13, options: ["YES", "NO"] },
      { key: "supply_type", header: "IRP Supply Type", hint: "B2B/SEZ/EXP/DEXP", width: 18, options: gstEngine.EINVOICE_SUPPLY_TYPES },
      { key: "doc_type", header: "IRP Doc Type", hint: "INV/CRN/DBN", width: 14, options: gstEngine.EINVOICE_DOC_TYPES },
      { key: "exemption_reason", header: "Exemption Reason", hint: "GTA / B2C / Sec 148", width: 26 },
      { key: "turnover_note", header: "Turnover Note", hint: "Threshold note", width: 22 },
      { key: "legal_reference", header: "Legal Reference", hint: "Rule 48(4)", width: 20 },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true }
    ]
  },
  hsn_sac_rates: {
    tab_key: "hsn_sac_rates",
    label: "GST Rate & HSN/SAC",
    group: "FORMS",
    table: "public.gst_tab_hsn_sac_rates",
    codeField: "rate_code",
    description: "Independent HSN/SAC code & effective-date rate master (Auto ID: HR-0001). IGST splits auto into CGST/SGST.",
    returnBucket: "HSN/SAC Summary (GSTR-1 Table 12)",
    exportFile: "GST-HSN-SAC-Rates-Tab",
    columns: [
      { key: "rate_code", header: "Rate ID", hint: "Auto HR-0001", width: 14, readOnly: true },
      { key: "nature_of_supply", header: "Nature *", hint: "GOODS / SERVICES", width: 15, required: true, options: ["GOODS", "SERVICES"] },
      { key: "hsn_sac_code", header: "HSN / SAC Code *", hint: "4-8 digits", width: 16, required: true },
      { key: "description", header: "Description *", hint: "Tariff heading", width: 32, required: true },
      { key: "igst_rate", header: "IGST %", hint: "Editable %", width: 11, numeric: true },
      { key: "cgst_rate", header: "CGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "sgst_rate", header: "SGST % (Auto)", hint: "IGST / 2", width: 13, numeric: true, readOnly: true },
      { key: "cess_rate", header: "CESS %", hint: "Editable %", width: 11, numeric: true },
      { key: "notification_no", header: "Notification No.", hint: "Ref notification", width: 22 },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true }
    ]
  },
  overrides: {
    tab_key: "overrides",
    label: "Overrides & Audit",
    group: "FORMS",
    table: "public.gst_tab_overrides",
    codeField: "override_code",
    description: "Post-entry reclassification & override log. Original vouchers, masters, and system presets remain untouched.",
    returnBucket: "Audit & Override Log",
    exportFile: "GST-Overrides-Audit-Tab",
    columns: [
      { key: "override_code", header: "Override ID", hint: "Auto OVR-0001", width: 15, readOnly: true },
      { key: "source_tab_key", header: "Source Tab *", hint: "outward/inward/voucher", width: 18, required: true, options: ["outward", "inward", "section_rules", "eway_config", "einvoice_config", "hsn_sac_rates", "voucher"] },
      { key: "source_record_id", header: "Source ID *", hint: "Record ID", width: 14, required: true },
      { key: "source_code", header: "Source Code", hint: "OG0001/IG0001/...", width: 16 },
      { key: "override_field", header: "Field / Type", hint: "RECLASSIFICATION", width: 20 },
      { key: "previous_value", header: "Previous Value", hint: "Original snapshot", width: 22 },
      { key: "override_value", header: "Override Value *", hint: "New value", width: 22, required: true },
      { key: "reason", header: "Reason *", hint: "Mandatory audit reason", width: 32, required: true },
      { key: "effective_from", header: "Effective Date *", hint: "YYYY-MM-DD", width: 16, required: true, date: true },
      { key: "status", header: "Status", hint: "PENDING/APPROVED", width: 14, options: OVERRIDE_STATUSES }
    ]
  }
};

const WRITABLE_TAB_KEYS = Object.keys(TAB_DEFS);

// Read-only System Presets seeded separately (is_system_preset = true)
// Users can only Clone or create Overrides — NEVER mutate these directly.
const SYSTEM_PRESETS = {
  outward: [
    { classification_code: "OS0001", classification_name: "Domestic Freight / GTA Service (FCM 12%)", nature_of_supply: "SERVICES", type_of_supply: "OUTWARD_TAXABLE", sac_code: "996511", igst_rate: 12, cess_rate: 0, effective_from: "2017-07-01", remarks: "System preset — forward charge GTA service" },
    { classification_code: "OS0002", classification_name: "Domestic Freight / GTA Service (RCM 5% — Exempt/Recipient Pays)", nature_of_supply: "SERVICES", type_of_supply: "OUTWARD_TAXABLE", sac_code: "996511", igst_rate: 5, cess_rate: 0, effective_from: "2017-07-01", remarks: "System preset — clone to customize" },
    { classification_code: "OS0003", classification_name: "Export of Logistics Services (LUT / Bond)", nature_of_supply: "SERVICES", type_of_supply: "OUTWARD_ZERO_RATED", sac_code: "996511", zero_rated_classification: "WITHOUT_PAYMENT_LUT_BOND", export_sez_classification: "EXPORT_SERVICES", igst_rate: 0, cess_rate: 0, effective_from: "2017-07-01", remarks: "System preset — zero-rated under LUT" },
    { classification_code: "OG0001", classification_name: "Exempt Agricultural / Nil-Rated Goods", nature_of_supply: "GOODS", type_of_supply: "OUTWARD_NIL_EXEMPT", hsn_code: "1001", igst_rate: 0, cess_rate: 0, effective_from: "2017-07-01", remarks: "System preset — GSTR-3B 3.1(c)" },
    { classification_code: "OG0002", classification_name: "Non-GST Outward Supply (Diesel / Motor Spirit)", nature_of_supply: "GOODS", type_of_supply: "OUTWARD_NON_GST", hsn_code: "2710", igst_rate: 0, cess_rate: 0, effective_from: "2017-07-01", remarks: "System preset — GSTR-3B 3.1(e)" }
  ],
  inward: [
    { classification_code: "IG0001", classification_name: "Commercial Vehicle Spare Parts (Full ITC)", nature_of_supply: "GOODS", eligible_itc: "YES", itc_available_type: "ALL_OTHER_ITC", hsn_code: "8708", igst_rate: 28, cess_rate: 0, is_proportionate_ineligible: "NO", is_common_gst_itc: "NO", itc_reversed_type: "NONE", effective_from: "2017-07-01", remarks: "System preset — Table 4(A)(5)" },
    { classification_code: "IG0002", classification_name: "Diesel / High Speed Diesel (Non-GST Supply)", nature_of_supply: "GOODS", eligible_itc: "NO", itc_available_type: "NOT_APPLICABLE", hsn_code: "2710", igst_rate: 0, cess_rate: 0, is_proportionate_ineligible: "YES", is_common_gst_itc: "NO", itc_reversed_type: "NONE", is_non_gst_supply: true, effective_from: "2017-07-01", remarks: "System preset — outside GST net" },
    { classification_code: "IS0001", classification_name: "Inward GTA Freight under Reverse Charge (RCM 5%)", nature_of_supply: "SERVICES", eligible_itc: "YES", itc_available_type: "INWARD_RCM", sac_code: "996511", igst_rate: 5, cess_rate: 0, is_proportionate_ineligible: "NO", is_common_gst_itc: "NO", itc_reversed_type: "NONE", rcm_applicable: "YES", effective_from: "2017-07-01", remarks: "System preset — Table 4(A)(3)" },
    { classification_code: "IS0002", classification_name: "Common Office / IT Services (Rule 42 Common ITC)", nature_of_supply: "SERVICES", eligible_itc: "YES", itc_available_type: "ALL_OTHER_ITC", sac_code: "998311", igst_rate: 18, cess_rate: 0, is_proportionate_ineligible: "YES", is_common_gst_itc: "YES", itc_reversed_type: "RULE_42", effective_from: "2017-07-01", remarks: "System preset — proportional reversal Rule 42" },
    { classification_code: "IS0003", classification_name: "Food & Beverages / Club Membership (Sec 17(5))", nature_of_supply: "SERVICES", eligible_itc: "YES", itc_available_type: "ALL_OTHER_ITC", sac_code: "996331", igst_rate: 5, cess_rate: 0, is_proportionate_ineligible: "YES", is_common_gst_itc: "NO", itc_reversed_type: "SECTION_17_5", effective_from: "2017-07-01", remarks: "System preset — blocked credit reversal Sec 17(5)" }
  ],
  section_rules: [
    { rule_code: "SR-0001", category: "CGST_SECTION", rule_title: "Transaction Value (Default Valuation)", legal_reference: "CGST Act Sec 15(1)", applies_to: "BOTH", tax_effect: "STANDARD", effective_from: "2017-07-01", description: "Price actually paid or payable between unrelated parties." },
    { rule_code: "SR-0002", category: "CGST_SECTION", rule_title: "Reverse Charge Mechanism (Notified Goods/Services)", legal_reference: "CGST Act Sec 9(3)", applies_to: "INWARD", tax_effect: "RCM", effective_from: "2017-07-01", description: "Recipient liable to discharge GST (e.g., GTA, Legal, Security)." },
    { rule_code: "SR-0003", category: "CGST_SECTION", rule_title: "Blocked Credit — Section 17(5)", legal_reference: "CGST Act Sec 17(5)", applies_to: "INWARD", tax_effect: "REVERSAL", effective_from: "2017-07-01", description: "Motor vehicles, food/beverages, health club, personal consumption, works contract exceptions." },
    { rule_code: "SR-0004", category: "CGST_RULE", rule_title: "Rule 42 — Common Inputs / Input Services Reversal", legal_reference: "CGST Rule 42", applies_to: "INWARD", tax_effect: "REVERSAL", effective_from: "2017-07-01", description: "Proportionate ITC reversal for taxable + exempt/non-business supplies." },
    { rule_code: "SR-0005", category: "CGST_RULE", rule_title: "Rule 43 — Common Capital Goods Reversal", legal_reference: "CGST Rule 43", applies_to: "INWARD", tax_effect: "REVERSAL", effective_from: "2017-07-01", description: "Useful life 60 months proportional reversal on capital goods." },
    { rule_code: "SR-0006", category: "SCHEDULE_III", rule_title: "Activities Neither Supply of Goods nor Services", legal_reference: "CGST Act Schedule III", applies_to: "BOTH", tax_effect: "NO_SUPPLY", effective_from: "2017-07-01", description: "Employee services, court fees, funeral, sale of land & completed building." }
  ],
  eway_config: [
    { config_code: "EWB-0001", config_name: "Standard Inter/Intra-State Goods Movement (₹50,000)", eway_applicable: "YES", threshold_amount: 50000, supply_type: "OUTWARD", sub_supply_type: "SUPPLY", doc_type: "TAX_INVOICE", exempt_reason: "", legal_reference: "CGST Rule 138(1)", effective_from: "2018-04-01" },
    { config_code: "EWB-0002", config_name: "Pure Services — E-Way Bill Not Required", eway_applicable: "NO", threshold_amount: 0, supply_type: "OUTWARD", sub_supply_type: "SUPPLY", doc_type: "TAX_INVOICE", exempt_reason: "No movement of goods", legal_reference: "CGST Rule 138", effective_from: "2018-04-01" }
  ],
  einvoice_config: [
    { config_code: "EINV-0001", config_name: "Standard B2B E-Invoice (IRN Mandatory)", einvoice_applicable: "YES", supply_type: "B2B", doc_type: "INV", exemption_reason: "", turnover_note: "AATO > ₹5 Cr", legal_reference: "CGST Rule 48(4)", effective_from: "2023-08-01" },
    { config_code: "EINV-0002", config_name: "GTA / Exempted Entity Notification 13/2020", einvoice_applicable: "NO", supply_type: "B2B", doc_type: "INV", exemption_reason: "Goods Transport Agency exemption (Notif. 13/2020-CT)", turnover_note: "All turnovers", legal_reference: "Notif. 13/2020-CT", effective_from: "2020-10-01" }
  ],
  hsn_sac_rates: [
    { rate_code: "HR-0001", nature_of_supply: "SERVICES", hsn_sac_code: "996511", description: "Road Transport Services of Goods (GTA — 5% RCM / No ITC)", igst_rate: 5, cess_rate: 0, notification_no: "11/2017-CT(R)", effective_from: "2017-07-01" },
    { rate_code: "HR-0002", nature_of_supply: "SERVICES", hsn_sac_code: "996511", description: "Road Transport Services of Goods (GTA — 12% FCM / Full ITC)", igst_rate: 12, cess_rate: 0, notification_no: "03/2022-CT(R)", effective_from: "2022-07-18" },
    { rate_code: "HR-0003", nature_of_supply: "GOODS", hsn_sac_code: "8708", description: "Parts & Accessories of Motor Vehicles", igst_rate: 28, cess_rate: 0, notification_no: "01/2017-CT(R)", effective_from: "2017-07-01" },
    { rate_code: "HR-0004", nature_of_supply: "SERVICES", hsn_sac_code: "998311", description: "Management / IT Consulting Services", igst_rate: 18, cess_rate: 0, notification_no: "11/2017-CT(R)", effective_from: "2017-07-01" }
  ]
};

function httpErr(code, message, extra = {}) {
  return Object.assign(new Error(message), { statusCode: code, ...extra });
}
function cleanText(v, max = 300) { return String(v ?? "").trim().slice(0, max); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function toNum(v, def = 0) {
  if (v === undefined || v === null || String(v).trim() === "") return def;
  const n = Number(String(v).replace(/[%,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}
function toIsoDate(v) {
  const s = cleanText(v, 30);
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
function computeOutwardBucket(typeOfSupply) {
  return OUTWARD_TYPES.find(x => x.code === typeOfSupply)?.gstr3b || "3.1(a)";
}
function computeInwardBucket(itcAvail, isNonGst) {
  if (isNonGst) return "5";
  return INWARD_ITC_AVAIL.find(x => x.code === itcAvail)?.gstr3b || "4(A)(5)";
}

// Strict per-tab validation & normalization (returns clean row data ready for DB/store)
function validateTabPayload(tabKey, raw = {}) {
  const eff = toIsoDate(raw.effective_from || raw.effective_date) || new Date().toISOString().slice(0, 10);
  if (!eff) throw httpErr(400, "EFFECTIVE DATE IS REQUIRED (YYYY-MM-DD)");

  if (tabKey === "outward") {
    const name = cleanText(raw.classification_name || raw.classification, 200);
    if (!name) throw httpErr(400, "OUTWARD: CLASSIFICATION NAME IS REQUIRED");
    const nat = cleanText(raw.nature_of_supply, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(nat)) throw httpErr(400, "OUTWARD: NATURE OF SUPPLY MUST BE GOODS OR SERVICES");
    const tos = cleanText(raw.type_of_supply, 40).toUpperCase() || "OUTWARD_TAXABLE";
    if (!OUTWARD_TYPES.some(x => x.code === tos)) throw httpErr(400, `OUTWARD: INVALID TYPE OF SUPPLY "${tos}"`);

    const isZeroRated = tos === "OUTWARD_ZERO_RATED";
    const isZeroTax = tos === "OUTWARD_NIL_EXEMPT" || tos === "OUTWARD_NON_GST";
    const hsn = nat === "GOODS" ? cleanText(raw.hsn_code, 20) : "";
    const sac = nat === "SERVICES" ? cleanText(raw.sac_code, 20) : "";
    if (!isZeroTax && nat === "GOODS" && !hsn) throw httpErr(400, "OUTWARD GOODS: HSN CODE IS REQUIRED");
    if (!isZeroTax && nat === "SERVICES" && !sac) throw httpErr(400, "OUTWARD SERVICES: SAC CODE IS REQUIRED");

    const zr = isZeroRated ? (cleanText(raw.zero_rated_classification, 40).toUpperCase() || "WITH_PAYMENT_OF_TAX") : "NOT_APPLICABLE";
    const ez = isZeroRated ? (cleanText(raw.export_sez_classification, 40).toUpperCase() || "EXPORT_SERVICES") : "NOT_APPLICABLE";
    if (!ZERO_RATED_OPTS.some(x => x.code === zr)) throw httpErr(400, `OUTWARD: INVALID ZERO RATED CLASSIFICATION "${zr}"`);
    if (!EXPORT_SEZ_OPTS.some(x => x.code === ez)) throw httpErr(400, `OUTWARD: INVALID EXPORT/SEZ CLASSIFICATION "${ez}"`);

    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "OUTWARD: IGST % MUST BE BETWEEN 0 AND 100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "OUTWARD: CESS % MUST BE BETWEEN 0 AND 400");
    const split = isZeroTax ? { igst_rate: 0, cgst_rate: 0, sgst_rate: 0 } : autoSplitGst(rawIgst);
    const cess = isZeroTax ? 0 : round2(rawCess);

    return {
      tab_key: "outward",
      classification_name: name,
      nature_of_supply: nat,
      type_of_supply: tos,
      gstr3b_bucket: computeOutwardBucket(tos),
      hsn_code: hsn,
      sac_code: sac,
      zero_rated_classification: zr,
      export_sez_classification: ez,
      igst_rate: split.igst_rate,
      cgst_rate: split.cgst_rate,
      sgst_rate: split.sgst_rate,
      cess_rate: cess,
      effective_from: eff,
      remarks: cleanText(raw.remarks, 500),
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "inward") {
    const name = cleanText(raw.classification_name || raw.classification, 200);
    if (!name) throw httpErr(400, "INWARD: CLASSIFICATION NAME IS REQUIRED");
    const nat = cleanText(raw.nature_of_supply, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(nat)) throw httpErr(400, "INWARD: NATURE OF SUPPLY MUST BE GOODS OR SERVICES");

    const isNonGst = raw.is_non_gst_supply === true || String(raw.is_non_gst_supply || "").toUpperCase() === "TRUE" || String(raw.itc_available_type || "").toUpperCase() === "NOT_APPLICABLE";
    const hsn = nat === "GOODS" ? cleanText(raw.hsn_code, 20) : "";
    const sac = nat === "SERVICES" ? cleanText(raw.sac_code, 20) : "";
    if (!isNonGst && nat === "GOODS" && !hsn) throw httpErr(400, "INWARD GOODS: HSN CODE IS REQUIRED");
    if (!isNonGst && nat === "SERVICES" && !sac) throw httpErr(400, "INWARD SERVICES: SAC CODE IS REQUIRED");

    const eligible = isNonGst ? "NO" : (cleanText(raw.eligible_itc, 4).toUpperCase() === "NO" ? "NO" : "YES");
    const itcAvail = isNonGst ? "NOT_APPLICABLE" : (cleanText(raw.itc_available_type, 40).toUpperCase() || "ALL_OTHER_ITC");
    if (!INWARD_ITC_AVAIL.some(x => x.code === itcAvail)) throw httpErr(400, `INWARD: INVALID (A) ITC AVAILABLE "${itcAvail}"`);

    const isProp = isNonGst ? "YES" : (cleanText(raw.is_proportionate_ineligible, 4).toUpperCase() === "YES" ? "YES" : "NO");
    const isCommon = isNonGst ? "NO" : (cleanText(raw.is_common_gst_itc, 4).toUpperCase() === "YES" ? "YES" : "NO");
    let itcRev = cleanText(raw.itc_reversed_type, 40).toUpperCase() || "NONE";
    if (isNonGst || (isProp === "NO" && isCommon === "NO")) itcRev = "NONE";
    if (!INWARD_ITC_REVERSED.some(x => x.code === itcRev)) throw httpErr(400, `INWARD: INVALID (B) ITC REVERSED "${itcRev}"`);

    const rcm = isNonGst ? "NO" : (itcAvail === "INWARD_RCM" || cleanText(raw.rcm_applicable, 4).toUpperCase() === "YES" ? "YES" : "NO");
    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "INWARD: IGST % MUST BE BETWEEN 0 AND 100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "INWARD: CESS % MUST BE BETWEEN 0 AND 400");
    const split = isNonGst ? { igst_rate: 0, cgst_rate: 0, sgst_rate: 0 } : autoSplitGst(rawIgst);
    const cess = isNonGst ? 0 : round2(rawCess);

    return {
      tab_key: "inward",
      classification_name: name,
      nature_of_supply: nat,
      eligible_itc: eligible,
      itc_available_type: itcAvail,
      gstr3b_bucket: computeInwardBucket(itcAvail, isNonGst),
      hsn_code: hsn,
      sac_code: sac,
      igst_rate: split.igst_rate,
      cgst_rate: split.cgst_rate,
      sgst_rate: split.sgst_rate,
      cess_rate: cess,
      is_proportionate_ineligible: isProp,
      is_common_gst_itc: isCommon,
      itc_reversed_type: itcRev,
      rcm_applicable: rcm,
      is_non_gst_supply: isNonGst,
      effective_from: eff,
      remarks: cleanText(raw.remarks, 500),
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "section_rules") {
    const title = cleanText(raw.rule_title, 200);
    if (!title) throw httpErr(400, "SECTION & RULE: TITLE IS REQUIRED");
    const cat = cleanText(raw.category, 30).toUpperCase() || "CGST_SECTION";
    if (!SECTION_RULE_CATS.some(x => x.code === cat)) throw httpErr(400, `INVALID CATEGORY "${cat}"`);
    const app = cleanText(raw.applies_to, 16).toUpperCase() || "BOTH";
    if (!["OUTWARD", "INWARD", "BOTH"].includes(app)) throw httpErr(400, "APPLIES TO MUST BE OUTWARD, INWARD OR BOTH");
    return {
      tab_key: "section_rules",
      rule_title: title,
      category: cat,
      legal_reference: cleanText(raw.legal_reference, 120),
      applies_to: app,
      tax_effect: cleanText(raw.tax_effect, 40).toUpperCase() || "STANDARD",
      description: cleanText(raw.description, 1000),
      effective_from: eff,
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "eway_config") {
    const name = cleanText(raw.config_name, 200);
    if (!name) throw httpErr(400, "E-WAY BILL: CONFIG NAME IS REQUIRED");
    const app = cleanText(raw.eway_applicable, 4).toUpperCase() === "NO" ? "NO" : "YES";
    const thr = toNum(raw.threshold_amount, app === "YES" ? 50000 : 0);
    if (Number.isNaN(thr) || thr < 0) throw httpErr(400, "E-WAY BILL: THRESHOLD MUST BE >= 0");
    return {
      tab_key: "eway_config",
      config_name: name,
      eway_applicable: app,
      threshold_amount: round2(thr),
      supply_type: cleanText(raw.supply_type, 20).toUpperCase() === "INWARD" ? "INWARD" : "OUTWARD",
      sub_supply_type: cleanText(raw.sub_supply_type, 40).toUpperCase() || "SUPPLY",
      doc_type: cleanText(raw.doc_type, 40).toUpperCase() || "TAX_INVOICE",
      exempt_reason: cleanText(raw.exempt_reason, 300),
      legal_reference: cleanText(raw.legal_reference, 120),
      effective_from: eff,
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "einvoice_config") {
    const name = cleanText(raw.config_name, 200);
    if (!name) throw httpErr(400, "E-INVOICE: CONFIG NAME IS REQUIRED");
    const app = cleanText(raw.einvoice_applicable, 4).toUpperCase() === "NO" ? "NO" : "YES";
    return {
      tab_key: "einvoice_config",
      config_name: name,
      einvoice_applicable: app,
      supply_type: cleanText(raw.supply_type, 30).toUpperCase() || "B2B",
      doc_type: cleanText(raw.doc_type, 20).toUpperCase() || "INV",
      exemption_reason: cleanText(raw.exemption_reason, 300),
      turnover_note: cleanText(raw.turnover_note, 120),
      legal_reference: cleanText(raw.legal_reference, 120),
      effective_from: eff,
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "hsn_sac_rates") {
    const nat = cleanText(raw.nature_of_supply, 16).toUpperCase();
    if (!["GOODS", "SERVICES"].includes(nat)) throw httpErr(400, "RATE MASTER: NATURE MUST BE GOODS OR SERVICES");
    const code = cleanText(raw.hsn_sac_code, 20);
    if (!code) throw httpErr(400, "RATE MASTER: HSN / SAC CODE IS REQUIRED");
    const desc = cleanText(raw.description, 300);
    if (!desc) throw httpErr(400, "RATE MASTER: DESCRIPTION IS REQUIRED");
    const rawIgst = toNum(raw.igst_rate, 0);
    const rawCess = toNum(raw.cess_rate, 0);
    if (Number.isNaN(rawIgst) || rawIgst < 0 || rawIgst > 100) throw httpErr(400, "RATE MASTER: IGST % MUST BE 0–100");
    if (Number.isNaN(rawCess) || rawCess < 0 || rawCess > 400) throw httpErr(400, "RATE MASTER: CESS % MUST BE 0–400");
    const split = autoSplitGst(rawIgst);
    return {
      tab_key: "hsn_sac_rates",
      nature_of_supply: nat,
      hsn_sac_code: code,
      description: desc,
      igst_rate: split.igst_rate,
      cgst_rate: split.cgst_rate,
      sgst_rate: split.sgst_rate,
      cess_rate: round2(rawCess),
      notification_no: cleanText(raw.notification_no, 100),
      effective_from: eff,
      is_active: raw.is_active !== false
    };
  }

  if (tabKey === "overrides") {
    const srcTab = cleanText(raw.source_tab_key, 30).toLowerCase();
    if (!["outward", "inward", "section_rules", "eway_config", "einvoice_config", "hsn_sac_rates", "voucher"].includes(srcTab)) {
      throw httpErr(400, "OVERRIDE: INVALID SOURCE TAB KEY");
    }
    const srcId = cleanText(raw.source_record_id, 64);
    if (!srcId) throw httpErr(400, "OVERRIDE: SOURCE RECORD ID IS REQUIRED");
    const overrideVal = cleanText(raw.override_value, 400);
    if (!overrideVal) throw httpErr(400, "OVERRIDE: OVERRIDE VALUE IS REQUIRED");
    const reason = cleanText(raw.reason, 600);
    if (!reason || reason.length < 4) throw httpErr(400, "OVERRIDE: AUDIT REASON IS MANDATORY (MIN 4 CHARS)");
    const st = cleanText(raw.status, 20).toUpperCase() || "PENDING";
    if (!OVERRIDE_STATUSES.includes(st)) throw httpErr(400, `OVERRIDE: INVALID STATUS "${st}"`);
    return {
      tab_key: "overrides",
      source_tab_key: srcTab,
      source_record_id: srcId,
      source_code: cleanText(raw.source_code, 60),
      override_field: cleanText(raw.override_field, 60).toUpperCase() || "RECLASSIFICATION",
      previous_value: cleanText(raw.previous_value, 400),
      override_value: overrideVal,
      reason,
      effective_from: eff,
      status: st,
      before_snapshot: raw.before_snapshot || null,
      after_snapshot: raw.after_snapshot || null
    };
  }

  throw httpErr(404, `UNKNOWN TAB KEY "${tabKey}"`);
}

function getIdPrefix(tabKey, data = {}) {
  if (tabKey === "outward") return data.nature_of_supply === "SERVICES" ? "OS" : "OG";
  if (tabKey === "inward") return data.nature_of_supply === "SERVICES" ? "IS" : "IG";
  if (tabKey === "section_rules") return "SR-";
  if (tabKey === "eway_config") return "EWB-";
  if (tabKey === "einvoice_config") return "EINV-";
  if (tabKey === "hsn_sac_rates") return "HR-";
  if (tabKey === "overrides") return "OVR-";
  return "REC-";
}

function formatCode(prefix, num) {
  return prefix + String(num).padStart(4, "0");
}

function buildReturnsSummary(outwardRows, inwardRows) {
  const actOut = outwardRows.filter(r => r.is_active !== false);
  const actIn = inwardRows.filter(r => r.is_active !== false);
  const outBuckets = {};
  for (const r of actOut) {
    const b = r.gstr3b_bucket || "3.1(a)";
    if (!outBuckets[b]) outBuckets[b] = { bucket: b, count: 0, goods: 0, services: 0 };
    outBuckets[b].count++;
    if (r.nature_of_supply === "GOODS") outBuckets[b].goods++; else outBuckets[b].services++;
  }
  const inBuckets = {};
  for (const r of actIn) {
    const b = r.gstr3b_bucket || "4(A)(5)";
    if (!inBuckets[b]) inBuckets[b] = { bucket: b, count: 0, goods: 0, services: 0, rcm: 0, reversals: 0 };
    inBuckets[b].count++;
    if (r.nature_of_supply === "GOODS") inBuckets[b].goods++; else inBuckets[b].services++;
    if (r.rcm_applicable === "YES") inBuckets[b].rcm++;
    if (r.itc_reversed_type && r.itc_reversed_type !== "NONE") inBuckets[b].reversals++;
  }
  return {
    outward: {
      total: actOut.length,
      goods: actOut.filter(r => r.nature_of_supply === "GOODS").length,
      services: actOut.filter(r => r.nature_of_supply === "SERVICES").length,
      buckets: Object.values(outBuckets).sort((a, b) => a.bucket.localeCompare(b.bucket)),
      rows: actOut
    },
    inward: {
      total: actIn.length,
      goods: actIn.filter(r => r.nature_of_supply === "GOODS").length,
      services: actIn.filter(r => r.nature_of_supply === "SERVICES").length,
      rcm: actIn.filter(r => r.rcm_applicable === "YES").length,
      reversals: actIn.filter(r => r.itc_reversed_type && r.itc_reversed_type !== "NONE").length,
      buckets: Object.values(inBuckets).sort((a, b) => a.bucket.localeCompare(b.bucket)),
      rows: actIn
    },
    returnModules: [
      { key: "ims_upload", label: "GST IMS Upload", scope: "INWARD", status: "READY" },
      { key: "itc_matching", label: "GSTR ITC Matching", scope: "INWARD", status: "READY" },
      { key: "gstr1", label: "GSTR-1 Return Form", scope: "OUTWARD", status: "AUTO-ROUTED" },
      { key: "gstr3b", label: "GSTR-3B Return Form", scope: "SEPARATED (3.1 OUT / 4 IN)", status: "AUTO-ROUTED" }
    ]
  };
}

function getTabsMeta() {
  return {
    success: true,
    version: "1.0-isolated-tabs",
    tabs: WRITABLE_TAB_KEYS.map(k => ({
      tab_key: TAB_DEFS[k].tab_key,
      label: TAB_DEFS[k].label,
      group: TAB_DEFS[k].group,
      table: TAB_DEFS[k].table,
      codeField: TAB_DEFS[k].codeField,
      description: TAB_DEFS[k].description,
      returnBucket: TAB_DEFS[k].returnBucket,
      exportFile: TAB_DEFS[k].exportFile,
      columns: TAB_DEFS[k].columns
    })),
    enums: {
      natureOfSupply: ["GOODS", "SERVICES"],
      outwardTypes: OUTWARD_TYPES,
      inwardItcAvailable: INWARD_ITC_AVAIL,
      inwardItcReversed: INWARD_ITC_REVERSED,
      zeroRatedOptions: ZERO_RATED_OPTS,
      exportSezOptions: EXPORT_SEZ_OPTS,
      sectionRuleCategories: SECTION_RULE_CATS,
      overrideStatuses: OVERRIDE_STATUSES,
      einvoiceSupplyTypes: gstEngine.EINVOICE_SUPPLY_TYPES,
      einvoiceDocTypes: gstEngine.EINVOICE_DOC_TYPES,
      ewaySubSupplyTypes: gstEngine.EWAY_SUB_SUPPLY_TYPES,
      ewayDocTypes: gstEngine.EWAY_DOC_TYPES
    }
  };
}

// =====================================================================
// STRICT PER-TAB EXCEL TEMPLATE / EXPORT / IMPORT
// =====================================================================
async function buildTabWorkbook(tabKey, rows = [], mode = "template") {
  const def = TAB_DEFS[tabKey];
  if (!def) throw httpErr(404, `UNKNOWN TAB "${tabKey}"`);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  wb.created = new Date();

  const meta = wb.addWorksheet("_GST_TAB_META", { state: "veryHidden" });
  meta.addRow(["module", "GST-001-TABS"]);
  meta.addRow(["tab_key", tabKey]);
  meta.addRow(["version", "1.0"]);
  meta.addRow(["exported_at", new Date().toISOString()]);

  const ws = wb.addWorksheet(def.label.slice(0, 30), { views: [{ state: "frozen", ySplit: 2 }] });
  const cols = def.columns;
  ws.columns = cols.map(c => ({ width: c.width || 18 }));

  // Row 1: Header
  const hRow = ws.getRow(1);
  cols.forEach((c, idx) => {
    const cell = hRow.getCell(idx + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 10, color: { argb: "FF0F2942" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.readOnly ? "FFE2E8F0" : "FFDCEBFA" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { top: { style: "thin", color: { argb: "FF94A3B8" } }, bottom: { style: "thin", color: { argb: "FF94A3B8" } }, left: { style: "thin", color: { argb: "FF94A3B8" } }, right: { style: "thin", color: { argb: "FF94A3B8" } } };
  });
  hRow.height = 28;

  // Row 2: Hints
  const hintRow = ws.getRow(2);
  cols.forEach((c, idx) => {
    const cell = hintRow.getCell(idx + 1);
    cell.value = c.hint || "";
    cell.font = { italic: true, size: 9, color: { argb: "FF475569" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  hintRow.height = 18;

  // Dropdown sheet for valid Excel list validations
  const listWs = wb.addWorksheet("_LISTS", { state: "veryHidden" });
  cols.forEach((c, idx) => {
    if (Array.isArray(c.options) && c.options.length) {
      c.options.forEach((opt, rIdx) => { listWs.getCell(rIdx + 1, idx + 1).value = opt; });
      const colLetter = ws.getColumn(idx + 1).letter;
      for (let r = 3; r <= Math.max(200, rows.length + 50); r++) {
        ws.getCell(r, idx + 1).dataValidation = {
          type: "list",
          allowBlank: !c.required,
          formulae: [`_LISTS!$${colLetter}$1:$${colLetter}$${c.options.length}`]
        };
      }
    }
  });

  if (mode === "export" && rows.length) {
    rows.forEach((rec, i) => {
      const dr = ws.getRow(i + 3);
      cols.forEach((c, idx) => {
        const val = rec[c.key];
        dr.getCell(idx + 1).value = c.numeric ? Number(val || 0) : sanitizeExcelText(val ?? "");
      });
    });
  }
  return wb;
}

async function parseTabWorkbook(tabKey, buf) {
  const def = TAB_DEFS[tabKey];
  if (!def) throw httpErr(404, `UNKNOWN TAB "${tabKey}"`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  const meta = wb.getWorksheet("_GST_TAB_META");
  if (!meta) throw httpErr(400, `INVALID EXCEL TEMPLATE. Download the official "${def.label}" template first.`);
  let detectedTab = "";
  meta.eachRow(row => {
    const k = String(row.getCell(1).value || "").trim().toLowerCase();
    const v = String(row.getCell(2).value || "").trim().toLowerCase();
    if (k === "tab_key") detectedTab = v;
  });
  if (detectedTab !== tabKey) {
    throw httpErr(400, `WRONG TAB TEMPLATE! Expected "${tabKey}" (${def.label}), got "${detectedTab || "UNKNOWN"}". Cross-tab import is blocked.`);
  }

  const ws = wb.worksheets.find(s => !s.name.startsWith("_")) || wb.worksheets[0];
  if (!ws) throw httpErr(400, "EXCEL WORKSHEET NOT FOUND");

  const validRows = [];
  const invalidRows = [];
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
      const validated = validateTabPayload(tabKey, obj);
      validRows.push({ rowNum: r, data: validated });
    } catch (e) {
      invalidRows.push({ rowNum: r, reason: e.message });
    }
  }
  return { tab_key: tabKey, validRows, invalidRows, summary: { total: validRows.length + invalidRows.length, valid: validRows.length, invalid: invalidRows.length } };
}

// =====================================================================
// IN-MEMORY STORE HELPER (used by preview-demo.js — zero drift!)
// =====================================================================
function ensureDemoTabs(rootStore, cid) {
  if (!rootStore.tabs) rootStore.tabs = {};
  if (!rootStore.tabSeq) rootStore.tabSeq = {};
  for (const key of WRITABLE_TAB_KEYS) {
    if (!Array.isArray(rootStore.tabs[key])) rootStore.tabs[key] = [];
    if (!rootStore.tabSeq[key]) rootStore.tabSeq[key] = { nextId: 1 };
    if (rootStore.tabs[key].length === 0 && Array.isArray(SYSTEM_PRESETS[key])) {
      const now = new Date().toISOString();
      for (const preset of SYSTEM_PRESETS[key]) {
        const val = validateTabPayload(key, preset);
        const codeField = TAB_DEFS[key].codeField;
        rootStore.tabs[key].push({
          id: rootStore.tabSeq[key].nextId++,
          company_id: cid,
          ...val,
          [codeField]: preset[codeField],
          is_system_preset: true,
          cloned_from_id: null,
          cloned_from_code: null,
          version: 1,
          created_by: "SYSTEM_PRESET",
          updated_by: "SYSTEM_PRESET",
          created_at: now,
          updated_at: now
        });
      }
    }
  }
  return rootStore.tabs;
}

function nextDemoCode(rows, codeField, prefix) {
  let max = 0;
  for (const r of rows) {
    const s = String(r[codeField] || "");
    if (s.startsWith(prefix)) {
      const n = Number(s.slice(prefix.length).replace(/\D/g, ""));
      if (Number.isFinite(n)) max = Math.max(max, n);
    }
  }
  return formatCode(prefix, max + 1);
}

async function handleDemoTabs({ req, res, urlPath, cid, actor, rootStore, readBody, sendJson, deny }) {
  const base = "/api/finance/gst-classifications/tabs";
  if (!urlPath.startsWith(base)) return false;
  const tabs = ensureDemoTabs(rootStore, cid);

  try {
    if (req.method === "GET" && urlPath === base + "/meta") {
      return sendJson(res, 200, getTabsMeta());
    }
    if (req.method === "GET" && urlPath === base + "/returns-prep") {
      return sendJson(res, 200, { success: true, ...buildReturnsSummary(tabs.outward, tabs.inward) });
    }

    const m = urlPath.match(/^\/api\/finance\/gst-classifications\/tabs\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|bulk-status|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "GST TAB ENDPOINT NOT FOUND");

    const tabKey = m[1];
    const def = TAB_DEFS[tabKey];
    if (!def) return deny(res, 404, `UNKNOWN GST TAB "${tabKey}"`);
    const rows = tabs[tabKey];
    const seq = rootStore.tabSeq[tabKey];
    const recId = m[2] ? Number(m[2]) : null;
    const subAction = m[3] || m[4] || "";

    const sendXlsx = (name, buf) => {
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": buf.length,
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    };

    if (req.method === "GET" && subAction === "template.xlsx") {
      const cacheKey = `gst-tab-template:${tabKey}`;
      let buffer = excelCache.get(cacheKey);
      if (!buffer) {
        const wb = await buildTabWorkbook(tabKey, [], "template");
        buffer = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
      }
      return sendXlsx(`${def.exportFile}-Template.xlsx`, buffer);
    }
    if (req.method === "POST" && subAction === "export.xlsx") {
      const d = await readBody(req).catch(() => ({}));
      const idSet = Array.isArray(d?.ids) && d.ids.length ? new Set(d.ids.map(Number)) : null;
      const exportRows = idSet ? rows.filter(r => idSet.has(r.id)) : rows;
      const wb = await buildTabWorkbook(tabKey, exportRows, "export");
      return sendXlsx(`${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && subAction === "import.xlsx") {
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseTabWorkbook(tabKey, buf);
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      const now = new Date().toISOString();
      const inserted = [];
      for (const vr of parsed.validRows) {
        const prefix = getIdPrefix(tabKey, vr.data);
        const code = nextDemoCode(rows, def.codeField, prefix);
        const rec = {
          id: seq.nextId++, company_id: cid, ...vr.data,
          [def.codeField]: code, is_system_preset: false,
          cloned_from_id: null, cloned_from_code: null,
          version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now
        };
        rows.unshift(rec);
        inserted.push(rec);
      }
      return sendJson(res, 201, { success: true, mode: "commit", tab_key: tabKey, importedCount: inserted.length, invalidRows: parsed.invalidRows, message: `Imported ${inserted.length} row(s) into ${def.label}.` });
    }
    if (req.method === "POST" && subAction === "bulk-delete") {
      if (tabKey === "overrides") return deny(res, 403, "OVERRIDE AUDIT LOG RECORDS CANNOT BE DELETED");
      const d = await readBody(req);
      const idSet = new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number));
      const protectedRows = [];
      let deletedCount = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (!idSet.has(r.id)) continue;
        if (r.is_system_preset) {
          protectedRows.push({ id: r.id, code: r[def.codeField], reason: "Read-only System Preset" });
          continue;
        }
        rows.splice(i, 1);
        deletedCount++;
      }
      return sendJson(res, 200, { success: true, tab_key: tabKey, deletedCount, protected: protectedRows, message: `Deleted ${deletedCount} row(s)` + (protectedRows.length ? `. ${protectedRows.length} read-only system preset(s) protected.` : ".") });
    }
    if (req.method === "POST" && subAction === "bulk-status") {
      const d = await readBody(req);
      const nextActive = d?.is_active === true;
      const idSet = new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number));
      let updatedCount = 0, skippedPresets = 0;
      const now = new Date().toISOString();
      rows.forEach(r => {
        if (!idSet.has(r.id)) return;
        if (r.is_system_preset) { skippedPresets++; return; }
        r.is_active = nextActive; r.version = (r.version || 1) + 1; r.updated_at = now; r.updated_by = actor; updatedCount++;
      });
      return sendJson(res, 200, { success: true, tab_key: tabKey, updatedCount, skippedPresets });
    }
    if (req.method === "GET" && !recId && !subAction) {
      const q = String(new URL(req.url, "http://localhost").searchParams.get("q") || "").trim().toLowerCase();
      const nat = String(new URL(req.url, "http://localhost").searchParams.get("nature_of_supply") || "").toUpperCase();
      const filtered = rows.filter(r =>
        (!nat || r.nature_of_supply === nat) &&
        (!q || JSON.stringify(r).toLowerCase().includes(q))
      );
      return sendJson(res, 200, {
        success: true, tab_key: tabKey, label: def.label, table: def.table,
        rows: filtered,
        counts: { total: rows.length, presets: rows.filter(r => r.is_system_preset).length, custom: rows.filter(r => !r.is_system_preset).length, active: rows.filter(r => r.is_active !== false).length }
      });
    }
    if (req.method === "POST" && !recId && !subAction) {
      const d = await readBody(req);
      const val = validateTabPayload(tabKey, d);
      const prefix = getIdPrefix(tabKey, val);
      const code = nextDemoCode(rows, def.codeField, prefix);
      const now = new Date().toISOString();
      const rec = {
        id: seq.nextId++, company_id: cid, ...val,
        [def.codeField]: code, is_system_preset: false,
        cloned_from_id: null, cloned_from_code: null,
        version: 1, created_by: actor, updated_by: actor, created_at: now, updated_at: now
      };
      rows.unshift(rec);
      return sendJson(res, 201, { success: true, tab_key: tabKey, record: rec, message: `Saved ${code} in ${def.label}.` });
    }
    if (recId && req.method === "POST" && subAction === "clone") {
      if (tabKey === "overrides") return deny(res, 400, "OVERRIDES CANNOT BE CLONED");
      const src = rows.find(r => r.id === recId);
      if (!src) return deny(res, 404, "RECORD NOT FOUND");
      const prefix = getIdPrefix(tabKey, src);
      const code = nextDemoCode(rows, def.codeField, prefix);
      const now = new Date().toISOString();
      const clone = {
        ...src,
        id: seq.nextId++,
        [def.codeField]: code,
        is_system_preset: false,
        cloned_from_id: src.id,
        cloned_from_code: src[def.codeField],
        version: 1,
        created_by: actor,
        updated_by: actor,
        created_at: now,
        updated_at: now
      };
      if (clone.classification_name) clone.classification_name = `${clone.classification_name} (Copy)`;
      if (clone.rule_title) clone.rule_title = `${clone.rule_title} (Copy)`;
      if (clone.config_name) clone.config_name = `${clone.config_name} (Copy)`;
      if (clone.description && tabKey === "hsn_sac_rates") clone.description = `${clone.description} (Copy)`;
      rows.unshift(clone);
      return sendJson(res, 201, { success: true, tab_key: tabKey, record: clone, message: `Cloned ${src[def.codeField]} → ${code} (editable).` });
    }
    if (recId && req.method === "PATCH" && !subAction) {
      const rec = rows.find(r => r.id === recId);
      if (!rec) return deny(res, 404, "RECORD NOT FOUND");
      if (rec.is_system_preset) {
        return deny(res, 403, `SYSTEM_PRESET_READ_ONLY: ${rec[def.codeField]} is a read-only preset. Click Clone or create an Override.`);
      }
      const d = await readBody(req);
      if (d.version !== undefined && Number(d.version) !== Number(rec.version)) {
        return deny(res, 409, `VERSION_CONFLICT: Record modified by another session (expected v${rec.version}). Reload and retry.`);
      }
      const val = validateTabPayload(tabKey, { ...rec, ...d });
      Object.assign(rec, val, { version: (rec.version || 1) + 1, updated_by: actor, updated_at: new Date().toISOString() });
      return sendJson(res, 200, { success: true, tab_key: tabKey, record: rec, message: `Updated ${rec[def.codeField]} (v${rec.version}).` });
    }
    return deny(res, 404, "GST TAB ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "GST TAB ERROR");
  }
}

// =====================================================================
// POSTGRES SCHEMA, SEED & API HANDLER
// =====================================================================
async function ensureTabSchema(pool) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS public.gst_tab_outward (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'outward' CHECK (tab_key = 'outward'),
      classification_code TEXT NOT NULL, classification_name TEXT NOT NULL,
      nature_of_supply TEXT NOT NULL CHECK (nature_of_supply IN ('GOODS','SERVICES')),
      type_of_supply TEXT NOT NULL CHECK (type_of_supply IN ('OUTWARD_TAXABLE','OUTWARD_ZERO_RATED','OUTWARD_NIL_EXEMPT','OUTWARD_NON_GST')),
      gstr3b_bucket TEXT NOT NULL DEFAULT '3.1(a)',
      hsn_code TEXT NOT NULL DEFAULT '', sac_code TEXT NOT NULL DEFAULT '',
      zero_rated_classification TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
      export_sez_classification TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
      igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      effective_from DATE NOT NULL, remarks TEXT NOT NULL DEFAULT '',
      is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, classification_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_inward (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'inward' CHECK (tab_key = 'inward'),
      classification_code TEXT NOT NULL, classification_name TEXT NOT NULL,
      nature_of_supply TEXT NOT NULL CHECK (nature_of_supply IN ('GOODS','SERVICES')),
      eligible_itc TEXT NOT NULL DEFAULT 'YES', itc_available_type TEXT NOT NULL DEFAULT 'ALL_OTHER_ITC',
      gstr3b_bucket TEXT NOT NULL DEFAULT '4(A)(5)',
      hsn_code TEXT NOT NULL DEFAULT '', sac_code TEXT NOT NULL DEFAULT '',
      igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      is_proportionate_ineligible TEXT NOT NULL DEFAULT 'NO', is_common_gst_itc TEXT NOT NULL DEFAULT 'NO',
      itc_reversed_type TEXT NOT NULL DEFAULT 'NONE', rcm_applicable TEXT NOT NULL DEFAULT 'NO',
      is_non_gst_supply BOOLEAN NOT NULL DEFAULT FALSE,
      effective_from DATE NOT NULL, remarks TEXT NOT NULL DEFAULT '',
      is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, classification_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_section_rules (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'section_rules' CHECK (tab_key = 'section_rules'),
      rule_code TEXT NOT NULL, rule_title TEXT NOT NULL, category TEXT NOT NULL,
      legal_reference TEXT NOT NULL DEFAULT '', applies_to TEXT NOT NULL DEFAULT 'BOTH',
      tax_effect TEXT NOT NULL DEFAULT 'STANDARD', description TEXT NOT NULL DEFAULT '',
      effective_from DATE NOT NULL, is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, rule_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_eway_config (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'eway_config' CHECK (tab_key = 'eway_config'),
      config_code TEXT NOT NULL, config_name TEXT NOT NULL,
      eway_applicable TEXT NOT NULL DEFAULT 'YES', threshold_amount NUMERIC(14,2) NOT NULL DEFAULT 50000,
      supply_type TEXT NOT NULL DEFAULT 'OUTWARD', sub_supply_type TEXT NOT NULL DEFAULT 'SUPPLY',
      doc_type TEXT NOT NULL DEFAULT 'TAX_INVOICE', exempt_reason TEXT NOT NULL DEFAULT '',
      legal_reference TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL,
      is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, config_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_einvoice_config (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'einvoice_config' CHECK (tab_key = 'einvoice_config'),
      config_code TEXT NOT NULL, config_name TEXT NOT NULL,
      einvoice_applicable TEXT NOT NULL DEFAULT 'YES', supply_type TEXT NOT NULL DEFAULT 'B2B',
      doc_type TEXT NOT NULL DEFAULT 'INV', exemption_reason TEXT NOT NULL DEFAULT '',
      turnover_note TEXT NOT NULL DEFAULT '', legal_reference TEXT NOT NULL DEFAULT '',
      effective_from DATE NOT NULL, is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, config_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_hsn_sac_rates (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'hsn_sac_rates' CHECK (tab_key = 'hsn_sac_rates'),
      rate_code TEXT NOT NULL, nature_of_supply TEXT NOT NULL,
      hsn_sac_code TEXT NOT NULL, description TEXT NOT NULL,
      igst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      sgst_rate NUMERIC(8,4) NOT NULL DEFAULT 0, cess_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
      notification_no TEXT NOT NULL DEFAULT '', effective_from DATE NOT NULL,
      is_system_preset BOOLEAN NOT NULL DEFAULT FALSE,
      cloned_from_id BIGINT NULL, cloned_from_code TEXT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, rate_code)
    )`,
    `CREATE TABLE IF NOT EXISTS public.gst_tab_overrides (
      id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
      tab_key TEXT NOT NULL DEFAULT 'overrides' CHECK (tab_key = 'overrides'),
      override_code TEXT NOT NULL, source_tab_key TEXT NOT NULL,
      source_record_id TEXT NOT NULL, source_code TEXT NOT NULL DEFAULT '',
      override_field TEXT NOT NULL DEFAULT 'RECLASSIFICATION',
      previous_value TEXT NOT NULL DEFAULT '', override_value TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL, effective_from DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING', before_snapshot JSONB NULL, after_snapshot JSONB NULL,
      is_system_preset BOOLEAN NOT NULL DEFAULT FALSE, version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (company_id, override_code)
    )`
  ];
  for (const s of statements) await pool.query(s);
}

const PG_WRITABLE_COLS = {
  outward: ["classification_code","classification_name","nature_of_supply","type_of_supply","gstr3b_bucket","hsn_code","sac_code","zero_rated_classification","export_sez_classification","igst_rate","cgst_rate","sgst_rate","cess_rate","effective_from","remarks","is_active"],
  inward: ["classification_code","classification_name","nature_of_supply","eligible_itc","itc_available_type","gstr3b_bucket","hsn_code","sac_code","igst_rate","cgst_rate","sgst_rate","cess_rate","is_proportionate_ineligible","is_common_gst_itc","itc_reversed_type","rcm_applicable","is_non_gst_supply","effective_from","remarks","is_active"],
  section_rules: ["rule_code","rule_title","category","legal_reference","applies_to","tax_effect","description","effective_from","is_active"],
  eway_config: ["config_code","config_name","eway_applicable","threshold_amount","supply_type","sub_supply_type","doc_type","exempt_reason","legal_reference","effective_from","is_active"],
  einvoice_config: ["config_code","config_name","einvoice_applicable","supply_type","doc_type","exemption_reason","turnover_note","legal_reference","effective_from","is_active"],
  hsn_sac_rates: ["rate_code","nature_of_supply","hsn_sac_code","description","igst_rate","cgst_rate","sgst_rate","cess_rate","notification_no","effective_from","is_active"],
  overrides: ["override_code","source_tab_key","source_record_id","source_code","override_field","previous_value","override_value","reason","effective_from","status","before_snapshot","after_snapshot"]
};

const seededCompanies = new Set();
async function ensurePgPresets(pool, cid) {
  if (seededCompanies.has(cid)) return;
  for (const tabKey of Object.keys(SYSTEM_PRESETS)) {
    const def = TAB_DEFS[tabKey];
    const cols = PG_WRITABLE_COLS[tabKey];
    for (const preset of SYSTEM_PRESETS[tabKey]) {
      const val = validateTabPayload(tabKey, preset);
      const data = { ...val, [def.codeField]: preset[def.codeField] };
      const allCols = ["company_id", "tab_key", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, tabKey, ...cols.map(c => data[c]), true, "SYSTEM_PRESET", "SYSTEM_PRESET"];
      const placeholders = vals.map((_, i) => `$${i + 1}`).join(",");
      await pool.query(
        `INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${placeholders}) ON CONFLICT (company_id, ${def.codeField}) DO NOTHING`,
        vals
      );
    }
  }
  seededCompanies.add(cid);
}

async function nextPgCode(pool, def, cid, prefix) {
  const res = await pool.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(${def.codeField}, '^.*[^0-9]', ''), '')::BIGINT), 0) AS max_num
     FROM ${def.table} WHERE company_id = $1 AND ${def.codeField} LIKE $2`,
    [cid, prefix + "%"]
  );
  return formatCode(prefix, Number(res.rows[0]?.max_num || 0) + 1);
}

async function handlePgTabs({ req, res, urlPath, user, cid, actor, pool, readBody, sendJson, deny, permit }) {
  const base = "/api/finance/gst-classifications/tabs";
  if (!urlPath.startsWith(base)) return false;
  await ensureTabSchema(pool);
  await ensurePgPresets(pool, cid);

  try {
    if (req.method === "GET" && urlPath === base + "/meta") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VIEW DENIED");
      return sendJson(res, 200, getTabsMeta());
    }
    if (req.method === "GET" && urlPath === base + "/returns-prep") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VIEW DENIED");
      const [outR, inR] = await Promise.all([
        pool.query("SELECT * FROM public.gst_tab_outward WHERE company_id=$1 ORDER BY id DESC", [cid]),
        pool.query("SELECT * FROM public.gst_tab_inward WHERE company_id=$1 ORDER BY id DESC", [cid])
      ]);
      return sendJson(res, 200, { success: true, ...buildReturnsSummary(outR.rows, inR.rows) });
    }

    const m = urlPath.match(/^\/api\/finance\/gst-classifications\/tabs\/([a-z_]+)(?:\/(\d+)(?:\/(clone))?|\/(bulk-delete|bulk-status|template\.xlsx|export\.xlsx|import\.xlsx))?$/);
    if (!m) return deny(res, 404, "GST TAB ENDPOINT NOT FOUND");

    const tabKey = m[1];
    const def = TAB_DEFS[tabKey];
    if (!def) return deny(res, 404, `UNKNOWN GST TAB "${tabKey}"`);
    const cols = PG_WRITABLE_COLS[tabKey];
    const recId = m[2] ? Number(m[2]) : null;
    const subAction = m[3] || m[4] || "";

    const sendXlsx = (name, buf) => {
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": buf.length,
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return true;
    };

    if (req.method === "GET" && subAction === "template.xlsx") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VIEW DENIED");
      const cacheKey = `gst-tab-template:${tabKey}`;
      let buffer = excelCache.get(cacheKey);
      if (!buffer) {
        const wb = await buildTabWorkbook(tabKey, [], "template");
        buffer = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
      }
      return sendXlsx(`${def.exportFile}-Template.xlsx`, buffer);
    }
    if (req.method === "POST" && subAction === "export.xlsx") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VIEW DENIED");
      const d = await readBody(req).catch(() => ({}));
      const ids = Array.isArray(d?.ids) && d.ids.length ? d.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0) : null;
      const r = ids
        ? await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id = ANY($2::bigint[]) ORDER BY id DESC`, [cid, ids])
        : await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY id DESC`, [cid]);
      const wb = await buildTabWorkbook(tabKey, r.rows, "export");
      return sendXlsx(`${def.exportFile}-Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
    }
    if (req.method === "POST" && subAction === "import.xlsx") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "IMPORT DENIED");
      const d = await readBody(req, 7 * 1024 * 1024);
      const mode = String(d?.mode || "preview").toLowerCase();
      const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      if (!b64) return deny(res, 400, "EXCEL FILE CONTENT REQUIRED");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
      const parsed = await parseTabWorkbook(tabKey, buf);
      if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
      const inserted = [];
      for (const vr of parsed.validRows) {
        const prefix = getIdPrefix(tabKey, vr.data);
        const code = await nextPgCode(pool, def, cid, prefix);
        const data = { ...vr.data, [def.codeField]: code };
        const allCols = ["company_id", "tab_key", ...cols, "is_system_preset", "created_by", "updated_by"];
        const vals = [cid, tabKey, ...cols.map(c => data[c]), false, actor, actor];
        const ph = vals.map((_, i) => `$${i + 1}`).join(",");
        const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
        inserted.push(ins.rows[0]);
      }
      return sendJson(res, 201, { success: true, mode: "commit", tab_key: tabKey, importedCount: inserted.length, invalidRows: parsed.invalidRows, message: `Imported ${inserted.length} row(s) into ${def.label}.` });
    }
    if (req.method === "POST" && subAction === "bulk-delete") {
      if (tabKey === "overrides") return deny(res, 403, "OVERRIDE AUDIT LOG RECORDS CANNOT BE DELETED");
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "DEACTIVATE")) return deny(res, 403, "DELETE DENIED");
      const d = await readBody(req);
      const ids = (Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
      if (!ids.length) return deny(res, 400, "NO IDS SELECTED");
      const presetRes = await pool.query(`SELECT id, ${def.codeField} AS code FROM ${def.table} WHERE company_id=$1 AND id = ANY($2::bigint[]) AND is_system_preset=TRUE`, [cid, ids]);
      const delRes = await pool.query(`DELETE FROM ${def.table} WHERE company_id=$1 AND id = ANY($2::bigint[]) AND is_system_preset=FALSE RETURNING id`, [cid, ids]);
      const protectedRows = presetRes.rows.map(r => ({ id: r.id, code: r.code, reason: "Read-only System Preset" }));
      return sendJson(res, 200, { success: true, tab_key: tabKey, deletedCount: delRes.rowCount, protected: protectedRows, message: `Deleted ${delRes.rowCount} row(s)` + (protectedRows.length ? `. ${protectedRows.length} preset(s) protected.` : ".") });
    }
    if (req.method === "POST" && subAction === "bulk-status") {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "STATUS UPDATE DENIED");
      const d = await readBody(req);
      const nextActive = d?.is_active === true;
      const ids = (Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
      const upd = await pool.query(`UPDATE ${def.table} SET is_active=$3, version=version+1, updated_by=$4, updated_at=NOW() WHERE company_id=$1 AND id = ANY($2::bigint[]) AND is_system_preset=FALSE`, [cid, ids, nextActive, actor]);
      return sendJson(res, 200, { success: true, tab_key: tabKey, updatedCount: upd.rowCount });
    }
    if (req.method === "GET" && !recId && !subAction) {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VIEW DENIED");
      const r = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 ORDER BY is_system_preset DESC, id DESC`, [cid]);
      const rows = r.rows;
      return sendJson(res, 200, {
        success: true, tab_key: tabKey, label: def.label, table: def.table, rows,
        counts: { total: rows.length, presets: rows.filter(x => x.is_system_preset).length, custom: rows.filter(x => !x.is_system_preset).length, active: rows.filter(x => x.is_active !== false).length }
      });
    }
    if (req.method === "POST" && !recId && !subAction) {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "CREATE DENIED");
      const d = await readBody(req);
      const val = validateTabPayload(tabKey, d);
      const prefix = getIdPrefix(tabKey, val);
      const code = await nextPgCode(pool, def, cid, prefix);
      const data = { ...val, [def.codeField]: code };
      const allCols = ["company_id", "tab_key", ...cols, "is_system_preset", "created_by", "updated_by"];
      const vals = [cid, tabKey, ...cols.map(c => data[c]), false, actor, actor];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return sendJson(res, 201, { success: true, tab_key: tabKey, record: ins.rows[0], message: `Saved ${code} in ${def.label}.` });
    }
    if (recId && req.method === "POST" && subAction === "clone") {
      if (tabKey === "overrides") return deny(res, 400, "OVERRIDES CANNOT BE CLONED");
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "CLONE DENIED");
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const src = srcRes.rows[0];
      const prefix = getIdPrefix(tabKey, src);
      const code = await nextPgCode(pool, def, cid, prefix);
      const data = { ...src, [def.codeField]: code };
      if (data.classification_name) data.classification_name = `${data.classification_name} (Copy)`;
      if (data.rule_title) data.rule_title = `${data.rule_title} (Copy)`;
      if (data.config_name) data.config_name = `${data.config_name} (Copy)`;
      if (data.description && tabKey === "hsn_sac_rates") data.description = `${data.description} (Copy)`;
      const allCols = ["company_id", "tab_key", ...cols, "is_system_preset", "cloned_from_id", "cloned_from_code", "created_by", "updated_by"];
      const vals = [cid, tabKey, ...cols.map(c => data[c]), false, src.id, src[def.codeField], actor, actor];
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const ins = await pool.query(`INSERT INTO ${def.table} (${allCols.join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return sendJson(res, 201, { success: true, tab_key: tabKey, record: ins.rows[0], message: `Cloned ${src[def.codeField]} → ${code} (editable).` });
    }
    if (recId && req.method === "PATCH" && !subAction) {
      if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "EDIT DENIED");
      const srcRes = await pool.query(`SELECT * FROM ${def.table} WHERE company_id=$1 AND id=$2`, [cid, recId]);
      if (!srcRes.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      const rec = srcRes.rows[0];
      if (rec.is_system_preset) {
        return deny(res, 403, `SYSTEM_PRESET_READ_ONLY: ${rec[def.codeField]} is a read-only preset. Click Clone or create an Override.`);
      }
      const d = await readBody(req);
      if (d.version !== undefined && Number(d.version) !== Number(rec.version)) {
        return deny(res, 409, `VERSION_CONFLICT: Record modified by another session (expected v${rec.version}). Reload and retry.`);
      }
      const val = validateTabPayload(tabKey, { ...rec, ...d });
      const editCols = cols.filter(c => c !== def.codeField);
      const sets = editCols.map((c, i) => `${c}=$${i + 3}`).join(",");
      const upd = await pool.query(
        `UPDATE ${def.table} SET ${sets}, version=version+1, updated_by=$${editCols.length + 3}, updated_at=NOW() WHERE company_id=$1 AND id=$2 AND is_system_preset=FALSE RETURNING *`,
        [cid, recId, ...editCols.map(c => val[c]), actor]
      );
      return sendJson(res, 200, { success: true, tab_key: tabKey, record: upd.rows[0], message: `Updated ${upd.rows[0][def.codeField]} (v${upd.rows[0].version}).` });
    }
    return deny(res, 404, "GST TAB ENDPOINT NOT FOUND");
  } catch (e) {
    return deny(res, e.statusCode || 400, e.message || "GST TAB ERROR");
  }
}

module.exports = {
  TAB_DEFS,
  WRITABLE_TAB_KEYS,
  SYSTEM_PRESETS,
  getTabsMeta,
  validateTabPayload,
  ensureTabSchema,
  ensurePgPresets,
  ensureDemoTabs,
  buildTabWorkbook,
  parseTabWorkbook,
  buildReturnsSummary,
  handleDemoTabs,
  handlePgTabs
};
