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
  FUEL_TYPE: [
    "Diesel",
    "Petrol",
    "CNG",
    "LNG",
    "Electric"
  ],
  EMISSION_NORM: [
    "BS III",
    "BS IV",
    "BS VI"
  ],
  CAPACITY_UNIT: [
    "CFT",
    "CBM",
    "KL",
    "MT"
  ],
  INSURANCE_TYPE: [
    "3rd Party",
    "Comprehensive"
  ],
  BODY_TYPE: [],
  BODY_BUILDER: [],
  BODY_MATERIAL: []
};

const ALLOWED_OPTION_TYPES = new Set([
  "MANUFACTURER",
  "MODEL",
  "AGREEMENT_TYPE",
  "VEHICLE_CLASS",
  "FUEL_TYPE",
  "EMISSION_NORM",
  "BODY_TYPE",
  "BODY_BUILDER",
  "BODY_MATERIAL",
  "CAPACITY_UNIT",
  "INSURANCE_TYPE"
]);

const GOODS_CLASSES = [
  "General Purpose",
  "Special Handling",
  "Special Purpose / Dedicated"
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

const COMPLIANCE_ITEMS = [
  { key: "insurance", label: "Insurance", hasType: true },
  { key: "fitness_certificate", label: "Fitness Certificate (FC)" },
  { key: "puc", label: "Pollution Under Control (PUC)" },
  { key: "goods_carriage_permit", label: "Goods Carriage Permit" },
  { key: "national_permit", label: "National Permit" },
  { key: "national_permit_auth", label: "National Permit Authorisation" },
  { key: "road_tax", label: "Road Tax" },
  { key: "state_border_tax", label: "State Tax / Border Tax (where applicable)" },
  { key: "hazardous_goods_permit", label: "Hazardous Goods Permit / Approval (where applicable)" },
  { key: "modification_approval", label: "Vehicle Modification Approval (where applicable)" },
  { key: "alteration_approval", label: "Vehicle Alteration Approval" },
  { key: "speed_governor", label: "Speed Governor / Speed Limiting Device Compliance" },
  { key: "vltd", label: "Vehicle Location Tracking Device (VLTD) Compliance" },
  { key: "emergency_button", label: "Emergency Button Compliance" },
  { key: "hsrp", label: "HSRP Compliance" }
];

const COMPLIANCE_KEYS = new Set(COMPLIANCE_ITEMS.map(x => x.key));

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
    throw Object.assign(new Error(`${label} must be a whole number between ${min} and ${max}.`), {
      statusCode: 400,
      field: label
    });
  }
  return n;
}

function optNum(v, label, min, max) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw Object.assign(new Error(`${label} must be a valid number between ${min} and ${max}.`), {
      statusCode: 400,
      field: label
    });
  }
  return Number(n.toFixed(3));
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
    throw Object.assign(new Error(`${label} must be a valid date (YYYY-MM-DD).`), {
      statusCode: 400,
      field: label
    });
  }
  const dt = new Date(s + "T00:00:00Z");
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) {
    throw Object.assign(new Error(`${label} is not a valid calendar date.`), {
      statusCode: 400,
      field: label
    });
  }
  return s;
}

async function ensureSchema(pool) {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const client = await pool.connect();
    let locked = false;
    try {
      await client.query("SELECT pg_advisory_lock(8801001)");
      locked = true;

      // 1. Reusable dropdown table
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
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_dropdowns_val
        ON public.erp_vehicle_dropdowns (company_id, option_type, LOWER(option_value));
      `);

      // 2. Form 01 (Tab 1): Physical Basic Identity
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
      // Safe upgrades if table existed before this turn
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS fuel_type VARCHAR(80);`);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS emission_norm VARCHAR(80);`);
      await client.query(`ALTER TABLE public.erp_vehicles ADD COLUMN IF NOT EXISTS gps_installed BOOLEAN;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_code ON public.erp_vehicles (company_id, vehicle_code);`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_engine_active ON public.erp_vehicles (company_id, UPPER(engine_no)) WHERE is_active = TRUE;`);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_chassis_active ON public.erp_vehicles (company_id, UPPER(chassis_no)) WHERE is_active = TRUE;`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_erp_vehicles_company_active ON public.erp_vehicles (company_id, is_active, vehicle_id DESC);`);

      // 3. Form 01 (Tab 2): Body Details (linked by vehicle_id)
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_body (
          body_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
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
          goods_classification VARCHAR(80),
          hazmat_types JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_body_veh ON public.erp_vehicle_body (company_id, vehicle_id);`);

      // 4. Form 02: Compliance (independent table, linked by vehicle_id)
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

      // 5. Form 03: Maintenance (independent starter table, linked by vehicle_id)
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

      // 6. Form 04: Accounting (independent starter table, linked by vehicle_id)
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.erp_vehicle_accounting (
          accounting_id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          vehicle_id BIGINT NOT NULL,
          notes TEXT,
          updated_by BIGINT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicle_accounting_veh ON public.erp_vehicle_accounting (company_id, vehicle_id);`);
    } catch (err) {
      schemaPromise = null;
      throw err;
    } finally {
      if (locked) {
        await client.query("SELECT pg_advisory_unlock(8801001)").catch(() => {});
      }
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

async function fetchVehicles(pool, cid, q = "") {
  const term = cleanStr(q, 100);
  const r = await pool.query(
    `SELECT v.vehicle_id, v.vehicle_code, v.is_owned, v.engine_no, v.chassis_no,
            v.manufacturing_year, v.manufacturer, v.variant_model,
            v.axles, v.num_wheels, v.num_tyres, v.vehicle_class,
            v.fuel_type, v.emission_norm, v.gps_installed,
            v.po_no, to_char(v.po_date, 'YYYY-MM-DD') AS po_date,
            v.agreement_type, v.agreement_no, to_char(v.agreement_date, 'YYYY-MM-DD') AS agreement_date,
            v.created_at, v.updated_at,
            b.body_type,
            c.reg_no, c.is_registered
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
         COALESCE(v.po_no, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.agreement_no, '') ILIKE '%' || $2 || '%' OR
         COALESCE(v.agreement_type, '') ILIKE '%' || $2 || '%' OR
         COALESCE(c.reg_no, '') ILIKE '%' || $2 || '%'
       )
     ORDER BY v.vehicle_id DESC
     LIMIT 500`,
    [cid, term]
  );
  return r.rows;
}

function validateVehiclePayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid request data."), { statusCode: 400 });
  }
  if (typeof body.is_owned !== "boolean") {
    throw Object.assign(new Error("Please select YES or NO for 'Kya yeh vehicle humara hai?'."), {
      statusCode: 400,
      field: "is_owned"
    });
  }
  const engine_no = cleanStr(body.engine_no, 100).toUpperCase();
  if (!engine_no) {
    throw Object.assign(new Error("Engine Number is required."), { statusCode: 400, field: "engine_no" });
  }
  const chassis_no = cleanStr(body.chassis_no, 100).toUpperCase();
  if (!chassis_no) {
    throw Object.assign(new Error("Chassis Number is required."), { statusCode: 400, field: "chassis_no" });
  }
  const manufacturing_year = optInt(body.manufacturing_year, "Manufacturing Year", 1950, 2035);
  const manufacturer = optStr(body.manufacturer, 120);
  const variant_model = optStr(body.variant_model, 120);
  const axles = optInt(body.axles, "Axles", 1, 20);
  const num_wheels = optInt(body.num_wheels, "No. of Wheels", 2, 60);
  const num_tyres = optInt(body.num_tyres, "No. of Tyres", 2, 80);
  const vehicle_class = optStr(body.vehicle_class, 120);
  const fuel_type = optStr(body.fuel_type, 80);
  const emission_norm = optStr(body.emission_norm, 80);
  const gps_installed = optBool(body.gps_installed);

  let po_no = null;
  let po_date = null;
  let agreement_type = null;
  let agreement_no = null;
  let agreement_date = null;

  if (body.is_owned) {
    po_no = optStr(body.po_no, 100);
    po_date = optDate(body.po_date, "Purchase Order Date");
  } else {
    agreement_type = optStr(body.agreement_type, 120);
    agreement_no = optStr(body.agreement_no, 100);
    agreement_date = optDate(body.agreement_date, "Agreement Date");
  }

  return {
    is_owned: body.is_owned,
    engine_no,
    chassis_no,
    manufacturing_year,
    manufacturer,
    variant_model,
    axles,
    num_wheels,
    num_tyres,
    vehicle_class,
    fuel_type,
    emission_norm,
    gps_installed,
    po_no,
    po_date,
    agreement_type,
    agreement_no,
    agreement_date
  };
}

function validateBodyPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw Object.assign(new Error("Invalid body details data."), { statusCode: 400 });
  }
  const hazmatRaw = Array.isArray(body.hazmat_types) ? body.hazmat_types : [];
  const hazmat_types = Array.from(new Set(
    hazmatRaw.map(x => cleanStr(x, 80)).filter(x => HAZMAT_TYPES.includes(x))
  ));
  return {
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
    goods_classification: optStr(body.goods_classification, 80),
    hazmat_types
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
    const statusRaw = cleanStr(raw.status, 10).toUpperCase();
    const status = (statusRaw === "YES" || statusRaw === "NO" || statusRaw === "NA") ? statusRaw : "";
    items[def.key] = {
      status,
      ref_no: cleanStr(raw.ref_no, 100),
      from_date: optDate(raw.from_date, `${def.label} From Date`) || "",
      valid_upto: optDate(raw.valid_upto, `${def.label} Valid Upto`) || "",
      option_type: def.hasType ? cleanStr(raw.option_type, 80) : "",
      remarks: cleanStr(raw.remarks, 250)
    };
  }
  const has_insurance = optBool(body.has_insurance) ?? (items.insurance.status === "YES" ? true : items.insurance.status === "NO" ? false : null);
  const insurance_type = optStr(body.insurance_type || items.insurance.option_type, 80);
  if (has_insurance === true && insurance_type) items.insurance.option_type = insurance_type;

  return {
    is_registered,
    reg_no: is_registered ? optStr(String(body.reg_no || "").toUpperCase(), 60) : null,
    reg_date: is_registered ? optDate(body.reg_date, "Registration Date") : null,
    owner_name: is_registered ? optStr(body.owner_name, 160) : null,
    rto_authority: is_registered ? optStr(body.rto_authority, 160) : null,
    has_hypothecation: is_registered ? optBool(body.has_hypothecation) : null,
    has_insurance,
    insurance_type: has_insurance ? insurance_type : null,
    items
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
     FROM public.erp_vehicles
     WHERE company_id = $1`,
    [cid]
  );
  const next = Number(r.rows[0]?.max_num || 0) + 1;
  return "VHC-" + String(next).padStart(4, "0");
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

    // GET /api/vhc-basic/init
    if (req.method === "GET" && urlPath === "/api/vhc-basic/init") {
      const [vehicles, options] = await Promise.all([
        fetchVehicles(pool, cid, ""),
        fetchGroupedOptions(pool, cid)
      ]);
      return sendJson(res, 200, {
        success: true,
        vehicles,
        options,
        meta: { goodsClasses: GOODS_CLASSES, hazmatTypes: HAZMAT_TYPES, complianceItems: COMPLIANCE_ITEMS }
      });
    }

    // GET /api/vhc-basic/vehicles?q=
    if (req.method === "GET" && urlPath === "/api/vhc-basic/vehicles") {
      const q = new URL(req.url, "http://localhost").searchParams.get("q") || "";
      const vehicles = await fetchVehicles(pool, cid, q);
      return sendJson(res, 200, { success: true, vehicles });
    }

    // POST /api/vhc-basic/options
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

    // POST /api/vhc-basic/vehicles (Form 01 Tab 1: create basic physical record)
    if (req.method === "POST" && urlPath === "/api/vhc-basic/vehicles") {
      const body = await readBody(req);
      const data = validateVehiclePayload(body);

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
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8,
             $9, $10, $11, $12,
             $13, $14, $15,
             $16, $17, $18, $19, $20,
             $21, $21
           )
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     fuel_type, emission_norm, gps_installed,
                     po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleCode, data.is_owned, data.engine_no, data.chassis_no,
            data.manufacturing_year, data.manufacturer, data.variant_model,
            data.axles, data.num_wheels, data.num_tyres, data.vehicle_class,
            data.fuel_type, data.emission_norm, data.gps_installed,
            data.po_no, data.po_date, data.agreement_type, data.agreement_no, data.agreement_date,
            actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 201, { success: true, vehicle: ins.rows[0], options, message: `Vehicle ${vehicleCode} saved.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // PUT / DELETE /api/vhc-basic/vehicles/:id
    const idMatch = urlPath.match(/^\/api\/vhc-basic\/vehicles\/(\d+)$/);
    if (req.method === "PUT" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) return deny(res, 400, "INVALID VEHICLE ID");
      const body = await readBody(req);
      const data = validateVehiclePayload(body);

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
           SET is_owned = $3,
               engine_no = $4,
               chassis_no = $5,
               manufacturing_year = $6,
               manufacturer = $7,
               variant_model = $8,
               axles = $9,
               num_wheels = $10,
               num_tyres = $11,
               vehicle_class = $12,
               fuel_type = $13,
               emission_norm = $14,
               gps_installed = $15,
               po_no = $16,
               po_date = $17,
               agreement_type = $18,
               agreement_no = $19,
               agreement_date = $20,
               updated_by = $21,
               updated_at = NOW()
           WHERE company_id = $1 AND vehicle_id = $2 AND is_active = TRUE
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     fuel_type, emission_norm, gps_installed,
                     po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleId, data.is_owned, data.engine_no, data.chassis_no,
            data.manufacturing_year, data.manufacturer, data.variant_model,
            data.axles, data.num_wheels, data.num_tyres, data.vehicle_class,
            data.fuel_type, data.emission_norm, data.gps_installed,
            data.po_no, data.po_date, data.agreement_type, data.agreement_no, data.agreement_date,
            actor
          ]
        );
        if (!upd.rowCount) {
          await client.query("ROLLBACK");
          return deny(res, 404, "VEHICLE NOT FOUND");
        }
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
        `UPDATE public.erp_vehicles
         SET is_active = FALSE, updated_by = $3, updated_at = NOW()
         WHERE company_id = $1 AND vehicle_id = $2 AND is_active = TRUE
         RETURNING vehicle_code`,
        [cid, vehicleId, actor]
      );
      if (!del.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
      return sendJson(res, 200, { success: true, message: `Vehicle ${del.rows[0].vehicle_code} deleted.` });
    }

    // ---------------------------------------------------------
    // Form 01 (Tab 2): BODY DETAILS
    // ---------------------------------------------------------
    const bodyMatch = urlPath.match(/^\/api\/vhc-basic\/body\/(\d+)$/);
    if (bodyMatch && req.method === "GET") {
      const vehicleId = Number(bodyMatch[1]);
      const r = await pool.query(
        `SELECT body_id, vehicle_id, body_type, body_builder, body_ident_no, body_mfg_year,
                body_material, body_length, body_width, body_height, body_capacity,
                capacity_unit, goods_classification, hazmat_types, updated_at
         FROM public.erp_vehicle_body
         WHERE company_id = $1 AND vehicle_id = $2 LIMIT 1`,
        [cid, vehicleId]
      );
      return sendJson(res, 200, { success: true, body: r.rows[0] || null });
    }

    if (bodyMatch && req.method === "PUT") {
      const vehicleId = Number(bodyMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const b = await readBody(req);
      const data = validateBodyPayload(b);

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.body_type) await upsertDropdownOption(client, cid, "BODY_TYPE", data.body_type, null, actor);
        if (data.body_builder) await upsertDropdownOption(client, cid, "BODY_BUILDER", data.body_builder, null, actor);
        if (data.body_material) await upsertDropdownOption(client, cid, "BODY_MATERIAL", data.body_material, null, actor);
        if (data.capacity_unit) await upsertDropdownOption(client, cid, "CAPACITY_UNIT", data.capacity_unit, null, actor);

        const up = await client.query(
          `INSERT INTO public.erp_vehicle_body (
             company_id, vehicle_id, body_type, body_builder, body_ident_no, body_mfg_year,
             body_material, body_length, body_width, body_height, body_capacity,
             capacity_unit, goods_classification, hazmat_types, updated_by, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             body_type = EXCLUDED.body_type,
             body_builder = EXCLUDED.body_builder,
             body_ident_no = EXCLUDED.body_ident_no,
             body_mfg_year = EXCLUDED.body_mfg_year,
             body_material = EXCLUDED.body_material,
             body_length = EXCLUDED.body_length,
             body_width = EXCLUDED.body_width,
             body_height = EXCLUDED.body_height,
             body_capacity = EXCLUDED.body_capacity,
             capacity_unit = EXCLUDED.capacity_unit,
             goods_classification = EXCLUDED.goods_classification,
             hazmat_types = EXCLUDED.hazmat_types,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
           RETURNING body_id, vehicle_id, body_type, body_builder, body_ident_no, body_mfg_year,
                     body_material, body_length, body_width, body_height, body_capacity,
                     capacity_unit, goods_classification, hazmat_types, updated_at`,
          [
            cid, vehicleId, data.body_type, data.body_builder, data.body_ident_no, data.body_mfg_year,
            data.body_material, data.body_length, data.body_width, data.body_height, data.body_capacity,
            data.capacity_unit, data.goods_classification, JSON.stringify(data.hazmat_types), actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, body: up.rows[0], options, message: `Body details saved for ${vh.vehicle_code}.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // ---------------------------------------------------------
    // Form 02: COMPLIANCE
    // ---------------------------------------------------------
    if (req.method === "GET" && urlPath === "/api/vhc-basic/compliance-register") {
      const r = await pool.query(
        `SELECT v.vehicle_id, v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model,
                c.is_registered, c.reg_no, to_char(c.reg_date, 'YYYY-MM-DD') AS reg_date,
                c.owner_name, c.rto_authority, c.has_hypothecation, c.has_insurance, c.insurance_type,
                c.updated_at
         FROM public.erp_vehicle_compliance c
         JOIN public.erp_vehicles v ON v.company_id = c.company_id AND v.vehicle_id = c.vehicle_id AND v.is_active = TRUE
         WHERE c.company_id = $1
         ORDER BY c.updated_at DESC
         LIMIT 500`,
        [cid]
      );
      return sendJson(res, 200, { success: true, records: r.rows });
    }

    const compMatch = urlPath.match(/^\/api\/vhc-basic\/compliance\/(\d+)$/);
    if (compMatch && req.method === "GET") {
      const vehicleId = Number(compMatch[1]);
      const r = await pool.query(
        `SELECT compliance_id, vehicle_id, is_registered, reg_no, to_char(reg_date, 'YYYY-MM-DD') AS reg_date,
                owner_name, rto_authority, has_hypothecation, has_insurance, insurance_type, items, updated_at
         FROM public.erp_vehicle_compliance
         WHERE company_id = $1 AND vehicle_id = $2 LIMIT 1`,
        [cid, vehicleId]
      );
      return sendJson(res, 200, { success: true, compliance: r.rows[0] || null });
    }

    if (compMatch && req.method === "PUT") {
      const vehicleId = Number(compMatch[1]);
      const vh = await ensureVehicleExists(pool, cid, vehicleId);
      if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
      const b = await readBody(req);
      const data = validateCompliancePayload(b);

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
             is_registered = EXCLUDED.is_registered,
             reg_no = EXCLUDED.reg_no,
             reg_date = EXCLUDED.reg_date,
             owner_name = EXCLUDED.owner_name,
             rto_authority = EXCLUDED.rto_authority,
             has_hypothecation = EXCLUDED.has_hypothecation,
             has_insurance = EXCLUDED.has_insurance,
             insurance_type = EXCLUDED.insurance_type,
             items = EXCLUDED.items,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
           RETURNING compliance_id, vehicle_id, is_registered, reg_no, to_char(reg_date, 'YYYY-MM-DD') AS reg_date,
                     owner_name, rto_authority, has_hypothecation, has_insurance, insurance_type, items, updated_at`,
          [
            cid, vehicleId, data.is_registered, data.reg_no, data.reg_date, data.owner_name, data.rto_authority,
            data.has_hypothecation, data.has_insurance, data.insurance_type, JSON.stringify(data.items), actor
          ]
        );
        await client.query("COMMIT");
        const options = await fetchGroupedOptions(pool, cid);
        return sendJson(res, 200, { success: true, compliance: up.rows[0], options, message: `Compliance saved for ${vh.vehicle_code}.` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    // ---------------------------------------------------------
    // Form 03 & 04: MAINTENANCE / ACCOUNTING (clean independent starter tables)
    // ---------------------------------------------------------
    const noteMatch = urlPath.match(/^\/api\/vhc-basic\/(maintenance|accounting)\/(\d+)$/);
    if (noteMatch) {
      const kind = noteMatch[1];
      const table = kind === "maintenance" ? "erp_vehicle_maintenance" : "erp_vehicle_accounting";
      const label = kind === "maintenance" ? "Maintenance" : "Accounting";
      const vehicleId = Number(noteMatch[2]);

      if (req.method === "GET") {
        const r = await pool.query(
          `SELECT vehicle_id, notes, updated_at FROM public.${table} WHERE company_id = $1 AND vehicle_id = $2 LIMIT 1`,
          [cid, vehicleId]
        );
        return sendJson(res, 200, { success: true, record: r.rows[0] || null });
      }
      if (req.method === "PUT") {
        const vh = await ensureVehicleExists(pool, cid, vehicleId);
        if (!vh) return deny(res, 404, "VEHICLE NOT FOUND");
        const b = await readBody(req);
        const notes = optStr(b?.notes, 2000);
        const up = await pool.query(
          `INSERT INTO public.${table} (company_id, vehicle_id, notes, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (company_id, vehicle_id) DO UPDATE SET
             notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = NOW()
           RETURNING vehicle_id, notes, updated_at`,
          [cid, vehicleId, notes, actor]
        );
        return sendJson(res, 200, { success: true, record: up.rows[0], message: `${label} note saved for ${vh.vehicle_code}.` });
      }
    }

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    const status = err?.statusCode || (err?.code === "23505" ? 409 : 500);
    return deny(res, status, friendlyDbError(err));
  }
}

vhcBasicApi.ensureSchema = ensureSchema;
vhcBasicApi.seedCompanyDefaults = seedCompanyDefaults;
vhcBasicApi.validateVehiclePayload = validateVehiclePayload;
vhcBasicApi.validateBodyPayload = validateBodyPayload;
vhcBasicApi.validateCompliancePayload = validateCompliancePayload;
vhcBasicApi.COMPLIANCE_ITEMS = COMPLIANCE_ITEMS;
vhcBasicApi.GOODS_CLASSES = GOODS_CLASSES;
vhcBasicApi.HAZMAT_TYPES = HAZMAT_TYPES;
module.exports = vhcBasicApi;
