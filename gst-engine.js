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

// GSTR-3B Outward Supply Categories
const OUTWARD_NATURE_OF_SUPPLY = [
  { code: "OUTWARD_TAXABLE", gstr3b: "3.1(a)", treatment: "TAXABLE", label: "(a) Outward Taxable Supplies (other than zero rated, nil rated and exempted)" },
  { code: "OUTWARD_ZERO_RATED", gstr3b: "3.1(b)", treatment: "ZERO_RATED", label: "(b) Outward Taxable Supplies (zero rated)" },
  { code: "OUTWARD_NIL_EXEMPT", gstr3b: "3.1(c)", treatment: "EXEMPT", label: "(c) Other Outward Supplies (Nil rated, exempted)" },
  { code: "OUTWARD_NON_GST", gstr3b: "3.1(e)", treatment: "NON_GST", label: "(e) Non-GST Outward Supplies" }
];

// GSTR-3B Inward Supply Categories
const INWARD_NATURE_OF_SUPPLY = [
  { code: "INWARD_TAXABLE", gstr3b: "4(A)(5)", treatment: "TAXABLE", label: "Inward Taxable Supplies (Regular)" },
  { code: "INWARD_RCM", gstr3b: "3.1(d)", treatment: "TAXABLE", label: "(d) Inward Supplies liable to Reverse Charge" },
  { code: "INWARD_IMPORT_GOODS", gstr3b: "4(A)(1)", treatment: "TAXABLE", label: "Import of Goods" },
  { code: "INWARD_IMPORT_SERVICES", gstr3b: "4(A)(2)", treatment: "TAXABLE", label: "Import of Services" },
  { code: "INWARD_ISD", gstr3b: "4(A)(4)", treatment: "TAXABLE", label: "Inward Supplies from ISD" },
  { code: "INWARD_EXEMPT_NIL", gstr3b: "5", treatment: "EXEMPT", label: "Exempt / Nil Rated Inward Supplies" },
  { code: "INWARD_NON_GST", gstr3b: "5", treatment: "NON_GST", label: "Non-GST Inward Supplies" }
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

// GSTR-3B Table 4(A) — ITC Available Classification
const ITC_AVAILABLE_CLASSIFICATIONS = [
  { code: "NOT_APPLICABLE", gstr3b: "", label: "Not Applicable" },
  { code: "IMPORT_OF_GOODS", gstr3b: "4(A)(1)", label: "1. Import of Goods" },
  { code: "IMPORT_OF_SERVICES", gstr3b: "4(A)(2)", label: "2. Import of Services" },
  { code: "INWARD_RCM", gstr3b: "4(A)(3)", label: "3. Inward Supplies liable to Reverse Charge (other than above)" },
  { code: "INWARD_ISD", gstr3b: "4(A)(4)", label: "4. Inward Supplies from ISD" },
  { code: "ALL_OTHER_ITC", gstr3b: "4(A)(5)", label: "5. All Other ITC" }
];
const ITC_AVAILABLE_CODES = ITC_AVAILABLE_CLASSIFICATIONS.map(x => x.code);

// GSTR-3B Table 4(B) — ITC Reversal Classification (distinct from Section 17(5) blocked credit)
const ITC_REVERSAL_CLASSIFICATIONS = [
  { code: "NONE", gstr3b: "", label: "None" },
  { code: "RULE_38", gstr3b: "4(B)(1)", label: "1. Rule 38 of CGST Rules" },
  { code: "RULE_42", gstr3b: "4(B)(1)", label: "2. Rule 42 of CGST Rules" },
  { code: "RULE_43", gstr3b: "4(B)(1)", label: "3. Rule 43 of CGST Rules" },
  { code: "SECTION_17_5", gstr3b: "4(D)(1)", label: "4. Section 17(5) Blocked Credit" },
  { code: "OTHER_REVERSAL", gstr3b: "4(B)(2)", label: "5. Other ITC Reversal" }
];
const ITC_REVERSAL_CODES = ITC_REVERSAL_CLASSIFICATIONS.map(x => x.code);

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

function inferNatureOfSupply(transactionNature, gstTreatment, rcmApplicable) {
  const tn = String(transactionNature || "OUTWARD").toUpperCase();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (tn === "OUTWARD") {
    if (trt === "ZERO_RATED") return "OUTWARD_ZERO_RATED";
    if (trt === "EXEMPT" || trt === "NIL_RATED") return "OUTWARD_NIL_EXEMPT";
    if (trt === "NON_GST") return "OUTWARD_NON_GST";
    return "OUTWARD_TAXABLE";
  }
  if (String(rcmApplicable || "NO").toUpperCase() === "YES") return "INWARD_RCM";
  if (trt === "EXEMPT" || trt === "NIL_RATED") return "INWARD_EXEMPT_NIL";
  if (trt === "NON_GST") return "INWARD_NON_GST";
  return "INWARD_TAXABLE";
}

function inferTreatmentFromNature(natureOfSupply, fallback = "TAXABLE") {
  const found = [...OUTWARD_NATURE_OF_SUPPLY, ...INWARD_NATURE_OF_SUPPLY].find(x => x.code === String(natureOfSupply || "").toUpperCase());
  return found ? found.treatment : fallback;
}

function resolveGstr3bCategory({ transactionNature, natureOfSupply, gstTreatment, rcmApplicable, itcAvailableClassification, itcReversalClassification, section175Applicable }) {
  const tn = String(transactionNature || "").toUpperCase();
  const nos = String(natureOfSupply || "").toUpperCase();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  const rcm = String(rcmApplicable || "NO").toUpperCase();

  if (tn === "OUTWARD") {
    const outMatch = OUTWARD_NATURE_OF_SUPPLY.find(x => x.code === nos);
    if (outMatch) return outMatch.gstr3b;
    if (trt === "ZERO_RATED") return "3.1(b)";
    if (trt === "EXEMPT" || trt === "NIL_RATED") return "3.1(c)";
    if (trt === "NON_GST") return "3.1(e)";
    return "3.1(a)";
  }

  // Inward supplies — RCM strictly maps to 3.1(d) (and Table 4(A)(3) for ITC if eligible)
  if (rcm === "YES" || nos === "INWARD_RCM") return "3.1(d)";
  if (String(section175Applicable || "NO").toUpperCase() === "YES" || String(itcReversalClassification || "").toUpperCase() === "SECTION_17_5") {
    return "4(D)(1)";
  }
  const rev = ITC_REVERSAL_CLASSIFICATIONS.find(x => x.code === String(itcReversalClassification || "").toUpperCase() && x.code !== "NONE");
  if (rev && rev.gstr3b) return rev.gstr3b;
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
  classificationItc,
  itcReversalClassification,
  ledgerItc,
  lineOverrideItc,
  section175Applicable,
  rcmStatus,
  supplierGstinStatus,
  requestedClaimPct
}) {
  if (String(voucherType || "").toUpperCase() !== "PURCHASE") {
    return {
      eligibility: "NOT_APPLICABLE",
      claimPct: 0,
      reversalClass: "NONE",
      reason: "Output supply (Sales voucher) — ITC does not apply."
    };
  }
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (trt === "EXEMPT" || trt === "NIL_RATED" || trt === "NON_GST") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reversalClass: "NONE",
      reason: `Supply treatment is ${trt} — no input GST credit available.`
    };
  }
  const revCode = String(itcReversalClassification || "NONE").toUpperCase();
  const sec175 = String(section175Applicable || "NO").toUpperCase();

  // Keep Section 17(5) blocked credit strictly distinguishable from Rule 38/42/43 reversals
  if (sec175 === "YES" || revCode === "SECTION_17_5") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reversalClass: "SECTION_17_5",
      reason: "Blocked credit under Section 17(5) of CGST Act (GSTR-3B Table 4(D)(1) — distinct from Rule 38/42/43 reversals)."
    };
  }

  const rawChoice = String(lineOverrideItc || classificationItc || ledgerItc || "RESTRICTED").toUpperCase();
  const choice = ITC_OPTIONS.includes(rawChoice) ? rawChoice : "RESTRICTED";

  if (choice === "INELIGIBLE") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reversalClass: revCode,
      reason: revCode && revCode !== "NONE"
        ? `Marked ineligible — ITC reversal category ${revCode.replace(/_/g, " ")}.`
        : "Marked ineligible under GST classification / transaction evaluation."
    };
  }

  const rcmOn = String(rcmStatus || "NO").toUpperCase() === "YES";
  if (!rcmOn && supplierGstinStatus !== "VALID") {
    return {
      eligibility: "RESTRICTED",
      claimPct: 0,
      reversalClass: revCode,
      reason: supplierGstinStatus === "INVALID"
        ? "Supplier GSTIN is invalid — ITC cannot be auto-claimed."
        : "Unregistered supplier (non-RCM) — ITC cannot be auto-claimed."
    };
  }

  // Reversals under Rule 38, 42, 43 remain distinguishable and default to partial/restricted review
  if (["RULE_38", "RULE_42", "RULE_43", "OTHER_REVERSAL"].includes(revCode) && choice === "ELIGIBLE") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 100;
    return {
      eligibility: pct < 100 ? "PARTIAL" : "ELIGIBLE",
      claimPct: Number.isFinite(pct) ? round2(pct) : 100,
      reversalClass: revCode,
      reason: `Subject to ${revCode.replace(/_/g, " ")} reversal computation (GSTR-3B Table 4(B)).`
    };
  }

  if (choice === "RESTRICTED") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 0;
    return {
      eligibility: "RESTRICTED",
      claimPct: Number.isFinite(pct) ? round2(pct) : 0,
      reversalClass: revCode,
      reason: pct > 0
        ? `Restricted ITC — explicitly permitted at ${round2(pct)}%.`
        : "Restricted ITC — manual eligibility confirmation required before claiming."
    };
  }

  if (choice === "PARTIAL") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 50;
    return {
      eligibility: "PARTIAL",
      claimPct: Number.isFinite(pct) ? round2(pct) : 50,
      reversalClass: revCode,
      reason: `Partial ITC — ${round2(pct)}% eligible, balance treated as cost.`
    };
  }

  return {
    eligibility: "ELIGIBLE",
    claimPct: 100,
    reversalClass: revCode,
    reason: rcmOn
      ? "Eligible ITC under Reverse Charge (self-invoice tax paid by recipient, GSTR-3B 3.1(d) & 4(A)(3))."
      : "Eligible ITC backed by valid supplier GSTIN & non-blocked classification."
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
  requestedClaimPct
}) {
  const base = round2(Math.max(0, Number(taxableValue) || 0));
  const treatment = String(classification?.gst_treatment || inferTreatmentFromNature(classification?.nature_of_supply, "TAXABLE")).toUpperCase();
  const scope = determineSupplyScope({
    supplierStateCode,
    placeOfSupplyStateCode,
    gstTreatment: treatment,
    exportSezClassification: classification?.export_sez_classification
  });

  // Zero hardcoded GST rates — TAXABLE / ZERO_RATED MUST resolve from effective-dated rateRecord
  const isZeroTaxTreatment = treatment === "EXEMPT" || treatment === "NIL_RATED" || treatment === "NON_GST";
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

  // RCM applies only on inward supplies (never on outward supply classification)
  const vType = String(voucherType || "").toUpperCase();
  const classRcm = vType === "PURCHASE" ? String(classification?.rcm_applicable || "NO").toUpperCase() : "NO";
  let rcmStatus = "NO";
  if (vType === "PURCHASE") {
    if (classRcm === "CONDITIONAL") rcmStatus = String(lineOverrideRcm || "NO").toUpperCase() === "YES" ? "YES" : "NO";
    else if (classRcm === "YES") rcmStatus = "YES";
  }

  // Transaction-level liability derived dynamically from RCM status
  const computedTaxLiability = rcmStatus === "YES" ? "RECIPIENT" : "SUPPLIER";

  const itc = evaluateItcEligibility({
    voucherType: vType,
    gstTreatment: treatment,
    classificationItc: classification?.itc_eligibility,
    itcReversalClassification: classification?.itc_reversal_classification,
    ledgerItc: ledgerDefaultItc,
    lineOverrideItc,
    section175Applicable: classification?.section_17_5_applicable,
    rcmStatus,
    supplierGstinStatus: partyGstinInfo?.status || "UNREGISTERED",
    requestedClaimPct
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
    section175Applicable: classification?.section_17_5_applicable
  });

  return {
    taxable_value: base,
    supply_scope: scope,
    gst_treatment: treatment,
    nature_of_supply: classification?.nature_of_supply || inferNatureOfSupply(vType === "PURCHASE" ? "INWARD" : "OUTWARD", treatment, rcmStatus),
    gstr3b_category: gstr3bCategory,
    hsn_sac_code: (classification?.supply_nature === "SERVICES" ? classification?.sac_code : classification?.hsn_code) || classification?.hsn_code || classification?.sac_code || "",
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
    tax_liability: computedTaxLiability, // Derived at transaction level only
    itc_available_classification: vType === "PURCHASE" ? (classification?.itc_available_classification || (rcmStatus === "YES" ? "INWARD_RCM" : "ALL_OTHER_ITC")) : "NOT_APPLICABLE",
    itc_reversal_classification: vType === "PURCHASE" ? itc.reversalClass : "NONE",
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
  POS_TREATMENTS,
  round2,
  round3,
  isIsoDate,
  toIsoDate,
  inferNatureOfSupply,
  inferTreatmentFromNature,
  resolveGstr3bCategory,
  validateGstin,
  resolveEffectiveRate,
  determineSupplyScope,
  evaluateItcEligibility,
  calculateVoucherLine,
  buildVoucherPostings
};
