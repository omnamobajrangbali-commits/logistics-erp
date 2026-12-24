"use strict";

const ExcelJS = require("exceljs");
const {
  parseRateText,
  parseThresholdText,
  parseTrigger,
  inferNoPanRate
} = require("./tax-csv-parser");

const CATEGORIES = ["Domestic TDS", "Foreign TDS", "TCS"];
const RESIDENT_STATUSES = ["RESIDENT", "NON_RESIDENT", "BOTH"];
const TRIGGERS = ["CREDIT", "PAYMENT", "BOTH"];
const THRESHOLD_PERIODS = ["PER_TX", "PER_MONTH", "ANNUAL", "EXCESS_OVER", "NONE"];
const RETURN_FORMS = ["24Q", "26Q", "27Q", "27EQ", "26QB", "26QC", "26QD", "26QE"];
const YES_NO = ["YES", "NO"];

const BANDS = [
  { id: "identity", label: "1. PAYMENT CODE & SECTION", start: 1, end: 5, fill: "FF0E4A7B" },
  { id: "trigger", label: "2. APPLICABILITY & TRIGGER", start: 6, end: 8, fill: "FF0F6B6B" },
  { id: "rates", label: "3. RATES & NO-PAN FALLBACK", start: 9, end: 12, fill: "FF166534" },
  { id: "thresholds", label: "4. THRESHOLD RULES", start: 13, end: 16, fill: "FF9A5B13" },
  { id: "return", label: "5. EFFECTIVE DATES & RETURN FORM", start: 17, end: 21, fill: "FF5B2CA0" }
];

const TEMPLATE_COLUMNS = [
  { key: "code", header: "Payment Code *", hint: "e.g. 1001", width: 16, required: true, band: "identity" },
  { key: "category", header: "Category *", hint: "Dropdown", width: 17, required: true, band: "identity", listRef: "A" },
  { key: "old_section", header: "Old Section (1961)", hint: "e.g. 194C", width: 18, band: "identity" },
  { key: "new_section_2025", header: "New Section (2025)", hint: "e.g. 393(1)", width: 18, band: "identity" },
  { key: "nature_of_payment", header: "Nature of Payment *", hint: "Full description", width: 38, required: true, band: "identity" },

  { key: "resident_status", header: "Resident Status *", hint: "Dropdown", width: 17, required: true, band: "trigger", listRef: "B" },
  { key: "responsible_deductor", header: "Responsible Deductor / Collector", hint: "e.g. Any Person", width: 26, band: "trigger" },
  { key: "deduction_trigger", header: "Deduction Trigger *", hint: "Dropdown", width: 18, required: true, band: "trigger", listRef: "C" },

  { key: "rate_individual_huf", header: "Rate - Ind/HUF (%)", hint: "Number e.g. 1", width: 17, numFmt: "0.####", band: "rates" },
  { key: "rate_others", header: "Rate - Others (%)", hint: "Number e.g. 2", width: 16, numFmt: "0.####", band: "rates" },
  { key: "rate_raw", header: "Rate Raw / Audit Text", hint: "Exact law text (opt)", width: 28, band: "rates" },
  { key: "no_pan_rate_fallback", header: "No-PAN Fallback (%)", hint: "Default 20 (or 5)", width: 18, numFmt: "0.####", band: "rates" },

  { key: "threshold_period", header: "Threshold Period", hint: "Dropdown", width: 17, band: "thresholds", listRef: "D" },
  { key: "threshold_single", header: "Threshold - Single (₹)", hint: "Number e.g. 30000", width: 20, numFmt: "#,##0.##", band: "thresholds" },
  { key: "threshold_annual", header: "Threshold - Annual (₹)", hint: "Number e.g. 100000", width: 20, numFmt: "#,##0.##", band: "thresholds" },
  { key: "threshold_raw", header: "Threshold Raw / Audit Text", hint: "Exact law text (opt)", width: 28, band: "thresholds" },

  { key: "effective_from", header: "Effective From *", hint: "YYYY-MM-DD", width: 17, required: true, dateFmt: "yyyy-mm-dd", band: "return" },
  { key: "effective_to", header: "Effective To", hint: "YYYY-MM-DD (opt)", width: 16, dateFmt: "yyyy-mm-dd", band: "return" },
  { key: "default_return_form", header: "Default Return Form *", hint: "Dropdown", width: 20, required: true, band: "return", listRef: "E" },
  { key: "is_active", header: "Active? (YES/NO)", hint: "Dropdown", width: 15, band: "return", listRef: "F" },
  { key: "remarks", header: "Remarks / Law Notes", hint: "Sec 397(2) / 206AA etc.", width: 32, band: "return" }
];

const BAND_HEADER_FILL = {
  identity: "FFDCEBFA",
  trigger: "FFD9F0EE",
  rates: "FFDCFCE7",
  thresholds: "FFFEF3C7",
  return: "FFEDE9FE"
};

const THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFB8C7D8" } },
  left: { style: "thin", color: { argb: "FFB8C7D8" } },
  bottom: { style: "thin", color: { argb: "FFB8C7D8" } },
  right: { style: "thin", color: { argb: "FFB8C7D8" } }
};

function colLetter(n) {
  let s = "";
  let num = n;
  while (num > 0) {
    const rem = (num - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}

function normKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function cellToString(val) {
  if (val === null || val === undefined) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "object") {
    if (Array.isArray(val.richText)) {
      return val.richText.map(part => part.text || "").join("").trim();
    }
    if (val.result !== undefined && val.result !== null) {
      return cellToString(val.result);
    }
    if (val.text !== undefined && val.text !== null) {
      return String(val.text).trim();
    }
    if (val.hyperlink) return String(val.text || val.hyperlink).trim();
  }
  return String(val).trim();
}

function numOrNull(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/[%,₹\s]/g, "").replace(/,/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeIsoDate(raw) {
  const s = cellToString(raw);
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, "0");
    const mm = dmy[2].padStart(2, "0");
    const yyyy = dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime()) && /\d{4}/.test(s)) {
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  }
  return s;
}

function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
  const dt = new Date(s + "T00:00:00Z");
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === s;
}

function normalizeCategoryExact(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "tcs" || /^tax\s*collect/.test(s)) return "TCS";
  if (/foreign|non[\s-]*resident|\bnri\b/.test(s)) return "Foreign TDS";
  if (/domestic|\btds\b|resident/.test(s)) return "Domestic TDS";
  return "";
}

function normalizeResidentExact(raw, category) {
  const s = String(raw || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!s) {
    if (category === "Foreign TDS") return "NON_RESIDENT";
    if (category === "Domestic TDS") return "RESIDENT";
    return "BOTH";
  }
  if (s === "RESIDENT" || s === "RES") return "RESIDENT";
  if (s === "NON_RESIDENT" || s === "NR" || s === "NRI" || s === "FOREIGN") return "NON_RESIDENT";
  if (s === "BOTH" || s === "ALL") return "BOTH";
  return "";
}

function normalizeTriggerExact(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (!s) return "BOTH";
  if (s === "CREDIT" || s === "PAYMENT" || s === "BOTH") return s;
  return parseTrigger(raw);
}

function normalizePeriodExact(raw) {
  const s = String(raw || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!s) return "";
  if (THRESHOLD_PERIODS.includes(s)) return s;
  if (/SINGLE|PER_TX|TXN|CONTRACT|BILL/.test(s)) return "PER_TX";
  if (/MONTH/.test(s)) return "PER_MONTH";
  if (/EXCESS|ABOVE|OVER/.test(s)) return "EXCESS_OVER";
  if (/ANNUAL|YEAR|AGGREGATE/.test(s)) return "ANNUAL";
  if (/NONE|NIL|NO/.test(s)) return "NONE";
  return "";
}

function normalizeReturnForm(raw, category) {
  const s = String(raw || "").trim().toUpperCase().replace(/^FORM\s+/i, "");
  if (s) return s;
  if (category === "TCS") return "27EQ";
  if (category === "Foreign TDS") return "27Q";
  return "26Q";
}

function looksLikeHintRow(cells) {
  const nonEmpty = cells.filter(Boolean);
  if (!nonEmpty.length) return true;
  const joined = nonEmpty.join(" ").toLowerCase();
  const hintHits = nonEmpty.filter(v =>
    /^(e\.g\.|dropdown|yyyy-mm-dd|number\s+e\.g\.|default\s+20|full\s+description|exact\s+law\s+text|sec\s+397)/i.test(v)
  ).length;
  return hintHits >= 3 || (joined.includes("dropdown") && joined.includes("yyyy-mm-dd"));
}

async function buildTaxTemplateWorkbook(existingRows = []) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP · TAX-01";
  wb.created = new Date();
  wb.modified = new Date();

  const isExport = Array.isArray(existingRows) && existingRows.length > 0;
  const ws = wb.addWorksheet("TDS_TCS_Master", {
    views: [{ state: "frozen", ySplit: 4, xSplit: 1 }],
    properties: { defaultRowHeight: 20 }
  });

  // Reference lists sheet for strict dropdown validations
  const listWs = wb.addWorksheet("Dropdown_Lists", {
    properties: { tabColor: { argb: "FF64748B" } }
  });
  const listData = [
    { col: "A", title: "Categories", items: CATEGORIES },
    { col: "B", title: "Resident Status", items: RESIDENT_STATUSES },
    { col: "C", title: "Deduction Trigger", items: TRIGGERS },
    { col: "D", title: "Threshold Period", items: THRESHOLD_PERIODS },
    { col: "E", title: "Return Forms", items: RETURN_FORMS },
    { col: "F", title: "Active Flag", items: YES_NO }
  ];
  const listRanges = {};
  for (const l of listData) {
    listWs.getCell(`${l.col}1`).value = l.title;
    listWs.getCell(`${l.col}1`).font = { bold: true, color: { argb: "FF0F2942" } };
    listWs.getColumn(l.col).width = 20;
    l.items.forEach((v, idx) => {
      listWs.getCell(`${l.col}${idx + 2}`).value = v;
    });
    listRanges[l.col] = `'Dropdown_Lists'!$${l.col}$2:$${l.col}$${l.items.length + 1}`;
  }
  await listWs.protect("RAJA-TAX-LISTS", { selectLockedCells: true, selectUnlockedCells: true });

  // Row 1: Title banner
  const lastCol = colLetter(TEMPLATE_COLUMNS.length);
  ws.mergeCells(`A1:${lastCol}1`);
  const titleCell = ws.getCell("A1");
  titleCell.value = isExport
    ? `RAJA ERP · TAX-01 TDS & TCS MASTER EXPORT (${existingRows.length} SECTIONS — EDIT & RE-UPLOAD SAFE)`
    : "RAJA ERP · TAX-01 STANDARD TDS & TCS MASTER TEMPLATE (PAYMENT CODE → RULE → RETURN)";
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B2540" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 30;

  // Row 2: Color-coded workflow bands
  for (const b of BANDS) {
    ws.mergeCells(`${colLetter(b.start)}2:${colLetter(b.end)}2`);
    const bc = ws.getCell(`${colLetter(b.start)}2`);
    bc.value = b.label;
    bc.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    bc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: b.fill } };
    bc.alignment = { vertical: "middle", horizontal: "center" };
    bc.border = THIN_BORDER;
  }
  ws.getRow(2).height = 22;

  // Row 3: Column headers
  TEMPLATE_COLUMNS.forEach((col, i) => {
    const idx = i + 1;
    ws.getColumn(idx).width = col.width;
    const hc = ws.getCell(3, idx);
    hc.value = col.header;
    hc.font = { bold: true, size: 10, color: { argb: "FF0F2942" } };
    hc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND_HEADER_FILL[col.band] } };
    hc.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    hc.border = THIN_BORDER;

    const hint = ws.getCell(4, idx);
    hint.value = col.hint;
    hint.font = { italic: true, size: 9, color: { argb: "FF52667A" } };
    hint.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F7FB" } };
    hint.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    hint.border = THIN_BORDER;
  });
  ws.getRow(3).height = 32;
  ws.getRow(4).height = 19;
  ws.autoFilter = `A3:${lastCol}3`;

  // Write existing rows if exporting
  let startDataRow = 5;
  if (isExport) {
    for (const s of existingRows) {
      const ar = s.active_rule || {};
      const r = ws.getRow(startDataRow++);
      const values = [
        s.code || "",
        s.category || "Domestic TDS",
        s.old_section || "",
        s.new_section_2025 || "",
        s.nature_of_payment || "",
        ar.resident_status || (s.category === "Foreign TDS" ? "NON_RESIDENT" : "RESIDENT"),
        s.responsible_deductor || "",
        s.deduction_trigger || "BOTH",
        ar.rate_individual_huf !== null && ar.rate_individual_huf !== undefined ? Number(ar.rate_individual_huf) : "",
        ar.rate_others !== null && ar.rate_others !== undefined ? Number(ar.rate_others) : "",
        ar.rate_raw || "",
        ar.no_pan_rate_fallback !== null && ar.no_pan_rate_fallback !== undefined ? Number(ar.no_pan_rate_fallback) : 20,
        ar.threshold_period || "NONE",
        ar.threshold_single !== null && ar.threshold_single !== undefined ? Number(ar.threshold_single) : "",
        ar.threshold_annual !== null && ar.threshold_annual !== undefined ? Number(ar.threshold_annual) : "",
        ar.threshold_raw || "",
        ar.effective_from ? String(ar.effective_from).slice(0, 10) : "2025-04-01",
        ar.effective_to ? String(ar.effective_to).slice(0, 10) : "",
        s.default_return_form || "",
        s.is_active === false ? "NO" : "YES",
        s.remarks || ""
      ];
      values.forEach((v, i) => {
        const cell = r.getCell(i + 1);
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.font = { size: 10, color: { argb: "FF16293D" } };
        if (TEMPLATE_COLUMNS[i].numFmt && v !== "") cell.numFmt = TEMPLATE_COLUMNS[i].numFmt;
      });
    }
  }

  // Apply Excel dropdown validations & clean formatting to entry rows
  const totalValidatedRows = Math.max(204, startDataRow + 99);
  for (let rowIdx = 5; rowIdx <= totalValidatedRows; rowIdx++) {
    const row = ws.getRow(rowIdx);
    TEMPLATE_COLUMNS.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      if (!cell.border) cell.border = { bottom: { style: "hair", color: { argb: "FFD9E2EC" } }, right: { style: "hair", color: { argb: "FFD9E2EC" } } };
      if (col.numFmt && !cell.numFmt) cell.numFmt = col.numFmt;
      if (col.dateFmt) cell.numFmt = col.dateFmt;
      if (col.listRef) {
        cell.dataValidation = {
          type: "list",
          allowBlank: !col.required,
          formulae: [listRanges[col.listRef]],
          showErrorMessage: true,
          errorTitle: "Invalid Selection",
          error: `Please select a valid value from the dropdown list for ${col.header.replace(" *", "")}.`
        };
      }
    });
  }

  // Sheet 2: Instructions & Complete Payment-to-Return Guide
  const guideWs = wb.addWorksheet("Instructions_Guide", {
    properties: { tabColor: { argb: "FF0E4A7B" } },
    views: [{ showGridLines: true }]
  });
  guideWs.mergeCells("A1:E1");
  const gTitle = guideWs.getCell("A1");
  gTitle.value = "HOW TO USE THIS TEMPLATE — END-TO-END PAYMENT CODE TO RETURN FLOW";
  gTitle.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  gTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E4A7B" } };
  gTitle.alignment = { vertical: "middle", indent: 1 };
  guideWs.getRow(1).height = 28;

  const guideHeaders = ["Step / Column", "Required?", "Allowed Values / Format", "Purpose in Payment → Return Pipeline", "Notes"];
  guideWs.getRow(3).values = guideHeaders;
  guideWs.getRow(3).font = { bold: true, color: { argb: "FF0F2942" } };
  guideWs.getRow(3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCEBFA" } };
  guideWs.columns = [
    { width: 28 },
    { width: 12 },
    { width: 32 },
    { width: 42 },
    { width: 36 }
  ];

  const guideRows = [
    ["1. Payment Code *", "YES", "Unique code (e.g. 1001..1086)", "Primary code linked from Party, Expense & Payment Vouchers.", "Re-uploading the same key updates safely (no duplicates)."],
    ["2. Category *", "YES", "Domestic TDS / Foreign TDS / TCS", "Splits tax register into Domestic TDS, Foreign TDS, and TCS.", "Use exact dropdown value."],
    ["3. Old Section (1961)", "Optional", "e.g. 194C, 194J, 195, 206C(1H)", "Legacy Income-tax Act 1961 section code.", "Used for audit & historical reference."],
    ["4. New Section (2025)", "Optional", "e.g. 393(1), 393(2), 394(1)", "Income-tax Bill / Act 2025 mapping.", "Preserves dual mapping seamlessly."],
    ["5. Nature of Payment *", "YES", "Plain text description", "Displayed in voucher dropdowns and TDS/TCS registers.", "Required on every row."],
    ["6. Resident Status *", "YES", "RESIDENT / NON_RESIDENT / BOTH", "Matches deductee residential status during auto-fetch.", "Foreign TDS usually uses NON_RESIDENT."],
    ["7. Responsible Deductor", "Optional", "Text e.g. Any person / Buyer / Seller", "Defines who is legally required to deduct/collect tax.", "Informational / audit guard."],
    ["8. Deduction Trigger *", "YES", "CREDIT / PAYMENT / BOTH", "Controls when TDS/TCS triggers in voucher posting.", "BOTH = whichever is earlier."],
    ["9. Rate - Ind/HUF (%)", "Optional*", "Numeric e.g. 1, 2, 10, 0.1", "Rate applied when deductee is Individual or HUF.", "Do NOT type % sign in numeric cell (enter 1 for 1%)."],
    ["10. Rate - Others (%)", "Optional*", "Numeric e.g. 2, 10, 20", "Rate applied for Companies, Firms, LLPs, etc.", "Used when deductee is non-Individual."],
    ["11. Rate Raw / Audit Text", "Optional", "Free text e.g. \"1% Ind / 2% Others\"", "Audit trail text; auto-parsed if numeric rates are blank.", "Complex text (DTAA/Slab) gets flagged for manual review."],
    ["12. No-PAN Fallback (%)", "Optional", "Numeric (default 20 or 5)", "Higher deduction rate when PAN is missing/invalid.", "Auto-defaults to 5% for 194Q/194-O/206C(1H)/397(2), else 20%."],
    ["13. Threshold Period", "Optional", "PER_TX / PER_MONTH / ANNUAL / EXCESS_OVER / NONE", "Determines how exemption limit is evaluated.", "EXCESS_OVER = tax only on amount above limit."],
    ["14. Threshold - Single (₹)", "Optional", "Numeric e.g. 30000", "Single transaction/invoice limit in INR.", "Enter numbers without Rs symbol."],
    ["15. Threshold - Annual (₹)", "Optional", "Numeric e.g. 100000", "Aggregate financial-year limit in INR.", "Enter numbers without Rs symbol."],
    ["16. Threshold Raw Text", "Optional", "Free text e.g. \"Rs 30000 single / Rs 100000 aggregate\"", "Audit trail; auto-parsed if numeric thresholds are blank.", "Multi-condition text gets flagged for manual review."],
    ["17. Effective From *", "YES", "YYYY-MM-DD (e.g. 2025-04-01)", "Date from which this rate/threshold rule applies.", "User-added future overrides are never overwritten."],
    ["18. Effective To", "Optional", "YYYY-MM-DD (blank = open-ended)", "Optional end date for historical rate rules.", "Must be on or after Effective From."],
    ["19. Default Return Form *", "YES", "24Q / 26Q / 27Q / 27EQ / 26QB / 26QC / 26QD / 26QE", "Links each Payment Code directly to its quarterly return form.", "Domestic=26Q/24Q, Foreign=27Q, TCS=27EQ."],
    ["20. Active? (YES/NO)", "Optional", "YES / NO (default YES)", "Soft-disable unused sections without deleting history.", "Inactive codes won't show in voucher lookup."],
    ["21. Remarks / Law Notes", "Optional", "Free text", "Any statutory notes, Section 397(2)/206AA notes, or caveats.", "Shown inside the section detail drawer."]
  ];
  guideRows.forEach((vals, idx) => {
    const r = guideWs.getRow(idx + 4);
    r.values = vals;
    r.alignment = { vertical: "top", wrapText: true };
    vals.forEach((_, cIdx) => { r.getCell(cIdx + 1).border = THIN_BORDER; });
  });

  // Reference examples table inside Instructions_Guide ONLY (never mixed into upload sheet)
  const exStart = guideRows.length + 6;
  guideWs.mergeCells(`A${exStart}:E${exStart}`);
  const exTitle = guideWs.getCell(`A${exStart}`);
  exTitle.value = "REFERENCE FORMAT EXAMPLES (ILLUSTRATIVE ONLY — NOT AUTO-SEEDED)";
  exTitle.font = { bold: true, color: { argb: "FFFFFFFF" } };
  exTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF166534" } };
  exTitle.alignment = { vertical: "middle", indent: 1 };
  guideWs.getRow(exStart + 1).values = ["Category", "Code / Old → New Sec", "Rate (Ind / Others / No-PAN)", "Threshold", "Trigger → Return Form"];
  guideWs.getRow(exStart + 1).font = { bold: true };
  guideWs.getRow(exStart + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
  [
    ["Domestic TDS", "1001 · 194C → 393(1)", "1% / 2% / No-PAN 20%", "Single: 30000 · Annual: 100000", "BOTH → 26Q"],
    ["Foreign TDS", "1050 · 195 → 393(2)", "As per DTAA / Act · No-PAN 20%", "NONE (Tax on applicable sum)", "BOTH → 27Q"],
    ["TCS", "1080 · 206C(1H) → 394(1)", "0.1% / 0.1% / No-PAN 5%", "EXCESS_OVER Annual: 5000000", "PAYMENT → 27EQ"]
  ].forEach((vals, idx) => {
    const r = guideWs.getRow(exStart + 2 + idx);
    r.values = vals;
    vals.forEach((_, cIdx) => { r.getCell(cIdx + 1).border = THIN_BORDER; });
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function mapHeaderToField(hNorm) {
  if (!hNorm) return null;
  if (/^(payment_code|code|tax_code|sr_no|sl_no|s_no|id)$/.test(hNorm)) return "code";
  if (/^(category|tax_category|type|group)$/.test(hNorm)) return "category";
  if (/old_sec|existing_sec|it_act_1961|^section$/.test(hNorm)) return "old_section";
  if (/new_sec|2025|income_tax_bill|new_act/.test(hNorm)) return "new_section_2025";
  if (/nature|description|particulars|payment_type/.test(hNorm)) return "nature_of_payment";
  if (/resident|residential/.test(hNorm)) return "resident_status";
  if (/deductor|collector|responsible|payer/.test(hNorm)) return "responsible_deductor";
  if (/trigger|time_of|deduction_time|when/.test(hNorm)) return "deduction_trigger";
  if (/rate_ind|ind_huf|individual_huf/.test(hNorm)) return "rate_individual_huf";
  if (/rate_oth|others_rate|non_ind/.test(hNorm) || /^rate_others/.test(hNorm)) return "rate_others";
  if (/no_pan|206aa|397_2_rate|fallback/.test(hNorm)) return "no_pan_rate_fallback";
  if (/rate_raw|audit_text.*rate|^rate$|tds_rate|tcs_rate/.test(hNorm)) return "rate_raw";
  if (/threshold_period|period/.test(hNorm)) return "threshold_period";
  if (/threshold_single|single_tx|single_limit/.test(hNorm)) return "threshold_single";
  if (/threshold_annual|annual_limit|aggregate_limit/.test(hNorm)) return "threshold_annual";
  if (/threshold_raw|^threshold$|limit|exemption/.test(hNorm)) return "threshold_raw";
  if (/effective_from|eff_from|from_date/.test(hNorm)) return "effective_from";
  if (/effective_to|eff_to|to_date/.test(hNorm)) return "effective_to";
  if (/return_form|default_return|form_no|^form$/.test(hNorm)) return "default_return_form";
  if (/^(active|is_active|status)$/.test(hNorm)) return "is_active";
  if (/remark|note|law_note|comment/.test(hNorm)) return "remarks";
  return null;
}

async function parseTaxWorkbook(buffer, defaultEffectiveFrom = "2025-04-01") {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  // Pick TDS_TCS_Master sheet first, otherwise first sheet with matching headers
  let ws = wb.getWorksheet("TDS_TCS_Master") || null;
  const candidates = ws ? [ws, ...wb.worksheets.filter(w => w !== ws)] : wb.worksheets;
  let headerRowNum = -1;
  let colMap = {};

  for (const sheet of candidates) {
    if (sheet.name === "Dropdown_Lists" || sheet.name === "Instructions_Guide") continue;
    const maxScan = Math.min(sheet.rowCount || 0, 10);
    for (let r = 1; r <= maxScan; r++) {
      const row = sheet.getRow(r);
      const map = {};
      let hits = 0;
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const key = mapHeaderToField(normKey(cellToString(cell.value)));
        if (key && !map[key]) {
          map[key] = colNumber;
          hits++;
        }
      });
      if (hits >= 4 && (map.code || map.old_section || map.nature_of_payment)) {
        ws = sheet;
        headerRowNum = r;
        colMap = map;
        break;
      }
    }
    if (headerRowNum > 0) break;
  }

  if (!ws || headerRowNum < 0) {
    return {
      ok: false,
      sheetName: "",
      rows: [],
      warnings: ["Could not locate a valid TDS/TCS header row in the uploaded Excel workbook. Please download and use the Standard Template."],
      summary: { total: 0, valid: 0, warning: 0, error: 0, byCategory: { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0 }, byReturnForm: {} }
    };
  }

  const parsedRows = [];
  const warnings = [];
  const byCategory = { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0 };
  const byReturnForm = {};
  let currentCategory = "Domestic TDS";
  const seenKeys = new Set();

  for (let r = headerRowNum + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawCells = [];
    for (let c = 1; c <= Math.max(ws.columnCount, TEMPLATE_COLUMNS.length); c++) {
      rawCells.push(cellToString(row.getCell(c).value));
    }
    if (!rawCells.some(Boolean)) continue;
    if (r === headerRowNum + 1 && looksLikeHintRow(rawCells)) continue;

    // Support standalone category banner lines inside custom sheets
    const nonEmpty = rawCells.filter(Boolean);
    if (nonEmpty.length === 1 && /domestic\s*tds|foreign\s*tds|\btcs\b/i.test(nonEmpty[0])) {
      const catBanner = normalizeCategoryExact(nonEmpty[0]);
      if (catBanner) currentCategory = catBanner;
      continue;
    }

    const get = (field) => {
      const c = colMap[field];
      return c ? cellToString(row.getCell(c).value) : "";
    };

    const issues = [];
    const notes = [];
    const code = get("code");
    const rawCategory = get("category");
    const category = rawCategory ? normalizeCategoryExact(rawCategory) : currentCategory;
    if (rawCategory && !category) issues.push(`Invalid category "${rawCategory}" (use Domestic TDS, Foreign TDS, or TCS).`);
    const finalCat = category || currentCategory;
    currentCategory = finalCat;

    const oldSection = get("old_section");
    const newSection = get("new_section_2025");
    const nature = get("nature_of_payment");
    if (!code) issues.push("Payment Code is required.");
    if (!nature && !oldSection && !newSection) issues.push("Nature of Payment (or Section) is required.");

    const rawResident = get("resident_status");
    const residentStatus = normalizeResidentExact(rawResident, finalCat);
    if (rawResident && !residentStatus) issues.push(`Invalid Resident Status "${rawResident}".`);

    const deductor = get("responsible_deductor");
    const trigger = normalizeTriggerExact(get("deduction_trigger"));
    const remarks = get("remarks");
    const returnForm = normalizeReturnForm(get("default_return_form"), finalCat);
    const activeRaw = get("is_active").toUpperCase();
    const isActive = !(activeRaw === "NO" || activeRaw === "FALSE" || activeRaw === "0" || activeRaw === "INACTIVE");

    // Parse rates (explicit numeric columns take priority, else parse rate_raw)
    const rateRaw = get("rate_raw");
    const indNum = numOrNull(get("rate_individual_huf"));
    const othNum = numOrNull(get("rate_others"));
    let rateInd = indNum;
    let rateOth = othNum;
    let needsReview = false;

    if (Number.isNaN(indNum)) { issues.push(`Invalid Ind/HUF rate "${get("rate_individual_huf")}".`); rateInd = null; }
    if (Number.isNaN(othNum)) { issues.push(`Invalid Others rate "${get("rate_others")}".`); rateOth = null; }

    if (rateInd === null && rateOth === null && rateRaw) {
      const rp = parseRateText(rateRaw);
      rateInd = rp.rate_individual_huf;
      rateOth = rp.rate_others;
      if (rp.flagged) { needsReview = true; notes.push(rp.note); }
    } else if (rateInd !== null && rateOth === null) {
      rateOth = rateInd;
    } else if (rateOth !== null && rateInd === null) {
      rateInd = rateOth;
    } else if (rateInd === null && rateOth === null && !rateRaw) {
      needsReview = true;
      notes.push("No rate entered; flagged for manual review.");
    }

    if ((rateInd !== null && (rateInd < 0 || rateInd > 100)) || (rateOth !== null && (rateOth < 0 || rateOth > 100))) {
      issues.push("Rates must be between 0 and 100.");
    }

    // No-PAN fallback
    const noPanNum = numOrNull(get("no_pan_rate_fallback"));
    let noPanFallback = inferNoPanRate({ old_section: oldSection, new_section_2025: newSection, nature_of_payment: nature, remarks });
    if (Number.isNaN(noPanNum)) {
      issues.push(`Invalid No-PAN fallback "${get("no_pan_rate_fallback")}".`);
    } else if (noPanNum !== null) {
      noPanFallback = noPanNum;
    }

    // Parse thresholds
    const thrRaw = get("threshold_raw");
    const thrSNum = numOrNull(get("threshold_single"));
    const thrANum = numOrNull(get("threshold_annual"));
    let thrSingle = thrSNum;
    let thrAnnual = thrANum;
    let thrPeriod = normalizePeriodExact(get("threshold_period")) || "";

    if (Number.isNaN(thrSNum)) { issues.push(`Invalid Single threshold "${get("threshold_single")}".`); thrSingle = null; }
    if (Number.isNaN(thrANum)) { issues.push(`Invalid Annual threshold "${get("threshold_annual")}".`); thrAnnual = null; }

    if (thrSingle === null && thrAnnual === null && thrRaw) {
      const tp = parseThresholdText(thrRaw);
      thrSingle = tp.threshold_single;
      thrAnnual = tp.threshold_annual;
      if (!thrPeriod) thrPeriod = tp.threshold_period;
      if (tp.flagged) { needsReview = true; notes.push(tp.note); }
    }
    if (!thrPeriod) {
      thrPeriod = (thrSingle !== null || thrAnnual !== null) ? (thrAnnual !== null ? "ANNUAL" : "PER_TX") : "NONE";
    }

    // Dates
    const effFromRaw = get("effective_from");
    const effFrom = effFromRaw ? normalizeIsoDate(effFromRaw) : defaultEffectiveFrom;
    if (!isValidIsoDate(effFrom)) {
      issues.push(`Invalid Effective From date "${effFromRaw}" (use YYYY-MM-DD).`);
    }
    const effToRaw = get("effective_to");
    const effTo = effToRaw ? normalizeIsoDate(effToRaw) : null;
    if (effTo && !isValidIsoDate(effTo)) {
      issues.push(`Invalid Effective To date "${effToRaw}" (use YYYY-MM-DD).`);
    } else if (effTo && isValidIsoDate(effFrom) && effTo < effFrom) {
      issues.push("Effective To date cannot be earlier than Effective From.");
    }

    const dedupeKey = `${finalCat}|${code}|${oldSection}|${newSection}`.toLowerCase();
    if (code && seenKeys.has(dedupeKey)) {
      notes.push("Duplicate identity key inside this Excel file — last occurrence will apply.");
      needsReview = true;
    }
    if (code) seenKeys.add(dedupeKey);

    const status = issues.length ? "ERROR" : (needsReview ? "WARNING" : "VALID");
    if (status !== "ERROR") {
      byCategory[finalCat] = (byCategory[finalCat] || 0) + 1;
      byReturnForm[returnForm] = (byReturnForm[returnForm] || 0) + 1;
    }

    parsedRows.push({
      excelRow: r,
      status,
      issues,
      section: {
        category: finalCat,
        code,
        old_section: oldSection,
        new_section_2025: newSection,
        nature_of_payment: nature,
        default_return_form: returnForm,
        responsible_deductor: deductor,
        deduction_trigger: trigger,
        is_active: isActive,
        remarks,
        rule: {
          resident_status: residentStatus || "BOTH",
          rate_raw: rateRaw || (rateInd !== null ? (rateInd === rateOth ? `${rateInd}%` : `Ind: ${rateInd}% / Others: ${rateOth}%`) : ""),
          rate_individual_huf: rateInd,
          rate_others: rateOth,
          threshold_raw: thrRaw || (thrSingle !== null || thrAnnual !== null ? [thrSingle !== null ? `Single: Rs ${thrSingle}` : "", thrAnnual !== null ? `Annual: Rs ${thrAnnual}` : ""].filter(Boolean).join(" / ") : "No threshold"),
          threshold_single: thrSingle,
          threshold_annual: thrAnnual,
          threshold_period: thrPeriod,
          no_pan_rate_fallback: noPanFallback,
          effective_from: isValidIsoDate(effFrom) ? effFrom : defaultEffectiveFrom,
          effective_to: effTo && isValidIsoDate(effTo) ? effTo : null,
          needs_manual_review: needsReview,
          parse_note: notes.filter(Boolean).join(" ")
        }
      }
    });
  }

  const summary = {
    total: parsedRows.length,
    valid: parsedRows.filter(x => x.status === "VALID").length,
    warning: parsedRows.filter(x => x.status === "WARNING").length,
    error: parsedRows.filter(x => x.status === "ERROR").length,
    byCategory,
    byReturnForm
  };

  if (!parsedRows.length) {
    warnings.push("No data rows found below the header row.");
  }

  return {
    ok: parsedRows.length > 0 && summary.valid + summary.warning > 0,
    sheetName: ws.name,
    rows: parsedRows,
    summary,
    warnings
  };
}

module.exports = {
  TEMPLATE_COLUMNS,
  RETURN_FORMS,
  buildTaxTemplateWorkbook,
  parseTaxWorkbook
};
