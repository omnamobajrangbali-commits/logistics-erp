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
          status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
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
      // Allow new lifecycle statuses (RETIRED, DISPOSED) safely if old CHECK constraint exists
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'erp_vehicle_master_v2_status_check'
              AND conrelid = 'public.erp_vehicle_master_v2'::regclass
          ) THEN
            ALTER TABLE public.erp_vehicle_master_v2 DROP CONSTRAINT erp_vehicle_master_v2_status_check;
            ALTER TABLE public.erp_vehicle_master_v2 ADD CONSTRAINT erp_vehicle_master_v2_status_check
              CHECK (status IN ('ACTIVE','DRAFT','INACTIVE','RETIRED','DISPOSED'));
          END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END $$;
      `).catch(() => {});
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
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_documents (
          doc_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_pk BIGINT NOT NULL,
          doc_type VARCHAR(40) NOT NULL,
          doc_type_name VARCHAR(120) NOT NULL DEFAULT '',
          doc_number VARCHAR(120) NOT NULL DEFAULT '',
          issuing_authority VARCHAR(160) NOT NULL DEFAULT '',
          issue_date DATE NULL,
          expiry_date DATE NULL,
          file_name VARCHAR(220) NOT NULL DEFAULT '',
          file_mime VARCHAR(120) NOT NULL DEFAULT '',
          file_size INTEGER NOT NULL DEFAULT 0,
          file_base64 TEXT NULL,
          verification_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
          verified_by VARCHAR(120) NOT NULL DEFAULT '',
          verified_date TIMESTAMPTZ NULL,
          remarks TEXT NOT NULL DEFAULT '',
          version_no INTEGER NOT NULL DEFAULT 1,
          previous_doc_id BIGINT NULL,
          is_latest BOOLEAN NOT NULL DEFAULT TRUE,
          created_by_label VARCHAR(120) NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vm2_docs_vehicle
        ON public.erp_vehicle_documents (company_id, vehicle_pk, is_latest, expiry_date)
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_master_v2_audit (
          audit_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_pk BIGINT NULL,
          vehicle_code VARCHAR(40) NOT NULL DEFAULT '',
          reg_no VARCHAR(40) NOT NULL DEFAULT '',
          action VARCHAR(40) NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          actor_label VARCHAR(120) NOT NULL DEFAULT 'system',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_vm2_audit_vehicle
        ON public.erp_vehicle_master_v2_audit (company_id, vehicle_pk, created_at DESC)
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
const mfgMonthRe = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_DOC_B64 = 4.2 * 1024 * 1024; // ~3 MB binary

function actorLabel(user) {
  return clean(user?.full_name || user?.username || user?.email || user?.user_id || "system", 120);
}

function canDeleteVehicle(user) {
  if (!user) return false;
  if (user.is_super_admin === true) return true;
  const role = String(user.role_name || user.role || "").toLowerCase();
  if (role.includes("admin") || role.includes("owner") || role.includes("fleet manager")) return true;
  const perms = Array.isArray(user.permissions) ? user.permissions : [];
  return perms.some((p) => /vhc.*delete|vehicle.*delete|all/i.test(String(p)));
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

function normalizeMfgMonth(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 7);
  const s = String(val).trim();
  if (!s) return "";
  if (mfgMonthRe.test(s)) return s;
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (m1) {
    const mo = Number(m1[1]);
    if (mo >= 1 && mo <= 12) return `${m1[2]}-${String(mo).padStart(2, "0")}`;
    return "";
  }
  const m2 = s.match(/^(\d{4})[\/\-](\d{1,2})$/);
  if (m2) {
    const mo = Number(m2[2]);
    if (mo >= 1 && mo <= 12) return `${m2[1]}-${String(mo).padStart(2, "0")}`;
    return "";
  }
  if (isoDateRe.test(s)) return mfgMonthRe.test(s.slice(0, 7)) ? s.slice(0, 7) : "";
  return "";
}

function safeExcelCell(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return safeExcelCell(val.join(", "));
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
  const months = (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + (now.getUTCMonth() - d.getUTCMonth());
  if (months < 0) return "0 mo";
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y > 0 ? `${y} yr ${m} mo` : `${m} mo`;
}

async function getCompanyName(pool, cid) {
  try {
    const r = await pool.query(
      `SELECT COALESCE(NULLIF(trade_display_name,''), company_legal_name, 'Company #' || company_id::text) AS name
       FROM public.company_master WHERE company_id=$1 LIMIT 1`,
      [cid]
    );
    return clean(r.rows?.[0]?.name || `Company #${cid}`, 160);
  } catch {
    return `Company #${cid}`;
  }
}

async function logAudit(clientOrPool, cid, vehiclePk, vehicleCode, regNo, action, summary, details, actor) {
  try {
    await clientOrPool.query(
      `INSERT INTO public.erp_vehicle_master_v2_audit
        (company_id, vehicle_pk, vehicle_code, reg_no, action, summary, details, actor_label)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [cid, vehiclePk || null, clean(vehicleCode, 40), clean(regNo, 40), clean(action, 40), clean(summary, 500), JSON.stringify(details || {}), clean(actor, 120)]
    );
  } catch (err) {
    console.warn("VM2 AUDIT WARNING:", err?.message || err);
  }
}

function serializeDoc(d, includeData = false) {
  const out = {
    doc_id: Number(d.doc_id),
    vehicle_pk: Number(d.vehicle_pk),
    doc_type: d.doc_type,
    doc_type_name: d.doc_type_name || d.doc_type,
    doc_number: d.doc_number || "",
    issuing_authority: d.issuing_authority || "",
    issue_date: d.issue_date ? normalizeDate(d.issue_date) : "",
    expiry_date: d.expiry_date ? normalizeDate(d.expiry_date) : "",
    file_name: d.file_name || "",
    file_mime: d.file_mime || "",
    file_size: Number(d.file_size || 0),
    has_file: Boolean(d.file_name && (includeData ? d.file_base64 : d.has_file !== false)),
    verification_status: d.verification_status || "PENDING",
    verified_by: d.verified_by || "",
    verified_date: d.verified_date ? new Date(d.verified_date).toISOString().slice(0, 16).replace("T", " ") : "",
    remarks: d.remarks || "",
    version_no: Number(d.version_no || 1),
    previous_doc_id: d.previous_doc_id ? Number(d.previous_doc_id) : null,
    is_latest: d.is_latest !== false,
    created_by_label: d.created_by_label || "",
    created_at: d.created_at ? new Date(d.created_at).toISOString().slice(0, 16).replace("T", " ") : ""
  };
  if (includeData) out.file_base64 = d.file_base64 || "";
  return out;
}

function serialize(row, companyName = "", docs = []) {
  const d = row.data && typeof row.data === "object" ? { ...row.data } : {};
  d.vehicle_id = row.vehicle_code;
  d.vehicle_code = row.vehicle_code;
  d.company_name = d.company_name || companyName || "";
  d.vehicle_age = calcAgeText(d.reg_date);
  d.created_by_label = row.created_by_label || "";
  d.created_at_label = row.created_at ? new Date(row.created_at).toISOString().slice(0, 16).replace("T", " ") : "";
  d.modified_by_label = row.updated_by_label || "";
  d.modified_at_label = row.updated_at ? new Date(row.updated_at).toISOString().slice(0, 16).replace("T", " ") : "";
  d.record_status = row.status || "ACTIVE";
  d.suitable_cargo_types = schema.parseMultiList(d.suitable_cargo_types);
  d.supported_loading_methods = schema.parseMultiList(d.supported_loading_methods);
  d.supported_unloading_methods = schema.parseMultiList(d.supported_unloading_methods);
  if (!Array.isArray(d.vehicle_equipment)) d.vehicle_equipment = [];
  const completion = schema.evaluateCompletion(d, { documents: docs });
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
    doc_count: docs.filter((x) => x.is_latest !== false).length,
    completion,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function sanitizeInput(rawData, rawStatus, opts = {}) {
  const src = rawData && typeof rawData === "object" ? rawData : {};
  const data = {};
  const autoPopulated = src._auto_populated && typeof src._auto_populated === "object" ? { ...src._auto_populated } : {};
  const errors = [];
  const warnings = [];
  const fieldErrors = [];
  const fieldErrorMap = {};

  const pushErr = (key, field, enteredValue, description, suggestion, masterCode = "", mandatory = false) => {
    errors.push(description);
    if (!fieldErrorMap[key]) fieldErrorMap[key] = description;
    fieldErrors.push({ key, field, enteredValue: clean(enteredValue, 120), description, suggestion, masterCode, mandatory, severity: "ERROR" });
  };
  const pushWarn = (key, field, enteredValue, description, suggestion, masterCode = "") => {
    warnings.push(description);
    fieldErrors.push({ key, field, enteredValue: clean(enteredValue, 120), description, suggestion, masterCode, mandatory: false, severity: "WARNING" });
  };

  for (const fld of schema.FIELDS) {
    if (fld.type === "auto" || fld.type === "documents") continue;

    if (fld.type === "equipment") {
      const rawEq = src[fld.key];
      if (Array.isArray(rawEq)) {
        data[fld.key] = rawEq.map((e) => ({
          name: clean(typeof e === "string" ? e : e?.name, 120),
          serial_no: clean(typeof e === "object" ? e?.serial_no : "", 80),
          capability: clean(typeof e === "object" ? e?.capability : "", 160),
          validity: typeof e === "object" ? normalizeDate(e?.validity) : "",
          remarks: clean(typeof e === "object" ? e?.remarks : "", 240)
        })).filter((e) => e.name);
      } else {
        data[fld.key] = schema.parseMultiList(rawEq).map((name) => ({ name: clean(name, 120), serial_no: "", capability: "", validity: "", remarks: "" }));
      }
      continue;
    }

    if (fld.type === "multiselect") {
      data[fld.key] = schema.parseMultiList(src[fld.key]);
      continue;
    }

    if (fld.type === "number") {
      const s = clean(src[fld.key], 40);
      if (s === "") {
        data[fld.key] = "";
      } else {
        const n = Number(s.replace(/,/g, ""));
        if (!Number.isFinite(n)) {
          pushErr(fld.key, fld.label, s, `${fld.label} must be a valid number.`, "Enter a numeric value only.", fld.masterCode || "", Boolean(fld.required));
        } else if (fld.min !== undefined && n < fld.min) {
          pushErr(fld.key, fld.label, s, `${fld.label} must be >= ${fld.min}.`, `Enter ${fld.min} or higher.`, fld.masterCode || "", Boolean(fld.required));
        } else if (fld.max !== undefined && n > fld.max) {
          pushErr(fld.key, fld.label, s, `${fld.label} must be <= ${fld.max}.`, `Enter ${fld.max} or lower.`, fld.masterCode || "", Boolean(fld.required));
        }
        data[fld.key] = Number.isFinite(n) ? n : s;
      }
      continue;
    }

    if (fld.type === "month") {
      const s = clean(src[fld.key], 20);
      if (!s) {
        data[fld.key] = "";
      } else {
        const nm = normalizeMfgMonth(s);
        if (!nm) {
          pushErr(fld.key, fld.label, s, `${fld.label} must be YYYY-MM.`, "Use format YYYY-MM (e.g. 2024-03).", "", false);
          data[fld.key] = s;
        } else {
          data[fld.key] = nm;
        }
      }
      continue;
    }

    if (fld.type === "date") {
      const s = clean(src[fld.key], 32);
      const nd = s ? normalizeDate(s) : "";
      if (s && !nd) {
        pushErr(fld.key, fld.label, s, `${fld.label} must be YYYY-MM-DD.`, "Use date format YYYY-MM-DD.", "", Boolean(fld.required));
        data[fld.key] = s;
      } else {
        data[fld.key] = nd;
      }
      continue;
    }

    let s = clean(src[fld.key], fld.type === "textarea" ? 1500 : 280);
    if (fld.upper) s = s.toUpperCase();
    data[fld.key] = s;
    if (fld.type === "lookup") {
      const fkId = clean(src[`${fld.key}_id`], 64);
      const fkCode = clean(src[`${fld.key}_code`], 80);
      if (fkId) data[`${fld.key}_id`] = fkId;
      if (fkCode) data[`${fld.key}_code`] = fkCode;
    }
  }

  // Record status normalize
  const stRaw = clean(rawStatus || data.record_status || "ACTIVE", 16).toUpperCase();
  const status = schema.STATUS_OPTIONS.includes(stRaw) ? stRaw : "ACTIVE";
  data.record_status = status;

  // Enforce theoretical payload & cargo volume auto-calculations (never silently overwrite valid explicit values)
  const gvw = Number(data.gvw_kg);
  const unl = Number(data.unladen_weight_kg);
  if (Number.isFinite(gvw) && gvw > 0 && Number.isFinite(unl) && unl > 0) {
    if (unl > gvw) {
      pushErr("unladen_weight_kg", "Unladen Weight (kg)", unl, `Unladen Weight (${unl} kg) cannot exceed GVW (${gvw} kg).`, "Correct GVW or Unladen Weight.", "", true);
    } else {
      const maxPayload = Math.round((gvw - unl) * 100) / 100;
      if (data.payload_capacity_kg === "" || data.payload_capacity_kg === null || data.payload_capacity_kg === undefined) {
        data.payload_capacity_kg = maxPayload;
        autoPopulated.payload_capacity_kg = true;
      } else if (Number.isFinite(Number(data.payload_capacity_kg)) && Number(data.payload_capacity_kg) > maxPayload + 0.01) {
        pushErr("payload_capacity_kg", "Payload Capacity (kg)", data.payload_capacity_kg, `Payload (${data.payload_capacity_kg} kg) exceeds GVW − Unladen (${maxPayload} kg).`, `Set Payload <= ${maxPayload} kg.`, "", false);
      }
    }
  }

  const lFt = Number(data.body_length_ft), wFt = Number(data.body_width_ft), hFt = Number(data.body_height_ft);
  if (Number.isFinite(lFt) && lFt > 0 && Number.isFinite(wFt) && wFt > 0 && Number.isFinite(hFt) && hFt > 0 && data.cargo_volume_cbm === "") {
    data.cargo_volume_cbm = Math.round(lFt * wFt * hFt * 0.0283168 * 100) / 100;
    autoPopulated.cargo_volume_cbm = true;
  }

  // Mandatory / Conditional required checks (allowDraft relaxes non-reg_no mandatory errors for manual Draft saves)
  const enforceStrict = !opts.allowDraft;
  for (const fld of schema.FIELDS) {
    if (fld.type === "auto" || fld.type === "documents") continue;
    if (!schema.isFieldApplicable(fld, data)) continue;
    const req = schema.isFieldConditionallyRequired(fld, data);
    const val = data[fld.key];
    const empty = fld.type === "equipment"
      ? val.length === 0
      : (fld.type === "multiselect" ? val.length === 0 : schema.isEmpty(val));
    if (empty) {
      if (req && (enforceStrict || fld.key === "reg_no")) {
        pushErr(
          fld.key,
          fld.label,
          "",
          fld.required ? `${fld.label} is required.` : `${fld.label} is required for this Ownership Type.`,
          fld.lookup ? `Select or enter a valid code from ${fld.masterCode || fld.lookup}.` : `Enter a valid ${fld.label}.`,
          fld.masterCode || "",
          true
        );
      } else if (!req && opts.includeOptionalWarnings) {
        pushWarn(
          fld.key,
          fld.label,
          "",
          `Optional field "${fld.label}" is blank.`,
          fld.lookup ? `Optionally select from ${fld.masterCode || fld.lookup}.` : `Fill ${fld.label} to improve completion %.`,
          fld.masterCode || ""
        );
      }
    }
  }

  // Future reg_date sanity check
  if (data.reg_date && isoDateRe.test(data.reg_date)) {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (data.reg_date > todayIso) {
      pushErr("reg_date", "Registration Date", data.reg_date, "Registration Date cannot be in the future.", "Enter a date on or before today.", "", true);
    }
  }

  // Format check for reg_no
  if (data.reg_no && data.reg_no.length < 4) {
    pushErr("reg_no", "Registration Number", data.reg_no, "Registration Number is too short.", "Enter valid registration number (e.g. MH12AB1234).", "", true);
  }

  data._auto_populated = autoPopulated;

  return {
    reg_no: clean(data.reg_no, 40).toUpperCase(),
    display_name: clean(src.display_name || `${data.vehicle_make || ""} ${data.vehicle_model || ""}`.trim(), 160),
    category_name: clean(data.vehicle_category, 120),
    make_name: clean(data.vehicle_make, 120),
    ownership_name: clean(data.vehicle_ownership_type, 120),
    branch_name: clean(data.current_branch, 140),
    status,
    remarks: clean(data.remarks, 1500),
    data,
    errors,
    warnings,
    fieldErrors,
    fieldErrorMap,
    autoPopulatedFields: Object.keys(autoPopulated).filter((k) => autoPopulated[k])
  };
}

async function prewarmLookups(pool, cid, targets) {
  const cache = new Map();
  await Promise.all(
    [...new Set(targets)].map(async (target) => {
      try {
        const lRes = await stdDeps.fetchLookupResult(pool, cid, target, { activeOnly: false, limit: 800 });
        cache.set(target, Array.isArray(lRes?.records) ? lRes.records : []);
      } catch {
        cache.set(target, []);
      }
    })
  );
  return cache;
}

function findLookupMatch(recs, val, idVal, codeVal) {
  if (!Array.isArray(recs) || !recs.length) return null;
  const vU = String(val || "").trim().toUpperCase();
  const cU = String(codeVal || "").trim().toUpperCase();
  const iS = String(idVal || "").trim();
  return recs.find((r) =>
    (iS && String(r.id) === iS) ||
    (cU && String(r.code || "").toUpperCase() === cU) ||
    (vU && String(r.name || "").toUpperCase() === vU) ||
    (vU && String(r.code || "").toUpperCase() === vU) ||
    (vU && `${r.code} — ${r.name}`.toUpperCase() === vU) ||
    (vU && `${r.code} | ${r.name}`.toUpperCase() === vU)
  ) || null;
}

/**
 * Resolves lookup codes/names -> verified DB IDs (never invents IDs),
 * validates ACTIVE status & parent-child cascades, and auto-populates verified specs.
 */
async function resolveAndValidateLookups(pool, cid, data, lookupCache, opts = {}) {
  const errs = [];
  const fieldErrs = [];
  const autoApplied = [];
  const autoMeta = data._auto_populated && typeof data._auto_populated === "object" ? { ...data._auto_populated } : {};
  const cache = lookupCache || await prewarmLookups(pool, cid, schema.LOOKUP_TARGETS);

  const pushErr = (key, label, entered, desc, suggestion, masterCode) => {
    errs.push(desc);
    fieldErrs.push({ key, field: label, enteredValue: clean(entered, 120), description: desc, suggestion, masterCode, mandatory: false, severity: "ERROR" });
  };

  // Optional auto-populate parent specs from verified child lookup records (Variant -> Model -> Make/Type -> Category)
  if (opts.autoPopulate !== false) {
    const varRecs = cache.get("vehicle_variant") || [];
    const varMatch = findLookupMatch(varRecs, data.vehicle_variant, data.vehicle_variant_id, data.vehicle_variant_code);
    if (varMatch?.meta) {
      if (!data.vehicle_model && varMatch.meta.vehicle_model) {
        data.vehicle_model = clean(varMatch.meta.vehicle_model, 200);
        autoMeta.vehicle_model = true;
        autoApplied.push("vehicle_model");
      }
      if (!data.fuel_type && varMatch.meta.fuel_type) {
        data.fuel_type = clean(varMatch.meta.fuel_type, 120);
        autoMeta.fuel_type = true;
        autoApplied.push("fuel_type");
      }
    }
    const modRecs = cache.get("vehicle_model") || [];
    const modMatch = findLookupMatch(modRecs, data.vehicle_model, data.vehicle_model_id, data.vehicle_model_code);
    if (modMatch?.meta) {
      if (!data.vehicle_make && modMatch.meta.vehicle_make) {
        data.vehicle_make = clean(modMatch.meta.vehicle_make, 160);
        autoMeta.vehicle_make = true;
        autoApplied.push("vehicle_make");
      }
      if (!data.vehicle_type && modMatch.meta.vehicle_type) {
        data.vehicle_type = clean(modMatch.meta.vehicle_type, 160);
        autoMeta.vehicle_type = true;
        autoApplied.push("vehicle_type");
      }
    }
    const typRecs = cache.get("vehicle_type") || [];
    const typMatch = findLookupMatch(typRecs, data.vehicle_type, data.vehicle_type_id, data.vehicle_type_code);
    if (typMatch?.meta) {
      if (!data.vehicle_category && typMatch.meta.vehicle_category) {
        data.vehicle_category = clean(typMatch.meta.vehicle_category, 160);
        autoMeta.vehicle_category = true;
        autoApplied.push("vehicle_category");
      }
    }
  }

  for (const fld of schema.FIELDS) {
    if (fld.type !== "lookup" || !fld.lookup) continue;
    const val = clean(data[fld.key], 200);
    const idVal = clean(data[`${fld.key}_id`], 64);
    const codeVal = clean(data[`${fld.key}_code`], 80);
    if (!val && !idVal && !codeVal) continue;

    const recs = cache.get(fld.lookup) || [];
    if (!recs.length) {
      // Master table empty in this environment — do NOT invent IDs; warn only if strict import
      if (opts.strictRefs) {
        pushErr(fld.key, fld.label, val || codeVal, `${fld.label}: No records exist in master ${fld.masterCode || fld.lookup}.`, `Create "${val || codeVal}" in ${fld.masterCode || fld.lookup} first.`, fld.masterCode || "");
      }
      continue;
    }

    const match = findLookupMatch(recs, val, idVal, codeVal);
    if (!match) {
      if (opts.strictRefs) {
        pushErr(fld.key, fld.label, val || codeVal, `${fld.label}: "${val || codeVal}" not found in ${fld.masterCode || fld.lookup}.`, `Use an existing ACTIVE code/name from MASTER_LOOKUPS (${fld.masterCode || fld.lookup}).`, fld.masterCode || "");
      }
      continue;
    }
    if (String(match.status || "ACTIVE").toUpperCase() === "INACTIVE") {
      pushErr(fld.key, fld.label, val || codeVal, `${fld.label}: "${match.code || match.name}" is INACTIVE.`, `Select an ACTIVE record from ${fld.masterCode || fld.lookup}.`, fld.masterCode || "");
      continue;
    }
    data[`${fld.key}_id`] = String(match.id);
    data[`${fld.key}_code`] = clean(match.code, 80);
    data[fld.key] = clean(match.name, 200);

    // Parent-child relationship checks when metadata exists
    if (match.meta) {
      if (fld.key === "vehicle_type" && data.vehicle_category && match.meta.vehicle_category) {
        if (String(match.meta.vehicle_category).trim().toLowerCase() !== String(data.vehicle_category).trim().toLowerCase()) {
          pushErr(fld.key, fld.label, data.vehicle_type, `Vehicle Type "${data.vehicle_type}" belongs to Category "${match.meta.vehicle_category}", not "${data.vehicle_category}".`, "Pick a Vehicle Type matching the selected Category.", "VHC-TYP");
        }
      }
      if (fld.key === "vehicle_model" && match.meta.vehicle_make && data.vehicle_make) {
        if (String(match.meta.vehicle_make).trim().toLowerCase() !== String(data.vehicle_make).trim().toLowerCase()) {
          pushErr(fld.key, fld.label, data.vehicle_model, `Vehicle Model "${data.vehicle_model}" belongs to Make "${match.meta.vehicle_make}", not "${data.vehicle_make}".`, "Pick a Model matching the selected Make.", "VHC-MOD");
        }
      }
      if (fld.key === "vehicle_variant" && match.meta.vehicle_model && data.vehicle_model) {
        if (String(match.meta.vehicle_model).trim().toLowerCase() !== String(data.vehicle_model).trim().toLowerCase()) {
          pushErr(fld.key, fld.label, data.vehicle_variant, `Variant "${data.vehicle_variant}" belongs to Model "${match.meta.vehicle_model}", not "${data.vehicle_model}".`, "Pick a Variant matching the selected Model.", "VHC-VAR");
        }
      }
    }
  }

  data._auto_populated = autoMeta;
  return { errors: errs, fieldErrors: fieldErrs, autoApplied };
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

function getVehicleExcelCols() {
  const cols = [];
  for (const fld of schema.FIELDS) {
    if (fld.type === "auto" || fld.type === "documents" || fld.type === "equipment") continue;
    if (fld.type === "lookup") {
      cols.push({ header: `${fld.label} Code`, key: `${fld.key}_code`, field: fld, role: "code", width: 16 });
      cols.push({ header: fld.required ? `${fld.label} Name *` : `${fld.label} Name`, key: fld.key, field: fld, role: "name", width: 22 });
    } else {
      cols.push({ header: fld.required ? `${fld.label} *` : fld.label, key: fld.key, field: fld, role: "val", width: Math.max(16, Math.min(30, fld.label.length + 6)) });
    }
  }
  return cols;
}

function styleHeader(row, bgHex = "FF193247") {
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgHex } };
  row.height = 24;
  row.alignment = { vertical: "middle", horizontal: "left", wrapText: false };
}

/**
 * Builds the exact 7-sheet Excel workbook:
 * 1. IMPORT_GUIDE  2. VEHICLE_MASTER  3. VEHICLE_DOCUMENTS  4. VEHICLE_EQUIPMENT
 * 5. MASTER_LOOKUPS  6. FIELD_DICTIONARY  7. VALIDATION_RESULTS
 */
async function build7SheetWorkbook(pool, cid, opts = {}) {
  const mode = opts.mode || "blank"; // "blank" | "sample" | "export" | "incomplete" | "errors"
  const rows = Array.isArray(opts.rows) ? opts.rows : [];
  const validationResults = Array.isArray(opts.validationResults) ? opts.validationResults : [];
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.created = new Date();

  const lookupCache = await prewarmLookups(pool, cid, schema.LOOKUP_TARGETS);

  // 1. IMPORT_GUIDE
  const gws = wb.addWorksheet("IMPORT_GUIDE");
  gws.columns = [
    { header: "Section", key: "sec", width: 26 },
    { header: "Instructions & Rules", key: "txt", width: 92 }
  ];
  styleHeader(gws.getRow(1), "FF193247");
  [
    ["1. Workbook Sheets", "Contains exactly 7 sheets: IMPORT_GUIDE, VEHICLE_MASTER, VEHICLE_DOCUMENTS, VEHICLE_EQUIPMENT, MASTER_LOOKUPS, FIELD_DICTIONARY, VALIDATION_RESULTS."],
    ["2. Mandatory Fields (*)", "Required fields are marked with * in VEHICLE_MASTER. Missing mandatory or conditionally required fields block import of that row."],
    ["3. Optional Fields", "Optional fields left blank trigger a Warning only and may be imported after confirmation."],
    ["4. Master Codes & Lookups", "Use real ACTIVE codes/names from MASTER_LOOKUPS. The importer resolves codes to database IDs without inventing fake IDs."],
    ["5. Cascading Hierarchy", "Category → Type → Make → Model → Variant. Parent-child mismatches are flagged during validation."],
    ["6. Multi-Select Columns", "Separate multiple values with commas (e.g. 'General Cargo, Containerized Cargo' or 'Forklift, Rear Dock Ramp')."],
    ["7. Auto-Calculation", "Payload Capacity = GVW − Unladen Weight (capped at theoretical max). Cargo Volume = L × W × H (ft) × 0.0283168."],
    ["8. Conditional Fields", "Fuel Tank Capacity is N/A for EVs. Contract Ref & Owner Ref are required for Hired/Leased vehicles. Fixed Asset Ref applies to Owned vehicles."],
    ["9. Safe Re-Upload", "Downloaded incomplete records keep missing business cells blank with diagnostics in trailing columns. Fix & re-upload safely with Update mode to avoid duplicates."]
  ].forEach((r) => gws.addRow({ sec: r[0], txt: r[1] }));
  gws.views = [{ state: "frozen", ySplit: 1 }];

  // 2. VEHICLE_MASTER
  const vws = wb.addWorksheet("VEHICLE_MASTER");
  const baseCols = getVehicleExcelCols();
  const extraExportCols = (mode === "export" || mode === "incomplete")
    ? [
        { header: "Vehicle ID", key: "_vehicle_code", width: 14 },
        { header: "Completion %", key: "_comp_pct", width: 13 },
        { header: "Doc Readiness %", key: "_doc_pct", width: 15 },
        { header: "Eligibility", key: "_elig", width: 13 }
      ]
    : [];
  const diagCols = mode === "incomplete"
    ? [
        { header: "DIAG: Missing Fields", key: "_diag_missing", width: 34 },
        { header: "DIAG: Mandatory/Optional", key: "_diag_status", width: 22 },
        { header: "DIAG: Dependent Master (Code/Name)", key: "_diag_master", width: 30 },
        { header: "DIAG: Exact Error", key: "_diag_err", width: 42 },
        { header: "DIAG: Correction Instructions", key: "_diag_fix", width: 42 }
      ]
    : [];
  const allVCols = [...extraExportCols, ...baseCols, ...diagCols];
  vws.columns = allVCols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  styleHeader(vws.getRow(1), "FF193247");
  vws.views = [{ state: "frozen", ySplit: 1 }];

  if (mode === "sample") {
    const sample = {
      reg_no: "MH12AB1234",
      chassis_no: "MAT466012P1A12345",
      engine_no: "CUMMINS6BT987654",
      mfg_month_year: "2024-03",
      reg_date: "2024-04-15",
      emission_standard: "BS-VI Phase 2",
      gvw_kg: 28000,
      unladen_weight_kg: 9500,
      payload_capacity_kg: 18500,
      body_length_ft: 32,
      body_width_ft: 8,
      body_height_ft: 8,
      cargo_volume_cbm: 57.99,
      suitable_cargo_types: "General Cargo, Containerized Cargo",
      supported_loading_methods: "Forklift, Rear Dock Ramp",
      supported_unloading_methods: "Forklift, Rear Dock Ramp",
      tyre_count: 10,
      fuel_tank_capacity_l: 365,
      record_status: "ACTIVE",
      fixed_asset_ref: "FA-TRK-001",
      remarks: "Sample row — replace or delete before importing"
    };
    for (const target of schema.LOOKUP_TARGETS) {
      const first = (lookupCache.get(target) || []).find((x) => x.status !== "INACTIVE");
      if (!first) continue;
      for (const fld of schema.FIELDS) {
        if (fld.lookup === target && fld.type === "lookup") {
          sample[`${fld.key}_code`] = first.code;
          sample[fld.key] = first.name;
        }
      }
    }
    vws.addRow(sample);
  } else if (mode === "export" || mode === "incomplete") {
    for (const r of rows) {
      const comp = r.completion || schema.evaluateCompletion(r.data || {}, {});
      const out = {
        _vehicle_code: safeExcelCell(r.vehicle_code),
        _comp_pct: `${comp.pct}%`,
        _doc_pct: `${comp.documentReadiness?.pct ?? 0}%`,
        _elig: safeExcelCell(comp.operationalEligibility?.status || "")
      };
      for (const c of baseCols) {
        const val = r.data?.[c.key];
        // Leave missing business data cells blank
        if (c.field?.type === "multiselect") {
          const arr = schema.parseMultiList(val);
          out[c.key] = arr.length ? safeExcelCell(arr.join(", ")) : "";
        } else {
          out[c.key] = schema.isEmpty(val) ? "" : safeExcelCell(val);
        }
      }
      if (mode === "incomplete") {
        const missList = comp.missing || [];
        out._diag_missing = safeExcelCell(missList.map((m) => m.label).join(" | "));
        out._diag_status = safeExcelCell(missList.map((m) => (m.mandatory ? "MANDATORY" : "OPTIONAL")).join(" | "));
        out._diag_master = safeExcelCell(missList.map((m) => m.masterCode || "—").join(" | "));
        out._diag_err = safeExcelCell(missList.map((m) => m.reason).join(" | "));
        out._diag_fix = safeExcelCell(
          missList.map((m) => m.masterCode ? `Select ACTIVE code/name from MASTER_LOOKUPS (${m.masterCode})` : `Enter valid ${m.label}`).join(" | ")
        );
      }
      vws.addRow(out);
    }
    vws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: allVCols.length } };
  }

  // 3. VEHICLE_DOCUMENTS
  const dws = wb.addWorksheet("VEHICLE_DOCUMENTS");
  dws.columns = [
    { header: "Registration Number *", key: "reg_no", width: 20 },
    { header: "Document Type *", key: "doc_type", width: 16 },
    { header: "Document Name", key: "doc_type_name", width: 26 },
    { header: "Document Number", key: "doc_number", width: 22 },
    { header: "Issuing Authority", key: "issuing_authority", width: 22 },
    { header: "Issue Date (YYYY-MM-DD)", key: "issue_date", width: 22 },
    { header: "Expiry Date (YYYY-MM-DD)", key: "expiry_date", width: 22 },
    { header: "Verification Status", key: "verification_status", width: 18 },
    { header: "Verified By", key: "verified_by", width: 18 },
    { header: "Version", key: "version_no", width: 10 },
    { header: "Remarks", key: "remarks", width: 28 }
  ];
  styleHeader(dws.getRow(1), "FF0F766E");
  if (mode === "sample") {
    dws.addRow({ reg_no: "MH12AB1234", doc_type: "RC", doc_type_name: "Registration Certificate (RC)", doc_number: "MH12RC2024001", issuing_authority: "RTO Pune", issue_date: "2024-04-15", expiry_date: "2039-04-14", verification_status: "PENDING", version_no: 1, remarks: "Original RC" });
  } else if (Array.isArray(opts.documents)) {
    for (const d of opts.documents) dws.addRow({
      reg_no: safeExcelCell(d.reg_no), doc_type: safeExcelCell(d.doc_type), doc_type_name: safeExcelCell(d.doc_type_name),
      doc_number: safeExcelCell(d.doc_number), issuing_authority: safeExcelCell(d.issuing_authority),
      issue_date: safeExcelCell(d.issue_date), expiry_date: safeExcelCell(d.expiry_date),
      verification_status: safeExcelCell(d.verification_status), verified_by: safeExcelCell(d.verified_by),
      version_no: Number(d.version_no || 1), remarks: safeExcelCell(d.remarks)
    });
  }
  dws.views = [{ state: "frozen", ySplit: 1 }];

  // 4. VEHICLE_EQUIPMENT
  const ews = wb.addWorksheet("VEHICLE_EQUIPMENT");
  ews.columns = [
    { header: "Registration Number *", key: "reg_no", width: 20 },
    { header: "Equipment / Capability *", key: "name", width: 28 },
    { header: "Serial Number", key: "serial_no", width: 20 },
    { header: "Capability Detail", key: "capability", width: 28 },
    { header: "Validity (YYYY-MM-DD)", key: "validity", width: 20 },
    { header: "Remarks", key: "remarks", width: 28 }
  ];
  styleHeader(ews.getRow(1), "FF4338CA");
  if (mode === "sample") {
    ews.addRow({ reg_no: "MH12AB1234", name: "GPS Tracker", serial_no: "GPS-AIS140-8821", capability: "Live tracking + geo-fence", validity: "2028-03-31", remarks: "AIS-140 compliant" });
  } else if (mode === "export" || mode === "incomplete") {
    for (const r of rows) {
      for (const eq of (Array.isArray(r.data?.vehicle_equipment) ? r.data.vehicle_equipment : [])) {
        ews.addRow({
          reg_no: safeExcelCell(r.reg_no),
          name: safeExcelCell(eq.name),
          serial_no: safeExcelCell(eq.serial_no),
          capability: safeExcelCell(eq.capability),
          validity: safeExcelCell(eq.validity),
          remarks: safeExcelCell(eq.remarks)
        });
      }
    }
  }
  ews.views = [{ state: "frozen", ySplit: 1 }];

  // 5. MASTER_LOOKUPS (real supporting master codes, names, parent links & statuses)
  const lws = wb.addWorksheet("MASTER_LOOKUPS");
  lws.columns = [
    { header: "Lookup Target", key: "target", width: 24 },
    { header: "Master Code", key: "master_code", width: 12 },
    { header: "Record ID", key: "id", width: 12 },
    { header: "Record Code", key: "code", width: 18 },
    { header: "Record Name", key: "name", width: 32 },
    { header: "Parent Reference", key: "parent", width: 26 },
    { header: "Status", key: "status", width: 12 }
  ];
  styleHeader(lws.getRow(1), "FF334155");
  const lookupRanges = new Map();
  let lRowCursor = 2;
  for (const target of schema.LOOKUP_TARGETS) {
    const desc = stdDeps.describeLookupTarget(target);
    const recs = lookupCache.get(target) || [];
    const startRow = lRowCursor;
    for (const rec of recs) {
      const parentTxt = rec.meta
        ? (rec.meta.vehicle_category || rec.meta.vehicle_make || rec.meta.vehicle_model || rec.meta.vehicle_type || "")
        : "";
      lws.addRow({
        target,
        master_code: desc.code || "",
        id: safeExcelCell(rec.id),
        code: safeExcelCell(rec.code),
        name: safeExcelCell(rec.name),
        parent: safeExcelCell(parentTxt),
        status: safeExcelCell(rec.status || "ACTIVE")
      });
      lRowCursor++;
    }
    if (lRowCursor > startRow) lookupRanges.set(target, { start: startRow, end: lRowCursor - 1 });
  }
  lws.views = [{ state: "frozen", ySplit: 1 }];

  // Apply Excel dropdowns on VEHICLE_MASTER rows 2..200
  allVCols.forEach((c, idx) => {
    const letter = colLetter(idx + 1);
    if (c.role === "name" && c.field?.lookup && lookupRanges.has(c.field.lookup)) {
      const rng = lookupRanges.get(c.field.lookup);
      const formula = `MASTER_LOOKUPS!$E$${rng.start}:$E$${rng.end}`;
      for (let r = 2; r <= 200; r++) {
        vws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [formula] };
      }
    } else if (c.field?.type === "select" && Array.isArray(c.field.options)) {
      const list = `"${c.field.options.join(",")}"`;
      if (list.length < 240) {
        for (let r = 2; r <= 200; r++) {
          vws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [list] };
        }
      }
    }
  });

  // 6. FIELD_DICTIONARY
  const fws = wb.addWorksheet("FIELD_DICTIONARY");
  fws.columns = [
    { header: "#", key: "num", width: 6 },
    { header: "Section", key: "sec", width: 28 },
    { header: "Field Key", key: "key", width: 28 },
    { header: "Field Label", key: "label", width: 32 },
    { header: "Type", key: "type", width: 14 },
    { header: "Requirement", key: "req", width: 18 },
    { header: "Linked Master", key: "master", width: 16 },
    { header: "Dependencies / Rules", key: "rules", width: 42 }
  ];
  styleHeader(fws.getRow(1), "FF1E293B");
  const secTitle = Object.fromEntries(schema.SECTIONS.map((s) => [s.key, `${s.num}. ${s.title}`]));
  for (const fld of schema.FIELDS) {
    fws.addRow({
      num: fld.num,
      sec: secTitle[fld.section] || fld.section,
      key: fld.key,
      label: fld.label,
      type: fld.type,
      req: fld.system ? "AUTO (System)" : (fld.required ? "MANDATORY" : (fld.key === "owner_id_ref" || fld.key === "contract_ref" ? "CONDITIONAL" : "OPTIONAL")),
      master: fld.masterCode || (fld.lookup || "—"),
      rules: fld.cascadeFrom ? `Depends on: ${fld.cascadeFrom.join(", ")}` : (fld.hint || "—")
    });
  }
  fws.views = [{ state: "frozen", ySplit: 1 }];

  // 7. VALIDATION_RESULTS
  const rws = wb.addWorksheet("VALIDATION_RESULTS");
  rws.columns = [
    { header: "Row #", key: "row", width: 9 },
    { header: "Registration No", key: "reg_no", width: 18 },
    { header: "Severity", key: "severity", width: 12 },
    { header: "Field", key: "field", width: 24 },
    { header: "Entered Value", key: "enteredValue", width: 22 },
    { header: "Master Code", key: "masterCode", width: 14 },
    { header: "Message / Error", key: "description", width: 44 },
    { header: "Correction Instruction", key: "suggestion", width: 40 }
  ];
  styleHeader(rws.getRow(1), mode === "errors" ? "FFB91C1C" : "FF0369A1");
  for (const v of validationResults) {
    rws.addRow({
      row: safeExcelCell(v.row),
      reg_no: safeExcelCell(v.reg_no || ""),
      severity: safeExcelCell(v.severity || "ERROR"),
      field: safeExcelCell(v.field || ""),
      enteredValue: safeExcelCell(v.enteredValue || ""),
      masterCode: safeExcelCell(v.masterCode || ""),
      description: safeExcelCell(v.description || ""),
      suggestion: safeExcelCell(v.suggestion || "")
    });
  }
  rws.views = [{ state: "frozen", ySplit: 1 }];

  return wb;
}

async function parseUploadedWorkbook(base64Str) {
  const raw = String(base64Str || "").replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(raw, "base64");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("VEHICLE_MASTER") || wb.worksheets[0];
  if (!ws) throw new Error("No worksheet found in uploaded Excel file.");

  const cols = getVehicleExcelCols();
  const headerToKey = new Map();
  for (const c of cols) {
    headerToKey.set(c.header.toLowerCase().replace(/\s*\*\s*$/, "").trim(), c.key);
    headerToKey.set(c.key.toLowerCase(), c.key);
  }
  // Support legacy header aliases seamlessly
  headerToKey.set("registration number", "reg_no");
  headerToKey.set("vehicle registration number", "reg_no");
  headerToKey.set("gvw", "gvw_kg");
  headerToKey.set("gross vehicle weight (gvw kg)", "gvw_kg");
  headerToKey.set("unladen weight", "unladen_weight_kg");
  headerToKey.set("payload capacity", "payload_capacity_kg");
  headerToKey.set("home branch name", "current_branch");
  headerToKey.set("current branch name", "current_branch");
  headerToKey.set("current branch code", "current_branch_code");

  const colIndexMap = new Map();
  const foundHeaders = new Set();
  ws.getRow(1).eachCell((cell, colNum) => {
    const h = clean(cell.value, 140).toLowerCase().replace(/\s*\*\s*$/, "").trim();
    foundHeaders.add(h);
    if (headerToKey.has(h)) colIndexMap.set(colNum, headerToKey.get(h));
  });

  const missingHeaders = [];
  if (![...colIndexMap.values()].includes("reg_no")) {
    missingHeaders.push("Registration Number *");
  }
  if (missingHeaders.length) {
    throw new Error(`Missing required header(s): ${missingHeaders.join(", ")}. Download the latest VHC-01 Template.`);
  }

  const vehicles = [];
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
    if (hasAny) vehicles.push({ rowNum: rNum, raw: obj });
  }

  // Optional VEHICLE_DOCUMENTS sheet
  const docs = [];
  const dws = wb.getWorksheet("VEHICLE_DOCUMENTS");
  if (dws) {
    for (let rNum = 2; rNum <= dws.rowCount; rNum++) {
      const r = dws.getRow(rNum);
      const g = (i) => {
        let v = r.getCell(i).value;
        if (v && typeof v === "object") v = v.result ?? v.text ?? "";
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        return clean(v, 220);
      };
      const reg = g(1).toUpperCase();
      const dt = g(2).toUpperCase();
      if (!reg || !dt) continue;
      docs.push({
        reg_no: reg, doc_type: dt, doc_type_name: g(3) || dt, doc_number: g(4),
        issuing_authority: g(5), issue_date: normalizeDate(g(6)), expiry_date: normalizeDate(g(7)),
        verification_status: clean(g(8) || "PENDING", 24).toUpperCase(), remarks: g(11)
      });
    }
  }

  // Optional VEHICLE_EQUIPMENT sheet
  const equipment = [];
  const ews = wb.getWorksheet("VEHICLE_EQUIPMENT");
  if (ews) {
    for (let rNum = 2; rNum <= ews.rowCount; rNum++) {
      const r = ews.getRow(rNum);
      const g = (i) => {
        let v = r.getCell(i).value;
        if (v && typeof v === "object") v = v.result ?? v.text ?? "";
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        return clean(v, 200);
      };
      const reg = g(1).toUpperCase();
      const name = g(2);
      if (!reg || !name) continue;
      equipment.push({ reg_no: reg, name, serial_no: g(3), capability: g(4), validity: normalizeDate(g(5)), remarks: g(6) });
    }
  }

  return { vehicles, docs, equipment };
}

async function evaluateImportRows(pool, cid, parsed, opts = {}) {
  const autoPopulate = opts.autoPopulate !== false;
  const companyName = await getCompanyName(pool, cid);
  const lookupCache = await prewarmLookups(pool, cid, schema.LOOKUP_TARGETS);

  const equipmentByReg = new Map();
  for (const eq of parsed.equipment || []) {
    if (!equipmentByReg.has(eq.reg_no)) equipmentByReg.set(eq.reg_no, []);
    equipmentByReg.get(eq.reg_no).push(eq);
  }

  const allRegs = [...new Set(parsed.vehicles.map((v) => clean(v.raw.reg_no, 40).toUpperCase()).filter(Boolean))];
  const existingMap = new Map();
  if (allRegs.length) {
    try {
      const er = await pool.query(
        `SELECT vehicle_pk, vehicle_code, reg_no, data FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND reg_no = ANY($2::text[])`,
        [cid, allRegs]
      );
      for (const row of er.rows || []) existingMap.set(row.reg_no, row);
    } catch { /* empty */ }
  }

  const seenInFile = new Map();
  const rows = [];
  const allErrors = [];
  let validCount = 0, invalidCount = 0, warningCount = 0, duplicateCount = 0, autoPopCount = 0;

  for (const item of parsed.vehicles) {
    const rawCopy = { ...item.raw };
    const regUpper = clean(rawCopy.reg_no, 40).toUpperCase();
    if (regUpper && equipmentByReg.has(regUpper)) rawCopy.vehicle_equipment = equipmentByReg.get(regUpper);

    // Step 1: resolve lookups & optional verified auto-population
    const lkpPre = await resolveAndValidateLookups(pool, cid, rawCopy, lookupCache, { autoPopulate, strictRefs: true });
    // Step 2: full field/rule sanitization & validation
    const san = sanitizeInput(rawCopy, rawCopy.record_status || "ACTIVE", { includeOptionalWarnings: true });
    san.data.company_name = companyName;

    const allRowErrs = [...san.fieldErrors.filter((e) => e.severity === "ERROR"), ...lkpPre.fieldErrors];
    const allRowWarns = san.fieldErrors.filter((e) => e.severity === "WARNING");

    const dupDb = regUpper && existingMap.has(regUpper);
    const dupFile = regUpper && seenInFile.has(regUpper);
    if (regUpper && !seenInFile.has(regUpper)) seenInFile.set(regUpper, item.rowNum);

    const isDuplicate = Boolean(dupDb || dupFile);
    if (isDuplicate) duplicateCount++;

    const autoFields = [...new Set([...san.autoPopulatedFields, ...lkpPre.autoApplied])];
    if (autoFields.length) autoPopCount++;

    let status = "VALID";
    if (allRowErrs.length) {
      status = "INVALID";
      invalidCount++;
    } else if (allRowWarns.length) {
      status = "WARNING";
      validCount++;
      warningCount++;
    } else {
      validCount++;
    }

    const comp = schema.evaluateCompletion(san.data, { fieldErrorMap: san.fieldErrorMap });
    for (const fe of [...allRowErrs, ...allRowWarns]) {
      allErrors.push({ row: item.rowNum, reg_no: regUpper, ...fe });
    }

    rows.push({
      rowNum: item.rowNum,
      reg_no: regUpper,
      status,
      isDuplicate,
      dupType: dupFile ? "IN_FILE" : (dupDb ? "EXISTING_DB" : ""),
      existingPk: dupDb ? Number(existingMap.get(regUpper).vehicle_pk) : null,
      existingCode: dupDb ? existingMap.get(regUpper).vehicle_code : "",
      category: san.category_name,
      make: san.make_name,
      model: clean(san.data.vehicle_model, 120),
      branch: san.branch_name,
      ownership: san.ownership_name,
      record_status: san.status,
      completionPct: comp.pct,
      autoPopulatedFields: autoFields,
      errorCount: allRowErrs.length,
      warningCount: allRowWarns.length,
      errors: allRowErrs,
      warnings: allRowWarns,
      raw: san.data,
      sanitized: san
    });
  }

  return {
    rows,
    allErrors,
    counts: {
      total: rows.length,
      valid: validCount,
      invalid: invalidCount,
      warnings: warningCount,
      duplicates: duplicateCount,
      autoPopulated: autoPopCount
    }
  };
}

async function fetchDocsMap(pool, cid, vehiclePks) {
  const map = new Map();
  if (!vehiclePks.length) return map;
  try {
    const r = await pool.query(
      `SELECT doc_id, vehicle_pk, doc_type, doc_type_name, doc_number, issuing_authority, issue_date, expiry_date,
              file_name, file_mime, file_size, (file_base64 IS NOT NULL AND file_base64 <> '') AS has_file,
              verification_status, verified_by, verified_date, remarks, version_no, previous_doc_id, is_latest,
              created_by_label, created_at
       FROM public.erp_vehicle_documents
       WHERE company_id=$1 AND vehicle_pk = ANY($2::bigint[])
       ORDER BY version_no DESC, doc_id DESC`,
      [cid, vehiclePks]
    );
    for (const d of r.rows || []) {
      const pk = Number(d.vehicle_pk);
      if (!map.has(pk)) map.set(pk, []);
      map.get(pk).push(serializeDoc(d, false));
    }
  } catch (err) {
    console.warn("VM2 DOCS MAP WARNING:", err?.message || err);
  }
  return map;
}

async function checkVehicleDependencies(pool, cid, vehiclePk, regNo) {
  const deps = [];
  const docRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM public.erp_vehicle_documents WHERE company_id=$1 AND vehicle_pk=$2`,
    [cid, vehiclePk]
  ).catch(() => ({ rows: [{ cnt: 0 }] }));
  if (docRes.rows?.[0]?.cnt > 0) deps.push(`${docRes.rows[0].cnt} linked document(s)`);

  if (regNo) {
    const compRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM public.erp_vehicle_compliance WHERE company_id=$1 AND UPPER(reg_no)=UPPER($2)`,
      [cid, regNo]
    ).catch(() => ({ rows: [{ cnt: 0 }] }));
    if (compRes.rows?.[0]?.cnt > 0) deps.push(`${compRes.rows[0].cnt} compliance record(s)`);

    const tripRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM public.erp_trips WHERE company_id=$1 AND UPPER(vehicle_no)=UPPER($2)`,
      [cid, regNo]
    ).catch(() => ({ rows: [{ cnt: 0 }] }));
    if (tripRes.rows?.[0]?.cnt > 0) deps.push(`${tripRes.rows[0].cnt} trip record(s)`);
  }
  return deps;
}

async function sendWbResponse(res, wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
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
  const seg2 = parts[2] || "";
  const seg3 = parts[3] || "";
  const seg4 = parts[4] || "";

  try {
    await ensureSchema(pool);

    // Company metadata (for auto-filling Company field)
    if (req.method === "GET" && seg0 === "meta") {
      const companyName = await getCompanyName(pool, cid);
      return sendJson(res, 200, {
        success: true,
        company_id: cid,
        company_name: companyName,
        can_delete: canDeleteVehicle(user)
      });
    }

    // Company-wide Document Alerts Summary
    if (req.method === "GET" && seg0 === "alerts" && seg1 === "documents") {
      const r = await pool.query(
        `SELECT vehicle_pk, doc_type, doc_type_name, expiry_date, verification_status, is_latest
         FROM public.erp_vehicle_documents
         WHERE company_id=$1 AND is_latest=TRUE`,
        [cid]
      );
      const todayIso = new Date().toISOString().slice(0, 10);
      const soonIso = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      let expired = 0, expiringSoon = 0, pendingVerify = 0;
      for (const d of r.rows || []) {
        const exp = d.expiry_date ? normalizeDate(d.expiry_date) : "";
        if (exp && exp < todayIso) expired++;
        else if (exp && exp <= soonIso) expiringSoon++;
        if (d.verification_status !== "VERIFIED") pendingVerify++;
      }
      return sendJson(res, 200, { success: true, expired, expiringSoon, pendingVerify, totalLatestDocs: r.rowCount || 0 });
    }

    if (req.method === "GET" && seg0 === "import-history") {
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2_imports WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100`,
        [cid]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }

    // 7-Sheet Excel Template
    if (req.method === "GET" && seg0 === "excel" && seg1 === "template") {
      const mode = clean(sp.get("mode"), 16).toLowerCase() === "sample" ? "sample" : "blank";
      const filename = `VHC-01_Vehicle_Master_${mode === "sample" ? "Sample" : "Blank"}_Template.xlsx`;
      const cacheKey = `vm2-7sheet-tpl:${cid}:${mode}`;
      const cached = excelCache.get(cacheKey);
      if (cached) return excelCache.send(res, cached, filename);
      const wb = await build7SheetWorkbook(pool, cid, { mode });
      const buf = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
      return excelCache.send(res, buf, filename);
    }

    // 7-Sheet Excel Export (all | active | inactive | filtered | selected | incomplete)
    if ((req.method === "GET" || req.method === "POST") && seg0 === "excel" && seg1 === "export") {
      const body = req.method === "POST" ? await readBody(req, 1024 * 1024) : {};
      const scope = clean(body.scope || sp.get("scope"), 20).toLowerCase() || "all";
      const q = clean(body.q || sp.get("q"), 120);
      const st = clean(body.status || sp.get("status"), 16).toUpperCase();
      const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : [];
      const companyName = await getCompanyName(pool, cid);

      let effQ = scope === "filtered" ? q : "";
      let effSt = scope === "active" ? "ACTIVE" : (scope === "inactive" ? "INACTIVE" : (scope === "filtered" ? st : ""));
      let r;
      if (scope === "selected" && ids.length) {
        r = await pool.query(`SELECT * FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[]) ORDER BY vehicle_code ASC`, [cid, ids]);
      } else {
        r = await pool.query(
          `SELECT * FROM public.erp_vehicle_master_v2
           WHERE company_id=$1
             AND ($2='' OR status=$2)
             AND ($3='' OR vehicle_code ILIKE '%'||$3||'%' OR reg_no ILIKE '%'||$3||'%' OR display_name ILIKE '%'||$3||'%' OR make_name ILIKE '%'||$3||'%' OR category_name ILIKE '%'||$3||'%')
           ORDER BY updated_at DESC, vehicle_code ASC LIMIT 5000`,
          [cid, effSt, effQ]
        );
      }
      const pks = (r.rows || []).map((x) => Number(x.vehicle_pk));
      const docsMap = await fetchDocsMap(pool, cid, pks);
      let list = (r.rows || []).map((row) => serialize(row, companyName, docsMap.get(Number(row.vehicle_pk)) || []));
      if (scope === "incomplete") {
        list = list.filter((item) => item.completion.pct < 100 || item.completion.mandatoryMissing > 0 || item.completion.optionalMissing > 0);
      }
      const regByPk = new Map(list.map((x) => [x.vehicle_pk, x.reg_no]));
      const allDocs = [];
      docsMap.forEach((ds, pk) => {
        if (!regByPk.has(pk)) return;
        for (const d of ds) if (d.is_latest) allDocs.push({ ...d, reg_no: regByPk.get(pk) });
      });
      const wb = await build7SheetWorkbook(pool, cid, {
        mode: scope === "incomplete" ? "incomplete" : "export",
        rows: list,
        documents: allDocs
      });
      return await sendWbResponse(res, wb, `VHC-01_Vehicles_${scope}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    }

    // 7-Sheet Error Report
    if (req.method === "POST" && seg0 === "excel" && seg1 === "error-report") {
      const body = await readBody(req, 4 * 1024 * 1024);
      const wb = await build7SheetWorkbook(pool, cid, {
        mode: "errors",
        validationResults: Array.isArray(body.errors) ? body.errors : []
      });
      return await sendWbResponse(res, wb, `VHC-01_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx`);
    }

    // Import Workflow: Upload/Validate/Auto-Populate/Preview/Commit
    if (req.method === "POST" && seg0 === "excel" && seg1 === "import") {
      const body = await readBody(req, 12 * 1024 * 1024);
      const mode = clean(body.mode, 20).toLowerCase() || "preview"; // "preview" | "validate" | "autopopulate" | "commit"
      const conflictMode = clean(body.conflictMode, 16).toLowerCase() === "update" ? "update" : "skip";
      const autoPopulate = body.autoPopulate !== false;
      const allowOptionalWarnings = body.allowOptionalWarnings !== false;
      const selectedRowsSet = Array.isArray(body.selectedRowNums) && body.selectedRowNums.length
        ? new Set(body.selectedRowNums.map(Number))
        : null;

      let parsed;
      if (body.fileBase64) {
        try {
          parsed = await parseUploadedWorkbook(body.fileBase64);
        } catch (parseErr) {
          return sendJson(res, 400, { success: false, error: parseErr?.message || "Invalid Excel file." });
        }
      } else if (Array.isArray(body.rows)) {
        parsed = {
          vehicles: body.rows.map((r, i) => ({ rowNum: Number(r.rowNum || i + 2), raw: r.raw || r })),
          docs: Array.isArray(body.docs) ? body.docs : [],
          equipment: Array.isArray(body.equipment) ? body.equipment : []
        };
      } else {
        return sendJson(res, 400, { success: false, error: "Upload an .xlsx file or provide preview rows." });
      }

      const evaluated = await evaluateImportRows(pool, cid, parsed, { autoPopulate });

      if (mode !== "commit") {
        return sendJson(res, 200, {
          success: true,
          mode,
          counts: evaluated.counts,
          totalRows: evaluated.counts.total,
          validCount: evaluated.counts.valid,
          invalidCount: evaluated.counts.invalid,
          warningCount: evaluated.counts.warnings,
          duplicateCount: evaluated.counts.duplicates,
          autoPopulatedCount: evaluated.counts.autoPopulated,
          errorCount: evaluated.allErrors.filter((e) => e.severity === "ERROR").length,
          previewRows: evaluated.rows.map((r) => ({
            rowNum: r.rowNum,
            reg_no: r.reg_no,
            status: r.status,
            isDuplicate: r.isDuplicate,
            dupType: r.dupType,
            existingCode: r.existingCode,
            category: r.category,
            make: r.make,
            model: r.model,
            branch: r.branch,
            ownership: r.ownership,
            record_status: r.record_status,
            completionPct: r.completionPct,
            autoPopulatedFields: r.autoPopulatedFields,
            errorCount: r.errorCount,
            warningCount: r.warningCount,
            errors: r.errors,
            warnings: r.warnings,
            raw: r.raw
          })),
          docsCount: parsed.docs.length,
          equipmentCount: parsed.equipment.length,
          errors: evaluated.allErrors
        });
      }

      // Server-side Revalidation + Safe Transactional Commit
      const eligible = evaluated.rows.filter((r) => {
        if (selectedRowsSet && !selectedRowsSet.has(r.rowNum)) return false;
        if (r.status === "INVALID") return false;
        if (r.status === "WARNING" && !allowOptionalWarnings) return false;
        return true;
      });

      if (!eligible.length) {
        return sendJson(res, 400, {
          success: false,
          error: "No valid eligible rows selected to import. Fix blocked errors first.",
          counts: evaluated.counts,
          errors: evaluated.allErrors
        });
      }

      let inserted = 0, updated = 0, skipped = 0, docsImported = 0;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '90000'");

        const uniqueRegs = [...new Set(eligible.map((item) => item.reg_no).filter(Boolean))];
        const existingMap = new Map();
        if (uniqueRegs.length) {
          const er = await client.query(
            `SELECT vehicle_pk, vehicle_code, reg_no, data FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND reg_no = ANY($2::text[])`,
            [cid, uniqueRegs]
          );
          for (const row of er.rows || []) existingMap.set(row.reg_no, row);
        }

        // Reserve auto codes atomically
        const needNewCodes = new Set();
        for (const item of eligible) {
          if (!existingMap.has(item.reg_no)) needNewCodes.add(item.reg_no);
        }
        let nextSeq = 0;
        if (needNewCodes.size > 0) {
          const seqRes = await client.query(
            `INSERT INTO public.erp_vehicle_master_v2_seq (company_id, last_no)
             VALUES ($1, $2)
             ON CONFLICT (company_id)
             DO UPDATE SET last_no = public.erp_vehicle_master_v2_seq.last_no + $2
             RETURNING last_no`,
            [cid, needNewCodes.size]
          );
          const endNo = Number(seqRes.rows?.[0]?.last_no || needNewCodes.size);
          nextSeq = endNo - needNewCodes.size + 1;
        }

        const seenInserted = new Map();
        for (const item of eligible) {
          const p = item.sanitized;
          const existing = existingMap.get(item.reg_no);
          if (existing) {
            if (conflictMode === "update") {
              const merged = Object.assign({}, existing.data || {}, p.data, { vehicle_id: existing.vehicle_code, vehicle_code: existing.vehicle_code });
              await client.query(
                `UPDATE public.erp_vehicle_master_v2
                 SET display_name=$3, category_name=$4, make_name=$5, ownership_name=$6, branch_name=$7,
                     status=$8, data=$9::jsonb, remarks=$10, updated_by=$11, updated_by_label=$12, updated_at=NOW()
                 WHERE company_id=$1 AND vehicle_pk=$2`,
                [cid, existing.vehicle_pk, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(merged), p.remarks, actorId, actorName]
              );
              await logAudit(client, cid, existing.vehicle_pk, existing.vehicle_code, item.reg_no, "EXCEL_IMPORT_UPDATE", `Updated via Excel import (${clean(body.fileName, 120)})`, {}, actorName);
              updated++;
            } else {
              skipped++;
            }
          } else if (seenInserted.has(item.reg_no)) {
            skipped++;
          } else {
            const code = `VEH-${String(nextSeq++).padStart(4, "0")}`;
            p.data.vehicle_id = code;
            p.data.vehicle_code = code;
            const ins = await client.query(
              `INSERT INTO public.erp_vehicle_master_v2
                (company_id, vehicle_code, reg_no, display_name, category_name, make_name, ownership_name, branch_name, status, data, remarks, created_by, created_by_label, updated_by, updated_by_label)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$12,$13)
               RETURNING vehicle_pk`,
              [cid, code, p.reg_no, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(p.data), p.remarks, actorId, actorName]
            );
            const pk = Number(ins.rows?.[0]?.vehicle_pk);
            seenInserted.set(item.reg_no, pk);
            existingMap.set(item.reg_no, { vehicle_pk: pk, vehicle_code: code, reg_no: item.reg_no, data: p.data });
            await logAudit(client, cid, pk, code, item.reg_no, "EXCEL_IMPORT_CREATE", `Created via Excel import (${clean(body.fileName, 120)})`, {}, actorName);
            inserted++;
          }
        }

        // Import optional VEHICLE_DOCUMENTS rows for matched vehicles
        for (const doc of parsed.docs || []) {
          const targetV = existingMap.get(doc.reg_no);
          if (!targetV) continue;
          await client.query(
            `INSERT INTO public.erp_vehicle_documents
              (company_id, vehicle_pk, doc_type, doc_type_name, doc_number, issuing_authority, issue_date, expiry_date, verification_status, remarks, version_no, is_latest, created_by_label)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,TRUE,$11)`,
            [cid, targetV.vehicle_pk, doc.doc_type, doc.doc_type_name, doc.doc_number, doc.issuing_authority, doc.issue_date || null, doc.expiry_date || null, ["PENDING", "VERIFIED", "REJECTED"].includes(doc.verification_status) ? doc.verification_status : "PENDING", doc.remarks, actorName]
          );
          docsImported++;
        }

        await client.query(
          `INSERT INTO public.erp_vehicle_master_v2_imports (company_id, file_name, import_mode, total_rows, inserted_count, updated_count, skipped_count, error_count, error_details, imported_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
          [cid, clean(body.fileName || "upload.xlsx", 200), conflictMode, evaluated.counts.total, inserted, updated, skipped, evaluated.counts.invalid, JSON.stringify(evaluated.allErrors.slice(0, 120)), actorName]
        );
        await client.query("COMMIT");
      } catch (txErr) {
        await client.query("ROLLBACK").catch(() => {});
        const code = String(txErr?.code || "");
        if (code === "57014" || code === "55P03" || /timeout/i.test(String(txErr?.message || ""))) {
          return sendJson(res, 503, { success: false, error: "Import timed out due to database lock. No partial data was saved. Please retry." });
        }
        if (code === "23505" || code === "22P02" || code === "23514") {
          return sendJson(res, 400, { success: false, error: txErr?.detail || txErr?.message || "Invalid or duplicate vehicle record." });
        }
        console.error("VM2 COMMIT ERROR:", txErr?.message || txErr);
        return sendJson(res, 500, { success: false, error: "Vehicle Master Excel commit failed. Rolled back safely." });
      } finally {
        client.release();
      }
      return sendJson(res, 200, {
        success: true,
        totalRows: evaluated.counts.total,
        inserted,
        updated,
        skipped,
        docsImported,
        counts: evaluated.counts,
        errorCount: evaluated.counts.invalid,
        errors: evaluated.allErrors
      });
    }

    // List Vehicles (with search, filters, sorting, completion & doc readiness!)
    if (req.method === "GET" && seg0 === "records" && !seg1) {
      const q = clean(sp.get("q"), 120);
      const st = clean(sp.get("status"), 16).toUpperCase();
      const cat = clean(sp.get("category"), 120);
      const own = clean(sp.get("ownership"), 120);
      const brn = clean(sp.get("branch"), 140);
      const sortBy = clean(sp.get("sort"), 24);
      const sortDir = clean(sp.get("dir"), 4).toLowerCase() === "asc" ? "ASC" : "DESC";
      const orderCol = sortBy === "reg_no" ? "reg_no"
        : sortBy === "code" ? "vehicle_code"
        : sortBy === "category" ? "category_name"
        : sortBy === "make" ? "make_name"
        : sortBy === "status" ? "status"
        : "updated_at";
      const companyName = await getCompanyName(pool, cid);
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2
         WHERE company_id=$1
           AND ($2='' OR status=$2)
           AND ($3='' OR category_name ILIKE '%'||$3||'%')
           AND ($4='' OR ownership_name ILIKE '%'||$4||'%')
           AND ($5='' OR branch_name ILIKE '%'||$5||'%')
           AND ($6='' OR vehicle_code ILIKE '%'||$6||'%' OR reg_no ILIKE '%'||$6||'%' OR display_name ILIKE '%'||$6||'%' OR make_name ILIKE '%'||$6||'%' OR data::text ILIKE '%'||$6||'%')
         ORDER BY ${orderCol} ${sortDir}, vehicle_code ASC LIMIT 1000`,
        [cid, schema.STATUS_OPTIONS.includes(st) ? st : "", cat, own, brn, q]
      );
      const pks = (r.rows || []).map((x) => Number(x.vehicle_pk));
      const docsMap = await fetchDocsMap(pool, cid, pks);
      return sendJson(res, 200, {
        success: true,
        company_name: companyName,
        can_delete: canDeleteVehicle(user),
        rows: (r.rows || []).map((row) => serialize(row, companyName, docsMap.get(Number(row.vehicle_pk)) || []))
      });
    }

    // Single Vehicle Audit History
    if (req.method === "GET" && seg0 === "records" && /^\d+$/.test(seg1) && seg2 === "audit") {
      const r = await pool.query(
        `SELECT audit_id, action, summary, details, actor_label, created_at
         FROM public.erp_vehicle_master_v2_audit
         WHERE company_id=$1 AND vehicle_pk=$2
         ORDER BY created_at DESC LIMIT 150`,
        [cid, Number(seg1)]
      );
      return sendJson(res, 200, {
        success: true,
        rows: (r.rows || []).map((a) => ({
          audit_id: Number(a.audit_id),
          action: a.action,
          summary: a.summary,
          details: a.details || {},
          actor_label: a.actor_label,
          created_at: a.created_at ? new Date(a.created_at).toISOString().slice(0, 16).replace("T", " ") : ""
        }))
      });
    }

    // Document Attachment Register — List / Upload / Renew / Verify / Download
    if (seg0 === "records" && /^\d+$/.test(seg1) && seg2 === "documents") {
      const vpk = Number(seg1);
      const vr = await pool.query(`SELECT vehicle_pk, vehicle_code, reg_no, data FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, vpk]);
      if (!vr.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      const vehicle = vr.rows[0];

      if (req.method === "GET" && !seg3) {
        const docsMap = await fetchDocsMap(pool, cid, [vpk]);
        const docs = docsMap.get(vpk) || [];
        const comp = schema.evaluateCompletion(vehicle.data || {}, { documents: docs });
        return sendJson(res, 200, {
          success: true,
          documents: docs,
          readiness: comp.documentReadiness,
          requiredTypes: schema.REQUIRED_DOC_TYPES
        });
      }

      if (req.method === "GET" && /^\d+$/.test(seg3) && seg4 === "download") {
        const dr = await pool.query(
          `SELECT file_name, file_mime, file_base64 FROM public.erp_vehicle_documents WHERE company_id=$1 AND vehicle_pk=$2 AND doc_id=$3`,
          [cid, vpk, Number(seg3)]
        );
        if (!dr.rows?.length || !dr.rows[0].file_base64) return deny(res, 404, "ATTACHMENT FILE NOT FOUND");
        const doc = dr.rows[0];
        const raw = String(doc.file_base64).replace(/^data:[^;]+;base64,/, "");
        const buf = Buffer.from(raw, "base64");
        const safeName = clean(doc.file_name || "document", 180).replace(/["\r\n]/g, "_");
        res.writeHead(200, {
          "Content-Type": doc.file_mime || "application/octet-stream",
          "Content-Disposition": `${sp.get("inline") === "1" ? "inline" : "attachment"}; filename="${safeName}"`,
          "Cache-Control": "no-store"
        });
        return res.end(buf);
      }

      if (req.method === "POST" && !seg3) {
        const body = await readBody(req, 6 * 1024 * 1024);
        const docType = clean(body.doc_type, 40).toUpperCase();
        if (!docType) return sendJson(res, 400, { success: false, error: "Document Type is required." });
        const docTypeName = clean(body.doc_type_name || docType, 120);
        const fileB64 = body.file_base64 ? String(body.file_base64) : "";
        if (fileB64.length > MAX_DOC_B64) return sendJson(res, 400, { success: false, error: "Attachment exceeds 3 MB limit." });
        const prevId = Number(body.previous_doc_id || 0) || null;
        let versionNo = 1;
        const client = await pool.connect();
        let insertedDoc;
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL lock_timeout = '5000'");
          if (prevId) {
            const pr = await client.query(
              `SELECT doc_id, version_no FROM public.erp_vehicle_documents WHERE company_id=$1 AND vehicle_pk=$2 AND doc_id=$3`,
              [cid, vpk, prevId]
            );
            if (pr.rows?.length) {
              versionNo = Number(pr.rows[0].version_no || 1) + 1;
              await client.query(
                `UPDATE public.erp_vehicle_documents SET is_latest=FALSE, updated_at=NOW() WHERE company_id=$1 AND vehicle_pk=$2 AND doc_type=$3 AND is_latest=TRUE`,
                [cid, vpk, docType]
              );
            }
          }
          const ir = await client.query(
            `INSERT INTO public.erp_vehicle_documents
              (company_id, vehicle_pk, doc_type, doc_type_name, doc_number, issuing_authority, issue_date, expiry_date,
               file_name, file_mime, file_size, file_base64, verification_status, remarks, version_no, previous_doc_id, is_latest, created_by_label)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'PENDING',$13,$14,$15,TRUE,$16)
             RETURNING doc_id, vehicle_pk, doc_type, doc_type_name, doc_number, issuing_authority, issue_date, expiry_date,
                       file_name, file_mime, file_size, (file_base64 IS NOT NULL AND file_base64 <> '') AS has_file,
                       verification_status, verified_by, verified_date, remarks, version_no, previous_doc_id, is_latest, created_by_label, created_at`,
            [
              cid, vpk, docType, docTypeName,
              clean(body.doc_number, 120),
              clean(body.issuing_authority, 160),
              normalizeDate(body.issue_date) || null,
              normalizeDate(body.expiry_date) || null,
              clean(body.file_name, 220),
              clean(body.file_mime, 120),
              Number(body.file_size || 0) || 0,
              fileB64 || null,
              clean(body.remarks, 500),
              versionNo,
              prevId,
              actorName
            ]
          );
          insertedDoc = serializeDoc(ir.rows[0], false);
          await logAudit(client, cid, vpk, vehicle.vehicle_code, vehicle.reg_no, prevId ? "DOC_RENEW" : "DOC_UPLOAD", `${prevId ? "Renewed" : "Uploaded"} ${docTypeName} (v${versionNo})`, { doc_id: insertedDoc.doc_id, doc_type: docType }, actorName);
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          client.release();
        }
        return sendJson(res, 201, { success: true, document: insertedDoc });
      }

      if (req.method === "PUT" && /^\d+$/.test(seg3) && seg4 === "verify") {
        const docId = Number(seg3);
        const body = await readBody(req, 64 * 1024);
        const vStatus = ["VERIFIED", "REJECTED", "PENDING"].includes(clean(body.verification_status, 24).toUpperCase())
          ? clean(body.verification_status, 24).toUpperCase()
          : "VERIFIED";
        const ur = await pool.query(
          `UPDATE public.erp_vehicle_documents
           SET verification_status=$4, verified_by=$5, verified_date=NOW(), remarks=COALESCE(NULLIF($6,''), remarks), updated_at=NOW()
           WHERE company_id=$1 AND vehicle_pk=$2 AND doc_id=$3
           RETURNING doc_id, vehicle_pk, doc_type, doc_type_name, doc_number, issuing_authority, issue_date, expiry_date,
                     file_name, file_mime, file_size, (file_base64 IS NOT NULL AND file_base64 <> '') AS has_file,
                     verification_status, verified_by, verified_date, remarks, version_no, previous_doc_id, is_latest, created_by_label, created_at`,
          [cid, vpk, docId, vStatus, actorName, clean(body.remarks, 500)]
        );
        if (!ur.rows?.length) return deny(res, 404, "DOCUMENT NOT FOUND");
        await logAudit(pool, cid, vpk, vehicle.vehicle_code, vehicle.reg_no, "DOC_VERIFY", `Marked ${ur.rows[0].doc_type_name} v${ur.rows[0].version_no} as ${vStatus}`, { doc_id: docId }, actorName);
        return sendJson(res, 200, { success: true, document: serializeDoc(ur.rows[0], false) });
      }
    }

    // Single Vehicle Read
    if (req.method === "GET" && seg0 === "records" && /^\d+$/.test(seg1) && !seg2) {
      const vpk = Number(seg1);
      const companyName = await getCompanyName(pool, cid);
      const r = await pool.query(`SELECT * FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, vpk]);
      if (!r.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      const docsMap = await fetchDocsMap(pool, cid, [vpk]);
      return sendJson(res, 200, { success: true, record: serialize(r.rows[0], companyName, docsMap.get(vpk) || []) });
    }

    // Permission + Confirmation + Dependency-Guarded Bulk Delete
    if (req.method === "POST" && seg0 === "bulk-delete") {
      if (!canDeleteVehicle(user)) return deny(res, 403, "DELETE PERMISSION REQUIRED: Only Administrators can delete Vehicle Master records.");
      const body = await readBody(req, 512 * 1024);
      if (body.confirm !== true) return sendJson(res, 400, { success: false, error: "Explicit delete confirmation required." });
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
      if (!ids.length) return deny(res, 400, "Select at least one vehicle to delete");
      const vr = await pool.query(`SELECT vehicle_pk, vehicle_code, reg_no FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[])`, [cid, ids]);
      const blocked = [];
      const deletable = [];
      for (const v of vr.rows || []) {
        const deps = await checkVehicleDependencies(pool, cid, Number(v.vehicle_pk), v.reg_no);
        if (deps.length) blocked.push(`${v.reg_no} (${deps.join(", ")})`);
        else deletable.push(v);
      }
      if (!deletable.length) {
        return sendJson(res, 409, { success: false, error: `Cannot delete referenced vehicle(s): ${blocked.join("; ")}. Set Lifecycle Status to INACTIVE/RETIRED instead.` });
      }
      const delIds = deletable.map((v) => Number(v.vehicle_pk));
      await pool.query(`DELETE FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[])`, [cid, delIds]);
      for (const v of deletable) {
        await logAudit(pool, cid, Number(v.vehicle_pk), v.vehicle_code, v.reg_no, "DELETE", `Deleted vehicle ${v.reg_no}`, {}, actorName);
      }
      return sendJson(res, 200, { success: true, deleted: delIds.length, blocked });
    }

    if (req.method === "POST" && seg0 === "bulk-status") {
      const body = await readBody(req, 512 * 1024);
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
      const st = clean(body.status, 16).toUpperCase();
      if (!ids.length) return deny(res, 400, "Select at least one vehicle");
      if (!schema.STATUS_OPTIONS.includes(st)) return deny(res, 400, "Invalid lifecycle status");
      const r = await pool.query(
        `UPDATE public.erp_vehicle_master_v2 SET status=$3, updated_by=$4, updated_by_label=$5, updated_at=NOW()
         WHERE company_id=$1 AND vehicle_pk=ANY($2::bigint[]) RETURNING vehicle_pk, vehicle_code, reg_no`,
        [cid, ids, st, actorId, actorName]
      );
      for (const v of r.rows || []) {
        await logAudit(pool, cid, Number(v.vehicle_pk), v.vehicle_code, v.reg_no, "STATUS", `Lifecycle status changed to ${st}`, { status: st }, actorName);
      }
      return sendJson(res, 200, { success: true, updated: r.rowCount || 0, status: st });
    }

    // Create Vehicle
    if (req.method === "POST" && seg0 === "records" && !seg1) {
      const body = await readBody(req, 2 * 1024 * 1024);
      const companyName = await getCompanyName(pool, cid);
      const draftSave = String(body.status || "").toUpperCase() === "DRAFT";
      const lookupCache = await prewarmLookups(pool, cid, schema.LOOKUP_TARGETS);
      const incoming = { ...(body.data || {}) };
      const lkpPre = await resolveAndValidateLookups(pool, cid, incoming, lookupCache, { autoPopulate: true, strictRefs: false });
      const p = sanitizeInput(incoming, body.status, { allowDraft: draftSave });
      p.data.company_name = companyName;
      const allErrs = [...p.errors, ...lkpPre.errors];
      if (allErrs.length) return sendJson(res, 400, { success: false, error: allErrs[0], errors: allErrs, fieldErrors: [...p.fieldErrors, ...lkpPre.fieldErrors] });

      const code = await nextVehicleCode(pool, cid);
      p.data.vehicle_id = code;
      p.data.vehicle_code = code;
      const r = await pool.query(
        `INSERT INTO public.erp_vehicle_master_v2
          (company_id, vehicle_code, reg_no, display_name, category_name, make_name, ownership_name, branch_name, status, data, remarks, created_by, created_by_label, updated_by, updated_by_label)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$12,$13) RETURNING *`,
        [cid, code, p.reg_no, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(p.data), p.remarks, actorId, actorName]
      );
      const created = r.rows[0];
      await logAudit(pool, cid, Number(created.vehicle_pk), code, p.reg_no, "CREATE", `Created vehicle ${p.reg_no} (${p.status})`, {}, actorName);
      return sendJson(res, 201, { success: true, record: serialize(created, companyName, []) });
    }

    // Update Vehicle (merges existing JSONB so legacy linked fields stay preserved!)
    if (req.method === "PUT" && seg0 === "records" && /^\d+$/.test(seg1)) {
      const id = Number(seg1);
      const existingRes = await pool.query(`SELECT * FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, id]);
      if (!existingRes.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      const existing = existingRes.rows[0];
      const companyName = await getCompanyName(pool, cid);

      const body = await readBody(req, 2 * 1024 * 1024);
      const draftSave = String(body.status || "").toUpperCase() === "DRAFT";
      const lookupCache = await prewarmLookups(pool, cid, schema.LOOKUP_TARGETS);
      const incoming = Object.assign({}, existing.data || {}, body.data || {});
      const lkpPre = await resolveAndValidateLookups(pool, cid, incoming, lookupCache, { autoPopulate: true, strictRefs: false });
      const p = sanitizeInput(incoming, body.status, { allowDraft: draftSave });
      const merged = Object.assign({}, existing.data || {}, p.data, {
        vehicle_id: existing.vehicle_code,
        vehicle_code: existing.vehicle_code,
        company_name: companyName
      });
      const allErrs = [...p.errors, ...lkpPre.errors];
      if (allErrs.length) return sendJson(res, 400, { success: false, error: allErrs[0], errors: allErrs, fieldErrors: [...p.fieldErrors, ...lkpPre.fieldErrors] });

      const r = await pool.query(
        `UPDATE public.erp_vehicle_master_v2
         SET reg_no=$3, display_name=$4, category_name=$5, make_name=$6, ownership_name=$7, branch_name=$8,
             status=$9, data=$10::jsonb, remarks=$11, updated_by=$12, updated_by_label=$13, updated_at=NOW()
         WHERE company_id=$1 AND vehicle_pk=$2 RETURNING *`,
        [cid, id, p.reg_no, p.display_name, p.category_name, p.make_name, p.ownership_name, p.branch_name, p.status, JSON.stringify(merged), p.remarks, actorId, actorName]
      );
      const docsMap = await fetchDocsMap(pool, cid, [id]);
      await logAudit(pool, cid, id, existing.vehicle_code, p.reg_no, "UPDATE", `Updated vehicle ${p.reg_no} (${p.status})`, {}, actorName);
      return sendJson(res, 200, { success: true, record: serialize(r.rows[0], companyName, docsMap.get(id) || []) });
    }

    // Single Delete with permission + confirmation + dependency check
    if (req.method === "DELETE" && seg0 === "records" && /^\d+$/.test(seg1)) {
      if (!canDeleteVehicle(user)) return deny(res, 403, "DELETE PERMISSION REQUIRED: Only Administrators can delete Vehicle Master records.");
      const confirm = sp.get("confirm") === "1" || sp.get("confirm") === "true";
      if (!confirm) return sendJson(res, 400, { success: false, error: "Explicit confirmation required before deleting a vehicle." });
      const id = Number(seg1);
      const vr = await pool.query(`SELECT vehicle_pk, vehicle_code, reg_no FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, id]);
      if (!vr.rows?.length) return deny(res, 404, "VEHICLE NOT FOUND");
      const v = vr.rows[0];
      const deps = await checkVehicleDependencies(pool, cid, id, v.reg_no);
      if (deps.length) {
        await logAudit(pool, cid, id, v.vehicle_code, v.reg_no, "DELETE_BLOCKED", `Delete blocked: referenced by ${deps.join(", ")}`, { deps }, actorName);
        return sendJson(res, 409, { success: false, error: `Cannot delete ${v.reg_no}: referenced by ${deps.join(", ")}. Change Lifecycle Status to INACTIVE or RETIRED instead.` });
      }
      await pool.query(`DELETE FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`, [cid, id]);
      await logAudit(pool, cid, id, v.vehicle_code, v.reg_no, "DELETE", `Deleted vehicle ${v.reg_no}`, {}, actorName);
      return sendJson(res, 200, { success: true, deleted: 1 });
    }

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    if (err && err.code === "23505") return deny(res, 409, "VEHICLE REGISTRATION NUMBER OR CODE ALREADY EXISTS");
    console.error("VEHICLE MASTER V2 API ERROR:", err?.message || err);
    return deny(res, err?.statusCode || 500, err?.statusCode ? err.message : "VEHICLE MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, sanitizeInput, evaluateImportRows, build7SheetWorkbook, parseUploadedWorkbook };
