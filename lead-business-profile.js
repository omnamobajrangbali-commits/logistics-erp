"use strict";
window.erpLeadBusinessProfile = function ({ host, api, message: rawMessage }) {
  // Shared Floating Toast (always visible regardless of scroll position)
  if (!window.erpToast) {
    window.erpToast = function (text, kind = "info", titleOverride = "") {
      if (!text) return;
      let stack = document.getElementById("erpToastStack");
      if (!stack) {
        stack = document.createElement("div");
        stack.id = "erpToastStack";
        stack.className = "erp-toast-stack";
        stack.setAttribute("aria-live", "polite");
        document.body.appendChild(stack);
      }
      const norm = String(kind || "").toLowerCase();
      const cls = norm.includes("err") ? "is-error"
        : norm.includes("suc") ? "is-success"
        : norm.includes("warn") ? "is-warning" : "is-info";
      const icon = cls === "is-success" ? "✓" : cls === "is-error" ? "✕" : cls === "is-warning" ? "!" : "i";
      const title = titleOverride || (
        cls === "is-success" ? "Saved Successfully"
        : cls === "is-error" ? "Action Required"
        : cls === "is-warning" ? "Please Check" : "Notice"
      );
      const card = document.createElement("div");
      card.className = "erp-toast " + cls;
      card.setAttribute("role", cls === "is-error" ? "alert" : "status");
      const icEl = document.createElement("span"); icEl.className = "erp-toast-icon"; icEl.textContent = icon;
      const mid = document.createElement("div");
      const tEl = document.createElement("div"); tEl.className = "erp-toast-title"; tEl.textContent = title;
      const bEl = document.createElement("div"); bEl.className = "erp-toast-body"; bEl.textContent = text;
      mid.append(tEl, bEl);
      const xBtn = document.createElement("button"); xBtn.type = "button"; xBtn.className = "erp-toast-close"; xBtn.setAttribute("aria-label", "Dismiss notification"); xBtn.textContent = "×";
      xBtn.addEventListener("click", () => card.remove());
      card.append(icEl, mid, xBtn);
      stack.appendChild(card);
      const ttl = cls === "is-error" ? 9000 : cls === "is-warning" ? 7000 : 5000;
      setTimeout(() => { card.remove(); }, ttl);
    };
  }

  let msgAutoClearTimer = null;
  function message(text, kind = "", opts = {}) {
    clearTimeout(msgAutoClearTimer);
    if (typeof rawMessage === "function") rawMessage(text, kind);
    const banner = host.querySelector("#ldmV2Message");
    if (banner) {
      banner.hidden = !text;
      banner.className = "ldm-v2-message" + (kind ? " " + kind : "");
    }
    const chip = host.querySelector("#obpFooterFeedback");
    if (chip) {
      if (!text) {
        chip.hidden = true;
        chip.textContent = "";
      } else {
        chip.hidden = false;
        chip.className = "obp-footer-feedback" + (kind ? " " + kind : "");
        chip.textContent = text.length > 72 ? text.slice(0, 70) + "…" : text;
      }
    }
    if (text && !opts.silentToast && (kind === "is-success" || kind === "is-error" || kind === "is-warning")) {
      window.erpToast(text, kind, opts.title || "");
    }
    if (text && kind === "is-success") {
      msgAutoClearTimer = setTimeout(() => {
        if (banner && banner.textContent === text) {
          banner.textContent = "";
          banner.hidden = true;
        }
        if (chip && chip.classList.contains("is-success")) {
          chip.hidden = true;
          chip.textContent = "";
        }
      }, 6500);
    }
  }

  const M = window.ERP_MASTER_OPTIONS || {};
  const ICONS = window.ERP_ICONS || {};
  const OTHER_LABEL = "Other";
  const isOtherValue = v => v === "Other" || v === "Other (Specify)";
  const FALLBACK_LOCATIONS = Array.isArray(M.fallbackLocations) ? M.fallbackLocations : [];
  const STANDARD_DESIGNATIONS = Array.isArray(M.designations) ? M.designations : [
    "Owner", "Proprietor", "Managing Director", "Director", "Partner",
    "CEO / Founder", "Vice President", "General Manager",
    "Operations Manager", "Logistics Manager", "Supply Chain Manager",
    "Dispatch Manager", "Transport Manager", "Fleet Manager",
    "Purchase Manager", "Procurement Head", "Plant Head",
    "Warehouse Manager", "Branch Manager", "Accounts Manager",
    "Finance Manager", "Sales Manager", "Business Development Manager",
    "Commercial Manager", "Logistics Executive", "Dispatch Executive",
    "Admin Executive", "Coordinator", "Supervisor", "Executive",
    "Authorized Representative", "Other"
  ];
  const DESIGNATION_FIELD_NO = 50;
  const LEGACY_MAP = M.legacyMap || {};
  const customDropdownOptions = new Map();
  let fleetVehicleOptions = [];
  let leadSourceCatalog = [];

  async function loadLeadSources() {
    try {
      const r = await api("/api/lead-sources");
      const list = Array.isArray(r?.sources) ? r.sources : (Array.isArray(r?.leadSources) ? r.leadSources : []);
      leadSourceCatalog = list.map(s => ({
        source_id: String(s.source_id),
        source_code: String(s.source_code || ""),
        source_name: String(s.source_name || s.source_code || ""),
        status: String(s.status || "Active")
      }));
    } catch (err) {
      console.warn("Lead sources could not be loaded:", err);
      leadSourceCatalog = [];
    }
  }

  function buildLeadSourceOptions(currentSourceId, currentSourceName) {
    const out = [];
    const seen = new Set();
    leadSourceCatalog.forEach(s => {
      const isCurrent = currentSourceId && String(s.source_id) === String(currentSourceId);
      if (s.status !== "Active" && !isCurrent) return;
      seen.add(s.source_id);
      out.push({
        value: s.source_id,
        label: s.status === "Active" ? s.source_name : `${s.source_name} (Inactive)`,
        meta: s.source_code || ""
      });
    });
    if (currentSourceId && !seen.has(String(currentSourceId)) && currentSourceName) {
      out.push({ value: String(currentSourceId), label: currentSourceName, meta: "Linked" });
    }
    return out;
  }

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
    // Never leave <label for="..."> pointing to a missing element or hidden AppSelect search input
    root.querySelectorAll("label[for]").forEach(label => {
      const targetId = label.getAttribute("for");
      const target = targetId
        ? Array.from(root.querySelectorAll("[id]")).find(node => node.id === targetId)
        : null;
      const isHiddenPopoverInput = Boolean(target?.closest?.(".app-select-popover"));
      const targetIsLabelable = target && !isHiddenPopoverInput &&
        /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) &&
        !(target.tagName === "INPUT" && target.type === "hidden");
      if (targetIsLabelable) return;
      label.removeAttribute("for");
    });
    root.querySelectorAll("input, textarea, select").forEach(control => {
      if (!control.id) control.id = "obp-a11y-" + (++accessibilityIdSeq);
      if (!control.name) control.name = control.id.replace(/[^a-zA-Z0-9_]/g, "_");
      if (!control.hasAttribute("autocomplete")) control.setAttribute("autocomplete", "off");
    });
  }

  const SVG_SAVE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
  const SVG_EDIT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const SVG_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  const SVG_LOCK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  const SVG_PLUS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  const SVG_PREV_TAB = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
  const SVG_NEXT_TAB = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
  const SVG_EXT_LINK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
  const SVG_REFRESH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';

  host.innerHTML = `
    <section class="ldm-v2-business-view obp-root obp-master-shell" id="ldmV2BusinessStandalone">
      <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>

      <!-- TOP MASTER TABS: 01 Customer Entry Form (DEFAULT) | 02 Customer Register -->
      <div id="obpMainTabsBar" class="obp-main-tabs-bar">
        <div class="obp-main-tabs" role="tablist" aria-label="Customer Business Foundation Views">
          <button type="button" class="obp-main-tab is-active" data-obp-view="entry" role="tab" aria-selected="true" aria-controls="obpMasterEntryView">
            <span>01 · Customer Entry Form</span>
            <strong class="obp-tab-count" id="obpTabEntryBadge">MASTER</strong>
          </button>
          <button type="button" class="obp-main-tab" data-obp-view="register" role="tab" aria-selected="false" aria-controls="obpMasterRegisterView">
            <span>02 · Customer Register</span>
            <strong class="obp-tab-count is-done" id="obpTabRegisterCount">0</strong>
            <strong class="obp-tab-count is-pending-chip" id="obpTabOpenCount" title="Pending Open Leads">0</strong>
          </button>
        </div>
        <div class="obp-top-quick-stats">
          <span class="obp-mini-stat"><b>SAVED:</b> <strong id="obpMiniSavedCount">0</strong></span>
          <span class="obp-mini-stat is-amber"><b>PENDING LEADS:</b> <strong id="obpMiniPendingCount">0</strong></span>
        </div>
      </div>

      <!-- =========================================================
           VIEW 01: MASTER ENTRY FORM (DEFAULT SCREEN)
           ========================================================= -->
      <div id="obpMasterEntryView" class="obp-entry-view">
        <!-- Master Form Header -->
        <div class="obp-master-entry-head">
          <div class="obp-master-entry-title">
            <span class="ldm-v2-step">MASTER · CENTRALIZED MASTER DATA · OBP-01</span>
            <div class="obp-master-title-row">
              <h3 id="ldmV2BusinessSelectedTitle">Customer Business Foundation</h3>
              <span id="ldmV2BusinessRecordMeta" class="obp-ws-mode-pill">NEW CUSTOMER ENTRY</span>
            </div>
            <p>Search an existing Lead to fetch verified CRM details, add contact info &amp; complete the business foundation under one permanent <strong>Customer ID</strong>.</p>
          </div>
          <div class="obp-master-head-actions">
            <button type="button" id="obpNewLeadBtn" class="obp-new-lead-btn">${SVG_PLUS}<span>New Lead Entry</span></button>
            <button type="button" id="obpClearEntryBtn" class="ldm-v2-secondary" title="Clear form for a new customer entry">Clear / New</button>
            <button type="button" id="obpEntryRefreshBtn" class="ldm-v2-secondary" title="Reload Leads &amp; Lead Sources">${SVG_REFRESH}<span>Refresh</span></button>
          </div>
        </div>

        <!-- STEP 1: LEAD LINK & CUSTOMER MASTER IDENTITY CARD -->
        <section class="obp-identity-card" aria-label="Customer Master Identity and Lead Link">
          <div class="obp-identity-card-head">
            <div class="obp-identity-head-left">
              <span class="obp-identity-badge">LEAD &amp; CUSTOMER IDENTITY</span>
              <h4>Customer ID &amp; Lead Link</h4>
            </div>
            <span class="obp-identity-head-hint" id="obpIdentityStatusHint">Select an existing Lead below to auto-fetch details — or click <strong>+ New Lead Entry</strong> for a direct lead.</span>
          </div>

          <div class="obp-identity-body">
            <!-- Row 1: Permanent Customer ID | Live Lead Search | Linked Lead ID / Upload -->
            <div class="obp-id-row-top">
              <div class="obp-field obp-custid-box">
                <label class="obp-field-label" for="obpMasterCustomerCode">Customer ID (Master Key)</label>
                <input type="text" id="obpMasterCustomerCode" name="customer_code" autocomplete="off" class="obp-input obp-custid-input" readonly placeholder="Auto on save (CUST-0001)">
                <small class="obp-field-note">Permanent ID used to connect future modules</small>
              </div>

              <div class="obp-field obp-lead-search-box">
                <span class="obp-field-label" id="obpLeadSearch-lbl">Search Existing Lead *</span>
                <div id="obpLeadSearchSlot"></div>
                <small class="obp-field-note">Search by Lead ID, Lead Source, Company Name, Contact Person, Mobile Number or Address</small>
              </div>

              <div class="obp-field obp-leadmeta-box">
                <label class="obp-field-label" for="ldmV2EditLeadCode">Linked Lead ID</label>
                <div class="obp-linked-meta-row">
                  <input type="text" id="ldmV2EditLeadCode" name="lead_code" autocomplete="off" class="obp-input is-locked" readonly placeholder="Not linked yet">
                  <span id="obpCtxUpload" class="obp-upload-chip" title="Upload Batch ID">—</span>
                </div>
                <small class="obp-field-note" id="obpLinkedLeadStageText">CRM Lead Stage: —</small>
              </div>
            </div>

            <!-- Row 2: Fetched Lead Data (Lead Source Master dropdown, Company Name, Contact Person, Locked Phone) -->
            <div class="obp-id-row-grid">
              <div class="obp-field">
                <span class="obp-field-label" id="obpEntrySource-lbl">Lead Source</span>
                <div id="obpEntrySourceSlot"></div>
                <small class="obp-field-note">Connected to Lead Source Master (LSM-01)</small>
              </div>

              <div class="obp-field">
                <label class="obp-field-label" for="ldmV2EditCompanyName">Company Name *</label>
                <input type="text" id="ldmV2EditCompanyName" name="company_name" autocomplete="organization" class="obp-input" placeholder="Auto-fetched from Lead (editable)">
              </div>

              <div class="obp-field">
                <label class="obp-field-label" for="ldmV2EditContactPerson">Contact Person</label>
                <input type="text" id="ldmV2EditContactPerson" name="contact_person_name" autocomplete="name" class="obp-input" placeholder="Auto-fetched from Lead (editable)">
              </div>

              <div class="obp-field">
                <label class="obp-field-label obp-lock-label" for="ldmV2EditContactNumber">Contact Number ${SVG_LOCK}</label>
                <input type="tel" id="ldmV2EditContactNumber" name="contact_number" autocomplete="tel" class="obp-input is-locked" readonly placeholder="Locked from CRM call">
                <small class="obp-field-note">Verified from call — locked for integrity</small>
              </div>

              <!-- Row 3: Additional Contact Fields (Email ID, Additional Contact, Searchable/Addable Designation) -->
              <div class="obp-field">
                <label class="obp-field-label" for="obpEditEmail">Email ID</label>
                <input type="email" id="obpEditEmail" name="email_id" autocomplete="email" class="obp-input" placeholder="e.g., logistics@company.com">
              </div>

              <div class="obp-field">
                <label class="obp-field-label" for="obpEditAltContact">Additional Contact No. / ID</label>
                <input type="tel" id="obpEditAltContact" name="additional_contact" autocomplete="off" class="obp-input" placeholder="Alternate mobile / landline / ext.">
              </div>

              <div class="obp-field">
                <span class="obp-field-label" id="obpEntryDesignation-lbl">Designation</span>
                <div id="obpEntryDesignationSlot"></div>
                <small class="obp-field-note">Type to search or add a custom designation</small>
              </div>

              <div class="obp-field">
                <label class="obp-field-label" for="ldmV2EditLeadStatus">CRM Status</label>
                <input type="text" id="ldmV2EditLeadStatus" name="lead_status" autocomplete="off" class="obp-input is-locked" readonly placeholder="OPEN">
              </div>

              <div class="obp-field is-span-full">
                <label class="obp-field-label" for="ldmV2EditAddress">Address</label>
                <textarea id="ldmV2EditAddress" name="address" autocomplete="street-address" class="obp-input obp-textarea obp-addr-compact" rows="2" placeholder="Complete office / factory / plant address"></textarea>
              </div>
            </div>
          </div>
        </section>

        <!-- Empty selection notice -->
        <div id="obpNoLeadBanner" class="obp-no-lead-banner">
          <span><strong>No Lead selected yet:</strong> Search an existing Lead in <em>Search Existing Lead</em> above to load its details, or click <strong>+ New Lead Entry</strong> to create a fresh Lead ID right here.</span>
        </div>

        <!-- STEP 2: 5-TAB BUSINESS FOUNDATION SECTIONS (KEPT INTACT) -->
        <div id="obpFoundationSectionsWrap" class="obp-foundation-sections-wrap is-awaiting-lead">
          <div id="ldmV2BusinessSections" class="ldm-v2-business-sections obp-simple-sections"></div>
        </div>

        <!-- STICKY BOTTOM SAVE BAR -->
        <footer class="obp-master-footer">
          <div class="obp-master-footer-left">
            <button type="button" id="obpWsCancelBtn" class="obp-btn-reset">Reset / Cancel</button>
            <button type="button" id="obpGoToRegisterBtn" class="ldm-v2-secondary">View Customer Register →</button>
          </div>
          <div class="obp-ws-footer-right">
            <span id="obpFooterFeedback" class="obp-footer-feedback" hidden></span>
            <span class="obp-ws-footer-hint" id="obpWsFooterHint">Alt+←/→ switches tabs · Ctrl+S saves.</span>
            <button type="button" id="ldmV2SaveBusinessProfile" class="obp-btn-3d is-primary">${SVG_SAVE}<span>Save Customer Foundation</span></button>
          </div>
        </footer>
      </div>

      <!-- =========================================================
           VIEW 02: DEDICATED CUSTOMER REGISTER (+ PENDING OPEN LEADS)
           ========================================================= -->
      <div id="obpMasterRegisterView" hidden>
        <div class="obp-reg-mode-bar">
          <div class="obp-filter-pills" role="tablist" aria-label="Register View">
            <button type="button" class="obp-filter-pill is-active" data-reg-subview="saved" role="tab" aria-selected="true">Saved Customer Register (<span id="obpSubSavedCount">0</span>)</button>
            <button type="button" class="obp-filter-pill" data-reg-subview="pending" role="tab" aria-selected="false">Pending Open Leads (<span id="obpSubPendingCount">0</span>)</button>
          </div>
          <button type="button" id="obpRegNewEntryBtn" class="obp-new-lead-btn">${SVG_PLUS}<span>Open Entry Form</span></button>
        </div>

        <!-- SUBVIEW A: SAVED CUSTOMERS -->
        <div id="obpEntryRegisterView">
          <div class="ldm-bp-hero obp-reg-hero">
            <div>
              <span class="ldm-v2-step">MASTER · CUSTOMER FOUNDATION REGISTER</span>
              <h3>Saved Customer Foundation Register</h3>
              <p>Permanent Customer ID records linked to CRM Leads, with contact details, business profile, operating routes, tendering and dangerous-goods status.</p>
            </div>
            <div class="ldm-bp-stats">
              <div class="ldm-bp-stat is-done"><span>SAVED CUSTOMERS</span><strong id="obpRegStatTotal">0</strong></div>
              <div class="ldm-bp-stat is-open"><span>NEXT DATE SET</span><strong id="obpRegStatHigh">0</strong></div>
              <div class="ldm-bp-stat is-routes"><span>TOTAL ROUTES</span><strong id="obpRegStatRoutes">0</strong></div>
              <div class="ldm-bp-stat is-pending"><span>PENDING LEADS</span><strong id="obpRegStatPending">0</strong></div>
            </div>
          </div>
          <div class="ldm-bp-toolbar">
            <div class="ldm-bp-field-wrap is-search">
              <label for="obpRegSearch">Search</label>
              <input type="search" id="obpRegSearch" name="bp_register_search" autocomplete="off" class="ldm-v2-business-search" placeholder="CUST-ID, Lead ID, company, contact, designation, email, industry, route...">
            </div>
            <div class="ldm-bp-field-wrap">
              <label for="obpRegBatchFilter">Upload Batch</label>
              <select id="obpRegBatchFilter" name="bp_register_batch_filter" autocomplete="off" class="ldm-bp-batch-select"><option value="ALL">All Uploads</option></select>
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
                <th>Customer ID</th>
                <th>Lead ID</th>
                <th>Source</th>
                <th>Company Name</th>
                <th>Contact &amp; Designation</th>
                <th>Email / Add. No.</th>
                <th>Industry / Business</th>
                <th>Goods / Movement</th>
                <th>Route / Vehicle</th>
                <th>Trips / Qty</th>
                <th>Next Date</th>
                <th>Updated</th>
                <th class="ldm-bp-col-actions">Actions</th>
              </tr></thead>
              <tbody id="obpRegRows"><tr><td colspan="13" class="ldm-v2-empty">Loading Customer Register...</td></tr></tbody>
            </table></div>
          </div>
        </div>

        <!-- SUBVIEW B: PENDING OPEN LEADS QUEUE (CRM BACKEND DATA) -->
        <div id="ldmV2BusinessRegisterView" hidden>
          <div class="ldm-bp-hero">
            <div>
              <span class="ldm-v2-step">CRM → MASTER QUEUE</span>
              <h3>Pending Open Leads (From CRM)</h3>
              <p>Verified leads arriving from CRM Call Verification. Click <strong>Load in Form</strong> to fill their Customer Business Foundation and assign a permanent Customer ID.</p>
            </div>
            <div class="ldm-bp-stats" id="ldmBpStats">
              <div class="ldm-bp-stat is-open"><span>OPEN LEADS</span><strong id="ldmBpStatOpen">0</strong></div>
              <div class="ldm-bp-stat is-pending"><span>PENDING ENTRY</span><strong id="ldmBpStatPendingEntry">0</strong></div>
              <div class="ldm-bp-stat is-done"><span>CUSTOMER DONE</span><strong id="ldmBpStatDone">0</strong></div>
              <div class="ldm-bp-stat is-closed"><span>CLOSED</span><strong id="ldmBpStatClosed">0</strong></div>
            </div>
          </div>
          <div class="ldm-bp-toolbar">
            <div class="obp-filter-pills" role="group" aria-label="Lead queue filter">
              <button type="button" class="obp-filter-pill is-active" data-open-filter="pending">Pending Entry</button>
              <button type="button" class="obp-filter-pill" data-open-filter="all">All Open Leads</button>
            </div>
            <div class="ldm-bp-field-wrap is-search">
              <label for="ldmV2BusinessSearch">Search</label>
              <input type="search" id="ldmV2BusinessSearch" name="open_leads_search" autocomplete="off" class="ldm-v2-business-search" placeholder="Upload ID, Lead ID, company, contact, phone, address...">
            </div>
            <div class="ldm-bp-field-wrap">
              <label for="ldmBpBatchFilter">Upload Batch</label>
              <select id="ldmBpBatchFilter" name="open_leads_batch_filter" autocomplete="off" class="ldm-bp-batch-select"><option value="ALL">All Uploads</option></select>
            </div>
            <div class="ldm-bp-toolbar-actions">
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
                <th class="ldm-bp-col-check"><input type="checkbox" id="ldmBpSelectAll" name="open_leads_select_all" autocomplete="off" aria-label="Select all pending open leads"></th>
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
      </div>

      <!-- DIRECT NEW LEAD ENTRY MODAL (GENERATES LD-YYYY-XXXX & LOADS RIGHT INTO ENTRY FORM) -->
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
              <p class="obp-new-lead-note">Generates a new <strong>Lead ID (LD-YYYY-XXXX)</strong> directly from <strong>Lead Source Master (LSM-01)</strong> and lets you proceed straight into Customer Business Foundation.</p>
              <div id="obpNewLeadError" class="obp-new-lead-err" role="alert" hidden></div>
              <div class="obp-new-lead-grid">
                <div class="obp-field">
                  <span id="obpNlSource-lbl" class="obp-field-label">Lead Source (LSM-01)</span>
                  <div id="obpNlSourceSlot"></div>
                </div>
                <div class="obp-field">
                  <label class="obp-field-label" for="obpNlCompany">Company Name *</label>
                  <input id="obpNlCompany" name="company_name" type="text" autocomplete="organization" class="obp-input" placeholder="e.g., Shree Ganesh Logistics">
                </div>
                <div class="obp-field">
                  <label class="obp-field-label" for="obpNlPerson">Contact Person *</label>
                  <input id="obpNlPerson" name="contact_person_name" type="text" autocomplete="name" class="obp-input" placeholder="Full Name">
                </div>
                <div class="obp-field">
                  <label class="obp-field-label" for="obpNlPhone">Contact Number *</label>
                  <input id="obpNlPhone" name="contact_number" type="tel" autocomplete="tel" class="obp-input" placeholder="10-digit mobile / phone">
                </div>
                <div class="obp-field is-span-full">
                  <label class="obp-field-label" for="obpNlAddress">Address / City (Optional)</label>
                  <input id="obpNlAddress" name="address" type="text" autocomplete="street-address" class="obp-input" placeholder="Office / factory address or city">
                </div>
                <div class="obp-field is-span-full">
                  <label class="obp-field-label" for="obpNlInfo">Initial Call / Enquiry Note (Optional)</label>
                  <textarea id="obpNlInfo" name="additional_info" autocomplete="off" class="obp-input obp-textarea" rows="2" placeholder="Route, material, urgency or customer request..."></textarea>
                </div>
              </div>
            </div>
            <div class="obp-new-lead-foot">
              <button type="button" id="obpNewLeadCancel" class="ldm-v2-secondary">Cancel</button>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" id="obpNewLeadSaveOnly" class="obp-btn-3d is-navy"><span>Save Lead Only</span></button>
                <button type="button" id="obpNewLeadSaveOpen" class="obp-btn-3d is-primary"><span>Save &amp; Load in Form →</span></button>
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

  const isSafeHttpUrl = raw => /^https?:\/\/\S+$/i.test(String(raw || "").trim());
  const normalizeSafeUrl = raw => {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s)) return "https://" + s;
    return s;
  };

  // Exact 5 Business Foundation tabs preserved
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
  let activeMainView = "entry"; // "entry" (DEFAULT) | "register"
  let activeRegSubview = "saved"; // "saved" | "pending"
  let openFilterMode = "pending";
  let entrySourceVal = "";
  let entryDesignationVal = "";
  let leadSearchWidget = null;
  let entrySourceWidget = null;
  let entryDesignationWidget = null;
  const locationCache = new Map();

  // DOM refs
  const entryViewEl = $("obpMasterEntryView");
  const regMainViewEl = $("obpMasterRegisterView");
  const openViewEl = $("ldmV2BusinessRegisterView");
  const regViewEl = $("obpEntryRegisterView");
  const list = $("ldmV2BusinessLeadRows");
  const regList = $("obpRegRows");
  const sectionsHost = $("ldmV2BusinessSections");
  const sectionsWrap = $("obpFoundationSectionsWrap");
  const noLeadBanner = $("obpNoLeadBanner");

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
    } catch {}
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

  function formatCustomerCode(p) {
    if (p?.customer_code && String(p.customer_code).trim()) return String(p.customer_code).trim();
    if (p?.business_profile_id) return "CUST-" + String(p.business_profile_id).replace(/\D+/g, "").padStart(4, "0");
    return "";
  }

  function headerMeta(p) {
    const cc = formatCustomerCode(p);
    return {
      38: cc || (p?.business_profile_id ? "BP-" + p.business_profile_id : "Auto-generated on save"),
      39: selected?.lead_code || p?.lead_code || "—",
      40: p?.recorded_by || "—",
      41: (p?.record_date || p?.created_at) ? fmtDate(p.record_date || p.created_at) : "—",
      42: (p?.last_modified_by || p?.modified_by) || "—",
      43: (p?.last_modified_date || p?.modified_at) ? fmtDate(p.last_modified_date || p.modified_at) : "—"
    };
  }

  // ---------- IDENTITY SEARCHABLE DROPDOWNS ----------
  function buildLeadSearchOptions() {
    return leads.map(l => {
      const cust = formatCustomerCode(l);
      const statusTag = l.has_business_profile ? (cust || "SAVED") : "PENDING";
      const meta = [
        l.lead_code || "",
        l.contact_number || "",
        l.contact_person_name || "",
        l.lead_source || "",
        l.address ? String(l.address).slice(0, 40) : "",
        statusTag
      ].filter(Boolean).join(" · ");
      return {
        value: String(l.lead_id),
        label: `${l.company_name || "(No Company)"} — ${l.lead_code || ("LD-" + l.lead_id)}`,
        meta
      };
    });
  }

  function mountIdentityDropdowns() {
    // 1. Live Lead Search dropdown
    const leadSlot = $("obpLeadSearchSlot");
    if (leadSlot && window.AppSelect) {
      const opts = buildLeadSearchOptions();
      if (!leadSearchWidget) {
        leadSearchWidget = window.AppSelect.create({
          id: "obpLeadSearch",
          name: "lead_search_id",
          labelId: "obpLeadSearch-lbl",
          mode: "single",
          theme: "blue",
          showDots: true,
          options: opts,
          value: selected ? String(selected.lead_id) : "",
          placeholder: "Search Lead ID, Company, Contact, Phone, Source or Address...",
          searchPlaceholder: "Type Lead ID, company, phone, contact, address...",
          searchable: true,
          clearable: true,
          emptyText: "No matching Open Lead found. Click '+ New Lead Entry'.",
          onChange: val => {
            if (!val) {
              clearEntryForm(false);
              return;
            }
            const found = leads.find(x => String(x.lead_id) === String(val));
            if (found) select(found, false);
          }
        });
        leadSlot.replaceChildren(leadSearchWidget.el);
      } else {
        leadSearchWidget.setOptions(opts);
        leadSearchWidget.setValue(selected ? String(selected.lead_id) : "");
      }
    }

    // 2. Lead Source dropdown (connected to Lead Source Master LSM-01)
    const srcSlot = $("obpEntrySourceSlot");
    if (srcSlot && window.AppSelect) {
      const srcOpts = buildLeadSourceOptions(selected?.source_id, selected?.lead_source);
      if (!entrySourceWidget) {
        entrySourceWidget = window.AppSelect.create({
          id: "obpEntrySource",
          name: "source_id",
          labelId: "obpEntrySource-lbl",
          mode: "single",
          theme: "blue",
          options: srcOpts,
          value: entrySourceVal,
          placeholder: "Select Lead Source (LSM-01)...",
          searchPlaceholder: "Search lead source...",
          searchable: true,
          clearable: true,
          emptyText: "No active lead source found",
          onChange: val => { entrySourceVal = val || ""; }
        });
        srcSlot.replaceChildren(entrySourceWidget.el);
      } else {
        entrySourceWidget.setOptions(srcOpts);
        entrySourceWidget.setValue(entrySourceVal);
      }
    }

    // 3. Designation dropdown (searchable + addable, saved to DB field_no = 50)
    const desSlot = $("obpEntryDesignationSlot");
    if (desSlot && window.AppSelect) {
      const desOpts = mergedFieldOptions(DESIGNATION_FIELD_NO, STANDARD_DESIGNATIONS);
      if (entryDesignationVal && !desOpts.some(o => String(o).toLowerCase() === entryDesignationVal.toLowerCase())) {
        desOpts.push(entryDesignationVal);
      }
      if (!entryDesignationWidget) {
        entryDesignationWidget = window.AppSelect.create({
          id: "obpEntryDesignation",
          name: "designation",
          labelId: "obpEntryDesignation-lbl",
          mode: "single",
          theme: "blue",
          options: desOpts,
          value: entryDesignationVal,
          placeholder: "Search or add designation...",
          searchPlaceholder: "Type designation (e.g., Logistics Manager)...",
          searchable: true,
          clearable: true,
          allowCreate: true,
          onCreate: typedValue => createCustomDropdownOption(DESIGNATION_FIELD_NO, typedValue),
          onChange: val => { entryDesignationVal = val || ""; }
        });
        desSlot.replaceChildren(entryDesignationWidget.el);
      } else {
        entryDesignationWidget.setOptions(desOpts);
        entryDesignationWidget.setValue(entryDesignationVal);
      }
    }

    ensureFieldAccessibility(host);
  }

  function syncIdentityInputs(leadObj, profileObj) {
    const custCode = formatCustomerCode(profileObj) || formatCustomerCode(leadObj);
    if ($("obpMasterCustomerCode")) $("obpMasterCustomerCode").value = custCode || "";
    if ($("ldmV2EditLeadCode")) $("ldmV2EditLeadCode").value = leadObj?.lead_code || "";
    if ($("ldmV2EditLeadStatus")) $("ldmV2EditLeadStatus").value = leadObj?.lead_stage || "OPEN";
    if ($("ldmV2EditCompanyName")) $("ldmV2EditCompanyName").value = leadObj?.company_name || "";
    if ($("ldmV2EditContactPerson")) $("ldmV2EditContactPerson").value = leadObj?.contact_person_name || "";
    if ($("ldmV2EditContactNumber")) $("ldmV2EditContactNumber").value = leadObj?.contact_number || "";
    if ($("ldmV2EditAddress")) $("ldmV2EditAddress").value = leadObj?.address || "";
    if ($("obpEditEmail")) $("obpEditEmail").value = profileObj?.email_id ?? leadObj?.email_id ?? "";
    if ($("obpEditAltContact")) $("obpEditAltContact").value = profileObj?.additional_contact ?? leadObj?.additional_contact ?? "";
    if ($("obpCtxUpload")) $("obpCtxUpload").textContent = leadObj?.upload_code || (leadObj ? "MANUAL" : "—");
    if ($("obpLinkedLeadStageText")) {
      $("obpLinkedLeadStageText").textContent = leadObj
        ? `CRM Lead Stage: ${leadObj.lead_stage || "OPEN"}`
        : "CRM Lead Stage: —";
    }

    // Match Lead Source ID from catalog or fallback by name
    let resolvedSrcId = leadObj?.source_id ? String(leadObj.source_id) : "";
    if (!resolvedSrcId && leadObj?.lead_source) {
      const m = leadSourceCatalog.find(s => s.source_name.toLowerCase() === String(leadObj.lead_source).trim().toLowerCase());
      if (m) resolvedSrcId = m.source_id;
    }
    entrySourceVal = resolvedSrcId;
    entryDesignationVal = String(profileObj?.designation ?? leadObj?.designation ?? "").trim();

    if (leadSearchWidget) leadSearchWidget.setValue(leadObj ? String(leadObj.lead_id) : "");
    if (entrySourceWidget) {
      entrySourceWidget.setOptions(buildLeadSourceOptions(entrySourceVal, leadObj?.lead_source));
      entrySourceWidget.setValue(entrySourceVal);
    }
    if (entryDesignationWidget) {
      const desOpts = mergedFieldOptions(DESIGNATION_FIELD_NO, STANDARD_DESIGNATIONS);
      if (entryDesignationVal && !desOpts.some(o => String(o).toLowerCase() === entryDesignationVal.toLowerCase())) {
        desOpts.push(entryDesignationVal);
      }
      entryDesignationWidget.setOptions(desOpts);
      entryDesignationWidget.setValue(entryDesignationVal);
    }

    const hasLead = Boolean(leadObj && leadObj.lead_id);
    if (hasLead) {
      const lsField = $("obpLeadSearchSlot")?.closest(".obp-field");
      if (lsField?.classList.contains("is-invalid")) {
        lsField.classList.remove("is-invalid");
        lsField.querySelector(".obp-field-error")?.remove();
      }
    }
    if (noLeadBanner) noLeadBanner.hidden = hasLead;
    if (sectionsWrap) sectionsWrap.classList.toggle("is-awaiting-lead", !hasLead);
    const saveBtn = $("ldmV2SaveBusinessProfile");
    if (saveBtn) saveBtn.disabled = false;

    const titleEl = $("ldmV2BusinessSelectedTitle");
    const modePill = $("ldmV2BusinessRecordMeta");
    const hintEl = $("obpIdentityStatusHint");
    if (!hasLead) {
      if (titleEl) titleEl.textContent = "Customer Business Foundation";
      if (modePill) { modePill.textContent = "NEW CUSTOMER ENTRY"; modePill.classList.remove("is-editing"); }
      if (hintEl) hintEl.innerHTML = 'Search an existing Lead below to auto-fetch details — or click <strong>+ New Lead Entry</strong> for a direct lead.';
    } else {
      if (titleEl) titleEl.textContent = (leadObj.company_name || "Customer") + (custCode ? ` · ${custCode}` : "");
      if (modePill) {
        modePill.textContent = custCode ? `EDITING · ${custCode}` : `LINKED · ${leadObj.lead_code || "LEAD"}`;
        modePill.classList.toggle("is-editing", Boolean(custCode));
      }
      if (hintEl) {
        hintEl.textContent = custCode
          ? `Linked to ${leadObj.lead_code || "Lead"} · Updating Customer Foundation ${custCode}.`
          : `Lead ${leadObj.lead_code || ""} fetched — save below to generate permanent Customer ID.`;
      }
    }
  }

  function clearEntryForm(showMsg = true) {
    closeAllDropdowns();
    selected = null;
    profile = { profile_data: {} };
    routes = [];
    auditHistory = [];
    leadAuditHistory = [];
    activeFormTab = "BASICS";
    clearObpFieldErrors();
    syncIdentityInputs(null, null);
    renderProfile(profile);
    if (showMsg) message("Entry form cleared. Search an existing Lead or click + New Lead Entry.", "", { silentToast: true });
    else message("", "", { silentToast: true });
  }

  function switchMainView(view) {
    activeMainView = view === "register" ? "register" : "entry";
    closeAllDropdowns();
    host.querySelectorAll("[data-obp-view]").forEach(btn => {
      const active = btn.dataset.obpView === activeMainView;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    if (entryViewEl) entryViewEl.hidden = activeMainView !== "entry";
    if (regMainViewEl) regMainViewEl.hidden = activeMainView !== "register";
    if (activeMainView === "register") {
      switchRegisterSubview(activeRegSubview);
    }
  }

  function switchRegisterSubview(sub) {
    activeRegSubview = sub === "pending" ? "pending" : "saved";
    closeAllDropdowns();
    host.querySelectorAll("[data-reg-subview]").forEach(btn => {
      const active = btn.dataset.regSubview === activeRegSubview;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    if (regViewEl) regViewEl.hidden = activeRegSubview !== "saved";
    if (openViewEl) openViewEl.hidden = activeRegSubview !== "pending";
    if (activeRegSubview === "saved") loadRegister();
    else filterOpenLeads();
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
        const box = mk("div", "obp-field");
        if (key === "route_remarks") {
          const lbl = mk("label", "obp-field-label", label);
          lbl.id = routeLabelId;
          lbl.htmlFor = routeFieldId;
          const input = mk("input", "obp-input");
          input.type = "text";
          input.id = routeFieldId;
          input.name = routeFieldName;
          input.setAttribute("autocomplete", "off");
          input.placeholder = "Frequency, material, notes...";
          input.value = route[key] || "";
          input.addEventListener("input", () => { routes[index][key] = input.value; });
          input.addEventListener("blur", () => { routes[index][key] = input.value.trim(); });
          box.append(lbl, input);
        } else {
          const lblSpan = mk("span", "obp-field-label", label);
          lblSpan.id = routeLabelId;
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
          box.append(lblSpan, select.el);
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
      awrap.appendChild(mk("h4", null, "Lead Correction History"));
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

    const rawVal = pd[String(fieldNo)] ?? pd[fieldNo];
    const otherSaved = String(pd[fieldNo + "_other"] || "").trim();

    if (type === "select" || type === "multiselect" || type === "location") {
      // Use <span> + aria-labelledby (never <label for> targeting hidden AppSelect popover input!)
      const lbl = mk("span", "obp-field-label", label);
      lbl.id = labelId;
      fieldWrap.appendChild(lbl);
    } else {
      const lbl = mk("label", "obp-field-label", label);
      lbl.id = labelId;
      lbl.htmlFor = controlId;
      fieldWrap.appendChild(lbl);
    }

    if (type === "readonly") {
      const inp = mk("input", "obp-input is-locked");
      inp.type = "text";
      inp.id = controlId;
      inp.name = fieldName;
      inp.setAttribute("autocomplete", "off");
      inp.readOnly = true;
      inp.disabled = true;
      inp.value = String(auto[fieldNo] || "");
      fieldWrap.appendChild(inp);
      return fieldWrap;
    }

    if (type === "select" || type === "multiselect") {
      const isMulti = type === "multiselect";
      const val = isMulti ? coerceMulti(rawVal) : coerceSingle(rawVal);

      const optionList = mergedFieldOptions(fieldNo, opts);
      const hasVal = v => optionList.some(o => (typeof o === "object" ? o.value : o) === v);
      (isMulti ? val : (val ? [val] : [])).forEach(v => {
        if (v && !hasVal(v)) optionList.push(v);
      });

      const otherInput = mk("input", "obp-input obp-other-input");
      otherInput.type = "text";
      otherInput.id = controlId + "-other";
      otherInput.name = fieldName + "_other";
      otherInput.setAttribute("autocomplete", "off");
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
      fieldWrap.appendChild(select.el);
      fieldGetters.set(fieldNo, { getValue: () => select.getValue() || "" });
      return fieldWrap;
    }

    if (type === "textarea") {
      const ta = mk("textarea", "obp-input obp-textarea");
      ta.id = controlId;
      ta.name = fieldName;
      ta.setAttribute("autocomplete", "off");
      ta.placeholder = extra?.placeholder || "Enter details...";
      ta.value = String(rawVal ?? "");
      ta.addEventListener("input", () => updateSectionBadges());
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
      inp.setAttribute("autocomplete", "url");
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
    inp.setAttribute("autocomplete", "off");
    if (type === "number") inp.step = "any";
    inp.placeholder = extra?.placeholder || "";
    inp.value = String(rawVal ?? "");
    inp.addEventListener("input", () => {
      if (typeof extra?.onValueChange === "function") extra.onValueChange(inp.value.trim());
      updateSectionBadges();
    });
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

    const isFieldVisible = fieldNo => {
      const { showBidOnline, showBidLink, showDgDetails } = complianceVisibilityState();
      if (fieldNo === 45) return showBidOnline;
      if (fieldNo === 46) return showBidLink;
      if (fieldNo === 48 || fieldNo === 49) return showDgDetails;
      return true;
    };

    const buildRecordMetaDetails = () => {
      const metaDetails = mk("details", "obp-record-details");
      const summary = mk("summary", "obp-record-summary");
      const cc = formatCustomerCode(p);
      summary.textContent = cc
        ? `Record Info & Change History · ${cc} · Updated ${auto[43]}`
        : "Record Info (Auto-generated on Save)";
      metaDetails.appendChild(summary);
      const metaBody = mk("div", "obp-record-body");
      const metaGrid = mk("div", "obp-record-grid");
      [
        ["Customer ID", auto[38]],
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
    const existingHint = list.querySelector(".obp-empty-filter-row");
    if (existingHint) existingHint.remove();
    if (leads.length > 0 && shown === 0) {
      const hintRow = mk("tr", "obp-empty-filter-row");
      const td = mk("td", "ldm-v2-empty");
      td.colSpan = 11;
      td.textContent = openFilterMode === "pending"
        ? "All Open Leads already have Customer Foundations! View them in Saved Customer Register."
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
    if (el) el.textContent = shown + " of " + registerEntries.length + " saved customers shown";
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

  function updateAllCounts(sum = {}) {
    const doneCount = Number(sum.profile_completed_count ?? leads.filter(x => x.has_business_profile).length);
    const pendEntry = Number(sum.pending_profile_count ?? leads.filter(x => !x.has_business_profile).length);
    if ($("ldmBpStatOpen")) $("ldmBpStatOpen").textContent = String(sum.open_count ?? leads.length);
    if ($("ldmBpStatPendingEntry")) $("ldmBpStatPendingEntry").textContent = String(pendEntry);
    if ($("ldmBpStatDone")) $("ldmBpStatDone").textContent = String(doneCount);
    if ($("ldmBpStatClosed")) $("ldmBpStatClosed").textContent = String(sum.closed_count ?? 0);
    if ($("obpTabOpenCount")) $("obpTabOpenCount").textContent = String(pendEntry);
    if ($("obpTabRegisterCount")) $("obpTabRegisterCount").textContent = String(doneCount);
    if ($("obpMiniSavedCount")) $("obpMiniSavedCount").textContent = String(doneCount);
    if ($("obpMiniPendingCount")) $("obpMiniPendingCount").textContent = String(pendEntry);
    if ($("obpSubSavedCount")) $("obpSubSavedCount").textContent = String(doneCount);
    if ($("obpSubPendingCount")) $("obpSubPendingCount").textContent = String(pendEntry);
  }

  async function load() {
    await Promise.all([loadCustomDropdownOptions(), loadLeadSources()]);
    if (list) list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Loading Open leads...</td></tr>';
    try {
      const r = await api("/api/leads/business-profiles");
      leads = Array.isArray(r?.leads) ? r.leads : [];
      updateAllCounts(r?.summary || {});
      mountIdentityDropdowns();

      populateBatchSelect($("ldmBpBatchFilter"), leads);
      list.replaceChildren();
      if (!leads.length) {
        list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">No Open leads found. Approve leads in CRM or click <strong>+ New Lead Entry</strong>.</td></tr>';
        filterOpenLeads();
        return;
      }
      leads.forEach(lead => {
        const hasBp = Boolean(lead.has_business_profile);
        const custCode = formatCustomerCode(lead);
        const upCode = String(lead.upload_code || "MANUAL").trim() || "MANUAL";
        const tr = mk("tr", "ldm-v2-business-lead-row" + (hasBp ? " is-profile-done" : ""));
        tr.dataset.id = String(lead.lead_id);
        tr.dataset.upload = upCode;
        tr.dataset.hasBp = hasBp ? "1" : "0";
        tr.dataset.search = [custCode, upCode, lead.lead_code, lead.lead_source, lead.company_name, lead.contact_person_name, lead.contact_number, lead.address, lead.business_classification, lead.call_outcome, hasBp ? "customer done completed" : "pending"].join(" ").toLowerCase();

        const cbTd = mk("td", "ldm-bp-col-check");
        const cb = document.createElement("input");
        const leadKey = lead.lead_code ? String(lead.lead_code).replace(/[^a-zA-Z0-9_-]/g, "") : String(lead.lead_id);
        cb.type = "checkbox";
        cb.id = "lead-select-" + leadKey;
        cb.name = "lead_select_" + leadKey;
        cb.setAttribute("autocomplete", "off");
        cb.className = "ldm-bp-row-check";
        cb.value = String(lead.lead_id);
        cb.setAttribute("aria-label", "Select " + (lead.lead_code || ("lead " + lead.lead_id)));
        cb.disabled = hasBp;
        if (hasBp) cb.title = "Saved in Customer Register — delete from Saved Customer Register first";
        cb.addEventListener("click", e => e.stopPropagation());
        cb.addEventListener("change", updateBpSelectionUI);
        cbTd.appendChild(cb);
        tr.appendChild(cbTd);

        const stTd = mk("td");
        if (hasBp) {
          const badge = mk("span", "obp-done-badge");
          badge.innerHTML = `${SVG_LOCK}<span>${custCode || "SAVED"}</span>`;
          stTd.appendChild(badge);
        } else {
          stTd.appendChild(mk("span", "ldm-v2-open-badge", "PENDING"));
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
        const button = mk("button", hasBp ? "obp-open-edit-btn" : "ldm-v2-primary ldm-bp-open-btn", hasBp ? "Edit Customer" : "Load in Form");
        button.type = "button";
        button.addEventListener("click", e => {
          e.preventDefault();
          e.stopPropagation();
          select(lead, true);
        });
        const delBtn = mk("button", "ldm-bp-del-btn");
        delBtn.type = "button";
        delBtn.innerHTML = SVG_TRASH;
        delBtn.disabled = hasBp;
        delBtn.title = hasBp ? "Delete entry from Saved Customer Register first" : ("Delete / Archive " + (lead.lead_code || "lead"));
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

        tr.addEventListener("click", () => select(lead, true));
        list.appendChild(tr);
      });
      filterOpenLeads();
    } catch (e) {
      list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Could not load Open leads.</td></tr>';
      message(e.message || "Could not load Open leads.", "is-error");
    }
  }

  async function loadRegister() {
    regList.innerHTML = '<tr><td colspan="13" class="ldm-v2-empty">Loading Customer Register...</td></tr>';
    try {
      const r = await api("/api/leads/business-profiles/register");
      registerEntries = Array.isArray(r?.entries) ? r.entries : [];
      const sum = r?.summary || {};
      if ($("obpRegStatTotal")) $("obpRegStatTotal").textContent = String(sum.total_profiles ?? registerEntries.length);
      if ($("obpRegStatHigh")) $("obpRegStatHigh").textContent = String(sum.with_next_date ?? registerEntries.filter(x => Boolean(x.next_date)).length);
      if ($("obpRegStatRoutes")) $("obpRegStatRoutes").textContent = String(sum.total_routes ?? 0);
      if ($("obpRegStatPending")) $("obpRegStatPending").textContent = String(sum.pending_open_leads ?? 0);
      if ($("obpTabRegisterCount")) $("obpTabRegisterCount").textContent = String(sum.total_profiles ?? registerEntries.length);
      if ($("obpSubSavedCount")) $("obpSubSavedCount").textContent = String(sum.total_profiles ?? registerEntries.length);
      if ($("obpMiniSavedCount")) $("obpMiniSavedCount").textContent = String(sum.total_profiles ?? registerEntries.length);
      if (sum.pending_open_leads !== undefined) {
        if ($("obpTabOpenCount")) $("obpTabOpenCount").textContent = String(sum.pending_open_leads);
        if ($("obpSubPendingCount")) $("obpSubPendingCount").textContent = String(sum.pending_open_leads);
        if ($("obpMiniPendingCount")) $("obpMiniPendingCount").textContent = String(sum.pending_open_leads);
      }

      populateBatchSelect($("obpRegBatchFilter"), registerEntries);
      regList.replaceChildren();
      if (!registerEntries.length) {
        regList.innerHTML = '<tr><td colspan="13" class="ldm-v2-empty">No saved Customers yet. Go to <strong>01 · Customer Entry Form</strong> to search a lead and save your first Customer ID.</td></tr>';
        filterRegister();
        return;
      }

      registerEntries.forEach(entry => {
        const custCode = formatCustomerCode(entry) || ("BP-" + entry.business_profile_id);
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
        tr.dataset.search = [
          custCode, "bp-" + entry.business_profile_id, upCode, entry.lead_code, entry.lead_source,
          entry.company_name, entry.contact_person_name, entry.contact_number,
          entry.designation, entry.email_id, entry.additional_contact,
          entry.industry, natureOfBiz, natureOfGoods, movement, vehicleType, laneText,
          biddingFlag === "Yes" ? ("bidding tender " + biddingMode) : "",
          dgFlag === "Yes" ? ("dangerous goods dg hazmat " + dgClass) : ""
        ].join(" ").toLowerCase();

        tr.appendChild(mk("td", "obp-bpid-cell", custCode));
        tr.appendChild(mk("td", "ldm-bp-leadid-cell", entry.lead_code || "—"));
        tr.appendChild(mk("td", "ldm-bp-source-cell", entry.lead_source || "—"));
        tr.appendChild(mk("td", "ldm-bp-company-cell", entry.company_name || "—"));

        const cTd = mk("td", "obp-contact-cell");
        cTd.appendChild(mk("div", "obp-contact-name", entry.contact_person_name || "—"));
        if (entry.designation) cTd.appendChild(mk("small", "obp-mode-sub", entry.designation));
        cTd.appendChild(mk("small", "obp-contact-phone", entry.contact_number || ""));
        tr.appendChild(cTd);

        const eTd = mk("td", "obp-contact-cell");
        eTd.appendChild(mk("div", "obp-mode-main", entry.email_id || "—"));
        if (entry.additional_contact) eTd.appendChild(mk("small", "obp-contact-phone", "Alt: " + entry.additional_contact));
        tr.appendChild(eTd);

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
          select(entry, true);
        });
        const delBtn = mk("button", "ldm-bp-del-btn obp-del-entry-btn");
        delBtn.type = "button";
        delBtn.innerHTML = SVG_TRASH;
        delBtn.title = "Delete Customer Foundation " + custCode + " (Lead returns to Pending Open Leads)";
        delBtn.addEventListener("click", async e => {
          e.preventDefault();
          e.stopPropagation();
          if (!window.confirm("Delete Customer Foundation " + custCode + " for " + (entry.company_name || entry.lead_code) + "?\n\nThe CRM Lead itself will be preserved and returned to Pending Open Leads.")) return;
          delBtn.disabled = true;
          try {
            const res = await api("/api/leads/" + encodeURIComponent(entry.lead_id) + "/business-profile", undefined, "DELETE");
            message(res?.message || "Customer Foundation deleted. Lead returned to Pending Open Leads.", "is-success");
            if (selected && Number(selected.lead_id) === Number(entry.lead_id)) clearEntryForm(false);
            await Promise.all([load(), loadRegister()]);
          } catch (err) {
            message(err?.message || "Unable to delete Customer Foundation entry.", "is-error");
            delBtn.disabled = false;
          }
        });
        actWrap.append(editBtn, delBtn);
        action.appendChild(actWrap);
        tr.appendChild(action);

        tr.addEventListener("click", () => select(entry, true));
        regList.appendChild(tr);
      });
      filterRegister();
    } catch (e) {
      regList.innerHTML = '<tr><td colspan="13" class="ldm-v2-empty">Could not load Customer Register.</td></tr>';
      message(e?.message || "Could not load Customer Register.", "is-error");
    }
  }

  async function select(lead, switchToEntry = true) {
    if (!lead || !lead.lead_id) return;
    const requestedLeadId = String(lead.lead_id);
    if (activeProfileFetch && activeProfileFetchLeadId === requestedLeadId) return activeProfileFetch;
    const seq = ++activeSelectSeq;
    selected = lead;

    if (switchToEntry && activeMainView !== "entry") switchMainView("entry");

    const blankProfile = {
      lead_id: lead.lead_id,
      lead_code: lead.lead_code,
      business_profile_id: lead.business_profile_id || null,
      customer_code: lead.customer_code || null,
      email_id: lead.email_id || "",
      additional_contact: lead.additional_contact || "",
      designation: lead.designation || "",
      profile_data: lead.profile_data || {}
    };
    profile = blankProfile;
    routes = Array.isArray(lead.route_records) ? lead.route_records.map(x => ({
      origin_location: x.origin_location || "",
      destination_location: x.destination_location || "",
      route_remarks: x.route_remarks || ""
    })) : [];
    auditHistory = [];
    leadAuditHistory = [];
    activeFormTab = "BASICS";
    syncIdentityInputs(lead, blankProfile);
    renderProfile(profile);

    let profileFetch = null;
    try {
      profileFetch = api("/api/leads/" + encodeURIComponent(lead.lead_id) + "/business-profile");
      activeProfileFetch = profileFetch;
      activeProfileFetchLeadId = requestedLeadId;
      const r = await profileFetch;
      if (seq !== activeSelectSeq) return;
      const fetched = (r && r.lead && typeof r.lead === "object") ? r.lead : blankProfile;
      selected = { ...selected, ...fetched };
      profile = fetched;
      auditHistory = Array.isArray(r?.auditHistory) ? r.auditHistory : [];
      leadAuditHistory = Array.isArray(r?.leadAuditHistory) ? r.leadAuditHistory : [];
      routes = (Array.isArray(r?.routes) ? r.routes : []).map(x => ({
        origin_location: x.origin_location || "",
        destination_location: x.destination_location || "",
        route_remarks: x.route_remarks || ""
      }));
      syncIdentityInputs(selected, profile);
      renderProfile(profile);
      const cc = formatCustomerCode(profile);
      message(cc
        ? `Loaded Customer ${cc} (${selected.lead_code || ""}).`
        : `Lead ${selected.lead_code || ""} loaded. Complete details and save to generate a permanent Customer ID.`, "");
    } catch (e) {
      if (seq !== activeSelectSeq) return;
      const detail = e?.message || "Could not fetch existing Customer Foundation.";
      message(detail + " The form remains available; retry when ready.", "is-warning");
    } finally {
      if (activeProfileFetch === profileFetch) {
        activeProfileFetch = null;
        activeProfileFetchLeadId = "";
      }
    }
  }

  function headerData() {
    const val = (id, fallback) => String($(id)?.value ?? fallback ?? "").trim();
    const matchedSrc = leadSourceCatalog.find(s => String(s.source_id) === String(entrySourceVal));
    return {
      source_id: entrySourceVal || null,
      lead_source: matchedSrc ? matchedSrc.source_name : String(selected?.lead_source || "").trim(),
      company_name: val("ldmV2EditCompanyName", selected?.company_name),
      contact_person_name: val("ldmV2EditContactPerson", selected?.contact_person_name),
      contact_number: String(selected?.contact_number || $("ldmV2EditContactNumber")?.value || "").trim(),
      address: val("ldmV2EditAddress", selected?.address),
      email_id: val("obpEditEmail", ""),
      additional_contact: val("obpEditAltContact", ""),
      designation: String(entryDesignationVal || "").trim()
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

  function clearObpFieldErrors(scope = entryViewEl || host) {
    if (!scope) return;
    scope.querySelectorAll(".obp-field.is-invalid").forEach(f => f.classList.remove("is-invalid"));
    scope.querySelectorAll(".obp-field-error").forEach(el => el.remove());
  }

  function setObpFieldError(targetEl, errorText) {
    const field = targetEl?.closest?.(".obp-field") || targetEl;
    if (!field) return;
    field.classList.add("is-invalid");
    let err = field.querySelector(".obp-field-error");
    if (!err) {
      err = document.createElement("small");
      err.className = "obp-field-error";
      field.appendChild(err);
    }
    err.textContent = errorText;
  }

  async function save() {
    clearObpFieldErrors(entryViewEl);
    const missing = [];
    let firstInvalid = null;

    if (!selected || !selected.lead_id) {
      missing.push("Search Existing Lead");
      const slot = $("obpLeadSearchSlot");
      setObpFieldError(slot, "Mandatory: Please search & select an existing Lead (or click + New Lead Entry).");
      firstInvalid = firstInvalid || slot;
    }

    const h = headerData();
    if (!h.company_name) {
      missing.push("Company Name");
      const cmpEl = $("ldmV2EditCompanyName");
      setObpFieldError(cmpEl, "Mandatory: Please enter Company Name.");
      firstInvalid = firstInvalid || cmpEl;
    }

    if (h.email_id && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h.email_id)) {
      missing.push("Valid Email ID");
      const emailEl = $("obpEditEmail");
      setObpFieldError(emailEl, "Please enter a valid Email ID (e.g. name@company.com).");
      firstInvalid = firstInvalid || emailEl;
    }

    if (missing.length) {
      if (firstInvalid) {
        try {
          firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
          const focusable = firstInvalid.matches?.("input,select,textarea") ? firstInvalid : firstInvalid.querySelector?.("input,select,textarea,[tabindex]");
          focusable?.focus?.();
        } catch {}
      }
      const err = new Error("Mandatory field(s) missing: " + missing.join(", ") + ". Please fill them before saving.");
      err.isValidation = true;
      throw err;
    }

    const r = await api("/api/leads/" + encodeURIComponent(selected.lead_id) + "/business-profile", {
      ...h,
      profile_data: profileData(),
      route_records: routes
    });
    const savedProfile = r.profile || {};
    const custCode = formatCustomerCode(savedProfile) || formatCustomerCode(selected);
    selected = {
      ...selected,
      ...(r.lead || {}),
      has_business_profile: true,
      business_profile_id: savedProfile.business_profile_id || selected.business_profile_id,
      customer_code: custCode,
      email_id: h.email_id,
      additional_contact: h.additional_contact,
      designation: h.designation
    };
    profile = {
      ...savedProfile,
      lead_id: selected.lead_id,
      lead_code: selected.lead_code,
      customer_code: custCode,
      email_id: savedProfile.email_id ?? h.email_id,
      additional_contact: savedProfile.additional_contact ?? h.additional_contact,
      designation: savedProfile.designation ?? h.designation,
      profile_data: savedProfile.profile_data || profileData()
    };
    routes = Array.isArray(r.routes) ? r.routes : routes;
    auditHistory = Array.isArray(r.auditHistory) ? r.auditHistory : auditHistory;
    leadAuditHistory = Array.isArray(r.leadAuditHistory) ? r.leadAuditHistory : leadAuditHistory;
    syncIdentityInputs(selected, profile);
    renderProfile(profile);
    message(`Customer Foundation saved (${custCode || "Saved"}) and linked to Lead ${selected.lead_code || ""}.`, "is-success");
    await Promise.all([load(), loadRegister()]);
  }

  // ---------- EVENT BINDINGS ----------
  host.querySelectorAll("[data-obp-view]").forEach(btn => {
    btn.addEventListener("click", () => switchMainView(btn.dataset.obpView));
  });
  host.querySelectorAll("[data-reg-subview]").forEach(btn => {
    btn.addEventListener("click", () => switchRegisterSubview(btn.dataset.regSubview));
  });
  host.querySelectorAll("[data-open-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      openFilterMode = btn.dataset.openFilter === "all" ? "all" : "pending";
      host.querySelectorAll("[data-open-filter]").forEach(b => b.classList.toggle("is-active", b === btn));
      filterOpenLeads();
    });
  });

  $("ldmV2SaveBusinessProfile")?.addEventListener("click", async () => {
    const b = $("ldmV2SaveBusinessProfile");
    b.disabled = true;
    const origHtml = b.innerHTML;
    b.textContent = "Saving...";
    try {
      await save();
    } catch (e) {
      message(e.message || "Customer Foundation was not saved.", "is-error", {
        title: e.isValidation ? "Mandatory Fields Missing" : "Save Failed"
      });
    } finally {
      b.innerHTML = origHtml;
      b.disabled = false;
    }
  });

  // Clear inline red error immediately as user types in mandatory/validated fields
  ["ldmV2EditCompanyName", "obpEditEmail", "obpNlCompany", "obpNlPerson", "obpNlPhone"].forEach(id => {
    $(id)?.addEventListener("input", () => {
      const f = $(id)?.closest(".obp-field");
      if (f?.classList.contains("is-invalid")) {
        f.classList.remove("is-invalid");
        f.querySelector(".obp-field-error")?.remove();
      }
    });
  });

  $("obpClearEntryBtn")?.addEventListener("click", () => clearEntryForm(true));
  $("obpWsCancelBtn")?.addEventListener("click", () => {
    if (!selected) { clearEntryForm(false); return; }
    if (window.confirm("Clear the current form and discard any unsaved changes?")) {
      clearEntryForm(true);
    }
  });
  $("obpGoToRegisterBtn")?.addEventListener("click", () => switchMainView("register"));
  $("obpRegNewEntryBtn")?.addEventListener("click", () => switchMainView("entry"));
  $("obpEntryRefreshBtn")?.addEventListener("click", async () => {
    await Promise.all([load(), loadRegister()]);
    message("Leads, Lead Sources and Customer Register refreshed.", "is-success");
  });

  $("ldmBpSelectAll")?.addEventListener("change", () => {
    const checked = $("ldmBpSelectAll").checked;
    list.querySelectorAll(".ldm-v2-business-lead-row:not([hidden]) .ldm-bp-row-check:not(:disabled)").forEach(cb => {
      cb.checked = checked;
    });
    updateBpSelectionUI();
  });

  $("ldmBpDeleteSelected")?.addEventListener("click", async () => {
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

  $("ldmBpExportBtn")?.addEventListener("click", () => downloadExcel("open", $("ldmBpBatchFilter"), $("ldmBpExportBtn"), "RAJA_ERP_Open_Leads.xlsx", "Open Leads"));
  $("obpRegExportBtn")?.addEventListener("click", () => downloadExcel("bp_register", $("obpRegBatchFilter"), $("obpRegExportBtn"), "RAJA_ERP_Customer_Foundation_Register.xlsx", "Customer Register"));

  $("ldmBpBatchFilter")?.addEventListener("change", filterOpenLeads);
  $("ldmV2BusinessSearch")?.addEventListener("input", filterOpenLeads);
  $("ldmV2BusinessSearch")?.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    filterOpenLeads();
    const firstMatch = list.querySelector(".ldm-v2-business-lead-row:not([hidden])");
    if (firstMatch) {
      const lead = leads.find(item => String(item.lead_id) === firstMatch.dataset.id);
      if (lead) select(lead, true);
    }
  });

  $("obpRegBatchFilter")?.addEventListener("change", filterRegister);
  $("obpRegSearch")?.addEventListener("input", filterRegister);

  entryViewEl?.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      const saveBtn = $("ldmV2SaveBusinessProfile");
      if (saveBtn && !saveBtn.disabled) saveBtn.click();
      return;
    }
    if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const idx = sections.findIndex(s => s.key === activeFormTab);
      if (idx < 0) return;
      const nextIdx = e.key === "ArrowRight"
        ? (idx + 1) % sections.length
        : (idx - 1 + sections.length) % sections.length;
      switchFormTabFn(sections[nextIdx].key, false);
    }
  });

  $("ldmV2RefreshBusiness")?.addEventListener("click", load);
  $("obpRegRefreshBtn")?.addEventListener("click", loadRegister);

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
    if (!leadSourceCatalog.length) await loadLeadSources();
    const sourceOpts = buildLeadSourceOptions("", "");
    if (window.AppSelect && typeof window.AppSelect.create === "function") {
      if (!newLeadSourceWidget) {
        newLeadSourceWidget = window.AppSelect.create({
          id: "obpNlSource",
          name: "new_lead_source_id",
          labelId: "obpNlSource-lbl",
          options: sourceOpts,
          value: newLeadSourceVal,
          placeholder: "Search source (Direct Call, Walk-in...)",
          searchPlaceholder: "Search lead source...",
          searchable: true,
          clearable: true,
          emptyText: "No active lead sources found",
          onChange: val => { newLeadSourceVal = val || ""; }
        });
        slot.replaceChildren(newLeadSourceWidget.el);
      } else {
        newLeadSourceWidget.setOptions(sourceOpts);
        newLeadSourceWidget.setValue(newLeadSourceVal);
      }
    }
    ensureFieldAccessibility(host);
  }

  function closeNewLeadModal() {
    if (newLeadModal) newLeadModal.hidden = true;
    showNewLeadError("");
  }

  async function openNewLeadModal() {
    showNewLeadError("");
    newLeadSourceVal = "";
    ["obpNlCompany", "obpNlPerson", "obpNlPhone", "obpNlAddress", "obpNlInfo"].forEach(id => {
      if ($(id)) $(id).value = "";
    });
    if (newLeadModal) newLeadModal.hidden = false;
    await initNewLeadSourceDropdown();
    try { $("obpNlCompany")?.focus(); } catch {}
  }

  async function submitNewLead(openAfterSave) {
    showNewLeadError("");
    clearObpFieldErrors(newLeadModal);
    const company_name = ($("obpNlCompany")?.value || "").trim();
    const contact_person_name = ($("obpNlPerson")?.value || "").trim();
    const contact_number = ($("obpNlPhone")?.value || "").trim();
    const address = ($("obpNlAddress")?.value || "").trim();
    const additional_info = ($("obpNlInfo")?.value || "").trim();
    const missing = [];
    let firstEl = null;
    if (!company_name) { missing.push("Company Name"); setObpFieldError($("obpNlCompany"), "Company Name is mandatory."); firstEl = firstEl || $("obpNlCompany"); }
    if (!contact_person_name) { missing.push("Contact Person"); setObpFieldError($("obpNlPerson"), "Contact Person is mandatory."); firstEl = firstEl || $("obpNlPerson"); }
    if (!contact_number) { missing.push("Contact Number"); setObpFieldError($("obpNlPhone"), "Contact Number is mandatory."); firstEl = firstEl || $("obpNlPhone"); }
    if (missing.length) {
      const text = "Mandatory field(s) missing: " + missing.join(", ") + ".";
      showNewLeadError(text);
      window.erpToast(text, "is-error", "Mandatory Fields Missing");
      try { firstEl?.focus?.(); } catch {}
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
      message(`Lead ${created.lead_code || ("LD-" + created.lead_id)} generated directly.`, "is-success");
      await load();
      if (openAfterSave) {
        const fresh = leads.find(x => String(x.lead_id) === String(created.lead_id)) || created;
        select(fresh, true);
        setTimeout(() => { try { firstFieldFocusFn?.(); } catch {} }, 80);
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
  newLeadModal?.addEventListener("click", e => {
    if (e.target === newLeadModal) closeNewLeadModal();
  });

  // Initial Master Entry Form render + data load
  renderProfile({ profile_data: {} });
  syncIdentityInputs(null, null);
  mountIdentityDropdowns();
  load().then(() => loadRegister()).catch(() => {});
};