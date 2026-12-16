"use strict";

// In-memory preview demo store. Active ONLY when database/Supabase env vars are absent.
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

const companies = [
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
];
let nextCompanyId = 3;

const branches = [
    {
        branch_id: 1,
        company_id: 1,
        branch_code: "RJ-BR-0001",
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
        branch_code: "RJ-BR-0002",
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
        branch_code: "RJ-BR-0003",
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
        branch_code: "RJ-BR-0004",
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
];
let nextBranchId = 5;

const demoUsers = [
    { user_id: "1", full_name: "PREVIEW ADMINISTRATOR", username: "preview_admin", is_super_admin: true, can_create_company: true, is_active: true, created_at: "2026-01-01T00:00:00Z" },
    { user_id: "2", full_name: "ARJUN SHARMA", username: "arjun.ops", is_super_admin: false, can_create_company: false, is_active: true, created_at: "2026-02-10T00:00:00Z" },
    { user_id: "3", full_name: "PRIYA NAIR", username: "priya.branch", is_super_admin: false, can_create_company: false, is_active: true, created_at: "2026-03-05T00:00:00Z" }
];

const userBranchAccess = [
    { company_id: 1, branch_id: 1, user_id: "2" },
    { company_id: 1, branch_id: 2, user_id: "2" },
    { company_id: 1, branch_id: 2, user_id: "3" },
    { company_id: 1, branch_id: 3, user_id: "3" },
    { company_id: 2, branch_id: 4, user_id: "2" }
];

const customers = [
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
];
let nextCustomerId = 2;
const enquiries = [];
let nextEnquiryId = 1;

const cstCustomers = [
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
            pan: { applicable: true, docNumber: "AAACE1234K", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            gstin: { applicable: true, docNumber: "19AAACE1234K1Z1", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            tan: { applicable: true, docNumber: "CALE12345B", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            cin_llpin: { applicable: true, docNumber: "L27100WB2005PLC104210", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            udyam: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            iec: { applicable: true, docNumber: "0205011223", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            epfo: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            esic: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            master_agreement: { applicable: true, docNumber: "MSA-ESW-2026-01", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" }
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
            verifiedBy: "PREVIEW_ADMIN"
        },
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
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-15T09:30:00Z",
        modified_by: "PREVIEW_ADMIN",
        modified_at: "2026-02-01T11:15:00Z",
        overall_verification_status: "Verified",
        verified_by: "PREVIEW_ADMIN",
        verification_date: "2026-02-01T11:15:00Z"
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
        udyam_number: null,
        iec_number: null,
        epfo_number: null,
        esic_number: null,
        master_agreement_number: null,
        kyc_documents: {
            pan: { applicable: true, docNumber: "AAACA9087M", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            gstin: { applicable: true, docNumber: "27AAACA9087M1Z9", attachment: null, verificationStatus: "Verified", riskRemark: "Clear", verifiedBy: "PREVIEW_ADMIN" },
            tan: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            cin_llpin: { applicable: true, docNumber: "U24100MH2019PTC320112", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            udyam: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            iec: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            epfo: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            esic: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" },
            master_agreement: { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" }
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
            verifiedBy: ""
        },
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
        tab_verifications: { tab1: true, tab2: true, tab3: true, tab4: false, tab5: true, tab6: false },
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-02-10T10:00:00Z",
        modified_by: "PREVIEW_ADMIN",
        modified_at: "2026-02-10T10:00:00Z",
        overall_verification_status: "Pending",
        verified_by: "",
        verification_date: null
    }
];
let nextCstCustomerId = 3;

const cstEnquiries = [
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
        assigned_branch: "RJ-BR-0001 | Head Office | Kolkata, West Bengal | HEAD OFFICE",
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
];
let nextCstEnquiryId = 2;

const demoEmployees = [
    {
        employee_id: 1,
        company_id: 1,
        employee_code: "EMP-0001",
        employee_name: "ROHIT MUKHERJEE",
        mobile_number: "9831100201",
        email: "rohit.m@rajalogistics.example.com",
        department: "CRM & Sales",
        designation: "Inside Sales Coordinator",
        assigned_branch_id: 1,
        status: "Active",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-10T09:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-10T09:00:00Z"
    },
    {
        employee_id: 2,
        company_id: 1,
        employee_code: "EMP-0002",
        employee_name: "SOURAV CHATTERJEE",
        mobile_number: "9831100202",
        email: "sourav.c@rajalogistics.example.com",
        department: "FTL Operations",
        designation: "Key Account & Enquiry Handler",
        assigned_branch_id: 1,
        status: "Active",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-12T09:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-12T09:00:00Z"
    },
    {
        employee_id: 3,
        company_id: 1,
        employee_code: "EMP-0003",
        employee_name: "ANITA DESHMUKH",
        mobile_number: "9820100303",
        email: "anita.d@rajalogistics.example.com",
        department: "West Zone Commercial",
        designation: "Regional Business Lead",
        assigned_branch_id: 2,
        status: "Active",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-14T09:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-14T09:00:00Z"
    },
    {
        employee_id: 4,
        company_id: 1,
        employee_code: "EMP-0004",
        employee_name: "VIKRAM SINGH (FORMER)",
        mobile_number: "9811100404",
        email: "vikram.s@rajalogistics.example.com",
        department: "ODC & Project Cargo",
        designation: "Senior Logistics Executive",
        assigned_branch_id: 3,
        status: "Inactive",
        created_by: "PREVIEW_ADMIN",
        created_at: "2025-11-10T09:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-02-05T15:00:00Z"
    },
    {
        employee_id: 5,
        company_id: 2,
        employee_code: "EMP-0001",
        employee_name: "KARAN MEHTA",
        mobile_number: "9820100501",
        email: "karan@bharatfreight.example.com",
        department: "Freight Desk",
        designation: "Branch Coordinator",
        assigned_branch_id: 4,
        status: "Active",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-15T09:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-15T09:00:00Z"
    }
];
let nextEmployeeId = 6;

const demoLeadChannels = [
    {
        channel_id: 1,
        company_id: 1,
        channel_code: "LCH-0001",
        channel_name: "Google Search — FTL & Steel Logistics",
        lead_source_type: "Paid",
        channel_category: "Search Ads",
        description: "High-intent commercial transport search campaigns across East & West industrial belts",
        status: "Active",
        platform_provider: "Google Ads India",
        agency_vendor_name: "GrowthRoute Digital LLP",
        campaign_name: "Pan-India FTL Steel Q1",
        platform_account_ref: "GADS-8842-IN",
        contact_person: "Kunal Shah",
        contact_number: "9820411220",
        email: "kunal@growthroute.example.com",
        target_location: "Kolkata, Durgapur, Jamshedpur, Mumbai",
        target_customer_type: "Shipper / Corporate",
        promoted_service: "FTL & Flatbed Coil Transport",
        target_market_description: "Steel mills, rolling plants, and industrial EPC contractors",
        amount_to_be_paid: 45000,
        payment_frequency: "Monthly",
        payment_terms: "Net 15 Days via NEFT",
        effective_from: "2026-01-01",
        effective_to: "2026-12-31",
        payment_status: "Paid",
        payment_remarks: "March 2026 retainer cleared",
        expected_enquiries: 45,
        expected_final_conversations: 14,
        planning_period: "Monthly",
        target_start_date: "2026-03-01",
        target_end_date: "2026-03-31",
        responsible_employee_id: 1,
        responsible_department: "CRM & Sales",
        assigned_branch_id: 1,
        approved_by: "RAJA MANAGEMENT",
        internal_remarks: "Primary inbound paid channel for East-West FTL lanes",
        agreement_doc: null,
        invoice_doc: null,
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-05T10:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-03-01T10:00:00Z"
    },
    {
        channel_id: 2,
        company_id: 1,
        channel_code: "LCH-0002",
        channel_name: "IndiaMART B2B Freight Directory",
        lead_source_type: "Paid",
        channel_category: "B2B Marketplace",
        description: "Verified TrustSeal listing for chemical, polymer, and industrial FTL buyers",
        status: "Active",
        platform_provider: "IndiaMART InterMESH",
        agency_vendor_name: "Direct Platform Account",
        campaign_name: "Industrial FTL Verified",
        platform_account_ref: "IM-449012",
        contact_person: "Neha Tiwari",
        contact_number: "9810922334",
        email: "neha.t@indiamart.example.com",
        target_location: "Maharashtra, Gujarat, West Bengal",
        target_customer_type: "Shipper / Manufacturer",
        promoted_service: "Closed Container & Tanker Movement",
        target_market_description: "Mid-market chemical and polymer plants",
        amount_to_be_paid: 25000,
        payment_frequency: "Monthly",
        payment_terms: "Advance Monthly",
        effective_from: "2026-01-01",
        effective_to: "2026-06-30",
        payment_status: "Paid",
        payment_remarks: "Active subscription",
        expected_enquiries: 30,
        expected_final_conversations: 9,
        planning_period: "Monthly",
        target_start_date: "2026-03-01",
        target_end_date: "2026-03-31",
        responsible_employee_id: 2,
        responsible_department: "FTL Operations",
        assigned_branch_id: 1,
        approved_by: "RAJA MANAGEMENT",
        internal_remarks: "Handled directly by operations sales desk",
        agreement_doc: null,
        invoice_doc: null,
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-10T11:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-03-02T09:30:00Z"
    },
    {
        channel_id: 3,
        company_id: 1,
        channel_code: "LCH-0003",
        channel_name: "Existing Client Referral Program",
        lead_source_type: "Referral",
        channel_category: "Partner / Customer Referral",
        description: "Consignee and shipper introductions from active corporate accounts",
        status: "Active",
        platform_provider: "Internal Partner Network",
        agency_vendor_name: "",
        campaign_name: "Client Advocacy 2026",
        platform_account_ref: "INT-REF-01",
        contact_person: "Anita Deshmukh",
        contact_number: "9820100303",
        email: "anita.d@rajalogistics.example.com",
        target_location: "West & Central India",
        target_customer_type: "Corporate / Freight Forwarder",
        promoted_service: "Contract Logistics & Multi-Trip FTL",
        target_market_description: "Vendor ecosystems of existing steel and polymer customers",
        amount_to_be_paid: 0,
        payment_frequency: "One-time",
        payment_terms: "No media cost",
        effective_from: "2026-01-01",
        effective_to: null,
        payment_status: "Paid",
        payment_remarks: "Internal organic referral channel",
        expected_enquiries: 15,
        expected_final_conversations: 8,
        planning_period: "Monthly",
        target_start_date: "2026-03-01",
        target_end_date: "2026-03-31",
        responsible_employee_id: 3,
        responsible_department: "West Zone Commercial",
        assigned_branch_id: 2,
        approved_by: "RAJA MANAGEMENT",
        internal_remarks: "Zero acquisition fee",
        agreement_doc: null,
        invoice_doc: null,
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-12T10:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-12T10:00:00Z"
    },
    {
        channel_id: 4,
        company_id: 1,
        channel_code: "LCH-0004",
        channel_name: "Direct Corporate Tender & Email Desk",
        lead_source_type: "Direct",
        channel_category: "Inbound Direct",
        description: "Direct RFQ emails, annual rate contracts, and repeat shipper tender desks",
        status: "Active",
        platform_provider: "Direct Corporate Desk",
        agency_vendor_name: "",
        campaign_name: "Corporate RFQ Desk",
        platform_account_ref: "RFQ-DIRECT",
        contact_person: "Sourav Chatterjee",
        contact_number: "9831100202",
        email: "ops@rajalogistics.example.com",
        target_location: "All India",
        target_customer_type: "Corporate",
        promoted_service: "Annual FTL & ODC Contracts",
        target_market_description: "Enterprise RFQ procurement desks",
        amount_to_be_paid: 0,
        payment_frequency: "Yearly",
        payment_terms: "Internal Desk",
        effective_from: "2026-01-01",
        effective_to: null,
        payment_status: "Paid",
        payment_remarks: "Core inbound direct channel",
        expected_enquiries: 25,
        expected_final_conversations: 15,
        planning_period: "Monthly",
        target_start_date: "2026-03-01",
        target_end_date: "2026-03-31",
        responsible_employee_id: 2,
        responsible_department: "FTL Operations",
        assigned_branch_id: 1,
        approved_by: "RAJA MANAGEMENT",
        internal_remarks: "Standard corporate tender channel",
        agreement_doc: null,
        invoice_doc: null,
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-15T10:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-15T10:00:00Z"
    },
    {
        channel_id: 5,
        company_id: 1,
        channel_code: "LCH-0005",
        channel_name: "Legacy Expo Print Campaign 2025",
        lead_source_type: "Paid",
        channel_category: "Trade Fair",
        description: "Concluded annual industrial logistics expo print sponsorship",
        status: "Inactive",
        platform_provider: "India Logistics Expo",
        agency_vendor_name: "ExpoMedia Services",
        campaign_name: "Steel & Port Expo 2025",
        platform_account_ref: "EXPO-2025-19",
        contact_person: "Vikram Singh",
        contact_number: "9811100404",
        email: "expo@expomedia.example.com",
        target_location: "Delhi NCR",
        target_customer_type: "Corporate",
        promoted_service: "ODC Movement",
        target_market_description: "Heavy engineering exhibitors",
        amount_to_be_paid: 60000,
        payment_frequency: "One-time",
        payment_terms: "Completed",
        effective_from: "2025-10-01",
        effective_to: "2025-12-31",
        payment_status: "Paid",
        payment_remarks: "Closed after 2025 event",
        expected_enquiries: 20,
        expected_final_conversations: 6,
        planning_period: "Quarterly",
        target_start_date: "2025-10-01",
        target_end_date: "2025-12-31",
        responsible_employee_id: 4,
        responsible_department: "ODC & Project Cargo",
        assigned_branch_id: 3,
        approved_by: "RAJA MANAGEMENT",
        internal_remarks: "Preserved for historical enquiry reference",
        agreement_doc: null,
        invoice_doc: null,
        created_by: "PREVIEW_ADMIN",
        created_at: "2025-10-01T10:00:00Z",
        updated_by: "PREVIEW_ADMIN",
        updated_at: "2026-01-02T10:00:00Z"
    }
];
let nextLeadChannelId = 6;

const demoPlanningHistory = [
    {
        planning_id: 1,
        company_id: 1,
        channel_id: 1,
        planning_code: "PLN-0001",
        planning_month: "2026-02",
        planned_amount: 40000,
        expected_enquiries: 38,
        expected_final_conversations: 12,
        planning_status: "Closed",
        remarks: "February baseline industrial steel campaign",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-01-28T11:00:00Z"
    },
    {
        planning_id: 2,
        company_id: 1,
        channel_id: 1,
        planning_code: "PLN-0002",
        planning_month: "2026-03",
        planned_amount: 45000,
        expected_enquiries: 45,
        expected_final_conversations: 14,
        planning_status: "Active",
        remarks: "Expanded Jamshedpur and Mumbai corridors",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-02-26T10:15:00Z"
    },
    {
        planning_id: 3,
        company_id: 1,
        channel_id: 2,
        planning_code: "PLN-0003",
        planning_month: "2026-03",
        planned_amount: 25000,
        expected_enquiries: 30,
        expected_final_conversations: 9,
        planning_status: "Approved",
        remarks: "IndiaMART TrustSeal monthly plan",
        created_by: "PREVIEW_ADMIN",
        created_at: "2026-02-27T14:20:00Z"
    }
];
let nextPlanningId = 4;
const lookupValues = [
    { lookup_id: 1, lookup_type: "LEAD_SOURCE", lookup_value: "Direct Referral" },
    { lookup_id: 2, lookup_type: "MATERIAL", lookup_value: "Steel Coils" },
    { lookup_id: 3, lookup_type: "PACKAGING", lookup_value: "Palletized" },
    { lookup_id: 4, lookup_type: "LOAD_TYPE", lookup_value: "FTL" },
    { lookup_id: 5, lookup_type: "TRUCK_TYPE", lookup_value: "32 FT MXL" },
    { lookup_id: 6, lookup_type: "COMPANY_TYPE", lookup_value: "Private Limited Company" },
    { lookup_id: 7, lookup_type: "NATURE_OF_BUSINESS", lookup_value: "Manufacturing" }
];
let nextLookupId = 8;

const demoRoles = [
    { role_id: "1", company_id: 1, role_name: "BRANCH MANAGER", description: "Full branch operations and master access", is_active: true },
    { role_id: "2", company_id: 1, role_name: "OPERATIONS EXECUTIVE", description: "Enquiry entry and customer view", is_active: true }
];

const modulesCatalog = [
    { module_code: "DB", module_name: "DASHBOARD", display_order: 1 },
    { module_code: "CRM", module_name: "CRM", display_order: 2 },
    { module_code: "MST", module_name: "MASTER", display_order: 3 },
    { module_code: "OPS", module_name: "OPERATION", display_order: 4 },
    { module_code: "FIN", module_name: "FINANCE", display_order: 5 },
    { module_code: "RPT", module_name: "REPORT", display_order: 6 },
    { module_code: "HRA", module_name: "HRA", display_order: 7 }
];

const resourcesCatalog = [
    { resource_code: "MST_COMPANY", module_code: "MST", module_name: "MASTER", resource_name: "Company Master", resource_type: "FORM", display_order: 1 },
    { resource_code: "MST_BRANCH", module_code: "MST", module_name: "MASTER", resource_name: "Branch Master", resource_type: "FORM", display_order: 2 },
    { resource_code: "MST_CUSTOMER", module_code: "MST", module_name: "MASTER", resource_name: "Customer Master", resource_type: "FORM", display_order: 3 },
    { resource_code: "OPS_ENQUIRY", module_code: "CRM", module_name: "CRM", resource_name: "Enquiry Form", resource_type: "FORM", display_order: 4 },
    { resource_code: "CRM_LEAD_CHANNEL", module_code: "CRM", module_name: "CRM", resource_name: "Lead Channel Master (LCH-01)", resource_type: "FORM", display_order: 5 },
    { resource_code: "HRA_EMPLOYEE", module_code: "HRA", module_name: "HRA", resource_name: "Employee Master (EMP-01)", resource_type: "FORM", display_order: 6 }
];

const resourceActions = [
    ["MST_COMPANY", "ENTRY"], ["MST_COMPANY", "VIEW"], ["MST_COMPANY", "EDIT"],
    ["MST_BRANCH", "ENTRY"], ["MST_BRANCH", "VIEW"], ["MST_BRANCH", "EDIT"], ["MST_BRANCH", "ASSIGN"],
    ["MST_CUSTOMER", "ENTRY"], ["MST_CUSTOMER", "VIEW"], ["MST_CUSTOMER", "EDIT"],
    ["OPS_ENQUIRY", "ENTRY"], ["OPS_ENQUIRY", "VIEW"], ["OPS_ENQUIRY", "EDIT"],
    ["CRM_LEAD_CHANNEL", "ENTRY"], ["CRM_LEAD_CHANNEL", "VIEW"], ["CRM_LEAD_CHANNEL", "EDIT"],
    ["HRA_EMPLOYEE", "ENTRY"], ["HRA_EMPLOYEE", "VIEW"], ["HRA_EMPLOYEE", "EDIT"]
];

const branchFields = [
    "branch_name", "billing_name", "uses_company_address", "address_line1", "address_line2",
    "pincode", "city", "state", "country", "contact_number", "email"
];

function buildSecurityPayload(cid) {
    const permissions = [];
    for (const [resource_code, action_code] of resourceActions) {
        const res = resourcesCatalog.find(r => r.resource_code === resource_code);
        permissions.push({
            module_code: res.module_code,
            module_name: res.module_name,
            resource_code,
            resource_name: res.resource_name,
            action_code,
            action_name: action_code,
            is_allowed: true
        });
    }
    const fields = {
        MST_BRANCH: Object.fromEntries(branchFields.map(k => [k, { can_view: true, can_edit: true }]))
    };
    return { companyId: cid, isSuperAdmin: true, permissions, fields };
}

function formatBranchForList(b) {
    const c = companies.find(x => x.company_id === b.company_id);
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

async function handleDemoRequest({ req, res, urlPath, session, readBody, sendJson, deny }) {
    // Public or post-login endpoints handled in Demo Mode
    if (req.method === "GET" && urlPath === "/api/business-types") {
        return sendJson(res, 200, { success: true, businessTypes });
    }

    if (!session || !session.isDemo) return false;

    if (req.method === "GET" && urlPath === "/api/companies") {
        return sendJson(res, 200, {
            success: true,
            companies: companies.map(c => ({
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

    const companyDetailMatch = urlPath.match(/^\/api\/company\/(\d+)$/);
    if (req.method === "GET" && companyDetailMatch) {
        const id = Number(companyDetailMatch[1]);
        const c = companies.find(x => x.company_id === id);
        return c ? sendJson(res, 200, { success: true, company: c }) : deny(res, 404, "COMPANY NOT FOUND");
    }

    if (req.method === "POST" && urlPath === "/api/company") {
        const d = await readBody(req);
        const cid = nextCompanyId++;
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
        companies.unshift(company);
        const bid = nextBranchId++;
        branches.push({
            branch_id: bid,
            company_id: cid,
            branch_code: "RJ-BR-" + String(bid).padStart(4, "0"),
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
        return sendJson(res, 201, { success: true, message: "Company saved!", company: { company_id: cid, company_legal_name: company.company_legal_name } });
    }

    if (req.method === "POST" && urlPath === "/api/company/update") {
        const d = await readBody(req);
        const id = Number(d.companyId);
        const c = companies.find(x => x.company_id === id);
        if (!c) return deny(res, 404, "COMPANY NOT FOUND");
        Object.assign(c, {
            company_legal_name: d.companyLegalName.trim(),
            trade_display_name: d.companyDisplayName || null,
            business_constitution: d.companyConstitution,
            business_type: d.companyBusinessType,
            commencement_date: d.companyStartDate || null,
            cin_llpin: d.companyCIN || null,
            pan: d.companyPAN.trim().toUpperCase(),
            tan: d.companyTAN || null,
            gstin: d.companyGSTIN || null,
            gst_registration_type: d.companyGSTType || null,
            gst_registration_date: d.companyGSTDate || null,
            msme_udyam_number: d.companyMSME || null,
            iec_code: d.companyIEC || null,
            registered_address_line1: d.registeredAddress1.trim(),
            registered_address_line2: d.registeredAddress2 || null,
            registered_pin: d.registeredPIN.trim(),
            registered_city: d.registeredCity.trim(),
            registered_state: d.registeredState.trim(),
            registered_country: d.registeredCountry || "India",
            communication_address_line1: d.communicationAddress1 || null,
            communication_address_line2: d.communicationAddress2 || null,
            communication_pin: d.communicationPIN || null,
            communication_city: d.communicationCity || null,
            communication_state: d.communicationState || null,
            communication_country: d.communicationCountry || "India",
            official_contact_number: d.companyContact.trim(),
            official_email: d.companyEmail.trim(),
            company_website: d.companyWebsite || null
        });
        return sendJson(res, 200, { success: true, message: "Company updated!", company: c });
    }

    if (req.method === "POST" && urlPath === "/api/auth/select-company") {
        const d = await readBody(req);
        const cid = Number(d.companyId);
        const c = companies.find(x => x.company_id === cid);
        if (!c) return deny(res, 404, "COMPANY NOT FOUND");
        session.companyId = cid;
        const companyBranches = branches.filter(b => b.company_id === cid && b.is_active);
        const def = companyBranches.find(b => b.is_default) || companyBranches[0];
        session.branchId = def ? def.branch_id : null;
        return sendJson(res, 200, {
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

    if (req.method === "GET" && urlPath === "/api/security/me") {
        const cid = session.companyId;
        if (!cid) return deny(res, 403, "COMPANY ACCESS DENIED");
        return sendJson(res, 200, { success: true, ...buildSecurityPayload(cid) });
    }

    if (req.method === "GET" && urlPath === "/api/branches") {
        const cid = session.companyId;
        if (!cid) return deny(res, 403, "COMPANY ACCESS DENIED");
        const companyBranches = branches.filter(b => b.company_id === cid).map(formatBranchForList);
        const assignableUsers = demoUsers.filter(u => !u.is_super_admin).map(u => ({ user_id: u.user_id, full_name: u.full_name, username: u.username }));
        const access = userBranchAccess.filter(x => x.company_id === cid).map(x => ({ branch_id: x.branch_id, user_id: x.user_id }));
        return sendJson(res, 200, { success: true, branches: companyBranches, assignableUsers, userAccess: access });
    }

    const branchMatch = urlPath.match(/^\/api\/branches\/(\d+)$/);
    if (req.method === "GET" && branchMatch) {
        const cid = session.companyId, bid = Number(branchMatch[1]);
        const b = branches.find(x => x.company_id === cid && x.branch_id === bid);
        return b ? sendJson(res, 200, { success: true, branch: b }) : deny(res, 404, "BRANCH NOT FOUND");
    }

    if (req.method === "POST" && urlPath === "/api/branches/create") {
        const cid = session.companyId;
        const c = companies.find(x => x.company_id === cid);
        if (!c) return deny(res, 404, "COMPANY NOT FOUND");
        const d = await readBody(req);
        const name = String(d.branchName || "").trim();
        if (!name) return deny(res, 400, "VALID BRANCH NAME REQUIRED");
        const useCompanyAddress = d.useCompanyAddress !== false;
        const billingInput = String(d.billingName || "").trim();
        const phoneInput = String(d.contactNumber || "").trim();
        const emailInput = String(d.email || "").trim();
        const bid = nextBranchId++;
        const branch = {
            branch_id: bid,
            company_id: cid,
            branch_code: "RJ-BR-" + String(bid).padStart(4, "0"),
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
        branches.push(branch);
        if (Array.isArray(d.userIds)) {
            for (const uid of new Set(d.userIds.map(String))) {
                userBranchAccess.push({ company_id: cid, branch_id: bid, user_id: uid });
            }
        }
        return sendJson(res, 201, { success: true, branch });
    }

    if (req.method === "POST" && urlPath === "/api/branches/update") {
        const cid = session.companyId;
        const c = companies.find(x => x.company_id === cid);
        const d = await readBody(req);
        const bid = Number(d.branchId);
        const b = branches.find(x => x.company_id === cid && x.branch_id === bid);
        if (!b || !c) return deny(res, 404, "BRANCH NOT FOUND");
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
        return sendJson(res, 200, { success: true, branch: b });
    }

    if (req.method === "POST" && urlPath === "/api/branches/assign") {
        const cid = session.companyId;
        const d = await readBody(req);
        const bid = Number(d.branchId);
        const ids = [...new Set((d.userIds || []).map(String))];
        for (let i = userBranchAccess.length - 1; i >= 0; i--) {
            if (userBranchAccess[i].company_id === cid && userBranchAccess[i].branch_id === bid) userBranchAccess.splice(i, 1);
        }
        for (const uid of ids) userBranchAccess.push({ company_id: cid, branch_id: bid, user_id: uid });
        return sendJson(res, 200, { success: true, assignedUserCount: ids.length });
    }

    if (req.method === "GET" && urlPath === "/api/branch/context") {
        const cid = session.companyId;
        const list = branches.filter(b => b.company_id === cid && b.is_active).map(formatBranchForList);
        const active = list.find(b => String(b.branch_id) === String(session.branchId)) || list.find(b => b.is_default) || list[0] || null;
        if (active) session.branchId = active.branch_id;
        return sendJson(res, 200, {
            success: true,
            companyId: cid,
            activeBranch: active,
            branches: list,
            assignableUsers: demoUsers.filter(u => !u.is_super_admin)
        });
    }

    if (req.method === "POST" && urlPath === "/api/branch/select") {
        const cid = session.companyId;
        const d = await readBody(req);
        const bid = Number(d.branchId);
        const b = branches.find(x => x.company_id === cid && x.branch_id === bid);
        if (!b) return deny(res, 404, "BRANCH NOT FOUND");
        session.branchId = bid;
        return sendJson(res, 200, { success: true, branch: formatBranchForList(b) });
    }

    if (req.method === "GET" && urlPath.startsWith("/api/financial-years/")) {
        return sendJson(res, 200, {
            success: true,
            years: [
                { id: 1, financial_year: "2026-27", start_date: "2026-04-01", end_date: "2027-03-31", status: "OPEN", is_current: true },
                { id: 2, financial_year: "2025-26", start_date: "2025-04-01", end_date: "2026-03-31", status: "CLOSED", is_current: false }
            ]
        });
    }

    if (req.method === "GET" && urlPath === "/api/customer-master") {
        const cid = session.companyId;
        const q = (new URL(req.url, "http://localhost").searchParams.get("q") || "").trim().toLowerCase();
        const list = customers
            .filter(c => c.company_id === cid && (!q || [c.customer_name, c.customer_code, c.pan, c.gstin].some(v => String(v || "").toLowerCase().includes(q))))
            .map(c => {
                const b = branches.find(x => x.branch_id === c.branch_id);
                return { ...c, branch_code: b?.branch_code || "", branch_name: b?.branch_name || "" };
            });
        return sendJson(res, 200, { success: true, customers: list, limit: 100 });
    }

    const custMatch = urlPath.match(/^\/api\/customer-master\/(\d+)$/);
    if (req.method === "GET" && custMatch) {
        const id = Number(custMatch[1]);
        const c = customers.find(x => x.customer_id === id && x.company_id === session.companyId);
        if (!c) return deny(res, 404, "CUSTOMER NOT FOUND");
        return sendJson(res, 200, {
            success: true,
            customer: c,
            contacts: [],
            addresses: [],
            gstRegistrations: [],
            completeness: { scope: "BASIC_PROFILE_ONLY", total: 3, completed: 3, percentage: 100, pending: [] }
        });
    }

    if (req.method === "POST" && urlPath === "/api/customer-master/save") {
        const d = await readBody(req);
        const cid = session.companyId;
        if (!d.customer_name || !String(d.customer_name).trim()) return deny(res, 400, "CUSTOMER NAME REQUIRED");
        let saved;
        if (d.customer_id) {
            saved = customers.find(x => x.customer_id === Number(d.customer_id) && x.company_id === cid);
            if (!saved) return deny(res, 404, "CUSTOMER NOT FOUND");
            Object.assign(saved, d);
        } else {
            const id = nextCustomerId++;
            saved = { ...d, customer_id: id, company_id: cid, branch_id: session.branchId || 1, created_branch_id: session.branchId || 1, customer_code: "CUS-" + String(id).padStart(6, "0"), customer_status: "ACTIVE" };
            customers.push(saved);
        }
        return sendJson(res, d.customer_id ? 200 : 201, {
            success: true,
            customer: saved,
            contacts: [],
            addresses: [],
            gstRegistrations: [],
            completeness: { scope: "BASIC_PROFILE_ONLY", total: 3, completed: 3, percentage: 100, pending: [] }
        });
    }

    if (req.method === "GET" && urlPath === "/api/enquiry/customers") {
        const cid = session.companyId;
        const q = (new URL(req.url, "http://localhost").searchParams.get("q") || "").trim().toLowerCase();
        const list = customers.filter(c => c.company_id === cid && (!q || String(c.customer_name || "").toLowerCase().includes(q)));
        return sendJson(res, 200, { success: true, customers: list });
    }

    if (req.method === "POST" && urlPath === "/api/enquiry") {
        const d = await readBody(req);
        const id = nextEnquiryId++;
        const now = new Date().toISOString();
        enquiries.unshift({ enquiry_id: id, enquiry_datetime: now, ...d });
        return sendJson(res, 201, { success: true, message: "ENQUIRY SAVED", enquiryId: id, enquiryDateTime: now, customerId: d.customerId || 1 });
    }

    if (req.method === "GET" && urlPath.startsWith("/api/enquiries/")) {
        return sendJson(res, 200, { success: true, enquiries });
    }

    // --- CST-01 & ENQ-01 Demo Endpoints ---
    if (req.method === "GET" && urlPath === "/api/cst/customers") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = (params.get("q") || "").trim().toLowerCase();
        const statusFilter = (params.get("status") || "").trim().toLowerCase();
        const list = cstCustomers.filter(c =>
            c.company_id === cid &&
            (!statusFilter || String(c.customer_status || "").toLowerCase() === statusFilter) &&
            (!q || [c.customer_code, c.customer_name, c.trade_name, c.customer_type, c.primary_contact_person, c.mobile_number, c.city, c.state, c.pan_number, c.gstin_number].some(v => String(v || "").toLowerCase().includes(q)))
        );
        const companyContext = companies.find(c => c.company_id === cid) || companies[0] || null;
        return sendJson(res, 200, { success: true, customers: list, companyContext });
    }

    const cstOneMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)$/);
    if (req.method === "GET" && cstOneMatch) {
        const cid = session.companyId;
        const id = Number(cstOneMatch[1]);
        const c = cstCustomers.find(x => x.company_id === cid && x.customer_id === id);
        if (!c) return deny(res, 404, "CUSTOMER NOT FOUND");
        const companyContext = companies.find(x => x.company_id === cid) || companies[0] || null;
        return sendJson(res, 200, { success: true, customer: c, companyContext });
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/save") {
        const cid = session.companyId;
        const d = await readBody(req, 2 * 1024 * 1024);
        if (!String(d.customer_name || "").trim()) return deny(res, 400, "CUSTOMER NAME IS REQUIRED");
        if (!String(d.primary_contact_person || "").trim()) return deny(res, 400, "PRIMARY CONTACT PERSON IS REQUIRED");
        if (!String(d.mobile_number || "").trim()) return deny(res, 400, "VALID MOBILE NUMBER IS REQUIRED");
        if (!String(d.email_address || "").trim()) return deny(res, 400, "VALID EMAIL ADDRESS IS REQUIRED");

        const now = new Date().toISOString();
        const actor = DEMO_USER.username.toUpperCase();
        let saved;
        if (d.customer_id) {
            saved = cstCustomers.find(x => x.company_id === cid && x.customer_id === Number(d.customer_id));
            if (!saved) return deny(res, 404, "CUSTOMER NOT FOUND");
            Object.assign(saved, d, {
                pan_number: d.kyc_documents?.pan?.applicable ? (d.kyc_documents.pan.docNumber || null) : null,
                gstin_number: d.kyc_documents?.gstin?.applicable ? (d.kyc_documents.gstin.docNumber || null) : null,
                modified_by: actor,
                modified_at: now,
                verification_date: d.overall_verification_status && d.overall_verification_status !== "Pending" ? (saved.verification_date || now) : null
            });
        } else {
            const id = nextCstCustomerId++;
            saved = {
                ...d,
                customer_id: id,
                company_id: cid,
                branch_id: session.branchId || 1,
                customer_code: "CUST-" + String(id).padStart(4, "0"),
                customer_status: d.customer_status || "Active",
                pan_number: d.kyc_documents?.pan?.applicable ? (d.kyc_documents.pan.docNumber || null) : null,
                gstin_number: d.kyc_documents?.gstin?.applicable ? (d.kyc_documents.gstin.docNumber || null) : null,
                created_by: actor,
                created_at: now,
                modified_by: actor,
                modified_at: now,
                verification_date: d.overall_verification_status && d.overall_verification_status !== "Pending" ? now : null
            };
            cstCustomers.unshift(saved);
        }
        const companyContext = companies.find(c => c.company_id === cid) || companies[0] || null;
        return sendJson(res, d.customer_id ? 200 : 201, { success: true, customer: saved, companyContext });
    }

    function formatBranchAssignmentLabel(b) {
        if (!b) return "";
        const fmt = formatBranchForList(b);
        const code = fmt.branch_code || ("BR-" + String(fmt.branch_id).padStart(4, "0"));
        const cityState = [fmt.city, fmt.state].filter(Boolean).join(", ");
        const kind = fmt.is_default ? "HEAD OFFICE" : "BRANCH";
        return [code, fmt.branch_name, cityState, kind].filter(Boolean).join(" | ") + (fmt.is_active === false ? " (INACTIVE)" : "");
    }

    function enrichEnquiry(e) {
        const ch = e.lead_channel_id ? demoLeadChannels.find(x => x.channel_id === Number(e.lead_channel_id)) : null;
        const recEmp = e.received_by_employee_id ? demoEmployees.find(x => x.employee_id === Number(e.received_by_employee_id)) : null;
        const hanEmp = e.handled_by_employee_id ? demoEmployees.find(x => x.employee_id === Number(e.handled_by_employee_id)) : null;
        const br = e.assigned_branch_id ? branches.find(x => x.branch_id === Number(e.assigned_branch_id)) : null;
        return {
            ...e,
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
    if (req.method === "GET" && urlPath === "/api/crm/assignment-branches") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const includeId = Number(params.get("includeId")) || 0;
        const statusFilter = (params.get("status") || "active").toLowerCase();
        const list = branches
            .filter(b => b.company_id === cid && (
                statusFilter === "all" ||
                (statusFilter === "inactive" ? !b.is_active : (b.is_active || b.branch_id === includeId))
            ))
            .sort((a, b) => Number(b.is_default) - Number(a.is_default) || String(a.branch_name).localeCompare(String(b.branch_name)))
            .map(b => {
                const fmt = formatBranchForList(b);
                return { ...fmt, display_label: formatBranchAssignmentLabel(b) };
            });
        return sendJson(res, 200, { success: true, branches: list });
    }

    if (req.method === "GET" && urlPath === "/api/employees") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = (params.get("q") || "").trim().toLowerCase();
        const statusFilter = (params.get("status") || "").trim().toLowerCase();
        const includeId = Number(params.get("includeId")) || 0;
        const list = demoEmployees
            .filter(e => e.company_id === cid)
            .map(e => {
                const br = branches.find(b => b.branch_id === Number(e.assigned_branch_id));
                return { ...e, branch_name: br?.branch_name || "", assigned_branch_label: formatBranchAssignmentLabel(br) };
            })
            .filter(e =>
                (!statusFilter || statusFilter === "all" || String(e.status || "Active").toLowerCase() === statusFilter || (includeId > 0 && e.employee_id === includeId)) &&
                (!q || [e.employee_code, e.employee_name, e.department, e.designation, e.mobile_number, e.email, e.branch_name].some(v => String(v || "").toLowerCase().includes(q)))
            );
        return sendJson(res, 200, { success: true, employees: list });
    }

    const empOneMatch = urlPath.match(/^\/api\/employees\/(\d+)$/);
    if (req.method === "GET" && empOneMatch) {
        const cid = session.companyId;
        const id = Number(empOneMatch[1]);
        const emp = demoEmployees.find(x => x.company_id === cid && x.employee_id === id);
        if (!emp) return deny(res, 404, "EMPLOYEE NOT FOUND");
        const br = branches.find(b => b.branch_id === Number(emp.assigned_branch_id));
        return sendJson(res, 200, { success: true, employee: { ...emp, branch_name: br?.branch_name || "", assigned_branch_label: formatBranchAssignmentLabel(br) } });
    }

    if (req.method === "POST" && urlPath === "/api/employees/save") {
        const cid = session.companyId;
        const d = await readBody(req);
        if (!String(d.employee_name || "").trim()) return deny(res, 400, "EMPLOYEE NAME IS REQUIRED");
        if (!String(d.department || "").trim()) return deny(res, 400, "DEPARTMENT IS REQUIRED");
        const br = branches.find(b => b.company_id === cid && b.branch_id === Number(d.assigned_branch_id));
        if (!br) return deny(res, 400, "ASSIGNED BRANCH IS REQUIRED");
        const now = new Date().toISOString();
        const actor = DEMO_USER.username.toUpperCase();
        let saved;
        if (d.employee_id) {
            saved = demoEmployees.find(x => x.company_id === cid && x.employee_id === Number(d.employee_id));
            if (!saved) return deny(res, 404, "EMPLOYEE NOT FOUND");
            if (!br.is_active && Number(saved.assigned_branch_id) !== br.branch_id) {
                return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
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
            if (!br.is_active) return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
            const id = nextEmployeeId++;
            const companyCount = demoEmployees.filter(x => x.company_id === cid).length + 1;
            saved = {
                employee_id: id,
                company_id: cid,
                employee_code: "EMP-" + String(companyCount).padStart(4, "0"),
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
            demoEmployees.push(saved);
        }
        return sendJson(res, d.employee_id ? 200 : 201, {
            success: true,
            employee: { ...saved, branch_name: br.branch_name, assigned_branch_label: formatBranchAssignmentLabel(br) }
        });
    }

    if (req.method === "POST" && urlPath === "/api/employees/toggle-status") {
        const cid = session.companyId;
        const d = await readBody(req);
        const emp = demoEmployees.find(x => x.company_id === cid && x.employee_id === Number(d.employee_id));
        if (!emp) return deny(res, 404, "EMPLOYEE NOT FOUND");
        emp.status = d.status || (String(emp.status).toLowerCase() === "active" ? "Inactive" : "Active");
        emp.updated_by = DEMO_USER.username.toUpperCase();
        emp.updated_at = new Date().toISOString();
        return sendJson(res, 200, { success: true, employee: emp });
    }

    if (req.method === "GET" && urlPath === "/api/lead-channels") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = (params.get("q") || "").trim().toLowerCase();
        const statusFilter = (params.get("status") || "").trim().toLowerCase();
        const includeId = Number(params.get("includeId")) || 0;
        const list = demoLeadChannels
            .filter(lc => lc.company_id === cid)
            .map(lc => {
                const emp = demoEmployees.find(e => e.employee_id === Number(lc.responsible_employee_id));
                const br = branches.find(b => b.branch_id === Number(lc.assigned_branch_id));
                const planningCount = demoPlanningHistory.filter(p => p.company_id === cid && p.channel_id === lc.channel_id).length;
                return {
                    ...lc,
                    responsible_employee_code: emp?.employee_code || null,
                    responsible_employee_name: emp?.employee_name || null,
                    responsible_employee_department: emp?.department || lc.responsible_department || null,
                    responsible_employee_status: emp?.status || null,
                    assigned_branch_label: formatBranchAssignmentLabel(br),
                    planning_count: planningCount
                };
            })
            .filter(lc =>
                (!statusFilter || statusFilter === "all" || String(lc.status || "Active").toLowerCase() === statusFilter || (includeId > 0 && lc.channel_id === includeId)) &&
                (!q || [lc.channel_code, lc.channel_name, lc.lead_source_type, lc.channel_category, lc.platform_provider, lc.campaign_name, lc.responsible_employee_name].some(v => String(v || "").toLowerCase().includes(q)))
            );
        return sendJson(res, 200, { success: true, channels: list });
    }

    const lchOneMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)$/);
    if (req.method === "GET" && lchOneMatch) {
        const cid = session.companyId;
        const id = Number(lchOneMatch[1]);
        const lc = demoLeadChannels.find(x => x.company_id === cid && x.channel_id === id);
        if (!lc) return deny(res, 404, "LEAD CHANNEL NOT FOUND");
        const emp = demoEmployees.find(e => e.employee_id === Number(lc.responsible_employee_id));
        const br = branches.find(b => b.branch_id === Number(lc.assigned_branch_id));
        const planningHistory = demoPlanningHistory
            .filter(p => p.company_id === cid && p.channel_id === id)
            .sort((a, b) => String(b.planning_month).localeCompare(String(a.planning_month)) || b.planning_id - a.planning_id);
        return sendJson(res, 200, {
            success: true,
            channel: {
                ...lc,
                responsible_employee_code: emp?.employee_code || null,
                responsible_employee_name: emp?.employee_name || null,
                responsible_employee_department: emp?.department || lc.responsible_department || null,
                responsible_employee_status: emp?.status || null,
                assigned_branch_label: formatBranchAssignmentLabel(br)
            },
            planningHistory
        });
    }

    if (req.method === "POST" && urlPath === "/api/lead-channels/save") {
        const cid = session.companyId;
        const d = await readBody(req, 2 * 1024 * 1024);
        if (!String(d.channel_name || "").trim()) return deny(res, 400, "CHANNEL NAME IS REQUIRED");
        const existing = d.channel_id ? demoLeadChannels.find(x => x.company_id === cid && x.channel_id === Number(d.channel_id)) : null;
        if (d.channel_id && !existing) return deny(res, 404, "LEAD CHANNEL NOT FOUND");

        const respEmpId = d.responsible_employee_id ? Number(d.responsible_employee_id) : null;
        const emp = respEmpId ? demoEmployees.find(e => e.company_id === cid && e.employee_id === respEmpId) : null;
        if (respEmpId && !emp) return deny(res, 404, "RESPONSIBLE EMPLOYEE NOT FOUND");
        if (emp && String(emp.status).toLowerCase() !== "active" && (!existing || Number(existing.responsible_employee_id) !== respEmpId)) {
            return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED");
        }

        const brId = d.assigned_branch_id ? Number(d.assigned_branch_id) : null;
        const br = brId ? branches.find(b => b.company_id === cid && b.branch_id === brId) : null;
        if (brId && !br) return deny(res, 404, "ASSIGNED BRANCH NOT FOUND");
        if (br && !br.is_active && (!existing || Number(existing.assigned_branch_id) !== brId)) {
            return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
        }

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
            const id = nextLeadChannelId++;
            const companyCount = demoLeadChannels.filter(x => x.company_id === cid).length + 1;
            saved = {
                ...fields,
                channel_id: id,
                company_id: cid,
                channel_code: "LCH-" + String(companyCount).padStart(4, "0"),
                status: d.status || "Active",
                created_by: actor,
                created_at: now
            };
            demoLeadChannels.unshift(saved);
        }
        return sendJson(res, d.channel_id ? 200 : 201, { success: true, channel: saved });
    }

    const lchPlanMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)\/planning$/);
    if (req.method === "POST" && lchPlanMatch) {
        const cid = session.companyId;
        const channelId = Number(lchPlanMatch[1]);
        const d = await readBody(req);
        const lc = demoLeadChannels.find(x => x.company_id === cid && x.channel_id === channelId);
        if (!lc) return deny(res, 404, "LEAD CHANNEL NOT FOUND");
        if (d.planning_id && d.status_only) {
            const rec = demoPlanningHistory.find(p => p.company_id === cid && p.channel_id === channelId && p.planning_id === Number(d.planning_id));
            if (!rec) return deny(res, 404, "PLANNING RECORD NOT FOUND");
            rec.planning_status = d.planning_status || rec.planning_status;
            return sendJson(res, 200, { success: true, planningRecord: rec });
        }
        if (!String(d.planning_month || "").trim()) return deny(res, 400, "PLANNING MONTH IS REQUIRED");
        const id = nextPlanningId++;
        const rec = {
            planning_id: id,
            company_id: cid,
            channel_id: channelId,
            planning_code: "PLN-" + String(id).padStart(4, "0"),
            planning_month: String(d.planning_month).trim(),
            planned_amount: d.planned_amount === "" || d.planned_amount == null ? null : Number(d.planned_amount),
            expected_enquiries: d.expected_enquiries === "" || d.expected_enquiries == null ? null : Number(d.expected_enquiries),
            expected_final_conversations: d.expected_final_conversations === "" || d.expected_final_conversations == null ? null : Number(d.expected_final_conversations),
            planning_status: d.planning_status || "Draft",
            remarks: d.remarks || null,
            created_by: DEMO_USER.username.toUpperCase(),
            created_at: new Date().toISOString()
        };
        demoPlanningHistory.unshift(rec);
        return sendJson(res, 201, { success: true, planningRecord: rec });
    }

    if (req.method === "GET" && urlPath === "/api/enq/enquiries") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = (params.get("q") || "").trim().toLowerCase();
        const statusFilter = (params.get("status") || "").trim().toLowerCase();
        const list = cstEnquiries
            .filter(e =>
                e.company_id === cid &&
                (!statusFilter || String(e.enquiry_status || "").toLowerCase() === statusFilter)
            )
            .map(enrichEnquiry)
            .filter(e => !q || [e.enquiry_number, e.customer_name, e.customer_code, e.commodity_name, e.load_type, e.enquiry_source, e.linked_channel_name, e.handled_by_name, e.assigned_branch_name].some(v => String(v || "").toLowerCase().includes(q)));
        return sendJson(res, 200, { success: true, enquiries: list });
    }

    const enqOneMatch = urlPath.match(/^\/api\/enq\/enquiries\/(\d+)$/);
    if (req.method === "GET" && enqOneMatch) {
        const cid = session.companyId;
        const id = Number(enqOneMatch[1]);
        const e = cstEnquiries.find(x => x.company_id === cid && x.enquiry_id === id);
        if (!e) return deny(res, 404, "ENQUIRY NOT FOUND");
        return sendJson(res, 200, { success: true, enquiry: enrichEnquiry(e) });
    }

    if (req.method === "POST" && urlPath === "/api/enq/enquiries/save") {
        const cid = session.companyId;
        const d = await readBody(req, 512 * 1024);
        const cust = cstCustomers.find(c => c.company_id === cid && c.customer_id === Number(d.customer_id));
        if (!cust) return deny(res, 400, "REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01) MUST BE SELECTED");
        if (!String(d.commodity_name || "").trim()) return deny(res, 400, "COMMODITY / MATERIAL NAME IS REQUIRED");

        const existing = d.enquiry_id ? cstEnquiries.find(x => x.company_id === cid && x.enquiry_id === Number(d.enquiry_id)) : null;
        if (d.enquiry_id && !existing) return deny(res, 404, "ENQUIRY NOT FOUND");

        const leadChannelId = d.lead_channel_id ? Number(d.lead_channel_id) : null;
        const ch = leadChannelId ? demoLeadChannels.find(x => x.company_id === cid && x.channel_id === leadChannelId) : null;
        if (leadChannelId && !ch) return deny(res, 404, "SELECTED LEAD CHANNEL NOT FOUND");
        if (ch && String(ch.status).toLowerCase() !== "active" && (!existing || Number(existing.lead_channel_id) !== leadChannelId)) {
            return deny(res, 400, "INACTIVE LEAD CHANNEL CANNOT BE NEWLY SELECTED");
        }

        const recEmpId = d.received_by_employee_id ? Number(d.received_by_employee_id) : null;
        const recEmp = recEmpId ? demoEmployees.find(x => x.company_id === cid && x.employee_id === recEmpId) : null;
        if (recEmpId && !recEmp) return deny(res, 404, "RECEIVED BY EMPLOYEE NOT FOUND");
        if (recEmp && String(recEmp.status).toLowerCase() !== "active" && (!existing || Number(existing.received_by_employee_id) !== recEmpId)) {
            return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED");
        }

        const hanEmpId = d.handled_by_employee_id ? Number(d.handled_by_employee_id) : null;
        const hanEmp = hanEmpId ? demoEmployees.find(x => x.company_id === cid && x.employee_id === hanEmpId) : null;
        if (hanEmpId && !hanEmp) return deny(res, 404, "HANDLED BY EMPLOYEE NOT FOUND");
        if (hanEmp && String(hanEmp.status).toLowerCase() !== "active" && (!existing || Number(existing.handled_by_employee_id) !== hanEmpId)) {
            return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED");
        }

        const brId = d.assigned_branch_id ? Number(d.assigned_branch_id) : null;
        const br = brId ? branches.find(x => x.company_id === cid && x.branch_id === brId) : null;
        if (brId && !br) return deny(res, 404, "ASSIGNED BRANCH NOT FOUND");
        if (br && !br.is_active && (!existing || Number(existing.assigned_branch_id) !== brId)) {
            return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
        }

        const now = new Date();
        const actor = DEMO_USER.username.toUpperCase();
        const creditSnapshot = {
            customer_status: cust.customer_status,
            payment_terms: cust.payment_terms,
            credit_days: cust.credit_days,
            credit_limit: cust.credit_limit,
            default_currency: cust.default_currency,
            overall_verification_status: cust.overall_verification_status
        };
        const resolvedFields = {
            lead_channel_id: leadChannelId,
            enquiry_source: ch ? `${ch.channel_name} (${ch.lead_source_type} · ${ch.channel_code})` : (d.enquiry_source || null),
            received_by_employee_id: recEmpId,
            received_by_emp_id: recEmp ? `${recEmp.employee_code} | ${recEmp.employee_name}` : (recEmpId === null ? null : d.received_by_emp_id),
            handled_by_employee_id: hanEmpId,
            handled_by_emp_id: hanEmp ? `${hanEmp.employee_code} | ${hanEmp.employee_name}` : (hanEmpId === null ? null : d.handled_by_emp_id),
            assigned_department: hanEmp?.department || recEmp?.department || (recEmpId === null && hanEmpId === null ? null : d.assigned_department),
            assigned_branch_id: brId,
            assigned_branch: br ? formatBranchAssignmentLabel(br) : (d.assigned_branch || null)
        };
        let saved;
        if (existing) {
            Object.assign(existing, d, resolvedFields, {
                customer_id: cust.customer_id,
                customer_code: cust.customer_code,
                customer_name: cust.customer_name,
                customer_type: cust.customer_type,
                credit_status_snapshot: creditSnapshot,
                modified_by: actor,
                modified_at: now.toISOString()
            });
            saved = existing;
        } else {
            const id = nextCstEnquiryId++;
            saved = {
                ...d,
                ...resolvedFields,
                enquiry_id: id,
                company_id: cid,
                branch_id: session.branchId || 1,
                enquiry_number: `ENQ-${now.getFullYear()}-${String(id).padStart(4, "0")}`,
                enquiry_date: now.toISOString().slice(0, 10),
                enquiry_time: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }),
                enquiry_datetime: now.toISOString(),
                enquiry_status: d.enquiry_status || "Open",
                customer_id: cust.customer_id,
                customer_code: cust.customer_code,
                customer_name: cust.customer_name,
                customer_type: cust.customer_type,
                credit_status_snapshot: creditSnapshot,
                created_by: actor,
                modified_by: actor,
                modified_at: now.toISOString()
            };
            cstEnquiries.unshift(saved);
        }
        return sendJson(res, existing ? 200 : 201, { success: true, enquiry: enrichEnquiry(saved) });
    }

    if (urlPath === "/api/lookup-master" && req.method === "GET") {
        const params = new URL(req.url, "http://localhost").searchParams;
        const type = String(params.get("type") || "").toUpperCase();
        const q = String(params.get("q") || "").trim().toLowerCase();
        return sendJson(res, 200, {
            success: true,
            values: lookupValues.filter(v => v.lookup_type === type && (!q || v.lookup_value.toLowerCase().includes(q)))
        });
    }

    if (urlPath === "/api/lookup-master" && req.method === "POST") {
        const d = await readBody(req);
        const item = { lookup_id: nextLookupId++, lookup_type: String(d.type || "").toUpperCase(), lookup_value: String(d.value || "").trim() };
        lookupValues.push(item);
        return sendJson(res, 201, { success: true, value: item });
    }

    if (req.method === "GET" && urlPath === "/api/admin/users") {
        return sendJson(res, 200, {
            success: true,
            currentUserId: "1",
            users: demoUsers,
            companies: companies.map(c => ({ company_id: c.company_id, company_legal_name: c.company_legal_name, trade_display_name: c.trade_display_name })),
            access: demoUsers.filter(u => !u.is_super_admin).map(u => ({ user_id: u.user_id, company_id: 1, is_active: true })),
            userPermissions: []
        });
    }

    if (req.method === "GET" && urlPath === "/api/admin/security/catalog") {
        return sendJson(res, 200, {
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

    if (req.method === "GET" && urlPath === "/api/admin/roles") {
        return sendJson(res, 200, { success: true, roles: demoRoles, permissions: [], fieldPermissions: [], assignments: [] });
    }

    if (req.method === "GET" && urlPath === "/api/admin/audit") {
        return sendJson(res, 200, {
            success: true,
            events: [
                { audit_id: 1, company_id: 1, target_user_id: "1", event_type: "PREVIEW_DEMO_SESSION_STARTED", changed_by: "1", changed_at: new Date().toISOString() }
            ]
        });
    }

    if (req.method === "GET" && urlPath === "/api/transactions") {
        return sendJson(res, 200, { success: true, transactions: [] });
    }

    if (req.method === "GET" && urlPath === "/api/transactions/recent") {
        return sendJson(res, 200, { success: true, transactions: [] });
    }

    return false;
}

module.exports = { DEMO_USER, handleDemoRequest };
