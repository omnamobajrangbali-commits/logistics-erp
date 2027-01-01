/* RAJA ERP — VHC-01 Vehicle Master (12-Section Toggle Schema · UMD: Node + Browser)
 * Every lookup target matches a verified slug in std-masters-schema.js / std-masters-deps.js.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.erpVehicleMasterV2Schema = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STATUS_OPTIONS = ["ACTIVE", "DRAFT", "INACTIVE"];

  const SECTIONS = [
    { key: "identification", num: "01", title: "Vehicle Identification", subtitle: "Core identity, classification, make/model, body & ownership", defaultOpen: true },
    { key: "registration", num: "02", title: "Vehicle Registration Details", subtitle: "RTO, RC, chassis, engine, fitness & permit validity", defaultOpen: true },
    { key: "technical", num: "03", title: "Technical Specifications", subtitle: "Powertrain, axles, GVW/payload, dimensions & tyres", defaultOpen: true },
    { key: "cargo", num: "04", title: "Cargo & Loading Specifications", subtitle: "Capacity, body dimensions, loading doors & special equipment toggles", defaultOpen: false },
    { key: "ownership", num: "05", title: "Ownership & Party Details", subtitle: "Owner, fleet owner, vendor, lease & hire references", defaultOpen: false },
    { key: "insurance", num: "06", title: "Insurance Details", subtitle: "Policy provider, coverage type, IDV & third-party toggle", defaultOpen: false },
    { key: "compliance", num: "07", title: "Statutory & Compliance Details", subtitle: "PUC, permits, road tax & conditional FASTag setup", defaultOpen: false },
    { key: "accessories", num: "08", title: "Vehicle Attachment & Accessories", subtitle: "Attached equipment, serial numbers & accessories", defaultOpen: false, gateField: "has_attached_equipment", gateLabel: "Equipment Attached?" },
    { key: "operational", num: "09", title: "Operational Information", subtitle: "Branch, location, driver, BU/department & service status", defaultOpen: false },
    { key: "financial", num: "10", title: "Financial Information", subtitle: "Purchase value, depreciation, loan/EMI & lease/hire rates", defaultOpen: false },
    { key: "documents", num: "11", title: "Documents & Attachments", subtitle: "RC, insurance, fitness, permits, PUC, tax & vehicle photos", defaultOpen: false },
    { key: "audit", num: "12", title: "System & Audit Information", subtitle: "Record status, effective dates, audit stamps & remarks", defaultOpen: false }
  ];

  // Field shorthand helpers
  const f = (section, key, label, type, extra) => Object.assign({ section, key, label, type: type || "text" }, extra || {});
  const txt = (s, k, l, x) => f(s, k, l, "text", x);
  const num = (s, k, l, x) => f(s, k, l, "number", x);
  const dt = (s, k, l, x) => f(s, k, l, "date", x);
  const sel = (s, k, l, options, x) => f(s, k, l, "select", Object.assign({ options }, x || {}));
  const lkp = (s, k, l, lookup, x) => f(s, k, l, "lookup", Object.assign({ lookup }, x || {}));
  const tgl = (s, k, l, x) => f(s, k, l, "toggle", Object.assign({ defaultValue: false }, x || {}));
  const file = (s, k, l, x) => f(s, k, l, "file", x);
  const area = (s, k, l, x) => f(s, k, l, "textarea", Object.assign({ span: 2 }, x || {}));
  const auto = (s, k, l, x) => f(s, k, l, "auto", x);

  const FIELDS = [
    // 01. Vehicle Identification
    auto("identification", "vehicle_id", "Vehicle ID (Auto Generated)", { hint: "Generated on save (e.g. VEH-0001)" }),
    txt("identification", "vehicle_code", "Vehicle Code", { upper: true, placeholder: "Unique internal code (optional)" }),
    txt("identification", "reg_no", "Vehicle Registration Number", { required: true, upper: true, placeholder: "e.g. MH12AB1234", summary: true }),
    txt("identification", "display_name", "Vehicle Nickname / Display Name", { placeholder: "e.g. Pune Express 32FT" }),
    lkp("identification", "vehicle_category", "Vehicle Category", "vehicle_category", { summary: true }),
    lkp("identification", "vehicle_type", "Vehicle Type", "vehicle_type"),
    lkp("identification", "vehicle_make", "Vehicle Make", "vehicle_make", { summary: true }),
    lkp("identification", "vehicle_model", "Vehicle Model", "vehicle_model"),
    lkp("identification", "vehicle_variant", "Vehicle Variant", "vehicle_variant"),
    lkp("identification", "vehicle_body_type", "Vehicle Body Type", "vehicle_body_type"),
    lkp("identification", "vehicle_goods_type", "Vehicle Goods Type", "vehicle_goods_type"),
    lkp("identification", "vehicle_usage_type", "Vehicle Usage Type", "vehicle_usage_type"),
    lkp("identification", "vehicle_status", "Vehicle Status", "vehicle_status"),
    lkp("identification", "vehicle_ownership_type", "Vehicle Ownership Type", "vehicle_ownership_type", { summary: true }),
    lkp("identification", "vehicle_attachment_type", "Vehicle Attachment Type", "vehicle_attachment_type"),

    // 02. Vehicle Registration Details
    lkp("registration", "reg_state", "Registration State", "state"),
    txt("registration", "rto_name", "RTO Name"),
    txt("registration", "rto_code", "RTO Code", { upper: true, placeholder: "e.g. MH-12" }),
    dt("registration", "reg_date", "Registration Date"),
    dt("registration", "reg_validity", "Registration Validity"),
    txt("registration", "rc_number", "Registration Certificate Number", { upper: true }),
    txt("registration", "chassis_no", "Chassis Number", { upper: true }),
    txt("registration", "engine_no", "Engine Number", { upper: true }),
    sel("registration", "vehicle_class", "Vehicle Class", ["LCV", "ICV", "MCV", "HCV", "MAV", "Trailer", "Tanker", "Tipper", "Van", "Other"]),
    auto("registration", "vehicle_age", "Vehicle Age", { hint: "Auto-calculated from Registration Date" }),
    txt("registration", "fitness_cert_no", "Fitness Certificate Number", { upper: true }),
    dt("registration", "fitness_validity", "Fitness Validity Date"),
    txt("registration", "national_permit_no", "National Permit Number", { upper: true }),
    dt("registration", "national_permit_validity", "National Permit Validity"),
    txt("registration", "state_permit_no", "State Permit Number", { upper: true }),
    dt("registration", "state_permit_validity", "State Permit Validity"),

    // 03. Technical Specifications
    lkp("technical", "engine_type", "Engine Type", "engine_type"),
    lkp("technical", "fuel_type", "Fuel Type", "fuel_type"),
    lkp("technical", "transmission_type", "Transmission Type", "transmission_type"),
    lkp("technical", "axle_configuration", "Axle Configuration", "axle_configuration"),
    num("technical", "axle_count", "Number of Axles", { min: 1, max: 20 }),
    lkp("technical", "battery_spec", "Battery Specification", "battery_specification"),
    num("technical", "engine_cc", "Engine Capacity (CC)", { min: 0 }),
    num("technical", "horsepower", "Horsepower (HP)", { min: 0 }),
    num("technical", "gvw_kg", "Gross Vehicle Weight (GVW kg)", { min: 0 }),
    num("technical", "unladen_weight_kg", "Unladen Weight (kg)", { min: 0 }),
    num("technical", "payload_capacity_kg", "Payload Capacity (kg)", { min: 0, hint: "Auto-filled from GVW − Unladen" }),
    num("technical", "wheelbase_mm", "Wheelbase (mm)", { min: 0 }),
    num("technical", "overall_length_mm", "Overall Length (mm)", { min: 0 }),
    num("technical", "overall_width_mm", "Overall Width (mm)", { min: 0 }),
    num("technical", "overall_height_mm", "Overall Height (mm)", { min: 0 }),
    num("technical", "ground_clearance_mm", "Ground Clearance (mm)", { min: 0 }),
    lkp("technical", "tyre_spec", "Tyre Specification", "tyre_specification"),
    num("technical", "tyre_count", "Number of Tyres", { min: 0, max: 60 }),
    num("technical", "spare_tyre_count", "Spare Tyre Count", { min: 0, max: 10 }),

    // 04. Cargo & Loading Specifications
    num("cargo", "max_cargo_weight_kg", "Maximum Cargo Weight (kg)", { min: 0 }),
    num("cargo", "cargo_volume_cbm", "Cargo Volume Capacity (CBM)", { min: 0, hint: "Auto-hint from L × W × H" }),
    num("cargo", "body_length_ft", "Loading Body Length (ft)", { min: 0 }),
    num("cargo", "body_width_ft", "Loading Body Width (ft)", { min: 0 }),
    num("cargo", "body_height_ft", "Loading Body Height (ft)", { min: 0 }),
    lkp("cargo", "loading_body_type", "Loading Body Type", "vehicle_body_type"),
    txt("cargo", "container_capacity", "Container Capacity", { placeholder: "e.g. 20 FT / 40 FT / 32 FT MXL" }),
    num("cargo", "compartment_count", "Number of Compartments", { min: 0, max: 20 }),
    sel("cargo", "loading_door_type", "Loading Door Type", ["Rear Double Door", "Roller Shutter", "Side Curtain", "Top Open", "Hydraulic Tailgate", "Tank Valve", "Other"]),
    tgl("cargo", "rear_side_loading", "Rear / Side Loading Available"),
    tgl("cargo", "crane_available", "Crane Availability"),
    tgl("cargo", "hydraulic_available", "Hydraulic System Availability"),
    tgl("cargo", "refrigeration_available", "Refrigeration / Reefer Available"),
    txt("cargo", "temperature_range", "Temperature Range (°C)", { showWhen: "refrigeration_available", placeholder: "e.g. -18°C to +4°C" }),
    txt("cargo", "special_cargo_handling", "Special Cargo Handling Capability", { span: 2, placeholder: "Hazmat, Pharma, Fragile, Cold-Chain, ODC..." }),

    // 05. Ownership & Party Details
    sel("ownership", "owner_type", "Owner Type", ["Company", "Individual", "Fleet Owner", "Vendor"], { defaultValue: "Company" }),
    txt("ownership", "owner_name", "Owner Name"),
    lkp("ownership", "owner_id_ref", "Owner ID Reference", "party_master"),
    lkp("ownership", "fleet_owner_ref", "Fleet Owner Reference", "party_transporter"),
    lkp("ownership", "vendor_ref", "Vendor Reference", "party_vendor"),
    dt("ownership", "ownership_start_date", "Ownership Start Date"),
    dt("ownership", "ownership_end_date", "Ownership End Date"),
    tgl("ownership", "is_leased_or_hired", "Leased / Hired Vehicle?"),
    txt("ownership", "lease_agreement_ref", "Lease Agreement Reference", { showWhen: "is_leased_or_hired" }),
    txt("ownership", "hire_agreement_ref", "Hire Agreement Reference", { showWhen: "is_leased_or_hired" }),

    // 06. Insurance Details
    lkp("insurance", "insurance_company", "Insurance Company", "insurance_provider"),
    txt("insurance", "policy_number", "Policy Number", { upper: true }),
    lkp("insurance", "insurance_type", "Insurance Type", "insurance_type"),
    dt("insurance", "policy_start_date", "Policy Start Date"),
    dt("insurance", "policy_expiry_date", "Policy Expiry Date"),
    num("insurance", "idv_amount", "Insured Declared Value (IDV ₹)", { min: 0 }),
    tgl("insurance", "third_party_coverage", "Third-Party Coverage Active"),
    file("insurance", "insurance_doc", "Insurance Document"),

    // 07. Statutory & Compliance Details
    txt("compliance", "puc_cert_no", "PUC Certificate Number", { upper: true }),
    dt("compliance", "puc_validity", "PUC Validity"),
    txt("compliance", "fitness_cert_status", "Fitness Certificate"),
    txt("compliance", "permit_details", "Permit Details"),
    txt("compliance", "road_tax_details", "Road Tax Details"),
    txt("compliance", "national_permit_details", "National Permit"),
    txt("compliance", "state_permit_details", "State Permit"),
    tgl("compliance", "fastag_required", "FASTag Required"),
    txt("compliance", "fastag_id", "FASTag ID", { showWhen: "fastag_required", upper: true }),
    lkp("compliance", "fastag_bank", "FASTag Bank", "fastag_bank", { showWhen: "fastag_required" }),
    dt("compliance", "fastag_validity", "FASTag Validity", { showWhen: "fastag_required" }),
    sel("compliance", "compliance_status", "Compliance Status", ["COMPLIANT", "EXPIRING SOON", "EXPIRED", "PENDING"], { defaultValue: "PENDING" }),

    // 08. Vehicle Attachment & Accessories (gated by section toggle)
    tgl("accessories", "has_attached_equipment", "Equipment / Attachment Fitted?"),
    lkp("accessories", "acc_attachment_type", "Attachment Type", "vehicle_attachment_type"),
    txt("accessories", "attached_equipment", "Attached Equipment"),
    txt("accessories", "equipment_serial_no", "Equipment Serial Number", { upper: true }),
    txt("accessories", "equipment_reg_no", "Equipment Registration Number", { upper: true }),
    dt("accessories", "attachment_validity", "Attachment Validity"),
    file("accessories", "attachment_doc", "Attachment Document"),
    area("accessories", "other_accessories", "Other Accessories", { placeholder: "GPS unit, tarpaulin, fire extinguisher, tool kit, safety cones..." }),

    // 09. Operational Information
    lkp("operational", "current_branch", "Current Branch", "branch", { summary: true }),
    lkp("operational", "current_location", "Current Location", "location"),
    sel("operational", "availability_status", "Current Availability Status", ["AVAILABLE", "ON TRIP", "UNDER MAINTENANCE", "BREAKDOWN", "IDLE", "SOLD"], { defaultValue: "AVAILABLE" }),
    sel("operational", "deployment_status", "Vehicle Deployment Status", ["ASSIGNED", "UNASSIGNED", "DEDICATED", "POOL", "STANDBY"], { defaultValue: "UNASSIGNED" }),
    lkp("operational", "assigned_driver", "Assigned Driver", "driver"),
    lkp("operational", "assigned_bu", "Assigned Business Unit", "business_unit"),
    lkp("operational", "assigned_dept", "Assigned Department", "department"),
    txt("operational", "last_trip_ref", "Last Trip Reference"),
    dt("operational", "last_service_date", "Last Service Date"),
    dt("operational", "next_service_due_date", "Next Service Due Date"),
    num("operational", "odometer_reading", "Odometer Reading (km)", { min: 0 }),
    sel("operational", "vehicle_condition", "Current Vehicle Condition", ["EXCELLENT", "GOOD", "FAIR", "NEEDS REPAIR", "CRITICAL"], { defaultValue: "GOOD" }),

    // 10. Financial Information
    dt("financial", "purchase_date", "Vehicle Purchase Date"),
    num("financial", "purchase_value", "Vehicle Purchase Value (₹)", { min: 0 }),
    num("financial", "book_value", "Vehicle Book Value (₹)", { min: 0 }),
    sel("financial", "depreciation_method", "Depreciation Method", ["SLM (Straight Line)", "WDV (Written Down Value)", "None"]),
    num("financial", "depreciation_rate", "Depreciation Rate (%)", { min: 0, max: 100 }),
    tgl("financial", "is_financed", "Loan / Finance Active?"),
    lkp("financial", "loan_provider", "Loan / Finance Provider", "bank_master", { showWhen: "is_financed" }),
    txt("financial", "loan_account_ref", "Loan Account Reference", { showWhen: "is_financed" }),
    dt("financial", "loan_start_date", "Loan Start Date", { showWhen: "is_financed" }),
    dt("financial", "loan_end_date", "Loan End Date", { showWhen: "is_financed" }),
    num("financial", "monthly_emi", "Monthly EMI (₹)", { min: 0, showWhen: "is_financed" }),
    num("financial", "lease_rental", "Lease Rental (₹ / month)", { min: 0, showWhen: "is_leased_or_hired" }),
    txt("financial", "hire_rate_ref", "Hire Rate Reference", { showWhen: "is_leased_or_hired" }),

    // 11. Documents & Attachments
    file("documents", "doc_rc", "Registration Certificate"),
    file("documents", "doc_insurance", "Insurance Copy"),
    file("documents", "doc_fitness", "Fitness Certificate"),
    file("documents", "doc_permit", "Permit Documents"),
    file("documents", "doc_puc", "PUC Certificate"),
    file("documents", "doc_tax", "Tax Receipt"),
    file("documents", "doc_nat_permit", "National Permit Document"),
    file("documents", "doc_state_permit", "State Permit Document"),
    file("documents", "doc_photo", "Vehicle Photograph"),
    file("documents", "doc_chassis_photo", "Chassis / Engine Photograph"),
    file("documents", "doc_other", "Other Supporting Documents"),

    // 12. System & Audit Information
    sel("audit", "record_status", "Record Status", STATUS_OPTIONS, { defaultValue: "ACTIVE" }),
    dt("audit", "effective_from", "Effective From"),
    dt("audit", "effective_to", "Effective To"),
    auto("audit", "created_by_label", "Created By"),
    auto("audit", "created_at_label", "Created Date & Time"),
    auto("audit", "modified_by_label", "Modified By"),
    auto("audit", "modified_at_label", "Modified Date & Time"),
    txt("audit", "verified_by", "Verified By"),
    dt("audit", "verification_date", "Verification Date"),
    area("audit", "remarks", "Remarks", { span: 3, placeholder: "Optional notes, audit comments or handover instructions..." })
  ];

  const BY_KEY = {};
  const BY_SECTION = {};
  for (const s of SECTIONS) BY_SECTION[s.key] = [];
  for (const fld of FIELDS) {
    BY_KEY[fld.key] = fld;
    if (BY_SECTION[fld.section]) BY_SECTION[fld.section].push(fld);
  }

  return {
    FORM_CODE: "VHC-01",
    TITLE: "Vehicle Master",
    STATUS_OPTIONS,
    SECTIONS,
    FIELDS,
    BY_KEY,
    BY_SECTION,
    LOOKUP_TARGETS: [...new Set(FIELDS.filter((x) => x.type === "lookup" && x.lookup).map((x) => x.lookup))]
  };
});
