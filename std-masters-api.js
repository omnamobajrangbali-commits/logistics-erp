"use strict";
const ExcelJS = require("exceljs");
const { BY_SLUG, STATUS_OPTS } = require("./std-masters-schema");
const deps = require("./std-masters-deps");
const excelCache = require("./excel-response-cache");
const geoPincodeApi = require("./geo-pincode-api");
const { seedEnquiryTypesIfEmpty } = require("./ldm-leads-api");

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
        CREATE INDEX IF NOT EXISTS idx_std_master_co_slug_code
        ON public.erp_std_master_records (company_id, master_slug, record_code)
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_std_master_co_slug_status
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
          parsed_rows INTEGER NOT NULL DEFAULT 0,
          inserted_count INTEGER NOT NULL DEFAULT 0,
          updated_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          inserted_rows INTEGER NOT NULL DEFAULT 0,
          updated_rows INTEGER NOT NULL DEFAULT 0,
          skipped_rows INTEGER NOT NULL DEFAULT 0,
          failed_rows INTEGER NOT NULL DEFAULT 0,
          chunk_count INTEGER NOT NULL DEFAULT 1,
          completed_chunks INTEGER NOT NULL DEFAULT 1,
          failed_chunks INTEGER NOT NULL DEFAULT 0,
          batch_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
          error_details JSONB NOT NULL DEFAULT '[]'::jsonb,
          imported_by VARCHAR(120) NOT NULL DEFAULT 'system',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      for (const colDef of [
        "parsed_rows INTEGER NOT NULL DEFAULT 0",
        "inserted_rows INTEGER NOT NULL DEFAULT 0",
        "updated_rows INTEGER NOT NULL DEFAULT 0",
        "skipped_rows INTEGER NOT NULL DEFAULT 0",
        "failed_rows INTEGER NOT NULL DEFAULT 0",
        "chunk_count INTEGER NOT NULL DEFAULT 1",
        "completed_chunks INTEGER NOT NULL DEFAULT 1",
        "failed_chunks INTEGER NOT NULL DEFAULT 0",
        "updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"
      ]) {
        await pool.query(`ALTER TABLE public.erp_std_master_import_batches ADD COLUMN IF NOT EXISTS ${colDef}`);
      }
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

const MONTH_MAP = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

function normalizePinString(val) {
  if (val === null || val === undefined) return "";
  const raw = String(val).trim();
  if (!raw) return "";
  const noDec = raw.replace(/\.0+$/, "");
  const compact = noDec.replace(/[\s\-]+/g, "");
  if (/^\d{6}$/.test(compact)) return compact;
  if (/^\d{1,5}$/.test(compact) && noDec.length <= 6 && /^\d+$/.test(compact)) {
    return compact; // leave short digit strings untouched so validator reports exact 6-digit error
  }
  return noDec;
}

function extractValidPin6(val) {
  const s = normalizePinString(val);
  return /^\d{6}$/.test(s) ? s : "";
}

function normalizeDate(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  if (typeof val === "number" && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel serial date (epoch 1899-12-30)
    const dt = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s) return "";
  if (isoDateRe.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s)) return s.slice(0, 10);
  if (/^\d{5}(\.0+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 90000) {
      const dt = new Date(Math.round((serial - 25569) * 86400 * 1000));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
  }
  const m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const mMon = s.match(/^(\d{1,2})[\s\-\/]([A-Za-z]{3,9})[\s\-\/](\d{4})$/);
  if (mMon) {
    const mon = MONTH_MAP[mMon[2].slice(0, 3).toLowerCase()];
    if (mon) return `${mMon[3]}-${mon}-${mMon[1].padStart(2, "0")}`;
  }
  return s;
}

function extractExcelCellValue(cell) {
  if (!cell) return "";
  const val = cell.value;
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val;
  if (typeof val === "number" || typeof val === "boolean") return val;
  if (typeof val === "object") {
    if (val.result !== undefined && val.result !== null) {
      return val.result instanceof Date ? val.result : val.result;
    }
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => String(part?.text ?? "")).join("");
    }
    if (val.text !== undefined && val.text !== null) return String(val.text);
    if (val.hyperlink !== undefined && val.hyperlink !== null) return String(val.hyperlink);
    if (val.error !== undefined) return "";
  }
  try {
    const txt = cell.text;
    if (txt !== undefined && txt !== null && txt !== "") return txt;
  } catch {}
  return String(val);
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

function toIsoDateInput(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
  const date = val instanceof Date ? val : new Date(String(val).trim());
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function serializeRow(r) {
  const data = r.data && typeof r.data === "object" ? { ...r.data } : {};
  const schema = BY_SLUG[r.master_slug];
  if (r.master_slug === "pin_code") {
    if (!data.pin_code && r.record_code) data.pin_code = r.record_code;
    if (!data.area_name && r.record_name) data.area_name = r.record_name;
    if (!data.city_name && data.city) data.city_name = data.city;
    if (!data.district_name && data.district) data.district_name = data.district;
    if (!data.state_name && data.state) data.state_name = data.state;
    if (!data.country_name && data.country) data.country_name = data.country;
    if (!data.country_name) data.country_name = "India";
    if (!data.country_iso) data.country_iso = "IN";
    if (!data.currency_code) data.currency_code = data.currency || "INR";
  }
  for (const field of schema?.fields || []) {
    if (field.type === "date") data[field.key] = toIsoDateInput(data[field.key]);
  }
  return {
    record_id: Number(r.record_id),
    master_slug: r.master_slug,
    record_code: r.record_code,
    record_name: r.record_name,
    data,
    status: r.status || "ACTIVE",
    effective_date: toIsoDateInput(r.effective_date),
    evidence_ref: r.evidence_ref || "",
    remarks: r.remarks || "",
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

const ISO_CURRENCY_MAP = {
  INR: { code: "INR", name: "Indian Rupee", symbol: "₹", decimals: 2 },
  USD: { code: "USD", name: "US Dollar", symbol: "$", decimals: 2 },
  EUR: { code: "EUR", name: "Euro", symbol: "€", decimals: 2 },
  GBP: { code: "GBP", name: "British Pound", symbol: "£", decimals: 2 },
  AED: { code: "AED", name: "UAE Dirham", symbol: "د.إ", decimals: 2 },
  JPY: { code: "JPY", name: "Japanese Yen", symbol: "¥", decimals: 0 },
  AUD: { code: "AUD", name: "Australian Dollar", symbol: "A$", decimals: 2 },
  CAD: { code: "CAD", name: "Canadian Dollar", symbol: "C$", decimals: 2 },
  SGD: { code: "SGD", name: "Singapore Dollar", symbol: "S$", decimals: 2 },
  CHF: { code: "CHF", name: "Swiss Franc", symbol: "CHF", decimals: 2 },
  CNY: { code: "CNY", name: "Chinese Yuan", symbol: "¥", decimals: 2 },
  HKD: { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$", decimals: 2 },
  NZD: { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$", decimals: 2 },
  SAR: { code: "SAR", name: "Saudi Riyal", symbol: "﷼", decimals: 2 },
  QAR: { code: "QAR", name: "Qatari Riyal", symbol: "ر.ق", decimals: 2 },
  OMR: { code: "OMR", name: "Omani Rial", symbol: "ر.ع.", decimals: 3 },
  KWD: { code: "KWD", name: "Kuwaiti Dinar", symbol: "د.ك", decimals: 3 },
  BHD: { code: "BHD", name: "Bahraini Dinar", symbol: ".د.ب", decimals: 3 },
  BDT: { code: "BDT", name: "Bangladeshi Taka", symbol: "৳", decimals: 2 },
  NPR: { code: "NPR", name: "Nepalese Rupee", symbol: "Rs", decimals: 2 },
  LKR: { code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs", decimals: 2 },
  PKR: { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", decimals: 2 },
  MYR: { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", decimals: 2 },
  THB: { code: "THB", name: "Thai Baht", symbol: "฿", decimals: 2 },
  KRW: { code: "KRW", name: "South Korean Won", symbol: "₩", decimals: 0 },
  RUB: { code: "RUB", name: "Russian Ruble", symbol: "₽", decimals: 2 },
  ZAR: { code: "ZAR", name: "South African Rand", symbol: "R", decimals: 2 },
  BRL: { code: "BRL", name: "Brazilian Real", symbol: "R$", decimals: 2 },
  MXN: { code: "MXN", name: "Mexican Peso", symbol: "$", decimals: 2 },
  TRY: { code: "TRY", name: "Turkish Lira", symbol: "₺", decimals: 2 },
  IDR: { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", decimals: 2 },
  PHP: { code: "PHP", name: "Philippine Peso", symbol: "₱", decimals: 2 },
  VND: { code: "VND", name: "Vietnamese Dong", symbol: "₫", decimals: 0 },
  NGN: { code: "NGN", name: "Nigerian Naira", symbol: "₦", decimals: 2 },
  EGP: { code: "EGP", name: "Egyptian Pound", symbol: "E£", decimals: 2 },
  KES: { code: "KES", name: "Kenyan Shilling", symbol: "KSh", decimals: 2 },
  SEK: { code: "SEK", name: "Swedish Krona", symbol: "kr", decimals: 2 },
  NOK: { code: "NOK", name: "Norwegian Krone", symbol: "kr", decimals: 2 },
  DKK: { code: "DKK", name: "Danish Krone", symbol: "kr", decimals: 2 },
  PLN: { code: "PLN", name: "Polish Zloty", symbol: "zł", decimals: 2 },
  ILS: { code: "ILS", name: "Israeli Shekel", symbol: "₪", decimals: 2 },
  TWD: { code: "TWD", name: "Taiwan Dollar", symbol: "NT$", decimals: 2 },
  CLP: { code: "CLP", name: "Chilean Peso", symbol: "$", decimals: 0 },
  COP: { code: "COP", name: "Colombian Peso", symbol: "$", decimals: 2 },
  ARS: { code: "ARS", name: "Argentine Peso", symbol: "$", decimals: 2 }
};

function lookupIsoCurrency(raw) {
  const s = clean(raw, 80);
  if (!s) return null;
  const upper = s.toUpperCase();
  if (ISO_CURRENCY_MAP[upper]) return ISO_CURRENCY_MAP[upper];
  const lower = s.toLowerCase();
  for (const meta of Object.values(ISO_CURRENCY_MAP)) {
    if (meta.name.toLowerCase() === lower) return meta;
  }
  return null;
}

function validateRecordInput(schema, rawData, statusVal, effDateVal, opts = {}) {
  let effectiveRaw = rawData && typeof rawData === "object" ? rawData : {};
  if (schema && (schema.slug === "currency" || schema.code === "CUR-01")) {
    const iso = lookupIsoCurrency(effectiveRaw.currency_code) || lookupIsoCurrency(effectiveRaw.currency_name);
    if (iso) {
      effectiveRaw = { ...effectiveRaw };
      if (!clean(effectiveRaw.currency_code, 20)) effectiveRaw.currency_code = iso.code;
      if (!clean(effectiveRaw.currency_name, 80)) effectiveRaw.currency_name = iso.name;
      if (!clean(effectiveRaw.currency_symbol, 16)) effectiveRaw.currency_symbol = iso.symbol;
      if (effectiveRaw.decimal_places === undefined || effectiveRaw.decimal_places === null || clean(effectiveRaw.decimal_places, 8) === "") {
        effectiveRaw.decimal_places = iso.decimals;
      }
    } else if (effectiveRaw.decimal_places === undefined || effectiveRaw.decimal_places === null || clean(effectiveRaw.decimal_places, 8) === "") {
      effectiveRaw = { ...effectiveRaw, decimal_places: 2 };
    }
  }
  const data = {};
  const errs = [];
  const fieldErrs = [];
  const pushErr = (field, enteredValue, description, suggestion) => {
    errs.push(description);
    fieldErrs.push({ field, enteredValue: clean(enteredValue, 160), description, suggestion });
  };

  for (const field of schema.fields) {
    let v = effectiveRaw ? effectiveRaw[field.key] : "";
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
      const cleanedNum = String(s).replace(/,/g, "").replace(/\s+/g, "").replace(/\.$/, "");
      const n = Number(cleanedNum);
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
    if (field.lookup === "pin_code" || /^pin_?code$/i.test(field.key)) {
      const normPin = normalizePinString(s);
      if (normPin && !/^\d{6}$/.test(normPin)) {
        pushErr(field.label, s, `${field.label} must be a valid 6-digit PIN code`, "Enter a 6-digit numeric PIN code (e.g. 400703).");
      }
      data[field.key] = normPin;
      if (fkCode) data[`${field.key}_code`] = normalizePinString(fkCode);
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

function isSelfLookupField(schema, field) {
  if (!schema || !field || !field.lookup) return false;
  const target = String(field.lookup).trim().toLowerCase();
  if (!target) return false;
  return target === String(schema.slug || "").trim().toLowerCase()
    || target === String(schema.code || "").trim().toLowerCase();
}

function getSelfLookupFields(schema) {
  return (schema?.fields || []).filter((f) => (f.type === "combo" || f.type === "multicombo") && isSelfLookupField(schema, f));
}

function buildLookupIndex(recs) {
  const byId = new Map();
  const byCode = new Map();
  const byName = new Map();
  for (const r of recs || []) {
    const idStr = r.id !== undefined && r.id !== null ? String(r.id).trim() : "";
    const codeStr = String(r.code || "").trim().toLowerCase();
    const nameStr = String(r.name || "").trim().toLowerCase();
    if (idStr) byId.set(idStr, r);
    if (codeStr) byCode.set(codeStr, r);
    if (nameStr && !byName.has(nameStr)) byName.set(nameStr, r);
  }
  return { byId, byCode, byName };
}

function mergeSelfLookupPool(dbRecords, inFileRows) {
  const mergedByCode = new Map();
  const extras = [];
  for (const r of dbRecords || []) {
    const codeKey = String(r.code || "").trim().toUpperCase();
    const rec = {
      id: r.id !== undefined && r.id !== null ? String(r.id) : "",
      code: String(r.code || "").trim(),
      name: String(r.name || "").trim(),
      status: String(r.status || "ACTIVE").trim().toUpperCase(),
      display: r.display || `${r.code || ""} - ${r.name || ""}`,
      inFile: false
    };
    if (codeKey) mergedByCode.set(codeKey, rec);
    else extras.push(rec);
  }
  for (const row of inFileRows || []) {
    const codeKey = String(row.record_code || "").trim().toUpperCase();
    if (!codeKey) continue;
    const existing = mergedByCode.get(codeKey);
    const effStatus = String(row.effective_status || row.status || "ACTIVE").trim().toUpperCase();
    mergedByCode.set(codeKey, {
      id: existing ? existing.id : "",
      code: row.record_code,
      name: row.record_name || row.record_code,
      status: effStatus,
      display: `${row.record_code} - ${row.record_name || row.record_code}`,
      inFile: true
    });
  }
  return [...extras, ...mergedByCode.values()];
}

function extractParentRefsFromData(field, dataObj, index) {
  const out = [];
  if (field.type === "multicombo") {
    const vals = Array.isArray(dataObj?.[field.key]) ? dataObj[field.key] : [];
    for (const v of vals) {
      const s = clean(v, 240);
      if (!s) continue;
      const hit = index.byId.get(s) || index.byCode.get(s.toLowerCase()) || index.byName.get(s.toLowerCase());
      if (hit && hit.code) out.push(String(hit.code).trim().toUpperCase());
    }
    return [...new Set(out)];
  }
  const rawId = clean(dataObj?.[`${field.key}_id`], 64);
  const rawCode = clean(dataObj?.[`${field.key}_code`], 80);
  const rawName = clean(dataObj?.[field.key], 240);
  const hit = (rawId && index.byId.get(rawId))
    || (rawCode && index.byCode.get(rawCode.toLowerCase()))
    || (rawName && (index.byCode.get(rawName.toLowerCase()) || index.byName.get(rawName.toLowerCase()) || index.byId.get(rawName)));
  if (hit && hit.code) out.push(String(hit.code).trim().toUpperCase());
  else if (rawCode) out.push(rawCode.toUpperCase());
  return [...new Set(out)];
}

/**
 * Detects direct (A -> A) and multi-step (A -> B -> A) cycles across self-referencing rows
 * and untouched existing DB records. Returns Map<UPPER_CODE, { isSelf, path, field }>.
 */
function detectSelfCycles(rows, schema, selfFields, dbExistingRows = []) {
  const cycles = new Map();
  if (!selfFields || !selfFields.length || !rows || !rows.length) return cycles;

  const rowByCode = new Map();
  const poolRecs = [];
  for (const r of dbExistingRows || []) {
    const code = String(r.record_code || r.code || "").trim().toUpperCase();
    if (!code) continue;
    poolRecs.push({
      id: r.record_id !== undefined ? String(r.record_id) : String(r.id || ""),
      code,
      name: String(r.record_name || r.name || code).trim()
    });
  }
  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    if (!code) continue;
    rowByCode.set(code, r);
    poolRecs.push({ id: "", code, name: String(r.record_name || code).trim() });
  }
  const index = buildLookupIndex(poolRecs);

  // Build adjacency: code -> [{ parentCode, field }]
  const adj = new Map();
  const addEdge = (srcCode, parentCode, field) => {
    if (!adj.has(srcCode)) adj.set(srcCode, []);
    adj.get(srcCode).push({ parentCode, field });
  };

  for (const r of dbExistingRows || []) {
    const code = String(r.record_code || r.code || "").trim().toUpperCase();
    if (!code || rowByCode.has(code)) continue;
    const d = r.data && typeof r.data === "object" ? r.data : {};
    for (const field of selfFields) {
      for (const pCode of extractParentRefsFromData(field, d, index)) {
        addEdge(code, pCode, field);
      }
    }
  }

  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    if (!code) continue;
    const d = r.data && typeof r.data === "object" ? r.data : {};
    for (const field of selfFields) {
      for (const pCode of extractParentRefsFromData(field, d, index)) {
        addEdge(code, pCode, field);
      }
    }
  }

  // Flag direct self-cycles first
  for (const [code, edges] of adj.entries()) {
    for (const edge of edges) {
      if (edge.parentCode === code && rowByCode.has(code)) {
        cycles.set(code, { isSelf: true, path: [code, code], field: edge.field });
      }
    }
  }

  // DFS for multi-step cycles
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const stackField = [];

  const dfs = (node) => {
    state.set(node, 1);
    stack.push(node);
    const edges = adj.get(node) || [];
    for (const edge of edges) {
      const next = edge.parentCode;
      if (next === node) continue; // direct self-cycle already recorded
      const st = state.get(next) || 0;
      if (st === 1) {
        const idx = stack.indexOf(next);
        const cycleNodes = stack.slice(idx);
        const path = [...cycleNodes, next];
        for (let i = 0; i < cycleNodes.length; i++) {
          const cn = cycleNodes[i];
          if (rowByCode.has(cn) && !cycles.has(cn)) {
            cycles.set(cn, { isSelf: false, path, field: stackField[idx + i] || edge.field });
          }
        }
      } else if (st === 0 && adj.has(next)) {
        stackField.push(edge.field);
        dfs(next);
        stackField.pop();
      }
    }
    stack.pop();
    state.set(node, 2);
  };

  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    if (!code || (state.get(code) || 0) !== 0) continue;
    dfs(code);
  }
  return cycles;
}

/**
 * Topologically sorts self-referencing rows in strict parent-first order (roots -> depth 1 -> depth 2...).
 * Ties preserve original Excel row number. Any remaining nodes indicate a cycle.
 */
function topologicalSortSelfRows(rows, schema, selfFields) {
  if (!selfFields || !selfFields.length || !rows || rows.length <= 1) {
    return { orderedRows: [...(rows || [])], cycleCodes: new Set() };
  }
  const byCode = new Map();
  const poolRecs = [];
  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    if (!code) continue;
    byCode.set(code, r);
    poolRecs.push({ id: "", code, name: String(r.record_name || code).trim() });
  }
  const index = buildLookupIndex(poolRecs);

  const inDegree = new Map();
  const childrenMap = new Map();
  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    inDegree.set(code, 0);
    childrenMap.set(code, new Set());
  }

  for (const r of rows) {
    const code = String(r.record_code || "").trim().toUpperCase();
    const d = r.data && typeof r.data === "object" ? r.data : {};
    const parentSet = new Set();
    for (const field of selfFields) {
      for (const pCode of extractParentRefsFromData(field, d, index)) {
        if (byCode.has(pCode)) parentSet.add(pCode);
      }
    }
    inDegree.set(code, parentSet.size);
    for (const pCode of parentSet) {
      childrenMap.get(pCode).add(code);
    }
  }

  const rowOrder = (a, b) => (Number(a.row) || 0) - (Number(b.row) || 0);
  let currentWave = rows
    .filter((r) => (inDegree.get(String(r.record_code || "").trim().toUpperCase()) || 0) === 0)
    .sort(rowOrder);

  const orderedRows = [];
  const levels = [];
  const visited = new Set();
  while (currentWave.length) {
    const waveOut = [];
    const nextReady = [];
    for (const cur of currentWave) {
      const code = String(cur.record_code || "").trim().toUpperCase();
      if (visited.has(code)) continue;
      visited.add(code);
      orderedRows.push(cur);
      waveOut.push(cur);
      for (const childCode of childrenMap.get(code) || []) {
        const nextDeg = (inDegree.get(childCode) || 0) - 1;
        inDegree.set(childCode, nextDeg);
        if (nextDeg === 0 && !visited.has(childCode)) {
          nextReady.push(byCode.get(childCode));
        }
      }
    }
    if (waveOut.length) levels.push(waveOut);
    nextReady.sort(rowOrder);
    currentWave = nextReady;
  }

  const cycleCodes = new Set();
  if (orderedRows.length < rows.length) {
    for (const r of rows) {
      const code = String(r.record_code || "").trim().toUpperCase();
      if (!visited.has(code)) cycleCodes.add(code);
    }
  }
  return { orderedRows, levels, cycleCodes };
}

/**
 * Resolves supplied supporting master references against actual DB lookup records
 * (plus same-file rows for self-referencing masters during Excel parse).
 * Verifies ID-Code consistency when multiple identifiers are supplied, blocks Inactive records,
 * and rejects direct self-references.
 */
async function resolveAndValidateLookups(pool, cid, schema, dataObj, lookupCache, mode = "strict", opts = {}) {
  const fieldErrs = [];
  const lookupFields = (schema.fields || []).filter((f) => f.lookup && (f.type === "combo" || f.type === "multicombo"));
  if (!lookupFields.length) return { fieldErrs, relations: [] };

  const currentCode = clean(opts.currentCode || dataObj?.[schema.codeField] || "", 80).toUpperCase();
  const relations = [];
  for (const field of lookupFields) {
    const rawIdVal = clean(dataObj[`${field.key}_id`], 64);
    const rawCodeVal = clean(dataObj[`${field.key}_code`], 80);
    const rawNameVal = clean(dataObj[field.key], 240);
    const multiVals = field.type === "multicombo" && Array.isArray(dataObj[field.key]) ? dataObj[field.key].map((v) => clean(v, 80)).filter(Boolean) : [];
    const pinTargets = field.lookup === "pin_code"
      ? [...new Set([rawCodeVal, rawNameVal, ...multiVals].filter((v) => /^\d{6}$/.test(v)))]
      : [];
    if (field.lookup === "pin_code") {
      const cur = lookupCache.get("pin_code");
      const curRecs = Array.isArray(cur) ? cur : (cur?.records || []);
      const haveCodes = new Set(curRecs.map((r) => String(r.code || "").trim()));
      const missingPins = pinTargets.filter((p) => !haveCodes.has(p));
      if (missingPins.length && typeof deps.fetchPinCodesByCodes === "function") {
        const fetched = await deps.fetchPinCodesByCodes(pool, cid, missingPins);
        const mergedMap = new Map(curRecs.map((r) => [String(r.code || "").trim(), r]));
        for (const r of fetched.records || []) mergedMap.set(String(r.code || "").trim(), r);
        lookupCache.set("pin_code", { records: [...mergedMap.values()], error: fetched.error || (cur?.error || null) });
      } else if (!lookupCache.has("pin_code")) {
        lookupCache.set("pin_code", { records: [], error: null });
      }
    } else if (["city", "state", "district", "country"].includes(field.lookup)) {
      const geoVals = [...new Set([rawCodeVal, rawNameVal, ...multiVals].filter(Boolean))];
      const cur = lookupCache.get(field.lookup);
      const curRecs = Array.isArray(cur) ? cur : (cur?.records || []);
      const haveLower = new Set();
      for (const r of curRecs) {
        if (r.name) haveLower.add(String(r.name).trim().toLowerCase());
        if (r.code) haveLower.add(String(r.code).trim().toLowerCase());
        if (r.id !== undefined && r.id !== null) haveLower.add(String(r.id).trim().toLowerCase());
      }
      const missingVals = geoVals.filter((v) => !haveLower.has(v.toLowerCase()));
      if (missingVals.length && typeof deps.fetchGeoLookupsByValues === "function") {
        const fetched = await deps.fetchGeoLookupsByValues(pool, cid, field.lookup, missingVals);
        const mergedMap = new Map(curRecs.map((r) => [`${r.id}|${r.code}|${r.name}`, r]));
        for (const r of fetched.records || []) mergedMap.set(`${r.id}|${r.code}|${r.name}`, r);
        lookupCache.set(field.lookup, { records: [...mergedMap.values()], error: fetched.error || (cur?.error || null) });
      } else if (!lookupCache.has(field.lookup)) {
        const result = await deps.fetchLookupResult(pool, cid, field.lookup, { activeOnly: false, limit: 100 });
        lookupCache.set(field.lookup, result);
      }
    } else if (!lookupCache.has(field.lookup)) {
      const result = await deps.fetchLookupResult(pool, cid, field.lookup, { activeOnly: false, limit: 1000 });
      lookupCache.set(field.lookup, result);
    }
    const cached = lookupCache.get(field.lookup);
    const recs = Array.isArray(cached) ? cached : (cached?.records || []);
    const lookupError = Array.isArray(cached) ? null : (cached?.error || null);
    const { byId, byCode, byName } = buildLookupIndex(recs);
    const meta = deps.describeLookupTarget(field.lookup);
    const isSelf = isSelfLookupField(schema, field);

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
        if (isSelf && currentCode && String(hit.code || "").toUpperCase() === currentCode) {
          fieldErrs.push({
            field: field.label,
            enteredValue: s,
            description: `Self-reference cycle detected: "${currentCode}" cannot reference itself`,
            suggestion: `Remove "${currentCode}" from its own ${field.label} field.`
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
        const relKey = String(hit.id || hit.code || "");
        if (hit.id && !seenRel.has(relKey)) {
          seenRel.add(relKey);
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
        const attemptedPin = field.lookup === "pin_code" ? (rawCode || rawName || rawId) : "";
        const isPin = field.lookup === "pin_code";
        fieldErrs.push({
          field: field.label,
          enteredValue: rawId || rawCode || rawName,
          description: isPin && attemptedPin ? `Add PIN ${attemptedPin} in PIN-01 first` : `No records exist in ${meta.title}`,
          suggestion: isPin && attemptedPin
            ? `Open PIN-01 (PIN Code Master) and add ${attemptedPin} before importing this row.`
            : `Create records in ${meta.title} (${meta.code || field.lookup}) first.`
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
      const isPin = field.lookup === "pin_code";
      fieldErrs.push({
        field: `${field.label} Code`,
        enteredValue: rawCode,
        description: isPin ? `Add PIN ${rawCode} in PIN-01 first` : `Invalid ${meta.title} Code "${rawCode}"`,
        suggestion: isPin
          ? `Open PIN-01 (PIN Code Master) and add ${rawCode} before importing this row.`
          : `Select a valid Code from the ${meta.sheetName} sheet.`
      });
      continue;
    }
    if (hitById && hitByCode && String(hitById.code || "").toUpperCase() !== String(hitByCode.code || "").toUpperCase()) {
      fieldErrs.push({
        field: field.label,
        enteredValue: `ID=${rawId}, Code=${rawCode}`,
        description: `ID "${rawId}" (${hitById.code}) does not match Code "${rawCode}" (ID=${hitByCode.id || "pending"})`,
        suggestion: `Use matching ID & Code from ${meta.sheetName} (e.g. ID=${hitById.id}, Code=${hitById.code}).`
      });
      continue;
    }
    if (hitById && hitByName && String(hitById.code || "").toUpperCase() !== String(hitByName.code || "").toUpperCase()) {
      fieldErrs.push({
        field: field.label,
        enteredValue: `ID=${rawId}, Value=${rawName}`,
        description: `ID "${rawId}" (${hitById.code}) does not match "${rawName}" (${hitByName.code})`,
        suggestion: `Use matching ID, Code, and Name from ${meta.sheetName}.`
      });
      continue;
    }
    if (hitByCode && hitByName && String(hitByCode.code || "").toUpperCase() !== String(hitByName.code || "").toUpperCase()) {
      fieldErrs.push({
        field: field.label,
        enteredValue: `Code=${rawCode}, Value=${rawName}`,
        description: `Code "${rawCode}" does not match "${rawName}" (${hitByName.code})`,
        suggestion: `Use matching Code and Name from ${meta.sheetName}.`
      });
      continue;
    }

    const matched = hitById || hitByCode || hitByName;
    if (matched) {
      if (isSelf && currentCode && String(matched.code || "").toUpperCase() === currentCode) {
        fieldErrs.push({
          field: field.label,
          enteredValue: rawId || rawCode || rawName,
          description: `Self-reference cycle detected: "${currentCode}" cannot be its own parent`,
          suggestion: `Leave ${field.label} blank for a root record, or choose a different parent Code.`
        });
        continue;
      }
      if (matched.status === "INACTIVE") {
        fieldErrs.push({
          field: field.label,
          enteredValue: matched.display,
          description: `${meta.title} record "${matched.display}" is INACTIVE`,
          suggestion: `Select an ACTIVE record from ${meta.title}, or activate this record first.`
        });
        continue;
      }
      dataObj[`${field.key}_id`] = matched.id ? String(matched.id) : "";
      dataObj[`${field.key}_code`] = matched.code;
      dataObj[field.key] = field.lookup === "pin_code" ? matched.code : matched.name;
      if (matched.id) {
        relations.push({
          field_key: field.key,
          target_master: field.lookup,
          target_id: String(matched.id),
          target_code: matched.code,
          target_name: field.lookup === "pin_code" ? matched.code : matched.name
        });
      }
    } else if (rawName && !(Array.isArray(field.options) && field.options.some((o) => o.toLowerCase() === rawName.toLowerCase()))) {
      const isPin = field.lookup === "pin_code";
      fieldErrs.push({
        field: field.label,
        enteredValue: rawName,
        description: isPin ? `Add PIN ${rawName} in PIN-01 first` : `"${rawName}" not found in ${meta.title}`,
        suggestion: isPin
          ? `Open PIN-01 (PIN Code Master) and add ${rawName} before importing this row.`
          : `Select a valid ID, Code, or Name from ${meta.sheetName}.`
      });
    }
  }
  return { fieldErrs, relations };
}

async function syncRelations(dbClient, cid, slug, recordId, relations) {
  await dbClient.query(
    "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id=$3",
    [cid, slug, recordId]
  );
  for (const rel of relations || []) {
    if (!rel.target_id) continue;
    await dbClient.query(
      `INSERT INTO public.erp_master_relations
       (company_id, source_slug, source_record_id, field_key, target_master, target_id, target_code, target_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [cid, slug, recordId, rel.field_key, rel.target_master, rel.target_id, rel.target_code, rel.target_name]
    );
  }
}

async function syncRelationsBatch(dbClient, cid, slug, entries) {
  const validIds = entries.map((e) => e.recordId).filter(Boolean);
  if (!validIds.length) return;
  await dbClient.query(
    "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id = ANY($3)",
    [cid, slug, validIds]
  );
  const relRows = [];
  for (const e of entries) {
    if (!e.recordId || !Array.isArray(e.relations)) continue;
    for (const rel of e.relations) {
      if (!rel?.target_id) continue;
      relRows.push([e.recordId, rel.field_key, rel.target_master, rel.target_id, rel.target_code, rel.target_name]);
    }
  }
  const REL_CHUNK = 100;
  for (let i = 0; i < relRows.length; i += REL_CHUNK) {
    const chunk = relRows.slice(i, i + REL_CHUNK);
    const params = [cid, slug];
    const vals = chunk.map((rr) => {
      const b = params.length;
      params.push(rr[0], rr[1], rr[2], rr[3], rr[4], rr[5]);
      return `($1,$2,$${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`;
    });
    await dbClient.query(
      `INSERT INTO public.erp_master_relations
       (company_id, source_slug, source_record_id, field_key, target_master, target_id, target_code, target_name)
       VALUES ${vals.join(",")}`,
      params
    );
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

  const lookupTargets = [...new Set(schema.fields
    .filter((field) => (field.type === "combo" || field.type === "multicombo") && field.lookup && field.lookup !== "pin_code")
    .map((field) => field.lookup))];
  const lookupResults = await Promise.all(lookupTargets.map(async (target) => [
    target, await deps.fetchLookupRecords(pool, cid, target, { activeOnly: true, limit: 30 })
  ]));
  const lookupByTarget = new Map(lookupResults);
  for (const field of schema.fields) {
    if (field.type !== "combo" && field.type !== "multicombo") continue;
    const set = new Set();
    if (Array.isArray(field.options)) field.options.forEach((o) => set.add(String(o)));
    if (field.lookup && field.lookup !== "pin_code") (lookupByTarget.get(field.lookup) || []).forEach((r) => set.add(r.name));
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
  const filename = `${schema.code}_${schema.slug}_${mode === "blank" ? "Blank" : "Sample"}_Template.xlsx`;
  const cacheKey = `std-template:${cid}:${schema.slug}:${mode}`;
  const cached = excelCache.get(cacheKey);
  if (cached) return excelCache.send(res, cached, filename);
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  const usedSheets = new Set(["INSTRUCTIONS"]);
  const dataSheetName = deps.safeSheetName(`${schema.code}_DATA`, usedSheets);

  // Build lookup sheets map
  const lookupFields = (schema.fields || []).filter((f) => f.lookup && (f.type === "combo" || f.type === "multicombo"));
  const uniqueTargets = [...new Set(lookupFields.map((f) => f.lookup))].slice(0, 20);
  const lookupData = new Map();
  const lookupSheetMap = new Map();

  const lookupResults = await Promise.all(uniqueTargets.map(async (t) => [
    t,
    await deps.fetchLookupRecords(pool, cid, t, {
      activeOnly: false,
      limit: t === "pin_code" ? 25 : 500,
      allowTemplateCap: t === "pin_code"
    })
  ]));
  for (const [t, recs] of lookupResults) {
    const meta = deps.describeLookupTarget(t);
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
          sampleRow[f.key] = f.lookup === "pin_code" ? recs[0].code : recs[0].name;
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

  // Add Supporting Master Lookup Sheets (PIN_01_LOOKUP capped to 25 sample rows + Row 1 note)
  for (const [t, info] of lookupSheetMap) {
    const isPin = t === "pin_code";
    info.dataStartRow = isPin ? 3 : 2;
    const ls = wb.addWorksheet(info.sheetName);
    ls.columns = [
      { header: "ID", key: "id", width: 12 },
      { header: "Code", key: "code", width: 20 },
      { header: "Name", key: "name", width: 32 },
      { header: "Status", key: "status", width: 13 }
    ];
    if (isPin) {
      ls.spliceRows(1, 0, [deps.PIN_LOOKUP_NOTE]);
      ls.mergeCells("A1:D1");
      const noteCell = ls.getCell("A1");
      noteCell.font = { bold: true, color: { argb: "FF0F172A" }, size: 10 };
      noteCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      noteCell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      ls.getRow(1).height = 24;
      ls.getRow(2).values = ["ID", "Code", "Name", "Status"];
      ls.getRow(2).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ls.getRow(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      ls.views = [{ state: "frozen", ySplit: 2 }];
      ls.autoFilter = { from: "A2", to: "D2" };
    } else {
      ls.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ls.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      ls.views = [{ state: "frozen", ySplit: 1 }];
      ls.autoFilter = { from: "A1", to: "D1" };
    }
    const cappedRecs = isPin ? info.recs.slice(0, 25) : info.recs;
    info.sheetRecCount = cappedRecs.length;
    if (cappedRecs.length) {
      cappedRecs.forEach((r) => ls.addRow({ id: r.id, code: r.code, name: r.name, status: r.status }));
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
      const start = info.dataStartRow || 2;
      const last = Math.max(start, (info.sheetRecCount || 0) + start - 1);
      formula = `'${info.sheetName}'!$A$${start}:$A$${last}`;
      if (c.field.lookup === "pin_code") stopOnInvalid = false;
    } else if (c.role === "fk_code" && lookupSheetMap.has(c.field.lookup)) {
      const info = lookupSheetMap.get(c.field.lookup);
      const start = info.dataStartRow || 2;
      const last = Math.max(start, (info.sheetRecCount || 0) + start - 1);
      formula = `'${info.sheetName}'!$B$${start}:$B$${last}`;
      if (c.field.lookup === "pin_code") stopOnInvalid = false;
    } else if (c.role === "fk_name" && lookupSheetMap.has(c.field.lookup)) {
      const info = lookupSheetMap.get(c.field.lookup);
      if (info.sheetRecCount) {
        const start = info.dataStartRow || 2;
        const last = Math.max(start, info.sheetRecCount + start - 1);
        formula = `'${info.sheetName}'!$C$${start}:$C$${last}`;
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

  const buf = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
  return excelCache.send(res, buf, filename);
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
    { header: "Category", key: "category", width: 16 },
    { header: "Record Code", key: "code", width: 18 },
    { header: "Field Name", key: "field", width: 24 },
    { header: "Entered Value", key: "enteredValue", width: 24 },
    { header: "Error Description", key: "description", width: 46 },
    { header: "Suggested Correction", key: "suggestion", width: 40 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  (errors || []).forEach((e) => {
    const cat = e.category || (/(duplicate)/i.test(e.description || e.message || "") ? "Duplicate" : (/(not found|invalid .* (id|code)|add pin|inactive)/i.test(e.description || e.message || "") ? "FK Lookup" : "Validation"));
    if (Array.isArray(e.details) && e.details.length) {
      e.details.forEach((d) => ws.addRow({
        row: e.row || "",
        category: d.category || cat,
        code: e.code || "",
        field: d.field || "",
        enteredValue: d.enteredValue || "",
        description: d.description || e.message || "",
        suggestion: d.suggestion || ""
      }));
    } else {
      ws.addRow({
        row: e.row || "",
        category: cat,
        code: e.code || "",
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

function normHdrToken(s) {
  return String(s || "")
    .replace(/\*/g, "")
    .replace(/\((optional|required|mandatory)\)/gi, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function mapHeaderToKey(headerText, schema) {
  const norm = normHdrToken(headerText);
  if (!norm) return null;
  if (norm === "status" || norm === "record_status") return "status";
  if (norm === "effective_date" || norm === "eff_date") return "effective_date";
  if (norm === "evidence_ref" || norm === "evidence_reference" || norm === "ref") return "evidence_ref";
  if (norm === "remarks" || norm === "notes" || norm === "comments") return "remarks";
  if (norm === "code" || norm === "master_code" || norm === "record_code") return schema.codeField;
  if (norm === "name" || norm === "master_name" || norm === "record_name") return schema.nameField;
  for (const f of schema.fields) {
    const fNorm = normHdrToken(f.label);
    const fBase = normHdrToken(String(f.label || "").replace(/\([^)]*\)/g, ""));
    if (f.lookup && f.type === "combo") {
      if (norm === `${f.key}_id` || norm === `${fNorm}_id` || (fBase && norm === `${fBase}_id`)) return `${f.key}_id`;
      if (norm === `${f.key}_code` || norm === `${fNorm}_code` || (fBase && norm === `${fBase}_code`)) return `${f.key}_code`;
      if (norm === `${f.key}_name` || norm === `${fNorm}_name` || (fBase && norm === `${fBase}_name`)) return f.key;
    }
    if (norm === f.key || norm === fNorm || (fBase && norm === fBase)) return f.key;
    if ((f.lookup === "pin_code" || f.key === "pin_code") && ["pin", "pincode", "pin_code", "postal_code", "zip", "zip_code"].includes(norm)) return f.key;
    if (f.key === "city" && ["city", "city_name", "town"].includes(norm)) return f.key;
    if (f.key === "state" && ["state", "state_name"].includes(norm)) return f.key;
    if (f.key === "district" && ["district", "district_name"].includes(norm)) return f.key;
    if (f.key === "country" && ["country", "country_name"].includes(norm)) return f.key;
  }
  return null;
}

/**
 * Shared batch lookup prefetcher used by BOTH parse and commit/chunk endpoints.
 * Eliminates single-row cache poisoning (e.g. PIN-01 caching only row 1's PIN)
 * and bypasses LIMIT 100 / LIMIT 1000 caps for geo and standard parent masters.
 */
async function prefetchLookupsForRows(dbClient, cid, schema, rowDatas, lookupCache) {
  const lookupFields = (schema.fields || []).filter((f) => f.lookup && (f.type === "combo" || f.type === "multicombo"));
  if (!lookupFields.length || !rowDatas.length) return;

  const pinVals = [];
  const geoValsByTarget = new Map();
  const stdValsByTarget = new Map();

  for (const d of rowDatas) {
    if (!d || typeof d !== "object") continue;
    for (const f of lookupFields) {
      const vals = [];
      if (f.type === "multicombo" && Array.isArray(d[f.key])) {
        for (const x of d[f.key]) if (clean(x)) vals.push(clean(x, 240));
      } else {
        if (clean(d[`${f.key}_id`])) vals.push(clean(d[`${f.key}_id`], 64));
        if (clean(d[`${f.key}_code`])) vals.push(clean(d[`${f.key}_code`], 80));
        if (clean(d[f.key])) vals.push(clean(d[f.key], 240));
      }
      if (!vals.length) continue;
      if (f.lookup === "pin_code") {
        for (const v of vals) {
          const p = extractValidPin6(v);
          if (p) pinVals.push(p);
        }
      } else if (["city", "state", "district", "country"].includes(f.lookup)) {
        if (!geoValsByTarget.has(f.lookup)) geoValsByTarget.set(f.lookup, []);
        geoValsByTarget.get(f.lookup).push(...vals);
      } else if (BY_SLUG[f.lookup] && !isSelfLookupField(schema, f)) {
        if (!stdValsByTarget.has(f.lookup)) stdValsByTarget.set(f.lookup, []);
        stdValsByTarget.get(f.lookup).push(...vals);
      }
    }
  }

  if (pinVals.length && typeof deps.fetchPinCodesByCodes === "function") {
    const existing = lookupCache.get("pin_code");
    const exRecs = Array.isArray(existing) ? existing : (existing?.records || []);
    const res = await deps.fetchPinCodesByCodes(dbClient, cid, pinVals);
    const map = new Map(exRecs.map((r) => [String(r.code || "").trim(), r]));
    for (const r of res.records || []) map.set(String(r.code || "").trim(), r);
    lookupCache.set("pin_code", { records: [...map.values()], error: res.error || (existing?.error || null) });
  }

  for (const [target, vals] of geoValsByTarget.entries()) {
    if (typeof deps.fetchGeoLookupsByValues !== "function") continue;
    const existing = lookupCache.get(target);
    const exRecs = Array.isArray(existing) ? existing : (existing?.records || []);
    const res = await deps.fetchGeoLookupsByValues(dbClient, cid, target, vals);
    const map = new Map(exRecs.map((r) => [`${r.id}|${r.code}|${r.name}`, r]));
    for (const r of res.records || []) map.set(`${r.id}|${r.code}|${r.name}`, r);
    lookupCache.set(target, { records: [...map.values()], error: res.error || (existing?.error || null) });
  }

  for (const [target, vals] of stdValsByTarget.entries()) {
    if (typeof deps.fetchStdLookupByKeys !== "function") continue;
    const existing = lookupCache.get(target);
    const exRecs = Array.isArray(existing) ? existing : (existing?.records || []);
    const res = await deps.fetchStdLookupByKeys(dbClient, cid, target, vals);
    const map = new Map(exRecs.map((r) => [`${r.id}|${r.code}`, r]));
    for (const r of res.records || []) map.set(`${r.id}|${r.code}`, r);
    lookupCache.set(target, { records: [...map.values()], error: res.error || (existing?.error || null) });
  }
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

  // Support both Row-1 headers and Row-2 headers (when Row 1 is a banner/title row)
  const buildHeaderMap = (rowObj) => {
    const map = {};
    rowObj.eachCell({ includeEmpty: false }, (cell, col) => {
      const k = mapHeaderToKey(extractExcelCellValue(cell), schema);
      if (k && !Object.values(map).includes(k)) map[col] = k;
    });
    return map;
  };
  const hMap1 = buildHeaderMap(ws.getRow(1));
  const hMap2 = buildHeaderMap(ws.getRow(2));
  const headerRowNum = Object.keys(hMap2).length > Object.keys(hMap1).length ? 2 : 1;
  const headerMap = headerRowNum === 2 ? hMap2 : hMap1;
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
  ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
    if (rowNum <= headerRowNum) return;
    const raw = {};
    let hasAny = false;
    Object.entries(headerMap).forEach(([col, key]) => {
      const cell = row.getCell(Number(col));
      const v = extractExcelCellValue(cell);
      if (v instanceof Date || (typeof v === "number" && Number.isFinite(v)) || clean(v)) hasAny = true;
      raw[key] = v;
    });
    if (!hasAny) return;
    rowCount++;
    rawItems.push({ rowNum, raw });
  });

  // Pass 1: ONE parameterized PostgreSQL PIN-01 batch query (ZERO external HTTP calls on child Excel upload)
  const extractRowPin = (raw) => {
    const candidates = [
      raw.pin_code,
      raw.pin_code_code,
      raw.pincode,
      raw.postal_code,
      raw.postal_code_code,
      schema.slug === "pin_code" ? raw[schema.codeField] : ""
    ];
    for (const c of candidates) {
      const p = extractValidPin6(c);
      if (p) return p;
    }
    return "";
  };
  const allPins = [];
  for (const { raw } of rawItems) {
    const rawPin = extractRowPin(raw);
    if (rawPin) allPins.push(rawPin);
  }
  const hasPinLookupField = (schema.fields || []).some((f) => f.lookup === "pin_code");
  const pinLookupRes = allPins.length
    ? await deps.fetchPinCodesByCodes(pool, cid, allPins)
    : { records: [], error: null };
  if (hasPinLookupField) {
    lookupCache.set("pin_code", pinLookupRes);
  }
  const pinMap = {};
  for (const rec of pinLookupRes.records || []) {
    const code = clean(rec.code, 6);
    if (/^\d{6}$/.test(code)) {
      const m = rec.meta && typeof rec.meta === "object" ? rec.meta : {};
      pinMap[code] = {
        record_id: rec.id,
        pin_code: code,
        area_name: clean(m.area_name || rec.name || "", 180),
        city_name: clean(m.city_name || m.city || m.district_name || m.district || "", 120),
        district_name: clean(m.district_name || m.district || m.city_name || m.city || "", 120),
        state_name: clean(m.state_name || m.state || "", 120),
        state_code: clean(m.state_code || "", 10).toUpperCase(),
        gst_state_code: clean(m.gst_state_code || "", 4),
        country_name: clean(m.country_name || m.country || "India", 80) || "India",
        country_iso: clean(m.country_iso || "IN", 8).toUpperCase() || "IN",
        currency_code: clean(m.currency_code || m.currency || "INR", 12).toUpperCase() || "INR"
      };
    }
  }

  const candidates = [];
  const baseValidForPool = [];
  for (const { rowNum, raw } of rawItems) {
    const rawPin = extractRowPin(raw);
    const geo = rawPin ? pinMap[rawPin] : null;
    if (rawPin && geo) {
      if (hasPinLookupField || Object.prototype.hasOwnProperty.call(raw, "pin_code")) {
        raw.pin_code = rawPin;
        raw.pin_code_code = rawPin;
        if (geo.record_id) raw.pin_code_id = String(geo.record_id);
      }
      const fillIfBlank = (k, val) => { if (!clean(raw[k]) && val) raw[k] = val; };
      const syncFromPin = (k, val) => { if (val) raw[k] = val; };
      fillIfBlank("area_name", geo.area_name);
      // Keep geographic attributes authoritative from PostgreSQL PIN-01 when blank or stale
      syncFromPin("city_name", geo.city_name);
      syncFromPin("city", geo.city_name);
      syncFromPin("district_name", geo.district_name);
      syncFromPin("district", geo.district_name);
      syncFromPin("state_name", geo.state_name);
      syncFromPin("state", geo.state_name);
      syncFromPin("state_code", geo.state_code);
      syncFromPin("gst_state_code", geo.gst_state_code);
      syncFromPin("country_name", geo.country_name);
      syncFromPin("country", geo.country_name);
      fillIfBlank("country_of_origin", geo.country_name);
      fillIfBlank("country_origin", geo.country_name);
      syncFromPin("country_iso", geo.country_iso);
      syncFromPin("currency_code", geo.currency_code);
      syncFromPin("currency", geo.currency_code);
    }
    const checked = validateRecordInput(schema, raw, raw.status || defaultStatus, raw.effective_date, { defaultStatus });
    const details = [...checked.fieldErrors];
    if (rawPin && !geo && schema.slug !== "pin_code" && !hasPinLookupField) {
      details.push({
        field: "PIN Code",
        enteredValue: rawPin,
        description: `Add PIN ${rawPin} in PIN-01 first`,
        suggestion: `Open PIN-01 (PIN Code Master) and add ${rawPin} before importing this row.`
      });
    }
    const isDuplicate = Boolean(checked.record_code && seenInFile.has(checked.record_code));
    if (isDuplicate) {
      details.push({
        field: schema.codeField,
        enteredValue: checked.record_code,
        description: `Duplicate code "${checked.record_code}" inside upload file`,
        suggestion: "Remove duplicate row or assign a unique Master Code."
      });
    }
    if (checked.record_code) seenInFile.add(checked.record_code);
    const effectiveStatus = defaultStatus === "DRAFT" ? "DRAFT" : checked.status;
    const cand = { rowNum, raw, checked, details, isDuplicate, effectiveStatus };
    candidates.push(cand);
    if (!details.length && checked.record_code) {
      baseValidForPool.push({
        record_code: checked.record_code,
        record_name: checked.record_name,
        effective_status: effectiveStatus,
        status: effectiveStatus
      });
    }
  }

  // Pass 2: for self-referencing masters, pre-seed lookup cache with (DB records + same-file rows)
  const selfFields = getSelfLookupFields(schema);
  let existingDbSelfRows = [];
  if (selfFields.length) {
    const targetKeys = [...new Set(selfFields.map((f) => f.lookup))];
    const dbRes = await deps.fetchLookupResult(pool, cid, targetKeys[0], { activeOnly: false, limit: 5000 });
    const dbRecs = Array.isArray(dbRes) ? dbRes : (dbRes?.records || []);
    const dbErr = Array.isArray(dbRes) ? null : (dbRes?.error || null);
    if (!dbErr) {
      // Also load existing DB data JSONB for cross-batch cycle detection
      try {
        const dbFull = await pool.query(
          "SELECT record_id, record_code, record_name, data, status FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2",
          [cid, schema.slug]
        );
        existingDbSelfRows = dbFull?.rows || [];
      } catch {
        existingDbSelfRows = [];
      }
      const mergedRecs = mergeSelfLookupPool(dbRecs, baseValidForPool);
      for (const tk of targetKeys) {
        lookupCache.set(tk, { records: mergedRecs, error: null });
      }
    } else {
      for (const tk of targetKeys) {
        lookupCache.set(tk, { records: [], error: dbErr });
      }
    }
  }

  // Pass 2b: batch-prefetch ALL non-PIN geo & standard master lookups referenced in this file
  await prefetchLookupsForRows(pool, cid, schema, candidates.map((c) => c.checked.data), lookupCache);

  // Pass 3: resolve and validate lookups for every row
  for (const cand of candidates) {
    const { rowNum, raw, checked, details, effectiveStatus } = cand;
    const fkCheck = await resolveAndValidateLookups(pool, cid, schema, checked.data, lookupCache, "excel", {
      currentCode: checked.record_code
    });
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
        status: effectiveStatus,
        effective_date: checked.effective_date,
        evidence_ref: clean(raw.evidence_ref, 160),
        remarks: clean(raw.remarks, 1500),
        exists: existingCodes.has(checked.record_code),
        relations: fkCheck.relations
      });
    }
  }

  // Pass 4: strict multi-step cycle detection & topological sort for self-referencing masters
  let finalValidRows = validRows;
  if (selfFields.length && validRows.length) {
    const cycleMap = detectSelfCycles(validRows, schema, selfFields, existingDbSelfRows);
    if (cycleMap.size) {
      const acyclic = [];
      for (const r of validRows) {
        const code = String(r.record_code || "").trim().toUpperCase();
        const cyc = cycleMap.get(code);
        if (cyc) {
          const fldLabel = cyc.field?.label || selfFields[0].label;
          const desc = cyc.isSelf
            ? `Self-reference cycle detected: "${code}" cannot be its own parent`
            : `Circular parent reference detected: ${cyc.path.join(" -> ")}`;
          const sug = cyc.isSelf
            ? `Leave ${fldLabel} blank for a root record, or choose a different parent.`
            : `Break the parent-child loop so at least one record is a root with a blank ${fldLabel}.`;
          errors.push({
            row: r.row,
            code: r.record_code,
            field: fldLabel,
            enteredValue: r.data?.[cyc.field?.key || selfFields[0].key] || code,
            description: desc,
            suggestion: sug,
            message: desc,
            details: [{ field: fldLabel, enteredValue: r.data?.[cyc.field?.key || selfFields[0].key] || code, description: desc, suggestion: sug }]
          });
        } else {
          acyclic.push(r);
        }
      }
      finalValidRows = acyclic;
    }
    const sorted = topologicalSortSelfRows(finalValidRows, schema, selfFields);
    finalValidRows = sorted.orderedRows;
  }

  errors.sort((a, b) => (Number(a.row) || 0) - (Number(b.row) || 0));
  const existingCount = finalValidRows.filter((r) => r.exists).length;
  const duplicateErrorsCount = errors.filter((e) => /duplicate code/i.test(e.description || e.message || "")).length;
  return {
    totalRows: rowCount,
    parsedRows: rowCount,
    headerRow: headerRowNum,
    sheetName: ws.name,
    matchedHeaders: Object.values(headerMap),
    validCount: finalValidRows.length,
    newCount: finalValidRows.length - existingCount,
    existingCount,
    inFileDuplicateCount: duplicateErrorsCount,
    errorCount: errors.length,
    validRows: finalValidRows,
    errors
  };
}

/**
 * Atomically imports parsed rows inside a single PostgreSQL transaction.
 * For self-referencing masters, rows are topologically sorted parent-first so
 * newly inserted parent record_ids are immediately resolved for child rows and
 * erp_master_relations edges are written in the same pass.
 */
async function importParsedRows(pool, cid, schema, opts = {}) {
  const mode = clean(opts.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
  const conflictMode = clean(opts.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
  const fileName = clean(opts.fileName || "upload.xlsx", 200);
  const userId = opts.userId || null;
  const importedBy = clean(opts.importedBy || "system", 120);
  const slug = schema.slug;
  const errors = Array.isArray(opts.errors) ? [...opts.errors] : [];
  const skipHistoryInsert = Boolean(opts.skipHistoryInsert);
  const totalRowsHint = Number(opts.totalRows) || 0;
  const parsedRowsHint = Number(opts.parsedRows) || totalRowsHint;
  let rowsToSave = Array.isArray(opts.rows) ? opts.rows : [];

  const selfFields = getSelfLookupFields(schema);
  const hasConnect = typeof pool.connect === "function";
  const client = hasConnect ? await pool.connect() : pool;
  let txOpen = false;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let batchId = null;
  const insertOrder = [];

  const CHUNK_SIZE = 50;
  try {
    await client.query("BEGIN");
    txOpen = true;
    await client.query("SET LOCAL lock_timeout = '5000'");
    await client.query("SET LOCAL statement_timeout = '90000'");

    const lookupCache = new Map();
    let existingDbSelfRows = [];
    let waves = null;
    if (selfFields.length) {
      const targetKeys = [...new Set(selfFields.map((f) => f.lookup))];
      const dbFull = await client.query(
        "SELECT record_id, record_code, record_name, data, status FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2",
        [cid, slug]
      );
      existingDbSelfRows = dbFull?.rows || [];
      const dbRecs = existingDbSelfRows.map((r) => ({
        id: String(r.record_id),
        code: r.record_code,
        name: r.record_name,
        status: r.status || "ACTIVE",
        display: `${r.record_code} - ${r.record_name}`
      }));
      for (const tk of targetKeys) {
        lookupCache.set(tk, { records: dbRecs, error: null });
      }

      // Base-validate and reject any cycles before inserting
      const prepared = [];
      for (const item of rowsToSave) {
        const checked = validateRecordInput(schema, item.data || item, item.status || mode, item.effective_date, { defaultStatus: mode });
        if (checked.errors.length) {
          const allDetails = [...checked.fieldErrors];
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
        prepared.push({
          row: item.row || 0,
          record_code: checked.record_code,
          record_name: checked.record_name,
          data: checked.data,
          status: mode === "DRAFT" ? "DRAFT" : checked.status,
          effective_date: checked.effective_date,
          evidence_ref: clean(item.evidence_ref, 160),
          remarks: clean(item.remarks, 1500),
          checked
        });
      }

      const cycleMap = detectSelfCycles(prepared, schema, selfFields, existingDbSelfRows);
      const acyclic = [];
      for (const p of prepared) {
        const cyc = cycleMap.get(String(p.record_code || "").toUpperCase());
        if (cyc) {
          const fldLabel = cyc.field?.label || selfFields[0].label;
          const desc = cyc.isSelf
            ? `Self-reference cycle detected: "${p.record_code}" cannot be its own parent`
            : `Circular parent reference detected: ${cyc.path.join(" -> ")}`;
          const sug = `Break the parent-child loop so at least one record is a root.`;
          errors.push({
            row: p.row,
            code: p.record_code,
            field: fldLabel,
            enteredValue: p.data?.[cyc.field?.key || selfFields[0].key] || p.record_code,
            description: desc,
            suggestion: sug,
            message: desc,
            details: [{ field: fldLabel, enteredValue: p.data?.[cyc.field?.key || selfFields[0].key] || p.record_code, description: desc, suggestion: sug }]
          });
        } else {
          acyclic.push(p);
        }
      }
      const sorted = topologicalSortSelfRows(acyclic, schema, selfFields);
      rowsToSave = sorted.orderedRows;
      waves = Array.isArray(sorted.levels) && sorted.levels.length ? sorted.levels : (rowsToSave.length ? [rowsToSave] : []);
    } else {
      waves = rowsToSave.length ? [rowsToSave] : [];
    }

    const upsertLookupCache = (recordId, code, name, statusVal) => {
      if (!selfFields.length || !recordId) return;
      const targetKeys = [...new Set(selfFields.map((f) => f.lookup))];
      const rec = {
        id: String(recordId),
        code,
        name,
        status: statusVal,
        display: `${code} - ${name}`
      };
      for (const tk of targetKeys) {
        const cur = lookupCache.get(tk) || { records: [], error: null };
        const idx = cur.records.findIndex((r) => String(r.code || "").toUpperCase() === code.toUpperCase());
        if (idx >= 0) cur.records[idx] = rec;
        else cur.records.push(rec);
        lookupCache.set(tk, cur);
      }
    };

    // Batch-prefetch ALL PIN-01, geo (city/state/district/country), and parent master lookups
    // across the entire batch/chunk BEFORE iterating rows (fixes row-1 single-PIN cache poisoning).
    await prefetchLookupsForRows(client, cid, schema, rowsToSave.map((item) => item.data || item), lookupCache);

    for (const wave of waves) {
      const waveReady = [];
      for (const item of wave) {
        const checked = item.checked || validateRecordInput(schema, item.data || item, item.status || mode, item.effective_date, { defaultStatus: mode });
        const fkCheck = await resolveAndValidateLookups(client, cid, schema, checked.data, lookupCache, "excel", {
          currentCode: checked.record_code
        });
        if (checked.errors.length || fkCheck.fieldErrs.length) {
          const allDetails = [...checked.fieldErrors, ...fkCheck.fieldErrs];
          const isFkOnly = !checked.fieldErrors.length && fkCheck.fieldErrs.length > 0;
          errors.push({
            row: item.row || "",
            code: checked.record_code,
            category: isFkOnly ? "FK Lookup" : "Validation",
            field: allDetails[0]?.field || "",
            enteredValue: allDetails[0]?.enteredValue || "",
            description: allDetails.map((d) => d.description).join("; "),
            suggestion: allDetails[0]?.suggestion || "",
            message: allDetails.map((d) => d.description).join("; "),
            details: allDetails
          });
          continue;
        }
        waveReady.push({
          row: item.row || "",
          checked,
          finalStatus: mode === "DRAFT" ? "DRAFT" : checked.status,
          evidence_ref: clean(item.evidence_ref, 160),
          remarks: clean(item.remarks, 1500),
          relations: fkCheck.relations
        });
      }

      // Deduplicate by record_code inside each chunk (PostgreSQL forbids updating the same row twice in one ON CONFLICT DO UPDATE statement)
      const deduped = [];
      const codeIndex = new Map();
      for (const r of waveReady) {
        const k = r.checked.record_code;
        if (codeIndex.has(k)) {
          skipped++;
          if (conflictMode === "update") {
            deduped[codeIndex.get(k)] = r;
          } else {
            errors.push({
              row: r.row || "",
              code: k,
              category: "Duplicate",
              field: schema.codeField,
              enteredValue: k,
              description: `Duplicate code "${k}" in same batch (skipped)`,
              suggestion: "Keep only one row per code or use Update Existing mode.",
              message: `Duplicate code "${k}" in same batch (skipped)`
            });
          }
        } else {
          codeIndex.set(k, deduped.length);
          deduped.push(r);
        }
      }

      for (let i = 0; i < deduped.length; i += CHUNK_SIZE) {
        const chunk = deduped.slice(i, i + CHUNK_SIZE);
        const byCode = new Map(chunk.map((c) => [c.checked.record_code, c]));
        const params = [cid, slug, userId];
        const valuesSql = chunk.map((c) => {
          const b = params.length;
          params.push(
            c.checked.record_code,
            c.checked.record_name,
            JSON.stringify(c.checked.data),
            c.finalStatus,
            c.checked.effective_date,
            c.evidence_ref,
            c.remarks
          );
          return `($1,$2,$${b + 1},$${b + 2},$${b + 3}::jsonb,$${b + 4},$${b + 5},$${b + 6},$${b + 7},$3,$3)`;
        });

        if (conflictMode === "skip") {
          const ins = await client.query(
            `INSERT INTO public.erp_std_master_records
             (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
             VALUES ${valuesSql.join(",")}
             ON CONFLICT (company_id, master_slug, record_code) DO NOTHING
             RETURNING record_id, record_code, record_name, status`,
            params
          );
          const returnedRows = ins.rows || [];
          inserted += returnedRows.length;
          skipped += (chunk.length - returnedRows.length);
          const relEntries = [];
          for (const row of returnedRows) {
            insertOrder.push(row.record_code);
            const src = byCode.get(row.record_code);
            relEntries.push({ recordId: row.record_id, relations: src?.relations || [] });
            upsertLookupCache(row.record_id, row.record_code, row.record_name, row.status);
          }
          if (relEntries.length) await syncRelationsBatch(client, cid, slug, relEntries);
        } else {
          const up = await client.query(
            `INSERT INTO public.erp_std_master_records
             (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
             VALUES ${valuesSql.join(",")}
             ON CONFLICT (company_id, master_slug, record_code) DO UPDATE SET
               record_name=EXCLUDED.record_name,
               data=EXCLUDED.data,
               status=EXCLUDED.status,
               effective_date=EXCLUDED.effective_date,
               evidence_ref=EXCLUDED.evidence_ref,
               remarks=EXCLUDED.remarks,
               updated_by=EXCLUDED.updated_by,
               updated_at=NOW()
             RETURNING record_id, record_code, record_name, status, (xmax = 0) AS inserted`,
            params
          );
          const relEntries = [];
          for (const row of up.rows || []) {
            if (row.inserted) inserted++;
            else updated++;
            insertOrder.push(row.record_code);
            const src = byCode.get(row.record_code);
            relEntries.push({ recordId: row.record_id, relations: src?.relations || [] });
            upsertLookupCache(row.record_id, row.record_code, row.record_name, row.status);
          }
          if (relEntries.length) await syncRelationsBatch(client, cid, slug, relEntries);
        }
      }
    }

    const computedTotal = inserted + updated + skipped + errors.length;
    const totalRows = Math.max(totalRowsHint, computedTotal);
    const parsedRows = Math.max(parsedRowsHint, computedTotal);
    const failedRows = errors.length;
    const batchStatus = failedRows === 0 ? "COMPLETED" : (inserted + updated > 0 ? "PARTIAL" : "FAILED");

    if (!skipHistoryInsert) {
      const bRes = await client.query(
        `INSERT INTO public.erp_std_master_import_batches
         (company_id, master_slug, file_name, import_mode, import_status,
          total_rows, parsed_rows, inserted_count, updated_count, skipped_count, error_count,
          inserted_rows, updated_rows, skipped_rows, failed_rows,
          chunk_count, completed_chunks, failed_chunks, batch_status, error_details, imported_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$8,$9,$10,$11,1,1,0,$12,$13::jsonb,$14,NOW())
         RETURNING batch_id`,
        [cid, slug, fileName, conflictMode, mode, totalRows, parsedRows, inserted, updated, skipped, failedRows, batchStatus, JSON.stringify(errors.slice(0, 2000)), importedBy]
      );
      batchId = bRes.rows?.[0]?.batch_id ? Number(bRes.rows[0].batch_id) : null;
    }

    await client.query("COMMIT");
    txOpen = false;
    excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
    return {
      batchId,
      batchStatus,
      total_rows: totalRows,
      parsed_rows: parsedRows,
      inserted_rows: inserted,
      updated_rows: updated,
      skipped_rows: skipped,
      failed_rows: failedRows,
      inserted,
      updated,
      skipped,
      errorCount: failedRows,
      errors,
      insertOrder
    };
  } catch (err) {
    if (txOpen) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    throw err;
  } finally {
    if (hasConnect && client && typeof client.release === "function") {
      client.release();
    }
  }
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
      const normTarget = sub.toUpperCase() === "PIN-01" ? "pin_code" : sub;
      const reqLimit = Number(sp.get("limit")) || 0;
      const cap = normTarget === "pin_code" ? 30 : 100;
      const effectiveLimit = reqLimit > 0 ? Math.min(reqLimit, cap) : cap;
      const lookupRes = await deps.fetchLookupResult(pool, cid, normTarget, {
        q,
        activeOnly: !includeInactive,
        limit: effectiveLimit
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
      if (slug === "enquiry_type" && typeof seedEnquiryTypesIfEmpty === "function") {
        await seedEnquiryTypesIfEmpty(pool, cid, user?.user_id || null);
      }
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
        if (sub2 && /^\d+$/.test(sub2) && parts[3] === "error-report") {
          const br = await pool.query(
            `SELECT error_details FROM public.erp_std_master_import_batches
             WHERE company_id=$1 AND master_slug=$2 AND batch_id=$3`,
            [cid, slug, Number(sub2)]
          );
          if (!br.rowCount) return deny(res, 404, "IMPORT BATCH NOT FOUND");
          const errs = Array.isArray(br.rows[0]?.error_details) ? br.rows[0].error_details : [];
          return await sendErrorReportWorkbook(res, schema, errs);
        }
        const r = await pool.query(
          `SELECT batch_id, file_name, import_mode, import_status,
                  total_rows,
                  COALESCE(NULLIF(parsed_rows, 0), total_rows) AS parsed_rows,
                  inserted_count, updated_count, skipped_count, error_count,
                  COALESCE(NULLIF(inserted_rows, 0), inserted_count) AS inserted_rows,
                  COALESCE(NULLIF(updated_rows, 0), updated_count) AS updated_rows,
                  COALESCE(NULLIF(skipped_rows, 0), skipped_count) AS skipped_rows,
                  COALESCE(NULLIF(failed_rows, 0), error_count) AS failed_rows,
                  COALESCE(chunk_count, 1) AS chunk_count,
                  COALESCE(completed_chunks, 1) AS completed_chunks,
                  COALESCE(failed_chunks, 0) AS failed_chunks,
                  batch_status, error_details, imported_by, created_at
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
        const expRes = await pool.query(
          `SELECT record_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_at, updated_at
           FROM public.erp_std_master_records
           WHERE company_id = $1 AND master_slug = $2
             AND ($3 = '' OR record_code ILIKE $3 || '%' OR record_name ILIKE '%' || $3 || '%' OR COALESCE(data->>'city_name','') ILIKE '%' || $3 || '%' OR COALESCE(data->>'district_name','') ILIKE '%' || $3 || '%')
             AND ($4 = '' OR status = $4)
           ORDER BY record_code ASC`,
          [cid, slug, effSearch, effStatus]
        );
        return await sendExportWorkbook(res, schema, expRes.rows.map(serializeRow), scopeLabel);
      }

      const rawPage = Number(qObj.get("page"));
      const rawLimit = Number(qObj.get("limit"));
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(Math.floor(rawLimit), 100) : 50;
      const offset = (page - 1) * limit;

      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total_count
         FROM public.erp_std_master_records
         WHERE company_id = $1 AND master_slug = $2
           AND ($3 = '' OR record_code ILIKE $3 || '%' OR record_name ILIKE '%' || $3 || '%' OR COALESCE(data->>'city_name','') ILIKE '%' || $3 || '%' OR COALESCE(data->>'district_name','') ILIKE '%' || $3 || '%')
           AND ($4 = '' OR status = $4)`,
        [cid, slug, effSearch, effStatus]
      );
      const totalCount = Number(countRes.rows?.[0]?.total_count) || 0;
      const r = await pool.query(
        `SELECT record_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_at, updated_at
         FROM public.erp_std_master_records
         WHERE company_id = $1 AND master_slug = $2
           AND ($3 = '' OR record_code ILIKE $3 || '%' OR record_name ILIKE '%' || $3 || '%' OR COALESCE(data->>'city_name','') ILIKE '%' || $3 || '%' OR COALESCE(data->>'district_name','') ILIKE '%' || $3 || '%')
           AND ($4 = '' OR status = $4)
         ORDER BY record_code ASC
         LIMIT $5 OFFSET $6`,
        [cid, slug, effSearch, effStatus, limit, offset]
      );
      const rows = r.rows.map(serializeRow);
      const totalPages = Math.max(1, Math.ceil(totalCount / limit));
      return sendJson(res, 200, { success: true, rows, schema, totalCount, page, limit, totalPages });
    }

    if (req.method === "POST") {
      const body = await readBody(req, 12 * 1024 * 1024);

      if (sub === "bulk-delete") {
        const rawIds = Array.isArray(body.ids) ? body.ids : [];
        const ids = [...new Set(rawIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one record to delete");
        const blockedById = new Map();
        for (let i = 0; i < ids.length; i += 500) {
          const chunk = ids.slice(i, i + 500);
          const refRes = await pool.query(
            `SELECT target_id, source_slug, COUNT(*)::int AS ref_count
             FROM public.erp_master_relations
             WHERE company_id=$1 AND target_master=$2 AND target_id=ANY($3::text[])
             GROUP BY target_id, source_slug`,
            [cid, slug, chunk.map(String)]
          );
          for (const rr of refRes.rows || []) {
            const k = Number(rr.target_id);
            if (!blockedById.has(k)) blockedById.set(k, []);
            blockedById.get(k).push(`${BY_SLUG[rr.source_slug]?.title || rr.source_slug} (${rr.ref_count})`);
          }
        }
        const deletableIds = ids.filter((id) => !blockedById.has(id));
        const skipped = ids
          .filter((id) => blockedById.has(id))
          .map((id) => ({ id, reason: `Referenced by: ${blockedById.get(id).join(", ")}` }));
        let deletedCount = 0;
        let deletedCodes = [];
        for (let i = 0; i < deletableIds.length; i += 500) {
          const chunk = deletableIds.slice(i, i + 500);
          await pool.query(
            "DELETE FROM public.erp_master_relations WHERE company_id=$1 AND source_slug=$2 AND source_record_id=ANY($3::bigint[])",
            [cid, slug, chunk]
          );
          const del = await pool.query(
            "DELETE FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 AND record_id=ANY($3::bigint[]) RETURNING record_id, record_code",
            [cid, slug, chunk]
          );
          deletedCount += del.rowCount;
          deletedCodes.push(...del.rows.map((x) => x.record_code));
        }
        if (deletedCount > 0) excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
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

      if (sub === "bulk-status") {
        const rawIds = Array.isArray(body.ids) ? body.ids : [];
        const ids = [...new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isSafeInteger(n) && n > 0))];
        const nextStatus = clean(body.status, 16).toUpperCase();
        if (!ids.length) {
          return sendJson(res, 400, { success: false, error: "Select at least one valid record to change status", message: "Select at least one valid record to change status" });
        }
        if (!["ACTIVE", "DRAFT", "INACTIVE"].includes(nextStatus)) {
          return sendJson(res, 400, { success: false, error: "Invalid status. Allowed: ACTIVE, DRAFT, INACTIVE", message: "Invalid status. Allowed: ACTIVE, DRAFT, INACTIVE" });
        }
        const rawUid = Number(user?.user_id);
        const actorId = Number.isSafeInteger(rawUid) && rawUid > 0 ? rawUid : null;
        const upd = await pool.query(
          `UPDATE public.erp_std_master_records
           SET status = $1, updated_by = $2, updated_at = NOW()
           WHERE company_id = $3 AND master_slug = $4 AND record_id = ANY($5::bigint[])
           RETURNING record_id, record_code`,
          [nextStatus, actorId, cid, slug, ids]
        );
        const updatedRows = upd.rows || [];
        const updatedIds = updatedRows.map((x) => Number(x.record_id));
        const updatedCodes = updatedRows.map((x) => x.record_code);
        if (updatedIds.length > 0) excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
        return sendJson(res, 200, {
          success: true,
          status: nextStatus,
          updatedCount: upd.rowCount ?? updatedIds.length,
          ids: updatedIds,
          updatedCodes,
          message: `Updated ${upd.rowCount ?? updatedIds.length} record(s) to ${nextStatus}.`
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

      if (sub === "excel" && sub2 === "import-start") {
        const mode = clean(body.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
        const conflictMode = clean(body.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
        const fileName = clean(body.fileName || "upload.xlsx", 200);
        const totalRows = Math.max(0, Number(body.totalRows) || 0);
        const parsedRows = Math.max(totalRows, Number(body.parsedRows) || 0);
        const chunkCount = Math.max(0, Number(body.chunkCount) || 0);
        const initialErrors = Array.isArray(body.initialErrors) ? body.initialErrors.slice(0, 2000) : [];
        const bRes = await pool.query(
          `INSERT INTO public.erp_std_master_import_batches
           (company_id, master_slug, file_name, import_mode, import_status,
            total_rows, parsed_rows, inserted_count, updated_count, skipped_count, error_count,
            inserted_rows, updated_rows, skipped_rows, failed_rows,
            chunk_count, completed_chunks, failed_chunks, batch_status, error_details, imported_by, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,0,$8,0,0,0,$8,$9,0,0,'RUNNING',$10::jsonb,$11,NOW())
           RETURNING batch_id`,
          [cid, slug, fileName, conflictMode, mode, totalRows, parsedRows, initialErrors.length, chunkCount, JSON.stringify(initialErrors), actorLabel(user)]
        );
        return sendJson(res, 200, {
          success: true,
          batchId: Number(bRes.rows[0].batch_id),
          chunkCount,
          total_rows: totalRows,
          parsed_rows: parsedRows
        });
      }

      if (sub === "excel" && sub2 === "import-chunk") {
        const batchId = Number(body.batchId) || 0;
        const chunkIndex = Number(body.chunkIndex) || 0;
        const mode = clean(body.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
        const conflictMode = clean(body.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
        const chunkRows = Array.isArray(body.rows) ? body.rows : [];
        if (!chunkRows.length) return deny(res, 400, "Chunk contains no rows");

        const result = await importParsedRows(pool, cid, schema, {
          rows: chunkRows,
          errors: [],
          importStatus: mode,
          conflictMode,
          fileName: clean(body.fileName || "upload.xlsx", 200),
          userId: user?.user_id || null,
          importedBy: actorLabel(user),
          skipHistoryInsert: true
        });
        if (batchId > 0) {
          await pool.query(
            `UPDATE public.erp_std_master_import_batches
             SET inserted_count = inserted_count + $1,
                 inserted_rows = inserted_rows + $1,
                 updated_count = updated_count + $2,
                 updated_rows = updated_rows + $2,
                 skipped_count = skipped_count + $3,
                 skipped_rows = skipped_rows + $3,
                 error_count = error_count + $4,
                 failed_rows = failed_rows + $4,
                 completed_chunks = completed_chunks + 1,
                 error_details = (COALESCE(error_details, '[]'::jsonb) || $5::jsonb),
                 updated_at = NOW()
             WHERE company_id = $6 AND master_slug = $7 AND batch_id = $8`,
            [result.inserted, result.updated, result.skipped, result.errorCount, JSON.stringify((result.errors || []).slice(0, 500)), cid, slug, batchId]
          );
        }
        return sendJson(res, 200, {
          success: true,
          batchId: batchId || null,
          chunkIndex,
          inserted: result.inserted,
          updated: result.updated,
          skipped: result.skipped,
          failed: result.errorCount,
          errorCount: result.errorCount,
          errors: result.errors
        });
      }

      if (sub === "excel" && sub2 === "import-finish") {
        const batchId = Number(body.batchId) || 0;
        const totalRows = Math.max(0, Number(body.totalRows) || 0);
        const parsedRows = Math.max(totalRows, Number(body.parsedRows) || 0);
        const inserted = Math.max(0, Number(body.inserted) || 0);
        const updated = Math.max(0, Number(body.updated) || 0);
        const skipped = Math.max(0, Number(body.skipped) || 0);
        const failedChunks = Math.max(0, Number(body.failedChunks) || 0);
        const completedChunks = Math.max(0, Number(body.completedChunks) || 0);
        const chunkCount = Math.max(1, Number(body.chunkCount) || completedChunks + failedChunks || 1);
        const allErrors = Array.isArray(body.errors) ? body.errors.slice(0, 2000) : [];
        const failedRows = Math.max(allErrors.length, Number(body.failed) || 0);
        const batchStatus = (failedRows === 0 && failedChunks === 0)
          ? "COMPLETED"
          : (inserted + updated > 0 ? "PARTIAL" : "FAILED");

        if (batchId > 0) {
          await pool.query(
            `UPDATE public.erp_std_master_import_batches
             SET total_rows = $1,
                 parsed_rows = $2,
                 inserted_count = $3,
                 inserted_rows = $3,
                 updated_count = $4,
                 updated_rows = $4,
                 skipped_count = $5,
                 skipped_rows = $5,
                 error_count = $6,
                 failed_rows = $6,
                 chunk_count = $7,
                 completed_chunks = $8,
                 failed_chunks = $9,
                 batch_status = $10,
                 error_details = $11::jsonb,
                 updated_at = NOW()
             WHERE company_id = $12 AND master_slug = $13 AND batch_id = $14`,
            [totalRows, parsedRows, inserted, updated, skipped, failedRows, chunkCount, completedChunks, failedChunks, batchStatus, JSON.stringify(allErrors), cid, slug, batchId]
          );
        }
        excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
        return sendJson(res, 200, {
          success: true,
          batchId: batchId || null,
          batchStatus,
          total_rows: totalRows,
          parsed_rows: parsedRows,
          inserted_rows: inserted,
          updated_rows: updated,
          skipped_rows: skipped,
          failed_rows: failedRows,
          inserted,
          updated,
          skipped,
          errorCount: failedRows,
          errors: allErrors
        });
      }

      if (sub === "excel" && sub2 === "import") {
        const mode = clean(body.importStatus || "DRAFT", 16).toUpperCase() === "ACTIVE" ? "ACTIVE" : "DRAFT";
        const conflictMode = clean(body.conflictMode || "skip", 16).toLowerCase() === "update" ? "update" : "skip";
        const fileName = clean(body.fileName || "upload.xlsx", 200);
        let rowsToSave = Array.isArray(body.rows) ? body.rows : [];
        let errors = Array.isArray(body.errors) ? [...body.errors] : [];
        let totalRowsHint = Number(body.totalRows) || 0;
        let parsedRowsHint = Number(body.parsedRows) || totalRowsHint;
        if (body.workbookBase64 && !rowsToSave.length) {
          const parsed = await parseUploadedWorkbook(pool, cid, schema, body.workbookBase64, mode);
          if (parsed.error) return deny(res, 400, parsed.error);
          rowsToSave = parsed.validRows;
          errors = parsed.errors;
          totalRowsHint = parsed.totalRows;
          parsedRowsHint = parsed.parsedRows;
        }
        if (!rowsToSave.length) return deny(res, 400, "No valid rows to import");

        const result = await importParsedRows(pool, cid, schema, {
          rows: rowsToSave,
          errors,
          totalRows: totalRowsHint,
          parsedRows: parsedRowsHint,
          importStatus: mode,
          conflictMode,
          fileName,
          userId: user?.user_id || null,
          importedBy: actorLabel(user)
        });

        return sendJson(res, 200, {
          success: true,
          batchId: result.batchId,
          batchStatus: result.batchStatus,
          total_rows: result.total_rows,
          parsed_rows: result.parsed_rows,
          inserted_rows: result.inserted_rows,
          updated_rows: result.updated_rows,
          skipped_rows: result.skipped_rows,
          failed_rows: result.failed_rows,
          inserted: result.inserted,
          updated: result.updated,
          skipped: result.skipped,
          errorCount: result.errorCount,
          errors: result.errors
        });
      }

      // Single record create / update
      const checked = validateRecordInput(schema, body.data || body, body.status, body.effective_date, { defaultStatus: "ACTIVE" });
      if (checked.errors.length) return deny(res, 400, checked.errors.join(" · "));

      const lookupCache = new Map();
      const fkCheck = await resolveAndValidateLookups(pool, cid, schema, checked.data, lookupCache, "strict", {
        currentCode: checked.record_code
      });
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
        try {
          r = await pool.query(
            `INSERT INTO public.erp_std_master_records
             (company_id, master_slug, record_code, record_name, data, status, effective_date, evidence_ref, remarks, created_by, updated_by)
             VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$10)
             RETURNING *`,
            [cid, slug, checked.record_code, checked.record_name, JSON.stringify(checked.data), checked.status, checked.effective_date, evidenceRef, remarks, user?.user_id || null]
          );
        } catch (insErr) {
          if (insErr?.code === "23505" && slug === "pin_code") {
            const ex = await pool.query(
              `SELECT * FROM public.erp_std_master_records
               WHERE company_id=$1 AND master_slug='pin_code' AND record_code=$2
               LIMIT 1`,
              [cid, checked.record_code]
            );
            const existingRow = ex.rowCount ? serializeRow(ex.rows[0]) : null;
            return sendJson(res, 409, {
              success: false,
              code: "DUPLICATE_PIN",
              error: `PIN ${checked.record_code} already exists in PIN-01.`,
              message: `PIN ${checked.record_code} already exists in PIN-01.`,
              existingRow
            });
          }
          throw insErr;
        }
      }
      try {
        await syncRelations(pool, cid, slug, r.rows[0].record_id, fkCheck.relations);
      } catch (relErr) {
        console.warn("RELATIONS SYNC WARNING:", relErr.message);
      }
      excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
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
        excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
        return sendJson(res, 200, { success: true, deletedCount: 1, deletedCode: d.rows[0].record_code });
      }
      const r = await pool.query(
        "UPDATE public.erp_std_master_records SET status='INACTIVE', updated_at=NOW(), updated_by=$3 WHERE company_id=$1 AND master_slug=$2 AND record_id=$4 RETURNING record_id",
        [cid, slug, user?.user_id || null, id]
      );
      if (!r.rowCount) return deny(res, 404, "RECORD NOT FOUND");
      excelCache.invalidatePrefix(`std-template:${cid}:${slug}:`);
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
    const detail = clean(e?.message || "Unexpected database error", 300);
    const errMsg = e?.code ? `STANDARD MASTER REQUEST FAILED (${e.code}): ${detail}` : `STANDARD MASTER REQUEST FAILED: ${detail}`;
    return sendJson(res, 500, { success: false, error: errMsg, message: errMsg, code: e?.code || "STD_MASTER_ERROR" });
  }
}

module.exports = {
  handle,
  ensureSchema,
  parseUploadedWorkbook,
  importParsedRows,
  detectSelfCycles,
  topologicalSortSelfRows,
  isSelfLookupField
};
