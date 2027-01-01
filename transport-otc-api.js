"use strict";
const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");

const SCHEMA_SQL = fs.readFileSync(path.join(__dirname, "transport-otc-migration.sql"), "utf8");
let schemaReady = false;
let schemaPromise = null;

async function ensureSchema(pool) {
  if (schemaReady) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await pool.query(SCHEMA_SQL);
      schemaReady = true;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

const clean = (v, max = 240) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, max);
const num = (v, def = 0) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : def;
};
const posInt = (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const isoDate = (v) => {
  const s = clean(v, 30);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};

const RATE_BASIS_SET = new Set(["PER_TRIP", "PER_MT", "PER_KG", "PER_KM", "PER_KL", "FIXED_LUMPSUM"]);
const BILLING_BASIS_SET = new Set(["TBB", "PAID", "TO_PAY"]);
const VEHICLE_SOURCE_SET = new Set(["OWNED", "ATTACHED", "MARKET"]);

function parseFy(req, body) {
  const raw = clean(req.headers["x-financial-year"] || body?.financial_year || "2026-27", 16);
  return /^\d{4}-\d{2}$/.test(raw) ? raw : "2026-27";
}
function parseBranchId(req, body) {
  const raw = req.headers["x-branch-id"] || body?.branch_id;
  return posInt(raw);
}
function actorInfo(user) {
  return {
    id: posInt(user?.user_id || user?.id) || null,
    label: clean(user?.full_name || user?.name || user?.username || user?.email || "system", 120)
  };
}

async function nextDocNo(client, cid, fy, docType, prefix) {
  const res = await client.query(
    `INSERT INTO public.erp_otc_doc_seq (company_id, financial_year, doc_type, last_no)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (company_id, financial_year, doc_type)
     DO UPDATE SET last_no = public.erp_otc_doc_seq.last_no + 1, updated_at = NOW()
     RETURNING last_no`,
    [cid, fy, docType]
  );
  const n = Number(res.rows?.[0]?.last_no || 1);
  return `${prefix}-${fy.slice(2, 4)}${fy.slice(5, 7)}-${String(n).padStart(4, "0")}`;
}

function calcLine(line) {
  const basis = RATE_BASIS_SET.has(String(line.rate_basis || "").toUpperCase())
    ? String(line.rate_basis).toUpperCase()
    : "PER_TRIP";
  const qty = Math.max(0, num(line.estimated_qty, 1));
  const minWt = Math.max(0, num(line.guaranteed_min_weight, 0));
  const effQty = (basis === "PER_MT" || basis === "PER_KG" || basis === "PER_KL") ? Math.max(qty, minWt) : Math.max(qty, 1);
  const custRate = Math.max(0, num(line.customer_freight_rate, 0));
  const mktRate = Math.max(0, num(line.estimated_market_hire_rate, 0));
  const custTotal = basis === "FIXED_LUMPSUM" ? custRate : +(effQty * custRate).toFixed(2);
  const mktTotal = basis === "FIXED_LUMPSUM" ? mktRate : +(effQty * mktRate).toFixed(2);
  const marginAmt = +(custTotal - mktTotal).toFixed(2);
  const marginPct = custTotal > 0 ? +((marginAmt / custTotal) * 100).toFixed(2) : 0;
  return {
    origin_city: clean(line.origin_city, 120),
    destination_city: clean(line.destination_city, 120),
    vehicle_type: clean(line.vehicle_type, 100),
    rate_basis: basis,
    estimated_qty: qty,
    guaranteed_min_weight: minWt,
    customer_freight_rate: custRate,
    estimated_market_hire_rate: mktRate,
    line_customer_total: custTotal,
    line_market_total: mktTotal,
    line_margin_amt: marginAmt,
    line_margin_pct: marginPct,
    notes: clean(line.notes, 400)
  };
}

function handleTxErr(err, res, sendJson, label) {
  const code = String(err?.code || "");
  if (err?.statusCode) return sendJson(res, err.statusCode, { success: false, message: err.message });
  if (code === "57014" || code === "55P03" || /timeout/i.test(String(err?.message || ""))) {
    return sendJson(res, 503, { success: false, message: "Database is busy or timed out. No partial data was saved. Please retry." });
  }
  if (code === "23505" || code === "22P02" || code === "23514") {
    return sendJson(res, 400, { success: false, message: err?.detail || err?.message || "Invalid or duplicate document." });
  }
  console.error(`OTC ERROR [${label}]:`, code, err?.message || err);
  return sendJson(res, 500, { success: false, message: "Internal server error. Please retry." });
}

async function safeQuery(pool, sql, params) {
  try {
    const r = await pool.query(sql, params);
    return r.rows || [];
  } catch {
    return [];
  }
}

function safeExcelCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

async function sendXlsx(res, filename, sheetName, columns, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.columns = columns;
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  for (const row of rows) {
    const safeRow = {};
    for (const col of columns) safeRow[col.key] = safeExcelCell(row?.[col.key]);
    ws.addRow(safeRow);
  }
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  const safeName = String(filename || "OTC_Export.xlsx").replace(/[^A-Za-z0-9._-]/g, "_");
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safeName}"`,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function computeVehicleComplianceWarning(client, cid, vehiclePk) {
  if (!vehiclePk) return "";
  try {
    const vRes = await client.query(
      `SELECT data, reg_no FROM public.erp_vehicle_master_v2 WHERE company_id=$1 AND vehicle_pk=$2`,
      [cid, vehiclePk]
    );
    const data = vRes.rows?.[0]?.data || {};
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const dateKeys = Object.keys(data).filter((k) => /(expiry|valid_upto|valid_till|fitness|insurance|puc|permit|tax_due)/i.test(k));
    const warnings = [];
    for (const k of dateKeys) {
      const d = isoDate(data[k]);
      if (!d) continue;
      if (d < today) warnings.push(`${k.replace(/_/g, " ")} EXPIRED (${d})`);
      else if (d <= soon) warnings.push(`${k.replace(/_/g, " ")} expiring ${d}`);
    }
    return warnings.join("; ");
  } catch {
    return "";
  }
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  // Always run DDL strictly before any transaction
  try {
    await ensureSchema(pool);
  } catch (err) {
    console.error("OTC SCHEMA ERROR:", err?.message || err);
    return deny(res, 503, "Database temporarily unavailable. Please retry.");
  }

  const parts = urlPath.replace(/^\/api\/otc\/?/, "").split("/").filter(Boolean);
  const resType = parts[0] || "";
  const idPart = parts[1] || "";
  const action = parts[2] || "";
  const urlObj = new URL(req.url, "http://localhost");
  const sp = urlObj.searchParams;
  const fy = parseFy(req, null);
  const actor = actorInfo(user);

  // ---------- META / LOOKUPS ----------
  if (req.method === "GET" && resType === "meta") {
    const [vehicles, gstRows, tdsRows, parties, enquiries] = await Promise.all([
      safeQuery(pool, `SELECT vehicle_pk, vehicle_code, reg_no, display_name, ownership_name, status FROM public.erp_vehicle_master_v2 WHERE company_id=$1 ORDER BY reg_no LIMIT 500`, [cid]),
      safeQuery(pool, `SELECT id, classification_code, description, hsn_sac_code, COALESCE(gst_rate, 0) AS gst_rate, COALESCE(is_rcm, FALSE) AS is_rcm FROM public.gst_classifications WHERE company_id=$1 AND COALESCE(status,'ACTIVE')='ACTIVE' ORDER BY classification_code LIMIT 200`, [cid]),
      safeQuery(pool, `SELECT id, code, title, COALESCE(rate_individual, 1) AS rate_pct FROM public.tax_section_master WHERE UPPER(COALESCE(category,'')) LIKE '%TDS%' ORDER BY code LIMIT 100`, []),
      safeQuery(pool, `SELECT party_id, party_code, party_name, gstin, mobile, contact_person FROM public.party_master WHERE company_id=$1 AND COALESCE(is_active,TRUE)=TRUE ORDER BY party_name LIMIT 300`, [cid]),
      safeQuery(pool, `SELECT enquiry_id, enquiry_number, company_name FROM public.enquiries WHERE company_id=$1 ORDER BY enquiry_id DESC LIMIT 100`, [cid])
    ]);
    return sendJson(res, 200, { success: true, vehicles, gstClassifications: gstRows, tdsSections: tdsRows, parties, enquiries });
  }

  // ---------- EXCEL EXPORTS ----------
  if (req.method === "GET" && idPart === "export.xlsx") {
    if (resType === "quotations") {
      const rows = await safeQuery(pool, `SELECT * FROM public.erp_quotations WHERE company_id=$1 ORDER BY quotation_id DESC LIMIT 2000`, [cid]);
      return sendXlsx(res, "QTN-01_Quotations.xlsx", "QUOTATIONS", [
        { header: "Quote No", key: "quotation_no", width: 18 },
        { header: "Rev", key: "revision_no", width: 8 },
        { header: "Date", key: "quotation_date", width: 14 },
        { header: "Valid Upto", key: "valid_upto_date", width: 14 },
        { header: "Party", key: "party_name", width: 28 },
        { header: "Billing", key: "billing_basis", width: 10 },
        { header: "Customer Freight", key: "total_customer_freight", width: 16 },
        { header: "Surcharges", key: "total_surcharges", width: 14 },
        { header: "Market Hire (Int)", key: "total_market_hire", width: 16 },
        { header: "Margin Amt", key: "expected_margin_amt", width: 14 },
        { header: "Margin %", key: "expected_margin_pct", width: 10 },
        { header: "Status", key: "status", width: 12 }
      ], rows);
    }
    if (resType === "indents") {
      const rows = await safeQuery(pool, `SELECT * FROM public.erp_indents WHERE company_id=$1 ORDER BY indent_id DESC LIMIT 2000`, [cid]);
      return sendXlsx(res, "IND-01_Indents.xlsx", "INDENTS", [
        { header: "Indent No", key: "indent_no", width: 18 },
        { header: "Date", key: "indent_date", width: 14 },
        { header: "Party", key: "party_name", width: 28 },
        { header: "Origin", key: "origin_city", width: 16 },
        { header: "Destination", key: "destination_city", width: 16 },
        { header: "Vehicle Source", key: "vehicle_source", width: 14 },
        { header: "Lorry Hire", key: "lorry_hire_rate", width: 14 },
        { header: "Expected Freight", key: "expected_freight", width: 16 },
        { header: "Status", key: "status", width: 12 }
      ], rows);
    }
    if (resType === "lrs") {
      const rows = await safeQuery(pool, `SELECT * FROM public.erp_consignment_notes WHERE company_id=$1 ORDER BY lr_id DESC LIMIT 2000`, [cid]);
      return sendXlsx(res, "LR-01_Consignment_Notes.xlsx", "LR_REGISTER", [
        { header: "LR No", key: "lr_no", width: 18 },
        { header: "Date", key: "lr_date", width: 14 },
        { header: "Consignor", key: "consignor_name", width: 24 },
        { header: "Consignee", key: "consignee_name", width: 24 },
        { header: "Origin", key: "origin_city", width: 15 },
        { header: "Destination", key: "destination_city", width: 15 },
        { header: "Basis", key: "payment_basis", width: 10 },
        { header: "Actual Wt (kg)", key: "actual_weight_kg", width: 14 },
        { header: "Charged Wt (kg)", key: "charged_weight_kg", width: 14 },
        { header: "Freight Amt", key: "freight_amount", width: 14 },
        { header: "E-Way Bill", key: "eway_bill_no", width: 18 },
        { header: "Status", key: "status", width: 14 }
      ], rows);
    }
    if (resType === "trips") {
      const rows = await safeQuery(pool, `SELECT * FROM public.erp_trips WHERE company_id=$1 ORDER BY trip_id DESC LIMIT 2000`, [cid]);
      return sendXlsx(res, "TRP-01_Trip_Sheets.xlsx", "TRIPS", [
        { header: "Trip No", key: "trip_no", width: 18 },
        { header: "Date", key: "trip_date", width: 14 },
        { header: "Vehicle", key: "vehicle_reg_no", width: 16 },
        { header: "Source", key: "vehicle_source", width: 12 },
        { header: "Driver", key: "driver_name", width: 20 },
        { header: "Open KM", key: "opening_km", width: 12 },
        { header: "Close KM", key: "closing_km", width: 12 },
        { header: "Total KM", key: "total_km", width: 12 },
        { header: "Market Hire", key: "market_hire_total", width: 14 },
        { header: "Balance Hire", key: "market_hire_balance", width: 14 },
        { header: "Status", key: "status", width: 14 }
      ], rows);
    }
    if (resType === "invoices") {
      const rows = await safeQuery(pool, `SELECT * FROM public.erp_otc_invoices WHERE company_id=$1 ORDER BY invoice_id DESC LIMIT 2000`, [cid]);
      return sendXlsx(res, "INV_SET_Register.xlsx", "INVOICES", [
        { header: "Voucher No", key: "invoice_no", width: 18 },
        { header: "Type", key: "voucher_type", width: 12 },
        { header: "Date", key: "invoice_date", width: 14 },
        { header: "Party", key: "party_name", width: 28 },
        { header: "Taxable", key: "taxable_amount", width: 14 },
        { header: "GST %", key: "gst_rate_pct", width: 10 },
        { header: "GST Amt", key: "gst_amount", width: 14 },
        { header: "TDS Amt", key: "tds_amount", width: 14 },
        { header: "Net Amt", key: "net_amount", width: 14 },
        { header: "Status", key: "status", width: 12 }
      ], rows);
    }
  }

  // ---------- QTN-01 QUOTATIONS ----------
  if (resType === "quotations") {
    if (req.method === "GET" && !idPart) {
      const q = clean(sp.get("q"), 120);
      const r = await pool.query(
        `SELECT * FROM public.erp_quotations
         WHERE company_id=$1 AND ($2='' OR quotation_no ILIKE '%'||$2||'%' OR party_name ILIKE '%'||$2||'%')
         ORDER BY quotation_id DESC LIMIT 500`,
        [cid, q]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }
    if (req.method === "GET" && posInt(idPart)) {
      const qid = posInt(idPart);
      const [h, lines, charges] = await Promise.all([
        pool.query(`SELECT * FROM public.erp_quotations WHERE company_id=$1 AND quotation_id=$2`, [cid, qid]),
        pool.query(`SELECT * FROM public.erp_quotation_lines WHERE company_id=$1 AND quotation_id=$2 ORDER BY line_id`, [cid, qid]),
        pool.query(`SELECT * FROM public.erp_quotation_charges WHERE company_id=$1 AND quotation_id=$2 ORDER BY charge_id`, [cid, qid])
      ]);
      if (!h.rowCount) return deny(res, 404, "QUOTATION NOT FOUND");
      return sendJson(res, 200, { success: true, quotation: h.rows[0], lines: lines.rows || [], charges: charges.rows || [] });
    }
    if (req.method === "POST" && posInt(idPart) && action === "approve") {
      const qid = posInt(idPart);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const u = await client.query(
          `UPDATE public.erp_quotations
           SET status='APPROVED', approved_by=$3, approved_by_label=$4, approved_at=NOW(), updated_by=$3, updated_by_label=$4, updated_at=NOW()
           WHERE company_id=$1 AND quotation_id=$2 AND status='DRAFT'
           RETURNING *`,
          [cid, qid, actor.id, actor.label]
        );
        if (!u.rowCount) { await client.query("ROLLBACK"); return deny(res, 400, "Only DRAFT quotations can be approved."); }
        await client.query("COMMIT");
        return sendJson(res, 200, { success: true, quotation: u.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "QTN_APPROVE");
      } finally { client.release(); }
    }
    if (req.method === "POST" && posInt(idPart) && action === "revise") {
      const qid = posInt(idPart);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const origRes = await client.query(`SELECT * FROM public.erp_quotations WHERE company_id=$1 AND quotation_id=$2`, [cid, qid]);
        if (!origRes.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "QUOTATION NOT FOUND"); }
        const orig = origRes.rows[0];
        const countRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM public.erp_quotations WHERE company_id=$1 AND quotation_no=$2`, [cid, orig.quotation_no]);
        const nextRev = `R${countRes.rows[0].cnt}`;
        const ins = await client.query(
          `INSERT INTO public.erp_quotations
           (company_id, branch_id, financial_year, quotation_no, revision_no, parent_quotation_id, enquiry_id, customer_id, party_name, party_gstin, contact_person, contact_phone, quotation_date, valid_upto_date, billing_basis, free_loading_hours, free_unloading_hours, detention_rate_per_day, gst_classification_id, gst_label, gst_rate_pct, total_customer_freight, total_surcharges, total_market_hire, expected_margin_amt, expected_margin_pct, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,CURRENT_DATE,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,'DRAFT',$27,$28,$27,$28)
           RETURNING *`,
          [cid, orig.branch_id, orig.financial_year, orig.quotation_no, nextRev, qid, orig.enquiry_id, orig.customer_id, orig.party_name, orig.party_gstin, orig.contact_person, orig.contact_phone, orig.valid_upto_date, orig.billing_basis, orig.free_loading_hours, orig.free_unloading_hours, orig.detention_rate_per_day, orig.gst_classification_id, orig.gst_label, orig.gst_rate_pct, orig.total_customer_freight, orig.total_surcharges, orig.total_market_hire, orig.expected_margin_amt, orig.expected_margin_pct, orig.remarks, actor.id, actor.label]
        );
        const newQid = ins.rows[0].quotation_id;
        await client.query(
          `INSERT INTO public.erp_quotation_lines (quotation_id, company_id, origin_city, destination_city, vehicle_type, rate_basis, estimated_qty, guaranteed_min_weight, customer_freight_rate, estimated_market_hire_rate, line_customer_total, line_market_total, line_margin_amt, line_margin_pct, notes)
           SELECT $1, company_id, origin_city, destination_city, vehicle_type, rate_basis, estimated_qty, guaranteed_min_weight, customer_freight_rate, estimated_market_hire_rate, line_customer_total, line_market_total, line_margin_amt, line_margin_pct, notes
           FROM public.erp_quotation_lines WHERE company_id=$2 AND quotation_id=$3`,
          [newQid, cid, qid]
        );
        await client.query(
          `INSERT INTO public.erp_quotation_charges (quotation_id, company_id, charge_type, description, amount)
           SELECT $1, company_id, charge_type, description, amount
           FROM public.erp_quotation_charges WHERE company_id=$2 AND quotation_id=$3`,
          [newQid, cid, qid]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, quotation: ins.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "QTN_REVISE");
      } finally { client.release(); }
    }
    if (req.method === "POST" && posInt(idPart) && action === "convert-to-indent") {
      const qid = posInt(idPart);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const qRes = await client.query(`SELECT * FROM public.erp_quotations WHERE company_id=$1 AND quotation_id=$2 FOR UPDATE`, [cid, qid]);
        if (!qRes.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "QUOTATION NOT FOUND"); }
        const qtn = qRes.rows[0];
        if (qtn.status !== "APPROVED" && qtn.status !== "CONVERTED") {
          await client.query("ROLLBACK");
          return deny(res, 400, "Approve quotation before converting to Indent (IND-01).");
        }
        const lnRes = await client.query(`SELECT * FROM public.erp_quotation_lines WHERE company_id=$1 AND quotation_id=$2 ORDER BY line_id LIMIT 1`, [cid, qid]);
        const line = lnRes.rows[0] || {};
        const indentNo = await nextDocNo(client, cid, qtn.financial_year || fy, "IND", "IND");
        const ins = await client.query(
          `INSERT INTO public.erp_indents
           (company_id, branch_id, financial_year, indent_no, indent_date, quotation_id, quotation_ref, customer_id, party_name, origin_city, destination_city, vehicle_type, vehicle_source, lorry_hire_rate, expected_freight, billing_basis, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,CURRENT_DATE,$5,$6,$7,$8,$9,$10,$11,'MARKET',$12,$13,$14,$15,'OPEN',$16,$17,$16,$17)
           RETURNING *`,
          [cid, qtn.branch_id, qtn.financial_year || fy, indentNo, qid, `${qtn.quotation_no}-${qtn.revision_no}`, qtn.customer_id, qtn.party_name, line.origin_city || "", line.destination_city || "", line.vehicle_type || "", num(qtn.total_market_hire, 0), num(qtn.total_customer_freight, 0) + num(qtn.total_surcharges, 0), qtn.billing_basis || "TBB", `Converted from ${qtn.quotation_no}-${qtn.revision_no}`, actor.id, actor.label]
        );
        await client.query(`UPDATE public.erp_quotations SET status='CONVERTED', updated_at=NOW() WHERE company_id=$1 AND quotation_id=$2`, [cid, qid]);
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, indent: ins.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "QTN_CONVERT");
      } finally { client.release(); }
    }
    if (req.method === "POST" && !idPart) {
      const d = await readBody(req, 512 * 1024);
      const partyName = clean(d.party_name, 200);
      if (!partyName) return deny(res, 400, "Customer / Party Name is required.");
      const linesRaw = Array.isArray(d.lines) ? d.lines : [];
      if (!linesRaw.length) return deny(res, 400, "At least one freight rate line is required.");
      const calcLines = linesRaw.map(calcLine);
      if (calcLines.some((l) => !l.origin_city || !l.destination_city)) {
        return deny(res, 400, "Origin and Destination city are required on every rate line.");
      }
      const charges = (Array.isArray(d.charges) ? d.charges : [])
        .map((c) => ({ charge_type: clean(c.charge_type, 80), description: clean(c.description, 200), amount: Math.max(0, num(c.amount, 0)) }))
        .filter((c) => c.charge_type && c.amount >= 0);

      const totCust = +calcLines.reduce((s, l) => s + l.line_customer_total, 0).toFixed(2);
      const totMkt = +calcLines.reduce((s, l) => s + l.line_market_total, 0).toFixed(2);
      const totChg = +charges.reduce((s, c) => s + c.amount, 0).toFixed(2);
      const grandCust = +(totCust + totChg).toFixed(2);
      const marginAmt = +(grandCust - totMkt).toFixed(2);
      const marginPct = grandCust > 0 ? +((marginAmt / grandCust) * 100).toFixed(2) : 0;
      const billing = BILLING_BASIS_SET.has(String(d.billing_basis || "").toUpperCase()) ? String(d.billing_basis).toUpperCase() : "TBB";

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const qNo = clean(d.quotation_no, 40) || await nextDocNo(client, cid, parseFy(req, d), "QTN", "QTN");
        const ins = await client.query(
          `INSERT INTO public.erp_quotations
           (company_id, branch_id, financial_year, quotation_no, revision_no, enquiry_id, customer_id, party_name, party_gstin, contact_person, contact_phone, quotation_date, valid_upto_date, billing_basis, free_loading_hours, free_unloading_hours, detention_rate_per_day, gst_classification_id, gst_label, gst_rate_pct, total_customer_freight, total_surcharges, total_market_hire, expected_margin_amt, expected_margin_pct, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,'R0',$5,$6,$7,$8,$9,$10,COALESCE($11::date,CURRENT_DATE),$12::date,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,'DRAFT',$26,$27,$26,$27)
           RETURNING *`,
          [cid, parseBranchId(req, d), parseFy(req, d), qNo, posInt(d.enquiry_id), posInt(d.customer_id), partyName, clean(d.party_gstin, 20), clean(d.contact_person, 120), clean(d.contact_phone, 30), isoDate(d.quotation_date), isoDate(d.valid_upto_date), billing, Math.max(0, num(d.free_loading_hours)), Math.max(0, num(d.free_unloading_hours)), Math.max(0, num(d.detention_rate_per_day)), posInt(d.gst_classification_id), clean(d.gst_label, 120), Math.max(0, num(d.gst_rate_pct)), totCust, totChg, totMkt, marginAmt, marginPct, clean(d.remarks, 1000), actor.id, actor.label]
        );
        const qid = ins.rows[0].quotation_id;
        for (const l of calcLines) {
          await client.query(
            `INSERT INTO public.erp_quotation_lines (quotation_id, company_id, origin_city, destination_city, vehicle_type, rate_basis, estimated_qty, guaranteed_min_weight, customer_freight_rate, estimated_market_hire_rate, line_customer_total, line_market_total, line_margin_amt, line_margin_pct, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
            [qid, cid, l.origin_city, l.destination_city, l.vehicle_type, l.rate_basis, l.estimated_qty, l.guaranteed_min_weight, l.customer_freight_rate, l.estimated_market_hire_rate, l.line_customer_total, l.line_market_total, l.line_margin_amt, l.line_margin_pct, l.notes]
          );
        }
        for (const c of charges) {
          await client.query(
            `INSERT INTO public.erp_quotation_charges (quotation_id, company_id, charge_type, description, amount) VALUES ($1,$2,$3,$4,$5)`,
            [qid, cid, c.charge_type, c.description, c.amount]
          );
        }
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, quotation: ins.rows[0], lines: calcLines, charges });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "QTN_CREATE");
      } finally { client.release(); }
    }
  }

  // ---------- IND-01 INDENTS ----------
  if (resType === "indents") {
    if (req.method === "GET" && !idPart) {
      const q = clean(sp.get("q"), 120);
      const r = await pool.query(
        `SELECT * FROM public.erp_indents
         WHERE company_id=$1 AND ($2='' OR indent_no ILIKE '%'||$2||'%' OR party_name ILIKE '%'||$2||'%' OR origin_city ILIKE '%'||$2||'%' OR destination_city ILIKE '%'||$2||'%')
         ORDER BY indent_id DESC LIMIT 500`,
        [cid, q]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }
    if (req.method === "POST" && !idPart) {
      const d = await readBody(req);
      const partyName = clean(d.party_name, 200);
      const origin = clean(d.origin_city, 120);
      const dest = clean(d.destination_city, 120);
      if (!partyName || !origin || !dest) return deny(res, 400, "Party, Origin City, and Destination City are required.");
      const src = VEHICLE_SOURCE_SET.has(String(d.vehicle_source || "").toUpperCase()) ? String(d.vehicle_source).toUpperCase() : "OWNED";
      const billing = BILLING_BASIS_SET.has(String(d.billing_basis || "").toUpperCase()) ? String(d.billing_basis).toUpperCase() : "TBB";
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const indNo = await nextDocNo(client, cid, parseFy(req, d), "IND", "IND");
        const ins = await client.query(
          `INSERT INTO public.erp_indents
           (company_id, branch_id, financial_year, indent_no, indent_date, quotation_id, quotation_ref, contract_ref, customer_id, party_name, origin_city, destination_city, vehicle_type, required_date, vehicle_source, broker_ref, transporter_ref, lorry_hire_rate, expected_freight, billing_basis, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,COALESCE($5::date,CURRENT_DATE),$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15,$16,$17,$18,$19,$20,$21,'OPEN',$22,$23,$22,$23)
           RETURNING *`,
          [cid, parseBranchId(req, d), parseFy(req, d), indNo, isoDate(d.indent_date), posInt(d.quotation_id), clean(d.quotation_ref, 60), clean(d.contract_ref, 80), posInt(d.customer_id), partyName, origin, dest, clean(d.vehicle_type, 100), isoDate(d.required_date), src, clean(d.broker_ref, 140), clean(d.transporter_ref, 140), Math.max(0, num(d.lorry_hire_rate)), Math.max(0, num(d.expected_freight)), billing, clean(d.remarks, 1000), actor.id, actor.label]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, indent: ins.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "IND_CREATE");
      } finally { client.release(); }
    }
  }

  // ---------- LR-01 CONSIGNMENT NOTES / BILTY ----------
  if (resType === "lrs") {
    if (req.method === "GET" && !idPart) {
      const q = clean(sp.get("q"), 120);
      const st = clean(sp.get("status"), 20).toUpperCase();
      const r = await pool.query(
        `SELECT * FROM public.erp_consignment_notes
         WHERE company_id=$1
           AND ($2='' OR status=$2)
           AND ($3='' OR lr_no ILIKE '%'||$3||'%' OR consignor_name ILIKE '%'||$3||'%' OR consignee_name ILIKE '%'||$3||'%')
         ORDER BY lr_id DESC LIMIT 500`,
        [cid, st, q]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }
    if (req.method === "POST" && !idPart) {
      const d = await readBody(req);
      const consignor = clean(d.consignor_name, 200);
      const consignee = clean(d.consignee_name, 200);
      const origin = clean(d.origin_city, 120);
      const dest = clean(d.destination_city, 120);
      if (!consignor || !consignee || !origin || !dest) return deny(res, 400, "Consignor, Consignee, Origin, and Destination are required.");
      const basis = BILLING_BASIS_SET.has(String(d.payment_basis || "").toUpperCase()) ? String(d.payment_basis).toUpperCase() : "TBB";
      const actualWt = Math.max(0, num(d.actual_weight_kg));
      const chargedWt = Math.max(actualWt, num(d.charged_weight_kg));
      const fRate = Math.max(0, num(d.freight_rate));
      const fAmt = num(d.freight_amount) > 0 ? Math.max(0, num(d.freight_amount)) : fRate;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const lrNo = await nextDocNo(client, cid, parseFy(req, d), "LR", "LR");
        const ins = await client.query(
          `INSERT INTO public.erp_consignment_notes
           (company_id, branch_id, financial_year, lr_no, lr_date, indent_id, indent_ref, consignor_name, consignor_gstin, consignee_name, consignee_gstin, origin_city, destination_city, payment_basis, cargo_description, packages, actual_weight_kg, charged_weight_kg, freight_rate, freight_amount, eway_bill_no, eway_bill_valid_upto, declared_value, gst_classification_id, gst_rate_pct, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,COALESCE($5::date,CURRENT_DATE),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::date,$23,$24,$25,$26,'BOOKED',$27,$28,$27,$28)
           RETURNING *`,
          [cid, parseBranchId(req, d), parseFy(req, d), lrNo, isoDate(d.lr_date), posInt(d.indent_id), clean(d.indent_ref, 60), consignor, clean(d.consignor_gstin, 20), consignee, clean(d.consignee_gstin, 20), origin, dest, basis, clean(d.cargo_description, 300), Math.max(0, Math.floor(num(d.packages))), actualWt, chargedWt, fRate, fAmt, clean(d.eway_bill_no, 40), isoDate(d.eway_bill_valid_upto), Math.max(0, num(d.declared_value)), posInt(d.gst_classification_id), Math.max(0, num(d.gst_rate_pct)), clean(d.remarks, 1000), actor.id, actor.label]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, lr: ins.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "LR_CREATE");
      } finally { client.release(); }
    }
  }

  // ---------- TRP-01 TRIPS ----------
  if (resType === "trips") {
    if (req.method === "GET" && !idPart) {
      const q = clean(sp.get("q"), 120);
      const r = await pool.query(
        `SELECT t.*, p.pod_id, p.diesel_amount, p.toll_amount, p.total_expense_amt, p.pod_received_date, p.verified AS pod_verified, p.shortage_damage_notes, p.next_pm_due_km
         FROM public.erp_trips t
         LEFT JOIN public.erp_trip_pods p ON p.trip_id = t.trip_id AND p.company_id = t.company_id
         WHERE t.company_id=$1 AND ($2='' OR t.trip_no ILIKE '%'||$2||'%' OR t.vehicle_reg_no ILIKE '%'||$2||'%' OR COALESCE(t.driver_name,'') ILIKE '%'||$2||'%')
         ORDER BY t.trip_id DESC LIMIT 500`,
        [cid, q]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }
    if (req.method === "POST" && !idPart) {
      const d = await readBody(req);
      const regNo = clean(d.vehicle_reg_no, 40).toUpperCase();
      if (!regNo) return deny(res, 400, "Vehicle Registration No is required.");
      const src = VEHICLE_SOURCE_SET.has(String(d.vehicle_source || "").toUpperCase()) ? String(d.vehicle_source).toUpperCase() : "OWNED";
      const lrIds = [...new Set((Array.isArray(d.lr_ids) ? d.lr_ids : []).map(posInt).filter(Boolean))];
      const mktTotal = Math.max(0, num(d.market_hire_total));
      const mktAdv = Math.max(0, num(d.market_hire_advance));
      const mktBal = Math.max(0, +(mktTotal - mktAdv).toFixed(2));
      const vPk = posInt(d.vehicle_pk);

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const warn = await computeVehicleComplianceWarning(client, cid, vPk);
        const tripNo = await nextDocNo(client, cid, parseFy(req, d), "TRP", "TRP");
        let lrNos = [];
        if (lrIds.length) {
          const lrRes = await client.query(
            `UPDATE public.erp_consignment_notes SET status='DISPATCHED', updated_at=NOW()
             WHERE company_id=$1 AND lr_id = ANY($2::bigint[]) RETURNING lr_no`,
            [cid, lrIds]
          );
          lrNos = (lrRes.rows || []).map((x) => x.lr_no);
        }
        const indId = posInt(d.indent_id);
        if (indId) {
          await client.query(`UPDATE public.erp_indents SET status='DISPATCHED', updated_at=NOW() WHERE company_id=$1 AND indent_id=$2`, [cid, indId]);
        }
        const ins = await client.query(
          `INSERT INTO public.erp_trips
           (company_id, branch_id, financial_year, trip_no, trip_date, indent_id, vehicle_pk, vehicle_reg_no, vehicle_source, transporter_ref, driver_name, driver_ref, helper_name, helper_ref, lr_ids, lr_nos, opening_km, cash_advance, bank_advance, fuel_card_advance, market_hire_total, market_hire_advance, market_hire_balance, compliance_warning, remarks, status, created_by, created_by_label, updated_by, updated_by_label)
           VALUES ($1,$2,$3,$4,COALESCE($5::date,CURRENT_DATE),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25,'DISPATCHED',$26,$27,$26,$27)
           RETURNING *`,
          [cid, parseBranchId(req, d), parseFy(req, d), tripNo, isoDate(d.trip_date), indId, vPk, regNo, src, clean(d.transporter_ref, 140), clean(d.driver_name, 120), clean(d.driver_ref, 80), clean(d.helper_name, 120), clean(d.helper_ref, 80), JSON.stringify(lrIds), JSON.stringify(lrNos), Math.max(0, num(d.opening_km)), Math.max(0, num(d.cash_advance)), Math.max(0, num(d.bank_advance)), Math.max(0, num(d.fuel_card_advance)), mktTotal, mktAdv, mktBal, warn, clean(d.remarks, 1000), actor.id, actor.label]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, trip: ins.rows[0], complianceWarning: warn });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "TRP_CREATE");
      } finally { client.release(); }
    }
  }

  // ---------- POD-01 EXPENSES & POD ----------
  if (resType === "pods" && req.method === "POST") {
    const d = await readBody(req);
    const tripId = posInt(d.trip_id);
    if (!tripId) return deny(res, 400, "Select a dispatched Trip Sheet (TRP-01).");
    const dieselAmt = Math.max(0, num(d.diesel_amount));
    const tollAmt = Math.max(0, num(d.toll_amount));
    const borderAmt = Math.max(0, num(d.loading_unloading_border_amt));
    const bhattaAmt = Math.max(0, num(d.driver_bhatta_amt));
    const otherAmt = Math.max(0, num(d.other_expense_amt));
    const totalExp = +(dieselAmt + tollAmt + borderAmt + bhattaAmt + otherAmt).toFixed(2);
    const closingKm = Math.max(0, num(d.closing_km));
    const verified = Boolean(d.verified);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '5000'");
      await client.query("SET LOCAL statement_timeout = '20000'");
      const tRes = await client.query(`SELECT * FROM public.erp_trips WHERE company_id=$1 AND trip_id=$2 FOR UPDATE`, [cid, tripId]);
      if (!tRes.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "TRIP NOT FOUND"); }
      const trip = tRes.rows[0];
      const totalKm = closingKm >= num(trip.opening_km) ? +(closingKm - num(trip.opening_km)).toFixed(1) : 0;
      const nextPmDue = closingKm > 0 ? +(closingKm + 10000).toFixed(1) : 0;

      const podRes = await client.query(
        `INSERT INTO public.erp_trip_pods
         (company_id, branch_id, financial_year, trip_id, trip_no, diesel_liters, diesel_amount, diesel_station_ref, toll_amount, fastag_ref, loading_unloading_border_amt, driver_bhatta_amt, other_expense_amt, total_expense_amt, closing_km, next_pm_due_km, pod_received_date, pod_file_name, pod_file_ref, shortage_damage_notes, verified, status, created_by, created_by_label)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,COALESCE($17::date,CURRENT_DATE),$18,$19,$20,$21,$22,$23,$24)
         ON CONFLICT (company_id, trip_id) DO UPDATE SET
           diesel_liters=EXCLUDED.diesel_liters, diesel_amount=EXCLUDED.diesel_amount, diesel_station_ref=EXCLUDED.diesel_station_ref,
           toll_amount=EXCLUDED.toll_amount, fastag_ref=EXCLUDED.fastag_ref,
           loading_unloading_border_amt=EXCLUDED.loading_unloading_border_amt,
           driver_bhatta_amt=EXCLUDED.driver_bhatta_amt, other_expense_amt=EXCLUDED.other_expense_amt,
           total_expense_amt=EXCLUDED.total_expense_amt, closing_km=EXCLUDED.closing_km, next_pm_due_km=EXCLUDED.next_pm_due_km,
           pod_received_date=EXCLUDED.pod_received_date, pod_file_name=EXCLUDED.pod_file_name, pod_file_ref=EXCLUDED.pod_file_ref,
           shortage_damage_notes=EXCLUDED.shortage_damage_notes, verified=EXCLUDED.verified, status=EXCLUDED.status, updated_at=NOW()
         RETURNING *`,
        [cid, trip.branch_id, trip.financial_year || fy, tripId, trip.trip_no, Math.max(0, num(d.diesel_liters)), dieselAmt, clean(d.diesel_station_ref, 120), tollAmt, clean(d.fastag_ref, 120), borderAmt, bhattaAmt, otherAmt, totalExp, closingKm, nextPmDue, isoDate(d.pod_received_date), clean(d.pod_file_name, 160), clean(d.pod_file_ref, 240), clean(d.shortage_damage_notes, 500), verified, verified ? "VERIFIED" : "SUBMITTED", actor.id, actor.label]
      );
      await client.query(
        `UPDATE public.erp_trips SET closing_km=$3, total_km=$4, status=CASE WHEN status='DISPATCHED' THEN 'POD_RECEIVED' ELSE status END, updated_at=NOW() WHERE company_id=$1 AND trip_id=$2`,
        [cid, tripId, closingKm, totalKm]
      );
      const lrIds = Array.isArray(trip.lr_ids) ? trip.lr_ids.map(posInt).filter(Boolean) : [];
      if (lrIds.length) {
        await client.query(
          `UPDATE public.erp_consignment_notes
           SET pod_verified = $3,
               status = CASE WHEN status IN ('BOOKED','DISPATCHED','DELIVERED') THEN ($4) ELSE status END,
               updated_at = NOW()
           WHERE company_id=$1 AND lr_id = ANY($2::bigint[])`,
          [cid, lrIds, verified, verified ? "POD_VERIFIED" : "DELIVERED"]
        );
      }
      // Update VHC-01 vehicle metadata next PM due KM if linked
      if (trip.vehicle_pk && nextPmDue > 0) {
        await client.query(
          `UPDATE public.erp_vehicle_master_v2
           SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object('last_odometer_km', $3::numeric, 'next_pm_due_km', $4::numeric),
               updated_at = NOW()
           WHERE company_id=$1 AND vehicle_pk=$2`,
          [cid, trip.vehicle_pk, closingKm, nextPmDue]
        ).catch(() => {});
      }
      await client.query("COMMIT");
      return sendJson(res, 200, { success: true, pod: podRes.rows[0], totalKm, nextPmDueKm: nextPmDue });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      return handleTxErr(err, res, sendJson, "POD_SAVE");
    } finally { client.release(); }
  }

  // ---------- INV-01 & SET-01 ----------
  if (resType === "invoices") {
    if (req.method === "GET" && !idPart) {
      const vt = clean(sp.get("voucher_type"), 16).toUpperCase();
      const r = await pool.query(
        `SELECT * FROM public.erp_otc_invoices
         WHERE company_id=$1 AND ($2='' OR voucher_type=$2)
         ORDER BY invoice_id DESC LIMIT 500`,
        [cid, vt]
      );
      return sendJson(res, 200, { success: true, rows: r.rows || [] });
    }
    if (req.method === "POST" && idPart === "create-sales-bill") {
      const d = await readBody(req);
      const lrIds = [...new Set((Array.isArray(d.lr_ids) ? d.lr_ids : []).map(posInt).filter(Boolean))];
      if (!lrIds.length) return deny(res, 400, "Select at least one POD-verified TBB LR to bill.");
      const gstRate = Math.max(0, num(d.gst_rate_pct, 5));
      const rcm = Boolean(d.rcm_applicable);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const lrRes = await client.query(
          `SELECT * FROM public.erp_consignment_notes
           WHERE company_id=$1 AND lr_id = ANY($2::bigint[]) AND pod_verified=TRUE AND payment_basis='TBB' AND invoice_voucher_ref IS NULL
           FOR UPDATE`,
          [cid, lrIds]
        );
        if (!lrRes.rowCount) {
          await client.query("ROLLBACK");
          return deny(res, 400, "No eligible unbilled POD-verified TBB LRs found.");
        }
        const rows = lrRes.rows;
        const taxable = +rows.reduce((s, r) => s + num(r.freight_amount), 0).toFixed(2);
        const gstAmt = rcm ? 0 : +((taxable * gstRate) / 100).toFixed(2);
        const net = +(taxable + gstAmt).toFixed(2);
        const invNo = await nextDocNo(client, cid, parseFy(req, d), "INV_SAL", "SAL");
        const party = clean(d.party_name || rows[0].consignor_name, 200);
        const inv = await client.query(
          `INSERT INTO public.erp_otc_invoices
           (company_id, branch_id, financial_year, invoice_no, invoice_date, party_name, party_gstin, voucher_type, ref_ids, ref_labels, taxable_amount, gst_rate_pct, gst_amount, net_amount, rcm_applicable, remarks, status, created_by, created_by_label)
           VALUES ($1,$2,$3,$4,CURRENT_DATE,$5,$6,'VCH-SAL',$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,'POSTED',$15,$16)
           RETURNING *`,
          [cid, parseBranchId(req, d), parseFy(req, d), invNo, party, clean(d.party_gstin || rows[0].consignor_gstin, 20), JSON.stringify(rows.map((x) => x.lr_id)), JSON.stringify(rows.map((x) => x.lr_no)), taxable, gstRate, gstAmt, net, rcm, clean(d.remarks, 500), actor.id, actor.label]
        );
        await client.query(
          `UPDATE public.erp_consignment_notes SET invoice_voucher_ref=$3, billed_at=NOW(), status='BILLED', updated_at=NOW() WHERE company_id=$1 AND lr_id = ANY($2::bigint[])`,
          [cid, rows.map((x) => x.lr_id), invNo]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, invoice: inv.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "INV_SAL");
      } finally { client.release(); }
    }
    if (req.method === "POST" && idPart === "settle-market-hire") {
      const d = await readBody(req);
      const tripId = posInt(d.trip_id);
      if (!tripId) return deny(res, 400, "Select a Market / Attached trip to settle.");
      const tdsCode = clean(d.tds_section_code || "194C", 24);
      const tdsRate = Math.max(0, num(d.tds_rate_pct, 1));
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5000'");
        await client.query("SET LOCAL statement_timeout = '20000'");
        const tRes = await client.query(`SELECT * FROM public.erp_trips WHERE company_id=$1 AND trip_id=$2 FOR UPDATE`, [cid, tripId]);
        if (!tRes.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "TRIP NOT FOUND"); }
        const trip = tRes.rows[0];
        if (trip.settlement_voucher_ref) { await client.query("ROLLBACK"); return deny(res, 400, `Already settled (${trip.settlement_voucher_ref}).`); }
        const gross = num(trip.market_hire_total);
        const adv = num(trip.market_hire_advance);
        const tdsAmt = +((gross * tdsRate) / 100).toFixed(2);
        const netPay = Math.max(0, +(gross - adv - tdsAmt).toFixed(2));
        const purNo = await nextDocNo(client, cid, trip.financial_year || fy, "SET_PUR", "PUR");
        const inv = await client.query(
          `INSERT INTO public.erp_otc_invoices
           (company_id, branch_id, financial_year, invoice_no, invoice_date, party_name, voucher_type, ref_ids, ref_labels, taxable_amount, gst_rate_pct, gst_amount, tds_section_code, tds_rate_pct, tds_amount, net_amount, rcm_applicable, remarks, status, created_by, created_by_label)
           VALUES ($1,$2,$3,$4,CURRENT_DATE,$5,'VCH-PUR',$6::jsonb,$7::jsonb,$8,0,0,$9,$10,$11,$12,FALSE,$13,'POSTED',$14,$15)
           RETURNING *`,
          [cid, trip.branch_id, trip.financial_year || fy, purNo, clean(trip.transporter_ref || trip.driver_name || trip.vehicle_reg_no, 200), JSON.stringify([trip.trip_id]), JSON.stringify([trip.trip_no]), gross, tdsCode, tdsRate, tdsAmt, netPay, clean(d.remarks || `Market hire balance settlement for ${trip.trip_no} (Less Advance ${adv})`, 500), actor.id, actor.label]
        );
        await client.query(
          `UPDATE public.erp_trips SET tds_section_code=$3, tds_rate_pct=$4, tds_amount=$5, net_payable=$6, settlement_voucher_ref=$7, settled_at=NOW(), status='SETTLED', updated_at=NOW() WHERE company_id=$1 AND trip_id=$2`,
          [cid, tripId, tdsCode, tdsRate, tdsAmt, netPay, purNo]
        );
        await client.query("COMMIT");
        return sendJson(res, 201, { success: true, invoice: inv.rows[0] });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        return handleTxErr(err, res, sendJson, "SET_PUR");
      } finally { client.release(); }
    }
  }

  return deny(res, 404, "OTC ENDPOINT NOT FOUND");
}

module.exports = { handle, ensureSchema };
