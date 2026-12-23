"use strict";
const crypto = require("node:crypto");
const { registerResource } = require("./security-registry");
const securityEngine = require("./security-engine");
const { buildTemplateWorkbook, parseAndValidateExcel, buildExportWorkbook, calcRect } = require("./vhc002-excel");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VHC002_RESOURCE = "MST_VEHICLE_CONFIG";
const FT_PER_M = 3.280839895013123;
const M_PER_FT = 0.3048;
const M_PER_IN = 0.0254;
const CFT_PER_CBM = 35.31466672148859;

const REF_TYPES = [
  "BODY_TYPE",
  "BODY_MANUFACTURER",
  "BODY_CONSTRUCTION_TYPE",
  "BODY_MATERIAL",
  "LOADING_ARRANGEMENT",
  "UNLOADING_ARRANGEMENT",
  "DOOR_CONFIGURATION",
  "HAZARD_CLASS",
  "HAZMAT_GOODS",
  "REGISTRATION_STATE",
  "RTO"
];

const SEED_REFS = {
  BODY_TYPE: ["Open Body", "Closed Body", "Container", "Tipper", "Tanker", "Trailer", "Flatbed", "Refrigerated Body", "Special Purpose Body", "Other"],
  BODY_CONSTRUCTION_TYPE: ["Fixed", "Detachable", "Demountable", "Insulated", "Refrigerated", "Tank Construction", "Other"],
  BODY_MATERIAL: ["Steel", "Aluminium", "Stainless Steel", "Composite", "Other"],
  LOADING_ARRANGEMENT: ["Rear", "Side", "Top", "Front", "Multiple", "Other"],
  UNLOADING_ARRANGEMENT: ["Manual", "Hydraulic Tipping", "Rear Discharge", "Side Discharge", "Bottom Discharge", "Gravity Discharge", "Other"],
  DOOR_CONFIGURATION: ["Single Rear Door", "Double Rear Door", "Side Door", "Sliding Door", "Shutter", "Multiple Doors", "Other"],
  HAZARD_CLASS: ["Class 1 · Explosives", "Class 2 · Gases", "Class 3 · Flammable Liquids", "Class 4 · Flammable Solids", "Class 5 · Oxidizing Substances", "Class 6 · Toxic & Infectious", "Class 7 · Radioactive", "Class 8 · Corrosives", "Class 9 · Miscellaneous"]
};

const DOC_CATEGORIES = ["REGISTRATION", "ACQUISITION", "BODY_CERTIFICATE", "HAZMAT", "INSPECTION_PHOTO", "INSPECTION_DOC", "OTHER"];
const COPY_TYPES = ["ORIGINAL", "DUPLICATE", "CERTIFIED_COPY", "ATTESTED_COPY", "SCANNED_COPY"];

const VHC002_ACTIONS = [
  { code: "VIEW", name: "View Vehicle Configuration", order: 1 },
  { code: "ENTRY", name: "Add Registration/Acquisition/Body/Inspection", order: 2 },
  { code: "EDIT", name: "Edit Vehicle Configuration", order: 3 },
  { code: "UPLOAD_DOC", name: "Upload Vehicle Documents", order: 4 },
  { code: "VERIFY", name: "Verify Documents / Hazmat", order: 5 },
  { code: "APPROVE", name: "Final Approve / Reject VHC-002", order: 6 },
  { code: "MANAGE_MASTERS", name: "Add Body / Hazmat Reference Values", order: 7 },
  { code: "TEMPLATE_DOWNLOAD", name: "Download VHC-002 Excel Template", order: 8 },
  { code: "IMPORT_EXCEL", name: "Bulk Import VHC-002 via Excel", order: 9 },
  { code: "EXPORT_EXCEL", name: "Export VHC-002 Register to Excel", order: 10 }
];

const clean = (v, n = 180) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const optUuid = v => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!UUID_RE.test(s)) throw Object.assign(new Error("Invalid reference ID."), { statusCode: 400 });
  return s;
};
const reqUuid = v => {
  const s = String(v ?? "").trim();
  if (!UUID_RE.test(s)) throw Object.assign(new Error("Please select a valid Vehicle Core ID from GEN-001."), { statusCode: 400 });
  return s;
};
const optNum = v => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0) throw Object.assign(new Error("Numeric measurements must be zero or positive."), { statusCode: 400 });
  return n;
};
const optDate = v => {
  const s = String(v ?? "").trim().slice(0, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw Object.assign(new Error("Date must be in YYYY-MM-DD format."), { statusCode: 400 });
  return s;
};
const round3 = n => Number((Number(n) || 0).toFixed(3));

// =====================================================================
// AUTHORITATIVE VOLUME CALCULATION (Server-side only — never manual!)
// =====================================================================
function toFeetAndMetre(value, unit) {
  const n = Number(value) || 0;
  if (n <= 0) return { ft: 0, m: 0 };
  const u = String(unit || "Feet").toLowerCase();
  if (u === "inch" || u === "inches" || u === "in") {
    return { ft: n / 12, m: n * M_PER_IN };
  }
  if (u === "metre" || u === "meter" || u === "m") {
    return { ft: n * FT_PER_M, m: n };
  }
  return { ft: n, m: n * M_PER_FT };
}

function calcRectangularVolume(l, w, h, unit) {
  if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return { cft: 0, cbm: 0 };
  const lf = toFeetAndMetre(l, unit);
  const wf = toFeetAndMetre(w, unit);
  const hf = toFeetAndMetre(h, unit);
  return {
    cft: round3(lf.ft * wf.ft * hf.ft),
    cbm: round3(lf.m * wf.m * hf.m)
  };
}

function calcCompartmentVolume(comp) {
  const shape = String(comp.shape_type || "Rectangular");
  const unit = String(comp.dimension_unit || "Feet");
  const l = optNum(comp.length_val) || 0;
  const w = optNum(comp.width_val) || 0;
  const h = optNum(comp.height_val) || 0;
  const d = optNum(comp.diameter_val) || 0;
  const litres = optNum(comp.declared_litres) || 0;

  if (litres > 0 && (shape === "Tank" || shape === "Irregular")) {
    const cbm = litres / 1000;
    return { cft: round3(cbm * CFT_PER_CBM), cbm: round3(cbm) };
  }
  if (shape === "Cylindrical" && l > 0 && d > 0) {
    const lm = toFeetAndMetre(l, unit);
    const dm = toFeetAndMetre(d, unit);
    return {
      cft: round3(Math.PI * Math.pow(dm.ft / 2, 2) * lm.ft),
      cbm: round3(Math.PI * Math.pow(dm.m / 2, 2) * lm.m)
    };
  }
  if (shape === "Elliptical" && l > 0 && w > 0 && h > 0) {
    const lm = toFeetAndMetre(l, unit);
    const wm = toFeetAndMetre(w, unit);
    const hm = toFeetAndMetre(h, unit);
    return {
      cft: round3((Math.PI / 4) * wm.ft * hm.ft * lm.ft),
      cbm: round3((Math.PI / 4) * wm.m * hm.m * lm.m)
    };
  }
  return calcRectangularVolume(l, w, h, unit);
}

// =====================================================================
// SCHEMA & SECURITY BOOTSTRAP (Idempotent & Safe)
// =====================================================================
let schemaReady = false;
let schemaPromise = null;
async function ensureSchema(pool) {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const client = await pool.connect();
    let locked = false;
    try {
      await client.query("SELECT pg_advisory_lock(8802002)");
      locked = true;
      await client.query(`
        CREATE SEQUENCE IF NOT EXISTS public.mst_vhc002_body_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
        CREATE SEQUENCE IF NOT EXISTS public.mst_vhc002_insp_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
        ALTER TABLE public.mst_vehicle_documents ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
      `);
      await client.query(`
        DO $$
        DECLARE c RECORD;
        BEGIN
          FOR c IN
            SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.mst_vehicle_documents'::regclass
              AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%copy_type%'
              AND conname <> 'mst_vehicle_documents_copy_type_chk'
          LOOP
            EXECUTE format('ALTER TABLE public.mst_vehicle_documents DROP CONSTRAINT %I', c.conname);
          END LOOP;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.mst_vehicle_documents'::regclass
              AND conname = 'mst_vehicle_documents_copy_type_chk'
              AND pg_get_constraintdef(oid) ILIKE '%ATTESTED_COPY%'
          ) THEN
            ALTER TABLE public.mst_vehicle_documents DROP CONSTRAINT IF EXISTS mst_vehicle_documents_copy_type_chk;
            ALTER TABLE public.mst_vehicle_documents
              ADD CONSTRAINT mst_vehicle_documents_copy_type_chk
              CHECK (copy_type IN ('ORIGINAL','DUPLICATE','CERTIFIED_COPY','ATTESTED_COPY','SCANNED_COPY'));
          END IF;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
        END $$;
      `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.mst_vhc002_body_configs (
        body_config_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        body_config_code VARCHAR(24) NOT NULL UNIQUE
          DEFAULT ('BDY-' || LPAD(nextval('public.mst_vhc002_body_code_seq')::text, 4, '0')),
        company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
        revision_no INTEGER NOT NULL DEFAULT 1,
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        status VARCHAR(12) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
        body_type_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        body_manufacturer_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        body_model VARCHAR(120),
        body_serial_number VARCHAR(120),
        body_manufacturing_year INTEGER CHECK (body_manufacturing_year IS NULL OR body_manufacturing_year BETWEEN 1900 AND 2100),
        body_installation_date DATE,
        body_construction_type_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        body_material_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        body_certificate_number VARCHAR(120),
        certificate_issue_date DATE,
        certificate_issuing_authority VARCHAR(180),
        form_22a_reference VARCHAR(160),
        type_approval_reference VARCHAR(160),
        dimension_unit VARCHAR(12) NOT NULL DEFAULT 'Feet' CHECK (dimension_unit IN ('Feet','Inch','Metre')),
        capacity_mode VARCHAR(16) NOT NULL DEFAULT 'RECTANGULAR' CHECK (capacity_mode IN ('RECTANGULAR','COMPARTMENT')),
        internal_length NUMERIC(12,3),
        internal_width NUMERIC(12,3),
        internal_height NUMERIC(12,3),
        external_length NUMERIC(12,3),
        external_width NUMERIC(12,3),
        external_height NUMERIC(12,3),
        internal_capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
        internal_capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,
        loading_arrangement_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        unloading_arrangement_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        door_configuration_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        compartment_count INTEGER,
        hydraulic_system VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        refrigeration_system VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        temperature_control VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        special_body_equipment TEXT,
        body_configuration_remarks TEXT,
        hazmat_compatibility VARCHAR(25) NOT NULL DEFAULT 'No',
        un_number VARCHAR(24),
        un_proper_shipping_name VARCHAR(200),
        hazard_class_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        subsidiary_risk VARCHAR(120),
        packing_group VARCHAR(24),
        permitted_hazmat_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
        tank_material_lining VARCHAR(160),
        tank_design_reference VARCHAR(160),
        hazmat_approval_number VARCHAR(120),
        hazmat_issuing_authority VARCHAR(160),
        hazmat_certificate_validity DATE,
        hazmat_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        hazmat_remarks TEXT,
        change_reason TEXT,
        superseded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
        modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS mst_vhc002_body_current_uq
        ON public.mst_vhc002_body_configs (company_id, vehicle_id) WHERE is_current;
      CREATE INDEX IF NOT EXISTS mst_vhc002_body_vehicle_idx
        ON public.mst_vhc002_body_configs (company_id, vehicle_id, revision_no DESC);

      CREATE TABLE IF NOT EXISTS public.mst_vhc002_body_compartments (
        compartment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        body_config_id UUID NOT NULL REFERENCES public.mst_vhc002_body_configs(body_config_id) ON DELETE CASCADE,
        vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
        compartment_no INTEGER NOT NULL,
        compartment_label VARCHAR(80),
        shape_type VARCHAR(24) NOT NULL DEFAULT 'Rectangular',
        dimension_unit VARCHAR(12) NOT NULL DEFAULT 'Feet',
        length_val NUMERIC(12,3),
        width_val NUMERIC(12,3),
        height_val NUMERIC(12,3),
        diameter_val NUMERIC(12,3),
        declared_litres NUMERIC(14,2),
        capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
        capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,
        remarks TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS mst_vhc002_comp_body_idx
        ON public.mst_vhc002_body_compartments (company_id, body_config_id, compartment_no);

      CREATE TABLE IF NOT EXISTS public.mst_vhc002_inspections (
        inspection_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        inspection_code VARCHAR(24) NOT NULL UNIQUE
          DEFAULT ('INS-' || LPAD(nextval('public.mst_vhc002_insp_code_seq')::text, 4, '0')),
        company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
        body_config_id UUID REFERENCES public.mst_vhc002_body_configs(body_config_id) ON DELETE SET NULL,
        inspection_date DATE NOT NULL,
        inspection_location VARCHAR(180),
        inspector_name VARCHAR(160),
        inspector_employee_id VARCHAR(60),
        body_type_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
        body_manufacturer_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
        body_serial_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
        internal_dim_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
        external_dim_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
        body_mounting_compatibility VARCHAR(20) NOT NULL DEFAULT 'Pending',
        structural_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
        loading_mechanism_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
        unloading_mechanism_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
        door_locking_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
        hydraulic_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        refrigeration_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        compartment_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        hazmat_construction_verification VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
        measured_unit VARCHAR(12) NOT NULL DEFAULT 'Feet',
        measured_internal_length NUMERIC(12,3),
        measured_internal_width NUMERIC(12,3),
        measured_internal_height NUMERIC(12,3),
        measured_external_length NUMERIC(12,3),
        measured_external_width NUMERIC(12,3),
        measured_external_height NUMERIC(12,3),
        measured_capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
        measured_capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,
        inspection_result VARCHAR(16) NOT NULL DEFAULT 'Pending',
        inspection_remarks TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS mst_vhc002_insp_vehicle_idx
        ON public.mst_vhc002_inspections (company_id, vehicle_id, inspection_date DESC, created_at DESC);

      CREATE TABLE IF NOT EXISTS public.mst_vhc002_governance (
        governance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
        overall_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        physical_inspection_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        document_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        approval_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
        approved_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
        approved_at TIMESTAMPTZ,
        approval_remarks TEXT,
        record_status VARCHAR(12) NOT NULL DEFAULT 'Active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
        modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
        UNIQUE (company_id, vehicle_id)
      );
    `);
    try {
      await registerResource(pool, {
        moduleCode: "MST",
        moduleName: "Master Data",
        moduleOrder: 20,
        resourceCode: VHC002_RESOURCE,
        resourceName: "Vehicle Registration, Acquisition & Body Config (VHC-002)",
        resourceType: "FORM",
        resourceOrder: 31,
        actions: VHC002_ACTIONS,
        fields: []
      });
    } catch (_) {}
    schemaReady = true;
    } finally {
      if (locked) {
        try { await client.query("SELECT pg_advisory_unlock(8802002)"); } catch (_) {}
      }
      client.release();
    }
  })().catch(err => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}

const seededCompanies = new Set();
const seedPromises = new Map();
async function seedCompanyRefs(pool, cid, actor) {
  if (seededCompanies.has(cid)) return;
  if (seedPromises.has(cid)) return seedPromises.get(cid);
  const p = (async () => {
    const existingR = await pool.query(
      "SELECT DISTINCT option_type FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type = ANY($2::text[])",
      [cid, Object.keys(SEED_REFS)]
    );
    const present = new Set(existingR.rows.map(r => r.option_type));
    const missingTypes = Object.keys(SEED_REFS).filter(t => !present.has(t));
    if (missingTypes.length) {
      for (const type of missingTypes) {
        await Promise.all(SEED_REFS[type].map(val => ensureRefOption(pool, cid, type, val, actor).catch(() => {})));
      }
    }
    seededCompanies.add(cid);
  })().finally(() => { seedPromises.delete(cid); });
  seedPromises.set(cid, p);
  return p;
}

function makeCode(type, name, salt = "") {
  const p = String(type).slice(0, 3).toUpperCase();
  const s = String(name).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "VAL";
  const suf = salt ? "-" + salt : "";
  return (p + "-" + s.slice(0, Math.max(1, 24 - p.length - 1 - suf.length)) + suf).slice(0, 24);
}

async function ensureRefOption(db, cid, type, rawName, actor) {
  const name = clean(rawName, 120);
  if (!name) return null;
  const found = await db.query(
    "SELECT option_id, option_type, option_code, option_name, status FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND LOWER(BTRIM(option_name))=LOWER(BTRIM($3)) LIMIT 1",
    [cid, type, name]
  );
  if (found.rowCount) return found.rows[0];
  let code = makeCode(type, name);
  const clash = await db.query(
    "SELECT 1 FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_code=$3 LIMIT 1",
    [cid, type, code]
  );
  if (clash.rowCount) code = makeCode(type, name, crypto.randomBytes(2).toString("hex").toUpperCase());
  const ins = await db.query(
    "INSERT INTO public.mst_vehicle_reference_options(company_id, option_type, option_code, option_name, status, created_by, modified_by) VALUES($1,$2,$3,$4,'Active',$5,$5) RETURNING option_id, option_type, option_code, option_name, status",
    [cid, type, code, name, actor]
  );
  return ins.rows[0];
}

async function logAudit(db, cid, vid, field, oldVal, newVal, reason, actor) {
  await db.query(
    "INSERT INTO public.mst_vehicle_identity_audit(company_id, vehicle_id, field_name, old_value, new_value, change_reason, changed_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [cid, vid, clean(field, 80), String(oldVal ?? ""), String(newVal ?? ""), clean(reason, 500) || "VHC-002 Update", actor]
  );
}

async function syncGovernanceStatus(db, cid, vid, actor) {
  const [docRes, inspRes] = await Promise.all([
    db.query("SELECT verification_status FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]),
    db.query("SELECT inspection_result FROM public.mst_vhc002_inspections WHERE company_id=$1 AND vehicle_id=$2 ORDER BY inspection_date DESC, created_at DESC LIMIT 1", [cid, vid])
  ]);
  const docs = docRes.rows;
  let docStatus = "Pending";
  if (docs.some(d => d.verification_status === "REJECTED")) docStatus = "Rejected";
  else if (docs.length > 0 && docs.every(d => d.verification_status === "VERIFIED" || d.verification_status === "NOT_REQUIRED")) docStatus = "Verified";

  const inspStatus = inspRes.rows[0]?.inspection_result || "Pending";
  const overall = (docStatus === "Rejected" || inspStatus === "Fail")
    ? "Rejected"
    : (docStatus === "Verified" && inspStatus === "Pass") ? "Verified" : "Pending";

  await db.query(`
    INSERT INTO public.mst_vhc002_governance(company_id, vehicle_id, overall_verification_status, physical_inspection_status, document_verification_status, created_by, modified_by)
    VALUES($1,$2,$3,$4,$5,$6,$6)
    ON CONFLICT(company_id, vehicle_id) DO UPDATE SET
      overall_verification_status=EXCLUDED.overall_verification_status,
      physical_inspection_status=EXCLUDED.physical_inspection_status,
      document_verification_status=EXCLUDED.document_verification_status,
      modified_at=NOW(), modified_by=$6
  `, [cid, vid, overall, inspStatus, docStatus, actor]);
}

const rbacEnforcedCache = new Map();
async function isRbacEnforced(pool, cid) {
  if (process.env.ENFORCE_VHC002_RBAC === "true") return true;
  const cached = rbacEnforcedCache.get(cid);
  if (cached && cached.exp > Date.now()) return cached.val;
  try {
    const r = await pool.query(`
      SELECT (
        EXISTS (SELECT 1 FROM public.erp_user_permissions WHERE company_id=$1 AND resource_code=$2)
        OR EXISTS (SELECT 1 FROM public.erp_role_permissions WHERE company_id=$1 AND resource_code=$2)
      ) AS configured
    `, [cid, VHC002_RESOURCE]);
    const val = r.rows[0]?.configured === true;
    rbacEnforcedCache.set(cid, { val, exp: Date.now() + 60000 });
    return val;
  } catch (_) {
    return false;
  }
}

async function canAction(pool, user, cid, actionCode, enforcedOverride) {
  if (user?.is_super_admin === true) return true;
  const enforced = enforcedOverride !== undefined ? enforcedOverride : await isRbacEnforced(pool, cid);
  if (!enforced) return true;
  return securityEngine.checkPermission(pool, user.user_id, cid, VHC002_RESOURCE, actionCode);
}

async function resolveBodyRefId(client, cid, idVal, nameVal, type, actor) {
  const id = optUuid(idVal);
  if (id) {
    const check = await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 LIMIT 1", [cid, type, id]);
    if (!check.rowCount) throw Object.assign(new Error(`Selected ${type.replace(/_/g, " ").toLowerCase()} is invalid.`), { statusCode: 400 });
    return id;
  }
  if (clean(nameVal, 120)) {
    const row = await ensureRefOption(client, cid, type, nameVal, actor);
    return row?.option_id || null;
  }
  return null;
}

function dbMsg(e) {
  if (e?.code === "23505") {
    const c = String(e.constraint || "");
    if (c.includes("registration")) return "This Registration Number is already assigned to another vehicle.";
    if (c.includes("pg_type") || c.includes("pg_class") || c.includes("pg_constraint")) {
      return "VHC-002 schema initialization conflicted. Please retry once.";
    }
    return "A duplicate record already exists.";
  }
  if (e?.code === "23503") return "One of the selected reference IDs does not exist.";
  if (e?.code === "23514") return "One or more values are outside the allowed options.";
  return e?.message || "Database operation failed.";
}

// =====================================================================
// MAIN ROUTER
// =====================================================================
module.exports = async function vhc002Api({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
  try {
    const cid = Number(session?.companyId), actor = Number(user?.user_id);
    if (session?.mode !== "admin" || !Number.isSafeInteger(cid) || cid < 1 || !await hasCompanyAccess(user, cid)) {
      return deny(res, 403, "COMPANY ACCESS DENIED");
    }
    if (!Number.isSafeInteger(actor) || actor < 1) {
      return deny(res, 401, "VALID ERP USER SESSION REQUIRED");
    }

    await ensureSchema(pool);

    // -----------------------------------------------------------------
    // GET /api/vhc002/permissions
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/permissions" && req.method === "GET") {
      const enforced = await isRbacEnforced(pool, cid);
      const actions = {};
      if (user?.is_super_admin === true || !enforced) {
        for (const a of VHC002_ACTIONS) actions[a.code] = true;
      } else {
        const entries = await Promise.all(VHC002_ACTIONS.map(async a => [a.code, await canAction(pool, user, cid, a.code, enforced)]));
        for (const [k, v] of entries) actions[k] = v;
      }
      return sendJson(res, 200, { success: true, resource: VHC002_RESOURCE, enforced, actions });
    }

    // -----------------------------------------------------------------
    // GET / POST /api/vhc002/refs (DB-driven reference masters)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/refs" && req.method === "GET") {
      await seedCompanyRefs(pool, cid, actor);
      const sp = new URL(req.url, "http://localhost").searchParams;
      const type = clean(sp.get("type"), 40).toUpperCase();
      const q = clean(sp.get("q"), 100);
      if (!REF_TYPES.includes(type)) return deny(res, 400, "INVALID REFERENCE TYPE");
      const r = await pool.query(
        "SELECT option_id, option_type, option_code, option_name, status FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND status='Active' AND ($3='' OR option_name ILIKE '%'||$3||'%') ORDER BY option_name ASC LIMIT 250",
        [cid, type, q]
      );
      return sendJson(res, 200, { success: true, options: r.rows });
    }
    if (urlPath === "/api/vhc002/refs" && req.method === "POST") {
      if (!await canAction(pool, user, cid, "MANAGE_MASTERS")) return deny(res, 403, "ACCESS DENIED: CANNOT ADD REFERENCE VALUES");
      const b = await readBody(req);
      const type = clean(b.option_type, 40).toUpperCase();
      const name = clean(b.option_name, 120);
      if (!REF_TYPES.includes(type) || !name) return deny(res, 400, "VALID REFERENCE TYPE AND NAME REQUIRED");
      const row = await ensureRefOption(pool, cid, type, name, actor);
      return sendJson(res, 200, { success: true, option: row });
    }

    // -----------------------------------------------------------------
    // GET /api/vhc002/vehicles (Register & GEN-001 Dropdown)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/vehicles" && req.method === "GET") {
      if (!await canAction(pool, user, cid, "VIEW")) return deny(res, 403, "ACCESS DENIED");
      const r = await pool.query(`
        SELECT
          v.vehicle_id, v.vehicle_code, v.chassis_no, v.engine_no, v.model_name, v.manufacturing_year, v.status AS gen001_status,
          m.manufacturer_name, cat.option_name AS original_vehicle_category_name,
          reg.registration_number AS current_registration_no, reg.registration_state AS current_registration_state,
          own.owner_name AS current_owner_name,
          b.body_config_id, b.body_config_code, b.revision_no, b.internal_capacity_cft, b.internal_capacity_cbm,
          b.capacity_mode, b.hazmat_compatibility, b.hazmat_verification_status,
          bt.option_name AS body_type_name,
          g.overall_verification_status, g.physical_inspection_status, g.document_verification_status,
          g.approval_status, g.record_status,
          (SELECT COUNT(*)::int FROM public.mst_vehicle_documents d WHERE d.company_id=v.company_id AND d.vehicle_id=v.vehicle_id) AS doc_total,
          (SELECT COUNT(*)::int FROM public.mst_vehicle_documents d WHERE d.company_id=v.company_id AND d.vehicle_id=v.vehicle_id AND d.verification_status='VERIFIED') AS doc_verified
        FROM public.mst_vehicles v
        JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
        LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id
        LEFT JOIN public.mst_vehicle_registrations reg ON reg.company_id=v.company_id AND reg.vehicle_id=v.vehicle_id AND reg.is_current=TRUE AND reg.registration_type='PERMANENT'
        LEFT JOIN public.mst_vehicle_ownership_history own ON own.company_id=v.company_id AND own.vehicle_id=v.vehicle_id AND own.is_current=TRUE
        LEFT JOIN public.mst_vhc002_body_configs b ON b.company_id=v.company_id AND b.vehicle_id=v.vehicle_id AND b.is_current=TRUE
        LEFT JOIN public.mst_vehicle_reference_options bt ON bt.company_id=v.company_id AND bt.option_id=b.body_type_id
        LEFT JOIN public.mst_vhc002_governance g ON g.company_id=v.company_id AND g.vehicle_id=v.vehicle_id
        WHERE v.company_id=$1
        ORDER BY v.vehicle_code ASC
      `, [cid]);
      return sendJson(res, 200, { success: true, vehicles: r.rows });
    }

    // -----------------------------------------------------------------
    // GET /api/vhc002/excel-template (Protected header + live dropdowns)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/excel-template" && req.method === "GET") {
      if (!await canAction(pool, user, cid, "TEMPLATE_DOWNLOAD")) return deny(res, 403, "ACCESS DENIED: TEMPLATE DOWNLOAD NOT PERMITTED");
      await seedCompanyRefs(pool, cid, actor);
      const [vehR, refR] = await Promise.all([
        pool.query("SELECT vehicle_code FROM public.mst_vehicles WHERE company_id=$1 ORDER BY vehicle_code ASC", [cid]),
        pool.query("SELECT option_type, option_name FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type = ANY($2::text[]) AND status='Active' ORDER BY option_name ASC", [cid, REF_TYPES])
      ]);
      const refOptionsByType = {};
      for (const row of refR.rows) {
        if (!refOptionsByType[row.option_type]) refOptionsByType[row.option_type] = [];
        refOptionsByType[row.option_type].push(row.option_name);
      }
      const base64 = await buildTemplateWorkbook({
        vehicleCodes: vehR.rows.map(r => r.vehicle_code),
        refOptionsByType,
        protectKey: process.env.VEHICLE_EXCEL_PROTECT_KEY || ""
      });
      return sendJson(res, 200, {
        success: true,
        filename: `VHC-002_Template_${new Date().toISOString().slice(0, 10)}.xlsx`,
        file_base64: base64
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/excel-preview (Step 1: ZERO DB writes!)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/excel-preview" && req.method === "POST") {
      if (!await canAction(pool, user, cid, "IMPORT_EXCEL")) return deny(res, 403, "ACCESS DENIED: EXCEL IMPORT NOT PERMITTED");
      await seedCompanyRefs(pool, cid, actor);
      const b = await readBody(req, 12 * 1024 * 1024);
      const [vehR, refR] = await Promise.all([
        pool.query("SELECT v.vehicle_id, v.vehicle_code, v.model_name, m.manufacturer_name FROM public.mst_vehicles v JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id WHERE v.company_id=$1", [cid]),
        pool.query("SELECT option_type, option_name FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type = ANY($2::text[]) AND status='Active'", [cid, REF_TYPES])
      ]);
      const existingVehicleMap = new Map(vehR.rows.map(r => [String(r.vehicle_code || "").toUpperCase(), r]));
      const existingRefSets = {};
      for (const row of refR.rows) {
        if (!existingRefSets[row.option_type]) existingRefSets[row.option_type] = new Set();
        existingRefSets[row.option_type].add(String(row.option_name || "").trim().toLowerCase());
      }
      const analysis = await parseAndValidateExcel({ base64: b.file_base64, existingVehicleMap, existingRefSets });
      return sendJson(res, 200, { success: true, analysis });
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/excel-import (Step 2: Explicit commit button!)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/excel-import" && req.method === "POST") {
      if (!await canAction(pool, user, cid, "IMPORT_EXCEL")) return deny(res, 403, "ACCESS DENIED: EXCEL IMPORT NOT PERMITTED");
      await seedCompanyRefs(pool, cid, actor);
      const b = await readBody(req, 12 * 1024 * 1024);
      const selectedSet = Array.isArray(b.selected_rows) && b.selected_rows.length ? new Set(b.selected_rows.map(Number)) : null;
      const bodySaveMode = b.body_save_mode === "update_current" ? "update_current" : "new_revision";

      const [vehR, refR] = await Promise.all([
        pool.query("SELECT v.vehicle_id, v.vehicle_code, v.model_name, m.manufacturer_name FROM public.mst_vehicles v JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id WHERE v.company_id=$1", [cid]),
        pool.query("SELECT option_type, option_name FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type = ANY($2::text[]) AND status='Active'", [cid, REF_TYPES])
      ]);
      const existingVehicleMap = new Map(vehR.rows.map(r => [String(r.vehicle_code || "").toUpperCase(), r]));
      const existingRefSets = {};
      for (const row of refR.rows) {
        if (!existingRefSets[row.option_type]) existingRefSets[row.option_type] = new Set();
        existingRefSets[row.option_type].add(String(row.option_name || "").trim().toLowerCase());
      }
      const analysis = await parseAndValidateExcel({ base64: b.file_base64, existingVehicleMap, existingRefSets });
      if (analysis.missing_required_headers.length) {
        return deny(res, 400, `Missing required column(s): ${analysis.missing_required_headers.join(", ")}`);
      }

      const toImport = analysis.rows.filter(r => r.status === "READY" && (!selectedSet || selectedSet.has(r.row)));
      if (!toImport.length) return deny(res, 400, "No valid selected rows to import.");

      const results = [];
      let imported = 0;
      const errors = [];

      for (const item of toImport) {
        const d = item.data;
        const vid = item.vehicle_id;
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const parts = [];

          // 01. Registration & Owner History
          if (item.hasReg) {
            const regNo = clean(d.registration_number, 40).toUpperCase();
            const ownerName = clean(d.registered_owner_name, 180);
            const regType = d.registration_type === "TEMPORARY" ? "TEMPORARY" : "PERMANENT";
            const regDate = optDate(d.registration_date);
            const auth = clean(d.registering_authority, 160) || null;
            const st = clean(d.registration_state, 100) || null;
            const rcNo = clean(d.rc_reference, 120) || null;
            if (st) await ensureRefOption(client, cid, "REGISTRATION_STATE", st, actor);
            if (auth) await ensureRefOption(client, cid, "RTO", auth, actor);
            await client.query("UPDATE public.mst_vehicle_registrations SET is_current=FALSE WHERE company_id=$1 AND vehicle_id=$2 AND registration_type=$3 AND is_current=TRUE", [cid, vid, regType]);
            await client.query("INSERT INTO public.mst_vehicle_registrations(company_id, vehicle_id, registration_type, registration_number, issue_date, registration_state, registering_authority, rc_reference, is_current, change_reason, created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE,'VHC-002 Excel Import',$9)",
              [cid, vid, regType, regNo, regDate, st, auth, rcNo, actor]
            );
            await client.query("UPDATE public.mst_vehicles SET registration_no=$3, registration_date=$4, registration_state=$5, registering_authority=$6, rc_reference=$7, modified_at=NOW(), modified_by=$8 WHERE company_id=$1 AND vehicle_id=$2",
              [cid, vid, regNo, regDate, st, auth, rcNo, actor]
            );
            const curOwner = await client.query("SELECT owner_name FROM public.mst_vehicle_ownership_history WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE LIMIT 1", [cid, vid]);
            if (!curOwner.rowCount || String(curOwner.rows[0].owner_name || "").toLowerCase() !== ownerName.toLowerCase()) {
              await client.query("UPDATE public.mst_vehicle_ownership_history SET is_current=FALSE, effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE", [cid, vid, regDate]);
              await client.query("INSERT INTO public.mst_vehicle_ownership_history(company_id, vehicle_id, owner_name, owner_type, effective_from, is_current, change_reason, created_by) VALUES($1,$2,$3,'REGISTERED',COALESCE($4::date,CURRENT_DATE),TRUE,'VHC-002 Excel Import',$5)",
                [cid, vid, ownerName, regDate, actor]
              );
            }
            await logAudit(client, cid, vid, "vhc002_excel_registration", "", `${regNo} / ${ownerName}`, "Imported via Excel", actor);
            parts.push("Reg");
          }

          // 02. Acquisition Document (ZERO monetary/GST columns!)
          if (item.hasAcq) {
            await client.query(`
              INSERT INTO public.mst_vehicle_acquisitions(
                company_id, vehicle_id, acquisition_type, acquisition_date,
                invoice_number, invoice_date, seller_supplier_name, seller_gstin,
                purchase_order_reference, remarks, created_by, modified_by
              ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
            `, [
              cid, vid, d.acquisition_type, optDate(d.acquisition_date),
              clean(d.invoice_number, 100) || null, optDate(d.invoice_date),
              clean(d.seller_supplier_name, 180) || null, clean(d.seller_gstin, 15).toUpperCase() || null,
              clean(d.purchase_order_reference, 100) || null, clean(d.acquisition_remarks, 2000) || null, actor
            ]);
            await logAudit(client, cid, vid, "vhc002_excel_acquisition", "", `${d.acquisition_type} · ${d.invoice_number || d.acquisition_date}`, "Imported via Excel", actor);
            parts.push("Acq");
          }

          // 03–06. Body Config, Auto CFT/CBM & Hazmat (NEVER auto-approved!)
          if (item.hasBody) {
            const bodyTypeId = await resolveBodyRefId(client, cid, null, d.body_type_name, "BODY_TYPE", actor);
            const bodyMfrId = await resolveBodyRefId(client, cid, null, d.body_manufacturer_name, "BODY_MANUFACTURER", actor);
            const bodyConstId = await resolveBodyRefId(client, cid, null, d.body_construction_type_name, "BODY_CONSTRUCTION_TYPE", actor);
            const bodyMatId = await resolveBodyRefId(client, cid, null, d.body_material_name, "BODY_MATERIAL", actor);
            const loadArrId = await resolveBodyRefId(client, cid, null, d.loading_arrangement_name, "LOADING_ARRANGEMENT", actor);
            const unloadArrId = await resolveBodyRefId(client, cid, null, d.unloading_arrangement_name, "UNLOADING_ARRANGEMENT", actor);
            const doorCfgId = await resolveBodyRefId(client, cid, null, d.door_configuration_name, "DOOR_CONFIGURATION", actor);
            const hazClassId = await resolveBodyRefId(client, cid, null, d.hazard_class_name, "HAZARD_CLASS", actor);
            const hazGoodsId = await resolveBodyRefId(client, cid, null, d.permitted_hazmat_name, "HAZMAT_GOODS", actor);

            const intL = optNum(d.internal_length), intW = optNum(d.internal_width), intH = optNum(d.internal_height);
            const extL = optNum(d.external_length), extW = optNum(d.external_width), extH = optNum(d.external_height);
            const vol = calcRect(intL, intW, intH, d.dimension_unit);
            const bodyYear = d.body_manufacturing_year ? Number(d.body_manufacturing_year) : null;
            const hydraulic = ["Yes", "No", "Not Applicable"].includes(d.hydraulic_system) ? d.hydraulic_system : "Not Applicable";
            const refrig = ["Yes", "No", "Not Applicable"].includes(d.refrigeration_system) ? d.refrigeration_system : "Not Applicable";
            const tempCtrl = ["Applicable", "Not Applicable"].includes(d.temperature_control) ? d.temperature_control : "Not Applicable";
            const hazCompat = ["No", "Yes", "Subject to Approval"].includes(d.hazmat_compatibility) ? d.hazmat_compatibility : "No";
            const reason = clean(d.change_reason, 500) || "VHC-002 Excel Import";

            const curRes = await client.query("SELECT body_config_id, body_config_code, revision_no FROM public.mst_vhc002_body_configs WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE FOR UPDATE", [cid, vid]);
            const cur = curRes.rows[0] || null;

            const payloadVals = [
              bodyTypeId, bodyMfrId, clean(d.body_model, 120) || null, clean(d.body_serial_number, 120) || null,
              bodyYear, optDate(d.body_installation_date), bodyConstId, bodyMatId,
              clean(d.body_certificate_number, 120) || null, optDate(d.certificate_issue_date),
              clean(d.certificate_issuing_authority, 180) || null, clean(d.form_22a_reference, 160) || null,
              clean(d.type_approval_reference, 160) || null, d.dimension_unit, "RECTANGULAR",
              intL, intW, intH, extL, extW, extH, vol.cft, vol.cbm,
              loadArrId, unloadArrId, doorCfgId,
              d.compartment_count ? Math.max(1, parseInt(d.compartment_count, 10) || 1) : null,
              hydraulic, refrig, tempCtrl,
              clean(d.special_body_equipment, 1500) || null, clean(d.body_configuration_remarks, 2000) || null,
              hazCompat, clean(d.un_number, 24) || null, clean(d.un_proper_shipping_name, 200) || null,
              hazClassId, clean(d.subsidiary_risk, 120) || null, clean(d.packing_group, 24) || null,
              hazGoodsId, clean(d.tank_material_lining, 160) || null, clean(d.tank_design_reference, 160) || null,
              clean(d.hazmat_approval_number, 120) || null, clean(d.hazmat_issuing_authority, 160) || null,
              optDate(d.hazmat_certificate_validity), "Pending", clean(d.hazmat_remarks, 1500) || null,
              reason, actor
            ];

            let savedCode = "";
            if (cur && bodySaveMode === "update_current") {
              const upd = await client.query(`
                UPDATE public.mst_vhc002_body_configs SET
                  body_type_id=$3, body_manufacturer_id=$4, body_model=$5, body_serial_number=$6,
                  body_manufacturing_year=$7, body_installation_date=$8, body_construction_type_id=$9, body_material_id=$10,
                  body_certificate_number=$11, certificate_issue_date=$12, certificate_issuing_authority=$13,
                  form_22a_reference=$14, type_approval_reference=$15, dimension_unit=$16, capacity_mode=$17,
                  internal_length=$18, internal_width=$19, internal_height=$20, external_length=$21, external_width=$22, external_height=$23,
                  internal_capacity_cft=$24, internal_capacity_cbm=$25,
                  loading_arrangement_id=$26, unloading_arrangement_id=$27, door_configuration_id=$28,
                  compartment_count=$29, hydraulic_system=$30, refrigeration_system=$31, temperature_control=$32,
                  special_body_equipment=$33, body_configuration_remarks=$34,
                  hazmat_compatibility=$35, un_number=$36, un_proper_shipping_name=$37, hazard_class_id=$38,
                  subsidiary_risk=$39, packing_group=$40, permitted_hazmat_id=$41, tank_material_lining=$42,
                  tank_design_reference=$43, hazmat_approval_number=$44, hazmat_issuing_authority=$45,
                  hazmat_certificate_validity=$46, hazmat_verification_status=$47, hazmat_remarks=$48,
                  change_reason=$49, modified_at=NOW(), modified_by=$50
                WHERE company_id=$1 AND body_config_id=$2
                RETURNING body_config_code, revision_no
              `, [cid, cur.body_config_id, ...payloadVals]);
              savedCode = `${upd.rows[0].body_config_code} (v${upd.rows[0].revision_no})`;
            } else {
              const nextRev = cur ? (Number(cur.revision_no) || 1) + 1 : 1;
              if (cur) {
                await client.query("UPDATE public.mst_vhc002_body_configs SET is_current=FALSE, superseded_at=NOW(), modified_at=NOW(), modified_by=$3 WHERE company_id=$1 AND body_config_id=$2", [cid, cur.body_config_id, actor]);
              }
              const ins = await client.query(`
                INSERT INTO public.mst_vhc002_body_configs(
                  company_id, vehicle_id, revision_no, is_current, status,
                  body_type_id, body_manufacturer_id, body_model, body_serial_number,
                  body_manufacturing_year, body_installation_date, body_construction_type_id, body_material_id,
                  body_certificate_number, certificate_issue_date, certificate_issuing_authority,
                  form_22a_reference, type_approval_reference, dimension_unit, capacity_mode,
                  internal_length, internal_width, internal_height, external_length, external_width, external_height,
                  internal_capacity_cft, internal_capacity_cbm,
                  loading_arrangement_id, unloading_arrangement_id, door_configuration_id,
                  compartment_count, hydraulic_system, refrigeration_system, temperature_control,
                  special_body_equipment, body_configuration_remarks,
                  hazmat_compatibility, un_number, un_proper_shipping_name, hazard_class_id,
                  subsidiary_risk, packing_group, permitted_hazmat_id, tank_material_lining,
                  tank_design_reference, hazmat_approval_number, hazmat_issuing_authority,
                  hazmat_certificate_validity, hazmat_verification_status, hazmat_remarks,
                  change_reason, created_by, modified_by
                ) VALUES(
                  $1,$2,$3,TRUE,'Active',
                  $4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,
                  $27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48,$49,$50,$51,$51
                ) RETURNING body_config_code, revision_no
              `, [cid, vid, nextRev, ...payloadVals]);
              savedCode = `${ins.rows[0].body_config_code} (v${ins.rows[0].revision_no})`;
            }
            await logAudit(client, cid, vid, "vhc002_excel_body", cur ? `${cur.body_config_code} (v${cur.revision_no})` : "", `${savedCode} · ${vol.cft} CFT / ${vol.cbm} CBM`, reason, actor);
            parts.push(`Body ${vol.cft} CFT`);
          }

          await syncGovernanceStatus(client, cid, vid, actor);
          await client.query("COMMIT");
          imported++;
          results.push({ row: item.row, vehicle_code: d.vehicle_code, updated: parts.join(", ") });
        } catch (err) {
          try { await client.query("ROLLBACK"); } catch (_) {}
          errors.push({ row: item.row, vehicle_code: d.vehicle_code, message: dbMsg(err) });
        } finally {
          client.release();
        }
      }

      return sendJson(res, 200, {
        success: true,
        imported,
        failed: errors.length,
        results,
        errors,
        message: `Imported ${imported} row${imported === 1 ? "" : "s"}${errors.length ? ` (${errors.length} failed)` : ""}.`
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/excel-export (Download Register Excel)
    // -----------------------------------------------------------------
    if (urlPath === "/api/vhc002/excel-export" && req.method === "POST") {
      if (!await canAction(pool, user, cid, "EXPORT_EXCEL")) return deny(res, 403, "ACCESS DENIED: EXPORT NOT PERMITTED");
      const b = await readBody(req).catch(() => ({}));
      const ids = Array.isArray(b?.selected_ids) ? b.selected_ids.filter(x => UUID_RE.test(String(x || ""))) : [];
      const r = await pool.query(`
        SELECT
          v.vehicle_id, v.vehicle_code, v.chassis_no, v.engine_no, v.model_name,
          m.manufacturer_name, cat.option_name AS original_vehicle_category_name,
          reg.registration_number AS current_registration_no, reg.registration_state AS current_registration_state,
          own.owner_name AS current_owner_name,
          b.body_config_code, b.revision_no, b.internal_capacity_cft, b.internal_capacity_cbm,
          b.capacity_mode, b.hazmat_compatibility, b.hazmat_verification_status,
          bt.option_name AS body_type_name,
          g.physical_inspection_status, g.document_verification_status,
          g.approval_status, g.record_status,
          (SELECT COUNT(*)::int FROM public.mst_vehicle_documents d WHERE d.company_id=v.company_id AND d.vehicle_id=v.vehicle_id) AS doc_total,
          (SELECT COUNT(*)::int FROM public.mst_vehicle_documents d WHERE d.company_id=v.company_id AND d.vehicle_id=v.vehicle_id AND d.verification_status='VERIFIED') AS doc_verified
        FROM public.mst_vehicles v
        JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
        LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id
        LEFT JOIN public.mst_vehicle_registrations reg ON reg.company_id=v.company_id AND reg.vehicle_id=v.vehicle_id AND reg.is_current=TRUE AND reg.registration_type='PERMANENT'
        LEFT JOIN public.mst_vehicle_ownership_history own ON own.company_id=v.company_id AND own.vehicle_id=v.vehicle_id AND own.is_current=TRUE
        LEFT JOIN public.mst_vhc002_body_configs b ON b.company_id=v.company_id AND b.vehicle_id=v.vehicle_id AND b.is_current=TRUE
        LEFT JOIN public.mst_vehicle_reference_options bt ON bt.company_id=v.company_id AND bt.option_id=b.body_type_id
        LEFT JOIN public.mst_vhc002_governance g ON g.company_id=v.company_id AND g.vehicle_id=v.vehicle_id
        WHERE v.company_id=$1 ${ids.length ? "AND v.vehicle_id = ANY($2::uuid[])" : ""}
        ORDER BY v.vehicle_code ASC
      `, ids.length ? [cid, ids] : [cid]);
      const base64 = await buildExportWorkbook(r.rows);
      return sendJson(res, 200, {
        success: true,
        filename: `VHC-002_Register_${new Date().toISOString().slice(0, 10)}.xlsx`,
        file_base64: base64,
        count: r.rows.length
      });
    }

    // Match /api/vhc002/:vehicleId[/action]
    const match = urlPath.match(/^\/api\/vhc002\/([0-9a-f-]+)(?:\/(registration|acquisition|body|hazmat-verify|inspection|documents|approval|documents\/([0-9a-f-]+)\/file|documents\/([0-9a-f-]+)\/verify))?$/i);
    if (!match) return false;
    const vid = reqUuid(match[1]);
    const action = match[2] || "bundle";

    // Confirm GEN-001 vehicle exists inside company scope
    const vehCheck = await pool.query("SELECT vehicle_id, vehicle_code FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2", [cid, vid]);
    if (!vehCheck.rowCount) return deny(res, 404, "VEHICLE NOT FOUND IN GEN-001");
    const vehCode = vehCheck.rows[0].vehicle_code;

    // -----------------------------------------------------------------
    // GET /api/vhc002/:vehicleId (Complete bundle)
    // -----------------------------------------------------------------
    if (req.method === "GET" && action === "bundle") {
      if (!await canAction(pool, user, cid, "VIEW")) return deny(res, 403, "ACCESS DENIED");
      await seedCompanyRefs(pool, cid, actor);
      const [vehR, regR, ownR, acqR, bodyR, compR, inspR, docR, govR, audR] = await Promise.all([
        pool.query(`
          SELECT v.vehicle_id, v.vehicle_code, v.model_name, v.variant, v.chassis_no, v.engine_no, v.manufacturing_year, v.status,
                 m.manufacturer_name, cat.option_name AS original_vehicle_category_name,
                 vc.option_name AS original_vehicle_class_name, ft.option_name AS original_fuel_type_name
          FROM public.mst_vehicles v
          JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
          LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id
          LEFT JOIN public.mst_vehicle_reference_options vc ON vc.company_id=v.company_id AND vc.option_id=v.original_vehicle_class_id
          LEFT JOIN public.mst_vehicle_reference_options ft ON ft.company_id=v.company_id AND ft.option_id=v.original_fuel_type_id
          WHERE v.company_id=$1 AND v.vehicle_id=$2
        `, [cid, vid]),
        pool.query("SELECT r.*, u.full_name AS created_by_name FROM public.mst_vehicle_registrations r LEFT JOIN public.user_master u ON u.user_id=r.created_by WHERE r.company_id=$1 AND r.vehicle_id=$2 ORDER BY r.is_current DESC, r.created_at DESC", [cid, vid]),
        pool.query("SELECT o.*, u.full_name AS created_by_name FROM public.mst_vehicle_ownership_history o LEFT JOIN public.user_master u ON u.user_id=o.created_by WHERE o.company_id=$1 AND o.vehicle_id=$2 ORDER BY o.is_current DESC, o.effective_from DESC, o.created_at DESC", [cid, vid]),
        pool.query("SELECT acquisition_id, acquisition_type, acquisition_date, invoice_number, invoice_date, seller_supplier_name, seller_gstin, purchase_order_reference, remarks, created_at, created_by FROM public.mst_vehicle_acquisitions WHERE company_id=$1 AND vehicle_id=$2 ORDER BY acquisition_date DESC NULLS LAST, created_at DESC", [cid, vid]),
        pool.query(`
          SELECT b.*,
                 bt.option_name AS body_type_name,
                 bm.option_name AS body_manufacturer_name,
                 bc.option_name AS body_construction_type_name,
                 bmat.option_name AS body_material_name,
                 la.option_name AS loading_arrangement_name,
                 ua.option_name AS unloading_arrangement_name,
                 dc.option_name AS door_configuration_name,
                 hc.option_name AS hazard_class_name,
                 hg.option_name AS permitted_hazmat_name,
                 cu.full_name AS created_by_name,
                 mu.full_name AS modified_by_name
          FROM public.mst_vhc002_body_configs b
          LEFT JOIN public.mst_vehicle_reference_options bt ON bt.option_id=b.body_type_id
          LEFT JOIN public.mst_vehicle_reference_options bm ON bm.option_id=b.body_manufacturer_id
          LEFT JOIN public.mst_vehicle_reference_options bc ON bc.option_id=b.body_construction_type_id
          LEFT JOIN public.mst_vehicle_reference_options bmat ON bmat.option_id=b.body_material_id
          LEFT JOIN public.mst_vehicle_reference_options la ON la.option_id=b.loading_arrangement_id
          LEFT JOIN public.mst_vehicle_reference_options ua ON ua.option_id=b.unloading_arrangement_id
          LEFT JOIN public.mst_vehicle_reference_options dc ON dc.option_id=b.door_configuration_id
          LEFT JOIN public.mst_vehicle_reference_options hc ON hc.option_id=b.hazard_class_id
          LEFT JOIN public.mst_vehicle_reference_options hg ON hg.option_id=b.permitted_hazmat_id
          LEFT JOIN public.user_master cu ON cu.user_id=b.created_by
          LEFT JOIN public.user_master mu ON mu.user_id=b.modified_by
          WHERE b.company_id=$1 AND b.vehicle_id=$2
          ORDER BY b.is_current DESC, b.revision_no DESC, b.created_at DESC
        `, [cid, vid]),
        pool.query("SELECT * FROM public.mst_vhc002_body_compartments WHERE company_id=$1 AND vehicle_id=$2 ORDER BY compartment_no ASC", [cid, vid]),
        pool.query("SELECT i.*, u.full_name AS created_by_name FROM public.mst_vhc002_inspections i LEFT JOIN public.user_master u ON u.user_id=i.created_by WHERE i.company_id=$1 AND i.vehicle_id=$2 ORDER BY i.inspection_date DESC, i.created_at DESC", [cid, vid]),
        pool.query(`
          SELECT d.document_id, d.document_code, d.document_category, d.document_type_id,
                 dt.document_type_name, d.document_name, d.document_number, d.document_date,
                 d.issuing_authority, d.valid_from, d.valid_until, d.copy_type,
                 d.verification_status, d.original_filename, d.content_type, d.file_size_bytes,
                 d.remarks, d.rejection_reason, d.uploaded_at, d.verified_at, d.verification_remarks,
                 uu.full_name AS uploaded_by_name, vu.full_name AS verified_by_name
          FROM public.mst_vehicle_documents d
          LEFT JOIN public.mst_vehicle_document_types dt ON dt.document_type_id=d.document_type_id
          LEFT JOIN public.user_master uu ON uu.user_id=d.uploaded_by
          LEFT JOIN public.user_master vu ON vu.user_id=d.verified_by
          WHERE d.company_id=$1 AND d.vehicle_id=$2
          ORDER BY d.uploaded_at DESC
        `, [cid, vid]),
        pool.query(`
          SELECT g.*, cu.full_name AS created_by_name, mu.full_name AS modified_by_name, au.full_name AS approved_by_name
          FROM public.mst_vhc002_governance g
          LEFT JOIN public.user_master cu ON cu.user_id=g.created_by
          LEFT JOIN public.user_master mu ON mu.user_id=g.modified_by
          LEFT JOIN public.user_master au ON au.user_id=g.approved_by
          WHERE g.company_id=$1 AND g.vehicle_id=$2
        `, [cid, vid]),
        pool.query(`
          SELECT a.audit_id, a.field_name, a.old_value, a.new_value, a.change_reason, a.changed_at, u.full_name AS changed_by_name
          FROM public.mst_vehicle_identity_audit a
          LEFT JOIN public.user_master u ON u.user_id=a.changed_by
          WHERE a.company_id=$1 AND a.vehicle_id=$2
          ORDER BY a.changed_at DESC LIMIT 200
        `, [cid, vid])
      ]);

      const compByBody = new Map();
      for (const c of compR.rows) {
        if (!compByBody.has(c.body_config_id)) compByBody.set(c.body_config_id, []);
        compByBody.get(c.body_config_id).push(c);
      }
      const bodies = bodyR.rows.map(b => ({ ...b, compartments: compByBody.get(b.body_config_id) || [] }));

      return sendJson(res, 200, {
        success: true,
        vehicle: vehR.rows[0],
        registrations: regR.rows,
        owners: ownR.rows,
        acquisitions: acqR.rows,
        bodyConfigs: bodies,
        inspections: inspR.rows,
        documents: docR.rows,
        governance: govR.rows[0] || null,
        audit: audR.rows
      });
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/registration (Preserves historical records!)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "registration") {
      if (!await canAction(pool, user, cid, "ENTRY")) return deny(res, 403, "ACCESS DENIED");
      const b = await readBody(req);
      const regNo = clean(b.registration_number, 40).toUpperCase();
      const ownerName = clean(b.registered_owner_name, 180);
      const regType = ["TEMPORARY", "PERMANENT"].includes(String(b.registration_type || "").toUpperCase()) ? String(b.registration_type).toUpperCase() : "PERMANENT";
      if (!regNo || !ownerName) return deny(res, 400, "Current Registration Number and Registered Owner Name are required.");
      const regDate = optDate(b.registration_date);
      const authority = clean(b.registering_authority, 160) || null;
      const stateName = clean(b.registration_state, 100) || null;
      const rcNo = clean(b.rc_reference, 120) || null;
      const reason = clean(b.change_reason, 500) || "VHC-002 Registration recorded";

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (stateName) await ensureRefOption(client, cid, "REGISTRATION_STATE", stateName, actor);
        if (authority) await ensureRefOption(client, cid, "RTO", authority, actor);

        // Mark previous current registration of same type inactive (NEVER delete/overwrite!)
        await client.query("UPDATE public.mst_vehicle_registrations SET is_current=FALSE WHERE company_id=$1 AND vehicle_id=$2 AND registration_type=$3 AND is_current=TRUE", [cid, vid, regType]);
        const regIns = await client.query(
          "INSERT INTO public.mst_vehicle_registrations(company_id, vehicle_id, registration_type, registration_number, issue_date, registration_state, registering_authority, rc_reference, is_current, change_reason, created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9,$10) RETURNING *",
          [cid, vid, regType, regNo, regDate, stateName, authority, rcNo, reason, actor]
        );
        // Also update GEN-001 convenience snapshot (never deletes history)
        await client.query("UPDATE public.mst_vehicles SET registration_no=$3, registration_date=$4, registration_state=$5, registering_authority=$6, rc_reference=$7, modified_at=NOW(), modified_by=$8 WHERE company_id=$1 AND vehicle_id=$2",
          [cid, vid, regNo, regDate, stateName, authority, rcNo, actor]
        );
        // Preserve Registered Owner history
        const curOwner = await client.query("SELECT owner_name FROM public.mst_vehicle_ownership_history WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE LIMIT 1", [cid, vid]);
        if (!curOwner.rowCount || String(curOwner.rows[0].owner_name || "").toLowerCase() !== ownerName.toLowerCase()) {
          await client.query("UPDATE public.mst_vehicle_ownership_history SET is_current=FALSE, effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE", [cid, vid, regDate]);
          await client.query("INSERT INTO public.mst_vehicle_ownership_history(company_id, vehicle_id, owner_name, owner_type, effective_from, is_current, change_reason, created_by) VALUES($1,$2,$3,'REGISTERED',COALESCE($4::date,CURRENT_DATE),TRUE,$5,$6)",
            [cid, vid, ownerName, regDate, reason, actor]
          );
        }
        await logAudit(client, cid, vid, "vhc002_registration", curOwner.rows[0]?.owner_name || "", `${regNo} / ${ownerName}`, reason, actor);
        await syncGovernanceStatus(client, cid, vid, actor);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, registration: regIns.rows[0], message: `Registration ${regNo} saved for ${vehCode}. Previous history preserved.` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/acquisition (Documentary ONLY — zero amounts/GST!)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "acquisition") {
      if (!await canAction(pool, user, cid, "ENTRY")) return deny(res, 403, "ACCESS DENIED");
      const b = await readBody(req);
      const acqType = clean(b.acquisition_type, 20).toUpperCase();
      if (!["PURCHASE", "LEASE", "TRANSFER", "OTHER"].includes(acqType)) {
        return deny(res, 400, "Acquisition Type must be Purchase, Lease, Transfer or Other.");
      }
      const purchaseDate = optDate(b.acquisition_date);
      if (!purchaseDate) return deny(res, 400, "Purchase / Acquisition Date is required.");
      const invDate = optDate(b.invoice_date);
      const invNo = clean(b.invoice_number, 100) || null;
      const seller = clean(b.seller_supplier_name, 180) || null;
      const gstin = clean(b.seller_gstin, 15).toUpperCase() || null;
      if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) {
        return deny(res, 400, "Seller GSTIN must be 15 alphanumeric characters (or leave blank).");
      }
      const poRef = clean(b.purchase_order_reference, 100) || null;
      const remarks = clean(b.remarks, 2000) || null;

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Strictly omit all financial columns (taxable_value, cgst, sgst, igst, total_amount)
        const ins = await client.query(`
          INSERT INTO public.mst_vehicle_acquisitions(
            company_id, vehicle_id, acquisition_type, acquisition_date,
            invoice_number, invoice_date, seller_supplier_name, seller_gstin,
            purchase_order_reference, remarks, created_by, modified_by
          ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
          RETURNING acquisition_id, acquisition_type, acquisition_date, invoice_number, invoice_date, seller_supplier_name, seller_gstin, purchase_order_reference, remarks, created_at
        `, [cid, vid, acqType, purchaseDate, invNo, invDate, seller, gstin, poRef, remarks, actor]);
        await logAudit(client, cid, vid, "vhc002_acquisition", "", `${acqType} · ${invNo || purchaseDate}`, "Documentary acquisition record added", actor);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, acquisition: ins.rows[0], message: `Acquisition document record saved for ${vehCode}.` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/body (Versioned Body + Auto Capacity + Hazmat)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "body") {
      if (!await canAction(pool, user, cid, "EDIT")) return deny(res, 403, "ACCESS DENIED");
      const b = await readBody(req);
      const saveMode = b.save_mode === "update_current" ? "update_current" : "new_revision";
      const dimUnit = ["Feet", "Inch", "Metre"].includes(b.dimension_unit) ? b.dimension_unit : "Feet";
      const capMode = b.capacity_mode === "COMPARTMENT" ? "COMPARTMENT" : "RECTANGULAR";
      const rawComps = Array.isArray(b.compartments) ? b.compartments : [];

      const intL = optNum(b.internal_length), intW = optNum(b.internal_width), intH = optNum(b.internal_height);
      const extL = optNum(b.external_length), extW = optNum(b.external_width), extH = optNum(b.external_height);

      // Authoritative server-side calculation (never trusts client CFT/CBM!)
      let computedComps = [];
      let calcCft = 0, calcCbm = 0;
      if (capMode === "COMPARTMENT") {
        computedComps = rawComps.map((c, idx) => {
          const vol = calcCompartmentVolume({ ...c, dimension_unit: c.dimension_unit || dimUnit });
          return {
            compartment_no: idx + 1,
            compartment_label: clean(c.compartment_label, 80) || `Compartment ${idx + 1}`,
            shape_type: ["Rectangular", "Cylindrical", "Elliptical", "Tank", "Irregular"].includes(c.shape_type) ? c.shape_type : "Rectangular",
            dimension_unit: ["Feet", "Inch", "Metre"].includes(c.dimension_unit) ? c.dimension_unit : dimUnit,
            length_val: optNum(c.length_val),
            width_val: optNum(c.width_val),
            height_val: optNum(c.height_val),
            diameter_val: optNum(c.diameter_val),
            declared_litres: optNum(c.declared_litres),
            capacity_cft: vol.cft,
            capacity_cbm: vol.cbm,
            remarks: clean(c.remarks, 500) || null
          };
        });
        calcCft = round3(computedComps.reduce((s, c) => s + c.capacity_cft, 0));
        calcCbm = round3(computedComps.reduce((s, c) => s + c.capacity_cbm, 0));
      } else {
        if (!intL || !intW || !intH) {
          return deny(res, 400, "Internal Length, Internal Width and Internal Height are required to calculate CFT & CBM (or switch to Compartment-Wise mode).");
        }
        const vol = calcRectangularVolume(intL, intW, intH, dimUnit);
        calcCft = vol.cft;
        calcCbm = vol.cbm;
      }

      const hazmatCompat = ["No", "Yes", "Subject to Approval"].includes(b.hazmat_compatibility) ? b.hazmat_compatibility : "No";
      const hydraulic = ["Yes", "No", "Not Applicable"].includes(b.hydraulic_system) ? b.hydraulic_system : "Not Applicable";
      const refrig = ["Yes", "No", "Not Applicable"].includes(b.refrigeration_system) ? b.refrigeration_system : "Not Applicable";
      const tempCtrl = ["Applicable", "Not Applicable"].includes(b.temperature_control) ? b.temperature_control : "Not Applicable";
      const bodyYear = b.body_manufacturing_year ? Number(b.body_manufacturing_year) : null;
      if (bodyYear !== null && (!Number.isInteger(bodyYear) || bodyYear < 1900 || bodyYear > 2100)) {
        return deny(res, 400, "Body Manufacturing Year must be between 1900 and 2100.");
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const bodyTypeId = await resolveBodyRefId(client, cid, b.body_type_id, b.body_type_name, "BODY_TYPE", actor);
        if (!bodyTypeId) throw Object.assign(new Error("Body Type is required."), { statusCode: 400 });

        const bodyMfrId = await resolveBodyRefId(client, cid, b.body_manufacturer_id, b.body_manufacturer_name, "BODY_MANUFACTURER", actor);
        const bodyConstId = await resolveBodyRefId(client, cid, b.body_construction_type_id, b.body_construction_type_name, "BODY_CONSTRUCTION_TYPE", actor);
        const bodyMatId = await resolveBodyRefId(client, cid, b.body_material_id, b.body_material_name, "BODY_MATERIAL", actor);
        const loadArrId = await resolveBodyRefId(client, cid, b.loading_arrangement_id, b.loading_arrangement_name, "LOADING_ARRANGEMENT", actor);
        const unloadArrId = await resolveBodyRefId(client, cid, b.unloading_arrangement_id, b.unloading_arrangement_name, "UNLOADING_ARRANGEMENT", actor);
        const doorCfgId = await resolveBodyRefId(client, cid, b.door_configuration_id, b.door_configuration_name, "DOOR_CONFIGURATION", actor);
        const hazClassId = await resolveBodyRefId(client, cid, b.hazard_class_id, b.hazard_class_name, "HAZARD_CLASS", actor);
        const hazGoodsId = await resolveBodyRefId(client, cid, b.permitted_hazmat_id, b.permitted_hazmat_name, "HAZMAT_GOODS", actor);

        const curRes = await client.query("SELECT * FROM public.mst_vhc002_body_configs WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE FOR UPDATE", [cid, vid]);
        const cur = curRes.rows[0] || null;

        // Strictly NEVER auto-approve hazmat compatibility!
        const hazVerStatus = "Pending";
        let savedRow;
        const changeReason = clean(b.change_reason, 500) || (cur ? "Body configuration updated / revised" : "Initial VHC-002 body configuration");

        const payloadVals = [
          bodyTypeId, bodyMfrId, clean(b.body_model, 120) || null, clean(b.body_serial_number, 120) || null,
          bodyYear, optDate(b.body_installation_date), bodyConstId, bodyMatId,
          clean(b.body_certificate_number, 120) || null, optDate(b.certificate_issue_date),
          clean(b.certificate_issuing_authority, 180) || null, clean(b.form_22a_reference, 160) || null,
          clean(b.type_approval_reference, 160) || null, dimUnit, capMode,
          intL, intW, intH, extL, extW, extH, calcCft, calcCbm,
          loadArrId, unloadArrId, doorCfgId,
          b.compartment_count ? Math.max(1, parseInt(b.compartment_count, 10) || 1) : (capMode === "COMPARTMENT" ? computedComps.length || 1 : null),
          hydraulic, refrig, tempCtrl,
          clean(b.special_body_equipment, 1500) || null, clean(b.body_configuration_remarks, 2000) || null,
          hazmatCompat, clean(b.un_number, 24) || null, clean(b.un_proper_shipping_name, 200) || null,
          hazClassId, clean(b.subsidiary_risk, 120) || null, clean(b.packing_group, 24) || null,
          hazGoodsId, clean(b.tank_material_lining, 160) || null, clean(b.tank_design_reference, 160) || null,
          clean(b.hazmat_approval_number, 120) || null, clean(b.hazmat_issuing_authority, 160) || null,
          optDate(b.hazmat_certificate_validity), hazVerStatus, clean(b.hazmat_remarks, 1500) || null,
          changeReason, actor
        ];

        if (cur && saveMode === "update_current") {
          const upd = await client.query(`
            UPDATE public.mst_vhc002_body_configs SET
              body_type_id=$3, body_manufacturer_id=$4, body_model=$5, body_serial_number=$6,
              body_manufacturing_year=$7, body_installation_date=$8, body_construction_type_id=$9, body_material_id=$10,
              body_certificate_number=$11, certificate_issue_date=$12, certificate_issuing_authority=$13,
              form_22a_reference=$14, type_approval_reference=$15, dimension_unit=$16, capacity_mode=$17,
              internal_length=$18, internal_width=$19, internal_height=$20, external_length=$21, external_width=$22, external_height=$23,
              internal_capacity_cft=$24, internal_capacity_cbm=$25,
              loading_arrangement_id=$26, unloading_arrangement_id=$27, door_configuration_id=$28,
              compartment_count=$29, hydraulic_system=$30, refrigeration_system=$31, temperature_control=$32,
              special_body_equipment=$33, body_configuration_remarks=$34,
              hazmat_compatibility=$35, un_number=$36, un_proper_shipping_name=$37, hazard_class_id=$38,
              subsidiary_risk=$39, packing_group=$40, permitted_hazmat_id=$41, tank_material_lining=$42,
              tank_design_reference=$43, hazmat_approval_number=$44, hazmat_issuing_authority=$45,
              hazmat_certificate_validity=$46, hazmat_verification_status=$47, hazmat_remarks=$48,
              change_reason=$49, modified_at=NOW(), modified_by=$50
            WHERE company_id=$1 AND body_config_id=$2
            RETURNING *
          `, [cid, cur.body_config_id, ...payloadVals]);
          savedRow = upd.rows[0];
          await client.query("DELETE FROM public.mst_vhc002_body_compartments WHERE company_id=$1 AND body_config_id=$2", [cid, savedRow.body_config_id]);
        } else {
          const nextRev = cur ? (Number(cur.revision_no) || 1) + 1 : 1;
          if (cur) {
            await client.query("UPDATE public.mst_vhc002_body_configs SET is_current=FALSE, superseded_at=NOW(), modified_at=NOW(), modified_by=$3 WHERE company_id=$1 AND body_config_id=$2", [cid, cur.body_config_id, actor]);
          }
          const ins = await client.query(`
            INSERT INTO public.mst_vhc002_body_configs(
              company_id, vehicle_id, revision_no, is_current, status,
              body_type_id, body_manufacturer_id, body_model, body_serial_number,
              body_manufacturing_year, body_installation_date, body_construction_type_id, body_material_id,
              body_certificate_number, certificate_issue_date, certificate_issuing_authority,
              form_22a_reference, type_approval_reference, dimension_unit, capacity_mode,
              internal_length, internal_width, internal_height, external_length, external_width, external_height,
              internal_capacity_cft, internal_capacity_cbm,
              loading_arrangement_id, unloading_arrangement_id, door_configuration_id,
              compartment_count, hydraulic_system, refrigeration_system, temperature_control,
              special_body_equipment, body_configuration_remarks,
              hazmat_compatibility, un_number, un_proper_shipping_name, hazard_class_id,
              subsidiary_risk, packing_group, permitted_hazmat_id, tank_material_lining,
              tank_design_reference, hazmat_approval_number, hazmat_issuing_authority,
              hazmat_certificate_validity, hazmat_verification_status, hazmat_remarks,
              change_reason, created_by, modified_by
            ) VALUES(
              $1,$2,$3,TRUE,'Active',
              $4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,
              $27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48,$49,$50,$51,$51
            ) RETURNING *
          `, [cid, vid, nextRev, ...payloadVals]);
          savedRow = ins.rows[0];
        }

        for (const c of computedComps) {
          await client.query(`
            INSERT INTO public.mst_vhc002_body_compartments(
              company_id, body_config_id, vehicle_id, compartment_no, compartment_label,
              shape_type, dimension_unit, length_val, width_val, height_val, diameter_val,
              declared_litres, capacity_cft, capacity_cbm, remarks
            ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
          `, [cid, savedRow.body_config_id, vid, c.compartment_no, c.compartment_label, c.shape_type, c.dimension_unit, c.length_val, c.width_val, c.height_val, c.diameter_val, c.declared_litres, c.capacity_cft, c.capacity_cbm, c.remarks]);
        }

        await logAudit(client, cid, vid, saveMode === "update_current" ? "vhc002_body_updated" : "vhc002_body_revision", cur ? `${cur.body_config_code} (Rev ${cur.revision_no})` : "(none)", `${savedRow.body_config_code} (Rev ${savedRow.revision_no}) · ${calcCft} CFT / ${calcCbm} CBM`, changeReason, actor);
        await syncGovernanceStatus(client, cid, vid, actor);
        await client.query("COMMIT");
        return sendJson(res, 200, {
          success: true,
          body: savedRow,
          compartments: computedComps,
          message: `Body ${savedRow.body_config_code} (Rev ${savedRow.revision_no}) saved. Capacity: ${calcCft} CFT / ${calcCbm} CBM.`
        });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/hazmat-verify
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "hazmat-verify") {
      if (!await canAction(pool, user, cid, "VERIFY")) return deny(res, 403, "ONLY AN AUTHORISED VERIFIER CAN VERIFY HAZMAT COMPATIBILITY");
      const b = await readBody(req);
      const status = ["Pending", "Verified", "Rejected"].includes(b.status) ? b.status : "Pending";
      const remarks = clean(b.remarks, 1500) || null;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const r = await client.query("UPDATE public.mst_vhc002_body_configs SET hazmat_verification_status=$3::text, hazmat_remarks=COALESCE($4::text,hazmat_remarks), modified_at=NOW(), modified_by=$5::bigint WHERE company_id=$1::bigint AND vehicle_id=$2::uuid AND is_current=TRUE RETURNING body_config_code, hazmat_verification_status", [cid, vid, status, remarks, actor]);
        if (!r.rowCount) throw Object.assign(new Error("Save a Body Configuration first before verifying Hazmat compatibility."), { statusCode: 400 });
        await logAudit(client, cid, vid, "vhc002_hazmat_verification", "", status, remarks || "Hazmat verification updated", actor);
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, status, message: `Hazmat compatibility marked ${status}.` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/inspection (Separate measured vs certificate dims)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "inspection") {
      if (!await canAction(pool, user, cid, "ENTRY")) return deny(res, 403, "ACCESS DENIED");
      const b = await readBody(req);
      const inspDate = optDate(b.inspection_date);
      if (!inspDate) return deny(res, 400, "Inspection Date is required.");
      const mUnit = ["Feet", "Inch", "Metre"].includes(b.measured_unit) ? b.measured_unit : "Feet";
      const mIL = optNum(b.measured_internal_length), mIW = optNum(b.measured_internal_width), mIH = optNum(b.measured_internal_height);
      const mEL = optNum(b.measured_external_length), mEW = optNum(b.measured_external_width), mEH = optNum(b.measured_external_height);
      const mVol = calcRectangularVolume(mIL, mIW, mIH, mUnit);
      const result = ["Pending", "Pass", "Fail"].includes(b.inspection_result) ? b.inspection_result : "Pending";
      const chk = (v, def = "Pending") => ["Pending", "Pass", "Fail", "Not Applicable"].includes(v) ? v : def;

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const curBody = await client.query("SELECT body_config_id FROM public.mst_vhc002_body_configs WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE LIMIT 1", [cid, vid]);
        const ins = await client.query(`
          INSERT INTO public.mst_vhc002_inspections(
            company_id, vehicle_id, body_config_id, inspection_date, inspection_location, inspector_name, inspector_employee_id,
            body_type_verification, body_manufacturer_verification, body_serial_verification,
            internal_dim_verification, external_dim_verification, body_mounting_compatibility,
            structural_condition, loading_mechanism_condition, unloading_mechanism_condition,
            door_locking_condition, hydraulic_inspection, refrigeration_inspection,
            compartment_inspection, hazmat_construction_verification,
            measured_unit, measured_internal_length, measured_internal_width, measured_internal_height,
            measured_external_length, measured_external_width, measured_external_height,
            measured_capacity_cft, measured_capacity_cbm,
            inspection_result, inspection_remarks, created_by
          ) VALUES(
            $1,$2,$3,$4,$5,$6,$7,
            $8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
            $22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33
          ) RETURNING *
        `, [
          cid, vid, curBody.rows[0]?.body_config_id || null, inspDate,
          clean(b.inspection_location, 180) || null, clean(b.inspector_name, 160) || null, clean(b.inspector_employee_id, 60) || null,
          chk(b.body_type_verification), chk(b.body_manufacturer_verification), chk(b.body_serial_verification),
          chk(b.internal_dim_verification), chk(b.external_dim_verification), chk(b.body_mounting_compatibility),
          chk(b.structural_condition), chk(b.loading_mechanism_condition), chk(b.unloading_mechanism_condition),
          chk(b.door_locking_condition), chk(b.hydraulic_inspection, "Not Applicable"), chk(b.refrigeration_inspection, "Not Applicable"),
          chk(b.compartment_inspection, "Not Applicable"), chk(b.hazmat_construction_verification, "Not Applicable"),
          mUnit, mIL, mIW, mIH, mEL, mEW, mEH, mVol.cft, mVol.cbm,
          result, clean(b.inspection_remarks, 2000) || null, actor
        ]);
        await logAudit(client, cid, vid, "vhc002_inspection", "", `${ins.rows[0].inspection_code} · ${result} (${inspDate})`, clean(b.inspection_remarks, 300) || "Physical inspection logged", actor);
        await syncGovernanceStatus(client, cid, vid, actor);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, inspection: ins.rows[0], message: `Inspection ${ins.rows[0].inspection_code} recorded (${result}).` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/documents (Unique Document Record + File)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "documents") {
      if (!await canAction(pool, user, cid, "UPLOAD_DOC")) return deny(res, 403, "ACCESS DENIED: DOCUMENT UPLOAD NOT PERMITTED");
      const b = await readBody(req, 8 * 1024 * 1024);
      const docName = clean(b.document_name, 180);
      const category = DOC_CATEGORIES.includes(String(b.document_category || "").toUpperCase()) ? String(b.document_category).toUpperCase() : "OTHER";
      const copyType = COPY_TYPES.includes(String(b.copy_type || "").toUpperCase()) ? String(b.copy_type).toUpperCase() : "SCANNED_COPY";
      const base64 = String(b.file_base64 || "").replace(/^data:[^,]*,/, "");
      if (!docName || !base64) return deny(res, 400, "Document Name and file attachment are required.");
      const bytes = Buffer.from(base64, "base64");
      if (!bytes.length || bytes.length > 5 * 1024 * 1024) return deny(res, 400, "File is empty or exceeds the 5 MB limit.");
      const mime = clean(b.content_type, 120).toLowerCase();
      if (!["application/pdf", "image/jpeg", "image/png"].includes(mime)) {
        return deny(res, 400, "Only PDF, JPG and PNG attachments are allowed.");
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        let docTypeId = optUuid(b.document_type_id);
        if (!docTypeId && clean(b.document_type_name, 120)) {
          const dtName = clean(b.document_type_name, 120);
          const f = await client.query("SELECT document_type_id FROM public.mst_vehicle_document_types WHERE company_id=$1 AND document_category=$2 AND LOWER(BTRIM(document_type_name))=LOWER(BTRIM($3)) LIMIT 1", [cid, category, dtName]);
          if (f.rowCount) docTypeId = f.rows[0].document_type_id;
          else {
            const c = await client.query("INSERT INTO public.mst_vehicle_document_types(company_id, document_category, document_type_name, created_by) VALUES($1,$2,$3,$4) RETURNING document_type_id", [cid, category, dtName, actor]);
            docTypeId = c.rows[0].document_type_id;
          }
        }
        const docCode = "DOC-" + crypto.randomUUID().slice(0, 8).toUpperCase();
        const sha = crypto.createHash("sha256").update(bytes).digest("hex");
        const ins = await client.query(`
          INSERT INTO public.mst_vehicle_documents(
            document_code, company_id, vehicle_id, document_category, document_type_id,
            document_name, document_number, document_date, issuing_authority,
            copy_type, verification_status, original_filename, content_type,
            file_size_bytes, file_sha256, file_data, remarks, uploaded_by
          ) VALUES($1::text,$2::bigint,$3::uuid,$4::text,$5::uuid,$6::text,$7::text,$8::date,$9::text,$10::text,'PENDING',$11::text,$12::text,$13::bigint,$14::text,$15::bytea,$16::text,$17::bigint)
          RETURNING document_id, document_code, document_category, document_name, copy_type, verification_status, uploaded_at
        `, [
          docCode, cid, vid, category, docTypeId, docName,
          clean(b.document_number, 120) || null, optDate(b.document_date), clean(b.issuing_authority, 180) || null,
          copyType, clean(b.original_filename, 255) || "attachment", mime,
          bytes.length, sha, bytes, clean(b.remarks, 2000) || null, actor
        ]);
        await logAudit(client, cid, vid, "vhc002_document_uploaded", "", `${docCode} · ${category} · ${docName}`, "Document uploaded", actor);
        await syncGovernanceStatus(client, cid, vid, actor);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, document: ins.rows[0], message: `Document ${docCode} uploaded (${copyType.replace(/_/g, " ")}).` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // GET /api/vhc002/:vehicleId/documents/:docId/file
    // -----------------------------------------------------------------
    const fileMatch = urlPath.match(/^\/api\/vhc002\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/file$/i);
    if (req.method === "GET" && fileMatch) {
      if (!await canAction(pool, user, cid, "VIEW")) return deny(res, 403, "ACCESS DENIED");
      const docId = reqUuid(fileMatch[2]);
      const d = await pool.query("SELECT original_filename, content_type, file_data FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 AND document_id=$3", [cid, vid, docId]);
      if (!d.rowCount) return deny(res, 404, "DOCUMENT NOT FOUND");
      return sendJson(res, 200, { success: true, filename: d.rows[0].original_filename, content_type: d.rows[0].content_type, file_base64: d.rows[0].file_data?.toString("base64") || "" });
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/documents/:docId/verify
    // -----------------------------------------------------------------
    const verMatch = urlPath.match(/^\/api\/vhc002\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/verify$/i);
    if (req.method === "POST" && verMatch) {
      if (!await canAction(pool, user, cid, "VERIFY")) return deny(res, 403, "ONLY AN AUTHORISED VERIFIER CAN VERIFY OR REJECT DOCUMENTS");
      const docId = reqUuid(verMatch[2]);
      const b = await readBody(req);
      const status = String(b.verification_status || "").toUpperCase();
      if (!["PENDING", "VERIFIED", "REJECTED"].includes(status)) return deny(res, 400, "Invalid verification status.");
      const remarks = clean(b.verification_remarks, 1000) || null;
      const rejReason = clean(b.rejection_reason, 1000) || null;
      if (status === "REJECTED" && !rejReason) return deny(res, 400, "Rejection Reason is required when rejecting a document.");

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const r = await client.query(`
          UPDATE public.mst_vehicle_documents SET
            verification_status=$4::text,
            verified_by=CASE WHEN $4::text IN ('VERIFIED','REJECTED') THEN $5::bigint ELSE NULL END,
            verified_at=CASE WHEN $4::text IN ('VERIFIED','REJECTED') THEN NOW() ELSE NULL END,
            verification_remarks=$6::text,
            rejection_reason=CASE WHEN $4::text='REJECTED' THEN $7::text ELSE NULL END
          WHERE company_id=$1::bigint AND vehicle_id=$2::uuid AND document_id=$3::uuid
          RETURNING document_code, verification_status
        `, [cid, vid, docId, status, actor, remarks, rejReason]);
        if (!r.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "DOCUMENT NOT FOUND"); }
        await logAudit(client, cid, vid, "vhc002_document_verify", "", `${r.rows[0].document_code} → ${status}`, rejReason || remarks || "Document verification updated", actor);
        await syncGovernanceStatus(client, cid, vid, actor);
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, document: r.rows[0], message: `Document ${r.rows[0].document_code} marked ${status}.` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    // -----------------------------------------------------------------
    // POST /api/vhc002/:vehicleId/approval (Final Approval & Record Status)
    // -----------------------------------------------------------------
    if (req.method === "POST" && action === "approval") {
      if (!await canAction(pool, user, cid, "APPROVE")) return deny(res, 403, "ONLY AN AUTHORISED APPROVER CAN UPDATE FINAL APPROVAL");
      const b = await readBody(req);
      const approvalStatus = ["Pending", "Approved", "Rejected"].includes(b.approval_status) ? b.approval_status : "Pending";
      const recordStatus = ["Active", "Inactive"].includes(b.record_status) ? b.record_status : "Active";
      const remarks = clean(b.approval_remarks, 2000) || null;

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await syncGovernanceStatus(client, cid, vid, actor);
        if (approvalStatus === "Approved") {
          const govNow = (await client.query("SELECT physical_inspection_status, document_verification_status FROM public.mst_vhc002_governance WHERE company_id=$1 AND vehicle_id=$2", [cid, vid])).rows[0];
          const bodyNow = (await client.query("SELECT hazmat_compatibility, hazmat_verification_status FROM public.mst_vhc002_body_configs WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE", [cid, vid])).rows[0];
          if (!bodyNow) throw Object.assign(new Error("Save a Body Configuration before approving VHC-002."), { statusCode: 409 });
          if (govNow?.physical_inspection_status !== "Pass") throw Object.assign(new Error("Physical Body Inspection must have result 'Pass' before final approval."), { statusCode: 409 });
          if (govNow?.document_verification_status !== "Verified") throw Object.assign(new Error("All uploaded documents must be Verified before final approval."), { statusCode: 409 });
          if (bodyNow.hazmat_compatibility === "Yes" && bodyNow.hazmat_verification_status !== "Verified") {
            throw Object.assign(new Error("Hazardous Goods Compatibility must be Verified before final approval."), { statusCode: 409 });
          }
        }
        const upd = await client.query(`
          UPDATE public.mst_vhc002_governance SET
            approval_status=$3::text,
            approved_by=CASE WHEN $3::text IN ('Approved','Rejected') THEN $4::bigint ELSE NULL END,
            approved_at=CASE WHEN $3::text IN ('Approved','Rejected') THEN NOW() ELSE NULL END,
            approval_remarks=$5::text,
            record_status=$6::text,
            modified_at=NOW(), modified_by=$4::bigint
          WHERE company_id=$1::bigint AND vehicle_id=$2::uuid
          RETURNING *
        `, [cid, vid, approvalStatus, actor, remarks, recordStatus]);
        await logAudit(client, cid, vid, "vhc002_approval", "", `${approvalStatus} · Record ${recordStatus}`, remarks || "Final approval updated", actor);
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, governance: upd.rows[0], message: `VHC-002 approval set to ${approvalStatus}.` });
      } catch (e) { try { await client.query("ROLLBACK"); } catch (_) {} throw e; } finally { client.release(); }
    }

    return false;
  } catch (e) {
    console.error("[VHC-002 API]", req.method, urlPath, "code=" + (e?.code || "N/A"), "constraint=" + (e?.constraint || "N/A"), e?.message || e);
    const isCatalogRace = e?.code === "23505" && /pg_type|pg_class|pg_constraint/.test(String(e?.constraint || ""));
    return res.writeHead(Number(e?.statusCode) || (isCatalogRace ? 503 : e?.code === "23505" ? 409 : 500), { "Content-Type": "application/json; charset=utf-8" })
      .end(JSON.stringify({ success: false, message: dbMsg(e) }));
  }
};
module.exports.ensureSchema = ensureSchema;
