"use strict";
const ExcelJS = require("exceljs");
const { MODULES_BY_CODE, BY_CODE, BY_ALIAS, BY_MODULE, getByCode } = require("./erp-modules-schema");
const stdDeps = require("./std-masters-deps");

let schemaReady = null;
async function ensureSchema(pool) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_module_records (
          record_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          branch_id BIGINT NULL,
          financial_year VARCHAR(24) NOT NULL DEFAULT '',
          module_code VARCHAR(12) NOT NULL,
          form_code VARCHAR(24) NOT NULL,
          form_slug VARCHAR(32) NOT NULL,
          doc_no VARCHAR(64) NOT NULL,
          doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
          title VARCHAR(240) NOT NULL DEFAULT '',
          party_name VARCHAR(240) NOT NULL DEFAULT '',
          amount NUMERIC(18,2) NOT NULL DEFAULT 0,
          status VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
          data JSONB NOT NULL DEFAULT '{}'::jsonb,
          remarks TEXT NOT NULL DEFAULT '',
          created_by BIGINT NULL,
          updated_by BIGINT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, form_code, doc_no)
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_mod_rec_lookup
        ON public.erp_module_records (company_id, module_code, form_code, status)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_mod_rec_date
        ON public.erp_module_records (company_id, form_code, doc_date DESC)
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_module_seq (
          company_id BIGINT NOT NULL,
          form_code VARCHAR(24) NOT NULL,
          fy VARCHAR(24) NOT NULL,
          last_no INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (company_id, form_code, fy)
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
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  const s = String(val).trim();
  if (!s) return "";
  if (isoDateRe.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

function currentFyLabel(dateStr) {
  const d = dateStr && isoDateRe.test(dateStr) ? new Date(dateStr + "T00:00:00Z") : new Date();
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const startY = m >= 4 ? y : y - 1;
  return `${String(startY).slice(-2)}-${String(startY + 1).slice(-2)}`;
}

function safeExcelCell(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function resolveSchema(rawCode) {
  const k = clean(rawCode, 32).toUpperCase();
  if (!k) return null;
  return BY_CODE[k] || BY_ALIAS[k] || getByCode(k) || null;
}

function parseNumeric(val) {
  if (val === null || val === undefined || val === "") return 0;
  const n = Number(String(val).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function serializeRecord(r) {
  return {
    record_id: Number(r.record_id),
    company_id: Number(r.company_id),
    branch_id: r.branch_id ? Number(r.branch_id) : null,
    financial_year: r.financial_year || "",
    module_code: r.module_code,
    form_code: r.form_code,
    form_slug: r.form_slug,
    doc_no: r.doc_no,
    doc_date: r.doc_date ? String(r.doc_date).slice(0, 10) : "",
    title: r.title || "",
    party_name: r.party_name || "",
    amount: Number(r.amount || 0),
    status: r.status || "DRAFT",
    data: r.data && typeof r.data === "object" ? r.data : {},
    remarks: r.remarks || "",
    created_by: r.created_by ? Number(r.created_by) : null,
    updated_by: r.updated_by ? Number(r.updated_by) : null,
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function validateAndExtract(schema, body, opts = {}) {
  const rawData = body && typeof body.data === "object" && body.data ? body.data : {};
  const data = {};
  const errors = [];

  for (const field of schema.fields || []) {
    const raw = rawData[field.key];
    if (field.type === "number") {
      const s = clean(raw, 40);
      if (field.required && s === "") {
        errors.push(`${field.label} is required`);
        data[field.key] = "";
      } else if (s === "") {
        data[field.key] = "";
      } else {
        const n = Number(s.replace(/,/g, ""));
        if (!Number.isFinite(n)) {
          errors.push(`${field.label} must be a valid number`);
          data[field.key] = s;
        } else {
          data[field.key] = n;
        }
      }
      continue;
    }
    if (field.type === "date") {
      const s = clean(raw, 32);
      const nd = s ? normalizeDate(s) : "";
      if (field.required && !nd) errors.push(`${field.label} is required`);
      else if (s && !nd) errors.push(`${field.label} must be a valid date (YYYY-MM-DD)`);
      data[field.key] = nd;
      continue;
    }
    const maxLen = field.type === "textarea" ? 2000 : 320;
    const s = clean(raw, maxLen);
    if (field.required && !s) errors.push(`${field.label} is required`);
    data[field.key] = s;
    if (field.lookup) {
      const fkId = clean(rawData[`${field.key}_id`], 64);
      const fkCode = clean(rawData[`${field.key}_code`], 80);
      if (fkId) data[`${field.key}_id`] = fkId;
      if (fkCode) data[`${field.key}_code`] = fkCode;
    }
  }

  const allowedStatuses = Array.isArray(schema.statuses) && schema.statuses.length
    ? schema.statuses.map((x) => x.toUpperCase())
    : ["DRAFT", "OPEN", "APPROVED", "COMPLETED", "CANCELLED"];
  const rawStatus = clean(body.status || allowedStatuses[0], 40).toUpperCase();
  const status = allowedStatuses.includes(rawStatus) ? rawStatus : allowedStatuses[0];

  const docDate = normalizeDate(body.doc_date) || new Date().toISOString().slice(0, 10);
  const fy = clean(body.financial_year || currentFyLabel(docDate), 24);
  const remarks = clean(body.remarks, 2000);
  const branchIdNum = Number(body.branch_id);
  const branch_id = Number.isSafeInteger(branchIdNum) && branchIdNum > 0 ? branchIdNum : null;

  // Derive party_name, amount, title from schema field flags
  const partyField = (schema.fields || []).find((f) => f.isParty);
  const amountField = (schema.fields || []).find((f) => f.isAmount);
  const titleField = (schema.fields || []).find((f) => f.required && f.type !== "number" && f.type !== "date")
    || (schema.fields || []).find((f) => f.summary && f.type !== "number" && f.type !== "date")
    || (schema.fields || [])[0];

  const party_name = clean(body.party_name || (partyField ? data[partyField.key] : ""), 240);
  const amount = amountField ? parseNumeric(data[amountField.key]) : parseNumeric(body.amount);
  const title = clean(body.title || (titleField ? data[titleField.key] : "") || schema.title, 240);

  const manualDocNo = clean(body.doc_no, 64).toUpperCase();
  if (opts.requireDocNo && !manualDocNo) {
    errors.push("Document number is required");
  }

  return {
    data,
    status,
    doc_date: docDate,
    financial_year: fy,
    branch_id,
    party_name,
    amount,
    title,
    remarks,
    doc_no: manualDocNo,
    errors
  };
}

async function nextDocNo(pool, cid, schema, fy) {
  const prefix = clean(schema.prefix || schema.code, 16).toUpperCase();
  const r = await pool.query(
    `INSERT INTO public.erp_module_seq (company_id, form_code, fy, last_no)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (company_id, form_code, fy)
     DO UPDATE SET last_no = public.erp_module_seq.last_no + 1
     RETURNING last_no`,
    [cid, schema.code, fy]
  );
  const seq = Number(r.rows?.[0]?.last_no || Date.now() % 100000);
  return `${prefix}/${fy}/${String(seq).padStart(4, "0")}`;
}

async function sendExportWorkbook(res, schema, rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.created = new Date();
  const safeSheet = clean(schema.code + " " + schema.title, 31).replace(/[*?:\\/\[\]]/g, " ");
  const ws = wb.addWorksheet(safeSheet || schema.code);

  const fields = schema.fields || [];
  const columns = [
    { header: "Doc No", key: "doc_no", width: 18 },
    { header: "Doc Date", key: "doc_date", width: 13 },
    { header: "Status", key: "status", width: 14 },
    ...fields.map((f) => ({ header: f.label, key: `f_${f.key}`, width: Math.max(15, Math.min(34, f.label.length + 6)) })),
    { header: "Remarks", key: "remarks", width: 28 },
    { header: "Updated At", key: "updated_at", width: 20 }
  ];
  ws.columns = columns;

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const r of rows) {
    const rowObj = {
      doc_no: safeExcelCell(r.doc_no),
      doc_date: safeExcelCell(r.doc_date),
      status: safeExcelCell(r.status),
      remarks: safeExcelCell(r.remarks),
      updated_at: r.updated_at ? String(r.updated_at).slice(0, 19).replace("T", " ") : ""
    };
    for (const f of fields) {
      rowObj[`f_${f.key}`] = safeExcelCell(r.data ? r.data[f.key] : "");
    }
    ws.addRow(rowObj);
  }

  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const buf = await wb.xlsx.writeBuffer();
  const fileName = `${schema.code}_register_${new Date().toISOString().slice(0, 10)}.xlsx`.replace(/[^A-Za-z0-9._-]/g, "_");
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function fetchModuleLookups(pool, cid, rawType, q) {
  const type = clean(rawType, 40).toLowerCase();
  const search = clean(q, 100);
  const like = `%${search}%`;
  const limit = 150;

  const mapRows = (rows) => (rows || []).map((r) => {
    const id = String(r.id ?? "");
    const code = clean(r.code, 80);
    const name = clean(r.name, 200);
    return {
      id,
      code,
      name,
      label: code && name && code !== name ? `${code} — ${name}` : (name || code)
    };
  });

  // Reuse std-masters-deps where it has a registered target
  const stdTargetMap = {
    branch: "branch",
    department: "department",
    employee: "employee",
    driver: "driver",
    vehicle: "vehicle",
    lead_source: "lead_source",
    route: "route-master",
    location: "location-master",
    city: "city-master"
  };

  try {
    if (stdTargetMap[type] && typeof stdDeps?.fetchLookupResult === "function") {
      const lr = await stdDeps.fetchLookupResult(pool, cid, stdTargetMap[type], {
        q: search,
        activeOnly: true,
        limit
      });
      if (!lr?.error && Array.isArray(lr?.records) && lr.records.length) {
        return mapRows(lr.records);
      }
    }
  } catch {
    // fall through to direct parameterized SQL fallbacks
  }

  const runSafe = async (sql, params) => {
    try {
      const r = await pool.query(sql, params);
      return mapRows(r.rows);
    } catch {
      return [];
    }
  };

  if (type === "party") {
    return runSafe(
      `SELECT party_id AS id, COALESCE(NULLIF(party_code,''), 'PTY-' || party_id::text) AS code,
              party_name AS name
       FROM public.party_master
       WHERE company_id = $1 AND ($2 = '' OR party_name ILIKE $3 OR COALESCE(party_code,'') ILIKE $3)
       ORDER BY party_name LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "gl") {
    return runSafe(
      `SELECT id, gl_code AS code, account_name AS name
       FROM public.gl_accounts
       WHERE company_id = $1 AND is_group = FALSE AND ($2 = '' OR account_name ILIKE $3 OR gl_code ILIKE $3)
       ORDER BY gl_code LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "vehicle") {
    return runSafe(
      `SELECT vehicle_id AS id, vehicle_no AS code, COALESCE(NULLIF(vehicle_type,''), vehicle_no) AS name
       FROM public.erp_vehicles
       WHERE company_id = $1 AND ($2 = '' OR vehicle_no ILIKE $3)
       ORDER BY vehicle_no LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "employee") {
    return runSafe(
      `SELECT employee_id AS id, COALESCE(employee_code,'EMP-' || employee_id::text) AS code, employee_name AS name
       FROM public.employees
       WHERE company_id = $1 AND ($2 = '' OR employee_name ILIKE $3 OR COALESCE(employee_code,'') ILIKE $3)
       ORDER BY employee_name LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "department") {
    return runSafe(
      `SELECT department_id AS id, department_code AS code, department_name AS name
       FROM public.erp_department_master
       WHERE company_id = $1 AND ($2 = '' OR department_name ILIKE $3 OR department_code ILIKE $3)
       ORDER BY department_name LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "branch") {
    return runSafe(
      `SELECT branch_id AS id, COALESCE(branch_code,'BRN-' || branch_id::text) AS code, branch_name AS name
       FROM public.branch_master
       WHERE company_id = $1 AND ($2 = '' OR branch_name ILIKE $3 OR COALESCE(branch_code,'') ILIKE $3)
       ORDER BY branch_name LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "lead_source") {
    return runSafe(
      `SELECT source_id AS id, COALESCE(source_code,'SRC-' || source_id::text) AS code, source_name AS name
       FROM public.lead_sources
       WHERE company_id = $1 AND ($2 = '' OR source_name ILIKE $3)
       ORDER BY source_name LIMIT $4`,
      [cid, search, like, limit]
    );
  }
  if (type === "driver" || type === "route" || type === "location" || type === "city") {
    const slugMap = {
      driver: "driver-master",
      route: "route-master",
      location: "location-master",
      city: "city-master"
    };
    return runSafe(
      `SELECT record_id AS id, record_code AS code, record_name AS name
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = $2
         AND ($3 = '' OR record_code ILIKE $4 OR record_name ILIKE $4)
       ORDER BY record_name LIMIT $5`,
      [cid, slugMap[type], search, like, limit]
    );
  }

  return runSafe(
    `SELECT record_id AS id, record_code AS code, record_name AS name
     FROM public.erp_std_master_records
     WHERE company_id = $1 AND ($2 = '' OR record_code ILIKE $3 OR record_name ILIKE $3)
     ORDER BY record_name LIMIT $4`,
    [cid, search, like, 100]
  );
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  const actorId = Number(user?.user_id || user?.id || 0) || null;
  const sp = new URL(req.url, "http://localhost").searchParams;
  const parts = urlPath.replace(/^\/api\/erp-modules\/?/, "").split("/").filter(Boolean);
  const seg0 = parts[0] || "";
  const seg1 = parts[1] || "";
  const seg2 = parts[2] || "";

  try {
    await ensureSchema(pool);

    // 1. Summary counts for a module hub
    if (req.method === "GET" && seg0 === "summary") {
      const mod = clean(sp.get("module"), 12).toUpperCase();
      if (mod && !MODULES_BY_CODE[mod]) return deny(res, 400, "INVALID MODULE CODE");
      const r = await pool.query(
        `SELECT form_code, COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric AS total_amount
         FROM public.erp_module_records
         WHERE company_id = $1 AND ($2 = '' OR module_code = $2)
         GROUP BY form_code`,
        [cid, mod]
      );
      const counts = {};
      const amounts = {};
      let total = 0;
      for (const row of r.rows || []) {
        counts[row.form_code] = Number(row.cnt || 0);
        amounts[row.form_code] = Number(row.total_amount || 0);
        total += counts[row.form_code];
      }
      return sendJson(res, 200, { success: true, module: mod || "ALL", counts, amounts, total });
    }

    // 2. Master Lookups
    if (req.method === "GET" && seg0 === "lookups") {
      const type = clean(sp.get("type"), 40);
      const q = clean(sp.get("q"), 100);
      const records = await fetchModuleLookups(pool, cid, type, q);
      return sendJson(res, 200, { success: true, type, records });
    }

    // 3. Live Reports (RPT-01 .. RPT-22)
    if (req.method === "GET" && seg0 === "reports" && seg1) {
      const schema = resolveSchema(seg1);
      if (!schema || schema.kind !== "report") return deny(res, 404, "REPORT NOT FOUND");
      const sourceForms = Array.isArray(schema.sourceForms) && schema.sourceForms.length
        ? schema.sourceForms
        : [];
      const from = normalizeDate(sp.get("from"));
      const to = normalizeDate(sp.get("to"));
      const status = clean(sp.get("status"), 40).toUpperCase();
      const q = clean(sp.get("q"), 120);
      const like = `%${q}%`;

      if (!sourceForms.length) {
        return sendJson(res, 200, {
          success: true,
          report: { code: schema.code, title: schema.title, sourceForms: [] },
          kpis: { total_records: 0, total_value: 0, open_count: 0, closed_count: 0 },
          byStatus: [],
          byForm: [],
          rows: []
        });
      }

      const r = await pool.query(
        `SELECT record_id, module_code, form_code, doc_no, doc_date, title, party_name, amount, status, remarks, updated_at
         FROM public.erp_module_records
         WHERE company_id = $1
           AND form_code = ANY($2::text[])
           AND ($3 = '' OR doc_date >= $3::date)
           AND ($4 = '' OR doc_date <= $4::date)
           AND ($5 = '' OR status = $5)
           AND ($6 = '' OR doc_no ILIKE $7 OR title ILIKE $7 OR party_name ILIKE $7 OR remarks ILIKE $7)
         ORDER BY doc_date DESC, record_id DESC
         LIMIT 500`,
        [cid, sourceForms, from, to, status, q, like]
      );

      const rows = (r.rows || []).map((row) => ({
        record_id: Number(row.record_id),
        module_code: row.module_code,
        form_code: row.form_code,
        form_title: BY_CODE[row.form_code]?.title || row.form_code,
        doc_no: row.doc_no,
        doc_date: row.doc_date ? String(row.doc_date).slice(0, 10) : "",
        title: row.title || "",
        party_name: row.party_name || "",
        amount: Number(row.amount || 0),
        status: row.status || "",
        remarks: row.remarks || "",
        updated_at: row.updated_at
      }));

      const closedSet = new Set(["CLOSED", "COMPLETED", "PAID", "FILED", "WON", "DELIVERED", "APPROVED", "LOCKED"]);
      const statusMap = new Map();
      const formMap = new Map();
      let totalValue = 0;
      let closedCount = 0;
      let openCount = 0;

      for (const row of rows) {
        totalValue += row.amount;
        if (closedSet.has(row.status)) closedCount++;
        else if (row.status !== "CANCELLED" && row.status !== "LOST" && row.status !== "REJECTED") openCount++;

        const st = statusMap.get(row.status) || { status: row.status, count: 0, amount: 0 };
        st.count++;
        st.amount += row.amount;
        statusMap.set(row.status, st);

        const fm = formMap.get(row.form_code) || { form_code: row.form_code, form_title: row.form_title, count: 0, amount: 0 };
        fm.count++;
        fm.amount += row.amount;
        formMap.set(row.form_code, fm);
      }

      return sendJson(res, 200, {
        success: true,
        report: {
          code: schema.code,
          title: schema.title,
          group: schema.group,
          sourceForms: sourceForms.map((c) => ({ code: c, title: BY_CODE[c]?.title || c }))
        },
        kpis: {
          total_records: rows.length,
          total_value: Math.round(totalValue * 100) / 100,
          open_count: openCount,
          closed_count: closedCount
        },
        byStatus: Array.from(statusMap.values()).sort((a, b) => b.count - a.count),
        byForm: Array.from(formMap.values()).sort((a, b) => b.amount - a.amount),
        rows
      });
    }

    // 4. Form Records CRUD (/api/erp-modules/records/:formCode...)
    if (seg0 === "records" && seg1) {
      const schema = resolveSchema(seg1);
      if (!schema || schema.kind === "report") return deny(res, 404, "MODULE FORM NOT FOUND");

      // GET /records/:formCode/export.xlsx
      if (req.method === "GET" && seg2 === "export.xlsx") {
        const q = clean(sp.get("q"), 120);
        const like = `%${q}%`;
        const status = clean(sp.get("status"), 40).toUpperCase();
        const from = normalizeDate(sp.get("from"));
        const to = normalizeDate(sp.get("to"));
        const r = await pool.query(
          `SELECT * FROM public.erp_module_records
           WHERE company_id = $1 AND form_code = $2
             AND ($3 = '' OR status = $3)
             AND ($4 = '' OR doc_date >= $4::date)
             AND ($5 = '' OR doc_date <= $5::date)
             AND ($6 = '' OR doc_no ILIKE $7 OR title ILIKE $7 OR party_name ILIKE $7 OR data::text ILIKE $7)
           ORDER BY doc_date DESC, record_id DESC
           LIMIT 5000`,
          [cid, schema.code, status, from, to, q, like]
        );
        return await sendExportWorkbook(res, schema, (r.rows || []).map(serializeRecord));
      }

      // GET /records/:formCode/:id
      if (req.method === "GET" && seg2 && /^\d+$/.test(seg2)) {
        const id = Number(seg2);
        const r = await pool.query(
          `SELECT * FROM public.erp_module_records WHERE company_id = $1 AND form_code = $2 AND record_id = $3`,
          [cid, schema.code, id]
        );
        if (!r.rows?.length) return deny(res, 404, "RECORD NOT FOUND");
        return sendJson(res, 200, { success: true, record: serializeRecord(r.rows[0]) });
      }

      // GET /records/:formCode (list)
      if (req.method === "GET" && !seg2) {
        const q = clean(sp.get("q"), 120);
        const like = `%${q}%`;
        const status = clean(sp.get("status"), 40).toUpperCase();
        const from = normalizeDate(sp.get("from"));
        const to = normalizeDate(sp.get("to"));
        const r = await pool.query(
          `SELECT * FROM public.erp_module_records
           WHERE company_id = $1 AND form_code = $2
             AND ($3 = '' OR status = $3)
             AND ($4 = '' OR doc_date >= $4::date)
             AND ($5 = '' OR doc_date <= $5::date)
             AND ($6 = '' OR doc_no ILIKE $7 OR title ILIKE $7 OR party_name ILIKE $7 OR data::text ILIKE $7)
           ORDER BY doc_date DESC, record_id DESC
           LIMIT 500`,
          [cid, schema.code, status, from, to, q, like]
        );
        return sendJson(res, 200, {
          success: true,
          form_code: schema.code,
          rows: (r.rows || []).map(serializeRecord)
        });
      }

      // POST /records/:formCode/bulk-delete
      if (req.method === "POST" && seg2 === "bulk-delete") {
        const body = await readBody(req, 512 * 1024);
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one record to delete");
        if (ids.length > 500) return deny(res, 400, "Maximum 500 records per bulk delete");
        const r = await pool.query(
          `DELETE FROM public.erp_module_records
           WHERE company_id = $1 AND form_code = $2 AND record_id = ANY($3::bigint[])
           RETURNING record_id`,
          [cid, schema.code, ids]
        );
        return sendJson(res, 200, { success: true, deleted: r.rowCount || 0 });
      }

      // POST /records/:formCode/bulk-status
      if (req.method === "POST" && seg2 === "bulk-status") {
        const body = await readBody(req, 512 * 1024);
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one record to update");
        const allowed = (schema.statuses || ["DRAFT", "OPEN", "APPROVED", "COMPLETED", "CANCELLED"]).map((x) => x.toUpperCase());
        const nextStatus = clean(body.status, 40).toUpperCase();
        if (!allowed.includes(nextStatus)) return deny(res, 400, `Invalid status. Allowed: ${allowed.join(", ")}`);
        const r = await pool.query(
          `UPDATE public.erp_module_records
           SET status = $4, updated_by = $5, updated_at = NOW()
           WHERE company_id = $1 AND form_code = $2 AND record_id = ANY($3::bigint[])
           RETURNING record_id`,
          [cid, schema.code, ids, nextStatus, actorId]
        );
        return sendJson(res, 200, { success: true, updated: r.rowCount || 0, status: nextStatus });
      }

      // POST /records/:formCode (create)
      if (req.method === "POST" && !seg2) {
        const body = await readBody(req, 1024 * 1024);
        const parsed = validateAndExtract(schema, body);
        if (parsed.errors.length) {
          return sendJson(res, 400, { success: false, error: parsed.errors[0], errors: parsed.errors });
        }
        const docNo = parsed.doc_no || await nextDocNo(pool, cid, schema, parsed.financial_year);
        const r = await pool.query(
          `INSERT INTO public.erp_module_records
            (company_id, branch_id, financial_year, module_code, form_code, form_slug, doc_no, doc_date,
             title, party_name, amount, status, data, remarks, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$15)
           RETURNING *`,
          [
            cid, parsed.branch_id, parsed.financial_year, schema.module, schema.code, schema.slug,
            docNo, parsed.doc_date, parsed.title, parsed.party_name, parsed.amount,
            parsed.status, JSON.stringify(parsed.data), parsed.remarks, actorId
          ]
        );
        return sendJson(res, 201, {
          success: true,
          record: r.rows?.[0] ? serializeRecord(r.rows[0]) : { doc_no: docNo, form_code: schema.code, status: parsed.status }
        });
      }

      // PUT /records/:formCode/:id (update)
      if (req.method === "PUT" && seg2 && /^\d+$/.test(seg2)) {
        const id = Number(seg2);
        const body = await readBody(req, 1024 * 1024);
        const parsed = validateAndExtract(schema, body);
        if (parsed.errors.length) {
          return sendJson(res, 400, { success: false, error: parsed.errors[0], errors: parsed.errors });
        }
        const r = await pool.query(
          `UPDATE public.erp_module_records
           SET branch_id = $4, financial_year = $5, doc_date = $6,
               title = $7, party_name = $8, amount = $9, status = $10,
               data = $11::jsonb, remarks = $12, updated_by = $13, updated_at = NOW()
           WHERE company_id = $1 AND form_code = $2 AND record_id = $3
           RETURNING *`,
          [
            cid, schema.code, id,
            parsed.branch_id, parsed.financial_year, parsed.doc_date,
            parsed.title, parsed.party_name, parsed.amount, parsed.status,
            JSON.stringify(parsed.data), parsed.remarks, actorId
          ]
        );
        if (!r.rows?.length) return deny(res, 404, "RECORD NOT FOUND");
        return sendJson(res, 200, { success: true, record: serializeRecord(r.rows[0]) });
      }

      // DELETE /records/:formCode/:id
      if (req.method === "DELETE" && seg2 && /^\d+$/.test(seg2)) {
        const id = Number(seg2);
        const r = await pool.query(
          `DELETE FROM public.erp_module_records WHERE company_id = $1 AND form_code = $2 AND record_id = $3 RETURNING record_id`,
          [cid, schema.code, id]
        );
        if (!r.rowCount) return deny(res, 404, "RECORD NOT FOUND");
        return sendJson(res, 200, { success: true, deleted: 1 });
      }
    }

    return deny(res, 404, "ERP MODULE ENDPOINT NOT FOUND");
  } catch (err) {
    if (err && err.code === "23505") {
      return deny(res, 409, "DOCUMENT NUMBER ALREADY EXISTS FOR THIS FORM");
    }
    console.error("ERP MODULES API ERROR:", err?.message || err);
    return deny(res, err?.statusCode || 500, err?.statusCode ? err.message : "ERP MODULE REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, listFormsByModule: (m) => BY_MODULE[m] || [] };
