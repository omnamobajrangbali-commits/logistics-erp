"use strict";

const INDIA_STATES = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory"
};

const SUPPLY_NATURES = ["GOODS", "SERVICES"];
const TRANSACTION_NATURES = ["OUTWARD", "INWARD", "BOTH"]; // BOTH retained strictly for reading legacy rows
const GST_TREATMENTS = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST", "ZERO_RATED"];
const RCM_OPTIONS = ["NO", "YES", "CONDITIONAL"];
const ITC_OPTIONS = ["ELIGIBLE", "INELIGIBLE", "RESTRICTED", "PARTIAL"];
const ITC_TX_OPTIONS = [...ITC_OPTIONS, "NOT_APPLICABLE"];
const SEC175_OPTIONS = ["NO", "YES", "CONDITIONAL"];
const YES_NO = ["YES", "NO"];

// GSTR-3B Outward Supply Categories (v3: Zero Rated & Export/SEZ active ONLY for OUTWARD_ZERO_RATED)
const OUTWARD_NATURE_OF_SUPPLY = [
  { code: "OUTWARD_TAXABLE", gstr3b: "3.1(a)", treatment: "TAXABLE", allowZeroRated: false, allowExportSez: false, label: "(a) Outward Taxable supplies (other than zero rated, nil rated and exempted)" },
  { code: "OUTWARD_ZERO_RATED", gstr3b: "3.1(b)", treatment: "ZERO_RATED", allowZeroRated: true, allowExportSez: true, label: "(b) Outward Taxable supplies (zero rated)" },
  { code: "OUTWARD_NIL_EXEMPT", gstr3b: "3.1(c)", treatment: "EXEMPT", allowZeroRated: false, allowExportSez: false, label: "(c) Other Outward supplies (Nil rated, exempted)" },
  { code: "OUTWARD_NON_GST", gstr3b: "3.1(e)", treatment: "NON_GST", allowZeroRated: false, allowExportSez: false, label: "(e) Non-GST Outward supplies" }
];

// GSTR-3B Inward Supply Categories (v3: (6) Non GST supply freezes entire form)
const INWARD_NATURE_OF_SUPPLY = [
  { code: "INWARD_TAXABLE", gstr3b: "4(A)(5)", treatment: "TAXABLE", label: "Inward Taxable supplies (Regular)" },
  { code: "INWARD_RCM", gstr3b: "3.1(d)", treatment: "TAXABLE", label: "(d) Inward supplies liable to Reverse Charge" },
  { code: "INWARD_IMPORT_GOODS", gstr3b: "4(A)(1)", treatment: "TAXABLE", label: "Import of goods" },
  { code: "INWARD_IMPORT_SERVICES", gstr3b: "4(A)(2)", treatment: "TAXABLE", label: "Import of services" },
  { code: "INWARD_ISD", gstr3b: "4(A)(4)", treatment: "TAXABLE", label: "Inward supplies from ISD" },
  { code: "INWARD_EXEMPT_NIL", gstr3b: "5", treatment: "EXEMPT", label: "Exempt / Nil rated inward supplies" },
  { code: "INWARD_NON_GST", gstr3b: "5", treatment: "NON_GST", label: "(6) Non GST supply" }
];

const ALL_NATURE_OF_SUPPLY_CODES = [
  ...OUTWARD_NATURE_OF_SUPPLY.map(x => x.code),
  ...INWARD_NATURE_OF_SUPPLY.map(x => x.code)
];
const OUTWARD_NATURE_CODES = OUTWARD_NATURE_OF_SUPPLY.map(x => x.code);
const INWARD_NATURE_CODES = INWARD_NATURE_OF_SUPPLY.map(x => x.code);

const ZERO_RATED_CLASSIFICATIONS = [
  { code: "NOT_APPLICABLE", label: "Not Applicable" },
  { code: "WITH_PAYMENT_OF_TAX", label: "With Payment of Tax" },
  { code: "WITHOUT_PAYMENT_LUT_BOND", label: "Without Payment (LUT / Bond)" }
];
const ZERO_RATED_CODES = ZERO_RATED_CLASSIFICATIONS.map(x => x.code);

const EXPORT_SEZ_CLASSIFICATIONS = [
  { code: "NOT_APPLICABLE", label: "Not Applicable (Domestic)" },
  { code: "EXPORT_GOODS", label: "Export of Goods" },
  { code: "EXPORT_SERVICES", label: "Export of Services" },
  { code: "SEZ_WITH_TAX", label: "SEZ Supply (With Tax)" },
  { code: "SEZ_WITHOUT_TAX", label: "SEZ Supply (Without Tax / LUT)" },
  { code: "DEEMED_EXPORT", label: "Deemed Export" }
];
const EXPORT_SEZ_CODES = EXPORT_SEZ_CLASSIFICATIONS.map(x => x.code);

// GSTR-3B Table 4(A) — ITC Available (Whether in full or part)
const ITC_AVAILABLE_CLASSIFICATIONS = [
  { code: "NOT_APPLICABLE", gstr3b: "", label: "Not Applicable" },
  { code: "IMPORT_OF_GOODS", gstr3b: "4(A)(1)", label: "(1) Import of goods" },
  { code: "IMPORT_OF_SERVICES", gstr3b: "4(A)(2)", label: "(2) Import of services" },
  { code: "INWARD_RCM", gstr3b: "4(A)(3)", label: "(3) Inward supplies liable to reverse charge (other than 1 & 2 above)" },
  { code: "INWARD_ISD", gstr3b: "4(A)(4)", label: "(4) Inward supplies from ISD" },
  { code: "ALL_OTHER_ITC", gstr3b: "4(A)(5)", label: "(5) All other ITC" }
];
const ITC_AVAILABLE_CODES = ITC_AVAILABLE_CLASSIFICATIONS.map(x => x.code);

// GSTR-3B Table 4(B) — ITC Reversed (v3 numbering matching user brief)
const ITC_REVERSAL_CLASSIFICATIONS = [
  { code: "NONE", gstr3b: "", label: "None" },
  { code: "RULE_38", gstr3b: "4(B)(1)", label: "(1) As per rules 38 of CGST Rules" },
  { code: "RULE_42", gstr3b: "4(B)(1)", label: "(3) As per rules 42 of CGST Rules" },
  { code: "RULE_43", gstr3b: "4(B)(1)", label: "(4) As per rules 43 of CGST Rules" },
  { code: "SECTION_17_5", gstr3b: "4(B)(1)", label: "(5) As per section 17(5) of CGST Act/Rules" },
  { code: "OTHER_REVERSAL", gstr3b: "4(B)(2)", label: "(2) Others" }
];
const ITC_REVERSAL_CODES = ITC_REVERSAL_CLASSIFICATIONS.map(x => x.code);

// Transaction / Reconciliation-level GSTR-3B Table 4(D) — NOT mapped in GST-001 Master
const ITC_TX_RECON_CLASSIFICATIONS = [
  { code: "RECLAIMED_4D1", gstr3b: "4(D)(1)", label: "(1) ITC reclaimed which was reversed under Table 4(B)(2) in earlier tax period" },
  { code: "INELIGIBLE_16_4_POS_4D2", gstr3b: "4(D)(2)", label: "(2) Ineligible ITC under section 16(4) & ITC restricted due to PoS rules" }
];

// CGST Act Schedules I, II, III (v3 — applies to Outward & Inward classification)
const SCHEDULE_CLASSIFICATIONS = [
  { code: "NONE", label: "Regular Supply (With Consideration — Sec 7(1)(a))" },
  { code: "SCHEDULE_I", label: "Schedule I — Supply without Consideration (Sec 7(1)(c))" },
  { code: "SCHEDULE_II", label: "Schedule II — Treated as Supply of Goods / Services (Sec 7(1A))" },
  { code: "SCHEDULE_III", label: "Schedule III — Neither Goods nor Services (Negative List)" }
];
const SCHEDULE_CODES = SCHEDULE_CLASSIFICATIONS.map(x => x.code);

const SCHEDULE_CLAUSES = [
  { schedule: "NONE", code: "NONE", supplyNature: "BOTH", label: "Not Applicable (Standard Supply)" },
  // Schedule I
  { schedule: "SCHEDULE_I", code: "SCH_I_1_PERMANENT_TRANSFER", supplyNature: "GOODS", label: "Para 1: Permanent transfer / disposal of business assets (ITC availed)" },
  { schedule: "SCHEDULE_I", code: "SCH_I_2_RELATED_DISTINCT", supplyNature: "BOTH", label: "Para 2: Supply between related / distinct persons (branch transfer)" },
  { schedule: "SCHEDULE_I", code: "SCH_I_3_PRINCIPAL_AGENT", supplyNature: "GOODS", label: "Para 3: Supply between principal and agent" },
  { schedule: "SCHEDULE_I", code: "SCH_I_4_IMPORT_RELATED", supplyNature: "SERVICES", label: "Para 4: Import of services from related person / establishment outside India" },
  // Schedule II (prominent for Services & composite activities)
  { schedule: "SCHEDULE_II", code: "SCH_II_1_TRANSFER_TITLE", supplyNature: "GOODS", label: "Para 1: Transfer of title / right to use goods" },
  { schedule: "SCHEDULE_II", code: "SCH_II_2_LAND_BUILDING", supplyNature: "SERVICES", label: "Para 2: Lease, tenancy, easement, licence to occupy land or building" },
  { schedule: "SCHEDULE_II", code: "SCH_II_3_TREATMENT_PROCESS", supplyNature: "SERVICES", label: "Para 3: Job work / treatment or process on another person's goods" },
  { schedule: "SCHEDULE_II", code: "SCH_II_4_TRANSFER_BUSINESS_ASSETS", supplyNature: "BOTH", label: "Para 4: Transfer / private use of business assets" },
  { schedule: "SCHEDULE_II", code: "SCH_II_5_SERVICES_LIST", supplyNature: "SERVICES", label: "Para 5: Renting, construction, IP temp transfer, software, agreeing to tolerate" },
  { schedule: "SCHEDULE_II", code: "SCH_II_6_COMPOSITE_SUPPLY", supplyNature: "SERVICES", label: "Para 6: Works contract & restaurant / outdoor catering composite supply" },
  // Schedule III (negative list — no GST tax)
  { schedule: "SCHEDULE_III", code: "SCH_III_1_EMPLOYEE_SERVICES", supplyNature: "SERVICES", label: "Para 1: Services by an employee to the employer" },
  { schedule: "SCHEDULE_III", code: "SCH_III_2_COURT_TRIBUNAL", supplyNature: "SERVICES", label: "Para 2: Services by any Court or Tribunal" },
  { schedule: "SCHEDULE_III", code: "SCH_III_3_CONSTITUTIONAL", supplyNature: "SERVICES", label: "Para 3: Functions by MP/MLA/Constitutional authorities" },
  { schedule: "SCHEDULE_III", code: "SCH_III_4_FUNERAL_BURIAL", supplyNature: "SERVICES", label: "Para 4: Funeral, burial, crematorium or mortuary services" },
  { schedule: "SCHEDULE_III", code: "SCH_III_5_SALE_LAND_BUILDING", supplyNature: "BOTH", label: "Para 5: Sale of land & completed building (post-CC)" },
  { schedule: "SCHEDULE_III", code: "SCH_III_6_ACTIONABLE_CLAIMS", supplyNature: "GOODS", label: "Para 6: Actionable claims (other than specified actionable claims)" },
  { schedule: "SCHEDULE_III", code: "SCH_III_7_OUTSIDE_INDIA_SUPPLY", supplyNature: "GOODS", label: "Para 7: Merchanting trade (non-taxable territory to non-taxable territory)" },
  { schedule: "SCHEDULE_III", code: "SCH_III_8_WAREHOUSED_HIGH_SEAS", supplyNature: "GOODS", label: "Para 8: Warehoused goods / High sea sales before clearance" }
];
const SCHEDULE_CLAUSE_CODES = SCHEDULE_CLAUSES.map(x => x.code);

// GST Valuation Rules (CGST Act Sec 15 & CGST Rules 27–35) — default seeded per company
const DEFAULT_VALUATION_RULES = [
  { rule_code: "SEC_15_1_TX_VALUE", rule_name: "Transaction Value (Default)", legal_section: "CGST Act Sec 15(1)", is_default: true, description: "Price actually paid or payable where supplier & recipient are not related and price is the sole consideration." },
  { rule_code: "RULE_27", rule_name: "Consideration Not Wholly in Money", legal_section: "CGST Rule 27", is_default: false, description: "Open market value, or monetary + non-monetary value, or like kind & quality, or Rule 30/31." },
  { rule_code: "RULE_28", rule_name: "Related / Distinct Persons", legal_section: "CGST Rule 28", is_default: false, description: "Open market value (or 90% resale option; invoice value deemed OMV where recipient gets full ITC)." },
  { rule_code: "RULE_29", rule_name: "Supply Through Agent", legal_section: "CGST Rule 29", is_default: false, description: "Open market value or 90% of price charged by recipient to unrelated customer." },
  { rule_code: "RULE_30", rule_name: "Cost-Based Valuation (110%)", legal_section: "CGST Rule 30", is_default: false, description: "110% of cost of production, manufacture, or provision of services." },
  { rule_code: "RULE_31", rule_name: "Residual Method", legal_section: "CGST Rule 31", is_default: false, description: "Reasonable means consistent with Section 15 principles." },
  { rule_code: "RULE_31A", rule_name: "Lottery, Betting, Gambling & Horse Racing", legal_section: "CGST Rule 31A", is_default: false, description: "Special valuation basis for lottery, betting, gambling, casino & online gaming." },
  { rule_code: "RULE_32", rule_name: "Special Supplies (Forex / Air / Insurance / Margin)", legal_section: "CGST Rule 32", is_default: false, description: "Optional valuation for money changing, air travel agent, life insurance, second-hand goods & vouchers." },
  { rule_code: "RULE_33", rule_name: "Pure Agent Reimbursement", legal_section: "CGST Rule 33", is_default: false, description: "Expenditure incurred as pure agent excluded from taxable value if conditions satisfied." },
  { rule_code: "RULE_34", rule_name: "Foreign Currency Exchange Rate", legal_section: "CGST Rule 34", is_default: false, description: "CBIC notified rate (goods) / GAAP rate (services) on date of time of supply." },
  { rule_code: "RULE_35", rule_name: "Value Inclusive of Tax", legal_section: "CGST Rule 35", is_default: false, description: "Tax = (Value inclusive of tax × Tax rate %) ÷ (100 + Tax rate %)." }
];
const VALUATION_RULE_CODES = DEFAULT_VALUATION_RULES.map(x => x.rule_code);

// Separate E-Invoice & E-Way Bill classification enums
const EINVOICE_EWAY_CATEGORIES = ["EINVOICE", "EWAY_BILL", "BOTH"];
const EINVOICE_SUPPLY_TYPES = ["B2B", "SEZWP", "SEZWOP", "EXPWP", "EXPWOP", "DEXP"];
const EINVOICE_DOC_TYPES = ["INV", "CRN", "DBN"];
const EWAY_SUPPLY_TYPES = ["OUTWARD", "INWARD"];
const EWAY_SUB_SUPPLY_TYPES = [
  "SUPPLY", "IMPORT", "EXPORT", "JOB_WORK", "FOR_OWN_USE",
  "JOB_WORK_RETURNS", "SALES_RETURN", "OTHERS", "SKD_CKD_LOTS", "LINE_SALES", "RECIPIENT_NOT_KNOWN", "EXHIBITION_OR_FAIRS"
];
const EWAY_DOC_TYPES = ["TAX_INVOICE", "BILL_OF_SUPPLY", "BILL_OF_ENTRY", "DELIVERY_CHALLAN", "CREDIT_NOTE", "OTHERS"];

// POS Treatments — maintained strictly at Party / Ledger / Transaction level (NOT inside GST-001 form!)
const POS_TREATMENTS = [
  "LOCATION_OF_RECIPIENT",
  "LOCATION_OF_SUPPLIER",
  "PLACE_OF_PERFORMANCE",
  "IMMOVABLE_PROPERTY",
  "GOODS_DELIVERY_LOCATION",
  "GOODS_MOVEMENT_TERMINATION",
  "EXPORT_OUTSIDE_INDIA",
  "SEZ_SUPPLY",
  "OTHER_STATUTORY"
];

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function round3(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 1000) / 1000;
}

function isIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toIsoDate(v) {
  if (!v) return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).trim().slice(0, 10);
  return isIsoDate(s) ? s : "";
}

function inferNatureOfSupply(transactionNature, gstTreatment, rcmApplicable, isNonGst) {
  const tn = String(transactionNature || "OUTWARD").toUpperCase();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (isNonGst || trt === "NON_GST") return tn === "INWARD" ? "INWARD_NON_GST" : "OUTWARD_NON_GST";
  if (tn === "OUTWARD") {
    if (trt === "ZERO_RATED") return "OUTWARD_ZERO_RATED";
    if (trt === "EXEMPT" || trt === "NIL_RATED") return "OUTWARD_NIL_EXEMPT";
    return "OUTWARD_TAXABLE";
  }
  if (String(rcmApplicable || "NO").toUpperCase() === "YES") return "INWARD_RCM";
  if (trt === "EXEMPT" || trt === "NIL_RATED") return "INWARD_EXEMPT_NIL";
  return "INWARD_TAXABLE";
}

function inferTreatmentFromNature(natureOfSupply, fallback = "TAXABLE") {
  const found = [...OUTWARD_NATURE_OF_SUPPLY, ...INWARD_NATURE_OF_SUPPLY].find(x => x.code === String(natureOfSupply || "").toUpperCase());
  return found ? found.treatment : fallback;
}

function getOutwardNatureMeta(code) {
  return OUTWARD_NATURE_OF_SUPPLY.find(x => x.code === String(code || "").toUpperCase()) || null;
}

/**
 * Deterministic v3 freeze & normalization rules for GST-001 classifications:
 * - GOODS => sac_code cleared; SERVICES => hsn_code cleared.
 * - is_non_gst_supply = true (or *_NON_GST) => entire tax/RCM/ITC/schedule GST frozen.
 * - OUTWARD => Zero Rated & Export/SEZ frozen to NOT_APPLICABLE unless nature_of_supply === OUTWARD_ZERO_RATED.
 * - SCHEDULE_III => negative list (neither goods nor services) => rates forced 0, RCM NO, ITC NOT_APPLICABLE.
 * - INWARD (non-frozen) => eligible_itc_applicable defaults to 'YES'; NO forced 'INELIGIBLE' mapping in master.
 */
function normalizeGst001Rules(input = {}) {
  const dir = String(input.transaction_nature || "OUTWARD").trim().toUpperCase();
  const supplyNature = String(input.supply_nature || "SERVICES").trim().toUpperCase();
  const rawNos = String(input.nature_of_supply || "").trim().toUpperCase();
  const rawNonGst = input.is_non_gst_supply === true
    || String(input.is_non_gst_supply || "").toUpperCase() === "YES"
    || String(input.is_non_gst_supply || "").toUpperCase() === "TRUE"
    || rawNos === "INWARD_NON_GST"
    || rawNos === "OUTWARD_NON_GST"
    || String(input.gst_treatment || "").toUpperCase() === "NON_GST";

  const scheduleClass = SCHEDULE_CODES.includes(String(input.schedule_classification || "NONE").toUpperCase())
    ? String(input.schedule_classification || "NONE").toUpperCase()
    : "NONE";
  const isScheduleIII = scheduleClass === "SCHEDULE_III";

  // HSN vs SAC strictly tied to GOODS vs SERVICES
  const hsnRaw = String(input.hsn_code || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 20);
  const sacRaw = String(input.sac_code || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 20);
  const hsnCode = supplyNature === "GOODS" ? hsnRaw : "";
  const sacCode = supplyNature === "SERVICES" ? sacRaw : "";

  const isNonGstSupply = rawNonGst;
  const natureOfSupply = isNonGstSupply
    ? (dir === "INWARD" ? "INWARD_NON_GST" : "OUTWARD_NON_GST")
    : (rawNos || inferNatureOfSupply(dir, input.gst_treatment, input.rcm_applicable, false));

  let gstTreatment = isNonGstSupply
    ? "NON_GST"
    : (GST_TREATMENTS.includes(String(input.gst_treatment || "").toUpperCase())
      ? String(input.gst_treatment).toUpperCase()
      : inferTreatmentFromNature(natureOfSupply, "TAXABLE"));
  if (isScheduleIII && !isNonGstSupply) gstTreatment = "NON_GST";

  const frozenZeroTax = isNonGstSupply || isScheduleIII || gstTreatment === "EXEMPT" || gstTreatment === "NIL_RATED" || gstTreatment === "NON_GST";

  let zeroRated = "NOT_APPLICABLE";
  let exportSez = "NOT_APPLICABLE";
  let rcmApplicable = "NO";
  let eligibleItcApplicable = "NO";
  let itcAvail = "NOT_APPLICABLE";
  let itcEligibility = "NOT_APPLICABLE";
  let itcReversal = "NONE";
  let sec175 = "NO";

  if (dir === "OUTWARD") {
    const meta = getOutwardNatureMeta(natureOfSupply);
    if (!isNonGstSupply && !isScheduleIII && meta?.allowZeroRated) {
      zeroRated = ZERO_RATED_CODES.includes(String(input.zero_rated_classification || "").toUpperCase())
        ? String(input.zero_rated_classification).toUpperCase()
        : "WITHOUT_PAYMENT_LUT_BOND";
    }
    if (!isNonGstSupply && !isScheduleIII && meta?.allowExportSez) {
      exportSez = EXPORT_SEZ_CODES.includes(String(input.export_sez_classification || "").toUpperCase())
        ? String(input.export_sez_classification).toUpperCase()
        : "NOT_APPLICABLE";
    }
  } else {
    // INWARD supply — (6) Non GST supply or Schedule III freezes RCM & ITC completely
    if (!isNonGstSupply && !isScheduleIII) {
      const rcmRaw = String(input.rcm_applicable || (natureOfSupply === "INWARD_RCM" ? "YES" : "NO")).toUpperCase();
      rcmApplicable = RCM_OPTIONS.includes(rcmRaw) ? rcmRaw : "NO";

      // v3 rule: 4. Eligible ITC defaults to YES whenever GST is involved
      const rawEligFlag = input.eligible_itc_applicable;
      const defaultYes = rawEligFlag === undefined || rawEligFlag === null || rawEligFlag === "";
      const isEligYes = defaultYes
        ? (gstTreatment === "TAXABLE")
        : (rawEligFlag === true || String(rawEligFlag).toUpperCase() === "YES" || String(rawEligFlag).toUpperCase() === "TRUE");
      eligibleItcApplicable = isEligYes ? "YES" : "NO";

      if (isEligYes) {
        itcAvail = ITC_AVAILABLE_CODES.includes(String(input.itc_available_classification || "").toUpperCase())
          ? String(input.itc_available_classification).toUpperCase()
          : (rcmApplicable === "YES" ? "INWARD_RCM" : (natureOfSupply === "INWARD_IMPORT_GOODS" ? "IMPORT_OF_GOODS" : (natureOfSupply === "INWARD_IMPORT_SERVICES" ? "IMPORT_OF_SERVICES" : (natureOfSupply === "INWARD_ISD" ? "INWARD_ISD" : "ALL_OTHER_ITC"))));
        if (itcAvail === "NOT_APPLICABLE") itcAvail = rcmApplicable === "YES" ? "INWARD_RCM" : "ALL_OTHER_ITC";

        itcReversal = ITC_REVERSAL_CODES.includes(String(input.itc_reversal_classification || "NONE").toUpperCase())
          ? String(input.itc_reversal_classification || "NONE").toUpperCase()
          : "NONE";
        sec175 = itcReversal === "SECTION_17_5" ? "YES" : (SEC175_OPTIONS.includes(String(input.section_17_5_applicable || "NO").toUpperCase()) ? String(input.section_17_5_applicable || "NO").toUpperCase() : "NO");
        if (sec175 === "YES") itcReversal = "SECTION_17_5";
        // Master keeps ITC mapped as ELIGIBLE (actual ineligible/reclaim sits in reconciliation / tx level)
        itcEligibility = "ELIGIBLE";
      } else {
        itcAvail = "NOT_APPLICABLE";
        itcReversal = "NONE";
        sec175 = "NO";
        itcEligibility = "NOT_APPLICABLE";
      }
    }
  }

  const clauseRaw = String(input.schedule_clause || "NONE").toUpperCase();
  const validClause = SCHEDULE_CLAUSES.find(c => c.code === clauseRaw && (scheduleClass === "NONE" ? c.code === "NONE" : c.schedule === scheduleClass));
  const scheduleClause = validClause ? validClause.code : "NONE";

  const valuationRuleCode = String(input.valuation_rule_code || "SEC_15_1_TX_VALUE").trim().toUpperCase().slice(0, 40) || "SEC_15_1_TX_VALUE";

  return {
    transaction_nature: dir,
    supply_nature: supplyNature,
    is_non_gst_supply: isNonGstSupply,
    frozen_zero_tax: frozenZeroTax,
    nature_of_supply: natureOfSupply,
    gst_treatment: gstTreatment,
    hsn_code: hsnCode,
    sac_code: sacCode,
    zero_rated_classification: zeroRated,
    export_sez_classification: exportSez,
    rcm_applicable: rcmApplicable,
    eligible_itc_applicable: eligibleItcApplicable,
    itc_available_classification: itcAvail,
    itc_eligibility: itcEligibility,
    itc_reversal_classification: itcReversal,
    section_17_5_applicable: sec175,
    schedule_classification: scheduleClass,
    schedule_clause: scheduleClause,
    valuation_rule_code: valuationRuleCode
  };
}

function resolveGstr3bCategory({ transactionNature, natureOfSupply, gstTreatment, rcmApplicable, itcAvailableClassification, itcReversalClassification, section175Applicable, isNonGstSupply }) {
  const tn = String(transactionNature || "").toUpperCase();
  const nos = String(natureOfSupply || "").toUpperCase();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  const rcm = String(rcmApplicable || "NO").toUpperCase();

  if (isNonGstSupply || nos === "INWARD_NON_GST" || nos === "OUTWARD_NON_GST" || trt === "NON_GST") {
    return tn === "OUTWARD" ? "3.1(e)" : "5";
  }

  if (tn === "OUTWARD") {
    const outMatch = OUTWARD_NATURE_OF_SUPPLY.find(x => x.code === nos);
    if (outMatch) return outMatch.gstr3b;
    if (trt === "ZERO_RATED") return "3.1(b)";
    if (trt === "EXEMPT" || trt === "NIL_RATED") return "3.1(c)";
    return "3.1(a)";
  }

  if (rcm === "YES" || nos === "INWARD_RCM") return "3.1(d)";
  const revCode = String(itcReversalClassification || "").toUpperCase();
  if (revCode === "OTHER_REVERSAL") return "4(B)(2)";
  if (["RULE_38", "RULE_42", "RULE_43", "SECTION_17_5"].includes(revCode) || String(section175Applicable || "NO").toUpperCase() === "YES") {
    return "4(B)(1)";
  }
  const avail = ITC_AVAILABLE_CLASSIFICATIONS.find(x => x.code === String(itcAvailableClassification || "").toUpperCase() && x.code !== "NOT_APPLICABLE");
  if (avail && avail.gstr3b) return avail.gstr3b;
  const inMatch = INWARD_NATURE_OF_SUPPLY.find(x => x.code === nos);
  if (inMatch) return inMatch.gstr3b;
  return "4(A)(5)";
}

function gstinChecksumChar(first14) {
  let factor = 2;
  let sum = 0;
  for (let i = first14.length - 1; i >= 0; i--) {
    const codePoint = GSTIN_CHARS.indexOf(first14[i]);
    if (codePoint < 0) return "";
    let addend = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / 36) + (addend % 36);
    sum += addend;
  }
  const rem = sum % 36;
  const checkCodePoint = (36 - rem) % 36;
  return GSTIN_CHARS[checkCodePoint];
}

function validateGstin(rawGstin, options = {}) {
  const gstin = String(rawGstin || "").trim().toUpperCase();
  if (!gstin) {
    return {
      gstin: "",
      valid: false,
      status: "UNREGISTERED",
      stateCode: "",
      stateName: "",
      checksumMatched: false,
      reason: "Blank / unregistered party GSTIN."
    };
  }
  if (!GSTIN_REGEX.test(gstin)) {
    return {
      gstin,
      valid: false,
      status: "INVALID",
      stateCode: "",
      stateName: "",
      checksumMatched: false,
      reason: "GSTIN format must be 15 characters: 2-digit state + 10-char PAN + entity + Z + checksum."
    };
  }
  const stateCode = gstin.slice(0, 2);
  if (!INDIA_STATES[stateCode]) {
    return {
      gstin,
      valid: false,
      status: "INVALID",
      stateCode,
      stateName: "",
      checksumMatched: false,
      reason: `Unknown GST state code "${stateCode}".`
    };
  }
  const expected = gstinChecksumChar(gstin.slice(0, 14));
  const checkMatches = expected && gstin[14] === expected;
  if (options.strictChecksum && !checkMatches) {
    return {
      gstin,
      valid: false,
      status: "INVALID",
      stateCode,
      stateName: INDIA_STATES[stateCode],
      checksumMatched: false,
      reason: `GSTIN checksum digit mismatch (expected "${expected}").`
    };
  }
  return {
    gstin,
    valid: true,
    status: "VALID",
    stateCode,
    stateName: INDIA_STATES[stateCode],
    checksumMatched: Boolean(checkMatches),
    reason: checkMatches
      ? `Valid GSTIN (${stateCode} · ${INDIA_STATES[stateCode]}).`
      : `Format & state code valid (${stateCode} · ${INDIA_STATES[stateCode]}); verify checksum character "${expected}".`
  };
}

function resolveEffectiveRate(rates, transactionDate) {
  const txDate = toIsoDate(transactionDate);
  if (!txDate || !Array.isArray(rates) || !rates.length) return null;
  const active = rates.filter(r => {
    if (r.is_active === false) return false;
    const from = toIsoDate(r.effective_from);
    const to = toIsoDate(r.effective_to);
    if (!from) return false;
    if (from > txDate) return false;
    if (to && to < txDate) return false;
    return true;
  });
  if (!active.length) return null;
  active.sort((a, b) => {
    const fCmp = toIsoDate(b.effective_from).localeCompare(toIsoDate(a.effective_from));
    if (fCmp !== 0) return fCmp;
    return Number(b.id || 0) - Number(a.id || 0);
  });
  return active[0];
}

function determineSupplyScope({ supplierStateCode, placeOfSupplyStateCode, gstTreatment, exportSezClassification }) {
  const sup = String(supplierStateCode || "").trim();
  const pos = String(placeOfSupplyStateCode || "").trim();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  const exp = String(exportSezClassification || "NOT_APPLICABLE").toUpperCase();
  if (trt === "ZERO_RATED" || (exp && exp !== "NOT_APPLICABLE")) return "INTER_STATE";
  if (!sup || !pos) return "INTRA_STATE";
  return sup === pos ? "INTRA_STATE" : "INTER_STATE";
}

function evaluateItcEligibility({
  voucherType,
  gstTreatment,
  isNonGstSupply,
  eligibleItcApplicable,
  classificationItc,
  itcReversalClassification,
  ledgerItc,
  lineOverrideItc,
  section175Applicable,
  rcmStatus,
  supplierGstinStatus,
  requestedClaimPct,
  txReconFlag
}) {
  if (String(voucherType || "").toUpperCase() !== "PURCHASE") {
    return { eligibility: "NOT_APPLICABLE", claimPct: 0, reversalClass: "NONE", reason: "Output supply (Sales voucher) — ITC does not apply." };
  }
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (isNonGstSupply || trt === "EXEMPT" || trt === "NIL_RATED" || trt === "NON_GST") {
    return { eligibility: "INELIGIBLE", claimPct: 0, reversalClass: "NONE", reason: `Supply is ${isNonGstSupply ? "Non-GST" : trt} — no input GST credit applies.` };
  }
  if (String(txReconFlag || "").toUpperCase() === "INELIGIBLE_16_4_POS_4D2") {
    return { eligibility: "INELIGIBLE", claimPct: 0, reversalClass: "NONE", reason: "Transaction-level Table 4(D)(2): Ineligible ITC u/s 16(4) or restricted due to PoS rules." };
  }
  if (String(eligibleItcApplicable || "YES").toUpperCase() === "NO") {
    return { eligibility: "NOT_APPLICABLE", claimPct: 0, reversalClass: "NONE", reason: "Marked Eligible ITC = NO on GST-001 classification." };
  }

  const revCode = String(itcReversalClassification || "NONE").toUpperCase();
  const sec175 = String(section175Applicable || "NO").toUpperCase();
  if (sec175 === "YES" || revCode === "SECTION_17_5") {
    return { eligibility: "INELIGIBLE", claimPct: 0, reversalClass: "SECTION_17_5", reason: "Blocked credit / reversal under Section 17(5) (GSTR-3B Table 4(B)(1) — distinct from Rule 38/42/43)." };
  }

  const rawChoice = String(lineOverrideItc || classificationItc || ledgerItc || "ELIGIBLE").toUpperCase();
  const choice = ITC_OPTIONS.includes(rawChoice) ? rawChoice : "ELIGIBLE";
  if (choice === "INELIGIBLE") {
    return { eligibility: "INELIGIBLE", claimPct: 0, reversalClass: revCode, reason: "Marked ineligible at transaction / reconciliation level." };
  }

  const rcmOn = String(rcmStatus || "NO").toUpperCase() === "YES";
  if (!rcmOn && supplierGstinStatus !== "VALID") {
    return {
      eligibility: "RESTRICTED",
      claimPct: 0,
      reversalClass: revCode,
      reason: supplierGstinStatus === "INVALID"
        ? "Supplier GSTIN is invalid — hold for GSTR-2B / IMS reconciliation."
        : "Unregistered supplier (non-RCM) — hold for reconciliation."
    };
  }

  if (["RULE_38", "RULE_42", "RULE_43", "OTHER_REVERSAL"].includes(revCode)) {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 100;
    return {
      eligibility: pct < 100 ? "PARTIAL" : "ELIGIBLE",
      claimPct: Number.isFinite(pct) ? round2(pct) : 100,
      reversalClass: revCode,
      reason: `Eligible ITC subject to ${revCode.replace(/_/g, " ")} reversal (GSTR-3B Table 4(B)).`
    };
  }

  if (choice === "RESTRICTED") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 0;
    return { eligibility: "RESTRICTED", claimPct: Number.isFinite(pct) ? round2(pct) : 0, reversalClass: revCode, reason: "Restricted ITC at transaction level — confirm in reconciliation." };
  }
  if (choice === "PARTIAL") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 50;
    return { eligibility: "PARTIAL", claimPct: Number.isFinite(pct) ? round2(pct) : 50, reversalClass: revCode, reason: `Partial ITC — ${round2(pct)}% claimed, balance treated as cost.` };
  }

  return {
    eligibility: "ELIGIBLE",
    claimPct: 100,
    reversalClass: revCode,
    reason: rcmOn
      ? "Eligible ITC under Reverse Charge (GSTR-3B 3.1(d) & 4(A)(3))."
      : "Eligible ITC backed by valid supplier GSTIN (pending GSTR-2B / IMS reconciliation)."
  };
}

function calculateVoucherLine({
  voucherType,
  transactionDate,
  taxableValue,
  classification,
  rateRecord,
  supplierStateCode,
  placeOfSupplyStateCode,
  partyGstinInfo,
  ledgerDefaultItc,
  lineOverrideItc,
  lineOverrideRcm,
  requestedClaimPct,
  txReconFlag,
  valuationRuleOverride
}) {
  const base = round2(Math.max(0, Number(taxableValue) || 0));
  const isNonGst = classification?.is_non_gst_supply === true || String(classification?.gst_treatment || "").toUpperCase() === "NON_GST";
  const isSchIII = String(classification?.schedule_classification || "NONE").toUpperCase() === "SCHEDULE_III";
  const treatment = isNonGst || isSchIII
    ? "NON_GST"
    : String(classification?.gst_treatment || inferTreatmentFromNature(classification?.nature_of_supply, "TAXABLE", isNonGst)).toUpperCase();
  const scope = determineSupplyScope({
    supplierStateCode,
    placeOfSupplyStateCode,
    gstTreatment: treatment,
    exportSezClassification: classification?.export_sez_classification
  });

  const isZeroTaxTreatment = isNonGst || isSchIII || treatment === "EXEMPT" || treatment === "NIL_RATED" || treatment === "NON_GST";
  if (!isZeroTaxTreatment && !rateRecord) {
    throw Object.assign(
      new Error(`No effective GST rate found for "${classification?.classification_name || classification?.classification_code || "classification"}" on ${toIsoDate(transactionDate)}. Add an effective-dated rate record in GST-001 first.`),
      { statusCode: 400 }
    );
  }

  const gstRate = isZeroTaxTreatment ? 0 : round3(rateRecord.gst_rate);
  const cfgCgst = isZeroTaxTreatment ? 0 : round3(rateRecord.cgst_rate);
  const cfgSgst = isZeroTaxTreatment ? 0 : round3(rateRecord.sgst_rate);
  const cfgIgst = isZeroTaxTreatment ? 0 : round3(rateRecord.igst_rate);
  const cessRate = isZeroTaxTreatment ? 0 : round3(rateRecord.cess_rate);

  const cgstRate = scope === "INTRA_STATE" ? cfgCgst : 0;
  const sgstRate = scope === "INTRA_STATE" ? cfgSgst : 0;
  const igstRate = scope === "INTER_STATE" ? cfgIgst : 0;

  const cgstAmount = round2((base * cgstRate) / 100);
  const sgstAmount = round2((base * sgstRate) / 100);
  const igstAmount = round2((base * igstRate) / 100);
  const cessAmount = round2((base * cessRate) / 100);
  const totalTax = round2(cgstAmount + sgstAmount + igstAmount + cessAmount);

  const vType = String(voucherType || "").toUpperCase();
  const classRcm = vType === "PURCHASE" && !isZeroTaxTreatment ? String(classification?.rcm_applicable || "NO").toUpperCase() : "NO";
  let rcmStatus = "NO";
  if (vType === "PURCHASE" && !isZeroTaxTreatment) {
    if (classRcm === "CONDITIONAL") rcmStatus = String(lineOverrideRcm || "NO").toUpperCase() === "YES" ? "YES" : "NO";
    else if (classRcm === "YES") rcmStatus = "YES";
  }

  const computedTaxLiability = rcmStatus === "YES" ? "RECIPIENT" : "SUPPLIER";

  const itc = evaluateItcEligibility({
    voucherType: vType,
    gstTreatment: treatment,
    isNonGstSupply: isNonGst,
    eligibleItcApplicable: classification?.eligible_itc_applicable || "YES",
    classificationItc: classification?.itc_eligibility,
    itcReversalClassification: classification?.itc_reversal_classification,
    ledgerItc: ledgerDefaultItc,
    lineOverrideItc,
    section175Applicable: classification?.section_17_5_applicable,
    rcmStatus,
    supplierGstinStatus: partyGstinInfo?.status || "UNREGISTERED",
    requestedClaimPct,
    txReconFlag
  });

  const claimRatio = itc.claimPct / 100;
  const itcClaimCgst = round2(cgstAmount * claimRatio);
  const itcClaimSgst = round2(sgstAmount * claimRatio);
  const itcClaimIgst = round2(igstAmount * claimRatio);
  const itcClaimCess = round2(cessAmount * claimRatio);
  const itcClaimedAmount = round2(itcClaimCgst + itcClaimSgst + itcClaimIgst + itcClaimCess);
  const ineligibleTaxAmount = round2(totalTax - itcClaimedAmount);

  const partyReceivableOrPayable = rcmStatus === "YES" ? base : round2(base + totalTax);
  const gstr3bCategory = resolveGstr3bCategory({
    transactionNature: vType === "PURCHASE" ? "INWARD" : "OUTWARD",
    natureOfSupply: classification?.nature_of_supply,
    gstTreatment: treatment,
    rcmApplicable: rcmStatus,
    itcAvailableClassification: classification?.itc_available_classification,
    itcReversalClassification: itc.reversalClass,
    section175Applicable: classification?.section_17_5_applicable,
    isNonGstSupply: isNonGst
  });

  const valRule = String(valuationRuleOverride || classification?.valuation_rule_code || "SEC_15_1_TX_VALUE").toUpperCase();
  const txFlag = String(txReconFlag || "").toUpperCase();

  return {
    taxable_value: base,
    supply_scope: scope,
    gst_treatment: treatment,
    is_non_gst_supply: isNonGst,
    schedule_classification: String(classification?.schedule_classification || "NONE").toUpperCase(),
    valuation_rule_code: valRule,
    nature_of_supply: classification?.nature_of_supply || inferNatureOfSupply(vType === "PURCHASE" ? "INWARD" : "OUTWARD", treatment, rcmStatus, isNonGst),
    gstr3b_category: gstr3bCategory,
    hsn_sac_code: classification?.supply_nature === "SERVICES" ? (classification?.sac_code || "") : (classification?.hsn_code || ""),
    supply_nature: classification?.supply_nature || "SERVICES",
    gst_rate_id: rateRecord ? rateRecord.id : null,
    gst_rate: gstRate,
    cgst_rate: cgstRate,
    sgst_rate: sgstRate,
    igst_rate: igstRate,
    cess_rate: cessRate,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    cess_amount: cessAmount,
    total_tax: totalTax,
    rcm_status: rcmStatus,
    tax_liability: computedTaxLiability,
    itc_available_classification: vType === "PURCHASE" ? (classification?.itc_available_classification || (rcmStatus === "YES" ? "INWARD_RCM" : "ALL_OTHER_ITC")) : "NOT_APPLICABLE",
    itc_reversal_classification: vType === "PURCHASE" ? itc.reversalClass : "NONE",
    itc_reclaimed_4d1: vType === "PURCHASE" && txFlag === "RECLAIMED_4D1" ? itcClaimedAmount : 0,
    itc_ineligible_16_4_pos_4d2: vType === "PURCHASE" && txFlag === "INELIGIBLE_16_4_POS_4D2" ? totalTax : 0,
    itc_eligibility: itc.eligibility,
    itc_claim_pct: itc.claimPct,
    itc_decision_reason: itc.reason,
    itc_claimed_cgst: itcClaimCgst,
    itc_claimed_sgst: itcClaimSgst,
    itc_claimed_igst: itcClaimIgst,
    itc_claimed_cess: itcClaimCess,
    itc_claimed_amount: itcClaimedAmount,
    ineligible_tax_amount: ineligibleTaxAmount,
    section_17_5_flag: String(classification?.section_17_5_applicable || "NO").toUpperCase(),
    party_line_amount: partyReceivableOrPayable
  };
}

function buildVoucherPostings({ voucherType, partyLedger, lineCalculations, taxLedgers }) {
  const postings = [];
  const push = (ledgerId, debit, credit, postingType, narration) => {
    const dr = round2(debit);
    const cr = round2(credit);
    if (dr <= 0 && cr <= 0) return;
    if (!ledgerId) {
      throw Object.assign(new Error(`Missing GL ledger mapping for posting type "${postingType}". Configure the required ledger in Chart of Accounts (GL-01).`), { statusCode: 400 });
    }
    postings.push({
      line_no: postings.length + 1,
      ledger_id: ledgerId,
      debit_amount: dr,
      credit_amount: cr,
      posting_type: postingType,
      narration: String(narration || "").slice(0, 240)
    });
  };

  let totalParty = 0;
  const vType = String(voucherType || "").toUpperCase();

  if (vType === "PURCHASE") {
    let inCgst = 0, inSgst = 0, inIgst = 0, inCess = 0;
    let rcmCgst = 0, rcmSgst = 0, rcmIgst = 0, rcmCess = 0;
    for (const calc of lineCalculations) {
      const baseAndBlocked = round2(calc.taxable_value + calc.ineligible_tax_amount);
      push(calc.ledger_id, baseAndBlocked, 0, "TAXABLE_BASE", calc.ineligible_tax_amount > 0 ? `Taxable value + non-creditable GST (${calc.itc_eligibility})` : "Purchase taxable value");
      inCgst = round2(inCgst + calc.itc_claimed_cgst);
      inSgst = round2(inSgst + calc.itc_claimed_sgst);
      inIgst = round2(inIgst + calc.itc_claimed_igst);
      inCess = round2(inCess + calc.itc_claimed_cess);
      if (calc.rcm_status === "YES") {
        rcmCgst = round2(rcmCgst + calc.cgst_amount);
        rcmSgst = round2(rcmSgst + calc.sgst_amount);
        rcmIgst = round2(rcmIgst + calc.igst_amount);
        rcmCess = round2(rcmCess + calc.cess_amount);
      }
      totalParty = round2(totalParty + calc.party_line_amount);
    }
    if (inCgst > 0) push(taxLedgers.inputCgst?.id, inCgst, 0, "INPUT_CGST", "Eligible Input CGST credit");
    if (inSgst > 0) push(taxLedgers.inputSgst?.id, inSgst, 0, "INPUT_SGST", "Eligible Input SGST credit");
    if (inIgst > 0) push(taxLedgers.inputIgst?.id, inIgst, 0, "INPUT_IGST", "Eligible Input IGST credit");
    if (inCess > 0) push((taxLedgers.inputCess || taxLedgers.inputIgst)?.id, inCess, 0, "INPUT_CESS", "Eligible Input Cess credit");
    if (rcmCgst > 0) push(taxLedgers.outputCgst?.id, 0, rcmCgst, "RCM_LIABILITY_CGST", "RCM CGST liability payable by recipient");
    if (rcmSgst > 0) push(taxLedgers.outputSgst?.id, 0, rcmSgst, "RCM_LIABILITY_SGST", "RCM SGST liability payable by recipient");
    if (rcmIgst > 0) push(taxLedgers.outputIgst?.id, 0, rcmIgst, "RCM_LIABILITY_IGST", "RCM IGST liability payable by recipient");
    if (rcmCess > 0) push((taxLedgers.outputCess || taxLedgers.outputIgst)?.id, 0, rcmCess, "RCM_LIABILITY_CESS", "RCM Cess liability payable by recipient");
    if (totalParty > 0) push(partyLedger?.id, 0, totalParty, "PARTY", "Supplier payable");
  } else {
    let outCgst = 0, outSgst = 0, outIgst = 0, outCess = 0;
    for (const calc of lineCalculations) {
      push(calc.ledger_id, 0, calc.taxable_value, "TAXABLE_BASE", "Sales taxable value");
      if (calc.rcm_status !== "YES") {
        outCgst = round2(outCgst + calc.cgst_amount);
        outSgst = round2(outSgst + calc.sgst_amount);
        outIgst = round2(outIgst + calc.igst_amount);
        outCess = round2(outCess + calc.cess_amount);
      }
      totalParty = round2(totalParty + calc.party_line_amount);
    }
    if (totalParty > 0) push(partyLedger?.id, totalParty, 0, "PARTY", "Customer receivable");
    if (outCgst > 0) push(taxLedgers.outputCgst?.id, 0, outCgst, "OUTPUT_CGST", "Output CGST liability");
    if (outSgst > 0) push(taxLedgers.outputSgst?.id, 0, outSgst, "OUTPUT_SGST", "Output SGST liability");
    if (outIgst > 0) push(taxLedgers.outputIgst?.id, 0, outIgst, "OUTPUT_IGST", "Output IGST liability");
    if (outCess > 0) push((taxLedgers.outputCess || taxLedgers.outputIgst)?.id, 0, outCess, "OUTPUT_CESS", "Output Cess liability");
  }

  const totalDr = round2(postings.reduce((s, p) => s + p.debit_amount, 0));
  const totalCr = round2(postings.reduce((s, p) => s + p.credit_amount, 0));
  if (Math.abs(totalDr - totalCr) > 0.01) {
    throw Object.assign(new Error(`Double-entry imbalance detected (Debit ${totalDr.toFixed(2)} vs Credit ${totalCr.toFixed(2)}).`), { statusCode: 500 });
  }
  return { postings, totalDr, totalCr };
}

module.exports = {
  INDIA_STATES,
  SUPPLY_NATURES,
  TRANSACTION_NATURES,
  GST_TREATMENTS,
  RCM_OPTIONS,
  ITC_OPTIONS,
  ITC_TX_OPTIONS,
  SEC175_OPTIONS,
  YES_NO,
  OUTWARD_NATURE_OF_SUPPLY,
  INWARD_NATURE_OF_SUPPLY,
  OUTWARD_NATURE_CODES,
  INWARD_NATURE_CODES,
  ALL_NATURE_OF_SUPPLY_CODES,
  ZERO_RATED_CLASSIFICATIONS,
  ZERO_RATED_CODES,
  EXPORT_SEZ_CLASSIFICATIONS,
  EXPORT_SEZ_CODES,
  ITC_AVAILABLE_CLASSIFICATIONS,
  ITC_AVAILABLE_CODES,
  ITC_REVERSAL_CLASSIFICATIONS,
  ITC_REVERSAL_CODES,
  ITC_TX_RECON_CLASSIFICATIONS,
  SCHEDULE_CLASSIFICATIONS,
  SCHEDULE_CODES,
  SCHEDULE_CLAUSES,
  SCHEDULE_CLAUSE_CODES,
  DEFAULT_VALUATION_RULES,
  VALUATION_RULE_CODES,
  EINVOICE_EWAY_CATEGORIES,
  EINVOICE_SUPPLY_TYPES,
  EINVOICE_DOC_TYPES,
  EWAY_SUPPLY_TYPES,
  EWAY_SUB_SUPPLY_TYPES,
  EWAY_DOC_TYPES,
  POS_TREATMENTS,
  round2,
  round3,
  isIsoDate,
  toIsoDate,
  inferNatureOfSupply,
  inferTreatmentFromNature,
  getOutwardNatureMeta,
  normalizeGst001Rules,
  resolveGstr3bCategory,
  validateGstin,
  resolveEffectiveRate,
  determineSupplyScope,
  evaluateItcEligibility,
  calculateVoucherLine,
  buildVoucherPostings
};
