/* ============================================================================
   RAJA ERP — LDM-01 LEAD MANAGEMENT (Uniform Master Shell)
   - Matches exact .smx-* / .erp-uni-* design of RAJA ERP Standard Masters
   - Exact 12-field form with Searchable + Addable LSM-01 & ETP-01 (Group 03)
   - ZERO manual duplicate check button or upload mode choice:
       ERP automatically separates New / Duplicate / Possible / Rejected!
   - Full Multiple Select + Delete Selected + Clear Tab on all register tabs
   ============================================================================ */
(function () {
  "use strict";

  const LAYOUT_OPTIONS = [
    { key: "excel", label: "Excel Sheet" },
    { key: "sap", label: "SAP Fiori Horizon" },
    { key: "simple", label: "Simple Clean" },
    { key: "tally", label: "Tally Classic" },
    { key: "zoho", label: "Zoho Compact (1-Col)" },
    { key: "dense", label: "Ultra-Dense (3-Col)" }
  ];

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function getSavedLayout() {
    if (window.erpFormCompletionNav?.getSavedLayout) return window.erpFormCompletionNav.getSavedLayout();
    try {
      const k = localStorage.getItem("raja_erp_form_layout");
      return LAYOUT_OPTIONS.some((o) => o.key === k) ? k : "excel";
    } catch { return "excel"; }
  }

  function applyLayout(key) {
    if (window.erpFormCompletionNav?.applyFormLayout) return window.erpFormCompletionNav.applyFormLayout(key);
    const valid = LAYOUT_OPTIONS.some((o) => o.key === key) ? key : "excel";
    document.documentElement.setAttribute("data-erp-layout", valid);
    try { localStorage.setItem("raja_erp_form_layout", valid); } catch {}
    document.querySelectorAll(".erp-uni-layout-sel").forEach((s) => { if (s.value !== valid) s.value = valid; });
    return valid;
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || "");
        resolve(s.includes(",") ? s.split(",").pop() : s);
      };
      reader.onerror = () => reject(new Error("Could not read Excel file."));
      reader.readAsDataURL(file);
    });
  }

  function mountLdmLeads(opts = {}) {
    const getCid = typeof opts.cid === "function" ? opts.cid : () => Number(document.documentElement.dataset.activeCompanyId || 0);
    const activeCid = () => Number(getCid() || 1);
    const doFetch = window.erpPreviewDemo?.fetch || window.fetch.bind(window);

    let host = opts.host || null;
    if (!host && window.erpWindowManager?.mount) {
      host = window.erpWindowManager.mount("LDM-01", {
        title: "CRM · LEAD MANAGEMENT (LDM-01)",
        tcode: "LDM-01",
        module: "CRM",
        fresh: true,
        inSplit: Boolean(opts.inSplit),
        onClose: opts.onClose
      });
    }
    if (!host) return;

    const state = {
      tab: opts.initialTab || "entry", // entry | upload | register | duplicates | rejected
      sources: [],
      enquiryTypes: [],
      counts: { active: 0, duplicate: 0, rejected: 0 },
      rows: [],
      selectedIds: new Set(),
      filters: { q: "", source_code: "", enquiry_type_code: "" },
      draft: emptyDraft(),
      alert: null,
      editingId: null,
      upload: { fileBase64: "", fileName: "", preview: null, activeBucket: "new" },
      statusMsg: "",
      statusKind: "info"
    };

    function emptyDraft() {
      return {
        lead_code: "",
        source_code: "",
        source_name: "",
        source_record_ref: "",
        business_name: "",
        contact_person: "",
        mobile_number: "",
        email_id: "",
        address: "",
        enquiry_type_code: "ENQ-010",
        enquiry_type_name: "Requirement Not Identified",
        collection_date: new Date().toISOString().slice(0, 10),
        remarks: ""
      };
    }

    async function apiJson(url, reqOpts = {}) {
      const headers = Object.assign({ "x-company-id": String(activeCid()) }, reqOpts.headers || {});
      if (reqOpts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
      const resp = await doFetch(url, Object.assign({}, reqOpts, { headers, credentials: "same-origin" }));
      const rawText = await resp.text().catch(() => "");
      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; } catch {}
      if (!resp.ok || data.success === false) {
        const rawErr = data.error || data.message || "";
        const fallbackMsg = rawText && rawText.length < 240 && !/^\s*</.test(rawText)
          ? rawText.trim()
          : `Request failed (HTTP ${resp.status})`;
        const detail = rawErr || fallbackMsg;
        const msg = resp.ok || new RegExp(`HTTP\\s+${resp.status}`, "i").test(detail)
          ? detail
          : `HTTP ${resp.status}: ${detail}`;
        const err = new Error(msg);
        err.status = resp.status;
        err.data = data;
        throw err;
      }
      return data;
    }

    async function downloadFile(url, filename, postBody = null) {
      try {
        const headers = { "x-company-id": String(activeCid()) };
        const reqOpts = { method: postBody ? "POST" : "GET", headers, credentials: "same-origin" };
        if (postBody) {
          headers["Content-Type"] = "application/json";
          reqOpts.body = JSON.stringify(postBody);
        }
        const resp = await doFetch(url, reqOpts);
        if (!resp.ok) throw new Error(`Download failed (${resp.status})`);
        const blob = await resp.blob();
        const a = document.createElement("a");
        const u = URL.createObjectURL(blob);
        a.href = u;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 2000);
      } catch (e) { setStatus(e.message, "error"); }
    }

    function setStatus(msg, kind = "info") {
      state.statusMsg = msg || "";
      state.statusKind = kind;
      const el = host.querySelector("#ldm4Status");
      if (!el) return;
      if (!msg) { el.hidden = true; el.innerHTML = ""; return; }
      el.hidden = false;
      el.className = `ldm4-notice is-${kind}`;
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="ldm4-btn is-xs" id="ldm4StatusX">×</button>`;
      el.querySelector("#ldm4StatusX")?.addEventListener("click", () => setStatus(""));
    }

    async function loadMeta() {
      const d = await apiJson("/api/ldm-leads/meta");
      state.sources = d.sources || [];
      state.enquiryTypes = d.enquiryTypes || [];
      state.counts = d.counts || { active: 0, duplicate: 0, rejected: 0 };
    }

    async function loadList(statusName) {
      const qs = new URLSearchParams({ status: statusName });
      if (state.filters.q) qs.set("q", state.filters.q);
      if (state.filters.source_code) qs.set("source_code", state.filters.source_code);
      if (state.filters.enquiry_type_code) qs.set("enquiry_type_code", state.filters.enquiry_type_code);
      const d = await apiJson(`/api/ldm-leads?${qs.toString()}`);
      state.rows = d.leads || [];
      state.selectedIds.clear();
      if (d.counts) state.counts = d.counts;
    }

    function closeModal() { document.getElementById("ldm4Modal")?.remove(); }

    function rescanMissingBadges() {
      try { window.erpMissingTracker?.rescan?.(host); } catch {}
      try {
        window.requestAnimationFrame(() => {
          try { window.erpMissingTracker?.rescan?.(host); } catch {}
        });
      } catch {}
    }

    function formatDeleteResult(res, fallbackPrefix) {
      const deletedCount = Number(res.deletedCount ?? res.deleted ?? 0);
      const skipped = Number(res.skippedBlockedCount || 0);
      const codes = Array.isArray(res.blockedLeadCodes) && res.blockedLeadCodes.length
        ? `: ${res.blockedLeadCodes.slice(0, 6).join(", ")}${res.blockedLeadCodes.length > 6 ? `, +${res.blockedLeadCodes.length - 6} more` : ""}`
        : "";
      if (skipped > 0) {
        return {
          kind: deletedCount > 0 ? "warn" : "error",
          msg: `${fallbackPrefix} ${deletedCount} lead(s) deleted; ${skipped} skipped (linked to Field Visits / Enquiries${codes}).`
        };
      }
      return {
        kind: "success",
        msg: res.message || `${fallbackPrefix} ${deletedCount} lead(s) deleted.`
      };
    }

    function openConfirmModal({ title, bodyText, confirmLabel, onConfirm }) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.style.zIndex = "320000";
      bg.innerHTML = `
        <div class="ldm4-modal" role="dialog" aria-modal="true" style="z-index:320001;">
          <div class="ldm4-modal-head"><h4>${esc(title)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <div class="ldm4-modal-body">
            <div>${esc(bodyText)}</div>
            <div id="cfErr" class="ldm4-notice is-error" style="margin-top:10px;border:1px solid #fca5a5;" hidden></div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
            <button type="button" class="ldm4-btn is-danger" id="cfYes">${esc(confirmLabel || "Delete")}</button>
          </div>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      const yesBtn = bg.querySelector("#cfYes");
      const errBox = bg.querySelector("#cfErr");
      yesBtn?.focus();
      yesBtn?.addEventListener("click", async () => {
        if (yesBtn.disabled) return;
        const origLabel = yesBtn.textContent;
        yesBtn.disabled = true;
        yesBtn.textContent = "Deleting...";
        if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
        try {
          await onConfirm();
          closeModal();
        } catch (err) {
          const statusPrefix = err?.status && !new RegExp(`HTTP\\s+${err.status}`, "i").test(String(err.message || ""))
            ? `HTTP ${err.status}: `
            : "";
          const msg = `${statusPrefix}${err?.message || "Delete failed."}`;
          if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
          setStatus(msg, "error");
          yesBtn.disabled = false;
          yesBtn.textContent = origLabel;
        }
      });
    }

    function openAddMasterModal({ title, codePlaceholder, codeLabel, nameLabel, initialName, showDescription, openFullLabel, onOpenFull, onSave }) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head"><h4>${esc(title)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <form id="amForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="amErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-grid" style="grid-template-columns:1fr;border:1px solid #cbd5e1;">
                <div class="ldm4-row"><label class="ldm4-lbl" for="amCode">${esc(codeLabel || "Code")}</label><div class="ldm4-ctrl"><input id="amCode" type="text" maxlength="40" placeholder="${esc(codePlaceholder || "Auto generated")}"></div></div>
                <div class="ldm4-row"><label class="ldm4-lbl" for="amName">${esc(nameLabel)} *</label><div class="ldm4-ctrl"><input id="amName" type="text" maxlength="120" value="${esc(initialName || "")}" placeholder="Enter name"></div></div>
                ${showDescription ? `<div class="ldm4-row"><label class="ldm4-lbl" for="amDesc">Description</label><div class="ldm4-ctrl"><textarea id="amDesc" maxlength="300" placeholder="Optional description"></textarea></div></div>` : ""}
              </div>
            </div>
            <div class="ldm4-modal-foot" style="justify-content:space-between;">
              <div>${openFullLabel ? `<button type="button" class="ldm4-btn is-xs" id="amOpenFull">${esc(openFullLabel)}</button>` : ""}</div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
                <button type="submit" class="ldm4-btn is-save" id="amSave">Save &amp; Select</button>
              </div>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      const errBox = bg.querySelector("#amErr");
      const saveBtn = bg.querySelector("#amSave");
      const showModalErr = (msg) => {
        if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
        setStatus(msg, "error");
      };
      bg.querySelector("#amOpenFull")?.addEventListener("click", () => {
        closeModal();
        if (typeof onOpenFull === "function") onOpenFull();
      });
      bg.querySelector("#amForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (saveBtn.disabled) return;
        const name = bg.querySelector("#amName").value.trim();
        const code = bg.querySelector("#amCode").value.trim().toUpperCase();
        const description = showDescription ? (bg.querySelector("#amDesc")?.value.trim() || "") : "";
        if (!name) {
          showModalErr(`${nameLabel} is required.`);
          bg.querySelector("#amName")?.focus();
          return;
        }
        if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
        const origLabel = saveBtn.textContent;
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";
        try {
          await onSave({ code, name, description });
          closeModal();
        } catch (err) {
          showModalErr(err?.message || "Save failed.");
          saveBtn.disabled = false;
          saveBtn.textContent = origLabel;
        }
      });
      setTimeout(() => bg.querySelector("#amName")?.focus(), 20);
    }

    function render() {
      const layoutKey = getSavedLayout();
      const tabLabel = state.tab === "entry" ? (state.editingId ? `Edit Lead · ${state.draft.lead_code}` : "New Record | Lead ID: Auto | ACTIVE")
        : (state.tab === "upload" ? "Automatic Excel Import & Deduplication"
          : (state.tab === "duplicates" ? `Duplicate Leads: ${state.counts.duplicate}`
            : (state.tab === "rejected" ? `Rejected / Red Flags: ${state.counts.rejected}` : `Active Leads: ${state.counts.active}`)));

      host.innerHTML = `
        <section class="smx-shell ldm4-shell" data-form-code="LDM-01">
          <!-- 1. TOP NAVY BAR (Matches Standard Masters) -->
          <header class="smx-topbar">
            <div class="smx-title-group">
              <span class="smx-code">LDM-01</span>
              <h2>Lead Management</h2>
              <span class="smx-top-sep">|</span>
              <span class="smx-count">${state.counts.active} Active · ${state.counts.duplicate} Dup · ${state.counts.rejected} Rej</span>
            </div>
            <div class="smx-top-actions">
              <div class="smx-view-tabs" role="tablist">
                <button type="button" class="smx-vtab ${state.tab === "entry" ? "is-active" : ""}" data-tab="entry">[F4] Lead Entry</button>
                <button type="button" class="smx-vtab ${state.tab === "upload" ? "is-active" : ""}" data-tab="upload">Excel Upload</button>
                <button type="button" class="smx-vtab ${state.tab === "register" ? "is-active" : ""}" data-tab="register">[F5] Register (${state.counts.active})</button>
                <button type="button" class="smx-vtab is-dup ${state.tab === "duplicates" ? "is-active" : ""}" data-tab="duplicates">Duplicates (${state.counts.duplicate})</button>
                <button type="button" class="smx-vtab is-rej ${state.tab === "rejected" ? "is-active" : ""}" data-tab="rejected">Rejected (${state.counts.rejected})</button>
              </div>
              <button type="button" class="smx-btn-top is-close" id="ldm4CloseBtn">Close</button>
            </div>
          </header>

          <!-- 2. WHITE ZOHO SUB-HEADER (Matches Standard Masters) -->
          <div class="erp-uni-subheader">
            <div class="erp-uni-sub-left">
              <span class="erp-uni-breadcrumb">
                <span class="erp-uni-bc-grp">CRM</span>
                <span class="erp-uni-bc-sep">/</span>
                <span>LDM-01 Lead Management</span>
              </span>
              <span class="erp-uni-status-pill is-active">${esc(tabLabel)}</span>
            </div>
            <div class="erp-uni-sub-right">
              <label class="erp-uni-layout-wrap" title="Switch Form Layout">
                <span class="erp-uni-layout-lbl">Layout:</span>
                <select class="erp-uni-layout-sel" id="ldm4LayoutSel">
                  ${LAYOUT_OPTIONS.map((o) => `<option value="${esc(o.key)}" ${o.key === layoutKey ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                </select>
              </label>
              <button type="button" class="erp-uni-sub-btn" id="ldm4TplBtn">Excel Template</button>
              ${state.tab !== "register" ? `<button type="button" class="erp-uni-sub-btn is-back" data-tab="register">Back to Register</button>` : ""}
            </div>
          </div>

          <div id="ldm4Status" class="ldm4-notice is-${esc(state.statusKind)}" ${state.statusMsg ? "" : "hidden"}>
            ${state.statusMsg ? `<span>${esc(state.statusMsg)}</span><button type="button" class="ldm4-btn is-xs" id="ldm4StatusX">×</button>` : ""}
          </div>

          <div class="ldm4-body" id="ldm4Body"></div>

          <!-- 3. FIXED BOTTOM TALLY SHORTCUT BAR (Matches Standard Masters) -->
          <footer class="smx-footer erp-uni-shortcut-bar">
            <div class="erp-uni-sc-group">
              ${state.tab === "entry" ? `<button type="button" class="erp-uni-sc-btn is-primary" id="ldm4ScSave">[Ctrl+S] Save Lead</button><button type="button" class="erp-uni-sc-btn" id="ldm4ScClear">[Esc] Clear</button>` : ""}
              <button type="button" class="erp-uni-sc-btn" data-tab="entry">[F4] Lead Entry</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="register">[F5] Register</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="upload">Excel Upload</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="duplicates">Duplicates (${state.counts.duplicate})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="rejected">Rejected (${state.counts.rejected})</button>
            </div>
          </footer>
        </section>
      `;

      applyLayout(layoutKey);
      host.querySelector("#ldm4LayoutSel")?.addEventListener("change", (e) => applyLayout(e.target.value));
      host.querySelector("#ldm4StatusX")?.addEventListener("click", () => setStatus(""));
      host.querySelector("#ldm4TplBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      host.querySelector("#ldm4CloseBtn")?.addEventListener("click", () => window.erpWindowManager?.close?.("LDM-01"));

      host.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const t = btn.dataset.tab;
          state.tab = t;
          state.alert = null;
          state.selectedIds.clear();
          try {
            if (t === "register") await loadList("Active");
            else if (t === "duplicates") await loadList("Duplicate");
            else if (t === "rejected") await loadList("Rejected");
          } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });

      const body = host.querySelector("#ldm4Body");
      if (state.tab === "entry") renderEntryTab(body);
      else if (state.tab === "upload") renderUploadTab(body);
      else if (state.tab === "register") renderListTab(body, "Active");
      else if (state.tab === "duplicates") renderListTab(body, "Duplicate");
      else if (state.tab === "rejected") renderListTab(body, "Rejected");
    }

    // ---------- TAB 1: LEAD ENTRY (Exact 12 Fields, ZERO manual check button!) ----------
    function renderEntryTab(body) {
      const d = state.draft;
      body.innerHTML = `
        <div class="ldm4-form-wrap">
          ${state.alert ? `
            <div class="ldm4-alert">
              <strong>Possible Duplicate (Company Name Match):</strong> ${esc(state.alert.message)}
              <div class="ldm4-alert-actions">
                <button type="button" class="ldm4-btn is-warn is-xs" id="ldm4KeepSep">Keep Separate (Save to Register)</button>
                <button type="button" class="ldm4-btn is-danger is-xs" id="ldm4LogDup">Move to Duplicate Leads Tab</button>
                <button type="button" class="ldm4-btn is-xs" id="ldm4DismissAlert">Dismiss</button>
              </div>
            </div>
          ` : ""}
          <form id="ldm4EntryForm" autocomplete="off">
            <div class="ldm4-matrix-card">
              <div class="ldm4-matrix-head">
                <span>01 · Lead Entry Details (${state.editingId ? `Editing ${esc(d.lead_code)}` : "LDM-01"})</span>
                <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">ERP automatically checks duplicates &amp; red flags on Save</span>
              </div>
              <div class="ldm4-grid">
                <div class="ldm4-row">
                  <label class="ldm4-lbl">Lead ID</label>
                  <div class="ldm4-ctrl"><input type="text" value="${esc(d.lead_code || "Auto Generated")}" readonly></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fSrcInput" style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <span>Source ID *</span>
                    <button type="button" class="ldm4-btn is-xs" id="fSrcOpenLsmBtn" title="Open full LSM-01 Lead Source Master screen" style="padding:1px 6px;font-size:10px;line-height:1.3;">LSM-01 ↗</button>
                  </label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo">
                      <input id="fSrcInput" type="text" placeholder="Search SRC-001 or name..." value="${esc(d.source_code)}">
                      <button type="button" class="ldm4-btn is-xs" id="fSrcAddBtn" title="Quick-Create Lead Source (LSM-01)">+</button>
                      <div class="ldm4-combo-list" id="fSrcList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl">Source Name</label>
                  <div class="ldm4-ctrl"><input id="fSrcName" type="text" value="${esc(d.source_name)}" placeholder="Auto-populated" readonly></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fSrcRef">Source Record Reference</label>
                  <div class="ldm4-ctrl"><input id="fSrcRef" type="text" maxlength="180" value="${esc(d.source_record_ref)}" placeholder="Channel ID / Tender / RFQ ref"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fBiz">Customer / Company Name</label>
                  <div class="ldm4-ctrl"><input id="fBiz" type="text" maxlength="240" value="${esc(d.business_name)}" placeholder="Enter company name"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fPerson">Contact Person Name</label>
                  <div class="ldm4-ctrl"><input id="fPerson" type="text" maxlength="180" value="${esc(d.contact_person)}" placeholder="Enter person name"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fMobile">Mobile Number</label>
                  <div class="ldm4-ctrl"><input id="fMobile" type="tel" maxlength="30" value="${esc(d.mobile_number)}" placeholder="10-digit mobile number"></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fEmail">Email ID</label>
                  <div class="ldm4-ctrl"><input id="fEmail" type="email" maxlength="180" value="${esc(d.email_id)}" placeholder="Enter email"></div>
                </div>
                <div class="ldm4-row is-wide">
                  <label class="ldm4-lbl" for="fAddr">Address</label>
                  <div class="ldm4-ctrl"><textarea id="fAddr" maxlength="1500" placeholder="Enter available address">${esc(d.address)}</textarea></div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fEnqInput">Type of Enquiry</label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo">
                      <input id="fEnqInput" type="text" placeholder="Search enquiry type..." value="${esc(d.enquiry_type_name)}">
                      <button type="button" class="ldm4-btn is-xs" id="fEnqAddBtn" title="Open ETP-01 Enquiry Type Master (Group 03)">+</button>
                      <div class="ldm4-combo-list" id="fEnqList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-row">
                  <label class="ldm4-lbl" for="fDate">Lead Collection Date</label>
                  <div class="ldm4-ctrl"><input id="fDate" type="date" value="${esc(d.collection_date)}"></div>
                </div>
                <div class="ldm4-row is-wide">
                  <label class="ldm4-lbl" for="fRemarks">Remarks</label>
                  <div class="ldm4-ctrl"><textarea id="fRemarks" maxlength="1500" placeholder="Optional">${esc(d.remarks)}</textarea></div>
                </div>
              </div>
            </div>
          </form>
        </div>
      `;

      const syncDraft = () => {
        state.draft.source_record_ref = body.querySelector("#fSrcRef").value.trim();
        state.draft.business_name = body.querySelector("#fBiz").value.trim();
        state.draft.contact_person = body.querySelector("#fPerson").value.trim();
        state.draft.mobile_number = body.querySelector("#fMobile").value.trim();
        state.draft.email_id = body.querySelector("#fEmail").value.trim();
        state.draft.address = body.querySelector("#fAddr").value.trim();
        state.draft.collection_date = body.querySelector("#fDate").value;
        state.draft.remarks = body.querySelector("#fRemarks").value.trim();
      };

      // Source ID searchable + addable combo (LSM-01)
      const srcInput = body.querySelector("#fSrcInput");
      const srcList = body.querySelector("#fSrcList");
      const srcNameEl = body.querySelector("#fSrcName");
      const renderSrcList = () => {
        const q = srcInput.value.trim().toLowerCase();
        const items = state.sources.filter((s) => !q || s.source_code.toLowerCase().includes(q) || s.source_name.toLowerCase().includes(q));
        srcList.innerHTML = (items.length
          ? items.map((s) => `
          <div class="ldm4-combo-item" data-sc="${esc(s.source_code)}" data-sn="${esc(s.source_name)}">
            <strong class="ldm4-mono">${esc(s.source_code)}</strong><span>${esc(s.source_name)}</span>
          </div>
        `).join("")
          : `<div class="ldm4-combo-item" style="color:#64748b;pointer-events:none;">No active lead sources found in LSM-01</div>`)
          + `<div class="ldm4-combo-add" id="fSrcQuickAdd">+ Quick-Create Lead Source (LSM-01)</div>`;
        srcList.hidden = false;
        srcList.querySelectorAll(".ldm4-combo-item[data-sc]").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.source_code = el.dataset.sc;
            state.draft.source_name = el.dataset.sn;
            srcInput.value = el.dataset.sc;
            srcNameEl.value = el.dataset.sn;
            srcList.hidden = true;
            rescanMissingBadges();
          });
        });
        srcList.querySelector("#fSrcQuickAdd")?.addEventListener("mousedown", (e) => { e.preventDefault(); srcList.hidden = true; openAddSource(); });
      };
      srcInput.addEventListener("focus", renderSrcList);
      srcInput.addEventListener("input", () => {
        const val = srcInput.value.trim().toUpperCase();
        const exact = state.sources.find((s) => s.source_code.toUpperCase() === val);
        state.draft.source_code = val;
        state.draft.source_name = exact ? exact.source_name : "";
        srcNameEl.value = state.draft.source_name;
        renderSrcList();
        rescanMissingBadges();
      });
      srcInput.addEventListener("blur", () => setTimeout(() => { srcList.hidden = true; }, 160));
      body.querySelector("#fSrcAddBtn")?.addEventListener("click", openAddSource);
      body.querySelector("#fSrcOpenLsmBtn")?.addEventListener("click", (e) => {
        e.preventDefault();
        syncDraft();
        if (!canOpenMaster("MST_LEAD_SOURCE")) {
          setStatus("You do not have permission to open Lead Source Master (LSM-01).", "error");
          return;
        }
        openFullLeadSourceMaster();
      });

      function canOpenMaster(resourceCode) {
        const sec = window.erpSecurity;
        if (!sec || typeof sec.can !== "function") return true;
        if (typeof sec.isSuperAdmin === "function" && sec.isSuperAdmin()) return true;
        if (window.erpPreviewDemo?.active) return true;
        const mstTab = document.querySelector('.erp-nav-tab[data-module-code="MST"]');
        const hasMstTab = Boolean(mstTab && !mstTab.disabled && !mstTab.hidden);
        if (resourceCode === "MST_MODULE") {
          if (hasMstTab) return true;
          return Boolean(
            sec.can("MST_LEAD_SOURCE", "OPEN") ||
            sec.can("MST_LEAD_SOURCE", "ENTRY") ||
            sec.can("MST_LEAD_SOURCE", "VIEW") ||
            sec.can("MST_BRANCH", "OPEN") ||
            sec.can("MST_CUSTOMER", "OPEN")
          );
        }
        if (
          sec.can(resourceCode, "CREATE") ||
          sec.can(resourceCode, "ENTRY") ||
          sec.can(resourceCode, "OPEN") ||
          sec.can(resourceCode, "VIEW") ||
          sec.can(resourceCode, "EDIT")
        ) {
          return true;
        }
        if (resourceCode === "MST_LEAD_SOURCE") {
          return Boolean(
            hasMstTab ||
            sec.can("CRM_LEAD", "ENTRY") ||
            sec.can("CRM_LEAD", "CREATE") ||
            sec.can("CRM_LEAD", "VIEW") ||
            sec.can("CRM_LEAD_CHANNEL", "ENTRY") ||
            sec.can("CRM_LEAD_CHANNEL", "VIEW") ||
            sec.can("OPS_ENQUIRY", "ENTRY") ||
            sec.can("OPS_ENQUIRY", "VIEW")
          );
        }
        return hasMstTab;
      }

      async function refreshLinkedMasters(msg = "") {
        try {
          await loadMeta();
          // Re-sync selected Source Name strictly against refreshed Active LSM-01 records
          if (state.draft.source_code) {
            const matchedSrc = state.sources.find((s) => s.source_code.toUpperCase() === state.draft.source_code.toUpperCase());
            state.draft.source_name = matchedSrc ? matchedSrc.source_name : state.draft.source_name;
          }
          // Re-sync selected Enquiry Type strictly against refreshed Active ETP-01 records
          if (state.draft.enquiry_type_code) {
            const matchedEnq = state.enquiryTypes.find((e) => e.code.toUpperCase() === state.draft.enquiry_type_code.toUpperCase());
            if (matchedEnq) state.draft.enquiry_type_name = matchedEnq.name;
          }
          if (msg) setStatus(msg, "info");
          render();
          rescanMissingBadges();
        } catch {}
      }

      function openFullLeadSourceMaster() {
        const onLsmClose = () => {
          window.erpWindowManager?.close?.("LSM-01");
          refreshLinkedMasters("Lead Source list refreshed from LSM-01.");
        };
        if (typeof window.erpForms?.openLeadSourceMaster === "function") {
          window.erpForms.openLeadSourceMaster({
            forceSameTab: true,
            inSplit: Boolean(opts.inSplit),
            onClose: onLsmClose
          });
        } else if (typeof window.erpTcodeRouter?.open === "function") {
          window.erpTcodeRouter.open("LSM-01", { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
        } else if (typeof window.erpLeadSourceMaster === "function" && typeof opts.api === "function") {
          window.erpLeadSourceMaster({
            api: opts.api,
            cid: getCid,
            status: (msg, isErr) => setStatus(msg, isErr ? "error" : "info"),
            onClose: onLsmClose
          });
        } else {
          setStatus("Lead Source Master (LSM-01) is unavailable.", "error");
        }
      }

      function openAddSource() {
        syncDraft();
        if (!canOpenMaster("MST_LEAD_SOURCE")) {
          setStatus("You do not have permission to open Lead Source Master (LSM-01).", "error");
          return;
        }
        const typedRaw = srcInput?.value?.trim() || "";
        const prefillName = typedRaw && !/^SRC-\d+$/i.test(typedRaw) && !state.sources.some((s) => s.source_code.toUpperCase() === typedRaw.toUpperCase())
          ? typedRaw
          : "";
        openAddMasterModal({
          title: "Quick-Create Lead Source (LSM-01)",
          codeLabel: "Source ID",
          codePlaceholder: "Auto-generated (SRC-XXX)",
          nameLabel: "Source Name",
          initialName: prefillName,
          showDescription: true,
          openFullLabel: "Open Full LSM-01 ↗",
          onOpenFull: openFullLeadSourceMaster,
          async onSave({ code, name, description }) {
            const payload = {
              source_name: name,
              source_description: description
            };
            if (code) payload.source_code = code;
            const res = await apiJson("/api/ldm-leads/sources", {
              method: "POST",
              body: JSON.stringify(payload)
            });
            const item = res.item || res.source;
            if (!item || !item.source_code) {
              throw new Error("Server did not return the saved Lead Source record.");
            }
            await loadMeta();
            if (!state.sources.some((s) => s.source_code.toUpperCase() === item.source_code.toUpperCase())) {
              state.sources.push(item);
            }
            state.draft.source_code = item.source_code;
            state.draft.source_name = item.source_name;
            window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: "lead_source", record: item } }));
            setStatus(
              res.existing
                ? `Selected existing Active source ${item.source_code} — ${item.source_name}.`
                : `Created & selected ${item.source_code} — ${item.source_name} in LSM-01.`,
              "success"
            );
            render();
            rescanMissingBadges();
          }
        });
      }

      // Enquiry Type searchable combo (strictly Active ETP-01 records in Group 03)
      const enqInput = body.querySelector("#fEnqInput");
      const enqList = body.querySelector("#fEnqList");
      const renderEnqList = () => {
        const q = enqInput.value.trim().toLowerCase();
        const items = state.enquiryTypes.filter((e) => !q || e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));
        enqList.innerHTML = (items.length
          ? items.map((e) => `
          <div class="ldm4-combo-item" data-ec="${esc(e.code)}" data-en="${esc(e.name)}">
            <span>${esc(e.name)}</span><small class="ldm4-mono">${esc(e.code)}</small>
          </div>
        `).join("")
          : `<div class="ldm4-combo-item" style="color:#64748b;pointer-events:none;">No active enquiry types found in ETP-01</div>`)
          + `<div class="ldm4-combo-add" id="fEnqQuickAdd">+ Open ETP-01 Enquiry Type Master (Group 03)</div>`;
        enqList.hidden = false;
        enqList.querySelectorAll(".ldm4-combo-item[data-ec]").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.enquiry_type_code = el.dataset.ec;
            state.draft.enquiry_type_name = el.dataset.en;
            enqInput.value = el.dataset.en;
            enqList.hidden = true;
          });
        });
        enqList.querySelector("#fEnqQuickAdd")?.addEventListener("mousedown", (e) => { e.preventDefault(); enqList.hidden = true; openAddEnq(); });
      };
      enqInput.addEventListener("focus", renderEnqList);
      enqInput.addEventListener("input", () => {
        const val = enqInput.value.trim();
        const exact = state.enquiryTypes.find((e) => e.name.toLowerCase() === val.toLowerCase() || e.code.toUpperCase() === val.toUpperCase());
        state.draft.enquiry_type_code = exact ? exact.code : "";
        state.draft.enquiry_type_name = exact ? exact.name : val;
        renderEnqList();
      });
      enqInput.addEventListener("blur", () => setTimeout(() => { enqList.hidden = true; }, 160));
      body.querySelector("#fEnqAddBtn")?.addEventListener("click", openAddEnq);

      function openAddEnq() {
        syncDraft();
        if (!canOpenMaster("MST_MODULE")) {
          setStatus("You do not have permission to open Enquiry Type Master (ETP-01).", "error");
          return;
        }
        if (window.erpStdMasters?.open) {
          window.erpStdMasters.open("enquiry_type", {
            forceSameTab: true,
            onClose: () => refreshLinkedMasters("Enquiry Type list refreshed from ETP-01.")
          });
        } else if (window.erpTcodeRouter?.open) {
          window.erpTcodeRouter.open("ETP-01", { forceSameTab: true });
        } else {
          setStatus("Enquiry Type Master (ETP-01) is unavailable.", "error");
        }
      }

      const submitSave = async (extra = {}) => {
        syncDraft();
        try {
          if (state.editingId) {
            await apiJson(`/api/ldm-leads/${state.editingId}`, { method: "PUT", body: JSON.stringify(state.draft) });
            state.editingId = null;
            state.draft = emptyDraft();
            state.alert = null;
            await loadMeta();
            setStatus("Lead updated successfully.", "success");
            render();
            return;
          }
          const res = await apiJson("/api/ldm-leads", { method: "POST", body: JSON.stringify(Object.assign({ autoRoute: true }, state.draft, extra)) });
          await loadMeta();
          state.draft = emptyDraft();
          state.alert = null;
          if (res.autoRouted && res.bucket === "duplicate") {
            setStatus(`Duplicate auto-detected — sent to Duplicate Leads tab (${res.lead.lead_code}): ${res.message}`, "warn");
          } else if (res.autoRouted && res.bucket === "rejected") {
            setStatus(`Red Flag auto-detected — sent to Rejected tab (${res.lead.lead_code}): ${res.message}`, "error");
          } else {
            setStatus(`Saved ${res.lead.lead_code} to Lead Register.`, "success");
          }
          render();
        } catch (err) {
          if (err.data?.bucket === "possible") {
            state.alert = { bucket: "possible", message: err.message };
            render();
          } else {
            setStatus(err.message, "error");
          }
        }
      };

      body.querySelector("#ldm4EntryForm")?.addEventListener("submit", (e) => { e.preventDefault(); submitSave(); });
      host.querySelector("#ldm4ScSave")?.addEventListener("click", () => submitSave());
      host.querySelector("#ldm4ScClear")?.addEventListener("click", () => { state.editingId = null; state.draft = emptyDraft(); state.alert = null; render(); });
      body.querySelector("#ldm4KeepSep")?.addEventListener("click", () => submitSave({ confirm_possible: true }));
      body.querySelector("#ldm4LogDup")?.addEventListener("click", () => submitSave({ save_to_bucket: true }));
      body.querySelector("#ldm4DismissAlert")?.addEventListener("click", () => { state.alert = null; render(); });
    }

    // ---------- TAB 2: AUTOMATIC EXCEL UPLOAD (No mode/checkbox clutter!) ----------
    function renderUploadTab(body) {
      const up = state.upload;
      const pv = up.preview;
      const bucketRows = pv
        ? (up.activeBucket === "new" ? pv.newRows
          : (up.activeBucket === "duplicate" ? pv.duplicateRows
            : (up.activeBucket === "possible" ? pv.possibleRows : pv.rejectedRows)))
        : [];

      body.innerHTML = `
        <div class="ldm4-form-wrap">
          <div class="ldm4-matrix-card">
            <div class="ldm4-matrix-head">
              <span>Excel Upload · Automatic ERP Classification</span>
              <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">Just upload — ERP automatically separates New, Duplicate &amp; Red Flag rows</span>
            </div>
            <div style="padding:12px;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
                <button type="button" class="ldm4-btn is-primary" id="upDlTpl">1. Download Lead_Import_Template.xlsx</button>
                <button type="button" class="ldm4-btn is-save" id="upPickBtn">2. Upload Excel (.xlsx)</button>
                <input type="file" id="upFileInput" accept=".xlsx" hidden>
                ${up.fileName ? `<span class="ldm4-badge is-green">${esc(up.fileName)}</span>` : ""}
              </div>

              ${pv ? `
                <div class="ldm4-kpi-row">
                  <div class="ldm4-kpi"><span>Total Uploaded</span><strong>${pv.summary.totalUploaded}</strong></div>
                  <button type="button" class="ldm4-kpi is-green ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new"><span>New (Lead Register)</span><strong>${pv.summary.newCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-orange ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate"><span>Duplicates (Auto Tab)</span><strong>${pv.summary.duplicateCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-amber ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible"><span>Possible (Company Name)</span><strong>${pv.summary.possibleCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-red ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected"><span>Rejected (Red Flag)</span><strong>${pv.summary.rejectedCount}</strong></button>
                </div>

                <div class="ldm4-matrix-card">
                  <div class="ldm4-subtabs">
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new">New Records (${pv.summary.newCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate">Duplicate Leads (${pv.summary.duplicateCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible">Possible (${pv.summary.possibleCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected">Rejected (${pv.summary.rejectedCount})</button>
                    <span style="flex:1 1 auto;"></span>
                    ${bucketRows.length ? `<button type="button" class="ldm4-btn is-xs" id="upDlBucketBtn" style="margin:3px;">Export Tab .xlsx</button>` : ""}
                    <button type="button" class="ldm4-btn is-save" id="upCommitBtn" style="margin:3px;">Save All to ERP Tabs</button>
                  </div>
                  <div class="ldm4-tbl-wrap" style="max-height:420px;">
                    <table class="ldm4-table">
                      <thead>
                        <tr><th>Row</th><th>Source ID / Name</th><th>Company Name</th><th>Contact Person</th><th>Mobile</th><th>Email</th><th>Enquiry Type</th><th>ERP Classification</th></tr>
                      </thead>
                      <tbody>
                        ${bucketRows.length ? bucketRows.map((r) => `
                          <tr>
                            <td class="ldm4-mono">#${r.row_no}</td>
                            <td><span class="ldm4-mono">${esc(r.source_code || "—")}</span><div style="font-size:10px;color:#475569;">${esc(r.source_name || "")}</div></td>
                            <td><strong>${esc(r.business_name || "—")}</strong></td>
                            <td>${esc(r.contact_person || "—")}</td>
                            <td class="ldm4-mono">${esc(r.mobile_number || "—")}</td>
                            <td>${esc(r.email_id || "—")}</td>
                            <td>${esc(r.enquiry_type_name || "—")}</td>
                            <td><span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(r.duplicate_reason)}</span></td>
                          </tr>
                        `).join("") : `<tr><td colspan="8" class="ldm4-empty">No rows in this bucket.</td></tr>`}
                      </tbody>
                    </table>
                  </div>
                </div>
              ` : `<div class="ldm4-empty">Upload your filled <strong>Lead_Import_Template.xlsx</strong>. ERP automatically resolves Source Name via VLOOKUP, separates Mobile/Email/Exact duplicates, flags missing Mobile+Email rows, and sorts everything into its own tab.</div>`}
            </div>
          </div>
        </div>
      `;

      body.querySelector("#upDlTpl")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      const fileInp = body.querySelector("#upFileInput");
      body.querySelector("#upPickBtn")?.addEventListener("click", () => fileInp?.click());
      body.querySelectorAll("[data-bucket]").forEach((btn) => {
        btn.addEventListener("click", () => { up.activeBucket = btn.dataset.bucket; render(); });
      });
      body.querySelector("#upDlBucketBtn")?.addEventListener("click", () => {
        downloadFile("/api/ldm-leads/excel/export-bucket.xlsx", `LDM_Preview_${up.activeBucket}.xlsx`, { label: `Preview_${up.activeBucket}`, rows: bucketRows });
      });
      fileInp?.addEventListener("change", async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        try {
          const b64 = await readFileBase64(f);
          up.fileBase64 = b64;
          up.fileName = f.name;
          const res = await apiJson("/api/ldm-leads/excel/upload", { method: "POST", body: JSON.stringify({ fileBase64: b64, mode: "preview" }) });
          up.preview = res;
          up.activeBucket = res.summary.newCount ? "new" : (res.summary.duplicateCount ? "duplicate" : (res.summary.possibleCount ? "possible" : "rejected"));
          setStatus(`Auto-checked ${res.summary.totalUploaded} row(s): ${res.summary.newCount} New, ${res.summary.duplicateCount} Duplicate, ${res.summary.possibleCount} Possible, ${res.summary.rejectedCount} Rejected.`, "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
        finally { fileInp.value = ""; }
      });
      body.querySelector("#upCommitBtn")?.addEventListener("click", async () => {
        try {
          const res = await apiJson("/api/ldm-leads/excel/upload", {
            method: "POST",
            body: JSON.stringify({ fileBase64: up.fileBase64, mode: "commit", includePossible: false, saveSkippedToTabs: true })
          });
          await loadMeta();
          up.preview = null;
          up.fileBase64 = "";
          up.fileName = "";
          setStatus(`Done! Added ${res.inserted} to Lead Register, ${res.savedDuplicates} to Duplicates, and ${res.savedRejected} to Rejected.`, "success");
          state.tab = "register";
          await loadList("Active");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
    }

    // ---------- TABS 3, 4, 5: REGISTER / DUPLICATES / REJECTED (With MULTI-SELECT & BULK DELETE!) ----------
    function renderListTab(body, statusName) {
      const selCount = state.selectedIds.size;
      const allChecked = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));

      body.innerHTML = `
        <div class="ldm4-tbl-card">
          <div class="smx-reg-toolbar">
            <div class="smx-reg-filters">
              <input type="text" id="lrSearch" placeholder="Search Lead ID, Company, Mobile, Email, Reason..." value="${esc(state.filters.q)}" style="min-width:220px;height:28px;border:1px solid #cbd5e1;padding:0 8px;">
              <select id="lrSource" style="height:28px;border:1px solid #cbd5e1;padding:0 6px;">
                <option value="">All Sources (LSM-01)</option>
                ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${state.filters.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
              </select>
              <select id="lrEnq" style="height:28px;border:1px solid #cbd5e1;padding:0 6px;">
                <option value="">All Enquiry Types (ETP-01)</option>
                ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" ${state.filters.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
              </select>
              <button type="button" class="ldm4-btn is-primary" id="lrApply">Filter</button>
            </div>
            <div class="smx-reg-actions">
              <button type="button" class="ldm4-btn is-danger" id="lrDelSelected" ${selCount ? "" : "disabled"}>Delete Selected (${selCount})</button>
              <button type="button" class="ldm4-btn" id="lrClearTab" ${state.rows.length ? "" : "disabled"}>Clear Tab</button>
              <button type="button" class="ldm4-btn" id="lrExport">Export .xlsx</button>
            </div>
          </div>

          <div class="ldm4-tbl-wrap">
            <table class="ldm4-table">
              <thead>
                <tr>
                  <th class="ldm4-chk-col"><input type="checkbox" id="lrChkAll" ${allChecked ? "checked" : ""} aria-label="Select all"></th>
                  <th>Lead ID</th>
                  <th>Source</th>
                  <th>Company Name</th>
                  <th>Contact Person</th>
                  <th>Mobile / Email</th>
                  <th>Type of Enquiry</th>
                  <th>Date</th>
                  <th>${statusName !== "Active" ? "Auto-Detected Reason" : "Remarks"}</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${state.rows.length ? state.rows.map((r) => `
                  <tr>
                    <td class="ldm4-chk-col"><input type="checkbox" class="lr-row-chk" data-id="${Number(r.lead_id)}" ${state.selectedIds.has(Number(r.lead_id)) ? "checked" : ""}></td>
                    <td class="ldm4-mono">${esc(r.lead_code)}</td>
                    <td><span class="ldm4-mono">${esc(r.source_code)}</span><div style="font-size:10px;color:#475569;">${esc(r.source_name)}</div></td>
                    <td><strong>${esc(r.business_name || "—")}</strong>${r.source_record_ref ? `<div style="font-size:10px;color:#64748b;">Ref: ${esc(r.source_record_ref)}</div>` : ""}</td>
                    <td>${esc(r.contact_person || "—")}</td>
                    <td><div>${esc(r.mobile_number || "—")}</div><div style="font-size:10px;color:#475569;">${esc(r.email_id || "")}</div></td>
                    <td>${esc(r.enquiry_type_name)}</td>
                    <td>${esc(r.collection_date || "—")}</td>
                    <td>${statusName !== "Active" ? `<span class="ldm4-badge ${statusName === "Rejected" ? "is-red" : "is-amber"}">${esc(r.duplicate_reason)}</span>` : esc(r.remarks || "—")}</td>
                    <td>
                      <div style="display:flex;gap:4px;">
                        ${statusName === "Active"
                          ? `<button type="button" class="ldm4-btn is-primary is-xs" data-edit="${r.lead_id}">Edit</button>`
                          : `<button type="button" class="ldm4-btn is-save is-xs" data-restore="${r.lead_id}">Restore</button>`}
                        <button type="button" class="ldm4-btn is-danger is-xs" data-del="${r.lead_id}">Del</button>
                      </div>
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="10" class="ldm4-empty">No records in this tab.</td></tr>`}
              </tbody>
            </table>
          </div>
          <div class="smx-reg-foot">
            <span>Showing ${state.rows.length} record(s) in ${esc(statusName)} tab</span>
            <span>Selected: <strong id="lrSelCount">${selCount}</strong></span>
          </div>
        </div>
      `;

      const apply = async () => {
        state.filters.q = body.querySelector("#lrSearch").value.trim();
        state.filters.source_code = body.querySelector("#lrSource").value;
        state.filters.enquiry_type_code = body.querySelector("#lrEnq").value;
        try { await loadList(statusName); render(); } catch (e) { setStatus(e.message, "error"); }
      };
      body.querySelector("#lrApply")?.addEventListener("click", apply);
      body.querySelector("#lrSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
      body.querySelector("#lrExport")?.addEventListener("click", () => downloadFile(`/api/ldm-leads/excel/export.xlsx?status=${encodeURIComponent(statusName)}`, `RAJA_ERP_${statusName}_Leads.xlsx`));
    }

    function currentTabStatusName() {
      return state.tab === "duplicates" ? "Duplicate" : (state.tab === "rejected" ? "Rejected" : "Active");
    }

    function syncSelectionUi() {
      const selCount = state.selectedIds.size;
      const allChecked = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const delBtn = host.querySelector("#lrDelSelected");
      if (delBtn) {
        delBtn.textContent = `Delete Selected (${selCount})`;
        delBtn.disabled = selCount === 0;
      }
      const chkAll = host.querySelector("#lrChkAll");
      if (chkAll) chkAll.checked = allChecked;
      const selCountEl = host.querySelector("#lrSelCount");
      if (selCountEl) selCountEl.textContent = String(selCount);
    }

    function handleBulkDeleteClick() {
      const statusName = currentTabStatusName();
      const ids = [...state.selectedIds].map((n) => Number(n)).filter((n) => Number.isSafeInteger(n) && n > 0);
      if (!ids.length) {
        setStatus("Select at least one lead checkbox to delete.", "warn");
        return;
      }
      const allInTabSelected = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const payload = allInTabSelected
        ? {
            deleteAllInTab: true,
            tab: state.tab,
            record_status: statusName,
            filters: {
              q: state.filters.q || "",
              source_code: state.filters.source_code || "",
              enquiry_type_code: state.filters.enquiry_type_code || ""
            }
          }
        : { ids };
      openConfirmModal({
        title: `Delete ${ids.length} Selected Lead(s)?`,
        bodyText: allInTabSelected
          ? `This will permanently delete all ${ids.length} matching record(s) from the ${statusName} tab. Leads linked to Field Visits or Enquiries will be skipped safely.`
          : `This will permanently delete the ${ids.length} selected record(s) from the ${statusName} tab. Leads linked to Field Visits or Enquiries will be skipped safely.`,
        confirmLabel: `Delete ${ids.length} Lead(s)`,
        async onConfirm() {
          const res = await apiJson("/api/ldm-leads/bulk-delete", { method: "POST", body: JSON.stringify(payload) });
          if (res.counts) state.counts = res.counts;
          state.selectedIds.clear();
          await Promise.all([loadList(statusName), loadMeta().catch(() => {})]);
          const note = formatDeleteResult(res, "Bulk delete complete:");
          setStatus(note.msg, note.kind);
          render();
        }
      });
    }

    function handleClearTabClick() {
      const statusName = currentTabStatusName();
      const tabCount = state.tab === "duplicates" ? state.counts.duplicate : (state.tab === "rejected" ? state.counts.rejected : state.counts.active);
      const displayCount = Math.max(state.rows.length, tabCount);
      openConfirmModal({
        title: `Clear Entire ${statusName} Tab?`,
        bodyText: `This will permanently delete all records in the ${statusName} tab (${displayCount} total). Leads linked to Field Visits or Enquiries will be skipped safely.`,
        confirmLabel: `Clear ${displayCount} Record(s)`,
        async onConfirm() {
          const res = await apiJson("/api/ldm-leads/bulk-delete", {
            method: "POST",
            body: JSON.stringify({
              deleteAllInTab: true,
              tab: state.tab,
              record_status: statusName,
              filters: { q: "", source_code: "", enquiry_type_code: "" }
            })
          });
          if (res.counts) state.counts = res.counts;
          state.selectedIds.clear();
          await Promise.all([loadList(statusName), loadMeta().catch(() => {})]);
          const note = formatDeleteResult(res, `Cleared ${statusName} tab:`);
          setStatus(note.msg, note.kind);
          render();
        }
      });
    }

    function handleSingleDeleteClick(delId) {
      const statusName = currentTabStatusName();
      if (!Number.isSafeInteger(delId) || delId <= 0) {
        setStatus("Invalid Lead ID for delete.", "error");
        return;
      }
      const row = state.rows.find((x) => Number(x.lead_id) === delId);
      const label = row ? `${row.lead_code}${row.business_name ? " — " + row.business_name : ""}` : `#${delId}`;
      openConfirmModal({
        title: `Delete Lead ${row?.lead_code || "#" + delId}?`,
        bodyText: `This will permanently delete lead ${label} from the ${statusName} tab.`,
        confirmLabel: "Delete Lead",
        async onConfirm() {
          const res = await apiJson(`/api/ldm-leads/${delId}`, { method: "DELETE" });
          if (res.counts) state.counts = res.counts;
          state.selectedIds.delete(delId);
          await Promise.all([loadList(statusName), loadMeta().catch(() => {})]);
          const note = formatDeleteResult(res, `Lead ${label}:`);
          setStatus(note.msg, note.kind);
          render();
        }
      });
    }

    // Delegated listeners on root host so re-rendering the Register table NEVER detaches buttons/checkboxes.
    host.__ldmCtrl = {
      onClick(e) {
        const target = e.target;
        if (!target || typeof target.closest !== "function") return;
        if (target.closest("#lrDelSelected")) {
          e.preventDefault();
          handleBulkDeleteClick();
          return;
        }
        if (target.closest("#lrClearTab")) {
          e.preventDefault();
          handleClearTabClick();
          return;
        }
        const delBtn = target.closest("[data-del]");
        if (delBtn) {
          e.preventDefault();
          handleSingleDeleteClick(Number(delBtn.dataset.del));
          return;
        }
        const editBtn = target.closest("[data-edit]");
        if (editBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(editBtn.dataset.edit));
          if (!r) return;
          state.editingId = r.lead_id;
          state.draft = Object.assign({}, r);
          state.tab = "entry";
          render();
          rescanMissingBadges();
          return;
        }
        const restoreBtn = target.closest("[data-restore]");
        if (restoreBtn) {
          e.preventDefault();
          const statusName = currentTabStatusName();
          (async () => {
            try {
              await apiJson(`/api/ldm-leads/${Number(restoreBtn.dataset.restore)}/status`, { method: "POST", body: JSON.stringify({ record_status: "Active" }) });
              await Promise.all([loadList(statusName), loadMeta().catch(() => {})]);
              setStatus("Lead restored to Lead Register.", "success");
              render();
            } catch (err) { setStatus(err.message, "error"); }
          })();
        }
      },
      onChange(e) {
        const target = e.target;
        if (!target) return;
        if (target.id === "lrChkAll") {
          const checked = Boolean(target.checked);
          state.selectedIds.clear();
          if (checked) state.rows.forEach((r) => state.selectedIds.add(Number(r.lead_id)));
          host.querySelectorAll(".lr-row-chk").forEach((chk) => { chk.checked = checked; });
          syncSelectionUi();
          return;
        }
        if (target.classList?.contains("lr-row-chk")) {
          const id = Number(target.dataset.id);
          if (Number.isSafeInteger(id) && id > 0) {
            if (target.checked) state.selectedIds.add(id);
            else state.selectedIds.delete(id);
          }
          syncSelectionUi();
        }
      }
    };
    if (!host.__ldmDelegatedBound) {
      host.__ldmDelegatedBound = true;
      host.addEventListener("click", (e) => host.__ldmCtrl?.onClick?.(e));
      host.addEventListener("change", (e) => host.__ldmCtrl?.onChange?.(e));
    }

    // Live refresh when LSM-01 or ETP-01 masters are saved/toggled anywhere in the ERP
    const onExternalMasterUpdate = async (ev) => {
      if (!host.isConnected) {
        window.removeEventListener("erp:master-updated", onExternalMasterUpdate);
        return;
      }
      const tgt = String(ev?.detail?.target || "").toLowerCase();
      if (tgt !== "lead_source" && tgt !== "enquiry_type") return;
      try {
        await loadMeta();
        if (state.draft.source_code) {
          const matchedSrc = state.sources.find((s) => s.source_code.toUpperCase() === state.draft.source_code.toUpperCase());
          state.draft.source_name = matchedSrc ? matchedSrc.source_name : "";
        }
        render();
        rescanMissingBadges();
      } catch {}
    };
    window.addEventListener("erp:master-updated", onExternalMasterUpdate);

    // Expose tab switcher so CRM Workspace cards switch tabs cleanly even when LDM-01 is already open
    async function switchTabExternal(nextTab) {
      if (!["entry", "upload", "register", "duplicates", "rejected"].includes(nextTab)) return;
      state.tab = nextTab;
      state.selectedIds.clear();
      try {
        await loadMeta();
        if (nextTab === "register") await loadList("Active");
        else if (nextTab === "duplicates") await loadList("Duplicate");
        else if (nextTab === "rejected") await loadList("Rejected");
      } catch {}
      render();
    }
    window.erpLdmLeads.switchTab = switchTabExternal;

    // Initial Load (supports opening directly on any of the 5 CRM Workspace tabs)
    (async () => {
      render();
      try {
        await loadMeta();
        if (state.tab === "register") await loadList("Active");
        else if (state.tab === "duplicates") await loadList("Duplicate");
        else if (state.tab === "rejected") await loadList("Rejected");
        render();
      } catch (e) { setStatus(e.message, "error"); }
    })();
  }

  window.erpLeadModule = mountLdmLeads;
  window.erpLdmLeads = { mount: mountLdmLeads, LAYOUT_OPTIONS, switchTab: () => {} };
})();
