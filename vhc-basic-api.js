"use strict";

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
  BODY_TYPE: [],
  BODY_BUILDER: [],
  BODY_MATERIAL: [],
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

const GOODS_CLASSES = [
  { key: "GENERAL", label: "General Cargo / Normal Goods", desc: "Cement, steel, construction & normal trading cargo — standard body & compliance." },
  { key: "SPECIAL", label: "Special Handling Goods", desc: "Food, dairy, pharma, cold-chain, fragile goods — modified/insulated body & extra compliance." },
  { key: "HAZARDOUS", label: "Hazardous / Dangerous Goods (Sensitive)", desc: "Flammable, toxic, corrosive, explosive goods — specialized safety body & strict statutory approvals." }
];

const SPECIAL_HANDLING_TYPES = [
  "Food Grade / FSSAI",
  "Cold Chain / Refrigerated",
  "Pharma / Temperature Controlled",
  "Fragile / Shock-Sensitive",
  "Moisture Sensitive",
  "Other Special Handling"
];

const HAZMAT_TYPES = [
  "Flammable Liquids",
  "Flammable Gases",
  "Toxic Substances",
  "Corrosive Substances",
  "Oxidising Substances",
  "Explosives",
  "Other Dangerous Goods"
];

// Pure MASTER Compliance checklist — NO transaction dates / policy numbers!
const COMPLIANCE_ITEMS = [
  // Common / General Cargo (always applicable to evaluate)
  { key: "insurance", label: "Insurance", tier: "GENERAL", hasType: true },
  { key: "fitness_certificate", label: "Fitness Certificate (FC)", tier: "GENERAL" },
  { key: "puc", label: "Pollution Under Control (PUC)", tier: "GENERAL" },
  { key: "goods_carriage_permit", label: "Goods Carriage Permit", tier: "GENERAL" },
  { key: "national_permit", label: "National Permit (Inter-State)", tier: "GENERAL" },
  { key: "national_permit_auth", label: "National Permit Authorisation", tier: "GENERAL" },
  { key: "road_tax", label: "Road Tax", tier: "GENERAL" },
  { key: "state_border_tax", label: "State Tax / Border Tax (where applicable)", tier: "GENERAL" },
  { key: "modification_approval", label: "Vehicle Modification Approval (where applicable)", tier: "GENERAL" },
  { key: "alteration_approval", label: "Vehicle Alteration Approval", tier: "GENERAL" },
  { key: "speed_governor", label: "Speed Governor / SLD Compliance", tier: "GENERAL" },
  { key: "vltd", label: "Vehicle Location Tracking Device (VLTD)", tier: "GENERAL" },
  { key: "emergency_button", label: "Emergency Button Compliance", tier: "GENERAL" },
  { key: "hsrp", label: "HSRP Compliance", tier: "GENERAL" },
  // Extra rows automatically shown for SPECIAL HANDLING goods
  { key: "fssai_hygiene", label: "FSSAI / Food Grade Hygiene Approval", tier: "SPECIAL" },
  { key: "cold_chain_calibration", label: "Temperature / Cold-Chain Calibration Approval", tier: "SPECIAL" },
  { key: "special_carrier_clearance", label: "Special Carrier / Hygiene Clearance", tier: "SPECIAL" },
  // Extra rows automatically shown for HAZARDOUS / DANGEROUS goods
  { key: "hazardous_goods_permit", label: "Hazardous Goods Permit / Approval", tier: "HAZARDOUS" },
  { key: "peso_license", label: "PESO / Explosive Safety License", tier: "HAZARDOUS" },
  { key: "driver_hazmat_endorsement", label: "Driver Hazardous Goods Endorsement Requirement", tier: "HAZARDOUS" },
  { key: "trem_card_kit", label: "TREM Card / Emergency Safety Kit Requirement", tier: "HAZARDOUS" },
  { key: "hazmat_body_safety", label: "Hazmat Body Safety Inspection Approval", tier: "HAZARDOUS" }
];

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
  // SLM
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
            b.body_type, b.goods_classification,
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
    // PO fields removed from Basic Details (now maintained in VHC-04 Accounting)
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
    special_body_notes: tier === "SPECIAL" ? optStr(body.special_body_notes, 500) : null,
    hazmat_types: tier === "HAZARDOUS" ? Array.from(new Set(hazmatRaw.map(x => cleanStr(x, 80)).filter(x => HAZMAT_TYPES.includes(x)))) : [],
    hazard_un_ref: tier === "HAZARDOUS" ? optStr(body.hazard_un_ref, 120) : null,
    safety_body_features: tier === "HAZARDOUS" ? optStr(body.safety_body_features, 500) : null
  };
}

// MASTER-ONLY Compliance validation (NO transaction dates / policy numbers!)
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
          hazmatTypes: HAZMAT_TYPES,
          complianceItems: COMPLIANCE_ITEMS
        }
      });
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
        return sendJson(res, 200, { success: true, body: up.rows[0], options, message: `Body details saved for ${vh.vehicle_code} (${data.goods_classification}).` });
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
          `SELECT goods_classification FROM public.erp_vehicle_body WHERE company_id=$1 AND vehicle_id=$2 LIMIT 1`,
          [cid, vid]
        )
      ]);
      return sendJson(res, 200, {
        success: true,
        compliance: cr.rows[0] || null,
        goods_tier: normalizeGoodsTier(br.rows[0]?.goods_classification)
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

    // Form 04: Accounting Master (Full Asset, Tax, Loan & Depreciation)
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
vhcBasicApi.HAZMAT_TYPES = HAZMAT_TYPES;
module.exports = vhcBasicApi;
