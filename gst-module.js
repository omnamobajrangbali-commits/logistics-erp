"use strict";
(() => {
  const GST_API = "/api/finance/gst-classifications";
  const GL_API = "/api/finance/gl-accounts";
  const VCH_API = "/api/finance/vouchers";

  const FALLBACK_STATES = {
    "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
    "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan",
    "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh",
    "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura",
    "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand",
    "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "28": "Andhra Pradesh (Old)",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar Islands",
    "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory"
  };

  const SUPPLY_NATURES = ["GOODS", "SERVICES"];
  const TRANSACTION_NATURES = ["INWARD", "OUTWARD", "BOTH"];
  const GST_TREATMENTS = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST", "ZERO_RATED"];
  const RCM_OPTIONS = ["NO", "YES", "CONDITIONAL"];
  const ITC_OPTIONS = ["ELIGIBLE", "INELIGIBLE", "RESTRICTED", "PARTIAL"];
  const SEC175_OPTIONS = ["NO", "YES", "CONDITIONAL"];
  const TAX_LIABILITIES = ["SUPPLIER", "RECIPIENT"];
  const POS_TREATMENTS = [
    "LOCATION_OF_RECIPIENT",
    "LOCATION_OF_SUPPLIER",
    "PLACE_OF_PERFORMANCE",
    "IMMOVABLE_PROPERTY",
    "GOODS_DELIVERY_LOCATION",
    "GOODS_MOVEMENT_TERMINATION",
    "EXPORT_OUTSIDE_INDIA",
    "SEZ_SUPPLY",
    "OTHER_STATUTORY"
  ];
  const INVOICE_TYPES = [
    "TAX_INVOICE",
    "BILL_OF_SUPPLY",
    "SELF_INVOICE_RCM",
    "EXPORT_INVOICE",
    "DEBIT_NOTE",
    "CREDIT_NOTE",
    "RECEIPT_VOUCHER",
    "PAYMENT_VOUCHER"
  ];

  const $ = (r, s) => s === undefined ? document.querySelector(r) : (r && typeof r.querySelector === "function" ? r.querySelector(s) : null);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtMoney = n => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = d => d ? String(d).slice(0, 10) : "";
  const labelize = s => String(s || "").replace(/_/g, " ");

  function uid(prefix) {
    let n = 1;
    while (document.getElementById(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  }

  async function req(path, body, method) {
    const reqMethod = method || (body === undefined ? "GET" : "POST");
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) {
      h["Content-Type"] = "application/json";
      o.body = JSON.stringify(body);
    }
    const r = await (window.erpPreviewDemo?.fetch || window.fetch)(path, o);
    const raw = await r.text();
    let d = null;
    if (raw) {
      try { d = JSON.parse(raw); } catch { d = null; }
    }
    if (!d || typeof d !== "object") {
      throw Error(r.status === 404
        ? "Finance GST API endpoint not found (HTTP 404). Redeploy latest backend."
        : `Unexpected server response (HTTP ${r.status || "ERR"}).`);
    }
    if (!r.ok || !d.success) throw Error(d.message || `Request failed (HTTP ${r.status})`);
    return d;
  }

  function setStatus(root, text, kind = "") {
    const n = $(root, "[data-gst-status]");
    if (!n) return;
    n.textContent = text || "";
    n.className = "gst-status " + kind;
  }

  function badgeClass(val) {
    const v = String(val || "").toUpperCase();
    if (["ACTIVE", "ELIGIBLE", "VALID", "POSTED"].includes(v)) return "gst-b-active";
    if (["INACTIVE", "INELIGIBLE", "INVALID", "CANCELLED"].includes(v)) return "gst-b-inactive";
    if (["RESTRICTED", "PARTIAL", "CONDITIONAL", "YES"].includes(v)) return "gst-b-restricted";
    if (["TAXABLE", "ZERO_RATED", "INTRA_STATE", "INTER_STATE"].includes(v)) return "gst-b-taxable";
    return "gst-b-exempt";
  }

  // Client-side GSTIN syntax helper (authoritative validation still enforced on server)
  function checkGstinHint(raw) {
    const g = String(raw || "").trim().toUpperCase();
    if (!g) return { cls: "warn", text: "Unregistered / blank — non-RCM purchase ITC will NOT be auto-allowed." };
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) {
      return { cls: "err", text: "Invalid GSTIN format (15 chars: SS + PAN + Entity + Z + Checksum)." };
    }
    const sc = g.slice(0, 2);
    if (!FALLBACK_STATES[sc]) return { cls: "err", text: `Unknown GST state code "${sc}".` };
    return { cls: "ok", text: `Format valid · State ${sc} (${FALLBACK_STATES[sc]}).`, stateCode: sc };
  }

  function exportCsv(filename, cols, rows) {
    const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const data = [cols.join(","), ...rows.map(x => cols.map(k => q(x[k])).join(","))].join("\r\n");
    const u = URL.createObjectURL(new Blob(["\uFEFF" + data], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(u);
  }

  // =========================================================
  // MODULE 1: GST-001 · GST CLASSIFICATION MASTER
  // =========================================================
  function renderGstMaster(host) {
    if (!cid()) {
      host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company and financial year first.</p></section>';
      return;
    }

    const id = uid("gstc");
    host.innerHTML = `
      <section class="gst-shell" id="${id}">
        <header class="gst-header">
          <div>
            <div class="gst-kicker">05 FINANCE &amp; TAX COMPLIANCE · GST-001</div>
            <h2>GST Classification <small>GST-001</small></h2>
            <p>FY ${esc(fy())} · Effective-date-based GST rates (no hardcoded tax rates) · RCM, ITC, Section 17(5) &amp; Legal References</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn gst-btn-primary" data-action="new">＋ New Classification</button>
            <button type="button" class="gst-btn" data-action="refresh">↻ Refresh</button>
            <button type="button" class="gst-btn" data-action="csv">↓ Export CSV</button>
          </div>
        </header>

        <nav class="gst-tabs" role="tablist">
          <button type="button" class="gst-tab is-active" data-tab="list">01 · Classifications <span class="gst-tab-count" data-tc="list">0</span></button>
          <button type="button" class="gst-tab" data-tab="rates">02 · Effective-Date Rates <span class="gst-tab-count" data-tc="rates">0</span></button>
          <button type="button" class="gst-tab" data-tab="audit">03 · Audit Trail <span class="gst-tab-count" data-tc="audit">0</span></button>
        </nav>

        <div class="gst-status" data-gst-status role="status"></div>

        <div class="gst-metrics">
          <div><b data-kpi="total">0</b><span>Classifications</span></div>
          <div><b data-kpi="active">0</b><span>Active Rules</span></div>
          <div><b data-kpi="rcm">0</b><span>RCM Applicable</span></div>
          <div><b data-kpi="rates">0</b><span>Effective-Date Rate Rows</span></div>
        </div>

        <div class="gst-toolbar" data-toolbar="list">
          <label class="gst-search">⌕ <input type="search" placeholder="Search code, name, HSN or SAC…" data-f="q"></label>
          <select data-f="supply">
            <option value="">All Supply Nature</option>
            ${SUPPLY_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}
          </select>
          <select data-f="txn">
            <option value="">All Tx Nature</option>
            ${TRANSACTION_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}
          </select>
          <select data-f="status">
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <label style="font-size:12px;font-weight:700;color:#475569;display:inline-flex;align-items:center;gap:5px;">
            As of <input type="date" data-f="asof" value="${todayIso()}">
          </label>
        </div>

        <div class="gst-panel">
          <div class="gst-panel-head">
            <span data-panel-title>GST-001 · CLASSIFICATION REGISTER</span>
            <span data-panel-count>0 rows</span>
          </div>
          <div class="gst-table-wrap" data-view-host></div>
        </div>

        <footer class="gst-footer">
          <span>Historical transactions keep their original effective-dated tax rate · Zero hardcoded GST percentages</span>
          <span>Linked directly to Chart of Accounts (GL-01) &amp; Purchase/Sales Vouchers</span>
        </footer>

        <!-- MODAL: ADD / EDIT CLASSIFICATION -->
        <div class="gst-modal" data-cls-modal hidden>
          <div class="gst-modal-card" role="dialog" aria-modal="true">
            <div class="gst-modal-head">
              <div>
                <div class="gst-kicker">GST-001 · CLASSIFICATION FORM</div>
                <h3 data-cls-title>New GST Classification</h3>
              </div>
              <button type="button" class="gst-close" data-action="close-cls" aria-label="Close">×</button>
            </div>
            <form data-cls-form autocomplete="off">
              <div class="gst-modal-body">
                <div class="gst-sec-title">1 · Identification</div>
                <div class="gst-grid">
                  <div class="gst-field">
                    <label>Classification ID (Auto)</label>
                    <input name="classification_code" readonly placeholder="Auto (GSTC-0001)">
                  </div>
                  <div class="gst-field gst-span-2">
                    <label>GST Classification Name *</label>
                    <input name="classification_name" required maxlength="180" placeholder="e.g. GTA Freight Services (RCM 5%)">
                  </div>
                  <div class="gst-field">
                    <label>Status</label>
                    <select name="is_active">
                      <option value="true">ACTIVE</option>
                      <option value="false">INACTIVE</option>
                    </select>
                  </div>
                  <div class="gst-field gst-span-4">
                    <label>Description</label>
                    <textarea name="description" rows="2" maxlength="1000" placeholder="Legal scope, conditions, and usage guidance…"></textarea>
                  </div>
                </div>

                <div class="gst-sec-title">2 · Supply Classification</div>
                <div class="gst-grid">
                  <div class="gst-field">
                    <label>Supply Nature *</label>
                    <select name="supply_nature" required>${SUPPLY_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>Transaction Nature *</label>
                    <select name="transaction_nature" required>${TRANSACTION_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>GST Treatment *</label>
                    <select name="gst_treatment" required>${GST_TREATMENTS.map(x => `<option value="${x}">${labelize(x)}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>Applicable Invoice Type *</label>
                    <select name="applicable_invoice_type">${INVOICE_TYPES.map(x => `<option value="${x}">${labelize(x)}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>HSN Code (Goods)</label>
                    <input name="hsn_code" maxlength="20" placeholder="e.g. 271019">
                  </div>
                  <div class="gst-field">
                    <label>SAC Code (Services)</label>
                    <input name="sac_code" maxlength="20" placeholder="e.g. 996511">
                  </div>
                  <div class="gst-field gst-span-2">
                    <label>Place of Supply Treatment</label>
                    <select name="place_of_supply_treatment">${POS_TREATMENTS.map(x => `<option value="${x}">${labelize(x)}</option>`).join("")}</select>
                  </div>
                </div>

                <div data-init-rate-block>
                  <div class="gst-sec-title">3 · Initial Effective-Date Tax Rate (No Hardcoded Rates)</div>
                  <div class="gst-grid" style="grid-template-columns: repeat(5, minmax(0, 1fr));">
                    <div class="gst-field">
                      <label>GST Rate (%)</label>
                      <input name="gst_rate" type="number" step="0.001" min="0" max="100" placeholder="e.g. 18">
                    </div>
                    <div class="gst-field">
                      <label>CGST (%)</label>
                      <input name="cgst_rate" type="number" step="0.001" min="0" max="100" placeholder="Auto ½">
                    </div>
                    <div class="gst-field">
                      <label>SGST (%)</label>
                      <input name="sgst_rate" type="number" step="0.001" min="0" max="100" placeholder="Auto ½">
                    </div>
                    <div class="gst-field">
                      <label>IGST (%)</label>
                      <input name="igst_rate" type="number" step="0.001" min="0" max="100" placeholder="Auto = GST">
                    </div>
                    <div class="gst-field">
                      <label>Cess (%)</label>
                      <input name="cess_rate" type="number" step="0.001" min="0" max="100" value="0">
                    </div>
                  </div>
                  <div class="gst-field-hint" style="margin-top:4px;">Future rate changes should be added in tab <strong>02 · Effective-Date Rates</strong> so historical invoices keep their original rates.</div>
                </div>

                <div class="gst-sec-title">4 · Additional GST Treatment (RCM · ITC · Sec 17(5))</div>
                <div class="gst-grid">
                  <div class="gst-field">
                    <label>Reverse Charge (RCM)</label>
                    <select name="rcm_applicable">${RCM_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>Tax Liability</label>
                    <select name="tax_liability">${TAX_LIABILITIES.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>ITC Eligibility</label>
                    <select name="itc_eligibility">${ITC_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>Section 17(5) Blocked?</label>
                    <select name="section_17_5_applicable">${SEC175_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field gst-span-4">
                    <label>Section 17(5) / Restriction Note</label>
                    <input name="section_17_5_note" maxlength="400" placeholder="e.g. Motor vehicle / food & beverages blocked unless exempt sub-clause applies">
                  </div>
                </div>

                <div class="gst-sec-title">5 · Legal Reference &amp; Effective Period</div>
                <div class="gst-grid">
                  <div class="gst-field">
                    <label>CGST Act Section</label>
                    <input name="cgst_act_section" maxlength="80" placeholder="e.g. Sec 9(3), Sec 17(5)">
                  </div>
                  <div class="gst-field">
                    <label>CGST Rules</label>
                    <input name="cgst_rules" maxlength="80" placeholder="e.g. Rule 46, Rule 42">
                  </div>
                  <div class="gst-field">
                    <label>Notification Number</label>
                    <input name="notification_number" maxlength="80" placeholder="e.g. 13/2017-CT(R)">
                  </div>
                  <div class="gst-field">
                    <label>Notification Date</label>
                    <input name="notification_date" type="date">
                  </div>
                  <div class="gst-field">
                    <label>Effective From *</label>
                    <input name="effective_from" type="date" required value="${todayIso()}">
                  </div>
                  <div class="gst-field">
                    <label>Effective To (optional)</label>
                    <input name="effective_to" type="date">
                  </div>
                </div>
              </div>
              <div class="gst-modal-foot">
                <button type="button" class="gst-btn" data-action="close-cls">Cancel</button>
                <button type="submit" class="gst-btn gst-btn-primary" data-save-cls>Save Classification</button>
              </div>
            </form>
          </div>
        </div>

        <!-- MODAL: ADD EFFECTIVE-DATE RATE REVISION -->
        <div class="gst-modal" data-rate-modal hidden>
          <div class="gst-modal-card gst-modal-sm" role="dialog" aria-modal="true">
            <div class="gst-modal-head">
              <div>
                <div class="gst-kicker">EFFECTIVE-DATE RATE HISTORY</div>
                <h3 data-rate-title>Add Rate Revision</h3>
              </div>
              <button type="button" class="gst-close" data-action="close-rate" aria-label="Close">×</button>
            </div>
            <form data-rate-form autocomplete="off">
              <div class="gst-modal-body">
                <input type="hidden" name="gst_classification_id">
                <div class="gst-grid-3">
                  <div class="gst-field gst-span-3">
                    <label>Classification</label>
                    <input name="cls_label" readonly>
                  </div>
                  <div class="gst-field">
                    <label>GST Rate (%) *</label>
                    <input name="gst_rate" type="number" step="0.001" min="0" max="100" required>
                  </div>
                  <div class="gst-field">
                    <label>CGST (%)</label>
                    <input name="cgst_rate" type="number" step="0.001" min="0" max="100">
                  </div>
                  <div class="gst-field">
                    <label>SGST (%)</label>
                    <input name="sgst_rate" type="number" step="0.001" min="0" max="100">
                  </div>
                  <div class="gst-field">
                    <label>IGST (%)</label>
                    <input name="igst_rate" type="number" step="0.001" min="0" max="100">
                  </div>
                  <div class="gst-field">
                    <label>Cess (%)</label>
                    <input name="cess_rate" type="number" step="0.001" min="0" max="100" value="0">
                  </div>
                  <div class="gst-field">
                    <label>Notification No.</label>
                    <input name="notification_number" maxlength="80">
                  </div>
                  <div class="gst-field">
                    <label>Effective From *</label>
                    <input name="effective_from" type="date" required>
                  </div>
                  <div class="gst-field">
                    <label>Effective To</label>
                    <input name="effective_to" type="date">
                  </div>
                  <div class="gst-field">
                    <label>Notification Date</label>
                    <input name="notification_date" type="date">
                  </div>
                  <div class="gst-field gst-span-3">
                    <label>Remarks</label>
                    <input name="remarks" maxlength="400" placeholder="Reason / Council notification reference…">
                  </div>
                </div>
              </div>
              <div class="gst-modal-foot">
                <button type="button" class="gst-btn" data-action="close-rate">Cancel</button>
                <button type="submit" class="gst-btn gst-btn-primary" data-save-rate>Save Rate Record</button>
              </div>
            </form>
          </div>
        </div>
      </section>
    `;

    const root = document.getElementById(id);
    const viewHost = $(root, "[data-view-host]");
    const clsModal = $(root, "[data-cls-modal]");
    const clsForm = $(root, "[data-cls-form]");
    const rateModal = $(root, "[data-rate-modal]");
    const rateForm = $(root, "[data-rate-form]");

    let rows = [];
    let auditLogs = [];
    let perms = {};
    let tab = "list";
    let editing = null;

    function autoSplitRate(form) {
      const g = Number(form.elements.gst_rate.value);
      if (!Number.isFinite(g) || form.elements.gst_rate.value === "") return;
      const half = Math.round((g / 2) * 1000) / 1000;
      form.elements.cgst_rate.value = String(half);
      form.elements.sgst_rate.value = String(half);
      form.elements.igst_rate.value = String(g);
    }

    clsForm.elements.gst_rate.addEventListener("input", () => autoSplitRate(clsForm));
    rateForm.elements.gst_rate.addEventListener("input", () => autoSplitRate(rateForm));
    clsForm.elements.rcm_applicable.addEventListener("change", () => {
      if (clsForm.elements.rcm_applicable.value === "YES") {
        clsForm.elements.tax_liability.value = "RECIPIENT";
      }
    });
    clsForm.elements.section_17_5_applicable.addEventListener("change", () => {
      if (clsForm.elements.section_17_5_applicable.value === "YES") {
        clsForm.elements.itc_eligibility.value = "INELIGIBLE";
      }
    });

    function allRates() {
      const out = [];
      for (const c of rows) {
        for (const r of (c.rates || [])) {
          out.push({ ...r, classification_code: c.classification_code, classification_name: c.classification_name, supply_nature: c.supply_nature });
        }
      }
      return out.sort((a, b) => String(b.effective_from || "").localeCompare(String(a.effective_from || "")));
    }

    function filtered() {
      const q = $(root, '[data-f="q"]').value.trim().toLowerCase();
      const s = $(root, '[data-f="supply"]').value;
      const t = $(root, '[data-f="txn"]').value;
      const st = $(root, '[data-f="status"]').value;
      return rows.filter(c =>
        (!q || `${c.classification_code} ${c.classification_name} ${c.hsn_code} ${c.sac_code}`.toLowerCase().includes(q)) &&
        (!s || c.supply_nature === s) &&
        (!t || c.transaction_nature === t || c.transaction_nature === "BOTH") &&
        (st === "ALL" || (st === "ACTIVE" ? c.is_active : !c.is_active))
      );
    }

    function draw() {
      const rates = allRates();
      $(root, '[data-kpi="total"]').textContent = rows.length;
      $(root, '[data-kpi="active"]').textContent = rows.filter(x => x.is_active).length;
      $(root, '[data-kpi="rcm"]').textContent = rows.filter(x => x.rcm_applicable !== "NO").length;
      $(root, '[data-kpi="rates"]').textContent = rates.length;
      $(root, '[data-tc="list"]').textContent = rows.length;
      $(root, '[data-tc="rates"]').textContent = rates.length;
      $(root, '[data-tc="audit"]').textContent = auditLogs.length;

      root.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      $(root, '[data-toolbar="list"]').hidden = tab !== "list";

      if (tab === "list") {
        const list = filtered();
        $(root, "[data-panel-title]").textContent = `GST-001 · CLASSIFICATION REGISTER (RATES AS OF ${$(root, '[data-f="asof"]').value})`;
        $(root, "[data-panel-count]").textContent = `${list.length} records`;
        viewHost.innerHTML = `
          <table class="gst-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Code</th>
                <th>Classification Name</th>
                <th>Supply</th>
                <th>Tx Nature</th>
                <th>Treatment</th>
                <th>HSN / SAC</th>
                <th class="gst-num">GST %</th>
                <th class="gst-num">C / S / I</th>
                <th class="gst-num">Cess</th>
                <th>RCM</th>
                <th>ITC</th>
                <th>17(5)</th>
                <th>Effective</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((c, i) => `
                <tr class="${c.is_active ? "" : "is-inactive"}">
                  <td class="gst-center">${i + 1}</td>
                  <td class="gst-code">${esc(c.classification_code)}</td>
                  <td><strong>${esc(c.classification_name)}</strong>${c.notification_number ? `<br><span class="gst-muted" style="font-size:11px;">Notif: ${esc(c.notification_number)}</span>` : ""}</td>
                  <td class="gst-center">${esc(c.supply_nature)}</td>
                  <td class="gst-center">${esc(c.transaction_nature)}</td>
                  <td class="gst-center"><span class="gst-badge ${badgeClass(c.gst_treatment)}">${esc(labelize(c.gst_treatment))}</span></td>
                  <td class="gst-code">${esc(c.supply_nature === "SERVICES" ? c.sac_code : c.hsn_code) || "—"}</td>
                  <td class="gst-num"><strong>${c.gst_rate === null || c.gst_rate === undefined ? '<span class="gst-muted">No rate</span>' : `${Number(c.gst_rate)}%`}</strong></td>
                  <td class="gst-num">${c.gst_rate !== null && c.gst_rate !== undefined ? `${Number(c.cgst_rate)} / ${Number(c.sgst_rate)} / ${Number(c.igst_rate)}` : "—"}</td>
                  <td class="gst-num">${Number(c.cess_rate || 0)}%</td>
                  <td class="gst-center"><span class="gst-badge ${badgeClass(c.rcm_applicable)}">${esc(c.rcm_applicable)}</span></td>
                  <td class="gst-center"><span class="gst-badge ${badgeClass(c.itc_eligibility)}">${esc(c.itc_eligibility)}</span></td>
                  <td class="gst-center">${esc(c.section_17_5_applicable)}</td>
                  <td style="white-space:nowrap;font-size:11.5px;">${esc(fmtDate(c.effective_from))}${c.effective_to ? ` → ${esc(fmtDate(c.effective_to))}` : ""}</td>
                  <td class="gst-center"><span class="gst-badge ${c.is_active ? "gst-b-active" : "gst-b-inactive"}">${c.is_active ? "ACTIVE" : "INACTIVE"}</span></td>
                  <td>
                    <div class="gst-actions">
                      ${perms.canEdit ? `<button type="button" data-edit="${esc(c.id)}">Edit</button><button type="button" data-add-rate="${esc(c.id)}" title="Add effective-date rate revision">＋Rate</button>` : ""}
                      ${c.is_active && perms.canDeactivate ? `<button type="button" data-toggle-id="${esc(c.id)}" data-next="false">Off</button>` : ""}
                      ${!c.is_active && perms.canActivate ? `<button type="button" data-toggle-id="${esc(c.id)}" data-next="true">On</button>` : ""}
                    </div>
                  </td>
                </tr>`).join("") || `<tr><td colspan="16" class="gst-empty-cell">No GST classifications created yet. Click <strong>＋ New Classification</strong> to add GST law-based classifications with effective-date rates.</td></tr>`}
            </tbody>
          </table>`;
      } else if (tab === "rates") {
        $(root, "[data-panel-title]").textContent = "GST-001 · EFFECTIVE-DATE TAX RATE HISTORY";
        $(root, "[data-panel-count]").textContent = `${rates.length} rate records`;
        viewHost.innerHTML = `
          <table class="gst-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Classification Code</th>
                <th>Name</th>
                <th class="gst-num">GST %</th>
                <th class="gst-num">CGST %</th>
                <th class="gst-num">SGST %</th>
                <th class="gst-num">IGST %</th>
                <th class="gst-num">Cess %</th>
                <th>Effective From</th>
                <th>Effective To</th>
                <th>Notification</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              ${rates.map((r, i) => `
                <tr>
                  <td class="gst-center">${i + 1}</td>
                  <td class="gst-code">${esc(r.classification_code)}</td>
                  <td>${esc(r.classification_name)}</td>
                  <td class="gst-num"><strong>${Number(r.gst_rate)}%</strong></td>
                  <td class="gst-num">${Number(r.cgst_rate)}%</td>
                  <td class="gst-num">${Number(r.sgst_rate)}%</td>
                  <td class="gst-num">${Number(r.igst_rate)}%</td>
                  <td class="gst-num">${Number(r.cess_rate || 0)}%</td>
                  <td>${esc(fmtDate(r.effective_from))}</td>
                  <td>${esc(fmtDate(r.effective_to)) || "Open"}</td>
                  <td>${esc(r.notification_number || "—")}</td>
                  <td>${esc(r.remarks || "—")}</td>
                </tr>`).join("") || `<tr><td colspan="12" class="gst-empty-cell">No effective-date rate records yet.</td></tr>`}
            </tbody>
          </table>`;
      } else {
        $(root, "[data-panel-title]").textContent = "GST-001 · AUDIT TRAIL (CLASSIFICATIONS, RATES & VOUCHERS)";
        $(root, "[data-panel-count]").textContent = `${auditLogs.length} events`;
        viewHost.innerHTML = `
          <table class="gst-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Entity</th>
                <th>Entity ID</th>
                <th>Action</th>
                <th>Changed By</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${auditLogs.map(l => `
                <tr>
                  <td style="white-space:nowrap;">${esc(String(l.changed_at || "").replace("T", " ").slice(0, 19))}</td>
                  <td class="gst-center"><span class="gst-badge gst-b-taxable">${esc(l.entity_type)}</span></td>
                  <td class="gst-code">${esc(l.entity_id)}</td>
                  <td class="gst-center"><span class="gst-badge gst-b-neutral">${esc(l.action)}</span></td>
                  <td>${esc(l.changed_by_name || l.changed_by || "SYSTEM")}</td>
                  <td style="font-size:11.5px;max-width:420px;word-break:break-word;">${esc(JSON.stringify(l.after_data || l.before_data || {}))}</td>
                </tr>`).join("") || `<tr><td colspan="6" class="gst-empty-cell">No audit events recorded yet.</td></tr>`}
            </tbody>
          </table>`;
      }
    }

    function openClsModal(item = null) {
      editing = item;
      clsForm.reset();
      $(root, "[data-cls-title]").textContent = item ? `Edit ${item.classification_code}` : "New GST Classification";
      $(root, "[data-init-rate-block]").hidden = Boolean(item);
      if (item) {
        for (const k of [
          "classification_code", "classification_name", "description", "supply_nature",
          "transaction_nature", "gst_treatment", "applicable_invoice_type", "hsn_code",
          "sac_code", "place_of_supply_treatment", "rcm_applicable", "tax_liability",
          "itc_eligibility", "section_17_5_applicable", "section_17_5_note",
          "cgst_act_section", "cgst_rules", "notification_number"
        ]) {
          if (clsForm.elements[k]) clsForm.elements[k].value = item[k] ?? "";
        }
        clsForm.elements.is_active.value = String(item.is_active !== false);
        clsForm.elements.notification_date.value = fmtDate(item.notification_date);
        clsForm.elements.effective_from.value = fmtDate(item.effective_from);
        clsForm.elements.effective_to.value = fmtDate(item.effective_to);
      } else {
        clsForm.elements.is_active.value = "true";
        clsForm.elements.effective_from.value = todayIso();
        clsForm.elements.cess_rate.value = "0";
      }
      clsModal.hidden = false;
      clsForm.elements.classification_name.focus();
    }

    function openRateModal(item) {
      rateForm.reset();
      rateForm.elements.gst_classification_id.value = item.id;
      rateForm.elements.cls_label.value = `${item.classification_code} · ${item.classification_name}`;
      rateForm.elements.effective_from.value = todayIso();
      rateForm.elements.cess_rate.value = "0";
      rateModal.hidden = false;
      rateForm.elements.gst_rate.focus();
    }

    async function load() {
      try {
        const asof = $(root, '[data-f="asof"]').value || todayIso();
        const [listRes, auditRes] = await Promise.all([
          req(`${GST_API}?status=ALL&as_of_date=${encodeURIComponent(asof)}`),
          req(`${GST_API}/audit-log`).catch(() => ({ logs: [] }))
        ]);
        rows = listRes.classifications || [];
        auditLogs = auditRes.logs || [];
        perms = listRes.permissions || {};
        $(root, '[data-action="new"]').hidden = !perms.canCreate;
        draw();
        setStatus(root, `Loaded ${rows.length} GST classification(s).`, "success");
      } catch (e) {
        setStatus(root, e.message, "error");
      }
    }

    clsForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(clsForm, "[data-save-cls]");
      b.disabled = true;
      const fd = new FormData(clsForm);
      const payload = Object.fromEntries(fd.entries());
      payload.is_active = payload.is_active === "true";
      try {
        if (editing) {
          delete payload.gst_rate;
          delete payload.cgst_rate;
          delete payload.sgst_rate;
          delete payload.igst_rate;
          delete payload.cess_rate;
          await req(`${GST_API}/${editing.id}`, payload, "PATCH");
        } else {
          await req(GST_API, payload, "POST");
        }
        clsModal.hidden = true;
        await load();
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    rateForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(rateForm, "[data-save-rate]");
      b.disabled = true;
      const fd = new FormData(rateForm);
      const payload = Object.fromEntries(fd.entries());
      const clsId = payload.gst_classification_id;
      try {
        const d = await req(`${GST_API}/${clsId}/rates`, payload, "POST");
        rateModal.hidden = true;
        await load();
        setStatus(root, d.message || "Rate record added.", "success");
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.tab) { tab = b.dataset.tab; draw(); return; }
      if (b.dataset.action === "new") { openClsModal(null); return; }
      if (b.dataset.action === "refresh") { load(); return; }
      if (b.dataset.action === "close-cls") { clsModal.hidden = true; return; }
      if (b.dataset.action === "close-rate") { rateModal.hidden = true; return; }
      if (b.dataset.action === "csv") {
        exportCsv(
          `RAJA-ERP-GST-001-${fy()}.csv`,
          ["classification_code", "classification_name", "supply_nature", "transaction_nature", "gst_treatment", "hsn_code", "sac_code", "gst_rate", "cgst_rate", "sgst_rate", "igst_rate", "cess_rate", "rcm_applicable", "itc_eligibility", "section_17_5_applicable", "tax_liability", "applicable_invoice_type", "effective_from", "effective_to"],
          filtered()
        );
        return;
      }
      if (b.dataset.edit) {
        const item = rows.find(x => String(x.id) === String(b.dataset.edit));
        if (item) openClsModal(item);
        return;
      }
      if (b.dataset.addRate) {
        const item = rows.find(x => String(x.id) === String(b.dataset.addRate));
        if (item) openRateModal(item);
        return;
      }
      if (b.dataset.toggleId) {
        b.disabled = true;
        try {
          await req(`${GST_API}/${b.dataset.toggleId}/status`, { is_active: b.dataset.next === "true" }, "POST");
          await load();
        } catch (e) {
          setStatus(root, e.message, "error");
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches('[data-f="asof"]')) { load(); return; }
      if (ev.target.matches("[data-f]")) draw();
    });
    root.addEventListener("input", ev => {
      if (ev.target.matches('[data-f="q"]')) draw();
    });

    load();
  }

  // =========================================================
  // MODULE 2: PURCHASE & SALES VOUCHERS (GST INTEGRATED)
  // =========================================================
  function renderVoucherModule(host, initialMode = "PURCHASE") {
    if (!cid()) {
      host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company and financial year first.</p></section>';
      return;
    }

    const id = uid("vch");
    let mode = String(initialMode || "PURCHASE").toUpperCase() === "SALES" ? "SALES" : "PURCHASE";
    let tab = "entry";
    let ledgers = [];
    let classifications = [];
    let vouchers = [];
    let gstTxRows = [];
    let states = FALLBACK_STATES;
    let lastCalc = null;
    let lines = [{ ledger_id: "", gst_classification_id: "", taxable_value: "", rcm_override: "", itc_eligibility_override: "", itc_claim_pct: "" }];

    host.innerHTML = `
      <section class="gst-shell" id="${id}">
        <header class="gst-header">
          <div>
            <div class="gst-kicker">05 FINANCE &amp; TAX COMPLIANCE · GST VOUCHERS</div>
            <h2><span data-vch-heading>${mode === "PURCHASE" ? "Purchase Voucher" : "Sales Voucher"}</span> <small data-vch-tcode>${mode === "PURCHASE" ? "VCH-PUR" : "VCH-SAL"}</small></h2>
            <p>FY ${esc(fy())} · Auto-fetches Ledger GST Classification, allows line override, validates GSTIN, RCM &amp; ITC independently, and posts balanced Dr/Cr entries</p>
          </div>
          <div class="gst-header-actions">
            <div class="gst-mode-switch">
              <button type="button" data-mode="PURCHASE" class="${mode === "PURCHASE" ? "is-active" : ""}">Purchase (VCH-PUR)</button>
              <button type="button" data-mode="SALES" class="${mode === "SALES" ? "is-active" : ""}">Sales (VCH-SAL)</button>
            </div>
            <button type="button" class="gst-btn" data-action="refresh">↻ Refresh</button>
          </div>
        </header>

        <nav class="gst-tabs" role="tablist">
          <button type="button" class="gst-tab is-active" data-tab="entry">01 · Voucher Entry</button>
          <button type="button" class="gst-tab" data-tab="list">02 · Posted Vouchers <span class="gst-tab-count" data-tc="vouchers">0</span></button>
          <button type="button" class="gst-tab" data-tab="register">03 · GST Transaction Register <span class="gst-tab-count" data-tc="register">0</span></button>
        </nav>

        <div class="gst-status" data-gst-status role="status"></div>

        <div data-tab-body="entry">
          <div class="gst-panel">
            <div class="gst-panel-head">
              <span data-entry-title>NEW ${mode} VOUCHER · GST CALCULATION &amp; DOUBLE-ENTRY</span>
              <span>Effective rate resolved strictly by Voucher Date</span>
            </div>
            <form data-vch-form class="gst-form-card" autocomplete="off">
              <div class="gst-sec-title">1 · Header &amp; Party / Place of Supply</div>
              <div class="gst-grid">
                <div class="gst-field">
                  <label>Voucher Date *</label>
                  <input type="date" name="voucher_date" required value="${todayIso()}">
                </div>
                <div class="gst-field">
                  <label>Invoice Number *</label>
                  <input type="text" name="invoice_number" required maxlength="64" placeholder="e.g. INV-2026-001">
                </div>
                <div class="gst-field">
                  <label>Invoice Date *</label>
                  <input type="date" name="invoice_date" required value="${todayIso()}">
                </div>
                <div class="gst-field">
                  <label data-party-ledger-label>${mode === "PURCHASE" ? "Supplier Payable Ledger *" : "Customer Receivable Ledger *"}</label>
                  <select name="party_ledger_id" required></select>
                </div>
                <div class="gst-field">
                  <label>Party Name</label>
                  <input type="text" name="party_name" maxlength="180" placeholder="Vendor / Customer legal name">
                </div>
                <div class="gst-field">
                  <label>Party GSTIN (Optional for Unreg.)</label>
                  <input type="text" name="party_gstin" maxlength="15" style="text-transform:uppercase;" placeholder="e.g. 19AAHCR1234F1Z5">
                  <div class="gst-field-hint" data-gstin-hint></div>
                </div>
                <div class="gst-field">
                  <label>Supplier State</label>
                  <select name="supplier_state_code"></select>
                </div>
                <div class="gst-field">
                  <label>Place of Supply State *</label>
                  <select name="place_of_supply_state_code" required></select>
                </div>
                <div class="gst-field gst-span-4">
                  <label>Narration</label>
                  <input type="text" name="narration" maxlength="1000" placeholder="Invoice description / trip reference…">
                </div>
              </div>

              <div class="gst-sec-title" style="display:flex;justify-content:space-between;align-items:center;">
                <span>2 · Voucher Lines (Auto-Fetch Ledger Default GST · Override Supported)</span>
                <button type="button" class="gst-btn gst-btn-sm" data-action="add-line">＋ Add Line</button>
              </div>
              <div class="gst-table-wrap" style="max-height:260px;">
                <table class="gst-table gst-lines-table">
                  <thead>
                    <tr>
                      <th style="width:36px;">#</th>
                      <th style="width:240px;">Posting Ledger *</th>
                      <th style="width:250px;">GST Classification (Auto / Override) *</th>
                      <th style="width:120px;">Taxable Value *</th>
                      <th style="width:105px;">RCM (If Cond.)</th>
                      <th style="width:130px;">ITC Override</th>
                      <th style="width:80px;">Claim %</th>
                      <th style="width:42px;"></th>
                    </tr>
                  </thead>
                  <tbody data-lines-body></tbody>
                </table>
              </div>

              <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap;">
                <button type="button" class="gst-btn" data-action="calculate">⇄ Calculate Tax &amp; Preview Entries</button>
                <button type="submit" class="gst-btn gst-btn-success" data-action="post">✓ Post Voucher &amp; Save GST Details</button>
              </div>

              <div data-preview-host></div>
            </form>
          </div>
        </div>

        <div data-tab-body="list" hidden>
          <div class="gst-panel">
            <div class="gst-panel-head">
              <span data-vch-list-title>POSTED ${mode} VOUCHERS</span>
              <span data-vch-list-count>0 vouchers</span>
            </div>
            <div class="gst-table-wrap" data-vch-list-host></div>
          </div>
        </div>

        <div data-tab-body="register" hidden>
          <div class="gst-panel">
            <div class="gst-panel-head">
              <span>GST TRANSACTION DETAIL REGISTER (GSTR-1 / 3B / 2B RECON READY)</span>
              <div style="display:flex;gap:8px;align-items:center;">
                <span data-reg-count>0 rows</span>
                <button type="button" class="gst-btn gst-btn-sm" data-action="export-reg">↓ Export CSV</button>
              </div>
            </div>
            <div class="gst-table-wrap" data-reg-host></div>
          </div>
        </div>

        <!-- VOUCHER DETAIL MODAL -->
        <div class="gst-modal" data-vdetail-modal hidden>
          <div class="gst-modal-card" role="dialog" aria-modal="true">
            <div class="gst-modal-head">
              <div>
                <div class="gst-kicker">VOUCHER POSTING &amp; GST DETAILS</div>
                <h3 data-vdetail-title>Voucher Detail</h3>
              </div>
              <button type="button" class="gst-close" data-action="close-vdetail" aria-label="Close">×</button>
            </div>
            <div class="gst-modal-body" data-vdetail-body></div>
            <div class="gst-modal-foot">
              <button type="button" class="gst-btn" data-action="close-vdetail">Close</button>
            </div>
          </div>
        </div>
      </section>
    `;

    const root = document.getElementById(id);
    const form = $(root, "[data-vch-form]");
    const linesBody = $(root, "[data-lines-body]");
    const previewHost = $(root, "[data-preview-host]");
    const detailModal = $(root, "[data-vdetail-modal]");

    function stateOpts(sel) {
      return '<option value="">Select state…</option>' +
        Object.entries(states).sort((a, b) => a[0].localeCompare(b[0]))
          .map(([c, n]) => `<option value="${esc(c)}" ${sel === c ? "selected" : ""}>${esc(c)} · ${esc(n)}</option>`).join("");
    }

    function postingLedgerOpts(selectedId, filterParty = false) {
      let pool = ledgers.filter(a => !a.is_group && a.status === "ACTIVE");
      if (filterParty) {
        const pref = mode === "PURCHASE"
          ? pool.filter(a => a.account_type === "LIABILITY" || a.sub_ledger_type === "VENDOR")
          : pool.filter(a => a.account_type === "ASSET" || a.sub_ledger_type === "CUSTOMER");
        if (pref.length) pool = pref;
      }
      return '<option value="">Select ledger…</option>' +
        pool.map(a => `<option value="${esc(a.id)}" ${String(selectedId) === String(a.id) ? "selected" : ""}>${esc(a.gl_code)} · ${esc(a.account_name)}</option>`).join("");
    }

    function classOpts(selectedId, ledgerObj = null) {
      const active = classifications.filter(c => c.is_active);
      const mappedIds = new Set((ledgerObj?.gst_mappings || []).map(m => String(m.gst_classification_id)));
      return '<option value="">Select GST classification…</option>' +
        active.map(c => {
          const tag = mappedIds.has(String(c.id)) ? " [Mapped]" : "";
          const rateTxt = c.gst_rate !== null && c.gst_rate !== undefined ? ` · ${Number(c.gst_rate)}%` : "";
          const rcmTxt = c.rcm_applicable === "YES" ? " · RCM" : "";
          return `<option value="${esc(c.id)}" ${String(selectedId) === String(c.id) ? "selected" : ""}>${esc(c.classification_code)} · ${esc(c.classification_name)}${rateTxt}${rcmTxt}${tag}</option>`;
        }).join("");
    }

    function renderLines() {
      linesBody.innerHTML = lines.map((ln, idx) => {
        const lObj = ledgers.find(a => String(a.id) === String(ln.ledger_id)) || null;
        return `
          <tr data-line-idx="${idx}">
            <td class="gst-center">${idx + 1}</td>
            <td><select data-lf="ledger_id">${postingLedgerOpts(ln.ledger_id, false)}</select></td>
            <td><select data-lf="gst_classification_id">${classOpts(ln.gst_classification_id, lObj)}</select></td>
            <td><input type="number" step="0.01" min="0" data-lf="taxable_value" value="${esc(ln.taxable_value)}" placeholder="0.00"></td>
            <td>
              <select data-lf="rcm_override">
                <option value="" ${ln.rcm_override === "" ? "selected" : ""}>Auto</option>
                <option value="YES" ${ln.rcm_override === "YES" ? "selected" : ""}>YES</option>
                <option value="NO" ${ln.rcm_override === "NO" ? "selected" : ""}>NO</option>
              </select>
            </td>
            <td>
              <select data-lf="itc_eligibility_override" ${mode === "SALES" ? "disabled" : ""}>
                <option value="" ${ln.itc_eligibility_override === "" ? "selected" : ""}>Auto Eval</option>
                ${ITC_OPTIONS.map(x => `<option value="${x}" ${ln.itc_eligibility_override === x ? "selected" : ""}>${x}</option>`).join("")}
              </select>
            </td>
            <td><input type="number" step="1" min="0" max="100" data-lf="itc_claim_pct" value="${esc(ln.itc_claim_pct)}" placeholder="Auto" ${mode === "SALES" ? "disabled" : ""}></td>
            <td class="gst-center">${lines.length > 1 ? `<button type="button" class="gst-btn gst-btn-sm gst-btn-danger" data-del-line="${idx}">×</button>` : ""}</td>
          </tr>`;
      }).join("");
    }

    function renderPreview(calc) {
      if (!calc) { previewHost.innerHTML = ""; return; }
      const balanced = Math.abs(Number(calc.total_debit) - Number(calc.total_credit)) <= 0.01;
      previewHost.innerHTML = `
        <div class="gst-preview-grid">
          <div class="gst-summary-box">
            <div class="gst-sec-title" style="margin-top:0;">Tax Summary · <span class="gst-badge ${badgeClass(calc.supply_scope)}">${esc(labelize(calc.supply_scope))}</span></div>
            <div class="gst-summary-row"><span>Taxable Total</span><b>₹ ${fmtMoney(calc.taxable_total)}</b></div>
            <div class="gst-summary-row"><span>CGST Total</span><b>₹ ${fmtMoney(calc.cgst_total)}</b></div>
            <div class="gst-summary-row"><span>SGST Total</span><b>₹ ${fmtMoney(calc.sgst_total)}</b></div>
            <div class="gst-summary-row"><span>IGST Total</span><b>₹ ${fmtMoney(calc.igst_total)}</b></div>
            <div class="gst-summary-row"><span>Cess Total</span><b>₹ ${fmtMoney(calc.cess_total)}</b></div>
            ${calc.rcm_tax_total > 0 ? `<div class="gst-summary-row"><span>RCM Tax Payable by Recipient</span><b>₹ ${fmtMoney(calc.rcm_tax_total)}</b></div>` : ""}
            <div class="gst-summary-row"><span>Party ${mode === "PURCHASE" ? "Payable" : "Receivable"}</span><b>₹ ${fmtMoney(calc.invoice_total)}</b></div>
            <div class="gst-sec-title" style="margin-top:10px;">ITC &amp; GSTIN Evaluation</div>
            <ul class="gst-reason-list">
              <li><strong>GSTIN:</strong> <span class="gst-badge ${badgeClass(calc.party_gstin_validation?.status)}">${esc(calc.party_gstin_validation?.status)}</span> ${esc(calc.party_gstin_validation?.reason)}</li>
              ${(calc.lines || []).map(l => `<li><strong>Line ${l.line_no} (${esc(l.classification_code)}${l.override_applied ? " · OVERRIDE" : ""}):</strong> <span class="gst-badge ${badgeClass(l.itc_eligibility)}">${esc(l.itc_eligibility)}</span> Claim ₹ ${fmtMoney(l.itc_claimed_amount)} — ${esc(l.itc_decision_reason)}</li>`).join("")}
            </ul>
          </div>
          <div class="gst-summary-box">
            <div class="gst-sec-title" style="margin-top:0;">Double-Entry GL Postings · <span class="gst-badge ${balanced ? "gst-b-active" : "gst-b-inactive"}">${balanced ? "BALANCED" : "IMBALANCED"}</span></div>
            <table class="gst-table" style="min-width:0;font-size:12px;">
              <thead>
                <tr>
                  <th>Ledger</th>
                  <th>Type</th>
                  <th class="gst-num">Debit (₹)</th>
                  <th class="gst-num">Credit (₹)</th>
                </tr>
              </thead>
              <tbody>
                ${(calc.postings || []).map(p => `
                  <tr>
                    <td><span class="gst-code">${esc(p.gl_code)}</span> ${esc(p.account_name)}</td>
                    <td><span class="gst-badge gst-b-neutral">${esc(p.posting_type)}</span></td>
                    <td class="gst-num">${p.debit_amount > 0 ? fmtMoney(p.debit_amount) : "—"}</td>
                    <td class="gst-num">${p.credit_amount > 0 ? fmtMoney(p.credit_amount) : "—"}</td>
                  </tr>`).join("")}
                <tr style="background:#eef3f8;font-weight:800;">
                  <td colspan="2">TOTAL</td>
                  <td class="gst-num">₹ ${fmtMoney(calc.total_debit)}</td>
                  <td class="gst-num">₹ ${fmtMoney(calc.total_credit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>`;
    }

    function renderLists() {
      const filteredVch = vouchers.filter(v => v.voucher_type === mode);
      $(root, '[data-tc="vouchers"]').textContent = vouchers.length;
      $(root, '[data-tc="register"]').textContent = gstTxRows.length;
      $(root, "[data-vch-list-title]").textContent = `POSTED ${mode} VOUCHERS`;
      $(root, "[data-vch-list-count]").textContent = `${filteredVch.length} vouchers`;
      $(root, "[data-vch-list-host]").innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th>Voucher No</th>
              <th>Date</th>
              <th>Invoice No</th>
              <th>Party</th>
              <th>GSTIN</th>
              <th>Scope</th>
              <th class="gst-num">Taxable</th>
              <th class="gst-num">CGST</th>
              <th class="gst-num">SGST</th>
              <th class="gst-num">IGST</th>
              <th class="gst-num">RCM Tax</th>
              <th class="gst-num">Party Total</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filteredVch.map(v => `
              <tr>
                <td class="gst-code">${esc(v.voucher_no)}</td>
                <td>${esc(fmtDate(v.voucher_date))}</td>
                <td>${esc(v.invoice_number)}</td>
                <td>${esc(v.party_name || v.party_ledger_name)}</td>
                <td class="gst-code">${esc(v.party_gstin || "UNREG")}</td>
                <td class="gst-center"><span class="gst-badge ${badgeClass(v.supply_scope)}">${esc(labelize(v.supply_scope))}</span></td>
                <td class="gst-num">${fmtMoney(v.taxable_total)}</td>
                <td class="gst-num">${fmtMoney(v.cgst_total)}</td>
                <td class="gst-num">${fmtMoney(v.sgst_total)}</td>
                <td class="gst-num">${fmtMoney(v.igst_total)}</td>
                <td class="gst-num">${fmtMoney(v.rcm_tax_total)}</td>
                <td class="gst-num"><strong>${fmtMoney(v.invoice_total)}</strong></td>
                <td class="gst-center"><span class="gst-badge ${badgeClass(v.status)}">${esc(v.status)}</span></td>
                <td>
                  <div class="gst-actions">
                    <button type="button" data-view-vch="${esc(v.id)}">View</button>
                    ${v.status === "POSTED" ? `<button type="button" data-cancel-vch="${esc(v.id)}">Cancel</button>` : ""}
                  </div>
                </td>
              </tr>`).join("") || `<tr><td colspan="14" class="gst-empty-cell">No ${mode.toLowerCase()} vouchers posted yet.</td></tr>`}
          </tbody>
        </table>`;

      $(root, "[data-reg-count]").textContent = `${gstTxRows.length} rows`;
      $(root, "[data-reg-host]").innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Voucher No</th>
              <th>Invoice No</th>
              <th>GSTIN</th>
              <th>GL Code</th>
              <th>Classification</th>
              <th>HSN/SAC</th>
              <th class="gst-num">Taxable</th>
              <th class="gst-num">Rate %</th>
              <th class="gst-num">CGST</th>
              <th class="gst-num">SGST</th>
              <th class="gst-num">IGST</th>
              <th>RCM</th>
              <th>ITC</th>
              <th class="gst-num">ITC Claimed</th>
              <th>POS</th>
              <th>2B Status</th>
            </tr>
          </thead>
          <tbody>
            ${gstTxRows.map(t => `
              <tr>
                <td style="white-space:nowrap;">${esc(fmtDate(t.transaction_date))}</td>
                <td class="gst-center">${esc(t.voucher_type)}</td>
                <td class="gst-code">${esc(t.voucher_no)}</td>
                <td>${esc(t.invoice_number)}</td>
                <td class="gst-code">${esc(t.counterparty_gstin || "UNREG")}</td>
                <td class="gst-code">${esc(t.gl_code)}</td>
                <td>${esc(t.classification_code)} ${t.override_applied ? '<span class="gst-badge gst-b-restricted">OVR</span>' : ""}</td>
                <td class="gst-code">${esc(t.hsn_sac_code || "—")}</td>
                <td class="gst-num">${fmtMoney(t.taxable_value)}</td>
                <td class="gst-num">${Number(t.gst_rate)}%</td>
                <td class="gst-num">${fmtMoney(t.cgst_amount)}</td>
                <td class="gst-num">${fmtMoney(t.sgst_amount)}</td>
                <td class="gst-num">${fmtMoney(t.igst_amount)}</td>
                <td class="gst-center"><span class="gst-badge ${badgeClass(t.rcm_status)}">${esc(t.rcm_status)}</span></td>
                <td class="gst-center"><span class="gst-badge ${badgeClass(t.itc_eligibility)}">${esc(t.itc_eligibility)}</span></td>
                <td class="gst-num">${fmtMoney(t.itc_claimed_amount)}</td>
                <td style="white-space:nowrap;font-size:11.5px;">${esc(t.place_of_supply)}</td>
                <td class="gst-center"><span class="gst-badge gst-b-neutral">${esc(t.gstr2b_match_status)}</span></td>
              </tr>`).join("") || `<tr><td colspan="18" class="gst-empty-cell">No GST transaction detail rows posted yet.</td></tr>`}
          </tbody>
        </table>`;
    }

    function syncModeUi() {
      $(root, "[data-vch-heading]").textContent = mode === "PURCHASE" ? "Purchase Voucher" : "Sales Voucher";
      $(root, "[data-vch-tcode]").textContent = mode === "PURCHASE" ? "VCH-PUR" : "VCH-SAL";
      $(root, "[data-entry-title]").textContent = `NEW ${mode} VOUCHER · GST CALCULATION & DOUBLE-ENTRY`;
      $(root, "[data-party-ledger-label]").textContent = mode === "PURCHASE" ? "Supplier Payable Ledger *" : "Customer Receivable Ledger *";
      root.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("is-active", b.dataset.mode === mode));
      const curParty = form.elements.party_ledger_id.value;
      form.elements.party_ledger_id.innerHTML = postingLedgerOpts(curParty, true);
      lastCalc = null;
      previewHost.innerHTML = "";
      renderLines();
      renderLists();
    }

    function buildPayload() {
      return {
        voucher_type: mode,
        voucher_date: form.elements.voucher_date.value,
        invoice_number: form.elements.invoice_number.value.trim(),
        invoice_date: form.elements.invoice_date.value,
        party_ledger_id: form.elements.party_ledger_id.value,
        party_name: form.elements.party_name.value.trim(),
        party_gstin: form.elements.party_gstin.value.trim().toUpperCase(),
        supplier_state_code: form.elements.supplier_state_code.value,
        place_of_supply_state_code: form.elements.place_of_supply_state_code.value,
        narration: form.elements.narration.value.trim(),
        lines: lines.map(l => ({
          ledger_id: l.ledger_id,
          gst_classification_id: l.gst_classification_id,
          taxable_value: Number(l.taxable_value || 0),
          rcm_override: l.rcm_override || "",
          itc_eligibility_override: l.itc_eligibility_override || "",
          itc_claim_pct: l.itc_claim_pct === "" ? undefined : Number(l.itc_claim_pct)
        }))
      };
    }

    async function load() {
      try {
        const [glRes, clsRes, vchRes, regRes] = await Promise.all([
          req(`${GL_API}?status=ACTIVE`),
          req(`${GST_API}?status=ALL`),
          req(VCH_API),
          req(`${VCH_API}/gst-register`)
        ]);
        ledgers = glRes.accounts || [];
        classifications = clsRes.classifications || [];
        if (clsRes.states) states = clsRes.states;
        vouchers = vchRes.vouchers || [];
        gstTxRows = regRes.transactions || [];

        const prevSup = form.elements.supplier_state_code.value || "19";
        const prevPos = form.elements.place_of_supply_state_code.value || "19";
        form.elements.supplier_state_code.innerHTML = stateOpts(prevSup);
        form.elements.place_of_supply_state_code.innerHTML = stateOpts(prevPos);
        syncModeUi();
        const hint = checkGstinHint(form.elements.party_gstin.value);
        const hEl = $(root, "[data-gstin-hint]");
        hEl.textContent = hint.text;
        hEl.className = "gst-field-hint " + hint.cls;
      } catch (e) {
        setStatus(root, e.message, "error");
      }
    }

    async function calculatePreview() {
      try {
        const d = await req(`${VCH_API}/calculate`, buildPayload(), "POST");
        lastCalc = d.calculation;
        renderPreview(lastCalc);
        setStatus(root, `Calculated: Dr ₹ ${fmtMoney(lastCalc.total_debit)} = Cr ₹ ${fmtMoney(lastCalc.total_credit)} (${labelize(lastCalc.supply_scope)}).`, "success");
      } catch (e) {
        setStatus(root, e.message, "error");
      }
    }

    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const btn = $(form, '[data-action="post"]');
      btn.disabled = true;
      try {
        const d = await req(VCH_API, buildPayload(), "POST");
        setStatus(root, d.message || "Voucher posted.", "success");
        lastCalc = d.calculation;
        renderPreview(lastCalc);
        form.elements.invoice_number.value = "";
        form.elements.narration.value = "";
        await load();
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    form.elements.party_gstin.addEventListener("input", () => {
      const hint = checkGstinHint(form.elements.party_gstin.value);
      const hEl = $(root, "[data-gstin-hint]");
      hEl.textContent = hint.text;
      hEl.className = "gst-field-hint " + hint.cls;
      if (hint.stateCode) {
        if (mode === "PURCHASE") form.elements.supplier_state_code.value = hint.stateCode;
        else form.elements.place_of_supply_state_code.value = hint.stateCode;
      }
    });

    linesBody.addEventListener("change", ev => {
      const tr = ev.target.closest("tr[data-line-idx]");
      if (!tr) return;
      const idx = Number(tr.dataset.lineIdx);
      const key = ev.target.dataset.lf;
      if (!key) return;
      lines[idx][key] = ev.target.value;
      if (key === "ledger_id") {
        // Auto-fetch Ledger default GST classification
        const lObj = ledgers.find(a => String(a.id) === String(ev.target.value));
        lines[idx].gst_classification_id = lObj?.default_gst_classification_id ? String(lObj.default_gst_classification_id) : "";
        renderLines();
      }
    });
    linesBody.addEventListener("input", ev => {
      const tr = ev.target.closest("tr[data-line-idx]");
      if (!tr) return;
      const idx = Number(tr.dataset.lineIdx);
      const key = ev.target.dataset.lf;
      if (key) lines[idx][key] = ev.target.value;
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.mode) { mode = b.dataset.mode; syncModeUi(); return; }
      if (b.dataset.tab) {
        tab = b.dataset.tab;
        root.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("is-active", x.dataset.tab === tab));
        root.querySelectorAll("[data-tab-body]").forEach(x => { x.hidden = x.dataset.tabBody !== tab; });
        return;
      }
      if (b.dataset.action === "refresh") { load(); return; }
      if (b.dataset.action === "add-line") {
        lines.push({ ledger_id: "", gst_classification_id: "", taxable_value: "", rcm_override: "", itc_eligibility_override: "", itc_claim_pct: "" });
        renderLines();
        return;
      }
      if (b.dataset.delLine !== undefined) {
        lines.splice(Number(b.dataset.delLine), 1);
        renderLines();
        return;
      }
      if (b.dataset.action === "calculate") { calculatePreview(); return; }
      if (b.dataset.action === "close-vdetail") { detailModal.hidden = true; return; }
      if (b.dataset.action === "export-reg") {
        exportCsv(
          `RAJA-ERP-GST-TX-REGISTER-${fy()}.csv`,
          ["transaction_date", "voucher_type", "voucher_no", "invoice_number", "counterparty_gstin", "gl_code", "classification_code", "hsn_sac_code", "taxable_value", "gst_rate", "cgst_amount", "sgst_amount", "igst_amount", "cess_amount", "rcm_status", "itc_eligibility", "itc_claimed_amount", "place_of_supply", "supply_scope", "gstr2b_match_status"],
          gstTxRows
        );
        return;
      }
      if (b.dataset.viewVch) {
        try {
          const d = await req(`${VCH_API}/${b.dataset.viewVch}`);
          $(root, "[data-vdetail-title]").textContent = `${d.voucher.voucher_no} · ${d.voucher.voucher_type}`;
          $(root, "[data-vdetail-body]").innerHTML = `
            <div class="gst-grid" style="margin-bottom:10px;font-size:12.5px;">
              <div><strong>Invoice:</strong> ${esc(d.voucher.invoice_number)} (${esc(fmtDate(d.voucher.invoice_date))})</div>
              <div><strong>Party:</strong> ${esc(d.voucher.party_name)}</div>
              <div><strong>GSTIN:</strong> ${esc(d.voucher.party_gstin || "UNREG")}</div>
              <div><strong>Scope:</strong> <span class="gst-badge ${badgeClass(d.voucher.supply_scope)}">${esc(labelize(d.voucher.supply_scope))}</span></div>
            </div>
            <div class="gst-sec-title">GL Double-Entry Postings</div>
            <table class="gst-table" style="min-width:0;margin-bottom:12px;">
              <thead><tr><th>#</th><th>GL Code</th><th>Account</th><th>Type</th><th class="gst-num">Debit</th><th class="gst-num">Credit</th></tr></thead>
              <tbody>${(d.postings || []).map(p => `<tr><td class="gst-center">${p.line_no}</td><td class="gst-code">${esc(p.gl_code)}</td><td>${esc(p.account_name)}</td><td>${esc(p.posting_type)}</td><td class="gst-num">${fmtMoney(p.debit_amount)}</td><td class="gst-num">${fmtMoney(p.credit_amount)}</td></tr>`).join("")}</tbody>
            </table>
            <div class="gst-sec-title">GST Transaction Details</div>
            <table class="gst-table" style="min-width:0;">
              <thead><tr><th>Classification</th><th>HSN/SAC</th><th class="gst-num">Taxable</th><th class="gst-num">Rate</th><th class="gst-num">Tax</th><th>RCM</th><th>ITC</th><th>Reason</th></tr></thead>
              <tbody>${(d.gstTransactions || []).map(t => `<tr><td class="gst-code">${esc(t.classification_code)}</td><td>${esc(t.hsn_sac_code)}</td><td class="gst-num">${fmtMoney(t.taxable_value)}</td><td class="gst-num">${Number(t.gst_rate)}%</td><td class="gst-num">${fmtMoney(Number(t.cgst_amount) + Number(t.sgst_amount) + Number(t.igst_amount) + Number(t.cess_amount))}</td><td>${esc(t.rcm_status)}</td><td>${esc(t.itc_eligibility)}</td><td style="font-size:11.5px;">${esc(t.itc_decision_reason)}</td></tr>`).join("")}</tbody>
            </table>`;
          detailModal.hidden = false;
        } catch (e) {
          setStatus(root, e.message, "error");
        }
        return;
      }
      if (b.dataset.cancelVch) {
        b.disabled = true;
        try {
          const d = await req(`${VCH_API}/${b.dataset.cancelVch}/cancel`, {}, "POST");
          setStatus(root, d.message || "Voucher cancelled.", "warn");
          await load();
        } catch (e) {
          setStatus(root, e.message, "error");
        }
      }
    });

    load();
  }

  window.erpGstMaster = { render: renderGstMaster };
  window.erpVoucherModule = { render: renderVoucherModule };
})();
