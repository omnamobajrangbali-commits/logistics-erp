"use strict";
(() => {
  const API = "/api/finance/gl-accounts";
  const T = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];
  const ROOT_META = [
    { token: "ROOT:ASSET", code: "1000", type: "ASSET", name: "Assets" },
    { token: "ROOT:LIABILITY", code: "2000", type: "LIABILITY", name: "Liabilities" },
    { token: "ROOT:EQUITY", code: "3000", type: "EQUITY", name: "Equity" },
    { token: "ROOT:INCOME", code: "4000", type: "INCOME", name: "Income" },
    { token: "ROOT:EXPENSE", code: "5000", type: "EXPENSE", name: "Expenses" }
  ];
  const ROOT_LABEL = Object.fromEntries(ROOT_META.map(r => [r.type, `${r.code} · ${r.name.toUpperCase()}`]));
  const SUB_LEDGERS = ["NONE", "VEHICLE", "CUSTOMER", "VENDOR", "EMPLOYEE", "BANK"];
  const TDS_SECTIONS = ["194C", "194I", "194J", "194H", "194Q"];
  const ITC_OPTIONS = ["ELIGIBLE", "INELIGIBLE", "RESTRICTED", "PARTIAL"];
  const GST_API = "/api/finance/gst-classifications";

  const $ = (r, s) => s === undefined ? document.querySelector(r) : (r && typeof r.querySelector === "function" ? r.querySelector(s) : null);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";

  async function req(path, body, method, _retry = 0) {
    const reqMethod = String(method || (body === undefined ? "GET" : "POST")).toUpperCase();
    const isGet = reqMethod === "GET" || reqMethod === "HEAD";
    const isPreview = !isGet && (String(body?.mode || "").toLowerCase() === "preview" || /preview|parse/i.test(String(path)));
    const isCommit = !isGet && !isPreview && (String(body?.mode || "").toLowerCase() === "commit" || /import|commit/i.test(String(path)));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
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
      if (netErr?.name === "AbortError") {
        throw Error(isCommit
          ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
          : `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
      }
      throw Error(netErr?.message || "Network error. Please retry.");
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (isGet && _retry < 1 && (r.status === 502 || r.status === 503 || r.status === 504)) {
      await new Promise(res => setTimeout(res, 800));
      return req(path, body, method, _retry + 1);
    }
    const raw = await r.text();
    let d = null;
    if (raw) {
      try { d = JSON.parse(raw); } catch { d = null; }
    }
    if (!d || typeof d !== "object") {
      const hint = r.status === 404
        ? "GL Master API endpoint not found (HTTP 404). Redeploy latest backend."
        : (r.status >= 500
          ? `Server temporarily unavailable (HTTP ${r.status}). Click Refresh.`
          : `Unexpected response from server (HTTP ${r.status || "ERR"}).`);
      throw Error(hint);
    }
    if (!r.ok || !d.success) throw Error(d.message || `GL MASTER REQUEST FAILED (HTTP ${r.status})`);
    return d;
  }

  function msg(r, t, c) {
    const n = $(r, "[data-gl-status]");
    if (n) {
      n.textContent = t || "";
      n.className = "glm-status " + (c || "");
    }
  }

  function exportCsv(rows, mode) {
    const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const cols = mode === "structure"
      ? ["gl_code", "account_name", "parent_group", "account_type", "status"]
      : ["gl_code", "account_name", "parent_group", "account_type", "normal_balance", "sub_ledger_type", "gst_applicable", "default_gst_classification_code", "default_itc_treatment", "tds_section", "allow_manual_journal", "status"];
    const data = [cols.join(","), ...rows.map(x => cols.map(k => q(x[k])).join(","))].join("\r\n");
    const u = URL.createObjectURL(new Blob(["\uFEFF" + data], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = `RAJA-ERP-${mode === "structure" ? "GL-01-Structure" : "Ledger-Master"}-${fy()}.csv`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 4000);
  }

  const typeBadge = t => `<span class="glm-badge glm-badge-${esc(String(t || "").toLowerCase())}">${esc(t)}</span>`;

  function uniqueId(prefix) {
    let n = 1;
    while (document.getElementById(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  }

  function render(host) {
    if (!cid()) {
      host.innerHTML = '<section class="glm-shell"><p class="glm-error">Select an active company and financial year first.</p></section>';
      return;
    }

    const uid = uniqueId("glm");
    host.innerHTML = `
      <section class="glm-shell" id="${uid}">
        <header class="glm-header">
          <div>
            <div class="glm-kicker">05 FINANCE &amp; TAX COMPLIANCE · GENERAL LEDGER</div>
            <h2>Chart of Accounts <small>GL-01 STRUCTURE</small></h2>
            <p>FY ${esc(fy())} · Clean 3-field Account Grouping in GL-01 · Posting Ledgers &amp; GST/TDS rules separated in Ledger Master</p>
          </div>
          <div class="glm-header-actions">
            <button type="button" class="glm-btn glm-btn-primary" data-action="new-primary">＋ Add Group</button>
            <button type="button" class="glm-btn erp-refresh-circle-btn" data-action="refresh"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            <button type="button" class="glm-btn" data-action="csv">↓ Export CSV</button>
            <button type="button" class="glm-btn" data-action="seed" hidden>Seed Defaults</button>
          </div>
        </header>

        <nav class="glm-module-tabs" role="tablist" aria-label="Finance Account Views">
          <button type="button" class="glm-mod-tab is-active" role="tab" aria-selected="true" data-mod-tab="structure">
            01 · Account Structure (GL-01) <span class="glm-tab-count" data-tab-count="groups">0</span>
          </button>
          <button type="button" class="glm-mod-tab" role="tab" aria-selected="false" data-mod-tab="ledgers">
            02 · Ledger Master (Posting Accounts) <span class="glm-tab-count" data-tab-count="ledgers">0</span>
          </button>
        </nav>

        <div class="glm-status" data-gl-status role="status"></div>

        <div class="glm-metrics">
          <div><b data-count="groups">0</b><span>GL-01 Groups</span></div>
          <div><b data-count="ledgers">0</b><span>Posting Ledgers</span></div>
          <div><b data-count="vehicle">0</b><span>Vehicle-Linked Ledgers</span></div>
          <div><b data-count="active">0</b><span>Active Nodes</span></div>
        </div>

        <!-- TAB 01 TOOLBAR: Minimal Account Structure -->
        <div class="glm-toolbar" data-toolbar="structure">
          <label class="glm-search" for="${uid}_sQ">⌕ <input type="search" id="${uid}_sQ" name="gl_struct_search" aria-label="Search GL code or group name" autocomplete="off" placeholder="Search GL code, group or parent heading…" data-s-filter="q"></label>
          <select id="${uid}_sType" name="gl_struct_type" aria-label="Filter by Category" data-s-filter="type">
            <option value="">All Categories</option>
            ${ROOT_META.map(r => `<option value="${r.type}">${r.code} · ${r.name}</option>`).join("")}
          </select>
          <select id="${uid}_sStatus" name="gl_struct_status" aria-label="Filter by Status" data-s-filter="status">
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <div class="glm-view-switch">
            <button type="button" class="is-active" data-s-view="table">▦ Excel Sheet</button>
            <button type="button" data-s-view="tree">⇶ Tree View</button>
          </div>
        </div>

        <!-- TAB 02 TOOLBAR: Dedicated Ledger Master -->
        <div class="glm-toolbar" data-toolbar="ledgers" hidden>
          <label class="glm-search" for="${uid}_lQ">⌕ <input type="search" id="${uid}_lQ" name="gl_ledger_search" aria-label="Search ledger code or name" autocomplete="off" placeholder="Search ledger code, name or mapped GL group…" data-l-filter="q"></label>
          <select id="${uid}_lGroup" name="gl_ledger_group" aria-label="Filter by Mapped GL-01 Group" data-l-filter="group">
            <option value="">All GL-01 Groups</option>
          </select>
          <select id="${uid}_lSub" name="gl_ledger_sub" aria-label="Filter by Sub-Ledger" data-l-filter="sub">
            <option value="">All Sub-Ledgers</option>
            ${SUB_LEDGERS.map(x => `<option value="${x}">${x}</option>`).join("")}
          </select>
          <select id="${uid}_lStatus" name="gl_ledger_status" aria-label="Filter Ledger Status" data-l-filter="status">
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        <div class="glm-formula-bar">
          <span class="glm-name-box" data-active-cell>A1</span>
          <span class="glm-fx">fx</span>
          <span class="glm-formula-value" data-cell-value>GL-01 stores only Parent Heading · Name · Auto Code (e.g. 1000 → 1100 → 1100-01)</span>
        </div>

        <div class="glm-list-panel">
          <div class="glm-list-head">
            <span data-list-title>GL-01 ACCOUNT STRUCTURE · EXCEL GROUPING SHEET</span>
            <span data-result-count>0 records</span>
          </div>
          <div data-gl-list></div>
        </div>

        <footer class="glm-footer">
          <span>GL-01 = Minimal 3-Field Structure · Ledger Master = Posting Rules (GST / TDS / Sub-Ledger)</span>
          <span>Existing DB rows &amp; Vehicle Master links preserved safely</span>
        </footer>

        <!-- MODAL 01: STRICT 3-FIELD GL-01 STRUCTURE NODE -->
        <div class="glm-modal" data-struct-modal hidden>
          <div class="glm-modal-card glm-modal-sm" role="dialog" aria-modal="true" aria-labelledby="${uid}_sModalTitle">
            <div class="glm-modal-head">
              <div>
                <span class="glm-kicker">GL-01 · ACCOUNT STRUCTURE</span>
                <h3 id="${uid}_sModalTitle" data-struct-title>Add Group / Heading</h3>
              </div>
              <button type="button" class="glm-close" data-action="close-struct" aria-label="Close modal">×</button>
            </div>
            <form data-struct-form autocomplete="off">
              <div class="glm-form-grid glm-form-stack">
                <div class="glm-field">
                  <label for="${uid}_sParent">1. PARENT GROUP / HEADING *</label>
                  <select id="${uid}_sParent" name="parent_gl_id" required></select>
                </div>
                <div class="glm-field">
                  <label for="${uid}_sName">2. NAME (GROUP / SUB-GROUP / LINE ITEM) *</label>
                  <input id="${uid}_sName" name="account_name" type="text" required maxlength="180" placeholder="e.g. Cash & Bank, Vehicles, Direct Expenses">
                </div>
                <div class="glm-field">
                  <label for="${uid}_sCode">3. AUTO-GENERATED CODE</label>
                  <input id="${uid}_sCode" name="gl_code" type="text" readonly placeholder="Auto-calculated from parent">
                </div>
              </div>
              <div class="glm-form-note">Code is derived automatically from the selected Parent Heading (e.g. <strong>1000 → 1100 → 1100-01</strong>). To configure GST, TDS, or Sub-Ledger rules, use tab <strong>02 · Ledger Master</strong>.</div>
              <div class="glm-form-actions">
                <button type="button" class="glm-btn" data-action="close-struct">Cancel</button>
                <button type="submit" class="glm-btn glm-btn-primary" data-save-struct>Save Group</button>
              </div>
            </form>
          </div>
        </div>

        <!-- MODAL 02: DEDICATED POSTING LEDGER MASTER -->
        <div class="glm-modal" data-ledger-modal hidden>
          <div class="glm-modal-card" role="dialog" aria-modal="true" aria-labelledby="${uid}_lModalTitle">
            <div class="glm-modal-head">
              <div>
                <span class="glm-kicker">02 · LEDGER MASTER (POSTING ACCOUNT)</span>
                <h3 id="${uid}_lModalTitle" data-ledger-title>Create Posting Ledger</h3>
              </div>
              <button type="button" class="glm-close" data-action="close-ledger" aria-label="Close modal">×</button>
            </div>
            <form data-ledger-form autocomplete="off">
              <div class="glm-form-grid">
                <div class="glm-field glm-span-2">
                  <label for="${uid}_lParent">MAPPED GL-01 GROUP / HEADING *</label>
                  <select id="${uid}_lParent" name="parent_gl_id" required></select>
                </div>
                <div class="glm-field">
                  <label for="${uid}_lName">LEDGER NAME *</label>
                  <input id="${uid}_lName" name="account_name" type="text" required maxlength="180" placeholder="e.g. Commercial Vehicles — EV Fleet">
                </div>
                <div class="glm-field">
                  <label for="${uid}_lCode">AUTO-GENERATED LEDGER CODE</label>
                  <input id="${uid}_lCode" name="gl_code" type="text" readonly placeholder="Derived from GL-01 Group">
                </div>
                <div class="glm-field">
                  <label for="${uid}_lSub">SUB-LEDGER LINK</label>
                  <select id="${uid}_lSub" name="sub_ledger_type">${SUB_LEDGERS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                </div>
                <div class="glm-field">
                  <label for="${uid}_lTds">TDS SECTION</label>
                  <input id="${uid}_lTds" name="tds_section" list="${uid}_tdsList" maxlength="12" placeholder="e.g. 194C, 194I, 194J">
                  <datalist id="${uid}_tdsList">${TDS_SECTIONS.map(x => `<option value="${x}">`).join("")}</datalist>
                </div>
                <label class="glm-check" for="${uid}_lGst"><input id="${uid}_lGst" type="checkbox" name="gst_applicable"> GST Applicable</label>
                <label class="glm-check" for="${uid}_lManual"><input id="${uid}_lManual" type="checkbox" name="allow_manual_journal" checked> Allow Manual Journal</label>
                <div class="glm-gst-section" data-gst-config-box>
                  <div class="glm-gst-section-title">
                    <span>GST Configuration (GST-001 Link &amp; Default Treatment)</span>
                    <span class="glm-muted" style="font-size:10.5px;">Supports multiple classifications per ledger</span>
                  </div>
                  <div class="glm-form-grid" style="padding:0;gap:8px 10px;">
                    <div class="glm-field">
                      <label for="${uid}_lGstCls">DEFAULT GST CLASSIFICATION</label>
                      <select id="${uid}_lGstCls" name="default_gst_classification_id"><option value="">— None —</option></select>
                    </div>
                    <div class="glm-field">
                      <label for="${uid}_lGstItc">DEFAULT ITC TREATMENT</label>
                      <select id="${uid}_lGstItc" name="default_itc_treatment">
                        <option value="">— Inherit from GST-01 —</option>
                        ${ITC_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}
                      </select>
                    </div>
                    <div class="glm-field">
                      <label for="${uid}_lGstFrom">GST EFFECTIVE FROM</label>
                      <input id="${uid}_lGstFrom" name="gst_effective_from" type="date">
                    </div>
                    <div class="glm-field">
                      <label for="${uid}_lGstTo">GST EFFECTIVE TO</label>
                      <input id="${uid}_lGstTo" name="gst_effective_to" type="date">
                    </div>
                  </div>
                  <div data-gst-multimap-box hidden>
                    <div class="glm-gst-section-title" style="margin-top:10px;margin-bottom:4px;">
                      <span>Linked GST Classifications (Multi-Map)</span>
                    </div>
                    <div class="glm-gst-map-list" data-gst-map-list></div>
                    <div class="glm-gst-map-add">
                      <select data-map-cls><option value="">+ Add classification…</option></select>
                      <select data-map-itc>${ITC_OPTIONS.map(x => `<option value="${x}">${x}</option>`).join("")}</select>
                      <input type="date" data-map-from title="Effective From">
                      <input type="date" data-map-to title="Effective To">
                      <button type="button" class="glm-btn" data-action="add-gst-map" style="padding:6px 10px;font-size:12px;">＋ Link</button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="glm-form-note">Posting ledgers inherit Account Type &amp; Normal Balance from the mapped GL-01 Group and connect automatically to Vehicle Master (VHC-01 to VHC-04) &amp; GST Vouchers (VCH-PUR / VCH-SAL).</div>
              <div class="glm-form-actions">
                <button type="button" class="glm-btn" data-action="close-ledger">Cancel</button>
                <button type="submit" class="glm-btn glm-btn-primary" data-save-ledger>Save Posting Ledger</button>
              </div>
            </form>
          </div>
        </div>
      </section>`;

    const root = document.getElementById(uid);
    const list = $(root, "[data-gl-list]");
    const structModal = $(root, "[data-struct-modal]");
    const structForm = $(root, "[data-struct-form]");
    const ledgerModal = $(root, "[data-ledger-modal]");
    const ledgerForm = $(root, "[data-ledger-form]");

    let accounts = [];
    let gstClasses = [];
    let perms = {};
    let modTab = "structure"; // "structure" | "ledgers"
    let sView = "table"; // "table" | "tree"
    let editingStruct = null;
    let editingLedger = null;
    let timer = null;

    const groups = () => accounts.filter(a => a.is_group);
    const activeGroups = () => groups().filter(a => a.status === "ACTIVE").sort((a, b) => a.gl_code.localeCompare(b.gl_code));
    const ledgers = () => accounts.filter(a => !a.is_group);

    function parentOptionsHtml(excludeId = "", includeRoots = true) {
      const grpItems = activeGroups().filter(a => a.id !== excludeId);
      const roots = includeRoots
        ? `<optgroup label="Top-Level Headings (1000–5000)">${ROOT_META.map(r => `<option value="${r.token}">${r.code} · ${r.name}</option>`).join("")}</optgroup>`
        : "";
      const nested = grpItems.length
        ? `<optgroup label="Existing GL-01 Groups">${grpItems.map(a => `<option value="${esc(a.id)}">${esc(a.gl_code)} · ${esc(a.account_name)}</option>`).join("")}</optgroup>`
        : "";
      return roots + nested;
    }

    function getDepth(a, byId) {
      let d = 0, p = a.parent_gl_id ? byId.get(a.parent_gl_id) : null;
      while (p && d < 6) {
        d++;
        p = p.parent_gl_id ? byId.get(p.parent_gl_id) : null;
      }
      return d;
    }

    function filteredGroups() {
      const q = $(root, '[data-s-filter="q"]').value.toLowerCase().trim();
      const t = $(root, '[data-s-filter="type"]').value;
      const st = $(root, '[data-s-filter="status"]').value;
      return groups().filter(a =>
        (!q || (a.gl_code + " " + a.account_name + " " + (a.parent_group || "")).toLowerCase().includes(q)) &&
        (!t || a.account_type === t) &&
        (st === "ALL" || a.status === st)
      ).sort((a, b) => a.gl_code.localeCompare(b.gl_code));
    }

    function filteredLedgers() {
      const q = $(root, '[data-l-filter="q"]').value.toLowerCase().trim();
      const g = $(root, '[data-l-filter="group"]').value;
      const s = $(root, '[data-l-filter="sub"]').value;
      const st = $(root, '[data-l-filter="status"]').value;
      return ledgers().filter(a =>
        (!q || (a.gl_code + " " + a.account_name + " " + (a.parent_group || "")).toLowerCase().includes(q)) &&
        (!g || a.parent_gl_id === g) &&
        (!s || a.sub_ledger_type === s) &&
        (st === "ALL" || a.status === st)
      ).sort((a, b) => a.gl_code.localeCompare(b.gl_code));
    }

    function syncGroupFilterDropdown() {
      const sel = $(root, '[data-l-filter="group"]');
      if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = '<option value="">All GL-01 Groups</option>' +
        groups().slice().sort((a, b) => a.gl_code.localeCompare(b.gl_code))
          .map(a => `<option value="${esc(a.id)}">${esc(a.gl_code)} · ${esc(a.account_name)}</option>`).join("");
      sel.value = cur;
    }

    function rowActions(a, isStruct) {
      let x = "";
      if (isStruct && perms.canCreate && a.status === "ACTIVE") {
        x += `<button type="button" data-add-sub="${esc(a.id)}" title="Add sub-group under ${esc(a.gl_code)}">＋Sub</button>`;
      }
      if (perms.canEdit) x += `<button type="button" data-edit-${isStruct ? "struct" : "ledger"}="${esc(a.id)}">Edit</button>`;
      if (a.status === "ACTIVE" && perms.canDeactivate) x += `<button type="button" data-status="${esc(a.id)}" data-next="INACTIVE">Off</button>`;
      if (a.status === "INACTIVE" && perms.canActivate) x += `<button type="button" data-status="${esc(a.id)}" data-next="ACTIVE">On</button>`;
      return x;
    }

    const glBulk = window.erpBulkSelect ? window.erpBulkSelect.create({
      unit: "GL record",
      title: "Delete Selected GL Accounts / Groups",
      note: "Groups with child accounts or ledgers referenced in transactions/vehicle accounting are safely skipped.",
      onDelete: async (ids) => {
        try {
          const d = await req(API + "/bulk-delete", { ids }, "POST");
          const skipped = Array.isArray(d.skipped) ? d.skipped : [];
          const skippedCodes = skipped
            .map(item => {
              const code = item.code || item.gl_code || "Unknown GL code";
              const reason = item.reason ? ` (${item.reason})` : "";
              return `${code}${reason}`;
            });

          // Clear the bulk selector after a successful API response, including partial deletes.
          // The selector is shared by GL-01 and Ledger Master, so this fixes both tabs.
          glBulk?.clear();
          await load(); // Re-fetch persisted rows and redraw both KPI counters.

          const summary = d.message || `Deleted ${d.deletedCount || 0} record(s).`;
          const skippedNote = skippedCodes.length
            ? ` Skipped GL code(s): ${skippedCodes.join(", ")}.`
            : "";
          msg(root, summary + skippedNote, skipped.length ? "" : "success");
          return true;
        } catch (e) {
          msg(root, e.message || "Bulk delete failed.", "error");
          return false;
        }
      }
    }) : null;

    function renderStructure(known) {
      const rows = filteredGroups();
      $(root, "[data-list-title]").textContent = "GL-01 ACCOUNT STRUCTURE · EXCEL GROUPING SHEET";
      $(root, "[data-result-count]").textContent = `${rows.length} groups`;
      const allByParent = new Map();
      accounts.forEach(a => {
        if (!a.parent_gl_id) return;
        const c = allByParent.get(a.parent_gl_id) || { g: 0, l: 0 };
        if (a.is_group) c.g++; else c.l++;
        allByParent.set(a.parent_gl_id, c);
      });

      if (sView === "table") {
        list.className = "glm-table-wrap";
        const inlineRow = perms.canCreate ? `
          <tr class="glm-inline-row" data-struct-inline-row data-sheet-row="new">
            ${glBulk && perms.canDeactivate ? `<td class="bs-check-col"></td>` : ""}
            <td class="glm-row-index">＋</td>
            <td><input id="${uid}_siCode" name="si_code" aria-label="Auto-Generated Code" data-si="code" readonly placeholder="Auto"></td>
            <td><input id="${uid}_siName" name="si_name" aria-label="New Group or Heading Name" data-si="name" maxlength="180" placeholder="Enter Group / Sub-group / Line Item name & press Enter…"></td>
            <td colspan="2"><select id="${uid}_siParent" name="si_parent" aria-label="Parent Group or Heading" data-si="parent">${parentOptionsHtml("", true)}</select></td>
            <td class="glm-cell-center"><span class="glm-muted">—</span></td>
            <td class="glm-cell-center"><span class="glm-muted">—</span></td>
            <td class="glm-cell-center"><span class="glm-badge glm-badge-active">ACTIVE</span></td>
            <td class="glm-actions-cell"><button type="button" class="glm-inline-save" data-si-save>＋ Add</button></td>
          </tr>` : "";

        const letters = glBulk && perms.canDeactivate ? ["", "", "A", "B", "C", "D", "E", "F", "G", "H"] : ["", "A", "B", "C", "D", "E", "F", "G", "H"];
        list.innerHTML = `
          <table class="glm-table">
            <thead>
              <tr class="glm-col-letters">${letters.map(l => `<th>${l}</th>`).join("")}</tr>
              <tr class="glm-col-headers">
                ${glBulk && perms.canDeactivate ? glBulk.headerCell("Select all GL groups") : ""}
                <th>#</th>
                <th>GL Code</th>
                <th>Group / Heading Name</th>
                <th>Parent Heading</th>
                <th>Category</th>
                <th>Sub-Groups</th>
                <th>Ledgers</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${inlineRow}
              ${rows.map((a, i) => {
                const depth = getDepth(a, known);
                const padPx = depth > 0 ? depth * 18 : 0;
                const prefix = depth > 0 ? `<span class="glm-indent-dot">└</span>` : `<span class="glm-grp-icon">📁</span>`;
                const counts = allByParent.get(a.id) || { g: 0, l: 0 };
                return `
                  <tr data-sheet-row="${esc(a.id)}" data-struct-id="${esc(a.id)}" class="is-group ${a.status === "INACTIVE" ? "is-inactive" : ""}">
                    ${glBulk && perms.canDeactivate ? glBulk.rowCell(a.id, `Select ${a.gl_code}`) : ""}
                    <td class="glm-row-index">${i + 1}</td>
                    <td class="glm-cell-code">${esc(a.gl_code)}</td>
                    <td class="glm-cell-name" style="padding-left:${12 + padPx}px;">${prefix}${esc(a.account_name)}</td>
                    <td>${a.parent_group ? esc(a.parent_group) : `<span class="glm-muted">${esc(ROOT_LABEL[a.account_type] || "Root")}</span>`}</td>
                    <td class="glm-cell-center">${typeBadge(a.account_type)}</td>
                    <td class="glm-cell-center">${counts.g || '<span class="glm-muted">0</span>'}</td>
                    <td class="glm-cell-center">
                      ${counts.l > 0
                        ? `<button type="button" class="glm-count-link" data-open-group-ledgers="${esc(a.id)}" title="View ledgers mapped to ${esc(a.gl_code)}">${counts.l}</button>`
                        : '<span class="glm-muted">0</span>'}
                    </td>
                    <td class="glm-cell-center"><span class="glm-badge ${a.status === "ACTIVE" ? "glm-badge-active" : "glm-badge-inactive"}">${esc(a.status)}</span></td>
                    <td class="glm-actions-cell"><div class="glm-row-actions">${rowActions(a, true)}</div></td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>`;
        if (glBulk && perms.canDeactivate) {
          glBulk.bindTable(list.querySelector("table"), { anchorEl: list, validIds: rows.map(a => a.id) });
        }
        refreshInlineCode();
      } else {
        list.className = "glm-tree";
        const treeNode = a => {
          const counts = allByParent.get(a.id) || { g: 0, l: 0 };
          return `
            <div class="glm-node is-group ${a.status === "INACTIVE" ? "is-inactive" : ""}" data-struct-id="${esc(a.id)}">
              <span class="glm-code">${esc(a.gl_code)}</span>
              <span class="glm-name">
                <button type="button" class="glm-expand" data-toggle="${esc(a.id)}" aria-label="Expand or collapse">−</button>
                <span class="glm-grp-icon">📁</span> ${esc(a.account_name)}
              </span>
              <span class="glm-type">${typeBadge(a.account_type)}</span>
              <span class="glm-sub"><span class="glm-badge glm-badge-group">${counts.l} LEDGER${counts.l === 1 ? "" : "S"}</span></span>
              <span class="glm-state"><span class="glm-badge ${a.status === "ACTIVE" ? "glm-badge-active" : "glm-badge-inactive"}">${esc(a.status)}</span></span>
              <span class="glm-row-actions">${rowActions(a, true)}</span>
            </div>`;
        };
        const branch = (p, d) => rows.filter(a => a.parent_gl_id === p)
          .map(a => `<div class="glm-tree-item" style="--depth:${d}">${treeNode(a)}<div class="glm-children" data-children-of="${esc(a.id)}">${branch(a.id, d + 1)}</div></div>`).join("");
        list.innerHTML = T.map(t =>
          `<section class="glm-root-type"><h4>${ROOT_LABEL[t]}</h4>${rows.filter(a => a.account_type === t && !a.parent_gl_id).map(a => `<div class="glm-tree-item">${treeNode(a)}<div class="glm-children" data-children-of="${esc(a.id)}">${branch(a.id, 1)}</div></div>`).join("")}</section>`
        ).join("");
      }
    }

    function renderLedgers(known) {
      const rows = filteredLedgers();
      $(root, "[data-list-title]").textContent = "LEDGER MASTER · POSTING ACCOUNTS (MAPPED TO GL-01)";
      $(root, "[data-result-count]").textContent = `${rows.length} ledgers`;
      list.className = "glm-table-wrap";
      const letters = glBulk && perms.canDeactivate ? ["", "", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"] : ["", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
      list.innerHTML = `
        <table class="glm-table">
          <thead>
            <tr class="glm-col-letters">${letters.map(l => `<th>${l}</th>`).join("")}</tr>
            <tr class="glm-col-headers">
              ${glBulk && perms.canDeactivate ? glBulk.headerCell("Select all posting ledgers") : ""}
              <th>#</th>
              <th>Ledger Code</th>
              <th>Ledger Name</th>
              <th>Mapped GL-01 Group</th>
              <th>Type</th>
              <th>Sub-Ledger</th>
              <th>Normal Bal.</th>
              <th>GST</th>
              <th>TDS</th>
              <th>Manual Jnl</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((a, i) => {
              const p = a.parent_gl_id ? known.get(a.parent_gl_id) : null;
              const grpLabel = p ? `${p.gl_code} · ${p.account_name}` : (a.parent_group || "— Unmapped —");
              return `
                <tr data-sheet-row="${esc(a.id)}" data-ledger-id="${esc(a.id)}" class="${a.status === "INACTIVE" ? "is-inactive" : ""}">
                  ${glBulk && perms.canDeactivate ? glBulk.rowCell(a.id, `Select ${a.gl_code}`) : ""}
                  <td class="glm-row-index">${i + 1}</td>
                  <td class="glm-cell-code">${esc(a.gl_code)}</td>
                  <td class="glm-cell-name">${esc(a.account_name)}</td>
                  <td title="${esc(grpLabel)}">${esc(grpLabel)}</td>
                  <td class="glm-cell-center">${typeBadge(a.account_type)}</td>
                  <td class="glm-cell-center">${a.sub_ledger_type && a.sub_ledger_type !== "NONE" ? `<span class="glm-badge glm-badge-sub">${esc(a.sub_ledger_type)}</span>` : '<span class="glm-muted">—</span>'}</td>
                  <td class="glm-cell-center"><span class="${a.normal_balance === "DEBIT" ? "glm-badge-dr" : "glm-badge-cr"}">${esc(a.normal_balance)}</span></td>
                  <td class="glm-cell-center" title="${esc(a.default_gst_classification_name || "")}">${a.gst_applicable ? `<strong>YES</strong>${a.default_gst_classification_code ? `<br><small class="glm-muted">${esc(a.default_gst_classification_code)}${(a.gst_mappings?.length || 0) > 1 ? ` +${a.gst_mappings.length - 1}` : ""}</small>` : ""}` : '<span class="glm-muted">—</span>'}</td>
                  <td class="glm-cell-center">${a.tds_section ? esc(a.tds_section) : '<span class="glm-muted">—</span>'}</td>
                  <td class="glm-cell-center">${a.allow_manual_journal !== false ? "YES" : '<span class="glm-muted">NO</span>'}</td>
                  <td class="glm-cell-center"><span class="glm-badge ${a.status === "ACTIVE" ? "glm-badge-active" : "glm-badge-inactive"}">${esc(a.status)}</span></td>
                  <td class="glm-actions-cell"><div class="glm-row-actions">${rowActions(a, false)}</div></td>
                </tr>`;
            }).join("") || `<tr><td colspan="${glBulk && perms.canDeactivate ? 13 : 12}" class="glm-empty-cell">No posting ledgers match your filter.</td></tr>`}
          </tbody>
        </table>`;
      if (glBulk && perms.canDeactivate) {
        glBulk.bindTable(list.querySelector("table"), { anchorEl: list, validIds: rows.map(a => a.id) });
      }
    }

    function draw() {
      const known = new Map(accounts.map(a => [a.id, a]));
      const grpCount = groups().length;
      const ldgCount = ledgers().length;
      $(root, '[data-count="groups"]').textContent = grpCount;
      $(root, '[data-count="ledgers"]').textContent = ldgCount;
      $(root, '[data-count="vehicle"]').textContent = ledgers().filter(a => a.sub_ledger_type === "VEHICLE").length;
      $(root, '[data-count="active"]').textContent = accounts.filter(a => a.status === "ACTIVE").length;
      $(root, '[data-tab-count="groups"]').textContent = grpCount;
      $(root, '[data-tab-count="ledgers"]').textContent = ldgCount;

      root.querySelectorAll("[data-mod-tab]").forEach(btn => {
        const active = btn.dataset.modTab === modTab;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });
      $(root, '[data-toolbar="structure"]').hidden = modTab !== "structure";
      $(root, '[data-toolbar="ledgers"]').hidden = modTab !== "ledgers";
      $(root, '[data-action="new-primary"]').textContent = modTab === "structure" ? "＋ Add Group" : "＋ New Ledger";
      $(root, ".glm-header h2 small").textContent = modTab === "structure" ? "GL-01 STRUCTURE" : "LEDGER MASTER";
      $(root, "[data-cell-value]").textContent = modTab === "structure"
        ? "GL-01 stores only Parent Heading · Name · Auto Code (e.g. 1000 → 1100 → 1100-01)"
        : "Posting Ledgers map to a GL-01 Group and hold Sub-Ledger, GST, TDS & Manual Journal settings";

      syncGroupFilterDropdown();
      if (modTab === "structure") renderStructure(known);
      else renderLedgers(known);
    }

    async function fetchNextCode(parentToken) {
      const u = new URLSearchParams();
      if (parentToken) u.set("parent_gl_id", parentToken);
      const d = await req(API + "/next-code?" + u);
      return d.gl_code || "";
    }

    async function refreshInlineCode() {
      const tr = root.querySelector("[data-struct-inline-row]");
      if (!tr) return;
      const parentVal = tr.querySelector('[data-si="parent"]').value;
      const codeEl = tr.querySelector('[data-si="code"]');
      try {
        const next = await fetchNextCode(parentVal);
        if (codeEl && tr.isConnected) codeEl.value = next;
      } catch (e) {
        msg(root, e.message, "error");
      }
    }

    async function saveInlineGroup() {
      const tr = root.querySelector("[data-struct-inline-row]");
      if (!tr) return;
      const parentToken = tr.querySelector('[data-si="parent"]').value;
      const name = tr.querySelector('[data-si="name"]').value.trim();
      const code = tr.querySelector('[data-si="code"]').value.trim();
      if (!name) {
        tr.querySelector('[data-si="name"]').focus();
        msg(root, "Enter a Group / Sub-group / Line Item name.", "error");
        return;
      }
      const btn = tr.querySelector("[data-si-save]");
      btn.disabled = true;
      try {
        const d = await req(API, { parent_gl_id: parentToken, account_name: name, gl_code: code || undefined, is_group: true }, "POST");
        msg(root, `Group added: ${d.account.gl_code} · ${d.account.account_name}`, "success");
        await load();
      } catch (e) {
        msg(root, e.message, "error");
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    }

    async function openStructModal(node = null, presetParentToken = "") {
      editingStruct = node;
      structForm.reset();
      $(root, "[data-struct-title]").textContent = node ? "Edit Group / Heading" : "Add Group / Heading";
      const parentSel = structForm.elements.parent_gl_id;
      parentSel.innerHTML = parentOptionsHtml(node?.id || "", true);
      parentSel.value = node ? (node.parent_gl_id || `ROOT:${node.account_type}`) : (presetParentToken || "ROOT:ASSET");
      structForm.elements.account_name.value = node?.account_name || "";
      structForm.elements.gl_code.value = node?.gl_code || "";
      structModal.hidden = false;
      if (!node) {
        try { structForm.elements.gl_code.value = await fetchNextCode(parentSel.value); }
        catch (e) { msg(root, e.message, "error"); }
      }
      structForm.elements.account_name.focus();
    }

    function gstClassOptionsHtml(selectedId = "") {
      return '<option value="">— None —</option>' +
        gstClasses.filter(c => c.is_active !== false).map(c =>
          `<option value="${esc(c.id)}" ${String(selectedId || "") === String(c.id) ? "selected" : ""}>${esc(c.classification_code)} · ${esc(c.classification_name)}${c.gst_rate !== null && c.gst_rate !== undefined ? ` (${Number(c.gst_rate)}%)` : ""}</option>`
        ).join("");
    }

    function renderLedgerGstMappings(mappings = []) {
      const box = $(ledgerModal, "[data-gst-map-list]");
      if (!box) return;
      if (!mappings.length) {
        box.innerHTML = '<div style="padding:7px 10px;font-size:12px;color:#64748b;">No additional GST classifications linked yet.</div>';
        return;
      }
      box.innerHTML = `<table class="glm-gst-map-table"><thead><tr><th>Classification</th><th>ITC</th><th>From</th><th>To</th><th>Default</th><th></th></tr></thead><tbody>${
        mappings.map(m => `<tr><td><strong>${esc(m.classification_code)}</strong> · ${esc(m.classification_name)}</td><td>${esc(m.itc_treatment)}</td><td>${esc(String(m.effective_from || "").slice(0, 10))}</td><td>${esc(String(m.effective_to || "").slice(0, 10) || "Open")}</td><td>${m.is_default ? "<strong>YES</strong>" : "NO"}</td><td><button type="button" class="glm-btn" style="padding:2px 6px;font-size:11px;" data-del-gst-map="${esc(m.id)}">Remove</button></td></tr>`).join("")
      }</tbody></table>`;
    }

    async function loadLedgerMappings(ledgerId) {
      try {
        const d = await req(`${API}/${ledgerId}/gst-mappings`);
        renderLedgerGstMappings(d.mappings || []);
      } catch {
        renderLedgerGstMappings([]);
      }
    }

    async function openLedgerModal(node = null) {
      editingLedger = node;
      ledgerForm.reset();
      $(root, "[data-ledger-title]").textContent = node ? "Edit Posting Ledger" : "Create Posting Ledger";
      const parentSel = ledgerForm.elements.parent_gl_id;
      parentSel.innerHTML = parentOptionsHtml("", false);
      const defaultParent = activeGroups()[0]?.id || "";
      parentSel.value = node?.parent_gl_id || defaultParent;
      ledgerForm.elements.account_name.value = node?.account_name || "";
      ledgerForm.elements.gl_code.value = node?.gl_code || "";
      ledgerForm.elements.sub_ledger_type.value = node?.sub_ledger_type || "NONE";
      ledgerForm.elements.tds_section.value = node?.tds_section || "";
      ledgerForm.elements.gst_applicable.checked = !!node?.gst_applicable;
      ledgerForm.elements.allow_manual_journal.checked = node?.allow_manual_journal !== false;
      ledgerForm.elements.default_gst_classification_id.innerHTML = gstClassOptionsHtml(node?.default_gst_classification_id || "");
      ledgerForm.elements.default_itc_treatment.value = node?.default_itc_treatment || "";
      ledgerForm.elements.gst_effective_from.value = node?.gst_effective_from ? String(node.gst_effective_from).slice(0, 10) : "";
      ledgerForm.elements.gst_effective_to.value = node?.gst_effective_to ? String(node.gst_effective_to).slice(0, 10) : "";
      const mapBox = $(ledgerModal, "[data-gst-multimap-box]");
      const mapClsSel = $(ledgerModal, "[data-map-cls]");
      if (mapClsSel) mapClsSel.innerHTML = '<option value="">+ Add classification…</option>' + gstClasses.filter(c => c.is_active !== false).map(c => `<option value="${esc(c.id)}">${esc(c.classification_code)} · ${esc(c.classification_name)}</option>`).join("");
      const mapFrom = $(ledgerModal, "[data-map-from]");
      if (mapFrom) mapFrom.value = new Date().toISOString().slice(0, 10);
      if (node) {
        mapBox.hidden = false;
        renderLedgerGstMappings(node.gst_mappings || []);
        loadLedgerMappings(node.id);
      } else {
        mapBox.hidden = true;
      }
      ledgerModal.hidden = false;
      if (!node && parentSel.value) {
        try { ledgerForm.elements.gl_code.value = await fetchNextCode(parentSel.value); }
        catch (e) { msg(root, e.message, "error"); }
      }
      ledgerForm.elements.account_name.focus();
    }

    async function load() {
      try {
        const [d, gItems] = await Promise.all([
          req(API + "?status=ALL"),
          (window.erpGstLookup?.fetchLookup
            ? window.erpGstLookup.fetchLookup("")
            : req(GST_API + "/lookup").then(r => r.items || [])
          ).catch(() => [])
        ]);
        accounts = d.accounts || [];
        gstClasses = Array.isArray(gItems) ? gItems : [];
        perms = d.permissions || {};
        $(root, '[data-action="new-primary"]').hidden = !perms.canCreate;
        $(root, '[data-action="seed"]').hidden = !perms.canSeed || accounts.length > 0;
        draw();
        msg(root, `Loaded ${groups().length} GL-01 groups and ${ledgers().length} posting ledgers.`, "success");
      } catch (e) {
        msg(root, e.message, "error");
      }
    }

    structForm.elements.parent_gl_id.addEventListener("change", async () => {
      const val = structForm.elements.parent_gl_id.value;
      const unchangedParent = editingStruct && (editingStruct.parent_gl_id || `ROOT:${editingStruct.account_type}`) === val;
      if (unchangedParent) {
        structForm.elements.gl_code.value = editingStruct.gl_code;
        return;
      }
      try { structForm.elements.gl_code.value = await fetchNextCode(val); }
      catch (e) { msg(root, e.message, "error"); }
    });

    ledgerForm.elements.parent_gl_id.addEventListener("change", async () => {
      const val = ledgerForm.elements.parent_gl_id.value;
      if (editingLedger && editingLedger.parent_gl_id === val) {
        ledgerForm.elements.gl_code.value = editingLedger.gl_code;
        return;
      }
      if (!val) { ledgerForm.elements.gl_code.value = ""; return; }
      try { ledgerForm.elements.gl_code.value = await fetchNextCode(val); }
      catch (e) { msg(root, e.message, "error"); }
    });

    structForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(structForm, "[data-save-struct]");
      b.disabled = true;
      const payload = {
        parent_gl_id: structForm.elements.parent_gl_id.value,
        account_name: structForm.elements.account_name.value.trim(),
        is_group: true
      };
      if (!editingStruct && structForm.elements.gl_code.value.trim()) {
        payload.gl_code = structForm.elements.gl_code.value.trim();
      }
      try {
        await req(editingStruct ? `${API}/${editingStruct.id}` : API, payload, editingStruct ? "PATCH" : "POST");
        structModal.hidden = true;
        editingStruct = null;
        await load();
        msg(root, "GL-01 structure node saved.", "success");
      } catch (e) {
        msg(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    ledgerForm.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(ledgerForm, "[data-save-ledger]");
      b.disabled = true;
      const payload = {
        parent_gl_id: ledgerForm.elements.parent_gl_id.value,
        account_name: ledgerForm.elements.account_name.value.trim(),
        is_group: false,
        sub_ledger_type: ledgerForm.elements.sub_ledger_type.value,
        tds_section: ledgerForm.elements.tds_section.value.trim().toUpperCase(),
        gst_applicable: ledgerForm.elements.gst_applicable.checked,
        default_gst_classification_id: ledgerForm.elements.default_gst_classification_id.value || null,
        default_itc_treatment: ledgerForm.elements.default_itc_treatment.value || null,
        gst_effective_from: ledgerForm.elements.gst_effective_from.value || null,
        gst_effective_to: ledgerForm.elements.gst_effective_to.value || null,
        allow_manual_journal: ledgerForm.elements.allow_manual_journal.checked
      };
      if (!editingLedger && ledgerForm.elements.gl_code.value.trim()) {
        payload.gl_code = ledgerForm.elements.gl_code.value.trim();
      }
      try {
        await req(editingLedger ? `${API}/${editingLedger.id}` : API, payload, editingLedger ? "PATCH" : "POST");
        ledgerModal.hidden = true;
        editingLedger = null;
        await load();
        msg(root, "Posting ledger saved.", "success");
      } catch (e) {
        msg(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.modTab) {
        modTab = b.dataset.modTab;
        draw();
        return;
      }
      if (b.dataset.sView) {
        sView = b.dataset.sView;
        root.querySelectorAll("[data-s-view]").forEach(x => x.classList.toggle("is-active", x === b));
        draw();
        return;
      }
      if (b.dataset.siSave !== undefined) { saveInlineGroup(); return; }
      if (b.dataset.action === "refresh") { await window.runWithButtonRefresh(b, load); return; }
      if (b.dataset.action === "csv") {
        exportCsv(modTab === "structure" ? filteredGroups() : filteredLedgers(), modTab);
        return;
      }
      if (b.dataset.action === "new-primary") {
        if (modTab === "structure") openStructModal(null);
        else openLedgerModal(null);
        return;
      }
      if (b.dataset.action === "close-struct") { structModal.hidden = true; editingStruct = null; return; }
      if (b.dataset.action === "close-ledger") { ledgerModal.hidden = true; editingLedger = null; return; }
      if (b.dataset.action === "add-gst-map" && editingLedger) {
        const clsId = $(ledgerModal, "[data-map-cls]").value;
        if (!clsId) { msg(root, "Select a GST classification to link.", "error"); return; }
        b.disabled = true;
        try {
          await req(`${API}/${editingLedger.id}/gst-mappings`, {
            gst_classification_id: Number(clsId),
            itc_treatment: $(ledgerModal, "[data-map-itc]").value,
            effective_from: $(ledgerModal, "[data-map-from]").value || new Date().toISOString().slice(0, 10),
            effective_to: $(ledgerModal, "[data-map-to]").value || null,
            is_default: false
          }, "POST");
          await loadLedgerMappings(editingLedger.id);
          await load();
        } catch (e) {
          msg(root, e.message, "error");
        } finally {
          b.disabled = false;
        }
        return;
      }
      if (b.dataset.delGstMap && editingLedger) {
        b.disabled = true;
        try {
          await req(`${API}/${editingLedger.id}/gst-mappings/${b.dataset.delGstMap}`, undefined, "DELETE");
          await loadLedgerMappings(editingLedger.id);
          await load();
        } catch (e) {
          msg(root, e.message, "error");
        }
        return;
      }
      if (b.dataset.action === "seed") {
        b.disabled = true;
        try {
          const d = await req(API + "/seed", {});
          await load();
          msg(root, d.message, "success");
        } catch (e) {
          msg(root, e.message, "error");
        } finally {
          b.disabled = false;
        }
        return;
      }
      if (b.dataset.openGroupLedgers) {
        modTab = "ledgers";
        syncGroupFilterDropdown();
        $(root, '[data-l-filter="group"]').value = b.dataset.openGroupLedgers;
        draw();
        return;
      }
      if (b.dataset.addSub) {
        openStructModal(null, b.dataset.addSub);
        return;
      }
      if (b.dataset.editStruct) {
        const a = accounts.find(x => x.id === b.dataset.editStruct);
        if (a) openStructModal(a);
        return;
      }
      if (b.dataset.editLedger) {
        const a = accounts.find(x => x.id === b.dataset.editLedger);
        if (a) openLedgerModal(a);
        return;
      }
      if (b.dataset.status) {
        b.disabled = true;
        try {
          await req(`${API}/${b.dataset.status}/status`, { status: b.dataset.next });
          await load();
        } catch (e) {
          msg(root, e.message, "error");
        }
        return;
      }
      if (b.dataset.toggle) {
        const kids = root.querySelector(`[data-children-of="${b.dataset.toggle}"]`);
        if (kids) {
          kids.hidden = !kids.hidden;
          b.textContent = kids.hidden ? "+" : "−";
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches('[data-si="parent"]')) refreshInlineCode();
      if (ev.target.matches("[data-s-filter], [data-l-filter]")) draw();
    });
    root.addEventListener("input", ev => {
      if (ev.target.matches('[data-s-filter="q"], [data-l-filter="q"]')) {
        clearTimeout(timer);
        timer = setTimeout(draw, 140);
      }
    });
    root.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && ev.target.closest("[data-struct-inline-row]")) {
        ev.preventDefault();
        saveInlineGroup();
      }
    });
    root.addEventListener("dblclick", ev => {
      const tr = ev.target.closest("tr[data-struct-id], tr[data-ledger-id]");
      if (!tr) return;
      if (tr.dataset.structId) {
        const a = accounts.find(x => x.id === tr.dataset.structId);
        if (a && perms.canEdit) openStructModal(a);
      } else if (tr.dataset.ledgerId) {
        const a = accounts.find(x => x.id === tr.dataset.ledgerId);
        if (a && perms.canEdit) openLedgerModal(a);
      }
    });

    if (window.erpShortcuts) {
      window.erpShortcuts.register("GL-01", root, {
        showStrip: true,
        meta: "GL-01",
        closeModal: () => {
          if (!structModal.hidden) { structModal.hidden = true; editingStruct = null; return true; }
          if (!ledgerModal.hidden) { ledgerModal.hidden = true; editingLedger = null; return true; }
          return false;
        },
        items: [
          { combo: "Alt+1", label: "Structure", run: () => { modTab = "structure"; draw(); } },
          { combo: "Alt+2", label: "Ledgers", run: () => { modTab = "ledgers"; draw(); } },
          { combo: "F2", label: "Add New", run: () => { if (modTab === "structure") openStructModal(null); else openLedgerModal(null); } },
          {
            combo: "Ctrl+S",
            label: "Save",
            when: () => !structModal.hidden || !ledgerModal.hidden,
            run: () => {
              const form = !structModal.hidden ? structModal.querySelector("form") : ledgerModal.querySelector("form");
              if (form) form.requestSubmit();
            }
          },
          { combo: "Escape", label: "Close Modal", when: () => !structModal.hidden || !ledgerModal.hidden, run: () => { if (!structModal.hidden) { structModal.hidden = true; editingStruct = null; } else if (!ledgerModal.hidden) { ledgerModal.hidden = true; editingLedger = null; } } }
        ]
      });
    }

    load();
  }

  // Shared GL Combobox used by Vehicle Master (VHC-04) — kept 100% intact
  window.erpGlCombobox = {
    async mount(host, options = {}) {
      if (!host) throw Error("GL combobox host is required");
      const name = options.name || "gl_account_id";
      const inputId = options.inputId || ("gl-combo-" + name.replace(/[^a-z0-9_-]+/gi, "_") + "-" + Math.random().toString(36).slice(2, 7));
      const wrap = document.createElement("div");
      wrap.className = "glm-combo";
      wrap.innerHTML = `<input type="hidden" id="${esc(inputId)}-id" name="${esc(name)}"><input type="text" id="${esc(inputId)}" name="${esc(name)}_label" aria-label="${esc(options.ariaLabel || options.placeholder || "Search GL Account")}" class="glm-combo-input" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" placeholder="${esc(options.placeholder || "Search GL code or account name…")}"><button type="button" class="glm-combo-clear" aria-label="Clear selection">×</button><div class="glm-combo-menu" role="listbox" hidden></div>`;
      host.replaceChildren(wrap);
      const hidden = wrap.querySelector('input[type="hidden"]');
      const input = wrap.querySelector('input[type="text"]');
      const menu = wrap.querySelector(".glm-combo-menu");
      let items = [], active = -1;
      const load = async () => {
        const params = new URLSearchParams({ status: "ACTIVE" });
        if (options.type) params.set("type", options.type);
        if (options.is_group !== undefined) params.set("is_group", String(options.is_group));
        const d = await req(API + "?" + params);
        items = (d.accounts || []).map(a => ({
          value: a.id,
          gl_code: a.gl_code,
          account_name: a.account_name,
          label: a.gl_code + " · " + a.account_name,
          search: a.gl_code + " " + a.account_name + " " + (a.parent_group || ""),
          type: a.account_type,
          kind: a.is_group ? "GROUP" : "POSTING"
        }));
      };
      const findItem = v => {
        if (!v) return null;
        const s = String(v).trim();
        const codePart = s.split(" · ")[0].trim();
        return items.find(a => a.value === s || a.label === s || a.gl_code === s || a.gl_code === codePart) || null;
      };
      const close = () => { menu.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
      const drawMenu = () => {
        const q = input.value.trim().toLowerCase();
        const found = items.filter(a => (a.label + " " + a.search).toLowerCase().includes(q));
        menu.innerHTML = found.map((a, i) =>
          `<button type="button" class="glm-combo-option" role="option" data-i="${i}" data-v="${esc(a.value)}"><span><b>${esc(a.label)}</b></span><span class="glm-combo-badges"><i>${esc(a.type)}</i><i>${esc(a.kind)}</i></span></button>`
        ).join("") || '<div class="glm-combo-empty">No matching GL accounts</div>';
        menu.hidden = false;
        input.setAttribute("aria-expanded", "true");
        active = -1;
      };
      const choose = a => { hidden.value = a ? a.value : ""; input.value = a ? a.label : ""; close(); options.onChange?.(a || null); };
      input.addEventListener("focus", drawMenu);
      input.addEventListener("input", () => { hidden.value = ""; drawMenu(); });
      input.addEventListener("blur", () => { setTimeout(close, 160); });
      input.addEventListener("keydown", e => {
        let rows = [...menu.querySelectorAll("[data-v]")];
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (menu.hidden) { drawMenu(); rows = [...menu.querySelectorAll("[data-v]")]; }
          if (!rows.length) return;
          active = (active + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
          rows.forEach((n, i) => n.setAttribute("aria-selected", String(i === active)));
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (rows[active]) choose(items.find(a => a.value === rows[active].dataset.v));
        } else if (e.key === "Escape") close();
      });
      menu.addEventListener("mousedown", e => { const b = e.target.closest("[data-v]"); if (b) { e.preventDefault(); choose(items.find(a => a.value === b.dataset.v)); } });
      wrap.querySelector(".glm-combo-clear").addEventListener("click", () => { hidden.value = ""; input.value = ""; close(); options.onChange?.(null); });
      await load();
      if (options.value) { const found = findItem(options.value); if (found) choose(found); }
      return {
        refresh: load,
        get value() { return hidden.value; },
        get label() { return input.value; },
        setValue(v) { const a = findItem(v); hidden.value = a?.value || ""; input.value = a?.label || (v ? String(v) : ""); },
        focus() { input.focus(); }
      };
    }
  };

  window.erpGlMaster = { render };
})();