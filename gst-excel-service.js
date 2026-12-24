"use strict";

const ExcelJS = require("exceljs");
const gstEngine = require("./gst-engine");

const MAX_IMPORT_ROWS = 2000;

const BANDS = [
  { id: "identity", label: "1. IDENTIFICATION", start: 1, end: 6, fill: "FF0E4A7B" },
  { id: "hsn", label: "2. HSN / SAC & NATURE", start: 7, end: 8, fill: "FF0F6B6B" },
  { id: "rates", label: "3. EFFECTIVE-DATE GST RATES (%)", start: 9, end: 13, fill: "FF166534" },
  { id: "outward", label: "4. OUTWARD SUPPLY RULES", start: 14, end: 16, fill: "FF1D4ED8" },
  { id: "inward", label: "5. INWARD RCM & ITC RULES", start: 17, end: 22, fill: "FF9A5B13" },
  { id: "dates", label: "6. LEGAL & EFFECTIVE PERIOD", start: 23, end: 27, fill: "FF5B2CA0" }
];

// Clean Excel schema: ZERO Tax Liability and ZERO Applicable Invoice Type
const COLUMNS = [
  { key: "classification_code", header: "Classification ID (Opt)", hint: "Auto if blank", width: 20, band: "identity" },
  { key: "classification_name", header: "Classification Name *", hint: "Required unique name", width: 32, required: true, band: "identity" },
  { key: "transaction_nature", header: "Direction (OUTWARD/INWARD) *", hint: "Dropdown", width: 24, required: true, band: "identity", listCol: "A" },
  { key: "nature_of_supply", header: "Nature of Supply (GSTR-3B) *", hint: "Dropdown", width: 30, required: true, band: "identity", listCol: "B" },
  { key: "supply_nature", header: "Supply Nature (GOODS/SERVICES) *", hint: "Dropdown", width: 25, required: true, band: "identity", listCol: "C" },
  { key: "is_active", header: "Status (ACTIVE/INACTIVE)", hint: "Dropdown", width: 20, band: "identity", listCol: "L" },

  { key: "hsn_code", header: "HSN Code (Goods)", hint: "Required for taxable Goods", width: 18, band: "hsn" },
  { key: "sac_code", header: "SAC Code (Services)", hint: "Required for taxable Services", width: 18, band: "hsn" },

  { key: "gst_rate", header: "GST Rate (%) *", hint: "e.g. 5, 12, 18", width: 15, numFmt: "0.###", band: "rates" },
  { key: "cgst_rate", header: "CGST Rate (%)", hint: "Auto ½ of GST", width: 14, numFmt: "0.###", band: "rates" },
  { key: "sgst_rate", header: "SGST Rate (%)", hint: "Auto ½ of GST", width: 14, numFmt: "0.###", band: "rates" },
  { key: "igst_rate", header: "IGST Rate (%)", hint: "Auto = GST", width: 14, numFmt: "0.###", band: "rates" },
  { key: "cess_rate", header: "Cess Rate (%)", hint: "Default 0", width: 14, numFmt: "0.###", band: "rates" },

  { key: "place_of_supply_treatment", header: "Place of Supply Rule", hint: "Outward/POS Dropdown", width: 28, band: "outward", listCol: "D" },
  { key: "zero_rated_classification", header: "Zero Rated Classification", hint: "Outward Dropdown", width: 26, band: "outward", listCol: "E" },
  { key: "export_sez_classification", header: "Export / SEZ Classification", hint: "Outward Dropdown", width: 24, band: "outward", listCol: "F" },

  { key: "rcm_applicable", header: "Reverse Charge (RCM)", hint: "Inward ONLY Dropdown", width: 20, band: "inward", listCol: "G" },
  { key: "itc_available_classification", header: "ITC Available (Table 4A)", hint: "Inward Dropdown", width: 24, band: "inward", listCol: "H" },
  { key: "itc_eligibility", header: "ITC Eligibility", hint: "Inward Dropdown", width: 18, band: "inward", listCol: "I" },
  { key: "itc_reversal_classification", header: "ITC Reversal (Table 4B)", hint: "Rule 38/42/43 vs 17(5)", width: 22, band: "inward", listCol: "J" },
  { key: "section_17_5_applicable", header: "Sec 17(5) Blocked?", hint: "Inward Dropdown", width: 18, band: "inward", listCol: "K" },
  { key: "itc_restriction_reference", header: "ITC Restriction Reference", hint: "Law note / sub-clause", width: 26, band: "inward" },

  { key: "effective_from", header: "Effective From (YYYY-MM-DD) *", hint: "Required", width: 24, required: true, band: "dates" },
  { key: "effective_to", header: "Effective To (YYYY-MM-DD)", hint: "Optional", width: 22, band: "dates" },
  { key: "cgst_act_section", header: "CGST Act Section", hint: "e.g. Sec 9(3)", width: 18, band: "dates" },
  { key: "notification_number", header: "Notification No.", hint: "e.g. 13/2017-CT(R)", width: 20, band: "dates" },
  { key: "description", header: "Description / Remarks", hint: "Optional notes", width: 32, band: "dates" }
];

const BAND_HEADER_FILL = {
  identity: "FFDCEBFA",
  hsn: "FFD9F0EE",
  rates: "FFDCFCE7",
  outward: "FFDBEAFE",
  inward: "FFFEF3C7",
  dates: "FFEDE9FE"
};

const THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFB8C7D8" } },
  left: { style: "thin", color: { argb: "FFB8C7D8" } },
  bottom: { style: "thin", color: { argb: "FFB8C7D8" } },
  right: { style: "thin", color: { argb: "FFB8C7D8" } }
};

function cellToString(val) {
  if (val === null || val === undefined) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "object") {
    if (Array.isArray(val.richText)) return val.richText.map(p => p.text || "").join("").trim();
    if (val.result !== undefined && val.result !== null) return cellToString(val.result);
    if (val.text !== undefined && val.text !== null) return String(val.text).trim();
  }
  return String(val).trim();
}

function normalizeDate(raw) {
  const s = cellToString(raw);
  if (!s) return "";
  if (gstEngine.isIsoDate(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return gstEngine.isIsoDate(iso) ? iso : "";
  }
  return "";
}

function parseNum(raw) {
  const s = cellToString(raw).replace(/[%,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function sanitizeExcelText(v) {
  const s = String(v ?? "");
  // Guard against spreadsheet formula injection when exporting user-supplied text
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function normKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

async function buildGstTemplateWorkbook({ mode = "template", rows = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  wb.created = new Date();

  const metaSheet = wb.addWorksheet("_GST_META", { state: "veryHidden" });
  metaSheet.addRow(["module", "GST-001"]);
  metaSheet.addRow(["schema_version", "2.0"]);
  metaSheet.addRow(["mode", mode]);
  metaSheet.addRow(["generated_at", new Date().toISOString()]);

  const lookupLists = {
    A: ["OUTWARD", "INWARD"],
    B: gstEngine.ALL_NATURE_OF_SUPPLY_CODES,
    C: gstEngine.SUPPLY_NATURES,
    D: gstEngine.POS_TREATMENTS,
    E: gstEngine.ZERO_RATED_CODES,
    F: gstEngine.EXPORT_SEZ_CODES,
    G: gstEngine.RCM_OPTIONS,
    H: gstEngine.ITC_AVAILABLE_CODES,
    I: gstEngine.ITC_OPTIONS,
    J: gstEngine.ITC_REVERSAL_CODES,
    K: gstEngine.SEC175_OPTIONS,
    L: ["ACTIVE", "INACTIVE"]
  };
  const lookupSheet = wb.addWorksheet("_LOOKUPS", { state: "veryHidden" });
  Object.entries(lookupLists).forEach(([col, vals]) => {
    vals.forEach((v, i) => {
      lookupSheet.getCell(`${col}${i + 1}`).value = v;
    });
  });

  const ws = wb.addWorksheet("GST Classifications", {
    views: [{ state: "frozen", ySplit: 3 }]
  });
  ws.columns = COLUMNS.map(c => ({ key: c.key, width: c.width }));

  // Row 1: Section bands
  const r1 = ws.getRow(1);
  r1.height = 24;
  BANDS.forEach(b => {
    ws.mergeCells(1, b.start, 1, b.end);
    const cell = ws.getCell(1, b.start);
    cell.value = b.label;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: b.fill } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  // Row 2: Column headers
  const r2 = ws.getRow(2);
  r2.height = 30;
  COLUMNS.forEach((c, idx) => {
    const cell = r2.getCell(idx + 1);
    cell.value = c.header;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND_HEADER_FILL[c.band] } };
    cell.font = { bold: true, color: { argb: "FF0F2942" }, size: 10, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Row 3: Hints
  const r3 = ws.getRow(3);
  r3.height = 18;
  COLUMNS.forEach((c, idx) => {
    const cell = r3.getCell(idx + 1);
    cell.value = c.hint || "";
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    cell.font = { italic: true, color: { argb: "FF64748B" }, size: 9, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = THIN_BORDER;
  });

  // Populate data rows on export
  if (mode !== "template" && Array.isArray(rows)) {
    rows.forEach((rec, i) => {
      const dr = ws.getRow(4 + i);
      COLUMNS.forEach((c, idx) => {
        let v = rec[c.key];
        if (c.key === "is_active") v = rec.is_active === false ? "INACTIVE" : "ACTIVE";
        else if (c.key === "effective_from" || c.key === "effective_to") v = gstEngine.toIsoDate(v);
        else if (c.numFmt) v = v === null || v === undefined || v === "" ? "" : Number(v);
        else v = sanitizeExcelText(v ?? "");
        const cell = dr.getCell(idx + 1);
        cell.value = v;
        if (c.numFmt && typeof v === "number") cell.numFmt = c.numFmt;
        cell.border = THIN_BORDER;
        cell.font = { size: 10, name: "Calibri", color: { argb: "FF16293D" } };
      });
    });
  }

  // Apply Excel dropdown validations for data entry rows (4..503)
  const maxValRow = Math.max(503, (rows.length || 0) + 100);
  COLUMNS.forEach((c, idx) => {
    if (!c.listCol) return;
    const colIdx = idx + 1;
    const listLen = lookupLists[c.listCol].length;
    const formula = `_LOOKUPS!$${c.listCol}$1:$${c.listCol}$${listLen}`;
    for (let r = 4; r <= maxValRow; r++) {
      ws.getCell(r, colIdx).dataValidation = {
        type: "list",
        allowBlank: !c.required,
        formulae: [formula],
        showErrorMessage: true,
        errorTitle: "Invalid Selection",
        error: `Please choose a valid value from the dropdown for "${c.header}".`
      };
    }
  });

  // Instructions sheet
  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ width: 32 }, { width: 88 }];
  ins.addRow(["FIELD / RULE", "GUIDANCE"]).font = { bold: true };
  const notes = [
    ["Template Version", "GST-001 v2.0 (Outward & Inward separated; Tax Liability & Applicable Invoice Type removed)"],
    ["Header Row", "Do not modify Row 1-3 headers. Start entering records from Row 4."],
    ["OUTWARD Nature of Supply", gstEngine.OUTWARD_NATURE_OF_SUPPLY.map(x => `${x.code} = ${x.gstr3b} ${x.label}`).join(" | ")],
    ["INWARD Nature of Supply", gstEngine.INWARD_NATURE_OF_SUPPLY.map(x => `${x.code} = ${x.gstr3b} ${x.label}`).join(" | ")],
    ["No RCM in Outward", "Outward classifications cannot have Reverse Charge (RCM = YES). Keep RCM only in INWARD classifications."],
    ["ITC Available (Table 4A)", gstEngine.ITC_AVAILABLE_CLASSIFICATIONS.filter(x => x.code !== "NOT_APPLICABLE").map(x => `${x.code}: ${x.label}`).join(" | ")],
    ["ITC Reversal (Table 4B / 4D)", "RULE_38, RULE_42, RULE_43 are distinct from SECTION_17_5 blocked credit. Do not treat them as identical."],
    ["GST Rates (No Hardcoded Rates)", "CGST + SGST must equal GST Rate, and IGST must equal GST Rate. Effective From date is mandatory."],
    ["Duplicates", "Records matching an existing Classification ID or (Direction + Name + HSN/SAC) are flagged as duplicates during preview."]
  ];
  notes.forEach(([k, v]) => {
    const row = ins.addRow([k, v]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true };
  });

  return wb;
}

function normalizeHeaderMap(headerRow) {
  const aliasToKey = {
    classification_id_opt: "classification_code",
    classification_id: "classification_code",
    classification_code: "classification_code",
    code: "classification_code",
    classification_name: "classification_name",
    gst_classification_name: "classification_name",
    direction_outward_inward: "transaction_nature",
    transaction_nature: "transaction_nature",
    direction: "transaction_nature",
    nature_of_supply_gstr_3b: "nature_of_supply",
    nature_of_supply: "nature_of_supply",
    supply_nature_goods_services: "supply_nature",
    supply_nature: "supply_nature",
    status_active_inactive: "is_active",
    status: "is_active",
    is_active: "is_active",
    hsn_code_goods: "hsn_code",
    hsn_code: "hsn_code",
    hsn: "hsn_code",
    sac_code_services: "sac_code",
    sac_code: "sac_code",
    sac: "sac_code",
    gst_rate: "gst_rate",
    cgst_rate: "cgst_rate",
    sgst_rate: "sgst_rate",
    igst_rate: "igst_rate",
    cess_rate: "cess_rate",
    place_of_supply_rule: "place_of_supply_treatment",
    place_of_supply_treatment: "place_of_supply_treatment",
    zero_rated_classification: "zero_rated_classification",
    export_sez_classification: "export_sez_classification",
    reverse_charge_rcm: "rcm_applicable",
    rcm_applicable: "rcm_applicable",
    rcm: "rcm_applicable",
    itc_available_table_4a: "itc_available_classification",
    itc_available_classification: "itc_available_classification",
    itc_eligibility: "itc_eligibility",
    itc_reversal_table_4b: "itc_reversal_classification",
    itc_reversal_classification: "itc_reversal_classification",
    sec_17_5_blocked: "section_17_5_applicable",
    section_17_5_applicable: "section_17_5_applicable",
    itc_restriction_reference: "itc_restriction_reference",
    effective_from_yyyy_mm_dd: "effective_from",
    effective_from: "effective_from",
    effective_to_yyyy_mm_dd: "effective_to",
    effective_to: "effective_to",
    cgst_act_section: "cgst_act_section",
    notification_no: "notification_number",
    notification_number: "notification_number",
    description_remarks: "description",
    description: "description"
  };

  const colToKey = new Map();
  headerRow.eachCell({ includeEmpty: false }, (cell, colNum) => {
    const k = normKey(cellToString(cell.value));
    if (aliasToKey[k]) colToKey.set(colNum, aliasToKey[k]);
  });
  return colToKey;
}

async function parseGstWorkbook(buffer, existingRows = []) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  // Locate target sheet safely
  const ws = wb.getWorksheet("GST Classifications")
    || wb.worksheets.find(s => !s.name.startsWith("_") && !/instruction/i.test(s.name));
  if (!ws) {
    throw Object.assign(new Error("Excel file does not contain a 'GST Classifications' worksheet."), { statusCode: 400 });
  }

  // Verify meta if present (case-insensitive)
  const metaWs = wb.worksheets.find(s => s.name.toLowerCase() === "_gst_meta");
  if (metaWs) {
    const modVal = cellToString(metaWs.getCell("B1").value).toUpperCase();
    if (modVal && modVal !== "GST-001") {
      throw Object.assign(new Error(`Wrong Excel template uploaded (detected "${modVal}", expected "GST-001").`), { statusCode: 400 });
    }
  }

  // Detect header row (Row 2 in official template, fallback to Row 1)
  let headerRowIdx = 2;
  let colMap = normalizeHeaderMap(ws.getRow(2));
  if (colMap.size < 4) {
    const tryR1 = normalizeHeaderMap(ws.getRow(1));
    if (tryR1.size >= 4) {
      headerRowIdx = 1;
      colMap = tryR1;
    }
  }
  if (colMap.size < 4) {
    throw Object.assign(new Error("Could not recognize GST-001 column headers. Download and use the Standard Excel Template."), { statusCode: 400 });
  }

  const startRow = headerRowIdx === 2 ? 4 : 2;
  const existingCodeSet = new Set(existingRows.map(r => String(r.classification_code || "").trim().toUpperCase()).filter(Boolean));
  const existingSigSet = new Set(existingRows.map(r => `${String(r.transaction_nature || "").toUpperCase()}|${String(r.classification_name || "").trim().toLowerCase()}|${String(r.hsn_code || "").trim().toUpperCase()}|${String(r.sac_code || "").trim().toUpperCase()}`));
  const seenInFile = new Set();

  const rows = [];
  const validRows = [];
  const invalidRows = [];
  const duplicateRows = [];

  for (let rIdx = startRow; rIdx <= ws.rowCount; rIdx++) {
    const excelRow = ws.getRow(rIdx);
    const raw = {};
    let hasValue = false;
    colMap.forEach((key, colNum) => {
      const val = excelRow.getCell(colNum).value;
      const str = cellToString(val);
      if (str !== "") hasValue = true;
      raw[key] = val;
    });
    if (!hasValue) continue;
    if (rows.length >= MAX_IMPORT_ROWS) {
      throw Object.assign(new Error(`Maximum ${MAX_IMPORT_ROWS} rows allowed per Excel import.`), { statusCode: 400 });
    }

    const errors = [];
    const code = cellToString(raw.classification_code).toUpperCase();
    const name = cellToString(raw.classification_name).slice(0, 180);
    const dir = cellToString(raw.transaction_nature).toUpperCase();
    const nos = cellToString(raw.nature_of_supply).toUpperCase();
    const supplyNature = cellToString(raw.supply_nature).toUpperCase();
    const hsn = cellToString(raw.hsn_code).toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 20);
    const sac = cellToString(raw.sac_code).toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 20);
    const statusRaw = cellToString(raw.is_active).toUpperCase() || "ACTIVE";
    const isActive = statusRaw !== "INACTIVE" && statusRaw !== "NO" && statusRaw !== "FALSE";

    if (!name) errors.push("Classification Name is required.");
    if (!["OUTWARD", "INWARD"].includes(dir)) errors.push(`Direction must be OUTWARD or INWARD (got "${dir || "blank"}").`);
    if (!gstEngine.SUPPLY_NATURES.includes(supplyNature)) errors.push(`Supply Nature must be GOODS or SERVICES (got "${supplyNature || "blank"}").`);

    if (dir === "OUTWARD" && !gstEngine.OUTWARD_NATURE_CODES.includes(nos)) {
      errors.push(`Invalid Outward Nature of Supply "${nos || "blank"}". Allowed: ${gstEngine.OUTWARD_NATURE_CODES.join(", ")}.`);
    }
    if (dir === "INWARD" && !gstEngine.INWARD_NATURE_CODES.includes(nos)) {
      errors.push(`Invalid Inward Nature of Supply "${nos || "blank"}". Allowed: ${gstEngine.INWARD_NATURE_CODES.join(", ")}.`);
    }

    const gstTreatment = gstEngine.inferTreatmentFromNature(nos, "TAXABLE");
    if (supplyNature === "GOODS" && !hsn && (gstTreatment === "TAXABLE" || gstTreatment === "ZERO_RATED")) {
      errors.push("HSN Code is required for taxable/zero-rated Goods.");
    }
    if (supplyNature === "SERVICES" && !sac && (gstTreatment === "TAXABLE" || gstTreatment === "ZERO_RATED")) {
      errors.push("SAC Code is required for taxable/zero-rated Services.");
    }

    const effFrom = normalizeDate(raw.effective_from);
    const effTo = normalizeDate(raw.effective_to);
    if (!effFrom) errors.push("Effective From date is required (YYYY-MM-DD).");
    if (cellToString(raw.effective_to) && !effTo) errors.push("Effective To date must be YYYY-MM-DD.");
    if (effFrom && effTo && effTo < effFrom) errors.push("Effective To cannot be earlier than Effective From.");

    const isZero = gstTreatment === "EXEMPT" || gstTreatment === "NIL_RATED" || gstTreatment === "NON_GST";
    const gstRateRaw = parseNum(raw.gst_rate);
    let gstRate = isZero ? 0 : gstRateRaw;
    if (!isZero && (gstRate === null || Number.isNaN(gstRate))) {
      errors.push("GST Rate (%) is required for taxable / zero-rated classifications.");
    }
    if (gstRate !== null && !Number.isNaN(gstRate) && (gstRate < 0 || gstRate > 100)) {
      errors.push("GST Rate (%) must be between 0 and 100.");
    }
    const gNum = Number.isFinite(gstRate) ? gstEngine.round3(gstRate) : 0;
    const cgstRaw = parseNum(raw.cgst_rate);
    const sgstRaw = parseNum(raw.sgst_rate);
    const igstRaw = parseNum(raw.igst_rate);
    const cessRaw = parseNum(raw.cess_rate);
    const cgst = cgstRaw === null ? gstEngine.round3(gNum / 2) : gstEngine.round3(cgstRaw);
    const sgst = sgstRaw === null ? gstEngine.round3(gNum / 2) : gstEngine.round3(sgstRaw);
    const igst = igstRaw === null ? gNum : gstEngine.round3(igstRaw);
    const cess = cessRaw === null ? 0 : gstEngine.round3(cessRaw);
    if (!Number.isFinite(cgst) || !Number.isFinite(sgst) || !Number.isFinite(igst) || !Number.isFinite(cess)) {
      errors.push("CGST / SGST / IGST / Cess rates must be valid numbers.");
    } else if (Math.abs((cgst + sgst) - gNum) > 0.01) {
      errors.push(`CGST (${cgst}%) + SGST (${sgst}%) must equal GST Rate (${gNum}%).`);
    } else if (Math.abs(igst - gNum) > 0.01) {
      errors.push(`IGST (${igst}%) must equal GST Rate (${gNum}%).`);
    }

    const posRule = cellToString(raw.place_of_supply_treatment).toUpperCase() || "LOCATION_OF_RECIPIENT";
    if (!gstEngine.POS_TREATMENTS.includes(posRule)) errors.push(`Invalid Place of Supply Rule "${posRule}".`);

    const zeroRated = dir === "OUTWARD"
      ? (cellToString(raw.zero_rated_classification).toUpperCase() || "NOT_APPLICABLE")
      : "NOT_APPLICABLE";
    if (!gstEngine.ZERO_RATED_CODES.includes(zeroRated)) errors.push(`Invalid Zero Rated Classification "${zeroRated}".`);

    const exportSez = dir === "OUTWARD"
      ? (cellToString(raw.export_sez_classification).toUpperCase() || "NOT_APPLICABLE")
      : "NOT_APPLICABLE";
    if (!gstEngine.EXPORT_SEZ_CODES.includes(exportSez)) errors.push(`Invalid Export/SEZ Classification "${exportSez}".`);

    const rcmRaw = cellToString(raw.rcm_applicable).toUpperCase() || "NO";
    if (dir === "OUTWARD" && rcmRaw === "YES") {
      errors.push("Reverse Charge (RCM) cannot be YES inside Outward Supply classification.");
    }
    const rcm = dir === "OUTWARD" ? "NO" : rcmRaw;
    if (!gstEngine.RCM_OPTIONS.includes(rcm)) errors.push(`Invalid RCM option "${rcm}".`);

    let itcAvail = dir === "OUTWARD"
      ? "NOT_APPLICABLE"
      : (cellToString(raw.itc_available_classification).toUpperCase() || (rcm === "YES" ? "INWARD_RCM" : "ALL_OTHER_ITC"));
    if (!gstEngine.ITC_AVAILABLE_CODES.includes(itcAvail)) errors.push(`Invalid ITC Available Classification "${itcAvail}".`);

    let sec175 = dir === "OUTWARD" ? "NO" : (cellToString(raw.section_17_5_applicable).toUpperCase() || "NO");
    if (!gstEngine.SEC175_OPTIONS.includes(sec175)) errors.push(`Invalid Sec 17(5) option "${sec175}".`);

    let itcRev = dir === "OUTWARD" ? "NONE" : (cellToString(raw.itc_reversal_classification).toUpperCase() || (sec175 === "YES" ? "SECTION_17_5" : "NONE"));
    if (!gstEngine.ITC_REVERSAL_CODES.includes(itcRev)) errors.push(`Invalid ITC Reversal Classification "${itcRev}".`);
    if (sec175 === "YES" && itcRev !== "SECTION_17_5") itcRev = "SECTION_17_5";

    let itcElig = dir === "OUTWARD"
      ? "NOT_APPLICABLE"
      : (cellToString(raw.itc_eligibility).toUpperCase() || (sec175 === "YES" ? "INELIGIBLE" : "ELIGIBLE"));
    if (dir === "INWARD" && !gstEngine.ITC_OPTIONS.includes(itcElig)) errors.push(`Invalid ITC Eligibility "${itcElig}".`);
    if (dir === "INWARD" && sec175 === "YES") itcElig = "INELIGIBLE";

    const sig = `${dir}|${name.toLowerCase()}|${hsn}|${sac}`;
    let status = errors.length ? "ERROR" : "VALID";
    let duplicateReason = "";
    if (status === "VALID") {
      if (code && existingCodeSet.has(code)) {
        status = "DUPLICATE";
        duplicateReason = `Classification ID "${code}" already exists.`;
      } else if (existingSigSet.has(sig)) {
        status = "DUPLICATE";
        duplicateReason = `Duplicate classification (${dir} · ${name} · ${hsn || sac || "no code"}).`;
      } else if (seenInFile.has(sig) || (code && seenInFile.has("CODE:" + code))) {
        status = "DUPLICATE";
        duplicateReason = "Duplicate row inside uploaded Excel file.";
      }
    }
    if (status === "VALID") {
      seenInFile.add(sig);
      if (code) seenInFile.add("CODE:" + code);
    }

    const parsed = {
      excelRow: rIdx,
      status,
      errors: duplicateReason ? [...errors, duplicateReason] : errors,
      data: {
        classification_code: code || "",
        classification_name: name,
        transaction_nature: dir,
        nature_of_supply: nos,
        supply_nature: supplyNature,
        gst_treatment: gstTreatment,
        hsn_code: hsn,
        sac_code: sac,
        gst_rate: gNum,
        cgst_rate: cgst,
        sgst_rate: sgst,
        igst_rate: igst,
        cess_rate: cess,
        place_of_supply_treatment: posRule,
        zero_rated_classification: zeroRated,
        export_sez_classification: exportSez,
        rcm_applicable: rcm,
        itc_available_classification: itcAvail,
        itc_eligibility: itcElig,
        itc_reversal_classification: itcRev,
        section_17_5_applicable: sec175,
        itc_restriction_reference: cellToString(raw.itc_restriction_reference).slice(0, 400),
        cgst_act_section: cellToString(raw.cgst_act_section).slice(0, 80),
        notification_number: cellToString(raw.notification_number).slice(0, 80),
        description: cellToString(raw.description).slice(0, 1000),
        effective_from: effFrom,
        effective_to: effTo || null,
        is_active: isActive,
        gstr3b_category: gstEngine.resolveGstr3bCategory({
          transactionNature: dir, natureOfSupply: nos, gstTreatment,
          rcmApplicable: rcm, itcAvailableClassification: itcAvail,
          itcReversalClassification: itcRev, section175Applicable: sec175
        })
      }
    };

    rows.push(parsed);
    if (status === "VALID") validRows.push(parsed);
    else if (status === "DUPLICATE") duplicateRows.push(parsed);
    else invalidRows.push(parsed);
  }

  return {
    rows,
    validRows,
    invalidRows,
    duplicateRows,
    summary: {
      total: rows.length,
      valid: validRows.length,
      invalid: invalidRows.length,
      duplicate: duplicateRows.length
    }
  };
}

module.exports = { buildGstTemplateWorkbook, parseGstWorkbook, COLUMNS };
