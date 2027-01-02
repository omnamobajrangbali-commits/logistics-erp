/* ============================================================================
   RAJA ERP — LDM-01 LEAD MANAGEMENT (Clean 12-Field Spec)
   Tabs: Lead Entry | Excel Upload | Lead Register | Duplicate Leads | Rejected (Red Flag) | Template
   Searchable + Addable dropdowns linked to LSM-01 (Lead Source Master) & ETP-01 (Group 03)
   All 6 ERP layouts supported via html[data-erp-layout="..."]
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
      filters: { q: "", source_code: "", enquiry_type_code: "" },
      draft: emptyDraft(),
      alert: null, // { bucket, level, message, matched_lead_code }
      editingId: null,
      upload: {
        fileBase64: "",
        fileName: "",
        preview: null, // { summary, newRows, duplicateRows, possibleRows, rejectedRows }
        activeBucket: "new", // new | duplicate | possible | rejected
        mode: "commit", // commit | update
        includePossible: false,
        saveSkippedToTabs: true
      },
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
      el.className = `ldm4-status is-${kind}`;
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="ldm4-btn ldm4-btn-xs" id="ldm4StatusX">×</button>`;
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
      if (d.counts) state.counts = d.counts;
    }

    function closeModal() { document.getElementById("ldm4Modal")?.remove(); }

    function openAddMasterModal({ title, codePlaceholder, nameLabel, onSave }) {
      closeModal();
      const bg = document.createElement("div");
      bg.className = "ldm4-modal-bg";
      bg.id = "ldm4Modal";
      bg.innerHTML = `
        <div class="ldm4-modal" role="dialog" aria-modal="true">
          <div class="ldm4-modal-head"><h4>${esc(title)}</h4><button type="button" class="ldm4-btn ldm4-btn-xs" data-x="1">×</button></div>
          <div class="ldm4-modal-body">
            <div class="ldm4-form-grid" style="--l-cols:1;">
              <div class="ldm4-field"><label class="ldm4-lbl">Code (Optional)</label><div class="ldm4-ctrl"><input id="amCode" placeholder="${esc(codePlaceholder)}"></div></div>
              <div class="ldm4-field"><label class="ldm4-lbl">${esc(nameLabel)} *</label><div class="ldm4-ctrl"><input id="amName" placeholder="Enter name" autofocus></div></div>
            </div>
          </div>
          <div class="ldm4-modal-foot">
            <button type="button" class="ldm4-btn" data-x="1">Cancel</button>
            <button type="button" class="ldm4-btn ldm4-btn-success" id="amSave">Save &amp; Select</button>
          </div>
        </div>
      `;
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x]")) closeModal(); });
      document.body.appendChild(bg);
      bg.querySelector("#amSave")?.addEventListener("click", async () => {
        const name = bg.querySelector("#amName").value.trim();
        const code = bg.querySelector("#amCode").value.trim();
        if (!name) return setStatus(`${nameLabel} is required.`, "error");
        try {
          await onSave({ code, name });
          closeModal();
        } catch (err) { setStatus(err.message, "error"); }
      });
    }

    function render() {
      const layoutKey = getSavedLayout();
      host.innerHTML = `
        <section class="ldm4-shell" data-form-code="LDM-01">
          <header class="ldm4-topbar">
            <div class="ldm4-brand">
              <span class="ldm4-code">LDM-01</span>
              <div>
                <h2>LEAD MANAGEMENT</h2>
                <small>CRM / Lead Management · 12-Field Entry, VLOOKUP Excel &amp; 3-Level Duplicate Engine</small>
              </div>
            </div>
            <div class="ldm4-top-right">
              <label class="ldm4-layout-wrap" title="Switch ERP Layout">
                <span>Layout:</span>
                <select class="erp-uni-layout-sel" id="ldm4LayoutSel">
                  ${LAYOUT_OPTIONS.map((o) => `<option value="${esc(o.key)}" ${o.key === layoutKey ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                </select>
              </label>
              <nav class="ldm4-tabs">
                <button type="button" class="ldm4-tab ${state.tab === "entry" ? "is-active" : ""}" data-tab="entry">Lead Entry</button>
                <button type="button" class="ldm4-tab ${state.tab === "upload" ? "is-active" : ""}" data-tab="upload">Excel Upload</button>
                <button type="button" class="ldm4-tab ${state.tab === "register" ? "is-active" : ""}" data-tab="register">Lead Register (${state.counts.active})</button>
                <button type="button" class="ldm4-tab is-dup ${state.tab === "duplicates" ? "is-active" : ""}" data-tab="duplicates">Duplicate Leads (${state.counts.duplicate})</button>
                <button type="button" class="ldm4-tab is-rej ${state.tab === "rejected" ? "is-active" : ""}" data-tab="rejected">Rejected / Red Flag (${state.counts.rejected})</button>
                <button type="button" class="ldm4-tab is-tpl" id="ldm4TplBtn">Template .xlsx</button>
                <button type="button" class="ldm4-tab" id="ldm4CloseBtn" title="Close">×</button>
              </nav>
            </div>
          </header>
          <div id="ldm4Status" class="ldm4-status is-${esc(state.statusKind)}" ${state.statusMsg ? "" : "hidden"}>
            ${state.statusMsg ? `<span>${esc(state.statusMsg)}</span><button type="button" class="ldm4-btn ldm4-btn-xs" id="ldm4StatusX">×</button>` : ""}
          </div>
          <div id="ldm4Body"></div>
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

    // ---------- TAB 1: LEAD ENTRY FORM (Exact 12 Fields + Searchable/Addable Combos) ----------
    function renderEntryTab(body) {
      const d = state.draft;
      body.innerHTML = `
        <section class="ldm4-card">
          <div class="ldm4-card-head">
            <h3>Lead Entry Form ${state.editingId ? `· Editing ${esc(d.lead_code)}` : ""}</h3>
            <small>LDM-01 · ${state.editingId ? "Update Record" : "New Record"} · Linked to LSM-01 &amp; ETP-01 (Group 03)</small>
          </div>
          <div class="ldm4-card-body">
            ${state.alert ? `
              <div class="ldm4-alert ${state.alert.bucket === "rejected" ? "is-red" : ""}">
                <strong>${state.alert.bucket === "rejected" ? "🚫 RED FLAG / REJECTED:" : (state.alert.bucket === "duplicate" ? "🟠 DUPLICATE DETECTED:" : "🟡 POSSIBLE DUPLICATE:")}</strong>
                ${esc(state.alert.message)}
                <div class="ldm4-alert-actions">
                  ${state.alert.bucket === "possible" ? `<button type="button" class="ldm4-btn ldm4-btn-warn ldm4-btn-xs" id="ldm4ConfirmPossible">Keep Separate &amp; Save to Lead Register</button>` : ""}
                  ${(state.alert.bucket === "duplicate" || state.alert.bucket === "rejected") ? `<button type="button" class="ldm4-btn ldm4-btn-danger ldm4-btn-xs" id="ldm4SendToBucket">Log in ${state.alert.bucket === "duplicate" ? "Duplicate Leads" : "Rejected / Red Flag"} Tab</button>` : ""}
                  <button type="button" class="ldm4-btn ldm4-btn-xs" id="ldm4DismissAlert">Dismiss</button>
                </div>
              </div>
            ` : ""}
            <form id="ldm4EntryForm" autocomplete="off">
              <div class="ldm4-form-grid">
                <div class="ldm4-field">
                  <label class="ldm4-lbl">Lead ID</label>
                  <div class="ldm4-ctrl"><input type="text" value="${esc(d.lead_code || "Auto Generated (LD-YYYYMM-XXXX)")}" readonly></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fSrcInput">Source ID *</label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo" id="fSrcCombo">
                      <input id="fSrcInput" type="text" placeholder="Search SRC-001 or name..." value="${esc(d.source_code)}">
                      <button type="button" class="ldm4-btn ldm4-btn-xs" id="fSrcAddBtn" title="Add new Source to LSM-01">+</button>
                      <div class="ldm4-combo-list" id="fSrcList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl">Source Name</label>
                  <div class="ldm4-ctrl"><input id="fSrcName" type="text" value="${esc(d.source_name)}" placeholder="Auto-populated from Source ID" readonly></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fSrcRef">Source Record Reference</label>
                  <div class="ldm4-ctrl"><input id="fSrcRef" type="text" maxlength="180" value="${esc(d.source_record_ref)}" placeholder="Original channel ID / Tender / RFQ ref"></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fBiz">Customer / Company Name</label>
                  <div class="ldm4-ctrl"><input id="fBiz" type="text" maxlength="240" value="${esc(d.business_name)}" placeholder="Enter company name"></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fPerson">Contact Person Name</label>
                  <div class="ldm4-ctrl"><input id="fPerson" type="text" maxlength="180" value="${esc(d.contact_person)}" placeholder="Enter person name"></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fMobile">Mobile Number</label>
                  <div class="ldm4-ctrl"><input id="fMobile" type="tel" maxlength="30" value="${esc(d.mobile_number)}" placeholder="10-digit mobile number"></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fEmail">Email ID</label>
                  <div class="ldm4-ctrl"><input id="fEmail" type="email" maxlength="180" value="${esc(d.email_id)}" placeholder="Enter email"></div>
                </div>
                <div class="ldm4-field is-wide">
                  <label class="ldm4-lbl" for="fAddr">Address</label>
                  <div class="ldm4-ctrl"><textarea id="fAddr" maxlength="1500" placeholder="Enter available address">${esc(d.address)}</textarea></div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fEnqInput">Type of Enquiry</label>
                  <div class="ldm4-ctrl">
                    <div class="ldm4-combo" id="fEnqCombo">
                      <input id="fEnqInput" type="text" placeholder="Search enquiry type..." value="${esc(d.enquiry_type_name)}">
                      <button type="button" class="ldm4-btn ldm4-btn-xs" id="fEnqAddBtn" title="Add new Enquiry Type to ETP-01 (Group 03)">+</button>
                      <div class="ldm4-combo-list" id="fEnqList" hidden></div>
                    </div>
                  </div>
                </div>
                <div class="ldm4-field">
                  <label class="ldm4-lbl" for="fDate">Lead Collection Date</label>
                  <div class="ldm4-ctrl"><input id="fDate" type="date" value="${esc(d.collection_date)}"></div>
                </div>
                <div class="ldm4-field is-wide">
                  <label class="ldm4-lbl" for="fRemarks">Remarks</label>
                  <div class="ldm4-ctrl"><textarea id="fRemarks" maxlength="1500" placeholder="Optional">${esc(d.remarks)}</textarea></div>
                </div>
              </div>
              <div class="ldm4-actions">
                <button type="button" class="ldm4-btn" id="fCheckDupBtn">Check Duplicate</button>
                <button type="button" class="ldm4-btn" id="fClearBtn">Clear</button>
                <button type="submit" class="ldm4-btn ldm4-btn-success">${state.editingId ? "Update Lead" : "Save Lead"}</button>
              </div>
            </form>
          </div>
        </section>
      `;

      const syncDraftFromDom = () => {
        state.draft.source_record_ref = body.querySelector("#fSrcRef").value.trim();
        state.draft.business_name = body.querySelector("#fBiz").value.trim();
        state.draft.contact_person = body.querySelector("#fPerson").value.trim();
        state.draft.mobile_number = body.querySelector("#fMobile").value.trim();
        state.draft.email_id = body.querySelector("#fEmail").value.trim();
        state.draft.address = body.querySelector("#fAddr").value.trim();
        state.draft.collection_date = body.querySelector("#fDate").value;
        state.draft.remarks = body.querySelector("#fRemarks").value.trim();
      };

      // Wire Searchable + Addable Source ID combo (LSM-01)
      const srcInput = body.querySelector("#fSrcInput");
      const srcList = body.querySelector("#fSrcList");
      const srcNameEl = body.querySelector("#fSrcName");
      const renderSrcList = () => {
        const q = srcInput.value.trim().toLowerCase();
        const items = state.sources.filter((s) => !q || s.source_code.toLowerCase().includes(q) || s.source_name.toLowerCase().includes(q));
        srcList.innerHTML = items.map((s) => `
          <div class="ldm4-combo-item" data-sc="${esc(s.source_code)}" data-sn="${esc(s.source_name)}">
            <strong class="ldm4-mono">${esc(s.source_code)}</strong><span>${esc(s.source_name)}</span>
          </div>
        `).join("") + `<div class="ldm4-combo-add" id="fSrcQuickAdd">+ Add New Source to LSM-01...</div>`;
        srcList.hidden = false;
        srcList.querySelectorAll(".ldm4-combo-item").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.source_code = el.dataset.sc;
            state.draft.source_name = el.dataset.sn;
            srcInput.value = el.dataset.sc;
            srcNameEl.value = el.dataset.sn;
            srcList.hidden = true;
          });
        });
        srcList.querySelector("#fSrcQuickAdd")?.addEventListener("mousedown", (e) => {
          e.preventDefault();
          srcList.hidden = true;
          openAddSourceModal();
        });
      };
      srcInput.addEventListener("focus", renderSrcList);
      srcInput.addEventListener("input", () => {
        const exact = state.sources.find((s) => s.source_code.toUpperCase() === srcInput.value.trim().toUpperCase());
        state.draft.source_code = srcInput.value.trim().toUpperCase();
        state.draft.source_name = exact ? exact.source_name : "";
        srcNameEl.value = state.draft.source_name;
        renderSrcList();
      });
      srcInput.addEventListener("blur", () => setTimeout(() => { srcList.hidden = true; }, 160));
      body.querySelector("#fSrcAddBtn")?.addEventListener("click", openAddSourceModal);

      function openAddSourceModal() {
        syncDraftFromDom();
        openAddMasterModal({
          title: "Add New Lead Source → LSM-01 Master",
          codePlaceholder: "Auto e.g. SRC-015",
          nameLabel: "Source Name",
          async onSave({ code, name }) {
            const res = await apiJson("/api/ldm-leads/sources", { method: "POST", body: JSON.stringify({ source_code: code, source_name: name }) });
            await loadMeta();
            state.draft.source_code = res.item.source_code;
            state.draft.source_name = res.item.source_name;
            setStatus(`Source "${res.item.source_code} — ${res.item.source_name}" saved in LSM-01.`, "success");
            render();
          }
        });
      }

      // Wire Searchable + Addable Enquiry Type combo (ETP-01 in Group 03!)
      const enqInput = body.querySelector("#fEnqInput");
      const enqList = body.querySelector("#fEnqList");
      const renderEnqList = () => {
        const q = enqInput.value.trim().toLowerCase();
        const items = state.enquiryTypes.filter((e) => !q || e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));
        enqList.innerHTML = items.map((e) => `
          <div class="ldm4-combo-item" data-ec="${esc(e.code)}" data-en="${esc(e.name)}">
            <span>${esc(e.name)}</span><small class="ldm4-mono">${esc(e.code)}</small>
          </div>
        `).join("") + `<div class="ldm4-combo-add" id="fEnqQuickAdd">+ Add New Enquiry Type to ETP-01 (Group 03)...</div>`;
        enqList.hidden = false;
        enqList.querySelectorAll(".ldm4-combo-item").forEach((el) => {
          el.addEventListener("mousedown", (e) => {
            e.preventDefault();
            state.draft.enquiry_type_code = el.dataset.ec;
            state.draft.enquiry_type_name = el.dataset.en;
            enqInput.value = el.dataset.en;
            enqList.hidden = true;
          });
        });
        enqList.querySelector("#fEnqQuickAdd")?.addEventListener("mousedown", (e) => {
          e.preventDefault();
          enqList.hidden = true;
          openAddEnqModal();
        });
      };
      enqInput.addEventListener("focus", renderEnqList);
      enqInput.addEventListener("input", () => {
        state.draft.enquiry_type_name = enqInput.value.trim();
        renderEnqList();
      });
      enqInput.addEventListener("blur", () => setTimeout(() => { enqList.hidden = true; }, 160));
      body.querySelector("#fEnqAddBtn")?.addEventListener("click", openAddEnqModal);

      function openAddEnqModal() {
        syncDraftFromDom();
        openAddMasterModal({
          title: "Add New Enquiry Type → ETP-01 Master (Group 03)",
          codePlaceholder: "Auto e.g. ENQ-011",
          nameLabel: "Enquiry Type / Service Name",
          async onSave({ code, name }) {
            const res = await apiJson("/api/ldm-leads/enquiry-types", { method: "POST", body: JSON.stringify({ code, name }) });
            await loadMeta();
            state.draft.enquiry_type_code = res.item.code;
            state.draft.enquiry_type_name = res.item.name;
            setStatus(`Enquiry Type "${res.item.code} — ${res.item.name}" saved in ETP-01 (Group 03).`, "success");
            render();
          }
        });
      }

      const submitSave = async (extraFlags = {}) => {
        syncDraftFromDom();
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
          const res = await apiJson("/api/ldm-leads", { method: "POST", body: JSON.stringify(Object.assign({}, state.draft, extraFlags)) });
          await loadMeta();
          state.draft = emptyDraft();
          state.alert = null;
          setStatus(`Saved ${res.lead.lead_code} into ${res.lead.record_status === "Active" ? "Lead Register" : res.lead.record_status + " tab"}.`, "success");
          render();
        } catch (err) {
          if (err.data?.bucket) {
            state.alert = { bucket: err.data.bucket, level: err.data.level, message: err.message, matched_lead_code: err.data.matched_lead_code };
            render();
          } else {
            setStatus(err.message, "error");
          }
        }
      };

      body.querySelector("#ldm4EntryForm")?.addEventListener("submit", (e) => { e.preventDefault(); submitSave(); });
      body.querySelector("#ldm4ConfirmPossible")?.addEventListener("click", () => submitSave({ confirm_possible: true }));
      body.querySelector("#ldm4SendToBucket")?.addEventListener("click", () => submitSave({ save_to_bucket: true }));
      body.querySelector("#ldm4DismissAlert")?.addEventListener("click", () => { state.alert = null; render(); });
      body.querySelector("#fCheckDupBtn")?.addEventListener("click", async () => {
        syncDraftFromDom();
        try {
          const r = await apiJson("/api/ldm-leads/check-duplicate", { method: "POST", body: JSON.stringify(Object.assign({ exclude_lead_id: state.editingId || 0 }, state.draft)) });
          if (r.result.bucket === "new") {
            state.alert = null;
            setStatus("No duplicate found — ready to save!", "success");
          } else {
            state.alert = { bucket: r.result.bucket, level: r.result.level, message: r.result.reason, matched_lead_code: r.result.matched_lead_code };
          }
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
      body.querySelector("#fClearBtn")?.addEventListener("click", () => {
        state.editingId = null;
        state.draft = emptyDraft();
        state.alert = null;
        render();
      });
    }

    // ---------- TAB 2: EXCEL UPLOAD (VLOOKUP Template + 4-Bucket Preview Tabs!) ----------
    function renderUploadTab(body) {
      const up = state.upload;
      const pv = up.preview;
      const bucketRows = pv
        ? (up.activeBucket === "new" ? pv.newRows
          : (up.activeBucket === "duplicate" ? pv.duplicateRows
            : (up.activeBucket === "possible" ? pv.possibleRows : pv.rejectedRows)))
        : [];

      body.innerHTML = `
        <section class="ldm4-card">
          <div class="ldm4-card-head">
            <h3>Excel Bulk Upload &amp; 3-Level Duplicate Validation</h3>
            <small>Uses Lead_Import_Template.xlsx with live VLOOKUP Source Name formula</small>
          </div>
          <div class="ldm4-card-body">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
              <button type="button" class="ldm4-btn ldm4-btn-primary" id="upDlTpl">1. Download Lead_Import_Template.xlsx</button>
              <button type="button" class="ldm4-btn ldm4-btn-success" id="upPickBtn">2. Upload Filled Excel (.xlsx)</button>
              <input type="file" id="upFileInput" accept=".xlsx" hidden>
              <select id="upModeSel" style="height:var(--l-in-h);border:1px solid var(--l-border);padding:2px 8px;">
                <option value="commit" ${up.mode === "commit" ? "selected" : ""}>Mode: Create New Leads Only (Default)</option>
                <option value="update" ${up.mode === "update" ? "selected" : ""}>Mode: Update Existing Lead (by Lead ID / Source Ref)</option>
              </select>
              ${up.fileName ? `<span class="ldm4-badge is-blue">File: ${esc(up.fileName)}</span>` : ""}
            </div>

            ${pv ? `
              <div class="ldm4-kpi-row">
                <div class="ldm4-kpi"><span>Total Uploaded</span><strong>${pv.summary.totalUploaded}</strong></div>
                <button type="button" class="ldm4-kpi is-green ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new"><span>New Records (Ready)</span><strong>${pv.summary.newCount}</strong></button>
                <button type="button" class="ldm4-kpi is-orange ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate"><span>Duplicates (Mobile/Email/Exact)</span><strong>${pv.summary.duplicateCount}</strong></button>
                <button type="button" class="ldm4-kpi is-amber ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible"><span>Possible (Company Name)</span><strong>${pv.summary.possibleCount}</strong></button>
                <button type="button" class="ldm4-kpi is-red ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected"><span>Rejected (Red Flag)</span><strong>${pv.summary.rejectedCount}</strong></button>
              </div>

              <div class="ldm4-card">
                <div class="ldm4-subtabs">
                  <button type="button" class="ldm4-subtab ${up.activeBucket === "new" ? "is-active" : ""}" data-bucket="new">New Records (${pv.summary.newCount})</button>
                  <button type="button" class="ldm4-subtab ${up.activeBucket === "duplicate" ? "is-active" : ""}" data-bucket="duplicate">Exact &amp; Contact Duplicates (${pv.summary.duplicateCount})</button>
                  <button type="button" class="ldm4-subtab ${up.activeBucket === "possible" ? "is-active" : ""}" data-bucket="possible">Possible Duplicates (${pv.summary.possibleCount})</button>
                  <button type="button" class="ldm4-subtab ${up.activeBucket === "rejected" ? "is-active" : ""}" data-bucket="rejected">Rejected / Red Flag (${pv.summary.rejectedCount})</button>
                </div>
                <div class="ldm4-toolbar">
                  <label style="font-size:11px;font-weight:600;"><input type="checkbox" id="upSaveSkipped" ${up.saveSkippedToTabs ? "checked" : ""}> Log Duplicate &amp; Rejected rows into separate ERP tabs</label>
                  <label style="font-size:11px;font-weight:600;margin-left:8px;"><input type="checkbox" id="upIncludePos" ${up.includePossible ? "checked" : ""}> Also import Possible Duplicates (${pv.summary.possibleCount})</label>
                  <span style="flex:1 1 auto;"></span>
                  ${bucketRows.length ? `<button type="button" class="ldm4-btn ldm4-btn-xs" id="upDlBucketBtn">Export This Tab (.xlsx)</button>` : ""}
                  <button type="button" class="ldm4-btn ldm4-btn-success" id="upCommitBtn">${up.mode === "update" ? `Update Matched Leads` : `Confirm Import (${pv.summary.newCount + (up.includePossible ? pv.summary.possibleCount : 0)} Ready)`}</button>
                </div>
                <div class="ldm4-tbl-wrap">
                  <table class="ldm4-table">
                    <thead>
                      <tr><th>Row</th><th>Source ID / Name</th><th>Company Name</th><th>Contact Person</th><th>Mobile</th><th>Email</th><th>Enquiry Type</th><th>Validation / Match Reason</th></tr>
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
                          <td>
                            <span class="ldm4-badge ${r.bucket === "new" ? "is-green" : (r.bucket === "rejected" ? "is-red" : "is-amber")}">${esc(r.duplicate_reason)}</span>
                          </td>
                        </tr>
                      `).join("") : `<tr><td colspan="8" class="ldm4-empty">No rows in this bucket.</td></tr>`}
                    </tbody>
                  </table>
                </div>
              </div>
            ` : `<div class="ldm4-empty">Download <strong>Lead_Import_Template.xlsx</strong>, pick Source IDs in Column B (Source Name auto-captures via VLOOKUP in Column C!), then upload here for instant validation and duplicate separation.</div>`}
          </div>
        </section>
      `;

      body.querySelector("#upDlTpl")?.addEventListener("click", () => downloadFile("/api/ldm-leads/excel/template.xlsx", "Lead_Import_Template.xlsx"));
      const fileInp = body.querySelector("#upFileInput");
      body.querySelector("#upPickBtn")?.addEventListener("click", () => fileInp?.click());
      body.querySelector("#upModeSel")?.addEventListener("change", (e) => { up.mode = e.target.value; });
      body.querySelector("#upSaveSkipped")?.addEventListener("change", (e) => { up.saveSkippedToTabs = e.target.checked; });
      body.querySelector("#upIncludePos")?.addEventListener("change", (e) => { up.includePossible = e.target.checked; render(); });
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
          setStatus(`Scanned ${res.summary.totalUploaded} row(s): ${res.summary.newCount} New, ${res.summary.duplicateCount} Duplicate, ${res.summary.possibleCount} Possible, ${res.summary.rejectedCount} Rejected.`, "success");
          render();
        } catch (err) { setStatus(err.message, "error"); }
        finally { fileInp.value = ""; }
      });
      body.querySelector("#upCommitBtn")?.addEventListener("click", async () => {
        try {
          const res = await apiJson("/api/ldm-leads/excel/upload", {
            method: "POST",
            body: JSON.stringify({
              fileBase64: up.fileBase64,
              mode: up.mode,
              includePossible: up.includePossible,
              saveSkippedToTabs: up.saveSkippedToTabs
            })
          });
          await loadMeta();
          up.preview = null;
          up.fileBase64 = "";
          up.fileName = "";
          if (res.mode === "update") {
            setStatus(`Updated ${res.updated} existing lead(s).`, "success");
          } else {
            setStatus(`Imported ${res.inserted} clean lead(s). Saved ${res.savedDuplicates} to Duplicate tab and ${res.savedRejected} to Rejected tab.`, "success");
          }
          state.tab = "register";
          await loadList("Active");
          render();
        } catch (err) { setStatus(err.message, "error"); }
      });
    }

    // ---------- TABS 3, 4, 5: REGISTER / DUPLICATE / REJECTED ----------
    function renderListTab(body, statusName) {
      const title = statusName === "Duplicate" ? "Duplicate Leads (Mobile / Email / Exact Match)"
        : (statusName === "Rejected" ? "Rejected / Red Flag Rows (Missing Mobile+Email / Level-1 Block)" : "Lead Register (Clean Active Leads)");
      body.innerHTML = `
        <section class="ldm4-card">
          <div class="ldm4-toolbar">
            <strong style="margin-right:8px;">${esc(title)}</strong>
            <input type="text" class="ldm4-search" id="lrSearch" placeholder="Search Lead ID, Company, Contact, Mobile, Email, Reason..." value="${esc(state.filters.q)}">
            <select id="lrSource">
              <option value="">All Sources (LSM-01)</option>
              ${state.sources.map((s) => `<option value="${esc(s.source_code)}" ${state.filters.source_code === s.source_code ? "selected" : ""}>${esc(s.source_code)} — ${esc(s.source_name)}</option>`).join("")}
            </select>
            <select id="lrEnq">
              <option value="">All Enquiry Types (ETP-01)</option>
              ${state.enquiryTypes.map((e) => `<option value="${esc(e.code)}" ${state.filters.enquiry_type_code === e.code ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
            </select>
            <button type="button" class="ldm4-btn ldm4-btn-primary" id="lrApply">Filter</button>
            <button type="button" class="ldm4-btn" id="lrExport">Export .xlsx</button>
          </div>
          <div class="ldm4-tbl-wrap">
            <table class="ldm4-table">
              <thead>
                <tr>
                  <th>Lead ID</th>
                  <th>Source</th>
                  <th>Company Name</th>
                  <th>Contact Person</th>
                  <th>Mobile / Email</th>
                  <th>Type of Enquiry</th>
                  <th>Collection Date</th>
                  ${statusName !== "Active" ? `<th>Reason / Matched Lead</th>` : `<th>Remarks</th>`}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${state.rows.length ? state.rows.map((r) => `
                  <tr>
                    <td class="ldm4-mono">${esc(r.lead_code)}</td>
                    <td><span class="ldm4-mono">${esc(r.source_code)}</span><div style="font-size:10px;color:#475569;">${esc(r.source_name)}</div></td>
                    <td><strong>${esc(r.business_name || "—")}</strong>${r.source_record_ref ? `<div style="font-size:10px;color:#64748b;">Ref: ${esc(r.source_record_ref)}</div>` : ""}</td>
                    <td>${esc(r.contact_person || "—")}</td>
                    <td><div>${esc(r.mobile_number || "—")}</div><div style="font-size:10px;color:#475569;">${esc(r.email_id || "")}</div></td>
                    <td>${esc(r.enquiry_type_name)}</td>
                    <td>${esc(r.collection_date || "—")}</td>
                    <td>${statusName !== "Active" ? `<span class="ldm4-badge ${statusName === "Rejected" ? "is-red" : "is-amber"}">${esc(r.duplicate_reason)}</span>` : esc(r.remarks || "—")}</td>
                    <td>
                      <div style="display:flex;gap:3px;flex-wrap:wrap;">
                        ${statusName === "Active" ? `
                          <button type="button" class="ldm4-btn ldm4-btn-primary ldm4-btn-xs" data-edit="${r.lead_id}">Edit</button>
                        ` : `
                          <button type="button" class="ldm4-btn ldm4-btn-success ldm4-btn-xs" data-restore="${r.lead_id}">Restore</button>
                        `}
                        <button type="button" class="ldm4-btn ldm4-btn-danger ldm4-btn-xs" data-del="${r.lead_id}">Del</button>
                      </div>
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="9" class="ldm4-empty">No records in this tab.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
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

      body.querySelectorAll("[data-edit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const r = state.rows.find((x) => Number(x.lead_id) === Number(btn.dataset.edit));
          if (!r) return;
          state.editingId = r.lead_id;
          state.draft = Object.assign({}, r);
          state.tab = "entry";
          render();
        });
      });
      body.querySelectorAll("[data-restore]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await apiJson(`/api/ldm-leads/${btn.dataset.restore}/status`, { method: "POST", body: JSON.stringify({ record_status: "Active" }) });
            await loadList(statusName);
            setStatus("Lead restored to Lead Register.", "success");
            render();
          } catch (e) { setStatus(e.message, "error"); }
        });
      });
      body.querySelectorAll("[data-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await apiJson(`/api/ldm-leads/${btn.dataset.del}`, { method: "DELETE" });
            await loadList(statusName);
            setStatus("Lead removed.", "success");
            render();
          } catch (e) { setStatus(e.message, "error"); }
        });
      });
    }

    // Initial Load
    (async () => {
      render();
      try {
        await loadMeta();
        if (state.tab === "register") await loadList("Active");
        render();
      } catch (e) { setStatus(e.message, "error"); }
    })();
  }

  window.erpLeadModule = mountLdmLeads;
  window.erpLdmLeads = { mount: mountLdmLeads, LAYOUT_OPTIONS };
})();
