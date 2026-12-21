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
    { key: "nature_of_goods", label: "Nature of Goods", pk: "nature_of_goods_id", extra: [] },
    { key: "goods_categories", label: "Goods Categories", pk: "goods_category_id", extra: [] },
    { key: "physical_forms", label: "Physical Forms", pk: "physical_form_id", extra: [] },
    { key: "packaging_types", label: "Packaging Types", pk: "packaging_type_id", extra: ["applicable_form_code"] },
    { key: "quantity_units", label: "Quantity Units", pk: "quantity_unit_id", extra: ["unit_symbol", "unit_dimension"] },
    { key: "vehicle_types", label: "Vehicle Types", pk: "vehicle_type_id", extra: ["capacity_tons", "length_ft"] },
    { key: "vehicle_body_types", label: "Vehicle Body Types", pk: "vehicle_body_type_id", extra: [] },
    { key: "equipment_types", label: "Equipment Types", pk: "equipment_type_id", extra: [] },
    { key: "document_types", label: "Document Types", pk: "document_type_id", extra: ["doc_category"] },
    { key: "payment_terms", label: "Payment Terms", pk: "payment_term_id", extra: ["credit_days_default"] },
    { key: "rate_basis", label: "Rate Basis", pk: "rate_basis_id", extra: [] },
    { key: "hazard_classifications", label: "Hazard Classifications (UN)", pk: "hazard_class_id", extra: ["un_class_code", "placard_label", "risk_level"] }
  ];

  const emptyPickup = () => ({ landmark: "", city: "", state: "", pin_code: "", loading_responsibility: "", accessibility_notes: "", approx_loading_hours: "", appointment_required: false });
  const emptyDelivery = () => ({ landmark: "", city: "", state: "", pin_code: "", unloading_responsibility: "", accessibility_notes: "", approx_unloading_hours: "", eway_bill_responsibility: "", appointment_required: false });
  const emptyCargo = () => ({
    item_name: "", hsn_code: "", nature_of_goods_id: "", goods_category_id: "", physical_form_id: "", packaging_type_id: "",
    quantity: "", quantity_unit_id: "", gross_weight_kg: "", net_weight_kg: "", is_hazardous: false,
    package_count: "", length_val: "", width_val: "", height_val: "", dimension_unit: "ft", weight_per_unit_kg: "", is_stackable: false, is_fragile: false, fragile_handling_notes: "",
    container_count: "", container_capacity: "", container_capacity_unit_id: "", total_liquid_quantity: "",
    tanker_capacity_kl: "", tanker_count: "", compartment_required: false, compartment_count: "", loading_facility_type: "", unloading_facility_type: "", product_compatibility_notes: "",
    gas_storage_form: "", cylinder_tank_type: "", cylinder_count: "", pressure_rating_bar: "", valve_fitting_spec: "",
    storage_temperature_c: "", viscosity_grade: "", handling_instructions: "", remarks: ""
  });
  const emptyHazard = () => ({
    cargo_line_index: "", hazard_class_id: "", un_number: "", proper_shipping_name: "", packing_group: "II",
    flash_point_celsius: "", msds_available: false, msds_reference_no: "", peso_permit_required: false, peso_permit_no: "",
    tremcard_required: false, special_driver_training_required: false, emergency_contact_name: "", emergency_contact_phone: "",
    ppe_equipment_notes: "", spill_containment_notes: ""
  });
  const emptyEquip = () => ({ stage: "LOADING", equipment_type_id: "", quantity_required: 1, capacity_spec: "", provided_by: "CUSTOMER", remarks: "" });
  const emptyDoc = () => ({ document_type_id: "", document_number: "", document_name: "", file_url: "", issue_date: "", expiry_date: "", verification_status: "Pending", remarks: "" });

  window.erpEnquiryModule = function erpEnquiryModule({ host, api }) {
    if (!host || typeof api !== "function") return;

    const state = {
      mainTab: "register",
      subTab: "header",
      enquiries: [],
      masters: {},
      masterAdminKey: "nature_of_goods",
      masterAdminRows: [],
      customers: [],
      leads: [],
      channels: [],
      employees: [],
      branches: [],
      form: defaultForm()
    };

    function defaultForm() {
      return {
        enquiry_id: null,
        enquiry_number: "",
        enquiry_status: "Open",
        subject_type: "customer",
        customer_id: "",
        lead_id: "",
        lead_channel_id: "",
        received_by_employee_id: "",
        handled_by_employee_id: "",
        assigned_branch_id: "",
        commodity_name: "",
        load_type_code: "FTL",
        primary_nature_of_goods_id: "",
        primary_goods_category_id: "",
        primary_physical_form_id: "",
        primary_packaging_type_id: "",
        primary_quantity_unit_id: "",
        vehicle_type_id: "",
        vehicle_body_type_id: "",
        payment_term_id: "",
        rate_basis_id: "",
        expected_rate_amount: "",
        currency_code: "INR",
        rate_validity_date: "",
        expected_delivery_date: "",
        total_gross_weight_kg: "",
        total_package_count: "",
        total_liquid_volume_kl: "",
        customer_bidding_tendering: false,
        bidding_mode: "ONLINE",
        bidding_portal_url: "",
        stackable_cargo: false,
        fragile_cargo: false,
        fragile_handling_requirements: "",
        loading_labour_required: false,
        loading_labour_count: "",
        unloading_labour_required: false,
        unloading_labour_count: "",
        loading_equipment_required: false,
        unloading_equipment_required: false,
        night_transportation_allowed: false,
        vehicle_tracking_required: false,
        tracking_mode: "",
        delivery_appointment_required: false,
        delivery_appointment_notes: "",
        goods_transit_insurance_required: false,
        insurance_declared_value: "",
        hazardous_goods: false,
        pickup_locations: [emptyPickup()],
        delivery_locations: [emptyDelivery()],
        cargo_items: [emptyCargo()],
        hazardous_assessments: [],
        equipment_requirements: [],
        documents: []
      };
    }

    host.innerHTML = `
      <div class="enq-root" id="enqRoot">
        <div class="enq-msg" id="enqMsg" aria-live="polite"></div>
        <div class="enq-main-tabs" role="tablist" aria-label="ENQ-01 Navigation">
          <button type="button" class="enq-main-tab is-active" data-enq-main="register" role="tab" aria-selected="true">
            01 · Enquiry Register <span class="enq-count-pill" id="enqRegCount">0</span>
          </button>
          <button type="button" class="enq-main-tab" data-enq-main="form" role="tab" aria-selected="false">
            02 · Enquiry Entry Form
          </button>
          <button type="button" class="enq-main-tab" data-enq-main="masters" role="tab" aria-selected="false">
            03 · Enquiry Masters (12)
          </button>
        </div>

        <section class="enq-view" id="enqViewRegister">
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · NORMALIZED ENQUIRY REGISTER</span>
              <h3>Enquiries &amp; Cargo Requirements</h3>
              <p>Create, search, and edit enquiries connected to reusable Masters, multi-point routes, physical-form cargo rules, and independent hazardous assessments.</p>
            </div>
            <button type="button" class="enq-btn is-success" id="enqNewBtn">+ New Enquiry</button>
          </div>
          <div class="enq-toolbar">
            <div class="enq-field" style="flex:1 1 260px;">
              <label for="enqSearchInput">Search Enquiries</label>
              <input id="enqSearchInput" name="enq_search" class="enq-input" type="search" placeholder="Enquiry no., customer, commodity, branch...">
            </div>
            <button type="button" class="enq-btn is-primary" id="enqRefreshBtn">Refresh</button>
          </div>
          <div class="enq-table-wrap">
            <table class="enq-table">
              <thead>
                <tr>
                  <th>Enquiry No.</th><th>Status</th><th>Party</th><th>Commodity</th>
                  <th>Origin → Destination</th><th>Vehicle / Form</th><th>Flags</th><th>Action</th>
                </tr>
              </thead>
              <tbody id="enqRegBody"><tr><td colspan="8" class="enq-empty">Loading enquiries...</td></tr></tbody>
            </table>
          </div>
        </section>

        <section class="enq-view" id="enqViewForm" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker" id="enqFormKicker">ENQ-01 · NEW ENQUIRY</span>
              <h3 id="enqFormTitle">New Enquiry Entry</h3>
              <p>All selectable fields map to Master IDs; Yes/No flags use native booleans; hazardous assessments work across all physical forms.</p>
            </div>
            <button type="button" class="enq-btn" id="enqBackToRegBtn">← Back to Register</button>
          </div>

          <div class="enq-sub-tabs" role="tablist" aria-label="Enquiry Form Sections">
            <button type="button" class="enq-sub-tab is-active" data-enq-sub="header"><span class="enq-step">01</span> Party &amp; Commercial</button>
            <button type="button" class="enq-sub-tab" data-enq-sub="routes"><span class="enq-step">02</span> Pickup &amp; Delivery</button>
            <button type="button" class="enq-sub-tab" data-enq-sub="cargo"><span class="enq-step">03</span> Cargo &amp; Hazardous</button>
            <button type="button" class="enq-sub-tab" data-enq-sub="ops"><span class="enq-step">04</span> Vehicle, Ops &amp; Docs</button>
          </div>

          <div id="enqFormBody"></div>

          <div class="enq-footer-bar">
            <button type="button" class="enq-btn" id="enqResetBtn">Reset Form</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="enq-btn" id="enqPrevSubBtn">← Prev Section</button>
              <button type="button" class="enq-btn" id="enqNextSubBtn">Next Section →</button>
              <button type="button" class="enq-btn is-success" id="enqSaveBtn">Save Enquiry</button>
            </div>
          </div>
        </section>

        <section class="enq-view" id="enqViewMasters" hidden>
          <div class="enq-hero">
            <div>
              <span class="enq-kicker">ENQ-01 · CENTRALIZED MASTER MANAGEMENT</span>
              <h3>Enquiry Reusable Masters</h3>
              <p>Add new company records or toggle Active/Inactive status. System defaults are read-only; duplicates are blocked automatically.</p>
            </div>
          </div>
          <div class="enq-toolbar">
            <div class="enq-field" style="min-width:250px;">
              <label for="enqMasterSelect">Select Master</label>
              <select id="enqMasterSelect" name="enq_master_select" class="enq-select">
                ${MASTER_DEFS.map(m => `<option value="${m.key}">${esc(m.label)}</option>`).join("")}
              </select>
            </div>
            <div class="enq-field" style="flex:1 1 200px;">
              <label for="enqMasterSearch">Search Master Records</label>
              <input id="enqMasterSearch" name="enq_master_search" class="enq-input" type="search" placeholder="Code or name...">
            </div>
            <button type="button" class="enq-btn is-primary" id="enqMasterRefreshBtn">Reload</button>
          </div>
          <div class="enq-panel">
            <div class="enq-panel-head"><div><h4>Add New Master Record</h4><small id="enqMasterAddHint">Adds a company-scoped Active record.</small></div></div>
            <div class="enq-grid is-cols-4" id="enqMasterAddGrid"></div>
            <div style="margin-top:10px;display:flex;justify-content:flex-end;">
              <button type="button" class="enq-btn is-success" id="enqMasterAddBtn">+ Add Master Record</button>
            </div>
          </div>
          <div class="enq-table-wrap">
            <table class="enq-table">
              <thead><tr><th>Code</th><th>Name</th><th>Details</th><th>Scope</th><th>Status</th><th>Action</th></tr></thead>
              <tbody id="enqMasterBody"><tr><td colspan="6" class="enq-empty">Select a Master to load records.</td></tr></tbody>
            </table>
          </div>
        </section>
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
      const list = (state.masters[key] || []).filter(r => r.status === "Active" || String(r[def.pk]) === String(selectedVal ?? ""));
      return optHtml(list, def.pk, r => r.master_name + (r.status !== "Active" ? " (Inactive)" : ""), selectedVal, placeholder);
    };

    const getFormCode = (physicalFormId) => {
      const list = state.masters.physical_forms || [];
      const row = list.find(r => String(r.physical_form_id) === String(physicalFormId || ""));
      return String(row?.master_code || "").toUpperCase();
    };

    function switchMainTab(tab) {
      state.mainTab = tab;
      host.querySelectorAll("[data-enq-main]").forEach(btn => {
        const active = btn.dataset.enqMain === tab;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });
      $("enqViewRegister").hidden = tab !== "register";
      $("enqViewForm").hidden = tab !== "form";
      $("enqViewMasters").hidden = tab !== "masters";
      if (tab === "register") loadRegister();
      if (tab === "form") renderForm();
      if (tab === "masters") { renderMasterAddFields(); loadMasterAdmin(); }
    }

    const SUB_ORDER = ["header", "routes", "cargo", "ops"];
    function switchSubTab(sub) {
      state.subTab = sub;
      host.querySelectorAll("[data-enq-sub]").forEach(btn => {
        btn.classList.toggle("is-active", btn.dataset.enqSub === sub);
      });
      renderForm();
      const idx = SUB_ORDER.indexOf(sub);
      $("enqPrevSubBtn").disabled = idx <= 0;
      $("enqNextSubBtn").disabled = idx >= SUB_ORDER.length - 1;
    }

    async function loadReferenceData() {
      const masterPromises = MASTER_DEFS.map(async (m) => {
        try {
          const r = await api(`/api/enq/masters/${m.key}?include_inactive=true`);
          state.masters[m.key] = r?.records || [];
        } catch { state.masters[m.key] = []; }
      });
      const partyPromises = [
        api("/api/cst/customers").then(r => { state.customers = r?.customers || []; }).catch(() => { state.customers = []; }),
        api("/api/leads/search?q=").then(r => { state.leads = r?.leads || []; }).catch(() => { state.leads = []; }),
        api("/api/lead-channels").then(r => { state.channels = r?.channels || []; }).catch(() => { state.channels = []; }),
        api("/api/employees").then(r => { state.employees = r?.employees || []; }).catch(() => { state.employees = []; }),
        api("/api/crm/assignment-branches").then(r => { state.branches = r?.branches || []; }).catch(() => { state.branches = []; })
      ];
      await Promise.all([...masterPromises, ...partyPromises]);
    }

    async function loadRegister() {
      const q = ($("enqSearchInput")?.value || "").trim();
      const tbody = $("enqRegBody");
      tbody.innerHTML = `<tr><td colspan="8" class="enq-empty">Loading enquiries...</td></tr>`;
      try {
        const res = await api("/api/enq/enquiries" + (q ? `?q=${encodeURIComponent(q)}` : ""));
        state.enquiries = res?.enquiries || [];
        $("enqRegCount").textContent = String(state.enquiries.length);
        if (!state.enquiries.length) {
          tbody.innerHTML = `<tr><td colspan="8" class="enq-empty">No enquiries found. Click “+ New Enquiry” to create one.</td></tr>`;
          return;
        }
        tbody.innerHTML = state.enquiries.map(row => {
          const route = [row.origin_city || row.origin_pin, row.destination_city || row.destination_pin].filter(Boolean).join(" → ") || "—";
          const flags = [];
          if (row.hazardous_goods) flags.push(`<span class="enq-badge is-haz">HAZ</span>`);
          if (row.multiple_pickup_points || row.multiple_delivery_points) flags.push(`<span class="enq-badge is-open">MULTI-PT</span>`);
          return `
            <tr>
              <td><strong>${esc(row.enquiry_number || ("#" + row.enquiry_id))}</strong></td>
              <td><span class="enq-badge is-open">${esc(row.enquiry_status || "Open")}</span></td>
              <td>${esc(row.customer_name || row.company_name || "—")}<br><small style="color:#475569">${esc((row.source_type || "customer").toUpperCase())}</small></td>
              <td>${esc(row.commodity_name || "—")}</td>
              <td>${esc(route)}</td>
              <td>${esc(row.load_type_code || row.load_type || "—")}</td>
              <td>${flags.join(" ") || "—"}</td>
              <td><button type="button" class="enq-btn is-sm is-primary" data-enq-edit="${esc(row.enquiry_id)}">Open / Edit</button></td>
            </tr>`;
        }).join("");
        tbody.querySelectorAll("[data-enq-edit]").forEach(btn => {
          btn.addEventListener("click", () => openEnquiry(btn.dataset.enqEdit));
        });
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="8" class="enq-empty">${esc(err.message || "Failed to load enquiries.")}</td></tr>`;
      }
    }

    async function openEnquiry(enqId) {
      try {
        showMsg("Loading enquiry details...", "info");
        await loadReferenceData();
        const res = await api(`/api/enq/enquiries/${encodeURIComponent(enqId)}`);
        const e = res?.enquiry;
        if (!e) throw new Error("Enquiry not found.");
        state.form = {
          ...defaultForm(),
          ...e,
          subject_type: e.source_type || (e.lead_id ? "lead" : "customer"),
          load_type_code: e.load_type_code || "FTL",
          pickup_locations: Array.isArray(e.pickup_locations) && e.pickup_locations.length ? e.pickup_locations : (Array.isArray(e.loading_points) && e.loading_points.length ? e.loading_points.map(p => ({ ...emptyPickup(), landmark: p.addressLandmark || "", city: p.city || "", state: p.state || "", pin_code: p.pinCode || "", loading_responsibility: p.loadingResponsibility || "", accessibility_notes: p.accessibility || "", approx_loading_hours: p.approxHours || "" })) : [emptyPickup()]),
          delivery_locations: Array.isArray(e.delivery_locations) && e.delivery_locations.length ? e.delivery_locations : (Array.isArray(e.unloading_points) && e.unloading_points.length ? e.unloading_points.map(p => ({ ...emptyDelivery(), landmark: p.addressLandmark || "", city: p.city || "", state: p.state || "", pin_code: p.pinCode || "", unloading_responsibility: p.unloadingResponsibility || "", accessibility_notes: p.accessibility || "", approx_unloading_hours: p.approxHours || "", eway_bill_responsibility: p.ewayBillResponsibility || "" })) : [emptyDelivery()]),
          cargo_items: Array.isArray(e.cargo_items) && e.cargo_items.length ? e.cargo_items : [emptyCargo()],
          hazardous_assessments: Array.isArray(e.hazardous_assessments) ? e.hazardous_assessments : [],
          equipment_requirements: Array.isArray(e.equipment_requirements) ? e.equipment_requirements : [],
          documents: Array.isArray(e.documents) ? e.documents : []
        };
        $("enqFormKicker").textContent = "ENQ-01 · EDITING " + (e.enquiry_number || "#" + e.enquiry_id);
        $("enqFormTitle").textContent = (e.customer_name || e.commodity_name || "Enquiry") + " (" + (e.enquiry_number || "#" + e.enquiry_id) + ")";
        showMsg("", "");
        switchMainTab("form");
        switchSubTab("header");
      } catch (err) {
        showMsg(err.message || "Failed to load enquiry.", "error");
      }
    }

    function renderForm() {
      const f = state.form;
      const body = $("enqFormBody");
      if (!body) return;
      if (state.subTab === "header") {
        body.innerHTML = `
          <div class="enq-panel">
            <div class="enq-panel-head"><div><h4>Party Link &amp; Ownership</h4><small>Connects to existing Customer, Lead, Channel, Employee, and Branch Masters.</small></div></div>
            <div class="enq-grid">
              <div class="enq-field">
                <label for="enqSubjectType">Enquiry For <span class="enq-req">*</span></label>
                <select id="enqSubjectType" name="subject_type" class="enq-select" data-f="subject_type">
                  <option value="customer"${f.subject_type === "customer" ? " selected" : ""}>Registered Customer</option>
                  <option value="lead"${f.subject_type === "lead" ? " selected" : ""}>Active Lead</option>
                </select>
              </div>
              <div class="enq-field" id="enqCustWrap" ${f.subject_type === "customer" ? "" : "hidden"}>
                <label for="enqCustomerId">Customer <span class="enq-req">*</span></label>
                <select id="enqCustomerId" name="customer_id" class="enq-select" data-f="customer_id">
                  ${optHtml(state.customers, "customer_id", c => `${c.customer_name} (${c.customer_code || c.customer_id})`, f.customer_id, "Select Customer")}
                </select>
              </div>
              <div class="enq-field" id="enqLeadWrap" ${f.subject_type === "lead" ? "" : "hidden"}>
                <label for="enqLeadId">Lead <span class="enq-req">*</span></label>
                <select id="enqLeadId" name="lead_id" class="enq-select" data-f="lead_id">
                  ${optHtml(state.leads, "lead_id", l => `${l.company_name || l.lead_code} (${l.lead_code || l.lead_id})`, f.lead_id, "Select Lead")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqStatus">Enquiry Status</label>
                <select id="enqStatus" name="enquiry_status" class="enq-select" data-f="enquiry_status">
                  ${["Open", "Quoted", "In Negotiation", "Confirmed", "Lost", "Closed"].map(s => `<option value="${s}"${f.enquiry_status === s ? " selected" : ""}>${s}</option>`).join("")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqChannelId">Lead Channel</label>
                <select id="enqChannelId" name="lead_channel_id" class="enq-select" data-f="lead_channel_id">
                  ${optHtml(state.channels, "channel_id", c => c.channel_name, f.lead_channel_id, "Select Channel")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqRecEmp">Received By Employee</label>
                <select id="enqRecEmp" name="received_by_employee_id" class="enq-select" data-f="received_by_employee_id">
                  ${optHtml(state.employees, "employee_id", e => `${e.employee_name} (${e.employee_code || ""})`, f.received_by_employee_id, "Select Employee")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqHanEmp">Handled By Employee</label>
                <select id="enqHanEmp" name="handled_by_employee_id" class="enq-select" data-f="handled_by_employee_id">
                  ${optHtml(state.employees, "employee_id", e => `${e.employee_name} (${e.employee_code || ""})`, f.handled_by_employee_id, "Select Employee")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqBranchId">Assigned Branch</label>
                <select id="enqBranchId" name="assigned_branch_id" class="enq-select" data-f="assigned_branch_id">
                  ${optHtml(state.branches, "branch_id", b => `${b.branch_name} (${b.branch_code || ""})`, f.assigned_branch_id, "Select Branch")}
                </select>
              </div>
              <div class="enq-field is-span-2">
                <label for="enqCommodity">Commodity / Material Name <span class="enq-req">*</span></label>
                <input id="enqCommodity" name="commodity_name" class="enq-input" data-f="commodity_name" value="${esc(f.commodity_name)}" placeholder="e.g., Steel Coils, Solvent Drums, LPG Cylinders">
              </div>
            </div>
          </div>

          <div class="enq-panel is-teal">
            <div class="enq-panel-head"><div><h4>Commercial Terms &amp; Bidding / Tendering</h4><small>Typed numeric/date fields and Master IDs for Rate Basis &amp; Payment Terms.</small></div></div>
            <div class="enq-grid is-cols-4">
              <div class="enq-field">
                <label for="enqLoadType">Load Type</label>
                <select id="enqLoadType" name="load_type_code" class="enq-select" data-f="load_type_code">
                  ${["FTL", "PTL", "BOTH", "ODC", "CONTAINER", "TANKER"].map(x => `<option value="${x}"${f.load_type_code === x ? " selected" : ""}>${x}</option>`).join("")}
                </select>
              </div>
              <div class="enq-field">
                <label for="enqRateBasis">Rate Basis Master</label>
                <select id="enqRateBasis" name="rate_basis_id" class="enq-select" data-f="rate_basis_id">${masterOpts("rate_basis", f.rate_basis_id)}</select>
              </div>
              <div class="enq-field">
                <label for="enqPayTerm">Payment Terms Master</label>
                <select id="enqPayTerm" name="payment_term_id" class="enq-select" data-f="payment_term_id">${masterOpts("payment_terms", f.payment_term_id)}</select>
              </div>
              <div class="enq-field">
                <label for="enqRateAmt">Expected Rate Amount</label>
                <input id="enqRateAmt" name="expected_rate_amount" type="number" min="0" step="0.01" class="enq-input" data-f="expected_rate_amount" value="${esc(f.expected_rate_amount ?? "")}" placeholder="0.00">
              </div>
              <div class="enq-field">
                <label for="enqCurrency">Currency</label>
                <input id="enqCurrency" name="currency_code" maxlength="3" class="enq-input" data-f="currency_code" value="${esc(f.currency_code || "INR")}">
              </div>
              <div class="enq-field">
                <label for="enqRateValid">Rate Validity Date</label>
                <input id="enqRateValid" name="rate_validity_date" type="date" class="enq-input" data-f="rate_validity_date" value="${esc(String(f.rate_validity_date || "").slice(0, 10))}">
              </div>
              <div class="enq-field">
                <label for="enqExpDeliv">Expected Delivery Date</label>
                <input id="enqExpDeliv" name="expected_delivery_date" type="date" class="enq-input" data-f="expected_delivery_date" value="${esc(String(f.expected_delivery_date || "").slice(0, 10))}">
              </div>
              <div class="enq-field">
                <label for="enqGrossWt">Total Gross Weight (KG)</label>
                <input id="enqGrossWt" name="total_gross_weight_kg" type="number" min="0" step="0.001" class="enq-input" data-f="total_gross_weight_kg" value="${esc(f.total_gross_weight_kg ?? "")}">
              </div>
              <div class="enq-field">
                <label class="enq-check-label" style="margin-top:22px;">
                  <input id="enqBidFlag" name="customer_bidding_tendering" type="checkbox" data-fb="customer_bidding_tendering"${f.customer_bidding_tendering ? " checked" : ""}>
                  Customer Bidding / Tendering?
                </label>
              </div>
              <div class="enq-field" ${f.customer_bidding_tendering ? "" : "hidden"}>
                <label for="enqBidMode">Bidding Mode</label>
                <select id="enqBidMode" name="bidding_mode" class="enq-select" data-f="bidding_mode">
                  ${["ONLINE", "OFFLINE", "BOTH"].map(x => `<option value="${x}"${f.bidding_mode === x ? " selected" : ""}>${x}</option>`).join("")}
                </select>
              </div>
              <div class="enq-field is-span-2" ${f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE" ? "" : "hidden"}>
                <label for="enqBidUrl">Bidding / Tender Portal Link</label>
                <input id="enqBidUrl" name="bidding_portal_url" type="url" class="enq-input" data-f="bidding_portal_url" value="${esc(f.bidding_portal_url || "")}" placeholder="https://portal.example.com/tender">
              </div>
            </div>
          </div>`;
      } else if (state.subTab === "routes") {
        body.innerHTML = `
          <div class="enq-panel">
            <div class="enq-panel-head">
              <div><h4>Pickup / Loading Locations (1:N)</h4><small>At least 1 location with valid 6-digit PIN code is required.</small></div>
              <button type="button" class="enq-btn is-sm is-primary" id="enqAddPickup">+ Add Pickup</button>
            </div>
            ${f.pickup_locations.map((p, i) => `
              <div class="enq-item-card">
                <div class="enq-item-head">
                  <strong>Pickup #${i + 1}${i === 0 ? " (Primary)" : ""}</strong>
                  ${f.pickup_locations.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-pickup="${i}">Remove</button>` : ""}
                </div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field is-span-2"><label for="enqPkLm${i}">Address / Landmark</label><input id="enqPkLm${i}" name="pickup_landmark_${i}" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="landmark" value="${esc(p.landmark)}"></div>
                  <div class="enq-field"><label for="enqPkCity${i}">City</label><input id="enqPkCity${i}" name="pickup_city_${i}" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="city" value="${esc(p.city)}"></div>
                  <div class="enq-field"><label for="enqPkState${i}">State</label><input id="enqPkState${i}" name="pickup_state_${i}" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="state" value="${esc(p.state)}"></div>
                  <div class="enq-field"><label for="enqPkPin${i}">PIN Code <span class="enq-req">*</span></label><input id="enqPkPin${i}" name="pickup_pin_${i}" maxlength="6" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="pin_code" value="${esc(p.pin_code)}" placeholder="6 digits"></div>
                  <div class="enq-field"><label for="enqPkResp${i}">Loading Responsibility</label><input id="enqPkResp${i}" name="pickup_resp_${i}" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="loading_responsibility" value="${esc(p.loading_responsibility)}" placeholder="Customer / Transporter"></div>
                  <div class="enq-field"><label for="enqPkHrs${i}">Approx Hours</label><input id="enqPkHrs${i}" name="pickup_hrs_${i}" type="number" min="0" step="0.5" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="approx_loading_hours" value="${esc(p.approx_loading_hours)}"></div>
                  <div class="enq-field"><label for="enqPkAcc${i}">Accessibility Notes</label><input id="enqPkAcc${i}" name="pickup_acc_${i}" class="enq-input" data-arr="pickup_locations" data-i="${i}" data-k="accessibility_notes" value="${esc(p.accessibility_notes)}"></div>
                </div>
              </div>`).join("")}
          </div>

          <div class="enq-panel is-green">
            <div class="enq-panel-head">
              <div><h4>Delivery / Unloading Locations (1:N)</h4><small>At least 1 location with valid 6-digit PIN code is required.</small></div>
              <button type="button" class="enq-btn is-sm is-success" id="enqAddDelivery">+ Add Delivery</button>
            </div>
            ${f.delivery_locations.map((p, i) => `
              <div class="enq-item-card is-delivery">
                <div class="enq-item-head">
                  <strong>Delivery #${i + 1}${i === 0 ? " (Primary)" : ""}</strong>
                  ${f.delivery_locations.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-delivery="${i}">Remove</button>` : ""}
                </div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field is-span-2"><label for="enqDlLm${i}">Address / Landmark</label><input id="enqDlLm${i}" name="delivery_landmark_${i}" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="landmark" value="${esc(p.landmark)}"></div>
                  <div class="enq-field"><label for="enqDlCity${i}">City</label><input id="enqDlCity${i}" name="delivery_city_${i}" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="city" value="${esc(p.city)}"></div>
                  <div class="enq-field"><label for="enqDlState${i}">State</label><input id="enqDlState${i}" name="delivery_state_${i}" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="state" value="${esc(p.state)}"></div>
                  <div class="enq-field"><label for="enqDlPin${i}">PIN Code <span class="enq-req">*</span></label><input id="enqDlPin${i}" name="delivery_pin_${i}" maxlength="6" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="pin_code" value="${esc(p.pin_code)}" placeholder="6 digits"></div>
                  <div class="enq-field"><label for="enqDlResp${i}">Unloading Responsibility</label><input id="enqDlResp${i}" name="delivery_resp_${i}" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="unloading_responsibility" value="${esc(p.unloading_responsibility)}"></div>
                  <div class="enq-field"><label for="enqDlEway${i}">E-Way Bill By</label><input id="enqDlEway${i}" name="delivery_eway_${i}" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="eway_bill_responsibility" value="${esc(p.eway_bill_responsibility)}"></div>
                  <div class="enq-field"><label for="enqDlHrs${i}">Approx Hours</label><input id="enqDlHrs${i}" name="delivery_hrs_${i}" type="number" min="0" step="0.5" class="enq-input" data-arr="delivery_locations" data-i="${i}" data-k="approx_unloading_hours" value="${esc(p.approx_unloading_hours)}"></div>
                </div>
              </div>`).join("")}
          </div>`;
      } else if (state.subTab === "cargo") {
        body.innerHTML = `
          <div class="enq-panel">
            <div class="enq-panel-head">
              <div><h4>Cargo Items (1:N) — Conditional by Physical Form</h4><small>Select Physical Form to reveal Solid, Packaged Liquid, Bulk Liquid, Gaseous, or Semi-Solid fields.</small></div>
              <button type="button" class="enq-btn is-sm is-primary" id="enqAddCargo">+ Add Cargo Item</button>
            </div>
            ${f.cargo_items.map((c, i) => {
              const code = getFormCode(c.physical_form_id);
              return `
              <div class="enq-item-card">
                <div class="enq-item-head">
                  <strong>Cargo Item #${i + 1}${code ? " · " + esc(code) : ""}</strong>
                  ${f.cargo_items.length > 1 ? `<button type="button" class="enq-btn is-sm is-danger" data-rm-cargo="${i}">Remove</button>` : ""}
                </div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field"><label for="enqCiName${i}">Item Name <span class="enq-req">*</span></label><input id="enqCiName${i}" name="cargo_name_${i}" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="item_name" value="${esc(c.item_name)}"></div>
                  <div class="enq-field"><label for="enqCiNog${i}">Nature of Goods</label><select id="enqCiNog${i}" name="cargo_nog_${i}" class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="nature_of_goods_id">${masterOpts("nature_of_goods", c.nature_of_goods_id)}</select></div>
                  <div class="enq-field"><label for="enqCiCat${i}">Goods Category</label><select id="enqCiCat${i}" name="cargo_cat_${i}" class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="goods_category_id">${masterOpts("goods_categories", c.goods_category_id)}</select></div>
                  <div class="enq-field"><label for="enqCiForm${i}">Physical Form</label><select id="enqCiForm${i}" name="cargo_form_${i}" class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="physical_form_id" data-rerender="1">${masterOpts("physical_forms", c.physical_form_id)}</select></div>
                  <div class="enq-field"><label for="enqCiPkg${i}">Packaging Type</label><select id="enqCiPkg${i}" name="cargo_pkg_${i}" class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="packaging_type_id">${masterOpts("packaging_types", c.packaging_type_id)}</select></div>
                  <div class="enq-field"><label for="enqCiQty${i}">Quantity</label><input id="enqCiQty${i}" name="cargo_qty_${i}" type="number" min="0" step="0.001" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="quantity" value="${esc(c.quantity)}"></div>
                  <div class="enq-field"><label for="enqCiUnit${i}">Unit</label><select id="enqCiUnit${i}" name="cargo_unit_${i}" class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="quantity_unit_id">${masterOpts("quantity_units", c.quantity_unit_id)}</select></div>
                  <div class="enq-field"><label class="enq-check-label" style="margin-top:22px;"><input type="checkbox" data-arr-b="cargo_items" data-i="${i}" data-k="is_hazardous"${c.is_hazardous ? " checked" : ""}> Hazardous Goods (Independent)</label></div>
                </div>
                ${code === "SOLID" ? `
                  <div class="enq-cond-box">
                    <p class="enq-cond-title">Solid Goods Details</p>
                    <div class="enq-grid is-cols-4">
                      <div class="enq-field"><label>Package Count</label><input type="number" min="0" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="package_count" value="${esc(c.package_count)}"></div>
                      <div class="enq-field"><label>Length</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="length_val" value="${esc(c.length_val)}"></div>
                      <div class="enq-field"><label>Width</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="width_val" value="${esc(c.width_val)}"></div>
                      <div class="enq-field"><label>Height</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="height_val" value="${esc(c.height_val)}"></div>
                      <div class="enq-field"><label class="enq-check-label"><input type="checkbox" data-arr-b="cargo_items" data-i="${i}" data-k="is_stackable"${c.is_stackable ? " checked" : ""}> Stackable</label></div>
                      <div class="enq-field"><label class="enq-check-label"><input type="checkbox" data-arr-b="cargo_items" data-i="${i}" data-k="is_fragile"${c.is_fragile ? " checked" : ""}> Fragile</label></div>
                    </div>
                  </div>` : ""}
                ${code === "PACKAGED_LIQUID" ? `
                  <div class="enq-cond-box">
                    <p class="enq-cond-title">Packaged Liquid Cargo Details</p>
                    <div class="enq-grid is-cols-4">
                      <div class="enq-field"><label>Container Count</label><input type="number" min="0" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="container_count" value="${esc(c.container_count)}"></div>
                      <div class="enq-field"><label>Container Capacity</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="container_capacity" value="${esc(c.container_capacity)}"></div>
                      <div class="enq-field"><label>Capacity Unit</label><select class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="container_capacity_unit_id">${masterOpts("quantity_units", c.container_capacity_unit_id)}</select></div>
                      <div class="enq-field"><label>Total Liquid Qty</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="total_liquid_quantity" value="${esc(c.total_liquid_quantity)}"></div>
                    </div>
                  </div>` : ""}
                ${code === "BULK_LIQUID" ? `
                  <div class="enq-cond-box">
                    <p class="enq-cond-title">Bulk Liquid Tanker Details</p>
                    <div class="enq-grid is-cols-4">
                      <div class="enq-field"><label>Tanker Capacity (KL)</label><input type="number" min="0" step="0.01" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="tanker_capacity_kl" value="${esc(c.tanker_capacity_kl)}"></div>
                      <div class="enq-field"><label>Tanker Count</label><input type="number" min="0" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="tanker_count" value="${esc(c.tanker_count)}"></div>
                      <div class="enq-field"><label class="enq-check-label" style="margin-top:20px;"><input type="checkbox" data-arr-b="cargo_items" data-i="${i}" data-k="compartment_required"${c.compartment_required ? " checked" : ""}> Compartment Req.</label></div>
                      <div class="enq-field"><label>Compartment Count</label><input type="number" min="0" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="compartment_count" value="${esc(c.compartment_count)}"></div>
                    </div>
                  </div>` : ""}
                ${code === "GASEOUS" ? `
                  <div class="enq-cond-box">
                    <p class="enq-cond-title">Gaseous Cargo Details</p>
                    <div class="enq-grid is-cols-4">
                      <div class="enq-field"><label>Storage Form</label><select class="enq-select" data-arr="cargo_items" data-i="${i}" data-k="gas_storage_form">${optHtml(["COMPRESSED", "LIQUEFIED", "CRYOGENIC", "DISSOLVED"].map(x => ({ v: x })), "v", r => r.v, c.gas_storage_form)}</select></div>
                      <div class="enq-field"><label>Cylinder / Tank Type</label><input class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="cylinder_tank_type" value="${esc(c.cylinder_tank_type)}"></div>
                      <div class="enq-field"><label>Cylinder Count</label><input type="number" min="0" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="cylinder_count" value="${esc(c.cylinder_count)}"></div>
                      <div class="enq-field"><label>Pressure Rating (Bar)</label><input type="number" min="0" step="0.1" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="pressure_rating_bar" value="${esc(c.pressure_rating_bar)}"></div>
                    </div>
                  </div>` : ""}
                ${code === "SEMI_SOLID" ? `
                  <div class="enq-cond-box">
                    <p class="enq-cond-title">Semi-Solid Cargo Details</p>
                    <div class="enq-grid is-cols-3">
                      <div class="enq-field"><label>Storage Temp (°C)</label><input type="number" step="0.1" class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="storage_temperature_c" value="${esc(c.storage_temperature_c)}"></div>
                      <div class="enq-field"><label>Viscosity Grade</label><input class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="viscosity_grade" value="${esc(c.viscosity_grade)}"></div>
                      <div class="enq-field"><label>Handling Instructions</label><input class="enq-input" data-arr="cargo_items" data-i="${i}" data-k="handling_instructions" value="${esc(c.handling_instructions)}"></div>
                    </div>
                  </div>` : ""}
              </div>`;
            }).join("")}
          </div>

          <div class="enq-panel is-red">
            <div class="enq-panel-head">
              <div><h4>Hazardous Goods Assessments (Independent of Physical Form)</h4><small>Attach UN Class, UN No., MSDS, PESO, and Emergency details to any cargo item.</small></div>
              <button type="button" class="enq-btn is-sm is-danger" id="enqAddHazard">+ Add Hazard Assessment</button>
            </div>
            ${!f.hazardous_assessments.length ? `<div class="enq-empty">No hazardous assessment added. Click “+ Add Hazard Assessment” if cargo is dangerous.</div>` : ""}
            ${f.hazardous_assessments.map((h, i) => `
              <div class="enq-item-card is-hazard">
                <div class="enq-item-head"><strong>Hazard Assessment #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-hazard="${i}">Remove</button></div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field"><label>Hazard Class (UN) <span class="enq-req">*</span></label><select class="enq-select" data-arr="hazardous_assessments" data-i="${i}" data-k="hazard_class_id">${masterOpts("hazard_classifications", h.hazard_class_id)}</select></div>
                  <div class="enq-field"><label>Linked Cargo Item</label><select class="enq-select" data-arr="hazardous_assessments" data-i="${i}" data-k="cargo_line_index"><option value="">All / Enquiry Level</option>${f.cargo_items.map((ci, idx) => `<option value="${idx}"${String(h.cargo_line_index) === String(idx) ? " selected" : ""}>#${idx + 1} ${esc(ci.item_name || "Cargo Item")}</option>`).join("")}</select></div>
                  <div class="enq-field"><label>UN Number</label><input class="enq-input" data-arr="hazardous_assessments" data-i="${i}" data-k="un_number" value="${esc(h.un_number)}" placeholder="e.g., UN1263"></div>
                  <div class="enq-field"><label>Packing Group</label><select class="enq-select" data-arr="hazardous_assessments" data-i="${i}" data-k="packing_group">${["I", "II", "III", "NA"].map(x => `<option value="${x}"${h.packing_group === x ? " selected" : ""}>${x}</option>`).join("")}</select></div>
                  <div class="enq-field"><label>Emergency Contact</label><input class="enq-input" data-arr="hazardous_assessments" data-i="${i}" data-k="emergency_contact_name" value="${esc(h.emergency_contact_name)}"></div>
                  <div class="enq-field"><label>Emergency Phone</label><input class="enq-input" data-arr="hazardous_assessments" data-i="${i}" data-k="emergency_contact_phone" value="${esc(h.emergency_contact_phone)}"></div>
                  <div class="enq-field"><label class="enq-check-label" style="margin-top:20px;"><input type="checkbox" data-arr-b="hazardous_assessments" data-i="${i}" data-k="msds_available"${h.msds_available ? " checked" : ""}> MSDS Available</label></div>
                  <div class="enq-field"><label class="enq-check-label" style="margin-top:20px;"><input type="checkbox" data-arr-b="hazardous_assessments" data-i="${i}" data-k="peso_permit_required"${h.peso_permit_required ? " checked" : ""}> PESO Permit Req.</label></div>
                </div>
              </div>`).join("")}
          </div>`;
      } else {
        body.innerHTML = `
          <div class="enq-panel">
            <div class="enq-panel-head"><div><h4>Vehicle Selection &amp; Operational Flags</h4><small>Native BOOLEAN flags with conditional detail fields.</small></div></div>
            <div class="enq-grid is-cols-2" style="margin-bottom:14px;">
              <div class="enq-field"><label for="enqVehType">Vehicle Type Master</label><select id="enqVehType" name="vehicle_type_id" class="enq-select" data-f="vehicle_type_id">${masterOpts("vehicle_types", f.vehicle_type_id)}</select></div>
              <div class="enq-field"><label for="enqVehBody">Vehicle Body Type Master</label><select id="enqVehBody" name="vehicle_body_type_id" class="enq-select" data-f="vehicle_body_type_id">${masterOpts("vehicle_body_types", f.vehicle_body_type_id)}</select></div>
            </div>
            <div class="enq-flags-grid">
              <div class="enq-flag-card"><label class="enq-check-label"><input type="checkbox" data-fb="stackable_cargo"${f.stackable_cargo ? " checked" : ""}> Stackable Cargo</label></div>
              <div class="enq-flag-card"><label class="enq-check-label"><input type="checkbox" data-fb="night_transportation_allowed"${f.night_transportation_allowed ? " checked" : ""}> Night Transport Allowed</label></div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="fragile_cargo"${f.fragile_cargo ? " checked" : ""}> Fragile Cargo</label>
                ${f.fragile_cargo ? `<input class="enq-input" data-f="fragile_handling_requirements" value="${esc(f.fragile_handling_requirements || "")}" placeholder="Handling notes...">` : ""}
              </div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="loading_labour_required"${f.loading_labour_required ? " checked" : ""}> Loading Labour Req.</label>
                ${f.loading_labour_required ? `<input type="number" min="0" class="enq-input" data-f="loading_labour_count" value="${esc(f.loading_labour_count ?? "")}" placeholder="Count">` : ""}
              </div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="unloading_labour_required"${f.unloading_labour_required ? " checked" : ""}> Unloading Labour Req.</label>
                ${f.unloading_labour_required ? `<input type="number" min="0" class="enq-input" data-f="unloading_labour_count" value="${esc(f.unloading_labour_count ?? "")}" placeholder="Count">` : ""}
              </div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="vehicle_tracking_required"${f.vehicle_tracking_required ? " checked" : ""}> Vehicle Tracking Req.</label>
                ${f.vehicle_tracking_required ? `<input class="enq-input" data-f="tracking_mode" value="${esc(f.tracking_mode || "")}" placeholder="GPS / SIM / API">` : ""}
              </div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="delivery_appointment_required"${f.delivery_appointment_required ? " checked" : ""}> Delivery Appointment Req.</label>
                ${f.delivery_appointment_required ? `<input class="enq-input" data-f="delivery_appointment_notes" value="${esc(f.delivery_appointment_notes || "")}" placeholder="Slot / dock notes">` : ""}
              </div>
              <div class="enq-flag-card">
                <label class="enq-check-label"><input type="checkbox" data-fb="goods_transit_insurance_required"${f.goods_transit_insurance_required ? " checked" : ""}> Transit Insurance Req.</label>
                ${f.goods_transit_insurance_required ? `<input type="number" min="0" step="0.01" class="enq-input" data-f="insurance_declared_value" value="${esc(f.insurance_declared_value ?? "")}" placeholder="Declared value">` : ""}
              </div>
            </div>
          </div>

          <div class="enq-panel is-teal">
            <div class="enq-panel-head">
              <div><h4>Equipment Requirements (1:N)</h4><small>Forklift, Crane, Pump, Tail Lift, etc.</small></div>
              <button type="button" class="enq-btn is-sm is-primary" id="enqAddEquip">+ Add Equipment</button>
            </div>
            ${!f.equipment_requirements.length ? `<div class="enq-empty">No equipment added yet.</div>` : ""}
            ${f.equipment_requirements.map((eq, i) => `
              <div class="enq-item-card">
                <div class="enq-item-head"><strong>Equipment #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-equip="${i}">Remove</button></div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field"><label>Stage</label><select class="enq-select" data-arr="equipment_requirements" data-i="${i}" data-k="stage">${["LOADING", "UNLOADING", "BOTH"].map(x => `<option value="${x}"${eq.stage === x ? " selected" : ""}>${x}</option>`).join("")}</select></div>
                  <div class="enq-field"><label>Equipment Type</label><select class="enq-select" data-arr="equipment_requirements" data-i="${i}" data-k="equipment_type_id">${masterOpts("equipment_types", eq.equipment_type_id)}</select></div>
                  <div class="enq-field"><label>Quantity</label><input type="number" min="1" class="enq-input" data-arr="equipment_requirements" data-i="${i}" data-k="quantity_required" value="${esc(eq.quantity_required || 1)}"></div>
                  <div class="enq-field"><label>Provided By</label><select class="enq-select" data-arr="equipment_requirements" data-i="${i}" data-k="provided_by">${["CUSTOMER", "TRANSPORTER", "THIRD_PARTY"].map(x => `<option value="${x}"${eq.provided_by === x ? " selected" : ""}>${x}</option>`).join("")}</select></div>
                </div>
              </div>`).join("")}
          </div>

          <div class="enq-panel is-green">
            <div class="enq-panel-head">
              <div><h4>Enquiry Documents (1:N)</h4><small>Uses dedicated Enquiry Document Type Master (separate from CST-01 KYC).</small></div>
              <button type="button" class="enq-btn is-sm is-success" id="enqAddDoc">+ Add Document</button>
            </div>
            ${!f.documents.length ? `<div class="enq-empty">No documents added yet.</div>` : ""}
            ${f.documents.map((doc, i) => `
              <div class="enq-item-card is-delivery">
                <div class="enq-item-head"><strong>Document #${i + 1}</strong><button type="button" class="enq-btn is-sm is-danger" data-rm-doc="${i}">Remove</button></div>
                <div class="enq-grid is-cols-4">
                  <div class="enq-field"><label>Document Type</label><select class="enq-select" data-arr="documents" data-i="${i}" data-k="document_type_id">${masterOpts("document_types", doc.document_type_id)}</select></div>
                  <div class="enq-field"><label>Document Name</label><input class="enq-input" data-arr="documents" data-i="${i}" data-k="document_name" value="${esc(doc.document_name)}"></div>
                  <div class="enq-field"><label>Document Number</label><input class="enq-input" data-arr="documents" data-i="${i}" data-k="document_number" value="${esc(doc.document_number)}"></div>
                  <div class="enq-field"><label>File URL (http/https)</label><input type="url" class="enq-input" data-arr="documents" data-i="${i}" data-k="file_url" value="${esc(doc.file_url)}" placeholder="https://..."></div>
                </div>
              </div>`).join("")}
          </div>`;
      }
      bindFormEvents();
    }

    function bindFormEvents() {
      const body = $("enqFormBody");
      body.querySelectorAll("[data-f]").forEach(el => {
        el.addEventListener("input", () => { state.form[el.dataset.f] = el.value; });
        el.addEventListener("change", () => {
          state.form[el.dataset.f] = el.value;
          if (el.dataset.f === "subject_type" || el.dataset.f === "bidding_mode") renderForm();
        });
      });
      body.querySelectorAll("[data-fb]").forEach(el => {
        el.addEventListener("change", () => {
          state.form[el.dataset.fb] = el.checked;
          renderForm();
        });
      });
      body.querySelectorAll("[data-arr]").forEach(el => {
        const handler = () => {
          state.form[el.dataset.arr][Number(el.dataset.i)][el.dataset.k] = el.value;
          if (el.dataset.rerender) renderForm();
        };
        el.addEventListener("input", handler);
        el.addEventListener("change", handler);
      });
      body.querySelectorAll("[data-arr-b]").forEach(el => {
        el.addEventListener("change", () => {
          state.form[el.dataset.arrB][Number(el.dataset.i)][el.dataset.k] = el.checked;
        });
      });
      $("enqAddPickup")?.addEventListener("click", () => { state.form.pickup_locations.push(emptyPickup()); renderForm(); });
      $("enqAddDelivery")?.addEventListener("click", () => { state.form.delivery_locations.push(emptyDelivery()); renderForm(); });
      $("enqAddCargo")?.addEventListener("click", () => { state.form.cargo_items.push(emptyCargo()); renderForm(); });
      $("enqAddHazard")?.addEventListener("click", () => { state.form.hazardous_assessments.push(emptyHazard()); renderForm(); });
      $("enqAddEquip")?.addEventListener("click", () => { state.form.equipment_requirements.push(emptyEquip()); renderForm(); });
      $("enqAddDoc")?.addEventListener("click", () => { state.form.documents.push(emptyDoc()); renderForm(); });
      body.querySelectorAll("[data-rm-pickup]").forEach(b => b.addEventListener("click", () => { state.form.pickup_locations.splice(Number(b.dataset.rmPickup), 1); renderForm(); }));
      body.querySelectorAll("[data-rm-delivery]").forEach(b => b.addEventListener("click", () => { state.form.delivery_locations.splice(Number(b.dataset.rmDelivery), 1); renderForm(); }));
      body.querySelectorAll("[data-rm-cargo]").forEach(b => b.addEventListener("click", () => { state.form.cargo_items.splice(Number(b.dataset.rmCargo), 1); renderForm(); }));
      body.querySelectorAll("[data-rm-hazard]").forEach(b => b.addEventListener("click", () => { state.form.hazardous_assessments.splice(Number(b.dataset.rmHazard), 1); renderForm(); }));
      body.querySelectorAll("[data-rm-equip]").forEach(b => b.addEventListener("click", () => { state.form.equipment_requirements.splice(Number(b.dataset.rmEquip), 1); renderForm(); }));
      body.querySelectorAll("[data-rm-doc]").forEach(b => b.addEventListener("click", () => { state.form.documents.splice(Number(b.dataset.rmDoc), 1); renderForm(); }));
    }

    async function saveEnquiry() {
      const f = state.form;
      if (!String(f.commodity_name || "").trim()) return showMsg("Commodity / Material Name is required.", "error");
      if (f.subject_type === "customer" && !f.customer_id) return showMsg("Please select a Customer.", "error");
      if (f.subject_type === "lead" && !f.lead_id) return showMsg("Please select a Lead.", "error");
      if (f.customer_bidding_tendering && f.bidding_mode !== "OFFLINE" && f.bidding_portal_url && !safeHttpUrl(f.bidding_portal_url)) {
        return showMsg("Bidding Portal Link must start with http:// or https://", "error");
      }
      const loading_points = f.pickup_locations.map(p => ({
        pinCode: String(p.pin_code || "").trim(),
        city: p.city || "",
        state: p.state || "",
        addressLandmark: p.landmark || "",
        loadingResponsibility: p.loading_responsibility || "",
        accessibility: p.accessibility_notes || "",
        approxHours: p.approx_loading_hours || ""
      }));
      const unloading_points = f.delivery_locations.map(p => ({
        pinCode: String(p.pin_code || "").trim(),
        city: p.city || "",
        state: p.state || "",
        addressLandmark: p.landmark || "",
        unloadingResponsibility: p.unloading_responsibility || "",
        accessibility: p.accessibility_notes || "",
        approxHours: p.approx_unloading_hours || "",
        ewayBillResponsibility: p.eway_bill_responsibility || ""
      }));
      for (const lp of loading_points) if (!/^\d{6}$/.test(lp.pinCode)) return showMsg("All Pickup locations require a valid 6-digit PIN code.", "error");
      for (const up of unloading_points) if (!/^\d{6}$/.test(up.pinCode)) return showMsg("All Delivery locations require a valid 6-digit PIN code.", "error");

      const firstCargo = f.cargo_items[0] || {};
      const payload = {
        ...f,
        primary_nature_of_goods_id: f.primary_nature_of_goods_id || firstCargo.nature_of_goods_id || null,
        primary_goods_category_id: f.primary_goods_category_id || firstCargo.goods_category_id || null,
        primary_physical_form_id: f.primary_physical_form_id || firstCargo.physical_form_id || null,
        primary_packaging_type_id: f.primary_packaging_type_id || firstCargo.packaging_type_id || null,
        primary_quantity_unit_id: f.primary_quantity_unit_id || firstCargo.quantity_unit_id || null,
        loading_points,
        unloading_points,
        cargo_items: f.cargo_items.filter(c => String(c.item_name || "").trim()),
        hazardous_assessments: f.hazardous_assessments.filter(h => h.hazard_class_id).map(h => ({
          ...h,
          cargo_line_index: h.cargo_line_index === "" ? undefined : Number(h.cargo_line_index)
        })),
        equipment_requirements: f.equipment_requirements.filter(eq => eq.equipment_type_id),
        documents: f.documents.filter(doc => doc.document_type_id && String(doc.document_name || "").trim())
      };
      $("enqSaveBtn").disabled = true;
      try {
        const res = await api("/api/enq/enquiries/save", payload, "POST");
        const saved = res?.enquiry;
        state.form.enquiry_id = saved?.enquiry_id || state.form.enquiry_id;
        state.form.enquiry_number = saved?.enquiry_number || state.form.enquiry_number;
        $("enqFormKicker").textContent = "ENQ-01 · SAVED " + (state.form.enquiry_number || "");
        showMsg(`Enquiry ${state.form.enquiry_number || ""} saved successfully.`, "success");
        await loadRegister();
      } catch (err) {
        showMsg(err.message || "Failed to save enquiry.", "error");
      } finally {
        $("enqSaveBtn").disabled = false;
      }
    }

    function renderMasterAddFields() {
      const def = MASTER_DEFS.find(m => m.key === state.masterAdminKey) || MASTER_DEFS[0];
      const grid = $("enqMasterAddGrid");
      const extraInputs = def.extra.map(col => `
        <div class="enq-field">
          <label for="enqMstExtra_${col}">${esc(col.replace(/_/g, " ").toUpperCase())}${col === "unit_symbol" ? ` <span class="enq-req">*</span>` : ""}</label>
          <input id="enqMstExtra_${col}" name="${col}" class="enq-input" data-mst-extra="${col}" placeholder="${esc(col)}">
        </div>`).join("");
      grid.innerHTML = `
        <div class="enq-field"><label for="enqMstCode">Master Code <span class="enq-req">*</span></label><input id="enqMstCode" name="master_code" class="enq-input" placeholder="e.g., CUSTOM-01"></div>
        <div class="enq-field"><label for="enqMstName">Master Name <span class="enq-req">*</span></label><input id="enqMstName" name="master_name" class="enq-input" placeholder="Unique display name"></div>
        <div class="enq-field"><label for="enqMstDesc">Description</label><input id="enqMstDesc" name="description" class="enq-input" placeholder="Optional description"></div>
        ${extraInputs}`;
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
          return `
            <tr>
              <td><strong>${esc(row.master_code)}</strong></td>
              <td>${esc(row.master_name)}</td>
              <td>${esc(extra || row.description || "—")}</td>
              <td>${isSystem ? "System Default" : "Company"}</td>
              <td><span class="enq-badge ${row.status === "Active" ? "is-active" : "is-inactive"}">${esc(row.status)}</span></td>
              <td>${isSystem ? `<small style="color:#475569">Read-only</small>` : `<button type="button" class="enq-btn is-sm" data-mst-toggle="${esc(row[def.pk])}" data-next-status="${nextStatus}">Mark ${nextStatus}</button>`}</td>
            </tr>`;
        }).join("");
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

    async function addMasterRecord() {
      const key = state.masterAdminKey;
      const body = {
        master_code: ($("enqMstCode")?.value || "").trim(),
        master_name: ($("enqMstName")?.value || "").trim(),
        description: ($("enqMstDesc")?.value || "").trim()
      };
      host.querySelectorAll("[data-mst-extra]").forEach(el => {
        if (el.value.trim() !== "") body[el.dataset.mstExtra] = el.value.trim();
      });
      if (!body.master_code || !body.master_name) return showMsg("Master Code and Name are required.", "error");
      try {
        await api(`/api/enq/masters/${key}`, body, "POST");
        showMsg("Master record added.", "success");
        renderMasterAddFields();
        await loadMasterAdmin();
      } catch (err) {
        showMsg(err.message || "Failed to add Master record.", "error");
      }
    }

    // Wire top-level listeners
    host.querySelectorAll("[data-enq-main]").forEach(b => b.addEventListener("click", () => switchMainTab(b.dataset.enqMain)));
    host.querySelectorAll("[data-enq-sub]").forEach(b => b.addEventListener("click", () => switchSubTab(b.dataset.enqSub)));
    $("enqNewBtn").addEventListener("click", async () => {
      state.form = defaultForm();
      $("enqFormKicker").textContent = "ENQ-01 · NEW ENQUIRY";
      $("enqFormTitle").textContent = "New Enquiry Entry";
      await loadReferenceData();
      switchMainTab("form");
      switchSubTab("header");
    });
    $("enqBackToRegBtn").addEventListener("click", () => switchMainTab("register"));
    $("enqRefreshBtn").addEventListener("click", loadRegister);
    $("enqSearchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") loadRegister(); });
    $("enqResetBtn").addEventListener("click", () => { state.form = defaultForm(); renderForm(); showMsg("Form reset.", "info"); });
    $("enqSaveBtn").addEventListener("click", saveEnquiry);
    $("enqPrevSubBtn").addEventListener("click", () => {
      const i = SUB_ORDER.indexOf(state.subTab);
      if (i > 0) switchSubTab(SUB_ORDER[i - 1]);
    });
    $("enqNextSubBtn").addEventListener("click", () => {
      const i = SUB_ORDER.indexOf(state.subTab);
      if (i < SUB_ORDER.length - 1) switchSubTab(SUB_ORDER[i + 1]);
    });
    $("enqMasterSelect").addEventListener("change", (e) => {
      state.masterAdminKey = e.target.value;
      renderMasterAddFields();
      loadMasterAdmin();
    });
    $("enqMasterRefreshBtn").addEventListener("click", loadMasterAdmin);
    $("enqMasterSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") loadMasterAdmin(); });
    $("enqMasterAddBtn").addEventListener("click", addMasterRecord);

    // Initial load
    loadReferenceData().then(() => loadRegister());
  };
})();
