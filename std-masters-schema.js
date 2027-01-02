"use strict";
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.erpStdMasterSchemas = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const YES_NO = ["Yes", "No"];
  const STATUS_OPTS = ["ACTIVE", "DRAFT", "INACTIVE"];
  const INDIAN_STATES = [
    "Andaman and Nicobar Islands","Andhra Pradesh","Arunachal Pradesh","Assam","Bihar",
    "Chandigarh","Chhattisgarh","Dadra and Nagar Haveli and Daman and Diu","Delhi","Goa",
    "Gujarat","Haryana","Himachal Pradesh","Jammu and Kashmir","Jharkhand","Karnataka",
    "Kerala","Ladakh","Lakshadweep","Madhya Pradesh","Maharashtra","Manipur","Meghalaya",
    "Mizoram","Nagaland","Odisha","Puducherry","Punjab","Rajasthan","Sikkim","Tamil Nadu",
    "Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal"
  ];
  const RETIRED_GEO_CODES = {
    "CTR-01": "PIN-01",
    "STE-01": "PIN-01",
    "DST-02": "PIN-01",
    "CTY-02": "PIN-01",
    country: "pin_code",
    state: "pin_code",
    district: "pin_code",
    city: "pin_code"
  };
  const RETIRED_GEO_SLUGS = new Set(["country", "state", "district", "city"]);
  const RETIRED_GEO_NOTICE = "Country, State, District, City & Currency are now auto-fetched from PIN-01 (PIN Code Master).";

  // Field helper: { key, label, type, req, options, lookup, multi, placeholder, wide, def, sample, min, max, step }
  const f = (key, label, type, extra) => {
    const def = Object.assign({ key, label, type: type || "text", req: false }, extra || {});
    if (def.lookup && RETIRED_GEO_SLUGS.has(def.lookup)) {
      delete def.lookup;
      if (def.type === "multicombo") def.type = "text";
      if (!def.placeholder && /^(state|applicable_state|from_state|to_state)$/i.test(key)) {
        def.placeholder = "Auto-filled from PIN-01 or select State";
      } else if (!def.placeholder && /^country/i.test(key)) {
        def.placeholder = "Auto-filled from PIN-01 (e.g. India)";
      } else if (!def.placeholder && /^(city|district|service_area)$/i.test(key)) {
        def.placeholder = "Auto-filled from PIN-01";
      }
    }
    if (def.lookup) delete def.options;
    return def;
  };

  const SCHEMAS = [
    // ==================== 01 · ORGANIZATION & ADMINISTRATION ====================
    {
      slug: "business_unit", code: "BU-01", group: "01", title: "Business Unit Master",
      idLabel: "Business Unit ID", codeField: "business_unit_code", nameField: "business_unit_name",
      fields: [
        f("business_unit_code", "Business Unit Code", "text", { req: true, placeholder: "e.g. BU-TRN, BU-LOG", sample: "BU-LOG" }),
        f("business_unit_name", "Business Unit Name", "text", { req: true, placeholder: "e.g. Fleet Logistics Unit", sample: "Fleet Logistics" }),
        f("business_unit_type", "Business Unit Type", "combo", { req: true, options: ["Transport", "Logistics", "Construction", "Trading", "Service", "Warehousing", "Infrastructure"], sample: "Logistics" }),
        f("business_unit_head", "Business Unit Head", "combo", { lookup: "employee", placeholder: "Select responsible person or + Create", sample: "" }),
        f("contact_number", "Contact Number", "text", { placeholder: "10-digit mobile number", sample: "9876543210" }),
        f("email_id", "Email ID", "text", { placeholder: "Official email address", sample: "logistics@company.com" }),
        f("address", "Address", "textarea", { wide: true, placeholder: "Business unit office address", sample: "Head Office, Industrial Area" })
      ]
    },
    {
      slug: "division", code: "DIV-01", group: "01", title: "Division Master",
      idLabel: "Division ID", codeField: "division_code", nameField: "division_name",
      fields: [
        f("division_code", "Division Code", "text", { req: true, placeholder: "e.g. DIV-NORTH, DIV-BULK", sample: "DIV-BULK" }),
        f("division_name", "Division Name", "text", { req: true, placeholder: "e.g. Bulk Freight Division", sample: "Bulk Freight" }),
        f("business_unit", "Business Unit", "combo", { req: true, lookup: "business_unit", placeholder: "Link with Business Unit Master", sample: "Fleet Logistics" }),
        f("division_head", "Division Head", "combo", { lookup: "employee", placeholder: "Select responsible person or + Create", sample: "" }),
        f("contact_number", "Contact Number", "text", { placeholder: "10-digit mobile number", sample: "9876543211" }),
        f("email_id", "Email ID", "text", { placeholder: "Official email address", sample: "bulk@company.com" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Short description", sample: "Handles long-haul bulk cargo operations" })
      ]
    },
    {
      slug: "designation", code: "DES-01", group: "01", title: "Designation Master",
      idLabel: "Designation ID", codeField: "designation_code", nameField: "designation_name",
      fields: [
        f("designation_code", "Designation Code", "text", { req: true, placeholder: "e.g. MGR, ACC, DRV", sample: "MGR" }),
        f("designation_name", "Designation Name", "text", { req: true, placeholder: "e.g. Operations Manager", sample: "Operations Manager" }),
        f("department", "Department", "combo", { lookup: "department", placeholder: "Link with Department Master", sample: "Operations" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Short description", sample: "Manages daily branch fleet operations" })
      ]
    },
    {
      slug: "financial_year", code: "FY-01", group: "01", title: "Financial Year Master",
      idLabel: "Financial Year ID", codeField: "financial_year_code", nameField: "financial_year_name",
      fields: [
        f("financial_year_code", "Financial Year Code", "text", { req: true, placeholder: "e.g. FY2026-27", sample: "FY2026-27" }),
        f("financial_year_name", "Financial Year Name", "text", { req: true, placeholder: "e.g. 2026-2027", sample: "2026-2027" }),
        f("start_date", "Start Date", "date", { req: true, sample: "2026-04-01" }),
        f("end_date", "End Date", "date", { req: true, sample: "2027-03-31" }),
        f("books_opening_date", "Books Opening Date", "date", { req: true, sample: "2026-04-01" }),
        f("books_closing_date", "Books Closing Date", "date", { req: true, sample: "2027-03-31" }),
        f("current_financial_year", "Current Financial Year", "select", { req: true, options: YES_NO, def: "No", sample: "Yes" }),
        f("fy_status", "Period Status (Open / Closed)", "select", { req: true, options: ["Open", "Closed"], def: "Open", sample: "Open" })
      ]
    },
    {
      slug: "holiday_calendar", code: "HOL-01", group: "01", title: "Holiday Calendar Master",
      idLabel: "Holiday ID", codeField: "holiday_code", nameField: "holiday_name",
      fields: [
        f("holiday_code", "Holiday Code", "text", { req: true, placeholder: "e.g. HOL-REP26", sample: "HOL-REP26" }),
        f("holiday_name", "Holiday Name", "text", { req: true, placeholder: "e.g. Republic Day", sample: "Republic Day" }),
        f("holiday_date", "Holiday Date", "date", { req: true, sample: "2027-01-26" }),
        f("holiday_type", "Holiday Type", "combo", { req: true, options: ["National", "State", "Festival", "Company Holiday"], sample: "National" }),
        f("business_unit", "Business Unit (Optional)", "combo", { lookup: "business_unit", placeholder: "Link with Business Unit Master", sample: "" }),
        f("division", "Division (Optional)", "combo", { lookup: "division", placeholder: "Link with Division Master", sample: "" }),
        f("applicable_location", "Applicable Location (Optional)", "combo", { lookup: "location", placeholder: "Link with Location Master", sample: "" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Short description", sample: "National public holiday across locations" })
      ]
    },
    {
      slug: "shift", code: "SHF-01", group: "01", title: "Shift Master",
      idLabel: "Shift ID", codeField: "shift_code", nameField: "shift_name",
      fields: [
        f("shift_code", "Shift Code", "text", { req: true, placeholder: "e.g. GEN, NGHT", sample: "GEN" }),
        f("shift_name", "Shift Name", "text", { req: true, placeholder: "e.g. General Shift", sample: "General Shift" }),
        f("business_unit", "Business Unit (Optional)", "combo", { lookup: "business_unit", placeholder: "Link with Business Unit Master", sample: "" }),
        f("applicable_branch", "Branch (Optional)", "combo", { lookup: "branch", placeholder: "Link with Branch Master", sample: "" }),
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
        f("business_unit", "Business Unit (Optional)", "combo", { lookup: "business_unit", sample: "" }),
        f("division", "Division (Optional)", "combo", { lookup: "division", sample: "" }),
        f("department", "Department (Optional)", "combo", { lookup: "department", sample: "" }),
        f("approval_level", "Approval Level", "combo", { req: true, options: ["1", "2", "3", "4", "5"], sample: "1" }),
        f("approver_designation", "Approver Designation", "multicombo", { req: true, lookup: "designation", options: ["Manager", "Department Head", "Finance Head", "Director"], wide: true, sample: "Operations Manager" }),
        f("description", "Description", "textarea", { wide: true, placeholder: "Approval rule description", sample: "Level 1 approval for vouchers" })
      ]
    },
    {
      slug: "numbering_series", code: "NUM-01", group: "01", title: "Numbering Series Master",
      idLabel: "Series ID", codeField: "series_code", nameField: "series_name",
      fields: [
        f("series_code", "Series Code", "text", { req: true, placeholder: "e.g. SER-INV-26", sample: "SER-INV-26" }),
        f("series_name", "Series Name", "text", { req: true, placeholder: "e.g. Sales Invoice FY26-27", sample: "Sales Invoice" }),
        f("company", "Company", "combo", { lookup: "company", placeholder: "Link with Company Master", sample: "" }),
        f("branch", "Branch (Optional)", "combo", { lookup: "branch", placeholder: "Link with Branch Master", sample: "" }),
        f("financial_year", "Financial Year", "combo", { lookup: "financial_year", placeholder: "Link with Financial Year Master", sample: "2026-2027" }),
        f("document_type", "Document Type", "combo", { req: true, options: ["Sales Invoice", "Purchase Invoice", "Purchase Order", "Sales Order", "LR (Lorry Receipt)", "Trip", "Payment Voucher", "Receipt Voucher", "Journal Voucher", "Debit Note", "Credit Note", "Gate Pass", "Work Order"], sample: "Sales Invoice" }),
        f("prefix", "Prefix", "text", { req: true, placeholder: "e.g. INV / PO / LR", sample: "INV/" }),
        f("starting_number", "Starting Number", "number", { req: true, min: 1, def: "1", sample: "1" }),
        f("current_number", "Current Number", "number", { req: true, min: 0, def: "0", sample: "0" }),
        f("number_length", "Number Length (Total Digits)", "number", { req: true, min: 1, max: 12, def: "5", sample: "5" }),
        f("suffix", "Suffix (Optional)", "text", { placeholder: "e.g. /26-27", sample: "/26-27" }),
        f("financial_year_wise", "Financial Year Wise", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("reset_frequency", "Reset Frequency", "combo", { req: true, options: ["Never", "Yearly", "Monthly"], def: "Yearly", sample: "Yearly" }),
        f("effective_from_date", "Effective From Date", "date", { req: true, sample: "2026-04-01" }),
        f("effective_to_date", "Effective To Date", "date", { sample: "2027-03-31" })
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
        f("account_nature", "Account Nature", "combo", { req: true, options: ["Asset", "Liability", "Income", "Expense", "Equity"], sample: "Asset" }),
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
        f("cost_centre_type", "Cost Centre Type", "combo", { req: true, options: ["Department", "Project", "Branch", "Business Unit", "Division", "Vehicle", "Other"], sample: "Department" }),
        f("parent_cost_centre", "Parent Cost Centre", "combo", { lookup: "cost_center", sample: "" }),
        f("business_unit", "Business Unit", "combo", { lookup: "business_unit", sample: "" }),
        f("division", "Division", "combo", { lookup: "division", sample: "" }),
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
        f("profit_centre_type", "Profit Centre Type", "combo", { req: true, options: ["Project", "Business Unit", "Division", "Branch", "Zone", "Other"], sample: "Branch" }),
        f("parent_profit_centre", "Parent Profit Centre", "combo", { lookup: "profit_center", sample: "" }),
        f("business_unit", "Business Unit", "combo", { lookup: "business_unit", sample: "" }),
        f("division", "Division", "combo", { lookup: "division", sample: "" }),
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
        f("cash_account_type", "Cash Account Type", "combo", { req: true, options: ["Main Cash", "Petty Cash", "Site Cash", "Trip Cash"], sample: "Petty Cash" }),
        f("linked_ledger_account", "Linked Ledger Account", "combo", { req: true, lookup: "gl_account", placeholder: "Select GL Ledger Account", sample: "Cash in Hand" }),
        f("responsible_person", "Responsible Person", "combo", { lookup: "employee", sample: "" }),
        f("location", "Location", "combo", { lookup: "location", placeholder: "Link Location or branch desk", sample: "Head Office" })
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
        f("voucher_category", "Voucher Category", "combo", { req: true, options: ["Accounting", "Sales", "Purchase", "Inventory", "Banking"], sample: "Purchase" }),
        f("voucher_nature", "Voucher Nature", "combo", { req: true, options: ["Debit", "Credit", "Both"], sample: "Both" }),
        f("numbering_series", "Numbering Series", "combo", { lookup: "numbering_series", placeholder: "Link with Numbering Series Master", sample: "" }),
        f("prefix", "Prefix", "text", { placeholder: "e.g. PUR/26-27/", sample: "PUR/" }),
        f("numbering_method", "Numbering Method", "combo", { req: true, options: ["Automatic", "Manual"], sample: "Automatic" }),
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
        f("budget_head_type", "Budget Head Type", "combo", { req: true, options: ["Income", "Expense", "Capital Expenditure"], sample: "Expense" }),
        f("parent_budget_head", "Parent Budget Head", "combo", { lookup: "budget_head", sample: "" }),
        f("financial_year", "Financial Year", "combo", { lookup: "financial_year", placeholder: "Link with Financial Year Master", sample: "2026-2027" }),
        f("business_unit", "Business Unit", "combo", { lookup: "business_unit", sample: "" }),
        f("department", "Department", "combo", { lookup: "department", sample: "" }),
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
        f("overdue_action", "Overdue Action", "combo", { req: true, options: ["Warning", "Block Sales", "Require Approval"], sample: "Warning" }),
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
        f("customer_group", "Customer Group", "combo", { lookup: "customer_group", placeholder: "Link with Customer Group Master", sample: "Corporate Accounts" }),
        f("description", "Description", "textarea", { wide: true, sample: "Fast moving consumer goods sector" })
      ]
    },
    {
      slug: "customer_type", code: "CTY-01", group: "03", title: "Customer Type Master",
      idLabel: "Customer Type ID", codeField: "customer_type_code", nameField: "customer_type_name",
      fields: [
        f("customer_type_code", "Customer Type Code", "text", { req: true, placeholder: "e.g. IND, CORP, GOV, DEALER", sample: "CORP" }),
        f("customer_type_name", "Customer Type Name", "text", { req: true, placeholder: "e.g. Corporate", sample: "Corporate" }),
        f("customer_category", "Customer Category", "combo", { lookup: "customer_category", placeholder: "Link with Customer Category Master", sample: "FMCG Clients" }),
        f("description", "Description", "textarea", { wide: true, sample: "Individual, Corporate, Government, Dealer, Contractor" })
      ]
    },
    {
      slug: "customer_address", code: "CAD-01", group: "03", title: "Customer Address Master",
      idLabel: "Address ID", codeField: "address_code", nameField: "customer_name",
      fields: [
        f("address_code", "Address Code", "text", { req: true, placeholder: "e.g. CAD-001", sample: "CAD-001" }),
        f("customer_name", "Customer", "combo", { req: true, lookup: "party_customer", placeholder: "Link Customer from Party Master", sample: "ABC Logistics Pvt Ltd" }),
        f("address_type", "Address Type", "combo", { req: true, options: ["Registered Office", "Billing", "Shipping", "Branch", "Other"], sample: "Billing" }),
        f("address_line_1", "Address Line 1", "text", { req: true, wide: true, sample: "Plot 12, Sector 18" }),
        f("address_line_2", "Address Line 2", "text", { wide: true, sample: "Vashi Industrial Area" }),
        f("country", "Country", "combo", { req: true, lookup: "country", options: ["India", "Nepal", "Bhutan", "Bangladesh"], def: "India", sample: "India" }),
        f("state", "State", "combo", { req: true, lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("district", "District", "combo", { req: true, lookup: "district", placeholder: "Search or create district", sample: "Thane" }),
        f("city", "City", "combo", { req: true, lookup: "city", placeholder: "Search or create city", sample: "Navi Mumbai" }),
        f("pin_code", "PIN Code", "combo", { req: true, lookup: "pin_code", placeholder: "Search or create PIN code", sample: "400703" }),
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
        f("contact_type", "Contact Type", "combo", { req: true, options: ["Primary", "Accounts", "Purchase", "Sales", "Other"], sample: "Primary" })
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
        f("product_service", "Product / Service", "combo", { req: true, lookup: "goods_material", options: ["GTA Road Freight", "FTL Container", "PTL Cargo", "ODC Transport", "Warehousing"], sample: "GTA Road Freight" }),
        f("rate", "Agreed Rate", "number", { req: true, min: 0, step: "0.01", sample: "42000" }),
        f("uom", "UOM", "combo", { req: true, lookup: "uom", options: ["TRIP", "MT", "KM", "KG", "CFT", "DAY", "MONTH"], sample: "TRIP" }),
        f("currency", "Currency", "combo", { req: true, lookup: "currency", options: ["INR", "USD", "EUR"], def: "INR", sample: "INR" }),
        f("discount_pct", "Discount (%)", "number", { min: 0, max: 100, step: "0.01", def: "0", sample: "0" }),
        f("gst_applicable", "GST Applicable", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("gst_rate_pct", "GST Rate (%)", "combo", { lookup: "gst_rate", options: ["0", "5", "12", "18", "28"], sample: "12" }),
        f("payment_terms", "Payment Terms", "combo", { lookup: "customer_credit_terms", sample: "30 Days Credit" }),
        f("contract_status", "Contract Status", "combo", { req: true, options: ["Draft", "Active", "Expired", "Cancelled"], def: "Draft", sample: "Draft" })
      ]
    },
    {
      slug: "broker", code: "BRK-01", group: "03", title: "Broker Master",
      idLabel: "Broker ID", codeField: "broker_code", nameField: "broker_name",
      fields: [
        f("broker_code", "Broker Code", "text", { req: true, placeholder: "e.g. BRK-001", sample: "BRK-001" }),
        f("broker_name", "Broker Name", "text", { req: true, sample: "Shree Transport Brokers" }),
        f("broker_type", "Broker Type", "combo", { req: true, options: ["Individual", "Company", "Firm"], sample: "Firm" }),
        f("contact_person", "Contact Person", "text", { sample: "Mahesh Patel" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "broker@example.com" }),
        f("pan", "PAN", "text", { sample: "ABCDE1234F" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("commission_type", "Commission Type", "combo", { req: true, options: ["Percentage", "Fixed Amount"], sample: "Percentage" }),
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
        f("agent_type", "Agent Type", "combo", { req: true, options: ["Individual", "Company", "Firm"], sample: "Individual" }),
        f("contact_person", "Contact Person", "text", { sample: "Vikram Singh" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "agent@example.com" }),
        f("pan", "PAN", "text", { sample: "ABCDE1234F" }),
        f("gstin", "GSTIN", "text", { sample: "" }),
        f("assigned_territory", "Assigned Area / Territory", "combo", { lookup: "state", options: ["North Zone", "South Zone", "East Zone", "West Zone", "Central Zone"], sample: "West Zone" }),
        f("commission_type", "Commission Type", "combo", { req: true, options: ["Percentage", "Fixed Amount"], sample: "Percentage" }),
        f("commission_rate", "Commission Rate", "number", { min: 0, step: "0.01", sample: "3" }),
        f("bank_name", "Bank Name", "combo", { lookup: "bank_master", sample: "" }),
        f("account_number", "Account Number", "text", { sample: "" }),
        f("ifsc_code", "IFSC Code", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Commercial Hub" })
      ]
    },
    {
      slug: "enquiry_type", code: "ETP-01", group: "03", title: "Enquiry Type / Service Catalogue Master",
      idLabel: "Enquiry Type ID", codeField: "enquiry_type_code", nameField: "enquiry_type_name",
      fields: [
        f("enquiry_type_code", "Enquiry Type Code", "text", { req: true, placeholder: "e.g. ENQ-001", sample: "ENQ-001" }),
        f("enquiry_type_name", "Enquiry Type / Service Name", "text", { req: true, placeholder: "e.g. Transportation Service", sample: "Transportation Service" }),
        f("description", "Description", "textarea", { wide: true, sample: "Used in CRM LDM-01 Lead Entry & Excel Import dropdown" })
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
        f("vendor_group", "Vendor Group", "combo", { lookup: "vendor_group", placeholder: "Link with Vendor Group Master", sample: "Service Providers" }),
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
        f("vendor_category", "Vendor Category", "combo", { lookup: "vendor_category", placeholder: "Link with Vendor Category Master", sample: "Goods Supplier" }),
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
        f("country", "Country", "combo", { req: true, lookup: "country", options: ["India", "Nepal", "Bhutan", "Bangladesh"], def: "India", sample: "India" }),
        f("state", "State", "combo", { req: true, lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("district", "District", "combo", { req: true, lookup: "district", sample: "Surat" }),
        f("city", "City", "combo", { req: true, lookup: "city", sample: "Surat" }),
        f("pin_code", "PIN Code", "combo", { req: true, lookup: "pin_code", sample: "395001" }),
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
        f("tyre_brand", "Tyre Brand", "multicombo", { lookup: "tyre_brand", options: ["MRF", "Apollo", "CEAT", "JK Tyre", "Bridgestone", "Michelin", "Birla"], sample: "MRF" }),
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
        f("pin_code", "PIN Code (Auto-Fill Origin)", "combo", { lookup: "pin_code", placeholder: "Type 6-digit PIN to auto-fill Country", sample: "400703" }),
        f("country_of_origin", "Country of Origin", "combo", { options: ["India", "Japan", "Germany", "Sweden", "USA", "South Korea", "France", "China"], placeholder: "Auto-filled from PIN-01 or type country", sample: "India" }),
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
    },

    // ==================== 06 · VEHICLE COMPLIANCE ====================
    {
      slug: "compliance_type", code: "CMT-01", group: "06", title: "Compliance Type Master",
      idLabel: "Compliance Type ID", codeField: "compliance_type_code", nameField: "compliance_type_name",
      fields: [
        f("compliance_type_code", "Compliance Type Code", "text", { req: true, placeholder: "e.g. INS, RC, FC, PUC", sample: "INS" }),
        f("compliance_type_name", "Compliance Type Name", "text", { req: true, placeholder: "e.g. Insurance, RC, Fitness, Permit, PUC", sample: "Insurance" }),
        f("description", "Description", "textarea", { wide: true, sample: "Motor vehicle statutory compliance category" })
      ]
    },
    {
      slug: "insurance_type", code: "INS-01", group: "06", title: "Insurance Type Master",
      idLabel: "Insurance Type ID", codeField: "insurance_type_code", nameField: "insurance_type_name",
      fields: [
        f("insurance_type_code", "Insurance Type Code", "text", { req: true, placeholder: "e.g. TP, COMP, OD", sample: "COMP" }),
        f("insurance_type_name", "Insurance Type Name", "text", { req: true, placeholder: "e.g. Comprehensive", sample: "Comprehensive" }),
        f("description", "Description", "textarea", { wide: true, sample: "Third Party, Comprehensive, Own Damage policy" })
      ]
    },
    {
      slug: "rc_type", code: "RCT-01", group: "06", title: "Registration Certificate (RC) Type Master",
      idLabel: "RC Type ID", codeField: "rc_type_code", nameField: "rc_type_name",
      fields: [
        f("rc_type_code", "RC Type Code", "text", { req: true, placeholder: "e.g. RC-NEW, RC-REN", sample: "RC-NEW" }),
        f("rc_type_name", "RC Type Name", "text", { req: true, placeholder: "e.g. Commercial Registration", sample: "Commercial Registration" }),
        f("validity_period", "Validity Period", "text", { placeholder: "e.g. 15 Years", sample: "15 Years" }),
        f("linked_vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("description", "Description", "textarea", { wide: true, sample: "RTO registration certificate classification" })
      ]
    },
    {
      slug: "fc_type", code: "FCT-01", group: "06", title: "Fitness Certificate (FC) Type Master",
      idLabel: "FC Type ID", codeField: "fc_type_code", nameField: "fc_type_name",
      fields: [
        f("fc_type_code", "FC Type Code", "text", { req: true, placeholder: "e.g. FC-NEW, FC-REN", sample: "FC-REN" }),
        f("fc_type_name", "FC Type Name", "text", { req: true, placeholder: "e.g. Annual Fitness Test", sample: "Annual Fitness Test" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("validity_months", "Validity Period (Months)", "number", { min: 1, def: "12", sample: "12" }),
        f("description", "Description", "textarea", { wide: true, sample: "New Registration / Renewal / Fitness Test" })
      ]
    },
    {
      slug: "national_permit_type", code: "NPT-01", group: "06", title: "National Permit Type Master",
      idLabel: "National Permit Type ID", codeField: "permit_code", nameField: "permit_name",
      fields: [
        f("permit_code", "Permit Code", "text", { req: true, placeholder: "e.g. NP-5YR, NP-AUTH", sample: "NP-5YR" }),
        f("permit_name", "Permit Name", "text", { req: true, placeholder: "e.g. National Goods Permit", sample: "National Goods Permit" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("validity_period", "Validity Period", "text", { sample: "5 Years" }),
        f("description", "Description", "textarea", { wide: true, sample: "All-India national goods carriage permit" })
      ]
    },
    {
      slug: "state_permit_type", code: "SPT-01", group: "06", title: "State Permit Type Master",
      idLabel: "State Permit Type ID", codeField: "permit_code", nameField: "permit_name",
      fields: [
        f("permit_code", "Permit Code", "text", { req: true, placeholder: "e.g. SP-MH, SP-GJ", sample: "SP-MH" }),
        f("permit_name", "Permit Name", "text", { req: true, placeholder: "e.g. Maharashtra State Permit", sample: "Maharashtra State Permit" }),
        f("applicable_state", "State", "combo", { lookup: "state", sample: "Maharashtra" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("validity_period", "Validity Period", "text", { sample: "5 Years" }),
        f("description", "Description", "textarea", { wide: true, sample: "State-specific transport permit" })
      ]
    },
    {
      slug: "goods_carriage_permit_type", code: "GCP-01", group: "06", title: "Goods Carriage Permit Type Master",
      idLabel: "Permit Type ID", codeField: "permit_code", nameField: "permit_name",
      fields: [
        f("permit_code", "Permit Code", "text", { req: true, placeholder: "e.g. GCP-STD", sample: "GCP-STD" }),
        f("permit_name", "Permit Name", "text", { req: true, placeholder: "e.g. Public Carrier Goods Permit", sample: "Public Carrier Goods Permit" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("validity_period", "Validity Period", "text", { sample: "5 Years" }),
        f("description", "Description", "textarea", { wide: true, sample: "Goods carriage permit classification" })
      ]
    },
    {
      slug: "puc_type", code: "PUC-01", group: "06", title: "Pollution Certificate (PUC) Type Master",
      idLabel: "PUC Type ID", codeField: "puc_type_code", nameField: "puc_type_name",
      fields: [
        f("puc_type_code", "PUC Type Code", "text", { req: true, placeholder: "e.g. PUC-DSL, PUC-BS6", sample: "PUC-BS6" }),
        f("puc_type_name", "PUC Type Name", "text", { req: true, placeholder: "e.g. BS-VI Diesel Emission Check", sample: "BS-VI Diesel Emission Check" }),
        f("fuel_type", "Fuel Type", "combo", { lookup: "fuel_type", options: ["Diesel", "Petrol", "CNG", "LPG", "Electric"], sample: "Diesel" }),
        f("validity_months", "Validity Period (Months)", "number", { min: 1, def: "6", sample: "6" }),
        f("description", "Description", "textarea", { wide: true, sample: "Emission testing compliance certificate" })
      ]
    },
    {
      slug: "road_tax_type", code: "RDT-01", group: "06", title: "Road Tax Type Master",
      idLabel: "Road Tax Type ID", codeField: "tax_type_code", nameField: "tax_type_name",
      fields: [
        f("tax_type_code", "Tax Type Code", "text", { req: true, placeholder: "e.g. RT-QTR, RT-ANN, RT-LIFE", sample: "RT-QTR" }),
        f("tax_type_name", "Tax Type Name", "text", { req: true, placeholder: "e.g. One-Time / Quarterly / Annual", sample: "Quarterly Road Tax" }),
        f("applicable_state", "State", "combo", { lookup: "state", sample: "Maharashtra" }),
        f("tax_period", "Tax Period", "select", { options: ["Monthly", "Quarterly", "Half-Yearly", "Annual", "Lifetime"], sample: "Quarterly" }),
        f("description", "Description", "textarea", { wide: true, sample: "State motor vehicle road tax structure" })
      ]
    },
    {
      slug: "green_tax_type", code: "GRT-01", group: "06", title: "Green Tax Type Master",
      idLabel: "Green Tax Type ID", codeField: "green_tax_code", nameField: "green_tax_name",
      fields: [
        f("green_tax_code", "Green Tax Code", "text", { req: true, placeholder: "e.g. GTX-OLD8", sample: "GTX-OLD8" }),
        f("green_tax_name", "Green Tax Name", "text", { req: true, placeholder: "e.g. Commercial Environmental Tax", sample: "Commercial Environmental Tax" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("applicable_state", "State", "combo", { lookup: "state", sample: "Maharashtra" }),
        f("tax_period", "Tax Period", "select", { options: ["Annual", "3 Years", "5 Years"], sample: "Annual" }),
        f("description", "Description", "textarea", { wide: true, sample: "Environmental levy on older vehicles" })
      ]
    },
    {
      slug: "haz_goods_auth", code: "HGA-01", group: "06", title: "Hazardous Goods Authorization Master",
      idLabel: "Authorization ID", codeField: "auth_code", nameField: "auth_name",
      fields: [
        f("auth_code", "Authorization Code", "text", { req: true, placeholder: "e.g. HAZ-FLM, HAZ-CHM", sample: "HAZ-FLM" }),
        f("auth_name", "Authorization Name", "text", { req: true, placeholder: "e.g. Flammable Liquid Transport", sample: "Flammable Liquid Transport" }),
        f("goods_category", "Goods Category", "combo", { options: ["Chemical", "Petroleum", "Flammable Gas", "Explosives", "Corrosive", "Radioactive"], sample: "Petroleum" }),
        f("issuing_authority", "Issuing Authority", "combo", { lookup: "issuing_authority", options: ["RTO", "PESO", "MoRTH"], sample: "PESO" }),
        f("validity_period", "Validity Period", "text", { sample: "1 Year" }),
        f("description", "Description", "textarea", { wide: true, sample: "Hazardous goods carriage authorization" })
      ]
    },
    {
      slug: "all_india_permit_type", code: "AIP-01", group: "06", title: "All India Permit Type Master",
      idLabel: "All India Permit ID", codeField: "permit_code", nameField: "permit_name",
      fields: [
        f("permit_code", "Permit Code", "text", { req: true, placeholder: "e.g. AITP-STD", sample: "AITP-STD" }),
        f("permit_name", "Permit Name", "text", { req: true, placeholder: "e.g. All India Tourist / Carrier Permit", sample: "All India Goods Carrier Permit" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("validity_period", "Validity Period", "text", { sample: "5 Years" }),
        f("description", "Description", "textarea", { wide: true, sample: "Pan-India vehicle operating permit" })
      ]
    },
    {
      slug: "issuing_authority", code: "ISA-01", group: "06", title: "Issuing Authority Master",
      idLabel: "Authority ID", codeField: "authority_code", nameField: "authority_name",
      fields: [
        f("authority_code", "Authority Code", "text", { req: true, placeholder: "e.g. RTO-MH01, DTO-DL", sample: "RTO-MH01" }),
        f("authority_name", "Authority Name", "text", { req: true, placeholder: "e.g. RTO, DTO, Transport Department", sample: "RTO Mumbai Central" }),
        f("authority_type", "Authority Type", "select", { options: ["Government", "Private", "Statutory Board", "Insurance Company"], sample: "Government" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("city", "City", "combo", { lookup: "city", sample: "Mumbai" }),
        f("contact_number", "Contact Number", "text", { sample: "022-24944600" }),
        f("email_id", "Email ID", "text", { sample: "rto@example.gov.in" }),
        f("website", "Website", "text", { sample: "https://parivahan.gov.in" })
      ]
    },
    {
      slug: "compliance_applicability", code: "CPA-01", group: "06", title: "Compliance Applicability Master",
      idLabel: "Applicability ID", codeField: "applicability_code", nameField: "compliance_type",
      fields: [
        f("applicability_code", "Applicability Code", "text", { req: true, placeholder: "e.g. APP-HCV-NP", sample: "APP-HCV-NP" }),
        f("compliance_type", "Compliance Type", "combo", { req: true, lookup: "compliance_type", sample: "National Permit" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("ownership_type", "Ownership Type", "combo", { options: ["Own Fleet", "Attached", "Leased", "Market"], sample: "Own Fleet" }),
        f("fuel_type", "Fuel Type", "combo", { lookup: "fuel_type", options: ["Diesel", "Petrol", "CNG", "Electric"], sample: "Diesel" }),
        f("is_applicable", "Applicable", "select", { req: true, options: YES_NO, def: "Yes", sample: "Yes" }),
        f("condition_notes", "Mandatory Condition", "textarea", { wide: true, sample: "Mandatory for interstate commercial fleet" })
      ]
    },
    {
      slug: "doc_expiry_alert", code: "DEA-01", group: "06", title: "Document Expiry Alert Master",
      idLabel: "Alert ID", codeField: "alert_code", nameField: "alert_name",
      fields: [
        f("alert_code", "Alert Code", "text", { req: true, placeholder: "e.g. ALR-INS-30", sample: "ALR-INS-30" }),
        f("alert_name", "Alert Name", "text", { req: true, placeholder: "e.g. Insurance Expiry Alert", sample: "Insurance Expiry Alert" }),
        f("compliance_type", "Compliance Type", "combo", { req: true, lookup: "compliance_type", sample: "Insurance" }),
        f("first_alert_days", "First Alert Before (Days)", "number", { req: true, min: 0, def: "30", sample: "30" }),
        f("second_alert_days", "Second Alert Before (Days)", "number", { min: 0, def: "15", sample: "15" }),
        f("final_alert_days", "Final Alert Before (Days)", "number", { min: 0, def: "7", sample: "7" }),
        f("escalation_role", "Escalation Role", "combo", { lookup: "designation", options: ["Fleet Manager", "Operations Head", "Director"], sample: "Fleet Manager" }),
        f("notification_mode", "Notification Mode", "multicombo", { options: ["System", "Email", "SMS", "WhatsApp"], wide: true, sample: "System" })
      ]
    },

    // ==================== 07 · DRIVER & MANPOWER ====================
    {
      slug: "driver", code: "DRV-01", group: "07", title: "Driver Master",
      idLabel: "Driver ID", codeField: "driver_code", nameField: "driver_name",
      fields: [
        f("driver_code", "Driver Code", "text", { req: true, placeholder: "e.g. DRV-001", sample: "DRV-001" }),
        f("driver_name", "Driver Name", "text", { req: true, placeholder: "Full Name", sample: "Ramesh Kumar" }),
        f("father_name", "Father's Name", "text", { sample: "Suresh Kumar" }),
        f("dob", "Date of Birth", "date", { sample: "1990-05-12" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alt_mobile", "Alternate Mobile", "text", { sample: "" }),
        f("aadhaar_no", "Aadhaar No.", "text", { sample: "" }),
        f("address", "Residential Address", "textarea", { wide: true, sample: "Sector 14, Gurgaon, Haryana" }),
        f("licence_number", "Driving Licence Number", "text", { req: true, sample: "MH1220150012345" }),
        f("licence_class", "Licence Class", "multicombo", { lookup: "dl_class", options: ["LMV", "HMV", "HGV", "TRANS"], sample: "HMV" }),
        f("licence_type", "Licence Type", "combo", { lookup: "dl_type", options: ["Permanent", "Commercial", "Hazardous"], sample: "Commercial" }),
        f("licence_valid_to", "Licence Valid To", "date", { sample: "2030-05-11" }),
        f("employment_type", "Employment Type", "combo", { lookup: "driver_emp_type", options: ["Permanent", "Contractual", "Temporary"], sample: "Permanent" }),
        f("joining_date", "Joining Date", "date", { sample: "2024-04-01" }),
        f("salary_type", "Salary Type", "combo", { lookup: "driver_salary_type", options: ["Monthly Fixed", "Per Trip", "Per KM"], sample: "Monthly Fixed" }),
        f("emergency_contact_name", "Emergency Contact Name", "text", { sample: "Sunita Devi" }),
        f("emergency_contact_no", "Emergency Contact No.", "text", { sample: "9811112222" }),
        f("driver_category", "Driver Category", "combo", { lookup: "driver_category", sample: "Heavy Vehicle Driver" }),
        f("driver_status", "Driver Status", "combo", { lookup: "driver_status", options: ["Available", "On Trip", "On Leave", "Suspended"], def: "Available", sample: "Available" })
      ]
    },
    {
      slug: "helper", code: "HLP-01", group: "07", title: "Helper Master",
      idLabel: "Helper ID", codeField: "helper_code", nameField: "helper_name",
      fields: [
        f("helper_code", "Helper Code", "text", { req: true, placeholder: "e.g. HLP-001", sample: "HLP-001" }),
        f("helper_name", "Helper Name", "text", { req: true, sample: "Mahesh Yadav" }),
        f("father_name", "Father's Name", "text", { sample: "Ram Yadav" }),
        f("dob", "Date of Birth", "date", { sample: "1996-08-20" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876501234" }),
        f("alt_mobile", "Alternate Mobile", "text", { sample: "" }),
        f("address", "Residential Address", "textarea", { wide: true, sample: "Navi Mumbai, Maharashtra" }),
        f("employment_type", "Employment Type", "combo", { lookup: "driver_emp_type", options: ["Permanent", "Contractual", "Daily Wage"], sample: "Permanent" }),
        f("joining_date", "Joining Date", "date", { sample: "2024-06-01" }),
        f("emergency_contact_name", "Emergency Contact Name", "text", { sample: "" }),
        f("emergency_contact_no", "Emergency Contact No.", "text", { sample: "" }),
        f("helper_status", "Helper Status", "combo", { lookup: "driver_status", options: ["Available", "On Trip", "On Leave", "Inactive"], def: "Available", sample: "Available" })
      ]
    },
    {
      slug: "driver_category", code: "DRC-01", group: "07", title: "Driver Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. HVD, LVD, TRL", sample: "HVD" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Heavy Vehicle Driver", sample: "Heavy Vehicle Driver" }),
        f("applicable_licence_class", "Applicable Licence Class", "multicombo", { lookup: "dl_class", options: ["HMV", "HGV", "TRANS", "LMV"], sample: "HMV" }),
        f("description", "Description", "textarea", { wide: true, sample: "Long-haul heavy truck & trailer drivers" })
      ]
    },
    {
      slug: "dl_class", code: "DLC-01", group: "07", title: "Driving Licence Class Master",
      idLabel: "Licence Class ID", codeField: "licence_class_code", nameField: "licence_class_name",
      fields: [
        f("licence_class_code", "Licence Class Code", "text", { req: true, placeholder: "e.g. LMV, HMV, HGV, TRANS", sample: "HMV" }),
        f("licence_class_name", "Licence Class Name", "text", { req: true, placeholder: "e.g. Heavy Motor Vehicle", sample: "Heavy Motor Vehicle" }),
        f("description", "Description", "textarea", { wide: true, sample: "RTO endorsed driving licence vehicle class" })
      ]
    },
    {
      slug: "dl_type", code: "DLT-01", group: "07", title: "Driving Licence Type Master",
      idLabel: "Licence Type ID", codeField: "licence_type_code", nameField: "licence_type_name",
      fields: [
        f("licence_type_code", "Licence Type Code", "text", { req: true, placeholder: "e.g. PERM, COMM, HAZ", sample: "PERM" }),
        f("licence_type_name", "Licence Type Name", "text", { req: true, placeholder: "e.g. Permanent Commercial Licence", sample: "Permanent Commercial Licence" }),
        f("description", "Description", "textarea", { wide: true, sample: "Learner, Permanent, International, Hazardous endorsement" })
      ]
    },
    {
      slug: "driver_emp_type", code: "DET-01", group: "07", title: "Driver Employment Type Master",
      idLabel: "Employment Type ID", codeField: "employment_type_code", nameField: "employment_type_name",
      fields: [
        f("employment_type_code", "Employment Type Code", "text", { req: true, placeholder: "e.g. PERM, CONT, TEMP", sample: "PERM" }),
        f("employment_type_name", "Employment Type Name", "text", { req: true, placeholder: "e.g. Permanent", sample: "Permanent" }),
        f("description", "Description", "textarea", { wide: true, sample: "Permanent, Contractual, Temporary, Daily Wage" })
      ]
    },
    {
      slug: "driver_salary_type", code: "DST-01", group: "07", title: "Driver Salary Type Master",
      idLabel: "Salary Type ID", codeField: "salary_type_code", nameField: "salary_type_name",
      fields: [
        f("salary_type_code", "Salary Type Code", "text", { req: true, placeholder: "e.g. FIXED, TRIP, KM", sample: "FIXED" }),
        f("salary_type_name", "Salary Type Name", "text", { req: true, placeholder: "e.g. Fixed Monthly", sample: "Fixed Monthly" }),
        f("calculation_basis", "Calculation Basis", "select", { options: ["Monthly Fixed", "Per Trip", "Per KM", "Fixed + Trip"], sample: "Monthly Fixed" }),
        f("description", "Description", "textarea", { wide: true, sample: "Driver wage calculation method" })
      ]
    },
    {
      slug: "driver_allowance_type", code: "DAT-01", group: "07", title: "Driver Allowance Type Master",
      idLabel: "Allowance Type ID", codeField: "allowance_code", nameField: "allowance_name",
      fields: [
        f("allowance_code", "Allowance Code", "text", { req: true, placeholder: "e.g. DA-DAILY, DA-FOOD", sample: "DA-DAILY" }),
        f("allowance_name", "Allowance Name", "text", { req: true, placeholder: "e.g. Daily Allowance / Food Allowance", sample: "Daily Trip Bhatta" }),
        f("calculation_type", "Calculation Type", "select", { options: ["Fixed Amount", "Per Day", "Per Trip", "Per KM"], sample: "Per Day" }),
        f("description", "Description", "textarea", { wide: true, sample: "Daily, Food, Night Halt, Travel allowances" })
      ]
    },
    {
      slug: "driver_advance_type", code: "DAV-01", group: "07", title: "Driver Advance Type Master",
      idLabel: "Advance Type ID", codeField: "advance_type_code", nameField: "advance_type_name",
      fields: [
        f("advance_type_code", "Advance Type Code", "text", { req: true, placeholder: "e.g. ADV-TRIP, ADV-SAL", sample: "ADV-TRIP" }),
        f("advance_type_name", "Advance Type Name", "text", { req: true, placeholder: "e.g. Trip Advance", sample: "Trip Advance" }),
        f("description", "Description", "textarea", { wide: true, sample: "Trip Advance, Salary Advance, Emergency Advance" })
      ]
    },
    {
      slug: "driver_training_type", code: "DTR-01", group: "07", title: "Driver Training Type Master",
      idLabel: "Training Type ID", codeField: "training_type_code", nameField: "training_type_name",
      fields: [
        f("training_type_code", "Training Type Code", "text", { req: true, placeholder: "e.g. TRN-SAFE, TRN-HAZ", sample: "TRN-SAFE" }),
        f("training_type_name", "Training Type Name", "text", { req: true, placeholder: "e.g. Safety & Defensive Driving", sample: "Safety & Defensive Driving" }),
        f("training_mode", "Training Mode", "select", { options: ["Internal", "External", "Online", "Workshop"], sample: "Internal" }),
        f("validity_period", "Validity Period", "text", { sample: "1 Year" }),
        f("description", "Description", "textarea", { wide: true, sample: "Safety, Defensive Driving, Hazardous Goods training" })
      ]
    },
    {
      slug: "driver_doc_type", code: "DDT-01", group: "07", title: "Driver Document Type Master",
      idLabel: "Document Type ID", codeField: "doc_type_code", nameField: "doc_type_name",
      fields: [
        f("doc_type_code", "Document Type Code", "text", { req: true, placeholder: "e.g. DOC-DL, DOC-AAD", sample: "DOC-DL" }),
        f("doc_type_name", "Document Type Name", "text", { req: true, placeholder: "e.g. Driving Licence / Aadhaar", sample: "Driving Licence" }),
        f("mandatory", "Mandatory", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("expiry_applicable", "Expiry Applicable", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("description", "Description", "textarea", { wide: true, sample: "KYC & statutory driver documents" })
      ]
    },
    {
      slug: "driver_status", code: "DRS-01", group: "07", title: "Driver Status Master",
      idLabel: "Status ID", codeField: "status_code", nameField: "status_name",
      fields: [
        f("status_code", "Status Code", "text", { req: true, placeholder: "e.g. AVAIL, TRIP, LEAVE", sample: "AVAIL" }),
        f("status_name", "Status Name", "text", { req: true, placeholder: "e.g. Available", sample: "Available" }),
        f("description", "Description", "textarea", { wide: true, sample: "Available, On Duty, On Leave, Suspended, Inactive" })
      ]
    },
    {
      slug: "medical_fitness_type", code: "MFT-01", group: "07", title: "Medical Fitness Type Master",
      idLabel: "Medical Fitness ID", codeField: "fitness_type_code", nameField: "fitness_type_name",
      fields: [
        f("fitness_type_code", "Fitness Type Code", "text", { req: true, placeholder: "e.g. MED-GEN, MED-EYE", sample: "MED-GEN" }),
        f("fitness_type_name", "Fitness Type Name", "text", { req: true, placeholder: "e.g. General Medical & Vision Test", sample: "General Medical & Vision Test" }),
        f("applicable_category", "Applicable Category", "select", { options: ["Driver", "Helper", "Both"], def: "Driver", sample: "Driver" }),
        f("validity_months", "Validity Period (Months)", "number", { min: 1, def: "12", sample: "12" }),
        f("description", "Description", "textarea", { wide: true, sample: "Periodic driver medical fitness checkup" })
      ]
    },

    // ==================== 08 · TRANSPORT & TRIP ====================
    {
      slug: "route", code: "RTE-01", group: "08", title: "Route Master",
      idLabel: "Route ID", codeField: "route_code", nameField: "route_name",
      fields: [
        f("route_code", "Route Code", "text", { req: true, placeholder: "e.g. BOM-DEL", sample: "BOM-DEL" }),
        f("route_name", "Route Name", "text", { req: true, placeholder: "e.g. Mumbai to Delhi Express", sample: "Mumbai to Delhi Express" }),
        f("source_location", "Source Location", "combo", { req: true, lookup: "location", sample: "Mumbai Hub" }),
        f("destination_location", "Destination Location", "combo", { req: true, lookup: "location", sample: "Delhi Hub" }),
        f("distance_km", "Distance (KM)", "number", { req: true, min: 0, sample: "1420" }),
        f("standard_transit_hrs", "Standard Transit Time (Hrs)", "number", { min: 0, sample: "48" }),
        f("route_category", "Route Category", "combo", { lookup: "route_category", options: ["National", "Interstate", "Local", "Project"], sample: "National" }),
        f("via_locations", "Via Checkpoints", "multicombo", { lookup: "city", wide: true, sample: "Surat" }),
        f("description", "Description", "textarea", { wide: true, sample: "NH-48 primary north-west corridor" })
      ]
    },
    {
      slug: "route_category", code: "RTC-01", group: "08", title: "Route Category Master",
      idLabel: "Route Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. LOC, INT, NAT", sample: "NAT" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. National Highway Route", sample: "National Route" }),
        f("business_unit", "Business Unit (Optional)", "combo", { lookup: "business_unit", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "Local, Interstate, National, Project route" })
      ]
    },
    {
      slug: "location", code: "LOC-01", group: "08", title: "Location Master",
      idLabel: "Location ID", codeField: "location_code", nameField: "location_name",
      fields: [
        f("location_code", "Location Code", "text", { req: true, placeholder: "e.g. LOC-VASHI", sample: "LOC-VASHI" }),
        f("location_name", "Location Name", "text", { req: true, placeholder: "e.g. Vashi Logistics Hub", sample: "Vashi Logistics Hub" }),
        f("location_type", "Location Type", "combo", { options: ["Warehouse", "Project Site", "Factory", "Office", "Check Post", "Yard", "Port"], sample: "Warehouse" }),
        f("country", "Country", "combo", { lookup: "country", options: ["India", "Nepal", "Bhutan"], def: "India", sample: "India" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("district", "District", "combo", { lookup: "district", sample: "Thane" }),
        f("city", "City", "combo", { lookup: "city", sample: "Navi Mumbai" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "400703" }),
        f("address", "Address", "textarea", { wide: true, sample: "Plot 12, Sector 18, Vashi" })
      ]
    },
    {
      slug: "pin_code", code: "PIN-01", group: "08", title: "PIN Code Master",
      idLabel: "PIN Code ID", codeField: "pin_code", nameField: "area_name",
      fields: [
        f("pin_code", "PIN Code", "text", { req: true, placeholder: "Enter 6-digit PIN to auto-fetch live", sample: "734001" }),
        f("area_name", "Area / Locality", "combo", { req: true, placeholder: "Auto-filled post office / locality", sample: "Siliguri" }),
        f("city_name", "City / Block", "text", { req: true, placeholder: "Auto-filled from PIN Code", sample: "Siliguri" }),
        f("district_name", "District", "text", { req: true, placeholder: "Auto-filled from PIN Code", sample: "Darjeeling" }),
        f("state_name", "State / UT", "combo", { req: true, options: INDIAN_STATES, placeholder: "Auto-filled from PIN Code", sample: "West Bengal" }),
        f("state_code", "State Code", "text", { placeholder: "Auto (e.g. WB, MH, DL)", sample: "WB" }),
        f("gst_state_code", "GST State Code", "text", { placeholder: "Auto 2-digit GST code (e.g. 19)", sample: "19" }),
        f("country_name", "Country", "text", { req: true, def: "India", placeholder: "Auto-filled (India)", sample: "India" }),
        f("country_iso", "Country ISO", "text", { def: "IN", placeholder: "Auto (IN)", sample: "IN" }),
        f("currency_code", "Currency", "text", { def: "INR", placeholder: "Auto (INR)", sample: "INR" })
      ]
    },
    {
      slug: "trip_type", code: "TTY-01", group: "08", title: "Trip Type Master",
      idLabel: "Trip Type ID", codeField: "trip_type_code", nameField: "trip_type_name",
      fields: [
        f("trip_type_code", "Trip Type Code", "text", { req: true, placeholder: "e.g. OW, RT, MP", sample: "OW" }),
        f("trip_type_name", "Trip Type Name", "text", { req: true, placeholder: "e.g. One-Way, Round Trip, Multi-Point", sample: "One-Way" }),
        f("trip_category", "Trip Category", "combo", { lookup: "trip_category", placeholder: "Link with Trip Category Master", sample: "Commercial Freight" }),
        f("description", "Description", "textarea", { wide: true, sample: "Trip movement pattern classification" })
      ]
    },
    {
      slug: "trip_category", code: "TCT-01", group: "08", title: "Trip Category Master",
      idLabel: "Trip Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. COM, PRJ, INT", sample: "COM" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Commercial Freight", sample: "Commercial Freight" }),
        f("description", "Description", "textarea", { wide: true, sample: "Commercial, Project, Internal Transfer, Long Distance" })
      ]
    },
    {
      slug: "freight_type", code: "FRT-01", group: "08", title: "Freight Type Master",
      idLabel: "Freight Type ID", codeField: "freight_type_code", nameField: "freight_type_name",
      fields: [
        f("freight_type_code", "Freight Type Code", "text", { req: true, placeholder: "e.g. FTL, LTL, PTL", sample: "FTL" }),
        f("freight_type_name", "Freight Type Name", "text", { req: true, placeholder: "e.g. Full Truck Load (FTL)", sample: "Full Truck Load (FTL)" }),
        f("description", "Description", "textarea", { wide: true, sample: "FTL, LTL, Parcel, Container" })
      ]
    },
    {
      slug: "load_type", code: "LDT-01", group: "08", title: "Load Type Master",
      idLabel: "Load Type ID", codeField: "load_type_code", nameField: "load_type_name",
      fields: [
        f("load_type_code", "Load Type Code", "text", { req: true, placeholder: "e.g. FULL, PART, EMP, RET", sample: "FULL" }),
        f("load_type_name", "Load Type Name", "text", { req: true, placeholder: "e.g. Full Load", sample: "Full Load" }),
        f("description", "Description", "textarea", { wide: true, sample: "Full Load, Part Load, Empty Load, Return Load" })
      ]
    },
    {
      slug: "goods_material", code: "GDS-01", group: "08", title: "Goods / Material Master",
      idLabel: "Goods ID", codeField: "goods_code", nameField: "goods_name",
      fields: [
        f("goods_code", "Goods Code", "text", { req: true, placeholder: "e.g. MAT-CEMT, MAT-COAL", sample: "MAT-CEMT" }),
        f("goods_name", "Goods / Material Name", "text", { req: true, placeholder: "e.g. Cement, Coal, Steel, General Cargo", sample: "OPC Cement Bags" }),
        f("goods_category", "Goods Category", "combo", { options: ["Bulk", "Industrial", "FMCG", "Machinery", "Hazardous", "General Cargo"], sample: "Bulk" }),
        f("hsn_code", "HSN Code", "text", { placeholder: "e.g. 2523", sample: "2523" }),
        f("uom", "Unit of Measurement", "combo", { lookup: "uom", options: ["MT", "KG", "BAG", "PCS", "BOX", "KL"], sample: "MT" }),
        f("is_hazardous", "Hazardous Goods", "select", { options: YES_NO, def: "No", sample: "No" }),
        f("description", "Description", "textarea", { wide: true, sample: "Transportable commodity specification" })
      ]
    },
    {
      slug: "packaging_type", code: "PKG-01", group: "08", title: "Packaging Type Master",
      idLabel: "Packaging Type ID", codeField: "packaging_code", nameField: "packaging_name",
      fields: [
        f("packaging_code", "Packaging Code", "text", { req: true, placeholder: "e.g. BAG, BOX, PLT, LOOSE", sample: "BAG" }),
        f("packaging_name", "Packaging Name", "text", { req: true, placeholder: "e.g. Bag, Box, Drum, Pallet, Loose", sample: "Bag" }),
        f("description", "Description", "textarea", { wide: true, sample: "Cargo packaging unit type" })
      ]
    },
    {
      slug: "delivery_type", code: "DLV-01", group: "08", title: "Delivery Type Master",
      idLabel: "Delivery Type ID", codeField: "delivery_type_code", nameField: "delivery_type_name",
      fields: [
        f("delivery_type_code", "Delivery Type Code", "text", { req: true, placeholder: "e.g. DTD, DTT, TTD", sample: "DTD" }),
        f("delivery_type_name", "Delivery Type Name", "text", { req: true, placeholder: "e.g. Door to Door", sample: "Door to Door" }),
        f("description", "Description", "textarea", { wide: true, sample: "Door to Door, Door to Terminal, Terminal to Terminal" })
      ]
    },
    {
      slug: "delivery_terms", code: "DLM-01", group: "08", title: "Delivery Terms Master",
      idLabel: "Delivery Terms ID", codeField: "terms_code", nameField: "terms_name",
      fields: [
        f("terms_code", "Terms Code", "text", { req: true, placeholder: "e.g. FPD, TOPAY, TBB", sample: "TOPAY" }),
        f("terms_name", "Terms Name", "text", { req: true, placeholder: "e.g. Freight Paid, Freight To Pay, TBB", sample: "Freight To Pay" }),
        f("description", "Description", "textarea", { wide: true, sample: "Freight billing & delivery basis" })
      ]
    },
    {
      slug: "lr_type", code: "LRT-01", group: "08", title: "LR Type Master",
      idLabel: "LR Type ID", codeField: "lr_type_code", nameField: "lr_type_name",
      fields: [
        f("lr_type_code", "LR Type Code", "text", { req: true, placeholder: "e.g. CN, GR, DC", sample: "CN" }),
        f("lr_type_name", "LR Type Name", "text", { req: true, placeholder: "e.g. Consignment Note / LR", sample: "Consignment Note" }),
        f("description", "Description", "textarea", { wide: true, sample: "Consignment Note, Goods Receipt, Delivery Challan" })
      ]
    },
    {
      slug: "trip_status", code: "TRS-01", group: "08", title: "Trip Status Master",
      idLabel: "Status ID", codeField: "status_code", nameField: "status_name",
      fields: [
        f("status_code", "Status Code", "text", { req: true, placeholder: "e.g. PLN, DSP, TRN, POD", sample: "TRN" }),
        f("status_name", "Status Name", "text", { req: true, placeholder: "e.g. In Transit", sample: "In Transit" }),
        f("description", "Description", "textarea", { wide: true, sample: "Planned, Assigned, Started, In Transit, Reached, Completed" })
      ]
    },
    {
      slug: "delay_reason", code: "DLY-01", group: "08", title: "Delay Reason Master",
      idLabel: "Delay Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. TRF, BRK, WTH", sample: "TRF" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Traffic / Vehicle Breakdown / Weather", sample: "Traffic Congestion" }),
        f("description", "Description", "textarea", { wide: true, sample: "Reason logged for trip SLA delay" })
      ]
    },
    {
      slug: "cancellation_reason", code: "CNL-01", group: "08", title: "Cancellation Reason Master",
      idLabel: "Cancellation Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. CUST, VNA, RNR", sample: "CUST" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Customer Cancellation", sample: "Customer Cancellation" }),
        f("description", "Description", "textarea", { wide: true, sample: "Customer Cancelled, Vehicle Unavailable, Route Issue" })
      ]
    },
    {
      slug: "loading_type", code: "LDG-01", group: "08", title: "Loading Type Master",
      idLabel: "Loading Type ID", codeField: "loading_type_code", nameField: "loading_type_name",
      fields: [
        f("loading_type_code", "Loading Type Code", "text", { req: true, placeholder: "e.g. MAN, MECH, CRN, FLT", sample: "MAN" }),
        f("loading_type_name", "Loading Type Name", "text", { req: true, placeholder: "e.g. Manual / Mechanical / Crane / Forklift", sample: "Manual Loading" }),
        f("description", "Description", "textarea", { wide: true, sample: "Method of loading cargo onto vehicle" })
      ]
    },
    {
      slug: "unloading_type", code: "ULG-01", group: "08", title: "Unloading Type Master",
      idLabel: "Unloading Type ID", codeField: "unloading_type_code", nameField: "unloading_type_name",
      fields: [
        f("unloading_type_code", "Unloading Type Code", "text", { req: true, placeholder: "e.g. MAN, MECH, CRN, TIP", sample: "MAN" }),
        f("unloading_type_name", "Unloading Type Name", "text", { req: true, placeholder: "e.g. Manual / Mechanical / Crane / Tipper", sample: "Manual Unloading" }),
        f("description", "Description", "textarea", { wide: true, sample: "Method of unloading cargo at destination" })
      ]
    },

    // ==================== 09 · FUEL MANAGEMENT ====================
    {
      slug: "fuel_product", code: "FLP-01", group: "09", title: "Fuel Product Master",
      idLabel: "Fuel Product ID", codeField: "fuel_product_code", nameField: "fuel_product_name",
      fields: [
        f("fuel_product_code", "Fuel Product Code", "text", { req: true, placeholder: "e.g. HSD, MS, CNG, ADB", sample: "HSD" }),
        f("fuel_product_name", "Fuel Product Name", "text", { req: true, placeholder: "e.g. High Speed Diesel (HSD)", sample: "High Speed Diesel (HSD)" }),
        f("fuel_type", "Fuel Type", "combo", { lookup: "fuel_type", options: ["Diesel", "Petrol", "CNG", "Electric", "DEF/AdBlue"], sample: "Diesel" }),
        f("hsn_code", "HSN Code", "text", { placeholder: "e.g. 27101944", sample: "27101944" }),
        f("uom", "Unit of Measurement", "combo", { lookup: "uom", options: ["Litre", "KG", "kWh"], def: "Litre", sample: "Litre" }),
        f("description", "Description", "textarea", { wide: true, sample: "Commercial fleet fuel product specification" })
      ]
    },
    {
      slug: "fuel_station", code: "FLS-01", group: "09", title: "Fuel Station Master",
      idLabel: "Fuel Station ID", codeField: "station_code", nameField: "station_name",
      fields: [
        f("station_code", "Station Code", "text", { req: true, placeholder: "e.g. HP-NH48-01", sample: "HP-NH48-01" }),
        f("station_name", "Fuel Station Name", "text", { req: true, sample: "HP Highway Petroleum" }),
        f("fuel_provider", "Fuel Provider / Oil Company", "combo", { options: ["IOCL", "HPCL", "BPCL", "Reliance Jio-bp", "Shell", "Nayara Energy"], sample: "HPCL" }),
        f("vendor_name", "Linked Supplier", "combo", { lookup: "party_vendor", sample: "" }),
        f("contact_person", "Contact Person", "text", { sample: "Rakesh Patel" }),
        f("mobile_number", "Mobile Number", "text", { sample: "9876543210" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("city", "City", "combo", { lookup: "city", sample: "Surat" }),
        f("address", "Address", "textarea", { wide: true, sample: "NH-48 Bypass, Surat" })
      ]
    },
    {
      slug: "fuel_rate", code: "FLR-01", group: "09", title: "Fuel Rate Master",
      idLabel: "Fuel Rate ID", codeField: "rate_code", nameField: "fuel_product",
      fields: [
        f("rate_code", "Rate Code", "text", { req: true, placeholder: "e.g. FR-HSD-2604", sample: "FR-HSD-2604" }),
        f("fuel_product", "Fuel Product", "combo", { req: true, lookup: "fuel_product", sample: "High Speed Diesel (HSD)" }),
        f("fuel_station", "Fuel Station", "combo", { lookup: "fuel_station", sample: "HP Highway Petroleum" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("rate_per_unit", "Rate Per Litre / Unit (₹)", "number", { req: true, min: 0, step: "0.01", sample: "94.50" }),
        f("description", "Notes", "textarea", { wide: true, sample: "Effective retail/contract diesel rate" })
      ]
    },
    {
      slug: "fuel_card", code: "FLC-01", group: "09", title: "Fuel Card Master",
      idLabel: "Fuel Card ID", codeField: "card_number", nameField: "card_name",
      fields: [
        f("card_number", "Fuel Card Number", "text", { req: true, placeholder: "e.g. HP-9001-2345", sample: "HP-9001-2345" }),
        f("card_name", "Card Name / Label", "text", { req: true, sample: "MH12-TR-1001 Diesel Card" }),
        f("fuel_provider", "Fuel Provider", "combo", { options: ["IOCL XtraPower", "HPCL DriveTrack", "BPCL SmartFleet", "Jio-bp"], sample: "HPCL DriveTrack" }),
        f("vehicle_reg", "Linked Vehicle No.", "text", { placeholder: "e.g. MH12TR1001", sample: "MH12TR1001" }),
        f("driver_name", "Linked Driver", "combo", { lookup: "driver", sample: "" }),
        f("issue_date", "Issue Date", "date", { sample: "2026-01-01" }),
        f("expiry_date", "Expiry Date", "date", { sample: "2029-12-31" }),
        f("card_limit", "Card Limit (₹)", "number", { min: 0, step: "0.01", sample: "100000" }),
        f("card_status", "Card Status", "select", { options: ["Active", "Inactive", "Blocked", "Expired"], def: "Active", sample: "Active" })
      ]
    },
    {
      slug: "fuel_tank_capacity", code: "FLT-01", group: "09", title: "Fuel Tank Capacity Master",
      idLabel: "Tank Capacity ID", codeField: "tank_code", nameField: "tank_name",
      fields: [
        f("tank_code", "Tank Code", "text", { req: true, placeholder: "e.g. TNK-350L", sample: "TNK-350L" }),
        f("tank_name", "Tank Name", "text", { req: true, sample: "350L Primary Diesel Tank" }),
        f("fuel_type", "Fuel Type", "combo", { lookup: "fuel_type", options: ["Diesel", "CNG", "Petrol"], sample: "Diesel" }),
        f("vehicle_model", "Vehicle Model", "combo", { lookup: "vehicle_model", sample: "Prima 5530.S" }),
        f("tank_capacity_l", "Tank Capacity (Litres)", "number", { req: true, min: 1, sample: "350" }),
        f("reserve_capacity_l", "Reserve Capacity (Litres)", "number", { min: 0, sample: "35" }),
        f("description", "Description", "textarea", { wide: true, sample: "OEM fuel tank specification" })
      ]
    },
    {
      slug: "fuel_issue_type", code: "FLI-01", group: "09", title: "Fuel Issue Type Master",
      idLabel: "Issue Type ID", codeField: "issue_type_code", nameField: "issue_type_name",
      fields: [
        f("issue_type_code", "Issue Type Code", "text", { req: true, placeholder: "e.g. VEH, GEN, EQP", sample: "VEH" }),
        f("issue_type_name", "Issue Type Name", "text", { req: true, placeholder: "e.g. Vehicle Fuel Issue / Generator Fuel", sample: "Vehicle Fuel Issue" }),
        f("issue_purpose", "Issue Purpose", "select", { options: ["Trip", "Maintenance", "Project", "Generator", "Other"], sample: "Trip" }),
        f("description", "Description", "textarea", { wide: true, sample: "Reason/target for diesel issuance" })
      ]
    },
    {
      slug: "fuel_consumption_std", code: "FCS-01", group: "09", title: "Fuel Consumption Standard Master",
      idLabel: "Standard ID", codeField: "standard_code", nameField: "vehicle_model",
      fields: [
        f("standard_code", "Standard Code", "text", { req: true, placeholder: "e.g. STD-HCV-LOAD", sample: "STD-HCV-LOAD" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("vehicle_model", "Vehicle Model", "combo", { req: true, lookup: "vehicle_model", sample: "Prima 5530.S" }),
        f("fuel_type", "Fuel Type", "combo", { lookup: "fuel_type", options: ["Diesel", "CNG"], sample: "Diesel" }),
        f("standard_kmpl", "Standard Mileage (KM / Litre)", "number", { req: true, min: 0, step: "0.01", sample: "3.20" }),
        f("standard_lph", "Standard L/Hr (Equipment)", "number", { min: 0, step: "0.01", sample: "0" }),
        f("description", "Conditions / Load Basis", "textarea", { wide: true, sample: "Highway loaded run 28 MT GVW" })
      ]
    },
    {
      slug: "fuel_payment_mode", code: "FPM-01", group: "09", title: "Fuel Payment Mode Master",
      idLabel: "Payment Mode ID", codeField: "mode_code", nameField: "mode_name",
      fields: [
        f("mode_code", "Mode Code", "text", { req: true, placeholder: "e.g. FCARD, CASH, CREDIT, UPI", sample: "FCARD" }),
        f("mode_name", "Mode Name", "text", { req: true, placeholder: "e.g. Fuel Card / Credit / UPI / Cash", sample: "Fuel Card" }),
        f("description", "Description", "textarea", { wide: true, sample: "Cash, UPI, Credit Card, Fleet Fuel Card, Bank Transfer" })
      ]
    },

    // ==================== 10 · MAINTENANCE & REPAIR ====================
    {
      slug: "maint_category", code: "MNC-01", group: "10", title: "Maintenance Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. ENG, BRK, ELCT, TYRE", sample: "ENG" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Engine, Electrical, Mechanical, Tyre", sample: "Engine & Powertrain" }),
        f("description", "Description", "textarea", { wide: true, sample: "Primary vehicle maintenance system category" })
      ]
    },
    {
      slug: "maint_type", code: "MNT-01", group: "10", title: "Maintenance Type Master",
      idLabel: "Type ID", codeField: "type_code", nameField: "type_name",
      fields: [
        f("type_code", "Type Code", "text", { req: true, placeholder: "e.g. PREV, BRKD, CORR", sample: "PREV" }),
        f("type_name", "Type Name", "text", { req: true, placeholder: "e.g. Preventive, Breakdown, Corrective", sample: "Preventive Maintenance" }),
        f("maint_category", "Maintenance Category", "combo", { lookup: "maint_category", placeholder: "Link with Maintenance Category Master", sample: "Engine & Powertrain" }),
        f("description", "Description", "textarea", { wide: true, sample: "Maintenance job execution nature" })
      ]
    },
    {
      slug: "maint_item", code: "MNI-01", group: "10", title: "Maintenance Item Master",
      idLabel: "Item ID", codeField: "item_code", nameField: "item_name",
      fields: [
        f("item_code", "Item Code", "text", { req: true, placeholder: "e.g. MI-OILFLT, MI-BRKPAD", sample: "MI-OILFLT" }),
        f("item_name", "Maintenance Item Name", "text", { req: true, placeholder: "e.g. Engine Oil, Oil Filter, Brake Pad", sample: "Engine Oil Filter" }),
        f("maint_category", "Maintenance Category", "combo", { lookup: "maint_category", sample: "Engine & Powertrain" }),
        f("uom", "Unit of Measurement", "combo", { lookup: "uom", options: ["PCS", "LITRE", "SET", "KG"], sample: "PCS" }),
        f("description", "Description", "textarea", { wide: true, sample: "Consumable or replacement maintenance item" })
      ]
    },
    {
      slug: "maint_checklist", code: "MNK-01", group: "10", title: "Maintenance Checklist Master",
      idLabel: "Checklist ID", codeField: "checklist_code", nameField: "checklist_name",
      fields: [
        f("checklist_code", "Checklist Code", "text", { req: true, placeholder: "e.g. CHK-PRETRIP, CHK-ENG", sample: "CHK-PRETRIP" }),
        f("checklist_name", "Checklist Name", "text", { req: true, placeholder: "e.g. Daily Pre-Trip Inspection", sample: "Daily Pre-Trip Inspection" }),
        f("maint_category", "Maintenance Category", "combo", { lookup: "maint_category", sample: "Engine & Powertrain" }),
        f("check_points", "Inspection Points", "multicombo", { options: ["Oil Level", "Coolant", "Brake Pressure", "Tyre Tread", "Lights & Indicators", "Battery Terminals", "Air Filter"], wide: true, sample: "Oil Level" }),
        f("description", "Description", "textarea", { wide: true, sample: "Workshop / pre-trip inspection checklist" })
      ]
    },
    {
      slug: "preventive_maint", code: "PVM-01", group: "10", title: "Preventive Maintenance Master",
      idLabel: "PM ID", codeField: "pm_code", nameField: "pm_name",
      fields: [
        f("pm_code", "PM Code", "text", { req: true, placeholder: "e.g. PM-20K-OIL", sample: "PM-20K-OIL" }),
        f("pm_name", "Maintenance Name", "text", { req: true, placeholder: "e.g. 20,000 KM Engine Service", sample: "20,000 KM Engine Service" }),
        f("vehicle_category", "Vehicle Category", "combo", { lookup: "vehicle_category", sample: "Heavy Commercial Vehicle" }),
        f("service_interval", "Service Interval", "combo", { lookup: "service_interval", options: ["10,000 KM", "20,000 KM", "40,000 KM", "Monthly", "Quarterly"], sample: "20,000 KM" }),
        f("checklist", "Linked Checklist", "combo", { lookup: "maint_checklist", sample: "Daily Pre-Trip Inspection" }),
        f("description", "Description", "textarea", { wide: true, sample: "Scheduled preventive service scope" })
      ]
    },
    {
      slug: "breakdown_type", code: "BDT-01", group: "10", title: "Breakdown Type Master",
      idLabel: "Breakdown Type ID", codeField: "breakdown_type_code", nameField: "breakdown_type_name",
      fields: [
        f("breakdown_type_code", "Breakdown Type Code", "text", { req: true, placeholder: "e.g. ENG, TYRE, ELCT, BRK", sample: "ENG" }),
        f("breakdown_type_name", "Breakdown Type Name", "text", { req: true, placeholder: "e.g. Engine Failure, Tyre Failure, Electrical Failure", sample: "Engine Failure" }),
        f("description", "Description", "textarea", { wide: true, sample: "On-road or yard breakdown classification" })
      ]
    },
    {
      slug: "breakdown_reason", code: "BDR-01", group: "10", title: "Breakdown Reason Master",
      idLabel: "Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. OVHT, OILK, BAT", sample: "OVHT" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Overheating, Oil Leakage, Battery Failure", sample: "Overheating" }),
        f("breakdown_type", "Breakdown Type", "combo", { lookup: "breakdown_type", sample: "Engine Failure" }),
        f("description", "Description", "textarea", { wide: true, sample: "Root cause of fleet breakdown" })
      ]
    },
    {
      slug: "repair_type", code: "RTP-01", group: "10", title: "Repair Type Master",
      idLabel: "Repair Type ID", codeField: "repair_type_code", nameField: "repair_type_name",
      fields: [
        f("repair_type_code", "Repair Type Code", "text", { req: true, placeholder: "e.g. MIN, MAJ, EMR, RPL", sample: "MAJ" }),
        f("repair_type_name", "Repair Type Name", "text", { req: true, placeholder: "e.g. Minor Repair, Major Repair, Replacement", sample: "Major Repair" }),
        f("description", "Description", "textarea", { wide: true, sample: "Job card repair work category" })
      ]
    },
    {
      slug: "service_interval", code: "SVI-01", group: "10", title: "Service Interval Master",
      idLabel: "Interval ID", codeField: "interval_code", nameField: "interval_name",
      fields: [
        f("interval_code", "Interval Code", "text", { req: true, placeholder: "e.g. INT-10K, INT-90D", sample: "INT-10K" }),
        f("interval_name", "Interval Name", "text", { req: true, placeholder: "e.g. Every 10,000 KM", sample: "Every 10,000 KM" }),
        f("interval_type", "Interval Type", "select", { options: ["KM", "Days", "Hours", "Months"], sample: "KM" }),
        f("interval_value", "Interval Value", "number", { req: true, min: 1, sample: "10000" }),
        f("description", "Description", "textarea", { wide: true, sample: "Preventive service trigger threshold" })
      ]
    },
    {
      slug: "workshop_category", code: "WSC-01", group: "10", title: "Workshop Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. MECH, ELEC, TYRE, AUTH", sample: "AUTH" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Authorized Service Centre", sample: "Authorized Service Centre" }),
        f("description", "Description", "textarea", { wide: true, sample: "Mechanical, Electrical, Tyre Shop, Body Repair, OEM" })
      ]
    },
    {
      slug: "labour_type", code: "LBT-01", group: "10", title: "Labour Type Master",
      idLabel: "Labour Type ID", codeField: "labour_type_code", nameField: "labour_type_name",
      fields: [
        f("labour_type_code", "Labour Type Code", "text", { req: true, placeholder: "e.g. MECH, ELEC, WLD, HLP", sample: "MECH" }),
        f("labour_type_name", "Labour Type Name", "text", { req: true, placeholder: "e.g. Mechanic / Electrician / Welder", sample: "Mechanic" }),
        f("description", "Description", "textarea", { wide: true, sample: "Workshop technician / labour category" })
      ]
    },
    {
      slug: "maint_priority", code: "MNP-01", group: "10", title: "Maintenance Priority Master",
      idLabel: "Priority ID", codeField: "priority_code", nameField: "priority_name",
      fields: [
        f("priority_code", "Priority Code", "text", { req: true, placeholder: "e.g. LOW, MED, HIGH, CRIT", sample: "HIGH" }),
        f("priority_name", "Priority Name", "text", { req: true, placeholder: "e.g. Low, Medium, High, Critical", sample: "High" }),
        f("description", "Description", "textarea", { wide: true, sample: "Job card urgency level" })
      ]
    },
    {
      slug: "maint_status", code: "MNS-01", group: "10", title: "Maintenance Status Master",
      idLabel: "Status ID", codeField: "status_code", nameField: "status_name",
      fields: [
        f("status_code", "Status Code", "text", { req: true, placeholder: "e.g. REQ, APR, WIP, DONE", sample: "WIP" }),
        f("status_name", "Status Name", "text", { req: true, placeholder: "e.g. Requested, Approved, In Progress, Completed", sample: "In Progress" }),
        f("description", "Description", "textarea", { wide: true, sample: "Lifecycle state of maintenance work order" })
      ]
    },
    {
      slug: "maint_expense_mapping", code: "MEM-01", group: "10", title: "Maintenance Expense Ledger Mapping Master",
      idLabel: "Mapping ID", codeField: "mapping_code", nameField: "maint_category",
      fields: [
        f("mapping_code", "Mapping Code", "text", { req: true, placeholder: "e.g. MEM-ENG-LBR", sample: "MEM-ENG-LBR" }),
        f("maint_category", "Maintenance Category", "combo", { req: true, lookup: "maint_category", sample: "Engine & Powertrain" }),
        f("maint_type", "Maintenance Type", "combo", { lookup: "maint_type", sample: "Preventive Maintenance" }),
        f("gl_account", "Expense Ledger (GL)", "combo", { req: true, lookup: "gl_account", sample: "Vehicle Repairs & Maintenance" }),
        f("cost_type", "Cost Type", "select", { options: ["Labour", "Spare Parts", "Fuel", "Consumables", "Other"], sample: "Spare Parts" }),
        f("description", "Description", "textarea", { wide: true, sample: "Accounting GL mapping for maintenance cost" })
      ]
    },

    // ==================== 11 · TYRE MANAGEMENT ====================
    {
      slug: "tyre_brand", code: "TYB-01", group: "11", title: "Tyre Brand Master",
      idLabel: "Tyre Brand ID", codeField: "brand_code", nameField: "brand_name",
      fields: [
        f("brand_code", "Brand Code", "text", { req: true, placeholder: "e.g. MRF, APL, BRG, JK", sample: "MRF" }),
        f("brand_name", "Brand Name", "combo", { req: true, options: ["MRF", "CEAT", "Apollo", "Bridgestone", "JK Tyre", "Michelin", "Goodyear", "Yokohama"], sample: "MRF" }),
        f("country_origin", "Country of Origin", "combo", { lookup: "country", options: ["India", "Japan", "France", "Germany", "USA"], sample: "India" }),
        f("description", "Description", "textarea", { wide: true, sample: "Approved commercial tyre manufacturer brand" })
      ]
    },
    {
      slug: "tyre_model", code: "TYM-01", group: "11", title: "Tyre Model Master",
      idLabel: "Tyre Model ID", codeField: "model_code", nameField: "model_name",
      fields: [
        f("model_code", "Model Code", "text", { req: true, placeholder: "e.g. MRF-S3C8", sample: "MRF-S3C8" }),
        f("model_name", "Model Name", "text", { req: true, sample: "Super Lug S3C8" }),
        f("tyre_brand", "Tyre Brand", "combo", { req: true, lookup: "tyre_brand", sample: "MRF" }),
        f("tyre_size", "Tyre Size", "combo", { lookup: "tyre_size", sample: "295/80 R22.5" }),
        f("tyre_pattern", "Tyre Pattern", "combo", { lookup: "tyre_pattern", sample: "Lug" }),
        f("tyre_type", "Tyre Type", "combo", { lookup: "tyre_type", options: ["Radial", "Bias", "Tubeless", "Tube Type"], sample: "Radial" })
      ]
    },
    {
      slug: "tyre_size", code: "TYS-01", group: "11", title: "Tyre Size Master",
      idLabel: "Tyre Size ID", codeField: "size_code", nameField: "tyre_size",
      fields: [
        f("size_code", "Size Code", "text", { req: true, placeholder: "e.g. 295-80R225", sample: "295-80R225" }),
        f("tyre_size", "Tyre Size", "text", { req: true, placeholder: "e.g. 295/80 R22.5, 10.00 R20", sample: "295/80 R22.5" }),
        f("width", "Width", "text", { sample: "295" }),
        f("aspect_ratio", "Aspect Ratio", "text", { sample: "80" }),
        f("rim_diameter", "Rim Diameter", "text", { sample: "22.5" }),
        f("ply_rating", "Ply Rating", "text", { sample: "16PR" }),
        f("load_index", "Load Index", "text", { sample: "152/148" }),
        f("speed_rating", "Speed Rating", "text", { sample: "M" })
      ]
    },
    {
      slug: "tyre_pattern", code: "TYP-01", group: "11", title: "Tyre Pattern Master",
      idLabel: "Pattern ID", codeField: "pattern_code", nameField: "pattern_name",
      fields: [
        f("pattern_code", "Pattern Code", "text", { req: true, placeholder: "e.g. RIB, LUG, BLK, MIX", sample: "LUG" }),
        f("pattern_name", "Pattern Name", "text", { req: true, placeholder: "e.g. Rib, Lug, Block, Mixed", sample: "Lug" }),
        f("application_type", "Application Type", "select", { options: ["Highway", "Off-Road", "Mixed", "Regional"], sample: "Highway" }),
        f("description", "Description", "textarea", { wide: true, sample: "Tread pattern design & terrain suitability" })
      ]
    },
    {
      slug: "tyre_type", code: "TYT-01", group: "11", title: "Tyre Type Master",
      idLabel: "Tyre Type ID", codeField: "type_code", nameField: "type_name",
      fields: [
        f("type_code", "Type Code", "text", { req: true, placeholder: "e.g. RAD, BIAS, TL, TT", sample: "RAD" }),
        f("type_name", "Type Name", "text", { req: true, placeholder: "e.g. Radial, Bias, Tubeless, Tube Type", sample: "Radial" }),
        f("description", "Description", "textarea", { wide: true, sample: "Tyre construction type" })
      ]
    },
    {
      slug: "tyre_position", code: "TYO-01", group: "11", title: "Tyre Position Master",
      idLabel: "Position ID", codeField: "position_code", nameField: "position_name",
      fields: [
        f("position_code", "Position Code", "text", { req: true, placeholder: "e.g. FL, FR, RLO, RLI, STP", sample: "FL" }),
        f("position_name", "Position Name", "text", { req: true, placeholder: "e.g. Front Left, Rear Left Outer, Spare", sample: "Front Left" }),
        f("axle_position", "Axle Position", "select", { options: ["Front", "Drive", "Rear", "Trailer", "Spare"], sample: "Front" }),
        f("side_position", "Side Position", "select", { options: ["Left", "Right", "Centre", "N/A"], sample: "Left" }),
        f("description", "Description", "textarea", { wide: true, sample: "Wheel mounting position on chassis" })
      ]
    },
    {
      slug: "tyre_category", code: "TYC-01", group: "11", title: "Tyre Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. STR, DRV, TRL, ALL", sample: "STR" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Steering, Drive, Trailer, All-Position", sample: "Steering" }),
        f("tyre_type", "Tyre Type", "combo", { lookup: "tyre_type", placeholder: "Link with Tyre Type Master", sample: "Radial" }),
        f("description", "Description", "textarea", { wide: true, sample: "Axle-purpose tyre category" })
      ]
    },
    {
      slug: "retreading_type", code: "RTT-01", group: "11", title: "Retreading Type Master",
      idLabel: "Retreading Type ID", codeField: "retreading_code", nameField: "retreading_name",
      fields: [
        f("retreading_code", "Retreading Code", "text", { req: true, placeholder: "e.g. PREC, MOLD, COLD", sample: "COLD" }),
        f("retreading_name", "Retreading Name", "text", { req: true, placeholder: "e.g. Precure, Mold Cure, Cold Retreading", sample: "Cold Retreading" }),
        f("description", "Description", "textarea", { wide: true, sample: "Tyre retreading / remoulding process type" })
      ]
    },
    {
      slug: "tyre_replace_reason", code: "TRR-01", group: "11", title: "Tyre Replacement Reason Master",
      idLabel: "Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. WEAR, PUNC, SIDE, BURST", sample: "WEAR" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Tread Wear, Puncture, Sidewall Damage, Burst", sample: "Tread Wear" }),
        f("description", "Description", "textarea", { wide: true, sample: "Reason recorded when dismounting a tyre" })
      ]
    },
    {
      slug: "tyre_status", code: "TYS-02", group: "11", title: "Tyre Status Master",
      idLabel: "Status ID", codeField: "status_code", nameField: "status_name",
      fields: [
        f("status_code", "Status Code", "text", { req: true, placeholder: "e.g. NEW, USE, REP, RTD, SCR", sample: "NEW" }),
        f("status_name", "Status Name", "text", { req: true, placeholder: "e.g. New, In Use, Under Repair, Retreaded, Disposed", sample: "New" }),
        f("description", "Description", "textarea", { wide: true, sample: "Lifecycle state of individual tyre serial" })
      ]
    },
    {
      slug: "tyre_disposal_reason", code: "TDR-01", group: "11", title: "Tyre Disposal Reason Master",
      idLabel: "Disposal Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. BNR, EXW, SDW, SCR", sample: "BNR" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Beyond Repair, Excessive Wear, Scrap", sample: "Beyond Repair" }),
        f("description", "Description", "textarea", { wide: true, sample: "Justification for tyre condemnation/scrap" })
      ]
    },

    // ==================== 12 · INVENTORY & STORES ====================
    {
      slug: "item", code: "ITM-01", group: "12", title: "Item Master",
      idLabel: "Item ID", codeField: "item_code", nameField: "item_name",
      fields: [
        f("item_code", "Item Code", "text", { req: true, placeholder: "e.g. ITM-BRK-01", sample: "ITM-BRK-01" }),
        f("item_name", "Item Name", "text", { req: true, sample: "Heavy Truck Brake Pad Set" }),
        f("item_group", "Item Group", "combo", { lookup: "item_group", sample: "Spare Parts" }),
        f("item_category", "Item Category", "combo", { lookup: "item_category", sample: "Mechanical" }),
        f("item_subcategory", "Item Subcategory", "combo", { lookup: "item_subcategory", sample: "Brake Parts" }),
        f("brand", "Brand", "combo", { lookup: "brand", sample: "Bosch" }),
        f("manufacturer", "Manufacturer", "combo", { lookup: "manufacturer", sample: "Bosch India Ltd" }),
        f("hsn_sac_code", "HSN / SAC Code", "text", { placeholder: "e.g. 87083000", sample: "87083000" }),
        f("uom", "Unit of Measurement", "combo", { req: true, lookup: "uom", options: ["PCS", "SET", "KG", "LITRE", "BOX", "MTR"], sample: "SET" }),
        f("gst_rate", "GST Rate (%)", "number", { min: 0, max: 28, step: "0.01", def: "28", sample: "28" }),
        f("purchase_item", "Purchase Item", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("sales_item", "Sales Item", "select", { options: YES_NO, def: "No", sample: "No" }),
        f("inventory_item", "Inventory Item", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("min_stock", "Minimum Stock Level", "number", { min: 0, sample: "2" }),
        f("max_stock", "Maximum Stock Level", "number", { min: 0, sample: "20" }),
        f("reorder_level", "Reorder Level", "number", { min: 0, sample: "5" }),
        f("valuation_method", "Stock Valuation Method", "combo", { lookup: "stock_valuation", options: ["FIFO", "Weighted Average", "LIFO"], sample: "Weighted Average" }),
        f("description", "Item Description", "textarea", { wide: true, sample: "OEM front axle brake lining kit" })
      ]
    },
    {
      slug: "item_group", code: "ITG-01", group: "12", title: "Item Group Master",
      idLabel: "Item Group ID", codeField: "group_code", nameField: "group_name",
      fields: [
        f("group_code", "Group Code", "text", { req: true, placeholder: "e.g. SPARE, CONS, RAW", sample: "SPARE" }),
        f("group_name", "Group Name", "text", { req: true, placeholder: "e.g. Raw Material, Spare Parts, Consumables", sample: "Spare Parts" }),
        f("description", "Description", "textarea", { wide: true, sample: "Top-level inventory grouping" })
      ]
    },
    {
      slug: "item_category", code: "ITC-01", group: "12", title: "Item Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. MECH, ELEC, LUB", sample: "MECH" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Electrical, Mechanical, Lubricants", sample: "Mechanical" }),
        f("item_group", "Item Group", "combo", { lookup: "item_group", sample: "Spare Parts" }),
        f("description", "Description", "textarea", { wide: true, sample: "Inventory category under item group" })
      ]
    },
    {
      slug: "item_subcategory", code: "ITS-01", group: "12", title: "Item Subcategory Master",
      idLabel: "Subcategory ID", codeField: "subcategory_code", nameField: "subcategory_name",
      fields: [
        f("subcategory_code", "Subcategory Code", "text", { req: true, placeholder: "e.g. ENG, FLT, BRG, CBL", sample: "FLT" }),
        f("subcategory_name", "Subcategory Name", "text", { req: true, placeholder: "e.g. Filters, Bearings, Cables", sample: "Filters" }),
        f("item_category", "Item Category", "combo", { lookup: "item_category", sample: "Mechanical" }),
        f("description", "Description", "textarea", { wide: true, sample: "Detailed inventory subcategory" })
      ]
    },
    {
      slug: "brand", code: "BRD-01", group: "12", title: "Brand Master",
      idLabel: "Brand ID", codeField: "brand_code", nameField: "brand_name",
      fields: [
        f("brand_code", "Brand Code", "text", { req: true, placeholder: "e.g. BSH, SKF, CST", sample: "BSH" }),
        f("brand_name", "Brand Name", "text", { req: true, sample: "Bosch" }),
        f("manufacturer", "Manufacturer", "combo", { lookup: "manufacturer", sample: "Bosch India Ltd" }),
        f("country_origin", "Country of Origin", "combo", { lookup: "country", options: ["India", "Germany", "Japan", "USA"], sample: "Germany" }),
        f("description", "Description", "textarea", { wide: true, sample: "Approved parts & consumables brand" })
      ]
    },
    {
      slug: "manufacturer", code: "MFG-01", group: "12", title: "Manufacturer Master",
      idLabel: "Manufacturer ID", codeField: "mfg_code", nameField: "mfg_name",
      fields: [
        f("mfg_code", "Manufacturer Code", "text", { req: true, placeholder: "e.g. MFG-BSH", sample: "MFG-BSH" }),
        f("mfg_name", "Manufacturer Name", "text", { req: true, sample: "Bosch India Ltd" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("city", "City", "combo", { lookup: "city", sample: "Bengaluru" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Karnataka" }),
        f("address", "Address", "textarea", { wide: true, sample: "Adugodi, Bengaluru" })
      ]
    },
    {
      slug: "warehouse", code: "WHS-01", group: "12", title: "Warehouse Master",
      idLabel: "Warehouse ID", codeField: "warehouse_code", nameField: "warehouse_name",
      fields: [
        f("warehouse_code", "Warehouse Code", "text", { req: true, placeholder: "e.g. WH-MUM-01", sample: "WH-MUM-01" }),
        f("warehouse_name", "Warehouse Name", "text", { req: true, sample: "Mumbai Central Hub Warehouse" }),
        f("warehouse_type", "Warehouse Type", "combo", { options: ["Main", "Project", "Regional", "Transit", "Bonded"], sample: "Main" }),
        f("contact_person", "Contact Person", "combo", { lookup: "employee", sample: "" }),
        f("mobile_number", "Mobile Number", "text", { sample: "9876543210" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("city", "City", "combo", { lookup: "city", sample: "Navi Mumbai" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "410218" }),
        f("address", "Address", "textarea", { wide: true, sample: "MIDC Kalamboli, Navi Mumbai" })
      ]
    },
    {
      slug: "store", code: "STR-01", group: "12", title: "Store Master",
      idLabel: "Store ID", codeField: "store_code", nameField: "store_name",
      fields: [
        f("store_code", "Store Code", "text", { req: true, placeholder: "e.g. STR-SPARE-01", sample: "STR-SPARE-01" }),
        f("store_name", "Store Name", "text", { req: true, sample: "Workshop Spare Parts Store" }),
        f("store_type", "Store Type", "combo", { options: ["Main Store", "Spare Parts Store", "Consumables Store", "Site Store", "Scrap Yard"], sample: "Spare Parts Store" }),
        f("warehouse", "Linked Warehouse", "combo", { lookup: "warehouse", sample: "Mumbai Central Hub Warehouse" }),
        f("incharge", "Store Incharge", "combo", { lookup: "employee", sample: "" }),
        f("location", "Store Location", "combo", { lookup: "location", sample: "Workshop Bay A" })
      ]
    },
    {
      slug: "rack_bin", code: "RKB-01", group: "12", title: "Rack / Bin Master",
      idLabel: "Rack / Bin ID", codeField: "rack_bin_code", nameField: "rack_bin_name",
      fields: [
        f("rack_bin_code", "Rack / Bin Code", "text", { req: true, placeholder: "e.g. A-01-B2", sample: "A-01-B2" }),
        f("rack_bin_name", "Rack / Bin Name", "text", { req: true, sample: "Rack A1 · Bin 2" }),
        f("warehouse", "Warehouse", "combo", { lookup: "warehouse", sample: "Mumbai Central Hub Warehouse" }),
        f("store", "Store", "combo", { lookup: "store", sample: "Workshop Spare Parts Store" }),
        f("rack_number", "Rack Number", "text", { sample: "A-01" }),
        f("bin_number", "Bin Number", "text", { sample: "B2" }),
        f("description", "Storage Notes", "textarea", { wide: true, sample: "Fast-moving oil & air filters" })
      ]
    },
    {
      slug: "uom", code: "UOM-01", group: "12", title: "Unit of Measurement (UOM) Master",
      idLabel: "UOM ID", codeField: "uom_code", nameField: "uom_name",
      fields: [
        f("uom_code", "UOM Code", "text", { req: true, placeholder: "e.g. KG, LTR, PCS, MT, BOX", sample: "PCS" }),
        f("uom_name", "UOM Name", "text", { req: true, placeholder: "e.g. Kilogram, Litre, Piece, Box", sample: "Pieces" }),
        f("uom_category", "UOM Category", "select", { options: ["Weight", "Volume", "Length", "Quantity", "Area", "Time"], sample: "Quantity" }),
        f("decimal_precision", "Decimal Precision", "number", { min: 0, max: 4, def: "0", sample: "0" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard unit for inventory & freight" })
      ]
    },
    {
      slug: "item_conversion", code: "ICV-01", group: "12", title: "Item Conversion Master",
      idLabel: "Conversion ID", codeField: "conversion_code", nameField: "item_name",
      fields: [
        f("conversion_code", "Conversion Code", "text", { req: true, placeholder: "e.g. CONV-BOX-PCS", sample: "CONV-BOX-PCS" }),
        f("item_name", "Item", "combo", { req: true, lookup: "item", sample: "Heavy Truck Brake Pad Set" }),
        f("from_uom", "From UOM", "combo", { req: true, lookup: "uom", options: ["BOX", "MT", "DRUM", "BAG"], sample: "BOX" }),
        f("to_uom", "To UOM", "combo", { req: true, lookup: "uom", options: ["PCS", "KG", "LITRE", "SET"], sample: "PCS" }),
        f("factor", "Conversion Factor", "number", { req: true, min: 0, step: "0.0001", sample: "10" }),
        f("description", "Description", "textarea", { wide: true, sample: "1 BOX = 10 PCS" })
      ]
    },
    {
      slug: "stock_valuation", code: "SVM-01", group: "12", title: "Stock Valuation Method Master",
      idLabel: "Valuation Method ID", codeField: "method_code", nameField: "method_name",
      fields: [
        f("method_code", "Method Code", "text", { req: true, placeholder: "e.g. FIFO, WAVG, SPEC", sample: "WAVG" }),
        f("method_name", "Method Name", "text", { req: true, placeholder: "e.g. FIFO, Weighted Average, Specific ID", sample: "Weighted Average" }),
        f("description", "Description", "textarea", { wide: true, sample: "Accounting inventory valuation policy" })
      ]
    },
    {
      slug: "reorder_level", code: "ROL-01", group: "12", title: "Reorder Level Master",
      idLabel: "Reorder Level ID", codeField: "reorder_code", nameField: "item_name",
      fields: [
        f("reorder_code", "Reorder Code", "text", { req: true, placeholder: "e.g. ROL-WH1-BRK", sample: "ROL-WH1-BRK" }),
        f("item_name", "Item", "combo", { req: true, lookup: "item", sample: "Heavy Truck Brake Pad Set" }),
        f("warehouse", "Warehouse", "combo", { lookup: "warehouse", sample: "Mumbai Central Hub Warehouse" }),
        f("min_qty", "Minimum Stock Level", "number", { req: true, min: 0, sample: "5" }),
        f("max_qty", "Maximum Stock Level", "number", { min: 0, sample: "25" }),
        f("reorder_qty", "Suggested Reorder Quantity", "number", { req: true, min: 0, sample: "15" }),
        f("description", "Notes", "textarea", { wide: true, sample: "Automated stock replenishment trigger" })
      ]
    },
    {
      slug: "stock_adj_reason", code: "SAR-01", group: "12", title: "Stock Adjustment Reason Master",
      idLabel: "Reason ID", codeField: "reason_code", nameField: "reason_name",
      fields: [
        f("reason_code", "Reason Code", "text", { req: true, placeholder: "e.g. SHRT, EXCS, DMG, EXP", sample: "SHRT" }),
        f("reason_name", "Reason Name", "text", { req: true, placeholder: "e.g. Physical Shortage, Excess, Damage, Expired", sample: "Physical Shortage" }),
        f("adjustment_type", "Adjustment Type", "select", { options: ["Increase", "Decrease", "Both"], sample: "Decrease" }),
        f("description", "Description", "textarea", { wide: true, sample: "Inventory audit adjustment reason" })
      ]
    },
    {
      slug: "stock_issue_type", code: "SIT-01", group: "12", title: "Stock Issue Type Master",
      idLabel: "Issue Type ID", codeField: "issue_type_code", nameField: "issue_type_name",
      fields: [
        f("issue_type_code", "Issue Type Code", "text", { req: true, placeholder: "e.g. VHC, PRJ, DEPT, INT", sample: "VHC" }),
        f("issue_type_name", "Issue Type Name", "text", { req: true, placeholder: "e.g. Vehicle Issue, Maintenance Issue, Internal", sample: "Vehicle Maintenance Issue" }),
        f("issue_purpose", "Issue Purpose", "text", { sample: "Consumption against job card" }),
        f("description", "Description", "textarea", { wide: true, sample: "Material issue voucher classification" })
      ]
    },

    // ==================== 13 · TOLL & EXPENSE ====================
    {
      slug: "toll_plaza", code: "TPL-01", group: "13", title: "Toll Plaza Master",
      idLabel: "Toll Plaza ID", codeField: "toll_plaza_code", nameField: "toll_plaza_name",
      fields: [
        f("toll_plaza_code", "Toll Plaza Code", "text", { req: true, placeholder: "e.g. TP-NH48-KHL", sample: "TP-NH48-KHL" }),
        f("toll_plaza_name", "Toll Plaza Name", "text", { req: true, sample: "Kherki Daula Toll Plaza" }),
        f("highway_name", "Highway Name", "text", { placeholder: "e.g. NH-48", sample: "NH-48" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Haryana" }),
        f("city", "City / Location", "combo", { lookup: "city", sample: "Gurugram" }),
        f("route", "Linked Route", "combo", { lookup: "route", sample: "Mumbai to Delhi Express" }),
        f("toll_operator", "Toll Operator", "text", { sample: "NHAI" }),
        f("toll_category", "Toll Category", "combo", { lookup: "toll_category", options: ["National Highway", "State Highway", "Expressway"], sample: "National Highway" })
      ]
    },
    {
      slug: "toll_category", code: "TLC-01", group: "13", title: "Toll Category Master",
      idLabel: "Toll Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. NH, SH, EXP", sample: "NH" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. National Highway / State Highway / Expressway", sample: "National Highway" }),
        f("description", "Description", "textarea", { wide: true, sample: "Highway toll authority classification" })
      ]
    },
    {
      slug: "fastag_bank", code: "FTB-01", group: "13", title: "FASTag Bank Master",
      idLabel: "Bank ID", codeField: "bank_code", nameField: "bank_name",
      fields: [
        f("bank_code", "Bank Code", "text", { req: true, placeholder: "e.g. HDFC-FT, ICICI-FT", sample: "ICICI-FT" }),
        f("bank_name", "Bank Name", "combo", { req: true, lookup: "bank_master", sample: "ICICI Bank" }),
        f("bank_type", "Bank Type", "select", { options: ["Public Sector", "Private Sector", "Payments Bank", "Other"], sample: "Private Sector" }),
        f("contact_number", "Support Number", "text", { sample: "18002100104" }),
        f("email_id", "Email ID", "text", { sample: "fastag@example.com" })
      ]
    },
    {
      slug: "fastag_account", code: "FTA-01", group: "13", title: "FASTag Account Master",
      idLabel: "FASTag Account ID", codeField: "fastag_tag_id", nameField: "vehicle_reg",
      fields: [
        f("fastag_tag_id", "FASTag ID / Tag ID", "text", { req: true, placeholder: "e.g. 34161FA820328...", sample: "34161FA820328001" }),
        f("vehicle_reg", "Linked Vehicle No.", "text", { req: true, placeholder: "e.g. MH12TR1001", sample: "MH12TR1001" }),
        f("fastag_bank", "FASTag Bank", "combo", { req: true, lookup: "fastag_bank", sample: "ICICI Bank" }),
        f("wallet_no", "Wallet / Account Number", "text", { sample: "FTW-8899001" }),
        f("issue_date", "Issue Date", "date", { sample: "2026-01-10" }),
        f("expiry_date", "Expiry Date", "date", { sample: "2031-01-09" }),
        f("security_deposit", "Security Deposit (₹)", "number", { min: 0, step: "0.01", sample: "200" }),
        f("min_balance", "Minimum Balance (₹)", "number", { min: 0, step: "0.01", sample: "500" }),
        f("tag_status", "Tag Status", "select", { options: ["Active", "Inactive", "Blocked", "Blacklisted"], def: "Active", sample: "Active" })
      ]
    },
    {
      slug: "expense_category", code: "EXC-01", group: "13", title: "Expense Category Master",
      idLabel: "Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. FUEL, TOLL, MAINT, SAL", sample: "TOLL" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Fuel, Toll, Maintenance, Salary, Travel", sample: "Toll & Highway" }),
        f("parent_category", "Parent Category", "combo", { lookup: "expense_category", sample: "" }),
        f("description", "Description", "textarea", { wide: true, sample: "High-level operating expense grouping" })
      ]
    },
    {
      slug: "expense_type", code: "EXT-01", group: "13", title: "Expense Type Master",
      idLabel: "Expense Type ID", codeField: "type_code", nameField: "type_name",
      fields: [
        f("type_code", "Type Code", "text", { req: true, placeholder: "e.g. DIR, IND, ADM, OPR", sample: "DIR" }),
        f("type_name", "Type Name", "text", { req: true, placeholder: "e.g. Direct Expense, Indirect Expense, Admin", sample: "Direct Trip Expense" }),
        f("expense_category", "Expense Category", "combo", { lookup: "expense_category", sample: "Toll & Highway" }),
        f("description", "Description", "textarea", { wide: true, sample: "P&L expense behavior classification" })
      ]
    },
    {
      slug: "expense_subcategory", code: "EXS-01", group: "13", title: "Expense Subcategory Master",
      idLabel: "Subcategory ID", codeField: "subcategory_code", nameField: "subcategory_name",
      fields: [
        f("subcategory_code", "Subcategory Code", "text", { req: true, placeholder: "e.g. DSL, TYRR, VINS", sample: "DSL" }),
        f("subcategory_name", "Subcategory Name", "text", { req: true, placeholder: "e.g. Diesel Expense, Tyre Repair, Vehicle Insurance", sample: "Diesel Expense" }),
        f("expense_type", "Expense Type", "combo", { lookup: "expense_type", sample: "Direct Trip Expense" }),
        f("description", "Description", "textarea", { wide: true, sample: "Granular expense sub-classification" })
      ]
    },
    {
      slug: "expense_approval_type", code: "EXA-01", group: "13", title: "Expense Approval Type Master",
      idLabel: "Approval Type ID", codeField: "approval_code", nameField: "approval_name",
      fields: [
        f("approval_code", "Approval Code", "text", { req: true, placeholder: "e.g. APR-MGR, APR-DEPT, APR-FIN", sample: "APR-MGR" }),
        f("approval_name", "Approval Type Name", "text", { req: true, placeholder: "e.g. Manager Approval, Department Head, Finance", sample: "Branch Manager Approval" }),
        f("approval_level", "Approval Level", "select", { options: ["1", "2", "3", "4", "5"], sample: "1" }),
        f("approval_required", "Approval Required", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("description", "Description", "textarea", { wide: true, sample: "Threshold/authority rule for expense vouchers" })
      ]
    },
    {
      slug: "expense_ledger_mapping", code: "ELM-01", group: "13", title: "Expense Ledger Mapping Master",
      idLabel: "Mapping ID", codeField: "mapping_code", nameField: "expense_category",
      fields: [
        f("mapping_code", "Mapping Code", "text", { req: true, placeholder: "e.g. ELM-TOLL-01", sample: "ELM-TOLL-01" }),
        f("expense_category", "Expense Category", "combo", { req: true, lookup: "expense_category", sample: "Toll & Highway" }),
        f("expense_type", "Expense Type", "combo", { lookup: "expense_type", sample: "Direct Trip Expense" }),
        f("expense_subcategory", "Expense Subcategory", "combo", { lookup: "expense_subcategory", sample: "Diesel Expense" }),
        f("gl_account", "Linked GL Ledger", "combo", { req: true, lookup: "gl_account", sample: "Toll & Border Expenses" }),
        f("description", "Notes", "textarea", { wide: true, sample: "Auto-posts expense vouchers to linked GL" })
      ]
    },
    {
      slug: "expense_allocation_type", code: "EAL-01", group: "13", title: "Expense Allocation Type Master",
      idLabel: "Allocation Type ID", codeField: "allocation_code", nameField: "allocation_name",
      fields: [
        f("allocation_code", "Allocation Code", "text", { req: true, placeholder: "e.g. VHC, TRIP, PRJ, DEPT", sample: "TRIP" }),
        f("allocation_name", "Allocation Type Name", "text", { req: true, placeholder: "e.g. Vehicle-wise, Trip-wise, Project-wise, Dept-wise", sample: "Trip-wise" }),
        f("allocation_basis", "Allocation Basis", "select", { options: ["Fixed Amount", "Percentage", "Quantity", "KM", "Equal"], sample: "Fixed Amount" }),
        f("description", "Description", "textarea", { wide: true, sample: "Cost allocation method across fleet/branches" })
      ]
    },

    // ==================== 14 · LOCATION & INFRASTRUCTURE ====================
    // 14-01 Warehouse Master reuses WHS-01 (slug: warehouse)
    {
      slug: "godown", code: "GDN-01", group: "14", title: "Godown Master",
      idLabel: "Godown ID", codeField: "godown_code", nameField: "godown_name",
      fields: [
        f("godown_code", "Godown Code", "text", { req: true, placeholder: "e.g. GDN-MUM-01", sample: "GDN-MUM-01" }),
        f("godown_name", "Godown Name", "text", { req: true, placeholder: "e.g. Kalamboli Finished Goods Godown", sample: "Kalamboli Godown A" }),
        f("warehouse", "Linked Warehouse", "combo", { req: true, lookup: "warehouse", sample: "Mumbai Central Hub Warehouse" }),
        f("godown_type", "Godown Type", "combo", { req: true, options: ["Finished Goods", "Spare Parts", "General", "Cold Storage", "Bonded"], sample: "General" }),
        f("incharge", "Godown In-charge", "combo", { lookup: "employee", sample: "" }),
        f("storage_capacity", "Storage Capacity", "text", { placeholder: "e.g. 5000 Sq.Ft. / 800 MT", sample: "5000 Sq.Ft." }),
        f("address", "Address", "textarea", { wide: true, sample: "Plot 22, Kalamboli Hub" })
      ]
    },
    {
      slug: "parking_location", code: "PRK-01", group: "14", title: "Parking Location Master",
      idLabel: "Parking Location ID", codeField: "parking_code", nameField: "parking_name",
      fields: [
        f("parking_code", "Parking Code", "text", { req: true, placeholder: "e.g. PRK-VASHI", sample: "PRK-VASHI" }),
        f("parking_name", "Parking Name", "text", { req: true, sample: "Vashi Fleet Parking Yard" }),
        f("parking_type", "Parking Type", "combo", { req: true, options: ["Own", "Rented", "Public", "Private"], sample: "Own" }),
        f("parking_capacity", "Parking Capacity (Vehicles)", "number", { min: 0, sample: "60" }),
        f("city", "City", "combo", { lookup: "city", sample: "Navi Mumbai" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "400703" }),
        f("contact_number", "Contact Number", "text", { sample: "9876543210" }),
        f("address", "Address", "textarea", { wide: true, sample: "Truck Terminal Road, Vashi" })
      ]
    },
    {
      slug: "loading_point", code: "LDP-01", group: "14", title: "Loading Point Master",
      idLabel: "Loading Point ID", codeField: "loading_point_code", nameField: "loading_point_name",
      fields: [
        f("loading_point_code", "Loading Point Code", "text", { req: true, placeholder: "e.g. LDP-01", sample: "LDP-01" }),
        f("loading_point_name", "Loading Point Name", "text", { req: true, sample: "Bay 1 Steel Loading Dock" }),
        f("location", "Linked Location", "combo", { lookup: "location", sample: "Vashi Logistics Hub" }),
        f("loading_type", "Loading Type", "combo", { req: true, options: ["Manual", "Mechanical", "Crane", "Forklift", "Conveyor"], sample: "Forklift" }),
        f("loading_capacity", "Maximum Loading Capacity", "text", { placeholder: "e.g. 40 MT / Shift", sample: "40 MT" }),
        f("contact_person", "Contact Person", "combo", { lookup: "employee", sample: "" }),
        f("contact_number", "Contact Number", "text", { sample: "9876543210" }),
        f("address", "Address", "textarea", { wide: true, sample: "Dock Area Gate 2" })
      ]
    },
    {
      slug: "unloading_point", code: "ULP-01", group: "14", title: "Unloading Point Master",
      idLabel: "Unloading Point ID", codeField: "unloading_point_code", nameField: "unloading_point_name",
      fields: [
        f("unloading_point_code", "Unloading Point Code", "text", { req: true, placeholder: "e.g. ULP-01", sample: "ULP-01" }),
        f("unloading_point_name", "Unloading Point Name", "text", { req: true, sample: "Plant North Unloading Bay" }),
        f("location", "Linked Location", "combo", { lookup: "location", sample: "Vashi Logistics Hub" }),
        f("unloading_type", "Unloading Type", "combo", { req: true, options: ["Manual", "Mechanical", "Crane", "Forklift", "Conveyor"], sample: "Crane" }),
        f("unloading_capacity", "Maximum Unloading Capacity", "text", { placeholder: "e.g. 35 MT / Shift", sample: "35 MT" }),
        f("contact_person", "Contact Person", "combo", { lookup: "employee", sample: "" }),
        f("contact_number", "Contact Number", "text", { sample: "9876543210" }),
        f("address", "Address", "textarea", { wide: true, sample: "Receiving Gate 4" })
      ]
    },
    {
      slug: "workshop_location", code: "WKL-01", group: "14", title: "Workshop Location Master",
      idLabel: "Workshop Location ID", codeField: "location_code", nameField: "workshop_name",
      fields: [
        f("location_code", "Location Code", "text", { req: true, placeholder: "e.g. WKL-01", sample: "WKL-01" }),
        f("workshop_name", "Linked Workshop", "combo", { req: true, lookup: "workshop", sample: "Raja Main Yard Workshop" }),
        f("workshop_type", "Workshop Type", "combo", { req: true, options: ["Internal", "External", "Authorized"], sample: "Internal" }),
        f("city", "City", "combo", { lookup: "city", sample: "Navi Mumbai" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "410218" }),
        f("contact_person", "Contact Person", "combo", { lookup: "employee", sample: "" }),
        f("contact_number", "Contact Number", "text", { sample: "9876543210" }),
        f("address", "Address", "textarea", { wide: true, sample: "Transport Hub Bay 4" })
      ]
    },
    {
      slug: "fuel_station_location", code: "FSL-01", group: "14", title: "Fuel Station Location Master",
      idLabel: "Station Location ID", codeField: "location_code", nameField: "fuel_station",
      fields: [
        f("location_code", "Location Code", "text", { req: true, placeholder: "e.g. FSL-NH48", sample: "FSL-NH48" }),
        f("fuel_station", "Linked Fuel Station", "combo", { req: true, lookup: "fuel_station", sample: "Highway IOCL Pump" }),
        f("city", "City", "combo", { lookup: "city", sample: "Surat" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "395001" }),
        f("contact_person", "Contact Person", "text", { sample: "" }),
        f("contact_number", "Contact Number", "text", { sample: "9876543210" }),
        f("address", "Address", "textarea", { wide: true, sample: "NH-48 Highway Complex" })
      ]
    },
    {
      slug: "check_post", code: "CKP-01", group: "14", title: "Check Post Master",
      idLabel: "Check Post ID", codeField: "check_post_code", nameField: "check_post_name",
      fields: [
        f("check_post_code", "Check Post Code", "text", { req: true, placeholder: "e.g. CKP-VAPI", sample: "CKP-VAPI" }),
        f("check_post_name", "Check Post Name", "text", { req: true, sample: "Vapi RTO Check Post" }),
        f("check_post_type", "Check Post Type", "combo", { req: true, options: ["Government", "Police", "Transport", "Commercial", "RTO", "Forest"], sample: "RTO" }),
        f("location", "Linked Location", "combo", { lookup: "location", sample: "" }),
        f("highway_road", "Highway / Road Name", "text", { placeholder: "e.g. NH-48", sample: "NH-48" }),
        f("city", "City", "combo", { lookup: "city", sample: "Vapi" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("contact_number", "Contact Number", "text", { sample: "" })
      ]
    },
    {
      slug: "border_check_post", code: "BCP-01", group: "14", title: "Border Check Post Master",
      idLabel: "Border Check Post ID", codeField: "border_post_code", nameField: "border_post_name",
      fields: [
        f("border_post_code", "Border Post Code", "text", { req: true, placeholder: "e.g. BCP-MH-GJ", sample: "BCP-MH-GJ" }),
        f("border_post_name", "Border Check Post Name", "text", { req: true, sample: "Talasari MH-GJ Border Post" }),
        f("border_type", "Border Type", "combo", { req: true, options: ["State Border", "International Border"], sample: "State Border" }),
        f("from_state", "From State / Country", "combo", { req: true, lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("to_state", "To State / Country", "combo", { req: true, lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("location", "Linked Location", "combo", { lookup: "location", sample: "" }),
        f("highway_road", "Highway / Road Name", "text", { placeholder: "e.g. NH-48", sample: "NH-48" }),
        f("contact_number", "Contact Number", "text", { sample: "" })
      ]
    },
    {
      slug: "transit_point", code: "TPT-01", group: "14", title: "Transit Point Master",
      idLabel: "Transit Point ID", codeField: "transit_point_code", nameField: "transit_point_name",
      fields: [
        f("transit_point_code", "Transit Point Code", "text", { req: true, placeholder: "e.g. TRP-SUR", sample: "TRP-SUR" }),
        f("transit_point_name", "Transit Point Name", "text", { req: true, sample: "Surat Cross-Dock Hub" }),
        f("transit_point_type", "Transit Point Type", "combo", { req: true, options: ["Warehouse", "Hub", "Transport Yard", "Check Post", "Cross-Dock"], sample: "Hub" }),
        f("location", "Linked Location", "combo", { lookup: "location", sample: "" }),
        f("city", "City", "combo", { lookup: "city", sample: "Surat" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Gujarat" }),
        f("contact_person", "Contact Person", "combo", { lookup: "employee", sample: "" }),
        f("contact_number", "Contact Number", "text", { sample: "" }),
        f("operating_hours", "Operating Hours", "text", { placeholder: "e.g. 24x7 or 06:00-22:00", sample: "24x7" })
      ]
    },

    // ==================== 15 · ACCIDENT, CLAIMS & RISK ====================
    {
      slug: "accident_type", code: "ACT-01", group: "15", title: "Accident Type Master",
      idLabel: "Accident Type ID", codeField: "accident_type_code", nameField: "accident_type_name",
      fields: [
        f("accident_type_code", "Accident Type Code", "text", { req: true, placeholder: "e.g. COLL, ROLL, FIRE", sample: "COLL" }),
        f("accident_type_name", "Accident Type Name", "text", { req: true, placeholder: "e.g. Road Accident / Collision / Rollover / Fire", sample: "Collision" }),
        f("accident_severity", "Accident Severity", "combo", { req: true, options: ["Minor", "Major", "Critical", "Fatal"], sample: "Major" }),
        f("description", "Description", "textarea", { wide: true, sample: "Vehicle-to-vehicle or object collision" })
      ]
    },
    {
      slug: "accident_reason", code: "ACR-01", group: "15", title: "Accident Reason Master",
      idLabel: "Accident Reason ID", codeField: "accident_reason_code", nameField: "accident_reason_name",
      fields: [
        f("accident_reason_code", "Accident Reason Code", "text", { req: true, placeholder: "e.g. OVRSPD, MECH, WTH", sample: "OVRSPD" }),
        f("accident_reason_name", "Accident Reason Name", "text", { req: true, placeholder: "e.g. Overspeeding / Driver Error / Road Condition", sample: "Overspeeding" }),
        f("accident_type", "Linked Accident Type", "combo", { lookup: "accident_type", sample: "Collision" }),
        f("description", "Description", "textarea", { wide: true, sample: "Exceeding highway safe speed limit" })
      ]
    },
    {
      slug: "incident_category", code: "INC-01", group: "15", title: "Incident Category Master",
      idLabel: "Incident Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. THEFT, FIRE, CARGO", sample: "CARGO" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Accident / Theft / Fire / Goods Damage", sample: "Goods Damage" }),
        f("description", "Description", "textarea", { wide: true, sample: "Transit cargo shortage or physical damage" })
      ]
    },
    {
      slug: "damage_type", code: "DMG-01", group: "15", title: "Damage Type Master",
      idLabel: "Damage Type ID", codeField: "damage_type_code", nameField: "damage_type_name",
      fields: [
        f("damage_type_code", "Damage Type Code", "text", { req: true, placeholder: "e.g. BODY, ENG, TYRE, TP", sample: "BODY" }),
        f("damage_type_name", "Damage Type Name", "text", { req: true, placeholder: "e.g. Vehicle Damage / Goods Damage / Third Party", sample: "Vehicle Body Damage" }),
        f("damage_area", "Damage Area", "combo", { options: ["Body", "Engine", "Glass", "Tyre", "Electrical", "Cargo", "Third Party", "Other"], sample: "Body" }),
        f("description", "Description", "textarea", { wide: true, sample: "Cabin, chassis or container exterior damage" })
      ]
    },
    {
      slug: "insurance_claim_type", code: "ICT-01", group: "15", title: "Insurance Claim Type Master",
      idLabel: "Claim Type ID", codeField: "claim_type_code", nameField: "claim_type_name",
      fields: [
        f("claim_type_code", "Claim Type Code", "text", { req: true, placeholder: "e.g. OD, TP, THEFT, GIT", sample: "OD" }),
        f("claim_type_name", "Claim Type Name", "text", { req: true, placeholder: "e.g. Own Damage / Third Party / Theft / Goods in Transit", sample: "Own Damage" }),
        f("description", "Description", "textarea", { wide: true, sample: "Claim for damage to insured vehicle" })
      ]
    },
    {
      slug: "insurance_claim_status", code: "ICS-01", group: "15", title: "Insurance Claim Status Master",
      idLabel: "Claim Status ID", codeField: "claim_status_code", nameField: "claim_status_name",
      fields: [
        f("claim_status_code", "Claim Status Code", "text", { req: true, placeholder: "e.g. DRF, SUB, REV, APR, STL", sample: "SUB" }),
        f("claim_status_name", "Claim Status Name", "text", { req: true, placeholder: "e.g. Draft / Submitted / Under Review / Settled", sample: "Submitted" }),
        f("description", "Description", "textarea", { wide: true, sample: "Claim submitted to insurer awaiting surveyor" })
      ]
    },
    {
      slug: "police_station", code: "PLS-01", group: "15", title: "Police Station Master",
      idLabel: "Police Station ID", codeField: "station_code", nameField: "station_name",
      fields: [
        f("station_code", "Police Station Code", "text", { req: true, placeholder: "e.g. PS-VASHI", sample: "PS-VASHI" }),
        f("station_name", "Police Station Name", "text", { req: true, sample: "Vashi Police Station" }),
        f("district", "District", "combo", { lookup: "district", sample: "Thane" }),
        f("city", "City", "combo", { lookup: "city", sample: "Navi Mumbai" }),
        f("state", "State", "combo", { lookup: "state", options: INDIAN_STATES, sample: "Maharashtra" }),
        f("pin_code", "PIN Code", "combo", { lookup: "pin_code", sample: "400703" }),
        f("contact_number", "Contact Number", "text", { sample: "022-27890001" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("address", "Address", "textarea", { wide: true, sample: "Sector 17, Vashi, Navi Mumbai" })
      ]
    },
    {
      slug: "recovery_agency", code: "RCV-01", group: "15", title: "Recovery Agency Master",
      idLabel: "Recovery Agency ID", codeField: "agency_code", nameField: "agency_name",
      fields: [
        f("agency_code", "Agency Code", "text", { req: true, placeholder: "e.g. RCV-01", sample: "RCV-01" }),
        f("agency_name", "Agency Name", "text", { req: true, sample: "Highway Express Towing" }),
        f("agency_type", "Agency Type", "combo", { req: true, options: ["Vehicle Recovery", "Roadside Assistance", "Towing Service", "Crane Service"], sample: "Towing Service" }),
        f("contact_person", "Contact Person", "text", { sample: "Suresh Yadav" }),
        f("mobile_number", "Mobile Number", "text", { req: true, sample: "9876543210" }),
        f("alternate_mobile", "Alternate Number", "text", { sample: "" }),
        f("email_id", "Email ID", "text", { sample: "" }),
        f("service_area", "Service Area", "combo", { lookup: "city", sample: "Surat" }),
        f("address", "Address", "textarea", { wide: true, sample: "NH-48 Recovery Yard" })
      ]
    },
    {
      slug: "claim_settlement_type", code: "CST-02", group: "15", title: "Claim Settlement Type Master",
      idLabel: "Settlement Type ID", codeField: "settlement_type_code", nameField: "settlement_type_name",
      fields: [
        f("settlement_type_code", "Settlement Type Code", "text", { req: true, placeholder: "e.g. CASH, REPR, TLOSS", sample: "CASH" }),
        f("settlement_type_name", "Settlement Type Name", "text", { req: true, placeholder: "e.g. Cash Settlement / Repair / Replacement / Total Loss", sample: "Cash Settlement" }),
        f("settlement_basis", "Settlement Basis", "combo", { options: ["Cash", "Repair", "Replacement", "Cashless", "Total Loss"], sample: "Cash" }),
        f("description", "Description", "textarea", { wide: true, sample: "Direct payout after insurer assessment" })
      ]
    },
    {
      slug: "breakdown_assistance_type", code: "BAT-01", group: "15", title: "Breakdown Assistance Type Master",
      idLabel: "Assistance Type ID", codeField: "assistance_type_code", nameField: "assistance_type_name",
      fields: [
        f("assistance_type_code", "Assistance Type Code", "text", { req: true, placeholder: "e.g. TOW, OSR, BATT, TYRE", sample: "TOW" }),
        f("assistance_type_name", "Assistance Type Name", "text", { req: true, placeholder: "e.g. Towing / On-site Repair / Battery / Tyre", sample: "Highway Towing" }),
        f("assistance_category", "Assistance Category", "combo", { options: ["Emergency", "Routine", "Highway"], sample: "Emergency" }),
        f("description", "Description", "textarea", { wide: true, sample: "24x7 breakdown towing support" })
      ]
    },

    // ==================== 16 · DOCUMENT & NOTIFICATION ====================
    {
      slug: "document_category", code: "DCC-01", group: "16", title: "Document Category Master",
      idLabel: "Document Category ID", codeField: "category_code", nameField: "category_name",
      fields: [
        f("category_code", "Category Code", "text", { req: true, placeholder: "e.g. FIN, TAX, VEH, DRV, EMP", sample: "VEH" }),
        f("category_name", "Category Name", "text", { req: true, placeholder: "e.g. Finance / Tax / Vehicle / Driver / Legal", sample: "Vehicle Compliance" }),
        f("description", "Description", "textarea", { wide: true, sample: "Statutory vehicle registration and permit documents" })
      ]
    },
    {
      slug: "document_subcategory", code: "DCS-01", group: "16", title: "Document Subcategory Master",
      idLabel: "Document Subcategory ID", codeField: "subcategory_code", nameField: "subcategory_name",
      fields: [
        f("subcategory_code", "Subcategory Code", "text", { req: true, placeholder: "e.g. PRMT, INS, PUC", sample: "PRMT" }),
        f("subcategory_name", "Subcategory Name", "text", { req: true, sample: "Permits & Authorizations" }),
        f("document_category", "Document Category", "combo", { req: true, lookup: "document_category", sample: "Vehicle Compliance" }),
        f("description", "Description", "textarea", { wide: true, sample: "National, State & Goods Carriage permits" })
      ]
    },
    {
      slug: "document_type", code: "DCT-01", group: "16", title: "Document Type Master",
      idLabel: "Document Type ID", codeField: "document_type_code", nameField: "document_type_name",
      fields: [
        f("document_type_code", "Document Type Code", "text", { req: true, placeholder: "e.g. INV, PO, LR, EWB, RC, DL", sample: "EWB" }),
        f("document_type_name", "Document Type Name", "text", { req: true, placeholder: "e.g. Invoice / LR / E-Way Bill / RC / Insurance", sample: "E-Way Bill" }),
        f("document_category", "Document Category", "combo", { req: true, lookup: "document_category", sample: "Vehicle Compliance" }),
        f("file_format", "Allowed File Formats", "multicombo", { options: ["PDF", "JPG", "JPEG", "PNG", "XLSX", "DOCX", "CSV", "Other"], sample: "PDF" }),
        f("expiry_applicable", "Expiry Applicable", "select", { options: YES_NO, def: "No", sample: "Yes" }),
        f("mandatory", "Mandatory", "select", { options: YES_NO, def: "No", sample: "Yes" }),
        f("description", "Description", "textarea", { wide: true, sample: "GST E-Way Bill for goods movement" })
      ]
    },
    {
      slug: "attachment_type", code: "ATT-01", group: "16", title: "Attachment Type Master",
      idLabel: "Attachment Type ID", codeField: "attachment_type_code", nameField: "attachment_type_name",
      fields: [
        f("attachment_type_code", "Attachment Type Code", "text", { req: true, placeholder: "e.g. PHOTO, SCAN, SIGN", sample: "SCAN" }),
        f("attachment_type_name", "Attachment Type Name", "text", { req: true, placeholder: "e.g. Photo / Scanned Document / Signature", sample: "Scanned Document" }),
        f("document_category", "Document Category", "combo", { lookup: "document_category", placeholder: "Link with Document Category Master", sample: "Vehicle Compliance" }),
        f("allowed_extensions", "Allowed Extensions", "multicombo", { options: ["PDF", "JPG", "JPEG", "PNG", "DOCX", "XLSX", "CSV", "TXT"], sample: "PDF" }),
        f("max_file_size_mb", "Maximum File Size (MB)", "number", { min: 1, max: 50, def: "5", sample: "5" }),
        f("description", "Description", "textarea", { wide: true, sample: "Standard scanned PDF/image upload" })
      ]
    },
    {
      slug: "notification_type", code: "NFT-01", group: "16", title: "Notification Type Master",
      idLabel: "Notification Type ID", codeField: "notification_type_code", nameField: "notification_type_name",
      fields: [
        f("notification_type_code", "Notification Type Code", "text", { req: true, placeholder: "e.g. EML, SMS, SYS, PUSH", sample: "SYS" }),
        f("notification_type_name", "Notification Type Name", "text", { req: true, placeholder: "e.g. Email / SMS / System / Push Notification", sample: "System Notification" }),
        f("applicable_module", "Applicable Module", "combo", { options: ["All Modules", "Operations", "Vehicle", "Driver", "Maintenance", "Finance", "HR", "Compliance"], sample: "All Modules" }),
        f("channel", "Channel", "multicombo", { options: ["Email", "SMS", "System Notification", "Push Notification", "WhatsApp"], sample: "System Notification" }),
        f("description", "Description", "textarea", { wide: true, sample: "In-app alert bell notification" })
      ]
    },
    {
      slug: "alert_type", code: "ALT-01", group: "16", title: "Alert Type Master",
      idLabel: "Alert Type ID", codeField: "alert_type_code", nameField: "alert_type_name",
      fields: [
        f("alert_type_code", "Alert Type Code", "text", { req: true, placeholder: "e.g. DOC-EXP, PAY-DUE, SVC-DUE", sample: "DOC-EXP" }),
        f("alert_type_name", "Alert Type Name", "text", { req: true, placeholder: "e.g. Document Expiry / Payment Due / Service Due", sample: "Document Expiry" }),
        f("notification_type", "Notification Type", "combo", { lookup: "notification_type", placeholder: "Link with Notification Type Master", sample: "System Notification" }),
        f("alert_priority", "Alert Priority", "combo", { req: true, options: ["Low", "Medium", "High", "Critical"], sample: "High" }),
        f("trigger_basis", "Alert Trigger Basis", "combo", { options: ["Date", "Time", "Quantity", "Status", "Amount", "KM"], sample: "Date" }),
        f("description", "Description", "textarea", { wide: true, sample: "Triggers before insurance/permit/FC expiry" })
      ]
    },
    {
      slug: "reminder_frequency", code: "RMF-01", group: "16", title: "Reminder Frequency Master",
      idLabel: "Frequency ID", codeField: "frequency_code", nameField: "frequency_name",
      fields: [
        f("frequency_code", "Frequency Code", "text", { req: true, placeholder: "e.g. ONCE, DAILY, WKLY, MTHLY", sample: "WKLY" }),
        f("frequency_name", "Frequency Name", "text", { req: true, placeholder: "e.g. Once / Daily / Weekly / Monthly / Yearly", sample: "Weekly" }),
        f("interval_value", "Interval Value", "number", { req: true, min: 1, def: "1", sample: "1" }),
        f("interval_unit", "Interval Unit", "combo", { req: true, options: ["Minutes", "Hours", "Days", "Weeks", "Months", "Years"], sample: "Weeks" }),
        f("repeat_reminder", "Repeat Reminder", "select", { options: YES_NO, def: "Yes", sample: "Yes" }),
        f("description", "Description", "textarea", { wide: true, sample: "Repeats reminder once every week" })
      ]
    },
    {
      slug: "email_template", code: "EMT-01", group: "16", title: "Email Template Master",
      idLabel: "Email Template ID", codeField: "template_code", nameField: "template_name",
      fields: [
        f("template_code", "Template Code", "text", { req: true, placeholder: "e.g. EML-INV-01", sample: "EML-INV-01" }),
        f("template_name", "Template Name", "text", { req: true, sample: "Invoice Dispatch Email" }),
        f("email_subject", "Email Subject", "text", { req: true, wide: true, sample: "Invoice {{doc_no}} dated {{date}}" }),
        f("email_category", "Email Category", "combo", { options: ["Reminder", "Alert", "Approval", "Information", "Invoice", "Compliance"], sample: "Invoice" }),
        f("email_body", "Email Body", "textarea", { req: true, wide: true, sample: "Dear {{name}}, please find attached invoice {{doc_no}} for ₹{{amount}}." }),
        f("available_variables", "Available Variables", "textarea", { wide: true, placeholder: "e.g. {{name}}, {{date}}, {{amount}}, {{doc_no}}", sample: "{{name}}, {{date}}, {{amount}}, {{doc_no}}" })
      ]
    },
    {
      slug: "sms_template", code: "SMT-01", group: "16", title: "SMS Template Master",
      idLabel: "SMS Template ID", codeField: "template_code", nameField: "template_name",
      fields: [
        f("template_code", "Template Code", "text", { req: true, placeholder: "e.g. SMS-LR-01", sample: "SMS-LR-01" }),
        f("template_name", "Template Name", "text", { req: true, sample: "LR Dispatch SMS" }),
        f("sms_category", "SMS Category", "combo", { options: ["Reminder", "Alert", "Approval", "Information", "OTP", "Dispatch"], sample: "Dispatch" }),
        f("character_limit", "Character Limit", "number", { min: 1, max: 1000, def: "160", sample: "160" }),
        f("sms_message", "SMS Message", "textarea", { req: true, wide: true, sample: "Shipment {{doc_no}} dispatched on {{date}}. Vehicle: {{vehicle_no}}." }),
        f("available_variables", "Available Variables", "textarea", { wide: true, placeholder: "e.g. {{name}}, {{date}}, {{doc_no}}, {{vehicle_no}}", sample: "{{doc_no}}, {{date}}, {{vehicle_no}}" })
      ]
    },
    {
      slug: "notification_template", code: "NTM-01", group: "16", title: "Notification Template Master",
      idLabel: "Notification Template ID", codeField: "template_code", nameField: "template_name",
      fields: [
        f("template_code", "Template Code", "text", { req: true, placeholder: "e.g. NTF-EXP-01", sample: "NTF-EXP-01" }),
        f("template_name", "Template Name", "text", { req: true, sample: "Document Expiry Alert" }),
        f("notification_type", "Notification Type", "combo", { req: true, lookup: "notification_type", sample: "System Notification" }),
        f("notification_category", "Notification Category", "combo", { options: ["Reminder", "Alert", "Approval", "Information", "Expiry"], sample: "Expiry" }),
        f("notification_title", "Notification Title", "text", { req: true, wide: true, sample: "Compliance Document Expiring Soon" }),
        f("notification_message", "Notification Message", "textarea", { req: true, wide: true, sample: "{{doc_no}} for {{vehicle_no}} expires on {{date}}. Please renew." }),
        f("available_variables", "Available Variables", "textarea", { wide: true, placeholder: "e.g. {{name}}, {{date}}, {{doc_no}}, {{vehicle_no}}", sample: "{{doc_no}}, {{date}}, {{vehicle_no}}" })
      ]
    }
  ];

  const BY_SLUG = Object.fromEntries(SCHEMAS.map((s) => [s.slug, s]));
  const BY_CODE = Object.fromEntries(SCHEMAS.map((s) => [s.code, s]));

  return {
    SCHEMAS,
    BY_SLUG,
    BY_CODE,
    STATUS_OPTS,
    YES_NO,
    INDIAN_STATES,
    RETIRED_GEO_CODES,
    RETIRED_GEO_SLUGS: [...RETIRED_GEO_SLUGS],
    RETIRED_GEO_NOTICE
  };
});
