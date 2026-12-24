"use strict";
(() => {
  const API = "/api/finance/gl-accounts";
  const T = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];
  const ROOT = {
    ASSET: "1xxx · ASSETS",
    LIABILITY: "2xxx · LIABILITIES",
    EQUITY: "3xxx · EQUITY",
    INCOME: "4xxx · INCOME",
    EXPENSE: "5xxx · EXPENSES"
  };
  const SUB_LEDGERS = ["NONE", "VEHICLE", "CUSTOMER", "VENDOR", "EMPLOYEE", "BANK"];
  const $ = (r, s) => s === undefined ? document.querySelector(r) : (r && typeof r.querySelector === "function" ? r.querySelector(s) : null);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";

  async function req(path, body, method, _retry = 0) {
    const reqMethod = method || (body === undefined ? "GET" : "POST");
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) {
      h["Content-Type"] = "application/json";
      o.body = JSON.stringify(body);
    }
    const r = await (window.erpPreviewDemo?.fetch || window.fetch)(path, o);
    if (reqMethod === "GET" && _retry < 1 && (r.status === 502 || r.status === 503 || r.status === 504)) {
      await new Promise(res => setTimeout(res, 450));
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

  function csv(rows) {
    const cols = ["gl_code", "account_name", "account_type", "parent_group", "is_group", "normal_balance", "sub_ledger_type", "gst_applicable", "tds_section", "allow_manual_journal", "status"];
    const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const data = [cols.join(","), ...rows.map(x => cols.map(k => q(x[k])).join(","))].join("\r\n");
    const u = URL.createObjectURL(new Blob(["\uFEFF" + data], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = "RAJA-ERP-Chart-of-Accounts-" + fy() + ".csv";
    a.click();
    URL.revokeObjectURL(u);
  }

  function typeBadge(t) {
    const cls = "glm-badge-" + String(t || "").toLowerCase();
    return `<span class="glm-badge ${cls}">${esc(t)}</span>`;
  }

  function render(host) {
    if (!cid()) {
      host.innerHTML = '<section class="glm-shell"><p class="glm-error">Select an active company and financial year first.</p></section>';
      return;
    }

    host.innerHTML = `
      <section class="glm-shell" id="glMasterRoot">
        <header class="glm-header">
          <div>
            <div class="glm-kicker">05 FINANCE · GENERAL LEDGER</div>
            <h2>Chart of Accounts <small>GL-01 MASTER</small></h2>
            <p>Company-wise Excel Account Structure · FY ${esc(fy())} · Connected live to Vehicle Master (VHC-01 to VHC-04)</p>
          </div>
          <div class="glm-header-actions">
            <button type="button" class="glm-btn glm-btn-primary" data-action="new-row">＋ Add Excel Row</button>
            <button type="button" class="glm-btn" data-action="new">＋ Full Form</button>
            <button type="button" class="glm-btn" data-action="refresh">↻ Refresh</button>
            <button type="button" class="glm-btn" data-action="csv">↓ Export CSV</button>
          </div>
        </header>

        <div class="glm-status" data-gl-status role="status"></div>

        <div class="glm-metrics">
          <div><b data-count="all">0</b><span>Total Accounts</span></div>
          <div><b data-count="groups">0</b><span>Account Groups</span></div>
          <div><b data-count="posting">0</b><span>Posting Ledgers</span></div>
          <div><b data-count="vehicle">0</b><span>Vehicle-Linked GLs</span></div>
        </div>

        <div class="glm-toolbar">
          <label class="glm-search" for="glSearch">⌕ <input type="search" id="glSearch" name="gl_search" aria-label="Search GL code, account name or parent group" autocomplete="off" placeholder="Search GL code, account name or parent group…" data-filter="q"></label>
          <select id="glFilterType" name="gl_filter_type" aria-label="Filter by Account Type" data-filter="type">
            <option value="">All Account Types</option>
            ${T.map(x => `<option>${x}</option>`).join("")}
          </select>
          <select id="glFilterSubLedger" name="gl_filter_sub_ledger" aria-label="Filter by Sub-Ledger" data-filter="sub">
            <option value="">All Sub-Ledgers</option>
            ${["VEHICLE", "CUSTOMER", "VENDOR", "EMPLOYEE", "BANK", "NONE"].map(x => `<option>${x}</option>`).join("")}
          </select>
          <select id="glFilterAccountKind" name="gl_filter_account_kind" aria-label="Filter by Account Kind" data-filter="kind">
            <option value="">Groups &amp; Ledgers</option>
            <option value="false">Posting Ledgers Only</option>
            <option value="true">Groups Only</option>
          </select>
          <select id="glFilterStatus" name="gl_filter_status" aria-label="Filter by Status" data-filter="status">
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <div class="glm-view-switch">
            <button type="button" class="is-active" data-view="table">▦ Excel Sheet</button>
            <button type="button" data-view="tree">⇶ Tree View</button>
          </div>
        </div>

        <div class="glm-formula-bar">
          <span class="glm-name-box" data-active-cell>A1</span>
          <span class="glm-fx">fx</span>
          <span class="glm-formula-value" data-cell-value>Click any cell to inspect · Arrow keys to navigate · Double-click any row to edit</span>
        </div>

        <div class="glm-list-panel">
          <div class="glm-list-head">
            <span>GENERAL LEDGER REGISTER <small>EXCEL WORKBOOK VIEW</small></span>
            <span data-result-count>0 accounts</span>
          </div>
          <div data-gl-list class="glm-table-wrap"></div>
        </div>

        <footer class="glm-footer">
          <span>GL codes are unique per company · Press Enter or Ctrl+S in the yellow row to save · Group accounts cannot be posted directly.</span>
          <button type="button" class="glm-link-btn" data-action="seed">Seed Default Indian Logistics COA</button>
        </footer>

        <div class="glm-statusbar">
          <span data-sheet-status>Ready</span>
          <span data-sheet-selection>Sheet: Chart of Accounts</span>
          <span>RAJA ERP · GL-01 · Linked to VHC-01 / 02 / 03 / 04</span>
        </div>

        <div class="glm-modal" data-modal hidden>
          <div class="glm-modal-card" role="dialog" aria-modal="true">
            <div class="glm-modal-head">
              <div><span class="glm-kicker">GENERAL LEDGER MASTER</span><h3 data-form-title>Create GL Account</h3></div>
              <button type="button" class="glm-close" data-action="close">×</button>
            </div>
            <form data-gl-form>
              <div class="glm-form-grid">
                <div class="glm-field">
                  <label for="gl-modal-account_type">ACCOUNT TYPE *</label>
                  <select id="gl-modal-account_type" name="account_type" required>${T.map(x => `<option>${x}</option>`).join("")}</select>
                </div>
                <div class="glm-field">
                  <label for="gl-modal-gl_code">GL CODE *</label>
                  <input id="gl-modal-gl_code" name="gl_code" required readonly>
                </div>
                <div class="glm-field glm-span-2">
                  <label for="gl-modal-account_name">ACCOUNT NAME *</label>
                  <input id="gl-modal-account_name" name="account_name" required maxlength="180" placeholder="e.g. Commercial Vehicles — EV Fleet">
                </div>
                <div class="glm-field glm-span-2">
                  <label for="gl-modal-parent_search">PARENT GROUP</label>
                  <div class="glm-combo" data-combo="parent">
                    <input type="hidden" id="gl-modal-parent_gl_id" name="parent_gl_id" value="">
                    <input type="text" id="gl-modal-parent_search" name="parent_gl_search" class="glm-combo-input" data-combo-input="parent" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="glParentOptions" placeholder="Search GL code or group name…">
                    <button type="button" class="glm-combo-clear" data-combo-clear="parent" aria-label="Clear parent group">×</button>
                    <div class="glm-combo-menu" id="glParentOptions" data-combo-menu="parent" role="listbox" hidden></div>
                  </div>
                  <small>Only active group accounts of the selected account type are shown. Type a new name to create a parent group.</small>
                </div>
                <div class="glm-field">
                  <label for="gl-modal-is_group">ACCOUNT NATURE</label>
                  <select id="gl-modal-is_group" name="is_group">
                    <option value="false">Posting / Ledger Account</option>
                    <option value="true">Group / Header Account</option>
                  </select>
                </div>
                <div class="glm-field">
                  <label for="gl-modal-normal_balance">NORMAL BALANCE</label>
                  <input id="gl-modal-normal_balance" name="normal_balance" readonly>
                </div>
                <div class="glm-field">
                  <label for="gl-modal-sub_ledger_type">SUB-LEDGER LINK</label>
                  <select id="gl-modal-sub_ledger_type" name="sub_ledger_type">${SUB_LEDGERS.map(x => `<option>${x}</option>`).join("")}</select>
                </div>
                <div class="glm-field">
                  <label for="gl-modal-tds_search">TDS SECTION</label>
                  <div class="glm-combo" data-combo="tds">
                    <input type="hidden" id="gl-modal-tds_section" name="tds_section" value="">
                    <input type="text" id="gl-modal-tds_search" name="tds_section_search" class="glm-combo-input" data-combo-input="tds" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="glTdsOptions" placeholder="Search or enter section…">
                    <button type="button" class="glm-combo-clear" data-combo-clear="tds" aria-label="Clear TDS section">×</button>
                    <div class="glm-combo-menu" id="glTdsOptions" data-combo-menu="tds" role="listbox" hidden></div>
                  </div>
                  <small>Common Indian TDS sections (194C, 194I, 194J, etc.).</small>
                </div>
                <label class="glm-check" for="gl-modal-gst_applicable"><input id="gl-modal-gst_applicable" type="checkbox" name="gst_applicable"> GST Applicable</label>
                <label class="glm-check" for="gl-modal-allow_manual_journal"><input id="gl-modal-allow_manual_journal" type="checkbox" name="allow_manual_journal" checked> Allow Manual Journal</label>
              </div>
              <div class="glm-form-note">Normal balance auto-sets from Account Type (Asset/Expense = DEBIT, Liability/Equity/Income = CREDIT). Active Posting Ledgers appear automatically in Vehicle Master (VHC-01 to VHC-04).</div>
              <div class="glm-form-actions">
                <button type="button" class="glm-btn" data-action="close">Cancel</button>
                <button type="submit" class="glm-btn glm-btn-primary" data-save>Save GL Account</button>
              </div>
            </form>
          </div>
        </div>
      </section>`;

    const ensureControlIdentity = scope => {
      const used = new Set([...document.querySelectorAll("[id]")].map(n => n.id));
      const controls = [...scope.querySelectorAll("input,select,textarea")];
      controls.forEach((el, index) => {
        const raw = el.getAttribute("name") || el.id || ("field_" + index);
        if (!el.id) {
          const base = "gl-modal-" + raw.toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
          let id = base, n = 2;
          while (used.has(id)) id = base + "_" + n++;
          el.id = id;
          used.add(id);
        }
        if (!el.getAttribute("name")) el.setAttribute("name", el.id.replace(/^gl-modal-/, "").replace(/-/g, "_"));
      });
      controls.forEach(el => {
        if (el.type === "hidden") return;
        const label = el.closest("label");
        if (label && !label.hasAttribute("for") && el.id) {
          label.setAttribute("for", el.id);
        }
      });
    };
    ensureControlIdentity(host);

    const root = $("#glMasterRoot");
    const list = $(root, "[data-gl-list]");
    const form = $(root, "[data-gl-form]");
    const modal = $(root, "[data-modal]");

    let accounts = [];
    let perms = {};
    let view = "table"; // Default to Excel Spreadsheet Table View
    let editing = null;
    let timer = null;

    const normal = t => ["ASSET", "EXPENSE"].includes(t) ? "DEBIT" : "CREDIT";
    const filters = () => {
      const q = $(root, '[data-filter="q"]').value.toLowerCase().trim();
      const t = $(root, '[data-filter="type"]').value;
      const s = $(root, '[data-filter="sub"]').value;
      const k = $(root, '[data-filter="kind"]').value;
      const st = $(root, '[data-filter="status"]').value;
      return accounts.filter(a =>
        (!q || (a.gl_code + " " + a.account_name + " " + (a.parent_group || "")).toLowerCase().includes(q)) &&
        (!t || a.account_type === t) &&
        (!s || a.sub_ledger_type === s) &&
        (!k || String(a.is_group) === k) &&
        (st === "ALL" || a.status === st)
      );
    };

    const getDepth = (a, byId) => {
      let d = 0, p = a.parent_gl_id ? byId.get(a.parent_gl_id) : null;
      while (p && d < 6) {
        d++;
        p = p.parent_gl_id ? byId.get(p.parent_gl_id) : null;
      }
      return d;
    };

    function actions(a) {
      let x = "";
      if (perms.canCreate && a.is_group && a.status === "ACTIVE") {
        x += `<button type="button" data-add-child="${esc(a.id)}" title="Add ledger under this group">＋Child</button>`;
      }
      if (perms.canEdit) x += `<button type="button" data-edit="${esc(a.id)}">Edit</button>`;
      if (a.status === "ACTIVE" && perms.canDeactivate) x += `<button type="button" data-status="${esc(a.id)}" data-next="INACTIVE">Off</button>`;
      if (a.status === "INACTIVE" && perms.canActivate) x += `<button type="button" data-status="${esc(a.id)}" data-next="ACTIVE">On</button>`;
      return x;
    }

    function treeRow(a) {
      return `
        <div class="glm-node ${a.is_group ? "is-group" : ""} ${a.status === "INACTIVE" ? "is-inactive" : ""}" data-account-id="${esc(a.id)}">
          <span class="glm-code">${esc(a.gl_code)}</span>
          <span class="glm-name">
            ${a.is_group ? `<button type="button" class="glm-expand" data-toggle="${esc(a.id)}" aria-label="Expand or collapse">−</button>` : ""}
            ${a.is_group ? `<span class="glm-grp-icon">📁</span>` : ""}
            ${esc(a.account_name)}
          </span>
          <span class="glm-type">${typeBadge(a.account_type)}</span>
          <span class="glm-sub"><span class="glm-badge ${a.is_group ? "glm-badge-group" : "glm-badge-sub"}">${a.is_group ? "GROUP" : esc(a.sub_ledger_type)}</span></span>
          <span class="glm-balance"><span class="${a.normal_balance === "DEBIT" ? "glm-badge-dr" : "glm-badge-cr"}">${esc(a.normal_balance)}</span></span>
          <span class="glm-state"><span class="glm-badge ${a.status === "ACTIVE" ? "glm-badge-active" : "glm-badge-inactive"}">${esc(a.status)}</span></span>
          <span class="glm-row-actions">${actions(a)}</span>
        </div>`;
    }

    function draw() {
      const rows = filters();
      const known = new Map(accounts.map(a => [a.id, a]));
      const treeRows = rows.slice();
      rows.forEach(a => {
        let p = known.get(a.parent_gl_id);
        while (p) {
          if (!treeRows.some(x => x.id === p.id)) treeRows.push(p);
          p = known.get(p.parent_gl_id);
        }
      });

      $(root, "[data-result-count]").textContent = rows.length + " accounts";
      $(root, '[data-count="all"]').textContent = accounts.length;
      $(root, '[data-count="groups"]').textContent = accounts.filter(a => a.is_group).length;
      $(root, '[data-count="posting"]').textContent = accounts.filter(a => !a.is_group).length;
      $(root, '[data-count="vehicle"]').textContent = accounts.filter(a => !a.is_group && a.sub_ledger_type === "VEHICLE").length;

      if (view === "table") {
        list.className = "glm-table-wrap";
        const parentOpts = t => '<option value="">— Root (No Parent) —</option>' +
          accounts.filter(a => a.is_group && a.status === "ACTIVE" && a.account_type === t)
            .map(a => `<option value="${esc(a.id)}">${esc(a.gl_code + " · " + a.account_name)}</option>`).join("");

        const inlineRow = perms.canCreate ? `
          <tr class="glm-inline-row" data-inline-row data-sheet-row="new">
            <td class="glm-row-index">＋</td>
            <td><input id="gl-inline-code" name="gl_inline_code" aria-label="New GL Code" data-inline-field="code" readonly placeholder="Auto"></td>
            <td><input id="gl-inline-name" name="gl_inline_name" aria-label="New Account Name" data-inline-field="name" maxlength="180" placeholder="Type new account name & press Enter…"></td>
            <td><select id="gl-inline-type" name="gl_inline_type" aria-label="New Account Type" data-inline-field="type">${T.map(t => `<option value="${t}">${t}</option>`).join("")}</select></td>
            <td><select id="gl-inline-parent" name="gl_inline_parent" aria-label="New Account Parent Group" data-inline-field="parent">${parentOpts("ASSET")}</select></td>
            <td><select id="gl-inline-kind" name="gl_inline_kind" aria-label="New Account Nature" data-inline-field="kind"><option value="false">LEDGER</option><option value="true">GROUP</option></select></td>
            <td><select id="gl-inline-subledger" name="gl_inline_subledger" aria-label="New Account Sub-Ledger" data-inline-field="subledger">${SUB_LEDGERS.map(t => `<option value="${t}">${t}</option>`).join("")}</select></td>
            <td class="glm-cell-center"><span class="glm-badge-dr" data-inline-balance>DEBIT</span></td>
            <td class="glm-cell-center"><input type="checkbox" id="gl-inline-gst" name="gl_inline_gst" aria-label="New Account GST Applicable" data-inline-field="gst" style="width:18px;height:18px;"></td>
            <td><input id="gl-inline-tds" name="gl_inline_tds" aria-label="New Account TDS Section" data-inline-field="tds" maxlength="12" placeholder="e.g. 194C"></td>
            <td class="glm-cell-center"><span class="glm-badge glm-badge-active">ACTIVE</span></td>
            <td class="glm-actions-cell"><button type="button" class="glm-inline-save" data-inline-save>＋ Save Row</button></td>
          </tr>` : "";

        const letters = ["", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
        list.innerHTML = `
          <table class="glm-table">
            <thead>
              <tr class="glm-col-letters">${letters.map(l => `<th>${l}</th>`).join("")}</tr>
              <tr class="glm-col-headers">
                <th>#</th>
                <th>GL Code</th>
                <th>Account Name</th>
                <th>Type</th>
                <th>Parent Group</th>
                <th>Nature</th>
                <th>Sub-Ledger</th>
                <th>Normal Bal.</th>
                <th>GST</th>
                <th>TDS</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${inlineRow}
              ${rows.map((a, i) => {
                const depth = getDepth(a, known);
                const padPx = depth > 0 ? depth * 16 : 0;
                const prefix = depth > 0 ? `<span class="glm-indent-dot">└</span>` : (a.is_group ? `<span class="glm-grp-icon">📁</span>` : "");
                return `
                  <tr data-sheet-row="${esc(a.id)}" data-account-id="${esc(a.id)}" class="${a.is_group ? "is-group" : ""} ${a.status === "INACTIVE" ? "is-inactive" : ""}">
                    <td class="glm-row-index">${i + 1}</td>
                    <td class="glm-cell-code">${esc(a.gl_code)}</td>
                    <td class="glm-cell-name" title="${esc(a.account_name)}" style="padding-left:${12 + padPx}px;">${prefix}${esc(a.account_name)}</td>
                    <td class="glm-cell-center">${typeBadge(a.account_type)}</td>
                    <td title="${esc(a.parent_group || "")}">${a.parent_group ? esc(a.parent_group) : '<span class="glm-muted">— Root —</span>'}</td>
                    <td class="glm-cell-center"><span class="glm-badge ${a.is_group ? "glm-badge-group" : "glm-badge-ledger"}">${a.is_group ? "GROUP" : "LEDGER"}</span></td>
                    <td class="glm-cell-center">${a.sub_ledger_type && a.sub_ledger_type !== "NONE" ? `<span class="glm-badge glm-badge-sub">${esc(a.sub_ledger_type)}</span>` : '<span class="glm-muted">—</span>'}</td>
                    <td class="glm-cell-center"><span class="${a.normal_balance === "DEBIT" ? "glm-badge-dr" : "glm-badge-cr"}">${esc(a.normal_balance)}</span></td>
                    <td class="glm-cell-center">${a.gst_applicable ? "<strong>YES</strong>" : '<span class="glm-muted">—</span>'}</td>
                    <td class="glm-cell-center">${a.tds_section ? esc(a.tds_section) : '<span class="glm-muted">—</span>'}</td>
                    <td class="glm-cell-center"><span class="glm-badge ${a.status === "ACTIVE" ? "glm-badge-active" : "glm-badge-inactive"}">${esc(a.status)}</span></td>
                    <td class="glm-actions-cell"><div class="glm-row-actions">${actions(a)}</div></td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>`;
        refreshInlineCode();
      } else {
        list.className = "glm-tree";
        const branch = (p, d) => treeRows.filter(a => a.parent_gl_id === p)
          .map(a => `<div class="glm-tree-item" style="--depth:${d}">${treeRow(a)}${a.is_group ? `<div class="glm-children" data-children-of="${esc(a.id)}">${branch(a.id, d + 1)}</div>` : ""}</div>`).join("");
        list.innerHTML = T.map(t =>
          `<section class="glm-root-type"><h4>${ROOT[t]}</h4>${treeRows.filter(a => a.account_type === t && !a.parent_gl_id).map(a => `<div class="glm-tree-item">${treeRow(a)}${a.is_group ? `<div class="glm-children" data-children-of="${esc(a.id)}">${branch(a.id, 1)}</div>` : ""}</div>`).join("")}</section>`
        ).join("");
      }
    }

    async function refreshInlineCode() {
      const tr = root.querySelector("[data-inline-row]");
      if (!tr) return;
      const type = tr.querySelector('[data-inline-field="type"]').value;
      const parentSelect = tr.querySelector('[data-inline-field="parent"]');
      let parent = parentSelect.value;
      const balEl = tr.querySelector("[data-inline-balance]");
      balEl.textContent = normal(type);
      balEl.className = normal(type) === "DEBIT" ? "glm-badge-dr" : "glm-badge-cr";
      const validParent = accounts.some(a => a.id === parent && a.is_group && a.status === "ACTIVE" && a.account_type === type);
      if (parent && !validParent) parent = "";
      parentSelect.innerHTML = '<option value="">— Root (No Parent) —</option>' +
        accounts.filter(a => a.is_group && a.status === "ACTIVE" && a.account_type === type)
          .map(a => `<option value="${esc(a.id)}">${esc(a.gl_code + " · " + a.account_name)}</option>`).join("");
      parentSelect.value = parent;
      try {
        const q = new URLSearchParams({ type });
        if (parent) q.set("parent_gl_id", parent);
        const d = await req(API + "/next-code?" + q);
        const code = tr.querySelector('[data-inline-field="code"]');
        if (code && tr.isConnected) code.value = d.gl_code;
      } catch (e) {
        msg(root, e.message, "error");
      }
    }

    async function saveInlineRow() {
      const tr = root.querySelector("[data-inline-row]");
      if (!tr) return;
      const get = k => tr.querySelector('[data-inline-field="' + k + '"]');
      const name = get("name").value.trim();
      const code = get("code").value.trim();
      const type = get("type").value;
      const parent = get("parent").value;
      const isGroup = get("kind").value === "true";
      if (!name) {
        get("name").focus();
        msg(root, "Enter an account name before saving the row.", "error");
        return;
      }
      if (!code) {
        await refreshInlineCode();
        msg(root, "GL code suggestion refreshed. Click Save Row again.", "error");
        return;
      }
      const duplicate = accounts.find(a => a.gl_code === code);
      if (duplicate) {
        msg(root, `Duplicate GL Code ${code} already belongs to ${duplicate.account_name}.`, "error");
        return;
      }
      const button = tr.querySelector("[data-inline-save]");
      button.disabled = true;
      const payload = {
        gl_code: code,
        account_name: name,
        account_type: type,
        parent_gl_id: parent || "",
        is_group: isGroup,
        sub_ledger_type: isGroup ? "NONE" : get("subledger").value,
        gst_applicable: Boolean(get("gst")?.checked),
        tds_section: (get("tds")?.value || "").trim().toUpperCase(),
        allow_manual_journal: true
      };
      try {
        await req(API, payload, "POST");
        msg(root, `GL account ${code} · ${name} saved.`, "success");
        await load();
      } catch (e) {
        msg(root, e.message, "error");
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    }

    function createCombo(kind, hidden, source, opts = {}) {
      const wrap = root.querySelector('[data-combo="' + kind + '"]');
      const input = wrap.querySelector('[data-combo-input="' + kind + '"]');
      const menu = wrap.querySelector('[data-combo-menu="' + kind + '"]');
      const clear = wrap.querySelector('[data-combo-clear="' + kind + '"]');
      let items = [], active = -1;
      const close = () => { menu.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; };
      const setValue = v => { hidden.value = v || ""; const found = items.find(x => x.value === hidden.value); input.value = found?.label || v || ""; };
      const renderMenu = () => {
        const q = input.value.trim().toLowerCase();
        const matches = items.filter(x => (x.label + " " + (x.search || "") + " " + (x.type || "") + " " + (x.kind || "")).toLowerCase().includes(q));
        menu.innerHTML = matches.map((x, i) =>
          `<button type="button" class="glm-combo-option" role="option" aria-selected="false" data-combo-value="${esc(x.value)}" data-combo-index="${i}"><span><b>${esc(x.label)}</b><small>${esc(x.type || "")}</small></span><span class="glm-combo-badges"><i>${esc(x.type || "")}</i><i>${esc(x.kind || "POSTING")}</i></span></button>`
        ).join("");
        if (opts.addable && q && !matches.some(x => x.label.toLowerCase() === q || x.label.toLowerCase().endsWith(" · " + q))) {
          menu.innerHTML += `<button type="button" class="glm-combo-create" data-combo-create="1">＋ Create "${esc(input.value.trim())}"</button>`;
        }
        if (!menu.innerHTML) menu.innerHTML = '<div class="glm-combo-empty">No matching options</div>';
        menu.hidden = false;
        input.setAttribute("aria-expanded", "true");
        active = -1;
      };
      const choose = x => { hidden.value = x.value; input.value = x.label; close(); input.dispatchEvent(new Event("change", { bubbles: true })); };
      input.addEventListener("focus", renderMenu);
      input.addEventListener("input", () => { hidden.value = ""; renderMenu(); });
      input.addEventListener("blur", () => {
        if (opts.kind === "tds" && input.value.trim()) {
          hidden.value = input.value.trim().toUpperCase();
          input.value = hidden.value;
        }
      });
      input.addEventListener("keydown", ev => {
        let optsList = [...menu.querySelectorAll("[data-combo-value]")];
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
          ev.preventDefault();
          if (menu.hidden) { renderMenu(); optsList = [...menu.querySelectorAll("[data-combo-value]")]; }
          if (!optsList.length) return;
          active = (active + (ev.key === "ArrowDown" ? 1 : -1) + optsList.length) % optsList.length;
          optsList.forEach((n, i) => n.setAttribute("aria-selected", String(i === active)));
          optsList[active]?.scrollIntoView({ block: "nearest" });
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          if (active >= 0 && optsList[active]) choose(items.find(x => x.value === optsList[active].dataset.comboValue));
          else if (opts.addable && input.value.trim()) create(input.value.trim());
          else if (opts.kind === "tds" && input.value.trim()) { hidden.value = input.value.trim().toUpperCase(); input.value = hidden.value; close(); }
        } else if (ev.key === "Escape") close();
      });
      menu.addEventListener("click", ev => {
        const b = ev.target.closest("[data-combo-value]");
        if (b) choose(items.find(x => x.value === b.dataset.comboValue));
        else if (ev.target.closest("[data-combo-create]")) create(input.value.trim());
      });
      clear.addEventListener("click", () => { hidden.value = ""; input.value = ""; close(); input.focus(); });
      async function create(name) {
        if (!opts.addable) return;
        const b = menu.querySelector("[data-combo-create]");
        if (b) b.disabled = true;
        try {
          const d = await opts.onCreate(name);
          items = source();
          setValue(d.id);
          msg(root, "Parent group created: " + name, "success");
        } catch (e) {
          msg(root, e.message, "error");
        } finally {
          renderMenu();
        }
      }
      return { setItems(v) { items = v || []; }, setValue, refresh: renderMenu };
    }

    const parentCombo = createCombo(
      "parent",
      form.elements.parent_gl_id,
      () => accounts.filter(a => a.is_group && a.status === "ACTIVE" && a.account_type === form.elements.account_type.value)
        .map(a => ({ value: a.id, label: a.gl_code + " · " + a.account_name, search: a.gl_code + " " + a.account_name + " " + (a.parent_group || ""), type: a.account_type, kind: "GROUP" })),
      {
        addable: true,
        onCreate: async name => {
          if (!perms.canCreate) throw Error("Finance/Admin permission required to create a parent group.");
          const type = form.elements.account_type.value;
          const d = await req(API, { account_type: type, account_name: name, is_group: true, parent_gl_id: "", sub_ledger_type: "NONE", allow_manual_journal: false }, "POST");
          await load();
          return d.account || d;
        }
      }
    );

    const tdsCombo = createCombo("tds", form.elements.tds_section, () => [], { kind: "tds" });
    tdsCombo.setItems(["194C", "194I", "194J", "194H", "194Q"].map(x => ({ value: x, label: x, search: "TDS section " + x, type: "TDS", kind: "SECTION" })));

    root.addEventListener("click", ev => {
      if (!ev.target.closest(".glm-combo")) root.querySelectorAll(".glm-combo-menu").forEach(m => { m.hidden = true; });
    });

    async function load() {
      try {
        const d = await req(API + "?status=ALL");
        accounts = d.accounts || [];
        perms = d.permissions || {};
        $(root, '[data-action="new"]').hidden = !perms.canCreate;
        $(root, '[data-action="new-row"]').hidden = !perms.canCreate;
        $(root, '[data-action="seed"]').hidden = !perms.canSeed;
        draw();
        const status = root.querySelector("[data-sheet-status]");
        if (status) status.textContent = `Loaded · ${accounts.length} GL accounts`;
        msg(root, `Chart of Accounts loaded (${accounts.length} records).`, "success");
      } catch (e) {
        msg(root, e.message, "error");
      }
    }

    function parents(value) {
      const hidden = form.elements.parent_gl_id;
      const t = form.elements.account_type.value;
      hidden.value = value || "";
      parentCombo.setItems(
        accounts.filter(a => a.is_group && a.status === "ACTIVE" && a.account_type === t && a.id !== editing?.id)
          .map(a => ({ value: a.id, label: a.gl_code + " · " + a.account_name, search: a.gl_code + " " + a.account_name + " " + (a.parent_group || ""), type: a.account_type, kind: "GROUP" }))
      );
      parentCombo.setValue(value || "");
    }

    async function suggest() {
      const t = form.elements.account_type.value;
      const p = form.elements.parent_gl_id.value;
      form.elements.normal_balance.value = normal(t);
      parents(p);
      try {
        const u = new URLSearchParams({ type: t });
        if (p) u.set("parent_gl_id", p);
        const d = await req(API + "/next-code?" + u);
        if (!editing || form.elements.account_type.value !== editing.account_type) form.elements.gl_code.value = d.gl_code;
      } catch (e) {
        msg(root, e.message, "error");
      }
    }

    function open(a, presetParent = null) {
      editing = a || null;
      form.reset();
      $(root, "[data-form-title]").textContent = a ? "Edit GL Account" : "Create GL Account";
      form.elements.account_type.value = a?.account_type || presetParent?.account_type || "ASSET";
      form.elements.account_name.value = a?.account_name || "";
      form.elements.gl_code.value = a?.gl_code || "";
      form.elements.is_group.value = String(!!a?.is_group);
      form.elements.sub_ledger_type.value = a?.sub_ledger_type || "NONE";
      form.elements.tds_section.value = a?.tds_section || "";
      tdsCombo.setValue(a?.tds_section || "");
      form.elements.gst_applicable.checked = !!a?.gst_applicable;
      form.elements.allow_manual_journal.checked = a?.allow_manual_journal !== false;
      form.elements.normal_balance.value = normal(form.elements.account_type.value);
      parents(a?.parent_gl_id || presetParent?.id || "");
      form.elements.gl_code.readOnly = !!a;
      modal.hidden = false;
      if (!a) suggest();
    }

    function close() {
      modal.hidden = true;
      editing = null;
    }

    form.elements.account_type.addEventListener("change", () => { parents(""); suggest(); });
    form.elements.parent_gl_id.addEventListener("change", suggest);

    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const b = $(form, "[data-save]");
      b.disabled = true;
      const d = Object.fromEntries(new FormData(form).entries());
      d.is_group = d.is_group === "true";
      d.gst_applicable = form.elements.gst_applicable.checked;
      d.allow_manual_journal = form.elements.allow_manual_journal.checked;
      const duplicate = accounts.find(a => a.gl_code === d.gl_code && a.id !== editing?.id);
      if (duplicate) {
        msg(root, `Duplicate GL Code ${d.gl_code} already belongs to ${duplicate.account_name}.`, "error");
        b.disabled = false;
        return;
      }
      try {
        await req(editing ? API + "/" + editing.id : API, d, editing ? "PATCH" : "POST");
        close();
        await load();
        msg(root, "GL account saved.", "success");
      } catch (e) {
        msg(root, e.message, "error");
      } finally {
        b.disabled = false;
      }
    });

    root.addEventListener("click", async ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.inlineSave !== undefined) { saveInlineRow(); return; }
      if (b.dataset.action === "refresh") { load(); return; }
      if (b.dataset.action === "csv") { csv(filters()); return; }
      if (b.dataset.action === "new-row") {
        view = "table";
        root.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("is-active", x.dataset.view === "table"));
        draw();
        root.querySelector('[data-inline-field="name"]')?.focus();
        msg(root, "New Excel row ready — enter Account Name and press Enter to save.", "success");
        return;
      }
      if (b.dataset.action === "new") { open(null); return; }
      if (b.dataset.action === "close") { close(); return; }
      if (b.dataset.action === "seed") {
        if (!perms.canSeed) return;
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
      if (b.dataset.addChild) {
        const parent = accounts.find(x => x.id === b.dataset.addChild);
        if (parent) open(null, parent);
        return;
      }
      if (b.dataset.edit) {
        const a = accounts.find(x => x.id === b.dataset.edit);
        if (a) open(a);
        return;
      }
      if (b.dataset.status) {
        b.disabled = true;
        try {
          await req(API + "/" + b.dataset.status + "/status", { status: b.dataset.next });
          await load();
        } catch (e) {
          msg(root, e.message, "error");
        }
        return;
      }
      if (b.dataset.toggle) {
        const kids = root.querySelector('[data-children-of="' + b.dataset.toggle + '"]');
        if (kids) {
          kids.hidden = !kids.hidden;
          b.textContent = kids.hidden ? "+" : "−";
        }
        return;
      }
      if (b.dataset.view) {
        view = b.dataset.view;
        root.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("is-active", x === b));
        draw();
      }
    });

    root.addEventListener("click", ev => {
      const td = ev.target.closest(".glm-table td");
      if (td) {
        root.querySelectorAll(".glm-table td.is-selected").forEach(x => x.classList.remove("is-selected"));
        td.classList.add("is-selected");
        const tr = td.parentElement;
        const cell = td.cellIndex;
        const ref = cell === 0 ? "#" : String.fromCharCode(64 + cell);
        const rNum = tr.sectionRowIndex + 1;
        const box = root.querySelector("[data-active-cell]");
        const value = root.querySelector("[data-cell-value]");
        if (box) box.textContent = ref + rNum;
        if (value) value.textContent = td.innerText.trim() || "—";
        const status = root.querySelector("[data-sheet-selection]");
        if (status) status.textContent = `Row ${rNum} · Column ${ref}`;
      }
    });

    root.addEventListener("dblclick", ev => {
      const tr = ev.target.closest("[data-account-id]");
      if (tr) {
        const a = accounts.find(x => x.id === tr.dataset.accountId);
        if (a) open(a);
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches('[data-inline-field="type"],[data-inline-field="parent"]')) refreshInlineCode();
    });

    root.addEventListener("keydown", ev => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s" && view === "table") {
        ev.preventDefault();
        saveInlineRow();
        return;
      }
      if (ev.key === "Enter" && ev.target.closest("[data-inline-row]")) {
        ev.preventDefault();
        saveInlineRow();
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key) && ev.target.matches(".glm-table td")) {
        ev.preventDefault();
        const td = ev.target;
        const tr = td.parentElement;
        const rows = [...tr.parentElement.rows];
        const ri = rows.indexOf(tr);
        const ci = td.cellIndex;
        const nr = Math.max(0, Math.min(rows.length - 1, ri + (ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0)));
        const nc = Math.max(0, Math.min(rows[nr].cells.length - 1, ci + (ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0)));
        rows[nr].cells[nc]?.click();
        rows[nr].cells[nc]?.focus();
      }
    });

    root.querySelectorAll("[data-filter]").forEach(x => {
      x.addEventListener(x.dataset.filter === "q" ? "input" : "change", () => {
        if (x.dataset.filter === "q") {
          clearTimeout(timer);
          timer = setTimeout(draw, 140);
        } else {
          draw();
        }
      });
    });

    load();
  }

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