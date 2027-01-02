"use strict";

const ExcelJS = require("exceljs");
const { SCHEMAS, BY_SLUG } = require("./std-masters-schema");

const GROUP_NAMES = {
  "01": "Organization & Administration",
  "02": "Accounting & Finance",
  "03": "Customer & Business Partner",
  "04": "Vendor & Supplier",
  "05": "Vehicle & Fleet",
  "06": "Vehicle Compliance",
  "07": "Driver & Manpower",
  "08": "Transport & Trip",
  "09": "Fuel Management",
  "10": "Maintenance & Repair",
  "11": "Tyre Management",
  "12": "Inventory & Stores",
  "13": "Toll & Expense",
  "14": "Location & Infrastructure",
  "15": "Accident, Claims & Risk",
  "16": "Document & Notification"
};

// External core ERP master lookup definitions (mapped to real PostgreSQL tables)
const EXTERNAL_LOOKUPS = {
  company: {
    code: "CMP-01",
    title: "Company Master",
    fkTable: "public.company_master(company_id)",
    sheetName: "COMPANY_LOOKUP"
  },
  branch: {
    code: "BRN-01",
    title: "Branch Master",
    fkTable: "public.branch_master(branch_id)",
    sheetName: "BRANCH_LOOKUP"
  },
  department: {
    code: "DEP-01",
    title: "Department Master",
    fkTable: "public.erp_department_master(department_id)",
    sheetName: "DEPARTMENT_LOOKUP"
  },
  employee: {
    code: "EMP-01",
    title: "Employee Master",
    fkTable: "public.employees(employee_id)",
    sheetName: "EMPLOYEE_LOOKUP"
  },
  driver: {
    code: "EMP-01",
    title: "Driver / Employee Master",
    fkTable: "public.employees(employee_id)",
    sheetName: "DRIVER_LOOKUP"
  },
  gl_account: {
    code: "GL-01",
    title: "Chart of Accounts (GL) Master",
    fkTable: "public.gl_accounts(id)",
    sheetName: "GL_ACCOUNT_LOOKUP"
  },
  gst_rate: {
    code: "GST-001",
    title: "GST Rate Master",
    fkTable: "public.tcm_gst_service_item(id)",
    sheetName: "GST_RATE_LOOKUP"
  },
  party_customer: {
    code: "PRT-01",
    title: "Customer (Party) Master",
    fkTable: "public.party_master(party_id)",
    roleCode: "CUSTOMER",
    sheetName: "CUSTOMER_LOOKUP"
  },
  party_vendor: {
    code: "PRT-01",
    title: "Vendor / Supplier (Party) Master",
    fkTable: "public.party_master(party_id)",
    roleCode: "SUPPLIER",
    sheetName: "VENDOR_LOOKUP"
  },
  party_consignor: {
    code: "PRT-01",
    title: "Consignor (Party) Master",
    fkTable: "public.party_master(party_id)",
    roleCode: "CONSIGNOR",
    sheetName: "CONSIGNOR_LOOKUP"
  },
  party_consignee: {
    code: "PRT-01",
    title: "Consignee (Party) Master",
    fkTable: "public.party_master(party_id)",
    roleCode: "CONSIGNEE",
    sheetName: "CONSIGNEE_LOOKUP"
  },
  party_transporter: {
    code: "PRT-01",
    title: "Transporter (Party) Master",
    fkTable: "public.party_master(party_id)",
    roleCode: "TRANSPORTER",
    sheetName: "TRANSPORTER_LOOKUP"
  },
  vehicle: {
    code: "VHC-01",
    title: "Vehicle Master",
    fkTable: "public.erp_vehicles(vehicle_id)",
    sheetName: "VEHICLE_LOOKUP"
  },
  vehicle_register: {
    code: "VHC-REG",
    title: "Vehicle Register",
    fkTable: "public.erp_vehicles(vehicle_id)",
    sheetName: "VEHICLE_REG_LOOKUP"
  },
  party_master: {
    code: "PRT-01",
    title: "Party Master (Unified Partner)",
    fkTable: "public.party_master(party_id)",
    sheetName: "PARTY_LOOKUP"
  },
  tax_tds_tcs: {
    code: "TAX-01",
    title: "Income Tax (TDS / TCS) Master",
    fkTable: "public.tax_section_master(id)",
    sheetName: "TAX_TDS_TCS_LOOKUP"
  },
  tax_classification: {
    code: "TCM-01",
    title: "Tax Classification Hub",
    fkTable: "public.tcm_gst_service_item(id)",
    sheetName: "TAX_CLASS_LOOKUP"
  },
  lead_source: {
    code: "LSM-01",
    title: "Lead Source Master",
    fkTable: "public.lead_sources(source_id)",
    sheetName: "LEAD_SOURCE_LOOKUP"
  },
  admin_rbac: {
    code: "ADM-01",
    title: "User / Role / Permission Master",
    fkTable: "public.erp_roles(role_id)",
    sheetName: "ROLE_LOOKUP"
  }
};

function clean(v, max = 240) {
  return String(v ?? "").trim().slice(0, max);
}

function safeSheetName(raw, usedSet) {
  let base = String(raw || "LOOKUP")
    .toUpperCase()
    .replace(/[\\/*?:\[\]']/g, "_")
    .replace(/[^A-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 28) || "LOOKUP";
  let candidate = base;
  let i = 2;
  while (usedSet.has(candidate)) {
    const suffix = `_${i++}`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  usedSet.add(candidate);
  return candidate;
}

function describeLookupTarget(target) {
  if (EXTERNAL_LOOKUPS[target]) {
    return {
      target,
      isExternal: true,
      code: EXTERNAL_LOOKUPS[target].code,
      title: EXTERNAL_LOOKUPS[target].title,
      slug: null,
      fkTable: EXTERNAL_LOOKUPS[target].fkTable,
      sheetName: EXTERNAL_LOOKUPS[target].sheetName
    };
  }
  if (BY_SLUG[target]) {
    const sc = BY_SLUG[target];
    return {
      target,
      isExternal: false,
      code: sc.code,
      title: sc.title,
      slug: sc.slug,
      fkTable: `public.erp_std_master_records(${sc.slug})`,
      sheetName: `${sc.code}_LOOKUP`.replace(/[^A-Z0-9_]/g, "_")
    };
  }
  return {
    target,
    isExternal: true,
    code: "",
    title: target,
    slug: null,
    fkTable: "—",
    sheetName: `${target}_LOOKUP`.toUpperCase().slice(0, 28)
  };
}

async function safeQuery(pool, sql, params, label = "lookup") {
  try {
    const r = await pool.query(sql, params);
    return { rows: r.rows || [], error: null };
  } catch (err) {
    const msg = err?.message || String(err);
    console.warn(`LOOKUP QUERY WARNING [${label}]:`, err?.code || "", msg);
    return { rows: [], error: { code: err?.code || "QUERY_ERROR", message: msg } };
  }
}

function normalizeStatus(raw) {
  const s = clean(raw, 24).toUpperCase();
  if (s === "ACTIVE" || s === "TRUE" || s === "OPEN") return "ACTIVE";
  if (s === "DRAFT" || s === "PENDING") return "DRAFT";
  if (s === "INACTIVE" || s === "FALSE" || s === "CLOSED") return "INACTIVE";
  return s || "ACTIVE";
}

function filterLookupRecords(records, q) {
  const term = clean(q, 120).toLowerCase();
  if (!term) return records;
  return records.filter((r) =>
    String(r.id).toLowerCase().includes(term) ||
    String(r.code || "").toLowerCase().includes(term) ||
    String(r.name || "").toLowerCase().includes(term)
  );
}

/**
 * Returns rich lookup result: { records: [{ id, code, name, status, display }], error }
 * Supports ID, Code, and Name partial search and surfaces SQL errors cleanly.
 */
async function fetchLookupResult(pool, cid, target, opts = {}) {
  const q = clean(opts.q, 120);
  const activeOnly = Boolean(opts.activeOnly);
  const limit = Math.min(Math.max(Number(opts.limit) || 500, 1), 1000);
  let res = { rows: [], error: null };

  if (target === "company") {
    res = await safeQuery(
      pool,
      "SELECT company_id AS id, COALESCE(NULLIF(trade_display_name,''), 'CMP-' || company_id::text) AS code, company_legal_name AS name, 'ACTIVE' AS status FROM public.company_master ORDER BY company_legal_name LIMIT 300",
      [],
      target
    );
  } else if (target === "branch") {
    res = await safeQuery(
      pool,
      "SELECT branch_id AS id, COALESCE(branch_code, 'BRN-' || branch_id::text) AS code, branch_name AS name, CASE WHEN is_active THEN 'ACTIVE' ELSE 'INACTIVE' END AS status FROM public.branch_master WHERE company_id=$1 ORDER BY is_default DESC, branch_name LIMIT 500",
      [cid],
      target
    );
  } else if (target === "department") {
    res = await safeQuery(
      pool,
      "SELECT department_id AS id, department_code AS code, department_name AS name, status FROM public.erp_department_master WHERE company_id=$1 ORDER BY department_name LIMIT 500",
      [cid],
      target
    );
  } else if (target === "employee" || target === "driver") {
    res = await safeQuery(
      pool,
      `SELECT employee_id AS id, employee_code AS code, employee_name AS name,
              COALESCE(status, 'Active') AS status, COALESCE(designation,'') AS meta
       FROM public.employees WHERE company_id=$1 ORDER BY employee_name LIMIT 800`,
      [cid],
      target
    );
  } else if (target === "gl_account") {
    res = await safeQuery(
      pool,
      "SELECT id, gl_code AS code, account_name AS name, status FROM public.gl_accounts WHERE company_id=$1 AND is_group=FALSE ORDER BY gl_code LIMIT 800",
      [cid],
      target
    );
  } else if (target === "gst_rate") {
    res = await safeQuery(
      pool,
      `SELECT MIN(id) AS id,
              'GST-' || TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM igst_rate::text)) AS code,
              TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM igst_rate::text)) || '%' AS name,
              'ACTIVE' AS status
       FROM public.tcm_gst_service_item
       WHERE company_id=$1 AND igst_rate IS NOT NULL
       GROUP BY igst_rate ORDER BY igst_rate LIMIT 100`,
      [cid],
      target
    );
  } else if (EXTERNAL_LOOKUPS[target]?.roleCode) {
    const role = EXTERNAL_LOOKUPS[target].roleCode;
    res = await safeQuery(
      pool,
      `SELECT DISTINCT pm.party_id AS id,
              COALESCE(NULLIF(pm.party_code,''), 'PRT-' || pm.party_id::text) AS code,
              pm.legal_name AS name,
              COALESCE(pm.party_status, 'Active') AS status
       FROM public.party_master pm
       INNER JOIN public.party_roles pr ON pr.company_id=pm.company_id AND pr.party_id=pm.party_id AND pr.is_active=TRUE
       WHERE pm.company_id=$1 AND pr.role_code=$2
       ORDER BY pm.legal_name LIMIT 800`,
      [cid, role],
      target
    );
  } else if (target === "vehicle" || target === "vehicle_register") {
    res = await safeQuery(
      pool,
      `SELECT v.vehicle_id AS id,
              COALESCE(NULLIF(c.reg_no,''), NULLIF(v.vehicle_code,''), 'VHC-' || v.vehicle_id::text) AS code,
              COALESCE(NULLIF(TRIM(CONCAT(COALESCE(v.manufacturer,''), ' ', COALESCE(v.variant_model,''))),''), NULLIF(c.reg_no,''), v.vehicle_code) AS name,
              CASE WHEN COALESCE(v.is_active, TRUE) THEN 'ACTIVE' ELSE 'INACTIVE' END AS status
       FROM public.erp_vehicles v
       LEFT JOIN public.erp_vehicle_compliance c ON c.company_id=v.company_id AND c.vehicle_id=v.vehicle_id
       WHERE v.company_id=$1
       ORDER BY code, name LIMIT 800`,
      [cid],
      target
    );
  } else if (target === "party_master") {
    res = await safeQuery(
      pool,
      `SELECT pm.party_id AS id,
              COALESCE(NULLIF(pm.party_code,''), 'PRT-' || pm.party_id::text) AS code,
              pm.legal_name AS name,
              COALESCE(pm.party_status, 'Active') AS status
       FROM public.party_master pm
       WHERE pm.company_id=$1
       ORDER BY pm.legal_name LIMIT 800`,
      [cid],
      target
    );
  } else if (target === "tax_tds_tcs") {
    res = await safeQuery(
      pool,
      `SELECT id,
              code,
              COALESCE(NULLIF(TRIM(CONCAT(COALESCE(old_section,''), CASE WHEN COALESCE(new_section_2025,'') <> '' THEN ' / ' || new_section_2025 ELSE '' END)), ''), NULLIF(nature_of_payment,''), code) AS name,
              CASE WHEN COALESCE(is_active, TRUE) THEN 'ACTIVE' ELSE 'INACTIVE' END AS status
       FROM public.tax_section_master
       ORDER BY category, code LIMIT 800`,
      [],
      target
    );
  } else if (target === "tax_classification") {
    res = await safeQuery(
      pool,
      `SELECT id,
              record_code AS code,
              COALESCE(NULLIF(classification_name,''), record_code) AS name,
              CASE WHEN COALESCE(is_active, TRUE) THEN 'ACTIVE' ELSE 'INACTIVE' END AS status
       FROM public.tcm_gst_service_item
       WHERE company_id=$1
       ORDER BY record_code LIMIT 800`,
      [cid],
      target
    );
  } else if (target === "lead_source") {
    res = await safeQuery(
      pool,
      `SELECT source_id AS id,
              source_code AS code,
              source_name AS name,
              COALESCE(status, 'Active') AS status
       FROM public.lead_sources
       WHERE company_id=$1
       ORDER BY source_name LIMIT 500`,
      [cid],
      target
    );
  } else if (target === "admin_rbac") {
    res = await safeQuery(
      pool,
      `SELECT role_id AS id,
              'ROLE-' || role_id::text AS code,
              role_name AS name,
              CASE WHEN COALESCE(is_active, TRUE) THEN 'ACTIVE' ELSE 'INACTIVE' END AS status
       FROM public.erp_roles
       WHERE company_id=$1
       ORDER BY role_name LIMIT 500`,
      [cid],
      target
    );
  } else if (target === "pin_code") {
    const pinCap = opts.allowTemplateCap ? Math.min(Math.max(Number(opts.limit) || 50, 1), 50) : Math.min(Math.max(Number(opts.limit) || 30, 1), 30);
    res = await safeQuery(
      pool,
      `SELECT record_id AS id, record_code AS code, record_name AS name, status, data
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'pin_code'
         AND ($2 = '' OR record_code ILIKE $2 || '%' OR record_name ILIKE '%' || $2 || '%' OR COALESCE(data->>'city_name','') ILIKE '%' || $2 || '%' OR COALESCE(data->>'district_name','') ILIKE '%' || $2 || '%')
         AND ($3 = FALSE OR status <> 'INACTIVE')
       ORDER BY record_code ASC
       LIMIT $4`,
      [cid, q, activeOnly, pinCap],
      target
    );
  } else if (["city", "state", "district", "country"].includes(target)) {
    const geoExpr = target === "city"
      ? "COALESCE(NULLIF(data->>'city_name',''), NULLIF(data->>'city',''), '')"
      : target === "state"
        ? "COALESCE(NULLIF(data->>'state_name',''), NULLIF(data->>'state',''), '')"
        : target === "district"
          ? "COALESCE(NULLIF(data->>'district_name',''), NULLIF(data->>'district',''), '')"
          : "COALESCE(NULLIF(data->>'country_name',''), NULLIF(data->>'country',''), 'India')";
    const geoCap = Math.min(limit, 100);
    res = await safeQuery(
      pool,
      `SELECT DISTINCT ON (LOWER(${geoExpr}))
              record_id AS id, record_code AS code, ${geoExpr} AS name, status, data
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'pin_code'
         AND ${geoExpr} <> ''
         AND ($2 = '' OR ${geoExpr} ILIKE '%' || $2 || '%' OR record_code ILIKE $2 || '%')
         AND ($3 = FALSE OR status <> 'INACTIVE')
       ORDER BY LOWER(${geoExpr}), record_code ASC
       LIMIT $4`,
      [cid, q, activeOnly, geoCap],
      target
    );
    const derived = (res.rows || []).map((r) => {
      const d = r.data && typeof r.data === "object" ? r.data : {};
      const label = clean(r.name, 180);
      return {
        id: r.id,
        code: target === "state" ? (d.state_code || label) : target === "country" ? (d.country_iso || "IN") : (d.pin_code || r.code),
        name: label,
        status: normalizeStatus(r.status),
        data: d
      };
    });
    res = { rows: derived, error: res.error };
  } else if (BY_SLUG[target]) {
    res = await safeQuery(
      pool,
      "SELECT record_id AS id, record_code AS code, record_name AS name, status, data FROM public.erp_std_master_records WHERE company_id=$1 AND master_slug=$2 ORDER BY record_name, record_code LIMIT 1000",
      [cid, target],
      target
    );
  } else {
    return { records: [], error: { code: "UNKNOWN_TARGET", message: `Unknown lookup target "${target}"` } };
  }

  let normalized = (res.rows || []).map((r) => {
    const rawIdStr = String(r.id ?? "").trim();
    const isIntId = /^\d+$/.test(rawIdStr) && Number.isSafeInteger(Number(rawIdStr));
    const normId = isIntId ? Number(rawIdStr) : rawIdStr;
    const code = clean(r.code, 80);
    const name = clean(r.name, 240);
    const status = normalizeStatus(r.status);
    const meta = r.data && typeof r.data === "object" ? r.data : null;
    return {
      id: normId,
      code,
      name,
      status,
      ...(meta ? { meta } : {}),
      display: code && name && code !== name ? `${code} | ${name}` : (name || code || rawIdStr)
    };
  });

  if (activeOnly) normalized = normalized.filter((r) => r.status !== "INACTIVE");
  if (q) normalized = filterLookupRecords(normalized, q);
  return { records: normalized.slice(0, limit), error: res.error };
}

/**
 * Returns rich lookup records: [{ id, code, name, status, display }]
 * Backward-compatible array wrapper around fetchLookupResult.
 */
async function fetchLookupRecords(pool, cid, target, opts = {}) {
  const result = await fetchLookupResult(pool, cid, target, opts);
  return result.records;
}

const PIN_LOOKUP_NOTE = "Enter any 6-digit PIN Code in the data sheet — server links directly against PostgreSQL PIN-01 (19,250+ records) on upload; District, City, State, Country & Currency auto-fill from PIN-01.";

/**
 * Targeted lookup for specific PIN codes (e.g. Excel import & single-record validation).
 * Uses WHERE record_code = ANY($2::text[]) — never scans or loads all 19,250 rows.
 */
async function fetchPinCodesByCodes(pool, cid, rawCodes = []) {
  const codes = [...new Set((rawCodes || []).map((v) => {
    const s = clean(v, 80).replace(/\.0+$/, "");
    const digits = s.replace(/\s+/g, "");
    return /^\d{1,6}$/.test(digits) && digits.length <= 6 && s.length <= 10 ? digits.padStart(6, "0") : s;
  }).filter(Boolean))];
  if (!codes.length) return { records: [], error: null };
  const records = [];
  let lastError = null;
  const BATCH = 500;
  for (let i = 0; i < codes.length; i += BATCH) {
    const slice = codes.slice(i, i + BATCH);
    const res = await safeQuery(
      pool,
      `SELECT record_id AS id, record_code AS code, record_name AS name, status, data
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'pin_code' AND record_code = ANY($2::text[])`,
      [cid, slice],
      "pin_code_by_codes"
    );
    if (res.error) lastError = res.error;
    for (const r of res.rows || []) {
      const rawIdStr = String(r.id ?? "").trim();
      const isIntId = /^\d+$/.test(rawIdStr) && Number.isSafeInteger(Number(rawIdStr));
      const normId = isIntId ? Number(rawIdStr) : rawIdStr;
      const code = clean(r.code, 80);
      const name = clean(r.name, 240);
      const status = normalizeStatus(r.status);
      const meta = r.data && typeof r.data === "object" ? r.data : null;
      records.push({
        id: normId,
        code,
        name,
        status,
        ...(meta ? { meta } : {}),
        display: code && name && code !== name ? `${code} | ${name}` : (name || code || rawIdStr)
      });
    }
  }
  return { records, error: lastError };
}

/**
 * Targeted batch lookup for PIN-01-derived geo fields (city, state, district, country).
 * Avoids the alphabetical LIMIT 100 cap so bulk imports across all Indian cities validate accurately.
 */
async function fetchGeoLookupsByValues(pool, cid, target, rawValues = []) {
  if (!["city", "state", "district", "country"].includes(target)) {
    return { records: [], error: null };
  }
  const lowers = [...new Set((rawValues || []).map((v) => clean(v, 160).toLowerCase()).filter(Boolean))];
  if (!lowers.length) return { records: [], error: null };
  const geoExpr = target === "city"
    ? "COALESCE(NULLIF(data->>'city_name',''), NULLIF(data->>'city',''), '')"
    : target === "state"
      ? "COALESCE(NULLIF(data->>'state_name',''), NULLIF(data->>'state',''), '')"
      : target === "district"
        ? "COALESCE(NULLIF(data->>'district_name',''), NULLIF(data->>'district',''), '')"
        : "COALESCE(NULLIF(data->>'country_name',''), NULLIF(data->>'country',''), 'India')";
  const codeExpr = target === "state"
    ? "COALESCE(NULLIF(data->>'state_code',''), '')"
    : target === "country"
      ? "COALESCE(NULLIF(data->>'country_iso',''), 'IN')"
      : "record_code";
  const records = [];
  const seen = new Set();
  let lastError = null;
  const BATCH = 300;
  for (let i = 0; i < lowers.length; i += BATCH) {
    const slice = lowers.slice(i, i + BATCH);
    const res = await safeQuery(
      pool,
      `SELECT DISTINCT ON (LOWER(${geoExpr}))
              record_id AS id, record_code AS code, ${geoExpr} AS name, status, data
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'pin_code'
         AND ${geoExpr} <> ''
         AND (LOWER(${geoExpr}) = ANY($2::text[]) OR LOWER(${codeExpr}) = ANY($2::text[]) OR LOWER(record_code) = ANY($2::text[]))
       ORDER BY LOWER(${geoExpr}), record_code ASC`,
      [cid, slice],
      `geo_by_values_${target}`
    );
    if (res.error) lastError = res.error;
    for (const r of res.rows || []) {
      const d = r.data && typeof r.data === "object" ? r.data : {};
      const label = clean(r.name, 180);
      const code = target === "state" ? clean(d.state_code || label, 80) : target === "country" ? clean(d.country_iso || "IN", 80) : clean(d.pin_code || r.code, 80);
      const key = `${label.toLowerCase()}|${code.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rawIdStr = String(r.id ?? "").trim();
      const normId = /^\d+$/.test(rawIdStr) && Number.isSafeInteger(Number(rawIdStr)) ? Number(rawIdStr) : rawIdStr;
      records.push({
        id: normId,
        code,
        name: label,
        status: normalizeStatus(r.status),
        meta: d,
        display: code && label && code !== label ? `${code} | ${label}` : (label || code || rawIdStr)
      });
    }
  }
  return { records, error: lastError };
}

/**
 * Targeted batch lookup for standard masters (BY_SLUG[target]) matching ID, Code, or Name.
 * Ensures child-master bulk imports resolve parents even when parent tables exceed 1,000 rows.
 */
async function fetchStdLookupByKeys(pool, cid, target, rawValues = []) {
  if (!BY_SLUG[target]) return { records: [], error: null };
  const cleaned = [...new Set((rawValues || []).map((v) => clean(v, 240)).filter(Boolean))];
  if (!cleaned.length) return { records: [], error: null };
  const ids = [...new Set(cleaned.filter((v) => /^\d+$/.test(v) && Number.isSafeInteger(Number(v))).map(Number))];
  const uppers = [...new Set(cleaned.map((v) => v.toUpperCase()))];
  const lowers = [...new Set(cleaned.map((v) => v.toLowerCase()))];
  const res = await safeQuery(
    pool,
    `SELECT record_id AS id, record_code AS code, record_name AS name, status, data
     FROM public.erp_std_master_records
     WHERE company_id = $1 AND master_slug = $2
       AND (record_id = ANY($3::bigint[]) OR UPPER(record_code) = ANY($4::text[]) OR LOWER(record_name) = ANY($5::text[]))`,
    [cid, target, ids.length ? ids : [-1], uppers, lowers],
    `std_by_keys_${target}`
  );
  const records = (res.rows || []).map((r) => {
    const rawIdStr = String(r.id ?? "").trim();
    const normId = /^\d+$/.test(rawIdStr) && Number.isSafeInteger(Number(rawIdStr)) ? Number(rawIdStr) : rawIdStr;
    const code = clean(r.code, 80);
    const name = clean(r.name, 240);
    const status = normalizeStatus(r.status);
    const meta = r.data && typeof r.data === "object" ? r.data : null;
    return {
      id: normId,
      code,
      name,
      status,
      ...(meta ? { meta } : {}),
      display: code && name && code !== name ? `${code} | ${name}` : (name || code || rawIdStr)
    };
  });
  return { records, error: res.error };
}

/**
 * Fast COUNT(*) summary for large targets (pin_code & geo derived) so opening PLS-01 / forms
 * never fetches 1,000+ JSONB rows just to render dependency badge counts.
 */
async function fetchLookupStatusCounts(pool, cid, target) {
  if (target === "pin_code" || ["city", "state", "district", "country"].includes(target)) {
    const res = await safeQuery(
      pool,
      `SELECT COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active_count,
              COUNT(*) FILTER (WHERE status = 'DRAFT')::int AS draft_count,
              COUNT(*) FILTER (WHERE status = 'INACTIVE')::int AS inactive_count
       FROM public.erp_std_master_records
       WHERE company_id = $1 AND master_slug = 'pin_code'`,
      [cid],
      `counts_${target}`
    );
    const row = res.rows?.[0] || {};
    return {
      totalCount: Number(row.total_count) || 0,
      activeCount: Number(row.active_count) || 0,
      draftCount: Number(row.draft_count) || 0,
      inactiveCount: Number(row.inactive_count) || 0,
      error: res.error
    };
  }
  if (BY_SLUG[target]) {
    const res = await safeQuery(
      pool,
      `SELECT COUNT(*)::int AS total_count,
              COUNT(*) FILTER (WHERE status='ACTIVE')::int AS active_count,
              COUNT(*) FILTER (WHERE status='DRAFT')::int AS draft_count,
              COUNT(*) FILTER (WHERE status='INACTIVE')::int AS inactive_count
       FROM public.erp_std_master_records
       WHERE company_id=$1 AND master_slug=$2`,
      [cid, target],
      `counts_${target}`
    );
    const row = res.rows?.[0] || {};
    return {
      totalCount: Number(row.total_count) || 0,
      activeCount: Number(row.active_count) || 0,
      draftCount: Number(row.draft_count) || 0,
      inactiveCount: Number(row.inactive_count) || 0,
      error: res.error
    };
  }
  const result = await fetchLookupResult(pool, cid, target, { activeOnly: false, limit: 1000 });
  const recs = result.records || [];
  return {
    totalCount: recs.length,
    activeCount: recs.filter((r) => r.status === "ACTIVE").length,
    draftCount: recs.filter((r) => r.status === "DRAFT").length,
    inactiveCount: recs.filter((r) => r.status === "INACTIVE").length,
    error: result.error
  };
}

/**
 * Returns live Supporting Master Dependencies metadata for one master form.
 */
async function getMasterDependencies(pool, cid, schema) {
  const lookupFields = (schema.fields || []).filter(
    (f) => (f.type === "combo" || f.type === "multicombo") && f.lookup
  );
  if (!lookupFields.length) return [];

  const uniqueTargets = [...new Set(lookupFields.map((f) => f.lookup))];
  const cache = new Map();
  await Promise.all(
    uniqueTargets.map(async (t) => {
      const counts = await fetchLookupStatusCounts(pool, cid, t);
      cache.set(t, counts);
    })
  );

  return lookupFields.map((f) => {
    const meta = describeLookupTarget(f.lookup);
    const entry = cache.get(f.lookup) || { totalCount: 0, activeCount: 0, draftCount: 0, inactiveCount: 0, error: null };
    const totalCount = entry.totalCount || 0;
    const activeCount = entry.activeCount || 0;
    const draftCount = entry.draftCount || 0;
    const inactiveCount = entry.inactiveCount || 0;
    const usableCount = activeCount + draftCount;
    let status = "CONNECTED";
    let warning = "";
    if (entry.error) {
      status = "LOOKUP_ERROR";
      warning = `Unable to read ${meta.title}: ${entry.error.message}`;
    } else if (totalCount === 0) {
      status = "EMPTY";
      warning = `Please create records in ${meta.title} before using the ${f.label} field.`;
    } else if (usableCount === 0) {
      status = "INACTIVE_ONLY";
      warning = `All records in ${meta.title} are Inactive. Please activate a record before using ${f.label}.`;
    }
    return {
      fieldKey: f.key,
      fieldLabel: f.label,
      multi: f.type === "multicombo",
      required: Boolean(f.req),
      target: f.lookup,
      masterCode: meta.code,
      masterTitle: meta.title,
      masterSlug: meta.slug,
      isExternal: meta.isExternal,
      fkTable: meta.fkTable,
      totalCount,
      activeCount,
      draftCount,
      inactiveCount,
      status,
      warning,
      lookupError: entry.error ? entry.error.message : null
    };
  });
}

/**
 * Generates the complete Dependency Audit Matrix across all 194 Standard Masters.
 */
function buildDependencyMap() {
  const rows = [];
  for (const sc of SCHEMAS) {
    const gName = GROUP_NAMES[sc.group] || `Group ${sc.group}`;
    const lookupFields = (sc.fields || []).filter((f) => f.lookup);
    if (!lookupFields.length) {
      rows.push({
        moduleNumber: sc.group,
        moduleName: gName,
        primaryCode: sc.code,
        primaryMaster: sc.title,
        supportingCode: "—",
        supportingMaster: "None (Independent Master)",
        dependentField: "—",
        relationshipType: "Independent",
        mandatory: "—",
        databaseFk: "—",
        excelLookup: "No"
      });
    } else {
      for (const f of lookupFields) {
        const meta = describeLookupTarget(f.lookup);
        rows.push({
          moduleNumber: sc.group,
          moduleName: gName,
          primaryCode: sc.code,
          primaryMaster: sc.title,
          supportingCode: meta.code || "—",
          supportingMaster: meta.title,
          dependentField: f.label,
          relationshipType: f.type === "multicombo" ? "Many-to-Many (Lookup)" : "Many-to-One (FK Lookup)",
          mandatory: f.req ? "Mandatory" : "Optional",
          databaseFk: meta.fkTable,
          excelLookup: `Yes (${meta.sheetName})`
        });
      }
    }
  }
  const totalDeps = rows.filter((r) => r.dependentField !== "—").length;
  const independentCount = SCHEMAS.filter((s) => !(s.fields || []).some((f) => f.lookup)).length;
  return {
    totalModules: Object.keys(GROUP_NAMES).length,
    totalStdMasters: SCHEMAS.length,
    totalDependencies: totalDeps,
    independentMasters: independentCount,
    dependentMasters: SCHEMAS.length - independentCount,
    rows
  };
}

async function sendDependencyAuditWorkbook(res) {
  const audit = buildDependencyMap();
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";

  const sum = wb.addWorksheet("Audit_Summary");
  sum.columns = [
    { header: "Metric", key: "k", width: 34 },
    { header: "Value", key: "v", width: 20 }
  ];
  sum.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sum.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  sum.addRow({ k: "Total Modules", v: audit.totalModules });
  sum.addRow({ k: "Total Standard Master Schemas", v: audit.totalStdMasters });
  sum.addRow({ k: "Masters With Supporting Dependencies", v: audit.dependentMasters });
  sum.addRow({ k: "Independent Masters", v: audit.independentMasters });
  sum.addRow({ k: "Total Master-to-Master Relationships", v: audit.totalDependencies });

  const ws = wb.addWorksheet("Dependency_Map");
  ws.columns = [
    { header: "Module #", key: "moduleNumber", width: 10 },
    { header: "Module Name", key: "moduleName", width: 28 },
    { header: "Primary Code", key: "primaryCode", width: 13 },
    { header: "Primary Master Form", key: "primaryMaster", width: 32 },
    { header: "Supporting Code", key: "supportingCode", width: 14 },
    { header: "Supporting Master Form", key: "supportingMaster", width: 30 },
    { header: "Dependent Field", key: "dependentField", width: 26 },
    { header: "Relationship Type", key: "relationshipType", width: 22 },
    { header: "Mandatory / Optional", key: "mandatory", width: 18 },
    { header: "Database Foreign Key", key: "databaseFk", width: 38 },
    { header: "Excel Lookup Requirement", key: "excelLookup", width: 26 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.getRow(1).height = 24;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: "K1" };
  audit.rows.forEach((r) => ws.addRow(r));

  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="RAJA_ERP_Master_Dependency_Map.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

module.exports = {
  GROUP_NAMES,
  EXTERNAL_LOOKUPS,
  PIN_LOOKUP_NOTE,
  describeLookupTarget,
  safeSheetName,
  fetchLookupResult,
  fetchLookupRecords,
  fetchPinCodesByCodes,
  fetchGeoLookupsByValues,
  fetchStdLookupByKeys,
  fetchLookupStatusCounts,
  getMasterDependencies,
  buildDependencyMap,
  sendDependencyAuditWorkbook
};
