"use strict";

const crypto = require("crypto");
const ExcelJS = require("exceljs");
const {
  SPECIAL_HANDLING_TYPES,
  HAZMAT_TYPES,
  COMPLIANCE_ITEMS
} = require("./vhc-law-rules");

const SHEET_LOCK_PASS = "RAJA-VHC-SEC-2026";

function normalizeCatalog(catalogItems) {
  if (Array.isArray(catalogItems) && catalogItems.length) {
    return catalogItems.map(it => ({
      comp_code: it.comp_code || "",
      key: it.item_key || it.key,
      label: it.item_label || it.label,
      tier: it.tier || "GENERAL",
      hasType: Boolean(it.has_type || it.hasType || (it.item_key || it.key) === "insurance"),
      expense_gl_code: it.expense_gl_code || "",
      cost_center: it.cost_center || ""
    }));
  }
  return COMPLIANCE_ITEMS.map((it, i) => ({
    comp_code: "CMP-" + String(i + 1).padStart(4, "0"),
    key: it.key,
    label: it.label,
    tier: it.tier,
    hasType: Boolean(it.hasType),
    expense_gl_code: "",
    cost_center: ""
  }));
}

function buildComplianceColumns(catalogItems) {
  const catalog = normalizeCatalog(catalogItems);
  const cols = [
    { key: "vehicle_code", header: "Vehicle ID / Engine No *", hint: "Existing VHC-0001 or Engine No", width: 24, required: true },
    { key: "is_registered", header: "Registered? (YES/NO)", hint: "YES or NO", width: 18, list: ["YES", "NO"] },
    { key: "reg_no", header: "Registration No", hint: "e.g. MH12AB1234", width: 18 },
    { key: "reg_date", header: "Registration Date", hint: "YYYY-MM-DD", width: 16 },
    { key: "owner_name", header: "Registered Owner Name", hint: "Searchable/Addable", width: 24, optionType: "OWNER_NAME" },
    { key: "rto_authority", header: "Registering Authority (RTO)", hint: "Searchable/Addable", width: 24, optionType: "RTO_AUTHORITY" },
    { key: "has_hypothecation", header: "Hypothecation? (YES/NO)", hint: "YES or NO", width: 20, list: ["YES", "NO"] },
    { key: "insurance_type", header: "Insurance Type", hint: "3rd Party / Comprehensive", width: 22, optionType: "INSURANCE_TYPE" }
  ];
  for (const it of catalog) {
    const tag = `${it.comp_code ? it.comp_code + " " : ""}[${it.tier}]`;
    cols.push({
      key: `item__${it.key}__applicable`,
      header: `${tag} ${it.label} (YES/NO)`,
      hint: `${it.tier} · YES / NO`,
      width: 24,
      list: ["YES", "NO"]
    });
    cols.push({
      key: `item__${it.key}__from_date`,
      header: `${tag} ${it.label} From Date`,
      hint: "YYYY-MM-DD",
      width: 18
    });
    cols.push({
      key: `item__${it.key}__valid_upto`,
      header: `${tag} ${it.label} To Date`,
      hint: "YYYY-MM-DD",
      width: 18
    });
    cols.push({
      key: `item__${it.key}__expense_gl_code`,
      header: `${tag} ${it.label} Expense GL ID`,
      hint: "Expense Ledger Code",
      width: 20,
      optionType: "EXPENSE_GL"
    });
    cols.push({
      key: `item__${it.key}__cost_center`,
      header: `${tag} ${it.label} Costing ID`,
      hint: "Cost Center / Ledger",
      width: 20,
      optionType: "COST_CENTER"
    });
  }
  return cols;
}

const STATIC_SCHEMAS = {
  basic: {
    tcode: "VHC-01",
    title: "VHC-01 · VEHICLE BASIC DETAILS (SECURED TEMPLATE)",
    sheetName: "VHC-01 Basic",
    color: "FF15803D",
    columns: [
      { key: "vehicle_code", header: "Vehicle ID (Blank=Auto)", hint: "Leave blank for new AUTO ID", width: 20 },
      { key: "is_owned", header: "Own Vehicle? (YES/NO) *", hint: "YES or NO", width: 20, required: true, list: ["YES", "NO"] },
      { key: "engine_no", header: "Engine No *", hint: "Mandatory, unique", width: 22, required: true },
      { key: "chassis_no", header: "Chassis No *", hint: "Mandatory, unique", width: 22, required: true },
      { key: "manufacturing_year", header: "Mfg Year (YYYY)", hint: "1950–2035", width: 14 },
      { key: "manufacturer", header: "Manufacturing Company", hint: "Searchable/Addable", width: 22, optionType: "MANUFACTURER" },
      { key: "variant_model", header: "Variant / Model", hint: "Searchable/Addable", width: 22, optionType: "MODEL" },
      { key: "axles", header: "Axle Count", hint: "Whole number", width: 12 },
      { key: "num_wheels", header: "No. of Wheels", hint: "Whole number", width: 14 },
      { key: "num_tyres", header: "No. of Tyres", hint: "Whole number", width: 13 },
      { key: "vehicle_class", header: "Vehicle Class", hint: "LMV / MGV / HGV / LGV", width: 26, optionType: "VEHICLE_CLASS" },
      { key: "fuel_type", header: "Fuel Type", hint: "Diesel / CNG / EV...", width: 16, optionType: "FUEL_TYPE" },
      { key: "emission_norm", header: "Emission Norm", hint: "BS III / IV / VI", width: 15, optionType: "EMISSION_NORM" },
      { key: "gps_installed", header: "GPS Installed? (YES/NO)", hint: "YES or NO", width: 18, list: ["YES", "NO"] },
      { key: "agreement_type", header: "Agreement Type (If Not Own)", hint: "Only when Own=NO", width: 26, optionType: "AGREEMENT_TYPE" },
      { key: "agreement_no", header: "Agreement No (If Not Own)", hint: "Only when Own=NO", width: 22 },
      { key: "agreement_date", header: "Agreement Date (YYYY-MM-DD)", hint: "YYYY-MM-DD", width: 22 }
    ]
  },
  body: {
    tcode: "VHC-01",
    title: "VHC-01 · VEHICLE BODY DETAILS & GOODS TIER (SECURED TEMPLATE)",
    sheetName: "VHC-01 Body",
    color: "FF166534",
    columns: [
      { key: "vehicle_code", header: "Vehicle ID / Engine No *", hint: "Existing VHC-0001 or Engine No", width: 24, required: true },
      { key: "goods_classification", header: "Goods Tier *", hint: "GENERAL / SPECIAL / HAZARDOUS", width: 22, required: true, list: ["GENERAL", "SPECIAL", "HAZARDOUS"] },
      { key: "special_handling_types", header: "Special Handling Sub-Types", hint: "Comma-separated (if SPECIAL)", width: 32 },
      { key: "special_body_notes", header: "Special Body Notes", hint: "Insulation / SS lining notes", width: 28 },
      { key: "hazmat_types", header: "Hazardous Classes", hint: "Comma-separated (if HAZARDOUS)", width: 32 },
      { key: "hazard_un_ref", header: "Hazard / UN Class Ref", hint: "e.g. UN 1203 / Class 3", width: 22 },
      { key: "safety_body_features", header: "Safety Body Features", hint: "Spark arrestor, earthing, etc.", width: 28 },
      { key: "body_type", header: "Body Type", hint: "Open / Closed / Tanker / Reefer", width: 24, optionType: "BODY_TYPE" },
      { key: "body_builder", header: "Body Builder / Fabricator", hint: "Searchable/Addable", width: 24, optionType: "BODY_BUILDER" },
      { key: "body_ident_no", header: "Body Identification No", hint: "Body serial / cert ID", width: 20 },
      { key: "body_mfg_year", header: "Body Mfg Year (YYYY)", hint: "1950–2035", width: 16 },
      { key: "body_material", header: "Body Material", hint: "Steel / SS 304 / Aluminium", width: 22, optionType: "BODY_MATERIAL" },
      { key: "body_length", header: "Body Length", hint: "Decimal number", width: 13 },
      { key: "body_width", header: "Body Width", hint: "Decimal number", width: 13 },
      { key: "body_height", header: "Body Height", hint: "Decimal number", width: 13 },
      { key: "body_capacity", header: "Body Capacity", hint: "Decimal number", width: 14 },
      { key: "capacity_unit", header: "Capacity Unit", hint: "CFT / CBM / KL / MT", width: 15, optionType: "CAPACITY_UNIT" }
    ]
  },
  maintenance: {
    tcode: "VHC-03",
    title: "VHC-03 · VEHICLE MAINTENANCE MASTER (SECURED TEMPLATE)",
    sheetName: "VHC-03 Maintenance",
    color: "FFB45309",
    columns: [
      { key: "vehicle_code", header: "Vehicle ID / Engine No *", hint: "Existing VHC-0001 or Engine No", width: 24, required: true },
      { key: "notes", header: "Maintenance Notes / Schedule", hint: "Free text remarks", width: 60 }
    ]
  },
  accounting: {
    tcode: "VHC-04",
    title: "VHC-04 · VEHICLE ACCOUNTING (CHASSIS + BODY + LOAN + DEP.)",
    sheetName: "VHC-04 Accounting",
    color: "FF6D28D9",
    columns: [
      { key: "vehicle_code", header: "Vehicle ID / Engine No *", hint: "Existing VHC-0001 or Engine No", width: 24, required: true },
      { key: "po_no", header: "Chassis PO No", hint: "PO ref", width: 16 },
      { key: "po_date", header: "Chassis PO Date", hint: "YYYY-MM-DD", width: 16 },
      { key: "quotation_no", header: "Chassis Quotation No", hint: "Reference", width: 18 },
      { key: "quotation_date", header: "Chassis Quotation Date", hint: "YYYY-MM-DD", width: 16 },
      { key: "invoice_no", header: "Chassis Invoice No", hint: "Tax invoice ref", width: 18 },
      { key: "invoice_date", header: "Chassis Invoice Date", hint: "YYYY-MM-DD", width: 18 },
      { key: "dealer_party_code", header: "Chassis Supplier Code", hint: "Party Master PRT-xxxx", width: 20 },
      { key: "dealer_name", header: "Chassis Supplier Name", hint: "Legal / trade name", width: 24 },
      { key: "asset_cost", header: "Chassis Basic Cost (INR)", hint: "Numeric", width: 18 },
      { key: "chassis_gst_cap", header: "Chassis GST/Cap Tax (INR)", hint: "Non-creditable tax", width: 18 },
      { key: "other_cap_cost", header: "Other Cap. Cost (INR)", hint: "Freight/RTO/Reg", width: 18 },
      { key: "body_label", header: "Active Body Desc", hint: "e.g. Reefer 20ft", width: 20 },
      { key: "body_po_no", header: "Body PO No", hint: "PO ref", width: 15 },
      { key: "body_po_date", header: "Body PO Date", hint: "YYYY-MM-DD", width: 15 },
      { key: "body_invoice_no", header: "Body Invoice No", hint: "Tax invoice ref", width: 17 },
      { key: "body_invoice_date", header: "Body Invoice Date", hint: "YYYY-MM-DD", width: 16 },
      { key: "body_dealer_name", header: "Body Supplier Name", hint: "Fabricator name", width: 22 },
      { key: "body_cost", header: "Active Body Cost (INR)", hint: "Numeric", width: 17 },
      { key: "body_life", header: "Body Useful Life (Yrs)", hint: "Default 8", width: 16 },
      { key: "acct_classification", header: "Accounting Asset Class", hint: "Searchable/Addable", width: 26, optionType: "ACCT_CLASSIFICATION" },
      { key: "it_classification", header: "Income Tax Asset Class", hint: "Searchable/Addable", width: 26, optionType: "IT_CLASSIFICATION" },
      { key: "asset_nature", header: "Asset Nature", hint: "Owned / Leased / Attached", width: 20, optionType: "ASSET_NATURE" },
      { key: "put_to_use_date", header: "Put-to-Use Date", hint: "YYYY-MM-DD", width: 16 },
      { key: "salvage_value", header: "Chassis Salvage (INR)", hint: "Blank = 5% auto", width: 17 },
      { key: "asset_gl_code", header: "Asset GL / Ledger Code", hint: "Balance Sheet GL", width: 20, optionType: "ASSET_GL" },
      { key: "cost_center", header: "Cost Center / Ledger", hint: "Fleet / Branch / Dept", width: 20, optionType: "COST_CENTER" },
      { key: "has_hypothecation", header: "Hypothecation / Loan? (YES/NO)", hint: "YES or NO", width: 22, list: ["YES", "NO"] },
      { key: "lender_name", header: "Lender / Financier Name", hint: "Bank / NBFC", width: 22 },
      { key: "loan_agreement_no", header: "Loan Agreement No", hint: "Reference", width: 18 },
      { key: "loan_agreement_date", header: "Loan Agreement Date", hint: "YYYY-MM-DD", width: 17 },
      { key: "loan_account_ref", header: "Loan Account Ref", hint: "Future loan link", width: 18 },
      { key: "loan_amount", header: "Loan Amount (INR)", hint: "Numeric", width: 16 },
      { key: "loan_interest_rate", header: "Loan Interest (% p.a.)", hint: "For EMI calc", width: 17 },
      { key: "loan_tenure_months", header: "Loan Tenure (Months)", hint: "e.g. 60", width: 17 },
      { key: "dep_method", header: "Depreciation Method", hint: "SLM or WDV", width: 17, list: ["SLM", "WDV"] },
      { key: "useful_life_years", header: "Useful Life (Years)", hint: "Default 8 for trucks", width: 16 },
      { key: "companies_act_dep_rate", header: "Co. Act Dep. Rate (%)", hint: "Blank = auto calc", width: 18 },
      { key: "it_dep_rate", header: "Income Tax Dep. Rate (%)", hint: "30 / 15 / 40", width: 19 },
      { key: "notes", header: "Accounting Notes", hint: "Remarks", width: 30 }
    ]
  }
};

function getSchema(moduleKey, catalogItems = null) {
  if (moduleKey === "compliance") {
    return {
      tcode: "VHC-02",
      title: "VHC-02 · VEHICLE COMPLIANCE MASTER (WITH TIER, GL, COSTING & FROM/TO DATES)",
      sheetName: "VHC-02 Compliance",
      color: "FF1D4ED8",
      columns: buildComplianceColumns(catalogItems)
    };
  }
  return STATIC_SCHEMAS[moduleKey] || null;
}

const EXCEL_SCHEMAS = new Proxy(STATIC_SCHEMAS, {
  get(target, prop) {
    if (prop === "compliance") return getSchema("compliance");
    return target[prop];
  }
});

function computeHeaderSig(moduleKey, schema) {
  const payload = `${moduleKey}|${schema.tcode}|${schema.columns.map(c => c.header).join("||")}`;
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

function addFormattedSheet(wb, moduleKey, schema, rows = [], options = {}, opts = {}) {
  const ws = wb.addWorksheet(schema.sheetName, {
    views: [{ state: "frozen", ySplit: 3, xSplit: 1 }]
  });
  const colCount = schema.columns.length;

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = schema.title;
  titleCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: schema.color } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  titleCell.protection = { locked: true };
  ws.getRow(1).height = 24;

  ws.getRow(2).height = 18;
  schema.columns.forEach((col, i) => {
    const cell = ws.getCell(2, i + 1);
    cell.value = col.hint || "";
    cell.font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF475569" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FF94A3B8" } }
    };
    cell.protection = { locked: true };
  });

  ws.getRow(3).height = 30;
  schema.columns.forEach((col, i) => {
    ws.getColumn(i + 1).width = col.width || 18;
    const cell = ws.getCell(3, i + 1);
    cell.value = col.header;
    cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: "FFFFFFFF" } };
    const isSpec = String(col.header).includes("[SPECIAL]");
    const isHaz = String(col.header).includes("[HAZARDOUS]");
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: col.required ? "FF0F172A" : isHaz ? "FF991B1B" : isSpec ? "FF92400E" : "FF334155" }
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "medium", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF475569" } },
      right: { style: "thin", color: { argb: "FF475569" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } }
    };
    cell.protection = { locked: true };
  });

  const startRow = 4;
  rows.forEach((r, idx) => {
    const excelRow = ws.getRow(startRow + idx);
    schema.columns.forEach((col, ci) => {
      const cell = excelRow.getCell(ci + 1);
      const val = r[col.key];
      cell.value = (val === undefined || val === null) ? "" : val;
      cell.font = { name: "Calibri", size: 10, color: { argb: "FF0F172A" } };
      cell.fill = idx % 2 === 1
        ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } }
        : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      cell.border = {
        top: { style: "hair", color: { argb: "FFCBD5E1" } },
        bottom: { style: "hair", color: { argb: "FFCBD5E1" } },
        left: { style: "hair", color: { argb: "FFCBD5E1" } },
        right: { style: "hair", color: { argb: "FFCBD5E1" } }
      };
      cell.protection = { locked: false };
    });
  });

  const isWide = colCount > 45;
  const totalEntryRows = isWide
    ? Math.max(60, rows.length + 20)
    : Math.max(100, rows.length + 30);

  let lookupWs = wb.getWorksheet("_LISTS");
  if (!lookupWs) {
    lookupWs = wb.addWorksheet("_LISTS");
    lookupWs.state = "veryHidden";
  }
  const cacheCols = new Map();
  let nextLookupCol = (lookupWs.columnCount || 0) + 1;

  schema.columns.forEach((col, ci) => {
    const colLetter = ws.getColumn(ci + 1).letter;
    let cacheKey = null;
    let vals = null;
    if (Array.isArray(col.list) && col.list.length) {
      vals = col.list;
      cacheKey = "LIST:" + vals.join("|");
    } else if (col.optionType && Array.isArray(options[col.optionType]) && options[col.optionType].length) {
      vals = options[col.optionType]
        .map(o => (typeof o === "string" ? o : (o && o.option_value != null ? String(o.option_value) : "")))
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 120);
      cacheKey = "OPT:" + col.optionType;
    }
    if (!vals || !vals.length) return;

    let formula = cacheCols.get(cacheKey);
    if (!formula) {
      const listLetter = lookupWs.getColumn(nextLookupCol).letter;
      vals.forEach((v, vi) => { lookupWs.getCell(vi + 1, nextLookupCol).value = v; });
      nextLookupCol++;
      formula = `'_LISTS'!$${listLetter}$1:$${listLetter}$${vals.length}`;
      cacheCols.set(cacheKey, formula);
    }
    const endRow = startRow + totalEntryRows - 1;
    const rule = {
      type: "list",
      allowBlank: !col.required,
      formulae: [formula],
      showErrorMessage: !col.optionType,
      errorTitle: col.optionType ? "Custom value allowed" : "Invalid Selection",
      error: col.optionType ? "Select from list or type a new value." : `Please select one of: ${vals.join(", ")}`
    };
    if (ws.dataValidations && typeof ws.dataValidations.add === "function") {
      ws.dataValidations.add(`${colLetter}${startRow}:${colLetter}${endRow}`, rule);
    } else {
      for (let r = startRow; r <= endRow; r++) {
        ws.getCell(`${colLetter}${r}`).dataValidation = rule;
      }
    }
  });

  if (opts.protect !== false) {
    // Unlock entry rows without forcing massive per-cell XML bloat on very wide compliance sheets
    const unlockRows = isWide ? Math.max(rows.length + 10, 25) : totalEntryRows;
    for (let r = startRow + rows.length; r < startRow + unlockRows; r++) {
      const rowObj = ws.getRow(r);
      for (let c = 1; c <= colCount; c++) {
        rowObj.getCell(c).protection = { locked: false };
      }
    }
    ws.protect(SHEET_LOCK_PASS, {
      selectLockedCells: true,
      selectUnlockedCells: true,
      formatColumns: true,
      formatRows: true,
      insertRows: true,
      deleteRows: false,
      sort: true,
      autoFilter: true
    });
  }

  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: colCount } };
  return ws;
}

function addInstructionsSheet(wb, moduleKey, schema) {
  const ws = wb.addWorksheet("INSTRUCTIONS");
  ws.columns = [{ width: 28 }, { width: 82 }];
  const addLine = (a, b, bold = false, bg = null) => {
    const row = ws.addRow([a, b]);
    row.getCell(1).font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    row.getCell(2).font = { bold, size: 10, color: { argb: "FF334155" } };
    if (bg) {
      row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
      row.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    }
    row.getCell(2).alignment = { wrapText: true };
  };
  addLine("RAJA ERP MODULE", `${schema.tcode} — ${schema.sheetName}`, true, "FFDCFCE7");
  addLine("SECURED HEADERS", "Row 3 column headers are LOCKED & SHA-256 verified. DO NOT rename, delete, or reorder Row 3 columns.");
  addLine("DATE FORMAT", "Enter dates strictly as YYYY-MM-DD (example: 2026-04-15).");
  addLine("YES / NO FIELDS", "Use exact YES or NO values (dropdown provided in unlocked cells).");
  addLine("SEARCHABLE / ADDABLE", "Owner Name, RTO, Manufacturer, Model, Body Type, Asset GL, Expense GL & Cost Center allow new custom values — ERP auto-saves them on import.");
  if (moduleKey === "body") {
    addLine("GOODS TIERS", "GENERAL | SPECIAL | HAZARDOUS — drives statutory Body specs & VHC-02 rows.");
    addLine("SPECIAL HANDLING", SPECIAL_HANDLING_TYPES.join(", "));
    addLine("HAZARDOUS CLASSES", HAZMAT_TYPES.join(", "));
  }
  if (moduleKey === "compliance") {
    addLine("COLOR CODING", "Dark Slate = General/Common | Amber = Special Handling | Red = Hazardous / Dangerous Goods.");
    addLine("CUSTOM ITEMS", "Add custom compliance items (with CMP-xxxx ID & GL/Costing link) in VHC-02 first, then re-download this template.");
  }
  if (moduleKey === "accounting") {
    addLine("CHASSIS & BODY SPLIT", "Enter Chassis/Vehicle acquisition and Active Body acquisition separately so Body can be replaced later independently.");
    addLine("COMPANIES ACT DEP.", "Leave Salvage blank for 5% auto-default. Leave Co. Act Rate blank for Schedule II SLM/WDV auto-calc.");
  }
  ws.protect(SHEET_LOCK_PASS, { selectLockedCells: true, selectUnlockedCells: true });
}

function addMetaSheet(wb, moduleKey, schema) {
  const meta = wb.addWorksheet("_VHC_META");
  meta.state = "veryHidden";
  meta.getCell("A1").value = "module";
  meta.getCell("B1").value = moduleKey;
  meta.getCell("A2").value = "tcode";
  meta.getCell("B2").value = schema.tcode;
  meta.getCell("A3").value = "sig";
  meta.getCell("B3").value = computeHeaderSig(moduleKey, schema);
  meta.getCell("A4").value = "generated_at";
  meta.getCell("B4").value = new Date().toISOString();
}

async function buildTemplateWorkbook(moduleKey, options = {}, catalogItems = null) {
  const targetMod = String(moduleKey || "").trim().toLowerCase();
  const schema = getSchema(targetMod, catalogItems);
  if (!schema) throw Object.assign(new Error("Invalid Excel template module."), { statusCode: 400 });
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.created = new Date();
  addFormattedSheet(wb, targetMod, schema, [], options, { protect: true });
  addInstructionsSheet(wb, targetMod, schema);
  addMetaSheet(wb, targetMod, schema);
  return await wb.xlsx.writeBuffer();
}

async function buildExportWorkbook(moduleKey, rowsByModule, options = {}, catalogItems = null) {
  const targetMod = String(moduleKey || "").trim().toLowerCase();
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.created = new Date();

  if (targetMod === "master") {
    const summaryRows = rowsByModule.master || [];
    const sumWs = wb.addWorksheet("Master Summary", { views: [{ state: "frozen", ySplit: 3, xSplit: 1 }] });
    const sumHeaders = [
      { key: "vehicle_code", header: "Vehicle ID", width: 14 },
      { key: "completion_pct", header: "Completion %", width: 14 },
      { key: "is_owned", header: "Own?", width: 10 },
      { key: "engine_no", header: "Engine No", width: 18 },
      { key: "chassis_no", header: "Chassis No", width: 18 },
      { key: "manufacturer", header: "Manufacturer", width: 18 },
      { key: "variant_model", header: "Model", width: 18 },
      { key: "goods_tier", header: "Goods Tier", width: 14 },
      { key: "body_type", header: "Body Type", width: 22 },
      { key: "reg_no", header: "Reg No", width: 16 },
      { key: "owner_name", header: "Owner Name", width: 22 },
      { key: "rto_authority", header: "RTO", width: 18 },
      { key: "has_hypothecation", header: "Loan/Hyp?", width: 12 },
      { key: "po_no", header: "Chassis PO No", width: 16 },
      { key: "invoice_no", header: "Chassis Inv No", width: 18 },
      { key: "dealer_name", header: "Chassis Supplier", width: 22 },
      { key: "asset_cost", header: "Chassis Cost (INR)", width: 17 },
      { key: "body_cost", header: "Active Body Cost (INR)", width: 18 },
      { key: "total_cap_cost", header: "Total Cap. Cost (INR)", width: 18 },
      { key: "dep_method", header: "Dep Method", width: 12 },
      { key: "companies_act_dep_rate", header: "Co. Act %", width: 12 },
      { key: "it_dep_rate", header: "IT %", width: 10 },
      { key: "attachment_count", header: "Attachments", width: 13 }
    ];
    sumWs.mergeCells(1, 1, 1, sumHeaders.length);
    const t = sumWs.getCell(1, 1);
    t.value = "RAJA ERP · VHC-REG · UNIFIED VEHICLE MASTER REGISTER (VHC-01 TO VHC-04)";
    t.font = { size: 12, bold: true, color: { argb: "FFFFFFFF" } };
    t.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    sumWs.getRow(1).height = 24;
    sumWs.getRow(2).height = 16;
    sumWs.getRow(3).height = 24;
    sumHeaders.forEach((h, i) => {
      sumWs.getColumn(i + 1).width = h.width;
      const c = sumWs.getCell(3, i + 1);
      c.value = h.header;
      c.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
      c.alignment = { vertical: "middle", horizontal: "center" };
      c.protection = { locked: true };
    });
    summaryRows.forEach((r, ri) => {
      sumHeaders.forEach((h, ci) => {
        const cell = sumWs.getCell(4 + ri, ci + 1);
        const v = r[h.key];
        cell.value = (v === undefined || v === null) ? "" : v;
        cell.font = { size: 10 };
        cell.fill = ri % 2 === 1 ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } } : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
        cell.border = { bottom: { style: "hair", color: { argb: "FFCBD5E1" } }, right: { style: "hair", color: { argb: "FFCBD5E1" } } };
      });
    });
    sumWs.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: sumHeaders.length } };
    sumWs.protect(SHEET_LOCK_PASS, { selectLockedCells: true, selectUnlockedCells: true, autoFilter: true, sort: true });

    for (const mk of ["basic", "body", "compliance", "maintenance", "accounting"]) {
      addFormattedSheet(wb, mk, getSchema(mk, catalogItems), rowsByModule[mk] || [], options, { protect: true });
    }
    return await wb.xlsx.writeBuffer();
  }

  const schema = getSchema(targetMod, catalogItems);
  if (!schema) throw Object.assign(new Error("Invalid Excel export module."), { statusCode: 400 });
  addFormattedSheet(wb, targetMod, schema, rowsByModule[targetMod] || [], options, { protect: true });
  addInstructionsSheet(wb, targetMod, schema);
  addMetaSheet(wb, targetMod, schema);
  return await wb.xlsx.writeBuffer();
}

const KNOWN_MODULES = ["basic", "body", "compliance", "maintenance", "accounting"];
const KNOWN_MODULE_SET = new Set(KNOWN_MODULES);

function cellToString(val) {
  if (val === undefined || val === null) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  if (typeof val === "object") {
    if (val.text !== undefined) return String(val.text).replace(/\u00A0/g, " ").trim();
    if (Array.isArray(val.richText)) return val.richText.map(t => t.text || "").join("").replace(/\u00A0/g, " ").trim();
    if (val.result !== undefined) return cellToString(val.result);
    if (val.hyperlink !== undefined && val.text !== undefined) return String(val.text).trim();
    return "";
  }
  return String(val).replace(/\u00A0/g, " ").trim();
}

function normHeader(val) {
  return cellToString(val)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function normSheetName(val) {
  return String(val || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function readMetaSheetCaseInsensitive(wb) {
  const meta = wb.worksheets.find(s => String(s.name || "").trim().toLowerCase() === "_vhc_meta");
  if (!meta) return { exists: false, sheetName: null, module: "", tcode: "", sig: "", generatedAt: "", raw: {} };
  const raw = {};
  const maxR = Math.min(Math.max(meta.rowCount || 0, 10), 25);
  for (let r = 1; r <= maxR; r++) {
    const k = cellToString(meta.getCell(r, 1).value).toLowerCase().replace(/[^a-z0-9_]/g, "");
    const v = cellToString(meta.getCell(r, 2).value);
    if (k && v !== "") raw[k] = v;
  }
  const modRaw = raw.module || raw.mod || raw.modulekey || raw.form || "";
  const modNorm = String(modRaw).trim().toLowerCase();
  return {
    exists: true,
    sheetName: meta.name,
    module: modNorm,
    tcode: String(raw.tcode || raw.t_code || "").trim().toUpperCase(),
    sig: String(raw.sig || raw.signature || raw.headersig || "").trim().toLowerCase(),
    generatedAt: raw.generated_at || raw.generatedat || "",
    raw
  };
}

function scoreSheetAgainstSchema(ws, schema) {
  if (!ws || !schema) return { exactMatches: 0, total: 0, ratio: 0, mismatches: [] };
  const expectedHeaders = schema.columns.map(c => normHeader(c.header));
  const row3 = ws.getRow(3);
  let exactMatches = 0;
  const mismatches = [];
  for (let i = 0; i < expectedHeaders.length; i++) {
    const actual = normHeader(row3.getCell(i + 1).value);
    if (actual.toLowerCase() === expectedHeaders[i].toLowerCase()) {
      exactMatches++;
    } else {
      mismatches.push({
        col: i + 1,
        expected: schema.columns[i].header,
        found: actual || "(empty)"
      });
    }
  }
  return {
    exactMatches,
    total: expectedHeaders.length,
    ratio: expectedHeaders.length ? exactMatches / expectedHeaders.length : 0,
    mismatches
  };
}

function detectModuleFromWorkbook(wb, catalogItems = null) {
  const visibleSheets = wb.worksheets.filter(s => {
    const n = String(s.name || "").trim();
    return n && !n.startsWith("_") && n.toUpperCase() !== "INSTRUCTIONS";
  });
  let best = {
    detectedModule: "unknown",
    matchedSheet: null,
    headerScore: 0,
    sheetNameMatched: false,
    mismatches: []
  };

  for (const mk of KNOWN_MODULES) {
    const sc = getSchema(mk, catalogItems);
    if (!sc) continue;
    const targetNorm = normSheetName(sc.sheetName);
    for (const ws of visibleSheets) {
      const wsNorm = normSheetName(ws.name);
      const sheetNameMatched = wsNorm === targetNorm || wsNorm.includes(mk);
      const scored = scoreSheetAgainstSchema(ws, sc);
      const rank = scored.ratio * 10 + (wsNorm === targetNorm ? 1.5 : sheetNameMatched ? 0.3 : 0);
      const bestRank = best.headerScore * 10 + (best.sheetNameMatched ? 1.5 : 0);
      if (scored.ratio >= 0.45 && rank > bestRank) {
        best = {
          detectedModule: mk,
          matchedSheet: ws.name,
          headerScore: scored.ratio,
          sheetNameMatched: wsNorm === targetNorm,
          mismatches: scored.mismatches
        };
      }
    }
  }

  return {
    ...best,
    visibleSheetNames: visibleSheets.map(s => s.name)
  };
}

function makeTemplateError(message, details = {}) {
  return Object.assign(new Error(message), {
    statusCode: 400,
    details
  });
}

async function parseAndValidateExcelDetailed(moduleKey, buffer, catalogItems = null) {
  const t0 = Date.now();
  const targetMod = String(moduleKey || "").trim().toLowerCase();
  const schema = getSchema(targetMod, catalogItems);
  if (!schema) {
    throw makeTemplateError(`Invalid Excel upload module "${targetMod || "(empty)"}".`, {
      errorCode: "INVALID_MODULE",
      expectedModule: targetMod || "unknown",
      detectedModule: "unknown"
    });
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch (err) {
    throw makeTemplateError("Could not read uploaded .xlsx file. Please upload a valid Excel workbook downloaded from RAJA ERP.", {
      errorCode: "INVALID_XLSX",
      expectedModule: targetMod,
      detectedModule: "unknown",
      parseError: err?.message || "Corrupt or unsupported workbook"
    });
  }

  const meta = readMetaSheetCaseInsensitive(wb);
  const fallback = detectModuleFromWorkbook(wb, catalogItems);
  const visibleSheets = wb.worksheets.filter(s => {
    const n = String(s.name || "").trim();
    return n && !n.startsWith("_") && n.toUpperCase() !== "INSTRUCTIONS";
  });
  const targetNorm = normSheetName(schema.sheetName);

  // Locate target worksheet case-insensitively before falling back to first visible sheet
  const ws =
    visibleSheets.find(s => normSheetName(s.name) === targetNorm) ||
    visibleSheets.find(s => normSheetName(s.name).includes(targetMod)) ||
    visibleSheets[0] ||
    null;

  if (!ws) {
    throw makeTemplateError(`Worksheet "${schema.sheetName}" not found in uploaded file.`, {
      errorCode: "WORKSHEET_NOT_FOUND",
      expectedModule: targetMod,
      detectedModule: "unknown",
      expectedSheet: schema.sheetName,
      detectedSheets: fallback.visibleSheetNames
    });
  }

  const targetScore = scoreSheetAgainstSchema(ws, schema);
  const expectedSig = computeHeaderSig(targetMod, schema).toLowerCase();
  const sigMatch = Boolean(meta.sig && meta.sig === expectedSig);
  const headersMatchFully = targetScore.mismatches.length === 0;

  // Validate module identity — NEVER default detectedModule to "basic"!
  let resolvedDetected = "unknown";
  if (meta.module) {
    if (meta.module === targetMod) {
      resolvedDetected = targetMod;
    } else if (headersMatchFully && normSheetName(ws.name) === targetNorm) {
      // Header + sheet name unambiguously match the expected module; accept even if stale _VHC_META text differed
      resolvedDetected = targetMod;
    } else {
      resolvedDetected = KNOWN_MODULE_SET.has(meta.module)
        ? meta.module
        : (fallback.detectedModule || "unknown");
      throw makeTemplateError(
        `Wrong template uploaded! Expected ${schema.sheetName} (${targetMod}) template, got "${resolvedDetected}".`,
        {
          errorCode: "TEMPLATE_MODULE_MISMATCH",
          expectedModule: targetMod,
          detectedModule: resolvedDetected,
          metaModule: meta.module,
          expectedSheet: schema.sheetName,
          detectedSheets: fallback.visibleSheetNames,
          signatureMatch: sigMatch,
          headerMatchRatio: Number(targetScore.ratio.toFixed(3)),
          mismatches: targetScore.mismatches.slice(0, 15)
        }
      );
    }
  } else {
    resolvedDetected = headersMatchFully ? targetMod : (fallback.detectedModule || "unknown");
    if (resolvedDetected !== targetMod) {
      throw makeTemplateError(
        `Wrong or unrecognized template uploaded! Expected ${schema.sheetName} (${targetMod}) template, detected "${resolvedDetected}".`,
        {
          errorCode: "TEMPLATE_MODULE_MISMATCH",
          expectedModule: targetMod,
          detectedModule: resolvedDetected,
          metaModule: null,
          expectedSheet: schema.sheetName,
          detectedSheets: fallback.visibleSheetNames,
          signatureMatch: false,
          headerMatchRatio: Number(targetScore.ratio.toFixed(3)),
          mismatches: targetScore.mismatches.slice(0, 15)
        }
      );
    }
  }

  if (!headersMatchFully) {
    const preview = targetScore.mismatches
      .slice(0, 3)
      .map(m => `Col ${m.col}: expected "${m.expected}", found "${m.found}"`)
      .join("; ");
    throw makeTemplateError(
      `Secured column headers were modified or mismatched! ${preview}. Please download the latest official ${schema.sheetName} template and do not edit Row 3.`,
      {
        errorCode: "HEADER_MISMATCH",
        expectedModule: targetMod,
        detectedModule: resolvedDetected,
        expectedSheet: schema.sheetName,
        detectedSheets: fallback.visibleSheetNames,
        signatureMatch: sigMatch,
        headerMatchRatio: Number(targetScore.ratio.toFixed(3)),
        mismatches: targetScore.mismatches.slice(0, 20)
      }
    );
  }

  const colCount = schema.columns.length;
  const colKeys = schema.columns.map(c => c.key);
  const records = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
    if (rowNum < 4) return;
    const obj = {};
    let hasData = false;
    for (let ci = 0; ci < colCount; ci++) {
      const val = cellToString(row.getCell(ci + 1).value);
      obj[colKeys[ci]] = val;
      if (val !== "") hasData = true;
    }
    if (hasData) records.push({ rowNum, data: obj });
  });

  return {
    rows: records,
    meta: {
      expectedModule: targetMod,
      detectedModule: resolvedDetected,
      expectedSheet: schema.sheetName,
      detectedSheet: ws.name,
      metaFound: meta.exists,
      signatureMatch: sigMatch || headersMatchFully,
      headerCount: colCount,
      parseMs: Date.now() - t0
    }
  };
}

async function enrichRowsWithPincodes(rows, opts = {}) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const geoPincodeApi = require("./geo-pincode-api");
  const pins = [];
  for (const r of rows) {
    const d = r?.data || r || {};
    const p = String(d.pin_code || d.pincode || d.reg_pin_code || "").trim();
    if (/^\d{6}$/.test(p)) pins.push(p);
  }
  if (!pins.length) return rows;
  const { results } = await geoPincodeApi.resolvePincodesBulk(opts.pool || null, opts.cid || null, pins, {
    unlimited: true,
    dbOnly: true,
    userId: opts.userId || null,
    skipPersist: Boolean(opts.skipPersist)
  });
  for (const r of rows) {
    const d = r?.data || r;
    if (!d || typeof d !== "object") continue;
    const p = String(d.pin_code || d.pincode || d.reg_pin_code || "").trim();
    const geo = results?.[p];
    if (!geo) continue;
    if (!String(d.reg_state || "").trim() && geo.state_name) d.reg_state = geo.state_name;
    if (!String(d.state || "").trim() && geo.state_name) d.state = geo.state_name;
    if (!String(d.city || "").trim() && geo.city_name) d.city = geo.city_name;
    if (!String(d.district || "").trim() && geo.district_name) d.district = geo.district_name;
    if (!String(d.gst_state_code || "").trim() && geo.gst_state_code) d.gst_state_code = geo.gst_state_code;
    if (!String(d.country || "").trim() && geo.country_name) d.country = geo.country_name;
    if (!String(d.currency || "").trim() && geo.currency_code) d.currency = geo.currency_code;
  }
  return rows;
}

async function parseAndValidateExcel(moduleKey, buffer, catalogItems = null) {
  const result = await parseAndValidateExcelDetailed(moduleKey, buffer, catalogItems);
  return result.rows;
}

module.exports = {
  EXCEL_SCHEMAS,
  getSchema,
  computeHeaderSig,
  buildTemplateWorkbook,
  buildExportWorkbook,
  parseAndValidateExcel,
  parseAndValidateExcelDetailed,
  enrichRowsWithPincodes,
  detectModuleFromWorkbook
};
