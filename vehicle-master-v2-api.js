"use strict";
const ExcelJS = require("exceljs");
const schema = require("./vehicle-master-v2-schema");
const stdDeps = require("./std-masters-deps");
const excelCache = require("./excel-response-cache");

let schemaReady = null;
async function ensureSchema(pool) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_master_v2 (
          vehicle_pk BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_code VARCHAR(40) NOT NULL,
          reg_no VARCHAR(40) NOT NULL,
          display_name VARCHAR(160) NOT NULL DEFAULT '',
          category_name VARCHAR(120) NOT NULL DEFAULT '',
          make_name VARCHAR(120) NOT NULL DEFAULT '',
          ownership_name VARCHAR(120) NOT NULL DEFAULT '',
          branch_name VARCHAR(140) NOT NULL DEFAULT '',
          status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DRAFT','INACTIVE')),
          data JSONB NOT NULL DEFAULT '{}'::jsonb,
          remarks TEXT NOT NULL DEFAULT '',
          created_by BIGINT NULL,
          created_by_label VARCHAR(120) NOT NULL DEFAULT '',
          updated_by BIGINT NULL,
          updated_by_label VARCHAR(120) NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, vehicle_code),
          UNIQUE (company_id, reg_no)
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vm2_company_status
        ON public.erp_vehicle_master_v2 (company_id, status, updated_at DESC)
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_master_v2_seq (
          company_id BIGINT PRIMARY KEY,
          last_no INTEGER NOT NULL DEFAULT 0
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_master_v2_imports (
          batch_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          file_name VARCHAR(200) NOT NULL DEFAULT 'upload.xlsx',
          import_mode VARCHAR(24) NOT NULL DEFAULT 'skip',
          total_rows INTEGER NOT NULL DEFAULT 0,
          inserted_count INTEGER NOT NULL DEFAULT 0,
          updated_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          error_details JSONB NOT NULL DEFAULT '[]'::jsonb,
          imported_by VARCHAR(120) NOT NULL DEFAULT 'system',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

const clean = (v, max = 400) => String(v ?? "").trim().slice(0, max);
const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;

function actorLabel(user) {
  return clean(user?.full_name || user?.username || user?.email || user?.user_id || "system", 120);
}

function normalizeDate(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  const s = String(val).trim();
  if (!s) return "";
  if (isoDateRe.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

function toBool(v) {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  return s === "true" || s === "yes" || s === "y" || s === "1" || s === "on";
}

function safeExcelCell(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function colLetter(n) {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function calcAgeText(regDate) {
  const nd = normalizeDate(regDate);
  if (!nd) return "";
  const d = new Date(nd + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  let months = (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + (now.getUTCMonth() - d.getUTCMonth());
  if (months < 0) return "0 mo";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y > 0 ? `${y} yr ${m} mo` : `${m} mo`;
}

function serialize(row) {
  const d = row.data && typeof row.data === "object" ? { ...row.data } : {};
  d.vehicle_id = row.vehicle_code;
  d.vehicle_age = calcAgeText(d.reg_date);
  d.created_by_label = row.created_by_label || "";
  d.created_at_label = row.created_at ? new Date(row.created_at).toISOString().slice(0, 16).replace("T", " ") : "";
  d.modified_by_label = row.updated_by_label || "";
  d.modified_at_label = row.updated_at ? new Date(row.updated_at).toISOString().slice(0, 16).replace("T", " ") : "";
  d.record_status = row.status || "ACTIVE";
  return {
    vehicle_pk: Number(row.vehicle_pk),
    vehicle_code: row.vehicle_code,
    reg_no: row.reg_no,
    display_name: row.display_name || "",
    category_name: row.category_name || "",
    make_name: row.make_name || "",
    ownership_name: row.ownership_name || "",
    branch_name: row.branch_name || "",
    status: row.status || "ACTIVE",
    remarks: row.remarks || "",
    data: d,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function sanitizeInput(rawData, rawStatus) {
  const src = rawData && typeof rawData === "object" ? rawData : {};
  const data = {};
  const errors = [];
  const fieldErrors = [];
  const pushErr = (field, enteredValue, description, suggestion) => {
    errors.push(description);
    fieldErrors.push({ field, enteredValue: clean(enteredValue, 120), description, suggestion });
  };

  for (const fld of schema.FIELDS) {
    if (fld.type === "auto") continue;
    if (fld.type === "toggle") {
      data[fld.key] = toBool(src[fld.key]);
      continue;
    }
    if (fld.type === "file") {
      const fv = src[fld.key];
      if (fv && typeof fv === "object") {
        data[fld.key] = {
          name: clean(fv.name, 180),
          size: Number(fv.size || 0) || 0,
          type: clean(fv.type, 80),
          uploaded_at: clean(fv.uploaded_at, 32)
        };
      } else {
        data[fld.key] = fv ? { name: clean(fv, 180), size: 0, type: "", uploaded_at: "" } : null;
      }
      continue;
    }
    if (fld.type === "number") {
      const s = clean(src[fld.key], 40);
      if (s === "") {
        data[fld.key] = "";
      } else {
        const n = Number(s.replace(/,/g, ""));
        if (!Number.isFinite(n)) {
          pushErr(fld.label, s, `${fld.label} must be a valid number`, "Enter a numeric value only.");
        } else if (fld.min !== undefined && n < fld.min) {
          pushErr(fld.label, s, `${fld.label} must be >= ${fld.min}`, `Enter ${fld.min} or higher.`);
        } else if (fld.max !== undefined && n > fld.max) {
          pushErr(fld.label, s, `${fld.label} must be <= ${fld.max}`, `Enter ${fld.max} or lower.`);
        }
        data[fld.key] = Number.isFinite(n) ? n : s;
      }
      continue;
    }
    if (fld.type === "date") {
      const s = clean(src[fld.key], 32);
      const nd = s ? normalizeDate(s) : "";
      if (s && !nd) {
        pushErr(fld.label, s, `${fld.label} must be YYYY-MM-DD`, "Use date format YYYY-MM-DD.");
      }
      data[fld.key] = nd;
      continue;
    }
    let s = clean(src[fld.key], fld.type === "textarea" ? 1500 : 280);
    if (fld.upper) s = s.toUpperCase();
    if (fld.required && !s) {
      pushErr(fld.label, s, `${fld.label} is required`, `Enter a valid ${fld.label}.`);
    }
    data[fld.key] = s;
    if (fld.type === "lookup") {
      const fkId = clean(src[`${fld.key}_id`], 64);
      const fkCode = clean(src[`${fld.key}_code`], 80);
      if (fkId) data[`${fld.key}_id`] = fkId;
      if (fkCode) data[`${fld.key}_code`] = fkCode;
    }
  }

  // Auto-calc Payload if GVW and Unladen given and Payload blank
  if (data.payload_capacity_kg === "" && Number.isFinite(Number(data.gvw_kg)) && Number.isFinite(Number(data.unladen_weight_kg)) && Number(data.gvw_kg) > 0) {
    const diff = Number(data.gvw_kg) - Number(data.unladen_weight_kg);
    if (diff >= 0) data.payload_capacity_kg = Math.round(diff * 100) / 100;
  }

  // Auto-calc Cargo Volume (L*W*H in ft -> CBM approx 0.0283168) if blank
  if (data.cargo_volume_cbm === "" && Number(data.body_length_ft) > 0 && Number(data.body_width_ft) > 0 && Number(data.body_height_ft) > 0) {
    const cbm = Number(data.body_length_ft) * Number(data.body_width_ft) * Number(data.body_height_ft) * 0.0283168;
    data.cargo_volume_cbm = Math.round(cbm * 100) / 100;
  }

  const stRaw = clean(rawStatus || data.record_status || "ACTIVE", 16).toUpperCase();
  const status = schema.STATUS_OPTIONS.includes(stRaw) ? stRaw : "ACTIVE";
  data.record_status = status;

  return {
    reg_no: clean(data.reg_no, 40).toUpperCase(),
    display_name: clean(data.display_name, 160),
    category_name: clean(data.vehicle_category, 120),
    make_name: clean(data.vehicle_make, 120),
    ownership_name: clean(data.vehicle_ownership_type || data.owner_type, 120),
    branch_name: clean(data.current_branch, 140),
    status,
    remarks: clean(data.remarks, 1500),
    data,
    errors,
    fieldErrors
  };
}

async function validateInactiveLookups(pool, cid, data, sharedCache = null) {
  const errs = [];
  const fieldErrs = [];
  const checked = sharedCache || new Map();
  for (const fld of schema.FIELDS) {
    if (fld.type !== "lookup" || !fld.lookup) continue;
    const val = clean(data[fld.key], 200);
    const idVal = clean(data[`${fld.key}_id`], 64);
    const codeVal = clean(data[`${fld.key}_code`], 80);
    if (!val && !idVal && !codeVal) continue;
    if (!checked.has(fld.lookup)) {
      try {
        const res = await stdDeps.fetchLookupResult(pool, cid, fld.lookup, { activeOnly: false, limit: 500 });
        checked.set(fld.lookup, Array.isArray(res?.records) ? res.records : []);
      } catch {
        checked.set(fld.lookup, []);
      }
    }
    const recs = checked.get(fld.lookup);
    if (!recs.length) continue;
    const match = recs.find((r) =>
      (idVal && String(r.id) === idVal) ||
      (codeVal && String(r.code || "").toUpperCase() === codeVal.toUpperCase()) ||
      String(r.name || "").toUpperCase() === val.toUpperCase() ||
      `${r.code} — ${r.name}`.toUpperCase() === val.toUpperCase()
    );
    if (match && String(match.status || "ACTIVE").toUpperCase() === "INACTIVE") {
      const msg = `${fld.label}: "${match.code || match.name}" is INACTIVE and cannot be selected.`;
      errs.push(msg);
      fieldErrs.push({ field: fld.label, enteredValue: val, description: msg, suggestion: "Pick an ACTIVE record from the dropdown." });
    } else if (match) {
      data[`${fld.key}_id`] = String(match.id);
      data[`${fld.key}_code`] = clean(match.code, 80);
      data[fld.key] = clean(match.name, 200);
    }
  }
  return { errors: errs, fieldErrors: fieldErrs };
}

async function nextVehicleCode(pool, cid) {
  const r = await pool.query(
    `INSERT INTO public.erp_vehicle_master_v2_seq (company_id, last_no)
     VALUES ($1, 1)
     ON CONFLICT (company_id)
     DO UPDATE SET last_no = public.erp_vehicle_master_v2_seq.last_no + 1
     RETURNING last_no`,
    [cid]
  );
  const seq = Number(r.rows?.[0]?.last_no || Date.now() % 10000);
  return `VEH-${String(seq).padStart(4, "0")}`;
}

function getExcelFields() {
  return schema.FIELDS.filter((f) => f.type !== "auto" && f.type !== "file");
}

function buildSheetCols() {
  const cols = [];
  for (const fld of getExcelFields()) {
    if (fld.type === "lookup") {
      cols.push({ header: `${fld.label} ID`, key: `${fld.key}_id`, field: fld, role: "id", width: 12 });
      cols.push({ header: `${fld.label} Code`, key: `${fld.key}_code`, field: fld, role: "code", width: 15 });
      cols.push({ header: `${fld.label} Name`, key: fld.key, field: fld, role: "name", width: 22 });
    } else {
      cols.push({ header: fld.required ? `${fld.label} *` : fld.label, key: fld.key, field: fld, role: "val", width: Math.max(16, Math.min(30, fld.label.length + 5)) });
    }
  }
  return cols;
}

async function sendTemplateWorkbook(res, pool, cid, mode) {
  const filename = `VHC-01_Vehicle_Master_${mode === "sample" ? "Sample" : "Blank"}_Template.xlsx`;
  const cacheKey = `vehicle-template:${cid}:${mode}`;
  const cached = excelCache.get(cacheKey);
  if (cached) return excelCache.send(res, cached, filename);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  const ws = wb.addWorksheet("VEHICLE_MASTER");
  const cols = buildSheetCols();
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  const hdr = ws.getRow(1);
  hdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  hdr.height = 24;
  hdr.alignment = { vertical: "middle", horizontal: "left" };

  // Build real Lookup Sheets for each distinct lookup target
  const usedNames = new Set(["VEHICLE_MASTER"]);
  const lookupMeta = new Map();
  const lookupResults = await Promise.all(schema.LOOKUP_TARGETS.map(async (target) => {
    try {
      const lr = await stdDeps.fetchLookupResult(pool, cid, target, { activeOnly: true, limit: 500 });
      return [target, Array.isArray(lr?.records) ? lr.records : []];
    } catch { return [target, []]; }
  }));
  const lookupRecords = new Map(lookupResults);
  for (const target of schema.LOOKUP_TARGETS) {
    const recs = lookupRecords.get(target) || [];
    let sName = `${target.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 21)}_LOOKUP`;
    while (usedNames.has(sName)) sName = sName.slice(0, 24) + "_2";
    usedNames.add(sName);
    const lws = wb.addWorksheet(sName);
    lws.columns = [
      { header: "ID", key: "id", width: 12 },
      { header: "Code", key: "code", width: 18 },
      { header: "Name", key: "name", width: 32 },
      { header: "Status", key: "status", width: 12 }
    ];
    lws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    lws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    for (const r of recs) {
      lws.addRow({ id: safeExcelCell(r.id), code: safeExcelCell(r.code), name: safeExcelCell(r.name), status: safeExcelCell(r.status || "ACTIVE") });
    }
    const lastRow = Math.max(2, recs.length + 1);
    lookupMeta.set(target, { sheetName: sName, lastRow, firstRec: recs[0] || null });
  }

  // Add Excel Data Validation dropdowns on rows 2..200
  cols.forEach((c, idx) => {
    const letter = colLetter(idx + 1);
    if (c.role === "name" && c.field.type === "lookup") {
      const lm = lookupMeta.get(c.field.lookup);
      if (lm) {
        const formula = `'${lm.sheetName}'!$C$2:$C$${lm.lastRow}`;
        for (let r = 2; r <= 200; r++) {
          ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [formula] };
        }
      }
    } else if (c.field.type === "toggle") {
      for (let r = 2; r <= 200; r++) {
        ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"YES,NO"'] };
      }
    } else if (c.field.type === "select" && Array.isArray(c.field.options) && c.field.options.join(",").length < 240) {
      const list = `"${c.field.options.join(",")}"`;
      for (let r = 2; r <= 200; r++) {
        ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [list] };
      }
    }
  });

  if (mode === "sample") {
    const sample = {
      reg_no: "MH12AB1234",
      display_name: "Pune Express 32FT",
      vehicle_code: "PUX-001",
      reg_date: "2024-04-15",
      chassis_no: "MAT466012P1A12345",
      engine_no: "CUMMINS6BT987654",
      vehicle_class: "HCV",
      axle_count: 3,
      gvw_kg: 28000,
      unladen_weight_kg: 9500,
      payload_capacity_kg: 18500,
      tyre_count: 10,
      spare_tyre_count: 1,
      body_length_ft: 32,
      body_width_ft: 8,
      body_height_ft: 8,
      rear_side_loading: "YES",
      refrigeration_available: "NO",
      fastag_required: "YES",
      fastag_id: "34161FA820328EE8",
      owner_type: "Company",
      third_party_coverage: "YES",
      availability_status: "AVAILABLE",
      record_status: "ACTIVE",
      remarks: "Sample row — replace or delete before importing"
    };
    for (const target of schema.LOOKUP_TARGETS) {
      const first = lookupMeta.get(target)?.firstRec;
      if (!first) continue;
      for (const fld of schema.FIELDS) {
        if (fld.type === "lookup" && fld.lookup === target) {
          sample[`${fld.key}_id`] = first.id;
          sample[`${fld.key}_code`] = first.code;
          sample[fld.key] = first.name;
        }
      }
    }
    ws.addRow(sample);
  }

  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
  return excelCache.send(res, buf, filename);
}

async function sendExportWorkbook(res, rows, scopeLabel) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("VEHICLE_MASTER");
  const cols = [
    { header: "Vehicle ID", key: "vehicle_code", width: 14 },
    { header: "Status", key: "status", width: 12 },
    ...buildSheetCols()
  ];
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const hdr = ws.getRow(1);
  hdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  hdr.height = 24;

  for (const r of rows) {
    const out = { vehicle_code: safeExcelCell(r.vehicle_code), status: safeExcelCell(r.status) };
    for (const c of cols) {
      if (c.key === "vehicle_code" || c.key === "status") continue;
      const val = r.data?.[c.key];
      if (c.field?.type === "toggle") out[c.key] = val ? "YES" : "NO";
      else out[c.key] = safeExcelCell(val ?? "");
    }
    ws.addRow(out);
  }
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="VHC-01_Vehicles_${scopeLabel}_${new Date().toISOString().slice(0, 10)}.xlsx"`,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function sendErrorReportWorkbook(res, errors) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("IMPORT_ERRORS");
  ws.columns = [
    { header: "Row #", key: "row", width: 9 },
    { header: "Field", key: "field", width: 24 },
    { header: "Entered Value", key: "enteredValue", width: 24 },
    { header: "Reason / Error", key: "description", width: 42 },
    { header: "Suggested Fix", key: "suggestion", width: 34 }
  ];
  const hdr = ws.getRow(1);
  hdr.font = { bold: true, color: { argb: "FFFFFFFF" } };
  hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB91C1C" } };
  for (const e of errors || []) {
    ws.addRow({
      row: safeExcelCell(e.row),
      field: safeExcelCell(e.field),
      enteredValue: safeExcelCell(e.enteredValue),
      description: safeExcelCell(e.description),
      suggestion: safeExcelCell(e.suggestion)
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="VHC-01_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx"`,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function parseExcelBase64(base64Str) {
  const raw = String(base64Str || "").replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(raw, "base64");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("VEHICLE_MASTER") || wb.worksheets[0];
  if (!ws) throw new Error("No worksheet found in uploaded Excel file.");
  const cols = buildSheetCols();
  const headerToKey = new Map();
  for (const c of cols) {
    headerToKey.set(c.header.toLowerCase().replace(/\s*\*\s*$/, "").trim(), c.key);
    headerToKey.set(c.key.toLowerCase(), c.key);
  }
  const colIndexMap = new Map();
  ws.getRow(1).eachCell((cell, colNum) => {
    const h = clean(cell.value, 120).toLowerCase().replace(/\s*\*\s*$/, "").trim();
    if (headerToKey.has(h)) colIndexMap.set(colNum, headerToKey.get(h));
  });
  const parsedRows = [];
  for (let rNum = 2; rNum <= ws.rowCount; rNum++) {
    const row = ws.getRow(rNum);
    const obj = {};
    let hasAny = false;
    colIndexMap.forEach((key, colNum) => {
      let v = row.getCell(colNum).value;
      if (v && typeof v === "object") v = v.result ?? v.text ?? v.richText?.map((x) => x.text).join("") ?? "";
      if (v instanceof Date) v = v.toISOString().slice(0, 10);
      const s = v === null || v === undefined ? "" : String(v).trim();
      if (s !== "") hasAny = true;
      obj[key] = s;
    });
    if (hasAny) parsedRows.push({ rowNum: rNum, raw: obj });
  }
  return parsedRows;
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  const actorId = Number(user?.user_id || user?.id || 0) || null;
  const actorName = actorLabel(user);
  const sp = new URL(req.url, "http://localhost").searchParams;
  const parts = urlPath.replace(/^\/api\/vehicle-master-v2\/?/, "").split("/").filter(Boolean);
  const seg0 = parts[0] || "";
  const seg1 = parts[1] || "";

  try {
    await ensureSchema(pool);

    if (req.method === "GET" && seg0 === "import-history") {
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2_imports WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100`,
        [cid]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }

    if (req.method === "GET" && seg0 === "excel" && seg1 === "template") {
      const mode = clean(sp.get("mode"), 16).toLowerCase() === "sample" ? "sample" : "blank";
      return await sendTemplateWorkbook(res, pool, cid, mode);
    }

    if (req.method === "GET" && seg0 === "excel" && seg1 === "export") {
      const scope = clean(sp.get("scope"), 16).toLowerCase() || "all";
      const q = clean(sp.get("q"), 120);
      const st = clean(sp.get("status"), 16).toUpperCase();
      let effQ = scope === "filtered" ? q : "";
      let effSt = scope === "active" ? "ACTIVE" : (scope === "inactive" ? "INACTIVE" : (scope === "filtered" ? st : ""));
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2
         WHERE company_id=$1
           AND ($2='' OR status=$2)
           AND ($3='' OR vehicle_code ILIKE '%'||$3||'%' OR reg_no ILIKE '%'||$3||'%' OR display_name ILIKE '%'||$3||'%' OR make_name ILIKE '%'||$3||'%' OR category_name ILIKE '%'||$3||'%')
         ORDER BY updated_at DESC, vehicle_code ASC LIMIT 5000`,
        [cid, effSt, effQ]
      );
      return await sendExportWorkbook(res, (r.rows || []).map(serialize), scope);
    }

    if (req.method === "POST" && seg0 === "excel" && seg1 === "error-report") {
      const body = await readBody(req, 2 * 1024 * 1024);
      return await sendErrorReportWorkbook(res, Array.isArray(body.errors) ? body.errors : []);
    }

    if (req.method === "POST" && seg0 === "excel" && seg1 === "import") {
      const body = await readBody(req, 12 * 1024 * 1024);
      const mode = clean(body.mode, 16).toLowerCase() === "commit" ? "commit" : "preview";
      const conflictMode = clean(body.conflictMode, 16).toLowerCase() === "update" ? "update" : "skip";
      let parsed;
      try {
        parsed = await parseExcelBase64(body.fileBase64);
      } catch (parseErr) {
        return sendJson(res, 400, { success: false, error: parseErr?.message || "Invalid Excel file." });
      }
      const errors = [];
      const valid = [];

      // Sanitize rows first so we only fetch lookup targets actually referenced in this workbook.
      const sanitizedRows = parsed.map((item) => ({
        rowNum: item.rowNum,
        resSan: sanitizeInput(item.raw, item.raw.record_status || "ACTIVE")
      }));

      const lookupCache = new Map();
      const neededLookups = new Set();
      for (const fld of schema.FIELDS) {
        if (fld.type !== "lookup" || !fld.lookup) continue;
        const used = sanitizedRows.some(({ resSan }) =>
          clean(resSan.data[fld.key], 200) ||
          clean(resSan.data[`${fld.key}_id`], 64) ||
          clean(resSan.data[`${fld.key}_code`], 80)
        );
        if (used) neededLookups.add(fld.lookup);
      }
      // Pre-warm all distinct lookup tables in parallel outside any DB transaction.
      await Promise.all(
        [...neededLookups].map(async (target) => {
          try {
            const lRes = await stdDeps.fetchLookupResult(pool, cid, target, { activeOnly: false, limit: 500 });
            lookupCache.set(target, Array.isArray(lRes?.records) ? lRes.records : []);
          } catch {
            lookupCache.set(target, []);
          }
        })
      );

      for (const { rowNum, resSan } of sanitizedRows) {
        const lkpErr = await validateInactiveLookups(pool, cid, resSan.data, lookupCache);
        const allFieldErrs = [...resSan.fieldErrors, ...lkpErr.fieldErrors];
        if (allFieldErrs.length) {
          for (const fe of allFieldErrs) errors.push({ row: rowNum, ...fe });
        } else {
          valid.push({ rowNum, parsed: resSan });
        }
      }

      if (mode === "preview") {
        return sendJson(res, 200, {
          success: true,
          totalRows: parsed.length,
          validCount: valid.length,
          errorCount: errors.length,
          preview: valid.slice(0, 20).map((x) => ({ row: x.rowNum, reg_no: x.parsed.reg_no, category: x.parsed.category_name, make: x.parsed.make_name, status: x.parsed.status })),
          errors
        });
      }

      let inserted = 0, updated = 0, skipped = 0;
      const client = await pool.connect();
      const CHUNK_SIZE = 50;
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '90000'");

        const uniqueRegNos = [...new Set(valid.map((item) => item.parsed.reg_no).filter(Boolean))];
        const existingMap = new Map();
        if (uniqueRegNos.length) {
          const existRes = await client.query(
            `SELECT vehicle_pk, reg_no FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND reg_no = ANY($2::text[])`,
            [cid, uniqueRegNos]
          );
          for (const row of existRes.rows || []) {
            existingMap.set(row.reg_no, row.vehicle_pk);
          }
        }

        // Pre-reserve auto-generated vehicle codes in one atomic query to avoid per-row sequence round-trips.
        const plannedNewAuto = new Set();
        for (const item of valid) {
          const reg = item.parsed.reg_no;
          if (existingMap.has(reg) || plannedNewAuto.has(reg)) continue;
          const explicitCode = clean(item.parsed.data.vehicle_code, 40).toUpperCase();
          if (!explicitCode) plannedNewAuto.add(reg);
        }
        let nextAutoSeq = 0;
        if (plannedNewAuto.size > 0) {
          const seqRes = await client.query(
            `INSERT INTO public.erp_vehicle_master_v2_seq (company_id, last_no)
             VALUES ($1, $2)
             ON CONFLICT (company_id)
             DO UPDATE SET last_no = public.erp_vehicle_master_v2_seq.last_no + $2
             RETURNING last_no`,
            [cid, plannedNewAuto.size]
          );
          const endNo = Number(seqRes.rows?.[0]?.last_no || plannedNewAuto.size);
          nextAutoSeq = endNo - plannedNewAuto.size + 1;
        }

        // Partition rows into deduplicated updates vs inserts (preserving last-wins for duplicates inside file)
        const toInsertByReg = new Map();
        const toUpdateByPk = new Map();
        const seenInsertRegs = new Set();
        for (const item of valid) {
          const p = item.parsed;
          const existingPk = existingMap.get(p.reg_no);
          if (existingPk) {
            if (conflictMode === "update") {
              toUpdateByPk.set(existingPk, p);
            } else {
              skipped++;
            }
          } else if (seenInsertRegs.has(p.reg_no)) {
            if (conflictMode === "update") {
              const prev = toInsertByReg.get(p.reg_no);
              if (prev) {
                p.data.vehicle_id = prev.code;
                toInsertByReg.set(p.reg_no, { code: prev.code, p });
              }
            } else {
              skipped++;
            }
          } else {
            const explicitCode = clean(p.data.vehicle_code, 40).toUpperCase();
            const code = explicitCode || `VEH-${String(nextAutoSeq++).padStart(4, "0")}`;
            p.data.vehicle_id = code;
            seenInsertRegs.add(p.reg_no);
            toInsertByReg.set(p.reg_no, { code, p });
          }
        }

        const insertList = [...toInsertByReg.values()];
        for (let i = 0; i < insertList.length; i += CHUNK_SIZE) {
          const chunk = insertList.slice(i, i + CHUNK_SIZE);
          const params = [cid, actorId, actorName];
          const valuesSql = chunk.map(({ code, p }) => {
            const b = params.length;
            params.push(
              code,
              p.reg_no,
              p.display_name,
              p.category_name,
              p.make_name,
              p.ownership_name,
              p.branch_name,
              p.status,
              JSON.stringify(p.data),
              p.remarks
            );
            return `($1,$${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9}::jsonb,$${b + 10},$2,$3,$2,$3)`;
          });
          const insRes = await client.query(
            `INSERT INTO public.erp_vehicle_master_v2
              (company_id, vehicle_code, reg_no, display_name, category_name, make_name, ownership_name, branch_name, status, data, remarks, created_by, created_by_label, updated_by, updated_by_label)
             VALUES ${valuesSql.join(",")}
             RETURNING vehicle_pk, reg_no`,
            params
          );
          inserted += insRes.rowCount || 0;
          for (const row of insRes.rows || []) {
            existingMap.set(row.reg_no, row.vehicle_pk);
          }
        }

        const updateList = [...toUpdateByPk.entries()];
        for (let i = 0; i < updateList.length; i += CHUNK_SIZE) {
          const chunk = updateList.slice(i, i + CHUNK_SIZE);
          const params = [cid, actorId, actorName];
          const valuesSql = chunk.map(([pk, p]) => {
            const b = params.length;
            params.push(
              pk,
              p.display_name,
              p.category_name,
              p.make_name,
              p.ownership_name,
              p.branch_name,
              p.status,
              JSON.stringify(p.data),
              p.remarks
            );
            return `($${b + 1}::bigint,$${b + 2}::text,$${b + 3}::text,$${b + 4}::text,$${b + 5}::text,$${b + 6}::text,$${b + 7}::text,$${b + 8}::jsonb,$${b + 9}::text)`;
          });
          const updRes = await client.query(
            `UPDATE public.erp_vehicle_master_v2 AS t
             SET display_name = v.display_name,
                 category_name = v.category_name,
                 make_name = v.make_name,
                 ownership_name = v.ownership_name,
                 branch_name = v.branch_name,
                 status = v.status,
                 data = v.data,
                 remarks = v.remarks,
                 updated_by = $2,
                 updated_by_label = $3,
                 updated_at = NOW()
             FROM (VALUES ${valuesSql.join(",")}) AS v(vehicle_pk, display_name, category_name, make_name, ownership_name, branch_name, status, data, remarks)
             WHERE t.company_id = $1 AND t.vehicle_pk = v.vehicle_pk`,
            params
          );
          updated += updRes.rowCount || 0;
        }

        await client.query(
          `INSERT INTO public.erp_vehicle_master_v2_imports (company_id, file_name, import_mode, total_rows, inserted_count, updated_count, skipped_count, error_count, error_details, imported_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
          [cid, clean(body.fileName || "upload.xlsx", 200), conflictMode, parsed.length, inserted, updated, skipped, errors.length, JSON.stringify(errors.slice(0, 100)), actorName]
        );
        await client.query("COMMIT");
      } catch (txErr) {
        await client.query("ROLLBACK").catch(() => {});
        const code = String(txErr?.code || "");
        if (code === "57014" || code === "55P03" || /timeout/i.test(String(txErr?.message || ""))) {
          return sendJson(res, 503, { success: false, error: "Import timed out due to database busy/lock. No partial data was saved. Please retry." });
        }
        if (code === "23505" || code === "22P02" || code === "23514") {
          return sendJson(res, 400, { success: false, error: txErr?.detail || txErr?.message || "Invalid or duplicate vehicle record in Excel file." });
        }
        console.error("VEHICLE MASTER V2 COMMIT ERROR:", txErr?.message || txErr);
        return sendJson(res, 500, { success: false, error: "Vehicle Master Excel commit failed. Transaction rolled back safely." });
      } finally {
        client.release();
      }
      return sendJson(res, 200, { success: true, totalRows: parsed.length, inserted, updated, skipped, errorCount: errors.length, errors });
    }

    if (req.method === "GET" && seg0 === "records" && !seg1) {
      const q = clean(sp.get("q"), 120);
      const st = clean(sp.get("status"), 16).toUpperCase();
      const cat = clean(sp.get("category"), 120);
      const own = clean(sp.get("ownership"), 120);
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2
         WHERE company_id=$1
           AND ($2='' OR status=$2)
           AND ($3='' OR category_name ILIKE '%'||$3||'%')
           AND ($4='' OR ownership_name ILIKE '%'||$4||'%')
           AND ($5='' OR vehicle_code ILIKE '%'||$5||'%' OR reg_no ILIKE '%'||$5||'%' OR display_name ILIKE '%'||$5||'%' OR make_name ILIKE '%'||$5||'%' OR data::text ILIKE '%'||$5||'%')
         ORDER BY updated_at DESC, vehicle_code ASC LIMIT 1000`,
        [cid, schema.STATUS_OPTIONS.includes(st) ? st : "", cat, own, q]
      );
      return sendJson(res, 200, { success: true, rows: (r.rows || []).map(serialize) });
    }

    if (req.method === "GET" && seg0 === "records" && /^\d+$/.test(seg1)) {
      const r = await pool.query(`SELECT * FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, Number(seg1)]);
      if (!r.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      return sendJson(res, 200, { success: true, record: serialize(r.rows[0]) });
    }

    if (req.method === "POST" && seg0 === "bulk-delete") {
      const body = await readBody(req, 512 * 1024);
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
      if (!ids.length) return deny(res, 400, "Select at least one vehicle to delete");
      const r = await pool.query(`DELETE FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[]) RETURNING vehicle_pk`, [cid, ids]);
      return sendJson(res, 200, { success: true, deleted: r.rowCount || 0 });
    }

    if (req.method === "POST" && seg0 === "bulk-status") {
      const body = await readBody(req, 512 * 1024);
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
      const st = clean(body.status, 16).toUpperCase();
      if (!ids.length) return deny(res, 400, "Select at least one vehicle");
      if (!schema.STATUS_OPTIONS.includes(st)) return deny(res, 400, "Invalid status");
      const r = await pool.query(
        `UPDATE public.erp_vehicle_master_v2 SET status=$3, updated_by=$4, updated_by_label=$5, updated_at=NOW()
         WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[]) RETURNING vehicle_pk`,
        [cid, ids, st, actorId, actorName]
      );
      return sendJson(res, 200, { success: true, updated: r.rowCount || 0, status: st });
    }

    if (req.method === "POST" && seg0 === "records" && !seg1) {
      const body = await readBody(req, 1024 * 1024);
      const p = sanitizeInput(body.data, body.status);
      const lkpErr = await validateInactiveLookups(pool, cid, p.data);
      const allErrs = [...p.errors, ...lkpErr.errors];
      if (allErrs.length) return sendJson(res, 400, { success: false, error: allErrs[0], errors: allErrs });
      const code = clean(p.data.vehicle_code, 40).toUpperCase() || await nextVehicleCode(pool, cid);
      p.data.vehicle_id = code;
      const r = await pool.query(
        `INSERT INTO public.erp_vehicle_master_v2
          (company_id, vehicle_code, reg_no, display_name, category_name, make_name, ownership_name, branch_name, status, data, remarks, created_by, created_by_label, updated_by, updated_by_label)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$12,$13) RETURNING *`,
        [cid, code, p.reg_no, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(p.data), p.remarks, actorId, actorName]
      );
      return sendJson(res, 201, { success: true, record: r.rows?.[0] ? serialize(r.rows[0]) : { vehicle_code: code, reg_no: p.reg_no } });
    }

    if (req.method === "PUT" && seg0 === "records" && /^\d+$/.test(seg1)) {
      const id = Number(seg1);
      const body = await readBody(req, 1024 * 1024);
      const p = sanitizeInput(body.data, body.status);
      const lkpErr = await validateInactiveLookups(pool, cid, p.data);
      const allErrs = [...p.errors, ...lkpErr.errors];
      if (allErrs.length) return sendJson(res, 400, { success: false, error: allErrs[0], errors: allErrs });
      const r = await pool.query(
        `UPDATE public.erp_vehicle_master_v2
         SET reg_no=$3, display_name=$4, category_name=$5, make_name=$6, ownership_name=$7, branch_name=$8,
             status=$9, data=$10::jsonb, remarks=$11, updated_by=$12, updated_by_label=$13, updated_at=NOW()
         WHERE company_id=$1 AND vehicle_pk=$2 RETURNING *`,
        [cid, id, p.reg_no, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(p.data), p.remarks, actorId, actorName]
      );
      if (!r.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      return sendJson(res, 200, { success: true, record: serialize(r.rows[0]) });
    }

    if (req.method === "DELETE" && seg0 === "records" && /^\d+$/.test(seg1)) {
      const r = await pool.query(`DELETE FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2 RETURNING vehicle_pk`, [cid, Number(seg1)]);
      if (!r.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
      return sendJson(res, 200, { success: true, deleted: 1 });
    }

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    if (err && err.code === "23505") return deny(res, 409, "VEHICLE REGISTRATION NUMBER OR CODE ALREADY EXISTS");
    console.error("VEHICLE MASTER V2 API ERROR:", err?.message || err);
    return deny(res, err?.statusCode || 500, err?.statusCode ? err.message : "VEHICLE MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema };
