"use strict";
(() => {
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const today = () => new Date().toISOString().slice(0, 10);
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const bid = () => window.erpBranch?.activeId?.() || "";

  let instSeq = 1;

  async function apiReq(url, opts = {}) {
    const method = String(opts.method || (opts.body ? "POST" : "GET")).toUpperCase();
    const isGet = method === "GET" || method === "HEAD";
    const timeoutMs = isGet ? 30000 : 45000;
    const maxAttempts = isGet ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const headers = { "x-company-id": cid(), "x-financial-year": fy() };
      if (bid()) headers["x-branch-id"] = String(bid());
      const reqOpts = { method, credentials: "same-origin", cache: "no-store", headers };
      if (opts.body !== undefined) {
        headers["Content-Type"] = "application/json";
        reqOpts.body = JSON.stringify(opts.body);
      }
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      if (ctrl) reqOpts.signal = ctrl.signal;
      let r;
      try {
        r = await fetch(url, reqOpts);
      } catch (err) {
        if (timer) clearTimeout(timer);
        if (err?.name === "AbortError") throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
        throw new Error(err?.message || "Network error. Please retry.");
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (isGet && attempt < maxAttempts && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      const data = ct.includes("application/json") ? await r.json().catch(() => ({})) : null;
      if (!r.ok || !data?.success) {
        throw new Error(data?.message || data?.error || `Request failed (HTTP ${r.status})`);
      }
      return data;
    }
  }

  async function downloadXlsx(url, fallbackName) {
    const headers = { "x-company-id": cid(), "x-financial-year": fy() };
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : null;
    try {
      const r = await fetch(url, { credentials: "same-origin", cache: "no-store", headers, signal: ctrl?.signal });
      if (!r.ok) throw new Error(`Export failed (HTTP ${r.status})`);
      const blob = await r.blob();
      const a = document.createElement("a");
      const u = URL.createObjectURL(blob);
      a.href = u;
      a.download = fallbackName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1500);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function showPrintOverlay(title, html) {
    const ov = document.createElement("div");
    ov.className = "otc-print-overlay";
    ov.innerHTML = `
      <div class="otc-print-sheet">
        <div class="otc-no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid #cbd5e1;padding-bottom:8px;">
          <strong>${esc(title)}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="otc-btn is-primary" data-prn-go="1">Print / Save PDF</button>
            <button type="button" class="otc-btn" data-prn-cls="1">Close</button>
          </div>
        </div>
        ${html}
      </div>`;
    ov.querySelector("[data-prn-go]").onclick = () => window.print();
    ov.querySelector("[data-prn-cls]").onclick = () => ov.remove();
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  }

  const MODES = {
    "QTN-01": { title: "Rate Quote & Margin Approval", exportUrl: "/api/otc/quotations/export.xlsx", exportName: "QTN-01_Quotations.xlsx" },
    "IND-01": { title: "Booking / Vehicle Indent", exportUrl: "/api/otc/indents/export.xlsx", exportName: "IND-01_Indents.xlsx" },
    "LR-01": { title: "Consignment Note / Bilty (LR)", exportUrl: "/api/otc/lrs/export.xlsx", exportName: "LR-01_Consignment_Notes.xlsx" },
    "TRP-01": { title: "Trip Sheet & Dispatch", exportUrl: "/api/otc/trips/export.xlsx", exportName: "TRP-01_Trip_Sheets.xlsx" },
    "POD-01": { title: "En-Route Expenses & POD", exportUrl: "/api/otc/trips/export.xlsx", exportName: "POD-01_Trips_POD.xlsx" },
    "INV-01": { title: "Freight Billing (VCH-SAL)", exportUrl: "/api/otc/invoices/export.xlsx", exportName: "INV-01_Billing.xlsx" },
    "SET-01": { title: "Market Hire Settlement (VCH-PUR)", exportUrl: "/api/otc/invoices/export.xlsx", exportName: "SET-01_Settlements.xlsx" }
  };

  function mount(code, opts = {}) {
    const mode = MODES[code] ? code : "QTN-01";
    const meta = MODES[mode];
    const wm = window.erpWindowManager;
    const host = opts.host || (wm ? wm.mount(mode, { title: `${meta.title} (${mode})`, tcode: mode, module: "OPS", fresh: true }) : null);
    if (!host) return false;

    const uid = `otc_${mode.replace(/[^a-z0-9]/gi, "").toLowerCase()}_${instSeq++}`;
    let view = opts.initialView || "register";
    let lookupMeta = { vehicles: [], gstClassifications: [], tdsSections: [], parties: [], enquiries: [] };
    let banner = null;

    let qtnLines = [{ origin_city: "", destination_city: "", vehicle_type: "", rate_basis: "PER_TRIP", estimated_qty: 1, guaranteed_min_weight: 0, customer_freight_rate: "", estimated_market_hire_rate: "" }];
    let qtnCharges = [{ charge_type: "Loading Charges", description: "", amount: 0 }];

    const isAlive = () => host.isConnected && Boolean(document.getElementById(`${uid}_shell`));

    host.innerHTML = `
      <section class="otc-shell" id="${uid}_shell" data-form-code="${esc(mode)}">
        <header class="otc-topbar">
          <div class="otc-title-grp">
            <span class="otc-code">${esc(mode)}</span>
            <h2>${esc(meta.title)}</h2>
          </div>
          <div class="otc-actions">
            <button type="button" class="otc-btn is-top" id="${uid}_expBtn">↓ Export .xlsx</button>
            <button type="button" class="otc-btn is-top" id="${uid}_closeBtn">Close</button>
          </div>
        </header>
        <nav class="otc-nav" role="tablist" aria-label="${esc(mode)} views">
          <button type="button" class="otc-tab" data-otc-view="register">Register (F5)</button>
          <button type="button" class="otc-tab" data-otc-view="entry">${mode === "INV-01" ? "Create Sales Bill" : (mode === "SET-01" ? "Settle Market Hire" : "New Entry (F4)")}</button>
        </nav>
        <div class="otc-body">
          <div id="${uid}_banner"></div>
          <div id="${uid}_content"></div>
        </div>
      </section>
    `;

    const setBanner = (msg, kind = "ok") => {
      banner = msg ? { msg, kind } : null;
      const el = document.getElementById(`${uid}_banner`);
      if (!el || !el.isConnected) return;
      el.innerHTML = banner ? `<div class="otc-banner is-${banner.kind}">${esc(banner.msg)}</div>` : "";
    };

    const setActiveTab = () => {
      host.querySelectorAll("[data-otc-view]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.otcView === view);
      });
    };

    const calcQuoteTotals = () => {
      let cust = 0, mkt = 0;
      qtnLines.forEach((l) => {
        const qty = Number(l.estimated_qty || 1);
        const minW = Number(l.guaranteed_min_weight || 0);
        const effQty = ["PER_MT", "PER_KG", "PER_KL"].includes(l.rate_basis) ? Math.max(qty, minW) : Math.max(qty, 1);
        const cr = Number(l.customer_freight_rate || 0);
        const mr = Number(l.estimated_market_hire_rate || 0);
        cust += l.rate_basis === "FIXED_LUMPSUM" ? cr : effQty * cr;
        mkt += l.rate_basis === "FIXED_LUMPSUM" ? mr : effQty * mr;
      });
      const chg = qtnCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
      const grand = cust + chg;
      const margin = grand - mkt;
      const pct = grand > 0 ? (margin / grand) * 100 : 0;
      return { cust, chg, grand, mkt, margin, pct };
    };

    async function loadMeta() {
      try {
        const res = await apiReq("/api/otc/meta");
        lookupMeta = res;
      } catch (_) {}
    }

    async function renderRegister() {
      const box = document.getElementById(`${uid}_content`);
      if (!box || !box.isConnected) return;
      box.innerHTML = `<div class="otc-empty">Loading ${esc(mode)} register…</div>`;
      try {
        if (mode === "QTN-01") {
          const { rows } = await apiReq("/api/otc/quotations");
          if (!isAlive()) return;
          box.innerHTML = `
            <div class="otc-toolbar">
              <input type="search" id="${uid}_q" name="${uid}_q" class="otc-input" placeholder="Search quote no or party..." aria-label="Search quotations">
              <button type="button" class="otc-btn" id="${uid}_refBtn">Refresh</button>
              <button type="button" class="otc-btn is-primary" id="${uid}_newBtn">+ New Quote</button>
            </div>
            <div class="otc-table-wrap">
              <table class="otc-table">
                <thead><tr><th>Quote No</th><th>Rev</th><th>Date</th><th>Valid Upto</th><th>Party</th><th>Basis</th><th class="num">Customer Amt</th><th class="num">Margin ₹</th><th class="num">Margin %</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>${rows.length ? rows.map((r) => `
                  <tr>
                    <td><strong>${esc(r.quotation_no)}</strong></td>
                    <td>${esc(r.revision_no)}</td>
                    <td>${esc(String(r.quotation_date || "").slice(0, 10))}</td>
                    <td>${esc(String(r.valid_upto_date || "").slice(0, 10) || "—")}</td>
                    <td>${esc(r.party_name)}</td>
                    <td>${esc(r.billing_basis)}</td>
                    <td class="num">₹${fmt(Number(r.total_customer_freight || 0) + Number(r.total_surcharges || 0))}</td>
                    <td class="num">₹${fmt(r.expected_margin_amt)}</td>
                    <td class="num">${fmt(r.expected_margin_pct)}%</td>
                    <td><span class="otc-badge ${r.status === "APPROVED" || r.status === "CONVERTED" ? "is-ok" : "is-info"}">${esc(r.status)}</span></td>
                    <td style="white-space:nowrap;">
                      ${r.status === "DRAFT" ? `<button type="button" class="otc-btn is-success" data-qtn-app="${r.quotation_id}">Approve</button>` : ""}
                      ${r.status === "APPROVED" ? `<button type="button" class="otc-btn is-primary" data-qtn-conv="${r.quotation_id}">→ Indent</button>` : ""}
                      <button type="button" class="otc-btn" data-qtn-rev="${r.quotation_id}">Revise</button>
                      <button type="button" class="otc-btn" data-qtn-prn="${r.quotation_id}">PDF</button>
                    </td>
                  </tr>`).join("") : `<tr><td colspan="11" class="otc-empty">No quotations yet. Click + New Quote to create one.</td></tr>`}
                </tbody>
              </table>
            </div>`;
          document.getElementById(`${uid}_refBtn`).onclick = () => renderRegister();
          document.getElementById(`${uid}_newBtn`).onclick = () => { view = "entry"; setActiveTab(); renderEntry(); };
          box.querySelectorAll("[data-qtn-app]").forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                await apiReq(`/api/otc/quotations/${b.dataset.qtnApp}/approve`, { method: "POST" });
                setBanner("Quotation approved and locked.", "ok");
                renderRegister();
              } catch (e) { setBanner(e.message, "err"); } finally { b.disabled = false; }
            };
          });
          box.querySelectorAll("[data-qtn-rev]").forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                const res = await apiReq(`/api/otc/quotations/${b.dataset.qtnRev}/revise`, { method: "POST" });
                setBanner(`Created revision ${res.quotation.quotation_no}-${res.quotation.revision_no}.`, "ok");
                renderRegister();
              } catch (e) { setBanner(e.message, "err"); } finally { b.disabled = false; }
            };
          });
          box.querySelectorAll("[data-qtn-conv]").forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                const res = await apiReq(`/api/otc/quotations/${b.dataset.qtnConv}/convert-to-indent`, { method: "POST" });
                setBanner(`Converted to Indent ${res.indent.indent_no} (IND-01).`, "ok");
                renderRegister();
              } catch (e) { setBanner(e.message, "err"); } finally { b.disabled = false; }
            };
          });
          box.querySelectorAll("[data-qtn-prn]").forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                const { quotation: q, lines, charges } = await apiReq(`/api/otc/quotations/${b.dataset.qtnPrn}`);
                // Customer PDF strictly hides estimated_market_hire_rate and internal Expected Margin!
                showPrintOverlay(`Customer Quotation ${q.quotation_no}-${q.revision_no}`, `
                  <div style="border-bottom:2px solid #193247;padding-bottom:8px;margin-bottom:12px;display:flex;justify-content:space-between;">
                    <div><h2 style="margin:0;color:#193247;">RAJA LOGISTICS</h2><div style="font-size:12px;color:#475569;">FREIGHT QUOTATION</div></div>
                    <div style="text-align:right;font-size:12px;"><strong>${esc(q.quotation_no)} (${esc(q.revision_no)})</strong><br>Date: ${esc(String(q.quotation_date || "").slice(0, 10))}<br>Valid Upto: ${esc(String(q.valid_upto_date || "").slice(0, 10) || "—")}</div>
                  </div>
                  <p style="font-size:12px;margin:0 0 10px;"><strong>To:</strong> ${esc(q.party_name)} ${q.party_gstin ? `| GSTIN: ${esc(q.party_gstin)}` : ""}<br><strong>Billing Basis:</strong> ${esc(q.billing_basis)} | <strong>Free Loading/Unloading:</strong> ${esc(q.free_loading_hours)}h / ${esc(q.free_unloading_hours)}h | <strong>Detention:</strong> ₹${fmt(q.detention_rate_per_day)}/day</p>
                  <table class="otc-table"><thead><tr><th>Origin</th><th>Destination</th><th>Vehicle</th><th>Basis</th><th class="num">Qty</th><th class="num">Min Wt</th><th class="num">Rate (₹)</th><th class="num">Amount (₹)</th></tr></thead>
                  <tbody>${lines.map((l) => `<tr><td>${esc(l.origin_city)}</td><td>${esc(l.destination_city)}</td><td>${esc(l.vehicle_type)}</td><td>${esc(l.rate_basis)}</td><td class="num">${esc(l.estimated_qty)}</td><td class="num">${esc(l.guaranteed_min_weight)}</td><td class="num">${fmt(l.customer_freight_rate)}</td><td class="num">${fmt(l.line_customer_total)}</td></tr>`).join("")}</tbody></table>
                  ${charges.length ? `<h4 style="margin:12px 0 4px;">Additional Charges</h4><table class="otc-table"><tbody>${charges.map((c) => `<tr><td>${esc(c.charge_type)}</td><td>${esc(c.description)}</td><td class="num">₹${fmt(c.amount)}</td></tr>`).join("")}</tbody></table>` : ""}
                  <div style="text-align:right;margin-top:12px;font-size:14px;"><strong>Total Quoted Freight: ₹${fmt(Number(q.total_customer_freight || 0) + Number(q.total_surcharges || 0))}</strong> (+ applicable GST ${fmt(q.gst_rate_pct)}%)</div>
                `);
              } catch (e) { setBanner(e.message, "err"); } finally { b.disabled = false; }
            };
          });
          return;
        }

        if (mode === "IND-01") {
          const { rows } = await apiReq("/api/otc/indents");
          if (!isAlive()) return;
          box.innerHTML = `
            <div class="otc-toolbar">
              <button type="button" class="otc-btn" id="${uid}_refBtn">Refresh</button>
              <button type="button" class="otc-btn is-primary" id="${uid}_newBtn">+ New Indent</button>
            </div>
            <div class="otc-table-wrap"><table class="otc-table">
              <thead><tr><th>Indent No</th><th>Date</th><th>Ref Quote/Contract</th><th>Party</th><th>Lane</th><th>Source</th><th>Transporter / Broker</th><th class="num">Hire Rate</th><th class="num">Freight</th><th>Status</th></tr></thead>
              <tbody>${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.indent_no)}</strong></td>
                  <td>${esc(String(r.indent_date || "").slice(0, 10))}</td>
                  <td>${esc(r.quotation_ref || r.contract_ref || "—")}</td>
                  <td>${esc(r.party_name)}</td>
                  <td>${esc(r.origin_city)} → ${esc(r.destination_city)}</td>
                  <td><span class="otc-badge is-info">${esc(r.vehicle_source)}</span></td>
                  <td>${esc(r.transporter_ref || r.broker_ref || "—")}</td>
                  <td class="num">₹${fmt(r.lorry_hire_rate)}</td>
                  <td class="num">₹${fmt(r.expected_freight)}</td>
                  <td><span class="otc-badge is-ok">${esc(r.status)}</span></td>
                </tr>`).join("") : `<tr><td colspan="10" class="otc-empty">No indents found. Convert an approved QTN-01 or create one here.</td></tr>`}
              </tbody></table></div>`;
          document.getElementById(`${uid}_refBtn`).onclick = () => renderRegister();
          document.getElementById(`${uid}_newBtn`).onclick = () => { view = "entry"; setActiveTab(); renderEntry(); };
          return;
        }

        if (mode === "LR-01") {
          const { rows } = await apiReq("/api/otc/lrs");
          if (!isAlive()) return;
          box.innerHTML = `
            <div class="otc-toolbar">
              <button type="button" class="otc-btn" id="${uid}_refBtn">Refresh</button>
              <button type="button" class="otc-btn is-primary" id="${uid}_newBtn">+ New LR / Bilty</button>
            </div>
            <div class="otc-table-wrap"><table class="otc-table">
              <thead><tr><th>LR No</th><th>Date</th><th>Consignor</th><th>Consignee</th><th>Lane</th><th>Basis</th><th class="num">Act / Chg Wt</th><th class="num">Freight</th><th>E-Way Bill</th><th>Status</th><th>Print</th></tr></thead>
              <tbody>${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.lr_no)}</strong></td>
                  <td>${esc(String(r.lr_date || "").slice(0, 10))}</td>
                  <td>${esc(r.consignor_name)}</td>
                  <td>${esc(r.consignee_name)}</td>
                  <td>${esc(r.origin_city)} → ${esc(r.destination_city)}</td>
                  <td>${esc(r.payment_basis)}</td>
                  <td class="num">${esc(r.actual_weight_kg)} / ${esc(r.charged_weight_kg)} kg</td>
                  <td class="num">₹${fmt(r.freight_amount)}</td>
                  <td>${esc(r.eway_bill_no || "—")}</td>
                  <td><span class="otc-badge ${r.status === "BILLED" ? "is-ok" : "is-info"}">${esc(r.status)}</span></td>
                  <td><button type="button" class="otc-btn" data-lr-prn="${r.lr_id}">3-Copy</button></td>
                </tr>`).join("") : `<tr><td colspan="11" class="otc-empty">No consignment notes yet.</td></tr>`}
              </tbody></table></div>`;
          document.getElementById(`${uid}_refBtn`).onclick = () => renderRegister();
          document.getElementById(`${uid}_newBtn`).onclick = () => { view = "entry"; setActiveTab(); renderEntry(); };
          box.querySelectorAll("[data-lr-prn]").forEach((b) => {
            b.onclick = () => {
              const lr = rows.find((x) => String(x.lr_id) === String(b.dataset.lrPrn));
              if (!lr) return;
              const copies = ["CONSIGNOR COPY", "CONSIGNEE COPY", "DRIVER / OFFICE COPY"];
              showPrintOverlay(`LR ${lr.lr_no} (3-Copy A4)`, copies.map((c) => `
                <div class="otc-lr-copy">
                  <div class="otc-lr-copy-head">
                    <div><strong>RAJA LOGISTICS</strong> · CONSIGNMENT NOTE</div>
                    <div><strong>${esc(c)}</strong> | LR: <strong>${esc(lr.lr_no)}</strong> | ${esc(String(lr.lr_date || "").slice(0, 10))}</div>
                  </div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
                    <div><strong>Consignor:</strong> ${esc(lr.consignor_name)} ${lr.consignor_gstin ? `(${esc(lr.consignor_gstin)})` : ""}</div>
                    <div><strong>Consignee:</strong> ${esc(lr.consignee_name)} ${lr.consignee_gstin ? `(${esc(lr.consignee_gstin)})` : ""}</div>
                    <div><strong>Route:</strong> ${esc(lr.origin_city)} → ${esc(lr.destination_city)}</div>
                    <div><strong>Payment Basis:</strong> ${esc(lr.payment_basis)} | <strong>E-Way Bill:</strong> ${esc(lr.eway_bill_no || "—")}</div>
                    <div><strong>Cargo:</strong> ${esc(lr.cargo_description || "—")} (${esc(lr.packages)} pkgs)</div>
                    <div><strong>Weight:</strong> Actual ${esc(lr.actual_weight_kg)} kg / Charged ${esc(lr.charged_weight_kg)} kg | <strong>Freight:</strong> ₹${fmt(lr.freight_amount)}</div>
                  </div>
                </div>`).join(""));
            };
          });
          return;
        }

        if (mode === "TRP-01" || mode === "POD-01") {
          const { rows } = await apiReq("/api/otc/trips");
          if (!isAlive()) return;
          box.innerHTML = `
            <div class="otc-toolbar">
              <button type="button" class="otc-btn" id="${uid}_refBtn">Refresh</button>
              <button type="button" class="otc-btn is-primary" id="${uid}_newBtn">${mode === "POD-01" ? "+ Record POD / Expenses" : "+ New Trip Sheet"}</button>
            </div>
            <div class="otc-table-wrap"><table class="otc-table">
              <thead><tr><th>Trip No</th><th>Date</th><th>Vehicle</th><th>Source</th><th>Driver</th><th>LRs</th><th class="num">KM (O/C)</th><th class="num">Balance Hire</th><th>Compliance</th><th>POD</th><th>Status</th></tr></thead>
              <tbody>${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.trip_no)}</strong></td>
                  <td>${esc(String(r.trip_date || "").slice(0, 10))}</td>
                  <td>${esc(r.vehicle_reg_no)}</td>
                  <td>${esc(r.vehicle_source)}</td>
                  <td>${esc(r.driver_name || "—")}</td>
                  <td>${esc((r.lr_nos || []).join(", ") || "—")}</td>
                  <td class="num">${esc(r.opening_km)} / ${esc(r.closing_km || "—")}</td>
                  <td class="num">₹${fmt(r.market_hire_balance)}</td>
                  <td>${r.compliance_warning ? `<span class="otc-badge is-warn" title="${esc(r.compliance_warning)}">⚠ Check</span>` : `<span class="otc-badge is-ok">OK</span>`}</td>
                  <td>${r.pod_verified ? `<span class="otc-badge is-ok">Verified</span>` : (r.pod_id ? `<span class="otc-badge is-warn">Pending</span>` : "—")}</td>
                  <td><span class="otc-badge is-info">${esc(r.status)}</span></td>
                </tr>`).join("") : `<tr><td colspan="11" class="otc-empty">No trips dispatched yet.</td></tr>`}
              </tbody></table></div>`;
          document.getElementById(`${uid}_refBtn`).onclick = () => renderRegister();
          document.getElementById(`${uid}_newBtn`).onclick = () => { view = "entry"; setActiveTab(); renderEntry(); };
          return;
        }

        if (mode === "INV-01" || mode === "SET-01") {
          const vt = mode === "INV-01" ? "VCH-SAL" : "VCH-PUR";
          const { rows } = await apiReq(`/api/otc/invoices?voucher_type=${vt}`);
          if (!isAlive()) return;
          box.innerHTML = `
            <div class="otc-toolbar">
              <button type="button" class="otc-btn" id="${uid}_refBtn">Refresh</button>
              <button type="button" class="otc-btn is-primary" id="${uid}_newBtn">${mode === "INV-01" ? "+ Bill POD-Verified TBB LRs" : "+ Settle Market Vehicle"}</button>
            </div>
            <div class="otc-table-wrap"><table class="otc-table">
              <thead><tr><th>Voucher No</th><th>Type</th><th>Date</th><th>Party</th><th>Linked Docs</th><th class="num">Taxable</th><th class="num">GST</th><th class="num">TDS</th><th class="num">Net Amt</th><th>Status</th></tr></thead>
              <tbody>${rows.length ? rows.map((r) => `
                <tr>
                  <td><strong>${esc(r.invoice_no)}</strong></td>
                  <td>${esc(r.voucher_type)}</td>
                  <td>${esc(String(r.invoice_date || "").slice(0, 10))}</td>
                  <td>${esc(r.party_name)}</td>
                  <td>${esc((r.ref_labels || []).join(", "))}</td>
                  <td class="num">₹${fmt(r.taxable_amount)}</td>
                  <td class="num">₹${fmt(r.gst_amount)}</td>
                  <td class="num">₹${fmt(r.tds_amount)}</td>
                  <td class="num"><strong>₹${fmt(r.net_amount)}</strong></td>
                  <td><span class="otc-badge is-ok">${esc(r.status)}</span></td>
                </tr>`).join("") : `<tr><td colspan="10" class="otc-empty">No ${esc(vt)} vouchers posted yet.</td></tr>`}
              </tbody></table></div>`;
          document.getElementById(`${uid}_refBtn`).onclick = () => renderRegister();
          document.getElementById(`${uid}_newBtn`).onclick = () => { view = "entry"; setActiveTab(); renderEntry(); };
        }
      } catch (e) {
        if (!isAlive()) return;
        box.innerHTML = `<div class="otc-banner is-err">${esc(e.message)}</div>`;
      }
    }

    async function renderEntry() {
      const box = document.getElementById(`${uid}_content`);
      if (!box || !box.isConnected) return;
      if (!lookupMeta.parties.length && !lookupMeta.vehicles.length) await loadMeta();
      if (!isAlive()) return;

      if (mode === "QTN-01") {
        const drawQtn = () => {
          const t = calcQuoteTotals();
          const linesHtml = qtnLines.map((l, i) => `
            <tr>
              <td><input type="text" class="otc-input" name="${uid}_ln_o_${i}" data-ln="${i}" data-k="origin_city" value="${esc(l.origin_city)}" placeholder="Origin"></td>
              <td><input type="text" class="otc-input" name="${uid}_ln_d_${i}" data-ln="${i}" data-k="destination_city" value="${esc(l.destination_city)}" placeholder="Dest"></td>
              <td><input type="text" class="otc-input" name="${uid}_ln_v_${i}" data-ln="${i}" data-k="vehicle_type" value="${esc(l.vehicle_type)}" placeholder="32ft MXL"></td>
              <td><select class="otc-select" name="${uid}_ln_b_${i}" data-ln="${i}" data-k="rate_basis">${["PER_TRIP", "PER_MT", "PER_KG", "PER_KM", "PER_KL", "FIXED_LUMPSUM"].map((b) => `<option ${l.rate_basis === b ? "selected" : ""}>${b}</option>`).join("")}</select></td>
              <td><input type="number" step="any" class="otc-input" name="${uid}_ln_q_${i}" data-ln="${i}" data-k="estimated_qty" value="${esc(l.estimated_qty)}"></td>
              <td><input type="number" step="any" class="otc-input" name="${uid}_ln_m_${i}" data-ln="${i}" data-k="guaranteed_min_weight" value="${esc(l.guaranteed_min_weight)}"></td>
              <td><input type="number" step="any" class="otc-input" name="${uid}_ln_cr_${i}" data-ln="${i}" data-k="customer_freight_rate" value="${esc(l.customer_freight_rate)}" placeholder="Cust ₹"></td>
              <td><input type="number" step="any" class="otc-input" name="${uid}_ln_mr_${i}" data-ln="${i}" data-k="estimated_market_hire_rate" value="${esc(l.estimated_market_hire_rate)}" placeholder="Mkt ₹"></td>
              <td><button type="button" class="otc-btn is-danger" data-ln-del="${i}">×</button></td>
            </tr>`).join("");
          const chargesHtml = qtnCharges.map((c, i) => `
            <tr>
              <td><input type="text" class="otc-input" name="${uid}_ch_t_${i}" data-ch="${i}" data-k="charge_type" value="${esc(c.charge_type)}"></td>
              <td><input type="text" class="otc-input" name="${uid}_ch_d_${i}" data-ch="${i}" data-k="description" value="${esc(c.description)}" placeholder="Optional notes"></td>
              <td><input type="number" step="any" class="otc-input" name="${uid}_ch_a_${i}" data-ch="${i}" data-k="amount" value="${esc(c.amount)}"></td>
              <td><button type="button" class="otc-btn is-danger" data-ch-del="${i}">×</button></td>
            </tr>`).join("");
          const elLines = document.getElementById(`${uid}_qtnLines`);
          const elChgs = document.getElementById(`${uid}_qtnChgs`);
          const elSum = document.getElementById(`${uid}_qtnSum`);
          if (elLines) elLines.innerHTML = linesHtml;
          if (elChgs) elChgs.innerHTML = chargesHtml;
          if (elSum) {
            elSum.innerHTML = `
              <div class="otc-kpi"><div class="otc-kpi-lbl">Customer Freight</div><div class="otc-kpi-val">₹${fmt(t.cust)}</div></div>
              <div class="otc-kpi"><div class="otc-kpi-lbl">Surcharges</div><div class="otc-kpi-val">₹${fmt(t.chg)}</div></div>
              <div class="otc-kpi"><div class="otc-kpi-lbl">Total Quoted</div><div class="otc-kpi-val">₹${fmt(t.grand)}</div></div>
              <div class="otc-kpi is-internal"><div class="otc-kpi-lbl">Market Hire (Internal)</div><div class="otc-kpi-val">₹${fmt(t.mkt)}</div></div>
              <div class="otc-kpi is-internal"><div class="otc-kpi-lbl">Expected Margin</div><div class="otc-kpi-val" style="color:${t.margin >= 0 ? "#166534" : "#b91c1c"}">₹${fmt(t.margin)} (${fmt(t.pct)}%)</div></div>`;
          }
          box.querySelectorAll("[data-ln]").forEach((inp) => {
            inp.oninput = () => { qtnLines[Number(inp.dataset.ln)][inp.dataset.k] = inp.value; updateSumOnly(); };
            inp.onchange = inp.oninput;
          });
          box.querySelectorAll("[data-ch]").forEach((inp) => {
            inp.oninput = () => { qtnCharges[Number(inp.dataset.ch)][inp.dataset.k] = inp.value; updateSumOnly(); };
          });
          box.querySelectorAll("[data-ln-del]").forEach((b) => {
            b.onclick = () => { if (qtnLines.length > 1) { qtnLines.splice(Number(b.dataset.lnDel), 1); drawQtn(); } };
          });
          box.querySelectorAll("[data-ch-del]").forEach((b) => {
            b.onclick = () => { qtnCharges.splice(Number(b.dataset.chDel), 1); drawQtn(); };
          });
        };
        const updateSumOnly = () => {
          const t = calcQuoteTotals();
          const elSum = document.getElementById(`${uid}_qtnSum`);
          if (elSum) {
            elSum.innerHTML = `
              <div class="otc-kpi"><div class="otc-kpi-lbl">Customer Freight</div><div class="otc-kpi-val">₹${fmt(t.cust)}</div></div>
              <div class="otc-kpi"><div class="otc-kpi-lbl">Surcharges</div><div class="otc-kpi-val">₹${fmt(t.chg)}</div></div>
              <div class="otc-kpi"><div class="otc-kpi-lbl">Total Quoted</div><div class="otc-kpi-val">₹${fmt(t.grand)}</div></div>
              <div class="otc-kpi is-internal"><div class="otc-kpi-lbl">Market Hire (Internal)</div><div class="otc-kpi-val">₹${fmt(t.mkt)}</div></div>
              <div class="otc-kpi is-internal"><div class="otc-kpi-lbl">Expected Margin</div><div class="otc-kpi-val" style="color:${t.margin >= 0 ? "#166534" : "#b91c1c"}">₹${fmt(t.margin)} (${fmt(t.pct)}%)</div></div>`;
          }
        };

        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>New Freight Quotation (QTN-01)</h3><span class="otc-badge is-warn">Internal Market Hire &amp; Margin hidden on Customer PDF</span></div>
            <div class="otc-grid">
              <div class="otc-field"><label for="${uid}_party">Party / Customer<span class="otc-req">*</span></label><input id="${uid}_party" name="party_name" list="${uid}_partyList" class="otc-input" required placeholder="Select or type customer"><datalist id="${uid}_partyList">${lookupMeta.parties.map((p) => `<option value="${esc(p.party_name)}">${esc(p.party_code)}</option>`).join("")}</datalist></div>
              <div class="otc-field"><label for="${uid}_gstin">Party GSTIN</label><input id="${uid}_gstin" name="party_gstin" class="otc-input" maxlength="20"></div>
              <div class="otc-field"><label for="${uid}_qdate">Quote Date</label><input id="${uid}_qdate" name="quotation_date" type="date" class="otc-input" value="${today()}"></div>
              <div class="otc-field"><label for="${uid}_valid">Valid Upto</label><input id="${uid}_valid" name="valid_upto_date" type="date" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_bill">Billing Basis</label><select id="${uid}_bill" name="billing_basis" class="otc-select"><option value="TBB">TBB</option><option value="PAID">PAID</option><option value="TO_PAY">TO_PAY</option></select></div>
              <div class="otc-field"><label for="${uid}_flh">Free Loading Hrs</label><input id="${uid}_flh" name="free_loading_hours" type="number" step="0.5" class="otc-input" value="12"></div>
              <div class="otc-field"><label for="${uid}_fuh">Free Unloading Hrs</label><input id="${uid}_fuh" name="free_unloading_hours" type="number" step="0.5" class="otc-input" value="12"></div>
              <div class="otc-field"><label for="${uid}_det">Detention ₹ / Day</label><input id="${uid}_det" name="detention_rate_per_day" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field span-2"><label for="${uid}_gstCls">GST Classification (GST-001)</label><select id="${uid}_gstCls" name="gst_classification_id" class="otc-select"><option value="">Select GST Rate (Optional)</option>${lookupMeta.gstClassifications.map((g) => `<option value="${g.id}" data-rate="${g.gst_rate}">${esc(g.classification_code)} — ${esc(g.description)} (${g.gst_rate}%)</option>`).join("")}</select></div>
              <div class="otc-field span-2"><label for="${uid}_rem">Remarks</label><input id="${uid}_rem" name="remarks" class="otc-input" placeholder="Special terms or route notes"></div>
            </div>
            <div class="otc-card-head" style="margin-top:12px;"><h3>Lane Freight Lines</h3><button type="button" class="otc-btn" id="${uid}_addLine">+ Add Lane</button></div>
            <div class="otc-table-wrap"><table class="otc-table"><thead><tr><th>Origin</th><th>Destination</th><th>Vehicle</th><th>Rate Basis</th><th>Est Qty</th><th>Min Wt</th><th>Customer Rate ₹</th><th>Market Hire ₹ (Int)</th><th></th></tr></thead><tbody id="${uid}_qtnLines"></tbody></table></div>
            <div class="otc-card-head" style="margin-top:12px;"><h3>Surcharges (Loading, Unloading, Multi-point, Permit)</h3><button type="button" class="otc-btn" id="${uid}_addChg">+ Add Charge</button></div>
            <div class="otc-table-wrap"><table class="otc-table"><thead><tr><th>Charge Type</th><th>Description</th><th>Amount ₹</th><th></th></tr></thead><tbody id="${uid}_qtnChgs"></tbody></table></div>
            <div class="otc-summary-bar" id="${uid}_qtnSum"></div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
              <button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Save Quotation (DRAFT)</button>
            </div>
          </form>`;
        drawQtn();
        document.getElementById(`${uid}_addLine`).onclick = () => { qtnLines.push({ origin_city: "", destination_city: "", vehicle_type: "", rate_basis: "PER_TRIP", estimated_qty: 1, guaranteed_min_weight: 0, customer_freight_rate: "", estimated_market_hire_rate: "" }); drawQtn(); };
        document.getElementById(`${uid}_addChg`).onclick = () => { qtnCharges.push({ charge_type: "", description: "", amount: 0 }); drawQtn(); };
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`);
          const prev = btn.textContent;
          btn.disabled = true; btn.textContent = "Saving...";
          try {
            const fd = new FormData(e.target);
            const gstSel = document.getElementById(`${uid}_gstCls`);
            const gstRate = gstSel?.selectedOptions?.[0]?.dataset?.rate || 0;
            const res = await apiReq("/api/otc/quotations", {
              body: {
                party_name: fd.get("party_name"),
                party_gstin: fd.get("party_gstin"),
                quotation_date: fd.get("quotation_date"),
                valid_upto_date: fd.get("valid_upto_date"),
                billing_basis: fd.get("billing_basis"),
                free_loading_hours: fd.get("free_loading_hours"),
                free_unloading_hours: fd.get("free_unloading_hours"),
                detention_rate_per_day: fd.get("detention_rate_per_day"),
                gst_classification_id: fd.get("gst_classification_id") || null,
                gst_rate_pct: Number(gstRate),
                remarks: fd.get("remarks"),
                lines: qtnLines,
                charges: qtnCharges
              }
            });
            setBanner(`Saved ${res.quotation.quotation_no}-${res.quotation.revision_no}.`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "IND-01") {
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>New Booking / Vehicle Indent (IND-01)</h3></div>
            <div class="otc-grid">
              <div class="otc-field"><label for="${uid}_party">Party / Customer<span class="otc-req">*</span></label><input id="${uid}_party" name="party_name" list="${uid}_pList" class="otc-input" required><datalist id="${uid}_pList">${lookupMeta.parties.map((p) => `<option value="${esc(p.party_name)}"></option>`).join("")}</datalist></div>
              <div class="otc-field"><label for="${uid}_org">Origin City<span class="otc-req">*</span></label><input id="${uid}_org" name="origin_city" class="otc-input" required></div>
              <div class="otc-field"><label for="${uid}_dst">Destination City<span class="otc-req">*</span></label><input id="${uid}_dst" name="destination_city" class="otc-input" required></div>
              <div class="otc-field"><label for="${uid}_src">Vehicle Source</label><select id="${uid}_src" name="vehicle_source" class="otc-select"><option value="OWNED">OWNED</option><option value="ATTACHED">ATTACHED</option><option value="MARKET">MARKET</option></select></div>
              <div class="otc-field"><label for="${uid}_vtype">Vehicle Type</label><input id="${uid}_vtype" name="vehicle_type" class="otc-input" placeholder="e.g. 32ft Container"></div>
              <div class="otc-field"><label for="${uid}_trp">Transporter / Broker</label><input id="${uid}_trp" name="transporter_ref" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_hire">Lorry Hire Rate ₹</label><input id="${uid}_hire" name="lorry_hire_rate" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_frt">Expected Freight ₹</label><input id="${uid}_frt" name="expected_freight" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_con">Rate Contract Ref</label><input id="${uid}_con" name="contract_ref" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_reqd">Required Date</label><input id="${uid}_reqd" name="required_date" type="date" class="otc-input" value="${today()}"></div>
              <div class="otc-field span-2"><label for="${uid}_rem">Remarks</label><input id="${uid}_rem" name="remarks" class="otc-input"></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Save Indent</button></div>
          </form>`;
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Saving...";
          try {
            const d = Object.fromEntries(new FormData(e.target).entries());
            const res = await apiReq("/api/otc/indents", { body: d });
            setBanner(`Indent ${res.indent.indent_no} created.`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "LR-01") {
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>New Consignment Note / Bilty (LR-01)</h3></div>
            <div class="otc-grid">
              <div class="otc-field"><label for="${uid}_cnr">Consignor<span class="otc-req">*</span></label><input id="${uid}_cnr" name="consignor_name" list="${uid}_pList" class="otc-input" required><datalist id="${uid}_pList">${lookupMeta.parties.map((p) => `<option value="${esc(p.party_name)}"></option>`).join("")}</datalist></div>
              <div class="otc-field"><label for="${uid}_cnrg">Consignor GSTIN</label><input id="${uid}_cnrg" name="consignor_gstin" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_cne">Consignee<span class="otc-req">*</span></label><input id="${uid}_cne" name="consignee_name" list="${uid}_pList" class="otc-input" required></div>
              <div class="otc-field"><label for="${uid}_cneg">Consignee GSTIN</label><input id="${uid}_cneg" name="consignee_gstin" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_org">Origin<span class="otc-req">*</span></label><input id="${uid}_org" name="origin_city" class="otc-input" required></div>
              <div class="otc-field"><label for="${uid}_dst">Destination<span class="otc-req">*</span></label><input id="${uid}_dst" name="destination_city" class="otc-input" required></div>
              <div class="otc-field"><label for="${uid}_basis">Payment Basis</label><select id="${uid}_basis" name="payment_basis" class="otc-select"><option value="TBB">TBB</option><option value="PAID">PAID</option><option value="TO_PAY">TO_PAY</option></select></div>
              <div class="otc-field"><label for="${uid}_frt">Freight Amount ₹</label><input id="${uid}_frt" name="freight_amount" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_awt">Actual Weight (kg)</label><input id="${uid}_awt" name="actual_weight_kg" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_cwt">Charged Weight (kg)</label><input id="${uid}_cwt" name="charged_weight_kg" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_ewb">E-Way Bill No</label><input id="${uid}_ewb" name="eway_bill_no" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_ewbd">E-Way Valid Upto</label><input id="${uid}_ewbd" name="eway_bill_valid_upto" type="date" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_pkg">Packages</label><input id="${uid}_pkg" name="packages" type="number" class="otc-input" value="1"></div>
              <div class="otc-field"><label for="${uid}_val">Declared Value ₹</label><input id="${uid}_val" name="declared_value" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field span-2"><label for="${uid}_cgo">Cargo Description</label><input id="${uid}_cgo" name="cargo_description" class="otc-input"></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Generate LR / Bilty</button></div>
          </form>`;
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Saving...";
          try {
            const d = Object.fromEntries(new FormData(e.target).entries());
            const res = await apiReq("/api/otc/lrs", { body: d });
            setBanner(`LR ${res.lr.lr_no} generated.`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "TRP-01") {
        const { rows: openLrs } = await apiReq("/api/otc/lrs?status=BOOKED");
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>Dispatch Trip Sheet (TRP-01)</h3></div>
            <div class="otc-grid">
              <div class="otc-field"><label for="${uid}_veh">Vehicle Reg No<span class="otc-req">*</span></label><select id="${uid}_veh" name="vehicle_pk" class="otc-select"><option value="">Select or type below</option>${lookupMeta.vehicles.map((v) => `<option value="${v.vehicle_pk}" data-reg="${esc(v.reg_no)}">${esc(v.reg_no)} (${esc(v.ownership_name || "OWNED")})</option>`).join("")}</select></div>
              <div class="otc-field"><label for="${uid}_reg">Reg No Override</label><input id="${uid}_reg" name="vehicle_reg_no" class="otc-input" placeholder="MH12AB1234" required></div>
              <div class="otc-field"><label for="${uid}_src">Vehicle Source</label><select id="${uid}_src" name="vehicle_source" class="otc-select"><option value="OWNED">OWNED</option><option value="ATTACHED">ATTACHED</option><option value="MARKET">MARKET</option></select></div>
              <div class="otc-field"><label for="${uid}_drv">Driver Name</label><input id="${uid}_drv" name="driver_name" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_hlp">Helper Name</label><input id="${uid}_hlp" name="helper_name" class="otc-input"></div>
              <div class="otc-field"><label for="${uid}_okm">Opening Odometer KM</label><input id="${uid}_okm" name="opening_km" type="number" step="0.1" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_cadv">Cash Advance ₹</label><input id="${uid}_cadv" name="cash_advance" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_fadv">Fuel Card Advance ₹</label><input id="${uid}_fadv" name="fuel_card_advance" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_mh">Market Hire Total ₹</label><input id="${uid}_mh" name="market_hire_total" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_mha">Market Hire Advance ₹</label><input id="${uid}_mha" name="market_hire_advance" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field span-2"><label for="${uid}_trp">Transporter / Broker</label><input id="${uid}_trp" name="transporter_ref" class="otc-input"></div>
              <div class="otc-field span-4"><label for="${uid}_lrs">Attach Booked LRs (Hold Ctrl for multiple)</label><select id="${uid}_lrs" name="lr_ids" multiple class="otc-select" style="min-height:76px;">${openLrs.map((l) => `<option value="${l.lr_id}">${esc(l.lr_no)} · ${esc(l.origin_city)} → ${esc(l.destination_city)} (${esc(l.consignor_name)})</option>`).join("")}</select></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Dispatch Trip</button></div>
          </form>`;
        document.getElementById(`${uid}_veh`).onchange = (e) => {
          const reg = e.target.selectedOptions?.[0]?.dataset?.reg || "";
          if (reg) document.getElementById(`${uid}_reg`).value = reg;
        };
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Dispatching...";
          try {
            const fd = new FormData(e.target);
            const lrSel = document.getElementById(`${uid}_lrs`);
            const lrIds = [...lrSel.selectedOptions].map((o) => Number(o.value));
            const res = await apiReq("/api/otc/trips", {
              body: { ...Object.fromEntries(fd.entries()), lr_ids: lrIds }
            });
            if (res.complianceWarning) setBanner(`Trip ${res.trip.trip_no} dispatched. ⚠ Compliance warning: ${res.complianceWarning}`, "warn");
            else setBanner(`Trip ${res.trip.trip_no} dispatched.`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "POD-01") {
        const { rows: trips } = await apiReq("/api/otc/trips");
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>Record En-Route Expenses &amp; POD (POD-01)</h3></div>
            <div class="otc-grid">
              <div class="otc-field span-2"><label for="${uid}_trip">Trip Sheet (TRP-01)<span class="otc-req">*</span></label><select id="${uid}_trip" name="trip_id" class="otc-select" required><option value="">Select Trip...</option>${trips.map((t) => `<option value="${t.trip_id}">${esc(t.trip_no)} — ${esc(t.vehicle_reg_no)} (Open ${t.opening_km} km)</option>`).join("")}</select></div>
              <div class="otc-field"><label for="${uid}_ckm">Closing Odometer KM</label><input id="${uid}_ckm" name="closing_km" type="number" step="0.1" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_pdt">POD Received Date</label><input id="${uid}_pdt" name="pod_received_date" type="date" class="otc-input" value="${today()}"></div>
              <div class="otc-field"><label for="${uid}_dsl">Diesel ₹</label><input id="${uid}_dsl" name="diesel_amount" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_tll">Toll / FASTag ₹</label><input id="${uid}_tll" name="toll_amount" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_bdr">Loading/Border ₹</label><input id="${uid}_bdr" name="loading_unloading_border_amt" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_bht">Driver Bhatta ₹</label><input id="${uid}_bht" name="driver_bhatta_amt" type="number" step="any" class="otc-input" value="0"></div>
              <div class="otc-field"><label for="${uid}_ver">POD Verification</label><select id="${uid}_ver" name="verified" class="otc-select"><option value="true">Verified (Eligible for INV-01 Billing)</option><option value="false">Pending Verification</option></select></div>
              <div class="otc-field span-3"><label for="${uid}_dmg">Shortage / Damage Notes</label><input id="${uid}_dmg" name="shortage_damage_notes" class="otc-input"></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Save POD &amp; Update Next PM Due KM</button></div>
          </form>`;
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Saving...";
          try {
            const d = Object.fromEntries(new FormData(e.target).entries());
            d.verified = d.verified === "true";
            const res = await apiReq("/api/otc/pods", { body: d });
            setBanner(`POD saved (${res.totalKm} km run · Next PM Due ${res.nextPmDueKm} km).`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "INV-01") {
        const { rows: lrs } = await apiReq("/api/otc/lrs?status=POD_VERIFIED");
        const eligible = lrs.filter((l) => l.payment_basis === "TBB" && !l.invoice_voucher_ref);
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>Club POD-Verified TBB LRs → Sales Bill (VCH-SAL)</h3></div>
            <div class="otc-grid">
              <div class="otc-field span-2"><label for="${uid}_lrs">Eligible Unbilled LRs (Hold Ctrl for multi)</label><select id="${uid}_lrs" name="lr_ids" multiple class="otc-select" style="min-height:110px;">${eligible.map((l) => `<option value="${l.lr_id}">${esc(l.lr_no)} · ${esc(l.consignor_name)} · ₹${fmt(l.freight_amount)}</option>`).join("")}</select></div>
              <div class="otc-field"><label for="${uid}_gst">GST Rate % (GST-001)</label><input id="${uid}_gst" name="gst_rate_pct" type="number" step="0.5" class="otc-input" value="5"></div>
              <div class="otc-field"><label for="${uid}_rcm">Reverse Charge (RCM)</label><select id="${uid}_rcm" name="rcm_applicable" class="otc-select"><option value="false">FCM (Forward Charge)</option><option value="true">RCM (0% on Invoice)</option></select></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Post Freight Sales Bill</button></div>
          </form>`;
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Billing...";
          try {
            const lrIds = [...document.getElementById(`${uid}_lrs`).selectedOptions].map((o) => Number(o.value));
            const res = await apiReq("/api/otc/invoices/create-sales-bill", {
              body: {
                lr_ids: lrIds,
                gst_rate_pct: Number(document.getElementById(`${uid}_gst`).value || 0),
                rcm_applicable: document.getElementById(`${uid}_rcm`).value === "true"
              }
            });
            setBanner(`Sales Bill ${res.invoice.invoice_no} posted (Net ₹${fmt(res.invoice.net_amount)}).`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
        return;
      }

      if (mode === "SET-01") {
        const { rows: trips } = await apiReq("/api/otc/trips");
        const eligible = trips.filter((t) => !t.settlement_voucher_ref && Number(t.market_hire_total || 0) > 0);
        box.innerHTML = `
          <form id="${uid}_form" class="otc-card">
            <div class="otc-card-head"><h3>Settle Market / Attached Hire (VCH-PUR + TAX-01 TDS)</h3></div>
            <div class="otc-grid">
              <div class="otc-field span-2"><label for="${uid}_trip">Unsettled Market Trip<span class="otc-req">*</span></label><select id="${uid}_trip" name="trip_id" class="otc-select" required><option value="">Select Trip...</option>${eligible.map((t) => `<option value="${t.trip_id}">${esc(t.trip_no)} — ${esc(t.vehicle_reg_no)} (Hire ₹${fmt(t.market_hire_total)}, Adv ₹${fmt(t.market_hire_advance)})</option>`).join("")}</select></div>
              <div class="otc-field"><label for="${uid}_tds">TDS Section (TAX-01)</label><input id="${uid}_tds" name="tds_section_code" class="otc-input" value="194C"></div>
              <div class="otc-field"><label for="${uid}_tdsr">TDS Rate %</label><input id="${uid}_tdsr" name="tds_rate_pct" type="number" step="0.1" class="otc-input" value="1"></div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="submit" class="otc-btn is-primary" id="${uid}_saveBtn">Post Settlement Voucher</button></div>
          </form>`;
        document.getElementById(`${uid}_form`).onsubmit = async (e) => {
          e.preventDefault();
          const btn = document.getElementById(`${uid}_saveBtn`); const prev = btn.textContent; btn.disabled = true; btn.textContent = "Settling...";
          try {
            const d = Object.fromEntries(new FormData(e.target).entries());
            const res = await apiReq("/api/otc/invoices/settle-market-hire", { body: d });
            setBanner(`Settlement ${res.invoice.invoice_no} posted (Net Payable ₹${fmt(res.invoice.net_amount)} after TDS ₹${fmt(res.invoice.tds_amount)}).`, "ok");
            view = "register"; setActiveTab(); renderRegister();
          } catch (err) { setBanner(err.message, "err"); } finally { btn.disabled = false; btn.textContent = prev; }
        };
      }
    }

    host.querySelectorAll("[data-otc-view]").forEach((b) => {
      b.onclick = () => {
        view = b.dataset.otcView;
        setActiveTab();
        if (view === "register") renderRegister();
        else renderEntry();
      };
    });
    document.getElementById(`${uid}_expBtn`).onclick = () => downloadXlsx(meta.exportUrl, meta.exportName).catch((e) => setBanner(e.message, "err"));
    document.getElementById(`${uid}_closeBtn`).onclick = () => {
      if (typeof opts.onClose === "function") opts.onClose();
      else wm?.close?.(mode);
    };

    if (window.erpShortcuts) {
      window.erpShortcuts.register(`${mode}-${uid}`, document.getElementById(`${uid}_shell`), {
        showStrip: true,
        items: [
          { combo: "F4", label: "Entry", run: () => { view = "entry"; setActiveTab(); renderEntry(); } },
          { combo: "F5", label: "Register", run: () => { view = "register"; setActiveTab(); renderRegister(); } },
          { combo: "Alt+E", label: "Export", run: () => downloadXlsx(meta.exportUrl, meta.exportName).catch((e) => setBanner(e.message, "err")) }
        ]
      });
    }

    setActiveTab();
    if (view === "register") renderRegister();
    else renderEntry();
    return true;
  }

  window.erpTransportOtc = { mount, MODES };
})();
