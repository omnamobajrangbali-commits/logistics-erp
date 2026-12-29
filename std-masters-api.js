"use strict";
const ExcelJS = require("exceljs");
const { BY_SLUG, STATUS_OPTS } = require("./std-masters-schema");
const deps = require("./std-masters-deps");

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
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_master_relations (
          relation_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          source_slug VARCHAR(64) NOT NULL,
          source_record_id BIGINT NOT NULL,
          field_key VARCHAR(80) NOT NULL,
          target_master VARCHAR(80) NOT NULL,
          target_id VARCHAR(64) NOT NULL DEFAULT '',
          target_code VARCHAR(80) NOT NULL DEFAULT '',
          target_name VARCHAR(240) NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_master_rel_src
        ON public.erp_master_relations (company_id, source_slug, source_record_id)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_master_rel_tgt
        ON public.erp_master_relations (company_id, target_master, target_id)
      `);
      await pool.query(`
        DO $$
        BEGIN
          DELETE FROM public.erp_master_relations a
          USING public.erp_master_relations b
          WHERE a.relation_id > b.relation_id
            AND a.company_id = b.company_id
            AND a.source_slug = b.source_slug
            AND a.source_record_id = b.source_record_id
            AND a.field_key = b.field_key
            AND a.target_master = b.target_master
            AND a.target_id = b.target_id;
          CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_master_rel_edge
          ON public.erp_master_relations (company_id, source_slug, source_record_id, field_key, target_master, target_id);
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'fk_erp_master_rel_source'
          ) THEN
            ALTER TABLE public.erp_master_relations
              ADD CONSTRAINT fk_erp_master_rel_source
              FOREIGN KEY (source_record_id) REFERENCES public.erp_std_master_records(record_id)
              ON DELETE CASCADE NOT VALID;
          END IF;
        END $$;
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_std_master_import_batches (
          batch_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          master_slug VARCHAR(64) NOT NULL,
          file_name VARCHAR(200) NOT NULL DEFAULT 'upload.xlsx',
          import_mode VARCHAR(24) NOT NULL DEFAULT 'skip',
          import_status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
          total_rows INTEGER NOT NULL DEFAULT 0,
          inserted_count INTEGER NOT NULL DEFAULT 0,
          updated_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          batch_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
          error_details JSONB NOT NULL DEFAULT '[]'::jsonb,
          imported_by VARCHAR(120) NOT NULL DEFAULT 'system',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_std_imp_batches_co
        ON public.erp_std_master_import_batches (company_id, master_slug, created_at DESC)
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
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const fieldErrs = [];
  const pushErr = (field, enteredValue, description, suggestion) => {
    errs.push(description);
    fieldErrs.push({ field, enteredValue: clean(enteredValue, 160), description, suggestion });
  };

  for (const field of schema.fields) {
    let v = rawData ? rawData[field.key] : "";
    if (field.type === "multicombo") {
      if (Array.isArray(v)) v = v.map((x) => clean(x, 120)).filter(Boolean);
      else v = String(v ?? "").split(",").map((x) => clean(x, 120)).filter(Boolean);
      v = [...new Set(v)];
      if (field.req && !v.length) pushErr(field.label, "", `${field.label} is required`, "Select at least one valid value.");
      data[field.key] = v;
      continue;
    }
    const s = clean(v, field.type === "textarea" ? 1500 : 300);
    // Preserve linked FK metadata keys (_id, _code) before required check so ID/Code-only references resolve properly
    const fkId = field.lookup && rawData ? clean(rawData[`${field.key}_id`], 64) : "";
    const fkCode = field.lookup && rawData ? clean(rawData[`${field.key}_code`], 80) : "";
    if (fkId) data[`${field.key}_id`] = fkId;
    if (fkCode) data[`${field.key}_code`] = fkCode;

    if (field.req && !s && !fkId && !fkCode) {
      pushErr(field.label, s, `${field.label} is required`, `Enter a valid ${field.label}.`);
      data[field.key] = "";
      continue;
    }
    if (field.type === "number" && s !== "") {
      const n = Number(String(s).replace(/,/g, ""));
      if (!Number.isFinite(n)) {
        pushErr(field.label, s, `${field.label} must be a valid number`, "Remove letters or symbols and enter a number.");
      } else if (field.min !== undefined && n < field.min) {
        pushErr(field.label, s, `${field.label} must be at least ${field.min}`, `Enter ${field.min} or higher.`);
      } else if (field.max !== undefined && n > field.max) {
        pushErr(field.label, s, `${field.label} must be at most ${field.max}`, `Enter ${field.max} or lower.`);
      }
      data[field.key] = Number.isFinite(n) ? n : s;
      continue;
    }
    if (field.type === "date" && s !== "") {
      const nd = normalizeDate(s);
      if (!isoDateRe.test(nd)) {
        pushErr(field.label, s, `${field.label} must be a valid date (YYYY-MM-DD)`, "Use format YYYY-MM-DD (e.g. 2026-04-01).");
      }
      data[field.key] = nd;
      continue;
    }
    if (/email/i.test(field.key) && s !== "" && !emailRe.test(s)) {
      pushErr(field.label, s, `${field.label} is not a valid email address`, "Use format name@domain.com.");
    }
    if (/(mobile|phone|contact_number)/i.test(field.key) && s !== "") {
      const digits = s.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) {
        pushErr(field.label, s, `${field.label} must have 10–15 digits`, "Enter a valid mobile number (e.g. 9876543210).");
      }
    }
    data[field.key] = field.key === schema.codeField ? s.toUpperCase() : s;
  }

  const recordCode = clean(data[schema.codeField], 80).toUpperCase();
  const recordName = clean(data[schema.nameField], 240) || recordCode;
  if (!recordCode) {
    if (!errs.some((m) => m.includes("required"))) {
      pushErr(schema.codeField, "", "Code is required", "Provide a unique Master Code.");
    }
  } else if (!/^[A-Z0-9][A-Z0-9._\/\- ]{1,79}$/.test(recordCode)) {
    pushErr(schema.codeField, recordCode, "Code: use 2–80 letters, numbers, dot, slash, hyphen or underscore", "Remove special characters.");
  }

  const stRaw = clean(statusVal || opts.defaultStatus || "ACTIVE", 16).toUpperCase();
  const status = STATUS_OPTS.includes(stRaw) ? stRaw : "ACTIVE";
  const effNorm = normalizeDate(effDateVal);
  if (effNorm && !isoDateRe.test(effNorm)) {
    pushErr("Effective Date", effDateVal, "Effective Date must be YYYY-MM-DD", "Use format YYYY-MM-DD.");
  }

  return {
    record_code: recordCode,
    record_name: recordName,
    data,
    status,
    effective_date: effNorm || null,
    errors: errs,
    fieldErrors: fieldErrs
  };
}

/**
 * Resolves supplied supporting master references against actual DB lookup records.
 * Verifies ID-Code consistency when BOTH are supplied, and blocks Inactive records.
 */
async function resolveAndValidateLookups(pool, cid, schema, dataObj, lookupCache, mode = "strict") {
  const fieldErrs = [];
  const lookupFields = (schema.fields || []).filter((f) => f.lookup && (f.type === "combo" || f.type === "multicombo"));
  if (!lookupFields.length) return { fieldErrs, relations: [] };

  const relations = [];
  for (const field of lookupFields) {
    if (!lookupCache.has(field.lookup)) {
      const result = await deps.fetchLookupResult(pool, cid, field.lookup, { activeOnly: false, limit: 1000 });
      lookupCache.set(field.lookup, result);
    }
    const cached = lookupCache.get(field.lookup);
    const recs = Array.isArray(cached) ? cached : (cached?.records || []);
    const lookupError = Array.isArray(cached) ? null : (cached?.error || null);
    const byId = new Map(recs.map((r) => [String(r.id), r]));
    const byCode = new Map(recs.map((r) => [String(r.code || "").toLowerCase(), r]));
    const byName = new Map(recs.map((r) => [String(r.name || "").toLowerCase(), r]));
    const meta = deps.describeLookupTarget(field.lookup);

    if (field.type === "multicombo") {
      const vals = Array.isArray(dataObj[field.key]) ? dataObj[field.key] : [];
      if (!vals.length) continue;
      if (lookupError) {
        fieldErrs.push({
          field: field.label,
          enteredValue: vals.join(", "),
          description: `Unable to validate ${meta.title}: ${lookupError.message}`,
          suggestion: `Check database connectivity for ${meta.title} and retry.`
        });
        continue;
      }
      if (recs.length === 0) {
        if (mode === "excel" || field.req) {
          fieldErrs.push({
            field: field.label,
            enteredValue: vals.join(", "),
            description: `No records exist in ${meta.title}`,
            suggestion: `Create records in ${meta.title} (${meta.code || field.lookup}) first.`
          });
        }
        continue;
      }
      const normalizedVals = [];
      const seenRel = new Set();
      for (const v of vals) {
        const s = clean(v, 240);
        if (!s) continue;
        const hit = byId.get(s) || byCode.get(s.toLowerCase()) || byName.get(s.toLowerCase());
        if (!hit) {
          fieldErrs.push({
            field: field.label,
            enteredValue: s,
            description: `"${s}" not found in ${meta.title}`,
            suggestion: `Select valid ID, Code, or Name values from ${meta.sheetName}.`
          });
          continue;
        }
        if (hit.status === "INACTIVE") {
          fieldErrs.push({
            field: field.label,
            enteredValue: hit.display,
            description: `${meta.title} record "${hit.display}" is INACTIVE`,
            suggestion: `Select only ACTIVE records from ${meta.title}.`
          });
          continue;
        }
        normalizedVals.push(hit.name);
        if (!seenRel.has(String(hit.id))) {
          seenRel.add(String(hit.id));
          relations.push({
            field_key: field.key,
            target_master: field.lookup,
            target_id: String(hit.id),
            target_code: hit.code,
            target_name: hit.name
          });
        }
      }
      dataObj[field.key] = [...new Set(normalizedVals)];
      continue;
    }

    const rawId = clean(dataObj[`${field.key}_id`], 64);
    const rawCode = clean(dataObj[`${field.key}_code`], 80);
    const rawName = clean(dataObj[field.key], 240);

    if (!rawId && !rawCode && !rawName) continue;

    if (lookupError) {
      fieldErrs.push({
        field: field.label,
        enteredValue: rawId || rawCode || rawName,
        description: `Unable to validate ${meta.title}: ${lookupError.message}`,
        suggestion: `Check database availability for ${meta.title} and retry.`
      });
      continue;
    }

    if (recs.length === 0) {
      if (mode === "excel" || rawId || rawCode || field.req) {
        fieldErrs.push({
          field: field.label,
          enteredValue: rawId || rawCode || rawName,
          description: `No records exist in ${meta.title}`,
          suggestion: `Create records in ${meta.title} (${meta.code || field.lookup}) first.`
        });
      }
      continue;
    }

    const hitById = rawId ? byId.get(rawId) : null;
    const hitByCode = rawCode ? byCode.get(rawCode.toLowerCase()) : null;
    const hitByName = rawName ? (byName.get(rawName.toLowerCase()) || byCode.get(rawName.toLowerCase()) || byId.get(rawName)) : null;

    if (rawId && !hitById) {
      fieldErrs.push({
        field: `${field.label} ID`,
        enteredValue: rawId,
        description: `Invalid ${meta.title} ID "${rawId}"`,
        suggestion: `Select a valid ID from the ${meta.sheetName} sheet.`
      });
      continue;
    }
    if (rawCode && !hitByCode) {
      fieldErrs.push({
        field: `${field.label} Code`,
        enteredValue: rawCode,
        description: `Invalid ${meta.title} Code "${rawCode}"`,
        suggestion: `Select a valid Code from the ${meta.sheetName} sheet.`
      });
      continue;
    }
    if (hitById && hitByCode && String(hitById.id) !== String(hitByCode.id)) {
      fieldErrs.push({
        field: field.label,
        enteredValue: `ID=${rawId}, Code=${rawCode}`,
        description: `ID "${rawId}" (${hitById.code}) does not match Code "${rawCode}" (ID=${hitByCode.id})`,
        suggestion: `Use matching ID & Code from ${meta.sheetName} (e.g. ID=${hitById.id}, Code=${hitById.code}).`
      });
      continue;
    }

    const matched = hitById || hitByCode || hitByName;
    if (matched) {
      if (matched.status === "INACTIVE") {
        fieldErrs.push({
          field: field.label,
          enteredValue: matched.display,
          description: `${meta.title} record "${matched.display}" is INACTIVE`,
          suggestion: `Select an ACTIVE record from ${meta.title}, or activate this record first.`
        });
        continue;
      }
      dataObj[`${field.key}_id`] = String(matched.id);
      dataObj[`${field.key}_code`] = matched.code;
      dataObj[field.key] = matched.name;
      relations.push({
        field_key: field.key,
        target_master: field.lookup,
        target_id: String(matched.id),
        target_code: matched.code,
        target_name: matched.name
      });
    } else if (rawName && !(Array.isArray(field.options) && field.options.some((o) => o.toLowerCase() === rawName.toLowerCase()))) {
      fieldErrs.push({
        field: field.label,
        enteredValue: rawName,
        description: `"${rawName}" not found in ${meta.title}`,
        suggestion: `Select a valid ID, Code, or Name from ${meta.sheetName}.`
      });
    }
  }
  return { fieldErrs, relations };
}

async function syncRelations(pool, cid, slug, recordId, relations) {
  try {
    await pool.query(
      "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id=$3",
      [cid, slug, recordId]
    );
    for (const rel of relations || []) {
      await pool.query(
        `INSERT INTO public.erp_master_relations
         (company_id, source_slug, source_record_id, field_key, target_master, target_id, target_code, target_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [cid, slug, recordId, rel.field_key, rel.target_master, rel.target_id, rel.target_code, rel.target_name]
      );
    }
  } catch (e) {
    console.warn("RELATIONS SYNC WARNING:", e.message);
  }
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
    "SELECT data FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 ORDER BY updated_at DESC LIMIT 200",
    [cid, schema.slug]
  );

  for (const field of schema.fields) {
    if (field.type !== "combo" && field.type !== "multicombo") continue;
    const set = new Set();
    if (Array.isArray(field.options)) field.options.forEach((o) => set.add(String(o)));
    if (field.lookup) {
      const recs = await deps.fetchLookupRecords(pool, cid, field.lookup, { activeOnly: true, limit: 500 });
      recs.forEach((r) => set.add(r.name));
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

/**
 * Generates dynamic Excel Template with:
 * - Instructions sheet
 * - Sheet 1 (DATA) with <Field> ID / <Field> Code / <Field> Name for every supporting master lookup field
 * - Dedicated <LOOKUP> sheets with ID | Code | Name | Status
 * - Real Excel Data Validation dropdowns pointing to Lookup Sheet ranges!
 */
async function sendTemplateWorkbook(res, pool, cid, schema, mode = "sample") {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const usedSheets = new Set(["INSTRUCTIONS"]);
  const dataSheetName = deps.safeSheetName(`${schema.code}_DATA`, usedSheets);

  // Build lookup sheets map
  const lookupFields = (schema.fields || []).filter((f) => f.lookup && (f.type === "combo" || f.type === "multicombo"));
  const uniqueTargets = [...new Set(lookupFields.map((f) => f.lookup))].slice(0, 20);
  const lookupData = new Map();
  const lookupSheetMap = new Map();

  for (const t of uniqueTargets) {
    const meta = deps.describeLookupTarget(t);
    const recs = await deps.fetchLookupRecords(pool, cid, t, { activeOnly: false, limit: 500 });
    lookupData.set(t, recs);
    const sName = deps.safeSheetName(meta.sheetName, usedSheets);
    lookupSheetMap.set(t, { sheetName: sName, meta, recs });
  }

  // Instructions sheet
  const ins = wb.addWorksheet("Instructions");
  ins.columns = [{ header: "Item", key: "k", width: 30 }, { header: "Details", key: "v", width: 82 }];
  ins.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ins.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ins.addRow({ k: "Master Name", v: `${schema.title} (${schema.code})` });
  ins.addRow({ k: "Data Entry Sheet", v: `Fill records in '${dataSheetName}' starting from Row 2. Do not rename headers.` });
  ins.addRow({ k: "Template Mode", v: mode === "blank" ? "Blank Template (ready for clean entry)" : "Sample Template (includes 1 sample row — replace before upload)" });
  ins.addRow({ k: "Mandatory Fields (*)", v: schema.fields.filter((x) => x.req).map((x) => x.label).join(", ") || "None" });
  ins.addRow({ k: "Supporting Master Lookups", v: uniqueTargets.length ? uniqueTargets.map((t) => `${lookupSheetMap.get(t).meta.title} (${lookupSheetMap.get(t).sheetName})`).join(", ") : "None (Independent Master)" });
  ins.addRow({ k: "ID & Code Rule", v: "Select valid ID or Code from the dropdown list linked to the lookup sheet. If BOTH ID and Code are entered, both must belong to the same record." });
  ins.addRow({ k: "Dates Format", v: "YYYY-MM-DD (e.g. 2026-04-01)." });
  ins.addRow({ k: "Status Values", v: "ACTIVE, DRAFT, INACTIVE." });
  ins.views = [{ state: "frozen", ySplit: 1 }];

  // Primary Data Entry Sheet
  const ws = wb.addWorksheet(dataSheetName);
  const cols = [];
  for (const f of schema.fields) {
    if (f.lookup && f.type === "combo") {
      cols.push({ key: `${f.key}_id`, header: `${f.label} ID`, width: 14, field: f, role: "fk_id" });
      cols.push({ key: `${f.key}_code`, header: `${f.label} Code`, width: 18, field: f, role: "fk_code" });
      cols.push({ key: f.key, header: `${f.label}${f.req ? " *" : ""}`, width: Math.max(20, f.label.length + 8), field: f, role: "fk_name" });
    } else {
      cols.push({ key: f.key, header: `${f.label}${f.req ? " *" : ""}`, width: Math.max(18, Math.min(38, f.label.length + 8)), field: f, role: "normal" });
    }
  }
  cols.push({ key: "status", header: "Status", width: 13, role: "status" });
  cols.push({ key: "effective_date", header: "Effective Date", width: 15, role: "meta" });
  cols.push({ key: "evidence_ref", header: "Evidence Ref", width: 18, role: "meta" });
  cols.push({ key: "remarks", header: "Remarks", width: 26, role: "meta" });

  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const hdr = ws.getRow(1);
  hdr.height = 25;
  hdr.eachCell((cell, idx) => {
    const col = cols[idx - 1];
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    const color = col?.role === "fk_id" || col?.role === "fk_code" ? "FF0369A1" : (col?.field?.req ? "FF193247" : "FF334155");
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  if (mode !== "blank") {
    const sampleRow = {};
    for (const f of schema.fields) {
      if (f.lookup && f.type === "combo") {
        const recs = (lookupData.get(f.lookup) || []).filter((r) => r.status === "ACTIVE");
        if (recs.length) {
          sampleRow[`${f.key}_id`] = recs[0].id;
          sampleRow[`${f.key}_code`] = recs[0].code;
          sampleRow[f.key] = recs[0].name;
        } else {
          sampleRow[f.key] = f.sample ?? "";
        }
      } else {
        sampleRow[f.key] = f.sample ?? f.def ?? "";
      }
    }
    sampleRow.status = "DRAFT";
    sampleRow.effective_date = "2026-04-01";
    sampleRow.evidence_ref = "";
    sampleRow.remarks = "Sample row (replace before importing)";
    ws.addRow(sampleRow);
  }

  // Add Supporting Master Lookup Sheets
  for (const [, info] of lookupSheetMap) {
    const ls = wb.addWorksheet(info.sheetName);
    ls.columns = [
      { header: "ID", key: "id", width: 12 },
      { header: "Code", key: "code", width: 20 },
      { header: "Name", key: "name", width: 32 },
      { header: "Status", key: "status", width: 13 }
    ];
    ls.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ls.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    ls.views = [{ state: "frozen", ySplit: 1 }];
    ls.autoFilter = { from: "A1", to: "D1" };
    if (info.recs.length) {
      info.recs.forEach((r) => ls.addRow({ id: r.id, code: r.code, name: r.name, status: r.status }));
    } else {
      ls.addRow({ id: "", code: "", name: `No records in ${info.meta.title} yet`, status: "EMPTY" });
    }
  }

  // Add Excel Data Validations referencing Lookup Sheets (rows 2..300)
  cols.forEach((c, idx) => {
    const letter = colLetter(idx + 1);
    let formula = null;
    let stopOnInvalid = true;
    if (c.role === "fk_id" && lookupSheetMap.has(c.field.lookup)) {
      const info = lookupSheetMap.get(c.field.lookup);
      const last = Math.max(2, info.recs.length + 1);
      formula = `'${info.sheetName}'!$A$2:$A$${last}`;
    } else if (c.role === "fk_code" && lookupSheetMap.has(c.field.lookup)) {
      const info = lookupSheetMap.get(c.field.lookup);
      const last = Math.max(2, info.recs.length + 1);
      formula = `'${info.sheetName}'!$B$2:$B$${last}`;
    } else if (c.role === "fk_name" && lookupSheetMap.has(c.field.lookup)) {
      const info = lookupSheetMap.get(c.field.lookup);
      if (info.recs.length) {
        const last = Math.max(2, info.recs.length + 1);
        formula = `'${info.sheetName}'!$C$2:$C$${last}`;
        stopOnInvalid = false;
      }
    } else if (c.role === "status") {
      formula = `"${STATUS_OPTS.join(",")}"`;
    } else if (c.field?.type === "select" && Array.isArray(c.field.options) && c.field.options.length) {
      formula = `"${c.field.options.join(",").slice(0, 240)}"`;
    } else if (c.field?.type === "combo" && !c.field.lookup && Array.isArray(c.field.options) && c.field.options.length) {
      formula = `"${c.field.options.join(",").slice(0, 240)}"`;
      stopOnInvalid = false;
    }
    if (formula) {
      ws.dataValidations.add(`${letter}2:${letter}300`, {
        type: "list",
        allowBlank: !c.field?.req,
        showErrorMessage: stopOnInvalid,
        errorStyle: stopOnInvalid ? "stop" : "information",
        formulae: [formula]
      });
    }
  });

  const buf = await wb.xlsx.writeBuffer();
  const suffix = mode === "blank" ? "Blank_Template" : "Sample_Template";
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${schema.code}_${schema.slug}_${suffix}.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function sendExportWorkbook(res, schema, rows, scopeLabel = "All") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`${schema.code}_${scopeLabel}`.slice(0, 31));
  const cols = [{ key: "record_id", header: schema.idLabel, width: 14 }];
  for (const f of schema.fields) {
    if (f.lookup && f.type === "combo") {
      cols.push({ key: `${f.key}_id`, header: `${f.label} ID`, width: 14 });
      cols.push({ key: `${f.key}_code`, header: `${f.label} Code`, width: 16 });
    }
    cols.push({ key: f.key, header: f.label, width: Math.max(16, f.label.length + 5) });
  }
  cols.push(
    { key: "status", header: "Status", width: 13 },
    { key: "effective_date", header: "Effective Date", width: 15 },
    { key: "evidence_ref", header: "Evidence Ref", width: 20 },
    { key: "remarks", header: "Remarks", width: 26 },
    { key: "updated_at", header: "Updated At", width: 20 }
  );
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  for (const r of rows) {
    const rowObj = {
      record_id: r.record_id,
      status: r.status,
      effective_date: r.effective_date || "",
      evidence_ref: r.evidence_ref || "",
      remarks: r.remarks || "",
      updated_at: r.updated_at ? new Date(r.updated_at).toISOString().slice(0, 19).replace("T", " ") : ""
    };
    for (const f of schema.fields) {
      if (f.lookup && f.type === "combo") {
        rowObj[`${f.key}_id`] = r.data?.[`${f.key}_id`] ?? "";
        rowObj[`${f.key}_code`] = r.data?.[`${f.key}_code`] ?? "";
      }
      const val = r.data?.[f.key];
      rowObj[f.key] = Array.isArray(val) ? val.join(", ") : (val ?? "");
    }
    ws.addRow(rowObj);
  }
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
    "Content-Disposition": `attachment; filename="${schema.code}_${schema.slug}_${scopeLabel}_Export.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function sendErrorReportWorkbook(res, schema, errors) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Import_Errors");
  ws.columns = [
    { header: "Excel Row Number", key: "row", width: 17 },
    { header: "Field Name", key: "field", width: 24 },
    { header: "Entered Value", key: "enteredValue", width: 24 },
    { header: "Error Description", key: "description", width: 44 },
    { header: "Suggested Correction", key: "suggestion", width: 40 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  (errors || []).forEach((e) => {
    if (Array.isArray(e.details) && e.details.length) {
      e.details.forEach((d) => ws.addRow({
        row: e.row,
        field: d.field || "",
        enteredValue: d.enteredValue || "",
        description: d.description || e.message || "",
        suggestion: d.suggestion || ""
      }));
    } else {
      ws.addRow({
        row: e.row || "",
        field: e.field || "",
        enteredValue: e.enteredValue || e.code || "",
        description: e.description || e.message || "",
        suggestion: e.suggestion || "Correct value and re-upload."
      });
    }
  });
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${schema.code}_Import_Errors.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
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
    if (f.lookup && f.type === "combo") {
      if (norm === `${f.key}_id` || norm === `${fNorm}_id`) return `${f.key}_id`;
      if (norm === `${f.key}_code` || norm === `${fNorm}_code`) return `${f.key}_code`;
    }
    if (norm === f.key || norm === fNorm) return f.key;
  }
  return null;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function isDbUnavailableError(err) {
  const code = String(err?.code || "").toUpperCase();
  return [
    "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "EPIPE",
    "57P01", "57P02", "57P03", "08000", "08001", "08003", "08004",
    "08006", "53300", "53400", "57014"
  ].includes(code) || /connection terminated|connection refused|too many clients|server closed the connection/i.test(String(err?.message || ""));
}

async function parseUploadedWorkbook(pool, cid, schema, base64Data, defaultStatus = "DRAFT") {
  const b64 = String(base64Data || "").trim();
  if (!b64) return { error: "Missing Excel file content." };
  const rawBase64 = b64.includes(",") ? b64.split(",").pop() : b64;
  if (rawBase64.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024) {
    return { error: "Excel file is too large. Maximum allowed size is 5 MB." };
  }
  let buf;
  try {
    buf = Buffer.from(rawBase64, "base64");
  } catch {
    return { error: "Invalid base64 file encoding." };
  }
  if (!buf.length) return { error: "Uploaded Excel file is empty." };
  if (buf.length > MAX_UPLOAD_BYTES) {
    return { error: "Excel file is too large. Maximum allowed size is 5 MB." };
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch (err) {
    return { error: `Unable to read .xlsx workbook (file may be corrupted or password-protected): ${clean(err?.message || "Invalid Excel format", 160)}` };
  }
  if (!wb.worksheets.length) return { error: "Excel workbook has no worksheets." };

  const targetSheetName = `${String(schema.code || "").replace(/[^A-Z0-9]/gi, "_").toUpperCase()}_DATA`;
  const dataSheets = wb.worksheets.filter((s) => String(s.name || "").toUpperCase().endsWith("_DATA"));
  let ws = wb.worksheets.find((s) => String(s.name || "").trim().toUpperCase() === targetSheetName)
    || wb.getWorksheet("Master_Upload");
  if (!ws) {
    if (dataSheets.length === 1) {
      ws = dataSheets[0];
    } else if (dataSheets.length > 1) {
      return {
        error: `Sheet "${targetSheetName}" was not found in this multi-sheet workbook. Available data sheets: ${dataSheets.map((s) => s.name).slice(0, 12).join(", ")}.`
      };
    } else {
      ws = wb.worksheets.find((s) => s.name !== "Instructions" && !String(s.name || "").toUpperCase().endsWith("_LOOKUP"))
        || wb.worksheets[0];
    }
  }
  if (!ws) return { error: "Excel workbook has no data worksheet." };

  const headerMap = {};
  ws.getRow(1).eachCell((cell, col) => {
    const k = mapHeaderToKey(cell.text || cell.value, schema);
    if (k) headerMap[col] = k;
  });
  if (!Object.keys(headerMap).length) {
    return { error: `Could not recognize any column headers on sheet "${ws.name}". Download the ${schema.code} template first.` };
  }

  const existingCodesRes = await pool.query(
    "SELECT UPPER(record_code) AS c FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2",
    [cid, schema.slug]
  );
  const existingCodes = new Set(existingCodesRes.rows.map((r) => r.c));
  const seenInFile = new Set();
  const lookupCache = new Map();

  const validRows = [];
  const errors = [];
  let rowCount = 0;

  const rawItems = [];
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
    rawItems.push({ rowNum, raw });
  });

  for (const { rowNum, raw } of rawItems) {
    const checked = validateRecordInput(schema, raw, raw.status || defaultStatus, raw.effective_date, { defaultStatus });
    const details = [...checked.fieldErrors];

    if (checked.record_code && seenInFile.has(checked.record_code)) {
      details.push({
        field: schema.codeField,
        enteredValue: checked.record_code,
        description: `Duplicate code "${checked.record_code}" inside upload file`,
        suggestion: "Remove duplicate row or assign a unique Master Code."
      });
    }
    if (checked.record_code) seenInFile.add(checked.record_code);

    const fkCheck = await resolveAndValidateLookups(pool, cid, schema, checked.data, lookupCache, "excel");
    if (fkCheck.fieldErrs.length) details.push(...fkCheck.fieldErrs);

    if (details.length) {
      errors.push({
        row: rowNum,
        code: checked.record_code,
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
        record_code: checked.record_code,
        record_name: checked.record_name,
        data: checked.data,
        status: defaultStatus === "DRAFT" ? "DRAFT" : checked.status,
        effective_date: checked.effective_date,
        evidence_ref: clean(raw.evidence_ref, 160),
        remarks: clean(raw.remarks, 1500),
        exists: existingCodes.has(checked.record_code),
        relations: fkCheck.relations
      });
    }
  }

  const existingCount = validRows.filter((r) => r.exists).length;
  return {
    totalRows: rowCount,
    validCount: validRows.length,
    newCount: validRows.length - existingCount,
    existingCount,
    errorCount: errors.length,
    validRows,
    errors
  };
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  const parts = urlPath.replace(/^\/api\/std-masters\/?/, "").split("/").filter(Boolean);
  const slug = parts[0] || "";
  const sub = parts[1] || "";
  const sub2 = parts[2] || "";

  let schema = null;
  try {
    try {
      await ensureSchema(pool);
    } catch (schemaErr) {
      console.error(`STD MASTER SCHEMA ERROR [${slug}]:`, schemaErr?.code || "", schemaErr?.message || schemaErr);
      return deny(res, 503, "Database temporarily unavailable. Please retry in a few seconds.");
    }

    // Global cross-master endpoints (not tied to a single slug)
    if (req.method === "GET" && slug === "dependency-map") {
      if (sub === "export") return await deps.sendDependencyAuditWorkbook(res);
      return sendJson(res, 200, { success: true, ...deps.buildDependencyMap() });
    }
    if (req.method === "GET" && slug === "lookup" && sub) {
      const sp = new URL(req.url, "http://localhost").searchParams;
      const q = clean(sp.get("q"), 120);
      const includeInactive = sp.get("includeInactive") === "1";
      const lookupRes = await deps.fetchLookupResult(pool, cid, sub, {
        q,
        activeOnly: !includeInactive,
        limit: 100
      });
      if (lookupRes.error) {
        return sendJson(res, 503, {
          success: false,
          target: sub,
          meta: deps.describeLookupTarget(sub),
          error: lookupRes.error.message,
          message: `Lookup failed for ${deps.describeLookupTarget(sub).title}: ${lookupRes.error.message}`,
          records: []
        });
      }
      return sendJson(res, 200, {
        success: true,
        target: sub,
        meta: deps.describeLookupTarget(sub),
        records: lookupRes.records
      });
    }

    if (!slug || !BY_SLUG[slug]) return deny(res, 404, "STANDARD MASTER NOT FOUND");
    schema = BY_SLUG[slug];

    if (req.method === "GET") {
      if (sub === "dependencies") {
        const list = await deps.getMasterDependencies(pool, cid, schema);
        return sendJson(res, 200, { success: true, dependencies: list });
      }
      if (sub === "options") {
        const [options, dependencies] = await Promise.all([
          buildOptionsMap(pool, cid, schema),
          deps.getMasterDependencies(pool, cid, schema)
        ]);
        return sendJson(res, 200, { success: true, options, dependencies });
      }
      if (sub === "import-history") {
        const r = await pool.query(
          `SELECT batch_id, file_name, import_mode, import_status, total_rows, inserted_count, updated_count,
                  skipped_count, error_count, batch_status, error_details, imported_by, created_at
           FROM public.erp_std_master_import_batches
           WHERE company_id=$1 AND master_slug=$2
           ORDER BY created_at DESC LIMIT 100`,
          [cid, slug]
        );
        return sendJson(res, 200, { success: true, rows: r.rows });
      }
      if (sub === "excel" && sub2 === "template") {
        const sp = new URL(req.url, "http://localhost").searchParams;
        const mode = clean(sp.get("mode"), 16).toLowerCase() === "blank" ? "blank" : "sample";
        return await sendTemplateWorkbook(res, pool, cid, schema, mode);
      }

      const qObj = new URL(req.url, "http://localhost").searchParams;
      const search = clean(qObj.get("q"), 160);
      const status = clean(qObj.get("status"), 16).toUpperCase();
      const scope = clean(qObj.get("scope"), 16).toLowerCase();

      let effSearch = search;
      let effStatus = STATUS_OPTS.includes(status) ? status : "";
      let scopeLabel = "Filtered";
      if (sub === "excel" && sub2 === "export") {
        if (scope === "all") { effSearch = ""; effStatus = ""; scopeLabel = "All"; }
        else if (scope === "active") { effSearch = ""; effStatus = "ACTIVE"; scopeLabel = "Active"; }
        else if (scope === "inactive") { effSearch = ""; effStatus = "INACTIVE"; scopeLabel = "Inactive"; }
      }

      const r = await pool.query(
        `SELECT record_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_at, updated_at
         FROM public.erp_std_master_records
         WHERE company_id=$1 AND master_slug=$2
           AND ($3='' OR record_code ILIKE '%'||$3||'%' OR record_name ILIKE '%'||$3||'%' OR data::text ILIKE '%'||$3||'%')
           AND ($4='' OR status=$4)
         ORDER BY updated_at DESC, record_code ASC`,
        [cid, slug, effSearch, effStatus]
      );
      const rows = r.rows.map(serializeRow);
      if (sub === "excel" && sub2 === "export") {
        return await sendExportWorkbook(res, schema, rows, scopeLabel);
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
        const refRes = await pool.query(
          `SELECT target_id, source_slug, COUNT(*)::int AS ref_count
           FROM public.erp_master_relations
           WHERE company_id=$1 AND target_master=$2 AND target_id=ANY($3::text[])
           GROUP BY target_id, source_slug`,
          [cid, slug, ids.map(String)]
        );
        const blockedById = new Map();
        for (const rr of refRes.rows || []) {
          const k = Number(rr.target_id);
          if (!blockedById.has(k)) blockedById.set(k, []);
          blockedById.get(k).push(`${BY_SLUG[rr.source_slug]?.title || rr.source_slug} (${rr.ref_count})`);
        }
        const deletableIds = ids.filter((id) => !blockedById.has(id));
        const skipped = ids
          .filter((id) => blockedById.has(id))
          .map((id) => ({ id, reason: `Referenced by: ${blockedById.get(id).join(", ")}` }));
        let deletedCount = 0;
        let deletedCodes = [];
        if (deletableIds.length) {
          await pool.query(
            "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id=ANY($3::bigint[])",
            [cid, slug, deletableIds]
          );
          const del = await pool.query(
            "DELETE FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 AND record_id=ANY($3::bigint[]) RETURNING record_id, record_code",
            [cid, slug, deletableIds]
          );
          deletedCount = del.rowCount;
          deletedCodes = del.rows.map((x) => x.record_code);
        }
        return sendJson(res, 200, {
          success: true,
          deletedCount,
          deletedCodes,
          skipped,
          message: skipped.length
            ? `Deleted ${deletedCount} record(s); skipped ${skipped.length} referenced record(s).`
            : `Deleted ${deletedCount} record(s).`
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
        const conflictMode = clean(body.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
        const fileName = clean(body.fileName || "upload.xlsx", 200);
        let rowsToSave = Array.isArray(body.rows) ? body.rows : [];
        let errors = Array.isArray(body.errors) ? [...body.errors] : [];
        if (body.workbookBase64 && !rowsToSave.length) {
          const parsed = await parseUploadedWorkbook(pool, cid, schema, body.workbookBase64, mode);
          if (parsed.error) return deny(res, 400, parsed.error);
          rowsToSave = parsed.validRows;
          errors = parsed.errors;
        }
        if (!rowsToSave.length) return deny(res, 400, "No valid rows to import");

        const lookupCache = new Map();
        let inserted = 0;
        let updated = 0;
        let skipped = 0;

        for (const item of rowsToSave) {
          const checked = validateRecordInput(schema, item.data || item, item.status || mode, item.effective_date, { defaultStatus: mode });
          const fkCheck = await resolveAndValidateLookups(pool, cid, schema, checked.data, lookupCache, "excel");
          if (checked.errors.length || fkCheck.fieldErrs.length) {
            const allDetails = [...checked.fieldErrors, ...fkCheck.fieldErrs];
            errors.push({
              row: item.row || "",
              code: checked.record_code,
              field: allDetails[0]?.field || "",
              enteredValue: allDetails[0]?.enteredValue || "",
              description: allDetails.map((d) => d.description).join("; "),
              suggestion: allDetails[0]?.suggestion || "",
              message: allDetails.map((d) => d.description).join("; "),
              details: allDetails
            });
            continue;
          }
          const finalStatus = mode === "DRAFT" ? "DRAFT" : checked.status;

          if (conflictMode === "skip") {
            const ins = await pool.query(
              `INSERT INTO public.erp_std_master_records
               (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
               VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$10)
               ON CONFLICT (company_id, master_slug, record_code) DO NOTHING
               RETURNING record_id`,
              [cid, slug, checked.record_code, checked.record_name, JSON.stringify(checked.data), finalStatus, checked.effective_date, clean(item.evidence_ref, 160), clean(item.remarks, 1500), user?.user_id || null]
            );
            if (ins.rowCount) {
              inserted++;
              await syncRelations(pool, cid, slug, ins.rows[0].record_id, fkCheck.relations);
            } else {
              skipped++;
            }
          } else {
            const up = await pool.query(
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
               RETURNING record_id, (xmax = 0) AS inserted`,
              [cid, slug, checked.record_code, checked.record_name, JSON.stringify(checked.data), finalStatus, checked.effective_date, clean(item.evidence_ref, 160), clean(item.remarks, 1500), user?.user_id || null]
            );
            if (up.rows[0]?.inserted) inserted++;
            else updated++;
            if (up.rows[0]?.record_id) {
              await syncRelations(pool, cid, slug, up.rows[0].record_id, fkCheck.relations);
            }
          }
        }

        const totalProcessed = inserted + updated + skipped + errors.length;
        const batchStatus = errors.length === 0 ? "COMPLETED" : (inserted + updated > 0 ? "PARTIAL" : "FAILED");
        await pool.query(
          `INSERT INTO public.erp_std_master_import_batches
           (company_id, master_slug, file_name, import_mode, import_status, total_rows, inserted_count, updated_count, skipped_count, error_count, batch_status, error_details, imported_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)`,
          [cid, slug, fileName, conflictMode, mode, totalProcessed, inserted, updated, skipped, errors.length, batchStatus, JSON.stringify(errors.slice(0, 100)), actorLabel(user)]
        );

        return sendJson(res, 200, { success: true, inserted, updated, skipped, errorCount: errors.length, errors });
      }

      // Single record create / update
      const checked = validateRecordInput(schema, body.data || body, body.status, body.effective_date, { defaultStatus: "ACTIVE" });
      if (checked.errors.length) return deny(res, 400, checked.errors.join(" · "));

      const lookupCache = new Map();
      const fkCheck = await resolveAndValidateLookups(pool, cid, schema, checked.data, lookupCache, "strict");
      if (fkCheck.fieldErrs.length) {
        return deny(res, 400, fkCheck.fieldErrs.map((e) => e.description).join(" · "));
      }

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
      await syncRelations(pool, cid, slug, r.rows[0].record_id, fkCheck.relations);
      return sendJson(res, 200, { success: true, row: serializeRow(r.rows[0]) });
    }

    if (req.method === "DELETE") {
      const sp = new URL(req.url, "http://localhost").searchParams;
      const id = Number(sp.get("id"));
      const hard = sp.get("hard") === "1";
      if (!Number.isSafeInteger(id) || id < 1) return deny(res, 400, "INVALID RECORD ID");
      if (hard) {
        const refRes = await pool.query(
          `SELECT source_slug, COUNT(*)::int AS ref_count
           FROM public.erp_master_relations
           WHERE company_id=$1 AND target_master=$2 AND target_id=$3
           GROUP BY source_slug`,
          [cid, slug, String(id)]
        );
        if (refRes.rows && refRes.rows.length) {
          const usedBy = refRes.rows.map((rr) => `${BY_SLUG[rr.source_slug]?.title || rr.source_slug} (${rr.ref_count})`).join(", ");
          return deny(res, 409, `Cannot delete: record is referenced by ${usedBy}. Deactivate it instead.`);
        }
        await pool.query(
          "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id=$3",
          [cid, slug, id]
        );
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
    if (e?.code === "23505") return deny(res, 409, `${schema?.codeField || "Record Code"} already exists for this master.`);
    if (e?.statusCode && e.statusCode >= 400 && e.statusCode < 500) return deny(res, e.statusCode, e.message || "INVALID REQUEST");
    if (isDbUnavailableError(e)) {
      console.error(`STD MASTER DB UNAVAILABLE [${slug}]:`, e?.code || "", e?.message || e);
      return deny(res, 503, "Database temporarily unavailable. Please retry in a few seconds.");
    }
    console.error(`STD MASTER API [${slug}]:`, e?.code || "", e?.message || e);
    return deny(res, 500, "STANDARD MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, parseUploadedWorkbook };
