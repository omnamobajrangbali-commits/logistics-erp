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
  getSchema,
  buildTemplateWorkbook,
  buildExportWorkbook,
  parseAndValidateExcel,
  parseAndValidateExcelDetailed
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
  OWNER_NAME: [],
  RTO_AUTHORITY: [],
  ASSET_GL: [
    "FA-VEH-1001 · Commercial Vehicles — Chassis",
    "FA-VEH-1002 · Commercial Vehicles — Body",
    "FA-VEH-1003 · Refrigerated / Special Bodies",
    "FA-VEH-1004 · Hazmat / Tanker Assets"
  ],
  EXPENSE_GL: [
    "EXP-INS-5001 · Vehicle Insurance Expense",
    "EXP-TAX-5002 · Road & Border Tax Expense",
    "EXP-PRM-5003 · Permits & RTO Fees",
    "EXP-FIT-5004 · Fitness & PUC Expense",
    "EXP-SAF-5005 · Hazmat / PESO / Safety Compliance"
  ],
  COST_CENTER: [
    "CC-FLEET-MAIN · Fleet Operations — Central",
    "CC-FLEET-GEN · General Cargo Fleet",
    "CC-FLEET-COLD · Cold Chain / Special Fleet",
    "CC-FLEET-HAZ · Hazardous Cargo Fleet"
  ],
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
  ],
  LIABILITY_GL: [],
  INCOME_GL: []
};

const COA_OPTION_TYPES = new Set(["ASSET_GL", "EXPENSE_GL", "LIABILITY_GL", "INCOME_GL"]);
const ALLOWED_OPTION_TYPES = new Set(Object.keys(DEFAULT_OPTIONS).concat(["MANUFACTURER", "MODEL"]));
const ALLOWED_UPLOAD_EXT = new Set(["pdf", "png", "jpg", "jpeg", "webp", "xlsx", "xls", "csv", "txt"]);
const INLINE_SAFE_MIME = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_FORM_CODES = new Set(["VHC-01", "VHC-02", "VHC-03", "VHC-04"]);

let schemaPromise = null;
let schemaReady = false;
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
function slugKey(label) {
  return cleanStr(label, 60).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "custom_item";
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

function getActiveBodyTotal(bodyAssets) {
  if (!Array.isArray(bodyAssets)) return { cost: 0, count: 0, active: null };
  const activeList = bodyAssets.filter(b => b && b.is_active !== false);
  const active = activeList[0] || null;
  const cost = activeList.reduce((sum, b) => sum + (Number(b.base_cost || 0) + Number(b.gst_cap || 0) + Number(b.other_cost || 0)), 0);
  return { cost: Number(cost.toFixed(2)), count: activeList.length, active };
}

async function isSchemaAlreadyReady(pool) {
  try {
    const r = await pool.query(`
      SELECT
        to_regclass('public.erp_vehicle_dropdowns') IS NOT NULL AND
        to_regclass('public.erp_vehicles') IS NOT NULL AND
        to_regclass('public.erp_vehicle_body') IS NOT NULL AND
        to_regclass('public.erp_vehicle_compliance_catalog') IS NOT NULL AND
        to_regclass('public.erp_vehicle_compliance') IS NOT NULL AND
        to_regclass('public.erp_vehicle_maintenance') IS NOT NULL AND
        to_regclass('public.erp_vehicle_maintenance_plan') IS NOT NULL AND
        to_regclass('public.erp_vehicle_maintenance_history') IS NOT NULL AND
        to_regclass('public.erp_vehicle_accounting') IS NOT NULL AND
        to_regclass('public.erp_vehicle_attachments') IS NOT NULL AS all_tables,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'erp_vehicles' AND column_name = 'vendor_payable_gl_code'
        ) AS v_cols,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'erp_vehicle_body' AND column_name = 'body_asset_gl_code'
        ) AS b_cols,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'erp_vehicle_maintenance' AND column_name = 'cost_center'
        ) AS m_cols,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'erp_vehicle_accounting' AND column_name = 'loan_liability_gl_account_id'
        ) AS a_cols
    `);
    const row = r.rows && r.rows[0];
    return Boolean(row && row.all_tables && row.v_cols && row.b_cols && row.m_cols && row.a_cols);
  } catch {
    return false;
  }
}

async function ensureSchema(pool) {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    // Fast zero-lock check: skip advisory locks & ALTER TABLEs when schema is already up to date
    if (await isSchemaAlreadyReady(pool)) {
      schemaReady = true;
      return;
    }

    const client = await pool.connect();
    let locked = false;
    try {
      // Non-blocking advisory lock with bounded retry so a zombie session can never hang VHC APIs forever
      for (let attempt = 0; attempt < 12; attempt++) {
        const lk = await client.query("SELECT pg_try_advisory_lock(8801001) AS ok");
        if (lk.rows?.[0]?.ok) {
          locked = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!locked) {
        if (await isSchemaAlreadyReady(client)) {
          schemaReady = true;
          return;
        }
        throw Object.assign(
          new Error("Vehicle database schema is busy/locked by another process. Please retry in a few seconds."),
          { statusCode: 503 }
        );
      }

      await client.query("SET lock_timeout = '4s'");
      await client.query("SET statement_timeout = '12s'");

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
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS hire_expense_gl_code VARCHAR(180);`);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS vendor_payable_gl_code VARCHAR(180);`);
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
      await client.query(`ALTER TABLE public.erp_vehicle_body ADD COLUMN IF NOT EXISTS body_asset_gl_code VARCHAR(180);`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_body_veh ON public.erp_vehicle_body (company_id, vehicle_id);`);

      // Dynamic Compliance Catalog (System law items + Custom user-added items with CMP-xxxx ID & GL/Costing link!)
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_compliance_catalog (
          catalog_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          comp_code VARCHAR(30) NOT NULL,
          item_key VARCHAR(64) NOT NULL,
          item_label VARCHAR(180) NOT NULL,
          tier VARCHAR(20) NOT NULL DEFAULT 'GENERAL',
          has_type BOOLEAN NOT NULL DEFAULT FALSE,
          law_ref VARCHAR(160),
          law_note TEXT,
          expense_gl_code VARCHAR(140),
          cost_center VARCHAR(140),
          is_system BOOLEAN NOT NULL DEFAULT FALSE,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vhc_comp_cat_key ON public.erp_vehicle_compliance_catalog (company_id, item_key);`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vhc_comp_cat_code ON public.erp_vehicle_compliance_catalog (company_id, comp_code);`);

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
      await client.query(`ALTER TABLE public.erp_vehicle_maintenance ADD COLUMN IF NOT EXISTS maint_expense_gl_code VARCHAR(180);`);
      await client.query(`ALTER TABLE public.erp_vehicle_maintenance ADD COLUMN IF NOT EXISTS tyre_expense_gl_code VARCHAR(180);`);
      await client.query(`ALTER TABLE public.erp_vehicle_maintenance ADD COLUMN IF NOT EXISTS fuel_expense_gl_code VARCHAR(180);`);
      await client.query(`ALTER TABLE public.erp_vehicle_maintenance ADD COLUMN IF NOT EXISTS cost_center VARCHAR(160);`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_maintenance_veh ON public.erp_vehicle_maintenance (company_id, vehicle_id);`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_maintenance_plan (
          plan_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          group_code VARCHAR(40) NOT NULL,
          item_name VARCHAR(180) NOT NULL,
          applicability VARCHAR(20) NOT NULL DEFAULT 'YES' CHECK (applicability IN ('YES','NO','NA')),
          frequency_type VARCHAR(20) NOT NULL DEFAULT 'KM' CHECK (frequency_type IN ('KM','DAYS','MONTHS')),
          interval_value NUMERIC(12,2),
          last_service_date DATE,
          last_service_km NUMERIC(14,2),
          next_due_date DATE,
          next_due_km NUMERIC(14,2),
          expense_gl_code VARCHAR(180),
          cost_center VARCHAR(160),
          remarks TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_maintenance_plan_item ON public.erp_vehicle_maintenance_plan (company_id, vehicle_id, group_code, item_name);`);
      await client.query(`CREATE INDEX IF NOT EXISTS ix_erp_vehicle_maintenance_plan_due ON public.erp_vehicle_maintenance_plan (company_id, vehicle_id, next_due_date, next_due_km);`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_maintenance_history (
          history_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          group_code VARCHAR(40) NOT NULL,
          item_name VARCHAR(180) NOT NULL,
          service_date DATE NOT NULL,
          odometer_km NUMERIC(14,2),
          workshop_name VARCHAR(200),
          invoice_no VARCHAR(100),
          parts_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
          labour_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
          total_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
          expense_gl_code VARCHAR(180),
          cost_center VARCHAR(160),
          next_due_date DATE,
          next_due_km NUMERIC(14,2),
          remarks TEXT,
          created_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE INDEX IF NOT EXISTS ix_erp_vehicle_maintenance_history_vehicle ON public.erp_vehicle_maintenance_history (company_id, vehicle_id, service_date DESC);`);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_accounting (
          accounting_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          po_no VARCHAR(100),
          po_date DATE,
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
          chassis_gst_cap NUMERIC(14,2),
          other_cap_cost NUMERIC(14,2),
          salvage_value NUMERIC(14,2),
          salvage_pct NUMERIC(6,2),
          asset_gl_code VARCHAR(140),
          cost_center VARCHAR(140),
          has_hypothecation BOOLEAN,
          lender_name VARCHAR(160),
          loan_agreement_no VARCHAR(100),
          loan_agreement_date DATE,
          loan_account_ref VARCHAR(120),
          loan_amount NUMERIC(14,2),
          loan_interest_rate NUMERIC(6,2),
          loan_tenure_months INT,
          dep_method VARCHAR(20),
          useful_life_years NUMERIC(6,2),
          companies_act_dep_rate NUMERIC(6,2),
          it_dep_rate NUMERIC(6,2),
          body_assets JSONB NOT NULL DEFAULT '[]'::jsonb,
          notes TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const acctAlters = [
        "po_no VARCHAR(100)", "po_date DATE",
        "quotation_no VARCHAR(100)", "quotation_date DATE",
        "invoice_no VARCHAR(100)", "invoice_date DATE",
        "dealer_party_id BIGINT", "dealer_party_code VARCHAR(40)", "dealer_name VARCHAR(240)",
        "acct_classification VARCHAR(160)", "it_classification VARCHAR(160)", "asset_nature VARCHAR(100)",
        "put_to_use_date DATE", "asset_cost NUMERIC(14,2)", "chassis_gst_cap NUMERIC(14,2)",
        "other_cap_cost NUMERIC(14,2)", "salvage_value NUMERIC(14,2)", "salvage_pct NUMERIC(6,2)",
        "asset_gl_code VARCHAR(140)", "cost_center VARCHAR(140)",
        "has_hypothecation BOOLEAN", "lender_name VARCHAR(160)", "loan_agreement_no VARCHAR(100)",
        "loan_agreement_date DATE", "loan_account_ref VARCHAR(120)", "loan_amount NUMERIC(14,2)",
        "loan_interest_rate NUMERIC(6,2)", "loan_tenure_months INT",
        "dep_method VARCHAR(20)", "useful_life_years NUMERIC(6,2)",
        "companies_act_dep_rate NUMERIC(6,2)", "it_dep_rate NUMERIC(6,2)",
        "accum_dep_gl_code VARCHAR(180)", "dep_expense_gl_code VARCHAR(180)", "loan_liability_gl_code VARCHAR(180)",
        "asset_gl_account_id UUID", "accum_dep_gl_account_id UUID", "dep_expense_gl_account_id UUID", "loan_liability_gl_account_id UUID",
        "body_assets JSONB NOT NULL DEFAULT '[]'::jsonb"
      ];
      for (const colDef of acctAlters) {
        await client.query(`ALTER TABLE public.erp_vehicle_accounting ADD COLUMN IF NOT EXISTS ${colDef};`);
      }
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_accounting_veh ON public.erp_vehicle_accounting (company_id, vehicle_id);`);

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
      schemaReady = true;
    } catch (err) {
      schemaPromise = null;
      throw err;
    } finally {
      await client.query("RESET lock_timeout").catch(() => {});
      await client.query("RESET statement_timeout").catch(() => {});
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

      // Seed system compliance catalog items with stable CMP-xxxx IDs
      const cVals = [];
      const cParams = [];
      let ci = 1;
      COMPLIANCE_ITEMS.forEach((it, i) => {
        const compCode = "CMP-" + String(i + 1).padStart(4, "0");
        cVals.push(`($${ci++}, $${ci++}, $${ci++}, $${ci++}, $${ci++}, $${ci++}, $${ci++}, $${ci++}, TRUE, $${ci++})`);
        cParams.push(cid, compCode, it.key, it.label, it.tier, Boolean(it.hasType), it.lawRef || null, it.lawNote || null, actor);
      });
      if (cVals.length) {
        await pool.query(
          `INSERT INTO public.erp_vehicle_compliance_catalog (
             company_id, comp_code, item_key, item_label, tier, has_type, law_ref, law_note, is_system, created_by
           ) VALUES ${cVals.join(", ")}
           ON CONFLICT (company_id, item_key) DO NOTHING`,
          cParams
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

async function fetchComplianceCatalog(pool, cid) {
  const r = await pool.query(
    `SELECT catalog_id, comp_code, item_key, item_label, tier, has_type, law_ref, law_note,
            expense_gl_code, cost_center, is_system
     FROM public.erp_vehicle_compliance_catalog
     WHERE company_id = $1 AND is_active = TRUE
     ORDER BY (CASE tier WHEN 'GENERAL' THEN 1 WHEN 'SPECIAL' THEN 2 ELSE 3 END), catalog_id ASC`,
    [cid]
  );
  return r.rows.map(row => ({
    ...row,
    key: row.item_key,
    label: row.item_label,
    hasType: Boolean(row.has_type)
  }));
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

async function batchUpsertDropdownOptions(db, cid, entries, actor) {
  if (!Array.isArray(entries) || !entries.length) return 0;
  const dedup = new Map();
  for (const e of entries) {
    const type = cleanStr(e?.type, 40).toUpperCase();
    const val = cleanStr(e?.value, 160);
    if (!val || !ALLOWED_OPTION_TYPES.has(type) || COA_OPTION_TYPES.has(type)) continue;
    const key = `${type}::${val.toLowerCase()}`;
    const parent = optStr(e?.parent, 160);
    const prev = dedup.get(key);
    if (!prev || (!prev.parent && parent)) dedup.set(key, { type, val, parent });
  }
  const list = [...dedup.values()];
  if (!list.length) return 0;
  const CHUNK = 150;
  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    const values = [];
    const params = [];
    let p = 1;
    for (const item of slice) {
      values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
      params.push(cid, item.type, item.val, item.parent, actor);
    }
    await db.query(
      `INSERT INTO public.erp_vehicle_dropdowns (company_id, option_type, option_value, parent_value, created_by)
       VALUES ${values.join(", ")}
       ON CONFLICT (company_id, option_type, LOWER(option_value)) DO UPDATE
         SET parent_value = COALESCE(EXCLUDED.parent_value, public.erp_vehicle_dropdowns.parent_value)`,
      params
    );
  }
  return list.length;
}

async function fetchCoaAccounts(pool, cid) {
  try {
    const r = await pool.query(
      `SELECT id, gl_code, account_name, account_type, parent_group, normal_balance, sub_ledger_type, gst_applicable, tds_section
       FROM public.gl_accounts
       WHERE company_id = $1 AND status = 'ACTIVE' AND is_group = FALSE
       ORDER BY account_type ASC, gl_code ASC`,
      [cid]
    );
    return r.rows || [];
  } catch {
    return [];
  }
}
async function resolveGlAccountRef(db, cid, rawId, rawCode, expectedType = null) {
  const idStr = rawId ? String(rawId).trim() : "";
  const codeStr = rawCode ? String(rawCode).trim() : "";
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idStr);
  if (rawId && !isUuid) {
    throw Object.assign(new Error("Invalid GL Account ID format."), { statusCode: 400 });
  }
  if (!isUuid && !codeStr) return { id: null, label: null };
  try {
    if (isUuid) {
      const r = await db.query(
        `SELECT id, gl_code, account_name, account_type, is_group, status
         FROM public.gl_accounts WHERE company_id = $1 AND id = $2 LIMIT 1`,
        [cid, idStr]
      );
      if (!r.rowCount) throw Object.assign(new Error("Selected GL Account does not exist for this company."), { statusCode: 400 });
      const row = r.rows[0];
      if (row.status !== "ACTIVE" || row.is_group) {
        throw Object.assign(new Error("Selected GL Account must be an active posting ledger."), { statusCode: 400 });
      }
      if (expectedType && row.account_type !== expectedType) {
        throw Object.assign(new Error(`Selected GL Account must be of type ${expectedType}.`), { statusCode: 400 });
      }
      return { id: row.id, label: `${row.gl_code} · ${row.account_name}` };
    }
    const codePart = codeStr.split(" · ")[0].trim();
    const r = await db.query(
      `SELECT id, gl_code, account_name, account_type
       FROM public.gl_accounts
       WHERE company_id = $1 AND status = 'ACTIVE' AND is_group = FALSE AND gl_code = $2
       LIMIT 1`,
      [cid, codePart]
    );
    if (r.rowCount) {
      if (expectedType && r.rows[0].account_type !== expectedType) {
        throw Object.assign(new Error(`Selected GL Account must be of type ${expectedType}.`), { statusCode: 400 });
      }
      return { id: r.rows[0].id, label: `${r.rows[0].gl_code} · ${r.rows[0].account_name}` };
    }
  } catch (err) {
    if (err?.statusCode) throw err;
    // Gracefully fall back if public.gl_accounts is not yet provisioned
  }
  return { id: null, label: codeStr || null };
}
async function fetchGroupedOptions(pool, cid, preloadedCoa = null) {
  const [r, coa] = await Promise.all([
    pool.query(
      `SELECT option_id, option_type, option_value, parent_value
       FROM public.erp_vehicle_dropdowns
       WHERE company_id = $1
       ORDER BY option_type ASC, option_value ASC`,
      [cid]
    ),
    preloadedCoa ? Promise.resolve(preloadedCoa) : fetchCoaAccounts(pool, cid)
  ]);
  const grouped = {};
  for (const t of ALLOWED_OPTION_TYPES) grouped[t] = [];
  for (const row of r.rows) {
    if (!grouped[row.option_type]) grouped[row.option_type] = [];
    grouped[row.option_type].push(row);
  }
  // Override GL dropdowns dynamically with live Finance Chart of Accounts when available
  if (Array.isArray(coa) && coa.length > 0) {
    for (const accType of ["ASSET", "EXPENSE", "LIABILITY", "INCOME"]) {
      const optKey = `${accType}_GL`;
      const mapped = coa
        .filter(a => a.account_type === accType)
        .map((a, idx) => ({
          option_id: `${optKey}_${idx}`,
          option_type: optKey,
          option_value: `${a.gl_code} · ${a.account_name}`,
          parent_value: a.parent_group || null,
          gl_id: a.id,
          gl_code: a.gl_code,
          account_name: a.account_name,
          sub_ledger_type: a.sub_ledger_type,
          from_coa: true
        }));
      if (mapped.length > 0) grouped[optKey] = mapped;
    }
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
            v.hire_expense_gl_code, v.vendor_payable_gl_code,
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
     LIMIT 1000`,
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
            v.hire_expense_gl_code, v.vendor_payable_gl_code,
            b.body_id, b.goods_classification, b.body_type, b.body_builder, b.body_ident_no,
            b.body_mfg_year, b.body_material, b.body_length, b.body_width, b.body_height,
            b.body_capacity, b.capacity_unit, b.special_handling_types, b.special_body_notes,
            b.hazmat_types, b.hazard_un_ref, b.safety_body_features, b.body_asset_gl_code,
            c.compliance_id, c.is_registered, c.reg_no, to_char(c.reg_date, 'YYYY-MM-DD') AS reg_date,
            c.owner_name, c.rto_authority, c.has_hypothecation AS comp_hypothecation,
            c.has_insurance, c.insurance_type, c.items AS comp_items,
            m.maintenance_id, m.notes AS maintenance_notes, m.maint_expense_gl_code, m.tyre_expense_gl_code, m.fuel_expense_gl_code, m.cost_center AS maint_cost_center,
            a.accounting_id, a.po_no, to_char(a.po_date, 'YYYY-MM-DD') AS po_date,
            a.quotation_no, to_char(a.quotation_date, 'YYYY-MM-DD') AS quotation_date,
            a.invoice_no, to_char(a.invoice_date, 'YYYY-MM-DD') AS invoice_date,
            a.dealer_party_code, a.dealer_name, a.acct_classification, a.it_classification,
            a.asset_nature, to_char(a.put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
            a.asset_cost, a.chassis_gst_cap, a.other_cap_cost, a.salvage_value, a.salvage_pct,
            a.asset_gl_code, a.accum_dep_gl_code, a.dep_expense_gl_code, a.loan_liability_gl_code, a.cost_center,
            COALESCE(a.has_hypothecation, c.has_hypothecation) AS has_hypothecation,
            a.lender_name, a.loan_agreement_no, to_char(a.loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
            a.loan_account_ref, a.loan_amount, a.loan_interest_rate, a.loan_tenure_months,
            a.dep_method, a.useful_life_years, a.companies_act_dep_rate, a.it_dep_rate,
            a.body_assets, a.notes AS accounting_notes,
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
    const bodyInfo = getActiveBodyTotal(row.body_assets);
    const chassisTotal = (Number(row.asset_cost || 0) + Number(row.chassis_gst_cap || 0) + Number(row.other_cap_cost || 0));
    const totalCapCost = Number((chassisTotal + bodyInfo.cost).toFixed(2));
    return {
      ...row,
      goods_tier: tier,
      body_cost: bodyInfo.cost || null,
      total_cap_cost: totalCapCost || null,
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
    agreement_date: !body.is_owned ? optDate(body.agreement_date, "Agreement Date") : null,
    hire_expense_gl_code: !body.is_owned ? optStr(body.hire_expense_gl_code, 180) : null,
    vendor_payable_gl_code: !body.is_owned ? optStr(body.vendor_payable_gl_code, 180) : null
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
    safety_body_features: tier === "HAZARDOUS" ? optStr(body.safety_body_features, 1000) : null,
    body_asset_gl_code: optStr(body.body_asset_gl_code, 180)
  };
}

function validateCompliancePayload(body, catalogItems = null) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid compliance data."), { statusCode: 400 });
  }
  const catalog = Array.isArray(catalogItems) && catalogItems.length
    ? catalogItems.map(it => ({ key: it.item_key || it.key, comp_code: it.comp_code || "", label: it.item_label || it.label, tier: it.tier || "GENERAL", hasType: Boolean(it.has_type || it.hasType || (it.item_key || it.key) === "insurance") }))
    : COMPLIANCE_ITEMS;
  const is_registered = optBool(body.is_registered);
  const itemsIn = (body.items && typeof body.items === "object" && !Array.isArray(body.items)) ? body.items : {};
  const items = {};
  for (const def of catalog) {
    const raw = (itemsIn[def.key] && typeof itemsIn[def.key] === "object") ? itemsIn[def.key] : {};
    const apRaw = cleanStr(raw.applicable, 10).toUpperCase();
    const applicable = (apRaw === "YES" || apRaw === "NO") ? apRaw : "";
    const from_date = optDate(raw.from_date, `${def.label} From Date`);
    const valid_upto = optDate(raw.valid_upto, `${def.label} To Date`);
    if (from_date && valid_upto && valid_upto < from_date) {
      throw Object.assign(new Error(`${def.label}: To Date cannot be earlier than From Date.`), { statusCode: 400 });
    }
    items[def.key] = {
      applicable,
      option_type: def.hasType ? cleanStr(raw.option_type, 80) : "",
      basis: cleanStr(raw.basis, 140),
      from_date: from_date || "",
      valid_upto: valid_upto || "",
      expense_gl_code: cleanStr(raw.expense_gl_code, 140),
      cost_center: cleanStr(raw.cost_center, 140)
    };
  }
  const insItem = items.insurance || { applicable: "", option_type: "" };
  const has_insurance = insItem.applicable === "YES" ? true : insItem.applicable === "NO" ? false : optBool(body.has_insurance);
  const insurance_type = has_insurance ? optStr(body.insurance_type || insItem.option_type, 80) : null;
  if (insurance_type && items.insurance) items.insurance.option_type = insurance_type;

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

function validateBodyAssets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (let i = 0; i < Math.min(rawList.length, 30); i++) {
    const b = rawList[i] || {};
    const base_cost = optNum(b.base_cost, `Body #${i + 1} Cost`, 0, 9999999999, 2);
    const gst_cap = optNum(b.gst_cap, `Body #${i + 1} GST/Tax`, 0, 9999999999, 2);
    const other_cost = optNum(b.other_cost, `Body #${i + 1} Other Cost`, 0, 9999999999, 2);
    const life = optNum(b.useful_life_years, `Body #${i + 1} Useful Life`, 0.5, 100, 2) ?? 8;
    const total = Number(((base_cost || 0) + (gst_cap || 0) + (other_cost || 0)).toFixed(2));
    const salvage = optNum(b.salvage_value, `Body #${i + 1} Salvage`, 0, 9999999999, 2);
    const method = cleanStr(b.dep_method, 10).toUpperCase() === "WDV" ? "WDV" : "SLM";
    const dep_rate = optNum(b.dep_rate, `Body #${i + 1} Dep Rate`, 0, 100, 2)
      ?? (total > 0 ? computeCompaniesActRate(method, total, salvage ?? total * 0.05, life) : null);

    out.push({
      id: cleanStr(b.id, 40) || `BODY-${i + 1}`,
      is_active: b.is_active !== false,
      body_label: optStr(b.body_label, 120) || `Body #${i + 1}`,
      po_no: optStr(b.po_no, 80),
      po_date: optDate(b.po_date, `Body #${i + 1} PO Date`),
      quotation_no: optStr(b.quotation_no, 80),
      quotation_date: optDate(b.quotation_date, `Body #${i + 1} Quotation Date`),
      invoice_no: optStr(b.invoice_no, 80),
      invoice_date: optDate(b.invoice_date, `Body #${i + 1} Invoice Date`),
      dealer_party_id: b.dealer_party_id ? optInt(b.dealer_party_id, `Body #${i + 1} Supplier ID`, 1, Number.MAX_SAFE_INTEGER) : null,
      dealer_party_code: optStr(b.dealer_party_code, 40),
      dealer_name: optStr(b.dealer_name, 200),
      base_cost,
      gst_cap,
      other_cost,
      put_to_use_date: optDate(b.put_to_use_date, `Body #${i + 1} Put-to-Use Date`),
      useful_life_years: life,
      salvage_value: salvage,
      dep_method: method,
      dep_rate,
      asset_gl_code: optStr(b.asset_gl_code, 140),
      cost_center: optStr(b.cost_center, 140)
    });
  }
  return out;
}

function validateAccountingPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid accounting data."), { statusCode: 400 });
  }
  const dealer_party_id = body.dealer_party_id !== undefined && body.dealer_party_id !== null && String(body.dealer_party_id).trim() !== ""
    ? optInt(body.dealer_party_id, "Dealer / Supplier ID", 1, Number.MAX_SAFE_INTEGER)
    : null;
  const has_hypothecation = optBool(body.has_hypothecation);
  const asset_cost = optNum(body.asset_cost, "Chassis Basic Cost", 0, 9999999999, 2);
  const chassis_gst_cap = optNum(body.chassis_gst_cap, "Chassis GST / Non-Creditable Tax", 0, 9999999999, 2);
  const other_cap_cost = optNum(body.other_cap_cost, "Other Capitalised Cost", 0, 9999999999, 2);
  const totalChassis = Number(((asset_cost || 0) + (chassis_gst_cap || 0) + (other_cap_cost || 0)).toFixed(2));
  const salvage_value = optNum(body.salvage_value, "Salvage / Residual Value", 0, 9999999999, 2);
  if (totalChassis > 0 && salvage_value !== null && salvage_value > totalChassis) {
    throw Object.assign(new Error("Salvage Value cannot exceed total Chassis Capitalised Cost."), { statusCode: 400 });
  }
  const dep_method = cleanStr(body.dep_method, 20).toUpperCase() === "WDV" ? "WDV" : "SLM";
  const useful_life_years = optNum(body.useful_life_years, "Useful Life (Years)", 0.5, 100, 2);
  let companies_act_dep_rate = optNum(body.companies_act_dep_rate, "Companies Act Dep. Rate (%)", 0, 100, 2);
  if (companies_act_dep_rate === null && totalChassis > 0 && useful_life_years !== null) {
    companies_act_dep_rate = computeCompaniesActRate(dep_method, totalChassis, salvage_value ?? totalChassis * 0.05, useful_life_years);
  }
  const it_dep_rate = optNum(body.it_dep_rate, "Income Tax Dep. Rate (%)", 0, 100, 2);

  return {
    po_no: optStr(body.po_no, 100),
    po_date: optDate(body.po_date, "PO Date"),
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
    chassis_gst_cap,
    other_cap_cost,
    salvage_value,
    salvage_pct: optNum(body.salvage_pct, "Salvage %", 0, 100, 2) ?? 5,
    asset_gl_code: optStr(body.asset_gl_code, 180),
    asset_gl_account_id: optStr(body.asset_gl_account_id, 60),
    accum_dep_gl_code: optStr(body.accum_dep_gl_code, 180),
    accum_dep_gl_account_id: optStr(body.accum_dep_gl_account_id, 60),
    dep_expense_gl_code: optStr(body.dep_expense_gl_code, 180),
    dep_expense_gl_account_id: optStr(body.dep_expense_gl_account_id, 60),
    cost_center: optStr(body.cost_center, 160),
    has_hypothecation,
    lender_name: has_hypothecation ? optStr(body.lender_name, 160) : null,
    loan_agreement_no: has_hypothecation ? optStr(body.loan_agreement_no, 100) : null,
    loan_agreement_date: has_hypothecation ? optDate(body.loan_agreement_date, "Loan Agreement Date") : null,
    loan_liability_gl_code: has_hypothecation ? optStr(body.loan_liability_gl_code, 180) : null,
    loan_liability_gl_account_id: has_hypothecation ? optStr(body.loan_liability_gl_account_id, 60) : null,
    loan_account_ref: has_hypothecation ? optStr(body.loan_account_ref, 120) : null,
    loan_amount: has_hypothecation ? optNum(body.loan_amount, "Loan Amount", 0, 9999999999, 2) : null,
    loan_interest_rate: has_hypothecation ? optNum(body.loan_interest_rate, "Loan Interest Rate (%)", 0, 60, 2) : null,
    loan_tenure_months: has_hypothecation ? optInt(body.loan_tenure_months, "Loan Tenure (Months)", 1, 360) : null,
    dep_method,
    useful_life_years,
    companies_act_dep_rate,
    it_dep_rate,
    body_assets: validateBodyAssets(body.body_assets),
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

async function generateCompCode(client, cid) {
  const r = await client.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(comp_code, '\\D', '', 'g'), '')::INT), 0) AS max_num
     FROM public.erp_vehicle_compliance_catalog WHERE company_id = $1`,
    [cid]
  );
  return "CMP-" + String(Number(r.rows[0]?.max_num || 0) + 1).padStart(4, "0");
}

function friendlyDbError(err) {
  if (err?.code === "55P03") {
    return "Database table is currently locked/busy. Please wait a few seconds and try again.";
  }
  if (err?.code === "57014") {
    return "Database request timed out because the server is busy. Please retry with fewer rows or try again shortly.";
  }
  if (err?.code === "23505") {
    const c = String(err.constraint || "");
    if (c.includes("engine")) return "This Engine Number is already saved in another vehicle.";
    if (c.includes("chassis")) return "This Chassis Number is already saved in another vehicle.";
    if (c.includes("code")) return "Code conflict. Please try saving again.";
    return "Duplicate record already exists.";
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

function mapExportRows(masterRows, catalog) {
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
    for (const it of catalog) {
      const entry = items[it.key] || {};
      out[`item__${it.key}__applicable`] = entry.applicable || "";
      out[`item__${it.key}__from_date`] = entry.from_date || "";
      out[`item__${it.key}__valid_upto`] = entry.valid_upto || "";
      out[`item__${it.key}__expense_gl_code`] = entry.expense_gl_code || it.expense_gl_code || "";
      out[`item__${it.key}__cost_center`] = entry.cost_center || it.cost_center || "";
    }
    return out;
  });

  const maintenance = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    notes: r.maintenance_notes || ""
  }));

  const accounting = masterRows.map(r => {
    const ab = getActiveBodyTotal(r.body_assets).active || {};
    return {
      vehicle_code: r.vehicle_code,
      po_no: r.po_no || "",
      po_date: r.po_date || "",
      quotation_no: r.quotation_no || "",
      quotation_date: r.quotation_date || "",
      invoice_no: r.invoice_no || "",
      invoice_date: r.invoice_date || "",
      dealer_party_code: r.dealer_party_code || "",
      dealer_name: r.dealer_name || "",
      asset_cost: r.asset_cost ?? "",
      chassis_gst_cap: r.chassis_gst_cap ?? "",
      other_cap_cost: r.other_cap_cost ?? "",
      body_label: ab.body_label || "",
      body_po_no: ab.po_no || "",
      body_po_date: ab.po_date || "",
      body_invoice_no: ab.invoice_no || "",
      body_invoice_date: ab.invoice_date || "",
      body_dealer_name: ab.dealer_name || "",
      body_cost: ab.base_cost ?? "",
      body_life: ab.useful_life_years ?? "",
      acct_classification: r.acct_classification || "",
      it_classification: r.it_classification || "",
      asset_nature: r.asset_nature || "",
      put_to_use_date: r.put_to_use_date || "",
      salvage_value: r.salvage_value ?? "",
      asset_gl_code: r.asset_gl_code || "",
      cost_center: r.cost_center || "",
      has_hypothecation: r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "",
      lender_name: r.lender_name || "",
      loan_agreement_no: r.loan_agreement_no || "",
      loan_agreement_date: r.loan_agreement_date || "",
      loan_account_ref: r.loan_account_ref || "",
      loan_amount: r.loan_amount ?? "",
      loan_interest_rate: r.loan_interest_rate ?? "",
      loan_tenure_months: r.loan_tenure_months ?? "",
      dep_method: r.dep_method || "",
      useful_life_years: r.useful_life_years ?? "",
      companies_act_dep_rate: r.companies_act_dep_rate ?? "",
      it_dep_rate: r.it_dep_rate ?? "",
      notes: r.accounting_notes || ""
    };
  });

  const master = masterRows.map(r => ({
    vehicle_code: r.vehicle_code,
    completion_pct: `${r.completion_pct}%`,
    is_owned: r.is_owned ? "YES" : "NO",
    engine_no: r.engine_no,
    chassis_no: r.chassis_no,
    manufacturer: r.manufacturer || "",
    variant_model: r.variant_model || "",
    goods_tier: r.goods_tier || "GENERAL",
    body_type: r.body_type || "",
    reg_no: r.reg_no || "",
    owner_name: r.owner_name || "",
    rto_authority: r.rto_authority || "",
    has_hypothecation: r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "",
    po_no: r.po_no || "",
    invoice_no: r.invoice_no || "",
    dealer_name: r.dealer_name || "",
    asset_cost: r.asset_cost ?? "",
    body_cost: r.body_cost ?? "",
    total_cap_cost: r.total_cap_cost ?? "",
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
      const glAccounts = await fetchCoaAccounts(pool, cid);
      const [vehicles, options, catalog] = await Promise.all([
        fetchVehicles(pool, cid, ""),
        fetchGroupedOptions(pool, cid, glAccounts),
        fetchComplianceCatalog(pool, cid)
      ]);
      return sendJson(res, 200, {
        success: true,
        vehicles,
        options,
        glAccounts,
        meta: {
          goodsClasses: GOODS_CLASSES,
          specialHandlingTypes: SPECIAL_HANDLING_TYPES,
          specialHandlingRules: SPECIAL_HANDLING_RULES,
          hazmatTypes: HAZMAT_TYPES,
          hazmatRules: HAZMAT_RULES,
          complianceItems: catalog
        }
      });
    }

    if (req.method === "GET" && urlPath === "/api/vhc-basic/gl-accounts") {
      const glAccounts = await fetchCoaAccounts(pool, cid);
      return sendJson(res, 200, { success: true, glAccounts });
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
      if (COA_OPTION_TYPES.has(type)) return deny(res, 400, "GL ACCOUNTS ARE MANAGED IN FINANCE · CHART OF ACCOUNTS (GL-01)");
      if (!val) return deny(res, 400, "PLEASE ENTER A VALUE TO ADD");
      const option = await upsertDropdownOption(pool, cid, type, val, parent, actor);
      const options = await fetchGroupedOptions(pool, cid);
      return sendJson(res, 200, { success: true, option, options });
    }

    // =========================================================
    // DYNAMIC COMPLIANCE CATALOG CRUD (Add custom items w/ CMP-xxxx & GL/Costing link!)
    // =========================================================
    if (req.method === "GET" && urlPath === "/api/vhc-basic/compliance-catalog") {
      const items = await fetchComplianceCatalog(pool, cid);
      return sendJson(res, 200, { success: true, items });
    }

    if (req.method === "POST" && urlPath === "/api/vhc-basic/compliance-catalog") {
      const body = await readBody(req);
      const label = cleanStr(body?.item_label, 180);
      if (!label) return deny(res, 400, "Compliance item name is required.");
      const tier = normalizeGoodsTier(body?.tier);
      const lawRef = optStr(body?.law_ref, 160);
      const lawNote = optStr(body?.law_note, 300);
      const expenseGl = optStr(body?.expense_gl_code, 140);
      const costCenter = optStr(body?.cost_center, 140);
      const baseSlug = slugKey(label);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
        await client.query("SELECT pg_advisory_xact_lock($1)", [88020000 + (cid % 100000)]);
        if (costCenter) await upsertDropdownOption(client, cid, "COST_CENTER", costCenter, null, actor);

        let key = baseSlug;
        const exists = await client.query(`SELECT 1 FROM public.erp_vehicle_compliance_catalog WHERE company_id=$1 AND item_key=$2`, [cid, key]);
        if (exists.rowCount) key = `${baseSlug}_${Date.now().toString(36).slice(-4)}`;
        const compCode = await generateCompCode(client, cid);
        const ins = await client.query(
          `INSERT INTO public.erp_vehicle_compliance_catalog (
             company_id, comp_code, item_key, item_label, tier, has_type, law_ref, law_note,
             expense_gl_code, cost_center, is_system, created_by
           ) VALUES ($1,$2,$3,$4,$5,FALSE,$6,$7,$8,$9,FALSE,$10)
           RETURNING catalog_id, comp_code, item_key, item_label, tier, has_type, law_ref, law_note, expense_gl_code, cost_center, is_system`,
          [cid, compCode, key, label, tier, lawRef, lawNote, expenseGl, costCenter, actor]
        );
        await client.query("COMMIT");
        const [items, options] = await Promise.all([fetchComplianceCatalog(pool, cid), fetchGroupedOptions(pool, cid)]);
        return sendJson(res, 201, { success: true, item: ins.rows[0], items, options, message: `Added ${compCode} — ${label} (${tier}).` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    const catIdMatch = urlPath.match(/^\/api\/vhc-basic\/compliance-catalog\/(\d+)$/);
    if (catIdMatch && req.method === "DELETE") {
      const catId = Number(catIdMatch[1]);
      const del = await pool.query(
        `UPDATE public.erp_vehicle_compliance_catalog SET is_active=FALSE
         WHERE company_id=$1 AND catalog_id=$2 AND is_system=FALSE RETURNING comp_code, item_label`,
        [cid, catId]
      );
      if (!del.rowCount) return deny(res, 400, "Only custom (non-system) compliance items can be removed.");
      const items = await fetchComplianceCatalog(pool, cid);
      return sendJson(res, 200, { success: true, items, message: `Removed ${del.rows[0].comp_code}.` });
    }

    // =========================================================
    // SECURED EXCEL TEMPLATE DOWNLOAD / EXPORT / IMPORT
    // =========================================================
    const xlsTplMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/template\/([a-zA-Z]+)$/);
    if (req.method === "GET" && xlsTplMatch) {
      const t0 = Date.now();
      const mod = xlsTplMatch[1].toLowerCase();
      if (!getSchema(mod)) return deny(res, 400, "INVALID EXCEL MODULE", { errorCode: "INVALID_MODULE", expectedModule: mod });
      const [options, catalog] = await Promise.all([fetchGroupedOptions(pool, cid), fetchComplianceCatalog(pool, cid)]);
      const buf = await buildTemplateWorkbook(mod, options, catalog);
      const out = Buffer.from(buf);
      console.log(`[VHC] excel/template/${mod} ok (${out.length} bytes, ${Date.now() - t0}ms)`);
      return sendBinary(res, out, `${getSchema(mod, catalog).tcode}_${mod}_template.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", false);
    }

    const xlsExpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/export\/([a-zA-Z]+)$/);
    if (req.method === "GET" && xlsExpMatch) {
      const t0 = Date.now();
      const mod = xlsExpMatch[1].toLowerCase();
      if (mod !== "master" && !getSchema(mod)) return deny(res, 400, "INVALID EXCEL MODULE", { errorCode: "INVALID_MODULE", expectedModule: mod });
      const [masterRows, options, catalog] = await Promise.all([
        fetchMasterRegister(pool, cid),
        fetchGroupedOptions(pool, cid),
        fetchComplianceCatalog(pool, cid)
      ]);
      const rowsByModule = mapExportRows(masterRows, catalog);
      const buf = await buildExportWorkbook(mod, rowsByModule, options, catalog);
      const out = Buffer.from(buf);
      const stamp = new Date().toISOString().slice(0, 10);
      console.log(`[VHC] excel/export/${mod} ok (${masterRows.length} rows, ${out.length} bytes, ${Date.now() - t0}ms)`);
      return sendBinary(res, out, `RAJA_ERP_${mod === "master" ? "VHC-REG_All_Forms" : getSchema(mod, catalog).tcode + "_" + mod}_${stamp}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", false);
    }

    const xlsImpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/import\/([a-zA-Z]+)$/);
    if (req.method === "POST" && xlsImpMatch) {
      const tStart = Date.now();
      const mod = xlsImpMatch[1].toLowerCase();
      if (!getSchema(mod)) {
        return deny(res, 400, `Invalid Excel module "${mod}".`, {
          errorCode: "INVALID_MODULE",
          expectedModule: mod,
          detectedModule: "unknown"
        });
      }
      const payload = await readBody(req, 8 * 1024 * 1024);
      const b64 = String(payload?.data_base64 || "");
      if (!b64) {
        return deny(res, 400, "Excel file data is missing.", {
          errorCode: "MISSING_FILE_DATA",
          expectedModule: mod,
          detectedModule: "unknown"
        });
      }
      const buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64");
      if (!buf.length || buf.length > MAX_ATTACHMENT_BYTES) {
        return deny(res, 400, "Excel file must be between 1 byte and 5 MB.", {
          errorCode: "INVALID_FILE_SIZE",
          expectedModule: mod,
          detectedModule: "unknown"
        });
      }

      const catalog = await fetchComplianceCatalog(pool, cid);
      let parsed;
      try {
        parsed = await parseAndValidateExcelDetailed(mod, buf, catalog);
      } catch (tplErr) {
        return deny(res, tplErr?.statusCode || 400, tplErr?.message || "Invalid Excel template.", {
          ...(tplErr?.details || {}),
          expectedModule: tplErr?.details?.expectedModule || mod,
          detectedModule: tplErr?.details?.detectedModule || "unknown",
          durationMs: Date.now() - tStart
        });
      }

      const rows = parsed.rows || [];
      const parseMs = parsed.meta?.parseMs ?? (Date.now() - tStart);
      if (!rows.length) {
        return deny(res, 400, "No data rows found below Row 3 headers.", {
          errorCode: "EMPTY_WORKBOOK",
          expectedModule: mod,
          detectedModule: parsed.meta?.detectedModule || mod,
          imported: 0,
          updated: 0,
          skipped: 0,
          errors: [{ row: 4, vehicleRef: "", message: "No data rows found below Row 3 headers." }],
          parseMs,
          dbMs: 0,
          durationMs: Date.now() - tStart
        });
      }

      const tDb = Date.now();
      let imported = 0;
      let updated = 0;
      const errors = [];
      const codeAssignments = [];
      const pendingOptions = [];
      const prepared = [];
      const inactiveMatchedCodes = new Set();
      let restored = 0;

      const normalizeVhcCodeKey = ref => {
        const s = cleanStr(ref, 100).toUpperCase();
        if (!s) return "";
        const m = s.match(/^VHC[\s_-]*0*(\d+)$/);
        if (!m) return s;
        const n = Number(m[1]);
        if (!Number.isSafeInteger(n) || n <= 0) return s;
        return "VHC-" + String(n).padStart(4, "0");
      };

      // Preload ALL vehicles (active + soft-deleted) ONCE so Basic can restore deleted IDs
      // and dependent sheets (Body/Compliance/etc.) report exact diagnostics instead of generic errors.
      const [vehListRes, partyListRes] = await Promise.all([
        pool.query(
          `SELECT vehicle_id, vehicle_code, is_active, UPPER(engine_no) AS eng_u, UPPER(chassis_no) AS chs_u
           FROM public.erp_vehicles
           WHERE company_id = $1`,
          [cid]
        ),
        mod === "accounting"
          ? pool.query(
              `SELECT party_id, UPPER(party_code) AS code_u, legal_name
               FROM public.party_master
               WHERE company_id = $1`,
              [cid]
            ).catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] })
      ]);

      const byCode = new Map();
      const byEngine = new Map();
      const byChassis = new Map();
      const inactiveByCode = new Map();
      const inactiveByEngine = new Map();
      const inactiveByChassis = new Map();
      const allCodes = new Set();
      const activeCodesSorted = [];

      for (const v of vehListRes.rows) {
        const cUp = String(v.vehicle_code || "").toUpperCase();
        if (cUp) allCodes.add(cUp);
        if (v.is_active !== false) {
          if (cUp) {
            byCode.set(cUp, v);
            activeCodesSorted.push(cUp);
          }
          if (v.eng_u) byEngine.set(v.eng_u, v);
          if (v.chs_u) byChassis.set(v.chs_u, v);
        } else {
          if (cUp) inactiveByCode.set(cUp, v);
          if (v.eng_u) inactiveByEngine.set(v.eng_u, v);
          if (v.chs_u) inactiveByChassis.set(v.chs_u, v);
        }
      }
      activeCodesSorted.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const activeRange = activeCodesSorted.length
        ? { count: activeCodesSorted.length, first: activeCodesSorted[0], last: activeCodesSorted[activeCodesSorted.length - 1] }
        : { count: 0, first: "", last: "" };

      const findInMaps = (ref, codeMap, engMap, chsMap) => {
        const raw = cleanStr(ref, 100).toUpperCase();
        if (!raw) return null;
        const norm = normalizeVhcCodeKey(raw);
        return codeMap.get(raw) || (norm && codeMap.get(norm)) || engMap.get(raw) || chsMap.get(raw) || null;
      };
      const findActiveVehicle = ref => findInMaps(ref, byCode, byEngine, byChassis);
      const findInactiveVehicle = ref => findInMaps(ref, inactiveByCode, inactiveByEngine, inactiveByChassis);

      const partyByCode = new Map();
      for (const p of partyListRes.rows) {
        if (p.code_u) partyByCode.set(p.code_u, p);
      }

      // Phase 1: Validate all rows in memory & collect deduplicated dropdown additions
      const splitList = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
      for (const entry of rows) {
        const d = entry.data || {};
        const vRef = d.vehicle_code || d.engine_no || "";
        try {
          if (mod === "basic") {
            const val = validateVehiclePayload({
              is_owned: optBool(d.is_owned),
              engine_no: d.engine_no, chassis_no: d.chassis_no,
              manufacturing_year: d.manufacturing_year, manufacturer: d.manufacturer,
              variant_model: d.variant_model, axles: d.axles, num_wheels: d.num_wheels,
              num_tyres: d.num_tyres, vehicle_class: d.vehicle_class, fuel_type: d.fuel_type,
              emission_norm: d.emission_norm, gps_installed: optBool(d.gps_installed),
              agreement_type: d.agreement_type, agreement_no: d.agreement_no, agreement_date: d.agreement_date
            });
            if (val.manufacturer) pendingOptions.push({ type: "MANUFACTURER", value: val.manufacturer, parent: null });
            if (val.variant_model) pendingOptions.push({ type: "MODEL", value: val.variant_model, parent: val.manufacturer });
            if (val.agreement_type) pendingOptions.push({ type: "AGREEMENT_TYPE", value: val.agreement_type, parent: null });
            if (val.vehicle_class) pendingOptions.push({ type: "VEHICLE_CLASS", value: val.vehicle_class, parent: null });
            if (val.fuel_type) pendingOptions.push({ type: "FUEL_TYPE", value: val.fuel_type, parent: null });
            if (val.emission_norm) pendingOptions.push({ type: "EMISSION_NORM", value: val.emission_norm, parent: null });
            prepared.push({ rowNum: entry.rowNum, vehicleRef: vRef, requestedCode: normalizeVhcCodeKey(d.vehicle_code), val });
          } else {
            const vh = findActiveVehicle(d.vehicle_code);
            if (!vh) {
              const delMatch = findInactiveVehicle(d.vehicle_code);
              if (delMatch) {
                inactiveMatchedCodes.add(delMatch.vehicle_code);
                throw new Error(`Vehicle "${delMatch.vehicle_code}" is deleted (inactive). Click "Restore Deleted" below or re-import VHC-01 Basic to reactivate it.`);
              }
              if (activeRange.count === 0) {
                throw new Error(`Vehicle "${d.vehicle_code || "(blank)"}" not found — active fleet is empty (0 vehicles). Import VHC-01 Basic first.`);
              }
              throw new Error(`Vehicle "${d.vehicle_code || "(blank)"}" not found in active fleet (active IDs: ${activeRange.first} to ${activeRange.last}, ${activeRange.count} total). Re-import Basic with original IDs or download Export Data (.xlsx).`);
            }
            if (mod === "body") {
              const val = validateBodyPayload({
                ...d,
                special_handling_types: splitList(d.special_handling_types),
                hazmat_types: splitList(d.hazmat_types)
              });
              if (val.body_type) pendingOptions.push({ type: "BODY_TYPE", value: val.body_type, parent: null });
              if (val.body_builder) pendingOptions.push({ type: "BODY_BUILDER", value: val.body_builder, parent: null });
              if (val.body_material) pendingOptions.push({ type: "BODY_MATERIAL", value: val.body_material, parent: null });
              if (val.capacity_unit) pendingOptions.push({ type: "CAPACITY_UNIT", value: val.capacity_unit, parent: null });
              prepared.push({ rowNum: entry.rowNum, vehicleRef: vh.vehicle_code, vh, val });
            } else if (mod === "compliance") {
              const items = {};
              for (const it of catalog) {
                const glVal = d[`item__${it.key}__expense_gl_code`] || "";
                const ccVal = d[`item__${it.key}__cost_center`] || "";
                if (ccVal) pendingOptions.push({ type: "COST_CENTER", value: ccVal, parent: null });
                items[it.key] = {
                  applicable: d[`item__${it.key}__applicable`] || "",
                  option_type: it.hasType ? (d.insurance_type || "") : "",
                  from_date: d[`item__${it.key}__from_date`] || "",
                  valid_upto: d[`item__${it.key}__valid_upto`] || "",
                  expense_gl_code: glVal,
                  cost_center: ccVal,
                  basis: ""
                };
              }
              const val = validateCompliancePayload({
                is_registered: optBool(d.is_registered),
                reg_no: d.reg_no, reg_date: d.reg_date, owner_name: d.owner_name,
                rto_authority: d.rto_authority, has_hypothecation: optBool(d.has_hypothecation),
                insurance_type: d.insurance_type, items
              }, catalog);
              if (val.insurance_type) pendingOptions.push({ type: "INSURANCE_TYPE", value: val.insurance_type, parent: null });
              if (val.owner_name) pendingOptions.push({ type: "OWNER_NAME", value: val.owner_name, parent: null });
              if (val.rto_authority) pendingOptions.push({ type: "RTO_AUTHORITY", value: val.rto_authority, parent: null });
              prepared.push({ rowNum: entry.rowNum, vehicleRef: vh.vehicle_code, vh, val });
            } else if (mod === "maintenance") {
              prepared.push({ rowNum: entry.rowNum, vehicleRef: vh.vehicle_code, vh, notes: optStr(d.notes, 2000) });
            } else if (mod === "accounting") {
              let partyId = null;
              let dealerName = d.dealer_name;
              if (d.dealer_party_code) {
                const pr = partyByCode.get(String(d.dealer_party_code).trim().toUpperCase());
                if (pr) {
                  partyId = pr.party_id;
                  if (!dealerName) dealerName = pr.legal_name;
                }
              }
              const bodyAssets = (d.body_cost || d.body_invoice_no || d.body_po_no || d.body_dealer_name)
                ? [{
                    id: "BODY-1", is_active: true, body_label: d.body_label || "Primary Body",
                    po_no: d.body_po_no, po_date: d.body_po_date, invoice_no: d.body_invoice_no, invoice_date: d.body_invoice_date,
                    dealer_name: d.body_dealer_name, base_cost: d.body_cost, useful_life_years: d.body_life || 8,
                    put_to_use_date: d.put_to_use_date, dep_method: d.dep_method || "SLM"
                  }]
                : [];
              const val = validateAccountingPayload({ ...d, dealer_name: dealerName, dealer_party_id: partyId, has_hypothecation: optBool(d.has_hypothecation), body_assets: bodyAssets });
              if (val.acct_classification) pendingOptions.push({ type: "ACCT_CLASSIFICATION", value: val.acct_classification, parent: null });
              if (val.it_classification) pendingOptions.push({ type: "IT_CLASSIFICATION", value: val.it_classification, parent: null });
              if (val.asset_nature) pendingOptions.push({ type: "ASSET_NATURE", value: val.asset_nature, parent: null });
              if (val.cost_center) pendingOptions.push({ type: "COST_CENTER", value: val.cost_center, parent: null });
              prepared.push({ rowNum: entry.rowNum, vehicleRef: vh.vehicle_code, vh, val });
            }
          }
        } catch (valErr) {
          errors.push({ row: entry.rowNum, vehicleRef: vRef, message: valErr?.message || "Invalid row data." });
        }
      }

      // Phase 2: Batch-upsert dropdowns once & write rows in chunked transactions with savepoints
      const CHUNK_SIZE = 25;
      if (prepared.length) {
        const client = await pool.connect();
        try {
          if (pendingOptions.length) {
            await batchUpsertDropdownOptions(client, cid, pendingOptions, actor);
          }

          let nextCodeNum = 0;
          if (mod === "basic") {
            const maxRes = await client.query(
              `SELECT COALESCE(MAX(NULLIF(regexp_replace(vehicle_code, '\\D', '', 'g'), '')::BIGINT), 0) AS max_num
               FROM public.erp_vehicles WHERE company_id = $1`,
              [cid]
            );
            nextCodeNum = Number(maxRes.rows[0]?.max_num || 0);
          }

          for (let ci = 0; ci < prepared.length; ci += CHUNK_SIZE) {
            const chunk = prepared.slice(ci, ci + CHUNK_SIZE);
            await client.query("BEGIN");
            await client.query("SET LOCAL lock_timeout = '5s'");
            await client.query("SET LOCAL statement_timeout = '25s'");
            try {
              if (mod === "basic") {
                await client.query("SELECT pg_advisory_xact_lock($1)", [88010000 + (cid % 100000)]);
              }
              for (let ri = 0; ri < chunk.length; ri++) {
                const item = chunk[ri];
                const sp = `sp_${ri}`;
                await client.query(`SAVEPOINT ${sp}`);
                try {
                  if (mod === "basic") {
                    const val = item.val;
                    const activeExisting = (item.requestedCode
                      ? byCode.get(item.requestedCode) || byEngine.get(item.requestedCode) || byChassis.get(item.requestedCode)
                      : null) || byEngine.get(val.engine_no) || byChassis.get(val.chassis_no) || null;
                    const inactiveExisting = !activeExisting
                      ? ((item.requestedCode
                          ? inactiveByCode.get(item.requestedCode) || inactiveByEngine.get(item.requestedCode) || inactiveByChassis.get(item.requestedCode)
                          : null) || inactiveByEngine.get(val.engine_no) || inactiveByChassis.get(val.chassis_no) || null)
                      : null;

                    if (activeExisting) {
                      await client.query(
                        `UPDATE public.erp_vehicles
                         SET is_owned=$3, engine_no=$4, chassis_no=$5, manufacturing_year=$6,
                             manufacturer=$7, variant_model=$8, axles=$9, num_wheels=$10, num_tyres=$11,
                             vehicle_class=$12, fuel_type=$13, emission_norm=$14, gps_installed=$15,
                             agreement_type=$16, agreement_no=$17, agreement_date=$18,
                             updated_by=$19, updated_at=NOW()
                         WHERE company_id=$1 AND vehicle_id=$2`,
                        [cid, activeExisting.vehicle_id, val.is_owned, val.engine_no, val.chassis_no, val.manufacturing_year, val.manufacturer, val.variant_model, val.axles, val.num_wheels, val.num_tyres, val.vehicle_class, val.fuel_type, val.emission_norm, val.gps_installed, val.agreement_type, val.agreement_no, val.agreement_date, actor]
                      );
                      if (activeExisting.eng_u && activeExisting.eng_u !== val.engine_no) byEngine.delete(activeExisting.eng_u);
                      if (activeExisting.chs_u && activeExisting.chs_u !== val.chassis_no) byChassis.delete(activeExisting.chs_u);
                      activeExisting.eng_u = val.engine_no;
                      activeExisting.chs_u = val.chassis_no;
                      byEngine.set(val.engine_no, activeExisting);
                      byChassis.set(val.chassis_no, activeExisting);
                      updated++;
                    } else if (inactiveExisting) {
                      await client.query(
                        `UPDATE public.erp_vehicles
                         SET is_active=TRUE, is_owned=$3, engine_no=$4, chassis_no=$5, manufacturing_year=$6,
                             manufacturer=$7, variant_model=$8, axles=$9, num_wheels=$10, num_tyres=$11,
                             vehicle_class=$12, fuel_type=$13, emission_norm=$14, gps_installed=$15,
                             agreement_type=$16, agreement_no=$17, agreement_date=$18,
                             updated_by=$19, updated_at=NOW()
                         WHERE company_id=$1 AND vehicle_id=$2`,
                        [cid, inactiveExisting.vehicle_id, val.is_owned, val.engine_no, val.chassis_no, val.manufacturing_year, val.manufacturer, val.variant_model, val.axles, val.num_wheels, val.num_tyres, val.vehicle_class, val.fuel_type, val.emission_norm, val.gps_installed, val.agreement_type, val.agreement_no, val.agreement_date, actor]
                      );
                      const rCode = String(inactiveExisting.vehicle_code || "").toUpperCase();
                      if (rCode) inactiveByCode.delete(rCode);
                      if (inactiveExisting.eng_u) inactiveByEngine.delete(inactiveExisting.eng_u);
                      if (inactiveExisting.chs_u) inactiveByChassis.delete(inactiveExisting.chs_u);
                      inactiveExisting.is_active = true;
                      inactiveExisting.eng_u = val.engine_no;
                      inactiveExisting.chs_u = val.chassis_no;
                      if (rCode) byCode.set(rCode, inactiveExisting);
                      byEngine.set(val.engine_no, inactiveExisting);
                      byChassis.set(val.chassis_no, inactiveExisting);
                      restored++;
                      updated++;
                    } else {
                      let vcode;
                      const reqMatch = item.requestedCode && item.requestedCode.match(/^VHC-(\d{4,})$/);
                      if (reqMatch && !allCodes.has(item.requestedCode)) {
                        vcode = item.requestedCode;
                        const reqNum = Number(reqMatch[1]);
                        if (Number.isSafeInteger(reqNum) && reqNum > nextCodeNum) nextCodeNum = reqNum;
                      } else {
                        nextCodeNum += 1;
                        vcode = "VHC-" + String(nextCodeNum).padStart(4, "0");
                        while (allCodes.has(vcode)) {
                          nextCodeNum += 1;
                          vcode = "VHC-" + String(nextCodeNum).padStart(4, "0");
                        }
                      }
                      const ins = await client.query(
                        `INSERT INTO public.erp_vehicles (
                           company_id, vehicle_code, is_owned, engine_no, chassis_no, manufacturing_year, manufacturer, variant_model,
                           axles, num_wheels, num_tyres, vehicle_class, fuel_type, emission_norm, gps_installed,
                           po_no, po_date, agreement_type, agreement_no, agreement_date, created_by, updated_by
                         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NULL,NULL,$16,$17,$18,$19,$19)
                         RETURNING vehicle_id, vehicle_code`,
                        [cid, vcode, val.is_owned, val.engine_no, val.chassis_no, val.manufacturing_year, val.manufacturer, val.variant_model, val.axles, val.num_wheels, val.num_tyres, val.vehicle_class, val.fuel_type, val.emission_norm, val.gps_installed, val.agreement_type, val.agreement_no, val.agreement_date, actor]
                      );
                      const createdVeh = {
                        vehicle_id: ins.rows[0].vehicle_id,
                        vehicle_code: ins.rows[0].vehicle_code,
                        is_active: true,
                        eng_u: val.engine_no,
                        chs_u: val.chassis_no
                      };
                      allCodes.add(vcode);
                      byCode.set(vcode, createdVeh);
                      byEngine.set(val.engine_no, createdVeh);
                      byChassis.set(val.chassis_no, createdVeh);
                      if (item.requestedCode && item.requestedCode !== vcode) {
                        codeAssignments.push({ row: item.rowNum, requestedCode: item.requestedCode, assignedCode: vcode });
                      }
                      imported++;
                    }
                  } else if (mod === "body") {
                    const val = item.val;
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
                         capacity_unit=EXCLUDED.capacity_unit, special_handling_types=EXCLUDED.special_handling_types,
                         special_body_notes=EXCLUDED.special_body_notes, hazmat_types=EXCLUDED.hazmat_types,
                         hazard_un_ref=EXCLUDED.hazard_un_ref, safety_body_features=EXCLUDED.safety_body_features,
                         updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                      [cid, item.vh.vehicle_id, val.goods_classification, val.body_type, val.body_builder, val.body_ident_no, val.body_mfg_year, val.body_material, val.body_length, val.body_width, val.body_height, val.body_capacity, val.capacity_unit, JSON.stringify(val.special_handling_types), val.special_body_notes, JSON.stringify(val.hazmat_types), val.hazard_un_ref, val.safety_body_features, actor]
                    );
                    updated++;
                  } else if (mod === "compliance") {
                    const val = item.val;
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
                      [cid, item.vh.vehicle_id, val.is_registered, val.reg_no, val.reg_date, val.owner_name, val.rto_authority, val.has_hypothecation, val.has_insurance, val.insurance_type, JSON.stringify(val.items), actor]
                    );
                    updated++;
                  } else if (mod === "maintenance") {
                    await client.query(
                      `INSERT INTO public.erp_vehicle_maintenance (company_id, vehicle_id, notes, updated_by, updated_at)
                       VALUES ($1,$2,$3,$4,NOW())
                       ON CONFLICT (company_id, vehicle_id) DO UPDATE SET notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                      [cid, item.vh.vehicle_id, item.notes, actor]
                    );
                    updated++;
                  } else if (mod === "accounting") {
                    const val = item.val;
                    await client.query(
                      `INSERT INTO public.erp_vehicle_accounting (
                         company_id, vehicle_id, po_no, po_date, quotation_no, quotation_date, invoice_no, invoice_date,
                         dealer_party_id, dealer_party_code, dealer_name, acct_classification, it_classification, asset_nature,
                         put_to_use_date, asset_cost, chassis_gst_cap, other_cap_cost, salvage_value, salvage_pct,
                         asset_gl_code, cost_center, has_hypothecation, lender_name, loan_agreement_no, loan_agreement_date,
                         loan_account_ref, loan_amount, loan_interest_rate, loan_tenure_months,
                         dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, body_assets, notes, updated_by, updated_at
                       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35::jsonb,$36,$37,NOW())
                       ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
                         po_no=EXCLUDED.po_no, po_date=EXCLUDED.po_date,
                         quotation_no=EXCLUDED.quotation_no, quotation_date=EXCLUDED.quotation_date,
                         invoice_no=EXCLUDED.invoice_no, invoice_date=EXCLUDED.invoice_date,
                         dealer_party_id=EXCLUDED.dealer_party_id, dealer_party_code=EXCLUDED.dealer_party_code, dealer_name=EXCLUDED.dealer_name,
                         acct_classification=EXCLUDED.acct_classification, it_classification=EXCLUDED.it_classification, asset_nature=EXCLUDED.asset_nature,
                         put_to_use_date=EXCLUDED.put_to_use_date, asset_cost=EXCLUDED.asset_cost, chassis_gst_cap=EXCLUDED.chassis_gst_cap,
                         other_cap_cost=EXCLUDED.other_cap_cost, salvage_value=EXCLUDED.salvage_value, salvage_pct=EXCLUDED.salvage_pct,
                         asset_gl_code=EXCLUDED.asset_gl_code, cost_center=EXCLUDED.cost_center,
                         has_hypothecation=EXCLUDED.has_hypothecation, lender_name=EXCLUDED.lender_name,
                         loan_agreement_no=EXCLUDED.loan_agreement_no, loan_agreement_date=EXCLUDED.loan_agreement_date,
                         loan_account_ref=EXCLUDED.loan_account_ref, loan_amount=EXCLUDED.loan_amount,
                         loan_interest_rate=EXCLUDED.loan_interest_rate, loan_tenure_months=EXCLUDED.loan_tenure_months,
                         dep_method=EXCLUDED.dep_method, useful_life_years=EXCLUDED.useful_life_years,
                         companies_act_dep_rate=EXCLUDED.companies_act_dep_rate, it_dep_rate=EXCLUDED.it_dep_rate,
                         body_assets=EXCLUDED.body_assets, notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
                      [cid, item.vh.vehicle_id, val.po_no, val.po_date, val.quotation_no, val.quotation_date, val.invoice_no, val.invoice_date, val.dealer_party_id, val.dealer_party_code, val.dealer_name, val.acct_classification, val.it_classification, val.asset_nature, val.put_to_use_date, val.asset_cost, val.chassis_gst_cap, val.other_cap_cost, val.salvage_value, val.salvage_pct, val.asset_gl_code, val.cost_center, val.has_hypothecation, val.lender_name, val.loan_agreement_no, val.loan_agreement_date, val.loan_account_ref, val.loan_amount, val.loan_interest_rate, val.loan_tenure_months, val.dep_method, val.useful_life_years, val.companies_act_dep_rate, val.it_dep_rate, JSON.stringify(val.body_assets), val.notes, actor]
                    );
                    updated++;
                  }
                  await client.query(`RELEASE SAVEPOINT ${sp}`);
                } catch (rowErr) {
                  await client.query(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
                  await client.query(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
                  if (mod === "basic" && rowErr?.code === "23505" && String(rowErr.constraint || "").includes("code")) {
                    nextCodeNum = Math.max(nextCodeNum, 1);
                  }
                  errors.push({ row: item.rowNum, vehicleRef: item.vehicleRef || "", message: friendlyDbError(rowErr) });
                }
              }
              await client.query("COMMIT");
            } catch (chunkErr) {
              await client.query("ROLLBACK").catch(() => {});
              throw chunkErr;
            }
          }
        } finally {
          client.release();
        }
      }

      const dbMs = Date.now() - tDb;
      const durationMs = Date.now() - tStart;
      const allFailed = imported === 0 && updated === 0 && errors.length > 0;
      const inactiveMatchCodes = Array.from(inactiveMatchedCodes);
      const summaryMsg = allFailed
        ? (inactiveMatchCodes.length
            ? `Excel import failed: ${inactiveMatchCodes.length} vehicle(s) are deleted (inactive). Click "Restore Deleted" below or re-import VHC-01 Basic first.`
            : (activeRange.count === 0 && mod !== "basic"
                ? `Excel import failed: active fleet is empty (0 vehicles). Import VHC-01 Basic first.`
                : `Excel import failed: 0 saved, ${errors.length} row(s) rejected.`))
        : `Excel import done in ${(durationMs / 1000).toFixed(2)}s: ${imported} created, ${updated} updated${restored ? ` (${restored} restored)` : ""}, ${errors.length} skipped.`;

      return sendJson(res, allFailed ? 422 : 200, {
        success: !allFailed,
        partial: !allFailed && errors.length > 0,
        errorCode: allFailed ? "ALL_ROWS_FAILED" : undefined,
        expectedModule: mod,
        detectedModule: parsed.meta?.detectedModule || mod,
        imported,
        updated,
        restored,
        skipped: errors.length,
        rowCount: rows.length,
        inactiveMatchCount: inactiveMatchCodes.length,
        inactiveMatchCodes: inactiveMatchCodes.slice(0, 1000),
        activeRange,
        errors: errors.slice(0, 100),
        codeAssignments: codeAssignments.slice(0, 100),
        parseMs,
        dbMs,
        durationMs,
        message: summaryMsg
      });
    }

    // =========================================================
    // SECURE ATTACHMENTS API (VHC-01 to VHC-04)
    // =========================================================
    const attFileMatch = urlPath.match(/^\/api\/vhc-basic\/attachments\/file\/(\d+)$/);
    if (attFileMatch && req.method === "GET") {
      const aid = Number(attFileMatch[1]);
      const r = await pool.query(`SELECT file_name, mime_type, file_data FROM public.erp_vehicle_attachments WHERE company_id=$1 AND attachment_id=$2 LIMIT 1`, [cid, aid]);
      if (!r.rows[0]) return deny(res, 404, "ATTACHMENT NOT FOUND");
      return sendBinary(res, r.rows[0].file_data, r.rows[0].file_name, r.rows[0].mime_type, INLINE_SAFE_MIME.has(r.rows[0].mime_type));
    }

    if (attFileMatch && req.method === "DELETE") {
      const aid = Number(attFileMatch[1]);
      const del = await pool.query(`DELETE FROM public.erp_vehicle_attachments WHERE company_id=$1 AND attachment_id=$2 RETURNING attachment_id, file_name`, [cid, aid]);
      if (!del.rowCount) return deny(res, 404, "ATTACHMENT NOT FOUND");
      return sendJson(res, 200, { success: true, message: `Deleted ${del.rows[0].file_name}.` });
    }

    const attListMatch = urlPath.match(/^\/api\/vhc-basic\/attachments\/(\d+)$/);
    if (attListMatch && req.method === "GET") {
      const vid = Number(attListMatch[1]);
      const formCode = new URL(req.url, "http://localhost").searchParams.get("form_code") || "";
      const params = [cid, vid];
      let where = "company_id=$1 AND vehicle_id=$2";
      if (formCode && ALLOWED_FORM_CODES.has(formCode)) { params.push(formCode); where += ` AND form_code=$${params.length}`; }
      const r = await pool.query(`SELECT attachment_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, created_at FROM public.erp_vehicle_attachments WHERE ${where} ORDER BY attachment_id DESC`, params);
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
      if (!ALLOWED_UPLOAD_EXT.has(ext)) return deny(res, 400, "Allowed files: PDF, PNG, JPG, JPEG, WEBP, XLSX, XLS, CSV, TXT.");
      const buf = Buffer.from(String(body?.data_base64 || "").replace(/^data:[^;]+;base64,/, ""), "base64");
      if (!buf.length) return deny(res, 400, "Uploaded file is empty.");
      if (buf.length > MAX_ATTACHMENT_BYTES) return deny(res, 400, "Maximum file size is 5 MB.");
      const mimeMap = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv", txt: "text/plain" };
      const ins = await pool.query(
        `INSERT INTO public.erp_vehicle_attachments (company_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, file_data, uploaded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING attachment_id, vehicle_id, form_code, section_key, file_name, mime_type, file_size, created_at`,
        [cid, vid, formCode, sectionKey, fileName, mimeMap[ext] || "application/octet-stream", buf.length, buf, actor]
      );
      return sendJson(res, 201, { success: true, attachment: ins.rows[0], message: `Attached ${fileName}.` });
    }

    // Form 01 Tab 1: Basic Create / Update / Delete
    if (req.method === "POST" && urlPath === "/api/vhc-basic/vehicles") {
      const data = validateVehiclePayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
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
             company_id, vehicle_code, is_owned, engine_no, chassis_no, manufacturing_year, manufacturer, variant_model,
             axles, num_wheels, num_tyres, vehicle_class, fuel_type, emission_norm, gps_installed,
             po_no, po_date, agreement_type, agreement_no, agreement_date, hire_expense_gl_code, vendor_payable_gl_code, created_by, updated_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NULL,NULL,$16,$17,$18,$19,$20,$21,$21)
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no, manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class, fuel_type, emission_norm, gps_installed,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     hire_expense_gl_code, vendor_payable_gl_code, created_at, updated_at`,
          [cid, vehicleCode, data.is_owned, data.engine_no, data.chassis_no, data.manufacturing_year, data.manufacturer, data.variant_model, data.axles, data.num_wheels, data.num_tyres, data.vehicle_class, data.fuel_type, data.emission_norm, data.gps_installed, data.agreement_type, data.agreement_no, data.agreement_date, data.hire_expense_gl_code, data.vendor_payable_gl_code, actor]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 201, { success: true, vehicle: { ...ins.rows[0], goods_tier: "GENERAL" }, options, message: `Vehicle ${vehicleCode} saved.` });
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }

    const idMatch = urlPath.match(/^\/api\/vhc-basic\/vehicles\/(\d+)$/);
    if (req.method === "PUT" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) return deny(res, 400, "INVALID VEHICLE ID");
      const data = validateVehiclePayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
        if (data.manufacturer) await upsertDropdownOption(client, cid, "MANUFACTURER", data.manufacturer, null, actor);
        if (data.variant_model) await upsertDropdownOption(client, cid, "MODEL", data.variant_model, data.manufacturer, actor);
        if (data.agreement_type) await upsertDropdownOption(client, cid, "AGREEMENT_TYPE", data.agreement_type, null, actor);
        if (data.vehicle_class) await upsertDropdownOption(client, cid, "VEHICLE_CLASS", data.vehicle_class, null, actor);
        if (data.fuel_type) await upsertDropdownOption(client, cid, "FUEL_TYPE", data.fuel_type, null, actor);
        if (data.emission_norm) await upsertDropdownOption(client, cid, "EMISSION_NORM", data.emission_norm, null, actor);

        const upd = await client.query(
          `UPDATE public.erp_vehicles
           SET is_owned=$3, engine_no=$4, chassis_no=$5, manufacturing_year=$6, manufacturer=$7, variant_model=$8,
               axles=$9, num_wheels=$10, num_tyres=$11, vehicle_class=$12, fuel_type=$13, emission_norm=$14,
               gps_installed=$15, agreement_type=$16, agreement_no=$17, agreement_date=$18,
               hire_expense_gl_code=$19, vendor_payable_gl_code=$20, updated_by=$21, updated_at=NOW()
           WHERE company_id=$1 AND vehicle_id=$2 AND is_active=TRUE
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no, manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class, fuel_type, emission_norm, gps_installed,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     hire_expense_gl_code, vendor_payable_gl_code, created_at, updated_at`,
          [cid, vehicleId, data.is_owned, data.engine_no, data.chassis_no, data.manufacturing_year, data.manufacturer, data.variant_model, data.axles, data.num_wheels, data.num_tyres, data.vehicle_class, data.fuel_type, data.emission_norm, data.gps_installed, data.agreement_type, data.agreement_no, data.agreement_date, data.hire_expense_gl_code, data.vendor_payable_gl_code, actor]
        );
        if (!upd.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "VEHICLE NOT FOUND"); }
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, vehicle: upd.rows[0], options, message: `Vehicle ${upd.rows[0].vehicle_code} updated.` });
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }

    if (req.method === "POST" && urlPath === "/api/vhc-basic/bulk-delete") {
      const tDel = Date.now();
      const d = await readBody(req, 8 * 1024 * 1024);
      const rawList = Array.isArray(d?.ids) ? d.ids : [];
      const ids = [...new Set(rawList.map(v => Number(String(v ?? "").trim())).filter(n => Number.isSafeInteger(n) && n > 0))];
      if (!ids.length) return deny(res, 400, "NO VEHICLE IDS PROVIDED");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '15s'");
        let deletedCount = 0;
        const deletedCodes = [];
        for (let i = 0; i < ids.length; i += 500) {
          const batch = ids.slice(i, i + 500);
          const del = await client.query(
            `UPDATE public.erp_vehicles
             SET is_active=FALSE, updated_by=$3, updated_at=NOW()
             WHERE company_id=$1 AND vehicle_id=ANY($2::bigint[]) AND is_active=TRUE
             RETURNING vehicle_id, vehicle_code`,
            [cid, batch, actor]
          );
          deletedCount += del.rowCount;
          for (const r of del.rows) deletedCodes.push(r.vehicle_code);
        }
        await client.query("COMMIT");
        const durationMs = Date.now() - tDel;
        console.log(`[VHC] bulk-delete ok (requested=${ids.length}, deleted=${deletedCount}, ${durationMs}ms)`);
        return sendJson(res, 200, {
          success: true,
          deletedCount,
          deletedCodes,
          skipped: [],
          durationMs,
          message: `Deleted ${deletedCount} vehicle(s) in ${(durationMs / 1000).toFixed(2)}s.`
        });
      } catch (delErr) {
        await client.query("ROLLBACK").catch(() => {});
        console.error(`[VHC] bulk-delete failed (${Date.now() - tDel}ms):`, delErr?.code || "", delErr?.message || delErr);
        throw delErr;
      } finally {
        client.release();
      }
    }

    if (req.method === "POST" && urlPath === "/api/vhc-basic/restore-codes") {
      const tRes = Date.now();
      const d = await readBody(req);
      const rawCodes = Array.isArray(d?.codes) ? d.codes : [];
      const codes = [...new Set(rawCodes.map(c => cleanStr(c, 40).toUpperCase()).filter(Boolean))];
      const restoreAll = Boolean(d?.restoreAllInactive) && !codes.length;
      if (!codes.length && !restoreAll) return deny(res, 400, "NO VEHICLE CODES PROVIDED");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '15s'");
        const targets = await client.query(
          restoreAll
            ? `SELECT vehicle_id, vehicle_code, UPPER(engine_no) AS eng_u, UPPER(chassis_no) AS chs_u
               FROM public.erp_vehicles WHERE company_id=$1 AND is_active=FALSE ORDER BY vehicle_id ASC`
            : `SELECT vehicle_id, vehicle_code, UPPER(engine_no) AS eng_u, UPPER(chassis_no) AS chs_u
               FROM public.erp_vehicles WHERE company_id=$1 AND UPPER(vehicle_code)=ANY($2::text[]) AND is_active=FALSE ORDER BY vehicle_id ASC`,
          restoreAll ? [cid] : [cid, codes]
        );
        const activeRes = await client.query(
          `SELECT UPPER(engine_no) AS eng_u, UPPER(chassis_no) AS chs_u
           FROM public.erp_vehicles WHERE company_id=$1 AND is_active=TRUE`,
          [cid]
        );
        const activeEng = new Set(activeRes.rows.map(r => r.eng_u).filter(Boolean));
        const activeChs = new Set(activeRes.rows.map(r => r.chs_u).filter(Boolean));
        const toRestore = [];
        const skipped = [];
        for (const row of targets.rows) {
          if ((row.eng_u && activeEng.has(row.eng_u)) || (row.chs_u && activeChs.has(row.chs_u))) {
            skipped.push({ vehicle_code: row.vehicle_code, reason: "Engine No. or Chassis No. already used by an active vehicle." });
            continue;
          }
          toRestore.push(row.vehicle_id);
          if (row.eng_u) activeEng.add(row.eng_u);
          if (row.chs_u) activeChs.add(row.chs_u);
        }
        let restoredRows = [];
        if (toRestore.length) {
          const upd = await client.query(
            `UPDATE public.erp_vehicles
             SET is_active=TRUE, updated_by=$3, updated_at=NOW()
             WHERE company_id=$1 AND vehicle_id=ANY($2::bigint[]) AND is_active=FALSE
             RETURNING vehicle_id, vehicle_code`,
            [cid, toRestore, actor]
          );
          restoredRows = upd.rows;
        }
        await client.query("COMMIT");
        const durationMs = Date.now() - tRes;
        return sendJson(res, 200, {
          success: true,
          restoredCount: restoredRows.length,
          restoredCodes: restoredRows.map(r => r.vehicle_code),
          skipped,
          durationMs,
          message: `Restored ${restoredRows.length} deleted vehicle(s)${skipped.length ? `, skipped ${skipped.length} conflict(s)` : ""}. Now click Upload Excel again.`
        });
      } catch (rErr) {
        await client.query("ROLLBACK").catch(() => {});
        throw rErr;
      } finally {
        client.release();
      }
    }

    if (req.method === "DELETE" && idMatch) {
      const del = await pool.query(`UPDATE public.erp_vehicles SET is_active=FALSE, updated_by=$3, updated_at=NOW() WHERE company_id=$1 AND vehicle_id=$2 AND is_active=TRUE RETURNING vehicle_code`, [cid, Number(idMatch[1]), actor]);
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
                hazmat_types, hazard_un_ref, safety_body_features, body_asset_gl_code, updated_at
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
        await client.query("SET LOCAL statement_timeout = '20000'");
        if (data.body_type) await upsertDropdownOption(client, cid, "BODY_TYPE", data.body_type, null, actor);
        if (data.body_builder) await upsertDropdownOption(client, cid, "BODY_BUILDER", data.body_builder, null, actor);
        if (data.body_material) await upsertDropdownOption(client, cid, "BODY_MATERIAL", data.body_material, null, actor);
        if (data.capacity_unit) await upsertDropdownOption(client, cid, "CAPACITY_UNIT", data.capacity_unit, null, actor);
        const up = await client.query(
          `INSERT INTO public.erp_vehicle_body (
             company_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
             body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
             capacity_unit, special_handling_types, special_body_notes,
             hazmat_types, hazard_un_ref, safety_body_features, body_asset_gl_code, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,$17,$18,$19,$20,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             goods_classification=EXCLUDED.goods_classification, body_type=EXCLUDED.body_type,
             body_builder=EXCLUDED.body_builder, body_ident_no=EXCLUDED.body_ident_no,
             body_mfg_year=EXCLUDED.body_mfg_year, body_material=EXCLUDED.body_material,
             body_length=EXCLUDED.body_length, body_width=EXCLUDED.body_width,
             body_height=EXCLUDED.body_height, body_capacity=EXCLUDED.body_capacity,
             capacity_unit=EXCLUDED.capacity_unit, special_handling_types=EXCLUDED.special_handling_types,
             special_body_notes=EXCLUDED.special_body_notes, hazmat_types=EXCLUDED.hazmat_types,
             hazard_un_ref=EXCLUDED.hazard_un_ref, safety_body_features=EXCLUDED.safety_body_features,
             body_asset_gl_code=EXCLUDED.body_asset_gl_code,
             updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING body_id, vehicle_id, goods_classification, body_type, body_builder, body_ident_no,
                     body_mfg_year, body_material, body_length, body_width, body_height, body_capacity,
                     capacity_unit, special_handling_types, special_body_notes,
                     hazmat_types, hazard_un_ref, safety_body_features, body_asset_gl_code, updated_at`,
          [cid, vehicleId, data.goods_classification, data.body_type, data.body_builder, data.body_ident_no, data.body_mfg_year, data.body_material, data.body_length, data.body_width, data.body_height, data.body_capacity, data.capacity_unit, JSON.stringify(data.special_handling_types), data.special_body_notes, JSON.stringify(data.hazmat_types), data.hazard_un_ref, data.safety_body_features, data.body_asset_gl_code, actor]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, {
          success: true, body: up.rows[0], options,
          law_compliance_keys: getRequiredComplianceKeys(data.goods_classification, data.special_handling_types, data.hazmat_types),
          message: `Body details saved for ${vh.vehicle_code} (${data.goods_classification}).`
        });
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }

    // Form 02: Compliance Master (Dynamic Catalog + From/To Dates + GL/Costing + Owner/RTO dropdowns!)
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
      const [cr, br, catalog] = await Promise.all([
        pool.query(`SELECT compliance_id, vehicle_id, is_registered, reg_no, to_char(reg_date, 'YYYY-MM-DD') AS reg_date, owner_name, rto_authority, has_hypothecation, has_insurance, insurance_type, items, updated_at FROM public.erp_vehicle_compliance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`, [cid, vid]),
        pool.query(`SELECT goods_classification, special_handling_types, hazmat_types FROM public.erp_vehicle_body WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`, [cid, vid]),
        fetchComplianceCatalog(pool, cid)
      ]);
      const goodsTier = normalizeGoodsTier(br.rows[0]?.goods_classification);
      const spTypes = Array.isArray(br.rows[0]?.special_handling_types) ? br.rows[0].special_handling_types : [];
      const hzTypes = Array.isArray(br.rows[0]?.hazmat_types) ? br.rows[0].hazmat_types : [];
      return sendJson(res, 200, {
        success: true, compliance: cr.rows[0] || null, goods_tier: goodsTier,
        special_handling_types: spTypes, hazmat_types: hzTypes,
        law_compliance_keys: getRequiredComplianceKeys(goodsTier, spTypes, hzTypes),
        catalog
      });
    }

    if (compMatch && req.method === "PUT") {
      const vehicleId = Number(compMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const catalog = await fetchComplianceCatalog(pool, cid);
      const data = validateCompliancePayload(await readBody(req), catalog);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
        if (data.insurance_type) await upsertDropdownOption(client, cid, "INSURANCE_TYPE", data.insurance_type, null, actor);
        if (data.owner_name) await upsertDropdownOption(client, cid, "OWNER_NAME", data.owner_name, null, actor);
        if (data.rto_authority) await upsertDropdownOption(client, cid, "RTO_AUTHORITY", data.rto_authority, null, actor);
        for (const it of Object.values(data.items)) {
          if (it.cost_center) await upsertDropdownOption(client, cid, "COST_CENTER", it.cost_center, null, actor);
        }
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
          [cid, vehicleId, data.is_registered, data.reg_no, data.reg_date, data.owner_name, data.rto_authority, data.has_hypothecation, data.has_insurance, data.insurance_type, JSON.stringify(data.items), actor]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, compliance: up.rows[0], options, message: `Compliance master saved for ${vh.vehicle_code}.` });
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }

    // Form 04: Accounting Master (Chassis + Swappable Body Assets + Loan EMI + Companies Act!)
    if (req.method === "GET" && urlPath === "/api/vhc-basic/accounting-register") {
      const r = await pool.query(
        `SELECT v.vehicle_id, v.vehicle_code, v.engine_no, v.chassis_no,
                a.po_no, to_char(a.po_date, 'YYYY-MM-DD') AS po_date,
                a.invoice_no, to_char(a.invoice_date, 'YYYY-MM-DD') AS invoice_date,
                a.dealer_party_code, a.dealer_name, a.acct_classification, a.it_classification,
                a.asset_cost, a.chassis_gst_cap, a.other_cap_cost, a.body_assets,
                a.dep_method, a.useful_life_years, a.companies_act_dep_rate, a.it_dep_rate,
                a.has_hypothecation, a.lender_name, a.updated_at
         FROM public.erp_vehicle_accounting a
         JOIN public.erp_vehicles v ON v.company_id=a.company_id AND v.vehicle_id=a.vehicle_id AND v.is_active=TRUE
         WHERE a.company_id=$1 ORDER BY a.updated_at DESC LIMIT 500`,
        [cid]
      );
      return sendJson(res, 200, {
        success: true,
        records: r.rows.map(x => ({ ...x, body_cost: getActiveBodyTotal(x.body_assets).cost }))
      });
    }

    const acctMatch = urlPath.match(/^\/api\/vhc-basic\/accounting\/(\d+)$/);
    if (acctMatch && req.method === "GET") {
      const vid = Number(acctMatch[1]);
      const [ar, cr] = await Promise.all([
        pool.query(
          `SELECT vehicle_id, po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                  quotation_no, to_char(quotation_date, 'YYYY-MM-DD') AS quotation_date,
                  invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                  dealer_party_id, dealer_party_code, dealer_name,
                  acct_classification, it_classification, asset_nature,
                  to_char(put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
                  asset_cost, chassis_gst_cap, other_cap_cost, salvage_value, salvage_pct,
                  asset_gl_code, asset_gl_account_id,
                  accum_dep_gl_code, accum_dep_gl_account_id,
                  dep_expense_gl_code, dep_expense_gl_account_id,
                  loan_liability_gl_code, loan_liability_gl_account_id, cost_center,
                  has_hypothecation, lender_name, loan_agreement_no,
                  to_char(loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
                  loan_account_ref, loan_amount, loan_interest_rate, loan_tenure_months,
                  dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, body_assets, notes, updated_at
           FROM public.erp_vehicle_accounting WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        ),
        pool.query(`SELECT has_hypothecation FROM public.erp_vehicle_compliance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`, [cid, vid])
      ]);
      return sendJson(res, 200, { success: true, record: ar.rows[0] || null, compliance_hypothecation: cr.rows[0]?.has_hypothecation ?? null });
    }

    if (acctMatch && req.method === "PUT") {
      const vehicleId = Number(acctMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const data = validateAccountingPayload(await readBody(req));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const [assetGlRef, accumGlRef, depGlRef, loanGlRef] = await Promise.all([
          resolveGlAccountRef(client, cid, data.asset_gl_account_id, data.asset_gl_code, "ASSET"),
          resolveGlAccountRef(client, cid, data.accum_dep_gl_account_id, data.accum_dep_gl_code, "ASSET"),
          resolveGlAccountRef(client, cid, data.dep_expense_gl_account_id, data.dep_expense_gl_code, "EXPENSE"),
          data.has_hypothecation
            ? resolveGlAccountRef(client, cid, data.loan_liability_gl_account_id, data.loan_liability_gl_code, "LIABILITY")
            : Promise.resolve({ id: null, label: null })
        ]);
        if (data.acct_classification) await upsertDropdownOption(client, cid, "ACCT_CLASSIFICATION", data.acct_classification, null, actor);
        if (data.it_classification) await upsertDropdownOption(client, cid, "IT_CLASSIFICATION", data.it_classification, null, actor);
        if (data.asset_nature) await upsertDropdownOption(client, cid, "ASSET_NATURE", data.asset_nature, null, actor);
        if (data.cost_center) await upsertDropdownOption(client, cid, "COST_CENTER", data.cost_center, null, actor);
        for (const ba of data.body_assets) {
          if (ba.cost_center) await upsertDropdownOption(client, cid, "COST_CENTER", ba.cost_center, null, actor);
        }

        const up = await client.query(
          `INSERT INTO public.erp_vehicle_accounting (
             company_id, vehicle_id, po_no, po_date, quotation_no, quotation_date, invoice_no, invoice_date,
             dealer_party_id, dealer_party_code, dealer_name, acct_classification, it_classification, asset_nature,
             put_to_use_date, asset_cost, chassis_gst_cap, other_cap_cost, salvage_value, salvage_pct,
             asset_gl_code, asset_gl_account_id,
             accum_dep_gl_code, accum_dep_gl_account_id,
             dep_expense_gl_code, dep_expense_gl_account_id,
             loan_liability_gl_code, loan_liability_gl_account_id,
             cost_center,
             has_hypothecation, lender_name, loan_agreement_no, loan_agreement_date,
             loan_account_ref, loan_amount, loan_interest_rate, loan_tenure_months,
             dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, body_assets, notes, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42::jsonb,$43,$44,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             po_no=EXCLUDED.po_no, po_date=EXCLUDED.po_date,
             quotation_no=EXCLUDED.quotation_no, quotation_date=EXCLUDED.quotation_date,
             invoice_no=EXCLUDED.invoice_no, invoice_date=EXCLUDED.invoice_date,
             dealer_party_id=EXCLUDED.dealer_party_id, dealer_party_code=EXCLUDED.dealer_party_code, dealer_name=EXCLUDED.dealer_name,
             acct_classification=EXCLUDED.acct_classification, it_classification=EXCLUDED.it_classification, asset_nature=EXCLUDED.asset_nature,
             put_to_use_date=EXCLUDED.put_to_use_date, asset_cost=EXCLUDED.asset_cost, chassis_gst_cap=EXCLUDED.chassis_gst_cap,
             other_cap_cost=EXCLUDED.other_cap_cost, salvage_value=EXCLUDED.salvage_value, salvage_pct=EXCLUDED.salvage_pct,
             asset_gl_code=EXCLUDED.asset_gl_code, asset_gl_account_id=EXCLUDED.asset_gl_account_id,
             accum_dep_gl_code=EXCLUDED.accum_dep_gl_code, accum_dep_gl_account_id=EXCLUDED.accum_dep_gl_account_id,
             dep_expense_gl_code=EXCLUDED.dep_expense_gl_code, dep_expense_gl_account_id=EXCLUDED.dep_expense_gl_account_id,
             loan_liability_gl_code=EXCLUDED.loan_liability_gl_code, loan_liability_gl_account_id=EXCLUDED.loan_liability_gl_account_id,
             cost_center=EXCLUDED.cost_center,
             has_hypothecation=EXCLUDED.has_hypothecation, lender_name=EXCLUDED.lender_name,
             loan_agreement_no=EXCLUDED.loan_agreement_no, loan_agreement_date=EXCLUDED.loan_agreement_date,
             loan_account_ref=EXCLUDED.loan_account_ref, loan_amount=EXCLUDED.loan_amount,
             loan_interest_rate=EXCLUDED.loan_interest_rate, loan_tenure_months=EXCLUDED.loan_tenure_months,
             dep_method=EXCLUDED.dep_method, useful_life_years=EXCLUDED.useful_life_years,
             companies_act_dep_rate=EXCLUDED.companies_act_dep_rate, it_dep_rate=EXCLUDED.it_dep_rate,
             body_assets=EXCLUDED.body_assets, notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING vehicle_id, po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                     quotation_no, to_char(quotation_date, 'YYYY-MM-DD') AS quotation_date,
                     invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                     dealer_party_id, dealer_party_code, dealer_name,
                     acct_classification, it_classification, asset_nature,
                     to_char(put_to_use_date, 'YYYY-MM-DD') AS put_to_use_date,
                     asset_cost, chassis_gst_cap, other_cap_cost, salvage_value, salvage_pct,
                     asset_gl_code, asset_gl_account_id,
                     accum_dep_gl_code, accum_dep_gl_account_id,
                     dep_expense_gl_code, dep_expense_gl_account_id,
                     loan_liability_gl_code, loan_liability_gl_account_id,
                     cost_center,
                     has_hypothecation, lender_name, loan_agreement_no,
                     to_char(loan_agreement_date, 'YYYY-MM-DD') AS loan_agreement_date,
                     loan_account_ref, loan_amount, loan_interest_rate, loan_tenure_months,
                     dep_method, useful_life_years, companies_act_dep_rate, it_dep_rate, body_assets, notes, updated_at`,
          [cid, vehicleId, data.po_no, data.po_date, data.quotation_no, data.quotation_date, data.invoice_no, data.invoice_date, data.dealer_party_id, data.dealer_party_code, data.dealer_name, data.acct_classification, data.it_classification, data.asset_nature, data.put_to_use_date, data.asset_cost, data.chassis_gst_cap, data.other_cap_cost, data.salvage_value, data.salvage_pct, assetGlRef.label, assetGlRef.id, accumGlRef.label, accumGlRef.id, depGlRef.label, depGlRef.id, loanGlRef.label, loanGlRef.id, data.cost_center, data.has_hypothecation, data.lender_name, data.loan_agreement_no, data.loan_agreement_date, data.loan_account_ref, data.loan_amount, data.loan_interest_rate, data.loan_tenure_months, data.dep_method, data.useful_life_years, data.companies_act_dep_rate, data.it_dep_rate, JSON.stringify(data.body_assets), data.notes, actor]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, record: up.rows[0], options, message: `Accounting master saved for ${vh.vehicle_code}.` });
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }


    // Form 03: Maintenance plan and service history (company + vehicle scoped)
    const mntPlanMatch = urlPath.match(/^\/api\/vhc-basic\/maintenance\/(\d+)\/plan$/);
    if (mntPlanMatch) {
      const vehicleId = Number(mntPlanMatch[1]);
      if (req.method === "GET") {
        const r = await pool.query(
          `SELECT plan_id, group_code, item_name, applicability, frequency_type, interval_value,
                  last_service_date, last_service_km, next_due_date, next_due_km,
                  expense_gl_code, cost_center, remarks, updated_at
           FROM public.erp_vehicle_maintenance_plan
           WHERE company_id=$1 AND vehicle_id=$2
           ORDER BY group_code, item_name`,
          [cid, vehicleId]
        );
        return sendJson(res, 200, { success: true, records: r.rows });
      }
      if (req.method === "PUT") {
        const vh = await ensureVehicleExists(pool, cid, vehicleId);
        if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
        const body = await readBody(req, 8 * 1024 * 1024);
        const rows = Array.isArray(body?.records) ? body.records : [];
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL statement_timeout = '20000'");
          for (const item of rows) {
            const group_code = optStr(item?.group_code, 40);
            const item_name = optStr(item?.item_name, 180);
            const applicability = String(item?.applicability || "YES").toUpperCase();
            const frequency_type = String(item?.frequency_type || "KM").toUpperCase();
            if (!group_code || !item_name) throw Object.assign(new Error("Maintenance group and item are required."), { statusCode: 400 });
            if (!["YES","NO","NA"].includes(applicability)) throw Object.assign(new Error("Invalid applicability value."), { statusCode: 400 });
            if (!["KM","DAYS","MONTHS"].includes(frequency_type)) throw Object.assign(new Error("Invalid maintenance frequency type."), { statusCode: 400 });
            const interval = item?.interval_value == null || item.interval_value === "" ? null : Number(item.interval_value);
            const lastKm = item?.last_service_km == null || item.last_service_km === "" ? null : Number(item.last_service_km);
            const nextKm = item?.next_due_km == null || item.next_due_km === "" ? null : Number(item.next_due_km);
            for (const [label, value] of [["Interval",interval],["Last service KM",lastKm],["Next due KM",nextKm]]) {
              if (value !== null && (!Number.isFinite(value) || value < 0)) throw Object.assign(new Error(label+" must be a valid non-negative number."), { statusCode: 400 });
            }
            const lastDate=optDate(item?.last_service_date,"Last service date");
            const nextDate=optDate(item?.next_due_date,"Next due date");
            const ledgerRaw=optStr(item?.expense_gl_code,180);
            const ledger=ledgerRaw ? await resolveGlAccountRef(client,cid,null,ledgerRaw,"EXPENSE") : {label:null,id:null};
            await client.query(
              `INSERT INTO public.erp_vehicle_maintenance_plan
               (company_id,vehicle_id,group_code,item_name,applicability,frequency_type,interval_value,last_service_date,last_service_km,next_due_date,next_due_km,expense_gl_code,cost_center,remarks,updated_by,updated_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
               ON CONFLICT (company_id,vehicle_id,group_code,item_name) DO UPDATE SET
                 applicability=EXCLUDED.applicability, frequency_type=EXCLUDED.frequency_type,
                 interval_value=EXCLUDED.interval_value, last_service_date=EXCLUDED.last_service_date,
                 last_service_km=EXCLUDED.last_service_km, next_due_date=EXCLUDED.next_due_date,
                 next_due_km=EXCLUDED.next_due_km, expense_gl_code=EXCLUDED.expense_gl_code,
                 cost_center=EXCLUDED.cost_center, remarks=EXCLUDED.remarks,
                 updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
              [cid,vehicleId,group_code,item_name,applicability,frequency_type,interval,lastDate,lastKm,nextDate,nextKm,ledger.label,optStr(item?.cost_center,160),optStr(item?.remarks,2000),actor]
            );
          }
          await client.query("COMMIT");
        } catch (e) { await client.query("ROLLBACK").catch(()=>{}); throw e; }
        finally { client.release(); }
        const saved = await pool.query(
          `SELECT plan_id,group_code,item_name,applicability,frequency_type,interval_value,last_service_date,last_service_km,next_due_date,next_due_km,expense_gl_code,cost_center,remarks,updated_at
           FROM public.erp_vehicle_maintenance_plan WHERE company_id=$1 AND vehicle_id=$2 ORDER BY group_code,item_name`,
          [cid,vehicleId]
        );
        return sendJson(res,200,{success:true,records:saved.rows,message:"Maintenance plan saved."});
      }
    }

    const mntHistoryMatch = urlPath.match(/^\/api\/vhc-basic\/maintenance\/(\d+)\/history$/);
    if (mntHistoryMatch) {
      const vehicleId = Number(mntHistoryMatch[1]);
      if (req.method === "GET") {
        const r = await pool.query(
          `SELECT history_id,group_code,item_name,service_date,odometer_km,workshop_name,invoice_no,
                  parts_cost,labour_cost,total_cost,expense_gl_code,cost_center,next_due_date,next_due_km,remarks,created_at
           FROM public.erp_vehicle_maintenance_history
           WHERE company_id=$1 AND vehicle_id=$2 ORDER BY service_date DESC,history_id DESC LIMIT 500`,
          [cid,vehicleId]
        );
        return sendJson(res,200,{success:true,records:r.rows});
      }
      if (req.method === "POST") {
        const vh = await ensureVehicleExists(pool,cid,vehicleId);
        if (!vh) return deny(res,404,"VEHICLE NOT FOUND");
        const body = await readBody(req);
        const group_code=optStr(body?.group_code,40), item_name=optStr(body?.item_name,180);
        const service_date=optDate(body?.service_date,"Service date");
        const nextDueDate=optDate(body?.next_due_date,"Next due date");
        if (!group_code || !item_name || !service_date) return deny(res,400,"Group, maintenance item and service date are required.");
        const odometer=body?.odometer_km==null || body.odometer_km==="" ? null : Number(body.odometer_km);
        const parts=Number(body?.parts_cost || 0), labour=Number(body?.labour_cost || 0);
        const nextKm=body?.next_due_km==null || body.next_due_km==="" ? null : Number(body.next_due_km);
        if ((odometer!==null && (!Number.isFinite(odometer)||odometer<0)) || !Number.isFinite(parts)||parts<0 || !Number.isFinite(labour)||labour<0 || (nextKm!==null && (!Number.isFinite(nextKm)||nextKm<0))) return deny(res,400,"KM and cost values must be valid non-negative numbers.");
        const total=Number((parts+labour).toFixed(2));
        const client=await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL statement_timeout = '20000'");
          const ledgerRaw=optStr(body?.expense_gl_code,180);
          const ledger=ledgerRaw ? await resolveGlAccountRef(client,cid,null,ledgerRaw,"EXPENSE") : {label:null,id:null};
          const r=await client.query(
            `INSERT INTO public.erp_vehicle_maintenance_history
             (company_id,vehicle_id,group_code,item_name,service_date,odometer_km,workshop_name,invoice_no,parts_cost,labour_cost,total_cost,expense_gl_code,cost_center,next_due_date,next_due_km,remarks,created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
             RETURNING history_id,group_code,item_name,service_date,odometer_km,workshop_name,invoice_no,parts_cost,labour_cost,total_cost,expense_gl_code,cost_center,next_due_date,next_due_km,remarks,created_at`,
            [cid,vehicleId,group_code,item_name,service_date,odometer,optStr(body?.workshop_name,200),optStr(body?.invoice_no,100),parts,labour,total,ledger.label,optStr(body?.cost_center,160),nextDueDate,nextKm,optStr(body?.remarks,2000),actor]
          );
          await client.query(
            `UPDATE public.erp_vehicle_maintenance_plan
             SET last_service_date=$5,
                 last_service_km=COALESCE($6,last_service_km),
                 next_due_date=COALESCE($7,next_due_date),
                 next_due_km=COALESCE($8,next_due_km),
                 expense_gl_code=COALESCE($9,expense_gl_code),
                 cost_center=COALESCE($10,cost_center),
                 updated_by=$11,updated_at=NOW()
             WHERE company_id=$1 AND vehicle_id=$2 AND group_code=$3 AND item_name=$4`,
            [cid,vehicleId,group_code,item_name,service_date,odometer,nextDueDate,nextKm,ledger.label,optStr(body?.cost_center,160),actor]
          );
          await client.query("COMMIT");
          return sendJson(res,201,{success:true,record:r.rows[0],message:"Service entry saved and maintenance plan updated."});
        } catch(e) { await client.query("ROLLBACK").catch(()=>{}); throw e; }
        finally { client.release(); }
      }
    }

    // Form 03: Maintenance starter table
    const mntMatch = urlPath.match(/^\/api\/vhc-basic\/maintenance\/(\d+)$/);
    if (mntMatch) {
      const vehicleId = Number(mntMatch[1]);
      if (req.method === "GET") {
        const r = await pool.query(
          `SELECT vehicle_id, notes, maint_expense_gl_code, tyre_expense_gl_code, fuel_expense_gl_code, cost_center, updated_at
           FROM public.erp_vehicle_maintenance WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vehicleId]
        );
        return sendJson(res, 200, { success: true, record: r.rows[0] || null });
      }
      if (req.method === "PUT") {
        const vh = await ensureVehicleExists(pool, cid, vehicleId);
        if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
        const body = await readBody(req);
        const notes = optStr(body?.notes, 2000);
        const maint_expense_gl_code = optStr(body?.maint_expense_gl_code, 180);
        const tyre_expense_gl_code = optStr(body?.tyre_expense_gl_code, 180);
        const fuel_expense_gl_code = optStr(body?.fuel_expense_gl_code, 180);
        const cost_center = optStr(body?.cost_center, 160);
        const up = await pool.query(
          `INSERT INTO public.erp_vehicle_maintenance (
             company_id, vehicle_id, notes, maint_expense_gl_code, tyre_expense_gl_code, fuel_expense_gl_code, cost_center, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             notes=EXCLUDED.notes,
             maint_expense_gl_code=EXCLUDED.maint_expense_gl_code,
             tyre_expense_gl_code=EXCLUDED.tyre_expense_gl_code,
             fuel_expense_gl_code=EXCLUDED.fuel_expense_gl_code,
             cost_center=EXCLUDED.cost_center,
             updated_by=EXCLUDED.updated_by, updated_at=NOW()
           RETURNING vehicle_id, notes, maint_expense_gl_code, tyre_expense_gl_code, fuel_expense_gl_code, cost_center, updated_at`,
          [cid, vehicleId, notes, maint_expense_gl_code, tyre_expense_gl_code, fuel_expense_gl_code, cost_center, actor]
        );
        return sendJson(res, 200, { success: true, record: up.rows[0], message: `Maintenance & Finance GL links saved for ${vh.vehicle_code}.` });
      }
    }

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    const status = err?.statusCode
      || (err?.code === "23505" ? 409 : err?.code === "55P03" ? 503 : err?.code === "57014" ? 504 : 500);
    if (status >= 500) {
      console.error(`[VHC] ${req.method} ${urlPath} -> HTTP ${status}:`, err?.code || "", err?.message || err);
    }
    return deny(res, status, friendlyDbError(err), err?.details || undefined);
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
