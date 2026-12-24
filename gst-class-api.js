"use strict";

const ExcelJS = require("exceljs");
const rules = require("./gst-law-rules");

let schemaPromise = null;

async function ensureSchema(pool) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.gst_classifications (
          id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          classification_code VARCHAR(32) NOT NULL,
          supply_direction VARCHAR(10) NOT NULL CHECK (supply_direction IN ('OUTWARD', 'INWARD')),
          classification_name VARCHAR(200) NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
          linked_mapped_id VARCHAR(32) NOT NULL DEFAULT '',
          is_non_gst BOOLEAN NOT NULL DEFAULT FALSE,
          nature_of_supply VARCHAR(120) NOT NULL DEFAULT '',
          goods_or_services VARCHAR(12) NOT NULL DEFAULT 'GOODS' CHECK (goods_or_services IN ('GOODS', 'SERVICES')),
          hsn_code VARCHAR(16) NOT NULL DEFAULT '',
          sac_code VARCHAR(16) NOT NULL DEFAULT '',
          zero_rated_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE',
          export_sez_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE',
          schedule_ref VARCHAR(40) NOT NULL DEFAULT 'NORMAL_SEC_7',
          schedule_sub_item VARCHAR(180) NOT NULL DEFAULT '',
          valuation_rule VARCHAR(80) NOT NULL DEFAULT 'SEC_15_1_TRANSACTION_VALUE',
          is_rcm BOOLEAN NOT NULL DEFAULT FALSE,
          eligible_itc BOOLEAN NOT NULL DEFAULT TRUE,
          itc_available_type VARCHAR(120) NOT NULL DEFAULT '',
          itc_reversed_type VARCHAR(120) NOT NULL DEFAULT 'NONE',
          law_note TEXT NOT NULL DEFAULT '',
          einvoice_supply_type VARCHAR(32) NOT NULL DEFAULT '',
          eway_rule_code VARCHAR(32) NOT NULL DEFAULT '',
          igst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          cgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          sgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          cess_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
          created_by INTEGER,
          updated_by INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, classification_code)
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_class_company_dir ON public.gst_classifications (company_id, supply_direction, status)").catch(() => {});
      // Reconcile older gst_classifications schemas (e.g. 20261224140000 migration) non-destructively
      const gstClassAlters = [
        "supply_direction VARCHAR(10) NOT NULL DEFAULT 'OUTWARD'",
        "status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'",
        "linked_mapped_id VARCHAR(32) NOT NULL DEFAULT ''",
        "is_non_gst BOOLEAN NOT NULL DEFAULT FALSE",
        "nature_of_supply VARCHAR(120) NOT NULL DEFAULT ''",
        "goods_or_services VARCHAR(12) NOT NULL DEFAULT 'GOODS'",
        "zero_rated_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE'",
        "export_sez_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE'",
        "schedule_ref VARCHAR(40) NOT NULL DEFAULT 'NORMAL_SEC_7'",
        "schedule_sub_item VARCHAR(180) NOT NULL DEFAULT ''",
        "valuation_rule VARCHAR(80) NOT NULL DEFAULT 'SEC_15_1_TRANSACTION_VALUE'",
        "is_rcm BOOLEAN NOT NULL DEFAULT FALSE",
        "eligible_itc BOOLEAN NOT NULL DEFAULT TRUE",
        "itc_available_type VARCHAR(120) NOT NULL DEFAULT ''",
        "itc_reversed_type VARCHAR(120) NOT NULL DEFAULT 'NONE'",
        "law_note TEXT NOT NULL DEFAULT ''",
        "einvoice_supply_type VARCHAR(32) NOT NULL DEFAULT ''",
        "eway_rule_code VARCHAR(32) NOT NULL DEFAULT ''",
        "igst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0",
        "cgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0",
        "sgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0",
        "cess_rate NUMERIC(8, 4) NOT NULL DEFAULT 0"
      ];
      for (const colDef of gstClassAlters) {
        await pool.query(`ALTER TABLE public.gst_classifications ADD COLUMN IF NOT EXISTS ${colDef}`).catch(() => {});
      }
      await pool.query(`
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'gst_classifications' AND column_name = 'transaction_nature'
          ) THEN
            EXECUTE 'UPDATE public.gst_classifications SET supply_direction = CASE WHEN UPPER(COALESCE(transaction_nature, '''')) = ''INWARD'' THEN ''INWARD'' ELSE ''OUTWARD'' END';
          END IF;
        END $$;
      `).catch(() => {});
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.gst_classification_rates (
          id BIGSERIAL PRIMARY KEY,
          classification_id BIGINT NOT NULL REFERENCES public.gst_classifications(id) ON DELETE CASCADE,
          company_id BIGINT NOT NULL,
          igst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          cgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          sgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          cess_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
          effective_from DATE NOT NULL,
          effective_to DATE,
          notification_ref VARCHAR(120) NOT NULL DEFAULT '',
          reason TEXT NOT NULL DEFAULT '',
          created_by INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CHECK (effective_to IS NULL OR effective_to >= effective_from)
        )
      `);
      await pool.query("ALTER TABLE public.gst_classification_rates ADD COLUMN IF NOT EXISTS classification_id BIGINT").catch(() => {});
      await pool.query("ALTER TABLE public.gst_classification_rates ADD COLUMN IF NOT EXISTS notification_ref VARCHAR(120) NOT NULL DEFAULT ''").catch(() => {});
      await pool.query("ALTER TABLE public.gst_classification_rates ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT ''").catch(() => {});
      await pool.query(`
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'gst_classification_rates' AND column_name = 'gst_classification_id'
          ) THEN
            UPDATE public.gst_classification_rates
            SET classification_id = gst_classification_id
            WHERE classification_id IS NULL;
          END IF;
        END $$;
      `).catch(() => {});
      await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_class_rates_lookup ON public.gst_classification_rates (classification_id, effective_from DESC)").catch(() => {});
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.gst_classification_audit (
          id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          classification_id BIGINT,
          classification_code VARCHAR(32) NOT NULL DEFAULT '',
          action VARCHAR(32) NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          old_value JSONB,
          new_value JSONB,
          changed_by INTEGER,
          changed_by_name VARCHAR(120) NOT NULL DEFAULT '',
          changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS idx_gst_class_audit_company ON public.gst_classification_audit (company_id, changed_at DESC)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.gst_pos_rules (
          id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          rule_code VARCHAR(32) NOT NULL,
          section_ref VARCHAR(40) NOT NULL,
          supply_type VARCHAR(16) NOT NULL CHECK (supply_type IN ('GOODS', 'SERVICES')),
          scenario_name VARCHAR(255) NOT NULL,
          pos_determined_by VARCHAR(255) NOT NULL,
          auto_treatment VARCHAR(255) NOT NULL,
          ledger_trigger VARCHAR(255) NOT NULL DEFAULT '',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, rule_code)
        )
      `);
      // Upgrade existing tables created with narrower VARCHAR(64)/VARCHAR(180) columns
      await pool.query("ALTER TABLE public.gst_pos_rules ALTER COLUMN scenario_name TYPE VARCHAR(255)").catch(() => {});
      await pool.query("ALTER TABLE public.gst_pos_rules ALTER COLUMN pos_determined_by TYPE VARCHAR(255)").catch(() => {});
      await pool.query("ALTER TABLE public.gst_pos_rules ALTER COLUMN auto_treatment TYPE VARCHAR(255)").catch(() => {});
      await pool.query("ALTER TABLE public.gst_pos_rules ALTER COLUMN ledger_trigger TYPE VARCHAR(255)").catch(() => {});
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.gst_einvoice_eway_rules (
          id BIGSERIAL PRIMARY KEY,
          company_id BIGINT NOT NULL,
          category VARCHAR(16) NOT NULL CHECK (category IN ('EINVOICE', 'EWAY_BILL')),
          rule_code VARCHAR(32) NOT NULL,
          rule_name VARCHAR(180) NOT NULL,
          applies_when VARCHAR(220) NOT NULL DEFAULT '',
          portal_code VARCHAR(64) NOT NULL DEFAULT '',
          threshold_rule VARCHAR(160) NOT NULL DEFAULT '',
          exemption_note TEXT NOT NULL DEFAULT '',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, rule_code)
        )
      `);
      await pool.query("INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES('FIN','FINANCE',NULL,5) ON CONFLICT(module_code) DO NOTHING").catch(() => {});
      await pool.query("INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GST_CLASS','FIN','GST Classification Master (GST-001)','FORM',NULL,30) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE").catch(() => {});
      await pool.query("ALTER TABLE public.gst_einvoice_eway_rules ALTER COLUMN applies_when TYPE VARCHAR(255)").catch(() => {});
    })().catch(e => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

async function seedCompanyDefaults(pool, cid) {
  const posCount = await pool.query("SELECT COUNT(*)::int AS c FROM public.gst_pos_rules WHERE company_id=$1", [cid]);
  if (!posCount.rows[0]?.c) {
    for (const r of rules.DEFAULT_POS_RULES) {
      await pool.query(
        `INSERT INTO public.gst_pos_rules(company_id,rule_code,section_ref,supply_type,scenario_name,pos_determined_by,auto_treatment,ledger_trigger,is_active)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE) ON CONFLICT(company_id,rule_code) DO NOTHING`,
        [cid, r.rule_code, r.section_ref, r.supply_type, r.scenario_name, r.pos_determined_by, r.auto_treatment, r.ledger_trigger]
      );
    }
  }
  const eeCount = await pool.query("SELECT COUNT(*)::int AS c FROM public.gst_einvoice_eway_rules WHERE company_id=$1", [cid]);
  if (!eeCount.rows[0]?.c) {
    for (const r of rules.DEFAULT_EE_RULES) {
      await pool.query(
        `INSERT INTO public.gst_einvoice_eway_rules(company_id,category,rule_code,rule_name,applies_when,portal_code,threshold_rule,exemption_note,is_active)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE) ON CONFLICT(company_id,rule_code) DO NOTHING`,
        [cid, r.category, r.rule_code, r.rule_name, r.applies_when, r.portal_code, r.threshold_rule, r.exemption_note]
      );
    }
  }
}

async function permit(pool, user, cid, action) {
  if (!user) return false;
  if (user.is_super_admin === true) return true;
  if (!cid) return false;
  return require("./security-engine").checkPermission(pool, user.user_id, cid, "FIN_GST_CLASS", action);
}

async function nextCode(client, cid) {
  const r = await client.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(classification_code, '^GSTC-', ''), '')::int), 0) AS n
     FROM public.gst_classifications
     WHERE company_id=$1 AND classification_code ~ '^GSTC-[0-9]+$'`,
    [cid]
  );
  const n = Number(r.rows[0]?.n || 0) + 1;
  return `GSTC-${String(n).padStart(4, "0")}`;
}

function styleHeaderRow(row, bgArgb) {
  row.eachCell(cell => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } }
    };
  });
  row.height = 26;
}

function safeStr(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  if (typeof v === "object") {
    try { return JSON.stringify(v); } catch { return ""; }
  }
  return String(v);
}

function safeNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function safeDate(v) {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, "0");
    const d = String(v.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s.slice(0, 10);
}

function safeDateTime(v) {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return v.toISOString().slice(0, 19).replace("T", " ");
  }
  return String(v).slice(0, 19).replace("T", " ");
}

async function buildGstWorkbook({ items = [], posRules = [], eeRules = [], rates = [], audits = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA ERP";
  wb.created = new Date();

  const safeItems = Array.isArray(items) ? items.filter(Boolean) : [];
  const safePos = Array.isArray(posRules) ? posRules.filter(Boolean) : [];
  const safeEe = Array.isArray(eeRules) ? eeRules.filter(Boolean) : [];
  const safeRates = Array.isArray(rates) ? rates.filter(Boolean) : [];
  const safeAudits = Array.isArray(audits) ? audits.filter(Boolean) : [];

  const outLabel = code => rules.OUTWARD_NATURES.find(x => x.code === code)?.label || safeStr(code);
  const zeroLabel = code => rules.ZERO_RATED_TYPES.find(x => x.code === code)?.label || safeStr(code);
  const expLabel = code => rules.EXPORT_SEZ_TYPES.find(x => x.code === code)?.label || safeStr(code);
  const itcAvailLabel = code => rules.ITC_AVAILABLE_OPTIONS.find(x => x.code === code)?.label || (safeStr(code) || "N/A");
  const itcRevLabel = code => rules.ITC_REVERSED_OPTIONS.find(x => x.code === code)?.label || safeStr(code);
  const schLabel = code => rules.SCHEDULE_REFS.find(x => x.code === code)?.label || safeStr(code);
  const valLabel = code => rules.VALUATION_RULES.find(x => x.code === code)?.label || safeStr(code);

  // Sheet 1: Outward Supply
  const wsOut = wb.addWorksheet("Outward Supply", { properties: { tabColor: { argb: "FF1D4ED8" } } });
  wsOut.columns = [
    { header: "GST Mapped ID", key: "code", width: 15 },
    { header: "GST Description", key: "name", width: 34 },
    { header: "Nature of Supplies (GSTR-3B 3.1)", key: "nature", width: 42 },
    { header: "Goods / Services", key: "gos", width: 16 },
    { header: "HSN / SAC Code", key: "hsnSac", width: 15 },
    { header: "Zero Rated Classification", key: "zr", width: 26 },
    { header: "Export / SEZ Classification", key: "exp", width: 24 },
    { header: "IGST %", key: "igst", width: 10 },
    { header: "CGST % (Auto)", key: "cgst", width: 13 },
    { header: "SGST % (Auto)", key: "sgst", width: 13 },
    { header: "Cess %", key: "cess", width: 9 },
    { header: "Schedule (I/II/III)", key: "sch", width: 30 },
    { header: "Valuation Rule", key: "val", width: 30 },
    { header: "e-Invoice Type", key: "einv", width: 14 },
    { header: "e-Way Rule", key: "ewb", width: 16 },
    { header: "Effective From", key: "eff", width: 14 },
    { header: "Status", key: "status", width: 10 }
  ];
  styleHeaderRow(wsOut.getRow(1), "FF1E3A8A");
  safeItems.filter(x => String(x.supply_direction || "").toUpperCase() === "OUTWARD").forEach(x => {
    const gos = safeStr(x.goods_or_services || "GOODS").toUpperCase();
    wsOut.addRow({
      code: safeStr(x.classification_code),
      name: safeStr(x.classification_name),
      nature: outLabel(x.nature_of_supply),
      gos,
      hsnSac: safeStr(gos === "SERVICES" ? x.sac_code : x.hsn_code),
      zr: zeroLabel(x.zero_rated_type),
      exp: expLabel(x.export_sez_type),
      igst: safeNum(x.igst_rate),
      cgst: safeNum(x.cgst_rate),
      sgst: safeNum(x.sgst_rate),
      cess: safeNum(x.cess_rate),
      sch: schLabel(x.schedule_ref) + (x.schedule_sub_item ? " — " + safeStr(x.schedule_sub_item) : ""),
      val: valLabel(x.valuation_rule),
      einv: safeStr(x.einvoice_supply_type),
      ewb: safeStr(x.eway_rule_code),
      eff: safeDate(x.effective_from),
      status: safeStr(x.status || "ACTIVE")
    });
  });

  // Sheet 2: Inward Supply
  const wsIn = wb.addWorksheet("Inward Supply", { properties: { tabColor: { argb: "FFB45309" } } });
  wsIn.columns = [
    { header: "GST Mapped ID", key: "code", width: 15 },
    { header: "Linked ID", key: "link", width: 13 },
    { header: "(6) Non GST Supply", key: "nongst", width: 18 },
    { header: "GST Description", key: "name", width: 34 },
    { header: "Goods / Services", key: "gos", width: 16 },
    { header: "HSN / SAC Code", key: "hsnSac", width: 15 },
    { header: "RCM?", key: "rcm", width: 9 },
    { header: "IGST %", key: "igst", width: 10 },
    { header: "CGST % (Auto)", key: "cgst", width: 13 },
    { header: "SGST % (Auto)", key: "sgst", width: 13 },
    { header: "Cess %", key: "cess", width: 9 },
    { header: "4. Eligible ITC", key: "elig", width: 14 },
    { header: "(A) ITC Available", key: "itca", width: 42 },
    { header: "(B) ITC Reversed", key: "itcr", width: 30 },
    { header: "Effective From", key: "eff", width: 14 },
    { header: "Status", key: "status", width: 10 }
  ];
  styleHeaderRow(wsIn.getRow(1), "FF92400E");
  safeItems.filter(x => String(x.supply_direction || "").toUpperCase() === "INWARD").forEach(x => {
    const isNonGst = x.is_non_gst === true;
    const gos = safeStr(x.goods_or_services || "GOODS").toUpperCase();
    wsIn.addRow({
      code: safeStr(x.classification_code),
      link: safeStr(x.linked_mapped_id),
      nongst: isNonGst ? "YES (FROZEN)" : "NO",
      name: safeStr(x.classification_name),
      gos: isNonGst ? "FROZEN" : gos,
      hsnSac: isNonGst ? "FROZEN" : safeStr(gos === "SERVICES" ? x.sac_code : x.hsn_code),
      rcm: isNonGst ? "NO" : (x.is_rcm ? "YES" : "NO"),
      igst: safeNum(x.igst_rate),
      cgst: safeNum(x.cgst_rate),
      sgst: safeNum(x.sgst_rate),
      cess: safeNum(x.cess_rate),
      elig: isNonGst ? "NO (Non-GST)" : (x.eligible_itc !== false ? "YES" : "NO"),
      itca: isNonGst || x.eligible_itc === false ? "Not Applicable" : itcAvailLabel(x.itc_available_type),
      itcr: isNonGst ? "Not Applicable" : itcRevLabel(x.itc_reversed_type),
      eff: safeDate(x.effective_from),
      status: safeStr(x.status || "ACTIVE")
    });
  });

  // Sheet 3: PoS Rules
  const wsPos = wb.addWorksheet("Place of Supply (PoS)", { properties: { tabColor: { argb: "FF6D28D9" } } });
  wsPos.columns = [
    { header: "Rule Code", key: "rule_code", width: 14 },
    { header: "IGST Section", key: "section_ref", width: 18 },
    { header: "Supply Type", key: "supply_type", width: 14 },
    { header: "Scenario", key: "scenario_name", width: 38 },
    { header: "PoS Determined By", key: "pos_determined_by", width: 42 },
    { header: "Auto Tax Treatment", key: "auto_treatment", width: 42 },
    { header: "Customer / Supplier Ledger Trigger", key: "ledger_trigger", width: 40 }
  ];
  styleHeaderRow(wsPos.getRow(1), "FF5B21B6");
  safePos.forEach(r => wsPos.addRow({
    rule_code: safeStr(r.rule_code),
    section_ref: safeStr(r.section_ref),
    supply_type: safeStr(r.supply_type),
    scenario_name: safeStr(r.scenario_name),
    pos_determined_by: safeStr(r.pos_determined_by),
    auto_treatment: safeStr(r.auto_treatment),
    ledger_trigger: safeStr(r.ledger_trigger)
  }));

  // Sheet 4: e-Invoice & e-Way Bill
  const wsEe = wb.addWorksheet("e-Invoice & e-Way", { properties: { tabColor: { argb: "FF0E7490" } } });
  wsEe.columns = [
    { header: "Category", key: "category", width: 14 },
    { header: "Rule Code", key: "rule_code", width: 16 },
    { header: "Rule Name", key: "rule_name", width: 36 },
    { header: "Applies When", key: "applies_when", width: 40 },
    { header: "Portal Code", key: "portal_code", width: 22 },
    { header: "Threshold", key: "threshold_rule", width: 28 },
    { header: "Exemption / Compliance Note", key: "exemption_note", width: 44 }
  ];
  styleHeaderRow(wsEe.getRow(1), "FF155E75");
  safeEe.forEach(r => wsEe.addRow({
    category: safeStr(r.category),
    rule_code: safeStr(r.rule_code),
    rule_name: safeStr(r.rule_name),
    applies_when: safeStr(r.applies_when),
    portal_code: safeStr(r.portal_code),
    threshold_rule: safeStr(r.threshold_rule),
    exemption_note: safeStr(r.exemption_note)
  }));

  // Sheet 5: Rate History
  const wsRates = wb.addWorksheet("Rate History", { properties: { tabColor: { argb: "FF0F766E" } } });
  wsRates.columns = [
    { header: "Classification ID", key: "code", width: 18 },
    { header: "IGST %", key: "igst_rate", width: 10 },
    { header: "CGST %", key: "cgst_rate", width: 10 },
    { header: "SGST %", key: "sgst_rate", width: 10 },
    { header: "Cess %", key: "cess_rate", width: 10 },
    { header: "Effective From", key: "effective_from", width: 15 },
    { header: "Effective To", key: "effective_to", width: 15 },
    { header: "Notification Ref", key: "notification_ref", width: 22 },
    { header: "Reason", key: "reason", width: 36 }
  ];
  styleHeaderRow(wsRates.getRow(1), "FF115E59");
  safeRates.forEach(r => wsRates.addRow({
    code: safeStr(r.classification_code),
    igst_rate: safeNum(r.igst_rate),
    cgst_rate: safeNum(r.cgst_rate),
    sgst_rate: safeNum(r.sgst_rate),
    cess_rate: safeNum(r.cess_rate),
    effective_from: safeDate(r.effective_from),
    effective_to: safeDate(r.effective_to),
    notification_ref: safeStr(r.notification_ref),
    reason: safeStr(r.reason)
  }));

  // Sheet 6: Audit Trail
  const wsAud = wb.addWorksheet("Audit Trail", { properties: { tabColor: { argb: "FF334155" } } });
  wsAud.columns = [
    { header: "Timestamp", key: "changed_at", width: 22 },
    { header: "Code", key: "classification_code", width: 14 },
    { header: "Action", key: "action", width: 16 },
    { header: "Summary", key: "summary", width: 50 },
    { header: "Changed By", key: "changed_by_name", width: 22 }
  ];
  styleHeaderRow(wsAud.getRow(1), "FF1E293B");
  safeAudits.forEach(a => wsAud.addRow({
    changed_at: safeDateTime(a.changed_at),
    classification_code: safeStr(a.classification_code),
    action: safeStr(a.action),
    summary: safeStr(a.summary),
    changed_by_name: safeStr(a.changed_by_name)
  }));

  return wb.xlsx.writeBuffer();
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const base = "/api/finance/gst-classification";
  if (!urlPath.startsWith(base)) return false;

  try {
    await ensureSchema(pool);
    const cid = await resolveAuthorizedCompanyId(req, user, session);
    if (!cid) return deny(res, 403, "SELECT AN AUTHORIZED COMPANY FIRST");
    await seedCompanyDefaults(pool, cid);

    if (req.method === "GET" && urlPath === base) {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW ACCESS DENIED");
      const [itemsRes, posRes, eeRes, rateRes, audRes] = await Promise.all([
        pool.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 ORDER BY supply_direction DESC, id DESC", [cid]),
        pool.query("SELECT * FROM public.gst_pos_rules WHERE company_id=$1 ORDER BY supply_type, rule_code", [cid]),
        pool.query("SELECT * FROM public.gst_einvoice_eway_rules WHERE company_id=$1 ORDER BY category, rule_code", [cid]),
        pool.query(
          `SELECT r.*, c.classification_code, c.classification_name, c.supply_direction
           FROM public.gst_classification_rates r
           JOIN public.gst_classifications c ON c.id=r.classification_id
           WHERE r.company_id=$1 ORDER BY r.effective_from DESC, r.id DESC LIMIT 500`,
          [cid]
        ),
        pool.query("SELECT * FROM public.gst_classification_audit WHERE company_id=$1 ORDER BY changed_at DESC, id DESC LIMIT 300", [cid])
      ]);
      const items = itemsRes.rows;
      const canManage = user?.is_super_admin === true || await permit(pool, user, cid, "EDIT");
      return sendJson(res, 200, {
        success: true,
        items,
        posRules: posRes.rows,
        eeRules: eeRes.rows,
        rateHistory: rateRes.rows,
        auditTrail: audRes.rows,
        counts: {
          total: items.length,
          outward: items.filter(x => x.supply_direction === "OUTWARD").length,
          inward: items.filter(x => x.supply_direction === "INWARD").length,
          rcm: items.filter(x => x.supply_direction === "INWARD" && x.is_rcm).length,
          nonGst: items.filter(x => x.is_non_gst).length
        },
        meta: rules.getMetadataBundle(),
        permissions: { canManage }
      });
    }

    if (req.method === "GET" && urlPath === base + "/export.xlsx") {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "GST CLASSIFICATION VIEW ACCESS DENIED");
      const [itemsRes, posRes, eeRes, rateRes, audRes] = await Promise.all([
        pool.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 ORDER BY supply_direction DESC, id ASC", [cid]),
        pool.query("SELECT * FROM public.gst_pos_rules WHERE company_id=$1 ORDER BY supply_type, rule_code", [cid]),
        pool.query("SELECT * FROM public.gst_einvoice_eway_rules WHERE company_id=$1 ORDER BY category, rule_code", [cid]),
        pool.query(
          `SELECT r.*, c.classification_code FROM public.gst_classification_rates r
           JOIN public.gst_classifications c ON c.id=r.classification_id
           WHERE r.company_id=$1 ORDER BY r.effective_from DESC, r.id DESC`, [cid]
        ),
        pool.query("SELECT * FROM public.gst_classification_audit WHERE company_id=$1 ORDER BY changed_at DESC LIMIT 500", [cid])
      ]);
      const buf = Buffer.from(await buildGstWorkbook({
        items: itemsRes.rows, posRules: posRes.rows, eeRules: eeRes.rows,
        rates: rateRes.rows, audits: audRes.rows
      }));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="RAJA-ERP-GST-001-Classifications.xlsx"',
        "Cache-Control": "no-store",
        "Content-Length": buf.length
      });
      res.end(buf);
      return true;
    }

    if (req.method === "POST" && urlPath === base) {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "GST CLASSIFICATION CREATE ACCESS DENIED");
      const raw = await readBody(req);
      const parsed = rules.normalizeClassificationPayload(raw, null);
      if (!parsed.ok) return deny(res, 400, parsed.message);
      const d = parsed.data;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const code = await nextCode(client, cid);
        const ins = await client.query(
          `INSERT INTO public.gst_classifications(
             company_id, classification_code, supply_direction, classification_name, description, status,
             linked_mapped_id, is_non_gst, nature_of_supply, goods_or_services, hsn_code, sac_code,
             zero_rated_type, export_sez_type, schedule_ref, schedule_sub_item, valuation_rule,
             is_rcm, eligible_itc, itc_available_type, itc_reversed_type, law_note,
             einvoice_supply_type, eway_rule_code, igst_rate, cgst_rate, sgst_rate, cess_rate,
             effective_from, created_by, updated_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$30)
           RETURNING *`,
          [
            cid, code, d.supply_direction, d.classification_name, d.description, d.status,
            d.linked_mapped_id, d.is_non_gst, d.nature_of_supply, d.goods_or_services, d.hsn_code, d.sac_code,
            d.zero_rated_type, d.export_sez_type, d.schedule_ref, d.schedule_sub_item, d.valuation_rule,
            d.is_rcm, d.eligible_itc, d.itc_available_type, d.itc_reversed_type, d.law_note,
            d.einvoice_supply_type, d.eway_rule_code, d.igst_rate, d.cgst_rate, d.sgst_rate, d.cess_rate,
            d.effective_from, user?.user_id || null
          ]
        );
        const item = ins.rows[0];
        await client.query(
          `INSERT INTO public.gst_classification_rates(classification_id,company_id,igst_rate,cgst_rate,sgst_rate,cess_rate,effective_from,notification_ref,reason,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [item.id, cid, d.igst_rate, d.cgst_rate, d.sgst_rate, d.cess_rate, d.effective_from, String(raw.notification_ref || "").trim().slice(0, 120), "Initial classification rate", user?.user_id || null]
        );
        await client.query(
          `INSERT INTO public.gst_classification_audit(company_id,classification_id,classification_code,action,summary,old_value,new_value,changed_by,changed_by_name)
           VALUES($1,$2,$3,'CREATE',$4,NULL,$5::jsonb,$6,$7)`,
          [cid, item.id, code, `Created ${d.supply_direction} classification: ${d.classification_name}`, JSON.stringify(item), user?.user_id || null, String(user?.full_name || user?.username || "ADMIN")]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, item });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (req.method === "POST" && urlPath === base + "/bulk-delete") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "GST CLASSIFICATION DELETE ACCESS DENIED");
      const raw = await readBody(req);
      const ids = [...new Set((Array.isArray(raw.ids) ? raw.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
      if (!ids.length) return deny(res, 400, "NO IDS PROVIDED");
      if (ids.length > 500) return deny(res, 400, "MAX 500 RECORDS PER BULK DELETE");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const oldRows = (await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=ANY($2::bigint[])", [cid, ids])).rows;
        const del = await client.query("DELETE FROM public.gst_classifications WHERE company_id=$1 AND id=ANY($2::bigint[]) RETURNING id", [cid, ids]);
        for (const row of oldRows) {
          await client.query(
            `INSERT INTO public.gst_classification_audit(company_id,classification_id,classification_code,action,summary,old_value,new_value,changed_by,changed_by_name)
             VALUES($1,$2,$3,'DELETE',$4,$5::jsonb,NULL,$6,$7)`,
            [cid, row.id, row.classification_code, `Deleted ${row.supply_direction} classification: ${row.classification_name}`, JSON.stringify(row), user?.user_id || null, String(user?.full_name || user?.username || "ADMIN")]
          );
        }
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, deletedCount: del.rowCount, skipped: [], message: `Deleted ${del.rowCount} classification(s).` });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (req.method === "POST" && urlPath === base + "/pos-rules") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "POS RULE EDIT ACCESS DENIED");
      const d = await readBody(req);
      const ruleCode = String(d.rule_code || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32);
      const sectionRef = String(d.section_ref || "").trim().slice(0, 40);
      const supplyType = String(d.supply_type || "SERVICES").toUpperCase() === "GOODS" ? "GOODS" : "SERVICES";
      const scenarioName = String(d.scenario_name || "").trim().slice(0, 255);
      const posDet = String(d.pos_determined_by || "").trim().slice(0, 255);
      const autoTreat = String(d.auto_treatment || "").trim().slice(0, 255);
      const ledgerTrigger = String(d.ledger_trigger || "").trim().slice(0, 255);
      if (!ruleCode || !sectionRef || !scenarioName || !posDet || !autoTreat) {
        return deny(res, 400, "RULE CODE, SECTION, SCENARIO, POS RULE & AUTO TREATMENT ARE REQUIRED.");
      }
      const saved = await pool.query(
        `INSERT INTO public.gst_pos_rules(company_id,rule_code,section_ref,supply_type,scenario_name,pos_determined_by,auto_treatment,ledger_trigger,is_active,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE,NOW())
         ON CONFLICT(company_id,rule_code) DO UPDATE SET
           section_ref=EXCLUDED.section_ref, supply_type=EXCLUDED.supply_type,
           scenario_name=EXCLUDED.scenario_name, pos_determined_by=EXCLUDED.pos_determined_by,
           auto_treatment=EXCLUDED.auto_treatment, ledger_trigger=EXCLUDED.ledger_trigger,
           is_active=TRUE, updated_at=NOW()
         RETURNING *`,
        [cid, ruleCode, sectionRef, supplyType, scenarioName, posDet, autoTreat, ledgerTrigger]
      );
      return sendJson(res, 200, { success: true, rule: saved.rows[0] });
    }

    if (req.method === "POST" && urlPath === base + "/ee-rules") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "E-INVOICE / E-WAY RULE EDIT ACCESS DENIED");
      const d = await readBody(req);
      const cat = String(d.category || "EINVOICE").toUpperCase() === "EWAY_BILL" ? "EWAY_BILL" : "EINVOICE";
      const ruleCode = String(d.rule_code || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32);
      const ruleName = String(d.rule_name || "").trim().slice(0, 180);
      if (!ruleCode || !ruleName) return deny(res, 400, "RULE CODE AND RULE NAME ARE REQUIRED.");
      const saved = await pool.query(
        `INSERT INTO public.gst_einvoice_eway_rules(company_id,category,rule_code,rule_name,applies_when,portal_code,threshold_rule,exemption_note,is_active,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,TRUE,NOW())
         ON CONFLICT(company_id,rule_code) DO UPDATE SET
           category=EXCLUDED.category, rule_name=EXCLUDED.rule_name, applies_when=EXCLUDED.applies_when,
           portal_code=EXCLUDED.portal_code, threshold_rule=EXCLUDED.threshold_rule,
           exemption_note=EXCLUDED.exemption_note, is_active=TRUE, updated_at=NOW()
         RETURNING *`,
        [cid, cat, ruleCode, ruleName, String(d.applies_when || "").trim().slice(0, 220), String(d.portal_code || "").trim().slice(0, 64), String(d.threshold_rule || "").trim().slice(0, 160), String(d.exemption_note || "").trim().slice(0, 500)]
      );
      return sendJson(res, 200, { success: true, rule: saved.rows[0] });
    }

    const itemMatch = urlPath.match(/^\/api\/finance\/gst-classification\/(\d+)(?:\/(rates|status))?$/);
    if (itemMatch && req.method === "PUT" && !itemMatch[2]) {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "GST CLASSIFICATION EDIT ACCESS DENIED");
      const id = Number(itemMatch[1]);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const oldRes = await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=$2 FOR UPDATE", [cid, id]);
        if (!oldRes.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "CLASSIFICATION NOT FOUND"); }
        const oldRow = oldRes.rows[0];
        const raw = await readBody(req);
        const parsed = rules.normalizeClassificationPayload(raw, oldRow);
        if (!parsed.ok) { await client.query("ROLLBACK"); return deny(res, 400, parsed.message); }
        const d = parsed.data;
        const upd = await client.query(
          `UPDATE public.gst_classifications SET
             classification_name=$3, description=$4, status=$5, linked_mapped_id=$6,
             is_non_gst=$7, nature_of_supply=$8, goods_or_services=$9, hsn_code=$10, sac_code=$11,
             zero_rated_type=$12, export_sez_type=$13, schedule_ref=$14, schedule_sub_item=$15,
             valuation_rule=$16, is_rcm=$17, eligible_itc=$18, itc_available_type=$19,
             itc_reversed_type=$20, law_note=$21, einvoice_supply_type=$22, eway_rule_code=$23,
             igst_rate=$24, cgst_rate=$25, sgst_rate=$26, cess_rate=$27, effective_from=$28,
             updated_by=$29, updated_at=NOW()
           WHERE company_id=$1 AND id=$2 RETURNING *`,
          [
            cid, id, d.classification_name, d.description, d.status, d.linked_mapped_id,
            d.is_non_gst, d.nature_of_supply, d.goods_or_services, d.hsn_code, d.sac_code,
            d.zero_rated_type, d.export_sez_type, d.schedule_ref, d.schedule_sub_item,
            d.valuation_rule, d.is_rcm, d.eligible_itc, d.itc_available_type,
            d.itc_reversed_type, d.law_note, d.einvoice_supply_type, d.eway_rule_code,
            d.igst_rate, d.cgst_rate, d.sgst_rate, d.cess_rate, d.effective_from,
            user?.user_id || null
          ]
        );
        const item = upd.rows[0];
        const rateChanged = Number(oldRow.igst_rate) !== Number(d.igst_rate) || Number(oldRow.cess_rate) !== Number(d.cess_rate);
        if (rateChanged) {
          await client.query(
            `INSERT INTO public.gst_classification_rates(classification_id,company_id,igst_rate,cgst_rate,sgst_rate,cess_rate,effective_from,notification_ref,reason,created_by)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [id, cid, d.igst_rate, d.cgst_rate, d.sgst_rate, d.cess_rate, d.effective_from, String(raw.notification_ref || "").trim().slice(0, 120), "Updated via classification edit", user?.user_id || null]
          );
        }
        await client.query(
          `INSERT INTO public.gst_classification_audit(company_id,classification_id,classification_code,action,summary,old_value,new_value,changed_by,changed_by_name)
           VALUES($1,$2,$3,'UPDATE',$4,$5::jsonb,$6::jsonb,$7,$8)`,
          [cid, id, oldRow.classification_code, `Updated ${oldRow.supply_direction} classification: ${d.classification_name}${rateChanged ? ` (IGST ${oldRow.igst_rate}% → ${d.igst_rate}%)` : ""}`, JSON.stringify(oldRow), JSON.stringify(item), user?.user_id || null, String(user?.full_name || user?.username || "ADMIN")]
        );
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, item });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (itemMatch && req.method === "POST" && itemMatch[2] === "rates") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "GST RATE UPDATE ACCESS DENIED");
      const id = Number(itemMatch[1]);
      const raw = await readBody(req);
      const igst = Number(raw.igst_rate);
      const cess = Number(raw.cess_rate || 0);
      const effFrom = String(raw.effective_from || "").trim();
      const effTo = String(raw.effective_to || "").trim() || null;
      if (!Number.isFinite(igst) || igst < 0 || igst > 100) return deny(res, 400, "IGST RATE MUST BE BETWEEN 0% AND 100%.");
      if (!Number.isFinite(cess) || cess < 0 || cess > 200) return deny(res, 400, "CESS RATE MUST BE BETWEEN 0% AND 200%.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effFrom)) return deny(res, 400, "EFFECTIVE FROM DATE (YYYY-MM-DD) REQUIRED.");
      if (effTo && (!/^\d{4}-\d{2}-\d{2}$/.test(effTo) || effTo < effFrom)) return deny(res, 400, "EFFECTIVE TO MUST BE ≥ EFFECTIVE FROM.");
      const cgst = rules.round4(igst / 2);
      const sgst = rules.round4(igst / 2);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const cur = await client.query("SELECT * FROM public.gst_classifications WHERE company_id=$1 AND id=$2 FOR UPDATE", [cid, id]);
        if (!cur.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "CLASSIFICATION NOT FOUND"); }
        const item = cur.rows[0];
        if (item.is_non_gst) { await client.query("ROLLBACK"); return deny(res, 400, "CANNOT ADD GST RATE TO A NON-GST SUPPLY."); }
        const ins = await client.query(
          `INSERT INTO public.gst_classification_rates(classification_id,company_id,igst_rate,cgst_rate,sgst_rate,cess_rate,effective_from,effective_to,notification_ref,reason,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [id, cid, igst, cgst, sgst, cess, effFrom, effTo, String(raw.notification_ref || "").trim().slice(0, 120), String(raw.reason || "").trim().slice(0, 300), user?.user_id || null]
        );
        await client.query(
          "UPDATE public.gst_classifications SET igst_rate=$3,cgst_rate=$4,sgst_rate=$5,cess_rate=$6,effective_from=$7,updated_at=NOW() WHERE company_id=$1 AND id=$2",
          [cid, id, igst, cgst, sgst, cess, effFrom]
        );
        await client.query(
          `INSERT INTO public.gst_classification_audit(company_id,classification_id,classification_code,action,summary,old_value,new_value,changed_by,changed_by_name)
           VALUES($1,$2,$3,'RATE_CHANGE',$4,$5::jsonb,$6::jsonb,$7,$8)`,
          [cid, id, item.classification_code, `Rate updated to IGST ${igst}% (CGST ${cgst}% / SGST ${sgst}%) effective ${effFrom}`, JSON.stringify({ igst_rate: item.igst_rate, effective_from: item.effective_from }), JSON.stringify(ins.rows[0]), user?.user_id || null, String(user?.full_name || user?.username || "ADMIN")]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, rate: ins.rows[0] });
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    if (itemMatch && req.method === "PATCH" && itemMatch[2] === "status") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "GST CLASSIFICATION EDIT ACCESS DENIED");
      const id = Number(itemMatch[1]);
      const d = await readBody(req);
      const st = String(d.status || "").toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE";
      const upd = await pool.query(
        "UPDATE public.gst_classifications SET status=$3, updated_at=NOW() WHERE company_id=$1 AND id=$2 RETURNING *",
        [cid, id, st]
      );
      if (!upd.rowCount) return deny(res, 404, "CLASSIFICATION NOT FOUND");
      await pool.query(
        `INSERT INTO public.gst_classification_audit(company_id,classification_id,classification_code,action,summary,new_value,changed_by,changed_by_name)
         VALUES($1,$2,$3,'STATUS_CHANGE',$4,$5::jsonb,$6,$7)`,
        [cid, id, upd.rows[0].classification_code, `Status changed to ${st}`, JSON.stringify({ status: st }), user?.user_id || null, String(user?.full_name || user?.username || "ADMIN")]
      );
      return sendJson(res, 200, { success: true, item: upd.rows[0] });
    }

    return deny(res, 404, "GST CLASSIFICATION ENDPOINT NOT FOUND");
  } catch (e) {
    console.error("[GST CLASSIFICATION API]", e?.stack || e?.message || e);
    if (!res.headersSent && !res.destroyed) {
      return deny(res, e.statusCode || 500, e.message || "GST CLASSIFICATION REQUEST FAILED");
    }
    return true;
  }
}

module.exports = { handle, ensureSchema, buildGstWorkbook };
