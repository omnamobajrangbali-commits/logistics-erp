"use strict";
const gstEngine = require("./gst-engine");
const { buildGstTemplateWorkbook, parseGstWorkbook } = require("./gst-excel-service");
const excelCache = require("./excel-response-cache");
const gstTabsApi = require("./gst-tabs-api");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let schemaPromise = null;

// Short TTL lookup cache per company — invalidated immediately on any mutation
const lookupCache = new Map();
const LOOKUP_TTL_MS = 60 * 1000;
function invalidateCache(cid) {
  if (cid === undefined) lookupCache.clear();
  else lookupCache.delete(String(cid));
}

function httpErr(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}
function cleanText(v, max = 180) {
  return String(v ?? "").trim().slice(0, max);
}
function cleanDate(v) {
  if (!v) return null;
  return gstEngine.toIsoDate(v) || null;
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

function sendBinary(res, status, contentType, fileName, buf) {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(buf);
  return true;
}

async function ensureSchema(pool) {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    await require("./accountmodule-api").ensureSchema(pool);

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
        nature_of_supply VARCHAR(40) NOT NULL DEFAULT 'OUTWARD_TAXABLE',
        gstr3b_category VARCHAR(16) NOT NULL DEFAULT '3.1(a)',
        gst_treatment VARCHAR(20) NOT NULL CHECK (gst_treatment IN ('TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST', 'ZERO_RATED')),
        hsn_code VARCHAR(20) NOT NULL DEFAULT '',
        sac_code VARCHAR(20) NOT NULL DEFAULT '',
        zero_rated_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        export_sez_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        rcm_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (rcm_applicable IN ('YES', 'NO', 'CONDITIONAL')),
        itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        itc_eligibility VARCHAR(16) NOT NULL DEFAULT 'ELIGIBLE' CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL', 'NOT_APPLICABLE')),
        itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE',
        section_17_5_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (section_17_5_applicable IN ('YES', 'NO', 'CONDITIONAL')),
        section_17_5_note TEXT NOT NULL DEFAULT '',
        itc_restriction_reference TEXT NOT NULL DEFAULT '',
        place_of_supply_treatment VARCHAR(48) NOT NULL DEFAULT 'LOCATION_OF_RECIPIENT',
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

    // Upgrade existing DBs non-destructively (v2 + v3)
    await pool.query(`
      ALTER TABLE public.gst_classifications
        ADD COLUMN IF NOT EXISTS nature_of_supply VARCHAR(40) NOT NULL DEFAULT 'OUTWARD_TAXABLE',
        ADD COLUMN IF NOT EXISTS gstr3b_category VARCHAR(16) NOT NULL DEFAULT '3.1(a)',
        ADD COLUMN IF NOT EXISTS zero_rated_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        ADD COLUMN IF NOT EXISTS export_sez_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        ADD COLUMN IF NOT EXISTS itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        ADD COLUMN IF NOT EXISTS itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE',
        ADD COLUMN IF NOT EXISTS itc_restriction_reference TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS is_non_gst_supply BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS eligible_itc_applicable VARCHAR(8) NOT NULL DEFAULT 'YES',
        ADD COLUMN IF NOT EXISTS schedule_classification VARCHAR(24) NOT NULL DEFAULT 'NONE',
        ADD COLUMN IF NOT EXISTS schedule_clause VARCHAR(48) NOT NULL DEFAULT 'NONE',
        ADD COLUMN IF NOT EXISTS valuation_rule_code VARCHAR(40) NOT NULL DEFAULT 'SEC_15_1_TX_VALUE',
        ADD COLUMN IF NOT EXISTS einvoice_rule_id BIGINT,
        ADD COLUMN IF NOT EXISTS eway_rule_id BIGINT
    `);
    await pool.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_classifications_itc_eligibility_check') THEN
        ALTER TABLE public.gst_classifications DROP CONSTRAINT gst_classifications_itc_eligibility_check;
      END IF;
      ALTER TABLE public.gst_classifications
        ADD CONSTRAINT gst_classifications_itc_eligibility_check
        CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL', 'NOT_APPLICABLE'));
    END $$;`).catch(() => {});
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_valuation_rules (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        rule_code VARCHAR(40) NOT NULL,
        rule_name VARCHAR(160) NOT NULL,
        legal_section VARCHAR(80) NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER,
        updated_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, rule_code)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.gst_einvoice_eway_rules (
        id BIGSERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
        rule_code VARCHAR(32) NOT NULL,
        rule_name VARCHAR(160) NOT NULL,
        rule_category VARCHAR(16) NOT NULL CHECK (rule_category IN ('EINVOICE', 'EWAY_BILL', 'BOTH')),
        einvoice_applicable VARCHAR(12) NOT NULL DEFAULT 'NO' CHECK (einvoice_applicable IN ('YES', 'NO', 'EXEMPT')),
        einvoice_supply_type VARCHAR(16) NOT NULL DEFAULT 'B2B',
        einvoice_doc_type VARCHAR(12) NOT NULL DEFAULT 'INV',
        einvoice_exemption_reason VARCHAR(240) NOT NULL DEFAULT '',
        eway_applicable VARCHAR(12) NOT NULL DEFAULT 'NO' CHECK (eway_applicable IN ('YES', 'NO', 'EXEMPT')),
        eway_threshold_amount NUMERIC(14,2) NOT NULL DEFAULT 50000,
        eway_supply_type VARCHAR(16) NOT NULL DEFAULT 'OUTWARD',
        eway_sub_supply_type VARCHAR(32) NOT NULL DEFAULT 'SUPPLY',
        eway_doc_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
        eway_exempt_reason VARCHAR(240) NOT NULL DEFAULT '',
        legal_reference VARCHAR(120) NOT NULL DEFAULT '',
        effective_from DATE NOT NULL,
        effective_to DATE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER,
        updated_by INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, rule_code),
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
      )
    `);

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
        nature_of_supply VARCHAR(40) NOT NULL DEFAULT '',
        gstr3b_category VARCHAR(16) NOT NULL DEFAULT '',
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
        itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE',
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
    await pool.query(`
      ALTER TABLE public.gst_transaction_details
        ADD COLUMN IF NOT EXISTS nature_of_supply VARCHAR(40) NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS gstr3b_category VARCHAR(16) NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
        ADD COLUMN IF NOT EXISTS itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE',
        ADD COLUMN IF NOT EXISTS is_non_gst_supply BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS schedule_classification VARCHAR(24) NOT NULL DEFAULT 'NONE',
        ADD COLUMN IF NOT EXISTS valuation_rule_code VARCHAR(40) NOT NULL DEFAULT 'SEC_15_1_TX_VALUE',
        ADD COLUMN IF NOT EXISTS itc_reclaimed_4d1 NUMERIC(18,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS itc_ineligible_16_4_pos_4d2 NUMERIC(18,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS reconciliation_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    `);

    const indexes = [
      "CREATE INDEX IF NOT EXISTS idx_gst_classifications_dir_status ON public.gst_classifications (company_id, transaction_nature, is_active, nature_of_supply)",
      "CREATE INDEX IF NOT EXISTS idx_gst_classifications_hsn ON public.gst_classifications (company_id, hsn_code)",
      "CREATE INDEX IF NOT EXISTS idx_gst_classifications_sac ON public.gst_classifications (company_id, sac_code)",
      "CREATE INDEX IF NOT EXISTS idx_gst_classifications_name ON public.gst_classifications (company_id, classification_name)",
      "CREATE INDEX IF NOT EXISTS idx_gst_cls_non_gst_sched ON public.gst_classifications (company_id, is_non_gst_supply, schedule_classification)",
      "CREATE INDEX IF NOT EXISTS idx_gst_cls_val_rule ON public.gst_classifications (company_id, valuation_rule_code)",
      "CREATE INDEX IF NOT EXISTS idx_gst_val_rules_company ON public.gst_valuation_rules (company_id, is_active, is_default DESC)",
      "CREATE INDEX IF NOT EXISTS idx_gst_eie_company ON public.gst_einvoice_eway_rules (company_id, rule_category, is_active)",
      "CREATE INDEX IF NOT EXISTS idx_gst_class_rates_effective ON public.gst_classification_rates (company_id, gst_classification_id, is_active, effective_from DESC)",
      "CREATE INDEX IF NOT EXISTS idx_gst_audit_company_entity ON public.gst_classification_audit_log (company_id, entity_type, changed_at DESC)",
      "CREATE INDEX IF NOT EXISTS idx_ledger_gst_mappings_lookup ON public.ledger_gst_mappings (company_id, ledger_id, is_active, is_default DESC)",
      "CREATE INDEX IF NOT EXISTS idx_ledger_gst_map_cls_ref ON public.ledger_gst_mappings (company_id, gst_classification_id)",
      "CREATE INDEX IF NOT EXISTS idx_finance_vouchers_company_date ON public.finance_vouchers (company_id, financial_year, voucher_type, voucher_date DESC)",
      "CREATE INDEX IF NOT EXISTS idx_finance_voucher_postings_voucher ON public.finance_voucher_postings (company_id, voucher_id)",
      "CREATE INDEX IF NOT EXISTS idx_gst_tx_company_period ON public.gst_transaction_details (company_id, financial_year, voucher_type, transaction_date DESC)",
      "CREATE INDEX IF NOT EXISTS idx_gst_tx_cls_ref ON public.gst_transaction_details (company_id, gst_classification_id)",
      "CREATE INDEX IF NOT EXISTS idx_gst_tx_hsn_sac ON public.gst_transaction_details (company_id, hsn_sac_code)",
      "CREATE INDEX IF NOT EXISTS idx_gst_tx_recon_status ON public.gst_transaction_details (company_id, reconciliation_status, gstr2b_match_status)"
    ];
    for (const sql of indexes) await pool.query(sql).catch(() => {});

    const rbacSql = [
      "INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GST_CLASSIFICATION','FIN','GST Classification (GST-001)','FORM',NULL,30) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE",
      "INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_VOUCHERS','FIN','Purchase & Sales Vouchers (GST)','FORM',NULL,40) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE",
      "INSERT INTO public.erp_resource_actions(resource_code,action_code) SELECT r.rc, a.ac FROM (VALUES('FIN_GST_CLASSIFICATION'),('FIN_VOUCHERS')) r(rc) CROSS JOIN (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE')) a(ac) ON CONFLICT DO NOTHING",
      "INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) SELECT r.company_id,r.role_id,res.rc,a.ac,TRUE,(SELECT user_id FROM public.user_master WHERE is_super_admin=TRUE LIMIT 1) FROM public.erp_roles r CROSS JOIN (VALUES('FIN_GST_CLASSIFICATION'),('FIN_VOUCHERS')) res(rc) CROSS JOIN (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE')) a(ac) WHERE r.is_active=TRUE AND LOWER(TRIM(r.role_name)) IN ('finance','finance admin','admin','administrator') ON CONFLICT(company_id,role_id,resource_code,action_code) DO UPDATE SET is_allowed=TRUE,updated_by=EXCLUDED.updated_by,updated_at=now()"
    ];
    for (const sql of rbacSql) {
      await pool.query(sql).catch(e => console.warn("[GST RBAC META]", e?.message || e));
    }
    await gstTabsApi.ensureTabSchema(pool).catch(e => console.warn("[GST TABS SCHEMA]", e?.message || e));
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

async function ensureDefaultValuationRules(pool, cid) {
  for (const r of gstEngine.DEFAULT_VALUATION_RULES) {
    await pool.query(
      `INSERT INTO public.gst_valuation_rules (company_id, rule_code, rule_name, legal_section, description, is_default, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE)
       ON CONFLICT (company_id, rule_code) DO NOTHING`,
      [cid, r.rule_code, r.rule_name, r.legal_section, r.description, Boolean(r.is_default)]
    ).catch(() => {});
  }
}

function validateValuationRulePayload(d, isUpdate = false) {
  const ruleCode = cleanText(d.rule_code, 40).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  const ruleName = cleanText(d.rule_name, 160);
  if (!isUpdate && !ruleCode) throw httpErr(400, "VALUATION RULE CODE IS REQUIRED");
  if (!ruleName) throw httpErr(400, "VALUATION RULE NAME IS REQUIRED");
  return {
    rule_code: ruleCode,
    rule_name: ruleName,
    legal_section: cleanText(d.legal_section, 80),
    description: cleanText(d.description, 1000),
    is_default: d.is_default === true || String(d.is_default || "").toUpperCase() === "TRUE",
    is_active: d.is_active !== false
  };
}

function validateEieRulePayload(d) {
  const ruleName = cleanText(d.rule_name, 160);
  if (!ruleName) throw httpErr(400, "E-INVOICE / E-WAY BILL RULE NAME IS REQUIRED");
  const ruleCategory = pickEnum(d.rule_category, gstEngine.EINVOICE_EWAY_CATEGORIES, "RULE CATEGORY", "BOTH");
  const einvoiceApplicable = pickEnum(d.einvoice_applicable, ["YES", "NO", "EXEMPT"], "E-INVOICE APPLICABLE", ruleCategory === "EWAY_BILL" ? "NO" : "YES");
  const einvoiceSupplyType = pickEnum(d.einvoice_supply_type, gstEngine.EINVOICE_SUPPLY_TYPES, "E-INVOICE SUPPLY TYPE", "B2B");
  const einvoiceDocType = pickEnum(d.einvoice_doc_type, gstEngine.EINVOICE_DOC_TYPES, "E-INVOICE DOC TYPE", "INV");
  const ewayApplicable = pickEnum(d.eway_applicable, ["YES", "NO", "EXEMPT"], "E-WAY BILL APPLICABLE", ruleCategory === "EINVOICE" ? "NO" : "YES");
  const threshold = Number(d.eway_threshold_amount ?? 50000);
  if (!Number.isFinite(threshold) || threshold < 0) throw httpErr(400, "E-WAY BILL THRESHOLD MUST BE >= 0");
  const ewaySupplyType = pickEnum(d.eway_supply_type, gstEngine.EWAY_SUPPLY_TYPES, "E-WAY SUPPLY TYPE", "OUTWARD");
  const ewaySubSupplyType = pickEnum(d.eway_sub_supply_type, gstEngine.EWAY_SUB_SUPPLY_TYPES, "E-WAY SUB-SUPPLY TYPE", "SUPPLY");
  const ewayDocType = pickEnum(d.eway_doc_type, gstEngine.EWAY_DOC_TYPES, "E-WAY DOC TYPE", "TAX_INVOICE");
  const effectiveFrom = cleanDate(d.effective_from) || new Date().toISOString().slice(0, 10);
  const effectiveTo = cleanDate(d.effective_to);
  if (effectiveTo && effectiveTo < effectiveFrom) throw httpErr(400, "EFFECTIVE TO CANNOT BE EARLIER THAN EFFECTIVE FROM");
  return {
    rule_name: ruleName,
    rule_category: ruleCategory,
    einvoice_applicable: einvoiceApplicable,
    einvoice_supply_type: einvoiceSupplyType,
    einvoice_doc_type: einvoiceDocType,
    einvoice_exemption_reason: cleanText(d.einvoice_exemption_reason, 240),
    eway_applicable: ewayApplicable,
    eway_threshold_amount: gstEngine.round2(threshold),
    eway_supply_type: ewaySupplyType,
    eway_sub_supply_type: ewaySubSupplyType,
    eway_doc_type: ewayDocType,
    eway_exempt_reason: cleanText(d.eway_exempt_reason, 240),
    legal_reference: cleanText(d.legal_reference, 120),
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
    is_active: d.is_active !== false
  };
}

function validateClassificationPayload(d, isUpdate = false) {
  const name = cleanText(d.classification_name, 180);
  if (!name) throw httpErr(400, "GST CLASSIFICATION NAME IS REQUIRED");
  const supplyNature = pickEnum(d.supply_nature, gstEngine.SUPPLY_NATURES, "SUPPLY NATURE");
  const rawDir = String(d.transaction_nature || "").trim().toUpperCase();
  const transactionNature = rawDir === "BOTH" && isUpdate
    ? "BOTH"
    : pickEnum(rawDir, ["OUTWARD", "INWARD"], "DIRECTION (OUTWARD / INWARD)");

  if (transactionNature === "OUTWARD" && String(d.rcm_applicable || "NO").toUpperCase() === "YES") {
    throw httpErr(400, "REVERSE CHARGE (RCM) IS NOT ALLOWED INSIDE OUTWARD SUPPLY CLASSIFICATION");
  }

  // Validate supplied nature_of_supply belongs to direction (when not non-GST)
  const rawNos = String(d.nature_of_supply || "").trim().toUpperCase();
  if (rawNos) {
    const allowedNos = transactionNature === "OUTWARD"
      ? gstEngine.OUTWARD_NATURE_CODES
      : (transactionNature === "INWARD" ? gstEngine.INWARD_NATURE_CODES : gstEngine.ALL_NATURE_OF_SUPPLY_CODES);
    if (!allowedNos.includes(rawNos)) {
      throw httpErr(400, `INVALID NATURE OF SUPPLY "${rawNos}" FOR ${transactionNature}`);
    }
  }

  // Apply deterministic v3 freeze & normalization rules
  const norm = gstEngine.normalizeGst001Rules({
    ...d,
    transaction_nature: transactionNature,
    supply_nature: supplyNature,
    nature_of_supply: rawNos || undefined
  });

  // POS is now maintained at Party/Ledger/Transaction level — keep optional default for backward compatibility
  const posTreatment = gstEngine.POS_TREATMENTS.includes(String(d.place_of_supply_treatment || "").toUpperCase())
    ? String(d.place_of_supply_treatment).toUpperCase()
    : "LOCATION_OF_RECIPIENT";

  // HSN vs SAC strictly tied to GOODS vs SERVICES when tax applies
  if (!norm.frozen_zero_tax) {
    if (supplyNature === "GOODS" && !norm.hsn_code) {
      throw httpErr(400, "HSN CODE IS REQUIRED FOR TAXABLE / ZERO-RATED GOODS");
    }
    if (supplyNature === "SERVICES" && !norm.sac_code) {
      throw httpErr(400, "SAC CODE IS REQUIRED FOR TAXABLE / ZERO-RATED SERVICES");
    }
  }

  const effectiveFrom = cleanDate(d.effective_from);
  const effectiveTo = cleanDate(d.effective_to);
  if (!effectiveFrom) throw httpErr(400, "EFFECTIVE FROM DATE IS REQUIRED (YYYY-MM-DD)");
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw httpErr(400, "EFFECTIVE TO CANNOT BE EARLIER THAN EFFECTIVE FROM");
  }

  const gstr3bCategory = gstEngine.resolveGstr3bCategory({
    transactionNature,
    natureOfSupply: norm.nature_of_supply,
    gstTreatment: norm.gst_treatment,
    rcmApplicable: norm.rcm_applicable,
    itcAvailableClassification: norm.itc_available_classification,
    itcReversalClassification: norm.itc_reversal_classification,
    section175Applicable: norm.section_17_5_applicable,
    isNonGstSupply: norm.is_non_gst_supply
  });
  const restrictionRef = norm.is_non_gst_supply ? "" : cleanText(d.itc_restriction_reference ?? d.section_17_5_note, 400);
  const einvoiceRuleId = d.einvoice_rule_id ? (Number(d.einvoice_rule_id) || null) : null;
  const ewayRuleId = d.eway_rule_id ? (Number(d.eway_rule_id) || null) : null;

  const out = {
    classification_name: name,
    description: cleanText(d.description, 1000),
    is_active: d.is_active !== false,
    supply_nature: supplyNature,
    transaction_nature: transactionNature,
    is_non_gst_supply: norm.is_non_gst_supply,
    eligible_itc_applicable: norm.eligible_itc_applicable,
    nature_of_supply: norm.nature_of_supply,
    gstr3b_category: gstr3bCategory,
    gst_treatment: norm.gst_treatment,
    hsn_code: norm.hsn_code,
    sac_code: norm.sac_code,
    zero_rated_classification: norm.zero_rated_classification,
    export_sez_classification: norm.export_sez_classification,
    rcm_applicable: norm.rcm_applicable,
    itc_available_classification: norm.itc_available_classification,
    itc_eligibility: norm.itc_eligibility,
    itc_reversal_classification: norm.itc_reversal_classification,
    section_17_5_applicable: norm.section_17_5_applicable,
    section_17_5_note: restrictionRef,
    itc_restriction_reference: restrictionRef,
    schedule_classification: norm.schedule_classification,
    schedule_clause: norm.schedule_clause,
    valuation_rule_code: norm.valuation_rule_code,
    einvoice_rule_id: einvoiceRuleId,
    eway_rule_id: ewayRuleId,
    place_of_supply_treatment: posTreatment,
    cgst_act_section: cleanText(d.cgst_act_section, 80),
    cgst_rules: cleanText(d.cgst_rules, 80),
    notification_number: cleanText(d.notification_number, 80),
    notification_date: cleanDate(d.notification_date),
    effective_from: effectiveFrom,
    effective_to: effectiveTo
  };

  // Frozen supplies (Non-GST, Schedule III, Exempt, Nil) force 0% rate
  if (!norm.frozen_zero_tax && (!isUpdate || d.gst_rate !== undefined)) {
    if (d.gst_rate !== undefined && d.gst_rate !== "" && d.gst_rate !== null) {
      out.initialRate = validateRatePayload(d, effectiveFrom, effectiveTo, out.notification_number, out.notification_date);
    } else if (!isUpdate && (norm.gst_treatment === "TAXABLE" || norm.gst_treatment === "ZERO_RATED")) {
      throw httpErr(400, "EFFECTIVE-DATED GST RATE (%) IS REQUIRED FOR TAXABLE / ZERO-RATED CLASSIFICATION");
    }
  }
  return out;
}

function validateRatePayload(d, fallbackFrom = null, fallbackTo = null, fallbackNotif = "", fallbackNotifDate = null) {
  const gstRate = cleanRate(d.gst_rate ?? 0, "GST RATE (%)");
  const cgstRate = d.cgst_rate !== undefined && d.cgst_rate !== "" && d.cgst_rate !== null
    ? cleanRate(d.cgst_rate, "CGST RATE (%)") : gstEngine.round3(gstRate / 2);
  const sgstRate = d.sgst_rate !== undefined && d.sgst_rate !== "" && d.sgst_rate !== null
    ? cleanRate(d.sgst_rate, "SGST RATE (%)") : gstEngine.round3(gstRate / 2);
  const igstRate = d.igst_rate !== undefined && d.igst_rate !== "" && d.igst_rate !== null
    ? cleanRate(d.igst_rate, "IGST RATE (%)") : gstRate;
  const cessRate = d.cess_rate !== undefined && d.cess_rate !== "" && d.cess_rate !== null
    ? cleanRate(d.cess_rate, "CESS RATE (%)") : 0;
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
    gst_rate: gstRate, cgst_rate: cgstRate, sgst_rate: sgstRate, igst_rate: igstRate, cess_rate: cessRate,
    notification_number: cleanText(d.notification_number || fallbackNotif, 80),
    notification_date: cleanDate(d.notification_date) || fallbackNotifDate,
    effective_from: effectiveFrom, effective_to: effectiveTo, remarks: cleanText(d.remarks, 400)
  };
}

function buildFilterWhere(cid, filters = {}, prefix = "c") {
  const params = [cid];
  const where = [`${prefix}.company_id = $1`];
  if (filters.status === "ACTIVE") where.push(`${prefix}.is_active = TRUE`);
  else if (filters.status === "INACTIVE") where.push(`${prefix}.is_active = FALSE`);
  if (filters.supply_nature && gstEngine.SUPPLY_NATURES.includes(filters.supply_nature)) {
    params.push(filters.supply_nature);
    where.push(`${prefix}.supply_nature = $${params.length}`);
  }
  if (filters.transaction_nature && ["OUTWARD", "INWARD", "BOTH"].includes(filters.transaction_nature)) {
    params.push(filters.transaction_nature);
    where.push(`${prefix}.transaction_nature = $${params.length}`);
  }
  if (filters.nature_of_supply && gstEngine.ALL_NATURE_OF_SUPPLY_CODES.includes(filters.nature_of_supply)) {
    params.push(filters.nature_of_supply);
    where.push(`${prefix}.nature_of_supply = $${params.length}`);
  }
  if (filters.q) {
    params.push("%" + filters.q.replace(/[%_]/g, "\\$&") + "%");
    where.push(`(${prefix}.classification_code ILIKE $${params.length} OR ${prefix}.classification_name ILIKE $${params.length} OR ${prefix}.hsn_code ILIKE $${params.length} OR ${prefix}.sac_code ILIKE $${params.length})`);
  }
  return { params, where };
}

// Fast paginated query using LATERAL rate resolution (avoids scanning full rate history table)
async function queryClassificationsPage(pool, cid, filters = {}, { page = 1, limit = 25, all = false } = {}) {
  const asOfDate = cleanDate(filters.as_of_date) || new Date().toISOString().slice(0, 10);
  const { params, where } = buildFilterWhere(cid, filters, "c");
  const countRes = await pool.query(`SELECT COUNT(*)::INT AS total FROM public.gst_classifications c WHERE ${where.join(" AND ")}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const safeLimit = all ? 5000 : Math.min(200, Math.max(1, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const qParams = [...params, asOfDate, safeLimit, offset];
  const asOfIdx = params.length + 1;
  const limIdx = params.length + 2;
  const offIdx = params.length + 3;

  const sql = `
    SELECT c.id, c.company_id, c.classification_code, c.classification_name, c.description, c.is_active,
           c.supply_nature, c.transaction_nature, c.is_non_gst_supply, c.eligible_itc_applicable,
           c.nature_of_supply, c.gstr3b_category, c.gst_treatment,
           c.hsn_code, c.sac_code, c.zero_rated_classification, c.export_sez_classification,
           c.rcm_applicable, c.itc_available_classification, c.itc_eligibility, c.itc_reversal_classification,
           c.section_17_5_applicable, c.section_17_5_note, c.itc_restriction_reference,
           c.schedule_classification, c.schedule_clause, c.valuation_rule_code,
           c.einvoice_rule_id, c.eway_rule_id,
           c.place_of_supply_treatment, c.cgst_act_section, c.cgst_rules, c.notification_number,
           c.notification_date, c.effective_from, c.effective_to, c.created_at, c.updated_at,
           rt.id AS current_rate_id, rt.gst_rate, rt.cgst_rate, rt.sgst_rate, rt.igst_rate, rt.cess_rate,
           rt.effective_from AS rate_effective_from, rt.effective_to AS rate_effective_to
    FROM public.gst_classifications c
    LEFT JOIN LATERAL (
      SELECT r.id, r.gst_rate, r.cgst_rate, r.sgst_rate, r.igst_rate, r.cess_rate, r.effective_from, r.effective_to
      FROM public.gst_classification_rates r
      WHERE r.company_id = c.company_id AND r.gst_classification_id = c.id
        AND r.is_active = TRUE AND r.effective_from <= $${asOfIdx}::date
        AND (r.effective_to IS NULL OR r.effective_to >= $${asOfIdx}::date)
      ORDER BY r.effective_from DESC, r.id DESC LIMIT 1
    ) rt ON TRUE
    WHERE ${where.join(" AND ")}
    ORDER BY c.transaction_nature DESC, c.classification_code ASC
    LIMIT $${limIdx} OFFSET $${offIdx}`;

  const [rowsRes, kpiRes] = await Promise.all([
    pool.query(sql, qParams),
    pool.query(
      `SELECT COUNT(*)::INT AS total,
              COUNT(*) FILTER (WHERE is_active)::INT AS active,
              COUNT(*) FILTER (WHERE transaction_nature = 'OUTWARD')::INT AS outward,
              COUNT(*) FILTER (WHERE transaction_nature = 'INWARD')::INT AS inward,
              COUNT(*) FILTER (WHERE transaction_nature = 'INWARD' AND rcm_applicable <> 'NO')::INT AS rcm,
              COUNT(*) FILTER (WHERE is_non_gst_supply = TRUE)::INT AS non_gst
       FROM public.gst_classifications WHERE company_id = $1`,
      [cid]
    )
  ]);

  const items = rowsRes.rows.map(c => ({
    ...c,
    gst_rate: c.gst_rate !== null && c.gst_rate !== undefined ? Number(c.gst_rate) : (c.gst_treatment === "TAXABLE" || c.gst_treatment === "ZERO_RATED" ? null : 0),
    cgst_rate: c.cgst_rate !== null && c.cgst_rate !== undefined ? Number(c.cgst_rate) : 0,
    sgst_rate: c.sgst_rate !== null && c.sgst_rate !== undefined ? Number(c.sgst_rate) : 0,
    igst_rate: c.igst_rate !== null && c.igst_rate !== undefined ? Number(c.igst_rate) : 0,
    cess_rate: c.cess_rate !== null && c.cess_rate !== undefined ? Number(c.cess_rate) : 0
  }));

  return {
    items,
    pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
    kpis: kpiRes.rows[0] || { total: 0, active: 0, outward: 0, inward: 0, rcm: 0 }
  };
}

async function resolveTaxLedgers(pool, cid) {
  const r = await pool.query(
    `SELECT id, gl_code, account_name, account_type
     FROM public.gl_accounts WHERE company_id = $1 AND status = 'ACTIVE' AND is_group = FALSE`,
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

  const ledgerRes = await pool.query(
    `SELECT id, gl_code, account_name, account_type, is_group, status, gst_applicable,
            default_gst_classification_id, default_itc_treatment
     FROM public.gl_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`,
    [cid, ledgerIds]
  );
  const ledgerMap = new Map(ledgerRes.rows.map(r => [r.id, r]));
  const partyLedger = ledgerMap.get(partyLedgerId);
  if (!partyLedger || partyLedger.is_group || partyLedger.status !== "ACTIVE") {
    throw httpErr(400, "PARTY LEDGER MUST BE AN ACTIVE POSTING LEDGER");
  }

  // Only load the specific GST classifications & rates referenced on this voucher (fast!)
  const neededClsIds = [...new Set(rawLines.map((ln, idx) => {
    const l = ledgerMap.get(cleanText(ln.ledger_id, 64));
    const v = Number(ln.gst_classification_id || l?.default_gst_classification_id || 0);
    if (!Number.isSafeInteger(v) || v <= 0) throw httpErr(400, `Line ${idx + 1}: Select a GST Classification.`);
    return v;
  }))];

  const [clsRes, rateRes, taxLedgers] = await Promise.all([
    pool.query("SELECT * FROM public.gst_classifications WHERE company_id = $1 AND id = ANY($2::bigint[])", [cid, neededClsIds]),
    pool.query("SELECT * FROM public.gst_classification_rates WHERE company_id = $1 AND gst_classification_id = ANY($2::bigint[]) AND is_active = TRUE ORDER BY effective_from DESC, id DESC", [cid, neededClsIds]),
    resolveTaxLedgers(pool, cid)
  ]);

  const classMap = new Map(clsRes.rows.map(c => [String(c.id), c]));
  const ratesByCls = new Map();
  rateRes.rows.forEach(r => {
    const k = String(r.gst_classification_id);
    if (!ratesByCls.has(k)) ratesByCls.set(k, []);
    ratesByCls.get(k).push(r);
  });

  const lineCalculations = [];
  let taxableTotal = 0, cgstTotal = 0, sgstTotal = 0, igstTotal = 0, cessTotal = 0, rcmTaxTotal = 0, invoiceTotal = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    const ledger = ledgerMap.get(cleanText(ln.ledger_id, 64));
    if (!ledger || ledger.is_group || ledger.status !== "ACTIVE") {
      throw httpErr(400, `Line ${i + 1}: Select an active posting ledger.`);
    }
    const chosenClassId = String(ln.gst_classification_id || ledger.default_gst_classification_id || "").trim();
    const cls = classMap.get(chosenClassId);
    if (!cls) throw httpErr(400, `Line ${i + 1}: Selected GST Classification not found.`);

    const rateRecord = gstEngine.resolveEffectiveRate(ratesByCls.get(String(cls.id)) || [], transactionDate);
    const calc = gstEngine.calculateVoucherLine({
      voucherType, transactionDate, taxableValue: ln.taxable_value,
      classification: cls, rateRecord, supplierStateCode, placeOfSupplyStateCode,
      partyGstinInfo, ledgerDefaultItc: ledger.default_itc_treatment,
      lineOverrideItc: ln.itc_eligibility_override || "", lineOverrideRcm: ln.rcm_override || "",
      requestedClaimPct: ln.itc_claim_pct,
      txReconFlag: ln.tx_recon_flag || "",
      valuationRuleOverride: ln.valuation_rule_code || ""
    });
    if (calc.taxable_value <= 0) throw httpErr(400, `Line ${i + 1}: Taxable value must be greater than 0.`);

    lineCalculations.push({
      line_no: i + 1, ledger_id: ledger.id, ledger_code: ledger.gl_code, ledger_name: ledger.account_name,
      gst_classification_id: cls.id, classification_code: cls.classification_code, classification_name: cls.classification_name,
      override_applied: Boolean(ledger.default_gst_classification_id && String(ledger.default_gst_classification_id) !== String(cls.id)),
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

  const supplyScope = gstEngine.determineSupplyScope({ supplierStateCode, placeOfSupplyStateCode, gstTreatment: lineCalculations[0]?.gst_treatment });
  const postingResult = gstEngine.buildVoucherPostings({ voucherType, partyLedger, lineCalculations, taxLedgers });
  const allLedgerLookup = new Map([...ledgerMap.entries()]);
  Object.values(taxLedgers).filter(Boolean).forEach(t => allLedgerLookup.set(t.id, t));
  const postingsLabeled = postingResult.postings.map(p => ({ ...p, gl_code: allLedgerLookup.get(p.ledger_id)?.gl_code || "", account_name: allLedgerLookup.get(p.ledger_id)?.account_name || "" }));

  return {
    voucher_type: voucherType, voucher_date: transactionDate, invoice_date: invoiceDate,
    party_ledger_id: partyLedger.id, party_ledger_code: partyLedger.gl_code, party_ledger_name: partyLedger.account_name,
    party_gstin: partyGstinInfo.gstin, party_gstin_validation: partyGstinInfo,
    supplier_state_code: supplierStateCode, supplier_state_name: gstEngine.INDIA_STATES[supplierStateCode] || "",
    place_of_supply_state_code: placeOfSupplyStateCode,
    place_of_supply_label: `${placeOfSupplyStateCode} - ${gstEngine.INDIA_STATES[placeOfSupplyStateCode] || ""}`,
    supply_scope: supplyScope, taxable_total: taxableTotal, cgst_total: cgstTotal, sgst_total: sgstTotal,
    igst_total: igstTotal, cess_total: cessTotal, rcm_tax_total: rcmTaxTotal, invoice_total: invoiceTotal,
    lines: lineCalculations, postings: postingsLabeled, total_debit: postingResult.totalDr, total_credit: postingResult.totalCr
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

    if (isGstRoute) {
      const base = "/api/finance/gst-classifications";
      if (urlPath.startsWith(base + "/tabs")) {
        const tabActor = String(user?.username || user?.full_name || user?.user_id || "USER");
        return await gstTabsApi.handlePgTabs({ req, res, urlPath, user, cid, actor: tabActor, pool, readBody, sendJson, deny, permit });
      }

      if (req.method === "GET" && (urlPath === base + "/meta" || urlPath === base + "/rules-meta")) {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
        return sendJson(res, 200, {
          success: true,
          version: "3.0",
          states: gstEngine.INDIA_STATES,
          supplyNatures: gstEngine.SUPPLY_NATURES,
          yesNo: gstEngine.YES_NO,
          outwardNatureOfSupply: gstEngine.OUTWARD_NATURE_OF_SUPPLY,
          inwardNatureOfSupply: gstEngine.INWARD_NATURE_OF_SUPPLY,
          zeroRatedClassifications: gstEngine.ZERO_RATED_CLASSIFICATIONS,
          exportSezClassifications: gstEngine.EXPORT_SEZ_CLASSIFICATIONS,
          rcmOptions: gstEngine.RCM_OPTIONS,
          itcAvailableClassifications: gstEngine.ITC_AVAILABLE_CLASSIFICATIONS,
          itcOptions: gstEngine.ITC_OPTIONS,
          itcReversalClassifications: gstEngine.ITC_REVERSAL_CLASSIFICATIONS,
          itcTxReconClassifications: gstEngine.ITC_TX_RECON_CLASSIFICATIONS,
          sec175Options: gstEngine.SEC175_OPTIONS,
          scheduleClassifications: gstEngine.SCHEDULE_CLASSIFICATIONS,
          scheduleClauses: gstEngine.SCHEDULE_CLAUSES,
          defaultValuationRules: gstEngine.DEFAULT_VALUATION_RULES,
          einvoiceEwayCategories: gstEngine.EINVOICE_EWAY_CATEGORIES,
          einvoiceSupplyTypes: gstEngine.EINVOICE_SUPPLY_TYPES,
          einvoiceDocTypes: gstEngine.EINVOICE_DOC_TYPES,
          ewaySupplyTypes: gstEngine.EWAY_SUPPLY_TYPES,
          ewaySubSupplyTypes: gstEngine.EWAY_SUB_SUPPLY_TYPES,
          ewayDocTypes: gstEngine.EWAY_DOC_TYPES,
          // POS is maintained strictly at Party / Ledger / Transaction level (not inside GST-001 classification form)
          partyLevelPosTreatments: gstEngine.POS_TREATMENTS,
          posTreatments: gstEngine.POS_TREATMENTS
        });
      }

      // Separate Valuation Rules Master (CGST Sec 15 & Rules 27–35)
      if (urlPath === base + "/valuation-rules") {
        await ensureDefaultValuationRules(pool, cid);
        if (req.method === "GET") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "VALUATION RULES VIEW DENIED");
          const r = await pool.query(
            "SELECT * FROM public.gst_valuation_rules WHERE company_id = $1 ORDER BY is_default DESC, rule_code ASC",
            [cid]
          );
          return sendJson(res, 200, { success: true, rules: r.rows });
        }
        if (req.method === "POST") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "VALUATION RULE CREATE DENIED");
          const d = await readBody(req);
          const v = validateValuationRulePayload(d, false);
          const ins = await pool.query(
            `INSERT INTO public.gst_valuation_rules (company_id, rule_code, rule_name, legal_section, description, is_default, is_active, created_by, updated_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *`,
            [cid, v.rule_code, v.rule_name, v.legal_section, v.description, v.is_default, v.is_active, actor]
          );
          if (v.is_default) {
            await pool.query("UPDATE public.gst_valuation_rules SET is_default = FALSE WHERE company_id = $1 AND id <> $2", [cid, ins.rows[0].id]);
          }
          invalidateCache(cid);
          return sendJson(res, 201, { success: true, rule: ins.rows[0], message: `Added valuation rule ${v.rule_code}.` });
        }
      }
      const vrMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/valuation-rules\/(\d+)$/);
      if (vrMatch && req.method === "PATCH") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "VALUATION RULE EDIT DENIED");
        const vrId = Number(vrMatch[1]);
        const oldRes = await pool.query("SELECT * FROM public.gst_valuation_rules WHERE company_id = $1 AND id = $2", [cid, vrId]);
        if (!oldRes.rowCount) return deny(res, 404, "VALUATION RULE NOT FOUND");
        const d = await readBody(req);
        const v = validateValuationRulePayload({ ...oldRes.rows[0], ...d }, true);
        const upd = await pool.query(
          `UPDATE public.gst_valuation_rules
           SET rule_name=$3, legal_section=$4, description=$5, is_default=$6, is_active=$7, updated_by=$8, updated_at=NOW()
           WHERE company_id=$1 AND id=$2 RETURNING *`,
          [cid, vrId, v.rule_name, v.legal_section, v.description, v.is_default, v.is_active, actor]
        );
        if (v.is_default) {
          await pool.query("UPDATE public.gst_valuation_rules SET is_default = FALSE WHERE company_id = $1 AND id <> $2", [cid, vrId]);
        }
        invalidateCache(cid);
        return sendJson(res, 200, { success: true, rule: upd.rows[0], message: `Updated ${upd.rows[0].rule_code}.` });
      }

      // Separate E-Invoice & E-Way Bill Classification Master
      if (urlPath === base + "/einvoice-eway-rules") {
        if (req.method === "GET") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "E-INVOICE/E-WAY RULES VIEW DENIED");
          const cat = String(new URL(req.url, "http://localhost").searchParams.get("category") || "").toUpperCase();
          const params = [cid];
          let sql = "SELECT * FROM public.gst_einvoice_eway_rules WHERE company_id = $1";
          if (gstEngine.EINVOICE_EWAY_CATEGORIES.includes(cat)) {
            params.push(cat);
            sql += " AND (rule_category = $2 OR rule_category = 'BOTH')";
          }
          sql += " ORDER BY rule_code ASC";
          const r = await pool.query(sql, params);
          return sendJson(res, 200, { success: true, rules: r.rows });
        }
        if (req.method === "POST") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "E-INVOICE/E-WAY RULE CREATE DENIED");
          const d = await readBody(req);
          const v = validateEieRulePayload(d);
          const maxRes = await pool.query(
            "SELECT COALESCE(MAX(NULLIF(regexp_replace(rule_code, '\\D', '', 'g'), '')::BIGINT), 0) AS max_num FROM public.gst_einvoice_eway_rules WHERE company_id = $1",
            [cid]
          );
          const code = "EIE-" + String(Number(maxRes.rows[0]?.max_num || 0) + 1).padStart(4, "0");
          const ins = await pool.query(
            `INSERT INTO public.gst_einvoice_eway_rules (
               company_id, rule_code, rule_name, rule_category,
               einvoice_applicable, einvoice_supply_type, einvoice_doc_type, einvoice_exemption_reason,
               eway_applicable, eway_threshold_amount, eway_supply_type, eway_sub_supply_type, eway_doc_type, eway_exempt_reason,
               legal_reference, effective_from, effective_to, is_active, created_by, updated_by
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19) RETURNING *`,
            [
              cid, code, v.rule_name, v.rule_category,
              v.einvoice_applicable, v.einvoice_supply_type, v.einvoice_doc_type, v.einvoice_exemption_reason,
              v.eway_applicable, v.eway_threshold_amount, v.eway_supply_type, v.eway_sub_supply_type, v.eway_doc_type, v.eway_exempt_reason,
              v.legal_reference, v.effective_from, v.effective_to, v.is_active, actor
            ]
          );
          invalidateCache(cid);
          return sendJson(res, 201, { success: true, rule: ins.rows[0], message: `Created ${code} · ${v.rule_name}.` });
        }
      }
      const eieMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/einvoice-eway-rules\/(\d+)(?:\/(status))?$/);
      if (eieMatch) {
        const eieId = Number(eieMatch[1]), sub = eieMatch[2] || "";
        if (req.method === "PATCH" && !sub) {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "E-INVOICE/E-WAY RULE EDIT DENIED");
          const oldRes = await pool.query("SELECT * FROM public.gst_einvoice_eway_rules WHERE company_id = $1 AND id = $2", [cid, eieId]);
          if (!oldRes.rowCount) return deny(res, 404, "E-INVOICE/E-WAY RULE NOT FOUND");
          const d = await readBody(req);
          const v = validateEieRulePayload({ ...oldRes.rows[0], ...d });
          const upd = await pool.query(
            `UPDATE public.gst_einvoice_eway_rules
             SET rule_name=$3, rule_category=$4,
                 einvoice_applicable=$5, einvoice_supply_type=$6, einvoice_doc_type=$7, einvoice_exemption_reason=$8,
                 eway_applicable=$9, eway_threshold_amount=$10, eway_supply_type=$11, eway_sub_supply_type=$12, eway_doc_type=$13, eway_exempt_reason=$14,
                 legal_reference=$15, effective_from=$16, effective_to=$17, is_active=$18, updated_by=$19, updated_at=NOW()
             WHERE company_id=$1 AND id=$2 RETURNING *`,
            [
              cid, eieId, v.rule_name, v.rule_category,
              v.einvoice_applicable, v.einvoice_supply_type, v.einvoice_doc_type, v.einvoice_exemption_reason,
              v.eway_applicable, v.eway_threshold_amount, v.eway_supply_type, v.eway_sub_supply_type, v.eway_doc_type, v.eway_exempt_reason,
              v.legal_reference, v.effective_from, v.effective_to, v.is_active, actor
            ]
          );
          invalidateCache(cid);
          return sendJson(res, 200, { success: true, rule: upd.rows[0], message: `Updated ${upd.rows[0].rule_code}.` });
        }
        if (req.method === "POST" && sub === "status") {
          const d = await readBody(req);
          const nextActive = d?.is_active === true;
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", nextActive ? "ACTIVATE" : "DEACTIVATE")) return deny(res, 403, "E-INVOICE/E-WAY STATUS DENIED");
          const upd = await pool.query("UPDATE public.gst_einvoice_eway_rules SET is_active=$3, updated_by=$4, updated_at=NOW() WHERE company_id=$1 AND id=$2 RETURNING *", [cid, eieId, nextActive, actor]);
          if (!upd.rowCount) return deny(res, 404, "E-INVOICE/E-WAY RULE NOT FOUND");
          invalidateCache(cid);
          return sendJson(res, 200, { success: true, rule: upd.rows[0] });
        }
      }

      // Fast cached lookup endpoint for Ledger Master, future Product/Service Master & Vouchers
      if (req.method === "GET" && urlPath === base + "/lookup") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const dir = String(u.searchParams.get("direction") || "").toUpperCase();
        const key = String(cid);
        const now = Date.now();
        let cached = lookupCache.get(key);
        if (!cached || (now - cached.ts) > LOOKUP_TTL_MS) {
          const today = new Date().toISOString().slice(0, 10);
          const r = await pool.query(
            `SELECT c.id, c.classification_code, c.classification_name, c.transaction_nature,
                    c.is_non_gst_supply, c.eligible_itc_applicable, c.nature_of_supply,
                    c.gstr3b_category, c.supply_nature, c.gst_treatment, c.hsn_code, c.sac_code,
                    c.zero_rated_classification, c.export_sez_classification,
                    c.rcm_applicable, c.itc_eligibility, c.itc_available_classification, c.itc_reversal_classification,
                    c.section_17_5_applicable, c.schedule_classification, c.schedule_clause,
                    c.valuation_rule_code, c.einvoice_rule_id, c.eway_rule_id, c.is_active, rt.gst_rate
             FROM public.gst_classifications c
             LEFT JOIN LATERAL (
               SELECT r.gst_rate FROM public.gst_classification_rates r
               WHERE r.company_id = c.company_id AND r.gst_classification_id = c.id
                 AND r.is_active = TRUE AND r.effective_from <= $2::date
                 AND (r.effective_to IS NULL OR r.effective_to >= $2::date)
               ORDER BY r.effective_from DESC, r.id DESC LIMIT 1
             ) rt ON TRUE
             WHERE c.company_id = $1 AND c.is_active = TRUE
             ORDER BY c.transaction_nature DESC, c.classification_code ASC
             LIMIT 1000`,
            [cid, today]
          );
          cached = { ts: now, items: r.rows.map(x => ({ ...x, gst_rate: x.gst_rate !== null && x.gst_rate !== undefined ? Number(x.gst_rate) : (x.is_non_gst_supply ? 0 : null) })) };
          lookupCache.set(key, cached);
        }
        const items = dir ? cached.items.filter(x => x.transaction_nature === dir || x.transaction_nature === "BOTH") : cached.items;
        return sendJson(res, 200, { success: true, items, cached: true });
      }

      // Paginated rate history (lazy loaded only when Rates tab opens)
      if (req.method === "GET" && urlPath === base + "/rates") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST RATE VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
        const offset = (page - 1) * limit;
        const [cntRes, rowsRes] = await Promise.all([
          pool.query("SELECT COUNT(*)::INT AS total FROM public.gst_classification_rates WHERE company_id = $1", [cid]),
          pool.query(
            `SELECT r.*, c.classification_code, c.classification_name, c.transaction_nature
             FROM public.gst_classification_rates r
             JOIN public.gst_classifications c ON c.id = r.gst_classification_id
             WHERE r.company_id = $1
             ORDER BY r.effective_from DESC, r.id DESC
             LIMIT $2 OFFSET $3`,
            [cid, limit, offset]
          )
        ]);
        const total = Number(cntRes.rows[0]?.total || 0);
        return sendJson(res, 200, { success: true, rates: rowsRes.rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
      }

      if (req.method === "GET" && urlPath === base + "/audit-log") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST AUDIT VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
        const offset = (page - 1) * limit;
        const [cntRes, r] = await Promise.all([
          pool.query("SELECT COUNT(*)::INT AS total FROM public.gst_classification_audit_log WHERE company_id = $1", [cid]),
          pool.query(
            `SELECT a.*, u.username AS changed_by_name
             FROM public.gst_classification_audit_log a
             LEFT JOIN public.user_master u ON u.user_id = a.changed_by
             WHERE a.company_id = $1
             ORDER BY a.changed_at DESC, a.id DESC
             LIMIT $2 OFFSET $3`,
            [cid, limit, offset]
          )
        ]);
        const total = Number(cntRes.rows[0]?.total || 0);
        return sendJson(res, 200, { success: true, logs: r.rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
      }

      // Excel Template Download
      if (req.method === "GET" && urlPath === base + "/template.xlsx") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST TEMPLATE DOWNLOAD DENIED");
        const cacheKey = "gst-001-standard-template";
        let buf = excelCache.get(cacheKey);
        if (!buf) {
          const wb = await buildGstTemplateWorkbook({ mode: "template", rows: [] });
          buf = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
        }
        return sendBinary(res, 200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "RAJA-ERP-GST-001-Standard-Template.xlsx", buf);
      }

      // Excel Export (all / selected / filtered)
      if (req.method === "POST" && urlPath === base + "/export.xlsx") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST EXPORT DENIED");
        const d = await readBody(req);
        const scope = String(d?.scope || "all").toLowerCase();
        let rows = [];
        if (scope === "selected" && Array.isArray(d.ids) && d.ids.length) {
          const ids = [...new Set(d.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
          const result = await queryClassificationsPage(pool, cid, { as_of_date: d.as_of_date }, { all: true });
          const set = new Set(ids);
          rows = result.items.filter(x => set.has(Number(x.id)));
        } else if (scope === "filtered") {
          const f = d.filters || {};
          const result = await queryClassificationsPage(pool, cid, {
            status: String(f.status || "ALL").toUpperCase(),
            supply_nature: String(f.supply_nature || "").toUpperCase(),
            transaction_nature: String(f.transaction_nature || "").toUpperCase(),
            nature_of_supply: String(f.nature_of_supply || "").toUpperCase(),
            q: String(f.q || "").trim(),
            as_of_date: f.as_of_date
          }, { all: true });
          rows = result.items;
        } else {
          const result = await queryClassificationsPage(pool, cid, { status: "ALL", as_of_date: d.as_of_date }, { all: true });
          rows = result.items;
        }
        const wb = await buildGstTemplateWorkbook({ mode: "export", rows });
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        return sendBinary(res, 200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `RAJA-ERP-GST-001-Export-${scope}-${fy}.xlsx`, buf);
      }

      // Excel Import (preview + commit)
      if (req.method === "POST" && urlPath === base + "/import-xlsx") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "ENTRY")) return deny(res, 403, "GST EXCEL IMPORT DENIED");
        const d = await readBody(req, 7 * 1024 * 1024);
        const mode = String(d?.mode || "preview").toLowerCase();
        const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
        if (!b64) return deny(res, 400, "EXCEL FILE CONTENT IS REQUIRED");
        const buf = Buffer.from(b64, "base64");
        if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");

        const existingRes = await pool.query(
          "SELECT classification_code, classification_name, transaction_nature, hsn_code, sac_code FROM public.gst_classifications WHERE company_id = $1",
          [cid]
        );
        const parsed = await parseGstWorkbook(buf, existingRes.rows);
        if (mode === "preview") {
          return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
        }

        if (!parsed.validRows.length) {
          return sendJson(res, 400, { success: false, mode: "commit", message: "No valid rows to import. Fix highlighted errors and re-upload.", ...parsed });
        }

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL lock_timeout = '5000'");
          await client.query("SET LOCAL statement_timeout = '90000'");
          await client.query("SELECT pg_advisory_xact_lock($1)", [88050000 + (cid % 100000)]);
          const maxRes = await client.query(
            `SELECT COALESCE(MAX(NULLIF(regexp_replace(classification_code, '\\D', '', 'g'), '')::BIGINT), 0) AS max_num
             FROM public.gst_classifications WHERE company_id = $1`,
            [cid]
          );
          let nextNum = Number(maxRes.rows[0]?.max_num || 0) + 1;
          const inserted = [];
          for (const vr of parsed.validRows) {
            const x = vr.data;
            const code = x.classification_code && /^GSTC-\d+$/i.test(x.classification_code)
              ? x.classification_code.toUpperCase()
              : ("GSTC-" + String(nextNum++).padStart(4, "0"));
            const norm = gstEngine.normalizeGst001Rules(x);
            const ins = await client.query(
              `INSERT INTO public.gst_classifications (
                 company_id, classification_code, classification_name, description, is_active,
                 supply_nature, transaction_nature, is_non_gst_supply, eligible_itc_applicable,
                 nature_of_supply, gstr3b_category, gst_treatment,
                 hsn_code, sac_code, zero_rated_classification, export_sez_classification,
                 rcm_applicable, itc_available_classification, itc_eligibility, itc_reversal_classification,
                 section_17_5_applicable, section_17_5_note, itc_restriction_reference,
                 schedule_classification, schedule_clause, valuation_rule_code,
                 place_of_supply_treatment, cgst_act_section, notification_number,
                 effective_from, effective_to, created_by, updated_by
               ) VALUES (
                 $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$31
               ) RETURNING id, classification_code, classification_name`,
              [
                cid, code, x.classification_name, x.description, x.is_active,
                norm.supply_nature, norm.transaction_nature, norm.is_non_gst_supply, norm.eligible_itc_applicable,
                norm.nature_of_supply, x.gstr3b_category, norm.gst_treatment,
                norm.hsn_code, norm.sac_code, norm.zero_rated_classification, norm.export_sez_classification,
                norm.rcm_applicable, norm.itc_available_classification, norm.itc_eligibility, norm.itc_reversal_classification,
                norm.section_17_5_applicable, x.itc_restriction_reference,
                norm.schedule_classification, norm.schedule_clause, norm.valuation_rule_code,
                x.place_of_supply_treatment || "LOCATION_OF_RECIPIENT", x.cgst_act_section, x.notification_number,
                x.effective_from, x.effective_to, actor
              ]
            );
            const created = ins.rows[0];
            if (!norm.frozen_zero_tax) {
              await client.query(
                `INSERT INTO public.gst_classification_rates (
                   company_id, gst_classification_id, gst_rate, cgst_rate, sgst_rate, igst_rate, cess_rate,
                   notification_number, effective_from, effective_to, remarks, created_by
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Imported via Excel',$11)`,
                [cid, created.id, x.gst_rate, x.cgst_rate, x.sgst_rate, x.igst_rate, x.cess_rate, x.notification_number, x.effective_from, x.effective_to, actor]
              );
            }
            await writeAudit(client, { cid, entityType: "CLASSIFICATION", entityId: created.id, action: "CREATE", afterData: { source: "EXCEL_IMPORT", ...created, ...x }, actor });
            inserted.push(created);
          }
          await client.query("COMMIT");
          invalidateCache(cid);
          return sendJson(res, 201, {
            success: true, mode: "commit", importedCount: inserted.length, imported: inserted,
            summary: parsed.summary, invalidRows: parsed.invalidRows, duplicateRows: parsed.duplicateRows,
            message: `Imported ${inserted.length} valid classification(s)` + (parsed.invalidRows.length ? `, ${parsed.invalidRows.length} invalid row(s) rejected.` : ".") + (parsed.duplicateRows.length ? ` (${parsed.duplicateRows.length} duplicate(s) skipped.)` : "")
          });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }

      // Bulk Activate / Deactivate
      if (req.method === "POST" && urlPath === base + "/bulk-status") {
        const d = await readBody(req, 8 * 1024 * 1024);
        const nextActive = d?.is_active === true;
        const permKey = nextActive ? "ACTIVATE" : "DEACTIVATE";
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", permKey)) return deny(res, 403, `GST CLASSIFICATION BULK ${permKey} DENIED`);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE CLASSIFICATION");
        let updatedCount = 0;
        const updatedIds = [];
        for (let i = 0; i < ids.length; i += 500) {
          const batch = ids.slice(i, i + 500);
          const upd = await pool.query(
            "UPDATE public.gst_classifications SET is_active = $3, updated_by = $4, updated_at = NOW() WHERE company_id = $1 AND id = ANY($2::bigint[]) RETURNING id, classification_code",
            [cid, batch, nextActive, actor]
          );
          updatedCount += upd.rowCount;
          for (const r of upd.rows) updatedIds.push(r.id);
        }
        await writeAudit(pool, { cid, entityType: "CLASSIFICATION", entityId: "BULK", action: permKey, afterData: { count: updatedCount, ids: updatedIds }, actor });
        invalidateCache(cid);
        return sendJson(res, 200, { success: true, updatedCount, message: `${nextActive ? "Activated" : "Deactivated"} ${updatedCount} classification(s).` });
      }

      // Bulk Delete — strictly protects classifications referenced in vouchers or ledgers
      if (req.method === "POST" && urlPath === base + "/bulk-delete") {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "DEACTIVATE")) return deny(res, 403, "GST CLASSIFICATION DELETE DENIED");
        const d = await readBody(req, 8 * 1024 * 1024);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE CLASSIFICATION");

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL statement_timeout = '20000'");
          const [txRefs, mapRefs, glRefs, found] = await Promise.all([
            client.query("SELECT DISTINCT gst_classification_id AS id FROM public.gst_transaction_details WHERE company_id = $1 AND gst_classification_id = ANY($2::bigint[])", [cid, ids]),
            client.query("SELECT DISTINCT gst_classification_id AS id FROM public.ledger_gst_mappings WHERE company_id = $1 AND gst_classification_id = ANY($2::bigint[]) AND is_active = TRUE", [cid, ids]),
            client.query("SELECT DISTINCT default_gst_classification_id AS id FROM public.gl_accounts WHERE company_id = $1 AND default_gst_classification_id = ANY($2::bigint[])", [cid, ids]),
            client.query("SELECT id, classification_code, classification_name FROM public.gst_classifications WHERE company_id = $1 AND id = ANY($2::bigint[])", [cid, ids])
          ]);
          const txSet = new Set(txRefs.rows.map(r => String(r.id)));
          const mapSet = new Set(mapRefs.rows.map(r => String(r.id)));
          const glSet = new Set(glRefs.rows.map(r => String(r.id)));
          const deleted = [], protectedItems = [];
          for (const row of found.rows) {
            const k = String(row.id);
            if (txSet.has(k) || mapSet.has(k) || glSet.has(k)) {
              const reasons = [];
              if (txSet.has(k)) reasons.push("Used in vouchers/GST transactions");
              if (mapSet.has(k) || glSet.has(k)) reasons.push("Linked to Ledger Master");
              protectedItems.push({ id: row.id, code: row.classification_code, name: row.classification_name, reason: reasons.join(" & ") });
              continue;
            }
            await client.query("DELETE FROM public.gst_classification_rates WHERE company_id = $1 AND gst_classification_id = $2", [cid, row.id]);
            await client.query("DELETE FROM public.gst_classifications WHERE company_id = $1 AND id = $2", [cid, row.id]);
            await writeAudit(client, { cid, entityType: "CLASSIFICATION", entityId: row.id, action: "DELETE", beforeData: row, actor });
            deleted.push({ id: row.id, code: row.classification_code });
          }
          await client.query("COMMIT");
          invalidateCache(cid);
          return sendJson(res, 200, {
            success: true, deletedCount: deleted.length, deleted, protected: protectedItems,
            message: `Deleted ${deleted.length} unused classification(s)` + (protectedItems.length ? `. ${protectedItems.length} referenced record(s) protected — deactivate them instead to preserve history.` : ".")
          });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }

      // Main paginated list
      if (req.method === "GET" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const allFlag = u.searchParams.get("all") === "true";
        const result = await queryClassificationsPage(pool, cid, {
          status: String(u.searchParams.get("status") || "ALL").toUpperCase(),
          supply_nature: String(u.searchParams.get("supply_nature") || "").toUpperCase(),
          transaction_nature: String(u.searchParams.get("transaction_nature") || "").toUpperCase(),
          nature_of_supply: String(u.searchParams.get("nature_of_supply") || "").toUpperCase(),
          q: String(u.searchParams.get("q") || "").trim(),
          as_of_date: cleanDate(u.searchParams.get("as_of_date")) || new Date().toISOString().slice(0, 10)
        }, {
          page: Number(u.searchParams.get("page")) || 1,
          limit: Number(u.searchParams.get("limit")) || 25,
          all: allFlag
        });
        const keys = ["ENTRY", "EDIT", "ACTIVATE", "DEACTIVATE"];
        const perms = await Promise.all(keys.map(a => permit(pool, user, cid, "FIN_GST_CLASSIFICATION", a)));
        return sendJson(res, 200, {
          success: true, companyId: cid, financialYear: fy,
          classifications: result.items,
          pagination: result.pagination,
          kpis: result.kpis,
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
          await client.query("SET LOCAL statement_timeout = '20000'");
          await client.query("SELECT pg_advisory_xact_lock($1)", [88050000 + (cid % 100000)]);
          const maxRes = await client.query(
            `SELECT COALESCE(MAX(NULLIF(regexp_replace(classification_code, '\\D', '', 'g'), '')::BIGINT), 0) AS max_num
             FROM public.gst_classifications WHERE company_id = $1`,
            [cid]
          );
          const code = "GSTC-" + String(Number(maxRes.rows[0]?.max_num || 0) + 1).padStart(4, "0");
          const ins = await client.query(
            `INSERT INTO public.gst_classifications (
               company_id, classification_code, classification_name, description, is_active,
               supply_nature, transaction_nature, is_non_gst_supply, eligible_itc_applicable,
               nature_of_supply, gstr3b_category, gst_treatment,
               hsn_code, sac_code, zero_rated_classification, export_sez_classification,
               rcm_applicable, itc_available_classification, itc_eligibility, itc_reversal_classification,
               section_17_5_applicable, section_17_5_note, itc_restriction_reference,
               schedule_classification, schedule_clause, valuation_rule_code, einvoice_rule_id, eway_rule_id,
               place_of_supply_treatment, cgst_act_section, cgst_rules, notification_number, notification_date,
               effective_from, effective_to, created_by, updated_by
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$36
             ) RETURNING *`,
            [
              cid, code, val.classification_name, val.description, val.is_active,
              val.supply_nature, val.transaction_nature, val.is_non_gst_supply, val.eligible_itc_applicable,
              val.nature_of_supply, val.gstr3b_category, val.gst_treatment,
              val.hsn_code, val.sac_code, val.zero_rated_classification, val.export_sez_classification,
              val.rcm_applicable, val.itc_available_classification, val.itc_eligibility, val.itc_reversal_classification,
              val.section_17_5_applicable, val.section_17_5_note, val.itc_restriction_reference,
              val.schedule_classification, val.schedule_clause, val.valuation_rule_code, val.einvoice_rule_id, val.eway_rule_id,
              val.place_of_supply_treatment, val.cgst_act_section, val.cgst_rules, val.notification_number, val.notification_date,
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
          invalidateCache(cid);
          return sendJson(res, 201, { success: true, classification: { ...created, current_rate: createdRate }, message: `Created ${code} · ${created.classification_name}.` });
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      }

      const idMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/(\d+)(?:\/(rates|status|effective-rate))?$/);
      if (idMatch) {
        const clsId = Number(idMatch[1]), sub = idMatch[2] || "";

        if (req.method === "GET" && sub === "effective-rate") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW DENIED");
          const txDate = cleanDate(new URL(req.url, "http://localhost").searchParams.get("date")) || new Date().toISOString().slice(0, 10);
          const rRes = await pool.query(
            "SELECT * FROM public.gst_classification_rates WHERE company_id=$1 AND gst_classification_id=$2 ORDER BY effective_from DESC, id DESC",
            [cid, clsId]
          );
          return sendJson(res, 200, { success: true, asOfDate: txDate, rate: gstEngine.resolveEffectiveRate(rRes.rows, txDate) });
        }

        if (req.method === "POST" && sub === "rates") {
          if (!await permit(pool, user, cid, "FIN_GST_CLASSIFICATION", "EDIT")) return deny(res, 403, "GST RATE EDIT DENIED");
          const d = await readBody(req);
          const rr = validateRatePayload(d);
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            await client.query("SET LOCAL statement_timeout = '20000'");
            const cRes = await client.query("SELECT id FROM public.gst_classifications WHERE company_id=$1 AND id=$2", [cid, clsId]);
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
            invalidateCache(cid);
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
            await client.query("SET LOCAL statement_timeout = '20000'");
            const oldRes = await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=$2", [cid, clsId]);
            if (!oldRes.rowCount) throw httpErr(404, "GST CLASSIFICATION NOT FOUND");
            const prev = oldRes.rows[0];
            const val = validateClassificationPayload({ ...prev, ...d }, true);
            const upd = await client.query(
              `UPDATE public.gst_classifications
               SET classification_name=$3, description=$4, is_active=$5,
                   supply_nature=$6, transaction_nature=$7, is_non_gst_supply=$8, eligible_itc_applicable=$9,
                   nature_of_supply=$10, gstr3b_category=$11, gst_treatment=$12,
                   hsn_code=$13, sac_code=$14, zero_rated_classification=$15, export_sez_classification=$16,
                   rcm_applicable=$17, itc_available_classification=$18, itc_eligibility=$19, itc_reversal_classification=$20,
                   section_17_5_applicable=$21, section_17_5_note=$22, itc_restriction_reference=$23,
                   schedule_classification=$24, schedule_clause=$25, valuation_rule_code=$26,
                   einvoice_rule_id=$27, eway_rule_id=$28,
                   place_of_supply_treatment=$29, cgst_act_section=$30, cgst_rules=$31,
                   notification_number=$32, notification_date=$33, effective_from=$34, effective_to=$35,
                   updated_by=$36, updated_at=NOW()
               WHERE company_id=$1 AND id=$2 RETURNING *`,
              [
                cid, clsId, val.classification_name, val.description, val.is_active,
                val.supply_nature, val.transaction_nature, val.is_non_gst_supply, val.eligible_itc_applicable,
                val.nature_of_supply, val.gstr3b_category, val.gst_treatment,
                val.hsn_code, val.sac_code, val.zero_rated_classification, val.export_sez_classification,
                val.rcm_applicable, val.itc_available_classification, val.itc_eligibility, val.itc_reversal_classification,
                val.section_17_5_applicable, val.section_17_5_note, val.itc_restriction_reference,
                val.schedule_classification, val.schedule_clause, val.valuation_rule_code,
                val.einvoice_rule_id, val.eway_rule_id,
                val.place_of_supply_treatment, val.cgst_act_section, val.cgst_rules,
                val.notification_number, val.notification_date, val.effective_from, val.effective_to, actor
              ]
            );
            await writeAudit(client, { cid, entityType: "CLASSIFICATION", entityId: clsId, action: "UPDATE", beforeData: prev, afterData: upd.rows[0], actor });
            await client.query("COMMIT");
            invalidateCache(cid);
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
          invalidateCache(cid);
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
        const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
        const offset = (page - 1) * limit;
        const params = [cid];
        const where = ["t.company_id = $1"];
        if (vType === "PURCHASE" || vType === "SALES") { params.push(vType); where.push(`t.voucher_type = $${params.length}`); }
        const [cntRes, r] = await Promise.all([
          pool.query(`SELECT COUNT(*)::INT AS total FROM public.gst_transaction_details t WHERE ${where.join(" AND ")}`, params),
          pool.query(
            `SELECT t.*, v.voucher_no, v.status AS voucher_status, g.gl_code, g.account_name AS ledger_name, c.classification_code, c.classification_name
             FROM public.gst_transaction_details t
             JOIN public.finance_vouchers v ON v.id = t.voucher_id
             JOIN public.gl_accounts g ON g.id = t.ledger_id
             JOIN public.gst_classifications c ON c.id = t.gst_classification_id
             WHERE ${where.join(" AND ")}
             ORDER BY t.transaction_date DESC, t.id DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
          )
        ]);
        const total = Number(cntRes.rows[0]?.total || 0);
        return sendJson(res, 200, { success: true, transactions: r.rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
      }

      if (req.method === "POST" && urlPath === base + "/calculate") {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "VOUCHER CALCULATION VIEW DENIED");
        const d = await readBody(req);
        return sendJson(res, 200, { success: true, calculation: await computeVoucherPayload(pool, cid, d) });
      }

      if (req.method === "GET" && urlPath === base) {
        if (!await permit(pool, user, cid, "FIN_VOUCHERS", "VIEW")) return deny(res, 403, "VOUCHER VIEW DENIED");
        const u = new URL(req.url, "http://localhost");
        const vType = String(u.searchParams.get("voucher_type") || "").toUpperCase();
        const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 25));
        const offset = (page - 1) * limit;
        const params = [cid];
        const where = ["v.company_id = $1"];
        if (vType === "PURCHASE" || vType === "SALES") { params.push(vType); where.push(`v.voucher_type = $${params.length}`); }
        const [cntRes, r] = await Promise.all([
          pool.query(`SELECT COUNT(*)::INT AS total FROM public.finance_vouchers v WHERE ${where.join(" AND ")}`, params),
          pool.query(
            `SELECT v.*, g.gl_code AS party_ledger_code, g.account_name AS party_ledger_name
             FROM public.finance_vouchers v
             LEFT JOIN public.gl_accounts g ON g.id = v.party_ledger_id
             WHERE ${where.join(" AND ")}
             ORDER BY v.voucher_date DESC, v.id DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
          )
        ]);
        const total = Number(cntRes.rows[0]?.total || 0);
        return sendJson(res, 200, { success: true, companyId: cid, financialYear: fy, vouchers: r.rows, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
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
          await client.query("SET LOCAL statement_timeout = '20000'");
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
              `INSERT INTO public.finance_voucher_postings (company_id, voucher_id, line_no, ledger_id, debit_amount, credit_amount, posting_type, narration)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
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
                 counterparty_gstin, gstin_validation_status, hsn_sac_code, supply_nature, is_non_gst_supply,
                 schedule_classification, valuation_rule_code, nature_of_supply, gstr3b_category, gst_treatment,
                 taxable_value, gst_rate, cgst_rate, sgst_rate, igst_rate, cess_rate,
                 cgst_amount, sgst_amount, igst_amount, cess_amount, rcm_status,
                 itc_available_classification, itc_reversal_classification, itc_eligibility,
                 itc_reclaimed_4d1, itc_ineligible_16_4_pos_4d2,
                 section_17_5_flag, itc_decision_reason, itc_claimed_amount, place_of_supply, supply_scope,
                 invoice_number, invoice_date, transaction_date, gstr2b_match_status, reconciliation_status, override_applied
               ) VALUES (
                 $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,'PENDING','PENDING',$42
               )`,
              [
                cid, fy, voucher.id, calc.voucher_type, ln.ledger_id, ln.gst_classification_id, ln.gst_rate_id,
                calc.party_gstin, calc.party_gstin_validation.status, ln.hsn_sac_code, ln.supply_nature, Boolean(ln.is_non_gst_supply),
                ln.schedule_classification || "NONE", ln.valuation_rule_code || "SEC_15_1_TX_VALUE", ln.nature_of_supply, ln.gstr3b_category, ln.gst_treatment,
                ln.taxable_value, ln.gst_rate, ln.cgst_rate, ln.sgst_rate, ln.igst_rate, ln.cess_rate,
                ln.cgst_amount, ln.sgst_amount, ln.igst_amount, ln.cess_amount, ln.rcm_status,
                ln.itc_available_classification, ln.itc_reversal_classification, ln.itc_eligibility,
                ln.itc_reclaimed_4d1 || 0, ln.itc_ineligible_16_4_pos_4d2 || 0,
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
            pool.query("SELECT p.*, g.gl_code, g.account_name FROM public.finance_voucher_postings p JOIN public.gl_accounts g ON g.id = p.ledger_id WHERE p.company_id=$1 AND p.voucher_id=$2 ORDER BY p.line_no ASC", [cid, vid]),
            pool.query("SELECT t.*, g.gl_code, g.account_name AS ledger_name, c.classification_code, c.classification_name FROM public.gst_transaction_details t JOIN public.gl_accounts g ON g.id = t.ledger_id JOIN public.gst_classifications c ON c.id = t.gst_classification_id WHERE t.company_id=$1 AND t.voucher_id=$2 ORDER BY t.id ASC", [cid, vid])
          ]);
          return sendJson(res, 200, { success: true, voucher: vRes.rows[0], postings: pRes.rows, gstTransactions: tRes.rows });
        }
        if (req.method === "POST" && vMatch[2] === "cancel") {
          if (!await permit(pool, user, cid, "FIN_VOUCHERS", "DEACTIVATE")) return deny(res, 403, "VOUCHER CANCEL DENIED");
          const upd = await pool.query("UPDATE public.finance_vouchers SET status='CANCELLED', updated_at=NOW() WHERE company_id=$1 AND id=$2 AND status='POSTED' RETURNING *", [cid, vid]);
          if (!upd.rowCount) return deny(res, 404, "POSTED VOUCHER NOT FOUND");
          await writeAudit(pool, { cid, entityType: "VOUCHER", entityId: vid, action: "CANCEL", afterData: { voucher_no: upd.rows[0].voucher_no, status: "CANCELLED" }, actor });
          return sendJson(res, 200, { success: true, voucher: upd.rows[0], message: `Cancelled ${upd.rows[0].voucher_no}.` });
        }
      }

      return deny(res, 404, "VOUCHER ENDPOINT NOT FOUND");
    }

    return false;
  } catch (e) {
    const code = String(e?.code || "");
    if (code === "57014" || code === "55P03" || code === "57P03" || code === "08006" || code === "08001" || code === "ECONNREFUSED" || code === "ETIMEDOUT") {
      console.error("[GST MODULE API TIMEOUT/DB]", code, e?.message || e);
      return deny(res, 503, "Database timed out or temporarily busy. No partial data was saved. Please retry.");
    }
    console.error("[GST MODULE API]", e?.code || "", e?.message || e);
    return deny(res, e.statusCode || 500, e.message || "GST MODULE REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, validateClassificationPayload, validateRatePayload, validateValuationRulePayload, validateEieRulePayload, invalidateCache };
