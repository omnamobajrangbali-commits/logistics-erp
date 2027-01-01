"use strict";
(() => {
  const TABS_API = "/api/finance/gst-classifications/tabs";

  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = d => d ? String(d).slice(0, 10) : "";
  const httpFetch = (p, o) => (window.erpPreviewDemo?.fetch || window.fetch)(p, o);

  async function apiJson(path, body, method) {
    const reqMethod = String(method || (body === undefined ? "GET" : "POST")).toUpperCase();
    const isGet = reqMethod === "GET" || reqMethod === "HEAD";
    const isPreview = !isGet && (String(body?.mode || "").toLowerCase() === "preview" || /preview|parse/i.test(String(path)));
    const isCommit = !isGet && !isPreview && (String(body?.mode || "").toLowerCase() === "commit" || /import|commit/i.test(String(path)));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
    const maxAttempts = isGet ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const headers = { "x-company-id": cid(), "x-financial-year": fy() };
      const opts = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      if (ctrl) opts.signal = ctrl.signal;
      let r;
      try {
        r = await httpFetch(path, opts);
      } catch (netErr) {
        if (timer) clearTimeout(timer);
        if (netErr?.name === "AbortError") {
          throw new Error(isCommit
            ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
            : `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
        }
        throw new Error(netErr?.message || "Network error. Please retry.");
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (isGet && attempt < maxAttempts && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      const isJson = ct.includes("application/json");
      const data = isJson ? await r.json().catch(() => ({})) : null;
      if (!isJson && (r.status === 502 || r.status === 503 || r.status === 504)) {
        throw new Error(`Server busy or restarting (HTTP ${r.status}). Please retry in a few seconds.`);
      }
      if (!r.ok || !data?.success) throw new Error(data?.message || data?.error || `HTTP ${r.status}`);
      return data;
    }
  }

  async function downloadBlob(path, body, fallbackName) {
    const headers = { "x-company-id": cid(), "x-financial-year": fy() };
    const opts = { method: body !== undefined ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const r = await httpFetch(path, opts);
    const ct = String(r.headers.get("content-type") || "").toLowerCase();
    if (!r.ok || (/\.xlsx$/i.test(fallbackName || "") && (ct.includes("application/json") || ct.includes("text/html")))) {
      const err = ct.includes("application/json") ? await r.json().catch(() => ({})) : {};
      throw new Error(err.message || `Download failed (${r.status})`);
    }
    const blob = await r.blob();
    if (!blob || !blob.size) throw new Error("Downloaded Excel file is empty. Please retry.");
    const cd = r.headers.get("Content-Disposition") || "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = match ? match[1] : fallbackName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 10000);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Failed to read Excel file."));
      reader.readAsDataURL(file);
    });
  }

  function colLetter(idx) {
    let s = "", n = idx + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function renderSelectOpts(opts, cur) {
    return opts.map(o => {
      const code = typeof o === "string" ? o : o.code;
      const label = typeof o === "string" ? o : (o.label || o.code);
      return `<option value="${esc(code)}"${String(cur ?? "") === String(code) ? " selected" : ""}>${esc(label)}</option>`;
    }).join("");
  }

  function emptyDraft(tabKey) {
    const d = todayIso();
    if (tabKey === "outward") {
      return {
        nature_of_supply: "SERVICES", classification_name: "", type_of_supply: "OUTWARD_TAXABLE",
        hsn_code: "", sac_code: "", zero_rated_classification: "NOT_APPLICABLE",
        export_sez_classification: "NOT_APPLICABLE", igst_rate: "18", cgst_rate: "9",
        sgst_rate: "9", cess_rate: "0", effective_from: d, remarks: ""
      };
    }
    if (tabKey === "inward") {
      return {
        nature_of_supply: "SERVICES", classification_name: "", eligible_itc: "YES",
        itc_available_type: "ALL_OTHER_ITC", hsn_code: "", sac_code: "",
        igst_rate: "18", cgst_rate: "9", sgst_rate: "9", cess_rate: "0",
        is_proportionate_ineligible: "NO", is_common_gst_itc: "NO", itc_reversed_type: "NONE",
        effective_from: d, remarks: ""
      };
    }
    if (tabKey === "section_rules") {
      return { category: "CGST_SECTION", rule_title: "", legal_reference: "", applies_to: "BOTH", tax_effect: "STANDARD", effective_from: d, description: "" };
    }
    if (tabKey === "eway_config") {
      return { config_name: "", eway_applicable: "YES", threshold_amount: "50000", supply_type: "OUTWARD", sub_supply_type: "SUPPLY", doc_type: "TAX_INVOICE", exempt_reason: "", legal_reference: "", effective_from: d };
    }
    if (tabKey === "einvoice_config") {
      return { config_name: "", einvoice_applicable: "YES", supply_type: "B2B", doc_type: "INV", exemption_reason: "", turnover_note: "", legal_reference: "", effective_from: d };
    }
    if (tabKey === "hsn_sac_rates") {
      return { nature_of_supply: "SERVICES", hsn_sac_code: "", description: "", igst_rate: "18", cgst_rate: "9", sgst_rate: "9", cess_rate: "0", notification_no: "", effective_from: d };
    }
    return { source_tab_key: "outward", source_record_id: "", source_code: "", override_field: "RECLASSIFICATION", previous_value: "", override_value: "", reason: "", effective_from: d, status: "PENDING" };
  }

  function renderGstTabsWorkspace(host, onSwitchLegacy) {
    if (!cid()) {
      host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>';
      return;
    }

    // Strict per-tab isolated state slices (NO cross-tab state sharing!)
    const state = {
      meta: null,
      activeTab: "outward",
      tabs: {},
      returnsPrep: null
    };

    const getSlice = (key) => {
      if (!state.tabs[key]) {
        state.tabs[key] = {
          rows: [],
          counts: { total: 0, presets: 0, custom: 0, active: 0 },
          selectedIds: new Set(),
          search: "",
          natureFilter: "",
          draft: emptyDraft(key),
          editingId: null,
          editingVersion: null,
          showForm: false,
          loading: false,
          loaded: false
        };
      }
      return state.tabs[key];
    };

    host.innerHTML = `
      <section class="gst-shell gst-xl-shell" data-gst-tabs-root>
        <header class="gst-header gst-xl-header">
          <div>
            <div class="gst-kicker">05 FINANCE &amp; TAX COMPLIANCE · GST &amp; INDIRECT TAX</div>
            <h2>GST Classification Tabs <small>ISOLATED EXCEL MODE</small></h2>
            <p>FY ${esc(fy())} · Every tab has its own DB table, state slice, validation &amp; Excel I/O · Read-only System Presets + Clone/Override</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn" data-act="legacy-view">Legacy Unified View</button>
            <button type="button" class="gst-btn erp-refresh-circle-btn" data-act="refresh"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </div>
        </header>

        <nav class="gst-xl-nav" data-xl-nav role="tablist"></nav>
        <div class="gst-status" data-xl-status role="status"></div>
        <div class="gst-xl-body" data-xl-body></div>
        <input type="file" accept=".xlsx" data-xl-file hidden>

        <div class="gst-modal-backdrop" data-xl-ovr-modal hidden>
          <div class="gst-modal" style="max-width:560px;">
            <div class="gst-modal-head">
              <h3>Create Post-Entry Override (Source Untouched)</h3>
              <button type="button" class="gst-btn gst-btn-sm" data-ovr-close>✕</button>
            </div>
            <div class="gst-modal-body" style="padding:14px 16px;">
              <div class="gst-inline-note" data-ovr-meta></div>
              <div class="gst-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
                <label class="gst-field"><span>Override Field</span><input type="text" data-ovr-in="override_field" value="RECLASSIFICATION"></label>
                <label class="gst-field"><span>Effective Date *</span><input type="date" data-ovr-in="effective_from" value="${todayIso()}"></label>
                <label class="gst-field"><span>Previous Value</span><input type="text" data-ovr-in="previous_value"></label>
                <label class="gst-field"><span>New Override Value *</span><input type="text" data-ovr-in="override_value" placeholder="e.g. Rate 18% -> 12%"></label>
                <label class="gst-field" style="grid-column:1 / -1;"><span>Mandatory Audit Reason *</span><textarea rows="2" data-ovr-in="reason" placeholder="Explain statutory reason / notification..."></textarea></label>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
                <button type="button" class="gst-btn" data-ovr-close>Cancel</button>
                <button type="button" class="gst-btn gst-btn-primary" data-ovr-save>Save Override Log</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-gst-tabs-root]");
    const navEl = root.querySelector("[data-xl-nav]");
    const statusEl = root.querySelector("[data-xl-status]");
    const bodyEl = root.querySelector("[data-xl-body]");
    const fileInput = root.querySelector("[data-xl-file]");
    const ovrModal = root.querySelector("[data-xl-ovr-modal]");
    let ovrTarget = null;

    function setStatus(msg, kind = "") {
      statusEl.textContent = msg || "";
      statusEl.className = "gst-status" + (kind ? ` ${kind}` : "");
    }

    function renderNav() {
      const defs = state.meta?.tabs || [];
      const tabBtns = defs.map(t => {
        const sl = state.tabs[t.tab_key];
        const count = sl?.loaded ? sl.counts.total : "";
        return `<button type="button" role="tab" class="gst-xl-tab${state.activeTab === t.tab_key ? " is-active" : ""}" data-tab-key="${esc(t.tab_key)}">
          ${esc(t.label)}${count !== "" ? `<span class="gst-tab-count">${count}</span>` : ""}
        </button>`;
      }).join("");
      navEl.innerHTML = `
        <div class="gst-xl-nav-group">
          <span class="gst-xl-grp-lbl">FORMS (ISOLATED TABLES)</span>
          ${tabBtns}
        </div>
        <div class="gst-xl-nav-group">
          <span class="gst-xl-grp-lbl">RETURNS</span>
          <button type="button" role="tab" class="gst-xl-tab gst-xl-tab-ret${state.activeTab === "returns_prep" ? " is-active" : ""}" data-tab-key="returns_prep">Returns Prep &amp; GSTR</button>
        </div>
      `;
    }

    function syncDraftComputed(tabKey, d) {
      if (tabKey === "outward") {
        const isZero = d.type_of_supply === "OUTWARD_ZERO_RATED";
        const isZeroTax = d.type_of_supply === "OUTWARD_NIL_EXEMPT" || d.type_of_supply === "OUTWARD_NON_GST";
        if (d.nature_of_supply === "GOODS") d.sac_code = "";
        else d.hsn_code = "";
        if (!isZero) {
          d.zero_rated_classification = "NOT_APPLICABLE";
          d.export_sez_classification = "NOT_APPLICABLE";
        } else if (d.zero_rated_classification === "NOT_APPLICABLE") {
          d.zero_rated_classification = "WITH_PAYMENT_OF_TAX";
          d.export_sez_classification = "EXPORT_SERVICES";
        }
        if (isZeroTax) {
          d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
        } else {
          const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
          d.cgst_rate = String(Math.round((ig / 2) * 100) / 100);
          d.sgst_rate = d.cgst_rate;
        }
      } else if (tabKey === "inward") {
        if (d.nature_of_supply === "GOODS") d.sac_code = "";
        else d.hsn_code = "";
        const isNonGst = d.itc_available_type === "NOT_APPLICABLE";
        if (isNonGst) {
          d.eligible_itc = "NO"; d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
          d.is_proportionate_ineligible = "YES"; d.is_common_gst_itc = "NO"; d.itc_reversed_type = "NONE";
        } else {
          if (d.is_proportionate_ineligible === "NO" && d.is_common_gst_itc === "NO") d.itc_reversed_type = "NONE";
          const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
          d.cgst_rate = String(Math.round((ig / 2) * 100) / 100);
          d.sgst_rate = d.cgst_rate;
        }
      } else if (tabKey === "hsn_sac_rates") {
        const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
        d.cgst_rate = String(Math.round((ig / 2) * 100) / 100);
        d.sgst_rate = d.cgst_rate;
      }
    }

    function renderFormFields(tabKey, d) {
      const en = state.meta.enums;
      if (tabKey === "outward") {
        const isGoods = d.nature_of_supply === "GOODS";
        const isZero = d.type_of_supply === "OUTWARD_ZERO_RATED";
        const isZeroTax = d.type_of_supply === "OUTWARD_NIL_EXEMPT" || d.type_of_supply === "OUTWARD_NON_GST";
        return `
          <div class="gst-xl-form-grid">
            <label><span>Nature of Supply *</span><select data-df="nature_of_supply">${renderSelectOpts(["GOODS", "SERVICES"], d.nature_of_supply)}</select></label>
            <label class="gst-xl-span2"><span>Classification Name *</span><input type="text" data-df="classification_name" value="${esc(d.classification_name)}" placeholder="e.g. Domestic Freight / Spare Parts Sale"></label>
            <label class="gst-xl-span2"><span>Type of Supply (GSTR-3B 3.1) *</span><select data-df="type_of_supply">${renderSelectOpts(en.outwardTypes, d.type_of_supply)}</select></label>
            <label><span>${isGoods ? "HSN Code *" : "HSN Code (Disabled)"}</span><input type="text" data-df="hsn_code" value="${esc(d.hsn_code)}" ${!isGoods ? "disabled class='gst-xl-frozen'" : ""} placeholder="${isGoods ? "e.g. 8708" : "N/A for Services"}"></label>
            <label><span>${!isGoods ? "SAC Code *" : "SAC Code (Disabled)"}</span><input type="text" data-df="sac_code" value="${esc(d.sac_code)}" ${isGoods ? "disabled class='gst-xl-frozen'" : ""} placeholder="${!isGoods ? "e.g. 996511" : "N/A for Goods"}"></label>
            <label><span>Zero Rated Classification</span><select data-df="zero_rated_classification" ${!isZero ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts(en.zeroRatedOptions, d.zero_rated_classification)}</select></label>
            <label><span>Export / SEZ Classification</span><select data-df="export_sez_classification" ${!isZero ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts(en.exportSezOptions, d.export_sez_classification)}</select></label>
            <label><span>IGST %</span><input type="number" step="0.01" min="0" max="100" data-df="igst_rate" value="${esc(d.igst_rate)}" ${isZeroTax ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>CGST % (Auto)</span><input type="number" data-df="cgst_rate" value="${esc(d.cgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>SGST % (Auto)</span><input type="number" data-df="sgst_rate" value="${esc(d.sgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>CESS %</span><input type="number" step="0.01" min="0" max="400" data-df="cess_rate" value="${esc(d.cess_rate)}" ${isZeroTax ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
            <label class="gst-xl-span2"><span>Remarks</span><input type="text" data-df="remarks" value="${esc(d.remarks)}" placeholder="Optional note — Place of Supply stays at Party/Ledger level"></label>
          </div>
          <div class="gst-xl-hint">Auto ID: <b>${isGoods ? "OG0001+" : "OS0001+"}</b> · No Place of Supply Rule here (handled at Party/Transaction level) · Effective Date stays active until updated.</div>
        `;
      }
      if (tabKey === "inward") {
        const isGoods = d.nature_of_supply === "GOODS";
        const isNonGst = d.itc_available_type === "NOT_APPLICABLE";
        const revActive = !isNonGst && (d.is_proportionate_ineligible === "YES" || d.is_common_gst_itc === "YES");
        return `
          <div class="gst-xl-form-grid">
            <label><span>Nature of Supply *</span><select data-df="nature_of_supply">${renderSelectOpts(["GOODS", "SERVICES"], d.nature_of_supply)}</select></label>
            <label class="gst-xl-span2"><span>Classification Name *</span><input type="text" data-df="classification_name" value="${esc(d.classification_name)}" placeholder="e.g. Spare Parts / GTA RCM / Rule 42 Common Services"></label>
            <label><span>4. Eligible ITC</span><select data-df="eligible_itc" ${isNonGst ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts(["YES", "NO"], d.eligible_itc)}</select></label>
            <label class="gst-xl-span2"><span>(A) ITC Available (Whether in full or part) *</span><select data-df="itc_available_type">${renderSelectOpts(en.inwardItcAvailable, d.itc_available_type)}</select></label>
            <label><span>${isGoods ? "HSN Code *" : "HSN Code (Disabled)"}</span><input type="text" data-df="hsn_code" value="${esc(d.hsn_code)}" ${!isGoods ? "disabled class='gst-xl-frozen'" : ""} placeholder="${isGoods ? "e.g. 8708" : "N/A for Services"}"></label>
            <label><span>${!isGoods ? "SAC Code *" : "SAC Code (Disabled)"}</span><input type="text" data-df="sac_code" value="${esc(d.sac_code)}" ${isGoods ? "disabled class='gst-xl-frozen'" : ""} placeholder="${!isGoods ? "e.g. 996511" : "N/A for Goods"}"></label>
            <label><span>IGST %</span><input type="number" step="0.01" min="0" max="100" data-df="igst_rate" value="${esc(d.igst_rate)}" ${isNonGst ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>CGST % (Auto)</span><input type="number" data-df="cgst_rate" value="${esc(d.cgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>SGST % (Auto)</span><input type="number" data-df="sgst_rate" value="${esc(d.sgst_rate)}" readonly class="gst-xl-auto"></label>
            <label><span>CESS %</span><input type="number" step="0.01" min="0" max="400" data-df="cess_rate" value="${esc(d.cess_rate)}" ${isNonGst ? "disabled class='gst-xl-frozen'" : ""}></label>
            <label><span>Proportionate / Ineligible ITC?</span><select data-df="is_proportionate_ineligible" ${isNonGst ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts([{ code: "NO", label: "NO (Full ITC Availed)" }, { code: "YES", label: "YES" }], d.is_proportionate_ineligible)}</select></label>
            <label><span>Is GST Common ITC?</span><select data-df="is_common_gst_itc" ${isNonGst ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts(["NO", "YES"], d.is_common_gst_itc)}</select></label>
            <label class="gst-xl-span2"><span>(B) ITC Reversed</span><select data-df="itc_reversed_type" ${!revActive ? "disabled class='gst-xl-frozen'" : ""}>${renderSelectOpts(en.inwardItcReversed, d.itc_reversed_type)}</select></label>
            <label><span>Applicable Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
            <label class="gst-xl-span2"><span>Remarks</span><input type="text" data-df="remarks" value="${esc(d.remarks)}" placeholder="Optional note"></label>
          </div>
          <div class="gst-xl-hint">Auto ID: <b>${isGoods ? "IG0001+" : "IS0001+"}</b> · Selecting <b>Not Applicable (Non-GST)</b> freezes rate &amp; ITC automatically.</div>
        `;
      }
      if (tabKey === "section_rules") {
        return `<div class="gst-xl-form-grid">
          <label><span>Category *</span><select data-df="category">${renderSelectOpts(en.sectionRuleCategories, d.category)}</select></label>
          <label class="gst-xl-span2"><span>Rule / Section Title *</span><input type="text" data-df="rule_title" value="${esc(d.rule_title)}"></label>
          <label><span>Legal Reference</span><input type="text" data-df="legal_reference" value="${esc(d.legal_reference)}" placeholder="e.g. CGST Act Sec 15(1)"></label>
          <label><span>Applies To</span><select data-df="applies_to">${renderSelectOpts(["BOTH", "OUTWARD", "INWARD"], d.applies_to)}</select></label>
          <label><span>Tax Effect</span><input type="text" data-df="tax_effect" value="${esc(d.tax_effect)}" placeholder="STANDARD / RCM / REVERSAL / NO_SUPPLY"></label>
          <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
          <label class="gst-xl-span2"><span>Description</span><input type="text" data-df="description" value="${esc(d.description)}"></label>
        </div>`;
      }
      if (tabKey === "eway_config") {
        return `<div class="gst-xl-form-grid">
          <label class="gst-xl-span2"><span>Config Name *</span><input type="text" data-df="config_name" value="${esc(d.config_name)}"></label>
          <label><span>Applicable?</span><select data-df="eway_applicable">${renderSelectOpts(["YES", "NO"], d.eway_applicable)}</select></label>
          <label><span>Threshold (₹)</span><input type="number" min="0" data-df="threshold_amount" value="${esc(d.threshold_amount)}"></label>
          <label><span>Supply Type</span><select data-df="supply_type">${renderSelectOpts(["OUTWARD", "INWARD"], d.supply_type)}</select></label>
          <label><span>Sub Supply Type</span><select data-df="sub_supply_type">${renderSelectOpts(en.ewaySubSupplyTypes, d.sub_supply_type)}</select></label>
          <label><span>Doc Type</span><select data-df="doc_type">${renderSelectOpts(en.ewayDocTypes, d.doc_type)}</select></label>
          <label><span>Exemption Reason</span><input type="text" data-df="exempt_reason" value="${esc(d.exempt_reason)}"></label>
          <label><span>Legal Reference</span><input type="text" data-df="legal_reference" value="${esc(d.legal_reference)}"></label>
          <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
        </div>`;
      }
      if (tabKey === "einvoice_config") {
        return `<div class="gst-xl-form-grid">
          <label class="gst-xl-span2"><span>Config Name *</span><input type="text" data-df="config_name" value="${esc(d.config_name)}"></label>
          <label><span>Applicable?</span><select data-df="einvoice_applicable">${renderSelectOpts(["YES", "NO"], d.einvoice_applicable)}</select></label>
          <label><span>IRP Supply Type</span><select data-df="supply_type">${renderSelectOpts(en.einvoiceSupplyTypes, d.supply_type)}</select></label>
          <label><span>IRP Doc Type</span><select data-df="doc_type">${renderSelectOpts(en.einvoiceDocTypes, d.doc_type)}</select></label>
          <label><span>Exemption Reason</span><input type="text" data-df="exemption_reason" value="${esc(d.exemption_reason)}"></label>
          <label><span>Turnover Note</span><input type="text" data-df="turnover_note" value="${esc(d.turnover_note)}"></label>
          <label><span>Legal Reference</span><input type="text" data-df="legal_reference" value="${esc(d.legal_reference)}"></label>
          <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
        </div>`;
      }
      if (tabKey === "hsn_sac_rates") {
        return `<div class="gst-xl-form-grid">
          <label><span>Nature *</span><select data-df="nature_of_supply">${renderSelectOpts(["GOODS", "SERVICES"], d.nature_of_supply)}</select></label>
          <label><span>HSN / SAC Code *</span><input type="text" data-df="hsn_sac_code" value="${esc(d.hsn_sac_code)}" placeholder="e.g. 996511"></label>
          <label class="gst-xl-span2"><span>Description *</span><input type="text" data-df="description" value="${esc(d.description)}"></label>
          <label><span>IGST %</span><input type="number" step="0.01" min="0" max="100" data-df="igst_rate" value="${esc(d.igst_rate)}"></label>
          <label><span>CGST % (Auto)</span><input type="number" data-df="cgst_rate" value="${esc(d.cgst_rate)}" readonly class="gst-xl-auto"></label>
          <label><span>SGST % (Auto)</span><input type="number" data-df="sgst_rate" value="${esc(d.sgst_rate)}" readonly class="gst-xl-auto"></label>
          <label><span>CESS %</span><input type="number" step="0.01" min="0" max="400" data-df="cess_rate" value="${esc(d.cess_rate)}"></label>
          <label><span>Notification No.</span><input type="text" data-df="notification_no" value="${esc(d.notification_no)}"></label>
          <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
        </div>`;
      }
      return `<div class="gst-xl-form-grid">
        <label><span>Source Tab *</span><select data-df="source_tab_key">${renderSelectOpts(["outward", "inward", "section_rules", "eway_config", "einvoice_config", "hsn_sac_rates", "voucher"], d.source_tab_key)}</select></label>
        <label><span>Source Record ID *</span><input type="text" data-df="source_record_id" value="${esc(d.source_record_id)}"></label>
        <label><span>Source Code</span><input type="text" data-df="source_code" value="${esc(d.source_code)}" placeholder="OG0001/IG0001"></label>
        <label><span>Override Field</span><input type="text" data-df="override_field" value="${esc(d.override_field)}"></label>
        <label><span>Previous Value</span><input type="text" data-df="previous_value" value="${esc(d.previous_value)}"></label>
        <label><span>New Override Value *</span><input type="text" data-df="override_value" value="${esc(d.override_value)}"></label>
        <label><span>Effective Date *</span><input type="date" data-df="effective_from" value="${esc(d.effective_from)}"></label>
        <label><span>Status</span><select data-df="status">${renderSelectOpts(en.overrideStatuses, d.status)}</select></label>
        <label class="gst-xl-span2"><span>Mandatory Audit Reason *</span><input type="text" data-df="reason" value="${esc(d.reason)}"></label>
      </div>`;
    }

    function renderReturnsPrep() {
      const rp = state.returnsPrep;
      if (!rp) {
        bodyEl.innerHTML = `<div class="gst-xl-empty">Loading separated Outward &amp; Inward return buckets…</div>`;
        return;
      }
      const outB = (rp.outward.buckets || []).map(b => `<tr><td><b>${esc(b.bucket)}</b></td><td class="gst-num">${b.goods}</td><td class="gst-num">${b.services}</td><td class="gst-num"><b>${b.count}</b></td></tr>`).join("") || `<tr><td colspan="4" class="gst-center">No active outward rules</td></tr>`;
      const inB = (rp.inward.buckets || []).map(b => `<tr><td><b>${esc(b.bucket)}</b></td><td class="gst-num">${b.goods}</td><td class="gst-num">${b.services}</td><td class="gst-num">${b.rcm}</td><td class="gst-num">${b.reversals}</td><td class="gst-num"><b>${b.count}</b></td></tr>`).join("") || `<tr><td colspan="6" class="gst-center">No active inward rules</td></tr>`;
      const outRows = (rp.outward.rows || []).map(r => `<tr><td class="gst-code">${esc(r.classification_code)}</td><td>${esc(r.nature_of_supply)}</td><td>${esc(r.classification_name)}</td><td>${esc(r.gstr3b_bucket)}</td><td>${esc(r.hsn_code || r.sac_code || "—")}</td><td class="gst-num">${Number(r.igst_rate)}%</td></tr>`).join("");
      const inRows = (rp.inward.rows || []).map(r => `<tr><td class="gst-code">${esc(r.classification_code)}</td><td>${esc(r.nature_of_supply)}</td><td>${esc(r.classification_name)}</td><td>${esc(r.gstr3b_bucket)}</td><td>${esc(r.rcm_applicable)}</td><td>${esc(r.itc_reversed_type)}</td><td class="gst-num">${Number(r.igst_rate)}%</td></tr>`).join("");
      bodyEl.innerHTML = `
        <div class="gst-xl-info"><strong>Strict Return Routing:</strong> Outward (GSTR-1 / Table 3.1) and Inward (ITC / RCM / Reversals Table 4) stay completely separated — exports never mix buckets.</div>
        <div class="gst-xl-ret-grid">
          <div class="gst-xl-card">
            <div class="gst-xl-card-h">
              <span>OUTWARD SUMMARY (GSTR-1 / 3.1)</span>
              <button type="button" class="gst-btn gst-btn-sm" data-ret-export="outward">↓ Export Outward</button>
            </div>
            <div class="gst-xl-kpis">
              <div><b>${rp.outward.total}</b><span>Total</span></div>
              <div><b>${rp.outward.goods}</b><span>Goods (OG)</span></div>
              <div><b>${rp.outward.services}</b><span>Services (OS)</span></div>
            </div>
            <table class="gst-xl-table">
              <thead><tr><th>GSTR-3B Bucket</th><th>Goods</th><th>Services</th><th>Total</th></tr></thead>
              <tbody>${outB}</tbody>
            </table>
            <div class="gst-xl-sublist">
              <table class="gst-xl-table">
                <thead><tr><th>ID</th><th>Nature</th><th>Classification</th><th>Bucket</th><th>HSN/SAC</th><th>IGST</th></tr></thead>
                <tbody>${outRows}</tbody>
              </table>
            </div>
          </div>

          <div class="gst-xl-card">
            <div class="gst-xl-card-h">
              <span>INWARD SUMMARY (ITC / RCM / REVERSALS)</span>
              <button type="button" class="gst-btn gst-btn-sm" data-ret-export="inward">↓ Export Inward</button>
            </div>
            <div class="gst-xl-kpis">
              <div><b>${rp.inward.total}</b><span>Total</span></div>
              <div><b>${rp.inward.rcm}</b><span>RCM</span></div>
              <div><b>${rp.inward.reversals}</b><span>Reversals</span></div>
            </div>
            <table class="gst-xl-table">
              <thead><tr><th>GSTR-3B Bucket</th><th>Goods</th><th>Services</th><th>RCM</th><th>Rev</th><th>Total</th></tr></thead>
              <tbody>${inB}</tbody>
            </table>
            <div class="gst-xl-sublist">
              <table class="gst-xl-table">
                <thead><tr><th>ID</th><th>Nature</th><th>Classification</th><th>Bucket</th><th>RCM</th><th>Rev</th><th>IGST</th></tr></thead>
                <tbody>${inRows}</tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="gst-xl-ret-forms">
          ${(rp.returnModules || []).map(m => `<div class="gst-xl-ret-tile"><b>${esc(m.label)}</b><span>Scope: ${esc(m.scope)}</span><em>${esc(m.status)}</em></div>`).join("")}
        </div>
      `;
    }

    function renderActiveTab() {
      renderNav();
      if (state.activeTab === "returns_prep") {
        renderReturnsPrep();
        return;
      }
      const def = (state.meta?.tabs || []).find(t => t.tab_key === state.activeTab);
      if (!def) return;
      const sl = getSlice(def.tab_key);
      syncDraftComputed(def.tab_key, sl.draft);

      const q = sl.search.trim().toLowerCase();
      const filtered = sl.rows.filter(r =>
        (!sl.natureFilter || r.nature_of_supply === sl.natureFilter) &&
        (!q || JSON.stringify(r).toLowerCase().includes(q))
      );
      const allChecked = filtered.length > 0 && filtered.every(r => sl.selectedIds.has(r.id));
      const hasNatureCol = def.columns.some(c => c.key === "nature_of_supply");

      const letterHeads = `<th class="gst-xl-rowhdr"></th><th class="gst-xl-rowhdr"></th>` +
        def.columns.map((_, i) => `<th class="gst-xl-colletter">${colLetter(i)}</th>`).join("") +
        `<th class="gst-xl-colletter">META</th><th class="gst-xl-colletter">ACTION</th>`;

      const colHeads = `<th class="gst-xl-chk"><input type="checkbox" data-xl-selall ${allChecked ? "checked" : ""}></th><th class="gst-xl-rownum">#</th>` +
        def.columns.map(c => `<th>${esc(c.header)}</th>`).join("") +
        `<th>Type / Ver</th><th>Actions</th>`;

      const bodyRows = filtered.map((r, idx) => {
        const isPreset = Boolean(r.is_system_preset);
        const cells = def.columns.map(c => {
          let v = r[c.key];
          if (c.date) v = fmtDate(v);
          if (c.numeric) v = Number(v || 0);
          return `<td class="${c.numeric ? "gst-num" : ""}${c.readOnly ? " gst-code" : ""}">${esc(v === "" || v === null || v === undefined ? "—" : v)}</td>`;
        }).join("");
        const actions = def.tab_key === "overrides"
          ? `<span class="gst-xl-muted">Audit Locked</span>`
          : `<div class="gst-xl-acts">
              ${isPreset ? "" : `<button type="button" class="gst-btn gst-btn-sm" data-row-edit="${r.id}">Edit</button>`}
              <button type="button" class="gst-btn gst-btn-sm" data-row-clone="${r.id}" title="Clone into editable copy">Clone</button>
              <button type="button" class="gst-btn gst-btn-sm" data-row-ovr="${r.id}" title="Create override without modifying source">Override</button>
            </div>`;
        return `<tr class="${isPreset ? "gst-xl-preset-row" : ""}">
          <td class="gst-xl-chk"><input type="checkbox" data-xl-chk="${r.id}" ${sl.selectedIds.has(r.id) ? "checked" : ""}></td>
          <td class="gst-xl-rownum">${idx + 1}</td>
          ${cells}
          <td class="gst-xl-meta">${isPreset ? `<span class="gst-xl-lock">🔒 PRESET</span>` : `<span class="gst-xl-user">CUSTOM</span>`} <small>v${r.version || 1}</small></td>
          <td>${actions}</td>
        </tr>`;
      }).join("") || `<tr><td colspan="${def.columns.length + 4}" class="gst-xl-empty">No records in ${esc(def.label)} tab. Click "+ Add Row" or import an Excel sheet.</td></tr>`;

      bodyEl.innerHTML = `
        <div class="gst-xl-info">
          <strong>${esc(def.label)}</strong> · Table: <code>${esc(def.table)}</code> · Return Bucket: <b>${esc(def.returnBucket)}</b>
          <span>${esc(def.description)}</span>
        </div>

        <div class="gst-metrics gst-xl-metrics">
          <div><b>${sl.counts.total}</b><span>Total Rows</span></div>
          <div><b>${sl.counts.presets}</b><span>System Presets (Read-Only)</span></div>
          <div><b>${sl.counts.custom}</b><span>Custom Records</span></div>
          <div><b>${sl.selectedIds.size}</b><span>Selected</span></div>
        </div>

        <div class="gst-xl-toolbar">
          <div class="gst-xl-tl">
            <button type="button" class="gst-btn gst-btn-primary" data-act="toggle-form">${sl.showForm ? "− Hide Entry Row" : "＋ Add New Row"}</button>
            <input type="search" class="gst-xl-search" data-xl-search value="${esc(sl.search)}" placeholder="Filter ${esc(def.label)}…">
            ${hasNatureCol ? `<select class="gst-xl-filter" data-xl-nat><option value="">All Goods/Services</option><option value="GOODS"${sl.natureFilter === "GOODS" ? " selected" : ""}>GOODS</option><option value="SERVICES"${sl.natureFilter === "SERVICES" ? " selected" : ""}>SERVICES</option></select>` : ""}
          </div>
          <div class="gst-xl-tr">
            <button type="button" class="gst-btn" data-act="template">↓ Template</button>
            <button type="button" class="gst-btn" data-act="import">↑ Import Excel</button>
            <button type="button" class="gst-btn" data-act="export">↓ Export Excel</button>
            ${def.tab_key !== "overrides" ? `<button type="button" class="gst-btn gst-btn-danger" data-act="bulk-delete" ${sl.selectedIds.size ? "" : "disabled"}>Delete Selected (${sl.selectedIds.size})</button>` : ""}
          </div>
        </div>

        ${sl.showForm ? `
          <div class="gst-xl-form">
            <div class="gst-xl-form-head">
              <b>${sl.editingId ? `Editing Record #${sl.editingId} (v${sl.editingVersion})` : `New Row · ${esc(def.label)}`}</b>
              <div style="display:flex;gap:8px;">
                <button type="button" class="gst-btn gst-btn-sm" data-act="clear-form">Clear</button>
                <button type="button" class="gst-btn gst-btn-sm" data-act="close-form">Close</button>
                <button type="button" class="gst-btn gst-btn-success gst-btn-sm" data-act="save-form">${sl.editingId ? "Update Row" : "Save Row"}</button>
              </div>
            </div>
            ${renderFormFields(def.tab_key, sl.draft)}
          </div>
        ` : ""}

        <div class="gst-xl-gridwrap">
          <table class="gst-xl-table">
            <thead>
              <tr class="gst-xl-letters">${letterHeads}</tr>
              <tr>${colHeads}</tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
      `;
    }

    async function loadTab(tabKey, silent = false) {
      if (tabKey === "returns_prep") {
        if (!silent) setStatus("Loading separated Outward & Inward return summaries…");
        const data = await apiJson(`${TABS_API}/returns-prep`);
        state.returnsPrep = data;
        if (!silent) setStatus("Return summaries loaded (Outward & Inward strictly separated).", "success");
        renderActiveTab();
        return;
      }
      const sl = getSlice(tabKey);
      sl.loading = true;
      if (!silent) setStatus(`Loading ${tabKey} tab…`);
      try {
        const data = await apiJson(`${TABS_API}/${tabKey}`);
        sl.rows = data.rows || [];
        sl.counts = data.counts || { total: sl.rows.length, presets: 0, custom: 0, active: 0 };
        sl.loaded = true;
        sl.selectedIds = new Set([...sl.selectedIds].filter(x => sl.rows.some(r => r.id === x)));
        if (!silent) setStatus(`${data.label}: ${sl.counts.total} rows (${sl.counts.presets} read-only presets, ${sl.counts.custom} custom).`, "success");
      } finally {
        sl.loading = false;
      }
      renderActiveTab();
    }

    async function init() {
      try {
        state.meta = await apiJson(`${TABS_API}/meta`);
        await loadTab(state.activeTab);
      } catch (e) {
        setStatus(e.message, "error");
      }
    }

    root.addEventListener("click", async ev => {
      const tabBtn = ev.target.closest("[data-tab-key]");
      if (tabBtn) {
        state.activeTab = tabBtn.dataset.tabKey;
        try { await loadTab(state.activeTab); } catch (e) { setStatus(e.message, "error"); }
        return;
      }
      const actBtn = ev.target.closest("[data-act]");
      if (actBtn) {
        const act = actBtn.dataset.act;
        if (act === "legacy-view") { if (typeof onSwitchLegacy === "function") onSwitchLegacy(); return; }
        if (act === "refresh") { await window.runWithButtonRefresh(actBtn, async () => { try { await loadTab(state.activeTab); } catch (e) { setStatus(e.message, "error"); throw e; } }); return; }
        const tabKey = state.activeTab;
        const sl = getSlice(tabKey);
        if (act === "toggle-form") { sl.showForm = !sl.showForm; renderActiveTab(); return; }
        if (act === "close-form") { sl.showForm = false; sl.editingId = null; sl.editingVersion = null; renderActiveTab(); return; }
        if (act === "clear-form") { sl.draft = emptyDraft(tabKey); sl.editingId = null; sl.editingVersion = null; renderActiveTab(); return; }
        if (act === "save-form") {
          actBtn.disabled = true;
          try {
            syncDraftComputed(tabKey, sl.draft);
            if (sl.editingId) {
              const res = await apiJson(`${TABS_API}/${tabKey}/${sl.editingId}`, { ...sl.draft, version: sl.editingVersion }, "PATCH");
              setStatus(res.message || "Updated.", "success");
            } else {
              const res = await apiJson(`${TABS_API}/${tabKey}`, sl.draft, "POST");
              setStatus(res.message || "Saved.", "success");
            }
            sl.draft = emptyDraft(tabKey);
            sl.editingId = null;
            sl.editingVersion = null;
            sl.showForm = false;
            await loadTab(tabKey, true);
          } catch (e) {
            setStatus(e.message, "error");
          } finally {
            actBtn.disabled = false;
          }
          return;
        }
        if (act === "template") {
          try { await downloadBlob(`${TABS_API}/${tabKey}/template.xlsx`, undefined, `${tabKey}-template.xlsx`); setStatus(`Downloaded ${tabKey} template.`, "success"); }
          catch (e) { setStatus(e.message, "error"); }
          return;
        }
        if (act === "export") {
          try {
            const ids = [...sl.selectedIds];
            await downloadBlob(`${TABS_API}/${tabKey}/export.xlsx`, ids.length ? { ids } : {}, `${tabKey}-export.xlsx`);
            setStatus(`Exported ${ids.length ? `${ids.length} selected` : "all"} ${tabKey} rows.`, "success");
          } catch (e) { setStatus(e.message, "error"); }
          return;
        }
        if (act === "import") { fileInput.value = ""; fileInput.click(); return; }
        if (act === "bulk-delete") {
          const ids = [...sl.selectedIds];
          if (!ids.length) return;
          actBtn.disabled = true;
          try {
            const res = await apiJson(`${TABS_API}/${tabKey}/bulk-delete`, { ids }, "POST");
            setStatus(res.message, res.protected?.length ? "warn" : "success");
            sl.selectedIds.clear();
            await loadTab(tabKey, true);
          } catch (e) {
            setStatus(e.message, "error");
          } finally {
            actBtn.disabled = sl.selectedIds.size === 0;
          }
          return;
        }
      }

      const retExp = ev.target.closest("[data-ret-export]");
      if (retExp) {
        const key = retExp.dataset.retExport;
        try { await downloadBlob(`${TABS_API}/${key}/export.xlsx`, {}, `${key}-return-bucket.xlsx`); setStatus(`Exported isolated ${key.toUpperCase()} bucket.`, "success"); }
        catch (e) { setStatus(e.message, "error"); }
        return;
      }

      const editBtn = ev.target.closest("[data-row-edit]");
      if (editBtn) {
        const sl = getSlice(state.activeTab);
        const rec = sl.rows.find(r => r.id === Number(editBtn.dataset.rowEdit));
        if (!rec) return;
        sl.draft = { ...emptyDraft(state.activeTab), ...rec, effective_from: fmtDate(rec.effective_from) };
        sl.editingId = rec.id;
        sl.editingVersion = rec.version || 1;
        sl.showForm = true;
        renderActiveTab();
        return;
      }

      const cloneBtn = ev.target.closest("[data-row-clone]");
      if (cloneBtn) {
        cloneBtn.disabled = true;
        try {
          const res = await apiJson(`${TABS_API}/${state.activeTab}/${cloneBtn.dataset.rowClone}/clone`, {}, "POST");
          setStatus(res.message || "Cloned into editable copy.", "success");
          await loadTab(state.activeTab, true);
        } catch (e) { setStatus(e.message, "error"); }
        return;
      }

      const ovrBtn = ev.target.closest("[data-row-ovr]");
      if (ovrBtn) {
        const def = (state.meta?.tabs || []).find(t => t.tab_key === state.activeTab);
        const sl = getSlice(state.activeTab);
        const rec = sl.rows.find(r => r.id === Number(ovrBtn.dataset.rowOvr));
        if (!rec || !def) return;
        ovrTarget = { tabKey: state.activeTab, rec, code: rec[def.codeField] };
        root.querySelector("[data-ovr-meta]").textContent = `Source: ${def.label} · ${ovrTarget.code} (ID #${rec.id}) — Original record & preset remain untouched.`;
        root.querySelector("[data-ovr-in='previous_value']").value = rec.igst_rate !== undefined ? `IGST ${rec.igst_rate}%` : (rec.status || "ACTIVE");
        root.querySelector("[data-ovr-in='override_value']").value = "";
        root.querySelector("[data-ovr-in='reason']").value = "";
        ovrModal.hidden = false;
        return;
      }

      if (ev.target.closest("[data-ovr-close]")) { ovrModal.hidden = true; ovrTarget = null; return; }
      if (ev.target.closest("[data-ovr-save]") && ovrTarget) {
        const saveBtn = ev.target.closest("[data-ovr-save]");
        saveBtn.disabled = true;
        try {
          const payload = {
            source_tab_key: ovrTarget.tabKey,
            source_record_id: String(ovrTarget.rec.id),
            source_code: ovrTarget.code,
            override_field: root.querySelector("[data-ovr-in='override_field']").value,
            previous_value: root.querySelector("[data-ovr-in='previous_value']").value,
            override_value: root.querySelector("[data-ovr-in='override_value']").value,
            reason: root.querySelector("[data-ovr-in='reason']").value,
            effective_from: root.querySelector("[data-ovr-in='effective_from']").value,
            status: "PENDING",
            before_snapshot: ovrTarget.rec
          };
          const res = await apiJson(`${TABS_API}/overrides`, payload, "POST");
          ovrModal.hidden = true;
          ovrTarget = null;
          setStatus(res.message || "Override logged (source untouched).", "success");
          if (state.tabs.overrides) state.tabs.overrides.loaded = false;
        } catch (e) { setStatus(e.message, "error"); }
        finally { saveBtn.disabled = false; }
      }
    });

    root.addEventListener("input", ev => {
      if (ev.target.matches("[data-xl-search]")) {
        const sl = getSlice(state.activeTab);
        sl.search = ev.target.value;
        const pos = ev.target.selectionStart;
        renderActiveTab();
        const inp = bodyEl.querySelector("[data-xl-search]");
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
        return;
      }
      if (ev.target.matches("[data-df]")) {
        const sl = getSlice(state.activeTab);
        const key = ev.target.dataset.df;
        sl.draft[key] = ev.target.value;
        if (key === "igst_rate") {
          syncDraftComputed(state.activeTab, sl.draft);
          const cg = bodyEl.querySelector("[data-df='cgst_rate']");
          const sg = bodyEl.querySelector("[data-df='sgst_rate']");
          if (cg) cg.value = sl.draft.cgst_rate;
          if (sg) sg.value = sl.draft.sgst_rate;
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-xl-nat]")) {
        getSlice(state.activeTab).natureFilter = ev.target.value;
        renderActiveTab();
        return;
      }
      if (ev.target.matches("[data-xl-selall]")) {
        const sl = getSlice(state.activeTab);
        const checked = ev.target.checked;
        const q = sl.search.trim().toLowerCase();
        sl.rows.filter(r => (!sl.natureFilter || r.nature_of_supply === sl.natureFilter) && (!q || JSON.stringify(r).toLowerCase().includes(q)))
          .forEach(r => { if (checked) sl.selectedIds.add(r.id); else sl.selectedIds.delete(r.id); });
        renderActiveTab();
        return;
      }
      if (ev.target.matches("[data-xl-chk]")) {
        const sl = getSlice(state.activeTab);
        const idNum = Number(ev.target.dataset.xlChk);
        if (ev.target.checked) sl.selectedIds.add(idNum); else sl.selectedIds.delete(idNum);
        renderActiveTab();
        return;
      }
      if (ev.target.matches("[data-df]")) {
        const sl = getSlice(state.activeTab);
        sl.draft[ev.target.dataset.df] = ev.target.value;
        syncDraftComputed(state.activeTab, sl.draft);
        renderActiveTab();
      }
    });

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file || state.activeTab === "returns_prep") return;
      try {
        setStatus(`Importing ${file.name} into ${state.activeTab} tab…`);
        const base64 = await fileToBase64(file);
        const res = await apiJson(`${TABS_API}/${state.activeTab}/import.xlsx`, { mode: "commit", base64 }, "POST");
        setStatus(res.message + (res.invalidRows?.length ? ` (${res.invalidRows.length} invalid row(s) skipped)` : ""), res.invalidRows?.length ? "warn" : "success");
        await loadTab(state.activeTab, true);
      } catch (e) {
        setStatus(e.message, "error");
      }
    });

    init();
  }

  window.erpGstTabsUI = { render: renderGstTabsWorkspace };
})();
