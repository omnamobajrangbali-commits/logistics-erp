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

  const WORKFLOW_TABS = [
    { key: "entry", label: "1. Lead Entry", hotkey: "F4" },
    { key: "upload", label: "2. Excel Upload" },
    { key: "register", label: "3. All Leads Register", hotkey: "F5", countKey: "all" },
    { key: "duplicate_review", label: "4. Duplicate Review", countKey: "duplicate_review", tone: "is-warn" },
    { key: "data_correction", label: "5. Data Correction Queue", countKey: "data_correction", tone: "is-danger" },
    { key: "new_uncontacted", label: "6. New / Uncontacted", countKey: "new_uncontacted", tone: "is-info" },
    { key: "awaiting_response", label: "7. Awaiting Response", countKey: "awaiting_response", tone: "is-warn" },
    { key: "responded", label: "8. Responded Leads", countKey: "responded", tone: "is-info" },
    { key: "qualification", label: "9. Lead Qualification", countKey: "qualification", tone: "is-info" },
    { key: "qualified", label: "10. Qualified Leads", countKey: "qualified", tone: "is-success" },
    { key: "disqualified", label: "11. Disqualified Leads", countKey: "disqualified", tone: "is-danger" }
  ];

  const DEFAULT_OUTCOMES_BY_METHOD = {
    Call: ["Connected", "No Answer", "Busy", "Switched Off", "Not Reachable", "Invalid Number", "Wrong Number", "Callback Requested"],
    Email: ["Sent", "Response Received", "Bounced", "Invalid Email"],
    Visit: ["Person Met", "Person Unavailable", "Incorrect Address"]
  };
  const DEFAULT_DISQUALIFY_REASONS = [
    "Invalid Contact",
    "Incorrect Information",
    "Irrelevant Business",
    "Permanently Not Interested",
    "Other Reason"
  ];
  const DEFAULT_VERIFICATION_STATUSES = [
    "Pending Verification",
    "Format Checked Only",
    "Partially Verified",
    "Verified",
    "Needs Correction"
  ];

  function normalizeUiTab(raw) {
    const k = String(raw || "entry").trim().toLowerCase();
    if (k === "duplicates") return "duplicate_review";
    if (k === "rejected") return "data_correction";
    return WORKFLOW_TABS.some((t) => t.key === k) ? k : "entry";
  }

  function isListTab(t) {
    return ["register", "data_correction", "new_uncontacted", "awaiting_response", "responded", "qualification", "qualified", "disqualified"].includes(t);
  }

  function stageBadgeHtml(stage) {
    const s = String(stage || "").toUpperCase();
    const map = {
      NEW_UNCONTACTED: ["New / Uncontacted", "is-blue"],
      AWAITING_RESPONSE: ["Awaiting Response", "is-amber"],
      RESPONDED: ["Responded", "is-teal"],
      QUALIFICATION: ["Qualification", "is-purple"],
      QUALIFIED: ["Qualified", "is-green"],
      DISQUALIFIED: ["Disqualified", "is-red"],
      DEFERRED: ["Deferred / Nurture", "is-slate"],
      DUPLICATE_REVIEW: ["Duplicate Review", "is-amber"],
      DATA_CORRECTION: ["Data Correction", "is-red"]
    };
    const [lbl, cls] = map[s] || [s || "Active", "is-slate"];
    return `<span class="ldm4-badge ${cls}">${esc(lbl)}</span>`;
  }

  function contactStatusPill(status, channelLabel) {
    const st = String(status || "").toUpperCase();
    if (st === "VERIFIED_WORKING") return `<span class="ldm4-badge is-green" title="${esc(channelLabel)} confirmed working via outreach">${esc(channelLabel)}: Verified</span>`;
    if (st === "INVALID_CONFIRMED") return `<span class="ldm4-badge is-red" title="${esc(channelLabel)} confirmed invalid during outreach">${esc(channelLabel)}: Invalid</span>`;
    if (st === "BOUNCED") return `<span class="ldm4-badge is-red" title="Email bounced">${esc(channelLabel)}: Bounced</span>`;
    if (st === "INVALID_FORMAT") return `<span class="ldm4-badge is-red" title="Format invalid">${esc(channelLabel)}: Bad Format</span>`;
    if (st === "FORMAT_ONLY") return `<span class="ldm4-badge is-amber" title="Syntax valid only — not yet verified via outreach">${esc(channelLabel)}: Format Only</span>`;
    return `<span class="ldm4-badge is-slate">${esc(channelLabel)}: Missing</span>`;
  }

  function fmtDateTime(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
    return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  }

  function toDatetimeLocalValue(val) {
    if (!val) return "";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function emptyCounts() {
    return {
      all: 0, duplicate_review: 0, data_correction: 0, new_uncontacted: 0,
      awaiting_response: 0, responded: 0, qualification: 0, qualified: 0,
      disqualified: 0, deferred: 0, overdue: 0, active: 0, duplicate: 0, rejected: 0
    };
  }

  function emptyFilters() {
    return {
      q: "", source_code: "", enquiry_type_code: "", assigned_employee_id: "",
      date_from: "", date_to: "", pending_followup: "", sort: "newest"
    };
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
      tab: normalizeUiTab(opts.initialTab || "entry"),
      sources: [],
      enquiryTypes: [],
      employees: [],
      workflowMeta: {
        outcomesByMethod: DEFAULT_OUTCOMES_BY_METHOD,
        disqualifyReasons: DEFAULT_DISQUALIFY_REASONS,
        verificationStatuses: DEFAULT_VERIFICATION_STATUSES
      },
      counts: emptyCounts(),
      rows: [],
      dupPairs: [],
      selectedIds: new Set(),
      filters: emptyFilters(),
      draft: emptyDraft(),
      alert: null,
      editingId: null,
      upload: { fileBase64: "", fileName: "", preview: null, lastReport: null, activeBucket: "new" },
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

    function buildFilterQuery(tabKey) {
      const qs = new URLSearchParams({ tab: tabKey });
      const f = state.filters;
      if (f.q) qs.set("q", f.q);
      if (f.source_code) qs.set("source_code", f.source_code);
      if (f.enquiry_type_code) qs.set("enquiry_type_code", f.enquiry_type_code);
      if (f.assigned_employee_id) qs.set("assigned_employee_id", f.assigned_employee_id);
      if (f.date_from) qs.set("date_from", f.date_from);
      if (f.date_to) qs.set("date_to", f.date_to);
      if (f.pending_followup) qs.set("pending_followup", f.pending_followup);
      if (f.sort) qs.set("sort", f.sort);
      return qs;
    }

    async function loadMeta() {
      const d = await apiJson("/api/ldm-leads/meta");
      state.sources = d.sources || [];
      state.enquiryTypes = d.enquiryTypes || [];
      state.employees = d.employees || [];
      if (d.workflowMeta) state.workflowMeta = d.workflowMeta;
      state.counts = Object.assign(emptyCounts(), d.counts || {});
    }

    async function loadTabData(tabKey = state.tab) {
      if (tabKey === "duplicate_review") {
        const qs = new URLSearchParams();
        if (state.filters.q) qs.set("q", state.filters.q);
        const d = await apiJson(`/api/ldm-leads/duplicates?${qs.toString()}`);
        state.dupPairs = d.pairs || [];
        state.selectedIds.clear();
        if (d.counts) state.counts = Object.assign(emptyCounts(), d.counts);
        return;
      }
      if (!isListTab(tabKey)) return;
      const qs = buildFilterQuery(tabKey);
      const d = await apiJson(`/api/ldm-leads?${qs.toString()}`);
      state.rows = d.leads || [];
      state.selectedIds.clear();
      if (d.counts) state.counts = Object.assign(emptyCounts(), d.counts);
    }

    async function loadList(statusOrTab) {
      const mapped = statusOrTab === "Active" ? "register"
        : (statusOrTab === "Duplicate" ? "duplicate_review"
          : (statusOrTab === "Rejected" ? "data_correction" : normalizeUiTab(statusOrTab)));
      return loadTabData(mapped);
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
            <div id="cfProgress" class="ldm4-notice is-info" style="margin-top:10px;border:1px solid #93c5fd;" hidden></div>
            <div id="cfErr" class="ldm4-notice is-error" style="margin-top:10px;border:1px solid #fca5a5;" hidden></div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
            <button type="button" class="ldm4-btn is-danger" id="cfYes">${esc(confirmLabel || "Delete")}</button>
          </div>
        </div>
      `;
      let running = false;
      bg.addEventListener("click", (e) => {
        if (running) return;
        if (e.target === bg || e.target.closest("[data-x]")) closeModal();
      });
      document.body.appendChild(bg);
      const yesBtn = bg.querySelector("#cfYes");
      const cancelBtn = bg.querySelector(".ldm4-modal-foot [data-x]");
      const closeXBtn = bg.querySelector(".ldm4-modal-head [data-x]");
      const progBox = bg.querySelector("#cfProgress");
      const errBox = bg.querySelector("#cfErr");
      const setProgress = (txt) => {
        if (progBox && txt) { progBox.textContent = txt; progBox.hidden = false; }
        if (yesBtn && txt) yesBtn.textContent = txt.length > 36 ? "Deleting..." : txt;
      };
      yesBtn?.focus();
      yesBtn?.addEventListener("click", async () => {
        if (yesBtn.disabled) return;
        const origLabel = yesBtn.textContent;
        running = true;
        yesBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (closeXBtn) closeXBtn.disabled = true;
        yesBtn.textContent = "Deleting...";
        if (errBox) { errBox.hidden = true; errBox.textContent = ""; }
        if (progBox) { progBox.hidden = true; progBox.textContent = ""; }
        let succeeded = false;
        try {
          await onConfirm({ setProgress });
          succeeded = true;
          closeModal();
        } catch (err) {
          const statusPrefix = err?.status && !new RegExp(`HTTP\\s+${err.status}`, "i").test(String(err.message || ""))
            ? `HTTP ${err.status}: `
            : "";
          const msg = `${statusPrefix}${err?.message || "Delete failed."}`;
          if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
          setStatus(msg, "error");
        } finally {
          running = false;
          if (!succeeded && yesBtn) {
            yesBtn.disabled = false;
            yesBtn.textContent = origLabel;
          }
          if (!succeeded && cancelBtn) cancelBtn.disabled = false;
          if (!succeeded && closeXBtn) closeXBtn.disabled = false;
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
      const activeMeta = WORKFLOW_TABS.find((t) => t.key === state.tab) || WORKFLOW_TABS[0];
      const tabLabel = state.tab === "entry"
        ? (state.editingId ? `Edit Lead · ${state.draft.lead_code}` : "New Record | Lead ID: Auto | ACTIVE")
        : (state.tab === "upload" ? "Automatic Excel Import & Validation Report"
          : `${activeMeta.label.replace(/^\d+\.\s*/, "")}: ${activeMeta.countKey ? (state.counts[activeMeta.countKey] || 0) : state.rows.length}`);

      host.innerHTML = `
        <section class="smx-shell ldm4-shell" data-form-code="LDM-01">
          <!-- 1. TOP NAVY BAR (Matches Standard Masters) -->
          <header class="smx-topbar">
            <div class="smx-title-group">
              <span class="smx-code">LDM-01</span>
              <h2>Lead Management</h2>
              <span class="smx-top-sep">|</span>
              <span class="smx-count">${state.counts.all} Total · ${state.counts.new_uncontacted} New · ${state.counts.duplicate_review} Dup · ${state.counts.data_correction} Corr · ${state.counts.overdue} Overdue</span>
            </div>
            <div class="smx-top-actions">
              <button type="button" class="smx-btn-top" id="ldm4RefreshBtn" title="Refresh Lead Workflow Counts">Refresh</button>
              <button type="button" class="smx-btn-top is-close" id="ldm4CloseBtn">Close</button>
            </div>
          </header>

          <!-- 2. 11-TAB WORKFLOW BAR (Status-based views over central leads table) -->
          <nav class="ldm4-wf-bar" role="tablist" aria-label="Lead Management Workflow Tabs">
            ${WORKFLOW_TABS.map((t) => {
              const cnt = t.countKey ? Number(state.counts[t.countKey] || 0) : null;
              const extraAwaiting = t.key === "awaiting_response" && state.counts.deferred > 0
                ? cnt + Number(state.counts.deferred || 0)
                : cnt;
              return `
                <button type="button" role="tab" aria-selected="${state.tab === t.key ? "true" : "false"}"
                  class="ldm4-wf-tab ${t.tone || ""} ${state.tab === t.key ? "is-active" : ""}" data-tab="${esc(t.key)}">
                  <span>${esc(t.label)}</span>
                  ${extraAwaiting !== null ? `<span class="ldm4-wf-cnt">${extraAwaiting}</span>` : ""}
                </button>
              `;
            }).join("")}
          </nav>

          <!-- 3. WHITE ZOHO SUB-HEADER -->
          <div class="erp-uni-subheader">
            <div class="erp-uni-sub-left">
              <span class="erp-uni-breadcrumb">
                <span class="erp-uni-bc-grp">CRM</span>
                <span class="erp-uni-bc-sep">/</span>
                <span>LDM-01 Lead Management</span>
              </span>
              <span class="erp-uni-status-pill is-active">${esc(tabLabel)}</span>
              ${state.counts.overdue > 0 ? `<button type="button" class="ldm4-btn is-danger is-xs" id="ldm4OverdueJumpBtn">${state.counts.overdue} Overdue Follow-up(s)</button>` : ""}
            </div>
            <div class="erp-uni-sub-right">
              <label class="erp-uni-layout-wrap" title="Switch Form Layout">
                <span class="erp-uni-layout-lbl">Layout:</span>
                <select class="erp-uni-layout-sel" id="ldm4LayoutSel">
                  ${LAYOUT_OPTIONS.map((o) => `<option value="${esc(o.key)}" ${o.key === layoutKey ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                </select>
              </label>
              <button type="button" class="erp-uni-sub-btn" id="ldm4TplBtn">Excel Template</button>
              ${state.tab !== "register" ? `<button type="button" class="erp-uni-sub-btn is-back" data-tab="register">All Leads Register</button>` : ""}
            </div>
          </div>

          <div id="ldm4Status" class="ldm4-notice is-${esc(state.statusKind)}" ${state.statusMsg ? "" : "hidden"}>
            ${state.statusMsg ? `<span>${esc(state.statusMsg)}</span><button type="button" class="ldm4-btn is-xs" id="ldm4StatusX">×</button>` : ""}
          </div>

          <div class="ldm4-body" id="ldm4Body"></div>

          <!-- 4. FIXED BOTTOM TALLY SHORTCUT BAR -->
          <footer class="smx-footer erp-uni-shortcut-bar">
            <div class="erp-uni-sc-group">
              ${state.tab === "entry" ? `<button type="button" class="erp-uni-sc-btn is-primary" id="ldm4ScSave">[Ctrl+S] Save Lead</button><button type="button" class="erp-uni-sc-btn" id="ldm4ScClear">[Esc] Clear</button>` : ""}
              <button type="button" class="erp-uni-sc-btn" data-tab="entry">[F4] Lead Entry</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="register">[F5] All Leads (${state.counts.all})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="duplicate_review">Duplicates (${state.counts.duplicate_review})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="data_correction">Correction (${state.counts.data_correction})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="new_uncontacted">New (${state.counts.new_uncontacted})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="awaiting_response">Awaiting (${state.counts.awaiting_response + state.counts.deferred})</button>
              <button type="button" class="erp-uni-sc-btn" data-tab="qualified">Qualified (${state.counts.qualified})</button>
            </div>
          </footer>
        </section>
      `;

      applyLayout(layoutKey);
      host.querySelector("#ldm4LayoutSel")?.addEventListener("change", (e) => applyLayout(e.target.value));
      host.querySelector("#ldm4StatusX")?.addEventListener("click", () => setStatus(""));
      host.querySelector("#ldm4TplBtn")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      host.querySelector("#ldm4CloseBtn")?.addEventListener("click", () => window.erpWindowManager?.close?.("LDM-01"));
      host.querySelector("#ldm4RefreshBtn")?.addEventListener("click", async () => {
        try {
          await loadMeta();
          await loadTabData(state.tab);
          setStatus("Lead workflow refreshed.", "info");
          render();
        } catch (e) { setStatus(e.message, "error"); }
      });
      host.querySelector("#ldm4OverdueJumpBtn")?.addEventListener("click", async () => {
        state.tab = "register";
        state.filters.pending_followup = "overdue";
        state.filters.sort = "followup_asc";
        try { await loadTabData("register"); } catch (e) { setStatus(e.message, "error"); }
        render();
      });

      host.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const t = normalizeUiTab(btn.dataset.tab);
          state.tab = t;
          state.alert = null;
          state.selectedIds.clear();
          try {
            await loadTabData(t);
          } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });

      const body = host.querySelector("#ldm4Body");
      if (state.tab === "entry") renderEntryTab(body);
      else if (state.tab === "upload") renderUploadTab(body);
      else if (state.tab === "duplicate_review") renderDuplicateReviewTab(body);
      else renderListTab(body, state.tab);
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

    // ---------- TAB 2: AUTOMATIC EXCEL UPLOAD + ROW-WISE VALIDATION REPORT ----------
    function renderUploadTab(body) {
      const up = state.upload;
      const pv = up.preview;
      const reportRows = pv?.validationReport || up.lastReport || [];
      const bucketRows = pv
        ? (up.activeBucket === "new" ? pv.newRows
          : (up.activeBucket === "duplicate" ? pv.duplicateRows
            : (up.activeBucket === "possible" ? pv.possibleRows
              : (up.activeBucket === "report" ? reportRows : pv.rejectedRows))))
        : [];

      body.innerHTML = `
        <div class="ldm4-form-wrap">
          <div class="ldm4-matrix-card">
            <div class="ldm4-matrix-head">
              <span>Excel Upload · Duplicate Detection, Routing &amp; Validation Report</span>
              <span style="font-weight:600;text-transform:none;font-size:11px;color:#475569;">Existing template preserved · Never auto-merges or deletes existing leads</span>
            </div>
            <div style="padding:12px;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
                <button type="button" class="ldm4-btn is-primary" id="upDlTpl">1. Download Lead_Import_Template.xlsx</button>
                <button type="button" class="ldm4-btn is-save" id="upPickBtn">2. Upload Excel (.xlsx)</button>
                <input type="file" id="upFileInput" accept=".xlsx" hidden>
                ${up.fileName ? `<span class="ldm4-badge is-green">${esc(up.fileName)}</span>` : ""}
                ${reportRows.length ? `<button type="button" class="ldm4-btn is-xs" id="upDlReportBtn">Download Validation Report (.xlsx)</button>` : ""}
              </div>

              ${pv ? `
                <div class="ldm4-kpi-row">
                  <div class="ldm4-kpi"><span>Total Rows</span><strong>${pv.summary.totalUploaded}</strong></div>
                  <button type="button" class="ldm4-kpi is-green ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new"><span>→ New / Uncontacted</span><strong>${pv.summary.newCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-orange ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate"><span>→ Duplicate Review</span><strong>${pv.summary.duplicateCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-amber ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible"><span>→ Possible / Fuzzy</span><strong>${pv.summary.possibleCount}</strong></button>
                  <button type="button" class="ldm4-kpi is-red ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected"><span>→ Data Correction</span><strong>${pv.summary.rejectedCount}</strong></button>
                </div>

                <div class="ldm4-matrix-card">
                  <div class="ldm4-subtabs">
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new">New (${pv.summary.newCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate">Strong Duplicates (${pv.summary.duplicateCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible">Possible / Fuzzy (${pv.summary.possibleCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected">Data Correction (${pv.summary.rejectedCount})</button>
                    <button type="button" class="ldm4-subtab ${up.activeBucket === "report" ? "is-active" : ""}" data-bucket="report">Full Report (${reportRows.length})</button>
                    <span style="flex:1 1 auto;"></span>
                    ${up.activeBucket !== "report" && bucketRows.length ? `<button type="button" class="ldm4-btn is-xs" id="upDlBucketBtn" style="margin:3px;">Export Tab .xlsx</button>` : ""}
                    <button type="button" class="ldm4-btn is-save" id="upCommitBtn" style="margin:3px;">Commit Import to Workflow Tabs</button>
                  </div>
                  <div class="ldm4-tbl-wrap" style="max-height:420px;">
                    <table class="ldm4-table">
                      <thead>
                        <tr><th>Row</th><th>Source ID</th><th>Company Name</th><th>Mobile</th><th>Email</th><th>Target Stage</th><th>Flag</th><th>Validation Detail</th></tr>
                      </thead>
                      <tbody>
                        ${bucketRows.length ? bucketRows.map((r) => `
                          <tr>
                            <td class="ldm4-mono">#${r.row_no}</td>
                            <td class="ldm4-mono">${esc(r.source_code || "—")}</td>
                            <td><strong>${esc(r.business_name || "—")}</strong></td>
                            <td class="ldm4-mono">${esc(r.mobile_number || "—")}</td>
                            <td>${esc(r.email_id || "—")}</td>
                            <td>${stageBadgeHtml(r.target_stage || "NEW_UNCONTACTED")}</td>
                            <td><span class="ldm4-badge is-slate">${esc(r.flagType || r.flag_type || "CLEAN")}</span></td>
                            <td><span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(r.duplicate_reason || r.reason)}</span></td>
                          </tr>
                        `).join("") : `<tr><td colspan="8" class="ldm4-empty">No rows in this view.</td></tr>`}
                      </tbody>
                    </table>
                  </div>
                </div>
              ` : (up.lastReport?.length ? `
                <div class="ldm4-alert" style="background:#f0fdf4;border-color:#86efac;color:#166534;">
                  <strong>Last Import Validation Report (${up.lastReport.length} rows)</strong> — Download the Excel report above or inspect row-level results below.
                </div>
                <div class="ldm4-tbl-wrap" style="max-height:360px;border:1px solid #cbd5e1;">
                  <table class="ldm4-table">
                    <thead><tr><th>Row</th><th>Result</th><th>Target Stage</th><th>Company</th><th>Matched</th><th>Exact Reason</th></tr></thead>
                    <tbody>
                      ${up.lastReport.map((r) => `
                        <tr>
                          <td class="ldm4-mono">#${r.row_no}</td>
                          <td><span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(String(r.bucket).toUpperCase())}</span></td>
                          <td>${stageBadgeHtml(r.target_stage)}</td>
                          <td>${esc(r.business_name || "—")}</td>
                          <td class="ldm4-mono">${esc(r.matched_lead_code || "—")}</td>
                          <td>${esc(r.reason || "")}</td>
                        </tr>
                      `).join("")}
                    </tbody>
                  </table>
                </div>
              ` : `<div class="ldm4-empty">Upload your filled <strong>Lead_Import_Template.xlsx</strong>. ERP checks duplicates inside the file AND against existing leads (exact, source-ref, mobile, email, normalized company name, and fuzzy spelling match), routes unusable contacts to <strong>Data Correction Queue</strong>, and generates a downloadable row-wise Validation Report.</div>`)}
            </div>
          </div>
        </div>
      `;

      body.querySelector("#upDlTpl")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      body.querySelector("#upDlReportBtn")?.addEventListener("click", () => {
        downloadFile("/api/ldm-leads/excel/validation-report.xlsx", "RAJA_ERP_Import_Validation_Report.xlsx", { rows: reportRows });
      });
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
          setStatus(`Validated ${res.summary.totalUploaded} row(s): ${res.summary.newCount} New, ${res.summary.duplicateCount} Duplicate, ${res.summary.possibleCount} Possible/Fuzzy, ${res.summary.rejectedCount} Data Correction.`, "success");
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
          up.lastReport = res.validationReport || up.preview?.validationReport || [];
          up.preview = null;
          up.fileBase64 = "";
          up.fileName = "";
          await loadMeta();
          const skipTxt = res.skippedRepeated ? `, ${res.skippedRepeated} repeated import(s) skipped` : "";
          setStatus(`Import complete: ${res.inserted} → New/Uncontacted, ${res.savedDuplicates} → Duplicate Review, ${res.savedCorrections ?? res.savedRejected} → Data Correction${skipTxt}.`, "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
    }

    // ---------- TAB 4: SIDE-BY-SIDE DUPLICATE REVIEW ----------
    function renderDuplicateReviewTab(body) {
      const pairs = state.dupPairs || [];
      const confirmedCount = pairs.filter((p) => p.confirmedDuplicate).length;
      body.innerHTML = `
        <div class="ldm4-tbl-card">
          <div class="ldm4-filter-bar">
            <div class="ldm4-filter-group">
              <input type="text" id="dupSearch" placeholder="Search duplicates by company, mobile, email, reason..." value="${esc(state.filters.q)}" style="min-width:260px;">
              <button type="button" class="ldm4-btn is-primary is-xs" id="dupApplyBtn">Filter</button>
              <button type="button" class="ldm4-btn is-xs" id="dupClearBtn">Clear</button>
            </div>
            <div class="ldm4-filter-group">
              <span class="ldm4-badge is-amber">${pairs.length} Under Review (${confirmedCount} Confirmed)</span>
              <button type="button" class="ldm4-btn is-danger is-xs" id="dupBulkDiscardBtn" ${confirmedCount ? "" : "disabled"}>Bulk Discard Confirmed Duplicates (${confirmedCount})</button>
              <button type="button" class="ldm4-btn is-xs" id="dupExportBtn">Export .xlsx</button>
            </div>
          </div>

          ${pairs.length ? `
            <div class="ldm4-dup-list">
              ${pairs.map((p) => {
                const inc = p.incoming;
                const ex = p.existing;
                const flagCls = p.confirmedDuplicate ? "is-red" : "is-amber";
                return `
                  <article class="ldm4-dup-card" data-inc-id="${inc.lead_id}" data-ex-id="${ex ? ex.lead_id : ""}">
                    <div class="ldm4-dup-card-head">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong class="ldm4-mono">${esc(inc.lead_code)}</strong>
                        <span>${esc(inc.business_name || "(No company)")}</span>
                        <span class="ldm4-badge ${flagCls}">${esc(inc.duplicate_flag_type || (p.confirmedDuplicate ? "CONFIRMED DUPLICATE" : "POSSIBLE"))}</span>
                        ${ex ? `<span style="font-size:11px;color:#475569;">vs Existing <strong class="ldm4-mono">${esc(ex.lead_code)}</strong></span>` : `<span class="ldm4-badge is-slate">Matched lead not found</span>`}
                      </div>
                      <span style="font-size:11px;color:#92400e;">${esc(inc.duplicate_reason)}</span>
                    </div>
                    ${ex ? `
                      <table class="ldm4-dup-grid">
                        <thead>
                          <tr>
                            <th style="width:16%;">Field</th>
                            <th style="width:36%;">Existing (${esc(ex.lead_code)})</th>
                            <th style="width:36%;">Incoming (${esc(inc.lead_code)})</th>
                            <th style="width:12%;">Merge?</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${(p.diffFields || []).filter((f) => f.status !== "both_empty").map((f) => {
                            const rowCls = f.status === "match" ? "ldm4-dup-match"
                              : (f.status === "similar" ? "ldm4-dup-similar"
                                : (f.status === "incoming_only" ? "ldm4-dup-incoming-only"
                                  : (f.status === "different" ? "ldm4-dup-diff" : "")));
                            const canMerge = ["source_record_ref", "business_name", "contact_person", "mobile_number", "email_id", "address", "remarks"].includes(f.field)
                              && (f.status === "incoming_only" || f.status === "different" || f.status === "similar");
                            return `
                              <tr class="${rowCls}">
                                <td><strong>${esc(f.label)}</strong></td>
                                <td class="ldm4-dup-val">${esc(f.existing || "—")}</td>
                                <td class="ldm4-dup-val ldm4-dup-inc">${esc(f.incoming || "—")}</td>
                                <td style="text-align:center;">
                                  ${canMerge
                                    ? `<label style="cursor:pointer;font-size:10.5px;"><input type="checkbox" class="dup-merge-chk" data-inc="${inc.lead_id}" value="${esc(f.field)}" ${f.status === "incoming_only" ? "checked" : ""}> Use</label>`
                                    : `<span style="font-size:10px;color:#64748b;">${esc(f.status === "match" ? "Match" : "—")}</span>`}
                                </td>
                              </tr>
                            `;
                          }).join("")}
                        </tbody>
                      </table>
                    ` : `
                      <div style="padding:8px 10px;font-size:12px;">
                        Company: <strong>${esc(inc.business_name || "—")}</strong> · Mobile: <span class="ldm4-mono">${esc(inc.mobile_number || "—")}</span> · Email: ${esc(inc.email_id || "—")}
                      </div>
                    `}
                    <div class="ldm4-dup-card-foot">
                      <span style="font-size:11px;color:#475569;">Existing records are never merged or deleted automatically.</span>
                      <div style="display:flex;flex-wrap:wrap;gap:5px;">
                        <button type="button" class="ldm4-btn is-save is-xs" data-dup-unique="${inc.lead_id}">Mark Unique</button>
                        ${ex ? `<button type="button" class="ldm4-btn is-primary is-xs" data-dup-merge="${inc.lead_id}" data-dup-ex="${ex.lead_id}">Merge New Information</button>` : ""}
                        <button type="button" class="ldm4-btn is-danger is-xs" data-dup-discard="${inc.lead_id}">Discard Duplicate</button>
                        <button type="button" class="ldm4-btn is-xs" data-history="${inc.lead_id}">History</button>
                      </div>
                    </div>
                  </article>
                `;
              }).join("")}
            </div>
          ` : `<div class="ldm4-empty">No unresolved duplicates in Duplicate Review.</div>`}
        </div>
      `;

      const apply = async () => {
        state.filters.q = body.querySelector("#dupSearch").value.trim();
        try { await loadTabData("duplicate_review"); render(); } catch (e) { setStatus(e.message, "error"); }
      };
      body.querySelector("#dupApplyBtn")?.addEventListener("click", apply);
      body.querySelector("#dupSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
      body.querySelector("#dupClearBtn")?.addEventListener("click", async () => {
        state.filters.q = "";
        try { await loadTabData("duplicate_review"); render(); } catch (e) { setStatus(e.message, "error"); }
      });
      body.querySelector("#dupExportBtn")?.addEventListener("click", () => {
        downloadFile(`/api/ldm-leads/excel/export.xlsx?${buildFilterQuery("duplicate_review").toString()}`, "RAJA_ERP_Duplicate_Review.xlsx");
      });
      body.querySelector("#dupBulkDiscardBtn")?.addEventListener("click", () => {
        openConfirmModal({
          title: `Bulk Discard ${confirmedCount} Confirmed Duplicate(s)?`,
          bodyText: `This will discard all ${confirmedCount} confirmed duplicate record(s) (Exact / Source Ref / Mobile / Email matches). Possible / fuzzy name matches stay in review. Existing leads are never touched.`,
          confirmLabel: `Discard ${confirmedCount} Duplicate(s)`,
          async onConfirm() {
            const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
              method: "POST",
              body: JSON.stringify({ action: "bulk_discard", reason: "Bulk discarded confirmed duplicate" })
            });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            await loadTabData("duplicate_review");
            setStatus(res.message || "Confirmed duplicates discarded.", "success");
            render();
          }
        });
      });
    }

    // ---------- WORKFLOW REGISTER TABS (All Leads / Data Correction / New / Awaiting / Responded / Qualification / Qualified / Disqualified) ----------
    function renderListTab(body, tabKey) {
      const selCount = state.selectedIds.size;
      const allChecked = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const tabMeta = WORKFLOW_TABS.find((t) => t.key === tabKey) || { label: tabKey };
      const f = state.filters;

      body.innerHTML = `
        <div class="ldm4-tbl-card">
          <div class="ldm4-filter-bar">
            <div class="ldm4-filter-group">
              <input type="text" id="lrSearch" placeholder="Search ID, company, contact, mobile, email, reason..." value="${esc(f.q)}" style="min-width:210px;">
              <select id="lrSource">
                <option value="">All Sources (LSM-01)</option>
                ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${f.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
              </select>
              <select id="lrEnq">
                <option value="">All Enquiry Types (ETP-01)</option>
                ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" ${f.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
              </select>
              <select id="lrEmp">
                <option value="">All Employees</option>
                ${state.employees.map((emp) => `<option value="${esc(emp.employee_id)}" ${String(f.assigned_employee_id) === String(emp.employee_id) ? "selected" : ""}>${esc(emp.full_name)}</option>`).join("")}
              </select>
              <input type="date" id="lrDateFrom" value="${esc(f.date_from)}" title="From Date">
              <input type="date" id="lrDateTo" value="${esc(f.date_to)}" title="To Date">
              <select id="lrFollowUp" title="Follow-up Filter">
                <option value="">All Follow-ups</option>
                <option value="overdue" ${f.pending_followup === "overdue" ? "selected" : ""}>Overdue Only</option>
                <option value="today" ${f.pending_followup === "today" ? "selected" : ""}>Due Today</option>
                <option value="pending" ${f.pending_followup === "pending" ? "selected" : ""}>With Follow-up Date</option>
                <option value="deferred" ${f.pending_followup === "deferred" ? "selected" : ""}>Deferred / Nurture</option>
              </select>
              <select id="lrSort" title="Sort Order">
                <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Newest First</option>
                <option value="oldest" ${f.sort === "oldest" ? "selected" : ""}>Oldest First</option>
                <option value="company_asc" ${f.sort === "company_asc" ? "selected" : ""}>Company A–Z</option>
                <option value="followup_asc" ${f.sort === "followup_asc" ? "selected" : ""}>Follow-up Due</option>
                <option value="updated_desc" ${f.sort === "updated_desc" ? "selected" : ""}>Recently Updated</option>
              </select>
              <button type="button" class="ldm4-btn is-primary is-xs" id="lrApply">Filter</button>
              <button type="button" class="ldm4-btn is-xs" id="lrResetFilters">Reset</button>
            </div>
            <div class="ldm4-filter-group">
              <button type="button" class="ldm4-btn is-danger is-xs" id="lrDelSelected" ${selCount ? "" : "disabled"}>Delete Selected (${selCount})</button>
              <button type="button" class="ldm4-btn is-xs" id="lrClearTab" ${state.rows.length ? "" : "disabled"}>Clear Tab</button>
              <button type="button" class="ldm4-btn is-xs" id="lrExport">Export Filtered .xlsx</button>
            </div>
          </div>

          <div class="ldm4-tbl-wrap">
            <table class="ldm4-table">
              <thead>
                <tr>
                  <th class="ldm4-chk-col"><input type="checkbox" id="lrChkAll" ${allChecked ? "checked" : ""} aria-label="Select all"></th>
                  <th>Lead ID / Stage</th>
                  <th>Source</th>
                  <th>Company &amp; Contact</th>
                  <th>Contact Usability (Call First)</th>
                  <th>Enquiry / Requirement</th>
                  <th>Assigned / Follow-up</th>
                  <th>${tabKey === "data_correction" ? "Correction Reason" : (tabKey === "disqualified" ? "Disqualification Reason" : "Last Activity / Remarks")}</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${state.rows.length ? state.rows.map((r) => {
                  const trCls = r.is_overdue ? "ldm4-row-overdue" : (r.workflow_stage === "DEFERRED" ? "ldm4-row-deferred" : "");
                  const isClosed = r.workflow_stage === "QUALIFIED" || r.workflow_stage === "DISQUALIFIED";
                  return `
                  <tr class="${trCls}">
                    <td class="ldm4-chk-col"><input type="checkbox" class="lr-row-chk" data-id="${Number(r.lead_id)}" ${state.selectedIds.has(Number(r.lead_id)) ? "checked" : ""}></td>
                    <td>
                      <div class="ldm4-mono">${esc(r.lead_code)}</div>
                      <div style="margin-top:3px;">${stageBadgeHtml(r.workflow_stage)}</div>
                    </td>
                    <td><span class="ldm4-mono">${esc(r.source_code)}</span><div style="font-size:10px;color:#475569;">${esc(r.source_name)}</div></td>
                    <td>
                      <strong>${esc(r.business_name || "—")}</strong>
                      <div style="font-size:11px;color:#334155;">${esc(r.contact_person || "—")}${r.contact_person_designation ? ` · <em>${esc(r.contact_person_designation)}</em>` : ""}</div>
                    </td>
                    <td>
                      <div>${esc(r.mobile_number || "—")}${r.alternate_mobile ? ` <small style="color:#64748b;">Alt: ${esc(r.alternate_mobile)}</small>` : ""}</div>
                      <div style="font-size:10.5px;color:#475569;">${esc(r.email_id || "—")}</div>
                      <div class="ldm4-contact-meta">
                        ${contactStatusPill(r.mobile_verified_status, "Mob")}
                        ${contactStatusPill(r.email_verified_status, "Mail")}
                      </div>
                    </td>
                    <td>
                      <div>${esc(r.enquiry_type_name)}</div>
                      ${r.verification_status ? `<div style="font-size:10px;color:#475569;">${esc(r.verification_status)}</div>` : ""}
                    </td>
                    <td>
                      <div style="font-size:11px;">${esc(r.assigned_employee_name || "Unassigned")}</div>
                      <div style="font-size:10.5px;${r.is_overdue ? "color:#b91c1c;font-weight:800;" : "color:#475569;"}">
                        ${r.follow_up_at ? `${r.is_overdue ? "OVERDUE · " : ""}${esc(fmtDateTime(r.follow_up_at))}` : "No follow-up"}
                      </div>
                    </td>
                    <td style="max-width:220px;">
                      ${tabKey === "data_correction"
                        ? `<span class="ldm4-badge is-red">${esc(r.duplicate_reason || "Missing/invalid contact")}</span>`
                        : (tabKey === "disqualified"
                          ? `<span class="ldm4-badge is-red">${esc(r.closure_reason || "Disqualified")}</span>${r.closure_remarks ? `<div style="font-size:10.5px;color:#475569;margin-top:2px;">${esc(r.closure_remarks)}</div>` : ""}`
                          : `<div>${esc(r.last_activity_outcome || r.next_action || r.remarks || "—")}</div>${r.closure_reason ? `<div style="font-size:10px;color:#64748b;">${esc(r.closure_reason)}</div>` : ""}`)}
                    </td>
                    <td>
                      <div class="ldm4-action-wrap">
                        ${tabKey === "data_correction"
                          ? `<button type="button" class="ldm4-btn is-save is-xs" data-correct="${r.lead_id}">Fix &amp; Route</button>`
                          : `<button type="button" class="ldm4-btn is-save is-xs" data-activity="${r.lead_id}">Record Activity</button>`}
                        <button type="button" class="ldm4-btn is-primary is-xs" data-verify="${r.lead_id}">Verify / Qualify</button>
                        ${isClosed
                          ? `<button type="button" class="ldm4-btn is-warn is-xs" data-reopen="${r.lead_id}">Reopen</button>`
                          : `<button type="button" class="ldm4-btn is-xs" data-close-lead="${r.lead_id}">Close</button>`}
                        <button type="button" class="ldm4-btn is-xs" data-history="${r.lead_id}">History</button>
                        <button type="button" class="ldm4-btn is-xs" data-edit="${r.lead_id}">Edit</button>
                        <button type="button" class="ldm4-btn is-danger is-xs" data-del="${r.lead_id}">Del</button>
                      </div>
                    </td>
                  </tr>
                `;
                }).join("") : `<tr><td colspan="9" class="ldm4-empty">No leads match the current tab &amp; filters.</td></tr>`}
              </tbody>
            </table>
          </div>
          <div class="smx-reg-foot">
            <span>Showing ${state.rows.length} record(s) in ${esc(tabMeta.label)}</span>
            <span>Selected: <strong id="lrSelCount">${selCount}</strong></span>
          </div>
        </div>
      `;

      const apply = async () => {
        state.filters.q = body.querySelector("#lrSearch").value.trim();
        state.filters.source_code = body.querySelector("#lrSource").value;
        state.filters.enquiry_type_code = body.querySelector("#lrEnq").value;
        state.filters.assigned_employee_id = body.querySelector("#lrEmp").value;
        state.filters.date_from = body.querySelector("#lrDateFrom").value;
        state.filters.date_to = body.querySelector("#lrDateTo").value;
        state.filters.pending_followup = body.querySelector("#lrFollowUp").value;
        state.filters.sort = body.querySelector("#lrSort").value;
        try { await loadTabData(tabKey); render(); } catch (e) { setStatus(e.message, "error"); }
      };
      body.querySelector("#lrApply")?.addEventListener("click", apply);
      body.querySelector("#lrSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
      body.querySelector("#lrSort")?.addEventListener("change", apply);
      body.querySelector("#lrFollowUp")?.addEventListener("change", apply);
      body.querySelector("#lrResetFilters")?.addEventListener("click", async () => {
        state.filters = emptyFilters();
        try { await loadTabData(tabKey); render(); } catch (e) { setStatus(e.message, "error"); }
      });
      body.querySelector("#lrExport")?.addEventListener("click", () => {
        downloadFile(`/api/ldm-leads/excel/export.xlsx?${buildFilterQuery(tabKey).toString()}`, `RAJA_ERP_${tabKey}.xlsx`);
      });
    }

    function openRecordActivityModal(lead) {
      closeModal();
      const outcomesByMethod = state.workflowMeta?.outcomesByMethod || DEFAULT_OUTCOMES_BY_METHOD;
      const defaultMethod = lead.has_usable_mobile ? "Call" : (lead.has_usable_email ? "Email" : "Visit");
      const defaultDetail = defaultMethod === "Call"
        ? (lead.mobile_number || lead.alternate_mobile || "")
        : (defaultMethod === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Record Contact Activity · ${esc(lead.lead_code)} — ${esc(lead.business_name || "Lead")}</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="actForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="actErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div style="font-size:11px;color:#475569;margin-bottom:8px;">
                Activity ID: <strong>Auto-generated</strong> · Lead: <strong class="ldm4-mono">${esc(lead.lead_code)}</strong> ·
                Recommended Channel: <strong>${esc(lead.recommended_channel === "Call" ? "Call First (Phone)" : lead.recommended_channel)}</strong> ·
                Recorded By: <strong>Auto (Current User)</strong>
              </div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field">
                  <label>Communication Date &amp; Time *</label>
                  <input type="datetime-local" id="actAt" value="${esc(toDatetimeLocalValue(new Date().toISOString()))}" required>
                </div>
                <div class="ldm4-modal-field">
                  <label>Method *</label>
                  <select id="actMethod">
                    <option value="Call" ${defaultMethod === "Call" ? "selected" : ""}>Call</option>
                    <option value="Email" ${defaultMethod === "Email" ? "selected" : ""}>Email</option>
                    <option value="Visit" ${defaultMethod === "Visit" ? "selected" : ""}>Visit</option>
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Outcome *</label>
                  <select id="actOutcome"></select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Contact Person</label>
                  <input type="text" id="actPerson" value="${esc(lead.contact_person || "")}" maxlength="180">
                </div>
                <div class="ldm4-modal-field">
                  <label>Contact Detail Used</label>
                  <input type="text" id="actDetail" value="${esc(defaultDetail)}" placeholder="Phone number, email, or address" maxlength="180">
                </div>
                <div class="ldm4-modal-field">
                  <label>Assigned Employee</label>
                  <select id="actEmp">
                    <option value="">— Select Employee —</option>
                    ${state.employees.map((e) => `<option value="${esc(e.employee_id)}" data-name="${esc(e.full_name)}" ${Number(lead.assigned_employee_id) === Number(e.employee_id) ? "selected" : ""}>${esc(e.full_name)}${e.designation ? ` (${esc(e.designation)})` : ""}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Next Action</label>
                  <input type="text" id="actNext" value="${esc(lead.next_action || "")}" placeholder="e.g., Send rate quote / Call back tomorrow" maxlength="240">
                </div>
                <div class="ldm4-modal-field">
                  <label>Follow-up Date &amp; Time</label>
                  <input type="datetime-local" id="actFollowUp" value="${esc(toDatetimeLocalValue(lead.follow_up_at))}">
                </div>
                <div class="ldm4-modal-field is-full">
                  <label>Discussion / Remarks</label>
                  <textarea id="actRemarks" placeholder="Enter call/email/visit notes..." maxlength="2000"></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="actSaveBtn">Save Activity &amp; Auto-Route</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);

      const methodSel = bg.querySelector("#actMethod");
      const outSel = bg.querySelector("#actOutcome");
      const detailInp = bg.querySelector("#actDetail");
      const fillOutcomes = () => {
        const m = methodSel.value;
        const list = outcomesByMethod[m] || [];
        outSel.innerHTML = list.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("");
        if (m === "Call" && !detailInp.value) detailInp.value = lead.mobile_number || lead.alternate_mobile || "";
        if (m === "Email" && !detailInp.value) detailInp.value = lead.email_id || lead.alternate_email || "";
      };
      fillOutcomes();
      methodSel.addEventListener("change", () => {
        detailInp.value = methodSel.value === "Call"
          ? (lead.mobile_number || lead.alternate_mobile || "")
          : (methodSel.value === "Email" ? (lead.email_id || lead.alternate_email || "") : (lead.address || ""));
        fillOutcomes();
      });

      bg.querySelector("#actForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#actSaveBtn");
        const errEl = bg.querySelector("#actErr");
        const empSel = bg.querySelector("#actEmp");
        const empOpt = empSel.selectedOptions[0];
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/activities`, {
            method: "POST",
            body: JSON.stringify({
              communication_at: bg.querySelector("#actAt").value ? new Date(bg.querySelector("#actAt").value).toISOString() : undefined,
              method: methodSel.value,
              outcome: outSel.value,
              contact_person: bg.querySelector("#actPerson").value.trim(),
              contact_detail_used: detailInp.value.trim(),
              next_action: bg.querySelector("#actNext").value.trim(),
              follow_up_at: bg.querySelector("#actFollowUp").value ? new Date(bg.querySelector("#actFollowUp").value).toISOString() : null,
              assigned_employee_id: empSel.value ? Number(empSel.value) : null,
              assigned_employee_name: empOpt?.dataset?.name || "",
              discussion_remarks: bg.querySelector("#actRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Activity recorded.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    function openDataCorrectionModal(lead) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-wide" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Data Correction · ${esc(lead.lead_code)} → New / Uncontacted</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="corrForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="corrErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-alert" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;">
                ${esc(lead.duplicate_reason || "Both mobile and email are missing or unusable.")}
              </div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field">
                  <label>Source ID (LSM-01) *</label>
                  <select id="crSrc">
                    <option value="">— Select Active Source —</option>
                    ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${lead.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Company Name</label>
                  <input type="text" id="crBiz" value="${esc(lead.business_name)}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Primary Mobile</label>
                  <input type="tel" id="crMob" value="${esc(lead.mobile_number)}" placeholder="10-digit mobile">
                </div>
                <div class="ldm4-modal-field">
                  <label>Alternate Mobile</label>
                  <input type="tel" id="crAltMob" value="${esc(lead.alternate_mobile || "")}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Primary Email</label>
                  <input type="email" id="crEmail" value="${esc(lead.email_id)}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Alternate Email</label>
                  <input type="email" id="crAltEmail" value="${esc(lead.alternate_email || "")}">
                </div>
                <div class="ldm4-modal-field is-full">
                  <label>Correction Note</label>
                  <input type="text" id="crReason" placeholder="e.g., Updated working phone from website">
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="crSaveBtn">Save Correction &amp; Route to New / Uncontacted</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#corrForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#crSaveBtn");
        const errEl = bg.querySelector("#corrErr");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/correct`, {
            method: "POST",
            body: JSON.stringify({
              source_code: bg.querySelector("#crSrc").value,
              business_name: bg.querySelector("#crBiz").value.trim(),
              mobile_number: bg.querySelector("#crMob").value.trim(),
              alternate_mobile: bg.querySelector("#crAltMob").value.trim(),
              email_id: bg.querySelector("#crEmail").value.trim(),
              alternate_email: bg.querySelector("#crAltEmail").value.trim(),
              reason: bg.querySelector("#crReason").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Lead corrected & routed.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    function openVerifyModal(lead) {
      closeModal();
      const orig = lead.original_snapshot || {};
      const verStatuses = state.workflowMeta?.verificationStatuses || DEFAULT_VERIFICATION_STATUSES;
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal is-xl" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Verify &amp; Qualify · ${esc(lead.lead_code)} (${esc(lead.business_name || "Lead")})</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="vfForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="vfErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid">
                <div class="ldm4-modal-field"><label>Company Name</label><input id="vfBiz" value="${esc(lead.business_name)}"></div>
                <div class="ldm4-modal-field"><label>Nature of Business</label><input id="vfNature" value="${esc(lead.nature_of_business || "")}" placeholder="e.g., Manufacturing, FMCG, Retail"></div>
                <div class="ldm4-modal-field"><label>Contact Person</label><input id="vfPerson" value="${esc(lead.contact_person)}"></div>
                <div class="ldm4-modal-field"><label>Designation</label><input id="vfDesig" value="${esc(lead.contact_person_designation || "")}" placeholder="e.g., Logistics Head"></div>
                <div class="ldm4-modal-field"><label>Primary Mobile</label><input id="vfMob" value="${esc(lead.mobile_number)}"></div>
                <div class="ldm4-modal-field"><label>Alternate Mobile</label><input id="vfAltMob" value="${esc(lead.alternate_mobile || "")}"></div>
                <div class="ldm4-modal-field"><label>Primary Email</label><input id="vfEmail" value="${esc(lead.email_id)}"></div>
                <div class="ldm4-modal-field"><label>Alternate Email</label><input id="vfAltEmail" value="${esc(lead.alternate_email || "")}"></div>
                <div class="ldm4-modal-field is-full"><label>Company Address</label><textarea id="vfAddr">${esc(lead.address)}</textarea></div>
                <div class="ldm4-modal-field">
                  <label>Enquiry Type (ETP-01)</label>
                  <select id="vfEnq">
                    ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" data-name="${esc(e.name)}" ${lead.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)} (${esc(e.code)})</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Verification Status</label>
                  <select id="vfStatus">
                    ${verStatuses.map((s) => `<option value="${esc(s)}" ${lead.verification_status === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Assigned Employee</label>
                  <select id="vfEmp">
                    <option value="">— Unassigned —</option>
                    ${state.employees.map((e) => `<option value="${esc(e.employee_id)}" data-name="${esc(e.full_name)}" ${Number(lead.assigned_employee_id) === Number(e.employee_id) ? "selected" : ""}>${esc(e.full_name)}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field"><label>Next Action Due Date</label><input type="datetime-local" id="vfDue" value="${esc(toDatetimeLocalValue(lead.follow_up_at))}"></div>
                <div class="ldm4-modal-field is-full"><label>Business Requirement</label><textarea id="vfReq" placeholder="Estimated volume, lanes, service scope...">${esc(lead.business_requirement || "")}</textarea></div>
                <div class="ldm4-modal-field"><label>Next Action</label><input id="vfNext" value="${esc(lead.next_action || "")}"></div>
                <div class="ldm4-modal-field"><label>Remarks</label><input id="vfRemarks" value="${esc(lead.remarks || "")}"></div>
              </div>
              <div style="margin-top:12px;">
                <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Original vs Current Snapshot</strong>
                <table class="ldm4-diff-table">
                  <thead><tr><th>Field</th><th>Original</th><th>Current</th></tr></thead>
                  <tbody>
                    ${[["business_name", "Company Name"], ["contact_person", "Contact Person"], ["mobile_number", "Primary Mobile"], ["email_id", "Primary Email"], ["address", "Address"], ["enquiry_type_name", "Enquiry Type"]]
                      .map(([k, lbl]) => {
                        const ov = orig[k] ?? "";
                        const cv = lead[k] ?? "";
                        const changed = String(ov).trim() !== String(cv).trim();
                        return `<tr style="${changed ? "background:#fffbeb;" : ""}"><td><strong>${esc(lbl)}</strong></td><td>${esc(ov || "—")}</td><td>${esc(cv || "—")}</td></tr>`;
                      }).join("")}
                  </tbody>
                </table>
              </div>
            </div>
            <div class="ldm4-modal-foot" style="justify-content:space-between;">
              <button type="button" class="ldm4-btn is-xs" id="vfOpenCloseBtn">Close / Qualify / Disqualify…</button>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
                <button type="submit" class="ldm4-btn is-save" id="vfSaveBtn">Save &amp; Move to Qualification</button>
              </div>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#vfOpenCloseBtn")?.addEventListener("click", () => openCloseLeadModal(lead));
      bg.querySelector("#vfForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#vfSaveBtn");
        const errEl = bg.querySelector("#vfErr");
        const enqSel = bg.querySelector("#vfEnq");
        const empSel = bg.querySelector("#vfEmp");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/verify`, {
            method: "POST",
            body: JSON.stringify({
              business_name: bg.querySelector("#vfBiz").value.trim(),
              nature_of_business: bg.querySelector("#vfNature").value.trim(),
              contact_person: bg.querySelector("#vfPerson").value.trim(),
              contact_person_designation: bg.querySelector("#vfDesig").value.trim(),
              mobile_number: bg.querySelector("#vfMob").value.trim(),
              alternate_mobile: bg.querySelector("#vfAltMob").value.trim(),
              email_id: bg.querySelector("#vfEmail").value.trim(),
              alternate_email: bg.querySelector("#vfAltEmail").value.trim(),
              address: bg.querySelector("#vfAddr").value.trim(),
              enquiry_type_code: enqSel.value,
              enquiry_type_name: enqSel.selectedOptions[0]?.dataset?.name || "",
              verification_status: bg.querySelector("#vfStatus").value,
              assigned_employee_id: empSel.value ? Number(empSel.value) : null,
              assigned_employee_name: empSel.selectedOptions[0]?.dataset?.name || "",
              follow_up_at: bg.querySelector("#vfDue").value ? new Date(bg.querySelector("#vfDue").value).toISOString() : null,
              business_requirement: bg.querySelector("#vfReq").value.trim(),
              next_action: bg.querySelector("#vfNext").value.trim(),
              remarks: bg.querySelector("#vfRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Verification updated.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    function openCloseLeadModal(lead) {
      closeModal();
      const reasons = state.workflowMeta?.disqualifyReasons || DEFAULT_DISQUALIFY_REASONS;
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" style="width:min(540px,100%);" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head">
            <h4>Lead Closure · ${esc(lead.lead_code)}</h4>
            <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
          </div>
          <form id="clForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="clErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid" style="grid-template-columns:1fr;">
                <div class="ldm4-modal-field">
                  <label>Closure Outcome *</label>
                  <select id="clOutcome">
                    <option value="Qualified">Qualified (verified identity, active communication &amp; potential)</option>
                    <option value="Disqualified">Disqualified (mandatory reason required)</option>
                    <option value="Deferred">Deferred / Nurture (mandatory follow-up date required)</option>
                  </select>
                </div>
                <div class="ldm4-modal-field" id="clReasonWrap" hidden>
                  <label>Disqualification Reason *</label>
                  <select id="clReason">
                    <option value="">— Select Reason —</option>
                    ${reasons.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}
                  </select>
                </div>
                <div class="ldm4-modal-field" id="clFuWrap" hidden>
                  <label>Follow-up Date &amp; Time *</label>
                  <input type="datetime-local" id="clFu" value="${esc(toDatetimeLocalValue(lead.follow_up_at))}">
                </div>
                <div class="ldm4-modal-field">
                  <label>Closure Remarks</label>
                  <textarea id="clRemarks" placeholder="Optional context for audit history..."></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-save" id="clSaveBtn">Apply Closure</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      const outSel = bg.querySelector("#clOutcome");
      const rWrap = bg.querySelector("#clReasonWrap");
      const fWrap = bg.querySelector("#clFuWrap");
      const syncVis = () => {
        rWrap.hidden = outSel.value !== "Disqualified";
        fWrap.hidden = outSel.value !== "Deferred";
      };
      syncVis();
      outSel.addEventListener("change", syncVis);
      bg.querySelector("#clForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#clSaveBtn");
        const errEl = bg.querySelector("#clErr");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/close`, {
            method: "POST",
            body: JSON.stringify({
              outcome: outSel.value,
              reason: bg.querySelector("#clReason").value,
              follow_up_at: bg.querySelector("#clFu").value ? new Date(bg.querySelector("#clFu").value).toISOString() : null,
              remarks: bg.querySelector("#clRemarks").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Lead closed.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    function openReopenModal(lead) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" style="width:min(480px,100%);" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head"><h4>Reopen Closed Lead · ${esc(lead.lead_code)}</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div>
          <form id="roForm" novalidate>
            <div class="ldm4-modal-body">
              <div id="roErr" class="ldm4-notice is-error" style="margin-bottom:8px;border:1px solid #fca5a5;" hidden></div>
              <div class="ldm4-modal-grid" style="grid-template-columns:1fr;">
                <div class="ldm4-modal-field">
                  <label>Reopen To Stage</label>
                  <select id="roStage">
                    <option value="QUALIFICATION">Lead Qualification</option>
                    <option value="RESPONDED">Responded Leads</option>
                    <option value="AWAITING_RESPONSE">Awaiting Response</option>
                    <option value="NEW_UNCONTACTED">New / Uncontacted Leads</option>
                  </select>
                </div>
                <div class="ldm4-modal-field">
                  <label>Reason for Reopening *</label>
                  <textarea id="roReason" placeholder="Recorded permanently in history..." required></textarea>
                </div>
              </div>
            </div>
            <div class="ldm4-modal-foot">
              <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
              <button type="submit" class="ldm4-btn is-warn" id="roSaveBtn">Reopen Lead</button>
            </div>
          </form>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#roForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = bg.querySelector("#roSaveBtn");
        const errEl = bg.querySelector("#roErr");
        btn.disabled = true;
        errEl.hidden = true;
        try {
          const res = await apiJson(`/api/ldm-leads/${lead.lead_id}/reopen`, {
            method: "POST",
            body: JSON.stringify({
              target_stage: bg.querySelector("#roStage").value,
              reason: bg.querySelector("#roReason").value.trim()
            })
          });
          if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
          closeModal();
          await loadTabData(state.tab);
          setStatus(res.message || "Lead reopened.", "success");
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
          btn.disabled = false;
        }
      });
    }

    async function openHistoryModal(leadId) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `<div class="ldm4-modal is-xl"><div class="ldm4-modal-head"><h4>Loading History…</h4><button type="button" class="ldm4-btn is-xs" data-x="1">×</button></div><div class="ldm4-modal-body">Loading…</div></div>`;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      try {
        const d = await apiJson(`/api/ldm-leads/${leadId}/history`);
        const lead = d.lead || {};
        const acts = d.activities || [];
        const hist = d.history || [];
        const diff = d.diffFromOriginal || [];
        bg.innerHTML = `
          <div class="ldm4-modal is-xl" role="dialog" aria-modal="true">
            <div class="ldm4-modal-head">
              <h4>Activity &amp; Status History · ${esc(lead.lead_code)} — ${esc(lead.business_name || "Lead")}</h4>
              <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
            </div>
            <div class="ldm4-modal-body">
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
                ${stageBadgeHtml(lead.workflow_stage)}
                ${contactStatusPill(lead.mobile_verified_status, "Mobile")}
                ${contactStatusPill(lead.email_verified_status, "Email")}
                <span style="font-size:11px;color:#475569;">${acts.length} contact activity(ies) · ${hist.length} history event(s)</span>
              </div>
              ${diff.length ? `
                <div style="margin-bottom:12px;">
                  <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Modified Since Original Entry</strong>
                  <table class="ldm4-diff-table">
                    <thead><tr><th>Field</th><th>Original</th><th>Current</th></tr></thead>
                    <tbody>${diff.map((c) => `<tr><td><strong>${esc(c.label)}</strong></td><td>${esc(c.from || "—")}</td><td>${esc(c.to || "—")}</td></tr>`).join("")}</tbody>
                  </table>
                </div>
              ` : ""}
              <strong style="font-size:11px;text-transform:uppercase;color:#0f766e;">Contact Activity History (${acts.length})</strong>
              <div class="ldm4-timeline" style="margin:6px 0 14px;">
                ${acts.length ? acts.map((a) => `
                  <div class="ldm4-tl-item is-act">
                    <div class="ldm4-tl-head">
                      <span><span class="ldm4-mono">${esc(a.activity_code)}</span> · ${esc(a.method)} — ${esc(a.outcome)}</span>
                      <span style="font-size:10.5px;color:#475569;">${esc(fmtDateTime(a.communication_at))}</span>
                    </div>
                    <div>Contact: ${esc(a.contact_person || "—")} (${esc(a.contact_detail_used || "—")}) · Routed: ${esc(a.routed_from_stage || "")} → <strong>${esc(a.routed_to_stage || "")}</strong></div>
                    ${a.discussion_remarks ? `<div style="margin-top:3px;color:#334155;">${esc(a.discussion_remarks)}</div>` : ""}
                    <div style="margin-top:3px;font-size:10.5px;color:#64748b;">Next: ${esc(a.next_action || "—")} · Follow-up: ${esc(fmtDateTime(a.follow_up_at))} · Assigned: ${esc(a.assigned_employee_name || "—")} · By: ${esc(a.recorded_by || "System")}</div>
                  </div>
                `).join("") : `<div style="color:#64748b;font-size:12px;">No contact activities recorded yet.</div>`}
              </div>
              <strong style="font-size:11px;text-transform:uppercase;color:#193247;">Status Movement &amp; Modification History (${hist.length})</strong>
              <div class="ldm4-timeline" style="margin-top:6px;">
                ${hist.length ? hist.map((h) => `
                  <div class="ldm4-tl-item ${/DISCARD|DISQUAL|INVALID/.test(h.event_type || h.to_stage) ? "is-red" : (/DUP|CORR/.test(h.event_type) ? "is-warn" : "")}">
                    <div class="ldm4-tl-head">
                      <span>${esc(h.event_type)} ${h.to_stage ? `(${esc(h.from_stage || "START")} → ${esc(h.to_stage)})` : ""}</span>
                      <span style="font-size:10.5px;color:#475569;">${esc(fmtDateTime(h.created_at))} · ${esc(h.actor_name || "System")}</span>
                    </div>
                    ${h.reason ? `<div>${esc(h.reason)}</div>` : ""}
                    ${Array.isArray(h.changes_json) && h.changes_json.length ? `<div style="font-size:10.5px;color:#475569;margin-top:3px;">${h.changes_json.map((c) => `${esc(c.label)}: "${esc(c.from || "")}" → "${esc(c.to || "")}"`).join(" · ")}</div>` : ""}
                  </div>
                `).join("") : `<div style="color:#64748b;font-size:12px;">No history entries yet.</div>`}
              </div>
            </div>
            <div class="ldm4-modal-foot"><button type="button" class="ldm4-btn" data-x="1">Close</button></div>
          </div>
        `;
      } catch (err) {
        bg.querySelector(".ldm4-modal-body").innerHTML = `<div class="ldm4-notice is-error">${esc(err.message)}</div>`;
      }
    }

    function currentTabStatusName() {
      return state.tab === "duplicate_review" ? "DUPLICATE_REVIEW"
        : (state.tab === "data_correction" ? "DATA_CORRECTION"
          : (state.tab === "register" ? "All" : state.tab.toUpperCase()));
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

    function buildCompactDeleteFilters() {
      const f = state.filters || {};
      const out = {};
      if (f.q) out.q = String(f.q).trim();
      if (f.source_code) out.source_code = String(f.source_code).trim();
      if (f.enquiry_type_code) out.enquiryTypeId = String(f.enquiry_type_code).trim();
      if (f.assigned_employee_id) out.assigned_employee_id = Number(f.assigned_employee_id);
      if (f.date_from) out.date_from = String(f.date_from).trim();
      if (f.date_to) out.date_to = String(f.date_to).trim();
      if (f.pending_followup) out.pending_followup = String(f.pending_followup).trim();
      return out;
    }

    function hasCompactFilters(obj) {
      return Object.keys(obj || {}).length > 0;
    }

    function setRegisterDeleteButtonsDisabled(disabled) {
      const delBtn = host.querySelector("#lrDelSelected");
      const clrBtn = host.querySelector("#lrClearTab");
      if (delBtn) delBtn.disabled = disabled || state.selectedIds.size === 0;
      if (clrBtn) clrBtn.disabled = disabled || state.rows.length === 0;
    }

    async function pollDeleteJob(jobId, setProgress) {
      const pollUrl = `/api/ldm-leads/delete-jobs/${encodeURIComponent(jobId)}`;
      while (true) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        const st = await apiJson(pollUrl, { method: "GET" });
        const deletedSoFar = Number(st.deletedCount || 0);
        const total = Number(st.totalMatched || 0);
        const progText = total > 0
          ? `Deleted ${deletedSoFar.toLocaleString()} / ${total.toLocaleString()}...`
          : `Deleted ${deletedSoFar.toLocaleString()}...`;
        if (typeof setProgress === "function") setProgress(progText);
        setStatus(progText, "info");
        if (st.status === "completed") return st;
        if (st.status === "failed") {
          const err = new Error(st.error || st.message || "Background delete job failed.");
          err.status = 500;
          throw err;
        }
      }
    }

    async function executeSetBasedDeleteFlow(payload, fallbackPrefix, setProgress) {
      setRegisterDeleteButtonsDisabled(true);
      try {
        let res = await apiJson("/api/ldm-leads/bulk-delete", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        if (res.status === "running" && res.jobId) {
          const initMsg = res.totalMatched
            ? `Deleted 0 / ${Number(res.totalMatched).toLocaleString()}...`
            : "Deleting in background...";
          if (typeof setProgress === "function") setProgress(initMsg);
          setStatus(initMsg, "info");
          res = await pollDeleteJob(res.jobId, setProgress);
        }
        if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
        state.selectedIds.clear();
        await Promise.all([loadTabData(state.tab), loadMeta().catch(() => {})]);
        const cleanMsg = String(res.message || "").replace(/^HTTP\s+200:\s*/i, "").trim();
        const note = cleanMsg
          ? { kind: Number(res.skippedBlockedCount || 0) > 0 ? "warn" : "success", msg: cleanMsg }
          : formatDeleteResult(res, fallbackPrefix);
        setStatus(note.msg, note.kind);
        render();
      } finally {
        setRegisterDeleteButtonsDisabled(false);
        syncSelectionUi();
      }
    }

    function handleBulkDeleteClick() {
      const selCount = state.selectedIds.size;
      if (!selCount) {
        setStatus("Select at least one lead checkbox to delete.", "warn");
        return;
      }
      const allInTabSelected = state.rows.length > 0 && state.rows.every((r) => state.selectedIds.has(Number(r.lead_id)));
      const filters = buildCompactDeleteFilters();
      const useFilteredScope = hasCompactFilters(filters);
      // When Select All is checked, send a tiny < 1 KB set-based predicate (NEVER a huge ID array).
      const payload = allInTabSelected
        ? {
            scope: useFilteredScope ? "filtered" : "tab",
            tab: state.tab,
            filters,
            forceDetach: true,
            confirmDelete: true
          }
        : {
            scope: "ids",
            ids: [...state.selectedIds].map((n) => Number(n)).filter((n) => Number.isSafeInteger(n) && n > 0),
            forceDetach: true,
            confirmDelete: true
          };
      const labelCount = allInTabSelected ? `${selCount}+ matching` : `${selCount} selected`;
      openConfirmModal({
        title: `Delete ${allInTabSelected ? "All Matching" : selCount + " Selected"} Lead(s)?`,
        bodyText: allInTabSelected
          ? `This will permanently delete all matching leads in ${state.tab.replace(/_/g, " ")} (in bounded 2,000-row batches). Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`
          : `This will permanently delete the ${labelCount} lead(s). Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`,
        confirmLabel: allInTabSelected ? "Delete All Matching" : `Delete ${selCount} Lead(s)`,
        async onConfirm({ setProgress }) {
          await executeSetBasedDeleteFlow(payload, "Bulk delete complete:", setProgress);
        }
      });
    }

    function handleClearTabClick() {
      const filters = buildCompactDeleteFilters();
      const useFilteredScope = hasCompactFilters(filters);
      const tabLabel = state.tab.replace(/_/g, " ");
      const displayCount = state.rows.length;
      const payload = {
        scope: useFilteredScope ? "filtered" : "tab",
        tab: state.tab,
        filters,
        forceDetach: true,
        confirmDelete: true
      };
      openConfirmModal({
        title: `Clear Entire ${tabLabel} View?`,
        bodyText: `This will permanently delete all matching records${displayCount ? ` (${displayCount} shown)` : ""} in ${tabLabel} using bounded 2,000-row batches. Nullable linked refs (e.g. Enquiries / Field Visits) will be safely detached (SET NULL).`,
        confirmLabel: useFilteredScope ? "Delete All Matching" : "Clear Tab",
        async onConfirm({ setProgress }) {
          await executeSetBasedDeleteFlow(payload, `Cleared ${tabLabel}:`, setProgress);
        }
      });
    }

    function handleSingleDeleteClick(delId) {
      if (!Number.isSafeInteger(delId) || delId <= 0) {
        setStatus("Invalid Lead ID for delete.", "error");
        return;
      }
      const row = state.rows.find((x) => Number(x.lead_id) === delId);
      const label = row ? `${row.lead_code}${row.business_name ? " — " + row.business_name : ""}` : `#${delId}`;
      openConfirmModal({
        title: `Delete Lead ${row?.lead_code || "#" + delId}?`,
        bodyText: `This will permanently delete lead ${label}. Any nullable linked references (e.g. Enquiries / Field Visits) will be safely detached.`,
        confirmLabel: "Delete Lead",
        async onConfirm() {
          setRegisterDeleteButtonsDisabled(true);
          try {
            const res = await apiJson(`/api/ldm-leads/${delId}?forceDetach=true`, { method: "DELETE" });
            if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
            state.selectedIds.delete(delId);
            await Promise.all([loadTabData(state.tab), loadMeta().catch(() => {})]);
            const cleanMsg = String(res.message || "").replace(/^HTTP\s+200:\s*/i, "").trim();
            const note = cleanMsg
              ? { kind: Number(res.skippedBlockedCount || 0) > 0 ? "warn" : "success", msg: cleanMsg }
              : formatDeleteResult(res, `Lead ${label}:`);
            setStatus(note.msg, note.kind);
            render();
          } finally {
            setRegisterDeleteButtonsDisabled(false);
            syncSelectionUi();
          }
        }
      });
    }

    // Delegated listeners on root host so re-rendering the Register table NEVER detaches buttons/checkboxes.
    host.__ldmCtrl = {
      onClick(e) {
        const target = e.target;
        if (!target || typeof target.closest !== "function") return;
        if (target.closest("#lrDelSelected")) { e.preventDefault(); handleBulkDeleteClick(); return; }
        if (target.closest("#lrClearTab")) { e.preventDefault(); handleClearTabClick(); return; }
        const delBtn = target.closest("[data-del]");
        if (delBtn) { e.preventDefault(); handleSingleDeleteClick(Number(delBtn.dataset.del)); return; }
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
        const actBtn = target.closest("[data-activity]");
        if (actBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(actBtn.dataset.activity));
          if (r) openRecordActivityModal(r);
          return;
        }
        const corrBtn = target.closest("[data-correct]");
        if (corrBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(corrBtn.dataset.correct));
          if (r) openDataCorrectionModal(r);
          return;
        }
        const verBtn = target.closest("[data-verify]");
        if (verBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(verBtn.dataset.verify));
          if (r) openVerifyModal(r);
          return;
        }
        const clBtn = target.closest("[data-close-lead]");
        if (clBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(clBtn.dataset.closeLead));
          if (r) openCloseLeadModal(r);
          return;
        }
        const roBtn = target.closest("[data-reopen]");
        if (roBtn) {
          e.preventDefault();
          const r = state.rows.find((x) => Number(x.lead_id) === Number(roBtn.dataset.reopen));
          if (r) openReopenModal(r);
          return;
        }
        const histBtn = target.closest("[data-history]");
        if (histBtn) {
          e.preventDefault();
          openHistoryModal(Number(histBtn.dataset.history));
          return;
        }
        const dupUnique = target.closest("[data-dup-unique]");
        if (dupUnique) {
          e.preventDefault();
          (async () => {
            try {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "mark_unique", incoming_lead_id: Number(dupUnique.dataset.dupUnique) })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            } catch (err) { setStatus(err.message, "error"); }
          })();
          return;
        }
        const dupDiscard = target.closest("[data-dup-discard]");
        if (dupDiscard) {
          e.preventDefault();
          const incId = Number(dupDiscard.dataset.dupDiscard);
          openConfirmModal({
            title: "Discard Duplicate Lead?",
            bodyText: "This marks the incoming duplicate record as Discarded while preserving audit history and leaving the existing lead untouched.",
            confirmLabel: "Discard Duplicate",
            async onConfirm() {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "discard", incoming_lead_id: incId })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            }
          });
          return;
        }
        const dupMerge = target.closest("[data-dup-merge]");
        if (dupMerge) {
          e.preventDefault();
          const incId = Number(dupMerge.dataset.dupMerge);
          const exId = Number(dupMerge.dataset.dupEx);
          const fields = [...host.querySelectorAll(`.dup-merge-chk[data-inc="${incId}"]:checked`)].map((c) => c.value);
          (async () => {
            try {
              const res = await apiJson("/api/ldm-leads/duplicates/resolve", {
                method: "POST",
                body: JSON.stringify({ action: "merge_new", incoming_lead_id: incId, existing_lead_id: exId, fields })
              });
              if (res.counts) state.counts = Object.assign(emptyCounts(), res.counts);
              await loadTabData("duplicate_review");
              setStatus(res.message, "success");
              render();
            } catch (err) { setStatus(err.message, "error"); }
          })();
          return;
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
      const t = normalizeUiTab(nextTab);
      state.tab = t;
      state.selectedIds.clear();
      try {
        await loadMeta();
        await loadTabData(t);
      } catch {}
      render();
    }
    window.erpLdmLeads.switchTab = switchTabExternal;

    // Initial Load
    (async () => {
      render();
      try {
        await loadMeta();
        await loadTabData(state.tab);
        render();
      } catch (e) { setStatus(e.message, "error"); }
    })();
  }

  window.erpLeadModule = mountLdmLeads;
  window.erpLdmLeads = { mount: mountLdmLeads, LAYOUT_OPTIONS, switchTab: () => {} };
})();
