/* RAJA ERP — Exhaustive Functional Modules Schema Catalog (UMD: Node + Browser)
 * Covers all 7 operational/functional modules (146 forms & reports):
 *   02. CRM (15)  · 04. OPERATION (29) · 05. FINANCE (25)
 *   06. TAX & REGULATORY (20) · 07. REPORT (22) · 08. HRA (15) · 09. BUDGET & PERFORMANCE (20)
 * Note: 01. DASHBOARD is monitoring-only; 03. MASTER stays in std-masters-schema.js.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.erpModuleSchemas = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const WF_STD = ["DRAFT", "OPEN", "APPROVED", "COMPLETED", "CANCELLED"];
  const WF_CRM = ["DRAFT", "OPEN", "IN PROGRESS", "WON", "LOST", "CLOSED"];
  const WF_OPS = ["DRAFT", "PLANNED", "IN TRANSIT", "DELIVERED", "CLOSED", "CANCELLED"];
  const WF_FIN = ["DRAFT", "POSTED", "APPROVED", "PAID", "CANCELLED"];
  const WF_TAX = ["DRAFT", "RECONCILED", "FILED", "PAID", "CLOSED"];
  const WF_HRA = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "COMPLETED"];
  const WF_BUD = ["DRAFT", "SUBMITTED", "APPROVED", "LOCKED", "CLOSED"];

  // Field shorthand helpers
  const f = (key, label, type, extra) => Object.assign({ key, label, type: type || "text" }, extra || {});
  const txt = (key, label, extra) => f(key, label, "text", extra);
  const num = (key, label, extra) => f(key, label, "number", extra);
  const dt = (key, label, extra) => f(key, label, "date", extra);
  const sel = (key, label, options, extra) => f(key, label, "select", Object.assign({ options }, extra || {}));
  const area = (key, label, extra) => f(key, label, "textarea", Object.assign({ span: 2 }, extra || {}));
  const lkp = (key, label, lookup, extra) => f(key, label, "lookup", Object.assign({ lookup }, extra || {}));
  const req = (o) => Object.assign(o, { required: true });
  const sum = (o) => Object.assign(o, { summary: true }); // shows in Register table
  const amt = (o) => Object.assign(o, { isAmount: true, summary: true });
  const pty = (o) => Object.assign(o, { isParty: true, summary: true });

  const MODULES = [
    {
      code: "CRM", num: "02", title: "CRM – Customer Relationship Management", shortTitle: "CRM",
      tone: "#1d4ed8", subtitle: "Complete lead-to-onboarding pipeline: leads, call verification, enquiries, follow-ups, quotations, negotiation & onboarding.",
      legacyLinks: [
        { code: "LDM-01", title: "Lead Management (Excel Engine)", desc: "Existing live PostgreSQL Lead Generation, Bulk Excel Upload, Call Verification & Action Done workspace.", action: "openLeadMaster" },
        { code: "PRT-01", title: "Party / Customer Master", desc: "Reusable central Customer, Consignor, Consignee & Transporter register.", action: "openPartyMaster" }
      ]
    },
    {
      code: "OPS", num: "04", title: "OPERATION – Logistics Operations", shortTitle: "OPERATION",
      tone: "#0f766e", subtitle: "End-to-end fleet execution: indents, bookings, load planning, placement, LR, E-Way Bill, trips, tracking, POD, breakdowns & closure.",
      legacyLinks: [
        { code: "VHC-02", title: "Vehicle Compliance", desc: "Live RC, Fitness, Permit, Insurance, PUC & RTO compliance linked to Vehicle Master.", action: "openVehicleCompliance" },
        { code: "VHC-03", title: "Vehicle Maintenance", desc: "Preventive maintenance plans, service history, parts/labour & GL mapping.", action: "openVehicleMaintenance" },
        { code: "VHC-REG", title: "Vehicle Register", desc: "Central fleet register with Excel export.", action: "openVehicleRegister" }
      ]
    },
    {
      code: "FIN", num: "05", title: "FINANCE – Accounting & Finance", shortTitle: "FINANCE",
      tone: "#6d28d9", subtitle: "Billing, payables/receivables, vouchers, driver advances, trip & vehicle expenses, cash/bank books, assets & closing.",
      legacyLinks: [
        { code: "GL-01", title: "Chart of Accounts (GL Master)", desc: "Account structure, posting ledgers & GST/TDS defaults.", action: "openGlMaster" },
        { code: "VCH-PUR", title: "Purchase Voucher", desc: "GST-enabled inward bill posting with double-entry journal.", action: "openPurchaseVoucher" },
        { code: "VCH-SAL", title: "Sales Voucher", desc: "GST-enabled outward invoice posting with Place of Supply.", action: "openSalesVoucher" },
        { code: "VHC-04", title: "Vehicle Accounting", desc: "Asset GL mapping, hypothecation, EMI & depreciation.", action: "openVehicleAccounting" }
      ]
    },
    {
      code: "TAX", num: "06", title: "TAX & REGULATORY", shortTitle: "TAX & REGULATORY",
      tone: "#b45309", subtitle: "GST outward/inward registers, GSTR-1/2B/3B, ITC, E-Way/E-Invoice registers, TDS/TCS returns, audits & compliance calendar.",
      legacyLinks: [
        { code: "GST-REG", title: "GST Display Register", desc: "Live outward & inward GST transactions posted from vouchers.", action: "openGstDisplayRegister" },
        { code: "TCM-01", title: "Tax Classification Hub", desc: "Master GST rate, HSN/SAC & Income Tax TDS/TCS setup.", action: "openTaxComplianceMaster" }
      ]
    },
    {
      code: "RPT", num: "07", title: "REPORT – Analytics & MIS", shortTitle: "REPORT",
      tone: "#0369a1", subtitle: "22 live management & statutory reports aggregating real records from CRM, Operations, Finance, Tax, HRA & Budgeting.",
      legacyLinks: [
        { code: "RPT-01", title: "Executive Analytics & KPIs", desc: "Existing live executive KPIs, conversion funnel, customer credit & channel ROI dashboard.", action: "openReportWorkspace" }
      ]
    },
    {
      code: "HRA", num: "08", title: "HRA – Human Resource Administration", shortTitle: "HRA",
      tone: "#be123c", subtitle: "Onboarding, attendance, leave workflow, shift allocation, transfers, exits, payroll, advances, reimbursements & documents.",
      legacyLinks: [
        { code: "EMP-01", title: "Employee Master", desc: "Complete 9-section Employee Master register with Excel import/export & FK links.", action: "openEmployeeMaster" },
        { code: "DEP-01", title: "Department Master", desc: "Company-wise department master register.", action: "openDepartmentMaster" }
      ]
    },
    {
      code: "BUD", num: "09", title: "BUDGET & PERFORMANCE", shortTitle: "BUDGET & PERF",
      tone: "#047857", subtitle: "Annual, department, branch, vehicle, project, expense & revenue budgets with revisions, approvals, utilization & profitability.",
      legacyLinks: [
        { code: "BUD-01", title: "Sales Lead Budget (Live Planner)", desc: "Existing Lead Source Master-linked annual/monthly lead conversion budget planner.", action: "openLegacyBudget" }
      ]
    }
  ];

  const make = (module, code, group, title, prefix, statuses, fields, extra) => Object.assign({
    module, code, group, title,
    slug: code.toLowerCase(),
    kind: module === "RPT" ? "report" : "form",
    prefix,
    statuses: statuses || WF_STD,
    fields: fields || []
  }, extra || {});

  const FORMS = [
    // =========================================================================
    // 02. CRM — 15 FORMS (CRM-01 .. CRM-15)
    // =========================================================================
    make("CRM", "CRM-01", "Lead Pipeline", "Lead Management", "LD", WF_CRM, [
      req(pty(txt("company_name", "Company / Prospect Name"))),
      sum(lkp("lead_source", "Lead Source", "lead_source")),
      sum(txt("contact_person", "Contact Person")),
      sum(txt("contact_phone", "Contact Number")),
      txt("contact_email", "Email ID"),
      lkp("city", "City", "city"),
      lkp("assigned_to", "Assigned Executive", "employee"),
      amt(num("expected_value", "Expected Business Value (₹)")),
      area("address", "Address / Location")
    ], { legacyTcode: "LDM-01", subtitle: "Prospect capture & lead pipeline (linked to live LDM-01 Lead Engine)." }),

    make("CRM", "CRM-02", "Lead Pipeline", "Lead Call Verification", "LCV", ["PENDING", "RECEIVED", "SWITCH OFF", "CALL CUT", "INVALID", "VERIFIED"], [
      req(pty(txt("company_name", "Lead / Company Name"))),
      sum(txt("lead_ref", "Lead Ref / Code")),
      sum(txt("contact_number", "Phone Number")),
      sum(sel("call_status", "Call Status", ["Received", "No Answer", "Switch Off", "Call Cut", "Invalid Number"])),
      sel("outcome", "Conversation Outcome", ["Interested", "Requested Callback", "Send Rate", "Not Interested", "Future Requirement"]),
      dt("next_followup_date", "Next Follow-up Date"),
      lkp("verified_by", "Verified By", "employee"),
      area("call_notes", "Call Remarks")
    ], { legacyTcode: "LDM-01", subtitle: "Outbound lead call verification & outcome tracking." }),

    make("CRM", "CRM-03", "Lead Pipeline", "Lead Business Profile", "LBP", WF_CRM, [
      req(pty(txt("company_name", "Company Name"))),
      sum(lkp("industry", "Industry / Sector", "std_generic")),
      sum(txt("monthly_volume", "Monthly Load Volume")),
      sum(txt("primary_lanes", "Primary Lanes / Routes")),
      txt("gstin", "GSTIN"),
      sel("transport_mode", "Preferred Mode", ["FTL", "PTL", "Container", "Trailer", "ODC", "Express"]),
      amt(num("annual_potential", "Annual Potential (₹)")),
      area("profile_notes", "Fleet / Material Requirements")
    ]),

    make("CRM", "CRM-04", "Enquiry & Engagement", "Customer Enquiry Entry (ENQ-01)", "ENQ", WF_CRM, [
      req(pty(lkp("customer_name", "Customer / Prospect", "party"))),
      sum(lkp("origin", "From Location", "location")),
      sum(lkp("destination", "To Location", "location")),
      sum(lkp("vehicle_type", "Vehicle Type", "std_generic")),
      txt("material_name", "Goods / Material"),
      num("weight_mt", "Weight (MT)"),
      dt("required_date", "Placement Required Date"),
      amt(num("target_rate", "Expected Rate (₹)")),
      lkp("owner", "Sales Owner", "employee"),
      area("notes", "Loading / Unloading Terms")
    ], { subtitle: "Standard customer transport enquiry (ENQ-01)." }),

    make("CRM", "CRM-05", "Enquiry & Engagement", "Customer Follow-up", "FUP", ["OPEN", "COMPLETED", "RESCHEDULED", "MISSED", "CANCELLED"], [
      req(pty(lkp("customer_name", "Customer / Prospect", "party"))),
      sum(txt("reference_no", "Enquiry / Quotation Ref")),
      sum(sel("channel", "Channel", ["Phone Call", "WhatsApp", "Email", "Meeting", "Site Visit"])),
      sum(dt("followup_date", "Next Follow-up Date")),
      sel("priority", "Priority", ["High", "Medium", "Low"]),
      lkp("assigned_to", "Assigned To", "employee"),
      area("summary", "Discussion Summary & Action")
    ]),

    make("CRM", "CRM-06", "Enquiry & Engagement", "Customer Interaction History", "INT", ["LOGGED", "ACTION REQUIRED", "CLOSED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(sel("interaction_type", "Interaction Type", ["Inbound Call", "Outbound Call", "Email", "Meeting", "Complaint", "Escalation"])),
      sum(txt("contact_person", "Contact Person")),
      sum(txt("subject", "Subject")),
      lkp("handled_by", "Handled By", "employee"),
      dt("interaction_date", "Interaction Date"),
      area("details", "Interaction Details")
    ]),

    make("CRM", "CRM-07", "Enquiry & Engagement", "Customer Visit Entry", "VST", ["PLANNED", "COMPLETED", "RESCHEDULED", "CANCELLED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(lkp("visited_by", "Visited By", "employee")),
      sum(lkp("location", "Visit Location / City", "city")),
      sum(sel("purpose", "Purpose", ["New Business", "Rate Discussion", "Payment Recovery", "Issue Resolution", "Relationship Visit"])),
      txt("met_person", "Person Met"),
      num("expense_amt", "Travel Expense (₹)"),
      dt("next_action_date", "Next Action Date"),
      area("mom", "Minutes of Meeting")
    ]),

    make("CRM", "CRM-08", "Enquiry & Engagement", "Customer Complaint / Feedback", "CMP", ["OPEN", "INVESTIGATING", "RESOLVED", "CLOSED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(sel("category", "Category", ["Delay", "Damage", "Shortage", "Billing Issue", "Driver Behaviour", "Feedback", "Other"])),
      sum(txt("lr_trip_ref", "LR / Trip / Invoice Ref")),
      sum(sel("severity", "Severity", ["Critical", "High", "Medium", "Low"])),
      lkp("assigned_to", "Owner", "employee"),
      amt(num("claim_amount", "Claim / Impact (₹)")),
      area("resolution", "Description & Resolution Notes")
    ]),

    make("CRM", "CRM-09", "Enquiry & Engagement", "Customer Communication", "COM", ["DRAFT", "SENT", "DELIVERED", "REPLIED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(sel("medium", "Medium", ["Email", "WhatsApp", "SMS", "Letter", "Portal"])),
      sum(txt("subject", "Subject / Template")),
      sum(txt("recipient", "To (Email / Phone)")),
      txt("ref_doc", "Linked Doc Ref"),
      lkp("sent_by", "Sent By", "employee"),
      area("message_body", "Message Content")
    ]),

    make("CRM", "CRM-10", "Quotation & Conversion", "Rate Quotation (QTN-01)", "QTN", ["DRAFT", "SENT", "APPROVED", "REVISED", "WON", "LOST"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("enquiry_ref", "Enquiry Ref")),
      sum(lkp("route", "Route / Lane", "route")),
      sum(lkp("vehicle_type", "Vehicle Type", "std_generic")),
      amt(num("quoted_rate", "Quoted Freight Rate (₹)")),
      sel("rate_basis", "Rate Basis", ["Per Trip", "Per MT", "Per KM", "Per Box", "Fixed Monthly"]),
      dt("valid_till", "Valid Until"),
      txt("payment_terms", "Payment Terms"),
      area("terms", "Detention, Loading & Special Terms")
    ]),

    make("CRM", "CRM-11", "Quotation & Conversion", "Quotation Revision", "QTR", ["DRAFT", "SENT", "APPROVED", "REJECTED"], [
      req(txt("quotation_ref", "Original Quotation No.")),
      sum(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("revision_no", "Revision # (R1/R2)")),
      num("previous_rate", "Previous Rate (₹)"),
      amt(num("revised_rate", "Revised Rate (₹)")),
      txt("revision_reason", "Reason for Revision"),
      dt("valid_till", "New Validity Date"),
      area("notes", "Revision Notes")
    ]),

    make("CRM", "CRM-12", "Quotation & Conversion", "Quotation Approval", "QTA", ["PENDING", "APPROVED", "REJECTED", "RETURNED"], [
      req(txt("quotation_ref", "Quotation / Revision No.")),
      sum(pty(lkp("customer_name", "Customer Name", "party"))),
      amt(num("quoted_amount", "Quoted Rate / Value (₹)")),
      sum(num("margin_pct", "Expected Margin (%)")),
      lkp("approver", "Approving Authority", "employee"),
      dt("decision_date", "Decision Date"),
      area("approval_notes", "Approval Conditions / Remarks")
    ]),

    make("CRM", "CRM-13", "Quotation & Conversion", "Customer Negotiation", "NEG", ["ONGOING", "AGREED", "DEADLOCK", "CLOSED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("quotation_ref", "Quotation Ref")),
      num("our_offer", "Our Rate Offer (₹)"),
      amt(num("customer_offer", "Customer Counter Offer (₹)")),
      num("final_rate", "Agreed Final Rate (₹)"),
      lkp("negotiator", "Sales Lead", "employee"),
      area("notes", "Negotiation Summary")
    ]),

    make("CRM", "CRM-14", "Quotation & Conversion", "Lost Business Reason", "LST", ["RECORDED", "REVIEWED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("ref_no", "Enquiry / Quotation Ref")),
      sum(sel("reason", "Primary Lost Reason", ["Price Too High", "Vehicle Unavailable", "Credit Terms", "Service History", "Competitor Won", "Cancelled by Client", "Other"])),
      txt("competitor", "Competitor Name"),
      amt(num("lost_value", "Estimated Lost Value (₹)")),
      area("learnings", "Action Plan / Learnings")
    ]),

    make("CRM", "CRM-15", "Quotation & Conversion", "Customer Onboarding", "ONB", ["DRAFT", "KYC PENDING", "CREDIT PENDING", "APPROVED", "ACTIVE"], [
      req(pty(txt("customer_name", "Customer Legal Name"))),
      sum(txt("gstin", "GSTIN")),
      sum(txt("pan", "PAN")),
      amt(num("credit_limit", "Approved Credit Limit (₹)")),
      num("credit_days", "Credit Days"),
      sel("kyc_status", "KYC Verification", ["Pending", "Partial", "Verified"]),
      lkp("branch", "Primary Branch", "branch"),
      lkp("account_manager", "Account Manager", "employee"),
      area("notes", "Billing & Onboarding Checklist Notes")
    ], { legacyTcode: "PRT-01" }),

    // =========================================================================
    // 04. OPERATION — 29 FORMS (OPS-01 .. OPS-29)
    // =========================================================================
    make("OPS", "OPS-01", "Order & Planning", "Transport Indent", "IND", WF_OPS, [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(lkp("from_loc", "Loading Point", "location")),
      sum(lkp("to_loc", "Unloading Point", "location")),
      sum(lkp("vehicle_type", "Vehicle Type", "std_generic")),
      txt("material", "Material / Cargo"),
      num("weight_mt", "Weight (MT)"),
      dt("placement_date", "Required Placement Date"),
      amt(num("freight_rate", "Agreed Freight (₹)")),
      area("instructions", "Special Instructions")
    ]),

    make("OPS", "OPS-02", "Order & Planning", "Transport Booking", "BKG", WF_OPS, [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("indent_ref", "Indent Ref")),
      sum(lkp("from_loc", "From City / Point", "location")),
      sum(lkp("to_loc", "To City / Point", "location")),
      sel("booking_type", "Booking Type", ["Own Fleet", "Attached Fleet", "Market Hire"]),
      num("weight_mt", "Booked Weight (MT)"),
      amt(num("booking_amount", "Booking Value (₹)")),
      lkp("branch", "Booking Branch", "branch"),
      area("remarks", "Remarks")
    ]),

    make("OPS", "OPS-03", "Order & Planning", "Load Planning", "LDP", WF_OPS, [
      req(txt("booking_ref", "Booking / Indent Ref")),
      sum(lkp("route", "Route", "route")),
      sum(sel("load_type", "Load Type", ["FTL", "PTL", "Consolidated", "Multi-Point"])),
      num("total_packages", "Total Packages"),
      sum(num("total_weight_mt", "Total Weight (MT)")),
      num("capacity_mt", "Vehicle Capacity (MT)"),
      txt("utilisation_pct", "Utilisation %"),
      area("plan_notes", "Stacking / Sequence Plan")
    ]),

    make("OPS", "OPS-04", "Placement & Dispatch", "Vehicle Placement", "VPL", ["PLANNED", "PLACED", "REJECTED", "REPORTED", "CANCELLED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("indent_ref", "Indent / Booking Ref")),
      sum(pty(lkp("customer_name", "Customer", "party"))),
      sum(lkp("driver_name", "Driver Name", "driver")),
      sel("fleet_type", "Fleet Source", ["Own", "Attached", "Market"]),
      lkp("broker_name", "Transporter / Broker", "party"),
      amt(num("hire_amount", "Market Hire (₹)")),
      area("notes", "Placement Remarks")
    ]),

    make("OPS", "OPS-05", "Placement & Dispatch", "Vehicle Allocation", "VAL", ["DRAFT", "ALLOCATED", "DISPATCHED", "RELEASED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("booking_ref", "Booking / Trip Ref")),
      sum(lkp("driver_name", "Assigned Driver", "driver")),
      sum(lkp("from_loc", "Origin", "location")),
      lkp("to_loc", "Destination", "location"),
      dt("allocation_date", "Allocation Date"),
      lkp("supervisor", "Allocated By", "employee"),
      area("notes", "Allocation Notes")
    ]),

    make("OPS", "OPS-06", "Placement & Dispatch", "Vehicle Reporting", "VRP", ["REPORTED", "WAITING", "UNDER LOADING", "DELAYED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("placement_ref", "Placement Ref")),
      sum(lkp("loading_point", "Reporting Point", "location")),
      sum(txt("reporting_time", "Reporting Date/Time")),
      num("odometer_km", "Odometer Reading (KM)"),
      sel("inspection_ok", "Vehicle Inspection", ["OK", "Minor Issue", "Rejected"]),
      area("remarks", "Gate Entry / Waiting Notes")
    ]),

    make("OPS", "OPS-07", "Placement & Dispatch", "Loading Instruction", "LDI", ["ISSUED", "IN PROGRESS", "COMPLETED", "CANCELLED"], [
      req(txt("booking_ref", "Booking / Indent Ref")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(lkp("loading_point", "Loading Point", "location")),
      txt("material", "Material / SKU"),
      num("qty", "Quantity / Packages"),
      num("target_weight", "Target Weight (MT)"),
      lkp("supervisor", "Loading Supervisor", "employee"),
      area("instructions", "Handling / Safety Instructions")
    ]),

    make("OPS", "OPS-08", "Placement & Dispatch", "Loading Confirmation", "LDC", ["CONFIRMED", "SHORT LOADED", "HOLD"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("instruction_ref", "Loading Instruction Ref")),
      sum(num("loaded_weight", "Loaded Weight (MT)")),
      sum(num("packages", "Packages Loaded")),
      txt("seal_no", "Seal / Lock No."),
      txt("gate_out_time", "Loading Complete Time"),
      lkp("confirmed_by", "Confirmed By", "employee"),
      area("remarks", "Condition / Weight Slip Notes")
    ]),

    make("OPS", "OPS-09", "Placement & Dispatch", "Goods Dispatch", "DSP", WF_OPS, [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("lr_no", "LR Number")),
      sum(pty(lkp("consignee", "Consignee", "party"))),
      sum(lkp("destination", "Destination", "location")),
      txt("eway_bill_no", "E-Way Bill No."),
      lkp("driver_name", "Driver Name", "driver"),
      dt("expected_eta", "Expected Delivery (ETA)"),
      amt(num("declared_value", "Invoice Value (₹)")),
      area("notes", "Dispatch Seal / Escort Notes")
    ]),

    make("OPS", "OPS-10", "Documentation & Compliance", "Lorry Receipt (LR)", "LR", ["DRAFT", "ISSUED", "IN TRANSIT", "DELIVERED", "POD RECEIVED", "CANCELLED"], [
      req(pty(lkp("consignor", "Consignor Name", "party"))),
      sum(pty(lkp("consignee", "Consignee Name", "party"))),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(lkp("from_loc", "From Location", "location")),
      lkp("to_loc", "To Location", "location"),
      txt("material", "Goods Description"),
      num("packages", "No. of Packages"),
      num("actual_weight", "Actual Weight (MT)"),
      num("charged_weight", "Charged Weight (MT)"),
      sel("freight_type", "Freight Basis", ["To-Pay", "TBB (Billed)", "Paid"]),
      amt(num("freight_amount", "Freight Amount (₹)")),
      txt("eway_bill_no", "E-Way Bill No."),
      area("remarks", "LR Remarks / Risk Type")
    ], { subtitle: "LR / Bilty / Consignment Note generation & register." }),

    make("OPS", "OPS-11", "Documentation & Compliance", "E-Way Bill", "EWB", ["ACTIVE", "EXTENDED", "DELIVERED", "EXPIRED", "CANCELLED"], [
      req(txt("ewb_no", "E-Way Bill Number")),
      sum(txt("lr_no", "Linked LR / Invoice Ref")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(dt("valid_upto", "Valid Upto Date")),
      pty(lkp("party_name", "Consignor / Party", "party")),
      txt("from_pin", "From PIN / State"),
      txt("to_pin", "To PIN / State"),
      num("distance_km", "Approx Distance (KM)"),
      amt(num("goods_value", "Consignment Value (₹)")),
      area("notes", "Part-B Update / Extension Notes")
    ]),

    make("OPS", "OPS-12", "Documentation & Compliance", "E-Invoice", "EINV", ["DRAFT", "IRN GENERATED", "CANCELLED"], [
      req(txt("invoice_no", "Tax Invoice No.")),
      sum(pty(lkp("customer_name", "Buyer / Customer", "party"))),
      sum(txt("irn", "IRN Hash")),
      sum(txt("ack_no", "Ack No.")),
      dt("ack_date", "Ack Date"),
      amt(num("taxable_value", "Taxable Value (₹)")),
      num("gst_amount", "GST Amount (₹)"),
      num("total_value", "Total Invoice Value (₹)"),
      area("notes", "E-Invoice Remarks")
    ]),

    make("OPS", "OPS-13", "Trip & Transit", "Trip Sheet", "TRP", WF_OPS, [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(lkp("driver_name", "Driver Name", "driver")),
      sum(lkp("route", "Route", "route")),
      sum(txt("lr_refs", "Linked LR(s)")),
      num("opening_km", "Opening Odometer (KM)"),
      num("closing_km", "Closing Odometer (KM)"),
      amt(num("trip_advance", "Driver Trip Advance (₹)")),
      num("diesel_litres", "Diesel Issued (Ltrs)"),
      area("remarks", "Trip Notes")
    ]),

    make("OPS", "OPS-14", "Trip & Transit", "Driver Assignment", "DAS", ["ASSIGNED", "ACTIVE", "COMPLETED", "REPLACED"], [
      req(lkp("driver_name", "Driver Name", "driver")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("trip_ref", "Trip / LR Ref")),
      txt("helper_name", "Helper / Co-Driver"),
      txt("license_no", "Licence No."),
      dt("license_expiry", "Licence Validity"),
      num("mobile", "Driver Mobile"),
      area("notes", "Handover Remarks")
    ]),

    make("OPS", "OPS-15", "Trip & Transit", "Route Planning", "RTP", ["PLANNED", "ACTIVE", "COMPLETED"], [
      req(txt("route_name", "Route Name")),
      sum(lkp("origin", "Origin", "location")),
      sum(lkp("destination", "Destination", "location")),
      sum(num("distance_km", "Distance (KM)")),
      num("est_hours", "Est. Transit Hours"),
      num("toll_count", "Toll Plazas"),
      amt(num("est_toll_cost", "Est. Toll + Route Cost (₹)")),
      area("via_points", "Checkposts / Stopovers / Restrictions")
    ]),

    make("OPS", "OPS-16", "Trip & Transit", "Transit Tracking", "TRK", ["ON TIME", "DELAYED", "HALTED", "REACHED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("trip_ref", "Trip / LR Ref")),
      sum(txt("current_location", "Current Location")),
      sum(num("remaining_km", "Remaining KM")),
      dt("updated_eta", "Revised ETA"),
      sel("source", "Tracking Source", ["GPS", "SIM Tracking", "Driver Call", "Branch Check"]),
      area("notes", "Transit Update / Delay Reason")
    ]),

    make("OPS", "OPS-17", "Trip & Transit", "Check Post / Border Entry", "CHK", ["CLEARED", "HELD", "PENALTY PAID"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("trip_ref", "Trip / LR Ref")),
      sum(txt("checkpost_name", "Check Post / Border")),
      sum(lkp("state_name", "State", "std_generic")),
      txt("entry_time", "Entry / Exit Time"),
      amt(num("fee_paid", "Border Fee / Fine (₹)")),
      txt("receipt_no", "Receipt No."),
      area("notes", "Inspection Notes")
    ]),

    make("OPS", "OPS-18", "Delivery & POD", "Delivery Confirmation", "DLV", ["PENDING", "DELIVERED", "PARTIAL", "REFUSED"], [
      req(txt("lr_no", "LR Number")),
      sum(pty(lkp("consignee", "Consignee", "party"))),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("delivered_at", "Delivery Date/Time")),
      txt("received_by", "Received By Name"),
      num("delivered_qty", "Delivered Qty / Pkgs"),
      sel("condition", "Delivery Condition", ["Clean", "Shortage", "Damaged", "Wet / Torn"]),
      area("notes", "Delivery Remarks")
    ]),

    make("OPS", "OPS-19", "Delivery & POD", "Proof of Delivery (POD)", "POD", ["PENDING", "RECEIVED", "VERIFIED", "DISPUTED", "SUBMITTED TO BILLING"], [
      req(txt("lr_no", "LR Number")),
      sum(pty(lkp("customer_name", "Customer / Party", "party"))),
      sum(dt("pod_received_date", "POD Received Date")),
      sum(sel("pod_type", "POD Type", ["Original Hard Copy", "Scanned Copy", "Digital E-POD"])),
      txt("courier_ref", "Courier / Upload Ref"),
      num("shortage_qty", "Shortage Qty"),
      num("damage_qty", "Damage Qty"),
      area("remarks", "Stamp / Signature Remarks")
    ]),

    make("OPS", "OPS-20", "Delivery & POD", "Unloading Confirmation", "ULC", ["IN PROGRESS", "COMPLETED", "DETAINED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("lr_no", "LR Number")),
      sum(lkp("unloading_point", "Unloading Point", "location")),
      txt("start_time", "Unloading Start"),
      txt("end_time", "Unloading Finish"),
      amt(num("hamali_cost", "Unloading / Hamali Charges (₹)")),
      num("detention_hrs", "Detention Hours"),
      area("notes", "Unloading Notes")
    ]),

    make("OPS", "OPS-21", "Exceptions & Incidents", "Shortage / Damage Report", "SDR", ["OPEN", "CLAIM RAISED", "SETTLED", "CLOSED"], [
      req(txt("lr_no", "LR Number")),
      sum(pty(lkp("customer_name", "Customer", "party"))),
      sum(sel("issue_type", "Type", ["Shortage", "Damage", "Pilferage", "Wet Cargo", "Accident Loss"])),
      num("short_qty", "Short / Damaged Qty"),
      amt(num("claim_value", "Estimated Claim (₹)")),
      sel("liability", "Liability", ["Transporter", "Driver", "Insurance", "Customer", "Shared"]),
      area("details", "Survey / Photo / Claim Details")
    ]),

    make("OPS", "OPS-22", "Exceptions & Incidents", "Vehicle Breakdown Report", "BRK", ["OPEN", "UNDER REPAIR", "RESOLVED", "CLOSED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("trip_ref", "Trip / LR Ref")),
      sum(txt("location", "Breakdown Location")),
      sum(sel("reason", "Reason", ["Engine", "Tyre Burst", "Clutch / Gear", "Brake", "Electrical", "Accident", "Other"])),
      txt("mechanic_vendor", "Workshop / Mechanic"),
      amt(num("repair_cost", "Estimated Repair (₹)")),
      txt("downtime_hrs", "Downtime Hours"),
      area("notes", "Rescue / Relief Vehicle Details")
    ]),

    make("OPS", "OPS-23", "Exceptions & Incidents", "Detention Record", "DET", ["OPEN", "BILLED", "WAIVED", "CLOSED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("lr_no", "LR / Trip Ref")),
      sum(pty(lkp("party_name", "Customer / Party", "party"))),
      sel("stage", "Detention At", ["Loading Point", "Unloading Point", "Border / Checkpost"]),
      num("free_hours", "Free Hours Allowed"),
      num("actual_hours", "Total Halting Hours"),
      amt(num("detention_amount", "Detention Chargeable (₹)")),
      area("reason", "Reason for Detention")
    ]),

    make("OPS", "OPS-24", "Closure & Special Ops", "Trip Closure", "TCL", ["PENDING AUDIT", "CLOSED", "SENT TO BILLING"], [
      req(txt("trip_ref", "Trip Sheet Ref")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(num("total_km", "Total Trip KM")),
      sum(num("diesel_used", "Diesel Consumed (L)")),
      num("mileage", "Actual KMPL"),
      amt(num("net_settlement", "Driver Balance / Settlement (₹)")),
      sel("pod_ok", "POD Received?", ["Yes", "Pending", "With Remarks"]),
      area("notes", "Audit & Closure Remarks")
    ]),

    make("OPS", "OPS-25", "Closure & Special Ops", "Transport Cancellation", "CNL", ["REQUESTED", "APPROVED", "CLOSED"], [
      req(txt("ref_no", "Indent / Booking / LR Ref")),
      sum(pty(lkp("customer_name", "Customer / Party", "party"))),
      sum(sel("reason", "Cancellation Reason", ["Customer Cancelled", "Vehicle Breakdown", "Material Not Ready", "Rate Dispute", "Duplicate Entry"])),
      amt(num("cancellation_fee", "Dry Run / Penalty (₹)")),
      lkp("approved_by", "Approved By", "employee"),
      area("notes", "Cancellation Remarks")
    ]),

    make("OPS", "OPS-26", "Closure & Special Ops", "Return Load Management", "RTL", ["AVAILABLE", "BOOKED", "IN TRANSIT", "CLOSED"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(lkp("from_loc", "Available At", "location")),
      sum(lkp("to_loc", "Return Destination", "location")),
      pty(lkp("customer_name", "Return Customer / Broker", "party")),
      amt(num("return_freight", "Return Freight (₹)")),
      txt("material", "Return Material"),
      area("notes", "Empty Run Saved / Remarks")
    ]),

    make("OPS", "OPS-27", "Closure & Special Ops", "Multi-Point Delivery", "MPD", WF_OPS, [
      req(txt("trip_ref", "Trip Sheet Ref")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(num("stop_count", "Total Delivery Stops")),
      txt("drop_sequence", "Drop Sequence (Cities)"),
      num("completed_stops", "Completed Stops"),
      amt(num("extra_drop_charge", "Multi-Drop Charges (₹)")),
      area("stop_details", "Stop-wise LR & Status Details")
    ]),

    make("OPS", "OPS-28", "Closure & Special Ops", "Consignment Tracking", "CTK", ["BOOKED", "LOADED", "IN TRANSIT", "OUT FOR DELIVERY", "DELIVERED"], [
      req(txt("lr_no", "LR / Consignment No.")),
      sum(pty(lkp("customer_name", "Customer", "party"))),
      sum(txt("current_status", "Milestone / Event")),
      sum(txt("location", "Last Scanned Location")),
      dt("eta_date", "ETA Date"),
      lkp("vehicle_no", "Vehicle No.", "vehicle"),
      area("notes", "Customer Visibility Remarks")
    ]),

    make("OPS", "OPS-29", "Closure & Special Ops", "Freight Reconciliation", "FRC", ["PENDING", "MATCHED", "VARIANCE", "APPROVED"], [
      req(txt("lr_no", "LR / Trip Ref")),
      sum(pty(lkp("party_name", "Customer / Transporter", "party"))),
      num("billed_amount", "Billed Freight (₹)"),
      num("actual_amount", "Contract / Actual Freight (₹)"),
      amt(num("variance", "Variance (₹)")),
      txt("variance_reason", "Variance Reason"),
      area("notes", "Reconciliation Remarks")
    ]),

    // =========================================================================
    // 05. FINANCE — 25 FORMS (FIN-01 .. FIN-25)
    // =========================================================================
    make("FIN", "FIN-01", "Billing & Receivables", "Sales Invoice", "INV", WF_FIN, [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("lr_refs", "Linked LR / Trip Ref")),
      num("taxable_amount", "Taxable Value (₹)"),
      num("gst_amount", "GST Amount (₹)"),
      amt(num("total_amount", "Total Invoice (₹)")),
      dt("due_date", "Due Date"),
      lkp("gl_account", "Income GL", "gl"),
      area("narration", "Invoice Narration")
    ], { legacyTcode: "VCH-SAL" }),

    make("FIN", "FIN-02", "Billing & Payables", "Purchase Bill", "PUR", WF_FIN, [
      req(pty(lkp("vendor_name", "Vendor / Transporter", "party"))),
      sum(txt("vendor_bill_no", "Vendor Bill No.")),
      num("taxable_amount", "Taxable Value (₹)"),
      num("gst_amount", "GST Amount (₹)"),
      amt(num("total_amount", "Total Bill (₹)")),
      dt("due_date", "Due Date"),
      lkp("gl_account", "Expense GL", "gl"),
      area("narration", "Bill Narration")
    ], { legacyTcode: "VCH-PUR" }),

    make("FIN", "FIN-03", "Cash & Bank", "Customer Receipt", "RCT", WF_FIN, [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(sel("mode", "Receipt Mode", ["NEFT / RTGS", "UPI", "Cheque", "Cash", "IMPS"])),
      sum(txt("utr_cheque_no", "UTR / Cheque No.")),
      txt("against_invoice", "Against Invoice No."),
      amt(num("amount", "Amount Received (₹)")),
      num("tds_deducted", "TDS Deducted (₹)"),
      lkp("bank_account", "Deposit Bank / Cash GL", "gl"),
      area("narration", "Receipt Narration")
    ]),

    make("FIN", "FIN-04", "Cash & Bank", "Vendor Payment", "VPY", WF_FIN, [
      req(pty(lkp("vendor_name", "Vendor / Transporter", "party"))),
      sum(sel("mode", "Payment Mode", ["NEFT / RTGS", "UPI", "Cheque", "Cash", "IMPS"])),
      sum(txt("utr_cheque_no", "UTR / Cheque No.")),
      txt("against_bill", "Against Bill / Hire Ref"),
      amt(num("amount", "Amount Paid (₹)")),
      num("tds_deducted", "TDS Deducted (₹)"),
      lkp("bank_account", "Paid From Bank / Cash GL", "gl"),
      area("narration", "Payment Narration")
    ]),

    make("FIN", "FIN-05", "Vouchers", "Payment Voucher", "PV", WF_FIN, [
      req(pty(lkp("paid_to", "Paid To (Party / Ledger)", "party"))),
      sum(lkp("debit_gl", "Debit Ledger", "gl")),
      lkp("credit_gl", "Credit Cash/Bank GL", "gl"),
      sel("mode", "Mode", ["Bank Transfer", "Cheque", "Cash", "UPI"]),
      txt("ref_no", "Cheque / Ref No."),
      amt(num("amount", "Amount (₹)")),
      area("narration", "Narration")
    ]),

    make("FIN", "FIN-06", "Vouchers", "Receipt Voucher", "RV", WF_FIN, [
      req(pty(lkp("received_from", "Received From", "party"))),
      sum(lkp("credit_gl", "Credit Ledger", "gl")),
      lkp("debit_gl", "Debit Cash/Bank GL", "gl"),
      sel("mode", "Mode", ["Bank Transfer", "Cheque", "Cash", "UPI"]),
      txt("ref_no", "Cheque / Ref No."),
      amt(num("amount", "Amount (₹)")),
      area("narration", "Narration")
    ]),

    make("FIN", "FIN-07", "Vouchers", "Journal Voucher", "JV", WF_FIN, [
      req(lkp("debit_gl", "Debit GL Account", "gl")),
      sum(lkp("credit_gl", "Credit GL Account", "gl")),
      amt(num("amount", "Journal Amount (₹)")),
      lkp("cost_center", "Cost Center / Branch", "branch"),
      txt("ref_doc", "Reference Doc"),
      area("narration", "Journal Narration")
    ]),

    make("FIN", "FIN-08", "Vouchers", "Contra Voucher", "CV", WF_FIN, [
      req(lkp("from_gl", "From Cash / Bank GL", "gl")),
      sum(lkp("to_gl", "To Cash / Bank GL", "gl")),
      sum(sel("transfer_type", "Type", ["Cash Deposit", "Cash Withdrawal", "Bank Transfer"])),
      txt("ref_no", "Slip / UTR No."),
      amt(num("amount", "Transfer Amount (₹)")),
      area("narration", "Narration")
    ]),

    make("FIN", "FIN-09", "Vouchers", "Debit Note", "DN", WF_FIN, [
      req(pty(lkp("party_name", "Vendor / Party", "party"))),
      sum(txt("original_doc", "Original Bill / Invoice Ref")),
      txt("reason", "Reason (Shortage / Rate Diff)"),
      amt(num("amount", "Debit Amount (₹)")),
      num("gst_amount", "GST Impact (₹)"),
      area("narration", "Remarks")
    ]),

    make("FIN", "FIN-10", "Vouchers", "Credit Note", "CN", WF_FIN, [
      req(pty(lkp("party_name", "Customer / Party", "party"))),
      sum(txt("original_doc", "Original Invoice Ref")),
      txt("reason", "Reason (Discount / Claim / Return)"),
      amt(num("amount", "Credit Amount (₹)")),
      num("gst_amount", "GST Impact (₹)"),
      area("narration", "Remarks")
    ]),

    make("FIN", "FIN-11", "Outstanding & Freight", "Customer Outstanding", "COS", ["OPEN", "OVERDUE", "PARTIAL", "SETTLED"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("invoice_no", "Invoice No.")),
      dt("due_date", "Due Date"),
      num("invoice_amt", "Invoice Amount (₹)"),
      amt(num("pending_amt", "Pending Balance (₹)")),
      sel("age_bucket", "Ageing Bucket", ["0-30 Days", "31-60 Days", "61-90 Days", "90+ Days"]),
      area("followup", "Collection Remarks")
    ]),

    make("FIN", "FIN-12", "Outstanding & Freight", "Vendor Outstanding", "VOS", ["OPEN", "OVERDUE", "PARTIAL", "SETTLED"], [
      req(pty(lkp("vendor_name", "Vendor / Transporter", "party"))),
      sum(txt("bill_no", "Bill / Hire No.")),
      dt("due_date", "Due Date"),
      num("bill_amt", "Bill Amount (₹)"),
      amt(num("pending_amt", "Payable Balance (₹)")),
      sel("age_bucket", "Ageing Bucket", ["0-30 Days", "31-60 Days", "61-90 Days", "90+ Days"]),
      area("notes", "Payment Remarks")
    ]),

    make("FIN", "FIN-13", "Outstanding & Freight", "Freight Payable", "FRP", ["PENDING", "APPROVED", "PAID"], [
      req(pty(lkp("transporter_name", "Transporter / Broker", "party"))),
      sum(txt("lr_trip_ref", "LR / Trip / Vehicle Ref")),
      num("hire_amount", "Total Hire (₹)"),
      num("advance_paid", "Advance Paid (₹)"),
      num("tds_amt", "TDS (₹)"),
      amt(num("balance_payable", "Balance Payable (₹)")),
      area("notes", "POD / Claim Deduction Notes")
    ]),

    make("FIN", "FIN-14", "Outstanding & Freight", "Freight Receivable", "FRR", ["PENDING", "BILLED", "PARTIAL", "COLLECTED"], [
      req(pty(lkp("customer_name", "Customer", "party"))),
      sum(txt("lr_ref", "LR / Invoice Ref")),
      num("freight_amt", "Freight Amount (₹)"),
      num("extra_charges", "Detention / Extra (₹)"),
      amt(num("receivable_amt", "Net Receivable (₹)")),
      dt("due_date", "Expected Receipt Date"),
      area("notes", "Notes")
    ]),

    make("FIN", "FIN-15", "Fleet & Trip Finance", "Driver Advance", "DAD", ["DRAFT", "PAID", "SETTLED", "CANCELLED"], [
      req(lkp("driver_name", "Driver Name", "driver")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("trip_ref", "Trip Sheet Ref")),
      sel("mode", "Payment Mode", ["Cash", "Fuel Card", "UPI", "Bank Transfer"]),
      amt(num("advance_amount", "Advance Amount (₹)")),
      area("purpose", "Purpose / Route Notes")
    ]),

    make("FIN", "FIN-16", "Fleet & Trip Finance", "Trip Expense", "TEX", WF_FIN, [
      req(txt("trip_ref", "Trip Sheet Ref")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(sel("expense_head", "Expense Head", ["Diesel / Fuel", "Toll / FASTag", "Driver Bata", "Loading / Unloading", "Border / RTO", "Parking", "Misc"])),
      amt(num("amount", "Amount (₹)")),
      txt("bill_ref", "Bill / Slip Ref"),
      lkp("gl_account", "Expense GL", "gl"),
      area("remarks", "Remarks")
    ]),

    make("FIN", "FIN-17", "Fleet & Trip Finance", "Vehicle Expense", "VEX", WF_FIN, [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(sel("expense_type", "Expense Type", ["Maintenance / Repair", "Tyre", "Battery", "Insurance", "Fitness / Permit", "Road Tax", "Spare Parts", "Other"])),
      pty(lkp("vendor_name", "Vendor / Workshop", "party")),
      txt("bill_no", "Invoice No."),
      amt(num("amount", "Amount (₹)")),
      lkp("gl_account", "Expense GL", "gl"),
      area("remarks", "Remarks")
    ]),

    make("FIN", "FIN-18", "Books & Reconciliation", "Cash Book", "CBK", ["OPEN", "VERIFIED", "CLOSED"], [
      req(lkp("branch", "Branch", "branch")),
      sum(sel("entry_type", "Type", ["RECEIPT", "PAYMENT"])),
      sum(lkp("ledger", "Particulars / Ledger", "gl")),
      txt("voucher_ref", "Voucher Ref"),
      amt(num("amount", "Amount (₹)")),
      num("closing_balance", "Running Balance (₹)"),
      area("narration", "Narration")
    ]),

    make("FIN", "FIN-19", "Books & Reconciliation", "Bank Reconciliation", "BRS", ["DRAFT", "RECONCILED", "DISCREPANCY"], [
      req(lkp("bank_gl", "Bank Account / GL", "gl")),
      sum(txt("statement_period", "Statement Month")),
      num("book_balance", "Balance as per Books (₹)"),
      num("bank_balance", "Balance as per Bank (₹)"),
      amt(num("difference", "Unreconciled Diff (₹)")),
      area("notes", "Unpresented Cheques / Direct Credits")
    ]),

    make("FIN", "FIN-20", "Books & Reconciliation", "Petty Cash", "PTC", WF_FIN, [
      req(lkp("branch", "Branch", "branch")),
      sum(txt("spent_by", "Custodian / Staff")),
      sum(sel("category", "Category", ["Office Supplies", "Local Conveyance", "Tea / Refreshment", "Courier", "Repair", "Misc"])),
      amt(num("amount", "Amount (₹)")),
      txt("receipt_ref", "Bill / Voucher No."),
      area("remarks", "Description")
    ]),

    make("FIN", "FIN-21", "Assets, Tax & Closing", "TDS Payable", "TDP", ["PENDING", "CHALLAN PREPARED", "PAID", "FILED"], [
      req(pty(lkp("deductee", "Deductee / Vendor", "party"))),
      sum(txt("section", "TDS Section (194C/194I/194J)")),
      num("base_amount", "Base Amount (₹)"),
      amt(num("tds_amount", "TDS Amount (₹)")),
      txt("challan_no", "Challan / BSR No."),
      dt("due_date", "Deposit Due Date"),
      area("notes", "Remarks")
    ]),

    make("FIN", "FIN-22", "Assets, Tax & Closing", "Fixed Asset Register", "FAR", ["ACTIVE", "UNDER REPAIR", "DISPOSED", "SOLD"], [
      req(txt("asset_name", "Asset Name")),
      sum(sel("asset_class", "Asset Class", ["Commercial Vehicle", "Trailer / Body", "Computer / IT", "Office Furniture", "Machinery", "Building", "Land"])),
      sum(lkp("branch", "Branch / Location", "branch")),
      dt("purchase_date", "Purchase Date"),
      amt(num("cost", "Gross Block Cost (₹)")),
      num("useful_life_yrs", "Useful Life (Yrs)"),
      lkp("asset_gl", "Asset GL", "gl"),
      area("notes", "Serial / RC / Invoice Ref")
    ]),

    make("FIN", "FIN-23", "Assets, Tax & Closing", "Depreciation", "DEP", ["DRAFT", "POSTED", "APPROVED"], [
      req(txt("asset_ref", "Asset / Vehicle Ref")),
      sum(sel("method", "Method", ["SLM (Companies Act)", "WDV (Companies Act)", "WDV (Income Tax)"])),
      txt("period", "FY / Period"),
      num("opening_wdv", "Opening WDV (₹)"),
      amt(num("dep_amount", "Depreciation Amount (₹)")),
      num("closing_wdv", "Closing WDV (₹)"),
      area("notes", "Schedule Notes")
    ]),

    make("FIN", "FIN-24", "Assets, Tax & Closing", "Cost Centre Allocation", "CCA", ["DRAFT", "POSTED", "APPROVED"], [
      req(lkp("cost_center", "Cost Center / Dept", "department")),
      sum(lkp("gl_account", "Expense / Income GL", "gl")),
      txt("voucher_ref", "Source Voucher Ref"),
      num("alloc_pct", "Allocation %"),
      amt(num("alloc_amount", "Allocated Amount (₹)")),
      lkp("branch", "Branch", "branch"),
      area("notes", "Allocation Notes")
    ]),

    make("FIN", "FIN-25", "Assets, Tax & Closing", "Financial Year Closing", "FYC", ["OPEN", "CHECKLIST PENDING", "AUDITED", "CLOSED"], [
      req(txt("financial_year", "Financial Year (e.g. 2025-26)")),
      sum(lkp("branch", "Branch / Scope", "branch")),
      amt(num("net_profit", "Net Profit / Loss (₹)")),
      sel("audit_status", "Audit Status", ["Pending", "In Audit", "Signed Off"]),
      lkp("approved_by", "Approved By", "employee"),
      area("checklist", "Closing Entries & Carry-Forward Notes")
    ]),

    // =========================================================================
    // 06. TAX & REGULATORY — 20 FORMS (TAX-01 .. TAX-20)
    // =========================================================================
    make("TAX", "TAX-01", "GST Registers & Returns", "GST Outward Register", "GSO", WF_TAX, [
      req(txt("invoice_no", "Invoice No.")),
      sum(pty(lkp("customer_name", "Customer / Buyer", "party"))),
      sum(txt("gstin", "Customer GSTIN")),
      num("taxable_value", "Taxable Value (₹)"),
      amt(num("gst_total", "Total GST (₹)")),
      txt("hsn_sac", "HSN / SAC"),
      sel("supply_type", "Supply Type", ["Inter-State (IGST)", "Intra-State (CGST+SGST)", "Exempt", "RCM"]),
      area("notes", "Remarks")
    ], { legacyTcode: "GST-REG", aliasTcode: "TXR-01", subtitle: "Outward GST invoice register (TAX-01 in Module 06; T-code alias TXR-01 preserves Income Tax Master TAX-01)." }),

    make("TAX", "TAX-02", "GST Registers & Returns", "GST Inward Register", "GSI", WF_TAX, [
      req(txt("bill_no", "Supplier Bill No.")),
      sum(pty(lkp("supplier_name", "Supplier Name", "party"))),
      sum(txt("gstin", "Supplier GSTIN")),
      num("taxable_value", "Taxable Value (₹)"),
      amt(num("itc_amount", "ITC / GST Amount (₹)")),
      sel("itc_eligibility", "ITC Eligibility", ["Eligible", "Ineligible", "Blocked u/s 17(5)", "RCM"]),
      area("notes", "Remarks")
    ], { legacyTcode: "GST-REG" }),

    make("TAX", "TAX-03", "GST Registers & Returns", "GSTR-1 Preparation", "G1", WF_TAX, [
      req(txt("return_period", "Return Period (MM-YYYY)")),
      sum(txt("gstin", "Company GSTIN")),
      num("b2b_count", "B2B Invoices Count"),
      num("taxable_total", "Total Taxable (₹)"),
      amt(num("tax_liability", "Output Tax (₹)")),
      dt("filing_date", "Filing Date"),
      txt("arn", "ARN Number"),
      area("notes", "HSN Summary / Nil / Amendment Notes")
    ]),

    make("TAX", "TAX-04", "GST Registers & Returns", "GSTR-3B Preparation", "G3B", WF_TAX, [
      req(txt("return_period", "Return Period (MM-YYYY)")),
      sum(txt("gstin", "Company GSTIN")),
      num("output_gst", "Output GST (₹)"),
      num("itc_claimed", "ITC Claimed (₹)"),
      num("rcm_liability", "RCM Liability (₹)"),
      amt(num("net_cash_paid", "Net Cash Payable (₹)")),
      txt("arn", "ARN Number"),
      area("notes", "Interest / Late Fee Notes")
    ]),

    make("TAX", "TAX-05", "GST Registers & Returns", "GSTR-2B Reconciliation", "G2B", ["PENDING", "MATCHED", "MISMATCH", "ACTIONED"], [
      req(txt("return_period", "Period (MM-YYYY)")),
      sum(pty(lkp("supplier_name", "Supplier", "party"))),
      txt("invoice_ref", "Invoice No."),
      num("books_gst", "Books GST (₹)"),
      num("portal_gst", "GSTR-2B GST (₹)"),
      amt(num("diff", "Difference (₹)")),
      sel("status_tag", "Match Status", ["Matched", "Missing in 2B", "Missing in Books", "Value Mismatch"]),
      area("notes", "Vendor Follow-up Remarks")
    ]),

    make("TAX", "TAX-06", "GST Registers & Returns", "ITC Reconciliation", "ITC", ["PENDING", "RECONCILED", "REVERSED"], [
      req(txt("return_period", "Period (MM-YYYY)")),
      sum(txt("ledger_type", "Ledger (IGST/CGST/SGST)")),
      num("opening_itc", "Opening ITC (₹)"),
      num("availed_itc", "Availed in Period (₹)"),
      num("reversed_itc", "Reversed / Rule 42/43 (₹)"),
      amt(num("closing_itc", "Closing Balance (₹)")),
      area("notes", "Notes")
    ]),

    make("TAX", "TAX-07", "GST Registers & Returns", "GST Payment", "GSP", ["DRAFT", "CHALLAN CREATED", "PAID"], [
      req(txt("return_period", "Period (MM-YYYY)")),
      sum(txt("cpin", "CPIN / Challan No.")),
      txt("cin", "CIN / Bank Ref"),
      num("igst_paid", "IGST (₹)"),
      num("cgst_paid", "CGST (₹)"),
      num("sgst_paid", "SGST (₹)"),
      amt(num("total_paid", "Total Challan Paid (₹)")),
      area("notes", "Electronic Cash Ledger Notes")
    ]),

    make("TAX", "TAX-08", "GST Registers & Returns", "GST Refund", "GSR", ["DRAFT", "FILED", "UNDER SCRUTINY", "SANCTIONED", "REJECTED"], [
      req(txt("arn", "RFD-01 ARN No.")),
      sum(sel("refund_type", "Refund Category", ["Excess Cash Balance", "Inverted Duty", "Export", "Wrong Tax Paid"])),
      txt("period", "Claim Period"),
      amt(num("claim_amount", "Refund Claimed (₹)")),
      num("sanctioned_amount", "Sanctioned Amount (₹)"),
      area("notes", "Deficiency Memo / Order Notes")
    ]),

    make("TAX", "TAX-09", "E-Compliance Registers", "E-Way Bill Register", "EWR", ["ACTIVE", "EXTENDED", "DELIVERED", "EXPIRED", "CANCELLED"], [
      req(txt("ewb_no", "E-Way Bill No.")),
      sum(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(pty(lkp("party_name", "Party Name", "party"))),
      txt("doc_no", "LR / Invoice Ref"),
      dt("valid_upto", "Valid Upto"),
      amt(num("goods_value", "Consignment Value (₹)")),
      area("notes", "Status Remarks")
    ]),

    make("TAX", "TAX-10", "E-Compliance Registers", "E-Invoice Register", "EIR", ["GENERATED", "CANCELLED", "ERROR"], [
      req(txt("invoice_no", "Invoice No.")),
      sum(txt("irn", "IRN")),
      sum(pty(lkp("customer_name", "Customer", "party"))),
      dt("ack_date", "Ack Date"),
      amt(num("invoice_value", "Invoice Value (₹)")),
      area("notes", "Notes")
    ]),

    make("TAX", "TAX-11", "TDS, TCS & Income Tax", "TDS Deduction", "TDD", ["DEDUCTED", "PENDING DEPOSIT", "DEPOSITED"], [
      req(pty(lkp("deductee", "Deductee Name", "party"))),
      sum(txt("pan", "PAN")),
      sum(txt("section", "TDS Section")),
      num("gross_amount", "Gross Bill (₹)"),
      num("rate_pct", "Rate %"),
      amt(num("tds_amount", "TDS Deducted (₹)")),
      area("notes", "Notes")
    ]),

    make("TAX", "TAX-12", "TDS, TCS & Income Tax", "TDS Payment", "TDM", ["DRAFT", "PAID", "VERIFIED"], [
      req(txt("challan_no", "Challan 281 No.")),
      sum(txt("section", "Section")),
      txt("period", "Month / Quarter"),
      txt("bsr_code", "BSR Code"),
      amt(num("amount_paid", "Amount Paid (₹)")),
      dt("deposit_date", "Deposit Date"),
      area("notes", "Notes")
    ]),

    make("TAX", "TAX-13", "TDS, TCS & Income Tax", "TDS Return", "TDR", ["DRAFT", "PREPARED", "FILED", "REVISED"], [
      req(sel("form_type", "Return Form", ["24Q (Salary)", "26Q (Non-Salary)", "27Q (Foreign)", "27EQ (TCS)"])),
      sum(txt("quarter", "Quarter (Q1-Q4)")),
      txt("fy", "Financial Year"),
      txt("token_no", "PRN / Token No."),
      amt(num("total_tds", "Total TDS Reported (₹)")),
      dt("filed_date", "Filed Date"),
      area("notes", "FVU / Justification Report Notes")
    ]),

    make("TAX", "TAX-14", "TDS, TCS & Income Tax", "TCS Collection", "TCC", ["COLLECTED", "DEPOSITED", "REPORTED"], [
      req(pty(lkp("party_name", "Buyer / Party", "party"))),
      sum(txt("section", "TCS Section")),
      num("base_value", "Base Value (₹)"),
      num("rate_pct", "Rate %"),
      amt(num("tcs_amount", "TCS Collected (₹)")),
      area("notes", "Notes")
    ]),

    make("TAX", "TAX-15", "TDS, TCS & Income Tax", "TCS Return", "TCR", ["DRAFT", "PREPARED", "FILED"], [
      req(txt("quarter", "Quarter (Q1-Q4)")),
      sum(txt("fy", "Financial Year")),
      txt("token_no", "27EQ Token No."),
      amt(num("total_tcs", "Total TCS (₹)")),
      dt("filed_date", "Filed Date"),
      area("notes", "Remarks")
    ]),

    make("TAX", "TAX-16", "TDS, TCS & Income Tax", "Income Tax Computation", "ITC-CMP", ["DRAFT", "REVIEWED", "FINALIZED"], [
      req(txt("assessment_year", "Assessment Year (e.g. AY 2026-27)")),
      num("gross_income", "Net Profit Before Tax (₹)"),
      num("add_backs", "Disallowances / Add-backs (₹)"),
      num("deductions", "Deductions / Dep (₹)"),
      amt(num("tax_payable", "Estimated Tax Payable (₹)")),
      area("notes", "Computation Notes")
    ]),

    make("TAX", "TAX-17", "TDS, TCS & Income Tax", "Tax Audit Information", "TAI", ["OPEN", "IN AUDIT", "SUBMITTED", "FILED"], [
      req(txt("fy", "Financial Year")),
      sum(sel("form_no", "Form / Clause", ["Form 3CA", "Form 3CB", "Form 3CD", "44AB Working"])),
      txt("auditor_name", "CA Firm / Auditor"),
      txt("udin", "UDIN"),
      dt("due_date", "Due Date"),
      area("notes", "Clause Queries / Pending Documents")
    ]),

    make("TAX", "TAX-18", "Compliance & Orders", "Compliance Calendar", "CCL", ["UPCOMING", "DUE SOON", "OVERDUE", "COMPLETED"], [
      req(txt("compliance_name", "Compliance / Filing Name")),
      sum(sel("law", "Act / Law", ["GST", "Income Tax / TDS", "PF / ESIC", "PTAX", "RTO / Transport", "Companies Act"])),
      sum(dt("due_date", "Due Date")),
      lkp("owner", "Responsible Person", "employee"),
      sel("frequency", "Frequency", ["Monthly", "Quarterly", "Half-Yearly", "Annual", "One-Time"]),
      area("notes", "Action Notes")
    ]),

    make("TAX", "TAX-19", "Compliance & Orders", "Notice & Order Management", "NTC", ["RECEIVED", "REPLY DRAFTED", "REPLIED", "HEARING", "CLOSED"], [
      req(txt("notice_no", "Notice / DIN No.")),
      sum(sel("department", "Authority", ["GST Department", "Income Tax", "TDS / TRACES", "Labour / PF / ESIC", "RTO"])),
      sum(dt("reply_due_date", "Reply Due Date")),
      amt(num("demand_amount", "Demand Amount (₹)")),
      lkp("handler", "Consultant / Owner", "employee"),
      area("summary", "Notice Summary & Reply Status")
    ]),

    make("TAX", "TAX-20", "Compliance & Orders", "Regulatory Document Register", "RDR", ["ACTIVE", "EXPIRING SOON", "EXPIRED", "ARCHIVED"], [
      req(txt("doc_name", "Document Title")),
      sum(sel("doc_type", "Type", ["GST Certificate", "PAN / TAN", "CIN / MOA", "Udyam / MSME", "Shop Act", "PF/ESIC Code", "Trade Licence"])),
      txt("doc_number", "Registration No."),
      dt("valid_from", "Issue Date"),
      sum(dt("valid_till", "Expiry Date")),
      lkp("branch", "Branch", "branch"),
      area("notes", "Storage / Renewal Notes")
    ]),

    // =========================================================================
    // 07. REPORT — 22 REPORTS (RPT-01 .. RPT-22)
    // =========================================================================
    make("RPT", "RPT-01", "CRM & Sales Reports", "Lead Report", "RPT", [], [], { sourceForms: ["CRM-01", "CRM-02", "CRM-03"], legacyTcode: "RPT-01", aliasTcode: "RPT-LD" }),
    make("RPT", "RPT-02", "CRM & Sales Reports", "Enquiry Report", "RPT", [], [], { sourceForms: ["CRM-04", "CRM-05", "CRM-06", "CRM-07"] }),
    make("RPT", "RPT-03", "CRM & Sales Reports", "Quotation Report", "RPT", [], [], { sourceForms: ["CRM-10", "CRM-11", "CRM-12", "CRM-13", "CRM-14"] }),
    make("RPT", "RPT-04", "Operation Reports", "Booking Report", "RPT", [], [], { sourceForms: ["OPS-02", "OPS-03", "OPS-25"] }),
    make("RPT", "RPT-05", "Operation Reports", "Indent Report", "RPT", [], [], { sourceForms: ["OPS-01", "OPS-04", "OPS-05"] }),
    make("RPT", "RPT-06", "Operation Reports", "Vehicle Utilisation Report", "RPT", [], [], { sourceForms: ["OPS-04", "OPS-05", "OPS-13", "OPS-26"] }),
    make("RPT", "RPT-07", "Operation Reports", "Trip Register", "RPT", [], [], { sourceForms: ["OPS-13", "OPS-14", "OPS-24"] }),
    make("RPT", "RPT-08", "Operation Reports", "LR Register", "RPT", [], [], { sourceForms: ["OPS-10", "OPS-09", "OPS-28"] }),
    make("RPT", "RPT-09", "Operation Reports", "E-Way Bill Report", "RPT", [], [], { sourceForms: ["OPS-11", "TAX-09"] }),
    make("RPT", "RPT-10", "Operation Reports", "Delivery Status Report", "RPT", [], [], { sourceForms: ["OPS-18", "OPS-20", "OPS-27", "OPS-28"] }),
    make("RPT", "RPT-11", "Operation Reports", "POD Pending Report", "RPT", [], [], { sourceForms: ["OPS-19", "OPS-18", "OPS-21"] }),
    make("RPT", "RPT-12", "Finance Reports", "Customer Outstanding Report", "RPT", [], [], { sourceForms: ["FIN-11", "FIN-14", "FIN-01", "FIN-03"] }),
    make("RPT", "RPT-13", "Finance Reports", "Vendor Outstanding Report", "RPT", [], [], { sourceForms: ["FIN-12", "FIN-13", "FIN-02", "FIN-04"] }),
    make("RPT", "RPT-14", "Finance Reports", "Freight Profitability Report", "RPT", [], [], { sourceForms: ["FIN-14", "FIN-13", "OPS-29", "FIN-16"] }),
    make("RPT", "RPT-15", "Finance Reports", "Trip Expense Report", "RPT", [], [], { sourceForms: ["FIN-16", "FIN-15"] }),
    make("RPT", "RPT-16", "Finance Reports", "Vehicle Expense Report", "RPT", [], [], { sourceForms: ["FIN-17", "OPS-22"] }),
    make("RPT", "RPT-17", "Tax Reports", "GST Reports", "RPT", [], [], { sourceForms: ["TAX-01", "TAX-02", "TAX-03", "TAX-04", "TAX-05", "TAX-06"] }),
    make("RPT", "RPT-18", "Tax Reports", "TDS/TCS Reports", "RPT", [], [], { sourceForms: ["TAX-11", "TAX-12", "TAX-13", "TAX-14", "TAX-15", "FIN-21"] }),
    make("RPT", "RPT-19", "Finance Reports", "Cash & Bank Reports", "RPT", [], [], { sourceForms: ["FIN-18", "FIN-19", "FIN-20", "FIN-08"] }),
    make("RPT", "RPT-20", "Finance Reports", "Financial Statements", "RPT", [], [], { sourceForms: ["FIN-01", "FIN-02", "FIN-07", "FIN-22", "FIN-23", "FIN-25"] }),
    make("RPT", "RPT-21", "HR & Budget Reports", "Employee Reports", "RPT", [], [], { sourceForms: ["HRA-01", "HRA-02", "HRA-03", "HRA-08", "HRA-12"] }),
    make("RPT", "RPT-22", "HR & Budget Reports", "Budget Variance Report", "RPT", [], [], { sourceForms: ["BUD-01", "BUD-02", "BUD-06", "BUD-07", "BUD-12", "BUD-13"] }),

    // =========================================================================
    // 08. HRA — 15 FORMS (HRA-01 .. HRA-15)
    // =========================================================================
    make("HRA", "HRA-01", "Employee Lifecycle", "Employee Onboarding", "EON", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(lkp("department", "Department", "department")),
      sum(lkp("branch", "Joining Branch", "branch")),
      dt("joining_date", "Joining Date"),
      sel("kyc_done", "KYC & Docs Complete", ["Pending", "Partial", "Complete"]),
      lkp("buddy", "Reporting Manager", "employee"),
      area("notes", "Offer / Induction Checklist")
    ], { legacyTcode: "EMP-01" }),

    make("HRA", "HRA-02", "Attendance & Leave", "Employee Attendance", "ATT", ["PRESENT", "ABSENT", "HALF DAY", "ON LEAVE", "WEEK OFF", "HOLIDAY"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(lkp("branch", "Branch", "branch")),
      sum(txt("in_time", "In Time")),
      sum(txt("out_time", "Out Time")),
      num("overtime_hrs", "Overtime Hours"),
      sel("shift", "Shift", ["General", "Morning", "Evening", "Night"]),
      area("notes", "Attendance Remarks")
    ]),

    make("HRA", "HRA-03", "Attendance & Leave", "Employee Leave Application", "LVA", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("leave_type", "Leave Type", ["Casual (CL)", "Sick (SL)", "Earned (EL)", "Comp-Off", "Unpaid (LWP)"])),
      sum(dt("from_date", "From Date")),
      sum(dt("to_date", "To Date")),
      num("days", "Total Days"),
      lkp("handover_to", "Handover To", "employee"),
      area("reason", "Reason")
    ]),

    make("HRA", "HRA-04", "Attendance & Leave", "Leave Approval", "LVAP", ["PENDING", "APPROVED", "REJECTED"], [
      req(txt("leave_app_ref", "Leave Application Ref")),
      sum(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(num("days", "Days")),
      lkp("approver", "Approving Manager", "employee"),
      dt("decision_date", "Decision Date"),
      area("remarks", "Approval / Rejection Notes")
    ]),

    make("HRA", "HRA-05", "Attendance & Leave", "Employee Shift Allocation", "SHFA", ["ACTIVE", "SCHEDULED", "ENDED"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("shift_name", "Shift", ["General (9-6)", "Morning (6-2)", "Evening (2-10)", "Night (10-6)", "Rotational"])),
      sum(lkp("branch", "Branch", "branch")),
      dt("effective_from", "Effective From"),
      dt("effective_to", "Effective To"),
      area("notes", "Roster Remarks")
    ]),

    make("HRA", "HRA-06", "Employee Lifecycle", "Employee Transfer", "TRF", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(lkp("from_branch", "From Branch", "branch")),
      sum(lkp("to_branch", "To Branch", "branch")),
      lkp("new_department", "New Department", "department"),
      dt("effective_date", "Effective Date"),
      txt("reason", "Transfer Reason"),
      area("notes", "Handover / Relocation Notes")
    ]),

    make("HRA", "HRA-07", "Employee Lifecycle", "Employee Exit", "EXT", ["RESIGNED", "NOTICE PERIOD", "F&F PENDING", "CLOSED"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("exit_type", "Exit Type", ["Resignation", "Termination", "Retirement", "Absconding"])),
      dt("resign_date", "Notice / Resign Date"),
      sum(dt("lwd", "Last Working Day")),
      amt(num("fnf_amount", "F&F Settlement (₹)")),
      sel("clearance", "No-Due Clearance", ["Pending", "Partial", "Cleared"]),
      area("notes", "Exit Interview / Remarks")
    ]),

    make("HRA", "HRA-08", "Payroll & Claims", "Payroll Processing", "PAY", ["DRAFT", "PROCESSED", "APPROVED", "DISBURSED"], [
      req(txt("payroll_month", "Payroll Month (MM-YYYY)")),
      sum(pty(lkp("employee_name", "Employee Name", "employee"))),
      num("gross_salary", "Gross Earnings (₹)"),
      num("deductions", "PF/ESIC/TDS/Adv Ded. (₹)"),
      amt(num("net_pay", "Net Pay (₹)")),
      num("days_worked", "Payable Days"),
      lkp("branch", "Branch", "branch"),
      area("notes", "Payroll Remarks")
    ]),

    make("HRA", "HRA-09", "Payroll & Claims", "Salary Revision", "SRV", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      num("current_ctc", "Current Monthly Gross (₹)"),
      amt(num("revised_ctc", "Revised Monthly Gross (₹)")),
      num("hike_pct", "Revision %"),
      sum(dt("effective_from", "Effective From")),
      lkp("approved_by", "Approved By", "employee"),
      area("notes", "Appraisal / Revision Notes")
    ]),

    make("HRA", "HRA-10", "Payroll & Claims", "Salary Advance", "SAD", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      amt(num("advance_amount", "Advance Amount (₹)")),
      num("installments", "Recovery Installments"),
      sum(sel("recovery_status", "Recovery Status", ["Pending", "Ongoing", "Recovered"])),
      dt("disburse_date", "Disbursement Date"),
      area("reason", "Reason")
    ]),

    make("HRA", "HRA-11", "Payroll & Claims", "Employee Reimbursement", "RMB", WF_HRA, [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("claim_type", "Claim Head", ["Travel / Conveyance", "Hotel / Food", "Mobile / Internet", "Medical", "Client Meeting", "Other"])),
      amt(num("claim_amount", "Claim Amount (₹)")),
      txt("bill_refs", "Bill / Receipt Refs"),
      lkp("approved_by", "Approver", "employee"),
      area("details", "Claim Details")
    ]),

    make("HRA", "HRA-12", "Development & Records", "Employee Performance", "EPR", ["DRAFT", "SELF REVIEW", "MANAGER REVIEW", "FINALIZED"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(txt("period", "Review Period")),
      sum(num("rating", "Overall Rating (1-5)")),
      lkp("reviewer", "Reviewer", "employee"),
      txt("kpi_summary", "Key KPI Achieved"),
      area("feedback", "Strengths & Improvement Areas")
    ]),

    make("HRA", "HRA-13", "Development & Records", "Employee Training", "TRN", ["PLANNED", "ONGOING", "COMPLETED", "CANCELLED"], [
      req(txt("training_topic", "Training / Program Topic")),
      sum(pty(lkp("employee_name", "Employee / Group", "employee"))),
      txt("trainer", "Trainer / Institute"),
      dt("training_date", "Training Date"),
      amt(num("cost", "Training Cost (₹)")),
      sel("result", "Assessment", ["Pending", "Passed", "Completed"]),
      area("notes", "Syllabus / Feedback")
    ]),

    make("HRA", "HRA-14", "Development & Records", "Employee Document Management", "EDM", ["VERIFIED", "PENDING", "EXPIRED", "ARCHIVED"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("doc_type", "Document Type", ["Aadhaar", "PAN", "Driving Licence", "Offer Letter", "Bank Proof", "Address Proof", "Education", "Medical"])),
      sum(txt("doc_no", "Document No.")),
      dt("expiry_date", "Expiry Date"),
      txt("file_ref", "File / Folder Ref"),
      area("notes", "Verification Remarks")
    ]),

    make("HRA", "HRA-15", "Development & Records", "Employee Disciplinary Record", "DSC", ["OPEN", "WARNING ISSUED", "ACTION TAKEN", "CLOSED"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(sel("severity", "Severity", ["Verbal Warning", "Written Warning", "Suspension", "Fine", "Show Cause"])),
      dt("incident_date", "Incident Date"),
      lkp("reported_by", "Reported By", "employee"),
      area("details", "Incident & Action Details")
    ]),

    // =========================================================================
    // 09. BUDGET & PERFORMANCE — 20 FORMS (BUD-01 .. BUD-20)
    // =========================================================================
    make("BUD", "BUD-01", "Budget Planning", "Annual Budget", "B-AN", WF_BUD, [
      req(txt("financial_year", "Financial Year")),
      sum(txt("plan_name", "Budget Plan Name")),
      num("revenue_target", "Revenue Target (₹)"),
      num("expense_budget", "Expense Budget (₹)"),
      amt(num("net_target", "Planned Margin (₹)")),
      lkp("owner", "Prepared By", "employee"),
      area("notes", "Key Assumptions")
    ], { legacyTcode: "BUD-01", aliasTcode: "BDP-01", subtitle: "Annual company budget plan (BDP-01 alias; legacy Sales Lead Budget remains pinned above)." }),

    make("BUD", "BUD-02", "Budget Planning", "Department Budget", "B-DP", WF_BUD, [
      req(lkp("department", "Department", "department")),
      sum(txt("financial_year", "FY / Period")),
      amt(num("budget_amount", "Allocated Budget (₹)")),
      num("utilized", "Utilized YTD (₹)"),
      lkp("head", "Dept Head", "employee"),
      area("notes", "Head-wise Breakdown")
    ]),

    make("BUD", "BUD-03", "Budget Planning", "Branch Budget", "B-BR", WF_BUD, [
      req(lkp("branch", "Branch", "branch")),
      sum(txt("financial_year", "FY / Period")),
      num("revenue_target", "Revenue Target (₹)"),
      amt(num("expense_budget", "Expense Budget (₹)")),
      lkp("manager", "Branch Manager", "employee"),
      area("notes", "Notes")
    ]),

    make("BUD", "BUD-04", "Budget Planning", "Vehicle Budget", "B-VH", WF_BUD, [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("period", "FY / Month")),
      num("fuel_budget", "Fuel Budget (₹)"),
      num("maint_budget", "Maintenance Budget (₹)"),
      amt(num("total_budget", "Total Operating Budget (₹)")),
      num("revenue_target", "Target Freight Revenue (₹)"),
      area("notes", "Notes")
    ]),

    make("BUD", "BUD-05", "Budget Planning", "Project Budget", "B-PJ", WF_BUD, [
      req(txt("project_name", "Project / Contract Name")),
      sum(pty(lkp("customer_name", "Customer", "party"))),
      dt("start_date", "Start Date"),
      dt("end_date", "End Date"),
      amt(num("budget_amount", "Total Budget (₹)")),
      lkp("manager", "Project Manager", "employee"),
      area("notes", "Scope & Milestones")
    ]),

    make("BUD", "BUD-06", "Budget Planning", "Expense Budget", "B-EX", WF_BUD, [
      req(lkp("expense_gl", "Expense Head / GL", "gl")),
      sum(lkp("branch", "Branch / Scope", "branch")),
      txt("period", "FY / Quarter"),
      amt(num("budget_amount", "Budget Cap (₹)")),
      num("warning_pct", "Alert Threshold %"),
      area("notes", "Control Notes")
    ]),

    make("BUD", "BUD-07", "Budget Planning", "Revenue Budget", "B-RV", WF_BUD, [
      req(txt("segment", "Business Segment / Lane")),
      sum(lkp("branch", "Branch", "branch")),
      txt("period", "FY / Quarter"),
      num("trip_target", "Target Trips / Volume"),
      amt(num("revenue_target", "Target Revenue (₹)")),
      lkp("owner", "Sales Head", "employee"),
      area("notes", "Notes")
    ]),

    make("BUD", "BUD-08", "Budget Control", "Budget Revision", "B-RVN", WF_BUD, [
      req(txt("budget_ref", "Original Budget Ref")),
      sum(txt("revision_no", "Revision #")),
      num("original_amt", "Original Budget (₹)"),
      amt(num("revised_amt", "Revised Budget (₹)")),
      txt("reason", "Revision Justification"),
      area("notes", "Notes")
    ]),

    make("BUD", "BUD-09", "Budget Control", "Budget Approval", "B-AP", ["PENDING", "APPROVED", "REJECTED", "RETURNED"], [
      req(txt("budget_ref", "Budget / Revision Ref")),
      amt(num("amount", "Budget Amount (₹)")),
      lkp("approver", "Approving Authority", "employee"),
      dt("decision_date", "Decision Date"),
      area("notes", "Approval Conditions")
    ]),

    make("BUD", "BUD-10", "Budget Control", "Budget Allocation", "B-AL", WF_BUD, [
      req(txt("source_budget", "Master Budget Ref")),
      sum(lkp("target_unit", "Branch / Dept", "department")),
      amt(num("allocated_amt", "Allocated Amount (₹)")),
      txt("period", "Period"),
      area("notes", "Remarks")
    ]),

    make("BUD", "BUD-11", "Budget Control", "Budget Transfer", "B-TR", WF_BUD, [
      req(lkp("from_unit", "From Dept / Branch", "department")),
      sum(lkp("to_unit", "To Dept / Branch", "department")),
      amt(num("transfer_amt", "Transfer Amount (₹)")),
      txt("reason", "Reason"),
      lkp("approved_by", "Approved By", "employee"),
      area("notes", "Remarks")
    ]),

    make("BUD", "BUD-12", "Budget Control", "Budget Utilisation", "B-UT", ["ON TRACK", "WARNING", "EXCEEDED"], [
      req(txt("budget_ref", "Budget Ref")),
      sum(lkp("unit", "Branch / Dept", "department")),
      num("budget_amt", "Approved Budget (₹)"),
      amt(num("spent_amt", "Actual Spent (₹)")),
      num("remaining_amt", "Remaining (₹)"),
      num("util_pct", "Utilisation %"),
      area("notes", "Notes")
    ]),

    make("BUD", "BUD-13", "Performance Review", "Budget vs Actual", "B-VA", ["FAVOURABLE", "ON TARGET", "ADVERSE"], [
      req(txt("head_name", "Budget Head / Dept")),
      sum(txt("period", "Period")),
      num("budget_amt", "Budget (₹)"),
      num("actual_amt", "Actual (₹)"),
      amt(num("variance", "Variance (₹)")),
      num("variance_pct", "Variance %"),
      area("notes", "Root Cause Notes")
    ]),

    make("BUD", "BUD-14", "Performance Review", "Department Performance", "P-DP", ["REVIEWED", "TARGET MET", "NEEDS ACTION"], [
      req(lkp("department", "Department", "department")),
      sum(txt("period", "Review Period")),
      num("score", "KPI Score %"),
      amt(num("cost_vs_budget", "Cost / Spend (₹)")),
      lkp("head", "Dept Head", "employee"),
      area("notes", "Highlights & Action Plan")
    ]),

    make("BUD", "BUD-15", "Performance Review", "Branch Performance", "P-BR", ["REVIEWED", "TARGET MET", "NEEDS ACTION"], [
      req(lkp("branch", "Branch", "branch")),
      sum(txt("period", "Review Period")),
      num("revenue", "Revenue (₹)"),
      num("expenses", "Expenses (₹)"),
      amt(num("profit", "Net Margin (₹)")),
      num("trips", "Total Trips"),
      area("notes", "Key Observations")
    ]),

    make("BUD", "BUD-16", "Performance Review", "Employee Performance", "P-EM", ["REVIEWED", "TOP PERFORMER", "NEEDS COACHING"], [
      req(pty(lkp("employee_name", "Employee Name", "employee"))),
      sum(txt("period", "Period")),
      num("target_achieved_pct", "Target Achieved %"),
      num("rating", "Rating (1-5)"),
      lkp("manager", "Manager", "employee"),
      area("notes", "Review Remarks")
    ]),

    make("BUD", "BUD-17", "Performance Review", "Vehicle Performance", "P-VH", ["PROFITABLE", "BREAKEVEN", "LOSS"], [
      req(lkp("vehicle_no", "Vehicle Number", "vehicle")),
      sum(txt("period", "Period")),
      num("total_km", "Total KM Run"),
      num("kmpl", "Average KMPL"),
      num("revenue", "Revenue Earned (₹)"),
      num("expenses", "Fuel + Maint + Toll (₹)"),
      amt(num("net_profit", "Net Vehicle Profit (₹)")),
      area("notes", "Utilisation Remarks")
    ]),

    make("BUD", "BUD-18", "Performance Review", "Customer Profitability", "P-CU", ["HIGH MARGIN", "NORMAL", "LOW MARGIN", "LOSS"], [
      req(pty(lkp("customer_name", "Customer Name", "party"))),
      sum(txt("period", "Period")),
      num("revenue", "Freight Revenue (₹)"),
      num("direct_cost", "Direct Trip Cost (₹)"),
      amt(num("margin", "Gross Margin (₹)")),
      num("margin_pct", "Margin %"),
      area("notes", "Rate / Credit Review Notes")
    ]),

    make("BUD", "BUD-19", "Performance Review", "Route Profitability", "P-RT", ["PROFITABLE", "BREAKEVEN", "LOSS"], [
      req(lkp("route", "Route / Lane", "route")),
      sum(txt("period", "Period")),
      num("trips", "Trips Count"),
      num("revenue", "Revenue (₹)"),
      num("cost", "Trip Cost (₹)"),
      amt(num("margin", "Net Margin (₹)")),
      area("notes", "Return Load / Pricing Insights")
    ]),

    make("BUD", "BUD-20", "Performance Review", "Business Performance Review", "BPR", ["DRAFT", "PRESENTED", "APPROVED"], [
      req(txt("review_title", "Review Title (QBR / MBR)")),
      sum(txt("period", "Period")),
      num("total_revenue", "Total Revenue (₹)"),
      num("total_cost", "Total Cost (₹)"),
      amt(num("ebitda", "EBITDA / Margin (₹)")),
      lkp("presenter", "Presented By", "employee"),
      area("decisions", "Board Decisions & Action Items")
    ])
  ];

  const MODULES_BY_CODE = {};
  for (const m of MODULES) MODULES_BY_CODE[m.code] = m;

  const BY_CODE = {};
  const BY_ALIAS = {};
  const BY_MODULE = {};
  for (const fm of FORMS) {
    BY_CODE[fm.code] = fm;
    if (fm.aliasTcode) BY_ALIAS[fm.aliasTcode] = fm;
    if (!BY_MODULE[fm.module]) BY_MODULE[fm.module] = [];
    BY_MODULE[fm.module].push(fm);
  }

  return {
    MODULES,
    MODULES_BY_CODE,
    FORMS,
    BY_CODE,
    BY_ALIAS,
    BY_MODULE,
    getByCode: (code) => {
      const k = String(code || "").toUpperCase().trim();
      return BY_CODE[k] || BY_ALIAS[k] || null;
    }
  };
});
