"use strict";
const gstEngine = require("./gst-engine");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let schemaPromise = null;

function httpErr(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function cleanText(v, max = 180) {
  return String(v ?? "").trim().slice(0, max);
}

function cleanDate(v) {
  if (!v) return null;
  const s = gstEngine.toIsoDate(v);
  return s || null;
}

function cleanRate(v, label) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw httpErr(400, `${label} MUST BE BETWEEN 0 AND 100`);
  }
  return gstEngine.round3(n);
}

function pickEnum(v, allowed, label, fallback = "") {
  const s = String(v ?? fallback).trim().toUpperCase();
  if (!allowed.includes(s)) throw httpErr(400, `INVALID ${label}: "${s}"`);
  return s;
}

async function ensureSchema(pool) {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    // Ensure GL accounts table exists first via accountmodule-api
    await require("./accountmodule-api").ensureSchema(pool);

    // TASK 1: Rename display name of module FIN without changing module_code
    await pool.query(
      `INSERT INTO public.erp_modules(module_code, module_name, parent_module_code, display_order)
       VALUES('FIN', 'Finance & Tax Compliance', NULL, 5)
       ON CONFLICT(module_code) DO UPDATE SET module_name = 'Finance & Tax Compliance'`
    ).catch(e => console.warn("[GST MODULE META]", e?.message || e));

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_classifications (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        classification_code VARCHAR(32) NOT NULL,
        classification_name VARCHAR(180) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        supply_nature VARCHAR(16) NOT NULL CHECK (supply_nature IN ('GOODS', 'SERVICES')),
        transaction_nature VARCHAR(16) NOT NULL CHECK (transaction_nature IN ('INWARD', 'OUTWARD', 'BOTH')),
        gst_treatment VARCHAR(20) NOT NULL CHECK (gst_treatment IN ('TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST', 'ZERO_RATED')),
        hsn_code VARCHAR(20) NOT NULL DEFAULT '',
        sac_code VARCHAR(20) NOT NULL DEFAULT '',
        rcm_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (rcm_applicable IN ('YES', 'NO', 'CONDITIONAL')),
        itc_eligibility VARCHAR(16) NOT NULL DEFAULT 'ELIGIBLE' CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL')),
        section_17_5_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (section_17_5_applicable IN ('YES', 'NO', 'CONDITIONAL')),
        section_17_5_note TEXT NOT NULL DEFAULT '',
        place_of_supply_treatment VARCHAR(48) NOT NULL DEFAULT 'LOCATION_OF_RECIPIENT',
        tax_liability VARCHAR(16) NOT NULL DEFAULT 'SUPPLIER' CHECK (tax_liability IN ('SUPPLIER', 'RECIPIENT')),
        applicable_invoice_type VARCHAR(48) NOT NULL DEFAULT 'TAX_INVOICE',
        cgst_act_section VARCHAR(80) NOT NULL DEFAULT '',
        cgst_rules VARCHAR(80) NOT NULL DEFAULT '',
        notification_number VARCHAR(80) NOT NULL DEFAULT '',
        notification_date DATE,
        effective_from DATE NOT NULL,
        effective_to DATE,
        created_by INTEGER,
        updated_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, classification_code),
        UNIQUE (id, company_id),
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_classifications_company_active ON public.gst_classifications (company_id, is_active, transaction_nature, supply_nature)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_classification_rates (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        gst_classification_id BIGINT NOT NULL,
        gst_rate NUMERIC(6,3) NOT NULL CHECK (gst_rate >= 0 AND gst_rate <= 100),
        cgst_rate NUMERIC(6,3) NOT NULL CHECK (cgst_rate >= 0 AND cgst_rate <= 100),
        sgst_rate NUMERIC(6,3) NOT NULL CHECK (sgst_rate >= 0 AND sgst_rate <= 100),
        igst_rate NUMERIC(6,3) NOT NULL CHECK (igst_rate >= 0 AND igst_rate <= 100),
        cess_rate NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 100),
        notification_number VARCHAR(80) NOT NULL DEFAULT '',
        notification_date DATE,
        effective_from DATE NOT NULL,
        effective_to DATE,
        remarks TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT,
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_class_rates_effective ON public.gst_classification_rates (company_id, gst_classification_id, is_active, effective_from DESC)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_classification_audit_log (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        entity_type VARCHAR(32) NOT NULL CHECK (entity_type IN ('CLASSIFICATION', 'RATE', 'LEDGER_GST_MAP', 'VOUCHER')),
        entity_id VARCHAR(64) NOT NULL,
        action VARCHAR(24) NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'RATE_ADD', 'RATE_UPDATE', 'ACTIVATE', 'DEACTIVATE', 'DELETE', 'CANCEL')),
        before_data JSONB,
        after_data JSONB,
        changed_by INTEGER,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_audit_company_entity ON public.gst_classification_audit_log (company_id, entity_type, changed_at DESC)");

    await pool.query(`
      ALTER TABLE public.gl_accounts
        ADD COLUMN IF NOT EXISTS default_gst_classification_id BIGINT REFERENCES public.gst_classifications(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS default_itc_treatment VARCHAR(16),
        ADD COLUMN IF NOT EXISTS gst_effective_from DATE,
        ADD COLUMN IF NOT EXISTS gst_effective_to DATE
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.ledger_gst_mappings (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        ledger_id UUID NOT NULL,
        gst_classification_id BIGINT NOT NULL,
        itc_treatment VARCHAR(16) NOT NULL DEFAULT 'ELIGIBLE' CHECK (itc_treatment IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL')),
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        effective_from DATE NOT NULL,
        effective_to DATE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
        FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT,
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_ledger_gst_mappings_lookup ON public.ledger_gst_mappings (company_id, ledger_id, is_active, is_default DESC)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.finance_vouchers (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        financial_year VARCHAR(12) NOT NULL,
        voucher_type VARCHAR(16) NOT NULL CHECK (voucher_type IN ('PURCHASE', 'SALES')),
        voucher_no VARCHAR(40) NOT NULL,
        voucher_date DATE NOT NULL,
        invoice_number VARCHAR(64) NOT NULL,
        invoice_date DATE NOT NULL,
        party_id INTEGER,
        party_ledger_id UUID NOT NULL,
        party_name VARCHAR(180) NOT NULL DEFAULT '',
        party_gstin VARCHAR(20) NOT NULL DEFAULT '',
        supplier_state_code VARCHAR(2) NOT NULL DEFAULT '',
        place_of_supply_state_code VARCHAR(2) NOT NULL,
        supply_scope VARCHAR(16) NOT NULL CHECK (supply_scope IN ('INTRA_STATE', 'INTER_STATE')),
        taxable_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        cgst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        sgst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        igst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        cess_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        rcm_tax_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        invoice_total NUMERIC(18,2) NOT NULL DEFAULT 0,
        narration TEXT NOT NULL DEFAULT '',
        status VARCHAR(16) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
        created_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (party_ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
        UNIQUE (company_id, voucher_no),
        UNIQUE (id, company_id)
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_finance_vouchers_company_date ON public.finance_vouchers (company_id, financial_year, voucher_type, voucher_date DESC)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.finance_voucher_postings (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        voucher_id BIGINT NOT NULL REFERENCES public.finance_vouchers(id) ON DELETE RESTRICT,
        line_no INTEGER NOT NULL,
        ledger_id UUID NOT NULL,
        debit_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
        credit_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
        posting_type VARCHAR(32) NOT NULL,
        narration VARCHAR(240) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_finance_voucher_postings_voucher ON public.finance_voucher_postings (company_id, voucher_id)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_transaction_details (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        financial_year VARCHAR(12) NOT NULL,
        voucher_id BIGINT NOT NULL REFERENCES public.finance_vouchers(id) ON DELETE RESTRICT,
        voucher_type VARCHAR(16) NOT NULL CHECK (voucher_type IN ('PURCHASE', 'SALES')),
        ledger_id UUID NOT NULL,
        gst_classification_id BIGINT NOT NULL,
        gst_rate_id BIGINT REFERENCES public.gst_classification_rates(id) ON DELETE RESTRICT,
        counterparty_gstin VARCHAR(20) NOT NULL DEFAULT '',
        gstin_validation_status VARCHAR(24) NOT NULL DEFAULT 'UNREGISTERED',
        hsn_sac_code VARCHAR(20) NOT NULL DEFAULT '',
        supply_nature VARCHAR(16) NOT NULL DEFAULT 'SERVICES',
        gst_treatment VARCHAR(20) NOT NULL DEFAULT 'TAXABLE',
        taxable_value NUMERIC(18,2) NOT NULL DEFAULT 0,
        gst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
        cgst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
        sgst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
        igst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
        cess_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
        cgst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
        sgst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
        igst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
        cess_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
        rcm_status VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (rcm_status IN ('YES', 'NO', 'CONDITIONAL')),
        itc_eligibility VARCHAR(16) NOT NULL DEFAULT 'INELIGIBLE' CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL', 'NOT_APPLICABLE')),
        section_17_5_flag VARCHAR(16) NOT NULL DEFAULT 'NO',
        itc_decision_reason VARCHAR(240) NOT NULL DEFAULT '',
        itc_claimed_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
        place_of_supply VARCHAR(64) NOT NULL,
        supply_scope VARCHAR(16) NOT NULL CHECK (supply_scope IN ('INTRA_STATE', 'INTER_STATE')),
        invoice_number VARCHAR(64) NOT NULL,
        invoice_date DATE NOT NULL,
        transaction_date DATE NOT NULL,
        gstr2b_match_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
        override_applied BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
        FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_tx_company_period ON public.gst_transaction_details (company_id, financial_year, voucher_type, transaction_date DESC)");
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_tx_hsn_sac ON public.gst_transaction_details (company_id, hsn_sac_code)");
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_tx_rcm_itc ON public.gst_transaction_details (company_id, rcm_status, itc_eligibility)");
    await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_tx_gstin ON public.gst_transaction_details (company_id, counterparty_gstin)");

    // RBAC registration inside module FIN
    const rbacSql = [
      "INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GST_CLASSIFICATION','FIN','GST Classification (GST-001)','FORM',NULL,30) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE",
      "INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_VOUCHERS','FIN','Purchase & Sales Vouchers (GST)','FORM',NULL,40) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE",
      "INSERT INTO public.erp_resource_actions(resource_code,action_code) SELECT r.rc, a.ac FROM (VALUES('FIN_GST_CLASSIFICATION'),('FIN_VOUCHERS')) r(rc) CROSS JOIN (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE')) a(ac) ON CONFLICT DO NOTHING",
      "INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) SELECT r.company_id,r.role_id,res.rc,a.ac,TRUE,(SELECT user_id FROM public.user_master WHERE is_super_admin=TRUE LIMIT 1) FROM public.erp_roles r CROSS JOIN (VALUES('FIN_GST_CLASSIFICATION'),('FIN_VOUCHERS')) res(rc) CROSS JOIN (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE')) a(ac) WHERE r.is_active=TRUE AND LOWER(TRIM(r.role_name)) IN ('finance','finance admin','admin','administrator') ON CONFLICT(company_id,role_id,resource_code,action_code) DO UPDATE SET is_allowed=TRUE,updated_by=EXCLUDED.updated_by,updated_at=now()"
    ];
    for (const sql of rbacSql) {
      await pool.query(sql).catch(e => console.warn("[GST RBAC META]", e?.message || e));
    }
  })().catch(e => {
    schemaPromise = null;
    throw e;
  });
  return schemaPromise;
}

async function permit(pool, user, cid, resourceCode, action) {
  if (!user) return false;
  if (user.is_super_admin === true) return true;
  return require("./security-engine").checkPermission(pool, user.user_id, cid, resourceCode, action);
}

async function resolveContext(req, user, session, pool, resolveAuthorizedCompanyId, hasCompanyAccess) {
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (session.mode !== "admin" || !cid || !await hasCompanyAccess(user, cid)) {
    throw httpErr(403, "COMPANY ACCESS DENIED");
  }
  let fy = String(req.headers["x-financial-year"] || "").trim();
  if (!/^[0-9]{4}-[0-9]{2}$/.test(fy)) {
    const f = await pool.query("SELECT financial_year FROM public.financial_year_master WHERE company_id=$1 ORDER BY financial_year DESC LIMIT 1", [cid]).catch(() => ({ rows: [] }));
    fy = f.rows[0]?.financial_year || "2026-27";
  }
  return { cid, fy };
}

async function writeAudit(db, { cid, entityType, entityId, action, beforeData = null, afterData = null, actor = null }) {
  await db.query(
    `INSERT INTO public.gst_classification_audit_log (company_id, entity_type, entity_id, action, before_data, after_data, changed_by)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
    [cid, entityType, String(entityId), action, beforeData ? JSON.stringify(beforeData) : null, afterData ? JSON.stringify(afterData) : null, actor || null]
  );
}

function validateClassificationPayload(d, isUpdate = false) {
  const name = cleanText(d.classification_name, 180);
  if (!name) throw httpErr(400, "GST CLASSIFICATION NAME IS REQUIRED");
  const supplyNature = pickEnum(d.supply_nature, gstEngine.SUPPLY_NATURES, "SUPPLY NATURE");
  const transactionNature = pickEnum(d.transaction_nature, gstEngine.TRANSACTION_NATURES, "TRANSACTION NATURE");
  const gstTreatment = pickEnum(d.gst_treatment, gstEngine.GST_TREATMENTS, "GST TREATMENT");
  const rcmApplicable = pickEnum(d.rcm_applicable, gstEngine.RCM_OPTIONS, "REVERSE CHARGE OPTION", "NO");
  const itcEligibility = pickEnum(d.itc_eligibility, gstEngine.ITC_OPTIONS, "ITC ELIGIBILITY", "ELIGIBLE");
  const sec175 = pickEnum(d.section_17_5_applicable, gstEngine.SEC175_OPTIONS, "SECTION 17(5) APPLICABILITY", "NO");
  const taxLiability = pickEnum(
    d.tax_liability || (rcmApplicable === "YES" ? "RECIPIENT" : "SUPPLIER"),
    gstEngine.TAX_LIABILITIES,
    "TAX LIABILITY",
    "SUPPLIER"
  );
  if (rcmApplicable === "YES" && taxLiability !== "RECIPIENT") {
    throw httpErr(400, "WHEN REVERSE CHARGE IS YES, TAX LIABILITY MUST BE RECIPIENT");
  }
  const posTreatment = pickEnum(d.place_of_supply_treatment, gstEngine.POS_TREATMENTS, "PLACE OF SUPPLY TREATMENT", "LOCATION_OF_RECIPIENT");
  const invoiceType = pickEnum(d.applicable_invoice_type, gstEngine.INVOICE_TYPES, "APPLICABLE INVOICE TYPE", "TAX_INVOICE");

  const hsnCode = cleanText(d.hsn_code, 20).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const sacCode = cleanText(d.sac_code, 20).toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (supplyNature === "GOODS" && !hsnCode && gstTreatment === "TAXABLE") {
    throw httpErr(400, "HSN CODE IS RECOMMENDED/REQUIRED FOR TAXABLE GOODS");
  }
  if (supplyNature === "SERVICES" && !sacCode && gstTreatment === "TAXABLE") {
    throw httpErr(400, "SAC CODE IS REQUIRED FOR TAXABLE SERVICES");
  }

  const effectiveFrom = cleanDate(d.effective_from);
  const effectiveTo = cleanDate(d.effective_to);
  if (!effectiveFrom) throw httpErr(400, "EFFECTIVE FROM DATE IS REQUIRED (YYYY-MM-DD)");
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw httpErr(400, "EFFECTIVE TO CANNOT BE EARLIER THAN EFFECTIVE FROM");
  }

  const out = {
    classification_name: name,
    description: cleanText(d.description, 1000),
    is_active: d.is_active !== false,
    supply_nature: supplyNature,
    transaction_nature: transactionNature,
    gst_treatment: gstTreatment,
    hsn_code: hsnCode,
    sac_code: sacCode,
    rcm_applicable: rcmApplicable,
    itc_eligibility: sec175 === "YES" ? "INELIGIBLE" : itcEligibility,
    section_17_5_applicable: sec175,
    section_17_5_note: cleanText(d.section_17_5_note, 400),
    place_of_supply_treatment: posTreatment,
    tax_liability: taxLiability,
    applicable_invoice_type: invoiceType,
    cgst_act_section: cleanText(d.cgst_act_section, 80),
    cgst_rules: cleanText(d.cgst_rules, 80),
    notification_number: cleanText(d.notification_number, 80),
    notification_date: cleanDate(d.notification_date),
    effective_from: effectiveFrom,
    effective_to: effectiveTo
  };

  if (!isUpdate || d.gst_rate !== undefined) {
    if (d.gst_rate !== undefined && d.gst_rate !== "" && d.gst_rate !== null) {
      out.initialRate = validateRatePayload(d, effectiveFrom, effectiveTo, out.notification_number, out.notification_date);
    } else if (!isUpdate && (gstTreatment === "TAXABLE" || gstTreatment === "ZERO_RATED")) {
      throw httpErr(400, "EFFECTIVE-DATED GST RATE (%) IS REQUIRED FOR TAXABLE / ZERO-RATED CLASSIFICATION");
    }
  }
  return out;
}

function validateRatePayload(d, fallbackFrom = null, fallbackTo = null, fallbackNotif = "", fallbackNotifDate = null) {
  const gstRate = cleanRate(d.gst_rate ?? 0, "GST RATE (%)");
  const cgstRate = d.cgst_rate !== undefined && d.cgst_rate !== "" && d.cgst_rate !== null
    ? cleanRate(d.cgst_rate, "CGST RATE (%)")
    : gstEngine.round3(gstRate / 2);
  const sgstRate = d.sgst_rate !== undefined && d.sgst_rate !== "" && d.sgst_rate !== null
    ? cleanRate(d.sgst_rate, "SGST RATE (%)")
    : gstEngine.round3(gstRate / 2);
  const igstRate = d.igst_rate !== undefined && d.igst_rate !== "" && d.igst_rate !== null
    ? cleanRate(d.igst_rate, "IGST RATE (%)")
    : gstRate;
  const cessRate = d.cess_rate !== undefined && d.cess_rate !== "" && d.cess_rate !== null
    ? cleanRate(d.cess_rate, "CESS RATE (%)")
    : 0;
  if (Math.abs((cgstRate + sgstRate) - gstRate) > 0.01) {
    throw httpErr(400, `CGST (${cgstRate}%) + SGST (${sgstRate}%) MUST EQUAL GST RATE (${gstRate}%)`);
  }
  if (Math.abs(igstRate - gstRate) > 0.01) {
    throw httpErr(400, `IGST (${igstRate}%) MUST EQUAL GST RATE (${gstRate}%)`);
  }
  const effectiveFrom = cleanDate(d.effective_from) || fallbackFrom;
  const effectiveTo = cleanDate(d.effective_to) ?? fallbackTo;
  if (!effectiveFrom) throw httpErr(400, "RATE EFFECTIVE FROM DATE IS REQUIRED");
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw httpErr(400, "RATE EFFECTIVE TO CANNOT BE EARLIER THAN EFFECTIVE FROM");
  }
  return {
    gst_rate: gstRate,
    cgst_rate: cgstRate,
    sgst_rate: sgstRate,
    igst_rate: igstRate,
    cess_rate: cessRate,
    notification_number: cleanText(d.notification_number || fallbackNotif, 80),
    notification_date: cleanDate(d.notification_date) || fallbackNotifDate,
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
    remarks: cleanText(d.remarks, 400)
  };
}

async function resolveTaxLedgers(pool, cid) {
  const r = await pool.query(
    `SELECT id, gl_code, account_name, account_type
     FROM public.gl_accounts
     WHERE company_id = $1 AND status = 'ACTIVE' AND is_group = FALSE`,
    [cid]
  );
  const rows = r.rows || [];
  const pick = (code, re) => rows.find(x => x.gl_code === code) || rows.find(x => re.test(x.account_name)) || null;
  return {
    inputCgst: pick("1400-001", /gst.*input.*cgst|input.*cgst/i),
    inputSgst: pick("1400-002", /gst.*input.*sgst|input.*sgst/i),
    inputIgst: pick("1400-003", /gst.*input.*igst|input.*igst/i),
    inputCess: pick("1400-005", /gst.*input.*cess|input.*cess/i),
    outputCgst: pick("2300-001", /gst.*output.*cgst|output.*cgst/i),
    outputSgst: pick("2300-002", /gst.*output.*sgst|output.*sgst/i),
    outputIgst: pick("2300-003", /gst.*output.*igst|output.*igst/i),
    outputCess: pick("2300-007", /gst.*output.*cess|output.*cess/i)
  };
}

async function fetchClassificationsWithRates(pool, cid, filters = {}) {
  const params = [cid];
  const where = ["c.company_id = $1"];
  if (filters.status === "ACTIVE") where.push("c.is_active = TRUE");
  else if (filters.status === "INACTIVE") where.push("c.is_active = FALSE");
  if (filters.supply_nature && gstEngine.SUPPLY_NATURES.includes(filters.supply_nature)) {
    params.push(filters.supply_nature);
    where.push(`c.supply_nature = $${params.length}`);
  }
  if (filters.transaction_nature && gstEngine.TRANSACTION_NATURES.includes(filters.transaction_nature)) {
    params.push(filters.transaction_nature);
    where.push(`(c.transaction_nature = $${params.length} OR c.transaction_nature = 'BOTH')`);
  }
  if (filters.q) {
    params.push("%" + filters.q.replace(/[%_]/g, "\\$&") + "%");
    where.push(`(c.classification_code ILIKE $${params.length} OR c.classification_name ILIKE $${params.length} OR c.hsn_code ILIKE $${params.length} OR c.sac_code ILIKE $${params.length})`);
  }
  const cRes = await pool.query(
    `SELECT c.* FROM public.gst_classifications c WHERE ${where.join(" AND ")} ORDER BY c.classification_code ASC`,
    params
  );
  const rRes = await pool.query(
    `SELECT * FROM public.gst_classification_rates WHERE company_id = $1 ORDER BY gst_classification_id, effective_from DESC, id DESC`,
    [cid]
  );
  const ratesByClass = new Map();
  for (const r of rRes.rows) {
    const k = String(r.gst_classification_id);
    if (!ratesByClass.has(k)) ratesByClass.set(k, []);
    ratesByClass.get(k).push(r);
  }
  const asOfDate = filters.as_of_date || new Date().toISOString().slice(0, 10);
  return cRes.rows.map(c => {
    const rates = ratesByClass.get(String(c.id)) || [];
    const currentRate = gstEngine.resolveEffectiveRate(rates, asOfDate);
    return {
      ...c,
      rates,
      current_rate: currentRate,
      gst_rate: currentRate ? Number(currentRate.gst_rate) : (c.gst_treatment === "TAXABLE" || c.gst_treatment === "ZERO_RATED" ? null : 0),
      cgst_rate: currentRate ? Number(currentRate.cgst_rate) : 0,
      sgst_rate: currentRate ? Number(currentRate.sgst_rate) : 0,
      igst_rate: currentRate ? Number(currentRate.igst_rate) : 0,
      cess_rate: currentRate ? Number(currentRate.cess_rate) : 0
    };
  });
}

async function computeVoucherPayload(pool, cid, payload) {
  const voucherType = pickEnum(payload.voucher_type, ["PURCHASE", "SALES"], "VOUCHER TYPE");
  const transactionDate = cleanDate(payload.voucher_date) || cleanDate(payload.invoice_date) || new Date().toISOString().slice(0, 10);
  const invoiceDate = cleanDate(payload.invoice_date) || transactionDate;
  const partyLedgerId = cleanText(payload.party_ledger_id, 64);
  if (!UUID_RE.test(partyLedgerId)) throw httpErr(400, "VALID PARTY LEDGER IS REQUIRED");

  const compRes = await pool.query("SELECT gstin, state_code, registered_state FROM public.company_master WHERE company_id = $1 LIMIT 1", [cid]).catch(() => ({ rows: [] }));
  const company = compRes.rows[0] || {};
  const companyGstinInfo = gstEngine.validateGstin(company.gstin || "");
  const companyStateCode = String(companyGstinInfo.stateCode || company.state_code || "").trim();

  const partyGstinInfo = gstEngine.validateGstin(payload.party_gstin || "");
  const supplierStateCode = voucherType === "SALES"
    ? (cleanText(payload.supplier_state_code, 2) || companyStateCode || partyGstinInfo.stateCode)
    : (cleanText(payload.supplier_state_code, 2) || partyGstinInfo.stateCode || companyStateCode);
  const placeOfSupplyStateCode = cleanText(payload.place_of_supply_state_code, 2)
    || (voucherType === "SALES" ? (partyGstinInfo.stateCode || companyStateCode) : (companyStateCode || partyGstinInfo.stateCode));
  if (!placeOfSupplyStateCode || !gstEngine.INDIA_STATES[placeOfSupplyStateCode]) {
    throw httpErr(400, "SELECT A VALID PLACE OF SUPPLY STATE");
  }

  const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
  if (!rawLines.length) throw httpErr(400, "ADD AT LEAST ONE VOUCHER LINE");

  const ledgerIds = [...new Set([partyLedgerId, ...rawLines.map(l => cleanText(l.ledger_id, 64)).filter(Boolean)])];
  if (ledgerIds.some(id => !UUID_RE.test(id))) throw httpErr(400, "ALL VOUCHER LINES MUST SELECT A VALID POSTING LEDGER");

  const [ledgerRes, classList, taxLedgers] = await Promise.all([
    pool.query(
      `SELECT id, gl_code, account_name, account_type, is_group, status, gst_applicable,
              default_gst_classification_id, default_itc_treatment
       FROM public.gl_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
      [cid, ledgerIds]
    ),
    fetchClassificationsWithRates(pool, cid, { status: "ALL", as_of_date: transactionDate }),
    resolveTaxLedgers(pool, cid)
  ]);

  const ledgerMap = new Map(ledgerRes.rows.map(r => [r.id, r]));
  const partyLedger = ledgerMap.get(partyLedgerId);
  if (!partyLedger || partyLedger.is_group || partyLedger.status !== "ACTIVE") {
    throw httpErr(400, "PARTY LEDGER MUST BE AN ACTIVE POSTING LEDGER");
  }
  const classMap = new Map(classList.map(c => [String(c.id), c]));

  const lineCalculations = [];
  let taxableTotal = 0, cgstTotal = 0, sgstTotal = 0, igstTotal = 0, cessTotal = 0, rcmTaxTotal = 0, invoiceTotal = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    const ledger = ledgerMap.get(cleanText(ln.ledger_id, 64));
    if (!ledger || ledger.is_group || ledger.status !== "ACTIVE") {
      throw httpErr(400, `Line ${i + 1}: Select an active posting ledger.`);
    }
    const chosenClassId = String(ln.gst_classification_id || ledger.default_gst_classification_id || "").trim();
    if (!chosenClassId) {
      throw httpErr(400, `Line ${i + 1} (${ledger.gl_code}): Select a GST Classification.`);
    }
    const cls = classMap.get(chosenClassId);
    if (!cls) throw httpErr(400, `Line ${i + 1}: Selected GST Classification not found.`);

    const rateRecord = gstEngine.resolveEffectiveRate(cls.rates || [], transactionDate);
    const calc = gstEngine.calculateVoucherLine({
      voucherType,
      transactionDate,
      taxableValue: ln.taxable_value,
      classification: cls,
      rateRecord,
      supplierStateCode,
      placeOfSupplyStateCode,
      partyGstinInfo,
      ledgerDefaultItc: ledger.default_itc_treatment,
      lineOverrideItc: ln.itc_eligibility_override || "",
      lineOverrideRcm: ln.rcm_override || "",
      requestedClaimPct: ln.itc_claim_pct
    });
    if (calc.taxable_value <= 0) throw httpErr(400, `Line ${i + 1}: Taxable value must be greater than 0.`);

    const overrideApplied = Boolean(ledger.default_gst_classification_id && String(ledger.default_gst_classification_id) !== String(cls.id));
    lineCalculations.push({
      line_no: i + 1,
      ledger_id: ledger.id,
      ledger_code: ledger.gl_code,
      ledger_name: ledger.account_name,
      gst_classification_id: cls.id,
      classification_code: cls.classification_code,
      classification_name: cls.classification_name,
      override_applied: overrideApplied,
      ...calc
    });

    taxableTotal = gstEngine.round2(taxableTotal + calc.taxable_value);
    cgstTotal = gstEngine.round2(cgstTotal + calc.cgst_amount);
    sgstTotal = gstEngine.round2(sgstTotal + calc.sgst_amount);
    igstTotal = gstEngine.round2(igstTotal + calc.igst_amount);
    cessTotal = gstEngine.round2(cessTotal + calc.cess_amount);
    if (calc.rcm_status === "YES") rcmTaxTotal = gstEngine.round2(rcmTaxTotal + calc.total_tax);
    invoiceTotal = gstEngine.round2(invoiceTotal + calc.party_line_amount);
  }

  const supplyScope = gstEngine.determineSupplyScope({
    supplierStateCode,
    placeOfSupplyStateCode,
    gstTreatment: lineCalculations[0]?.gst_treatment
  });
  const postingResult = gstEngine.buildVoucherPostings({
    voucherType,
    partyLedger,
    lineCalculations,
    taxLedgers
  });

  // Attach ledger code/name labels to postings for clean UI preview
  const allLedgerLookup = new Map([...ledgerMap.entries()]);
  Object.values(taxLedgers).filter(Boolean).forEach(t => allLedgerLookup.set(t.id, t));
  const postingsLabeled = postingResult.postings.map(p => {
    const l = allLedgerLookup.get(p.ledger_id);
    return { ...p, gl_code: l?.gl_code || "", account_name: l?.account_name || "" };
  });

  return {
    voucher_type: voucherType,
    voucher_date: transactionDate,
    invoice_date: invoiceDate,
    party_ledger_id: partyLedger.id,
    party_ledger_code: partyLedger.gl_code,
    party_ledger_name: partyLedger.account_name,
    party_gstin: partyGstinInfo.gstin,
    party_gstin_validation: partyGstinInfo,
    supplier_state_code: supplierStateCode,
    supplier_state_name: gstEngine.INDIA_STATES[supplierStateCode] || "",
    place_of_supply_state_code: placeOfSupplyStateCode,
    place_of_supply_label: `${placeOfSupplyStateCode} - ${gstEngine.INDIA_STATES[placeOfSupplyStateCode] || ""}`,
    supply_scope: supplyScope,
    taxable_total: taxableTotal,
    cgst_total: cgstTotal,
    sgst_total: sgstTotal,
    igst_total: igstTotal,
    cess_total: cessTotal,
    rcm_tax_total: rcmTaxTotal,
    invoice_total: invoiceTotal,
    lines: lineCalculations,
    postings: postingsLabeled,
    total_debit: postingResult.totalDr,
    total_credit: postingResult.totalCr
  };
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId, hasCompanyAccess } = ctx;
  const isGstRoute = urlPath.startsWith("/api/finance/gst-classifications");
  const isVoucherRoute = urlPath.startsWith("/api/finance/vouchers");
  if (!isGstRoute && !isVoucherRoute) return false;

  try {
    await ensureSchema(pool);
    const { cid, fy } = await resolveContext(req, user, session, pool, resolveAuthorizedCompanyId, hasCompanyAccess);
    const actor = Number(user?.user_id) || null;

    // =========================================================
    // GST-001 · GST CLASSIFICATION MASTER
    // =========================================================
    if (isGstRoute) {
      const base = "/api/finance/gst-classifications";

      if (req.method === "GET" && urlPath === base + "/meta") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
        return sendJson(res, 200, {
          success: true,
          states: gstEngine.INDIA_STATES,
          supplyNatures: gstEngine.SUPPLY_NATURES,
          transactionNatures: gstEngine.TRANSACTION_NATURES,
          gstTreatments: gstEngine.GST_TREATMENTS,
          rcmOptions: gstEngine.RCM_OPTIONS,
          itcOptions: gstEngine.ITC_OPTIONS,
          sec175Options: gstEngine.SEC175_OPTIONS,
          taxLiabilities: gstEngine.TAX_LIABILITIES,
          posTreatments: gstEngine.POS_TREATMENTS,
          invoiceTypes: gstEngine.INVOICE_TYPES
        });
      }

      if (req.method === "GET" && urlPath === base + "/audit-log") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST AUDIT VIEW DENIED");
        const r = await pool.query(
          `SELECT a.*, u.username AS changed_by_name
           FROM public.gst_classification_audit_log a
           LEFT JOIN public.user_master u ON u.user_id = a.changed_by
           WHERE a.company_id = $1
           ORDER BY a.changed_at DESC, a.id DESC
           LIMIT 200`,
          [cid]
        );
        return sendJson(res, 200, { success: true, logs: r.rows });
      }

      if (req.method === "GET" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const items = await fetchClassificationsWithRates(pool, cid, {
          status: String(u.searchParams.get("status") || "ALL").toUpperCase(),
          supply_nature: String(u.searchParams.get("supply_nature") || "").toUpperCase(),
          transaction_nature: String(u.searchParams.get("transaction_nature") || "").toUpperCase(),
          q: String(u.searchParams.get("q") || "").trim(),
          as_of_date: cleanDate(u.searchParams.get("as_of_date")) || new Date().toISOString().slice(0, 10)
        });
        const keys = ["ENTRY", "EDIT", "ACTIVATE", "DEACTIVATE"];
        const perms = await Promise.all(keys.map(a => permit(pool, user, cid, "FIN_GST_CLASSIFICATION", a)));
        return sendJson(res, 200, {
          success: true,
          companyId: cid,
          financialYear: fy,
          classifications: items,
          states: gstEngine.INDIA_STATES,
          permissions: { canCreate: perms[0], canEdit: perms[1], canActivate: perms[2], canDeactivate: perms[3] }
        });
      }

      if (req.method === "POST" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "GST CLASSIFICATION CREATE DENIED");
        const d = await readBody(req);
        const val = validateClassificationPayload(d, false);
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock($1)", [88050000 + (cid % 100000)]);
          const maxRes = await client.query(
            `SELECT COALESCE(MAX(NULLIF(regexp_replace(classification_code, '\\D', '', 'g'), '')::BIGINT), 0) AS max_num
             FROM public.gst_classifications WHERE company_id = $1`,
            [cid]
          );
          const nextNum = Number(maxRes.rows[0]?.max_num || 0) + 1;
          const code = "GSTC-" + String(nextNum).padStart(4, "0");

          const ins = await client.query(
            `INSERT INTO public.gst_classifications (
               company_id, classification_code, classification_name, description, is_active,
               supply_nature, transaction_nature, gst_treatment, hsn_code, sac_code,
               rcm_applicable, itc_eligibility, section_17_5_applicable, section_17_5_note,
               place_of_supply_treatment, tax_liability, applicable_invoice_type,
               cgst_act_section, cgst_rules, notification_number, notification_date,
               effective_from, effective_to, created_by, updated_by
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$24
             ) RETURNING *`,
            [
              cid, code, val.classification_name, val.description, val.is_active,
              val.supply_nature, val.transaction_nature, val.gst_treatment, val.hsn_code, val.sac_code,
              val.rcm_applicable, val.itc_eligibility, val.section_17_5_applicable, val.section_17_5_note,
              val.place_of_supply_treatment, val.tax_liability, val.applicable_invoice_type,
              val.cgst_act_section, val.cgst_rules, val.notification_number, val.notification_date,
              val.effective_from, val.effective_to, actor
            ]
          );
          const created = ins.rows[0];
          let createdRate = null;
          if (val.initialRate) {
            const rr = val.initialRate;
            const rIns = await client.query(
              `INSERT INTO public.gst_classification_rates (
                 company_id, gst_classification_id, gst_rate, cgst_rate, sgst_rate, igst_rate, cess_rate,
                 notification_number, notification_date, effective_from, effective_to, remarks, created_by
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
              [cid, created.id, rr.gst_rate, rr.cgst_rate, rr.sgst_rate, rr.igst_rate, rr.cess_rate, rr.notification_number, rr.notification_date, rr.effective_from, rr.effective_to, rr.remarks || "Initial rate on creation", actor]
            );
            createdRate = rIns.rows[0];
          }
          await writeAudit(client, { cid, entityType: "CLASSIFICATION", entityId: created.id, action: "CREATE", afterData: { ...created, initialRate: createdRate }, actor });
          await client.query("COMMIT");
          return sendJson(res, 201, { success: true, classification: { ...created, current_rate: createdRate, rates: createdRate ? [createdRate] : [] }, message: `Created ${code} · ${created.classification_name}.` });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }

      const idMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/(\d+)(?:\/(rates|status|effective-rate))?$/);
      if (idMatch) {
        const clsId = Number(idMatch[1]);
        const sub = idMatch[2] || "";

        if (req.method === "GET" && sub === "effective-rate") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
          const txDate = cleanDate(new URL(req.url, "http://localhost").searchParams.get("date")) || new Date().toISOString().slice(0, 10);
          const rRes = await pool.query(
            "SELECT * FROM public.gst_classification_rates WHERE company_id=$1 AND gst_classification_id=$2 ORDER BY effective_from DESC, id DESC",
            [cid, clsId]
          );
          const rate = gstEngine.resolveEffectiveRate(rRes.rows, txDate);
          return sendJson(res, 200, { success: true, asOfDate: txDate, rate });
        }

        if (req.method === "POST" && sub === "rates") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "GST RATE EDIT DENIED");
          const d = await readBody(req);
          const rr = validateRatePayload(d);
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            const cRes = await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=$2", [cid, clsId]);
            if (!cRes.rowCount) throw httpErr(404, "GST CLASSIFICATION NOT FOUND");
            const rIns = await client.query(
              `INSERT INTO public.gst_classification_rates (
                 company_id, gst_classification_id, gst_rate, cgst_rate, sgst_rate, igst_rate, cess_rate,
                 notification_number, notification_date, effective_from, effective_to, remarks, created_by
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
              [cid, clsId, rr.gst_rate, rr.cgst_rate, rr.sgst_rate, rr.igst_rate, rr.cess_rate, rr.notification_number, rr.notification_date, rr.effective_from, rr.effective_to, rr.remarks, actor]
            );
            await writeAudit(client, { cid, entityType: "RATE", entityId: rIns.rows[0].id, action: "RATE_ADD", afterData: rIns.rows[0], actor });
            await client.query("COMMIT");
            return sendJson(res, 201, { success: true, rate: rIns.rows[0], message: `Added effective-date rate ${rr.gst_rate}% from ${rr.effective_from}.` });
          } catch (e) {
            await client.query("ROLLBACK").catch(() => {});
            throw e;
          } finally {
            client.release();
          }
        }

        if (req.method === "PATCH" && !sub) {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "GST CLASSIFICATION EDIT DENIED");
          const d = await readBody(req);
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            const oldRes = await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=$2", [cid, clsId]);
            if (!oldRes.rowCount) throw httpErr(404, "GST CLASSIFICATION NOT FOUND");
            const prev = oldRes.rows[0];
            const val = validateClassificationPayload({ ...prev, ...d }, true);
            const upd = await client.query(
              `UPDATE public.gst_classifications
               SET classification_name=$3, description=$4, is_active=$5,
                   supply_nature=$6, transaction_nature=$7, gst_treatment=$8, hsn_code=$9, sac_code=$10,
                   rcm_applicable=$11, itc_eligibility=$12, section_17_5_applicable=$13, section_17_5_note=$14,
                   place_of_supply_treatment=$15, tax_liability=$16, applicable_invoice_type=$17,
                   cgst_act_section=$18, cgst_rules=$19, notification_number=$20, notification_date=$21,
                   effective_from=$22, effective_to=$23, updated_by=$24, updated_at=NOW()
               WHERE company_id=$1 AND id=$2 RETURNING *`,
              [
                cid, clsId, val.classification_name, val.description, val.is_active,
                val.supply_nature, val.transaction_nature, val.gst_treatment, val.hsn_code, val.sac_code,
                val.rcm_applicable, val.itc_eligibility, val.section_17_5_applicable, val.section_17_5_note,
                val.place_of_supply_treatment, val.tax_liability, val.applicable_invoice_type,
                val.cgst_act_section, val.cgst_rules, val.notification_number, val.notification_date,
                val.effective_from, val.effective_to, actor
              ]
            );
            await writeAudit(client, { cid, entityType: "CLASSIFICATION", entityId: clsId, action: "UPDATE", beforeData: prev, afterData: upd.rows[0], actor });
            await client.query("COMMIT");
            return sendJson(res, 200, { success: true, classification: upd.rows[0], message: `Updated ${upd.rows[0].classification_code}.` });
          } catch (e) {
            await client.query("ROLLBACK").catch(() => {});
            throw e;
          } finally {
            client.release();
          }
        }

        if (req.method === "POST" && sub === "status") {
          const d = await readBody(req);
          const nextActive = d.is_active === true || String(d.status || "").toUpperCase() === "ACTIVE";
          const actionPerm = nextActive ? "ACTIVATE" : "DEACTIVATE";
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", actionPerm)) return deny(res, 403, `GST CLASSIFICATION ${actionPerm} DENIED`);
          const upd = await pool.query(
            "UPDATE public.gst_classifications SET is_active=$3, updated_by=$4, updated_at=NOW() WHERE company_id=$1 AND id=$2 RETURNING *",
            [cid, clsId, nextActive, actor]
          );
          if (!upd.rowCount) return deny(res, 404, "GST CLASSIFICATION NOT FOUND");
          await writeAudit(pool, { cid, entityType: "CLASSIFICATION", entityId: clsId, action: actionPerm, afterData: { is_active: nextActive }, actor });
          return sendJson(res, 200, { success: true, classification: upd.rows[0] });
        }
      }

      return deny(res, 404, "GST CLASSIFICATION ENDPOINT NOT FOUND");
    }

    // =========================================================
    // PURCHASE & SALES VOUCHERS + GST TRANSACTION REGISTER
    // =========================================================
    if (isVoucherRoute) {
      const base = "/api/finance/vouchers";

      if (req.method === "GET" && urlPath === base + "/gst-register") {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "GST TRANSACTION REGISTER VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const vType = String(u.searchParams.get("voucher_type") || "").toUpperCase();
        const params = [cid];
        const where = ["t.company_id = $1"];
        if (vType === "PURCHASE" || vType === "SALES") {
          params.push(vType);
          where.push(`t.voucher_type = $${params.length}`);
        }
        const r = await pool.query(
          `SELECT t.*, v.voucher_no, v.status AS voucher_status,
                  g.gl_code, g.account_name AS ledger_name,
                  c.classification_code, c.classification_name
           FROM public.gst_transaction_details t
           JOIN public.finance_vouchers v ON v.id = t.voucher_id
           JOIN public.gl_accounts g ON g.id = t.ledger_id
           JOIN public.gst_classifications c ON c.id = t.gst_classification_id
           WHERE ${where.join(" AND ")}
           ORDER BY t.transaction_date DESC, t.id DESC
           LIMIT 300`,
          params
        );
        return sendJson(res, 200, { success: true, transactions: r.rows });
      }

      if (req.method === "POST" && urlPath === base + "/calculate") {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "VOUCHER CALCULATION VIEW DENIED");
        const d = await readBody(req);
        const calc = await computeVoucherPayload(pool, cid, d);
        return sendJson(res, 200, { success: true, calculation: calc });
      }

      if (req.method === "GET" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "VOUCHER VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const vType = String(u.searchParams.get("voucher_type") || "").toUpperCase();
        const params = [cid];
        const where = ["v.company_id = $1"];
        if (vType === "PURCHASE" || vType === "SALES") {
          params.push(vType);
          where.push(`v.voucher_type = $${params.length}`);
        }
        const r = await pool.query(
          `SELECT v.*, g.gl_code AS party_ledger_code, g.account_name AS party_ledger_name
           FROM public.finance_vouchers v
           LEFT JOIN public.gl_accounts g ON g.id = v.party_ledger_id
           WHERE ${where.join(" AND ")}
           ORDER BY v.voucher_date DESC, v.id DESC
           LIMIT 200`,
          params
        );
        return sendJson(res, 200, { success: true, companyId: cid, financialYear: fy, vouchers: r.rows });
      }

      if (req.method === "POST" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "ENTRY")) return deny(res, 403, "VOUCHER CREATE DENIED");
        const d = await readBody(req);
        const invoiceNumber = cleanText(d.invoice_number, 64);
        if (!invoiceNumber) throw httpErr(400, "INVOICE NUMBER IS REQUIRED");
        const calc = await computeVoucherPayload(pool, cid, d);

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock($1)", [88060000 + (cid % 100000)]);
          const prefix = `${calc.voucher_type === "PURCHASE" ? "PUR" : "SAL"}-${fy}-`;
          const maxRes = await client.query(
            `SELECT COALESCE(MAX(NULLIF(regexp_replace(voucher_no, '^.*-', ''), '')::BIGINT), 0) AS max_num
             FROM public.finance_vouchers WHERE company_id = $1 AND voucher_no LIKE $2`,
            [cid, prefix + "%"]
          );
          const vNo = prefix + String(Number(maxRes.rows[0]?.max_num || 0) + 1).padStart(4, "0");

          const vIns = await client.query(
            `INSERT INTO public.finance_vouchers (
               company_id, financial_year, voucher_type, voucher_no, voucher_date, invoice_number, invoice_date,
               party_id, party_ledger_id, party_name, party_gstin, supplier_state_code, place_of_supply_state_code,
               supply_scope, taxable_total, cgst_total, sgst_total, igst_total, cess_total, rcm_tax_total,
               invoice_total, narration, status, created_by
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,'POSTED',$23)
             RETURNING *`,
            [
              cid, fy, calc.voucher_type, vNo, calc.voucher_date, invoiceNumber, calc.invoice_date,
              d.party_id ? Number(d.party_id) || null : null, calc.party_ledger_id, cleanText(d.party_name || calc.party_ledger_name, 180),
              calc.party_gstin, calc.supplier_state_code, calc.place_of_supply_state_code, calc.supply_scope,
              calc.taxable_total, calc.cgst_total, calc.sgst_total, calc.igst_total, calc.cess_total,
              calc.rcm_tax_total, calc.invoice_total, cleanText(d.narration, 1000), actor
            ]
          );
          const voucher = vIns.rows[0];

          for (const p of calc.postings) {
            await client.query(
              `INSERT INTO public.finance_voucher_postings (
                 company_id, voucher_id, line_no, ledger_id, debit_amount, credit_amount, posting_type, narration
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [cid, voucher.id, p.line_no, p.ledger_id, p.debit_amount, p.credit_amount, p.posting_type, p.narration]
            );
            await client.query(
              `INSERT INTO public.gl_account_usage (company_id, gl_account_id, financial_year, source_module, source_record_id)
               VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
              [cid, p.ledger_id, fy, `${calc.voucher_type}_VOUCHER`, String(voucher.id)]
            );
          }

          for (const ln of calc.lines) {
            await client.query(
              `INSERT INTO public.gst_transaction_details (
                 company_id, financial_year, voucher_id, voucher_type, ledger_id, gst_classification_id, gst_rate_id,
                 counterparty_gstin, gstin_validation_status, hsn_sac_code, supply_nature, gst_treatment,
                 taxable_value, gst_rate, cgst_rate, sgst_rate, igst_rate, cess_rate,
                 cgst_amount, sgst_amount, igst_amount, cess_amount, rcm_status, itc_eligibility,
                 section_17_5_flag, itc_decision_reason, itc_claimed_amount, place_of_supply, supply_scope,
                 invoice_number, invoice_date, transaction_date, gstr2b_match_status, override_applied
               ) VALUES (
                 $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,'PENDING',$33
               )`,
              [
                cid, fy, voucher.id, calc.voucher_type, ln.ledger_id, ln.gst_classification_id, ln.gst_rate_id,
                calc.party_gstin, calc.party_gstin_validation.status, ln.hsn_sac_code, ln.supply_nature, ln.gst_treatment,
                ln.taxable_value, ln.gst_rate, ln.cgst_rate, ln.sgst_rate, ln.igst_rate, ln.cess_rate,
                ln.cgst_amount, ln.sgst_amount, ln.igst_amount, ln.cess_amount, ln.rcm_status, ln.itc_eligibility,
                ln.section_17_5_flag, ln.itc_decision_reason, ln.itc_claimed_amount, calc.place_of_supply_label, calc.supply_scope,
                invoiceNumber, calc.invoice_date, calc.voucher_date, ln.override_applied
              ]
            );
          }

          await writeAudit(client, { cid, entityType: "VOUCHER", entityId: voucher.id, action: "CREATE", afterData: { voucher_no: vNo, voucher_type: calc.voucher_type, invoice_total: calc.invoice_total }, actor });
          await client.query("COMMIT");
          return sendJson(res, 201, { success: true, voucher, calculation: calc, message: `Posted ${vNo} (Dr ${calc.total_debit.toFixed(2)} = Cr ${calc.total_credit.toFixed(2)}).` });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }

      const vMatch = urlPath.match(/^\/api\/finance\/vouchers\/(\d+)(?:\/(cancel))?$/);
      if (vMatch) {
        const vid = Number(vMatch[1]);
        if (req.method === "GET" && !vMatch[2]) {
          if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "VOUCHER VIEW DENIED");
          const vRes = await pool.query("SELECT * FROM public.finance_vouchers WHERE company_id=$1 AND id=$2", [cid, vid]);
          if (!vRes.rowCount) return deny(res, 404, "VOUCHER NOT FOUND");
          const [pRes, tRes] = await Promise.all([
            pool.query(
              `SELECT p.*, g.gl_code, g.account_name
               FROM public.finance_voucher_postings p JOIN public.gl_accounts g ON g.id = p.ledger_id
               WHERE p.company_id=$1 AND p.voucher_id=$2 ORDER BY p.line_no ASC`,
              [cid, vid]
            ),
            pool.query(
              `SELECT t.*, g.gl_code, g.account_name AS ledger_name, c.classification_code, c.classification_name
               FROM public.gst_transaction_details t
               JOIN public.gl_accounts g ON g.id = t.ledger_id
               JOIN public.gst_classifications c ON c.id = t.gst_classification_id
               WHERE t.company_id=$1 AND t.voucher_id=$2 ORDER BY t.id ASC`,
              [cid, vid]
            )
          ]);
          return sendJson(res, 200, { success: true, voucher: vRes.rows[0], postings: pRes.rows, gstTransactions: tRes.rows });
        }
        if (req.method === "POST" && vMatch[2] === "cancel") {
          if (!await permit(pool, user, cid, "FIN_VOUCHERS", "DEACTIVATE")) return deny(res, 403, "VOUCHER CANCEL DENIED");
          const upd = await pool.query(
            "UPDATE public.finance_vouchers SET status='CANCELLED', updated_at=NOW() WHERE company_id=$1 AND id=$2 AND status='POSTED' RETURNING *",
            [cid, vid]
          );
          if (!upd.rowCount) return deny(res, 404, "POSTED VOUCHER NOT FOUND");
          await writeAudit(pool, { cid, entityType: "VOUCHER", entityId: vid, action: "CANCEL", afterData: { voucher_no: upd.rows[0].voucher_no, status: "CANCELLED" }, actor });
          return sendJson(res, 200, { success: true, voucher: upd.rows[0], message: `Cancelled ${upd.rows[0].voucher_no}.` });
        }
      }

      return deny(res, 404, "VOUCHER ENDPOINT NOT FOUND");
    }

    return false;
  } catch (e) {
    console.error("[GST MODULE API]", e?.code || "", e?.message || e);
    return deny(res, e.statusCode || 500, e.message || "GST MODULE REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, validateClassificationPayload, validateRatePayload };
