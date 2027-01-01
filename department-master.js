"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const api = async (url, opts = {}) => {
    const method = String(opts.method || "GET").toUpperCase();
    const isGet = method === "GET" || method === "HEAD";
    const isPreview = !isGet && /\/(preview|parse)/i.test(String(url));
    const isCommit = !isGet && !isPreview && /\/(import|commit)/i.test(String(url));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
    const maxAttempts = isGet ? 2 : 1;
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = { ...(opts.headers || {}) };
    if (cid) headers["x-company-id"] = cid;
    if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      let r;
      try {
        r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, method, headers, signal: opts.signal || ctrl?.signal });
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
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      const isJson = ct.includes("application/json");
      const d = isJson ? await r.json().catch(() => ({})) : null;
      if (!isJson && (r.status === 502 || r.status === 503 || r.status === 504)) {
        throw Error(`Server busy or restarting (HTTP ${r.status}). Please retry in a few seconds.`);
      }
      if (!r.ok || !d?.success) throw Error(d?.message || d?.error || `Request failed (HTTP ${r.status})`);
      return d;
    }
  };

  const comboFields = ["department_code", "department_name", "description", "department_head_name"];

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function open(opts = {}) {
    if (!document.documentElement.dataset.activeCompanyId) {
      console.error("[DEP-01] Active company ID is missing.");
      return false;
    }
    const wm = window.erpWindowManager;
    if (!wm) {
      console.error("[DEP-01] Window manager is unavailable.");
      return false;
    }
    if (wm.shouldAutoNewTab("DEP-01", opts)) {
      window.erpLaunchInNewTab?.("DEP-01");
      return true;
    }
    const existing = wm.getBody("DEP-01");
    if (existing?.querySelector("#depMaster") && !opts.forceReload) {
      wm.focus("DEP-01");
      return true;
    }
    const host = wm.mount("DEP-01", {
      title: "MASTER · DEPARTMENT MASTER",
      tcode: "DEP-01",
      module: "MST",
      fresh: true
    });
    if (!host) {
      console.error("[DEP-01] Could not mount Department Master window.");
      return false;
    }

    host.innerHTML = `
      <section class="dep-window" id="depMaster" aria-label="Department Master">
        <header class="dep-topbar erp-uni-topbar">
          <div class="erp-uni-top-left">
            <span class="erp-uni-brand">RAJA ERP</span>
            <span class="erp-uni-top-code">DEP-01</span>
            <span class="erp-uni-top-count" id="depTopCount">0 Records</span>
          </div>
          <form class="erp-uni-tcode-form" id="depTcodeForm" autocomplete="off" role="search" aria-label="Jump to T-Code or Master">
            <input type="text" class="erp-uni-tcode-inp" placeholder="/n T-Code or Master..." aria-label="T-Code jump" autocomplete="off">
            <span class="erp-uni-tcode-kbd" aria-hidden="true">Ctrl+K</span>
            <div class="erp-uni-tcode-dd" role="listbox" hidden></div>
          </form>
          <div class="erp-uni-top-right dep-top-actions">
            <div class="dep-view-tabs" role="tablist" aria-label="Department Master views">
              <button type="button" class="dep-vtab" id="depTabForm" role="tab" aria-selected="false" title="Entry Form (F4)">Entry Form</button>
              <button type="button" class="dep-vtab is-active" id="depTabReg" role="tab" aria-selected="true" title="Register (F5)">Register</button>
            </div>
            <button type="button" id="depClose" class="dep-close-btn">Close</button>
          </div>
        </header>

        <div id="depNotice" class="dep-notice" role="status" aria-live="polite" hidden></div>

        <!-- VIEW 1: [F5] FULL-WIDTH TABULAR REGISTER -->
        <div class="dep-view" id="depRegView" role="tabpanel" aria-labelledby="depTabReg">
          <div class="dep-reg-toolbar">
            <div class="dep-reg-filters">
              <input id="depSearch" name="dep_search" class="dep-search-input" type="search" aria-label="Search departments by code, name, or head" placeholder="Search code, department name, head…">
              <select id="depFilter" name="dep_status_filter" class="dep-filter-select" aria-label="Filter departments by status">
                <option value="">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="DRAFT">Draft</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              <button type="button" id="depRefresh" class="dep-btn erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
              <span class="erp-bulk-status-wrap">
                <select id="depBulkStatusSel" name="dep_bulk_status" class="erp-bulk-status-sel" aria-label="Choose department status to apply">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
                <button type="button" id="depBulkStatusBtn" class="dep-btn">Set Status (All)</button>
              </span>
              <button type="button" id="depBulkDeact" class="dep-btn dep-btn-danger" disabled>Mark Inactive (0)</button>
              <button type="button" id="depBulkDel" class="dep-btn dep-btn-del-solid" disabled>Delete Selected (0)</button>
            </div>
            <div class="dep-reg-actions">
              <button type="button" id="depTemplateBlank" class="dep-btn">↓ Blank Template</button>
              <button type="button" id="depTemplate" class="dep-btn">↓ Sample Template</button>
              <div class="dep-exp-wrap">
                <button type="button" id="depExport" class="dep-btn dep-btn-excel">↓ Export Excel ▾</button>
                <div class="dep-exp-menu" id="depExpMenu" hidden>
                  <button type="button" data-dep-scope="all">All Records</button>
                  <button type="button" data-dep-scope="active">Active Only</button>
                  <button type="button" data-dep-scope="inactive">Inactive Only</button>
                  <button type="button" data-dep-scope="filtered">Current Filtered</button>
                </div>
              </div>
              <button type="button" id="depOpenUpload" class="dep-btn">↑ Upload Excel</button>
              <button type="button" id="depHistBtn" class="dep-btn">Import History</button>
              <button type="button" id="depAddFromReg" class="dep-btn dep-btn-primary" title="New Department (F4)">+ New Department</button>
            </div>
          </div>

          <div id="depBulkBar" class="dep-bulk-bar" hidden>
            <div class="dep-bulk-left">
              <span id="depBulkCount" class="dep-bulk-count">0</span>
              <span id="depBulkLabel">department(s) selected</span>
            </div>
            <div class="dep-bulk-actions">
              <span class="erp-bulk-status-wrap">
                <select id="depBulkBarStatusSel" name="dep_bulk_bar_status" class="erp-bulk-status-sel" aria-label="Change status for selected departments">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
                <button type="button" id="depBulkBarStatusBtn" class="dep-btn dep-btn-primary dep-btn-sm">Apply Status</button>
              </span>
              <button type="button" id="depBulkClear" class="dep-btn dep-btn-sm">Clear Selection</button>
              <button type="button" id="depBulkBarDeact" class="dep-btn dep-btn-danger dep-btn-sm">Mark Inactive</button>
              <button type="button" id="depBulkBarDel" class="dep-btn dep-btn-del-solid dep-btn-sm">Delete Selected</button>
            </div>
          </div>

          <div class="dep-table-wrap">
            <table class="dep-table" aria-label="Department Register">
              <thead>
                <tr>
                  <th class="col-num">#</th>
                  <th class="col-chk">
                    <input type="checkbox" id="depCheckAll" name="dep_check_all" aria-label="Select all departments">
                  </th>
                  <th class="col-code">Code</th>
                  <th class="col-name">Department Name</th>
                  <th class="col-head">Department Head</th>
                  <th class="col-desc">Description</th>
                  <th class="col-status">Status</th>
                  <th class="col-remarks">Remarks</th>
                  <th class="col-actions">Action</th>
                </tr>
              </thead>
              <tbody id="depTableBody"></tbody>
            </table>
          </div>

          <div class="dep-reg-foot">
            <span id="depCount">0 department(s)</span>
            <span>Click any row or Edit to open in Entry Form [F4]</span>
          </div>
        </div>

        <!-- VIEW 2: [F4] UNIFIED FULL-SCREEN ENTRY FORM -->
        <div class="dep-view dep-form-view dep-form-shell" id="depFormView" role="tabpanel" aria-labelledby="depTabForm" hidden>
          <div id="depFcnSummary" hidden></div>
          <div class="erp-uni-subheader">
            <div class="erp-uni-sub-left">
              <span class="erp-uni-breadcrumb">
                <span class="erp-uni-bc-grp">01 Organization &amp; Administration</span>
                <span class="erp-uni-bc-sep">/</span>
                <span>DEP-01 Department Master</span>
              </span>
              <span class="erp-uni-status-pill is-active" id="depStatusPill">New Record | ID: Auto | ACTIVE</span>
            </div>
            <div class="erp-uni-sub-right">
              <button type="button" class="erp-uni-sub-btn" id="depSubTplBtn">Excel Template</button>
              <button type="button" class="erp-uni-sub-btn" id="depSubImpBtn">Import</button>
              <button type="button" class="erp-uni-sub-btn is-back" id="depBackToReg" title="Back to Register (F5)">Back to Register</button>
            </div>
          </div>

          <div class="fcn-layout dep-form-layout">
            <div class="fcn-main-scroll" id="depFormScroll">
              <div class="dep-form-wrap">
                <div class="dep-form-head" hidden>
                  <span class="dep-form-kicker" id="depMode">New Record</span>
                  <h3 id="depHeading">Add Department</h3>
                  <span class="dep-id-meta" id="depId">ID: Auto on save</span>
                </div>

                <div id="depDepsPanel" class="dep-deps erp-uni-parent-strip" hidden></div>

                <form id="depForm" class="erp-uni-matrix" novalidate>
                  <section class="fcn-sec-card" id="depSec1">
                    <button type="button" class="fcn-sec-head" data-fcn-toggle aria-expanded="true">
                      <span class="fcn-sec-head-left">
                        <i class="fcn-dot is-not_started" data-fcn-sec-dot="depSec1" aria-hidden="true"></i>
                        <span class="fcn-sec-num">01</span>
                        <span class="fcn-sec-title">Department Identity</span>
                      </span>
                      <span class="fcn-sec-head-right">
                        <span class="fcn-sec-pct" data-fcn-sec-pct="depSec1">0%</span>
                        <span class="fcn-sec-chev" aria-hidden="true">▾</span>
                      </span>
                    </button>
                    <div class="fcn-sec-body">
                      <div class="dep-grid">
                        <div class="dep-field">
                          <label for="department_code">Department Code<span class="dep-req">*</span></label>
                          <div class="dep-combo">
                            <input type="text" id="department_code" name="department_code" class="dep-input" maxlength="40" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="e.g. ACC, FIN, HR, FLEET">
                            <button type="button" class="dep-combo-btn" data-toggle="department_code" tabindex="-1" aria-label="Show department code options">▾</button>
                            <div class="dep-suggest" data-for="department_code" role="listbox" hidden></div>
                          </div>
                        </div>

                        <div class="dep-field">
                          <label for="department_name">Department Name<span class="dep-req">*</span></label>
                          <div class="dep-combo">
                            <input type="text" id="department_name" name="department_name" class="dep-input" maxlength="160" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="e.g. Accounts, Fleet &amp; Vehicle Mgmt">
                            <button type="button" class="dep-combo-btn" data-toggle="department_name" tabindex="-1" aria-label="Show department name options">▾</button>
                            <div class="dep-suggest" data-for="department_name" role="listbox" hidden></div>
                          </div>
                        </div>

                        <div class="dep-field is-wide">
                          <label for="description">Description</label>
                          <div class="dep-combo">
                            <input type="text" id="description" name="description" class="dep-input" maxlength="1000" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Short description of department responsibilities">
                            <button type="button" class="dep-combo-btn" data-toggle="description" tabindex="-1" aria-label="Show description suggestions">▾</button>
                            <div class="dep-suggest" data-for="description" role="listbox" hidden></div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section class="fcn-sec-card" id="depSec2">
                    <button type="button" class="fcn-sec-head" data-fcn-toggle aria-expanded="true">
                      <span class="fcn-sec-head-left">
                        <i class="fcn-dot is-not_started" data-fcn-sec-dot="depSec2" aria-hidden="true"></i>
                        <span class="fcn-sec-num">02</span>
                        <span class="fcn-sec-title">Department Head</span>
                      </span>
                      <span class="fcn-sec-head-right">
                        <span class="fcn-sec-pct" data-fcn-sec-pct="depSec2">Optional</span>
                        <span class="fcn-sec-chev" aria-hidden="true">▾</span>
                      </span>
                    </button>
                    <div class="fcn-sec-body">
                      <div class="dep-grid">
                        <div class="dep-field is-wide">
                          <label for="department_head_name">Department Head (Optional · Employee Master)</label>
                          <div class="dep-combo has-uni-fk-tools">
                            <input type="text" id="department_head_name" name="department_head_name" class="dep-input" maxlength="180" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Search Employee ID, Code or Name">
                            <span class="erp-uni-fk-tools">
                              <button type="button" class="erp-uni-fk-btn" id="depHeadSearchBtn" tabindex="-1" title="Search Employee" aria-label="Search Employee">⌕</button>
                              <button type="button" class="erp-uni-fk-btn is-add" id="depHeadCreateBtn" tabindex="-1" title="+ Create New Employee" aria-label="Create new Employee">+</button>
                            </span>
                            <button type="button" class="dep-combo-btn" data-toggle="department_head_name" tabindex="-1" aria-label="Show employee options">▾</button>
                            <div class="dep-suggest" data-for="department_head_name" role="listbox" hidden></div>
                          </div>
                          <div class="dep-fk-hint" id="depHeadHint"></div>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section class="fcn-sec-card" id="depSec3">
                    <button type="button" class="fcn-sec-head" data-fcn-toggle aria-expanded="true">
                      <span class="fcn-sec-head-left">
                        <i class="fcn-dot is-not_started" data-fcn-sec-dot="depSec3" aria-hidden="true"></i>
                        <span class="fcn-sec-num">03</span>
                        <span class="fcn-sec-title">Status &amp; Remarks</span>
                      </span>
                      <span class="fcn-sec-head-right">
                        <span class="fcn-sec-pct" data-fcn-sec-pct="depSec3">100%</span>
                        <span class="fcn-sec-chev" aria-hidden="true">▾</span>
                      </span>
                    </button>
                    <div class="fcn-sec-body">
                      <div class="dep-grid">
                        <div class="dep-field">
                          <label for="dep_status">Status<span class="dep-req">*</span></label>
                          <select id="dep_status" name="status" class="dep-select">
                            <option value="ACTIVE">Active</option>
                            <option value="DRAFT">Draft</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                        </div>

                        <div class="dep-field is-wide">
                          <label for="dep_remarks">Remarks (Optional)</label>
                          <textarea id="dep_remarks" name="remarks" class="dep-textarea" rows="3" maxlength="1000" placeholder="Optional remarks or linked module notes"></textarea>
                        </div>
                      </div>
                    </div>
                  </section>

                  <div class="dep-form-actions" hidden>
                    <button type="button" id="depNew" class="dep-btn">+ New Department</button>
                    <button type="submit" id="depSaveBtn" class="dep-btn dep-btn-primary" title="Save Department (Ctrl+S)">Save Department</button>
                  </div>
                </form>
              </div>
            </div>
            <aside class="fcn-nav-panel" id="depFcnNav" hidden></aside>
          </div>
        </div>

        <footer class="dep-footer erp-uni-shortcut-bar">
          <div class="erp-uni-sc-group">
            <button type="button" class="erp-uni-sc-btn is-primary" id="depScSaveBtn">[Ctrl+S] Save</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="depScDraftBtn">[Alt+D] Save Draft</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="depScNewBtn">[Alt+N] New</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="depScPrintBtn">[Alt+P] Print / Xerox</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="depScClearBtn">[Esc] Clear</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="depScRegBtn">[F5] Register</button>
          </div>
          <div class="erp-uni-sc-group">
            <button type="button" id="depDeactivate" class="erp-uni-sc-btn is-danger" disabled>Mark Inactive</button>
            <button type="button" id="depDeleteOne" class="erp-uni-sc-btn is-danger" disabled>Delete</button>
          </div>
        </footer>

        <!-- Excel Upload Modal -->
        <div class="dep-modal-bg" id="depModal" hidden>
          <div class="dep-modal" role="dialog" aria-modal="true" aria-label="Upload Excel to Department Master">
            <div class="dep-modal-head">
              <span>Upload Excel · Department Master (DEP-01)</span>
              <button type="button" class="dep-modal-x" id="depModalX" aria-label="Close upload modal">×</button>
            </div>
            <div class="dep-modal-body">
              <div class="dep-imp-controls">
                <label>Save Imported As
                  <select id="depImpStatus" class="dep-filter-select">
                    <option value="DRAFT">Draft (Recommended)</option>
                    <option value="ACTIVE">Active</option>
                  </select>
                </label>
                <label>Duplicate Code Handling
                  <select id="depImpConflict" class="dep-filter-select">
                    <option value="skip">Skip Existing (Safe Default)</option>
                    <option value="update">Update Existing</option>
                  </select>
                </label>
              </div>
              <div class="dep-dropzone" id="depDrop" tabindex="0">
                <strong>Drag &amp; drop .xlsx, .xls, or .csv file here, or click to choose</strong>
                <span>Columns: Department Code*, Department Name*, Description, Department Head ID, Department Head Code, Department Head Name, Status, Remarks</span>
                <input type="file" id="depUpload" name="dep_excel_upload" aria-label="Choose Department Excel or CSV file" accept=".xlsx,.xls,.csv" hidden>
              </div>
              <div id="depImpResult" class="dep-imp-result" hidden></div>
            </div>
            <div class="dep-modal-foot">
              <button type="button" class="dep-btn" id="depErrReportBtn" hidden>↓ Download Error Report (.xlsx)</button>
              <button type="button" class="dep-btn dep-btn-primary" id="depConfirmImp" disabled>Confirm Import</button>
              <button type="button" class="dep-btn" id="depModalClose">Close</button>
            </div>
          </div>
        </div>

        <!-- Import History Modal -->
        <div class="dep-modal-bg" id="depHistModal" hidden>
          <div class="dep-modal" role="dialog" aria-modal="true" aria-label="Department Master Import History">
            <div class="dep-modal-head">
              <span>Import History · Department Master (DEP-01)</span>
              <button type="button" class="dep-modal-x" id="depHistX" aria-label="Close history modal">×</button>
            </div>
            <div class="dep-modal-body" id="depHistBody">Loading…</div>
            <div class="dep-modal-foot">
              <button type="button" class="dep-btn" id="depHistClose">Close</button>
            </div>
          </div>
        </div>
      </section>
    `;

    let rows = [];
    let selected = null;
    let selectedIds = new Set();
    let lastCheckedIdx = -1;
    let pendingValues = [];
    let activeView = "register";
    let headRef = { id: "", code: "", name: "" };
    let pendingImport = null;
    let lastImportErrors = [];

    const notice = (msg, bad = false) => {
      const n = $("depNotice");
      if (!n) return;
      if (!msg) {
        n.hidden = true;
        n.textContent = "";
        return;
      }
      n.textContent = msg;
      n.className = `dep-notice ${bad ? "is-error" : "is-ok"}`;
      n.hidden = false;
    };

    const DEP_COMPLETION_SECTIONS = [
      {
        id: "depSec1",
        num: "01",
        label: "Department Identity",
        fields: [
          { key: "department_code", label: "Department Code", required: true, selector: "#department_code" },
          { key: "department_name", label: "Department Name", required: true, selector: "#department_name" },
          { key: "description", label: "Description", required: false, selector: "#description" }
        ]
      },
      {
        id: "depSec2",
        num: "02",
        label: "Department Head",
        fields: [
          { key: "department_head_name", label: "Department Head", required: false, selector: "#department_head_name" }
        ]
      },
      {
        id: "depSec3",
        num: "03",
        label: "Status & Remarks",
        fields: [
          { key: "status", label: "Status", required: true, selector: "#dep_status" },
          { key: "remarks", label: "Remarks", required: false, selector: "#dep_remarks" }
        ]
      }
    ];

    const completionNav = window.erpFormCompletionNav?.create
      ? window.erpFormCompletionNav.create({
          formTitle: "Department Master",
          formEl: $("depForm"),
          scrollContainer: $("depFormScroll"),
          summaryMount: $("depFcnSummary"),
          navMount: $("depFcnNav"),
          sections: DEP_COMPLETION_SECTIONS
        })
      : null;

    const switchView = (view, focusInput = false) => {
      activeView = view === "form" ? "form" : "register";
      const isForm = activeView === "form";
      $("depFormView").hidden = !isForm;
      $("depRegView").hidden = isForm;
      $("depTabForm").classList.toggle("is-active", isForm);
      $("depTabForm").setAttribute("aria-selected", isForm ? "true" : "false");
      $("depTabReg").classList.toggle("is-active", !isForm);
      $("depTabReg").setAttribute("aria-selected", !isForm ? "true" : "false");
      if (isForm) {
        completionNav?.refresh();
        if (focusInput) {
          setTimeout(() => $("department_code")?.focus(), 20);
        }
      }
    };

    const updateBulkBtn = () => {
      const count = selectedIds.size;
      const deactBtn = $("depBulkDeact");
      const delBtn = $("depBulkDel");
      const bar = $("depBulkBar");
      const stBtn = $("depBulkStatusBtn");
      if (stBtn) {
        stBtn.textContent = count > 0 ? `Set Status (${count})` : `Set Status (All ${rows.length})`;
        stBtn.disabled = count === 0 && rows.length === 0;
      }
      if (deactBtn) {
        deactBtn.textContent = `Mark Inactive (${count})`;
        deactBtn.disabled = count === 0;
      }
      if (delBtn) {
        delBtn.textContent = `Delete Selected (${count})`;
        delBtn.disabled = count === 0;
      }
      if (bar) {
        bar.hidden = count === 0;
        $("depBulkCount").textContent = String(count);
        $("depBulkLabel").textContent = `department${count === 1 ? "" : "s"} selected`;
      }
      const allChk = $("depCheckAll");
      if (allChk) {
        allChk.checked = rows.length > 0 && rows.every((r) => selectedIds.has(Number(r.department_id)));
        allChk.indeterminate = count > 0 && count < rows.length;
        allChk.disabled = rows.length === 0;
      }
      $("depTableBody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        const on = selectedIds.has(Number(tr.dataset.id));
        tr.classList.toggle("is-checked", on);
        const c = tr.querySelector(".dep-row-chk");
        if (c) c.checked = on;
      });
    };

    const updateHeadHint = () => {
      const hint = $("depHeadHint");
      if (!hint) return;
      if (headRef.id || headRef.code) {
        hint.textContent = `Linked FK: #${headRef.id || "—"} · ${headRef.code || "—"}`;
        hint.className = "dep-fk-hint is-linked";
      } else {
        hint.textContent = "";
        hint.className = "dep-fk-hint";
      }
    };

    let depChildrenExpanded = false;
    let depLastParents = [];
    let depLastChildren = [];

    const openRelMaster = (mOrKey) => {
      const target =
        typeof mOrKey === "string"
          ? mOrKey
          : mOrKey?.masterCode || mOrKey?.masterSlug || mOrKey?.target || "";
      if (!target) {
        const msg = "Cannot open supporting master: missing target code.";
        console.error("[DEP-01]", msg, mOrKey);
        notice(msg, true);
        return false;
      }
      if (typeof window.openSupportingMasterTarget === "function") {
        return window.openSupportingMasterTarget(target, {
          forceSameTab: true,
          onError: (msg) => notice(msg, true)
        });
      }
      const msg = `Global opener is unavailable. Cannot open "${target}".`;
      console.error("[DEP-01]", msg);
      notice(msg, true);
      return false;
    };

    const launchQuickCreateEmployee = async (initialName = "") => {
      if (typeof window.openQuickCreateMaster !== "function") {
        const msg = "Quick-Create handler is unavailable for Employee Master.";
        console.error("[DEP-01]", msg);
        notice(msg, true);
        return null;
      }
      const created = await window.openQuickCreateMaster("employee", {
        initialName,
        parentContext: "Department Master → Department Head (Optional)",
        onError: (msg) => notice(msg, true)
      });
      if (created?.id) {
        headRef = { id: String(created.id), code: created.code || "", name: created.name || "" };
        const inp = $("department_head_name");
        if (inp) inp.value = created.name || "";
        updateHeadHint();
        completionNav?.refresh();
        loadDependencies();
        notice(`Created & linked Employee: ${created.display || created.name}`);
      }
      return created;
    };

    const renderDependencies = (depsList, childrenList = depLastChildren) => {
      const panel = $("depDepsPanel");
      if (!panel) return;
      depLastParents = Array.isArray(depsList) ? depsList : [];
      depLastChildren = Array.isArray(childrenList) ? childrenList : [];
      if (window.erpFormCompletionNav?.renderParentStrip) {
        window.erpFormCompletionNav.renderParentStrip(panel, depLastParents, {
          parentTitle: "Department Master",
          onOpenParent: (k) => openRelMaster(k),
          onCreateParent: async (target, _fKey, fLbl) => {
            if (target === "employee" || target === "driver" || target === "EMP-01") {
              launchQuickCreateEmployee("");
              return;
            }
            if (typeof window.openQuickCreateMaster !== "function") {
              notice(`Quick-Create handler is unavailable for "${target}".`, true);
              return;
            }
            const created = await window.openQuickCreateMaster(target, {
              parentContext: `Department Master → ${fLbl || target}`,
              onError: (msg) => notice(msg, true)
            });
            if (created?.id) {
              loadDependencies();
              notice(`Created ${target}: ${created.display || created.name}`);
            }
          }
        });
        return;
      }
      if (!depLastParents.length) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
    };

    const loadDependencies = () => {
      api("/api/master-relationships/dependencies?code=DEP-01")
        .then((d) => renderDependencies(d.parents || [], d.children || []))
        .catch(() => {
          api("/api/department-master/dependencies")
            .then((d) => renderDependencies(d.dependencies || [], []))
            .catch(() => {});
        });
    };

    const fill = (row) => {
      selected = row || null;
      comboFields.forEach((k) => {
        const inp = $(k);
        if (inp) inp.value = row?.[k] || "";
      });
      headRef = row && (row.department_head_employee_id || row.department_head_employee_code)
        ? {
            id: String(row.department_head_employee_id || ""),
            code: String(row.department_head_employee_code || ""),
            name: String(row.department_head_name || "")
          }
        : { id: "", code: "", name: "" };
      updateHeadHint();
      $("dep_remarks").value = row?.remarks || "";
      $("dep_status").value = row?.status || "ACTIVE";
      const idTxt = row ? `ID: #${row.department_id}` : "ID: Auto";
      const modeTxt = row ? "Edit Record" : "New Record";
      const stTxt = row?.status || "ACTIVE";
      if ($("depId")) $("depId").textContent = row ? `ID: #${row.department_id}` : "ID: Auto on save";
      if ($("depMode")) $("depMode").textContent = modeTxt;
      if ($("depHeading")) $("depHeading").textContent = row ? `Edit: ${row.department_name}` : "Add Department";
      window.erpFormCompletionNav?.applyStatusPill?.($("depStatusPill"), { mode: modeTxt, idText: idTxt, status: stTxt });
      $("depDeactivate").disabled = !row || row.status === "INACTIVE";
      $("depDeleteOne").disabled = !row;
      $("depTableBody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        tr.classList.toggle("is-selected", Number(tr.dataset.id) === Number(row?.department_id));
      });
      completionNav?.reset({ revealMissing: false });
    };

    const renderTable = () => {
      const tbody = $("depTableBody");
      if (!tbody) return;
      tbody.replaceChildren();
      const totalLabel = `${rows.length} Record${rows.length === 1 ? "" : "s"}`;
      $("depTopCount").textContent = totalLabel;
      const activeCount = rows.filter((r) => r.status === "ACTIVE").length;
      $("depCount").textContent = `${rows.length} department(s) · ${activeCount} active`;

      if (!rows.length) {
        const tr = document.createElement("tr");
        tr.className = "dep-empty-row";
        tr.innerHTML = `<td colspan="9"><p>No departments match the current filter.</p><button type="button" class="dep-btn dep-btn-primary" id="depEmptyAdd">+ Add First Department</button></td>`;
        tbody.append(tr);
        $("depEmptyAdd")?.addEventListener("click", () => {
          notice("");
          fill(null);
          switchView("form", true);
        });
        updateBulkBtn();
        return;
      }

      rows.forEach((row, idx) => {
        const idNum = Number(row.department_id);
        const tr = document.createElement("tr");
        tr.dataset.id = String(idNum);
        tr.tabIndex = 0;
        {
          const depFields = [
            { key: "department_code", req: true },
            { key: "department_name", req: true },
            { key: "department_head_name", req: false },
            { key: "description", req: false },
            { key: "status", req: true },
            { key: "remarks", req: false }
          ];
          const comp = window.erpMissingTracker?.computeRecordCompleteness
            ? window.erpMissingTracker.computeRecordCompleteness(depFields, row)
            : null;
          if (comp) {
            tr.dataset.erpFilled = String(comp.filled);
            tr.dataset.erpTotal = String(comp.total);
            tr.dataset.erpReqMissing = String(comp.reqMissing);
          }
        }
        if (selected && Number(selected.department_id) === idNum) tr.classList.add("is-selected");
        const stCls = row.status === "ACTIVE" ? "is-active" : (row.status === "DRAFT" ? "is-draft" : "is-inactive");
        const headDisplay = row.department_head_name
          ? (row.department_head_employee_code ? `${row.department_head_employee_code} | ${row.department_head_name}` : row.department_head_name)
          : "—";
        tr.innerHTML = `
          <td class="col-num">${idx + 1}</td>
          <td class="col-chk"><input type="checkbox" id="select_dep_${idNum}" name="select_dep_${idNum}" class="dep-row-chk" aria-label="Select department ${esc(row.department_code)}" ${selectedIds.has(idNum) ? "checked" : ""}></td>
          <td class="col-code">${esc(row.department_code)}</td>
          <td class="col-name">${esc(row.department_name)}</td>
          <td class="col-head">${esc(headDisplay)}</td>
          <td class="col-desc">${esc(row.description || "—")}</td>
          <td class="col-status">
            <select class="erp-row-status-sel ${stCls}" data-dep-status="${idNum}" aria-label="Status for ${esc(row.department_code)}">
              <option value="ACTIVE"${row.status === "ACTIVE" ? " selected" : ""}>ACTIVE</option>
              <option value="DRAFT"${row.status === "DRAFT" ? " selected" : ""}>DRAFT</option>
              <option value="INACTIVE"${row.status === "INACTIVE" ? " selected" : ""}>INACTIVE</option>
            </select>
          </td>
          <td class="col-remarks">${esc(row.remarks || "—")}</td>
          <td class="col-actions"><button type="button" class="dep-btn dep-btn-sm" data-edit="${idNum}" aria-label="Edit ${esc(row.department_name)}">Edit</button></td>
        `;
        const rowStatusSel = tr.querySelector(`[data-dep-status="${idNum}"]`);
        if (rowStatusSel) {
          rowStatusSel.addEventListener("click", (e) => e.stopPropagation());
          rowStatusSel.addEventListener("change", async (e) => {
            e.stopPropagation();
            const nextStatus = String(rowStatusSel.value || "ACTIVE").toUpperCase();
            rowStatusSel.disabled = true;
            try {
              const res = await api("/api/department-master/bulk-status", {
                method: "POST",
                body: JSON.stringify({ ids: [idNum], status: nextStatus })
              });
              notice(res.message || `${row.department_code} changed to ${nextStatus}.`);
              await load();
            } catch (err) {
              rowStatusSel.value = row.status;
              rowStatusSel.disabled = false;
              notice(err.message, true);
            }
          });
        }
        const chkCell = tr.querySelector(".col-chk");
        const chk = tr.querySelector(".dep-row-chk");
        chkCell.addEventListener("click", (e) => e.stopPropagation());
        chk.addEventListener("click", (e) => {
          e.stopPropagation();
          const checked = chk.checked;
          if (e.shiftKey && lastCheckedIdx >= 0 && lastCheckedIdx !== idx) {
            const [from, to] = lastCheckedIdx < idx ? [lastCheckedIdx, idx] : [idx, lastCheckedIdx];
            for (let i = from; i <= to; i++) {
              const rid = Number(rows[i].department_id);
              if (checked) selectedIds.add(rid);
              else selectedIds.delete(rid);
            }
          } else {
            if (checked) selectedIds.add(idNum);
            else selectedIds.delete(idNum);
          }
          lastCheckedIdx = idx;
          updateBulkBtn();
        });
        tr.querySelector(`[data-edit="${idNum}"]`).addEventListener("click", (e) => {
          e.stopPropagation();
          notice("");
          fill(row);
          switchView("form", true);
        });
        tr.addEventListener("click", (e) => {
          if (e.target.closest(".col-chk, .col-status, input.dep-row-chk, select.erp-row-status-sel")) return;
          notice("");
          fill(row);
          switchView("form", true);
        });
        tr.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            notice("");
            fill(row);
            switchView("form", true);
          }
        });
        tbody.append(tr);
      });
      updateBulkBtn();
    };

    const load = async () => {
      try {
        const d = await api(
          `/api/department-master?q=${encodeURIComponent($("depSearch").value.trim())}&status=${encodeURIComponent($("depFilter").value)}`
        );
        rows = d.rows || [];
        // prune deleted/filtered selection
        const valid = new Set(rows.map((r) => Number(r.department_id)));
        selectedIds = new Set([...selectedIds].filter((id) => valid.has(id)));
        renderTable();
      } catch (e) {
        notice(e.message, true);
      }
    };

    const hideAllSuggests = () => {
      $("depMaster")?.querySelectorAll(".dep-suggest").forEach((box) => {
        box.hidden = true;
      });
      comboFields.forEach((k) => {
        $(k)?.setAttribute("aria-expanded", "false");
      });
    };

    let empSearchTimer = null;
    const showEmployeeSuggestions = async (input) => {
      const box = $("depMaster").querySelector(`[data-for="department_head_name"]`);
      if (!box) return;
      const qRaw = input.value.trim();
      try {
        const res = await api(`/api/std-masters/lookup/employee?q=${encodeURIComponent(qRaw)}&includeInactive=1`);
        const recs = res.records || [];
        box.replaceChildren();
        recs.slice(0, 25).forEach((r) => {
          const b = document.createElement("button");
          b.type = "button";
          const inactive = r.status === "INACTIVE";
          b.disabled = inactive;
          if (inactive) b.className = "is-disabled";
          b.textContent = `${r.display}  [#${r.id}]${inactive ? " · INACTIVE" : ""}`;
          b.onmousedown = (e) => e.preventDefault();
          b.onclick = () => {
            if (inactive) return;
            headRef = { id: String(r.id), code: r.code, name: r.name };
            input.value = r.name;
            updateHeadHint();
            box.hidden = true;
            input.setAttribute("aria-expanded", "false");
            completionNav?.refresh();
          };
          box.append(b);
        });
        if (!recs.length) {
          const empty = document.createElement("div");
          empty.className = "dep-dd-empty";
          empty.textContent = qRaw
            ? `No matching employees for "${qRaw}" (searched ID, Code & Name)`
            : "No records in Employee Master yet (optional — does not block saving).";
          box.append(empty);
        }
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "dep-create-parent";
        addBtn.textContent = `+ Create New Employee${qRaw ? ` ("${qRaw}")` : ""}`;
        addBtn.onmousedown = (e) => e.preventDefault();
        addBtn.onclick = () => {
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
          launchQuickCreateEmployee(qRaw);
        };
        box.append(addBtn);
        box.hidden = false;
        input.setAttribute("aria-expanded", "true");
        box.querySelector("button:not(:disabled)")?.classList.add("is-hi");
      } catch (err) {
        box.replaceChildren();
        const errDiv = document.createElement("div");
        errDiv.className = "dep-dd-empty";
        errDiv.textContent = `Lookup error: ${err.message}`;
        box.append(errDiv);
        box.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }
    };

    const showSuggestions = (input) => {
      const key = input.id;
      if (key === "department_head_name") {
        clearTimeout(empSearchTimer);
        empSearchTimer = setTimeout(() => showEmployeeSuggestions(input), 120);
        return;
      }
      const box = $("depMaster").querySelector(`[data-for="${key}"]`);
      if (!box) return;
      const qRaw = input.value.trim();
      const q = qRaw.toLowerCase();
      const source = rows.map((r) => r[key]);
      source.push(...pendingValues.filter((x) => x.field_key === key).map((x) => x.field_value));
      const vals = [...new Set(source.filter(Boolean))]
        .filter((v) => !q || String(v).toLowerCase().includes(q))
        .slice(0, 10);

      box.replaceChildren();
      vals.forEach((v) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = v;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => {
          input.value = v;
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
          completionNav?.refresh();
        };
        box.append(b);
      });

      if (qRaw && !vals.some((v) => String(v).toLowerCase() === q)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "dep-create";
        b.textContent = `+ Create "${qRaw}" (save option)`;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = async () => {
          try {
            await api("/api/department-master/pending-values", {
              method: "POST",
              body: JSON.stringify({ field_key: key, field_value: qRaw })
            });
            pendingValues.push({ field_key: key, field_value: qRaw });
            input.value = qRaw;
            box.hidden = true;
            input.setAttribute("aria-expanded", "false");
            completionNav?.refresh();
            notice(`Saved option "${qRaw}". Complete and save the department when ready.`);
          } catch (err) {
            notice(err.message, true);
          }
        };
        box.append(b);
      }

      const hasItems = box.children.length > 0;
      box.hidden = !hasItems;
      input.setAttribute("aria-expanded", hasItems ? "true" : "false");
      if (hasItems) box.querySelector("button")?.classList.add("is-hi");
    };

    comboFields.forEach((k) => {
      const input = $(k);
      const box = $("depMaster").querySelector(`[data-for="${k}"]`);
      const toggle = $("depMaster").querySelector(`[data-toggle="${k}"]`);
      if (!input || !box) return;
      input.addEventListener("input", () => {
        if (k === "department_head_name" && input.value.trim().toLowerCase() !== (headRef.name || "").toLowerCase()) {
          headRef = { id: "", code: "", name: "" };
          updateHeadHint();
        }
        showSuggestions(input);
      });
      input.addEventListener("focus", () => showSuggestions(input));
      input.addEventListener("blur", () => {
        setTimeout(() => {
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
        }, 160);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
          return;
        }
        if (!box.hidden) {
          const items = [...box.querySelectorAll("button")];
          if (!items.length) return;
          const idx = items.findIndex((el) => el.classList.contains("is-hi"));
          if (e.key === "ArrowDown") {
            e.preventDefault();
            items.forEach((el) => el.classList.remove("is-hi"));
            const next = items[(idx + 1) % items.length];
            next.classList.add("is-hi");
            next.scrollIntoView({ block: "nearest" });
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            items.forEach((el) => el.classList.remove("is-hi"));
            const prev = items[(idx - 1 + items.length) % items.length];
            prev.classList.add("is-hi");
            prev.scrollIntoView({ block: "nearest" });
          } else if (e.key === "Enter" && idx >= 0) {
            e.preventDefault();
            items[idx].click();
          }
        }
      });
      if (toggle) {
        toggle.onmousedown = (e) => e.preventDefault();
        toggle.onclick = () => {
          if (!box.hidden) {
            box.hidden = true;
            input.setAttribute("aria-expanded", "false");
            return;
          }
          hideAllSuggests();
          input.focus();
          showSuggestions(input);
        };
      }
    });

    const saveDepartment = async () => {
      const body = {};
      comboFields.forEach((k) => {
        body[k] = $(k).value.trim();
      });
      body.department_id = selected?.department_id || null;
      body.department_head_employee_id = headRef.id ? Number(headRef.id) : null;
      body.department_head_employee_code = headRef.code || "";
      body.status = $("dep_status").value;
      body.remarks = $("dep_remarks").value.trim();

      try {
        const d = await api("/api/department-master", { method: "POST", body: JSON.stringify(body) });
        await load();
        loadDependencies();
        const saved = rows.find((r) => Number(r.department_id) === Number(d.row.department_id)) || d.row;
        fill(saved);
        try {
          window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: "department", record: saved } }));
        } catch {}
        notice(`Department saved: ${saved.department_code} — ${saved.department_name}`);
      } catch (err) {
        if ($("dep_status").value !== "DRAFT") completionNav?.revealMissing();
        notice(err.message, true);
      }
    };

    // Event bindings
    $("depTabForm").onclick = () => switchView("form", true);
    $("depTabReg").onclick = () => switchView("register");
    $("depBackToReg").onclick = () => switchView("register");
    $("depAddFromReg").onclick = () => {
      notice("");
      fill(null);
      switchView("form", true);
    };
    $("depSearch").oninput = () => load();
    $("depFilter").onchange = () => load();
    $("depRefresh").onclick = () => window.runWithButtonRefresh($("depRefresh"), async () => {
      notice("");
      return load();
    });
    const bulkDeactivate = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      try {
        let done = 0;
        for (const id of ids) {
          await api(`/api/department-master?id=${id}`, { method: "DELETE" });
          done++;
        }
        selectedIds.clear();
        await load();
        notice(`${done} department(s) marked inactive.`);
      } catch (err) {
        notice(err.message, true);
      }
    };

    const bulkHardDelete = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: "Delete Selected Departments",
            count: ids.length,
            unit: "department",
            note: "This permanently removes the selected department(s) from the register.",
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        const res = await api("/api/department-master/bulk-delete", {
          method: "POST",
          body: JSON.stringify({ ids })
        });
        const skippedList = Array.isArray(res?.skipped) ? res.skipped : [];
        const skippedSet = new Set(skippedList.map((x) => Number(x?.id)));
        ids.forEach((id) => {
          if (!skippedSet.has(Number(id))) selectedIds.delete(Number(id));
        });
        if (selected && ids.includes(Number(selected.department_id)) && !skippedSet.has(Number(selected.department_id))) fill(null);
        await load();
        const delCnt = Number(res?.deletedCount || 0);
        const reason = skippedList[0]?.reason ? ` (${skippedList[0].reason})` : "";
        notice((res.message || `Deleted ${delCnt} department(s).`) + (skippedList.length ? reason : ""), !(delCnt > 0 && !skippedList.length));
      } catch (err) {
        notice(err.message, true);
      }
    };

    $("depCheckAll").onchange = (e) => {
      if (e.target.checked) rows.forEach((r) => selectedIds.add(Number(r.department_id)));
      else selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    $("depBulkClear").onclick = () => {
      selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    const bulkChangeStatus = async (nextStatus, applyAllWhenEmpty = false) => {
      const status = String(nextStatus || "").toUpperCase();
      if (!["ACTIVE", "DRAFT", "INACTIVE"].includes(status)) return;
      const targetIds = selectedIds.size
        ? [...selectedIds]
        : (applyAllWhenEmpty ? rows.map((r) => Number(r.department_id)).filter((n) => n > 0) : []);
      if (!targetIds.length) return;
      const ok = (!selectedIds.size && applyAllWhenEmpty && window.erpBulkSelect?.confirmAction)
        ? await window.erpBulkSelect.confirmAction({
            title: `Change Department Status to ${status}`,
            message: `No checkboxes are ticked. Change status of ALL ${targetIds.length} visible department(s) to ${status}?`,
            confirmLabel: `Set All to ${status}`
          })
        : true;
      if (!ok) return;
      try {
        const res = await api("/api/department-master/bulk-status", {
          method: "POST",
          body: JSON.stringify({ ids: targetIds, status })
        });
        selectedIds.clear();
        await load();
        notice(res.message || `Updated ${res.updatedCount || targetIds.length} department(s) to ${status}.`);
      } catch (err) {
        notice(err.message, true);
      }
    };
    $("depBulkStatusBtn").onclick = () => bulkChangeStatus($("depBulkStatusSel")?.value, true);
    $("depBulkBarStatusBtn").onclick = () => bulkChangeStatus($("depBulkBarStatusSel")?.value, false);
    $("depBulkDeact").onclick = bulkDeactivate;
    $("depBulkBarDeact").onclick = bulkDeactivate;
    $("depBulkDel").onclick = bulkHardDelete;
    $("depBulkBarDel").onclick = bulkHardDelete;

    const clearDepForm = () => {
      $("depForm").reset();
      fill(null);
      notice("");
      $("department_code").focus();
    };
    $("depNew").onclick = clearDepForm;
    if ($("depSubTplBtn")) $("depSubTplBtn").onclick = () => $("depTemplate")?.click();
    if ($("depSubImpBtn")) $("depSubImpBtn").onclick = () => $("depOpenUpload")?.click();
    if ($("depScSaveBtn")) $("depScSaveBtn").onclick = () => { if (activeView !== "form") switchView("form", true); saveDepartment(); };
    if ($("depScDraftBtn")) $("depScDraftBtn").onclick = () => {
      if (activeView !== "form") switchView("form", true);
      $("dep_status").value = "DRAFT";
      saveDepartment();
    };
    if ($("depScNewBtn")) $("depScNewBtn").onclick = () => { switchView("form", true); clearDepForm(); };
    if ($("depScPrintBtn")) $("depScPrintBtn").onclick = () => { if (activeView !== "form") switchView("form", true); window.erpFormCompletionNav?.printMasterSheet?.(); };
    if ($("depScClearBtn")) $("depScClearBtn").onclick = () => { if (activeView === "form") clearDepForm(); };
    if ($("depScRegBtn")) $("depScRegBtn").onclick = () => switchView("register");
    $("dep_status")?.addEventListener("change", () => {
      window.erpFormCompletionNav?.applyStatusPill?.($("depStatusPill"), {
        mode: selected ? "Edit Record" : "New Record",
        idText: selected ? `ID: #${selected.department_id}` : "ID: Auto",
        status: $("dep_status").value || "ACTIVE"
      });
    });
    if ($("depHeadSearchBtn")) {
      $("depHeadSearchBtn").onmousedown = (e) => e.preventDefault();
      $("depHeadSearchBtn").onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const inp = $("department_head_name");
        if (inp) {
          hideAllSuggests();
          inp.focus();
          showSuggestions(inp);
        }
      };
    }
    if ($("depHeadCreateBtn")) {
      $("depHeadCreateBtn").onmousedown = (e) => e.preventDefault();
      $("depHeadCreateBtn").onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        launchQuickCreateEmployee("");
      };
    }
    const cleanupDepTcodeJump = window.erpFormCompletionNav?.mountUnifiedTcodeJump?.($("depTcodeForm"), $("depMaster")) || null;
    $("depClose").onclick = () => {
      cleanupDepTcodeJump?.();
      completionNav?.destroy();
      wm.close("DEP-01");
    };
    $("depForm").onsubmit = (e) => {
      e.preventDefault();
      saveDepartment();
    };
    $("depDeactivate").onclick = async () => {
      if (!selected) return;
      try {
        await api(`/api/department-master?id=${selected.department_id}`, { method: "DELETE" });
        await load();
        fill(null);
        notice("Department marked inactive.");
      } catch (e) {
        notice(e.message, true);
      }
    };
    $("depDeleteOne").onclick = async () => {
      if (!selected) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: "Delete Department",
            count: 1,
            unit: "department",
            note: `Permanently delete "${selected.department_code} — ${selected.department_name}"?`,
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        await api(`/api/department-master?id=${selected.department_id}&hard=1`, { method: "DELETE" });
        selectedIds.delete(Number(selected.department_id));
        await load();
        fill(null);
        switchView("register");
        notice("Department deleted permanently.");
      } catch (e) {
        notice(e.message, true);
      }
    };

    // Downloads & Excel Upload Modal
    const downloadBlob = async (url, fallback) => {
      const cid = document.documentElement.dataset.activeCompanyId || "";
      const headers = cid ? { "x-company-id": cid } : {};
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : null;
      let r;
      try {
        r = await fetch(url, { credentials: "same-origin", cache: "no-store", headers, signal: ctrl?.signal });
      } catch (err) {
        if (err?.name === "AbortError") throw Error("Request timed out after 30 seconds. Server is busy — please try again.");
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      if (!r.ok || (/\.xlsx$/i.test(fallback || "") && (ct.includes("application/json") || ct.includes("text/html")))) {
        const err = ct.includes("application/json") ? await r.json().catch(() => ({})) : {};
        throw Error(err?.message || err?.error || `Excel download failed (HTTP ${r.status})`);
      }
      const blob = await r.blob();
      if (!blob || !blob.size) throw Error("Downloaded Excel file is empty. Please retry.");
      const a = document.createElement("a");
      const u = URL.createObjectURL(blob);
      a.href = u;
      a.download = fallback;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 10000);
    };
    $("depTemplateBlank").onclick = () =>
      downloadBlob("/api/department-master?format=template&mode=blank", "DEP-01_Department_Blank_Template.xlsx").catch((e) =>
        notice(e.message, true)
      );
    $("depTemplate").onclick = () =>
      downloadBlob("/api/department-master?format=template&mode=sample", "DEP-01_Department_Sample_Template.xlsx").catch((e) =>
        notice(e.message, true)
      );

    const expMenu = $("depExpMenu");
    $("depExport").onclick = (e) => {
      e.stopPropagation();
      expMenu.hidden = !expMenu.hidden;
    };
    expMenu.querySelectorAll("button[data-dep-scope]").forEach((btn) => {
      btn.onclick = () => {
        expMenu.hidden = true;
        const scope = btn.dataset.depScope;
        const q = encodeURIComponent($("depSearch").value.trim());
        const st = encodeURIComponent($("depFilter").value);
        const lbl = scope.charAt(0).toUpperCase() + scope.slice(1);
        downloadBlob(
          `/api/department-master?format=xlsx&scope=${scope}&q=${q}&status=${st}`,
          `DEP-01_Department_${lbl}_Export.xlsx`
        ).catch((err) => notice(err.message, true));
      };
    });
    const onDocClick = (e) => {
      const root = $("depMaster");
      if (!root || !root.isConnected) {
        document.removeEventListener("click", onDocClick);
        return;
      }
      if (!e.target.closest?.(".dep-exp-wrap")) expMenu.hidden = true;
    };
    document.addEventListener("click", onDocClick);

    const modal = $("depModal");
    const drop = $("depDrop");
    const uploadInput = $("depUpload");
    const impResult = $("depImpResult");
    const confirmImpBtn = $("depConfirmImp");
    const errReportBtn = $("depErrReportBtn");
    const closeModal = () => {
      modal.hidden = true;
      uploadInput.value = "";
      pendingImport = null;
      confirmImpBtn.disabled = true;
    };
    const renderParseSummary = (parsed, fileName) => {
      lastImportErrors = parsed.errors || [];
      errReportBtn.hidden = !lastImportErrors.length;
      let html = `<strong>${esc(fileName)}:</strong> ${esc(parsed.validCount)} valid row(s), ${esc(parsed.errorCount)} error(s)${parsed.duplicateCount ? `, ${esc(parsed.duplicateCount)} duplicate(s)` : ""}.`;
      if (lastImportErrors.length) {
        html += `<table class="dep-err-table"><thead><tr><th>Row #</th><th>Code</th><th>Field</th><th>Error</th></tr></thead><tbody>` +
          lastImportErrors.slice(0, 40).map((er) => `<tr><td>${esc(er.row)}</td><td>${esc(er.code || "")}</td><td>${esc(er.field || "")}</td><td>${esc(er.description || er.message)}</td></tr>`).join("") +
          `</tbody></table>`;
      }
      impResult.innerHTML = html;
    };
    const processUploadFile = async (file) => {
      if (!file) return;
      impResult.hidden = false;
      confirmImpBtn.disabled = true;
      errReportBtn.hidden = true;
      impResult.textContent = `Validating ${file.name}…`;
      try {
        const importStatus = $("depImpStatus").value;
        let payload;
        if (file.name.toLowerCase().endsWith(".csv")) {
          const txt = await file.text();
          const lines = txt
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => line.match(/(".*?"|[^,]+)(?=,|$)/g)?.map((v) => v.replace(/^"|"$/g, "").replace(/""/g, '"')) || []);
          const hs = (lines.shift() || []).map((x) => x.trim());
          const data = lines.map((line) => Object.fromEntries(hs.map((h, i) => [h, line[i] || ""])));
          payload = { rows: data, fileName: file.name, importStatus };
        } else {
          payload = { workbookBase64: arrayBufferToBase64(await file.arrayBuffer()), fileName: file.name, importStatus };
        }
        const parsed = await api("/api/department-master/excel/parse", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        pendingImport = { rows: parsed.validRows || [], errors: parsed.errors || [], fileName: file.name, importStatus };
        renderParseSummary(parsed, file.name);
        confirmImpBtn.disabled = !parsed.validCount;
      } catch (err) {
        pendingImport = null;
        impResult.textContent = err.message;
        notice(err.message, true);
      } finally {
        uploadInput.value = "";
      }
    };

    confirmImpBtn.onclick = async () => {
      if (!pendingImport) return;
      const prevLabel = confirmImpBtn.textContent;
      confirmImpBtn.disabled = true;
      confirmImpBtn.textContent = "Importing...";
      let ok = false;
      try {
        const result = await api("/api/department-master/import", {
          method: "POST",
          body: JSON.stringify({
            ...pendingImport,
            importStatus: $("depImpStatus").value,
            conflictMode: $("depImpConflict").value
          })
        });
        ok = true;
        lastImportErrors = result.errors || [];
        errReportBtn.hidden = !lastImportErrors.length;
        await load();
        loadDependencies();
        const msg = `Import done: ${result.inserted} added, ${result.updated} updated, ${result.skipped || 0} skipped, ${result.errorCount || 0} error(s).`;
        impResult.innerHTML = `<strong>${esc(msg)}</strong>` + (lastImportErrors.length
          ? `<table class="dep-err-table"><thead><tr><th>Row #</th><th>Code</th><th>Error</th></tr></thead><tbody>` +
            lastImportErrors.slice(0, 40).map((er) => `<tr><td>${esc(er.row)}</td><td>${esc(er.code || "")}</td><td>${esc(er.description || er.message)}</td></tr>`).join("") +
            `</tbody></table>`
          : "");
        pendingImport = null;
        notice(msg, result.errorCount > 0 && result.inserted === 0 && result.updated === 0);
      } catch (err) {
        notice(err?.message || "Import failed. Please retry.", true);
      } finally {
        confirmImpBtn.textContent = prevLabel;
        confirmImpBtn.disabled = ok ? true : !pendingImport;
      }
    };

    errReportBtn.onclick = async () => {
      if (!lastImportErrors.length) return;
      const prevLabel = errReportBtn.textContent;
      errReportBtn.disabled = true;
      errReportBtn.textContent = "Generating...";
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : null;
      try {
        const cid = document.documentElement.dataset.activeCompanyId || "";
        const r = await fetch("/api/department-master/excel/error-report", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", ...(cid ? { "x-company-id": cid } : {}) },
          body: JSON.stringify({ errors: lastImportErrors }),
          signal: ctrl?.signal
        });
        const ct = String(r.headers.get("content-type") || "").toLowerCase();
        if (!r.ok || ct.includes("application/json") || ct.includes("text/html")) {
          const err = ct.includes("application/json") ? await r.json().catch(() => ({})) : {};
          throw Error(err?.message || err?.error || `Error report download failed (HTTP ${r.status})`);
        }
        const blob = await r.blob();
        if (!blob || !blob.size) throw Error("Downloaded error report is empty.");
        const a = document.createElement("a");
        const u = URL.createObjectURL(blob);
        a.href = u;
        a.download = "DEP-01_Import_Errors.xlsx";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 10000);
      } catch (err) {
        const msg = err?.name === "AbortError"
          ? "Request timed out after 30 seconds. Server is busy — please try again."
          : err.message;
        notice(msg, true);
      } finally {
        if (timer) clearTimeout(timer);
        errReportBtn.disabled = false;
        errReportBtn.textContent = prevLabel;
      }
    };

    $("depOpenUpload").onclick = () => {
      impResult.hidden = true;
      impResult.replaceChildren();
      pendingImport = null;
      lastImportErrors = [];
      confirmImpBtn.disabled = true;
      errReportBtn.hidden = true;
      modal.hidden = false;
    };
    $("depModalX").onclick = closeModal;
    $("depModalClose").onclick = closeModal;
    drop.onclick = () => uploadInput.click();
    drop.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        uploadInput.click();
      }
    };
    drop.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add("is-over");
    };
    drop.ondragleave = () => drop.classList.remove("is-over");
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove("is-over");
      processUploadFile(e.dataTransfer?.files?.[0]);
    };
    uploadInput.onchange = () => processUploadFile(uploadInput.files?.[0]);

    // Import History modal
    const histModal = $("depHistModal");
    const closeHist = () => { histModal.hidden = true; };
    $("depHistBtn").onclick = async () => {
      histModal.hidden = false;
      $("depHistBody").textContent = "Loading import history…";
      try {
        const res = await api("/api/department-master/import-history");
        const hRows = res.rows || [];
        if (!hRows.length) {
          $("depHistBody").innerHTML = `<div style="padding:20px;text-align:center;color:#64748b;">No Excel imports recorded for Department Master yet.</div>`;
          return;
        }
        $("depHistBody").innerHTML = `<table class="dep-hist-table">
          <thead><tr><th>Date</th><th>File</th><th>Mode</th><th>Save As</th><th>Status</th><th>Total</th><th>Added</th><th>Updated</th><th>Skipped</th><th>Errors</th><th>By</th></tr></thead>
          <tbody>${hRows.map((h) => `<tr>
            <td style="white-space:nowrap;">${esc(new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }))}</td>
            <td><strong>${esc(h.file_name)}</strong></td>
            <td>${esc(h.import_mode)}</td>
            <td>${esc(h.import_status)}</td>
            <td>${esc(h.batch_status)}</td>
            <td>${esc(h.total_rows)}</td>
            <td>${esc(h.inserted_count)}</td>
            <td>${esc(h.updated_count)}</td>
            <td>${esc(h.skipped_count)}</td>
            <td>${esc(h.error_count)}</td>
            <td>${esc(h.imported_by)}</td>
          </tr>`).join("")}</tbody>
        </table>`;
      } catch (err) {
        $("depHistBody").textContent = err.message;
      }
    };
    $("depHistX").onclick = closeHist;
    $("depHistClose").onclick = closeHist;

    // Unified keyboard shortcuts via window.erpShortcuts (syncs with .dep-footer)
    if (window.erpShortcuts) {
      const rootEl = $("depMaster");
      if (rootEl) {
        window.erpShortcuts.register("DEP-01", rootEl, {
          showStrip: false,
          closeDropdown: () => {
            const openSug = rootEl.querySelector(".dep-suggest:not([hidden])");
            if (!openSug) return false;
            hideAllSuggests();
            return true;
          },
          closeModal: () => {
            if (!modal.hidden || !histModal.hidden) { closeModal(); closeHist(); return true; }
            return false;
          },
          onEscape: () => {
            if (activeView === "form") { clearDepForm(); return true; }
            return false;
          },
          items: [
            { combo: "F4", run: () => switchView("form", true) },
            { combo: "F5", run: () => switchView("register") },
            { combo: "F2", run: () => { switchView("form", true); clearDepForm(); } },
            { combo: "Alt+N", run: () => { switchView("form", true); clearDepForm(); } },
            { combo: "Ctrl+S", when: () => activeView === "form", run: () => saveDepartment() },
            { combo: "Alt+D", run: () => { if (activeView !== "form") switchView("form", true); $("dep_status").value = "DRAFT"; saveDepartment(); } },
            { combo: "Alt+P", run: () => { if (activeView !== "form") switchView("form", true); window.erpFormCompletionNav?.printMasterSheet?.(); } },
            { combo: "Alt+E", run: () => $("depExport")?.click() },
            { combo: "Alt+I", run: () => $("depOpenUpload")?.click() }
          ]
        });
      }
    }

    const onDepMasterUpdated = (ev) => {
      const root = $("depMaster");
      if (!root || !root.isConnected) {
        window.removeEventListener("erp:master-updated", onDepMasterUpdated);
        return;
      }
      const updatedTarget = ev?.detail?.target;
      if (!updatedTarget || updatedTarget === "department") return;
      const updCanon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(updatedTarget)?.canonicalSlug || updatedTarget;
      const isRelated =
        updCanon === "employee" ||
        depLastParents.some((d) => {
          const depCanon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(d.target)?.canonicalSlug || d.target;
          return d.target === updatedTarget || d.masterSlug === updatedTarget || depCanon === updCanon || d.masterSlug === updCanon;
        });
      if (isRelated) loadDependencies();
    };
    window.addEventListener("erp:master-updated", onDepMasterUpdated);

    api("/api/department-master/pending-values")
      .then((d) => {
        pendingValues = d.rows || [];
      })
      .catch(() => {});

    fill(null);
    load();
    loadDependencies();
    switchView("register");
    return true;
  }

  window.erpDepartmentMaster = { open };
})();