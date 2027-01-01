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
  const OUTWARD_NATURE_OF_SUPPLY = [
    { code: "OUTWARD_TAXABLE", gstr3b: "3.1(a)", label: "(a) Outward Taxable Supplies (other than zero rated, nil rated and exempted)" },
    { code: "OUTWARD_ZERO_RATED", gstr3b: "3.1(b)", label: "(b) Outward Taxable Supplies (zero rated)" },
    { code: "OUTWARD_NIL_EXEMPT", gstr3b: "3.1(c)", label: "(c) Other Outward Supplies (Nil rated, exempted)" },
    { code: "OUTWARD_NON_GST", gstr3b: "3.1(e)", label: "(e) Non-GST Outward Supplies" }
  ];
  const INWARD_NATURE_OF_SUPPLY = [
    { code: "INWARD_TAXABLE", gstr3b: "4(A)(5)", label: "Inward Taxable Supplies (Regular)" },
    { code: "INWARD_RCM", gstr3b: "3.1(d)", label: "(d) Inward Supplies liable to Reverse Charge" },
    { code: "INWARD_IMPORT_GOODS", gstr3b: "4(A)(1)", label: "Import of Goods" },
    { code: "INWARD_IMPORT_SERVICES", gstr3b: "4(A)(2)", label: "Import of Services" },
    { code: "INWARD_ISD", gstr3b: "4(A)(4)", label: "Inward Supplies from ISD" },
    { code: "INWARD_EXEMPT_NIL", gstr3b: "5", label: "Exempt / Nil Rated Inward Supplies" },
    { code: "INWARD_NON_GST", gstr3b: "5", label: "Non-GST Inward Supplies" }
  ];
  const ZERO_RATED_CLASSIFICATIONS = [
    { code: "NOT_APPLICABLE", label: "Not Applicable" },
    { code: "WITH_PAYMENT_OF_TAX", label: "With Payment of Tax" },
    { code: "WITHOUT_PAYMENT_LUT_BOND", label: "Without Payment (LUT / Bond)" }
  ];
  const EXPORT_SEZ_CLASSIFICATIONS = [
    { code: "NOT_APPLICABLE", label: "Not Applicable (Domestic)" },
    { code: "EXPORT_GOODS", label: "Export of Goods" },
    { code: "EXPORT_SERVICES", label: "Export of Services" },
    { code: "SEZ_WITH_TAX", label: "SEZ Supply (With Tax)" },
    { code: "SEZ_WITHOUT_TAX", label: "SEZ Supply (Without Tax / LUT)" },
    { code: "DEEMED_EXPORT", label: "Deemed Export" }
  ];
  const RCM_OPTIONS = ["NO", "YES", "CONDITIONAL"];
  const ITC_AVAILABLE_CLASSIFICATIONS = [
    { code: "NOT_APPLICABLE", label: "Not Applicable" },
    { code: "IMPORT_OF_GOODS", label: "1. Import of Goods — 4(A)(1)" },
    { code: "IMPORT_OF_SERVICES", label: "2. Import of Services — 4(A)(2)" },
    { code: "INWARD_RCM", label: "3. Inward Supplies liable to RCM — 4(A)(3)" },
    { code: "INWARD_ISD", label: "4. Inward Supplies from ISD — 4(A)(4)" },
    { code: "ALL_OTHER_ITC", label: "5. All Other ITC — 4(A)(5)" }
  ];
  const ITC_OPTIONS = ["ELIGIBLE", "INELIGIBLE", "RESTRICTED", "PARTIAL"];
  const ITC_REVERSAL_CLASSIFICATIONS = [
    { code: "NONE", label: "None" },
    { code: "RULE_38", label: "1. Rule 38 of CGST Rules — 4(B)(1)" },
    { code: "RULE_42", label: "2. Rule 42 of CGST Rules — 4(B)(1)" },
    { code: "RULE_43", label: "3. Rule 43 of CGST Rules — 4(B)(1)" },
    { code: "SECTION_17_5", label: "4. Section 17(5) Blocked Credit — 4(D)(1)" },
    { code: "OTHER_REVERSAL", label: "5. Other ITC Reversal — 4(B)(2)" }
  ];
  const SEC175_OPTIONS = ["NO", "YES", "CONDITIONAL"];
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

  function httpFetch(path, opts) {
    return (window.erpPreviewDemo?.fetch || window.fetch)(path, opts);
  }

  async function req(path, body, method, signal) {
    const reqMethod = String(method || (body === undefined ? "GET" : "POST")).toUpperCase();
    const isGet = reqMethod === "GET" || reqMethod === "HEAD";
    const isPreview = !isGet && (String(body?.mode || "").toLowerCase() === "preview" || /preview|parse/i.test(String(path)));
    const isCommit = !isGet && !isPreview && (String(body?.mode || "").toLowerCase() === "commit" || /import|commit/i.test(String(path)));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
    const maxAttempts = isGet ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const h = { "x-company-id": cid(), "x-financial-year": fy() };
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      let timedOut = false;
      const timer = ctrl ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : null;
      const onCallerAbort = () => ctrl && ctrl.abort();
      if (signal && ctrl) {
        if (signal.aborted) ctrl.abort();
        else signal.addEventListener("abort", onCallerAbort, { once: true });
      }
      const o = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers: h };
      if (ctrl) o.signal = ctrl.signal;
      else if (signal) o.signal = signal;
      if (body !== undefined) {
        h["Content-Type"] = "application/json";
        o.body = JSON.stringify(body);
      }
      let r, raw;
      try {
        r = await httpFetch(path, o);
        raw = await r.text();
      } catch (e) {
        if (timedOut) {
          throw Error(isCommit
            ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
            : `Request timed out after ${Math.round(timeoutMs / 1000)} seconds. Database or server is busy — please try again.`);
        }
        if (e?.name === "AbortError") {
          throw Error("Request was cancelled.");
        }
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
        if (signal && ctrl) signal.removeEventListener("abort", onCallerAbort);
      }
      if (isGet && attempt < maxAttempts && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      let d = null;
      if (raw) {
        try { d = JSON.parse(raw); } catch { d = null; }
      }
      if (!d || typeof d !== "object") {
        if (r.status === 502 || r.status === 503 || r.status === 504) {
          throw Error(`Server temporarily unavailable (HTTP ${r.status}). Please retry in a few seconds.`);
        }
        throw Error(r.status === 404
          ? "Finance GST API endpoint not found (HTTP 404). Redeploy latest backend."
          : `Unexpected server response (HTTP ${r.status || "ERR"}).`);
      }
      if (!r.ok || !d.success) throw Error(d.message || `Request failed (HTTP ${r.status})`);
      return d;
    }
  }

  async function downloadBinary(path, fallbackName, body, method = "GET") {
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method, credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) {
      h["Content-Type"] = "application/json";
      o.body = JSON.stringify(body);
    }
    const r = await httpFetch(path, o);
    const ct = String(r.headers.get("content-type") || "").toLowerCase();
    if (!r.ok || (/\.xlsx$/i.test(fallbackName || "") && (ct.includes("application/json") || ct.includes("text/html")))) {
      let msg = `Download failed (HTTP ${r.status})`;
      if (ct.includes("application/json")) {
        try { const j = await r.json(); if (j?.message) msg = j.message; } catch {}
      }
      throw Error(msg);
    }
    const blob = await r.blob();
    if (!blob || !blob.size) throw Error("Downloaded Excel file is empty. Please retry.");
    const cd = r.headers.get("Content-Disposition") || "";
    const match = cd.match(/filename="?([^";]+)"?/i);
    const fname = match ? match[1] : fallbackName;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fname;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 10000);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(file);
    });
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
    if (v === "OUTWARD") return "gst-b-outward";
    if (v === "INWARD") return "gst-b-inward";
    return "gst-b-exempt";
  }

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
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }

  function natureLabel(dir, code) {
    const pool = dir === "OUTWARD" ? OUTWARD_NATURE_OF_SUPPLY : INWARD_NATURE_OF_SUPPLY;
    const hit = pool.find(x => x.code === code) || [...OUTWARD_NATURE_OF_SUPPLY, ...INWARD_NATURE_OF_SUPPLY].find(x => x.code === code);
    return hit ? hit.label : labelize(code);
  }

  function renderPagerHtml(pg, scope) {
    const page = Number(pg?.page || 1);
    const totalPages = Math.max(1, Number(pg?.totalPages || 1));
    const total = Number(pg?.total || 0);
    const limit = Number(pg?.limit || 25);
    const from = total ? (page - 1) * limit + 1 : 0;
    const to = Math.min(total, page * limit);
    return `
      <div class="gst-pager" data-pager="${esc(scope)}">
        <span>Showing ${from}–${to} of ${total} record(s)</span>
        <div class="gst-pager-controls">
          <label style="display:inline-flex;align-items:center;gap:4px;">Rows:
            <select data-page-size="${esc(scope)}">
              ${[25, 50, 100].map(n => `<option value="${n}" ${limit === n ? "selected" : ""}>${n}</option>`).join("")}
            </select>
          </label>
          <button type="button" class="gst-btn gst-btn-sm" data-page-nav="${esc(scope)}" data-dir="prev" ${page <= 1 ? "disabled" : ""}>‹ Prev</button>
          <span>Page ${page} / ${totalPages}</span>
          <button type="button" class="gst-btn gst-btn-sm" data-page-nav="${esc(scope)}" data-dir="next" ${page >= totalPages ? "disabled" : ""}>Next ›</button>
        </div>
      </div>`;
  }

  // Reusable client-side cache for /lookup (60s TTL) shared across Ledger Master, Vouchers, & future Product/Service Master
  const clientLookupCache = new Map();
  const CLIENT_CACHE_TTL = 60 * 1000;
  async function fetchLookup(direction = "") {
    const c = cid();
    const now = Date.now();
    const entry = clientLookupCache.get(c);
    let items;
    if (entry && (now - entry.ts) < CLIENT_CACHE_TTL) {
      items = entry.items;
    } else {
      const d = await req(`${GST_API}/lookup`);
      items = d.items || [];
      clientLookupCache.set(c, { ts: now, items });
    }
    if (!direction) return items;
    const dir = String(direction).toUpperCase();
    return items.filter(x => x.transaction_nature === dir || x.transaction_nature === "BOTH");
  }
  function invalidateLookup() {
    clientLookupCache.delete(cid());
  }

  // =========================================================
  // MODULE 1: GST-001 · GST CLASSIFICATION MASTER
  // Separated Outward / Inward sections, Excel I/O, Bulk Actions, Server Pagination
  // =========================================================
  function renderGstMaster(host, opts = {}) {
    if (!cid()) {
      host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company and financial year first.</p></section>';
      return;
    }
    if (!opts.legacy && window.erpGstTabsUI?.render) {
      window.erpGstTabsUI.render(host, () => renderGstMaster(host, { legacy: true }));
      return;
    }

    const id = uid("gstc");
    host.innerHTML = `
      <section class="gst-shell" id="${id}">
        <header class="gst-header">
          <div>
            <div class="gst-kicker">05 FINANCE &amp; TAX COMPLIANCE · GST-001</div>
            <h2>GST Classification <small>GST-001</small></h2>
            <p>FY ${esc(fy())} · Outward &amp; Inward separated per GSTR-3B · Effective-date GST rates · Reusable by Ledger, Product/Service &amp; Vouchers</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn gst-btn-primary" data-action="new">＋ New Classification</button>
            <button type="button" class="gst-btn" data-action="excel-template">↓ Template</button>
            <button type="button" class="gst-btn" data-action="excel-import">↑ Import Excel</button>
            <div class="gst-dd">
              <button type="button" class="gst-btn" data-action="excel-export-toggle">↓ Export Excel ▾</button>
              <div class="gst-dd-menu" data-export-menu hidden>
                <button type="button" data-export-scope="all">Export All Classifications</button>
                <button type="button" data-export-scope="filtered">Export Filtered View</button>
                <button type="button" data-export-scope="selected" data-export-sel-btn disabled>Export Selected (0)</button>
              </div>
            </div>
            <button type="button" class="gst-btn erp-refresh-circle-btn" data-action="refresh"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </div>
        </header>

        <nav class="gst-tabs" role="tablist">
          <button type="button" class="gst-tab is-active" data-tab="outward">01 · Outward Supply <span class="gst-tab-count" data-tc="outward">0</span></button>
          <button type="button" class="gst-tab" data-tab="inward">02 · Inward Supply <span class="gst-tab-count" data-tc="inward">0</span></button>
          <button type="button" class="gst-tab" data-tab="all">03 · All Classifications <span class="gst-tab-count" data-tc="all">0</span></button>
          <button type="button" class="gst-tab" data-tab="rates">04 · Effective-Date Rates</button>
          <button type="button" class="gst-tab" data-tab="audit">05 · Audit Trail</button>
        </nav>

        <div class="gst-status" data-gst-status role="status"></div>

        <div class="gst-metrics">
          <div><b data-kpi="total">0</b><span>Total Classifications</span></div>
          <div><b data-kpi="outward">0</b><span>Outward (3.1a/b/c/e)</span></div>
          <div><b data-kpi="inward">0</b><span>Inward (RCM / ITC)</span></div>
          <div><b data-kpi="active">0</b><span>Active Rules · <em style="font-style:normal;font-weight:700;" data-kpi-rcm>0</em> RCM</span></div>
        </div>

        <div class="gst-toolbar" data-toolbar="list">
          <label class="gst-search">⌕ <input type="search" placeholder="Search ID, name, HSN or SAC…" data-f="q"></label>
          <select data-f="supply">
            <option value="">All Goods / Services</option>
            ${SUPPLY_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}
          </select>
          <select data-f="status">
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <label style="font-size:12px;font-weight:700;color:#475569;display:inline-flex;align-items:center;gap:5px;">
            Rate as of <input type="date" data-f="asof" value="${todayIso()}">
          </label>
          <button type="button" class="gst-btn gst-btn-sm" data-action="select-all">Select All</button>
          <button type="button" class="gst-btn gst-btn-sm" data-action="deselect-all">Deselect All</button>
        </div>

        <div class="gst-bulk-bar" data-bulk-bar hidden>
          <span class="gst-bulk-info"><span data-bulk-count>0</span> record(s) selected</span>
          <div class="gst-bulk-actions">
            <button type="button" class="gst-btn gst-btn-sm" data-bulk-action="activate">✓ Activate</button>
            <button type="button" class="gst-btn gst-btn-sm" data-bulk-action="deactivate">⊘ Deactivate</button>
            <button type="button" class="gst-btn gst-btn-sm" data-bulk-action="export">↓ Export Selected</button>
            <button type="button" class="gst-btn gst-btn-sm gst-btn-danger" data-bulk-action="delete">✕ Bulk Delete</button>
            <button type="button" class="gst-btn gst-btn-sm" data-action="deselect-all">Clear</button>
          </div>
        </div>

        <div class="gst-panel">
          <div class="gst-panel-head">
            <span data-panel-title>GST-001 · OUTWARD SUPPLY CLASSIFICATIONS</span>
            <span data-panel-count>0 rows</span>
          </div>
          <div class="gst-table-wrap" data-view-host></div>
          <div data-pager-host></div>
        </div>

        <footer class="gst-footer">
          <span>TDS &amp; TCS remain maintained separately (TAX-01) · Transaction-level tax liability derived from RCM status</span>
          <span>Effective-date rates preserve historical vouchers · Cached lookup ready for Ledger &amp; Product/Service Master</span>
        </footer>

        <!-- MODAL: ADD / EDIT CLASSIFICATION (SEPARATE OUTWARD & INWARD SECTIONS) -->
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
                <div class="gst-dir-switch" role="group" aria-label="Supply Direction">
                  <button type="button" class="is-outward is-active" data-dir-btn="OUTWARD">↗ Outward Supply (Sales)</button>
                  <button type="button" class="is-inward" data-dir-btn="INWARD">↙ Inward Supply (Purchase / RCM / ITC)</button>
                </div>
                <input type="hidden" name="transaction_nature" value="OUTWARD">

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
                  <div class="gst-field">
                    <label>Supply Nature *</label>
                    <select name="supply_nature" required>${SUPPLY_NATURES.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field">
                    <label>HSN Code (Goods)</label>
                    <input name="hsn_code" maxlength="20" placeholder="e.g. 271019">
                  </div>
                  <div class="gst-field">
                    <label>SAC Code (Services)</label>
                    <input name="sac_code" maxlength="20" placeholder="e.g. 996511">
                  </div>
                  <div class="gst-field">
                    <label>Place of Supply Rule</label>
                    <select name="place_of_supply_treatment">${POS_TREATMENTS.map(x => `<option value="${x}">${labelize(x)}</option>`).join("")}</select>
                  </div>
                  <div class="gst-field gst-span-4">
                    <label>Description</label>
                    <textarea name="description" rows="2" maxlength="1000" placeholder="Legal scope, conditions, and usage guidance…"></textarea>
                  </div>
                </div>

                <!-- OUTWARD ONLY SECTION -->
                <div class="gst-dir-section is-outward" data-sec-outward>
                  <div class="gst-sec-title" style="color:#1e40af;">2 · Outward Supply Classification (GSTR-3B · No Inward RCM)</div>
                  <div class="gst-grid">
                    <div class="gst-field gst-span-2">
                      <label>Nature of Supply (GSTR-3B) *</label>
                      <select name="outward_nature_of_supply">
                        ${OUTWARD_NATURE_OF_SUPPLY.map(x => `<option value="${x.code}">${esc(x.gstr3b)} · ${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="gst-field">
                      <label>Zero Rated Classification</label>
                      <select name="zero_rated_classification">
                        ${ZERO_RATED_CLASSIFICATIONS.map(x => `<option value="${x.code}">${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="gst-field">
                      <label>Export / SEZ Classification</label>
                      <select name="export_sez_classification">
                        ${EXPORT_SEZ_CLASSIFICATIONS.map(x => `<option value="${x.code}">${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                  </div>
                  <div class="gst-field-hint" style="margin-top:4px;">Inward RCM and ITC fields are strictly excluded from Outward Supply classifications.</div>
                </div>

                <!-- INWARD ONLY SECTION -->
                <div class="gst-dir-section is-inward" data-sec-inward hidden>
                  <div class="gst-sec-title" style="color:#92400e;">2 · Inward Supply Classification (RCM · ITC Table 4A · Reversals vs Sec 17(5))</div>
                  <div class="gst-grid">
                    <div class="gst-field gst-span-2">
                      <label>Nature of Supply (Inward GSTR-3B) *</label>
                      <select name="inward_nature_of_supply">
                        ${INWARD_NATURE_OF_SUPPLY.map(x => `<option value="${x.code}">${esc(x.gstr3b)} · ${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="gst-field">
                      <label>Reverse Charge (RCM)</label>
                      <select name="rcm_applicable">${RCM_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                    </div>
                    <div class="gst-field">
                      <label>ITC Eligibility</label>
                      <select name="itc_eligibility">${ITC_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                    </div>
                    <div class="gst-field gst-span-2">
                      <label>ITC Available Classification (Table 4A)</label>
                      <select name="itc_available_classification">
                        ${ITC_AVAILABLE_CLASSIFICATIONS.map(x => `<option value="${x.code}">${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="gst-field">
                      <label>ITC Reversal Classification (4B)</label>
                      <select name="itc_reversal_classification">
                        ${ITC_REVERSAL_CLASSIFICATIONS.map(x => `<option value="${x.code}">${esc(x.label)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="gst-field">
                      <label>Section 17(5) Blocked Credit?</label>
                      <select name="section_17_5_applicable">${SEC175_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                    </div>
                    <div class="gst-field gst-span-4">
                      <label>ITC Restriction Reference / Law Note</label>
                      <input name="itc_restriction_reference" maxlength="400" placeholder="e.g. Rule 42 proportionate reversal for common inputs · distinct from Sec 17(5) blocked credit">
                    </div>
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
                </div>

                <div class="gst-sec-title">4 · Legal Reference &amp; Effective Period</div>
                <div class="gst-grid">
                  <div class="gst-field">
                    <label>CGST Act Section</label>
                    <input name="cgst_act_section" maxlength="80" placeholder="e.g. Sec 9(3), Sec 17(5)">
                  </div>
                  <div class="gst-field">
                    <label>CGST Rules</label>
                    <input name="cgst_rules" maxlength="80" placeholder="e.g. Rule 42, Rule 46">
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
                <h3>Add Rate Revision</h3>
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

        <!-- MODAL: EXCEL IMPORT WITH PREVIEW & ROW-WISE VALIDATION -->
        <div class="gst-modal" data-imp-modal hidden>
          <div class="gst-modal-card" role="dialog" aria-modal="true">
            <div class="gst-modal-head">
              <div>
                <div class="gst-kicker">GST-001 · EXCEL IMPORT PIPELINE</div>
                <h3>Import GST Classifications (.xlsx)</h3>
              </div>
              <button type="button" class="gst-close" data-action="close-imp" aria-label="Close">×</button>
            </div>
            <div class="gst-modal-body">
              <div class="gst-inline-note">
                Upload the official GST-001 Standard Excel Template. Every row is validated before import — invalid and duplicate rows are displayed separately and never silently ignored.
              </div>
              <div class="gst-imp-drop">
                <div style="font-weight:800;color:#174a78;">Select an Excel workbook (.xlsx, max 5 MB)</div>
                <input type="file" accept=".xlsx" data-imp-file>
                <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                  <button type="button" class="gst-btn" data-action="excel-template">↓ Download Standard Template</button>
                  <button type="button" class="gst-btn gst-btn-primary" data-action="imp-preview">Validate &amp; Preview</button>
                </div>
              </div>
              <div data-imp-result></div>
            </div>
            <div class="gst-modal-foot">
              <button type="button" class="gst-btn" data-action="close-imp">Close</button>
              <button type="button" class="gst-btn gst-btn-success" data-action="imp-commit" disabled>Import Valid Rows</button>
            </div>
          </div>
        </div>

        <!-- MODAL: BULK DELETE CONFIRMATION & PROTECTED RESULT -->
        <div class="gst-modal gst-confirm-modal" data-confirm-modal hidden>
          <div class="gst-modal-card gst-modal-sm" role="dialog" aria-modal="true">
            <div class="gst-modal-head">
              <div>
                <div class="gst-kicker" data-cf-kicker>CONFIRM ACTION</div>
                <h3 data-cf-title>Confirm Bulk Delete</h3>
              </div>
              <button type="button" class="gst-close" data-action="close-confirm" aria-label="Close">×</button>
            </div>
            <div class="gst-modal-body" data-cf-body></div>
            <div class="gst-modal-foot" data-cf-foot></div>
          </div>
        </div>
      </section>
    `;

    const root = document.getElementById(id);
    const viewHost = $(root, "[data-view-host]");
    const pagerHost = $(root, "[data-pager-host]");
    const exportMenu = $(root, "[data-export-menu]");
    const bulkBar = $(root, "[data-bulk-bar]");
    const clsModal = $(root, "[data-cls-modal]");
    const clsForm = $(root, "[data-cls-form]");
    const rateModal = $(root, "[data-rate-modal]");
    const rateForm = $(root, "[data-rate-form]");
    const impModal = $(root, "[data-imp-modal]");
    const impFileInput = $(root, "[data-imp-file]");
    const impResultHost = $(root, "[data-imp-result]");
    const impCommitBtn = $(root, '[data-action="imp-commit"]');
    const cfModal = $(root, "[data-confirm-modal]");

    let tab = "outward"; // outward | inward | all | rates | audit
    let rows = [];
    let pagination = { page: 1, limit: 25, total: 0, totalPages: 1 };
    let kpis = { total: 0, active: 0, outward: 0, inward: 0, rcm: 0 };
    let rateRows = [];
    let ratePage = { page: 1, limit: 50, total: 0, totalPages: 1 };
    let auditLogs = [];
    let auditPage = { page: 1, limit: 50, total: 0, totalPages: 1 };
    let perms = {};
    let editing = null;
    let selectedIds = new Set();
    let listAbort = null;
    let searchTimer = null;
    let impFileBase64 = "";
    let impPreviewData = null;

    function autoSplitRate(form) {
      const g = Number(form.elements.gst_rate.value);
      if (!Number.isFinite(g) || form.elements.gst_rate.value === "") return;
      const half = Math.round((g / 2) * 1000) / 1000;
      form.elements.cgst_rate.value = String(half);
      form.elements.sgst_rate.value = String(half);
      form.elements.igst_rate.value = String(g);
    }

    function setFormDirection(dir) {
      const d = dir === "INWARD" ? "INWARD" : "OUTWARD";
      clsForm.elements.transaction_nature.value = d;
      clsForm.querySelectorAll("[data-dir-btn]").forEach(b => b.classList.toggle("is-active", b.dataset.dirBtn === d));
      $(clsForm, "[data-sec-outward]").hidden = d !== "OUTWARD";
      $(clsForm, "[data-sec-inward]").hidden = d !== "INWARD";
    }

    clsForm.elements.gst_rate.addEventListener("input", () => autoSplitRate(clsForm));
    rateForm.elements.gst_rate.addEventListener("input", () => autoSplitRate(rateForm));
    clsForm.elements.inward_nature_of_supply.addEventListener("change", () => {
      if (clsForm.elements.inward_nature_of_supply.value === "INWARD_RCM") {
        clsForm.elements.rcm_applicable.value = "YES";
        clsForm.elements.itc_available_classification.value = "INWARD_RCM";
      }
    });
    clsForm.elements.section_17_5_applicable.addEventListener("change", () => {
      if (clsForm.elements.section_17_5_applicable.value === "YES") {
        clsForm.elements.itc_eligibility.value = "INELIGIBLE";
        clsForm.elements.itc_reversal_classification.value = "SECTION_17_5";
      }
    });
    clsForm.elements.itc_reversal_classification.addEventListener("change", () => {
      if (clsForm.elements.itc_reversal_classification.value === "SECTION_17_5") {
        clsForm.elements.section_17_5_applicable.value = "YES";
        clsForm.elements.itc_eligibility.value = "INELIGIBLE";
      }
    });

    function currentFilters() {
      return {
        q: $(root, '[data-f="q"]').value.trim(),
        supply_nature: $(root, '[data-f="supply"]').value,
        status: $(root, '[data-f="status"]').value || "ALL",
        as_of_date: $(root, '[data-f="asof"]').value || todayIso(),
        transaction_nature: tab === "outward" ? "OUTWARD" : (tab === "inward" ? "INWARD" : "")
      };
    }

    function updateBulkBar() {
      const n = selectedIds.size;
      $(root, "[data-bulk-count]").textContent = String(n);
      bulkBar.hidden = n === 0 || (tab === "rates" || tab === "audit");
      const selBtn = $(root, "[data-export-sel-btn]");
      if (selBtn) {
        selBtn.disabled = n === 0;
        selBtn.textContent = `Export Selected (${n})`;
      }
    }

    function updateKpis() {
      $(root, '[data-kpi="total"]').textContent = kpis.total ?? pagination.total ?? 0;
      $(root, '[data-kpi="outward"]').textContent = kpis.outward ?? 0;
      $(root, '[data-kpi="inward"]').textContent = kpis.inward ?? 0;
      $(root, '[data-kpi="active"]').textContent = kpis.active ?? 0;
      $(root, "[data-kpi-rcm]").textContent = kpis.rcm ?? 0;
      $(root, '[data-tc="outward"]').textContent = kpis.outward ?? 0;
      $(root, '[data-tc="inward"]').textContent = kpis.inward ?? 0;
      $(root, '[data-tc="all"]').textContent = kpis.total ?? 0;
    }

    function drawList() {
      const titleMap = {
        outward: `GST-001 · OUTWARD SUPPLY CLASSIFICATIONS (AS OF ${$(root, '[data-f="asof"]').value})`,
        inward: `GST-001 · INWARD SUPPLY CLASSIFICATIONS (AS OF ${$(root, '[data-f="asof"]').value})`,
        all: `GST-001 · ALL GST CLASSIFICATIONS (AS OF ${$(root, '[data-f="asof"]').value})`
      };
      $(root, "[data-panel-title]").textContent = titleMap[tab] || titleMap.all;
      $(root, "[data-panel-count]").textContent = `${pagination.total} total`;
      const allPageChecked = rows.length > 0 && rows.every(r => selectedIds.has(String(r.id)));
      const showOutCols = tab === "outward";
      const showInCols = tab === "inward";

      viewHost.innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th class="gst-center" style="width:34px;"><input type="checkbox" data-check-all ${allPageChecked ? "checked" : ""} aria-label="Select all on page"></th>
              <th>ID</th>
              <th>Classification Name</th>
              ${tab === "all" ? "<th>Direction</th>" : ""}
              <th>GSTR-3B</th>
              <th>Nature of Supply</th>
              <th>Supply</th>
              <th>HSN / SAC</th>
              <th class="gst-num">GST %</th>
              <th class="gst-num">C / S / I</th>
              ${showOutCols ? "<th>Zero Rated / Export</th>" : ""}
              ${showInCols ? "<th>RCM</th><th>ITC Available</th><th>ITC / Reversal</th><th>17(5)</th>" : ""}
              ${tab === "all" ? "<th>RCM</th><th>ITC / Rev</th>" : ""}
              <th>Effective</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(c => {
              const sid = String(c.id);
              const isSel = selectedIds.has(sid);
              const rateTxt = c.gst_rate === null || c.gst_rate === undefined
                ? '<span class="gst-muted">No rate</span>'
                : `${Number(c.gst_rate)}%`;
              const splitTxt = c.gst_rate !== null && c.gst_rate !== undefined
                ? `${Number(c.cgst_rate)} / ${Number(c.sgst_rate)} / ${Number(c.igst_rate)}`
                : "—";
              const revTag = c.itc_reversal_classification && c.itc_reversal_classification !== "NONE"
                ? `<br><span class="gst-badge ${c.itc_reversal_classification === "SECTION_17_5" ? "gst-b-sec175" : "gst-b-rev"}">${esc(labelize(c.itc_reversal_classification))}</span>`
                : "";
              const zrTxt = c.zero_rated_classification && c.zero_rated_classification !== "NOT_APPLICABLE"
                ? labelize(c.zero_rated_classification)
                : (c.export_sez_classification && c.export_sez_classification !== "NOT_APPLICABLE" ? labelize(c.export_sez_classification) : "—");
              return `
                <tr class="${c.is_active ? "" : "is-inactive"} ${isSel ? "is-selected" : ""}">
                  <td class="gst-center"><input type="checkbox" data-row-check="${esc(c.id)}" ${isSel ? "checked" : ""}></td>
                  <td class="gst-code">${esc(c.classification_code)}</td>
                  <td><strong>${esc(c.classification_name)}</strong>${c.notification_number ? `<br><span class="gst-muted" style="font-size:11px;">Notif: ${esc(c.notification_number)}</span>` : ""}</td>
                  ${tab === "all" ? `<td class="gst-center"><span class="gst-badge ${badgeClass(c.transaction_nature)}">${esc(c.transaction_nature)}</span></td>` : ""}
                  <td class="gst-center"><span class="gst-badge gst-b-gstr">${esc(c.gstr3b_category || "—")}</span></td>
                  <td style="font-size:11.5px;max-width:220px;">${esc(natureLabel(c.transaction_nature, c.nature_of_supply))}</td>
                  <td class="gst-center">${esc(c.supply_nature)}</td>
                  <td class="gst-code">${esc(c.supply_nature === "SERVICES" ? c.sac_code : c.hsn_code) || "—"}</td>
                  <td class="gst-num"><strong>${rateTxt}</strong></td>
                  <td class="gst-num">${splitTxt}</td>
                  ${showOutCols ? `<td style="font-size:11.5px;">${esc(zrTxt)}</td>` : ""}
                  ${showInCols ? `
                    <td class="gst-center"><span class="gst-badge ${badgeClass(c.rcm_applicable)}">${esc(c.rcm_applicable)}</span></td>
                    <td style="font-size:11px;">${esc(labelize(c.itc_available_classification || "NOT_APPLICABLE"))}</td>
                    <td class="gst-center"><span class="gst-badge ${badgeClass(c.itc_eligibility)}">${esc(labelize(c.itc_eligibility))}</span>${revTag}</td>
                    <td class="gst-center">${c.section_17_5_applicable === "YES" ? '<span class="gst-badge gst-b-sec175">YES</span>' : esc(c.section_17_5_applicable)}</td>` : ""}
                  ${tab === "all" ? `
                    <td class="gst-center">${c.transaction_nature === "OUTWARD" ? '<span class="gst-muted">N/A</span>' : `<span class="gst-badge ${badgeClass(c.rcm_applicable)}">${esc(c.rcm_applicable)}</span>`}</td>
                    <td class="gst-center">${c.transaction_nature === "OUTWARD" ? '<span class="gst-muted">N/A</span>' : `<span class="gst-badge ${badgeClass(c.itc_eligibility)}">${esc(labelize(c.itc_eligibility))}</span>${revTag}`}</td>` : ""}
                  <td style="white-space:nowrap;font-size:11.5px;">${esc(fmtDate(c.effective_from))}${c.effective_to ? ` → ${esc(fmtDate(c.effective_to))}` : ""}</td>
                  <td class="gst-center"><span class="gst-badge ${c.is_active ? "gst-b-active" : "gst-b-inactive"}">${c.is_active ? "ACTIVE" : "INACTIVE"}</span></td>
                  <td>
                    <div class="gst-actions">
                      ${perms.canEdit ? `<button type="button" data-edit="${esc(c.id)}">Edit</button><button type="button" data-add-rate="${esc(c.id)}" title="Add effective-date rate revision">＋Rate</button>` : ""}
                      ${c.is_active && perms.canDeactivate ? `<button type="button" data-toggle-id="${esc(c.id)}" data-next="false">Off</button>` : ""}
                      ${!c.is_active && perms.canActivate ? `<button type="button" data-toggle-id="${esc(c.id)}" data-next="true">On</button>` : ""}
                    </div>
                  </td>
                </tr>`;
            }).join("") || `<tr><td colspan="18" class="gst-empty-cell">No ${tab === "all" ? "" : tab + " "}GST classifications found. Click <strong>＋ New Classification</strong> or <strong>↑ Import Excel</strong>.</td></tr>`}
          </tbody>
        </table>`;
      pagerHost.innerHTML = renderPagerHtml(pagination, "list");
      updateBulkBar();
    }

    function drawRates() {
      $(root, "[data-panel-title]").textContent = "GST-001 · EFFECTIVE-DATE TAX RATE HISTORY (LAZY LOADED)";
      $(root, "[data-panel-count]").textContent = `${ratePage.total} rate records`;
      viewHost.innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th>#</th>
              <th>ID</th>
              <th>Name</th>
              <th>Direction</th>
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
            ${rateRows.map((r, i) => `
              <tr>
                <td class="gst-center">${(ratePage.page - 1) * ratePage.limit + i + 1}</td>
                <td class="gst-code">${esc(r.classification_code)}</td>
                <td>${esc(r.classification_name)}</td>
                <td class="gst-center"><span class="gst-badge ${badgeClass(r.transaction_nature)}">${esc(r.transaction_nature || "—")}</span></td>
                <td class="gst-num"><strong>${Number(r.gst_rate)}%</strong></td>
                <td class="gst-num">${Number(r.cgst_rate)}%</td>
                <td class="gst-num">${Number(r.sgst_rate)}%</td>
                <td class="gst-num">${Number(r.igst_rate)}%</td>
                <td class="gst-num">${Number(r.cess_rate || 0)}%</td>
                <td>${esc(fmtDate(r.effective_from))}</td>
                <td>${esc(fmtDate(r.effective_to)) || "Open"}</td>
                <td>${esc(r.notification_number || "—")}</td>
                <td>${esc(r.remarks || "—")}</td>
              </tr>`).join("") || `<tr><td colspan="13" class="gst-empty-cell">No effective-date rate records yet.</td></tr>`}
          </tbody>
        </table>`;
      pagerHost.innerHTML = renderPagerHtml(ratePage, "rates");
      bulkBar.hidden = true;
    }

    function drawAudit() {
      $(root, "[data-panel-title]").textContent = "GST-001 · AUDIT TRAIL (LAZY LOADED)";
      $(root, "[data-panel-count]").textContent = `${auditPage.total} events`;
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
                <td style="font-size:11.5px;max-width:440px;word-break:break-word;">${esc(JSON.stringify(l.after_data || l.before_data || {}))}</td>
              </tr>`).join("") || `<tr><td colspan="6" class="gst-empty-cell">No audit events recorded yet.</td></tr>`}
          </tbody>
        </table>`;
      pagerHost.innerHTML = renderPagerHtml(auditPage, "audit");
      bulkBar.hidden = true;
    }

    function syncTabChrome() {
      root.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      $(root, '[data-toolbar="list"]').hidden = tab === "rates" || tab === "audit";
    }

    async function loadList(page = pagination.page) {
      if (listAbort) listAbort.abort();
      listAbort = new AbortController();
      const f = currentFilters();
      const qs = new URLSearchParams({
        status: f.status,
        as_of_date: f.as_of_date,
        page: String(page),
        limit: String(pagination.limit || 25)
      });
      if (f.supply_nature) qs.set("supply_nature", f.supply_nature);
      if (f.transaction_nature) qs.set("transaction_nature", f.transaction_nature);
      if (f.q) qs.set("q", f.q);
      viewHost.classList.add("gst-loading");
      try {
        const res = await req(`${GST_API}?${qs.toString()}`, undefined, "GET", listAbort.signal);
        rows = res.classifications || [];
        pagination = res.pagination || { page, limit: pagination.limit, total: rows.length, totalPages: 1 };
        kpis = res.kpis || kpis;
        perms = res.permissions || perms;
        $(root, '[data-action="new"]').hidden = perms.canCreate === false;
        updateKpis();
        drawList();
      } catch (e) {
        if (e.name === "AbortError") return;
        setStatus(root, e.message, "error");
      } finally {
        viewHost.classList.remove("gst-loading");
      }
    }

    async function loadRates(page = ratePage.page) {
      viewHost.classList.add("gst-loading");
      try {
        const res = await req(`${GST_API}/rates?page=${page}&limit=${ratePage.limit || 50}`);
        rateRows = res.rates || [];
        ratePage = res.pagination || { page, limit: ratePage.limit, total: rateRows.length, totalPages: 1 };
        drawRates();
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        viewHost.classList.remove("gst-loading");
      }
    }

    async function loadAudit(page = auditPage.page) {
      viewHost.classList.add("gst-loading");
      try {
        const res = await req(`${GST_API}/audit-log?page=${page}&limit=${auditPage.limit || 50}`);
        auditLogs = res.logs || [];
        auditPage = res.pagination || { page, limit: auditPage.limit, total: auditLogs.length, totalPages: 1 };
        drawAudit();
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        viewHost.classList.remove("gst-loading");
      }
    }

    async function reloadActive() {
      syncTabChrome();
      if (tab === "rates") return loadRates(ratePage.page);
      if (tab === "audit") return loadAudit(auditPage.page);
      return loadList(pagination.page);
    }

    function openClsModal(item = null) {
      editing = item;
      clsForm.reset();
      $(root, "[data-cls-title]").textContent = item ? `Edit ${item.classification_code}` : "New GST Classification";
      $(root, "[data-init-rate-block]").hidden = Boolean(item);
      if (item) {
        const dir = item.transaction_nature === "INWARD" ? "INWARD" : "OUTWARD";
        setFormDirection(dir);
        for (const k of [
          "classification_code", "classification_name", "description", "supply_nature",
          "hsn_code", "sac_code", "place_of_supply_treatment",
          "zero_rated_classification", "export_sez_classification",
          "rcm_applicable", "itc_available_classification", "itc_eligibility",
          "itc_reversal_classification", "section_17_5_applicable", "itc_restriction_reference",
          "cgst_act_section", "cgst_rules", "notification_number"
        ]) {
          if (clsForm.elements[k]) clsForm.elements[k].value = item[k] ?? "";
        }
        if (dir === "OUTWARD" && clsForm.elements.outward_nature_of_supply) {
          clsForm.elements.outward_nature_of_supply.value = item.nature_of_supply || "OUTWARD_TAXABLE";
        }
        if (dir === "INWARD" && clsForm.elements.inward_nature_of_supply) {
          clsForm.elements.inward_nature_of_supply.value = item.nature_of_supply || "INWARD_TAXABLE";
        }
        if (!item.itc_restriction_reference && item.section_17_5_note) {
          clsForm.elements.itc_restriction_reference.value = item.section_17_5_note;
        }
        clsForm.elements.is_active.value = String(item.is_active !== false);
        clsForm.elements.notification_date.value = fmtDate(item.notification_date);
        clsForm.elements.effective_from.value = fmtDate(item.effective_from);
        clsForm.elements.effective_to.value = fmtDate(item.effective_to);
      } else {
        setFormDirection(tab === "inward" ? "INWARD" : "OUTWARD");
        clsForm.elements.is_active.value = "true";
        clsForm.elements.effective_from.value = todayIso();
        clsForm.elements.cess_rate.value = "0";
        clsForm.elements.rcm_applicable.value = "NO";
        clsForm.elements.itc_available_classification.value = "ALL_OTHER_ITC";
        clsForm.elements.itc_eligibility.value = "ELIGIBLE";
        clsForm.elements.itc_reversal_classification.value = "NONE";
        clsForm.elements.section_17_5_applicable.value = "NO";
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

    function openConfirmModal({ kicker, title, bodyHtml, footHtml, onMount }) {
      $(cfModal, "[data-cf-kicker]").textContent = kicker || "CONFIRM ACTION";
      $(cfModal, "[data-cf-title]").textContent = title || "Confirm";
      $(cfModal, "[data-cf-body]").innerHTML = bodyHtml;
      $(cfModal, "[data-cf-foot]").innerHTML = footHtml;
      cfModal.hidden = false;
      if (onMount) onMount(cfModal);
    }

    function renderImportPreview(res) {
      const s = res.summary || { total: 0, valid: 0, invalid: 0, duplicate: 0 };
      const validRows = res.validRows || [];
      const invalidRows = res.invalidRows || [];
      const duplicateRows = res.duplicateRows || [];
      impResultHost.innerHTML = `
        <div class="gst-imp-stats">
          <div class="gst-imp-stat"><b>${s.total}</b><span>Total Rows</span></div>
          <div class="gst-imp-stat is-valid"><b>${s.valid}</b><span>Valid (Ready)</span></div>
          <div class="gst-imp-stat is-err"><b>${s.invalid}</b><span>Invalid Errors</span></div>
          <div class="gst-imp-stat is-dup"><b>${s.duplicate}</b><span>Duplicates</span></div>
        </div>
        ${invalidRows.length ? `
          <div class="gst-imp-block gst-imp-err">
            <div class="gst-imp-block-head">Invalid Rows (${invalidRows.length}) — Will NOT be imported</div>
            <div class="gst-table-wrap" style="max-height:180px;">
              <table class="gst-table" style="min-width:0;">
                <thead><tr><th>Row</th><th>Name</th><th>Dir</th><th>Validation Errors</th></tr></thead>
                <tbody>${invalidRows.map(r => `<tr><td class="gst-center">${r.excelRow}</td><td>${esc(r.data?.classification_name || "—")}</td><td class="gst-center">${esc(r.data?.transaction_nature || "—")}</td><td style="color:#991b1b;font-size:12px;">${(r.errors || []).map(esc).join(" · ")}</td></tr>`).join("")}</tbody>
              </table>
            </div>
          </div>` : ""}
        ${duplicateRows.length ? `
          <div class="gst-imp-block gst-imp-dup">
            <div class="gst-imp-block-head">Duplicate Rows (${duplicateRows.length}) — Skipped</div>
            <div class="gst-table-wrap" style="max-height:160px;">
              <table class="gst-table" style="min-width:0;">
                <thead><tr><th>Row</th><th>ID</th><th>Name</th><th>Reason</th></tr></thead>
                <tbody>${duplicateRows.map(r => `<tr><td class="gst-center">${r.excelRow}</td><td class="gst-code">${esc(r.data?.classification_code || "Auto")}</td><td>${esc(r.data?.classification_name || "—")}</td><td style="color:#92400e;font-size:12px;">${(r.errors || []).map(esc).join(" · ")}</td></tr>`).join("")}</tbody>
              </table>
            </div>
          </div>` : ""}
        ${validRows.length ? `
          <div class="gst-imp-block gst-imp-valid">
            <div class="gst-imp-block-head">Valid Rows (${validRows.length}) — Ready to Import</div>
            <div class="gst-table-wrap" style="max-height:190px;">
              <table class="gst-table" style="min-width:0;">
                <thead><tr><th>Row</th><th>Name</th><th>Dir</th><th>GSTR-3B</th><th>HSN/SAC</th><th class="gst-num">GST %</th><th>RCM</th><th>ITC / Rev</th></tr></thead>
                <tbody>${validRows.map(r => {
                  const x = r.data;
                  return `<tr><td class="gst-center">${r.excelRow}</td><td><strong>${esc(x.classification_name)}</strong></td><td class="gst-center">${esc(x.transaction_nature)}</td><td class="gst-center">${esc(x.gstr3b_category)}</td><td class="gst-code">${esc(x.hsn_code || x.sac_code || "—")}</td><td class="gst-num">${Number(x.gst_rate)}%</td><td class="gst-center">${esc(x.rcm_applicable)}</td><td class="gst-center">${x.transaction_nature === "OUTWARD" ? "N/A" : esc(x.itc_reversal_classification !== "NONE" ? x.itc_reversal_classification : x.itc_eligibility)}</td></tr>`;
                }).join("")}</tbody>
              </table>
            </div>
          </div>` : ""}`;
      impCommitBtn.disabled = validRows.length === 0;
    }

    clsForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(clsForm, "[data-save-cls]");
      b.disabled = true;
      const fd = new FormData(clsForm);
      const raw = Object.fromEntries(fd.entries());
      const dir = raw.transaction_nature === "INWARD" ? "INWARD" : "OUTWARD";
      const payload = {
        classification_name: raw.classification_name,
        description: raw.description,
        is_active: raw.is_active === "true",
        supply_nature: raw.supply_nature,
        transaction_nature: dir,
        nature_of_supply: dir === "OUTWARD" ? raw.outward_nature_of_supply : raw.inward_nature_of_supply,
        hsn_code: raw.hsn_code,
        sac_code: raw.sac_code,
        place_of_supply_treatment: raw.place_of_supply_treatment,
        cgst_act_section: raw.cgst_act_section,
        cgst_rules: raw.cgst_rules,
        notification_number: raw.notification_number,
        notification_date: raw.notification_date,
        effective_from: raw.effective_from,
        effective_to: raw.effective_to
      };
      if (dir === "OUTWARD") {
        payload.zero_rated_classification = raw.zero_rated_classification;
        payload.export_sez_classification = raw.export_sez_classification;
        payload.rcm_applicable = "NO";
      } else {
        payload.rcm_applicable = raw.rcm_applicable;
        payload.itc_available_classification = raw.itc_available_classification;
        payload.itc_eligibility = raw.itc_eligibility;
        payload.itc_reversal_classification = raw.itc_reversal_classification;
        payload.section_17_5_applicable = raw.section_17_5_applicable;
        payload.itc_restriction_reference = raw.itc_restriction_reference;
      }
      if (!editing) {
        payload.gst_rate = raw.gst_rate;
        payload.cgst_rate = raw.cgst_rate;
        payload.sgst_rate = raw.sgst_rate;
        payload.igst_rate = raw.igst_rate;
        payload.cess_rate = raw.cess_rate;
      }
      try {
        const res = editing
          ? await req(`${GST_API}/${editing.id}`, payload, "PATCH")
          : await req(GST_API, payload, "POST");
        clsModal.hidden = true;
        invalidateLookup();
        setStatus(root, res.message || "Saved GST classification.", "success");
        await loadList(1);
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
      const payload = Object.fromEntries(new FormData(rateForm).entries());
      try {
        const d = await req(`${GST_API}/${payload.gst_classification_id}/rates`, payload, "POST");
        rateModal.hidden = true;
        invalidateLookup();
        setStatus(root, d.message || "Rate record added.", "success");
        await reloadActive();
      } catch (e) {
        setStatus(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    async function runBulkStatus(ids, nextActive) {
      const d = await req(`${GST_API}/bulk-status`, { ids, is_active: nextActive }, "POST");
      selectedIds.clear();
      invalidateLookup();
      setStatus(root, d.message || "Updated selected records.", "success");
      await loadList(pagination.page);
    }

    async function runExport(scope) {
      const body = { scope };
      if (scope === "selected") body.ids = [...selectedIds].map(Number);
      if (scope === "filtered") body.filters = currentFilters();
      try {
        setStatus(root, `Preparing Excel export (${scope})…`);
        await downloadBinary(`${GST_API}/export.xlsx`, `RAJA-ERP-GST-001-${scope}-${fy()}.xlsx`, body, "POST");
        setStatus(root, `Exported GST classifications (${scope}).`, "success");
      } catch (e) {
        setStatus(root, e.message, "error");
      }
    }

    root.addEventListener("click", async ev => {
      const dirBtn = ev.target.closest("[data-dir-btn]");
      if (dirBtn) { setFormDirection(dirBtn.dataset.dirBtn); return; }

      if (!ev.target.closest(".gst-dd")) exportMenu.hidden = true;

      const b = ev.target.closest("button");
      if (!b) return;

      if (b.dataset.tab) {
        tab = b.dataset.tab;
        selectedIds.clear();
        pagination.page = 1;
        reloadActive();
        return;
      }
      if (b.dataset.pageNav) {
        const scope = b.dataset.pageNav;
        const delta = b.dataset.dir === "next" ? 1 : -1;
        if (scope === "list") loadList(Math.max(1, Math.min(pagination.totalPages, pagination.page + delta)));
        else if (scope === "rates") loadRates(Math.max(1, Math.min(ratePage.totalPages, ratePage.page + delta)));
        else if (scope === "audit") loadAudit(Math.max(1, Math.min(auditPage.totalPages, auditPage.page + delta)));
        return;
      }
      if (b.dataset.action === "new") { openClsModal(null); return; }
      if (b.dataset.action === "refresh") { await window.runWithButtonRefresh(b, reloadActive); return; }
      if (b.dataset.action === "close-cls") { clsModal.hidden = true; return; }
      if (b.dataset.action === "close-rate") { rateModal.hidden = true; return; }
      if (b.dataset.action === "close-imp") { impModal.hidden = true; return; }
      if (b.dataset.action === "close-confirm") { cfModal.hidden = true; return; }

      if (b.dataset.action === "excel-template") {
        try {
          await downloadBinary(`${GST_API}/template.xlsx`, "RAJA-ERP-GST-001-Standard-Template.xlsx");
          setStatus(root, "Downloaded Standard GST-001 Excel Template.", "success");
        } catch (e) { setStatus(root, e.message, "error"); }
        return;
      }
      if (b.dataset.action === "excel-export-toggle") {
        exportMenu.hidden = !exportMenu.hidden;
        return;
      }
      if (b.dataset.exportScope) {
        exportMenu.hidden = true;
        await runExport(b.dataset.exportScope);
        return;
      }
      if (b.dataset.action === "excel-import") {
        impFileInput.value = "";
        impFileBase64 = "";
        impPreviewData = null;
        impResultHost.innerHTML = "";
        impCommitBtn.disabled = true;
        impModal.hidden = false;
        return;
      }
      if (b.dataset.action === "imp-preview") {
        const file = impFileInput.files?.[0];
        if (!file) { setStatus(root, "Choose an .xlsx file first.", "warn"); return; }
        const prevLabel = b.textContent;
        b.disabled = true;
        b.textContent = "Previewing...";
        try {
          impFileBase64 = await fileToBase64(file);
          const res = await req(`${GST_API}/import-xlsx`, { mode: "preview", base64: impFileBase64 }, "POST");
          impPreviewData = res;
          renderImportPreview(res);
          setStatus(root, `Preview ready: ${res.summary.valid} valid, ${res.summary.invalid} invalid, ${res.summary.duplicate} duplicate.`, res.summary.invalid ? "warn" : "success");
        } catch (e) {
          impResultHost.innerHTML = `<div class="gst-inline-note" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;">${esc(e.message)}</div>`;
          impCommitBtn.disabled = true;
        } finally {
          b.disabled = false;
          b.textContent = prevLabel;
        }
        return;
      }
      if (b.dataset.action === "imp-commit") {
        if (!impFileBase64 || !impPreviewData?.validRows?.length) return;
        const prevLabel = b.textContent;
        b.disabled = true;
        b.textContent = "Importing...";
        try {
          const res = await req(`${GST_API}/import-xlsx`, { mode: "commit", base64: impFileBase64 }, "POST");
          invalidateLookup();
          setStatus(root, res.message || `Imported ${res.importedCount} classification(s).`, res.invalidRows?.length ? "warn" : "success");
          impModal.hidden = true;
          await loadList(1);
        } catch (e) {
          impResultHost.innerHTML = `<div class="gst-inline-note" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;">${esc(e.message)}</div>`;
          setStatus(root, e.message, "error");
        } finally {
          b.disabled = false;
          b.textContent = prevLabel;
        }
        return;
      }

      if (b.dataset.action === "select-all") {
        rows.forEach(r => selectedIds.add(String(r.id)));
        drawList();
        return;
      }
      if (b.dataset.action === "deselect-all") {
        selectedIds.clear();
        drawList();
        return;
      }
      if (b.dataset.bulkAction) {
        const ids = [...selectedIds].map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
        if (!ids.length) return;
        const act = b.dataset.bulkAction;
        if (act === "activate" || act === "deactivate") {
          try { await runBulkStatus(ids, act === "activate"); } catch (e) { setStatus(root, e.message, "error"); }
          return;
        }
        if (act === "export") {
          await runExport("selected");
          return;
        }
        if (act === "delete") {
          openConfirmModal({
            kicker: "DESTRUCTIVE ACTION · REFERENCE CHECK ENABLED",
            title: `Delete ${ids.length} selected classification(s)?`,
            bodyHtml: `<p style="margin:0;font-size:13px;color:#334155;">Only unused classifications will be deleted. Records already used in <strong>Vouchers / GST Transactions</strong> or linked to <strong>Ledger Master</strong> are automatically protected and kept safe for historical compliance.</p>`,
            footHtml: `<button type="button" class="gst-btn" data-action="close-confirm">Cancel</button><button type="button" class="gst-btn gst-btn-danger" data-do-bulk-delete>Confirm Delete</button>`,
            onMount: (m) => {
              $(m, "[data-do-bulk-delete]").onclick = async (e2) => {
                e2.target.disabled = true;
                try {
                  const res = await req(`${GST_API}/bulk-delete`, { ids }, "POST");
                  invalidateLookup();
                  selectedIds.clear();
                  await loadList(1);
                  const prot = res.protected || [];
                  if (prot.length) {
                    openConfirmModal({
                      kicker: "PROTECTED RECORDS SKIPPED",
                      title: `${res.deletedCount} Deleted · ${prot.length} Protected`,
                      bodyHtml: `<p style="margin:0;font-size:13px;">The following records are referenced and cannot be deleted. You can deactivate them instead to stop new usage while preserving history:</p>
                        <ul class="gst-protected-list">${prot.map(p => `<li><strong>${esc(p.code)}</strong> · ${esc(p.name)} — <em>${esc(p.reason)}</em></li>`).join("")}</ul>`,
                      footHtml: `<button type="button" class="gst-btn" data-action="close-confirm">Close</button><button type="button" class="gst-btn gst-btn-primary" data-deact-protected>Deactivate Protected (${prot.length})</button>`,
                      onMount: (m2) => {
                        $(m2, "[data-deact-protected]").onclick = async (e3) => {
                          e3.target.disabled = true;
                          try {
                            await runBulkStatus(prot.map(p => Number(p.id)), false);
                            cfModal.hidden = true;
                          } catch (err) { setStatus(root, err.message, "error"); }
                        };
                      }
                    });
                  } else {
                    cfModal.hidden = true;
                    setStatus(root, res.message || `Deleted ${res.deletedCount} record(s).`, "success");
                  }
                } catch (err) {
                  cfModal.hidden = true;
                  setStatus(root, err.message, "error");
                }
              };
            }
          });
          return;
        }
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
          invalidateLookup();
          await loadList(pagination.page);
        } catch (e) { setStatus(root, e.message, "error"); }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-check-all]")) {
        const on = ev.target.checked;
        rows.forEach(r => on ? selectedIds.add(String(r.id)) : selectedIds.delete(String(r.id)));
        drawList();
        return;
      }
      if (ev.target.matches("[data-row-check]")) {
        const rid = String(ev.target.dataset.rowCheck);
        if (ev.target.checked) selectedIds.add(rid); else selectedIds.delete(rid);
        ev.target.closest("tr")?.classList.toggle("is-selected", ev.target.checked);
        updateBulkBar();
        return;
      }
      if (ev.target.matches("[data-page-size]")) {
        const scope = ev.target.dataset.pageSize;
        const lim = Number(ev.target.value) || 25;
        if (scope === "list") { pagination.limit = lim; loadList(1); }
        else if (scope === "rates") { ratePage.limit = lim; loadRates(1); }
        else if (scope === "audit") { auditPage.limit = lim; loadAudit(1); }
        return;
      }
      if (ev.target.matches('[data-f="supply"], [data-f="status"], [data-f="asof"]')) {
        pagination.page = 1;
        loadList(1);
      }
    });

    root.addEventListener("input", ev => {
      if (ev.target.matches('[data-f="q"]')) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { pagination.page = 1; loadList(1); }, 250);
      }
    });

    loadList(1);
  }

  // =========================================================
  // MODULE 2: PURCHASE & SALES VOUCHERS (GST INTEGRATED + LAZY TABS)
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
    let vchPage = { page: 1, limit: 25, total: 0, totalPages: 1 };
    let vchLoaded = false;
    let gstTxRows = [];
    let regPage = { page: 1, limit: 50, total: 0, totalPages: 1 };
    let regLoaded = false;
    let states = FALLBACK_STATES;
    let lastCalc = null;
    let lines = [{ ledger_id: "", gst_classification_id: "", taxable_value: "", rcm_override: "", itc_eligibility_override: "", itc_claim_pct: "" }];

    host.innerHTML = `
      <section class="gst-shell" id="${id}">
        <header class="gst-header">
          <div>
            <div class="gst-kicker">05 FINANCE &amp; TAX COMPLIANCE · GST VOUCHERS</div>
            <h2><span data-vch-heading>${mode === "PURCHASE" ? "Purchase Voucher" : "Sales Voucher"}</span> <small data-vch-tcode>${mode === "PURCHASE" ? "VCH-PUR" : "VCH-SAL"}</small></h2>
            <p>FY ${esc(fy())} · Auto-fetches Ledger GST Classification, allows line override, derives transaction-level Tax Liability from RCM, and posts balanced Dr/Cr</p>
          </div>
          <div class="gst-header-actions">
            <div class="gst-mode-switch">
              <button type="button" data-mode="PURCHASE" class="${mode === "PURCHASE" ? "is-active" : ""}">Purchase (VCH-PUR)</button>
              <button type="button" data-mode="SALES" class="${mode === "SALES" ? "is-active" : ""}">Sales (VCH-SAL)</button>
            </div>
            <button type="button" class="gst-btn erp-refresh-circle-btn" data-action="refresh"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </div>
        </header>

        <nav class="gst-tabs" role="tablist">
          <button type="button" class="gst-tab is-active" data-tab="entry">01 · Voucher Entry</button>
          <button type="button" class="gst-tab" data-tab="list">02 · Posted Vouchers</button>
          <button type="button" class="gst-tab" data-tab="register">03 · GST Transaction Register</button>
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
            <div data-vch-pager></div>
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
            <div data-reg-pager></div>
          </div>
        </div>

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
      const wantDir = mode === "PURCHASE" ? "INWARD" : "OUTWARD";
      const pool = classifications.filter(c => c.is_active !== false && (c.transaction_nature === wantDir || c.transaction_nature === "BOTH"));
      const list = pool.length ? pool : classifications.filter(c => c.is_active !== false);
      const mappedIds = new Set((ledgerObj?.gst_mappings || []).map(m => String(m.gst_classification_id)));
      return '<option value="">Select GST classification…</option>' +
        list.map(c => {
          const tag = mappedIds.has(String(c.id)) ? " [Mapped]" : "";
          const rateTxt = c.gst_rate !== null && c.gst_rate !== undefined ? ` · ${Number(c.gst_rate)}%` : "";
          const rcmTxt = c.rcm_applicable === "YES" ? " · RCM" : "";
          const g3b = c.gstr3b_category ? ` [${c.gstr3b_category}]` : "";
          return `<option value="${esc(c.id)}" ${String(selectedId) === String(c.id) ? "selected" : ""}>${esc(c.classification_code)} · ${esc(c.classification_name)}${g3b}${rateTxt}${rcmTxt}${tag}</option>`;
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
              <select data-lf="rcm_override" ${mode === "SALES" ? "disabled" : ""}>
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
            <div class="gst-sec-title" style="margin-top:10px;">GSTR-3B, Liability &amp; ITC Evaluation</div>
            <ul class="gst-reason-list">
              <li><strong>GSTIN:</strong> <span class="gst-badge ${badgeClass(calc.party_gstin_validation?.status)}">${esc(calc.party_gstin_validation?.status)}</span> ${esc(calc.party_gstin_validation?.reason)}</li>
              ${(calc.lines || []).map(l => `<li><strong>Line ${l.line_no} (${esc(l.classification_code)}${l.override_applied ? " · OVR" : ""}):</strong> <span class="gst-badge gst-b-gstr">${esc(l.gstr3b_category || "—")}</span> · Liability: <strong>${esc(l.tax_liability || (l.rcm_status === "YES" ? "RECIPIENT" : "SUPPLIER"))}</strong>${mode === "PURCHASE" ? ` · <span class="gst-badge ${badgeClass(l.itc_eligibility)}">${esc(l.itc_eligibility)}</span>${l.itc_reversal_classification && l.itc_reversal_classification !== "NONE" ? ` <span class="gst-badge ${l.itc_reversal_classification === "SECTION_17_5" ? "gst-b-sec175" : "gst-b-rev"}">${esc(labelize(l.itc_reversal_classification))}</span>` : ""} Claim ₹ ${fmtMoney(l.itc_claimed_amount)}` : ""} — ${esc(l.itc_decision_reason)}</li>`).join("")}
            </ul>
          </div>
          <div class="gst-summary-box">
            <div class="gst-sec-title" style="margin-top:0;">Double-Entry GL Postings · <span class="gst-badge ${balanced ? "gst-b-active" : "gst-b-inactive"}">${balanced ? "BALANCED" : "IMBALANCED"}</span></div>
            <table class="gst-table" style="min-width:0;font-size:12px;">
              <thead>
                <tr><th>Ledger</th><th>Type</th><th class="gst-num">Debit (₹)</th><th class="gst-num">Credit (₹)</th></tr>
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

    function renderVouchersTable() {
      $(root, "[data-vch-list-title]").textContent = `POSTED ${mode} VOUCHERS (LAZY LOADED)`;
      $(root, "[data-vch-list-count]").textContent = `${vchPage.total} vouchers`;
      $(root, "[data-vch-list-host]").innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th>Voucher No</th><th>Date</th><th>Invoice No</th><th>Party</th><th>GSTIN</th><th>Scope</th>
              <th class="gst-num">Taxable</th><th class="gst-num">CGST</th><th class="gst-num">SGST</th><th class="gst-num">IGST</th><th class="gst-num">RCM Tax</th><th class="gst-num">Party Total</th><th>Status</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${vouchers.map(v => `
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
                <td><div class="gst-actions"><button type="button" data-view-vch="${esc(v.id)}">View</button>${v.status === "POSTED" ? `<button type="button" data-cancel-vch="${esc(v.id)}">Cancel</button>` : ""}</div></td>
              </tr>`).join("") || `<tr><td colspan="14" class="gst-empty-cell">No ${mode.toLowerCase()} vouchers posted yet.</td></tr>`}
          </tbody>
        </table>`;
      $(root, "[data-vch-pager]").innerHTML = renderPagerHtml(vchPage, "vch");
    }

    function renderRegisterTable() {
      $(root, "[data-reg-count]").textContent = `${regPage.total} rows`;
      $(root, "[data-reg-host]").innerHTML = `
        <table class="gst-table">
          <thead>
            <tr>
              <th>Date</th><th>Type</th><th>Voucher No</th><th>Invoice No</th><th>GSTIN</th><th>GL Code</th>
              <th>Classification</th><th>GSTR-3B</th><th>HSN/SAC</th><th class="gst-num">Taxable</th>
              <th class="gst-num">Rate %</th><th class="gst-num">CGST</th><th class="gst-num">SGST</th><th class="gst-num">IGST</th>
              <th>RCM</th><th>ITC / Reversal</th><th class="gst-num">ITC Claimed</th><th>POS</th><th>2B Status</th>
            </tr>
          </thead>
          <tbody>
            ${gstTxRows.map(t => {
              const rev = t.itc_reversal_classification && t.itc_reversal_classification !== "NONE"
                ? `<br><span class="gst-badge ${t.itc_reversal_classification === "SECTION_17_5" ? "gst-b-sec175" : "gst-b-rev"}">${esc(labelize(t.itc_reversal_classification))}</span>`
                : "";
              return `
                <tr>
                  <td style="white-space:nowrap;">${esc(fmtDate(t.transaction_date))}</td>
                  <td class="gst-center">${esc(t.voucher_type)}</td>
                  <td class="gst-code">${esc(t.voucher_no)}</td>
                  <td>${esc(t.invoice_number)}</td>
                  <td class="gst-code">${esc(t.counterparty_gstin || "UNREG")}</td>
                  <td class="gst-code">${esc(t.gl_code)}</td>
                  <td>${esc(t.classification_code)} ${t.override_applied ? '<span class="gst-badge gst-b-restricted">OVR</span>' : ""}</td>
                  <td class="gst-center"><span class="gst-badge gst-b-gstr">${esc(t.gstr3b_category || "—")}</span></td>
                  <td class="gst-code">${esc(t.hsn_sac_code || "—")}</td>
                  <td class="gst-num">${fmtMoney(t.taxable_value)}</td>
                  <td class="gst-num">${Number(t.gst_rate)}%</td>
                  <td class="gst-num">${fmtMoney(t.cgst_amount)}</td>
                  <td class="gst-num">${fmtMoney(t.sgst_amount)}</td>
                  <td class="gst-num">${fmtMoney(t.igst_amount)}</td>
                  <td class="gst-center"><span class="gst-badge ${badgeClass(t.rcm_status)}">${esc(t.rcm_status)}</span></td>
                  <td class="gst-center"><span class="gst-badge ${badgeClass(t.itc_eligibility)}">${esc(labelize(t.itc_eligibility))}</span>${rev}</td>
                  <td class="gst-num">${fmtMoney(t.itc_claimed_amount)}</td>
                  <td style="white-space:nowrap;font-size:11.5px;">${esc(t.place_of_supply)}</td>
                  <td class="gst-center"><span class="gst-badge gst-b-neutral">${esc(t.gstr2b_match_status)}</span></td>
                </tr>`;
            }).join("") || `<tr><td colspan="19" class="gst-empty-cell">No GST transaction detail rows posted yet.</td></tr>`}
          </tbody>
        </table>`;
      $(root, "[data-reg-pager]").innerHTML = renderPagerHtml(regPage, "reg");
    }

    function syncModeUi() {
      $(root, "[data-vch-heading]").textContent = mode === "PURCHASE" ? "Purchase Voucher" : "Sales Voucher";
      $(root, "[data-vch-tcode]").textContent = mode === "PURCHASE" ? "VCH-PUR" : "VCH-SAL";
      $(root, "[data-entry-title]").textContent = `NEW ${mode} VOUCHER · GST CALCULATION & DOUBLE-ENTRY`;
      $(root, "[data-party-ledger-label]").textContent = mode === "PURCHASE" ? "Supplier Payable Ledger *" : "Customer Receivable Ledger *";
      root.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("is-active", b.dataset.mode === mode));
      form.elements.party_ledger_id.innerHTML = postingLedgerOpts(form.elements.party_ledger_id.value, true);
      lastCalc = null;
      previewHost.innerHTML = "";
      renderLines();
      if (tab === "list") loadVouchers(1);
      if (tab === "register") loadRegister(1);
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

    async function loadBase() {
      try {
        const [glRes, clsItems] = await Promise.all([
          req(`${GL_API}?status=ACTIVE`),
          fetchLookup("")
        ]);
        ledgers = glRes.accounts || [];
        classifications = clsItems || [];
        const prevSup = form.elements.supplier_state_code.value || "19";
        const prevPos = form.elements.place_of_supply_state_code.value || "19";
        form.elements.supplier_state_code.innerHTML = stateOpts(prevSup);
        form.elements.place_of_supply_state_code.innerHTML = stateOpts(prevPos);
        syncModeUi();
        const hint = checkGstinHint(form.elements.party_gstin.value);
        const hEl = $(root, "[data-gstin-hint]");
        hEl.textContent = hint.text;
        hEl.className = "gst-field-hint " + hint.cls;
      } catch (e) { setStatus(root, e.message, "error"); }
    }

    async function loadVouchers(page = vchPage.page) {
      try {
        const res = await req(`${VCH_API}?voucher_type=${encodeURIComponent(mode)}&page=${page}&limit=${vchPage.limit || 25}`);
        vouchers = res.vouchers || [];
        vchPage = res.pagination || { page, limit: vchPage.limit, total: vouchers.length, totalPages: 1 };
        vchLoaded = true;
        renderVouchersTable();
      } catch (e) { setStatus(root, e.message, "error"); }
    }

    async function loadRegister(page = regPage.page) {
      try {
        const res = await req(`${VCH_API}/gst-register?page=${page}&limit=${regPage.limit || 50}`);
        gstTxRows = res.transactions || [];
        regPage = res.pagination || { page, limit: regPage.limit, total: gstTxRows.length, totalPages: 1 };
        regLoaded = true;
        renderRegisterTable();
      } catch (e) { setStatus(root, e.message, "error"); }
    }

    async function calculatePreview() {
      try {
        const d = await req(`${VCH_API}/calculate`, buildPayload(), "POST");
        lastCalc = d.calculation;
        renderPreview(lastCalc);
        setStatus(root, `Calculated: Dr ₹ ${fmtMoney(lastCalc.total_debit)} = Cr ₹ ${fmtMoney(lastCalc.total_credit)} (${labelize(lastCalc.supply_scope)}).`, "success");
      } catch (e) { setStatus(root, e.message, "error"); }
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
        vchLoaded = false;
        regLoaded = false;
      } catch (e) { setStatus(root, e.message, "error"); }
      finally { btn.disabled = false; }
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
        const lObj = ledgers.find(a => String(a.id) === String(ev.target.value));
        lines[idx].gst_classification_id = lObj?.default_gst_classification_id ? String(lObj.default_gst_classification_id) : "";
        renderLines();
      }
    });
    linesBody.addEventListener("input", ev => {
      const tr = ev.target.closest("tr[data-line-idx]");
      if (!tr) return;
      const key = ev.target.dataset.lf;
      if (key) lines[Number(tr.dataset.lineIdx)][key] = ev.target.value;
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.mode) { mode = b.dataset.mode; syncModeUi(); return; }
      if (b.dataset.tab) {
        tab = b.dataset.tab;
        root.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("is-active", x.dataset.tab === tab));
        root.querySelectorAll("[data-tab-body]").forEach(x => { x.hidden = x.dataset.tabBody !== tab; });
        if (tab === "list" && !vchLoaded) loadVouchers(1);
        if (tab === "register" && !regLoaded) loadRegister(1);
        return;
      }
      if (b.dataset.pageNav) {
        const scope = b.dataset.pageNav;
        const delta = b.dataset.dir === "next" ? 1 : -1;
        if (scope === "vch") loadVouchers(Math.max(1, Math.min(vchPage.totalPages, vchPage.page + delta)));
        if (scope === "reg") loadRegister(Math.max(1, Math.min(regPage.totalPages, regPage.page + delta)));
        return;
      }
      if (b.dataset.action === "refresh") {
        await window.runWithButtonRefresh(b, async () => {
          invalidateLookup();
          await loadBase();
          if (tab === "list") await loadVouchers(vchPage.page);
          if (tab === "register") await loadRegister(regPage.page);
        });
        return;
      }
      if (b.dataset.action === "add-line") {
        lines.push({ ledger_id: "", gst_classification_id: "", taxable_value: "", rcm_override: "", itc_eligibility_override: "", itc_claim_pct: "" });
        renderLines();
        return;
      }
      if (b.dataset.delLine !== undefined) { lines.splice(Number(b.dataset.delLine), 1); renderLines(); return; }
      if (b.dataset.action === "calculate") { calculatePreview(); return; }
      if (b.dataset.action === "close-vdetail") { detailModal.hidden = true; return; }
      if (b.dataset.action === "export-reg") {
        exportCsv(
          `RAJA-ERP-GST-TX-REGISTER-${fy()}.csv`,
          ["transaction_date", "voucher_type", "voucher_no", "invoice_number", "counterparty_gstin", "gl_code", "classification_code", "gstr3b_category", "hsn_sac_code", "taxable_value", "gst_rate", "cgst_amount", "sgst_amount", "igst_amount", "cess_amount", "rcm_status", "itc_available_classification", "itc_eligibility", "itc_reversal_classification", "itc_claimed_amount", "place_of_supply", "supply_scope", "gstr2b_match_status"],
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
              <thead><tr><th>Classification</th><th>GSTR-3B</th><th>HSN/SAC</th><th class="gst-num">Taxable</th><th class="gst-num">Rate</th><th class="gst-num">Tax</th><th>RCM</th><th>ITC / Rev</th><th>Reason</th></tr></thead>
              <tbody>${(d.gstTransactions || []).map(t => `<tr><td class="gst-code">${esc(t.classification_code)}</td><td>${esc(t.gstr3b_category || "—")}</td><td>${esc(t.hsn_sac_code)}</td><td class="gst-num">${fmtMoney(t.taxable_value)}</td><td class="gst-num">${Number(t.gst_rate)}%</td><td class="gst-num">${fmtMoney(Number(t.cgst_amount) + Number(t.sgst_amount) + Number(t.igst_amount) + Number(t.cess_amount))}</td><td>${esc(t.rcm_status)}</td><td>${esc(t.itc_eligibility)}${t.itc_reversal_classification && t.itc_reversal_classification !== "NONE" ? ` (${esc(t.itc_reversal_classification)})` : ""}</td><td style="font-size:11.5px;">${esc(t.itc_decision_reason)}</td></tr>`).join("")}</tbody>
            </table>`;
          detailModal.hidden = false;
        } catch (e) { setStatus(root, e.message, "error"); }
        return;
      }
      if (b.dataset.cancelVch) {
        b.disabled = true;
        try {
          const d = await req(`${VCH_API}/${b.dataset.cancelVch}/cancel`, {}, "POST");
          setStatus(root, d.message || "Voucher cancelled.", "warn");
          await loadVouchers(vchPage.page);
        } catch (e) { setStatus(root, e.message, "error"); }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-page-size]")) {
        const lim = Number(ev.target.value) || 25;
        if (ev.target.dataset.pageSize === "vch") { vchPage.limit = lim; loadVouchers(1); }
        if (ev.target.dataset.pageSize === "reg") { regPage.limit = lim; loadRegister(1); }
      }
    });

    loadBase();
  }

  window.erpGstLookup = { fetchLookup, invalidate: invalidateLookup };
  window.erpGstMaster = { render: renderGstMaster };
  window.erpVoucherModule = { render: renderVoucherModule };
})();
