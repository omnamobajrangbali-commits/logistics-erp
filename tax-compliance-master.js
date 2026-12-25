"use strict";
(() => {
  const API = "/api/tax-compliance";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = d => d ? String(d).slice(0, 10) : "";
  const fmtMoney = n => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const httpFetch = (p, o) => (window.erpPreviewDemo?.fetch || window.fetch)(p, o);

  async function apiJson(path, body, method) {
    const m = method || (body === undefined ? "GET" : "POST");
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: m, credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    const r = await httpFetch(path, o);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(d.message || `HTTP ${r.status}`);
    return d;
  }

  async function downloadXlsx(path, body, name) {
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: body !== undefined ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    const r = await httpFetch(path, o);
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `Download failed (${r.status})`); }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fileToBase64(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ""));
      fr.onerror = () => rej(new Error("Could not read file."));
      fr.readAsDataURL(file);
    });
  }

  function colLetter(i) {
    let s = "", n = i + 1;
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function optsHtml(list, cur) {
    return list.map(x => {
      const c = typeof x === "string" ? x : x.code;
      const l = typeof x === "string" ? x : (x.label || x.code);
      return `<option value="${esc(c)}"${String(cur ?? "") === String(c) ? " selected" : ""}>${esc(l)}</option>`;
    }).join("");
  }

  function emptyDraft(sec) {
    const d = todayIso();
    if (sec === "accounting_standards") return { standard_type: "IND_AS", standard_number: "", title: "", applicability: "ALL_COMPANIES", authority_ref: "", effective_from: d, description: "" };
    if (sec === "companies_act") return { category: "SECTION", section_no: "", title: "", applicability: "ALL_COMPANIES", filing_form: "", effective_from: d, description: "" };
    if (sec === "gst_service_item") return {
      gst_applicable: "YES", exclusion_section: "NONE", supply_type: "SERVICES", internal_code: "",
      classification_name: "", description: "", hsn_sac_code: "", tax_type: "TAXABLE",
      igst_rate: "18", cgst_rate: "9", sgst_rate: "9", cess_rate: "0",
      evidence_source_type: "CBIC_NOTIFICATION", evidence_ref_no: "", evidence_date: d,
      evidence_link: "", evidence_summary: "", verification_status: "PENDING_REVIEW",
      rate_notification_no: "", effective_from: d
    };
    if (sec === "gst_party_level") return {
      classification_name: "", party_role: "BOTH", registration_type: "REGULAR",
      default_pos_rule: "LOCATION_OF_RECIPIENT", rcm_applicable: "NO", lut_bond_applicable: "NO",
      zero_rated_eligible: "NO", section_ref: "", effective_from: d, remarks: ""
    };
    return {
      classification_name: "", voucher_type: "TAX_INVOICE", direction: "OUTWARD",
      einvoice_required: "NO", eway_bill_required: "CONDITIONAL", eway_threshold: "50000",
      gstr1_table: "", gstr3b_table: "", rcm_voucher: "NO", section_ref: "", effective_from: d, remarks: ""
    };
  }

  function syncDraft(sec, d) {
    if (sec !== "gst_service_item") return;
    if (d.gst_applicable === "NO") {
      d.tax_type = "NON_GST";
      d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
      if (!d.exclusion_section || d.exclusion_section === "NONE") d.exclusion_section = "SCHEDULE_III";
    } else {
      d.exclusion_section = "NONE";
      if (d.tax_type !== "TAXABLE") {
        d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
      } else {
        const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
        d.cgst_rate = String(Math.round((ig / 2) * 100) / 100);
        d.sgst_rate = d.cgst_rate;
      }
    }
  }

  // Standalone Level-4 GST Transaction Display Register (used in Tax & Regulatory -> GST AND L4 sub-tab)
  function renderGstDisplayRegister(host) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }
    let direction = "";
    let search = "";
    let rows = [];
    let counts = { total: 0, outward: 0, inward: 0, pending: 0 };

    host.innerHTML = `
      <section class="gst-shell" data-gstreg-root>
        <header class="gst-header">
          <div>
            <div class="gst-kicker">06 TAX &amp; REGULATORY · GST SUBMODULE</div>
            <h2>GST Transaction Display Register <small>GST-REG · LEVEL 4</small></h2>
            <p>FY ${esc(fy())} · Live unified view of all GST-involved transactions (Outward &amp; Inward) ready for GSTR-1 / 3B / IMS checking</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn gst-btn-primary" data-reg-open-tcm>Open Tax Compliance Master (TCM-01)</button>
            <button type="button" class="gst-btn" data-reg-refresh>↻ Refresh</button>
          </div>
        </header>
        <div class="gst-status" data-reg-status></div>
        <div class="gst-xl-body">
          <div class="gst-metrics gst-xl-metrics">
            <div><b data-rk="total">0</b><span>Total GST Transactions</span></div>
            <div><b data-rk="outward">0</b><span>Outward (Sales)</span></div>
            <div><b data-rk="inward">0</b><span>Inward (Purchase)</span></div>
            <div><b data-rk="pending">0</b><span>Pending Check</span></div>
          </div>
          <div class="gst-xl-toolbar">
            <div class="gst-xl-tl">
              <select class="gst-xl-filter" data-reg-dir>
                <option value="">All Directions (Outward + Inward)</option>
                <option value="OUTWARD">Outward Only (Sales)</option>
                <option value="INWARD">Inward Only (Purchase)</option>
              </select>
              <input type="search" class="gst-xl-search" data-reg-q placeholder="Filter voucher, HSN/SAC, GSTIN, ledger…">
            </div>
          </div>
          <div class="gst-xl-gridwrap">
            <table class="gst-xl-table">
              <thead>
                <tr>
                  <th>#</th><th>Date</th><th>Voucher No</th><th>Direction</th><th>Ledger</th><th>GSTIN</th>
                  <th>HSN / SAC</th><th>HSN Proof</th><th class="gst-num">Taxable (₹)</th>
                  <th class="gst-num">CGST</th><th class="gst-num">SGST</th><th class="gst-num">IGST</th>
                  <th>RCM</th><th>ITC</th><th>Check Status</th>
                </tr>
              </thead>
              <tbody data-reg-body></tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-gstreg-root]");
    const stEl = root.querySelector("[data-reg-status]");
    const bodyEl = root.querySelector("[data-reg-body]");
    const setSt = (m, k = "") => { stEl.textContent = m; stEl.className = "gst-status" + (k ? ` ${k}` : ""); };

    function paint() {
      root.querySelector("[data-rk='total']").textContent = counts.total;
      root.querySelector("[data-rk='outward']").textContent = counts.outward;
      root.querySelector("[data-rk='inward']").textContent = counts.inward;
      root.querySelector("[data-rk='pending']").textContent = counts.pending;
      const q = search.trim().toLowerCase();
      const flt = rows.filter(r => !q || JSON.stringify(r).toLowerCase().includes(q));
      bodyEl.innerHTML = flt.map((r, i) => `
        <tr>
          <td class="gst-xl-rownum">${i + 1}</td>
          <td>${esc(fmtDate(r.transaction_date))}</td>
          <td class="gst-code">${esc(r.voucher_no || "—")}</td>
          <td>${r.voucher_type === "SALES" ? "OUTWARD" : "INWARD"}</td>
          <td>${esc(r.ledger_name || r.gl_code || "—")}</td>
          <td class="gst-code">${esc(r.counterparty_gstin || "UNREG")}</td>
          <td class="gst-code">${esc(r.hsn_sac_code || "—")}</td>
          <td><span class="${r.hsn_verification_status === "APPROVED" ? "gst-xl-user" : "gst-xl-lock"}">${esc(r.hsn_verification_status || "UNVERIFIED")}</span></td>
          <td class="gst-num">${fmtMoney(r.taxable_value)}</td>
          <td class="gst-num">${fmtMoney(r.cgst_amount)}</td>
          <td class="gst-num">${fmtMoney(r.sgst_amount)}</td>
          <td class="gst-num">${fmtMoney(r.igst_amount)}</td>
          <td>${esc(r.rcm_status || "NO")}</td>
          <td>${esc(r.itc_eligibility || "—")}</td>
          <td>
            <select class="gst-xl-filter" style="padding:3px 6px;font-size:11.5px;" data-reg-st="${r.id}">
              ${optsHtml(["PENDING", "MATCHED", "MISMATCH", "HOLD", "REVERSED"], r.reconciliation_status || "PENDING")}
            </select>
          </td>
        </tr>
      `).join("") || `<tr><td colspan="15" class="gst-xl-empty">No GST transactions posted yet. Post a Purchase or Sales Voucher from Finance to see it appear here automatically.</td></tr>`;
    }

    async function load() {
      try {
        setSt("Loading GST Display Register…");
        const d = await apiJson(`${API}/gst-register${direction ? `?direction=${direction}` : ""}`);
        rows = d.rows || [];
        counts = d.counts || { total: rows.length, outward: 0, inward: 0, pending: 0 };
        setSt(`${counts.total} GST transaction(s) loaded.`, "success");
        paint();
      } catch (e) { setSt(e.message, "error"); }
    }

    root.addEventListener("click", ev => {
      if (ev.target.closest("[data-reg-refresh]")) load();
      if (ev.target.closest("[data-reg-open-tcm]")) window.erpForms?.openTaxComplianceMaster?.();
    });
    root.addEventListener("change", async ev => {
      if (ev.target.matches("[data-reg-dir]")) { direction = ev.target.value; await load(); }
      if (ev.target.matches("[data-reg-st]")) {
        const idNum = ev.target.dataset.regSt;
        try {
          await apiJson(`${API}/gst-register/${idNum}/status`, { reconciliation_status: ev.target.value }, "POST");
          const row = rows.find(x => String(x.id) === String(idNum));
          if (row) row.reconciliation_status = ev.target.value;
          setSt(`Updated transaction #${idNum} status → ${ev.target.value}.`, "success");
        } catch (e) { setSt(e.message, "error"); }
      }
    });
    root.addEventListener("input", ev => {
      if (ev.target.matches("[data-reg-q]")) { search = ev.target.value; paint(); }
    });
    load();
  }

  // MASTER -> TAX COMPLIANCE MASTER (TCM-01)
  function renderTaxComplianceMaster(host, opts = {}) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }

    const state = {
      meta: null,
      topTab: opts.tab || "gst", // income_tax | accounting_standards | companies_act | gst
      gstLevel: opts.gstLevel || "gst_service_item", // gst_service_item | gst_party_level | gst_voucher_level | gst_display_register
      slices: {},
      pendingImport: null // { sectionKey, base64, preview }
    };

    const getSlice = key => {
      if (!state.slices[key]) {
        state.slices[key] = { rows: [], counts: { total: 0, presets: 0, custom: 0, approved: 0 }, selected: new Set(), search: "", showForm: false, editingId: null, draft: emptyDraft(key), loaded: false };
      }
      return state.slices[key];
    };

    host.innerHTML = `
      <section class="gst-shell gst-xl-shell" data-tcm-root>
        <header class="gst-header gst-xl-header">
          <div>
            <div class="gst-kicker">03 MASTER · TAX COMPLIANCE MASTER</div>
            <h2>Tax Compliance Master <small>TCM-01</small></h2>
            <p>FY ${esc(fy())} · 1. Income Tax (TDS/TCS) · 2. Accounting Standards · 3. Companies Act · 4. GST Statutory Classification (4 Levels)</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn" data-tcm-open-reg>Open GST Register (Tax &amp; Reg) →</button>
            <button type="button" class="gst-btn" data-tcm-refresh>↻ Refresh</button>
          </div>
        </header>

        <nav class="gst-xl-nav" data-tcm-nav>
          <div class="gst-xl-nav-group">
            <button type="button" class="gst-xl-tab" data-top="income_tax">1. Income Tax (TDS/TCS)</button>
            <button type="button" class="gst-xl-tab" data-top="accounting_standards">2. Accounting Standards</button>
            <button type="button" class="gst-xl-tab" data-top="companies_act">3. Companies Act</button>
            <button type="button" class="gst-xl-tab" data-top="gst">4. GST Statutory Classification</button>
          </div>
        </nav>

        <div data-tcm-subnav-wrap></div>
        <div class="gst-status" data-tcm-status role="status"></div>
        <div class="gst-xl-body" data-tcm-body></div>
        <input type="file" accept=".xlsx" data-tcm-file hidden>

        <!-- Excel Preview + "Upload to System" Modal -->
        <div class="gst-modal-backdrop" data-tcm-imp-modal hidden>
          <div class="gst-modal" style="max-width:680px;">
            <div class="gst-modal-head">
              <h3>Excel Upload Verification</h3>
              <button type="button" class="gst-btn gst-btn-sm" data-imp-close>✕</button>
            </div>
            <div class="gst-modal-body" style="padding:14px 16px;" data-imp-body></div>
          </div>
        </div>

        <!-- HSN / SAC Evidence Approval Modal -->
        <div class="gst-modal-backdrop" data-tcm-ver-modal hidden>
          <div class="gst-modal" style="max-width:540px;">
            <div class="gst-modal-head">
              <h3>HSN / SAC Evidence Verification &amp; Approval</h3>
              <button type="button" class="gst-btn gst-btn-sm" data-ver-close>✕</button>
            </div>
            <div class="gst-modal-body" style="padding:14px 16px;">
              <div class="gst-inline-note" data-ver-info></div>
              <div class="gst-xl-form-grid" style="grid-template-columns:1fr 1fr;">
                <label><span>Verification Decision *</span><select data-ver-in="status"><option value="APPROVED">APPROVED (Verified Proof)</option><option value="PENDING_REVIEW">PENDING REVIEW</option><option value="REJECTED">REJECTED (Fix Evidence)</option></select></label>
                <label><span>Remarks</span><input type="text" data-ver-in="remarks" placeholder="Checked with CBIC Notification..."></label>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
                <button type="button" class="gst-btn" data-ver-close>Cancel</button>
                <button type="button" class="gst-btn gst-btn-success" data-ver-save>Save Approval</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-tcm-root]");
    const subWrap = root.querySelector("[data-tcm-subnav-wrap]");
    const stEl = root.querySelector("[data-tcm-status]");
    const bodyEl = root.querySelector("[data-tcm-body]");
    const fileIn = root.querySelector("[data-tcm-file]");
    const impModal = root.querySelector("[data-tcm-imp-modal]");
    const verModal = root.querySelector("[data-tcm-ver-modal]");
    let verifyTargetId = null;

    const setSt = (m, k = "") => { stEl.textContent = m || ""; stEl.className = "gst-status" + (k ? ` ${k}` : ""); };
    const activeSecKey = () => state.topTab === "gst" ? state.gstLevel : state.topTab;

    function paintNav() {
      root.querySelectorAll("[data-top]").forEach(b => b.classList.toggle("is-active", b.dataset.top === state.topTab));
      if (state.topTab === "gst") {
        subWrap.innerHTML = `
          <div class="gst-xl-nav" style="background:#eef4fa;border-bottom:1px solid #94a3b8;padding-top:6px;">
            <div class="gst-xl-nav-group">
              <span class="gst-xl-grp-lbl">GST 4 LEVELS</span>
              <button type="button" class="gst-xl-tab${state.gstLevel === "gst_service_item" ? " is-active" : ""}" data-gl="gst_service_item">L1 · Service &amp; Item Ledger (HSN Evidence)</button>
              <button type="button" class="gst-xl-tab${state.gstLevel === "gst_party_level" ? " is-active" : ""}" data-gl="gst_party_level">L2 · Recipient &amp; Supplier</button>
              <button type="button" class="gst-xl-tab${state.gstLevel === "gst_voucher_level" ? " is-active" : ""}" data-gl="gst_voucher_level">L3 · Voucher Level</button>
              <button type="button" class="gst-xl-tab gst-xl-tab-ret${state.gstLevel === "gst_display_register" ? " is-active" : ""}" data-gl="gst_display_register">L4 · GST Display Register</button>
            </div>
          </div>`;
      } else {
        subWrap.innerHTML = "";
      }
    }

    function renderForm(sec, d) {
      const en = state.meta.enums;
      if (sec === "accounting_standards") {
        return `<div class="gst-xl-form-grid">
          <label><span>Type *</span><select data-df="standard_type">${optsHtml(["IND_AS", "AS", "ICDS", "GUIDANCE_NOTE"], d.standard_type)}</select></label>
          <label><span>Standard No. *</span><input type="text" data-df="standard_number" value="${esc(d.standard_number)}" placeholder="e.g. Ind AS 16"></label>
          <label class="gst-xl-span2"><span>Title *</span><input type="text" data-df="title" value="${esc(d.title)}"></label>
          <label><span>Applicability</span><input type="text" data-df="applicability" value="${esc(d.applicability)}"></label>
          <label><span>Authority / MCA Ref</span><input type="text" data-df="authority_ref" value="${esc(d.authority_ref)}"></label>
          <label><span>Effective From *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
          <label><span>Description</span><input type="text" data-df="description" value="${esc(d.description)}"></label>
        </div>`;
      }
      if (sec === "companies_act") {
        return `<div class="gst-xl-form-grid">
          <label><span>Category *</span><select data-df="category">${optsHtml(["SECTION", "RULE", "SCHEDULE", "SECRETARIAL_STD", "MCA_NOTIFICATION"], d.category)}</select></label>
          <label><span>Section / Ref *</span><input type="text" data-df="section_no" value="${esc(d.section_no)}" placeholder="e.g. Schedule II"></label>
          <label class="gst-xl-span2"><span>Title *</span><input type="text" data-df="title" value="${esc(d.title)}"></label>
          <label><span>Applicability</span><input type="text" data-df="applicability" value="${esc(d.applicability)}"></label>
          <label><span>MCA Form</span><input type="text" data-df="filing_form" value="${esc(d.filing_form)}" placeholder="AOC-4 / MGT-7"></label>
          <label><span>Effective From *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
          <label><span>Description</span><input type="text" data-df="description" value="${esc(d.description)}"></label>
        </div>`;
      }
      if (sec === "gst_service_item") {
        const isNo = d.gst_applicable === "NO";
        const isTax = !isNo && d.tax_type === "TAXABLE";
        return `
          <div class="gst-xl-form-grid">
            <label><span>1. GST Applicable? *</span><select data-df="gst_applicable">${optsHtml(["YES", "NO"], d.gst_applicable)}</select></label>
            <label class="gst-xl-span2"><span>Exclusion Section (Required if GST = NO)</span><select data-df="exclusion_section" ${!isNo ? "disabled class='gst-xl-frozen'" : ""}>${optsHtml(en.exclusionSections, d.exclusion_section)}</select></label>
            <label><span>2. Type of Supply *</span><select data-df="supply_type">${optsHtml(["GOODS", "SERVICES"], d.supply_type)}</select></label>
            <label><span>Mapping Code</span><input type="text" data-df="internal_code" value="${esc(d.internal_code)}" placeholder="SRV-GTA-12"></label>
            <label class="gst-xl-span2"><span>Classification Name *</span><input type="text" data-df="classification_name" value="${esc(d.classification_name)}" placeholder="e.g. GTA Freight Service"></label>
            <label><span>Tax Type *</span><select data-df="tax_type" ${isNo ? "disabled class='gst-xl-frozen'" : ""}>${optsHtml(en.taxTypes, d.tax_type)}</select></label>
            <label><span>${d.supply_type === "GOODS" ? "HSN Code" : "SAC Code"}</span><input type="text" data-df="hsn_sac_code" value="${esc(d.hsn_sac_code)}" placeholder="${d.supply_type === "GOODS" ? "e.g. 8708" : "e.g. 996511"}"></label>
            <label><span>IGST %</span><input type="number" step="0.01" min="0" max="100" data-df="igst_rate" value="${esc(d.igst_rate)}" ${!isTax ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>CGST % (Auto)</span><input type="number" data-df="cgst_rate" value="${esc(d.cgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>SGST % (Auto)</span><input type="number" data-df="sgst_rate" value="${esc(d.sgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>CESS %</span><input type="number" step="0.01" min="0" max="400" data-df="cess_rate" value="${esc(d.cess_rate)}" ${!isTax ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>Rate Notification No.</span><input type="text" data-df="rate_notification_no" value="${esc(d.rate_notification_no)}" placeholder="e.g. 11/2017-CT(R)"></label>
            <label><span>Effective From *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
            <label><span>Description</span><input type="text" data-df="description" value="${esc(d.description)}"></label>
          </div>
          <div style="margin-top:8px;padding-top:8px;border-top:1px dashed #94a3b8;">
            <div style="font-size:11px;font-weight:800;color:#0f2942;margin-bottom:6px;text-transform:uppercase;">HSN / SAC Evidence &amp; Approval Proof (Prevents Random Entry)</div>
            <div class="gst-xl-form-grid">
              <label><span>Evidence Source Type *</span><select data-df="evidence_source_type">${optsHtml(en.evidenceSources, d.evidence_source_type)}</select></label>
              <label><span>Evidence Ref / Notif No. *</span><input type="text" data-df="evidence_ref_no" value="${esc(d.evidence_ref_no)}" placeholder="e.g. 03/2022-CT(R)"></label>
              <label><span>Evidence Date</span><input type="date" data-df="evidence_date" value="${esc(d.evidence_date)}"></label>
              <label><span>Approval Status</span><select data-df="verification_status">${optsHtml(en.verifyStatuses, d.verification_status)}</select></label>
              <label class="gst-xl-span2"><span>Evidence Link / Document Ref</span><input type="text" data-df="evidence_link" value="${esc(d.evidence_link)}" placeholder="https://cbic-gst.gov.in/... or PDF ref"></label>
              <label class="gst-xl-span2"><span>Exact Tariff Wording / Proof Summary</span><input type="text" data-df="evidence_summary" value="${esc(d.evidence_summary)}" placeholder="Copy notification entry wording justifying this HSN/SAC"></label>
            </div>
          </div>`;
      }
      if (sec === "gst_party_level") {
        return `<div class="gst-xl-form-grid">
          <label class="gst-xl-span2"><span>Party Classification *</span><input type="text" data-df="classification_name" value="${esc(d.classification_name)}"></label>
          <label><span>Party Role *</span><select data-df="party_role">${optsHtml(["SUPPLIER", "RECIPIENT", "BOTH"], d.party_role)}</select></label>
          <label><span>Registration Type *</span><select data-df="registration_type">${optsHtml(["REGULAR", "COMPOSITION", "UNREGISTERED", "SEZ_UNIT", "SEZ_DEVELOPER", "ISD", "ECO", "GOVT_TDS", "OVERSEAS"], d.registration_type)}</select></label>
          <label class="gst-xl-span2"><span>Default Place of Supply Rule</span><select data-df="default_pos_rule">${optsHtml(en.posRules, d.default_pos_rule)}</select></label>
          <label><span>RCM Trigger?</span><select data-df="rcm_applicable">${optsHtml(["NO", "YES", "CONDITIONAL"], d.rcm_applicable)}</select></label>
          <label><span>LUT / Bond?</span><select data-df="lut_bond_applicable">${optsHtml(["NO", "YES"], d.lut_bond_applicable)}</select></label>
          <label><span>Zero-Rated?</span><select data-df="zero_rated_eligible">${optsHtml(["NO", "YES"], d.zero_rated_eligible)}</select></label>
          <label><span>Section Ref</span><input type="text" data-df="section_ref" value="${esc(d.section_ref)}" placeholder="Sec 10/12/9(3)"></label>
          <label><span>Effective From *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
          <label><span>Remarks</span><input type="text" data-df="remarks" value="${esc(d.remarks)}"></label>
        </div>`;
      }
      return `<div class="gst-xl-form-grid">
        <label class="gst-xl-span2"><span>Voucher Class Name *</span><input type="text" data-df="classification_name" value="${esc(d.classification_name)}"></label>
        <label><span>Voucher / Doc Type *</span><select data-df="voucher_type">${optsHtml(["TAX_INVOICE", "BILL_OF_SUPPLY", "CREDIT_NOTE", "DEBIT_NOTE", "RECEIPT_VOUCHER", "PAYMENT_VOUCHER_RCM", "REFUND_VOUCHER", "DELIVERY_CHALLAN", "SELF_INVOICE_RCM"], d.voucher_type)}</select></label>
        <label><span>Direction *</span><select data-df="direction">${optsHtml(["OUTWARD", "INWARD", "BOTH"], d.direction)}</select></label>
        <label><span>E-Invoice?</span><select data-df="einvoice_required">${optsHtml(["NO", "YES", "CONDITIONAL"], d.einvoice_required)}</select></label>
        <label><span>E-Way Bill?</span><select data-df="eway_bill_required">${optsHtml(["NO", "YES", "CONDITIONAL"], d.eway_bill_required)}</select></label>
        <label><span>EWB Threshold (₹)</span><input type="number" min="0" data-df="eway_threshold" value="${esc(d.eway_threshold)}"></label>
        <label><span>GSTR-1 Table</span><input type="text" data-df="gstr1_table" value="${esc(d.gstr1_table)}"></label>
        <label><span>GSTR-3B Table</span><input type="text" data-df="gstr3b_table" value="${esc(d.gstr3b_table)}"></label>
        <label><span>RCM Voucher?</span><select data-df="rcm_voucher">${optsHtml(["NO", "YES"], d.rcm_voucher)}</select></label>
        <label><span>Section Ref</span><input type="text" data-df="section_ref" value="${esc(d.section_ref)}"></label>
        <label><span>Effective From *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
      </div>`;
    }

    function paint() {
      paintNav();
      if (state.topTab === "income_tax") {
        bodyEl.innerHTML = `<div data-embed-tax01></div>`;
        const box = bodyEl.querySelector("[data-embed-tax01]");
        if (window.erpTaxMaster?.render) window.erpTaxMaster.render(box);
        else box.innerHTML = `<p class="gst-xl-empty">TDS &amp; TCS Master (TAX-01) unavailable.</p>`;
        setSt("Income Tax section shows your existing TDS & TCS Master (TAX-01) without duplication.", "success");
        return;
      }
      if (state.topTab === "gst" && state.gstLevel === "gst_display_register") {
        bodyEl.innerHTML = `<div data-embed-reg></div>`;
        renderGstDisplayRegister(bodyEl.querySelector("[data-embed-reg]"));
        return;
      }
      const sec = activeSecKey();
      const def = (state.meta?.sections || []).find(s => s.key === sec);
      if (!def) return;
      const sl = getSlice(sec);
      syncDraft(sec, sl.draft);
      const q = sl.search.trim().toLowerCase();
      const flt = sl.rows.filter(r => !q || JSON.stringify(r).toLowerCase().includes(q));
      const allChk = flt.length > 0 && flt.every(r => sl.selected.has(r.id));

      const letterHeads = `<th class="gst-xl-rowhdr"></th><th class="gst-xl-rowhdr"></th>` +
        def.columns.map((_, i) => `<th class="gst-xl-colletter">${colLetter(i)}</th>`).join("") +
        `<th class="gst-xl-colletter">TYPE</th><th class="gst-xl-colletter">ACTIONS</th>`;
      const colHeads = `<th class="gst-xl-chk"><input type="checkbox" data-tcm-selall ${allChk ? "checked" : ""}></th><th class="gst-xl-rownum">#</th>` +
        def.columns.map(c => `<th>${esc(c.header)}</th>`).join("") +
        `<th>Source</th><th>Actions</th>`;

      const trs = flt.map((r, idx) => {
        const isP = Boolean(r.is_system_preset);
        const cells = def.columns.map(c => {
          let v = r[c.key];
          if (c.date) v = fmtDate(v);
          if (c.numeric) v = Number(v || 0);
          return `<td class="${c.numeric ? "gst-num" : ""}${c.readOnly ? " gst-code" : ""}">${esc(v === "" || v === null || v === undefined ? "—" : v)}</td>`;
        }).join("");
        return `<tr class="${isP ? "gst-xl-preset-row" : ""}">
          <td class="gst-xl-chk"><input type="checkbox" data-tcm-chk="${r.id}" ${sl.selected.has(r.id) ? "checked" : ""}></td>
          <td class="gst-xl-rownum">${idx + 1}</td>
          ${cells}
          <td>${isP ? `<span class="gst-xl-lock">🔒 PRESET</span>` : `<span class="gst-xl-user">CUSTOM</span>`}</td>
          <td><div class="gst-xl-acts">
            ${isP ? "" : `<button type="button" class="gst-btn gst-btn-sm" data-row-edit="${r.id}">Edit</button>`}
            <button type="button" class="gst-btn gst-btn-sm" data-row-clone="${r.id}">Clone</button>
            ${sec === "gst_service_item" ? `<button type="button" class="gst-btn gst-btn-sm" data-row-verify="${r.id}">Approve</button>` : ""}
          </div></td>
        </tr>`;
      }).join("") || `<tr><td colspan="${def.columns.length + 4}" class="gst-xl-empty">No rows yet. Click "+ Add Row" or upload Excel.</td></tr>`;

      bodyEl.innerHTML = `
        <div class="gst-xl-info"><strong>${esc(def.label)}</strong> · Table: <code>${esc(def.table)}</code> <span>${esc(def.description)}</span></div>
        <div class="gst-metrics gst-xl-metrics">
          <div><b>${sl.counts.total}</b><span>Total Rows</span></div>
          <div><b>${sl.counts.presets}</b><span>System Presets</span></div>
          <div><b>${sl.counts.custom}</b><span>Custom Rows</span></div>
          <div><b>${sec === "gst_service_item" ? sl.counts.approved : sl.selected.size}</b><span>${sec === "gst_service_item" ? "HSN Approved" : "Selected"}</span></div>
        </div>
        <div class="gst-xl-toolbar">
          <div class="gst-xl-tl">
            <button type="button" class="gst-btn gst-btn-primary" data-tcm-act="toggle-form">${sl.showForm ? "− Hide Form" : "＋ Add Row"}</button>
            <input type="search" class="gst-xl-search" data-tcm-search value="${esc(sl.search)}" placeholder="Search ${esc(def.label)}…">
          </div>
          <div class="gst-xl-tr">
            <button type="button" class="gst-btn" data-tcm-act="template">↓ Template</button>
            <button type="button" class="gst-btn" data-tcm-act="import">↑ Import Excel</button>
            <button type="button" class="gst-btn" data-tcm-act="export">↓ Export Excel</button>
            <button type="button" class="gst-btn gst-btn-danger" data-tcm-act="bulk-delete" ${sl.selected.size ? "" : "disabled"}>Delete Selected (${sl.selected.size})</button>
          </div>
        </div>
        ${sl.showForm ? `<div class="gst-xl-form">
          <div class="gst-xl-form-head">
            <b>${sl.editingId ? `Editing Row #${sl.editingId}` : `Add New Row · ${esc(def.label)}`}</b>
            <div style="display:flex;gap:8px;">
              <button type="button" class="gst-btn gst-btn-sm" data-tcm-act="clear-form">Clear</button>
              <button type="button" class="gst-btn gst-btn-sm" data-tcm-act="close-form">Close</button>
              <button type="button" class="gst-btn gst-btn-success gst-btn-sm" data-tcm-act="save-form">${sl.editingId ? "Update" : "Save"}</button>
            </div>
          </div>
          ${renderForm(sec, sl.draft)}
        </div>` : ""}
        <div class="gst-xl-gridwrap">
          <table class="gst-xl-table">
            <thead><tr class="gst-xl-letters">${letterHeads}</tr><tr>${colHeads}</tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`;
    }

    async function loadSec(sec, silent = false) {
      if (sec === "income_tax" || sec === "gst_display_register") { paint(); return; }
      const sl = getSlice(sec);
      if (!silent) setSt(`Loading ${sec}…`);
      try {
        const d = await apiJson(`${API}/${sec}`);
        sl.rows = d.rows || [];
        sl.counts = d.counts || { total: sl.rows.length, presets: 0, custom: 0, approved: 0 };
        sl.loaded = true;
        sl.selected = new Set([...sl.selected].filter(id => sl.rows.some(r => r.id === id)));
        if (!silent) setSt(`${d.label}: ${sl.counts.total} rows (${sl.counts.presets} presets, ${sl.counts.custom} custom).`, "success");
      } catch (e) { setSt(e.message, "error"); }
      paint();
    }

    async function init() {
      try {
        state.meta = await apiJson(`${API}/meta`);
        await loadSec(activeSecKey());
      } catch (e) { setSt(e.message, "error"); }
    }

    root.addEventListener("click", async ev => {
      const tb = ev.target.closest("[data-top]");
      if (tb) { state.topTab = tb.dataset.top; await loadSec(activeSecKey()); return; }
      const gl = ev.target.closest("[data-gl]");
      if (gl) { state.gstLevel = gl.dataset.gl; await loadSec(activeSecKey()); return; }
      if (ev.target.closest("[data-tcm-open-reg]")) { window.erpForms?.openGstDisplayRegister?.(); return; }
      if (ev.target.closest("[data-tcm-refresh]")) { await loadSec(activeSecKey()); return; }

      const actB = ev.target.closest("[data-tcm-act]");
      if (actB) {
        const a = actB.dataset.tcmAct;
        const sec = activeSecKey();
        const sl = getSlice(sec);
        if (a === "toggle-form") { sl.showForm = !sl.showForm; paint(); return; }
        if (a === "close-form") { sl.showForm = false; sl.editingId = null; paint(); return; }
        if (a === "clear-form") { sl.draft = emptyDraft(sec); sl.editingId = null; paint(); return; }
        if (a === "save-form") {
          actB.disabled = true;
          try {
            syncDraft(sec, sl.draft);
            const res = sl.editingId
              ? await apiJson(`${API}/${sec}/${sl.editingId}`, sl.draft, "PATCH")
              : await apiJson(`${API}/${sec}`, sl.draft, "POST");
            setSt(res.message || "Saved.", "success");
            sl.draft = emptyDraft(sec); sl.editingId = null; sl.showForm = false;
            await loadSec(sec, true);
          } catch (e) { setSt(e.message, "error"); } finally { actB.disabled = false; }
          return;
        }
        if (a === "template") {
          try { await downloadXlsx(`${API}/${sec}/template.xlsx`, undefined, `${sec}-template.xlsx`); setSt("Template downloaded.", "success"); } catch (e) { setSt(e.message, "error"); }
          return;
        }
        if (a === "export") {
          try { const ids = [...sl.selected]; await downloadXlsx(`${API}/${sec}/export.xlsx`, ids.length ? { ids } : {}, `${sec}-export.xlsx`); setSt("Exported to Excel.", "success"); } catch (e) { setSt(e.message, "error"); }
          return;
        }
        if (a === "import") { fileIn.value = ""; fileIn.click(); return; }
        if (a === "bulk-delete") {
          const ids = [...sl.selected];
          if (!ids.length) return;
          try {
            const res = await apiJson(`${API}/${sec}/bulk-delete`, { ids }, "POST");
            setSt(res.message, res.protected?.length ? "warn" : "success");
            sl.selected.clear();
            await loadSec(sec, true);
          } catch (e) { setSt(e.message, "error"); }
          return;
        }
      }

      const eb = ev.target.closest("[data-row-edit]");
      if (eb) {
        const sec = activeSecKey();
        const sl = getSlice(sec);
        const rec = sl.rows.find(r => r.id === Number(eb.dataset.rowEdit));
        if (!rec) return;
        sl.draft = { ...emptyDraft(sec), ...rec, effective_from: fmtDate(rec.effective_from), evidence_date: fmtDate(rec.evidence_date) };
        sl.editingId = rec.id; sl.showForm = true; paint(); return;
      }
      const cb = ev.target.closest("[data-row-clone]");
      if (cb) {
        try {
          const res = await apiJson(`${API}/${activeSecKey()}/${cb.dataset.rowClone}/clone`, {}, "POST");
          setSt(res.message, "success");
          await loadSec(activeSecKey(), true);
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      const vb = ev.target.closest("[data-row-verify]");
      if (vb) {
        const sl = getSlice("gst_service_item");
        const rec = sl.rows.find(r => r.id === Number(vb.dataset.rowVerify));
        if (!rec) return;
        verifyTargetId = rec.id;
        root.querySelector("[data-ver-info]").textContent = `${rec.record_code} · HSN/SAC: ${rec.hsn_sac_code || "—"} · Source: ${rec.evidence_source_type} (${rec.evidence_ref_no || "Missing"})`;
        root.querySelector("[data-ver-in='status']").value = rec.verification_status === "APPROVED" ? "APPROVED" : "APPROVED";
        root.querySelector("[data-ver-in='remarks']").value = rec.approval_remarks || "";
        verModal.hidden = false;
        return;
      }
      if (ev.target.closest("[data-ver-close]")) { verModal.hidden = true; verifyTargetId = null; return; }
      if (ev.target.closest("[data-ver-save]") && verifyTargetId) {
        try {
          const res = await apiJson(`${API}/gst_service_item/${verifyTargetId}/verify`, {
            verification_status: root.querySelector("[data-ver-in='status']").value,
            approval_remarks: root.querySelector("[data-ver-in='remarks']").value
          }, "POST");
          verModal.hidden = true; verifyTargetId = null;
          setSt(res.message, "success");
          await loadSec("gst_service_item", true);
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-imp-close]")) { impModal.hidden = true; state.pendingImport = null; return; }
      if (ev.target.closest("[data-imp-commit]") && state.pendingImport) {
        const btn = ev.target.closest("[data-imp-commit]");
        btn.disabled = true;
        try {
          const { sectionKey, base64 } = state.pendingImport;
          const res = await apiJson(`${API}/${sectionKey}/import.xlsx`, { mode: "commit", base64 }, "POST");
          impModal.hidden = true; state.pendingImport = null;
          setSt(res.message, "success");
          await loadSec(sectionKey, true);
        } catch (e) { setSt(e.message, "error"); } finally { btn.disabled = false; }
      }
    });

    root.addEventListener("input", ev => {
      if (ev.target.matches("[data-tcm-search]")) {
        const sl = getSlice(activeSecKey());
        sl.search = ev.target.value;
        const p = ev.target.selectionStart;
        paint();
        const inp = bodyEl.querySelector("[data-tcm-search]");
        if (inp) { inp.focus(); try { inp.setSelectionRange(p, p); } catch {} }
        return;
      }
      if (ev.target.matches("[data-df]")) {
        const sec = activeSecKey();
        const sl = getSlice(sec);
        sl.draft[ev.target.dataset.df] = ev.target.value;
        if (ev.target.dataset.df === "igst_rate") {
          syncDraft(sec, sl.draft);
          const c = bodyEl.querySelector("[data-df='cgst_rate']");
          const s = bodyEl.querySelector("[data-df='sgst_rate']");
          if (c) c.value = sl.draft.cgst_rate;
          if (s) s.value = sl.draft.sgst_rate;
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-tcm-selall]")) {
        const sl = getSlice(activeSecKey());
        const ch = ev.target.checked;
        sl.rows.forEach(r => ch ? sl.selected.add(r.id) : sl.selected.delete(r.id));
        paint(); return;
      }
      if (ev.target.matches("[data-tcm-chk]")) {
        const sl = getSlice(activeSecKey());
        const idn = Number(ev.target.dataset.tcmChk);
        ev.target.checked ? sl.selected.add(idn) : sl.selected.delete(idn);
        paint(); return;
      }
      if (ev.target.matches("[data-df]")) {
        const sec = activeSecKey();
        const sl = getSlice(sec);
        sl.draft[ev.target.dataset.df] = ev.target.value;
        syncDraft(sec, sl.draft);
        paint();
      }
    });

    fileIn.addEventListener("change", async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      const sec = activeSecKey();
      try {
        setSt(`Validating ${f.name}…`);
        const base64 = await fileToBase64(f);
        const preview = await apiJson(`${API}/${sec}/import.xlsx`, { mode: "preview", base64 }, "POST");
        state.pendingImport = { sectionKey: sec, base64, preview };
        const errs = (preview.invalidRows || []).slice(0, 10).map(e => `<li>Row ${e.rowNum}: ${esc(e.reason)}</li>`).join("");
        root.querySelector("[data-imp-body]").innerHTML = `
          <div class="gst-inline-note">File: <b>${esc(f.name)}</b> · Total: ${preview.summary.total} · Valid: <b>${preview.summary.valid}</b> · Invalid: <b>${preview.summary.invalid}</b></div>
          ${errs ? `<ul class="gst-protected-list">${errs}</ul>` : `<p style="font-size:12.5px;color:#065f46;font-weight:700;">All rows valid and ready to upload to system!</p>`}
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
            <button type="button" class="gst-btn" data-imp-close>Cancel</button>
            <button type="button" class="gst-btn gst-btn-success" data-imp-commit ${preview.summary.valid ? "" : "disabled"}>↑ Upload to System (${preview.summary.valid} Rows)</button>
          </div>`;
        impModal.hidden = false;
        setSt(`Preview ready: ${preview.summary.valid} valid, ${preview.summary.invalid} invalid.`, preview.summary.invalid ? "warn" : "success");
      } catch (e) { setSt(e.message, "error"); }
    });

    init();
  }

  window.erpTaxComplianceMaster = { render: renderTaxComplianceMaster };
  window.erpGstDisplayRegister = { render: renderGstDisplayRegister };
})();
