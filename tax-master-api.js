"use strict";
const fs = require("fs");
const path = require("path");
const { parseTaxCsv, resolveActiveRate } = require("./tax-csv-parser");
const { buildTaxTemplateWorkbook, parseTaxWorkbook } = require("./tax-excel-service");
const excelCache = require("./excel-response-cache");

const VALID_CATEGORIES = ["Domestic TDS", "Foreign TDS", "TCS"];
const VALID_RESIDENTS = ["RESIDENT", "NON_RESIDENT", "BOTH"];
const VALID_PERIODS = ["PER_TX", "PER_MONTH", "ANNUAL", "EXCESS_OVER", "NONE"];
const DEFAULT_SEED_PATHS = [
  path.join(__dirname, "New Text Document.txt"),
  path.join(__dirname, "public", "assets", "aistudio", "New Text Document.txt")
];

let schemaPromise = null;
async function ensureSchema(pool) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.tax_section_master (
          id BIGSERIAL PRIMARY KEY,
          category VARCHAR(24) NOT NULL CHECK (category IN ('Domestic TDS', 'Foreign TDS', 'TCS')),
          code VARCHAR(24) NOT NULL,
          old_section VARCHAR(64) NOT NULL DEFAULT '',
          new_section_2025 VARCHAR(64) NOT NULL DEFAULT '',
          nature_of_payment TEXT NOT NULL DEFAULT '',
          default_return_form VARCHAR(40) NOT NULL DEFAULT '',
          responsible_deductor TEXT NOT NULL DEFAULT '',
          deduction_trigger VARCHAR(12) NOT NULL DEFAULT 'BOTH' CHECK (deduction_trigger IN ('CREDIT', 'PAYMENT', 'BOTH')),
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          remarks TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (category, code, old_section, new_section_2025)
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS idx_tax_section_master_code ON public.tax_section_master (code)");
      await pool.query("CREATE INDEX IF NOT EXISTS idx_tax_section_master_category ON public.tax_section_master (category, is_active)");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.tax_rate_rules (
          id BIGSERIAL PRIMARY KEY,
          tax_section_id BIGINT NOT NULL REFERENCES public.tax_section_master(id) ON DELETE RESTRICT,
          resident_status VARCHAR(16) NOT NULL DEFAULT 'BOTH' CHECK (resident_status IN ('RESIDENT', 'NON_RESIDENT', 'BOTH')),
          rate_raw TEXT NOT NULL DEFAULT '',
          rate_individual_huf NUMERIC(8, 4),
          rate_others NUMERIC(8, 4),
          threshold_raw TEXT NOT NULL DEFAULT '',
          threshold_single NUMERIC(18, 2),
          threshold_annual NUMERIC(18, 2),
          threshold_period VARCHAR(16) NOT NULL DEFAULT 'NONE' CHECK (threshold_period IN ('PER_TX', 'PER_MONTH', 'ANNUAL', 'EXCESS_OVER', 'NONE')),
          no_pan_rate_fallback NUMERIC(8, 4) NOT NULL DEFAULT 20.0000,
          effective_from DATE NOT NULL DEFAULT DATE '2025-04-01',
          effective_to DATE,
          needs_manual_review BOOLEAN NOT NULL DEFAULT FALSE,
          parse_note TEXT NOT NULL DEFAULT '',
          is_seed BOOLEAN NOT NULL DEFAULT FALSE,
          created_by INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CHECK (effective_to IS NULL OR effective_to >= effective_from)
        )
      `);
      await pool.query("CREATE INDEX IF NOT EXISTS idx_tax_rate_rules_lookup ON public.tax_rate_rules (tax_section_id, resident_status, effective_from DESC)");
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_tax_rate_rules_seed_unique ON public.tax_rate_rules (tax_section_id, effective_from, resident_status) WHERE is_seed = TRUE");
      await pool.query("INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES('FIN','Finance & Tax Compliance',NULL,5) ON CONFLICT(module_code) DO UPDATE SET module_name='Finance & Tax Compliance'").catch(() => {});
      await pool.query("INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_TAX_MASTER','FIN','TDS & TCS Master (Compliance & Taxes)','FORM',NULL,20) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE").catch(() => {});
    })().catch(e => { schemaPromise = null; throw e; });
  }
  return schemaPromise;
}

async function upsertSections(pool, sections, warnings = []) {
  if (!Array.isArray(sections) || !sections.length) {
    return { ok: false, warnings, seededCounts: { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0, total: 0 }, rulesUpserted: 0, flaggedForReview: [], byReturnForm: {} };
  }
  const client = await pool.connect();
  const counts = { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0, total: 0 };
  const byReturnForm = {};
  let rulesUpserted = 0;
  const flaggedForReview = [];
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5000'");
    await client.query("SET LOCAL statement_timeout = '90000'");
    for (const s of sections) {
      const secRes = await client.query(
        `INSERT INTO public.tax_section_master (
           category, code, old_section, new_section_2025, nature_of_payment,
           default_return_form, responsible_deductor, deduction_trigger, is_active, remarks, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
         ON CONFLICT (category, code, old_section, new_section_2025) DO UPDATE SET
           nature_of_payment = EXCLUDED.nature_of_payment,
           default_return_form = EXCLUDED.default_return_form,
           responsible_deductor = EXCLUDED.responsible_deductor,
           deduction_trigger = EXCLUDED.deduction_trigger,
           is_active = EXCLUDED.is_active,
           remarks = EXCLUDED.remarks,
           updated_at = NOW()
         RETURNING id`,
        [s.category, s.code, s.old_section, s.new_section_2025, s.nature_of_payment, s.default_return_form, s.responsible_deductor, s.deduction_trigger, s.is_active !== false, s.remarks]
      );
      const secId = secRes.rows[0].id;
      const r = s.rule;
      await client.query(
        `INSERT INTO public.tax_rate_rules (
           tax_section_id, resident_status, rate_raw, rate_individual_huf, rate_others,
           threshold_raw, threshold_single, threshold_annual, threshold_period,
           no_pan_rate_fallback, effective_from, effective_to, needs_manual_review, parse_note, is_seed, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,TRUE,NOW())
         ON CONFLICT (tax_section_id, effective_from, resident_status) WHERE is_seed = TRUE DO UPDATE SET
           rate_raw = EXCLUDED.rate_raw,
           rate_individual_huf = EXCLUDED.rate_individual_huf,
           rate_others = EXCLUDED.rate_others,
           threshold_raw = EXCLUDED.threshold_raw,
           threshold_single = EXCLUDED.threshold_single,
           threshold_annual = EXCLUDED.threshold_annual,
           threshold_period = EXCLUDED.threshold_period,
           no_pan_rate_fallback = EXCLUDED.no_pan_rate_fallback,
           effective_to = EXCLUDED.effective_to,
           needs_manual_review = EXCLUDED.needs_manual_review,
           parse_note = EXCLUDED.parse_note,
           updated_at = NOW()`,
        [
          secId, r.resident_status, r.rate_raw, r.rate_individual_huf, r.rate_others,
          r.threshold_raw, r.threshold_single, r.threshold_annual, r.threshold_period,
          r.no_pan_rate_fallback, r.effective_from, r.effective_to, r.needs_manual_review, r.parse_note
        ]
      );
      counts[s.category] = (counts[s.category] || 0) + 1;
      counts.total++;
      const rf = s.default_return_form || "—";
      byReturnForm[rf] = (byReturnForm[rf] || 0) + 1;
      rulesUpserted++;
      if (r.needs_manual_review) {
        flaggedForReview.push({
          category: s.category,
          code: s.code,
          old_section: s.old_section,
          new_section_2025: s.new_section_2025,
          rate_raw: r.rate_raw,
          threshold_raw: r.threshold_raw,
          parse_note: r.parse_note
        });
      }
    }
    await client.query("COMMIT");
    return { ok: true, warnings, seededCounts: counts, byReturnForm, rulesUpserted, flaggedForReview };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function seedFromCsv(pool, csvText, defaultEffectiveFrom = "2025-04-01") {
  const parsed = parseTaxCsv(csvText, defaultEffectiveFrom);
  return upsertSections(pool, parsed.sections, parsed.warnings);
}

async function seedFromDefaultFile(pool) {
  const found = DEFAULT_SEED_PATHS.find(p => fs.existsSync(p));
  if (!found) return { ok: false, fileFound: false, message: "New Text Document.txt not found in workspace." };
  const csvText = fs.readFileSync(found, "utf8");
  const result = await seedFromCsv(pool, csvText);
  return { ...result, fileFound: true, filePath: path.basename(found) };
}

async function permit(pool, user, cid, action) {
  if (!user) return false;
  if (user.is_super_admin === true) return true;
  if (!cid) return false;
  return require("./security-engine").checkPermission(pool, user.user_id, cid, "FIN_TAX_MASTER", action);
}

function numOrNull(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const base = "/api/finance/tax-master";
  if (!urlPath.startsWith(base)) return false;

  try {
    await ensureSchema(pool);
    const cid = await resolveAuthorizedCompanyId(req, user, session);

    if (req.method === "GET" && urlPath === base) {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "TAX MASTER VIEW ACCESS DENIED");
      const u = new URL(req.url, "http://localhost");
      const category = u.searchParams.get("category") || "";
      const trigger = u.searchParams.get("trigger") || "";
      const returnForm = (u.searchParams.get("return_form") || "").trim().toUpperCase();
      const review = u.searchParams.get("review") || "";
      const active = u.searchParams.get("active") || "ALL";
      const q = (u.searchParams.get("q") || "").trim().toLowerCase();
      const txDate = u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10);

      const secRes = await pool.query("SELECT * FROM public.tax_section_master ORDER BY category, code, id");
      const ruleRes = await pool.query("SELECT * FROM public.tax_rate_rules ORDER BY tax_section_id, effective_from DESC, id DESC");
      const rulesBySec = new Map();
      for (const r of ruleRes.rows) {
        if (!rulesBySec.has(String(r.tax_section_id))) rulesBySec.set(String(r.tax_section_id), []);
        rulesBySec.get(String(r.tax_section_id)).push(r);
      }

      const allItems = secRes.rows.map(sec => {
        const rules = rulesBySec.get(String(sec.id)) || [];
        const activeRule = resolveActiveRate(rules, txDate, "BOTH", "OTHERS");
        return { ...sec, rule_count: rules.length, active_rule: activeRule, needs_manual_review: Boolean(activeRule?.needs_manual_review) };
      });

      const counts = {
        total: allItems.length,
        "Domestic TDS": allItems.filter(x => x.category === "Domestic TDS").length,
        "Foreign TDS": allItems.filter(x => x.category === "Foreign TDS").length,
        TCS: allItems.filter(x => x.category === "TCS").length,
        needsReview: allItems.filter(x => x.needs_manual_review).length
      };

      const filtered = allItems.filter(x =>
        (!category || x.category === category) &&
        (!trigger || x.deduction_trigger === trigger) &&
        (!returnForm || String(x.default_return_form || "").toUpperCase() === returnForm) &&
        (review !== "true" || x.needs_manual_review) &&
        (active === "ALL" || String(x.is_active) === (active === "true" ? "true" : "false")) &&
        (!q || `${x.code} ${x.old_section} ${x.new_section_2025} ${x.nature_of_payment} ${x.default_return_form} ${x.responsible_deductor}`.toLowerCase().includes(q))
      );

      const canManage = user?.is_super_admin === true || await permit(pool, user, cid, "EDIT");
      return sendJson(res, 200, {
        success: true,
        sections: filtered,
        counts,
        seedFilePresent: DEFAULT_SEED_PATHS.some(p => fs.existsSync(p)),
        permissions: { canManage }
      });
    }

    if (req.method === "GET" && urlPath === base + "/template.xlsx") {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "TAX MASTER VIEW ACCESS DENIED");
      const u = new URL(req.url, "http://localhost");
      const includeExisting = u.searchParams.get("include_existing") === "true";
      const txDate = u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10);
      let existingRows = [];
      if (includeExisting) {
        const secRes = await pool.query("SELECT * FROM public.tax_section_master ORDER BY category, code, id");
        const ruleRes = await pool.query("SELECT * FROM public.tax_rate_rules ORDER BY tax_section_id, effective_from DESC, id DESC");
        const rulesBySec = new Map();
        for (const r of ruleRes.rows) {
          if (!rulesBySec.has(String(r.tax_section_id))) rulesBySec.set(String(r.tax_section_id), []);
          rulesBySec.get(String(r.tax_section_id)).push(r);
        }
        existingRows = secRes.rows.map(sec => ({
          ...sec,
          active_rule: resolveActiveRate(rulesBySec.get(String(sec.id)) || [], txDate, "BOTH", "OTHERS")
        }));
      }
      const filename = includeExisting
        ? "RAJA-ERP-TDS-TCS-Master-Export.xlsx"
        : "RAJA-ERP-TDS-TCS-Standard-Template.xlsx";
      const cacheKey = includeExisting ? "" : "tax-tds-tcs-standard-template";
      let buffer = cacheKey ? excelCache.get(cacheKey) : null;
      if (!buffer) {
        buffer = Buffer.from(await buildTaxTemplateWorkbook(existingRows));
        if (cacheKey) buffer = excelCache.set(cacheKey, buffer);
      }
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "Content-Length": buffer.length
      });
      res.end(buffer);
      return true;
    }

    if (req.method === "GET" && urlPath === base + "/lookup") {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "TAX MASTER VIEW ACCESS DENIED");
      const u = new URL(req.url, "http://localhost");
      const code = String(u.searchParams.get("code") || "").trim();
      const txDate = String(u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10)).trim();
      const deducteeType = String(u.searchParams.get("deductee_type") || "OTHERS").trim().toUpperCase();
      const residentStatus = String(u.searchParams.get("resident_status") || "BOTH").trim().toUpperCase();
      if (!code) return deny(res, 400, "TAX CODE IS REQUIRED");

      const secRes = await pool.query(
        "SELECT * FROM public.tax_section_master WHERE code=$1 AND is_active=TRUE ORDER BY id LIMIT 1",
        [code]
      );
      if (!secRes.rowCount) return deny(res, 404, "TAX SECTION CODE NOT FOUND");
      const sec = secRes.rows[0];
      const rules = (await pool.query(
        "SELECT * FROM public.tax_rate_rules WHERE tax_section_id=$1 ORDER BY effective_from DESC, id DESC",
        [sec.id]
      )).rows;
      const activeRule = resolveActiveRate(rules, txDate, residentStatus, deducteeType);
      return sendJson(res, 200, { success: true, section: sec, activeRule, query: { code, transaction_date: txDate, deductee_type: deducteeType, resident_status: residentStatus } });
    }

    if (req.method === "POST" && urlPath === base + "/seed") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER SEED ACCESS DENIED");
      const result = await seedFromDefaultFile(pool);
      if (!result.fileFound) return sendJson(res, 404, { success: false, message: "New Text Document.txt not found in workspace. Use Import CSV to upload or paste its contents." });
      return sendJson(res, 200, { success: result.ok, ...result });
    }

    if (req.method === "POST" && urlPath === base + "/import-csv") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER IMPORT ACCESS DENIED");
      const d = await readBody(req, 3 * 1024 * 1024);
      const csvText = String(d.csvText || "");
      if (!csvText.trim()) return deny(res, 400, "CSV CONTENT IS REQUIRED");
      if (csvText.length > 2 * 1024 * 1024) return deny(res, 413, "CSV CONTENT TOO LARGE (MAX 2MB)");
      const effFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(d.effective_from || "")) ? String(d.effective_from) : "2025-04-01";
      const result = await seedFromCsv(pool, csvText, effFrom);
      if (!result.ok) return sendJson(res, 400, { success: false, message: result.warnings.join(" ") || "No valid tax section rows found.", ...result });
      return sendJson(res, 200, { success: true, ...result });
    }

    if (req.method === "POST" && urlPath === base + "/import-xlsx") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER IMPORT ACCESS DENIED");
      const d = await readBody(req, 7 * 1024 * 1024);
      const rawB64 = String(d.fileBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
      if (!rawB64) return deny(res, 400, "EXCEL (.XLSX) FILE IS REQUIRED");
      const buf = Buffer.from(rawB64, "base64");
      if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 413, "EXCEL FILE SIZE MUST BE UNDER 5 MB");
      if (buf[0] !== 0x50 || buf[1] !== 0x4B) return deny(res, 400, "ONLY STANDARD .XLSX WORKBOOKS ARE SUPPORTED");
      const mode = String(d.mode || "preview").toLowerCase() === "commit" ? "commit" : "preview";
      const effFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(d.effective_from || "")) ? String(d.effective_from) : "2025-04-01";
      const parsed = await parseTaxWorkbook(buf, effFrom);
      if (!parsed.rows.length && parsed.warnings.length) {
        return sendJson(res, 400, { success: false, mode, message: parsed.warnings.join(" "), ...parsed });
      }
      if (mode === "preview") {
        return sendJson(res, 200, {
          success: true,
          mode: "preview",
          sheetName: parsed.sheetName,
          summary: parsed.summary,
          warnings: parsed.warnings,
          previewRows: parsed.rows.slice(0, 200).map(r => ({
            excelRow: r.excelRow,
            status: r.status,
            issues: r.issues,
            code: r.section.code,
            category: r.section.category,
            old_section: r.section.old_section,
            new_section_2025: r.section.new_section_2025,
            nature_of_payment: r.section.nature_of_payment,
            default_return_form: r.section.default_return_form,
            deduction_trigger: r.section.deduction_trigger,
            rate_individual_huf: r.section.rule.rate_individual_huf,
            rate_others: r.section.rule.rate_others,
            no_pan_rate_fallback: r.section.rule.no_pan_rate_fallback,
            threshold_period: r.section.rule.threshold_period,
            threshold_single: r.section.rule.threshold_single,
            threshold_annual: r.section.rule.threshold_annual,
            effective_from: r.section.rule.effective_from,
            parse_note: r.section.rule.parse_note
          }))
        });
      }
      const importable = parsed.rows.filter(r => r.status !== "ERROR").map(r => r.section);
      if (!importable.length) {
        return sendJson(res, 400, { success: false, mode: "commit", message: "No valid rows to import. Please fix the highlighted errors.", summary: parsed.summary });
      }
      const result = await upsertSections(pool, importable, parsed.warnings);
      return sendJson(res, 200, {
        success: result.ok,
        mode: "commit",
        sheetName: parsed.sheetName,
        skippedErrorRows: parsed.summary.error,
        summary: parsed.summary,
        ...result
      });
    }

    if (req.method === "POST" && urlPath === base + "/bulk-delete") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER DELETE ACCESS DENIED");
      const d = await readBody(req, 8 * 1024 * 1024);
      const ids = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
      if (!ids.length) return deny(res, 400, "NO TAX SECTION IDS PROVIDED");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '20000'");
        let deletedCount = 0;
        for (let i = 0; i < ids.length; i += 500) {
          const batch = ids.slice(i, i + 500);
          await client.query("DELETE FROM public.tax_rate_rules WHERE tax_section_id = ANY($1::bigint[])", [batch]);
          const del = await client.query("DELETE FROM public.tax_section_master WHERE id = ANY($1::bigint[]) RETURNING id, code", [batch]);
          deletedCount += del.rowCount;
        }
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deleted ${deletedCount} tax section(s).` });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    const detailMatch = urlPath.match(/^\/api\/finance\/tax-master\/(\d+)(?:\/(rules|status))?$/);
    if (detailMatch && req.method === "GET" && !detailMatch[2]) {
      if (!await permit(pool, user, cid, "VIEW")) return deny(res, 403, "TAX MASTER VIEW ACCESS DENIED");
      const id = Number(detailMatch[1]);
      const secRes = await pool.query("SELECT * FROM public.tax_section_master WHERE id=$1", [id]);
      if (!secRes.rowCount) return deny(res, 404, "TAX SECTION NOT FOUND");
      const rules = (await pool.query(
        "SELECT * FROM public.tax_rate_rules WHERE tax_section_id=$1 ORDER BY is_seed ASC, effective_from DESC, id DESC",
        [id]
      )).rows;
      return sendJson(res, 200, { success: true, section: secRes.rows[0], rules });
    }

    if (detailMatch && req.method === "POST" && detailMatch[2] === "rules") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER EDIT ACCESS DENIED");
      const id = Number(detailMatch[1]);
      const exists = await pool.query("SELECT 1 FROM public.tax_section_master WHERE id=$1", [id]);
      if (!exists.rowCount) return deny(res, 404, "TAX SECTION NOT FOUND");
      const d = await readBody(req);
      const resident = VALID_RESIDENTS.includes(String(d.resident_status || "").toUpperCase()) ? String(d.resident_status).toUpperCase() : "BOTH";
      const period = VALID_PERIODS.includes(String(d.threshold_period || "").toUpperCase()) ? String(d.threshold_period).toUpperCase() : "NONE";
      const effFrom = String(d.effective_from || "").trim();
      const effTo = String(d.effective_to || "").trim() || null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effFrom)) return deny(res, 400, "EFFECTIVE FROM DATE (YYYY-MM-DD) IS REQUIRED");
      if (effTo && (!/^\d{4}-\d{2}-\d{2}$/.test(effTo) || effTo < effFrom)) return deny(res, 400, "EFFECTIVE TO DATE MUST BE ON OR AFTER EFFECTIVE FROM DATE");
      const noPan = numOrNull(d.no_pan_rate_fallback);
      const ins = await pool.query(
        `INSERT INTO public.tax_rate_rules (
           tax_section_id, resident_status, rate_raw, rate_individual_huf, rate_others,
           threshold_raw, threshold_single, threshold_annual, threshold_period,
           no_pan_rate_fallback, effective_from, effective_to, needs_manual_review, parse_note, is_seed, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,FALSE,$13,FALSE,$14)
         RETURNING *`,
        [
          id, resident,
          String(d.rate_raw || "").trim(),
          numOrNull(d.rate_individual_huf),
          numOrNull(d.rate_others),
          String(d.threshold_raw || "").trim(),
          numOrNull(d.threshold_single),
          numOrNull(d.threshold_annual),
          period,
          noPan === null ? 20 : noPan,
          effFrom,
          effTo,
          String(d.parse_note || "User-added date-effective override").trim(),
          user?.user_id || null
        ]
      );
      return sendJson(res, 201, { success: true, rule: ins.rows[0] });
    }

    if (detailMatch && req.method === "PATCH" && detailMatch[2] === "status") {
      if (!await permit(pool, user, cid, "EDIT")) return deny(res, 403, "TAX MASTER EDIT ACCESS DENIED");
      const id = Number(detailMatch[1]);
      const d = await readBody(req);
      const isActive = Boolean(d.is_active);
      const upd = await pool.query(
        "UPDATE public.tax_section_master SET is_active=$2, updated_at=NOW() WHERE id=$1 RETURNING id, code, is_active",
        [id, isActive]
      );
      if (!upd.rowCount) return deny(res, 404, "TAX SECTION NOT FOUND");
      return sendJson(res, 200, { success: true, section: upd.rows[0] });
    }

    return deny(res, 404, "TAX MASTER ENDPOINT NOT FOUND");
  } catch (e) {
    const code = String(e?.code || "");
    if (code === "57014" || code === "55P03" || code === "57P03" || code === "08006" || code === "08001" || code === "ECONNREFUSED" || code === "ETIMEDOUT") {
      console.error("[TAX MASTER API TIMEOUT/DB]", code, e?.message || e);
      return deny(res, 503, "Database timed out or temporarily busy. No partial data was saved. Please retry.");
    }
    console.error("[TAX MASTER API]", e);
    return deny(res, e.statusCode || 500, e.message || "TAX MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, upsertSections, seedFromCsv, seedFromDefaultFile, VALID_CATEGORIES };
