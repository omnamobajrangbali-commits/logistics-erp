/* ============================================================================
   RAJA ERP — CRM LEAD & ACTION MANAGEMENT (LDM-01 v3)
   Replaces legacy lead-management-v2.js as window.erpLeadModule.
   Supports all 6 global ERP layouts via html[data-erp-layout="..."].
   DB-only PIN-01 autofill (zero external postal API calls).
   Zero fabricated data — strictly reflects server/API records.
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

  const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
  const ALLOWED_MIMES = new Set([
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ]);

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtDateTime(v) {
    if (!v) return "—";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  }

  function fmtDate(v) {
    if (!v) return "—";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function toLocalInputDateTime(v) {
    const d = v ? new Date(v) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function badgeClassForStage(stage) {
    const s = String(stage || "");
    if (s === "Won" || s === "Customer Onboarding") return "is-green";
    if (s === "Qualified" || s === "Quotation" || s === "Negotiation") return "is-blue";
    if (s === "Lost" || s === "Disqualified") return "is-red";
    if (s === "On Hold") return "is-amber";
    return "is-purple";
  }

  function badgeClassForActionStatus(st) {
    if (st === "Completed") return "is-green";
    if (st === "Overdue") return "is-red";
    if (st === "Rescheduled" || st === "In Progress") return "is-amber";
    if (st === "Cancelled") return "";
    return "is-blue";
  }

  function badgeClassForVerification(v) {
    if (v && v.is_physically_verified) return "is-green";
    if (v && v.verification_status === "Verified" && v.verification_method === "Phone Confirmation") return "is-amber";
    if (v && v.verification_status === "Verified") return "is-blue";
    if (v && v.verification_status === "Rejected") return "is-red";
    return "is-amber";
  }

  function readFileAsAttachment(inputEl) {
    return new Promise((resolve, reject) => {
      const file = inputEl?.files?.[0];
      if (!file) return resolve(null);
      if (file.size > MAX_ATTACHMENT_BYTES) {
        return reject(new Error("File exceeds 2 MB maximum limit."));
      }
      const mime = String(file.type || "").toLowerCase();
      if (!ALLOWED_MIMES.has(mime)) {
        return reject(new Error("Unsupported file type. Allowed: PDF, PNG, JPG, WEBP, TXT, XLSX, DOCX."));
      }
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const b64 = res.includes(",") ? res.split(",").pop() : res;
        resolve({ name: file.name, mime, data: b64 });
      };
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(file);
    });
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        resolve(res.includes(",") ? res.split(",").pop() : res);
      };
      reader.onerror = () => reject(new Error("Could not read Excel file."));
      reader.readAsDataURL(file);
    });
  }

  function getSavedLayout() {
    if (window.erpFormCompletionNav?.getSavedLayout) {
      return window.erpFormCompletionNav.getSavedLayout();
    }
    try {
      const k = localStorage.getItem("raja_erp_form_layout");
      return LAYOUT_OPTIONS.some((o) => o.key === k) ? k : "excel";
    } catch {
      return "excel";
    }
  }

  function applyLayout(key) {
    if (window.erpFormCompletionNav?.applyFormLayout) {
      return window.erpFormCompletionNav.applyFormLayout(key);
    }
    const valid = LAYOUT_OPTIONS.some((o) => o.key === key) ? key : "excel";
    document.documentElement.setAttribute("data-erp-layout", valid);
    try {
      localStorage.setItem("raja_erp_form_layout", valid);
    } catch {}
    document.querySelectorAll(".erp-uni-layout-sel").forEach((s) => {
      if (s.value !== valid) s.value = valid;
    });
    return valid;
  }

  function mountCrmLeadV3(opts = {}) {
    const getCid = typeof opts.cid === "function" ? opts.cid : () => Number(document.documentElement.dataset.activeCompanyId || 0);
    const activeCid = () => Number(getCid() || 1);
    const doFetch = window.erpPreviewDemo?.fetch || window.fetch.bind(window);

    let host = opts.host || null;
    if (!host && window.erpWindowManager?.mount) {
      host = window.erpWindowManager.mount("LDM-01", {
        title: "CRM · LEAD & ACTION MANAGEMENT",
        tcode: "LDM-01",
        module: "CRM",
        fresh: true,
        inSplit: Boolean(opts.inSplit),
        onClose: opts.onClose
      });
    }
    if (!host) return;

    const state = {
      view: opts.initialView || "dashboard", // dashboard | register | new | workspace
      wsTab: "info", // info | contacts | actions | activities | verifications | requirements | conversion
      meta: {
        currentUser: { id: null, name: "" },
        sources: [],
        executives: [],
        funnelStages: ["New Lead", "Contact Attempted", "Contact Established", "Business Verification", "Requirement Identified", "Qualified", "Quotation", "Negotiation", "Won", "Customer Onboarding"],
        sideStages: ["On Hold", "Lost", "Disqualified"],
        allStages: [],
        reasonRequiredStages: ["On Hold", "Lost", "Disqualified"],
        actionTypes: ["Phone Call", "Email", "WhatsApp", "Meeting", "Site Visit", "Address Verification", "Document Collection", "Follow-up"],
        actionStatuses: ["Pending", "In Progress", "Completed", "Rescheduled", "Cancelled", "Overdue"],
        actionPriorities: ["Low", "Medium", "High", "Urgent"],
        phoneCallOutcomes: ["Connected", "Not Answered", "Busy", "Wrong Number", "Callback Requested", "Meeting Scheduled"],
        generalOutcomes: ["Completed", "Response Received", "Awaiting Response", "Information Collected", "Documents Received", "Verified", "Follow-up Required", "Not Reachable", "Declined"],
        interestLevels: ["Not Assessed", "Cold", "Warm", "Hot", "Interested", "Not Interested"],
        addressTypes: ["Registered Office", "Head Office", "Factory", "Warehouse", "Branch", "Other"],
        verificationMethods: ["Phone Confirmation", "Physical Visit", "Document Verification", "Online Verification"],
        verificationStatuses: ["Pending", "Partially Verified", "Verified", "Rejected"],
        qualificationStatuses: ["Pending", "In Discovery", "Qualified", "Not Qualified"],
        serviceTemplates: {}
      },
      dashboard: {
        totalLeads: 0, newLeads: 0, activeLeads: 0, todaysFollowups: 0,
        overdueFollowups: 0, overdueLeadCount: 0, pendingVerifications: 0,
        qualifiedLeads: 0, convertedCustomers: 0, lostLeads: 0, conversionPct: 0,
        sourcePerformance: [], executivePerformance: []
      },
      leads: [],
      filters: { view: "all", q: "", stage: "", source: "", executive: "" },
      detail: null, // { lead, contacts, actions, activities, verifications, requirement, stageHistory }
      dupMatches: [],
      statusMsg: "",
      statusKind: "info"
    };

    async function apiJson(url, reqOpts = {}) {
      const headers = Object.assign({ "x-company-id": String(activeCid()) }, reqOpts.headers || {});
      if (reqOpts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
      const resp = await doFetch(url, Object.assign({}, reqOpts, { headers, credentials: "same-origin" }));
      let data = {};
      try { data = await resp.json(); } catch {}
      if (!resp.ok) {
        const err = new Error(data.message || `Request failed (${resp.status})`);
        err.status = resp.status;
        err.data = data;
        throw err;
      }
      return data;
    }

    async function downloadAuthFile(url, fallbackName) {
      try {
        const resp = await doFetch(url, { headers: { "x-company-id": String(activeCid()) }, credentials: "same-origin" });
        if (!resp.ok) {
          let msg = `Download failed (${resp.status})`;
          try { const j = await resp.json(); if (j.message) msg = j.message; } catch {}
          throw new Error(msg);
        }
        const blob = await resp.blob();
        const a = document.createElement("a");
        const objUrl = URL.createObjectURL(blob);
        a.href = objUrl;
        a.download = fallbackName || "download";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
      } catch (e) {
        setStatus(e.message, "error");
      }
    }

    function setStatus(msg, kind = "info") {
      state.statusMsg = msg || "";
      state.statusKind = kind;
      const el = host.querySelector("#crm3StatusBar");
      if (!el) return;
      if (!msg) {
        el.hidden = true;
        el.innerHTML = "";
        return;
      }
      el.hidden = false;
      el.className = `crm3-status is-${kind}`;
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="crm3-btn crm3-btn-xs" id="crm3StatusClose">×</button>`;
      el.querySelector("#crm3StatusClose")?.addEventListener("click", () => setStatus(""));
    }

    async function loadMeta() {
      const d = await apiJson("/api/crm-leads/meta");
      if (d && d.success) state.meta = Object.assign(state.meta, d);
    }

    async function loadDashboard() {
      const d = await apiJson("/api/crm-leads/dashboard");
      if (d && d.dashboard) state.dashboard = d.dashboard;
    }

    async function loadRegister() {
      const qs = new URLSearchParams();
      if (state.filters.view) qs.set("view", state.filters.view);
      if (state.filters.q) qs.set("q", state.filters.q);
      if (state.filters.stage) qs.set("stage", state.filters.stage);
      if (state.filters.source) qs.set("source", state.filters.source);
      if (state.filters.executive) qs.set("executive", state.filters.executive);
      const d = await apiJson(`/api/crm-leads?${qs.toString()}`);
      state.leads = Array.isArray(d.leads) ? d.leads : [];
      if (d.dashboard) state.dashboard = d.dashboard;
    }

    async function openLeadWorkspace(leadId, tab = "info") {
      try {
        const d = await apiJson(`/api/crm-leads/${leadId}`);
        state.detail = d;
        state.wsTab = tab || "info";
        state.view = "workspace";
        render();
      } catch (e) {
        setStatus(e.message, "error");
      }
    }

    async function reloadActiveLead() {
      if (!state.detail?.lead?.lead_id) return;
      const d = await apiJson(`/api/crm-leads/${state.detail.lead.lead_id}`);
      state.detail = d;
    }

    function openModal({ title, bodyHtml, footHtml, onMount }) {
      closeModal();
      const backdrop = document.createElement("div");
      backdrop.className = "crm3-modal-backdrop";
      backdrop.id = "crm3ActiveModal";
      backdrop.innerHTML = `
        <div class="crm3-modal" role="dialog" aria-modal="true">
          <div class="crm3-modal-head">
            <h4>${esc(title)}</h4>
            <button type="button" class="crm3-btn crm3-btn-xs" data-crm-modal-close="1">×</button>
          </div>
          <div class="crm3-modal-body">${bodyHtml}</div>
          <div class="crm3-modal-foot">${footHtml || '<button type="button" class="crm3-btn" data-crm-modal-close="1">Close</button>'}</div>
        </div>
      `;
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop || e.target.closest("[data-crm-modal-close]")) closeModal();
      });
      document.body.appendChild(backdrop);
      if (typeof onMount === "function") onMount(backdrop);
      return backdrop;
    }

    function closeModal() {
      document.getElementById("crm3ActiveModal")?.remove();
    }

    // ---------- Shared Option HTML ----------
    function renderServiceDatalist() {
      const keys = Object.keys(state.meta.serviceTemplates || {}).filter(Boolean);
      return `<datalist id="crm3ServiceList">${keys.map((k) => `<option value="${esc(k)}">`).join("")}</datalist>`;
    }

    function renderSourceOptions(selected) {
      const list = state.meta.sources || [];
      let html = `<option value="">-- Select Lead Source (LSM-01) --</option>`;
      let found = false;
      list.forEach((s) => {
        const isSel = selected && String(selected) === String(s.name);
        if (isSel) found = true;
        html += `<option value="${esc(s.name)}" data-id="${esc(s.id)}" ${isSel ? "selected" : ""}>${esc(s.name)}${s.code ? ` (${esc(s.code)})` : ""}</option>`;
      });
      if (selected && !found) html += `<option value="${esc(selected)}" selected>${esc(selected)}</option>`;
      return html;
    }

    function renderExecOptions(selected) {
      const list = state.meta.executives || [];
      let html = `<option value="">-- Assign Executive --</option>`;
      let found = false;
      list.forEach((e) => {
        const isSel = selected && String(selected) === String(e.name);
        if (isSel) found = true;
        html += `<option value="${esc(e.name)}" data-id="${esc(e.id)}" ${isSel ? "selected" : ""}>${esc(e.name)}${e.code ? ` (${esc(e.code)})` : ""}</option>`;
      });
      if (selected && !found) html += `<option value="${esc(selected)}" selected>${esc(selected)}</option>`;
      return html;
    }

    // ---------- Main Render ----------
    function render() {
      const activeLayout = getSavedLayout();
      host.innerHTML = `
        <section class="crm3-shell" data-form-code="LDM-01">
          <header class="crm3-topbar">
            <div class="crm3-title-block">
              <span class="crm3-tcode-badge">LDM-01</span>
              <div>
                <h2 class="crm3-title">CRM · LEAD &amp; ACTION MANAGEMENT</h2>
                <div class="crm3-subtitle">Multi-business lead tracking, action plans, verification &amp; MIS</div>
              </div>
            </div>
            <div class="crm3-topbar-right">
              <div class="crm3-layout-slot">
                <label class="erp-uni-layout-wrap" title="Switch ERP Layout Theme">
                  <span class="erp-uni-layout-lbl">Layout:</span>
                  <select class="erp-uni-layout-sel" id="crm3LayoutSelect" aria-label="CRM Form Layout">
                    ${LAYOUT_OPTIONS.map((o) => `<option value="${esc(o.key)}" ${o.key === activeLayout ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                  </select>
                </label>
              </div>
              <nav class="crm3-top-nav" aria-label="CRM Views">
                <button type="button" class="crm3-top-nav-btn ${state.view === "dashboard" ? "is-active" : ""}" data-nav="dashboard">MIS Dashboard</button>
                <button type="button" class="crm3-top-nav-btn ${state.view === "register" ? "is-active" : ""}" data-nav="register">Lead Register (${state.dashboard.totalLeads || 0})</button>
                <button type="button" class="crm3-top-nav-btn is-cta ${state.view === "new" ? "is-active" : ""}" data-nav="new">+ New Lead</button>
                <button type="button" class="crm3-top-nav-btn" id="crm3RefreshBtn" title="Refresh data">↻</button>
                <button type="button" class="crm3-top-nav-btn" id="crm3CloseBtn" title="Close LDM-01">×</button>
              </nav>
            </div>
          </header>
          <div id="crm3StatusBar" class="crm3-status is-${esc(state.statusKind)}" ${state.statusMsg ? "" : "hidden"}>
            ${state.statusMsg ? `<span>${esc(state.statusMsg)}</span><button type="button" class="crm3-btn crm3-btn-xs" id="crm3StatusClose">×</button>` : ""}
          </div>
          <div id="crm3Body"></div>
          ${renderServiceDatalist()}
        </section>
      `;

      applyLayout(activeLayout);
      host.querySelector("#crm3LayoutSelect")?.addEventListener("change", (e) => {
        applyLayout(e.target.value);
      });
      host.querySelectorAll("[data-nav]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const target = btn.dataset.nav;
          state.dupMatches = [];
          state.view = target;
          try {
            if (target === "dashboard") await loadDashboard();
            if (target === "register") await loadRegister();
          } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
      host.querySelector("#crm3RefreshBtn")?.addEventListener("click", async () => {
        try {
          await loadMeta();
          if (state.view === "dashboard") await loadDashboard();
          else if (state.view === "register") await loadRegister();
          else if (state.view === "workspace") await reloadActiveLead();
          setStatus("Refreshed.", "success");
          render();
        } catch (e) { setStatus(e.message, "error"); }
      });
      host.querySelector("#crm3CloseBtn")?.addEventListener("click", () => {
        window.erpWindowManager?.close?.("LDM-01");
      });
      host.querySelector("#crm3StatusClose")?.addEventListener("click", () => setStatus(""));

      const body = host.querySelector("#crm3Body");
      if (state.view === "dashboard") renderDashboardView(body);
      else if (state.view === "register") renderRegisterView(body);
      else if (state.view === "new") renderNewLeadView(body);
      else if (state.view === "workspace") renderWorkspaceView(body);
    }

    // ---------- 1. MIS DASHBOARD ----------
    function renderDashboardView(body) {
      const d = state.dashboard;
      const kpis = [
        { key: "all", label: "Total Leads", val: d.totalLeads, sub: "All active records", cls: "" },
        { key: "new", label: "New Leads", val: d.newLeads, sub: "Awaiting first action", cls: "is-teal" },
        { key: "active", label: "Active Leads", val: d.activeLeads, sub: "In open funnel", cls: "" },
        { key: "today", label: "Today's Follow-ups", val: d.todaysFollowups, sub: "Scheduled for today", cls: "is-amber" },
        { key: "overdue", label: "Overdue Follow-ups", val: d.overdueFollowups, sub: `${d.overdueLeadCount || 0} lead(s) overdue`, cls: "is-red" },
        { key: "pending_verification", label: "Pending Verifications", val: d.pendingVerifications, sub: "Address / business check", cls: "is-amber" },
        { key: "qualified", label: "Qualified Leads", val: d.qualifiedLeads, sub: "Ready for proposal", cls: "is-teal" },
        { key: "converted", label: "Converted Customers", val: d.convertedCustomers, sub: "Won / PRT-01 linked", cls: "is-green" },
        { key: "lost", label: "Lost / Disqualified", val: d.lostLeads, sub: "Closed with reason", cls: "is-slate" },
        { key: "converted", label: "Conversion %", val: `${d.conversionPct}%`, sub: "Converted ÷ Total Leads", cls: "is-green" }
      ];

      body.innerHTML = `
        <div class="crm3-kpi-grid">
          ${kpis.map((k) => `
            <button type="button" class="crm3-kpi-card ${k.cls}" data-kpi-view="${esc(k.key)}">
              <span class="crm3-kpi-label">${esc(k.label)}</span>
              <span class="crm3-kpi-val">${esc(k.val)}</span>
              <span class="crm3-kpi-sub">${esc(k.sub)} →</span>
            </button>
          `).join("")}
        </div>
        <div class="crm3-mis-split" style="margin-top:8px;">
          <section class="crm3-card">
            <div class="crm3-card-head">
              <h3>Source-wise Performance (LSM-01)</h3>
              <small>Live calculated counts</small>
            </div>
            <div class="crm3-table-wrap">
              <table class="crm3-table">
                <thead><tr><th>Lead Source</th><th>Total</th><th>Qualified</th><th>Converted</th><th>Lost</th><th>Conv %</th></tr></thead>
                <tbody>
                  ${(d.sourcePerformance || []).length ? d.sourcePerformance.map((r) => `
                    <tr>
                      <td><button type="button" class="crm3-btn crm3-btn-xs" data-filter-source="${esc(r.source)}">${esc(r.source)}</button></td>
                      <td class="crm3-mono">${r.total}</td>
                      <td class="crm3-mono">${r.qualified}</td>
                      <td class="crm3-mono">${r.converted}</td>
                      <td class="crm3-mono">${r.lost}</td>
                      <td class="crm3-mono">${r.total ? ((r.converted / r.total) * 100).toFixed(1) : "0.0"}%</td>
                    </tr>
                  `).join("") : `<tr><td colspan="6" class="crm3-empty">No leads yet. Create your first lead to populate source performance.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>
          <section class="crm3-card">
            <div class="crm3-card-head">
              <h3>Executive-wise Performance</h3>
              <small>Workload &amp; conversion</small>
            </div>
            <div class="crm3-table-wrap">
              <table class="crm3-table">
                <thead><tr><th>Executive</th><th>Total</th><th>Active</th><th>Overdue</th><th>Converted</th><th>Conv %</th></tr></thead>
                <tbody>
                  ${(d.executivePerformance || []).length ? d.executivePerformance.map((r) => `
                    <tr>
                      <td><button type="button" class="crm3-btn crm3-btn-xs" data-filter-exec="${esc(r.executive)}">${esc(r.executive)}</button></td>
                      <td class="crm3-mono">${r.total}</td>
                      <td class="crm3-mono">${r.active}</td>
                      <td class="crm3-mono" style="color:${r.overdue ? "#dc2626" : "inherit"}">${r.overdue}</td>
                      <td class="crm3-mono">${r.converted}</td>
                      <td class="crm3-mono">${r.total ? ((r.converted / r.total) * 100).toFixed(1) : "0.0"}%</td>
                    </tr>
                  `).join("") : `<tr><td colspan="6" class="crm3-empty">No leads assigned yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      `;

      body.querySelectorAll("[data-kpi-view]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          state.filters = { view: btn.dataset.kpiView, q: "", stage: "", source: "", executive: "" };
          state.view = "register";
          try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
      body.querySelectorAll("[data-filter-source]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const src = btn.dataset.filterSource === "Unspecified" ? "" : btn.dataset.filterSource;
          state.filters = { view: "all", q: "", stage: "", source: src, executive: "" };
          state.view = "register";
          try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
      body.querySelectorAll("[data-filter-exec]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const ex = btn.dataset.filterExec === "Unassigned" ? "" : btn.dataset.filterExec;
          state.filters = { view: "all", q: "", stage: "", source: "", executive: ex };
          state.view = "register";
          try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
    }

    // ---------- 2. LEAD REGISTER ----------
    function renderRegisterView(body) {
      const views = [
        { key: "all", label: "All Leads" },
        { key: "my", label: "My Leads" },
        { key: "new", label: "New" },
        { key: "active", label: "Active" },
        { key: "today", label: "Today's Follow-ups" },
        { key: "overdue", label: "Overdue Actions" },
        { key: "pending_verification", label: "Pending Verification" },
        { key: "qualified", label: "Qualified" },
        { key: "lost", label: "Lost / Disqualified" },
        { key: "converted", label: "Converted" }
      ];
      const allStages = [...(state.meta.funnelStages || []), ...(state.meta.sideStages || [])];

      body.innerHTML = `
        <section class="crm3-card">
          <div class="crm3-filter-chips">
            ${views.map((v) => `<button type="button" class="crm3-chip ${state.filters.view === v.key ? "is-active" : ""}" data-reg-view="${v.key}">${esc(v.label)}</button>`).join("")}
          </div>
          <div class="crm3-toolbar">
            <input type="text" class="crm3-search-input" id="crm3RegSearch" placeholder="Search Lead ID, Business, Contact, Mobile, Email, Service..." value="${esc(state.filters.q)}">
            <select id="crm3RegStage">
              <option value="">All Stages</option>
              ${allStages.map((s) => `<option value="${esc(s)}" ${state.filters.stage === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
            <select id="crm3RegSource">
              <option value="">All Sources</option>
              ${(state.meta.sources || []).map((s) => `<option value="${esc(s.name)}" ${state.filters.source === s.name ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
            </select>
            <button type="button" class="crm3-btn crm3-btn-primary" id="crm3RegApply">Filter</button>
            <button type="button" class="crm3-btn" id="crm3RegClear">Clear</button>
            <div class="crm3-toolbar-spacer"></div>
            <button type="button" class="crm3-btn crm3-btn-success" id="crm3RegNew">+ New Lead</button>
            <button type="button" class="crm3-btn" id="crm3RegTpl">Template .xlsx</button>
            <button type="button" class="crm3-btn" id="crm3RegImport">Import Excel</button>
            <input type="file" id="crm3RegImportFile" accept=".xlsx" hidden>
            <button type="button" class="crm3-btn" id="crm3RegExport">Export .xlsx</button>
          </div>
          <div class="crm3-table-wrap">
            <table class="crm3-table">
              <thead>
                <tr>
                  <th>Lead ID</th>
                  <th>Business / Contact</th>
                  <th>Mobile / Email</th>
                  <th>Source</th>
                  <th>Service</th>
                  <th>Stage</th>
                  <th>Executive</th>
                  <th>Next Follow-up</th>
                  <th>Actions / Verif</th>
                  <th>Manage</th>
                </tr>
              </thead>
              <tbody>
                ${state.leads.length ? state.leads.map((l) => `
                  <tr>
                    <td class="crm3-mono">
                      ${esc(l.lead_code)}
                      <div style="font-weight:400;font-size:10px;color:#64748b;">${esc(fmtDate(l.created_at))}</div>
                    </td>
                    <td>
                      <strong>${esc(l.business_name || l.contact_person_name || "—")}</strong>
                      ${l.business_name && l.contact_person_name ? `<div style="font-size:10.5px;color:#475569;">${esc(l.contact_person_name)}${l.designation ? ` · ${esc(l.designation)}` : ""}</div>` : ""}
                      ${l.converted_party_code ? `<span class="crm3-badge is-green">PRT-01: ${esc(l.converted_party_code)}</span>` : ""}
                    </td>
                    <td>
                      <div>${esc(l.mobile_number || "—")}</div>
                      <div style="font-size:10.5px;color:#475569;">${esc(l.email || "")}</div>
                    </td>
                    <td>${esc(l.lead_source || "—")}${l.source_reference ? `<div style="font-size:10px;color:#64748b;">Ref: ${esc(l.source_reference)}</div>` : ""}</td>
                    <td>${esc(l.interested_service || "—")}</td>
                    <td><span class="crm3-badge ${badgeClassForStage(l.lead_stage)}">${esc(l.lead_stage)}</span></td>
                    <td>${esc(l.assigned_executive || "—")}</td>
                    <td>
                      ${l.next_followup_at ? `<div>${esc(fmtDateTime(l.next_followup_at))}</div>` : `<span style="color:#94a3b8;">None planned</span>`}
                      ${l.overdue_action_count ? `<span class="crm3-badge is-red">${l.overdue_action_count} Overdue</span>` : ""}
                    </td>
                    <td>
                      <div style="font-size:10.5px;">Pending: <strong>${l.pending_action_count || 0}</strong></div>
                      <div style="font-size:10.5px;">Phys. Verif: <strong>${l.physically_verified_count || 0}</strong> / ${l.verification_count || 0}</div>
                    </td>
                    <td>
                      <div style="display:flex;flex-direction:column;gap:3px;">
                        <button type="button" class="crm3-btn crm3-btn-primary crm3-btn-xs" data-open-lead="${l.lead_id}" data-open-tab="info">Workspace</button>
                        <button type="button" class="crm3-btn crm3-btn-xs" data-open-lead="${l.lead_id}" data-open-tab="activities">Timeline (${l.activity_count || 0})</button>
                      </div>
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="10" class="crm3-empty">No leads match the selected filter. Click <strong>+ New Lead</strong> or <strong>Import Excel</strong> to add leads.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      `;

      body.querySelectorAll("[data-reg-view]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          state.filters.view = btn.dataset.regView;
          try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
          render();
        });
      });
      const applyFilters = async () => {
        state.filters.q = body.querySelector("#crm3RegSearch")?.value.trim() || "";
        state.filters.stage = body.querySelector("#crm3RegStage")?.value || "";
        state.filters.source = body.querySelector("#crm3RegSource")?.value || "";
        try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
        render();
      };
      body.querySelector("#crm3RegApply")?.addEventListener("click", applyFilters);
      body.querySelector("#crm3RegSearch")?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyFilters(); });
      body.querySelector("#crm3RegClear")?.addEventListener("click", async () => {
        state.filters = { view: "all", q: "", stage: "", source: "", executive: "" };
        try { await loadRegister(); } catch (e) { setStatus(e.message, "error"); }
        render();
      });
      body.querySelector("#crm3RegNew")?.addEventListener("click", () => {
        state.dupMatches = [];
        state.view = "new";
        render();
      });
      body.querySelector("#crm3RegTpl")?.addEventListener("click", () => downloadAuthFile("/api/crm-leads/excel/template.xlsx", "RAJA_ERP_CRM_Lead_Template.xlsx"));
      body.querySelector("#crm3RegExport")?.addEventListener("click", () => {
        const qs = new URLSearchParams();
        if (state.filters.view) qs.set("view", state.filters.view);
        if (state.filters.q) qs.set("q", state.filters.q);
        if (state.filters.stage) qs.set("stage", state.filters.stage);
        downloadAuthFile(`/api/crm-leads/excel/export.xlsx?${qs.toString()}`, "RAJA_ERP_CRM_Lead_Register.xlsx");
      });
      const fileInp = body.querySelector("#crm3RegImportFile");
      body.querySelector("#crm3RegImport")?.addEventListener("click", () => fileInp?.click());
      fileInp?.addEventListener("change", async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        try {
          const b64 = await readFileAsBase64(f);
          const preview = await apiJson("/api/crm-leads/excel/import", {
            method: "POST",
            body: JSON.stringify({ fileBase64: b64, mode: "preview" })
          });
          openModal({
            title: `Excel Import Validation — ${preview.validCount} Valid, ${preview.errorCount} Flagged`,
            bodyHtml: `
              <p style="margin:0 0 8px;">Total rows scanned: <strong>${preview.totalRows}</strong>. Potential duplicates and invalid rows are never imported or merged automatically.</p>
              ${preview.errors?.length ? `
                <div class="crm3-dup-panel">
                  <h4>Rows Skipped / Flagged (${preview.errors.length})</h4>
                  ${preview.errors.slice(0, 30).map((er) => `<div class="crm3-dup-item"><span>Row ${esc(er.row)}: ${esc(er.message)}</span></div>`).join("")}
                </div>` : ""}
              ${preview.validRows?.length ? `
                <div class="crm3-table-wrap">
                  <table class="crm3-table">
                    <thead><tr><th>Row</th><th>Business Name</th><th>Contact</th><th>Mobile</th><th>Email</th><th>Source</th></tr></thead>
                    <tbody>${preview.validRows.slice(0, 40).map((r) => `
                      <tr><td>${r.row}</td><td>${esc(r.business_name)}</td><td>${esc(r.contact_person_name)}</td><td>${esc(r.mobile_number)}</td><td>${esc(r.email)}</td><td>${esc(r.lead_source)}</td></tr>
                    `).join("")}</tbody>
                  </table>
                </div>` : `<div class="crm3-empty">No valid rows ready to import.</div>`}
            `,
            footHtml: `
              <button type="button" class="crm3-btn" data-crm-modal-close="1">Cancel</button>
              <button type="button" class="crm3-btn crm3-btn-success" id="crm3CommitImportBtn" ${preview.validCount ? "" : "disabled"}>Import ${preview.validCount} Valid Lead(s)</button>
            `,
            onMount(m) {
              m.querySelector("#crm3CommitImportBtn")?.addEventListener("click", async () => {
                try {
                  const res = await apiJson("/api/crm-leads/excel/import", {
                    method: "POST",
                    body: JSON.stringify({ fileBase64: b64, mode: "commit" })
                  });
                  closeModal();
                  setStatus(`Imported ${res.inserted} lead(s) (${res.errorCount} skipped).`, "success");
                  await loadRegister();
                  render();
                } catch (e) { setStatus(e.message, "error"); }
              });
            }
          });
        } catch (e) {
          setStatus(e.message, "error");
        } finally {
          fileInp.value = "";
        }
      });
      body.querySelectorAll("[data-open-lead]").forEach((btn) => {
        btn.addEventListener("click", () => openLeadWorkspace(Number(btn.dataset.openLead), btn.dataset.openTab));
      });
    }

    // ---------- 3. NEW LEAD CREATION FORM (ALL 14 FIELDS) ----------
    function renderNewLeadView(body) {
      const me = state.meta.currentUser?.name || "";
      body.innerHTML = `
        <section class="crm3-card">
          <div class="crm3-card-head">
            <h3>New Lead Creation</h3>
            <small>Enter minimum identifiable info (Business Name, Contact Person, Mobile, or Email). GSTIN/PAN/bank details are NOT required at lead stage.</small>
          </div>
          <div class="crm3-card-body">
            <div id="crm3DupContainer"></div>
            <form id="crm3NewLeadForm" autocomplete="off">
              <div class="crm3-form-grid">
                <div class="crm3-field"><label class="crm3-field-label">Lead ID</label><div class="crm3-field-ctrl"><input type="text" value="AUTO ON SAVE (LD-YYYYMM-XXXX)" readonly></div></div>
                <div class="crm3-field"><label class="crm3-field-label">Creation Date &amp; Time</label><div class="crm3-field-ctrl"><input type="text" value="${esc(fmtDateTime(new Date().toISOString()))} (Auto)" readonly></div></div>
                <div class="crm3-field">
                  <label class="crm3-field-label" for="nlSource">Lead Source (LSM-01)</label>
                  <div class="crm3-field-ctrl">
                    <select id="nlSource" name="lead_source">${renderSourceOptions("")}</select>
                    <button type="button" class="crm3-btn crm3-btn-xs" id="nlOpenLsm" title="Open LSM-01 Lead Source Master">+</button>
                  </div>
                </div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlSourceRef">Source Reference</label><div class="crm3-field-ctrl"><input id="nlSourceRef" name="source_reference" maxlength="180" placeholder="Campaign / Referral / Portal ID"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlBiz">Business Name</label><div class="crm3-field-ctrl"><input id="nlBiz" name="business_name" maxlength="240" placeholder="Company / Shop / Firm name"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlContact">Contact Person Name</label><div class="crm3-field-ctrl"><input id="nlContact" name="contact_person_name" maxlength="180"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlDesig">Designation</label><div class="crm3-field-ctrl"><input id="nlDesig" name="designation" maxlength="140" placeholder="Owner / Manager / Purchase Head"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlMobile">Mobile Number</label><div class="crm3-field-ctrl"><input id="nlMobile" name="mobile_number" maxlength="40" placeholder="10-digit mobile or landline"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlEmail">Email Address</label><div class="crm3-field-ctrl"><input id="nlEmail" name="email" type="email" maxlength="180"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlService">Interested Service</label><div class="crm3-field-ctrl"><input id="nlService" name="interested_service" list="crm3ServiceList" maxlength="160" placeholder="Optional — select or type"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlExec">Assigned Executive</label><div class="crm3-field-ctrl"><select id="nlExec" name="assigned_executive">${renderExecOptions(me)}</select></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="nlStatus">Lead Status</label><div class="crm3-field-ctrl"><select id="nlStatus" name="lead_status"><option>Active</option><option>On Hold</option><option>Inactive</option></select></div></div>
                <div class="crm3-field is-span-all"><label class="crm3-field-label" for="nlAddress">Available Business Address</label><div class="crm3-field-ctrl"><textarea id="nlAddress" name="address" maxlength="1500" placeholder="Whatever address info is available right now"></textarea></div></div>
                <div class="crm3-field is-span-all"><label class="crm3-field-label" for="nlRemarks">Initial Remarks</label><div class="crm3-field-ctrl"><textarea id="nlRemarks" name="initial_remarks" maxlength="2000" placeholder="Notes from initial inquiry or referral"></textarea></div></div>
              </div>
              <div class="crm3-form-actions">
                <button type="button" class="crm3-btn" id="nlCheckDupBtn">Check Duplicates</button>
                <button type="button" class="crm3-btn" id="nlCancelBtn">Cancel</button>
                <button type="submit" class="crm3-btn crm3-btn-success" id="nlSaveBtn">Save Lead</button>
              </div>
            </form>
          </div>
        </section>
      `;

      const form = body.querySelector("#crm3NewLeadForm");
      const getPayload = (confirmDup = false) => {
        const srcSel = form.querySelector("#nlSource");
        const exSel = form.querySelector("#nlExec");
        return {
          source_id: srcSel?.selectedOptions?.[0]?.dataset?.id || null,
          lead_source: srcSel?.value || "",
          source_reference: form.querySelector("#nlSourceRef").value.trim(),
          business_name: form.querySelector("#nlBiz").value.trim(),
          contact_person_name: form.querySelector("#nlContact").value.trim(),
          designation: form.querySelector("#nlDesig").value.trim(),
          mobile_number: form.querySelector("#nlMobile").value.trim(),
          email: form.querySelector("#nlEmail").value.trim(),
          interested_service: form.querySelector("#nlService").value.trim(),
          assigned_executive: exSel?.value || "",
          assigned_executive_id: exSel?.selectedOptions?.[0]?.dataset?.id || null,
          lead_status: form.querySelector("#nlStatus").value,
          address: form.querySelector("#nlAddress").value.trim(),
          initial_remarks: form.querySelector("#nlRemarks").value.trim(),
          confirm_duplicate: confirmDup
        };
      };

      const renderDupPanel = (matches, showProceedBtn) => {
        const wrap = body.querySelector("#crm3DupContainer");
        if (!wrap) return;
        if (!matches.length) {
          wrap.innerHTML = "";
          return;
        }
        wrap.innerHTML = `
          <div class="crm3-dup-panel">
            <h4>⚠ Possible Duplicate Lead(s) Detected — Review Before Saving (No Auto-Merge)</h4>
            ${matches.map((m) => `
              <div class="crm3-dup-item">
                <div>
                  <strong class="crm3-mono">${esc(m.lead_code)}</strong> · ${esc(m.business_name || m.contact_person_name)}
                  (${esc(m.mobile_number || m.email || "—")}) —
                  <span class="crm3-badge is-amber">Matched: ${esc((m.matched_on || []).join(", "))}</span>
                  <span class="crm3-badge">${esc(m.lead_stage)}</span>
                </div>
                <button type="button" class="crm3-btn crm3-btn-primary crm3-btn-xs" data-open-dup="${m.lead_id}">Review Existing</button>
              </div>
            `).join("")}
            ${showProceedBtn ? `
              <div style="margin-top:6px;display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="crm3-btn crm3-btn-warn crm3-btn-xs" id="nlForceCreateBtn">Proceed &amp; Create Separate Lead</button>
              </div>` : ""}
          </div>
        `;
        wrap.querySelectorAll("[data-open-dup]").forEach((b) => {
          b.addEventListener("click", () => openLeadWorkspace(Number(b.dataset.openDup), "info"));
        });
        wrap.querySelector("#nlForceCreateBtn")?.addEventListener("click", () => submitLead(true));
      };

      const submitLead = async (confirmDup = false) => {
        const payload = getPayload(confirmDup);
        try {
          const res = await apiJson("/api/crm-leads", { method: "POST", body: JSON.stringify(payload) });
          setStatus(`Lead ${res.lead.lead_code} created.`, "success");
          await loadDashboard();
          await openLeadWorkspace(res.lead.lead_id, "info");
        } catch (e) {
          if (e.status === 409 && e.data?.duplicates?.length) {
            renderDupPanel(e.data.duplicates, true);
            setStatus(e.message, "warn");
          } else {
            setStatus(e.message, "error");
          }
        }
      };

      body.querySelector("#nlOpenLsm")?.addEventListener("click", () => {
        if (window.erpForms?.openLeadSourceMaster) window.erpForms.openLeadSourceMaster({ forceSameTab: false });
        else if (window.erpTcodeRouter?.execute) window.erpTcodeRouter.execute("LSM-01");
      });
      body.querySelector("#nlCheckDupBtn")?.addEventListener("click", async () => {
        try {
          const res = await apiJson("/api/crm-leads/check-duplicate", { method: "POST", body: JSON.stringify(getPayload(false)) });
          renderDupPanel(res.matches || [], false);
          setStatus(res.matches?.length ? `${res.matches.length} possible duplicate(s) found.` : "No matching duplicates found.", res.matches?.length ? "warn" : "success");
        } catch (e) { setStatus(e.message, "error"); }
      });
      body.querySelector("#nlCancelBtn")?.addEventListener("click", async () => {
        state.view = "register";
        try { await loadRegister(); } catch {}
        render();
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submitLead(false);
      });
    }

    // ---------- 4. INTEGRATED 7-TAB LEAD WORKSPACE ----------
    function renderWorkspaceView(body) {
      const d = state.detail;
      if (!d?.lead) {
        body.innerHTML = `<div class="crm3-empty">Lead not loaded.</div>`;
        return;
      }
      const l = d.lead;
      const funnel = state.meta.funnelStages || [];
      const side = state.meta.sideStages || [];
      const currentIdx = funnel.indexOf(l.lead_stage);
      const tabs = [
        { key: "info", label: "Lead Information" },
        { key: "contacts", label: `Contact Persons (${d.contacts?.length || 0})` },
        { key: "actions", label: `Action Plan (${d.actions?.length || 0})` },
        { key: "activities", label: `Activity History (${d.activities?.length || 0})` },
        { key: "verifications", label: `Business Verification (${d.verifications?.length || 0})` },
        { key: "requirements", label: "Customer Requirements" },
        { key: "conversion", label: "Conversion History" }
      ];

      body.innerHTML = `
        <div class="crm3-ws-summary">
          <div class="crm3-ws-stat">
            <span>Lead ID &amp; Business</span>
            <strong><span class="crm3-mono">${esc(l.lead_code)}</span> · ${esc(l.business_name || l.contact_person_name || "Lead")}</strong>
          </div>
          <div class="crm3-ws-stat">
            <span>Current Stage</span>
            <strong><span class="crm3-badge ${badgeClassForStage(l.lead_stage)}">${esc(l.lead_stage)}</span></strong>
          </div>
          <div class="crm3-ws-stat">
            <span>Assigned Executive</span>
            <strong>${esc(l.assigned_executive || "Unassigned")}</strong>
          </div>
          <div class="crm3-ws-stat">
            <span>Last Activity</span>
            <strong>${l.last_activity_at ? esc(fmtDateTime(l.last_activity_at)) : "None logged"}</strong>
          </div>
          <div class="crm3-ws-stat">
            <span>Next Follow-up</span>
            <strong>${l.next_followup_at ? esc(fmtDateTime(l.next_followup_at)) : "Not scheduled"}</strong>
          </div>
          <div class="crm3-ws-stat">
            <span>Pending / Overdue Actions</span>
            <strong>${l.pending_action_count || 0} Pending ${l.overdue_action_count ? `<span class="crm3-badge is-red">${l.overdue_action_count} Overdue</span>` : ""}</strong>
          </div>
        </div>

        <section class="crm3-card" style="margin-top:7px;">
          <div class="crm3-stage-stepper" title="Click a stage to move this lead">
            ${funnel.map((st, idx) => `
              <button type="button" class="crm3-stage-step ${st === l.lead_stage ? "is-current" : (currentIdx > idx ? "is-done" : "")}" data-move-stage="${esc(st)}">${esc(st)}</button>
            `).join("")}
            <span style="flex:1 1 8px;"></span>
            ${side.map((st) => `
              <button type="button" class="crm3-stage-step is-side ${st === l.lead_stage ? "is-current" : ""}" data-move-stage="${esc(st)}">${esc(st)}</button>
            `).join("")}
          </div>
          <div class="crm3-ws-tabs" role="tablist">
            ${tabs.map((t) => `<button type="button" class="crm3-ws-tab ${state.wsTab === t.key ? "is-active" : ""}" data-ws-tab="${t.key}">${esc(t.label)}</button>`).join("")}
          </div>
          <div class="crm3-card-body" id="crm3WsTabBody"></div>
        </section>
      `;

      body.querySelectorAll("[data-ws-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.wsTab = btn.dataset.wsTab;
          render();
        });
      });

      body.querySelectorAll("[data-move-stage]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nextStage = btn.dataset.moveStage;
          if (nextStage === l.lead_stage) return;
          const reqReason = (state.meta.reasonRequiredStages || []).includes(nextStage);
          openModal({
            title: `Move Stage: ${l.lead_stage} → ${nextStage}`,
            bodyHtml: `
              <div class="crm3-form-grid" style="--crm-form-cols:1;">
                <div class="crm3-field"><label class="crm3-field-label" for="stgReason">Reason ${reqReason ? "*" : ""}</label><div class="crm3-field-ctrl"><input id="stgReason" maxlength="200" placeholder="${reqReason ? "Required for On Hold / Lost / Disqualified" : "Optional reason"}"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="stgRemarks">Remarks</label><div class="crm3-field-ctrl"><textarea id="stgRemarks" maxlength="1500"></textarea></div></div>
              </div>
            `,
            footHtml: `
              <button type="button" class="crm3-btn" data-crm-modal-close="1">Cancel</button>
              <button type="button" class="crm3-btn crm3-btn-primary" id="stgConfirmBtn">Confirm Stage Move</button>
            `,
            onMount(m) {
              m.querySelector("#stgConfirmBtn")?.addEventListener("click", async () => {
                try {
                  await apiJson(`/api/crm-leads/${l.lead_id}/stage`, {
                    method: "POST",
                    body: JSON.stringify({
                      stage: nextStage,
                      reason: m.querySelector("#stgReason").value.trim(),
                      remarks: m.querySelector("#stgRemarks").value.trim()
                    })
                  });
                  closeModal();
                  await reloadActiveLead();
                  setStatus(`Stage moved to "${nextStage}".`, "success");
                  render();
                } catch (e) { setStatus(e.message, "error"); }
              });
            }
          });
        });
      });

      const tabBody = body.querySelector("#crm3WsTabBody");
      if (state.wsTab === "info") renderTabInfo(tabBody, l);
      else if (state.wsTab === "contacts") renderTabContacts(tabBody, l, d.contacts || []);
      else if (state.wsTab === "actions") renderTabActions(tabBody, l, d.actions || [], d.contacts || []);
      else if (state.wsTab === "activities") renderTabActivities(tabBody, l, d.activities || [], d.contacts || []);
      else if (state.wsTab === "verifications") renderTabVerifications(tabBody, l, d.verifications || []);
      else if (state.wsTab === "requirements") renderTabRequirements(tabBody, l, d.requirement || {});
      else if (state.wsTab === "conversion") renderTabConversion(tabBody, l, d.stageHistory || []);
    }

    // --- Tab 1: Lead Information ---
    function renderTabInfo(tabBody, l) {
      tabBody.innerHTML = `
        <form id="wsInfoForm">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label">Lead ID</label><div class="crm3-field-ctrl"><input value="${esc(l.lead_code)}" readonly></div></div>
            <div class="crm3-field"><label class="crm3-field-label">Created Date &amp; Time</label><div class="crm3-field-ctrl"><input value="${esc(fmtDateTime(l.created_at))}" readonly></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiSource">Lead Source (LSM-01)</label><div class="crm3-field-ctrl"><select id="wiSource">${renderSourceOptions(l.lead_source)}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiSourceRef">Source Reference</label><div class="crm3-field-ctrl"><input id="wiSourceRef" value="${esc(l.source_reference)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiBiz">Business Name</label><div class="crm3-field-ctrl"><input id="wiBiz" value="${esc(l.business_name)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiContact">Contact Person</label><div class="crm3-field-ctrl"><input id="wiContact" value="${esc(l.contact_person_name)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiDesig">Designation</label><div class="crm3-field-ctrl"><input id="wiDesig" value="${esc(l.designation)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiMobile">Mobile Number</label><div class="crm3-field-ctrl"><input id="wiMobile" value="${esc(l.mobile_number)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiEmail">Email Address</label><div class="crm3-field-ctrl"><input id="wiEmail" type="email" value="${esc(l.email)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiService">Interested Service</label><div class="crm3-field-ctrl"><input id="wiService" list="crm3ServiceList" value="${esc(l.interested_service)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiExec">Assigned Executive</label><div class="crm3-field-ctrl"><select id="wiExec">${renderExecOptions(l.assigned_executive)}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wiStatus">Lead Status</label><div class="crm3-field-ctrl"><select id="wiStatus"><option ${l.lead_status === "Active" ? "selected" : ""}>Active</option><option ${l.lead_status === "On Hold" ? "selected" : ""}>On Hold</option><option ${l.lead_status === "Inactive" ? "selected" : ""}>Inactive</option></select></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wiAddr">Available Address</label><div class="crm3-field-ctrl"><textarea id="wiAddr">${esc(l.address)}</textarea></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wiRemarks">Initial Remarks</label><div class="crm3-field-ctrl"><textarea id="wiRemarks">${esc(l.initial_remarks)}</textarea></div></div>
          </div>
          <div class="crm3-form-actions">
            ${l.converted_party_code ? `<button type="button" class="crm3-btn" id="wiOpenPrtBtn">Open PRT-01 (${esc(l.converted_party_code)})</button>` : `<button type="button" class="crm3-btn crm3-btn-primary" id="wiConvertBtn">Convert to PRT-01 Customer</button>`}
            <button type="submit" class="crm3-btn crm3-btn-success">Save Changes</button>
          </div>
        </form>
      `;

      tabBody.querySelector("#wsInfoForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const srcSel = tabBody.querySelector("#wiSource");
        const exSel = tabBody.querySelector("#wiExec");
        try {
          await apiJson(`/api/crm-leads/${l.lead_id}`, {
            method: "PUT",
            body: JSON.stringify({
              source_id: srcSel?.selectedOptions?.[0]?.dataset?.id || null,
              lead_source: srcSel?.value || "",
              source_reference: tabBody.querySelector("#wiSourceRef").value.trim(),
              business_name: tabBody.querySelector("#wiBiz").value.trim(),
              contact_person_name: tabBody.querySelector("#wiContact").value.trim(),
              designation: tabBody.querySelector("#wiDesig").value.trim(),
              mobile_number: tabBody.querySelector("#wiMobile").value.trim(),
              email: tabBody.querySelector("#wiEmail").value.trim(),
              interested_service: tabBody.querySelector("#wiService").value.trim(),
              assigned_executive: exSel?.value || "",
              assigned_executive_id: exSel?.selectedOptions?.[0]?.dataset?.id || null,
              lead_status: tabBody.querySelector("#wiStatus").value,
              address: tabBody.querySelector("#wiAddr").value.trim(),
              initial_remarks: tabBody.querySelector("#wiRemarks").value.trim()
            })
          });
          await reloadActiveLead();
          setStatus("Lead information updated.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });

      tabBody.querySelector("#wiConvertBtn")?.addEventListener("click", () => openConvertModal(l));
      tabBody.querySelector("#wiOpenPrtBtn")?.addEventListener("click", () => {
        if (window.erpForms?.openPartyMaster) window.erpForms.openPartyMaster({ forceSameTab: false });
        else if (window.erpTcodeRouter?.execute) window.erpTcodeRouter.execute("PRT-01");
      });
    }

    function openConvertModal(l) {
      openModal({
        title: `Convert Lead ${l.lead_code} → PRT-01 Party Master (Customer)`,
        bodyHtml: `
          <p style="margin:0 0 8px;font-size:11.5px;">Checks existing <strong>PRT-01</strong> records first to avoid duplicates. Reuses existing party if matched, or creates a new <strong>PTY-XXXXXX</strong> party with role <strong>CUSTOMER</strong> and copies contacts &amp; verified addresses while preserving all lead history.</p>
          <div class="crm3-form-grid" style="--crm-form-cols:1;">
            <div class="crm3-field"><label class="crm3-field-label" for="cvLegal">Legal / Party Name *</label><div class="crm3-field-ctrl"><input id="cvLegal" value="${esc(l.business_name || l.contact_person_name)}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="cvRemarks">Conversion Remarks</label><div class="crm3-field-ctrl"><textarea id="cvRemarks" placeholder="Approval note for onboarding"></textarea></div></div>
          </div>
        `,
        footHtml: `
          <button type="button" class="crm3-btn" data-crm-modal-close="1">Cancel</button>
          <button type="button" class="crm3-btn crm3-btn-success" id="cvConfirmBtn">Approve &amp; Link to PRT-01</button>
        `,
        onMount(m) {
          m.querySelector("#cvConfirmBtn")?.addEventListener("click", async () => {
            try {
              const r = await apiJson(`/api/crm-leads/${l.lead_id}/convert`, {
                method: "POST",
                body: JSON.stringify({
                  legal_name: m.querySelector("#cvLegal").value.trim(),
                  remarks: m.querySelector("#cvRemarks").value.trim()
                })
              });
              closeModal();
              await reloadActiveLead();
              setStatus(r.reused ? `Linked to existing PRT-01 Party ${r.partyCode}.` : `Converted to new PRT-01 Customer ${r.partyCode}.`, "success");
              state.wsTab = "conversion";
              render();
            } catch (e) { setStatus(e.message, "error"); }
          });
        }
      });
    }

    // --- Tab 2: Contact Persons ---
    function renderTabContacts(tabBody, l, contacts) {
      tabBody.innerHTML = `
        <form id="wsContactForm" style="margin-bottom:10px;">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label" for="wcName">Contact Name *</label><div class="crm3-field-ctrl"><input id="wcName" required maxlength="180"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcDesig">Designation</label><div class="crm3-field-ctrl"><input id="wcDesig" maxlength="140"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcDept">Department</label><div class="crm3-field-ctrl"><input id="wcDept" maxlength="140"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcMobile">Mobile</label><div class="crm3-field-ctrl"><input id="wcMobile" maxlength="40"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcAlt">Alternate Phone</label><div class="crm3-field-ctrl"><input id="wcAlt" maxlength="40"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcEmail">Email</label><div class="crm3-field-ctrl"><input id="wcEmail" type="email" maxlength="180"></div></div>
            <div class="crm3-field"><label class="crm3-field-label">Flags</label><div class="crm3-field-ctrl"><label><input type="checkbox" id="wcPrimary" style="width:auto;height:auto;"> Primary</label><label style="margin-left:10px;"><input type="checkbox" id="wcDm" style="width:auto;height:auto;"> Decision Maker</label></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wcRem">Remarks</label><div class="crm3-field-ctrl"><input id="wcRem" maxlength="500"></div></div>
          </div>
          <div class="crm3-form-actions"><button type="submit" class="crm3-btn crm3-btn-success">+ Add Contact Person</button></div>
        </form>
        <div class="crm3-table-wrap">
          <table class="crm3-table">
            <thead><tr><th>Name</th><th>Designation / Dept</th><th>Mobile / Alt</th><th>Email</th><th>Flags</th><th>Remove</th></tr></thead>
            <tbody>
              ${contacts.length ? contacts.map((c) => `
                <tr>
                  <td><strong>${esc(c.contact_name)}</strong></td>
                  <td>${esc(c.designation || "—")}${c.department ? ` · ${esc(c.department)}` : ""}</td>
                  <td>${esc(c.mobile_number || "—")}${c.alternate_phone ? `<div style="font-size:10px;">Alt: ${esc(c.alternate_phone)}</div>` : ""}</td>
                  <td>${esc(c.email || "—")}</td>
                  <td>${c.is_primary ? `<span class="crm3-badge is-blue">Primary</span> ` : ""}${c.is_decision_maker ? `<span class="crm3-badge is-green">Decision Maker</span>` : ""}</td>
                  <td><button type="button" class="crm3-btn crm3-btn-danger crm3-btn-xs" data-del-contact="${c.contact_id}">Delete</button></td>
                </tr>
              `).join("") : `<tr><td colspan="6" class="crm3-empty">No contact persons added yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
      tabBody.querySelector("#wsContactForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await apiJson(`/api/crm-leads/${l.lead_id}/contacts`, {
            method: "POST",
            body: JSON.stringify({
              contact_name: tabBody.querySelector("#wcName").value.trim(),
              designation: tabBody.querySelector("#wcDesig").value.trim(),
              department: tabBody.querySelector("#wcDept").value.trim(),
              mobile_number: tabBody.querySelector("#wcMobile").value.trim(),
              alternate_phone: tabBody.querySelector("#wcAlt").value.trim(),
              email: tabBody.querySelector("#wcEmail").value.trim(),
              is_primary: tabBody.querySelector("#wcPrimary").checked,
              is_decision_maker: tabBody.querySelector("#wcDm").checked,
              remarks: tabBody.querySelector("#wcRem").value.trim()
            })
          });
          await reloadActiveLead();
          setStatus("Contact person added.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
      tabBody.querySelectorAll("[data-del-contact]").forEach((b) => {
        b.addEventListener("click", async () => {
          try {
            await apiJson(`/api/crm-leads/${l.lead_id}/contacts/${b.dataset.delContact}`, { method: "DELETE" });
            await reloadActiveLead();
            setStatus("Contact removed.", "success");
            render();
          } catch (err) { setStatus(err.message, "error"); }
        });
      });
    }

    // --- Tab 3: Action Plan ---
    function renderTabActions(tabBody, l, actions, contacts) {
      const types = state.meta.actionTypes || [];
      const priorities = state.meta.actionPriorities || [];
      tabBody.innerHTML = `
        <form id="wsActionForm" style="margin-bottom:10px;">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label" for="waType">Action Type</label><div class="crm3-field-ctrl"><select id="waType">${types.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="waPlanned">Planned Date &amp; Time</label><div class="crm3-field-ctrl"><input id="waPlanned" type="datetime-local" value="${esc(toLocalInputDateTime())}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="waAssign">Assigned Person</label><div class="crm3-field-ctrl"><select id="waAssign">${renderExecOptions(l.assigned_executive || state.meta.currentUser?.name)}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="waPriority">Priority</label><div class="crm3-field-ctrl"><select id="waPriority">${priorities.map((p) => `<option ${p === "Medium" ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="waReminder">Reminder Date &amp; Time</label><div class="crm3-field-ctrl"><input id="waReminder" type="datetime-local"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="waRemarks">Remarks</label><div class="crm3-field-ctrl"><input id="waRemarks" maxlength="1000"></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="waDesc">Action Description</label><div class="crm3-field-ctrl"><textarea id="waDesc" maxlength="1500" placeholder="Purpose of call, visit, document collection, etc."></textarea></div></div>
          </div>
          <div class="crm3-form-actions"><button type="submit" class="crm3-btn crm3-btn-success">+ Add Planned Action</button></div>
        </form>
        <div class="crm3-table-wrap">
          <table class="crm3-table">
            <thead><tr><th>Action ID</th><th>Type</th><th>Planned Date &amp; Time</th><th>Description</th><th>Assigned</th><th>Priority</th><th>Status</th><th>Controls</th></tr></thead>
            <tbody>
              ${actions.length ? actions.map((a) => {
                const eff = a.effective_status || a.action_status;
                const open = ["Pending", "In Progress", "Overdue"].includes(eff);
                return `
                  <tr>
                    <td class="crm3-mono">${esc(a.action_code)}</td>
                    <td><strong>${esc(a.action_type)}</strong></td>
                    <td>${esc(fmtDateTime(a.planned_at))}${a.reminder_at ? `<div style="font-size:10px;color:#64748b;">Rem: ${esc(fmtDateTime(a.reminder_at))}</div>` : ""}</td>
                    <td>${esc(a.description || "—")}${a.remarks ? `<div style="font-size:10px;color:#64748b;">${esc(a.remarks)}</div>` : ""}</td>
                    <td>${esc(a.assigned_person || "—")}</td>
                    <td><span class="crm3-badge ${a.priority === "Urgent" || a.priority === "High" ? "is-red" : ""}">${esc(a.priority)}</span></td>
                    <td><span class="crm3-badge ${badgeClassForActionStatus(eff)}">${esc(eff)}</span></td>
                    <td>
                      <div style="display:flex;flex-wrap:wrap;gap:3px;">
                        ${open ? `
                          <button type="button" class="crm3-btn crm3-btn-success crm3-btn-xs" data-act-complete="${a.action_id}">Complete Action</button>
                          <button type="button" class="crm3-btn crm3-btn-warn crm3-btn-xs" data-act-resched="${a.action_id}">Reschedule</button>
                          <button type="button" class="crm3-btn crm3-btn-danger crm3-btn-xs" data-act-cancel="${a.action_id}">Cancel</button>
                        ` : ""}
                        <button type="button" class="crm3-btn crm3-btn-xs" data-act-next="${a.action_id}">Create Next Action</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="8" class="crm3-empty">No planned actions yet. Schedule calls, visits, or follow-ups above.</td></tr>`}
            </tbody>
          </table>
        </div>
      `;

      tabBody.querySelector("#wsActionForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const asSel = tabBody.querySelector("#waAssign");
        try {
          await apiJson(`/api/crm-leads/${l.lead_id}/actions`, {
            method: "POST",
            body: JSON.stringify({
              action_type: tabBody.querySelector("#waType").value,
              planned_at: tabBody.querySelector("#waPlanned").value ? new Date(tabBody.querySelector("#waPlanned").value).toISOString() : null,
              assigned_person: asSel?.value || "",
              assigned_user_id: asSel?.selectedOptions?.[0]?.dataset?.id || null,
              priority: tabBody.querySelector("#waPriority").value,
              reminder_at: tabBody.querySelector("#waReminder").value ? new Date(tabBody.querySelector("#waReminder").value).toISOString() : null,
              description: tabBody.querySelector("#waDesc").value.trim(),
              remarks: tabBody.querySelector("#waRemarks").value.trim()
            })
          });
          await reloadActiveLead();
          setStatus("Planned action added.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });

      tabBody.querySelectorAll("[data-act-complete]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = actions.find((x) => Number(x.action_id) === Number(btn.dataset.actComplete));
          if (!act) return;
          const isPhone = act.action_type === "Phone Call";
          const outcomes = isPhone ? state.meta.phoneCallOutcomes : state.meta.generalOutcomes;
          openModal({
            title: `Complete Action ${act.action_code} (${act.action_type}) — Logs Immutable Activity`,
            bodyHtml: `
              <div class="crm3-form-grid" style="--crm-form-cols:1;">
                <div class="crm3-field"><label class="crm3-field-label" for="cpAt">Actual Date &amp; Time</label><div class="crm3-field-ctrl"><input id="cpAt" type="datetime-local" value="${esc(toLocalInputDateTime())}"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpContact">Contact Person</label><div class="crm3-field-ctrl"><input id="cpContact" value="${esc(l.contact_person_name || contacts[0]?.contact_name || "")}"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpOutcome">${isPhone ? "Phone Call Outcome *" : "Activity Outcome *"}</label><div class="crm3-field-ctrl"><select id="cpOutcome">${outcomes.map((o) => `<option>${esc(o)}</option>`).join("")}</select></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpInterest">Customer Interest</label><div class="crm3-field-ctrl"><select id="cpInterest">${(state.meta.interestLevels || []).map((i) => `<option>${esc(i)}</option>`).join("")}</select></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpDisc">Discussion Details</label><div class="crm3-field-ctrl"><textarea id="cpDisc"></textarea></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpNewInfo">New Information Received</label><div class="crm3-field-ctrl"><textarea id="cpNewInfo"></textarea></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpAtt">Attachment (≤ 2 MB)</label><div class="crm3-field-ctrl"><input id="cpAtt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.xlsx,.docx"></div></div>
                <div class="crm3-field"><label class="crm3-field-label">Create Next Action?</label><div class="crm3-field-ctrl"><label><input type="checkbox" id="cpMkNext" style="width:auto;height:auto;"> Schedule follow-up action automatically</label></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpNextType">Next Action Type</label><div class="crm3-field-ctrl"><select id="cpNextType">${types.map((t) => `<option ${t === "Follow-up" ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpNextDt">Next Follow-up Date</label><div class="crm3-field-ctrl"><input id="cpNextDt" type="datetime-local"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="cpNextDesc">Next Action Description</label><div class="crm3-field-ctrl"><input id="cpNextDesc" maxlength="500"></div></div>
              </div>
            `,
            footHtml: `<button type="button" class="crm3-btn" data-crm-modal-close="1">Cancel</button><button type="button" class="crm3-btn crm3-btn-success" id="cpSaveBtn">Complete &amp; Log Activity</button>`,
            onMount(m) {
              m.querySelector("#cpSaveBtn")?.addEventListener("click", async () => {
                try {
                  const att = await readFileAsAttachment(m.querySelector("#cpAtt"));
                  await apiJson(`/api/crm-leads/${l.lead_id}/actions/${act.action_id}/complete`, {
                    method: "POST",
                    body: JSON.stringify({
                      actual_at: m.querySelector("#cpAt").value ? new Date(m.querySelector("#cpAt").value).toISOString() : null,
                      contact_person: m.querySelector("#cpContact").value.trim(),
                      activity_outcome: m.querySelector("#cpOutcome").value,
                      customer_interest: m.querySelector("#cpInterest").value,
                      discussion_details: m.querySelector("#cpDisc").value.trim(),
                      new_info_received: m.querySelector("#cpNewInfo").value.trim(),
                      create_next_action: m.querySelector("#cpMkNext").checked,
                      next_action_type: m.querySelector("#cpNextType").value,
                      next_followup_date: m.querySelector("#cpNextDt").value ? new Date(m.querySelector("#cpNextDt").value).toISOString() : null,
                      next_action: m.querySelector("#cpNextDesc").value.trim(),
                      attachment: att
                    })
                  });
                  closeModal();
                  await reloadActiveLead();
                  setStatus(`Action ${act.action_code} completed and recorded in Activity History.`, "success");
                  render();
                } catch (e) { setStatus(e.message, "error"); }
              });
            }
          });
        });
      });

      tabBody.querySelectorAll("[data-act-resched]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = actions.find((x) => Number(x.action_id) === Number(btn.dataset.actResched));
          if (!act) return;
          openModal({
            title: `Reschedule ${act.action_code}`,
            bodyHtml: `
              <div class="crm3-form-grid" style="--crm-form-cols:1;">
                <div class="crm3-field"><label class="crm3-field-label" for="rsDt">New Planned Date &amp; Time *</label><div class="crm3-field-ctrl"><input id="rsDt" type="datetime-local" value="${esc(toLocalInputDateTime())}"></div></div>
                <div class="crm3-field"><label class="crm3-field-label" for="rsRem">Reason / Remarks</label><div class="crm3-field-ctrl"><textarea id="rsRem"></textarea></div></div>
              </div>
            `,
            footHtml: `<button type="button" class="crm3-btn" data-crm-modal-close="1">Close</button><button type="button" class="crm3-btn crm3-btn-warn" id="rsSaveBtn">Confirm Reschedule</button>`,
            onMount(m) {
              m.querySelector("#rsSaveBtn")?.addEventListener("click", async () => {
                const dt = m.querySelector("#rsDt").value;
                if (!dt) return setStatus("Select a new planned date & time.", "error");
                try {
                  await apiJson(`/api/crm-leads/${l.lead_id}/actions/${act.action_id}/reschedule`, {
                    method: "POST",
                    body: JSON.stringify({ planned_at: new Date(dt).toISOString(), remarks: m.querySelector("#rsRem").value.trim() })
                  });
                  closeModal();
                  await reloadActiveLead();
                  setStatus(`Action ${act.action_code} marked Rescheduled with a new follow-up created.`, "success");
                  render();
                } catch (e) { setStatus(e.message, "error"); }
              });
            }
          });
        });
      });

      tabBody.querySelectorAll("[data-act-cancel]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = actions.find((x) => Number(x.action_id) === Number(btn.dataset.actCancel));
          if (!act) return;
          openModal({
            title: `Cancel Action ${act.action_code}`,
            bodyHtml: `<div class="crm3-form-grid" style="--crm-form-cols:1;"><div class="crm3-field"><label class="crm3-field-label" for="cnReason">Cancellation Reason</label><div class="crm3-field-ctrl"><textarea id="cnReason"></textarea></div></div></div>`,
            footHtml: `<button type="button" class="crm3-btn" data-crm-modal-close="1">Close</button><button type="button" class="crm3-btn crm3-btn-danger" id="cnSaveBtn">Cancel Action</button>`,
            onMount(m) {
              m.querySelector("#cnSaveBtn")?.addEventListener("click", async () => {
                try {
                  await apiJson(`/api/crm-leads/${l.lead_id}/actions/${act.action_id}/cancel`, {
                    method: "POST",
                    body: JSON.stringify({ reason: m.querySelector("#cnReason").value.trim() })
                  });
                  closeModal();
                  await reloadActiveLead();
                  setStatus(`Action ${act.action_code} cancelled.`, "success");
                  render();
                } catch (e) { setStatus(e.message, "error"); }
              });
            }
          });
        });
      });

      tabBody.querySelectorAll("[data-act-next]").forEach((btn) => {
        btn.addEventListener("click", () => {
          tabBody.querySelector("#waDesc")?.focus();
          setStatus("Fill the planned action form above to create the next action.", "info");
        });
      });
    }

    // --- Tab 4: Activity History (Append-Only) ---
    function renderTabActivities(tabBody, l, activities, contacts) {
      const types = state.meta.actionTypes || [];
      tabBody.innerHTML = `
        <form id="wsHistForm" style="margin-bottom:12px;">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label" for="whType">Activity Type</label><div class="crm3-field-ctrl"><select id="whType">${types.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whAt">Actual Date &amp; Time</label><div class="crm3-field-ctrl"><input id="whAt" type="datetime-local" value="${esc(toLocalInputDateTime())}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whContact">Contact Person</label><div class="crm3-field-ctrl"><input id="whContact" value="${esc(l.contact_person_name || contacts[0]?.contact_name || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whOutcome">Activity Outcome *</label><div class="crm3-field-ctrl"><select id="whOutcome"></select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whInterest">Customer Interest</label><div class="crm3-field-ctrl"><select id="whInterest">${(state.meta.interestLevels || []).map((i) => `<option>${esc(i)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whAtt">Attachment (≤ 2 MB)</label><div class="crm3-field-ctrl"><input id="whAtt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.xlsx,.docx"></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="whDisc">Discussion Details</label><div class="crm3-field-ctrl"><textarea id="whDisc" maxlength="3000"></textarea></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whNewInfo">New Information</label><div class="crm3-field-ctrl"><input id="whNewInfo" maxlength="1000"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whRem">Remarks</label><div class="crm3-field-ctrl"><input id="whRem" maxlength="1000"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whNextDt">Next Follow-up Date</label><div class="crm3-field-ctrl"><input id="whNextDt" type="datetime-local"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="whNextAct">Next Action</label><div class="crm3-field-ctrl"><input id="whNextAct" maxlength="500" placeholder="Optional — check box to add to Action Plan"><label style="white-space:nowrap;font-size:10px;"><input type="checkbox" id="whMkNext" style="width:auto;height:auto;"> Add Plan</label></div></div>
          </div>
          <div class="crm3-form-actions"><button type="submit" class="crm3-btn crm3-btn-success">+ Log Completed Activity (Immutable)</button></div>
        </form>
        <div class="crm3-timeline">
          ${activities.length ? activities.map((h) => `
            <article class="crm3-tl-item">
              <div class="crm3-tl-head">
                <div>
                  <span class="crm3-mono">${esc(h.activity_code)}</span> · <strong>${esc(h.activity_type)}</strong>
                  <span class="crm3-badge is-blue">${esc(h.activity_outcome)}</span>
                  ${h.customer_interest && h.customer_interest !== "Not Assessed" ? `<span class="crm3-badge is-purple">Interest: ${esc(h.customer_interest)}</span>` : ""}
                </div>
                <div class="crm3-tl-meta">${esc(fmtDateTime(h.actual_at))} · By ${esc(h.performed_by || "—")}${h.contact_person ? ` · With ${esc(h.contact_person)}` : ""}</div>
              </div>
              ${h.discussion_details ? `<div class="crm3-tl-body">${esc(h.discussion_details)}</div>` : ""}
              ${h.new_info_received ? `<div class="crm3-tl-meta" style="margin-top:4px;"><strong>New Info:</strong> ${esc(h.new_info_received)}</div>` : ""}
              ${h.next_action || h.next_followup_date ? `<div class="crm3-tl-meta" style="margin-top:3px;"><strong>Next:</strong> ${esc(h.next_action || "Follow-up")} ${h.next_followup_date ? `(${esc(fmtDateTime(h.next_followup_date))})` : ""}</div>` : ""}
              ${h.has_attachment ? `<div style="margin-top:5px;"><button type="button" class="crm3-btn crm3-btn-xs" data-dl-act="${h.activity_id}" data-dl-name="${esc(h.attachment_name || "attachment")}">📎 Download ${esc(h.attachment_name || "attachment")}</button></div>` : ""}
            </article>
          `).join("") : `<div class="crm3-empty">No activity history recorded yet. Every completed action is permanently preserved here.</div>`}
        </div>
      `;

      const typeSel = tabBody.querySelector("#whType");
      const outSel = tabBody.querySelector("#whOutcome");
      const syncOutcomes = () => {
        const list = typeSel.value === "Phone Call" ? state.meta.phoneCallOutcomes : state.meta.generalOutcomes;
        outSel.innerHTML = list.map((o) => `<option>${esc(o)}</option>`).join("");
      };
      syncOutcomes();
      typeSel.addEventListener("change", syncOutcomes);

      tabBody.querySelector("#wsHistForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const att = await readFileAsAttachment(tabBody.querySelector("#whAtt"));
          await apiJson(`/api/crm-leads/${l.lead_id}/activities`, {
            method: "POST",
            body: JSON.stringify({
              activity_type: typeSel.value,
              actual_at: tabBody.querySelector("#whAt").value ? new Date(tabBody.querySelector("#whAt").value).toISOString() : null,
              contact_person: tabBody.querySelector("#whContact").value.trim(),
              activity_outcome: outSel.value,
              customer_interest: tabBody.querySelector("#whInterest").value,
              discussion_details: tabBody.querySelector("#whDisc").value.trim(),
              new_info_received: tabBody.querySelector("#whNewInfo").value.trim(),
              remarks: tabBody.querySelector("#whRem").value.trim(),
              next_followup_date: tabBody.querySelector("#whNextDt").value ? new Date(tabBody.querySelector("#whNextDt").value).toISOString() : null,
              next_action: tabBody.querySelector("#whNextAct").value.trim(),
              create_next_action: tabBody.querySelector("#whMkNext").checked,
              attachment: att
            })
          });
          await reloadActiveLead();
          setStatus("Activity logged to immutable history.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });

      tabBody.querySelectorAll("[data-dl-act]").forEach((b) => {
        b.addEventListener("click", () => downloadAuthFile(`/api/crm-leads/${l.lead_id}/activities/${b.dataset.dlAct}/attachment`, b.dataset.dlName));
      });
    }

    // --- Tab 5: Business & Address Verification (DB-only PIN-01!) ---
    function renderTabVerifications(tabBody, l, verifications) {
      tabBody.innerHTML = `
        <div class="crm3-status is-warn" style="margin-bottom:8px;">
          <span>Note: <strong>Phone Confirmation</strong> is never marked as Physically Verified. Only <strong>Physical Visit + Verified</strong> grants the Physically Verified badge. PIN lookup uses PostgreSQL <strong>PIN-01</strong> only (no external postal API calls).</span>
        </div>
        <form id="wsVerifForm" style="margin-bottom:12px;">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label" for="wvType">Address Type</label><div class="crm3-field-ctrl"><select id="wvType">${(state.meta.addressTypes || []).map((t) => `<option>${esc(t)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvPin">PIN Code (PIN-01 DB)</label><div class="crm3-field-ctrl"><input id="wvPin" maxlength="6" placeholder="6-digit PIN"><button type="button" class="crm3-btn crm3-btn-xs" id="wvPinLookupBtn">Lookup</button></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvCity">City</label><div class="crm3-field-ctrl"><input id="wvCity" maxlength="120"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvDist">District</label><div class="crm3-field-ctrl"><input id="wvDist" maxlength="120"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvState">State</label><div class="crm3-field-ctrl"><input id="wvState" maxlength="120"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvCountry">Country</label><div class="crm3-field-ctrl"><input id="wvCountry" value="India" maxlength="100"></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wvAddr">Complete Address</label><div class="crm3-field-ctrl"><textarea id="wvAddr" maxlength="1500"></textarea></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvContact">Contact Person</label><div class="crm3-field-ctrl"><input id="wvContact" value="${esc(l.contact_person_name || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvMethod">Verification Method</label><div class="crm3-field-ctrl"><select id="wvMethod">${(state.meta.verificationMethods || []).map((m) => `<option>${esc(m)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvStatus">Verification Status</label><div class="crm3-field-ctrl"><select id="wvStatus">${(state.meta.verificationStatuses || []).map((s) => `<option>${esc(s)}</option>`).join("")}</select></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvDate">Verification Date</label><div class="crm3-field-ctrl"><input id="wvDate" type="date" value="${esc(new Date().toISOString().slice(0, 10))}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvBy">Verified By</label><div class="crm3-field-ctrl"><input id="wvBy" value="${esc(state.meta.currentUser?.name || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wvEv">Evidence File (≤ 2 MB)</label><div class="crm3-field-ctrl"><input id="wvEv" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.xlsx,.docx"></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wvObs">Observations</label><div class="crm3-field-ctrl"><textarea id="wvObs" maxlength="2000"></textarea></div></div>
          </div>
          <div class="crm3-form-actions"><button type="submit" class="crm3-btn crm3-btn-success">+ Save Verification Record</button></div>
        </form>
        <div class="crm3-table-wrap">
          <table class="crm3-table">
            <thead><tr><th>Type</th><th>Address</th><th>PIN / Geo</th><th>Method</th><th>Verification Badge</th><th>Date / By</th><th>Evidence</th><th>Del</th></tr></thead>
            <tbody>
              ${verifications.length ? verifications.map((v) => `
                <tr>
                  <td><strong>${esc(v.address_type)}</strong></td>
                  <td>${esc(v.complete_address || "—")}${v.observations ? `<div style="font-size:10px;color:#475569;">${esc(v.observations)}</div>` : ""}</td>
                  <td><span class="crm3-mono">${esc(v.pin_code || "—")}</span><div>${esc([v.city, v.district, v.state, v.country].filter(Boolean).join(", "))}</div></td>
                  <td>${esc(v.verification_method)}</td>
                  <td><span class="crm3-badge ${badgeClassForVerification(v)}">${esc(v.verification_badge || v.verification_status)}</span></td>
                  <td>${esc(fmtDate(v.verification_date))}<div style="font-size:10px;">${esc(v.verified_by || "—")}</div></td>
                  <td>${v.has_evidence ? `<button type="button" class="crm3-btn crm3-btn-xs" data-dl-ver="${v.verification_id}" data-dl-name="${esc(v.evidence_name || "evidence")}">📎 ${esc(v.evidence_name)}</button>` : "—"}</td>
                  <td><button type="button" class="crm3-btn crm3-btn-danger crm3-btn-xs" data-del-ver="${v.verification_id}">×</button></td>
                </tr>
              `).join("") : `<tr><td colspan="8" class="crm3-empty">No business/address verification records yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      `;

      // DB-only PIN-01 lookup (zero external postal API calls)
      const doPinLookup = async () => {
        const pin = tabBody.querySelector("#wvPin").value.replace(/\D+/g, "").slice(0, 6);
        if (pin.length !== 6) return setStatus("Enter a 6-digit PIN code to lookup in PIN-01.", "warn");
        try {
          const r = await apiJson(`/api/geo/pincode/${pin}?dbOnly=1`);
          const g = r.data || r;
          if (g && (g.city_name || g.district_name || g.state_name)) {
            if (g.city_name) tabBody.querySelector("#wvCity").value = g.city_name;
            if (g.district_name) tabBody.querySelector("#wvDist").value = g.district_name;
            if (g.state_name) tabBody.querySelector("#wvState").value = g.state_name;
            if (g.country_name) tabBody.querySelector("#wvCountry").value = g.country_name;
            setStatus(`PIN ${pin} resolved from PostgreSQL PIN-01.`, "success");
          } else {
            setStatus(`PIN ${pin} not found in local PIN-01 master. Enter geography manually or sync inside PIN-01.`, "warn");
          }
        } catch (err) {
          setStatus(`PIN ${pin} not found in PIN-01 DB (${err.message}).`, "warn");
        }
      };
      tabBody.querySelector("#wvPinLookupBtn")?.addEventListener("click", doPinLookup);
      tabBody.querySelector("#wvPin")?.addEventListener("blur", () => {
        if (tabBody.querySelector("#wvPin").value.replace(/\D+/g, "").length === 6) doPinLookup();
      });

      tabBody.querySelector("#wsVerifForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const ev = await readFileAsAttachment(tabBody.querySelector("#wvEv"));
          await apiJson(`/api/crm-leads/${l.lead_id}/verifications`, {
            method: "POST",
            body: JSON.stringify({
              address_type: tabBody.querySelector("#wvType").value,
              pin_code: tabBody.querySelector("#wvPin").value.trim(),
              city: tabBody.querySelector("#wvCity").value.trim(),
              district: tabBody.querySelector("#wvDist").value.trim(),
              state: tabBody.querySelector("#wvState").value.trim(),
              country: tabBody.querySelector("#wvCountry").value.trim(),
              complete_address: tabBody.querySelector("#wvAddr").value.trim(),
              contact_person: tabBody.querySelector("#wvContact").value.trim(),
              verification_method: tabBody.querySelector("#wvMethod").value,
              verification_status: tabBody.querySelector("#wvStatus").value,
              verification_date: tabBody.querySelector("#wvDate").value || null,
              verified_by: tabBody.querySelector("#wvBy").value.trim(),
              observations: tabBody.querySelector("#wvObs").value.trim(),
              evidence: ev
            })
          });
          await reloadActiveLead();
          setStatus("Verification record saved.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });

      tabBody.querySelectorAll("[data-dl-ver]").forEach((b) => {
        b.addEventListener("click", () => downloadAuthFile(`/api/crm-leads/${l.lead_id}/verifications/${b.dataset.dlVer}/evidence`, b.dataset.dlName));
      });
      tabBody.querySelectorAll("[data-del-ver]").forEach((b) => {
        b.addEventListener("click", async () => {
          try {
            await apiJson(`/api/crm-leads/${l.lead_id}/verifications/${b.dataset.delVer}`, { method: "DELETE" });
            await reloadActiveLead();
            setStatus("Verification record deleted.", "success");
            render();
          } catch (err) { setStatus(err.message, "error"); }
        });
      });
    }

    // --- Tab 6: Customer Requirements (Conditional Service-Specific Fields) ---
    function renderTabRequirements(tabBody, l, req) {
      const selectedSvc = req.interested_service || l.interested_service || "";
      const sd = req.service_details || {};
      tabBody.innerHTML = `
        <form id="wsReqForm">
          <div class="crm3-form-grid">
            <div class="crm3-field"><label class="crm3-field-label" for="wrNature">Nature of Business</label><div class="crm3-field-ctrl"><input id="wrNature" value="${esc(req.nature_of_business || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrService">Interested Service</label><div class="crm3-field-ctrl"><input id="wrService" list="crm3ServiceList" value="${esc(selectedSvc)}" placeholder="Choose to load service-specific fields"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrVol">Estimated Business Volume</label><div class="crm3-field-ctrl"><input id="wrVol" value="${esc(req.estimated_volume || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrFreq">Requirement Frequency</label><div class="crm3-field-ctrl"><input id="wrFreq" value="${esc(req.frequency || "")}" placeholder="One-time / Monthly / Weekly"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrStart">Expected Start Date</label><div class="crm3-field-ctrl"><input id="wrStart" type="date" value="${esc(req.expected_start_date ? String(req.expected_start_date).slice(0, 10) : "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrDm">Decision Maker</label><div class="crm3-field-ctrl"><input id="wrDm" value="${esc(req.decision_maker || "")}"></div></div>
            <div class="crm3-field"><label class="crm3-field-label" for="wrQual">Qualification Status</label><div class="crm3-field-ctrl"><select id="wrQual">${(state.meta.qualificationStatuses || []).map((q) => `<option ${(req.qualification_status || "Pending") === q ? "selected" : ""}>${esc(q)}</option>`).join("")}</select></div></div>
            <div class="crm3-field">
              <label class="crm3-field-label" for="wrAtt">Supporting Doc (≤ 2 MB)</label>
              <div class="crm3-field-ctrl">
                <input id="wrAtt" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.xlsx,.docx">
                ${req.has_attachment ? `<button type="button" class="crm3-btn crm3-btn-xs" id="wrDlAtt">📎 ${esc(req.attachment_name)}</button>` : ""}
              </div>
            </div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wrDesc">Requirement Description</label><div class="crm3-field-ctrl"><textarea id="wrDesc">${esc(req.requirement_description || "")}</textarea></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wrComm">Commercial Expectations</label><div class="crm3-field-ctrl"><textarea id="wrComm">${esc(req.commercial_expectations || "")}</textarea></div></div>
            <div class="crm3-field is-span-all"><label class="crm3-field-label" for="wrSpec">Special Requirements</label><div class="crm3-field-ctrl"><textarea id="wrSpec">${esc(req.special_requirements || "")}</textarea></div></div>
          </div>
          <div id="wrSvcFieldsWrap" style="margin-top:8px;"></div>
          <div class="crm3-form-actions"><button type="submit" class="crm3-btn crm3-btn-success">Save Customer Requirements</button></div>
        </form>
      `;

      const renderConditional = () => {
        const svc = tabBody.querySelector("#wrService").value.trim();
        const tpl = (state.meta.serviceTemplates || {})[svc] || [];
        const wrap = tabBody.querySelector("#wrSvcFieldsWrap");
        if (!tpl.length) { wrap.innerHTML = ""; return; }
        wrap.innerHTML = `
          <div class="crm3-card">
            <div class="crm3-card-head"><h3>Service-Specific Fields · ${esc(svc)}</h3><small>Shown only for this service</small></div>
            <div class="crm3-form-grid">
              ${tpl.map((f) => `
                <div class="crm3-field"><label class="crm3-field-label" for="wrs_${esc(f.key)}">${esc(f.label)}</label><div class="crm3-field-ctrl"><input id="wrs_${esc(f.key)}" data-svc-key="${esc(f.key)}" value="${esc(sd[f.key] || "")}"></div></div>
              `).join("")}
            </div>
          </div>
        `;
      };
      renderConditional();
      tabBody.querySelector("#wrService").addEventListener("change", renderConditional);
      tabBody.querySelector("#wrService").addEventListener("input", renderConditional);
      tabBody.querySelector("#wrDlAtt")?.addEventListener("click", () => downloadAuthFile(`/api/crm-leads/${l.lead_id}/requirements/attachment`, req.attachment_name || "requirement"));

      tabBody.querySelector("#wsReqForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const service_details = {};
        tabBody.querySelectorAll("[data-svc-key]").forEach((inp) => { service_details[inp.dataset.svcKey] = inp.value.trim(); });
        try {
          const att = await readFileAsAttachment(tabBody.querySelector("#wrAtt"));
          await apiJson(`/api/crm-leads/${l.lead_id}/requirements`, {
            method: "PUT",
            body: JSON.stringify({
              nature_of_business: tabBody.querySelector("#wrNature").value.trim(),
              interested_service: tabBody.querySelector("#wrService").value.trim(),
              estimated_volume: tabBody.querySelector("#wrVol").value.trim(),
              frequency: tabBody.querySelector("#wrFreq").value.trim(),
              expected_start_date: tabBody.querySelector("#wrStart").value || null,
              decision_maker: tabBody.querySelector("#wrDm").value.trim(),
              qualification_status: tabBody.querySelector("#wrQual").value,
              requirement_description: tabBody.querySelector("#wrDesc").value.trim(),
              commercial_expectations: tabBody.querySelector("#wrComm").value.trim(),
              special_requirements: tabBody.querySelector("#wrSpec").value.trim(),
              service_details,
              attachment: att
            })
          });
          await reloadActiveLead();
          setStatus("Customer requirements saved.", "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
    }

    // --- Tab 7: Conversion History & Integration Points ---
    function renderTabConversion(tabBody, l, stageHistory) {
      tabBody.innerHTML = `
        <div class="crm3-mis-split" style="margin-bottom:10px;">
          <section class="crm3-card">
            <div class="crm3-card-head"><h3>PRT-01 Party / Customer Link</h3></div>
            <div class="crm3-card-body">
              ${l.converted_party_code ? `
                <div><span class="crm3-badge is-green">Converted</span> <strong class="crm3-mono">${esc(l.converted_party_code)}</strong></div>
                <div style="font-size:11px;color:#475569;margin:4px 0 8px;">Converted on ${esc(fmtDateTime(l.converted_at))} by ${esc(l.converted_by || "—")}</div>
                <button type="button" class="crm3-btn crm3-btn-primary crm3-btn-xs" id="cvOpenPrt">Open Party Master (PRT-01) →</button>
              ` : `
                <p style="margin:0 0 8px;font-size:11.5px;color:#475569;">Not converted yet. Approve conversion to link an existing <strong>PRT-01</strong> party or create a new <strong>CUSTOMER</strong> party without duplicating records.</p>
                <button type="button" class="crm3-btn crm3-btn-success crm3-btn-xs" id="cvOpenModalBtn">Convert to PRT-01 Customer →</button>
              `}
            </div>
          </section>
          <section class="crm3-card">
            <div class="crm3-card-head"><h3>Downstream Integration Points</h3></div>
            <div class="crm3-card-body" style="display:flex;flex-wrap:wrap;gap:6px;">
              <button type="button" class="crm3-btn" id="cvOpenQtn">Quotation (QTN-01) →</button>
              <button type="button" class="crm3-btn" id="cvOpenCst">Customer Onboarding (CST-01) →</button>
            </div>
          </section>
        </div>
        <div class="crm3-table-wrap">
          <table class="crm3-table">
            <thead><tr><th>Date &amp; Time</th><th>From Stage</th><th>To Stage</th><th>Reason</th><th>Remarks</th><th>Party Ref</th><th>Changed By</th></tr></thead>
            <tbody>
              ${stageHistory.length ? stageHistory.map((h) => `
                <tr>
                  <td>${esc(fmtDateTime(h.changed_at))}</td>
                  <td>${esc(h.from_stage || "—")}</td>
                  <td><span class="crm3-badge ${badgeClassForStage(h.to_stage)}">${esc(h.to_stage)}</span></td>
                  <td>${esc(h.reason || "—")}</td>
                  <td>${esc(h.remarks || "—")}</td>
                  <td class="crm3-mono">${esc(h.party_code || "—")}</td>
                  <td>${esc(h.changed_by || "—")}</td>
                </tr>
              `).join("") : `<tr><td colspan="7" class="crm3-empty">No stage transitions recorded yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
      tabBody.querySelector("#cvOpenModalBtn")?.addEventListener("click", () => openConvertModal(l));
      tabBody.querySelector("#cvOpenPrt")?.addEventListener("click", () => {
        if (window.erpForms?.openPartyMaster) window.erpForms.openPartyMaster({ forceSameTab: false });
        else window.erpTcodeRouter?.execute?.("PRT-01");
      });
      tabBody.querySelector("#cvOpenQtn")?.addEventListener("click", () => window.erpTcodeRouter?.execute?.("QTN-01"));
      tabBody.querySelector("#cvOpenCst")?.addEventListener("click", () => window.erpTcodeRouter?.execute?.("CST-01"));
    }

    // ---------- Initial Load ----------
    (async () => {
      render();
      try {
        await loadMeta();
        if (state.view === "register") await loadRegister();
        else await loadDashboard();
        render();
      } catch (e) {
        setStatus(e.message, "error");
      }
    })();
  }

  window.erpLeadModule = mountCrmLeadV3;
  window.erpCrmLeadV3 = { mount: mountCrmLeadV3, LAYOUT_OPTIONS };
})();
