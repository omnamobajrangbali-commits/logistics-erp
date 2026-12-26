"use strict";
(() => {
  const API = "/api/tax-compliance";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = d => d ? String(d).slice(0, 10) : "";
  const fmtMoney = n => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtRate = n => {
    const x = Number(n || 0);
    return Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100);
  };
  const httpFetch = (p, o) => (window.erpPreviewDemo?.fetch || window.fetch)(p, o);

  const TAXABILITY_OPTIONS = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST", "NEITHER_SUPPLY"];
  const SOURCE_OPTIONS = ["ACT", "SECTION", "NOTIFICATION", "CIRCULAR", "RULE"];

  const FOLDERS = [
    { key: "gst", title: "GST Classification", sub: "GST Rate Classification (Excel)", ready: true, tone: "#0f766e", badge: "ACTIVE" },
    { key: "income_tax", title: "Income Tax Classification", sub: "TDS & TCS Master (TAX-01)", ready: true, tone: "#1d4ed8", badge: "ACTIVE" },
    { key: "com_act", title: "Com Act Classification", sub: "Companies Act — Form Pending", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "ptax", title: "PTAX Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "epfo", title: "EPFO Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "esic", title: "ESIC Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" }
  ];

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
    return list.map(x => `<option value="${esc(x)}"${String(cur ?? "") === String(x) ? " selected" : ""}>${esc(x)}</option>`).join("");
  }

  function datalistHtml(id, items) {
    return `<datalist id="${esc(id)}">${(items || []).map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>`;
  }

  function emptyDraft() {
    return {
      supply_type: "SERVICES",
      internal_code: "",
      classification_name: "",
      tax_type: "",
      hsn_sac_code: "",
      description: "",
      taxability_status: "TAXABLE",
      effective_from: todayIso(),
      igst_rate: "18",
      cgst_rate: "9",
      sgst_rate: "9",
      cess_rate: "0",
      evidence_source_type: "NOTIFICATION",
      evidence_ref_no: "",
      evidence_date: "",
      evidence_summary: ""
    };
  }

  function syncRateMath(d) {
    if (d.taxability_status !== "TAXABLE") {
      d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
      return;
    }
    const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
    const half = Math.round((ig / 2) * 100) / 100;
    d.cgst_rate = String(half);
    d.sgst_rate = String(half);
  }

  // =========================================================================
  // SIMPLE EXCEL-STYLE GST RATE CLASSIFICATION SHEET
  // =========================================================================
  function renderGstRateSheet(host, opts = {}) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }

    const uid = "gstr_" + Math.random().toString(36).slice(2, 8);
    const state = {
      rows: [],
      counts: { total: 0, active: 0, presets: 0, custom: 0 },
      suggestions: { mappingCodes: [], classificationNames: [], taxTypes: [], hsnCodes: [], descriptions: [], sourceRefs: [] },
      selected: new Set(),
      editingId: null,
      editingCode: "",
      draft: emptyDraft(),
      search: "",
      supplyFilter: "",
      statusFilter: "",
      hsnResults: [],
      hsnOpen: false,
      lookupHsn: "",
      lookupDate: todayIso(),
      lookupResult: null,
      pendingImport: null,
      confirmDelete: false
    };

    const COLS = [
      "ID", "Supply Type", "Mapping Code", "Classification Name", "Tax Type",
      "HSN / SAC", "Description", "Taxability", "Applicable From",
      "IGST %", "CGST %", "SGST %", "CESS %", "Source", "Source Ref", "Status", "Actions"
    ];

    host.innerHTML = `
      <section class="gst-shell gst-xl-shell" data-grs-root>
        ${opts.embedded ? "" : `
        <header class="gst-header gst-xl-header">
          <div>
            <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION · GST CLASSIFICATION</div>
            <h2>GST Rate Classification <small>EXCEL SHEET</small></h2>
            <p>FY ${esc(fy())} · Simple Excel layout · HSN/SAC lookup · Date-effective rate history (active until next effective date)</p>
          </div>
          <div class="gst-header-actions">
            ${opts.onBack ? `<button type="button" class="gst-btn" data-grs-back>← All Folders</button>` : ""}
            <button type="button" class="gst-btn" data-grs-refresh>↻ Refresh</button>
          </div>
        </header>`}

        <div class="gst-status" data-grs-status></div>

        <div class="gst-xl-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:10px;">
          <!-- COMPACT EXCEL ENTRY BAR (exact screenshot field order 1st -> 7th -> Rate -> Source) -->
          <div style="border:1px solid #cbd5e1;background:#f8fafc;border-radius:4px;padding:10px 12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:12px;color:#0f2942;letter-spacing:0.03em;" data-grs-form-title>
                NEW GST RATE ROW (1. Supply → 2. Mapping → 3. Classification → 4. Tax Type → 5. HSN/SAC → 6. Description → 7. Taxability &amp; Source)
              </strong>
              <div style="display:flex;gap:6px;align-items:center;">
                <button type="button" class="gst-btn" data-grs-clear style="padding:4px 10px;font-size:11.5px;">Clear</button>
                <button type="button" class="gst-btn gst-btn-primary" data-grs-save style="padding:4px 14px;font-size:11.5px;">+ Save Row</button>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px 8px;font-size:11.5px;">
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">1. Type of Supply *</span>
                <select data-f="supply_type" class="gst-xl-filter" style="width:100%;padding:5px 6px;font-size:12px;"></select>
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">2. Mapping Code</span>
                <input type="text" data-f="internal_code" list="${uid}_mc" placeholder="Search / Add code" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;grid-column:span 2;">
                <span style="font-weight:700;color:#334155;">3. Classification Name *</span>
                <input type="text" data-f="classification_name" list="${uid}_cn" placeholder="Search previous or add new…" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;grid-column:span 2;">
                <span style="font-weight:700;color:#334155;">4. Tax Type *</span>
                <input type="text" data-f="tax_type" list="${uid}_tt" placeholder="e.g. GTA Freight / Spare Parts / Fuel…" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>

              <div style="display:flex;flex-direction:column;gap:2px;position:relative;">
                <label style="font-weight:700;color:#334155;">5. HSN / SAC Code</label>
                <input type="text" data-f="hsn_sac_code" placeholder="Search HSN/SAC…" autocomplete="off" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
                <div data-grs-hsn-dd hidden style="position:absolute;top:100%;left:0;z-index:50;width:440px;max-height:240px;overflow:auto;background:#fff;border:1px solid #94a3b8;box-shadow:0 8px 24px rgba(15,23,42,.15);border-radius:3px;"></div>
              </div>
              <label style="display:flex;flex-direction:column;gap:2px;grid-column:span 3;">
                <span style="font-weight:700;color:#334155;">6. Description of Goods / Services <small style="font-weight:400;color:#64748b;">(auto from HSN/SAC lookup or add new)</small></span>
                <input type="text" data-f="description" list="${uid}_ds" placeholder="Search or enter description…" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#0f2942;">7. Taxable? (Status) *</span>
                <select data-f="taxability_status" class="gst-xl-filter" style="width:100%;padding:5px 6px;font-size:12px;"></select>
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#0f2942;">Applicable From *</span>
                <input type="date" data-f="effective_from" class="gst-xl-search" style="width:100%;padding:4px 6px;font-size:12px;">
              </label>

              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">IGST %</span>
                <input type="number" step="0.01" min="0" max="100" data-f="igst_rate" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#64748b;">CGST % (Auto)</span>
                <input type="text" data-f="cgst_rate" readonly class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;background:#e2e8f0;color:#334155;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#64748b;">SGST % (Auto)</span>
                <input type="text" data-f="sgst_rate" readonly class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;background:#e2e8f0;color:#334155;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">Tax % Source *</span>
                <select data-f="evidence_source_type" class="gst-xl-filter" style="width:100%;padding:5px 6px;font-size:12px;"></select>
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">Source Ref No.</span>
                <input type="text" data-f="evidence_ref_no" list="${uid}_sr" placeholder="e.g. 11/2017-CT(R)" class="gst-xl-search" style="width:100%;padding:5px 7px;font-size:12px;">
              </label>
              <label style="display:flex;flex-direction:column;gap:2px;">
                <span style="font-weight:700;color:#334155;">CESS % / Source Date</span>
                <div style="display:grid;grid-template-columns:64px 1fr;gap:4px;">
                  <input type="number" step="0.01" min="0" max="400" data-f="cess_rate" title="CESS %" class="gst-xl-search" style="width:100%;padding:5px 5px;font-size:12px;">
                  <input type="date" data-f="evidence_date" title="Source Date" class="gst-xl-search" style="width:100%;padding:4px 4px;font-size:11px;">
                </div>
              </label>
            </div>
            <div data-grs-datalists></div>
          </div>

          <!-- EXCEL TOOLBAR + RATE LOOKUP STRIP -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid #cbd5e1;background:#fff;border-radius:4px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <input type="search" data-grs-search placeholder="Filter rows, HSN, tax type, ref…" class="gst-xl-search" style="width:210px;padding:4px 8px;font-size:12px;">
              <select data-grs-supply-flt class="gst-xl-filter" style="padding:4px 6px;font-size:11.5px;">
                <option value="">All Supply</option>
                <option value="SERVICES">SERVICES</option>
                <option value="GOODS">GOODS</option>
              </select>
              <select data-grs-status-flt class="gst-xl-filter" style="padding:4px 6px;font-size:11.5px;">
                <option value="">All Rate Dates</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="UPCOMING">UPCOMING</option>
                <option value="HISTORY">HISTORY</option>
              </select>
              <span style="font-size:11px;color:#475569;padding-left:6px;border-left:1px solid #cbd5e1;">
                <b data-grs-count="total">0</b> rows · <b data-grs-count="active" style="color:#146c43;">0</b> active
              </span>
            </div>

            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <input type="text" data-grs-lk-hsn placeholder="Check HSN rate…" class="gst-xl-search" style="width:120px;padding:4px 6px;font-size:11.5px;">
              <input type="date" data-grs-lk-date value="${esc(todayIso())}" class="gst-xl-search" style="padding:3px 5px;font-size:11px;">
              <button type="button" class="gst-btn" data-grs-lk-btn style="padding:4px 8px;font-size:11px;">Check Rate</button>
              <span style="width:1px;height:18px;background:#cbd5e1;"></span>
              <button type="button" class="gst-btn" data-grs-tpl style="padding:4px 8px;font-size:11px;">↓ Template</button>
              <label class="gst-btn" style="padding:4px 8px;font-size:11px;cursor:pointer;margin:0;">
                ↑ Import Excel
                <input type="file" data-grs-file accept=".xlsx" hidden>
              </label>
              <button type="button" class="gst-btn" data-grs-exp style="padding:4px 8px;font-size:11px;">↓ Export</button>
              <button type="button" class="gst-btn" data-grs-del style="padding:4px 8px;font-size:11px;color:#b42318;border-color:#fca5a5;">Delete (<span data-grs-sel-count>0</span>)</button>
            </div>
          </div>

          <div data-grs-lookup-out hidden style="font-size:12px;padding:6px 10px;background:#ecfdf3;border:1px solid #86efac;color:#14532d;border-radius:3px;"></div>

          <!-- IMPORT PREVIEW STRIP -->
          <div data-grs-imp-box hidden style="border:1px solid #1d4ed8;background:#eff6ff;border-radius:4px;padding:10px 12px;font-size:12px;"></div>

          <!-- INLINE BULK DELETE CONFIRM -->
          <div data-grs-del-box hidden style="border:1px solid #fca5a5;background:#fef2f2;border-radius:4px;padding:8px 12px;font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;"></div>

          <!-- SIMPLE EXCEL GRID -->
          <div class="gst-xl-gridwrap" style="border:1px solid #cbd5e1;border-radius:3px;overflow:auto;max-height:520px;background:#fff;">
            <table class="gst-xl-table" style="width:100%;border-collapse:collapse;font-size:11.5px;">
              <thead>
                <tr style="background:#e2e8f0;color:#475569;font-size:10px;">
                  <th style="width:32px;text-align:center;border:1px solid #cbd5e1;"></th>
                  <th style="width:34px;text-align:center;border:1px solid #cbd5e1;">#</th>
                  ${COLS.map((_, i) => `<th style="text-align:center;border:1px solid #cbd5e1;padding:2px 4px;font-weight:700;">${colLetter(i)}</th>`).join("")}
                </tr>
                <tr style="background:#dcebfa;color:#0f2942;">
                  <th style="border:1px solid #cbd5e1;text-align:center;"><input type="checkbox" data-grs-all aria-label="Select all"></th>
                  <th style="border:1px solid #cbd5e1;text-align:center;">Row</th>
                  ${COLS.map(c => `<th style="border:1px solid #cbd5e1;padding:5px 7px;white-space:nowrap;text-align:${c.includes("%") ? "right" : "left"};">${esc(c)}</th>`).join("")}
                </tr>
              </thead>
              <tbody data-grs-tbody></tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-grs-root]");
    const stEl = root.querySelector("[data-grs-status]");
    const setSt = (m, k = "") => { stEl.textContent = m; stEl.className = "gst-status" + (k ? ` ${k}` : ""); };
    const hsnDd = root.querySelector("[data-grs-hsn-dd]");
    const delBox = root.querySelector("[data-grs-del-box]");
    const impBox = root.querySelector("[data-grs-imp-box]");
    const lkOut = root.querySelector("[data-grs-lookup-out]");

    function paintDatalists() {
      const s = state.suggestions;
      root.querySelector("[data-grs-datalists]").innerHTML =
        datalistHtml(`${uid}_mc`, s.mappingCodes) +
        datalistHtml(`${uid}_cn`, s.classificationNames) +
        datalistHtml(`${uid}_tt`, s.taxTypes) +
        datalistHtml(`${uid}_ds`, s.descriptions) +
        datalistHtml(`${uid}_sr`, s.sourceRefs);
    }

    function paintForm() {
      const d = state.draft;
      syncRateMath(d);
      const supplySel = root.querySelector('[data-f="supply_type"]');
      supplySel.innerHTML = optsHtml(["SERVICES", "GOODS"], d.supply_type);
      const taxSel = root.querySelector('[data-f="taxability_status"]');
      taxSel.innerHTML = optsHtml(TAXABILITY_OPTIONS, d.taxability_status);
      const srcSel = root.querySelector('[data-f="evidence_source_type"]');
      srcSel.innerHTML = optsHtml(SOURCE_OPTIONS, d.evidence_source_type);

      ["internal_code", "classification_name", "tax_type", "hsn_sac_code", "description", "effective_from", "igst_rate", "cgst_rate", "sgst_rate", "cess_rate", "evidence_ref_no", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (el && el.value !== String(d[k] ?? "")) el.value = String(d[k] ?? "");
      });

      const isTaxable = d.taxability_status === "TAXABLE";
      const igEl = root.querySelector('[data-f="igst_rate"]');
      const cessEl = root.querySelector('[data-f="cess_rate"]');
      igEl.disabled = !isTaxable;
      cessEl.disabled = !isTaxable;
      igEl.style.background = isTaxable ? "#fff" : "#e2e8f0";
      cessEl.style.background = isTaxable ? "#fff" : "#e2e8f0";

      const titleEl = root.querySelector("[data-grs-form-title]");
      const saveBtn = root.querySelector("[data-grs-save]");
      if (state.editingId) {
        titleEl.textContent = `EDITING ${state.editingCode} — change fields & click Update Row`;
        saveBtn.textContent = "Update Row";
      } else {
        titleEl.textContent = "NEW GST RATE ROW (1. Supply → 2. Mapping → 3. Classification → 4. Tax Type → 5. HSN/SAC → 6. Description → 7. Taxability & Source)";
        saveBtn.textContent = "+ Save Row";
      }
    }

    function filteredRows() {
      const q = state.search.trim().toLowerCase();
      return state.rows.filter(r => {
        if (state.supplyFilter && r.supply_type !== state.supplyFilter) return false;
        if (state.statusFilter && r.rate_status !== state.statusFilter) return false;
        if (!q) return true;
        return [r.record_code, r.supply_type, r.internal_code, r.classification_name, r.tax_type, r.hsn_sac_code, r.description, r.taxability_status, r.evidence_source_type, r.evidence_ref_no].some(v => String(v || "").toLowerCase().includes(q));
      });
    }

    function paintGrid() {
      const rows = filteredRows();
      root.querySelector("[data-grs-count='total']").textContent = state.counts.total;
      root.querySelector("[data-grs-count='active']").textContent = state.counts.active;
      root.querySelector("[data-grs-sel-count]").textContent = state.selected.size;

      const allBox = root.querySelector("[data-grs-all]");
      allBox.checked = rows.length > 0 && rows.every(r => state.selected.has(r.id));

      const statusBadge = st => {
        if (st === "ACTIVE") return `<span style="background:#dcfce7;color:#14532d;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">ACTIVE</span>`;
        if (st === "UPCOMING") return `<span style="background:#dbeafe;color:#1e3a8a;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">UPCOMING</span>`;
        return `<span style="background:#f1f5f9;color:#475569;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">HISTORY</span>`;
      };

      const taxBadge = t => {
        const bg = t === "TAXABLE" ? "#e0f2fe" : (t === "EXEMPT" || t === "NIL_RATED") ? "#fef9c3" : "#fee2e2";
        const fg = t === "TAXABLE" ? "#075985" : (t === "EXEMPT" || t === "NIL_RATED") ? "#854d0e" : "#991b1b";
        return `<span style="background:${bg};color:${fg};padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">${esc(t)}</span>`;
      };

      root.querySelector("[data-grs-tbody]").innerHTML = rows.map((r, i) => `
        <tr style="border-bottom:1px solid #e2e8f0;${r.rate_status === "HISTORY" ? "opacity:.72;background:#f8fafc;" : ""}${state.selected.has(r.id) ? "background:#eff6ff;" : ""}">
          <td style="border:1px solid #e2e8f0;text-align:center;"><input type="checkbox" data-grs-chk="${r.id}"${state.selected.has(r.id) ? " checked" : ""}></td>
          <td style="border:1px solid #e2e8f0;text-align:center;color:#64748b;background:#f8fafc;">${i + 1}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;font-weight:700;">${esc(r.record_code)}${r.is_system_preset ? ` <small title="Read-only preset" style="color:#64748b;">LOCK</small>` : ""}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.supply_type)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;">${esc(r.internal_code || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;font-weight:600;color:#0f172a;min-width:170px;">${esc(r.classification_name)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.tax_type)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;font-weight:700;">${esc(r.hsn_sac_code || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(r.description)}">${esc(r.description || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${taxBadge(r.taxability_status)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;">${esc(fmtDate(r.effective_from))}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;">${fmtRate(r.igst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.cgst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.sgst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.cess_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.evidence_source_type)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;" title="${esc(r.evidence_ref_no)}">${esc(r.evidence_ref_no || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:center;">${statusBadge(r.rate_status)}</td>
          <td style="border:1px solid #e2e8f0;padding:3px 6px;white-space:nowrap;">
            ${r.is_system_preset
              ? `<button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-clone="${r.id}">Clone</button>`
              : `<button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-edit="${r.id}">Edit</button>`}
            <button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-revise="${r.id}" title="Add new effective-date rate for this HSN/SAC">+ Date</button>
          </td>
        </tr>
      `).join("") || `<tr><td colspan="${COLS.length + 2}" style="padding:24px;text-align:center;color:#64748b;">No rows found. Use the Excel entry bar above or Import Excel.</td></tr>`;
    }

    function paintHsnDropdown() {
      if (!state.hsnOpen || !state.hsnResults.length) { hsnDd.hidden = true; return; }
      hsnDd.hidden = false;
      hsnDd.innerHTML = state.hsnResults.map((it, idx) => `
        <button type="button" data-hsn-pick="${idx}" style="display:block;width:100%;text-align:left;padding:6px 9px;border:none;border-bottom:1px solid #e2e8f0;background:#fff;cursor:pointer;font-size:11.5px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <strong style="font-family:monospace;color:#0f2942;">${esc(it.code)}</strong>
            <span style="font-size:10px;color:#475569;">${esc(it.type)} · ${it.source === "COMPANY_SAVED" ? "SAVED" : "CBIC"} · ${fmtRate(it.defaultRate)}%</span>
          </div>
          <div style="color:#334155;margin-top:2px;">${esc(it.description)}</div>
        </button>
      `).join("");
    }

    function paintImportBox() {
      if (!state.pendingImport) { impBox.hidden = true; return; }
      const { preview } = state.pendingImport;
      impBox.hidden = false;
      impBox.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>Excel Preview: ${preview.summary.valid} valid row(s), ${preview.summary.invalid} invalid row(s)</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="gst-btn" data-grs-imp-cancel style="padding:3px 10px;font-size:11.5px;">Cancel</button>
            ${preview.summary.valid > 0 ? `<button type="button" class="gst-btn gst-btn-primary" data-grs-imp-commit style="padding:3px 12px;font-size:11.5px;">Upload to System (${preview.summary.valid} rows)</button>` : ""}
          </div>
        </div>
        ${preview.invalidRows.length ? `<div style="margin-top:6px;color:#b42318;">${preview.invalidRows.slice(0, 6).map(x => `Row ${x.rowNum}: ${esc(x.reason)}`).join(" · ")}</div>` : ""}
      `;
    }

    function paintDeleteBox() {
      if (!state.confirmDelete || !state.selected.size) { delBox.hidden = true; return; }
      delBox.hidden = false;
      delBox.style.display = "flex";
      delBox.innerHTML = `
        <span>Delete <strong>${state.selected.size}</strong> selected row(s)? System presets are automatically protected.</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="gst-btn" data-grs-del-no style="padding:3px 10px;font-size:11.5px;">Cancel</button>
          <button type="button" class="gst-btn" data-grs-del-yes style="padding:3px 12px;font-size:11.5px;background:#b42318;color:#fff;border-color:#b42318;">Confirm Delete</button>
        </div>
      `;
    }

    async function load() {
      try {
        setSt("Loading GST Rate Classification…");
        const d = await apiJson(`${API}/gst_service_item`);
        state.rows = d.rows || [];
        state.counts = d.counts || { total: state.rows.length, active: 0, presets: 0, custom: 0 };
        if (d.suggestions) state.suggestions = d.suggestions;
        state.selected.clear();
        state.confirmDelete = false;
        paintDatalists();
        paintForm();
        paintGrid();
        paintDeleteBox();
        setSt(`${state.counts.total} row(s) loaded (${state.counts.active} active rate rules).`, "success");
      } catch (e) { setSt(e.message, "error"); }
    }

    let hsnTimer = null;
    function queryHsn(q) {
      clearTimeout(hsnTimer);
      hsnTimer = setTimeout(async () => {
        try {
          const d = await apiJson(`${API}/hsn-lookup?q=${encodeURIComponent(q)}&supply_type=${encodeURIComponent(state.draft.supply_type)}`);
          state.hsnResults = d.items || [];
          state.hsnOpen = state.hsnResults.length > 0;
          paintHsnDropdown();
        } catch { state.hsnOpen = false; paintHsnDropdown(); }
      }, 150);
    }

    function readDraftFromInputs() {
      ["supply_type", "internal_code", "classification_name", "tax_type", "hsn_sac_code", "description", "taxability_status", "effective_from", "igst_rate", "cess_rate", "evidence_source_type", "evidence_ref_no", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (el) state.draft[k] = el.value;
      });
      syncRateMath(state.draft);
    }

    root.addEventListener("input", ev => {
      if (ev.target.matches("[data-grs-search]")) { state.search = ev.target.value; paintGrid(); return; }
      if (ev.target.matches('[data-f="hsn_sac_code"]')) {
        state.draft.hsn_sac_code = ev.target.value;
        queryHsn(ev.target.value);
        return;
      }
      if (ev.target.matches('[data-f="igst_rate"]')) {
        state.draft.igst_rate = ev.target.value;
        syncRateMath(state.draft);
        root.querySelector('[data-f="cgst_rate"]').value = state.draft.cgst_rate;
        root.querySelector('[data-f="sgst_rate"]').value = state.draft.sgst_rate;
        return;
      }
      if (ev.target.matches("[data-f]")) {
        state.draft[ev.target.dataset.f] = ev.target.value;
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-grs-supply-flt]")) { state.supplyFilter = ev.target.value; paintGrid(); return; }
      if (ev.target.matches("[data-grs-status-flt]")) { state.statusFilter = ev.target.value; paintGrid(); return; }
      if (ev.target.matches('[data-f="taxability_status"]') || ev.target.matches('[data-f="supply_type"]')) {
        readDraftFromInputs();
        paintForm();
        if (ev.target.matches('[data-f="supply_type"]') && state.draft.hsn_sac_code) queryHsn(state.draft.hsn_sac_code);
        return;
      }
      if (ev.target.matches("[data-grs-all]")) {
        const vis = filteredRows();
        if (ev.target.checked) vis.forEach(r => state.selected.add(r.id));
        else vis.forEach(r => state.selected.delete(r.id));
        paintGrid();
        paintDeleteBox();
        return;
      }
      if (ev.target.matches("[data-grs-chk]")) {
        const idNum = Number(ev.target.dataset.grsChk);
        if (ev.target.checked) state.selected.add(idNum);
        else state.selected.delete(idNum);
        paintGrid();
        paintDeleteBox();
        return;
      }
      if (ev.target.matches("[data-grs-file]")) {
        const f = ev.target.files?.[0];
        ev.target.value = "";
        if (!f) return;
        (async () => {
          try {
            setSt("Validating Excel file…");
            const base64 = await fileToBase64(f);
            const preview = await apiJson(`${API}/gst_service_item/import.xlsx`, { mode: "preview", base64 }, "POST");
            state.pendingImport = { base64, preview };
            paintImportBox();
            setSt(`Preview ready: ${preview.summary.valid} valid, ${preview.summary.invalid} invalid.`, preview.summary.invalid ? "warn" : "success");
          } catch (e) { setSt(e.message, "error"); }
        })();
      }
    });

    root.addEventListener("focusin", ev => {
      if (ev.target.matches('[data-f="hsn_sac_code"]')) queryHsn(ev.target.value || "");
    });
    root.addEventListener("click", async ev => {
      if (!ev.target.closest('[data-f="hsn_sac_code"]') && !ev.target.closest("[data-grs-hsn-dd]")) {
        state.hsnOpen = false; paintHsnDropdown();
      }
      const pick = ev.target.closest("[data-hsn-pick]");
      if (pick) {
        const item = state.hsnResults[Number(pick.dataset.hsnPick)];
        if (item) {
          readDraftFromInputs();
          state.draft.supply_type = item.type || state.draft.supply_type;
          state.draft.hsn_sac_code = item.code;
          state.draft.description = item.description;
          if (!state.draft.classification_name) state.draft.classification_name = item.description.slice(0, 60);
          if (state.draft.taxability_status === "TAXABLE" && Number.isFinite(item.defaultRate) && item.defaultRate > 0) {
            state.draft.igst_rate = String(item.defaultRate);
          }
          state.hsnOpen = false;
          paintHsnDropdown();
          paintForm();
        }
        return;
      }
      if (ev.target.closest("[data-grs-back]")) { opts.onBack?.(); return; }
      if (ev.target.closest("[data-grs-refresh]")) { await load(); return; }
      if (ev.target.closest("[data-grs-clear]")) {
        state.editingId = null; state.editingCode = ""; state.draft = emptyDraft(); paintForm(); setSt("Entry cleared."); return;
      }
      if (ev.target.closest("[data-grs-save]")) {
        try {
          readDraftFromInputs();
          if (!state.draft.classification_name.trim()) throw new Error("Classification Name is required.");
          if (state.editingId) {
            const res = await apiJson(`${API}/gst_service_item/${state.editingId}`, state.draft, "PATCH");
            state.editingId = null; state.editingCode = ""; state.draft = emptyDraft();
            await load();
            setSt(res.message || "Updated.", "success");
          } else {
            const res = await apiJson(`${API}/gst_service_item`, state.draft, "POST");
            state.draft = emptyDraft();
            await load();
            setSt(res.message || "Saved.", "success");
          }
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      const edBtn = ev.target.closest("[data-grs-edit]");
      if (edBtn) {
        const rec = state.rows.find(x => x.id === Number(edBtn.dataset.grsEdit));
        if (rec) {
          state.editingId = rec.id; state.editingCode = rec.record_code;
          state.draft = {
            supply_type: rec.supply_type, internal_code: rec.internal_code || "",
            classification_name: rec.classification_name, tax_type: rec.tax_type || "",
            hsn_sac_code: rec.hsn_sac_code || "", description: rec.description || "",
            taxability_status: rec.taxability_status || "TAXABLE",
            effective_from: fmtDate(rec.effective_from) || todayIso(),
            igst_rate: String(rec.igst_rate ?? 0), cgst_rate: String(rec.cgst_rate ?? 0),
            sgst_rate: String(rec.sgst_rate ?? 0), cess_rate: String(rec.cess_rate ?? 0),
            evidence_source_type: rec.evidence_source_type || "NOTIFICATION",
            evidence_ref_no: rec.evidence_ref_no || "",
            evidence_date: fmtDate(rec.evidence_date) || "",
            evidence_summary: rec.evidence_summary || ""
          };
          paintForm();
          setSt(`Editing ${rec.record_code}. Modify values above and click Update Row.`);
        }
        return;
      }
      const revBtn = ev.target.closest("[data-grs-revise]");
      if (revBtn) {
        const rec = state.rows.find(x => x.id === Number(revBtn.dataset.grsRevise));
        if (rec) {
          state.editingId = null; state.editingCode = "";
          state.draft = {
            supply_type: rec.supply_type, internal_code: rec.internal_code || "",
            classification_name: rec.classification_name, tax_type: rec.tax_type || "",
            hsn_sac_code: rec.hsn_sac_code || "", description: rec.description || "",
            taxability_status: rec.taxability_status || "TAXABLE",
            effective_from: todayIso(),
            igst_rate: String(rec.igst_rate ?? 0), cgst_rate: String(rec.cgst_rate ?? 0),
            sgst_rate: String(rec.sgst_rate ?? 0), cess_rate: String(rec.cess_rate ?? 0),
            evidence_source_type: rec.evidence_source_type || "NOTIFICATION",
            evidence_ref_no: "", evidence_date: todayIso(), evidence_summary: ""
          };
          paintForm();
          setSt(`New effective-date rate prepared for HSN/SAC ${rec.hsn_sac_code || rec.classification_name}. Set Applicable From date & rate, then Save Row.`);
        }
        return;
      }
      const clBtn = ev.target.closest("[data-grs-clone]");
      if (clBtn) {
        try {
          const res = await apiJson(`${API}/gst_service_item/${clBtn.dataset.grsClone}/clone`, {}, "POST");
          await load();
          setSt(res.message || "Cloned.", "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-tpl]")) {
        try { await downloadXlsx(`${API}/gst_service_item/template.xlsx`, undefined, "GST-Rate-Classification-Template.xlsx"); setSt("Template downloaded.", "success"); }
        catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-exp]")) {
        try { await downloadXlsx(`${API}/gst_service_item/export.xlsx`, { ids: Array.from(state.selected) }, "GST-Rate-Classification-Export.xlsx"); setSt("Export downloaded.", "success"); }
        catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-del]")) {
        if (!state.selected.size) { setSt("Select one or more rows first.", "warn"); return; }
        state.confirmDelete = true; paintDeleteBox(); return;
      }
      if (ev.target.closest("[data-grs-del-no]")) { state.confirmDelete = false; paintDeleteBox(); return; }
      if (ev.target.closest("[data-grs-del-yes]")) {
        try {
          const res = await apiJson(`${API}/gst_service_item/bulk-delete`, { ids: Array.from(state.selected) }, "POST");
          state.confirmDelete = false;
          await load();
          setSt(res.message, "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-imp-cancel]")) { state.pendingImport = null; paintImportBox(); return; }
      if (ev.target.closest("[data-grs-imp-commit]")) {
        try {
          const { base64 } = state.pendingImport;
          const res = await apiJson(`${API}/gst_service_item/import.xlsx`, { mode: "commit", base64 }, "POST");
          state.pendingImport = null; paintImportBox();
          await load();
          setSt(res.message, "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-lk-btn]")) {
        const hsn = root.querySelector("[data-grs-lk-hsn]").value.trim();
        const dt = root.querySelector("[data-grs-lk-date]").value || todayIso();
        if (!hsn) { lkOut.hidden = true; return; }
        try {
          const d = await apiJson(`${API}/gst-rate-lookup?hsn=${encodeURIComponent(hsn)}&date=${encodeURIComponent(dt)}`);
          lkOut.hidden = false;
          if (!d.found) {
            lkOut.style.background = "#fef2f2"; lkOut.style.borderColor = "#fca5a5"; lkOut.style.color = "#991b1b";
            lkOut.textContent = `No rate found for HSN/SAC "${hsn}" on or before ${dt}.`;
          } else {
            const x = d.rate;
            lkOut.style.background = "#ecfdf3"; lkOut.style.borderColor = "#86efac"; lkOut.style.color = "#14532d";
            lkOut.innerHTML = `<b>Effective Rate on ${esc(x.as_of_date)}</b> for <b>${esc(x.hsn_sac_code)}</b> (${esc(x.classification_name)}): <b>${esc(x.taxability_status)}</b> · IGST <b>${fmtRate(x.igst_rate)}%</b> (CGST ${fmtRate(x.cgst_rate)}% + SGST ${fmtRate(x.sgst_rate)}%) · Active since <b>${esc(x.effective_from)}</b> · Source: ${esc(x.evidence_source_type)} ${esc(x.evidence_ref_no || "—")} (${x.history_count} rate record(s))`;
          }
        } catch (e) { setSt(e.message, "error"); }
      }
    });

    paintDatalists();
    paintForm();
    load();
  }

  // =========================================================================
  // 03 · MASTER -> TAX CLASSIFICATION (6-Folder Hub)
  // =========================================================================
  function renderTaxClassification(host, opts = {}) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }

    let activeFolder = opts.folder || opts.tab || ""; // "" shows 6-folder hub, or "gst" | "income_tax" | ...

    function renderHub() {
      host.innerHTML = `
        <section class="gst-shell gst-xl-shell" data-tc-hub>
          <header class="gst-header gst-xl-header">
            <div>
              <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION</div>
              <h2>Tax Classification <small>TCM-01</small></h2>
              <p>FY ${esc(fy())} · Organized compliance folders — GST Rate Classification &amp; Income Tax (TDS/TCS) active; other statutory folders reserved.</p>
            </div>
          </header>
          <div style="padding:18px;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;background:#f8fafc;">
            ${FOLDERS.map(f => `
              <button type="button" data-tc-open="${f.key}" style="text-align:left;background:#fff;border:1px solid ${f.ready ? "#cbd5e1" : "#e2e8f0"};border-left:4px solid ${f.tone};border-radius:6px;padding:16px;cursor:pointer;display:flex;flex-direction:column;gap:6px;transition:box-shadow .15s;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;">
                  <svg width="24" height="20" viewBox="0 0 24 20" fill="${f.ready ? f.tone : "#94a3b8"}" aria-hidden="true"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h6l2 2.5H21.5A1.5 1.5 0 0 1 23 6v11.5a1.5 1.5 0 0 1-1.5 1.5h-19A1.5 1.5 0 0 1 1 17.5z"/></svg>
                  <span style="font-size:10px;font-weight:800;padding:2px 6px;border-radius:3px;background:${f.ready ? "#dcfce7" : "#f1f5f9"};color:${f.ready ? "#14532d" : "#64748b"};">${f.badge}</span>
                </div>
                <strong style="font-size:13.5px;color:#0f172a;">${esc(f.title)}</strong>
                <span style="font-size:11.5px;color:#64748b;">${esc(f.sub)}</span>
              </button>
            `).join("")}
          </div>
        </section>
      `;
      host.querySelectorAll("[data-tc-open]").forEach(btn => {
        btn.addEventListener("click", () => {
          activeFolder = btn.dataset.tcOpen;
          renderView();
        });
      });
    }

    function renderView() {
      if (!activeFolder) { renderHub(); return; }
      if (activeFolder === "gst") {
        renderGstRateSheet(host, { onBack: () => { activeFolder = ""; renderHub(); } });
        return;
      }
      if (activeFolder === "income_tax") {
        host.innerHTML = `
          <div style="display:flex;flex-direction:column;height:100%;">
            <div style="padding:8px 14px;background:#f8fafc;border-bottom:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12.5px;color:#0f2942;">TAX CLASSIFICATION → INCOME TAX CLASSIFICATION (TAX-01)</strong>
              <button type="button" class="gst-btn" data-tc-back style="padding:4px 10px;font-size:11.5px;">← All Folders</button>
            </div>
            <div data-tc-it-mount></div>
          </div>`;
        host.querySelector("[data-tc-back]").onclick = () => { activeFolder = ""; renderHub(); };
        const mount = host.querySelector("[data-tc-it-mount]");
        if (window.erpTaxMaster?.render) window.erpTaxMaster.render(mount);
        else mount.innerHTML = `<p style="padding:18px;color:#b42318;">TDS &amp; TCS Master (TAX-01) is unavailable.</p>`;
        return;
      }
      const f = FOLDERS.find(x => x.key === activeFolder) || FOLDERS[0];
      host.innerHTML = `
        <section class="gst-shell">
          <header class="gst-header">
            <div>
              <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION</div>
              <h2>${esc(f.title)} <small>FOLDER RESERVED</small></h2>
              <p>${esc(f.sub)}</p>
            </div>
            <div class="gst-header-actions">
              <button type="button" class="gst-btn" data-tc-back>← All Folders</button>
            </div>
          </header>
          <div style="padding:40px 24px;text-align:center;color:#475569;font-size:13px;">
            This folder is created and ready. Form fields are not finalized yet — share the required fields when ready to activate it.
          </div>
        </section>`;
      host.querySelector("[data-tc-back]").onclick = () => { activeFolder = ""; renderHub(); };
    }

    renderView();
  }

  // =========================================================================
  // 06 · TAX & REGULATORY -> GST TRANSACTION DISPLAY REGISTER (GST-REG)
  // =========================================================================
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
            <div class="gst-kicker">06 TAX &amp; REGULATORY · GST</div>
            <h2>GST Transaction Display Register <small>GST-REG</small></h2>
            <p>FY ${esc(fy())} · Live unified view of Outward &amp; Inward GST voucher transactions</p>
          </div>
          <div class="gst-header-actions">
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
                  <th>HSN / SAC</th><th class="gst-num">Taxable (₹)</th>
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
      `).join("") || `<tr><td colspan="14" class="gst-xl-empty">No GST transactions posted yet. Post a Purchase or Sales Voucher from Finance to see it here.</td></tr>`;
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

    root.addEventListener("click", ev => { if (ev.target.closest("[data-reg-refresh]")) load(); });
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
    root.addEventListener("input", ev => { if (ev.target.matches("[data-reg-q]")) { search = ev.target.value; paint(); } });
    load();
  }

  // Expose unified API & replace legacy GST-001 entry cleanly so no duplicate GST form exists.
  window.erpTaxClassification = { render: renderTaxClassification, renderGstRateSheet };
  window.erpTaxComplianceMaster = { render: renderTaxClassification };
  window.erpGstDisplayRegister = { render: renderGstDisplayRegister };
  window.erpGstMaster = { render: (host) => renderGstRateSheet(host, {}) };
})();
