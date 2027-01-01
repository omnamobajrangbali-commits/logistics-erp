"use strict";
(() => {
  const API = "/api/finance/tax-master";
  const CATEGORIES = ["Domestic TDS", "Foreign TDS", "TCS"];
  const TRIGGERS = ["CREDIT", "PAYMENT", "BOTH"];
  const RESIDENTS = ["RESIDENT", "NON_RESIDENT", "BOTH"];
  const PERIODS = ["PER_TX", "PER_MONTH", "ANNUAL", "EXCESS_OVER", "NONE"];
  const RETURN_FORMS = ["24Q", "26Q", "27Q", "27EQ", "26QB", "26QC", "26QD", "26QE"];

  const $ = (r, s) => s === undefined ? document.querySelector(r) : (r && typeof r.querySelector === "function" ? r.querySelector(s) : null);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";

  async function req(path, body, method) {
    const reqMethod = String(method || (body === undefined ? "GET" : "POST")).toUpperCase();
    const isGet = reqMethod === "GET" || reqMethod === "HEAD";
    const isPreview = !isGet && (String(body?.mode || "").toLowerCase() === "preview" || /preview|parse/i.test(String(path)));
    const isCommit = !isGet && !isPreview && (String(body?.mode || "").toLowerCase() === "commit" || /import|commit|upload/i.test(String(path)));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
    const maxAttempts = isGet ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const h = { "x-company-id": cid(), "x-financial-year": fy() };
      const o = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers: h };
      if (body !== undefined) {
        h["Content-Type"] = "application/json";
        o.body = JSON.stringify(body);
      }
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      if (ctrl) o.signal = ctrl.signal;
      let r;
      try {
        r = await (window.erpPreviewDemo?.fetch || window.fetch)(path, o);
      } catch (netErr) {
        if (timer) clearTimeout(timer);
        if (netErr?.name === "AbortError") {
          throw Error(isCommit
            ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
            : `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
        }
        throw Error(netErr?.message || "Network error. Please retry.");
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (isGet && attempt < maxAttempts && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      const raw = await r.text();
      let d = null;
      if (raw) {
        try { d = JSON.parse(raw); } catch { d = null; }
      }
      if (!d || typeof d !== "object") {
        if (r.status === 502 || r.status === 503 || r.status === 504) {
          throw Error(`Server busy or restarting (HTTP ${r.status}). Please retry in a few seconds.`);
        }
        throw Error(`Unexpected response from Tax Master API (HTTP ${r.status || "ERR"}).`);
      }
      if (!r.ok || !d.success) throw Error(d.message || `TAX MASTER REQUEST FAILED (HTTP ${r.status})`);
      return d;
    }
  }

  async function downloadXlsx(includeExisting) {
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const qs = includeExisting ? "?include_existing=true" : "";
    const r = await (window.erpPreviewDemo?.fetch || window.fetch)(`${API}/template.xlsx${qs}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: h
    });
    const ct = String(r.headers.get("content-type") || "").toLowerCase();
    if (!r.ok || ct.includes("application/json") || ct.includes("text/html")) {
      let msg = `Download failed (HTTP ${r.status})`;
      if (ct.includes("application/json")) {
        try { const err = await r.json(); if (err?.message) msg = err.message; } catch {}
      }
      throw Error(msg);
    }
    const blob = await r.blob();
    if (!blob || !blob.size) throw Error("Downloaded Excel file is empty. Please retry.");
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u;
    a.download = includeExisting
      ? `RAJA-ERP-TDS-TCS-Master-Export-${fy()}.xlsx`
      : "RAJA-ERP-TDS-TCS-Standard-Template.xlsx";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 10000);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(Error("Failed to read Excel file."));
      reader.readAsDataURL(file);
    });
  }

  function uniqueId(prefix) {
    let n = 1;
    while (document.getElementById(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  }

  function fmtNum(v) {
    if (v === null || v === undefined || v === "") return "—";
    const n = Number(v);
    return Number.isFinite(n) ? n.toLocaleString("en-IN", { maximumFractionDigits: 4 }) : esc(v);
  }

  function fmtRate(rule) {
    if (!rule) return "—";
    const i = rule.rate_individual_huf;
    const o = rule.rate_others;
    if (i !== null && i !== undefined && o !== null && o !== undefined) {
      return Number(i) === Number(o) ? `${fmtNum(i)}%` : `Ind: ${fmtNum(i)}% · Oth: ${fmtNum(o)}%`;
    }
    if (i !== null && i !== undefined) return `Ind: ${fmtNum(i)}%`;
    if (o !== null && o !== undefined) return `Oth: ${fmtNum(o)}%`;
    return rule.rate_raw ? esc(rule.rate_raw.slice(0, 32)) : "—";
  }

  function fmtThreshold(rule) {
    if (!rule) return "—";
    const parts = [];
    if (rule.threshold_single !== null && rule.threshold_single !== undefined) parts.push(`Single: ₹${fmtNum(rule.threshold_single)}`);
    if (rule.threshold_annual !== null && rule.threshold_annual !== undefined) parts.push(`Annual: ₹${fmtNum(rule.threshold_annual)}`);
    if (parts.length) return parts.join(" · ");
    return rule.threshold_raw ? esc(rule.threshold_raw.slice(0, 34)) : "—";
  }

  function exportCsv(rows) {
    const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const cols = ["category", "code", "old_section", "new_section_2025", "nature_of_payment", "default_return_form", "responsible_deductor", "deduction_trigger", "is_active"];
    const header = [...cols, "rate_raw", "rate_individual_huf", "rate_others", "threshold_raw", "threshold_single", "threshold_annual", "threshold_period", "no_pan_rate_fallback", "effective_from", "needs_manual_review"];
    const lines = [header.join(",")];
    for (const s of rows) {
      const ar = s.active_rule || {};
      lines.push([...cols.map(k => q(s[k])), q(ar.rate_raw), q(ar.rate_individual_huf), q(ar.rate_others), q(ar.threshold_raw), q(ar.threshold_single), q(ar.threshold_annual), q(ar.threshold_period), q(ar.no_pan_rate_fallback), q(String(ar.effective_from || "").slice(0, 10)), q(ar.needs_manual_review)].join(","));
    }
    const u = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = `RAJA-ERP-TDS-TCS-Master-${fy()}.csv`;
    a.click();
    URL.revokeObjectURL(u);
  }

  function render(host) {
    const uid = uniqueId("txm");
    host.innerHTML = `
      <section class="txm-shell" id="${uid}">
        <header class="txm-header">
          <div>
            <div class="txm-kicker">05 FINANCE &amp; TAX COMPLIANCE · COMPLIANCE &amp; TAXES</div>
            <h2>TDS &amp; TCS Master <small>TAX-01</small></h2>
            <p>Offline, date-effective Indian tax sections &amp; rate rules (Domestic TDS, Foreign TDS, TCS). No external live tax API dependency.</p>
          </div>
          <div class="txm-header-actions">
            <button type="button" class="txm-btn txm-btn-excel" data-action="download-template">↓ Excel Template</button>
            <button type="button" class="txm-btn txm-btn-primary" data-action="open-import">↑ Upload Excel (.xlsx)</button>
            <button type="button" class="txm-btn" data-action="export-xlsx">↓ Export Excel</button>
            <button type="button" class="txm-btn" data-action="export">↓ CSV</button>
            <button type="button" class="txm-btn" data-action="seed-file" hidden>Seed Default File</button>
            <button type="button" class="txm-btn erp-refresh-circle-btn" data-action="refresh"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </div>
        </header>

        <div class="txm-pipeline" aria-label="Tax Workflow">
          <span><b>1</b> Payment Code</span>
          <i>→</i>
          <span><b>2</b> Old / New Section</span>
          <i>→</i>
          <span><b>3</b> Trigger</span>
          <i>→</i>
          <span><b>4</b> Rate &amp; No-PAN</span>
          <i>→</i>
          <span><b>5</b> Threshold</span>
          <i>→</i>
          <span><b>6</b> Return Form</span>
        </div>

        <div class="txm-status" data-status role="status"></div>

        <div class="txm-metrics">
          <div><b data-cnt="total">0</b><span>Total Sections</span></div>
          <div><b data-cnt="Domestic TDS">0</b><span>Domestic TDS</span></div>
          <div><b data-cnt="Foreign TDS">0</b><span>Foreign TDS</span></div>
          <div><b data-cnt="TCS">0</b><span>TCS</span></div>
          <div class="is-warn"><b data-cnt="needsReview">0</b><span>Flagged for Review</span></div>
        </div>

        <div class="txm-toolbar">
          <label class="txm-search" for="${uid}_q">⌕ <input id="${uid}_q" type="search" name="tax_search" aria-label="Search tax code, section or nature of payment" placeholder="Search payment code, old/new section, nature, form…" data-f="q"></label>
          <select id="${uid}_cat" name="tax_category" aria-label="Filter by Category" data-f="category">
            <option value="">All Categories</option>
            ${CATEGORIES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
          </select>
          <select id="${uid}_rf" name="tax_return_form" aria-label="Filter by Return Form" data-f="returnForm">
            <option value="">All Return Forms</option>
            ${RETURN_FORMS.map(rf => `<option value="${rf}">${rf}</option>`).join("")}
          </select>
          <select id="${uid}_trg" name="tax_trigger" aria-label="Filter by Deduction Trigger" data-f="trigger">
            <option value="">All Triggers</option>
            ${TRIGGERS.map(t => `<option value="${t}">${t}</option>`).join("")}
          </select>
          <select id="${uid}_rev" name="tax_review" aria-label="Filter by Review Status" data-f="review">
            <option value="">All Rows</option>
            <option value="true">Flagged for Review Only</option>
          </select>
          <label class="txm-date-filter" for="${uid}_asOf">As of <input id="${uid}_asOf" type="date" name="tax_as_of" data-f="txDate" value="${new Date().toISOString().slice(0, 10)}"></label>
        </div>

        <div class="txm-table-panel">
          <div class="txm-table-head">
            <span>TAX SECTION REGISTER (FIXED IDENTITY + ACTIVE RATE RULE)</span>
            <span data-result-count>0 sections</span>
          </div>
          <div class="txm-table-wrap" data-table-wrap></div>
        </div>

        <!-- DETAIL / DATE-EFFECTIVE RULE DRAWER MODAL -->
        <div class="txm-modal" data-detail-modal hidden>
          <div class="txm-modal-card txm-modal-lg" role="dialog" aria-modal="true" aria-labelledby="${uid}_detTitle">
            <div class="txm-modal-head">
              <div>
                <span class="txm-kicker" data-det-kicker>TAX SECTION</span>
                <h3 id="${uid}_detTitle" data-det-title>Section Details &amp; Rate Rules</h3>
              </div>
              <button type="button" class="txm-close" data-action="close-detail" aria-label="Close modal">×</button>
            </div>
            <div data-det-body></div>
            <form class="txm-rule-form" data-rule-form autocomplete="off">
              <h4>Add Date-Effective Rate / Threshold Rule</h4>
              <div class="txm-form-grid">
                <div class="txm-field">
                  <label for="${uid}_rEffFrom">Effective From *</label>
                  <input id="${uid}_rEffFrom" name="effective_from" type="date" required value="${new Date().toISOString().slice(0, 10)}">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rEffTo">Effective To (optional)</label>
                  <input id="${uid}_rEffTo" name="effective_to" type="date">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rRes">Resident Status</label>
                  <select id="${uid}_rRes" name="resident_status">${RESIDENTS.map(r => `<option value="${r}">${r}</option>`).join("")}</select>
                </div>
                <div class="txm-field">
                  <label for="${uid}_rPeriod">Threshold Period</label>
                  <select id="${uid}_rPeriod" name="threshold_period">${PERIODS.map(p => `<option value="${p}">${p}</option>`).join("")}</select>
                </div>
                <div class="txm-field">
                  <label for="${uid}_rInd">Rate · Individual / HUF (%)</label>
                  <input id="${uid}_rInd" name="rate_individual_huf" type="number" step="0.0001" min="0" max="100" placeholder="e.g. 1">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rOth">Rate · Others (%)</label>
                  <input id="${uid}_rOth" name="rate_others" type="number" step="0.0001" min="0" max="100" placeholder="e.g. 2">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rThrS">Threshold · Single (₹)</label>
                  <input id="${uid}_rThrS" name="threshold_single" type="number" step="0.01" min="0" placeholder="e.g. 30000">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rThrA">Threshold · Annual (₹)</label>
                  <input id="${uid}_rThrA" name="threshold_annual" type="number" step="0.01" min="0" placeholder="e.g. 100000">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rNoPan">No-PAN Fallback (%)</label>
                  <input id="${uid}_rNoPan" name="no_pan_rate_fallback" type="number" step="0.0001" min="0" max="100" value="20">
                </div>
                <div class="txm-field">
                  <label for="${uid}_rNote">Audit Note / Reference</label>
                  <input id="${uid}_rNote" name="parse_note" type="text" maxlength="300" placeholder="e.g. Finance Act 2026 amendment">
                </div>
              </div>
              <div class="txm-form-actions">
                <button type="button" class="txm-btn" data-action="close-detail">Close</button>
                <button type="submit" class="txm-btn txm-btn-primary" data-save-rule>Save New Rate Rule</button>
              </div>
            </form>
          </div>
        </div>

        <!-- UPLOAD EXCEL / CSV MODAL -->
        <div class="txm-modal" data-import-modal hidden>
          <div class="txm-modal-card txm-modal-lg" role="dialog" aria-modal="true" aria-labelledby="${uid}_impTitle">
            <div class="txm-modal-head">
              <div>
                <span class="txm-kicker">STANDARD EXCEL &amp; CSV LOADER (PAYMENT CODE → RETURN)</span>
                <h3 id="${uid}_impTitle">Upload TDS &amp; TCS Workbook</h3>
              </div>
              <button type="button" class="txm-close" data-action="close-import" aria-label="Close modal">×</button>
            </div>

            <div class="txm-tabs" role="tablist">
              <button type="button" class="txm-tab is-active" data-imp-tab="xlsx" role="tab" aria-selected="true">Excel Workbook (.xlsx)</button>
              <button type="button" class="txm-tab" data-imp-tab="csv" role="tab" aria-selected="false">CSV / TXT Paste</button>
            </div>

            <div data-imp-pane="xlsx">
              <div class="txm-xlsx-bar">
                <div class="txm-field" style="flex:1 1 260px;">
                  <label for="${uid}_xlsxFile">Select Completed Excel File (.xlsx, max 5 MB)</label>
                  <input id="${uid}_xlsxFile" name="xlsx_file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                </div>
                <div class="txm-field" style="flex:0 0 185px;">
                  <label for="${uid}_xlsxEff">Default Effective From</label>
                  <input id="${uid}_xlsxEff" name="xlsx_effective_from" type="date" value="2025-04-01">
                </div>
              </div>
              <div class="txm-form-note" style="margin:10px 0;">
                Need the standard format? <button type="button" class="txm-link-btn" data-action="download-template">Download Standard Excel Template (.xlsx)</button> — includes dropdown lists, 5 color-coded bands (Payment Code → Section → Trigger → Rate &amp; No-PAN → Threshold → Return Form), and an Instructions Guide.
              </div>
              <div class="txm-preview-wrap" data-xlsx-preview hidden></div>
              <div class="txm-form-actions">
                <button type="button" class="txm-btn" data-action="close-import">Cancel</button>
                <button type="button" class="txm-btn" data-action="preview-xlsx">Validate &amp; Preview</button>
                <button type="button" class="txm-btn txm-btn-primary" data-action="commit-xlsx" disabled>Confirm Import</button>
              </div>
            </div>

            <form data-import-form data-imp-pane="csv" hidden>
              <div class="txm-field" style="margin-bottom:12px;">
                <label for="${uid}_impFile">Upload CSV / TXT File</label>
                <input id="${uid}_impFile" name="csv_file" type="file" accept=".csv,.txt,text/csv,text/plain">
              </div>
              <div class="txm-field" style="margin-bottom:12px;">
                <label for="${uid}_impEff">Default Effective From Date</label>
                <input id="${uid}_impEff" name="effective_from" type="date" value="2025-04-01" required>
              </div>
              <div class="txm-field" style="margin-bottom:12px;">
                <label for="${uid}_impText">Or Paste CSV Contents Directly</label>
                <textarea id="${uid}_impText" name="csvText" rows="8" placeholder="Paste Domestic TDS, Foreign TDS, and TCS CSV rows..."></textarea>
              </div>
              <div class="txm-form-note">Re-importing upserts safely on <code>(category, code, old_section, new_section_2025)</code>. Existing user-added date-effective overrides are never overwritten.</div>
              <div class="txm-form-actions">
                <button type="button" class="txm-btn" data-action="close-import">Cancel</button>
                <button type="submit" class="txm-btn txm-btn-primary" data-submit-import>Import &amp; Seed CSV</button>
              </div>
            </form>
          </div>
        </div>
      </section>`;

    const root = document.getElementById(uid);
    const wrap = $(root, "[data-table-wrap]");
    const statusEl = $(root, "[data-status]");
    const detailModal = $(root, "[data-detail-modal]");
    const importModal = $(root, "[data-import-modal]");
    const ruleForm = $(root, "[data-rule-form]");
    const importForm = $(root, "[data-import-form]");

    let rows = [];
    let selectedId = null;
    let canManage = false;
    let timer = null;
    let pendingXlsxB64 = "";

    const setMsg = (txt, cls = "") => {
      statusEl.textContent = txt || "";
      statusEl.className = "txm-status " + cls;
    };

    function switchImpTab(tab) {
      root.querySelectorAll("[data-imp-tab]").forEach(btn => {
        const active = btn.dataset.impTab === tab;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
      root.querySelectorAll("[data-imp-pane]").forEach(pane => {
        pane.hidden = pane.dataset.impPane !== tab;
      });
    }

    const bulk = window.erpBulkSelect ? window.erpBulkSelect.create({
      unit: "tax section",
      title: "Delete Selected Tax Sections",
      note: "This permanently removes the selected sections and their rate rules.",
      onDelete: async (ids) => {
        try {
          const d = await req(`${API}/bulk-delete`, { ids }, "POST");
          setMsg(d.message || `Deleted ${d.deletedCount || 0} tax section(s).`, "success");
          await load();
          return true;
        } catch (e) {
          setMsg(e.message, "error");
          return false;
        }
      }
    }) : null;

    function drawTable() {
      $(root, "[data-result-count]").textContent = `${rows.length} section${rows.length === 1 ? "" : "s"}`;
      if (!rows.length) {
        if (bulk) bulk.clear();
        wrap.innerHTML = `
          <div class="txm-empty">
            <strong>No TDS &amp; TCS sections loaded yet.</strong>
            <p>Download the Standard Excel Template (with Payment Code → Section → Trigger → Rate &amp; No-PAN → Threshold → Return Form dropdowns), fill your rows, and upload it back — or import a CSV/TXT file directly.</p>
            <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
              <button type="button" class="txm-btn txm-btn-excel" data-action="download-template">↓ Download Excel Template</button>
              <button type="button" class="txm-btn txm-btn-primary" data-action="open-import">↑ Upload Excel (.xlsx)</button>
            </div>
          </div>`;
        return;
      }
      wrap.innerHTML = `
        <table class="txm-table">
          <thead>
            <tr>
              ${bulk && canManage ? bulk.headerCell("Select all tax sections") : ""}
              <th>Code</th>
              <th>Category</th>
              <th>Old Sec</th>
              <th>New Sec (2025)</th>
              <th>Nature of Payment</th>
              <th>Form</th>
              <th>Trigger</th>
              <th>Active Rate</th>
              <th>Threshold</th>
              <th>No-PAN</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(s => {
              const ar = s.active_rule;
              return `
                <tr class="${s.needs_manual_review ? "is-review" : ""} ${s.is_active ? "" : "is-inactive"}">
                  ${bulk && canManage ? bulk.rowCell(s.id, `Select ${s.code}`) : ""}
                  <td class="txm-code">${esc(s.code)}</td>
                  <td><span class="txm-badge txm-cat-${esc(s.category.toLowerCase().replace(/\s+/g, "-"))}">${esc(s.category)}</span></td>
                  <td class="txm-mono">${esc(s.old_section || "—")}</td>
                  <td class="txm-mono">${esc(s.new_section_2025 || "—")}</td>
                  <td class="txm-nature" title="${esc(s.nature_of_payment)}">${esc(s.nature_of_payment)}</td>
                  <td>${esc(s.default_return_form || "—")}</td>
                  <td><span class="txm-badge">${esc(s.deduction_trigger)}</span></td>
                  <td class="txm-rate">${fmtRate(ar)}${s.needs_manual_review ? ' <span class="txm-flag" title="Flagged for manual review">!</span>' : ""}</td>
                  <td class="txm-thr">${fmtThreshold(ar)}</td>
                  <td class="txm-mono">${ar ? fmtNum(ar.no_pan_rate_fallback) + "%" : "20%"}</td>
                  <td><span class="txm-badge ${s.is_active ? "is-active" : "is-off"}">${s.is_active ? "ACTIVE" : "OFF"}</span></td>
                  <td class="txm-actions"><button type="button" data-open-id="${esc(s.id)}">Rules (${s.rule_count || 0})</button></td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>`;
      if (bulk && canManage) {
        bulk.bindTable(wrap.querySelector("table"), { anchorEl: wrap, validIds: rows.map(s => s.id) });
      }
    }

    async function load() {
      const q = $(root, '[data-f="q"]').value.trim();
      const cat = $(root, '[data-f="category"]').value;
      const rf = $(root, '[data-f="returnForm"]').value;
      const trg = $(root, '[data-f="trigger"]').value;
      const rev = $(root, '[data-f="review"]').value;
      const txDate = $(root, '[data-f="txDate"]').value;
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (cat) params.set("category", cat);
      if (rf) params.set("return_form", rf);
      if (trg) params.set("trigger", trg);
      if (rev) params.set("review", rev);
      if (txDate) params.set("transaction_date", txDate);
      try {
        const d = await req(`${API}?${params}`);
        rows = d.sections || [];
        canManage = Boolean(d.permissions?.canManage);
        const counts = d.counts || {};
        $(root, '[data-cnt="total"]').textContent = counts.total || 0;
        $(root, '[data-cnt="Domestic TDS"]').textContent = counts["Domestic TDS"] || 0;
        $(root, '[data-cnt="Foreign TDS"]').textContent = counts["Foreign TDS"] || 0;
        $(root, '[data-cnt="TCS"]').textContent = counts.TCS || 0;
        $(root, '[data-cnt="needsReview"]').textContent = counts.needsReview || 0;
        $(root, '[data-action="seed-file"]').hidden = !d.seedFilePresent || !canManage;
        $(root, '[data-action="open-import"]').hidden = !canManage;
        drawTable();
      } catch (e) {
        setMsg(e.message, "error");
      }
    }

    async function openDetail(id) {
      selectedId = id;
      try {
        const d = await req(`${API}/${id}`);
        const s = d.section;
        const rules = d.rules || [];
        $(root, "[data-det-kicker]").textContent = `${s.category} · CODE ${s.code}`;
        $(root, "[data-det-title]").textContent = `${s.old_section || s.new_section_2025 || s.code} — ${s.nature_of_payment.slice(0, 60)}`;
        $(root, "[data-det-body]").innerHTML = `
          <div class="txm-fixed-grid">
            <div><span>Category</span><b>${esc(s.category)}</b></div>
            <div><span>Code</span><b class="txm-mono">${esc(s.code)}</b></div>
            <div><span>Old Section</span><b class="txm-mono">${esc(s.old_section || "—")}</b></div>
            <div><span>New Section (2025)</span><b class="txm-mono">${esc(s.new_section_2025 || "—")}</b></div>
            <div><span>Default Return Form</span><b>${esc(s.default_return_form || "—")}</b></div>
            <div><span>Deduction Trigger</span><b>${esc(s.deduction_trigger)}</b></div>
            <div class="txm-span-2"><span>Responsible Deductor</span><b>${esc(s.responsible_deductor || "—")}</b></div>
            <div class="txm-span-2"><span>Remarks</span><b>${esc(s.remarks || "—")}</b></div>
          </div>
          <h4 class="txm-subhead">Date-Effective Rate &amp; Threshold History (${rules.length})</h4>
          <div class="txm-table-wrap">
            <table class="txm-table txm-rules-table">
              <thead>
                <tr><th>Effective</th><th>Resident</th><th>Rate (Raw / Parsed)</th><th>Threshold (Raw / Parsed)</th><th>Period</th><th>No-PAN</th><th>Source</th></tr>
              </thead>
              <tbody>
                ${rules.map(r => `
                  <tr class="${r.needs_manual_review ? "is-review" : ""}">
                    <td class="txm-mono">${esc(String(r.effective_from || "").slice(0, 10))} → ${esc(r.effective_to ? String(r.effective_to).slice(0, 10) : "Open")}</td>
                    <td>${esc(r.resident_status)}</td>
                    <td><b>${fmtRate(r)}</b><div class="txm-raw">${esc(r.rate_raw || "")}</div></td>
                    <td><b>${fmtThreshold(r)}</b><div class="txm-raw">${esc(r.threshold_raw || "")}</div></td>
                    <td>${esc(r.threshold_period)}</td>
                    <td class="txm-mono">${fmtNum(r.no_pan_rate_fallback)}%</td>
                    <td>${r.is_seed ? "Seed" : "Override"}${r.parse_note ? `<div class="txm-raw">${esc(r.parse_note)}</div>` : ""}</td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>`;
        ruleForm.hidden = !canManage;
        detailModal.hidden = false;
      } catch (e) {
        setMsg(e.message, "error");
      }
    }

    ruleForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      if (!selectedId) return;
      const fd = new FormData(ruleForm);
      const payload = Object.fromEntries(fd.entries());
      const btn = $(ruleForm, "[data-save-rule]");
      btn.disabled = true;
      try {
        await req(`${API}/${selectedId}/rules`, payload, "POST");
        setMsg("New date-effective rate rule saved.", "success");
        ruleForm.reset();
        await openDetail(selectedId);
        await load();
      } catch (e) {
        setMsg(e.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    const xlsxInput = $(root, `input[name="xlsx_file"]`);
    const xlsxPreviewEl = $(root, "[data-xlsx-preview]");
    const commitXlsxBtn = $(root, '[data-action="commit-xlsx"]');

    function renderXlsxPreview(d) {
      const sum = d.summary || {};
      const rfChips = Object.entries(sum.byReturnForm || {}).map(([k, v]) => `<span class="txm-badge">${esc(k)}: ${v}</span>`).join(" ");
      const rowsHtml = (d.previewRows || []).map(r => `
        <tr class="${r.status === "ERROR" ? "is-error" : (r.status === "WARNING" ? "is-review" : "")}">
          <td class="txm-mono">${esc(r.excelRow)}</td>
          <td><span class="txm-badge ${r.status === "VALID" ? "is-active" : (r.status === "ERROR" ? "is-off" : "is-warn")}">${esc(r.status)}</span></td>
          <td class="txm-code">${esc(r.code || "—")}</td>
          <td>${esc(r.category)}</td>
          <td class="txm-mono">${esc(r.old_section || "—")} → ${esc(r.new_section_2025 || "—")}</td>
          <td>${esc(r.deduction_trigger)}</td>
          <td class="txm-mono">${r.rate_individual_huf ?? "—"}% / ${r.rate_others ?? "—"}%</td>
          <td class="txm-mono">${r.no_pan_rate_fallback ?? 20}%</td>
          <td class="txm-mono">${esc(r.threshold_period || "NONE")}${r.threshold_single != null ? " S:" + fmtNum(r.threshold_single) : ""}${r.threshold_annual != null ? " A:" + fmtNum(r.threshold_annual) : ""}</td>
          <td><b>${esc(r.default_return_form || "—")}</b></td>
          <td class="txm-raw">${esc([...(r.issues || []), r.parse_note || ""].filter(Boolean).join(" ") || "OK")}</td>
        </tr>`).join("");
      xlsxPreviewEl.innerHTML = `
        <div class="txm-preview-summary">
          <div><b>${sum.total || 0}</b> Total</div>
          <div class="is-ok"><b>${sum.valid || 0}</b> Valid</div>
          <div class="is-warn"><b>${sum.warning || 0}</b> Review</div>
          <div class="is-err"><b>${sum.error || 0}</b> Errors</div>
          <div class="txm-preview-rf">Return Forms: ${rfChips || "—"}</div>
        </div>
        ${(d.warnings || []).length ? `<div class="txm-status error" style="margin:6px 0;">${esc(d.warnings.join(" "))}</div>` : ""}
        <div class="txm-table-wrap" style="max-height:280px;">
          <table class="txm-table">
            <thead>
              <tr><th>Row</th><th>Status</th><th>Code</th><th>Category</th><th>Sec (Old → New)</th><th>Trigger</th><th>Rate (Ind/Oth)</th><th>No-PAN</th><th>Threshold</th><th>Return</th><th>Notes / Errors</th></tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`;
      xlsxPreviewEl.hidden = false;
      commitXlsxBtn.disabled = (sum.valid || 0) + (sum.warning || 0) === 0;
    }

    xlsxInput.addEventListener("change", () => {
      pendingXlsxB64 = "";
      xlsxPreviewEl.hidden = true;
      xlsxPreviewEl.innerHTML = "";
      commitXlsxBtn.disabled = true;
    });

    async function runXlsx(mode) {
      const f = xlsxInput.files?.[0];
      if (!f && !pendingXlsxB64) { setMsg("Please select an .xlsx Excel file first.", "error"); return; }
      const eff = $(root, `input[name="xlsx_effective_from"]`).value || "2025-04-01";
      const prevBtn = $(root, '[data-action="preview-xlsx"]');
      prevBtn.disabled = true;
      commitXlsxBtn.disabled = true;
      try {
        if (!pendingXlsxB64) pendingXlsxB64 = await fileToBase64(f);
        const d = await req(`${API}/import-xlsx`, { fileBase64: pendingXlsxB64, fileName: f?.name || "upload.xlsx", mode, effective_from: eff }, "POST");
        if (mode === "preview") {
          renderXlsxPreview(d);
          const s = d.summary || {};
          setMsg(`Preview ready (${d.sheetName}): ${s.valid || 0} valid, ${s.warning || 0} review, ${s.error || 0} errors.`, s.error ? "error" : "success");
        } else {
          const c = d.seededCounts || {};
          const rfText = Object.entries(d.byReturnForm || {}).map(([k, v]) => `${k}: ${v}`).join(", ");
          importModal.hidden = true;
          xlsxInput.value = "";
          pendingXlsxB64 = "";
          xlsxPreviewEl.hidden = true;
          setMsg(`Imported ${c.total || 0} rows from Excel — Domestic TDS: ${c["Domestic TDS"] || 0}, Foreign TDS: ${c["Foreign TDS"] || 0}, TCS: ${c.TCS || 0}${d.skippedErrorRows ? `, Skipped Errors: ${d.skippedErrorRows}` : ""}${rfText ? ` · Returns (${rfText})` : ""}.`, "success");
          await load();
        }
      } catch (e) {
        setMsg(e.message, "error");
        if (mode === "preview") xlsxPreviewEl.hidden = true;
      } finally {
        prevBtn.disabled = false;
      }
    }

    const fileInput = $(root, `input[name="csv_file"]`);
    fileInput.addEventListener("change", async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      $(root, `textarea[name="csvText"]`).value = await f.text();
    });

    importForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const csvText = $(root, `textarea[name="csvText"]`).value;
      const eff = $(root, `input[name="effective_from"]`).value;
      const btn = $(importForm, "[data-submit-import]");
      btn.disabled = true;
      try {
        const d = await req(`${API}/import-csv`, { csvText, effective_from: eff }, "POST");
        const c = d.seededCounts || {};
        importModal.hidden = true;
        importForm.reset();
        setMsg(`Imported ${c.total || 0} rows — Domestic TDS: ${c["Domestic TDS"] || 0}, Foreign TDS: ${c["Foreign TDS"] || 0}, TCS: ${c.TCS || 0}, Flagged for review: ${(d.flaggedForReview || []).length}.`, "success");
        await load();
      } catch (e) {
        setMsg(e.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.impTab) { switchImpTab(b.dataset.impTab); return; }
      if (b.dataset.openId) { openDetail(b.dataset.openId); return; }
      if (b.dataset.action === "refresh") { await window.runWithButtonRefresh(b, load); return; }
      if (b.dataset.action === "export") { exportCsv(rows); return; }
      if (b.dataset.action === "download-template" || b.dataset.action === "export-xlsx") {
        const inc = b.dataset.action === "export-xlsx";
        b.disabled = true;
        try {
          await downloadXlsx(inc);
          setMsg(inc ? "Excel export downloaded (edit & re-upload safe)." : "Standard Excel template downloaded.", "success");
        } catch (e) {
          setMsg(e.message, "error");
        } finally {
          b.disabled = false;
        }
        return;
      }
      if (b.dataset.action === "preview-xlsx") { runXlsx("preview"); return; }
      if (b.dataset.action === "commit-xlsx") { runXlsx("commit"); return; }
      if (b.dataset.action === "open-import") { switchImpTab("xlsx"); importModal.hidden = false; return; }
      if (b.dataset.action === "close-import") { importModal.hidden = true; return; }
      if (b.dataset.action === "close-detail") { detailModal.hidden = true; selectedId = null; return; }
      if (b.dataset.action === "seed-file") {
        b.disabled = true;
        try {
          const d = await req(`${API}/seed`, {});
          const c = d.seededCounts || {};
          setMsg(`Seeded ${c.total || 0} rows from New Text Document.txt (Domestic: ${c["Domestic TDS"] || 0}, Foreign: ${c["Foreign TDS"] || 0}, TCS: ${c.TCS || 0}).`, "success");
          await load();
        } catch (e) {
          setMsg(e.message, "error");
        } finally {
          b.disabled = false;
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-f]") && ev.target.dataset.f !== "q") load();
    });
    root.addEventListener("input", ev => {
      if (ev.target.matches('[data-f="q"]')) {
        clearTimeout(timer);
        timer = setTimeout(load, 180);
      }
    });

    if (window.erpShortcuts) {
      const hintBtn = (sel, lbl, combo) => {
        const el = root.querySelector(sel);
        if (el) window.erpShortcuts.setTitleHint(el, lbl, combo);
      };
      hintBtn('[data-action="refresh"]', "Refresh", "F5");
      hintBtn('[data-action="export-xlsx"]', "Export Excel", "Alt+E");
      hintBtn('[data-action="open-import"]', "Upload Excel", "Alt+I");

      window.erpShortcuts.register("TAX-01", root, {
        showStrip: true,
        meta: "TAX-01",
        closeModal: () => {
          if (importModal && !importModal.hidden) { importModal.hidden = true; return true; }
          if (detailModal && !detailModal.hidden) { detailModal.hidden = true; selectedId = null; return true; }
          return false;
        },
        items: [
          { combo: "F5", label: "Refresh", run: () => load() },
          { combo: "Alt+E", label: "Export Excel", run: () => { downloadXlsx(true).then(() => setMsg("Excel export downloaded (edit & re-upload safe).", "success")).catch(e => setMsg(e.message, "error")); } },
          { combo: "Alt+I", label: "Upload Excel", when: () => canManage, run: () => { switchImpTab("xlsx"); importModal.hidden = false; } },
          { combo: "Escape", label: "Close Modal", when: () => !importModal.hidden || !detailModal.hidden, run: () => { if (!importModal.hidden) importModal.hidden = true; else if (!detailModal.hidden) { detailModal.hidden = true; selectedId = null; } } }
        ]
      });
    }

    load();
  }

  // Reusable lookup helper for Party, Expense, Compliance & Voucher forms
  window.erpTaxLookup = {
    async fetch({ code, transaction_date, deductee_type = "OTHERS", resident_status = "BOTH" } = {}) {
      if (!code) throw Error("Tax code is required for lookup");
      const params = new URLSearchParams({
        code: String(code).trim(),
        transaction_date: transaction_date || new Date().toISOString().slice(0, 10),
        deductee_type: String(deductee_type).toUpperCase(),
        resident_status: String(resident_status).toUpperCase()
      });
      return req(`${API}/lookup?${params}`);
    }
  };

  window.erpTaxMaster = { render };
})();
