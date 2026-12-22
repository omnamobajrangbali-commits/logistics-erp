"use strict";
window.erpLeadBusinessProfile = function ({ host, api, message }) {
  const M = window.ERP_MASTER_OPTIONS || {};
  const ICONS = window.ERP_ICONS || {};
  const OTHER_LABEL = "Other";
  const isOtherValue = v => v === "Other" || v === "Other (Specify)";
  const FALLBACK_LOCATIONS = Array.isArray(M.fallbackLocations) ? M.fallbackLocations : [];
  const LEGACY_MAP = M.legacyMap || {};
  const customDropdownOptions = new Map();
  let fleetVehicleOptions = [];

  async function loadCustomDropdownOptions() {
    try {
      const result = await api("/api/leads/business-profile-options");
      customDropdownOptions.clear();
      (Array.isArray(result?.options) ? result.options : []).forEach(row => {
        const fieldNo = Number(row.field_no);
        const value = String(row.option_value || "").trim();
        if (!fieldNo || !value) return;
        if (!customDropdownOptions.has(fieldNo)) customDropdownOptions.set(fieldNo, []);
        customDropdownOptions.get(fieldNo).push(value);
      });
    } catch (err) {
      console.warn("OBP custom dropdown options could not be loaded:", err);
    }
    try {
      const fleetRes = await api("/api/lookup-master?type=TRUCK_TYPE");
      const rows = Array.isArray(fleetRes?.values) ? fleetRes.values : [];
      fleetVehicleOptions = rows.map(r => String(r?.lookup_value || "").trim()).filter(Boolean);
    } catch {
      fleetVehicleOptions = [];
    }
  }

  function mergedFieldOptions(fieldNo, baseOptions) {
    const num = Number(fieldNo);
    const out = Array.isArray(baseOptions) ? baseOptions.slice() : [];
    const seen = new Set(out.map(item => String(item && typeof item === "object" ? (item.value ?? item.label ?? "") : item).trim().toLowerCase()));
    const append = value => {
      const clean = String(value || "").trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) { seen.add(key); out.push(clean); }
    };
    if (num === 12 && fleetVehicleOptions.length) {
      fleetVehicleOptions.forEach(append);
    }
    (customDropdownOptions.get(num) || []).forEach(append);
    return out;
  }

  async function createCustomDropdownOption(fieldNo, rawValue) {
    const value = String(rawValue || "").replace(/\s+/g, " ").trim();
    if (!value) throw new Error("Option cannot be empty.");
    const result = await api("/api/leads/business-profile-options", { field_no: Number(fieldNo), option_value: value });
    const saved = String(result?.option?.option_value || result?.option_value || value).trim();
    if (!customDropdownOptions.has(Number(fieldNo))) customDropdownOptions.set(Number(fieldNo), []);
    const values = customDropdownOptions.get(Number(fieldNo));
    if (!values.some(item => item.toLowerCase() === saved.toLowerCase())) values.push(saved);
    if (Number(fieldNo) === 12) {
      if (!fleetVehicleOptions.some(item => item.toLowerCase() === saved.toLowerCase())) fleetVehicleOptions.push(saved);
      api("/api/lookup-master", { type: "TRUCK_TYPE", value: saved }).catch(() => {});
    }
    return { ok: true, value: saved, label: saved };
  }

  let accessibilityIdSeq = 0;
  function ensureFieldAccessibility(root) {
    if (!root) return;
    root.querySelectorAll("label[for]").forEach(label => {
      const targetId = label.getAttribute("for");
      const target = targetId
        ? Array.from(root.querySelectorAll("[id]")).find(node => node.id === targetId)
        : null;
      const targetIsLabelable = target &&
        /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) &&
        !(target.tagName === "INPUT" && target.type === "hidden");
      if (targetIsLabelable) return;
      const scope = label.closest(".obp-field, .obp-route-row, .obp-field-wrap") || label.parentElement;
      const control = label.querySelector("input:not([type='hidden']), select, textarea") ||
        scope?.querySelector("input:not([type='hidden']), select, textarea");
      if (control) {
        if (!control.id) control.id = "obp-a11y-" + (++accessibilityIdSeq);
        label.htmlFor = control.id;
      } else label.removeAttribute("for");
    });
    root.querySelectorAll("input, textarea, select").forEach(control => {
      if (!control.hasAttribute("autocomplete")) control.setAttribute("autocomplete", "off");
      if (!control.name && control.id) control.name = control.id;
    });
  }

  const SVG_BACK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';
  const SVG_SAVE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
  const SVG_EDIT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const SVG_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  const SVG_LOCK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

  host.innerHTML = `
    <section class="ldm-v2-business-view obp-root" id="ldmV2BusinessStandalone">
      <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>

      <!-- TOP OBP-01 MODULE TABS -->
      <div id="obpMainTabsBar" class="obp-main-tabs" role="tablist" aria-label="Customer Business Foundation Views">
        <button type="button" class="obp-main-tab is-active" data-obp-view="open" role="tab" aria-selected="true">
          <span>01 · Open Leads</span>
          <strong class="obp-tab-count" id="obpTabOpenCount">0</strong>
        </button>
        <button type="button" class="obp-main-tab" data-obp-view="register" role="tab" aria-selected="false">
          <span>02 · Entry Register</span>
          <strong class="obp-tab-count is-done" id="obpTabRegisterCount">0</strong>
        </button>
      </div>

      <!-- =========================================================
           VIEW 01: OPEN LEADS REGISTER
           ========================================================= -->
      <div id="ldmV2BusinessRegisterView">
        <div class="ldm-bp-hero">
          <div>
            <span class="ldm-v2-step">OBP-01 · CUSTOMER FOUNDATION QUEUE</span>
            <h3>Open Lead Foundation Queue</h3>
            <p>Verified leads arrive here from CRM. Complete their business foundation and save the verified profile into the Master register.</p>
          </div>
          <div class="ldm-bp-stats" id="ldmBpStats">
            <div class="ldm-bp-stat is-open"><span>OPEN LEADS</span><strong id="ldmBpStatOpen">0</strong></div>
            <div class="ldm-bp-stat is-pending"><span>PENDING ENTRY</span><strong id="ldmBpStatPendingEntry">0</strong></div>
            <div class="ldm-bp-stat is-done"><span>PROFILE DONE</span><strong id="ldmBpStatDone">0</strong></div>
            <div class="ldm-bp-stat is-closed"><span>CLOSED</span><strong id="ldmBpStatClosed">0</strong></div>
          </div>
        </div>
        <div class="ldm-bp-toolbar">
          <div class="obp-filter-pills" role="group" aria-label="Profile entry filter">
            <button type="button" class="obp-filter-pill is-active" data-open-filter="pending">Pending Entry</button>
            <button type="button" class="obp-filter-pill" data-open-filter="all">All Open Leads</button>
          </div>
          <div class="ldm-bp-field-wrap is-search">
            <span>Search</span>
            <input type="search" id="ldmV2BusinessSearch" name="open_leads_search" class="ldm-v2-business-search" aria-label="Search open leads" placeholder="Upload ID, Lead ID, company, contact, phone, address...">
          </div>
          <div class="ldm-bp-field-wrap">
            <span>Upload Batch</span>
            <select id="ldmBpBatchFilter" name="open_leads_batch_filter" class="ldm-bp-batch-select" aria-label="Filter open leads by upload batch"><option value="ALL">All Uploads</option></select>
          </div>
          <div class="ldm-bp-toolbar-actions">
            <button type="button" id="obpNewLeadBtn" class="obp-new-lead-btn">+ New Lead Entry</button>
            <button type="button" id="ldmBpExportBtn" class="ldm-v2-secondary">↓ Export .XLSX</button>
            <button type="button" id="ldmBpDeleteSelected" class="ldm-v2-danger" disabled>Delete Selected</button>
            <button type="button" id="ldmV2RefreshBusiness" class="ldm-v2-secondary">↻ Refresh</button>
          </div>
        </div>
        <div class="ldm-v2-business-list-card ldm-bp-table-card">
          <div class="ldm-bp-table-meta">
            <span id="ldmBpShownCount">0 leads shown</span>
            <span id="ldmBpSelectedCount" hidden>0 selected</span>
          </div>
          <div class="ldm-v2-table-scroll"><table class="ldm-v2-table ldm-bp-table">
            <thead><tr>
              <th class="ldm-bp-col-check"><input type="checkbox" id="ldmBpSelectAll" name="open_leads_select_all" aria-label="Select all pending open leads"></th>
              <th>Status</th>
              <th>Upload ID</th>
              <th>Lead ID</th>
              <th>Lead Source</th>
              <th>Company Name</th>
              <th>Contact Person</th>
              <th>Contact Number</th>
              <th>Address</th>
              <th>Call Outcome</th>
              <th class="ldm-bp-col-actions">Actions</th>
            </tr></thead>
            <tbody id="ldmV2BusinessLeadRows"><tr><td colspan="11" class="ldm-v2-empty">Loading Open leads...</td></tr></tbody>
          </table></div>
        </div>
      </div>

      <!-- =========================================================
           VIEW 02: ENTRY REGISTER (SAVED BUSINESS PROFILES)
           ========================================================= -->
      <div id="obpEntryRegisterView" hidden>
        <div class="ldm-bp-hero obp-reg-hero">
          <div>
            <span class="ldm-v2-step">MASTER · CUSTOMER FOUNDATION REGISTER</span>
            <h3>Customer Foundation Register</h3>
            <p>Verified company identity, operating routes, fleet requirements, tendering and dangerous-goods details linked to their originating CRM lead.</p>
          </div>
          <div class="ldm-bp-stats">
            <div class="ldm-bp-stat is-done"><span>SAVED PROFILES</span><strong id="obpRegStatTotal">0</strong></div>
            <div class="ldm-bp-stat is-open"><span>NEXT DATE SET</span><strong id="obpRegStatHigh">0</strong></div>
            <div class="ldm-bp-stat is-routes"><span>TOTAL ROUTES</span><strong id="obpRegStatRoutes">0</strong></div>
            <div class="ldm-bp-stat is-pending"><span>PENDING LEADS</span><strong id="obpRegStatPending">0</strong></div>
          </div>
        </div>
        <div class="ldm-bp-toolbar">
          <div class="ldm-bp-field-wrap is-search">
            <span>Search</span>
            <input type="search" id="obpRegSearch" name="bp_register_search" class="ldm-v2-business-search" aria-label="Search entry register" placeholder="BP-ID, Upload ID, Lead ID, company, industry, route, vehicle...">
          </div>
          <div class="ldm-bp-field-wrap">
            <span>Upload Batch</span>
            <select id="obpRegBatchFilter" name="bp_register_batch_filter" class="ldm-bp-batch-select" aria-label="Filter entry register by upload batch"><option value="ALL">All Uploads</option></select>
          </div>
          <div class="ldm-bp-toolbar-actions">
            <button type="button" id="obpRegExportBtn" class="ldm-v2-secondary">↓ Export .XLSX</button>
            <button type="button" id="obpRegRefreshBtn" class="ldm-v2-secondary">↻ Refresh</button>
          </div>
        </div>
        <div class="ldm-v2-business-list-card ldm-bp-table-card">
          <div class="ldm-bp-table-meta">
            <span id="obpRegShownCount">0 entries shown</span>
          </div>
          <div class="ldm-v2-table-scroll"><table class="ldm-v2-table ldm-bp-table obp-reg-table">
            <thead><tr>
              <th>Profile ID</th>
              <th>Upload ID</th>
              <th>Lead ID</th>
              <th>Company Name</th>
              <th>Contact</th>
              <th>Industry / Business</th>
              <th>Goods / Movement</th>
              <th>Route / Vehicle</th>
              <th>Trips / Qty</th>
              <th>Next Date</th>
              <th>Updated</th>
              <th class="ldm-bp-col-actions">Actions</th>
            </tr></thead>
            <tbody id="obpRegRows"><tr><td colspan="12" class="ldm-v2-empty">Loading Entry Register...</td></tr></tbody>
          </table></div>
        </div>
      </div>

      <!-- =========================================================
           OPTION 3: BUSINESS OPPORTUNITY WORKSPACE FRAME
           ========================================================= -->
      <div id="ldmV2BusinessFormWrap" class="obp-ws-backdrop" hidden>
        <div class="obp-ws-frame">
          <!-- Slim Dark Navy Top Header Bar -->
          <header class="obp-ws-header">
            <div class="obp-ws-header-left">
              <button type="button" id="ldmV2BackToOpenLeads" class="obp-ws-back-btn">
                ${SVG_BACK}<span>Back to Register</span>
              </button>
            </div>
            <div class="obp-ws-header-center">
              <strong id="ldmV2BusinessSelectedTitle">Customer Business Foundation</strong>
              <span id="ldmV2BusinessRecordMeta" class="obp-ws-mode-pill">NEW PROFILE</span>
            </div>
            <div class="obp-ws-header-right">
              <div class="obp-ws-seg" role="tablist" aria-label="Workspace View Switch">
                <button type="button" class="obp-ws-seg-btn" data-ws-mode="lead" role="tab" aria-selected="false">Lead Info Verification</button>
                <button type="button" class="obp-ws-seg-btn is-active" data-ws-mode="profile" role="tab" aria-selected="true">Customer Foundation</button>
              </div>
            </div>
          </header>

          <!-- Workspace Body -->
          <div class="obp-ws-body">
            <!-- TAB 1: LEAD INFO VERIFICATION -->
            <div id="obpLeadVerifyPane" class="obp-ws-pane" hidden>
              <div class="obp-verify-card">
                <div class="obp-verify-head">
                  <div>
                    <span class="obp-verify-kicker">LEAD MASTER RECORD</span>
                    <h4>Lead Information Verification</h4>
                  </div>
                  <span>Correct details received during call / visit. Lead ID, Status and Contact Number remain locked.</span>
                </div>
                <div class="obp-verify-grid">
                  <label class="obp-field" for="ldmV2EditLeadCode">
                    <span>Lead ID</span>
                    <input id="ldmV2EditLeadCode" name="lead_code" class="obp-input is-locked" readonly disabled>
                  </label>
                  <label class="obp-field" for="ldmV2EditLeadStatus">
                    <span>Lead Status</span>
                    <input id="ldmV2EditLeadStatus" name="lead_status" class="obp-input is-locked" readonly disabled>
                  </label>
                  <label class="obp-field" for="ldmV2EditContactNumber">
                    <span>Contact Number</span>
                    <input id="ldmV2EditContactNumber" name="contact_number" class="obp-input is-locked" readonly disabled>
                  </label>
                  <label class="obp-field" for="ldmV2EditLeadSource">
                    <span>Lead Source</span>
                    <input id="ldmV2EditLeadSource" name="lead_source" class="obp-input" placeholder="Lead source">
                  </label>
                  <label class="obp-field" for="ldmV2EditCompanyName">
                    <span>Company Name *</span>
                    <input id="ldmV2EditCompanyName" name="company_name" class="obp-input" placeholder="Company name">
                  </label>
                  <label class="obp-field" for="ldmV2EditContactPerson">
                    <span>Contact Person</span>
                    <input id="ldmV2EditContactPerson" name="contact_person_name" class="obp-input" placeholder="Contact person">
                  </label>
                  <label class="obp-field is-span-full" for="ldmV2EditAddress">
                    <span>Address</span>
                    <textarea id="ldmV2EditAddress" name="address" class="obp-input obp-textarea" placeholder="Complete office / factory address"></textarea>
                  </label>
                </div>
                <div class="obp-verify-actions">
                  <button type="button" id="ldmV2SaveLeadHeaderProfile" class="obp-btn-3d is-navy">${SVG_SAVE}<span>Save Lead Corrections</span></button>
                </div>
              </div>
            </div>

            <!-- TAB 2: BUSINESS PROFILE FORM (ACTIVE BY DEFAULT) -->
            <div id="obpProfileFormPane" class="obp-ws-pane">
              <!-- Compact 1-Line Context Summary Strip -->
              <div class="obp-context-strip" id="obpContextStrip">
                <div class="obp-ctx-item"><small>SOURCE</small><span id="obpCtxSource">—</span></div>
                <div class="obp-ctx-item"><small>CONTACT</small><span id="obpCtxPerson">—</span></div>
                <div class="obp-ctx-item"><small>PHONE</small><span id="obpCtxPhone">—</span></div>
                <div class="obp-ctx-item is-addr"><small>ADDRESS</small><span id="obpCtxAddress">—</span></div>
                <div class="obp-ctx-item is-batch"><small>UPLOAD ID</small><span id="obpCtxUpload">—</span></div>
              </div>

              <!-- Streamlined Single-Page Customer Foundation Form -->
              <div id="ldmV2BusinessSections" class="ldm-v2-business-sections obp-simple-sections"></div>
            </div>
          </div>

          <!-- Sticky Bottom Action Bar -->
          <footer class="obp-ws-footer">
            <button type="button" id="obpWsCancelBtn" class="obp-btn-reset">Reset / Cancel</button>
            <div class="obp-ws-footer-right">
              <span class="obp-ws-footer-hint" id="obpWsFooterHint">Tabbed quick entry · Alt+←/→ switches tabs · Ctrl+S saves.</span>
              <button type="button" id="ldmV2SaveBusinessProfile" class="obp-btn-3d is-primary">${SVG_SAVE}<span>Save Foundation Profile</span></button>
            </div>
          </footer>
        </div>
      </div>
      <!-- DIRECT NEW LEAD ENTRY MODAL (GENERATES LD-YYYY-XXXX DIRECTLY IN OBP-01) -->
      <div id="obpNewLeadModal" class="obp-new-lead-modal" hidden role="dialog" aria-modal="true" aria-labelledby="obpNewLeadTitle">
        <div class="obp-new-lead-card">
          <div class="obp-new-lead-head">
            <div>
              <small>OBP-01 · DIRECT CALL / WALK-IN LEAD</small>
              <h4 id="obpNewLeadTitle">New Lead Entry</h4>
            </div>
            <button type="button" id="obpNewLeadClose" class="obp-new-lead-close">Close</button>
          </div>
          <form id="obpNewLeadForm" autocomplete="off" novalidate>
            <div class="obp-new-lead-body">
              <p class="obp-new-lead-note">Creates a new Lead with an auto-generated <strong>Lead ID (LD-YYYY-XXXX)</strong> directly in <strong>Open Leads</strong> so you can qualify it immediately or link it later to an Enquiry.</p>
              <div id="obpNewLeadError" class="obp-new-lead-err" role="alert" hidden></div>
              <div class="obp-new-lead-grid">
                <div class="obp-field">
                  <label id="obpNlSource-lbl" for="obpNlSource-search">Lead Source (Optional)</label>
                  <div id="obpNlSourceSlot"></div>
                </div>
                <label class="obp-field" for="obpNlCompany">
                  <span>Company Name *</span>
                  <input id="obpNlCompany" name="company_name" type="text" autocomplete="organization" class="obp-input" placeholder="e.g., Shree Ganesh Logistics">
                </label>
                <label class="obp-field" for="obpNlPerson">
                  <span>Contact Person *</span>
                  <input id="obpNlPerson" name="contact_person_name" type="text" autocomplete="name" class="obp-input" placeholder="Full Name">
                </label>
                <label class="obp-field" for="obpNlPhone">
                  <span>Contact Number *</span>
                  <input id="obpNlPhone" name="contact_number" type="tel" autocomplete="tel" class="obp-input" placeholder="10-digit mobile / phone">
                </label>
                <label class="obp-field is-span-full" for="obpNlAddress">
                  <span>Address / City (Optional)</span>
                  <input id="obpNlAddress" name="address" type="text" autocomplete="street-address" class="obp-input" placeholder="Office / factory address or city">
                </label>
                <label class="obp-field is-span-full" for="obpNlInfo">
                  <span>Initial Call / Enquiry Note (Optional)</span>
                  <textarea id="obpNlInfo" name="additional_info" class="obp-input obp-textarea" rows="2" placeholder="Route, material, urgency or customer request..."></textarea>
                </label>
              </div>
            </div>
            <div class="obp-new-lead-foot">
              <button type="button" id="obpNewLeadCancel" class="ldm-v2-secondary">Cancel</button>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" id="obpNewLeadSaveOnly" class="obp-btn-3d is-navy"><span>Save &amp; Generate Lead ID</span></button>
                <button type="button" id="obpNewLeadSaveOpen" class="obp-btn-3d is-primary"><span>Save &amp; Open Qualification →</span></button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </section>`;

  const $ = id => host.querySelector("#" + id);
  const mk = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  };

  // Helper: map legacy values & coerce arrays/strings
  function normalizeLegacy(v) {
    const s = String(v ?? "").trim();
    return LEGACY_MAP[s] || s;
  }
  function coerceSingle(raw) {
    if (Array.isArray(raw)) return normalizeLegacy(raw[0] || "");
    return normalizeLegacy(raw);
  }
  function coerceMulti(raw) {
    if (Array.isArray(raw)) return raw.map(normalizeLegacy).filter(Boolean);
    const s = normalizeLegacy(raw);
    return s ? [s] : [];
  }

  // Compact 5-tab Customer Foundation form.
  // Keeps existing field IDs (1..43) intact and adds Bidding/Tendering (44-46) & Dangerous Goods (47-49).
  const isSafeHttpUrl = raw => {
    const s = String(raw || "").trim();
    return /^https?:\/\/\S+$/i.test(s);
  };
  const normalizeSafeUrl = raw => {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s)) return "https://" + s;
    return s;
  };
  const SVG_EXT_LINK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
  const SVG_PREV_TAB = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
  const SVG_NEXT_TAB = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

  const sections = [
    {
      key: "BASICS",
      step: "01",
      tabLabel: "Business Basics",
      title: "Business Basics",
      subtitle: "Company industry, business nature and goods overview",
      theme: "is-blue",
      selectTheme: "blue",
      icon: ICONS.building || "",
      cols: 2,
      fields: [
        [1, "Industry Sector", "select", M.industry || [], { showIcons: true, placeholder: "Tab here & type to search industry..." }],
        [2, "Nature of Business", "select", M.natureOfBusiness || [], { placeholder: "Tab here & type nature of business..." }],
        [5, "Nature of Goods", "select", M.natureOfGoods || [], { showIcons: true, placeholder: "Tab here & type nature of goods..." }],
        [7, "Goods Movement Type", "select", M.movement || [], { placeholder: "Inbound, Outbound or Both..." }]
      ]
    },
    {
      key: "ROUTE",
      step: "02",
      tabLabel: "Routes & Vehicle",
      title: "Route & Vehicle Requirement",
      subtitle: "Primary origin, destination, extra routes and fleet vehicle type",
      theme: "is-teal",
      selectTheme: "teal",
      icon: ICONS.route || "",
      cols: 3,
      fields: [
        [17, "Origin Location", "location"],
        [18, "Destination Location", "location"],
        [12, "Vehicle Type Requirement", "select", M.vehicle || [], { placeholder: "Select vehicle type (Fleet Master)...", note: "Connected to Truck / Fleet Master" }]
      ]
    },
    {
      key: "OPS",
      step: "03",
      tabLabel: "Load & Follow-up",
      title: "Requirement, Problems & Next Date",
      subtitle: "Frequency, current arrangement, monthly load and follow-up date",
      theme: "is-green",
      selectTheme: "green",
      icon: ICONS.truck || "",
      cols: 3,
      fields: [
        [8, "Requirement Frequency", "select", M.frequency || [], { placeholder: "Select requirement frequency..." }],
        [29, "Current Transport Arrangement", "select", M.arrangement || [], { placeholder: "Select current arrangement..." }],
        [37, "Next Date", "date"],
        [9, "Expected Monthly Trips", "number", null, { placeholder: "e.g., 12" }],
        [10, "Expected Monthly Quantity", "text", null, { span2: true, placeholder: "e.g., 120 MT / 500 Cartons" }],
        [30, "Current Transportation Problems", "multiselect", M.problems || [], { spanFull: true, placeholder: "Type to filter & select one or more problems..." }]
      ]
    },
    {
      key: "COMPLIANCE",
      step: "04",
      tabLabel: "Bidding & DG",
      title: "Bidding / Tendering & Dangerous Goods",
      subtitle: "Tender participation, online portal link and hazardous cargo classification",
      theme: "is-purple",
      selectTheme: "purple",
      icon: ICONS.alert || "",
      isGroupedCompliance: true,
      groups: [
        {
          key: "BIDDING",
          title: "Bidding / Tendering",
          subtitle: "Does this customer participate in freight bidding or tendering?",
          tone: "is-bid",
          fields: [
            [44, "Customer Bidding / Tendering?", "select", M.yesNo || ["Yes", "No", "Not Yet Confirmed"], { placeholder: "Select Yes / No..." }],
            [45, "Online or Offline Bidding?", "select", M.biddingMode || ["Online Only", "Offline Only", "Both (Online & Offline)"], { placeholder: "Select Online / Offline / Both..." }],
            [46, "Bidding / Tender Portal Link", "url", null, { placeholder: "https://eprocure.gov.in/... or portal URL", note: "Paste the online tendering / e-auction portal URL" }]
          ]
        },
        {
          key: "DG",
          title: "Dangerous Goods (Hazmat / DG)",
          subtitle: "Flag hazardous, flammable, chemical or regulated cargo for fleet compliance.",
          tone: "is-dg",
          fields: [
            [47, "Handles Dangerous Goods (DG)?", "select", M.yesNo || ["Yes", "No", "Not Yet Confirmed"], { placeholder: "Select Yes / No..." }],
            [48, "Dangerous Goods Class / Category", "multiselect", M.dangerousGoodsClasses || [], { showIcons: true, placeholder: "Select applicable DG / hazard classes..." }],
            [49, "DG / Compliance Remarks", "text", null, { placeholder: "e.g., UN No., MSDS required, PESO permit, special tanker..." }]
          ]
        }
      ],
      fields: [
        [44, "Customer Bidding / Tendering?", "select", M.yesNo || ["Yes", "No", "Not Yet Confirmed"]],
        [45, "Online or Offline Bidding?", "select", M.biddingMode || ["Online Only", "Offline Only", "Both (Online & Offline)"]],
        [46, "Bidding / Tender Portal Link", "url"],
        [47, "Handles Dangerous Goods (DG)?", "select", M.yesNo || ["Yes", "No", "Not Yet Confirmed"]],
        [48, "Dangerous Goods Class / Category", "multiselect", M.dangerousGoodsClasses || []],
        [49, "DG / Compliance Remarks", "text"]
      ]
    },
    {
      key: "OBS",
      step: "05",
      tabLabel: "Observation",
      title: "Observation / Remarks",
      subtitle: "Call or visit observations, negotiation notes and record history",
      theme: "is-amber",
      selectTheme: "amber",
      icon: ICONS.file || "",
      cols: 1,
      fields: [
        [35, "Observation / Remarks", "textarea", null, { spanFull: true, placeholder: "Write key observations, client feedback, special requirements or next action notes..." }]
      ]
    }
  ];
  let activeFormTab = "BASICS";
  let switchFormTabFn = () => {};
  let firstFieldFocusFn = null;
  let updateSectionBadges = () => {};

  // State
  let leads = [];
  let registerEntries = [];
  let selected = null;
  let profile = null;
  let routes = [];
  let auditHistory = [];
  let leadAuditHistory = [];
  let fieldGetters = new Map();
  let activeSelectSeq = 0;
  let activeProfileFetch = null;
  let activeProfileFetchLeadId = "";
  let activeMainView = "open"; // "open" | "register"
  let openFilterMode = "pending"; // "pending" | "all"
  let workspaceOrigin = "open"; // tracks which register tab opened workspace
  const locationCache = new Map();

  // DOM refs
  const openViewEl = $("ldmV2BusinessRegisterView");
  const regViewEl = $("obpEntryRegisterView");
  const mainTabsBar = $("obpMainTabsBar");
  const wrap = $("ldmV2BusinessFormWrap");
  const list = $("ldmV2BusinessLeadRows");
  const regList = $("obpRegRows");
  const sectionsHost = $("ldmV2BusinessSections");

  // Indian Cities Data API helper (used by AppSelect onSearch)
  async function fetchIndianLocations(q) {
    const clean = String(q || "").trim();
    const key = clean.toLowerCase();
    if (!key) return FALLBACK_LOCATIONS.slice(0, 20);
    if (locationCache.has(key)) return locationCache.get(key);
    try {
      const response = await fetch("https://lgd-json-api.vercel.app/api/search?q=" + encodeURIComponent(clean) + "&limit=15", {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error("API unavailable");
      const json = await response.json();
      const data = json?.data || json?.results || json;
      const out = [];
      const seen = new Set();
      const part = v => typeof v === "string" ? v : (v && typeof v === "object" ? (v.name || v.label || "") : "");
      const add = x => {
        const value = typeof x === "string"
          ? x.trim()
          : [part(x?.name || x?.label), part(x?.district_name || x?.district), part(x?.state_name || x?.state)].filter(Boolean).join(", ");
        if (value && !seen.has(value)) { seen.add(value); out.push(value); }
      };
      if (Array.isArray(data)) data.forEach(add);
      else if (data && typeof data === "object") Object.values(data).forEach(v => Array.isArray(v) ? v.forEach(add) : add(v));
      if (out.length) {
        locationCache.set(key, out);
        return out;
      }
    } catch {
      // Offline / rate-limit fallback below
    }
    return FALLBACK_LOCATIONS.filter(x => x.toLowerCase().includes(key));
  }

  function closeAllDropdowns() {
    if (window.AppSelect && typeof window.AppSelect.closeAll === "function") {
      window.AppSelect.closeAll();
    }
  }

  function fmtDate(val) {
    if (!val) return "—";
    try {
      const d = new Date(val);
      if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
      return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    } catch {
      return String(val).slice(0, 10);
    }
  }

  function fmtCurrency(val) {
    const n = Number(val);
    if (!val || Number.isNaN(n) || n <= 0) return "—";
    return "₹" + n.toLocaleString("en-IN");
  }

  // Fixed off-by-one: maps strictly to field numbers 38..43
  function headerMeta(p) {
    return {
      38: p?.business_profile_id ? "BP-" + p.business_profile_id : "Auto-generated on save",
      39: selected?.lead_code || p?.lead_code || "",
      40: p?.recorded_by || "—",
      41: (p?.record_date || p?.created_at) ? fmtDate(p.record_date || p.created_at) : "—",
      42: (p?.last_modified_by || p?.modified_by) || "—",
      43: (p?.last_modified_date || p?.modified_at) ? fmtDate(p.last_modified_date || p.modified_at) : "—"
    };
  }

  function switchMainView(view) {
    activeMainView = view === "register" ? "register" : "open";
    closeAllDropdowns();
    host.querySelectorAll("[data-obp-view]").forEach(btn => {
      const active = btn.dataset.obpView === activeMainView;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    if (wrap.hidden) {
      openViewEl.hidden = activeMainView !== "open";
      regViewEl.hidden = activeMainView !== "register";
    }
    if (activeMainView === "register") loadRegister();
  }

  function switchWorkspaceMode(mode) {
    const isLead = mode === "lead";
    closeAllDropdowns();
    host.querySelectorAll("[data-ws-mode]").forEach(btn => {
      const active = btn.dataset.wsMode === (isLead ? "lead" : "profile");
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("obpLeadVerifyPane").hidden = !isLead;
    $("obpProfileFormPane").hidden = isLead;
    $("ldmV2SaveBusinessProfile").hidden = isLead;
    $("obpWsFooterHint").textContent = isLead
      ? "Lead corrections update Lead Master directly. Contact Number & Lead ID stay locked."
      : "Quick single-page form · Dropdowns save new options automatically.";
  }

  function updateContextStrip(lead) {
    if (!lead) return;
    $("obpCtxSource").textContent = lead.lead_source || "—";
    $("obpCtxPerson").textContent = lead.contact_person_name || "—";
    $("obpCtxPhone").textContent = lead.contact_number || "—";
    $("obpCtxAddress").textContent = lead.address || "—";
    $("obpCtxAddress").title = lead.address || "";
    $("obpCtxUpload").textContent = lead.upload_code || "MANUAL";
  }

  function renderRoutes() {
    const panel = $("ldmV2BusinessRoutes");
    if (!panel) return;
    panel.replaceChildren();
    const title = mk("div", "ldm-v2-route-head");
    const leftTitle = mk("div");
    leftTitle.appendChild(mk("strong", null, "Specific Business Routes"));
    leftTitle.appendChild(mk("span", "obp-route-sub", "Add origin → destination lanes with remarks for this customer."));
    title.appendChild(leftTitle);
    const add = mk("button", "obp-btn-add-route", "+ Add Route");
    add.type = "button";
    add.addEventListener("click", () => {
      routes.push({ origin_location: "", destination_location: "", route_remarks: "" });
      renderRoutes();
    });
    title.appendChild(add);
    panel.appendChild(title);
    if (!routes.length) {
      panel.appendChild(mk("p", "ldm-v2-note", "No specific route added yet. Click “+ Add Route” to log individual lanes."));
    }
    routes.forEach((route, index) => {
      const card = mk("div", "ldm-v2-route-row");
      [["Origin Location", "origin_location"], ["Destination Location", "destination_location"], ["Route Remarks", "route_remarks"]].forEach(([label, key]) => {
        const routeFieldId = "obp-route-" + key + "-" + index;
        const routeFieldName = "route_" + key + "_" + index;
        const routeLabelId = routeFieldId + "-label";
        const box = mk("label", "obp-field");
        const lblSpan = mk("span", null, label);
        lblSpan.id = routeLabelId;
        box.appendChild(lblSpan);
        if (key === "route_remarks") {
          const input = mk("input", "obp-input");
          input.type = "text";
          input.id = routeFieldId;
          input.name = routeFieldName;
          box.htmlFor = input.id;
          input.placeholder = "Frequency, material, notes...";
          input.value = route[key] || "";
          input.addEventListener("input", () => { routes[index][key] = input.value; });
          input.addEventListener("blur", () => { routes[index][key] = input.value.trim(); });
          box.appendChild(input);
        } else {
          const initial = route[key] || "";
          const select = window.AppSelect.create({
            id: routeFieldId,
            name: routeFieldName,
            labelId: routeLabelId,
            mode: "single",
            theme: "teal",
            showDots: true,
            options: initial ? [initial, ...FALLBACK_LOCATIONS.filter(x => x !== initial)] : FALLBACK_LOCATIONS,
            value: initial,
            placeholder: "Tab & type city, district or state...",
            searchPlaceholder: "Type city / district / state...",
            allowCreate: true,
            onCreate: typedValue => createCustomDropdownOption(key === "origin_location" ? 17 : 18, typedValue),
            onSearch: async query => {
              const remote = await fetchIndianLocations(query);
              return mergedFieldOptions(key === "origin_location" ? 17 : 18, remote);
            },
            onChange: val => { routes[index][key] = val || ""; }
          });
          if (select.searchInputId) box.htmlFor = select.searchInputId;
          box.appendChild(select.el);
        }
        card.appendChild(box);
      });
      const remove = mk("button", "obp-row-del-btn", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => { routes.splice(index, 1); renderRoutes(); });
      card.appendChild(remove);
      panel.appendChild(card);
    });
    ensureFieldAccessibility(host);
  }

  function renderAuditHistory(panel) {
    const awrap = mk("div", "ldm-v2-audit-wrap");
    awrap.appendChild(mk("h4", null, "Customer Foundation Change History"));
    if (!auditHistory.length) {
      awrap.appendChild(mk("p", "ldm-v2-note", "No Customer Foundation changes recorded yet."));
    }
    auditHistory.forEach(item => {
      const row = mk("div", "ldm-v2-audit-entry");
      const meta = mk("small", null, (item.modified_by || "SYSTEM") + " · " + (item.modified_at ? new Date(item.modified_at).toLocaleString("en-IN") : ""));
      const diff = mk("div");
      const prev = item.previous_profile_data || {};
      const next = item.updated_profile_data || {};
      const keys = [...new Set([...Object.keys(prev), ...Object.keys(next)])].filter(k => JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
      diff.textContent = keys.length ? ("Updated fields: " + keys.join(", ")) : "Profile saved";
      row.append(meta, diff);
      awrap.appendChild(row);
    });
    if (leadAuditHistory.length) {
      awrap.appendChild(mk("h4", null, "Lead Master Correction History"));
      leadAuditHistory.forEach(item => {
        const row = mk("div", "ldm-v2-audit-entry");
        const meta = mk("small", null, (item.modified_by || "SYSTEM") + " · " + (item.modified_at ? new Date(item.modified_at).toLocaleString("en-IN") : ""));
        row.append(
          mk("strong", null, item.field_name || "Field"),
          mk("div", null, (item.old_value || "—") + " → " + (item.new_value || "—")),
          meta
        );
        awrap.appendChild(row);
      });
    }
    panel.appendChild(awrap);
  }

  function buildFieldControl(fieldNo, label, type, opts, extra, pd, auto, selectTheme) {
    const controlId = "obp-field-" + fieldNo;
    const fieldName = "obp_field_" + fieldNo;
    const labelId = "obp-label-" + fieldNo;
    const fieldWrap = mk("div", "obp-field" + (extra?.spanFull ? " is-span-full" : "") + (extra?.span2 ? " is-span-2" : "") + (type === "textarea" ? " is-textarea" : ""));
    const lbl = mk("label", "obp-field-label", label);
    lbl.id = labelId;
    fieldWrap.appendChild(lbl);

    const rawVal = pd[String(fieldNo)] ?? pd[fieldNo];
    const otherSaved = String(pd[fieldNo + "_other"] || "").trim();

    if (type === "readonly") {
      const inp = mk("input", "obp-input is-locked");
      inp.type = "text";
      inp.id = controlId;
      inp.name = fieldName;
      inp.readOnly = true;
      inp.disabled = true;
      inp.value = String(auto[fieldNo] || "");
      lbl.htmlFor = controlId;
      fieldWrap.appendChild(inp);
      return fieldWrap;
    }

    if (type === "select" || type === "multiselect") {
      const isMulti = type === "multiselect";
      const val = isMulti ? coerceMulti(rawVal) : coerceSingle(rawVal);

      // Ensure existing saved value isn't lost visually even if legacy
      const optionList = mergedFieldOptions(fieldNo, opts);
      const hasVal = v => optionList.some(o => (typeof o === "object" ? o.value : o) === v);
      (isMulti ? val : (val ? [val] : [])).forEach(v => {
        if (v && !hasVal(v)) optionList.push(v);
      });

      const otherInput = mk("input", "obp-input obp-other-input");
      otherInput.type = "text";
      otherInput.id = controlId + "-other";
      otherInput.name = fieldName + "_other";
      otherInput.setAttribute("aria-label", "Specify other " + label);
      otherInput.placeholder = "Please specify " + label.toLowerCase() + "...";
      otherInput.value = otherSaved;
      const shouldShowOther = cur => isMulti
        ? (Array.isArray(cur) && cur.some(isOtherValue))
        : isOtherValue(cur);
      otherInput.hidden = !shouldShowOther(val);

      const select = window.AppSelect.create({
        id: controlId,
        name: fieldName,
        labelId,
        mode: isMulti ? "multi" : "single",
        theme: selectTheme || "blue",
        showDots: true,
        options: optionList,
        value: val,
        showIcons: Boolean(extra?.showIcons),
        maxVisibleTags: isMulti ? 4 : 1,
        placeholder: extra?.placeholder || (isMulti ? "Tab & type to select multiple..." : "Tab & type to search..."),
        searchPlaceholder: "Type to filter or add new...",
        clearable: true,
        searchable: true,
        allowCreate: true,
        onCreate: typedValue => createCustomDropdownOption(fieldNo, typedValue),
        onChange: next => {
          otherInput.hidden = !shouldShowOther(next);
          if (shouldShowOther(next)) setTimeout(() => otherInput.focus(), 10);
          updateSectionBadges();
        }
      });
      if (select.searchInputId) lbl.htmlFor = select.searchInputId;
      fieldWrap.appendChild(select.el);
      if (extra?.note) {
        fieldWrap.appendChild(mk("small", "obp-field-note", extra.note));
      }
      fieldWrap.appendChild(otherInput);
      if (fieldNo === 1) firstFieldFocusFn = () => select.focus();
      fieldGetters.set(fieldNo, {
        getValue: () => select.getValue(),
        getOther: () => shouldShowOther(select.getValue()) ? otherInput.value.trim() : ""
      });
      return fieldWrap;
    }

    if (type === "location") {
      const initial = coerceSingle(rawVal);
      const select = window.AppSelect.create({
        id: controlId,
        name: fieldName,
        labelId,
        mode: "single",
        theme: selectTheme || "teal",
        showDots: true,
        options: initial ? [initial, ...FALLBACK_LOCATIONS.filter(x => x !== initial)] : FALLBACK_LOCATIONS,
        value: initial,
        placeholder: "Tab & type city, district or state...",
        searchPlaceholder: "Type city / district / state...",
        clearable: true,
        searchable: true,
        allowCreate: true,
        onCreate: typedValue => createCustomDropdownOption(fieldNo, typedValue),
        onSearch: async query => {
          const remote = await fetchIndianLocations(query);
          return mergedFieldOptions(fieldNo, remote);
        },
        onChange: () => updateSectionBadges()
      });
      if (select.searchInputId) lbl.htmlFor = select.searchInputId;
      fieldWrap.appendChild(select.el);
      fieldGetters.set(fieldNo, { getValue: () => select.getValue() || "" });
      return fieldWrap;
    }

    if (type === "textarea") {
      const ta = mk("textarea", "obp-input obp-textarea");
      ta.id = controlId;
      ta.name = fieldName;
      ta.placeholder = extra?.placeholder || "Enter details...";
      ta.value = String(rawVal ?? "");
      ta.addEventListener("input", () => updateSectionBadges());
      lbl.htmlFor = controlId;
      fieldWrap.appendChild(ta);
      fieldGetters.set(fieldNo, { getValue: () => ta.value.trim() });
      return fieldWrap;
    }

    if (type === "url") {
      const urlWrap = mk("div", "obp-url-wrap");
      const inp = mk("input", "obp-input");
      inp.type = "url";
      inp.id = controlId;
      inp.name = fieldName;
      inp.placeholder = extra?.placeholder || "https://...";
      inp.value = String(rawVal ?? "");
      const openLink = mk("a", "obp-url-open");
      openLink.innerHTML = `${SVG_EXT_LINK}<span>Open</span>`;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer";
      openLink.setAttribute("aria-label", "Open " + label + " in new tab");
      const syncLink = () => {
        const safe = normalizeSafeUrl(inp.value);
        const valid = isSafeHttpUrl(safe);
        openLink.hidden = !valid;
        if (valid) openLink.href = safe;
        else openLink.removeAttribute("href");
      };
      syncLink();
      inp.addEventListener("input", () => {
        syncLink();
        if (typeof extra?.onValueChange === "function") extra.onValueChange(inp.value.trim());
        updateSectionBadges();
      });
      lbl.htmlFor = controlId;
      urlWrap.append(inp, openLink);
      fieldWrap.appendChild(urlWrap);
      if (extra?.note) {
        fieldWrap.appendChild(mk("small", "obp-field-note", extra.note));
      }
      fieldGetters.set(fieldNo, { getValue: () => normalizeSafeUrl(inp.value) });
      return fieldWrap;
    }

    const inp = mk("input", "obp-input");
    inp.type = type === "number" ? "number" : type === "date" ? "date" : "text";
    inp.id = controlId;
    inp.name = fieldName;
    if (type === "number") inp.step = "any";
    inp.placeholder = extra?.placeholder || "";
    inp.value = String(rawVal ?? "");
    inp.addEventListener("input", () => {
      if (typeof extra?.onValueChange === "function") extra.onValueChange(inp.value.trim());
      updateSectionBadges();
    });
    lbl.htmlFor = controlId;
    fieldWrap.appendChild(inp);
    if (extra?.note) {
      fieldWrap.appendChild(mk("small", "obp-field-note", extra.note));
    }
    fieldGetters.set(fieldNo, { getValue: () => inp.value.trim() });
    return fieldWrap;
  }

  function renderProfile(p) {
    closeAllDropdowns();
    fieldGetters = new Map();
    firstFieldFocusFn = null;
    sectionsHost.replaceChildren();
    const pd = (p && typeof p.profile_data === "object" && p.profile_data) ? p.profile_data : {};
    const auto = headerMeta(p);

    if (!sections.some(s => s.key === activeFormTab)) activeFormTab = sections[0].key;

    // Compact horizontal 5-tab navigation bar (replaces tall stacked accordions)
    const tabBar = mk("div", "obp-form-tabs");
    tabBar.setAttribute("role", "tablist");
    tabBar.setAttribute("aria-label", "Customer Foundation Sections");

    const tabButtons = [];
    const tabPanels = [];
    const badgeRefs = [];
    const fieldWrapMap = new Map();

    const showFormTab = (key, shouldFocus) => {
      const target = sections.find(s => s.key === key) || sections[0];
      activeFormTab = target.key;
      closeAllDropdowns();
      tabButtons.forEach(item => {
        const active = item.key === activeFormTab;
        item.btn.classList.toggle("is-active", active);
        item.btn.setAttribute("aria-selected", String(active));
        item.btn.tabIndex = active ? 0 : -1;
      });
      tabPanels.forEach(item => {
        item.panel.hidden = item.key !== activeFormTab;
      });
      if (shouldFocus) {
        const activeBtn = tabButtons.find(item => item.key === activeFormTab)?.btn;
        if (activeBtn) activeBtn.focus();
      }
    };
    switchFormTabFn = showFormTab;

    const complianceVisibilityState = () => {
      const bidVal = String(fieldGetters.get(44)?.getValue() || "").trim().toLowerCase();
      const onlineVal = String(fieldGetters.get(45)?.getValue() || "").trim().toLowerCase();
      const dgVal = String(fieldGetters.get(47)?.getValue() || "").trim().toLowerCase();
      const showBidOnline = bidVal === "yes";
      const showBidLink = bidVal === "yes" && (onlineVal.includes("online") || onlineVal.includes("both"));
      const showDgDetails = dgVal === "yes";
      return { showBidOnline, showBidLink, showDgDetails };
    };

    const syncComplianceFields = () => {
      const { showBidOnline, showBidLink, showDgDetails } = complianceVisibilityState();
      const w45 = fieldWrapMap.get(45);
      const w46 = fieldWrapMap.get(46);
      const w48 = fieldWrapMap.get(48);
      const w49 = fieldWrapMap.get(49);
      if (w45) w45.hidden = !showBidOnline;
      if (w46) w46.hidden = !showBidLink;
      if (w48) w48.hidden = !showDgDetails;
      if (w49) w49.hidden = !showDgDetails;
    };

    // Keep compliance visibility live whenever AppSelect updates fields 44, 45 or 47
    const isFieldVisible = fieldNo => {
      const { showBidOnline, showBidLink, showDgDetails } = complianceVisibilityState();
      if (fieldNo === 45) return showBidOnline;
      if (fieldNo === 46) return showBidLink;
      if (fieldNo === 48 || fieldNo === 49) return showDgDetails;
      return true;
    };

    // Compact Record Info & Change History collapsible (placed cleanly inside Observation tab)
    const buildRecordMetaDetails = () => {
      const metaDetails = mk("details", "obp-record-details");
      const summary = mk("summary", "obp-record-summary");
      summary.textContent = p?.business_profile_id
        ? `Record Info & Change History · BP-${p.business_profile_id} · Updated ${auto[43]}`
        : "Record Info (Auto-generated on Save)";
      metaDetails.appendChild(summary);
      const metaBody = mk("div", "obp-record-body");
      const metaGrid = mk("div", "obp-record-grid");
      [
        ["Profile ID", auto[38]],
        ["Lead ID", auto[39]],
        ["Recorded By", auto[40]],
        ["Record Date", auto[41]],
        ["Last Modified By", auto[42]],
        ["Last Modified Date", auto[43]]
      ].forEach(([k, v]) => {
        const cell = mk("div", "obp-record-item");
        cell.append(mk("small", null, k), mk("strong", null, String(v || "—")));
        metaGrid.appendChild(cell);
      });
      metaBody.appendChild(metaGrid);
      renderAuditHistory(metaBody);
      metaDetails.appendChild(metaBody);
      return metaDetails;
    };

    const panelStack = mk("div", "obp-tab-panels");

    sections.forEach((sec, secIdx) => {
      const tabId = "obp-tab-" + sec.key.toLowerCase();
      const panelId = "obp-panel-" + sec.key.toLowerCase();

      const tabBtn = mk("button", "obp-form-tab " + sec.theme);
      tabBtn.type = "button";
      tabBtn.id = tabId;
      tabBtn.setAttribute("role", "tab");
      tabBtn.setAttribute("aria-controls", panelId);
      tabBtn.setAttribute("aria-selected", String(sec.key === activeFormTab));
      tabBtn.tabIndex = sec.key === activeFormTab ? 0 : -1;

      const stepPill = mk("span", "obp-step-pill", sec.step);
      const tabText = mk("span", "obp-form-tab-label", sec.tabLabel || sec.title);
      const countBadge = mk("span", "obp-sec-count", "0/" + sec.fields.length);
      tabBtn.append(stepPill, tabText, countBadge);
      tabBtn.addEventListener("click", () => showFormTab(sec.key, false));
      tabBar.appendChild(tabBtn);
      tabButtons.push({ key: sec.key, btn: tabBtn });

      const panel = mk("section", "obp-sec-panel obp-tab-panel obp-colored-card " + sec.theme);
      panel.id = panelId;
      panel.dataset.secKey = sec.key;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId);
      panel.hidden = sec.key !== activeFormTab;

      const head = mk("div", "obp-tab-panel-head");
      const leftHead = mk("div", "obp-sec-head-left");
      const iconSpan = mk("span", "obp-sec-head-icon");
      iconSpan.innerHTML = sec.icon;
      const headCopy = mk("div", "obp-sec-head-copy");
      headCopy.appendChild(mk("h4", null, sec.step + " · " + sec.title));
      if (sec.subtitle) headCopy.appendChild(mk("small", "obp-sec-head-sub", sec.subtitle));
      leftHead.append(iconSpan, headCopy);
      const panelBadge = mk("span", "obp-sec-count obp-panel-count", "0 / " + sec.fields.length + " filled");
      head.append(leftHead, panelBadge);
      panel.appendChild(head);

      const body = mk("div", "obp-sec-body");
      if (sec.isGroupedCompliance && Array.isArray(sec.groups)) {
        const groupGrid = mk("div", "obp-compliance-grid");
        sec.groups.forEach(group => {
          const card = mk("div", "obp-sub-card " + group.tone);
          const gHead = mk("div", "obp-sub-card-head");
          gHead.append(mk("h5", null, group.title), mk("small", null, group.subtitle));
          card.appendChild(gHead);
          const gFields = mk("div", "obp-sub-card-fields");
          group.fields.forEach(([fieldNo, label, type, opts, extra]) => {
            const ctrlEl = buildFieldControl(fieldNo, label, type, opts, extra, pd, auto, sec.selectTheme);
            ctrlEl.dataset.fieldNo = String(fieldNo);
            fieldWrapMap.set(fieldNo, ctrlEl);
            gFields.appendChild(ctrlEl);
          });
          card.appendChild(gFields);
          groupGrid.appendChild(card);
        });
        body.appendChild(groupGrid);
      } else {
        const grid = mk("div", "obp-form-grid" + (sec.cols === 2 ? " is-cols-2" : sec.cols === 1 ? " is-cols-1" : ""));
        sec.fields.forEach(([fieldNo, label, type, opts, extra]) => {
          const ctrlEl = buildFieldControl(fieldNo, label, type, opts, extra, pd, auto, sec.selectTheme);
          ctrlEl.dataset.fieldNo = String(fieldNo);
          fieldWrapMap.set(fieldNo, ctrlEl);
          grid.appendChild(ctrlEl);
        });
        body.appendChild(grid);
      }

      if (sec.key === "ROUTE") {
        const routeHost = mk("div");
        routeHost.id = "ldmV2BusinessRoutes";
        body.appendChild(routeHost);
      }
      if (sec.key === "OBS") {
        body.appendChild(buildRecordMetaDetails());
      }
      panel.appendChild(body);

      // Compact Prev / Next tab bar inside panel footer
      const navFooter = mk("div", "obp-tab-nav-footer");
      const prevSec = sections[secIdx - 1];
      const nextSec = sections[secIdx + 1];
      const prevBtn = mk("button", "obp-tab-step-btn");
      prevBtn.type = "button";
      if (prevSec) {
        prevBtn.innerHTML = `${SVG_PREV_TAB}<span>${prevSec.step} · ${prevSec.tabLabel}</span>`;
        prevBtn.addEventListener("click", () => showFormTab(prevSec.key, false));
      } else {
        prevBtn.hidden = true;
      }
      const nextBtn = mk("button", "obp-tab-step-btn is-next");
      nextBtn.type = "button";
      if (nextSec) {
        nextBtn.innerHTML = `<span>${nextSec.step} · ${nextSec.tabLabel}</span>${SVG_NEXT_TAB}`;
        nextBtn.addEventListener("click", () => showFormTab(nextSec.key, false));
      } else {
        nextBtn.hidden = true;
      }
      const kbInline = mk("span", "obp-kb-inline");
      kbInline.innerHTML = '<kbd>Tab</kbd> Next · <kbd>Type</kbd> Search · <kbd>Alt+←/→</kbd> Tab · <kbd>Ctrl+S</kbd> Save';
      navFooter.append(prevBtn, kbInline, nextBtn);
      panel.appendChild(navFooter);

      badgeRefs.push({ sec, countBadge, panelBadge });
      tabPanels.push({ key: sec.key, panel });
      panelStack.appendChild(panel);
    });

    updateSectionBadges = () => {
      syncComplianceFields();
      badgeRefs.forEach(({ sec, countBadge, panelBadge }) => {
        const activeFields = sec.fields.filter(([fieldNo]) => isFieldVisible(fieldNo));
        const total = activeFields.length;
        let filled = 0;
        activeFields.forEach(([fieldNo]) => {
          const ctrl = fieldGetters.get(fieldNo);
          const v = ctrl ? ctrl.getValue() : "";
          if (Array.isArray(v) ? v.length > 0 : String(v || "").trim() !== "") filled += 1;
        });
        countBadge.textContent = filled + "/" + total;
        countBadge.classList.toggle("is-complete", filled === total && total > 0);
        countBadge.classList.toggle("is-partial", filled > 0 && filled < total);
        if (panelBadge) {
          panelBadge.textContent = filled + " / " + total + " filled";
          panelBadge.classList.toggle("is-complete", filled === total && total > 0);
          panelBadge.classList.toggle("is-partial", filled > 0 && filled < total);
        }
      });
    };

    sectionsHost.append(tabBar, panelStack);
    showFormTab(activeFormTab, false);
    renderRoutes();
    updateSectionBadges();
    ensureFieldAccessibility(host);
  }

  // Batch dropdown helpers
  function populateBatchSelect(selectEl, items) {
    if (!selectEl) return;
    const prev = selectEl.value || "ALL";
    const codes = [...new Set(items.map(l => String(l.upload_code || "MANUAL").trim() || "MANUAL"))].sort((a, b) => {
      if (a === "MANUAL") return 1;
      if (b === "MANUAL") return -1;
      return b.localeCompare(a, undefined, { numeric: true });
    });
    selectEl.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = "All Uploads (" + items.length + ")";
    selectEl.appendChild(allOpt);
    codes.forEach(code => {
      const count = items.filter(l => (String(l.upload_code || "MANUAL").trim() || "MANUAL") === code).length;
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = code + " (" + count + ")";
      selectEl.appendChild(opt);
    });
    if ([...selectEl.options].some(o => o.value === prev)) selectEl.value = prev;
  }

  function updateBpSelectionUI() {
    const checks = Array.from(list.querySelectorAll(".ldm-v2-business-lead-row:not([hidden]) .ldm-bp-row-check:not(:disabled)"));
    const checked = Array.from(list.querySelectorAll(".ldm-bp-row-check:checked:not(:disabled)"));
    const delBtn = $("ldmBpDeleteSelected");
    const countEl = $("ldmBpSelectedCount");
    const allCb = $("ldmBpSelectAll");
    if (delBtn) {
      delBtn.disabled = !checked.length;
      delBtn.textContent = checked.length ? ("Delete Selected (" + checked.length + ")") : "Delete Selected";
    }
    if (countEl) {
      countEl.hidden = !checked.length;
      countEl.textContent = checked.length + " selected";
    }
    if (allCb) {
      allCb.checked = checks.length > 0 && checks.every(c => c.checked);
      allCb.indeterminate = checks.some(c => c.checked) && !checks.every(c => c.checked);
    }
  }

  function filterOpenLeads() {
    const q = String($("ldmV2BusinessSearch")?.value || "").trim().toLowerCase();
    const batch = String($("ldmBpBatchFilter")?.value || "ALL").trim().toUpperCase();
    let shown = 0;
    list.querySelectorAll(".ldm-v2-business-lead-row").forEach(tr => {
      const hasBp = tr.dataset.hasBp === "1";
      const matchFilter = openFilterMode === "all" || !hasBp;
      const matchQ = !q || String(tr.dataset.search || "").includes(q);
      const matchBatch = batch === "ALL" || String(tr.dataset.upload || "").toUpperCase() === batch;
      const visible = matchFilter && matchQ && matchBatch;
      tr.hidden = !visible;
      if (visible) shown += 1;
      else {
        const cb = tr.querySelector(".ldm-bp-row-check");
        if (cb) cb.checked = false;
      }
    });
    const shownEl = $("ldmBpShownCount");
    if (shownEl) {
      const suffix = openFilterMode === "pending" ? " pending leads shown" : " open leads shown";
      shownEl.textContent = shown + " of " + leads.length + suffix;
    }
    // Show helpful empty notice if all open leads already have profiles
    const existingHint = list.querySelector(".obp-empty-filter-row");
    if (existingHint) existingHint.remove();
    if (leads.length > 0 && shown === 0) {
      const hintRow = mk("tr", "obp-empty-filter-row");
      const td = mk("td", "ldm-v2-empty");
      td.colSpan = 11;
      td.textContent = openFilterMode === "pending"
        ? "All Open Leads already have Customer Foundations! Switch to “All Open Leads” or open “02 · Entry Register”."
        : "No Open Leads match your search / upload filter.";
      hintRow.appendChild(td);
      list.appendChild(hintRow);
    }
    updateBpSelectionUI();
  }

  function filterRegister() {
    const q = String($("obpRegSearch")?.value || "").trim().toLowerCase();
    const batch = String($("obpRegBatchFilter")?.value || "ALL").trim().toUpperCase();
    let shown = 0;
    regList.querySelectorAll(".obp-reg-row").forEach(tr => {
      const matchQ = !q || String(tr.dataset.search || "").includes(q);
      const matchBatch = batch === "ALL" || String(tr.dataset.upload || "").toUpperCase() === batch;
      const visible = matchQ && matchBatch;
      tr.hidden = !visible;
      if (visible) shown += 1;
    });
    const el = $("obpRegShownCount");
    if (el) el.textContent = shown + " of " + registerEntries.length + " saved profiles shown";
  }

  async function downloadExcel(scope, batchEl, btn, filename, emptyLabel) {
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Exporting...";
    try {
      const params = new URLSearchParams({ scope });
      const bVal = batchEl?.value || "ALL";
      if (bVal && bVal !== "ALL") params.set("batch_id", bVal);
      const url = "/api/leads/call-verification/export.xlsx?" + params.toString();
      const companyId = document.documentElement.dataset.activeCompanyId || window.erpActiveCompanyId || sessionStorage.getItem("activeCompanyId") || localStorage.getItem("activeCompanyId") || "";
      const headers = {};
      if (companyId) headers["x-company-id"] = String(companyId);
      const resp = await fetch(url, { credentials: "same-origin", headers });
      if (!resp.ok) {
        let msg = "No rows available to export in " + emptyLabel + ".";
        try {
          const j = await resp.json();
          if (j?.message) msg = j.message;
        } catch {}
        message(msg, "is-warning");
        return;
      }
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
      message("Downloaded " + filename + ".", "is-success");
    } catch (e) {
      message(e?.message || "Export failed.", "is-error");
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  async function load() {
    await loadCustomDropdownOptions();
    list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Loading Open leads...</td></tr>';
    try {
      const r = await api("/api/leads/business-profiles");
      leads = Array.isArray(r?.leads) ? r.leads : [];
      const sum = r?.summary || {};
      const doneCount = Number(sum.profile_completed_count ?? leads.filter(x => x.has_business_profile).length);
      const pendEntry = Number(sum.pending_profile_count ?? leads.filter(x => !x.has_business_profile).length);
      if ($("ldmBpStatOpen")) $("ldmBpStatOpen").textContent = String(sum.open_count ?? leads.length);
      if ($("ldmBpStatPendingEntry")) $("ldmBpStatPendingEntry").textContent = String(pendEntry);
      if ($("ldmBpStatDone")) $("ldmBpStatDone").textContent = String(doneCount);
      if ($("ldmBpStatClosed")) $("ldmBpStatClosed").textContent = String(sum.closed_count ?? 0);
      if ($("obpTabOpenCount")) $("obpTabOpenCount").textContent = String(pendEntry);
      if ($("obpTabRegisterCount")) $("obpTabRegisterCount").textContent = String(doneCount);

      populateBatchSelect($("ldmBpBatchFilter"), leads);
      list.replaceChildren();
      if (!leads.length) {
        list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">No Open leads found. Approve leads in LDM-01 → 04 · Call Verification first.</td></tr>';
        filterOpenLeads();
        return;
      }
      leads.forEach(lead => {
        const hasBp = Boolean(lead.has_business_profile);
        const upCode = String(lead.upload_code || "MANUAL").trim() || "MANUAL";
        const tr = mk("tr", "ldm-v2-business-lead-row" + (hasBp ? " is-profile-done" : ""));
        tr.dataset.id = String(lead.lead_id);
        tr.dataset.upload = upCode;
        tr.dataset.hasBp = hasBp ? "1" : "0";
        tr.dataset.search = [upCode, lead.lead_code, lead.lead_source, lead.company_name, lead.contact_person_name, lead.contact_number, lead.address, lead.business_classification, lead.call_outcome, hasBp ? "profile done completed" : "pending"].join(" ").toLowerCase();

        // Checkbox (disabled if Profile Done to prevent accidental delete)
        const cbTd = mk("td", "ldm-bp-col-check");
        const cb = document.createElement("input");
        const leadKey = lead.lead_code ? String(lead.lead_code).replace(/[^a-zA-Z0-9_-]/g, "") : String(lead.lead_id);
        cb.type = "checkbox";
        cb.id = "lead-select-" + leadKey;
        cb.name = "lead_select";
        cb.className = "ldm-bp-row-check";
        cb.value = String(lead.lead_id);
        cb.setAttribute("aria-label", "Select " + (lead.lead_code || ("lead " + lead.lead_id)));
        cb.disabled = hasBp;
        if (hasBp) cb.title = "Profile saved — delete from 02 · Entry Register first";
        cb.addEventListener("click", e => e.stopPropagation());
        cb.addEventListener("change", updateBpSelectionUI);
        cbTd.appendChild(cb);
        tr.appendChild(cbTd);

        // Status pill
        const stTd = mk("td");
        if (hasBp) {
          const badge = mk("span", "obp-done-badge");
          badge.innerHTML = `${SVG_LOCK}<span>PROFILE DONE</span>`;
          stTd.appendChild(badge);
        } else {
          stTd.appendChild(mk("span", "ldm-v2-open-badge", "OPEN"));
        }
        tr.appendChild(stTd);

        tr.appendChild(mk("td", "ldm-bp-upload-cell", upCode));
        tr.appendChild(mk("td", "ldm-bp-leadid-cell", lead.lead_code || "—"));
        tr.appendChild(mk("td", "ldm-bp-source-cell", lead.lead_source || "—"));
        tr.appendChild(mk("td", "ldm-bp-company-cell", lead.company_name || "—"));
        tr.appendChild(mk("td", "ldm-bp-person-cell", lead.contact_person_name || "—"));
        tr.appendChild(mk("td", "ldm-bp-phone-cell", lead.contact_number || "—"));
        tr.appendChild(mk("td", "ldm-bp-address-cell", lead.address || "—"));
        const outcomeLabel = lead.business_classification || (lead.call_outcome === "Contact Successful" ? "Received" : lead.call_outcome === "Invalid Number" ? "Invalid" : lead.call_outcome) || "—";
        tr.appendChild(mk("td", "ldm-bp-outcome-cell", outcomeLabel));

        const action = mk("td", "ldm-bp-col-actions");
        const actWrap = mk("div", "ldm-bp-row-actions");
        const button = mk("button", hasBp ? "obp-open-edit-btn" : "ldm-v2-primary ldm-bp-open-btn", hasBp ? "Edit Profile" : "Open Profile");
        button.type = "button";
        button.dataset.openProfile = String(lead.lead_id);
        button.addEventListener("click", e => {
          e.preventDefault();
          e.stopPropagation();
          select(lead, "open");
        });
        const delBtn = mk("button", "ldm-bp-del-btn");
        delBtn.type = "button";
        delBtn.innerHTML = SVG_TRASH;
        delBtn.disabled = hasBp;
        delBtn.title = hasBp ? "Delete Entry from 02 · Entry Register first" : ("Delete / Archive " + (lead.lead_code || "lead"));
        delBtn.addEventListener("click", async e => {
          e.preventDefault();
          e.stopPropagation();
          if (hasBp) return;
          if (!window.confirm("Remove " + (lead.lead_code || "this lead") + " (" + (lead.company_name || "") + ")? Unreferenced leads will be deleted; leads with linked history will be safely archived.")) return;
          delBtn.disabled = true;
          try {
            const res = await api("/api/leads/" + encodeURIComponent(lead.lead_id) + "/delete", { confirm: true });
            message(res?.message || "Lead removed.", "is-success");
            await load();
          } catch (err) {
            message(err.message || "Unable to remove lead.", "is-error");
            delBtn.disabled = false;
          }
        });
        actWrap.append(button, delBtn);
        action.appendChild(actWrap);
        tr.appendChild(action);

        tr.addEventListener("click", () => select(lead, "open"));
        list.appendChild(tr);
      });
      filterOpenLeads();
    } catch (e) {
      list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Could not load Open leads.</td></tr>';
      message(e.message || "Could not load Open leads.", "is-error");
    }
  }

  async function loadRegister() {
    regList.innerHTML = '<tr><td colspan="12" class="ldm-v2-empty">Loading Entry Register...</td></tr>';
    try {
      const r = await api("/api/leads/business-profiles/register");
      registerEntries = Array.isArray(r?.entries) ? r.entries : [];
      const sum = r?.summary || {};
      if ($("obpRegStatTotal")) $("obpRegStatTotal").textContent = String(sum.total_profiles ?? registerEntries.length);
      if ($("obpRegStatHigh")) $("obpRegStatHigh").textContent = String(sum.with_next_date ?? registerEntries.filter(x => Boolean(x.next_date)).length);
      if ($("obpRegStatRoutes")) $("obpRegStatRoutes").textContent = String(sum.total_routes ?? 0);
      if ($("obpRegStatPending")) $("obpRegStatPending").textContent = String(sum.pending_open_leads ?? 0);
      if ($("obpTabRegisterCount")) $("obpTabRegisterCount").textContent = String(sum.total_profiles ?? registerEntries.length);
      if ($("obpTabOpenCount") && sum.pending_open_leads !== undefined) $("obpTabOpenCount").textContent = String(sum.pending_open_leads);

      populateBatchSelect($("obpRegBatchFilter"), registerEntries);
      regList.replaceChildren();
      if (!registerEntries.length) {
        regList.innerHTML = '<tr><td colspan="12" class="ldm-v2-empty">No saved Customer Foundations yet. Open a lead from <strong>01 · Open Leads</strong> and save its profile.</td></tr>';
        filterRegister();
        return;
      }

      registerEntries.forEach(entry => {
        const upCode = String(entry.upload_code || "MANUAL").trim() || "MANUAL";
        const pd = (entry.profile_data && typeof entry.profile_data === "object") ? entry.profile_data : {};
        const originLoc = String(entry.origin_location || pd["17"] || "");
        const destLoc = String(entry.destination_location || pd["18"] || "");
        const laneText = (originLoc && destLoc)
          ? (originLoc.split(",")[0] + " → " + destLoc.split(",")[0])
          : (originLoc.split(",")[0] || destLoc.split(",")[0] || "—");
        const routeBadge = entry.route_count > 0 ? (" (+" + entry.route_count + ")") : "";
        const natureOfBiz = String(entry.nature_of_business || pd["2"] || "");
        const natureOfGoods = String(entry.nature_of_goods || pd["5"] || "");
        const movement = String(entry.goods_movement_type || pd["7"] || "");
        const vehicleType = String(entry.vehicle_type || pd["12"] || "");
        const trips = String(entry.expected_monthly_trips || pd["9"] || "").trim();
        const qty = String(entry.expected_monthly_quantity || pd["10"] || "").trim();
        const nextDate = String(entry.next_date || pd["37"] || "").trim();

        const biddingFlag = String(entry.bidding_tendering || pd["44"] || "").trim();
        const biddingMode = String(entry.bidding_online || pd["45"] || "").trim();
        const biddingLink = normalizeSafeUrl(entry.bidding_portal_link || pd["46"] || "");
        const dgFlag = String(entry.dangerous_goods || pd["47"] || "").trim();
        const dgClass = Array.isArray(pd["48"]) ? pd["48"].join(", ") : String(entry.dangerous_goods_class || pd["48"] || "");

        const tr = mk("tr", "obp-reg-row");
        tr.dataset.id = String(entry.lead_id);
        tr.dataset.upload = upCode;
        tr.dataset.search = ["bp-" + entry.business_profile_id, upCode, entry.lead_code, entry.company_name, entry.contact_person_name, entry.contact_number, entry.industry, natureOfBiz, natureOfGoods, movement, vehicleType, laneText, biddingFlag === "Yes" ? ("bidding tender " + biddingMode) : "", dgFlag === "Yes" ? ("dangerous goods dg hazmat " + dgClass) : ""].join(" ").toLowerCase();

        tr.appendChild(mk("td", "obp-bpid-cell", "BP-" + entry.business_profile_id));
        tr.appendChild(mk("td", "ldm-bp-upload-cell", upCode));
        tr.appendChild(mk("td", "ldm-bp-leadid-cell", entry.lead_code || "—"));
        tr.appendChild(mk("td", "ldm-bp-company-cell", entry.company_name || "—"));

        const cTd = mk("td", "obp-contact-cell");
        cTd.appendChild(mk("div", "obp-contact-name", entry.contact_person_name || "—"));
        cTd.appendChild(mk("small", "obp-contact-phone", entry.contact_number || ""));
        tr.appendChild(cTd);

        const indTd = mk("td");
        indTd.appendChild(mk("div", "obp-mode-main", entry.industry || "—"));
        if (natureOfBiz) indTd.appendChild(mk("small", "obp-mode-sub", natureOfBiz));
        if (biddingFlag === "Yes") {
          const bWrap = mk("div", "obp-reg-flags");
          if (isSafeHttpUrl(biddingLink)) {
            const bLink = mk("a", "obp-tag-bid", "BIDDING · LINK ↗");
            bLink.href = biddingLink;
            bLink.target = "_blank";
            bLink.rel = "noopener noreferrer";
            bLink.addEventListener("click", e => e.stopPropagation());
            bWrap.appendChild(bLink);
          } else {
            bWrap.appendChild(mk("span", "obp-tag-bid", "BIDDING" + (biddingMode ? (" · " + biddingMode.replace(" (Online & Offline)", "")) : "")));
          }
          indTd.appendChild(bWrap);
        }
        tr.appendChild(indTd);

        const gTd = mk("td");
        gTd.appendChild(mk("div", "obp-mode-main", natureOfGoods || "—"));
        if (movement) gTd.appendChild(mk("small", "obp-mode-sub", movement));
        if (dgFlag === "Yes") {
          const dgWrap = mk("div", "obp-reg-flags");
          const dgTag = mk("span", "obp-tag-dg", "DG / HAZMAT");
          if (dgClass) dgTag.title = dgClass;
          dgWrap.appendChild(dgTag);
          gTd.appendChild(dgWrap);
        }
        tr.appendChild(gTd);

        const lTd = mk("td", "obp-lane-cell");
        lTd.appendChild(mk("div", "obp-mode-main", laneText + routeBadge));
        if (vehicleType) lTd.appendChild(mk("small", "obp-mode-sub", vehicleType));
        tr.appendChild(lTd);

        const tqTd = mk("td", "obp-val-cell");
        tqTd.appendChild(mk("div", "obp-mode-main", trips ? (trips + " trips/mo") : "—"));
        if (qty) tqTd.appendChild(mk("small", "obp-mode-sub", qty));
        tr.appendChild(tqTd);

        const ndTd = mk("td");
        ndTd.appendChild(mk("span", "obp-ass-badge " + (nextDate ? "is-high" : ""), nextDate ? fmtDate(nextDate) : "Not set"));
        tr.appendChild(ndTd);

        const uTd = mk("td", "obp-upd-cell");
        uTd.appendChild(mk("div", null, fmtDate(entry.bp_updated_at)));
        uTd.appendChild(mk("small", null, entry.modified_by || ""));
        tr.appendChild(uTd);

        const action = mk("td", "ldm-bp-col-actions");
        const actWrap = mk("div", "ldm-bp-row-actions");
        const editBtn = mk("button", "obp-open-edit-btn");
        editBtn.type = "button";
        editBtn.innerHTML = `${SVG_EDIT}<span>Edit</span>`;
        editBtn.addEventListener("click", e => {
          e.preventDefault();
          e.stopPropagation();
          select(entry, "register");
        });
        const delBtn = mk("button", "ldm-bp-del-btn obp-del-entry-btn");
        delBtn.type = "button";
        delBtn.innerHTML = SVG_TRASH;
        delBtn.title = "Delete Customer Foundation BP-" + entry.business_profile_id + " (Lead returns to Pending Open Leads)";
        delBtn.addEventListener("click", async e => {
          e.preventDefault();
          e.stopPropagation();
          if (!window.confirm("Delete Customer Foundation BP-" + entry.business_profile_id + " for " + (entry.company_name || entry.lead_code) + "?\n\nThe lead itself will be preserved and returned to Pending Open Leads.")) return;
          delBtn.disabled = true;
          try {
            const res = await api("/api/leads/" + encodeURIComponent(entry.lead_id) + "/business-profile", undefined, "DELETE");
            message(res?.message || "Customer Foundation deleted. Lead returned to Pending Open Leads.", "is-success");
            await Promise.all([load(), loadRegister()]);
          } catch (err) {
            message(err?.message || "Unable to delete Customer Foundation entry.", "is-error");
            delBtn.disabled = false;
          }
        });
        actWrap.append(editBtn, delBtn);
        action.appendChild(actWrap);
        tr.appendChild(action);

        tr.addEventListener("click", () => select(entry, "register"));
        regList.appendChild(tr);
      });
      filterRegister();
    } catch (e) {
      regList.innerHTML = '<tr><td colspan="12" class="ldm-v2-empty">Could not load Entry Register.</td></tr>';
      message(e?.message || "Could not load Entry Register.", "is-error");
    }
  }

  async function select(lead, originTab = activeMainView) {
    if (!lead || !lead.lead_id) return;
    const requestedLeadId = String(lead.lead_id);
    if (activeProfileFetch && activeProfileFetchLeadId === requestedLeadId) return activeProfileFetch;
    const seq = ++activeSelectSeq;
    workspaceOrigin = originTab === "register" ? "register" : "open";
    selected = lead;

    // Open Option 3 Workspace immediately so button never fails silently
    openViewEl.hidden = true;
    regViewEl.hidden = true;
    mainTabsBar.hidden = true;
    wrap.hidden = false;
    switchWorkspaceMode("profile"); // Customer Foundation Form active by default

    $("ldmV2BusinessSelectedTitle").textContent = (lead.lead_code || "LEAD") + " · " + (lead.company_name || "");
    const modePill = $("ldmV2BusinessRecordMeta");
    modePill.textContent = lead.business_profile_id ? ("EDITING · BP-" + lead.business_profile_id) : "NEW PROFILE";
    modePill.classList.toggle("is-editing", Boolean(lead.business_profile_id));

    updateContextStrip(lead);

    // Populate Lead Info Verification fields (Lead ID, Status, Contact Number strictly locked)
    $("ldmV2EditLeadCode").value = lead.lead_code || "";
    $("ldmV2EditLeadStatus").value = lead.lead_stage || "OPEN";
    $("ldmV2EditContactNumber").value = lead.contact_number || "";
    $("ldmV2EditLeadSource").value = lead.lead_source || "";
    $("ldmV2EditCompanyName").value = lead.company_name || "";
    $("ldmV2EditContactPerson").value = lead.contact_person_name || "";
    $("ldmV2EditAddress").value = lead.address || "";

    const blankProfile = { lead_id: lead.lead_id, lead_code: lead.lead_code, profile_data: lead.profile_data || {} };
    profile = blankProfile;
    routes = Array.isArray(lead.route_records) ? lead.route_records.map(x => ({
      origin_location: x.origin_location || "",
      destination_location: x.destination_location || "",
      route_remarks: x.route_remarks || ""
    })) : [];
    auditHistory = [];
    leadAuditHistory = [];
    activeFormTab = "BASICS";
    renderProfile(profile);
    if (firstFieldFocusFn) setTimeout(() => { try { firstFieldFocusFn(); } catch {} }, 40);

    let profileFetch = null;
    try {
      profileFetch = api("/api/leads/" + encodeURIComponent(lead.lead_id) + "/business-profile");
      activeProfileFetch = profileFetch;
      activeProfileFetchLeadId = requestedLeadId;
      const r = await profileFetch;
      if (seq !== activeSelectSeq) return;
      profile = (r && r.lead && typeof r.lead === "object") ? r.lead : blankProfile;
      auditHistory = Array.isArray(r?.auditHistory) ? r.auditHistory : [];
      leadAuditHistory = Array.isArray(r?.leadAuditHistory) ? r.leadAuditHistory : [];
      routes = (Array.isArray(r?.routes) ? r.routes : []).map(x => ({
        origin_location: x.origin_location || "",
        destination_location: x.destination_location || "",
        route_remarks: x.route_remarks || ""
      }));
      if (profile.lead_stage) $("ldmV2EditLeadStatus").value = profile.lead_stage;
      modePill.textContent = profile.business_profile_id ? ("EDITING · BP-" + profile.business_profile_id) : "NEW PROFILE";
      modePill.classList.toggle("is-editing", Boolean(profile.business_profile_id));
      renderProfile(profile);
      message(profile.business_profile_id ? "" : "New Customer Foundation record. This lead has no saved foundation profile yet; complete the sections and save when ready.", "");
    } catch (e) {
      if (seq !== activeSelectSeq) return;
      modePill.textContent = "NEW PROFILE";
      modePill.classList.remove("is-editing");
      const detail = e?.message || "Could not fetch existing Customer Foundation.";
      message(detail + " The form remains available; verify the active company and retry.", "is-warning");
    } finally {
      if (activeProfileFetch === profileFetch) {
        activeProfileFetch = null;
        activeProfileFetchLeadId = "";
      }
    }
  }

  function closeWorkspace() {
    closeAllDropdowns();
    wrap.hidden = true;
    mainTabsBar.hidden = false;
    selected = null;
    profile = null;
    switchMainView(workspaceOrigin);
  }

  function headerData() {
    const val = (id, fallback) => String($(id)?.value ?? fallback ?? "").trim();
    return {
      lead_source: val("ldmV2EditLeadSource", selected?.lead_source),
      company_name: val("ldmV2EditCompanyName", selected?.company_name),
      contact_person_name: val("ldmV2EditContactPerson", selected?.contact_person_name),
      contact_number: String(selected?.contact_number || $("ldmV2EditContactNumber")?.value || "").trim(),
      address: val("ldmV2EditAddress", selected?.address)
    };
  }

  function profileData() {
    const data = {};
    fieldGetters.forEach((ctrl, fieldNo) => {
      const val = ctrl.getValue();
      data[fieldNo] = val;
      const other = ctrl.getOther ? ctrl.getOther() : "";
      if (other || isOtherValue(val) || (Array.isArray(val) && val.some(isOtherValue))) {
        data[fieldNo + "_other"] = other;
      }
    });
    // Keep conditional fields consistent when parent answers are changed to No
    if (String(data[44] || "").trim().toLowerCase() !== "yes") {
      data[45] = "";
      data[46] = "";
    } else {
      const onlineMode = String(data[45] || "").trim().toLowerCase();
      if (!onlineMode.includes("online") && !onlineMode.includes("both")) {
        data[46] = "";
      }
    }
    if (String(data[47] || "").trim().toLowerCase() !== "yes") {
      data[48] = [];
      data[49] = "";
      delete data["48_other"];
    }
    return data;
  }

  async function save() {
    if (!selected) return;
    const h = headerData();
    if (!h.company_name) throw new Error("Company Name is required (check Lead Info Verification tab).");
    const r = await api("/api/leads/" + encodeURIComponent(selected.lead_id) + "/business-profile", {
      ...h,
      profile_data: profileData(),
      route_records: routes
    });
    selected = { ...selected, ...(r.lead || {}), has_business_profile: true, business_profile_id: r.profile?.business_profile_id || selected.business_profile_id };
    profile = r.profile || { lead_id: selected.lead_id, lead_code: selected.lead_code, profile_data: profileData() };
    routes = Array.isArray(r.routes) ? r.routes : routes;
    auditHistory = Array.isArray(r.auditHistory) ? r.auditHistory : auditHistory;
    leadAuditHistory = Array.isArray(r.leadAuditHistory) ? r.leadAuditHistory : leadAuditHistory;
    updateContextStrip(selected);
    $("ldmV2BusinessSelectedTitle").textContent = (selected.lead_code || "") + " · " + (selected.company_name || "");
    const modePill = $("ldmV2BusinessRecordMeta");
    modePill.textContent = profile.business_profile_id ? ("EDITING · BP-" + profile.business_profile_id) : "SAVED";
    modePill.classList.add("is-editing");
    message("Customer Foundation saved to the Master register (BP-" + (profile.business_profile_id || "") + ") and linked to its CRM lead.", "is-success");
    renderProfile(profile);
    await Promise.all([load(), loadRegister()]);
  }

  // Event bindings
  host.querySelectorAll("[data-obp-view]").forEach(btn => {
    btn.addEventListener("click", () => switchMainView(btn.dataset.obpView));
  });

  host.querySelectorAll("[data-open-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      openFilterMode = btn.dataset.openFilter === "all" ? "all" : "pending";
      host.querySelectorAll("[data-open-filter]").forEach(b => b.classList.toggle("is-active", b === btn));
      filterOpenLeads();
    });
  });

  host.querySelectorAll("[data-ws-mode]").forEach(btn => {
    btn.addEventListener("click", () => switchWorkspaceMode(btn.dataset.wsMode));
  });

  $("ldmV2SaveBusinessProfile").addEventListener("click", async () => {
    const b = $("ldmV2SaveBusinessProfile");
    b.disabled = true;
    try {
      await save();
    } catch (e) {
      message(e.message || "Customer Foundation was not saved.", "is-error");
    } finally {
      b.disabled = false;
    }
  });

  $("obpWsCancelBtn").addEventListener("click", () => {
    if (!profile) { closeWorkspace(); return; }
    if (window.confirm("Discard unsaved changes and go back to register?")) {
      closeWorkspace();
    }
  });

  $("ldmV2BackToOpenLeads").addEventListener("click", closeWorkspace);

  $("ldmV2SaveLeadHeaderProfile").addEventListener("click", async () => {
    if (!selected) return;
    const b = $("ldmV2SaveLeadHeaderProfile");
    b.disabled = true;
    try {
      const r = await api("/api/leads/" + encodeURIComponent(selected.lead_id) + "/business-profile", { ...headerData(), lead_only: true });
      selected = { ...selected, ...(r.lead || {}) };
      updateContextStrip(selected);
      $("ldmV2BusinessSelectedTitle").textContent = (selected.lead_code || "") + " · " + (selected.company_name || "");
      message("Lead details corrected and saved. Customer Foundation remains unchanged.", "is-success");
      await load();
    } catch (e) {
      message(e.message || "Lead details were not saved.", "is-error");
    } finally {
      b.disabled = false;
    }
  });

  $("ldmBpSelectAll").addEventListener("change", () => {
    const checked = $("ldmBpSelectAll").checked;
    list.querySelectorAll(".ldm-v2-business-lead-row:not([hidden]) .ldm-bp-row-check:not(:disabled)").forEach(cb => {
      cb.checked = checked;
    });
    updateBpSelectionUI();
  });

  $("ldmBpDeleteSelected").addEventListener("click", async () => {
    const ids = Array.from(list.querySelectorAll(".ldm-bp-row-check:checked:not(:disabled)")).map(x => Number(x.value)).filter(n => Number.isSafeInteger(n) && n > 0);
    if (!ids.length) return;
    if (!window.confirm("Remove " + ids.length + " selected Open lead(s)? Unreferenced leads will be deleted; leads with linked history will be safely archived.")) return;
    const btn = $("ldmBpDeleteSelected");
    btn.disabled = true;
    btn.textContent = "Deleting...";
    try {
      const res = await api("/api/leads/bulk-delete", { lead_ids: ids });
      message(res?.message || ((res?.total_processed || ids.length) + " selected lead(s) removed."), "is-success");
      await load();
    } catch (e) {
      message(e.message || "Bulk delete failed.", "is-error");
      await load();
    } finally {
      updateBpSelectionUI();
    }
  });

  $("ldmBpExportBtn").addEventListener("click", () => downloadExcel("open", $("ldmBpBatchFilter"), $("ldmBpExportBtn"), "RAJA_ERP_Open_Leads.xlsx", "Open Leads"));
  $("obpRegExportBtn").addEventListener("click", () => downloadExcel("bp_register", $("obpRegBatchFilter"), $("obpRegExportBtn"), "RAJA_ERP_BP_Entry_Register.xlsx", "Entry Register"));

  $("ldmBpBatchFilter").addEventListener("change", filterOpenLeads);
  $("ldmV2BusinessSearch").addEventListener("input", filterOpenLeads);
  $("ldmV2BusinessSearch").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    filterOpenLeads();
    const firstMatch = list.querySelector(".ldm-v2-business-lead-row:not([hidden])");
    if (firstMatch) {
      const lead = leads.find(item => String(item.lead_id) === firstMatch.dataset.id);
      if (lead) select(lead, "open");
    }
  });

  $("obpRegBatchFilter").addEventListener("change", filterRegister);
  $("obpRegSearch").addEventListener("input", filterRegister);

  // Keyboard shortcuts: Ctrl+S / Cmd+S saves; Alt+ArrowLeft/Right switches form tabs
  wrap.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      const saveBtn = $("ldmV2SaveBusinessProfile");
      if (saveBtn && !saveBtn.hidden && !saveBtn.disabled) saveBtn.click();
      return;
    }
    if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !$("obpProfileFormPane").hidden) {
      e.preventDefault();
      const idx = sections.findIndex(s => s.key === activeFormTab);
      if (idx < 0) return;
      const nextIdx = e.key === "ArrowRight"
        ? (idx + 1) % sections.length
        : (idx - 1 + sections.length) % sections.length;
      switchFormTabFn(sections[nextIdx].key, false);
    }
  });

  $("ldmV2RefreshBusiness").addEventListener("click", load);
  $("obpRegRefreshBtn").addEventListener("click", loadRegister);

  // ---------- DIRECT NEW LEAD ENTRY MODAL ----------
  const newLeadModal = $("obpNewLeadModal");
  const newLeadErr = $("obpNewLeadError");
  let newLeadSourceVal = "";
  let newLeadSourceWidget = null;

  function showNewLeadError(msg) {
    if (!newLeadErr) return;
    newLeadErr.textContent = msg || "";
    newLeadErr.hidden = !msg;
  }

  async function initNewLeadSourceDropdown() {
    const slot = $("obpNlSourceSlot");
    if (!slot) return;
    let sourceOpts = [];
    try {
      const r = await api("/api/lead-sources?status=Active");
      const list = Array.isArray(r?.sources) ? r.sources : (Array.isArray(r?.leadSources) ? r.leadSources : []);
      sourceOpts = list.map(s => ({
        value: String(s.source_id),
        label: String(s.source_name || s.source_code || ""),
        meta: s.source_code || ""
      }));
    } catch {
      sourceOpts = [];
    }
    if (window.AppSelect && typeof window.AppSelect.create === "function") {
      if (!newLeadSourceWidget) {
        newLeadSourceWidget = window.AppSelect.create({
          id: "obpNlSource",
          name: "source_id",
          labelId: "obpNlSource-lbl",
          options: sourceOpts,
          value: newLeadSourceVal,
          placeholder: "Search source (Direct Call, Walk-in...)",
          searchPlaceholder: "Search lead source...",
          searchable: true,
          clearable: true,
          emptyText: "No active lead sources found",
          onChange: (val) => { newLeadSourceVal = val || ""; }
        });
        slot.replaceChildren(newLeadSourceWidget.el);
      } else {
        newLeadSourceWidget.setOptions(sourceOpts);
        newLeadSourceWidget.setValue(newLeadSourceVal);
      }
    } else if (!slot.querySelector("select")) {
      const selEl = document.createElement("select");
      selEl.id = "obpNlSource";
      selEl.name = "source_id";
      selEl.className = "obp-input";
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "Select Source (Optional)";
      selEl.appendChild(blank);
      sourceOpts.forEach(o => {
        const opt = document.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        selEl.appendChild(opt);
      });
      selEl.addEventListener("change", () => { newLeadSourceVal = selEl.value || ""; });
      slot.replaceChildren(selEl);
    }
  }

  function closeNewLeadModal() {
    if (newLeadModal) newLeadModal.hidden = true;
    showNewLeadError("");
  }

  async function openNewLeadModal() {
    showNewLeadError("");
    newLeadSourceVal = "";
    if ($("obpNlCompany")) $("obpNlCompany").value = "";
    if ($("obpNlPerson")) $("obpNlPerson").value = "";
    if ($("obpNlPhone")) $("obpNlPhone").value = "";
    if ($("obpNlAddress")) $("obpNlAddress").value = "";
    if ($("obpNlInfo")) $("obpNlInfo").value = "";
    if (newLeadModal) newLeadModal.hidden = false;
    await initNewLeadSourceDropdown();
    ensureFieldAccessibility(host);
    try { $("obpNlCompany")?.focus(); } catch {}
  }

  async function submitNewLead(openAfterSave) {
    showNewLeadError("");
    const company_name = ($("obpNlCompany")?.value || "").trim();
    const contact_person_name = ($("obpNlPerson")?.value || "").trim();
    const contact_number = ($("obpNlPhone")?.value || "").trim();
    const address = ($("obpNlAddress")?.value || "").trim();
    const additional_info = ($("obpNlInfo")?.value || "").trim();
    if (!company_name || !contact_person_name || !contact_number) {
      showNewLeadError("Company Name, Contact Person, and Contact Number are required.");
      return;
    }
    const saveOnlyBtn = $("obpNewLeadSaveOnly");
    const saveOpenBtn = $("obpNewLeadSaveOpen");
    if (saveOnlyBtn) saveOnlyBtn.disabled = true;
    if (saveOpenBtn) saveOpenBtn.disabled = true;
    try {
      const payload = {
        company_name,
        contact_person_name,
        contact_number,
        address,
        additional_info,
        source_id: newLeadSourceVal || null,
        open_directly: true
      };
      const res = await api("/api/leads/save", payload);
      const created = res?.lead;
      if (!created) throw new Error(res?.message || "Lead ID could not be generated.");
      if (!created.lead_stage) created.lead_stage = "OPEN";
      if (!created.lead_source && created.source_name) created.lead_source = created.source_name;
      closeNewLeadModal();
      message(`Lead ${created.lead_code || ("LD-" + created.lead_id)} generated directly in Open Leads.`, "is-success");
      await load();
      if (openAfterSave) {
        const fresh = leads.find(x => String(x.lead_id) === String(created.lead_id)) || created;
        select(fresh, "open");
      }
    } catch (e) {
      showNewLeadError(e?.message || "Could not create lead. Check for duplicate mobile/company.");
    } finally {
      if (saveOnlyBtn) saveOnlyBtn.disabled = false;
      if (saveOpenBtn) saveOpenBtn.disabled = false;
    }
  }

  $("obpNewLeadBtn")?.addEventListener("click", openNewLeadModal);
  $("obpNewLeadClose")?.addEventListener("click", closeNewLeadModal);
  $("obpNewLeadCancel")?.addEventListener("click", closeNewLeadModal);
  $("obpNewLeadSaveOnly")?.addEventListener("click", () => submitNewLead(false));
  $("obpNewLeadSaveOpen")?.addEventListener("click", () => submitNewLead(true));
  newLeadModal?.addEventListener("click", (e) => {
    if (e.target === newLeadModal) closeNewLeadModal();
  });

  // Initial load
  load();
};