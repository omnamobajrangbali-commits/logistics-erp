/* RAJA ERP — VHC-01 Vehicle Master (45-Field · 6-Section Workspace + Doc Register + Completion Tracker + 7-Sheet Excel Center)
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
    const timeoutMs = opts.timeoutMs || (isGet ? 45000 : 60000);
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
        if (attempt < maxAttempts) { await new Promise((r) => setTimeout(r, 800)); continue; }
        if (err?.name === "AbortError") throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
        throw err;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
      if (isGet && [502, 503, 504].includes(res.status) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      if (opts.blob) {
        if (!res.ok) {
          let txt = `Download failed (${res.status})`;
          try { const j = await res.json(); if (j?.error) txt = j.error; } catch {}
          throw new Error(txt);
        }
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
    let readOnlyMode = false;
    let editingPk = null;
    let activeCompanyName = "";
    let canDelete = true;
    let formData = buildDefaultData();
    let currentDocs = [];
    let showDocHistory = false;
    let renewingDoc = null;
    let pendingDocFile = null;
    let rows = [];
    let selectedIds = new Set();
    let lastCheckedIdx = null;
    let sortBy = "updated_at";
    let sortDir = "desc";
    let activeTab = S.SECTIONS[0]?.key || "identification";
    let showAdvancedMeta = false;
    const lookupCache = new Map();
    const multiOptionsCache = new Map();
    let activeDd = null;
    let activeMsel = null;

    // Excel Center state
    let pendingExcelBase64 = "";
    let pendingExcelName = "";
    let previewRows = [];
    let selectedPreviewRows = new Set();
    let lastImportErrors = [];
    let lastImportCounts = { valid: 0, invalid: 0, warnings: 0, duplicates: 0, autoPopulated: 0, imported: 0 };
    let importBusy = false;

    function buildDefaultData() {
      const d = { _auto_populated: {} };
      for (const fld of S.FIELDS) {
        if (fld.type === "multiselect" || fld.type === "equipment") d[fld.key] = [];
        else if (fld.type === "documents") continue;
        else d[fld.key] = fld.defaultValue !== undefined ? fld.defaultValue : "";
      }
      if (activeCompanyName) d.company_name = activeCompanyName;
      return d;
    }

    function renderMultiField(fld) {
      const selected = S.parseMultiList(formData[fld.key]);
      const fid = `${uid}_ms_${esc(fld.key)}`;
      const tagsHtml = selected.map((val) =>
        `<span class="vm2-tag" data-ms-tag="${esc(fld.key)}">${esc(val)}${!readOnlyMode ? `<button type="button" class="vm2-tag-x" data-ms-rem="${esc(fld.key)}" data-ms-val="${esc(val)}" title="Remove ${esc(val)}" aria-label="Remove ${esc(val)}">&times;</button>` : ""}</span>`
      ).join("");
      return `
        <div class="vm2-msel ${readOnlyMode ? "is-disabled" : ""}" data-msel-wrap="${esc(fld.key)}" data-msel-target="${esc(fld.lookup || "")}">
          <div class="vm2-msel-box" data-msel-box="${esc(fld.key)}">
            ${tagsHtml}
            ${!readOnlyMode ? `<input type="text" id="${fid}" class="vm2-msel-inp" data-msel-inp="${esc(fld.key)}" placeholder="${selected.length ? "Add more..." : `Search ${esc(fld.label)}...`}" autocomplete="off">` : ""}
            ${!readOnlyMode ? `<button type="button" class="vm2-msel-arrow" data-msel-toggle="${esc(fld.key)}" title="Browse ${esc(fld.masterCode || fld.label)}">&#9662;</button>` : ""}
          </div>
          <div class="vm2-lkp-menu" data-msel-menu="${esc(fld.key)}" hidden></div>
        </div>`;
    }

    function renderEquipmentField() {
      const list = Array.isArray(formData.vehicle_equipment) ? formData.vehicle_equipment : [];
      const rowsHtml = list.length
        ? list.map((eq, idx) => `
          <tr>
            <td><strong>${esc(eq.name)}</strong></td>
            <td class="vm2-mono">${esc(eq.serial_no || "—")}</td>
            <td>${esc(eq.capability || "—")}</td>
            <td class="vm2-mono">${esc(eq.validity || "—")}</td>
            <td>${esc(eq.remarks || "—")}</td>
            <td>${!readOnlyMode ? `<button type="button" class="vm2-btn vm2-btn-sm vm2-btn-danger" data-eq-del="${idx}">Remove</button>` : ""}</td>
          </tr>`).join("")
        : `<tr><td colspan="6" class="vm2-empty" style="padding:10px;">No fitted equipment recorded for this vehicle yet.</td></tr>`;

      return `
        <div class="vm2-subpanel" id="${uid}_eqPanel">
          <div class="vm2-subpanel-head">
            <strong>Fitted Equipment &amp; Accessories (${list.length})</strong>
            <span class="vm2-hint">Add actual fitted items only · FASTag account info stays in <code>FTA-01</code></span>
          </div>
          ${!readOnlyMode ? `
          <div class="vm2-eq-add">
            <input type="text" class="vm2-input" id="${uid}_eqName" list="${uid}_eqList" placeholder="Search or type fitted equipment...">
            <datalist id="${uid}_eqList">
              ${(S.EQUIPMENT_PRESETS || []).filter((p) => !/fastag/i.test(p)).map((p) => `<option value="${esc(p)}"></option>`).join("")}
            </datalist>
            <input type="text" class="vm2-input" id="${uid}_eqSerial" placeholder="Serial / Device No.">
            <input type="text" class="vm2-input" id="${uid}_eqCap" placeholder="Specification / Capability">
            <input type="date" class="vm2-input" id="${uid}_eqVal" title="Calibration / Validity Date">
            <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_eqAddBtn">+ Add</button>
          </div>` : ""}
          <div class="vm2-table-wrap">
            <table class="vm2-table">
              <thead><tr><th>Equipment</th><th>Serial</th><th>Specification</th><th>Validity</th><th>Remarks</th><th style="width:76px;">Action</th></tr></thead>
              <tbody id="${uid}_eqTbody">${rowsHtml}</tbody>
            </table>
          </div>
        </div>`;
    }

    function renderDocumentsPanel() {
      const todayIso = new Date().toISOString().slice(0, 10);
      const soonIso = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      const visibleDocs = showDocHistory ? currentDocs : currentDocs.filter((d) => d.is_latest !== false);
      const comp = S.evaluateCompletion(formData, { documents: currentDocs });
      const dr = comp.documentReadiness;

      const bodyHtml = !editingPk
        ? `<div class="vm2-hint" style="padding:8px 10px;background:#fffbeb;border:1px solid #fcd34d;border-radius:3px;color:#92400e;">Save the Vehicle first (even as <strong>DRAFT</strong>) to upload documents with version history, verification, and expiry alerts.</div>`
        : `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="vm2-pill ${dr.pct === 100 ? "elig-eligible" : (dr.expired.length ? "elig-blocked" : "elig-warning")}">Doc Readiness: ${dr.ready}/${dr.required} (${dr.pct}%)</span>
            ${dr.missing.length ? `<span class="vm2-pill elig-blocked">Missing: ${esc(dr.missing.join(", "))}</span>` : ""}
            ${dr.expired.length ? `<span class="vm2-pill elig-blocked">Expired: ${esc(dr.expired.join(", "))}</span>` : ""}
            ${dr.expiringSoon.length ? `<span class="vm2-pill elig-warning">Expiring &lt;30d: ${esc(dr.expiringSoon.join(", "))}</span>` : ""}
            <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_docHistToggle" style="margin-left:auto;">${showDocHistory ? "Show Latest Only" : `Show All Versions (${currentDocs.length})`}</button>
          </div>
          ${!readOnlyMode ? `
          <div class="vm2-doc-form" id="${uid}_docForm">
            <div><label style="font-size:10px;font-weight:700;">Document Type *</label>
              <select class="vm2-select" id="${uid}_dType">
                ${S.REQUIRED_DOC_TYPES.map((t) => `<option value="${esc(t.code)}">${esc(t.name)}</option>`).join("")}
                <option value="OTHER">Other Vehicle Document</option>
              </select>
            </div>
            <div><label style="font-size:10px;font-weight:700;">Document Number</label><input type="text" class="vm2-input" id="${uid}_dNum" placeholder="Policy / Cert No."></div>
            <div><label style="font-size:10px;font-weight:700;">Issuing Authority</label><input type="text" class="vm2-input" id="${uid}_dAuth" placeholder="RTO / Insurer"></div>
            <div><label style="font-size:10px;font-weight:700;">Issue Date</label><input type="date" class="vm2-input" id="${uid}_dIssue"></div>
            <div><label style="font-size:10px;font-weight:700;">Expiry Date</label><input type="date" class="vm2-input" id="${uid}_dExpiry"></div>
            <div><label style="font-size:10px;font-weight:700;">Attachment (max 3 MB)</label><input type="file" class="vm2-input" id="${uid}_dFile" style="padding-top:4px;font-size:11px;"></div>
            <div><label style="font-size:10px;font-weight:700;">Remarks</label><input type="text" class="vm2-input" id="${uid}_dRem" placeholder="Notes..."></div>
            <div style="display:flex;align-items:end;gap:6px;">
              <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_dSaveBtn">${renewingDoc ? `Save Renewal v${renewingDoc.version_no + 1}` : "Upload Document"}</button>
              ${renewingDoc ? `<button type="button" class="vm2-btn" id="${uid}_dCancelRenew">Cancel</button>` : ""}
            </div>
          </div>` : ""}
          <div class="vm2-table-wrap">
            <table class="vm2-table">
              <thead><tr><th>Type</th><th>Ver</th><th>Number</th><th>Authority</th><th>Issue</th><th>Expiry</th><th>Status</th><th>File</th><th>Actions</th></tr></thead>
              <tbody>
                ${visibleDocs.length ? visibleDocs.map((d) => {
                  const exp = d.expiry_date || "";
                  const isExp = exp && exp < todayIso;
                  const isSoon = exp && !isExp && exp <= soonIso;
                  return `<tr style="${d.is_latest === false ? "opacity:0.65;background:#f8fafc;" : ""}">
                    <td><strong>${esc(d.doc_type_name)}</strong>${d.is_latest === false ? ' <span class="vm2-pill st-retired">OLD</span>' : ""}</td>
                    <td class="vm2-mono">v${d.version_no}</td>
                    <td class="vm2-mono">${esc(d.doc_number || "—")}</td>
                    <td>${esc(d.issuing_authority || "—")}</td>
                    <td class="vm2-mono">${esc(d.issue_date || "—")}</td>
                    <td class="vm2-mono">${esc(exp || "—")} ${isExp ? '<span class="vm2-pill elig-blocked">EXPIRED</span>' : (isSoon ? '<span class="vm2-pill elig-warning">SOON</span>' : "")}</td>
                    <td><span class="vm2-pill ${d.verification_status === "VERIFIED" ? "elig-eligible" : (d.verification_status === "REJECTED" ? "elig-blocked" : "st-draft")}">${esc(d.verification_status)}</span>${d.verified_by ? `<div class="vm2-hint">${esc(d.verified_by)}</div>` : ""}</td>
                    <td>${d.has_file ? `<span class="vm2-hint">${esc(d.file_name)}</span>` : "—"}</td>
                    <td style="white-space:nowrap;">
                      ${d.has_file ? `<button type="button" class="vm2-btn vm2-btn-sm" data-doc-view="${d.doc_id}">View</button> <button type="button" class="vm2-btn vm2-btn-sm" data-doc-dl="${d.doc_id}">DL</button>` : ""}
                      ${!readOnlyMode && d.is_latest !== false ? `<button type="button" class="vm2-btn vm2-btn-sm" data-doc-renew="${d.doc_id}">Renew</button> <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-success" data-doc-verify="${d.doc_id}">Verify</button>` : ""}
                    </td>
                  </tr>`;
                }).join("") : `<tr><td colspan="9" class="vm2-empty" style="padding:12px;">No documents uploaded for this vehicle yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        `;

      return `
        <div class="vm2-subpanel" id="${uid}_docPanel">
          <div class="vm2-subpanel-head">
            <strong>Document Attachment Register</strong>
            <span class="vm2-hint">Multiple documents per vehicle · Version history preserved · Alerts separate from basic completion</span>
          </div>
          ${bodyHtml}
        </div>`;
    }

    function getOwnerMeta(data) {
      const flags = S.getVehicleFlags(data);
      if (flags.isLeased) {
        return { label: "Lessor / Registered Owner (PRT-01)", hint: "Required for leased vehicles — select Lessor party" };
      }
      if (flags.isHiredOrLeased) {
        return { label: "Transporter / Fleet Owner (PRT-01)", hint: "Required for hired / attached vehicles — select Owner party" };
      }
      return { label: "Registered Owner (Company — Auto)", hint: "Optional for owned vehicles — defaults to active company" };
    }

    function renderMetaPanel() {
      const items = [
        { k: "Vehicle ID", v: formData.vehicle_id || "AUTO" },
        { k: "Vehicle Code", v: formData.vehicle_code || "AUTO" },
        { k: "Company", v: formData.company_name || activeCompanyName || "—" },
        { k: "Created By", v: formData.created_by_label || "—" },
        { k: "Created At", v: formData.created_at_label || "—" },
        { k: "Modified By", v: formData.modified_by_label || "—" },
        { k: "Modified At", v: formData.modified_at_label || "—" }
      ];
      return items.map((x) => `<div class="vm2-meta-item"><small>${esc(x.k)}</small><strong title="${esc(x.v)}">${esc(x.v)}</strong></div>`).join("");
    }

    function renderLinkedSummaryPanel() {
      // Show ONLY linked modules that actually have real non-empty saved data (no empty placeholder cards!)
      const activeCards = S.LINKED_SUMMARY_MODULES.map((m) => {
        const vals = m.fields
          .map((fk) => {
            const v = formData[fk];
            if (v === undefined || v === null || String(v).trim() === "") return null;
            return `${fk.replace(/_/g, " ")}: ${v}`;
          })
          .filter(Boolean);
        if (!vals.length) return "";
        return `
          <div class="vm2-linked-card">
            <strong><span>${esc(m.label)}</span><span class="vm2-linked-tcode">${esc(m.tcode)}</span></strong>
            <small>${vals.map((x) => esc(x)).join("<br>")}</small>
          </div>`;
      }).filter(Boolean);
      if (!activeCards.length) return "";
      return `
        <div class="vm2-subpanel" style="margin-top:8px;">
          <div class="vm2-subpanel-head">
            <strong>Related Records (Read-Only)</strong>
            <span class="vm2-hint">Live linked summaries from connected modules</span>
          </div>
          <div class="vm2-linked-grid">${activeCards.join("")}</div>
        </div>`;
    }

    function renderField(fld) {
      // Hide system auto/audit fields from normal entry form; displayed inside read-only Info / Meta panel
      if (fld.meta || fld.system || fld.type === "auto") return "";
      if (fld.type === "documents") {
        return `<div class="vm2-field span-3" data-fwrap="${esc(fld.key)}">${renderDocumentsPanel()}</div>`;
      }
      if (fld.type === "equipment") {
        return `<div class="vm2-field span-3" data-fwrap="${esc(fld.key)}">${renderEquipmentField()}</div>`;
      }

      const spanCls = fld.span === 3 ? "span-3" : (fld.span === 2 ? "span-2" : "");
      const isReqNow = S.isFieldConditionallyRequired(fld, formData);
      const reqMark = `<span class="vm2-req" data-freq="${esc(fld.key)}" ${isReqNow ? "" : "hidden"}>*</span>`;
      const ownerMeta = fld.key === "owner_id_ref" ? getOwnerMeta(formData) : null;
      const lblText = ownerMeta ? ownerMeta.label : fld.label;
      const hintText = ownerMeta ? ownerMeta.hint : (fld.hint || "");
      const fid = `${uid}_f_${esc(fld.key)}`;
      const fname = esc(fld.key);
      const dis = readOnlyMode ? "disabled" : "";

      let controlHtml = "";
      if (fld.type === "lookup") {
        controlHtml = `
          <div class="vm2-lkp-wrap" data-lkp-wrap="${fname}" data-lkp-target="${esc(fld.lookup)}">
            <input type="text" id="${fid}" name="${fname}" class="vm2-input" data-lkp-inp="${fname}" value="${esc(formData[fld.key] || "")}" placeholder="Search ${esc(lblText)}..." autocomplete="off" ${dis}>
            <div class="vm2-lkp-icons">
              ${!readOnlyMode ? `<button type="button" class="vm2-lkp-ibtn" data-lkp-clr="${fname}" title="Clear">&times;</button>` : ""}
              <button type="button" class="vm2-lkp-ibtn" data-lkp-open="${esc(fld.lookup)}" title="Open ${esc(fld.label)} Master (${esc(fld.masterCode || fld.lookup)})">&#8599;</button>
            </div>
            <div class="vm2-lkp-menu" data-lkp-menu="${fname}" hidden></div>
          </div>`;
      } else if (fld.type === "multiselect") {
        controlHtml = renderMultiField(fld);
      } else if (fld.type === "select") {
        const optsHtml = (fld.options || []).map((o) =>
          `<option value="${esc(o)}" ${String(formData[fld.key]) === String(o) ? "selected" : ""}>${esc(o)}</option>`
        ).join("");
        controlHtml = `<select id="${fid}" name="${fname}" class="vm2-select" data-inp="${fname}" ${dis}><option value="">Select...</option>${optsHtml}</select>`;
      } else if (fld.type === "textarea") {
        controlHtml = `<textarea id="${fid}" name="${fname}" class="vm2-textarea" data-inp="${fname}" placeholder="${esc(fld.placeholder || "")}" ${dis}>${esc(formData[fld.key] || "")}</textarea>`;
      } else {
        const inputType = fld.type === "number" ? "number" : (fld.type === "date" ? "date" : (fld.type === "month" ? "month" : "text"));
        const step = fld.type === "number" ? 'step="any"' : "";
        controlHtml = `<input type="${inputType}" ${step} id="${fid}" name="${fname}" class="vm2-input" data-inp="${fname}" value="${esc(formData[fld.key] ?? "")}" placeholder="${esc(fld.placeholder || "")}" ${dis}>`;
      }

      return `
        <div class="vm2-field ${spanCls}" data-fwrap="${fname}">
          <label for="${fid}">
            <span class="vm2-lbl-txt" data-flbl="${fname}">${esc(lblText)}</span>${reqMark}
            <span class="vm2-fdot d-grey" data-fdot="${fname}" title="Checking..."></span>
          </label>
          ${controlHtml}
          <span class="vm2-field-err" data-ferr="${fname}" hidden></span>
          ${hintText ? `<span class="vm2-hint" data-fhint="${fname}">${esc(hintText)}</span>` : ""}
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
              <button type="button" class="vm2-tab ${view === "entry" ? "is-active" : ""}" data-view="entry">Entry Form</button>
              <button type="button" class="vm2-tab ${view === "register" ? "is-active" : ""}" data-view="register">Register (<span id="${uid}_regCnt">0</span>)</button>
            </div>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_newBtn">+ New Entry</button>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_auditBtn" hidden>Audit</button>
            <button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_printBtn">Print</button>
            ${opts.onClose ? `<button type="button" class="vm2-btn vm2-btn-dark" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </header>

        <div class="vm2-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerTxt"></span>
          <button type="button" class="vm2-banner-x" id="${uid}_bannerX">&times;</button>
        </div>

        <!-- COMPACT ACTION TOOLBAR -->
        <div class="vm2-toolbar" id="${uid}_toolbar" ${view === "register" ? "hidden" : ""}>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_xlsBtn">Excel Upload</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_tbTplBtn">Template Download</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_tbExpBtn">Register Export</button>
          <span class="vm2-toolbar-sep"></span>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_tbValidateBtn">Validate</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_tbAutoPopBtn">Auto-Populate</button>
          <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_tbMissBtn">Missing Fields</button>
          <span class="vm2-toolbar-spacer"></span>
          <span class="vm2-layout-slot" id="${uid}_layoutSlot"></span>
          <span class="vm2-toolbar-sep"></span>
          <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-meta" id="${uid}_metaToggleBtn">Info / Meta</button>
        </div>

        <!-- HIDDEN READ-ONLY SYSTEM METADATA & AUDIT PANEL -->
        <div class="vm2-meta-panel" id="${uid}_metaPanel" hidden>${renderMetaPanel()}</div>

        <!-- LIVE COMPLETION TRACKER STRIP -->
        <div class="vm2-comp-strip" id="${uid}_compStrip" ${view === "register" ? "hidden" : ""}></div>

        <!-- 6 COMPACT SECTION TABS (one active panel visible at a time) -->
        <nav class="vm2-sec-tabs" id="${uid}_secTabs" role="tablist" aria-label="Vehicle Master Sections" ${view === "register" ? "hidden" : ""}>
          ${S.SECTIONS.map((sec) => `
            <button type="button" role="tab" aria-selected="${activeTab === sec.key ? "true" : "false"}" class="vm2-sec-tab ${activeTab === sec.key ? "is-active" : ""}" data-tab="${esc(sec.key)}">
              <span>${esc(sec.title)}</span>
              <span class="vm2-tab-badge" data-tab-badge="${esc(sec.key)}">—</span>
            </button>`).join("")}
        </nav>

        <div class="vm2-body" id="${uid}_body">
          <!-- ENTRY VIEW (strict single active tab panel) -->
          <form id="${uid}_entryView" autocomplete="off" novalidate style="display:${view === "entry" ? "flex" : "none"};flex-direction:column;gap:8px;">
            ${S.SECTIONS.map((sec) => {
              const fields = S.BY_SECTION[sec.key] || [];
              return `
                <section class="vm2-tabpanel ${activeTab === sec.key ? "is-active" : ""}" role="tabpanel" data-tabpanel="${esc(sec.key)}">
                  <div class="vm2-tabpanel-head">
                    <strong>${esc(sec.num)}. ${esc(sec.title)}</strong>
                    <small>${esc(sec.subtitle)}</small>
                  </div>
                  <div class="vm2-grid">
                    ${fields.map(renderField).join("")}
                  </div>
                </section>`;
            }).join("")}
            <div class="vm2-related-panel" id="${uid}_linkedWrap">${renderLinkedSummaryPanel()}</div>
          </form>

          <!-- REGISTER VIEW -->
          <div id="${uid}_regView" style="display:${view === "register" ? "flex" : "none"};flex-direction:column;gap:10px;">
            <div class="vm2-kpi-strip" style="grid-template-columns:repeat(5,minmax(0,1fr));">
              <div class="vm2-kpi"><small>Total Vehicles</small><strong id="${uid}_kTotal">0</strong></div>
              <div class="vm2-kpi is-green"><small>Active</small><strong id="${uid}_kActive">0</strong></div>
              <div class="vm2-kpi is-amber"><small>Draft</small><strong id="${uid}_kDraft">0</strong></div>
              <div class="vm2-kpi is-slate"><small>Inactive / Retired</small><strong id="${uid}_kInactive">0</strong></div>
              <div class="vm2-kpi" style="border-left-color:#dc2626;"><small>Doc Alerts (Exp / Soon)</small><strong id="${uid}_kDocAlerts">0 / 0</strong></div>
            </div>

            <div class="vm2-reg-filters">
              <input type="search" class="vm2-input" id="${uid}_q" placeholder="Search ID, Reg No, Make, Category, Branch..." style="flex:1 1 220px;">
              <select class="vm2-select" id="${uid}_fStatus" style="width:140px;">
                <option value="">All Status</option>
                ${S.STATUS_OPTIONS.map((s) => `<option value="${s}">${s}</option>`).join("")}
              </select>
              <input type="text" class="vm2-input" id="${uid}_fCategory" placeholder="Filter Category..." style="width:150px;">
              <input type="text" class="vm2-input" id="${uid}_fOwnership" placeholder="Filter Ownership..." style="width:150px;">
              <button type="button" class="vm2-btn" id="${uid}_refreshBtn">Refresh</button>
              <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_dlAllBtn">Download All</button>
              <button type="button" class="vm2-btn" id="${uid}_dlIncBtn">Download Incomplete</button>
            </div>

            <div class="vm2-bulk" id="${uid}_bulkBar">
              <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_selAllBtn">Select All</button>
              <button type="button" class="vm2-btn vm2-btn-sm" id="${uid}_deselAllBtn">Deselect All</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-bulk="CLEAR">Clear Selection</button>
              <span id="${uid}_bulkCnt" style="margin-left:6px;">0 selected</span>
              <span style="flex:1;"></span>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-primary" id="${uid}_dlSelBtn">Download Selected</button>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-success" data-bulk="ACTIVE">Mark Active</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-bulk="INACTIVE">Mark Inactive</button>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-danger" data-bulk="DELETE">Delete Selected</button>
            </div>

            <div class="vm2-table-wrap">
              <table class="vm2-table">
                <thead>
                  <tr>
                    <th style="width:30px;"><input type="checkbox" id="${uid}_chkAll"></th>
                    <th class="vm2-sort-th" data-sort="code">ID</th>
                    <th class="vm2-sort-th" data-sort="reg_no">Reg No</th>
                    <th class="vm2-sort-th" data-sort="category">Category</th>
                    <th class="vm2-sort-th" data-sort="make">Make / Model</th>
                    <th>Branch</th>
                    <th>Completion</th>
                    <th>Missing</th>
                    <th>Docs</th>
                    <th>Eligibility</th>
                    <th class="vm2-sort-th" data-sort="status">Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody id="${uid}_tbody">
                  <tr><td colspan="12" class="vm2-empty">Loading vehicles...</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <footer class="vm2-form-bar" id="${uid}_formBar" ${view === "register" ? "hidden" : ""}>
          <span class="vm2-hint" id="${uid}_metaHint">Auto fields are excluded from completion %. Mandatory missing fields block Active save.</span>
          <div style="display:flex;gap:7px;flex-wrap:wrap;">
            <button type="button" class="vm2-btn" id="${uid}_missOpenBtn">Missing Fields</button>
            <button type="button" class="vm2-btn" id="${uid}_clearBtn">Clear</button>
            <button type="button" class="vm2-btn" id="${uid}_saveDraftBtn" ${readOnlyMode ? "hidden" : ""}>Save Draft</button>
            <button type="button" class="vm2-btn vm2-btn-success" id="${uid}_saveBtn" ${readOnlyMode ? "hidden" : ""}>Save Vehicle</button>
          </div>
        </footer>

        <!-- 7-SHEET EXCEL CENTER MODAL -->
        <div class="vm2-modal-bg" id="${uid}_xlsModal" hidden>
          <div class="vm2-modal is-wide" role="dialog" aria-label="VHC-01 Excel Center">
            <div class="vm2-modal-head">
              <h3>Vehicle Master · 7-Sheet Excel Center (.xlsx)</h3>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-dark" id="${uid}_xlsClose">&times; Close</button>
            </div>
            <div class="vm2-modal-body">
              <div class="vm2-xls-row">
                <button type="button" class="vm2-btn" id="${uid}_xDlTplBlank">Download Template</button>
                <button type="button" class="vm2-btn" id="${uid}_xDlTplSample">Sample Template</button>
                <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_xExpReg">Export Register</button>
                <button type="button" class="vm2-btn" id="${uid}_xExpSel">Export Selected</button>
                <button type="button" class="vm2-btn" id="${uid}_xDlInc">Download Incomplete Records</button>
                <button type="button" class="vm2-btn vm2-btn-danger" id="${uid}_xDlErr" disabled>Download Errors</button>
              </div>
              <div class="vm2-drop" id="${uid}_drop">
                <input type="file" id="${uid}_xlsFile" accept=".xlsx" style="display:none;">
                <strong id="${uid}_dropLbl">Upload Excel: Drop .xlsx file here or click to choose</strong>
                <div class="vm2-hint">7 Sheets: IMPORT_GUIDE · VEHICLE_MASTER · VEHICLE_DOCUMENTS · VEHICLE_EQUIPMENT · MASTER_LOOKUPS · FIELD_DICTIONARY · VALIDATION_RESULTS</div>
              </div>
              <div class="vm2-xls-row">
                <button type="button" class="vm2-btn" id="${uid}_xValidate" disabled>Validate</button>
                <button type="button" class="vm2-btn vm2-btn-primary" id="${uid}_xAutoPop" disabled>Auto-Populate</button>
                <select class="vm2-select" id="${uid}_conflictMode" style="width:190px;">
                  <option value="skip">Existing Reg No: Skip</option>
                  <option value="update">Existing Reg No: Update</option>
                </select>
                <label class="vm2-hint" style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="${uid}_allowWarn" checked> Allow Optional Warnings</label>
                <button type="button" class="vm2-btn vm2-btn-success" id="${uid}_xImportSel" disabled>Import Selected</button>
                <button type="button" class="vm2-btn vm2-btn-danger" id="${uid}_xRemSel" disabled>Remove Selected</button>
                <button type="button" class="vm2-btn" id="${uid}_xClearPrev" disabled>Clear Preview</button>
              </div>
              <div id="${uid}_prevKpis" class="vm2-prev-kpis"></div>
              <div id="${uid}_impOut"></div>
              <div id="${uid}_prevTableWrap" class="vm2-table-wrap" hidden></div>
              <div>
                <strong>Import History</strong>
                <div id="${uid}_impHist" class="vm2-hint" style="margin-top:4px;">Loading...</div>
              </div>
            </div>
          </div>
        </div>

        <!-- MISSING FIELDS MODAL -->
        <div class="vm2-modal-bg" id="${uid}_missModal" hidden>
          <div class="vm2-modal" role="dialog" aria-label="Missing Fields Breakdown">
            <div class="vm2-modal-head">
              <h3 id="${uid}_missTitle">Missing Fields Breakdown</h3>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-dark" id="${uid}_missClose">&times; Close</button>
            </div>
            <div class="vm2-modal-body" id="${uid}_missBody"></div>
          </div>
        </div>

        <!-- AUDIT HISTORY MODAL -->
        <div class="vm2-modal-bg" id="${uid}_auditModal" hidden>
          <div class="vm2-modal" role="dialog" aria-label="Vehicle Audit History">
            <div class="vm2-modal-head">
              <h3 id="${uid}_auditTitle">Audit History</h3>
              <button type="button" class="vm2-btn vm2-btn-sm vm2-btn-dark" id="${uid}_auditClose">&times; Close</button>
            </div>
            <div class="vm2-modal-body" id="${uid}_auditBody"></div>
          </div>
        </div>
      </section>
    `;

    const root = document.getElementById(`${uid}_root`);
    const banner = document.getElementById(`${uid}_banner`);
    const bannerTxt = document.getElementById(`${uid}_bannerTxt`);
    const compStrip = document.getElementById(`${uid}_compStrip`);
    const entryView = document.getElementById(`${uid}_entryView`);
    const regView = document.getElementById(`${uid}_regView`);
    const toolbar = document.getElementById(`${uid}_toolbar`);
    const metaPanel = document.getElementById(`${uid}_metaPanel`);
    const secTabs = document.getElementById(`${uid}_secTabs`);
    const formBar = document.getElementById(`${uid}_formBar`);
    const xlsModal = document.getElementById(`${uid}_xlsModal`);
    const missModal = document.getElementById(`${uid}_missModal`);
    const auditModal = document.getElementById(`${uid}_auditModal`);
    const tbody = document.getElementById(`${uid}_tbody`);
    const chkAll = document.getElementById(`${uid}_chkAll`);

    function showMsg(msg, isErr = false) {
      if (!msg) { banner.hidden = true; return; }
      bannerTxt.textContent = msg;
      banner.classList.toggle("is-error", Boolean(isErr));
      banner.hidden = false;
    }

    function setActiveTab(key) {
      if (!S.SECTIONS.some((s) => s.key === key)) return;
      activeTab = key;
      closeAllDropdowns();
      root.querySelectorAll("[data-tab]").forEach((btn) => {
        const on = btn.dataset.tab === activeTab;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
      root.querySelectorAll("[data-tabpanel]").forEach((pnl) => {
        pnl.classList.toggle("is-active", pnl.dataset.tabpanel === activeTab);
      });
      const bodyEl = document.getElementById(`${uid}_body`);
      if (bodyEl) bodyEl.scrollTop = 0;
    }

    function syncMetaPanel() {
      if (!metaPanel) return;
      metaPanel.innerHTML = renderMetaPanel();
      metaPanel.hidden = !(showAdvancedMeta && view === "entry");
      const btn = document.getElementById(`${uid}_metaToggleBtn`);
      if (btn) btn.classList.toggle("is-on", showAdvancedMeta);
    }

    function switchView(nextView) {
      view = nextView;
      root.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
      entryView.style.display = view === "entry" ? "flex" : "none";
      regView.style.display = view === "register" ? "flex" : "none";
      compStrip.hidden = view !== "entry";
      if (toolbar) toolbar.hidden = view !== "entry";
      if (secTabs) secTabs.hidden = view !== "entry";
      formBar.hidden = view !== "entry";
      syncMetaPanel();
      if (view === "register") loadRegister();
    }

    function updateCompletionUI() {
      const comp = S.evaluateCompletion(formData, { documents: currentDocs });
      const fillCls = comp.pct >= 90 ? "" : (comp.pct >= 60 ? "is-warn" : "is-err");
      const dr = comp.documentReadiness;
      const oe = comp.operationalEligibility;

      compStrip.innerHTML = `
        <div class="vm2-comp-top">
          <div class="vm2-comp-main">
            <strong style="font-size:12px;">Completion: ${comp.completed}/${comp.applicable} (${comp.pct}%)</strong>
            <div class="vm2-comp-bar"><div class="vm2-comp-fill ${fillCls}" style="width:${comp.pct}%"></div></div>
          </div>
          <button type="button" class="vm2-legend-chip c-red" data-open-miss="mandatory">${comp.mandatoryMissing + comp.invalidCount} Mandatory/Invalid</button>
          <button type="button" class="vm2-legend-chip c-amber" data-open-miss="optional">${comp.optionalMissing} Optional</button>
          <span class="vm2-legend-chip c-green">${comp.counts.completed} Done</span>
          <span class="vm2-legend-chip c-blue">${comp.counts.auto} Auto</span>
          <span class="vm2-legend-chip c-grey">${comp.counts.na} N/A</span>
          <span class="vm2-pill ${dr.pct === 100 ? "elig-eligible" : (dr.expired.length ? "elig-blocked" : "elig-warning")}" style="margin-left:auto;" title="Tracked separately from basic vehicle completion %">Docs: ${dr.ready}/${dr.required} (${dr.pct}%)</span>
          <span class="vm2-pill elig-${esc(oe.status.toLowerCase())}" title="${esc(oe.reasons.join("; "))}">Eligibility: ${esc(oe.status)}</span>
        </div>`;

      // Update 6 tab completion badges
      for (const sc of comp.sections) {
        const tabBtn = root.querySelector(`[data-tab="${sc.key}"]`);
        const badge = root.querySelector(`[data-tab-badge="${sc.key}"]`);
        if (sc.key === "docs_audit") {
          if (badge) badge.textContent = `${dr.ready}/${dr.required}`;
          if (tabBtn) {
            tabBtn.classList.toggle("is-ok", dr.pct === 100);
            tabBtn.classList.toggle("has-err", dr.expired.length > 0);
          }
          continue;
        }
        const errCnt = sc.counts.mandatory_missing + sc.counts.invalid;
        if (badge) badge.textContent = `${sc.pct}%`;
        if (tabBtn) {
          tabBtn.classList.toggle("is-ok", sc.pct === 100 && errCnt === 0);
          tabBtn.classList.toggle("has-err", errCnt > 0);
        }
      }

      // Dynamic Registered Owner label & hint based on ownership type
      const ownerMeta = getOwnerMeta(formData);
      const ownerLbl = root.querySelector('[data-flbl="owner_id_ref"]');
      if (ownerLbl) ownerLbl.textContent = ownerMeta.label;
      const ownerHint = root.querySelector('[data-fhint="owner_id_ref"]');
      if (ownerHint) ownerHint.textContent = ownerMeta.hint;
      const ownerInp = root.querySelector('[data-lkp-inp="owner_id_ref"]');
      if (ownerInp) ownerInp.placeholder = `Search ${ownerMeta.label}...`;

      for (const fld of S.FIELDS) {
        if (fld.meta || fld.system || fld.type === "auto" || fld.type === "documents" || fld.type === "equipment") continue;
        const fs = comp.fieldStates[fld.key];
        const wrap = root.querySelector(`[data-fwrap="${fld.key}"]`);
        if (!wrap || !fs) continue;
        wrap.classList.remove("st-completed", "st-auto", "st-optional_missing", "st-mandatory_missing", "st-invalid", "st-na");
        wrap.classList.add(`st-${fs.state}`);
        const reqEl = wrap.querySelector(`[data-freq="${fld.key}"]`);
        if (reqEl) reqEl.hidden = !S.isFieldConditionallyRequired(fld, formData);
        const dot = wrap.querySelector(`[data-fdot="${fld.key}"]`);
        if (dot) {
          dot.className = `vm2-fdot d-${fs.color}`;
          dot.title = fs.label;
        }
        const errEl = wrap.querySelector(`[data-ferr="${fld.key}"]`);
        if (errEl) {
          if (fs.state === "invalid") { errEl.textContent = fs.label; errEl.hidden = false; }
          else { errEl.hidden = true; errEl.textContent = ""; }
        }
        // Conditional visibility: hide N/A fields unless they already hold a saved value
        wrap.classList.toggle("is-hidden", fs.state === "na" && S.isEmpty(formData[fld.key]));
      }
    }

    function autoCalcHelpers() {
      const autoMeta = formData._auto_populated && typeof formData._auto_populated === "object" ? formData._auto_populated : {};
      const gvw = Number(formData.gvw_kg), unl = Number(formData.unladen_weight_kg);
      if (Number.isFinite(gvw) && gvw > 0 && Number.isFinite(unl) && unl > 0 && unl <= gvw && (S.isEmpty(formData.payload_capacity_kg) || autoMeta.payload_capacity_kg)) {
        formData.payload_capacity_kg = Math.round((gvw - unl) * 100) / 100;
        autoMeta.payload_capacity_kg = true;
        const el = root.querySelector('[data-inp="payload_capacity_kg"]');
        if (el) el.value = String(formData.payload_capacity_kg);
      }
      const l = Number(formData.body_length_ft), w = Number(formData.body_width_ft), h = Number(formData.body_height_ft);
      if (l > 0 && w > 0 && h > 0 && (S.isEmpty(formData.cargo_volume_cbm) || autoMeta.cargo_volume_cbm)) {
        formData.cargo_volume_cbm = Math.round(l * w * h * 0.0283168 * 100) / 100;
        autoMeta.cargo_volume_cbm = true;
        const el = root.querySelector('[data-inp="cargo_volume_cbm"]');
        if (el) el.value = String(formData.cargo_volume_cbm);
      }
      formData._auto_populated = autoMeta;
    }

    function rerenderPanels() {
      const docWrap = root.querySelector('[data-fwrap="vehicle_documents"]');
      if (docWrap) docWrap.innerHTML = renderDocumentsPanel();
      const eqWrap = root.querySelector('[data-fwrap="vehicle_equipment"]');
      if (eqWrap) eqWrap.innerHTML = renderEquipmentField();
      const linkedWrap = document.getElementById(`${uid}_linkedWrap`);
      if (linkedWrap) linkedWrap.innerHTML = renderLinkedSummaryPanel();
    }

    function refreshMultiControl(fieldKey) {
      const fld = S.BY_KEY[fieldKey];
      if (!fld || fld.type !== "multiselect") return;
      const wrap = root.querySelector(`[data-msel-wrap="${fieldKey}"]`);
      if (!wrap) return;
      const tmp = document.createElement("div");
      tmp.innerHTML = renderMultiField(fld);
      if (tmp.firstElementChild) wrap.replaceWith(tmp.firstElementChild);
    }

    function hydrateFormUI() {
      document.getElementById(`${uid}_idChip`).textContent = formData.vehicle_id || "AUTO";
      const saveBtn = document.getElementById(`${uid}_saveBtn`);
      const draftBtn = document.getElementById(`${uid}_saveDraftBtn`);
      const auditBtn = document.getElementById(`${uid}_auditBtn`);
      if (saveBtn) { saveBtn.textContent = editingPk ? "Update Vehicle" : "Save Vehicle"; saveBtn.hidden = readOnlyMode; }
      if (draftBtn) draftBtn.hidden = readOnlyMode;
      if (auditBtn) auditBtn.hidden = !editingPk;

      for (const fld of S.FIELDS) {
        if (fld.meta || fld.system || fld.type === "auto" || fld.type === "documents" || fld.type === "equipment") continue;
        if (fld.type === "multiselect") {
          refreshMultiControl(fld.key);
          continue;
        }
        if (fld.type === "lookup") {
          const inp = root.querySelector(`[data-lkp-inp="${fld.key}"]`);
          if (inp) { inp.value = formData[fld.key] || ""; inp.disabled = readOnlyMode; }
        } else {
          const inp = root.querySelector(`[data-inp="${fld.key}"]`);
          if (inp) { inp.value = formData[fld.key] ?? ""; inp.disabled = readOnlyMode; }
        }
      }
      syncMetaPanel();
      rerenderPanels();
      updateCompletionUI();
    }

    function resetForm() {
      editingPk = null;
      readOnlyMode = false;
      currentDocs = [];
      renewingDoc = null;
      formData = buildDefaultData();
      hydrateFormUI();
      showMsg("");
    }

    function openMissingModal(recOrCurrent, filterMode = "all") {
      const comp = recOrCurrent
        ? (recOrCurrent.completion || S.evaluateCompletion(recOrCurrent.data || {}, {}))
        : S.evaluateCompletion(formData, { documents: currentDocs });
      const title = recOrCurrent ? `Missing Fields · ${recOrCurrent.reg_no} (${comp.pct}%)` : `Missing Fields · Current Form (${comp.pct}%)`;
      document.getElementById(`${uid}_missTitle`).textContent = title;
      let list = comp.missing || [];
      if (filterMode === "mandatory") list = list.filter((m) => m.mandatory || m.isInvalid);
      else if (filterMode === "optional") list = list.filter((m) => !m.mandatory && !m.isInvalid);

      const body = document.getElementById(`${uid}_missBody`);
      body.innerHTML = list.length
        ? `<div class="vm2-table-wrap"><table class="vm2-table">
            <thead><tr><th>Section</th><th>Field</th><th>Status</th><th>Reason</th><th>Linked Master</th><th>Actions</th></tr></thead>
            <tbody>${list.map((m) => `
              <tr>
                <td>${esc(m.sectionNum)}. ${esc(m.sectionTitle)}</td>
                <td><strong>${esc(m.label)}</strong></td>
                <td><span class="vm2-pill ${m.mandatory || m.isInvalid ? "elig-blocked" : "st-draft"}">${m.isInvalid ? "INVALID" : (m.mandatory ? "MANDATORY" : "OPTIONAL")}</span></td>
                <td>${esc(m.reason)}</td>
                <td class="vm2-mono">${esc(m.masterCode || "—")}</td>
                <td style="white-space:nowrap;">
                  ${!recOrCurrent ? `<button type="button" class="vm2-btn vm2-btn-sm vm2-btn-primary" data-go-field="${esc(m.key)}" data-go-sec="${esc(m.section)}">Go to Field</button>` : ""}
                  ${m.lookup ? `<button type="button" class="vm2-btn vm2-btn-sm" data-open-mst="${esc(m.lookup)}">Open Master</button>` : ""}
                </td>
              </tr>`).join("")}</tbody>
          </table></div>`
        : `<div class="vm2-empty" style="color:#166534;"><strong>All applicable fields are complete!</strong></div>`;
      missModal.hidden = false;
    }

    async function openAuditModal(vpk, regNo) {
      document.getElementById(`${uid}_auditTitle`).textContent = `Audit History · ${regNo || formData.reg_no || ""}`;
      const body = document.getElementById(`${uid}_auditBody`);
      body.innerHTML = `<div class="vm2-empty">Loading audit history...</div>`;
      auditModal.hidden = false;
      try {
        const res = await apiReq(`/api/vehicle-master-v2/records/${vpk}/audit`);
        const aRows = Array.isArray(res.rows) ? res.rows : [];
        body.innerHTML = aRows.length
          ? `<div class="vm2-table-wrap"><table class="vm2-table"><thead><tr><th>When</th><th>Action</th><th>Summary</th><th>By</th></tr></thead><tbody>${aRows.map((a) => `<tr><td class="vm2-mono">${esc(a.created_at)}</td><td><span class="vm2-pill st-draft">${esc(a.action)}</span></td><td>${esc(a.summary)}</td><td>${esc(a.actor_label)}</td></tr>`).join("")}</tbody></table></div>`
          : `<div class="vm2-empty">No audit events recorded yet.</div>`;
      } catch (err) {
        body.innerHTML = `<div class="vm2-empty" style="color:#b91c1c;">${esc(err.message)}</div>`;
      }
    }

    function closeAllDropdowns() {
      root.querySelectorAll(".vm2-lkp-menu").forEach((m) => { m.hidden = true; });
      activeDd = null;
      activeMsel = null;
    }

    async function openMultiDropdown(fieldKey, qText = "") {
      if (readOnlyMode) return;
      const fld = S.BY_KEY[fieldKey];
      const menu = root.querySelector(`[data-msel-menu="${fieldKey}"]`);
      if (!fld || !menu) return;
      root.querySelectorAll(".vm2-lkp-menu").forEach((m) => { if (m !== menu) m.hidden = true; });
      activeDd = null;
      activeMsel = fieldKey;
      menu.innerHTML = `<div class="vm2-lkp-empty">Loading ${esc(fld.masterCode || fld.label)}...</div>`;
      menu.hidden = false;

      let records = fld.lookup ? await fetchLookup(fld.lookup) : [];
      records = records.filter((r) => String(r.status || "ACTIVE").toUpperCase() !== "INACTIVE");

      const qLower = qText.trim().toLowerCase();
      const filtered = qLower
        ? records.filter((r) => `${r.id} ${r.code} ${r.name}`.toLowerCase().includes(qLower))
        : records;

      const selected = S.parseMultiList(formData[fieldKey]);
      const itemsHtml = filtered.slice(0, 60).map((r) => {
        const picked = selected.some((x) => x.toLowerCase() === String(r.name || "").toLowerCase());
        return `<button type="button" class="vm2-lkp-item ${picked ? "is-picked" : ""}" data-ms-pick="${esc(fieldKey)}" data-ms-val="${esc(r.name)}">
          <span>${picked ? "&#10003; " : ""}<span class="vm2-lkp-code">${esc(r.code || r.id)}</span>${esc(r.name)}</span>
          ${picked ? `<span class="vm2-pill elig-eligible">Selected</span>` : ""}
        </button>`;
      }).join("");

      const createHtml = fld.lookup && typeof window.openQuickCreateMaster === "function"
        ? `<button type="button" class="vm2-lkp-create" data-ms-qc="${esc(fieldKey)}" data-ms-target="${esc(fld.lookup)}" data-ms-text="${esc(qText)}">+ Create New in ${esc(fld.masterCode || fld.label)}</button>`
        : "";

      const emptyMsg = records.length === 0
        ? `No active records found in ${esc(fld.masterCode || fld.label)}.`
        : `No matching ${esc(fld.label)}.`;
      menu.innerHTML = (itemsHtml || `<div class="vm2-lkp-empty">${emptyMsg}</div>`) + createHtml;
    }

    async function fetchLookup(target) {
      if (lookupCache.has(target)) return lookupCache.get(target);
      try {
        const res = await apiReq(`/api/std-masters/lookup/${encodeURIComponent(target)}?includeInactive=1`);
        const list = Array.isArray(res.records) ? res.records : [];
        lookupCache.set(target, list);
        return list;
      } catch {
        return [];
      }
    }

    async function openDropdown(fieldKey, qText = "") {
      if (readOnlyMode) return;
      const fld = S.BY_KEY[fieldKey];
      const menu = root.querySelector(`[data-lkp-menu="${fieldKey}"]`);
      if (!fld || !menu) return;
      closeAllDropdowns();
      activeDd = fieldKey;
      menu.innerHTML = `<div class="vm2-lkp-empty">Loading...</div>`;
      menu.hidden = false;

      let records = await fetchLookup(fld.lookup);

      // REAL CASCADING FILTERS
      if (fieldKey === "vehicle_type" && formData.vehicle_category) {
        const cat = formData.vehicle_category.toLowerCase();
        const filteredParent = records.filter((r) => !r.meta?.vehicle_category || String(r.meta.vehicle_category).toLowerCase() === cat);
        if (filteredParent.length) records = filteredParent;
      } else if (fieldKey === "vehicle_model") {
        if (formData.vehicle_make) {
          const mk = formData.vehicle_make.toLowerCase();
          const f1 = records.filter((r) => !r.meta?.vehicle_make || String(r.meta.vehicle_make).toLowerCase() === mk);
          if (f1.length) records = f1;
        }
        if (formData.vehicle_type) {
          const tp = formData.vehicle_type.toLowerCase();
          const f2 = records.filter((r) => !r.meta?.vehicle_type || String(r.meta.vehicle_type).toLowerCase() === tp);
          if (f2.length) records = f2;
        }
      } else if (fieldKey === "vehicle_variant" && formData.vehicle_model) {
        const md = formData.vehicle_model.toLowerCase();
        const fm = records.filter((r) => !r.meta?.vehicle_model || String(r.meta.vehicle_model).toLowerCase() === md);
        if (fm.length) records = fm;
      }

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
        ? `<button type="button" class="vm2-lkp-create" data-qc-key="${esc(fieldKey)}" data-qc-target="${esc(fld.lookup)}" data-qc-text="${esc(qText)}">+ Create New ${esc(fld.label)}</button>`
        : "";

      menu.innerHTML = (itemsHtml || `<div class="vm2-lkp-empty">No matching records found.</div>`) + createHtml;
    }

    async function autoPopulateFromPickedLookup(fieldKey, pickedRec) {
      if (!pickedRec?.meta) return;
      const autoMeta = formData._auto_populated && typeof formData._auto_populated === "object" ? formData._auto_populated : {};
      const apply = (k, val) => {
        if (!val || (!S.isEmpty(formData[k]) && !autoMeta[k])) return;
        formData[k] = String(val);
        autoMeta[k] = true;
        const inp = root.querySelector(`[data-lkp-inp="${k}"], [data-inp="${k}"]`);
        if (inp) inp.value = formData[k];
      };
      if (fieldKey === "vehicle_variant") {
        apply("vehicle_model", pickedRec.meta.vehicle_model);
        apply("fuel_type", pickedRec.meta.fuel_type);
      } else if (fieldKey === "vehicle_model") {
        apply("vehicle_make", pickedRec.meta.vehicle_make);
        apply("vehicle_type", pickedRec.meta.vehicle_type);
      } else if (fieldKey === "vehicle_type") {
        apply("vehicle_category", pickedRec.meta.vehicle_category);
      }
      formData._auto_populated = autoMeta;
    }

    async function loadVehicleDocs(vpk) {
      if (!vpk) { currentDocs = []; rerenderPanels(); updateCompletionUI(); return; }
      try {
        const res = await apiReq(`/api/vehicle-master-v2/records/${vpk}/documents`);
        currentDocs = Array.isArray(res.documents) ? res.documents : [];
      } catch {
        currentDocs = [];
      }
      rerenderPanels();
      updateCompletionUI();
    }

    async function saveVehicle(overrideStatus) {
      if (readOnlyMode) return;
      closeAllDropdowns();
      const status = overrideStatus || formData.record_status || "ACTIVE";
      if (status !== "DRAFT") {
        const comp = S.evaluateCompletion({ ...formData, record_status: status }, { documents: currentDocs });
        if (comp.mandatoryMissing > 0 || comp.invalidCount > 0) {
          showMsg(`Cannot save as ${status}: ${comp.mandatoryMissing} mandatory missing, ${comp.invalidCount} invalid field(s). Use Save Draft or fix highlighted red fields.`, true);
          openMissingModal(null, "mandatory");
          return;
        }
      } else if (!String(formData.reg_no || "").trim()) {
        setActiveTab("identification");
        showMsg("Registration Number is required even for Draft.", true);
        root.querySelector('[data-inp="reg_no"]')?.focus();
        return;
      }

      const btn = document.getElementById(`${uid}_saveBtn`);
      if (btn) btn.disabled = true;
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
          await loadVehicleDocs(editingPk);
        }
        showMsg(`Saved Vehicle ${rec?.vehicle_code || formData.vehicle_id} (${formData.reg_no}) — ${status}.`);
        loadRegister(true);
      } catch (err) {
        showMsg(err.message, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function syncBulkBar() {
      const n = selectedIds.size;
      document.getElementById(`${uid}_bulkCnt`).textContent = `${n} selected`;
      chkAll.checked = rows.length > 0 && rows.every((r) => selectedIds.has(r.vehicle_pk));
    }

    function renderRegisterTable() {
      document.getElementById(`${uid}_regCnt`).textContent = String(rows.length);
      document.getElementById(`${uid}_kTotal`).textContent = String(rows.length);
      document.getElementById(`${uid}_kActive`).textContent = String(rows.filter((r) => r.status === "ACTIVE").length);
      document.getElementById(`${uid}_kDraft`).textContent = String(rows.filter((r) => r.status === "DRAFT").length);
      document.getElementById(`${uid}_kInactive`).textContent = String(rows.filter((r) => ["INACTIVE", "RETIRED", "DISPOSED"].includes(r.status)).length);

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="12" class="vm2-empty">No vehicles found. Click <strong>+ New</strong> or upload via <strong>Excel Center</strong>.</td></tr>`;
        syncBulkBar();
        return;
      }
      tbody.innerHTML = rows.map((r, i) => {
        const comp = r.completion || S.evaluateCompletion(r.data || {}, {});
        const missCount = (comp.mandatoryMissing || 0) + (comp.optionalMissing || 0) + (comp.invalidCount || 0);
        const dr = comp.documentReadiness || { ready: 0, required: 4, pct: 0 };
        const oe = comp.operationalEligibility || { status: "BLOCKED" };
        return `
          <tr>
            <td><input type="checkbox" data-rchk="${r.vehicle_pk}" data-ridx="${i}" ${selectedIds.has(r.vehicle_pk) ? "checked" : ""}></td>
            <td class="vm2-mono"><strong>${esc(r.vehicle_code)}</strong></td>
            <td class="vm2-mono">${esc(r.reg_no)}</td>
            <td>${esc(r.category_name || "—")}</td>
            <td>${esc([r.make_name, r.data?.vehicle_model].filter(Boolean).join(" ") || "—")}</td>
            <td>${esc(r.branch_name || "—")}</td>
            <td><strong>${comp.pct}%</strong><div class="vm2-comp-bar" style="width:60px;height:5px;margin-top:2px;"><div class="vm2-comp-fill ${comp.pct >= 90 ? "" : (comp.pct >= 60 ? "is-warn" : "is-err")}" style="width:${comp.pct}%"></div></div></td>
            <td><button type="button" class="vm2-miss-btn ${missCount === 0 ? "is-zero" : ""}" data-row-miss="${r.vehicle_pk}">${missCount}</button></td>
            <td class="vm2-mono">${dr.ready}/${dr.required}</td>
            <td><span class="vm2-pill elig-${esc(oe.status.toLowerCase())}">${esc(oe.status)}</span></td>
            <td><span class="vm2-pill st-${esc(String(r.status || "active").toLowerCase())}">${esc(r.status)}</span></td>
            <td style="white-space:nowrap;">
              <button type="button" class="vm2-btn vm2-btn-sm" data-view-rec="${r.vehicle_pk}">View</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-edit="${r.vehicle_pk}">Edit</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-row-docs="${r.vehicle_pk}">Docs</button>
              <button type="button" class="vm2-btn vm2-btn-sm" data-row-audit="${r.vehicle_pk}">Audit</button>
              ${canDelete ? `<button type="button" class="vm2-btn vm2-btn-sm vm2-btn-danger" data-del="${r.vehicle_pk}">Del</button>` : ""}
            </td>
          </tr>`;
      }).join("");
      syncBulkBar();
    }

    async function loadRegister(silent = false) {
      const qs = new URLSearchParams();
      const q = document.getElementById(`${uid}_q`)?.value.trim() || "";
      const st = document.getElementById(`${uid}_fStatus`)?.value || "";
      const cat = document.getElementById(`${uid}_fCategory`)?.value.trim() || "";
      const own = document.getElementById(`${uid}_fOwnership`)?.value.trim() || "";
      if (q) qs.set("q", q);
      if (st) qs.set("status", st);
      if (cat) qs.set("category", cat);
      if (own) qs.set("ownership", own);
      qs.set("sort", sortBy);
      qs.set("dir", sortDir);
      try {
        const res = await apiReq(`/api/vehicle-master-v2/records?${qs.toString()}`);
        rows = Array.isArray(res.rows) ? res.rows : [];
        if (res.company_name) { activeCompanyName = res.company_name; if (!editingPk) formData.company_name = res.company_name; }
        if (typeof res.can_delete === "boolean") canDelete = res.can_delete;
        selectedIds = new Set([...selectedIds].filter((id) => rows.some((r) => r.vehicle_pk === id)));
        renderRegisterTable();
        apiReq(`/api/vehicle-master-v2/alerts/documents`).then((a) => {
          const el = document.getElementById(`${uid}_kDocAlerts`);
          if (el) el.textContent = `${a.expired || 0} / ${a.expiringSoon || 0}`;
        }).catch(() => {});
      } catch (err) {
        if (!silent) showMsg(err.message, true);
        tbody.innerHTML = `<tr><td colspan="12" class="vm2-empty">${esc(err.message)}</td></tr>`;
      }
    }

    // ==================== 7-SHEET EXCEL CENTER ====================
    function syncExcelButtons() {
      const hasFile = Boolean(pendingExcelBase64);
      const hasPrev = previewRows.length > 0;
      const hasSel = selectedPreviewRows.size > 0;
      document.getElementById(`${uid}_xValidate`).disabled = (!hasFile && !hasPrev) || importBusy;
      document.getElementById(`${uid}_xAutoPop`).disabled = (!hasFile && !hasPrev) || importBusy;
      document.getElementById(`${uid}_xImportSel`).disabled = !hasSel || importBusy;
      document.getElementById(`${uid}_xRemSel`).disabled = !hasSel || importBusy;
      document.getElementById(`${uid}_xClearPrev`).disabled = (!hasPrev && !hasFile) || importBusy;
      document.getElementById(`${uid}_xDlErr`).disabled = !lastImportErrors.length;
    }

    function renderPreviewState() {
      const kWrap = document.getElementById(`${uid}_prevKpis`);
      const tWrap = document.getElementById(`${uid}_prevTableWrap`);
      if (!previewRows.length) {
        kWrap.innerHTML = "";
        tWrap.hidden = true;
        syncExcelButtons();
        return;
      }
      kWrap.innerHTML = `
        <div class="vm2-prev-kpi k-green"><small>Valid</small><strong>${lastImportCounts.valid}</strong></div>
        <div class="vm2-prev-kpi k-red"><small>Invalid</small><strong>${lastImportCounts.invalid}</strong></div>
        <div class="vm2-prev-kpi k-amber"><small>Opt. Warning</small><strong>${lastImportCounts.warnings}</strong></div>
        <div class="vm2-prev-kpi"><small>Duplicate</small><strong>${lastImportCounts.duplicates}</strong></div>
        <div class="vm2-prev-kpi k-blue"><small>Selected</small><strong>${selectedPreviewRows.size}</strong></div>
        <div class="vm2-prev-kpi k-green"><small>Imported</small><strong>${lastImportCounts.imported}</strong></div>`;
      tWrap.hidden = false;
      tWrap.innerHTML = `<table class="vm2-table">
        <thead><tr>
          <th style="width:28px;"><input type="checkbox" id="${uid}_prevChkAll"></th>
          <th>Row</th><th>Reg No</th><th>Category / Make</th><th>Comp %</th><th>State</th><th>Auto-Filled</th><th>Diagnostics</th>
        </tr></thead>
        <tbody>${previewRows.map((r) => {
          const badge = r.status === "INVALID" ? "elig-blocked" : (r.status === "WARNING" ? "elig-warning" : "elig-eligible");
          const diag = [...(r.errors || []), ...(r.warnings || [])].slice(0, 2).map((e) => `${e.field}: ${e.description}`).join(" · ");
          return `<tr>
            <td><input type="checkbox" data-pchk="${r.rowNum}" ${selectedPreviewRows.has(r.rowNum) ? "checked" : ""} ${r.status === "INVALID" ? "disabled" : ""}></td>
            <td class="vm2-mono">${r.rowNum}</td>
            <td class="vm2-mono"><strong>${esc(r.reg_no || "—")}</strong>${r.isDuplicate ? ` <span class="vm2-pill elig-warning">DUP (${esc(r.dupType)})</span>` : ""}</td>
            <td>${esc([r.category, r.make].filter(Boolean).join(" / ") || "—")}</td>
            <td class="vm2-mono">${r.completionPct}%</td>
            <td><span class="vm2-pill ${badge}">${esc(r.status)}</span></td>
            <td class="vm2-hint" style="color:#1d4ed8;">${esc((r.autoPopulatedFields || []).join(", ") || "—")}</td>
            <td class="vm2-hint" style="color:${r.status === "INVALID" ? "#b91c1c" : "#92400e"};">${esc(diag || "Ready")}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>`;
      const pAll = document.getElementById(`${uid}_prevChkAll`);
      if (pAll) {
        const eligible = previewRows.filter((r) => r.status !== "INVALID");
        pAll.checked = eligible.length > 0 && eligible.every((r) => selectedPreviewRows.has(r.rowNum));
        pAll.onchange = () => {
          if (pAll.checked) eligible.forEach((r) => selectedPreviewRows.add(r.rowNum));
          else selectedPreviewRows.clear();
          renderPreviewState();
        };
      }
      syncExcelButtons();
    }

    async function runExcelAction(mode, autoPopulate = true) {
      if (importBusy) return;
      importBusy = true;
      syncExcelButtons();
      const out = document.getElementById(`${uid}_impOut`);
      out.innerHTML = `<div class="vm2-hint">Processing ${esc(mode)}...</div>`;
      try {
        const payload = {
          mode,
          autoPopulate,
          allowOptionalWarnings: document.getElementById(`${uid}_allowWarn`).checked,
          conflictMode: document.getElementById(`${uid}_conflictMode`).value,
          fileName: pendingExcelName || "upload.xlsx"
        };
        if (previewRows.length && mode !== "preview") {
          payload.rows = previewRows.map((r) => ({ rowNum: r.rowNum, raw: r.raw }));
        } else {
          payload.fileBase64 = pendingExcelBase64;
        }
        if (mode === "commit") {
          payload.selectedRowNums = [...selectedPreviewRows];
        }
        const res = await apiReq(`/api/vehicle-master-v2/excel/import`, {
          method: "POST",
          body: payload,
          timeoutMs: mode === "commit" ? 120000 : 45000
        });
        lastImportErrors = Array.isArray(res.errors) ? res.errors : [];
        if (mode === "commit") {
          lastImportCounts.imported = (lastImportCounts.imported || 0) + (res.inserted || 0) + (res.updated || 0);
          out.innerHTML = `<div style="padding:8px 10px;background:#f0fdf4;border:1px solid #86efac;color:#166534;border-radius:4px;font-size:12px;"><strong>Import Complete:</strong> ${res.inserted} added, ${res.updated} updated, ${res.skipped} skipped, ${res.docsImported || 0} docs imported.</div>`;
          await loadRegister(true);
          refreshImportHistory();
        } else {
          previewRows = Array.isArray(res.previewRows) ? res.previewRows : [];
          lastImportCounts = {
            valid: res.validCount || 0,
            invalid: res.invalidCount || 0,
            warnings: res.warningCount || 0,
            duplicates: res.duplicateCount || 0,
            autoPopulated: res.autoPopulatedCount || 0,
            imported: lastImportCounts.imported || 0
          };
          selectedPreviewRows = new Set(previewRows.filter((r) => r.status !== "INVALID").map((r) => r.rowNum));
          out.innerHTML = `<div class="vm2-hint" style="color:#0369a1;"><strong>${mode === "autopopulate" ? "Auto-Populated & Revalidated" : "Validated"}:</strong> ${previewRows.length} rows (${res.autoPopulatedCount || 0} auto-enriched). Select eligible rows and click <strong>Import Selected</strong>.</div>`;
        }
        renderPreviewState();
      } catch (err) {
        out.innerHTML = `<div role="alert" style="padding:8px 10px;background:#fef2f2;border:1px solid #fca5a5;color:#b91c1c;border-radius:4px;font-size:12px;">${esc(err.message)}</div>`;
      } finally {
        importBusy = false;
        syncExcelButtons();
      }
    }

    async function refreshImportHistory() {
      const histEl = document.getElementById(`${uid}_impHist`);
      try {
        const res = await apiReq(`/api/vehicle-master-v2/import-history`);
        const hRows = Array.isArray(res.rows) ? res.rows : [];
        if (!hRows.length) { histEl.textContent = "No Excel imports yet."; return; }
        histEl.innerHTML = `<table class="vm2-table"><thead><tr><th>File</th><th>Mode</th><th>Rows</th><th>Added</th><th>Updated</th><th>Errors</th><th>By</th></tr></thead><tbody>` +
          hRows.slice(0, 8).map((h) => `<tr><td>${esc(h.file_name)}</td><td>${esc(h.import_mode)}</td><td>${h.total_rows}</td><td>${h.inserted_count}</td><td>${h.updated_count}</td><td>${h.error_count}</td><td>${esc(h.imported_by)}</td></tr>`).join("") +
          `</tbody></table>`;
      } catch { histEl.textContent = "History unavailable."; }
    }

    function openExcelModal() {
      xlsModal.hidden = false;
      syncExcelButtons();
      refreshImportHistory();
    }

    function handleExcelFile(fileObj) {
      if (!fileObj) return;
      pendingExcelName = fileObj.name || "upload.xlsx";
      const reader = new FileReader();
      reader.onload = () => {
        pendingExcelBase64 = String(reader.result || "");
        previewRows = [];
        selectedPreviewRows.clear();
        document.getElementById(`${uid}_dropLbl`).textContent = `Uploaded: ${pendingExcelName}`;
        syncExcelButtons();
        runExcelAction("validate", false);
      };
      reader.readAsDataURL(fileObj);
    }

    // ==================== EVENT DELEGATION ====================
    root.addEventListener("click", async (ev) => {
      const tabBtn = ev.target.closest("[data-tab]");
      if (tabBtn) { setActiveTab(tabBtn.dataset.tab); return; }

      const openMiss = ev.target.closest("[data-open-miss]");
      if (openMiss) { openMissingModal(null, openMiss.dataset.openMiss); return; }

      const goFld = ev.target.closest("[data-go-field]");
      if (goFld) {
        missModal.hidden = true;
        switchView("entry");
        setActiveTab(goFld.dataset.goSec);
        const wrap = root.querySelector(`[data-fwrap="${goFld.dataset.goField}"]`);
        if (wrap) {
          wrap.scrollIntoView({ behavior: "smooth", block: "center" });
          wrap.classList.add("is-pulse");
          setTimeout(() => wrap.classList.remove("is-pulse"), 1800);
          wrap.querySelector("input, select, textarea")?.focus();
        }
        return;
      }

      const openMst = ev.target.closest("[data-open-mst]");
      if (openMst) {
        if (typeof window.openSupportingMasterTarget === "function") {
          window.openSupportingMasterTarget(openMst.dataset.openMst, { inSplit: false });
        }
        return;
      }

      const vBtn = ev.target.closest("[data-view]");
      if (vBtn) { switchView(vBtn.dataset.view); return; }

      // Searchable Multi-Select Dropdown actions (removable tags + master lookup + quick-create)
      const msRem = ev.target.closest("[data-ms-rem]");
      if (msRem && !readOnlyMode) {
        const fk = msRem.dataset.msRem;
        const val = msRem.dataset.msVal;
        formData[fk] = S.parseMultiList(formData[fk]).filter((x) => x.toLowerCase() !== val.toLowerCase());
        refreshMultiControl(fk);
        updateCompletionUI();
        return;
      }
      const msToggle = ev.target.closest("[data-msel-toggle]");
      if (msToggle && !readOnlyMode) {
        const fk = msToggle.dataset.mselToggle;
        if (activeMsel === fk) closeAllDropdowns();
        else openMultiDropdown(fk, root.querySelector(`[data-msel-inp="${fk}"]`)?.value || "");
        return;
      }
      const msBox = ev.target.closest("[data-msel-box]");
      if (msBox && !readOnlyMode && !ev.target.closest("[data-ms-rem]") && !ev.target.closest("[data-msel-toggle]")) {
        const fk = msBox.dataset.mselBox;
        const inp = msBox.querySelector(`[data-msel-inp="${fk}"]`);
        inp?.focus();
        openMultiDropdown(fk, inp?.value || "");
        return;
      }
      const msPick = ev.target.closest("[data-ms-pick]");
      if (msPick && !readOnlyMode) {
        const fk = msPick.dataset.msPick;
        const val = msPick.dataset.msVal;
        const list = S.parseMultiList(formData[fk]);
        const idx = list.findIndex((x) => x.toLowerCase() === val.toLowerCase());
        if (idx >= 0) list.splice(idx, 1);
        else list.push(val);
        formData[fk] = list;
        refreshMultiControl(fk);
        updateCompletionUI();
        openMultiDropdown(fk, "");
        root.querySelector(`[data-msel-inp="${fk}"]`)?.focus();
        return;
      }
      const msQc = ev.target.closest("[data-ms-qc]");
      if (msQc && !readOnlyMode) {
        const fk = msQc.dataset.msQc;
        closeAllDropdowns();
        if (typeof window.openQuickCreateMaster === "function") {
          const created = await window.openQuickCreateMaster(msQc.dataset.msTarget, { initialName: msQc.dataset.msText || "" });
          if (created) {
            lookupCache.clear();
            const newName = created.name || created.record_name || "";
            if (newName) {
              const list = S.parseMultiList(formData[fk]);
              if (!list.some((x) => x.toLowerCase() === newName.toLowerCase())) list.push(newName);
              formData[fk] = list;
            }
            refreshMultiControl(fk);
            updateCompletionUI();
          }
        }
        return;
      }
      if (ev.target.id === `${uid}_eqAddBtn` && !readOnlyMode) {
        const name = document.getElementById(`${uid}_eqName`)?.value.trim();
        if (!name) return;
        if (!Array.isArray(formData.vehicle_equipment)) formData.vehicle_equipment = [];
        formData.vehicle_equipment.push({
          name,
          serial_no: document.getElementById(`${uid}_eqSerial`)?.value.trim() || "",
          capability: document.getElementById(`${uid}_eqCap`)?.value.trim() || "",
          validity: document.getElementById(`${uid}_eqVal`)?.value || "",
          remarks: ""
        });
        rerenderPanels();
        updateCompletionUI();
        return;
      }
      const eqDel = ev.target.closest("[data-eq-del]");
      if (eqDel && !readOnlyMode) {
        formData.vehicle_equipment.splice(Number(eqDel.dataset.eqDel), 1);
        rerenderPanels();
        updateCompletionUI();
        return;
      }

      // Document Register actions
      if (ev.target.id === `${uid}_docHistToggle`) { showDocHistory = !showDocHistory; rerenderPanels(); return; }
      if (ev.target.id === `${uid}_dCancelRenew`) { renewingDoc = null; rerenderPanels(); return; }
      if (ev.target.id === `${uid}_dSaveBtn` && editingPk) {
        const btn = ev.target;
        btn.disabled = true;
        try {
          const dtSel = document.getElementById(`${uid}_dType`);
          const docType = dtSel.value;
          const docTypeName = dtSel.options[dtSel.selectedIndex]?.text || docType;
          const payload = {
            doc_type: docType,
            doc_type_name: docTypeName,
            doc_number: document.getElementById(`${uid}_dNum`).value.trim(),
            issuing_authority: document.getElementById(`${uid}_dAuth`).value.trim(),
            issue_date: document.getElementById(`${uid}_dIssue`).value,
            expiry_date: document.getElementById(`${uid}_dExpiry`).value,
            remarks: document.getElementById(`${uid}_dRem`).value.trim(),
            previous_doc_id: renewingDoc?.doc_id || null,
            file_name: pendingDocFile?.name || "",
            file_mime: pendingDocFile?.type || "",
            file_size: pendingDocFile?.size || 0,
            file_base64: pendingDocFile?.base64 || ""
          };
          await apiReq(`/api/vehicle-master-v2/records/${editingPk}/documents`, { method: "POST", body: payload });
          renewingDoc = null;
          pendingDocFile = null;
          showMsg("Document saved to register.");
          await loadVehicleDocs(editingPk);
        } catch (err) {
          showMsg(err.message, true);
        } finally {
          btn.disabled = false;
        }
        return;
      }
      const docRenew = ev.target.closest("[data-doc-renew]");
      if (docRenew) {
        const d = currentDocs.find((x) => x.doc_id === Number(docRenew.dataset.docRenew));
        if (d) { renewingDoc = d; rerenderPanels(); document.getElementById(`${uid}_dType`).value = d.doc_type; }
        return;
      }
      const docVerify = ev.target.closest("[data-doc-verify]");
      if (docVerify && editingPk) {
        try {
          await apiReq(`/api/vehicle-master-v2/records/${editingPk}/documents/${docVerify.dataset.docVerify}/verify`, { method: "PUT", body: { verification_status: "VERIFIED" } });
          showMsg("Document marked as VERIFIED.");
          await loadVehicleDocs(editingPk);
        } catch (err) { showMsg(err.message, true); }
        return;
      }
      const docView = ev.target.closest("[data-doc-view]");
      if (docView && editingPk) {
        try {
          const blob = await apiReq(`/api/vehicle-master-v2/records/${editingPk}/documents/${docView.dataset.docView}/download?inline=1`, { blob: true });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.target = "_blank"; a.rel = "noopener"; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (err) { showMsg(err.message, true); }
        return;
      }
      const docDl = ev.target.closest("[data-doc-dl]");
      if (docDl && editingPk) {
        const d = currentDocs.find((x) => x.doc_id === Number(docDl.dataset.docDl));
        try {
          const blob = await apiReq(`/api/vehicle-master-v2/records/${editingPk}/documents/${docDl.dataset.docDl}/download`, { blob: true });
          downloadBlob(blob, d?.file_name || "vehicle_document");
        } catch (err) { showMsg(err.message, true); }
        return;
      }

      // Lookup controls
      const clrLkp = ev.target.closest("[data-lkp-clr]");
      if (clrLkp) {
        const k = clrLkp.dataset.lkpClr;
        formData[k] = ""; formData[`${k}_id`] = ""; formData[`${k}_code`] = "";
        if (formData._auto_populated) delete formData._auto_populated[k];
        const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
        if (inp) inp.value = "";
        closeAllDropdowns();
        updateCompletionUI();
        return;
      }
      const openLkp = ev.target.closest("[data-lkp-open]");
      if (openLkp) {
        if (typeof window.openSupportingMasterTarget === "function") {
          window.openSupportingMasterTarget(openLkp.dataset.lkpOpen, { inSplit: false });
        }
        return;
      }
      const pick = ev.target.closest("[data-pick-key]");
      if (pick) {
        const k = pick.dataset.pickKey;
        const pickedRec = (lookupCache.get(S.BY_KEY[k]?.lookup) || []).find((r) => String(r.id) === String(pick.dataset.pickId));
        formData[k] = pick.dataset.pickName;
        formData[`${k}_id`] = pick.dataset.pickId;
        formData[`${k}_code`] = pick.dataset.pickCode;
        if (formData._auto_populated) delete formData._auto_populated[k];
        const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
        if (inp) inp.value = pick.dataset.pickName;
        closeAllDropdowns();
        await autoPopulateFromPickedLookup(k, pickedRec);
        updateCompletionUI();
        return;
      }
      const qc = ev.target.closest("[data-qc-key]");
      if (qc) {
        const k = qc.dataset.qcKey;
        closeAllDropdowns();
        if (typeof window.openQuickCreateMaster === "function") {
          const created = await window.openQuickCreateMaster(qc.dataset.qcTarget, { initialName: qc.dataset.qcText || "" });
          if (created) {
            lookupCache.clear();
            formData[k] = created.name || created.record_name || "";
            formData[`${k}_id`] = String(created.id || created.record_id || "");
            formData[`${k}_code`] = created.code || created.record_code || "";
            const inp = root.querySelector(`[data-lkp-inp="${k}"]`);
            if (inp) inp.value = formData[k];
            updateCompletionUI();
          }
        }
        return;
      }

      // Register sorting & row actions
      const sortTh = ev.target.closest("[data-sort]");
      if (sortTh) {
        const s = sortTh.dataset.sort;
        if (sortBy === s) sortDir = sortDir === "asc" ? "desc" : "asc";
        else { sortBy = s; sortDir = "asc"; }
        loadRegister(true);
        return;
      }
      const rowMiss = ev.target.closest("[data-row-miss]");
      if (rowMiss) {
        const rec = rows.find((r) => r.vehicle_pk === Number(rowMiss.dataset.rowMiss));
        if (rec) openMissingModal(rec, "all");
        return;
      }
      const rowAudit = ev.target.closest("[data-row-audit]");
      if (rowAudit) {
        const rec = rows.find((r) => r.vehicle_pk === Number(rowAudit.dataset.rowAudit));
        if (rec) openAuditModal(rec.vehicle_pk, rec.reg_no);
        return;
      }
      const rowDocs = ev.target.closest("[data-row-docs]");
      if (rowDocs) {
        const rec = rows.find((r) => r.vehicle_pk === Number(rowDocs.dataset.rowDocs));
        if (rec) {
          editingPk = rec.vehicle_pk; readOnlyMode = false;
          formData = Object.assign(buildDefaultData(), rec.data || {});
          hydrateFormUI(); switchView("entry"); setActiveTab("docs_audit");
          await loadVehicleDocs(rec.vehicle_pk);
          document.getElementById(`${uid}_docPanel`)?.scrollIntoView({ behavior: "smooth" });
        }
        return;
      }
      const viewRecBtn = ev.target.closest("[data-view-rec]");
      if (viewRecBtn) {
        const rec = rows.find((r) => r.vehicle_pk === Number(viewRecBtn.dataset.viewRec));
        if (rec) {
          editingPk = rec.vehicle_pk; readOnlyMode = true;
          formData = Object.assign(buildDefaultData(), rec.data || {});
          hydrateFormUI(); switchView("entry");
          await loadVehicleDocs(rec.vehicle_pk);
          showMsg(`Viewing ${rec.reg_no} (Read-only). Click Edit from Register to modify.`);
        }
        return;
      }
      const editBtn = ev.target.closest("[data-edit]");
      if (editBtn) {
        const rec = rows.find((r) => r.vehicle_pk === Number(editBtn.dataset.edit));
        if (rec) {
          editingPk = rec.vehicle_pk; readOnlyMode = false;
          formData = Object.assign(buildDefaultData(), rec.data || {});
          hydrateFormUI(); switchView("entry");
          await loadVehicleDocs(rec.vehicle_pk);
        }
        return;
      }
      const delBtn = ev.target.closest("[data-del]");
      if (delBtn) {
        const id = Number(delBtn.dataset.del);
        const rec = rows.find((r) => r.vehicle_pk === id);
        const ok = window.erpBulkSelect?.confirmDelete
          ? await window.erpBulkSelect.confirmDelete({ title: `Delete ${rec?.reg_no || "Vehicle"}`, count: 1 })
          : false;
        if (!ok) return;
        try {
          await apiReq(`/api/vehicle-master-v2/records/${id}?confirm=1`, { method: "DELETE" });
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
            : false;
          if (!ok) return;
          try {
            const res = await apiReq(`/api/vehicle-master-v2/bulk-delete`, { method: "POST", body: { ids, confirm: true } });
            selectedIds.clear();
            showMsg(`Deleted ${res.deleted || 0} vehicle(s).${res.blocked?.length ? ` Blocked: ${res.blocked.join(", ")}` : ""}`);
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

      if (activeDd && !ev.target.closest(".vm2-lkp-wrap")) closeAllDropdowns();
      if (activeMsel && !ev.target.closest(".vm2-msel")) closeAllDropdowns();
    });

    root.addEventListener("input", (ev) => {
      const k = ev.target.dataset?.inp;
      if (k) {
        formData[k] = ev.target.value;
        if (formData._auto_populated) delete formData._auto_populated[k];
        if (k === "gvw_kg" || k === "unladen_weight_kg" || k === "body_length_ft" || k === "body_width_ft" || k === "body_height_ft") autoCalcHelpers();
        updateCompletionUI();
        return;
      }
      const lk = ev.target.dataset?.lkpInp;
      if (lk) {
        formData[lk] = ev.target.value;
        formData[`${lk}_id`] = ""; formData[`${lk}_code`] = "";
        if (formData._auto_populated) delete formData._auto_populated[lk];
        openDropdown(lk, ev.target.value);
        updateCompletionUI();
        return;
      }
      const msk = ev.target.dataset?.mselInp;
      if (msk) {
        openMultiDropdown(msk, ev.target.value);
      }
    });

    root.addEventListener("focusin", (ev) => {
      const lk = ev.target.dataset?.lkpInp;
      if (lk) openDropdown(lk, ev.target.value);
      const msk = ev.target.dataset?.mselInp;
      if (msk) openMultiDropdown(msk, ev.target.value);
    });

    root.addEventListener("change", (ev) => {
      if (ev.target.id === `${uid}_dFile` && ev.target.files?.[0]) {
        const f = ev.target.files[0];
        if (f.size > 3 * 1024 * 1024) { showMsg("File exceeds 3 MB limit.", true); ev.target.value = ""; return; }
        const rd = new FileReader();
        rd.onload = () => { pendingDocFile = { name: f.name, type: f.type, size: f.size, base64: String(rd.result || "") }; };
        rd.readAsDataURL(f);
        return;
      }
      if (ev.target.dataset?.pchk) {
        const rn = Number(ev.target.dataset.pchk);
        if (ev.target.checked) selectedPreviewRows.add(rn);
        else selectedPreviewRows.delete(rn);
        renderPreviewState();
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
      const selK = ev.target.dataset?.inp;
      if (selK) { formData[selK] = ev.target.value; updateCompletionUI(); }
      if (ev.target.id === `${uid}_fStatus`) loadRegister();
    });

    // Direct buttons
    document.getElementById(`${uid}_bannerX`).onclick = () => { banner.hidden = true; };
    document.getElementById(`${uid}_newBtn`).onclick = () => { resetForm(); switchView("entry"); };
    document.getElementById(`${uid}_clearBtn`).onclick = () => resetForm();
    document.getElementById(`${uid}_saveBtn`).onclick = () => saveVehicle();
    document.getElementById(`${uid}_saveDraftBtn`).onclick = () => saveVehicle("DRAFT");
    document.getElementById(`${uid}_missOpenBtn`).onclick = () => openMissingModal(null, "all");
    document.getElementById(`${uid}_missClose`).onclick = () => { missModal.hidden = true; };
    document.getElementById(`${uid}_auditBtn`).onclick = () => { if (editingPk) openAuditModal(editingPk, formData.reg_no); };
    document.getElementById(`${uid}_auditClose`).onclick = () => { auditModal.hidden = true; };
    document.getElementById(`${uid}_xlsBtn`).onclick = () => openExcelModal();
    document.getElementById(`${uid}_xlsClose`).onclick = () => { xlsModal.hidden = true; };
    document.getElementById(`${uid}_printBtn`).onclick = () => window.print();
    document.getElementById(`${uid}_refreshBtn`).onclick = () => loadRegister();
    document.getElementById(`${uid}_metaToggleBtn`).onclick = () => { showAdvancedMeta = !showAdvancedMeta; syncMetaPanel(); };
    document.getElementById(`${uid}_tbMissBtn`).onclick = () => openMissingModal(null, "all");
    document.getElementById(`${uid}_tbValidateBtn`).onclick = () => {
      const comp = S.evaluateCompletion(formData, { documents: currentDocs });
      updateCompletionUI();
      if (comp.mandatoryMissing > 0 || comp.invalidCount > 0) {
        showMsg(`Validation found ${comp.mandatoryMissing} mandatory missing and ${comp.invalidCount} invalid field(s).`, true);
        openMissingModal(null, "mandatory");
      } else {
        showMsg(`Validation passed — ${comp.completed}/${comp.applicable} applicable fields complete (${comp.pct}%).`);
      }
    };
    document.getElementById(`${uid}_tbAutoPopBtn`).onclick = async () => {
      autoCalcHelpers();
      const targets = ["vehicle_variant", "vehicle_model", "vehicle_type"];
      let filled = 0;
      for (const k of targets) {
        const val = String(formData[k] || "").trim();
        if (!val || !S.BY_KEY[k]?.lookup) continue;
        const recs = await fetchLookup(S.BY_KEY[k].lookup);
        const match = recs.find((r) => String(r.name || "").toLowerCase() === val.toLowerCase());
        if (match?.meta) {
          await autoPopulateFromPickedLookup(k, match);
          filled++;
        }
      }
      updateCompletionUI();
      showMsg(filled ? "Auto-populated linked classification & calculated capacity fields." : "Calculated Payload & Cargo Volume where inputs are available.");
    };
    document.getElementById(`${uid}_selAllBtn`).onclick = () => { rows.forEach((r) => selectedIds.add(r.vehicle_pk)); renderRegisterTable(); };
    document.getElementById(`${uid}_deselAllBtn`).onclick = () => { selectedIds.clear(); renderRegisterTable(); };

    const downloadExport = async (scope, ids = []) => {
      try {
        const blob = scope === "selected"
          ? await apiReq(`/api/vehicle-master-v2/excel/export`, { method: "POST", body: { scope: "selected", ids }, blob: true })
          : await apiReq(`/api/vehicle-master-v2/excel/export?scope=${scope}&q=${encodeURIComponent(document.getElementById(`${uid}_q`).value.trim())}&status=${encodeURIComponent(document.getElementById(`${uid}_fStatus`).value)}`, { blob: true });
        downloadBlob(blob, `VHC-01_Vehicles_${scope}.xlsx`);
      } catch (err) { showMsg(err.message, true); }
    };
    document.getElementById(`${uid}_tbExpBtn`).onclick = () => downloadExport("all");
    document.getElementById(`${uid}_tbTplBtn`).onclick = async () => {
      try { downloadBlob(await apiReq(`/api/vehicle-master-v2/excel/template?mode=blank`, { blob: true }), `VHC-01_Vehicle_Master_Blank_Template.xlsx`); }
      catch (err) { showMsg(err.message, true); }
    };
    document.getElementById(`${uid}_dlAllBtn`).onclick = () => downloadExport("all");
    document.getElementById(`${uid}_dlIncBtn`).onclick = () => downloadExport("incomplete");
    document.getElementById(`${uid}_dlSelBtn`).onclick = () => { if (!selectedIds.size) { showMsg("Select at least one vehicle.", true); return; } downloadExport("selected", [...selectedIds]); };

    // Excel Center buttons
    document.getElementById(`${uid}_xDlTplBlank`).onclick = async () => {
      try { downloadBlob(await apiReq(`/api/vehicle-master-v2/excel/template?mode=blank`, { blob: true }), `VHC-01_Vehicle_Master_Blank_Template.xlsx`); }
      catch (err) { showMsg(err.message, true); }
    };
    document.getElementById(`${uid}_xDlTplSample`).onclick = async () => {
      try { downloadBlob(await apiReq(`/api/vehicle-master-v2/excel/template?mode=sample`, { blob: true }), `VHC-01_Vehicle_Master_Sample_Template.xlsx`); }
      catch (err) { showMsg(err.message, true); }
    };
    document.getElementById(`${uid}_xExpReg`).onclick = () => downloadExport("all");
    document.getElementById(`${uid}_xExpSel`).onclick = () => { if (!selectedIds.size) { showMsg("Select vehicles in Register first.", true); return; } downloadExport("selected", [...selectedIds]); };
    document.getElementById(`${uid}_xDlInc`).onclick = () => downloadExport("incomplete");
    document.getElementById(`${uid}_xDlErr`).onclick = async () => {
      try { downloadBlob(await apiReq(`/api/vehicle-master-v2/excel/error-report`, { method: "POST", body: { errors: lastImportErrors }, blob: true }), `VHC-01_Import_Errors.xlsx`); }
      catch (err) { showMsg(err.message, true); }
    };
    document.getElementById(`${uid}_xValidate`).onclick = () => runExcelAction("validate", false);
    document.getElementById(`${uid}_xAutoPop`).onclick = () => runExcelAction("autopopulate", true);
    document.getElementById(`${uid}_xImportSel`).onclick = () => runExcelAction("commit", true);
    document.getElementById(`${uid}_xRemSel`).onclick = () => {
      previewRows = previewRows.filter((r) => !selectedPreviewRows.has(r.rowNum));
      selectedPreviewRows.clear();
      renderPreviewState();
    };
    document.getElementById(`${uid}_xClearPrev`).onclick = () => {
      pendingExcelBase64 = ""; pendingExcelName = "";
      previewRows = []; selectedPreviewRows.clear(); lastImportErrors = [];
      lastImportCounts = { valid: 0, invalid: 0, warnings: 0, duplicates: 0, autoPopulated: 0, imported: lastImportCounts.imported || 0 };
      document.getElementById(`${uid}_dropLbl`).textContent = "Upload Excel: Drop .xlsx file here or click to choose";
      document.getElementById(`${uid}_impOut`).innerHTML = "";
      document.getElementById(`${uid}_xlsFile`).value = "";
      renderPreviewState();
    };

    const drop = document.getElementById(`${uid}_drop`);
    const fileInp = document.getElementById(`${uid}_xlsFile`);
    drop.onclick = () => fileInp.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("is-over"); };
    drop.ondragleave = () => drop.classList.remove("is-over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("is-over"); handleExcelFile(e.dataTransfer?.files?.[0]); };
    fileInp.onchange = () => handleExcelFile(fileInp.files?.[0]);

    let qTimer;
    ["q", "fCategory", "fOwnership"].forEach((idSuffix) => {
      document.getElementById(`${uid}_${idSuffix}`)?.addEventListener("input", () => {
        clearTimeout(qTimer); qTimer = setTimeout(() => loadRegister(), 220);
      });
    });

    const closeBtn = document.getElementById(`${uid}_closeBtn`);
    if (closeBtn) closeBtn.onclick = () => opts.onClose?.();

    window.addEventListener("erp:master-updated", () => lookupCache.clear());

    if (window.erpShortcuts?.register) {
      window.erpShortcuts.register("VHC-01", root, {
        showStrip: true,
        closeDropdown: () => { if (!activeDd && !activeMsel) return false; closeAllDropdowns(); return true; },
        closeModal: () => {
          if (!missModal.hidden) { missModal.hidden = true; return true; }
          if (!auditModal.hidden) { auditModal.hidden = true; return true; }
          if (!xlsModal.hidden) { xlsModal.hidden = true; return true; }
          return false;
        },
        onEscape: () => { if (view === "entry") { switchView("register"); return true; } return false; },
        items: [
          { combo: "F4", label: "Entry", run: () => switchView("entry") },
          { combo: "F5", label: "Register", run: () => { switchView("register"); loadRegister(); } },
          { combo: "F2", label: "New", run: () => { resetForm(); switchView("entry"); } },
          { combo: "Ctrl+S", label: "Save", when: () => view === "entry" && !readOnlyMode, run: () => saveVehicle() },
          { combo: "Alt+I", label: "Excel", run: () => openExcelModal() }
        ]
      });
    }

    // Boot: load company meta (for hidden Info/Meta panel) & pre-warm multi-select master lookups
    apiReq(`/api/vehicle-master-v2/meta`).then((m) => {
      activeCompanyName = m.company_name || "";
      canDelete = m.can_delete !== false;
      if (!editingPk) { formData.company_name = activeCompanyName; syncMetaPanel(); }
    }).catch(() => {});

    Promise.all([
      fetchLookup("vehicle_goods_type"),
      fetchLookup("loading_type"),
      fetchLookup("unloading_type")
    ]).then(([goods, loadM, unloadM]) => {
      if (goods.length) multiOptionsCache.set("suitable_cargo_types", goods.filter((r) => r.status !== "INACTIVE").map((r) => r.name));
      if (loadM.length) multiOptionsCache.set("supported_loading_methods", loadM.filter((r) => r.status !== "INACTIVE").map((r) => r.name));
      if (unloadM.length) multiOptionsCache.set("supported_unloading_methods", unloadM.filter((r) => r.status !== "INACTIVE").map((r) => r.name));
    }).catch(() => {});

    // Mount & sync global 6-layout switcher (Excel, SAP Fiori, Simple Clean, Tally Classic, Zoho Compact, Ultra-Dense)
    const fcn = window.erpFormCompletionNav;
    if (fcn?.applyFormLayout && fcn?.getSavedLayout) {
      fcn.applyFormLayout(fcn.getSavedLayout());
      if (fcn.injectLayoutSwitchers) fcn.injectLayoutSwitchers(root);
    }

    syncMetaPanel();
    updateCompletionUI();
    loadRegister(true);
  }

  window.erpVehicleMasterV2 = { open, render };
})();
