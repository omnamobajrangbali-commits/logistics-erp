"use strict";

const ExcelJS = require("exceljs");
const deps = require("./std-masters-deps");
const excelCache = require("./excel-response-cache");

const STATUS_OPTS = ["ACTIVE", "DRAFT", "INACTIVE"];
const DEP_SCHEMA = {
  slug: "department",
  code: "DEP-01",
  title: "Department Master",
  fields: [
    { key: "department_head_name", label: "Department Head", type: "combo", lookup: "employee", req: false }
  ]
};

let schemaReady = null;
async function ensureSchema(pool) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_master(
        department_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        department_code VARCHAR(40) NOT NULL,
        department_name VARCHAR(160) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        department_head_employee_id BIGINT,
        department_head_employee_code VARCHAR(40),
        department_head_name VARCHAR(180),
        status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','DRAFT','INACTIVE')),
        remarks TEXT NOT NULL DEFAULT '',
        created_by BIGINT,
        updated_by BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(company_id, department_code)
      )`);
      await pool.query("ALTER TABLE public.erp_department_master ADD COLUMN IF NOT EXISTS department_head_employee_id BIGINT");
      await pool.query("ALTER TABLE public.erp_department_master ADD COLUMN IF NOT EXISTS department_head_employee_code VARCHAR(40)");
      await pool.query(`
        DO $$
        DECLARE
          con record;
        BEGIN
          FOR con IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE n.nspname = 'public' AND t.relname = 'erp_department_master'
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) ILIKE '%status%'
              AND pg_get_constraintdef(c.oid) NOT ILIKE '%DRAFT%'
          LOOP
            EXECUTE format('ALTER TABLE public.erp_department_master DROP CONSTRAINT %I', con.conname);
          END LOOP;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'chk_erp_dept_status_vals'
          ) THEN
            ALTER TABLE public.erp_department_master
              ADD CONSTRAINT chk_erp_dept_status_vals CHECK (status IN ('ACTIVE','DRAFT','INACTIVE'));
          END IF;
          IF to_regclass('public.employees') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'fk_erp_dept_head_emp'
          ) THEN
            ALTER TABLE public.erp_department_master
              ADD CONSTRAINT fk_erp_dept_head_emp
              FOREIGN KEY (department_head_employee_id) REFERENCES public.employees(employee_id)
              ON DELETE RESTRICT NOT VALID;
          END IF;
        END $$;
      `);
      await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_pending_values(
        pending_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        field_key VARCHAR(40) NOT NULL,
        field_value VARCHAR(1000) NOT NULL,
        created_by VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(company_id, field_key, field_value)
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_import_batches(
        batch_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        file_name VARCHAR(200) NOT NULL DEFAULT 'upload.xlsx',
        import_mode VARCHAR(24) NOT NULL DEFAULT 'skip',
        import_status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
        total_rows INTEGER NOT NULL DEFAULT 0,
        inserted_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        batch_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
        error_details JSONB NOT NULL DEFAULT '[]'::jsonb,
        imported_by VARCHAR(120) NOT NULL DEFAULT 'system',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await pool.query("CREATE INDEX IF NOT EXISTS idx_erp_department_company_name ON public.erp_department_master(company_id, LOWER(department_name))");
      await pool.query("CREATE INDEX IF NOT EXISTS idx_erp_dept_imp_batches_co ON public.erp_department_import_batches(company_id, created_at DESC)");
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

const clean = (v, max = 500) => String(v ?? "").trim().slice(0, max);

function actorLabel(user) {
  return clean(user?.full_name || user?.username || user?.email || user?.user_id || "system", 120);
}

function normalizeStatus(raw, fallback = "ACTIVE") {
  const s = clean(raw, 16).toUpperCase();
  if (STATUS_OPTS.includes(s)) return s;
  return STATUS_OPTS.includes(fallback) ? fallback : "ACTIVE";
}

function cellText(cell) {
  if (!cell) return "";
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (v.text !== undefined) return String(v.text).trim();
    if (v.result !== undefined) return String(v.result).trim();
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || "").join("").trim();
  }
  return String(v).trim();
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

const HEADER_ALIASES = {
  department_code: ["department_code", "department_code*", "dept_code", "code"],
  department_name: ["department_name", "department_name*", "dept_name", "name"],
  description: ["description", "desc"],
  department_head_employee_id: ["department_head_id", "department_head_employee_id", "head_id", "emp_id"],
  department_head_employee_code: ["department_head_code", "department_head_employee_code", "head_code", "emp_code"],
  department_head_name: ["department_head_name", "department_head", "head_name", "head"],
  status: ["status"],
  remarks: ["remarks", "notes"]
};

function normHeader(raw) {
  return clean(raw, 120).toLowerCase().replace(/\*/g, "").trim().replace(/[\s\-]+/g, "_");
}

function mapRowAliases(rawObj) {
  const out = {};
  const normalized = {};
  for (const [k, v] of Object.entries(rawObj || {})) {
    normalized[normHeader(k)] = v;
  }
  for (const [targetKey, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const a of aliases) {
      if (normalized[a] !== undefined && clean(normalized[a]) !== "") {
        out[targetKey] = clean(normalized[a], targetKey === "description" || targetKey === "remarks" ? 1000 : 240);
        break;
      }
    }
  }
  return out;
}

/**
 * Validates Department Head Employee reference (ID, Code, Name) against live Employee Master lookup.
 */
async function resolveDepartmentHead(pool, cid, ref, lookupCache, mode = "strict") {
  const rawId = clean(ref.id, 64);
  const rawCode = clean(ref.code, 40);
  const rawName = clean(ref.name, 180);
  if (!rawId && !rawCode && !rawName) {
    return { id: null, code: null, name: null, errors: [] };
  }

  if (!lookupCache.has("employee")) {
    const res = await deps.fetchLookupResult(pool, cid, "employee", { activeOnly: false, limit: 1000 });
    lookupCache.set("employee", res);
  }
  const entry = lookupCache.get("employee") || { records: [], error: null };
  const recs = entry.records || [];

  if (entry.error) {
    return {
      id: null,
      code: null,
      name: null,
      errors: [{
        field: "Department Head",
        enteredValue: rawId || rawCode || rawName,
        description: `Unable to validate Employee Master: ${entry.error.message}`,
        suggestion: "Check database availability for Employee Master and retry."
      }]
    };
  }

  if (!recs.length) {
    return {
      id: null,
      code: null,
      name: null,
      errors: [{
        field: "Department Head",
        enteredValue: rawId || rawCode || rawName,
        description: "No records exist in Employee Master",
        suggestion: "Create records in Employee Master (EMP-01) first, or leave Department Head blank."
      }]
    };
  }

  const byId = new Map(recs.map((r) => [String(r.id), r]));
  const byCode = new Map(recs.map((r) => [String(r.code || "").toLowerCase(), r]));
  const byName = new Map(recs.map((r) => [String(r.name || "").toLowerCase(), r]));

  const hitById = rawId ? byId.get(rawId) : null;
  const hitByCode = rawCode ? byCode.get(rawCode.toLowerCase()) : null;
  const hitByName = rawName ? (byName.get(rawName.toLowerCase()) || byCode.get(rawName.toLowerCase()) || byId.get(rawName)) : null;

  if (rawId && !hitById) {
    return {
      id: null, code: null, name: null,
      errors: [{
        field: "Department Head ID",
        enteredValue: rawId,
        description: `Invalid Employee ID "${rawId}"`,
        suggestion: "Select a valid ID from the EMPLOYEE_LOOKUP sheet."
      }]
    };
  }
  if (rawCode && !hitByCode) {
    return {
      id: null, code: null, name: null,
      errors: [{
        field: "Department Head Code",
        enteredValue: rawCode,
        description: `Invalid Employee Code "${rawCode}"`,
        suggestion: "Select a valid Code from the EMPLOYEE_LOOKUP sheet."
      }]
    };
  }
  if (hitById && hitByCode && String(hitById.id) !== String(hitByCode.id)) {
    return {
      id: null, code: null, name: null,
      errors: [{
        field: "Department Head",
        enteredValue: `ID=${rawId}, Code=${rawCode}`,
        description: `Employee ID "${rawId}" (${hitById.code}) does not match Code "${rawCode}" (ID=${hitByCode.id})`,
        suggestion: `Use matching ID & Code from EMPLOYEE_LOOKUP (e.g. ID=${hitById.id}, Code=${hitById.code}).`
      }]
    };
  }
  const matched = hitById || hitByCode || hitByName;
  if (!matched) {
    return {
      id: null, code: null, name: null,
      errors: [{
        field: "Department Head",
        enteredValue: rawName || rawCode || rawId,
        description: `"${rawName || rawCode || rawId}" not found in Employee Master`,
        suggestion: mode === "excel"
          ? "Select a valid Employee ID, Code, or Name from EMPLOYEE_LOOKUP."
          : "Select a valid employee from the searchable Department Head dropdown."
      }]
    };
  }
  if (matched.status === "INACTIVE") {
    return {
      id: null, code: null, name: null,
      errors: [{
        field: "Department Head",
        enteredValue: matched.display,
        description: `Employee "${matched.display}" is INACTIVE`,
        suggestion: "Select an Active employee or activate this record first."
      }]
    };
  }
  return { id: Number(matched.id) || null, code: matched.code, name: matched.name, errors: [] };
}

async function sendTemplateWorkbook(res, pool, cid, mode = "sample") {
  const filename = mode === "blank" ? "DEP-01_Department_Blank_Template.xlsx" : "DEP-01_Department_Sample_Template.xlsx";
  const cacheKey = `department-template:${cid}:${mode}`;
  const cached = excelCache.get(cacheKey);
  if (cached) return excelCache.send(res, cached, filename);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const empRes = await deps.fetchLookupResult(pool, cid, "employee", { activeOnly: false, limit: 500 });
  const empRecs = empRes.records || [];

  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ header: "Item", key: "k", width: 30 }, { header: "Details", key: "v", width: 82 }];
  ins.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ins.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ins.addRow({ k: "Master Name", v: "Department Master (DEP-01)" });
  ins.addRow({ k: "Data Entry Sheet", v: "Fill records in 'DEP_DATA' starting from Row 2. Do not rename headers." });
  ins.addRow({ k: "Template Mode", v: mode === "blank" ? "Blank Template (ready for clean entry)" : "Sample Template (includes 1 sample row — replace before upload)" });
  ins.addRow({ k: "Mandatory Fields (*)", v: "Department Code*, Department Name*" });
  ins.addRow({ k: "Supporting Master Lookups", v: "Employee Master (EMPLOYEE_LOOKUP)" });
  ins.addRow({ k: "ID & Code Rule", v: "Select valid Employee ID or Code from EMPLOYEE_LOOKUP. If BOTH ID and Code are supplied, both must belong to the same employee. Inactive employees are blocked." });
  ins.addRow({ k: "Status Values", v: "ACTIVE, DRAFT, INACTIVE" });

  const ws = wb.addWorksheet("DEP_DATA");
  const cols = [
    { header: "Department Code*", key: "department_code", width: 20 },
    { header: "Department Name*", key: "department_name", width: 28 },
    { header: "Description", key: "description", width: 36 },
    { header: "Department Head ID", key: "department_head_employee_id", width: 20 },
    { header: "Department Head Code", key: "department_head_employee_code", width: 22 },
    { header: "Department Head Name", key: "department_head_name", width: 28 },
    { header: "Status", key: "status", width: 14 },
    { header: "Remarks", key: "remarks", width: 30 }
  ];
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  const activeEmp = empRecs.find((r) => r.status !== "INACTIVE");
  if (mode !== "blank") {
    ws.addRow({
      department_code: "ACC",
      department_name: "Accounts",
      description: "Accounting, billing, and bookkeeping",
      department_head_employee_id: activeEmp ? activeEmp.id : "",
      department_head_employee_code: activeEmp ? activeEmp.code : "",
      department_head_name: activeEmp ? activeEmp.name : "",
      status: "ACTIVE",
      remarks: "Sample row — replace before upload"
    });
  }

  // Lookup sheet
  const lws = wb.addWorksheet("EMPLOYEE_LOOKUP");
  lws.columns = [
    { header: "ID", key: "id", width: 12 },
    { header: "Code", key: "code", width: 20 },
    { header: "Name", key: "name", width: 34 },
    { header: "Status", key: "status", width: 14 }
  ];
  lws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  lws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14532D" } };
  lws.views = [{ state: "frozen", ySplit: 1 }];
  if (empRecs.length) {
    empRecs.forEach((r) => lws.addRow({ id: r.id, code: r.code, name: r.name, status: r.status }));
  } else {
    lws.addRow({ id: "", code: "", name: empRes.error ? `Lookup Error: ${empRes.error.message}` : "No Employee records found", status: "" });
  }

  // Data validation dropdowns
  const statusList = '"ACTIVE,DRAFT,INACTIVE"';
  for (let r = 2; r <= 201; r++) {
    ws.getCell(r, 7).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [statusList]
    };
    if (empRecs.length) {
      const last = empRecs.length + 1;
      ws.getCell(r, 4).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'EMPLOYEE_LOOKUP'!$A$2:$A$${last}`]
      };
      ws.getCell(r, 5).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'EMPLOYEE_LOOKUP'!$B$2:$B$${last}`]
      };
      ws.getCell(r, 6).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'EMPLOYEE_LOOKUP'!$C$2:$C$${last}`]
      };
    }
  }

  const buffer = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
  return excelCache.send(res, buffer, filename);
}

async function sendExportWorkbook(res, rows, scopeLabel = "All") {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const ws = wb.addWorksheet("Departments");
  const cols = [
    { header: "Department ID", key: "department_id", width: 14 },
    { header: "Department Code", key: "department_code", width: 18 },
    { header: "Department Name", key: "department_name", width: 28 },
    { header: "Description", key: "description", width: 34 },
    { header: "Department Head ID", key: "department_head_employee_id", width: 18 },
    { header: "Department Head Code", key: "department_head_employee_code", width: 20 },
    { header: "Department Head Name", key: "department_head_name", width: 28 },
    { header: "Status", key: "status", width: 12 },
    { header: "Remarks", key: "remarks", width: 28 }
  ];
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };
  rows.forEach((r) => ws.addRow({
    department_id: r.department_id ?? "",
    department_code: r.department_code ?? "",
    department_name: r.department_name ?? "",
    description: r.description ?? "",
    department_head_employee_id: r.department_head_employee_id ?? "",
    department_head_employee_code: r.department_head_employee_code ?? "",
    department_head_name: r.department_head_name ?? "",
    status: r.status ?? "ACTIVE",
    remarks: r.remarks ?? ""
  }));
  const fname = `DEP-01_Department_${scopeLabel}_Export.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${fname}"`,
    "Content-Length": buffer.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buffer));
}

async function sendErrorReportWorkbook(res, errors) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const ws = wb.addWorksheet("Import_Errors");
  ws.columns = [
    { header: "Row #", key: "row", width: 10 },
    { header: "Department Code", key: "code", width: 18 },
    { header: "Field", key: "field", width: 24 },
    { header: "Entered Value", key: "enteredValue", width: 26 },
    { header: "Error Description", key: "description", width: 46 },
    { header: "Correction Suggestion", key: "suggestion", width: 42 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const e of errors || []) {
    if (Array.isArray(e.details) && e.details.length) {
      e.details.forEach((d) => ws.addRow({
        row: e.row ?? "",
        code: e.code ?? "",
        field: d.field ?? "",
        enteredValue: d.enteredValue ?? "",
        description: d.description ?? e.message ?? "",
        suggestion: d.suggestion ?? ""
      }));
    } else {
      ws.addRow({
        row: e.row ?? "",
        code: e.code ?? "",
        field: e.field ?? "",
        enteredValue: e.enteredValue ?? "",
        description: e.description ?? e.message ?? "",
        suggestion: e.suggestion ?? ""
      });
    }
  }
  const buffer = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="DEP-01_Import_Errors.xlsx"`,
    "Content-Length": buffer.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buffer));
}

async function parseDepartmentInput(pool, cid, { workbookBase64, rows: rawRows }, defaultStatus = "DRAFT") {
  let items = [];
  if (workbookBase64) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(workbookBase64, "base64"));
    const ws = wb.getWorksheet("DEP_DATA") || wb.getWorksheet("Departments") ||
      wb.worksheets.find((s) => !/^(instructions|.*_lookup)$/i.test(s.name)) || wb.worksheets[0];
    if (!ws) return { error: "Excel workbook has no data worksheet" };
    const headers = [];
    ws.getRow(1).eachCell((cell, col) => { headers[col] = cellText(cell); });
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const raw = {};
      headers.forEach((h, col) => { if (h) raw[h] = cellText(row.getCell(col)); });
      if (Object.values(raw).some((v) => clean(v))) items.push({ rowNum: n, raw });
    });
  } else if (Array.isArray(rawRows)) {
    items = rawRows.map((raw, i) => ({ rowNum: i + 2, raw }));
  }

  if (!items.length) return { error: "No data rows found to import" };

  const lookupCache = new Map();
  const seenCodes = new Map();
  const validRows = [];
  const errors = [];
  const duplicates = [];

  for (const { rowNum, raw } of items) {
    const mapped = mapRowAliases(raw);
    const code = clean(mapped.department_code, 40).toUpperCase();
    const name = clean(mapped.department_name, 160);
    const status = normalizeStatus(mapped.status, defaultStatus);
    const details = [];

    if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code)) {
      details.push({
        field: "Department Code",
        enteredValue: code,
        description: "Valid Department Code required (2–40 letters, numbers, dot, underscore or hyphen)",
        suggestion: "Example: ACC, HR, FLEET-01"
      });
    } else if (seenCodes.has(code)) {
      duplicates.push({ row: rowNum, code, firstRow: seenCodes.get(code) });
      details.push({
        field: "Department Code",
        enteredValue: code,
        description: `Duplicate Department Code "${code}" (already in Row ${seenCodes.get(code)})`,
        suggestion: "Remove duplicate rows or use unique Department Codes."
      });
    } else {
      seenCodes.set(code, rowNum);
    }

    if (!name) {
      details.push({
        field: "Department Name",
        enteredValue: "",
        description: "Department Name is required",
        suggestion: "Enter a descriptive Department Name."
      });
    }

    const rawStatus = clean(mapped.status, 16).toUpperCase();
    if (rawStatus && !STATUS_OPTS.includes(rawStatus)) {
      details.push({
        field: "Status",
        enteredValue: rawStatus,
        description: `Invalid Status "${rawStatus}"`,
        suggestion: "Use ACTIVE, DRAFT, or INACTIVE."
      });
    }

    const head = await resolveDepartmentHead(
      pool,
      cid,
      {
        id: mapped.department_head_employee_id,
        code: mapped.department_head_employee_code,
        name: mapped.department_head_name
      },
      lookupCache,
      "excel"
    );
    if (head.errors.length) details.push(...head.errors);

    if (details.length) {
      errors.push({
        row: rowNum,
        code,
        field: details[0].field,
        enteredValue: details[0].enteredValue,
        description: details.map((d) => d.description).join("; "),
        suggestion: details[0].suggestion,
        message: details.map((d) => d.description).join("; "),
        details
      });
    } else {
      validRows.push({
        row: rowNum,
        department_code: code,
        department_name: name,
        description: clean(mapped.description, 1000),
        department_head_employee_id: head.id,
        department_head_employee_code: head.code,
        department_head_name: head.name,
        status,
        remarks: clean(mapped.remarks, 1000)
      });
    }
  }

  return {
    totalRows: items.length,
    validCount: validRows.length,
    errorCount: errors.length,
    duplicateCount: duplicates.length,
    duplicates,
    validRows,
    errors
  };
}

async function checkDepartmentReferences(pool, cid, ids) {
  const blocked = new Map();
  const strIds = ids.map(String);
  for (let i = 0; i < ids.length; i += 500) {
    const idBatch = ids.slice(i, i + 500);
    const strBatch = strIds.slice(i, i + 500);
    try {
      const empRefs = await pool.query(
        `SELECT department_id, COUNT(*)::int AS cnt
         FROM public.employees
         WHERE company_id=$1 AND department_id=ANY($2::bigint[])
         GROUP BY department_id`,
        [cid, idBatch]
      );
      for (const r of empRefs.rows || []) {
        const k = Number(r.department_id);
        if (!blocked.has(k)) blocked.set(k, []);
        blocked.get(k).push(`Employee Master (${r.cnt})`);
      }
    } catch (e) {
      if (e.code !== "42703" && e.code !== "42P01") throw e;
    }
    try {
      const relRefs = await pool.query(
        `SELECT target_id, source_slug, COUNT(*)::int AS cnt
         FROM public.erp_master_relations
         WHERE company_id=$1 AND target_master='department' AND target_id=ANY($2::text[])
         GROUP BY target_id, source_slug`,
        [cid, strBatch]
      );
      for (const r of relRefs.rows || []) {
        const k = Number(r.target_id);
        if (!blocked.has(k)) blocked.set(k, []);
        blocked.get(k).push(`${r.source_slug} (${r.cnt})`);
      }
    } catch (e) {
      if (e.code !== "42P01") throw e;
    }
  }
  return blocked;
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");
  try {
    await ensureSchema(pool);

    if (req.method === "GET") {
      if (urlPath.endsWith("/dependencies")) {
        const dependencies = await deps.getMasterDependencies(pool, cid, DEP_SCHEMA);
        return sendJson(res, 200, { success: true, dependencies });
      }
      if (urlPath.endsWith("/import-history")) {
        const r = await pool.query(
          `SELECT batch_id, file_name, import_mode, import_status, total_rows, inserted_count, updated_count,
                  skipped_count, error_count, batch_status, error_details, imported_by, created_at
           FROM public.erp_department_import_batches
           WHERE company_id=$1
           ORDER BY created_at DESC LIMIT 100`,
          [cid]
        );
        return sendJson(res, 200, { success: true, rows: r.rows });
      }
      if (urlPath.endsWith("/pending-values")) {
        const d = await pool.query(
          "SELECT field_key, field_value FROM public.erp_department_pending_values WHERE company_id=$1 ORDER BY field_value",
          [cid]
        );
        return sendJson(res, 200, { success: true, rows: d.rows });
      }

      const q = new URL(req.url, "http://localhost").searchParams;
      if (q.get("format") === "template") {
        const mode = clean(q.get("mode"), 16).toLowerCase() === "blank" ? "blank" : "sample";
        return await sendTemplateWorkbook(res, pool, cid, mode);
      }
      if (q.get("format") === "xlsx") {
        const scope = clean(q.get("scope"), 16).toLowerCase();
        let effSearch = clean(q.get("q"), 160);
        let effStatus = normalizeStatus(q.get("status"), "");
        if (!STATUS_OPTS.includes(clean(q.get("status"), 16).toUpperCase())) effStatus = "";
        let scopeLabel = "Filtered";
        if (scope === "all" || !scope) { effSearch = ""; effStatus = ""; scopeLabel = "All"; }
        else if (scope === "active") { effSearch = ""; effStatus = "ACTIVE"; scopeLabel = "Active"; }
        else if (scope === "inactive") { effSearch = ""; effStatus = "INACTIVE"; scopeLabel = "Inactive"; }
        const data = await pool.query(
          `SELECT department_id, department_code, department_name, description,
                  department_head_employee_id, department_head_employee_code, department_head_name,
                  status, remarks
           FROM public.erp_department_master
           WHERE company_id=$1
             AND ($2='' OR department_code ILIKE '%'||$2||'%' OR department_name ILIKE '%'||$2||'%' OR COALESCE(department_head_name,'') ILIKE '%'||$2||'%')
             AND ($3='' OR status=$3)
           ORDER BY department_code`,
          [cid, effSearch, effStatus]
        );
        return await sendExportWorkbook(res, data.rows, scopeLabel);
      }
      if (q.get("options") === "employees") {
        const empRes = await deps.fetchLookupResult(pool, cid, "employee", { activeOnly: true, limit: 800 });
        if (empRes.error) return deny(res, 503, `Employee lookup failed: ${empRes.error.message}`);
        return sendJson(res, 200, {
          success: true,
          employees: empRes.records.map((r) => ({
            employee_id: r.id,
            employee_code: r.code,
            employee_name: r.name,
            status: r.status
          }))
        });
      }

      const search = clean(q.get("q"), 160);
      const rawSt = clean(q.get("status"), 12).toUpperCase();
      const status = STATUS_OPTS.includes(rawSt) ? rawSt : "";
      const r = await pool.query(
        `SELECT department_id, department_code, department_name, description,
                department_head_employee_id, department_head_employee_code, department_head_name,
                status, remarks, created_at, updated_at
         FROM public.erp_department_master
         WHERE company_id=$1
           AND ($2='' OR department_code ILIKE '%'||$2||'%' OR department_name ILIKE '%'||$2||'%' OR COALESCE(department_head_name,'') ILIKE '%'||$2||'%')
           AND ($3='' OR status=$3)
         ORDER BY department_code`,
        [cid, search, status]
      );
      return sendJson(res, 200, { success: true, rows: r.rows });
    }

    if (req.method === "POST") {
      const body = await readBody(req, 10 * 1024 * 1024);

      if (urlPath.endsWith("/pending-values")) {
        const field = clean(body.field_key, 40);
        const value = clean(body.field_value, 1000);
        if (!["department_code", "department_name", "description"].includes(field) || !value) {
          return deny(res, 400, "INVALID PENDING VALUE");
        }
        await pool.query(
          `INSERT INTO public.erp_department_pending_values(company_id, field_key, field_value, created_by)
           VALUES($1,$2,$3,$4) ON CONFLICT(company_id, field_key, field_value) DO NOTHING`,
          [cid, field, value, String(user?.user_id || "")]
        );
        return sendJson(res, 200, { success: true });
      }

      if (urlPath.endsWith("/excel/error-report")) {
        return await sendErrorReportWorkbook(res, Array.isArray(body.errors) ? body.errors : []);
      }

      if (urlPath.endsWith("/excel/parse")) {
        const importStatus = normalizeStatus(body.importStatus, "DRAFT");
        const parsed = await parseDepartmentInput(pool, cid, { workbookBase64: body.workbookBase64, rows: body.rows }, importStatus);
        if (parsed.error) return deny(res, 400, parsed.error);
        return sendJson(res, 200, { success: true, ...parsed });
      }

      if (urlPath.endsWith("/import")) {
        const conflictMode = clean(body.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
        const importStatus = normalizeStatus(body.importStatus, "DRAFT");
        const fileName = clean(body.fileName || "upload.xlsx", 200);
        let validRows = [];
        let errors = Array.isArray(body.errors) ? [...body.errors] : [];

        if (body.workbookBase64 || (Array.isArray(body.rows) && body.rows.length)) {
          const parsed = await parseDepartmentInput(pool, cid, { workbookBase64: body.workbookBase64, rows: body.rows }, importStatus);
          if (parsed.error) return deny(res, 400, parsed.error);
          validRows = parsed.validRows;
          errors = parsed.errors;
        } else {
          return deny(res, 400, "No rows provided to import");
        }

        let inserted = 0;
        let updated = 0;
        let skipped = 0;
        const importRows = validRows.map((x) => ({
          department_code: x.department_code,
          department_name: x.department_name,
          description: x.description,
          department_head_employee_id: x.department_head_employee_id,
          department_head_employee_code: x.department_head_employee_code,
          department_head_name: x.department_head_name,
          status: importStatus === "DRAFT" ? "DRAFT" : normalizeStatus(x.status, "ACTIVE"),
          remarks: x.remarks
        }));
        if (importRows.length) {
          const recordset = `SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(
            department_code text, department_name text, description text,
            department_head_employee_id bigint, department_head_employee_code text,
            department_head_name text, status text, remarks text
          )`;
          if (conflictMode === "skip") {
            const saved = await pool.query(
              `INSERT INTO public.erp_department_master
                 (company_id, department_code, department_name, description, department_head_employee_id, department_head_employee_code, department_head_name, status, remarks, created_by, updated_by)
               SELECT $1, x.department_code, x.department_name, x.description, x.department_head_employee_id, x.department_head_employee_code, x.department_head_name, x.status, x.remarks, $3, $3
               FROM (${recordset}) x
               ON CONFLICT(company_id, department_code) DO NOTHING
               RETURNING department_id`,
              [cid, JSON.stringify(importRows), user?.user_id || null]
            );
            inserted = saved.rowCount || 0;
            skipped = importRows.length - inserted;
          } else {
            const saved = await pool.query(
              `INSERT INTO public.erp_department_master
                 (company_id, department_code, department_name, description, department_head_employee_id, department_head_employee_code, department_head_name, status, remarks, created_by, updated_by)
               SELECT $1, x.department_code, x.department_name, x.description, x.department_head_employee_id, x.department_head_employee_code, x.department_head_name, x.status, x.remarks, $3, $3
               FROM (${recordset}) x
               ON CONFLICT(company_id, department_code) DO UPDATE SET
                 department_name=EXCLUDED.department_name,
                 description=EXCLUDED.description,
                 department_head_employee_id=EXCLUDED.department_head_employee_id,
                 department_head_employee_code=EXCLUDED.department_head_employee_code,
                 department_head_name=EXCLUDED.department_head_name,
                 status=EXCLUDED.status,
                 remarks=EXCLUDED.remarks,
                 updated_by=EXCLUDED.updated_by,
                 updated_at=NOW()
               RETURNING (xmax=0) AS inserted`,
              [cid, JSON.stringify(importRows), user?.user_id || null]
            );
            inserted = (saved.rows || []).filter((x) => x.inserted).length;
            updated = (saved.rows || []).length - inserted;
          }
        }

        const totalProcessed = inserted + updated + skipped + errors.length;
        const batchStatus = errors.length === 0 ? "COMPLETED" : (inserted + updated > 0 ? "PARTIAL" : "FAILED");
        await pool.query(
          `INSERT INTO public.erp_department_import_batches
             (company_id, file_name, import_mode, import_status, total_rows, inserted_count, updated_count, skipped_count, error_count, batch_status, error_details, imported_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12)`,
          [cid, fileName, conflictMode, importStatus, totalProcessed, inserted, updated, skipped, errors.length, batchStatus, JSON.stringify(errors.slice(0, 100)), actorLabel(user)]
        );

        return sendJson(res, 200, { success: true, inserted, updated, skipped, errorCount: errors.length, errors });
      }

      if (urlPath.endsWith("/bulk-delete")) {
        const rawIds = Array.isArray(body.ids) ? body.ids : [];
        const ids = [...new Set(rawIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one department to delete");
        const blocked = await checkDepartmentReferences(pool, cid, ids);
        const deletable = ids.filter((id) => !blocked.has(id));
        const skipped = ids
          .filter((id) => blocked.has(id))
          .map((id) => ({ id, reason: `Referenced by: ${blocked.get(id).join(", ")}` }));
        let deletedCount = 0;
        let deletedCodes = [];
        for (let i = 0; i < deletable.length; i += 500) {
          const chunk = deletable.slice(i, i + 500);
          const del = await pool.query(
            "DELETE FROM public.erp_department_master WHERE company_id=$1 AND department_id=ANY($2::bigint[]) RETURNING department_id, department_code",
            [cid, chunk]
          );
          deletedCount += del.rowCount;
          deletedCodes.push(...del.rows.map((x) => x.department_code));
        }
        return sendJson(res, 200, {
          success: true,
          deletedCount,
          deletedCodes,
          skipped,
          message: skipped.length
            ? `Deleted ${deletedCount} department(s); skipped ${skipped.length} referenced department(s).`
            : `Deleted ${deletedCount} department(s).`
        });
      }

      if (urlPath.endsWith("/bulk-status")) {
        const rawIds = Array.isArray(body.ids) ? body.ids : [];
        const ids = [...new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isSafeInteger(n) && n > 0))];
        const nextStatus = clean(body.status, 16).toUpperCase();
        if (!ids.length) {
          return sendJson(res, 400, { success: false, error: "Select at least one department to change status", message: "Select at least one department to change status" });
        }
        if (!STATUS_OPTS.includes(nextStatus)) {
          return sendJson(res, 400, { success: false, error: "Invalid status. Allowed: ACTIVE, DRAFT, INACTIVE", message: "Invalid status. Allowed: ACTIVE, DRAFT, INACTIVE" });
        }
        const rawUid = Number(user?.user_id);
        const actorId = Number.isSafeInteger(rawUid) && rawUid > 0 ? rawUid : null;
        const upd = await pool.query(
          `UPDATE public.erp_department_master
           SET status=$3, updated_by=$4, updated_at=NOW()
           WHERE company_id=$1 AND department_id=ANY($2::bigint[])
           RETURNING department_id, department_code`,
          [cid, ids, nextStatus, actorId]
        );
        const updatedRows = upd.rows || [];
        return sendJson(res, 200, {
          success: true,
          status: nextStatus,
          updatedCount: upd.rowCount ?? updatedRows.length,
          ids: updatedRows.map((x) => Number(x.department_id)),
          updatedCodes: updatedRows.map((x) => x.department_code),
          message: `Updated ${upd.rowCount ?? updatedRows.length} department(s) to ${nextStatus}.`
        });
      }

      // Single department create / update
      const code = clean(body.department_code, 40).toUpperCase();
      const name = clean(body.department_name, 160);
      if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code)) {
        return deny(res, 400, "Department Code: use 2–40 letters, numbers, dot, underscore or hyphen");
      }
      if (!name) return deny(res, 400, "Department Name is required");

      const lookupCache = new Map();
      const head = await resolveDepartmentHead(
        pool,
        cid,
        {
          id: body.department_head_employee_id,
          code: body.department_head_employee_code,
          name: body.department_head_name
        },
        lookupCache,
        "strict"
      );
      if (head.errors.length) return deny(res, 400, head.errors.map((e) => e.description).join(" · "));

      const status = normalizeStatus(body.status, "ACTIVE");
      const values = [
        code, name, clean(body.description, 1000),
        head.id, head.code, head.name,
        status, clean(body.remarks, 1000),
        user?.user_id || null, cid
      ];
      let r;
      if (Number(body.department_id) > 0) {
        r = await pool.query(
          `UPDATE public.erp_department_master
           SET department_code=$1, department_name=$2, description=$3,
               department_head_employee_id=$4, department_head_employee_code=$5, department_head_name=$6,
               status=$7, remarks=$8, updated_by=$9, updated_at=NOW()
           WHERE company_id=$10 AND department_id=$11
           RETURNING department_id, department_code, department_name, description, department_head_employee_id, department_head_employee_code, department_head_name, status, remarks, created_at, updated_at`,
          [...values, Number(body.department_id)]
        );
        if (!r.rowCount) return deny(res, 404, "DEPARTMENT NOT FOUND");
      } else {
        r = await pool.query(
          `INSERT INTO public.erp_department_master
             (department_code, department_name, description, department_head_employee_id, department_head_employee_code, department_head_name, status, remarks, created_by, updated_by, company_id)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10)
           RETURNING department_id, department_code, department_name, description, department_head_employee_id, department_head_employee_code, department_head_name, status, remarks, created_at, updated_at`,
          values
        );
      }
      return sendJson(res, 200, { success: true, row: r.rows[0] });
    }

    if (req.method === "DELETE") {
      const sp = new URL(req.url, "http://localhost").searchParams;
      const id = Number(sp.get("id"));
      const hard = sp.get("hard") === "1";
      if (!Number.isSafeInteger(id) || id < 1) return deny(res, 400, "INVALID DEPARTMENT ID");
      if (hard) {
        const blocked = await checkDepartmentReferences(pool, cid, [id]);
        if (blocked.has(id)) {
          return deny(res, 409, `Cannot delete: department is referenced by ${blocked.get(id).join(", ")}. Deactivate it instead.`);
        }
        const d = await pool.query(
          "DELETE FROM public.erp_department_master WHERE company_id=$1 AND department_id=$2 RETURNING department_id, department_code",
          [cid, id]
        );
        if (!d.rowCount) return deny(res, 404, "DEPARTMENT NOT FOUND");
        return sendJson(res, 200, { success: true, deletedCount: 1, deletedCode: d.rows[0].department_code });
      }
      const r = await pool.query(
        "UPDATE public.erp_department_master SET status='INACTIVE', updated_at=NOW(), updated_by=$3 WHERE company_id=$1 AND department_id=$2 RETURNING department_id",
        [cid, id, user?.user_id || null]
      );
      if (!r.rowCount) return deny(res, 404, "DEPARTMENT NOT FOUND");
      return sendJson(res, 200, { success: true });
    }

    return deny(res, 405, "METHOD NOT ALLOWED");
  } catch (e) {
    if (e.code === "23505") return deny(res, 409, "Department Code already exists");
    console.error("DEPARTMENT MASTER API:", e);
    return deny(res, 500, "DEPARTMENT MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema };
