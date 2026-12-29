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

  const GROUP_ORDER = ["01", "02", "03", "04", "05"];
  const GROUP_LABELS = {
    "01": "Party & Cargo",
    "02": "Vehicle & Route",
    "03": "Ops & Docs",
    "04": "Commercial",
    "05": "Follow-up & System"
  };

  const MASTER_DEFS = [
    { key: "enquiry_types", label: "Enquiry Types", pk: "enquiry_type_id", prefix: "ENQ", allowCreate: true, extra: [] },
    { key: "nature_of_goods", label: "Nature of Goods", pk: "nature_of_goods_id", prefix: "NOG", allowCreate: true, extra: [] },
    { key: "goods_categories", label: "Goods / Commodities", pk: "goods_category_id", prefix: "GC", allowCreate: true, extra: [] },
    { key: "physical_forms", label: "Physical Forms", pk: "physical_form_id", prefix: "PF", allowCreate: false, extra: [] },
    { key: "packaging_types", label: "Packaging Types", pk: "packaging_type_id", prefix: "PKG", allowCreate: true, extra: ["applicable_form_code"] },
    { key: "quantity_units", label: "Quantity Units", pk: "quantity_unit_id", prefix: "UNIT", allowCreate: true, extra: ["unit_symbol", "unit_dimension"] },
    { key: "vehicle_types", label: "Vehicle Types", pk: "vehicle_type_id", prefix: "VEH", allowCreate: true, extra: ["capacity_tons", "length_ft"] },
    { key: "vehicle_body_types", label: "Vehicle Body Types", pk: "vehicle_body_type_id", prefix: "BODY", allowCreate: true, extra: [] },
    { key: "equipment_types", label: "Equipment Types", pk: "equipment_type_id", prefix: "EQP", allowCreate: true, extra: [] },
    { key: "document_types", label: "Document Types", pk: "document_type_id", prefix: "DOC", allowCreate: true, extra: ["doc_category"] },
    { key: "payment_terms", label: "Payment Terms", pk: "payment_term_id", prefix: "PAY", allowCreate: true, extra: ["credit_days_default"] },
    { key: "rate_basis", label: "Rate Basis", pk: "rate_basis_id", prefix: "RATE", allowCreate: true, extra: [] },
    { key: "hazard_classifications", label: "Hazard Classes (UN)", pk: "hazard_class_id", prefix: "HAZ", allowCreate: true, extra: ["un_class_code", "placard_label", "risk_level"] }
  ];

  const makeMasterCode = (prefix, name) => {
    const slug = String(name || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 18) || "ITEM";
    const suffix = String(Math.floor(100 + Math.random() * 899));
    return `${prefix || "MST"}-${slug}-${suffix}`.slice(0, 32);
  };

  const emptyPickup = () => ({ pin_code: "", city: "", state: "", address_line: "", landmark: "", contact_person: "", contact_phone: "", loading_responsibility: "", accessibility_notes: "", approx_loading_hours: "" });
  const emptyDelivery = () => ({ pin_code: "", city: "", state: "", address_line: "", landmark: "", contact_person: "", contact_phone: "", unloading_responsibility: "", eway_bill_responsibility: "", approx_unloading_hours: "" });
  const emptyCargo = () => ({
    item_name: "", cargo_description: "", hsn_code: "", nature_of_goods_id: "", goods_category_id: "",
    cargo_classification: "ORDINARY", physical_form_id: "", cargo_handling_type: "PACKAGED",
    special_handling_required: false, goods_value: "", packaging_type_id: "", quantity: "", quantity_unit_id: "",
    gross_weight_kg: "", is_hazardous: false, remarks: "",
    package_count: "", length_val: "", width_val: "", height_val: "", dimension_unit: "ft",
    is_stackable: false, is_fragile: false, fragile_handling_notes: "",
    liquid_category: "", container_count: "", container_capacity: "", container_capacity_unit_id: "",
    total_liquid_quantity: "", container_material: "", leakage_sensitive: false,
    tanker_capacity_kl: "", tanker_count: "", compartment_required: false, compartment_count: "",
    tanker_material_requirement: "", loading_facility_available: false, unloading_facility_available: false,
    pumping_requirement: false, hose_connection_requirement: "", product_compatibility_notes: "",
    temperature_control_required: false,
    gas_category: "", gas_storage_form: "", cylinder_tank_type: "", cylinder_count: "",
    cylinder_capacity: "", cylinder_capacity_unit_id: "", pressure_rating_bar: "", special_vehicle_requirement: "",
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
      lead_source_id: "", lead_source_label: "", company_name: "", contact_person: "", mobile: "", email: "", party_address: "",
      handled_by_employee_id: "", received_by_employee_id: "", assigned_branch_id: "",
      enquiry_type_id: "", customer_reference_no: "", commodity_name: "", primary_goods_category_id: "",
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
      page: 1,
      pageSize: 10,
      statusFilter: "",
      typeFilter: "",
      sortBy: "enquiry_id:desc",
      masters: {},
      masterAdminKey: "enquiry_types",
      masterAdminRows: [],
      editingMasterId: null,
      leads: [],
      customers: [],
      leadSources: [],
      employees: [],
      linkedProfileHint: "",
      activeGroup: "01",
      resetPending: false,
      form: defaultForm()
    };

    const toolbarSelects = {};
    let pendingFormSelects = [];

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
            03 · Dropdown Lists Setup (13)
          </button>
        </div>

        <!-- SCREEN 01: ENQUIRY REGISTER -->
        <section class="enq-view" id="enqViewRegister">
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · SCREEN 01 · ENQUIRY REGISTER</span>
              <h3>All Enquiries Register</h3>
              <p>Live records from the database. Click New Enquiry to open the tab-wise Entry Form, or click any Enquiry ID to edit.</p>
            </div>
            <button type="button" class="enq-btn is-success" id="enqNewBtn">+ New Enquiry</button>
          </div>
          <form class="enq-toolbar" id="enqRegFilterForm" autocomplete="off" novalidate>
            <div class="enq-field" style="flex:1 1 240px;">
              <label for="enqSearchInput">Search Enquiries</label>
              <input id="enqSearchInput" name="enqSearchInput" autocomplete="off" class="enq-input" type="search" placeholder="Enquiry ID, Lead ID, company, contact, origin...">
            </div>
            <div class="enq-field" style="min-width:170px;">
              <label id="enqFilterStatus-lbl">Status</label>
              <div id="enqFilterStatusSlot"></div>
            </div>
            <div class="enq-field" style="min-width:190px;">
              <label id="enqFilterType-lbl">Enquiry Type</label>
              <div id="enqFilterTypeSlot"></div>
            </div>
            <div class="enq-field" style="min-width:180px;">
              <label id="enqSortBy-lbl">Sort By</label>
              <div id="enqSortBySlot"></div>
            </div>
            <button type="button" class="enq-btn is-primary erp-refresh-circle-btn" id="enqRefreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </form>
          <div class="enq-table-wrap">
            <table class="enq-table">
              <thead>
                <tr>
                  <th>Enquiry ID</th><th>Date</th><th>Lead / Cust ID</th><th>Company Name</th>
                  <th>Contact Person</th><th>Contact No.</th><th>Enquiry Type</th><th>Cargo Category</th>
                  <th>Origin</th><th>Destination</th><th>Handled By</th><th>Status</th><th>Last Modified</th><th>Action</th>
                </tr>
              </thead>
              <tbody id="enqRegBody"><tr><td colspan="14" class="enq-empty">Loading enquiries...</td></tr></tbody>
            </table>
            <div class="enq-pagination" id="enqRegPager"></div>
          </div>
        </section>

        <!-- SCREEN 02: ENQUIRY ENTRY FORM (TAB-WISE A–L) -->
        <section class="enq-view" id="enqViewForm" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker" id="enqFormKicker">ENQ-01 · SCREEN 02 · NEW ENQUIRY</span>
              <h3 id="enqFormTitle">Enquiry Entry Form (Sections A–L)</h3>
              <p>Step through Tabs 01–05 with Next/Previous. Every dropdown is searchable — and reusable lists let you add new options directly to the database.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="enq-btn" id="enqBackToRegBtn">← Register</button>
            </div>
          </div>

          <nav class="enq-group-tabs" id="enqGroupTabs" role="tablist" aria-label="Enquiry Entry Tabs">
            <button type="button" class="enq-group-tab is-active" data-enq-group="01" role="tab" aria-selected="true">01 · Party &amp; Cargo</button>
            <button type="button" class="enq-group-tab" data-enq-group="02" role="tab" aria-selected="false">02 · Vehicle &amp; Route</button>
            <button type="button" class="enq-group-tab" data-enq-group="03" role="tab" aria-selected="false">03 · Ops &amp; Docs</button>
            <button type="button" class="enq-group-tab" data-enq-group="04" role="tab" aria-selected="false">04 · Commercial</button>
            <button type="button" class="enq-group-tab" data-enq-group="05" role="tab" aria-selected="false">05 · Follow-up &amp; System</button>
          </nav>

          <form id="enqEntryForm" autocomplete="off" novalidate></form>

          <div class="enq-footer-bar">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <div class="enq-step-nav">
                <button type="button" class="enq-btn is-sm" id="enqStepPrevBtn">← Previous</button>
                <span class="enq-step-label" id="enqStepLabel">Step 1 of 5</span>
                <button type="button" class="enq-btn is-sm is-primary" id="enqStepNextBtn">Next →</button>
              </div>
              <button type="button" class="enq-btn is-danger is-sm" id="enqResetBtn">Reset</button>
              <button type="button" class="enq-btn is-sm" id="enqCancelBtn">Cancel</button>
              <button type="button" class="enq-btn is-sm" id="enqViewSavedBtn">View Summary</button>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="enq-btn is-warning" id="enqSaveDraftBtn">Save Draft</button>
              <button type="button" class="enq-btn is-success" id="enqSaveBtn">Save Enquiry</button>
            </div>
          </div>
        </section>

        <!-- SCREEN 03: DROPDOWN LISTS SETUP (13 MASTERS) -->
        <section class="enq-view" id="enqViewMasters" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · SCREEN 03 · DROPDOWN LISTS SETUP</span>
              <h3>Dropdown Lists Setup (13 Reusable Lists)</h3>
              <p>Add, edit, or deactivate the reusable options shown inside Enquiry Form dropdowns (like Goods, Vehicles, Packaging, Payment Terms, and Hazard Classes).</p>
            </div>
          </div>
          <div class="enq-setup-note">
            <strong>Tip:</strong> You do not have to come here just to add a missing item while filling an Enquiry — type the new name inside any searchable dropdown on Screen 02 and click <em>Add New Option</em> to save it directly into the database.
          </div>
          <form class="enq-toolbar" id="enqMasterFilterForm" autocomplete="off" novalidate>
            <div class="enq-field" style="min-width:260px;">
              <label id="enqMasterSelect-lbl">Select Dropdown List</label>
              <div id="enqMasterSelectSlot"></div>
            </div>
            <div class="enq-field" style="flex:1 1 200px;">
              <label for="enqMasterSearch">Search Options</label>
              <input id="enqMasterSearch" name="enqMasterSearch" autocomplete="off" class="enq-input" type="search" placeholder="Code, name, or description...">
            </div>
            <button type="button" class="enq-btn is-primary" id="enqMasterRefreshBtn">Reload</button>
          </form>
          <form class="enq-section" id="enqMasterEditForm" autocomplete="off" novalidate style="padding:14px 16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong id="enqMasterFormTitle">Add New Option</strong>
              <button type="button" class="enq-btn is-sm" id="enqMasterCancelEdit" hidden>Cancel Edit</button>
            </div>
            <div class="enq-grid is-cols-4" id="enqMasterAddGrid"></div>
            <div style="margin-top:10px;display:flex;justify-content:flex-end;">
              <button type="submit" class="enq-btn is-success" id="enqMasterSaveBtn">+ Add Option</button>
            </div>
          </form>
          <div class="enq-table-wrap">
            <table class="enq-table is-compact">
              <thead><tr><th>Code</th><th>Option Name</th><th>Description / Attributes</th><th>Scope</th><th>Status</th><th>Action</th></tr></thead>
              <tbody id="enqMasterBody"><tr><td colspan="6" class="enq-empty">Select a dropdown list to load options.</td></tr></tbody>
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

    const masterOptionsList = (key, selectedVal) => {
      const def = MASTER_DEFS.find(m => m.key === key);
      if (!def) return [];
      const list = (state.masters[key] || []).filter(r => r.status === "Active" || String(r[def.pk]) === String(selectedVal ?? ""));
      return list.map(r => ({
        value: String(r[def.pk]),
        label: String(r.master_name || r.master_code || "") + (r.status !== "Active" ? " (Inactive)" : ""),
        meta: [r.master_code, r.unit_symbol, r.description].filter(Boolean).join(" · ")
      }));
    };

    const leadOptionsList = () => (state.leads || []).map(l => ({
      value: String(l.lead_id),
      label: `${l.lead_code || ("LD-" + l.lead_id)} · ${l.company_name || l.contact_person_name || "Unnamed Lead"}`,
      meta: [
        l.contact_person_name && `Contact: ${l.contact_person_name}`,
        l.contact_number && `Ph: ${l.contact_number}`,
        l.address && l.address,
        (l.source_name || l.lead_source) && `Source: ${l.source_name || l.lead_source}`
      ].filter(Boolean).join(" · ")
    }));

    const customerOptionsList = () => (state.customers || []).map(c => ({
      value: String(c.customer_id),
      label: `${c.customer_code || ("CST-" + c.customer_id)} · ${c.customer_name || "Unnamed Customer"}`,
      meta: [
        c.mobile_number && `Ph: ${c.mobile_number}`,
        (c.gstin || c.gst_number) && `GSTIN: ${c.gstin || c.gst_number}`,
        (c.pan || c.pan_number) && `PAN: ${c.pan || c.pan_number}`,
        c.primary_contact_person && `Contact: ${c.primary_contact_person}`,
        c.email_address && c.email_address
      ].filter(Boolean).join(" · ")
    }));

    const employeeOptionsList = () => (state.employees || []).map(e => ({
      value: String(e.employee_id),
      label: `${e.employee_name || ""}${e.employee_code ? " (" + e.employee_code + ")" : ""}`,
      meta: [e.department, e.designation, e.mobile_number || e.phone].filter(Boolean).join(" · ")
    }));

    const commodityOptionsList = () => {
      const seen = new Set();
      const opts = [];
      (state.masters.goods_categories || []).forEach(r => {
        if (r.status !== "Active" && String(r.goods_category_id) !== String(state.form.primary_goods_category_id || "")) return;
        const name = String(r.master_name || "").trim();
        if (!name || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        opts.push({
          value: name,
          label: name,
          meta: r.master_code ? `Saved list · ${r.master_code}` : "Saved commodity"
        });
      });
      const cur = String(state.form.commodity_name || "").trim();
      if (cur && !seen.has(cur.toLowerCase())) {
        opts.unshift({ value: cur, label: cur, meta: "Current value" });
      }
      return opts;
    };

    const formCodeOf = (id) => {
      const row = (state.masters.physical_forms || []).find(r => String(r.physical_form_id) === String(id || ""));
      return String(row?.master_code || "").toUpperCase();
    };

    const resolveLeadSourceLabel = (f) => {
      if (f.lead_source_label) return f.lead_source_label;
      if (f.lead_source_id) {
        const src = state.leadSources.find(s => String(s.source_id) === String(f.lead_source_id));
        if (src?.source_name) return src.source_name;
      }
      if (f.lead_id) {
        const lead = state.leads.find(l => String(l.lead_id) === String(f.lead_id));
        if (lead?.source_name || lead?.lead_source) return lead.source_name || lead.lead_source;
      }
      return "";
    };

    async function createMasterOption(key, rawName) {
      const def = MASTER_DEFS.find(m => m.key === key);
      const cleanName = String(rawName || "").trim().replace(/\s+/g, " ");
      if (!def || !cleanName) return { ok: false };
      const existing = (state.masters[key] || []).find(r => String(r.master_name || "").toLowerCase() === cleanName.toLowerCase());
      if (existing) {
        return { ok: true, value: String(existing[def.pk]), label: existing.master_name };
      }
      const body = {
        master_code: makeMasterCode(def.prefix, cleanName),
        master_name: cleanName,
        description: "Added from ENQ-01 searchable dropdown"
      };
      if (key === "quantity_units") {
        body.unit_symbol = cleanName.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase() || "UNIT";
        body.unit_dimension = "OTHER";
      }
      try {
        const res = await api(`/api/enq/masters/${key}`, body, "POST");
        const rec = res?.record;
        if (!rec) throw new Error("Server did not return created record.");
        state.masters[key] = [...(state.masters[key] || []), rec];
        showMsg(`Added "${rec.master_name}" to ${def.label} in the database.`, "success");
        syncFilterTypeSelect();
        return { ok: true, value: String(rec[def.pk]), label: rec.master_name };
      } catch (err) {
        if (err && (err.status === 409 || /duplicate|already exists/i.test(err.message || ""))) {
          try {
            const listRes = await api(`/api/enq/masters/${key}?include_inactive=true`);
            state.masters[key] = listRes?.records || state.masters[key] || [];
            const match = state.masters[key].find(r => String(r.master_name || "").toLowerCase() === cleanName.toLowerCase());
            if (match) return { ok: true, value: String(match[def.pk]), label: match.master_name };
          } catch (_) { /* fall through */ }
        }
        showMsg(err?.message || `Could not save "${cleanName}" to ${def.label}.`, "error");
        return { ok: false };
      }
    }

    function createAppSelectWidget(mountEl, cfg) {
      if (!mountEl) return null;
      mountEl.replaceChildren();
      if (!window.AppSelect || typeof window.AppSelect.create !== "function") {
        const fallback = document.createElement("select");
        fallback.id = cfg.id;
        fallback.name = cfg.name || cfg.id;
        fallback.className = "enq-select";
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = cfg.placeholder || "Select...";
        fallback.appendChild(blank);
        (cfg.options || []).forEach(o => {
          const opt = document.createElement("option");
          opt.value = o.value;
          opt.textContent = o.label;
          if (String(cfg.value ?? "") === String(o.value)) opt.selected = true;
          fallback.appendChild(opt);
        });
        fallback.addEventListener("change", () => cfg.onChange?.(fallback.value));
        mountEl.appendChild(fallback);
        return {
          setValue: (v) => { fallback.value = v ?? ""; },
          setOptions: (opts) => {
            fallback.replaceChildren(blank);
            (opts || []).forEach(o => {
              const opt = document.createElement("option");
              opt.value = o.value;
              opt.textContent = o.label;
              fallback.appendChild(opt);
            });
          }
        };
      }
      const inst = window.AppSelect.create({
        id: cfg.id,
        name: cfg.name || cfg.id,
        labelId: cfg.labelId || (cfg.id + "-lbl"),
        options: cfg.options || [],
        value: cfg.value ?? "",
        placeholder: cfg.placeholder || "Select or search...",
        searchPlaceholder: cfg.searchPlaceholder || "Type to search...",
        searchable: true,
        clearable: cfg.clearable !== false,
        emptyText: cfg.emptyText || "No matching options",
        allowCreate: Boolean(cfg.allowCreate),
        onCreate: cfg.onCreate || null,
        onChange: cfg.onChange || (() => {})
      });
      mountEl.appendChild(inst.el);
      return inst;
    }

    function syncFilterTypeSelect() {
      toolbarSelects.filterType?.setOptions([
        { value: "", label: "All Types", meta: "Show every enquiry type" },
        ...masterOptionsList("enquiry_types", state.typeFilter)
      ]);
    }

    function initToolbarSelects() {
      toolbarSelects.filterStatus = createAppSelectWidget($("enqFilterStatusSlot"), {
        id: "enqFilterStatus",
        name: "enqFilterStatus",
        labelId: "enqFilterStatus-lbl",
        placeholder: "All Statuses",
        searchPlaceholder: "Search status...",
        clearable: true,
        options: [
          { value: "", label: "All Statuses" },
          ...["Draft", "Open", "Quoted", "In Negotiation", "Confirmed", "Lost", "Closed"].map(s => ({ value: s, label: s }))
        ],
        value: state.statusFilter,
        onChange: (val) => { state.statusFilter = val || ""; loadRegister(); }
      });
      toolbarSelects.filterType = createAppSelectWidget($("enqFilterTypeSlot"), {
        id: "enqFilterType",
        name: "enqFilterType",
        labelId: "enqFilterType-lbl",
        placeholder: "All Types",
        searchPlaceholder: "Search enquiry type...",
        clearable: true,
        options: masterOptionsList("enquiry_types", state.typeFilter),
        value: state.typeFilter,
        onChange: (val) => { state.typeFilter = val || ""; renderRegisterTable(); }
      });
      toolbarSelects.sortBy = createAppSelectWidget($("enqSortBySlot"), {
        id: "enqSortBy",
        name: "enqSortBy",
        labelId: "enqSortBy-lbl",
        placeholder: "Newest First",
        searchPlaceholder: "Search sort order...",
        clearable: false,
        options: [
          { value: "enquiry_id:desc", label: "Newest First" },
          { value: "enquiry_id:asc", label: "Oldest First" },
          { value: "customer_name:asc", label: "Company A–Z" },
          { value: "enquiry_status:asc", label: "Status" },
          { value: "modified_at:desc", label: "Recently Modified" }
        ],
        value: state.sortBy,
        onChange: (val) => { state.sortBy = val || "enquiry_id:desc"; renderRegisterTable(); }
      });
      toolbarSelects.masterSelect = createAppSelectWidget($("enqMasterSelectSlot"), {
        id: "enqMasterSelect",
        name: "enqMasterSelect",
        labelId: "enqMasterSelect-lbl",
        placeholder: "Select Dropdown List...",
        searchPlaceholder: "Search 13 lists...",
        clearable: false,
        options: MASTER_DEFS.map(m => ({ value: m.key, label: m.label, meta: `Prefix: ${m.prefix}` })),
        value: state.masterAdminKey,
        onChange: (val) => {
          if (!val) return;
          state.masterAdminKey = val;
          renderMasterForm();
          loadMasterAdmin();
        }
      });
    }

    const ctrl = (id, label, inputHtml, spanClass = "") => `
      <div class="enq-field${spanClass ? " " + spanClass : ""}">
        <label for="${id}">${label}</label>
        ${inputHtml}
      </div>`;

    const asCtrl = (id, label, cfg, spanClass = "") => {
      pendingFormSelects.push({ ...cfg, id, name: cfg.name || id, labelId: id + "-lbl" });
      return `
        <div class="enq-field${spanClass ? " " + spanClass : ""}">
          <label id="${id}-lbl">${label}</label>
          <div class="enq-as-slot" data-as-slot="${id}"></div>
        </div>`;
    };

    const masterAsCtrl = (id, label, key, value, onChange, opts = {}) => {
      const def = MASTER_DEFS.find(m => m.key === key);
      const canCreate = def ? def.allowCreate !== false && opts.allowCreate !== false : false;
      return asCtrl(id, label, {
        name: opts.name || id,
        value: value ?? "",
        options: masterOptionsList(key, value),
        placeholder: opts.placeholder || (canCreate ? "Search or type to add..." : "Search..."),
        searchPlaceholder: canCreate ? `Search or add ${def?.label || "option"}...` : `Search ${def?.label || "option"}...`,
        emptyText: canCreate ? "No match — keep typing and click Add New Option" : "No matching options",
        allowCreate: canCreate,
        onCreate: canCreate ? (q) => createMasterOption(key, q) : null,
        onChange
      }, opts.span || "");
    };

    const txt = (id, name, val, opts = {}) => {
      const ac = opts.ac || "off";
      const attr = opts.arr ? `data-arr="${opts.arr}" data-i="${opts.i}" data-k="${opts.k}"` : `data-f="${opts.f || name}"`;
      return `<input id="${id}" name="${name}" type="${opts.type || "text"}" autocomplete="${ac}" class="enq-input" ${attr} value="${esc(val ?? "")}"${opts.ph ? ` placeholder="${esc(opts.ph)}"` : ""}${opts.min !== undefined ? ` min="${opts.min}"` : ""}${opts.step !== undefined ? ` step="${opts.step}"` : ""}${opts.maxlength ? ` maxlength="${opts.maxlength}"` : ""}${opts.ro ? " readonly" : ""}${opts.rerender ? ' data-rerender="1"' : ""}>`;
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
      <section class="enq-section ${toneClass}" id="enqSec${key}" data-sec="${key}">
        <div class="enq-section-head">
          <span class="enq-sec-title"><span class="enq-sec-badge">${key}</span> ${esc(title)}</span>
          <span class="enq-sec-sub">${esc(sub)}</span>
        </div>
        <div class="enq-sec-body">${innerHtml}</div>
      </section>`;

    function mountFormSelects(container) {
      const list = pendingFormSelects;
      pendingFormSelects = [];
      list.forEach(cfg => {
        const slot = container.querySelector(`[data-as-slot="${cfg.id}"]`);
        if (slot) createAppSelectWidget(slot, cfg);
      });
    }

    function syncEnquiryGroupTabs() {
      const idx = Math.max(0, GROUP_ORDER.indexOf(state.activeGroup));
      host.querySelectorAll("[data-enq-group]").forEach(b => {
        const active = b.dataset.enqGroup === state.activeGroup;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      host.querySelectorAll("[data-enq-panel]").forEach(p => { p.hidden = p.dataset.enqPanel !== state.activeGroup; });
      const prevBtn = $("enqStepPrevBtn");
      const nextBtn = $("enqStepNextBtn");
      const stepLbl = $("enqStepLabel");
      if (stepLbl) stepLbl.textContent = `Tab ${idx + 1} of ${GROUP_ORDER.length} · ${GROUP_LABELS[state.activeGroup] || ""}`;
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.disabled = idx >= GROUP_ORDER.length - 1;
    }

    function switchEnquiryGroup(group) {
      if (!GROUP_ORDER.includes(group)) return;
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
        api("/api/employees").then(r => { state.employees = r?.employees || []; }).catch(() => { state.employees = []; })
      );
      await Promise.all(jobs);
      syncFilterTypeSelect();
    }

    async function handleLeadSelected(leadId) {
      state.form.lead_id = leadId || "";
      state.linkedProfileHint = "";
      if (!leadId) {
        state.form.business_profile_id = "";
        state.form.lead_source_label = "";
        renderEntryForm();
        return;
      }
      const lead = state.leads.find(l => String(l.lead_id) === String(leadId));
      if (lead) {
        state.form.company_name = lead.company_name || lead.contact_person_name || "";
        state.form.contact_person = lead.contact_person_name || "";
        state.form.mobile = lead.contact_number || "";
        state.form.party_address = lead.address || "";
        if (lead.source_id) state.form.lead_source_id = String(lead.source_id);
        state.form.lead_source_label = lead.source_name || lead.lead_source || resolveLeadSourceLabel(state.form);
      }
      renderEntryForm();
      try {
        const res = await api(`/api/leads/${encodeURIComponent(leadId)}/business-profile`);
        if (String(state.form.lead_id) !== String(leadId)) return;
        const lObj = res?.lead || {};
        const pd = lObj.profile_data || {};
        const hints = [];
        if (lObj.lead_source) {
          state.form.lead_source_label = lObj.lead_source;
          hints.push(`Source: ${lObj.lead_source}`);
        }
        if (lObj.source_id) state.form.lead_source_id = String(lObj.source_id);
        if (lObj.business_profile_id) {
          state.form.business_profile_id = String(lObj.business_profile_id);
          hints.push(`Qualification Profile: BP-${lObj.business_profile_id}`);
        } else {
          state.form.business_profile_id = "";
        }
        const bidFlag = String(lObj.bidding_tendering || pd["44"] || "").trim().toLowerCase();
        if (bidFlag === "yes") {
          state.form.customer_bidding_tendering = true;
          const modeRaw = String(lObj.bidding_online || pd["45"] || "").toUpperCase();
          if (modeRaw.includes("OFFLINE") && !modeRaw.includes("BOTH")) state.form.bidding_mode = "OFFLINE";
          else if (modeRaw.includes("BOTH")) state.form.bidding_mode = "BOTH";
          else state.form.bidding_mode = "ONLINE";
          const url = String(lObj.bidding_portal_link || pd["46"] || "").trim();
          if (safeHttpUrl(url)) state.form.bidding_portal_url = url;
          const tenderOpt = (state.masters.enquiry_types || []).find(t => /tender|bid/i.test(String(t.master_name || "") + " " + String(t.master_code || "")));
          if (tenderOpt && !state.form.enquiry_type_id) {
            state.form.enquiry_type_id = String(tenderOpt.enquiry_type_id);
          }
          hints.push("Bidding/Tender detected → Enquiry Type suggested as Tender");
        }
        const dgFlag = String(lObj.dangerous_goods || pd["47"] || "").trim().toLowerCase();
        if (dgFlag === "yes") {
          hints.push("Dangerous Goods noted in Lead profile (review Hazmat B7)");
        }
        state.linkedProfileHint = hints.join(" · ");
        renderEntryForm();
      } catch {
        // Non-blocking: lead fields already populated from /api/leads/search
      }
    }

    // ---------- SCREEN 01: REGISTER ----------
    async function loadRegister() {
      const q = ($("enqSearchInput")?.value || "").trim();
      const status = (state.statusFilter || "").trim();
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
      const typeFilter = state.typeFilter || "";
      let list = state.enquiries.filter(r => !typeFilter || String(r.enquiry_type_id || "") === String(typeFilter));
      const [sk, sd] = (state.sortBy || "enquiry_id:desc").split(":");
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
        state.linkedProfileHint = "";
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
        ["Enquiry Source", resolveLeadSourceLabel(f) || "—"],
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

    // ---------- SCREEN 02: TAB-WISE A–L ENTRY FORM ----------
    function renderEntryForm() {
      const f = state.form;
      const formEl = $("enqEntryForm");
      if (!formEl) return;
      pendingFormSelects = [];

      const partyType = ["lead", "customer", "new"].includes(f.subject_type) ? f.subject_type : "lead";
      const autoSourceLabel = resolveLeadSourceLabel(f);

      const partySelectorHtml = `
        <div class="enq-party-bar" role="radiogroup" aria-label="Enquiry Party Category">
          <button type="button" class="enq-party-pill${partyType === "lead" ? " is-active" : ""}" data-party-type="lead" role="radio" aria-checked="${partyType === "lead"}">
            <strong>1 · From Lead (Qualified)</strong>
            <span>Search by Lead ID, Company, Contact, Mobile or City</span>
          </button>
          <button type="button" class="enq-party-pill${partyType === "customer" ? " is-active" : ""}" data-party-type="customer" role="radio" aria-checked="${partyType === "customer"}">
            <strong>2 · Existing Customer</strong>
            <span>Search Customer Master (CST-01) by Code, Name, Mobile, GSTIN, PAN</span>
          </button>
          <button type="button" class="enq-party-pill${partyType === "new" ? " is-active" : ""}" data-party-type="new" role="radio" aria-checked="${partyType === "new"}">
            <strong>3 · Brand New (Direct)</strong>
            <span>First record in Lead Management (LDM-01)</span>
          </button>
        </div>`;

      const brandNewBox = partyType === "new" ? `
        <div class="enq-new-party-box">
          <div>
            <strong>Brand New Party — Record in Lead Management (LDM-01) First</strong>
            <p>To keep Lead and Customer records clean, create new companies in Lead Management (LDM-01) first. Once added, click Refresh Leads to pick them right back here with auto-fetched details.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="enq-btn is-primary" id="enqOpenObpBtn">Open Lead Management (LDM-01) →</button>
            <button type="button" class="enq-btn erp-refresh-circle-btn" id="enqRefreshLeadsBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
          </div>
        </div>` : "";

      const partySearchHtml = partyType === "lead"
        ? asCtrl("enqLeadId", 'Select Lead (Multi-field Search) <span class="enq-req">*</span>', {
            name: "lead_id",
            value: f.lead_id,
            options: leadOptionsList(),
            placeholder: "Search Lead ID, Company, Contact, Mobile...",
            searchPlaceholder: "Lead ID, name, mobile, city, source...",
            emptyText: "No matching leads found",
            onChange: (val) => handleLeadSelected(val)
          }, "is-span-2")
        : partyType === "customer"
          ? asCtrl("enqCustomerId", 'Select Customer (CST-01) <span class="enq-req">*</span>', {
              name: "customer_id",
              value: f.customer_id,
              options: customerOptionsList(),
              placeholder: "Search Customer ID, Name, Mobile, GSTIN, PAN...",
              searchPlaceholder: "Code, name, mobile, GSTIN, PAN, email...",
              emptyText: "No customers in Customer Master (CST-01) yet — switch to From Lead or add in Master Data.",
              onChange: (val) => {
                state.form.customer_id = val || "";
                state.linkedProfileHint = "";
                const c = state.customers.find(x => String(x.customer_id) === String(val));
                if (c) {
                  state.form.company_name = c.customer_name || "";
                  state.form.contact_person = c.primary_contact_person || "";
                  state.form.mobile = c.mobile_number || "";
                  state.form.email = c.email_address || "";
                  state.form.party_address = c.registered_address || c.address || "";
                }
                renderEntryForm();
              }
            }, "is-span-2")
          : "";

      const secA = secWrap("A", "Enquiry Identification & Party Information", "Choose category, search Lead/Customer, and auto-fill party details", "", `
        ${partySelectorHtml}
        ${brandNewBox}
        ${state.linkedProfileHint ? `<div class="enq-bp-hint">${esc(state.linkedProfileHint)}</div>` : ""}
        <div class="enq-grid is-cols-4">
          ${partySearchHtml}
          ${ctrl("enqEnquiryNumber", "Enquiry ID (Auto)", txt("enqEnquiryNumber", "enquiry_number", f.enquiry_number || "Auto-generated on Save", { ro: true }))}
          ${ctrl("enqEnquiryDate", "Enquiry Date (Auto)", txt("enqEnquiryDate", "enquiry_date", String(f.enquiry_date || "").slice(0, 10), { type: "date", ro: true }))}
          ${partyType === "lead" || autoSourceLabel
            ? ctrl("enqLeadSourceAuto", "Enquiry Source (Auto from Lead)", txt("enqLeadSourceAuto", "lead_source_label", autoSourceLabel || "Auto-captured when Lead is selected", { ro: true }))
            : asCtrl("enqLeadSourceId", "Enquiry Source (Optional)", {
                name: "lead_source_id",
                value: f.lead_source_id,
                options: (state.leadSources || []).map(s => ({ value: String(s.source_id), label: s.source_name, meta: s.source_code || "" })),
                placeholder: "Select source...",
                onChange: (val) => { state.form.lead_source_id = val || ""; }
              })}
          ${masterAsCtrl("enqTypeId", "Enquiry Type", "enquiry_types", f.enquiry_type_id, (val) => { state.form.enquiry_type_id = val || ""; }, { name: "enquiry_type_id" })}
          ${ctrl("enqCompanyName", "Company Name", txt("enqCompanyName", "company_name", f.company_name || f.customer_name, { ac: "organization", ph: "Auto-filled from Lead / Customer" }), "is-span-2")}
          ${ctrl("enqContactPerson", "Contact Person", txt("enqContactPerson", "contact_person", f.contact_person, { ac: "name" }))}
          ${ctrl("enqContactNumber", "Contact Number", txt("enqContactNumber", "mobile", f.mobile, { type: "tel", ac: "tel" }))}
          ${asCtrl("enqHandledByEmp", "Enquiry Handled By (Employee)", {
            name: "handled_by_employee_id",
            value: f.handled_by_employee_id,
            options: employeeOptionsList(),
            placeholder: "Search employee name, code, dept...",
            emptyText: "No employees found in Employee Master",
            onChange: (val) => { state.form.handled_by_employee_id = val || ""; }
          })}
          ${ctrl("enqCustRefNo", "Customer Reference Number", txt("enqCustRefNo", "customer_reference_no", f.customer_reference_no, { ph: "RFQ / PO / Mail ref" }))}
          ${asCtrl("enqCommodityName", 'Primary Goods / Commodity <span class="enq-req">*</span>', {
            name: "commodity_name",
            value: f.commodity_name,
            options: commodityOptionsList(),
            placeholder: "Search or type to add commodity...",
            searchPlaceholder: "Type commodity (e.g. Steel Coils)...",
            emptyText: "No match — keep typing and click Add New Option",
            allowCreate: true,
            onCreate: async (q) => {
              const res = await createMasterOption("goods_categories", q);
              if (res && res.ok) {
                state.form.primary_goods_category_id = res.value;
                return { ok: true, value: res.label, label: res.label };
              }
              return { ok: false };
            },
            onChange: (val) => {
              state.form.commodity_name = val || "";
              const found = (state.masters.goods_categories || []).find(r => String(r.master_name || "").toLowerCase() === String(val || "").toLowerCase());
              state.form.primary_goods_category_id = found ? String(found.goods_category_id) : "";
            }
          }, "is-span-2")}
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
              ${masterAsCtrl(`enqCiNog${i}`, "Nature of Goods", "nature_of_goods", c.nature_of_goods_id, v => { c.nature_of_goods_id = v || ""; }, { name: `cargo_nog_${i}` })}
              ${ctrl(`enqCiName${i}`, 'Goods Name <span class="enq-req">*</span>', txt(`enqCiName${i}`, `cargo_name_${i}`, c.item_name, { arr: "cargo_items", i, k: "item_name" }))}
              ${masterAsCtrl(`enqCiCat${i}`, "Goods Category", "goods_categories", c.goods_category_id, v => { c.goods_category_id = v || ""; }, { name: `cargo_cat_${i}` })}
              ${asCtrl(`enqCiCls${i}`, "Cargo Classification", {
                name: `cargo_cls_${i}`, value: c.cargo_classification || "ORDINARY", clearable: false,
                options: [{ value: "ORDINARY", label: "Ordinary Cargo" }, { value: "SPECIAL", label: "Special Cargo" }, { value: "HAZARDOUS", label: "Hazardous Cargo" }],
                onChange: v => { c.cargo_classification = v || "ORDINARY"; renderEntryForm(); }
              })}
              ${masterAsCtrl(`enqCiForm${i}`, "Physical Form", "physical_forms", c.physical_form_id, v => { c.physical_form_id = v || ""; renderEntryForm(); }, { name: `cargo_form_${i}`, allowCreate: false })}
              ${asCtrl(`enqCiHand${i}`, "Cargo Handling Type", {
                name: `cargo_hand_${i}`, value: c.cargo_handling_type || "PACKAGED", clearable: false,
                options: ["PACKAGED", "LOOSE", "BULK", "SPECIAL_CONTAINER"].map(x => ({ value: x, label: x.replace(/_/g, " ") })),
                onChange: v => { c.cargo_handling_type = v || "PACKAGED"; renderEntryForm(); }
              })}
              ${ctrl(`enqCiVal${i}`, "Goods Value", txt(`enqCiVal${i}`, `cargo_val_${i}`, c.goods_value, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "goods_value" }))}
              ${ctrl(`enqCiDesc${i}`, "Goods Description", txt(`enqCiDesc${i}`, `cargo_desc_${i}`, c.cargo_description, { arr: "cargo_items", i, k: "cargo_description" }))}
              <div class="enq-field">${chk(`enqCiSpc${i}`, `cargo_spc_${i}`, "Special Handling Required", c.special_handling_required, { arr: "cargo_items", i, k: "special_handling_required" })}</div>
              <div class="enq-field">${chk(`enqCiHaz${i}`, `cargo_haz_${i}`, "Hazardous Cargo (All Forms)", c.is_hazardous, { arr: "cargo_items", i, k: "is_hazardous" })}</div>
              ${ctrl(`enqCiRem${i}`, "Cargo Remarks", txt(`enqCiRem${i}`, `cargo_rem_${i}`, c.remarks, { arr: "cargo_items", i, k: "remarks" }), "is-span-2")}
            </div>
            ${fc === "SOLID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B2 · Solid Goods Details</p><div class="enq-grid is-cols-4">
              ${masterAsCtrl(`enqSldPkg${i}`, "Packaging Type", "packaging_types", c.packaging_type_id, v => { c.packaging_type_id = v || ""; }, { name: `sld_pkg_${i}` })}
              ${ctrl(`enqSldCnt${i}`, "Number of Packages", txt(`enqSldCnt${i}`, `sld_cnt_${i}`, c.package_count, { type: "number", min: 0, arr: "cargo_items", i, k: "package_count" }))}
              ${ctrl(`enqSldQty${i}`, "Total Cargo Quantity", txt(`enqSldQty${i}`, `sld_qty_${i}`, c.quantity, { type: "number", min: 0, step: "0.001", arr: "cargo_items", i, k: "quantity" }))}
              ${masterAsCtrl(`enqSldUnit${i}`, "Quantity Unit", "quantity_units", c.quantity_unit_id, v => { c.quantity_unit_id = v || ""; }, { name: `sld_unit_${i}` })}
              ${ctrl(`enqSldWt${i}`, "Approx Gross Weight (KG)", txt(`enqSldWt${i}`, `sld_wt_${i}`, c.gross_weight_kg, { type: "number", min: 0, step: "0.001", arr: "cargo_items", i, k: "gross_weight_kg" }))}
              ${ctrl(`enqSldL${i}`, "Length", txt(`enqSldL${i}`, `sld_l_${i}`, c.length_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "length_val" }))}
              ${ctrl(`enqSldW${i}`, "Width", txt(`enqSldW${i}`, `sld_w_${i}`, c.width_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "width_val" }))}
              ${ctrl(`enqSldH${i}`, "Height", txt(`enqSldH${i}`, `sld_h_${i}`, c.height_val, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "height_val" }))}
              ${asCtrl(`enqSldDu${i}`, "Dimension Unit", {
                name: `sld_du_${i}`, value: c.dimension_unit || "ft", clearable: false,
                options: ["ft", "in", "cm", "m"].map(x => ({ value: x, label: x })),
                onChange: v => { c.dimension_unit = v || "ft"; }
              })}
              <div class="enq-field">${chk(`enqSldStk${i}`, `sld_stk_${i}`, "Stackable Cargo", c.is_stackable, { arr: "cargo_items", i, k: "is_stackable" })}</div>
              <div class="enq-field">${chk(`enqSldFrg${i}`, `sld_frg_${i}`, "Fragile Cargo", c.is_fragile, { arr: "cargo_items", i, k: "is_fragile" })}</div>
              ${ctrl(`enqSldIns${i}`, "Loading Instructions", txt(`enqSldIns${i}`, `sld_ins_${i}`, c.handling_instructions, { arr: "cargo_items", i, k: "handling_instructions" }))}
            </div></div>` : ""}
            ${fc === "PACKAGED_LIQUID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B3 · Packaged Liquid Cargo Details</p><div class="enq-grid is-cols-4">
              ${ctrl(`enqPlCat${i}`, "Liquid Category", txt(`enqPlCat${i}`, `pl_cat_${i}`, c.liquid_category, { arr: "cargo_items", i, k: "liquid_category" }))}
              ${masterAsCtrl(`enqPlPkg${i}`, "Packaging Type", "packaging_types", c.packaging_type_id, v => { c.packaging_type_id = v || ""; }, { name: `pl_pkg_${i}` })}
              ${ctrl(`enqPlCnt${i}`, "Number of Containers", txt(`enqPlCnt${i}`, `pl_cnt_${i}`, c.container_count, { type: "number", min: 0, arr: "cargo_items", i, k: "container_count" }))}
              ${ctrl(`enqPlCap${i}`, "Capacity Per Container", txt(`enqPlCap${i}`, `pl_cap_${i}`, c.container_capacity, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "container_capacity" }))}
              ${masterAsCtrl(`enqPlCapU${i}`, "Capacity Unit", "quantity_units", c.container_capacity_unit_id, v => { c.container_capacity_unit_id = v || ""; }, { name: `pl_capu_${i}` })}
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
              ${asCtrl(`enqGsFrm${i}`, "Storage Form", {
                name: `gs_frm_${i}`, value: c.gas_storage_form || "",
                options: ["COMPRESSED", "LIQUEFIED", "CRYOGENIC", "DISSOLVED"].map(x => ({ value: x, label: x })),
                onChange: v => { c.gas_storage_form = v || ""; }
              })}
              ${ctrl(`enqGsCnt${i}`, "Number of Cylinders", txt(`enqGsCnt${i}`, `gs_cnt_${i}`, c.cylinder_count, { type: "number", min: 0, arr: "cargo_items", i, k: "cylinder_count" }))}
              ${ctrl(`enqGsCap${i}`, "Cylinder Capacity", txt(`enqGsCap${i}`, `gs_cap_${i}`, c.cylinder_capacity, { type: "number", min: 0, step: "0.01", arr: "cargo_items", i, k: "cylinder_capacity" }))}
              ${masterAsCtrl(`enqGsCapU${i}`, "Capacity Unit", "quantity_units", c.cylinder_capacity_unit_id, v => { c.cylinder_capacity_unit_id = v || ""; }, { name: `gs_capu_${i}` })}
              ${ctrl(`enqGsPrs${i}`, "Pressure Rating (Bar)", txt(`enqGsPrs${i}`, `gs_prs_${i}`, c.pressure_rating_bar, { type: "number", min: 0, step: "0.1", arr: "cargo_items", i, k: "pressure_rating_bar" }))}
              ${ctrl(`enqGsVeh${i}`, "Special Vehicle Req.", txt(`enqGsVeh${i}`, `gs_veh_${i}`, c.special_vehicle_requirement, { arr: "cargo_items", i, k: "special_vehicle_requirement" }), "is-span-2")}
            </div></div>` : ""}
            ${fc === "SEMI_SOLID" ? `<div class="enq-cond-box"><p class="enq-cond-title">B6 · Semi-Solid Cargo Details</p><div class="enq-grid is-cols-4">
              ${masterAsCtrl(`enqSsPkg${i}`, "Packaging / Storage Type", "packaging_types", c.packaging_type_id, v => { c.packaging_type_id = v || ""; }, { name: `ss_pkg_${i}` })}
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
                ${masterAsCtrl(`enqHzCls${i}`, 'Hazard Class (UN) <span class="enq-req">*</span>', "hazard_classifications", h.hazard_class_id, v => { h.hazard_class_id = v || ""; }, { name: `hz_cls_${i}` })}
                ${ctrl(`enqHzUn${i}`, "UN Number", txt(`enqHzUn${i}`, `hz_un_${i}`, h.un_number, { arr: "hazardous_assessments", i, k: "un_number", ph: "e.g., UN1263" }))}
                ${ctrl(`enqHzPsn${i}`, "Proper Shipping Name", txt(`enqHzPsn${i}`, `hz_psn_${i}`, h.proper_shipping_name, { arr: "hazardous_assessments", i, k: "proper_shipping_name" }))}
                ${ctrl(`enqHzSub${i}`, "Subsidiary Risk", txt(`enqHzSub${i}`, `hz_sub_${i}`, h.subsidiary_risk, { arr: "hazardous_assessments", i, k: "subsidiary_risk" }))}
                ${asCtrl(`enqHzPg${i}`, "Packing Group", {
                  name: `hz_pg_${i}`, value: h.packing_group || "NA", clearable: false,
                  options: ["I", "II", "III", "NA"].map(x => ({ value: x, label: x })),
                  onChange: v => { h.packing_group = v || "NA"; }
                })}
                ${ctrl(`enqHzFp${i}`, "Flash Point (°C)", txt(`enqHzFp${i}`, `hz_fp_${i}`, h.flash_point_celsius, { type: "number", step: "0.1", arr: "hazardous_assessments", i, k: "flash_point_celsius" }))}
                ${asCtrl(`enqHzVs${i}`, "Verification Status", {
                  name: `hz_vs_${i}`, value: h.verification_status || "Pending Verification", clearable: false,
                  options: ["Pending Verification", "Verified", "Rejected"].map(x => ({ value: x, label: x })),
                  onChange: v => { h.verification_status = v || "Pending Verification"; }
                })}
                ${ctrl(`enqHzMsds${i}`, "SDS / MSDS Document URL", txt(`enqHzMsds${i}`, `hz_msds_${i}`, h.msds_file_url, { type: "url", arr: "hazardous_assessments", i, k: "msds_file_url", ph: "https://..." }))}
                ${ctrl(`enqHzEcn${i}`, "Emergency Contact", txt(`enqHzEcn${i}`, `hz_ecn_${i}`, h.emergency_contact_name, { ac: "name", arr: "hazardous_assessments", i, k: "emergency_contact_name" }))}
                ${ctrl(`enqHzEcp${i}`, "Emergency Phone", txt(`enqHzEcp${i}`, `hz_ecp_${i}`, h.emergency_contact_phone, { type: "tel", ac: "tel", arr: "hazardous_assessments", i, k: "emergency_contact_phone" }))}
                ${ctrl(`enqHzVrm${i}`, "Verification Remarks", txt(`enqHzVrm${i}`, `hz_vrm_${i}`, h.verification_remarks, { arr: "hazardous_assessments", i, k: "verification_remarks" }))}
              </div>
            </div>`).join("") : `<span class="enq-help">Keep unchecked for non-hazardous cargo. Works independently with Solid, Packaged Liquid, Bulk Liquid, Gaseous, and Semi-Solid.</span>`}
        </div>`);

      const secC = secWrap("C", "Vehicle Requirement", "Customer requirement only (separate from actual fleet allocation)", "", `
        <div class="enq-grid is-cols-4">
          ${masterAsCtrl("enqVehType", "Required Vehicle Type", "vehicle_types", f.vehicle_type_id, v => { state.form.vehicle_type_id = v || ""; }, { name: "vehicle_type_id" })}
          ${ctrl("enqVehCat", "Vehicle Category", txt("enqVehCat", "vehicle_category", f.vehicle_category, { ph: "HCV / MCV / LCV / Trailer" }))}
          ${masterAsCtrl("enqVehBody", "Body Type", "vehicle_body_types", f.vehicle_body_type_id, v => { state.form.vehicle_body_type_id = v || ""; }, { name: "vehicle_body_type_id" })}
          ${ctrl("enqVehCnt", "Number of Vehicles", txt("enqVehCnt", "expected_vehicle_count", f.expected_vehicle_count, { type: "number", min: 1 }))}
          ${ctrl("enqBodyL", "Body Length (ft)", txt("enqBodyL", "body_length_ft", f.body_length_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqBodyW", "Body Width (ft)", txt("enqBodyW", "body_width_ft", f.body_width_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqBodyH", "Body Height (ft)", txt("enqBodyH", "body_height_ft", f.body_height_ft, { type: "number", min: 0, step: "0.1" }))}
          ${ctrl("enqPayload", "Required Payload Capacity", txt("enqPayload", "required_payload_capacity", f.required_payload_capacity, { type: "number", min: 0, step: "0.01" }))}
          ${masterAsCtrl("enqPayloadUnit", "Payload Unit", "quantity_units", f.payload_unit_id, v => { state.form.payload_unit_id = v || ""; }, { name: "payload_unit_id" })}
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
                  ${asCtrl(`enqEqStg${i}`, "Stage", {
                    name: `eq_stg_${i}`, value: eq.stage || "LOADING", clearable: false,
                    options: ["LOADING", "UNLOADING", "BOTH"].map(x => ({ value: x, label: x })),
                    onChange: v => { eq.stage = v || "LOADING"; }
                  })}
                  ${masterAsCtrl(`enqEqTyp${i}`, "Equipment Type", "equipment_types", eq.equipment_type_id, v => { eq.equipment_type_id = v || ""; }, { name: `eq_typ_${i}` })}
                  ${ctrl(`enqEqQty${i}`, "Quantity", txt(`enqEqQty${i}`, `eq_qty_${i}`, eq.quantity_required, { type: "number", min: 1, arr: "equipment_requirements", i, k: "quantity_required" }))}
                  ${asCtrl(`enqEqPrv${i}`, "Provided By", {
                    name: `eq_prv_${i}`, value: eq.provided_by || "CUSTOMER", clearable: false,
                    options: ["CUSTOMER", "TRANSPORTER", "THIRD_PARTY"].map(x => ({ value: x, label: x.replace(/_/g, " ") })),
                    onChange: v => { eq.provided_by = v || "CUSTOMER"; }
                  })}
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
                ${masterAsCtrl(`enqDcTyp${i}`, "Document Type", "document_types", doc.document_type_id, v => { doc.document_type_id = v || ""; }, { name: `doc_typ_${i}` })}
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
          ${masterAsCtrl("enqRateBasis", "Rate Basis", "rate_basis", f.rate_basis_id, v => { state.form.rate_basis_id = v || ""; }, { name: "rate_basis_id" })}
          ${ctrl("enqFrtResp", "Freight Payment Resp.", txt("enqFrtResp", "freight_payment_responsibility", f.freight_payment_responsibility, { ph: "Paid / To-Pay / TBB" }))}
          ${masterAsCtrl("enqPayTerm", "Payment Terms", "payment_terms", f.payment_term_id, v => { state.form.payment_term_id = v || ""; }, { name: "payment_term_id" })}
          ${ctrl("enqCredDays", "Credit Period (Days)", txt("enqCredDays", "credit_period_days", f.credit_period_days, { type: "number", min: 0 }))}
          ${ctrl("enqBillFreq", "Billing Frequency", txt("enqBillFreq", "billing_frequency", f.billing_frequency, { ph: "Per Trip / Weekly / Monthly" }))}
          ${ctrl("enqLdChgAmt", "Loading Charges", txt("enqLdChgAmt", "loading_charges_amount", f.loading_charges_amount, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqUlChgAmt", "Unloading Charges", txt("enqUlChgAmt", "unloading_charges_amount", f.unloading_charges_amount, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqDetChg", "Detention Charges", txt("enqDetChg", "detention_charges_text", f.detention_charges_text))}
          ${ctrl("enqOthChg", "Other Additional Charges", txt("enqOthChg", "other_additional_charges", f.other_additional_charges))}
          ${ctrl("enqGstReq", "GST Requirement", txt("enqGstReq", "gst_requirement", f.gst_requirement, { ph: "FCM / RCM" }))}
          <div class="enq-flag-card">${chk("enqBidFlag", "customer_bidding_tendering", "Bidding / Tendering?", f.customer_bidding_tendering)}</div>
          ${f.customer_bidding_tendering ? asCtrl("enqBidMode", "Bidding Mode", {
            name: "bidding_mode", value: f.bidding_mode || "ONLINE", clearable: false,
            options: ["ONLINE", "OFFLINE", "BOTH"].map(x => ({ value: x, label: x })),
            onChange: v => { state.form.bidding_mode = v || "ONLINE"; renderEntryForm(); }
          }) : ""}
          ${(f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE") ? ctrl("enqBidUrl", "Bidding Portal URL", txt("enqBidUrl", "bidding_portal_url", f.bidding_portal_url, { type: "url", ph: "https://..." }), "is-span-2") : ""}
          ${ctrl("enqComRem", "Commercial Remarks", area("enqComRem", "commercial_remarks", f.commercial_remarks), "is-span-full")}
        </div>`);

      const secJ = secWrap("J", "Expected Business / Opportunity Details", "Forecast volume, revenue & contract horizon", "is-amber", `
        <div class="enq-grid is-cols-4">
          ${ctrl("enqMonTrips", "Expected Monthly Trips", txt("enqMonTrips", "expected_monthly_trips", f.expected_monthly_trips, { type: "number", min: 0 }))}
          ${ctrl("enqMonQty", "Expected Monthly Quantity", txt("enqMonQty", "expected_monthly_quantity", f.expected_monthly_quantity, { type: "number", min: 0, step: "0.001" }))}
          ${masterAsCtrl("enqMonUnit", "Quantity Unit", "quantity_units", f.monthly_quantity_unit_id, v => { state.form.monthly_quantity_unit_id = v || ""; }, { name: "monthly_quantity_unit_id" })}
          ${ctrl("enqMonVal", "Expected Monthly Value", txt("enqMonVal", "expected_monthly_value", f.expected_monthly_value, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqAnnVal", "Expected Annual Value", txt("enqAnnVal", "expected_annual_value", f.expected_annual_value, { type: "number", min: 0, step: "0.01" }))}
          ${ctrl("enqStartDt", "Expected Business Start Date", txt("enqStartDt", "expected_business_start_date", String(f.expected_business_start_date || "").slice(0, 10), { type: "date" }))}
          ${ctrl("enqContDur", "Expected Contract Duration", txt("enqContDur", "expected_contract_duration", f.expected_contract_duration, { type: "number", min: 0 }))}
          ${asCtrl("enqContUnit", "Contract Duration Unit", {
            name: "contract_duration_unit", value: f.contract_duration_unit || "Months", clearable: false,
            options: ["Days", "Months", "Years"].map(x => ({ value: x, label: x })),
            onChange: v => { state.form.contract_duration_unit = v || "Months"; }
          })}
          ${asCtrl("enqBizPot", "Business Potential", {
            name: "business_potential", value: f.business_potential || "",
            options: ["High", "Medium", "Low"].map(x => ({ value: x, label: x })),
            onChange: v => { state.form.business_potential = v || ""; }
          })}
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
          ${asCtrl("enqStatus", "Enquiry Status", {
            name: "enquiry_status", value: f.enquiry_status || "Open", clearable: false,
            options: ["Open", "Quoted", "In Negotiation", "Confirmed", "Lost", "Closed"].map(x => ({ value: x, label: x })),
            onChange: v => { state.form.enquiry_status = v || "Open"; }
          })}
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
      mountFormSelects(formEl);
      bindFormEvents();
    }

    function bindFormEvents() {
      const formEl = $("enqEntryForm");

      formEl.querySelectorAll("[data-party-type]").forEach(btn => {
        btn.addEventListener("click", () => {
          const next = btn.dataset.partyType;
          if (state.form.subject_type === next) return;
          state.form.subject_type = next;
          state.linkedProfileHint = "";
          if (next === "lead") {
            state.form.customer_id = "";
          } else if (next === "customer") {
            state.form.lead_id = "";
            state.form.business_profile_id = "";
            state.form.lead_source_label = "";
          } else {
            state.form.lead_id = "";
            state.form.customer_id = "";
            state.form.business_profile_id = "";
            state.form.lead_source_label = "";
          }
          renderEntryForm();
        });
      });

      $("enqOpenObpBtn")?.addEventListener("click", () => {
        if (typeof window.erpForms?.openLeadMaster === "function") {
          window.erpForms.openLeadMaster({ forceSameTab: true });
        } else {
          showMsg("Lead Management (LDM-01) is unavailable. Open it from CRM Workspace.", "error");
        }
      });

      $("enqRefreshLeadsBtn")?.addEventListener("click", async () => {
        try {
          const r = await api("/api/leads/search?q=");
          state.leads = r?.leads || [];
          state.form.subject_type = "lead";
          showMsg(`Refreshed ${state.leads.length} leads. Search & select the newly created lead below.`, "success");
          renderEntryForm();
        } catch (err) {
          showMsg(err?.message || "Could not refresh leads.", "error");
        }
      });

      formEl.querySelectorAll("[data-f]").forEach(el => {
        const update = () => { state.form[el.dataset.f] = el.value; };
        el.addEventListener("input", update);
        el.addEventListener("change", () => {
          update();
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
      if (f.subject_type === "new") {
        switchEnquiryGroup("01");
        return showMsg("Please record this Brand New party in Lead Management (LDM-01) first, then click Refresh Leads & Select.", "error");
      }
      if (f.subject_type === "lead" && !f.lead_id) {
        switchEnquiryGroup("01");
        return showMsg("Please search and select a Lead in Tab 01.", "error");
      }
      if (f.subject_type === "customer" && !f.customer_id) {
        switchEnquiryGroup("01");
        return showMsg("Please search and select an Existing Customer in Tab 01.", "error");
      }
      if (!isDraft && !String(f.commodity_name || "").trim()) {
        switchEnquiryGroup("01");
        return showMsg("Primary Goods / Commodity is required in Section A.", "error");
      }
      if (f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE" && f.bidding_portal_url && !safeHttpUrl(f.bidding_portal_url)) {
        switchEnquiryGroup("04");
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
        for (const lp of loading_points) if (!/^\d{6}$/.test(lp.pinCode)) {
          switchEnquiryGroup("02");
          return showMsg("Valid 6-digit PIN code is required for all Pickup Points (Section D).", "error");
        }
        for (const up of unloading_points) if (!/^\d{6}$/.test(up.pinCode)) {
          switchEnquiryGroup("02");
          return showMsg("Valid 6-digit PIN code is required for all Delivery Points (Section D).", "error");
        }
      }

      const firstCargo = f.cargo_items[0] || {};
      const activeBranchId = f.assigned_branch_id || (window.erpBranch?.activeId?.() || null);
      const payload = {
        ...f,
        assigned_branch_id: activeBranchId,
        is_draft: Boolean(isDraft),
        enquiry_status: isDraft ? "Draft" : (f.enquiry_status === "Draft" ? "Open" : (f.enquiry_status || "Open")),
        primary_nature_of_goods_id: firstCargo.nature_of_goods_id || null,
        primary_goods_category_id: f.primary_goods_category_id || firstCargo.goods_category_id || null,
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

    // ---------- SCREEN 03: DROPDOWN LISTS SETUP ----------
    function renderMasterForm(editRow = null) {
      const def = MASTER_DEFS.find(m => m.key === state.masterAdminKey) || MASTER_DEFS[0];
      state.editingMasterId = editRow ? editRow[def.pk] : null;
      $("enqMasterFormTitle").textContent = editRow ? `Edit ${def.label}: ${editRow.master_code}` : `Add New ${def.label} Option`;
      $("enqMasterSaveBtn").textContent = editRow ? "Update Option" : "+ Add Option";
      $("enqMasterCancelEdit").hidden = !editRow;
      $("enqMasterAddGrid").innerHTML = `
        ${ctrl("enqMstCode", 'Option Code <span class="enq-req">*</span>', `<input id="enqMstCode" name="master_code" autocomplete="off" class="enq-input" value="${esc(editRow?.master_code || "")}"${editRow ? " readonly" : ""} placeholder="e.g., ${def.prefix}-01">`)}
        ${ctrl("enqMstName", 'Option Name <span class="enq-req">*</span>', `<input id="enqMstName" name="master_name" autocomplete="off" class="enq-input" value="${esc(editRow?.master_name || "")}" placeholder="Unique display name">`)}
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
        syncFilterTypeSelect();
        if (!state.masterAdminRows.length) {
          tbody.innerHTML = `<tr><td colspan="6" class="enq-empty">No options found.</td></tr>`;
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
        tbody.innerHTML = `<tr><td colspan="6" class="enq-empty">${esc(err.message || "Failed to load list.")}</td></tr>`;
      }
    }

    // Wire shell listeners
    initToolbarSelects();
    host.querySelectorAll("[data-enq-main]").forEach(b => b.addEventListener("click", () => switchMainTab(b.dataset.enqMain)));
    host.querySelectorAll("[data-enq-group]").forEach(b => b.addEventListener("click", () => switchEnquiryGroup(b.dataset.enqGroup)));
    $("enqStepPrevBtn").addEventListener("click", () => {
      const idx = GROUP_ORDER.indexOf(state.activeGroup);
      if (idx > 0) switchEnquiryGroup(GROUP_ORDER[idx - 1]);
    });
    $("enqStepNextBtn").addEventListener("click", () => {
      const idx = GROUP_ORDER.indexOf(state.activeGroup);
      if (idx >= 0 && idx < GROUP_ORDER.length - 1) switchEnquiryGroup(GROUP_ORDER[idx + 1]);
    });
    $("enqNewBtn").addEventListener("click", async () => {
      state.form = defaultForm();
      state.linkedProfileHint = "";
      state.activeGroup = "01";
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
      state.linkedProfileHint = "";
      state.form = defaultForm();
      state.activeGroup = "01";
      renderEntryForm();
      showMsg("Form reset.", "info");
    });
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
      if (!body.master_code || !body.master_name) return showMsg("Option Code and Name are required.", "error");
      try {
        if (state.editingMasterId) {
          await api(`/api/enq/masters/${key}/${state.editingMasterId}`, body, "PATCH");
          showMsg("Option updated.", "success");
        } else {
          await api(`/api/enq/masters/${key}`, body, "POST");
          showMsg("Option added to database.", "success");
        }
        renderMasterForm();
        await loadMasterAdmin();
      } catch (err) {
        showMsg(err.message || "Save failed.", "error");
      }
    });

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
        state.linkedProfileHint = "";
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
