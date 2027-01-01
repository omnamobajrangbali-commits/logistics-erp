/* RAJA ERP — VHC-01 Vehicle Master v2 (12-Section Toggle Form + Register + Excel)
 * Reuses existing helpers: erpWindowManager, erpShortcuts, erpBulkSelect,
 * openQuickCreateMaster, openSupportingMasterTarget, /api/std-masters/lookup/:target.
 */
(function () {
  "use strict";

  const esc = (v) => String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const getCid = () => document.documentElement.dataset.activeCompanyId || "";
  const getFetch = () => window.erpPreviewDemo?.fetch || window.fetch;

  async function apiReq(url, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    const isGet = method === "GET" || method === "HEAD";
    const maxAttempts = isGet ? 2 : 1;
    const timeoutMs = isGet ? 60000 : 45000;
    const headers = Object.assign({}, opts.headers || {});
    const cid = getCid();
    if (/^\d+$/.test(cid) && Number(cid) > 0) headers["x-company-id"] = cid;
    if (opts.body !== undefined && typeof opts.body !== "string") {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      let res;
      try {
        res = await getFetch()(url, {
          method, credentials: "same-origin", cache: "no-store", headers,
          body: opts.body, signal: opts.signal || controller?.signal
        });
      } catch (err) {
        if (attempt < maxAttempts) { await new Promise(resolve => setTimeout(resolve, 800)); continue; }
        if (err?.name === "AbortError") throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
        throw err;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
      if (isGet && [502, 503, 504].includes(res.status) && attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 800));
        continue;
      }
      if (opts.blob) {
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        return await res.blob();
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        throw new Error(json.error || json.message || `Request failed (${res.status})`);
      }
      return json;
    }
    throw new Error("Request failed. Please retry.");
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function calcAge(regDate) {
    if (!regDate || !/^\d{4}-\d{2}-\d{2}$/.test(regDate)) return "";
    const d = new Date(regDate + "T00:00:00Z");
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const months = (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + (now.getUTCMonth() - d.getUTCMonth());
    if (months < 0) return "0 mo";
    const y = Math.floor(months / 12);
    const m = months % 12;
    return y > 0 ? `${y} yr ${m} mo` : `${m} mo`;
  }

  function open(opts = {}) {
    if (!getCid()) return false;
    const wm = window.erpWindowManager;
    if (!wm?.mount) return false;
    const host = wm.mount("VHC-01", {
      title: "MASTER · VHC-01 VEHICLE MASTER",
      tcode: "VHC-01",
      module: "MST",
      fresh: true,
      inSplit: Boolean(opts.inSplit)
    });
    if (!host) return false;
    render(host, opts);
    return true;
  }

  function render(host, opts = {}) {
    const S = window.erpVehicleMasterV2Schema;
    if (!host || !S) {
      if (host) host.textContent = "Vehicle Master schema unavailable. Reload page.";
      return;
    }

    const uid = `vm2_${Math.random().toString(36).slice(2, 8)}`;
    let view = opts.defaultView === "register" ? "register" : "entry";
    let editingPk = null;
    let formData = buildDefaultData();
    let rows = [];
    let selectedIds = new Set();
    let lastCheckedIdx = null;
    let smartView = true;
    let sectionOpen = {};
    S.SECTIONS.forEach((sec) => { sectionOpen[sec.key] = Boolean(sec.defaultOpen); });
    const lookupCache = new Map();
    let activeDd = null;
    let lastImportErrors = [];
    let pendingExcelBase64 = "";
    let pendingExcelName = "";

    function buildDefaultData() {
      const d = {};
      for (const fld of S.FIELDS) {
        if (fld.type === "toggle") d[fld.key] = Boolean(fld.defaultValue);
        else if (fld.type === "file") d[fld.key] = null;
        else d[fld.key] = fld.defaultValue !== undefined ? fld.defaultValue : "";
      }
      return d;
    }

    function renderField(fld) {
      const hiddenCls = fld.showWhen && !formData[fld.showWhen] ? "is-hidden" : "";
      const spanCls = fld.span === 3 ? "span-3" : (fld.span === 2 ? "span-2" : "");
      const reqMark = fld.required ? `<span class="vm2-req">*</span>` : "";
      const fid = `${uid}_f_${esc(fld.key)}`;
      const fname = esc(fld.key);

      if (fld.type === "toggle") {
        const on = Boolean(formData[fld.key]);
        return `
          <div class="vm2-field ${spanCls}" data-fwrap="${fname}">
            <span class="vm2-static-lbl" id="${fid}_lbl">${esc(fld.label)}</span>
            <div class="vm2-toggle-card ${on ? "is-on" : ""}" data-tgl-card="${fname}">
              <span class="vm2-toggle-lbl" data-tgl-lbl="${fname}">${on ? "YES" : "NO"}</span>
              <button type="button" id="${fid}" class="vm2-switch" role="switch" aria-checked="${on ? "true" : "false"}" aria-labelledby="${fid}_lbl" data-tgl="${fname}"></button>
            </div>
          </div>`;
      }

      if (fld.type === "auto") {
        return `
          <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
            <label for="${fid}">${esc(fld.label)}</label>
            <input type="text" id="${fid}" name="${fname}" class="vm2-input" data-inp="${fname}" value="${esc(formData[fld.key] || "")}" readonly placeholder="AUTO">
            ${fld.hint ? `<span class="vm2-hint">${esc(fld.hint)}</span>` : ""}
          </div>`;
      }

      if (fld.type === "lookup") {
        return `
          <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
            <label for="${fid}">${esc(fld.label)}${reqMark}</label>
            <div class="vm2-lkp-wrap" data-lkp-wrap="${fname}" data-lkp-target="${esc(fld.lookup)}">
              <input type="text" id="${fid}" name="${fname}" class="vm2-input" data-lkp-inp="${fname}" value="${esc(formData[fld.key] || "")}" placeholder="Search ${esc(fld.label)}..." autocomplete="off">
              <div class="vm2-lkp-icons">
                <button type="button" class="vm2-lkp-ibtn" data-lkp-clr="${fname}" title="Clear selection">&times;</button>
                <button type="button" class="vm2-lkp-ibtn" data-lkp-open="${esc(fld.lookup)}" title="Open ${esc(fld.label)} Master">&#8599;</button>
              </div>
              <div class="vm2-lkp-menu" data-lkp-menu="${fname}" hidden></div>
            </div>
          </div>`;
      }

      if (fld.type === "select") {
        const optsHtml = (fld.options || []).map((o) =>
          `<option value="${esc(o)}" ${String(formData[fld.key]) === String(o) ? "selected" : ""}>${esc(o)}</option>`
        ).join("");
        return `
          <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
            <label for="${fid}">${esc(fld.label)}${reqMark}</label>
            <select id="${fid}" name="${fname}" class="vm2-select" data-inp="${fname}">
              <option value="">Select...</option>
              ${optsHtml}
            </select>
          </div>`;
      }

      if (fld.type === "textarea") {
        return `
          <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
            <label for="${fid}">${esc(fld.label)}${reqMark}</label>
            <textarea id="${fid}" name="${fname}" class="vm2-textarea" data-inp="${fname}" placeholder="${esc(fld.placeholder || "")}">${esc(formData[fld.key] || "")}</textarea>
          </div>`;
      }

      if (fld.type === "file") {
        const fv = formData[fld.key];
        const fName = fv && typeof fv === "object" ? fv.name : (fv || "");
        return `
          <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
            <label for="${fid}">${esc(fld.label)}</label>
            <div class="vm2-file-box">
              <input type="file" id="${fid}" name="${fname}" data-file="${fname}">
              <label for="${fid}" class="vm2-btn vm2-btn-sm" style="margin:0;">Attach</label>
              <span class="vm2-file-name" data-fname="${fname}">${esc(fName || "No file selected")}</span>
              ${fName ? `<button type="button" class="vm2-lkp-ibtn" data-fclr="${fname}" title="Remove file">&times;</button>` : ""}
            </div>
          </div>`;
      }

      const inputType = fld.type === "number" ? "number" : (fld.type === "date" ? "date" : "text");
      const step = fld.type === "number" ? 'step="any"' : "";
      return `
        <div class="vm2-field ${spanCls} ${hiddenCls}" data-fwrap="${fname}">
          <label for="${fid}">${esc(fld.label)}${reqMark}</label>
          <input type="${inputType}" ${step} id="${fid}" name="${fname}" class="vm2-input" data-inp="${fname}" value="${esc(formData[fld.key] ?? "")}" placeholder="${esc(fld.placeholder || "")}">
          ${fld.hint ? `<span class="vm2-hint">${esc(fld.hint)}</span>` : ""}
        </div>`;
    }

    host.innerHTML = `
      <section class="vm2-shell" id="${uid}_root" data-form-code="VHC-01">
        <header class="vm2-topbar">
          <div class="vm2-title-grp">
            <span class="vm2-code">VHC-01</span>
            <h2>Vehicle Master</h2>
            <span class="vm2-id-chip" id="${uid}_idChip">AUTO</span>
          </div>
          <div class="vm2-top-actions">
            <div class="vm2-tabs" role="tablist">
              <button type="button" class="vm2-tab ${view === "entry" ? "is-active" : ""}" data-view="entry" title="Entry Form (F4)">Entry Form</button>
              <button type="button" class="vm2-tab ${view === "register" ? "is-active" : ""}" data-view="register" title="Register (F5)">Register (<span id="${uid}_regCnt">0</span>)</button>
            </div>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_newBtn" title="New Vehicle (F2)">+ New</button>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_xlsBtn" title="Excel Templates, Upload &amp; Export (Alt+I / Alt+E)">Excel</button>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_printBtn" title="Print View">Print</button>
            ${opts.onClose ? `<button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </header>

        <div class="vm2-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerTxt"></span>
          <button type="button" class="vm2-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vm2-jumpbar" id="${uid}_jumpbar" ${view === "register" ? "hidden" : ""}>
          ${S.SECTIONS.map((sec) => `<button type="button" class="vm2-jchip ${sectionOpen[sec.key] ? "is-open" : ""}" data-jump="${esc(sec.key)}">${esc(sec.num)} ${esc(sec.title.split(" ")[0])}</button>`).join("")}
          <span class="vm2-jump-spacer"></span>
          <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-primary" id="${uid}_smartViewBtn" title="Toggle between Smart View (hides irrelevant empty fields) and All Fields">Smart View</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_expAllBtn">Expand All</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_colAllBtn">Collapse All</button>
        </div>

        <div class="vm2-body" id="${uid}_body">
          <!-- ENTRY VIEW -->
          <form id="${uid}_entryView" autocomplete="off" novalidate style="display:${view === "entry" ? "flex" : "none"};flex-direction:column;gap:10px;">
            ${S.SECTIONS.map((sec) => {
              const fields = S.BY_SECTION[sec.key] || [];
              const gateHtml = sec.gateField
                ? `<span class="vm2-sec-gate" data-stop-toggle="1">${esc(sec.gateLabel || "Enable")}
                    <button type="button" class="vm2-switch" role="switch" aria-checked="${formData[sec.gateField] ? "true" : "false"}" data-tgl="${esc(sec.gateField)}"></button>
                   </span>`
                : "";
              return `
                <section class="vm2-sec ${sectionOpen[sec.key] ? "is-open" : ""}" data-sec="${esc(sec.key)}">
                  <div class="vm2-sec-head" data-sec-toggle="${esc(sec.key)}">
                    <div class="vm2-sec-left">
                      <span class="vm2-sec-num">${esc(sec.num)}</span>
                      <div class="vm2-sec-title">
                        <strong>${esc(sec.title)}</strong>
                        <small>${esc(sec.subtitle)}</small>
                      </div>
                    </div>
                    <div class="vm2-sec-right">
                      ${gateHtml}
                      <span class="vm2-sec-badge">${fields.length} fields</span>
                      <span class="vm2-sec-caret">${sectionOpen[sec.key] ? "&#9650;" : "&#9660;"}</span>
                    </div>
                  </div>
                  <div class="vm2-sec-body">
                    <div class="vm2-grid">
                      ${fields.map(renderField).join("")}
                    </div>
                  </div>
                </section>`;
            }).join("")}
          </form>

          <!-- REGISTER VIEW -->
          <div id="${uid}_regView" style="display:${view === "register" ? "flex" : "none"};flex-direction:column;gap:10px;">
            <div class="vm2-kpi-strip">
              <div class="vm2-kpi"><small>Total Vehicles</small><strong id="${uid}_kTotal">0</strong></div>
              <div class="vm2-kpi is-green"><small>Active</small><strong id="${uid}_kActive">0</strong></div>
              <div class="vm2-kpi is-amber"><small>Draft</small><strong id="${uid}_kDraft">0</strong></div>
              <div class="vm2-kpi is-slate"><small>Inactive</small><strong id="${uid}_kInactive">0</strong></div>
            </div>

            <div class="vm2-reg-filters">
              <input type="search" class="vm2-input" id="${uid}_q" placeholder="Search ID, Reg No, Make, Category, Display Name..." style="flex:1 1 220px;">
              <select class="vm2-select" id="${uid}_fStatus" style="width:130px;">
                <option value="">All Status</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="DRAFT">DRAFT</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
              <button type="button" class="vm2-btn erp-refresh-circle-btn" id="${uid}_refreshBtn">Refresh</button>
              <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_expFiltBtn">Export Excel</button>
            </div>

            <div class="vm2-bulk" id="${uid}_bulkBar" hidden>
              <span id="${uid}_bulkCnt">0 selected</span>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-success" data-bulk="ACTIVE">Mark Active</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-bulk="INACTIVE">Mark Inactive</button>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-danger" data-bulk="DELETE">Delete Selected</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-bulk="CLEAR" style="margin-left:auto;">Clear Selection</button>
            </div>

            <div class="vm2-table-wrap">
              <table class="vm2-table">
                <thead>
                  <tr>
                    <th style="width:32px;"><input type="checkbox" id="${uid}_chkAll" aria-label="Select all"></th>
                    <th>Vehicle ID</th>
                    <th>Reg No</th>
                    <th>Display Name</th>
                    <th>Category</th>
                    <th>Make</th>
                    <th>Ownership</th>
                    <th>Branch</th>
                    <th>Status</th>
                    <th style="width:130px;">Actions</th>
                  </tr>
                </thead>
                <tbody id="${uid}_tbody">
                  <tr><td colspan="10" class="vm2-empty">Loading vehicles...</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <footer class="vm2-form-bar" id="${uid}_formBar" ${view === "register" ? "hidden" : ""}>
          <span class="vm2-hint" id="${uid}_metaHint">Fill required fields (*) and toggle optional sections as needed.</span>
          <div style="display:flex;gap:7px;flex-wrap:wrap;">
            <button type="button" class="vm2-btn" id="${uid}_clearBtn">Clear</button>
            <button type="button" class="vm2-btn" id="${uid}_saveDraftBtn">Save Draft</button>
            <button type="button" class="vm2-btn vm2-btn-success" id="${uid}_saveBtn" title="Save Vehicle (Ctrl+S)">Save Vehicle</button>
          </div>
        </footer>

        <!-- EXCEL MODAL -->
        <div class="vm2-modal-bg" id="${uid}_xlsModal" hidden>
          <div class="vm2-modal" role="dialog" aria-label="Vehicle Master Excel Tools">
            <div class="vm2-modal-head">
              <h3>Vehicle Master · Excel Import &amp; Export (.xlsx)</h3>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-dark" id="${uid}_xlsClose">&times; Close</button>
            </div>
            <div class="vm2-modal-body">
              <div>
                <strong>1. Download Templates &amp; Register Exports</strong>
                <p class="vm2-hint" style="margin:3px 0 8px;">Templates include real Lookup Sheets (&lt;MASTER&gt;_LOOKUP) and Excel Data Validation dropdown lists.</p>
                <div class="vm2-xls-row">
                  <button type="button" class="vm2-btn" data-dl-tpl="blank">Blank Template</button>
                  <button type="button" class="vm2-btn" data-dl-tpl="sample">Sample Template</button>
                  <button type="button" class="vm2-btn vm2-btn-primary" data-dl-exp="all">Export All</button>
                  <button type="button" class="vm2-btn" data-dl-exp="active">Export Active</button>
                  <button type="button" class="vm2-btn" data-dl-exp="inactive">Export Inactive</button>
                  <button type="button" class="vm2-btn" data-dl-exp="filtered">Export Filtered</button>
                </div>
              </div>
              <div>
                <strong>2. Upload Excel (Preview &amp; Commit)</strong>
                <div class="vm2-drop" id="${uid}_drop">
                  <input type="file" id="${uid}_xlsFile" accept=".xlsx" style="display:none;">
                  <strong id="${uid}_dropLbl">Drop .xlsx file here or click to choose</strong>
                  <div class="vm2-hint">Validates required fields, numbers, dates &amp; inactive master references before saving.</div>
                </div>
                <div class="vm2-xls-row" style="margin-top:8px;">
                  <select class="vm2-select" id="${uid}_conflictMode" style="width:180px;">
                    <option value="skip">Existing Reg No: Skip</option>
                    <option value="update">Existing Reg No: Update</option>
                  </select>
                  <button type="button" class="vm2-btn" id="${uid}_previewBtn" disabled>Preview</button>
                  <button type="button" class="vm2-btn vm2-btn-success" id="${uid}_commitBtn" disabled>Commit Import</button>
                  <button type="button" class="vm2-btn vm2-btn-danger" id="${uid}_errRptBtn" hidden>Download Error Report</button>
                </div>
                <div id="${uid}_impOut" style="margin-top:8px;"></div>
              </div>
              <div>
                <strong>3. Import History</strong>
                <div id="${uid}_impHist" class="vm2-hint" style="margin-top:4px;">Loading...</div>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    const root = document.getElementById(`${uid}_root`);
    const banner = document.getElementById(`${uid}_banner`);
    const bannerTxt = document.getElementById(`${uid}_bannerTxt`);
    const entryView = document.getElementById(`${uid}_entryView`);
    const regView = document.getElementById(`${uid}_regView`);
    const jumpbar = document.getElementById(`${uid}_jumpbar`);
    const formBar = document.getElementById(`${uid}_formBar`);
    const xlsModal = document.getElementById(`${uid}_xlsModal`);
    const tbody = document.getElementById(`${uid}_tbody`);
    const bulkBar = document.getElementById(`${uid}_bulkBar`);
    const chkAll = document.getElementById(`${uid}_chkAll`);

    function showMsg(msg, isErr = false) {
      if (!msg) { banner.hidden = true; return; }
      bannerTxt.textContent = msg;
      banner.classList.toggle("is-error", Boolean(isErr));
      banner.hidden = false;
    }

    function setSectionOpen(key, openFlag) {
      sectionOpen[key] = Boolean(openFlag);
      const secEl = root.querySelector(`[data-sec="${key}"]`);
      if (secEl) {
        secEl.classList.toggle("is-open", sectionOpen[key]);
        const c = secEl.querySelector(".vm2-sec-caret");
        if (c) c.innerHTML = sectionOpen[key] ? "&#9650;" : "&#9660;";
      }
      const jc = root.querySelector(`[data-jump="${key}"]`);
      if (jc) jc.classList.toggle("is-open", sectionOpen[key]);
    }

    function switchView(nextView) {
      view = nextView;
      root.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
      entryView.style.display = view === "entry" ? "flex" : "none";
      regView.style.display = view === "register" ? "flex" : "none";
      jumpbar.hidden = view !== "entry";
      formBar.hidden = view !== "entry";
      if (view === "register") loadRegister();
    }

    function isEmptyVal(v) {
      return v === null || v === undefined || String(v).trim() === "";
    }

    function syncConditionalFields() {
      const bodyTxt = `${formData.vehicle_body_type || ""} ${formData.loading_body_type || ""} ${formData.vehicle_category || ""} ${formData.vehicle_class || ""} ${formData.vehicle_type || ""}`.toLowerCase();
      const fuelTxt = String(formData.fuel_type || "").toLowerCase();
      const isTanker = /\b(tanker|liquid|bowser|bulker)\b/.test(bodyTxt);
      const isContainer = /\b(container|trailer|mxl|sxl|hq|flatbed)\b/.test(bodyTxt);
      const isEV = /\b(electric|ev|battery)\b/.test(fuelTxt);
      const isCompanyOwned = String(formData.owner_type || "Company") === "Company" && !formData.is_leased_or_hired;

      for (const fld of S.FIELDS) {
        const wrap = root.querySelector(`[data-fwrap="${fld.key}"]`);
        if (!wrap) continue;
        let hide = false;
        if (smartView) {
          if (fld.showWhen && !formData[fld.showWhen] && isEmptyVal(formData[fld.key])) {
            hide = true;
          } else if (fld.key === "compartment_count" && !isTanker && isEmptyVal(formData[fld.key])) {
            hide = true;
          } else if (fld.key === "container_capacity" && !isContainer && isEmptyVal(formData[fld.key])) {
            hide = true;
          } else if ((fld.key === "puc_cert_no" || fld.key === "puc_validity") && isEV && isEmptyVal(formData[fld.key])) {
            hide = true;
          } else if ((fld.key === "fleet_owner_ref" || fld.key === "vendor_ref") && isCompanyOwned && isEmptyVal(formData[fld.key])) {
            hide = true;
          }
        }
        wrap.classList.toggle("is-hidden", hide);
      }

      const smartBtn = document.getElementById(`${uid}_smartViewBtn`);
      if (smartBtn) {
        smartBtn.textContent = smartView ? "Smart View" : "All Fields";
        smartBtn.classList.toggle("vm2-btn-primary", smartView);
      }

      // Update Age, Payload & Cargo Volume helpers
      const ageEl = root.querySelector('[data-inp="vehicle_age"]');
      if (ageEl) ageEl.value = calcAge(formData.reg_date);
      const gvw = Number(formData.gvw_kg), unl = Number(formData.unladen_weight_kg);
      if (Number.isFinite(gvw) && gvw > 0 && Number.isFinite(unl) && unl >= 0 && formData.payload_capacity_kg === "") {
        const payEl = root.querySelector('[data-inp="payload_capacity_kg"]');
        if (payEl) payEl.value = String(Math.round((gvw - unl) * 100) / 100);
      }
      const lFt = Number(formData.body_length_ft), wFt = Number(formData.body_width_ft), hFt = Number(formData.body_height_ft);
      if (Number.isFinite(lFt) && lFt > 0 && Number.isFinite(wFt) && wFt > 0 && Number.isFinite(hFt) && hFt > 0 && isEmptyVal(formData.cargo_volume_cbm)) {
        const volEl = root.querySelector('[data-inp="cargo_volume_cbm"]');
        if (volEl) volEl.value = String(Math.round(lFt * wFt * hFt * 0.0283168 * 100) / 100);
      }
    }

    function hydrateFormUI() {
      document.getElementById(`${uid}_idChip`).textContent = formData.vehicle_id || "AUTO";
      document.getElementById(`${uid}_saveBtn`).textContent = editingPk ? "Update Vehicle" : "Save Vehicle";
      for (const fld of S.FIELDS) {
        if (fld.type === "toggle") {
          const on = Boolean(formData[fld.key]);
          root.querySelectorAll(`[data-tgl="${fld.key}"]`).forEach((sw) => sw.setAttribute("aria-checked", on ? "true" : "false"));
          const card = root.querySelector(`[data-tgl-card="${fld.key}"]`);
          if (card) card.classList.toggle("is-on", on);
          const lbl = root.querySelector(`[data-tgl-lbl="${fld.key}"]`);
          if (lbl) lbl.textContent = on ? "YES" : "NO";
        } else if (fld.type === "lookup") {
          const inp = root.querySelector(`[data-lkp-inp="${fld.key}"]`);
          if (inp) inp.value = formData[fld.key] || "";
        } else if (fld.type === "file") {
          const fn = root.querySelector(`[data-fname="${fld.key}"]`);
          const fv = formData[fld.key];
          if (fn) fn.textContent = fv?.name || (typeof fv === "string" ? fv : "") || "No file selected";
        } else {
          const inp = root.querySelector(`[data-inp="${fld.key}"]`);
          if (inp) inp.value = formData[fld.key] ?? "";
        }
      }
      syncConditionalFields();
      // Programmatic hydration does not emit input/change events; re-evaluate live values.
      Promise.resolve().then(() => requestAnimationFrame(() => window.erpMissingTracker?.rescan(root)));
    }

    function resetForm() {
      editingPk = null;
      formData = buildDefaultData();
      hydrateFormUI();
      showMsg("");
    }

    function closeAllDropdowns() {
      root.querySelectorAll(".vm2-lkp-menu").forEach((m) => { m.hidden = true; });
      activeDd = null;
    }

    async function fetchLookup(target, q = "") {
      const cacheKey = `${target}::${q}`;
      if (lookupCache.has(cacheKey)) return lookupCache.get(cacheKey);
      try {
        const res = await apiReq(`/api/std-masters/lookup/${encodeURIComponent(target)}?q=${encodeURIComponent(q)}&includeInactive=1`);
        const list = Array.isArray(res.records) ? res.records : [];
        lookupCache.set(cacheKey, list);
        return list;
      } catch {
        return [];
      }
    }

    async function openDropdown(fieldKey, qText = "") {
      const fld = S.BY_KEY[fieldKey];
      const menu = root.querySelector(`[data-lkp-menu="${fieldKey}"]`);
      if (!fld || !menu) return;
      closeAllDropdowns();
      activeDd = fieldKey;
      menu.innerHTML = `<div class="vm2-lkp-empty">Searching...</div>`;
      menu.hidden = false;

      const records = await fetchLookup(fld.lookup, qText);
      const qLower = qText.trim().toLowerCase();
      const filtered = qLower
        ? records.filter((r) => `${r.id} ${r.code} ${r.name}`.toLowerCase().includes(qLower))
        : records;

      const itemsHtml = filtered.slice(0, 60).map((r) => {
        const inactive = String(r.status || "ACTIVE").toUpperCase() === "INACTIVE";
        return `<button type="button" class="vm2-lkp-item" ${inactive ? "disabled" : ""} data-pick-key="${esc(fieldKey)}" data-pick-id="${esc(r.id)}" data-pick-code="${esc(r.code)}" data-pick-name="${esc(r.name)}">
          <span><span class="vm2-lkp-code">${esc(r.code || r.id)}</span>${esc(r.name)}</span>
          ${inactive ? `<span class="vm2-lkp-tag">INACTIVE</span>` : ""}
        </button>`;
      }).join("");

      const createHtml = typeof window.openQuickCreateMaster === "function"
        ? `<button type="button" class="vm2-lkp-create" data-qc-key="${esc(fieldKey)}" data-qc-target="${esc(fld.lookup)}" data-qc-text="${esc(qText)}">+ Create New ${esc(fld.label)}${qText ? ` ("${esc(qText)}")` : ""}</button>`
        : "";

      menu.innerHTML = (itemsHtml || `<div class="vm2-lkp-empty">No matching records found.</div>`) + createHtml;
    }

    async function saveVehicle(overrideStatus) {
      closeAllDropdowns();
      if (!String(formData.reg_no || "").trim()) {
        setSectionOpen("identification", true);
        showMsg("Vehicle Registration Number is required.", true);
        root.querySelector('[data-inp="reg_no"]')?.focus();
        return;
      }
      const status = overrideStatus || formData.record_status || "ACTIVE";
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const payload = { status, data: { ...formData, record_status: status } };
        const res = editingPk
          ? await apiReq(`/api/vehicle-master-v2/records/${editingPk}`, { method: "PUT", body: payload })
          : await apiReq(`/api/vehicle-master-v2/records`, { method: "POST", body: payload });
        const rec = res.record;
        if (rec) {
          editingPk = rec.vehicle_pk || editingPk;
          formData = Object.assign(buildDefaultData(), rec.data || {});
          hydrateFormUI();
        }
        showMsg(editingPk ? `Saved Vehicle ${rec?.vehicle_code || formData.vehicle_id} (${formData.reg_no}).` : "Vehicle saved.");
        loadRegister(true);
      } catch (err) {
        showMsg(err.message, true);
      } finally {
        btn.disabled = false;
      }
    }

    function syncBulkBar() {
      const n = selectedIds.size;
      bulkBar.hidden = n === 0;
      document.getElementById(`${uid}_bulkCnt`).textContent = `${n} selected`;
      chkAll.checked = rows.length > 0 && rows.every((r) => selectedIds.has(r.vehicle_pk));
    }

    function renderRegisterTable() {
      document.getElementById(`${uid}_regCnt`).textContent = String(rows.length);
      document.getElementById(`${uid}_kTotal`).textContent = String(rows.length);
      document.getElementById(`${uid}_kActive`).textContent = String(rows.filter((r) => r.status === "ACTIVE").length);
      document.getElementById(`${uid}_kDraft`).textContent = String(rows.filter((r) => r.status === "DRAFT").length);
      document.getElementById(`${uid}_kInactive`).textContent = String(rows.filter((r) => r.status === "INACTIVE").length);

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="10" class="vm2-empty">No vehicles saved yet. Click <strong>+ New</strong> (F2) to add your first Vehicle Master record.</td></tr>`;
        syncBulkBar();
        return;
      }
      tbody.innerHTML = rows.map((r, i) => {
        const comp = window.erpMissingTracker?.computeRecordCompleteness
          ? window.erpMissingTracker.computeRecordCompleteness(S.FIELDS, r)
          : null;
        const cAttr = comp ? `data-erp-filled="${comp.filled}" data-erp-total="${comp.total}" data-erp-req-missing="${comp.reqMissing}" data-erp-docs-filled="${comp.docsFilled || 0}" data-erp-docs-total="${comp.docsTotal || 0}"` : "";
        return `
        <tr ${cAttr}>
          <td><input type="checkbox" data-rchk="${r.vehicle_pk}" data-ridx="${i}" ${selectedIds.has(r.vehicle_pk) ? "checked" : ""}></td>
          <td class="vm2-mono"><strong>${esc(r.vehicle_code)}</strong></td>
          <td class="vm2-mono">${esc(r.reg_no)}</td>
          <td>${esc(r.display_name || "—")}</td>
          <td>${esc(r.category_name || "—")}</td>
          <td>${esc(r.make_name || "—")}</td>
          <td>${esc(r.ownership_name || "—")}</td>
          <td>${esc(r.branch_name || "—")}</td>
          <td><span class="vm2-pill st-${esc(String(r.status || "active").toLowerCase())}">${esc(r.status)}</span></td>
          <td style="white-space:nowrap;">
            <button type="button" class="vm2-btn vm2-btn-sm" data-edit="${r.vehicle_pk}">Edit</button>
            <button type="button" class="vm2-btn vm2-btn-sm" data-clone="${r.vehicle_pk}" title="Clone record">Clone</button>
            <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-danger" data-del="${r.vehicle_pk}">Del</button>
          </td>
        </tr>`;
      }).join("");
      syncBulkBar();
    }

    async function loadRegister(silent = false) {
      const q = document.getElementById(`${uid}_q`)?.value.trim() || "";
      const st = document.getElementById(`${uid}_fStatus`)?.value || "";
      const qs = new URLSearchParams();
      if (q) qs.set("q", q);
      if (st) qs.set("status", st);
      try {
        const res = await apiReq(`/api/vehicle-master-v2/records?${qs.toString()}`);
        rows = Array.isArray(res.rows) ? res.rows : [];
        selectedIds = new Set([...selectedIds].filter((id) => rows.some((r) => r.vehicle_pk === id)));
        renderRegisterTable();
        // Run after the async register payload has populated the row state.
        Promise.resolve().then(() => requestAnimationFrame(() => window.erpMissingTracker?.rescan(root)));
      } catch (err) {
        if (!silent) showMsg(err.message, true);
        tbody.innerHTML = `<tr><td colspan="10" class="vm2-empty">${esc(err.message)}</td></tr>`;
      }
    }

    async function openExcelModal() {
      xlsModal.hidden = false;
      const histEl = document.getElementById(`${uid}_impHist`);
      try {
        const res = await apiReq(`/api/vehicle-master-v2/import-history`);
        const hRows = Array.isArray(res.rows) ? res.rows : [];
        if (!hRows.length) { histEl.textContent = "No Excel imports yet."; return; }
        histEl.innerHTML = `<table class="vm2-table"><thead><tr><th>File</th><th>Mode</th><th>Rows</th><th>Added</th><th>Updated</th><th>Errors</th><th>By</th></tr></thead><tbody>` +
          hRows.slice(0, 10).map((h) => `<tr><td>${esc(h.file_name)}</td><td>${esc(h.import_mode)}</td><td>${h.total_rows}</td><td>${h.inserted_count}</td><td>${h.updated_count}</td><td>${h.error_count}</td><td>${esc(h.imported_by)}</td></tr>`).join("") +
          `</tbody></table>`;
      } catch { histEl.textContent = "History unavailable."; }
    }

    async function handleExcelFile(fileObj) {
      if (!fileObj) return;
      pendingExcelName = fileObj.name || "upload.xlsx";
      const reader = new FileReader();
      reader.onload = () => {
        pendingExcelBase64 = String(reader.result || "");
        document.getElementById(`${uid}_dropLbl`).textContent = `Selected: ${pendingExcelName}`;
        document.getElementById(`${uid}_previewBtn`).disabled = false;
        document.getElementById(`${uid}_commitBtn`).disabled = false;
      };
      reader.readAsDataURL(fileObj);
    }

    let importBusy = false;
    async function runImport(mode) {
      if (!pendingExcelBase64 || importBusy) return;
      importBusy = true;
      const out = document.getElementById(`${uid}_impOut`);
      const errBtn = document.getElementById(`${uid}_errRptBtn`);
      const previewBtn = document.getElementById(`${uid}_previewBtn`);
      const commitBtn = document.getElementById(`${uid}_commitBtn`);
      const prevPreviewLabel = previewBtn ? previewBtn.textContent : "Preview";
      const prevCommitLabel = commitBtn ? commitBtn.textContent : "Commit Import";
      const showErrorBanner = (msg) => {
        if (!out) return;
        out.innerHTML = `<div role="alert" style="margin-top:6px;padding:8px 10px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:6px;font-size:12px;font-weight:600;">${esc(msg)}</div>`;
      };

      if (previewBtn) previewBtn.disabled = true;
      if (commitBtn) commitBtn.disabled = true;
      if (mode === "commit" && commitBtn) commitBtn.textContent = "Committing...";
      if (mode === "preview" && previewBtn) previewBtn.textContent = "Previewing...";
      if (out) {
        out.innerHTML = `<span class="vm2-hint" data-vm2-processing="1">Processing ${esc(mode)}...</span>`;
      }

      const controller = new AbortController();
      const timeoutMs = mode === "commit" ? 120000 : 45000;
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      let completedOk = false;
      try {
        const res = await apiReq(`/api/vehicle-master-v2/excel/import`, {
          method: "POST",
          signal: controller.signal,
          body: {
            mode,
            conflictMode: document.getElementById(`${uid}_conflictMode`).value,
            fileName: pendingExcelName,
            fileBase64: pendingExcelBase64
          }
        });
        completedOk = true;
        lastImportErrors = Array.isArray(res.errors) ? res.errors : [];
        if (errBtn) errBtn.hidden = !lastImportErrors.length;
        if (mode === "preview") {
          out.innerHTML = `<div class="vm2-hint"><strong>Preview:</strong> ${res.totalRows} row(s), ${res.validCount} valid, ${res.errorCount} error(s).</div>` +
            (lastImportErrors.length ? `<ul style="font-size:11.5px;color:#991b1b;margin:4px 0 0;padding-left:18px;">${lastImportErrors.slice(0, 8).map((e) => `<li>Row ${e.row} · ${esc(e.field)}: ${esc(e.description)}</li>`).join("")}</ul>` : "");
        } else {
          out.innerHTML = `<div class="vm2-hint" style="color:#166534;padding:8px 10px;border:1px solid #bbf7d0;background:#f0fdf4;border-radius:6px;"><strong>Import done:</strong> ${res.inserted} added, ${res.updated} updated, ${res.skipped} skipped, ${res.errorCount} error(s).</div>`;
          await loadRegister(true);
          window.erpMissingTracker?.rescan(root);
          openExcelModal();
        }
      } catch (err) {
        if (err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")))) {
          showErrorBanner(
            mode === "commit"
              ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
              : "Preview request timed out after 45 seconds. Please retry or check server/database availability."
          );
        } else {
          showErrorBanner(err?.message || "Excel import failed. Please try again.");
        }
      } finally {
        clearTimeout(timeoutId);
        importBusy = false;
        if (previewBtn) {
          previewBtn.disabled = !pendingExcelBase64;
          previewBtn.textContent = prevPreviewLabel;
        }
        if (commitBtn) {
          commitBtn.disabled = !pendingExcelBase64;
          commitBtn.textContent = prevCommitLabel;
        }
        if (!completedOk && out && out.querySelector('[data-vm2-processing="1"]')) {
          out.innerHTML = "";
        }
      }
    }

    // Event Delegation
    root.addEventListener("click", async (ev) => {
      const tglBtn = ev.target.closest("[data-tgl]");
      if (tglBtn) {
        ev.stopPropagation();
        const k = tglBtn.dataset.tgl;
        formData[k] = !formData[k];
        tglBtn.setAttribute("aria-checked", formData[k] ? "true" : "false");
        const card = root.querySelector(`[data-tgl-card="${k}"]`);
        if (card) card.classList.toggle("is-on", formData[k]);
        const lbl = root.querySelector(`[data-tgl-lbl="${k}"]`);
        if (lbl) lbl.textContent = formData[k] ? "YES" : "NO";
        if (k === "has_attached_equipment" && formData[k]) setSectionOpen("accessories", true);
        syncConditionalFields();
        return;
      }

      if (ev.target.closest("[data-stop-toggle]")) return;

      const secToggle = ev.target.closest("[data-sec-toggle]");
      if (secToggle) { setSectionOpen(secToggle.dataset.secToggle, !sectionOpen[secToggle.dataset.secToggle]); return; }

      const jump = ev.target.closest("[data-jump]");
      if (jump) {
        const k = jump.dataset.jump;
        setSectionOpen(k, true);
        root.querySelector(`[data-sec="${k}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      const vBtn = ev.target.closest("[data-view]");
      if (vBtn) { switchView(vBtn.dataset.view); return; }

      const clrLkp = ev.target.closest("[data-lkp-clr]");
      if (clrLkp) {
        const k = clrLkp.dataset.lkpClr;
        formData[k] = ""; formData[`${k}_id`] = ""; formData[`${k}_code`] = "";
        const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
        if (inp) inp.value = "";
        closeAllDropdowns();
        syncConditionalFields();
        return;
      }

      const openLkp = ev.target.closest("[data-lkp-open]");
      if (openLkp) {
        const target = openLkp.dataset.lkpOpen;
        if (typeof window.openSupportingMasterTarget === "function") {
          window.openSupportingMasterTarget(target, { inSplit: false });
        }
        return;
      }

      const pick = ev.target.closest("[data-pick-key]");
      if (pick) {
        const k = pick.dataset.pickKey;
        formData[k] = pick.dataset.pickName;
        formData[`${k}_id`] = pick.dataset.pickId;
        formData[`${k}_code`] = pick.dataset.pickCode;
        const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
        if (inp) inp.value = pick.dataset.pickName;
        closeAllDropdowns();
        syncConditionalFields();
        return;
      }

      const qc = ev.target.closest("[data-qc-key]");
      if (qc) {
        const k = qc.dataset.qcKey;
        const target = qc.dataset.qcTarget;
        closeAllDropdowns();
        if (typeof window.openQuickCreateMaster === "function") {
          const created = await window.openQuickCreateMaster(target, { initialName: qc.dataset.qcText || "" });
          if (created) {
            lookupCache.clear();
            formData[k] = created.name || created.record_name || "";
            formData[`${k}_id`] = String(created.id || created.record_id || "");
            formData[`${k}_code`] = created.code || created.record_code || "";
            const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
            if (inp) inp.value = formData[k];
            syncConditionalFields();
          }
        }
        return;
      }

      const fclr = ev.target.closest("[data-fclr]");
      if (fclr) {
        const k = fclr.dataset.fclr;
        formData[k] = null;
        const fn = root.querySelector(`[data-fname="${k}"]`);
        if (fn) fn.textContent = "No file selected";
        return;
      }

      const editBtn = ev.target.closest("[data-edit]");
      if (editBtn) {
        const rec = rows.find((r) => r.vehicle_pk === Number(editBtn.dataset.edit));
        if (rec) {
          editingPk = rec.vehicle_pk;
          formData = Object.assign(buildDefaultData(), rec.data || {});
          hydrateFormUI();
          switchView("entry");
        }
        return;
      }

      const cloneBtn = ev.target.closest("[data-clone]");
      if (cloneBtn) {
        const rec = rows.find((r) => r.vehicle_pk === Number(cloneBtn.dataset.clone));
        if (rec) {
          editingPk = null;
          formData = Object.assign(buildDefaultData(), rec.data || {}, { vehicle_id: "", vehicle_code: "", reg_no: "" });
          hydrateFormUI();
          switchView("entry");
          showMsg("Cloned record — enter a new Registration Number and save.");
        }
        return;
      }

      const delBtn = ev.target.closest("[data-del]");
      if (delBtn) {
        const id = Number(delBtn.dataset.del);
        const ok = window.erpBulkSelect?.confirmDelete
          ? await window.erpBulkSelect.confirmDelete({ title: "Delete Vehicle", count: 1 })
          : true;
        if (!ok) return;
        try {
          await apiReq(`/api/vehicle-master-v2/records/${id}`, { method: "DELETE" });
          selectedIds.delete(id);
          showMsg("Vehicle deleted.");
          loadRegister(true);
        } catch (err) { showMsg(err.message, true); }
        return;
      }

      const bulkAct = ev.target.closest("[data-bulk]")?.dataset?.bulk;
      if (bulkAct) {
        if (bulkAct === "CLEAR") { selectedIds.clear(); renderRegisterTable(); return; }
        const ids = [...selectedIds];
        if (!ids.length) return;
        if (bulkAct === "DELETE") {
          const ok = window.erpBulkSelect?.confirmDelete
            ? await window.erpBulkSelect.confirmDelete({ title: "Delete Selected Vehicles", count: ids.length })
            : true;
          if (!ok) return;
          try {
            const res = await apiReq(`/api/vehicle-master-v2/bulk-delete`, { method: "POST", body: { ids } });
            selectedIds.clear();
            showMsg(`Deleted ${res.deleted || 0} vehicle(s).`);
            loadRegister(true);
          } catch (err) { showMsg(err.message, true); }
        } else {
          try {
            const res = await apiReq(`/api/vehicle-master-v2/bulk-status`, { method: "POST", body: { ids, status: bulkAct } });
            showMsg(`Updated ${res.updated || 0} vehicle(s) to ${bulkAct}.`);
            loadRegister(true);
          } catch (err) { showMsg(err.message, true); }
        }
        return;
      }

      const dlTpl = ev.target.closest("[data-dl-tpl]")?.dataset?.dlTpl;
      if (dlTpl) {
        try {
          const blob = await apiReq(`/api/vehicle-master-v2/excel/template?mode=${dlTpl}`, { blob: true });
          downloadBlob(blob, `VHC-01_Vehicle_Master_${dlTpl}_Template.xlsx`);
        } catch (err) { showMsg(err.message, true); }
        return;
      }

      const dlExp = ev.target.closest("[data-dl-exp]")?.dataset?.dlExp;
      if (dlExp) {
        const q = document.getElementById(`${uid}_q`)?.value.trim() || "";
        const st = document.getElementById(`${uid}_fStatus`)?.value || "";
        try {
          const blob = await apiReq(`/api/vehicle-master-v2/excel/export?scope=${dlExp}&q=${encodeURIComponent(q)}&status=${encodeURIComponent(st)}`, { blob: true });
          downloadBlob(blob, `VHC-01_Vehicles_${dlExp}.xlsx`);
        } catch (err) { showMsg(err.message, true); }
        return;
      }

      if (activeDd && !ev.target.closest(".vm2-lkp-wrap")) closeAllDropdowns();
    });

    root.addEventListener("input", (ev) => {
      const k = ev.target.dataset?.inp;
      if (k) {
        formData[k] = ev.target.value;
        if (
          k === "reg_date" ||
          k === "gvw_kg" ||
          k === "unladen_weight_kg" ||
          k === "body_length_ft" ||
          k === "body_width_ft" ||
          k === "body_height_ft" ||
          k === "vehicle_class" ||
          k === "owner_type"
        ) syncConditionalFields();
        return;
      }
      const lk = ev.target.dataset?.lkpInp;
      if (lk) {
        formData[lk] = ev.target.value;
        formData[`${lk}_id`] = "";
        formData[`${lk}_code`] = "";
        if (lk === "fuel_type" || lk === "vehicle_body_type" || lk === "loading_body_type" || lk === "vehicle_category" || lk === "vehicle_type") {
          syncConditionalFields();
        }
        openDropdown(lk, ev.target.value);
      }
    });

    root.addEventListener("focusin", (ev) => {
      const lk = ev.target.dataset?.lkpInp;
      if (lk) openDropdown(lk, ev.target.value);
    });

    root.addEventListener("change", (ev) => {
      const fk = ev.target.dataset?.file;
      if (fk && ev.target.files?.[0]) {
        const f = ev.target.files[0];
        formData[fk] = { name: f.name, size: f.size, type: f.type, uploaded_at: new Date().toISOString() };
        const fn = root.querySelector(`[data-fname="${fk}"]`);
        if (fn) fn.textContent = f.name;
        return;
      }
      if (ev.target === chkAll) {
        if (chkAll.checked) rows.forEach((r) => selectedIds.add(r.vehicle_pk));
        else selectedIds.clear();
        renderRegisterTable();
        return;
      }
      if (ev.target.dataset?.rchk) {
        const id = Number(ev.target.dataset.rchk);
        const idx = Number(ev.target.dataset.ridx);
        if (ev.shiftKey && lastCheckedIdx !== null) {
          const [a, b] = [Math.min(lastCheckedIdx, idx), Math.max(lastCheckedIdx, idx)];
          for (let i = a; i <= b; i++) if (rows[i]) selectedIds.add(rows[i].vehicle_pk);
        } else if (ev.target.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        lastCheckedIdx = idx;
        syncBulkBar();
        return;
      }
      if (ev.target.id === `${uid}_fStatus`) loadRegister();
      const selK = ev.target.dataset?.inp;
      if (selK === "vehicle_class" || selK === "owner_type") {
        formData[selK] = ev.target.value;
        syncConditionalFields();
      }
    });

    // Direct buttons
    document.getElementById(`${uid}_bannerX`).onclick = () => { banner.hidden = true; };
    document.getElementById(`${uid}_newBtn`).onclick = () => { resetForm(); switchView("entry"); };
    document.getElementById(`${uid}_clearBtn`).onclick = () => resetForm();
    document.getElementById(`${uid}_saveBtn`).onclick = () => saveVehicle();
    document.getElementById(`${uid}_saveDraftBtn`).onclick = () => saveVehicle("DRAFT");
    document.getElementById(`${uid}_xlsBtn`).onclick = () => openExcelModal();
    document.getElementById(`${uid}_xlsClose`).onclick = () => { xlsModal.hidden = true; };
    document.getElementById(`${uid}_printBtn`).onclick = () => window.print();
    document.getElementById(`${uid}_refreshBtn`).onclick = () => window.runWithButtonRefresh(document.getElementById(`${uid}_refreshBtn`), loadRegister);
    document.getElementById(`${uid}_smartViewBtn`).onclick = () => { smartView = !smartView; syncConditionalFields(); };
    document.getElementById(`${uid}_expAllBtn`).onclick = () => S.SECTIONS.forEach((s) => setSectionOpen(s.key, true));
    document.getElementById(`${uid}_colAllBtn`).onclick = () => S.SECTIONS.forEach((s) => setSectionOpen(s.key, false));
    document.getElementById(`${uid}_expFiltBtn`).onclick = async () => {
      const q = document.getElementById(`${uid}_q`).value.trim();
      const st = document.getElementById(`${uid}_fStatus`).value;
      try {
        const blob = await apiReq(`/api/vehicle-master-v2/excel/export?scope=filtered&q=${encodeURIComponent(q)}&status=${encodeURIComponent(st)}`, { blob: true });
        downloadBlob(blob, `VHC-01_Vehicles_filtered.xlsx`);
      } catch (err) { showMsg(err.message, true); }
    };
    const closeBtn = document.getElementById(`${uid}_closeBtn`);
    if (closeBtn) closeBtn.onclick = () => opts.onClose?.();

    let qTimer;
    document.getElementById(`${uid}_q`).addEventListener("input", () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadRegister(), 220); });

    // Excel Drag & Drop
    const drop = document.getElementById(`${uid}_drop`);
    const fileInp = document.getElementById(`${uid}_xlsFile`);
    drop.onclick = () => fileInp.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("is-over"); };
    drop.ondragleave = () => drop.classList.remove("is-over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("is-over"); handleExcelFile(e.dataTransfer?.files?.[0]); };
    fileInp.onchange = () => handleExcelFile(fileInp.files?.[0]);
    document.getElementById(`${uid}_previewBtn`).onclick = () => runImport("preview");
    document.getElementById(`${uid}_commitBtn`).onclick = () => runImport("commit");
    document.getElementById(`${uid}_errRptBtn`).onclick = async () => {
      try {
        const blob = await apiReq(`/api/vehicle-master-v2/excel/error-report`, { method: "POST", body: { errors: lastImportErrors }, blob: true });
        downloadBlob(blob, `VHC-01_Import_Errors.xlsx`);
      } catch (err) { showMsg(err.message, true); }
    };

    window.addEventListener("erp:master-updated", () => lookupCache.clear());

    if (window.erpShortcuts?.register) {
      window.erpShortcuts.register("VHC-01", root, {
        showStrip: true,
        closeDropdown: () => { if (!activeDd) return false; closeAllDropdowns(); return true; },
        closeModal: () => { if (xlsModal.hidden) return false; xlsModal.hidden = true; return true; },
        onEscape: () => { if (view === "entry") { switchView("register"); return true; } return false; },
        items: [
          { combo: "F4", label: "Entry", run: () => switchView("entry") },
          { combo: "F5", label: "Register", run: () => { switchView("register"); loadRegister(); } },
          { combo: "F2", label: "New", run: () => { resetForm(); switchView("entry"); } },
          { combo: "Ctrl+S", label: "Save", when: () => view === "entry", run: () => saveVehicle() },
          { combo: "Alt+I", label: "Excel", run: () => openExcelModal() },
          { combo: "Alt+E", label: "Export", run: () => document.getElementById(`${uid}_expFiltBtn`).click() }
        ]
      });
    }

    syncConditionalFields();
    loadRegister(true);
  }

  window.erpVehicleMasterV2 = { open, render };
})();
