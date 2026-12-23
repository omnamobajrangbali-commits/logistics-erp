/* ============================================================================
   VHC-002 — Vehicle Registration, Acquisition & Body Configuration Master
   Links strictly to GEN-001 Vehicle Core Identity (public.mst_vehicles)
   ============================================================================ */
(function () {
  "use strict";

  const FT_PER_M = 3.280839895013123;
  const M_PER_FT = 0.3048;
  const M_PER_IN = 0.0254;
  const CFT_PER_CBM = 35.31466672148859;

  const round3 = n => Number((Number(n) || 0).toFixed(3));
  const fmtNum = (n, d = 3) => (n === null || n === undefined || n === "" || Number.isNaN(Number(n))) ? "—" : Number(n).toFixed(d);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = v => {
    if (!v) return "—";
    const s = String(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : String(v).replace("T", " ").slice(0, 16);
  };
  const fmtDateTime = v => v ? String(v).replace("T", " ").slice(0, 19) : "—";
  const fmtBytes = b => {
    const n = Number(b) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  };

  function toFtM(val, unit) {
    const n = Number(val) || 0;
    if (n <= 0) return { ft: 0, m: 0 };
    const u = String(unit || "Feet").toLowerCase();
    if (u === "inch" || u === "inches" || u === "in") return { ft: n / 12, m: n * M_PER_IN };
    if (u === "metre" || u === "meter" || u === "m") return { ft: n * FT_PER_M, m: n };
    return { ft: n, m: n * M_PER_FT };
  }
  function calcRectVol(l, w, h, unit) {
    if (!l || !w || !h || l <= 0 || w <= 0 || h <= 0) return { cft: 0, cbm: 0 };
    const lf = toFtM(l, unit), wf = toFtM(w, unit), hf = toFtM(h, unit);
    return { cft: round3(lf.ft * wf.ft * hf.ft), cbm: round3(lf.m * wf.m * hf.m) };
  }
  function calcCompVol(c) {
    const shape = String(c.shape_type || "Rectangular");
    const unit = String(c.dimension_unit || "Feet");
    const l = Number(c.length_val) || 0;
    const w = Number(c.width_val) || 0;
    const h = Number(c.height_val) || 0;
    const d = Number(c.diameter_val) || 0;
    const litres = Number(c.declared_litres) || 0;
    if (litres > 0 && (shape === "Tank" || shape === "Irregular")) {
      const cbm = litres / 1000;
      return { cft: round3(cbm * CFT_PER_CBM), cbm: round3(cbm) };
    }
    if (shape === "Cylindrical" && l > 0 && d > 0) {
      const lm = toFtM(l, unit), dm = toFtM(d, unit);
      return {
        cft: round3(Math.PI * Math.pow(dm.ft / 2, 2) * lm.ft),
        cbm: round3(Math.PI * Math.pow(dm.m / 2, 2) * lm.m)
      };
    }
    if (shape === "Elliptical" && l > 0 && w > 0 && h > 0) {
      const lm = toFtM(l, unit), wm = toFtM(w, unit), hm = toFtM(h, unit);
      return {
        cft: round3((Math.PI / 4) * wm.ft * hm.ft * lm.ft),
        cbm: round3((Math.PI / 4) * wm.m * hm.m * lm.m)
      };
    }
    return calcRectVol(l, w, h, unit);
  }

  const REF_DEFS = {
    REGISTRATION_STATE: { label: "Registration State", placeholder: "Search or type state..." },
    RTO: { label: "Registering Authority / RTO", placeholder: "Search or type RTO office..." },
    BODY_TYPE: { label: "Body Type", placeholder: "Select or add body type...", req: true },
    BODY_MANUFACTURER: { label: "Body Manufacturer / Fabricator", placeholder: "Select or add fabricator..." },
    BODY_CONSTRUCTION_TYPE: { label: "Body Construction Type", placeholder: "Select or add construction type..." },
    BODY_MATERIAL: { label: "Body Material", placeholder: "Select or add material..." },
    LOADING_ARRANGEMENT: { label: "Loading Arrangement", placeholder: "Select or add loading method..." },
    UNLOADING_ARRANGEMENT: { label: "Unloading Arrangement", placeholder: "Select or add unloading method..." },
    DOOR_CONFIGURATION: { label: "Door Configuration", placeholder: "Select or add door config..." },
    HAZARD_CLASS: { label: "Hazard Class / Division", placeholder: "Select hazard class..." },
    HAZMAT_GOODS: { label: "Permitted Hazmat Material", placeholder: "Search or add permitted material..." }
  };

  const SUBTABS = [
    { id: "reg", num: "01", label: "Registration" },
    { id: "acq", num: "02", label: "Acquisition Docs" },
    { id: "body", num: "03", label: "Body Identity" },
    { id: "dims", num: "04", label: "Dimensions & Capacity" },
    { id: "cfg", num: "05", label: "Configuration" },
    { id: "haz", num: "06", label: "Hazmat" },
    { id: "insp", num: "07", label: "Physical Inspection" },
    { id: "docs", num: "08", label: "Documents & Approval" },
    { id: "gov", num: "09", label: "Governance & Audit" }
  ];

  const CHECKLIST_ITEMS = [
    ["body_type_verification", "Body Type Verification"],
    ["body_manufacturer_verification", "Body Manufacturer Verification"],
    ["body_serial_verification", "Body Serial Number Verification"],
    ["internal_dim_verification", "Internal Dimensions Verification"],
    ["external_dim_verification", "External Dimensions Verification"],
    ["body_mounting_compatibility", "Body Mounting Compatibility"],
    ["structural_condition", "Structural Condition"],
    ["loading_mechanism_condition", "Loading Mechanism Condition"],
    ["unloading_mechanism_condition", "Unloading Mechanism Condition"],
    ["door_locking_condition", "Door & Locking Condition"],
    ["hydraulic_inspection", "Hydraulic System Inspection"],
    ["refrigeration_inspection", "Refrigeration Inspection"],
    ["compartment_inspection", "Compartment Inspection"],
    ["hazmat_construction_verification", "Hazmat Construction Verification"]
  ];

  const DOC_CATEGORIES = [
    ["REGISTRATION", "Registration / RC"],
    ["ACQUISITION", "Purchase / Acquisition"],
    ["BODY_CERTIFICATE", "Body Certificate / Form 22A"],
    ["HAZMAT", "Hazmat Approval / Tank Cert"],
    ["INSPECTION_PHOTO", "Physical Inspection Photo"],
    ["INSPECTION_DOC", "Physical Inspection Document"],
    ["OTHER", "Other Supporting Document"]
  ];

  const COPY_TYPES = [
    ["ORIGINAL", "Original"],
    ["DUPLICATE", "Duplicate"],
    ["CERTIFIED_COPY", "Certified Copy"],
    ["ATTESTED_COPY", "Attested Copy"],
    ["SCANNED_COPY", "Scanned Copy"]
  ];

  function pillClass(status) {
    const s = String(status || "").toLowerCase();
    if (["approved", "verified", "pass", "active", "yes"].includes(s)) return "is-ok";
    if (["rejected", "fail", "inactive"].includes(s)) return "is-danger";
    if (["subject to approval", "pending"].includes(s)) return "is-warn";
    return "";
  }

  function ensureToast() {
    if (typeof window.erpToast === "function") return;
    window.erpToast = function (text, kind = "info", title = "") {
      let stack = document.getElementById("erpToastStack");
      if (!stack) {
        stack = document.createElement("div");
        stack.id = "erpToastStack";
        stack.className = "erp-toast-stack";
        stack.setAttribute("role", "status");
        stack.setAttribute("aria-live", "polite");
        document.body.appendChild(stack);
      }
      const map = { error: "is-error", warn: "is-warning", warning: "is-warning", success: "is-success", info: "is-info" };
      const cls = map[kind] || "is-info";
      const card = document.createElement("div");
      card.className = `erp-toast ${cls}`;
      const ic = document.createElement("div");
      ic.className = "erp-toast-icon";
      ic.textContent = cls === "is-error" ? "!" : cls === "is-warning" ? "▲" : cls === "is-success" ? "✓" : "i";
      const mid = document.createElement("div");
      mid.className = "erp-toast-body";
      const hd = document.createElement("strong");
      hd.textContent = title || (cls === "is-error" ? "Error" : cls === "is-warning" ? "Action Required" : cls === "is-success" ? "Saved" : "Notice");
      const p = document.createElement("p");
      p.textContent = String(text || "");
      mid.append(hd, p);
      const x = document.createElement("button");
      x.type = "button"; x.className = "erp-toast-close"; x.setAttribute("aria-label", "Dismiss notification"); x.textContent = "×";
      x.addEventListener("click", () => card.remove());
      card.append(ic, mid, x);
      stack.appendChild(card);
      setTimeout(() => card.remove(), cls === "is-error" ? 9000 : cls === "is-warning" ? 7000 : 5000);
    };
  }

  window.erpVehicleConfig = function erpVehicleConfig(opts = {}) {
    const { host, api: rawApi, home, onClose, initialVehicleId } = opts;
    if (!host || !rawApi) return;
    // erp-forms.js api(url, body, methodOverride) expects body as arg 2 and method as arg 3!
    const api = (url, method = "GET", body = undefined) => {
      if (typeof method === "string") {
        const m = method.toUpperCase();
        return m === "GET" ? rawApi(url) : rawApi(url, body ?? {}, m);
      }
      // Also accept rawApi-style (url, body, methodOverride) defensively
      return rawApi(url, method, body);
    };
    ensureToast();

    const state = {
      mainTab: "form",
      subTab: "reg",
      perms: { actions: { VIEW: true, ENTRY: true, EDIT: true, UPLOAD_DOC: true, VERIFY: true, APPROVE: true, MANAGE_MASTERS: true, TEMPLATE_DOWNLOAD: true, IMPORT_EXCEL: true, EXPORT_EXCEL: true } },
      vehicles: [],
      selectedVehicleId: initialVehicleId || "",
      selectedRegIds: new Set(),
      preview: null,
      previewSelectedRows: new Set(),
      previewBodyMode: "new_revision",
      bundle: null,
      loading: false,
      saving: false,
      regSearch: "",
      regApprovalFilter: "ALL",
      regStatusFilter: "ALL",
      bodyDraft: {
        body_type_id: null, body_type_name: "",
        body_manufacturer_id: null, body_manufacturer_name: "",
        body_model: "", body_serial_number: "", body_manufacturing_year: "", body_installation_date: "",
        body_construction_type_id: null, body_construction_type_name: "",
        body_material_id: null, body_material_name: "",
        body_certificate_number: "", certificate_issue_date: "", certificate_issuing_authority: "",
        form_22a_reference: "", type_approval_reference: "", change_reason: "",
        dimension_unit: "Feet", capacity_mode: "RECTANGULAR",
        internal_length: "", internal_width: "", internal_height: "",
        external_length: "", external_width: "", external_height: "",
        compartments: [],
        loading_arrangement_id: null, loading_arrangement_name: "",
        unloading_arrangement_id: null, unloading_arrangement_name: "",
        door_configuration_id: null, door_configuration_name: "",
        compartment_count: "",
        hydraulic_system: "Not Applicable", refrigeration_system: "Not Applicable", temperature_control: "Not Applicable",
        special_body_equipment: "", body_configuration_remarks: "",
        hazmat_compatibility: "No",
        un_number: "", un_proper_shipping_name: "",
        hazard_class_id: null, hazard_class_name: "",
        subsidiary_risk: "", packing_group: "",
        permitted_hazmat_id: null, permitted_hazmat_name: "",
        tank_material_lining: "", tank_design_reference: "",
        hazmat_approval_number: "", hazmat_issuing_authority: "", hazmat_certificate_validity: "",
        hazmat_remarks: "", hazmat_verification_status: "Pending"
      },
      selects: {},
      vehiclePicker: null
    };

    const $ = id => host.querySelector("#" + id);
    const can = act => Boolean(state.perms?.actions?.[act] !== false);

    let msgTimer = null;
    function notify(text, kind = "info", title = "") {
      clearTimeout(msgTimer);
      const bar = $("vhc2Status");
      if (bar) {
        bar.textContent = text || "";
        bar.className = "vhc2-status" + (text ? " is-" + kind : "");
      }
      const chip = $("vhc2FooterChip");
      if (chip) {
        if (!text) {
          chip.hidden = true;
          chip.textContent = "";
        } else {
          chip.hidden = false;
          chip.className = "vhc2-footer-chip is-" + kind;
          chip.textContent = text.length > 70 ? text.slice(0, 68) + "…" : text;
        }
      }
      if (text && (kind === "success" || kind === "error" || kind === "warn")) {
        window.erpToast(text, kind, title);
      }
      if (text && kind === "success") {
        msgTimer = setTimeout(() => {
          if (bar && bar.textContent === text) {
            bar.textContent = "";
            bar.className = "vhc2-status";
          }
          if (chip && chip.classList.contains("is-success")) {
            chip.hidden = true;
            chip.textContent = "";
          }
        }, 6500);
      }
    }

    function clearErrors() {
      host.querySelectorAll(".vhc2-field.is-invalid").forEach(f => f.classList.remove("is-invalid"));
      host.querySelectorAll(".vhc2-field-err").forEach(e => e.remove());
    }
    function setFieldErr(el, text) {
      const f = el?.closest?.(".vhc2-field") || el;
      if (!f) return;
      f.classList.add("is-invalid");
      let e = f.querySelector(".vhc2-field-err");
      if (!e) {
        e = document.createElement("small");
        e.className = "vhc2-field-err";
        f.appendChild(e);
      }
      e.textContent = text;
    }

    function currentBody() {
      return state.bundle?.bodyConfigs?.find(b => b.is_current) || null;
    }
    function currentReg() {
      return state.bundle?.registrations?.find(r => r.is_current && r.registration_type === "PERMANENT")
        || state.bundle?.registrations?.find(r => r.is_current) || null;
    }
    function currentOwner() {
      return state.bundle?.owners?.find(o => o.is_current) || null;
    }
    function latestInsp() {
      return state.bundle?.inspections?.[0] || null;
    }

    function hydrateBodyDraft(b) {
      if (!b) {
        state.bodyDraft = {
          body_type_id: null, body_type_name: "",
          body_manufacturer_id: null, body_manufacturer_name: "",
          body_model: "", body_serial_number: "", body_manufacturing_year: "", body_installation_date: "",
          body_construction_type_id: null, body_construction_type_name: "",
          body_material_id: null, body_material_name: "",
          body_certificate_number: "", certificate_issue_date: "", certificate_issuing_authority: "",
          form_22a_reference: "", type_approval_reference: "", change_reason: "",
          dimension_unit: "Feet", capacity_mode: "RECTANGULAR",
          internal_length: "", internal_width: "", internal_height: "",
          external_length: "", external_width: "", external_height: "",
          compartments: [],
          loading_arrangement_id: null, loading_arrangement_name: "",
          unloading_arrangement_id: null, unloading_arrangement_name: "",
          door_configuration_id: null, door_configuration_name: "",
          compartment_count: "",
          hydraulic_system: "Not Applicable", refrigeration_system: "Not Applicable", temperature_control: "Not Applicable",
          special_body_equipment: "", body_configuration_remarks: "",
          hazmat_compatibility: "No",
          un_number: "", un_proper_shipping_name: "",
          hazard_class_id: null, hazard_class_name: "",
          subsidiary_risk: "", packing_group: "",
          permitted_hazmat_id: null, permitted_hazmat_name: "",
          tank_material_lining: "", tank_design_reference: "",
          hazmat_approval_number: "", hazmat_issuing_authority: "", hazmat_certificate_validity: "",
          hazmat_remarks: "", hazmat_verification_status: "Pending"
        };
        return;
      }
      state.bodyDraft = {
        body_type_id: b.body_type_id || null, body_type_name: b.body_type_name || "",
        body_manufacturer_id: b.body_manufacturer_id || null, body_manufacturer_name: b.body_manufacturer_name || "",
        body_model: b.body_model || "", body_serial_number: b.body_serial_number || "",
        body_manufacturing_year: b.body_manufacturing_year || "",
        body_installation_date: b.body_installation_date ? String(b.body_installation_date).slice(0, 10) : "",
        body_construction_type_id: b.body_construction_type_id || null, body_construction_type_name: b.body_construction_type_name || "",
        body_material_id: b.body_material_id || null, body_material_name: b.body_material_name || "",
        body_certificate_number: b.body_certificate_number || "",
        certificate_issue_date: b.certificate_issue_date ? String(b.certificate_issue_date).slice(0, 10) : "",
        certificate_issuing_authority: b.certificate_issuing_authority || "",
        form_22a_reference: b.form_22a_reference || "",
        type_approval_reference: b.type_approval_reference || "",
        change_reason: "",
        dimension_unit: b.dimension_unit || "Feet",
        capacity_mode: b.capacity_mode || "RECTANGULAR",
        internal_length: b.internal_length ?? "", internal_width: b.internal_width ?? "", internal_height: b.internal_height ?? "",
        external_length: b.external_length ?? "", external_width: b.external_width ?? "", external_height: b.external_height ?? "",
        compartments: Array.isArray(b.compartments) ? b.compartments.map(c => ({
          compartment_label: c.compartment_label || "",
          shape_type: c.shape_type || "Rectangular",
          dimension_unit: c.dimension_unit || b.dimension_unit || "Feet",
          length_val: c.length_val ?? "",
          width_val: c.width_val ?? "",
          height_val: c.height_val ?? "",
          diameter_val: c.diameter_val ?? "",
          declared_litres: c.declared_litres ?? "",
          remarks: c.remarks || ""
        })) : [],
        loading_arrangement_id: b.loading_arrangement_id || null, loading_arrangement_name: b.loading_arrangement_name || "",
        unloading_arrangement_id: b.unloading_arrangement_id || null, unloading_arrangement_name: b.unloading_arrangement_name || "",
        door_configuration_id: b.door_configuration_id || null, door_configuration_name: b.door_configuration_name || "",
        compartment_count: b.compartment_count ?? "",
        hydraulic_system: b.hydraulic_system || "Not Applicable",
        refrigeration_system: b.refrigeration_system || "Not Applicable",
        temperature_control: b.temperature_control || "Not Applicable",
        special_body_equipment: b.special_body_equipment || "",
        body_configuration_remarks: b.body_configuration_remarks || "",
        hazmat_compatibility: b.hazmat_compatibility || "No",
        un_number: b.un_number || "",
        un_proper_shipping_name: b.un_proper_shipping_name || "",
        hazard_class_id: b.hazard_class_id || null, hazard_class_name: b.hazard_class_name || "",
        subsidiary_risk: b.subsidiary_risk || "",
        packing_group: b.packing_group || "",
        permitted_hazmat_id: b.permitted_hazmat_id || null, permitted_hazmat_name: b.permitted_hazmat_name || "",
        tank_material_lining: b.tank_material_lining || "",
        tank_design_reference: b.tank_design_reference || "",
        hazmat_approval_number: b.hazmat_approval_number || "",
        hazmat_issuing_authority: b.hazmat_issuing_authority || "",
        hazmat_certificate_validity: b.hazmat_certificate_validity ? String(b.hazmat_certificate_validity).slice(0, 10) : "",
        hazmat_remarks: b.hazmat_remarks || "",
        hazmat_verification_status: b.hazmat_verification_status || "Pending"
      };
    }

    function computeDraftVolume() {
      const d = state.bodyDraft;
      if (d.capacity_mode === "COMPARTMENT") {
        let cft = 0, cbm = 0;
        for (const c of d.compartments) {
          const v = calcCompVol({ ...c, dimension_unit: c.dimension_unit || d.dimension_unit });
          cft += v.cft;
          cbm += v.cbm;
        }
        return { cft: round3(cft), cbm: round3(cbm) };
      }
      return calcRectVol(Number(d.internal_length), Number(d.internal_width), Number(d.internal_height), d.dimension_unit);
    }

    // ------------------------------------------------------------------
    // API Helpers
    // ------------------------------------------------------------------
    async function fetchRefs(type, q) {
      const r = await api(`/api/vhc002/refs?type=${encodeURIComponent(type)}&q=${encodeURIComponent(q || "")}`);
      return (r?.options || []).map(o => ({ value: o.option_id, label: o.option_name }));
    }
    async function createRef(type, name) {
      try {
        const r = await api("/api/vhc002/refs", "POST", { option_type: type, option_name: name });
        const o = r?.option;
        if (!o) return { ok: false };
        notify(`Saved "${o.option_name}" to ${REF_DEFS[type]?.label || type} list.`, "success");
        return { ok: true, value: o.option_id, label: o.option_name };
      } catch (e) {
        notify(e.message || `Could not save "${name}".`, "error");
        return { ok: false };
      }
    }

    async function loadInitial() {
      // Paint UI shell immediately so user never stares at a blank screen
      renderShell();
      notify("Loading GEN-001 vehicles…", "info");
      try {
        const [pR, vR] = await Promise.all([
          api("/api/vhc002/permissions").catch(() => null),
          api("/api/vhc002/vehicles")
        ]);
        if (pR?.actions) state.perms = pR;
        state.vehicles = vR?.vehicles || [];
        const cnt = $("vhc2RegCount");
        if (cnt) cnt.textContent = String(state.vehicles.length);
        updateVehiclePickerOptions();
        renderIdentityStrip();
        if (state.mainTab === "register") renderRegisterView();
        else renderActivePane();
        notify("", "info");
        if (state.selectedVehicleId) {
          await loadVehicleBundle(state.selectedVehicleId);
        }
      } catch (e) {
        notify(e.message || "Failed to load VHC-002 data.", "error");
      }
    }

    async function refreshVehiclesList() {
      try {
        const vR = await api("/api/vhc002/vehicles");
        state.vehicles = vR?.vehicles || [];
        updateVehiclePickerOptions();
        const cnt = $("vhc2RegCount");
        if (cnt) cnt.textContent = String(state.vehicles.length);
      } catch (_) {}
    }

    async function loadVehicleBundle(vehicleId, keepSubTab = true) {
      if (!vehicleId) {
        state.selectedVehicleId = "";
        state.bundle = null;
        hydrateBodyDraft(null);
        renderIdentityStrip();
        renderActivePane();
        return;
      }
      state.loading = true;
      state.selectedVehicleId = vehicleId;
      try {
        const r = await api(`/api/vhc002/${encodeURIComponent(vehicleId)}`);
        state.bundle = r;
        hydrateBodyDraft(currentBody());
        if (!keepSubTab) state.subTab = "reg";
        state.loading = false;
        renderIdentityStrip();
        renderActivePane();
        if (state.vehiclePicker) {
          updateVehiclePickerOptions();
          state.vehiclePicker.setValue(vehicleId);
        }
      } catch (e) {
        state.loading = false;
        notify(e.message || "Failed to load vehicle configuration.", "error");
      }
    }

    function updateVehiclePickerOptions() {
      if (!state.vehiclePicker) return;
      state.vehiclePicker.setOptions(state.vehicles.map(v => ({
        value: v.vehicle_id,
        label: `${v.vehicle_code} · ${v.manufacturer_name} ${v.model_name}${v.current_registration_no ? " (" + v.current_registration_no + ")" : ""}`
      })));
    }

    function mountRefSelect(mountId, refType, idVal, labelVal, onPick) {
      const mount = host.querySelector("#" + mountId);
      if (!mount || !window.AppSelect?.create) return;
      const sel = window.AppSelect.create({
        id: "vhc2Sel-" + refType,
        name: "vhc2_" + refType.toLowerCase(),
        labelId: mountId + "-lbl",
        mode: "single",
        searchable: true,
        clearable: true,
        allowCreate: can("MANAGE_MASTERS"),
        placeholder: REF_DEFS[refType]?.placeholder || "Search...",
        searchPlaceholder: `Type to search or add ${(REF_DEFS[refType]?.label || refType).toLowerCase()}...`,
        emptyText: "No saved values yet — type a new name to add it",
        onSearch: q => fetchRefs(refType, q),
        onCreate: q => createRef(refType, q),
        onChange: nextVal => {
          const fld = mount.closest(".vhc2-field");
          if (fld?.classList.contains("is-invalid") && nextVal) {
            fld.classList.remove("is-invalid");
            fld.querySelector(".vhc2-field-err")?.remove();
          }
          const txt = nextVal ? (sel.el.querySelector(".app-select-single-label .as-text")?.textContent?.trim() || nextVal) : "";
          onPick(nextVal || null, txt || "");
        }
      });
      if (idVal && labelVal) {
        sel.setOptions([{ value: idVal, label: labelVal }]);
        sel.setValue(idVal);
      } else if (labelVal) {
        sel.setOptions([{ value: labelVal, label: labelVal }]);
        sel.setValue(labelVal);
      }
      state.selects[refType] = sel;
      mount.replaceChildren(sel.el);
    }

    // ------------------------------------------------------------------
    // Shell & Identity Strip
    // ------------------------------------------------------------------
    function renderShell() {
      host.innerHTML = `
        <section class="vhc2-window" data-form-code="VHC-002">
          <header class="vhc2-top">
            <div>
              <span class="vhc2-eyebrow">MASTER · VEHICLE CONFIGURATION &amp; BODY SPECIFICATION</span>
              <h1>Vehicle Registration, Acquisition &amp; Body Configuration Master</h1>
              <p>Connects strictly to permanent GEN-001 Vehicle Identity. Documentary records only — no purchase amounts, GST, or accounting entries.</p>
            </div>
            <div class="vhc2-top-actions">
              <span class="vhc2-code-badge">VHC-002</span>
              <span class="vhc2-link-badge">LINKED: GEN-001</span>
              <button type="button" class="vhc2-ghost-btn" id="vhc2HdrTemplateBtn" ${can("TEMPLATE_DOWNLOAD") ? "" : "disabled"}>↓ Template</button>
              <label class="vhc2-ghost-btn" for="vhc2ExcelFile" style="cursor:pointer;${can("IMPORT_EXCEL") ? "" : "opacity:.5;pointer-events:none;"}">
                ↑ Upload Excel
                <input type="file" id="vhc2ExcelFile" name="vhc2_excel_file" accept=".xlsx" hidden>
              </label>
              <button type="button" class="vhc2-ghost-btn" id="vhc2HdrExportBtn" ${can("EXPORT_EXCEL") ? "" : "disabled"}>↓ Export</button>
              <button type="button" class="vhc2-ghost-btn" id="vhc2RefreshBtn">↻ Refresh</button>
              <button type="button" class="vhc2-ghost-btn" id="vhc2BackBtn">← Back</button>
            </div>
          </header>

          <nav class="vhc2-main-tabs" aria-label="VHC-002 main views">
            <div class="vhc2-main-tab-group">
              <button type="button" class="vhc2-main-tab ${state.mainTab === "form" ? "is-active" : ""}" data-main-tab="form">
                <span>01 · Vehicle Configuration Form</span>
              </button>
              <button type="button" class="vhc2-main-tab ${state.mainTab === "register" ? "is-active" : ""}" data-main-tab="register">
                <span>02 · VHC-002 Register</span>
                <span class="vhc2-tab-count" id="vhc2RegCount">${state.vehicles.length}</span>
              </button>
            </div>
            <div class="vhc2-toolbar-meta">
              <span class="vhc2-pill is-blue">RBAC: MST_VEHICLE_CONFIG</span>
            </div>
          </nav>

          <div id="vhc2Status" class="vhc2-status" role="status" aria-live="polite"></div>

          <div class="vhc2-body">
            <div id="vhc2FormView" ${state.mainTab === "form" ? "" : "hidden"}>
              <div id="vhc2IdStrip" class="vhc2-id-strip"></div>
              <div id="vhc2Subtabs" class="vhc2-subtabs" role="tablist" aria-label="VHC-002 sections"></div>
              <div id="vhc2Pane"></div>
            </div>
            <div id="vhc2RegisterView" ${state.mainTab === "register" ? "" : "hidden"}></div>
          </div>

          <footer class="vhc2-footer">
            <span>RAJA ERP · Form <strong>VHC-002</strong> · Core identity inherited read-only from <strong>GEN-001</strong></span>
            <span id="vhc2FooterChip" class="vhc2-footer-chip" hidden></span>
          </footer>
        </section>
      `;

      $("vhc2BackBtn")?.addEventListener("click", () => {
        if (typeof onClose === "function") onClose();
        else if (typeof home === "function") home();
      });
      $("vhc2RefreshBtn")?.addEventListener("click", async () => {
        await refreshVehiclesList();
        if (state.selectedVehicleId) await loadVehicleBundle(state.selectedVehicleId);
        else renderActivePane();
        notify("VHC-002 data refreshed.", "info");
      });
      $("vhc2HdrTemplateBtn")?.addEventListener("click", () => downloadTemplate());
      $("vhc2HdrExportBtn")?.addEventListener("click", () => exportExcel(false));
      $("vhc2ExcelFile")?.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        await handleExcelUpload(file);
      });

      host.querySelectorAll("[data-main-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.mainTab = btn.dataset.mainTab;
          host.querySelectorAll("[data-main-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.mainTab === state.mainTab));
          $("vhc2FormView").hidden = state.mainTab !== "form";
          $("vhc2RegisterView").hidden = state.mainTab !== "register";
          if (state.mainTab === "register") renderRegisterView();
          else {
            renderIdentityStrip();
            renderActivePane();
          }
        });
      });

      renderIdentityStrip();
      renderSubtabs();
      if (state.mainTab === "register") renderRegisterView();
      else renderActivePane();
    }

    function renderIdentityStrip() {
      const strip = $("vhc2IdStrip");
      if (!strip) return;
      const v = state.bundle?.vehicle || null;
      const b = currentBody();
      const reg = currentReg();
      const g = state.bundle?.governance || null;

      strip.innerHTML = `
        <div class="vhc2-id-strip-top">
          <div class="vhc2-field">
            <span class="vhc2-label" id="vhc2VehiclePicker-lbl">Vehicle Core ID (GEN-001) <span class="vhc2-req">*</span></span>
            <div id="vhc2VehiclePickerMount"></div>
            <span class="vhc2-hint">Database-driven selector · existing GEN-001 vehicles only</span>
          </div>
          <div class="vhc2-id-facts">
            <div class="vhc2-fact"><span class="vhc2-fact-label">Manufacturer</span><span class="vhc2-fact-val">${esc(v?.manufacturer_name || "—")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Vehicle Category</span><span class="vhc2-fact-val">${esc(v?.original_vehicle_category_name || "—")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Model</span><span class="vhc2-fact-val">${esc(v?.model_name || "—")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Chassis / VIN</span><span class="vhc2-fact-val vhc2-mono">${esc(v?.chassis_no || "—")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Original Engine No.</span><span class="vhc2-fact-val vhc2-mono">${esc(v?.engine_no || "—")}</span></div>
          </div>
        </div>
        ${v ? `
        <div class="vhc2-strip-pills">
          <span class="vhc2-pill is-blue vhc2-mono">${esc(v.vehicle_code)}</span>
          <span class="vhc2-pill ${reg ? "is-ok" : "is-warn"}">Reg: ${esc(reg?.registration_number || "Not Recorded")}</span>
          <span class="vhc2-pill ${b ? "is-blue" : ""}">Body: ${b ? esc(b.body_config_code + " · Rev " + b.revision_no + " · " + (b.body_type_name || "")) : "Not Configured"}</span>
          <span class="vhc2-pill ${b ? "is-violet" : ""}">Capacity: ${b ? `${fmtNum(b.internal_capacity_cft)} CFT / ${fmtNum(b.internal_capacity_cbm)} CBM` : "—"}</span>
          <span class="vhc2-pill ${pillClass(g?.physical_inspection_status || "Pending")}">Inspection: ${esc(g?.physical_inspection_status || "Pending")}</span>
          <span class="vhc2-pill ${pillClass(g?.document_verification_status || "Pending")}">Docs: ${esc(g?.document_verification_status || "Pending")}</span>
          <span class="vhc2-pill ${pillClass(g?.approval_status || "Pending")}">Approval: ${esc(g?.approval_status || "Pending")}</span>
        </div>` : ""}
      `;

      const mount = host.querySelector("#vhc2VehiclePickerMount");
      if (mount && window.AppSelect?.create) {
        const picker = window.AppSelect.create({
          id: "vhc2VehiclePicker",
          name: "vhc2_vehicle_id",
          labelId: "vhc2VehiclePicker-lbl",
          mode: "single",
          searchable: true,
          clearable: true,
          allowCreate: false,
          placeholder: "Search GEN-001 Vehicle ID, Chassis, Model...",
          searchPlaceholder: "Type VHC0001, chassis, manufacturer or reg no...",
          emptyText: "No GEN-001 vehicles found. Add vehicles in GEN-001 first.",
          onSearch: async q => {
            const ql = String(q || "").trim().toLowerCase();
            return state.vehicles
              .filter(x => !ql || `${x.vehicle_code} ${x.manufacturer_name} ${x.model_name} ${x.chassis_no} ${x.current_registration_no || ""}`.toLowerCase().includes(ql))
              .map(x => ({
                value: x.vehicle_id,
                label: `${x.vehicle_code} · ${x.manufacturer_name} ${x.model_name}${x.current_registration_no ? " (" + x.current_registration_no + ")" : ""}`
              }));
          },
          onChange: nextVal => {
            if (nextVal !== state.selectedVehicleId) {
              loadVehicleBundle(nextVal || "");
            }
          }
        });
        state.vehiclePicker = picker;
        updateVehiclePickerOptions();
        if (state.selectedVehicleId) picker.setValue(state.selectedVehicleId);
        mount.replaceChildren(picker.el);
      }
    }

    function renderSubtabs() {
      const wrap = $("vhc2Subtabs");
      if (!wrap) return;
      wrap.innerHTML = SUBTABS.map(t => `
        <button type="button" class="vhc2-subtab ${state.subTab === t.id ? "is-active" : ""}" role="tab" aria-selected="${state.subTab === t.id}" data-subtab="${t.id}">
          <span class="vhc2-subtab-num">${t.num}</span>
          <span>${esc(t.label)}</span>
        </button>
      `).join("");
      wrap.querySelectorAll("[data-subtab]").forEach(btn => {
        btn.addEventListener("click", () => {
          syncDraftInputsIfVisible();
          state.subTab = btn.dataset.subtab;
          wrap.querySelectorAll("[data-subtab]").forEach(b => {
            const on = b.dataset.subtab === state.subTab;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-selected", String(on));
          });
          renderActivePane();
        });
      });
    }

    function syncDraftInputsIfVisible() {
      const d = state.bodyDraft;
      const getVal = id => {
        const el = host.querySelector("#" + id);
        return el ? el.value : undefined;
      };
      const map = {
        vhc2_body_model: "body_model",
        vhc2_body_serial: "body_serial_number",
        vhc2_body_year: "body_manufacturing_year",
        vhc2_body_inst_date: "body_installation_date",
        vhc2_body_cert_no: "body_certificate_number",
        vhc2_body_cert_date: "certificate_issue_date",
        vhc2_body_cert_auth: "certificate_issuing_authority",
        vhc2_form22a: "form_22a_reference",
        vhc2_type_approval: "type_approval_reference",
        vhc2_body_reason: "change_reason",
        vhc2_dim_unit: "dimension_unit",
        vhc2_int_l: "internal_length",
        vhc2_int_w: "internal_width",
        vhc2_int_h: "internal_height",
        vhc2_ext_l: "external_length",
        vhc2_ext_w: "external_width",
        vhc2_ext_h: "external_height",
        vhc2_comp_count: "compartment_count",
        vhc2_hydraulic: "hydraulic_system",
        vhc2_refrig: "refrigeration_system",
        vhc2_temp_ctrl: "temperature_control",
        vhc2_special_eq: "special_body_equipment",
        vhc2_cfg_remarks: "body_configuration_remarks",
        vhc2_haz_compat: "hazmat_compatibility",
        vhc2_un_no: "un_number",
        vhc2_un_name: "un_proper_shipping_name",
        vhc2_sub_risk: "subsidiary_risk",
        vhc2_pack_grp: "packing_group",
        vhc2_tank_mat: "tank_material_lining",
        vhc2_tank_ref: "tank_design_reference",
        vhc2_haz_cert_no: "hazmat_approval_number",
        vhc2_haz_auth: "hazmat_issuing_authority",
        vhc2_haz_valid: "hazmat_certificate_validity",
        vhc2_haz_remarks: "hazmat_remarks"
      };
      for (const [elId, key] of Object.entries(map)) {
        const v = getVal(elId);
        if (v !== undefined) d[key] = v;
      }
    }

    function renderActivePane() {
      const pane = $("vhc2Pane");
      if (!pane) return;
      if (!state.selectedVehicleId || !state.bundle?.vehicle) {
        pane.innerHTML = `
          <div class="vhc2-card">
            <div class="vhc2-empty">
              <strong>Select a Vehicle Core ID from GEN-001 to begin</strong>
              Choose an existing permanent vehicle record above, or switch to <strong>02 · VHC-002 Register</strong> to browse all vehicles and open one.
            </div>
          </div>`;
        return;
      }
      if (state.loading) {
        pane.innerHTML = `<div class="vhc2-card"><div class="vhc2-empty"><strong>Loading vehicle configuration…</strong></div></div>`;
        return;
      }
      switch (state.subTab) {
        case "reg": return renderRegPane(pane);
        case "acq": return renderAcqPane(pane);
        case "body": return renderBodyIdentityPane(pane);
        case "dims": return renderDimsPane(pane);
        case "cfg": return renderConfigPane(pane);
        case "haz": return renderHazmatPane(pane);
        case "insp": return renderInspectionPane(pane);
        case "docs": return renderDocsApprovalPane(pane);
        case "gov": return renderGovernancePane(pane);
      }
    }

    // ------------------------------------------------------------------
    // 01 · REGISTRATION
    // ------------------------------------------------------------------
    function renderRegPane(pane) {
      const reg = currentReg();
      const own = currentOwner();
      const regs = state.bundle.registrations || [];
      const owns = state.bundle.owners || [];

      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">01</span> Vehicle Identification &amp; Registration</h2>
              <p class="vhc2-card-sub">Record current registration and owner details. Saving a new registration or owner automatically preserves all previous history.</p>
            </div>
            <button type="button" class="vhc2-btn is-sm" id="vhc2UploadRcBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>↑ Upload RC Attachment</button>
          </div>
          <div class="vhc2-grid">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_reg_no">Current Registration Number <span class="vhc2-req">*</span></label>
              <input class="vhc2-input vhc2-mono" id="vhc2_reg_no" name="registration_number" autocomplete="off" value="${esc(reg?.registration_number || "")}" placeholder="e.g. MH12AB1234">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_reg_type">Registration Type</label>
              <select class="vhc2-select" id="vhc2_reg_type" name="registration_type" autocomplete="off">
                <option value="PERMANENT" ${(!reg || reg.registration_type === "PERMANENT") ? "selected" : ""}>Permanent</option>
                <option value="TEMPORARY" ${reg?.registration_type === "TEMPORARY" ? "selected" : ""}>Temporary</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_reg_date">Registration Date</label>
              <input class="vhc2-input" type="date" id="vhc2_reg_date" name="registration_date" autocomplete="off" value="${esc(reg?.issue_date ? String(reg.issue_date).slice(0, 10) : "")}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_owner_name">Registered Owner Name <span class="vhc2-req">*</span></label>
              <input class="vhc2-input" id="vhc2_owner_name" name="registered_owner_name" autocomplete="off" value="${esc(own?.owner_name || "")}" placeholder="Legal owner name as per RC">
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2RtoMount-lbl">Registering Authority / RTO</span>
              <div id="vhc2RtoMount"></div>
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2StateMount-lbl">Registration State</span>
              <div id="vhc2StateMount"></div>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_rc_ref">RC Document Number</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_rc_ref" name="rc_reference" autocomplete="off" value="${esc(reg?.rc_reference || "")}" placeholder="Optional RC reference">
            </div>
            <div class="vhc2-field vhc2-span-2">
              <label class="vhc2-label" for="vhc2_reg_reason">Change / Entry Reason</label>
              <input class="vhc2-input" id="vhc2_reg_reason" name="reg_change_reason" autocomplete="off" placeholder="e.g. Initial registration or ownership transfer">
            </div>
          </div>
          <div class="vhc2-actions">
            <button type="button" class="vhc2-btn is-primary" id="vhc2SaveRegBtn" ${can("ENTRY") ? "" : "disabled"}>Save Registration &amp; Owner</button>
            <span class="vhc2-hint">Previous registration and owner records are preserved automatically.</span>
          </div>
        </div>

        <div class="vhc2-grid-2">
          <div class="vhc2-card">
            <div class="vhc2-card-head"><h3 class="vhc2-card-title">Registration History (${regs.length})</h3></div>
            <div class="vhc2-table-wrap">
              <table class="vhc2-table">
                <thead><tr><th>Reg No.</th><th>Type</th><th>Date</th><th>RTO / State</th><th>Status</th></tr></thead>
                <tbody>
                  ${regs.length ? regs.map(r => `
                    <tr>
                      <td class="vhc2-mono"><strong>${esc(r.registration_number)}</strong></td>
                      <td>${esc(r.registration_type)}</td>
                      <td>${fmtDate(r.issue_date)}</td>
                      <td>${esc([r.registering_authority, r.registration_state].filter(Boolean).join(" · ") || "—")}</td>
                      <td><span class="vhc2-pill ${r.is_current ? "is-ok" : ""}">${r.is_current ? "Current" : "Historical"}</span></td>
                    </tr>`).join("") : `<tr><td colspan="5">No registration records yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="vhc2-card">
            <div class="vhc2-card-head"><h3 class="vhc2-card-title">Registered Owner History (${owns.length})</h3></div>
            <div class="vhc2-table-wrap">
              <table class="vhc2-table">
                <thead><tr><th>Owner Name</th><th>Effective From</th><th>Effective To</th><th>Status</th></tr></thead>
                <tbody>
                  ${owns.length ? owns.map(o => `
                    <tr>
                      <td><strong>${esc(o.owner_name)}</strong></td>
                      <td>${fmtDate(o.effective_from)}</td>
                      <td>${fmtDate(o.effective_to)}</td>
                      <td><span class="vhc2-pill ${o.is_current ? "is-ok" : ""}">${o.is_current ? "Current" : "Previous"}</span></td>
                    </tr>`).join("") : `<tr><td colspan="4">No owner history yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      let rtoVal = reg?.registering_authority || "";
      let stateVal = reg?.registration_state || "";
      mountRefSelect("vhc2RtoMount", "RTO", "", rtoVal, (_, lbl) => { rtoVal = lbl; });
      mountRefSelect("vhc2StateMount", "REGISTRATION_STATE", "", stateVal, (_, lbl) => { stateVal = lbl; });

      $("vhc2UploadRcBtn")?.addEventListener("click", () => openDocUploadModal("REGISTRATION", "Registration Certificate (RC)"));
      $("vhc2SaveRegBtn")?.addEventListener("click", async () => {
        clearErrors();
        const regNoEl = $("vhc2_reg_no"), ownerEl = $("vhc2_owner_name");
        let firstBad = null;
        if (!regNoEl.value.trim()) { setFieldErr(regNoEl, "Current Registration Number is required."); firstBad = firstBad || regNoEl; }
        if (!ownerEl.value.trim()) { setFieldErr(ownerEl, "Registered Owner Name is required."); firstBad = firstBad || ownerEl; }
        if (firstBad) { firstBad.focus(); notify("Please fill all mandatory registration fields.", "warn"); return; }
        try {
          const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/registration`, "POST", {
            registration_number: regNoEl.value.trim(),
            registration_type: $("vhc2_reg_type").value,
            registration_date: $("vhc2_reg_date").value,
            registered_owner_name: ownerEl.value.trim(),
            registering_authority: rtoVal,
            registration_state: stateVal,
            rc_reference: $("vhc2_rc_ref").value.trim(),
            change_reason: $("vhc2_reg_reason").value.trim()
          });
          notify(res.message || "Registration saved.", "success");
          await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
        } catch (e) { notify(e.message || "Could not save registration.", "error"); }
      });
    }

    // ------------------------------------------------------------------
    // 02 · ACQUISITION DOCUMENTS (No financial amounts / GST!)
    // ------------------------------------------------------------------
    function renderAcqPane(pane) {
      const acqs = state.bundle.acquisitions || [];
      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">02</span> Purchase &amp; Acquisition Documents</h2>
              <p class="vhc2-card-sub">Documentary acquisition record linked to the permanent Vehicle Core ID.</p>
            </div>
            <button type="button" class="vhc2-btn is-sm" id="vhc2UploadInvBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>↑ Upload Invoice / Doc</button>
          </div>
          <div class="vhc2-note is-info">
            Documentary record only — purchase amounts, GST, taxes, payment entries, and depreciation are intentionally excluded from VHC-002 and belong in Accounting modules.
          </div>
          <div class="vhc2-grid">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_acq_type">Acquisition Type <span class="vhc2-req">*</span></label>
              <select class="vhc2-select" id="vhc2_acq_type" name="acquisition_type" autocomplete="off">
                <option value="PURCHASE">Purchase</option>
                <option value="LEASE">Lease</option>
                <option value="TRANSFER">Transfer</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_acq_date">Purchase / Acquisition Date <span class="vhc2-req">*</span></label>
              <input class="vhc2-input" type="date" id="vhc2_acq_date" name="acquisition_date" autocomplete="off">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_inv_no">Purchase Invoice Number</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_inv_no" name="invoice_number" autocomplete="off" placeholder="Invoice reference">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_inv_date">Purchase Invoice Date</label>
              <input class="vhc2-input" type="date" id="vhc2_inv_date" name="invoice_date" autocomplete="off">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_seller_name">Seller / Dealer Name</label>
              <input class="vhc2-input" id="vhc2_seller_name" name="seller_supplier_name" autocomplete="off" placeholder="Authorized dealer or seller">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_seller_gstin">Seller GSTIN</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_seller_gstin" name="seller_gstin" maxlength="15" autocomplete="off" placeholder="15-character GSTIN (optional)">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_po_ref">Purchase Order Reference</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_po_ref" name="purchase_order_reference" autocomplete="off" placeholder="PO reference">
            </div>
            <div class="vhc2-field vhc2-span-2">
              <label class="vhc2-label" for="vhc2_acq_remarks">Document Remarks</label>
              <input class="vhc2-input" id="vhc2_acq_remarks" name="acquisition_remarks" autocomplete="off" placeholder="Notes on acquisition documentation">
            </div>
          </div>
          <div class="vhc2-actions">
            <button type="button" class="vhc2-btn is-primary" id="vhc2SaveAcqBtn" ${can("ENTRY") ? "" : "disabled"}>Add Acquisition Document Record</button>
          </div>
        </div>

        <div class="vhc2-card">
          <div class="vhc2-card-head"><h3 class="vhc2-card-title">Acquisition History (${acqs.length})</h3></div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead><tr><th>Type</th><th>Date</th><th>Invoice No.</th><th>Invoice Date</th><th>Seller / Dealer</th><th>Seller GSTIN</th><th>PO Ref</th><th>Remarks</th></tr></thead>
              <tbody>
                ${acqs.length ? acqs.map(a => `
                  <tr>
                    <td><span class="vhc2-pill is-blue">${esc(a.acquisition_type)}</span></td>
                    <td>${fmtDate(a.acquisition_date)}</td>
                    <td class="vhc2-mono">${esc(a.invoice_number || "—")}</td>
                    <td>${fmtDate(a.invoice_date)}</td>
                    <td>${esc(a.seller_supplier_name || "—")}</td>
                    <td class="vhc2-mono">${esc(a.seller_gstin || "—")}</td>
                    <td class="vhc2-mono">${esc(a.purchase_order_reference || "—")}</td>
                    <td>${esc(a.remarks || "—")}</td>
                  </tr>`).join("") : `<tr><td colspan="8">No acquisition document records added yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;

      $("vhc2UploadInvBtn")?.addEventListener("click", () => openDocUploadModal("ACQUISITION", "Purchase Invoice"));
      $("vhc2SaveAcqBtn")?.addEventListener("click", async () => {
        clearErrors();
        const dtEl = $("vhc2_acq_date"), gstEl = $("vhc2_seller_gstin");
        if (!dtEl.value) { setFieldErr(dtEl, "Purchase / Acquisition Date is required."); dtEl.focus(); notify("Purchase / Acquisition Date is required.", "warn"); return; }
        const gst = gstEl.value.trim().toUpperCase();
        if (gst && !/^[0-9A-Z]{15}$/.test(gst)) { setFieldErr(gstEl, "GSTIN must be 15 alphanumeric characters."); gstEl.focus(); notify("Please enter a valid 15-character GSTIN or leave blank.", "warn"); return; }
        try {
          const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/acquisition`, "POST", {
            acquisition_type: $("vhc2_acq_type").value,
            acquisition_date: dtEl.value,
            invoice_number: $("vhc2_inv_no").value.trim(),
            invoice_date: $("vhc2_inv_date").value,
            seller_supplier_name: $("vhc2_seller_name").value.trim(),
            seller_gstin: gst,
            purchase_order_reference: $("vhc2_po_ref").value.trim(),
            remarks: $("vhc2_acq_remarks").value.trim()
          });
          notify(res.message || "Acquisition record saved.", "success");
          await loadVehicleBundle(state.selectedVehicleId);
        } catch (e) { notify(e.message || "Could not save acquisition record.", "error"); }
      });
    }

    // ------------------------------------------------------------------
    // 03 · BODY IDENTITY & CONSTRUCTION (Versioned)
    // ------------------------------------------------------------------
    function renderBodyIdentityPane(pane) {
      const d = state.bodyDraft;
      const cur = currentBody();
      const history = state.bundle.bodyConfigs || [];
      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">03</span> Body Identity &amp; Construction Details</h2>
              <p class="vhc2-card-sub">Body configurations are versioned. Modifying or replacing a body creates a new revision and preserves historical records.</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${cur ? `<span class="vhc2-pill is-blue vhc2-mono">${esc(cur.body_config_code)} · Rev ${cur.revision_no}</span>` : `<span class="vhc2-pill is-warn">New Body Config</span>`}
              <button type="button" class="vhc2-btn is-sm" id="vhc2UploadBodyCertBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>↑ Upload Body Certificate</button>
            </div>
          </div>

          <div class="vhc2-grid">
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2BodyTypeMount-lbl">Body Type <span class="vhc2-req">*</span></span>
              <div id="vhc2BodyTypeMount"></div>
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2BodyMfrMount-lbl">Body Manufacturer / Fabricator</span>
              <div id="vhc2BodyMfrMount"></div>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_model">Body Model</label>
              <input class="vhc2-input" id="vhc2_body_model" name="body_model" autocomplete="off" value="${esc(d.body_model)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_serial">Body Serial Number</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_body_serial" name="body_serial_number" autocomplete="off" value="${esc(d.body_serial_number)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_year">Body Manufacturing Year</label>
              <input class="vhc2-input" type="number" min="1900" max="2100" id="vhc2_body_year" name="body_manufacturing_year" autocomplete="off" value="${esc(d.body_manufacturing_year)}" placeholder="e.g. 2025">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_inst_date">Body Installation Date</label>
              <input class="vhc2-input" type="date" id="vhc2_body_inst_date" name="body_installation_date" autocomplete="off" value="${esc(d.body_installation_date)}">
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2BodyConstMount-lbl">Body Construction Type</span>
              <div id="vhc2BodyConstMount"></div>
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2BodyMatMount-lbl">Body Material</span>
              <div id="vhc2BodyMatMount"></div>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_cert_no">Body Certificate Number</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_body_cert_no" name="body_certificate_number" autocomplete="off" value="${esc(d.body_certificate_number)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_cert_date">Certificate Issue Date</label>
              <input class="vhc2-input" type="date" id="vhc2_body_cert_date" name="certificate_issue_date" autocomplete="off" value="${esc(d.certificate_issue_date)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_body_cert_auth">Certificate Issuing Authority</label>
              <input class="vhc2-input" id="vhc2_body_cert_auth" name="certificate_issuing_authority" autocomplete="off" value="${esc(d.certificate_issuing_authority)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_form22a">Form 22A Reference</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_form22a" name="form_22a_reference" autocomplete="off" value="${esc(d.form_22a_reference)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_type_approval">Type Approval / Homologation Ref</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_type_approval" name="type_approval_reference" autocomplete="off" value="${esc(d.type_approval_reference)}">
            </div>
            <div class="vhc2-field vhc2-span-2">
              <label class="vhc2-label" for="vhc2_body_reason">Revision / Change Reason</label>
              <input class="vhc2-input" id="vhc2_body_reason" name="change_reason" autocomplete="off" value="${esc(d.change_reason)}" placeholder="e.g. Initial body fitment or replacement details">
            </div>
          </div>
          ${renderBodySaveBar()}
        </div>

        <div class="vhc2-card">
          <div class="vhc2-card-head"><h3 class="vhc2-card-title">Body Configuration Revision History (${history.length})</h3></div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead><tr><th>Code</th><th>Rev</th><th>Body Type</th><th>Fabricator</th><th>Capacity</th><th>Hazmat</th><th>Reason</th><th>Status</th></tr></thead>
              <tbody>
                ${history.length ? history.map(h => `
                  <tr>
                    <td class="vhc2-mono"><strong>${esc(h.body_config_code)}</strong></td>
                    <td class="vhc2-mono">v${h.revision_no}</td>
                    <td>${esc(h.body_type_name || "—")}</td>
                    <td>${esc(h.body_manufacturer_name || "—")}</td>
                    <td class="vhc2-mono">${fmtNum(h.internal_capacity_cft)} CFT / ${fmtNum(h.internal_capacity_cbm)} CBM</td>
                    <td><span class="vhc2-pill ${pillClass(h.hazmat_compatibility === "Yes" ? h.hazmat_verification_status : "")}">${esc(h.hazmat_compatibility)}${h.hazmat_compatibility === "Yes" ? " · " + esc(h.hazmat_verification_status) : ""}</span></td>
                    <td>${esc(h.change_reason || "—")}</td>
                    <td><span class="vhc2-pill ${h.is_current ? "is-ok" : ""}">${h.is_current ? "Current" : "Superseded"}</span></td>
                  </tr>`).join("") : `<tr><td colspan="8">No body configuration saved yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;

      mountRefSelect("vhc2BodyTypeMount", "BODY_TYPE", d.body_type_id, d.body_type_name, (id, lbl) => { d.body_type_id = id; d.body_type_name = lbl; });
      mountRefSelect("vhc2BodyMfrMount", "BODY_MANUFACTURER", d.body_manufacturer_id, d.body_manufacturer_name, (id, lbl) => { d.body_manufacturer_id = id; d.body_manufacturer_name = lbl; });
      mountRefSelect("vhc2BodyConstMount", "BODY_CONSTRUCTION_TYPE", d.body_construction_type_id, d.body_construction_type_name, (id, lbl) => { d.body_construction_type_id = id; d.body_construction_type_name = lbl; });
      mountRefSelect("vhc2BodyMatMount", "BODY_MATERIAL", d.body_material_id, d.body_material_name, (id, lbl) => { d.body_material_id = id; d.body_material_name = lbl; });
      $("vhc2UploadBodyCertBtn")?.addEventListener("click", () => openDocUploadModal("BODY_CERTIFICATE", "Body Certificate / Form 22A"));
      wireBodySaveBar();
    }

    function renderBodySaveBar() {
      const cur = currentBody();
      return `
        <div class="vhc2-actions">
          <button type="button" class="vhc2-btn is-primary" data-save-body="new_revision" ${can("EDIT") ? "" : "disabled"}>
            ${cur ? "Save as New Body Revision (v" + ((Number(cur.revision_no) || 1) + 1) + ")" : "Save Body Configuration"}
          </button>
          ${cur ? `<button type="button" class="vhc2-btn" data-save-body="update_current" ${can("EDIT") ? "" : "disabled"}>Update Current Revision (v${cur.revision_no})</button>` : ""}
          <span class="vhc2-hint">CFT &amp; CBM are recalculated authoritatively on the server every save.</span>
        </div>`;
    }

    function wireBodySaveBar() {
      host.querySelectorAll("[data-save-body]").forEach(btn => {
        btn.addEventListener("click", () => saveBodyConfig(btn.dataset.saveBody));
      });
    }

    async function saveBodyConfig(saveMode) {
      syncDraftInputsIfVisible();
      clearErrors();
      const d = state.bodyDraft;
      if (!d.body_type_id && !d.body_type_name) {
        state.subTab = "body";
        renderSubtabs();
        renderActivePane();
        setFieldErr(host.querySelector("#vhc2BodyTypeMount"), "Body Type is required.");
        notify("Please select Body Type in Section 03 before saving.", "warn");
        return;
      }
      if (d.capacity_mode !== "COMPARTMENT" && (!Number(d.internal_length) || !Number(d.internal_width) || !Number(d.internal_height))) {
        state.subTab = "dims";
        renderSubtabs();
        renderActivePane();
        const lEl = $("vhc2_int_l"), wEl = $("vhc2_int_w"), hEl = $("vhc2_int_h");
        if (!Number(d.internal_length)) setFieldErr(lEl, "Required");
        if (!Number(d.internal_width)) setFieldErr(wEl, "Required");
        if (!Number(d.internal_height)) setFieldErr(hEl, "Required");
        notify("Enter Internal Length, Width, and Height in Section 04 (or switch to Compartment-Wise mode).", "warn");
        return;
      }
      try {
        const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/body`, "POST", {
          ...d,
          save_mode: saveMode
        });
        notify(res.message || "Body configuration saved.", "success");
        await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
      } catch (e) {
        notify(e.message || "Could not save body configuration.", "error");
      }
    }

    // ------------------------------------------------------------------
    // 04 · DIMENSIONS & AUTOMATIC CAPACITY CALCULATION
    // ------------------------------------------------------------------
    function renderDimsPane(pane) {
      const d = state.bodyDraft;
      const vol = computeDraftVolume();

      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">04</span> Body Dimensions &amp; Automatic Capacity Calculation</h2>
              <p class="vhc2-card-sub">Internal CFT and CBM are calculated automatically from dimensions or compartments — manual editing is disabled.</p>
            </div>
            <div class="vhc2-mode-toggle" role="group" aria-label="Capacity calculation mode">
              <button type="button" class="vhc2-mode-btn ${d.capacity_mode === "RECTANGULAR" ? "is-active" : ""}" data-cap-mode="RECTANGULAR">Rectangular Body</button>
              <button type="button" class="vhc2-mode-btn ${d.capacity_mode === "COMPARTMENT" ? "is-active" : ""}" data-cap-mode="COMPARTMENT">Compartment / Tanker</button>
            </div>
          </div>

          <div class="vhc2-cap-banner">
            <div class="vhc2-cap-card">
              <span class="vhc2-cap-lbl">Calculated Capacity (CFT)</span>
              <div class="vhc2-cap-val" id="vhc2LiveCft">${fmtNum(vol.cft)}</div>
              <span class="vhc2-cap-sub">Cubic Feet · Auto-calculated (Read-only)</span>
            </div>
            <div class="vhc2-cap-card">
              <span class="vhc2-cap-lbl">Calculated Capacity (CBM)</span>
              <div class="vhc2-cap-val" id="vhc2LiveCbm">${fmtNum(vol.cbm)}</div>
              <span class="vhc2-cap-sub">Cubic Metres · Auto-calculated (Read-only)</span>
            </div>
          </div>

          <div class="vhc2-grid-4" style="margin-bottom:14px;">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_dim_unit">Dimension Unit</label>
              <select class="vhc2-select" id="vhc2_dim_unit" name="dimension_unit" autocomplete="off">
                <option value="Feet" ${d.dimension_unit === "Feet" ? "selected" : ""}>Feet</option>
                <option value="Inch" ${d.dimension_unit === "Inch" ? "selected" : ""}>Inch</option>
                <option value="Metre" ${d.dimension_unit === "Metre" ? "selected" : ""}>Metre</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_int_l">Internal Length ${d.capacity_mode === "RECTANGULAR" ? '<span class="vhc2-req">*</span>' : ""}</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_int_l" name="internal_length" autocomplete="off" value="${esc(d.internal_length)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_int_w">Internal Width ${d.capacity_mode === "RECTANGULAR" ? '<span class="vhc2-req">*</span>' : ""}</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_int_w" name="internal_width" autocomplete="off" value="${esc(d.internal_width)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_int_h">Internal Height ${d.capacity_mode === "RECTANGULAR" ? '<span class="vhc2-req">*</span>' : ""}</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_int_h" name="internal_height" autocomplete="off" value="${esc(d.internal_height)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_cap_ro_cft">Auto CFT (Locked)</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_cap_ro_cft" name="calculated_cft" readonly value="${fmtNum(vol.cft)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_ext_l">External Length</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_ext_l" name="external_length" autocomplete="off" value="${esc(d.external_length)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_ext_w">External Width</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_ext_w" name="external_width" autocomplete="off" value="${esc(d.external_width)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_ext_h">External Height</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_ext_h" name="external_height" autocomplete="off" value="${esc(d.external_height)}">
            </div>
          </div>

          <div id="vhc2CompSection" ${d.capacity_mode === "COMPARTMENT" ? "" : "hidden"}>
            <div class="vhc2-card-head" style="padding-top:10px;border-top:1px solid var(--v-line-soft);">
              <div>
                <h3 class="vhc2-card-title">Compartment-Wise Capacity Breakdown</h3>
                <p class="vhc2-card-sub">Supports Rectangular, Cylindrical, Elliptical, Tank, and Irregular compartments (litres auto-convert to CFT/CBM).</p>
              </div>
              <button type="button" class="vhc2-btn is-sm is-blue" id="vhc2AddCompBtn">+ Add Compartment</button>
            </div>
            <div class="vhc2-table-wrap">
              <table class="vhc2-table">
                <thead>
                  <tr><th>#</th><th>Label</th><th>Shape</th><th>Unit</th><th>Length</th><th>Width</th><th>Height</th><th>Diameter</th><th>Litres</th><th>CFT</th><th>CBM</th><th></th></tr>
                </thead>
                <tbody id="vhc2CompRows"></tbody>
              </table>
            </div>
          </div>

          ${renderBodySaveBar()}
        </div>
      `;

      const refreshLive = () => {
        syncDraftInputsIfVisible();
        const v = computeDraftVolume();
        if ($("vhc2LiveCft")) $("vhc2LiveCft").textContent = fmtNum(v.cft);
        if ($("vhc2LiveCbm")) $("vhc2LiveCbm").textContent = fmtNum(v.cbm);
        if ($("vhc2_cap_ro_cft")) $("vhc2_cap_ro_cft").value = fmtNum(v.cft);
      };

      const renderCompRows = () => {
        const tbody = $("vhc2CompRows");
        if (!tbody) return;
        if (!d.compartments.length) {
          d.compartments.push({ compartment_label: "Compartment 1", shape_type: "Rectangular", dimension_unit: d.dimension_unit, length_val: "", width_val: "", height_val: "", diameter_val: "", declared_litres: "", remarks: "" });
        }
        tbody.innerHTML = d.compartments.map((c, idx) => {
          const v = calcCompVol({ ...c, dimension_unit: c.dimension_unit || d.dimension_unit });
          return `
            <tr data-comp-idx="${idx}">
              <td class="vhc2-mono">${idx + 1}</td>
              <td><input class="vhc2-input" id="vhc2_cl_${idx}" name="comp_label_${idx}" autocomplete="off" data-ck="compartment_label" value="${esc(c.compartment_label)}"></td>
              <td>
                <select class="vhc2-select" id="vhc2_cs_${idx}" name="comp_shape_${idx}" autocomplete="off" data-ck="shape_type">
                  ${["Rectangular", "Cylindrical", "Elliptical", "Tank", "Irregular"].map(s => `<option value="${s}" ${c.shape_type === s ? "selected" : ""}>${s}</option>`).join("")}
                </select>
              </td>
              <td>
                <select class="vhc2-select" id="vhc2_cu_${idx}" name="comp_unit_${idx}" autocomplete="off" data-ck="dimension_unit">
                  ${["Feet", "Inch", "Metre"].map(u => `<option value="${u}" ${(c.dimension_unit || d.dimension_unit) === u ? "selected" : ""}>${u}</option>`).join("")}
                </select>
              </td>
              <td><input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_clen_${idx}" name="comp_len_${idx}" autocomplete="off" data-ck="length_val" value="${esc(c.length_val)}"></td>
              <td><input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_cw_${idx}" name="comp_wid_${idx}" autocomplete="off" data-ck="width_val" value="${esc(c.width_val)}"></td>
              <td><input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_ch_${idx}" name="comp_ht_${idx}" autocomplete="off" data-ck="height_val" value="${esc(c.height_val)}"></td>
              <td><input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_cd_${idx}" name="comp_dia_${idx}" autocomplete="off" data-ck="diameter_val" value="${esc(c.diameter_val)}"></td>
              <td><input class="vhc2-input vhc2-mono" type="number" step="0.01" min="0" id="vhc2_clit_${idx}" name="comp_lit_${idx}" autocomplete="off" data-ck="declared_litres" value="${esc(c.declared_litres)}"></td>
              <td class="vhc2-mono" data-c-cft="${idx}"><strong>${fmtNum(v.cft)}</strong></td>
              <td class="vhc2-mono" data-c-cbm="${idx}"><strong>${fmtNum(v.cbm)}</strong></td>
              <td><button type="button" class="vhc2-btn is-sm is-danger" data-del-comp="${idx}" aria-label="Remove compartment">×</button></td>
            </tr>`;
        }).join("");

        tbody.querySelectorAll("[data-ck]").forEach(inp => {
          const onUpd = () => {
            const idx = Number(inp.closest("tr").dataset.compIdx);
            const k = inp.dataset.ck;
            d.compartments[idx][k] = inp.value;
            const v = calcCompVol({ ...d.compartments[idx], dimension_unit: d.compartments[idx].dimension_unit || d.dimension_unit });
            const cftCell = tbody.querySelector(`[data-c-cft="${idx}"] strong`);
            const cbmCell = tbody.querySelector(`[data-c-cbm="${idx}"] strong`);
            if (cftCell) cftCell.textContent = fmtNum(v.cft);
            if (cbmCell) cbmCell.textContent = fmtNum(v.cbm);
            refreshLive();
          };
          inp.addEventListener("input", onUpd);
          inp.addEventListener("change", onUpd);
        });
        tbody.querySelectorAll("[data-del-comp]").forEach(btn => {
          btn.addEventListener("click", () => {
            d.compartments.splice(Number(btn.dataset.delComp), 1);
            renderCompRows();
            refreshLive();
          });
        });
      };

      host.querySelectorAll("[data-cap-mode]").forEach(btn => {
        btn.addEventListener("click", () => {
          syncDraftInputsIfVisible();
          d.capacity_mode = btn.dataset.capMode;
          renderDimsPane(pane);
        });
      });
      ["vhc2_dim_unit", "vhc2_int_l", "vhc2_int_w", "vhc2_int_h"].forEach(id => {
        const el = $(id);
        el?.addEventListener("input", refreshLive);
        el?.addEventListener("change", refreshLive);
      });
      $("vhc2AddCompBtn")?.addEventListener("click", () => {
        d.compartments.push({ compartment_label: `Compartment ${d.compartments.length + 1}`, shape_type: "Rectangular", dimension_unit: d.dimension_unit, length_val: "", width_val: "", height_val: "", diameter_val: "", declared_litres: "", remarks: "" });
        renderCompRows();
        refreshLive();
      });

      if (d.capacity_mode === "COMPARTMENT") renderCompRows();
      wireBodySaveBar();
    }

    // ------------------------------------------------------------------
    // 05 · BODY CONFIGURATION & FUNCTIONALITY
    // ------------------------------------------------------------------
    function renderConfigPane(pane) {
      const d = state.bodyDraft;
      const ynOpts = ["Yes", "No", "Not Applicable"];
      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">05</span> Body Configuration &amp; Functionality</h2>
              <p class="vhc2-card-sub">Operational loading, unloading, door layout, refrigeration, hydraulic and special equipment details.</p>
            </div>
          </div>
          <div class="vhc2-grid">
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2LoadMount-lbl">Loading Arrangement</span>
              <div id="vhc2LoadMount"></div>
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2UnloadMount-lbl">Unloading Arrangement</span>
              <div id="vhc2UnloadMount"></div>
            </div>
            <div class="vhc2-field">
              <span class="vhc2-label" id="vhc2DoorMount-lbl">Door Configuration</span>
              <div id="vhc2DoorMount"></div>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_comp_count">Number of Compartments</label>
              <input class="vhc2-input vhc2-mono" type="number" min="1" step="1" id="vhc2_comp_count" name="compartment_count" autocomplete="off" value="${esc(d.compartment_count)}" placeholder="Auto from rows if compartment mode">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_hydraulic">Hydraulic System</label>
              <select class="vhc2-select" id="vhc2_hydraulic" name="hydraulic_system" autocomplete="off">
                ${ynOpts.map(o => `<option value="${o}" ${d.hydraulic_system === o ? "selected" : ""}>${o}</option>`).join("")}
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_refrig">Refrigeration System</label>
              <select class="vhc2-select" id="vhc2_refrig" name="refrigeration_system" autocomplete="off">
                ${ynOpts.map(o => `<option value="${o}" ${d.refrigeration_system === o ? "selected" : ""}>${o}</option>`).join("")}
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_temp_ctrl">Temperature Control</label>
              <select class="vhc2-select" id="vhc2_temp_ctrl" name="temperature_control" autocomplete="off">
                <option value="Not Applicable" ${d.temperature_control === "Not Applicable" ? "selected" : ""}>Not Applicable</option>
                <option value="Applicable" ${d.temperature_control === "Applicable" ? "selected" : ""}>Applicable</option>
              </select>
            </div>
            <div class="vhc2-field vhc2-span-2">
              <label class="vhc2-label" for="vhc2_special_eq">Special Body Equipment</label>
              <input class="vhc2-input" id="vhc2_special_eq" name="special_body_equipment" autocomplete="off" value="${esc(d.special_body_equipment)}" placeholder="e.g. Tail-lift, crane, pneumatic blower, vent valves">
            </div>
            <div class="vhc2-field vhc2-span-3">
              <label class="vhc2-label" for="vhc2_cfg_remarks">Configuration Remarks</label>
              <textarea class="vhc2-textarea" id="vhc2_cfg_remarks" name="body_configuration_remarks" autocomplete="off">${esc(d.body_configuration_remarks)}</textarea>
            </div>
          </div>
          ${renderBodySaveBar()}
        </div>
      `;

      mountRefSelect("vhc2LoadMount", "LOADING_ARRANGEMENT", d.loading_arrangement_id, d.loading_arrangement_name, (id, lbl) => { d.loading_arrangement_id = id; d.loading_arrangement_name = lbl; });
      mountRefSelect("vhc2UnloadMount", "UNLOADING_ARRANGEMENT", d.unloading_arrangement_id, d.unloading_arrangement_name, (id, lbl) => { d.unloading_arrangement_id = id; d.unloading_arrangement_name = lbl; });
      mountRefSelect("vhc2DoorMount", "DOOR_CONFIGURATION", d.door_configuration_id, d.door_configuration_name, (id, lbl) => { d.door_configuration_id = id; d.door_configuration_name = lbl; });
      wireBodySaveBar();
    }

    // ------------------------------------------------------------------
    // 06 · HAZARDOUS GOODS COMPATIBILITY (Never Auto-Approved!)
    // ------------------------------------------------------------------
    function renderHazmatPane(pane) {
      const d = state.bodyDraft;
      const cur = currentBody();
      const showHaz = d.hazmat_compatibility !== "No";

      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">06</span> Hazardous Goods Compatibility</h2>
              <p class="vhc2-card-sub">Conditional statutory section. Defaults to No and requires explicit manual verification.</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <span class="vhc2-pill ${pillClass(d.hazmat_verification_status)}">Verification: ${esc(d.hazmat_verification_status || "Pending")}</span>
              <button type="button" class="vhc2-btn is-sm" id="vhc2UploadHazBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>↑ Upload Hazmat Cert</button>
            </div>
          </div>

          <div class="vhc2-note is-warn">
            Important: Hazardous Goods compatibility is <strong>never auto-approved</strong> — even for Tankers or Containers. Saving body changes resets hazmat verification to <strong>Pending</strong> until manually verified by an authorised verifier.
          </div>

          <div class="vhc2-grid">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_haz_compat">Hazmat Compatible?</label>
              <select class="vhc2-select" id="vhc2_haz_compat" name="hazmat_compatibility" autocomplete="off">
                <option value="No" ${d.hazmat_compatibility === "No" ? "selected" : ""}>No</option>
                <option value="Yes" ${d.hazmat_compatibility === "Yes" ? "selected" : ""}>Yes</option>
                <option value="Subject to Approval" ${d.hazmat_compatibility === "Subject to Approval" ? "selected" : ""}>Subject to Approval</option>
              </select>
            </div>
          </div>

          <div id="vhc2HazDetails" style="margin-top:14px;" ${showHaz ? "" : "hidden"}>
            <div class="vhc2-grid">
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_un_no">UN Number</label>
                <input class="vhc2-input vhc2-mono" id="vhc2_un_no" name="un_number" autocomplete="off" value="${esc(d.un_number)}" placeholder="e.g. UN1203">
              </div>
              <div class="vhc2-field vhc2-span-2">
                <label class="vhc2-label" for="vhc2_un_name">Proper Shipping Name</label>
                <input class="vhc2-input" id="vhc2_un_name" name="un_proper_shipping_name" autocomplete="off" value="${esc(d.un_proper_shipping_name)}" placeholder="Official shipping name">
              </div>
              <div class="vhc2-field">
                <span class="vhc2-label" id="vhc2HazClassMount-lbl">Hazard Class / Division</span>
                <div id="vhc2HazClassMount"></div>
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_sub_risk">Subsidiary Risk</label>
                <input class="vhc2-input" id="vhc2_sub_risk" name="subsidiary_risk" autocomplete="off" value="${esc(d.subsidiary_risk)}">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_pack_grp">Packing Group</label>
                <select class="vhc2-select" id="vhc2_pack_grp" name="packing_group" autocomplete="off">
                  <option value="">Select…</option>
                  <option value="I" ${d.packing_group === "I" ? "selected" : ""}>Group I (High Danger)</option>
                  <option value="II" ${d.packing_group === "II" ? "selected" : ""}>Group II (Medium Danger)</option>
                  <option value="III" ${d.packing_group === "III" ? "selected" : ""}>Group III (Low Danger)</option>
                </select>
              </div>
              <div class="vhc2-field">
                <span class="vhc2-label" id="vhc2HazMatMount-lbl">Permitted Hazmat Material</span>
                <div id="vhc2HazMatMount"></div>
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_tank_mat">Tank Material / Lining</label>
                <input class="vhc2-input" id="vhc2_tank_mat" name="tank_material_lining" autocomplete="off" value="${esc(d.tank_material_lining)}">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_tank_ref">Tank Design Reference</label>
                <input class="vhc2-input vhc2-mono" id="vhc2_tank_ref" name="tank_design_reference" autocomplete="off" value="${esc(d.tank_design_reference)}">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_haz_cert_no">Approval Certificate No.</label>
                <input class="vhc2-input vhc2-mono" id="vhc2_haz_cert_no" name="hazmat_approval_number" autocomplete="off" value="${esc(d.hazmat_approval_number)}">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_haz_auth">Issuing Authority</label>
                <input class="vhc2-input" id="vhc2_haz_auth" name="hazmat_issuing_authority" autocomplete="off" value="${esc(d.hazmat_issuing_authority)}" placeholder="e.g. PESO / CCOE">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_haz_valid">Certificate Validity</label>
                <input class="vhc2-input" type="date" id="vhc2_haz_valid" name="hazmat_certificate_validity" autocomplete="off" value="${esc(d.hazmat_certificate_validity)}">
              </div>
              <div class="vhc2-field vhc2-span-3">
                <label class="vhc2-label" for="vhc2_haz_remarks">Hazmat Remarks</label>
                <textarea class="vhc2-textarea" id="vhc2_haz_remarks" name="hazmat_remarks" autocomplete="off">${esc(d.hazmat_remarks)}</textarea>
              </div>
            </div>
          </div>

          ${renderBodySaveBar()}

          ${cur ? `
          <div class="vhc2-actions" style="background:#f8fafc;padding:12px 14px;border-radius:10px;border:1px solid var(--v-line-soft);">
            <strong style="font-size:12.5px;">Authorised Verifier Action:</strong>
            <input class="vhc2-input" style="flex:1 1 220px;max-width:360px;" id="vhc2_haz_ver_remarks" name="hazmat_verify_remarks" autocomplete="off" placeholder="Verification remarks...">
            <button type="button" class="vhc2-btn is-sm is-ok" id="vhc2HazVerifyBtn" ${can("VERIFY") ? "" : "disabled"}>✓ Mark Verified</button>
            <button type="button" class="vhc2-btn is-sm is-danger" id="vhc2HazRejectBtn" ${can("VERIFY") ? "" : "disabled"}>✕ Mark Rejected</button>
          </div>` : ""}
        </div>
      `;

      $("vhc2_haz_compat")?.addEventListener("change", e => {
        syncDraftInputsIfVisible();
        d.hazmat_compatibility = e.target.value;
        renderHazmatPane(pane);
      });
      if (showHaz) {
        mountRefSelect("vhc2HazClassMount", "HAZARD_CLASS", d.hazard_class_id, d.hazard_class_name, (id, lbl) => { d.hazard_class_id = id; d.hazard_class_name = lbl; });
        mountRefSelect("vhc2HazMatMount", "HAZMAT_GOODS", d.permitted_hazmat_id, d.permitted_hazmat_name, (id, lbl) => { d.permitted_hazmat_id = id; d.permitted_hazmat_name = lbl; });
      }
      $("vhc2UploadHazBtn")?.addEventListener("click", () => openDocUploadModal("HAZMAT", "Hazmat Approval Certificate"));
      wireBodySaveBar();

      const sendHazVer = async status => {
        const verifyBtn = status === "Verified" ? $("vhc2HazVerifyBtn") : $("vhc2HazRejectBtn");
        if (!verifyBtn || verifyBtn.disabled) return;
        verifyBtn.disabled = true;
        const oldLabel = verifyBtn.textContent;
        verifyBtn.textContent = "Saving…";
        try {
          const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/hazmat-verify`, "POST", {
            status,
            remarks: $("vhc2_haz_ver_remarks")?.value.trim() || ""
          });
          notify(res.message || `Hazmat marked ${status}.`, status === "Verified" ? "success" : "warn");
          await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
        } catch (e) {
          notify(e.message || "Could not update hazmat verification.", "error");
        } finally {
          if (verifyBtn.isConnected) {
            verifyBtn.disabled = false;
            verifyBtn.textContent = oldLabel;
          }
        }
      };
      $("vhc2HazVerifyBtn")?.addEventListener("click", () => sendHazVer("Verified"));
      $("vhc2HazRejectBtn")?.addEventListener("click", () => sendHazVer("Rejected"));
    }

    // ------------------------------------------------------------------
    // 07 · PHYSICAL BODY INSPECTION (Separate Measured vs Certificate)
    // ------------------------------------------------------------------
    function renderInspectionPane(pane) {
      const cur = currentBody();
      const insps = state.bundle.inspections || [];
      const prev = latestInsp();
      const certCft = Number(cur?.internal_capacity_cft) || 0;
      const certCbm = Number(cur?.internal_capacity_cbm) || 0;
      const initMeasUnit = cur?.dimension_unit || "Feet";

      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">07</span> Physical Body Inspection</h2>
              <p class="vhc2-card-sub">Log independent physical measurements and compare them side-by-side against certificate-declared dimensions.</p>
            </div>
            <button type="button" class="vhc2-btn is-sm" id="vhc2UploadInspBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>↑ Upload Inspection Photo / Doc</button>
          </div>

          <div class="vhc2-compare-grid">
            <div class="vhc2-compare-box is-cert">
              <h4>Certificate-Declared Dimensions (${esc(cur?.dimension_unit || "—")})</h4>
              <div class="vhc2-compare-vals">
                <div><span>Int. L × W × H</span><strong>${cur ? `${fmtNum(cur.internal_length, 2)} × ${fmtNum(cur.internal_width, 2)} × ${fmtNum(cur.internal_height, 2)}` : "—"}</strong></div>
                <div><span>Cert. CFT</span><strong>${cur ? fmtNum(certCft) : "—"}</strong></div>
                <div><span>Cert. CBM</span><strong>${cur ? fmtNum(certCbm) : "—"}</strong></div>
              </div>
            </div>
            <div class="vhc2-compare-box is-phys">
              <h4>Physically Measured (Live Comparison)</h4>
              <div class="vhc2-compare-vals">
                <div><span>Meas. CFT</span><strong id="vhc2MeasCftLive">—</strong></div>
                <div><span>Meas. CBM</span><strong id="vhc2MeasCbmLive">—</strong></div>
                <div><span>CFT Variance</span><strong id="vhc2MeasDiffLive">—</strong></div>
              </div>
            </div>
          </div>

          <div class="vhc2-grid-4" style="margin-bottom:14px;">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_insp_date">Inspection Date <span class="vhc2-req">*</span></label>
              <input class="vhc2-input" type="date" id="vhc2_insp_date" name="inspection_date" autocomplete="off" value="${new Date().toISOString().slice(0, 10)}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_insp_loc">Inspection Location</label>
              <input class="vhc2-input" id="vhc2_insp_loc" name="inspection_location" autocomplete="off" placeholder="Yard / Depot / Workshop">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_insp_name">Inspector Name</label>
              <input class="vhc2-input" id="vhc2_insp_name" name="inspector_name" autocomplete="off">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_insp_empid">Inspector Employee ID</label>
              <input class="vhc2-input vhc2-mono" id="vhc2_insp_empid" name="inspector_employee_id" autocomplete="off">
            </div>
          </div>

          <h3 class="vhc2-card-title" style="font-size:13.5px;margin-bottom:10px;">Physically Measured Dimensions</h3>
          <div class="vhc2-grid-4" style="margin-bottom:16px;">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_unit">Measured Unit</label>
              <select class="vhc2-select" id="vhc2_m_unit" name="measured_unit" autocomplete="off">
                ${["Feet", "Inch", "Metre"].map(u => `<option value="${u}" ${u === initMeasUnit ? "selected" : ""}>${u}</option>`).join("")}
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_il">Measured Int. Length</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_il" name="measured_internal_length" autocomplete="off" value="${esc(prev?.measured_internal_length ?? "")}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_iw">Measured Int. Width</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_iw" name="measured_internal_width" autocomplete="off" value="${esc(prev?.measured_internal_width ?? "")}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_ih">Measured Int. Height</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_ih" name="measured_internal_height" autocomplete="off" value="${esc(prev?.measured_internal_height ?? "")}">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_res">Inspection Result <span class="vhc2-req">*</span></label>
              <select class="vhc2-select" id="vhc2_m_res" name="inspection_result" autocomplete="off">
                <option value="Pending">Pending</option>
                <option value="Pass">Pass</option>
                <option value="Fail">Fail</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_el">Measured Ext. Length</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_el" name="measured_external_length" autocomplete="off">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_ew">Measured Ext. Width</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_ew" name="measured_external_width" autocomplete="off">
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_m_eh">Measured Ext. Height</label>
              <input class="vhc2-input vhc2-mono" type="number" step="0.001" min="0" id="vhc2_m_eh" name="measured_external_height" autocomplete="off">
            </div>
          </div>

          <h3 class="vhc2-card-title" style="font-size:13.5px;margin-bottom:10px;">14-Item Physical Inspection Checklist</h3>
          <div class="vhc2-checklist-grid" style="margin-bottom:14px;">
            ${CHECKLIST_ITEMS.map(([key, label]) => `
              <div class="vhc2-check-row">
                <label for="vhc2_chk_${key}">${esc(label)}</label>
                <select class="vhc2-select" id="vhc2_chk_${key}" name="${key}" autocomplete="off">
                  <option value="Pending">Pending</option>
                  <option value="Pass">Pass</option>
                  <option value="Fail">Fail</option>
                  <option value="Not Applicable">Not Applicable</option>
                </select>
              </div>
            `).join("")}
          </div>

          <div class="vhc2-field">
            <label class="vhc2-label" for="vhc2_insp_remarks">Inspection Remarks</label>
            <textarea class="vhc2-textarea" id="vhc2_insp_remarks" name="inspection_remarks" autocomplete="off" placeholder="Observations, variance explanation, or repair notes"></textarea>
          </div>
          <div class="vhc2-actions">
            <button type="button" class="vhc2-btn is-primary" id="vhc2SaveInspBtn" ${can("ENTRY") ? "" : "disabled"}>Record Physical Inspection</button>
          </div>
        </div>

        <div class="vhc2-card">
          <div class="vhc2-card-head"><h3 class="vhc2-card-title">Inspection History (${insps.length})</h3></div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead><tr><th>Code</th><th>Date</th><th>Inspector</th><th>Location</th><th>Measured CFT / CBM</th><th>Result</th><th>Remarks</th></tr></thead>
              <tbody>
                ${insps.length ? insps.map(i => `
                  <tr>
                    <td class="vhc2-mono"><strong>${esc(i.inspection_code)}</strong></td>
                    <td>${fmtDate(i.inspection_date)}</td>
                    <td>${esc(i.inspector_name || "—")}${i.inspector_employee_id ? ` <small class="vhc2-mono">(${esc(i.inspector_employee_id)})</small>` : ""}</td>
                    <td>${esc(i.inspection_location || "—")}</td>
                    <td class="vhc2-mono">${fmtNum(i.measured_capacity_cft)} CFT / ${fmtNum(i.measured_capacity_cbm)} CBM</td>
                    <td><span class="vhc2-pill ${pillClass(i.inspection_result)}">${esc(i.inspection_result)}</span></td>
                    <td>${esc(i.inspection_remarks || "—")}</td>
                  </tr>`).join("") : `<tr><td colspan="7">No inspections logged yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;

      const updateLiveMeas = () => {
        const vol = calcRectVol(Number($("vhc2_m_il").value), Number($("vhc2_m_iw").value), Number($("vhc2_m_ih").value), $("vhc2_m_unit").value);
        $("vhc2MeasCftLive").textContent = vol.cft > 0 ? fmtNum(vol.cft) : "—";
        $("vhc2MeasCbmLive").textContent = vol.cbm > 0 ? fmtNum(vol.cbm) : "—";
        if (vol.cft > 0 && certCft > 0) {
          const diff = round3(vol.cft - certCft);
          $("vhc2MeasDiffLive").textContent = (diff > 0 ? "+" : "") + diff.toFixed(3);
          $("vhc2MeasDiffLive").style.color = Math.abs(diff) <= 0.5 ? "var(--v-ok)" : "var(--v-danger)";
        } else {
          $("vhc2MeasDiffLive").textContent = "—";
          $("vhc2MeasDiffLive").style.color = "";
        }
      };
      ["vhc2_m_unit", "vhc2_m_il", "vhc2_m_iw", "vhc2_m_ih"].forEach(id => {
        $(id)?.addEventListener("input", updateLiveMeas);
        $(id)?.addEventListener("change", updateLiveMeas);
      });
      updateLiveMeas();

      $("vhc2UploadInspBtn")?.addEventListener("click", () => openDocUploadModal("INSPECTION_PHOTO", "Inspection Photo"));
      $("vhc2SaveInspBtn")?.addEventListener("click", async () => {
        clearErrors();
        const dtEl = $("vhc2_insp_date");
        if (!dtEl.value) { setFieldErr(dtEl, "Inspection Date is required."); dtEl.focus(); notify("Inspection Date is required.", "warn"); return; }
        const payload = {
          inspection_date: dtEl.value,
          inspection_location: $("vhc2_insp_loc").value.trim(),
          inspector_name: $("vhc2_insp_name").value.trim(),
          inspector_employee_id: $("vhc2_insp_empid").value.trim(),
          measured_unit: $("vhc2_m_unit").value,
          measured_internal_length: $("vhc2_m_il").value,
          measured_internal_width: $("vhc2_m_iw").value,
          measured_internal_height: $("vhc2_m_ih").value,
          measured_external_length: $("vhc2_m_el").value,
          measured_external_width: $("vhc2_m_ew").value,
          measured_external_height: $("vhc2_m_eh").value,
          inspection_result: $("vhc2_m_res").value,
          inspection_remarks: $("vhc2_insp_remarks").value.trim()
        };
        CHECKLIST_ITEMS.forEach(([k]) => { payload[k] = $("vhc2_chk_" + k).value; });
        try {
          const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/inspection`, "POST", payload);
          notify(res.message || "Physical inspection recorded.", "success");
          await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
        } catch (e) { notify(e.message || "Could not record inspection.", "error"); }
      });
    }

    // ------------------------------------------------------------------
    // 08 · DOCUMENTS & FINAL APPROVAL
    // ------------------------------------------------------------------
    function renderDocsApprovalPane(pane) {
      const docs = state.bundle.documents || [];
      const g = state.bundle.governance || {};
      const cur = currentBody();

      const gateBody = Boolean(cur);
      const gateInsp = g.physical_inspection_status === "Pass";
      const gateDocs = g.document_verification_status === "Verified";
      const gateHaz = !cur || cur.hazmat_compatibility !== "Yes" || cur.hazmat_verification_status === "Verified";
      const allReady = gateBody && gateInsp && gateDocs && gateHaz;

      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">08</span> Document Register &amp; Verification</h2>
              <p class="vhc2-card-sub">Every attachment receives a unique Document ID. Allowed formats: PDF, JPG, PNG (max 5 MB).</p>
            </div>
            <button type="button" class="vhc2-btn is-primary is-sm" id="vhc2OpenUploadModalBtn" ${can("UPLOAD_DOC") ? "" : "disabled"}>+ Upload Document</button>
          </div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead>
                <tr><th>Doc ID</th><th>Category</th><th>Name / File</th><th>Copy Type</th><th>Status</th><th>Uploaded</th><th>Verified / Rejection Reason</th><th>Actions</th></tr>
              </thead>
              <tbody>
                ${docs.length ? docs.map(doc => `
                  <tr>
                    <td class="vhc2-mono"><strong>${esc(doc.document_code)}</strong></td>
                    <td><span class="vhc2-pill is-blue">${esc(doc.document_category)}</span></td>
                    <td>
                      <strong>${esc(doc.document_name)}</strong><br>
                      <small style="color:var(--v-soft);">${esc(doc.original_filename)} · ${fmtBytes(doc.file_size_bytes)}</small>
                    </td>
                    <td>${esc(String(doc.copy_type || "").replace(/_/g, " "))}</td>
                    <td><span class="vhc2-pill ${pillClass(doc.verification_status)}">${esc(doc.verification_status)}</span></td>
                    <td><small>${esc(doc.uploaded_by_name || "—")}<br>${fmtDateTime(doc.uploaded_at)}</small></td>
                    <td>
                      <small>
                        ${doc.verification_status === "REJECTED" ? `<strong style="color:var(--v-danger);">Reason: ${esc(doc.rejection_reason || "—")}</strong>` : esc(doc.verification_remarks || "—")}
                        ${doc.verified_by_name ? `<br>${esc(doc.verified_by_name)} · ${fmtDateTime(doc.verified_at)}` : ""}
                      </small>
                    </td>
                    <td>
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <button type="button" class="vhc2-btn is-sm" data-dl-doc="${esc(doc.document_id)}">↓ Download</button>
                        <button type="button" class="vhc2-btn is-sm is-ok" data-ver-doc="${esc(doc.document_id)}" data-ver-status="VERIFIED" ${can("VERIFY") ? "" : "disabled"}>Verify</button>
                        <button type="button" class="vhc2-btn is-sm is-danger" data-rej-doc="${esc(doc.document_id)}" ${can("VERIFY") ? "" : "disabled"}>Reject</button>
                      </div>
                    </td>
                  </tr>`).join("") : `<tr><td colspan="8">No documents uploaded yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title">Final Verification &amp; Approval Gate</h2>
              <p class="vhc2-card-sub">Final approval is blocked until all mandatory verification gates pass.</p>
            </div>
            <span class="vhc2-pill ${pillClass(g.approval_status || "Pending")}">Current: ${esc(g.approval_status || "Pending")}</span>
          </div>

          <div class="vhc2-gates">
            <div class="vhc2-gate ${gateBody ? "is-ok" : "is-fail"}">
              <span class="vhc2-gate-dot">${gateBody ? "✓" : "!"}</span>
              <div><strong>Body Configuration</strong><small>${gateBody ? esc(cur.body_config_code + " Rev " + cur.revision_no) : "Not saved yet"}</small></div>
            </div>
            <div class="vhc2-gate ${gateInsp ? "is-ok" : "is-fail"}">
              <span class="vhc2-gate-dot">${gateInsp ? "✓" : "!"}</span>
              <div><strong>Physical Inspection</strong><small>${esc(g.physical_inspection_status || "Pending")} (must be Pass)</small></div>
            </div>
            <div class="vhc2-gate ${gateDocs ? "is-ok" : "is-fail"}">
              <span class="vhc2-gate-dot">${gateDocs ? "✓" : "!"}</span>
              <div><strong>Document Verification</strong><small>${esc(g.document_verification_status || "Pending")} (all must be Verified)</small></div>
            </div>
            <div class="vhc2-gate ${gateHaz ? "is-ok" : "is-fail"}">
              <span class="vhc2-gate-dot">${gateHaz ? "✓" : "!"}</span>
              <div><strong>Hazmat Verification</strong><small>${cur?.hazmat_compatibility === "Yes" ? esc(cur.hazmat_verification_status) : "Not Required"}</small></div>
            </div>
          </div>

          <div class="vhc2-grid">
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_app_status">Final Approval Status</label>
              <select class="vhc2-select" id="vhc2_app_status" name="approval_status" autocomplete="off">
                <option value="Pending" ${g.approval_status === "Pending" || !g.approval_status ? "selected" : ""}>Pending</option>
                <option value="Approved" ${g.approval_status === "Approved" ? "selected" : ""}>Approved${allReady ? "" : " (Gates Pending)"}</option>
                <option value="Rejected" ${g.approval_status === "Rejected" ? "selected" : ""}>Rejected</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_rec_status">Record Status</label>
              <select class="vhc2-select" id="vhc2_rec_status" name="record_status" autocomplete="off">
                <option value="Active" ${g.record_status !== "Inactive" ? "selected" : ""}>Active</option>
                <option value="Inactive" ${g.record_status === "Inactive" ? "selected" : ""}>Inactive</option>
              </select>
            </div>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_app_remarks">Approval Remarks</label>
              <input class="vhc2-input" id="vhc2_app_remarks" name="approval_remarks" autocomplete="off" value="${esc(g.approval_remarks || "")}">
            </div>
          </div>
          <div class="vhc2-actions">
            <button type="button" class="vhc2-btn is-primary" id="vhc2SaveApprovalBtn" ${can("APPROVE") ? "" : "disabled"}>Save Final Approval</button>
          </div>
        </div>
      `;

      $("vhc2OpenUploadModalBtn")?.addEventListener("click", () => openDocUploadModal("OTHER", ""));

      pane.querySelectorAll("[data-dl-doc]").forEach(btn => {
        btn.addEventListener("click", async () => {
          try {
            const r = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/documents/${encodeURIComponent(btn.dataset.dlDoc)}/file`);
            const raw = atob(r.file_base64 || "");
            const bytes = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            const url = URL.createObjectURL(new Blob([bytes], { type: r.content_type || "application/octet-stream" }));
            const a = document.createElement("a");
            a.href = url; a.download = r.filename || "document";
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
          } catch (e) { notify(e.message || "Download failed.", "error"); }
        });
      });

      pane.querySelectorAll("[data-ver-doc]").forEach(btn => {
        btn.addEventListener("click", async () => {
          if (btn.disabled) return;
          btn.disabled = true;
          const oldLabel = btn.textContent;
          btn.textContent = "Verifying…";
          try {
            const r = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/documents/${encodeURIComponent(btn.dataset.verDoc)}/verify`, "POST", {
              verification_status: "VERIFIED",
              verification_remarks: "Verified via VHC-002"
            });
            notify(r.message || "Document verified.", "success");
            await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
          } catch (e) {
            notify(e.message || "Verification failed.", "error");
          } finally {
            if (btn.isConnected) {
              btn.disabled = false;
              btn.textContent = oldLabel;
            }
          }
        });
      });

      pane.querySelectorAll("[data-rej-doc]").forEach(btn => {
        btn.addEventListener("click", () => {
          const doc = docs.find(d => d.document_id === btn.dataset.rejDoc);
          if (doc) openRejectDocModal(doc);
        });
      });

      $("vhc2SaveApprovalBtn")?.addEventListener("click", async () => {
        try {
          const r = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/approval`, "POST", {
            approval_status: $("vhc2_app_status").value,
            record_status: $("vhc2_rec_status").value,
            approval_remarks: $("vhc2_app_remarks").value.trim()
          });
          notify(r.message || "Approval updated.", "success");
          await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
        } catch (e) { notify(e.message || "Could not update approval.", "error"); }
      });
    }

    // ------------------------------------------------------------------
    // 09 · GOVERNANCE & AUDIT TRAIL
    // ------------------------------------------------------------------
    function renderGovernancePane(pane) {
      const g = state.bundle.governance || {};
      const audit = state.bundle.audit || [];
      pane.innerHTML = `
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title"><span class="vhc2-sec-tag">09</span> Record Governance &amp; Audit History</h2>
              <p class="vhc2-card-sub">Immutable record status, approval sign-offs, and chronological change log.</p>
            </div>
            <span class="vhc2-pill ${pillClass(g.record_status || "Active")}">Record: ${esc(g.record_status || "Active")}</span>
          </div>
          <div class="vhc2-grid-4">
            <div class="vhc2-fact"><span class="vhc2-fact-label">Overall Verification</span><span class="vhc2-fact-val">${esc(g.overall_verification_status || "Pending")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Inspection Status</span><span class="vhc2-fact-val">${esc(g.physical_inspection_status || "Pending")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Document Status</span><span class="vhc2-fact-val">${esc(g.document_verification_status || "Pending")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Approval Status</span><span class="vhc2-fact-val">${esc(g.approval_status || "Pending")}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Created By / At</span><span class="vhc2-fact-val">${esc(g.created_by_name || "—")} · ${fmtDateTime(g.created_at)}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Modified By / At</span><span class="vhc2-fact-val">${esc(g.modified_by_name || "—")} · ${fmtDateTime(g.modified_at)}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Approved By / At</span><span class="vhc2-fact-val">${esc(g.approved_by_name || "—")} · ${fmtDateTime(g.approved_at)}</span></div>
            <div class="vhc2-fact"><span class="vhc2-fact-label">Approval Remarks</span><span class="vhc2-fact-val">${esc(g.approval_remarks || "—")}</span></div>
          </div>
        </div>

        <div class="vhc2-card">
          <div class="vhc2-card-head"><h3 class="vhc2-card-title">Change History (${audit.length})</h3></div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead><tr><th>When</th><th>By</th><th>Event / Field</th><th>Old Value</th><th>New Value</th><th>Reason</th></tr></thead>
              <tbody>
                ${audit.length ? audit.map(a => `
                  <tr>
                    <td class="vhc2-mono">${fmtDateTime(a.changed_at)}</td>
                    <td>${esc(a.changed_by_name || "—")}</td>
                    <td class="vhc2-mono">${esc(a.field_name)}</td>
                    <td>${esc(a.old_value || "—")}</td>
                    <td>${esc(a.new_value || "—")}</td>
                    <td>${esc(a.change_reason || "—")}</td>
                  </tr>`).join("") : `<tr><td colspan="6">No audit entries recorded yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // ------------------------------------------------------------------
    // Excel Template / 2-Step Preview / Import / Export
    // ------------------------------------------------------------------
    function downloadBase64Xlsx(base64, filename) {
      const raw = atob(base64 || "");
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url; a.download = filename || "VHC-002.xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    }

    async function downloadTemplate() {
      try {
        notify("Generating protected VHC-002 Excel template…", "info");
        const r = await api("/api/vhc002/excel-template");
        downloadBase64Xlsx(r.file_base64, r.filename);
        notify("VHC-002 Excel template downloaded (protected header + live dropdowns).", "success");
      } catch (e) {
        notify(e.message || "Template download failed.", "error");
      }
    }

    async function exportExcel(onlySelected = false) {
      const ids = onlySelected ? [...state.selectedRegIds] : [];
      if (onlySelected && !ids.length) { notify("Select at least one vehicle checkbox first.", "warn"); return; }
      try {
        notify("Preparing VHC-002 Excel export…", "info");
        const r = await api("/api/vhc002/excel-export", "POST", { selected_ids: ids });
        downloadBase64Xlsx(r.file_base64, r.filename);
        notify(`Exported ${r.count} vehicle record${r.count === 1 ? "" : "s"} to Excel.`, "success");
      } catch (e) {
        notify(e.message || "Excel export failed.", "error");
      }
    }

    async function handleExcelUpload(file) {
      if (!/\.xlsx$/i.test(file.name)) { notify("Only .xlsx Excel files are allowed.", "warn"); return; }
      if (file.size > 8 * 1024 * 1024) { notify("Excel file exceeds the 8 MB limit.", "warn"); return; }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          notify(`Validating "${file.name}" (no data saved yet)…`, "info");
          const b64 = String(reader.result || "");
          const r = await api("/api/vhc002/excel-preview", "POST", { file_base64: b64 });
          state.preview = { file_name: file.name, file_base64: b64, analysis: r.analysis };
          state.previewSelectedRows = new Set((r.analysis?.rows || []).filter(x => x.status === "READY").map(x => x.row));
          state.mainTab = "register";
          host.querySelectorAll("[data-main-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.mainTab === "register"));
          $("vhc2FormView").hidden = true;
          $("vhc2RegisterView").hidden = false;
          renderRegisterView();
          notify(`Preview ready: ${r.analysis.ready_count} valid row(s), ${r.analysis.error_count} error(s). Review & click "Import Selected Rows".`, r.analysis.ready_count ? "warn" : "error");
        } catch (e) {
          notify(e.message || "Could not parse Excel file.", "error");
        }
      };
      reader.readAsDataURL(file);
    }

    async function commitExcelImport() {
      if (!state.preview) return;
      const rows = [...state.previewSelectedRows];
      if (!rows.length) { notify("Select at least one valid row to import.", "warn"); return; }
      try {
        notify(`Importing ${rows.length} selected row(s)…`, "info");
        const r = await api("/api/vhc002/excel-import", "POST", {
          file_base64: state.preview.file_base64,
          selected_rows: rows,
          body_save_mode: state.previewBodyMode
        });
        state.preview = null;
        state.previewSelectedRows.clear();
        await refreshVehiclesList();
        if (state.selectedVehicleId) await loadVehicleBundle(state.selectedVehicleId);
        renderRegisterView();
        notify(r.message || `Imported ${r.imported} row(s).`, r.failed ? "warn" : "success");
      } catch (e) {
        notify(e.message || "Excel import failed.", "error");
      }
    }

    function renderPreviewHtml() {
      if (!state.preview) return "";
      const a = state.preview.analysis;
      const newMasterCount = (a.new_masters || []).reduce((s, m) => s + m.values.length, 0);
      const missingReq = a.missing_required_headers?.length > 0;
      return `
        <div class="vhc2-preview-card" id="vhc2PreviewCard">
          <div class="vhc2-preview-head">
            <div>
              <h3>Excel Import Preview — ${esc(state.preview.file_name)}</h3>
              <p>Review validated rows below. <strong>Nothing has been saved to the database yet.</strong></p>
            </div>
            <button type="button" class="vhc2-btn is-sm" id="vhc2PrevCancelTop">✕ Discard Upload</button>
          </div>

          <div class="vhc2-preview-kpis">
            <div class="vhc2-pkpi"><span>Total Rows</span><strong>${a.total_rows}</strong></div>
            <div class="vhc2-pkpi is-ok"><span>Ready to Import</span><strong>${a.ready_count}</strong></div>
            <div class="vhc2-pkpi ${a.error_count ? "is-err" : ""}"><span>Rows with Errors</span><strong>${a.error_count}</strong></div>
            <div class="vhc2-pkpi ${newMasterCount ? "is-warn" : ""}"><span>New Dropdown Values</span><strong>${newMasterCount}</strong></div>
          </div>

          ${missingReq ? `<div class="vhc2-note is-danger">Missing required column(s): <strong>${esc(a.missing_required_headers.join(", "))}</strong>. Download the official template and do not rename Row 1 headers.</div>` : ""}
          ${a.extra_headers?.length ? `<div class="vhc2-note is-warn">Ignored extra column(s): ${esc(a.extra_headers.join(", "))}</div>` : ""}
          ${newMasterCount ? `<div class="vhc2-note is-info">New master values will be auto-saved into dropdowns on import: ${a.new_masters.map(m => `<strong>${esc(m.type)}</strong>: ${esc(m.values.join(", "))}`).join(" · ")}</div>` : ""}

          <div class="vhc2-table-wrap" style="max-height:340px;overflow:auto;">
            <table class="vhc2-table">
              <thead>
                <tr>
                  <th style="width:38px;"><input type="checkbox" class="vhc2-cb" id="vhc2PrevChkAll" name="vhc2_prev_chk_all" autocomplete="off" aria-label="Select all valid preview rows"></th>
                  <th>Row</th>
                  <th>Vehicle Core ID</th>
                  <th>Sections</th>
                  <th>Auto CFT / CBM</th>
                  <th>Hazmat</th>
                  <th>Status &amp; Details</th>
                </tr>
              </thead>
              <tbody>
                ${a.rows.length ? a.rows.map(r => {
                  const ok = r.status === "READY";
                  const checked = ok && state.previewSelectedRows.has(r.row);
                  const secs = [r.hasReg ? "Reg" : "", r.hasAcq ? "Acq" : "", r.hasBody ? "Body" : ""].filter(Boolean).join(" · ") || "—";
                  return `
                    <tr class="${checked ? "is-selected" : ""}">
                      <td><input type="checkbox" class="vhc2-cb" id="vhc2PrevRow_${r.row}" name="vhc2_prev_row_${r.row}" autocomplete="off" data-prev-row="${r.row}" ${ok ? "" : "disabled"} ${checked ? "checked" : ""} aria-label="Select Excel row ${r.row}"></td>
                      <td class="vhc2-mono">${r.row}</td>
                      <td><strong class="vhc2-mono">${esc(r.data.vehicle_code || "—")}</strong>${r.vehicle_label ? `<br><small style="color:var(--v-soft);">${esc(r.vehicle_label)}</small>` : ""}</td>
                      <td>${esc(secs)}</td>
                      <td class="vhc2-mono">${r.hasBody ? `${fmtNum(r.calc_cft)} CFT / ${fmtNum(r.calc_cbm)} CBM` : "—"}</td>
                      <td>${r.hasBody && r.data.hazmat_compatibility !== "No" ? `<span class="vhc2-pill is-warn">${esc(r.data.hazmat_compatibility)} (Pending)</span>` : "No"}</td>
                      <td>
                        <span class="vhc2-pill ${ok ? "is-ok" : "is-danger"}">${esc(r.status)}</span>
                        ${r.errors?.length ? `<div style="color:var(--v-danger);font-size:11.5px;margin-top:3px;">${esc(r.errors.join(" | "))}</div>` : ""}
                        ${r.warnings?.length ? `<div style="color:var(--v-warn);font-size:11.5px;margin-top:3px;">${esc(r.warnings.join(" | "))}</div>` : ""}
                      </td>
                    </tr>`;
                }).join("") : `<tr><td colspan="7">No data rows found in the uploaded sheet.</td></tr>`}
              </tbody>
            </table>
          </div>

          <div class="vhc2-preview-foot">
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
              <strong id="vhc2PrevSelTxt" style="font-size:12.5px;">${state.previewSelectedRows.size} valid row${state.previewSelectedRows.size === 1 ? "" : "s"} selected</strong>
              <label for="vhc2PrevBodyMode" style="font-size:12px;font-weight:700;color:var(--v-muted);">Body Import Mode:</label>
              <select class="vhc2-select" style="width:230px;" id="vhc2PrevBodyMode" name="vhc2_prev_body_mode" autocomplete="off">
                <option value="new_revision" ${state.previewBodyMode === "new_revision" ? "selected" : ""}>Save as New Body Revision</option>
                <option value="update_current" ${state.previewBodyMode === "update_current" ? "selected" : ""}>Update Current Revision</option>
              </select>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="vhc2-btn" id="vhc2PrevCancelBot">Cancel / Discard</button>
              <button type="button" class="vhc2-btn is-primary" id="vhc2PrevCommitBtn" ${missingReq || !state.previewSelectedRows.size ? "disabled" : ""}>Import Selected Rows</button>
            </div>
          </div>
        </div>
      `;
    }

    // ------------------------------------------------------------------
    // 02 · VHC-002 REGISTER
    // ------------------------------------------------------------------
    function renderRegisterView() {
      const box = $("vhc2RegisterView");
      if (!box) return;
      const ql = state.regSearch.trim().toLowerCase();
      const rows = state.vehicles.filter(v => {
        if (state.regApprovalFilter !== "ALL" && (v.approval_status || "Pending") !== state.regApprovalFilter) return false;
        if (state.regStatusFilter !== "ALL" && (v.record_status || "Active") !== state.regStatusFilter) return false;
        if (ql) {
          const hay = `${v.vehicle_code} ${v.manufacturer_name} ${v.model_name} ${v.chassis_no} ${v.current_registration_no || ""} ${v.current_owner_name || ""} ${v.body_type_name || ""}`.toLowerCase();
          if (!hay.includes(ql)) return false;
        }
        return true;
      });

      box.innerHTML = `
        ${renderPreviewHtml()}
        <div class="vhc2-card">
          <div class="vhc2-card-head">
            <div>
              <h2 class="vhc2-card-title">VHC-002 Vehicle Configuration Register</h2>
              <p class="vhc2-card-sub">Search, bulk import via Excel (2-step preview), export selected or all records, and open any vehicle to configure.</p>
            </div>
            <div class="vhc2-excel-bar">
              <span class="vhc2-pill is-blue">${rows.length} of ${state.vehicles.length} Vehicles</span>
              <button type="button" class="vhc2-btn is-sm" id="vhc2RegTemplateBtn" ${can("TEMPLATE_DOWNLOAD") ? "" : "disabled"}>↓ Excel Template</button>
              <label class="vhc2-btn is-sm is-blue" for="vhc2RegExcelFile" style="cursor:pointer;${can("IMPORT_EXCEL") ? "" : "opacity:.5;pointer-events:none;"}">
                ↑ Upload Excel
                <input type="file" id="vhc2RegExcelFile" name="vhc2_reg_excel_file" accept=".xlsx" hidden>
              </label>
              <button type="button" class="vhc2-btn is-sm" id="vhc2RegExportBtn" ${can("EXPORT_EXCEL") ? "" : "disabled"}>↓ Export All</button>
              <button type="button" class="vhc2-btn is-sm" id="vhc2RegExportSelBtn" ${can("EXPORT_EXCEL") && state.selectedRegIds.size ? "" : "disabled"}>↓ Export Selected (${state.selectedRegIds.size})</button>
            </div>
          </div>
          <div class="vhc2-reg-toolbar">
            <input class="vhc2-input vhc2-reg-search" id="vhc2RegSearch" name="vhc2_reg_search" autocomplete="off" placeholder="Search by Vehicle ID, Reg No., Chassis, Owner, Manufacturer, Body Type…" value="${esc(state.regSearch)}">
            <select class="vhc2-select" style="width:170px;" id="vhc2RegAppFilter" name="vhc2_reg_approval_filter" autocomplete="off">
              <option value="ALL" ${state.regApprovalFilter === "ALL" ? "selected" : ""}>All Approvals</option>
              <option value="Pending" ${state.regApprovalFilter === "Pending" ? "selected" : ""}>Pending</option>
              <option value="Approved" ${state.regApprovalFilter === "Approved" ? "selected" : ""}>Approved</option>
              <option value="Rejected" ${state.regApprovalFilter === "Rejected" ? "selected" : ""}>Rejected</option>
            </select>
            <select class="vhc2-select" style="width:150px;" id="vhc2RegStatFilter" name="vhc2_reg_status_filter" autocomplete="off">
              <option value="ALL" ${state.regStatusFilter === "ALL" ? "selected" : ""}>All Records</option>
              <option value="Active" ${state.regStatusFilter === "Active" ? "selected" : ""}>Active</option>
              <option value="Inactive" ${state.regStatusFilter === "Inactive" ? "selected" : ""}>Inactive</option>
            </select>
          </div>
          <div class="vhc2-table-wrap">
            <table class="vhc2-table">
              <thead>
                <tr>
                  <th style="width:38px;"><input type="checkbox" class="vhc2-cb" id="vhc2RegChkAll" name="vhc2_reg_chk_all" autocomplete="off" aria-label="Select all visible vehicles"></th>
                  <th>Vehicle ID</th><th>Vehicle / Chassis</th><th>Reg No. &amp; Owner</th><th>Body &amp; Capacity</th><th>Inspection</th><th>Docs</th><th>Approval</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length ? rows.map((v, idx) => {
                  const sel = state.selectedRegIds.has(v.vehicle_id);
                  return `
                  <tr class="${sel ? "is-selected" : ""}">
                    <td><input type="checkbox" class="vhc2-cb" id="vhc2RegRow_${idx}" name="vhc2_reg_row_${idx}" autocomplete="off" data-reg-chk="${esc(v.vehicle_id)}" ${sel ? "checked" : ""} aria-label="Select ${esc(v.vehicle_code)}"></td>
                    <td class="vhc2-mono"><strong>${esc(v.vehicle_code)}</strong></td>
                    <td>
                      <strong>${esc(v.manufacturer_name)} ${esc(v.model_name)}</strong><br>
                      <small class="vhc2-mono" style="color:var(--v-soft);">${esc(v.chassis_no)}</small>
                    </td>
                    <td>
                      <span class="vhc2-mono">${esc(v.current_registration_no || "—")}</span><br>
                      <small style="color:var(--v-soft);">${esc(v.current_owner_name || "No owner yet")}</small>
                    </td>
                    <td>
                      ${v.body_config_code ? `<strong>${esc(v.body_type_name || "")}</strong> <small class="vhc2-mono">(v${v.revision_no})</small><br><small class="vhc2-mono">${fmtNum(v.internal_capacity_cft)} CFT / ${fmtNum(v.internal_capacity_cbm)} CBM</small>` : `<span style="color:var(--v-soft);">Not configured</span>`}
                    </td>
                    <td><span class="vhc2-pill ${pillClass(v.physical_inspection_status || "Pending")}">${esc(v.physical_inspection_status || "Pending")}</span></td>
                    <td class="vhc2-mono">${v.doc_verified || 0}/${v.doc_total || 0}</td>
                    <td><span class="vhc2-pill ${pillClass(v.approval_status || "Pending")}">${esc(v.approval_status || "Pending")}</span></td>
                    <td><button type="button" class="vhc2-btn is-sm is-primary" data-open-veh="${esc(v.vehicle_id)}">Open / Configure</button></td>
                  </tr>`;
                }).join("") : `<tr><td colspan="9">No matching vehicles found.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;

      // Preview card listeners
      const cancelPrev = () => { state.preview = null; state.previewSelectedRows.clear(); renderRegisterView(); notify("Excel upload discarded. Nothing was saved.", "info"); };
      $("vhc2PrevCancelTop")?.addEventListener("click", cancelPrev);
      $("vhc2PrevCancelBot")?.addEventListener("click", cancelPrev);
      $("vhc2PrevBodyMode")?.addEventListener("change", e => { state.previewBodyMode = e.target.value; });
      $("vhc2PrevCommitBtn")?.addEventListener("click", commitExcelImport);
      const prevReadyRows = (state.preview?.analysis?.rows || []).filter(r => r.status === "READY").map(r => r.row);
      const prevAll = $("vhc2PrevChkAll");
      if (prevAll && prevReadyRows.length) {
        prevAll.checked = prevReadyRows.every(rn => state.previewSelectedRows.has(rn));
        prevAll.addEventListener("change", () => {
          if (prevAll.checked) prevReadyRows.forEach(rn => state.previewSelectedRows.add(rn));
          else state.previewSelectedRows.clear();
          renderRegisterView();
        });
      }
      box.querySelectorAll("[data-prev-row]").forEach(cb => {
        cb.addEventListener("change", () => {
          const rn = Number(cb.dataset.prevRow);
          if (cb.checked) state.previewSelectedRows.add(rn);
          else state.previewSelectedRows.delete(rn);
          renderRegisterView();
        });
      });

      // Register Excel toolbar listeners
      $("vhc2RegTemplateBtn")?.addEventListener("click", () => downloadTemplate());
      $("vhc2RegExportBtn")?.addEventListener("click", () => exportExcel(false));
      $("vhc2RegExportSelBtn")?.addEventListener("click", () => exportExcel(true));
      $("vhc2RegExcelFile")?.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        await handleExcelUpload(file);
      });

      // Register row selection
      const regAll = $("vhc2RegChkAll");
      if (regAll && rows.length) {
        regAll.checked = rows.every(v => state.selectedRegIds.has(v.vehicle_id));
        regAll.addEventListener("change", () => {
          if (regAll.checked) rows.forEach(v => state.selectedRegIds.add(v.vehicle_id));
          else rows.forEach(v => state.selectedRegIds.delete(v.vehicle_id));
          renderRegisterView();
        });
      }
      box.querySelectorAll("[data-reg-chk]").forEach(cb => {
        cb.addEventListener("change", () => {
          if (cb.checked) state.selectedRegIds.add(cb.dataset.regChk);
          else state.selectedRegIds.delete(cb.dataset.regChk);
          renderRegisterView();
        });
      });

      $("vhc2RegSearch")?.addEventListener("input", e => {
        state.regSearch = e.target.value;
        renderRegisterView();
        const s = $("vhc2RegSearch");
        if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
      });
      $("vhc2RegAppFilter")?.addEventListener("change", e => { state.regApprovalFilter = e.target.value; renderRegisterView(); });
      $("vhc2RegStatFilter")?.addEventListener("change", e => { state.regStatusFilter = e.target.value; renderRegisterView(); });
      box.querySelectorAll("[data-open-veh]").forEach(btn => {
        btn.addEventListener("click", async () => {
          state.mainTab = "form";
          host.querySelectorAll("[data-main-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.mainTab === "form"));
          $("vhc2FormView").hidden = false;
          $("vhc2RegisterView").hidden = true;
          await loadVehicleBundle(btn.dataset.openVeh, true);
        });
      });
    }

    // ------------------------------------------------------------------
    // Modals: Upload Document & Reject Document
    // ------------------------------------------------------------------
    function openDocUploadModal(defaultCategory = "OTHER", defaultName = "") {
      if (!state.selectedVehicleId) { notify("Select a vehicle first.", "warn"); return; }
      if (document.querySelector(".vhc2-modal-backdrop")) return;
      const back = document.createElement("div");
      back.className = "vhc2-modal-backdrop";
      back.innerHTML = `
        <div class="vhc2-modal" role="dialog" aria-modal="true" aria-labelledby="vhc2DocModalTitle">
          <div class="vhc2-modal-head">
            <h3 id="vhc2DocModalTitle">Upload Vehicle Document</h3>
            <button type="button" class="vhc2-close-x" data-close aria-label="Close">×</button>
          </div>
          <div class="vhc2-modal-body">
            <div class="vhc2-grid-2">
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_cat">Document Category <span class="vhc2-req">*</span></label>
                <select class="vhc2-select" id="vhc2_dm_cat" name="document_category" autocomplete="off">
                  ${DOC_CATEGORIES.map(([v, l]) => `<option value="${v}" ${v === defaultCategory ? "selected" : ""}>${esc(l)}</option>`).join("")}
                </select>
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_copy">Copy Type <span class="vhc2-req">*</span></label>
                <select class="vhc2-select" id="vhc2_dm_copy" name="copy_type" autocomplete="off">
                  ${COPY_TYPES.map(([v, l]) => `<option value="${v}" ${v === "SCANNED_COPY" ? "selected" : ""}>${esc(l)}</option>`).join("")}
                </select>
              </div>
              <div class="vhc2-field vhc2-span-2">
                <label class="vhc2-label" for="vhc2_dm_name">Document Name <span class="vhc2-req">*</span></label>
                <input class="vhc2-input" id="vhc2_dm_name" name="document_name" autocomplete="off" value="${esc(defaultName)}" placeholder="e.g. Form 22A Body Certificate">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_type">Document Type Label</label>
                <input class="vhc2-input" id="vhc2_dm_type" name="document_type_name" autocomplete="off" placeholder="Optional type">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_no">Document Number</label>
                <input class="vhc2-input vhc2-mono" id="vhc2_dm_no" name="document_number" autocomplete="off">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_date">Document Date</label>
                <input class="vhc2-input" type="date" id="vhc2_dm_date" name="document_date" autocomplete="off">
              </div>
              <div class="vhc2-field">
                <label class="vhc2-label" for="vhc2_dm_auth">Issuing Authority</label>
                <input class="vhc2-input" id="vhc2_dm_auth" name="issuing_authority" autocomplete="off">
              </div>
              <div class="vhc2-field vhc2-span-2">
                <label class="vhc2-label" for="vhc2_dm_file">Attachment File (PDF, JPG, PNG · max 5 MB) <span class="vhc2-req">*</span></label>
                <input class="vhc2-input" type="file" id="vhc2_dm_file" name="document_file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png">
              </div>
              <div class="vhc2-field vhc2-span-2">
                <label class="vhc2-label" for="vhc2_dm_rem">Remarks</label>
                <textarea class="vhc2-textarea" id="vhc2_dm_rem" name="document_remarks" autocomplete="off"></textarea>
              </div>
            </div>
          </div>
          <div class="vhc2-modal-foot">
            <button type="button" class="vhc2-btn" data-close>Cancel</button>
            <button type="button" class="vhc2-btn is-primary" id="vhc2DmSubmit">Upload Document</button>
          </div>
        </div>
      `;
      document.body.appendChild(back);
      const close = () => back.remove();
      back.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", close));
      back.addEventListener("click", e => { if (e.target === back) close(); });

      const uploadBtn = back.querySelector("#vhc2DmSubmit");
      uploadBtn.addEventListener("click", async () => {
        if (uploadBtn.disabled) return;
        const nameEl = back.querySelector("#vhc2_dm_name");
        const fileEl = back.querySelector("#vhc2_dm_file");
        const file = fileEl.files?.[0];
        if (!nameEl.value.trim()) { notify("Document Name is required.", "warn"); nameEl.focus(); return; }
        if (!file) { notify("Please attach a PDF, JPG or PNG file.", "warn"); fileEl.focus(); return; }
        if (file.size > 5 * 1024 * 1024) { notify("File exceeds the 5 MB limit.", "warn"); return; }
        if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
          notify("Only PDF, JPG, and PNG files are allowed.", "warn"); return;
        }
        const reader = new FileReader();
        uploadBtn.disabled = true;
        uploadBtn.textContent = "Uploading…";
        reader.onerror = () => {
          uploadBtn.disabled = false;
          uploadBtn.textContent = "Upload Document";
          notify("The selected file could not be read. Please choose it again.", "error");
        };
        reader.onload = async () => {
          try {
            const res = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/documents`, "POST", {
              document_category: back.querySelector("#vhc2_dm_cat").value,
              copy_type: back.querySelector("#vhc2_dm_copy").value,
              document_name: nameEl.value.trim(),
              document_type_name: back.querySelector("#vhc2_dm_type").value.trim(),
              document_number: back.querySelector("#vhc2_dm_no").value.trim(),
              document_date: back.querySelector("#vhc2_dm_date").value,
              issuing_authority: back.querySelector("#vhc2_dm_auth").value.trim(),
              remarks: back.querySelector("#vhc2_dm_rem").value.trim(),
              original_filename: file.name,
              content_type: file.type,
              file_base64: String(reader.result || "")
            });
            notify(res.message || "Document uploaded.", "success");
            close();
            await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
          } catch (e) {
            notify(e.message || "Upload failed.", "error");
          } finally {
            if (back.isConnected) {
              uploadBtn.disabled = false;
              uploadBtn.textContent = "Upload Document";
            }
          }
        };
        reader.readAsDataURL(file);
      });
    }

    function openRejectDocModal(doc) {
      const back = document.createElement("div");
      back.className = "vhc2-modal-backdrop";
      back.innerHTML = `
        <div class="vhc2-modal" role="dialog" aria-modal="true" aria-labelledby="vhc2RejTitle">
          <div class="vhc2-modal-head">
            <h3 id="vhc2RejTitle">Reject Document ${esc(doc.document_code)}</h3>
            <button type="button" class="vhc2-close-x" data-close aria-label="Close">×</button>
          </div>
          <div class="vhc2-modal-body">
            <p style="margin:0 0 12px;font-size:13px;color:var(--v-muted);">Rejecting <strong>${esc(doc.document_name)}</strong>. A clear rejection reason is mandatory.</p>
            <div class="vhc2-field">
              <label class="vhc2-label" for="vhc2_rej_reason">Rejection Reason <span class="vhc2-req">*</span></label>
              <textarea class="vhc2-textarea" id="vhc2_rej_reason" name="rejection_reason" autocomplete="off" placeholder="e.g. Blurry scan, mismatched chassis number, expired certificate..."></textarea>
            </div>
          </div>
          <div class="vhc2-modal-foot">
            <button type="button" class="vhc2-btn" data-close>Cancel</button>
            <button type="button" class="vhc2-btn is-danger" id="vhc2RejConfirm">Confirm Reject</button>
          </div>
        </div>
      `;
      document.body.appendChild(back);
      const close = () => back.remove();
      back.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", close));
      back.addEventListener("click", e => { if (e.target === back) close(); });
      back.querySelector("#vhc2_rej_reason").focus();
      back.querySelector("#vhc2RejConfirm").addEventListener("click", async () => {
        const reasonEl = back.querySelector("#vhc2_rej_reason");
        const reason = reasonEl.value.trim();
        if (!reason) { notify("Rejection Reason is mandatory.", "warn"); reasonEl.focus(); return; }
        try {
          const r = await api(`/api/vhc002/${encodeURIComponent(state.selectedVehicleId)}/documents/${encodeURIComponent(doc.document_id)}/verify`, "POST", {
            verification_status: "REJECTED",
            rejection_reason: reason,
            verification_remarks: reason
          });
          notify(r.message || "Document rejected.", "warn");
          close();
          await Promise.all([refreshVehiclesList(), loadVehicleBundle(state.selectedVehicleId)]);
        } catch (e) { notify(e.message || "Could not reject document.", "error"); }
      });
    }

    loadInitial();
  };
})();
