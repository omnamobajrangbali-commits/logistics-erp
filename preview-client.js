"use strict";
(() => {
    const DEMO_FLAG_KEY = "raja_erp_preview_demo";
    const DEMO_STORE_KEY = "raja_erp_demo_store_v2";
    const nativeFetch = window.fetch.bind(window);

    const DEMO_USER = {
        user_id: 1,
        full_name: "PREVIEW ADMINISTRATOR",
        username: "preview_admin",
        is_super_admin: true,
        can_create_company: true,
        is_active: true
    };

    const businessTypes = [
        { id: 1, business_type: "LOGISTICS & SUPPLY CHAIN", theme_color: "#24577d", theme_dark_color: "#173a58", theme_light_color: "#e6eef5", image_key: "logistics" },
        { id: 2, business_type: "FREIGHT FORWARDING", theme_color: "#2b6b5f", theme_dark_color: "#1a463e", theme_light_color: "#e6f2ef", image_key: "freight" },
        { id: 3, business_type: "WAREHOUSING & DISTRIBUTION", theme_color: "#5f4b8b", theme_dark_color: "#3d2f5d", theme_light_color: "#eeeaf6", image_key: "warehouse" },
        { id: 4, business_type: "MANUFACTURING & TRADING", theme_color: "#7a542e", theme_dark_color: "#4e341b", theme_light_color: "#f5efe8", image_key: "corporate" }
    ];

    const modulesCatalog = [
        { module_code: "DB", module_name: "DASHBOARD", display_order: 1 },
        { module_code: "CRM", module_name: "CRM", display_order: 2 },
        { module_code: "MST", module_name: "MASTER", display_order: 3 },
        { module_code: "OPS", module_name: "OPERATION", display_order: 4 },
        { module_code: "FIN", module_name: "Finance & Tax Compliance", display_order: 5 },
        { module_code: "RPT", module_name: "REPORT", display_order: 6 },
        { module_code: "HRA", module_name: "HRA", display_order: 7 }
    ];

    const resourcesCatalog = [
        { resource_code: "MST_COMPANY", module_code: "MST", module_name: "MASTER", resource_name: "Company Master", resource_type: "FORM", display_order: 1 },
        { resource_code: "MST_BRANCH", module_code: "MST", module_name: "MASTER", resource_name: "Branch Master", resource_type: "FORM", display_order: 2 },
        { resource_code: "MST_CUSTOMER", module_code: "MST", module_name: "MASTER", resource_name: "Customer Master", resource_type: "FORM", display_order: 3 },
        { resource_code: "OPS_ENQUIRY", module_code: "CRM", module_name: "CRM", resource_name: "Enquiry Form", resource_type: "FORM", display_order: 4 },
        { resource_code: "CRM_LEAD_CHANNEL", module_code: "CRM", module_name: "CRM", resource_name: "Lead Channel Master (LCH-01)", resource_type: "FORM", display_order: 5 },
        { resource_code: "HRA_EMPLOYEE", module_code: "HRA", module_name: "HRA", resource_name: "Employee Master (EMP-01)", resource_type: "FORM", display_order: 6 },
        { resource_code: "LDM_LEAD", module_code: "LDM", module_name: "LEAD MANAGEMENT", resource_name: "Lead Master (LDM-01)", resource_type: "FORM", display_order: 7 }
    ];

    const resourceActions = [
        ["MST_COMPANY", "ENTRY"], ["MST_COMPANY", "VIEW"], ["MST_COMPANY", "EDIT"],
        ["MST_BRANCH", "ENTRY"], ["MST_BRANCH", "VIEW"], ["MST_BRANCH", "EDIT"], ["MST_BRANCH", "ASSIGN"],
        ["MST_CUSTOMER", "ENTRY"], ["MST_CUSTOMER", "VIEW"], ["MST_CUSTOMER", "EDIT"],
        ["OPS_ENQUIRY", "ENTRY"], ["OPS_ENQUIRY", "VIEW"], ["OPS_ENQUIRY", "EDIT"],
        ["CRM_LEAD_CHANNEL", "ENTRY"], ["CRM_LEAD_CHANNEL", "VIEW"], ["CRM_LEAD_CHANNEL", "EDIT"],
        ["HRA_EMPLOYEE", "ENTRY"], ["HRA_EMPLOYEE", "VIEW"], ["HRA_EMPLOYEE", "EDIT"],
        ["LDM_LEAD", "ENTRY"], ["LDM_LEAD", "VIEW"], ["LDM_LEAD", "EDIT"]
    ];

    const branchFields = [
        "branch_name", "billing_name", "uses_company_address", "address_line1", "address_line2",
        "pincode", "city", "state", "country", "contact_number", "email"
    ];

    const customerFields = [
        "customer_name", "trade_name", "customer_group", "business_constitution", "nature_of_business",
        "contact_person", "mobile", "contact_phone", "designation", "email", "city", "state", "pincode",
        "company_email", "company_phone", "company_address", "pan", "gstin", "cin_llpin", "udyam_number",
        "tan_number", "epfo_registration_number", "esic_registration_number", "iec_number",
        "factory_licence_number", "shops_establishment_number", "trade_licence_number",
        "fssai_licence_number", "pollution_consent_number", "statutory_applicability"
    ];

    function createInitialStore() {
        return {
            activeCompanyId: null,
            activeBranchId: null,
            nextCompanyId: 3,
            nextBranchId: 5,
            nextCustomerId: 2,
            nextEnquiryId: 1,
            nextCstCustomerId: 3,
            nextCstEnquiryId: 2,
            nextEmployeeId: 6,
            nextLeadChannelId: 6,
            nextPlanningId: 4,
            nextLookupId: 8,
            nextUserId: 4,
            nextRoleId: 3,
            nextCstDocId: 10,
            nextDocTypeId: 10,
            companies: [
                {
                    company_id: 1,
                    company_legal_name: "RAJA LOGISTICS PRIVATE LIMITED",
                    trade_display_name: "RAJA LOGISTICS",
                    business_constitution: "Private Limited Company",
                    business_type: "LOGISTICS & SUPPLY CHAIN",
                    commencement_date: "2018-04-01",
                    cin_llpin: "U63090WB2018PTC225410",
                    pan: "AAHCR1234F",
                    tan: "CALR12345A",
                    gstin: "19AAHCR1234F1Z5",
                    gst_registration_type: "Regular",
                    gst_registration_date: "2018-07-01",
                    msme_udyam_number: "UDYAM-WB-10-0012456",
                    iec_code: "AAHCR1234F",
                    registered_address_line1: "42 Park Street, 4th Floor",
                    registered_address_line2: "Near Mullick Bazar",
                    registered_pin: "700016",
                    registered_city: "Kolkata",
                    registered_state: "West Bengal",
                    registered_country: "India",
                    communication_address_line1: "42 Park Street, 4th Floor",
                    communication_address_line2: "Near Mullick Bazar",
                    communication_pin: "700016",
                    communication_city: "Kolkata",
                    communication_state: "West Bengal",
                    communication_country: "India",
                    official_contact_number: "+91 33 4001 8800",
                    official_email: "info@rajalogistics.example.com",
                    company_website: "https://rajalogistics.example.com"
                },
                {
                    company_id: 2,
                    company_legal_name: "BHARAT FREIGHT CARRIERS LLP",
                    trade_display_name: "BHARAT FREIGHT",
                    business_constitution: "Limited Liability Partnership (LLP)",
                    business_type: "FREIGHT FORWARDING",
                    commencement_date: "2020-06-15",
                    cin_llpin: "AAS-4821",
                    pan: "AAHFB5678K",
                    tan: "MUMB56789B",
                    gstin: "27AAHFB5678K1Z2",
                    gst_registration_type: "Regular",
                    gst_registration_date: "2020-07-01",
                    msme_udyam_number: null,
                    iec_code: null,
                    registered_address_line1: "Plot 18, Sector 19, Vashi",
                    registered_address_line2: "Transport Nagar",
                    registered_pin: "400703",
                    registered_city: "Navi Mumbai",
                    registered_state: "Maharashtra",
                    registered_country: "India",
                    communication_address_line1: null,
                    communication_address_line2: null,
                    communication_pin: null,
                    communication_city: null,
                    communication_state: null,
                    communication_country: "India",
                    official_contact_number: "+91 22 2789 4410",
                    official_email: "ops@bharatfreight.example.com",
                    company_website: "https://bharatfreight.example.com"
                }
            ],
            branches: [
                {
                    branch_id: 1,
                    company_id: 1,
                    branch_code: "BR-0001",
                    branch_name: "Head Office",
                    billing_name: "RAJA LOGISTICS",
                    address_line1: "42 Park Street, 4th Floor",
                    address_line2: "Near Mullick Bazar",
                    pincode: "700016",
                    city: "Kolkata",
                    state: "West Bengal",
                    country: "India",
                    contact_number: "+91 33 4001 8800",
                    email: "info@rajalogistics.example.com",
                    is_default: true,
                    is_active: true,
                    uses_company_address: true,
                    uses_company_billing_name: true,
                    uses_company_contact: true
                },
                {
                    branch_id: 2,
                    company_id: 1,
                    branch_code: "BR-0002",
                    branch_name: "Mumbai West Hub",
                    billing_name: "RAJA LOGISTICS - MUMBAI",
                    address_line1: "Unit 12, Logistics Park, Andheri East",
                    address_line2: "Saki Naka",
                    pincode: "400072",
                    city: "Mumbai",
                    state: "Maharashtra",
                    country: "India",
                    contact_number: "+91 22 4912 3300",
                    email: "mumbai@rajalogistics.example.com",
                    is_default: false,
                    is_active: true,
                    uses_company_address: false,
                    uses_company_billing_name: false,
                    uses_company_contact: false
                },
                {
                    branch_id: 3,
                    company_id: 1,
                    branch_code: "BR-0003",
                    branch_name: "Delhi NCR Hub",
                    billing_name: "RAJA LOGISTICS - DELHI NCR",
                    address_line1: "Plot 9, ICD Road, Tuglakabad",
                    address_line2: "Okhla Industrial Area",
                    pincode: "110020",
                    city: "New Delhi",
                    state: "Delhi",
                    country: "India",
                    contact_number: "+91 11 4108 7700",
                    email: "delhi@rajalogistics.example.com",
                    is_default: false,
                    is_active: true,
                    uses_company_address: false,
                    uses_company_billing_name: false,
                    uses_company_contact: false
                },
                {
                    branch_id: 4,
                    company_id: 2,
                    branch_code: "BR-0004",
                    branch_name: "Head Office",
                    billing_name: "BHARAT FREIGHT",
                    address_line1: "Plot 18, Sector 19, Vashi",
                    address_line2: "Transport Nagar",
                    pincode: "400703",
                    city: "Navi Mumbai",
                    state: "Maharashtra",
                    country: "India",
                    contact_number: "+91 22 2789 4410",
                    email: "ops@bharatfreight.example.com",
                    is_default: true,
                    is_active: true,
                    uses_company_address: true,
                    uses_company_billing_name: true,
                    uses_company_contact: true
                }
            ],
            users: [
                { user_id: "1", full_name: "PREVIEW ADMINISTRATOR", username: "preview_admin", is_super_admin: true, can_create_company: true, is_active: true, created_at: "2026-01-01T00:00:00Z" },
                { user_id: "2", full_name: "ARJUN SHARMA", username: "arjun.ops", is_super_admin: false, can_create_company: false, is_active: true, created_at: "2026-02-10T00:00:00Z" },
                { user_id: "3", full_name: "PRIYA NAIR", username: "priya.branch", is_super_admin: false, can_create_company: false, is_active: true, created_at: "2026-03-05T00:00:00Z" }
            ],
            userCompanyAccess: [
                { user_id: "2", company_id: 1, is_active: true },
                { user_id: "3", company_id: 1, is_active: true },
                { user_id: "2", company_id: 2, is_active: true }
            ],
            userBranchAccess: [
                { company_id: 1, branch_id: 1, user_id: "2" },
                { company_id: 1, branch_id: 2, user_id: "2" },
                { company_id: 1, branch_id: 2, user_id: "3" },
                { company_id: 1, branch_id: 3, user_id: "3" },
                { company_id: 2, branch_id: 4, user_id: "2" }
            ],
            userPermissions: [],
            roles: [
                { role_id: "1", company_id: 1, role_name: "BRANCH MANAGER", description: "Full branch operations and master access", is_active: true },
                { role_id: "2", company_id: 1, role_name: "OPERATIONS EXECUTIVE", description: "Enquiry entry and customer view", is_active: true }
            ],
            customers: [
                {
                    customer_id: 1,
                    company_id: 1,
                    branch_id: 1,
                    created_branch_id: 1,
                    customer_code: "CUS-000001",
                    customer_name: "EASTERN STEEL WORKS LTD",
                    trade_name: "EASTERN STEEL",
                    customer_group: "CORPORATE",
                    business_constitution: "Public Limited Company",
                    nature_of_business: "Steel Manufacturing",
                    contact_person: "Rajesh Verma",
                    mobile: "9830011223",
                    contact_phone: "03322114455",
                    designation: "Logistics Manager",
                    email: "rajesh@easternsteel.example.com",
                    city: "Kolkata",
                    state: "West Bengal",
                    pincode: "700001",
                    company_email: "dispatch@easternsteel.example.com",
                    company_phone: "03322114400",
                    company_address: "14 Netaji Subhas Road, Kolkata",
                    pan: "AAACE1234K",
                    gstin: "19AAACE1234K1Z1",
                    customer_status: "ACTIVE",
                    statutory_applicability: { pan: true, gstin: true }
                }
            ],
            enquiries: [],
            cstCustomers: [
                {
                    customer_id: 1,
                    company_id: 1,
                    branch_id: 1,
                    customer_code: "CUST-0001",
                    customer_name: "EASTERN STEEL WORKS LTD",
                    customer_type: "Shipper",
                    legal_entity_type: "Public Ltd",
                    trade_name: "EASTERN STEEL",
                    group_parent_company: "EASTERN INDUSTRIAL GROUP",
                    customer_status: "Active",
                    customer_since: "2022-04-01",
                    industry_sector: "Steel & Metals",
                    website: "https://easternsteel.example.com",
                    customer_category: "A",
                    customer_source: "Direct Corporate Tie-up",
                    primary_contact_person: "Rajesh Verma",
                    designation: "VP Logistics",
                    mobile_number: "9830011223",
                    alternate_mobile: "9830011229",
                    email_address: "rajesh@easternsteel.example.com",
                    alternate_email: "dispatch@easternsteel.example.com",
                    landline: "033-22114400",
                    whatsapp_number: "9830011223",
                    pin_code: "700001",
                    registered_address: "14 Netaji Subhas Road, B.B.D. Bagh",
                    same_as_registered: true,
                    billing_address: "14 Netaji Subhas Road, B.B.D. Bagh",
                    state: "West Bengal",
                    district: "Kolkata",
                    city: "Kolkata",
                    country: "India",
                    branch_addresses: [
                        { locationName: "Durgapur Rolling Plant", pinCode: "713203", address: "Plot 44, Industrial Estate, Durgapur", city: "Durgapur", district: "Paschim Bardhaman", state: "West Bengal", country: "India" }
                    ],
                    pan_number: "AAACE1234K",
                    gstin_number: "19AAACE1234K1Z1",
                    tan_number: "CALE12345B",
                    cin_llpin_number: "L27100WB2005PLC104210",
                    udyam_number: null,
                    iec_number: "0205011223",
                    epfo_number: null,
                    esic_number: null,
                    master_agreement_number: "MSA-ESW-2026-01",
                    kyc_documents: {
                        pan: { applicable: true, docNumber: "AAACE1234K", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        gstin: { applicable: true, docNumber: "19AAACE1234K1Z1", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        tan: { applicable: true, docNumber: "CALE12345B", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        cin_llpin: { applicable: true, docNumber: "L27100WB2005PLC104210", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        address_proof: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        udyam: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        iec: { applicable: true, docNumber: "0205011223", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        epfo: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        esic: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        master_agreement: { applicable: true, docNumber: "MSA-ESW-2026-01", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" }
                    },
                    bank_details: {
                        applicable: true,
                        bankName: "HDFC Bank Ltd",
                        accountNumber: "50200044112233",
                        accountType: "Current",
                        ifscCode: "HDFC0000014",
                        rtgsNeftCode: "HDFC0000014",
                        cancelledCheque: null,
                        verificationStatus: "Verified",
                        riskRemark: "Clear",
                        checkerRemark: "",
                        verifiedBy: "PREVIEW_ADMIN"
                    },
                    other_documents: [],
                    additional_doc_requests: [],
                    payment_terms: "Credit",
                    credit_days: 30,
                    credit_limit: 1500000,
                    default_currency: "INR",
                    tds_applicable: true,
                    tds_section: "194C",
                    gst_treatment: "Registered",
                    default_billing_cycle: "Monthly",
                    turnover_last_2_years: 85000000,
                    projected_monthly_business: 1200000,
                    tab_verifications: { tab1: true, tab2: true, tab3: true, tab4: true, tab5: true, tab6: true },
                    tab_verification_status: {
                        tab1: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-01-15T09:30:00Z", checkerStatus: "Approved", checkerBy: "PREVIEW_ADMIN", checkerAt: "2026-02-01T11:15:00Z", checkerRemark: "" },
                        tab2: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-01-15T09:30:00Z", checkerStatus: "Approved", checkerBy: "PREVIEW_ADMIN", checkerAt: "2026-02-01T11:15:00Z", checkerRemark: "" },
                        tab3: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-01-15T09:30:00Z", checkerStatus: "Approved", checkerBy: "PREVIEW_ADMIN", checkerAt: "2026-02-01T11:15:00Z", checkerRemark: "" },
                        tab4: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-01-15T09:30:00Z", checkerStatus: "Approved", checkerBy: "PREVIEW_ADMIN", checkerAt: "2026-02-01T11:15:00Z", checkerRemark: "" },
                        tab5: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-01-15T09:30:00Z", checkerStatus: "Approved", checkerBy: "PREVIEW_ADMIN", checkerAt: "2026-02-01T11:15:00Z", checkerRemark: "" }
                    },
                    created_by: "PREVIEW_ADMIN",
                    created_by_user_id: 1,
                    maker_checked_by: "PREVIEW_ADMIN",
                    maker_checked_at: "2026-01-15T09:30:00Z",
                    created_at: "2026-01-15T09:30:00Z",
                    modified_by: "PREVIEW_ADMIN",
                    modified_at: "2026-02-01T11:15:00Z",
                    overall_verification_status: "Verified",
                    verified_by: "PREVIEW_ADMIN",
                    verified_by_user_id: 1,
                    verified_at: "2026-02-01T11:15:00Z",
                    verification_date: "2026-02-01T11:15:00Z",
                    verification_remarks: "Verified all KYC & credit records",
                    superadmin_override: {}
                },
                {
                    customer_id: 2,
                    company_id: 1,
                    branch_id: 2,
                    customer_code: "CUST-0002",
                    customer_name: "APEX CHEMICALS & POLYMERS PVT LTD",
                    customer_type: "Corporate",
                    legal_entity_type: "Pvt Ltd",
                    trade_name: "APEX POLYMERS",
                    group_parent_company: "",
                    customer_status: "Active",
                    customer_since: "2024-07-10",
                    industry_sector: "Chemicals & Petrochemicals",
                    website: "https://apexpolymers.example.com",
                    customer_category: "A",
                    customer_source: "Tender",
                    primary_contact_person: "Sneha Kulkarni",
                    designation: "Supply Chain Head",
                    mobile_number: "9820044556",
                    alternate_mobile: "",
                    email_address: "sneha@apexpolymers.example.com",
                    alternate_email: "",
                    landline: "022-49012200",
                    whatsapp_number: "9820044556",
                    pin_code: "400072",
                    registered_address: "Plot C-19, MIDC Marol, Andheri East",
                    same_as_registered: true,
                    billing_address: "Plot C-19, MIDC Marol, Andheri East",
                    state: "Maharashtra",
                    district: "Mumbai",
                    city: "Mumbai",
                    country: "India",
                    branch_addresses: [],
                    pan_number: "AAACA9087M",
                    gstin_number: "27AAACA9087M1Z9",
                    tan_number: null,
                    cin_llpin_number: "U24100MH2019PTC320112",
                    address_proof_number: null,
                    udyam_number: null,
                    iec_number: null,
                    epfo_number: null,
                    esic_number: null,
                    master_agreement_number: null,
                    kyc_documents: {
                        pan: { applicable: true, docNumber: "AAACA9087M", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        gstin: { applicable: true, docNumber: "27AAACA9087M1Z9", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", checkerRemark: "", verifiedBy: "PREVIEW_ADMIN" },
                        tan: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        cin_llpin: { applicable: true, docNumber: "U24100MH2019PTC320112", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        address_proof: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        udyam: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        iec: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        epfo: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        esic: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" },
                        master_agreement: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" }
                    },
                    bank_details: {
                        applicable: true,
                        bankName: "ICICI Bank",
                        accountNumber: "000405019922",
                        accountType: "Current",
                        ifscCode: "ICIC0000004",
                        rtgsNeftCode: "ICIC0000004",
                        cancelledCheque: null,
                        verificationStatus: "Pending",
                        riskRemark: "Clear",
                        checkerRemark: "",
                        verifiedBy: ""
                    },
                    other_documents: [],
                    additional_doc_requests: [],
                    payment_terms: "Credit",
                    credit_days: 45,
                    credit_limit: 2500000,
                    default_currency: "INR",
                    tds_applicable: true,
                    tds_section: "194C",
                    gst_treatment: "Registered",
                    default_billing_cycle: "Fortnightly",
                    turnover_last_2_years: 120000000,
                    projected_monthly_business: 1850000,
                    tab_verifications: { tab1: true, tab2: true, tab3: true, tab4: true, tab5: true, tab6: false },
                    tab_verification_status: {
                        tab1: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-02-10T10:00:00Z", checkerStatus: "Pending", checkerBy: "", checkerRemark: "" },
                        tab2: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-02-10T10:00:00Z", checkerStatus: "Pending", checkerBy: "", checkerRemark: "" },
                        tab3: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-02-10T10:00:00Z", checkerStatus: "Pending", checkerBy: "", checkerRemark: "" },
                        tab4: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-02-10T10:00:00Z", checkerStatus: "Pending", checkerBy: "", checkerRemark: "" },
                        tab5: { makerChecked: true, makerBy: "PREVIEW_ADMIN", makerAt: "2026-02-10T10:00:00Z", checkerStatus: "Pending", checkerBy: "", checkerRemark: "" }
                    },
                    created_by: "PREVIEW_ADMIN",
                    created_by_user_id: 1,
                    maker_checked_by: "PREVIEW_ADMIN",
                    maker_checked_at: "2026-02-10T10:00:00Z",
                    created_at: "2026-02-10T10:00:00Z",
                    modified_by: "PREVIEW_ADMIN",
                    modified_at: "2026-02-10T10:00:00Z",
                    overall_verification_status: "Pending",
                    verified_by: "",
                    verified_by_user_id: null,
                    verified_at: null,
                    verification_date: null,
                    verification_remarks: "",
                    superadmin_override: {}
                }
            ],
            customerDocTypes: [
                { doc_type_id: 1, company_id: null, type_name: "Board Resolution", is_system_default: true },
                { doc_type_id: 2, company_id: null, type_name: "ISO Certificate", is_system_default: true },
                { doc_type_id: 3, company_id: null, type_name: "Trade License", is_system_default: true },
                { doc_type_id: 4, company_id: null, type_name: "FSSAI License", is_system_default: true },
                { doc_type_id: 5, company_id: null, type_name: "MSME / Shop Act", is_system_default: true },
                { doc_type_id: 6, company_id: null, type_name: "Authorized Signatory ID", is_system_default: true },
                { doc_type_id: 7, company_id: null, type_name: "Insurance Policy", is_system_default: true },
                { doc_type_id: 8, company_id: null, type_name: "Bank Solvency Certificate", is_system_default: true },
                { doc_type_id: 9, company_id: null, type_name: "NDA / SLA", is_system_default: true }
            ],
            customerDocuments: [],
            cstEnquiries: [
                {
                    enquiry_id: 1,
                    company_id: 1,
                    branch_id: 1,
                    enquiry_number: "ENQ-2026-0001",
                    enquiry_date: "2026-03-10",
                    enquiry_time: "10:30 AM",
                    enquiry_datetime: "2026-03-10T10:30:00Z",
                    enquiry_status: "Open",
                    customer_id: 1,
                    customer_code: "CUST-0001",
                    customer_name: "EASTERN STEEL WORKS LTD",
                    customer_type: "Shipper",
                    contact_person: "Rajesh Verma",
                    mobile: "9830011223",
                    email: "rajesh@easternsteel.example.com",
                    credit_status_snapshot: {
                        customer_status: "Active",
                        payment_terms: "Credit",
                        credit_days: 30,
                        credit_limit: 1500000,
                        default_currency: "INR",
                        overall_verification_status: "Verified"
                    },
                    enquiry_source: "Direct Corporate Tender & Email Desk (Direct · LCH-0004)",
                    lead_channel_id: 4,
                    reference_person: "Rajesh Verma",
                    source_remarks: "Monthly coil dispatch requirement",
                    received_by_employee_id: 1,
                    received_by_emp_id: "EMP-0001 | ROHIT MUKHERJEE",
                    handled_by_employee_id: 2,
                    handled_by_emp_id: "EMP-0002 | SOURAV CHATTERJEE",
                    assigned_branch_id: 1,
                    assigned_branch: "BR-0001 | Head Office | Kolkata, West Bengal | HEAD OFFICE",
                    assigned_department: "FTL Operations",
                    load_type: "Full Truck Load (FTL)",
                    commodity_name: "HR Steel Coils",
                    total_quantity_tons: 28,
                    material_nature: "Bulk",
                    packaging_type: "Loose",
                    is_liquid: false,
                    tanker_spec: null,
                    kl_capacity: null,
                    cargo_length: 20,
                    cargo_width: 7,
                    cargo_height: 6,
                    dimension_unit: "ft",
                    weight_per_unit: 7,
                    transit_insurance_by: "Customer",
                    toll_border_tax_terms: "Included in Freight",
                    special_vehicle_demand: "32ft MXL",
                    special_vehicle_permit_required: false,
                    special_vehicle_permit_details: null,
                    special_driver_training_required: false,
                    special_driver_training_details: null,
                    damage_tolerance_limit: "0.25% Transit Moisture",
                    damage_penalty_rate: "Actual Repair / Deduction",
                    max_liability_cap: "Up to Invoice Value",
                    total_expected_volume: "140 MT / Month",
                    expected_vehicle_count: 2,
                    dispatch_pattern: "Regular Daily-Weekly Schedule",
                    dispatch_frequency_notes: "2 vehicles every Tuesday",
                    return_load_allowed: false,
                    return_turnaround_time: null,
                    billing_milestone: "On POD Submission",
                    pod_requirement: "Physical Hard-Copy POD",
                    loading_points: [
                        { pinCode: "700001", city: "Kolkata", state: "West Bengal", addressLandmark: "Durgapur Dispatch Yard Gate 2", loadingResponsibility: "Customer", accessibility: "24x7 Crane Available", approxHours: "3", placementDateTime: "2026-03-15T09:00" }
                    ],
                    unloading_points: [
                        { pinCode: "400072", city: "Mumbai", state: "Maharashtra", addressLandmark: "Andheri East Industrial Hub", unloadingResponsibility: "Customer", accessibility: "Night Entry Only", approxHours: "4", deliveryDeadline: "2026-03-19T18:00", ewayBillResponsibility: "Customer" }
                    ],
                    created_by: "PREVIEW_ADMIN",
                    modified_by: "PREVIEW_ADMIN",
                    modified_at: "2026-03-10T10:30:00Z"
                }
            ],
            employees: [
                {
                    employee_id: 1, company_id: 1, employee_code: "EMP-0001", employee_name: "ROHIT MUKHERJEE",
                    mobile_number: "9831100201", email: "rohit.m@rajalogistics.example.com", department: "CRM & Sales",
                    designation: "Inside Sales Coordinator", assigned_branch_id: 1, status: "Active",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-10T09:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-10T09:00:00Z"
                },
                {
                    employee_id: 2, company_id: 1, employee_code: "EMP-0002", employee_name: "SOURAV CHATTERJEE",
                    mobile_number: "9831100202", email: "sourav.c@rajalogistics.example.com", department: "FTL Operations",
                    designation: "Key Account & Enquiry Handler", assigned_branch_id: 1, status: "Active",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-12T09:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-12T09:00:00Z"
                },
                {
                    employee_id: 3, company_id: 1, employee_code: "EMP-0003", employee_name: "ANITA DESHMUKH",
                    mobile_number: "9820100303", email: "anita.d@rajalogistics.example.com", department: "West Zone Commercial",
                    designation: "Regional Business Lead", assigned_branch_id: 2, status: "Active",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-14T09:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-14T09:00:00Z"
                },
                {
                    employee_id: 4, company_id: 1, employee_code: "EMP-0004", employee_name: "VIKRAM SINGH (FORMER)",
                    mobile_number: "9811100404", email: "vikram.s@rajalogistics.example.com", department: "ODC & Project Cargo",
                    designation: "Senior Logistics Executive", assigned_branch_id: 3, status: "Inactive",
                    created_by: "PREVIEW_ADMIN", created_at: "2025-11-10T09:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-02-05T15:00:00Z"
                },
                {
                    employee_id: 5, company_id: 2, employee_code: "EMP-0001", employee_name: "KARAN MEHTA",
                    mobile_number: "9820100501", email: "karan@bharatfreight.example.com", department: "Freight Desk",
                    designation: "Branch Coordinator", assigned_branch_id: 4, status: "Active",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-15T09:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-15T09:00:00Z"
                }
            ],
            leadChannels: [
                {
                    channel_id: 1, company_id: 1, channel_code: "LCH-0001", channel_name: "Google Search — FTL & Steel Logistics",
                    lead_source_type: "Paid", channel_category: "Search Ads",
                    description: "High-intent commercial transport search campaigns across East & West industrial belts",
                    status: "Active", platform_provider: "Google Ads India", agency_vendor_name: "GrowthRoute Digital LLP",
                    campaign_name: "Pan-India FTL Steel Q1", platform_account_ref: "GADS-8842-IN",
                    contact_person: "Kunal Shah", contact_number: "9820411220", email: "kunal@growthroute.example.com",
                    target_location: "Kolkata, Durgapur, Jamshedpur, Mumbai", target_customer_type: "Shipper / Corporate",
                    promoted_service: "FTL & Flatbed Coil Transport", target_market_description: "Steel mills and EPC contractors",
                    amount_to_be_paid: 45000, payment_frequency: "Monthly", payment_terms: "Net 15 Days via NEFT",
                    effective_from: "2026-01-01", effective_to: "2026-12-31", payment_status: "Paid", payment_remarks: "March 2026 retainer cleared",
                    expected_enquiries: 45, expected_final_conversations: 14, planning_period: "Monthly",
                    target_start_date: "2026-03-01", target_end_date: "2026-03-31",
                    responsible_employee_id: 1, responsible_department: "CRM & Sales", assigned_branch_id: 1,
                    approved_by: "RAJA MANAGEMENT", internal_remarks: "Primary inbound paid channel for East-West FTL lanes",
                    agreement_doc: null, invoice_doc: null,
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-05T10:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-03-01T10:00:00Z"
                },
                {
                    channel_id: 2, company_id: 1, channel_code: "LCH-0002", channel_name: "IndiaMART B2B Freight Directory",
                    lead_source_type: "Paid", channel_category: "B2B Marketplace",
                    description: "Verified TrustSeal listing for chemical, polymer, and industrial FTL buyers",
                    status: "Active", platform_provider: "IndiaMART InterMESH", agency_vendor_name: "Direct Platform Account",
                    campaign_name: "Industrial FTL Verified", platform_account_ref: "IM-449012",
                    contact_person: "Neha Tiwari", contact_number: "9810922334", email: "neha.t@indiamart.example.com",
                    target_location: "Maharashtra, Gujarat, West Bengal", target_customer_type: "Shipper / Manufacturer",
                    promoted_service: "Closed Container & Tanker Movement", target_market_description: "Mid-market chemical and polymer plants",
                    amount_to_be_paid: 25000, payment_frequency: "Monthly", payment_terms: "Advance Monthly",
                    effective_from: "2026-01-01", effective_to: "2026-06-30", payment_status: "Paid", payment_remarks: "Active subscription",
                    expected_enquiries: 30, expected_final_conversations: 9, planning_period: "Monthly",
                    target_start_date: "2026-03-01", target_end_date: "2026-03-31",
                    responsible_employee_id: 2, responsible_department: "FTL Operations", assigned_branch_id: 1,
                    approved_by: "RAJA MANAGEMENT", internal_remarks: "Handled directly by operations sales desk",
                    agreement_doc: null, invoice_doc: null,
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-10T11:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-03-02T09:30:00Z"
                },
                {
                    channel_id: 3, company_id: 1, channel_code: "LCH-0003", channel_name: "Existing Client Referral Program",
                    lead_source_type: "Referral", channel_category: "Partner / Customer Referral",
                    description: "Consignee and shipper introductions from active corporate accounts",
                    status: "Active", platform_provider: "Internal Partner Network", agency_vendor_name: "",
                    campaign_name: "Client Advocacy 2026", platform_account_ref: "INT-REF-01",
                    contact_person: "Anita Deshmukh", contact_number: "9820100303", email: "anita.d@rajalogistics.example.com",
                    target_location: "West & Central India", target_customer_type: "Corporate / Freight Forwarder",
                    promoted_service: "Contract Logistics & Multi-Trip FTL", target_market_description: "Vendor ecosystems of existing accounts",
                    amount_to_be_paid: 0, payment_frequency: "One-time", payment_terms: "No media cost",
                    effective_from: "2026-01-01", effective_to: null, payment_status: "Paid", payment_remarks: "Internal organic referral channel",
                    expected_enquiries: 15, expected_final_conversations: 8, planning_period: "Monthly",
                    target_start_date: "2026-03-01", target_end_date: "2026-03-31",
                    responsible_employee_id: 3, responsible_department: "West Zone Commercial", assigned_branch_id: 2,
                    approved_by: "RAJA MANAGEMENT", internal_remarks: "Zero acquisition fee",
                    agreement_doc: null, invoice_doc: null,
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-12T10:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-12T10:00:00Z"
                },
                {
                    channel_id: 4, company_id: 1, channel_code: "LCH-0004", channel_name: "Direct Corporate Tender & Email Desk",
                    lead_source_type: "Direct", channel_category: "Inbound Direct",
                    description: "Direct RFQ emails, annual rate contracts, and repeat shipper tender desks",
                    status: "Active", platform_provider: "Direct Corporate Desk", agency_vendor_name: "",
                    campaign_name: "Corporate RFQ Desk", platform_account_ref: "RFQ-DIRECT",
                    contact_person: "Sourav Chatterjee", contact_number: "9831100202", email: "ops@rajalogistics.example.com",
                    target_location: "All India", target_customer_type: "Corporate",
                    promoted_service: "Annual FTL & ODC Contracts", target_market_description: "Enterprise RFQ procurement desks",
                    amount_to_be_paid: 0, payment_frequency: "Yearly", payment_terms: "Internal Desk",
                    effective_from: "2026-01-01", effective_to: null, payment_status: "Paid", payment_remarks: "Core inbound direct channel",
                    expected_enquiries: 25, expected_final_conversations: 15, planning_period: "Monthly",
                    target_start_date: "2026-03-01", target_end_date: "2026-03-31",
                    responsible_employee_id: 2, responsible_department: "FTL Operations", assigned_branch_id: 1,
                    approved_by: "RAJA MANAGEMENT", internal_remarks: "Standard corporate tender channel",
                    agreement_doc: null, invoice_doc: null,
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-15T10:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-15T10:00:00Z"
                },
                {
                    channel_id: 5, company_id: 1, channel_code: "LCH-0005", channel_name: "Legacy Expo Print Campaign 2025",
                    lead_source_type: "Paid", channel_category: "Trade Fair",
                    description: "Concluded annual industrial logistics expo print sponsorship",
                    status: "Inactive", platform_provider: "India Logistics Expo", agency_vendor_name: "ExpoMedia Services",
                    campaign_name: "Steel & Port Expo 2025", platform_account_ref: "EXPO-2025-19",
                    contact_person: "Vikram Singh", contact_number: "9811100404", email: "expo@expomedia.example.com",
                    target_location: "Delhi NCR", target_customer_type: "Corporate",
                    promoted_service: "ODC Movement", target_market_description: "Heavy engineering exhibitors",
                    amount_to_be_paid: 60000, payment_frequency: "One-time", payment_terms: "Completed",
                    effective_from: "2025-10-01", effective_to: "2025-12-31", payment_status: "Paid", payment_remarks: "Closed after 2025 event",
                    expected_enquiries: 20, expected_final_conversations: 6, planning_period: "Quarterly",
                    target_start_date: "2025-10-01", target_end_date: "2025-12-31",
                    responsible_employee_id: 4, responsible_department: "ODC & Project Cargo", assigned_branch_id: 3,
                    approved_by: "RAJA MANAGEMENT", internal_remarks: "Preserved for historical enquiry reference",
                    agreement_doc: null, invoice_doc: null,
                    created_by: "PREVIEW_ADMIN", created_at: "2025-10-01T10:00:00Z", updated_by: "PREVIEW_ADMIN", updated_at: "2026-01-02T10:00:00Z"
                }
            ],
            leadChannelPlanningHistory: [
                {
                    planning_id: 1, company_id: 1, channel_id: 1, planning_code: "PLN-0001", planning_month: "2026-02",
                    planned_amount: 40000, expected_enquiries: 38, expected_final_conversations: 12,
                    planning_status: "Closed", remarks: "February baseline industrial steel campaign",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-01-28T11:00:00Z"
                },
                {
                    planning_id: 2, company_id: 1, channel_id: 1, planning_code: "PLN-0002", planning_month: "2026-03",
                    planned_amount: 45000, expected_enquiries: 45, expected_final_conversations: 14,
                    planning_status: "Active", remarks: "Expanded Jamshedpur and Mumbai corridors",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-02-26T10:15:00Z"
                },
                {
                    planning_id: 3, company_id: 1, channel_id: 2, planning_code: "PLN-0003", planning_month: "2026-03",
                    planned_amount: 25000, expected_enquiries: 30, expected_final_conversations: 9,
                    planning_status: "Approved", remarks: "IndiaMART TrustSeal monthly plan",
                    created_by: "PREVIEW_ADMIN", created_at: "2026-02-27T14:20:00Z"
                }
            ],
            lookupValues: [
                { lookup_id: 1, lookup_type: "LEAD_SOURCE", lookup_value: "Direct Referral" },
                { lookup_id: 2, lookup_type: "MATERIAL", lookup_value: "Steel Coils" },
                { lookup_id: 3, lookup_type: "PACKAGING", lookup_value: "Palletized" },
                { lookup_id: 4, lookup_type: "LOAD_TYPE", lookup_value: "FTL" },
                { lookup_id: 5, lookup_type: "TRUCK_TYPE", lookup_value: "32 FT MXL" },
                { lookup_id: 6, lookup_type: "COMPANY_TYPE", lookup_value: "Private Limited Company" },
                { lookup_id: 7, lookup_type: "NATURE_OF_BUSINESS", lookup_value: "Manufacturing" }
            ],
            leadSources: [],
            leads: [],
            leadFollowups: [],
            leadAuditLog: [],
            leadFieldVisits: [],
            leadImportBatches: [],
            leadDuplicateReviews: [],
            leadBusinessProfiles: [],
            leadBusinessProfileRoutes: [],
            leadBusinessProfileAudit: [],
            customerFollowups: [],
            enquiryFollowups: [],
            nextLeadSourceId: 1,
            nextLeadId: 2,
            nextLeadFollowupId: 1,
            nextLeadAuditId: 1,
            nextLeadVisitId: 1,
            nextLeadRouteId: 1,
            nextLeadBatchId: 1,
            nextLeadDupReviewId: 1,
            nextBusinessProfileId: 1,
            nextBpRouteId: 1,
            nextBpAuditId: 1,
            nextCustomerFollowupId: 1,
            nextEnquiryFollowupId: 1,
            enqMasters: createEnqMasterSeed(),
            audit: [
                { audit_id: 1, company_id: 1, target_user_id: "1", event_type: "PREVIEW_DEMO_SESSION_STARTED", changed_by: "1", changed_at: new Date().toISOString() }
            ]
        };
    }

    const ENQ_MASTER_DEFS = {
        nature_of_goods: { pk: "nature_of_goods_id", label: "Nature of Goods Master", extra: [] },
        goods_categories: { pk: "goods_category_id", label: "Goods Category Master", extra: [] },
        physical_forms: { pk: "physical_form_id", label: "Physical Form Master", extra: [] },
        packaging_types: { pk: "packaging_type_id", label: "Packaging Type Master", extra: ["applicable_form_code"] },
        quantity_units: { pk: "quantity_unit_id", label: "Quantity Unit Master", extra: ["unit_symbol", "unit_dimension"] },
        vehicle_types: { pk: "vehicle_type_id", label: "Vehicle Type Master", extra: ["capacity_tons", "length_ft"] },
        vehicle_body_types: { pk: "vehicle_body_type_id", label: "Vehicle Body Type Master", extra: [] },
        equipment_types: { pk: "equipment_type_id", label: "Equipment Type Master", extra: [] },
        document_types: { pk: "document_type_id", label: "Document Type Master", extra: ["doc_category"] },
        payment_terms: { pk: "payment_term_id", label: "Payment Terms Master", extra: ["credit_days_default"] },
        rate_basis: { pk: "rate_basis_id", label: "Rate Basis Master", extra: [] },
        hazard_classifications: { pk: "hazard_class_id", label: "Cargo Hazard Classification Master", extra: ["un_class_code", "placard_label", "risk_level"] },
        enquiry_types: { pk: "enquiry_type_id", label: "Enquiry Type Master", extra: [] }
    };

    function createEnqMasterSeed() {
        const mk = (pk, rows) => rows.map((r, i) => ({
            [pk]: i + 1,
            company_id: null,
            status: "Active",
            created_by: "SYSTEM",
            created_at: "2026-01-01T00:00:00Z",
            modified_by: "SYSTEM",
            modified_at: "2026-01-01T00:00:00Z",
            ...r
        }));
        return {
            nature_of_goods: mk("nature_of_goods_id", [
                { master_code: "NOG-GEN", master_name: "General Cargo", description: "Standard non-specialized dry freight" },
                { master_code: "NOG-BLK", master_name: "Bulk Cargo", description: "Unpackaged loose or bulk commodities" },
                { master_code: "NOG-LIQ", master_name: "Liquid Cargo", description: "Packaged or bulk liquid commodities" },
                { master_code: "NOG-FRG", master_name: "Fragile Goods", description: "Breakable or impact-sensitive goods" },
                { master_code: "NOG-PER", master_name: "Perishable Goods", description: "Short shelf-life or agro-perishable goods" },
                { master_code: "NOG-TMP", master_name: "Temperature-Controlled Goods", description: "Reefer / insulated cold-chain cargo" },
                { master_code: "NOG-HAZ", master_name: "Hazardous Goods", description: "Dangerous or regulated hazmat cargo" },
                { master_code: "NOG-ODC", master_name: "Over-Dimensional Cargo (ODC)", description: "Heavy or oversized project cargo" },
                { master_code: "NOG-HVL", master_name: "High-Value Goods", description: "High-value insured cargo requiring escort/GPS" },
                { master_code: "NOG-BOX", master_name: "Boxed / Carton Goods", description: "Standard boxed commercial goods" },
                { master_code: "NOG-PLT", master_name: "Palletized Goods", description: "Unitized cargo on pallets" },
                { master_code: "NOG-BAG", master_name: "Bagged Goods", description: "Cargo packed in PP/jute/kraft bags" }
            ]),
            goods_categories: mk("goods_category_id", [
                { master_code: "CAT-RAW", master_name: "Industrial Raw Material", description: "Manufacturing inputs and raw feedstocks" },
                { master_code: "CAT-FIN", master_name: "Finished Goods", description: "Ready-for-sale manufactured goods" },
                { master_code: "CAT-FMCG", master_name: "FMCG & Consumer Goods", description: "Fast-moving consumer products" },
                { master_code: "CAT-STL", master_name: "Iron & Steel Products", description: "Coils, TMT bars, sheets, pipes, structural steel" },
                { master_code: "CAT-CEM", master_name: "Cement & Building Materials", description: "Cement, tiles, bricks, aggregates, sanitaryware" },
                { master_code: "CAT-CHM", master_name: "Chemicals & Solvents", description: "Industrial and specialty chemicals" },
                { master_code: "CAT-PET", master_name: "Petroleum & Lubricants", description: "Fuel, diesel, bitumen, lube oils" },
                { master_code: "CAT-PHR", master_name: "Pharmaceuticals & Healthcare", description: "Medicines, medical devices, lab supplies" },
                { master_code: "CAT-AGR", master_name: "Agriculture & Agro Products", description: "Grains, pulses, fertilizers, seeds" },
                { master_code: "CAT-ELC", master_name: "Electronics & Electricals", description: "Panels, appliances, cables, components" },
                { master_code: "CAT-AUT", master_name: "Automobile & Auto Parts", description: "OEM components, tyres, spares" },
                { master_code: "CAT-GAS", master_name: "Industrial Gases", description: "Compressed, liquefied, or cryogenic gases" },
                { master_code: "CAT-TXT", master_name: "Textiles & Garments", description: "Yarn, fabric, apparel bales" }
            ]),
            physical_forms: mk("physical_form_id", [
                { master_code: "SOLID", master_name: "Solid Goods", description: "Dry, discrete, bagged, boxed, palletized or bulk solid cargo" },
                { master_code: "PACKAGED_LIQUID", master_name: "Packaged Liquid Cargo", description: "Liquids packed in drums, jerrycans, barrels, bottles or IBC tanks" },
                { master_code: "BULK_LIQUID", master_name: "Bulk Liquid Cargo", description: "Unpackaged liquid transported in tank trucks / ISO tanks" },
                { master_code: "GASEOUS", master_name: "Gaseous Cargo", description: "Compressed, liquefied, cryogenic or dissolved gases" },
                { master_code: "SEMI_SOLID", master_name: "Semi-Solid Cargo", description: "Pastes, grease, resin, bitumen, slurry, gels or viscous cargo" }
            ]),
            packaging_types: mk("packaging_type_id", [
                { master_code: "PKG-LOOSE", master_name: "Loose / Unpackaged", applicable_form_code: "SOLID", description: "No outer packaging" },
                { master_code: "PKG-BAG", master_name: "PP / Jute / Kraft Bags", applicable_form_code: "SOLID", description: "Standard 25kg/50kg sacks or jumbo FIBC bags" },
                { master_code: "PKG-BOX", master_name: "Carton / Corrugated Boxes", applicable_form_code: "SOLID", description: "Standard cardboard/corrugated cartons" },
                { master_code: "PKG-CRT", master_name: "Wooden Crates / Cases", applicable_form_code: "SOLID", description: "Heavy-duty crated industrial goods" },
                { master_code: "PKG-PLT", master_name: "Palletized", applicable_form_code: "SOLID", description: "Wooden/plastic pallets with stretch wrap" },
                { master_code: "PKG-COIL", master_name: "Rolls / Coils / Bundles", applicable_form_code: "SOLID", description: "Strapped steel coils, paper reels or bundles" },
                { master_code: "PKG-SDRM", master_name: "Steel Drums (200L/210L)", applicable_form_code: "PACKAGED_LIQUID", description: "MS/SS drums for liquids or pastes" },
                { master_code: "PKG-PDRM", master_name: "Plastic Drums / Carboys", applicable_form_code: "PACKAGED_LIQUID", description: "HDPE drums, jerrycans and carboys" },
                { master_code: "PKG-IBC", master_name: "IBC Tank (1000L)", applicable_form_code: "PACKAGED_LIQUID", description: "Intermediate Bulk Container tote tanks" },
                { master_code: "PKG-TNK", master_name: "Bulk Tanker", applicable_form_code: "BULK_LIQUID", description: "Road tanker (SS316 / MS / lined)" },
                { master_code: "PKG-ISO", master_name: "ISO Tank Container", applicable_form_code: "BULK_LIQUID", description: "Intermodal ISO tank container" },
                { master_code: "PKG-CYL", master_name: "Pressurized Gas Cylinders", applicable_form_code: "GASEOUS", description: "High-pressure gas cylinders / cascades" },
                { master_code: "PKG-BUL", master_name: "Cryogenic / Gas Bullet Tank", applicable_form_code: "GASEOUS", description: "Bulk pressurized or vacuum-insulated bullet" },
                { master_code: "PKG-BKT", master_name: "Pails / Buckets / Tins", applicable_form_code: "SEMI_SOLID", description: "Industrial grease/paste/paint containers" }
            ]),
            quantity_units: mk("quantity_unit_id", [
                { master_code: "UOM-MT", master_name: "Metric Ton", unit_symbol: "MT", unit_dimension: "WEIGHT", description: "1000 kilograms" },
                { master_code: "UOM-KG", master_name: "Kilogram", unit_symbol: "KG", unit_dimension: "WEIGHT", description: "Standard SI mass unit" },
                { master_code: "UOM-QTL", master_name: "Quintal", unit_symbol: "QTL", unit_dimension: "WEIGHT", description: "100 kilograms" },
                { master_code: "UOM-KL", master_name: "Kilolitre", unit_symbol: "KL", unit_dimension: "VOLUME", description: "1000 litres" },
                { master_code: "UOM-LTR", master_name: "Litre", unit_symbol: "LTR", unit_dimension: "VOLUME", description: "Standard liquid volume unit" },
                { master_code: "UOM-CBM", master_name: "Cubic Meter", unit_symbol: "CBM", unit_dimension: "VOLUME", description: "Volumetric measurement in cubic meters" },
                { master_code: "UOM-CFT", master_name: "Cubic Feet", unit_symbol: "CFT", unit_dimension: "VOLUME", description: "Volumetric measurement in cubic feet" },
                { master_code: "UOM-NOS", master_name: "Pieces / Numbers", unit_symbol: "NOS", unit_dimension: "COUNT", description: "Discrete item count" },
                { master_code: "UOM-CTN", master_name: "Cartons / Boxes", unit_symbol: "CTN", unit_dimension: "COUNT", description: "Box/carton count" },
                { master_code: "UOM-BAG", master_name: "Bags", unit_symbol: "BAG", unit_dimension: "COUNT", description: "Bag/sack count" },
                { master_code: "UOM-DRM", master_name: "Drums / Barrels", unit_symbol: "DRM", unit_dimension: "COUNT", description: "Drum/barrel count" },
                { master_code: "UOM-CYL", master_name: "Cylinders", unit_symbol: "CYL", unit_dimension: "COUNT", description: "Gas cylinder count" },
                { master_code: "UOM-PLT", master_name: "Pallets", unit_symbol: "PLT", unit_dimension: "COUNT", description: "Pallet count" }
            ]),
            vehicle_types: mk("vehicle_type_id", [
                { master_code: "VEH-ACE", master_name: "Pickup / Tata Ace", capacity_tons: 1, length_ft: 7, description: "Light intra-city delivery pickup" },
                { master_code: "VEH-407", master_name: "407 / LCV", capacity_tons: 2.5, length_ft: 10, description: "Light commercial vehicle" },
                { master_code: "VEH-709", master_name: "709 / ICV", capacity_tons: 4.5, length_ft: 14, description: "Intermediate commercial vehicle" },
                { master_code: "VEH-17FT", master_name: "17 FT Truck", capacity_tons: 5, length_ft: 17, description: "Standard 17-foot carrier" },
                { master_code: "VEH-19FT", master_name: "19 FT Truck", capacity_tons: 7, length_ft: 19, description: "Standard 19-foot carrier" },
                { master_code: "VEH-20FT", master_name: "20 FT Container / Truck", capacity_tons: 9, length_ft: 20, description: "20-foot closed/open truck" },
                { master_code: "VEH-22FT", master_name: "22 FT Truck", capacity_tons: 10, length_ft: 22, description: "22-foot carrier" },
                { master_code: "VEH-32SXL", master_name: "32 FT SXL Container", capacity_tons: 7.5, length_ft: 32, description: "Single-axle 32-foot container" },
                { master_code: "VEH-32MXL", master_name: "32 FT MXL Container", capacity_tons: 15, length_ft: 32, description: "Multi-axle 32-foot container" },
                { master_code: "VEH-12W", master_name: "12-Wheeler Truck", capacity_tons: 21, length_ft: 22, description: "Heavy 12-wheel rigid truck" },
                { master_code: "VEH-14W", master_name: "14-Wheeler Truck", capacity_tons: 25, length_ft: 24, description: "Heavy 14-wheel rigid truck" },
                { master_code: "VEH-16W", master_name: "16-Wheeler Truck", capacity_tons: 28, length_ft: 26, description: "Heavy 16-wheel rigid truck" },
                { master_code: "VEH-18W", master_name: "18-Wheeler Trailer", capacity_tons: 35, length_ft: 40, description: "40-foot heavy trailer" },
                { master_code: "VEH-22W", master_name: "22-Wheeler Trailer", capacity_tons: 40, length_ft: 40, description: "High-capacity heavy trailer" },
                { master_code: "VEH-TNK", master_name: "Liquid Tanker", capacity_tons: 24, length_ft: null, description: "Dedicated bulk liquid tanker" },
                { master_code: "VEH-GTH", master_name: "Gas Bullet Tanker", capacity_tons: 18, length_ft: null, description: "Pressurized/cryogenic gas tanker" },
                { master_code: "VEH-RFR", master_name: "Reefer Truck", capacity_tons: 10, length_ft: 20, description: "Refrigerated cold-chain truck" },
                { master_code: "VEH-TIP", master_name: "Tipper / Dumper", capacity_tons: 18, length_ft: null, description: "Bulk tipping carrier" }
            ]),
            vehicle_body_types: mk("vehicle_body_type_id", [
                { master_code: "BDY-OPEN", master_name: "Open Body", description: "Standard open-top carrier" },
                { master_code: "BDY-CLOS", master_name: "Closed Body", description: "Weather-protected rigid enclosed body" },
                { master_code: "BDY-CONT", master_name: "Container Body", description: "Sealed metal container box" },
                { master_code: "BDY-HIGH", master_name: "High-Side Body", description: "Elevated side rails for bulky dry cargo" },
                { master_code: "BDY-FLAT", master_name: "Flatbed Trailer", description: "Open deck flatbed for coils/machinery/ODC" },
                { master_code: "BDY-LOWB", master_name: "Low-Bed / Semi-Low-Bed", description: "Low-clearance trailer for tall ODC" },
                { master_code: "BDY-TANK-MS", master_name: "MS Tanker Body", description: "Mild steel liquid tanker" },
                { master_code: "BDY-TANK-SS", master_name: "SS316 / Lined Tanker", description: "Stainless steel / food / chemical-grade tanker" },
                { master_code: "BDY-GAS", master_name: "Pressurized Gas Bullet", description: "UN-certified pressurized/cryogenic vessel" },
                { master_code: "BDY-RFR", master_name: "Refrigerated (Reefer)", description: "Active temperature-controlled body" },
                { master_code: "BDY-INS", master_name: "Insulated Body", description: "Passive thermal-insulated carrier" },
                { master_code: "BDY-TIP", master_name: "Tipper / Dumper Body", description: "Hydraulic rear-tipping bulk body" },
                { master_code: "BDY-CURT", master_name: "Curtain-Sider", description: "Side-loading curtain-walled body" }
            ]),
            equipment_types: mk("equipment_type_id", [
                { master_code: "EQP-FLK", master_name: "Forklift", description: "Diesel/electric pallet forklift" },
                { master_code: "EQP-HYD", master_name: "Hydra Crane", description: "Mobile pick-and-carry crane" },
                { master_code: "EQP-CRN", master_name: "Mobile / Tower Crane", description: "Heavy lift crane for ODC/coils" },
                { master_code: "EQP-PLT", master_name: "Pallet Jack / Stacker", description: "Manual or battery pallet mover" },
                { master_code: "EQP-RMP", master_name: "Loading Ramp / Dock Leveler", description: "Truck-bed dock transition ramp" },
                { master_code: "EQP-TLF", master_name: "Tail Lift", description: "Hydraulic vehicle tailgate lift" },
                { master_code: "EQP-PMP", master_name: "Chemical / Liquid Transfer Pump", description: "Bulk tanker loading/unloading pump" },
                { master_code: "EQP-CMP", master_name: "Gas Compressor / Manifold", description: "Pressurized gas unloading manifold" },
                { master_code: "EQP-CNV", master_name: "Conveyor Belt", description: "Bag/carton loading conveyor" },
                { master_code: "EQP-CHP", master_name: "Chain Pulley / Hoist", description: "Overhead manual/electric hoist" }
            ]),
            document_types: mk("document_type_id", [
                { master_code: "DOC-INV", master_name: "Tax Invoice", doc_category: "COMMERCIAL", description: "GST sales/dispatch invoice" },
                { master_code: "DOC-EWB", master_name: "E-Way Bill", doc_category: "REGULATORY", description: "GST electronic way bill" },
                { master_code: "DOC-DC", master_name: "Delivery Challan", doc_category: "COMMERCIAL", description: "Non-billing dispatch challan" },
                { master_code: "DOC-PKL", master_name: "Packing List", doc_category: "COMMERCIAL", description: "Itemized package and weight manifest" },
                { master_code: "DOC-PO", master_name: "Purchase Order / Work Order", doc_category: "COMMERCIAL", description: "Customer PO / contract authorization" },
                { master_code: "DOC-LR", master_name: "LR / Consignment Note", doc_category: "OPERATIONAL", description: "Lorry receipt / transport contract" },
                { master_code: "DOC-WB", master_name: "Weighbridge Slip", doc_category: "OPERATIONAL", description: "Gross/tare/net weight ticket" },
                { master_code: "DOC-INS", master_name: "Transit Insurance Policy", doc_category: "COMMERCIAL", description: "Marine/transit cargo insurance cover note" },
                { master_code: "DOC-MSDS", master_name: "MSDS / SDS Sheet", doc_category: "HAZMAT", description: "Material Safety Data Sheet for hazardous goods" },
                { master_code: "DOC-PESO", master_name: "PESO / Explosive License", doc_category: "HAZMAT", description: "Petroleum & Explosives Safety Org permit" },
                { master_code: "DOC-TRMC", master_name: "TREMCARD (Emergency Card)", doc_category: "HAZMAT", description: "Transport Emergency Card for hazmat driver" },
                { master_code: "DOC-CYLC", master_name: "Gas Cylinder / Tank Test Cert", doc_category: "HAZMAT", description: "Hydrotest & pressure vessel certification" },
                { master_code: "DOC-PRM", master_name: "ODC / Special Route Permit", doc_category: "REGULATORY", description: "State RTO / highway special movement permit" },
                { master_code: "DOC-FIT", master_name: "Vehicle Fitness / Hazmat Endorsement", doc_category: "REGULATORY", description: "Tanker calibration and driver endorsement" }
            ]),
            payment_terms: mk("payment_term_id", [
                { master_code: "PAY-ADV", master_name: "100% Advance", credit_days_default: 0, description: "Full freight payable before dispatch" },
                { master_code: "PAY-PADV", master_name: "Part Advance + Balance on POD", credit_days_default: 0, description: "Advance at loading, balance on proof of delivery" },
                { master_code: "PAY-TOPAY", master_name: "To Pay / On Delivery", credit_days_default: 0, description: "Collectible from consignee on delivery" },
                { master_code: "PAY-POD", master_name: "On POD Submission", credit_days_default: 0, description: "Payable upon verified POD handover" },
                { master_code: "PAY-C07", master_name: "7 Days Credit", credit_days_default: 7, description: "Net 7 days from invoice/POD" },
                { master_code: "PAY-C15", master_name: "15 Days Credit", credit_days_default: 15, description: "Net 15 days from invoice/POD" },
                { master_code: "PAY-C30", master_name: "30 Days Credit", credit_days_default: 30, description: "Net 30 days from invoice/POD" },
                { master_code: "PAY-C45", master_name: "45 Days Credit", credit_days_default: 45, description: "Net 45 days from invoice/POD" },
                { master_code: "PAY-C60", master_name: "60 Days Credit", credit_days_default: 60, description: "Net 60 days from invoice/POD" },
                { master_code: "PAY-MON", master_name: "Monthly Consolidated Billing", credit_days_default: 30, description: "Monthly settlement cycle" }
            ]),
            rate_basis: mk("rate_basis_id", [
                { master_code: "RB-TRIP", master_name: "Per Trip / FTL", description: "Fixed rate per full vehicle trip" },
                { master_code: "RB-MT", master_name: "Per Metric Ton (MT)", description: "Rate multiplied by actual/charged MT" },
                { master_code: "RB-KG", master_name: "Per Kilogram (KG)", description: "Rate multiplied by chargeable KG" },
                { master_code: "RB-KM", master_name: "Per Kilometer (KM)", description: "Distance-based freight rate" },
                { master_code: "RB-KL", master_name: "Per Kilolitre (KL)", description: "Bulk liquid volume freight rate" },
                { master_code: "RB-LTR", master_name: "Per Litre", description: "Liquid litre-based freight rate" },
                { master_code: "RB-CBM", master_name: "Per Cubic Meter (CBM)", description: "Volumetric freight basis" },
                { master_code: "RB-CFT", master_name: "Per Cubic Feet (CFT)", description: "CFT volume freight basis" },
                { master_code: "RB-CYL", master_name: "Per Cylinder", description: "Rate per gas cylinder moved" },
                { master_code: "RB-MON", master_name: "Monthly Fixed Contract", description: "Dedicated vehicle monthly retainer" },
                { master_code: "RB-LUMP", master_name: "Lump Sum", description: "Single negotiated project freight" }
            ]),
            hazard_classifications: mk("hazard_class_id", [
                { master_code: "HZ-1", master_name: "Class 1 · Explosives", un_class_code: "1", placard_label: "EXPLOSIVE", risk_level: "CRITICAL", description: "Mass explosion, projection or fire hazard substances" },
                { master_code: "HZ-2.1", master_name: "Class 2.1 · Flammable Gas", un_class_code: "2.1", placard_label: "FLAMMABLE GAS", risk_level: "CRITICAL", description: "LPG, propane, hydrogen, acetylene" },
                { master_code: "HZ-2.2", master_name: "Class 2.2 · Non-Flammable Compressed Gas", un_class_code: "2.2", placard_label: "NON-FLAMMABLE GAS", risk_level: "MEDIUM", description: "Nitrogen, oxygen, CO2, argon" },
                { master_code: "HZ-2.3", master_name: "Class 2.3 · Toxic Gas", un_class_code: "2.3", placard_label: "TOXIC GAS", risk_level: "CRITICAL", description: "Chlorine, ammonia, toxic compressed gases" },
                { master_code: "HZ-3", master_name: "Class 3 · Flammable Liquids", un_class_code: "3", placard_label: "FLAMMABLE LIQUID", risk_level: "HIGH", description: "Petrol, diesel, solvents, paints, ethanol" },
                { master_code: "HZ-4.1", master_name: "Class 4.1 · Flammable Solids", un_class_code: "4.1", placard_label: "FLAMMABLE SOLID", risk_level: "HIGH", description: "Self-reactive solids and desensitized explosives" },
                { master_code: "HZ-4.2", master_name: "Class 4.2 · Spontaneously Combustible", un_class_code: "4.2", placard_label: "SPONTANEOUSLY COMBUSTIBLE", risk_level: "CRITICAL", description: "Pyrophoric or self-heating materials" },
                { master_code: "HZ-4.3", master_name: "Class 4.3 · Dangerous When Wet", un_class_code: "4.3", placard_label: "DANGEROUS WHEN WET", risk_level: "CRITICAL", description: "Materials emitting flammable gas in contact with water" },
                { master_code: "HZ-5.1", master_name: "Class 5.1 · Oxidizing Substances", un_class_code: "5.1", placard_label: "OXIDIZER", risk_level: "HIGH", description: "Nitrates, peroxides, oxygen-releasing agents" },
                { master_code: "HZ-5.2", master_name: "Class 5.2 · Organic Peroxides", un_class_code: "5.2", placard_label: "ORGANIC PEROXIDE", risk_level: "CRITICAL", description: "Thermally unstable oxidizing compounds" },
                { master_code: "HZ-6.1", master_name: "Class 6.1 · Toxic / Poisonous Substances", un_class_code: "6.1", placard_label: "TOXIC", risk_level: "CRITICAL", description: "Pesticides, industrial poisons, cyanides" },
                { master_code: "HZ-6.2", master_name: "Class 6.2 · Infectious Substances", un_class_code: "6.2", placard_label: "INFECTIOUS SUBSTANCE", risk_level: "HIGH", description: "Bio-medical or pathogen-containing materials" },
                { master_code: "HZ-7", master_name: "Class 7 · Radioactive Material", un_class_code: "7", placard_label: "RADIOACTIVE", risk_level: "CRITICAL", description: "Ionizing radiation sources requiring AERB permits" },
                { master_code: "HZ-8", master_name: "Class 8 · Corrosive Substances", un_class_code: "8", placard_label: "CORROSIVE", risk_level: "HIGH", description: "Acids, alkalis, batteries, caustic soda" },
                { master_code: "HZ-9", master_name: "Class 9 · Miscellaneous Dangerous Goods", un_class_code: "9", placard_label: "MISCELLANEOUS DG", risk_level: "MEDIUM", description: "Lithium batteries, dry ice, environmentally hazardous goods" }
            ]),
            enquiry_types: mk("enquiry_type_id", [
                { master_code: "ENQ-SPOT", master_name: "Spot", description: "One-time ad-hoc shipment enquiry" },
                { master_code: "ENQ-REG", master_name: "Regular", description: "Recurring scheduled dispatch requirement" },
                { master_code: "ENQ-CONT", master_name: "Contract", description: "Annual or fixed-term freight contract" },
                { master_code: "ENQ-PROJ", master_name: "Project", description: "Multi-trip project / ODC movement" },
                { master_code: "ENQ-TRIAL", master_name: "Trial", description: "Pilot or trial lane evaluation" },
                { master_code: "ENQ-TEND", master_name: "Tender", description: "Formal RFQ / bidding / tender submission" }
            ])
        };
    }

    let memoryStore = null;
    function loadStore() {
        if (memoryStore) return memoryStore;
        try {
            const raw = localStorage.getItem(DEMO_STORE_KEY);
            if (raw) {
                memoryStore = JSON.parse(raw);
                const seed = createInitialStore();
                if (!Array.isArray(memoryStore.cstCustomers)) memoryStore.cstCustomers = seed.cstCustomers;
                if (!Array.isArray(memoryStore.cstEnquiries)) memoryStore.cstEnquiries = seed.cstEnquiries;
                if (!Array.isArray(memoryStore.employees)) memoryStore.employees = seed.employees;
                if (!Array.isArray(memoryStore.leadChannels)) memoryStore.leadChannels = seed.leadChannels;
                if (!Array.isArray(memoryStore.leadChannelPlanningHistory)) memoryStore.leadChannelPlanningHistory = seed.leadChannelPlanningHistory;
                if (!Array.isArray(memoryStore.customerDocTypes)) memoryStore.customerDocTypes = seed.customerDocTypes;
                if (!Array.isArray(memoryStore.customerDocuments)) memoryStore.customerDocuments = seed.customerDocuments;
                if (!memoryStore.nextCstCustomerId) memoryStore.nextCstCustomerId = seed.nextCstCustomerId;
                if (!memoryStore.nextCstEnquiryId) memoryStore.nextCstEnquiryId = seed.nextCstEnquiryId;
                if (!memoryStore.nextEmployeeId) memoryStore.nextEmployeeId = seed.nextEmployeeId;
                if (!memoryStore.nextLeadChannelId) memoryStore.nextLeadChannelId = seed.nextLeadChannelId;
                if (!memoryStore.nextPlanningId) memoryStore.nextPlanningId = seed.nextPlanningId;
                if (!memoryStore.nextCstDocId) memoryStore.nextCstDocId = seed.nextCstDocId;
                if (!memoryStore.nextDocTypeId) memoryStore.nextDocTypeId = seed.nextDocTypeId;
                if (!Array.isArray(memoryStore.leadSources)) memoryStore.leadSources = seed.leadSources;
                if (!Array.isArray(memoryStore.leads)) memoryStore.leads = seed.leads;
                if (!Array.isArray(memoryStore.leadFollowups)) memoryStore.leadFollowups = seed.leadFollowups;
                if (!Array.isArray(memoryStore.leadAuditLog)) memoryStore.leadAuditLog = [];
                if (!Array.isArray(memoryStore.leadFieldVisits)) memoryStore.leadFieldVisits = [];
                if (!Array.isArray(memoryStore.leadImportBatches)) memoryStore.leadImportBatches = seed.leadImportBatches;
                if (!Array.isArray(memoryStore.leadDuplicateReviews)) memoryStore.leadDuplicateReviews = seed.leadDuplicateReviews;
                if (!Array.isArray(memoryStore.leadBusinessProfiles)) memoryStore.leadBusinessProfiles = [];
                if (!Array.isArray(memoryStore.leadBusinessProfileRoutes)) memoryStore.leadBusinessProfileRoutes = [];
                if (!Array.isArray(memoryStore.leadBusinessProfileAudit)) memoryStore.leadBusinessProfileAudit = [];
                if (!Array.isArray(memoryStore.customerFollowups)) memoryStore.customerFollowups = [];
                if (!Array.isArray(memoryStore.enquiryFollowups)) memoryStore.enquiryFollowups = [];
                if (!memoryStore.nextLeadSourceId) memoryStore.nextLeadSourceId = seed.nextLeadSourceId;
                if (!memoryStore.nextLeadId) memoryStore.nextLeadId = seed.nextLeadId;
                if (!memoryStore.nextLeadFollowupId) memoryStore.nextLeadFollowupId = seed.nextLeadFollowupId;
                if (!memoryStore.nextLeadAuditId) memoryStore.nextLeadAuditId = 1;
                if (!memoryStore.nextLeadVisitId) memoryStore.nextLeadVisitId = 1;
                if (!memoryStore.nextLeadRouteId) memoryStore.nextLeadRouteId = 1;
                if (!memoryStore.nextLeadBatchId) memoryStore.nextLeadBatchId = seed.nextLeadBatchId;
                if (!memoryStore.nextLeadDupReviewId) memoryStore.nextLeadDupReviewId = seed.nextLeadDupReviewId;
                if (!memoryStore.nextBusinessProfileId) memoryStore.nextBusinessProfileId = 1;
                if (!memoryStore.nextBpRouteId) memoryStore.nextBpRouteId = 1;
                if (!memoryStore.nextBpAuditId) memoryStore.nextBpAuditId = 1;
                if (!memoryStore.nextCustomerFollowupId) memoryStore.nextCustomerFollowupId = 1;
                if (!memoryStore.nextEnquiryFollowupId) memoryStore.nextEnquiryFollowupId = 1;
                if (!memoryStore.enqMasters || typeof memoryStore.enqMasters !== "object") {
                    memoryStore.enqMasters = createEnqMasterSeed();
                } else {
                    const seeded = createEnqMasterSeed();
                    for (const k of Object.keys(ENQ_MASTER_DEFS)) {
                        if (!Array.isArray(memoryStore.enqMasters[k]) || !memoryStore.enqMasters[k].length) {
                            memoryStore.enqMasters[k] = seeded[k];
                        }
                    }
                }
                return memoryStore;
            }
        } catch {}
        memoryStore = createInitialStore();
        saveStore(memoryStore);
        return memoryStore;
    }

    function saveStore(store) {
        memoryStore = store;
        try {
            localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(store));
        } catch {}
    }

    function jsonResponse(status, payload) {
        return new Response(JSON.stringify(payload), {
            status,
            headers: { "Content-Type": "application/json; charset=utf-8" }
        });
    }

    function isDemoActive() {
        if (window.__erpPreviewDemoActive) return true;
        try {
            return localStorage.getItem(DEMO_FLAG_KEY) === "1";
        } catch {
            return false;
        }
    }

    function setDemoActive(active) {
        window.__erpPreviewDemoActive = Boolean(active);
        try {
            if (active) localStorage.setItem(DEMO_FLAG_KEY, "1");
            else localStorage.removeItem(DEMO_FLAG_KEY);
        } catch {}
    }

    function parseBody(init) {
        if (!init || !init.body) return {};
        if (typeof init.body === "string") {
            try { return JSON.parse(init.body); } catch { return {}; }
        }
        return {};
    }

    function buildSecurityPayload(cid) {
        const permissions = resourceActions.map(([resource_code, action_code]) => {
            const res = resourcesCatalog.find(r => r.resource_code === resource_code);
            return {
                module_code: res.module_code,
                module_name: res.module_name,
                resource_code,
                resource_name: res.resource_name,
                action_code,
                action_name: action_code,
                is_allowed: true
            };
        });
        const fields = {
            MST_BRANCH: Object.fromEntries(branchFields.map(k => [k, { can_view: true, can_edit: true }])),
            MST_CUSTOMER: Object.fromEntries(customerFields.map(k => [k, { can_view: true, can_edit: true }]))
        };
        return { companyId: cid, isSuperAdmin: true, permissions, fields };
    }

    function formatBranchForList(store, b) {
        const c = store.companies.find(x => x.company_id === b.company_id);
        return {
            branch_id: b.branch_id,
            branch_code: b.branch_code,
            branch_name: b.branch_name,
            billing_name: b.uses_company_billing_name ? (c?.trade_display_name || c?.company_legal_name || b.billing_name) : b.billing_name,
            city: b.uses_company_address ? (c?.registered_city || b.city) : b.city,
            state: b.uses_company_address ? (c?.registered_state || b.state) : b.state,
            is_default: b.is_default,
            is_active: b.is_active,
            uses_company_address: b.uses_company_address,
            uses_company_billing_name: b.uses_company_billing_name,
            uses_company_contact: b.uses_company_contact
        };
    }

    async function handleDemoApi(urlStr, init) {
        const parsed = new URL(urlStr, window.location.origin);
        const urlPath = parsed.pathname;
        const method = String(init?.method || "GET").toUpperCase();
        const store = loadStore();

        if (method === "GET" && urlPath === "/api/preview-status") {
            return jsonResponse(200, { success: true, previewDemoAvailable: true });
        }

        if (method === "POST" && urlPath === "/api/auth/preview-demo") {
            setDemoActive(true);
            return jsonResponse(200, { success: true, user: DEMO_USER });
        }

        if (method === "POST" && urlPath === "/api/auth/logout") {
            setDemoActive(false);
            store.activeCompanyId = null;
            store.activeBranchId = null;
            saveStore(store);
            return jsonResponse(200, { success: true });
        }

        if (method === "POST" && urlPath === "/api/auth/login") {
            return jsonResponse(401, {
                success: false,
                message: "Database API unavailable in preview. Use PREVIEW BYPASS / DEMO MODE."
            });
        }

        if (method === "GET" && urlPath === "/api/business-types") {
            return jsonResponse(200, { success: true, businessTypes });
        }

        if (method === "GET" && urlPath === "/api/companies") {
            return jsonResponse(200, {
                success: true,
                companies: store.companies.map(c => ({
                    company_id: c.company_id,
                    company_legal_name: c.company_legal_name,
                    trade_display_name: c.trade_display_name,
                    business_type: c.business_type,
                    pan: c.pan,
                    gstin: c.gstin,
                    registered_city: c.registered_city,
                    registered_state: c.registered_state,
                    official_email: c.official_email,
                    official_contact_number: c.official_contact_number,
                    can_view: true,
                    can_edit: true
                }))
            });
        }

        const companyMatch = urlPath.match(/^\/api\/company\/(\d+)$/);
        if (method === "GET" && companyMatch) {
            const id = Number(companyMatch[1]);
            const c = store.companies.find(x => x.company_id === id);
            return c
                ? jsonResponse(200, { success: true, company: c })
                : jsonResponse(404, { success: false, message: "COMPANY NOT FOUND" });
        }

        if (method === "POST" && urlPath === "/api/company") {
            const d = parseBody(init);
            const cid = store.nextCompanyId++;
            const company = {
                company_id: cid,
                company_legal_name: String(d.companyLegalName || "").trim(),
                trade_display_name: d.companyDisplayName || null,
                business_constitution: d.companyConstitution,
                business_type: d.companyBusinessType,
                commencement_date: d.companyStartDate || null,
                cin_llpin: d.companyCIN || null,
                pan: String(d.companyPAN || "").trim().toUpperCase(),
                tan: d.companyTAN || null,
                gstin: d.companyGSTIN || null,
                gst_registration_type: d.companyGSTType || null,
                gst_registration_date: d.companyGSTDate || null,
                msme_udyam_number: d.companyMSME || null,
                iec_code: d.companyIEC || null,
                registered_address_line1: d.registeredAddress1,
                registered_address_line2: d.registeredAddress2 || null,
                registered_pin: d.registeredPIN,
                registered_city: d.registeredCity,
                registered_state: d.registeredState,
                registered_country: d.registeredCountry || "India",
                communication_address_line1: d.communicationAddress1 || null,
                communication_address_line2: d.communicationAddress2 || null,
                communication_pin: d.communicationPIN || null,
                communication_city: d.communicationCity || null,
                communication_state: d.communicationState || null,
                communication_country: d.communicationCountry || "India",
                official_contact_number: d.companyContact,
                official_email: d.companyEmail,
                company_website: d.companyWebsite || null
            };
            store.companies.unshift(company);
            const bid = store.nextBranchId++;
            store.branches.push({
                branch_id: bid,
                company_id: cid,
                branch_code: "BR-" + String(bid).padStart(4, "0"),
                branch_name: "Head Office",
                billing_name: company.trade_display_name || company.company_legal_name,
                address_line1: company.registered_address_line1,
                address_line2: company.registered_address_line2,
                pincode: company.registered_pin,
                city: company.registered_city,
                state: company.registered_state,
                country: company.registered_country,
                contact_number: company.official_contact_number,
                email: company.official_email,
                is_default: true,
                is_active: true,
                uses_company_address: true,
                uses_company_billing_name: true,
                uses_company_contact: true
            });
            saveStore(store);
            return jsonResponse(201, { success: true, message: "Company saved!", company: { company_id: cid, company_legal_name: company.company_legal_name } });
        }

        if (method === "POST" && urlPath === "/api/company/update") {
            const d = parseBody(init);
            const id = Number(d.companyId);
            const c = store.companies.find(x => x.company_id === id);
            if (!c) return jsonResponse(404, { success: false, message: "COMPANY NOT FOUND" });
            Object.assign(c, {
                company_legal_name: String(d.companyLegalName || "").trim(),
                trade_display_name: d.companyDisplayName || null,
                business_constitution: d.companyConstitution,
                business_type: d.companyBusinessType,
                commencement_date: d.companyStartDate || null,
                cin_llpin: d.companyCIN || null,
                pan: String(d.companyPAN || "").trim().toUpperCase(),
                tan: d.companyTAN || null,
                gstin: d.companyGSTIN || null,
                gst_registration_type: d.companyGSTType || null,
                gst_registration_date: d.companyGSTDate || null,
                msme_udyam_number: d.companyMSME || null,
                iec_code: d.companyIEC || null,
                registered_address_line1: String(d.registeredAddress1 || "").trim(),
                registered_address_line2: d.registeredAddress2 || null,
                registered_pin: String(d.registeredPIN || "").trim(),
                registered_city: String(d.registeredCity || "").trim(),
                registered_state: String(d.registeredState || "").trim(),
                registered_country: d.registeredCountry || "India",
                communication_address_line1: d.communicationAddress1 || null,
                communication_address_line2: d.communicationAddress2 || null,
                communication_pin: d.communicationPIN || null,
                communication_city: d.communicationCity || null,
                communication_state: d.communicationState || null,
                communication_country: d.communicationCountry || "India",
                official_contact_number: String(d.companyContact || "").trim(),
                official_email: String(d.companyEmail || "").trim(),
                company_website: d.companyWebsite || null
            });
            saveStore(store);
            return jsonResponse(200, { success: true, message: "Company updated!", company: c });
        }

        if (method === "POST" && urlPath === "/api/auth/select-company") {
            const d = parseBody(init);
            const cid = Number(d.companyId);
            const c = store.companies.find(x => x.company_id === cid);
            if (!c) return jsonResponse(404, { success: false, message: "COMPANY NOT FOUND" });
            store.activeCompanyId = cid;
            const companyBranches = store.branches.filter(b => b.company_id === cid && b.is_active);
            const def = companyBranches.find(b => b.is_default) || companyBranches[0];
            store.activeBranchId = def ? def.branch_id : null;
            saveStore(store);
            return jsonResponse(200, {
                success: true,
                company: {
                    company_id: c.company_id,
                    company_legal_name: c.company_legal_name,
                    trade_display_name: c.trade_display_name,
                    business_type: c.business_type
                },
                permissions: buildSecurityPayload(cid).permissions,
                isSuperAdmin: true
            });
        }

        const currentCid = Number(store.activeCompanyId || document.documentElement.dataset.activeCompanyId || 1);

        if (method === "GET" && urlPath === "/api/security/me") {
            return jsonResponse(200, { success: true, ...buildSecurityPayload(currentCid) });
        }

        if (method === "GET" && urlPath === "/api/branches") {
            const list = store.branches.filter(b => b.company_id === currentCid).map(b => formatBranchForList(store, b));
            const assignableUsers = store.users.filter(u => !u.is_super_admin).map(u => ({ user_id: u.user_id, full_name: u.full_name, username: u.username }));
            const userAccess = store.userBranchAccess.filter(x => x.company_id === currentCid).map(x => ({ branch_id: x.branch_id, user_id: x.user_id }));
            return jsonResponse(200, { success: true, branches: list, assignableUsers, userAccess });
        }

        const branchMatch = urlPath.match(/^\/api\/branches\/(\d+)$/);
        if (method === "GET" && branchMatch) {
            const bid = Number(branchMatch[1]);
            const b = store.branches.find(x => x.company_id === currentCid && x.branch_id === bid);
            return b
                ? jsonResponse(200, { success: true, branch: b })
                : jsonResponse(404, { success: false, message: "BRANCH NOT FOUND" });
        }

        if (method === "POST" && urlPath === "/api/branches/create") {
            const c = store.companies.find(x => x.company_id === currentCid);
            if (!c) return jsonResponse(404, { success: false, message: "COMPANY NOT FOUND" });
            const d = parseBody(init);
            const name = String(d.branchName || "").trim();
            if (!name) return jsonResponse(400, { success: false, message: "VALID BRANCH NAME REQUIRED" });
            const useCompanyAddress = d.useCompanyAddress !== false;
            const billingInput = String(d.billingName || "").trim();
            const phoneInput = String(d.contactNumber || "").trim();
            const emailInput = String(d.email || "").trim();
            const bid = store.nextBranchId++;
            const branch = {
                branch_id: bid,
                company_id: currentCid,
                branch_code: "BR-" + String(bid).padStart(4, "0"),
                branch_name: name,
                billing_name: billingInput || c.trade_display_name || c.company_legal_name,
                address_line1: useCompanyAddress ? c.registered_address_line1 : String(d.addressLine1 || "").trim(),
                address_line2: useCompanyAddress ? c.registered_address_line2 : (String(d.addressLine2 || "").trim() || null),
                pincode: useCompanyAddress ? c.registered_pin : (String(d.pincode || "").trim() || null),
                city: useCompanyAddress ? c.registered_city : String(d.city || "").trim(),
                state: useCompanyAddress ? c.registered_state : String(d.state || "").trim(),
                country: useCompanyAddress ? (c.registered_country || "India") : (String(d.country || "India").trim()),
                contact_number: phoneInput || c.official_contact_number || null,
                email: emailInput || c.official_email || null,
                is_default: false,
                is_active: true,
                uses_company_address: useCompanyAddress,
                uses_company_billing_name: !billingInput,
                uses_company_contact: !phoneInput && !emailInput
            };
            store.branches.push(branch);
            if (Array.isArray(d.userIds)) {
                for (const uid of new Set(d.userIds.map(String))) {
                    store.userBranchAccess.push({ company_id: currentCid, branch_id: bid, user_id: uid });
                }
            }
            saveStore(store);
            return jsonResponse(201, { success: true, branch });
        }

        if (method === "POST" && urlPath === "/api/branches/update") {
            const c = store.companies.find(x => x.company_id === currentCid);
            const d = parseBody(init);
            const bid = Number(d.branchId);
            const b = store.branches.find(x => x.company_id === currentCid && x.branch_id === bid);
            if (!b || !c) return jsonResponse(404, { success: false, message: "BRANCH NOT FOUND" });
            const useCompanyAddress = d.useCompanyAddress !== false;
            const billingInput = String(d.billingName || "").trim();
            const phoneInput = String(d.contactNumber || "").trim();
            const emailInput = String(d.email || "").trim();
            if (!b.is_default && d.branchName) b.branch_name = String(d.branchName).trim();
            b.billing_name = billingInput || c.trade_display_name || c.company_legal_name;
            b.address_line1 = useCompanyAddress ? c.registered_address_line1 : String(d.addressLine1 || "").trim();
            b.address_line2 = useCompanyAddress ? c.registered_address_line2 : (String(d.addressLine2 || "").trim() || null);
            b.pincode = useCompanyAddress ? c.registered_pin : (String(d.pincode || "").trim() || null);
            b.city = useCompanyAddress ? c.registered_city : String(d.city || "").trim();
            b.state = useCompanyAddress ? c.registered_state : String(d.state || "").trim();
            b.country = useCompanyAddress ? (c.registered_country || "India") : (String(d.country || "India").trim());
            b.contact_number = phoneInput || c.official_contact_number || null;
            b.email = emailInput || c.official_email || null;
            b.uses_company_address = useCompanyAddress;
            b.uses_company_billing_name = !billingInput;
            b.uses_company_contact = !phoneInput && !emailInput;
            saveStore(store);
            return jsonResponse(200, { success: true, branch: b });
        }

        if (method === "POST" && urlPath === "/api/branches/assign") {
            const d = parseBody(init);
            const bid = Number(d.branchId);
            const ids = [...new Set((d.userIds || []).map(String))];
            store.userBranchAccess = store.userBranchAccess.filter(x => !(x.company_id === currentCid && x.branch_id === bid));
            for (const uid of ids) store.userBranchAccess.push({ company_id: currentCid, branch_id: bid, user_id: uid });
            saveStore(store);
            return jsonResponse(200, { success: true, assignedUserCount: ids.length });
        }

        if (method === "GET" && urlPath === "/api/branch/context") {
            const list = store.branches.filter(b => b.company_id === currentCid && b.is_active).map(b => formatBranchForList(store, b));
            const active = list.find(b => String(b.branch_id) === String(store.activeBranchId)) || list.find(b => b.is_default) || list[0] || null;
            if (active) store.activeBranchId = active.branch_id;
            saveStore(store);
            return jsonResponse(200, {
                success: true,
                companyId: currentCid,
                activeBranch: active,
                branches: list,
                assignableUsers: store.users.filter(u => !u.is_super_admin)
            });
        }

        if (method === "POST" && urlPath === "/api/branch/select") {
            const d = parseBody(init);
            const bid = Number(d.branchId);
            const b = store.branches.find(x => x.company_id === currentCid && x.branch_id === bid);
            if (!b) return jsonResponse(404, { success: false, message: "BRANCH NOT FOUND" });
            store.activeBranchId = bid;
            saveStore(store);
            return jsonResponse(200, { success: true, branch: formatBranchForList(store, b) });
        }

        if (method === "GET" && urlPath.startsWith("/api/financial-years/")) {
            return jsonResponse(200, {
                success: true,
                years: [
                    { id: 1, financial_year: "2026-27", start_date: "2026-04-01", end_date: "2027-03-31", status: "OPEN", is_current: true },
                    { id: 2, financial_year: "2025-26", start_date: "2025-04-01", end_date: "2026-03-31", status: "CLOSED", is_current: false }
                ]
            });
        }

        if (method === "GET" && urlPath === "/api/customer-master") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const list = store.customers
                .filter(c => c.company_id === currentCid && (!q || [c.customer_name, c.customer_code, c.pan, c.gstin].some(v => String(v || "").toLowerCase().includes(q))))
                .map(c => {
                    const b = store.branches.find(x => x.branch_id === c.branch_id);
                    return { ...c, branch_code: b?.branch_code || "", branch_name: b?.branch_name || "" };
                });
            return jsonResponse(200, { success: true, customers: list, limit: 100 });
        }

        const custMatch = urlPath.match(/^\/api\/customer-master\/(\d+)$/);
        if (method === "GET" && custMatch) {
            const id = Number(custMatch[1]);
            const c = store.customers.find(x => x.customer_id === id && x.company_id === currentCid);
            if (!c) return jsonResponse(404, { success: false, message: "CUSTOMER NOT FOUND" });
            return jsonResponse(200, {
                success: true,
                customer: c,
                contacts: [],
                addresses: [],
                gstRegistrations: [],
                completeness: { scope: "BASIC_PROFILE_ONLY", total: 3, completed: 3, percentage: 100, pending: [] }
            });
        }

        if (method === "POST" && urlPath === "/api/customer-master/save") {
            const d = parseBody(init);
            if (!d.customer_name || !String(d.customer_name).trim()) {
                return jsonResponse(400, { success: false, message: "CUSTOMER NAME REQUIRED" });
            }
            let saved;
            if (d.customer_id) {
                saved = store.customers.find(x => x.customer_id === Number(d.customer_id) && x.company_id === currentCid);
                if (!saved) return jsonResponse(404, { success: false, message: "CUSTOMER NOT FOUND" });
                Object.assign(saved, d);
            } else {
                const id = store.nextCustomerId++;
                saved = {
                    ...d,
                    customer_id: id,
                    company_id: currentCid,
                    branch_id: store.activeBranchId || 1,
                    created_branch_id: store.activeBranchId || 1,
                    customer_code: "CUS-" + String(id).padStart(6, "0"),
                    customer_status: "ACTIVE"
                };
                store.customers.push(saved);
            }
            saveStore(store);
            return jsonResponse(d.customer_id ? 200 : 201, {
                success: true,
                customer: saved,
                contacts: [],
                addresses: [],
                gstRegistrations: [],
                completeness: { scope: "BASIC_PROFILE_ONLY", total: 3, completed: 3, percentage: 100, pending: [] }
            });
        }

        if (method === "GET" && urlPath === "/api/enquiry/customers") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const list = store.customers.filter(c => c.company_id === currentCid && (!q || String(c.customer_name || "").toLowerCase().includes(q)));
            return jsonResponse(200, { success: true, customers: list });
        }

        if (method === "POST" && urlPath === "/api/enquiry") {
            const d = parseBody(init);
            const id = store.nextEnquiryId++;
            const now = new Date().toISOString();
            store.enquiries.unshift({ enquiry_id: id, enquiry_datetime: now, ...d });
            saveStore(store);
            return jsonResponse(201, { success: true, message: "ENQUIRY SAVED", enquiryId: id, enquiryDateTime: now, customerId: d.customerId || 1 });
        }

        if (method === "GET" && urlPath.startsWith("/api/enquiries/")) {
            return jsonResponse(200, { success: true, enquiries: store.enquiries });
        }

        function resolveDefaultBranchForCompany(cidVal) {
            const active = store.activeBranchId
                ? store.branches.find(b => b.company_id === cidVal && b.branch_id === Number(store.activeBranchId))
                : null;
            if (active) return active;
            return store.branches.find(b => b.company_id === cidVal && b.is_default)
                || store.branches.find(b => b.company_id === cidVal && b.is_active)
                || store.branches.find(b => b.company_id === cidVal)
                || null;
        }

        function nextYearSeqCode(items, cidVal, field, prefix) {
            const yr = new Date().getFullYear();
            let maxSeq = 0;
            (items || []).forEach(it => {
                if (Number(it.company_id) !== Number(cidVal)) return;
                const m = String(it[field] || "").match(/([0-9]+)$/);
                if (m) maxSeq = Math.max(maxSeq, Number(m[1]) || 0);
            });
            return `${prefix}-${yr}-${String(maxSeq + 1).padStart(4, "0")}`;
        }

        function formatBranchAssignmentLabel(b) {
            if (!b) return "";
            const fmt = formatBranchForList(store, b);
            const code = fmt.branch_code || ("BR-" + String(fmt.branch_id).padStart(4, "0"));
            const cityState = [fmt.city, fmt.state].filter(Boolean).join(", ");
            const kind = fmt.is_default ? "HEAD OFFICE" : "BRANCH";
            return [code, fmt.branch_name, cityState, kind].filter(Boolean).join(" | ") + (fmt.is_active === false ? " (INACTIVE)" : "");
        }

        const PREVIEW_STD_LABELS = {
            pan: "PAN", gstin: "GSTIN", tan: "TAN", cin_llpin: "CIN / LLPIN",
            address_proof: "Address Proof", udyam: "Udyam Registration",
            iec: "IEC Number", epfo: "EPFO", esic: "ESIC", master_agreement: "Master Agreement"
        };

        function upsertPreviewDoc(companyId, customerId, { docCategory, docKey, docName, docType, docNumber, applicable, isMandatory, attachment, verificationStatus, checkerRemark, actor }) {
            let doc = store.customerDocuments.find(x => x.company_id === companyId && x.customer_id === customerId && x.doc_category === docCategory && x.doc_key === docKey);
            const now = new Date().toISOString();
            if (!doc) {
                doc = {
                    document_id: store.nextCstDocId++,
                    company_id: companyId,
                    customer_id: customerId,
                    doc_category: docCategory,
                    doc_key: docKey,
                    uploaded_at: now,
                    uploaded_by: actor
                };
                store.customerDocuments.push(doc);
            }
            const nextDataUrl = attachment?.dataUrl || doc.file_data_url || null;
            Object.assign(doc, {
                doc_name: docName || doc.doc_name || docKey,
                doc_type: docType ?? doc.doc_type ?? null,
                doc_number: docNumber ?? doc.doc_number ?? null,
                applicable: applicable !== undefined ? Boolean(applicable) : true,
                is_mandatory: isMandatory !== undefined ? Boolean(isMandatory) : Boolean(doc.is_mandatory),
                file_name: attachment ? (attachment.name || doc.file_name || "document") : (doc.file_name || null),
                mime_type: attachment ? (attachment.type || doc.mime_type || "application/octet-stream") : (doc.mime_type || null),
                file_size: attachment ? (Number(attachment.size) || doc.file_size || 0) : (doc.file_size || null),
                file_data_url: nextDataUrl,
                verification_status: verificationStatus || doc.verification_status || "Pending",
                checker_remark: checkerRemark !== undefined ? checkerRemark : (doc.checker_remark || null),
                updated_at: now
            });
            doc.has_file = Boolean(doc.file_data_url);
            doc.file_url = doc.has_file ? `/api/cst/documents/${doc.document_id}/download` : null;
            return doc;
        }

        function syncPreviewCustomerDocs(c, actor) {
            const kyc = c.kyc_documents || {};
            Object.keys(PREVIEW_STD_LABELS).forEach(key => {
                const item = kyc[key];
                if (!item || !item.applicable) {
                    store.customerDocuments = store.customerDocuments.filter(x => !(x.company_id === c.company_id && x.customer_id === c.customer_id && x.doc_category === "standard" && x.doc_key === key));
                    return;
                }
                const savedDoc = upsertPreviewDoc(c.company_id, c.customer_id, {
                    docCategory: "standard", docKey: key, docName: PREVIEW_STD_LABELS[key],
                    docType: "Standard Statutory", docNumber: item.docNumber || "", applicable: true, isMandatory: key === "pan",
                    attachment: item.attachment, verificationStatus: item.verificationStatus || "Pending",
                    checkerRemark: item.checkerRemark || "", actor
                });
                if (item.attachment && savedDoc.has_file) {
                    item.attachment = { ...item.attachment, document_id: savedDoc.document_id, file_url: savedDoc.file_url };
                }
            });
            if (!c.bank_details?.applicable) {
                store.customerDocuments = store.customerDocuments.filter(x => !(x.company_id === c.company_id && x.customer_id === c.customer_id && x.doc_category === "bank_cheque"));
            } else {
                const savedChq = upsertPreviewDoc(c.company_id, c.customer_id, {
                    docCategory: "bank_cheque", docKey: "cancelled_cheque", docName: "Bank Cancelled Cheque",
                    docType: c.bank_details.bankName || "Bank Compliance", docNumber: c.bank_details.accountNumber || "",
                    applicable: true, attachment: c.bank_details.cancelledCheque,
                    verificationStatus: c.bank_details.verificationStatus || "Pending", checkerRemark: c.bank_details.checkerRemark || "", actor
                });
                if (c.bank_details.cancelledCheque && savedChq.has_file) {
                    c.bank_details.cancelledCheque = { ...c.bank_details.cancelledCheque, document_id: savedChq.document_id, file_url: savedChq.file_url };
                }
            }
            const others = Array.isArray(c.other_documents) ? c.other_documents : [];
            const activeOtherKeys = new Set(others.map(o => o.docKey));
            store.customerDocuments = store.customerDocuments.filter(x => !(x.company_id === c.company_id && x.customer_id === c.customer_id && x.doc_category === "other" && !activeOtherKeys.has(x.doc_key)));
            others.forEach((od, i) => {
                const savedOd = upsertPreviewDoc(c.company_id, c.customer_id, {
                    docCategory: "other", docKey: od.docKey || `other_${i + 1}`, docName: od.docName || `Other Document ${i + 1}`,
                    docType: od.docType || "Other", docNumber: od.docNumber || "", applicable: true,
                    attachment: od.attachment, verificationStatus: od.verificationStatus || "Pending", checkerRemark: od.checkerRemark || "", actor
                });
                if (od.attachment && savedOd.has_file) {
                    od.attachment = { ...od.attachment, document_id: savedOd.document_id, file_url: savedOd.file_url };
                }
            });
            const reqs = Array.isArray(c.additional_doc_requests) ? c.additional_doc_requests : [];
            reqs.forEach(rq => {
                const savedRq = upsertPreviewDoc(c.company_id, c.customer_id, {
                    docCategory: "additional_request", docKey: rq.docKey, docName: rq.docName,
                    docType: "Additional Request", docNumber: rq.docNumber || "", applicable: true,
                    isMandatory: Boolean(rq.isMandatory), attachment: rq.attachment,
                    verificationStatus: rq.attachment && rq.verificationStatus === "Requested" ? "Pending" : (rq.verificationStatus || "Requested"),
                    checkerRemark: rq.checkerRemark || "", actor
                });
                if (rq.attachment && savedRq.has_file) {
                    rq.attachment = { ...rq.attachment, document_id: savedRq.document_id, file_url: savedRq.file_url };
                }
            });
        }

        function enrichCstCustomer(c) {
            const defBr = resolveDefaultBranchForCompany(c.company_id || currentCid);
            const br = (c.branch_id ? store.branches.find(x => x.company_id === (c.company_id || currentCid) && x.branch_id === Number(c.branch_id)) : null) || defBr;
            const docs = (store.customerDocuments || [])
                .filter(d => d.company_id === (c.company_id || currentCid) && d.customer_id === c.customer_id)
                .map(({ file_data_url, ...meta }) => ({ ...meta, has_file: Boolean(file_data_url), file_url: file_data_url ? `/api/cst/documents/${meta.document_id}/download` : null }));
            return {
                ...c,
                branch_id: br?.branch_id || c.branch_id || null,
                branch_code: br?.branch_code || null,
                branch_name: br?.branch_name || (defBr ? defBr.branch_name : "Head Office"),
                branch_city: br?.city || null,
                branch_state: br?.state || null,
                branch_is_default: Boolean(br?.is_default),
                branch_is_active: br ? Boolean(br.is_active) : true,
                branch_label: br ? formatBranchAssignmentLabel(br) : "",
                documents: docs
            };
        }

        // --- Standalone Lead Source Master & Lead Management (LDM-01) Client Preview Endpoints ---
        if (urlPath === "/api/lead-sources" || urlPath.startsWith("/api/lead-sources/")) {
            const nextSourceCode = () => {
                let max = 0;
                for (const s of store.leadSources.filter(x => x.company_id === currentCid)) {
                    const tail = String(s.source_code || "").replace(/^LS-/i, "");
                    const n = parseInt(tail, 10);
                    if (Number.isFinite(n) && n > max) max = n;
                }
                return `LS-${String(max + 1).padStart(4, "0")}`;
            };
            if (method === "GET" && urlPath === "/api/lead-sources") {
                const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
                const sf = (parsed.searchParams.get("status") || "").trim();
                const sources = store.leadSources
                    .filter(s => s.company_id === currentCid)
                    .filter(s => !sf || s.status === sf)
                    .map(s => ({
                        ...s,
                        lead_count: store.leads.filter(l => l.company_id === currentCid && Number(l.source_id) === Number(s.source_id)).length
                    }))
                    .filter(s => !q || [s.source_code, s.source_name, s.source_description, s.status].some(v => String(v || "").toLowerCase().includes(q)))
                    .sort((a, b) => String(a.source_name || "").localeCompare(String(b.source_name || "")));
                return jsonResponse(200, { success: true, sources });
            }
            const oneSrc = urlPath.match(/^\/api\/lead-sources\/(\d+)$/);
            if (method === "GET" && oneSrc) {
                const sid = Number(oneSrc[1]);
                const src = store.leadSources.find(x => x.company_id === currentCid && x.source_id === sid);
                if (!src) return jsonResponse(404, { success: false, message: "LEAD SOURCE NOT FOUND" });
                return jsonResponse(200, { success: true, source: src });
            }
            if (method === "POST" && urlPath === "/api/lead-sources/save") {
                const d = parseBody(init);
                const source_name = String(d.source_name || "").replace(/\s+/g, " ").trim().slice(0, 120);
                const source_description = String(d.source_description || "").trim().slice(0, 1000);
                const status = d.status === "Inactive" ? "Inactive" : "Active";
                if (!source_name) return jsonResponse(400, { success: false, message: "SOURCE NAME IS REQUIRED" });
                const now = new Date().toISOString();
                const actor = DEMO_USER.full_name;
                if (d.source_id) {
                    const sid = Number(d.source_id);
                    const src = store.leadSources.find(x => x.company_id === currentCid && x.source_id === sid);
                    if (!src) return jsonResponse(404, { success: false, message: "LEAD SOURCE NOT FOUND" });
                    const dup = store.leadSources.find(x => x.company_id === currentCid && x.source_id !== sid && String(x.source_name || "").toLowerCase().trim() === source_name.toLowerCase());
                    if (dup) return jsonResponse(409, { success: false, message: "A LEAD SOURCE WITH THIS NAME ALREADY EXISTS" });
                    Object.assign(src, { source_name, source_description, status, modified_by: actor, modified_at: now });
                    for (const l of store.leads) {
                        if (l.company_id === currentCid && Number(l.source_id) === sid) l.lead_source = source_name;
                    }
                    saveStore(store);
                    return jsonResponse(200, { success: true, source: src });
                }
                const dup = store.leadSources.find(x => x.company_id === currentCid && String(x.source_name || "").toLowerCase().trim() === source_name.toLowerCase());
                if (dup) return jsonResponse(409, { success: false, message: "A LEAD SOURCE WITH THIS NAME ALREADY EXISTS" });
                const src = {
                    source_id: store.nextLeadSourceId++,
                    company_id: currentCid,
                    source_code: nextSourceCode(),
                    source_name,
                    source_description,
                    status,
                    created_at: now,
                    created_by: actor,
                    modified_at: now,
                    modified_by: actor
                };
                store.leadSources.push(src);
                saveStore(store);
                return jsonResponse(201, { success: true, source: src });
            }
            const srcStatus = urlPath.match(/^\/api\/lead-sources\/(\d+)\/status$/);
            if (method === "POST" && srcStatus) {
                const sid = Number(srcStatus[1]);
                const src = store.leadSources.find(x => x.company_id === currentCid && x.source_id === sid);
                if (!src) return jsonResponse(404, { success: false, message: "LEAD SOURCE NOT FOUND" });
                const d = parseBody(init);
                const nextStatus = d.status === "Inactive" ? "Inactive" : (d.status === "Active" ? "Active" : null);
                if (!nextStatus) return jsonResponse(400, { success: false, message: "STATUS MUST BE ACTIVE OR INACTIVE" });
                src.status = nextStatus;
                src.modified_by = DEMO_USER.full_name;
                src.modified_at = new Date().toISOString();
                saveStore(store);
                return jsonResponse(200, { success: true, source: src });
            }
            return jsonResponse(404, { success: false, message: "LEAD SOURCE API ROUTE NOT FOUND" });
        }

        if (urlPath === "/api/leads" || urlPath.startsWith("/api/leads/")) {
            const LEAD_OUTCOMES = [
                "Contact successful", "Contact unsuccessful", "Number not reachable",
                "Company provided additional information", "Company expressed interest",
                "Information found irrelevant", "Further follow-up required"
            ];
            const TEMPLATE_HEADERS = ["Lead ID (Auto)", "Lead Source", "Company Name", "Contact Person Name", "Contact Person Contact Number", "Address"];
            const normPhone = v => { const d = String(v || "").replace(/\D+/g, ""); return d.length > 10 ? d.slice(-10) : d; };
            const normName = v => String(v || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
            const normAddress = v => String(v || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
            const enrichLead = l => {
                if (!l) return l;
                const src = l.source_id ? store.leadSources.find(s => s.company_id === currentCid && Number(s.source_id) === Number(l.source_id)) : null;
                return {
                    ...l,
                    source_code: src ? src.source_code : "",
                    source_name: src ? src.source_name : (l.lead_source || ""),
                    lead_source_display: src ? src.source_name : (l.lead_source || ""),
                    source_status: src ? src.status : null
                };
            };
            const matchDup = (cand, existing) => {
                const cp = normPhone(cand.contact_number);
                const cn = normName(cand.company_name);
                const ca = normAddress(cand.address);
                for (const ex of existing) {
                    const ep = normPhone(ex.contact_number);
                    const en = normName(ex.company_name);
                    const ea = normAddress(ex.address);
                    if (cn && en && cn === en) return { matched_lead_id: ex.lead_id, match_type: "exact_name", match_reason: `Company name exactly matches ${ex.lead_code} (${ex.company_name})` };
                    if (cp && ep && cp === ep) return { matched_lead_id: ex.lead_id, match_type: "exact_phone", match_reason: `Contact number matches ${ex.lead_code} (${ex.company_name || "No Company Name"})` };
                    if (ca && ea && ca === ea) return { matched_lead_id: ex.lead_id, match_type: "exact_address", match_reason: `Address exactly matches ${ex.lead_code} (${ex.company_name || "No Company Name"})` };
                }
                return null;
            };
            const escXml = v => String(v ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");

            if (method === "GET" && urlPath === "/api/leads/template.csv") {
                const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
                const sample = ["", "Sample Steel Industries Pvt Ltd", "Rajesh Sharma", "9876543210", "Plot 14, Industrial Area, Raipur, Chhattisgarh", "Submitted online inquiry (unverified)"];
                return new Response("\uFEFF" + TEMPLATE_HEADERS.map(esc).join(",") + "\r\n" + sample.map(esc).join(",") + "\r\n", {
                    status: 200,
                    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.csv"' }
                });
            }
            if (method === "GET" && urlPath === "/api/leads/template.xls") {
                const sample = ["", "Sample Steel Industries Pvt Ltd", "Rajesh Sharma", "9876543210", "Plot 14, Industrial Area, Raipur, Chhattisgarh", "Submitted online inquiry (unverified)"];
                const hdr = TEMPLATE_HEADERS.map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join("");
                const smp = sample.map(v => `<Cell ss:StyleID="smp"><Data ss:Type="String">${escXml(v)}</Data></Cell>`).join("");
                const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#173A58" ss:Pattern="Solid"/></Style><Style ss:ID="smp"><Font ss:Italic="1" ss:Color="#475569"/><Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/></Style></Styles><Worksheet ss:Name="Leads_Template"><Table><Row>${hdr}</Row><Row>${smp}</Row></Table></Worksheet></Workbook>`;
                return new Response(xml, {
                    status: 200,
                    headers: { "Content-Type": "application/vnd.ms-excel; charset=utf-8", "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.xls"' }
                });
            }
            if (method === "GET" && urlPath === "/api/leads/meta") {
                const activeSources = store.leadSources
                    .filter(s => s.company_id === currentCid && s.status === "Active")
                    .sort((a, b) => String(a.source_name || "").localeCompare(String(b.source_name || "")));
                return jsonResponse(200, { success: true, sources: activeSources, outcomes: LEAD_OUTCOMES, priorities: [], templateHeaders: TEMPLATE_HEADERS });
            }
            if (method === "GET" && urlPath === "/api/leads/import-batches") {
                const batches = store.leadImportBatches.filter(b => b.company_id === currentCid).slice().reverse();
                return jsonResponse(200, { success: true, batches });
            }
            if (method === "GET" && urlPath === "/api/leads/duplicates") {
                const reviews = store.leadDuplicateReviews.filter(r => r.company_id === currentCid).map(r => {
                    const lRaw = store.leads.find(x => x.lead_id === r.lead_id) || {};
                    const l = lRaw.lead_id ? enrichLead(lRaw) : {};
                    const ml = store.leads.find(x => x.lead_id === r.matched_lead_id) || {};
                    return {
                        ...r,
                        lead_code: l.lead_code, source_id: l.source_id, source_code: l.source_code,
                        lead_source: l.source_name || l.lead_source, company_name: l.company_name,
                        contact_person_name: l.contact_person_name, contact_number: l.contact_number,
                        address: l.address, additional_info: l.additional_info, verification_status: l.verification_status,
                        created_by: l.created_by, lead_created_at: l.created_at,
                        matched_lead_code: ml.lead_code, matched_company_name: ml.company_name,
                        matched_contact_person_name: ml.contact_person_name, matched_contact_number: ml.contact_number,
                        matched_address: ml.address
                    };
                }).sort((a, b) => (a.review_status === "Pending" ? 0 : 1) - (b.review_status === "Pending" ? 0 : 1));
                return jsonResponse(200, { success: true, reviews });
            }
            if (method === "GET" && urlPath === "/api/leads/search") {
                const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
                const all = store.leads.filter(l => l.company_id === currentCid && !l.is_archived).map(l => ({
                    ...enrichLead(l),
                    visit_count: (store.leadFieldVisits || []).filter(v => v.company_id === currentCid && v.lead_id === l.lead_id).length
                }));
                const matches = !q ? all.slice(0, 30) : all.filter(l =>
                    [l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address, l.source_name]
                        .some(v => String(v || "").toLowerCase().includes(q))
                ).slice(0, 40);
                return jsonResponse(200, { success: true, leads: matches });
            }
            if (method === "GET" && urlPath === "/api/leads/followups") {
                const list = (store.leadFollowups || []).filter(f => f.company_id === currentCid).slice().reverse().map(f => {
                    const lRaw = store.leads.find(x => x.lead_id === f.lead_id) || {};
                    const l = lRaw.lead_id ? enrichLead(lRaw) : {};
                    return { ...f, lead_code: l.lead_code, company_name: l.company_name, contact_person_name: l.contact_person_name, contact_number: l.contact_number, source_name: l.source_name || l.lead_source || "" };
                });
                return jsonResponse(200, { success: true, followups: list });
            }
            if (method === "GET" && urlPath === "/api/leads/field-visits") {
                const list = (store.leadFieldVisits || []).filter(v => v.company_id === currentCid).slice().reverse().map(v => {
                    const l = store.leads.find(x => x.lead_id === v.lead_id) || {};
                    return { ...v, lead_code: l.lead_code, company_name: l.company_name, contact_person_name: l.contact_person_name, contact_number: l.contact_number };
                });
                return jsonResponse(200, { success: true, visits: list });
            }
            if (method === "GET" && urlPath === "/api/leads/call-queue") {
                const leads = store.leads
                    .filter(l => l.company_id === currentCid && !l.is_archived && !["Merged", "Duplicate Rejected", "Duplicate Hold"].includes(l.verification_status))
                    .map(l => ({
                        ...enrichLead(l),
                        call_outcome: l.call_outcome || "",
                        business_classification: l.business_classification || "",
                        lead_status: l.lead_status || ((l.call_outcome === "Invalid Number" || l.call_outcome === "Invalid" || l.business_classification === "Not Interested") ? "Close" : "Open"),
                        next_followup_date: l.next_followup_date || null
                    }));
                return jsonResponse(200, { success: true, leads });
            }
            if (method === "POST" && urlPath === "/api/leads/call-verification/import") {
                const d = parseBody(init);
                const rows = Array.isArray(d.rows) ? d.rows : [];
                if (!rows.length) return jsonResponse(400, { success: false, message: "No rows provided." });
                const now = new Date().toISOString();
                const dateRe = /^\d{4}-\d{2}-\d{2}$/;
                let saved = 0, deleted = 0, errors = 0;
                const results = [];
                rows.forEach((raw, idx) => {
                    const rowNo = idx + 2;
                    const key = String(raw.lead_id || "").trim();
                    const lead = store.leads.find(l => l.company_id === currentCid && !l.is_archived && (String(l.lead_id) === key || String(l.lead_code || "").toUpperCase() === key.toUpperCase()));
                    if (!lead) { errors++; results.push({ rowNo, status: "error", reason: `Lead "${key}" not found.` }); return; }
                    const action = String(raw.action || "SAVE").trim().toUpperCase();
                    if (action === "DELETE") {
                        lead.is_archived = true; lead.archived_at = now; lead.archived_by = DEMO_USER.full_name;
                        deleted++; results.push({ rowNo, status: "deleted", lead_code: lead.lead_code }); return;
                    }
                    const cs = String(raw.call_status || "").trim();
                    const outcome = String(raw.conversation_outcome || "").trim();
                    const nd = String(raw.next_followup_date || "").trim();
                    const remarks = String(raw.remarks || "").trim();
                    if (nd && !dateRe.test(nd)) { errors++; results.push({ rowNo, status: "error", reason: `Invalid date "${nd}" (use YYYY-MM-DD).` }); return; }
                    const co = cs === "Received" ? "Contact Successful" : cs === "Invalid" ? "Invalid Number" : cs;
                    const status = (co === "Invalid Number" || outcome === "Not Interested") ? "Close" : "Open";
                    if (co) lead.call_outcome = co;
                    lead.business_classification = cs === "Received" ? outcome : "";
                    lead.lead_status = status;
                    lead.next_followup_date = nd || null;
                    if (remarks) lead.latest_remark = remarks;
                    lead.last_followup_at = now;
                    lead.followup_count = (lead.followup_count || 0) + 1;
                    lead.updated_by = DEMO_USER.full_name;
                    lead.updated_at = now;
                    store.leadFollowups.push({
                        followup_id: store.nextLeadFollowupId++, company_id: currentCid, lead_id: lead.lead_id,
                        followup_date: now.slice(0, 10), next_followup_date: nd || null,
                        call_outcome: lead.call_outcome, business_classification: lead.business_classification,
                        outcome: lead.call_outcome || outcome, remarks, recorded_by: DEMO_USER.full_name, created_at: now
                    });
                    saved++; results.push({ rowNo, status: "saved", lead_code: lead.lead_code });
                });
                saveStore(store);
                return jsonResponse(200, { success: true, summary: { saved, deleted, errors }, results });
            }
            if (urlPath === "/api/leads/business-profile-options" && method === "GET") {
                store.obpCustomOptions = store.obpCustomOptions || [];
                return jsonResponse(200, {
                    success: true,
                    options: store.obpCustomOptions.filter(o => o.company_id === currentCid && o.is_active !== false)
                });
            }
            if (urlPath === "/api/leads/business-profile-options" && method === "POST") {
                const d = parseBody(init);
                const field_no = Number(d.field_no);
                const option_value = String(d.option_value || "").trim();
                if (!Number.isInteger(field_no) || field_no < 1 || field_no > 60 || !option_value) {
                    return jsonResponse(400, { success: false, message: "INVALID OPTION" });
                }
                store.obpCustomOptions = store.obpCustomOptions || [];
                let opt = store.obpCustomOptions.find(o => o.company_id === currentCid && Number(o.field_no) === field_no && String(o.option_value || "").toLowerCase() === option_value.toLowerCase());
                if (!opt) {
                    opt = { option_id: store.obpCustomOptions.length + 1, company_id: currentCid, field_no, option_value, is_active: true, created_at: new Date().toISOString() };
                    store.obpCustomOptions.push(opt);
                    saveStore(store);
                }
                return jsonResponse(200, { success: true, option: opt });
            }
            if (method === "GET" && urlPath === "/api/leads/business-profiles") {
                const leads = store.leads
                    .filter(l => l.company_id === currentCid && !l.is_archived && !["Duplicate Rejected", "Merged"].includes(l.verification_status) && ((l.lead_stage || "OPEN") === "OPEN" || (l.lead_status || "Open") === "Open"))
                    .map(l => {
                        const bp = (store.leadBusinessProfiles || []).find(p => p.company_id === currentCid && Number(p.lead_id) === Number(l.lead_id));
                        const enr = enrichLead(l);
                        const custCode = bp ? (bp.customer_code || ("CUST-" + String(bp.business_profile_id).replace(/\D+/g, "").padStart(4, "0"))) : null;
                        return {
                            ...enr,
                            lead_source: (enr.source_name || l.lead_source || ""),
                            lead_status: l.lead_status || "Open",
                            lead_stage: l.lead_stage || "OPEN",
                            has_business_profile: Boolean(bp),
                            business_profile_id: bp ? bp.business_profile_id : null,
                            customer_code: custCode,
                            email_id: bp ? (bp.email_id || "") : "",
                            additional_contact: bp ? (bp.additional_contact || "") : "",
                            designation: bp ? (bp.designation || "") : "",
                            bp_updated_at: bp ? (bp.last_modified_date || bp.record_date) : null,
                            record_date: bp ? bp.record_date : null,
                            last_modified_by: bp ? bp.last_modified_by : null,
                            last_modified_date: bp ? bp.last_modified_date : null
                        };
                    });
                const done = leads.filter(x => x.has_business_profile).length;
                return jsonResponse(200, {
                    success: true,
                    leads,
                    summary: { open_count: leads.length, profile_completed_count: done, pending_profile_count: leads.length - done, closed_count: 0 }
                });
            }
            if (method === "GET" && urlPath === "/api/leads/business-profiles/register") {
                const profiles = (store.leadBusinessProfiles || []).filter(p => p.company_id === currentCid);
                const entries = profiles.map(bp => {
                    const leadRaw = store.leads.find(l => l.company_id === currentCid && Number(l.lead_id) === Number(bp.lead_id) && !l.is_archived);
                    if (!leadRaw) return null;
                    const enr = enrichLead(leadRaw);
                    const pd = bp.profile_data || {};
                    const routes = (store.leadBusinessProfileRoutes || []).filter(r => r.company_id === currentCid && Number(r.lead_id) === Number(bp.lead_id));
                    const custCode = bp.customer_code || ("CUST-" + String(bp.business_profile_id).replace(/\D+/g, "").padStart(4, "0"));
                    return {
                        ...enr,
                        business_profile_id: bp.business_profile_id,
                        customer_code: custCode,
                        email_id: bp.email_id || "",
                        additional_contact: bp.additional_contact || "",
                        designation: bp.designation || "",
                        lead_source: enr.source_name || leadRaw.lead_source || "",
                        profile_data: pd,
                        route_records: routes,
                        route_count: routes.length,
                        industry: Array.isArray(pd["1"]) ? pd["1"].join(", ") : String(pd["1"] || ""),
                        nature_of_business: Array.isArray(pd["2"]) ? pd["2"].join(", ") : String(pd["2"] || ""),
                        nature_of_goods: Array.isArray(pd["5"]) ? pd["5"].join(", ") : String(pd["5"] || ""),
                        goods_movement_type: String(pd["7"] || ""),
                        expected_monthly_trips: pd["9"] ?? "",
                        expected_monthly_quantity: pd["10"] ?? "",
                        vehicle_type: Array.isArray(pd["12"]) ? pd["12"].join(", ") : String(pd["12"] || ""),
                        origin_location: String(pd["17"] || ""),
                        destination_location: String(pd["18"] || ""),
                        next_date: String(pd["37"] || ""),
                        bidding_tendering: String(pd["44"] || ""),
                        bidding_online: String(pd["45"] || ""),
                        bidding_portal_link: String(pd["46"] || ""),
                        dangerous_goods: String(pd["47"] || ""),
                        dangerous_goods_class: Array.isArray(pd["48"]) ? pd["48"].join(", ") : String(pd["48"] || ""),
                        modified_by: bp.last_modified_by || bp.recorded_by || "",
                        bp_updated_at: bp.last_modified_date || bp.record_date
                    };
                }).filter(Boolean);
                const pendingOpen = store.leads.filter(l => l.company_id === currentCid && !l.is_archived && !profiles.some(p => Number(p.lead_id) === Number(l.lead_id))).length;
                return jsonResponse(200, {
                    success: true,
                    entries,
                    summary: {
                        total_profiles: entries.length,
                        with_next_date: entries.filter(x => Boolean(x.next_date)).length,
                        total_routes: entries.reduce((s, x) => s + Number(x.route_count || 0), 0),
                        pending_open_leads: pendingOpen
                    }
                });
            }
            const bpMatch = urlPath.match(/^\/api\/leads\/(\d+)\/business-profile$/);
            if (bpMatch && method === "GET") {
                const lid = Number(bpMatch[1]);
                const leadRaw = store.leads.find(x => x.company_id === currentCid && x.lead_id === lid);
                if (!leadRaw) return jsonResponse(404, { success: false, message: "OPEN LEAD NOT FOUND" });
                const bp = (store.leadBusinessProfiles || []).find(p => p.company_id === currentCid && Number(p.lead_id) === lid) || null;
                const routes = (store.leadBusinessProfileRoutes || []).filter(r => r.company_id === currentCid && Number(r.lead_id) === lid);
                const auditHistory = (store.leadBusinessProfileAudit || []).filter(a => a.company_id === currentCid && Number(a.lead_id) === lid).slice().reverse();
                const leadAuditHistory = (store.leadAuditLog || []).filter(a => a.company_id === currentCid && Number(a.lead_id) === lid).slice().reverse();
                const enr = enrichLead(leadRaw);
                const custCode = bp ? (bp.customer_code || ("CUST-" + String(bp.business_profile_id).replace(/\D+/g, "").padStart(4, "0"))) : null;
                return jsonResponse(200, {
                    success: true,
                    lead: {
                        ...enr,
                        lead_source: enr.source_name || leadRaw.lead_source || "",
                        lead_status: leadRaw.lead_status || "Open",
                        lead_stage: leadRaw.lead_stage || "OPEN",
                        business_profile_id: bp ? bp.business_profile_id : null,
                        customer_code: custCode,
                        email_id: bp ? (bp.email_id || "") : "",
                        additional_contact: bp ? (bp.additional_contact || "") : "",
                        designation: bp ? (bp.designation || "") : "",
                        profile_data: bp ? bp.profile_data : {},
                        recorded_by: bp ? bp.recorded_by : null,
                        record_date: bp ? bp.record_date : null,
                        last_modified_by: bp ? bp.last_modified_by : null,
                        last_modified_date: bp ? bp.last_modified_date : null
                    },
                    routes,
                    auditHistory,
                    leadAuditHistory
                });
            }
            if (bpMatch && (method === "POST" || method === "PUT")) {
                const lid = Number(bpMatch[1]);
                const lead = store.leads.find(x => x.company_id === currentCid && x.lead_id === lid);
                if (!lead) return jsonResponse(404, { success: false, message: "OPEN LEAD NOT FOUND" });
                const d = parseBody(init);
                const now = new Date().toISOString();
                const actor = DEMO_USER.full_name;
                let resolvedSourceName = d.lead_source !== undefined ? String(d.lead_source || "").trim() : (lead.lead_source || "");
                if (d.source_id !== undefined && d.source_id !== null && d.source_id !== "") {
                    const src = (store.leadSources || []).find(s => s.company_id === currentCid && Number(s.source_id) === Number(d.source_id));
                    if (src) {
                        lead.source_id = src.source_id;
                        resolvedSourceName = src.source_name;
                    }
                }
                const fields = [
                    ["lead_source", "Lead Source", resolvedSourceName],
                    ["company_name", "Company Name", d.company_name !== undefined ? String(d.company_name || "").trim() : (lead.company_name || "")],
                    ["contact_person_name", "Contact Person Name", d.contact_person_name !== undefined ? String(d.contact_person_name || "").trim() : (lead.contact_person_name || "")],
                    ["address", "Address", d.address !== undefined ? String(d.address || "").trim() : (lead.address || "")]
                ];
                fields.forEach(([k, label, nextVal]) => {
                    const prevVal = String(lead[k] || "").trim();
                    if (prevVal !== nextVal) {
                        store.leadAuditLog.push({
                            audit_id: store.nextLeadAuditId++, company_id: currentCid, lead_id: lid,
                            field_name: label, old_value: prevVal, new_value: nextVal,
                            change_source: "Customer Business Foundation", modified_by: actor, modified_at: now
                        });
                        lead[k] = nextVal;
                    }
                });
                lead.updated_by = actor; lead.updated_at = now;
                if (d.lead_only) {
                    saveStore(store);
                    return jsonResponse(200, { success: true, lead: enrichLead(lead) });
                }
                let bp = (store.leadBusinessProfiles || []).find(p => p.company_id === currentCid && Number(p.lead_id) === lid);
                const prevData = bp ? { ...(bp.profile_data || {}) } : {};
                const nextData = d.profile_data && typeof d.profile_data === "object" ? { ...d.profile_data } : {};
                if (!bp) {
                    const seqNum = store.nextBusinessProfileId++;
                    bp = {
                        business_profile_id: seqNum,
                        customer_code: "CUST-" + String(seqNum).padStart(4, "0"),
                        email_id: String(d.email_id || "").trim(),
                        additional_contact: String(d.additional_contact || "").trim(),
                        designation: String(d.designation || "").trim(),
                        company_id: currentCid, lead_id: lid, profile_data: nextData,
                        recorded_by: actor, record_date: now, last_modified_by: actor, last_modified_date: now
                    };
                    store.leadBusinessProfiles.push(bp);
                } else {
                    if (!bp.customer_code) bp.customer_code = "CUST-" + String(bp.business_profile_id).replace(/\D+/g, "").padStart(4, "0");
                    bp.email_id = String(d.email_id ?? bp.email_id ?? "").trim();
                    bp.additional_contact = String(d.additional_contact ?? bp.additional_contact ?? "").trim();
                    bp.designation = String(d.designation ?? bp.designation ?? "").trim();
                    bp.profile_data = nextData; bp.last_modified_by = actor; bp.last_modified_date = now;
                }
                store.leadBusinessProfileRoutes = (store.leadBusinessProfileRoutes || []).filter(r => !(r.company_id === currentCid && Number(r.lead_id) === lid));
                const nextRoutes = (Array.isArray(d.route_records) ? d.route_records : [])
                    .filter(r => String(r.origin_location || r.destination_location || r.route_remarks || "").trim())
                    .map(r => ({
                        route_id: store.nextBpRouteId++, company_id: currentCid, lead_id: lid,
                        origin_location: String(r.origin_location || "").trim(),
                        destination_location: String(r.destination_location || "").trim(),
                        route_remarks: String(r.route_remarks || "").trim(), created_at: now
                    }));
                store.leadBusinessProfileRoutes.push(...nextRoutes);
                store.leadBusinessProfileAudit.push({
                    audit_id: store.nextBpAuditId++, company_id: currentCid, lead_id: lid,
                    previous_profile_data: prevData, updated_profile_data: nextData,
                    modified_by: actor, modified_at: now
                });
                saveStore(store);
                return jsonResponse(200, {
                    success: true,
                    lead: enrichLead(lead),
                    profile: { ...enrichLead(lead), ...bp },
                    routes: nextRoutes
                });
            }
            if (bpMatch && method === "DELETE") {
                const lid = Number(bpMatch[1]);
                store.leadBusinessProfiles = (store.leadBusinessProfiles || []).filter(p => !(p.company_id === currentCid && Number(p.lead_id) === lid));
                store.leadBusinessProfileRoutes = (store.leadBusinessProfileRoutes || []).filter(r => !(r.company_id === currentCid && Number(r.lead_id) === lid));
                saveStore(store);
                return jsonResponse(200, { success: true, lead_id: lid, lead_preserved: true, message: "Customer Foundation deleted. Lead is back in Pending Open Leads." });
            }
            if (method === "GET" && urlPath === "/api/leads") {
                const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
                const sf = (parsed.searchParams.get("status") || "").trim();
                const pf = (parsed.searchParams.get("priority") || "").trim();
                const allCompany = store.leads.filter(l => l.company_id === currentCid).map(l => ({
                    ...enrichLead(l),
                    visit_count: (store.leadFieldVisits || []).filter(v => v.company_id === currentCid && v.lead_id === l.lead_id).length
                }));
                const active = allCompany.filter(x => !x.is_archived);
                const summary = {
                    total_count: active.length,
                    unverified_count: active.filter(x => x.verification_status === "Unverified").length,
                    verified_count: active.filter(x => x.verification_status === "Verified").length,
                    duplicate_hold_count: active.filter(x => x.verification_status === "Duplicate Hold").length,
                    closed_duplicate_count: active.filter(x => ["Merged", "Duplicate Rejected"].includes(x.verification_status)).length,
                    archived_count: allCompany.filter(x => x.is_archived).length
                };
                const base = sf === "Archived" ? allCompany.filter(x => x.is_archived) : active;
                const filtered = base.filter(l => {
                    if (sf && sf !== "Archived" && l.verification_status !== sf) return false;
                    if (pf === "__UNASSIGNED__" && l.priority_code) return false;
                    if (pf && pf !== "__UNASSIGNED__" && l.priority_code !== pf) return false;
                    if (q && ![l.lead_code, l.source_code, l.source_name, l.lead_source, l.company_name, l.contact_person_name, l.contact_number, l.address, l.latest_outcome, l.latest_remark].some(v => String(v || "").toLowerCase().includes(q))) return false;
                    return true;
                });
                return jsonResponse(200, { success: true, leads: filtered, summary });
            }
            const visitMatch = urlPath.match(/^\/api\/leads\/(\d+)\/field-visits$/);
            if (method === "GET" && visitMatch) {
                const lid = Number(visitMatch[1]);
                const visits = (store.leadFieldVisits || []).filter(v => v.company_id === currentCid && v.lead_id === lid).slice().reverse();
                return jsonResponse(200, { success: true, visits });
            }
            if (method === "POST" && visitMatch) {
                const lid = Number(visitMatch[1]);
                const lead = store.leads.find(x => x.company_id === currentCid && x.lead_id === lid);
                if (!lead) return jsonResponse(404, { success: false, message: "LEAD NOT FOUND" });
                const d = parseBody(init);
                const validRel = new Set(["", "Confirmed", "Approximate", "Unconfirmed"]);
                const rawRoutes = Array.isArray(d.routes) ? d.routes.slice(0, 30) : [];
                const routes = rawRoutes.map(r => ({
                    route_id: store.nextLeadRouteId++,
                    pickup_location: String(r.pickup_location || "").trim(),
                    delivery_location: String(r.delivery_location || "").trim(),
                    frequency: String(r.frequency || "").trim(),
                    approx_load: String(r.approx_load || "").trim(),
                    vehicle_requirement: String(r.vehicle_requirement || "").trim(),
                    reliability: validRel.has(String(r.reliability || "")) ? String(r.reliability || "") : ""
                })).filter(r => r.pickup_location || r.delivery_location || r.frequency || r.approx_load || r.vehicle_requirement);
                if (routes.some(r => /^(all\s*india|pan\s*india|everywhere|anywhere)$/i.test(r.pickup_location) || /^(all\s*india|pan\s*india|everywhere|anywhere)$/i.test(r.delivery_location))) {
                    return jsonResponse(400, { success: false, message: "AVOID VAGUE 'ALL INDIA' ROUTES — ENTER SPECIFIC PICKUP AND DELIVERY LOCATIONS (OR LEAVE BLANK IF UNKNOWN)." });
                }
                const now = new Date().toISOString();
                const visit = {
                    visit_id: store.nextLeadVisitId++,
                    company_id: currentCid,
                    lead_id: lid,
                    lead_code: lead.lead_code,
                    visit_code: nextYearSeqCode(store.leadFieldVisits, currentCid, "visit_code", "VIS"),
                    visit_date: d.visit_date || now.slice(0, 10),
                    visited_by: String(d.visited_by || "").trim() || DEMO_USER.full_name,
                    person_met: String(d.person_met || "").trim(),
                    designation: String(d.designation || "").trim(),
                    nature_of_business: String(d.nature_of_business || "").trim(),
                    industry_sector: String(d.industry_sector || "").trim(),
                    main_products: String(d.main_products || "").trim(),
                    transport_requirement: String(d.transport_requirement || "").trim(),
                    existing_transport_arrangement: String(d.existing_transport_arrangement || "").trim(),
                    current_transport_problems: String(d.current_transport_problems || "").trim(),
                    business_expectation: String(d.business_expectation || "").trim(),
                    discussion_details: String(d.discussion_details || "").trim(),
                    remarks: String(d.remarks || "").trim(),
                    info_reliability: validRel.has(String(d.info_reliability || "")) ? String(d.info_reliability || "") : "",
                    routes,
                    created_by: DEMO_USER.full_name,
                    created_at: now
                };
                store.leadFieldVisits.push(visit);
                saveStore(store);
                return jsonResponse(201, { success: true, visit });
            }
            const oneLead = urlPath.match(/^\/api\/leads\/(\d+)$/);
            if (method === "GET" && oneLead) {
                const lid = Number(oneLead[1]);
                const leadRaw = store.leads.find(x => x.company_id === currentCid && x.lead_id === lid);
                if (!leadRaw) return jsonResponse(404, { success: false, message: "LEAD NOT FOUND" });
                const followups = store.leadFollowups.filter(f => f.company_id === currentCid && f.lead_id === lid).slice().reverse();
                const duplicateReviews = store.leadDuplicateReviews.filter(r => r.company_id === currentCid && r.lead_id === lid).map(r => {
                    const ml = store.leads.find(x => x.lead_id === r.matched_lead_id) || {};
                    return { ...r, matched_lead_code: ml.lead_code, matched_company_name: ml.company_name };
                });
                const auditLog = (store.leadAuditLog || []).filter(a => a.company_id === currentCid && a.lead_id === lid).slice().reverse();
                const visits = (store.leadFieldVisits || []).filter(v => v.company_id === currentCid && v.lead_id === lid).slice().reverse();
                return jsonResponse(200, { success: true, lead: enrichLead(leadRaw), followups, duplicateReviews, auditLog, visits });
            }
            const delLeadMatch = urlPath.match(/^\/api\/leads\/(\d+)(?:\/delete)?$/);
            if ((method === "DELETE" && oneLead) || (method === "POST" && urlPath.match(/^\/api\/leads\/(\d+)\/delete$/))) {
                const lid = Number((delLeadMatch || oneLead)[1]);
                const idx = store.leads.findIndex(x => x.company_id === currentCid && x.lead_id === lid);
                if (idx === -1) return jsonResponse(404, { success: false, message: "LEAD NOT FOUND" });
                const target = store.leads[idx];
                const hasRefs =
                    store.leadFollowups.some(f => f.company_id === currentCid && f.lead_id === lid) ||
                    (store.leadFieldVisits || []).some(v => v.company_id === currentCid && v.lead_id === lid) ||
                    store.leadDuplicateReviews.some(r => r.company_id === currentCid && (r.lead_id === lid || r.matched_lead_id === lid)) ||
                    (store.leadAuditLog || []).some(a => a.company_id === currentCid && a.lead_id === lid);
                if (hasRefs) {
                    const now = new Date().toISOString();
                    const prev = target.verification_status || "Active";
                    target.is_archived = true;
                    target.archived_at = now;
                    target.archived_by = DEMO_USER.full_name;
                    target.archived_reason = "Archived via Delete action (historical records preserved)";
                    store.leadAuditLog.push({
                        audit_id: store.nextLeadAuditId++, company_id: currentCid, lead_id: lid,
                        field_name: "Record Status", old_value: prev, new_value: "Archived",
                        change_source: "Archive", modified_by: DEMO_USER.full_name, modified_at: now
                    });
                    saveStore(store);
                    return jsonResponse(200, {
                        success: true, mode: "archived", lead: enrichLead(target),
                        deleted_lead_id: lid, deleted_lead_code: target.lead_code,
                        message: `Lead ${target.lead_code} has linked history and was safely archived instead of destroyed.`
                    });
                }
                store.leads.splice(idx, 1);
                for (const l of store.leads) {
                    if (l.company_id === currentCid && Number(l.merged_into_lead_id) === lid) l.merged_into_lead_id = null;
                }
                saveStore(store);
                return jsonResponse(200, { success: true, mode: "deleted", deleted_lead_id: lid, deleted_lead_code: target.lead_code, message: `Lead ${target.lead_code} deleted.` });
            }
            if (method === "POST" && urlPath === "/api/leads/save") {
                const d = parseBody(init);
                const rawSourceId = d.source_id !== undefined && d.source_id !== null && d.source_id !== "" ? Number(d.source_id) : null;
                const company_name = String(d.company_name || "").trim();
                const contact_person_name = String(d.contact_person_name || "").trim();
                const contact_number = String(d.contact_number || "").trim();
                const address = String(d.address || "").trim();
                const additional_info = String(d.additional_info || "").trim();
                if (!company_name && !contact_person_name && !contact_number) return jsonResponse(400, { success: false, message: "ENTER AT LEAST COMPANY NAME, CONTACT PERSON NAME, OR CONTACT NUMBER" });
                const existingLead = d.lead_id ? store.leads.find(x => x.company_id === currentCid && x.lead_id === Number(d.lead_id)) : null;
                if (d.lead_id && !existingLead) return jsonResponse(404, { success: false, message: "LEAD NOT FOUND" });
                let source_id = null;
                let lead_source = "";
                if (rawSourceId !== null) {
                    const src = store.leadSources.find(s => s.company_id === currentCid && Number(s.source_id) === rawSourceId);
                    if (!src) return jsonResponse(400, { success: false, message: "SELECTED LEAD SOURCE NOT FOUND" });
                    const keepingSameInactive = existingLead && Number(existingLead.source_id) === Number(src.source_id);
                    if (src.status !== "Active" && !keepingSameInactive) {
                        return jsonResponse(400, { success: false, message: "SELECTED LEAD SOURCE IS INACTIVE. SELECT AN ACTIVE SOURCE." });
                    }
                    source_id = src.source_id;
                    lead_source = src.source_name;
                } else if (existingLead && d.lead_source) {
                    lead_source = String(d.lead_source).trim();
                }
                const now = new Date().toISOString();
                const actor = DEMO_USER.full_name;
                if (existingLead) {
                    const changeSource = String(d.change_source || "Manual Edit").trim();
                    const auditChanges = [];
                    const diffFields = [
                        ["lead_source", "Lead Source", lead_source],
                        ["company_name", "Company Name", company_name],
                        ["contact_person_name", "Contact Person Name", contact_person_name],
                        ["contact_number", "Contact Person Contact Number", contact_number],
                        ["address", "Address", address],
                        ["additional_info", "Additional Information", additional_info]
                    ];
                    for (const [key, label, nextVal] of diffFields) {
                        const prevVal = String(existingLead[key] || "").trim();
                        if (prevVal !== nextVal) {
                            store.leadAuditLog.push({
                                audit_id: store.nextLeadAuditId++, company_id: currentCid, lead_id: existingLead.lead_id,
                                field_name: label, old_value: prevVal, new_value: nextVal,
                                change_source: changeSource, modified_by: actor, modified_at: now
                            });
                            auditChanges.push({ field_name: label, old_value: prevVal, new_value: nextVal });
                        }
                    }
                    Object.assign(existingLead, { source_id, lead_source, company_name, contact_person_name, contact_number, address, additional_info, updated_by: actor, updated_at: now });
                    saveStore(store);
                    return jsonResponse(200, { success: true, lead: enrichLead(existingLead), auditChanges, duplicateMatch: null });
                }
                const dup = matchDup({ company_name, contact_number, address }, store.leads.filter(x => x.company_id === currentCid && !x.is_archived));
                const openDirectly = Boolean(d.open_directly);
                const lead = {
                    lead_id: store.nextLeadId++, company_id: currentCid, branch_id: store.activeBranchId || 1,
                    lead_code: nextYearSeqCode(store.leads, currentCid, "lead_code", "LD"),
                    source_id, lead_source, company_name, contact_person_name, contact_number, address, additional_info,
                    additional_info_verified: false, entry_method: openDirectly ? "qualification_direct" : "manual",
                    verification_status: dup ? "Duplicate Hold" : (openDirectly ? "Verified" : "Unverified"),
                    lead_stage: openDirectly ? "OPEN" : "CALL_VERIFICATION",
                    lead_status: openDirectly ? "Open" : "Open",
                    priority_code: null, latest_outcome: null, latest_remark: null, last_followup_at: null, followup_count: 0,
                    import_batch_id: null, merged_into_lead_id: null, is_archived: false,
                    created_by: actor, created_at: now, updated_by: actor, updated_at: now
                };
                store.leads.unshift(lead);
                if (dup) {
                    store.leadDuplicateReviews.unshift({
                        review_id: store.nextLeadDupReviewId++, company_id: currentCid, lead_id: lead.lead_id,
                        matched_lead_id: dup.matched_lead_id, match_type: dup.match_type, match_reason: dup.match_reason,
                        review_status: "Pending", checker_remark: "", reviewed_by: null, reviewed_at: null, created_at: now
                    });
                }
                saveStore(store);
                return jsonResponse(201, { success: true, lead: enrichLead(lead), duplicateMatch: dup });
            }
            const validateDemoImportRow = (raw, srcMap) => {
                const lead_source = String(raw.lead_source || "").trim();
                const company_name = String(raw.company_name || "").trim();
                const contact_person_name = String(raw.contact_person_name || "").trim();
                const contact_number = String(raw.contact_number || "").trim();
                const address = String(raw.address || "").trim();
                const additional_info = String(raw.additional_info || "").trim();
                const errors = [], warnings = [];
                if (!company_name && !contact_person_name && !contact_number) return { isEmpty: true, errors, warnings, lead_source, company_name, contact_person_name, contact_number, address, additional_info, matchedSource: null };
                if (contact_number) {
                    const digits = contact_number.replace(/\D+/g, "");
                    if (!/^[0-9+()\s-]+$/.test(contact_number) || digits.length < 7 || digits.length > 15) {
                        errors.push("Invalid contact number format (expected 7–15 digits).");
                    }
                }
                let matchedSource = null;
                if (lead_source) {
                    matchedSource = srcMap.get(lead_source.toLowerCase()) || null;
                    if (!matchedSource) errors.push(`Unknown or inactive Lead Source "${lead_source}". Create/activate it in MASTER → Lead Source Master first.`);
                } else {
                    warnings.push("Lead Source is blank (optional).");
                }
                return { isEmpty: false, errors, warnings, lead_source, company_name, contact_person_name, contact_number, address, additional_info, matchedSource };
            };
            const buildActiveSrcMap = () => {
                const m = new Map();
                for (const s of store.leadSources) {
                    if (s.company_id === currentCid && s.status === "Active") {
                        m.set(String(s.source_name || "").toLowerCase().trim(), s);
                        m.set(String(s.source_code || "").toLowerCase().trim(), s);
                    }
                }
                return m;
            };
            if (method === "POST" && urlPath === "/api/leads/import/check") {
                const d = parseBody(init);
                const rows = Array.isArray(d.rows) ? d.rows : [];
                const srcMap = buildActiveSrcMap();
                const working = [...store.leads.filter(x => x.company_id === currentCid && !x.is_archived)];
                const preview = rows.map((raw, idx) => {
                    const v = validateDemoImportRow(raw, srcMap);
                    if (v.isEmpty) return { rowNo: idx + 1, status: "empty", errors: [], warnings: [], reason: "Row is blank (no company, contact name, or contact number)." };
                    if (v.errors.length) {
                        return { rowNo: idx + 1, status: "invalid", errors: v.errors, warnings: v.warnings, reason: v.errors.join(" "), lead_source: v.lead_source, company_name: v.company_name, contact_person_name: v.contact_person_name, contact_number: v.contact_number, address: v.address, additional_info: v.additional_info };
                    }
                    const dup = matchDup({ company_name: v.company_name, contact_number: v.contact_number, address: v.address }, working);
                    working.push({ lead_id: null, lead_code: `ROW-${idx + 1}`, company_name: v.company_name, contact_number: v.contact_number, address: v.address, verification_status: "Unverified" });
                    return {
                        rowNo: idx + 1, status: dup ? "duplicate_hold" : "ready",
                        errors: [], warnings: v.warnings,
                        duplicateReason: dup ? dup.match_reason : "", matchType: dup ? dup.match_type : "",
                        lead_source: v.matchedSource ? v.matchedSource.source_name : v.lead_source,
                        company_name: v.company_name, contact_person_name: v.contact_person_name, contact_number: v.contact_number,
                        address: v.address, additional_info: v.additional_info
                    };
                });
                return jsonResponse(200, { success: true, preview });
            }
            if (method === "POST" && urlPath === "/api/leads/import") {
                const d = parseBody(init);
                const rows = Array.isArray(d.rows) ? d.rows : [];
                if (!rows.length) return jsonResponse(400, { success: false, message: "NO LEAD ROWS PROVIDED FOR IMPORT" });
                const now = new Date().toISOString();
                const actor = DEMO_USER.full_name;
                const srcMap = buildActiveSrcMap();
                const batch = {
                    batch_id: store.nextLeadBatchId++, company_id: currentCid,
                    file_name: String(d.file_name || "Excel Paste"), entry_method: d.entry_method === "excel_paste" ? "excel_paste" : "excel_upload",
                    total_rows: rows.length, inserted_count: 0, duplicate_hold_count: 0, error_count: 0,
                    uploaded_by: actor, uploaded_at: now
                };
                const rowErrors = [];
                const working = [...store.leads.filter(x => x.company_id === currentCid && !x.is_archived)];
                rows.forEach((raw, idx) => {
                    const v = validateDemoImportRow(raw, srcMap);
                    if (v.isEmpty) { batch.error_count++; rowErrors.push({ rowNo: idx + 1, reason: "Empty row skipped." }); return; }
                    if (v.errors.length) { batch.error_count++; rowErrors.push({ rowNo: idx + 1, reason: v.errors.join(" ") }); return; }
                    const dup = matchDup({ company_name: v.company_name, contact_number: v.contact_number, address: v.address }, working);
                    const lead = {
                        lead_id: store.nextLeadId++, company_id: currentCid, branch_id: store.activeBranchId || 1,
                        lead_code: nextYearSeqCode(store.leads, currentCid, "lead_code", "LD"),
                        source_id: v.matchedSource ? v.matchedSource.source_id : null,
                        lead_source: v.matchedSource ? v.matchedSource.source_name : "",
                        company_name: v.company_name, contact_person_name: v.contact_person_name, contact_number: v.contact_number,
                        address: v.address, additional_info: v.additional_info,
                        additional_info_verified: false, entry_method: batch.entry_method,
                        verification_status: dup ? "Duplicate Hold" : "Unverified",
                        priority_code: null, latest_outcome: null, latest_remark: null, last_followup_at: null, followup_count: 0,
                        import_batch_id: batch.batch_id, merged_into_lead_id: null, is_archived: false,
                        created_by: actor, created_at: now, updated_by: actor, updated_at: now
                    };
                    store.leads.unshift(lead);
                    working.push(lead);
                    batch.inserted_count++;
                    if (dup) {
                        batch.duplicate_hold_count++;
                        store.leadDuplicateReviews.unshift({
                            review_id: store.nextLeadDupReviewId++, company_id: currentCid, lead_id: lead.lead_id,
                            matched_lead_id: dup.matched_lead_id, match_type: dup.match_type, match_reason: dup.match_reason,
                            review_status: "Pending", checker_remark: "", reviewed_by: null, reviewed_at: null, created_at: now
                        });
                    }
                });
                store.leadImportBatches.push(batch);
                saveStore(store);
                return jsonResponse(201, { success: true, batch, rowErrors });
            }
            const fuMatch = urlPath.match(/^\/api\/leads\/(\d+)\/followups$/);
            if (method === "POST" && fuMatch) {
                const lid = Number(fuMatch[1]);
                const lead = store.leads.find(x => x.company_id === currentCid && x.lead_id === lid);
                if (!lead) return jsonResponse(404, { success: false, message: "LEAD NOT FOUND" });
                const d = parseBody(init);
                const now = new Date().toISOString();
                const callOutcome = String(d.call_outcome || "").trim();
                const businessClassification = String(d.business_classification || "").trim();
                const fu = {
                    followup_id: store.nextLeadFollowupId++, company_id: currentCid, lead_id: lid,
                    followup_date: d.followup_date || now.slice(0, 10),
                    next_followup_date: d.next_followup_date || null,
                    call_outcome: callOutcome,
                    business_classification: businessClassification,
                    outcome: String(d.outcome || callOutcome || businessClassification || "").trim(),
                    remarks: String(d.remarks || "").trim(), assigned_priority: String(d.priority_code || "").trim() || null,
                    recorded_by: DEMO_USER.full_name, created_at: now
                };
                if (!fu.outcome && !fu.remarks && !fu.assigned_priority) return jsonResponse(400, { success: false, message: "RECORD AN OUTCOME OR REMARK" });
                store.leadFollowups.push(fu);
                if (lead.verification_status !== "Duplicate Hold") lead.verification_status = "Verified";
                if (callOutcome) lead.call_outcome = callOutcome;
                if (callOutcome || businessClassification) {
                    lead.business_classification = callOutcome === "Contact Successful" ? businessClassification : "";
                    lead.lead_status = (callOutcome === "Invalid Number" || callOutcome === "Invalid" || businessClassification === "Not Interested") ? "Close" : "Open";
                }
                if (d.next_followup_date !== undefined) lead.next_followup_date = d.next_followup_date || null;
                if (fu.outcome) lead.latest_outcome = fu.outcome;
                if (fu.remarks) lead.latest_remark = fu.remarks;
                if (fu.assigned_priority) lead.priority_code = fu.assigned_priority;
                if (d.mark_additional_verified) lead.additional_info_verified = true;
                lead.last_followup_at = now;
                lead.followup_count = (lead.followup_count || 0) + 1;
                lead.updated_by = DEMO_USER.full_name;
                lead.updated_at = now;
                saveStore(store);
                return jsonResponse(201, { success: true, followup: fu, lead: enrichLead(lead) });
            }
            const dupResMatch = urlPath.match(/^\/api\/leads\/duplicates\/(\d+)\/resolve$/);
            if (method === "POST" && dupResMatch) {
                const rid = Number(dupResMatch[1]);
                const rev = store.leadDuplicateReviews.find(x => x.company_id === currentCid && x.review_id === rid);
                if (!rev) return jsonResponse(404, { success: false, message: "DUPLICATE REVIEW RECORD NOT FOUND" });
                const d = parseBody(init);
                const action = String(d.action || "");
                const remark = String(d.remark || "").trim();
                if ((action === "reject_duplicate" || action === "approve_unique") && !remark) return jsonResponse(400, { success: false, message: "CHECKER REMARK IS REQUIRED" });
                const src = store.leads.find(x => x.lead_id === rev.lead_id);
                const target = store.leads.find(x => x.lead_id === rev.matched_lead_id);
                const now = new Date().toISOString();
                if (action === "approve_unique") {
                    rev.review_status = "Approved Unique";
                    if (src) src.verification_status = "Unverified";
                } else if (action === "merge") {
                    rev.review_status = "Merged";
                    if (src && target) {
                        const note = `Merged from ${src.lead_code} (${src.lead_source || "No source"}): ${src.contact_person_name || ""} ${src.contact_number || ""} ${src.additional_info || ""}`.trim();
                        target.additional_info = target.additional_info ? target.additional_info + "\n" + note : note;
                    }
                    if (src) { src.verification_status = "Merged"; src.merged_into_lead_id = rev.matched_lead_id; src.latest_remark = remark || "Merged into existing lead"; }
                } else if (action === "reject_duplicate") {
                    rev.review_status = "Rejected Duplicate";
                    if (src) { src.verification_status = "Duplicate Rejected"; src.latest_remark = remark; }
                }
                rev.checker_remark = remark; rev.reviewed_by = DEMO_USER.full_name; rev.reviewed_at = now;
                saveStore(store);
                return jsonResponse(200, { success: true, review: rev });
            }
            return jsonResponse(404, { success: false, message: "LEAD API ROUTE NOT FOUND" });
        }

        // --- CRM CUSTOMER FOLLOW-UP & ENQUIRY FOLLOW-UP PREVIEW ENDPOINTS ---
        if (urlPath === "/api/crm/customer-followups" || urlPath.startsWith("/api/crm/customer-followups/") || urlPath === "/api/crm/enquiry-followups" || urlPath.startsWith("/api/crm/enquiry-followups/")) {
            const CUST_FU_ACTS = ["General Account Follow-up", "Enquiry Follow-up", "Call / Discussion", "Service Feedback", "Complaint / Issue", "Resolved / Closed"];
            const ENQ_FU_ACTS = ["Enquiry Call / Discussion", "Rate / Quotation Follow-up", "Requirement Clarification", "Site / Route Verification", "Negotiation", "Decision Pending", "Final Outcome Recorded"];
            if (method === "GET" && urlPath === "/api/crm/customer-followups/meta") {
                return jsonResponse(200, { success: true, activities: CUST_FU_ACTS, enquiryActivities: ENQ_FU_ACTS });
            }
            if (method === "GET" && urlPath === "/api/crm/customer-followups") {
                const cidFilter = Number(parsed.searchParams.get("customer_id") || 0) || null;
                const incArch = parsed.searchParams.get("include_archived") === "true";
                const rows = (store.customerFollowups || [])
                    .filter(f => f.company_id === currentCid && (incArch || !f.is_archived) && (!cidFilter || Number(f.customer_id) === cidFilter))
                    .map(f => {
                        const c = (store.cstCustomers || []).find(x => x.company_id === currentCid && Number(x.customer_id) === Number(f.customer_id)) || {};
                        const e = f.enquiry_id ? ((store.cstEnquiries || []).find(x => x.company_id === currentCid && Number(x.enquiry_id) === Number(f.enquiry_id)) || {}) : {};
                        return { ...f, customer_code: c.customer_code || "", customer_name: c.customer_name || "", enquiry_status: e.enquiry_status || "" };
                    });
                return jsonResponse(200, { success: true, followups: rows, activities: CUST_FU_ACTS });
            }
            if (method === "POST" && urlPath === "/api/crm/customer-followups/save") {
                const d = parseBody(init);
                const customerId = Number(d.customer_id || 0);
                const cust = (store.cstCustomers || []).find(x => x.company_id === currentCid && Number(x.customer_id) === customerId);
                if (!cust) return jsonResponse(404, { success: false, message: "SELECTED CUSTOMER NOT FOUND IN CUSTOMER MASTER" });
                const activityType = String(d.activity_type || "").trim();
                if (!CUST_FU_ACTS.includes(activityType)) return jsonResponse(400, { success: false, message: "SELECT A VALID FOLLOW-UP ACTIVITY" });
                const remarks = String(d.remarks || "").trim();
                if (!remarks) return jsonResponse(400, { success: false, message: "CUSTOMER FEEDBACK / FOLLOW-UP NOTE IS REQUIRED" });
                let enquiryId = d.enquiry_id ? Number(d.enquiry_id) : null;
                let enquiryNumber = "";
                if (enquiryId !== null) {
                    const enq = (store.cstEnquiries || []).find(x => x.company_id === currentCid && Number(x.enquiry_id) === enquiryId);
                    if (!enq) return jsonResponse(404, { success: false, message: "SELECTED ENQUIRY NOT FOUND" });
                    if (Number(enq.customer_id) !== customerId) return jsonResponse(400, { success: false, message: "LINKED ENQUIRY DOES NOT BELONG TO THE SELECTED CUSTOMER" });
                    enquiryNumber = enq.enquiry_number || `ENQ-${enq.enquiry_id}`;
                }
                const now = new Date().toISOString();
                const fu = {
                    followup_id: store.nextCustomerFollowupId++, company_id: currentCid, customer_id: customerId,
                    enquiry_id: enquiryId, enquiry_number: enquiryNumber, activity_type: activityType,
                    next_followup_date: d.next_followup_date || null, remarks,
                    is_done: false, is_archived: false, logged_by: DEMO_USER.full_name, created_at: now, updated_at: now
                };
                store.customerFollowups.unshift(fu);
                saveStore(store);
                return jsonResponse(201, { success: true, followup: { ...fu, customer_code: cust.customer_code, customer_name: cust.customer_name } });
            }
            const cfTog = urlPath.match(/^\/api\/crm\/customer-followups\/(\d+)\/toggle$/);
            if (method === "POST" && cfTog) {
                const f = (store.customerFollowups || []).find(x => x.company_id === currentCid && x.followup_id === Number(cfTog[1]) && !x.is_archived);
                if (!f) return jsonResponse(404, { success: false, message: "CUSTOMER FOLLOW-UP NOT FOUND" });
                f.is_done = !f.is_done; f.updated_at = new Date().toISOString();
                saveStore(store);
                return jsonResponse(200, { success: true, followup: f });
            }
            const cfArc = urlPath.match(/^\/api\/crm\/customer-followups\/(\d+)\/archive$/);
            if (method === "POST" && cfArc) {
                const f = (store.customerFollowups || []).find(x => x.company_id === currentCid && x.followup_id === Number(cfArc[1]));
                if (!f) return jsonResponse(404, { success: false, message: "CUSTOMER FOLLOW-UP NOT FOUND" });
                f.is_archived = true; f.updated_at = new Date().toISOString();
                saveStore(store);
                return jsonResponse(200, { success: true, followup: f });
            }
            if (method === "GET" && urlPath === "/api/crm/enquiry-followups") {
                const eid = Number(parsed.searchParams.get("enquiry_id") || 0) || null;
                const rows = (store.enquiryFollowups || [])
                    .filter(f => f.company_id === currentCid && (!eid || Number(f.enquiry_id) === eid))
                    .map(f => {
                        const e = (store.cstEnquiries || []).find(x => x.company_id === currentCid && Number(x.enquiry_id) === Number(f.enquiry_id)) || {};
                        return { ...f, enquiry_number: e.enquiry_number || "", customer_name: e.customer_name || "", enquiry_status: e.enquiry_status || "" };
                    });
                return jsonResponse(200, { success: true, followups: rows, activities: ENQ_FU_ACTS });
            }
            if (method === "POST" && urlPath === "/api/crm/enquiry-followups/save") {
                const d = parseBody(init);
                const enquiryId = Number(d.enquiry_id || 0);
                const enq = (store.cstEnquiries || []).find(x => x.company_id === currentCid && Number(x.enquiry_id) === enquiryId);
                if (!enq) return jsonResponse(404, { success: false, message: "SELECTED ENQUIRY NOT FOUND" });
                const activityType = String(d.activity_type || "").trim();
                if (!ENQ_FU_ACTS.includes(activityType)) return jsonResponse(400, { success: false, message: "SELECT A VALID ENQUIRY FOLLOW-UP ACTIVITY" });
                const remarks = String(d.remarks || "").trim();
                if (!remarks) return jsonResponse(400, { success: false, message: "ENQUIRY FOLLOW-UP REMARKS REQUIRED" });
                const now = new Date().toISOString();
                const fu = {
                    followup_id: store.nextEnquiryFollowupId++, company_id: currentCid, enquiry_id: enquiryId,
                    followup_date: d.followup_date || now.slice(0, 10), activity_type: activityType, remarks,
                    next_followup_date: d.next_followup_date || null, logged_by: DEMO_USER.full_name, created_at: now
                };
                if (d.enquiry_status && ["Draft", "Open", "In Progress", "Quoted", "Won", "Lost", "Closed", "Cancelled"].includes(String(d.enquiry_status))) {
                    enq.enquiry_status = String(d.enquiry_status);
                }
                store.enquiryFollowups.unshift(fu);
                saveStore(store);
                return jsonResponse(201, { success: true, followup: { ...fu, enquiry_number: enq.enquiry_number, customer_name: enq.customer_name, enquiry_status: enq.enquiry_status } });
            }
            return jsonResponse(404, { success: false, message: "CRM FOLLOW-UP API NOT FOUND" });
        }

        // --- CST-01 & ENQ-01 Client Preview Endpoints ---
        if (method === "GET" && urlPath === "/api/cst/doc-types") {
            const list = (store.customerDocTypes || []).filter(t => t.company_id === null || t.company_id === currentCid);
            return jsonResponse(200, { success: true, docTypes: list });
        }

        if (method === "POST" && urlPath === "/api/cst/doc-types") {
            const d = parseBody(init);
            const name = String(d.type_name || d.typeName || "").trim();
            if (!name) return jsonResponse(400, { success: false, message: "DOCUMENT TYPE NAME IS REQUIRED" });
            const dup = (store.customerDocTypes || []).find(t => (t.company_id === null || t.company_id === currentCid) && t.type_name.toLowerCase() === name.toLowerCase());
            if (dup) return jsonResponse(200, { success: true, docType: dup });
            const item = { doc_type_id: store.nextDocTypeId++, company_id: currentCid, type_name: name, is_system_default: false };
            store.customerDocTypes.push(item);
            saveStore(store);
            return jsonResponse(201, { success: true, docType: item });
        }

        const docDownMatch = urlPath.match(/^\/api\/cst\/documents\/(\d+)\/download$/);
        if (method === "GET" && docDownMatch) {
            const docId = Number(docDownMatch[1]);
            const doc = (store.customerDocuments || []).find(x => x.company_id === currentCid && x.document_id === docId);
            if (!doc || !doc.file_data_url) return jsonResponse(404, { success: false, message: "DOCUMENT NOT FOUND" });
            const m = String(doc.file_data_url).match(/^data:([a-z0-9/+.-]+);base64,(.+)$/i);
            if (!m) return jsonResponse(404, { success: false, message: "INVALID DOCUMENT PAYLOAD" });
            const bin = atob(m[2]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const inline = parsed.searchParams.get("preview") === "1";
            return new Response(bytes, {
                status: 200,
                headers: {
                    "Content-Type": doc.mime_type || m[1],
                    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${doc.file_name || "document"}"`
                }
            });
        }

        if (method === "GET" && urlPath === "/api/cst/verification-queue") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const vFilter = (parsed.searchParams.get("status") || "").trim().toLowerCase();
            const queue = store.cstCustomers
                .filter(c => c.company_id === currentCid && (!vFilter || String(c.overall_verification_status || "Pending").toLowerCase() === vFilter))
                .map(c => {
                    const enr = enrichCstCustomer(c);
                    const docs = enr.documents || [];
                    const ts = enr.tab_verification_status || {};
                    const lt = enr.tab_verifications || {};
                    const confirmedTabs = ["tab1", "tab2", "tab3", "tab4", "tab5"].filter(tid => Boolean(ts[tid]?.makerChecked ?? lt[tid])).length;
                    return {
                        ...enr,
                        confirmed_tabs_count: confirmedTabs,
                        attached_docs_count: docs.filter(d => d.has_file).length,
                        pending_docs_count: docs.filter(d => d.verification_status === "Pending").length,
                        rejected_docs_count: docs.filter(d => d.verification_status === "Rejected").length,
                        requested_docs_count: docs.filter(d => d.verification_status === "Requested").length,
                        verified_docs_count: docs.filter(d => d.verification_status === "Verified" || d.verification_status === "Overridden").length
                    };
                })
                .filter(c => !q || [c.customer_code, c.customer_name, c.pan_number, c.gstin_number, c.maker_checked_by, c.branch_name].some(v => String(v || "").toLowerCase().includes(q)));
            const companyContext = store.companies.find(c => c.company_id === currentCid) || store.companies[0] || null;
            return jsonResponse(200, { success: true, queue, companyContext });
        }

        if (method === "GET" && urlPath === "/api/cst/customers") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const statusFilter = (parsed.searchParams.get("status") || "").trim().toLowerCase();
            const list = store.cstCustomers
                .filter(c => c.company_id === currentCid && (!statusFilter || String(c.customer_status || "").toLowerCase() === statusFilter))
                .map(enrichCstCustomer)
                .filter(c => !q || [c.customer_code, c.customer_name, c.trade_name, c.customer_type, c.primary_contact_person, c.mobile_number, c.city, c.state, c.pan_number, c.gstin_number, c.branch_name, c.branch_code, c.branch_label].some(v => String(v || "").toLowerCase().includes(q)));
            const companyContext = store.companies.find(c => c.company_id === currentCid) || store.companies[0] || null;
            return jsonResponse(200, { success: true, customers: list, companyContext });
        }

        const cstOneMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)$/);
        if (method === "GET" && cstOneMatch) {
            const id = Number(cstOneMatch[1]);
            const c = store.cstCustomers.find(x => x.company_id === currentCid && x.customer_id === id);
            if (!c) return jsonResponse(404, { success: false, message: "CUSTOMER NOT FOUND" });
            const companyContext = store.companies.find(x => x.company_id === currentCid) || store.companies[0] || null;
            return jsonResponse(200, { success: true, customer: enrichCstCustomer(c), companyContext });
        }

        if (method === "POST" && urlPath === "/api/cst/customers/save") {
            const d = parseBody(init);
            if (!String(d.customer_name || "").trim()) return jsonResponse(400, { success: false, message: "CUSTOMER NAME IS REQUIRED" });
            if (!String(d.primary_contact_person || "").trim()) return jsonResponse(400, { success: false, message: "PRIMARY CONTACT PERSON IS REQUIRED" });
            if (!String(d.mobile_number || "").trim()) return jsonResponse(400, { success: false, message: "VALID MOBILE NUMBER IS REQUIRED" });
            if (!String(d.email_address || "").trim()) return jsonResponse(400, { success: false, message: "VALID EMAIL ADDRESS IS REQUIRED" });

            const reqBranchId = d.branch_id ? Number(d.branch_id) : null;
            const resolvedBr = (reqBranchId ? store.branches.find(b => b.company_id === currentCid && b.branch_id === reqBranchId) : null) || resolveDefaultBranchForCompany(currentCid);

            const now = new Date().toISOString();
            const actor = DEMO_USER.username.toUpperCase();
            const anyMaker = ["tab1", "tab2", "tab3", "tab4", "tab5"].some(k => d.tab_verification_status?.[k]?.makerChecked ?? d.tab_verifications?.[k]);
            let saved;
            if (d.customer_id) {
                saved = store.cstCustomers.find(x => x.company_id === currentCid && x.customer_id === Number(d.customer_id));
                if (!saved) return jsonResponse(404, { success: false, message: "CUSTOMER NOT FOUND" });
                Object.assign(saved, d, {
                    branch_id: resolvedBr ? resolvedBr.branch_id : (saved.branch_id || null),
                    pan_number: d.kyc_documents?.pan?.applicable ? (d.kyc_documents.pan.docNumber || null) : null,
                    gstin_number: d.kyc_documents?.gstin?.applicable ? (d.kyc_documents.gstin.docNumber || null) : null,
                    address_proof_number: d.kyc_documents?.address_proof?.applicable ? (d.kyc_documents.address_proof.docNumber || null) : null,
                    maker_checked_by: anyMaker ? (d.maker_checked_by || actor) : null,
                    maker_checked_at: anyMaker ? (saved.maker_checked_at || now) : null,
                    modified_by: actor,
                    modified_at: now,
                    verification_date: d.overall_verification_status && d.overall_verification_status !== "Pending" ? (saved.verification_date || now) : null
                });
            } else {
                const id = store.nextCstCustomerId++;
                saved = {
                    ...d,
                    customer_id: id,
                    company_id: currentCid,
                    branch_id: resolvedBr ? resolvedBr.branch_id : (store.activeBranchId || 1),
                    customer_code: nextYearSeqCode(store.cstCustomers, currentCid, "customer_code", "CST"),
                    customer_status: d.customer_status || "Active",
                    pan_number: d.kyc_documents?.pan?.applicable ? (d.kyc_documents.pan.docNumber || null) : null,
                    gstin_number: d.kyc_documents?.gstin?.applicable ? (d.kyc_documents.gstin.docNumber || null) : null,
                    address_proof_number: d.kyc_documents?.address_proof?.applicable ? (d.kyc_documents.address_proof.docNumber || null) : null,
                    created_by: actor,
                    created_by_user_id: DEMO_USER.user_id,
                    maker_checked_by: anyMaker ? actor : null,
                    maker_checked_at: anyMaker ? now : null,
                    created_at: now,
                    modified_by: actor,
                    modified_at: now,
                    verification_date: d.overall_verification_status && d.overall_verification_status !== "Pending" ? now : null,
                    superadmin_override: {}
                };
                store.cstCustomers.unshift(saved);
            }
            syncPreviewCustomerDocs(saved, actor);
            saveStore(store);
            const companyContext = store.companies.find(x => x.company_id === currentCid) || store.companies[0] || null;
            return jsonResponse(d.customer_id ? 200 : 201, { success: true, customer: enrichCstCustomer(saved), companyContext });
        }

        const cstVerifyMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)\/verify$/);
        if (method === "POST" && cstVerifyMatch) {
            const custId = Number(cstVerifyMatch[1]);
            const c = store.cstCustomers.find(x => x.company_id === currentCid && x.customer_id === custId);
            if (!c) return jsonResponse(404, { success: false, message: "CUSTOMER NOT FOUND" });
            const d = parseBody(init);
            const action = String(d.action || "");
            const actor = DEMO_USER.username.toUpperCase();
            const now = new Date().toISOString();
            c.tab_verification_status = c.tab_verification_status || {};
            c.other_documents = Array.isArray(c.other_documents) ? c.other_documents : [];
            c.additional_doc_requests = Array.isArray(c.additional_doc_requests) ? c.additional_doc_requests : [];

            if (action === "approve_doc" || action === "reject_doc") {
                const isReject = action === "reject_doc";
                const remark = String(d.remark || "").trim();
                if (isReject && !remark) return jsonResponse(400, { success: false, message: "REJECTION REMARK IS REQUIRED" });
                const newSt = isReject ? "Rejected" : "Verified";
                const doc = (store.customerDocuments || []).find(x => x.company_id === currentCid && x.customer_id === custId && (d.document_id ? x.document_id === Number(d.document_id) : (x.doc_category === d.doc_category && x.doc_key === d.doc_key)));
                if (doc) {
                    doc.verification_status = newSt;
                    doc.checker_remark = remark;
                    doc.verified_by = actor;
                    doc.verified_at = now;
                }
                const cat = d.doc_category || doc?.doc_category;
                const key = d.doc_key || doc?.doc_key;
                if (cat === "standard" && c.kyc_documents?.[key]) {
                    Object.assign(c.kyc_documents[key], { verificationStatus: newSt, checkerRemark: remark, verifiedBy: actor });
                } else if (cat === "bank_cheque" && c.bank_details) {
                    Object.assign(c.bank_details, { verificationStatus: newSt, checkerRemark: remark, verifiedBy: actor });
                } else if (cat === "other") {
                    const od = c.other_documents.find(o => o.docKey === key);
                    if (od) Object.assign(od, { verificationStatus: newSt, checkerRemark: remark, verifiedBy: actor });
                } else if (cat === "additional_request") {
                    const rq = c.additional_doc_requests.find(r => r.docKey === key);
                    if (rq) Object.assign(rq, { verificationStatus: newSt, checkerRemark: remark || rq.checkerRemark, verifiedBy: actor, verifiedAt: now });
                }
                if (isReject) {
                    c.overall_verification_status = "Rejected";
                    c.verification_remarks = `${doc?.doc_name || key}: ${remark}`;
                }
            } else if (action === "approve_tab" || action === "reject_tab") {
                const isReject = action === "reject_tab";
                const remark = String(d.remark || "").trim();
                if (isReject && !remark) return jsonResponse(400, { success: false, message: "TAB REJECTION REMARK IS REQUIRED" });
                const tid = String(d.tab_id || "");
                c.tab_verification_status[tid] = {
                    ...(c.tab_verification_status[tid] || {}),
                    makerChecked: Boolean(c.tab_verification_status[tid]?.makerChecked ?? c.tab_verifications?.[tid]),
                    checkerStatus: isReject ? "Rejected" : "Approved",
                    checkerRemark: remark,
                    checkerBy: actor,
                    checkerAt: now
                };
                if (isReject) {
                    c.overall_verification_status = "Rejected";
                    c.verification_remarks = `${tid.toUpperCase()}: ${remark}`;
                }
            } else if (action === "request_additional_doc") {
                const docName = String(d.doc_name || "").trim();
                if (!docName) return jsonResponse(400, { success: false, message: "REQUESTED DOCUMENT NAME IS REQUIRED" });
                const docKey = d.doc_key || `req_${Date.now()}`;
                const savedReq = upsertPreviewDoc(currentCid, custId, {
                    docCategory: "additional_request", docKey, docName, docType: "Additional Request",
                    isMandatory: Boolean(d.is_mandatory), verificationStatus: "Requested", checkerRemark: d.remark || "", actor
                });
                const rqEntry = {
                    docKey, docName, docNumber: "", isMandatory: Boolean(d.is_mandatory), checkerRemark: d.remark || "",
                    attachment: null, verificationStatus: "Requested", requestedBy: actor, requestedAt: now, document_id: savedReq.document_id
                };
                const idx = c.additional_doc_requests.findIndex(r => r.docKey === docKey);
                if (idx >= 0) c.additional_doc_requests[idx] = rqEntry; else c.additional_doc_requests.push(rqEntry);
                c.overall_verification_status = "Pending";
                c.verification_remarks = d.remark || `Additional Document Requested: ${docName}`;
            } else if (action === "submit_additional_doc") {
                const docKey = String(d.doc_key || "");
                const rq = c.additional_doc_requests.find(r => r.docKey === docKey);
                const savedSub = upsertPreviewDoc(currentCid, custId, {
                    docCategory: "additional_request", docKey, docName: rq?.docName || d.doc_name || "Additional Document",
                    docType: "Additional Request", docNumber: d.doc_number || "", attachment: d.attachment,
                    verificationStatus: "Pending", checkerRemark: rq?.checkerRemark || "", actor
                });
                if (rq) {
                    rq.docNumber = d.doc_number || "";
                    rq.verificationStatus = "Pending";
                    if (d.attachment) rq.attachment = { ...d.attachment, document_id: savedSub.document_id, file_url: savedSub.file_url };
                }
            } else if (action === "approve_customer") {
                c.overall_verification_status = "Verified";
                c.verification_remarks = d.remark || "Approved by Verification Desk";
                c.verified_by = actor;
                c.verified_at = now;
                c.verification_date = now;
                (store.customerDocuments || []).filter(x => x.company_id === currentCid && x.customer_id === custId && x.verification_status === "Pending").forEach(x => {
                    x.verification_status = "Verified"; x.verified_by = actor; x.verified_at = now;
                });
            } else if (action === "reject_customer") {
                const remark = String(d.remark || "").trim();
                if (!remark) return jsonResponse(400, { success: false, message: "REJECTION REMARK IS REQUIRED" });
                c.overall_verification_status = "Rejected";
                c.verification_remarks = remark;
                c.verified_by = actor;
                c.verified_at = now;
            } else if (action === "superadmin_override") {
                const reason = String(d.override_reason || "").trim();
                if (!reason) return jsonResponse(400, { success: false, message: "OVERRIDE REASON IS REQUIRED" });
                if (!d.declaration_attachment?.dataUrl) return jsonResponse(400, { success: false, message: "SIGNED DECLARATION ATTACHMENT IS MANDATORY" });
                const savedDecl = upsertPreviewDoc(currentCid, custId, {
                    docCategory: "override_declaration", docKey: "signed_declaration", docName: "Signed Management Override Declaration",
                    docType: "Signed Declaration", docNumber: "OVERRIDE-DECL", attachment: d.declaration_attachment,
                    verificationStatus: "Overridden", checkerRemark: reason, actor
                });
                (store.customerDocuments || []).filter(x => x.company_id === currentCid && x.customer_id === custId && x.doc_category !== "override_declaration" && ["Pending", "Rejected", "Requested"].includes(x.verification_status)).forEach(x => {
                    x.verification_status = "Overridden"; x.verified_by = actor; x.verified_at = now;
                });
                c.overall_verification_status = "Verified";
                c.verification_remarks = `SUPERADMIN OVERRIDE APPROVED: ${reason}`;
                c.verified_by = actor;
                c.verified_at = now;
                c.verification_date = now;
                c.superadmin_override = {
                    overridden: true, reason, document_id: savedDecl.document_id,
                    file_name: savedDecl.file_name, file_url: savedDecl.file_url,
                    overridden_by: actor, overridden_at: now
                };
            }
            c.modified_by = actor;
            c.modified_at = now;
            saveStore(store);
            return jsonResponse(200, { success: true, customer: enrichCstCustomer(c) });
        }

        function enrichEnquiry(e) {
            const ch = e.lead_channel_id ? store.leadChannels.find(x => x.channel_id === Number(e.lead_channel_id)) : null;
            const recEmp = e.received_by_employee_id ? store.employees.find(x => x.employee_id === Number(e.received_by_employee_id)) : null;
            const hanEmp = e.handled_by_employee_id ? store.employees.find(x => x.employee_id === Number(e.handled_by_employee_id)) : null;
            const defBr = resolveDefaultBranchForCompany(e.company_id || currentCid);
            const effBrId = e.assigned_branch_id || e.branch_id;
            const br = (effBrId ? store.branches.find(x => x.branch_id === Number(effBrId)) : null) || defBr;
            const lead = e.lead_id ? store.leads.find(x => Number(x.lead_id) === Number(e.lead_id)) : null;
            const eqType = e.enquiry_type_id ? (store.enqMasters?.enquiry_types || []).find(x => Number(x.enquiry_type_id) === Number(e.enquiry_type_id)) : null;
            const cat = e.primary_goods_category_id ? (store.enqMasters?.goods_categories || []).find(x => Number(x.goods_category_id) === Number(e.primary_goods_category_id)) : null;
            const p0 = (Array.isArray(e.pickup_locations) && e.pickup_locations[0]) || (Array.isArray(e.loading_points) && e.loading_points[0]) || null;
            const d0 = (Array.isArray(e.delivery_locations) && e.delivery_locations[0]) || (Array.isArray(e.unloading_points) && e.unloading_points[0]) || null;
            const originDisplay = e.origin_display || (p0 ? [p0.city || p0.pickup_city, p0.state || p0.pickup_state].filter(Boolean).join(", ") : "");
            const destDisplay = e.destination_display || (d0 ? [d0.city || d0.delivery_city, d0.state || d0.delivery_state].filter(Boolean).join(", ") : "");
            return {
                ...e,
                enquiry_type_name: eqType?.master_name || e.enquiry_type_name || null,
                cargo_category_name: cat?.master_name || e.cargo_category_name || e.cargo_category || null,
                linked_lead_code: lead?.lead_code || e.linked_lead_code || null,
                origin_display: originDisplay || null,
                destination_display: destDisplay || null,
                assigned_branch_id: br?.branch_id || e.assigned_branch_id || null,
                linked_channel_code: ch?.channel_code || null,
                linked_channel_name: ch?.channel_name || null,
                linked_channel_source_type: ch?.lead_source_type || null,
                linked_channel_status: ch?.status || null,
                received_by_code: recEmp?.employee_code || null,
                received_by_name: recEmp?.employee_name || null,
                received_by_department: recEmp?.department || null,
                received_by_status: recEmp?.status || null,
                handled_by_code: hanEmp?.employee_code || null,
                handled_by_name: hanEmp?.employee_name || null,
                handled_by_department: hanEmp?.department || null,
                handled_by_status: hanEmp?.status || null,
                assigned_branch_code: br?.branch_code || null,
                assigned_branch_name: br?.branch_name || null,
                assigned_branch_status: br?.is_active,
                assigned_branch_label: br ? formatBranchAssignmentLabel(br) : (e.assigned_branch || "")
            };
        }

        // --- Assignment Branches, Employee Master (EMP-01) & Lead Channel Master (LCH-01) ---
        if (method === "GET" && urlPath === "/api/crm/assignment-branches") {
            const includeId = Number(parsed.searchParams.get("includeId")) || 0;
            const statusFilter = (parsed.searchParams.get("status") || "active").toLowerCase();
            const list = store.branches
                .filter(b => b.company_id === currentCid && (
                    statusFilter === "all" ||
                    (statusFilter === "inactive" ? !b.is_active : (b.is_active || b.branch_id === includeId))
                ))
                .sort((a, b) => Number(b.is_default) - Number(a.is_default) || String(a.branch_name).localeCompare(String(b.branch_name)))
                .map(b => {
                    const fmt = formatBranchForList(store, b);
                    return { ...fmt, display_label: formatBranchAssignmentLabel(b) };
                });
            return jsonResponse(200, { success: true, branches: list });
        }

        if (method === "GET" && urlPath === "/api/employees") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const statusFilter = (parsed.searchParams.get("status") || "").trim().toLowerCase();
            const includeId = Number(parsed.searchParams.get("includeId")) || 0;
            const list = store.employees
                .filter(e => e.company_id === currentCid)
                .map(e => {
                    const br = store.branches.find(b => b.branch_id === Number(e.assigned_branch_id));
                    return { ...e, branch_name: br?.branch_name || "", assigned_branch_label: formatBranchAssignmentLabel(br) };
                })
                .filter(e =>
                    (!statusFilter || statusFilter === "all" || String(e.status || "Active").toLowerCase() === statusFilter || (includeId > 0 && e.employee_id === includeId)) &&
                    (!q || [e.employee_code, e.employee_name, e.department, e.designation, e.mobile_number, e.email, e.branch_name].some(v => String(v || "").toLowerCase().includes(q)))
                );
            return jsonResponse(200, { success: true, employees: list });
        }

        const empOneMatch = urlPath.match(/^\/api\/employees\/(\d+)$/);
        if (method === "GET" && empOneMatch) {
            const id = Number(empOneMatch[1]);
            const emp = store.employees.find(x => x.company_id === currentCid && x.employee_id === id);
            if (!emp) return jsonResponse(404, { success: false, message: "EMPLOYEE NOT FOUND" });
            const br = store.branches.find(b => b.branch_id === Number(emp.assigned_branch_id));
            return jsonResponse(200, { success: true, employee: { ...emp, branch_name: br?.branch_name || "", assigned_branch_label: formatBranchAssignmentLabel(br) } });
        }

        if (method === "POST" && urlPath === "/api/employees/save") {
            const d = parseBody(init);
            if (!String(d.employee_name || "").trim()) return jsonResponse(400, { success: false, message: "EMPLOYEE NAME IS REQUIRED" });
            if (!String(d.department || "").trim()) return jsonResponse(400, { success: false, message: "DEPARTMENT IS REQUIRED" });
            const reqBranchId = d.assigned_branch_id ? Number(d.assigned_branch_id) : null;
            const br = (reqBranchId ? store.branches.find(b => b.company_id === currentCid && b.branch_id === reqBranchId) : null) || resolveDefaultBranchForCompany(currentCid);
            if (!br) return jsonResponse(400, { success: false, message: "ASSIGNED BRANCH IS REQUIRED" });
            const now = new Date().toISOString();
            const actor = DEMO_USER.username.toUpperCase();
            let saved;
            if (d.employee_id) {
                saved = store.employees.find(x => x.company_id === currentCid && x.employee_id === Number(d.employee_id));
                if (!saved) return jsonResponse(404, { success: false, message: "EMPLOYEE NOT FOUND" });
                if (!br.is_active && Number(saved.assigned_branch_id) !== br.branch_id) {
                    return jsonResponse(400, { success: false, message: "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED" });
                }
                Object.assign(saved, {
                    employee_name: String(d.employee_name).trim(),
                    mobile_number: d.mobile_number || null,
                    email: d.email || null,
                    department: String(d.department).trim(),
                    designation: d.designation || null,
                    assigned_branch_id: br.branch_id,
                    status: d.status || "Active",
                    updated_by: actor,
                    updated_at: now
                });
            } else {
                if (!br.is_active) return jsonResponse(400, { success: false, message: "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED" });
                const id = store.nextEmployeeId++;
                saved = {
                    employee_id: id,
                    company_id: currentCid,
                    employee_code: nextYearSeqCode(store.employees, currentCid, "employee_code", "EMP"),
                    employee_name: String(d.employee_name).trim(),
                    mobile_number: d.mobile_number || null,
                    email: d.email || null,
                    department: String(d.department).trim(),
                    designation: d.designation || null,
                    assigned_branch_id: br.branch_id,
                    status: d.status || "Active",
                    created_by: actor,
                    created_at: now,
                    updated_by: actor,
                    updated_at: now
                };
                store.employees.push(saved);
            }
            saveStore(store);
            return jsonResponse(d.employee_id ? 200 : 201, {
                success: true,
                employee: { ...saved, branch_code: br.branch_code, branch_name: br.branch_name, assigned_branch_label: formatBranchAssignmentLabel(br) }
            });
        }

        if (method === "POST" && urlPath === "/api/employees/toggle-status") {
            const d = parseBody(init);
            const emp = store.employees.find(x => x.company_id === currentCid && x.employee_id === Number(d.employee_id));
            if (!emp) return jsonResponse(404, { success: false, message: "EMPLOYEE NOT FOUND" });
            emp.status = d.status || (String(emp.status).toLowerCase() === "active" ? "Inactive" : "Active");
            emp.updated_by = DEMO_USER.username.toUpperCase();
            emp.updated_at = new Date().toISOString();
            saveStore(store);
            return jsonResponse(200, { success: true, employee: emp });
        }

        if (method === "GET" && urlPath === "/api/lead-channels") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const statusFilter = (parsed.searchParams.get("status") || "").trim().toLowerCase();
            const includeId = Number(parsed.searchParams.get("includeId")) || 0;
            const list = store.leadChannels
                .filter(lc => lc.company_id === currentCid)
                .map(lc => {
                    const emp = store.employees.find(e => e.employee_id === Number(lc.responsible_employee_id));
                    const br = store.branches.find(b => b.branch_id === Number(lc.assigned_branch_id));
                    const planningCount = store.leadChannelPlanningHistory.filter(p => p.company_id === currentCid && p.channel_id === lc.channel_id).length;
                    return {
                        ...lc,
                        responsible_employee_code: emp?.employee_code || null,
                        responsible_employee_name: emp?.employee_name || null,
                        responsible_employee_department: emp?.department || lc.responsible_department || null,
                        responsible_employee_status: emp?.status || null,
                        branch_code: br?.branch_code || null,
                        branch_name: br?.branch_name || null,
                        assigned_branch_label: formatBranchAssignmentLabel(br),
                        planning_count: planningCount
                    };
                })
                .filter(lc =>
                    (!statusFilter || statusFilter === "all" || String(lc.status || "Active").toLowerCase() === statusFilter || (includeId > 0 && lc.channel_id === includeId)) &&
                    (!q || [lc.channel_code, lc.channel_name, lc.lead_source_type, lc.channel_category, lc.platform_provider, lc.campaign_name, lc.responsible_employee_name, lc.branch_name, lc.branch_code].some(v => String(v || "").toLowerCase().includes(q)))
                );
            return jsonResponse(200, { success: true, channels: list });
        }

        const lchOneMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)$/);
        if (method === "GET" && lchOneMatch) {
            const id = Number(lchOneMatch[1]);
            const lc = store.leadChannels.find(x => x.company_id === currentCid && x.channel_id === id);
            if (!lc) return jsonResponse(404, { success: false, message: "LEAD CHANNEL NOT FOUND" });
            const emp = store.employees.find(e => e.employee_id === Number(lc.responsible_employee_id));
            const br = store.branches.find(b => b.branch_id === Number(lc.assigned_branch_id));
            const planningHistory = store.leadChannelPlanningHistory
                .filter(p => p.company_id === currentCid && p.channel_id === id)
                .sort((a, b) => String(b.planning_month).localeCompare(String(a.planning_month)) || b.planning_id - a.planning_id);
            return jsonResponse(200, {
                success: true,
                channel: {
                    ...lc,
                    responsible_employee_code: emp?.employee_code || null,
                    responsible_employee_name: emp?.employee_name || null,
                    responsible_employee_department: emp?.department || lc.responsible_department || null,
                    responsible_employee_status: emp?.status || null,
                    branch_code: br?.branch_code || null,
                    branch_name: br?.branch_name || null,
                    assigned_branch_label: formatBranchAssignmentLabel(br)
                },
                planningHistory
            });
        }

        if (method === "POST" && urlPath === "/api/lead-channels/save") {
            const d = parseBody(init);
            if (!String(d.channel_name || "").trim()) return jsonResponse(400, { success: false, message: "CHANNEL NAME IS REQUIRED" });
            const existing = d.channel_id ? store.leadChannels.find(x => x.company_id === currentCid && x.channel_id === Number(d.channel_id)) : null;
            if (d.channel_id && !existing) return jsonResponse(404, { success: false, message: "LEAD CHANNEL NOT FOUND" });

            const respEmpId = d.responsible_employee_id ? Number(d.responsible_employee_id) : null;
            const emp = respEmpId ? store.employees.find(e => e.company_id === currentCid && e.employee_id === respEmpId) : null;
            if (respEmpId && !emp) return jsonResponse(404, { success: false, message: "RESPONSIBLE EMPLOYEE NOT FOUND" });
            if (emp && String(emp.status).toLowerCase() !== "active" && (!existing || Number(existing.responsible_employee_id) !== respEmpId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED" });
            }

            const reqBrId = d.assigned_branch_id ? Number(d.assigned_branch_id) : null;
            const br = (reqBrId ? store.branches.find(b => b.company_id === currentCid && b.branch_id === reqBrId) : null) || resolveDefaultBranchForCompany(currentCid);
            if (reqBrId && !br) return jsonResponse(404, { success: false, message: "ASSIGNED BRANCH NOT FOUND" });
            if (reqBrId && br && !br.is_active && (!existing || Number(existing.assigned_branch_id) !== reqBrId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED" });
            }
            const brId = br ? br.branch_id : null;

            const now = new Date().toISOString();
            const actor = DEMO_USER.username.toUpperCase();
            const fields = {
                ...d,
                channel_name: String(d.channel_name).trim(),
                responsible_employee_id: respEmpId,
                responsible_department: emp ? emp.department : null,
                assigned_branch_id: brId,
                updated_by: actor,
                updated_at: now
            };
            let saved;
            if (existing) {
                Object.assign(existing, fields);
                saved = existing;
            } else {
                const id = store.nextLeadChannelId++;
                saved = {
                    ...fields,
                    channel_id: id,
                    company_id: currentCid,
                    channel_code: nextYearSeqCode(store.leadChannels, currentCid, "channel_code", "LCH"),
                    status: d.status || "Active",
                    created_by: actor,
                    created_at: now
                };
                store.leadChannels.unshift(saved);
            }
            saveStore(store);
            return jsonResponse(d.channel_id ? 200 : 201, {
                success: true,
                channel: { ...saved, branch_code: br?.branch_code || null, branch_name: br?.branch_name || null, assigned_branch_label: formatBranchAssignmentLabel(br) }
            });
        }

        const lchPlanMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)\/planning$/);
        if (method === "POST" && lchPlanMatch) {
            const channelId = Number(lchPlanMatch[1]);
            const d = parseBody(init);
            const lc = store.leadChannels.find(x => x.company_id === currentCid && x.channel_id === channelId);
            if (!lc) return jsonResponse(404, { success: false, message: "LEAD CHANNEL NOT FOUND" });
            if (d.planning_id && d.status_only) {
                const rec = store.leadChannelPlanningHistory.find(p => p.company_id === currentCid && p.channel_id === channelId && p.planning_id === Number(d.planning_id));
                if (!rec) return jsonResponse(404, { success: false, message: "PLANNING RECORD NOT FOUND" });
                rec.planning_status = d.planning_status || rec.planning_status;
                saveStore(store);
                return jsonResponse(200, { success: true, planningRecord: rec });
            }
            if (!String(d.planning_month || "").trim()) return jsonResponse(400, { success: false, message: "PLANNING MONTH IS REQUIRED" });
            const id = store.nextPlanningId++;
            const rec = {
                planning_id: id,
                company_id: currentCid,
                channel_id: channelId,
                planning_code: nextYearSeqCode(store.leadChannelPlanningHistory, currentCid, "planning_code", "PLN"),
                planning_month: String(d.planning_month).trim(),
                planned_amount: d.planned_amount === "" || d.planned_amount == null ? null : Number(d.planned_amount),
                expected_enquiries: d.expected_enquiries === "" || d.expected_enquiries == null ? null : Number(d.expected_enquiries),
                expected_final_conversations: d.expected_final_conversations === "" || d.expected_final_conversations == null ? null : Number(d.expected_final_conversations),
                planning_status: d.planning_status || "Draft",
                remarks: d.remarks || null,
                created_by: DEMO_USER.username.toUpperCase(),
                created_at: new Date().toISOString()
            };
            store.leadChannelPlanningHistory.unshift(rec);
            saveStore(store);
            return jsonResponse(201, { success: true, planningRecord: rec });
        }

        // --- ENQ-01: 13 Dedicated Masters CRUD ---
        if (method === "GET" && urlPath === "/api/enq/masters") {
            const masters = Object.entries(ENQ_MASTER_DEFS).map(([key, def]) => ({
                key, pk: def.pk, label: def.label, extraCols: def.extra,
                active_count: (store.enqMasters[key] || []).filter(r => (r.company_id == null || r.company_id === currentCid) && r.status === "Active").length
            }));
            return jsonResponse(200, { success: true, masters });
        }

        const enqMstListMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)$/);
        if (enqMstListMatch && ENQ_MASTER_DEFS[enqMstListMatch[1]]) {
            const key = enqMstListMatch[1];
            const def = ENQ_MASTER_DEFS[key];
            const rows = store.enqMasters[key] || (store.enqMasters[key] = []);
            if (method === "GET") {
                const includeInactive = parsed.searchParams.get("include_inactive") === "true";
                const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
                const records = rows.filter(r =>
                    (r.company_id == null || r.company_id === currentCid) &&
                    (includeInactive || r.status === "Active") &&
                    (!q || [r.master_code, r.master_name, r.description].some(v => String(v || "").toLowerCase().includes(q)))
                );
                return jsonResponse(200, { success: true, master: { key, pk: def.pk, label: def.label, extraCols: def.extra }, records });
            }
            if (method === "POST") {
                const d = parseBody(init);
                const code = String(d.master_code || "").trim().toUpperCase();
                const name = String(d.master_name || "").trim();
                if (!code || !name) return jsonResponse(400, { success: false, message: "MASTER CODE AND NAME ARE REQUIRED" });
                if (key === "quantity_units" && !String(d.unit_symbol || "").trim()) return jsonResponse(400, { success: false, message: "UNIT SYMBOL IS REQUIRED" });
                const dup = rows.find(r => (r.company_id == null || r.company_id === currentCid) && (String(r.master_code).toUpperCase() === code || String(r.master_name).toLowerCase() === name.toLowerCase()));
                if (dup) return jsonResponse(409, { success: false, message: "DUPLICATE MASTER CODE OR NAME ALREADY EXISTS" });
                const nextId = rows.reduce((m, r) => Math.max(m, Number(r[def.pk]) || 0), 0) + 1;
                const now = new Date().toISOString();
                const actor = DEMO_USER.username.toUpperCase();
                const rec = {
                    [def.pk]: nextId,
                    company_id: currentCid,
                    master_code: code,
                    master_name: name,
                    description: d.description ? String(d.description).trim() : null,
                    status: d.status === "Inactive" ? "Inactive" : "Active",
                    created_by: actor,
                    created_at: now,
                    modified_by: actor,
                    modified_at: now
                };
                for (const c of def.extra) if (d[c] !== undefined) rec[c] = d[c] === "" ? null : d[c];
                rows.push(rec);
                saveStore(store);
                return jsonResponse(201, { success: true, record: rec });
            }
        }

        const enqMstOneMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)\/(\d+)$/);
        if (enqMstOneMatch && ENQ_MASTER_DEFS[enqMstOneMatch[1]] && (method === "PATCH" || method === "PUT")) {
            const key = enqMstOneMatch[1];
            const id = Number(enqMstOneMatch[2]);
            const def = ENQ_MASTER_DEFS[key];
            const rows = store.enqMasters[key] || [];
            const rec = rows.find(r => Number(r[def.pk]) === id);
            if (!rec) return jsonResponse(404, { success: false, message: "MASTER RECORD NOT FOUND" });
            if (rec.company_id == null) return jsonResponse(403, { success: false, message: "SYSTEM DEFAULT MASTER RECORDS ARE READ-ONLY" });
            if (rec.company_id !== currentCid) return jsonResponse(404, { success: false, message: "MASTER RECORD NOT FOUND" });
            const d = parseBody(init);
            if (d.master_code !== undefined) {
                const code = String(d.master_code || "").trim().toUpperCase();
                if (!code) return jsonResponse(400, { success: false, message: "MASTER CODE CANNOT BE EMPTY" });
                if (rows.some(r => r !== rec && (r.company_id == null || r.company_id === currentCid) && String(r.master_code).toUpperCase() === code)) {
                    return jsonResponse(409, { success: false, message: "DUPLICATE MASTER CODE ALREADY EXISTS" });
                }
                rec.master_code = code;
            }
            if (d.master_name !== undefined) {
                const name = String(d.master_name || "").trim();
                if (!name) return jsonResponse(400, { success: false, message: "MASTER NAME CANNOT BE EMPTY" });
                if (rows.some(r => r !== rec && (r.company_id == null || r.company_id === currentCid) && String(r.master_name).toLowerCase() === name.toLowerCase())) {
                    return jsonResponse(409, { success: false, message: "DUPLICATE MASTER NAME ALREADY EXISTS" });
                }
                rec.master_name = name;
            }
            if (d.description !== undefined) rec.description = d.description ? String(d.description).trim() : null;
            if (d.status === "Active" || d.status === "Inactive") rec.status = d.status;
            for (const c of def.extra) if (d[c] !== undefined) rec[c] = d[c] === "" ? null : d[c];
            rec.modified_by = DEMO_USER.username.toUpperCase();
            rec.modified_at = new Date().toISOString();
            saveStore(store);
            return jsonResponse(200, { success: true, record: rec });
        }

        if (method === "POST" && urlPath === "/api/enq/enquiries/create-lead") {
            const d = parseBody(init);
            const company_name = String(d.company_name || "").trim();
            const contact_person_name = String(d.contact_person_name || "").trim();
            const contact_number = String(d.contact_number || "").trim();
            if (!company_name || !contact_person_name || !contact_number) {
                return jsonResponse(400, { success: false, message: "COMPANY NAME, CONTACT PERSON AND CONTACT NUMBER ARE REQUIRED" });
            }
            const now = new Date();
            const lead = {
                lead_id: store.nextLeadId++,
                company_id: currentCid,
                branch_id: store.activeBranchId || 1,
                lead_code: nextYearSeqCode(store.leads, currentCid, "lead_code", "LD"),
                source_id: d.source_id ? Number(d.source_id) : null,
                company_name,
                contact_person_name,
                contact_number,
                address: String(d.address || "").trim(),
                entry_method: "enquiry_quick_add",
                verification_status: "Unverified",
                created_by: DEMO_USER.username.toUpperCase(),
                created_at: now.toISOString(),
                is_archived: false
            };
            store.leads.unshift(lead);
            saveStore(store);
            return jsonResponse(201, { success: true, lead });
        }

        if (method === "GET" && urlPath === "/api/enq/enquiries") {
            const q = (parsed.searchParams.get("q") || "").trim().toLowerCase();
            const statusFilter = (parsed.searchParams.get("status") || "").trim().toLowerCase();
            const customerIdFilter = Number(parsed.searchParams.get("customer_id") || 0) || null;
            const list = store.cstEnquiries
                .filter(e =>
                    e.company_id === currentCid &&
                    (!statusFilter || String(e.enquiry_status || "").toLowerCase() === statusFilter) &&
                    (!customerIdFilter || Number(e.customer_id) === customerIdFilter)
                )
                .map(enrichEnquiry)
                .filter(e => !q || [e.enquiry_number, e.customer_name, e.company_name, e.customer_code, e.linked_lead_code, e.commodity_name, e.load_type, e.enquiry_source, e.linked_channel_name, e.handled_by_name, e.assigned_branch_name, e.origin_display, e.destination_display].some(v => String(v || "").toLowerCase().includes(q)));
            return jsonResponse(200, { success: true, enquiries: list });
        }

        const enqOneMatch = urlPath.match(/^\/api\/enq\/enquiries\/(\d+)$/);
        if (method === "GET" && enqOneMatch) {
            const id = Number(enqOneMatch[1]);
            const e = store.cstEnquiries.find(x => x.company_id === currentCid && x.enquiry_id === id);
            if (!e) return jsonResponse(404, { success: false, message: "ENQUIRY NOT FOUND" });
            return jsonResponse(200, { success: true, enquiry: enrichEnquiry(e) });
        }

        if (method === "POST" && urlPath === "/api/enq/enquiries/save") {
            const d = parseBody(init);
            const isDraft = Boolean(d.is_draft);
            const isLeadSubject = String(d.subject_type || "").toLowerCase() === "lead" || (!d.customer_id && Boolean(d.lead_id));
            const cust = !isLeadSubject && d.customer_id ? store.cstCustomers.find(c => c.company_id === currentCid && c.customer_id === Number(d.customer_id)) : null;
            const lead = isLeadSubject && d.lead_id ? store.leads.find(l => l.company_id === currentCid && l.lead_id === Number(d.lead_id)) : null;
            if (!isLeadSubject && !cust && !isDraft) {
                return jsonResponse(400, { success: false, message: "REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01) OR LEAD MUST BE SELECTED" });
            }
            if (isLeadSubject && d.lead_id && !lead && !isDraft) {
                return jsonResponse(404, { success: false, message: "SELECTED LEAD NOT FOUND" });
            }
            if (!isDraft && !String(d.commodity_name || "").trim() && !(Array.isArray(d.cargo_items) && d.cargo_items.length && String(d.cargo_items[0].commodity_name || d.cargo_items[0].item_name || "").trim())) {
                return jsonResponse(400, { success: false, message: "COMMODITY / MATERIAL NAME IS REQUIRED" });
            }
            const pinRe = /^\d{6}$/;
            for (const loc of [
                ...(Array.isArray(d.pickup_locations) ? d.pickup_locations : []),
                ...(Array.isArray(d.delivery_locations) ? d.delivery_locations : []),
                ...(Array.isArray(d.loading_points) ? d.loading_points : []),
                ...(Array.isArray(d.unloading_points) ? d.unloading_points : [])
            ]) {
                const p = String(loc.pincode || loc.pin_code || loc.pinCode || "").trim();
                if (p && !pinRe.test(p)) return jsonResponse(400, { success: false, message: "PIN CODE MUST BE 6 DIGITS" });
            }

            const existing = d.enquiry_id ? store.cstEnquiries.find(x => x.company_id === currentCid && x.enquiry_id === Number(d.enquiry_id)) : null;
            if (d.enquiry_id && !existing) return jsonResponse(404, { success: false, message: "ENQUIRY NOT FOUND" });

            const leadChannelId = d.lead_channel_id ? Number(d.lead_channel_id) : null;
            const ch = leadChannelId ? store.leadChannels.find(x => x.company_id === currentCid && x.channel_id === leadChannelId) : null;
            if (leadChannelId && !ch) return jsonResponse(404, { success: false, message: "SELECTED LEAD CHANNEL NOT FOUND" });
            if (ch && String(ch.status).toLowerCase() !== "active" && (!existing || Number(existing.lead_channel_id) !== leadChannelId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE LEAD CHANNEL CANNOT BE NEWLY SELECTED" });
            }

            const recEmpId = d.received_by_employee_id ? Number(d.received_by_employee_id) : null;
            const recEmp = recEmpId ? store.employees.find(x => x.company_id === currentCid && x.employee_id === recEmpId) : null;
            if (recEmpId && !recEmp) return jsonResponse(404, { success: false, message: "RECEIVED BY EMPLOYEE NOT FOUND" });
            if (recEmp && String(recEmp.status).toLowerCase() !== "active" && (!existing || Number(existing.received_by_employee_id) !== recEmpId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED" });
            }

            const hanEmpId = d.handled_by_employee_id ? Number(d.handled_by_employee_id) : null;
            const hanEmp = hanEmpId ? store.employees.find(x => x.company_id === currentCid && x.employee_id === hanEmpId) : null;
            if (hanEmpId && !hanEmp) return jsonResponse(404, { success: false, message: "HANDLED BY EMPLOYEE NOT FOUND" });
            if (hanEmp && String(hanEmp.status).toLowerCase() !== "active" && (!existing || Number(existing.handled_by_employee_id) !== hanEmpId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED" });
            }

            const reqBrId = d.assigned_branch_id ? Number(d.assigned_branch_id) : null;
            const br = (reqBrId ? store.branches.find(x => x.company_id === currentCid && x.branch_id === reqBrId) : null) || resolveDefaultBranchForCompany(currentCid);
            if (reqBrId && !br) return jsonResponse(404, { success: false, message: "ASSIGNED BRANCH NOT FOUND" });
            if (reqBrId && br && !br.is_active && (!existing || Number(existing.assigned_branch_id) !== reqBrId)) {
                return jsonResponse(400, { success: false, message: "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED" });
            }
            const brId = br ? br.branch_id : null;

            const now = new Date();
            const actor = DEMO_USER.username.toUpperCase();
            const creditSnapshot = cust ? {
                customer_status: cust.customer_status,
                payment_terms: cust.payment_terms,
                credit_days: cust.credit_days,
                credit_limit: cust.credit_limit,
                default_currency: cust.default_currency,
                overall_verification_status: cust.overall_verification_status
            } : null;
            const resolvedFields = {
                subject_type: isLeadSubject ? "lead" : "customer",
                lead_id: lead ? lead.lead_id : (d.lead_id ? Number(d.lead_id) : null),
                customer_id: cust ? cust.customer_id : null,
                customer_code: cust ? cust.customer_code : null,
                customer_name: cust ? cust.customer_name : (lead ? lead.company_name : (d.company_name || "")),
                company_name: cust ? cust.customer_name : (lead ? lead.company_name : (d.company_name || "")),
                customer_type: cust ? cust.customer_type : (isLeadSubject ? "LEAD" : (d.customer_type || null)),
                contact_person: d.contact_person || lead?.contact_person_name || cust?.contact_person || "",
                mobile: d.mobile || lead?.contact_number || cust?.mobile || "",
                is_draft: isDraft,
                lead_channel_id: leadChannelId,
                enquiry_source: ch ? `${ch.channel_name} (${ch.lead_source_type} · ${ch.channel_code})` : (d.enquiry_source || null),
                received_by_employee_id: recEmpId,
                received_by_emp_id: recEmp ? `${recEmp.employee_code} | ${recEmp.employee_name}` : (recEmpId === null ? null : d.received_by_emp_id),
                handled_by_employee_id: hanEmpId,
                handled_by_emp_id: hanEmp ? `${hanEmp.employee_code} | ${hanEmp.employee_name}` : (hanEmpId === null ? null : d.handled_by_emp_id),
                assigned_department: hanEmp?.department || recEmp?.department || (recEmpId === null && hanEmpId === null ? null : d.assigned_department),
                assigned_branch_id: brId,
                assigned_branch: br ? formatBranchAssignmentLabel(br) : (d.assigned_branch || null),
                pickup_locations: Array.isArray(d.pickup_locations) ? d.pickup_locations : [],
                delivery_locations: Array.isArray(d.delivery_locations) ? d.delivery_locations : [],
                cargo_items: Array.isArray(d.cargo_items) ? d.cargo_items : [],
                hazardous_assessments: Array.isArray(d.hazardous_assessments) ? d.hazardous_assessments : [],
                equipment_requirements: Array.isArray(d.equipment_requirements) ? d.equipment_requirements : [],
                documents: Array.isArray(d.documents) ? d.documents : []
            };
            let saved;
            if (existing) {
                const nextVer = (Number(existing.enquiry_version) || 1) + 1;
                const hist = Array.isArray(existing.audit_history) ? [...existing.audit_history] : [];
                hist.unshift({ audit_id: hist.length + 1, action: isDraft ? "DRAFT_UPDATED" : "UPDATED", version: nextVer, changed_by: actor, changed_at: now.toISOString(), summary: `Updated to v${nextVer}` });
                Object.assign(existing, d, resolvedFields, {
                    branch_id: brId || existing.branch_id || store.activeBranchId || 1,
                    credit_status_snapshot: creditSnapshot,
                    enquiry_version: nextVer,
                    audit_history: hist,
                    modified_by: actor,
                    modified_at: now.toISOString()
                });
                saved = existing;
            } else {
                const id = store.nextCstEnquiryId++;
                saved = {
                    ...d,
                    ...resolvedFields,
                    enquiry_id: id,
                    company_id: currentCid,
                    branch_id: brId || store.activeBranchId || 1,
                    enquiry_number: nextYearSeqCode(store.cstEnquiries, currentCid, "enquiry_number", "ENQ"),
                    enquiry_date: now.toISOString().slice(0, 10),
                    enquiry_time: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }),
                    enquiry_datetime: now.toISOString(),
                    enquiry_status: d.enquiry_status || (isDraft ? "Draft" : "Open"),
                    enquiry_version: 1,
                    audit_history: [{ audit_id: 1, action: isDraft ? "DRAFT_CREATED" : "CREATED", version: 1, changed_by: actor, changed_at: now.toISOString(), summary: isDraft ? "Initial draft saved" : "Enquiry created" }],
                    credit_status_snapshot: creditSnapshot,
                    created_by: actor,
                    modified_by: actor,
                    modified_at: now.toISOString()
                };
                store.cstEnquiries.unshift(saved);
            }
            saveStore(store);
            return jsonResponse(existing ? 200 : 201, { success: true, enquiry: enrichEnquiry(saved) });
        }

        if (urlPath === "/api/lookup-master" && method === "GET") {
            const type = String(parsed.searchParams.get("type") || "").toUpperCase();
            const q = String(parsed.searchParams.get("q") || "").trim().toLowerCase();
            return jsonResponse(200, {
                success: true,
                values: store.lookupValues.filter(v => v.lookup_type === type && (!q || v.lookup_value.toLowerCase().includes(q)))
            });
        }

        if (urlPath === "/api/lookup-master" && method === "POST") {
            const d = parseBody(init);
            const item = { lookup_id: store.nextLookupId++, lookup_type: String(d.type || "").toUpperCase(), lookup_value: String(d.value || "").trim() };
            store.lookupValues.push(item);
            saveStore(store);
            return jsonResponse(201, { success: true, value: item });
        }

        if (method === "GET" && urlPath.startsWith("/api/lookup/")) {
            const val = urlPath.split("/")[3]?.toUpperCase().trim() || "";
            const cinStates = { WB: "West Bengal", DL: "Delhi", MH: "Maharashtra", KA: "Karnataka", TN: "Tamil Nadu", GJ: "Gujarat" };
            const gstStates = { "19": "West Bengal", "07": "Delhi", "27": "Maharashtra", "29": "Karnataka", "33": "Tamil Nadu", "24": "Gujarat" };
            const cinTypes = { PTC: "Private Limited Company", PLC: "Public Limited Company", LLP: "Limited Liability Partnership" };
            const panTypes = { C: "Private Limited Company", P: "Proprietorship", F: "Partnership / LLP" };
            const extracted = {};
            if (val.length === 21) {
                extracted.registered_state = cinStates[val.substring(6, 8)] || "";
                extracted.business_constitution = cinTypes[val.substring(12, 15)] || "";
            } else if (val.length === 15) {
                extracted.pan = val.substring(2, 12);
                extracted.registered_state = gstStates[val.substring(0, 2)] || "";
                extracted.business_constitution = panTypes[extracted.pan[3]] || "";
            }
            return jsonResponse(200, { success: true, source: "AUTO_DECODED", data: extracted });
        }

        if (method === "GET" && urlPath.startsWith("/api/pincode/")) {
            const pin = (urlPath.split("/")[3] || "").replace(/\D/g, "").slice(0, 6);
            if (!/^\d{6}$/.test(pin)) return jsonResponse(400, { success: false, message: "INVALID PIN CODE" });
            try {
                const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
                const t = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
                const liveRes = await nativeFetch("https://api.postalpincode.in/pincode/" + pin, ctrl ? { signal: ctrl.signal } : undefined);
                if (t) clearTimeout(t);
                if (liveRes.ok) {
                    const liveJson = await liveRes.json();
                    if (Array.isArray(liveJson) && liveJson[0]?.Status === "Success" && liveJson[0]?.PostOffice?.length) {
                        return jsonResponse(200, liveJson);
                    }
                }
            } catch {}
            const exactMap = {
                "700001": { District: "Kolkata", Block: "Kolkata", State: "West Bengal" },
                "700016": { District: "Kolkata", Block: "Park Street", State: "West Bengal" },
                "711101": { District: "Howrah", Block: "Howrah", State: "West Bengal" },
                "713201": { District: "Paschim Bardhaman", Block: "Durgapur", State: "West Bengal" },
                "400001": { District: "Mumbai", Block: "Fort", State: "Maharashtra" },
                "400072": { District: "Mumbai", Block: "Andheri East", State: "Maharashtra" },
                "400703": { District: "Thane", Block: "Vashi", State: "Maharashtra" },
                "411001": { District: "Pune", Block: "Pune", State: "Maharashtra" },
                "110001": { District: "New Delhi", Block: "Connaught Place", State: "Delhi" },
                "110020": { District: "South Delhi", Block: "Okhla", State: "Delhi" },
                "122001": { District: "Gurugram", Block: "Gurugram", State: "Haryana" },
                "201301": { District: "Gautam Buddha Nagar", Block: "Noida", State: "Uttar Pradesh" },
                "226001": { District: "Lucknow", Block: "Lucknow", State: "Uttar Pradesh" },
                "302001": { District: "Jaipur", Block: "Jaipur", State: "Rajasthan" },
                "380001": { District: "Ahmedabad", Block: "Ahmedabad", State: "Gujarat" },
                "395001": { District: "Surat", Block: "Surat", State: "Gujarat" },
                "452001": { District: "Indore", Block: "Indore", State: "Madhya Pradesh" },
                "492001": { District: "Raipur", Block: "Raipur", State: "Chhattisgarh" },
                "500001": { District: "Hyderabad", Block: "Hyderabad", State: "Telangana" },
                "530001": { District: "Visakhapatnam", Block: "Visakhapatnam", State: "Andhra Pradesh" },
                "560001": { District: "Bengaluru", Block: "Bengaluru", State: "Karnataka" },
                "600001": { District: "Chennai", Block: "Chennai", State: "Tamil Nadu" },
                "682001": { District: "Ernakulam", Block: "Kochi", State: "Kerala" },
                "751001": { District: "Khordha", Block: "Bhubaneswar", State: "Odisha" },
                "781001": { District: "Kamrup Metro", Block: "Guwahati", State: "Assam" },
                "800001": { District: "Patna", Block: "Patna", State: "Bihar" },
                "831001": { District: "East Singhbhum", Block: "Jamshedpur", State: "Jharkhand" },
                "834001": { District: "Ranchi", Block: "Ranchi", State: "Jharkhand" }
            };
            if (exactMap[pin]) return jsonResponse(200, [{ Status: "Success", PostOffice: [exactMap[pin]] }]);
            return jsonResponse(404, [{ Status: "Error", Message: "PIN lookup offline" }]);
        }

        if (method === "GET" && urlPath === "/api/admin/users") {
            return jsonResponse(200, {
                success: true,
                currentUserId: "1",
                users: store.users,
                companies: store.companies.map(c => ({ company_id: c.company_id, company_legal_name: c.company_legal_name, trade_display_name: c.trade_display_name })),
                access: store.userCompanyAccess,
                userPermissions: store.userPermissions
            });
        }

        if (method === "POST" && urlPath === "/api/admin/users/save") {
            const d = parseBody(init);
            let uid = d.userId ? String(d.userId) : null;
            if (uid) {
                const u = store.users.find(x => String(x.user_id) === uid);
                if (!u) return jsonResponse(404, { success: false, message: "USER NOT FOUND" });
                u.full_name = String(d.fullName || "").trim();
                u.username = String(d.username || "").trim().toLowerCase();
                u.can_create_company = Boolean(d.canCreateCompany);
                u.is_active = Boolean(d.isActive);
            } else {
                uid = String(store.nextUserId++);
                store.users.push({
                    user_id: uid,
                    full_name: String(d.fullName || "").trim(),
                    username: String(d.username || "").trim().toLowerCase(),
                    is_super_admin: false,
                    can_create_company: Boolean(d.canCreateCompany),
                    is_active: Boolean(d.isActive),
                    created_at: new Date().toISOString()
                });
            }
            store.userCompanyAccess = store.userCompanyAccess.filter(x => String(x.user_id) !== uid);
            for (const cid of new Set(d.companyIds || [])) {
                store.userCompanyAccess.push({ user_id: uid, company_id: Number(cid), is_active: true });
            }
            saveStore(store);
            return jsonResponse(200, { success: true, userId: uid });
        }

        if (method === "GET" && urlPath === "/api/admin/security/catalog") {
            return jsonResponse(200, {
                success: true,
                modules: modulesCatalog,
                resources: resourcesCatalog,
                actions: [
                    { action_code: "ENTRY", action_name: "ENTRY", display_order: 1 },
                    { action_code: "VIEW", action_name: "VIEW", display_order: 2 },
                    { action_code: "EDIT", action_name: "EDIT", display_order: 3 }
                ],
                resourceActions: resourceActions.map(([resource_code, action_code]) => ({ resource_code, action_code })),
                fields: []
            });
        }

        if (method === "GET" && urlPath === "/api/admin/roles") {
            return jsonResponse(200, { success: true, roles: store.roles, permissions: [], fieldPermissions: [], assignments: [] });
        }

        if (method === "POST" && urlPath === "/api/admin/roles/save") {
            const d = parseBody(init);
            const rid = String(store.nextRoleId++);
            store.roles.push({ role_id: rid, company_id: Number(d.companyId), role_name: String(d.roleName || "").trim(), description: d.description || "", is_active: true });
            saveStore(store);
            return jsonResponse(200, { success: true, roleId: rid });
        }

        if (method === "POST" && urlPath === "/api/admin/users/permissions") {
            const d = parseBody(init);
            const cid = Number(d.companyId), uid = String(d.userId);
            store.userPermissions = store.userPermissions.filter(p => !(Number(p.company_id) === cid && String(p.user_id) === uid));
            for (const p of (d.permissions || [])) {
                store.userPermissions.push({ company_id: cid, user_id: uid, resource_code: p.resourceCode, action_code: p.actionCode, is_allowed: Boolean(p.isAllowed) });
            }
            saveStore(store);
            return jsonResponse(200, { success: true, saved: (d.permissions || []).length });
        }

        if (method === "POST" && (urlPath === "/api/admin/roles/permissions" || urlPath === "/api/admin/users/assign-role" || urlPath === "/api/admin/roles/field-permissions" || urlPath === "/api/admin/users/field-permissions")) {
            return jsonResponse(200, { success: true, saved: 0 });
        }

        if (method === "GET" && urlPath.startsWith("/api/customers/")) {
            const cid = Number(urlPath.split("/")[3] || currentCid);
            return jsonResponse(200, { success: true, customers: store.customers.filter(c => c.company_id === cid) });
        }

        if (method === "GET" && urlPath === "/api/branch/print-context") {
            const c = store.companies.find(x => x.company_id === currentCid) || null;
            const list = store.branches.filter(b => b.company_id === currentCid && b.is_active).map(b => formatBranchForList(store, b));
            const active = list.find(b => String(b.branch_id) === String(store.activeBranchId)) || list.find(b => b.is_default) || list[0] || null;
            return jsonResponse(200, { success: true, company: c, branch: active });
        }

        if (method === "GET" && urlPath === "/api/admin/audit") {
            return jsonResponse(200, { success: true, events: store.audit });
        }

        if (method === "GET" && (urlPath === "/api/transactions" || urlPath === "/api/transactions/recent")) {
            return jsonResponse(200, { success: true, transactions: [] });
        }

        if (method === "POST" && urlPath === "/api/transactions/favorite") {
            return jsonResponse(200, { success: true });
        }

        if (method === "POST" && urlPath === "/api/transactions/execute") {
            return jsonResponse(404, { success: false, message: "TRANSACTION NOT FOUND IN PREVIEW MODE" });
        }

        return jsonResponse(404, { success: false, message: "PREVIEW DEMO ROUTE NOT FOUND" });
    }

    let statusPromise = null;
    async function checkAvailability() {
        if (window.__erpStaticPreviewNoApi) return true;
        if (!statusPromise) {
            statusPromise = (async () => {
                try {
                    const res = await nativeFetch("/api/preview-status", { cache: "no-store" });
                    const ct = (res.headers.get("content-type") || "").toLowerCase();
                    if (res.status === 502 || res.status === 503 || res.status === 504) {
                        // Server cold-start / transient restart: DO NOT lock tab into demo mode.
                        statusPromise = null;
                        return false;
                    }
                    if (!res.ok || !ct.includes("application/json")) {
                        // Only treat explicit 404 HTML page as static preview host with no backend API.
                        if (res.status === 404 && ct.includes("text/html")) {
                            window.__erpStaticPreviewNoApi = true;
                            return true;
                        }
                        statusPromise = null;
                        return false;
                    }
                    const data = await res.json();
                    const available = Boolean(data.previewDemoAvailable);
                    if (!available) {
                        // Production database is active: clear any stale preview flag and never intercept /api/*.
                        window.__erpStaticPreviewNoApi = false;
                        setDemoActive(false);
                    }
                    return available;
                } catch {
                    // Transient network failure: retry next call instead of forcing offline demo mode forever.
                    statusPromise = null;
                    return false;
                }
            })();
        }
        return statusPromise;
    }

    async function extractInit(input, init) {
        if (typeof input === "string" || !(typeof Request !== "undefined" && input instanceof Request)) {
            return init || {};
        }
        const method = init?.method || input.method || "GET";
        let body = init?.body;
        if (body === undefined && method !== "GET" && method !== "HEAD") {
            try { body = await input.clone().text(); } catch {}
        }
        return { ...(init || {}), method, body };
    }

    async function patchedFetch(input, init) {
        const urlStr = typeof input === "string" ? input : input?.url || "";
        const parsed = new URL(urlStr, window.location.origin);
        if (parsed.origin !== window.location.origin || !parsed.pathname.startsWith("/api/")) {
            return nativeFetch(input, init);
        }

        const available = await checkAvailability();

        if (parsed.pathname === "/api/preview-status") {
            return jsonResponse(200, { success: true, previewDemoAvailable: available });
        }

        if (!available) {
            return nativeFetch(input, init);
        }

        if (parsed.pathname === "/api/auth/preview-demo") {
            setDemoActive(true);
            try {
                await nativeFetch("/api/auth/preview-demo", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: "{}"
                });
            } catch {}
            return jsonResponse(200, { success: true, user: DEMO_USER });
        }

        const isExcelTemplateReq =
            parsed.pathname === "/api/leads/template.xlsx" ||
            /^\/api\/std-masters\/[^/]+\/excel\/template$/i.test(parsed.pathname) ||
            (parsed.pathname === "/api/department-master" && parsed.searchParams.get("format") === "template") ||
            /^\/api\/emp-master\/excel\/(template|sample)$/i.test(parsed.pathname) ||
            parsed.pathname === "/api/vehicle-master-v2/excel/template" ||
            parsed.pathname === "/api/finance/tax-master/template.xlsx" ||
            parsed.pathname === "/api/finance/gst-classifications/template.xlsx" ||
            /^\/api\/finance\/gst-classifications\/tabs\/[^/]+\/template\.xlsx$/i.test(parsed.pathname) ||
            /^\/api\/tax-compliance\/[^/]+\/template\.xlsx$/i.test(parsed.pathname);
        if (isExcelTemplateReq && !window.__erpStaticPreviewNoApi) {
            const sendTpl = () => nativeFetch(input, { ...init, credentials: "same-origin" });
            let tplRes = await sendTpl();
            if (tplRes.status === 401 && isDemoActive()) {
                await nativeFetch("/api/auth/preview-demo", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: "{}"
                }).catch(() => {});
                tplRes = await sendTpl();
            }
            return tplRes;
        }

        if ((parsed.pathname.startsWith("/api/finance/gl-accounts") || parsed.pathname === "/api/vhc-basic" || parsed.pathname.startsWith("/api/vhc-basic/")) && !window.__erpStaticPreviewNoApi) {
            const sendLive = () => nativeFetch(input, { ...init, credentials: "same-origin" });
            try {
                let liveRes = await sendLive();
                if (liveRes.status === 401 && isDemoActive()) {
                    await nativeFetch("/api/auth/preview-demo", {
                        method: "POST",
                        credentials: "same-origin",
                        headers: { "Content-Type": "application/json" },
                        body: "{}"
                    });
                    liveRes = await sendLive();
                }
                return liveRes;
            } catch (err) {
                if (init?.signal?.aborted || err?.name === "AbortError") throw err;
                // Surface the real network error instead of silently routing VHC calls into demo stubs.
                throw err;
            }
        }

        if (isDemoActive() || window.__erpStaticPreviewNoApi) {
            const resolvedInit = await extractInit(input, init);
            return handleDemoApi(urlStr, resolvedInit);
        }

        try {
            const res = await nativeFetch(input, init);
            const ct = (res.headers.get("content-type") || "").toLowerCase();
            const disp = (res.headers.get("content-disposition") || "").toLowerCase();
            const isBinaryDownload = disp.includes("attachment") || /spreadsheetml|ms-excel|octet-stream|application\/pdf|image\//.test(ct);
            const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
            if (!ct.includes("application/json") && !isBinaryDownload && !isTransientGateway && res.status === 404 && ct.includes("text/html")) {
                // Static preview host returned an HTML 404 page instead of JSON API.
                window.__erpStaticPreviewNoApi = true;
                const resolvedInit = await extractInit(input, init);
                return handleDemoApi(urlStr, resolvedInit);
            }
            return res;
        } catch (err) {
            if (init?.signal?.aborted || err?.name === "AbortError") throw err;
            throw err;
        }
    }

    try {
        const desc = Object.getOwnPropertyDescriptor(window, "fetch") || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window), "fetch");
        if (!desc || desc.configurable !== false) {
            Object.defineProperty(window, "fetch", {
                value: patchedFetch,
                configurable: true,
                writable: true,
                enumerable: true
            });
        }
    } catch {
        try { window.fetch = patchedFetch; } catch {}
    }

    window.erpPreviewDemo = {
        fetch: patchedFetch,
        checkAvailability,
        isActive: isDemoActive,
        activate: () => setDemoActive(true),
        deactivate: () => setDemoActive(false)
    };
})();

