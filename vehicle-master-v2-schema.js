/* RAJA ERP — VHC-01 Vehicle Master (45-Field · 6-Section Schema · Shared Completion Engine · UMD)
 * Every lookup target maps to an existing master in std-masters-schema.js / std-masters-deps.js.
 * Preserves legacy JSONB keys so existing database records remain intact.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.erpVehicleMasterV2Schema = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STATUS_OPTIONS = ["ACTIVE", "DRAFT", "INACTIVE", "RETIRED", "DISPOSED"];

  const EMISSION_OPTIONS = [
    "BS-VI Phase 2",
    "BS-VI",
    "BS-IV",
    "BS-III",
    "Euro-6",
    "Electric (Zero Emission)",
    "Other"
  ];

  const EQUIPMENT_PRESETS = [
    "GPS Tracker",
    "Reefer / Refrigeration Unit",
    "Hydraulic Tailgate",
    "Crane / Boom Lift",
    "FASTag Enabled",
    "Side / Rear Door Lock Sensor",
    "Fire Extinguisher (ADR)",
    "Hazmat Safety Kit",
    "Tarpaulin & Lashing Set",
    "Temperature Data Logger",
    "Speed Governor",
    "AIS-140 Panic Button"
  ];

  const STANDARD_CARGO_FALLBACK = [
    "General Cargo",
    "Bulk Cargo",
    "Liquid Cargo",
    "Hazardous Cargo",
    "Containerized Cargo",
    "Cold-Chain / Pharma",
    "Automotive / Machinery",
    "ODC / Project Cargo",
    "FMCG / Parcel",
    "Construction Material"
  ];

  const LOADING_METHOD_FALLBACK = [
    "Forklift",
    "Manual Loading",
    "Overhead Crane",
    "Side Curtain",
    "Rear Dock Ramp",
    "Tipper / Gravity",
    "Pump / Pipeline",
    "Tailgate Lift"
  ];

  const UNLOADING_METHOD_FALLBACK = [
    "Forklift",
    "Manual Unloading",
    "Overhead Crane",
    "Side Curtain",
    "Rear Dock Ramp",
    "Hydraulic Tipper",
    "Pump / Valve Discharge",
    "Tailgate Lift"
  ];

  const REQUIRED_DOC_TYPES = [
    { code: "RC", name: "Registration Certificate (RC)", mandatory: true },
    { code: "INS", name: "Insurance Policy", mandatory: true },
    { code: "FC", name: "Fitness Certificate", mandatory: true },
    { code: "PUC", name: "PUC / Emission Certificate", mandatory: true, skipForEV: true },
    { code: "PMT", name: "Permit (National / State)", mandatory: false },
    { code: "TAX", name: "Road Tax Receipt", mandatory: false }
  ];

  const SECTIONS = [
    { key: "identification", num: "1", title: "Identification", subtitle: "Branch, registration number & cascading classification", defaultOpen: true },
    { key: "registration", num: "2", title: "Registration", subtitle: "Chassis, engine, manufacturing & emission details", defaultOpen: true },
    { key: "capacity", num: "3", title: "Capacity", subtitle: "Axles, weights, dimensions, cargo & handling methods", defaultOpen: true },
    { key: "maintenance", num: "4", title: "Maintenance", subtitle: "Tyre specs, tyre count & fuel tank capacity", defaultOpen: false },
    { key: "ownership", num: "5", title: "Ownership", subtitle: "Ownership type, owner, contract, lifecycle & remarks", defaultOpen: false },
    { key: "docs_audit", num: "6", title: "Documents", subtitle: "Document register & fitted equipment", defaultOpen: false }
  ];

  const f = (num, section, key, label, type, extra) =>
    Object.assign({ num, section, key, label, type: type || "text" }, extra || {});

  const FIELDS = [
    // A. Identification & Classification (1–12)
    f(1, "identification", "vehicle_id", "Vehicle ID", "auto", { system: true, meta: true, hint: "Auto-generated on save" }),
    f(2, "identification", "vehicle_code", "Vehicle Code", "auto", { system: true, meta: true, hint: "Auto-generated unique fleet code" }),
    f(3, "identification", "company_name", "Company", "auto", { system: true, meta: true, hint: "Active authorized company" }),
    f(4, "identification", "current_branch", "Home Branch", "lookup", { lookup: "branch", required: true, masterCode: "BRN-01", summary: true }),
    f(5, "identification", "reg_no", "Registration Number", "text", { required: true, upper: true, placeholder: "e.g. MH12AB1234", summary: true }),
    f(6, "identification", "vehicle_category", "Vehicle Category", "lookup", { lookup: "vehicle_category", required: true, masterCode: "VHC-CAT", summary: true }),
    f(7, "identification", "vehicle_type", "Vehicle Type", "lookup", { lookup: "vehicle_type", required: true, masterCode: "VHC-TYP", cascadeFrom: ["vehicle_category"], parentLookupKey: "vehicle_category", hint: "Filtered by Category" }),
    f(8, "identification", "vehicle_make", "Make", "lookup", { lookup: "vehicle_make", required: true, masterCode: "VHC-MAK", summary: true }),
    f(9, "identification", "vehicle_model", "Model", "lookup", { lookup: "vehicle_model", required: true, masterCode: "VHC-MOD", cascadeFrom: ["vehicle_make", "vehicle_type"], hint: "Filtered by Make & Type" }),
    f(10, "identification", "vehicle_variant", "Variant", "lookup", { lookup: "vehicle_variant", masterCode: "VHC-VAR", cascadeFrom: ["vehicle_model"], hint: "Filtered by Model" }),
    f(11, "identification", "vehicle_body_type", "Body Type", "lookup", { lookup: "vehicle_body_type", required: true, masterCode: "VHC-BDY" }),
    f(12, "identification", "fuel_type", "Fuel Type", "lookup", { lookup: "fuel_type", condRequired: true, masterCode: "VHC-FUL", hint: "N/A for non-motorized trailers" }),

    // B. Registration (13–18)
    f(13, "registration", "chassis_no", "Chassis Number", "text", { required: true, upper: true, placeholder: "VIN / Chassis No." }),
    f(14, "registration", "engine_no", "Engine Number", "text", { condRequired: true, upper: true, placeholder: "Engine serial number", hint: "Conditional: N/A for trailers, optional for EVs" }),
    f(15, "registration", "mfg_month_year", "Manufacturing Month & Year", "month", { placeholder: "YYYY-MM" }),
    f(16, "registration", "reg_state", "Registration State", "text", { required: true, placeholder: "Auto-filled from PIN-01 or enter State", hint: "Auto-mapped with GST state code via PIN-01" }),
    f(17, "registration", "reg_date", "Registration Date", "date", { required: true }),
    f(18, "registration", "emission_standard", "Emission Standard", "select", { options: EMISSION_OPTIONS, hint: "N/A for trailers" }),

    // C. Capacity & Suitability (19–29)
    f(19, "capacity", "axle_configuration", "Axle Configuration", "lookup", { lookup: "axle_configuration", condRequired: true, masterCode: "VHC-AXL", hint: "Required for goods / heavy vehicles" }),
    f(20, "capacity", "gvw_kg", "GVW (kg)", "number", { condRequired: true, min: 100, max: 200000 }),
    f(21, "capacity", "unladen_weight_kg", "Unladen Weight (kg)", "number", { condRequired: true, min: 50, max: 150000 }),
    f(22, "capacity", "payload_capacity_kg", "Payload Capacity (kg)", "number", { min: 0, max: 150000, computed: true, hint: "Auto: GVW − Unladen" }),
    f(23, "capacity", "body_length_ft", "Loading Length (ft)", "number", { min: 0, max: 120 }),
    f(24, "capacity", "body_width_ft", "Loading Width (ft)", "number", { min: 0, max: 25 }),
    f(25, "capacity", "body_height_ft", "Loading Height (ft)", "number", { min: 0, max: 25 }),
    f(26, "capacity", "cargo_volume_cbm", "Cargo Volume (CBM)", "number", { min: 0, max: 1000, computed: true, hint: "Auto: L × W × H × 0.0283" }),
    f(27, "capacity", "suitable_cargo_types", "Suitable Cargo Types", "multiselect", { lookup: "vehicle_goods_type", masterCode: "VHC-GDS", span: 1, hint: "Search & pick from VHC-GDS" }),
    f(28, "capacity", "supported_loading_methods", "Loading Methods", "multiselect", { lookup: "loading_type", masterCode: "LDG-01", span: 1, hint: "Search & pick from LDG-01" }),
    f(29, "capacity", "supported_unloading_methods", "Unloading Methods", "multiselect", { lookup: "unloading_type", masterCode: "ULG-01", span: 1, hint: "Search & pick from ULG-01" }),

    // D. Maintenance (30–32)
    f(30, "maintenance", "tyre_spec", "Tyre Specification", "lookup", { lookup: "tyre_specification", masterCode: "VHC-TYR", hint: "Shared Tyre Catalogue (Group 11)" }),
    f(31, "maintenance", "tyre_count", "Configured Number of Tyres", "number", { min: 2, max: 60 }),
    f(32, "maintenance", "fuel_tank_capacity_l", "Fuel Tank Capacity (L)", "number", { min: 0, max: 5000, hint: "N/A for EVs & trailers" }),

    // E. Ownership & Finance (33–39)
    f(33, "ownership", "vehicle_ownership_type", "Ownership Type", "lookup", { lookup: "vehicle_ownership_type", required: true, masterCode: "VHC-OWN", summary: true }),
    f(34, "ownership", "owner_id_ref", "Registered Owner Reference", "lookup", { lookup: "party_master", masterCode: "PRT-01", hint: "Required for Hired / Leased / Attached vehicles" }),
    f(35, "ownership", "contract_ref", "Ownership / Hire / Lease Contract Ref", "text", { upper: true, placeholder: "Agreement / Contract No.", hint: "Applicable for Hired / Leased / Attached" }),
    f(36, "ownership", "record_status", "Lifecycle Status", "select", { options: STATUS_OPTIONS, required: true, defaultValue: "ACTIVE" }),
    f(37, "ownership", "vehicle_usage_type", "Vehicle Usage Type", "lookup", { lookup: "vehicle_usage_type", masterCode: "VHC-USG", hint: "Controlled lookup (Advanced Config)" }),
    f(38, "ownership", "fixed_asset_ref", "Fixed Asset Reference", "text", { upper: true, placeholder: "Asset Register ID", hint: "Applicable for Owned vehicles" }),
    f(39, "ownership", "remarks", "Remarks", "textarea", { span: 3, placeholder: "Notes, restrictions or special instructions..." }),

    // F. Documents & Audit (40–45)
    f(40, "docs_audit", "vehicle_documents", "Vehicle Documents & Attachments", "documents", { virtual: true, span: 3 }),
    f(41, "docs_audit", "vehicle_equipment", "Equipment & Special Capability", "equipment", { span: 3, hint: "Structured capabilities & fitted accessories" }),
    f(42, "docs_audit", "created_by_label", "Created By", "auto", { system: true }),
    f(43, "docs_audit", "created_at_label", "Created At", "auto", { system: true }),
    f(44, "docs_audit", "modified_by_label", "Modified By", "auto", { system: true }),
    f(45, "docs_audit", "modified_at_label", "Modified At", "auto", { system: true })
  ];

  // Fields excluded from basic 45-field form (shown ONLY as read-only linked module summaries)
  const LINKED_SUMMARY_MODULES = [
    { key: "driver", label: "Driver Allocation", tcode: "DRV-01", fields: ["assigned_driver"] },
    { key: "trips", label: "Trips / Operations", tcode: "OPS-TRP", fields: ["last_trip_ref", "availability_status"] },
    { key: "maintenance", label: "Maintenance Transactions", tcode: "VHC-03", fields: ["last_service_date", "next_service_due_date", "odometer_reading", "vehicle_condition"] },
    { key: "insurance", label: "Insurance Policy", tcode: "VHC-02", fields: ["insurance_company", "policy_number", "policy_expiry_date"] },
    { key: "loan", label: "Loan & EMI", tcode: "FIN-LOAN", fields: ["loan_provider", "loan_account_ref", "monthly_emi"] },
    { key: "depreciation", label: "Depreciation & Book Value", tcode: "FIN-DEP", fields: ["purchase_value", "book_value", "depreciation_method", "depreciation_rate"] },
    { key: "location", label: "Current Location", tcode: "LOC-01", fields: ["current_location", "deployment_status"] }
  ];

  const BY_KEY = {};
  const BY_SECTION = {};
  for (const s of SECTIONS) BY_SECTION[s.key] = [];
  for (const fld of FIELDS) {
    BY_KEY[fld.key] = fld;
    if (BY_SECTION[fld.section]) BY_SECTION[fld.section].push(fld);
  }

  function isEmpty(val) {
    if (Array.isArray(val)) return val.length === 0;
    return val === null || val === undefined || String(val).trim() === "";
  }

  function getVehicleFlags(data) {
    const d = data || {};
    const fuelTxt = String(d.fuel_type || "").toLowerCase();
    const classTxt = `${d.vehicle_category || ""} ${d.vehicle_type || ""} ${d.vehicle_body_type || ""} ${d.vehicle_usage_type || ""}`.toLowerCase();
    const ownTxt = String(d.vehicle_ownership_type || d.owner_type || "").toLowerCase();
    const isEV = /\b(electric|ev|battery)\b/.test(fuelTxt);
    const isTrailer = /\b(trailer|semi-trailer|trolley|dolly|non-motor)\b/.test(classTxt) && !/\b(tractor|prime mover|horse)\b/.test(classTxt);
    const isNonGoods = /\b(passenger|car|suv|sedan|hatchback|bike|motorcycle|scooter|bus|van|ambul|utility|staff)\b/.test(classTxt);
    const isHiredOrLeased = /\b(hire|hired|lease|leased|rent|rented|attach|attached|market|vendor|contract)\b/.test(ownTxt) || Boolean(d.is_leased_or_hired);
    const isLeased = /\b(lease|leased)\b/.test(ownTxt);
    const isOwned = ownTxt ? /\b(own|owned|company)\b/.test(ownTxt) && !isHiredOrLeased : !isHiredOrLeased;
    return { isEV, isTrailer, isNonGoods, isHiredOrLeased, isLeased, isOwned };
  }

  function isFieldApplicable(fld, data) {
    const { isEV, isTrailer, isNonGoods, isHiredOrLeased, isOwned } = getVehicleFlags(data);
    if (fld.key === "fuel_type" && isTrailer) return false;
    if (fld.key === "engine_no" && isTrailer) return false;
    if (fld.key === "emission_standard" && (isTrailer || isEV)) return false;
    if (fld.key === "fuel_tank_capacity_l" && (isEV || isTrailer)) return false;
    if ((fld.key === "body_length_ft" || fld.key === "body_width_ft" || fld.key === "body_height_ft" || fld.key === "cargo_volume_cbm" || fld.key === "suitable_cargo_types" || fld.key === "supported_loading_methods" || fld.key === "supported_unloading_methods") && isNonGoods) return false;
    if (fld.key === "contract_ref" && !isHiredOrLeased) return false;
    if (fld.key === "fixed_asset_ref" && !isOwned) return false;
    return true;
  }

  function isFieldConditionallyRequired(fld, data) {
    if (fld.required) return true;
    const { isEV, isTrailer, isNonGoods, isHiredOrLeased } = getVehicleFlags(data);
    if (fld.key === "fuel_type") return !isTrailer;
    if (fld.key === "engine_no") return !isTrailer && !isEV;
    if (fld.key === "axle_configuration" || fld.key === "gvw_kg" || fld.key === "unladen_weight_kg") return !isNonGoods;
    if (fld.key === "owner_id_ref" && isHiredOrLeased) return true;
    if (fld.key === "contract_ref" && isHiredOrLeased) return true;
    return false;
  }

  function parseMultiList(val) {
    if (Array.isArray(val)) return val.map((x) => String(x || "").trim()).filter(Boolean);
    const s = String(val || "").trim();
    if (!s) return [];
    return s.split(/\s*[;,|]\s*/).map((x) => x.trim()).filter(Boolean);
  }

  /**
   * Authoritative 5-state Completion Tracker (shared by Node backend & Browser UI).
   * States: "completed" (green) | "auto" (blue) | "optional_missing" (amber) | "mandatory_missing" / "invalid" (red) | "na" (grey)
   * Overall % = valid completed applicable user-entry fields / total applicable user-entry fields × 100
   * Excludes system-generated fields (vehicle_id, vehicle_code, company_name, audit stamps) & N/A fields.
   */
  function evaluateCompletion(data, opts = {}) {
    const d = data || {};
    const docs = Array.isArray(opts.documents) ? opts.documents : [];
    const autoMeta = d._auto_populated && typeof d._auto_populated === "object" ? d._auto_populated : {};
    const fieldErrorMap = opts.fieldErrorMap && typeof opts.fieldErrorMap === "object" ? opts.fieldErrorMap : {};
    const { isEV } = getVehicleFlags(d);

    const sections = {};
    for (const s of SECTIONS) {
      sections[s.key] = {
        key: s.key,
        num: s.num,
        title: s.title,
        completed: 0,
        applicable: 0,
        pct: 100,
        counts: { completed: 0, auto: 0, optional_missing: 0, mandatory_missing: 0, invalid: 0, na: 0 }
      };
    }

    const fieldStates = {};
    const missing = [];
    let totalApplicable = 0;
    let totalCompleted = 0;
    const totals = { completed: 0, auto: 0, optional_missing: 0, mandatory_missing: 0, invalid: 0, na: 0 };

    for (const fld of FIELDS) {
      const sec = sections[fld.section];
      if (!sec) continue;

      if (fld.system || fld.type === "auto") {
        fieldStates[fld.key] = { state: "auto", color: "blue", label: "Auto-generated" };
        sec.counts.auto++;
        totals.auto++;
        continue;
      }

      if (fld.type === "documents") {
        // Keep Document Readiness strictly SEPARATE from basic vehicle data completion!
        const activeDocs = docs.filter((doc) => doc.is_latest !== false);
        fieldStates[fld.key] = activeDocs.length > 0
          ? { state: "completed", color: "green", label: `${activeDocs.length} doc(s)` }
          : { state: "optional_missing", color: "amber", label: "Tracked in Docs" };
        continue;
      }

      const applicable = isFieldApplicable(fld, d);
      if (!applicable) {
        fieldStates[fld.key] = { state: "na", color: "grey", label: "Not applicable" };
        sec.counts.na++;
        totals.na++;
        continue;
      }

      sec.applicable++;
      totalApplicable++;

      const val = d[fld.key];
      const empty = fld.type === "equipment"
        ? (!Array.isArray(val) || val.length === 0)
        : (fld.type === "multiselect" ? parseMultiList(val).length === 0 : isEmpty(val));
      const req = isFieldConditionallyRequired(fld, d);
      const errMsg = fieldErrorMap[fld.key] || "";

      // Live numeric sanity checks
      let liveErr = errMsg;
      if (!liveErr && !empty && fld.type === "number") {
        const n = Number(val);
        if (!Number.isFinite(n)) liveErr = `${fld.label} must be numeric.`;
        else if (fld.min !== undefined && n < fld.min) liveErr = `${fld.label} must be ≥ ${fld.min}.`;
        else if (fld.max !== undefined && n > fld.max) liveErr = `${fld.label} must be ≤ ${fld.max}.`;
      }
      if (!liveErr && fld.key === "unladen_weight_kg" && !isEmpty(d.gvw_kg) && !empty) {
        if (Number(val) > Number(d.gvw_kg)) liveErr = "Unladen Weight cannot exceed GVW.";
      }
      if (!liveErr && fld.key === "payload_capacity_kg" && !isEmpty(d.gvw_kg) && !isEmpty(d.unladen_weight_kg) && !empty) {
        const maxTheoretical = Math.max(0, Number(d.gvw_kg) - Number(d.unladen_weight_kg));
        if (Number(val) > maxTheoretical + 0.01) liveErr = `Payload cannot exceed GVW − Unladen (${maxTheoretical} kg).`;
      }
      if (!liveErr && fld.key === "mfg_month_year" && !empty && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(val).trim())) {
        liveErr = "Use format YYYY-MM.";
      }

      if (liveErr) {
        fieldStates[fld.key] = { state: "invalid", color: "red", label: liveErr };
        sec.counts.invalid++;
        totals.invalid++;
        missing.push({
          key: fld.key, label: fld.label, section: fld.section, sectionNum: sec.num, sectionTitle: sec.title,
          mandatory: req, reason: liveErr, masterCode: fld.masterCode || "", lookup: fld.lookup || "", isInvalid: true
        });
      } else if (empty) {
        if (req) {
          fieldStates[fld.key] = { state: "mandatory_missing", color: "red", label: "Mandatory missing" };
          sec.counts.mandatory_missing++;
          totals.mandatory_missing++;
          missing.push({
            key: fld.key, label: fld.label, section: fld.section, sectionNum: sec.num, sectionTitle: sec.title,
            mandatory: true,
            reason: fld.required
              ? `${fld.label} is required.`
              : (fld.key === "owner_id_ref" || fld.key === "contract_ref"
                  ? `${fld.label} is required for this Ownership Type.`
                  : `${fld.label} is required for this Vehicle Type / Fuel.`),
            masterCode: fld.masterCode || "",
            lookup: fld.lookup || ""
          });
        } else {
          fieldStates[fld.key] = { state: "optional_missing", color: "amber", label: "Optional missing" };
          sec.counts.optional_missing++;
          totals.optional_missing++;
          missing.push({
            key: fld.key, label: fld.label, section: fld.section, sectionNum: sec.num, sectionTitle: sec.title,
            mandatory: false, reason: `Optional field not yet entered.`,
            masterCode: fld.masterCode || "", lookup: fld.lookup || ""
          });
        }
      } else if (autoMeta[fld.key]) {
        fieldStates[fld.key] = { state: "auto", color: "blue", label: "Auto-populated" };
        sec.counts.auto++;
        totals.auto++;
        sec.completed++;
        totalCompleted++;
      } else {
        fieldStates[fld.key] = { state: "completed", color: "green", label: "Completed" };
        sec.counts.completed++;
        totals.completed++;
        sec.completed++;
        totalCompleted++;
      }
    }

    const sectionList = SECTIONS.map((s) => {
      const sc = sections[s.key];
      sc.pct = sc.applicable > 0 ? Math.round((sc.completed / sc.applicable) * 100) : 100;
      return sc;
    });

    const overallPct = totalApplicable > 0 ? Math.round((totalCompleted / totalApplicable) * 100) : 0;

    // Document Readiness (kept SEPARATE from basic data completion)
    const todayIso = new Date().toISOString().slice(0, 10);
    const soonDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const latestDocs = docs.filter((doc) => doc.is_latest !== false);
    const applicableReqDocs = REQUIRED_DOC_TYPES.filter((dt) => !(dt.skipForEV && isEV));
    const mandatoryDocs = applicableReqDocs.filter((dt) => dt.mandatory);
    const docMissing = [];
    const docExpired = [];
    const docExpiring = [];
    let docsReadyCount = 0;

    for (const dt of mandatoryDocs) {
      const match = latestDocs.find((x) => {
        const t = String(x.doc_type || "").toUpperCase();
        return t === dt.code || t.includes(dt.code) || String(x.doc_type_name || "").toUpperCase().includes(dt.code);
      });
      if (!match) {
        docMissing.push(dt.name);
      } else if (match.expiry_date && String(match.expiry_date).slice(0, 10) < todayIso) {
        docExpired.push(dt.name);
      } else {
        docsReadyCount++;
        if (match.expiry_date && String(match.expiry_date).slice(0, 10) <= soonDate) {
          docExpiring.push(dt.name);
        }
      }
    }
    const docReadinessPct = mandatoryDocs.length > 0 ? Math.round((docsReadyCount / mandatoryDocs.length) * 100) : 100;

    // Operational Eligibility (separate from basic completion)
    const status = String(d.record_status || "ACTIVE").toUpperCase();
    const blockReasons = [];
    if (status !== "ACTIVE") blockReasons.push(`Lifecycle status is ${status}`);
    if (totals.mandatory_missing > 0) blockReasons.push(`${totals.mandatory_missing} mandatory field(s) missing`);
    if (totals.invalid > 0) blockReasons.push(`${totals.invalid} invalid field(s)`);
    if (docMissing.length) blockReasons.push(`Missing doc(s): ${docMissing.join(", ")}`);
    if (docExpired.length) blockReasons.push(`Expired doc(s): ${docExpired.join(", ")}`);

    let eligibility = "ELIGIBLE";
    if (status !== "ACTIVE" || totals.mandatory_missing > 0 || totals.invalid > 0) eligibility = "BLOCKED";
    else if (docMissing.length > 0 || docExpired.length > 0) eligibility = "RESTRICTED";
    else if (docExpiring.length > 0) eligibility = "WARNING";

    return {
      completed: totalCompleted,
      applicable: totalApplicable,
      pct: overallPct,
      counts: totals,
      mandatoryMissing: totals.mandatory_missing,
      optionalMissing: totals.optional_missing,
      invalidCount: totals.invalid,
      sections: sectionList,
      bySection: sections,
      fieldStates,
      missing,
      documentReadiness: {
        ready: docsReadyCount,
        required: mandatoryDocs.length,
        pct: docReadinessPct,
        totalUploaded: latestDocs.length,
        missing: docMissing,
        expired: docExpired,
        expiringSoon: docExpiring
      },
      operationalEligibility: {
        status: eligibility,
        reasons: blockReasons
      }
    };
  }

  return {
    FORM_CODE: "VHC-01",
    TITLE: "Vehicle Master",
    STATUS_OPTIONS,
    EMISSION_OPTIONS,
    EQUIPMENT_PRESETS,
    REQUIRED_DOC_TYPES,
    STANDARD_CARGO_FALLBACK,
    LOADING_METHOD_FALLBACK,
    UNLOADING_METHOD_FALLBACK,
    SECTIONS,
    FIELDS,
    LINKED_SUMMARY_MODULES,
    BY_KEY,
    BY_SECTION,
    LOOKUP_TARGETS: [...new Set(FIELDS.filter((x) => x.lookup).map((x) => x.lookup))],
    isEmpty,
    parseMultiList,
    getVehicleFlags,
    isFieldApplicable,
    isFieldConditionallyRequired,
    evaluateCompletion
  };
});
