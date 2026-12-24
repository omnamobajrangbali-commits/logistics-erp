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
const TRANSACTION_NATURES = ["INWARD", "OUTWARD", "BOTH"];
const GST_TREATMENTS = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST", "ZERO_RATED"];
const RCM_OPTIONS = ["YES", "NO", "CONDITIONAL"];
const ITC_OPTIONS = ["ELIGIBLE", "INELIGIBLE", "RESTRICTED", "PARTIAL"];
const SEC175_OPTIONS = ["YES", "NO", "CONDITIONAL"];
const TAX_LIABILITIES = ["SUPPLIER", "RECIPIENT"];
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
const INVOICE_TYPES = [
  "TAX_INVOICE",
  "BILL_OF_SUPPLY",
  "SELF_INVOICE_RCM",
  "EXPORT_INVOICE",
  "DEBIT_NOTE",
  "CREDIT_NOTE",
  "RECEIPT_VOUCHER",
  "PAYMENT_VOUCHER"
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

function isIsoDate(v) {
  if (!v) return false;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toIsoDate(v) {
  if (!v) return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).slice(0, 10);
  return isIsoDate(s) ? s : "";
}

function computeGstinChecksum(first14) {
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
  const remainder = sum % 36;
  const checkCodePoint = (36 - remainder) % 36;
  return GSTIN_CHARS[checkCodePoint];
}

function validateGstin(raw, options = {}) {
  const gstin = String(raw || "").trim().toUpperCase();
  if (!gstin) {
    return {
      gstin: "",
      valid: true,
      status: "UNREGISTERED",
      stateCode: "",
      stateName: "",
      reason: "No GSTIN provided (unregistered party)."
    };
  }
  if (!GSTIN_REGEX.test(gstin)) {
    return {
      gstin,
      valid: false,
      status: "INVALID",
      stateCode: gstin.slice(0, 2),
      stateName: INDIA_STATES[gstin.slice(0, 2)] || "",
      reason: "GSTIN format must be 15 characters (e.g. 27AAHCR1234F1Z5)."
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
      reason: `Unknown GST state code "${stateCode}".`
    };
  }
  const expected = computeGstinChecksum(gstin.slice(0, 14));
  const checkMatches = expected && gstin[14] === expected;
  if (!checkMatches && options.strictChecksum === true) {
    return {
      gstin,
      valid: false,
      status: "INVALID",
      stateCode,
      stateName: INDIA_STATES[stateCode],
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

function determineSupplyScope({ supplierStateCode, placeOfSupplyStateCode, gstTreatment }) {
  const sup = String(supplierStateCode || "").trim();
  const pos = String(placeOfSupplyStateCode || "").trim();
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (trt === "ZERO_RATED") return "INTER_STATE";
  if (!sup || !pos) return "INTRA_STATE";
  return sup === pos ? "INTRA_STATE" : "INTER_STATE";
}

function evaluateItcEligibility({
  voucherType,
  gstTreatment,
  classificationItc,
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
      reason: "Output supply (Sales voucher) — ITC does not apply."
    };
  }
  const trt = String(gstTreatment || "TAXABLE").toUpperCase();
  if (trt === "EXEMPT" || trt === "NIL_RATED" || trt === "NON_GST") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reason: `Supply treatment is ${trt} — no input GST credit available.`
    };
  }
  if (String(section175Applicable || "NO").toUpperCase() === "YES") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reason: "Blocked credit under Section 17(5) of CGST Act."
    };
  }

  // Pick the most explicit non-empty ITC rule (line override > classification > ledger default)
  const rawChoice = String(lineOverrideItc || classificationItc || ledgerItc || "RESTRICTED").toUpperCase();
  const choice = ITC_OPTIONS.includes(rawChoice) ? rawChoice : "RESTRICTED";

  if (choice === "INELIGIBLE") {
    return {
      eligibility: "INELIGIBLE",
      claimPct: 0,
      reason: "Marked ineligible under GST classification / transaction evaluation."
    };
  }

  // Never auto-allow ITC without valid supplier GSTIN unless self-invoiced under RCM
  const rcmOn = String(rcmStatus || "NO").toUpperCase() === "YES";
  if (!rcmOn && supplierGstinStatus !== "VALID") {
    return {
      eligibility: "RESTRICTED",
      claimPct: 0,
      reason: supplierGstinStatus === "INVALID"
        ? "Supplier GSTIN is invalid — ITC cannot be auto-claimed."
        : "Unregistered supplier (non-RCM) — ITC cannot be auto-claimed."
    };
  }

  if (choice === "RESTRICTED") {
    const pct = requestedClaimPct !== undefined && requestedClaimPct !== null && requestedClaimPct !== ""
      ? Math.max(0, Math.min(100, Number(requestedClaimPct)))
      : 0;
    return {
      eligibility: "RESTRICTED",
      claimPct: Number.isFinite(pct) ? round2(pct) : 0,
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
      reason: `Partial ITC — ${round2(pct)}% eligible, balance treated as cost.`
    };
  }

  return {
    eligibility: "ELIGIBLE",
    claimPct: 100,
    reason: rcmOn
      ? "Eligible ITC under Reverse Charge (self-invoice tax paid by recipient)."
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
  const treatment = String(classification?.gst_treatment || "TAXABLE").toUpperCase();
  const scope = determineSupplyScope({
    supplierStateCode,
    placeOfSupplyStateCode,
    gstTreatment: treatment
  });

  // Never hardcode GST rates — if treatment is TAXABLE/ZERO_RATED, rate MUST come from effective-dated rateRecord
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

  // RCM resolution
  const classRcm = String(classification?.rcm_applicable || "NO").toUpperCase();
  let rcmStatus = classRcm;
  if (classRcm === "CONDITIONAL") {
    const ov = String(lineOverrideRcm || "NO").toUpperCase();
    rcmStatus = ov === "YES" ? "YES" : "NO";
  } else if (classRcm === "YES") {
    rcmStatus = "YES";
  } else {
    rcmStatus = "NO";
  }

  const itc = evaluateItcEligibility({
    voucherType,
    gstTreatment: treatment,
    classificationItc: classification?.itc_eligibility,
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

  return {
    taxable_value: base,
    supply_scope: scope,
    gst_treatment: treatment,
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
    tax_liability: rcmStatus === "YES" ? "RECIPIENT" : String(classification?.tax_liability || "SUPPLIER").toUpperCase(),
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
  SEC175_OPTIONS,
  TAX_LIABILITIES,
  POS_TREATMENTS,
  INVOICE_TYPES,
  round2,
  round3,
  isIsoDate,
  toIsoDate,
  validateGstin,
  resolveEffectiveRate,
  determineSupplyScope,
  evaluateItcEligibility,
  calculateVoucherLine,
  buildVoucherPostings
};
