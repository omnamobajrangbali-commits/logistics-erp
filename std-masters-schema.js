"use strict";
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.erpStdMasterSchemas = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const YES_NO = ["Yes", "No"];
  const STATUS_OPTS = ["ACTIVE", "DRAFT", "INACTIVE"];
  const INDIAN_STATES = [
    "Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Delhi","Goa","Gujarat",
    "Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh","Maharashtra",
    "Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Puducherry","Punjab","Rajasthan","Sikkim",
    "Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal"
  ];

  // Field helper: { key, label, type, req, options, lookup, multi, placeholder, wide, def, sample, min, max, step }
  const f = (key, label, type, extra) => Object.assign({ key, label, type: type || "text", req: false }, extra || {});

  const SCHEMAS = [
    // ==================== 01 · ORGANIZATION & ADMINISTRATION ====================
    {
      slug: "designation", code: "DES-01", group: "01", title: "Designation Master",
      idLabel: "Designation ID", codeField: "designation_code", nameField: "designation_name",
      fields: [
        f("designation_code", "Designation Code", "text", { req: true, placeholder: "e.g. MGR, ACC, DRV", sample: "MGR" }),
        f("designation_name", "Designation Name", "text", { req: true, placeholder: "e.g. Operations Manager", sample: "Operations Manager" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Short description", sample: "Manages daily branch fleet operations" })
      ]
    },
    {
      slug: "shift", code: "SHF-01", group: "01", title: "Shift Master",
      idLabel: "Shift ID", codeField: "shift_code", nameField: "shift_name",
      fields: [
        f("shift_code", "Shift Code", "text", { req: true, placeholder: "e.g. GEN, NGHT", sample: "GEN" }),
        f("shift_name", "Shift Name", "text", { req: true, placeholder: "e.g. General Shift", sample: "General Shift" }),
        f("start_time", "Start Time", "time", { req: true, sample: "09:00" }),
        f("end_time", "End Time", "time", { req: true, sample: "18:00" }),
        f("break_duration_min", "Break Duration (Minutes)", "number", { req: true, min: 0, def: "60", sample: "60" }),
        f("grace_time_min", "Grace Time (Minutes)", "number", { min: 0, def: "15", sample: "15" })
      ]
    },
    {
      slug: "approval_workflow", code: "APW-01", group: "01", title: "Approval Workflow Master",
      idLabel: "Workflow ID", codeField: "workflow_code", nameField: "workflow_name",
      fields: [
        f("workflow_code", "Workflow Code", "text", { req: true, placeholder: "e.g. WF-PUR-01", sample: "WF-PUR-01" }),
        f("workflow_name", "Workflow Name", "text", { req: true, placeholder: "e.g. Purchase Approval L1", sample: "Purchase Approval L1" }),
        f("module_name", "Module Name", "combo", { req: true, options: ["Purchase", "Finance", "HR", "Operations", "Maintenance", "Fuel", "Billing", "Admin"], sample: "Purchase" }),
        f("document_type", "Document Type", "combo", { req: true, options: ["Purchase Requisition", "Purchase Order", "Payment Voucher", "Sales Invoice", "Expense Claim", "Trip Advance", "Leave Request"], sample: "Payment Voucher" }),
        f("approval_level", "Approval Level", "select", { req: true, options: ["1", "2", "3", "4", "5"], sample: "1" }),
        f("approver_designation", "Approver Designation", "multicombo", { req: true, lookup: "designation", options: ["Manager", "Department Head", "Finance Head", "Director"], wide: true, sample: "Operations Manager" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Approval rule description", sample: "Level 1 approval for vouchers" })
      ]
    },

    // ==================== 02 · ACCOUNTING & FINANCE ====================
    {
      slug: "account_group", code: "ACG-01", group: "02", title: "Account Group Master",
      idLabel: "Account Group ID", codeField: "group_code", nameField: "group_name",
      fields: [
        f("group_code", "Group Code", "text", { req: true, placeholder: "e.g. CUR-AST", sample: "CUR-AST" }),
        f("group_name", "Group Name", "text", { req: true, placeholder: "e.g. Current Assets", sample: "Current Assets" }),
        f("parent_group", "Parent Group", "combo", { lookup: "account_group", placeholder: "Optional parent group", sample: "" }),
        f("account_nature", "Account Nature", "select", { req: true, options: ["Asset", "Liability", "Income", "Expense"], sample: "Asset" }),
        f("description", "Description", "textarea", { wide: true, sample: "Short-term operational assets" })
      ]
    },
    {
      slug: "account_sub_group", code: "ACS-01", group: "02", title: "Account Sub-Group Master",
      idLabel: "Sub-Group ID", codeField: "sub_group_code", nameField: "sub_group_name",
      fields: [
        f("sub_group_code", "Sub-Group Code", "text", { req: true, placeholder: "e.g. CASH-BNK", sample: "CASH-BNK" }),
        f("sub_group_name", "Sub-Group Name", "text", { req: true, placeholder: "e.g. Cash & Bank Balances", sample: "Cash & Bank Balances" }),
        f("account_group", "Account Group", "combo", { req: true, lookup: "account_group", placeholder: "Select parent Account Group", sample: "Current Assets" }),
        f("description", "Description", "textarea", { wide: true, sample: "Sub-group under Current Assets" })
      ]
    },
    {
      slug: "cost_center", code: "CST-CTR", group: "02", title: "Cost Center Master",
      idLabel: "Cost Center ID", codeField: "cost_centre_code", nameField: "cost_centre_name",
      fields: [
        f("cost_centre_code", "Cost Centre Code", "text", { req: true, placeholder: "e.g. CC-OPS", sample: "CC-OPS" }),
        f("cost_centre_name", "Cost Centre Name", "text", { req: true, placeholder: "e.g. Fleet Operations", sample: "Fleet Operations" }),
        f("cost_centre_type", "Cost Centre Type", "select", { req: true, options: ["Department", "Project", "Branch", "Vehicle", "Other"], sample: "Department" }),
        f("parent_cost_centre", "Parent Cost Centre", "combo", { lookup: "cost_center", sample: "" }),
        f("department", "Department", "combo", { lookup: "department", sample: "Operations" }),
        f("description", "Description", "textarea", { wide: true, sample: "Tracks operational fleet expenses" })
      ]
    },
    {
      slug: "profit_center", code: "PRF-CTR", group: "02", title: "Profit Center Master",
      idLabel: "Profit Center ID", codeField: "profit_centre_code", nameField: "profit_centre_name",
      fields: [
        f("profit_centre_code", "Profit Centre Code", "text", { req: true, placeholder: "e.g. PC-NORTH", sample: "PC-NORTH" }),
        f("profit_centre_name", "Profit Centre Name", "text", { req: true, placeholder: "e.g. North Zone Logistics", sample: "North Zone Logistics" }),
        f("profit_centre_type", "Profit Centre Type", "select", { req: true, options: ["Project", "Business Unit", "Branch", "Zone", "Other"], sample: "Branch" }),
        f("parent_profit_centre", "Parent Profit Centre", "combo", { lookup: "profit_center", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Profit tracking for zone/branch" })
      ]
    },
    {
      slug: "bank_master", code: "BNK-01", group: "02", title: "Bank Master",
      idLabel: "Bank ID", codeField: "ifsc_code", nameField: "bank_name",
      fields: [
        f("bank_name", "Bank Name", "combo", { req: true, options: ["State Bank of India (SBI)", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Punjab National Bank", "Bank of Baroda", "Canara Bank", "IndusInd Bank", "Yes Bank"], sample: "HDFC Bank" }),
        f("branch_name", "Branch Name", "text", { req: true, placeholder: "e.g. Andheri East", sample: "Andheri East" }),
        f("ifsc_code", "IFSC Code", "text", { req: true, placeholder: "e.g. HDFC0001234", sample: "HDFC0001234" }),
        f("micr_code", "MICR Code", "text", { placeholder: "Optional 9-digit MICR", sample: "400240012" }),
        f("branch_address", "Branch Address", "textarea", { req: true, wide: true, sample: "MIDC Road, Andheri East, Mumbai" })
      ]
    },
    {
      slug: "cash_account", code: "CSH-01", group: "02", title: "Cash Account Master",
      idLabel: "Cash Account ID", codeField: "cash_account_code", nameField: "cash_account_name",
      fields: [
        f("cash_account_code", "Cash Account Code", "text", { req: true, placeholder: "e.g. CASH-HO", sample: "CASH-HO" }),
        f("cash_account_name", "Cash Account Name", "text", { req: true, placeholder: "e.g. Head Office Petty Cash", sample: "Head Office Petty Cash" }),
        f("cash_account_type", "Cash Account Type", "select", { req: true, options: ["Main Cash", "Petty Cash", "Site Cash", "Trip Cash"], sample: "Petty Cash" }),
        f("linked_ledger_account", "Linked Ledger Account", "combo", { req: true, lookup: "gl_account", placeholder: "Select GL Ledger Account", sample: "Cash in Hand" }),
        f("responsible_person", "Responsible Person", "combo", { lookup: "employee", sample: "" }),
        f("location", "Location", "text", { placeholder: "e.g. HO Accounts Desk", sample: "Head Office" })
      ]
    },
    {
      slug: "payment_terms", code: "PTR-01", group: "02", title: "Payment Terms Master",
      idLabel: "Payment Terms ID", codeField: "terms_code", nameField: "terms_name",
      fields: [
        f("terms_code", "Terms Code", "text", { req: true, placeholder: "e.g. NET30, ADV50", sample: "NET30" }),
        f("terms_name", "Terms Name", "text", { req: true, placeholder: "e.g. 30 Days Credit", sample: "30 Days Credit" }),
        f("credit_days", "Credit Days", "number", { req: true, min: 0, def: "0", sample: "30" }),
        f("advance_pct", "Advance Percentage (%)", "number", { min: 0, max: 100, step: "0.01", def: "0", sample: "0" }),
        f("description", "Description", "textarea", { wide: true, sample: "Full payment due within 30 days of invoice" })
      ]
    },
    {
      slug: "payment_mode", code: "PMD-01", group: "02", title: "Payment Mode Master",
      idLabel: "Payment Mode ID", codeField: "mode_code", nameField: "mode_name",
      fields: [
        f("mode_code", "Mode Code", "text", { req: true, placeholder: "e.g. NEFT, RTGS, UPI, CASH", sample: "NEFT" }),
        f("mode_name", "Mode Name", "text", { req: true, placeholder: "e.g. NEFT Bank Transfer", sample: "NEFT Bank Transfer" }),
        f("description", "Description", "textarea", { wide: true, sample: "Electronic bank transfer via NEFT" })
      ]
    },
    {
      slug: "voucher_type", code: "VTY-01", group: "02", title: "Voucher Type Master",
      idLabel: "Voucher Type ID", codeField: "voucher_code", nameField: "voucher_name",
      fields: [
        f("voucher_code", "Voucher Code", "text", { req: true, placeholder: "e.g. PV, SV, JV, PMT", sample: "PV" }),
        f("voucher_name", "Voucher Name", "text", { req: true, placeholder: "e.g. Purchase Voucher", sample: "Purchase Voucher" }),
        f("voucher_category", "Voucher Category", "select", { req: true, options: ["Accounting", "Sales", "Purchase", "Inventory", "Banking"], sample: "Purchase" }),
        f("voucher_nature", "Voucher Nature", "select", { req: true, options: ["Debit", "Credit", "Both"], sample: "Both" }),
        f("prefix", "Prefix", "text", { placeholder: "e.g. PUR/26-27/", sample: "PUR/" }),
        f("numbering_method", "Numbering Method", "select", { req: true, options: ["Automatic", "Manual"], sample: "Automatic" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard vendor purchase booking voucher" })
      ]
    },
    {
      slug: "currency", code: "CUR-01", group: "02", title: "Currency Master",
      idLabel: "Currency ID", codeField: "currency_code", nameField: "currency_name",
      fields: [
        f("currency_code", "Currency Code", "text", { req: true, placeholder: "e.g. INR, USD, EUR", sample: "INR" }),
        f("currency_name", "Currency Name", "text", { req: true, placeholder: "e.g. Indian Rupee", sample: "Indian Rupee" }),
        f("currency_symbol", "Currency Symbol", "text", { req: true, placeholder: "e.g. ₹, $, €", sample: "₹" }),
        f("decimal_places", "Decimal Places", "number", { req: true, min: 0, max: 4, def: "2", sample: "2" })
      ]
    },
    {
      slug: "budget_head", code: "BHD-01", group: "02", title: "Budget Head Master",
      idLabel: "Budget Head ID", codeField: "budget_head_code", nameField: "budget_head_name",
      fields: [
        f("budget_head_code", "Budget Head Code", "text", { req: true, placeholder: "e.g. BH-FUEL", sample: "BH-FUEL" }),
        f("budget_head_name", "Budget Head Name", "text", { req: true, placeholder: "e.g. Fleet Diesel Budget", sample: "Fleet Diesel Budget" }),
        f("budget_head_type", "Budget Head Type", "select", { req: true, options: ["Income", "Expense", "Capital Expenditure"], sample: "Expense" }),
        f("parent_budget_head", "Parent Budget Head", "combo", { lookup: "budget_head", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Annual diesel expenditure control head" })
      ]
    },
    {
      slug: "credit_control", code: "CRL-01", group: "02", title: "Credit Control Master",
      idLabel: "Credit Control ID", codeField: "control_code", nameField: "control_name",
      fields: [
        f("control_code", "Control Code", "text", { req: true, placeholder: "e.g. CR-STD", sample: "CR-STD" }),
        f("control_name", "Control Name", "text", { req: true, placeholder: "e.g. Standard Corporate Credit", sample: "Standard Corporate Credit" }),
        f("credit_limit", "Credit Limit (₹)", "number", { req: true, min: 0, step: "0.01", sample: "500000" }),
        f("credit_days", "Credit Days", "number", { req: true, min: 0, sample: "30" }),
        f("credit_hold", "Credit Hold", "select", { req: true, options: YES_NO, def: "No", sample: "No" }),
        f("overdue_action", "Overdue Action", "select", { req: true, options: ["Warning", "Block Sales", "Require Approval"], sample: "Warning" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard credit cap policy" })
      ]
    },

    // ==================== 03 · CUSTOMER & BUSINESS PARTNER ====================
    {
      slug: "customer_group", code: "CGR-01", group: "03", title: "Customer Group Master",
      idLabel: "Customer Group ID", codeField: "group_code", nameField: "group_name",
      fields: [
        f("group_code", "Group Code", "text", { req: true, placeholder: "e.g. CG-CORP", sample: "CG-CORP" }),
        f("group_name", "Group Name", "text", { req: true, placeholder: "e.g. Corporate Accounts", sample: "Corporate Accounts" }),
        f("description", "Description", "textarea", { wide: true, sample: "Key corporate logistics clients" })
      ]
    },
    {
      slug: "customer_category", code: "CCT-01", group: "03", title: "Customer Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. CC-FMCG", sample: "CC-FMCG" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. FMCG Clients", sample: "FMCG Clients" }),
        f("description", "Description", "textarea", { wide: true, sample: "Fast moving consumer goods sector" })
      ]
    },
    {
      slug: "customer_type", code: "CTY-01", group: "03", title: "Customer Type Master",
      idLabel: "Customer Type ID", codeField: "customer_type_code", nameField: "customer_type_name",
      fields: [
        f("customer_type_code", "Customer Type Code", "text", { req: true, placeholder: "e.g. IND, CORP, GOV, DEALER", sample: "CORP" }),
        f("customer_type_name", "Customer Type Name", "text", { req: true, placeholder: "e.g. Corporate", sample: "Corporate" }),
        f("description", "Description", "textarea", { wide: true, sample: "Individual, Corporate, Government, Dealer, Contractor" })
      ]
    },
    {
      slug: "customer_address", code: "CAD-01", group: "03", title: "Customer Address Master",
      idLabel: "Address ID", codeField: "address_code", nameField: "customer_name",
      fields: [
        f("address_code", "Address Code", "text", { req: true, placeholder: "e.g. CAD-001", sample: "CAD-001" }),
        f("customer_name", "Customer", "combo", { req: true, lookup: "party_customer", placeholder: "Link Customer from Party Master", sample: "ABC Logistics Pvt Ltd" }),
        f("address_type", "Address Type", "select", { req: true, options: ["Registered Office", "Billing", "Shipping", "Branch", "Other"], sample: "Billing" }),
        f("address_line_1", "Address Line 1", "text", { req: true, wide: true, sample: "Plot 12, Sector 18" }),
        f("address_line_2", "Address Line 2", "text", { wide: true, sample: "Vashi Industrial Area" }),
        f("country", "Country", "combo", { req: true, options: ["India", "Nepal", "Bhutan", "Bangladesh"], def: "India", sample: "India" }),
        f("state", "State", "combo", { req: true, options: INDIAN_STATES, sample: "Maharashtra" }),
        f("district", "District", "text", { req: true, sample: "Thane" }),
        f("city", "City", "text", { req: true, sample: "Navi Mumbai" }),
        f("pin_code", "PIN Code", "text", { req: true, sample: "400703" }),
        f("contact_person", "Contact Person", "text", { sample: "Rajesh Sharma" }),
        f("mobile_number", "Mobile Number", "text", { sample: "9876543210" }),
        f("email_id", "Email ID", "text", { sample: "billing@example.com" }),
        f("default_billing", "Default Billing Address", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("default_shipping", "Default Shipping Address", "select", { req: true, options: YES_NO, def: "No", sample: "No" })
      ]
    },
    {
      slug: "customer_contact", code: "CCN-01", group: "03", title: "Customer Contact Master",
      idLabel: "Contact ID", codeField: "contact_code", nameField: "contact_person_name",
      fields: [
        f("contact_code", "Contact Code", "text", { req: true, placeholder: "e.g. CCN-001", sample: "CCN-001" }),
        f("customer_name", "Customer", "combo", { req: true, lookup: "party_customer", sample: "ABC Logistics Pvt Ltd" }),
        f("contact_person_name", "Contact Person Name", "text", { req: true, sample: "Amit Verma" }),
        f("designation", "Designation", "combo", { lookup: "designation", options: ["Manager", "Accountant", "Purchase Manager", "Director"], sample: "Manager" }),
        f("department", "Department", "combo", { lookup: "department", sample: "Accounts" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "amit@example.com" }),
        f("contact_type", "Contact Type", "select", { req: true, options: ["Primary", "Accounts", "Purchase", "Sales", "Other"], sample: "Primary" })
      ]
    },
    {
      slug: "customer_credit_terms", code: "CCR-01", group: "03", title: "Customer Credit Terms Master",
      idLabel: "Credit Terms ID", codeField: "credit_terms_code", nameField: "credit_terms_name",
      fields: [
        f("credit_terms_code", "Credit Terms Code", "text", { req: true, placeholder: "e.g. ADVANCE, NET15, NET30, NET45", sample: "NET30" }),
        f("credit_terms_name", "Credit Terms Name", "text", { req: true, placeholder: "e.g. 30 Days Credit", sample: "30 Days Credit" }),
        f("credit_period_days", "Credit Period (Days)", "number", { req: true, min: 0, sample: "30" }),
        f("grace_period_days", "Grace Period (Days)", "number", { min: 0, def: "0", sample: "5" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard 30 day credit with 5 day grace" })
      ]
    },
    {
      slug: "customer_rate_contract", code: "CRC-01", group: "03", title: "Customer Rate Contract Master",
      idLabel: "Contract ID", codeField: "contract_number", nameField: "customer_name",
      fields: [
        f("contract_number", "Contract Number", "text", { req: true, placeholder: "e.g. CRC/26-27/001", sample: "CRC/26-27/001" }),
        f("customer_name", "Customer", "combo", { req: true, lookup: "party_customer", sample: "ABC Logistics Pvt Ltd" }),
        f("contract_date", "Contract Date", "date", { req: true, sample: "2026-04-01" }),
        f("valid_from_date", "Valid From Date", "date", { req: true, sample: "2026-04-01" }),
        f("valid_to_date", "Valid To Date", "date", { req: true, sample: "2027-03-31" }),
        f("product_service", "Product / Service", "combo", { req: true, options: ["GTA Road Freight", "FTL Container", "PTL Cargo", "ODC Transport", "Warehousing"], sample: "GTA Road Freight" }),
        f("rate", "Agreed Rate", "number", { req: true, min: 0, step: "0.01", sample: "42000" }),
        f("uom", "UOM", "combo", { req: true, options: ["TRIP", "MT", "KM", "KG", "CFT", "DAY", "MONTH"], sample: "TRIP" }),
        f("currency", "Currency", "combo", { req: true, lookup: "currency", options: ["INR", "USD", "EUR"], def: "INR", sample: "INR" }),
        f("discount_pct", "Discount (%)", "number", { min: 0, max: 100, step: "0.01", def: "0", sample: "0" }),
        f("gst_applicable", "GST Applicable", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("gst_rate_pct", "GST Rate (%)", "select", { options: ["0", "5", "12", "18", "28"], sample: "12" }),
        f("payment_terms", "Payment Terms", "combo", { lookup: "customer_credit_terms", sample: "30 Days Credit" }),
        f("contract_status", "Contract Status", "select", { req: true, options: ["Draft", "Active", "Expired", "Cancelled"], def: "Draft", sample: "Draft" })
      ]
    },
    {
      slug: "broker", code: "BRK-01", group: "03", title: "Broker Master",
      idLabel: "Broker ID", codeField: "broker_code", nameField: "broker_name",
      fields: [
        f("broker_code", "Broker Code", "text", { req: true, placeholder: "e.g. BRK-001", sample: "BRK-001" }),
        f("broker_name", "Broker Name", "text", { req: true, sample: "Shree Transport Brokers" }),
        f("broker_type", "Broker Type", "select", { req: true, options: ["Individual", "Company", "Firm"], sample: "Firm" }),
        f("contact_person", "Contact Person", "text", { sample: "Mahesh Patel" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "broker@example.com" }),
        f("pan", "PAN", "text", { sample: "ABCDE1234F" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("commission_type", "Commission Type", "select", { req: true, options: ["Percentage", "Fixed Amount"], sample: "Percentage" }),
        f("commission_rate", "Commission Rate", "number", { min: 0, step: "0.01", sample: "2" }),
        f("bank_name", "Bank Name", "combo", { lookup: "bank_master", sample: "" }),
        f("account_number", "Account Number", "text", { sample: "" }),
        f("ifsc_code", "IFSC Code", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Transport Nagar" })
      ]
    },
    {
      slug: "business_agent", code: "AGT-01", group: "03", title: "Business Agent Master",
      idLabel: "Agent ID", codeField: "agent_code", nameField: "agent_name",
      fields: [
        f("agent_code", "Agent Code", "text", { req: true, placeholder: "e.g. AGT-001", sample: "AGT-001" }),
        f("agent_name", "Agent Name", "text", { req: true, sample: "Vikram Business Agency" }),
        f("agent_type", "Agent Type", "select", { req: true, options: ["Individual", "Company", "Firm"], sample: "Individual" }),
        f("contact_person", "Contact Person", "text", { sample: "Vikram Singh" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "agent@example.com" }),
        f("pan", "PAN", "text", { sample: "ABCDE1234F" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("assigned_territory", "Assigned Area / Territory", "combo", { options: ["North Zone", "South Zone", "East Zone", "West Zone", "Central Zone"], sample: "West Zone" }),
        f("commission_type", "Commission Type", "select", { req: true, options: ["Percentage", "Fixed Amount"], sample: "Percentage" }),
        f("commission_rate", "Commission Rate", "number", { min: 0, step: "0.01", sample: "3" }),
        f("bank_name", "Bank Name", "combo", { lookup: "bank_master", sample: "" }),
        f("account_number", "Account Number", "text", { sample: "" }),
        f("ifsc_code", "IFSC Code", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Commercial Hub" })
      ]
    },

    // ==================== 04 · VENDOR & SUPPLIER ====================
    {
      slug: "vendor_group", code: "VGR-01", group: "04", title: "Vendor Group Master",
      idLabel: "Vendor Group ID", codeField: "vendor_group_code", nameField: "vendor_group_name",
      fields: [
        f("vendor_group_code", "Vendor Group Code", "text", { req: true, placeholder: "e.g. VG-FUEL, VG-SVC", sample: "VG-SVC" }),
        f("vendor_group_name", "Vendor Group Name", "text", { req: true, placeholder: "e.g. Service Providers", sample: "Service Providers" }),
        f("parent_group", "Parent Group", "combo", { lookup: "vendor_group", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Raw material and fleet service vendors" })
      ]
    },
    {
      slug: "vendor_category", code: "VCT-01", group: "04", title: "Vendor Category Master",
      idLabel: "Vendor Category ID", codeField: "vendor_category_code", nameField: "vendor_category_name",
      fields: [
        f("vendor_category_code", "Vendor Category Code", "text", { req: true, placeholder: "e.g. VC-GOODS", sample: "VC-GOODS" }),
        f("vendor_category_name", "Vendor Category Name", "text", { req: true, placeholder: "e.g. Goods Supplier", sample: "Goods Supplier" }),
        f("parent_category", "Parent Category", "combo", { lookup: "vendor_category", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Goods Supplier, Service Provider, Contractor" })
      ]
    },
    {
      slug: "vendor_type", code: "VTY-V", group: "04", title: "Vendor Type Master",
      idLabel: "Vendor Type ID", codeField: "vendor_type_code", nameField: "vendor_type_name",
      fields: [
        f("vendor_type_code", "Vendor Type Code", "text", { req: true, placeholder: "e.g. MFR, WHS, DLR, RTL", sample: "DLR" }),
        f("vendor_type_name", "Vendor Type Name", "text", { req: true, placeholder: "e.g. Authorized Dealer", sample: "Authorized Dealer" }),
        f("description", "Description", "textarea", { wide: true, sample: "Manufacturer, Wholesaler, Distributor, Dealer, Retailer" })
      ]
    },
    {
      slug: "vendor_payment_terms", code: "VPT-01", group: "04", title: "Vendor Payment Terms Master",
      idLabel: "Payment Terms ID", codeField: "payment_terms_code", nameField: "payment_terms_name",
      fields: [
        f("payment_terms_code", "Payment Terms Code", "text", { req: true, placeholder: "e.g. ADVANCE, NET15, NET30", sample: "NET15" }),
        f("payment_terms_name", "Payment Terms Name", "text", { req: true, placeholder: "e.g. 15 Days Credit", sample: "15 Days Credit" }),
        f("credit_period_days", "Credit Period (Days)", "number", { req: true, min: 0, sample: "15" }),
        f("grace_period_days", "Grace Period (Days)", "number", { min: 0, def: "0", sample: "0" }),
        f("description", "Description", "textarea", { wide: true, sample: "Vendor payment due within 15 days" })
      ]
    },
    {
      slug: "vendor_contact", code: "VCN-01", group: "04", title: "Vendor Contact Master",
      idLabel: "Contact ID", codeField: "contact_code", nameField: "contact_person_name",
      fields: [
        f("contact_code", "Contact Code", "text", { req: true, placeholder: "e.g. VCN-001", sample: "VCN-001" }),
        f("vendor_name", "Vendor", "combo", { req: true, lookup: "party_vendor", sample: "Highway Fuel Station" }),
        f("contact_person_name", "Contact Person Name", "text", { req: true, sample: "Suresh Kumar" }),
        f("designation", "Designation", "combo", { lookup: "designation", options: ["Manager", "Accountant", "Sales Executive", "Owner"], sample: "Sales Executive" }),
        f("department", "Department", "combo", { lookup: "department", sample: "Sales" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "vendor@example.com" }),
        f("contact_type", "Contact Type", "select", { req: true, options: ["Primary", "Accounts", "Sales", "Purchase", "Other"], sample: "Primary" })
      ]
    },
    {
      slug: "vendor_address", code: "VAD-01", group: "04", title: "Vendor Address Master",
      idLabel: "Address ID", codeField: "address_code", nameField: "vendor_name",
      fields: [
        f("address_code", "Address Code", "text", { req: true, placeholder: "e.g. VAD-001", sample: "VAD-001" }),
        f("vendor_name", "Vendor", "combo", { req: true, lookup: "party_vendor", sample: "Highway Fuel Station" }),
        f("address_type", "Address Type", "select", { req: true, options: ["Registered Office", "Billing", "Pickup", "Branch", "Other"], sample: "Billing" }),
        f("address_line_1", "Address Line 1", "text", { req: true, wide: true, sample: "NH-48 Highway Complex" }),
        f("address_line_2", "Address Line 2", "text", { wide: true, sample: "" }),
        f("country", "Country", "combo", { req: true, options: ["India", "Nepal", "Bhutan", "Bangladesh"], def: "India", sample: "India" }),
        f("state", "State", "combo", { req: true, options: INDIAN_STATES, sample: "Gujarat" }),
        f("district", "District", "text", { req: true, sample: "Surat" }),
        f("city", "City", "text", { req: true, sample: "Surat" }),
        f("pin_code", "PIN Code", "text", { req: true, sample: "395001" }),
        f("default_billing", "Default Billing Address", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("default_pickup", "Default Pickup Address", "select", { req: true, options: YES_NO, def: "No", sample: "No" })
      ]
    },
    {
      slug: "workshop", code: "WRK-01", group: "04", title: "Workshop Master",
      idLabel: "Workshop ID", codeField: "workshop_code", nameField: "workshop_name",
      fields: [
        f("workshop_code", "Workshop Code", "text", { req: true, placeholder: "e.g. WRK-001", sample: "WRK-001" }),
        f("workshop_name", "Workshop Name", "text", { req: true, sample: "Raja Main Yard Workshop" }),
        f("workshop_type", "Workshop Type", "select", { req: true, options: ["Internal", "External"], sample: "Internal" }),
        f("contact_person", "Contact Person", "text", { sample: "Ramesh Mistri" }),
        f("mobile_number", "Mobile Number", "text", { sample: "9876543210" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Transport Hub Bay 4" })
      ]
    },
    {
      slug: "fuel_supplier", code: "FSP-01", group: "04", title: "Fuel Supplier Master",
      idLabel: "Fuel Supplier ID", codeField: "supplier_code", nameField: "supplier_name",
      fields: [
        f("supplier_code", "Supplier Code", "text", { req: true, placeholder: "e.g. FS-IOCL-01", sample: "FS-IOCL-01" }),
        f("supplier_name", "Supplier Name", "text", { req: true, sample: "Highway IOCL Pump" }),
        f("fuel_type", "Fuel Type", "multicombo", { req: true, lookup: "fuel_type", options: ["Diesel", "Petrol", "CNG", "LNG", "Other"], sample: "Diesel" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "NH-48 Pump" })
      ]
    },
    {
      slug: "tyre_supplier", code: "TSP-01", group: "04", title: "Tyre Supplier Master",
      idLabel: "Tyre Supplier ID", codeField: "supplier_code", nameField: "supplier_name",
      fields: [
        f("supplier_code", "Supplier Code", "text", { req: true, placeholder: "e.g. TS-MRF-01", sample: "TS-MRF-01" }),
        f("supplier_name", "Supplier Name", "text", { req: true, sample: "Bharat Tyre House" }),
        f("tyre_brand", "Tyre Brand", "multicombo", { options: ["MRF", "Apollo", "CEAT", "JK Tyre", "Bridgestone", "Michelin", "Birla"], sample: "MRF" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Auto Market" })
      ]
    },
    {
      slug: "spare_parts_supplier", code: "SPP-01", group: "04", title: "Spare Parts Supplier Master",
      idLabel: "Supplier ID", codeField: "supplier_code", nameField: "supplier_name",
      fields: [
        f("supplier_code", "Supplier Code", "text", { req: true, placeholder: "e.g. SP-001", sample: "SP-001" }),
        f("supplier_name", "Supplier Name", "text", { req: true, sample: "National Auto Spares" }),
        f("spare_parts_category", "Spare Parts Category", "multicombo", { req: true, options: ["Engine", "Electrical", "Mechanical", "Hydraulic", "Brake System", "Suspension", "Body", "Filters & Oils"], sample: "Engine" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Spare Parts Market" })
      ]
    },
    {
      slug: "insurance_provider", code: "INP-01", group: "04", title: "Insurance Provider Master",
      idLabel: "Insurance Provider ID", codeField: "provider_code", nameField: "insurance_company_name",
      fields: [
        f("provider_code", "Provider Code", "text", { req: true, placeholder: "e.g. NIAC, ICICI-L", sample: "NIAC" }),
        f("insurance_company_name", "Insurance Company Name", "text", { req: true, sample: "New India Assurance Co." }),
        f("insurance_type", "Insurance Type", "multicombo", { req: true, options: ["Motor", "Health", "Property", "Marine", "Transit Cargo", "Other"], sample: "Motor" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("website", "Website", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Regional Office" })
      ]
    },

    // ==================== 05 · VEHICLE & FLEET ====================
    {
      slug: "vehicle_category", code: "VHC-CAT", group: "05", title: "Vehicle Category Master",
      idLabel: "Vehicle Category ID", codeField: "vehicle_category_code", nameField: "vehicle_category_name",
      fields: [
        f("vehicle_category_code", "Vehicle Category Code", "text", { req: true, placeholder: "e.g. HCV, LCV, MCV", sample: "HCV" }),
        f("vehicle_category_name", "Vehicle Category Name", "text", { req: true, placeholder: "e.g. Heavy Commercial Vehicle", sample: "Heavy Commercial Vehicle" }),
        f("parent_category", "Parent Category", "combo", { lookup: "vehicle_category", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Commercial vehicles above 16T GVW" })
      ]
    },
    {
      slug: "vehicle_type", code: "VHC-TYP", group: "05", title: "Vehicle Type Master",
      idLabel: "Vehicle Type ID", codeField: "vehicle_type_code", nameField: "vehicle_type_name",
      fields: [
        f("vehicle_type_code", "Vehicle Type Code", "text", { req: true, placeholder: "e.g. TRK, TRL, EXC", sample: "TRK" }),
        f("vehicle_type_name", "Vehicle Type Name", "text", { req: true, placeholder: "e.g. Truck, Trailer, Bus", sample: "Truck" }),
        f("vehicle_category", "Vehicle Category", "combo", { req: true, lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard rigid goods truck" })
      ]
    },
    {
      slug: "vehicle_make", code: "VHC-MAK", group: "05", title: "Vehicle Make Master",
      idLabel: "Make ID", codeField: "make_code", nameField: "make_name",
      fields: [
        f("make_code", "Make Code", "text", { req: true, placeholder: "e.g. TATA, AL, M&M, VOLVO", sample: "TATA" }),
        f("make_name", "Make Name", "text", { req: true, placeholder: "e.g. Tata Motors", sample: "Tata Motors" }),
        f("country_of_origin", "Country of Origin", "combo", { options: ["India", "Sweden", "Germany", "Japan", "South Korea", "USA"], sample: "India" }),
        f("description", "Description", "textarea", { wide: true, sample: "Commercial vehicle OEM" })
      ]
    },
    {
      slug: "vehicle_model", code: "VHC-MOD", group: "05", title: "Vehicle Model Master",
      idLabel: "Model ID", codeField: "model_code", nameField: "model_name",
      fields: [
        f("model_code", "Model Code", "text", { req: true, placeholder: "e.g. PRIMA-5530", sample: "SIGNA-4825" }),
        f("model_name", "Model Name", "text", { req: true, placeholder: "e.g. Signa 4825.TK", sample: "Signa 4825.TK" }),
        f("vehicle_make", "Vehicle Make", "combo", { req: true, lookup: "vehicle_make", sample: "Tata Motors" }),
        f("vehicle_type", "Vehicle Type", "combo", { req: true, lookup: "vehicle_type", sample: "Truck" }),
        f("description", "Description", "textarea", { wide: true, sample: "Multi-axle commercial model" })
      ]
    },
    {
      slug: "vehicle_variant", code: "VHC-VAR", group: "05", title: "Vehicle Variant Master",
      idLabel: "Variant ID", codeField: "variant_code", nameField: "variant_name",
      fields: [
        f("variant_code", "Variant Code", "text", { req: true, placeholder: "e.g. BS6-6.7L", sample: "BS6-6.7L" }),
        f("variant_name", "Variant Name", "text", { req: true, placeholder: "e.g. Signa 4825 BS6", sample: "Signa 4825 BS6" }),
        f("vehicle_model", "Vehicle Model", "combo", { req: true, lookup: "vehicle_model", sample: "Signa 4825.TK" }),
        f("engine_capacity", "Engine Capacity", "text", { placeholder: "e.g. 6700 CC / 6.7L", sample: "6700 CC" }),
        f("fuel_type", "Fuel Type", "combo", { req: true, lookup: "fuel_type", options: ["Diesel", "Petrol", "CNG", "LNG", "Electric", "Hybrid"], sample: "Diesel" }),
        f("transmission_type", "Transmission Type", "combo", { req: true, lookup: "transmission_type", options: ["Manual", "Automatic", "AMT", "CVT"], sample: "Manual" }),
        f("description", "Description", "textarea", { wide: true, sample: "BS6 Phase 2 variant" })
      ]
    },
    {
      slug: "vehicle_body_type", code: "VHC-BDY", group: "05", title: "Vehicle Body Type Master",
      idLabel: "Body Type ID", codeField: "body_type_code", nameField: "body_type_name",
      fields: [
        f("body_type_code", "Body Type Code", "text", { req: true, placeholder: "e.g. OPEN, CLOSED, TIPPER", sample: "CLOSED" }),
        f("body_type_name", "Body Type Name", "text", { req: true, placeholder: "e.g. Closed Body / Container", sample: "Closed Body" }),
        f("description", "Description", "textarea", { wide: true, sample: "Open Body, Closed Body, Tipper, Tanker, Flatbed" })
      ]
    },
    {
      slug: "vehicle_goods_type", code: "VHC-GDS", group: "05", title: "Vehicle Goods Type Master",
      idLabel: "Goods Type ID", codeField: "goods_type_code", nameField: "goods_type_name",
      fields: [
        f("goods_type_code", "Goods Type Code", "text", { req: true, placeholder: "e.g. GEN, BULK, LIQ, HAZ", sample: "GEN" }),
        f("goods_type_name", "Goods Type Name", "text", { req: true, placeholder: "e.g. General Cargo", sample: "General Cargo" }),
        f("description", "Description", "textarea", { wide: true, sample: "General Cargo, Bulk Cargo, Liquid Cargo, Hazardous" })
      ]
    },
    {
      slug: "vehicle_ownership_type", code: "VHC-OWN", group: "05", title: "Vehicle Ownership Type Master",
      idLabel: "Ownership Type ID", codeField: "ownership_type_code", nameField: "ownership_type_name",
      fields: [
        f("ownership_type_code", "Ownership Type Code", "text", { req: true, placeholder: "e.g. OWN, LEASE, RENT, ATT", sample: "OWN" }),
        f("ownership_type_name", "Ownership Type Name", "text", { req: true, placeholder: "e.g. Owned", sample: "Owned" }),
        f("description", "Description", "textarea", { wide: true, sample: "Owned, Leased, Rented, Hired / Attached" })
      ]
    },
    {
      slug: "fuel_type", code: "VHC-FUL", group: "05", title: "Fuel Type Master",
      idLabel: "Fuel Type ID", codeField: "fuel_type_code", nameField: "fuel_type_name",
      fields: [
        f("fuel_type_code", "Fuel Type Code", "text", { req: true, placeholder: "e.g. DSL, PTL, CNG, EV", sample: "DSL" }),
        f("fuel_type_name", "Fuel Type Name", "text", { req: true, placeholder: "e.g. Diesel", sample: "Diesel" }),
        f("description", "Description", "textarea", { wide: true, sample: "Diesel, Petrol, CNG, LNG, Electric, Hybrid" })
      ]
    },
    {
      slug: "engine_type", code: "VHC-ENG", group: "05", title: "Engine Type Master",
      idLabel: "Engine Type ID", codeField: "engine_type_code", nameField: "engine_type_name",
      fields: [
        f("engine_type_code", "Engine Type Code", "text", { req: true, placeholder: "e.g. ICE-BS6, EV-DRV", sample: "ICE-BS6" }),
        f("engine_type_name", "Engine Type Name", "text", { req: true, placeholder: "e.g. Internal Combustion BS6", sample: "Internal Combustion BS6" }),
        f("description", "Description", "textarea", { wide: true, sample: "Internal Combustion, Electric Motor, Hybrid" })
      ]
    },
    {
      slug: "transmission_type", code: "VHC-TRN", group: "05", title: "Transmission Type Master",
      idLabel: "Transmission Type ID", codeField: "transmission_type_code", nameField: "transmission_type_name",
      fields: [
        f("transmission_type_code", "Transmission Type Code", "text", { req: true, placeholder: "e.g. MAN, AUTO, AMT, CVT", sample: "MAN" }),
        f("transmission_type_name", "Transmission Type Name", "text", { req: true, placeholder: "e.g. Manual", sample: "Manual" }),
        f("description", "Description", "textarea", { wide: true, sample: "Manual, Automatic, AMT, CVT" })
      ]
    },
    {
      slug: "axle_configuration", code: "VHC-AXL", group: "05", title: "Axle Configuration Master",
      idLabel: "Axle Configuration ID", codeField: "axle_code", nameField: "axle_name",
      fields: [
        f("axle_code", "Axle Configuration Code", "text", { req: true, placeholder: "e.g. 4X2, 6X2, 6X4, 8X4", sample: "6X4" }),
        f("axle_name", "Axle Configuration Name", "text", { req: true, placeholder: "e.g. 6x4 Multi-Axle", sample: "6x4 Multi-Axle" }),
        f("number_of_axles", "Number of Axles", "number", { req: true, min: 1, max: 12, sample: "3" }),
        f("description", "Description", "textarea", { wide: true, sample: "Total axle count configuration" })
      ]
    },
    {
      slug: "tyre_specification", code: "VHC-TYR", group: "05", title: "Tyre Specification Master",
      idLabel: "Tyre Specification ID", codeField: "tyre_spec_code", nameField: "tyre_size",
      fields: [
        f("tyre_spec_code", "Tyre Specification Code", "text", { req: true, placeholder: "e.g. 295-80R225", sample: "295-80R225" }),
        f("tyre_size", "Tyre Size", "text", { req: true, placeholder: "e.g. 295/80R22.5", sample: "295/80R22.5" }),
        f("tyre_type", "Tyre Type", "select", { req: true, options: ["Radial", "Bias"], sample: "Radial" }),
        f("ply_rating", "Ply Rating", "text", { placeholder: "e.g. 16PR", sample: "16PR" }),
        f("load_index", "Load Index", "text", { placeholder: "e.g. 152/148", sample: "152/148" }),
        f("speed_rating", "Speed Rating", "text", { placeholder: "e.g. M", sample: "M" }),
        f("description", "Description", "textarea", { wide: true, sample: "Heavy truck radial tubeless tyre" })
      ]
    },
    {
      slug: "battery_specification", code: "VHC-BAT", group: "05", title: "Battery Specification Master",
      idLabel: "Battery Specification ID", codeField: "battery_spec_code", nameField: "battery_type",
      fields: [
        f("battery_spec_code", "Battery Specification Code", "text", { req: true, placeholder: "e.g. LA-12V-150", sample: "LA-12V-150" }),
        f("battery_type", "Battery Type", "combo", { req: true, options: ["Lead Acid", "Lithium-Ion", "AGM", "Gel"], sample: "Lead Acid" }),
        f("voltage", "Voltage (V)", "combo", { req: true, options: ["12V", "24V", "48V"], sample: "12V" }),
        f("capacity_ah", "Capacity (Ah)", "number", { req: true, min: 1, sample: "150" }),
        f("battery_brand", "Battery Brand", "combo", { options: ["Exide", "Amaron", "Tata Green", "Luminous", "SF Sonic"], sample: "Exide" }),
        f("description", "Description", "textarea", { wide: true, sample: "Heavy commercial starter battery" })
      ]
    },
    {
      slug: "vehicle_status", code: "VHC-STS", group: "05", title: "Vehicle Status Master",
      idLabel: "Vehicle Status ID", codeField: "status_code", nameField: "status_name",
      fields: [
        f("status_code", "Status Code", "text", { req: true, placeholder: "e.g. AVAIL, TRIP, MAINT, ACC", sample: "AVAIL" }),
        f("status_name", "Status Name", "text", { req: true, placeholder: "e.g. Available", sample: "Available" }),
        f("description", "Description", "textarea", { wide: true, sample: "Available, On Trip, Under Maintenance, Accident" })
      ]
    },
    {
      slug: "vehicle_attachment_type", code: "VHC-ATT", group: "05", title: "Vehicle Attachment Type Master",
      idLabel: "Attachment Type ID", codeField: "attachment_type_code", nameField: "attachment_type_name",
      fields: [
        f("attachment_type_code", "Attachment Type Code", "text", { req: true, placeholder: "e.g. TRL, HYD, TROL", sample: "TRL" }),
        f("attachment_type_name", "Attachment Type Name", "text", { req: true, placeholder: "e.g. Trailer", sample: "Trailer" }),
        f("description", "Description", "textarea", { wide: true, sample: "Trailer, Hydraulic Trailer, Trolley, Tipper Attachment" })
      ]
    },
    {
      slug: "vehicle_usage_type", code: "VHC-USG", group: "05", title: "Vehicle Usage Type Master",
      idLabel: "Usage Type ID", codeField: "usage_type_code", nameField: "usage_type_name",
      fields: [
        f("usage_type_code", "Usage Type Code", "text", { req: true, placeholder: "e.g. GOODS, PASS, SITE", sample: "GOODS" }),
        f("usage_type_name", "Usage Type Name", "text", { req: true, placeholder: "e.g. Goods Transport", sample: "Goods Transport" }),
        f("description", "Description", "textarea", { wide: true, sample: "Goods Transport, Passenger Transport, Site Utility" })
      ]
    }
  ];

  const BY_SLUG = Object.fromEntries(SCHEMAS.map((s) => [s.slug, s]));
  const BY_CODE = Object.fromEntries(SCHEMAS.map((s) => [s.code, s]));

  return { SCHEMAS, BY_SLUG, BY_CODE, STATUS_OPTS, YES_NO, INDIAN_STATES };
});
