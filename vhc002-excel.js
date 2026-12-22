"use strict";
const ExcelJS = require("exceljs");

const FT_PER_M = 3.280839895013123;
const M_PER_FT = 0.3048;
const M_PER_IN = 0.0254;
const round3 = n => Number((Number(n) || 0).toFixed(3));

function safeExcelCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function colLetter(n) {
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function normHeader(h) {
  return String(h || "").toLowerCase().replace(/\*/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function calcRect(l, w, h, unit) {
  if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return { cft: 0, cbm: 0 };
  const toFM = (val) => {
    const n = Number(val) || 0;
    const u = String(unit || "Feet").toLowerCase();
    if (u === "inch" || u === "inches" || u === "in") return { ft: n / 12, m: n * M_PER_IN };
    if (u === "metre" || u === "meter" || u === "m") return { ft: n * FT_PER_M, m: n };
    return { ft: n, m: n * M_PER_FT };
  };
  const lf = toFM(l), wf = toFM(w), hf = toFM(h);
  return { cft: round3(lf.ft * wf.ft * hf.ft), cbm: round3(lf.m * wf.m * hf.m) };
}

function readCellText(cell) {
  if (!cell || cell.value === null || cell.value === undefined) return "";
  const v = cell.value;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (v.text !== undefined) return String(v.text).trim();
    if (Array.isArray(v.richText)) return v.richText.map(p => p.text).join("").trim();
    if (v.result !== undefined) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result).trim();
  }
  return String(v).trim();
}

function parseExcelDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const serial = Number(s);
  if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    return dt.toISOString().slice(0, 10);
  }
  return "__INVALID__";
}

// Strict VHC-002 Template Columns — NO purchase amounts, GST, taxes, or accounting columns!
const TEMPLATE_COLS = [
  { key: "vehicle_code", header: "Vehicle Core ID *", required: true, width: 18, note: "Required. Must match an existing GEN-001 Vehicle Core ID (e.g. VHC0001).", aliases: ["vehicle core id", "vehicle id", "vehicle code", "gen 001 id", "vhc id"] },
  { key: "registration_number", header: "Current Registration Number", width: 24, note: "e.g. MH12AB1234. Leave blank to skip registration update.", aliases: ["current registration number", "registration number", "registration no", "reg no", "rc no"] },
  { key: "registration_type", header: "Registration Type", width: 18, staticList: ["PERMANENT", "TEMPORARY"], aliases: ["registration type", "reg type"] },
  { key: "registration_date", header: "Registration Date", width: 18, note: "YYYY-MM-DD", aliases: ["registration date", "reg date"] },
  { key: "registered_owner_name", header: "Registered Owner Name", width: 26, note: "Required if Registration Number is entered.", aliases: ["registered owner name", "owner name", "registered owner"] },
  { key: "registering_authority", header: "Registering Authority / RTO", width: 24, masterType: "RTO", aliases: ["registering authority rto", "registering authority", "rto"] },
  { key: "registration_state", header: "Registration State", width: 20, masterType: "REGISTRATION_STATE", aliases: ["registration state", "reg state", "state"] },
  { key: "rc_reference", header: "RC Document Number", width: 20, aliases: ["rc document number", "rc doc number", "rc reference", "rc ref"] },

  { key: "acquisition_type", header: "Acquisition Type", width: 18, staticList: ["PURCHASE", "LEASE", "TRANSFER", "OTHER"], aliases: ["acquisition type", "acq type"] },
  { key: "acquisition_date", header: "Purchase / Acquisition Date", width: 22, note: "YYYY-MM-DD. Required if Acquisition Type is entered.", aliases: ["purchase acquisition date", "purchase date", "acquisition date", "acq date"] },
  { key: "invoice_number", header: "Purchase Invoice Number", width: 22, aliases: ["purchase invoice number", "invoice number", "invoice no"] },
  { key: "invoice_date", header: "Purchase Invoice Date", width: 20, note: "YYYY-MM-DD", aliases: ["purchase invoice date", "invoice date"] },
  { key: "seller_supplier_name", header: "Seller / Dealer Name", width: 24, aliases: ["seller dealer name", "seller name", "dealer name", "supplier name"] },
  { key: "seller_gstin", header: "Seller GSTIN", width: 18, note: "15 alphanumeric characters (optional).", aliases: ["seller gstin", "dealer gstin", "gstin"] },
  { key: "purchase_order_reference", header: "Purchase Order Reference", width: 22, aliases: ["purchase order reference", "po reference", "po ref", "po number"] },
  { key: "acquisition_remarks", header: "Acquisition Remarks", width: 24, aliases: ["acquisition remarks", "document remarks", "acq remarks"] },

  { key: "body_type_name", header: "Body Type", width: 22, masterType: "BODY_TYPE", note: "Existing or new value (auto-saved on import).", aliases: ["body type"] },
  { key: "body_manufacturer_name", header: "Body Manufacturer / Fabricator", width: 26, masterType: "BODY_MANUFACTURER", aliases: ["body manufacturer fabricator", "body manufacturer", "fabricator", "body maker"] },
  { key: "body_model", header: "Body Model", width: 18, aliases: ["body model"] },
  { key: "body_serial_number", header: "Body Serial Number", width: 20, aliases: ["body serial number", "body serial no", "body serial"] },
  { key: "body_manufacturing_year", header: "Body Mfg Year", width: 14, note: "1900–2100", aliases: ["body mfg year", "body manufacturing year", "mfg year"] },
  { key: "body_installation_date", header: "Body Installation Date", width: 20, note: "YYYY-MM-DD", aliases: ["body installation date", "installation date"] },
  { key: "body_construction_type_name", header: "Body Construction Type", width: 22, masterType: "BODY_CONSTRUCTION_TYPE", aliases: ["body construction type", "construction type"] },
  { key: "body_material_name", header: "Body Material", width: 18, masterType: "BODY_MATERIAL", aliases: ["body material", "material"] },
  { key: "body_certificate_number", header: "Body Certificate Number", width: 22, aliases: ["body certificate number", "body cert no", "body certificate no"] },
  { key: "certificate_issue_date", header: "Certificate Issue Date", width: 20, note: "YYYY-MM-DD", aliases: ["certificate issue date", "cert issue date"] },
  { key: "certificate_issuing_authority", header: "Certificate Issuing Authority", width: 24, aliases: ["certificate issuing authority", "issuing authority"] },
  { key: "form_22a_reference", header: "Form 22A Reference", width: 20, aliases: ["form 22a reference", "form 22a", "form22a"] },
  { key: "type_approval_reference", header: "Type Approval / Homologation Ref", width: 26, aliases: ["type approval homologation ref", "type approval ref", "homologation ref"] },
  { key: "change_reason", header: "Body Revision Reason", width: 24, aliases: ["body revision reason", "change reason", "revision reason"] },

  { key: "dimension_unit", header: "Dimension Unit", width: 16, staticList: ["Feet", "Inch", "Metre"], aliases: ["dimension unit", "unit"] },
  { key: "internal_length", header: "Internal Length", width: 15, aliases: ["internal length", "int length", "length"] },
  { key: "internal_width", header: "Internal Width", width: 15, aliases: ["internal width", "int width", "width"] },
  { key: "internal_height", header: "Internal Height", width: 15, aliases: ["internal height", "int height", "height"] },
  { key: "external_length", header: "External Length", width: 15, aliases: ["external length", "ext length"] },
  { key: "external_width", header: "External Width", width: 15, aliases: ["external width", "ext width"] },
  { key: "external_height", header: "External Height", width: 15, aliases: ["external height", "ext height"] },

  { key: "loading_arrangement_name", header: "Loading Arrangement", width: 20, masterType: "LOADING_ARRANGEMENT", aliases: ["loading arrangement", "loading"] },
  { key: "unloading_arrangement_name", header: "Unloading Arrangement", width: 22, masterType: "UNLOADING_ARRANGEMENT", aliases: ["unloading arrangement", "unloading"] },
  { key: "door_configuration_name", header: "Door Configuration", width: 20, masterType: "DOOR_CONFIGURATION", aliases: ["door configuration", "door config"] },
  { key: "compartment_count", header: "Compartment Count", width: 17, aliases: ["compartment count", "compartments", "no of compartments"] },
  { key: "hydraulic_system", header: "Hydraulic System", width: 17, staticList: ["Yes", "No", "Not Applicable"], aliases: ["hydraulic system", "hydraulic"] },
  { key: "refrigeration_system", header: "Refrigeration System", width: 19, staticList: ["Yes", "No", "Not Applicable"], aliases: ["refrigeration system", "refrigeration"] },
  { key: "temperature_control", header: "Temperature Control", width: 19, staticList: ["Applicable", "Not Applicable"], aliases: ["temperature control", "temp control"] },
  { key: "special_body_equipment", header: "Special Body Equipment", width: 24, aliases: ["special body equipment", "special equipment"] },
  { key: "body_configuration_remarks", header: "Configuration Remarks", width: 24, aliases: ["configuration remarks", "config remarks", "body remarks"] },

  { key: "hazmat_compatibility", header: "Hazmat Compatibility", width: 20, staticList: ["No", "Yes", "Subject to Approval"], note: "Never auto-approved; always imported as Pending verification.", aliases: ["hazmat compatibility", "hazmat compatible", "hazmat"] },
  { key: "un_number", header: "UN Number", width: 14, aliases: ["un number", "un no"] },
  { key: "un_proper_shipping_name", header: "Proper Shipping Name", width: 24, aliases: ["proper shipping name", "shipping name"] },
  { key: "hazard_class_name", header: "Hazard Class / Division", width: 24, masterType: "HAZARD_CLASS", aliases: ["hazard class division", "hazard class"] },
  { key: "subsidiary_risk", header: "Subsidiary Risk", width: 18, aliases: ["subsidiary risk"] },
  { key: "packing_group", header: "Packing Group", width: 14, staticList: ["I", "II", "III"], aliases: ["packing group"] },
  { key: "permitted_hazmat_name", header: "Permitted Hazmat Material", width: 24, masterType: "HAZMAT_GOODS", aliases: ["permitted hazmat material", "hazmat material"] },
  { key: "tank_material_lining", header: "Tank Material / Lining", width: 22, aliases: ["tank material lining", "tank material"] },
  { key: "tank_design_reference", header: "Tank Design Reference", width: 22, aliases: ["tank design reference", "tank design ref"] },
  { key: "hazmat_approval_number", header: "Hazmat Approval Cert No.", width: 24, aliases: ["hazmat approval cert no", "hazmat approval number", "hazmat cert no"] },
  { key: "hazmat_issuing_authority", header: "Hazmat Issuing Authority", width: 22, aliases: ["hazmat issuing authority"] },
  { key: "hazmat_certificate_validity", header: "Hazmat Cert Validity", width: 20, note: "YYYY-MM-DD", aliases: ["hazmat cert validity", "hazmat certificate validity", "hazmat validity"] },
  { key: "hazmat_remarks", header: "Hazmat Remarks", width: 24, aliases: ["hazmat remarks"] }
];

const HEADER_TO_COL = new Map();
for (const c of TEMPLATE_COLS) {
  HEADER_TO_COL.set(normHeader(c.header), c);
  for (const a of (c.aliases || [])) HEADER_TO_COL.set(normHeader(a), c);
}

// ---------------------------------------------------------------------
// 1. PROTECTED EXCEL TEMPLATE
// ---------------------------------------------------------------------
async function buildTemplateWorkbook({ vehicleCodes, refOptionsByType, protectKey = "" }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP VHC-002";
  const ws = wb.addWorksheet("VHC-002 Import", { views: [{ state: "frozen", ySplit: 1 }] });
  const ms = wb.addWorksheet("_Masters");
  ms.state = "hidden";

  ws.columns = TEMPLATE_COLS.map(c => ({ header: c.header, key: c.key, width: c.width }));
  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  TEMPLATE_COLS.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col.required ? "FF0F766E" : "FF1E3A5F" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { top: { style: "thin" }, bottom: { style: "medium" }, left: { style: "thin" }, right: { style: "thin" } };
    cell.protection = { locked: true };
    if (col.note) cell.note = col.note;
  });

  // Populate hidden _Masters sheet for live Excel dropdowns
  let mCol = 1;
  const masterRanges = {};
  if (vehicleCodes.length) {
    ms.getCell(1, mCol).value = "VEHICLE_CODES";
    vehicleCodes.forEach((code, idx) => { ms.getCell(idx + 2, mCol).value = code; });
    masterRanges.vehicle_code = `'_Masters'!$${colLetter(mCol)}$2:$${colLetter(mCol)}$${vehicleCodes.length + 1}`;
    mCol++;
  }
  for (const col of TEMPLATE_COLS) {
    if (!col.masterType) continue;
    const vals = refOptionsByType[col.masterType] || [];
    if (!vals.length) continue;
    ms.getCell(1, mCol).value = col.masterType;
    vals.forEach((v, idx) => { ms.getCell(idx + 2, mCol).value = v; });
    masterRanges[col.key] = `'_Masters'!$${colLetter(mCol)}$2:$${colLetter(mCol)}$${vals.length + 1}`;
    mCol++;
  }

  // Unlock data entry rows 2..501 & attach non-blocking dropdown suggestions
  for (let r = 2; r <= 501; r++) {
    const row = ws.getRow(r);
    TEMPLATE_COLS.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      cell.protection = { locked: false };
      cell.alignment = { vertical: "middle" };
      if (col.staticList) {
        cell.dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [`"${col.staticList.join(",")}"`],
          showErrorMessage: true,
          errorTitle: "Allowed Value",
          error: `Choose one of: ${col.staticList.join(", ")}`
        };
      } else if (masterRanges[col.key]) {
        cell.dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [masterRanges[col.key]],
          showErrorMessage: false,
          promptTitle: col.key === "vehicle_code" ? "Existing GEN-001 Vehicle" : "Suggestion List",
          prompt: col.key === "vehicle_code"
            ? "Pick an existing Vehicle Core ID from GEN-001."
            : "Pick from dropdown or type a new value (auto-saved on import)."
        };
      }
    });
  }

  await ws.protect(protectKey, {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatColumns: true,
    formatRows: true,
    insertRows: true,
    deleteRows: true,
    sort: true,
    autoFilter: true
  });
  await ms.protect(protectKey, { selectLockedCells: false, selectUnlockedCells: false });

  // Guide Sheet
  const guide = wb.addWorksheet("Instructions");
  guide.columns = [{ width: 105 }];
  const lines = [
    ["RAJA ERP · VHC-002 — Vehicle Registration, Acquisition & Body Configuration Bulk Import Guide"],
    [""],
    ["1. Do NOT edit or rename the protected header row (Row 1) in 'VHC-002 Import'."],
    ["2. 'Vehicle Core ID *' MUST match an existing permanent GEN-001 Vehicle ID (e.g. VHC0001). Vehicles are NOT created from VHC-002."],
    ["3. Documentary Records ONLY: Do NOT add purchase amounts, GST, taxes, payments, or depreciation columns."],
    ["4. Auto-Calculated Capacity: Do NOT enter CFT or CBM manually — the server automatically computes them from Internal Length × Width × Height."],
    ["5. Versioned Body History: Uploading body configuration creates a new body revision by default (or updates current revision if selected in Preview)."],
    ["6. Smart Dropdown Sync: Existing or brand-new names for Body Type, Fabricator, Construction Type, Material, Loading/Unloading, Door Config, RTO, State, Hazard Class, and Hazmat Material are accepted and auto-saved."],
    ["7. Statutory Safety: Hazardous Goods Compatibility is NEVER auto-approved on import — it is always saved as 'Pending' until manually verified."],
    ["8. Extra/custom columns added beyond the template are safely ignored with a warning in the Preview screen."],
    ["9. Two-Step Import: Uploading opens a Preview screen first. NOTHING is saved to the database until you click 'Import Selected Rows'."],
    ["10. Date format: Use YYYY-MM-DD (e.g. 2026-12-22)."]
  ];
  lines.forEach((row, idx) => {
    const r = guide.addRow(row);
    if (idx === 0) {
      r.getCell(1).font = { bold: true, size: 13, color: { argb: "FF0F766E" } };
    }
  });
  await guide.protect(protectKey, { selectLockedCells: true, selectUnlockedCells: false });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf).toString("base64");
}

// ---------------------------------------------------------------------
// 2. FLEXIBLE EXCEL PARSER & VALIDATOR (Zero DB writes!)
// ---------------------------------------------------------------------
async function parseAndValidateExcel({ base64, existingVehicleMap, existingRefSets }) {
  const cleanB64 = String(base64 || "").replace(/^data:[^,]*,/, "");
  if (!cleanB64) throw Object.assign(new Error("Please attach a valid .xlsx file."), { statusCode: 400 });
  const buf = Buffer.from(cleanB64, "base64");
  if (!buf.length || buf.length > 8 * 1024 * 1024) {
    throw Object.assign(new Error("Excel file is empty or exceeds the 8 MB limit."), { statusCode: 400 });
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch (_) {
    throw Object.assign(new Error("Unable to read Excel file. Please upload a valid .xlsx workbook."), { statusCode: 400 });
  }
  const ws = wb.getWorksheet("VHC-002 Import") || wb.worksheets.find(s => s.state !== "hidden" && s.name !== "Instructions") || wb.worksheets[0];
  if (!ws) throw Object.assign(new Error("Workbook contains no readable worksheet."), { statusCode: 400 });

  const headerRow = ws.getRow(1);
  const colIndexToDef = new Map();
  const extraHeaders = [];
  const foundKeys = new Set();

  headerRow.eachCell({ includeEmpty: false }, (cell, colNo) => {
    const raw = readCellText(cell);
    if (!raw) return;
    const def = HEADER_TO_COL.get(normHeader(raw));
    if (def) {
      if (!foundKeys.has(def.key)) {
        colIndexToDef.set(colNo, def);
        foundKeys.add(def.key);
      }
    } else {
      extraHeaders.push(raw);
    }
  });

  const missingRequiredHeaders = TEMPLATE_COLS.filter(c => c.required && !foundKeys.has(c.key)).map(c => c.header);
  const rows = [];
  const newMastersMap = {};
  const addNewMaster = (type, val) => {
    const clean = String(val || "").trim();
    if (!clean) return;
    const set = existingRefSets[type] || new Set();
    if (set.has(clean.toLowerCase())) return;
    if (!newMastersMap[type]) newMastersMap[type] = new Set();
    newMastersMap[type].add(clean);
  };

  ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
    if (rowNum === 1) return;
    const rec = {};
    let hasAny = false;
    colIndexToDef.forEach((def, colNo) => {
      const val = readCellText(row.getCell(colNo));
      if (val !== "") hasAny = true;
      rec[def.key] = val;
    });
    if (!hasAny) return;

    const errors = [];
    const warnings = [];
    const vCode = String(rec.vehicle_code || "").trim().toUpperCase();
    rec.vehicle_code = vCode;
    const vehInfo = existingVehicleMap.get(vCode) || null;
    if (!vCode) errors.push("Vehicle Core ID is required.");
    else if (!vehInfo) errors.push(`Vehicle Core ID "${vCode}" not found in GEN-001.`);

    // Dates
    for (const [k, label] of [
      ["registration_date", "Registration Date"],
      ["acquisition_date", "Acquisition Date"],
      ["invoice_date", "Invoice Date"],
      ["body_installation_date", "Body Installation Date"],
      ["certificate_issue_date", "Certificate Issue Date"],
      ["hazmat_certificate_validity", "Hazmat Validity"]
    ]) {
      const parsed = parseExcelDate(rec[k]);
      if (parsed === "__INVALID__") errors.push(`${label} must be YYYY-MM-DD.`);
      else rec[k] = parsed;
    }

    // Registration validation
    const hasReg = Boolean(rec.registration_number || rec.registered_owner_name);
    if (rec.registration_number && !rec.registered_owner_name) errors.push("Registered Owner Name is required when Registration Number is entered.");
    if (rec.registered_owner_name && !rec.registration_number) errors.push("Current Registration Number is required when Owner Name is entered.");
    if (rec.registration_type && !["PERMANENT", "TEMPORARY"].includes(rec.registration_type.toUpperCase())) {
      warnings.push(`Registration Type "${rec.registration_type}" defaulted to PERMANENT.`);
      rec.registration_type = "PERMANENT";
    } else if (rec.registration_type) {
      rec.registration_type = rec.registration_type.toUpperCase();
    }

    // Acquisition validation
    const hasAcq = Boolean(rec.acquisition_type || rec.acquisition_date || rec.invoice_number);
    if (hasAcq) {
      const at = String(rec.acquisition_type || "").toUpperCase();
      if (!["PURCHASE", "LEASE", "TRANSFER", "OTHER"].includes(at)) {
        errors.push("Acquisition Type must be PURCHASE, LEASE, TRANSFER, or OTHER.");
      } else {
        rec.acquisition_type = at;
      }
      if (!rec.acquisition_date) errors.push("Purchase / Acquisition Date is required for acquisition records.");
      if (rec.seller_gstin) {
        const g = rec.seller_gstin.toUpperCase();
        if (!/^[0-9A-Z]{15}$/.test(g)) errors.push("Seller GSTIN must be 15 alphanumeric characters.");
        else rec.seller_gstin = g;
      }
    }

    // Body validation
    const hasBody = Boolean(rec.body_type_name || rec.internal_length || rec.internal_width || rec.internal_height || rec.body_serial_number);
    let calcCft = 0, calcCbm = 0;
    if (hasBody) {
      if (!rec.body_type_name) errors.push("Body Type is required when importing body details.");
      const dimUnit = ["Feet", "Inch", "Metre"].find(u => u.toLowerCase() === String(rec.dimension_unit || "Feet").toLowerCase()) || "Feet";
      rec.dimension_unit = dimUnit;
      const numCheck = (k, label) => {
        if (rec[k] === "" || rec[k] === undefined) return null;
        const n = Number(String(rec[k]).replace(/,/g, ""));
        if (!Number.isFinite(n) || n < 0) { errors.push(`${label} must be a positive number.`); return null; }
        return n;
      };
      const il = numCheck("internal_length", "Internal Length");
      const iw = numCheck("internal_width", "Internal Width");
      const ih = numCheck("internal_height", "Internal Height");
      numCheck("external_length", "External Length");
      numCheck("external_width", "External Width");
      numCheck("external_height", "External Height");
      if (!il || !iw || !ih) errors.push("Internal Length, Width, and Height are required for body capacity calculation.");
      else {
        const vol = calcRect(il, iw, ih, dimUnit);
        calcCft = vol.cft;
        calcCbm = vol.cbm;
      }
      if (rec.body_manufacturing_year) {
        const yr = Number(rec.body_manufacturing_year);
        if (!Number.isInteger(yr) || yr < 1900 || yr > 2100) errors.push("Body Mfg Year must be between 1900 and 2100.");
      }
      const haz = ["No", "Yes", "Subject to Approval"].find(x => x.toLowerCase() === String(rec.hazmat_compatibility || "No").toLowerCase()) || "No";
      rec.hazmat_compatibility = haz;
      if (haz !== "No") warnings.push("Hazmat compatibility will import as Pending manual verification.");
    }

    if (!hasReg && !hasAcq && !hasBody) {
      errors.push("Row has no Registration, Acquisition, or Body data to import.");
    }

    // Track new reference master values that will be auto-created
    for (const col of TEMPLATE_COLS) {
      if (col.masterType && rec[col.key]) addNewMaster(col.masterType, rec[col.key]);
    }

    rows.push({
      row: rowNum,
      status: errors.length ? "ERROR" : "READY",
      errors,
      warnings,
      hasReg, hasAcq, hasBody,
      vehicle_id: vehInfo?.vehicle_id || null,
      vehicle_label: vehInfo ? `${vehInfo.manufacturer_name} ${vehInfo.model_name}` : "",
      calc_cft: calcCft,
      calc_cbm: calcCbm,
      data: rec
    });
  });

  const newMasters = Object.entries(newMastersMap).map(([type, set]) => ({ type, values: [...set] }));
  return {
    total_rows: rows.length,
    ready_count: rows.filter(r => r.status === "READY").length,
    error_count: rows.filter(r => r.status === "ERROR").length,
    missing_required_headers: missingRequiredHeaders,
    extra_headers: extraHeaders,
    new_masters: newMasters,
    rows
  };
}

// ---------------------------------------------------------------------
// 3. EXCEL REGISTER EXPORT (Zero monetary columns!)
// ---------------------------------------------------------------------
async function buildExportWorkbook(vehicles) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP VHC-002";
  const ws = wb.addWorksheet("VHC-002 Register", { views: [{ state: "frozen", ySplit: 1 }] });

  const cols = [
    { header: "Vehicle Core ID (GEN-001)", key: "vehicle_code", width: 22 },
    { header: "Manufacturer", key: "manufacturer_name", width: 22 },
    { header: "Category", key: "original_vehicle_category_name", width: 18 },
    { header: "Model", key: "model_name", width: 22 },
    { header: "Chassis / VIN", key: "chassis_no", width: 22 },
    { header: "Engine No.", key: "engine_no", width: 20 },
    { header: "Current Reg No.", key: "current_registration_no", width: 18 },
    { header: "Reg State", key: "current_registration_state", width: 16 },
    { header: "Current Owner", key: "current_owner_name", width: 24 },
    { header: "Body Code", key: "body_config_code", width: 14 },
    { header: "Body Rev", key: "revision_no", width: 10 },
    { header: "Body Type", key: "body_type_name", width: 20 },
    { header: "Capacity Mode", key: "capacity_mode", width: 15 },
    { header: "Capacity (CFT)", key: "internal_capacity_cft", width: 15 },
    { header: "Capacity (CBM)", key: "internal_capacity_cbm", width: 15 },
    { header: "Hazmat Compat", key: "hazmat_compatibility", width: 16 },
    { header: "Hazmat Verify", key: "hazmat_verification_status", width: 15 },
    { header: "Physical Inspection", key: "physical_inspection_status", width: 18 },
    { header: "Docs Verified / Total", key: "docs_summary", width: 18 },
    { header: "Doc Status", key: "document_verification_status", width: 14 },
    { header: "Approval Status", key: "approval_status", width: 15 },
    { header: "Record Status", key: "record_status", width: 14 }
  ];
  ws.columns = cols;

  const hRow = ws.getRow(1);
  hRow.height = 26;
  cols.forEach((_, i) => {
    const c = hRow.getCell(i + 1);
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10.5 };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
    c.alignment = { vertical: "middle", horizontal: "center" };
  });

  for (const v of vehicles) {
    ws.addRow({
      vehicle_code: safeExcelCell(v.vehicle_code),
      manufacturer_name: safeExcelCell(v.manufacturer_name),
      original_vehicle_category_name: safeExcelCell(v.original_vehicle_category_name || ""),
      model_name: safeExcelCell(v.model_name),
      chassis_no: safeExcelCell(v.chassis_no),
      engine_no: safeExcelCell(v.engine_no),
      current_registration_no: safeExcelCell(v.current_registration_no || ""),
      current_registration_state: safeExcelCell(v.current_registration_state || ""),
      current_owner_name: safeExcelCell(v.current_owner_name || ""),
      body_config_code: safeExcelCell(v.body_config_code || ""),
      revision_no: v.revision_no ? `v${v.revision_no}` : "",
      body_type_name: safeExcelCell(v.body_type_name || ""),
      capacity_mode: safeExcelCell(v.capacity_mode || ""),
      internal_capacity_cft: v.internal_capacity_cft !== null && v.internal_capacity_cft !== undefined ? Number(v.internal_capacity_cft) : "",
      internal_capacity_cbm: v.internal_capacity_cbm !== null && v.internal_capacity_cbm !== undefined ? Number(v.internal_capacity_cbm) : "",
      hazmat_compatibility: safeExcelCell(v.hazmat_compatibility || "No"),
      hazmat_verification_status: safeExcelCell(v.hazmat_verification_status || "Pending"),
      physical_inspection_status: safeExcelCell(v.physical_inspection_status || "Pending"),
      docs_summary: `${v.doc_verified || 0}/${v.doc_total || 0}`,
      document_verification_status: safeExcelCell(v.document_verification_status || "Pending"),
      approval_status: safeExcelCell(v.approval_status || "Pending"),
      record_status: safeExcelCell(v.record_status || "Active")
    });
  }
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf).toString("base64");
}

module.exports = {
  TEMPLATE_COLS,
  buildTemplateWorkbook,
  parseAndValidateExcel,
  buildExportWorkbook,
  calcRect
};
