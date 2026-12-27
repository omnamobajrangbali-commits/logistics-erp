"use strict";
const ExcelJS = require("exceljs");
const { BY_SLUG, STATUS_OPTS } = require("./std-masters-schema");

let schemaReady = null;
async function ensureSchema(pool) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_std_master_records (
          record_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          master_slug VARCHAR(64) NOT NULL,
          record_code VARCHAR(80) NOT NULL,
          record_name VARCHAR(240) NOT NULL,
          data JSONB NOT NULL DEFAULT '{}'::jsonb,
          status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DRAFT','INACTIVE')),
          effective_date DATE NULL,
          evidence_ref VARCHAR(160) NOT NULL DEFAULT '',
          remarks TEXT NOT NULL DEFAULT '',
          created_by BIGINT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, master_slug, record_code)
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_std_master_lookup
        ON public.erp_std_master_records (company_id, master_slug, status)
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_std_master_draft_values (
          draft_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          master_slug VARCHAR(64) NOT NULL,
          field_key VARCHAR(80) NOT NULL,
          field_value VARCHAR(400) NOT NULL,
          created_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, master_slug, field_key, field_value)
        )
      `);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

const clean = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDate(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s) return "";
  if (isoDateRe.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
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

function serializeRow(r) {
  return {
    record_id: Number(r.record_id),
    master_slug: r.master_slug,
    record_code: r.record_code,
    record_name: r.record_name,
    data: r.data && typeof r.data === "object" ? r.data : {},
    status: r.status || "ACTIVE",
    effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : "",
    evidence_ref: r.evidence_ref || "",
    remarks: r.remarks || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function validateRecordInput(schema, rawData, statusVal, effDateVal, opts = {}) {
  const data = {};
  const errs = [];
  for (const field of schema.fields) {
    let v = rawData ? rawData[field.key] : "";
    if (field.type === "multicombo") {
      if (Array.isArray(v)) v = v.map((x) => clean(x, 120)).filter(Boolean);
      else v = String(v ?? "").split(",").map((x) => clean(x, 120)).filter(Boolean);
      v = [...new Set(v)];
      if (field.req && !v.length) errs.push(`${field.label} is required`);
      data[field.key] = v;
      continue;
    }
    if (field.type === "date") {
      v = normalizeDate(v);
      if (field.req && !v) errs.push(`${field.label} is required`);
      else if (v && !isoDateRe.test(v)) errs.push(`${field.label} must be YYYY-MM-DD`);
      data[field.key] = v;
      continue;
    }
    if (field.type === "number") {
      const s = clean(v, 40);
      if (field.req && s === "") errs.push(`${field.label} is required`);
      if (s !== "") {
        const num = Number(s);
        if (!Number.isFinite(num)) errs.push(`${field.label} must be a valid number`);
        else {
          if (field.min !== undefined && num < field.min) errs.push(`${field.label} must be >= ${field.min}`);
          if (field.max !== undefined && num > field.max) errs.push(`${field.label} must be <= ${field.max}`);
        }
      }
      data[field.key] = s;
      continue;
    }
    v = clean(v, field.type === "textarea" ? 1500 : 300);
    if (field.key === schema.codeField) v = v.toUpperCase();
    if (field.req && !v) errs.push(`${field.label} is required`);
    if (field.type === "select" && v && Array.isArray(field.options) && field.options.length) {
      const match = field.options.find((o) => String(o).toLowerCase() === v.toLowerCase());
      if (!match) errs.push(`${field.label} must be one of: ${field.options.join(", ")}`);
      else v = match;
    }
    data[field.key] = v;
  }

  let status = clean(statusVal || opts.defaultStatus || "ACTIVE", 16).toUpperCase();
  if (!STATUS_OPTS.includes(status)) {
    if (statusVal) errs.push(`Status must be one of: ${STATUS_OPTS.join(", ")}`);
    else status = opts.defaultStatus || "ACTIVE";
  }

  const effective_date = normalizeDate(effDateVal);
  if (effective_date && !isoDateRe.test(effective_date)) {
    errs.push("Effective Date must be YYYY-MM-DD");
  }

  const record_code = clean(data[schema.codeField] || "", 80).toUpperCase();
  const record_name = clean(data[schema.nameField] || record_code, 240);
  if (!record_code) errs.push(`${schema.codeField} is required`);

  return { data, status, effective_date: effective_date || null, record_code, record_name, errors: errs };
}

async function fetchLookupValues(pool, cid, lookup) {
  try {
    if (lookup === "department") {
      const r = await pool.query(
        "SELECT department_name AS val FROM public.erp_department_master WHERE company_id=$1 AND status='ACTIVE' ORDER BY department_name LIMIT 200",
        [cid]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "employee") {
      const r = await pool.query(
        "SELECT employee_name AS val FROM public.employees WHERE company_id=$1 AND COALESCE(status,'Active') NOT ILIKE 'inactive' ORDER BY employee_name LIMIT 200",
        [cid]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "gl_account") {
      const r = await pool.query(
        "SELECT gl_code || ' · ' || account_name AS val FROM public.gl_accounts WHERE company_id=$1 AND status='ACTIVE' AND is_group=FALSE ORDER BY gl_code LIMIT 300",
        [cid]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "company") {
      const r = await pool.query(
        "SELECT company_legal_name AS val FROM public.company_master ORDER BY company_legal_name LIMIT 100"
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "branch") {
      const r = await pool.query(
        "SELECT branch_name AS val FROM public.branch_master WHERE company_id=$1 AND is_active=TRUE ORDER BY branch_name LIMIT 200",
        [cid]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "gst_rate") {
      const r = await pool.query(
        "SELECT DISTINCT TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM igst_rate::text)) AS val FROM public.tcm_gst_service_item WHERE company_id=$1 AND igst_rate IS NOT NULL ORDER BY val",
        [cid]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (lookup === "party_customer" || lookup === "party_vendor" || lookup === "party_consignor" || lookup === "party_consignee" || lookup === "party_transporter") {
      const roleMap = {
        party_customer: "CUSTOMER",
        party_vendor: "SUPPLIER",
        party_consignor: "CONSIGNOR",
        party_consignee: "CONSIGNEE",
        party_transporter: "TRANSPORTER"
      };
      const role = roleMap[lookup];
      const r = await pool.query(
        `SELECT DISTINCT pm.legal_name AS val
         FROM public.party_master pm
         LEFT JOIN public.party_roles pr ON pr.company_id=pm.company_id AND pr.party_id=pm.party_id AND pr.is_active=TRUE
         WHERE pm.company_id=$1 AND COALESCE(pm.party_status,'Active') NOT ILIKE 'inactive'
           AND (pr.role_code=$2 OR pr.role_code IS NULL)
         ORDER BY pm.legal_name LIMIT 250`,
        [cid, role]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
    if (BY_SLUG[lookup]) {
      const r = await pool.query(
        "SELECT record_name AS val FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 AND status<>'INACTIVE' ORDER BY record_name LIMIT 300",
        [cid, lookup]
      );
      return r.rows.map((x) => x.val).filter(Boolean);
    }
  } catch {
    return [];
  }
  return [];
}

async function buildOptionsMap(pool, cid, schema) {
  const options = {};
  const draftRes = await pool.query(
    "SELECT field_key, field_value FROM public.erp_std_master_draft_values WHERE company_id=$1 AND master_slug=$2 ORDER BY field_value",
    [cid, schema.slug]
  );
  const draftByKey = {};
  for (const row of draftRes.rows) {
    if (!draftByKey[row.field_key]) draftByKey[row.field_key] = [];
    draftByKey[row.field_key].push(row.field_value);
  }
  const existingRes = await pool.query(
    "SELECT data FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 ORDER BY updated_at DESC LIMIT 300",
    [cid, schema.slug]
  );

  for (const field of schema.fields) {
    if (field.type !== "combo" && field.type !== "multicombo") continue;
    const set = new Set();
    if (Array.isArray(field.options)) field.options.forEach((o) => set.add(String(o)));
    if (field.lookup) {
      const vals = await fetchLookupValues(pool, cid, field.lookup);
      vals.forEach((v) => set.add(String(v)));
    }
    for (const r of existingRes.rows) {
      const val = r.data?.[field.key];
      if (Array.isArray(val)) val.forEach((x) => { if (x) set.add(String(x)); });
      else if (val) set.add(String(val));
    }
    if (draftByKey[field.key]) draftByKey[field.key].forEach((v) => set.add(String(v)));
    options[field.key] = [...set].sort((a, b) => a.localeCompare(b));
  }
  return options;
}

async function sendTemplateWorkbook(res, schema) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ header: "Item", key: "k", width: 28 }, { header: "Details", key: "v", width: 78 }];
  ins.addRow({ k: "Master Name", v: `${schema.title} (${schema.code})` });
  ins.addRow({ k: "Upload Sheet", v: "Fill records in the 'Master_Upload' tab starting from Row 2. Do not rename column headers." });
  ins.addRow({ k: "Mandatory Fields (*)", v: schema.fields.filter((x) => x.req).map((x) => x.label).join(", ") || "None" });
  ins.addRow({ k: "Multi-Select Fields", v: "Separate multiple values with a comma (,)." });
  ins.addRow({ k: "Dates Format", v: "YYYY-MM-DD (example: 2026-04-01)." });
  ins.addRow({ k: "Status Values", v: "ACTIVE, DRAFT, INACTIVE (Uploaded rows default to DRAFT during import)." });
  ins.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ins.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ins.views = [{ state: "frozen", ySplit: 1 }];

  const ws = wb.addWorksheet("Master_Upload");
  const cols = [
    ...schema.fields.map((f) => ({
      key: f.key,
      header: f.label + (f.req ? " *" : ""),
      width: Math.max(18, Math.min(40, f.label.length + 8)),
      field: f
    })),
    { key: "status", header: "Status", width: 14 },
    { key: "effective_date", header: "Effective Date", width: 16 },
    { key: "evidence_ref", header: "Evidence Ref", width: 20 },
    { key: "remarks", header: "Remarks", width: 26 }
  ];
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  const sampleRow = {};
  for (const f of schema.fields) sampleRow[f.key] = f.sample ?? f.def ?? "";
  sampleRow.status = "DRAFT";
  sampleRow.effective_date = "2026-04-01";
  sampleRow.evidence_ref = "";
  sampleRow.remarks = "Sample row (replace or delete before upload)";
  ws.addRow(sampleRow);

  // Add Excel dropdown validations for select, combo (with preset options), and status columns (rows 2..200)
  cols.forEach((c, idx) => {
    const letter = colLetter(idx + 1);
    let opts = null;
    let isCombo = false;
    if (c.key === "status") opts = STATUS_OPTS;
    else if (c.field && c.field.type === "select" && Array.isArray(c.field.options)) opts = c.field.options;
    else if (c.field && c.field.type === "combo" && Array.isArray(c.field.options) && c.field.options.length) {
      opts = c.field.options;
      isCombo = true;
    }
    if (opts && opts.length) {
      const listStr = `"${opts.join(",").slice(0, 240)}"`;
      for (let r = 2; r <= 200; r++) {
        ws.getCell(`${letter}${r}`).dataValidation = {
          type: "list",
          allowBlank: !c.field?.req,
          showErrorMessage: !isCombo,
          errorStyle: isCombo ? "information" : "stop",
          formulae: [listStr]
        };
      }
    }
  });

  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${schema.code}_${schema.slug}_Template.xlsx"`,
    "Content-Length": buf.length
  });
  res.end(Buffer.from(buf));
}

async function sendExportWorkbook(res, schema, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(schema.code);
  const cols = [
    { key: "record_id", header: schema.idLabel, width: 14 },
    ...schema.fields.map((f) => ({ key: f.key, header: f.label, width: Math.max(16, f.label.length + 5) })),
    { key: "status", header: "Status", width: 13 },
    { key: "effective_date", header: "Effective Date", width: 15 },
    { key: "evidence_ref", header: "Evidence Ref", width: 20 },
    { key: "remarks", header: "Remarks", width: 26 },
    { key: "updated_at", header: "Updated At", width: 20 }
  ];
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  for (const r of rows) {
    const rowObj = { record_id: r.record_id, status: r.status, effective_date: r.effective_date || "", evidence_ref: r.evidence_ref || "", remarks: r.remarks || "", updated_at: r.updated_at ? new Date(r.updated_at).toISOString().slice(0, 19).replace("T", " ") : "" };
    for (const f of schema.fields) {
      const val = r.data?.[f.key];
      rowObj[f.key] = Array.isArray(val) ? val.join(", ") : (val ?? "");
    }
    ws.addRow(rowObj);
  }
  // Auto-fit widths slightly bounded
  ws.columns.forEach((col) => {
    let max = col.header ? String(col.header).length : 12;
    col.eachCell({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > max) max = len;
    });
    col.width = Math.min(48, Math.max(12, max + 3));
  });

  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${schema.code}_${schema.slug}_Export.xlsx"`,
    "Content-Length": buf.length
  });
  res.end(Buffer.from(buf));
}

async function sendErrorReportWorkbook(res, schema, errors) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Import_Errors");
  ws.columns = [
    { header: "Excel Row #", key: "row", width: 13 },
    { header: "Code", key: "code", width: 22 },
    { header: "Errors", key: "message", width: 68 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  (errors || []).forEach((e) => ws.addRow({ row: e.row, code: e.code || "", message: e.message || "" }));
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${schema.code}_Import_Errors.xlsx"`,
    "Content-Length": buf.length
  });
  res.end(Buffer.from(buf));
}

function mapHeaderToKey(headerText, schema) {
  const norm = String(headerText || "").replace(/\*/g, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (norm === "status") return "status";
  if (norm === "effective_date" || norm === "eff_date") return "effective_date";
  if (norm === "evidence_ref" || norm === "evidence_reference") return "evidence_ref";
  if (norm === "remarks" || norm === "notes") return "remarks";
  for (const f of schema.fields) {
    const fNorm = f.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (norm === f.key || norm === fNorm) return f.key;
  }
  return null;
}

async function parseUploadedWorkbook(pool, cid, schema, base64Data, defaultStatus = "DRAFT") {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(base64Data, "base64"));
  const ws = wb.getWorksheet("Master_Upload") || wb.worksheets[0];
  if (!ws) return { error: "Excel workbook has no worksheet." };

  const headerMap = {};
  ws.getRow(1).eachCell((cell, col) => {
    const k = mapHeaderToKey(cell.text || cell.value, schema);
    if (k) headerMap[col] = k;
  });
  if (!Object.keys(headerMap).length) {
    return { error: "Could not recognize any column headers. Download the template first." };
  }

  const existingCodesRes = await pool.query(
    "SELECT UPPER(record_code) AS c FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2",
    [cid, schema.slug]
  );
  const existingCodes = new Set(existingCodesRes.rows.map((r) => r.c));
  const seenInFile = new Set();

  const validRows = [];
  const errors = [];
  let rowCount = 0;

  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    const raw = {};
    let hasAny = false;
    Object.entries(headerMap).forEach(([col, key]) => {
      const cell = row.getCell(Number(col));
      const v = cell.value instanceof Date ? cell.value : cell.text;
      if (clean(v)) hasAny = true;
      raw[key] = v;
    });
    if (!hasAny) return;
    rowCount++;
    if (rowCount > 1000) return;

    const checked = validateRecordInput(schema, raw, raw.status || defaultStatus, raw.effective_date, { defaultStatus });
    if (checked.record_code && seenInFile.has(checked.record_code)) {
      checked.errors.push(`Duplicate code "${checked.record_code}" inside upload file`);
    }
    if (checked.record_code) seenInFile.add(checked.record_code);

    if (checked.errors.length) {
      errors.push({ row: rowNum, code: checked.record_code, message: checked.errors.join("; ") });
    } else {
      validRows.push({
        row: rowNum,
        record_code: checked.record_code,
        record_name: checked.record_name,
        data: checked.data,
        status: defaultStatus === "DRAFT" ? "DRAFT" : checked.status,
        effective_date: checked.effective_date,
        evidence_ref: clean(raw.evidence_ref, 160),
        remarks: clean(raw.remarks, 1500),
        exists: existingCodes.has(checked.record_code)
      });
    }
  });

  return {
    totalRows: rowCount,
    validCount: validRows.length,
    errorCount: errors.length,
    validRows,
    errors
  };
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  // Parse /api/std-masters/:slug(/...)
  const parts = urlPath.replace(/^\/api\/std-masters\/?/, "").split("/").filter(Boolean);
  const slug = parts[0] || "";
  const sub = parts[1] || "";
  const sub2 = parts[2] || "";

  if (!slug || !BY_SLUG[slug]) return deny(res, 404, "STANDARD MASTER NOT FOUND");
  const schema = BY_SLUG[slug];

  try {
    await ensureSchema(pool);

    if (req.method === "GET") {
      if (sub === "options") {
        const options = await buildOptionsMap(pool, cid, schema);
        return sendJson(res, 200, { success: true, options });
      }
      if (sub === "excel" && sub2 === "template") {
        return await sendTemplateWorkbook(res, schema);
      }
      const qObj = new URL(req.url, "http://localhost").searchParams;
      const search = clean(qObj.get("q"), 160);
      const status = clean(qObj.get("status"), 16).toUpperCase();

      const r = await pool.query(
        `SELECT record_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_at, updated_at
         FROM public.erp_std_master_records
         WHERE company_id=$1 AND master_slug=$2
           AND ($3='' OR record_code ILIKE '%'||$3||'%' OR record_name ILIKE '%'||$3||'%' OR data::text ILIKE '%'||$3||'%')
           AND ($4='' OR status=$4)
         ORDER BY updated_at DESC, record_code ASC`,
        [cid, slug, search, STATUS_OPTS.includes(status) ? status : ""]
      );
      const rows = r.rows.map(serializeRow);
      if (sub === "excel" && sub2 === "export") {
        return await sendExportWorkbook(res, schema, rows);
      }
      return sendJson(res, 200, { success: true, rows, schema });
    }

    if (req.method === "POST") {
      const body = await readBody(req, 12 * 1024 * 1024);

      if (sub === "bulk-delete") {
        const rawIds = Array.isArray(body.ids) ? body.ids : [];
        const ids = [...new Set(rawIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one record to delete");
        if (ids.length > 500) return deny(res, 400, "Maximum 500 records can be deleted at once");
        const del = await pool.query(
          "DELETE FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 AND record_id=ANY($3::bigint[]) RETURNING record_id, record_code",
          [cid, slug, ids]
        );
        return sendJson(res, 200, {
          success: true,
          deletedCount: del.rowCount,
          deletedCodes: del.rows.map((x) => x.record_code),
          skipped: [],
          message: `Deleted ${del.rowCount} record(s).`
        });
      }

      if (sub === "draft-value") {
        const fieldKey = clean(body.field_key, 80);
        const fieldValue = clean(body.field_value, 400);
        const field = schema.fields.find((f) => f.key === fieldKey && (f.type === "combo" || f.type === "multicombo"));
        if (!field || !fieldValue) return deny(res, 400, "Invalid field or empty value");
        await pool.query(
          `INSERT INTO public.erp_std_master_draft_values (company_id, master_slug, field_key, field_value, created_by)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (company_id, master_slug, field_key, field_value) DO NOTHING`,
          [cid, slug, fieldKey, fieldValue, user?.user_id || null]
        );
        return sendJson(res, 200, { success: true, field_key: fieldKey, field_value: fieldValue });
      }

      if (sub === "excel" && sub2 === "error-report") {
        return await sendErrorReportWorkbook(res, schema, Array.isArray(body.errors) ? body.errors : []);
      }

      if (sub === "excel" && sub2 === "parse") {
        if (!body.workbookBase64) return deny(res, 400, "Missing Excel file");
        const mode = clean(body.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
        const parsed = await parseUploadedWorkbook(pool, cid, schema, body.workbookBase64, mode);
        if (parsed.error) return deny(res, 400, parsed.error);
        return sendJson(res, 200, { success: true, ...parsed });
      }

      if (sub === "excel" && sub2 === "import") {
        const mode = clean(body.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
        let rowsToSave = Array.isArray(body.rows) ? body.rows : [];
        let errors = [];
        if (body.workbookBase64) {
          const parsed = await parseUploadedWorkbook(pool, cid, schema, body.workbookBase64, mode);
          if (parsed.error) return deny(res, 400, parsed.error);
          rowsToSave = parsed.validRows;
          errors = parsed.errors;
        }
        if (!rowsToSave.length) return deny(res, 400, "No valid rows to import");

        let inserted = 0;
        let updated = 0;
        for (const item of rowsToSave) {
          const checked = validateRecordInput(schema, item.data || item, item.status || mode, item.effective_date, { defaultStatus: mode });
          if (checked.errors.length) {
            errors.push({ row: item.row || "", code: checked.record_code, message: checked.errors.join("; ") });
            continue;
          }
          const finalStatus = mode === "DRAFT" ? "DRAFT" : checked.status;
          const r = await pool.query(
            `INSERT INTO public.erp_std_master_records
             (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
             VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$10)
             ON CONFLICT (company_id, master_slug, record_code) DO UPDATE SET
               record_name=EXCLUDED.record_name,
               data=EXCLUDED.data,
               status=EXCLUDED.status,
               effective_date=EXCLUDED.effective_date,
               evidence_ref=EXCLUDED.evidence_ref,
               remarks=EXCLUDED.remarks,
               updated_by=EXCLUDED.updated_by,
               updated_at=NOW()
             RETURNING (xmax = 0) AS inserted`,
            [cid, slug, checked.record_code, checked.record_name, JSON.stringify(checked.data), finalStatus, checked.effective_date, clean(item.evidence_ref, 160), clean(item.remarks, 1500), user?.user_id || null]
          );
          if (r.rows[0].inserted) inserted++;
          else updated++;
        }
        return sendJson(res, 200, { success: true, inserted, updated, errors });
      }

      // Single record create / update
      const checked = validateRecordInput(schema, body.data || body, body.status, body.effective_date, { defaultStatus: "ACTIVE" });
      if (checked.errors.length) return deny(res, 400, checked.errors.join(" · "));

      const evidenceRef = clean(body.evidence_ref, 160);
      const remarks = clean(body.remarks, 1500);
      const recordId = Number(body.record_id) || 0;

      let r;
      if (recordId > 0) {
        r = await pool.query(
          `UPDATE public.erp_std_master_records
           SET record_code=$1, record_name=$2, data=$3::jsonb, status=$4, effective_date=$5, evidence_ref=$6, remarks=$7, updated_by=$8, updated_at=NOW()
           WHERE company_id=$9 AND master_slug=$10 AND record_id=$11
           RETURNING *`,
          [checked.record_code, checked.record_name, JSON.stringify(checked.data), checked.status, checked.effective_date, evidenceRef, remarks, user?.user_id || null, cid, slug, recordId]
        );
        if (!r.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      } else {
        r = await pool.query(
          `INSERT INTO public.erp_std_master_records
           (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$10)
           RETURNING *`,
          [cid, slug, checked.record_code, checked.record_name, JSON.stringify(checked.data), checked.status, checked.effective_date, evidenceRef, remarks, user?.user_id || null]
        );
      }
      return sendJson(res, 200, { success: true, row: serializeRow(r.rows[0]) });
    }

    if (req.method === "DELETE") {
      const sp = new URL(req.url, "http://localhost").searchParams;
      const id = Number(sp.get("id"));
      const hard = sp.get("hard") === "1";
      if (!Number.isSafeInteger(id) || id < 1) return deny(res, 400, "INVALID RECORD ID");
      if (hard) {
        const d = await pool.query(
          "DELETE FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 AND record_id=$3 RETURNING record_id, record_code",
          [cid, slug, id]
        );
        if (!d.rowCount) return deny(res, 404, "RECORD NOT FOUND");
        return sendJson(res, 200, { success: true, deletedCount: 1, deletedCode: d.rows[0].record_code });
      }
      const r = await pool.query(
        "UPDATE public.erp_std_master_records SET status='INACTIVE', updated_at=NOW(), updated_by=$3 WHERE company_id=$1 AND master_slug=$2 AND record_id=$4 RETURNING record_id",
        [cid, slug, user?.user_id || null, id]
      );
      if (!r.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      return sendJson(res, 200, { success: true });
    }

    return deny(res, 405, "METHOD NOT ALLOWED");
  } catch (e) {
    if (e.code === "23505") return deny(res, 409, `${schema.codeField} already exists for this master.`);
    console.error(`STD MASTER API [${slug}]:`, e);
    return deny(res, 500, "STANDARD MASTER REQUEST FAILED");
  }
}

module.exports = { handle };
