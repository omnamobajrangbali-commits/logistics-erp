"use strict";
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");
const { registerResource } = require("./security-registry");
const securityEngine = require("./security-engine");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VEHICLE_RESOURCE = "MST_VEHICLE";
const MAX_IMPORT_ROWS = 2000;
const MAX_EXCEL_BYTES = 8 * 1024 * 1024;

const VEHICLE_ACTIONS = [
  { code: "VIEW", name: "View Vehicles", order: 1 },
  { code: "ENTRY", name: "Create Vehicle", order: 2 },
  { code: "EDIT", name: "Edit Vehicle", order: 3 },
  { code: "DELETE", name: "Delete Vehicle", order: 4 },
  { code: "TEMPLATE_DOWNLOAD", name: "Download Excel Template", order: 5 },
  { code: "IMPORT_EXCEL", name: "Import Vehicles from Excel", order: 6 },
  { code: "EXPORT_EXCEL", name: "Export Vehicles to Excel", order: 7 },
  { code: "MANAGE_MASTERS", name: "Create Vehicle Reference Values", order: 8 },
  { code: "VERIFY", name: "Verify Vehicle Identity", order: 9 },
  { code: "APPROVE", name: "Approve Vehicle Record", order: 10 }
];

const VEHICLE_FIELDS = [
  { key: "vehicle_code", name: "Vehicle Core ID", group: "IDENTITY", sensitive: false, order: 1 },
  { key: "manufacturer_id", name: "Manufacturer", group: "IDENTITY", sensitive: false, order: 2 },
  { key: "model_name", name: "Model", group: "IDENTITY", sensitive: false, order: 3 },
  { key: "variant", name: "Variant", group: "IDENTITY", sensitive: false, order: 4 },
  { key: "manufacturing_year", name: "Manufacturing Year", group: "IDENTITY", sensitive: false, order: 5 },
  { key: "chassis_no", name: "Chassis Number / VIN", group: "IDENTITY", sensitive: true, order: 6 },
  { key: "engine_no", name: "Engine Number", group: "IDENTITY", sensitive: true, order: 7 },
  { key: "status", name: "Status", group: "IDENTITY", sensitive: false, order: 8 },
  { key: "original_fuel_type_id", name: "Fuel Type", group: "TECHNICAL", sensitive: false, order: 9 },
  { key: "original_engine_type_id", name: "Engine Type", group: "TECHNICAL", sensitive: false, order: 10 },
  { key: "engine_capacity_cc", name: "Engine Capacity (CC)", group: "TECHNICAL", sensitive: false, order: 11 },
  { key: "engine_power_value", name: "Engine Power", group: "TECHNICAL", sensitive: false, order: 12 },
  { key: "original_axle_configuration_id", name: "Axle Configuration", group: "TECHNICAL", sensitive: false, order: 13 },
  { key: "original_transmission_type_id", name: "Transmission Type", group: "TECHNICAL", sensitive: false, order: 14 },
  { key: "original_gvw_kg", name: "GVW (kg)", group: "CAPACITY", sensitive: false, order: 15 },
  { key: "original_payload_kg", name: "Payload (kg)", group: "CAPACITY", sensitive: false, order: 16 }
];

// Canonical column definitions shared by Template, Parser, Preview, Import & Export
const EXCEL_COLUMNS = [
  { key: "manufacturer", header: "Manufacturer *", required: true, width: 24, masterType: "MANUFACTURER", note: "Required. Pick from dropdown or type a new manufacturer name (auto-saved on import).", aliases: ["manufacturer", "maker", "make", "oem", "brand", "manufacturer name", "vehicle manufacturer"] },
  { key: "category", header: "Vehicle Category", required: false, width: 22, masterType: "VEHICLE_CATEGORY", note: "Optional. Pick from list or type a new category (auto-saved).", aliases: ["vehicle category", "category", "veh category", "body category"] },
  { key: "model", header: "Model *", required: true, width: 24, masterType: "VEHICLE_MODEL", note: "Required. Vehicle model name (auto-saved for future dropdown suggestions).", aliases: ["model", "model name", "vehicle model"] },
  { key: "variant", header: "Variant", required: false, width: 22, masterType: "VEHICLE_VARIANT", note: "Optional. Factory variant / trim (auto-saved for future dropdown suggestions).", aliases: ["variant", "trim", "factory variant", "sub model"] },
  { key: "year", header: "Manufacturing Year *", required: true, width: 20, note: "Required. 4-digit year (e.g., 2024).", aliases: ["manufacturing year", "mfg year", "year", "make year", "manufacture year"] },
  { key: "plant", header: "Manufacturing Plant", required: false, width: 24, masterType: "MANUFACTURING_PLANT", note: "Optional. Factory plant location (auto-saved for suggestions).", aliases: ["manufacturing plant", "plant", "factory plant", "assembly plant"] },
  { key: "country", header: "Manufacturing Country", required: false, width: 22, note: "Optional. e.g., India.", aliases: ["manufacturing country", "country", "origin country", "country of origin"] },
  { key: "chassis", header: "Chassis Number / VIN *", required: true, width: 28, note: "Required. Unique Chassis / VIN number.", aliases: ["chassis number vin", "chassis number", "chassis no", "chassis", "vin", "vin number", "chassis vin"] },
  { key: "engineNo", header: "Engine Number *", required: true, width: 24, note: "Required. Unique original engine number.", aliases: ["engine number", "engine no", "original engine number", "engine num"] },
  { key: "vclass", header: "Vehicle Class", required: false, width: 20, masterType: "VEHICLE_CLASS", note: "Optional. Pick from list or type new class (auto-saved).", aliases: ["vehicle class", "class", "factory class"] },
  { key: "fuel", header: "Fuel Type", required: false, width: 18, masterType: "FUEL_TYPE", note: "Optional. e.g., Diesel, CNG, LNG, EV (auto-saved).", aliases: ["fuel type", "fuel"] },
  { key: "engine", header: "Engine Type", required: false, width: 20, masterType: "ENGINE_TYPE", note: "Optional. e.g., BS6, BS4, Turbo Diesel (auto-saved).", aliases: ["engine type", "emission", "engine spec", "emission norm"] },
  { key: "cc", header: "Engine Capacity (CC)", required: false, width: 20, note: "Optional. Numeric displacement in CC.", aliases: ["engine capacity cc", "engine capacity", "capacity cc", "cc", "displacement cc"] },
  { key: "power", header: "Engine Power", required: false, width: 16, note: "Optional. Numeric value only (unit in next column).", aliases: ["engine power", "power", "horse power", "horsepower"] },
  { key: "powerUnit", header: "Power Unit", required: false, width: 14, staticList: ["HP", "kW", "PS"], note: "Optional. HP, kW or PS.", aliases: ["power unit", "engine power unit", "unit"] },
  { key: "axle", header: "Axle Configuration", required: false, width: 22, masterType: "AXLE_CONFIGURATION", note: "Optional. e.g., 4x2, 6x2, 6x4, 8x2 (auto-saved).", aliases: ["axle configuration", "axle config", "axle type"] },
  { key: "axleCount", header: "Axle Count", required: false, width: 13, note: "Optional. Whole number (1–20).", aliases: ["axle count", "axles", "no of axles", "number of axles"] },
  { key: "wheelCount", header: "Wheel Count", required: false, width: 13, note: "Optional. Whole number (2–40).", aliases: ["wheel count", "wheels", "tyres", "no of wheels", "number of wheels"] },
  { key: "transmission", header: "Transmission Type", required: false, width: 22, masterType: "TRANSMISSION_TYPE", note: "Optional. e.g., Manual, AMT, Automatic (auto-saved).", aliases: ["transmission type", "transmission", "gearbox", "gearbox type"] },
  { key: "gvw", header: "GVW (kg)", required: false, width: 15, note: "Optional. Gross Vehicle Weight in kilograms.", aliases: ["gvw kg", "gvw", "gross vehicle weight gvw kg", "gross vehicle weight", "gross weight"] },
  { key: "payload", header: "Payload (kg)", required: false, width: 15, note: "Optional. Payload capacity in kilograms.", aliases: ["payload kg", "payload", "payload capacity kg", "payload capacity"] },
  { key: "colour", header: "Vehicle Colour", required: false, width: 18, note: "Optional. e.g., White, Blue.", aliases: ["vehicle colour", "vehicle color", "colour", "color"] },
  { key: "status", header: "Status", required: false, width: 14, staticList: ["Active", "Inactive"], note: "Optional. Active or Inactive (defaults to Active).", aliases: ["status", "vehicle status", "record status"] }
];

const MASTER_FIELD_META = [
  { key: "manufacturer", label: "Manufacturer", type: "MANUFACTURER" },
  { key: "category", label: "Vehicle Category", type: "VEHICLE_CATEGORY" },
  { key: "model", label: "Model", type: "VEHICLE_MODEL" },
  { key: "variant", label: "Variant", type: "VEHICLE_VARIANT" },
  { key: "plant", label: "Manufacturing Plant", type: "MANUFACTURING_PLANT" },
  { key: "vclass", label: "Vehicle Class", type: "VEHICLE_CLASS" },
  { key: "fuel", label: "Fuel Type", type: "FUEL_TYPE" },
  { key: "engine", label: "Engine Type", type: "ENGINE_TYPE" },
  { key: "axle", label: "Axle Configuration", type: "AXLE_CONFIGURATION" },
  { key: "transmission", label: "Transmission Type", type: "TRANSMISSION_TYPE" }
];

const HEADER_ALIAS_MAP = new Map();
for (const col of EXCEL_COLUMNS) {
  HEADER_ALIAS_MAP.set(normHeader(col.header), col.key);
  for (const a of col.aliases) HEADER_ALIAS_MAP.set(normHeader(a), col.key);
}

function normHeader(raw) {
  return String(raw ?? "")
    .replace(/\*/g, " ")
    .replace(/[\(\)\[\]\/\\_\-,.:;]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function clean(v, n = 180) {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
}

function uuid(v) {
  const s = String(v || "").trim();
  if (!UUID_RE.test(s)) throw Object.assign(new Error("INVALID VEHICLE ID"), { statusCode: 400 });
  return s;
}

function num(v) {
  if (v === "" || v === null || v === undefined) return null;
  const cleaned = typeof v === "string" ? v.replace(/,/g, "").trim() : v;
  if (cleaned === "") return null;
  return Number(cleaned);
}

function date(v) {
  return v ? String(v).slice(0, 10) : null;
}

function extractCellText(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (val instanceof Date) return String(val.getFullYear());
  if (typeof val === "object") {
    if (val.result !== undefined && val.result !== null) return extractCellText(val.result);
    if (Array.isArray(val.richText)) return val.richText.map(t => t.text || "").join("").trim();
    if (val.text !== undefined && val.text !== null) return String(val.text).trim();
    if (val.error !== undefined) return "";
  }
  return String(val).trim();
}

function fail(res, s, m, extra = {}) {
  return res.writeHead(s, { "Content-Type": "application/json; charset=utf-8" })
    .end(JSON.stringify({ success: false, message: m, ...extra }));
}

function dbMessage(e) {
  if (e?.code === "23505") {
    const c = String(e.constraint || "");
    if (c.includes("chassis")) return "A vehicle with this Chassis Number / VIN already exists.";
    if (c.includes("engine")) return "A vehicle with this Engine Number already exists.";
    if (c.includes("registration")) return "A vehicle with this Registration Number already exists.";
    return "A duplicate value already exists.";
  }
  if (e?.code === "23503") return "A linked record or reference prevents this operation.";
  if (e?.code === "23514") return "One or more values are outside the allowed range.";
  return e?.message || "DATABASE REQUEST FAILED";
}

function colLetter(index1) {
  let n = index1, s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// =====================================================================
// RBAC-READY SECURITY HOOKS (MST_VEHICLE / GEN-001)
// =====================================================================
let securityRegistered = false;
async function ensureVehicleSecurityRegistration(pool) {
  if (securityRegistered) return;
  securityRegistered = true;
  try {
    await registerResource(pool, {
      moduleCode: "MST",
      moduleName: "Master Data",
      moduleOrder: 20,
      resourceCode: VEHICLE_RESOURCE,
      resourceName: "Vehicle Core Identity Register (GEN-001)",
      resourceType: "FORM",
      resourceOrder: 30,
      actions: VEHICLE_ACTIONS,
      fields: VEHICLE_FIELDS
    });
  } catch (e) {
    // Do not break runtime if security tables aren't present in a stripped environment
    console.warn("[GEN001 SECURITY REGISTRY] Deferred:", e?.message || e);
  }
}

async function isRbacPolicyConfigured(pool, cid) {
  if (process.env.ENFORCE_VEHICLE_RBAC === "true") return true;
  try {
    const r = await pool.query(`
      SELECT (
        EXISTS (SELECT 1 FROM public.erp_user_permissions WHERE company_id=$1 AND resource_code=$2)
        OR EXISTS (SELECT 1 FROM public.erp_role_permissions WHERE company_id=$1 AND resource_code=$2)
      ) AS configured
    `, [cid, VEHICLE_RESOURCE]);
    return r.rows[0]?.configured === true;
  } catch (_) {
    return false;
  }
}

async function resolveVehiclePermissions(pool, user, cid) {
  const isSuper = user?.is_super_admin === true;
  const enforced = await isRbacPolicyConfigured(pool, cid);
  const actionKeys = ["VIEW", "ENTRY", "EDIT", "DELETE", "TEMPLATE_DOWNLOAD", "IMPORT_EXCEL", "EXPORT_EXCEL", "MANAGE_MASTERS", "VERIFY", "APPROVE"];
  const actions = {};
  if (isSuper || !enforced) {
    for (const k of actionKeys) {
      actions[k] = (k === "VERIFY" || k === "APPROVE") ? (isSuper || !enforced) : true;
    }
    actions.CREATE = actions.ENTRY;
    return { resource: VEHICLE_RESOURCE, enforced, isSuperAdmin: isSuper, actions, fields: {} };
  }
  for (const k of actionKeys) {
    try {
      actions[k] = await securityEngine.checkPermission(pool, user.user_id, cid, VEHICLE_RESOURCE, k);
    } catch (_) {
      actions[k] = false;
    }
  }
  actions.CREATE = actions.ENTRY;
  let fields = {};
  try {
    fields = await securityEngine.getFieldPermissions(pool, user.user_id, cid, VEHICLE_RESOURCE);
  } catch (_) {}
  return { resource: VEHICLE_RESOURCE, enforced: true, isSuperAdmin: false, actions, fields };
}

async function checkVehicleAction(pool, user, cid, actionCode) {
  if (user?.is_super_admin === true) return true;
  const enforced = await isRbacPolicyConfigured(pool, cid);
  if (!enforced) return true;
  const eff = actionCode === "CREATE" ? "ENTRY" : actionCode;
  return securityEngine.checkPermission(pool, user.user_id, cid, VEHICLE_RESOURCE, eff);
}

// =====================================================================
// AUTO-CREATE MASTER HELPERS (Company-scoped, case-insensitive)
// =====================================================================
function makeOptionCode(type, name, salt = "") {
  const prefix = String(type || "REF").slice(0, 3).toUpperCase();
  const slug = String(name || "VAL").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "VAL";
  const suffix = salt ? "-" + salt : "";
  const maxSlug = Math.max(1, 24 - prefix.length - 1 - suffix.length);
  return (prefix + "-" + slug.slice(0, maxSlug) + suffix).slice(0, 24);
}

async function ensureManufacturer(client, cid, rawName, actor) {
  const name = clean(rawName, 120);
  if (!name) return { id: null, name: "", created: false };
  const found = await client.query(
    "SELECT manufacturer_id, manufacturer_name, status FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND LOWER(BTRIM(manufacturer_name))=LOWER(BTRIM($2)) LIMIT 1",
    [cid, name]
  );
  if (found.rowCount) {
    const row = found.rows[0];
    if (row.status !== "Active") {
      await client.query(
        "UPDATE public.mst_vehicle_manufacturers SET status='Active', modified_at=NOW(), modified_by=$3 WHERE company_id=$1 AND manufacturer_id=$2",
        [cid, row.manufacturer_id, actor]
      );
    }
    return { id: row.manufacturer_id, name: row.manufacturer_name, created: false };
  }
  const ins = await client.query(
    "INSERT INTO public.mst_vehicle_manufacturers(company_id, manufacturer_name, status, created_by, modified_by) VALUES($1,$2,'Active',$3,$3) RETURNING manufacturer_id, manufacturer_name",
    [cid, name, actor]
  );
  return { id: ins.rows[0].manufacturer_id, name: ins.rows[0].manufacturer_name, created: true };
}

async function ensureRefOption(client, cid, type, rawName, actor) {
  const name = clean(rawName, 120);
  if (!name) return { id: null, name: "", created: false };
  const found = await client.query(
    "SELECT option_id, option_name, status FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND LOWER(BTRIM(option_name))=LOWER(BTRIM($3)) LIMIT 1",
    [cid, type, name]
  );
  if (found.rowCount) {
    const row = found.rows[0];
    if (row.status !== "Active") {
      await client.query(
        "UPDATE public.mst_vehicle_reference_options SET status='Active', modified_at=NOW(), modified_by=$3 WHERE company_id=$1 AND option_id=$2",
        [cid, row.option_id, actor]
      );
    }
    return { id: row.option_id, name: row.option_name, created: false };
  }
  let code = makeOptionCode(type, name);
  const clash = await client.query(
    "SELECT 1 FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_code=$3 LIMIT 1",
    [cid, type, code]
  );
  if (clash.rowCount) {
    code = makeOptionCode(type, name, crypto.randomBytes(2).toString("hex").toUpperCase());
  }
  const ins = await client.query(
    "INSERT INTO public.mst_vehicle_reference_options(company_id, option_type, option_code, option_name, status, created_by, modified_by) VALUES($1,$2,$3,$4,'Active',$5,$5) RETURNING option_id, option_name",
    [cid, type, code, name, actor]
  );
  return { id: ins.rows[0].option_id, name: ins.rows[0].option_name, created: true };
}

function coreInput(b) {
  const rawPowerUnit = clean(b.engine_power_unit, 12);
  let normPowerUnit = null;
  if (rawPowerUnit) {
    const pu = rawPowerUnit.toLowerCase();
    if (pu === "hp") normPowerUnit = "HP";
    else if (pu === "kw") normPowerUnit = "kW";
    else if (pu === "ps") normPowerUnit = "PS";
    else normPowerUnit = rawPowerUnit;
  }
  const rawStatus = clean(b.status || "Active", 10);
  const normStatus = rawStatus.toLowerCase() === "inactive" ? "Inactive" : "Active";

  const d = {
    registration_no: clean(b.registration_no, 40).toUpperCase() || null,
    chassis_no: clean(b.chassis_no, 80).toUpperCase(),
    engine_no: clean(b.engine_no, 80).toUpperCase(),
    vehicle_colour: clean(b.vehicle_colour, 60) || null,
    manufacturer_id: b.manufacturer_id ? uuid(b.manufacturer_id) : null,
    model_name: clean(b.model_name, 120),
    variant: clean(b.variant, 120) || null,
    manufacturing_year: num(b.manufacturing_year),
    manufacturing_plant: clean(b.manufacturing_plant, 160) || null,
    original_fuel_type_id: b.original_fuel_type_id ? uuid(b.original_fuel_type_id) : null,
    original_engine_type_id: b.original_engine_type_id ? uuid(b.original_engine_type_id) : null,
    engine_capacity_cc: num(b.engine_capacity_cc),
    engine_power_value: num(b.engine_power_value),
    engine_power_unit: normPowerUnit,
    original_axle_configuration_id: b.original_axle_configuration_id ? uuid(b.original_axle_configuration_id) : null,
    original_axle_count: num(b.original_axle_count),
    original_wheel_count: num(b.original_wheel_count),
    original_transmission_type_id: b.original_transmission_type_id ? uuid(b.original_transmission_type_id) : null,
    original_gvw_kg: num(b.original_gvw_kg),
    original_payload_kg: num(b.original_payload_kg),
    original_vehicle_class_id: b.original_vehicle_class_id ? uuid(b.original_vehicle_class_id) : null,
    original_vehicle_category_id: b.original_vehicle_category_id ? uuid(b.original_vehicle_category_id) : null,
    original_factory_class: clean(b.original_factory_class, 120) || null,
    original_factory_variant: clean(b.original_factory_variant, 120) || null,
    original_manufacturing_country: clean(b.original_manufacturing_country, 100) || null,
    status: normStatus
  };

  if (!d.chassis_no || !d.engine_no || !d.model_name) {
    throw Object.assign(new Error("Chassis Number, Engine Number and Model are required."), { statusCode: 400 });
  }
  const maxYear = new Date().getFullYear() + 1;
  if (!Number.isInteger(d.manufacturing_year) || d.manufacturing_year < 1900 || d.manufacturing_year > maxYear) {
    throw Object.assign(new Error(`Manufacturing Year must be between 1900 and ${maxYear}.`), { statusCode: 400 });
  }
  for (const [k, label] of [
    ["engine_capacity_cc", "Engine Capacity (CC)"],
    ["engine_power_value", "Engine Power"],
    ["original_axle_count", "Axle Count"],
    ["original_wheel_count", "Wheel Count"],
    ["original_gvw_kg", "GVW (kg)"],
    ["original_payload_kg", "Payload (kg)"]
  ]) {
    if (d[k] !== null && (!Number.isFinite(d[k]) || d[k] < 0)) {
      throw Object.assign(new Error(`${label} must be zero or a positive number.`), { statusCode: 400 });
    }
  }
  if (d.engine_capacity_cc !== null && !Number.isInteger(d.engine_capacity_cc)) {
    d.engine_capacity_cc = Math.round(d.engine_capacity_cc);
  }
  if (d.original_axle_count !== null && (!Number.isInteger(d.original_axle_count) || d.original_axle_count < 1 || d.original_axle_count > 20)) {
    throw Object.assign(new Error("Axle Count must be a whole number between 1 and 20."), { statusCode: 400 });
  }
  if (d.original_wheel_count !== null && (!Number.isInteger(d.original_wheel_count) || d.original_wheel_count < 2 || d.original_wheel_count > 40)) {
    throw Object.assign(new Error("Wheel Count must be a whole number between 2 and 40."), { statusCode: 400 });
  }
  if (d.engine_power_unit && !["HP", "kW", "PS"].includes(d.engine_power_unit)) {
    throw Object.assign(new Error("Power Unit must be HP, kW or PS."), { statusCode: 400 });
  }
  if (!["Active", "Inactive"].includes(d.status)) {
    throw Object.assign(new Error("Status must be Active or Inactive."), { statusCode: 400 });
  }
  return d;
}

// =====================================================================
// EXCEL PARSER (Flexible aliases, header protection check, zero DB writes)
// =====================================================================
async function parseVehicleExcelWorkbook(base64Raw) {
  const base64 = String(base64Raw || "").replace(/^data:[^,]*,/, "");
  if (!base64 || base64.length > Math.ceil((MAX_EXCEL_BYTES * 4) / 3) + 1024) {
    throw Object.assign(new Error("Please upload a valid .xlsx Excel file (maximum 8 MB)."), { statusCode: 400 });
  }
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > MAX_EXCEL_BYTES) {
    throw Object.assign(new Error("Excel file is empty or exceeds the 8 MB limit."), { statusCode: 400 });
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes);
  } catch (_) {
    throw Object.assign(new Error("Could not read this Excel workbook. Please upload a valid .xlsx file."), { statusCode: 400 });
  }

  const ws = wb.getWorksheet("Vehicle Technical Data")
    || wb.worksheets.find(s => s.state !== "veryHidden" && s.state !== "hidden" && !/^(_|instructions)/i.test(s.name))
    || wb.worksheets[0];

  if (!ws || ws.rowCount < 1) {
    throw Object.assign(new Error("No worksheet found in the uploaded Excel file."), { statusCode: 400 });
  }

  const colIndexByKey = {};
  const unknownHeaders = [];
  const rawHeaderRow = ws.getRow(1);
  rawHeaderRow.eachCell({ includeEmpty: false }, (c, colNum) => {
    const rawText = extractCellText(c.value);
    if (!rawText) return;
    const norm = normHeader(rawText);
    const matchedKey = HEADER_ALIAS_MAP.get(norm);
    if (matchedKey) {
      if (!colIndexByKey[matchedKey]) colIndexByKey[matchedKey] = colNum;
    } else {
      unknownHeaders.push(rawText);
    }
  });

  const missingRequiredHeaders = EXCEL_COLUMNS
    .filter(c => c.required && !colIndexByKey[c.key])
    .map(c => c.header.replace(/\s*\*$/, ""));

  const readKey = (row, key) => {
    const colNum = colIndexByKey[key];
    if (!colNum) return "";
    return extractCellText(row.getCell(colNum).value);
  };

  const rawRows = [];
  for (let n = 2; n <= ws.rowCount; n++) {
    const row = ws.getRow(n);
    const data = {};
    let hasData = false;
    for (const col of EXCEL_COLUMNS) {
      const val = readKey(row, col.key);
      data[col.key] = val;
      if (val !== "") hasData = true;
    }
    if (!hasData) continue;
    if (rawRows.length >= MAX_IMPORT_ROWS) {
      throw Object.assign(new Error(`Maximum ${MAX_IMPORT_ROWS} rows allowed per upload. Please split your file.`), { statusCode: 400 });
    }
    rawRows.push({ row: n, data });
  }

  return {
    sheetName: ws.name,
    colIndexByKey,
    missingRequiredHeaders,
    unknownHeaders,
    rawRows
  };
}

async function analyzeVehicleImport(pool, cid, base64Raw) {
  const parsed = await parseVehicleExcelWorkbook(base64Raw);

  // Load existing company masters & vehicles in bulk (fast & read-only)
  const [mfrRes, refRes, vehRes] = await Promise.all([
    pool.query("SELECT manufacturer_name FROM public.mst_vehicle_manufacturers WHERE company_id=$1", [cid]),
    pool.query("SELECT option_type, option_name FROM public.mst_vehicle_reference_options WHERE company_id=$1", [cid]),
    pool.query("SELECT chassis_no, engine_no, vehicle_code FROM public.mst_vehicles WHERE company_id=$1", [cid])
  ]);

  const existingMfrs = new Set(mfrRes.rows.map(r => String(r.manufacturer_name || "").trim().toLowerCase()));
  const existingRefs = new Set(refRes.rows.map(r => r.option_type + "|" + String(r.option_name || "").trim().toLowerCase()));
  const existingChassis = new Map(vehRes.rows.map(r => [String(r.chassis_no || "").trim().toUpperCase(), r.vehicle_code]));
  const existingEngine = new Map(vehRes.rows.map(r => [String(r.engine_no || "").trim().toUpperCase(), r.vehicle_code]));

  const seenChassis = new Map();
  const seenEngine = new Map();
  const newMastersMap = new Map();
  const registerNewMaster = (type, label, value) => {
    const cleanVal = clean(value, 120);
    if (!cleanVal) return false;
    const key = type + "|" + cleanVal.toLowerCase();
    const exists = type === "MANUFACTURER" ? existingMfrs.has(cleanVal.toLowerCase()) : existingRefs.has(key);
    if (!exists && !newMastersMap.has(key)) {
      newMastersMap.set(key, { type, label, value: cleanVal });
      return true;
    }
    return !exists;
  };

  const rows = [];
  let validCount = 0, duplicateCount = 0, errorCount = 0;

  for (const item of parsed.rawRows) {
    const d = item.data;
    const errs = [];
    const newMasterFlags = [];

    if (!parsed.missingRequiredHeaders.length) {
      if (!d.manufacturer) errs.push("Manufacturer is required");
      if (!d.model) errs.push("Model is required");
      if (!d.year) errs.push("Manufacturing Year is required");
      if (!d.chassis) errs.push("Chassis Number / VIN is required");
      if (!d.engineNo) errs.push("Engine Number is required");

      const yearNum = num(d.year);
      const maxYear = new Date().getFullYear() + 1;
      if (d.year && (!Number.isInteger(yearNum) || yearNum < 1900 || yearNum > maxYear)) {
        errs.push(`Invalid Year (${d.year}); expected 1900–${maxYear}`);
      }

      for (const [k, label] of [["cc", "Engine CC"], ["power", "Engine Power"], ["axleCount", "Axle Count"], ["wheelCount", "Wheel Count"], ["gvw", "GVW"], ["payload", "Payload"]]) {
        if (d[k]) {
          const nv = num(d[k]);
          if (!Number.isFinite(nv) || nv < 0) errs.push(`${label} must be a positive number`);
          else if ((k === "axleCount" || k === "wheelCount") && !Number.isInteger(nv)) errs.push(`${label} must be a whole number`);
        }
      }
      if (d.powerUnit && !["hp", "kw", "ps"].includes(d.powerUnit.toLowerCase())) {
        errs.push(`Invalid Power Unit (${d.powerUnit}); use HP, kW or PS`);
      }
      if (d.status && !["active", "inactive"].includes(d.status.toLowerCase())) {
        errs.push(`Invalid Status (${d.status}); use Active or Inactive`);
      }
    }

    const chUp = d.chassis.toUpperCase();
    const enUp = d.engineNo.toUpperCase();
    let isDuplicate = false;

    if (chUp) {
      if (existingChassis.has(chUp)) {
        isDuplicate = true;
        errs.push(`Chassis already exists in DB (${existingChassis.get(chUp)})`);
      } else if (seenChassis.has(chUp)) {
        isDuplicate = true;
        errs.push(`Duplicate Chassis in Excel (same as Row ${seenChassis.get(chUp)})`);
      } else {
        seenChassis.set(chUp, item.row);
      }
    }
    if (enUp) {
      if (existingEngine.has(enUp)) {
        isDuplicate = true;
        errs.push(`Engine No already exists in DB (${existingEngine.get(enUp)})`);
      } else if (seenEngine.has(enUp)) {
        isDuplicate = true;
        errs.push(`Duplicate Engine No in Excel (same as Row ${seenEngine.get(enUp)})`);
      } else {
        seenEngine.set(enUp, item.row);
      }
    }

    let status = "READY";
    if (parsed.missingRequiredHeaders.length) {
      status = "ERROR";
      errs.unshift("Missing required column heading(s)");
      errorCount++;
    } else if (errs.length) {
      status = isDuplicate ? "DUPLICATE" : "ERROR";
      if (isDuplicate) duplicateCount++;
      else errorCount++;
    } else {
      validCount++;
      for (const m of MASTER_FIELD_META) {
        if (d[m.key] && registerNewMaster(m.type, m.label, d[m.key])) {
          newMasterFlags.push(`${m.label}: ${clean(d[m.key], 60)}`);
        }
      }
    }

    rows.push({
      row: item.row,
      status,
      messages: errs,
      new_masters: newMasterFlags,
      data: d
    });
  }

  return {
    sheet_name: parsed.sheetName,
    total_rows: rows.length,
    valid_count: validCount,
    duplicate_count: duplicateCount,
    error_count: errorCount,
    missing_required_headers: parsed.missingRequiredHeaders,
    unknown_headers: parsed.unknownHeaders,
    new_masters: Array.from(newMastersMap.values()),
    rows
  };
}

// =====================================================================
// EXISTING LINKED HELPERS (Preserved untouched)
// =====================================================================
async function ensureVehicle(pool, companyId, id) {
  const r = await pool.query("SELECT vehicle_id FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2", [companyId, id]);
  if (!r.rowCount) throw Object.assign(new Error("VEHICLE NOT FOUND"), { statusCode: 404 });
}
async function addRegistration(client, cid, vid, a, actor, reason) {
  const type = clean(a.registration_type, 20).toUpperCase(), number = clean(a.registration_number, 40).toUpperCase();
  if (!["TEMPORARY", "PERMANENT"].includes(type) || !number) throw Object.assign(new Error("REGISTRATION TYPE AND NUMBER ARE REQUIRED"), { statusCode: 400 });
  await client.query("UPDATE public.mst_vehicle_registrations SET is_current=FALSE,change_reason=COALESCE($4,change_reason) WHERE company_id=$1 AND vehicle_id=$2 AND registration_type=$3 AND is_current=TRUE", [cid, vid, type, clean(reason, 500) || null]);
  const r = await client.query("INSERT INTO public.mst_vehicle_registrations(company_id,vehicle_id,registration_type,registration_number,issue_date,valid_until,registration_state,registering_authority,rc_reference,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
    [cid, vid, type, number, date(a.issue_date), date(a.valid_until), clean(a.registration_state, 100) || null, clean(a.registering_authority, 160) || null, clean(a.rc_reference, 120) || null, clean(reason, 500) || null, actor]);
  const effective = await client.query("SELECT registration_number,registration_state,registering_authority,issue_date,rc_reference FROM public.mst_vehicle_registrations WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE AND (valid_until IS NULL OR valid_until>=CURRENT_DATE) ORDER BY CASE registration_type WHEN 'PERMANENT' THEN 1 ELSE 2 END LIMIT 1", [cid, vid]);
  const e = effective.rows[0] || {};
  await client.query("UPDATE public.mst_vehicles SET registration_no=$3,registration_date=$4,registration_state=$5,registering_authority=$6,rc_reference=$7,modified_at=NOW(),modified_by=$8 WHERE company_id=$1 AND vehicle_id=$2", [cid, vid, e.registration_number || null, e.issue_date || null, e.registration_state || null, e.registering_authority || null, e.rc_reference || null, actor]);
  return r.rows[0];
}
async function addAcquisition(client, cid, vid, a, actor) {
  if (!a || !Object.values(a).some(v => v !== null && v !== undefined && String(v).trim() !== "")) return null;
  const type = clean(a.acquisition_type || "PURCHASE", 20).toUpperCase();
  if (!["PURCHASE", "TRANSFER", "LEASE", "OTHER"].includes(type)) throw Object.assign(new Error("INVALID ACQUISITION TYPE"), { statusCode: 400 });
  const n = ["taxable_value", "cgst_amount", "sgst_amount", "igst_amount", "total_amount"].map(k => num(a[k]));
  if (n.some(v => v !== null && (!Number.isFinite(v) || v < 0))) throw Object.assign(new Error("ACQUISITION AMOUNTS MUST BE ZERO OR POSITIVE"), { statusCode: 400 });
  const r = await client.query("INSERT INTO public.mst_vehicle_acquisitions(company_id,vehicle_id,acquisition_type,acquisition_date,invoice_number,invoice_date,seller_supplier_name,seller_gstin,taxable_value,cgst_amount,sgst_amount,igst_amount,total_amount,purchase_order_reference,currency_code,remarks,created_by,modified_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17) RETURNING *",
    [cid, vid, type, date(a.acquisition_date), clean(a.invoice_number, 100) || null, date(a.invoice_date), clean(a.seller_supplier_name, 180) || null, clean(a.seller_gstin, 15).toUpperCase() || null, ...n, clean(a.purchase_order_reference, 100) || null, clean(a.currency_code || "INR", 3).toUpperCase(), clean(a.remarks, 2000) || null, actor]);
  return r.rows[0];
}
async function setOwner(client, cid, vid, a, actor, asset = false) {
  if (!a || !clean(asset ? a.asset_owner_name : a.owner_name, 180)) return null;
  if (asset) {
    const name = clean(a.asset_owner_name, 180);
    await client.query("UPDATE public.mst_vehicle_asset_ownership SET is_current=FALSE,effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE", [cid, vid, date(a.effective_from)]);
    const r = await client.query("INSERT INTO public.mst_vehicle_asset_ownership(company_id,vehicle_id,asset_owner_name,asset_owner_type,effective_from,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [cid, vid, name, clean(a.asset_owner_type, 30) || null, date(a.effective_from) || new Date().toISOString().slice(0, 10), clean(a.change_reason, 500) || null, actor]);
    return r.rows[0];
  }
  const name = clean(a.owner_name, 180);
  await client.query("UPDATE public.mst_vehicle_ownership_history SET is_current=FALSE,effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE", [cid, vid, date(a.effective_from)]);
  const r = await client.query("INSERT INTO public.mst_vehicle_ownership_history(company_id,vehicle_id,owner_name,owner_type,owner_pan,owner_gstin,effective_from,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [cid, vid, name, clean(a.owner_type, 30) || "OTHER", clean(a.owner_pan, 10).toUpperCase() || null, clean(a.owner_gstin, 15).toUpperCase() || null, date(a.effective_from) || new Date().toISOString().slice(0, 10), clean(a.change_reason, 500) || null, actor]);
  return r.rows[0];
}

// Resolve all master IDs & text fields on manual Save (auto-creates brand-new master values!)
async function resolveMasterRefsForSave(client, cid, b, actor) {
  const out = { ...b };
  const createdMasters = [];

  if (!out.manufacturer_id && clean(out.manufacturer_name, 120)) {
    const m = await ensureManufacturer(client, cid, out.manufacturer_name, actor);
    out.manufacturer_id = m.id;
    if (m.created) createdMasters.push(`Manufacturer: ${m.name}`);
  }
  if (!out.manufacturer_id) {
    throw Object.assign(new Error("Manufacturer is required."), { statusCode: 400 });
  }

  const fkMap = [
    ["original_vehicle_category_id", "category_name", "VEHICLE_CATEGORY", "Vehicle Category"],
    ["original_fuel_type_id", "fuel_type_name", "FUEL_TYPE", "Fuel Type"],
    ["original_engine_type_id", "engine_type_name", "ENGINE_TYPE", "Engine Type"],
    ["original_axle_configuration_id", "axle_configuration_name", "AXLE_CONFIGURATION", "Axle Configuration"],
    ["original_transmission_type_id", "transmission_type_name", "TRANSMISSION_TYPE", "Transmission Type"],
    ["original_vehicle_class_id", "vehicle_class_name", "VEHICLE_CLASS", "Vehicle Class"]
  ];

  for (const [idKey, nameKey, optType, label] of fkMap) {
    const rawName = clean(out[nameKey] || (idKey === "original_vehicle_class_id" ? out.original_factory_class : ""), 120);
    if (!out[idKey] && rawName) {
      const ref = await ensureRefOption(client, cid, optType, rawName, actor);
      out[idKey] = ref.id;
      if (idKey === "original_vehicle_class_id") out.original_factory_class = ref.name;
      if (ref.created) createdMasters.push(`${label}: ${ref.name}`);
    }
  }

  // Also persist Model / Variant / Plant text suggestions into mst_vehicle_reference_options
  for (const [fieldKey, optType, label] of [
    ["model_name", "VEHICLE_MODEL", "Model"],
    ["variant", "VEHICLE_VARIANT", "Variant"],
    ["manufacturing_plant", "MANUFACTURING_PLANT", "Manufacturing Plant"]
  ]) {
    const txt = clean(out[fieldKey], 120);
    if (txt) {
      const ref = await ensureRefOption(client, cid, optType, txt, actor);
      if (ref.created) createdMasters.push(`${label}: ${ref.name}`);
    }
  }

  return { body: out, createdMasters };
}

async function deleteVehicleSafe(pool, cid, vid) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const veh = await client.query("SELECT vehicle_id, vehicle_code FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2 FOR UPDATE", [cid, vid]);
    if (!veh.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, status: 404, message: "Vehicle not found." };
    }
    const deps = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM public.mst_vehicle_registrations WHERE company_id=$1 AND vehicle_id=$2) AS regs,
        (SELECT COUNT(*)::int FROM public.mst_vehicle_acquisitions WHERE company_id=$1 AND vehicle_id=$2) AS acqs,
        (SELECT COUNT(*)::int FROM public.mst_vehicle_ownership_history WHERE company_id=$1 AND vehicle_id=$2) AS owners,
        (SELECT COUNT(*)::int FROM public.mst_vehicle_asset_ownership WHERE company_id=$1 AND vehicle_id=$2) AS asset_owners,
        (SELECT COUNT(*)::int FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2) AS docs,
        (SELECT COUNT(*)::int FROM public.mst_vehicle_verification_checks WHERE company_id=$1 AND vehicle_id=$2) AS checks
    `, [cid, vid]);
    const c = deps.rows[0] || {};
    const linkedLabels = [];
    if (c.regs) linkedLabels.push(`${c.regs} registration(s)`);
    if (c.acqs) linkedLabels.push(`${c.acqs} acquisition(s)`);
    if (c.owners || c.asset_owners) linkedLabels.push("ownership record(s)");
    if (c.docs) linkedLabels.push(`${c.docs} document(s)`);
    if (c.checks) linkedLabels.push("verification check(s)");

    if (linkedLabels.length) {
      await client.query("ROLLBACK");
      return {
        ok: false,
        status: 409,
        message: `Cannot delete ${veh.rows[0].vehicle_code}: linked to ${linkedLabels.join(", ")}. Set Status to Inactive instead.`
      };
    }

    await client.query("DELETE FROM public.mst_vehicle_identity_audit WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
    await client.query("DELETE FROM public.mst_vehicle_approval_history WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
    await client.query("DELETE FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
    await client.query("COMMIT");
    return { ok: true, vehicle_code: veh.rows[0].vehicle_code };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

// =====================================================================
// MAIN ROUTER
// =====================================================================
module.exports = async function vehicleFoundationApi({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
  try {
    const cid = Number(session?.companyId), actor = Number(user?.user_id);
    if (session?.mode !== "admin" || !Number.isSafeInteger(cid) || cid < 1 || !await hasCompanyAccess(user, cid)) {
      return deny(res, 403, "COMPANY ACCESS DENIED");
    }
    if (!Number.isSafeInteger(actor) || actor < 1) {
      return deny(res, 401, "VALID ERP USER SESSION REQUIRED");
    }

    await ensureVehicleSecurityRegistration(pool);
    const isApprover = user?.is_super_admin === true || await checkVehicleAction(pool, user, cid, "APPROVE");
    const protectKey = process.env.VEHICLE_EXCEL_PROTECT_KEY || "";

    // -----------------------------------------------------------------
    // GET /api/vehicle-foundation/permissions (RBAC-ready capability map)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/permissions" && req.method === "GET") {
      const perms = await resolveVehiclePermissions(pool, user, cid);
      return sendJson(res, 200, { success: true, ...perms });
    }

    // -----------------------------------------------------------------
    // GET /api/vehicle-foundation/excel-template (Protected header + live dropdowns)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/excel-template" && req.method === "GET") {
      if (!await checkVehicleAction(pool, user, cid, "TEMPLATE_DOWNLOAD")) {
        return deny(res, 403, "ACCESS DENIED: TEMPLATE DOWNLOAD NOT PERMITTED");
      }

      const [mfrRes, refRes] = await Promise.all([
        pool.query("SELECT manufacturer_name FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND status='Active' ORDER BY manufacturer_name", [cid]),
        pool.query("SELECT option_type, option_name FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND status='Active' ORDER BY option_type, option_name", [cid])
      ]);
      const refsByType = new Map();
      for (const r of refRes.rows) {
        if (!refsByType.has(r.option_type)) refsByType.set(r.option_type, []);
        refsByType.get(r.option_type).push(r.option_name);
      }

      const wb = new ExcelJS.Workbook();
      wb.creator = "RAJA ERP";
      wb.subject = "GEN-001 Vehicle Core Identity Import Template";
      wb.description = "RAJA_ERP_GEN001_V2";
      wb.created = new Date();

      const ws = wb.addWorksheet("Vehicle Technical Data");
      ws.columns = EXCEL_COLUMNS.map(c => ({ header: c.header, key: c.key, width: c.width }));

      // Styled, locked header row
      const hdrRow = ws.getRow(1);
      hdrRow.height = 30;
      EXCEL_COLUMNS.forEach((col, idx) => {
        const cell = hdrRow.getCell(idx + 1);
        cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: col.required ? "FF0F172A" : "FF1E4E79" }
        };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        cell.border = {
          top: { style: "thin", color: { argb: "FF334155" } },
          bottom: { style: "medium", color: { argb: "FF0D9488" } },
          left: { style: "thin", color: { argb: "FF475569" } },
          right: { style: "thin", color: { argb: "FF475569" } }
        };
        cell.protection = { locked: true };
        if (col.note) cell.note = col.note;
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: "A1", to: colLetter(EXCEL_COLUMNS.length) + "1" };

      // Build hidden protected _Masters sheet for live Excel dropdown suggestions
      const ms = wb.addWorksheet("_Masters", { state: "hidden" });
      const masterListCol = {};
      let mColIdx = 1;
      for (const col of EXCEL_COLUMNS) {
        let items = null;
        if (col.masterType === "MANUFACTURER") items = mfrRes.rows.map(x => x.manufacturer_name);
        else if (col.masterType) items = refsByType.get(col.masterType) || [];
        else if (col.staticList) items = col.staticList;
        if (!items) continue;
        const letter = colLetter(mColIdx);
        ms.getCell(1, mColIdx).value = col.header.replace(/\s*\*$/, "");
        ms.getCell(1, mColIdx).font = { bold: true };
        items.slice(0, 500).forEach((val, rIdx) => {
          ms.getCell(rIdx + 2, mColIdx).value = val;
        });
        const maxRow = Math.max(2, Math.min(items.length + 1, 501));
        if (items.length > 0) {
          masterListCol[col.key] = `'_Masters'!$${letter}$2:$${letter}$${maxRow}`;
        }
        mColIdx++;
      }

      // Unlock data entry cells (rows 2..1000) & attach soft dropdown validation
      const maxDataRow = 1000;
      for (let r = 2; r <= maxDataRow; r++) {
        const row = ws.getRow(r);
        EXCEL_COLUMNS.forEach((col, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          cell.protection = { locked: false };
          cell.font = { name: "Calibri", size: 10.5, color: { argb: "FF0F172A" } };
          if (masterListCol[col.key]) {
            cell.dataValidation = {
              type: "list",
              allowBlank: true,
              showInputMessage: true,
              promptTitle: col.header.replace(/\s*\*$/, ""),
              prompt: col.staticList ? "Choose from list." : "Choose an existing value or type a new one (auto-saved on import).",
              showErrorMessage: false,
              formulae: [masterListCol[col.key]]
            };
          } else if (col.key === "year") {
            cell.numFmt = "0";
          }
        });
      }

      // Protect worksheet so Row 1 headers cannot be accidentally altered or deleted
      await ws.protect(protectKey, {
        selectLockedCells: true,
        selectUnlockedCells: true,
        formatCells: true,
        formatColumns: true,
        formatRows: true,
        insertRows: true,
        deleteRows: true,
        sort: true,
        autoFilter: true
      });
      await ms.protect(protectKey, { selectLockedCells: false, selectUnlockedCells: false });

      // Protected Instructions sheet
      const guide = wb.addWorksheet("Instructions");
      guide.columns = [{ width: 112 }];
      const guideLines = [
        ["RAJA ERP · GEN-001 Vehicle Core Identity Register — Excel Import Guide"],
        [""],
        ["1. Fill one vehicle per row in the 'Vehicle Technical Data' sheet starting from Row 2."],
        ["2. Header Row (Row 1) is PROTECTED so column headings cannot be accidentally changed or deleted."],
        ["3. Required columns (marked with *): Manufacturer *, Model *, Manufacturing Year *, Chassis Number / VIN *, Engine Number *."],
        ["4. Smart Master Sync: You may pick from dropdown suggestions OR type brand-new values for Manufacturer, Category, Model, Variant, Plant, Class, Fuel, Engine, Axle, and Transmission. New values are automatically saved into the database on import so future manual entries get them as suggestions!"],
        ["5. Extra/custom columns added beyond the template will be safely ignored with a warning in the Preview screen."],
        ["6. Duplicate Chassis Numbers or Engine Numbers (within Excel or already in the database) are automatically detected and skipped."],
        ["7. Safe Two-Step Upload: Uploading an Excel file opens a Preview first — NO data enters the database until you click 'Import Valid Rows'."]
      ];
      guideLines.forEach((rowArr, i) => {
        const r = guide.addRow(rowArr);
        r.getCell(1).font = i === 0
          ? { name: "Calibri", size: 14, bold: true, color: { argb: "FF0F172A" } }
          : { name: "Calibri", size: 11, color: { argb: "FF334155" } };
        r.height = i === 0 ? 28 : 22;
        r.getCell(1).alignment = { vertical: "middle", wrapText: true };
      });
      await guide.protect(protectKey, { selectLockedCells: true, selectUnlockedCells: false });

      const buffer = await wb.xlsx.writeBuffer();
      return sendJson(res, 200, {
        success: true,
        file_name: "RAJA_ERP_Vehicle_Core_Identity_Template.xlsx",
        file_base64: Buffer.from(buffer).toString("base64")
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vehicle-foundation/excel-preview (Step 1: ZERO DB writes!)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/excel-preview" && req.method === "POST") {
      if (!await checkVehicleAction(pool, user, cid, "IMPORT_EXCEL")) {
        return deny(res, 403, "ACCESS DENIED: EXCEL IMPORT NOT PERMITTED");
      }
      const b = await readBody(req, 12 * 1024 * 1024);
      const analysis = await analyzeVehicleImport(pool, cid, b.file_base64);
      return sendJson(res, 200, {
        success: true,
        file_name: clean(b.file_name, 200) || "vehicles.xlsx",
        ...analysis
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vehicle-foundation/excel-import (Step 2: Explicit commit + auto-create masters!)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/excel-import" && req.method === "POST") {
      if (!await checkVehicleAction(pool, user, cid, "IMPORT_EXCEL")) {
        return deny(res, 403, "ACCESS DENIED: EXCEL IMPORT NOT PERMITTED");
      }
      const b = await readBody(req, 12 * 1024 * 1024);
      const analysis = await analyzeVehicleImport(pool, cid, b.file_base64);
      if (analysis.missing_required_headers.length) {
        return fail(res, 400, "Missing required column heading(s): " + analysis.missing_required_headers.join(", "), {
          missing_required_headers: analysis.missing_required_headers
        });
      }

      const selectedSet = Array.isArray(b.selected_rows) && b.selected_rows.length
        ? new Set(b.selected_rows.map(Number))
        : null;

      const imported = [];
      const errors = [];
      const createdMastersSet = new Set();

      for (const item of analysis.rows) {
        if (selectedSet && !selectedSet.has(item.row)) continue;
        if (item.status !== "READY") {
          errors.push({ row: item.row, message: item.messages.join("; ") || "Row skipped" });
          continue;
        }
        const dRaw = item.data;
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const mfr = await ensureManufacturer(client, cid, dRaw.manufacturer, actor);
          if (mfr.created) createdMastersSet.add(`Manufacturer: ${mfr.name}`);

          const cat = await ensureRefOption(client, cid, "VEHICLE_CATEGORY", dRaw.category, actor);
          if (cat.created) createdMastersSet.add(`Category: ${cat.name}`);
          const mdl = await ensureRefOption(client, cid, "VEHICLE_MODEL", dRaw.model, actor);
          if (mdl.created) createdMastersSet.add(`Model: ${mdl.name}`);
          const vrt = await ensureRefOption(client, cid, "VEHICLE_VARIANT", dRaw.variant, actor);
          if (vrt.created) createdMastersSet.add(`Variant: ${vrt.name}`);
          const plt = await ensureRefOption(client, cid, "MANUFACTURING_PLANT", dRaw.plant, actor);
          if (plt.created) createdMastersSet.add(`Plant: ${plt.name}`);
          const vcl = await ensureRefOption(client, cid, "VEHICLE_CLASS", dRaw.vclass, actor);
          if (vcl.created) createdMastersSet.add(`Vehicle Class: ${vcl.name}`);
          const ful = await ensureRefOption(client, cid, "FUEL_TYPE", dRaw.fuel, actor);
          if (ful.created) createdMastersSet.add(`Fuel Type: ${ful.name}`);
          const eng = await ensureRefOption(client, cid, "ENGINE_TYPE", dRaw.engine, actor);
          if (eng.created) createdMastersSet.add(`Engine Type: ${eng.name}`);
          const axl = await ensureRefOption(client, cid, "AXLE_CONFIGURATION", dRaw.axle, actor);
          if (axl.created) createdMastersSet.add(`Axle Config: ${axl.name}`);
          const trn = await ensureRefOption(client, cid, "TRANSMISSION_TYPE", dRaw.transmission, actor);
          if (trn.created) createdMastersSet.add(`Transmission: ${trn.name}`);

          const d = coreInput({
            manufacturer_id: mfr.id,
            model_name: mdl.name || dRaw.model,
            variant: vrt.name || dRaw.variant,
            manufacturing_year: dRaw.year,
            manufacturing_plant: plt.name || dRaw.plant,
            original_manufacturing_country: dRaw.country,
            chassis_no: dRaw.chassis,
            engine_no: dRaw.engineNo,
            original_factory_variant: vrt.name || dRaw.variant,
            original_factory_class: vcl.name || dRaw.vclass,
            original_vehicle_class_id: vcl.id,
            vehicle_colour: dRaw.colour,
            original_vehicle_category_id: cat.id,
            original_fuel_type_id: ful.id,
            original_engine_type_id: eng.id,
            engine_capacity_cc: dRaw.cc,
            engine_power_value: dRaw.power,
            engine_power_unit: dRaw.powerUnit,
            original_axle_configuration_id: axl.id,
            original_axle_count: dRaw.axleCount,
            original_wheel_count: dRaw.wheelCount,
            original_transmission_type_id: trn.id,
            original_gvw_kg: dRaw.gvw,
            original_payload_kg: dRaw.payload,
            status: dRaw.status || "Active"
          });

          const cols = ["company_id", "registration_no", "chassis_no", "engine_no", "manufacturer_id", "model_name", "variant", "manufacturing_year", "manufacturing_plant", "original_fuel_type_id", "original_engine_type_id", "engine_capacity_cc", "engine_power_value", "engine_power_unit", "original_axle_configuration_id", "original_axle_count", "original_wheel_count", "original_transmission_type_id", "original_gvw_kg", "original_payload_kg", "original_vehicle_class_id", "original_vehicle_category_id", "original_factory_class", "original_factory_variant", "original_manufacturing_country", "vehicle_colour", "status", "verification_status", "record_stage", "approval_status", "created_by", "modified_by"];
          const vals = [cid, null, d.chassis_no, d.engine_no, d.manufacturer_id, d.model_name, d.variant, d.manufacturing_year, d.manufacturing_plant, d.original_fuel_type_id, d.original_engine_type_id, d.engine_capacity_cc, d.engine_power_value, d.engine_power_unit, d.original_axle_configuration_id, d.original_axle_count, d.original_wheel_count, d.original_transmission_type_id, d.original_gvw_kg, d.original_payload_kg, d.original_vehicle_class_id, d.original_vehicle_category_id, d.original_factory_class, d.original_factory_variant, d.original_manufacturing_country, d.vehicle_colour, d.status, "Pending", "DRAFT", "DRAFT", actor, actor];
          const params = vals.map((_, i) => "$" + (i + 1)).join(",");
          const saved = await client.query("INSERT INTO public.mst_vehicles(" + cols.join(",") + ") VALUES(" + params + ") RETURNING vehicle_id, vehicle_code", vals);
          await client.query("COMMIT");
          imported.push({ row: item.row, vehicle_code: saved.rows[0].vehicle_code, vehicle_id: saved.rows[0].vehicle_id });
        } catch (e) {
          try { await client.query("ROLLBACK"); } catch (_) {}
          errors.push({ row: item.row, message: dbMessage(e) });
        } finally {
          client.release();
        }
      }

      return sendJson(res, 200, {
        success: true,
        imported: imported.length,
        skipped: errors.length,
        created_masters: Array.from(createdMastersSet),
        unknown_headers: analysis.unknown_headers,
        vehicles: imported,
        errors
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vehicle-foundation/excel-export (Download Register Excel)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/excel-export" && req.method === "POST") {
      if (!await checkVehicleAction(pool, user, cid, "EXPORT_EXCEL")) {
        return deny(res, 403, "ACCESS DENIED: EXCEL EXPORT NOT PERMITTED");
      }
      const b = await readBody(req).catch(() => ({}));
      const ids = Array.isArray(b?.vehicle_ids) ? b.vehicle_ids.filter(x => UUID_RE.test(String(x || ""))) : [];
      const q = clean(b?.q, 100);
      const status = ["Active", "Inactive"].includes(b?.status) ? b.status : "";

      const baseSql = `
        SELECT v.*, m.manufacturer_name,
               ft.option_name AS original_fuel_type_name,
               et.option_name AS original_engine_type_name,
               ax.option_name AS original_axle_configuration_name,
               tt.option_name AS original_transmission_type_name,
               vc.option_name AS original_vehicle_class_name,
               cat.option_name AS original_vehicle_category_name
        FROM public.mst_vehicles v
        JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
        LEFT JOIN public.mst_vehicle_reference_options ft ON ft.company_id=v.company_id AND ft.option_id=v.original_fuel_type_id
        LEFT JOIN public.mst_vehicle_reference_options et ON et.company_id=v.company_id AND et.option_id=v.original_engine_type_id
        LEFT JOIN public.mst_vehicle_reference_options ax ON ax.company_id=v.company_id AND ax.option_id=v.original_axle_configuration_id
        LEFT JOIN public.mst_vehicle_reference_options tt ON tt.company_id=v.company_id AND tt.option_id=v.original_transmission_type_id
        LEFT JOIN public.mst_vehicle_reference_options vc ON vc.company_id=v.company_id AND vc.option_id=v.original_vehicle_class_id
        LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id
        WHERE v.company_id=$1
      `;
      let rows;
      if (ids.length) {
        const r = await pool.query(baseSql + " AND v.vehicle_id = ANY($2::uuid[]) ORDER BY v.vehicle_code ASC", [cid, ids]);
        rows = r.rows;
      } else {
        const r = await pool.query(
          baseSql + " AND ($2='' OR v.status=$2) AND ($3='' OR v.vehicle_code ILIKE '%'||$3||'%' OR v.chassis_no ILIKE '%'||$3||'%' OR v.engine_no ILIKE '%'||$3||'%' OR m.manufacturer_name ILIKE '%'||$3||'%' OR v.model_name ILIKE '%'||$3||'%') ORDER BY v.vehicle_code ASC",
          [cid, status, q]
        );
        rows = r.rows;
      }

      const wb = new ExcelJS.Workbook();
      wb.creator = "RAJA ERP";
      wb.subject = "Vehicle Core Identity Register Export";
      const ws = wb.addWorksheet("Vehicle Register");
      const exportCols = [
        { header: "Vehicle Core ID", key: "vehicle_code", width: 16 },
        { header: "Manufacturer", key: "manufacturer_name", width: 22 },
        { header: "Vehicle Category", key: "original_vehicle_category_name", width: 20 },
        { header: "Model", key: "model_name", width: 22 },
        { header: "Variant", key: "variant", width: 20 },
        { header: "Manufacturing Year", key: "manufacturing_year", width: 16 },
        { header: "Manufacturing Plant", key: "manufacturing_plant", width: 22 },
        { header: "Manufacturing Country", key: "original_manufacturing_country", width: 20 },
        { header: "Chassis Number / VIN", key: "chassis_no", width: 26 },
        { header: "Engine Number", key: "engine_no", width: 22 },
        { header: "Vehicle Class", key: "vehicle_class_display", width: 18 },
        { header: "Fuel Type", key: "original_fuel_type_name", width: 16 },
        { header: "Engine Type", key: "original_engine_type_name", width: 18 },
        { header: "Engine Capacity (CC)", key: "engine_capacity_cc", width: 18 },
        { header: "Engine Power", key: "engine_power_value", width: 14 },
        { header: "Power Unit", key: "engine_power_unit", width: 12 },
        { header: "Axle Configuration", key: "original_axle_configuration_name", width: 18 },
        { header: "Axle Count", key: "original_axle_count", width: 12 },
        { header: "Wheel Count", key: "original_wheel_count", width: 12 },
        { header: "Transmission Type", key: "original_transmission_type_name", width: 18 },
        { header: "GVW (kg)", key: "original_gvw_kg", width: 14 },
        { header: "Payload (kg)", key: "original_payload_kg", width: 14 },
        { header: "Vehicle Colour", key: "vehicle_colour", width: 16 },
        { header: "Status", key: "status", width: 12 }
      ];
      ws.columns = exportCols;
      const hr = ws.getRow(1);
      hr.height = 28;
      hr.eachCell(c => {
        c.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
        c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        c.border = { bottom: { style: "medium", color: { argb: "FF0D9488" } } };
      });
      rows.forEach((r, idx) => {
        const added = ws.addRow({
          ...r,
          variant: r.original_factory_variant || r.variant || "",
          vehicle_class_display: r.original_factory_class || r.original_vehicle_class_name || "",
          engine_capacity_cc: r.engine_capacity_cc != null ? Number(r.engine_capacity_cc) : "",
          engine_power_value: r.engine_power_value != null ? Number(r.engine_power_value) : "",
          original_axle_count: r.original_axle_count != null ? Number(r.original_axle_count) : "",
          original_wheel_count: r.original_wheel_count != null ? Number(r.original_wheel_count) : "",
          original_gvw_kg: r.original_gvw_kg != null ? Number(r.original_gvw_kg) : "",
          original_payload_kg: r.original_payload_kg != null ? Number(r.original_payload_kg) : ""
        });
        if (idx % 2 === 1) {
          added.eachCell(c => {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
          });
        }
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: "A1", to: colLetter(exportCols.length) + "1" };

      const today = new Date().toISOString().slice(0, 10);
      const buffer = await wb.xlsx.writeBuffer();
      return sendJson(res, 200, {
        success: true,
        count: rows.length,
        file_name: `RAJA_ERP_Vehicles_${today}.xlsx`,
        file_base64: Buffer.from(buffer).toString("base64")
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vehicle-foundation/bulk-delete (Safe delete selected rows)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation/bulk-delete" && req.method === "POST") {
      if (!await checkVehicleAction(pool, user, cid, "DELETE")) {
        return deny(res, 403, "ACCESS DENIED: DELETE VEHICLE NOT PERMITTED");
      }
      const b = await readBody(req);
      const ids = Array.isArray(b?.vehicle_ids) ? [...new Set(b.vehicle_ids.filter(x => UUID_RE.test(String(x || ""))))] : [];
      if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE VEHICLE TO DELETE");
      const deleted = [], blocked = [];
      for (const vid of ids) {
        const result = await deleteVehicleSafe(pool, cid, vid);
        if (result.ok) deleted.push(result.vehicle_code);
        else blocked.push({ vehicle_id: vid, message: result.message });
      }
      return sendJson(res, 200, {
        success: true,
        deleted_count: deleted.length,
        deleted_codes: deleted,
        blocked
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vehicle-foundation (Manual Create — auto-creates new master values!)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vehicle-foundation" && req.method === "POST") {
      if (!await checkVehicleAction(pool, user, cid, "ENTRY")) {
        return deny(res, 403, "ACCESS DENIED: CREATE VEHICLE NOT PERMITTED");
      }
      const rawBody = await readBody(req);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { body: resolved, createdMasters } = await resolveMasterRefsForSave(client, cid, rawBody, actor);
        const d = coreInput(resolved);

        const maker = await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'", [cid, d.manufacturer_id]);
        if (!maker.rowCount) throw Object.assign(new Error("Select or enter a valid manufacturer."), { statusCode: 400 });

        const refs = [["FUEL_TYPE", d.original_fuel_type_id], ["ENGINE_TYPE", d.original_engine_type_id], ["AXLE_CONFIGURATION", d.original_axle_configuration_id], ["TRANSMISSION_TYPE", d.original_transmission_type_id], ["VEHICLE_CLASS", d.original_vehicle_class_id], ["VEHICLE_CATEGORY", d.original_vehicle_category_id]];
        for (const [t, id] of refs) {
          if (id) {
            const q = await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'", [cid, t, id]);
            if (!q.rowCount) throw Object.assign(new Error("Select or enter a valid " + t.replace(/_/g, " ").toLowerCase() + "."), { statusCode: 400 });
          }
        }
        const cols = ["company_id", "registration_no", "chassis_no", "engine_no", "manufacturer_id", "model_name", "variant", "manufacturing_year", "manufacturing_plant", "original_fuel_type_id", "original_engine_type_id", "engine_capacity_cc", "engine_power_value", "engine_power_unit", "original_axle_configuration_id", "original_axle_count", "original_wheel_count", "original_transmission_type_id", "original_gvw_kg", "original_payload_kg", "original_vehicle_class_id", "original_vehicle_category_id", "original_factory_class", "original_factory_variant", "original_manufacturing_country", "vehicle_colour", "status", "verification_status", "record_stage", "approval_status", "created_by", "modified_by"];
        const vals = [cid, d.registration_no, d.chassis_no, d.engine_no, d.manufacturer_id, d.model_name, d.variant, d.manufacturing_year, d.manufacturing_plant, d.original_fuel_type_id, d.original_engine_type_id, d.engine_capacity_cc, d.engine_power_value, d.engine_power_unit, d.original_axle_configuration_id, d.original_axle_count, d.original_wheel_count, d.original_transmission_type_id, d.original_gvw_kg, d.original_payload_kg, d.original_vehicle_class_id, d.original_vehicle_category_id, d.original_factory_class, d.original_factory_variant, d.original_manufacturing_country, d.vehicle_colour, d.status, "Pending", "DRAFT", "DRAFT", actor, actor];
        const params = vals.map((_, i) => "$" + (i + 1)).join(",");
        const v = (await client.query("INSERT INTO public.mst_vehicles(" + cols.join(",") + ") VALUES(" + params + ") RETURNING *", vals)).rows[0];
        for (const reg of (Array.isArray(rawBody.registrations) ? rawBody.registrations : [])) await addRegistration(client, cid, v.vehicle_id, reg, actor, "Initial registration record");
        if (rawBody.acquisition) await addAcquisition(client, cid, v.vehicle_id, rawBody.acquisition, actor);
        if (rawBody.owner) await setOwner(client, cid, v.vehicle_id, rawBody.owner, actor, false);
        if (rawBody.asset_owner) await setOwner(client, cid, v.vehicle_id, rawBody.asset_owner, actor, true);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, vehicle: v, created_masters: createdMasters });
      } catch (e) {
        try { await client.query("ROLLBACK"); } catch (_) {}
        throw e;
      } finally {
        client.release();
      }
    }

    if (urlPath === "/api/vehicle-document-types" && req.method === "GET") {
      const p = new URL(req.url, "http://localhost").searchParams, category = clean(p.get("category"), 40).toUpperCase();
      const r = await pool.query("SELECT document_type_id,document_category,document_type_name,is_mandatory,requires_validity,status FROM public.mst_vehicle_document_types WHERE company_id=$1 AND status='Active' AND ($2='' OR document_category=$2) ORDER BY document_category,document_type_name", [cid, category]);
      return sendJson(res, 200, { success: true, types: r.rows });
    }
    if (urlPath === "/api/vehicle-document-types" && req.method === "POST") {
      const b = await readBody(req), category = clean(b.document_category || "OTHER", 40).toUpperCase(), name = clean(b.document_type_name, 120);
      if (!name) return deny(res, 400, "DOCUMENT TYPE NAME IS REQUIRED");
      const r = await pool.query("INSERT INTO public.mst_vehicle_document_types(company_id,document_category,document_type_name,is_mandatory,requires_validity,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING document_type_id,document_category,document_type_name,is_mandatory,requires_validity,status", [cid, category, name, b.is_mandatory === true, b.requires_validity === true, actor]);
      return sendJson(res, 201, { success: true, type: r.rows[0] });
    }

    const m = urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)(?:\/(registrations|acquisition|ownership|asset-owner|documents|verification|approval|history|documents\/([0-9a-f-]+)\/file|documents\/([0-9a-f-]+)\/verify))?$/i);
    if (!m) return false;
    const vid = uuid(m[1]), action = m[2] || "record";

    // DELETE /api/vehicle-foundation/:id (Safe delete)
    if (req.method === "DELETE" && action === "record") {
      if (!await checkVehicleAction(pool, user, cid, "DELETE")) {
        return deny(res, 403, "ACCESS DENIED: DELETE VEHICLE NOT PERMITTED");
      }
      const del = await deleteVehicleSafe(pool, cid, vid);
      if (!del.ok) return deny(res, del.status, del.message);
      return sendJson(res, 200, { success: true, vehicle_code: del.vehicle_code, message: `Deleted ${del.vehicle_code}.` });
    }

    if (req.method === "GET" && action === "record") {
      if (!await checkVehicleAction(pool, user, cid, "VIEW")) {
        return deny(res, 403, "ACCESS DENIED: VIEW VEHICLE NOT PERMITTED");
      }
      const core = await pool.query("SELECT v.*,m.manufacturer_name,m.manufacturer_code,ft.option_name AS original_fuel_type_name,et.option_name AS original_engine_type_name,ax.option_name AS original_axle_configuration_name,tt.option_name AS original_transmission_type_name,vc.option_name AS original_vehicle_class_name,cat.option_name AS original_vehicle_category_name,cu.full_name AS created_by_name,mu.full_name AS modified_by_name FROM public.mst_vehicles v JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id LEFT JOIN public.mst_vehicle_reference_options ft ON ft.company_id=v.company_id AND ft.option_id=v.original_fuel_type_id LEFT JOIN public.mst_vehicle_reference_options et ON et.company_id=v.company_id AND et.option_id=v.original_engine_type_id LEFT JOIN public.mst_vehicle_reference_options ax ON ax.company_id=v.company_id AND ax.option_id=v.original_axle_configuration_id LEFT JOIN public.mst_vehicle_reference_options tt ON tt.company_id=v.company_id AND tt.option_id=v.original_transmission_type_id LEFT JOIN public.mst_vehicle_reference_options vc ON vc.company_id=v.company_id AND vc.option_id=v.original_vehicle_class_id LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id LEFT JOIN public.user_master cu ON cu.user_id=v.created_by LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by WHERE v.company_id=$1 AND v.vehicle_id=$2", [cid, vid]);
      if (!core.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
      const queries = await Promise.all([
        pool.query("SELECT * FROM public.mst_vehicle_registrations WHERE company_id=$1 AND vehicle_id=$2 ORDER BY CASE WHEN valid_until IS NOT NULL AND valid_until<CURRENT_DATE THEN 3 WHEN registration_type='PERMANENT' THEN 1 ELSE 2 END,created_at DESC", [cid, vid]),
        pool.query("SELECT * FROM public.mst_vehicle_acquisitions WHERE company_id=$1 AND vehicle_id=$2 ORDER BY acquisition_date DESC NULLS LAST,created_at DESC", [cid, vid]),
        pool.query("SELECT * FROM public.mst_vehicle_ownership_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY effective_from DESC", [cid, vid]),
        pool.query("SELECT * FROM public.mst_vehicle_asset_ownership WHERE company_id=$1 AND vehicle_id=$2 ORDER BY effective_from DESC", [cid, vid]),
        pool.query("SELECT document_id,document_code,document_category,document_type_id,document_name,document_number,document_date,issuing_authority,valid_from,valid_until,copy_type,verification_status,original_filename,content_type,file_size_bytes,file_sha256,remarks,uploaded_at,uploaded_by,verified_at,verified_by,verification_remarks FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 ORDER BY uploaded_at DESC", [cid, vid]),
        pool.query("SELECT * FROM public.mst_vehicle_verification_checks WHERE company_id=$1 AND vehicle_id=$2 ORDER BY check_code", [cid, vid]),
        pool.query("SELECT * FROM public.mst_vehicle_approval_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY event_at DESC", [cid, vid]),
        pool.query("SELECT a.audit_id,a.field_name,a.old_value,a.new_value,a.change_reason,a.changed_at,a.changed_by,u.full_name AS changed_by_name FROM public.mst_vehicle_identity_audit a LEFT JOIN public.user_master u ON u.user_id=a.changed_by WHERE a.company_id=$1 AND a.vehicle_id=$2 ORDER BY a.changed_at DESC LIMIT 200", [cid, vid])
      ]);
      return sendJson(res, 200, { success: true, vehicle: core.rows[0], registrations: queries[0].rows, acquisitions: queries[1].rows, owners: queries[2].rows, asset_owners: queries[3].rows, documents: queries[4].rows, checks: queries[5].rows, approvals: queries[6].rows, audit: queries[7].rows });
    }

    await ensureVehicle(pool, cid, vid);

    if (req.method === "PUT" && action === "record") {
      if (!await checkVehicleAction(pool, user, cid, "EDIT")) {
        return deny(res, 403, "ACCESS DENIED: EDIT VEHICLE NOT PERMITTED");
      }
      const rawBody = await readBody(req), client = await pool.connect();
      try {
        await client.query("BEGIN");
        const oldR = await client.query("SELECT * FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2 FOR UPDATE", [cid, vid]);
        if (!oldR.rowCount) throw Object.assign(new Error("VEHICLE NOT FOUND"), { statusCode: 404 });
        const old = oldR.rows[0];
        const { body: resolved, createdMasters } = await resolveMasterRefsForSave(client, cid, rawBody, actor);
        const d = coreInput(resolved);

        const maker = await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'", [cid, d.manufacturer_id]);
        if (!maker.rowCount) throw Object.assign(new Error("Select or enter a valid manufacturer."), { statusCode: 400 });
        const refs = [["FUEL_TYPE", d.original_fuel_type_id], ["ENGINE_TYPE", d.original_engine_type_id], ["AXLE_CONFIGURATION", d.original_axle_configuration_id], ["TRANSMISSION_TYPE", d.original_transmission_type_id], ["VEHICLE_CLASS", d.original_vehicle_class_id], ["VEHICLE_CATEGORY", d.original_vehicle_category_id]];
        for (const [t, rid] of refs) {
          if (rid) {
            const q = await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'", [cid, t, rid]);
            if (!q.rowCount) throw Object.assign(new Error("Select or enter a valid " + t.replace(/_/g, " ").toLowerCase() + "."), { statusCode: 400 });
          }
        }
        const tracked = ["chassis_no", "engine_no", "manufacturer_id", "model_name", "variant", "manufacturing_year", "manufacturing_plant", "original_fuel_type_id", "original_engine_type_id", "engine_capacity_cc", "engine_power_value", "engine_power_unit", "original_axle_configuration_id", "original_axle_count", "original_wheel_count", "original_transmission_type_id", "original_gvw_kg", "original_payload_kg", "original_vehicle_class_id", "original_vehicle_category_id", "original_factory_class", "original_factory_variant", "original_manufacturing_country", "vehicle_colour"];
        const changes = tracked.filter(k => String(old[k] ?? "") !== String(d[k] ?? ""));
        const reason = clean(rawBody.change_reason, 500);
        if (changes.length && !reason) {
          throw Object.assign(new Error("Change Reason is required when updating vehicle identity or technical values."), { statusCode: 400 });
        }
        for (const k of changes) {
          await client.query("INSERT INTO public.mst_vehicle_identity_audit(company_id,vehicle_id,field_name,old_value,new_value,change_reason,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7)", [cid, vid, k, String(old[k] ?? ""), String(d[k] ?? ""), reason, actor]);
        }
        if (changes.length) {
          await client.query("UPDATE public.mst_vehicles SET approval_status='DRAFT',record_stage='DRAFT',approved_at=NULL,approved_by=NULL,verification_status='Pending',verified_by=NULL,verified_at=NULL WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
          await client.query("UPDATE public.mst_vehicle_verification_checks SET check_status='PENDING',verified_by=NULL,verified_at=NULL,modified_at=NOW(),modified_by=$3 WHERE company_id=$1 AND vehicle_id=$2", [cid, vid, actor]);
          await client.query("UPDATE public.mst_vehicle_documents SET verification_status='PENDING',verified_by=NULL,verified_at=NULL WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
        }
        const sets = tracked.map((k, i) => k + "=$" + (i + 3));
        const vals = [cid, vid, ...tracked.map(k => d[k]), d.status, actor];
        await client.query("UPDATE public.mst_vehicles SET " + sets.join(",") + ",status=$" + (tracked.length + 3) + ",modified_at=NOW(),modified_by=$" + (tracked.length + 4) + " WHERE company_id=$1 AND vehicle_id=$2", vals);
        if (rawBody.acquisition) await addAcquisition(client, cid, vid, rawBody.acquisition, actor);
        if (rawBody.owner) await setOwner(client, cid, vid, rawBody.owner, actor, false);
        if (rawBody.asset_owner) await setOwner(client, cid, vid, rawBody.asset_owner, actor, true);
        await client.query("INSERT INTO public.mst_vehicle_approval_history(company_id,vehicle_id,event_type,to_status,remarks,event_by) VALUES($1,$2,'DRAFT_SAVED','DRAFT',$3,$4)", [cid, vid, reason || "Vehicle foundation updated", actor]);
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, message: "Vehicle saved successfully.", created_masters: createdMasters });
      } catch (e) {
        try { await client.query("ROLLBACK"); } catch (_) {}
        throw e;
      } finally {
        client.release();
      }
    }

    if (req.method === "POST" && action === "registrations") {
      const b = await readBody(req), client = await pool.connect();
      try { await client.query("BEGIN"); const row = await addRegistration(client, cid, vid, b, actor, b.change_reason); await client.query("COMMIT"); return sendJson(res, 201, { success: true, registration: row }); }
      catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }
    if (req.method === "POST" && action === "acquisition") {
      const b = await readBody(req), client = await pool.connect();
      try { await client.query("BEGIN"); const row = await addAcquisition(client, cid, vid, b, actor); await client.query("COMMIT"); return sendJson(res, 201, { success: true, acquisition: row }); }
      catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }
    if (req.method === "POST" && (action === "ownership" || action === "asset-owner")) {
      const b = await readBody(req), client = await pool.connect();
      try { await client.query("BEGIN"); const row = await setOwner(client, cid, vid, b, actor, action === "asset-owner"); await client.query("COMMIT"); return sendJson(res, 201, { success: true, record: row }); }
      catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }
    if (req.method === "POST" && action === "documents") {
      const b = await readBody(req, 8000000), name = clean(b.document_name, 180), base64 = String(b.file_base64 || "").replace(/^data:[^,]*,/, "");
      if (!name || !base64) throw Object.assign(new Error("DOCUMENT NAME AND ATTACHMENT ARE REQUIRED"), { statusCode: 400 });
      if (base64.length > 7_000_000) throw Object.assign(new Error("FILE IS TOO LARGE. MAXIMUM SIZE IS 5 MB."), { statusCode: 413 });
      const bytes = Buffer.from(base64, "base64");
      if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw Object.assign(new Error("INVALID FILE OR FILE EXCEEDS 5 MB"), { statusCode: 400 });
      const mime = clean(b.content_type, 120).toLowerCase();
      if (!["application/pdf", "image/jpeg", "image/png"].includes(mime)) throw Object.assign(new Error("ONLY PDF, JPG AND PNG FILES ARE ALLOWED"), { statusCode: 400 });
      if (b.document_type_id) {
        const dt = await pool.query("SELECT document_type_id FROM public.mst_vehicle_document_types WHERE company_id=$1 AND document_type_id=$2 AND status=$3", [cid, uuid(b.document_type_id), "Active"]);
        if (!dt.rowCount) throw Object.assign(new Error("SELECT A VALID ACTIVE DOCUMENT TYPE"), { statusCode: 400 });
      }
      const code = "VDC-" + crypto.randomUUID().slice(0, 8).toUpperCase(), hash = crypto.createHash("sha256").update(bytes).digest("hex");
      const r = await pool.query("INSERT INTO public.mst_vehicle_documents(document_code,company_id,vehicle_id,document_category,document_type_id,document_name,document_number,document_date,issuing_authority,valid_from,valid_until,copy_type,original_filename,content_type,file_size_bytes,file_sha256,file_data,remarks,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING document_id,document_code,document_name,verification_status,uploaded_at",
        [code, cid, vid, clean(b.document_category || "OTHER", 40).toUpperCase(), b.document_type_id ? uuid(b.document_type_id) : null, name, clean(b.document_number, 120) || null, date(b.document_date), clean(b.issuing_authority, 180) || null, date(b.valid_from), date(b.valid_until), clean(b.copy_type || "SCANNED_COPY", 24).toUpperCase(), clean(b.original_filename, 255) || "attachment", clean(b.content_type, 120) || "application/octet-stream", bytes.length, hash, bytes, clean(b.remarks, 2000) || null, actor]);
      return sendJson(res, 201, { success: true, document: r.rows[0] });
    }
    const fileM = urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/file$/i);
    if (req.method === "GET" && fileM) {
      const d = await pool.query("SELECT original_filename,content_type,file_data FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 AND document_id=$3", [cid, vid, uuid(fileM[2])]);
      if (!d.rowCount) return deny(res, 404, "DOCUMENT NOT FOUND");
      return sendJson(res, 200, { success: true, filename: d.rows[0].original_filename, content_type: d.rows[0].content_type, file_base64: d.rows[0].file_data?.toString("base64") || "" });
    }
    const verifyM = urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/verify$/i);
    if (req.method === "POST" && verifyM) {
      if (!isApprover) return deny(res, 403, "ONLY AN AUTHORISED APPROVER CAN VERIFY DOCUMENTS");
      const b = await readBody(req), status = clean(b.verification_status, 20).toUpperCase();
      if (!["VERIFIED", "REJECTED", "PENDING"].includes(status)) return deny(res, 400, "INVALID DOCUMENT VERIFICATION STATUS");
      const r = await pool.query("UPDATE public.mst_vehicle_documents SET verification_status=$4,verified_by=CASE WHEN $4='VERIFIED' THEN $5 ELSE NULL END,verified_at=CASE WHEN $4='VERIFIED' THEN NOW() ELSE NULL END,verification_remarks=$6 WHERE company_id=$1 AND vehicle_id=$2 AND document_id=$3 RETURNING document_id,verification_status,verified_at,verified_by", [cid, vid, uuid(verifyM[2]), status, actor, clean(b.remarks, 1000) || null]);
      if (!r.rowCount) return deny(res, 404, "DOCUMENT NOT FOUND");
      return sendJson(res, 200, { success: true, document: r.rows[0] });
    }
    if (req.method === "POST" && action === "verification") {
      const b = await readBody(req);
      if (!isApprover && Array.isArray(b.checks) && b.checks.some(x => ["VERIFIED", "REJECTED"].includes(String(x.check_status).toUpperCase()))) return deny(res, 403, "ONLY AN AUTHORISED APPROVER CAN VERIFY OR REJECT CHECKS");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (const c of (Array.isArray(b.checks) ? b.checks : [])) {
          const status = clean(c.check_status || "PENDING", 20).toUpperCase();
          if (!["PENDING", "VERIFIED", "REJECTED", "NOT_APPLICABLE"].includes(status)) throw Object.assign(new Error("INVALID VERIFICATION STATUS"), { statusCode: 400 });
          await client.query("INSERT INTO public.mst_vehicle_verification_checks(company_id,vehicle_id,check_code,check_label,check_status,verified_by,verified_at,remarks,rejection_reason,evidence_document_id,modified_at,modified_by) VALUES($1,$2,$3,$4,$5,CASE WHEN $5='VERIFIED' THEN $6 ELSE NULL END,CASE WHEN $5='VERIFIED' THEN NOW() ELSE NULL END,$7,$8,$9,NOW(),$6) ON CONFLICT(company_id,vehicle_id,check_code) DO UPDATE SET check_label=EXCLUDED.check_label,check_status=EXCLUDED.check_status,verified_by=EXCLUDED.verified_by,verified_at=EXCLUDED.verified_at,remarks=EXCLUDED.remarks,rejection_reason=EXCLUDED.rejection_reason,evidence_document_id=EXCLUDED.evidence_document_id,modified_at=NOW(),modified_by=EXCLUDED.modified_by", [cid, vid, clean(c.check_code, 50), clean(c.check_label, 120), status, actor, clean(c.remarks, 1000) || null, clean(c.rejection_reason, 1000) || null, c.evidence_document_id ? uuid(c.evidence_document_id) : null]);
        }
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, message: "VERIFICATION CHECKS SAVED" });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }
    if (req.method === "POST" && action === "approval") {
      const b = await readBody(req), event = clean(b.event_type, 20).toUpperCase(), remarks = clean(b.remarks, 2000) || null;
      if (!["SUBMITTED", "IN_REVIEW", "APPROVED", "REJECTED", "RESUBMITTED"].includes(event)) return deny(res, 400, "INVALID APPROVAL ACTION");
      if (["APPROVED", "REJECTED", "IN_REVIEW"].includes(event) && !isApprover) return deny(res, 403, "ONLY AN AUTHORISED APPROVER CAN TAKE THIS ACTION");
      const current = (await pool.query("SELECT approval_status FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2", [cid, vid])).rows[0]?.approval_status || "DRAFT";
      if (event === "APPROVED") {
        const pending = await pool.query("SELECT COUNT(*)::int AS n FROM public.mst_vehicle_verification_checks WHERE company_id=$1 AND vehicle_id=$2 AND check_status NOT IN ('VERIFIED','NOT_APPLICABLE')", [cid, vid]);
        const docs = await pool.query("SELECT COUNT(*)::int AS n FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 AND verification_status IN ('PENDING','REJECTED')", [cid, vid]);
        if (pending.rows[0].n || docs.rows[0].n) return deny(res, 409, "ALL VERIFICATION CHECKS AND DOCUMENTS MUST BE VERIFIED BEFORE APPROVAL");
      }
      const next = event === "SUBMITTED" || event === "RESUBMITTED" ? "SUBMITTED" : event === "IN_REVIEW" ? "IN_REVIEW" : event;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("UPDATE public.mst_vehicles SET approval_status=$3,record_stage=$3,submitted_at=CASE WHEN $3='SUBMITTED' THEN NOW() ELSE submitted_at END,approved_at=CASE WHEN $3='APPROVED' THEN NOW() ELSE NULL END,approved_by=CASE WHEN $3='APPROVED' THEN $4 ELSE NULL END,verification_status=CASE WHEN $3='APPROVED' THEN 'Verified' WHEN $3='REJECTED' THEN 'Rejected' ELSE verification_status END,verified_by=CASE WHEN $3='APPROVED' THEN $4 ELSE verified_by END,verified_at=CASE WHEN $3='APPROVED' THEN NOW() ELSE verified_at END,modified_at=NOW(),modified_by=$4 WHERE company_id=$1 AND vehicle_id=$2", [cid, vid, next, actor]);
        await client.query("INSERT INTO public.mst_vehicle_approval_history(company_id,vehicle_id,event_type,from_status,to_status,remarks,event_by) VALUES($1,$2,$3,$4,$5,$6,$7)", [cid, vid, event, current, next, remarks, actor]);
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, approval_status: next });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }
    if (req.method === "GET" && action === "history") {
      const r = await pool.query("SELECT * FROM public.mst_vehicle_approval_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY event_at DESC", [cid, vid]);
      return sendJson(res, 200, { success: true, history: r.rows });
    }
    return false;
  } catch (e) {
    console.error("[GEN001 FOUNDATION API]", req.method, urlPath, "code=" + (e?.code || "N/A"), "constraint=" + (e?.constraint || "N/A"), e?.message || e);
    return fail(res, Number(e?.statusCode) || (e?.code === "23505" ? 409 : 500), dbMessage(e));
  }
};