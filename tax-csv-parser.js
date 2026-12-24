"use strict";

function parseCsvRows(text) {
  const input = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some(cell => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some(cell => cell !== "")) rows.push(row);
  return rows;
}

function normKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function pickField(obj, patterns) {
  for (const [k, v] of Object.entries(obj)) {
    if (patterns.some(p => p.test(k)) && v !== undefined && v !== "") return String(v).trim();
  }
  return "";
}

function normalizeCategory(raw, fallback = "Domestic TDS") {
  const s = String(raw || "").trim().toLowerCase();
  if (/^tcs\b|tax\s*collect/i.test(s)) return "TCS";
  if (/foreign|non[\s-]*resident|\bnri\b|\b195\b/i.test(s)) return "Foreign TDS";
  if (/domestic|resident|\btds\b/i.test(s)) return "Domestic TDS";
  return fallback;
}

function parseTrigger(raw) {
  const s = String(raw || "").toLowerCase();
  const hasCredit = /credit|accru|book|earlier/i.test(s);
  const hasPay = /pay|receipt|debit|remit|collect/i.test(s);
  if (hasCredit && hasPay) return "BOTH";
  if (/earlier/i.test(s)) return "BOTH";
  if (hasCredit && !hasPay) return "CREDIT";
  if (hasPay && !hasCredit) return "PAYMENT";
  return "BOTH";
}

function parseNumber(raw) {
  const clean = String(raw || "").replace(/[,\s]/g, "").replace(/rs\.?|inr|₹/gi, "");
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function parseRateText(raw) {
  const txt = String(raw || "").trim();
  if (!txt || /^(-|n\/?a|nil|none)$/i.test(txt)) {
    return { rate_individual_huf: null, rate_others: null, flagged: false, note: "" };
  }
  const lower = txt.toLowerCase();
  const indMatch = txt.match(/(\d+(?:\.\d+)?)\s*%[^0-9]{0,35}?(?:individual|huf|ind\b)/i)
    || txt.match(/(?:individual|huf|ind\b)[^0-9]{0,35}?(\d+(?:\.\d+)?)\s*%/i);
  const othMatch = txt.match(/(\d+(?:\.\d+)?)\s*%[^0-9]{0,35}?(?:others?|compan|firm|non-ind)/i)
    || txt.match(/(?:others?|compan|firm|non-ind)[^0-9]{0,35}?(\d+(?:\.\d+)?)\s*%/i);

  if (indMatch || othMatch) {
    const ind = indMatch ? Number(indMatch[1]) : null;
    const oth = othMatch ? Number(othMatch[1]) : ind;
    const complex = /slab|dtaa|treaty|surcharge|cess|force|depending|higher|lower|\bor\b/i.test(lower);
    return {
      rate_individual_huf: ind,
      rate_others: oth,
      flagged: complex || ind === null || oth === null,
      note: complex ? "Complex/conditional rate text retained in rate_raw for review." : ""
    };
  }

  const allPcts = [...txt.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map(m => Number(m[1]));
  if (allPcts.length === 1 && !/slab|dtaa|treaty|depending|varies|plus|up\s*to|exceed|\bif\b|\bor\b/i.test(lower)) {
    return { rate_individual_huf: allPcts[0], rate_others: allPcts[0], flagged: false, note: "" };
  }
  if (allPcts.length === 1) {
    return {
      rate_individual_huf: allPcts[0],
      rate_others: allPcts[0],
      flagged: true,
      note: "Conditional rate detected; verify rate_raw manually."
    };
  }
  return {
    rate_individual_huf: null,
    rate_others: null,
    flagged: true,
    note: allPcts.length > 1
      ? "Multiple rate percentages found in rate_raw; manual review required."
      : "No numeric percentage parsed from rate_raw; manual review required."
  };
}

function parseThresholdText(raw) {
  const txt = String(raw || "").trim();
  if (!txt || /^(-|n\/?a|nil|none|no\s*threshold|no\s*limit)$/i.test(txt)) {
    return { threshold_single: null, threshold_annual: null, threshold_period: "NONE", flagged: false, note: "" };
  }
  const lower = txt.toLowerCase();
  const amounts = [];
  for (const m of txt.matchAll(/(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(lakh|lac|lakhs|lacs|crore|cr|crores)?/gi)) {
    const rawNum = m[1].replace(/,/g, "");
    if (!rawNum || !/^\d/.test(rawNum)) continue;
    let val = Number(rawNum);
    if (!Number.isFinite(val)) continue;
    const unit = (m[2] || "").toLowerCase();
    if (/^lakh|^lac/.test(unit)) val *= 100000;
    else if (/^crore|^cr/.test(unit)) val *= 10000000;
    if (val >= 100) amounts.push({ val, idx: m.index || 0 });
  }

  let period = "ANNUAL";
  if (/excess\s*over|exceeding|above/i.test(lower)) period = "EXCESS_OVER";
  else if (/per\s*month|monthly|\/\s*month|p\.?m\.?\b/i.test(lower)) period = "PER_MONTH";
  else if (/single|per\s*tx|per\s*transaction|per\s*contract|per\s*payment|per\s*bill|each/i.test(lower) && !/aggregate|annual|per\s*annum|financial\s*year|fy/i.test(lower)) {
    period = "PER_TX";
  } else if (!/aggregate|annual|year|per\s*annum|fy|p\.?a\.?\b/i.test(lower) && amounts.length === 1) {
    period = "ANNUAL";
  }

  const singleMatch = txt.match(/single[^0-9\/;]{0,20}(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)/i)
    || txt.match(/(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(?:for\s*)?(?:a\s*)?(?:single|per\s*tx|per\s*transaction|per\s*contract|per\s*bill)/i);
  const annualMatch = txt.match(/(?:aggregate|annual|total|year|annum|fy)[^0-9\/;]{0,20}(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)/i)
    || txt.match(/(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(?:in\s*)?(?:aggregate|annual|per\s*annum|per\s*year|p\.?a\.?\b)/i);

  let thresholdSingle = singleMatch ? parseNumber(singleMatch[1]) : null;
  let thresholdAnnual = annualMatch ? parseNumber(annualMatch[1]) : null;

  if (thresholdSingle === null && thresholdAnnual === null) {
    if (amounts.length === 1) {
      if (period === "PER_TX" || period === "PER_MONTH") thresholdSingle = amounts[0].val;
      else thresholdAnnual = amounts[0].val;
    } else if (amounts.length >= 2) {
      const sorted = amounts.map(a => a.val).sort((a, b) => a - b);
      thresholdSingle = sorted[0];
      thresholdAnnual = sorted[sorted.length - 1];
    }
  } else if (amounts.length >= 2) {
    if (thresholdSingle === null) thresholdSingle = amounts[0].val;
    if (thresholdAnnual === null) thresholdAnnual = amounts[amounts.length - 1].val;
  }

  const complex = amounts.length > 2 || /sr\.?\s*citizen|senior|lrs|education|loan|\bif\b|\bor\b|varies|slab|depending/i.test(lower);
  const unparsed = amounts.length === 0;
  return {
    threshold_single: thresholdSingle,
    threshold_annual: thresholdAnnual,
    threshold_period: period,
    flagged: unparsed || complex,
    note: unparsed
      ? "Threshold text could not be parsed numerically; review threshold_raw."
      : (complex ? "Multi-part or conditional threshold flagged for manual review." : "")
  };
}

function inferNoPanRate(row) {
  const combined = `${row.old_section} ${row.new_section_2025} ${row.nature_of_payment} ${row.remarks}`.toLowerCase();
  if (/194[\s-]*o|e[\s-]*comm|electronic\s*commerce|206c\s*\(1h\)|sale\s*of\s*goods|194q|397\s*\(2\)/.test(combined)) {
    return 5;
  }
  return 20;
}

function parseTaxCsv(csvText, defaultEffectiveFrom = "2025-04-01") {
  const rows = parseCsvRows(csvText);
  if (!rows.length) return { sections: [], warnings: ["CSV is empty."], totalInputRows: 0 };

  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const joined = rows[i].join(" ").toLowerCase();
    if (/code|section|nature|rate|threshold/.test(joined) && rows[i].length >= 4) {
      headerIdx = i;
      headers = rows[i].map(normKey);
      break;
    }
  }
  if (headerIdx < 0) {
    return { sections: [], warnings: ["Could not locate CSV header row (expected Code, Section, Nature, Rate, Threshold columns)."], totalInputRows: 0 };
  }

  let currentCategory = "Domestic TDS";
  const sections = [];
  const warnings = [];
  let autoCode = 1001;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cols = rows[i];
    // Handle standalone section-banner lines inside multi-section text files
    const nonEmpty = cols.filter(Boolean);
    if (nonEmpty.length === 1 && /domestic\s*tds|foreign\s*tds|\btcs\b/i.test(nonEmpty[0])) {
      currentCategory = normalizeCategory(nonEmpty[0], currentCategory);
      continue;
    }

    const obj = {};
    headers.forEach((h, idx) => { obj[h || `col_${idx}`] = cols[idx] || ""; });

    const rawCat = pickField(obj, [/^category$/, /^tax_category$/, /^type$/, /^group$/]);
    const category = rawCat ? normalizeCategory(rawCat, currentCategory) : currentCategory;
    currentCategory = category;

    const oldSection = pickField(obj, [/old_sec/, /^section$/, /existing_sec/, /section_old/, /it_act_1961/]);
    const newSection = pickField(obj, [/new_sec/, /2025/, /income_tax_bill/, /proposed_sec/, /new_act/]);
    const nature = pickField(obj, [/nature/, /description/, /payment_type/, /particulars/]);
    if (!oldSection && !newSection && !nature) continue;

    let code = pickField(obj, [/^code$/, /^tax_code$/, /^sr/, /^sl/, /^s_no/, /^id$/]);
    if (!code) code = String(autoCode++);

    const returnForm = pickField(obj, [/return/, /form/]);
    const deductor = pickField(obj, [/deductor/, /collector/, /responsible/, /payer/, /who/]);
    const triggerRaw = pickField(obj, [/trigger/, /time_of/, /when/, /deduction_time/, /point/]);
    const residentRaw = pickField(obj, [/resident/, /residential/, /status/]);
    const rateRaw = pickField(obj, [/^rate/, /tds_rate/, /tcs_rate/, /percentage/]);
    const thresholdRaw = pickField(obj, [/threshold/, /limit/, /exemption/]);
    const remarks = pickField(obj, [/remark/, /note/, /comment/, /no_pan/, /206aa/, /397/]);
    const effFrom = pickField(obj, [/effective_from/, /eff_from/, /from_date/]);

    let residentStatus = "BOTH";
    if (/non[\s-]*resident|\bnri\b|\bforeign\b/i.test(residentRaw) || category === "Foreign TDS") {
      residentStatus = "NON_RESIDENT";
    } else if (/^resident$/i.test(residentRaw) || category === "Domestic TDS") {
      residentStatus = "RESIDENT";
    }

    const rateParsed = parseRateText(rateRaw);
    const thrParsed = parseThresholdText(thresholdRaw);
    const noPanFallback = inferNoPanRate({ old_section: oldSection, new_section_2025: newSection, nature_of_payment: nature, remarks });
    const parseNotes = [rateParsed.note, thrParsed.note].filter(Boolean).join(" ");
    const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(effFrom) ? effFrom : defaultEffectiveFrom;

    sections.push({
      category,
      code,
      old_section: oldSection,
      new_section_2025: newSection,
      nature_of_payment: nature,
      default_return_form: returnForm,
      responsible_deductor: deductor,
      deduction_trigger: parseTrigger(triggerRaw),
      is_active: true,
      remarks,
      rule: {
        resident_status: residentStatus,
        rate_raw: rateRaw,
        rate_individual_huf: rateParsed.rate_individual_huf,
        rate_others: rateParsed.rate_others,
        threshold_raw: thresholdRaw,
        threshold_single: thrParsed.threshold_single,
        threshold_annual: thrParsed.threshold_annual,
        threshold_period: thrParsed.threshold_period,
        no_pan_rate_fallback: noPanFallback,
        effective_from: effectiveFrom,
        effective_to: null,
        needs_manual_review: Boolean(rateParsed.flagged || thrParsed.flagged),
        parse_note: parseNotes
      }
    });
  }

  return { sections, warnings, totalInputRows: rows.length - headerIdx - 1 };
}

function resolveActiveRate(rules, transactionDate, residentStatus, deducteeType = "OTHERS") {
  const txDate = /^\d{4}-\d{2}-\d{2}$/.test(String(transactionDate || ""))
    ? String(transactionDate)
    : new Date().toISOString().slice(0, 10);
  const resFilter = String(residentStatus || "BOTH").toUpperCase();
  const isInd = /IND|HUF/i.test(String(deducteeType || ""));

  const candidates = (rules || []).filter(r => {
    const from = String(r.effective_from || "").slice(0, 10);
    const to = r.effective_to ? String(r.effective_to).slice(0, 10) : null;
    if (from && from > txDate) return false;
    if (to && to < txDate) return false;
    if (resFilter !== "BOTH" && r.resident_status !== "BOTH" && r.resident_status !== resFilter) return false;
    return true;
  });

  candidates.sort((a, b) => {
    const aExact = a.resident_status === resFilter ? 1 : 0;
    const bExact = b.resident_status === resFilter ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    const aSeed = a.is_seed ? 0 : 1;
    const bSeed = b.is_seed ? 0 : 1;
    if (aSeed !== bSeed) return bSeed - aSeed;
    return String(b.effective_from || "").localeCompare(String(a.effective_from || ""));
  });

  const active = candidates[0] || null;
  if (!active) return null;
  const appliedRate = isInd
    ? (active.rate_individual_huf ?? active.rate_others)
    : (active.rate_others ?? active.rate_individual_huf);

  return {
    ...active,
    applied_rate: appliedRate === null || appliedRate === undefined ? null : Number(appliedRate),
    deductee_type: isInd ? "INDIVIDUAL_HUF" : "OTHERS",
    transaction_date: txDate
  };
}

module.exports = {
  parseCsvRows,
  parseTaxCsv,
  parseRateText,
  parseThresholdText,
  parseTrigger,
  inferNoPanRate,
  resolveActiveRate
};
