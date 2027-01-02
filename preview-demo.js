"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DEFAULT_COA_ROWS, BALANCE, TYPES } = require("./accountmodule-api");
const { parseTaxCsv, resolveActiveRate } = require("./tax-csv-parser");
const { buildTaxTemplateWorkbook, parseTaxWorkbook } = require("./tax-excel-service");
const {
    GOODS_CLASSES,
    SPECIAL_HANDLING_RULES,
    HAZMAT_RULES,
    SPECIAL_HANDLING_TYPES,
    HAZMAT_TYPES,
    COMPLIANCE_ITEMS
} = require("./vhc-law-rules");
const {
    getSchema: getVhcExcelSchema,
    buildTemplateWorkbook: buildVhcTemplateWorkbook,
    buildExportWorkbook: buildVhcExportWorkbook,
    parseAndValidateExcelDetailed: parseVhcExcelDetailed
} = require("./vhc-excel-service");
const gstEngine = require("./gst-engine");
const { buildGstTemplateWorkbook, parseGstWorkbook } = require("./gst-excel-service");
const {
    validateClassificationPayload,
    validateRatePayload,
    validateValuationRulePayload,
    validateEieRulePayload
} = require("./gst-module-api");
const gstTabsApi = require("./gst-tabs-api");
const taxComplianceApi = require("./tax-compliance-master-api");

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
const demoLeads = [];
let nextDemoLeadId = 1;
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
function seedEnqMasters() {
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
const demoEnqMasters = seedEnqMasters();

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
    { resource_code: "CRM_LEAD", module_code: "CRM", module_name: "CRM", resource_name: "Lead Management (LDM-01)", resource_type: "FORM", display_order: 6 },
    { resource_code: "MST_LEAD_SOURCE", module_code: "MST", module_name: "MASTER", resource_name: "Lead Source Master (LSM-01)", resource_type: "FORM", display_order: 7 },
    { resource_code: "HRA_EMPLOYEE", module_code: "HRA", module_name: "HRA", resource_name: "Employee Master (EMP-01)", resource_type: "FORM", display_order: 8 }
];

const resourceActions = [
    ["MST_COMPANY", "ENTRY"], ["MST_COMPANY", "VIEW"], ["MST_COMPANY", "EDIT"],
    ["MST_BRANCH", "ENTRY"], ["MST_BRANCH", "VIEW"], ["MST_BRANCH", "EDIT"], ["MST_BRANCH", "ASSIGN"],
    ["MST_CUSTOMER", "ENTRY"], ["MST_CUSTOMER", "VIEW"], ["MST_CUSTOMER", "EDIT"],
    ["OPS_ENQUIRY", "ENTRY"], ["OPS_ENQUIRY", "VIEW"], ["OPS_ENQUIRY", "EDIT"],
    ["CRM_LEAD_CHANNEL", "ENTRY"], ["CRM_LEAD_CHANNEL", "VIEW"], ["CRM_LEAD_CHANNEL", "EDIT"],
    ["CRM_LEAD", "ENTRY"], ["CRM_LEAD", "VIEW"], ["CRM_LEAD", "EDIT"], ["CRM_LEAD", "DELETE"],
    ["MST_LEAD_SOURCE", "ENTRY"], ["MST_LEAD_SOURCE", "VIEW"], ["MST_LEAD_SOURCE", "EDIT"], ["MST_LEAD_SOURCE", "DELETE"],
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

    if (req.method === "POST" && urlPath === "/api/branches/bulk-delete") {
        const cid = session.companyId;
        const d = await readBody(req);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO BRANCH IDS PROVIDED");
        const skipped = [];
        let deletedCount = 0;
        for (const id of ids) {
            const b = branches.find(x => x.company_id === cid && x.branch_id === id);
            if (!b) continue;
            if (b.is_default) { skipped.push({ id: b.branch_id, code: b.branch_name, reason: "Default Head Office branch cannot be deleted" }); continue; }
            if (b.is_active !== false) { b.is_active = false; deletedCount++; }
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped, message: `Deleted ${deletedCount} branch(es)` + (skipped.length ? `, skipped ${skipped.length} default branch.` : ".") });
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

    if (req.method === "POST" && urlPath === "/api/customer-master/bulk-delete") {
        const cid = session.companyId;
        const d = await readBody(req);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO CUSTOMER IDS PROVIDED");
        let deletedCount = 0;
        for (const id of ids) {
            const c = customers.find(x => x.company_id === cid && x.customer_id === id);
            if (c) { c.customer_status = "Inactive"; deletedCount++; }
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deactivated ${deletedCount} customer(s).` });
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

    if (req.method === "POST" && urlPath === "/api/cst/customers/bulk-delete") {
        const cid = session.companyId;
        const d = await readBody(req);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO CUSTOMER IDS PROVIDED");
        let deletedCount = 0;
        for (const id of ids) {
            const c = cstCustomers.find(x => x.company_id === cid && x.customer_id === id);
            if (c) { c.customer_status = "Inactive"; deletedCount++; }
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deactivated ${deletedCount} customer(s).` });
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
        const lead = e.lead_id ? demoLeads.find(x => Number(x.lead_id) === Number(e.lead_id)) : null;
        const eqType = e.enquiry_type_id ? (demoEnqMasters.enquiry_types || []).find(x => Number(x.enquiry_type_id) === Number(e.enquiry_type_id)) : null;
        const cat = e.primary_goods_category_id ? (demoEnqMasters.goods_categories || []).find(x => Number(x.goods_category_id) === Number(e.primary_goods_category_id)) : null;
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

    if (req.method === "POST" && urlPath === "/api/employees/bulk-delete") {
        const cid = session.companyId;
        const d = await readBody(req);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO EMPLOYEE IDS PROVIDED");
        let deletedCount = 0;
        for (const id of ids) {
            const emp = demoEmployees.find(x => x.company_id === cid && x.employee_id === id);
            if (emp) { emp.status = "Inactive"; emp.updated_by = DEMO_USER.username.toUpperCase(); emp.updated_at = new Date().toISOString(); deletedCount++; }
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deactivated ${deletedCount} employee(s).` });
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

    // --- ENQ-01: 13 Dedicated Masters CRUD ---
    if (req.method === "GET" && urlPath === "/api/enq/masters") {
        const masters = Object.entries(ENQ_MASTER_DEFS).map(([key, def]) => ({
            key, pk: def.pk, label: def.label, extraCols: def.extra,
            active_count: (demoEnqMasters[key] || []).filter(r => (r.company_id == null || r.company_id === session.companyId) && r.status === "Active").length
        }));
        return sendJson(res, 200, { success: true, masters });
    }

    const enqMstListMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)$/);
    if (enqMstListMatch && ENQ_MASTER_DEFS[enqMstListMatch[1]]) {
        const cid = session.companyId;
        const key = enqMstListMatch[1];
        const def = ENQ_MASTER_DEFS[key];
        const rows = demoEnqMasters[key] || (demoEnqMasters[key] = []);
        if (req.method === "GET") {
            const params = new URL(req.url, "http://localhost").searchParams;
            const includeInactive = params.get("include_inactive") === "true";
            const q = (params.get("q") || "").trim().toLowerCase();
            const records = rows.filter(r =>
                (r.company_id == null || r.company_id === cid) &&
                (includeInactive || r.status === "Active") &&
                (!q || [r.master_code, r.master_name, r.description].some(v => String(v || "").toLowerCase().includes(q)))
            );
            return sendJson(res, 200, { success: true, master: { key, pk: def.pk, label: def.label, extraCols: def.extra }, records });
        }
        if (req.method === "POST") {
            const d = await readBody(req);
            const code = String(d.master_code || "").trim().toUpperCase();
            const name = String(d.master_name || "").trim();
            if (!code || !name) return deny(res, 400, "MASTER CODE AND NAME ARE REQUIRED");
            if (key === "quantity_units" && !String(d.unit_symbol || "").trim()) return deny(res, 400, "UNIT SYMBOL IS REQUIRED");
            const dup = rows.find(r => (r.company_id == null || r.company_id === cid) && (String(r.master_code).toUpperCase() === code || String(r.master_name).toLowerCase() === name.toLowerCase()));
            if (dup) return deny(res, 409, "DUPLICATE MASTER CODE OR NAME ALREADY EXISTS");
            const nextId = rows.reduce((m, r) => Math.max(m, Number(r[def.pk]) || 0), 0) + 1;
            const now = new Date().toISOString();
            const actor = DEMO_USER.username.toUpperCase();
            const rec = {
                [def.pk]: nextId,
                company_id: cid,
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
            return sendJson(res, 201, { success: true, record: rec });
        }
    }

    const enqMstOneMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)\/(\d+)$/);
    if (enqMstOneMatch && ENQ_MASTER_DEFS[enqMstOneMatch[1]] && (req.method === "PATCH" || req.method === "PUT")) {
        const cid = session.companyId;
        const key = enqMstOneMatch[1];
        const id = Number(enqMstOneMatch[2]);
        const def = ENQ_MASTER_DEFS[key];
        const rows = demoEnqMasters[key] || [];
        const rec = rows.find(r => Number(r[def.pk]) === id);
        if (!rec) return deny(res, 404, "MASTER RECORD NOT FOUND");
        if (rec.company_id == null) return deny(res, 403, "SYSTEM DEFAULT MASTER RECORDS ARE READ-ONLY");
        if (rec.company_id !== cid) return deny(res, 404, "MASTER RECORD NOT FOUND");
        const d = await readBody(req);
        if (d.master_code !== undefined) {
            const code = String(d.master_code || "").trim().toUpperCase();
            if (!code) return deny(res, 400, "MASTER CODE CANNOT BE EMPTY");
            if (rows.some(r => r !== rec && (r.company_id == null || r.company_id === cid) && String(r.master_code).toUpperCase() === code)) {
                return deny(res, 409, "DUPLICATE MASTER CODE ALREADY EXISTS");
            }
            rec.master_code = code;
        }
        if (d.master_name !== undefined) {
            const name = String(d.master_name || "").trim();
            if (!name) return deny(res, 400, "MASTER NAME CANNOT BE EMPTY");
            if (rows.some(r => r !== rec && (r.company_id == null || r.company_id === cid) && String(r.master_name).toLowerCase() === name.toLowerCase())) {
                return deny(res, 409, "DUPLICATE MASTER NAME ALREADY EXISTS");
            }
            rec.master_name = name;
        }
        if (d.description !== undefined) rec.description = d.description ? String(d.description).trim() : null;
        if (d.status === "Active" || d.status === "Inactive") rec.status = d.status;
        for (const c of def.extra) if (d[c] !== undefined) rec[c] = d[c] === "" ? null : d[c];
        rec.modified_by = DEMO_USER.username.toUpperCase();
        rec.modified_at = new Date().toISOString();
        return sendJson(res, 200, { success: true, record: rec });
    }

    if (req.method === "GET" && urlPath === "/api/leads/search") {
        const cid = session.companyId;
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = (params.get("q") || "").trim().toLowerCase();
        const leads = demoLeads.filter(l => l.company_id === cid && (!q || [l.lead_code, l.company_name, l.contact_person_name, l.contact_number].some(v => String(v || "").toLowerCase().includes(q))));
        return sendJson(res, 200, { success: true, leads });
    }

    if (req.method === "POST" && urlPath === "/api/enq/enquiries/create-lead") {
        const cid = session.companyId;
        const d = await readBody(req);
        const company_name = String(d.company_name || "").trim();
        const contact_person_name = String(d.contact_person_name || "").trim();
        const contact_number = String(d.contact_number || "").trim();
        if (!company_name || !contact_person_name || !contact_number) {
            return deny(res, 400, "COMPANY NAME, CONTACT PERSON AND CONTACT NUMBER ARE REQUIRED");
        }
        const id = nextDemoLeadId++;
        const now = new Date();
        const lead = {
            lead_id: id,
            company_id: cid,
            branch_id: session.branchId || 1,
            lead_code: `LD-${now.getFullYear()}-${String(id).padStart(4, "0")}`,
            source_id: d.source_id ? Number(d.source_id) : null,
            company_name,
            contact_person_name,
            contact_number,
            address: String(d.address || "").trim(),
            entry_method: "enquiry_quick_add",
            verification_status: "Unverified",
            created_by: DEMO_USER.username.toUpperCase(),
            created_at: now.toISOString()
        };
        demoLeads.unshift(lead);
        return sendJson(res, 201, { success: true, lead });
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
            .filter(e => !q || [e.enquiry_number, e.customer_name, e.company_name, e.customer_code, e.linked_lead_code, e.commodity_name, e.load_type, e.enquiry_source, e.linked_channel_name, e.handled_by_name, e.assigned_branch_name, e.origin_display, e.destination_display].some(v => String(v || "").toLowerCase().includes(q)));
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
        const isDraft = Boolean(d.is_draft);
        const isLeadSubject = String(d.subject_type || "").toLowerCase() === "lead" || (!d.customer_id && Boolean(d.lead_id));
        const cust = !isLeadSubject && d.customer_id ? cstCustomers.find(c => c.company_id === cid && c.customer_id === Number(d.customer_id)) : null;
        const lead = isLeadSubject && d.lead_id ? demoLeads.find(l => l.company_id === cid && l.lead_id === Number(d.lead_id)) : null;
        if (!isLeadSubject && !cust && !isDraft) {
            return deny(res, 400, "REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01) OR LEAD MUST BE SELECTED");
        }
        if (isLeadSubject && d.lead_id && !lead && !isDraft) {
            return deny(res, 404, "SELECTED LEAD NOT FOUND");
        }
        if (!isDraft && !String(d.commodity_name || "").trim() && !(Array.isArray(d.cargo_items) && d.cargo_items.length && String(d.cargo_items[0].commodity_name || d.cargo_items[0].item_name || "").trim())) {
            return deny(res, 400, "COMMODITY / MATERIAL NAME IS REQUIRED");
        }
        const pinRe = /^\d{6}$/;
        for (const loc of [
            ...(Array.isArray(d.pickup_locations) ? d.pickup_locations : []),
            ...(Array.isArray(d.delivery_locations) ? d.delivery_locations : []),
            ...(Array.isArray(d.loading_points) ? d.loading_points : []),
            ...(Array.isArray(d.unloading_points) ? d.unloading_points : [])
        ]) {
            const p = String(loc.pincode || loc.pin_code || loc.pinCode || "").trim();
            if (p && !pinRe.test(p)) return deny(res, 400, "PIN CODE MUST BE 6 DIGITS");
        }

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
                credit_status_snapshot: creditSnapshot,
                enquiry_version: nextVer,
                audit_history: hist,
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
                enquiry_status: d.enquiry_status || (isDraft ? "Draft" : "Open"),
                enquiry_version: 1,
                audit_history: [{ audit_id: 1, action: isDraft ? "DRAFT_CREATED" : "CREATED", version: 1, changed_by: actor, changed_at: now.toISOString(), summary: isDraft ? "Initial draft saved" : "Enquiry created" }],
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

    // =========================================================
    // FINANCE · CHART OF ACCOUNTS (GL MASTER) — IN-MEMORY DEMO
    // =========================================================
    if (urlPath.startsWith("/api/finance/gl-accounts")) {
        const cid = Number(req.headers["x-company-id"] || session.companyId || 1);
        const fy = String(req.headers["x-financial-year"] || "2026-27").trim();
        const rows = ensureDemoCoa(cid);
        const base = "/api/finance/gl-accounts";
        const perms = { canCreate: true, canEdit: true, canActivate: true, canDeactivate: true, canSeed: true };

        const enrichDemoAccount = (a) => {
            const gstStore = ensureDemoGst(cid);
            const clsById = new Map(gstStore.classifications.map(c => [String(c.id), c]));
            const def = a.default_gst_classification_id ? clsById.get(String(a.default_gst_classification_id)) : null;
            const maps = gstStore.ledgerMappings
                .filter(m => m.is_active && m.ledger_id === a.id)
                .sort((x, y) => (y.is_default ? 1 : 0) - (x.is_default ? 1 : 0) || String(y.effective_from).localeCompare(String(x.effective_from)))
                .map(m => {
                    const c = clsById.get(String(m.gst_classification_id));
                    return { ...m, classification_code: c?.classification_code || "", classification_name: c?.classification_name || "" };
                });
            return {
                ...a,
                default_gst_classification_id: a.default_gst_classification_id || null,
                default_itc_treatment: a.default_itc_treatment || null,
                gst_effective_from: a.gst_effective_from || null,
                gst_effective_to: a.gst_effective_to || null,
                default_gst_classification_code: def?.classification_code || "",
                default_gst_classification_name: def?.classification_name || "",
                gst_mappings: maps
            };
        };

        if (req.method === "GET" && urlPath === base) {
            const u = new URL(req.url, "http://localhost");
            const type = String(u.searchParams.get("type") || "").toUpperCase();
            const sub = String(u.searchParams.get("sub_ledger_type") || "").toUpperCase();
            const grp = u.searchParams.get("is_group");
            const st = String(u.searchParams.get("status") || "ACTIVE").toUpperCase();
            const q = String(u.searchParams.get("q") || "").trim().toLowerCase();
            const filtered = rows
                .filter(a => (!type || !TYPES.includes(type) || a.account_type === type))
                .filter(a => (!sub || a.sub_ledger_type === sub))
                .filter(a => (grp !== "true" && grp !== "false") || String(a.is_group) === grp)
                .filter(a => st === "ALL" || a.status === (st === "INACTIVE" ? "INACTIVE" : "ACTIVE"))
                .filter(a => !q || (a.gl_code + " " + a.account_name + " " + (a.parent_group || "")).toLowerCase().includes(q))
                .sort((a, b) => a.account_type.localeCompare(b.account_type) || a.gl_code.localeCompare(b.gl_code))
                .map(enrichDemoAccount);
            return sendJson(res, 200, { success: true, companyId: cid, financialYear: fy, accounts: filtered, permissions: perms });
        }

        if (req.method === "GET" && urlPath === base + "/vehicle-mapping") {
            const u = new URL(req.url, "http://localhost");
            const ownership = String(u.searchParams.get("ownership_type") || "OWNED").toUpperCase();
            if (!["OWNED", "ATTACHED", "MARKET"].includes(ownership)) return deny(res, 400, "OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
            const byCode = code => rows.find(x => x.gl_code === code && x.status === "ACTIVE" && !x.is_group) || null;
            if (ownership === "OWNED") {
                const assetAccounts = rows.filter(x => x.account_type === "ASSET" && !x.is_group && x.status === "ACTIVE").sort((a, b) => a.gl_code.localeCompare(b.gl_code));
                return sendJson(res, 200, {
                    success: true, ownershipType: ownership, assetGlEnabled: true, assetAccounts,
                    hireExpense: null, vendorPayable: null,
                    accumDepreciation: byCode("1519-001"), depExpense: byCode("5300-003"),
                    loanLiability: byCode("2200-001"), maintExpense: byCode("5200-001"),
                    tyreExpense: byCode("5200-002"), fuelExpense: byCode("5100-003"), complianceExpense: byCode("5200-003")
                });
            }
            const hireCode = ownership === "ATTACHED" ? "5100-001" : "5100-002";
            return sendJson(res, 200, {
                success: true, ownershipType: ownership, assetGlEnabled: false, assetAccounts: [],
                hireExpense: byCode(hireCode), vendorPayable: byCode("2100-001"),
                accumDepreciation: null, depExpense: null, loanLiability: null,
                maintExpense: byCode("5200-001"), tyreExpense: byCode("5200-002"),
                fuelExpense: byCode("5100-003"), complianceExpense: byCode("5200-003")
            });
        }

        if (req.method === "GET" && urlPath === base + "/next-code") {
            const u = new URL(req.url, "http://localhost");
            const rawParent = String(u.searchParams.get("parent_gl_id") || "").trim();
            const isRootToken = rawParent.startsWith("ROOT:");
            const parentType = isRootToken ? rawParent.slice(5).toUpperCase() : (rawParent ? rows.find(x => x.id === rawParent)?.account_type : null);
            const type = String(u.searchParams.get("type") || parentType || "ASSET").toUpperCase();
            if (!TYPES.includes(type)) return deny(res, 400, "INVALID ACCOUNT TYPE");
            return sendJson(res, 200, { success: true, ...nextDemoGlCode(rows, type, isRootToken ? null : (rawParent || null)) });
        }

        if (req.method === "POST" && urlPath === base + "/seed") {
            const seeded = seedDemoCoaRows(cid, rows);
            return sendJson(res, 200, { success: true, seeded, message: "DEFAULT LOGISTICS COA SEEDED SAFELY; EXISTING GL CODES WERE NOT OVERWRITTEN" });
        }

        if (req.method === "POST" && urlPath === base) {
            const d = await readBody(req);
            const rawParent = String(d.parent_gl_id || "").trim();
            const isRootToken = rawParent.startsWith("ROOT:");
            const parent = (!isRootToken && rawParent) ? rows.find(x => x.id === rawParent) : null;
            if (!isRootToken && rawParent && (!parent || !parent.is_group)) return deny(res, 400, "PARENT MUST BE A GROUP / HEADING ACCOUNT");
            const type = String(d.account_type || (isRootToken ? rawParent.slice(5) : parent?.account_type) || "").toUpperCase();
            const name = String(d.account_name || "").trim();
            const isGroup = d.is_group === true;
            const sub = isGroup ? "NONE" : String(d.sub_ledger_type || "NONE").toUpperCase();
            const tds = isGroup ? null : (String(d.tds_section || "").trim().toUpperCase() || null);
            if (!TYPES.includes(type)) return deny(res, 400, "SELECT A VALID PARENT HEADING OR ACCOUNT TYPE");
            if (!name || name.length > 180) return deny(res, 400, "NAME IS REQUIRED");
            if (parent && parent.account_type !== type) return deny(res, 400, "PARENT ACCOUNT TYPE MUST MATCH");
            const n = nextDemoGlCode(rows, type, parent?.id || null);
            const code = String(d.gl_code || n.gl_code).trim();
            if (!/^[1-5][0-9]{3}(-[0-9]{2,3})*$/.test(code)) return deny(res, 400, "INVALID GL CODE FORMAT");
            if (rows.some(x => x.gl_code === code)) return deny(res, 409, "DUPLICATE GL CODE " + code);
            const now = new Date().toISOString();
            const defClsId = (!isGroup && d.gst_applicable === true && d.default_gst_classification_id) ? Number(d.default_gst_classification_id) || null : null;
            const defItc = (!isGroup && d.gst_applicable === true && d.default_itc_treatment) ? String(d.default_itc_treatment).toUpperCase() : null;
            const gstFrom = (!isGroup && d.gst_effective_from) ? String(d.gst_effective_from).slice(0, 10) : null;
            const gstTo = (!isGroup && d.gst_effective_to) ? String(d.gst_effective_to).slice(0, 10) : null;
            const acc = {
                id: crypto.randomUUID(), company_id: cid, gl_code: code, account_name: name, account_type: type,
                parent_group: parent?.account_name || d.parent_group || null, parent_gl_id: parent?.id || null,
                is_group: isGroup, normal_balance: BALANCE[type], sub_ledger_type: sub,
                gst_applicable: isGroup ? false : d.gst_applicable === true,
                default_gst_classification_id: defClsId,
                default_itc_treatment: defItc,
                gst_effective_from: gstFrom,
                gst_effective_to: gstTo,
                tds_section: tds,
                allow_manual_journal: isGroup ? false : d.allow_manual_journal !== false, status: "ACTIVE",
                created_at: now, updated_at: now
            };
            rows.push(acc);
            if (acc.gst_applicable && defClsId) {
                const gstStore = ensureDemoGst(cid);
                gstStore.ledgerMappings.push({
                    id: gstStore.nextMapId++, company_id: cid, ledger_id: acc.id,
                    gst_classification_id: defClsId, itc_treatment: defItc || "ELIGIBLE",
                    is_default: true, effective_from: gstFrom || now.slice(0, 10), effective_to: gstTo, is_active: true
                });
            }
            return sendJson(res, 201, { success: true, account: enrichDemoAccount(acc) });
        }

        const gstMapMatch = urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})\/gst-mappings(?:\/(\d+))?$/i);
        if (gstMapMatch) {
            const ledgerId = gstMapMatch[1], mapId = gstMapMatch[2] ? Number(gstMapMatch[2]) : null;
            const acc = rows.find(x => x.id === ledgerId);
            if (!acc) return deny(res, 404, "GL ACCOUNT NOT FOUND");
            const gstStore = ensureDemoGst(cid);
            if (req.method === "GET" && !mapId) {
                const clsById = new Map(gstStore.classifications.map(c => [String(c.id), c]));
                const mappings = gstStore.ledgerMappings
                    .filter(m => m.is_active && m.ledger_id === ledgerId)
                    .sort((x, y) => (y.is_default ? 1 : 0) - (x.is_default ? 1 : 0) || String(y.effective_from).localeCompare(String(x.effective_from)))
                    .map(m => {
                        const c = clsById.get(String(m.gst_classification_id));
                        return { ...m, classification_code: c?.classification_code || "", classification_name: c?.classification_name || "", supply_nature: c?.supply_nature || "", gst_treatment: c?.gst_treatment || "", rcm_applicable: c?.rcm_applicable || "NO", itc_eligibility: c?.itc_eligibility || "ELIGIBLE" };
                    });
                return sendJson(res, 200, { success: true, mappings });
            }
            if (req.method === "POST" && !mapId) {
                const d = await readBody(req);
                const clsId = Number(d.gst_classification_id);
                if (!gstStore.classifications.some(c => c.id === clsId)) return deny(res, 400, "SELECT A VALID GST CLASSIFICATION");
                const itc = String(d.itc_treatment || "ELIGIBLE").toUpperCase();
                if (!gstEngine.ITC_OPTIONS.includes(itc)) return deny(res, 400, "INVALID ITC TREATMENT");
                const ef = String(d.effective_from || new Date().toISOString().slice(0, 10)).slice(0, 10);
                const et = d.effective_to ? String(d.effective_to).slice(0, 10) : null;
                const isDef = d.is_default === true;
                if (isDef) {
                    gstStore.ledgerMappings.filter(m => m.ledger_id === ledgerId).forEach(m => { m.is_default = false; });
                    acc.gst_applicable = true;
                    acc.default_gst_classification_id = clsId;
                    acc.default_itc_treatment = itc;
                    acc.gst_effective_from = ef;
                    acc.gst_effective_to = et;
                }
                const mp = { id: gstStore.nextMapId++, company_id: cid, ledger_id: ledgerId, gst_classification_id: clsId, itc_treatment: itc, is_default: isDef, effective_from: ef, effective_to: et, is_active: true };
                gstStore.ledgerMappings.push(mp);
                return sendJson(res, 201, { success: true, mapping: mp });
            }
            if (req.method === "DELETE" && mapId) {
                const mp = gstStore.ledgerMappings.find(m => m.id === mapId && m.ledger_id === ledgerId);
                if (mp) mp.is_active = false;
                return sendJson(res, 200, { success: true });
            }
        }

        const glMatch = urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
        if (glMatch && req.method === "PATCH" && !glMatch[2]) {
            const acc = rows.find(x => x.id === glMatch[1]);
            if (!acc) return deny(res, 404, "GL ACCOUNT NOT FOUND");
            const d = await readBody(req);
            const rawParent = d.parent_gl_id !== undefined ? String(d.parent_gl_id || "").trim() : String(acc.parent_gl_id || "");
            const isRootToken = rawParent.startsWith("ROOT:");
            const parent = (!isRootToken && rawParent) ? rows.find(x => x.id === rawParent) : null;
            if (parent && parent.id === acc.id) return deny(res, 400, "AN ACCOUNT CANNOT BE ITS OWN PARENT");
            const type = String(d.account_type || (isRootToken ? rawParent.slice(5) : parent?.account_type) || acc.account_type).toUpperCase();
            const name = String(d.account_name || "").trim();
            if (!TYPES.includes(type) || !name) return deny(res, 400, "INVALID ACCOUNT DATA");
            const hasChildren = rows.some(x => x.parent_gl_id === acc.id);
            const nextGroup = d.is_group !== undefined ? d.is_group === true : acc.is_group;
            if (!nextGroup && hasChildren) return deny(res, 409, "GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
            const parentChanged = String(parent?.id || "") !== String(acc.parent_gl_id || "");
            if ((type !== acc.account_type || parentChanged) && !hasChildren) {
                acc.gl_code = nextDemoGlCode(rows, type, parent?.id || null).gl_code;
            }
            acc.account_name = name;
            acc.account_type = type;
            acc.parent_gl_id = parent?.id || null;
            acc.parent_group = parent?.account_name || null;
            acc.is_group = nextGroup;
            acc.normal_balance = BALANCE[type];
            acc.sub_ledger_type = nextGroup ? "NONE" : String(d.sub_ledger_type !== undefined ? d.sub_ledger_type : acc.sub_ledger_type || "NONE").toUpperCase();
            acc.gst_applicable = nextGroup ? false : (d.gst_applicable !== undefined ? d.gst_applicable === true : acc.gst_applicable);
            acc.default_gst_classification_id = (!nextGroup && acc.gst_applicable && d.default_gst_classification_id !== undefined) ? (d.default_gst_classification_id ? Number(d.default_gst_classification_id) || null : null) : (acc.gst_applicable ? acc.default_gst_classification_id || null : null);
            acc.default_itc_treatment = (!nextGroup && acc.gst_applicable && d.default_itc_treatment !== undefined) ? (d.default_itc_treatment ? String(d.default_itc_treatment).toUpperCase() : null) : (acc.gst_applicable ? acc.default_itc_treatment || null : null);
            acc.gst_effective_from = (!nextGroup && d.gst_effective_from !== undefined) ? (d.gst_effective_from ? String(d.gst_effective_from).slice(0, 10) : null) : acc.gst_effective_from || null;
            acc.gst_effective_to = (!nextGroup && d.gst_effective_to !== undefined) ? (d.gst_effective_to ? String(d.gst_effective_to).slice(0, 10) : null) : acc.gst_effective_to || null;
            acc.tds_section = nextGroup ? null : (d.tds_section !== undefined ? (String(d.tds_section || "").trim().toUpperCase() || null) : acc.tds_section);
            acc.allow_manual_journal = nextGroup ? false : (d.allow_manual_journal !== undefined ? d.allow_manual_journal !== false : acc.allow_manual_journal);
            acc.updated_at = new Date().toISOString();
            if (acc.gst_applicable && acc.default_gst_classification_id) {
                const gstStore = ensureDemoGst(cid);
                gstStore.ledgerMappings.filter(m => m.ledger_id === acc.id).forEach(m => { m.is_default = false; });
                gstStore.ledgerMappings.push({
                    id: gstStore.nextMapId++, company_id: cid, ledger_id: acc.id,
                    gst_classification_id: acc.default_gst_classification_id,
                    itc_treatment: acc.default_itc_treatment || "ELIGIBLE",
                    is_default: true,
                    effective_from: acc.gst_effective_from || acc.updated_at.slice(0, 10),
                    effective_to: acc.gst_effective_to,
                    is_active: true
                });
            }
            return sendJson(res, 200, { success: true, account: enrichDemoAccount(acc) });
        }

        if (glMatch && req.method === "POST" && glMatch[2]) {
            const acc = rows.find(x => x.id === glMatch[1]);
            if (!acc) return deny(res, 404, "GL ACCOUNT NOT FOUND");
            const d = await readBody(req);
            const st = String(d.status || "").toUpperCase();
            if (!["ACTIVE", "INACTIVE"].includes(st)) return deny(res, 400, "INVALID STATUS");
            acc.status = st;
            acc.updated_at = new Date().toISOString();
            return sendJson(res, 200, { success: true, account: { id: acc.id, gl_code: acc.gl_code, status: acc.status } });
        }

        if (req.method === "POST" && urlPath === base + "/bulk-delete") {
            const d = await readBody(req);
            const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(x => String(x || "").trim()).filter(Boolean))];
            if (!ids.length) return deny(res, 400, "NO GL ACCOUNT IDS PROVIDED");
            const deleted = [];
            const skipped = [];
            // Evaluate deeper/child codes first
            const targets = ids.map(id => rows.find(x => x.id === id)).filter(Boolean)
                .sort((a, b) => (b.gl_code.length - a.gl_code.length) || b.gl_code.localeCompare(a.gl_code));
            for (const row of targets) {
                const hasChild = rows.some(x => x.parent_gl_id === row.id);
                if (hasChild) { skipped.push({ id: row.id, code: row.gl_code, reason: "Has child groups/ledgers" }); continue; }
                const idx = rows.findIndex(x => x.id === row.id);
                if (idx >= 0) { rows.splice(idx, 1); deleted.push({ id: row.id, code: row.gl_code }); }
            }
            return sendJson(res, 200, {
                success: true,
                deletedCount: deleted.length,
                deleted,
                skipped,
                message: `Deleted ${deleted.length} GL record(s)` + (skipped.length ? `, skipped ${skipped.length} referenced record(s).` : ".")
            });
        }

        return deny(res, 404, "GL MASTER ENDPOINT NOT FOUND");
    }

    // =========================================================
    // FINANCE & TAX COMPLIANCE · GST-001 CLASSIFICATION MASTER
    // Zero hardcoded GST rates — starts empty until configured.
    // =========================================================
    if (urlPath.startsWith("/api/tax-compliance")) {
        const cid = Number(req.headers["x-company-id"] || session.companyId || 1);
        const gstStore = ensureDemoGst(cid);
        return await taxComplianceApi.handleDemo({ req, res, urlPath, cid, actor: DEMO_USER.username, gstStore, readBody, sendJson, deny });
    }
    if (urlPath.startsWith("/api/finance/gst-classifications")) {
        const cid = Number(req.headers["x-company-id"] || session.companyId || 1);
        const fy = String(req.headers["x-financial-year"] || "2026-27").trim();
        const st = ensureDemoGst(cid);
        if (urlPath.startsWith("/api/finance/gst-classifications/tabs")) {
            return await gstTabsApi.handleDemoTabs({ req, res, urlPath, cid, actor: DEMO_USER.username, rootStore: st, readBody, sendJson, deny });
        }
        const glRows = ensureDemoCoa(cid);
        const base = "/api/finance/gst-classifications";
        const perms = { canCreate: true, canEdit: true, canActivate: true, canDeactivate: true };

        const sendXlsx = (fileName, buf) => {
            res.writeHead(200, {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="${fileName}"`,
                "Content-Length": buf.length,
                "Cache-Control": "no-store"
            });
            res.end(buf);
            return true;
        };

        const ensureDemoValRules = () => {
            if (!Array.isArray(st.valuationRules)) st.valuationRules = [];
            if (!st.nextValRuleId) st.nextValRuleId = 1;
            if (!Array.isArray(st.eieRules)) st.eieRules = [];
            if (!st.nextEieId) st.nextEieId = 1;
            if (!st.valuationRules.length && Array.isArray(gstEngine.DEFAULT_VALUATION_RULES)) {
                const now = new Date().toISOString();
                for (const vr of gstEngine.DEFAULT_VALUATION_RULES) {
                    st.valuationRules.push({
                        id: st.nextValRuleId++,
                        company_id: cid,
                        rule_code: vr.rule_code,
                        rule_name: vr.rule_name,
                        legal_section: vr.legal_section || "",
                        description: vr.description || "",
                        is_default: Boolean(vr.is_default),
                        is_active: true,
                        created_at: now,
                        updated_at: now
                    });
                }
            }
        };
        ensureDemoValRules();

        const hydrate = (asOfDate) => st.classifications.map(c => {
            const rates = st.rates.filter(r => r.gst_classification_id === c.id)
                .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)) || b.id - a.id);
            const cur = gstEngine.resolveEffectiveRate(rates, asOfDate);
            const isZeroFrozen = Boolean(c.is_non_gst_supply)
                || c.schedule_classification === "SCHEDULE_III"
                || !["TAXABLE", "ZERO_RATED"].includes(String(c.gst_treatment || "").toUpperCase());
            return {
                ...c, current_rate: cur,
                gst_rate: cur ? Number(cur.gst_rate) : (isZeroFrozen ? 0 : null),
                cgst_rate: cur ? Number(cur.cgst_rate) : 0,
                sgst_rate: cur ? Number(cur.sgst_rate) : 0,
                igst_rate: cur ? Number(cur.igst_rate) : 0,
                cess_rate: cur ? Number(cur.cess_rate) : 0
            };
        });

        const filterRows = (items, f = {}) => {
            const status = String(f.status || "ALL").toUpperCase();
            const sup = String(f.supply_nature || "").toUpperCase();
            const txn = String(f.transaction_nature || "").toUpperCase();
            const nos = String(f.nature_of_supply || "").toUpperCase();
            const q = String(f.q || "").trim().toLowerCase();
            return items.filter(c =>
                (status === "ALL" || (status === "ACTIVE" ? c.is_active : !c.is_active)) &&
                (!sup || c.supply_nature === sup) &&
                (!txn || c.transaction_nature === txn || c.transaction_nature === "BOTH") &&
                (!nos || c.nature_of_supply === nos) &&
                (!q || `${c.classification_code} ${c.classification_name} ${c.hsn_code} ${c.sac_code} ${c.nature_of_supply} ${c.gstr3b_category} ${c.schedule_classification || ""} ${c.valuation_rule_code || ""}`.toLowerCase().includes(q))
            );
        };

        const buildClsRecord = (idVal, code, val, now) => ({
            id: idVal, company_id: cid, classification_code: code,
            classification_name: val.classification_name, description: val.description, is_active: val.is_active,
            supply_nature: val.supply_nature, transaction_nature: val.transaction_nature,
            is_non_gst_supply: Boolean(val.is_non_gst_supply),
            eligible_itc_applicable: val.eligible_itc_applicable || (val.transaction_nature === "INWARD" ? (val.is_non_gst_supply ? "NO" : "YES") : "NO"),
            nature_of_supply: val.nature_of_supply, gstr3b_category: val.gstr3b_category,
            gst_treatment: val.gst_treatment, hsn_code: val.hsn_code, sac_code: val.sac_code,
            zero_rated_classification: val.zero_rated_classification,
            export_sez_classification: val.export_sez_classification,
            rcm_applicable: val.rcm_applicable,
            itc_available_classification: val.itc_available_classification,
            itc_eligibility: val.itc_eligibility,
            itc_reversal_classification: val.itc_reversal_classification,
            section_17_5_applicable: val.section_17_5_applicable,
            section_17_5_note: val.itc_restriction_reference || val.section_17_5_note || "",
            itc_restriction_reference: val.itc_restriction_reference || val.section_17_5_note || "",
            schedule_classification: val.schedule_classification || "NONE",
            schedule_clause: val.schedule_clause || "",
            valuation_rule_code: val.valuation_rule_code || "SEC_15_1_TX_VALUE",
            einvoice_rule_id: val.einvoice_rule_id || null,
            eway_rule_id: val.eway_rule_id || null,
            place_of_supply_treatment: val.place_of_supply_treatment || "LOCATION_OF_RECIPIENT",
            cgst_act_section: val.cgst_act_section, cgst_rules: val.cgst_rules,
            notification_number: val.notification_number, notification_date: val.notification_date,
            effective_from: val.effective_from, effective_to: val.effective_to,
            created_at: now, updated_at: now
        });

        try {
            if (req.method === "GET" && (urlPath === base + "/meta" || urlPath === base + "/rules-meta")) {
                return sendJson(res, 200, {
                    success: true,
                    version: "3.0",
                    states: gstEngine.INDIA_STATES,
                    supplyNatures: gstEngine.SUPPLY_NATURES,
                    yesNo: gstEngine.YES_NO,
                    outwardNatureOfSupply: gstEngine.OUTWARD_NATURE_OF_SUPPLY,
                    inwardNatureOfSupply: gstEngine.INWARD_NATURE_OF_SUPPLY,
                    zeroRatedClassifications: gstEngine.ZERO_RATED_CLASSIFICATIONS,
                    exportSezClassifications: gstEngine.EXPORT_SEZ_CLASSIFICATIONS,
                    rcmOptions: gstEngine.RCM_OPTIONS,
                    itcAvailableClassifications: gstEngine.ITC_AVAILABLE_CLASSIFICATIONS,
                    itcOptions: gstEngine.ITC_OPTIONS,
                    itcReversalClassifications: gstEngine.ITC_REVERSAL_CLASSIFICATIONS,
                    itcTxReconClassifications: gstEngine.ITC_TX_RECON_CLASSIFICATIONS,
                    sec175Options: gstEngine.SEC175_OPTIONS,
                    scheduleClassifications: gstEngine.SCHEDULE_CLASSIFICATIONS,
                    scheduleClauses: gstEngine.SCHEDULE_CLAUSES,
                    defaultValuationRules: gstEngine.DEFAULT_VALUATION_RULES,
                    einvoiceEwayCategories: gstEngine.EINVOICE_EWAY_CATEGORIES,
                    einvoiceSupplyTypes: gstEngine.EINVOICE_SUPPLY_TYPES,
                    einvoiceDocTypes: gstEngine.EINVOICE_DOC_TYPES,
                    ewaySupplyTypes: gstEngine.EWAY_SUPPLY_TYPES,
                    ewaySubSupplyTypes: gstEngine.EWAY_SUB_SUPPLY_TYPES,
                    ewayDocTypes: gstEngine.EWAY_DOC_TYPES,
                    partyLevelPosTreatments: gstEngine.POS_TREATMENTS,
                    posTreatments: gstEngine.POS_TREATMENTS
                });
            }
            // Separate Valuation Rules Master (CGST Sec 15 & Rules 27-35)
            if (urlPath === base + "/valuation-rules") {
                if (req.method === "GET") {
                    const rules = [...st.valuationRules].sort((a, b) => (Number(b.is_default) - Number(a.is_default)) || String(a.rule_code).localeCompare(String(b.rule_code)));
                    return sendJson(res, 200, { success: true, rules });
                }
                if (req.method === "POST") {
                    const d = await readBody(req);
                    const v = validateValuationRulePayload(d, false);
                    if (st.valuationRules.some(r => String(r.rule_code).toUpperCase() === v.rule_code)) {
                        return deny(res, 409, `VALUATION RULE ${v.rule_code} ALREADY EXISTS`);
                    }
                    const now = new Date().toISOString();
                    if (v.is_default) st.valuationRules.forEach(r => { r.is_default = false; });
                    const rec = {
                        id: st.nextValRuleId++, company_id: cid,
                        rule_code: v.rule_code, rule_name: v.rule_name, legal_section: v.legal_section,
                        description: v.description, is_default: v.is_default, is_active: v.is_active,
                        created_at: now, updated_at: now
                    };
                    st.valuationRules.push(rec);
                    return sendJson(res, 201, { success: true, rule: rec, message: `Added valuation rule ${v.rule_code}.` });
                }
            }
            const vrMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/valuation-rules\/(\d+)$/);
            if (vrMatch && req.method === "PATCH") {
                const vrId = Number(vrMatch[1]);
                const rec = st.valuationRules.find(r => r.id === vrId);
                if (!rec) return deny(res, 404, "VALUATION RULE NOT FOUND");
                const d = await readBody(req);
                const v = validateValuationRulePayload({ ...rec, ...d }, true);
                if (v.is_default) st.valuationRules.forEach(r => { if (r.id !== vrId) r.is_default = false; });
                Object.assign(rec, {
                    rule_name: v.rule_name, legal_section: v.legal_section, description: v.description,
                    is_default: v.is_default, is_active: v.is_active, updated_at: new Date().toISOString()
                });
                return sendJson(res, 200, { success: true, rule: rec, message: `Updated ${rec.rule_code}.` });
            }
            // Separate E-Invoice & E-Way Bill Classification Master
            if (urlPath === base + "/einvoice-eway-rules") {
                if (req.method === "GET") {
                    const cat = String(new URL(req.url, "http://localhost").searchParams.get("category") || "").toUpperCase();
                    const rules = st.eieRules
                        .filter(r => !gstEngine.EINVOICE_EWAY_CATEGORIES.includes(cat) || r.rule_category === cat || r.rule_category === "BOTH")
                        .sort((a, b) => String(a.rule_code).localeCompare(String(b.rule_code)));
                    return sendJson(res, 200, { success: true, rules });
                }
                if (req.method === "POST") {
                    const d = await readBody(req);
                    const v = validateEieRulePayload(d);
                    const code = "EIE-" + String(st.nextEieId).padStart(4, "0");
                    const now = new Date().toISOString();
                    const rec = {
                        id: st.nextEieId++, company_id: cid, rule_code: code,
                        rule_name: v.rule_name, rule_category: v.rule_category,
                        einvoice_applicable: v.einvoice_applicable, einvoice_supply_type: v.einvoice_supply_type,
                        einvoice_doc_type: v.einvoice_doc_type, einvoice_exemption_reason: v.einvoice_exemption_reason,
                        eway_applicable: v.eway_applicable, eway_threshold_amount: v.eway_threshold_amount,
                        eway_supply_type: v.eway_supply_type, eway_sub_supply_type: v.eway_sub_supply_type,
                        eway_doc_type: v.eway_doc_type, eway_exempt_reason: v.eway_exempt_reason,
                        legal_reference: v.legal_reference, effective_from: v.effective_from, effective_to: v.effective_to,
                        is_active: v.is_active, created_at: now, updated_at: now
                    };
                    st.eieRules.push(rec);
                    return sendJson(res, 201, { success: true, rule: rec, message: `Created ${code} · ${v.rule_name}.` });
                }
            }
            const eieMatch = urlPath.match(/^\/api\/finance\/gst-classifications\/einvoice-eway-rules\/(\d+)(?:\/(status))?$/);
            if (eieMatch) {
                const eieId = Number(eieMatch[1]), sub = eieMatch[2] || "";
                const rec = st.eieRules.find(r => r.id === eieId);
                if (!rec) return deny(res, 404, "E-INVOICE/E-WAY RULE NOT FOUND");
                if (req.method === "PATCH" && !sub) {
                    const d = await readBody(req);
                    const v = validateEieRulePayload({ ...rec, ...d });
                    Object.assign(rec, {
                        rule_name: v.rule_name, rule_category: v.rule_category,
                        einvoice_applicable: v.einvoice_applicable, einvoice_supply_type: v.einvoice_supply_type,
                        einvoice_doc_type: v.einvoice_doc_type, einvoice_exemption_reason: v.einvoice_exemption_reason,
                        eway_applicable: v.eway_applicable, eway_threshold_amount: v.eway_threshold_amount,
                        eway_supply_type: v.eway_supply_type, eway_sub_supply_type: v.eway_sub_supply_type,
                        eway_doc_type: v.eway_doc_type, eway_exempt_reason: v.eway_exempt_reason,
                        legal_reference: v.legal_reference, effective_from: v.effective_from, effective_to: v.effective_to,
                        is_active: v.is_active, updated_at: new Date().toISOString()
                    });
                    return sendJson(res, 200, { success: true, rule: rec, message: `Updated ${rec.rule_code}.` });
                }
                if (req.method === "POST" && sub === "status") {
                    const d = await readBody(req);
                    rec.is_active = d?.is_active === true;
                    rec.updated_at = new Date().toISOString();
                    return sendJson(res, 200, { success: true, rule: rec });
                }
            }
            if (req.method === "GET" && urlPath === base + "/lookup") {
                const dir = String(new URL(req.url, "http://localhost").searchParams.get("direction") || "").toUpperCase();
                const today = new Date().toISOString().slice(0, 10);
                const items = hydrate(today)
                    .filter(c => c.is_active && (!dir || c.transaction_nature === dir || c.transaction_nature === "BOTH"))
                    .map(c => ({
                        id: c.id, classification_code: c.classification_code, classification_name: c.classification_name,
                        transaction_nature: c.transaction_nature, is_non_gst_supply: Boolean(c.is_non_gst_supply),
                        eligible_itc_applicable: c.eligible_itc_applicable, nature_of_supply: c.nature_of_supply,
                        gstr3b_category: c.gstr3b_category, supply_nature: c.supply_nature, gst_treatment: c.gst_treatment,
                        hsn_code: c.hsn_code, sac_code: c.sac_code,
                        zero_rated_classification: c.zero_rated_classification, export_sez_classification: c.export_sez_classification,
                        rcm_applicable: c.rcm_applicable, itc_eligibility: c.itc_eligibility,
                        itc_available_classification: c.itc_available_classification,
                        itc_reversal_classification: c.itc_reversal_classification,
                        section_17_5_applicable: c.section_17_5_applicable,
                        schedule_classification: c.schedule_classification, schedule_clause: c.schedule_clause,
                        valuation_rule_code: c.valuation_rule_code, einvoice_rule_id: c.einvoice_rule_id, eway_rule_id: c.eway_rule_id,
                        is_active: c.is_active, gst_rate: c.gst_rate
                    }));
                return sendJson(res, 200, { success: true, items, cached: true });
            }
            if (req.method === "GET" && urlPath === base + "/rates") {
                const u = new URL(req.url, "http://localhost");
                const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
                const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
                const byId = new Map(st.classifications.map(c => [c.id, c]));
                const all = [...st.rates]
                    .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)) || b.id - a.id)
                    .map(r => {
                        const c = byId.get(r.gst_classification_id);
                        return { ...r, classification_code: c?.classification_code || "", classification_name: c?.classification_name || "", transaction_nature: c?.transaction_nature || "" };
                    });
                const start = (page - 1) * limit;
                return sendJson(res, 200, { success: true, rates: all.slice(start, start + limit), pagination: { page, limit, total: all.length, totalPages: Math.max(1, Math.ceil(all.length / limit)) } });
            }
            if (req.method === "GET" && urlPath === base + "/audit-log") {
                const u = new URL(req.url, "http://localhost");
                const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
                const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
                const all = [...st.audit].reverse();
                const start = (page - 1) * limit;
                return sendJson(res, 200, { success: true, logs: all.slice(start, start + limit), pagination: { page, limit, total: all.length, totalPages: Math.max(1, Math.ceil(all.length / limit)) } });
            }
            if (req.method === "GET" && urlPath === base + "/template.xlsx") {
                const wb = await buildGstTemplateWorkbook({ mode: "template", rows: [] });
                return sendXlsx("RAJA-ERP-GST-001-Standard-Template.xlsx", Buffer.from(await wb.xlsx.writeBuffer()));
            }
            if (req.method === "POST" && urlPath === base + "/export.xlsx") {
                const d = await readBody(req);
                const scope = String(d?.scope || "all").toLowerCase();
                const asOf = gstEngine.toIsoDate(d?.as_of_date) || new Date().toISOString().slice(0, 10);
                let items = hydrate(asOf);
                if (scope === "selected" && Array.isArray(d?.ids)) {
                    const idSet = new Set(d.ids.map(Number));
                    items = items.filter(x => idSet.has(Number(x.id)));
                } else if (scope === "filtered") {
                    items = filterRows(items, d?.filters || {});
                }
                const wb = await buildGstTemplateWorkbook({ mode: "export", rows: items });
                return sendXlsx(`RAJA-ERP-GST-001-Export-${scope}-${fy}.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
            }
            if (req.method === "POST" && urlPath === base + "/import-xlsx") {
                const d = await readBody(req, 7 * 1024 * 1024);
                const mode = String(d?.mode || "preview").toLowerCase();
                const b64 = String(d?.base64 || "").replace(/^data:[^;]+;base64,/, "");
                if (!b64) return deny(res, 400, "EXCEL FILE CONTENT IS REQUIRED");
                const buf = Buffer.from(b64, "base64");
                if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 400, "EXCEL FILE MUST BE UNDER 5 MB");
                const parsed = await parseGstWorkbook(buf, st.classifications);
                if (mode === "preview") return sendJson(res, 200, { success: true, mode: "preview", ...parsed });
                if (!parsed.validRows.length) return sendJson(res, 400, { success: false, mode: "commit", message: "No valid rows to import.", ...parsed });
                const now = new Date().toISOString();
                const inserted = [];
                for (const vr of parsed.validRows) {
                    const x = vr.data;
                    const norm = gstEngine.normalizeGst001Rules(x);
                    const code = x.classification_code && /^GSTC-\d+$/i.test(x.classification_code)
                        ? x.classification_code.toUpperCase()
                        : ("GSTC-" + String(st.nextClsId).padStart(4, "0"));
                    const cls = buildClsRecord(st.nextClsId++, code, { ...x, ...norm }, now);
                    st.classifications.push(cls);
                    if (!norm.frozen_zero_tax) {
                        st.rates.push({
                            id: st.nextRateId++, company_id: cid, gst_classification_id: cls.id,
                            gst_rate: x.gst_rate, cgst_rate: x.cgst_rate, sgst_rate: x.sgst_rate, igst_rate: x.igst_rate, cess_rate: x.cess_rate,
                            notification_number: x.notification_number || "", effective_from: x.effective_from, effective_to: x.effective_to || null,
                            remarks: "Imported via Excel", is_active: true, created_at: now
                        });
                    }
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: String(cls.id), action: "CREATE", after_data: { source: "EXCEL_IMPORT", ...cls }, changed_by_name: DEMO_USER.username, changed_at: now });
                    inserted.push({ id: cls.id, classification_code: cls.classification_code, classification_name: cls.classification_name });
                }
                return sendJson(res, 201, {
                    success: true, mode: "commit", importedCount: inserted.length, imported: inserted,
                    summary: parsed.summary, invalidRows: parsed.invalidRows, duplicateRows: parsed.duplicateRows,
                    message: `Imported ${inserted.length} valid classification(s)` + (parsed.invalidRows.length ? `, ${parsed.invalidRows.length} invalid row(s) rejected.` : ".") + (parsed.duplicateRows.length ? ` (${parsed.duplicateRows.length} duplicate(s) skipped.)` : "")
                });
            }
            if (req.method === "POST" && urlPath === base + "/bulk-status") {
                const d = await readBody(req);
                const nextActive = d?.is_active === true;
                const idSet = new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number));
                let cnt = 0;
                const now = new Date().toISOString();
                st.classifications.forEach(c => {
                    if (idSet.has(c.id)) { c.is_active = nextActive; c.updated_at = now; cnt++; }
                });
                if (!cnt) return deny(res, 400, "NO MATCHING CLASSIFICATIONS SELECTED");
                st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: "BULK", action: nextActive ? "ACTIVATE" : "DEACTIVATE", after_data: { count: cnt }, changed_by_name: DEMO_USER.username, changed_at: now });
                return sendJson(res, 200, { success: true, updatedCount: cnt, message: `${nextActive ? "Activated" : "Deactivated"} ${cnt} classification(s).` });
            }
            if (req.method === "POST" && urlPath === base + "/bulk-delete") {
                const d = await readBody(req);
                const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
                if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE CLASSIFICATION");
                const txSet = new Set(st.gstTx.map(t => Number(t.gst_classification_id)));
                const mapSet = new Set(st.ledgerMappings.filter(m => m.is_active !== false).map(m => Number(m.gst_classification_id)));
                const glSet = new Set(glRows.filter(g => g.default_gst_classification_id).map(g => Number(g.default_gst_classification_id)));
                const deleted = [], protectedItems = [];
                for (const idVal of ids) {
                    const idx = st.classifications.findIndex(c => c.id === idVal);
                    if (idx < 0) continue;
                    const row = st.classifications[idx];
                    if (txSet.has(idVal) || mapSet.has(idVal) || glSet.has(idVal)) {
                        const reasons = [];
                        if (txSet.has(idVal)) reasons.push("Used in vouchers/GST transactions");
                        if (mapSet.has(idVal) || glSet.has(idVal)) reasons.push("Linked to Ledger Master");
                        protectedItems.push({ id: row.id, code: row.classification_code, name: row.classification_name, reason: reasons.join(" & ") });
                        continue;
                    }
                    st.classifications.splice(idx, 1);
                    st.rates = st.rates.filter(r => r.gst_classification_id !== idVal);
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: String(idVal), action: "DELETE", before_data: row, changed_by_name: DEMO_USER.username, changed_at: new Date().toISOString() });
                    deleted.push({ id: row.id, code: row.classification_code });
                }
                return sendJson(res, 200, {
                    success: true, deletedCount: deleted.length, deleted, protected: protectedItems,
                    message: `Deleted ${deleted.length} unused classification(s)` + (protectedItems.length ? `. ${protectedItems.length} referenced record(s) protected — deactivate them instead to preserve history.` : ".")
                });
            }
            if (req.method === "GET" && urlPath === base) {
                const u = new URL(req.url, "http://localhost");
                const asOf = gstEngine.toIsoDate(u.searchParams.get("as_of_date")) || new Date().toISOString().slice(0, 10);
                const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
                const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 25));
                const allFlag = u.searchParams.get("all") === "true";
                const allItems = hydrate(asOf);
                const filtered = filterRows(allItems, {
                    status: u.searchParams.get("status") || "ALL",
                    supply_nature: u.searchParams.get("supply_nature") || "",
                    transaction_nature: u.searchParams.get("transaction_nature") || "",
                    nature_of_supply: u.searchParams.get("nature_of_supply") || "",
                    q: u.searchParams.get("q") || ""
                });
                const start = (page - 1) * limit;
                const pageItems = allFlag ? filtered : filtered.slice(start, start + limit);
                const kpis = {
                    total: allItems.length,
                    active: allItems.filter(x => x.is_active).length,
                    outward: allItems.filter(x => x.transaction_nature === "OUTWARD").length,
                    inward: allItems.filter(x => x.transaction_nature === "INWARD").length,
                    rcm: allItems.filter(x => x.rcm_applicable !== "NO" && x.transaction_nature !== "OUTWARD").length,
                    non_gst: allItems.filter(x => x.is_non_gst_supply || x.gst_treatment === "NON_GST").length
                };
                return sendJson(res, 200, {
                    success: true, companyId: cid, financialYear: fy,
                    classifications: pageItems,
                    pagination: { page: allFlag ? 1 : page, limit: allFlag ? filtered.length : limit, total: filtered.length, totalPages: allFlag ? 1 : Math.max(1, Math.ceil(filtered.length / limit)) },
                    kpis, states: gstEngine.INDIA_STATES, permissions: perms
                });
            }
            if (req.method === "POST" && urlPath === base) {
                const d = await readBody(req);
                const val = validateClassificationPayload(d, false);
                const code = "GSTC-" + String(st.nextClsId).padStart(4, "0");
                const now = new Date().toISOString();
                const cls = buildClsRecord(st.nextClsId++, code, val, now);
                st.classifications.push(cls);
                let rateRec = null;
                if (val.initialRate) {
                    rateRec = { id: st.nextRateId++, company_id: cid, gst_classification_id: cls.id, ...val.initialRate, remarks: val.initialRate.remarks || "Initial rate on creation", is_active: true, created_at: now };
                    st.rates.push(rateRec);
                }
                st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: String(cls.id), action: "CREATE", after_data: { ...cls, initialRate: rateRec }, changed_by_name: DEMO_USER.username, changed_at: now });
                return sendJson(res, 201, { success: true, classification: { ...cls, current_rate: rateRec, rates: rateRec ? [rateRec] : [] }, message: `Created ${code} · ${cls.classification_name}.` });
            }
            const m = urlPath.match(/^\/api\/finance\/gst-classifications\/(\d+)(?:\/(rates|status|effective-rate))?$/);
            if (m) {
                const clsId = Number(m[1]), sub = m[2] || "";
                const cls = st.classifications.find(x => x.id === clsId);
                if (!cls) return deny(res, 404, "GST CLASSIFICATION NOT FOUND");
                if (req.method === "GET" && sub === "effective-rate") {
                    const txDate = gstEngine.toIsoDate(new URL(req.url, "http://localhost").searchParams.get("date")) || new Date().toISOString().slice(0, 10);
                    const rate = gstEngine.resolveEffectiveRate(st.rates.filter(r => r.gst_classification_id === clsId), txDate);
                    return sendJson(res, 200, { success: true, asOfDate: txDate, rate });
                }
                if (req.method === "POST" && sub === "rates") {
                    const d = await readBody(req);
                    const rr = validateRatePayload(d);
                    const now = new Date().toISOString();
                    const rec = { id: st.nextRateId++, company_id: cid, gst_classification_id: clsId, ...rr, is_active: true, created_at: now };
                    st.rates.push(rec);
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "RATE", entity_id: String(rec.id), action: "RATE_ADD", after_data: rec, changed_by_name: DEMO_USER.username, changed_at: now });
                    return sendJson(res, 201, { success: true, rate: rec, message: `Added effective-date rate ${rr.gst_rate}% from ${rr.effective_from}.` });
                }
                if (req.method === "PATCH" && !sub) {
                    const d = await readBody(req);
                    const prev = { ...cls };
                    const val = validateClassificationPayload({ ...cls, ...d }, true);
                    Object.assign(cls, buildClsRecord(cls.id, cls.classification_code, val, cls.created_at), { updated_at: new Date().toISOString() });
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: String(clsId), action: "UPDATE", before_data: prev, after_data: { ...cls }, changed_by_name: DEMO_USER.username, changed_at: cls.updated_at });
                    return sendJson(res, 200, { success: true, classification: cls, message: `Updated ${cls.classification_code}.` });
                }
                if (req.method === "POST" && sub === "status") {
                    const d = await readBody(req);
                    cls.is_active = d.is_active === true || String(d.status || "").toUpperCase() === "ACTIVE";
                    cls.updated_at = new Date().toISOString();
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "CLASSIFICATION", entity_id: String(clsId), action: cls.is_active ? "ACTIVATE" : "DEACTIVATE", after_data: { is_active: cls.is_active }, changed_by_name: DEMO_USER.username, changed_at: cls.updated_at });
                    return sendJson(res, 200, { success: true, classification: cls });
                }
            }
            return deny(res, 404, "GST CLASSIFICATION ENDPOINT NOT FOUND");
        } catch (e) {
            return deny(res, e.statusCode || 400, e.message || "GST CLASSIFICATION ERROR");
        }
    }

    // =========================================================
    // FINANCE & TAX COMPLIANCE · PURCHASE & SALES GST VOUCHERS
    // =========================================================
    if (urlPath.startsWith("/api/finance/vouchers")) {
        const cid = Number(req.headers["x-company-id"] || session.companyId || 1);
        const fy = String(req.headers["x-financial-year"] || "2026-27").trim();
        const st = ensureDemoGst(cid);
        const glRows = ensureDemoCoa(cid);
        const base = "/api/finance/vouchers";

        const computeDemoVoucher = (payload) => {
            const voucherType = String(payload.voucher_type || "PURCHASE").toUpperCase();
            if (!["PURCHASE", "SALES"].includes(voucherType)) throw Object.assign(new Error("INVALID VOUCHER TYPE"), { statusCode: 400 });
            const txDate = gstEngine.toIsoDate(payload.voucher_date) || gstEngine.toIsoDate(payload.invoice_date) || new Date().toISOString().slice(0, 10);
            const invDate = gstEngine.toIsoDate(payload.invoice_date) || txDate;
            const partyLedger = glRows.find(a => a.id === payload.party_ledger_id && !a.is_group && a.status === "ACTIVE");
            if (!partyLedger) throw Object.assign(new Error("VALID ACTIVE PARTY LEDGER IS REQUIRED"), { statusCode: 400 });

            const comp = companies.find(c => c.company_id === cid) || {};
            const compGstin = gstEngine.validateGstin(comp.gstin || "");
            const compState = compGstin.stateCode || "19";
            const partyGstinInfo = gstEngine.validateGstin(payload.party_gstin || "");
            const supplierStateCode = voucherType === "SALES"
                ? (String(payload.supplier_state_code || "").trim() || compState)
                : (String(payload.supplier_state_code || "").trim() || partyGstinInfo.stateCode || compState);
            const placeOfSupplyStateCode = String(payload.place_of_supply_state_code || "").trim()
                || (voucherType === "SALES" ? (partyGstinInfo.stateCode || compState) : compState);
            if (!gstEngine.INDIA_STATES[placeOfSupplyStateCode]) throw Object.assign(new Error("SELECT A VALID PLACE OF SUPPLY STATE"), { statusCode: 400 });

            const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
            if (!rawLines.length) throw Object.assign(new Error("ADD AT LEAST ONE VOUCHER LINE"), { statusCode: 400 });

            const pickTax = (code, re) => glRows.find(x => x.gl_code === code && x.status === "ACTIVE" && !x.is_group) || glRows.find(x => !x.is_group && x.status === "ACTIVE" && re.test(x.account_name)) || null;
            const taxLedgers = {
                inputCgst: pickTax("1400-001", /input.*cgst/i),
                inputSgst: pickTax("1400-002", /input.*sgst/i),
                inputIgst: pickTax("1400-003", /input.*igst/i),
                inputCess: pickTax("1400-005", /input.*cess/i),
                outputCgst: pickTax("2300-001", /output.*cgst/i),
                outputSgst: pickTax("2300-002", /output.*sgst/i),
                outputIgst: pickTax("2300-003", /output.*igst/i),
                outputCess: pickTax("2300-007", /output.*cess/i)
            };

            const lineCalcs = [];
            let taxableTotal = 0, cgstTotal = 0, sgstTotal = 0, igstTotal = 0, cessTotal = 0, rcmTaxTotal = 0, invoiceTotal = 0;
            for (let i = 0; i < rawLines.length; i++) {
                const ln = rawLines[i];
                const ledger = glRows.find(a => a.id === ln.ledger_id && !a.is_group && a.status === "ACTIVE");
                if (!ledger) throw Object.assign(new Error(`Line ${i + 1}: Select an active posting ledger.`), { statusCode: 400 });
                const chosenClsId = Number(ln.gst_classification_id || ledger.default_gst_classification_id || 0);
                const cls = st.classifications.find(c => c.id === chosenClsId);
                if (!cls) throw Object.assign(new Error(`Line ${i + 1} (${ledger.gl_code}): Select a GST Classification.`), { statusCode: 400 });
                const rateRec = gstEngine.resolveEffectiveRate(st.rates.filter(r => r.gst_classification_id === cls.id), txDate);
                const calc = gstEngine.calculateVoucherLine({
                    voucherType, transactionDate: txDate, taxableValue: ln.taxable_value,
                    classification: cls, rateRecord: rateRec, supplierStateCode, placeOfSupplyStateCode,
                    partyGstinInfo, ledgerDefaultItc: ledger.default_itc_treatment,
                    lineOverrideItc: ln.itc_eligibility_override || "", lineOverrideRcm: ln.rcm_override || "",
                    requestedClaimPct: ln.itc_claim_pct,
                    txReconFlag: ln.tx_recon_flag || "",
                    valuationRuleOverride: ln.valuation_rule_code || ""
                });
                if (calc.taxable_value <= 0) throw Object.assign(new Error(`Line ${i + 1}: Taxable value must be greater than 0.`), { statusCode: 400 });
                lineCalcs.push({
                    line_no: i + 1, ledger_id: ledger.id, ledger_code: ledger.gl_code, ledger_name: ledger.account_name,
                    gst_classification_id: cls.id, classification_code: cls.classification_code, classification_name: cls.classification_name,
                    override_applied: Boolean(ledger.default_gst_classification_id && Number(ledger.default_gst_classification_id) !== cls.id),
                    ...calc
                });
                taxableTotal = gstEngine.round2(taxableTotal + calc.taxable_value);
                cgstTotal = gstEngine.round2(cgstTotal + calc.cgst_amount);
                sgstTotal = gstEngine.round2(sgstTotal + calc.sgst_amount);
                igstTotal = gstEngine.round2(igstTotal + calc.igst_amount);
                cessTotal = gstEngine.round2(cessTotal + calc.cess_amount);
                if (calc.rcm_status === "YES") rcmTaxTotal = gstEngine.round2(rcmTaxTotal + calc.total_tax);
                invoiceTotal = gstEngine.round2(invoiceTotal + calc.party_line_amount);
            }

            const supplyScope = gstEngine.determineSupplyScope({ supplierStateCode, placeOfSupplyStateCode, gstTreatment: lineCalcs[0]?.gst_treatment });
            const postingRes = gstEngine.buildVoucherPostings({ voucherType, partyLedger, lineCalculations: lineCalcs, taxLedgers });
            const glById = new Map(glRows.map(g => [g.id, g]));
            const postings = postingRes.postings.map(p => ({ ...p, gl_code: glById.get(p.ledger_id)?.gl_code || "", account_name: glById.get(p.ledger_id)?.account_name || "" }));
            return {
                voucher_type: voucherType, voucher_date: txDate, invoice_date: invDate,
                party_ledger_id: partyLedger.id, party_ledger_code: partyLedger.gl_code, party_ledger_name: partyLedger.account_name,
                party_gstin: partyGstinInfo.gstin, party_gstin_validation: partyGstinInfo,
                supplier_state_code: supplierStateCode, supplier_state_name: gstEngine.INDIA_STATES[supplierStateCode] || "",
                place_of_supply_state_code: placeOfSupplyStateCode,
                place_of_supply_label: `${placeOfSupplyStateCode} - ${gstEngine.INDIA_STATES[placeOfSupplyStateCode] || ""}`,
                supply_scope: supplyScope, taxable_total: taxableTotal, cgst_total: cgstTotal, sgst_total: sgstTotal,
                igst_total: igstTotal, cess_total: cessTotal, rcm_tax_total: rcmTaxTotal, invoice_total: invoiceTotal,
                lines: lineCalcs, postings, total_debit: postingRes.totalDr, total_credit: postingRes.totalCr
            };
        };

        try {
            if (req.method === "GET" && urlPath === base + "/gst-register") {
                const u = new URL(req.url, "http://localhost");
                const vType = String(u.searchParams.get("voucher_type") || "").toUpperCase();
                const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
                const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 50));
                const list = st.gstTx.filter(t => !vType || t.voucher_type === vType)
                    .sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)) || b.id - a.id);
                const start = (page - 1) * limit;
                return sendJson(res, 200, { success: true, transactions: list.slice(start, start + limit), pagination: { page, limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) } });
            }
            if (req.method === "POST" && urlPath === base + "/calculate") {
                const d = await readBody(req);
                return sendJson(res, 200, { success: true, calculation: computeDemoVoucher(d) });
            }
            if (req.method === "GET" && urlPath === base) {
                const u = new URL(req.url, "http://localhost");
                const vType = String(u.searchParams.get("voucher_type") || "").toUpperCase();
                const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
                const limit = Math.min(200, Math.max(1, Number(u.searchParams.get("limit")) || 25));
                const list = st.vouchers.filter(v => !vType || v.voucher_type === vType)
                    .sort((a, b) => String(b.voucher_date).localeCompare(String(a.voucher_date)) || b.id - a.id);
                const start = (page - 1) * limit;
                return sendJson(res, 200, { success: true, companyId: cid, financialYear: fy, vouchers: list.slice(start, start + limit), pagination: { page, limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) } });
            }
            if (req.method === "POST" && urlPath === base) {
                const d = await readBody(req);
                const invoiceNumber = String(d.invoice_number || "").trim();
                if (!invoiceNumber) return deny(res, 400, "INVOICE NUMBER IS REQUIRED");
                const calc = computeDemoVoucher(d);
                const prefix = `${calc.voucher_type === "PURCHASE" ? "PUR" : "SAL"}-${fy}-`;
                const seq = st.vouchers.filter(v => v.voucher_no.startsWith(prefix)).length + 1;
                const vNo = prefix + String(seq).padStart(4, "0");
                const now = new Date().toISOString();
                const vRec = {
                    id: st.nextVchId++, company_id: cid, financial_year: fy, voucher_type: calc.voucher_type, voucher_no: vNo,
                    voucher_date: calc.voucher_date, invoice_number: invoiceNumber, invoice_date: calc.invoice_date,
                    party_ledger_id: calc.party_ledger_id, party_ledger_code: calc.party_ledger_code,
                    party_ledger_name: calc.party_ledger_name, party_name: String(d.party_name || calc.party_ledger_name).trim(),
                    party_gstin: calc.party_gstin, supplier_state_code: calc.supplier_state_code,
                    place_of_supply_state_code: calc.place_of_supply_state_code, supply_scope: calc.supply_scope,
                    taxable_total: calc.taxable_total, cgst_total: calc.cgst_total, sgst_total: calc.sgst_total,
                    igst_total: calc.igst_total, cess_total: calc.cess_total, rcm_tax_total: calc.rcm_tax_total,
                    invoice_total: calc.invoice_total, narration: String(d.narration || "").trim(), status: "POSTED", created_at: now
                };
                st.vouchers.push(vRec);
                calc.postings.forEach(p => st.postings.push({ id: st.nextPostId++, company_id: cid, voucher_id: vRec.id, ...p }));
                calc.lines.forEach(ln => st.gstTx.push({
                    id: st.nextTxId++, company_id: cid, financial_year: fy, voucher_id: vRec.id, voucher_no: vNo,
                    voucher_type: calc.voucher_type, ledger_id: ln.ledger_id, gl_code: ln.ledger_code, ledger_name: ln.ledger_name,
                    gst_classification_id: ln.gst_classification_id, classification_code: ln.classification_code, classification_name: ln.classification_name,
                    gst_rate_id: ln.gst_rate_id, counterparty_gstin: calc.party_gstin, gstin_validation_status: calc.party_gstin_validation.status,
                    hsn_sac_code: ln.hsn_sac_code, supply_nature: ln.supply_nature, is_non_gst_supply: Boolean(ln.is_non_gst_supply),
                    schedule_classification: ln.schedule_classification || "NONE",
                    valuation_rule_code: ln.valuation_rule_code || "SEC_15_1_TX_VALUE",
                    nature_of_supply: ln.nature_of_supply,
                    gstr3b_category: ln.gstr3b_category, gst_treatment: ln.gst_treatment,
                    taxable_value: ln.taxable_value, gst_rate: ln.gst_rate, cgst_rate: ln.cgst_rate, sgst_rate: ln.sgst_rate,
                    igst_rate: ln.igst_rate, cess_rate: ln.cess_rate, cgst_amount: ln.cgst_amount, sgst_amount: ln.sgst_amount,
                    igst_amount: ln.igst_amount, cess_amount: ln.cess_amount, rcm_status: ln.rcm_status,
                    itc_available_classification: ln.itc_available_classification,
                    itc_reversal_classification: ln.itc_reversal_classification,
                    itc_eligibility: ln.itc_eligibility,
                    itc_reclaimed_4d1: ln.itc_reclaimed_4d1 || 0,
                    itc_ineligible_16_4_pos_4d2: ln.itc_ineligible_16_4_pos_4d2 || 0,
                    section_17_5_flag: ln.section_17_5_flag, itc_decision_reason: ln.itc_decision_reason, itc_claimed_amount: ln.itc_claimed_amount,
                    place_of_supply: calc.place_of_supply_label, supply_scope: calc.supply_scope, invoice_number: invoiceNumber,
                    invoice_date: calc.invoice_date, transaction_date: calc.voucher_date,
                    gstr2b_match_status: "PENDING", reconciliation_status: "PENDING", override_applied: ln.override_applied
                }));
                st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "VOUCHER", entity_id: String(vRec.id), action: "CREATE", after_data: { voucher_no: vNo, voucher_type: calc.voucher_type, invoice_total: calc.invoice_total }, changed_by_name: DEMO_USER.username, changed_at: now });
                return sendJson(res, 201, { success: true, voucher: vRec, calculation: calc, message: `Posted ${vNo} (Dr ${calc.total_debit.toFixed(2)} = Cr ${calc.total_credit.toFixed(2)}).` });
            }
            const vm = urlPath.match(/^\/api\/finance\/vouchers\/(\d+)(?:\/(cancel))?$/);
            if (vm) {
                const vid = Number(vm[1]);
                const v = st.vouchers.find(x => x.id === vid);
                if (!v) return deny(res, 404, "VOUCHER NOT FOUND");
                if (req.method === "GET" && !vm[2]) {
                    return sendJson(res, 200, {
                        success: true, voucher: v,
                        postings: st.postings.filter(p => p.voucher_id === vid),
                        gstTransactions: st.gstTx.filter(t => t.voucher_id === vid)
                    });
                }
                if (req.method === "POST" && vm[2] === "cancel") {
                    v.status = "CANCELLED";
                    st.audit.push({ id: st.nextAuditId++, company_id: cid, entity_type: "VOUCHER", entity_id: String(vid), action: "CANCEL", after_data: { voucher_no: v.voucher_no, status: "CANCELLED" }, changed_by_name: DEMO_USER.username, changed_at: new Date().toISOString() });
                    return sendJson(res, 200, { success: true, voucher: v, message: `Cancelled ${v.voucher_no}.` });
                }
            }
            return deny(res, 404, "VOUCHER ENDPOINT NOT FOUND");
        } catch (e) {
            return deny(res, e.statusCode || 400, e.message || "VOUCHER ERROR");
        }
    }

    // =========================================================
    // FINANCE · COMPLIANCE & TAXES (TAX-01 TDS / TCS MASTER)
    // Starts intentionally empty — zero fabricated rows.
    // =========================================================
    if (urlPath.startsWith("/api/finance/tax-master")) {
        const base = "/api/finance/tax-master";
        const seedPaths = [
            path.join(__dirname, "New Text Document.txt"),
            path.join(__dirname, "public", "assets", "aistudio", "New Text Document.txt")
        ];
        if (!globalThis.__demoTaxStore) {
            globalThis.__demoTaxStore = { sections: [], rules: [], nextSecId: 1, nextRuleId: 1 };
        }
        const store = globalThis.__demoTaxStore;
        const validResidents = ["RESIDENT", "NON_RESIDENT", "BOTH"];
        const validPeriods = ["PER_TX", "PER_MONTH", "ANNUAL", "EXCESS_OVER", "NONE"];
        const numOrNull = (v) => {
            if (v === undefined || v === null || String(v).trim() === "") return null;
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
        };
        const upsertSections = (sections, warnings = []) => {
            if (!Array.isArray(sections) || !sections.length) {
                return { ok: false, warnings, seededCounts: { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0, total: 0 }, byReturnForm: {}, rulesUpserted: 0, flaggedForReview: [] };
            }
            const counts = { "Domestic TDS": 0, "Foreign TDS": 0, TCS: 0, total: 0 };
            const byReturnForm = {};
            let rulesUpserted = 0;
            const flaggedForReview = [];
            const now = new Date().toISOString();
            for (const s of sections) {
                let sec = store.sections.find(x =>
                    x.category === s.category &&
                    x.code === s.code &&
                    x.old_section === s.old_section &&
                    x.new_section_2025 === s.new_section_2025
                );
                if (sec) {
                    sec.nature_of_payment = s.nature_of_payment;
                    sec.default_return_form = s.default_return_form;
                    sec.responsible_deductor = s.responsible_deductor;
                    sec.deduction_trigger = s.deduction_trigger;
                    sec.is_active = s.is_active !== false;
                    sec.remarks = s.remarks;
                    sec.updated_at = now;
                } else {
                    sec = {
                        id: store.nextSecId++,
                        category: s.category,
                        code: s.code,
                        old_section: s.old_section,
                        new_section_2025: s.new_section_2025,
                        nature_of_payment: s.nature_of_payment,
                        default_return_form: s.default_return_form,
                        responsible_deductor: s.responsible_deductor,
                        deduction_trigger: s.deduction_trigger,
                        is_active: s.is_active !== false,
                        remarks: s.remarks,
                        created_at: now,
                        updated_at: now
                    };
                    store.sections.push(sec);
                }
                const r = s.rule;
                let rule = store.rules.find(x =>
                    x.tax_section_id === sec.id &&
                    x.is_seed === true &&
                    x.effective_from === r.effective_from &&
                    x.resident_status === r.resident_status
                );
                if (rule) {
                    Object.assign(rule, {
                        rate_raw: r.rate_raw,
                        rate_individual_huf: r.rate_individual_huf,
                        rate_others: r.rate_others,
                        threshold_raw: r.threshold_raw,
                        threshold_single: r.threshold_single,
                        threshold_annual: r.threshold_annual,
                        threshold_period: r.threshold_period,
                        no_pan_rate_fallback: r.no_pan_rate_fallback,
                        effective_to: r.effective_to || null,
                        needs_manual_review: r.needs_manual_review,
                        parse_note: r.parse_note,
                        updated_at: now
                    });
                } else {
                    rule = {
                        id: store.nextRuleId++,
                        tax_section_id: sec.id,
                        resident_status: r.resident_status,
                        rate_raw: r.rate_raw,
                        rate_individual_huf: r.rate_individual_huf,
                        rate_others: r.rate_others,
                        threshold_raw: r.threshold_raw,
                        threshold_single: r.threshold_single,
                        threshold_annual: r.threshold_annual,
                        threshold_period: r.threshold_period,
                        no_pan_rate_fallback: r.no_pan_rate_fallback,
                        effective_from: r.effective_from,
                        effective_to: r.effective_to || null,
                        needs_manual_review: Boolean(r.needs_manual_review),
                        parse_note: r.parse_note || "",
                        is_seed: true,
                        created_by: null,
                        created_at: now,
                        updated_at: now
                    };
                    store.rules.push(rule);
                }
                counts[s.category] = (counts[s.category] || 0) + 1;
                counts.total++;
                const rf = s.default_return_form || "—";
                byReturnForm[rf] = (byReturnForm[rf] || 0) + 1;
                rulesUpserted++;
                if (r.needs_manual_review) {
                    flaggedForReview.push({
                        category: s.category,
                        code: s.code,
                        old_section: s.old_section,
                        new_section_2025: s.new_section_2025,
                        rate_raw: r.rate_raw,
                        threshold_raw: r.threshold_raw,
                        parse_note: r.parse_note
                    });
                }
            }
            return { ok: true, warnings, seededCounts: counts, byReturnForm, rulesUpserted, flaggedForReview };
        };
        const upsertFromCsv = (csvText, effFrom = "2025-04-01") => {
            const parsed = parseTaxCsv(csvText, effFrom);
            return upsertSections(parsed.sections, parsed.warnings);
        };

        if (req.method === "GET" && urlPath === base) {
            const u = new URL(req.url, "http://localhost");
            const category = u.searchParams.get("category") || "";
            const trigger = u.searchParams.get("trigger") || "";
            const returnForm = (u.searchParams.get("return_form") || "").trim().toUpperCase();
            const review = u.searchParams.get("review") || "";
            const active = u.searchParams.get("active") || "ALL";
            const q = (u.searchParams.get("q") || "").trim().toLowerCase();
            const txDate = u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10);
            const allItems = store.sections
                .slice()
                .sort((a, b) => a.category.localeCompare(b.category) || a.code.localeCompare(b.code) || a.id - b.id)
                .map(sec => {
                    const rules = store.rules.filter(r => r.tax_section_id === sec.id);
                    const activeRule = resolveActiveRate(rules, txDate, "BOTH", "OTHERS");
                    return { ...sec, rule_count: rules.length, active_rule: activeRule, needs_manual_review: Boolean(activeRule?.needs_manual_review) };
                });
            const counts = {
                total: allItems.length,
                "Domestic TDS": allItems.filter(x => x.category === "Domestic TDS").length,
                "Foreign TDS": allItems.filter(x => x.category === "Foreign TDS").length,
                TCS: allItems.filter(x => x.category === "TCS").length,
                needsReview: allItems.filter(x => x.needs_manual_review).length
            };
            const filtered = allItems.filter(x =>
                (!category || x.category === category) &&
                (!trigger || x.deduction_trigger === trigger) &&
                (!returnForm || String(x.default_return_form || "").toUpperCase() === returnForm) &&
                (review !== "true" || x.needs_manual_review) &&
                (active === "ALL" || String(x.is_active) === (active === "true" ? "true" : "false")) &&
                (!q || `${x.code} ${x.old_section} ${x.new_section_2025} ${x.nature_of_payment} ${x.default_return_form} ${x.responsible_deductor}`.toLowerCase().includes(q))
            );
            return sendJson(res, 200, {
                success: true,
                sections: filtered,
                counts,
                seedFilePresent: seedPaths.some(p => fs.existsSync(p)),
                permissions: { canManage: true }
            });
        }

        if (req.method === "GET" && urlPath === base + "/template.xlsx") {
            const u = new URL(req.url, "http://localhost");
            const includeExisting = u.searchParams.get("include_existing") === "true";
            const txDate = u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10);
            const existingRows = includeExisting
                ? store.sections
                    .slice()
                    .sort((a, b) => a.category.localeCompare(b.category) || a.code.localeCompare(b.code) || a.id - b.id)
                    .map(sec => ({
                        ...sec,
                        active_rule: resolveActiveRate(store.rules.filter(r => r.tax_section_id === sec.id), txDate, "BOTH", "OTHERS")
                    }))
                : [];
            const buffer = await buildTaxTemplateWorkbook(existingRows);
            const filename = includeExisting
                ? "RAJA-ERP-TDS-TCS-Master-Export.xlsx"
                : "RAJA-ERP-TDS-TCS-Standard-Template.xlsx";
            res.writeHead(200, {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="${filename}"`,
                "Cache-Control": "no-store",
                "Content-Length": buffer.length
            });
            res.end(buffer);
            return true;
        }

        if (req.method === "POST" && urlPath === base + "/import-xlsx") {
            const d = await readBody(req, 7 * 1024 * 1024);
            const rawB64 = String(d.fileBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
            if (!rawB64) return deny(res, 400, "EXCEL (.XLSX) FILE IS REQUIRED");
            const buf = Buffer.from(rawB64, "base64");
            if (!buf.length || buf.length > 5 * 1024 * 1024) return deny(res, 413, "EXCEL FILE SIZE MUST BE UNDER 5 MB");
            if (buf[0] !== 0x50 || buf[1] !== 0x4B) return deny(res, 400, "ONLY STANDARD .XLSX WORKBOOKS ARE SUPPORTED");
            const mode = String(d.mode || "preview").toLowerCase() === "commit" ? "commit" : "preview";
            const effFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(d.effective_from || "")) ? String(d.effective_from) : "2025-04-01";
            const parsed = await parseTaxWorkbook(buf, effFrom);
            if (!parsed.rows.length && parsed.warnings.length) {
                return sendJson(res, 400, { success: false, mode, message: parsed.warnings.join(" "), ...parsed });
            }
            if (mode === "preview") {
                return sendJson(res, 200, {
                    success: true,
                    mode: "preview",
                    sheetName: parsed.sheetName,
                    summary: parsed.summary,
                    warnings: parsed.warnings,
                    previewRows: parsed.rows.slice(0, 200).map(r => ({
                        excelRow: r.excelRow,
                        status: r.status,
                        issues: r.issues,
                        code: r.section.code,
                        category: r.section.category,
                        old_section: r.section.old_section,
                        new_section_2025: r.section.new_section_2025,
                        nature_of_payment: r.section.nature_of_payment,
                        default_return_form: r.section.default_return_form,
                        deduction_trigger: r.section.deduction_trigger,
                        rate_individual_huf: r.section.rule.rate_individual_huf,
                        rate_others: r.section.rule.rate_others,
                        no_pan_rate_fallback: r.section.rule.no_pan_rate_fallback,
                        threshold_period: r.section.rule.threshold_period,
                        threshold_single: r.section.rule.threshold_single,
                        threshold_annual: r.section.rule.threshold_annual,
                        effective_from: r.section.rule.effective_from,
                        parse_note: r.section.rule.parse_note
                    }))
                });
            }
            const importable = parsed.rows.filter(r => r.status !== "ERROR").map(r => r.section);
            if (!importable.length) {
                return sendJson(res, 400, { success: false, mode: "commit", message: "No valid rows to import. Please fix the highlighted errors.", summary: parsed.summary });
            }
            const result = upsertSections(importable, parsed.warnings);
            return sendJson(res, 200, {
                success: result.ok,
                mode: "commit",
                sheetName: parsed.sheetName,
                skippedErrorRows: parsed.summary.error,
                summary: parsed.summary,
                ...result
            });
        }

        if (req.method === "GET" && urlPath === base + "/lookup") {
            const u = new URL(req.url, "http://localhost");
            const code = String(u.searchParams.get("code") || "").trim();
            const txDate = String(u.searchParams.get("transaction_date") || new Date().toISOString().slice(0, 10)).trim();
            const deducteeType = String(u.searchParams.get("deductee_type") || "OTHERS").trim().toUpperCase();
            const residentStatus = String(u.searchParams.get("resident_status") || "BOTH").trim().toUpperCase();
            if (!code) return deny(res, 400, "TAX CODE IS REQUIRED");
            const sec = store.sections.find(x => x.code === code && x.is_active);
            if (!sec) return deny(res, 404, "TAX SECTION CODE NOT FOUND");
            const rules = store.rules.filter(r => r.tax_section_id === sec.id);
            const activeRule = resolveActiveRate(rules, txDate, residentStatus, deducteeType);
            return sendJson(res, 200, { success: true, section: sec, activeRule, query: { code, transaction_date: txDate, deductee_type: deducteeType, resident_status: residentStatus } });
        }

        if (req.method === "POST" && urlPath === base + "/seed") {
            const found = seedPaths.find(p => fs.existsSync(p));
            if (!found) {
                return sendJson(res, 404, { success: false, message: "New Text Document.txt not found in workspace. Use Import CSV to upload or paste its contents." });
            }
            const csvText = fs.readFileSync(found, "utf8");
            const result = upsertFromCsv(csvText);
            return sendJson(res, 200, { success: result.ok, fileFound: true, filePath: path.basename(found), ...result });
        }

        if (req.method === "POST" && urlPath === base + "/import-csv") {
            const d = await readBody(req, 3 * 1024 * 1024);
            const csvText = String(d.csvText || "");
            if (!csvText.trim()) return deny(res, 400, "CSV CONTENT IS REQUIRED");
            if (csvText.length > 2 * 1024 * 1024) return deny(res, 413, "CSV CONTENT TOO LARGE (MAX 2MB)");
            const effFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(d.effective_from || "")) ? String(d.effective_from) : "2025-04-01";
            const result = upsertFromCsv(csvText, effFrom);
            if (!result.ok) return sendJson(res, 400, { success: false, message: result.warnings.join(" ") || "No valid tax section rows found.", ...result });
            return sendJson(res, 200, { success: true, ...result });
        }

        if (req.method === "POST" && urlPath === base + "/bulk-delete") {
            const d = await readBody(req);
            const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
            if (!ids.length) return deny(res, 400, "NO TAX SECTION IDS PROVIDED");
            const idSet = new Set(ids);
            const before = store.sections.length;
            store.sections = store.sections.filter(s => !idSet.has(s.id));
            store.rules = store.rules.filter(r => !idSet.has(r.tax_section_id));
            const deletedCount = before - store.sections.length;
            return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deleted ${deletedCount} tax section(s).` });
        }

        const detailMatch = urlPath.match(/^\/api\/finance\/tax-master\/(\d+)(?:\/(rules|status))?$/);
        if (detailMatch && req.method === "GET" && !detailMatch[2]) {
            const id = Number(detailMatch[1]);
            const sec = store.sections.find(x => x.id === id);
            if (!sec) return deny(res, 404, "TAX SECTION NOT FOUND");
            const rules = store.rules
                .filter(r => r.tax_section_id === id)
                .sort((a, b) => (a.is_seed ? 1 : 0) - (b.is_seed ? 1 : 0) || b.effective_from.localeCompare(a.effective_from) || b.id - a.id);
            return sendJson(res, 200, { success: true, section: sec, rules });
        }

        if (detailMatch && req.method === "POST" && detailMatch[2] === "rules") {
            const id = Number(detailMatch[1]);
            const sec = store.sections.find(x => x.id === id);
            if (!sec) return deny(res, 404, "TAX SECTION NOT FOUND");
            const d = await readBody(req);
            const resident = validResidents.includes(String(d.resident_status || "").toUpperCase()) ? String(d.resident_status).toUpperCase() : "BOTH";
            const period = validPeriods.includes(String(d.threshold_period || "").toUpperCase()) ? String(d.threshold_period).toUpperCase() : "NONE";
            const effFrom = String(d.effective_from || "").trim();
            const effTo = String(d.effective_to || "").trim() || null;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(effFrom)) return deny(res, 400, "EFFECTIVE FROM DATE (YYYY-MM-DD) IS REQUIRED");
            if (effTo && (!/^\d{4}-\d{2}-\d{2}$/.test(effTo) || effTo < effFrom)) return deny(res, 400, "EFFECTIVE TO DATE MUST BE ON OR AFTER EFFECTIVE FROM DATE");
            const noPan = numOrNull(d.no_pan_rate_fallback);
            const now = new Date().toISOString();
            const rule = {
                id: store.nextRuleId++,
                tax_section_id: id,
                resident_status: resident,
                rate_raw: String(d.rate_raw || "").trim(),
                rate_individual_huf: numOrNull(d.rate_individual_huf),
                rate_others: numOrNull(d.rate_others),
                threshold_raw: String(d.threshold_raw || "").trim(),
                threshold_single: numOrNull(d.threshold_single),
                threshold_annual: numOrNull(d.threshold_annual),
                threshold_period: period,
                no_pan_rate_fallback: noPan === null ? 20 : noPan,
                effective_from: effFrom,
                effective_to: effTo,
                needs_manual_review: false,
                parse_note: String(d.parse_note || "User-added date-effective override").trim(),
                is_seed: false,
                created_by: 1,
                created_at: now,
                updated_at: now
            };
            store.rules.push(rule);
            return sendJson(res, 201, { success: true, rule });
        }

        if (detailMatch && req.method === "PATCH" && detailMatch[2] === "status") {
            const id = Number(detailMatch[1]);
            const sec = store.sections.find(x => x.id === id);
            if (!sec) return deny(res, 404, "TAX SECTION NOT FOUND");
            const d = await readBody(req);
            sec.is_active = Boolean(d.is_active);
            sec.updated_at = new Date().toISOString();
            return sendJson(res, 200, { success: true, section: { id: sec.id, code: sec.code, is_active: sec.is_active } });
        }

        return deny(res, 404, "TAX MASTER ENDPOINT NOT FOUND");
    }

    // =========================================================
    // MASTER · VEHICLE MASTER (VHC-01..04) — COA-LINKED DEMO
    // =========================================================
    if (urlPath === "/api/vhc-basic" || urlPath.startsWith("/api/vhc-basic/")) {
        const cid = Number(req.headers["x-company-id"] || session.companyId || 1);
        const coa = ensureDemoCoa(cid);
        const vStore = ensureDemoVehicles(cid, coa);
        const buildGlList = () => coa.filter(a => a.status === "ACTIVE" && !a.is_group).sort((a, b) => a.gl_code.localeCompare(b.gl_code));
        const glLabel = a => `${a.gl_code} · ${a.account_name}`;
        const buildOptions = () => {
            const liveGl = buildGlList();
            const mapType = t => liveGl.filter(a => a.account_type === t).map((a, idx) => ({
                option_id: `${t}_${idx}`, option_type: `${t}_GL`, option_value: glLabel(a),
                parent_value: a.parent_group || null, gl_id: a.id, gl_code: a.gl_code,
                account_name: a.account_name, sub_ledger_type: a.sub_ledger_type, from_coa: true
            }));
            return {
                ...vStore.options,
                ASSET_GL: mapType("ASSET"),
                EXPENSE_GL: mapType("EXPENSE"),
                LIABILITY_GL: mapType("LIABILITY"),
                INCOME_GL: mapType("INCOME")
            };
        };
        const enrichVeh = v => {
            const b = vStore.bodies.get(v.vehicle_id) || null;
            const c = vStore.compliance.get(v.vehicle_id) || null;
            return {
                ...v,
                body_type: b?.body_type || null,
                goods_classification: b?.goods_classification || "GENERAL",
                goods_tier: b?.goods_classification || "GENERAL",
                special_handling_types: b?.special_handling_types || [],
                hazmat_types: b?.hazmat_types || [],
                reg_no: c?.reg_no || null,
                is_registered: c?.is_registered ?? null,
                has_hypothecation: c?.has_hypothecation ?? null
            };
        };

        if (req.method === "GET" && urlPath === "/api/vhc-basic/init") {
            return sendJson(res, 200, {
                success: true,
                vehicles: vStore.vehicles.filter(v => v.is_active !== false).map(enrichVeh),
                options: buildOptions(),
                glAccounts: buildGlList(),
                meta: {
                    goodsClasses: GOODS_CLASSES,
                    specialHandlingTypes: SPECIAL_HANDLING_TYPES,
                    specialHandlingRules: SPECIAL_HANDLING_RULES,
                    hazmatTypes: HAZMAT_TYPES,
                    hazmatRules: HAZMAT_RULES,
                    complianceItems: vStore.catalog
                }
            });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/gl-accounts") {
            return sendJson(res, 200, { success: true, glAccounts: buildGlList() });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/suppliers") {
            return sendJson(res, 200, {
                success: true,
                suppliers: [
                    { party_id: 1, party_code: "SUP-0001", legal_name: "TATA MOTORS COMMERCIAL DEALERS", trade_name: "TATA MOTORS", roles: ["SUPPLIER"] },
                    { party_id: 2, party_code: "SUP-0002", legal_name: "ASHOK LEYLAND FLEET SOLUTIONS", trade_name: "ASHOK LEYLAND", roles: ["SUPPLIER"] },
                    { party_id: 3, party_code: "SUP-0003", legal_name: "BHARAT BODY BUILDERS PVT LTD", trade_name: "BHARAT BODY", roles: ["SUPPLIER"] }
                ]
            });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/master-register") {
            const records = vStore.vehicles.filter(v => v.is_active !== false).map(v => {
                const b = vStore.bodies.get(v.vehicle_id) || {};
                const c = vStore.compliance.get(v.vehicle_id) || {};
                const m = vStore.maintenance.get(v.vehicle_id) || {};
                const a = vStore.accounting.get(v.vehicle_id) || {};
                const bodyCost = Array.isArray(a.body_assets) ? a.body_assets.filter(x => x && x.is_active !== false).reduce((s, x) => s + Number(x.base_cost || 0) + Number(x.gst_cap || 0) + Number(x.other_cost || 0), 0) : 0;
                const totalCap = (Number(a.asset_cost || 0) + Number(a.chassis_gst_cap || 0) + Number(a.other_cap_cost || 0) + bodyCost) || null;
                const done = [true, Boolean(b.body_type || b.goods_classification), Boolean(c.vehicle_id), Boolean(m.notes || m.maint_expense_gl_code), Boolean(a.vehicle_id)].filter(Boolean).length;
                return {
                    ...enrichVeh(v), ...b, ...c,
                    maintenance_notes: m.notes || null, maint_expense_gl_code: m.maint_expense_gl_code || null,
                    asset_cost: a.asset_cost ?? null, body_cost: bodyCost || null, total_cap_cost: totalCap,
                    asset_gl_code: a.asset_gl_code || null, dealer_name: a.dealer_name || null, invoice_no: a.invoice_no || null,
                    companies_act_dep_rate: a.companies_act_dep_rate ?? null, it_dep_rate: a.it_dep_rate ?? null,
                    has_basic: true, has_body: Boolean(b.body_type || b.goods_classification), has_compliance: Boolean(c.vehicle_id),
                    has_maintenance: Boolean(m.notes || m.maint_expense_gl_code), has_accounting: Boolean(a.vehicle_id),
                    completion_pct: Math.round((done / 5) * 100), attachment_count: 0
                };
            });
            return sendJson(res, 200, { success: true, records });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/accounting-register") {
            const records = Array.from(vStore.accounting.values()).map(a => {
                const v = vStore.vehicles.find(x => x.vehicle_id === a.vehicle_id) || {};
                const bodyCost = Array.isArray(a.body_assets) ? a.body_assets.filter(x => x && x.is_active !== false).reduce((s, x) => s + Number(x.base_cost || 0) + Number(x.gst_cap || 0) + Number(x.other_cost || 0), 0) : 0;
                return { ...a, vehicle_code: v.vehicle_code, body_cost: bodyCost };
            });
            return sendJson(res, 200, { success: true, records });
        }
        if (req.method === "POST" && urlPath === "/api/vhc-basic/options") {
            const d = await readBody(req);
            const t = String(d.option_type || "").toUpperCase();
            const val = String(d.option_value || "").trim();
            if (!val) return deny(res, 400, "VALUE REQUIRED");
            if (["ASSET_GL", "EXPENSE_GL", "LIABILITY_GL", "INCOME_GL"].includes(t)) {
                return deny(res, 400, "GL ACCOUNTS ARE MANAGED IN FINANCE · CHART OF ACCOUNTS (GL-01)");
            }
            if (!vStore.options[t]) vStore.options[t] = [];
            if (!vStore.options[t].some(x => x.option_value.toLowerCase() === val.toLowerCase())) {
                vStore.options[t].push({ option_id: Date.now(), option_type: t, option_value: val, parent_value: d.parent_value || null });
            }
            return sendJson(res, 200, { success: true, options: buildOptions() });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/compliance-catalog") {
            return sendJson(res, 200, { success: true, items: vStore.catalog });
        }
        if (req.method === "POST" && urlPath === "/api/vhc-basic/compliance-catalog") {
            const d = await readBody(req);
            const label = String(d.item_label || "").trim();
            if (!label) return deny(res, 400, "Compliance Item Name is required.");
            const num = vStore.catalog.length + 1;
            const item = {
                catalog_id: num, comp_code: "CMP-" + String(num).padStart(4, "0"),
                item_key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40) || `custom_${num}`,
                item_label: label, tier: String(d.tier || "GENERAL").toUpperCase(),
                has_type: false, law_ref: d.law_ref || null, law_note: null,
                expense_gl_code: d.expense_gl_code || null, cost_center: d.cost_center || null, is_system: false
            };
            vStore.catalog.push(item);
            return sendJson(res, 201, { success: true, item, items: vStore.catalog, options: buildOptions(), message: `Added ${item.comp_code} · ${label}.` });
        }
        if (req.method === "POST" && urlPath === "/api/vhc-basic/vehicles") {
            const d = await readBody(req);
            const eng = String(d.engine_no || "").trim().toUpperCase();
            const chs = String(d.chassis_no || "").trim().toUpperCase();
            if (!eng || !chs) return deny(res, 400, "Engine No. and Chassis No. are required.");
            const id = vStore.nextId++;
            const v = {
                ...d, vehicle_id: id, vehicle_code: "VHC-" + String(id).padStart(4, "0"),
                is_owned: Boolean(d.is_owned), engine_no: eng, chassis_no: chs, is_active: true,
                hire_expense_gl_code: !d.is_owned ? (d.hire_expense_gl_code || null) : null,
                vendor_payable_gl_code: !d.is_owned ? (d.vendor_payable_gl_code || null) : null,
                created_at: new Date().toISOString(), updated_at: new Date().toISOString()
            };
            vStore.vehicles.unshift(v);
            return sendJson(res, 201, { success: true, vehicle: enrichVeh(v), options: buildOptions(), message: `Vehicle ${v.vehicle_code} saved.` });
        }
        if (req.method === "POST" && urlPath === "/api/vhc-basic/bulk-delete") {
            const d = await readBody(req);
            const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
            if (!ids.length) return deny(res, 400, "NO VEHICLE IDS PROVIDED");
            let deletedCount = 0;
            for (const id of ids) {
                const v = vStore.vehicles.find(x => x.vehicle_id === id && x.is_active !== false);
                if (v) { v.is_active = false; v.updated_at = new Date().toISOString(); deletedCount++; }
            }
            return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deleted ${deletedCount} vehicle(s).` });
        }
        if (req.method === "POST" && urlPath === "/api/vhc-basic/restore-codes") {
            const d = await readBody(req);
            const codes = [...new Set((Array.isArray(d?.codes) ? d.codes : []).map(c => String(c || "").trim().toUpperCase()).filter(Boolean))];
            const restoreAll = Boolean(d?.restoreAllInactive) && !codes.length;
            if (!codes.length && !restoreAll) return deny(res, 400, "NO VEHICLE CODES PROVIDED");
            const activeEng = new Set(vStore.vehicles.filter(x => x.is_active !== false).map(x => String(x.engine_no || "").toUpperCase()).filter(Boolean));
            const activeChs = new Set(vStore.vehicles.filter(x => x.is_active !== false).map(x => String(x.chassis_no || "").toUpperCase()).filter(Boolean));
            const restoredCodes = [];
            const skipped = [];
            for (const v of vStore.vehicles) {
                if (v.is_active !== false) continue;
                const cUp = String(v.vehicle_code || "").toUpperCase();
                if (!restoreAll && !codes.includes(cUp)) continue;
                const eUp = String(v.engine_no || "").toUpperCase();
                const chUp = String(v.chassis_no || "").toUpperCase();
                if ((eUp && activeEng.has(eUp)) || (chUp && activeChs.has(chUp))) {
                    skipped.push({ vehicle_code: v.vehicle_code, reason: "Engine No. or Chassis No. already used by an active vehicle." });
                    continue;
                }
                v.is_active = true;
                v.updated_at = new Date().toISOString();
                if (eUp) activeEng.add(eUp);
                if (chUp) activeChs.add(chUp);
                restoredCodes.push(v.vehicle_code);
            }
            return sendJson(res, 200, {
                success: true,
                restoredCount: restoredCodes.length,
                restoredCodes,
                skipped,
                message: `Restored ${restoredCodes.length} deleted vehicle(s)${skipped.length ? `, skipped ${skipped.length} conflict(s)` : ""}. Now click Upload Excel again.`
            });
        }
        if (req.method === "GET" && urlPath === "/api/vhc-basic/compliance-register") {
            const records = vStore.vehicles.filter(v => v.is_active !== false).map(v => ({
                ...enrichVeh(v),
                ...(vStore.compliance.get(v.vehicle_id) || {})
            }));
            return sendJson(res, 200, { success: true, records });
        }
        const xlsTplMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/template\/([a-zA-Z]+)$/);
        if (req.method === "GET" && xlsTplMatch) {
            const mod = xlsTplMatch[1].toLowerCase();
            if (!getVhcExcelSchema(mod)) return deny(res, 400, "INVALID EXCEL MODULE", { errorCode: "INVALID_MODULE", expectedModule: mod });
            const buf = Buffer.from(await buildVhcTemplateWorkbook(mod, buildOptions(), vStore.catalog));
            const fname = `${getVhcExcelSchema(mod, vStore.catalog).tcode}_${mod}_template.xlsx`;
            res.writeHead(200, {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Length": buf.length,
                "Content-Disposition": `attachment; filename="${fname}"`,
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store"
            });
            res.end(buf);
            return true;
        }
        const xlsExpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/export\/([a-zA-Z]+)$/);
        if (req.method === "GET" && xlsExpMatch) {
            const mod = xlsExpMatch[1].toLowerCase();
            if (mod !== "master" && !getVhcExcelSchema(mod)) return deny(res, 400, "INVALID EXCEL MODULE", { errorCode: "INVALID_MODULE", expectedModule: mod });
            const active = vStore.vehicles.filter(v => v.is_active !== false);
            const rowsByModule = {
                basic: active.map(v => ({ ...v, is_owned: v.is_owned ? "YES" : "NO", gps_installed: v.gps_installed === true ? "YES" : v.gps_installed === false ? "NO" : "" })),
                body: active.map(v => {
                    const b = vStore.bodies.get(v.vehicle_id) || {};
                    return {
                        ...b,
                        vehicle_code: v.vehicle_code,
                        goods_classification: b.goods_classification || "GENERAL",
                        special_handling_types: Array.isArray(b.special_handling_types) ? b.special_handling_types.join(", ") : "",
                        hazmat_types: Array.isArray(b.hazmat_types) ? b.hazmat_types.join(", ") : ""
                    };
                }),
                compliance: active.map(v => {
                    const c = vStore.compliance.get(v.vehicle_id) || {};
                    const items = (c.items && typeof c.items === "object") ? c.items : {};
                    const out = {
                        vehicle_code: v.vehicle_code,
                        is_registered: c.is_registered === true ? "YES" : c.is_registered === false ? "NO" : "",
                        reg_no: c.reg_no || "", reg_date: c.reg_date || "", owner_name: c.owner_name || "",
                        rto_authority: c.rto_authority || "",
                        has_hypothecation: c.has_hypothecation === true ? "YES" : c.has_hypothecation === false ? "NO" : "",
                        insurance_type: c.insurance_type || ""
                    };
                    for (const it of vStore.catalog) {
                        const e = items[it.key] || {};
                        out[`item__${it.key}__applicable`] = e.applicable || "";
                        out[`item__${it.key}__from_date`] = e.from_date || "";
                        out[`item__${it.key}__valid_upto`] = e.valid_upto || "";
                        out[`item__${it.key}__expense_gl_code`] = e.expense_gl_code || it.expense_gl_code || "";
                        out[`item__${it.key}__cost_center`] = e.cost_center || it.cost_center || "";
                    }
                    return out;
                }),
                maintenance: active.map(v => ({ vehicle_code: v.vehicle_code, notes: (vStore.maintenance.get(v.vehicle_id) || {}).notes || "" })),
                accounting: active.map(v => {
                    const a = vStore.accounting.get(v.vehicle_id) || {};
                    const ab = Array.isArray(a.body_assets) ? (a.body_assets.find(x => x && x.is_active !== false) || {}) : {};
                    return {
                        ...a, vehicle_code: v.vehicle_code,
                        has_hypothecation: a.has_hypothecation === true ? "YES" : a.has_hypothecation === false ? "NO" : "",
                        body_label: ab.body_label || "", body_po_no: ab.po_no || "", body_po_date: ab.po_date || "",
                        body_invoice_no: ab.invoice_no || "", body_invoice_date: ab.invoice_date || "",
                        body_dealer_name: ab.dealer_name || "", body_cost: ab.base_cost ?? "", body_life: ab.useful_life_years ?? ""
                    };
                }),
                master: active.map(v => {
                    const e = enrichVeh(v);
                    const a = vStore.accounting.get(v.vehicle_id) || {};
                    const bodyCost = Array.isArray(a.body_assets) ? a.body_assets.filter(x => x && x.is_active !== false).reduce((s, x) => s + Number(x.base_cost || 0) + Number(x.gst_cap || 0) + Number(x.other_cost || 0), 0) : 0;
                    const totalCap = (Number(a.asset_cost || 0) + Number(a.chassis_gst_cap || 0) + Number(a.other_cap_cost || 0) + bodyCost) || "";
                    return { ...e, completion_pct: "100%", is_owned: v.is_owned ? "YES" : "NO", asset_cost: a.asset_cost ?? "", body_cost: bodyCost || "", total_cap_cost: totalCap };
                })
            };
            const buf = Buffer.from(await buildVhcExportWorkbook(mod, rowsByModule, buildOptions(), vStore.catalog));
            const stamp = new Date().toISOString().slice(0, 10);
            const fname = `RAJA_ERP_${mod === "master" ? "VHC-REG_All_Forms" : getVhcExcelSchema(mod, vStore.catalog).tcode + "_" + mod}_${stamp}.xlsx`;
            res.writeHead(200, {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Length": buf.length,
                "Content-Disposition": `attachment; filename="${fname}"`,
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store"
            });
            res.end(buf);
            return true;
        }
        const xlsImpMatch = urlPath.match(/^\/api\/vhc-basic\/excel\/import\/([a-zA-Z]+)$/);
        if (req.method === "POST" && xlsImpMatch) {
            const tStart = Date.now();
            const mod = xlsImpMatch[1].toLowerCase();
            if (!getVhcExcelSchema(mod)) return deny(res, 400, `Invalid Excel module "${mod}".`, { errorCode: "INVALID_MODULE", expectedModule: mod, detectedModule: "unknown" });
            const payload = await readBody(req, 8 * 1024 * 1024);
            const b64 = String(payload?.data_base64 || "");
            if (!b64) return deny(res, 400, "Excel file data is missing.", { errorCode: "MISSING_FILE_DATA", expectedModule: mod, detectedModule: "unknown" });
            const buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64");
            let parsed;
            try {
                parsed = await parseVhcExcelDetailed(mod, buf, vStore.catalog);
            } catch (tplErr) {
                return deny(res, tplErr?.statusCode || 400, tplErr?.message || "Invalid Excel template.", {
                    ...(tplErr?.details || {}),
                    expectedModule: tplErr?.details?.expectedModule || mod,
                    detectedModule: tplErr?.details?.detectedModule || "unknown",
                    durationMs: Date.now() - tStart
                });
            }
            const rows = parsed.rows || [];
            if (!rows.length) return deny(res, 400, "No data rows found below Row 3 headers.", { errorCode: "EMPTY_WORKBOOK", expectedModule: mod, detectedModule: parsed.meta?.detectedModule || mod });
            const toBool = v => { const s = String(v ?? "").trim().toUpperCase(); return s === "YES" || s === "TRUE" || s === "1" ? true : s === "NO" || s === "FALSE" || s === "0" ? false : null; };
            const splitList = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
            const normCode = ref => {
                const s = String(ref || "").trim().toUpperCase();
                const m = s.match(/^VHC[\s_-]*0*(\d+)$/);
                return m ? ("VHC-" + String(Number(m[1])).padStart(4, "0")) : s;
            };
            const activeCodes = vStore.vehicles.filter(x => x.is_active !== false).map(x => String(x.vehicle_code || "").toUpperCase()).filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
            const activeRange = activeCodes.length ? { count: activeCodes.length, first: activeCodes[0], last: activeCodes[activeCodes.length - 1] } : { count: 0, first: "", last: "" };
            const matchVeh = (ref, isActiveFlag) => {
                const raw = String(ref || "").trim().toUpperCase();
                if (!raw) return null;
                const nc = normCode(raw);
                return vStore.vehicles.find(x => (isActiveFlag ? x.is_active !== false : x.is_active === false) &&
                    (String(x.vehicle_code || "").toUpperCase() === raw || String(x.vehicle_code || "").toUpperCase() === nc ||
                     String(x.engine_no || "").toUpperCase() === raw || String(x.chassis_no || "").toUpperCase() === raw)) || null;
            };
            let imported = 0, updated = 0, restored = 0;
            const errors = [];
            const codeAssignments = [];
            const inactiveMatchedCodes = new Set();
            for (const entry of rows) {
                const d = entry.data || {};
                const code = normCode(d.vehicle_code);
                if (mod === "basic") {
                    const eng = String(d.engine_no || "").trim().toUpperCase();
                    const chs = String(d.chassis_no || "").trim().toUpperCase();
                    if (!eng || !chs) { errors.push({ row: entry.rowNum, vehicleRef: code || eng, message: "Engine No. and Chassis No. are required." }); continue; }
                    const activeExisting = (code ? matchVeh(code, true) : null) || matchVeh(eng, true) || matchVeh(chs, true);
                    const inactiveExisting = !activeExisting ? ((code ? matchVeh(code, false) : null) || matchVeh(eng, false) || matchVeh(chs, false)) : null;
                    if (activeExisting) {
                        Object.assign(activeExisting, { ...d, is_owned: toBool(d.is_owned) ?? activeExisting.is_owned, engine_no: eng, chassis_no: chs, gps_installed: toBool(d.gps_installed), updated_at: new Date().toISOString() });
                        updated++;
                    } else if (inactiveExisting) {
                        Object.assign(inactiveExisting, { ...d, is_active: true, is_owned: toBool(d.is_owned) ?? inactiveExisting.is_owned, engine_no: eng, chassis_no: chs, gps_installed: toBool(d.gps_installed), updated_at: new Date().toISOString() });
                        restored++;
                        updated++;
                    } else {
                        const id = vStore.nextId++;
                        const allCodes = new Set(vStore.vehicles.map(x => String(x.vehicle_code || "").toUpperCase()));
                        const canUseReq = code && /^VHC-\d{4,}$/.test(code) && !allCodes.has(code);
                        const vcode = canUseReq ? code : ("VHC-" + String(id).padStart(4, "0"));
                        if (code && code !== vcode) codeAssignments.push({ row: entry.rowNum, requestedCode: code, assignedCode: vcode });
                        vStore.vehicles.unshift({ ...d, vehicle_id: id, vehicle_code: vcode, is_owned: Boolean(toBool(d.is_owned)), engine_no: eng, chassis_no: chs, gps_installed: toBool(d.gps_installed), is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
                        imported++;
                    }
                } else {
                    const vh = matchVeh(d.vehicle_code, true);
                    if (!vh) {
                        const delMatch = matchVeh(d.vehicle_code, false);
                        if (delMatch) {
                            inactiveMatchedCodes.add(delMatch.vehicle_code);
                            errors.push({ row: entry.rowNum, vehicleRef: delMatch.vehicle_code, message: `Vehicle "${delMatch.vehicle_code}" is deleted (inactive). Click "Restore Deleted" below or re-import VHC-01 Basic to reactivate it.` });
                        } else if (activeRange.count === 0) {
                            errors.push({ row: entry.rowNum, vehicleRef: code, message: `Vehicle "${d.vehicle_code || "(blank)"}" not found — active fleet is empty (0 vehicles). Import VHC-01 Basic first.` });
                        } else {
                            errors.push({ row: entry.rowNum, vehicleRef: code, message: `Vehicle "${d.vehicle_code || "(blank)"}" not found in active fleet (active IDs: ${activeRange.first} to ${activeRange.last}, ${activeRange.count} total). Re-import Basic with original IDs or download Export Data (.xlsx).` });
                        }
                        continue;
                    }
                    if (mod === "body") vStore.bodies.set(vh.vehicle_id, { ...d, vehicle_id: vh.vehicle_id, special_handling_types: splitList(d.special_handling_types), hazmat_types: splitList(d.hazmat_types), updated_at: new Date().toISOString() });
                    else if (mod === "compliance") {
                        const items = {};
                        for (const it of vStore.catalog) {
                            items[it.key] = { applicable: d[`item__${it.key}__applicable`] || "", from_date: d[`item__${it.key}__from_date`] || "", valid_upto: d[`item__${it.key}__valid_upto`] || "", expense_gl_code: d[`item__${it.key}__expense_gl_code`] || "", cost_center: d[`item__${it.key}__cost_center`] || "" };
                        }
                        vStore.compliance.set(vh.vehicle_id, { vehicle_id: vh.vehicle_id, is_registered: toBool(d.is_registered), reg_no: d.reg_no || "", reg_date: d.reg_date || "", owner_name: d.owner_name || "", rto_authority: d.rto_authority || "", has_hypothecation: toBool(d.has_hypothecation), insurance_type: d.insurance_type || "", items, updated_at: new Date().toISOString() });
                    } else if (mod === "maintenance") {
                        vStore.maintenance.set(vh.vehicle_id, { ...(vStore.maintenance.get(vh.vehicle_id) || {}), vehicle_id: vh.vehicle_id, notes: d.notes || "", updated_at: new Date().toISOString() });
                    } else if (mod === "accounting") {
                        vStore.accounting.set(vh.vehicle_id, { ...(vStore.accounting.get(vh.vehicle_id) || {}), ...d, vehicle_id: vh.vehicle_id, has_hypothecation: toBool(d.has_hypothecation), updated_at: new Date().toISOString() });
                    }
                    updated++;
                }
            }
            const durationMs = Date.now() - tStart;
            const allFailed = imported === 0 && updated === 0 && errors.length > 0;
            const inactiveMatchCodes = Array.from(inactiveMatchedCodes);
            return sendJson(res, allFailed ? 422 : 200, {
                success: !allFailed, partial: !allFailed && errors.length > 0,
                errorCode: allFailed ? "ALL_ROWS_FAILED" : undefined,
                expectedModule: mod, detectedModule: parsed.meta?.detectedModule || mod,
                imported, updated, restored, skipped: errors.length, rowCount: rows.length,
                inactiveMatchCount: inactiveMatchCodes.length,
                inactiveMatchCodes: inactiveMatchCodes.slice(0, 1000),
                activeRange,
                codeAssignments: codeAssignments.slice(0, 100),
                errors: errors.slice(0, 100), parseMs: parsed.meta?.parseMs ?? 0, dbMs: 0, durationMs,
                message: allFailed
                    ? (inactiveMatchCodes.length
                        ? `Excel import failed: ${inactiveMatchCodes.length} vehicle(s) are deleted (inactive). Click "Restore Deleted" below or re-import VHC-01 Basic first.`
                        : (activeRange.count === 0 && mod !== "basic"
                            ? `Excel import failed: active fleet is empty (0 vehicles). Import VHC-01 Basic first.`
                            : `Excel import failed: 0 saved, ${errors.length} row(s) rejected.`))
                    : `Excel import done in ${(durationMs / 1000).toFixed(2)}s: ${imported} created, ${updated} updated${restored ? ` (${restored} restored)` : ""}, ${errors.length} skipped.`
            });
        }
        const vIdMatch = urlPath.match(/^\/api\/vhc-basic\/vehicles\/(\d+)$/);
        if (vIdMatch && req.method === "PUT") {
            const vid = Number(vIdMatch[1]);
            const v = vStore.vehicles.find(x => x.vehicle_id === vid);
            if (!v) return deny(res, 404, "VEHICLE NOT FOUND");
            const d = await readBody(req);
            Object.assign(v, d, {
                is_owned: Boolean(d.is_owned),
                hire_expense_gl_code: !d.is_owned ? (d.hire_expense_gl_code || null) : null,
                vendor_payable_gl_code: !d.is_owned ? (d.vendor_payable_gl_code || null) : null,
                updated_at: new Date().toISOString()
            });
            return sendJson(res, 200, { success: true, vehicle: enrichVeh(v), options: buildOptions(), message: `Vehicle ${v.vehicle_code} updated.` });
        }
        if (vIdMatch && req.method === "DELETE") {
            const vid = Number(vIdMatch[1]);
            const v = vStore.vehicles.find(x => x.vehicle_id === vid && x.is_active !== false);
            if (!v) return deny(res, 404, "VEHICLE NOT FOUND");
            v.is_active = false;
            v.updated_at = new Date().toISOString();
            return sendJson(res, 200, { success: true, message: `Vehicle ${v.vehicle_code} deleted.` });
        }
        const bMatch = urlPath.match(/^\/api\/vhc-basic\/body\/(\d+)$/);
        if (bMatch && req.method === "GET") return sendJson(res, 200, { success: true, body: vStore.bodies.get(Number(bMatch[1])) || null });
        if (bMatch && req.method === "PUT") {
            const vid = Number(bMatch[1]);
            const d = await readBody(req);
            const rec = { ...d, vehicle_id: vid, updated_at: new Date().toISOString() };
            vStore.bodies.set(vid, rec);
            return sendJson(res, 200, { success: true, body: rec, options: buildOptions(), message: "Body details saved." });
        }
        const cMatch = urlPath.match(/^\/api\/vhc-basic\/compliance\/(\d+)$/);
        if (cMatch && req.method === "GET") return sendJson(res, 200, { success: true, compliance: vStore.compliance.get(Number(cMatch[1])) || null });
        if (cMatch && req.method === "PUT") {
            const vid = Number(cMatch[1]);
            const d = await readBody(req);
            const rec = { ...d, vehicle_id: vid, updated_at: new Date().toISOString() };
            vStore.compliance.set(vid, rec);
            return sendJson(res, 200, { success: true, compliance: rec, options: buildOptions(), message: "Compliance master saved." });
        }
        const mMatch = urlPath.match(/^\/api\/vhc-basic\/maintenance\/(\d+)$/);
        if (mMatch && req.method === "GET") return sendJson(res, 200, { success: true, record: vStore.maintenance.get(Number(mMatch[1])) || null });
        if (mMatch && req.method === "PUT") {
            const vid = Number(mMatch[1]);
            const d = await readBody(req);
            const rec = {
                vehicle_id: vid,
                notes: d.notes || null,
                maint_expense_gl_code: d.maint_expense_gl_code || null,
                tyre_expense_gl_code: d.tyre_expense_gl_code || null,
                fuel_expense_gl_code: d.fuel_expense_gl_code || null,
                cost_center: d.cost_center || null,
                updated_at: new Date().toISOString()
            };
            vStore.maintenance.set(vid, rec);
            return sendJson(res, 200, { success: true, record: rec, message: "Maintenance & GL links saved." });
        }
        const aMatch = urlPath.match(/^\/api\/vhc-basic\/accounting\/(\d+)$/);
        if (aMatch && req.method === "GET") {
            const vid = Number(aMatch[1]);
            const comp = vStore.compliance.get(vid);
            return sendJson(res, 200, { success: true, record: vStore.accounting.get(vid) || null, compliance_hypothecation: comp?.has_hypothecation ?? null });
        }
        if (aMatch && req.method === "PUT") {
            const vid = Number(aMatch[1]);
            const d = await readBody(req);
            const resolveDemoGl = (rawId, rawCode) => {
                const id = String(rawId || "").trim();
                const code = String(rawCode || "").trim();
                const match = coa.find(x =>
                    (id && x.id === id) ||
                    (code && (x.gl_code === code || `${x.gl_code} · ${x.account_name}` === code || x.gl_code === code.split(" · ")[0].trim()))
                );
                return match ? { id: match.id, label: `${match.gl_code} · ${match.account_name}` } : { id: id || null, label: code || null };
            };
            const assetGl = resolveDemoGl(d.asset_gl_account_id, d.asset_gl_code);
            const accumGl = resolveDemoGl(d.accum_dep_gl_account_id, d.accum_dep_gl_code);
            const depGl = resolveDemoGl(d.dep_expense_gl_account_id, d.dep_expense_gl_code);
            const loanGl = d.has_hypothecation ? resolveDemoGl(d.loan_liability_gl_account_id, d.loan_liability_gl_code) : { id: null, label: null };
            const rec = {
                ...d,
                vehicle_id: vid,
                asset_gl_account_id: assetGl.id,
                asset_gl_code: assetGl.label,
                accum_dep_gl_account_id: accumGl.id,
                accum_dep_gl_code: accumGl.label,
                dep_expense_gl_account_id: depGl.id,
                dep_expense_gl_code: depGl.label,
                loan_liability_gl_account_id: loanGl.id,
                loan_liability_gl_code: loanGl.label,
                updated_at: new Date().toISOString()
            };
            vStore.accounting.set(vid, rec);
            return sendJson(res, 200, { success: true, record: rec, options: buildOptions(), message: "Accounting master & GL links saved." });
        }
        const attMatch = urlPath.match(/^\/api\/vhc-basic\/attachments\/(\d+)$/);
        if (attMatch && req.method === "GET") return sendJson(res, 200, { success: true, attachments: [] });
        return deny(res, 404, "VEHICLE MASTER DEMO ENDPOINT NOT FOUND");
    }

    return false;
}

const demoCoaByCompany = new Map();
function seedDemoCoaRows(cid, rows) {
    const ids = new Map(rows.map(x => [x.gl_code, x.id]));
    const now = new Date().toISOString();
    for (const x of DEFAULT_COA_ROWS) {
        if (rows.some(r => r.gl_code === x[0])) continue;
        const parentRef = x[3] ? DEFAULT_COA_ROWS.find(y => y[0] === x[3]) : null;
        const rec = {
            id: crypto.randomUUID(),
            company_id: cid,
            gl_code: x[0],
            account_name: x[1],
            account_type: x[2],
            parent_group: parentRef ? parentRef[1] : null,
            parent_gl_id: x[3] ? (ids.get(x[3]) || null) : null,
            is_group: !!x[4],
            normal_balance: BALANCE[x[2]],
            sub_ledger_type: x[5],
            gst_applicable: !!x[6],
            tds_section: x[7] || null,
            allow_manual_journal: true,
            status: "ACTIVE",
            created_at: now,
            updated_at: now
        };
        rows.push(rec);
        ids.set(x[0], rec.id);
    }
    return DEFAULT_COA_ROWS.length;
}
function ensureDemoCoa(cid) {
    if (!demoCoaByCompany.has(cid)) {
        const rows = [];
        seedDemoCoaRows(cid, rows);
        demoCoaByCompany.set(cid, rows);
    }
    return demoCoaByCompany.get(cid);
}
const demoGstByCompany = new Map();
function ensureDemoGst(cid) {
    if (!demoGstByCompany.has(cid)) {
        demoGstByCompany.set(cid, {
            nextClsId: 1,
            nextRateId: 1,
            nextAuditId: 1,
            nextMapId: 1,
            nextVchId: 1,
            nextPostId: 1,
            nextTxId: 1,
            nextValRuleId: 1,
            nextEieId: 1,
            classifications: [],
            rates: [],
            audit: [],
            ledgerMappings: [],
            vouchers: [],
            postings: [],
            gstTx: [],
            valuationRules: [],
            eieRules: []
        });
    }
    return demoGstByCompany.get(cid);
}
function nextDemoGlCode(rows, type, parentId) {
    if (parentId) {
        const p = rows.find(x => x.id === parentId);
        if (p && p.is_group && p.account_type === type) {
            const prefix = p.gl_code + "-";
            let max = 0, width = 2;
            for (const r of rows) {
                if (r.gl_code.startsWith(prefix)) {
                    const tail = r.gl_code.slice(prefix.length);
                    if (/^[0-9]{2,3}$/.test(tail)) {
                        if (tail.length === 3) width = 3;
                        max = Math.max(max, Number(tail));
                    }
                }
            }
            return { gl_code: prefix + String(max + 1).padStart(width, "0"), parent_group: p.account_name, account_type: p.account_type };
        }
    }
    const start = (TYPES.indexOf(type) + 1) * 1000;
    let max = start;
    for (const r of rows) {
        if (r.account_type === type && /^[1-5][0-9]00$/.test(r.gl_code)) max = Math.max(max, Number(r.gl_code));
    }
    return { gl_code: String(max + 100), parent_group: null, account_type: type };
}

const demoVehiclesByCompany = new Map();
function ensureDemoVehicles(cid, coa) {
    if (demoVehiclesByCompany.has(cid)) return demoVehiclesByCompany.get(cid);
    const glStr = code => {
        const a = coa.find(x => x.gl_code === code);
        return a ? `${a.gl_code} · ${a.account_name}` : "";
    };
    const mkOpts = (type, arr) => arr.map((v, i) => ({ option_id: `${type}_${i}`, option_type: type, option_value: v, parent_value: null }));
    const catalog = COMPLIANCE_ITEMS.map((it, i) => ({
        catalog_id: i + 1,
        comp_code: "CMP-" + String(i + 1).padStart(4, "0"),
        item_key: it.key,
        item_label: it.label,
        tier: it.tier,
        has_type: Boolean(it.hasType),
        law_ref: it.lawRef || null,
        law_note: it.lawNote || null,
        expense_gl_code: glStr("5200-003"),
        cost_center: "CC-FLEET-MAIN · Fleet Operations — Central",
        is_system: true
    }));
    const vehicles = [
        {
            vehicle_id: 1, vehicle_code: "VHC-0001", is_owned: true,
            engine_no: "ISBE6700B123456", chassis_no: "MAT448123K1B00987",
            manufacturing_year: 2024, manufacturer: "TATA MOTORS", variant_model: "Prima 5530.S",
            axles: 3, num_wheels: 10, num_tyres: 10, vehicle_class: "HGV – Heavy Goods Vehicle",
            fuel_type: "Diesel", emission_norm: "BS VI", gps_installed: true,
            agreement_type: null, agreement_no: null, agreement_date: null,
            hire_expense_gl_code: null, vendor_payable_gl_code: null,
            is_active: true, created_at: "2026-01-10T09:00:00Z", updated_at: "2026-01-10T09:00:00Z"
        },
        {
            vehicle_id: 2, vehicle_code: "VHC-0002", is_owned: false,
            engine_no: "H4E6600A987654", chassis_no: "MB1CTDYD5M1A11223",
            manufacturing_year: 2023, manufacturer: "ASHOK LEYLAND", variant_model: "Ecomet 1615 HE",
            axles: 2, num_wheels: 6, num_tyres: 6, vehicle_class: "MGV – Medium Goods Vehicle",
            fuel_type: "Diesel", emission_norm: "BS VI", gps_installed: true,
            agreement_type: "Vehicle Attachment Agreement", agreement_no: "AGR-2026-018", agreement_date: "2026-01-15",
            hire_expense_gl_code: glStr("5100-001"), vendor_payable_gl_code: glStr("2100-001"),
            is_active: true, created_at: "2026-01-15T10:00:00Z", updated_at: "2026-01-15T10:00:00Z"
        }
    ];
    const bodies = new Map([[1, { vehicle_id: 1, goods_classification: "GENERAL", body_type: "Closed Rigid Container", body_builder: "Bharat Body Builders", body_mfg_year: 2024, body_material: "MS Steel", body_length: 32, body_width: 8, body_height: 8, body_capacity: 25, capacity_unit: "MT", body_asset_gl_code: glStr("1510-001") }]]);
    const compliance = new Map([[1, { vehicle_id: 1, is_registered: true, reg_no: "WB02AP4488", reg_date: "2024-06-12", owner_name: "RAJA LOGISTICS PVT LTD", rto_authority: "Kolkata Beltala RTO", has_hypothecation: true, has_insurance: true, insurance_type: "Comprehensive", items: {} }]]);
    const maintenance = new Map([[1, { vehicle_id: 1, notes: "Quarterly preventive service + 10-tyre rotation scheduled every 25,000 km.", maint_expense_gl_code: glStr("5200-001"), tyre_expense_gl_code: glStr("5200-002"), fuel_expense_gl_code: glStr("5100-003"), cost_center: "CC-FLEET-MAIN · Fleet Operations — Central" }]]);
    const glId = code => {
        const a = coa.find(x => x.gl_code === code);
        return a ? a.id : null;
    };
    const accounting = new Map([[1, {
        vehicle_id: 1, po_no: "PO-2024-0102", po_date: "2024-05-01", invoice_no: "INV-TM-88412", invoice_date: "2024-05-20",
        dealer_party_id: 1, dealer_party_code: "SUP-0001", dealer_name: "TATA MOTORS COMMERCIAL DEALERS",
        acct_classification: "Tangible Fixed Asset — Commercial Vehicle", it_classification: "Motor Buses, Lorries & Taxis (Hiring) — 30%",
        asset_nature: "Owned", put_to_use_date: "2024-06-15", asset_cost: 3450000, chassis_gst_cap: 0, other_cap_cost: 50000,
        salvage_pct: 5, salvage_value: 175000,
        asset_gl_code: glStr("1510-001"), asset_gl_account_id: glId("1510-001"),
        accum_dep_gl_code: glStr("1519-001"), accum_dep_gl_account_id: glId("1519-001"),
        dep_expense_gl_code: glStr("5300-003"), dep_expense_gl_account_id: glId("5300-003"),
        cost_center: "CC-FLEET-MAIN · Fleet Operations — Central",
        has_hypothecation: true, lender_name: "HDFC Bank Commercial Vehicle Finance", loan_agreement_no: "LN-CV-778201",
        loan_liability_gl_code: glStr("2200-001"), loan_liability_gl_account_id: glId("2200-001"),
        loan_account_ref: "HDFC-CV-778201", loan_amount: 2600000, loan_interest_rate: 9.25, loan_tenure_months: 60,
        dep_method: "SLM", useful_life_years: 8, companies_act_dep_rate: 11.88, it_dep_rate: 30,
        body_assets: [{
            id: "BODY-1", is_active: true, body_label: "32ft MXL Closed Container", po_no: "PO-BB-014", po_date: "2024-05-10",
            invoice_no: "BB-2024-99", invoice_date: "2024-06-05", dealer_name: "BHARAT BODY BUILDERS PVT LTD",
            base_cost: 420000, gst_cap: 0, other_cost: 15000, put_to_use_date: "2024-06-15", useful_life_years: 8,
            dep_method: "SLM", dep_rate: 11.88, asset_gl_code: glStr("1510-001"), cost_center: "CC-FLEET-MAIN · Fleet Operations — Central"
        }],
        notes: "Primary heavy commercial fleet asset linked to Finance Chart of Accounts."
    }]]);
    const store = {
        nextId: 3, vehicles, bodies, compliance, maintenance, accounting, catalog,
        options: {
            VEHICLE_CLASS: mkOpts("VEHICLE_CLASS", ["LMV – Light Motor Vehicle", "MGV – Medium Goods Vehicle", "HGV – Heavy Goods Vehicle", "LGV – Light Goods Vehicle"]),
            AGREEMENT_TYPE: mkOpts("AGREEMENT_TYPE", ["Vehicle Attachment Agreement", "Fleet Hire Agreement", "Trip-Based Hire Agreement"]),
            FUEL_TYPE: mkOpts("FUEL_TYPE", ["Diesel", "Petrol", "CNG", "LNG", "Electric"]),
            EMISSION_NORM: mkOpts("EMISSION_NORM", ["BS III", "BS IV", "BS VI"]),
            CAPACITY_UNIT: mkOpts("CAPACITY_UNIT", ["CFT", "CBM", "KL", "MT"]),
            INSURANCE_TYPE: mkOpts("INSURANCE_TYPE", ["3rd Party", "Comprehensive"]),
            COST_CENTER: mkOpts("COST_CENTER", ["CC-FLEET-MAIN · Fleet Operations — Central", "CC-FLEET-GEN · General Cargo Fleet", "CC-FLEET-COLD · Cold Chain / Special Fleet", "CC-FLEET-HAZ · Hazardous Cargo Fleet"]),
            BODY_TYPE: mkOpts("BODY_TYPE", ["Open Body", "Closed Rigid Container", "Refrigerated / Reefer Container", "Flatbed / Trailer", "Tipper / Dumper", "Petroleum / Chemical Tanker"]),
            BODY_BUILDER: mkOpts("BODY_BUILDER", ["Bharat Body Builders", "Subhash Coach & Body"]),
            BODY_MATERIAL: mkOpts("BODY_MATERIAL", ["MS Steel", "Aluminium", "SS 304 (Food Grade)", "SS 316L (Chemical Grade)"]),
            ACCT_CLASSIFICATION: mkOpts("ACCT_CLASSIFICATION", ["Tangible Fixed Asset — Commercial Vehicle", "Right-of-Use Asset (Leased)", "Capital Work-in-Progress (Body Pending)"]),
            IT_CLASSIFICATION: mkOpts("IT_CLASSIFICATION", ["Motor Buses, Lorries & Taxis (Hiring) — 30%", "Motor Cars / Light Commercial Vehicles — 15%", "Commercial Electric Vehicle — 40%"]),
            ASSET_NATURE: mkOpts("ASSET_NATURE", ["Owned", "Leased / Finance Lease", "Attached / Contracted"]),
            MANUFACTURER: mkOpts("MANUFACTURER", ["TATA MOTORS", "ASHOK LEYLAND", "BHARATBENZ", "EICHER"]),
            MODEL: mkOpts("MODEL", ["Prima 5530.S", "Ecomet 1615 HE", "Signa 4825.TK"]),
            OWNER_NAME: mkOpts("OWNER_NAME", ["RAJA LOGISTICS PVT LTD"]),
            RTO_AUTHORITY: mkOpts("RTO_AUTHORITY", ["Kolkata Beltala RTO", "Mumbai Andheri RTO"])
        }
    };
    demoVehiclesByCompany.set(cid, store);
    return store;
}

module.exports = { DEMO_USER, handleDemoRequest };
