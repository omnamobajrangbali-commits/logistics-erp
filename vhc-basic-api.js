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
  ]
};

const ALLOWED_OPTION_TYPES = new Set([
  "MANUFACTURER",
  "MODEL",
  "AGREEMENT_TYPE",
  "VEHICLE_CLASS"
]);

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
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_code
        ON public.erp_vehicles (company_id, vehicle_code);
      `);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_engine_active
        ON public.erp_vehicles (company_id, UPPER(engine_no))
        WHERE is_active = TRUE;
      `);
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_erp_vehicles_chassis_active
        ON public.erp_vehicles (company_id, UPPER(chassis_no))
        WHERE is_active = TRUE;
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_erp_vehicles_company_active
        ON public.erp_vehicles (company_id, is_active, vehicle_id DESC);
      `);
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
  const grouped = {
    MANUFACTURER: [],
    MODEL: [],
    AGREEMENT_TYPE: [],
    VEHICLE_CLASS: []
  };
  for (const row of r.rows) {
    if (!grouped[row.option_type]) grouped[row.option_type] = [];
    grouped[row.option_type].push(row);
  }
  return grouped;
}

async function fetchVehicles(pool, cid, q = "") {
  const term = cleanStr(q, 100);
  const r = await pool.query(
    `SELECT vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
            manufacturing_year, manufacturer, variant_model,
            axles, num_wheels, num_tyres, vehicle_class,
            po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
            agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
            created_at, updated_at
     FROM public.erp_vehicles
     WHERE company_id = $1 AND is_active = TRUE
       AND (
         $2 = '' OR
         vehicle_code ILIKE '%' || $2 || '%' OR
         engine_no ILIKE '%' || $2 || '%' OR
         chassis_no ILIKE '%' || $2 || '%' OR
         COALESCE(manufacturer, '') ILIKE '%' || $2 || '%' OR
         COALESCE(variant_model, '') ILIKE '%' || $2 || '%' OR
         COALESCE(vehicle_class, '') ILIKE '%' || $2 || '%' OR
         COALESCE(po_no, '') ILIKE '%' || $2 || '%' OR
         COALESCE(agreement_no, '') ILIKE '%' || $2 || '%' OR
         COALESCE(agreement_type, '') ILIKE '%' || $2 || '%'
       )
     ORDER BY vehicle_id DESC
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
    po_no,
    po_date,
    agreement_type,
    agreement_no,
    agreement_date
  };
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

    // GET /api/vhc-basic/init (single fast call for form dropdowns + register)
    if (req.method === "GET" && urlPath === "/api/vhc-basic/init") {
      const [vehicles, options] = await Promise.all([
        fetchVehicles(pool, cid, ""),
        fetchGroupedOptions(pool, cid)
      ]);
      return sendJson(res, 200, { success: true, vehicles, options });
    }

    // GET /api/vhc-basic/vehicles?q=
    if (req.method === "GET" && urlPath === "/api/vhc-basic/vehicles") {
      const q = new URL(req.url, "http://localhost").searchParams.get("q") || "";
      const vehicles = await fetchVehicles(pool, cid, q);
      return sendJson(res, 200, { success: true, vehicles });
    }

    // POST /api/vhc-basic/options (add custom reusable dropdown option)
    if (req.method === "POST" && urlPath === "/api/vhc-basic/options") {
      const body = await readBody(req);
      const type = cleanStr(body?.option_type, 40).toUpperCase();
      const val = cleanStr(body?.option_value, 160);
      const parent = optStr(body?.parent_value, 160);
      if (!ALLOWED_OPTION_TYPES.has(type)) {
        return deny(res, 400, "INVALID DROPDOWN TYPE");
      }
      if (!val) {
        return deny(res, 400, "PLEASE ENTER A VALUE TO ADD");
      }
      const option = await upsertDropdownOption(pool, cid, type, val, parent, actor);
      const options = await fetchGroupedOptions(pool, cid);
      return sendJson(res, 200, { success: true, option, options });
    }

    // POST /api/vhc-basic/vehicles (create)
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

        const vehicleCode = await generateVehicleCode(client, cid);
        const ins = await client.query(
          `INSERT INTO public.erp_vehicles (
             company_id, vehicle_code, is_owned, engine_no, chassis_no,
             manufacturing_year, manufacturer, variant_model,
             axles, num_wheels, num_tyres, vehicle_class,
             po_no, po_date, agreement_type, agreement_no, agreement_date,
             created_by, updated_by
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8,
             $9, $10, $11, $12,
             $13, $14, $15, $16, $17,
             $18, $18
           )
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleCode, data.is_owned, data.engine_no, data.chassis_no,
            data.manufacturing_year, data.manufacturer, data.variant_model,
            data.axles, data.num_wheels, data.num_tyres, data.vehicle_class,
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

    // PUT /api/vhc-basic/vehicles/:id (update)
    const idMatch = urlPath.match(/^\/api\/vhc-basic\/vehicles\/(\d+)$/);
    if (req.method === "PUT" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) {
        return deny(res, 400, "INVALID VEHICLE ID");
      }
      const body = await readBody(req);
      const data = validateVehiclePayload(body);

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (data.manufacturer) await upsertDropdownOption(client, cid, "MANUFACTURER", data.manufacturer, null, actor);
        if (data.variant_model) await upsertDropdownOption(client, cid, "MODEL", data.variant_model, data.manufacturer, actor);
        if (data.agreement_type) await upsertDropdownOption(client, cid, "AGREEMENT_TYPE", data.agreement_type, null, actor);
        if (data.vehicle_class) await upsertDropdownOption(client, cid, "VEHICLE_CLASS", data.vehicle_class, null, actor);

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
               po_no = $13,
               po_date = $14,
               agreement_type = $15,
               agreement_no = $16,
               agreement_date = $17,
               updated_by = $18,
               updated_at = NOW()
           WHERE company_id = $1 AND vehicle_id = $2 AND is_active = TRUE
           RETURNING vehicle_id, vehicle_code, is_owned, engine_no, chassis_no,
                     manufacturing_year, manufacturer, variant_model,
                     axles, num_wheels, num_tyres, vehicle_class,
                     po_no, to_char(po_date, 'YYYY-MM-DD') AS po_date,
                     agreement_type, agreement_no, to_char(agreement_date, 'YYYY-MM-DD') AS agreement_date,
                     created_at, updated_at`,
          [
            cid, vehicleId, data.is_owned, data.engine_no, data.chassis_no,
            data.manufacturing_year, data.manufacturer, data.variant_model,
            data.axles, data.num_wheels, data.num_tyres, data.vehicle_class,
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

    // DELETE /api/vhc-basic/vehicles/:id (soft delete)
    if (req.method === "DELETE" && idMatch) {
      const vehicleId = Number(idMatch[1]);
      if (!Number.isSafeInteger(vehicleId) || vehicleId < 1) {
        return deny(res, 400, "INVALID VEHICLE ID");
      }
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

    return deny(res, 404, "VEHICLE MASTER ENDPOINT NOT FOUND");
  } catch (err) {
    const status = err?.statusCode || (err?.code === "23505" ? 409 : 500);
    return deny(res, status, friendlyDbError(err));
  }
}

vhcBasicApi.ensureSchema = ensureSchema;
vhcBasicApi.seedCompanyDefaults = seedCompanyDefaults;
vhcBasicApi.validateVehiclePayload = validateVehiclePayload;
module.exports = vhcBasicApi;
