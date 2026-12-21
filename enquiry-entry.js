"use strict";
(function () {
  const esc = (v) => String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const safeHttpUrl = (v) => {
    const s = String(v || "").trim();
    return /^https?:\/\/\S+$/i.test(s) ? s : "";
  };

  const MASTER_DEFS = [
    { key: "enquiry_types", label: "Enquiry Type Master", pk: "enquiry_type_id", extra: [] },
    { key: "nature_of_goods", label: "Nature of Goods Master", pk: "nature_of_goods_id", extra: [] },
    { key: "goods_categories", label: "Goods Category Master", pk: "goods_category_id", extra: [] },
    { key: "physical_forms", label: "Physical Form Master", pk: "physical_form_id", extra: [] },
    { key: "packaging_types", label: "Packaging Type Master", pk: "packaging_type_id", extra: ["applicable_form_code"] },
    { key: "quantity_units", label: "Quantity Unit Master", pk: "quantity_unit_id", extra: ["unit_symbol", "unit_dimension"] },
    { key: "vehicle_types", label: "Vehicle Type Master", pk: "vehicle_type_id", extra: ["capacity_tons", "length_ft"] },
    { key: "vehicle_body_types", label: "Vehicle Body Type Master", pk: "vehicle_body_type_id", extra: [] },
    { key: "equipment_types", label: "Equipment Type Master", pk: "equipment_type_id", extra: [] },
    { key: "document_types", label: "Document Type Master", pk: "document_type_id", extra: ["doc_category"] },
    { key: "payment_terms", label: "Payment Terms Master", pk: "payment_term_id", extra: ["credit_days_default"] },
    { key: "rate_basis", label: "Rate Basis Master", pk: "rate_basis_id", extra: [] },
    { key: "hazard_classifications", label: "Hazard Classification Master (UN)", pk: "hazard_class_id", extra: ["un_class_code", "placard_label", "risk_level"] }
  ];

  const SECTIONS = [
    ["A", "Party & ID"], ["B", "Cargo & Hazmat"], ["C", "Vehicle"], ["D", "Pickup/Delivery"],
    ["E", "Load/Unload"], ["F", "Transport"], ["G", "Docs"], ["H", "Insurance"],
    ["I", "Commercial"], ["J", "Opportunity"], ["K", "Follow-up"], ["L", "System"]
  ];

  const emptyPickup = () => ({ pin_code: "", city: "", state: "", address_line: "", landmark: "", contact_person: "", contact_phone: "", loading_responsibility: "", accessibility_notes: "", approx_loading_hours: "" });
  const emptyDelivery = () => ({ pin_code: "", city: "", state: "", address_line: "", landmark: "", contact_person: "", contact_phone: "", unloading_responsibility: "", eway_bill_responsibility: "", approx_unloading_hours: "" });
  const emptyCargo = () => ({
    item_name: "", cargo_description: "", hsn_code: "", nature_of_goods_id: "", goods_category_id: "",
    cargo_classification: "ORDINARY", physical_form_id: "", cargo_handling_type: "PACKAGED",
    special_handling_required: false, goods_value: "", packaging_type_id: "", quantity: "", quantity_unit_id: "",
    gross_weight_kg: "", is_hazardous: false, remarks: "",
    // B2 Solid
    package_count: "", length_val: "", width_val: "", height_val: "", dimension_unit: "ft",
    is_stackable: false, is_fragile: false, fragile_handling_notes: "",
    // B3 Packaged Liquid
    liquid_category: "", container_count: "", container_capacity: "", container_capacity_unit_id: "",
    total_liquid_quantity: "", container_material: "", leakage_sensitive: false,
    // B4 Bulk Liquid
    tanker_capacity_kl: "", tanker_count: "", compartment_required: false, compartment_count: "",
    tanker_material_requirement: "", loading_facility_available: false, unloading_facility_available: false,
    pumping_requirement: false, hose_connection_requirement: "", product_compatibility_notes: "",
    temperature_control_required: false,
    // B5 Gaseous
    gas_category: "", gas_storage_form: "", cylinder_tank_type: "", cylinder_count: "",
    cylinder_capacity: "", cylinder_capacity_unit_id: "", pressure_rating_bar: "", special_vehicle_requirement: "",
    // B6 Semi-Solid
    loading_method: "", unloading_method: "", storage_temperature_c: "", viscosity_grade: "", handling_instructions: ""
  });
  const emptyHazard = () => ({
    cargo_line_index: "", hazardous_product_name: "", un_number: "", proper_shipping_name: "",
    hazard_class_id: "", subsidiary_risk: "", packing_group: "NA", physical_state: "",
    flash_point_celsius: "", msds_available: false, msds_reference_no: "", msds_file_url: "",
    emergency_contact_name: "", emergency_contact_phone: "", special_transport_requirements: "",
    verification_status: "Pending Verification", verification_remarks: ""
  });
  const emptyEquip = () => ({ stage: "LOADING", equipment_type_id: "", quantity_required: 1, capacity_spec: "", provided_by: "CUSTOMER", remarks: "" });
  const emptyDoc = () => ({ document_type_id: "", document_number: "", document_name: "", file_url: "", issue_date: "", expiry_date: "", verification_status: "Pending", remarks: "" });

  function defaultForm() {
    return {
      enquiry_id: null, enquiry_number: "", enquiry_date: new Date().toISOString().slice(0, 10),
      enquiry_status: "Open", enquiry_version: 1, is_draft: false, linked_quotation_id: null,
      // A
      subject_type: "lead", lead_id: "", customer_id: "", business_profile_id: "",
      lead_source_id: "", lead_channel_id: "", company_name: "", contact_person: "", mobile: "", email: "", party_address: "",
      handled_by_employee_id: "", received_by_employee_id: "", assigned_branch_id: "",
      enquiry_type_id: "", customer_reference_no: "", commodity_name: "",
      // C
      vehicle_type_id: "", vehicle_category: "", vehicle_body_type_id: "",
      body_length_ft: "", body_width_ft: "", body_height_ft: "",
      required_payload_capacity: "", payload_unit_id: "", expected_vehicle_count: 1,
      axle_configuration: "", special_body_requirement: "", vehicle_equipment_requirement: "", vehicle_remarks: "",
      // D
      multiple_pickup_points: false, multiple_delivery_points: false, preferred_route: "", route_restrictions: "",
      pickup_locations: [emptyPickup()], delivery_locations: [emptyDelivery()],
      // B
      cargo_items: [emptyCargo()], hazardous_goods: false, hazardous_assessments: [],
      // E
      loading_responsibility: "", unloading_responsibility: "",
      loading_labour_required: false, loading_labour_arrangement_by: "",
      unloading_labour_required: false, unloading_labour_arrangement_by: "",
      loading_equipment_required: false, unloading_equipment_required: false,
      loading_charges_responsibility: "", unloading_charges_responsibility: "",
      loading_time_requirement: "", unloading_time_requirement: "",
      waiting_detention_conditions: "", loading_unloading_remarks: "",
      equipment_requirements: [],
      // F
      required_pickup_date: "", expected_delivery_date: "", delivery_schedule: "",
      transportation_frequency: "", expected_monthly_trips: "", vehicle_reporting_time: "",
      transit_time_requirement: "", night_transportation_allowed: false, vehicle_tracking_required: false,
      tracking_mode: "", delivery_appointment_required: false, delivery_appointment_notes: "",
      pod_requirement: "", delivery_time_window: "", special_delivery_instructions: "",
      // G
      tax_invoice_required: true, eway_bill_required: true, eway_bill_generated_by: "",
      einvoice_available: false, delivery_challan_required: false, lr_gr_required: true,
      weighment_slip_required: false, permit_required: false, other_documents_required: "",
      document_responsibility: "", documentation_remarks: "", documents: [],
      // H
      goods_transit_insurance_required: false, insurance_arranged_by: "", insurance_declared_value: "",
      insurance_coverage_requirement: "", insurance_policy_available: false,
      liability_terms: "", damage_loss_responsibility: "", insurance_remarks: "",
      // I
      expected_rate_amount: "", rate_basis_id: "", freight_payment_responsibility: "",
      payment_term_id: "", credit_period_days: "", billing_frequency: "",
      loading_charges_amount: "", unloading_charges_amount: "", detention_charges_text: "",
      other_additional_charges: "", gst_requirement: "", commercial_remarks: "",
      customer_bidding_tendering: false, bidding_mode: "ONLINE", bidding_portal_url: "",
      // J
      expected_monthly_quantity: "", monthly_quantity_unit_id: "", expected_monthly_value: "",
      expected_annual_value: "", expected_business_start_date: "", expected_contract_duration: "",
      contract_duration_unit: "Months", business_potential: "", other_business_opportunities: "", opportunity_remarks: "",
      // K
      fleet_availability_status: "", vehicle_req_assessment: "", route_feasibility: "",
      cargo_handling_feasibility: "", compliance_assessment: "", internal_costing_status: "",
      expected_cost: "", expected_profitability: "", quotation_prep_status: "",
      next_followup_date: "", lost_reason: "", internal_remarks: "",
      // L
      created_by: "", created_at: "", modified_by: "", modified_at: "", audit_history: []
    };
  }

  window.erpEnquiryModule = function erpEnquiryModule({ host, api, initialTab = "register" }) {
    if (!host || typeof api !== "function") return null;
    const validTabs = new Set(["register", "form", "masters"]);
    const startTab = validTabs.has(String(initialTab || "").toLowerCase()) ? String(initialTab).toLowerCase() : "register";

    const state = {
      mainTab: startTab,
      enquiries: [],
      sortKey: "enquiry_id",
      sortDir: "desc",
      page: 1,
      pageSize: 10,
      masters: {},
      masterAdminKey: "enquiry_types",
      masterAdminRows: [],
      editingMasterId: null,
      leads: [],
      customers: [],
      leadSources: [],
      channels: [],
      employees: [],
      branches: [],
      activeGroup: "01",
      resetPending: false,
      form: defaultForm()
    };

    host.innerHTML = `
      <div class="enq-root" id="enqRoot">
        <div class="enq-msg" id="enqMsg" role="status" aria-live="polite"></div>

        <div class="enq-main-tabs" role="tablist" aria-label="CRM Enquiry Management Screens">
          <button type="button" class="enq-main-tab${startTab === "register" ? " is-active" : ""}" data-enq-main="register" role="tab" aria-selected="${startTab === "register"}">
            01 · Enquiry Register <span class="enq-count-pill" id="enqRegCount">0</span>
          </button>
          <button type="button" class="enq-main-tab${startTab === "form" ? " is-active" : ""}" data-enq-main="form" role="tab" aria-selected="${startTab === "form"}">
            02 · Enquiry Entry Form (ENQ-01)
          </button>
          <button type="button" class="enq-main-tab${startTab === "masters" ? " is-active" : ""}" data-enq-main="masters" role="tab" aria-selected="${startTab === "masters"}">
            03 · Enquiry Masters (13)
          </button>
        </div>

        <!-- SCREEN 01: ENQUIRY REGISTER -->
        <section class="enq-view" id="enqViewRegister">
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · SCREEN 01 · ENQUIRY REGISTER</span>
              <h3>All Enquiries Register</h3>
              <p>Live records from the database. Click New Enquiry to open Screen 02, or click any Enquiry ID to open/edit.</p>
            </div>
            <button type="button" class="enq-btn is-success" id="enqNewBtn">+ New Enquiry</button>
          </div>
          <form class="enq-toolbar" id="enqRegFilterForm" autocomplete="off" novalidate>
            <div class="enq-field" style="flex:1 1 240px;">
              <label for="enqSearchInput">Search Enquiries</label>
              <input id="enqSearchInput" name="enqSearchInput" autocomplete="off" class="enq-input" type="search" placeholder="Enquiry ID, Lead ID, company, contact, origin...">
            </div>
            <div class="enq-field" style="min-width:150px;">
              <label for="enqFilterStatus">Status</label>
              <select id="enqFilterStatus" name="enqFilterStatus" autocomplete="off" class="enq-select">
                <option value="">All Statuses</option>
                ${["Draft", "Open", "Quoted", "In Negotiation", "Confirmed", "Lost", "Closed"].map(s => `<option value="${s}">${s}</option>`).join("")}
              </select>
            </div>
            <div class="enq-field" style="min-width:160px;">
              <label for="enqFilterType">Enquiry Type</label>
              <select id="enqFilterType" name="enqFilterType" autocomplete="off" class="enq-select"><option value="">All Types</option></select>
            </div>
            <div class="enq-field" style="min-width:150px;">
              <label for="enqSortBy">Sort By</label>
              <select id="enqSortBy" name="enqSortBy" autocomplete="off" class="enq-select">
                <option value="enquiry_id:desc">Newest First</option>
                <option value="enquiry_id:asc">Oldest First</option>
                <option value="customer_name:asc">Company A–Z</option>
                <option value="enquiry_status:asc">Status</option>
                <option value="modified_at:desc">Recently Modified</option>
              </select>
            </div>
            <button type="button" class="enq-btn is-primary" id="enqRefreshBtn">Refresh</button>
          </form>
          <div class="enq-table-wrap">
            <table class="enq-table">
              <thead>
                <tr>
                  <th>Enquiry ID</th><th>Date</th><th>Lead ID</th><th>Company Name</th>
                  <th>Contact Person</th><th>Contact No.</th><th>Enquiry Type</th><th>Cargo Category</th>
                  <th>Origin</th><th>Destination</th><th>Handled By</th><th>Status</th><th>Last Modified</th><th>Action</th>
                </tr>
              </thead>
              <tbody id="enqRegBody"><tr><td colspan="14" class="enq-empty">Loading enquiries...</td></tr></tbody>
            </table>
            <div class="enq-pagination" id="enqRegPager"></div>
          </div>
        </section>

        <!-- SCREEN 02: ENQUIRY ENTRY FORM (A–L) -->
        <section class="enq-view" id="enqViewForm" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker" id="enqFormKicker">ENQ-01 · SCREEN 02 · NEW ENQUIRY</span>
              <h3 id="enqFormTitle">Enquiry Entry Form (Sections A–L)</h3>
              <p>Complete normalized enquiry entry connected to reusable Masters, multi-point locations, physical-form cargo rules, and independent hazardous assessments.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="enq-btn" id="enqBackToRegBtn">← Register</button>
            </div>
          </div>

          <nav class="enq-group-tabs" id="enqGroupTabs" role="tablist" aria-label="Enquiry Entry Groups">
            <button type="button" class="enq-group-tab is-active" data-enq-group="01" role="tab" aria-selected="true">01 · Party &amp; Cargo</button>
            <button type="button" class="enq-group-tab" data-enq-group="02" role="tab" aria-selected="false">02 · Vehicle &amp; Route</button>
            <button type="button" class="enq-group-tab" data-enq-group="03" role="tab" aria-selected="false">03 · Ops &amp; Docs</button>
            <button type="button" class="enq-group-tab" data-enq-group="04" role="tab" aria-selected="false">04 · Commercial</button>
            <button type="button" class="enq-group-tab" data-enq-group="05" role="tab" aria-selected="false">05 · Follow-up &amp; System</button>
          </nav>

          <form id="enqEntryForm" autocomplete="off" novalidate></form>

          <div class="enq-footer-bar">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="enq-btn is-danger" id="enqResetBtn">Reset</button>
              <button type="button" class="enq-btn" id="enqCancelBtn">Cancel</button>
              <button type="button" class="enq-btn" id="enqViewSavedBtn">View Summary</button>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="enq-btn is-warning" id="enqSaveDraftBtn">Save Draft</button>
              <button type="button" class="enq-btn is-success" id="enqSaveBtn">Save Enquiry</button>
            </div>
          </div>
        </section>

        <!-- SCREEN 03: ENQUIRY MASTERS (13) -->
        <section class="enq-view" id="enqViewMasters" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · SCREEN 03 · ENQUIRY MASTERS</span>
              <h3>Reusable Enquiry Masters (13)</h3>
              <p>All operations update the database directly. Duplicates are prevented; inactive Masters preserve historical enquiries.</p>
            </div>
          </div>
          <form class="enq-toolbar" id="enqMasterFilterForm" autocomplete="off" novalidate>
            <div class="enq-field" style="min-width:260px;">
              <label for="enqMasterSelect">Select Master</label>
              <select id="enqMasterSelect" name="enqMasterSelect" autocomplete="off" class="enq-select">
                ${MASTER_DEFS.map(m => `<option value="${m.key}">${esc(m.label)}</option>`).join("")}
              </select>
            </div>
            <div class="enq-field" style="flex:1 1 200px;">
              <label for="enqMasterSearch">Search Master Records</label>
              <input id="enqMasterSearch" name="enqMasterSearch" autocomplete="off" class="enq-input" type="search" placeholder="Code, name, or description...">
            </div>
            <button type="button" class="enq-btn is-primary" id="enqMasterRefreshBtn">Reload</button>
          </form>
          <form class="enq-section" id="enqMasterEditForm" autocomplete="off" novalidate style="padding:14px 16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong id="enqMasterFormTitle">Add New Master Record</strong>
              <button type="button" class="enq-btn is-sm" id="enqMasterCancelEdit" hidden>Cancel Edit</button>
            </div>
            <div class="enq-grid is-cols-4" id="enqMasterAddGrid"></div>
            <div style="margin-top:10px;display:flex;justify-content:flex-end;">
              <button type="submit" class="enq-btn is-success" id="enqMasterSaveBtn">+ Add Master Record</button>
            </div>
          </form>
          <div class="enq-table-wrap">
            <table class="enq-table is-compact">
              <thead><tr><th>Master Code</th><th>Master Name</th><th>Description / Attributes</th><th>Scope</th><th>Status</th><th>Action</th></tr></thead>
              <tbody id="enqMasterBody"><tr><td colspan="6" class="enq-empty">Select a Master to load records.</td></tr></tbody>
            </table>
          </div>
        </section>

        <!-- VIEW SAVED ENQUIRY MODAL -->
        <div class="enq-modal" id="enqViewModal" hidden role="dialog" aria-modal="true" aria-labelledby="enqModalTitle">
          <div class="enq-modal-card">
            <div class="enq-modal-head">
              <h3 id="enqModalTitle" style="margin:0;font-size:16px;">Enquiry Summary</h3>
              <button type="button" class="enq-btn is-sm" id="enqModalClose">Close</button>
            </div>
            <div id="enqModalBody"></div>
          </div>
        </div>
      </div>
    `;

    const $ = (id) => host.querySelector("#" + id);
    const showMsg = (text, kind = "info") => {
      const box = $("enqMsg");
      if (!box) return;
      box.textContent = text || "";
      box.className = "enq-msg" + (kind ? " is-" + kind : "");
    };

    const optHtml = (list, valKey, labelFn, selectedVal, placeholder = "Select...") => {
      const sel = String(selectedVal ?? "");
      return `<option value="">${esc(placeholder)}</option>` + (list || []).map((row) => {
        const v = String(row[valKey] ?? "");
        return `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(labelFn(row))}</option>`;
      }).join("");
    };

    const masterOpts = (key, selectedVal, placeholder = "Select...") => {
      const def = MASTER_DEFS.find(m => m.key === key);
      if (!def) return `<option value="">${esc(placeholder)}</option>`;
      const list = (state.masters[key] || []).filter(r => r.status === "Active" || String(r[def.pk]) === String(selectedVal ?? ""));
      return optHtml(list, def.pk, r => r.master_name + (r.status !== "Active" ? " (Inactive)" : ""), selectedVal, placeholder);
    };

    const formCodeOf = (id) => {
      const row = (state.masters.physical_forms || []).find(r => String(r.physical_form_id) === String(id || ""));
      return String(row?.master_code || "").toUpperCase();
    };

    const ctrl = (id, label, inputHtml, spanClass = "") => `
      <div class="enq-field${spanClass ? " " + spanClass : ""}">
        <label for="${id}">${label}</label>
        ${inputHtml}
      </div>`;

    const txt = (id, name, val, opts = {}) => {
      const ac = opts.ac || "off";
      const attr = opts.arr ? `data-arr="${opts.arr}" data-i="${opts.i}" data-k="${opts.k}"` : `data-f="${opts.f || name}"`;
      return `<input id="${id}" name="${name}" type="${opts.type || "text"}" autocomplete="${ac}" class="enq-input" ${attr} value="${esc(val ?? "")}"${opts.ph ? ` placeholder="${esc(opts.ph)}"` : ""}${opts.min !== undefined ? ` min="${opts.min}"` : ""}${opts.step !== undefined ? ` step="${opts.step}"` : ""}${opts.maxlength ? ` maxlength="${opts.maxlength}"` : ""}${opts.ro ? " readonly" : ""}${opts.rerender ? ' data-rerender="1"' : ""}>`;
    };

    const sel = (id, name, optionsHtml, opts = {}) => {
      const attr = opts.arr ? `data-arr="${opts.arr}" data-i="${opts.i}" data-k="${opts.k}"` : `data-f="${opts.f || name}"`;
      return `<select id="${id}" name="${name}" autocomplete="off" class="enq-select" ${attr}${opts.rerender ? ' data-rerender="1"' : ""}>${optionsHtml}</select>`;
    };

    const area = (id, name, val, opts = {}) => {
      const attr = opts.arr ? `data-arr="${opts.arr}" data-i="${opts.i}" data-k="${opts.k}"` : `data-f="${opts.f || name}"`;
      return `<textarea id="${id}" name="${name}" autocomplete="${opts.ac || "off"}" class="enq-textarea" ${attr}${opts.ph ? ` placeholder="${esc(opts.ph)}"` : ""}>${esc(val ?? "")}</textarea>`;
    };

    const chk = (id, name, label, checked, opts = {}) => {
      const attr = opts.arr ? `data-arr-b="${opts.arr}" data-i="${opts.i}" data-k="${opts.k}"` : `data-fb="${opts.f || name}"`;
      return `<label class="enq-check-label" for="${id}"><input id="${id}" name="${name}" type="checkbox" autocomplete="off" ${attr}${checked ? " checked" : ""}> ${esc(label)}</label>`;
    };

    const secWrap = (key, title, sub, toneClass, innerHtml) => `
      <details class="enq-section ${toneClass}" id="enqSec${key}" data-sec="${key}"${state.openSections.has(key) ? " open" : ""}>
        <summary>
          <span class="enq-sec-title"><span class="enq-sec-badge">${key}</span> ${esc(title)}</span>
          <span class="enq-sec-sub">${esc(sub)}</span>
        </summary>
        <div class="enq-sec-body">${innerHtml}</div>
      </details>`;

    function syncEnquiryGroupTabs() {
      host.querySelectorAll("[data-enq-group]").forEach(b => {
        const active = b.dataset.enqGroup === state.activeGroup;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      host.querySelectorAll("[data-enq-panel]").forEach(p => { p.hidden = p.dataset.enqPanel !== state.activeGroup; });
    }

    function switchEnquiryGroup(group) {
      if (!["01", "02", "03", "04", "05"].includes(group)) return;
      state.activeGroup = group;
      syncEnquiryGroupTabs();
      const active = host.querySelector(`[data-enq-panel="${group}"]`);
      if (active) active.scrollTop = 0;
    }

    function switchMainTab(tab) {
      state.mainTab = tab;
      host.querySelector(".enq-root")?.classList.toggle("is-form-active", tab === "form");
      host.querySelectorAll("[data-enq-main]").forEach(b => {
        const on = b.dataset.enqMain === tab;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", String(on));
      });
      $("enqViewRegister").hidden = tab !== "register";
      $("enqViewForm").hidden = tab !== "form";
      $("enqViewMasters").hidden = tab !== "masters";
      if (tab === "register") loadRegister();
      if (tab === "form") renderEntryForm();
      if (tab === "masters") { renderMasterForm(); loadMasterAdmin(); }
    }

    async function loadReferenceData() {
      const jobs = MASTER_DEFS.map(async (m) => {
        try {
          const r = await api(`/api/enq/masters/${m.key}?include_inactive=true`);
          state.masters[m.key] = r?.records || [];
        } catch { state.masters[m.key] = []; }
      });
      jobs.push(
        api("/api/leads/search?q=").then(r => { state.leads = r?.leads || []; }).catch(() => { state.leads = []; }),
        api("/api/cst/customers").then(r => { state.customers = r?.customers || []; }).catch(() => { state.customers = []; }),
        api("/api/lead-sources").then(r => { state.leadSources = r?.sources || r?.leadSources || []; }).catch(() => { state.leadSources = []; }),
        api("/api/lead-channels").then(r => { state.channels = r?.channels || []; }).catch(() => { state.channels = []; }),
        api("/api/employees").then(r => { state.employees = r?.employees || []; }).catch(() => { state.employees = []; }),
        api("/api/crm/assignment-branches").then(r => { state.branches = r?.branches || []; }).catch(() => { state.branches = []; })
      );
      await Promise.all(jobs);
      const ft = $("enqFilterType");
      if (ft) ft.innerHTML = masterOpts("enquiry_types", ft.value, "All Types");
    }

    // ---------- SCREEN 01: REGISTER ----------
    async function loadRegister() {
      const q = ($("enqSearchInput")?.value || "").trim();
      const status = ($("enqFilterStatus")?.value || "").trim();
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      const tbody = $("enqRegBody");
      tbody.innerHTML = `<tr><td colspan="14" class="enq-empty">Loading enquiries...</td></tr>`;
      try {
        const res = await api("/api/enq/enquiries" + (params.toString() ? "?" + params.toString() : ""));
        state.enquiries = res?.enquiries || [];
        state.page = 1;
        renderRegisterTable();
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="14" class="enq-empty">${esc(err.message || "Failed to load enquiries.")}</td></tr>`;
      }
    }

    function renderRegisterTable() {
      const tbody = $("enqRegBody");
      const typeFilter = $("enqFilterType")?.value || "";
      let list = state.enquiries.filter(r => !typeFilter || String(r.enquiry_type_id || "") === String(typeFilter));
      const [sk, sd] = ($("enqSortBy")?.value || "enquiry_id:desc").split(":");
      list = [...list].sort((a, b) => {
        const av = a[sk] ?? "";
        const bv = b[sk] ?? "";
        const cmp = (typeof av === "number" || (!Number.isNaN(Number(av)) && !Number.isNaN(Number(bv)) && av !== "" && bv !== ""))
          ? Number(av) - Number(bv)
          : String(av).localeCompare(String(bv));
        return sd === "asc" ? cmp : -cmp;
      });
      $("enqRegCount").textContent = String(list.length);
      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="14" class="enq-empty">No enquiries match your filters. Click “+ New Enquiry” to create one.</td></tr>`;
        $("enqRegPager").innerHTML = "";
        return;
      }
      const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
      state.page = Math.min(state.page, totalPages);
      const slice = list.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
      tbody.innerHTML = slice.map(r => {
        const badgeCls = r.is_draft ? "is-draft" : "is-open";
        const modStr = r.modified_at ? String(r.modified_at).slice(0, 10) : "—";
        return `
          <tr>
            <td><button type="button" class="enq-link-btn" data-enq-open="${esc(r.enquiry_id)}">${esc(r.enquiry_number || ("#" + r.enquiry_id))}</button></td>
            <td>${esc(String(r.enquiry_date || r.created_at || "").slice(0, 10) || "—")}</td>
            <td>${esc(r.linked_lead_code || r.customer_code || "—")}</td>
            <td><strong>${esc(r.customer_name || "—")}</strong></td>
            <td>${esc(r.contact_person || "—")}</td>
            <td>${esc(r.mobile || "—")}</td>
            <td>${esc(r.enquiry_type_name || r.load_type_code || "—")}</td>
            <td>${esc(r.cargo_category_name || r.commodity_name || "—")}</td>
            <td>${esc(r.origin_display || r.from_city || r.from_pincode || "—")}</td>
            <td>${esc(r.destination_display || r.to_city || r.to_pincode || "—")}</td>
            <td>${esc(r.handled_by_name || r.handled_by_emp_id || "—")}</td>
            <td><span class="enq-badge ${badgeCls}">${esc(r.is_draft ? "Draft" : (r.enquiry_status || "Open"))}</span>${r.hazardous_goods ? ` <span class="enq-badge is-haz">HAZ</span>` : ""}</td>
            <td>${esc(modStr)}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="enq-btn is-sm" data-enq-view="${esc(r.enquiry_id)}">View</button>
              <button type="button" class="enq-btn is-sm is-primary" data-enq-open="${esc(r.enquiry_id)}">Edit</button>
            </td>
          </tr>`;
      }).join("");
      tbody.querySelectorAll("[data-enq-open]").forEach(b => b.addEventListener("click", () => openEnquiry(b.dataset.enqOpen, false)));
      tbody.querySelectorAll("[data-enq-view]").forEach(b => b.addEventListener("click", () => openEnquiry(b.dataset.enqView, true)));
      $("enqRegPager").innerHTML = `
        <span>Showing ${slice.length} of ${list.length} records (Page ${state.page} of ${totalPages})</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="enq-btn is-sm" id="enqPgPrev"${state.page <= 1 ? " disabled" : ""}>← Prev</button>
          <button type="button" class="enq-btn is-sm" id="enqPgNext"${state.page >= totalPages ? " disabled" : ""}>Next →</button>
        </div>`;
      $("enqPgPrev")?.addEventListener("click", () => { if (state.page > 1) { state.page--; renderRegisterTable(); } });
      $("enqPgNext")?.addEventListener("click", () => { if (state.page < totalPages) { state.page++; renderRegisterTable(); } });
    }

    async function openEnquiry(id, viewOnly) {
      try {
        showMsg("Loading enquiry...", "info");
        await loadReferenceData();
        const res = await api(`/api/enq/enquiries/${encodeURIComponent(id)}`);
        const e = res?.enquiry;
        if (!e) throw new Error("Enquiry not found.");
        state.form = {
          ...defaultForm(),
          ...e,
          subject_type: e.subject_type || e.source_type || (e.lead_id ? "lead" : "customer"),
          pickup_locations: Array.isArray(e.pickup_locations) && e.pickup_locations.length ? e.pickup_locations : [emptyPickup()],
          delivery_locations: Array.isArray(e.delivery_locations) && e.delivery_locations.length ? e.delivery_locations : [emptyDelivery()],
          cargo_items: Array.isArray(e.cargo_items) && e.cargo_items.length ? e.cargo_items : [emptyCargo()],
          hazardous_assessments: Array.isArray(e.hazardous_assessments) ? e.hazardous_assessments : [],
          equipment_requirements: Array.isArray(e.equipment_requirements) ? e.equipment_requirements : [],
          documents: Array.isArray(e.documents) ? e.documents : []
        };
        showMsg("", "");
        if (viewOnly) {
          openSummaryModal(state.form);
          return;
        }
        $("enqFormKicker").textContent = "ENQ-01 · SCREEN 02 · EDITING " + (e.enquiry_number || ("#" + e.enquiry_id));
        $("enqFormTitle").textContent = `${e.customer_name || e.company_name || "Enquiry"} · ${e.enquiry_number || ("#" + e.enquiry_id)}`;
        $("enqSaveBtn").textContent = "Update Enquiry";
        state.activeGroup = "01";
        switchMainTab("form");
      } catch (err) {
        showMsg(err.message || "Could not open enquiry.", "error");
      }
    }

    function openSummaryModal(f) {
      const m = $("enqViewModal");
      $("enqModalTitle").textContent = `Enquiry Summary · ${f.enquiry_number || "Unsaved"}`;
      const items = [
        ["Enquiry Date", String(f.enquiry_date || "").slice(0, 10) || "—"],
        ["Status", f.is_draft ? "Draft" : (f.enquiry_status || "Open")],
        ["Version", "v" + (f.enquiry_version || 1)],
        ["Company Name", f.company_name || f.customer_name || "—"],
        ["Contact Person", f.contact_person || "—"],
        ["Contact Number", f.mobile || "—"],
        ["Commodity", f.commodity_name || "—"],
        ["Cargo Items", String((f.cargo_items || []).length)],
        ["Hazardous Assessments", String((f.hazardous_assessments || []).length)],
        ["Pickup Locations", String((f.pickup_locations || []).length)],
        ["Delivery Locations", String((f.delivery_locations || []).length)],
        ["Documents", String((f.documents || []).length)]
      ];
      $("enqModalBody").innerHTML = `<div class="enq-summary-grid">${items.map(([k, v]) => `<div class="enq-summary-item"><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join("")}</div>`;
      m.hidden = false;
    }

    // ---------- SCREEN 02: COMPLETE A–L ENTRY FORM ----------
    function renderEntryForm() {
      const f = state.form;
      const formEl = $("enqEntryForm");
      if (!formEl) return;

      const secA = secWrap("A", "Enquiry Identification & Customer Information", "Auto-fetches Lead details; optional Business Profile ID", "", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqSubjectType", "Party Type", sel("enqSubjectType", "subject_type", `<option value="lead"${f.subject_type === "lead" ? " selected" : ""}>Lead (Recommended)</option><option value="customer"${f.subject_type === "customer" ? " selected" : ""}>Existing Customer</option>`, { rerender: true }))}
          ${f.subject_type === "lead"
            ? ctrl("enqLeadId", 'Lead ID (Search Existing) <span class="enq-req">*</span>', sel("enqLeadId", "lead_id", optHtml(state.leads, "lead_id", l => `${l.lead_code || l.lead_id} · ${l.company_name || l.contact_person_name || ""}`, f.lead_id, "Select Existing Lead"), { rerender: false }))
            : ctrl("enqCustomerId", 'Customer (CST-01) <span class="enq-req">*</span>', sel("enqCustomerId", "customer_id", optHtml(state.customers, "customer_id", c => `${c.customer_code || c.customer_id} · ${c.customer_name}`, f.customer_id, "Select Customer"), { rerender: false }))}
          ${ctrl("enqEnquiryNumber", "Enquiry ID (Auto)", txt("enqEnquiryNumber", "enquiry_number", f.enquiry_number || "Auto-generated on Save", { ro: true }))}
          ${ctrl("enqEnquiryDate", "Enquiry Date (Auto)", txt("enqEnquiryDate", "enquiry_date", String(f.enquiry_date || "").slice(0, 10), { type: "date", ro: true }))}
          ${ctrl("enqLeadSourceId", "Enquiry Source (Master)", sel("enqLeadSourceId", "lead_source_id", optHtml(state.leadSources, "source_id", s => s.source_name, f.lead_source_id, "Select Source")))}
          ${ctrl("enqChannelId", "Lead Channel", sel("enqChannelId", "lead_channel_id", optHtml(state.channels, "channel_id", c => c.channel_name, f.lead_channel_id, "Select Channel")))}
          ${ctrl("enqTypeId", "Enquiry Type (Master)", sel("enqTypeId", "enquiry_type_id", masterOpts("enquiry_types", f.enquiry_type_id)))}
          ${ctrl("enqBusinessProfileId", "Business Profile ID (Optional)", txt("enqBusinessProfileId", "business_profile_id", f.business_profile_id, { ph: "Optional — leave blank if none" }))}
          ${ctrl("enqCompanyName", "Company Name (Auto-fetch)", txt("enqCompanyName", "company_name", f.company_name || f.customer_name, { ac: "organization", ph: "Auto-filled from Lead/Customer" }), "is-span-2")}
          ${ctrl("enqContactPerson", "Contact Person", txt("enqContactPerson", "contact_person", f.contact_person, { ac: "name" }))}
          ${ctrl("enqContactNumber", "Contact Number", txt("enqContactNumber", "mobile", f.mobile, { type: "tel", ac: "tel" }))}
          ${ctrl("enqHandledByEmp", "Enquiry Handled By (Employee Master)", sel("enqHandledByEmp", "handled_by_employee_id", optHtml(state.employees, "employee_id", e => `${e.employee_name} (${e.employee_code || ""})`, f.handled_by_employee_id)))}
          ${ctrl("enqAssignedBranch", "Assigned Branch", sel("enqAssignedBranch", "assigned_branch_id", optHtml(state.branches, "branch_id", b => `${b.branch_name} (${b.branch_code || ""})`, f.assigned_branch_id)))}
          ${ctrl("enqCustRefNo", "Customer Reference Number", txt("enqCustRefNo", "customer_reference_no", f.customer_reference_no, { ph: "RFQ / PO / Mail ref" }))}
          ${ctrl("enqCommodityName", 'Primary Goods / Commodity <span class="enq-req">*</span>', txt("enqCommodityName", "commodity_name", f.commodity_name, { ph: "e.g., Steel Coils, Paint Drums" }))}
        </div>
        <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="enq-btn is-sm is-primary" id="enqToggleQuickLead">+ New Lead (Quick Create)</button>
          <span class="enq-help">Creates a minimum Lead record only and links its ID to this Enquiry. Never auto-creates Customer Master or Business Profile.</span>
        </div>
        <div class="enq-quick-lead-box" id="enqQuickLeadBox" hidden>
          <div class="enq-grid is-cols-4">
            ${ctrl("enqQLCompany", 'New Lead Company <span class="enq-req">*</span>', `<input id="enqQLCompany" name="quickLeadCompany" type="text" autocomplete="organization" class="enq-input" placeholder="Company Name">`)}
            ${ctrl("enqQLPerson", 'Contact Person <span class="enq-req">*</span>', `<input id="enqQLPerson" name="quickLeadPerson" type="text" autocomplete="name" class="enq-input" placeholder="Full Name">`)}
            ${ctrl("enqQLPhone", 'Contact Number <span class="enq-req">*</span>', `<input id="enqQLPhone" name="quickLeadPhone" type="tel" autocomplete="tel" class="enq-input" placeholder="Phone Number">`)}
            ${ctrl("enqQLAddress", "Address (Optional)", `<input id="enqQLAddress" name="quickLeadAddress" type="text" autocomplete="street-address" class="enq-input" placeholder="City / Address">`)}
          </div>
          <div style="margin-top:10px;display:flex;gap:8px;">
            <button type="button" class="enq-btn is-sm is-success" id="enqQLSaveBtn">Create &amp; Link Lead</button>
            <button type="button" class="enq-btn is-sm" id="enqQLCancelBtn">Close</button>
          </div>
        </div>`);

      const secB = secWrap("B", "Goods / Cargo Details & Independent Hazardous Assessment", "Conditional B2–B6 sections by Physical Form + B7 Hazmat", "is-teal", `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <strong>B1–B6 · Cargo Items (${f.cargo_items.length})</strong>
          <button type="button" class="enq-btn is-sm is-primary" id="enqAddCargo">+ Add Cargo Item</button>
        </div>
        ${f.cargo_items.map((c, i) => {
          const fc = formCodeOf(c.physical_form_id);
          return `
          <div class="enq-item-card">
            <div class="enq-item-head">
              <strong>Cargo Item #${i + 1}${fc ? " · " + esc(fc) : ""}</strong>
              ${f.cargo_items.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-cargo="${i}">Remove</button>` : ""}
            </div>
            <div class="enq-grid is-cols-4">
              ${ctrl(`enqCiNog${i}`, "Nature of Goods", sel(`enqCiNog${i}`, `cargo_nog_${i}`, masterOpts("nature_of_goods", c.nature_of_goods_id), { arr: "cargo_items", i, k: "nature_of_goods_id" }))}
              ${ctrl(`enqCiName${i}`, 'Goods Name <span class="enq-req">*</span>', txt(`enqCiName${i}`, `cargo_name_${i}`, c.item_name, { arr: "cargo_items", i, k: "item_name" }))}
              ${ctrl(`enqCiCat${i}`, "Goods Category", sel(`enqCiCat${i}`, `cargo_cat_${i}`, masterOpts("goods_categories", c.goods_category_id), { arr: "cargo_items", i, k: "goods_category_id" }))}
              ${ctrl(`enqCiCls${i}`, "Cargo Classification", sel(`enqCiCls${i}`, `cargo_cls_${i}`, optHtml([{ v: "ORDINARY", l: "Ordinary Cargo" }, { v: "SPECIAL", l: "Special Cargo" }, { v: "HAZARDOUS", l: "Hazardous Cargo" }], "v", r => r.l, c.cargo_classification), { arr: "cargo_items", i, k: "cargo_classification", rerender: true }))}
              ${ctrl(`enqCiForm${i}`, "Physical Form", sel(`enqCiForm${i}`, `cargo_form_${i}`, masterOpts("physical_forms", c.physical_form_id), { arr: "cargo_items", i, k: "physical_form_id", rerender: true }))}
              ${ctrl(`enqCiHand${i}`, "Cargo Handling Type", sel(`enqCiHand${i}`, `cargo_hand_${i}`, optHtml(["PACKAGED", "LOOSE", "BULK", "SPECIAL_CONTAINER"].map(x => ({ v: x })), "v", r => r.v.replace(/_/g, " "), c.cargo_handling_type), { arr: "cargo_items", i, k: "cargo_handling_type", rerender: true }))}
              ${ctrl(`enqCiVal${i}`, "Goods Value", txt(`enqCiVal${i}`, `cargo_val_${i}`, c.goods_value, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "goods_value" }))}
              ${ctrl(`enqCiDesc${i}`, "Goods Description", txt(`enqCiDesc${i}`, `cargo_desc_${i}`, c.cargo_description, { arr: "cargo_items", i, k: "cargo_description" }))}
              <div class="enq-field">${chk(`enqCiSpc${i}`, `cargo_spc_${i}`, "Special Handling Required", c.special_handling_required, { arr: "cargo_items", i, k: "special_handling_required" })}</div>
              <div class="enq-field">${chk(`enqCiHaz${i}`, `cargo_haz_${i}`, "Hazardous Cargo (All Forms)", c.is_hazardous, { arr: "cargo_items", i, k: "is_hazardous" })}</div>
              ${ctrl(`enqCiRem${i}`, "Cargo Remarks", txt(`enqCiRem${i}`, `cargo_rem_${i}`, c.remarks, { arr: "cargo_items", i, k: "remarks" }), "is-span-2")}
            </div>
            ${fc === "SOLID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B2 · Solid Goods Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqSldPkg${i}`, "Packaging Type", sel(`enqSldPkg${i}`, `sld_pkg_${i}`, masterOpts("packaging_types", c.packaging_type_id), { arr: "cargo_items", i, k: "packaging_type_id" }))}
              ${ctrl(`enqSldCnt${i}`, "Number of Packages", txt(`enqSldCnt${i}`, `sld_cnt_${i}`, c.package_count, { type: "number", min: 0, arr: "cargo_items", i, k: "package_count" }))}
              ${ctrl(`enqSldQty${i}`, "Total Cargo Quantity", txt(`enqSldQty${i}`, `sld_qty_${i}`, c.quantity, { type: "number", min: 0, step: "0.001", arr: "cargo_items", i, k: "quantity" }))}
              ${ctrl(`enqSldUnit${i}`, "Quantity Unit", sel(`enqSldUnit${i}`, `sld_unit_${i}`, masterOpts("quantity_units", c.quantity_unit_id), { arr: "cargo_items", i, k: "quantity_unit_id" }))}
              ${ctrl(`enqSldWt${i}`, "Approx Gross Weight (KG)", txt(`enqSldWt${i}`, `sld_wt_${i}`, c.gross_weight_kg, { type: "number", min: 0, step: "0.001", arr: "cargo_items", i, k: "gross_weight_kg" }))}
              ${ctrl(`enqSldL${i}`, "Length", txt(`enqSldL${i}`, `sld_l_${i}`, c.length_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "length_val" }))}
              ${ctrl(`enqSldW${i}`, "Width", txt(`enqSldW${i}`, `sld_w_${i}`, c.width_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "width_val" }))}
              ${ctrl(`enqSldH${i}`, "Height", txt(`enqSldH${i}`, `sld_h_${i}`, c.height_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "height_val" }))}
              ${ctrl(`enqSldDu${i}`, "Dimension Unit", sel(`enqSldDu${i}`, `sld_du_${i}`, optHtml(["ft", "in", "cm", "m"].map(x => ({ v: x })), "v", r => r.v, c.dimension_unit || "ft"), { arr: "cargo_items", i, k: "dimension_unit" }))}
              <div class="enq-field">${chk(`enqSldStk${i}`, `sld_stk_${i}`, "Stackable Cargo", c.is_stackable, { arr: "cargo_items", i, k: "is_stackable" })}</div>
              <div class="enq-field">${chk(`enqSldFrg${i}`, `sld_frg_${i}`, "Fragile Cargo", c.is_fragile, { arr: "cargo_items", i, k: "is_fragile" })}</div>
              ${ctrl(`enqSldIns${i}`, "Loading Instructions", txt(`enqSldIns${i}`, `sld_ins_${i}`, c.handling_instructions, { arr: "cargo_items", i, k: "handling_instructions" }))}
            </div></div>` : ""}
            ${fc === "PACKAGED_LIQUID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B3 · Packaged Liquid Cargo Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqPlCat${i}`, "Liquid Category", txt(`enqPlCat${i}`, `pl_cat_${i}`, c.liquid_category, { arr: "cargo_items", i, k: "liquid_category" }))}
              ${ctrl(`enqPlPkg${i}`, "Packaging Type", sel(`enqPlPkg${i}`, `pl_pkg_${i}`, masterOpts("packaging_types", c.packaging_type_id), { arr: "cargo_items", i, k: "packaging_type_id" }))}
              ${ctrl(`enqPlCnt${i}`, "Number of Containers", txt(`enqPlCnt${i}`, `pl_cnt_${i}`, c.container_count, { type: "number", min: 0, arr: "cargo_items", i, k: "container_count" }))}
              ${ctrl(`enqPlCap${i}`, "Capacity Per Container", txt(`enqPlCap${i}`, `pl_cap_${i}`, c.container_capacity, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "container_capacity" }))}
              ${ctrl(`enqPlCapU${i}`, "Capacity Unit", sel(`enqPlCapU${i}`, `pl_capu_${i}`, masterOpts("quantity_units", c.container_capacity_unit_id), { arr: "cargo_items", i, k: "container_capacity_unit_id" }))}
              ${ctrl(`enqPlTot${i}`, "Total Liquid Quantity", txt(`enqPlTot${i}`, `pl_tot_${i}`, c.total_liquid_quantity, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "total_liquid_quantity" }))}
              ${ctrl(`enqPlMat${i}`, "Container Material", txt(`enqPlMat${i}`, `pl_mat_${i}`, c.container_material, { arr: "cargo_items", i, k: "container_material", ph: "HDPE / MS / Tin" }))}
              ${ctrl(`enqPlWt${i}`, "Approx Gross Weight (KG)", txt(`enqPlWt${i}`, `pl_wt_${i}`, c.gross_weight_kg, { type: "number", min: 0, step: "0.001", arr: "cargo_items", i, k: "gross_weight_kg" }))}
              <div class="enq-field">${chk(`enqPlLk${i}`, `pl_lk_${i}`, "Leakage Sensitive", c.leakage_sensitive, { arr: "cargo_items", i, k: "leakage_sensitive" })}</div>
              ${ctrl(`enqPlIns${i}`, "Handling / Loading Instructions", txt(`enqPlIns${i}`, `pl_ins_${i}`, c.handling_instructions, { arr: "cargo_items", i, k: "handling_instructions" }), "is-span-2")}
            </div></div>` : ""}
            ${fc === "BULK_LIQUID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B4 · Bulk Liquid Tanker Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqBlCat${i}`, "Liquid Category", txt(`enqBlCat${i}`, `bl_cat_${i}`, c.liquid_category, { arr: "cargo_items", i, k: "liquid_category" }))}
              ${ctrl(`enqBlCap${i}`, "Tanker Capacity (KL)", txt(`enqBlCap${i}`, `bl_cap_${i}`, c.tanker_capacity_kl, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "tanker_capacity_kl" }))}
              ${ctrl(`enqBlCnt${i}`, "Number of Tankers", txt(`enqBlCnt${i}`, `bl_cnt_${i}`, c.tanker_count, { type: "number", min: 0, arr: "cargo_items", i, k: "tanker_count" }))}
              ${ctrl(`enqBlMat${i}`, "Tanker Material Req.", txt(`enqBlMat${i}`, `bl_mat_${i}`, c.tanker_material_requirement, { arr: "cargo_items", i, k: "tanker_material_requirement", ph: "SS316 / MS / Lined" }))}
              <div class="enq-field">${chk(`enqBlCmp${i}`, `bl_cmp_${i}`, "Compartment Required", c.compartment_required, { arr: "cargo_items", i, k: "compartment_required" })}</div>
              ${ctrl(`enqBlCmpN${i}`, "Compartment Count", txt(`enqBlCmpN${i}`, `bl_cmpn_${i}`, c.compartment_count, { type: "number", min: 0, arr: "cargo_items", i, k: "compartment_count" }))}
              <div class="enq-field">${chk(`enqBlLf${i}`, `bl_lf_${i}`, "Loading Facility Available", c.loading_facility_available, { arr: "cargo_items", i, k: "loading_facility_available" })}</div>
              <div class="enq-field">${chk(`enqBlUf${i}`, `bl_uf_${i}`, "Unloading Facility Available", c.unloading_facility_available, { arr: "cargo_items", i, k: "unloading_facility_available" })}</div>
              <div class="enq-field">${chk(`enqBlPmp${i}`, `bl_pmp_${i}`, "Pumping Requirement", c.pumping_requirement, { arr: "cargo_items", i, k: "pumping_requirement" })}</div>
              <div class="enq-field">${chk(`enqBlTmp${i}`, `bl_tmp_${i}`, "Temperature Control Req.", c.temperature_control_required, { arr: "cargo_items", i, k: "temperature_control_required" })}</div>
              ${ctrl(`enqBlHose${i}`, "Hose / Connection Req.", txt(`enqBlHose${i}`, `bl_hose_${i}`, c.hose_connection_requirement, { arr: "cargo_items", i, k: "hose_connection_requirement" }))}
              ${ctrl(`enqBlComp${i}`, "Product Compatibility", txt(`enqBlComp${i}`, `bl_comp_${i}`, c.product_compatibility_notes, { arr: "cargo_items", i, k: "product_compatibility_notes" }))}
            </div></div>` : ""}
            ${fc === "GASEOUS" ? `<div class="enq-cond-box"><p class="enq-cond-title">B5 · Gaseous Cargo Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqGsCat${i}`, "Gas Category", txt(`enqGsCat${i}`, `gs_cat_${i}`, c.gas_category, { arr: "cargo_items", i, k: "gas_category" }))}
              ${ctrl(`enqGsFrm${i}`, "Storage Form", sel(`enqGsFrm${i}`, `gs_frm_${i}`, optHtml(["COMPRESSED", "LIQUEFIED", "CRYOGENIC", "DISSOLVED"].map(x => ({ v: x })), "v", r => r.v, c.gas_storage_form), { arr: "cargo_items", i, k: "gas_storage_form" }))}
              ${ctrl(`enqGsCnt${i}`, "Number of Cylinders", txt(`enqGsCnt${i}`, `gs_cnt_${i}`, c.cylinder_count, { type: "number", min: 0, arr: "cargo_items", i, k: "cylinder_count" }))}
              ${ctrl(`enqGsCap${i}`, "Cylinder Capacity", txt(`enqGsCap${i}`, `gs_cap_${i}`, c.cylinder_capacity, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "cylinder_capacity" }))}
              ${ctrl(`enqGsCapU${i}`, "Capacity Unit", sel(`enqGsCapU${i}`, `gs_capu_${i}`, masterOpts("quantity_units", c.cylinder_capacity_unit_id), { arr: "cargo_items", i, k: "cylinder_capacity_unit_id" }))}
              ${ctrl(`enqGsPrs${i}`, "Pressure Rating (Bar)", txt(`enqGsPrs${i}`, `gs_prs_${i}`, c.pressure_rating_bar, { type: "number", min: 0, step: "0.1", arr: "cargo_items", i, k: "pressure_rating_bar" }))}
              ${ctrl(`enqGsVeh${i}`, "Special Vehicle Req.", txt(`enqGsVeh${i}`, `gs_veh_${i}`, c.special_vehicle_requirement, { arr: "cargo_items", i, k: "special_vehicle_requirement" }), "is-span-2")}
            </div></div>` : ""}
            ${fc === "SEMI_SOLID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B6 · Semi-Solid Cargo Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqSsPkg${i}`, "Packaging / Storage Type", sel(`enqSsPkg${i}`, `ss_pkg_${i}`, masterOpts("packaging_types", c.packaging_type_id), { arr: "cargo_items", i, k: "packaging_type_id" }))}
              ${ctrl(`enqSsLm${i}`, "Loading Method", txt(`enqSsLm${i}`, `ss_lm_${i}`, c.loading_method, { arr: "cargo_items", i, k: "loading_method" }))}
              ${ctrl(`enqSsUm${i}`, "Unloading Method", txt(`enqSsUm${i}`, `ss_um_${i}`, c.unloading_method, { arr: "cargo_items", i, k: "unloading_method" }))}
              ${ctrl(`enqSsVis${i}`, "Viscosity Grade", txt(`enqSsVis${i}`, `ss_vis_${i}`, c.viscosity_grade, { arr: "cargo_items", i, k: "viscosity_grade" }))}
              ${ctrl(`enqSsTmp${i}`, "Storage Temp (°C)", txt(`enqSsTmp${i}`, `ss_tmp_${i}`, c.storage_temperature_c, { type: "number", step: "0.1", arr: "cargo_items", i, k: "storage_temperature_c" }))}
              <div class="enq-field">${chk(`enqSsTc${i}`, `ss_tc_${i}`, "Temperature Control Req.", c.temperature_control_required, { arr: "cargo_items", i, k: "temperature_control_required" })}</div>
              ${ctrl(`enqSsIns${i}`, "Handling Instructions", txt(`enqSsIns${i}`, `ss_ins_${i}`, c.handling_instructions, { arr: "cargo_items", i, k: "handling_instructions" }), "is-span-2")}
            </div></div>` : ""}
          </div>`;
        }).join("")}
        <div class="enq-cond-box" style="border-color:#dc2626;background:#fffafb;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            ${chk("enqHazardousGoods", "hazardous_goods", "B7 · Hazardous Goods = Yes (Independent of Physical Form)", f.hazardous_goods)}
            ${f.hazardous_goods ? `<button type="button" class="enq-btn is-sm is-danger" id="enqAddHazard">+ Add Hazardous Assessment</button>` : ""}
          </div>
          ${f.hazardous_goods ? f.hazardous_assessments.map((h, i) => `
            <div class="enq-item-card is-hazard">
              <div class="enq-item-head"><strong>Hazard Assessment #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-hazard="${i}">Remove</button></div>
              <div class="enq-grid is-cols-4">
                ${ctrl(`enqHzProd${i}`, "Hazardous Product Name", txt(`enqHzProd${i}`, `hz_prod_${i}`, h.hazardous_product_name, { arr: "hazardous_assessments", i, k: "hazardous_product_name" }))}
                ${ctrl(`enqHzCls${i}`, 'Hazard Class (UN) <span class="enq-req">*</span>', sel(`enqHzCls${i}`, `hz_cls_${i}`, masterOpts("hazard_classifications", h.hazard_class_id), { arr: "hazardous_assessments", i, k: "hazard_class_id" }))}
                ${ctrl(`enqHzUn${i}`, "UN Number", txt(`enqHzUn${i}`, `hz_un_${i}`, h.un_number, { arr: "hazardous_assessments", i, k: "un_number", ph: "e.g., UN1263" }))}
                ${ctrl(`enqHzPsn${i}`, "Proper Shipping Name", txt(`enqHzPsn${i}`, `hz_psn_${i}`, h.proper_shipping_name, { arr: "hazardous_assessments", i, k: "proper_shipping_name" }))}
                ${ctrl(`enqHzSub${i}`, "Subsidiary Risk", txt(`enqHzSub${i}`, `hz_sub_${i}`, h.subsidiary_risk, { arr: "hazardous_assessments", i, k: "subsidiary_risk" }))}
                ${ctrl(`enqHzPg${i}`, "Packing Group", sel(`enqHzPg${i}`, `hz_pg_${i}`, optHtml(["I", "II", "III", "NA"].map(x => ({ v: x })), "v", r => r.v, h.packing_group || "NA"), { arr: "hazardous_assessments", i, k: "packing_group" }))}
                ${ctrl(`enqHzFp${i}`, "Flash Point (°C)", txt(`enqHzFp${i}`, `hz_fp_${i}`, h.flash_point_celsius, { type: "number", step: "0.1", arr: "hazardous_assessments", i, k: "flash_point_celsius" }))}
                ${ctrl(`enqHzVs${i}`, "Verification Status", sel(`enqHzVs${i}`, `hz_vs_${i}`, optHtml(["Pending Verification", "Verified", "Rejected"].map(x => ({ v: x })), "v", r => r.v, h.verification_status || "Pending Verification"), { arr: "hazardous_assessments", i, k: "verification_status" }))}
                ${ctrl(`enqHzMsds${i}`, "SDS / MSDS Document URL", txt(`enqHzMsds${i}`, `hz_msds_${i}`, h.msds_file_url, { type: "url", arr: "hazardous_assessments", i, k: "msds_file_url", ph: "https://..." }))}
                ${ctrl(`enqHzEcn${i}`, "Emergency Contact", txt(`enqHzEcn${i}`, `hz_ecn_${i}`, h.emergency_contact_name, { ac: "name", arr: "hazardous_assessments", i, k: "emergency_contact_name" }))}
                ${ctrl(`enqHzEcp${i}`, "Emergency Phone", txt(`enqHzEcp${i}`, `hz_ecp_${i}`, h.emergency_contact_phone, { type: "tel", ac: "tel", arr: "hazardous_assessments", i, k: "emergency_contact_phone" }))}
                ${ctrl(`enqHzVrm${i}`, "Verification Remarks", txt(`enqHzVrm${i}`, `hz_vrm_${i}`, h.verification_remarks, { arr: "hazardous_assessments", i, k: "verification_remarks" }))}
              </div>
            </div>`).join("") : `<span class="enq-help">Keep unchecked for non-hazardous cargo. Works independently with Solid, Packaged Liquid, Bulk Liquid, Gaseous, and Semi-Solid.</span>`}
        </div>`);

      const secC = secWrap("C", "Vehicle Requirement", "Customer requirement only (separate from actual fleet allocation)", "", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqVehType", "Required Vehicle Type", sel("enqVehType", "vehicle_type_id", masterOpts("vehicle_types", f.vehicle_type_id)))}
          ${ctrl("enqVehCat", "Vehicle Category", txt("enqVehCat", "vehicle_category", f.vehicle_category, { ph: "HCV / MCV / LCV / Trailer" }))}
          ${ctrl("enqVehBody", "Body Type", sel("enqVehBody", "vehicle_body_type_id", masterOpts("vehicle_body_types", f.vehicle_body_type_id)))}
          ${ctrl("enqVehCnt", "Number of Vehicles", txt("enqVehCnt", "expected_vehicle_count", f.expected_vehicle_count, { type: "number", min: 1 }))}
          ${ctrl("enqBodyL", "Body Length (ft)", txt("enqBodyL", "body_length_ft", f.body_length_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqBodyW", "Body Width (ft)", txt("enqBodyW", "body_width_ft", f.body_width_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqBodyH", "Body Height (ft)", txt("enqBodyH", "body_height_ft", f.body_height_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqPayload", "Required Payload Capacity", txt("enqPayload", "required_payload_capacity", f.required_payload_capacity, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqPayloadUnit", "Payload Unit", sel("enqPayloadUnit", "payload_unit_id", masterOpts("quantity_units", f.payload_unit_id)))}
          ${ctrl("enqAxle", "Axle Configuration", txt("enqAxle", "axle_configuration", f.axle_configuration, { ph: "6 / 10 / 12 / 14 / 18 Wheeler" }))}
          ${ctrl("enqSpcBody", "Special Body Requirement", txt("enqSpcBody", "special_body_requirement", f.special_body_requirement), "is-span-2")}
          ${ctrl("enqVehEquip", "Equipment Requirement", txt("enqVehEquip", "vehicle_equipment_requirement", f.vehicle_equipment_requirement), "is-span-2")}
          ${ctrl("enqVehRem", "Special Vehicle Remarks", txt("enqVehRem", "vehicle_remarks", f.vehicle_remarks), "is-span-2")}
        </div>`);

      const secD = secWrap("D", "Pickup & Delivery Information (1:N Child Records)", "Separate database record for each pickup & delivery point", "is-green", `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          ${chk("enqMultiPickup", "multiple_pickup_points", "Multiple Pickup Points = Yes", f.multiple_pickup_points)}
          ${f.multiple_pickup_points ? `<button type="button" class="enq-btn is-sm is-primary" id="enqAddPickup">+ Add Pickup Point</button>` : ""}
        </div>
        ${f.pickup_locations.map((p, i) => `
          <div class="enq-item-card">
            <div class="enq-item-head"><strong>Pickup Point #${i + 1}${i === 0 ? " (Primary)" : ""}</strong>${f.pickup_locations.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-pickup="${i}">Remove</button>` : ""}</div>
            <div class="enq-grid is-cols-4">
              ${ctrl(`enqPkPin${i}`, 'Pickup PIN Code <span class="enq-req">*</span>', txt(`enqPkPin${i}`, `pickup_pin_${i}`, p.pin_code, { ac: "postal-code", maxlength: 6, arr: "pickup_locations", i, k: "pin_code", ph: "6 digits" }))}
              ${ctrl(`enqPkCity${i}`, "Pickup City", txt(`enqPkCity${i}`, `pickup_city_${i}`, p.city, { ac: "address-level2", arr: "pickup_locations", i, k: "city" }))}
              ${ctrl(`enqPkState${i}`, "Pickup State", txt(`enqPkState${i}`, `pickup_state_${i}`, p.state, { ac: "address-level1", arr: "pickup_locations", i, k: "state" }))}
              ${ctrl(`enqPkLm${i}`, "Pickup Landmark", txt(`enqPkLm${i}`, `pickup_lm_${i}`, p.landmark, { arr: "pickup_locations", i, k: "landmark" }))}
              ${ctrl(`enqPkAddr${i}`, "Pickup Full Address", txt(`enqPkAddr${i}`, `pickup_addr_${i}`, p.address_line, { ac: "street-address", arr: "pickup_locations", i, k: "address_line" }), "is-span-2")}
              ${ctrl(`enqPkCp${i}`, "Pickup Contact Person", txt(`enqPkCp${i}`, `pickup_cp_${i}`, p.contact_person, { ac: "name", arr: "pickup_locations", i, k: "contact_person" }))}
              ${ctrl(`enqPkPh${i}`, "Pickup Contact Number", txt(`enqPkPh${i}`, `pickup_ph_${i}`, p.contact_phone, { type: "tel", ac: "tel", arr: "pickup_locations", i, k: "contact_phone" }))}
            </div>
          </div>`).join("")}
        <div style="display:flex;justify-content:space-between;align-items:center;margin:14px 0 8px;flex-wrap:wrap;gap:8px;">
          ${chk("enqMultiDelivery", "multiple_delivery_points", "Multiple Delivery Points = Yes", f.multiple_delivery_points)}
          ${f.multiple_delivery_points ? `<button type="button" class="enq-btn is-sm is-success" id="enqAddDelivery">+ Add Delivery Point</button>` : ""}
        </div>
        ${f.delivery_locations.map((p, i) => `
          <div class="enq-item-card is-delivery">
            <div class="enq-item-head"><strong>Delivery Point #${i + 1}${i === 0 ? " (Primary)" : ""}</strong>${f.delivery_locations.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-delivery="${i}">Remove</button>` : ""}</div>
            <div class="enq-grid is-cols-4">
              ${ctrl(`enqDlPin${i}`, 'Delivery PIN Code <span class="enq-req">*</span>', txt(`enqDlPin${i}`, `delivery_pin_${i}`, p.pin_code, { ac: "postal-code", maxlength: 6, arr: "delivery_locations", i, k: "pin_code", ph: "6 digits" }))}
              ${ctrl(`enqDlCity${i}`, "Delivery City", txt(`enqDlCity${i}`, `delivery_city_${i}`, p.city, { ac: "address-level2", arr: "delivery_locations", i, k: "city" }))}
              ${ctrl(`enqDlState${i}`, "Delivery State", txt(`enqDlState${i}`, `delivery_state_${i}`, p.state, { ac: "address-level1", arr: "delivery_locations", i, k: "state" }))}
              ${ctrl(`enqDlLm${i}`, "Delivery Landmark", txt(`enqDlLm${i}`, `delivery_lm_${i}`, p.landmark, { arr: "delivery_locations", i, k: "landmark" }))}
              ${ctrl(`enqDlAddr${i}`, "Delivery Full Address", txt(`enqDlAddr${i}`, `delivery_addr_${i}`, p.address_line, { ac: "street-address", arr: "delivery_locations", i, k: "address_line" }), "is-span-2")}
              ${ctrl(`enqDlCp${i}`, "Delivery Contact Person", txt(`enqDlCp${i}`, `delivery_cp_${i}`, p.contact_person, { ac: "name", arr: "delivery_locations", i, k: "contact_person" }))}
              ${ctrl(`enqDlPh${i}`, "Delivery Contact Number", txt(`enqDlPh${i}`, `delivery_ph_${i}`, p.contact_phone, { type: "tel", ac: "tel", arr: "delivery_locations", i, k: "contact_phone" }))}
            </div>
          </div>`).join("")}
        <div class="enq-grid is-cols-2" style="margin-top:8px;">
          ${ctrl("enqPrefRoute", "Preferred Route", txt("enqPrefRoute", "preferred_route", f.preferred_route))}
          ${ctrl("enqRouteRestr", "Route Restrictions", txt("enqRouteRestr", "route_restrictions", f.route_restrictions))}
        </div>`);

      const secE = secWrap("E", "Loading & Unloading Requirements", "Labour & multi-equipment selection via Equipment Master", "is-amber", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqLdResp", "Loading Responsibility", txt("enqLdResp", "loading_responsibility", f.loading_responsibility, { ph: "Customer / Transporter" }))}
          ${ctrl("enqUlResp", "Unloading Responsibility", txt("enqUlResp", "unloading_responsibility", f.unloading_responsibility, { ph: "Customer / Transporter" }))}
          ${ctrl("enqLdChgR", "Loading Charges By", txt("enqLdChgR", "loading_charges_responsibility", f.loading_charges_responsibility))}
          ${ctrl("enqUlChgR", "Unloading Charges By", txt("enqUlChgR", "unloading_charges_responsibility", f.unloading_charges_responsibility))}
          <div class="enq-flag-card">${chk("enqLdLab", "loading_labour_required", "Loading Labour Required", f.loading_labour_required)}${f.loading_labour_required ? txt("enqLdLabBy", "loading_labour_arrangement_by", f.loading_labour_arrangement_by, { ph: "Arrangement By" }) : ""}</div>
          <div class="enq-flag-card">${chk("enqUlLab", "unloading_labour_required", "Unloading Labour Required", f.unloading_labour_required)}${f.unloading_labour_required ? txt("enqUlLabBy", "unloading_labour_arrangement_by", f.unloading_labour_arrangement_by, { ph: "Arrangement By" }) : ""}</div>
          <div class="enq-flag-card">${chk("enqLdEq", "loading_equipment_required", "Loading Equipment Required", f.loading_equipment_required)}</div>
          <div class="enq-flag-card">${chk("enqUlEq", "unloading_equipment_required", "Unloading Equipment Required", f.unloading_equipment_required)}</div>
          ${ctrl("enqLdTime", "Loading Time Req.", txt("enqLdTime", "loading_time_requirement", f.loading_time_requirement))}
          ${ctrl("enqUlTime", "Unloading Time Req.", txt("enqUlTime", "unloading_time_requirement", f.unloading_time_requirement))}
          ${ctrl("enqWaitDet", "Waiting / Detention Conditions", txt("enqWaitDet", "waiting_detention_conditions", f.waiting_detention_conditions))}
          ${ctrl("enqLuRem", "Loading / Unloading Remarks", txt("enqLuRem", "loading_unloading_remarks", f.loading_unloading_remarks))}
        </div>
        ${(f.loading_equipment_required || f.unloading_equipment_required || f.equipment_requirements.length) ? `
          <div style="margin-top:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong>Equipment Types (1:N Equipment Master)</strong>
              <button type="button" class="enq-btn is-sm is-primary" id="enqAddEquip">+ Add Equipment</button>
            </div>
            ${f.equipment_requirements.map((eq, i) => `
              <div class="enq-item-card">
                <div class="enq-item-head"><strong>Equipment #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-equip="${i}">Remove</button></div>
                <div class="enq-grid is-cols-4">
                  ${ctrl(`enqEqStg${i}`, "Stage", sel(`enqEqStg${i}`, `eq_stg_${i}`, optHtml(["LOADING", "UNLOADING", "BOTH"].map(x => ({ v: x })), "v", r => r.v, eq.stage), { arr: "equipment_requirements", i, k: "stage" }))}
                  ${ctrl(`enqEqTyp${i}`, "Equipment Type", sel(`enqEqTyp${i}`, `eq_typ_${i}`, masterOpts("equipment_types", eq.equipment_type_id), { arr: "equipment_requirements", i, k: "equipment_type_id" }))}
                  ${ctrl(`enqEqQty${i}`, "Quantity", txt(`enqEqQty${i}`, `eq_qty_${i}`, eq.quantity_required, { type: "number", min: 1, arr: "equipment_requirements", i, k: "quantity_required" }))}
                  ${ctrl(`enqEqPrv${i}`, "Provided By", sel(`enqEqPrv${i}`, `eq_prv_${i}`, optHtml(["CUSTOMER", "TRANSPORTER", "THIRD_PARTY"].map(x => ({ v: x })), "v", r => r.v, eq.provided_by), { arr: "equipment_requirements", i, k: "provided_by" }))}
                </div>
              </div>`).join("")}
          </div>` : ""}`);

      const secF = secWrap("F", "Transportation & Delivery Requirements", "Dates, schedule, tracking, POD & delivery window", "", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqReqPickDate", "Required Pickup Date", txt("enqReqPickDate", "required_pickup_date", String(f.required_pickup_date || "").slice(0, 10), { type: "date" }))}
          ${ctrl("enqExpDelivDate", "Required Delivery Date", txt("enqExpDelivDate", "expected_delivery_date", String(f.expected_delivery_date || "").slice(0, 10), { type: "date" }))}
          ${ctrl("enqDelivSched", "Delivery Schedule", txt("enqDelivSched", "delivery_schedule", f.delivery_schedule))}
          ${ctrl("enqTransFreq", "Transportation Frequency", txt("enqTransFreq", "transportation_frequency", f.transportation_frequency, { ph: "Daily / Weekly / Monthly" }))}
          ${ctrl("enqVehRepTime", "Vehicle Reporting Time", txt("enqVehRepTime", "vehicle_reporting_time", f.vehicle_reporting_time, { ph: "e.g., 09:00 AM" }))}
          ${ctrl("enqTransitTime", "Transit Time Requirement", txt("enqTransitTime", "transit_time_requirement", f.transit_time_requirement))}
          ${ctrl("enqPodReq", "POD Requirement", txt("enqPodReq", "pod_requirement", f.pod_requirement, { ph: "Hard Copy / Soft Copy" }))}
          ${ctrl("enqDelivWin", "Delivery Time Window", txt("enqDelivWin", "delivery_time_window", f.delivery_time_window))}
          <div class="enq-flag-card">${chk("enqNightAllow", "night_transportation_allowed", "Night Transportation Allowed", f.night_transportation_allowed)}</div>
          <div class="enq-flag-card">${chk("enqTrackReq", "vehicle_tracking_required", "Vehicle Tracking Required", f.vehicle_tracking_required)}${f.vehicle_tracking_required ? txt("enqTrackMode", "tracking_mode", f.tracking_mode, { ph: "GPS / SIM / API" }) : ""}</div>
          <div class="enq-flag-card">${chk("enqApptReq", "delivery_appointment_required", "Delivery Appointment Req.", f.delivery_appointment_required)}${f.delivery_appointment_required ? txt("enqApptNotes", "delivery_appointment_notes", f.delivery_appointment_notes, { ph: "Dock / Slot details" }) : ""}</div>
          ${ctrl("enqSpcDeliv", "Special Delivery Instructions", txt("enqSpcDeliv", "special_delivery_instructions", f.special_delivery_instructions))}
        </div>`);

      const secG = secWrap("G", "Documentation & Compliance", "Native boolean flags + 1:N Document Type Master records", "is-green", `
        <div class="enq-flags-grid" style="margin-bottom:12px;">
          <div class="enq-flag-card">${chk("enqTaxInv", "tax_invoice_required", "Tax Invoice Required", f.tax_invoice_required)}</div>
          <div class="enq-flag-card">${chk("enqEway", "eway_bill_required", "E-Way Bill Required", f.eway_bill_required)}${f.eway_bill_required ? txt("enqEwayBy", "eway_bill_generated_by", f.eway_bill_generated_by, { ph: "Generated By" }) : ""}</div>
          <div class="enq-flag-card">${chk("enqEinv", "einvoice_available", "E-Invoice Available", f.einvoice_available)}</div>
          <div class="enq-flag-card">${chk("enqDcReq", "delivery_challan_required", "Delivery Challan Required", f.delivery_challan_required)}</div>
          <div class="enq-flag-card">${chk("enqLrReq", "lr_gr_required", "LR / GR Required", f.lr_gr_required)}</div>
          <div class="enq-flag-card">${chk("enqWbReq", "weighment_slip_required", "Weighment Slip Required", f.weighment_slip_required)}</div>
          <div class="enq-flag-card">${chk("enqPrmReq", "permit_required", "Permit Required", f.permit_required)}</div>
          ${ctrl("enqDocResp", "Document Responsibility", txt("enqDocResp", "document_responsibility", f.document_responsibility))}
          ${ctrl("enqOtherDocs", "Other Documents Required", txt("enqOtherDocs", "other_documents_required", f.other_documents_required))}
        </div>
        ${ctrl("enqDocRem", "Documentation Remarks", area("enqDocRem", "documentation_remarks", f.documentation_remarks))}
        <div style="margin-top:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Attached Documents (1:N Document Type Master)</strong>
            <button type="button" class="enq-btn is-sm is-success" id="enqAddDoc">+ Add Document</button>
          </div>
          ${f.documents.map((doc, i) => `
            <div class="enq-item-card is-delivery">
              <div class="enq-item-head"><strong>Document #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-doc="${i}">Remove</button></div>
              <div class="enq-grid is-cols-4">
                ${ctrl(`enqDcTyp${i}`, "Document Type", sel(`enqDcTyp${i}`, `doc_typ_${i}`, masterOpts("document_types", doc.document_type_id), { arr: "documents", i, k: "document_type_id" }))}
                ${ctrl(`enqDcName${i}`, "Document Name", txt(`enqDcName${i}`, `doc_name_${i}`, doc.document_name, { arr: "documents", i, k: "document_name" }))}
                ${ctrl(`enqDcNo${i}`, "Document Number", txt(`enqDcNo${i}`, `doc_no_${i}`, doc.document_number, { arr: "documents", i, k: "document_number" }))}
                ${ctrl(`enqDcUrl${i}`, "Document URL (https://)", txt(`enqDcUrl${i}`, `doc_url_${i}`, doc.file_url, { type: "url", arr: "documents", i, k: "file_url", ph: "https://..." }))}
              </div>
            </div>`).join("")}
        </div>`);

      const secH = secWrap("H", "Insurance & Liability", "Transit cover, declared value & damage terms", "is-purple", `
        <div class="enq-grid is-cols-4">
          <div class="enq-flag-card">${chk("enqInsReq", "goods_transit_insurance_required", "Goods Transit Insurance Req.", f.goods_transit_insurance_required)}</div>
          <div class="enq-flag-card">${chk("enqInsPol", "insurance_policy_available", "Insurance Policy Available", f.insurance_policy_available)}</div>
          ${ctrl("enqInsBy", "Insurance Arranged By", txt("enqInsBy", "insurance_arranged_by", f.insurance_arranged_by))}
          ${ctrl("enqInsVal", "Declared Goods Value", txt("enqInsVal", "insurance_declared_value", f.insurance_declared_value, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqInsCov", "Coverage Requirement", txt("enqInsCov", "insurance_coverage_requirement", f.insurance_coverage_requirement))}
          ${ctrl("enqDmgResp", "Damage / Loss Responsibility", txt("enqDmgResp", "damage_loss_responsibility", f.damage_loss_responsibility))}
          ${ctrl("enqLiab", "Liability Terms", txt("enqLiab", "liability_terms", f.liability_terms), "is-span-2")}
          ${ctrl("enqInsRem", "Insurance Remarks", area("enqInsRem", "insurance_remarks", f.insurance_remarks), "is-span-full")}
        </div>`);

      const secI = secWrap("I", "Commercial Requirements", "Rate Basis, Payment Terms & Bidding / Tendering", "is-teal", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqExpRate", "Expected Freight Rate", txt("enqExpRate", "expected_rate_amount", f.expected_rate_amount, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqRateBasis", "Rate Basis (Master)", sel("enqRateBasis", "rate_basis_id", masterOpts("rate_basis", f.rate_basis_id)))}
          ${ctrl("enqFrtResp", "Freight Payment Resp.", txt("enqFrtResp", "freight_payment_responsibility", f.freight_payment_responsibility, { ph: "Paid / To-Pay / TBB" }))}
          ${ctrl("enqPayTerm", "Payment Terms (Master)", sel("enqPayTerm", "payment_term_id", masterOpts("payment_terms", f.payment_term_id)))}
          ${ctrl("enqCredDays", "Credit Period (Days)", txt("enqCredDays", "credit_period_days", f.credit_period_days, { type: "number", min: 0 }))}
          ${ctrl("enqBillFreq", "Billing Frequency", txt("enqBillFreq", "billing_frequency", f.billing_frequency, { ph: "Per Trip / Weekly / Monthly" }))}
          ${ctrl("enqLdChgAmt", "Loading Charges", txt("enqLdChgAmt", "loading_charges_amount", f.loading_charges_amount, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqUlChgAmt", "Unloading Charges", txt("enqUlChgAmt", "unloading_charges_amount", f.unloading_charges_amount, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqDetChg", "Detention Charges", txt("enqDetChg", "detention_charges_text", f.detention_charges_text))}
          ${ctrl("enqOthChg", "Other Additional Charges", txt("enqOthChg", "other_additional_charges", f.other_additional_charges))}
          ${ctrl("enqGstReq", "GST Requirement", txt("enqGstReq", "gst_requirement", f.gst_requirement, { ph: "FCM / RCM" }))}
          <div class="enq-flag-card">${chk("enqBidFlag", "customer_bidding_tendering", "Bidding / Tendering?", f.customer_bidding_tendering)}</div>
          ${f.customer_bidding_tendering ? ctrl("enqBidMode", "Bidding Mode", sel("enqBidMode", "bidding_mode", optHtml(["ONLINE", "OFFLINE", "BOTH"].map(x => ({ v: x })), "v", r => r.v, f.bidding_mode || "ONLINE"), { rerender: true })) : ""}
          ${(f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE") ? ctrl("enqBidUrl", "Bidding Portal URL", txt("enqBidUrl", "bidding_portal_url", f.bidding_portal_url, { type: "url", ph: "https://..." }), "is-span-2") : ""}
          ${ctrl("enqComRem", "Commercial Remarks", area("enqComRem", "commercial_remarks", f.commercial_remarks), "is-span-full")}
        </div>`);

      const secJ = secWrap("J", "Expected Business / Opportunity Details", "Forecast volume, revenue & contract horizon", "is-amber", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqMonTrips", "Expected Monthly Trips", txt("enqMonTrips", "expected_monthly_trips", f.expected_monthly_trips, { type: "number", min: 0 }))}
          ${ctrl("enqMonQty", "Expected Monthly Quantity", txt("enqMonQty", "expected_monthly_quantity", f.expected_monthly_quantity, { type: "number", min: 0, step: "0.001" }))}
          ${ctrl("enqMonUnit", "Quantity Unit", sel("enqMonUnit", "monthly_quantity_unit_id", masterOpts("quantity_units", f.monthly_quantity_unit_id)))}
          ${ctrl("enqMonVal", "Expected Monthly Value", txt("enqMonVal", "expected_monthly_value", f.expected_monthly_value, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqAnnVal", "Expected Annual Value", txt("enqAnnVal", "expected_annual_value", f.expected_annual_value, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqStartDt", "Expected Business Start Date", txt("enqStartDt", "expected_business_start_date", String(f.expected_business_start_date || "").slice(0, 10), { type: "date" }))}
          ${ctrl("enqContDur", "Expected Contract Duration", txt("enqContDur", "expected_contract_duration", f.expected_contract_duration, { type: "number", min: 0 }))}
          ${ctrl("enqContUnit", "Contract Duration Unit", sel("enqContUnit", "contract_duration_unit", optHtml(["Days", "Months", "Years"].map(x => ({ v: x })), "v", r => r.v, f.contract_duration_unit || "Months")))}
          ${ctrl("enqBizPot", "Business Potential", sel("enqBizPot", "business_potential", optHtml(["High", "Medium", "Low"].map(x => ({ v: x })), "v", r => r.v, f.business_potential)))}
          ${ctrl("enqOthOpp", "Other Business Opportunities", txt("enqOthOpp", "other_business_opportunities", f.other_business_opportunities), "is-span-2")}
          ${ctrl("enqOppRem", "Opportunity Remarks", txt("enqOppRem", "opportunity_remarks", f.opportunity_remarks))}
        </div>`);

      const secK = secWrap("K", "Enquiry Follow-up & Internal Assessment", "Feasibility, costing, status & next action", "is-purple", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqFleetAv", "Fleet Availability Status", txt("enqFleetAv", "fleet_availability_status", f.fleet_availability_status, { ph: "Available / Market / Shortage" }))}
          ${ctrl("enqVehAss", "Vehicle Req. Assessment", txt("enqVehAss", "vehicle_req_assessment", f.vehicle_req_assessment))}
          ${ctrl("enqRtFeas", "Route Feasibility", txt("enqRtFeas", "route_feasibility", f.route_feasibility))}
          ${ctrl("enqCgFeas", "Cargo Handling Feasibility", txt("enqCgFeas", "cargo_handling_feasibility", f.cargo_handling_feasibility))}
          ${ctrl("enqCmpAss", "Compliance Assessment", txt("enqCmpAss", "compliance_assessment", f.compliance_assessment))}
          ${ctrl("enqCostSt", "Internal Costing Status", txt("enqCostSt", "internal_costing_status", f.internal_costing_status))}
          ${ctrl("enqExpCost", "Expected Cost", txt("enqExpCost", "expected_cost", f.expected_cost, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqExpProf", "Expected Profitability", txt("enqExpProf", "expected_profitability", f.expected_profitability))}
          ${ctrl("enqQtPrep", "Quotation Prep Status", txt("enqQtPrep", "quotation_prep_status", f.quotation_prep_status))}
          ${ctrl("enqNextFu", "Next Follow-up Date", txt("enqNextFu", "next_followup_date", String(f.next_followup_date || "").slice(0, 10), { type: "date" }))}
          ${ctrl("enqStatus", "Enquiry Status", sel("enqStatus", "enquiry_status", optHtml(["Open", "Quoted", "In Negotiation", "Confirmed", "Lost", "Closed"].map(x => ({ v: x })), "v", r => r.v, f.enquiry_status || "Open", "Select Status")))}
          ${ctrl("enqLostRsn", "Lost Reason", txt("enqLostRsn", "lost_reason", f.lost_reason))}
          ${ctrl("enqIntRem", "Internal Remarks", area("enqIntRem", "internal_remarks", f.internal_remarks), "is-span-full")}
        </div>`);

      const secL = secWrap("L", "System Information (Read-Only)", "System-controlled audit metadata & version history", "is-slate", `
        <div class="enq-summary-grid" style="margin-bottom:10px;">
          <div class="enq-summary-item"><small>Created By</small><strong>${esc(f.created_by || "Auto on save")}</strong></div>
          <div class="enq-summary-item"><small>Created Date</small><strong>${esc(f.created_at ? String(f.created_at).slice(0, 19).replace("T", " ") : "—")}</strong></div>
          <div class="enq-summary-item"><small>Enquiry Version</small><strong>v${esc(f.enquiry_version || 1)}</strong></div>
          <div class="enq-summary-item"><small>Last Modified By</small><strong>${esc(f.modified_by || "—")}</strong></div>
          <div class="enq-summary-item"><small>Last Modified Date</small><strong>${esc(f.modified_at ? String(f.modified_at).slice(0, 19).replace("T", " ") : "—")}</strong></div>
          <div class="enq-summary-item"><small>Linked Quotation / Customer ID</small><strong>${esc((f.linked_quotation_id || "—") + " / " + (f.customer_id || "—"))}</strong></div>
        </div>
        ${Array.isArray(f.audit_history) && f.audit_history.length ? `
          <div class="enq-table-wrap"><table class="enq-table is-compact"><thead><tr><th>When</th><th>Action</th><th>By</th><th>Field</th></tr></thead>
          <tbody>${f.audit_history.slice(0, 20).map(a => `<tr><td>${esc(String(a.changed_at || "").slice(0, 19).replace("T", " "))}</td><td>${esc(a.action_type)}</td><td>${esc(a.changed_by)}</td><td>${esc(a.field_name)}</td></tr>`).join("")}</tbody></table></div>` : `<span class="enq-help">Change history populates automatically after saving or updating this enquiry.</span>`}`);

      const groups = [
        ["01", secA + secB],
        ["02", secC + secD],
        ["03", secE + secF + secG],
        ["04", secH + secI],
        ["05", secJ + secK + secL]
      ];
      formEl.innerHTML = groups.map(([id, html]) => `<div class="enq-tab-panel" data-enq-panel="${id}" role="tabpanel"${state.activeGroup === id ? "" : " hidden"}>${html}</div>`).join("");
      syncEnquiryGroupTabs();
      bindFormEvents();
    }

    function bindFormEvents() {
      const formEl = $("enqEntryForm");
      // Section cards are always visible within the selected group; no accordion state.

      formEl.querySelectorAll("[data-f]").forEach(el => {
        const update = () => { state.form[el.dataset.f] = el.value; };
        el.addEventListener("input", update);
        el.addEventListener("change", () => {
          update();
          if (el.dataset.f === "lead_id") {
            const lead = state.leads.find(l => String(l.lead_id) === String(el.value));
            if (lead) {
              state.form.company_name = lead.company_name || lead.contact_person_name || "";
              state.form.contact_person = lead.contact_person_name || "";
              state.form.mobile = lead.contact_number || "";
              state.form.party_address = lead.address || "";
              if (lead.source_id) state.form.lead_source_id = String(lead.source_id);
              renderEntryForm();
            }
            return;
          }
          if (el.dataset.f === "customer_id") {
            const c = state.customers.find(x => String(x.customer_id) === String(el.value));
            if (c) {
              state.form.company_name = c.customer_name || "";
              state.form.contact_person = c.primary_contact_person || "";
              state.form.mobile = c.mobile_number || "";
              state.form.email = c.email_address || "";
              renderEntryForm();
            }
            return;
          }
          if (el.dataset.rerender) renderEntryForm();
        });
      });

      formEl.querySelectorAll("[data-fb]").forEach(el => {
        el.addEventListener("change", () => {
          state.form[el.dataset.fb] = el.checked;
          if (el.dataset.fb === "hazardous_goods" && el.checked && !state.form.hazardous_assessments.length) {
            state.form.hazardous_assessments.push(emptyHazard());
          }
          renderEntryForm();
        });
      });

      formEl.querySelectorAll("[data-arr]").forEach(el => {
        const handler = () => {
          state.form[el.dataset.arr][Number(el.dataset.i)][el.dataset.k] = el.value;
          if (el.dataset.rerender) renderEntryForm();
        };
        el.addEventListener("input", handler);
        el.addEventListener("change", handler);
      });
      formEl.querySelectorAll("[data-arr-b]").forEach(el => {
        el.addEventListener("change", () => {
          const item = state.form[el.dataset.arrB][Number(el.dataset.i)];
          item[el.dataset.k] = el.checked;
          if (el.dataset.k === "is_hazardous" && el.checked) {
            state.form.hazardous_goods = true;
            if (!state.form.hazardous_assessments.length) state.form.hazardous_assessments.push(emptyHazard());
            renderEntryForm();
          }
        });
      });

      $("enqToggleQuickLead")?.addEventListener("click", () => {
        const box = $("enqQuickLeadBox");
        if (box) box.hidden = !box.hidden;
      });
      $("enqQLCancelBtn")?.addEventListener("click", () => { $("enqQuickLeadBox").hidden = true; });
      $("enqQLSaveBtn")?.addEventListener("click", async () => {
        const company_name = ($("enqQLCompany")?.value || "").trim();
        const contact_person_name = ($("enqQLPerson")?.value || "").trim();
        const contact_number = ($("enqQLPhone")?.value || "").trim();
        const address = ($("enqQLAddress")?.value || "").trim();
        if (!company_name || !contact_person_name || !contact_number) {
          return showMsg("Company Name, Contact Person, and Contact Number are required to create a Lead.", "error");
        }
        try {
          const r = await api("/api/enq/enquiries/create-lead", {
            company_name, contact_person_name, contact_number, address,
            source_id: state.form.lead_source_id || null
          }, "POST");
          const lead = r?.lead;
          if (!lead) throw new Error("Failed to create Lead.");
          state.leads.unshift(lead);
          state.form.subject_type = "lead";
          state.form.lead_id = String(lead.lead_id);
          state.form.company_name = lead.company_name;
          state.form.contact_person = lead.contact_person_name;
          state.form.mobile = lead.contact_number;
          state.form.party_address = lead.address || "";
          showMsg(`Lead ${lead.lead_code} created & linked to this Enquiry.`, "success");
          renderEntryForm();
        } catch (err) {
          showMsg(err.message || "Could not create Lead.", "error");
        }
      });

      $("enqAddCargo")?.addEventListener("click", () => { state.form.cargo_items.push(emptyCargo()); renderEntryForm(); });
      $("enqAddHazard")?.addEventListener("click", () => { state.form.hazardous_assessments.push(emptyHazard()); renderEntryForm(); });
      $("enqAddPickup")?.addEventListener("click", () => { state.form.pickup_locations.push(emptyPickup()); renderEntryForm(); });
      $("enqAddDelivery")?.addEventListener("click", () => { state.form.delivery_locations.push(emptyDelivery()); renderEntryForm(); });
      $("enqAddEquip")?.addEventListener("click", () => { state.form.equipment_requirements.push(emptyEquip()); renderEntryForm(); });
      $("enqAddDoc")?.addEventListener("click", () => { state.form.documents.push(emptyDoc()); renderEntryForm(); });
      formEl.querySelectorAll("[data-rm-cargo]").forEach(b => b.addEventListener("click", () => { state.form.cargo_items.splice(Number(b.dataset.rmCargo), 1); renderEntryForm(); }));
      formEl.querySelectorAll("[data-rm-hazard]").forEach(b => b.addEventListener("click", () => { state.form.hazardous_assessments.splice(Number(b.dataset.rmHazard), 1); renderEntryForm(); }));
      formEl.querySelectorAll("[data-rm-pickup]").forEach(b => b.addEventListener("click", () => { state.form.pickup_locations.splice(Number(b.dataset.rmPickup), 1); renderEntryForm(); }));
      formEl.querySelectorAll("[data-rm-delivery]").forEach(b => b.addEventListener("click", () => { state.form.delivery_locations.splice(Number(b.dataset.rmDelivery), 1); renderEntryForm(); }));
      formEl.querySelectorAll("[data-rm-equip]").forEach(b => b.addEventListener("click", () => { state.form.equipment_requirements.splice(Number(b.dataset.rmEquip), 1); renderEntryForm(); }));
      formEl.querySelectorAll("[data-rm-doc]").forEach(b => b.addEventListener("click", () => { state.form.documents.splice(Number(b.dataset.rmDoc), 1); renderEntryForm(); }));
    }

    async function saveEnquiry(isDraft) {
      const f = state.form;
      if (f.subject_type === "lead" && !f.lead_id) return showMsg("Please select an existing Lead or click + New Lead.", "error");
      if (f.subject_type === "customer" && !f.customer_id) return showMsg("Please select a Customer.", "error");
      if (!isDraft && !String(f.commodity_name || "").trim()) {
        return showMsg("Primary Goods / Commodity Name is required in Section A.", "error");
      }
      if (f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE" && f.bidding_portal_url && !safeHttpUrl(f.bidding_portal_url)) {
        return showMsg("Bidding Portal URL must start with http:// or https://", "error");
      }
      const loading_points = f.pickup_locations.map(p => ({
        pinCode: String(p.pin_code || "").trim(), city: p.city || "", state: p.state || "",
        addressLandmark: p.landmark || p.address_line || "", loadingResponsibility: p.loading_responsibility || "",
        accessibility: p.accessibility_notes || "", approxHours: p.approx_loading_hours || ""
      }));
      const unloading_points = f.delivery_locations.map(p => ({
        pinCode: String(p.pin_code || "").trim(), city: p.city || "", state: p.state || "",
        addressLandmark: p.landmark || p.address_line || "", unloadingResponsibility: p.unloading_responsibility || "",
        accessibility: p.accessibility_notes || "", approxHours: p.approx_unloading_hours || "",
        ewayBillResponsibility: p.eway_bill_responsibility || ""
      }));
      if (!isDraft) {
        for (const lp of loading_points) if (!/^\d{6}$/.test(lp.pinCode)) return showMsg("Valid 6-digit PIN code is required for all Pickup Points (Section D).", "error");
        for (const up of unloading_points) if (!/^\d{6}$/.test(up.pinCode)) return showMsg("Valid 6-digit PIN code is required for all Delivery Points (Section D).", "error");
      }

      const firstCargo = f.cargo_items[0] || {};
      const payload = {
        ...f,
        is_draft: Boolean(isDraft),
        enquiry_status: isDraft ? "Draft" : (f.enquiry_status === "Draft" ? "Open" : (f.enquiry_status || "Open")),
        primary_nature_of_goods_id: firstCargo.nature_of_goods_id || null,
        primary_goods_category_id: firstCargo.goods_category_id || null,
        primary_physical_form_id: firstCargo.physical_form_id || null,
        primary_packaging_type_id: firstCargo.packaging_type_id || null,
        primary_quantity_unit_id: firstCargo.quantity_unit_id || null,
        loading_points,
        unloading_points,
        cargo_items: f.cargo_items.filter(c => String(c.item_name || "").trim()),
        hazardous_assessments: f.hazardous_goods ? f.hazardous_assessments.filter(h => h.hazard_class_id) : [],
        equipment_requirements: f.equipment_requirements.filter(eq => eq.equipment_type_id),
        documents: f.documents.filter(d => d.document_type_id && String(d.document_name || "").trim())
      };

      const btn = isDraft ? $("enqSaveDraftBtn") : $("enqSaveBtn");
      btn.disabled = true;
      try {
        const res = await api("/api/enq/enquiries/save", payload, "POST");
        const saved = res?.enquiry;
        state.form = { ...state.form, ...(saved || {}) };
        $("enqFormKicker").textContent = "ENQ-01 · SCREEN 02 · SAVED " + (state.form.enquiry_number || "");
        $("enqSaveBtn").textContent = "Update Enquiry";
        showMsg(`${isDraft ? "Draft" : "Enquiry"} ${state.form.enquiry_number || ""} saved successfully (v${state.form.enquiry_version || 1}).`, "success");
        renderEntryForm();
        await loadRegister();
      } catch (err) {
        showMsg(err.message || "Save failed.", "error");
      } finally {
        btn.disabled = false;
      }
    }

    // ---------- SCREEN 03: MASTERS ----------
    function renderMasterForm(editRow = null) {
      const def = MASTER_DEFS.find(m => m.key === state.masterAdminKey) || MASTER_DEFS[0];
      state.editingMasterId = editRow ? editRow[def.pk] : null;
      $("enqMasterFormTitle").textContent = editRow ? `Edit ${def.label}: ${editRow.master_code}` : `Add New ${def.label} Record`;
      $("enqMasterSaveBtn").textContent = editRow ? "Update Master Record" : "+ Add Master Record";
      $("enqMasterCancelEdit").hidden = !editRow;
      $("enqMasterAddGrid").innerHTML = `
        ${ctrl("enqMstCode", 'Master Code <span class="enq-req">*</span>', `<input id="enqMstCode" name="master_code" autocomplete="off" class="enq-input" value="${esc(editRow?.master_code || "")}"${editRow ? " readonly" : ""} placeholder="e.g., CUST-01">`)}
        ${ctrl("enqMstName", 'Master Name <span class="enq-req">*</span>', `<input id="enqMstName" name="master_name" autocomplete="off" class="enq-input" value="${esc(editRow?.master_name || "")}" placeholder="Unique name">`)}
        ${ctrl("enqMstDesc", "Description", `<input id="enqMstDesc" name="description" autocomplete="off" class="enq-input" value="${esc(editRow?.description || "")}" placeholder="Optional description">`)}
        ${def.extra.map(col => ctrl(`enqMstExtra_${col}`, esc(col.replace(/_/g, " ").toUpperCase()) + (col === "unit_symbol" ? ' <span class="enq-req">*</span>' : ""), `<input id="enqMstExtra_${col}" name="${col}" autocomplete="off" class="enq-input" data-mst-extra="${col}" value="${esc(editRow?.[col] ?? "")}">`)).join("")}`;
    }

    async function loadMasterAdmin() {
      const key = state.masterAdminKey;
      const def = MASTER_DEFS.find(m => m.key === key);
      const q = ($("enqMasterSearch")?.value || "").trim();
      const tbody = $("enqMasterBody");
      tbody.innerHTML = `<tr><td colspan="6" class="enq-empty">Loading ${esc(def.label)}...</td></tr>`;
      try {
        const res = await api(`/api/enq/masters/${key}?include_inactive=true` + (q ? `&q=${encodeURIComponent(q)}` : ""));
        state.masterAdminRows = res?.records || [];
        state.masters[key] = state.masterAdminRows;
        if (!state.masterAdminRows.length) {
          tbody.innerHTML = `<tr><td colspan="6" class="enq-empty">No records found.</td></tr>`;
          return;
        }
        tbody.innerHTML = state.masterAdminRows.map(row => {
          const isSystem = row.company_id == null;
          const extra = def.extra.map(c => row[c] != null && row[c] !== "" ? `${c}: ${row[c]}` : "").filter(Boolean).join(" · ");
          const nextStatus = row.status === "Active" ? "Inactive" : "Active";
          return `<tr>
            <td><strong>${esc(row.master_code)}</strong></td>
            <td>${esc(row.master_name)}</td>
            <td>${esc(extra || row.description || "—")}</td>
            <td>${isSystem ? "System Default" : "Company"}</td>
            <td><span class="enq-badge ${row.status === "Active" ? "is-active" : "is-inactive"}">${esc(row.status)}</span></td>
            <td style="white-space:nowrap;">${isSystem ? `<span class="enq-help">Read-only</span>` : `<button type="button" class="enq-btn is-sm is-primary" data-mst-edit="${esc(row[def.pk])}">Edit</button> <button type="button" class="enq-btn is-sm" data-mst-toggle="${esc(row[def.pk])}" data-next-status="${nextStatus}">${nextStatus === "Inactive" ? "Deactivate" : "Activate"}</button>`}</td>
          </tr>`;
        }).join("");
        tbody.querySelectorAll("[data-mst-edit]").forEach(btn => {
          btn.addEventListener("click", () => {
            const row = state.masterAdminRows.find(r => String(r[def.pk]) === String(btn.dataset.mstEdit));
            if (row) renderMasterForm(row);
          });
        });
        tbody.querySelectorAll("[data-mst-toggle]").forEach(btn => {
          btn.addEventListener("click", async () => {
            try {
              await api(`/api/enq/masters/${key}/${btn.dataset.mstToggle}`, { status: btn.dataset.nextStatus }, "PATCH");
              showMsg(`Status updated to ${btn.dataset.nextStatus}.`, "success");
              await loadMasterAdmin();
            } catch (err) {
              showMsg(err.message || "Update failed.", "error");
            }
          });
        });
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" class="enq-empty">${esc(err.message || "Failed to load Master.")}</td></tr>`;
      }
    }

    // Wire shell listeners
    host.querySelectorAll("[data-enq-main]").forEach(b => b.addEventListener("click", () => switchMainTab(b.dataset.enqMain)));
    host.querySelectorAll("[data-enq-group]").forEach(b => b.addEventListener("click", () => switchEnquiryGroup(b.dataset.enqGroup)));
    $("enqNewBtn").addEventListener("click", async () => {
      state.form = defaultForm();
      state.openSections = new Set(SECTIONS.map(([k]) => k));
      $("enqFormKicker").textContent = "ENQ-01 · SCREEN 02 · NEW ENQUIRY";
      $("enqFormTitle").textContent = "New Enquiry Entry (Sections A–L)";
      $("enqSaveBtn").textContent = "Save Enquiry";
      switchMainTab("form");
      await loadReferenceData();
      if (state.mainTab === "form") renderEntryForm();
    });
    $("enqBackToRegBtn").addEventListener("click", () => switchMainTab("register"));
    $("enqCancelBtn").addEventListener("click", () => switchMainTab("register"));
    $("enqViewSavedBtn").addEventListener("click", () => openSummaryModal(state.form));
    $("enqModalClose").addEventListener("click", () => { $("enqViewModal").hidden = true; });
    $("enqRefreshBtn").addEventListener("click", loadRegister);
    $("enqSearchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); loadRegister(); } });
    $("enqFilterStatus").addEventListener("change", loadRegister);
    $("enqFilterType").addEventListener("change", renderRegisterTable);
    $("enqSortBy").addEventListener("change", renderRegisterTable);
    $("enqSaveBtn").addEventListener("click", () => saveEnquiry(false));
    $("enqSaveDraftBtn").addEventListener("click", () => saveEnquiry(true));
    $("enqResetBtn").addEventListener("click", () => {
      if (!state.resetPending) {
        state.resetPending = true;
        $("enqResetBtn").textContent = "Confirm Reset?";
        setTimeout(() => { state.resetPending = false; if ($("enqResetBtn")) $("enqResetBtn").textContent = "Reset"; }, 4000);
        return;
      }
      state.resetPending = false;
      $("enqResetBtn").textContent = "Reset";
      state.form = defaultForm();
      renderEntryForm();
      showMsg("Form reset.", "info");
    });
    $("enqMasterSelect").addEventListener("change", (e) => { state.masterAdminKey = e.target.value; renderMasterForm(); loadMasterAdmin(); });
    $("enqMasterRefreshBtn").addEventListener("click", loadMasterAdmin);
    $("enqMasterSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); loadMasterAdmin(); } });
    $("enqMasterCancelEdit").addEventListener("click", () => renderMasterForm());
    $("enqMasterEditForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const key = state.masterAdminKey;
      const body = {
        master_code: ($("enqMstCode")?.value || "").trim(),
        master_name: ($("enqMstName")?.value || "").trim(),
        description: ($("enqMstDesc")?.value || "").trim()
      };
      host.querySelectorAll("[data-mst-extra]").forEach(el => { if (el.value.trim() !== "") body[el.dataset.mstExtra] = el.value.trim(); });
      if (!body.master_code || !body.master_name) return showMsg("Master Code and Name are required.", "error");
      try {
        if (state.editingMasterId) {
          await api(`/api/enq/masters/${key}/${state.editingMasterId}`, body, "PATCH");
          showMsg("Master record updated.", "success");
        } else {
          await api(`/api/enq/masters/${key}`, body, "POST");
          showMsg("Master record added.", "success");
        }
        renderMasterForm();
        await loadMasterAdmin();
      } catch (err) {
        showMsg(err.message || "Master save failed.", "error");
      }
    });

    // Immediately display the requested screen (so A–L Entry Form appears right away), then hydrate Masters & reference lists.
    if (startTab === "form") {
      switchMainTab("form");
    } else if (startTab === "masters") {
      switchMainTab("masters");
    } else {
      switchMainTab("register");
    }
    loadReferenceData().then(() => {
      if (state.mainTab === "form") {
        renderEntryForm();
      } else if (state.mainTab === "masters") {
        renderMasterForm();
        loadMasterAdmin();
      } else {
        loadRegister();
      }
    });

    return {
      switchTab: (tab) => {
        const next = validTabs.has(String(tab || "").toLowerCase()) ? String(tab).toLowerCase() : "register";
        if (next === "form") {
          state.activeGroup = "01";
        }
        switchMainTab(next);
      },
      openNewForm: () => {
        state.form = defaultForm();
        state.activeGroup = "01";
        $("enqFormKicker").textContent = "ENQ-01 · SCREEN 02 · NEW ENQUIRY";
        $("enqFormTitle").textContent = "Enquiry Entry Form (Sections A–L)";
        $("enqSaveBtn").textContent = "Save Enquiry";
        switchMainTab("form");
      },
      refreshRegister: () => loadRegister()
    };
  };
})();
