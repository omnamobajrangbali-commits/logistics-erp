"use strict";

const {
  GOODS_CLASSES,
  SPECIAL_HANDLING_RULES,
  HAZMAT_RULES,
  SPECIAL_HANDLING_TYPES,
  HAZMAT_TYPES,
  COMPLIANCE_ITEMS,
  getRequiredComplianceKeys
} = require("./vhc-law-rules");

const {
  EXCEL_SCHEMAS,
  buildTemplateWorkbook,
  buildExportWorkbook,
  parseAndValidateExcel
} = require("./vhc-excel-service");

const DEFAULT_OPTIONS = {
  VEHICLE_CLASS: [
    "LMV – Light Motor Vehicle",
    "MGV – Medium Goods Vehicle",
    "HGV – Heavy Goods Vehicle",
    "LGV – Light Goods Vehicle"
  ],
  AGREEMENT_TYPE: [
    "Vehicle Attachment Agreement",
    "Fleet Hire Agreement",
    "Trip-Based Hire Agreement"
  ],
  FUEL_TYPE: ["Diesel", "Petrol", "CNG", "LNG", "Electric"],
  EMISSION_NORM: ["BS III", "BS IV", "BS VI"],
  CAPACITY_UNIT: ["CFT", "CBM", "KL", "MT"],
  INSURANCE_TYPE: ["3rd Party", "Comprehensive"],
  BODY_TYPE: [
    "Open Body",
    "Closed Rigid Container",
    "Closed Body / Food Grade Container",
    "Refrigerated / Reefer Container",
    "Validated Pharma Reefer Van",
    "Weatherproof Closed Container",
    "Flatbed / Trailer",
    "Tipper / Dumper",
    "Petroleum / Chemical Tanker",
    "LPG / CNG Pressure Bullet Tanker",
    "FRP / Rubber-Lined Chemical Tanker",
    "PESO Explosives Magazine Van",
    "Special Purpose Body"
  ],
  BODY_BUILDER: [],
  BODY_MATERIAL: [
    "MS Steel",
    "Aluminium",
    "SS 304 (Food Grade)",
    "SS 316L (Chemical Grade)",
    "PUF Insulated GRP / Aluminium",
    "FRP / Rubber-Lined MS / SS 316L",
    "Galvanized Steel / Aluminium",
    "Composite"
  ],
  ACCT_CLASSIFICATION: [
    "Tangible Fixed Asset — Commercial Vehicle",
    "Right-of-Use Asset (Leased)",
    "Capital Work-in-Progress (Body Pending)",
    "Other Vehicle Asset"
  ],
  IT_CLASSIFICATION: [
    "Motor Buses, Lorries & Taxis (Hiring) — 30%",
    "Motor Cars / Light Commercial Vehicles — 15%",
    "Commercial Electric Vehicle — 40%",
    "Other Block of Assets"
  ],
  ASSET_NATURE: [
    "Owned",
    "Leased / Finance Lease",
    "Attached / Contracted",
    "Under Capitalisation"
  ]
};

const ALLOWED_OPTION_TYPES = new Set(Object.keys(DEFAULT_OPTIONS).concat(["MANUFACTURER", "MODEL"]));
const ALLOWED_UPLOAD_EXT = new Set(["pdf", "png", "jpg", "jpeg", "webp", "xlsx", "xls", "csv", "txt"]);
const INLINE_SAFE_MIME = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_FORM_CODES = new Set(["VHC-01", "VHC-02", "VHC-03", "VHC-04"]);

let schemaPromise = null;
const seededCompanies = new Set();
const seedPromises = new Map();

function cleanStr(v, maxLen = 160) {
  if (v === undefined || v === null) return "";
  return String(v).trim().replace(/\s+/g, " ").slice(0, maxLen);
}
function optStr(v, maxLen = 160) {
  const s = cleanStr(v, maxLen);
  return s || null;
}
function optInt(v, label, min, max) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw Object.assign(new Error(`${label} must be a whole number between ${min} and ${max}.`), { statusCode: 400 });
  }
  return n;
}
function optNum(v, label, min, max, decimals = 3) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw Object.assign(new Error(`${label} must be a valid number between ${min} and ${max}.`), { statusCode: 400 });
  }
  return Number(n.toFixed(decimals));
}
function optBool(v) {
  if (v === true || v === "true" || v === "YES" || v === "yes") return true;
  if (v === false || v === "false" || v === "NO" || v === "no") return false;
  return null;
}
function optDate(v, label) {
  const s = cleanStr(v, 30);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw Object.assign(new Error(`${label} must be a valid date (YYYY-MM-DD).`), { statusCode: 400 });
  }
  const dt = new Date(s + "T00:00:00Z");
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) {
    throw Object.assign(new Error(`${label} is not a valid calendar date.`), { statusCode: 400 });
  }
  return s;
}

function safeFileName(raw) {
  const base = String(raw || "document").replace(/[\\/:*?"<>|\r\n]+/g, "_").replace(/\s+/g, "_").slice(0, 140);
  return base || "document";
}

function normalizeGoodsTier(raw) {
  const s = cleanStr(raw, 80).toUpperCase();
  if (!s) return "GENERAL";
  if (s === "HAZARDOUS" || s.includes("HAZARD") || s.includes("DANGEROUS") || s.includes("DEDICATED")) return "HAZARDOUS";
  if (s === "SPECIAL" || s.includes("SPECIAL HANDLING")) return "SPECIAL";
  return "GENERAL";
}

function computeCompaniesActRate(method, cost, residual, usefulLife) {
  const c = Number(cost);
  const r = Number(residual ?? 0);
  const n = Number(usefulLife);
  if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(n) || n <= 0) return null;
  const safeR = Math.max(0, Math.min(r, c));
  if (String(method).toUpperCase() === "WDV") {
    if (safeR <= 0) return Number((100 / n).toFixed(2));
    const rate = (1 - Math.pow(safeR / c, 1 / n)) * 100;
    return Number(Math.max(0, Math.min(100, rate)).toFixed(2));
  }
  const slmRate = (((c - safeR) / c) / n) * 100;
  return Number(Math.max(0, Math.min(100, slmRate)).toFixed(2));
}

async function ensureSchema(pool) {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const client = await pool.connect();
    let locked = false;
    try {
      await client.query("SELECT pg_advisory_lock(8801001)");
      locked = true;

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_dropdowns (
          option_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          option_type VARCHAR(40) NOT NULL,
          option_value VARCHAR(160) NOT NULL,
          parent_value VARCHAR(160),
          created_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_dropdowns_val ON public.erp_vehicle_dropdowns (company_id, option_type, LOWER(option_value));`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicles (
          vehicle_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_code VARCHAR(30) NOT NULL,
          is_owned BOOLEAN NOT NULL,
          engine_no VARCHAR(100) NOT NULL,
          chassis_no VARCHAR(100) NOT NULL,
          manufacturing_year INT,
          manufacturer VARCHAR(120),
          variant_model VARCHAR(120),
          axles INT,
          num_wheels INT,
          num_tyres INT,
          vehicle_class VARCHAR(120),
          fuel_type VARCHAR(80),
          emission_norm VARCHAR(80),
          gps_installed BOOLEAN,
          po_no VARCHAR(100),
          po_date DATE,
          agreement_type VARCHAR(120),
          agreement_no VARCHAR(100),
          agreement_date DATE,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by BIGINT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS fuel_type VARCHAR(80);`);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS emission_norm VARCHAR(80);`);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS gps_installed BOOLEAN;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_code ON public.erp_vehicles (company_id, vehicle_code);`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_engine_active ON public.erp_vehicles (company_id, UPPER(engine_no)) WHERE is_active = TRUE;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_chassis_active ON public.erp_vehicles (company_id, UPPER(chassis_no)) WHERE is_active = TRUE;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_erp_vehicles_company_active ON public.erp_vehicles (company_id, is_active, vehicle_id DESC);`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_body (
          body_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          goods_classification VARCHAR(80),
          body_type VARCHAR(120),
          body_builder VARCHAR(160),
          body_ident_no VARCHAR(120),
          body_mfg_year INT,
          body_material VARCHAR(120),
          body_length NUMERIC(10,3),
          body_width NUMERIC(10,3),
          body_height NUMERIC(10,3),
          body_capacity NUMERIC(12,3),
          capacity_unit VARCHAR(40),
          special_handling_types JSONB NOT NULL DEFAULT '[]'::jsonb,
          special_body_notes TEXT,
          hazmat_types JSONB NOT NULL DEFAULT '[]'::jsonb,
          hazard_un_ref VARCHAR(120),
          safety_body_features TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`ALTER TABLE public.erp_vehicle_body ADD COLUMN IF NOT EXISTS special_handling_types JSONB NOT NULL DEFAULT '[]'::jsonb;`);
      await client.query(`ALTER TABLE public.erp_vehicle_body ADD COLUMN IF NOT EXISTS special_body_notes TEXT;`);
      await client.query(`ALTER TABLE public.erp_vehicle_body ADD COLUMN IF NOT EXISTS hazard_un_ref VARCHAR(120);`);
      await client.query(`ALTER TABLE public.erp_vehicle_body ADD COLUMN IF NOT EXISTS safety_body_features TEXT;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_body_veh ON public.erp_vehicle_body (company_id, vehicle_id);`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_compliance (
          compliance_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          is_registered BOOLEAN,
          reg_no VARCHAR(60),
          reg_date DATE,
          owner_name VARCHAR(160),
          rto_authority VARCHAR(160),
          has_hypothecation BOOLEAN,
          has_insurance BOOLEAN,
          insurance_type VARCHAR(80),
          items JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_compliance_veh ON public.erp_vehicle_compliance (company_id, vehicle_id);`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_maintenance (
          maintenance_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          notes TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_maintenance_veh ON public.erp_vehicle_maintenance (company_id, vehicle_id);`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_accounting (
          accounting_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          quotation_no VARCHAR(100),
          quotation_date DATE,
          invoice_no VARCHAR(100),
          invoice_date DATE,
          dealer_party_id BIGINT,
          dealer_party_code VARCHAR(40),
          dealer_name VARCHAR(240),
          acct_classification VARCHAR(160),
          it_classification VARCHAR(160),
          asset_nature VARCHAR(100),
          put_to_use_date DATE,
          asset_cost NUMERIC(14,2),
          salvage_value NUMERIC(14,2),
          asset_gl_code VARCHAR(80),
          cost_center VARCHAR(120),
          has_hypothecation BOOLEAN,
          lender_name VARCHAR(160),
          loan_agreement_no VARCHAR(100),
          loan_agreement_date DATE,
          loan_account_ref VARCHAR(120),
          loan_amount NUMERIC(14,2),
          dep_method VARCHAR(20),
          useful_life_years NUMERIC(6,2),
          companies_act_dep_rate NUMERIC(6,2),
          it_dep_rate NUMERIC(6,2),
          notes TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const acctAlters = [
        "quotation_no VARCHAR(100)", "quotation_date DATE",
        "invoice_no VARCHAR(100)", "invoice_date DATE",
        "dealer_party_id BIGINT", "dealer_party_code VARCHAR(40)", "dealer_name VARCHAR(240)",
        "acct_classification VARCHAR(160)", "it_classification VARCHAR(160)", "asset_nature VARCHAR(100)",
        "put_to_use_date DATE", "asset_cost NUMERIC(14,2)", "salvage_value NUMERIC(14,2)",
        "asset_gl_code VARCHAR(80)", "cost_center VARCHAR(120)",
        "has_hypothecation BOOLEAN", "lender_name VARCHAR(160)", "loan_agreement_no VARCHAR(100)",
        "loan_agreement_date DATE", "loan_account_ref VARCHAR(120)", "loan_amount NUMERIC(14,2)",
        "dep_method VARCHAR(20)", "useful_life_years NUMERIC(6,2)",
        "companies_act_dep_rate NUMERIC(6,2)", "it_dep_rate NUMERIC(6,2)"
      ];
      for (const colDef of acctAlters) {
        await client.query(`ALTER TABLE public.erp_vehicle_accounting ADD COLUMN IF NOT EXISTS ${colDef};`);
      }
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_accounting_veh ON public.erp_vehicle_accounting (company_id, vehicle_id);`);

      // Secure attachments store across VHC-01..VHC-04
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_attachments (
          attachment_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          form_code VARCHAR(16) NOT NULL,
          section_key VARCHAR(80) NOT NULL,
          file_name VARCHAR(160) NOT NULL,
          mime_type VARCHAR(120) NOT NULL,
          file_size INT NOT NULL,
          file_data BYTEA NOT NULL,
          uploaded_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_erp_vehicle_attachments_lookup ON public.erp_vehicle_attachments (company_id, vehicle_id, form_code, section_key);`);
    } catch (err) {
      schemaPromise = null;
      throw err;
    } finally {
      if (locked) await client.query("SELECT pg_advisory_unlock(8801001)").catch(() => {});
      client.release();
    }
  })();
  return schemaPromise;
}

async function seedCompanyDefaults(pool, cid, actor) {
  if (seededCompanies.has(cid)) return;
  if (seedPromises.has(cid)) return seedPromises.get(cid);
  const p = (async () => {
    try {
      const values = [];
      const params = [];
      let idx = 1;
      for (const [type, list] of Object.entries(DEFAULT_OPTIONS)) {
        for (const val of list) {
          values.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++})`);
          params.push(cid, type, val, actor);
        }
      }
      if (values.length) {
        await pool.query(
          `INSERT INTO public.erp_vehicle_dropdowns (company_id, option_type, option_value, created_by)
           VALUES ${values.join(", ")}
           ON CONFLICT (company_id, option_type, LOWER(option_value)) DO NOTHING`,
          params
        );
      }
      seededCompanies.add(cid);
    } finally {
      seedPromises.delete(cid);
    }
  })();
  seedPromises.set(cid, p);
  return p;
}

async function upsertDropdownOption(db, cid, type, value, parentValue, actor) {
  const cleanVal = cleanStr(value, 160);
  if (!cleanVal || !ALLOWED_OPTION_TYPES.has(type)) return null;
  const cleanParent = optStr(parentValue, 160);
  const ins = await db.query(
    `INSERT INTO public.erp_vehicle_dropdowns (company_id, option_type, option_value, parent_value, created_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (company_id, option_type, LOWER(option_value)) DO UPDATE
       SET parent_value = COALESCE(EXCLUDED.parent_value, public.erp_vehicle_dropdowns.parent_value)
     RETURNING option_id, option_type, option_value, parent_value`,
    [cid, type, cleanVal, cleanParent, actor]
  );
  return ins.rows[0] || null;
}

async function fetchGroupedOptions(pool, cid) {
  const r = await pool.query(
    `SELECT option_id, option_type, option_value, parent_value
     FROM public.erp_vehicle_dropdowns
     WHERE company_id = $1
     ORDER BY option_type ASC, option_value ASC`,
    [cid]
  );
  const grouped = {};
  for (const t of ALLOWED_OPTION_TYPES) grouped[t] = [];
  for (const row of r.rows) {
    if (!grouped[row.option_type]) grouped[row.option_type] = [];
    grouped[row.option_type].push(row);
  }
  return grouped;
}

async function fetchSupplierParties(pool, cid) {
  try {
    const r = await pool.query(
      `SELECT p.party_id, p.party_code, p.legal_name, p.trade_name, p.party_status,
              COALESCE(array_agg(DISTINCT r.role_code) FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles
       FROM public.party_master p
       LEFT JOIN public.party_roles r
         ON r.company_id = p.company_id AND r.party_id = p.party_id AND r.is_active = TRUE
       WHERE p.company_id = $1 AND p.party_status = 'Active'
       GROUP BY p.party_id, p.party_code, p.legal_name, p.trade_name, p.party_status
       ORDER BY (CASE WHEN 'SUPPLIER' = ANY(array_agg(r.role_code)) THEN 0 ELSE 1 END), p.legal_name ASC
       LIMIT 300`,
      [cid]
    );
    return r.rows;
  } catch {
    return [];
  }
}

async function fetchVehicles(pool, cid, q = "") {
  const term = cleanStr(q, 100);
  const r = await pool.query(
    `SELECT v.vehicle_id, v.vehicle_code, v.is_owned, v.engine_no, v.chassis_no,
            v.manufacturing_year, v.manufacturer, v.variant_model,
            v.axles, v.num_wheels, v.num_tyres, v.vehicle_class,
            v.fuel_type, v.emission_norm, v.gps_installed,
            v.agreement_type, v.agreement_no, to_char(v.agreement_date, 'YYYY-MM-DD') AS agreement_date,
            v.created_at, v.updated_at,
            b.body_type, b.goods_classification, b.special_handling_types, b.hazmat_types,
            c.reg_no, c.is_registered, c.has_hypothecation
     FROM public.erp_vehicles v
     LEFT JOIN public.erp_vehicle_body b ON b.company_id = v.company_id AND b.vehicle_id = v.vehicle_id
     LEFT JOIN public.erp_vehicle_compliance c ON c.company_id = v.company_id AND c.vehicle_id = v.vehicle_id
     WHERE v.company_id = $1 AND v.is_active = TRUE
       AND (
         $2 = '' OR
         v.vehicle_code ILIKE '%' || $2 || '%' OR
         v.engine_no ILIKE '%' || $2 || '%' OR
         v.chassis_no ILIKE '%' || $2 || '%' OR
         COALESCE(v.manufacturer, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.variant_model, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.vehicle_class, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.fuel_type, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.emission_norm, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.manufacturing_year::TEXT, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.agreement_no, '') ILIKE '%' || $2 || '%' OR
         COALESCE(c.reg_no, '') ILIKE '%' || $2 || '%'
       )
     ORDER BY v.vehicle_id DESC
     LIMIT 500`,
    [cid, term]
  );
  return r.rows.map(x => ({ ...x, goods_tier: normalizeGoodsTier(x.goods_classification) }));
}

async function fetchMasterRegister(pool, cid) {
  const r = await pool.query(
    `SELECT v.vehicle_id, v.vehicle_code, v.is_owned, v.engine_no, v.chassis_no,
            v.manufacturing_year, v.manufacturer, v.variant_model,
            v.axles, v.num_wheels, v.num_tyres, v.vehicle_class,
            v.fuel_type, v.emission_norm, v.gps_installed,
            v.agreement_type, v.agreement_no, to_char(v.agreement_date, 'YYYY-MM-DD') AS agreement_date,
            b.body_id, b.goods_classification, b.body_type, b.body_builder, b.body_ident_no,
            b.body_mfg_year, b.body_material, b.body_length, b.body_width, b.body_height,
            b.body_capacity, b.capacity_unit, b.special_handling_types, b.special_body_notes,
            b.hazmat_types, b.hazard_un_ref, b.safety_body_features,
            c.compliance_id, c.is_registered, c.reg_no, to_char(c.reg_date, 'YYYY-MM-DD') AS reg_date,
            c.owner_name, c.rto_authority, c.has_hypothecation AS comp_hypothecation,
            c.has_insurance, c.insurance_type, c.items AS comp_items,
            m.maintenance_id, m.notes AS maintenance_notes,
            a.accounting_id, a.quotation_no, to_char(a.quotation_date, 'YYYY-MM-DD') AS quotation_date,
            a.invoice_no, to_char(a.invoice_date, 'YYYY-MM-DD') AS invoice_date,
            a.dealer_party_code, a.dealer_name, a.acct_classification, a.it_classification,
            a.asset_nature, to_char(a.put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
            a.asset_cost, a.salvage_value, a.asset_gl_code, a.cost_center,
            COALESCE(a.has_hypothecation, c.has_hypothecation) AS has_hypothecation,
            a.lender_name, a.loan_agreement_no, to_char(a.loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
            a.loan_account_ref, a.loan_amount,
            a.dep_method, a.useful_life_years, a.companies_act_dep_rate, a.it_dep_rate,
            a.notes AS accounting_notes,
            COALESCE(att.cnt, 0)::INT AS attachment_count
     FROM public.erp_vehicles v
     LEFT JOIN public.erp_vehicle_body b ON b.company_id = v.company_id AND b.vehicle_id = v.vehicle_id
     LEFT JOIN public.erp_vehicle_compliance c ON c.company_id = v.company_id AND c.vehicle_id = v.vehicle_id
     LEFT JOIN public.erp_vehicle_maintenance m ON m.company_id = v.company_id AND m.vehicle_id = v.vehicle_id
     LEFT JOIN public.erp_vehicle_accounting a ON a.company_id = v.company_id AND a.vehicle_id = v.vehicle_id
     LEFT JOIN (
       SELECT vehicle_id, COUNT(*) AS cnt
       FROM public.erp_vehicle_attachments
       WHERE company_id = $1
       GROUP BY vehicle_id
     ) att ON att.vehicle_id = v.vehicle_id
     WHERE v.company_id = $1 AND v.is_active = TRUE
     ORDER BY v.vehicle_id DESC
     LIMIT 1000`,
    [cid]
  );

  return r.rows.map(row => {
    const tier = normalizeGoodsTier(row.goods_classification);
    const hasBasic = true;
    const hasBody = Boolean(row.body_id);
    const hasComp = Boolean(row.compliance_id);
    const hasMnt = Boolean(row.maintenance_id && row.maintenance_notes);
    const hasAcct = Boolean(row.accounting_id);
    const done = [hasBasic, hasBody, hasComp, hasMnt, hasAcct].filter(Boolean).length;
    return {
      ...row,
      goods_tier: tier,
      has_basic: hasBasic,
      has_body: hasBody,
      has_compliance: hasComp,
      has_maintenance: hasMnt,
      has_accounting: hasAcct,
      completion_pct: Math.round((done / 5) * 100)
    };
  });
}

function validateVehiclePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid request data."), { statusCode: 400 });
  }
  if (typeof body.is_owned !== "boolean") {
    throw Object.assign(new Error("Please select YES or NO for 'Kya yeh vehicle humara hai?'."), { statusCode: 400 });
  }
  const engine_no = cleanStr(body.engine_no, 100).toUpperCase();
  if (!engine_no) throw Object.assign(new Error("Engine Number is required."), { statusCode: 400 });
  const chassis_no = cleanStr(body.chassis_no, 100).toUpperCase();
  if (!chassis_no) throw Object.assign(new Error("Chassis Number is required."), { statusCode: 400 });

  return {
    is_owned: body.is_owned,
    engine_no,
    chassis_no,
    manufacturing_year: optInt(body.manufacturing_year, "Manufacturing Year", 1950, 2035),
    manufacturer: optStr(body.manufacturer, 120),
    variant_model: optStr(body.variant_model, 120),
    axles: optInt(body.axles, "Axles", 1, 20),
    num_wheels: optInt(body.num_wheels, "No. of Wheels", 2, 60),
    num_tyres: optInt(body.num_tyres, "No. of Tyres", 2, 80),
    vehicle_class: optStr(body.vehicle_class, 120),
    fuel_type: optStr(body.fuel_type, 80),
    emission_norm: optStr(body.emission_norm, 80),
    gps_installed: optBool(body.gps_installed),
    agreement_type: !body.is_owned ? optStr(body.agreement_type, 120) : null,
    agreement_no: !body.is_owned ? optStr(body.agreement_no, 100) : null,
    agreement_date: !body.is_owned ? optDate(body.agreement_date, "Agreement Date") : null
  };
}

function validateBodyPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid body details data."), { statusCode: 400 });
  }
  const tier = normalizeGoodsTier(body.goods_classification);
  const specialRaw = Array.isArray(body.special_handling_types) ? body.special_handling_types : [];
  const hazmatRaw = Array.isArray(body.hazmat_types) ? body.hazmat_types : [];
  return {
    goods_classification: tier,
    body_type: optStr(body.body_type, 120),
    body_builder: optStr(body.body_builder, 160),
    body_ident_no: optStr(body.body_ident_no, 120),
    body_mfg_year: optInt(body.body_mfg_year, "Body Manufacturing Year", 1950, 2035),
    body_material: optStr(body.body_material, 120),
    body_length: optNum(body.body_length, "Body Length", 0, 200),
    body_width: optNum(body.body_width, "Body Width", 0, 50),
    body_height: optNum(body.body_height, "Body Height", 0, 50),
    body_capacity: optNum(body.body_capacity, "Body Capacity", 0, 1000000),
    capacity_unit: optStr(body.capacity_unit, 40),
    special_handling_types: tier === "SPECIAL" ? Array.from(new Set(specialRaw.map(x => cleanStr(x, 80)).filter(x => SPECIAL_HANDLING_TYPES.includes(x)))) : [],
    special_body_notes: tier === "SPECIAL" ? optStr(body.special_body_notes, 1000) : null,
    hazmat_types: tier === "HAZARDOUS" ? Array.from(new Set(hazmatRaw.map(x => cleanStr(x, 80)).filter(x => HAZMAT_TYPES.includes(x)))) : [],
    hazard_un_ref: tier === "HAZARDOUS" ? optStr(body.hazard_un_ref, 120) : null,
    safety_body_features: tier === "HAZARDOUS" ? optStr(body.safety_body_features, 1000) : null
  };
}

function validateCompliancePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid compliance data."), { statusCode: 400 });
  }
  const is_registered = optBool(body.is_registered);
  const itemsIn = (body.items && typeof body.items === "object" && !Array.isArray(body.items)) ? body.items : {};
  const items = {};
  for (const def of COMPLIANCE_ITEMS) {
    const raw = (itemsIn[def.key] && typeof itemsIn[def.key] === "object") ? itemsIn[def.key] : {};
    const apRaw = cleanStr(raw.applicable, 10).toUpperCase();
    const applicable = (apRaw === "YES" || apRaw === "NO") ? apRaw : "";
    items[def.key] = {
      applicable,
      option_type: def.hasType ? cleanStr(raw.option_type, 80) : "",
      basis: cleanStr(raw.basis, 140)
    };
  }
  const has_insurance = items.insurance.applicable === "YES" ? true : items.insurance.applicable === "NO" ? false : optBool(body.has_insurance);
  const insurance_type = has_insurance ? optStr(body.insurance_type || items.insurance.option_type, 80) : null;
  if (insurance_type) items.insurance.option_type = insurance_type;

  return {
    is_registered,
    reg_no: is_registered ? optStr(String(body.reg_no || "").toUpperCase(), 60) : null,
    reg_date: is_registered ? optDate(body.reg_date, "Registration Date") : null,
    owner_name: is_registered ? optStr(body.owner_name, 160) : null,
    rto_authority: is_registered ? optStr(body.rto_authority, 160) : null,
    has_hypothecation: is_registered ? optBool(body.has_hypothecation) : null,
    has_insurance,
    insurance_type,
    items
  };
}

function validateAccountingPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid accounting data."), { statusCode: 400 });
  }
  const dealer_party_id = body.dealer_party_id !== undefined && body.dealer_party_id !== null && String(body.dealer_party_id).trim() !== ""
    ? optInt(body.dealer_party_id, "Dealer / Supplier ID", 1, Number.MAX_SAFE_INTEGER)
    : null;
  const has_hypothecation = optBool(body.has_hypothecation);
  const asset_cost = optNum(body.asset_cost, "Asset Value / Capitalised Cost", 0, 9999999999, 2);
  let salvage_value = optNum(body.salvage_value, "Salvage / Residual Value", 0, 9999999999, 2);
  if (asset_cost !== null && salvage_value !== null && salvage_value > asset_cost) {
    throw Object.assign(new Error("Salvage Value cannot exceed Asset Cost."), { statusCode: 400 });
  }
  const dep_method = cleanStr(body.dep_method, 20).toUpperCase() === "WDV" ? "WDV" : "SLM";
  const useful_life_years = optNum(body.useful_life_years, "Useful Life (Years)", 0.5, 100, 2);
  let companies_act_dep_rate = optNum(body.companies_act_dep_rate, "Companies Act Dep. Rate (%)", 0, 100, 2);
  if (companies_act_dep_rate === null && asset_cost !== null && useful_life_years !== null) {
    companies_act_dep_rate = computeCompaniesActRate(dep_method, asset_cost, salvage_value ?? asset_cost * 0.05, useful_life_years);
  }
  const it_dep_rate = optNum(body.it_dep_rate, "Income Tax Dep. Rate (%)", 0, 100, 2);

  return {
    quotation_no: optStr(body.quotation_no, 100),
    quotation_date: optDate(body.quotation_date, "Quotation Date"),
    invoice_no: optStr(body.invoice_no, 100),
    invoice_date: optDate(body.invoice_date, "Invoice Date"),
    dealer_party_id,
    dealer_party_code: optStr(body.dealer_party_code, 40),
    dealer_name: optStr(body.dealer_name, 240),
    acct_classification: optStr(body.acct_classification, 160),
    it_classification: optStr(body.it_classification, 160),
    asset_nature: optStr(body.asset_nature, 100),
    put_to_use_date: optDate(body.put_to_use_date, "Put-to-Use / Capitalisation Date"),
    asset_cost,
    salvage_value,
    asset_gl_code: optStr(body.asset_gl_code, 80),
    cost_center: optStr(body.cost_center, 120),
    has_hypothecation,
    lender_name: has_hypothecation ? optStr(body.lender_name, 160) : null,
    loan_agreement_no: has_hypothecation ? optStr(body.loan_agreement_no, 100) : null,
    loan_agreement_date: has_hypothecation ? optDate(body.loan_agreement_date, "Loan Agreement Date") : null,
    loan_account_ref: has_hypothecation ? optStr(body.loan_account_ref, 120) : null,
    loan_amount: has_hypothecation ? optNum(body.loan_amount, "Loan Amount", 0, 9999999999, 2) : null,
    dep_method,
    useful_life_years,
    companies_act_dep_rate,
    it_dep_rate,
    notes: optStr(body.notes, 2000)
  };
}

async function ensureVehicleExists(pool, cid, vehicleId) {
  const r = await pool.query(
    "SELECT vehicle_id, vehicle_code FROM public.erp_vehicles WHERE company_id = $1 AND vehicle_id = $2 AND is_active = TRUE LIMIT 1",
    [cid, vehicleId]
  );
  return r.rows[0] || null;
}

async function resolveVehicleRef(db, cid, refVal) {
  const s = cleanStr(refVal, 100).toUpperCase();
  if (!s) return null;
  const r = await db.query(
    `SELECT vehicle_id, vehicle_code FROM public.erp_vehicles
     WHERE company_id = $1 AND is_active = TRUE
       AND (UPPER(vehicle_code) = $2 OR UPPER(engine_no) = $2 OR UPPER(chassis_no) = $2)
     LIMIT 1`,
    [cid, s]
  );
  return r.rows[0] || null;
}

async function generateVehicleCode(client, cid) {
  const r = await client.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(vehicle_code, '\\D', '', 'g'), '')::INT), 0) AS max_num
     FROM public.erp_vehicles WHERE company_id = $1`,
    [cid]
  );
  return "VHC-" + String(Number(r.rows[0]?.max_num || 0) + 1).padStart(4, "0");
}

function friendlyDbError(err) {
  if (err?.code === "23505") {
    const c = String(err.constraint || "");
    if (c.includes("engine")) return "This Engine Number is already saved in another vehicle.";
    if (c.includes("chassis")) return "This Chassis Number is already saved in another vehicle.";
    if (c.includes("code")) return "Vehicle code conflict. Please try saving again.";
    return "Duplicate vehicle record already exists.";
  }
  return err?.message || "Database error occurred.";
}

function sendBinary(res, buf, filename, mimeType, inline = false) {
  const safe = safeFileName(filename);
  res.writeHead(200, {
    "Content-Type": mimeType,
    "Content-Length": buf.length,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safe}"`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store"
  });
  res.end(buf);
}

function mapExportRows(masterRows) {
  const basic = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    is_owned: r.is_owned ? "YES" : "NO",
    engine_no: r.engine_no,
    chassis_no: r.chassis_no,
    manufacturing_year: r.manufacturing_year ?? "",
    manufacturer: r.manufacturer || "",
    variant_model: r.variant_model || "",
    axles: r.axles ?? "",
    num_wheels: r.num_wheels ?? "",
    num_tyres: r.num_tyres ?? "",
    vehicle_class: r.vehicle_class || "",
    fuel_type: r.fuel_type || "",
    emission_norm: r.emission_norm || "",
    gps_installed: r.gps_installed === true ? "YES" : r.gps_installed === false ? "NO" : "",
    agreement_type: r.agreement_type || "",
    agreement_no: r.agreement_no || "",
    agreement_date: r.agreement_date || ""
  }));

  const body = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    goods_classification: r.goods_tier || "GENERAL",
    special_handling_types: Array.isArray(r.special_handling_types) ? r.special_handling_types.join(", ") : "",
    special_body_notes: r.special_body_notes || "",
    hazmat_types: Array.isArray(r.hazmat_types) ? r.hazmat_types.join(", ") : "",
    hazard_un_ref: r.hazard_un_ref || "",
    safety_body_features: r.safety_body_features || "",
    body_type: r.body_type || "",
    body_builder: r.body_builder || "",
    body_ident_no: r.body_ident_no || "",
    body_mfg_year: r.body_mfg_year ?? "",
    body_material: r.body_material || "",
    body_length: r.body_length ?? "",
    body_width: r.body_width ?? "",
    body_height: r.body_height ?? "",
    body_capacity: r.body_capacity ?? "",
    capacity_unit: r.capacity_unit || ""
  }));

  const compliance = masterRows.map(r => {
    const items = (r.comp_items && typeof r.comp_items === "object") ? r.comp_items : {};
    const out = {
      vehicle_code: r.vehicle_code,
      is_registered: r.is_registered === true ? "YES" : r.is_registered === false ? "NO" : "",
      reg_no: r.reg_no || "",
      reg_date: r.reg_date || "",
      owner_name: r.owner_name || "",
      rto_authority: r.rto_authority || "",
      has_hypothecation: r.comp_hypothecation === true ? "YES" : r.comp_hypothecation === false ? "NO" : "",
      insurance_type: r.insurance_type || ""
    };
    for (const it of COMPLIANCE_ITEMS) {
      out[`item__${it.key}`] = items[it.key]?.applicable || "";
    }
    return out;
  });

  const maintenance = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    notes: r.maintenance_notes || ""
  }));

  const accounting = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    quotation_no: r.quotation_no || "",
    quotation_date: r.quotation_date || "",
    invoice_no: r.invoice_no || "",
    invoice_date: r.invoice_date || "",
    dealer_party_code: r.dealer_party_code || "",
    dealer_name: r.dealer_name || "",
    acct_classification: r.acct_classification || "",
    it_classification: r.it_classification || "",
    asset_nature: r.asset_nature || "",
    put_to_use_date: r.put_to_use_date || "",
    asset_cost: r.asset_cost ?? "",
    salvage_value: r.salvage_value ?? "",
    asset_gl_code: r.asset_gl_code || "",
    cost_center: r.cost_center || "",
    has_hypothecation: r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "",
    lender_name: r.lender_name || "",
    loan_agreement_no: r.loan_agreement_no || "",
    loan_agreement_date: r.loan_agreement_date || "",
    loan_account_ref: r.loan_account_ref || "",
    loan_amount: r.loan_amount ?? "",
    dep_method: r.dep_method || "",
    useful_life_years: r.useful_life_years ?? "",
    companies_act_dep_rate: r.companies_act_dep_rate ?? "",
    it_dep_rate: r.it_dep_rate ?? "",
    notes: r.accounting_notes || ""
  }));

  const master = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    completion_pct: `${r.completion_pct}%`,
    is_owned: r.is_owned ? "YES" : "NO",
    engine_no: r.engine_no,
    chassis_no: r.chassis_no,
    manufacturer: r.manufacturer || "",
    variant_model: r.variant_model || "",
    manufacturing_year: r.manufacturing_year ?? "",
    goods_tier: r.goods_tier || "GENERAL",
    body_type: r.body_type || "",
    reg_no: r.reg_no || "",
    owner_name: r.owner_name || "",
    rto_authority: r.rto_authority || "",
    has_hypothecation: r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "",
    invoice_no: r.invoice_no || "",
    dealer_name: r.dealer_name || "",
    asset_cost: r.asset_cost ?? "",
    dep_method: r.dep_method || "",
    companies_act_dep_rate: r.companies_act_dep_rate ?? "",
    it_dep_rate: r.it_dep_rate ?? "",
    attachment_count: r.attachment_count ?? 0
  }));

  return { basic, body, compliance, maintenance, accounting, master };
}

async function vhcBasicApi({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
  try {
    const cid = Number(session?.companyId);
    const actor = Number(user?.user_id);
    if (session?.mode !== "admin" || !Number.isSafeInteger(cid) || cid < 1 || !await hasCompanyAccess(user, cid)) {
      return deny(res, 403, "COMPANY ACCESS DENIED");
    }
    if (!Number.isSafeInteger(actor) || actor < 1) {
      return deny(res, 401, "VALID ERP USER SESSION REQUIRED");
    }

    await ensureSchema(pool);
    await seedCompanyDefaults(pool, cid, actor);

    if (req.method === "GET" && urlPath === "/api/vhc-basic/init") {
      const [vehicles, options] = await Promise.all([
        fetchVehicles(pool, cid, ""),
        fetchGroupedOptions(pool, cid)
      ]);
      return sendJson(res, 200, {
        success: true,
        vehicles,
        options,
        meta: {
          goodsClasses: GOODS_CLASSES,
          specialHandlingTypes: SPECIAL_HANDLING_TYPES,
          specialHandlingRules: SPECIAL_HANDLING_RULES,
          hazmatTypes: HAZMAT_TYPES,
          hazmatRules: HAZMAT_RULES,
          complianceItems: COMPLIANCE_ITEMS
        }
      });
    }

    if (req.method === "GET" && urlPath === "/api/vhc-basic/master-register") {
      const records = await fetchMasterRegister(pool, cid);
      return sendJson(res, 200, { success: true, records });
    }

    if (req.method === "GET" && urlPath === "/api/vhc-basic/suppliers") {
      const suppliers = await fetchSupplierParties(pool, cid);
      return sendJson(res, 200, { success: true, suppliers });
    }

    if (req.method === "GET" && urlPath === "/api/vhc-basic/vehicles") {
      const q = new URL(req.url, "http://localhost").searchParams.get("q") || "";
      const vehicles = await fetchVehicles(pool, cid, q);
      return sendJson(res, 200, { success: true, vehicles });
    }

    if (req.method === "POST" && urlPath === "/api/vhc-basic/options") {
      const body = await readBody(req);
      const type = cleanStr(body?.option_type, 40).toUpperCase();
      const val = cleanStr(body?.option_value, 160);
      const parent = optStr(body?.parent_value, 160);
      if (!ALLOWED_OPTION_TYPES.has(type)) return deny(res, 400, "INVALID DROPDOWN TYPE");
      if (!val) return deny(res, 400, "PLEASE ENTER A VALUE TO ADD");
      const option = await upsertDropdownOption(pool, cid, type, val, parent, actor);
      const options = await fetchGroupedOptions(pool, cid);
      return sendJson(res, 200, { success: true, option, options });
    }

    // =========================================================
    // SECURED EXCEL TEMPLATE DOWNLOAD / EXPORT / IMPORT
    // =========================================================
    const xlsTplMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/template\/([a-z]+)$/);
    if (req.method === "GET" && xlsTplMatch) {
      const mod = xlsTplMatch[1];
      if (!EXCEL_SCHEMAS[mod]) return deny(res, 400, "INVALID EXCEL MODULE");
      const options = await fetchGroupedOptions(pool, cid);
      const buf = await buildTemplateWorkbook(mod, options);
      return sendBinary(
        res,
        Buffer.from(buf),
        `${EXCEL_SCHEMAS[mod].tcode}_${mod}_template.xlsx`,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        false
      );
    }

    const xlsExpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/export\/([a-z]+)$/);
    if (req.method === "GET" && xlsExpMatch) {
      const mod = xlsExpMatch[1];
      if (mod !== "master" && !EXCEL_SCHEMAS[mod]) return deny(res, 400, "INVALID EXCEL MODULE");
      const [masterRows, options] = await Promise.all([
        fetchMasterRegister(pool, cid),
        fetchGroupedOptions(pool, cid)
      ]);
      const rowsByModule = mapExportRows(masterRows);
      const buf = await buildExportWorkbook(mod, rowsByModule, options);
      const stamp = new Date().toISOString().slice(0, 10);
      return sendBinary(
        res,
        Buffer.from(buf),
        `RAJA_ERP_${mod === "master" ? "VHC-REG_All_Forms" : EXCEL_SCHEMAS[mod].tcode + "_" + mod}_${stamp}.xlsx`,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        false
      );
    }

    const xlsImpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/import\/([a-z]+)$/);
    if (req.method === "POST" && xlsImpMatch) {
      const mod = xlsImpMatch[1];
      if (!EXCEL_SCHEMAS[mod]) return deny(res, 400, "INVALID EXCEL MODULE");
      const payload = await readBody(req, 8 * 1024 * 1024);
      const b64 = String(payload?.data_base64 || "");
      if (!b64) return deny(res, 400, "Excel file data is missing.");
      const buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64");
      if (!buf.length || buf.length > MAX_ATTACHMENT_BYTES) {
        return deny(res, 400, "Excel file must be between 1 byte and 5 MB.");
      }

      const rows = await parseAndValidateExcel(mod, buf);
      if (!rows.length) {
        return sendJson(res, 200, { success: true, imported: 0, updated: 0, skipped: 0, errors: [{ row: 4, message: "No data rows found below Row 3 headers." }] });
      }

      let imported = 0;
      let updated = 0;
      const errors = [];
      const client = await pool.connect();
      try {
        for (const entry of rows) {
          const d = entry.data;
          try {
            await client.query("BEGIN");
            if (mod === "basic") {
              await client.query("SELECT pg_advisory_xact_lock($1)", [88010000 + (cid % 100000)]);
              const isOwnedBool = optBool(d.is_owned);
              const validated = validateVehiclePayload({
                is_owned: isOwnedBool,
                engine_no: d.engine_no,
                chassis_no: d.chassis_no,
                manufacturing_year: d.manufacturing_year,
                manufacturer: d.manufacturer,
                variant_model: d.variant_model,
                axles: d.axles,
                num_wheels: d.num_wheels,
                num_tyres: d.num_tyres,
                vehicle_class: d.vehicle_class,
                fuel_type: d.fuel_type,
                emission_norm: d.emission_norm,
                gps_installed: optBool(d.gps_installed),
                agreement_type: d.agreement_type,
                agreement_no: d.agreement_no,
                agreement_date: d.agreement_date
              });
              if (validated.manufacturer) await upsertDropdownOption(client, cid, "MANUFACTURER", validated.manufacturer, null, actor);
              if (validated.variant_model) await upsertDropdownOption(client, cid, "MODEL", validated.variant_model, validated.manufacturer, actor);
              if (validated.agreement_type) await upsertDropdownOption(client, cid, "AGREEMENT_TYPE", validated.agreement_type, null, actor);
              if (validated.vehicle_class) await upsertDropdownOption(client, cid, "VEHICLE_CLASS", validated.vehicle_class, null, actor);
              if (validated.fuel_type) await upsertDropdownOption(client, cid, "FUEL_TYPE", validated.fuel_type, null, actor);
              if (validated.emission_norm) await upsertDropdownOption(client, cid, "EMISSION_NORM", validated.emission_norm, null, actor);

              const existing = d.vehicle_code ? await resolveVehicleRef(client, cid, d.vehicle_code) : null;
              if (existing) {
                await client.query(
                  `UPDATE public.erp_vehicles
                   SET is_owned=$3, engine_no=$4, chassis_no=$5, manufacturing_year=$6,
                       manufacturer=$7, variant_model=$8, axles=$9, num_wheels=$10, num_tyres=$11,
                       vehicle_class=$12, fuel_type=$13, emission_norm=$14, gps_installed=$15,
                       agreement_type=$16, agreement_no=$17, agreement_date=$18,
                       updated_by=$19, updated_at=NOW()
                   WHERE company_id=$1 AND vehicle_id=$2`,
                  [
                    cid, existing.vehicle_id, validated.is_owned, validated.engine_no, validated.chassis_no,
                    validated.manufacturing_year, validated.manufacturer, validated.variant_model,
                    validated.axles, validated.num_wheels, validated.num_tyres, validated.vehicle_class,
                    validated.fuel_type, validated.emission_norm, validated.gps_installed,
                    validated.agreement_type, validated.agreement_no, validated.agreement_date, actor
                  ]
                );
                updated++;
              } else {
                const vcode = await generateVehicleCode(client, cid);
                await client.query(
                  `INSERT INTO public.erp_vehicles (
                     company_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model, axles, num_wheels, num_tyres,
                     vehicle_class, fuel_type, emission_norm, gps_installed,
                     po_no, po_date, agreement_type, agreement_no, agreement_date,
                     created_by, updated_by
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NULL,NULL,$16,$17,$18,$19,$19)`,
                  [
                    cid, vcode, validated.is_owned, validated.engine_no, validated.chassis_no,
                    validated.manufacturing_year, validated.manufacturer, validated.variant_model,
                    validated.axles, validated.num_wheels, validated.num_tyres, validated.vehicle_class,
                    validated.fuel_type, validated.emission_norm, validated.gps_installed,
                    validated.agreement_type, validated.agreement_no, validated.agreement_date, actor
                  ]
                );
                imported++;
              }
            } else {
              const vh = await resolveVehicleRef(client, cid, d.vehicle_code);
              if (!vh) throw new Error(`Vehicle "${d.vehicle_code || "(blank)"}" not found. Create it in VHC-01 Basic first.`);

              if (mod === "body") {
                const splitList = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
                const val = validateBodyPayload({
                  ...d,
                  special_handling_types: splitList(d.special_handling_types),
                  hazmat_types: splitList(d.hazmat_types)
                });
                if (val.body_type) await upsertDropdownOption(client, cid, "BODY_TYPE", val.body_type, null, actor);
                if (val.body_builder) await upsertDropdownOption(client, cid, "BODY_BUILDER", val.body_builder, null, actor);
                if (val.body_material) await upsertDropdownOption(client, cid, "BODY_MATERIAL", val.body_material, null, actor);
                if (val.capacity_unit) await upsertDropdownOption(client, cid, "CAPACITY_UNIT", val.capacity_unit, null, actor);
                await client.query(
                  `INSERT INTO public.erp_vehicle_body (
                     company_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
                     body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
                     capacity_unit, special_handling_types, special_body_notes,
                     hazmat_types, hazard_un_ref, safety_body_features, updated_by, updated_at
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,$17,$18,$19,NOW())
                   ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
                     goods_classification=EXCLUDED.goods_classification, body_type=EXCLUDED.body_type,
                     body_builder=EXCLUDED.body_builder, body_ident_no=EXCLUDED.body_ident_no,
                     body_mfg_year=EXCLUDED.body_mfg_year, body_material=EXCLUDED.body_material,
                     body_length=EXCLUDED.body_length, body_width=EXCLUDED.body_width,
                     body_height=EXCLUDED.body_height, body_capacity=EXCLUDED.body_capacity,
                     capacity_unit=EXCLUDED.capacity_unit,
                     special_handling_types=EXCLUDED.special_handling_types,
                     special_body_notes=EXCLUDED.special_body_notes,
                     hazmat_types=EXCLUDED.hazmat_types, hazard_un_ref=EXCLUDED.hazard_un_ref,
                     safety_body_features=EXCLUDED.safety_body_features,
                     updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                  [
                    cid, vh.vehicle_id, val.goods_classification, val.body_type, val.body_builder, val.body_ident_no,
                    val.body_mfg_year, val.body_material, val.body_length, val.body_width, val.body_height, val.body_capacity,
                    val.capacity_unit, JSON.stringify(val.special_handling_types), val.special_body_notes,
                    JSON.stringify(val.hazmat_types), val.hazard_un_ref, val.safety_body_features, actor
                  ]
                );
                updated++;
              } else if (mod === "compliance") {
                const items = {};
                for (const it of COMPLIANCE_ITEMS) {
                  items[it.key] = { applicable: d[`item__${it.key}`] || "", option_type: it.hasType ? (d.insurance_type || "") : "", basis: "" };
                }
                const val = validateCompliancePayload({
                  is_registered: optBool(d.is_registered),
                  reg_no: d.reg_no,
                  reg_date: d.reg_date,
                  owner_name: d.owner_name,
                  rto_authority: d.rto_authority,
                  has_hypothecation: optBool(d.has_hypothecation),
                  insurance_type: d.insurance_type,
                  items
                });
                if (val.insurance_type) await upsertDropdownOption(client, cid, "INSURANCE_TYPE", val.insurance_type, null, actor);
                await client.query(
                  `INSERT INTO public.erp_vehicle_compliance (
                     company_id, vehicle_id, is_registered, reg_no, reg_date, owner_name, rto_authority,
                     has_hypothecation, has_insurance, insurance_type, items, updated_by, updated_at
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,NOW())
                   ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
                     is_registered=EXCLUDED.is_registered, reg_no=EXCLUDED.reg_no, reg_date=EXCLUDED.reg_date,
                     owner_name=EXCLUDED.owner_name, rto_authority=EXCLUDED.rto_authority,
                     has_hypothecation=EXCLUDED.has_hypothecation, has_insurance=EXCLUDED.has_insurance,
                     insurance_type=EXCLUDED.insurance_type, items=EXCLUDED.items,
                     updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                  [
                    cid, vh.vehicle_id, val.is_registered, val.reg_no, val.reg_date, val.owner_name, val.rto_authority,
                    val.has_hypothecation, val.has_insurance, val.insurance_type, JSON.stringify(val.items), actor
                  ]
                );
                updated++;
              } else if (mod === "maintenance") {
                const notes = optStr(d.notes, 2000);
                await client.query(
                  `INSERT INTO public.erp_vehicle_maintenance (company_id, vehicle_id, notes, updated_by, updated_at)
                   VALUES ($1,$2,$3,$4,NOW())
                   ON CONFLICT (company_id, vehicle_id) DO UPDATE SET notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                  [cid, vh.vehicle_id, notes, actor]
                );
                updated++;
              } else if (mod === "accounting") {
                let partyId = null;
                if (d.dealer_party_code) {
                  const pr = await client.query(
                    `SELECT party_id, legal_name FROM public.party_master WHERE company_id=$1 AND UPPER(party_code)=UPPER($2) LIMIT 1`,
                    [cid, d.dealer_party_code]
                  ).catch(() => ({ rows: [] }));
                  if (pr.rows[0]) {
                    partyId = pr.rows[0].party_id;
                    if (!d.dealer_name) d.dealer_name = pr.rows[0].legal_name;
                  }
                }
                const val = validateAccountingPayload({ ...d, dealer_party_id: partyId, has_hypothecation: optBool(d.has_hypothecation) });
                if (val.acct_classification) await upsertDropdownOption(client, cid, "ACCT_CLASSIFICATION", val.acct_classification, null, actor);
                if (val.it_classification) await upsertDropdownOption(client, cid, "IT_CLASSIFICATION", val.it_classification, null, actor);
                if (val.asset_nature) await upsertDropdownOption(client, cid, "ASSET_NATURE", val.asset_nature, null, actor);
                await client.query(
                  `INSERT INTO public.erp_vehicle_accounting (
                     company_id, vehicle_id, quotation_no, quotation_date, invoice_no, invoice_date,
                     dealer_party_id, dealer_party_code, dealer_name,
                     acct_classification, it_classification, asset_nature, put_to_use_date,
                     asset_cost, salvage_value, asset_gl_code, cost_center,
                     has_hypothecation, lender_name, loan_agreement_no, loan_agreement_date,
                     loan_account_ref, loan_amount,
                     dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate,
                     notes, updated_by, updated_at
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,NOW())
                   ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
                     quotation_no=EXCLUDED.quotation_no, quotation_date=EXCLUDED.quotation_date,
                     invoice_no=EXCLUDED.invoice_no, invoice_date=EXCLUDED.invoice_date,
                     dealer_party_id=EXCLUDED.dealer_party_id, dealer_party_code=EXCLUDED.dealer_party_code,
                     dealer_name=EXCLUDED.dealer_name, acct_classification=EXCLUDED.acct_classification,
                     it_classification=EXCLUDED.it_classification, asset_nature=EXCLUDED.asset_nature,
                     put_to_use_date=EXCLUDED.put_to_use_date, asset_cost=EXCLUDED.asset_cost,
                     salvage_value=EXCLUDED.salvage_value, asset_gl_code=EXCLUDED.asset_gl_code,
                     cost_center=EXCLUDED.cost_center, has_hypothecation=EXCLUDED.has_hypothecation,
                     lender_name=EXCLUDED.lender_name, loan_agreement_no=EXCLUDED.loan_agreement_no,
                     loan_agreement_date=EXCLUDED.loan_agreement_date, loan_account_ref=EXCLUDED.loan_account_ref,
                     loan_amount=EXCLUDED.loan_amount, dep_method=EXCLUDED.dep_method,
                     useful_life_years=EXCLUDED.useful_life_years, companies_act_dep_rate=EXCLUDED.companies_act_dep_rate,
                     it_dep_rate=EXCLUDED.it_dep_rate, notes=EXCLUDED.notes,
                     updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                  [
                    cid, vh.vehicle_id, val.quotation_no, val.quotation_date, val.invoice_no, val.invoice_date,
                    val.dealer_party_id, val.dealer_party_code, val.dealer_name,
                    val.acct_classification, val.it_classification, val.asset_nature, val.put_to_use_date,
                    val.asset_cost, val.salvage_value, val.asset_gl_code, val.cost_center,
                    val.has_hypothecation, val.lender_name, val.loan_agreement_no, val.loan_agreement_date,
                    val.loan_account_ref, val.loan_amount,
                    val.dep_method, val.useful_life_years, val.companies_act_dep_rate, val.it_dep_rate,
                    val.notes, actor
                  ]
                );
                updated++;
              }
            }
            await client.query("COMMIT");
          } catch (rowErr) {
            await client.query("ROLLBACK").catch(() => {});
            errors.push({ row: entry.rowNum, message: friendlyDbError(rowErr) });
          }
        }
      } finally {
        client.release();
      }
      return sendJson(res, 200, {
        success: true,
        imported,
        updated,
        skipped: errors.length,
        errors: errors.slice(0, 50),
        message: `Excel import done: ${imported} created, ${updated} updated, ${errors.length} skipped.`
      });
    }

    // =========================================================
    // SECURE ATTACHMENTS API (VHC-01 to VHC-04)
    // =========================================================
    const attFileMatch = urlPath.match(/^\/api\/vhc-basic\/attachments\/file\/(\d+)$/);
    if (attFileMatch && req.method === "GET") {
      const aid = Number(attFileMatch[1]);
      const r = await pool.query(
        `SELECT file_name, mime_type, file_data FROM public.erp_vehicle_attachments WHERE company_id=$1 AND attachment_id=$2 LIMIT 1`,
        [cid, aid]
      );
      if (!r.rows[0]) return deny(res, 404, "ATTACHMENT NOT FOUND");
      const row = r.rows[0];
      const isInline = INLINE_SAFE_MIME.has(row.mime_type);
      return sendBinary(res, row.file_data, row.file_name, row.mime_type, isInline);
    }

    if (attFileMatch && req.method === "DELETE") {
      const aid = Number(attFileMatch[1]);
      const del = await pool.query(
        `DELETE FROM public.erp_vehicle_attachments WHERE company_id=$1 AND attachment_id=$2 RETURNING attachment_id, file_name`,
        [cid, aid]
      );
      if (!del.rowCount) return deny(res, 404, "ATTACHMENT NOT FOUND");
      return sendJson(res, 200, { success: true, message: `Deleted ${del.rows[0].file_name}.` });
    }

    const attListMatch = urlPath.match(/^\/api\/vhc-basic\/attachments\/(\d+)$/);
    if (attListMatch && req.method === "GET") {
      const vid = Number(attListMatch[1]);
      const formCode = new URL(req.url, "http://localhost").searchParams.get("form_code") || "";
      const params = [cid, vid];
      let where = "company_id=$1 AND vehicle_id=$2";
      if (formCode && ALLOWED_FORM_CODES.has(formCode)) {
        params.push(formCode);
        where += ` AND form_code=$${params.length}`;
      }
      const r = await pool.query(
        `SELECT attachment_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, created_at
         FROM public.erp_vehicle_attachments
         WHERE ${where}
         ORDER BY attachment_id DESC`,
        params
      );
      return sendJson(res, 200, { success: true, attachments: r.rows });
    }

    if (attListMatch && req.method === "POST") {
      const vid = Number(attListMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vid);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const body = await readBody(req, 8 * 1024 * 1024);
      const formCode = cleanStr(body?.form_code, 16).toUpperCase();
      const sectionKey = cleanStr(body?.section_key, 80).replace(/[^a-zA-Z0-9_-]/g, "");
      if (!ALLOWED_FORM_CODES.has(formCode)) return deny(res, 400, "INVALID FORM CODE");
      if (!sectionKey) return deny(res, 400, "MISSING ATTACHMENT SECTION");

      const fileName = safeFileName(body?.file_name);
      const ext = (fileName.includes(".") ? fileName.split(".").pop() : "").toLowerCase();
      if (!ALLOWED_UPLOAD_EXT.has(ext)) {
        return deny(res, 400, "Allowed files: PDF, PNG, JPG, JPEG, WEBP, XLSX, XLS, CSV, TXT.");
      }
      const rawB64 = String(body?.data_base64 || "").replace(/^data:[^;]+;base64,/, "");
      const buf = Buffer.from(rawB64, "base64");
      if (!buf.length) return deny(res, 400, "Uploaded file is empty.");
      if (buf.length > MAX_ATTACHMENT_BYTES) return deny(res, 400, "Maximum file size is 5 MB.");

      const mimeMap = {
        pdf: "application/pdf",
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        webp: "image/webp",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        xls: "application/vnd.ms-excel",
        csv: "text/csv",
        txt: "text/plain"
      };
      const safeMime = mimeMap[ext] || "application/octet-stream";

      const ins = await pool.query(
        `INSERT INTO public.erp_vehicle_attachments (
           company_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, file_data, uploaded_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING attachment_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, created_at`,
        [cid, vid, formCode, sectionKey, fileName, safeMime, buf.length, buf, actor]
      );
      return sendJson(res, 201, { success: true, attachment: ins.rows[0], message: `Attached ${fileName}.` });
    }

    // Form 01 Tab 1: Basic Create
    if (req.method === "POST" && urlPath === "/api/vhc-basic/vehicles") {
      const data = validateVehiclePayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1)", [88010000 + (cid % 100000)]);
        if (data.manufacturer) await upsertDropdownOption(client, cid, "MANUFACTURER", data.manufacturer, null, actor);
        if (data.variant_model) await upsertDropdownOption(client, cid, "MODEL", data.variant_model, data.manufacturer, actor);
        if (data.agreement_type) await upsertDropdownOption(client, cid, "AGREEMENT_TYPE", data.agreement_type, null, actor);
        if (data.vehicle_class) await upsertDropdownOption(client, cid, "VEHICLE_CLASS", data.vehicle_class, null, actor);
        if (data.fuel_type) await upsertDropdownOption(client, cid, "FUEL_TYPE", data.fuel_type, null, actor);
        if (data.emission_norm) await upsertDropdownOption(client, cid, "EMISSION_NORM", data.emission_norm, null, actor);

        const vehicleCode = await generateVehicleCode(client, cid);
        const ins = await client.query(
          `INSERT INTO public.erp_vehicles (
             company_id, vehicle_code, is_owned, engine_no, chassis_no,
             manufacturing_year, manufacturer, variant_model,
             axles, num_wheels, num_tyres, vehicle_class,
             fuel_type, emission_norm, gps_installed,
             po_no, po_date, agreement_type, agreement_no, agreement_date,
             created_by, updated_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NULL,NULL,$16,$17,$18,$19,$19)
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     fuel_type, emission_norm, gps_installed,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleCode, data.is_owned, data.engine_no, data.chassis_no,
            data.manufacturing_year, data.manufacturer, data.variant_model,
            data.axles, data.num_wheels, data.num_tyres, data.vehicle_class,
            data.fuel_type, data.emission_norm, data.gps_installed,
            data.agreement_type, data.agreement_no, data.agreement_date, actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 201, { success: true, vehicle: { ...ins.rows[0], goods_tier: "GENERAL" }, options, message: `Vehicle ${vehicleCode} saved.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    const idMatch = urlPath.match(/^\/api\/vhc-basic\/vehicles\/(\d+)$/);
    if (req.method === "PUT" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) return deny(res, 400, "INVALID VEHICLE ID");
      const data = validateVehiclePayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.manufacturer) await upsertDropdownOption(client, cid, "MANUFACTURER", data.manufacturer, null, actor);
        if (data.variant_model) await upsertDropdownOption(client, cid, "MODEL", data.variant_model, data.manufacturer, actor);
        if (data.agreement_type) await upsertDropdownOption(client, cid, "AGREEMENT_TYPE", data.agreement_type, null, actor);
        if (data.vehicle_class) await upsertDropdownOption(client, cid, "VEHICLE_CLASS", data.vehicle_class, null, actor);
        if (data.fuel_type) await upsertDropdownOption(client, cid, "FUEL_TYPE", data.fuel_type, null, actor);
        if (data.emission_norm) await upsertDropdownOption(client, cid, "EMISSION_NORM", data.emission_norm, null, actor);

        const upd = await client.query(
          `UPDATE public.erp_vehicles
           SET is_owned=$3, engine_no=$4, chassis_no=$5, manufacturing_year=$6,
               manufacturer=$7, variant_model=$8, axles=$9, num_wheels=$10, num_tyres=$11,
               vehicle_class=$12, fuel_type=$13, emission_norm=$14, gps_installed=$15,
               agreement_type=$16, agreement_no=$17, agreement_date=$18,
               updated_by=$19, updated_at=NOW()
           WHERE company_id=$1 AND vehicle_id=$2 AND is_active=TRUE
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     fuel_type, emission_norm, gps_installed,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleId, data.is_owned, data.engine_no, data.chassis_no, data.manufacturing_year,
            data.manufacturer, data.variant_model, data.axles, data.num_wheels, data.num_tyres,
            data.vehicle_class, data.fuel_type, data.emission_norm, data.gps_installed,
            data.agreement_type, data.agreement_no, data.agreement_date, actor
          ]
        );
        if (!upd.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "VEHICLE NOT FOUND"); }
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, vehicle: upd.rows[0], options, message: `Vehicle ${upd.rows[0].vehicle_code} updated.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (req.method === "DELETE" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) return deny(res, 400, "INVALID VEHICLE ID");
      const del = await pool.query(
        `UPDATE public.erp_vehicles SET is_active=FALSE, updated_by=$3, updated_at=NOW()
         WHERE company_id=$1 AND vehicle_id=$2 AND is_active=TRUE RETURNING vehicle_code`,
        [cid, vehicleId, actor]
      );
      if (!del.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
      return sendJson(res, 200, { success: true, message: `Vehicle ${del.rows[0].vehicle_code} deleted.` });
    }

    // Form 01 Tab 2: Body Details
    const bodyMatch = urlPath.match(/^\/api\/vhc-basic\/body\/(\d+)$/);
    if (bodyMatch && req.method === "GET") {
      const r = await pool.query(
        `SELECT body_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
                body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
                capacity_unit, special_handling_types, special_body_notes,
                hazmat_types, hazard_un_ref, safety_body_features, updated_at
         FROM public.erp_vehicle_body WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
        [cid, Number(bodyMatch[1])]
      );
      const row = r.rows[0] ? { ...r.rows[0], goods_classification: normalizeGoodsTier(r.rows[0].goods_classification) } : null;
      return sendJson(res, 200, { success: true, body: row });
    }

    if (bodyMatch && req.method === "PUT") {
      const vehicleId = Number(bodyMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const data = validateBodyPayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.body_type) await upsertDropdownOption(client, cid, "BODY_TYPE", data.body_type, null, actor);
        if (data.body_builder) await upsertDropdownOption(client, cid, "BODY_BUILDER", data.body_builder, null, actor);
        if (data.body_material) await upsertDropdownOption(client, cid, "BODY_MATERIAL", data.body_material, null, actor);
        if (data.capacity_unit) await upsertDropdownOption(client, cid, "CAPACITY_UNIT", data.capacity_unit, null, actor);

        const up = await client.query(
          `INSERT INTO public.erp_vehicle_body (
             company_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
             body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
             capacity_unit, special_handling_types, special_body_notes,
             hazmat_types, hazard_un_ref, safety_body_features, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,$17,$18,$19,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             goods_classification=EXCLUDED.goods_classification, body_type=EXCLUDED.body_type,
             body_builder=EXCLUDED.body_builder, body_ident_no=EXCLUDED.body_ident_no,
             body_mfg_year=EXCLUDED.body_mfg_year, body_material=EXCLUDED.body_material,
             body_length=EXCLUDED.body_length, body_width=EXCLUDED.body_width,
             body_height=EXCLUDED.body_height, body_capacity=EXCLUDED.body_capacity,
             capacity_unit=EXCLUDED.capacity_unit,
             special_handling_types=EXCLUDED.special_handling_types,
             special_body_notes=EXCLUDED.special_body_notes,
             hazmat_types=EXCLUDED.hazmat_types, hazard_un_ref=EXCLUDED.hazard_un_ref,
             safety_body_features=EXCLUDED.safety_body_features,
             updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING body_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
                     body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
                     capacity_unit, special_handling_types, special_body_notes,
                     hazmat_types, hazard_un_ref, safety_body_features, updated_at`,
          [
            cid, vehicleId, data.goods_classification, data.body_type, data.body_builder, data.body_ident_no,
            data.body_mfg_year, data.body_material, data.body_length, data.body_width, data.body_height, data.body_capacity,
            data.capacity_unit, JSON.stringify(data.special_handling_types), data.special_body_notes,
            JSON.stringify(data.hazmat_types), data.hazard_un_ref, data.safety_body_features, actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, {
          success: true,
          body: up.rows[0],
          options,
          law_compliance_keys: getRequiredComplianceKeys(data.goods_classification, data.special_handling_types, data.hazmat_types),
          message: `Body details saved for ${vh.vehicle_code} (${data.goods_classification}).`
        });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // Form 02: Compliance Master (NO transaction dates!)
    if (req.method === "GET" && urlPath === "/api/vhc-basic/compliance-register") {
      const r = await pool.query(
        `SELECT v.vehicle_id, v.vehicle_code, v.engine_no, v.chassis_no, b.goods_classification,
                c.is_registered, c.reg_no, to_char(c.reg_date, 'YYYY-MM-DD') AS reg_date,
                c.owner_name, c.rto_authority, c.has_hypothecation, c.has_insurance, c.insurance_type,
                c.updated_at
         FROM public.erp_vehicle_compliance c
         JOIN public.erp_vehicles v ON v.company_id=c.company_id AND v.vehicle_id=c.vehicle_id AND v.is_active=TRUE
         LEFT JOIN public.erp_vehicle_body b ON b.company_id=v.company_id AND b.vehicle_id=v.vehicle_id
         WHERE c.company_id=$1 ORDER BY c.updated_at DESC LIMIT 500`,
        [cid]
      );
      return sendJson(res, 200, { success: true, records: r.rows.map(x => ({ ...x, goods_tier: normalizeGoodsTier(x.goods_classification) })) });
    }

    const compMatch = urlPath.match(/^\/api\/vhc-basic\/compliance\/(\d+)$/);
    if (compMatch && req.method === "GET") {
      const vid = Number(compMatch[1]);
      const [cr, br] = await Promise.all([
        pool.query(
          `SELECT compliance_id, vehicle_id, is_registered, reg_no, to_char(reg_date, 'YYYY-MM-DD') AS reg_date,
                  owner_name, rto_authority, has_hypothecation, has_insurance, insurance_type, items, updated_at
           FROM public.erp_vehicle_compliance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        ),
        pool.query(
          `SELECT goods_classification, special_handling_types, hazmat_types FROM public.erp_vehicle_body WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        )
      ]);
      const goodsTier = normalizeGoodsTier(br.rows[0]?.goods_classification);
      const spTypes = Array.isArray(br.rows[0]?.special_handling_types) ? br.rows[0].special_handling_types : [];
      const hzTypes = Array.isArray(br.rows[0]?.hazmat_types) ? br.rows[0].hazmat_types : [];
      return sendJson(res, 200, {
        success: true,
        compliance: cr.rows[0] || null,
        goods_tier: goodsTier,
        special_handling_types: spTypes,
        hazmat_types: hzTypes,
        law_compliance_keys: getRequiredComplianceKeys(goodsTier, spTypes, hzTypes)
      });
    }

    if (compMatch && req.method === "PUT") {
      const vehicleId = Number(compMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const data = validateCompliancePayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.insurance_type) await upsertDropdownOption(client, cid, "INSURANCE_TYPE", data.insurance_type, null, actor);
        const up = await client.query(
          `INSERT INTO public.erp_vehicle_compliance (
             company_id, vehicle_id, is_registered, reg_no, reg_date, owner_name, rto_authority,
             has_hypothecation, has_insurance, insurance_type, items, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             is_registered=EXCLUDED.is_registered, reg_no=EXCLUDED.reg_no, reg_date=EXCLUDED.reg_date,
             owner_name=EXCLUDED.owner_name, rto_authority=EXCLUDED.rto_authority,
             has_hypothecation=EXCLUDED.has_hypothecation, has_insurance=EXCLUDED.has_insurance,
             insurance_type=EXCLUDED.insurance_type, items=EXCLUDED.items,
             updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING compliance_id, vehicle_id, is_registered, reg_no, to_char(reg_date, 'YYYY-MM-DD') AS reg_date,
                     owner_name, rto_authority, has_hypothecation, has_insurance, insurance_type, items, updated_at`,
          [
            cid, vehicleId, data.is_registered, data.reg_no, data.reg_date, data.owner_name, data.rto_authority,
            data.has_hypothecation, data.has_insurance, data.insurance_type, JSON.stringify(data.items), actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, compliance: up.rows[0], options, message: `Compliance master saved for ${vh.vehicle_code}.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // Form 04: Accounting Master
    if (req.method === "GET" && urlPath === "/api/vhc-basic/accounting-register") {
      const r = await pool.query(
        `SELECT v.vehicle_id, v.vehicle_code, v.engine_no, v.chassis_no,
                a.invoice_no, to_char(a.invoice_date, 'YYYY-MM-DD') AS invoice_date,
                a.dealer_party_code, a.dealer_name, a.acct_classification, a.it_classification,
                a.asset_cost, a.dep_method, a.useful_life_years, a.companies_act_dep_rate, a.it_dep_rate,
                a.has_hypothecation, a.lender_name, a.updated_at
         FROM public.erp_vehicle_accounting a
         JOIN public.erp_vehicles v ON v.company_id=a.company_id AND v.vehicle_id=a.vehicle_id AND v.is_active=TRUE
         WHERE a.company_id=$1 ORDER BY a.updated_at DESC LIMIT 500`,
        [cid]
      );
      return sendJson(res, 200, { success: true, records: r.rows });
    }

    const acctMatch = urlPath.match(/^\/api\/vhc-basic\/accounting\/(\d+)$/);
    if (acctMatch && req.method === "GET") {
      const vid = Number(acctMatch[1]);
      const [ar, cr] = await Promise.all([
        pool.query(
          `SELECT vehicle_id, quotation_no, to_char(quotation_date, 'YYYY-MM-DD') AS quotation_date,
                  invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                  dealer_party_id, dealer_party_code, dealer_name,
                  acct_classification, it_classification, asset_nature,
                  to_char(put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
                  asset_cost, salvage_value, asset_gl_code, cost_center,
                  has_hypothecation, lender_name, loan_agreement_no,
                  to_char(loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
                  loan_account_ref, loan_amount,
                  dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, notes, updated_at
           FROM public.erp_vehicle_accounting WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        ),
        pool.query(
          `SELECT has_hypothecation FROM public.erp_vehicle_compliance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        )
      ]);
      return sendJson(res, 200, {
        success: true,
        record: ar.rows[0] || null,
        compliance_hypothecation: cr.rows[0]?.has_hypothecation ?? null
      });
    }

    if (acctMatch && req.method === "PUT") {
      const vehicleId = Number(acctMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const data = validateAccountingPayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.acct_classification) await upsertDropdownOption(client, cid, "ACCT_CLASSIFICATION", data.acct_classification, null, actor);
        if (data.it_classification) await upsertDropdownOption(client, cid, "IT_CLASSIFICATION", data.it_classification, null, actor);
        if (data.asset_nature) await upsertDropdownOption(client, cid, "ASSET_NATURE", data.asset_nature, null, actor);

        const up = await client.query(
          `INSERT INTO public.erp_vehicle_accounting (
             company_id, vehicle_id, quotation_no, quotation_date, invoice_no, invoice_date,
             dealer_party_id, dealer_party_code, dealer_name,
             acct_classification, it_classification, asset_nature, put_to_use_date,
             asset_cost, salvage_value, asset_gl_code, cost_center,
             has_hypothecation, lender_name, loan_agreement_no, loan_agreement_date,
             loan_account_ref, loan_amount,
             dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate,
             notes, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             quotation_no=EXCLUDED.quotation_no, quotation_date=EXCLUDED.quotation_date,
             invoice_no=EXCLUDED.invoice_no, invoice_date=EXCLUDED.invoice_date,
             dealer_party_id=EXCLUDED.dealer_party_id, dealer_party_code=EXCLUDED.dealer_party_code,
             dealer_name=EXCLUDED.dealer_name,
             acct_classification=EXCLUDED.acct_classification, it_classification=EXCLUDED.it_classification,
             asset_nature=EXCLUDED.asset_nature, put_to_use_date=EXCLUDED.put_to_use_date,
             asset_cost=EXCLUDED.asset_cost, salvage_value=EXCLUDED.salvage_value,
             asset_gl_code=EXCLUDED.asset_gl_code, cost_center=EXCLUDED.cost_center,
             has_hypothecation=EXCLUDED.has_hypothecation, lender_name=EXCLUDED.lender_name,
             loan_agreement_no=EXCLUDED.loan_agreement_no, loan_agreement_date=EXCLUDED.loan_agreement_date,
             loan_account_ref=EXCLUDED.loan_account_ref, loan_amount=EXCLUDED.loan_amount,
             dep_method=EXCLUDED.dep_method, useful_life_years=EXCLUDED.useful_life_years,
             companies_act_dep_rate=EXCLUDED.companies_act_dep_rate, it_dep_rate=EXCLUDED.it_dep_rate,
             notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING vehicle_id, quotation_no, to_char(quotation_date, 'YYYY-MM-DD') AS quotation_date,
                     invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                     dealer_party_id, dealer_party_code, dealer_name,
                     acct_classification, it_classification, asset_nature,
                     to_char(put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
                     asset_cost, salvage_value, asset_gl_code, cost_center,
                     has_hypothecation, lender_name, loan_agreement_no,
                     to_char(loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
                     loan_account_ref, loan_amount,
                     dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, notes, updated_at`,
          [
            cid, vehicleId, data.quotation_no, data.quotation_date, data.invoice_no, data.invoice_date,
            data.dealer_party_id, data.dealer_party_code, data.dealer_name,
            data.acct_classification, data.it_classification, data.asset_nature, data.put_to_use_date,
            data.asset_cost, data.salvage_value, data.asset_gl_code, data.cost_center,
            data.has_hypothecation, data.lender_name, data.loan_agreement_no, data.loan_agreement_date,
            data.loan_account_ref, data.loan_amount,
            data.dep_method, data.useful_life_years, data.companies_act_dep_rate, data.it_dep_rate,
            data.notes, actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, record: up.rows[0], options, message: `Accounting master saved for ${vh.vehicle_code}.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // Form 03: Maintenance starter table
    const mntMatch = urlPath.match(/^\/api\/vhc-basic\/maintenance\/(\d+)$/);
    if (mntMatch) {
      const vehicleId = Number(mntMatch[1]);
      if (req.method === "GET") {
        const r = await pool.query(
          `SELECT vehicle_id, notes, updated_at FROM public.erp_vehicle_maintenance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vehicleId]
        );
        return sendJson(res, 200, { success: true, record: r.rows[0] || null });
      }
      if (req.method === "PUT") {
        const vh = await ensureVehicleExists(pool, cid, vehicleId);
        if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
        const notes = optStr((await readBody(req))?.notes, 2000);
        const up = await pool.query(
          `INSERT INTO public.erp_vehicle_maintenance (company_id, vehicle_id, notes, updated_by, updated_at)
           VALUES ($1,$2,$3,$4,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING vehicle_id, notes, updated_at`,
          [cid, vehicleId, notes, actor]
        );
        return sendJson(res, 200, { success: true, record: up.rows[0], message: `Maintenance note saved for ${vh.vehicle_code}.` });
      }
    }

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    const status = err?.statusCode || (err?.code === "23505" ? 409 : 500);
    return deny(res, status, friendlyDbError(err));
  }
}

vhcBasicApi.ensureSchema = ensureSchema;
vhcBasicApi.validateVehiclePayload = validateVehiclePayload;
vhcBasicApi.validateBodyPayload = validateBodyPayload;
vhcBasicApi.validateCompliancePayload = validateCompliancePayload;
vhcBasicApi.validateAccountingPayload = validateAccountingPayload;
vhcBasicApi.computeCompaniesActRate = computeCompaniesActRate;
vhcBasicApi.normalizeGoodsTier = normalizeGoodsTier;
vhcBasicApi.COMPLIANCE_ITEMS = COMPLIANCE_ITEMS;
vhcBasicApi.GOODS_CLASSES = GOODS_CLASSES;
vhcBasicApi.SPECIAL_HANDLING_TYPES = SPECIAL_HANDLING_TYPES;
vhcBasicApi.SPECIAL_HANDLING_RULES = SPECIAL_HANDLING_RULES;
vhcBasicApi.HAZMAT_TYPES = HAZMAT_TYPES;
vhcBasicApi.HAZMAT_RULES = HAZMAT_RULES;
vhcBasicApi.getRequiredComplianceKeys = getRequiredComplianceKeys;
module.exports = vhcBasicApi;
