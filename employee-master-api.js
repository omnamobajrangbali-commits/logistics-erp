"use strict";

const ExcelJS = require("exceljs");

let schemaReady = null;

const ALLOWED_STATUSES = new Set(["Active", "Inactive", "On Leave", "Suspended", "Resigned"]);
const ALLOWED_APPROVAL = new Set(["DRAFT", "PENDING", "APPROVED"]);
const ALLOWED_DOC_TYPES = new Set([
  "Photograph",
  "Identity Proof",
  "Address Proof",
  "Educational Certificate",
  "Experience Certificate",
  "Appointment Letter",
  "Other Documents"
]);
const ALLOWED_DOC_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp"
]);
const ALLOWED_PHOTO_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp"
]);

const MAX_PHOTO_DATAURL_LEN = 2 * 1024 * 1024; // ~1.5 MB image
const MAX_DOC_DATAURL_LEN = 4 * 1024 * 1024;   // ~3 MB attachment

const DRAFT_FIELDS = new Set([
  "department",
  "designation",
  "business_unit",
  "division",
  "location_name",
  "shift_name",
  "holiday_calendar",
  "country",
  "state",
  "district",
  "city",
  "pin_code",
  "bank_name",
  "salary_structure",
  "payment_mode"
]);

const EXCEL_COLUMNS = [
  { key: "employee_code", header: "Employee Code *", width: 18, required: true, sample: ["EMP-2026-0001", "EMP-2026-0002"], note: "Unique code (e.g. EMP-2026-0001). Leave blank only to auto-generate." },
  { key: "employee_name", header: "Employee Name *", width: 24, required: true, sample: ["Rajesh Kumar Sharma", "Suresh Yadav"], note: "Full legal name of employee (Required)." },
  { key: "father_name", header: "Father's Name", width: 22, sample: ["Mohan Lal Sharma", "Ramesh Yadav"], note: "Optional." },
  { key: "date_of_birth", header: "Date of Birth", width: 15, sample: ["1990-05-14", "1994-11-02"], note: "YYYY-MM-DD or DD/MM/YYYY." },
  { key: "gender", header: "Gender", width: 12, list: ["Male", "Female", "Other"], sample: ["Male", "Male"], note: "Male / Female / Other." },
  { key: "marital_status", header: "Marital Status", width: 14, list: ["Single", "Married", "Other"], sample: ["Married", "Single"], note: "Single / Married / Other." },
  { key: "blood_group", header: "Blood Group", width: 12, list: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"], sample: ["B+", "O+"], note: "Optional blood group." },
  { key: "department", header: "Department *", width: 20, required: true, sample: ["Operations", "Fleet & Vehicle Mgmt"], note: "Linked with Department Master (Required)." },
  { key: "designation", header: "Designation *", width: 20, required: true, sample: ["Operations Executive", "Heavy Truck Driver"], note: "Linked with Designation Master (Required)." },
  { key: "business_unit", header: "Business Unit", width: 20, sample: ["Transport", "Transport"], note: "Linked with Business Unit Master." },
  { key: "division", header: "Division", width: 20, sample: ["Long Haul", "Fleet"], note: "Linked with Division Master." },
  { key: "branch_name", header: "Branch Name", width: 20, sample: ["", ""], note: "Matches Branch Master name (optional)." },
  { key: "location_name", header: "Location", width: 20, sample: ["Vashi Hub", "Bhiwandi Yard"], note: "Linked with Location Master." },
  { key: "shift_name", header: "Shift", width: 16, sample: ["General Shift", "Night Shift"], note: "Linked with Shift Master." },
  { key: "holiday_calendar", header: "Holiday Calendar", width: 18, sample: ["Standard 2026", "Standard 2026"], note: "Linked with Holiday Calendar Master." },
  { key: "employee_type", header: "Employee Type", width: 16, list: ["Permanent", "Contractual", "Temporary", "Trainee"], sample: ["Permanent", "Contractual"], note: "Permanent / Contractual / Temporary / Trainee." },
  { key: "employment_category", header: "Employment Category", width: 18, list: ["Staff", "Worker", "Driver", "Helper", "Supervisor", "Manager"], sample: ["Staff", "Driver"], note: "Staff / Worker / Driver / Helper / Supervisor / Manager." },
  { key: "date_of_joining", header: "Date of Joining *", width: 16, required: true, sample: ["2026-04-01", "2026-04-10"], note: "YYYY-MM-DD or DD/MM/YYYY (Required)." },
  { key: "reporting_manager_name", header: "Reporting Manager", width: 22, sample: ["", "Rajesh Kumar Sharma"], note: "Name of reporting manager (optional)." },
  { key: "work_location", header: "Work Location", width: 16, list: ["Office", "Warehouse", "Project Site", "Workshop"], sample: ["Office", "Workshop"], note: "Office / Warehouse / Project Site / Workshop." },
  { key: "probation_months", header: "Probation Months", width: 15, sample: ["6", "3"], note: "Integer months (0–60)." },
  { key: "confirmation_date", header: "Confirmation Date", width: 16, sample: ["2026-10-01", ""], note: "YYYY-MM-DD or DD/MM/YYYY." },
  { key: "status", header: "Employee Status", width: 15, list: ["Active", "Inactive", "On Leave", "Suspended", "Resigned"], sample: ["Active", "Active"], note: "Active / Inactive / On Leave / Suspended / Resigned." },
  { key: "mobile_number", header: "Mobile Number *", width: 16, required: true, sample: ["9876543210", "9820011223"], note: "Primary 10-digit mobile (Required)." },
  { key: "alternate_mobile", header: "Alternate Mobile", width: 16, sample: ["", "9820011224"], note: "Optional." },
  { key: "personal_email", header: "Personal Email", width: 24, sample: ["rajesh.personal@example.com", ""], note: "Optional valid email." },
  { key: "email", header: "Official Email", width: 24, sample: ["rajesh@rajalogistics.in", ""], note: "Optional official email." },
  { key: "emergency_contact_name", header: "Emergency Contact Person", width: 22, sample: ["Sunita Sharma", "Ramesh Yadav"], note: "Optional." },
  { key: "emergency_contact_mobile", header: "Emergency Contact Number", width: 20, sample: ["9876500001", "9820000002"], note: "Optional." },
  { key: "emergency_contact_relation", header: "Emergency Relation", width: 16, list: ["Father", "Mother", "Spouse", "Other"], sample: ["Spouse", "Father"], note: "Father / Mother / Spouse / Other." },
  { key: "address_type", header: "Address Type", width: 14, list: ["Present", "Permanent"], sample: ["Present", "Permanent"], note: "Present / Permanent." },
  { key: "address_line1", header: "Address Line 1", width: 26, sample: ["Flat 402, Sector 17", "Plot 12, Transport Nagar"], note: "House No. / Street." },
  { key: "address_line2", header: "Address Line 2", width: 22, sample: ["Vashi", "Bhiwandi"], note: "Area / Locality." },
  { key: "country", header: "Country", width: 14, sample: ["India", "India"], note: "Linked with Country Master." },
  { key: "state", header: "State", width: 18, sample: ["Maharashtra", "Maharashtra"], note: "Linked with State Master." },
  { key: "district", header: "District", width: 16, sample: ["Thane", "Thane"], note: "Linked with District Master." },
  { key: "city", header: "City", width: 16, sample: ["Navi Mumbai", "Bhiwandi"], note: "Linked with City Master." },
  { key: "pin_code", header: "PIN Code", width: 12, sample: ["400703", "421302"], note: "6-digit PIN code." },
  { key: "pan_number", header: "PAN Number", width: 14, sample: ["ABCDE1234F", ""], note: "Optional 10-char PAN (e.g. ABCDE1234F)." },
  { key: "aadhaar_number", header: "Aadhaar Number", width: 16, sample: ["", ""], note: "Optional 12-digit Aadhaar (collect only where necessary)." },
  { key: "uan_number", header: "UAN Number", width: 16, sample: ["100123456789", ""], note: "Optional 12-digit EPF UAN." },
  { key: "pf_applicable", header: "PF Applicable", width: 13, list: ["Yes", "No"], sample: ["Yes", "No"], note: "Yes / No." },
  { key: "esic_applicable", header: "ESIC Applicable", width: 14, list: ["Yes", "No"], sample: ["No", "Yes"], note: "Yes / No." },
  { key: "esic_number", header: "ESIC Number", width: 16, sample: ["", "31001234560000101"], note: "Optional ESIC Insurance No." },
  { key: "pt_applicable", header: "PT Applicable", width: 13, list: ["Yes", "No"], sample: ["Yes", "Yes"], note: "Yes / No." },
  { key: "lwf_applicable", header: "LWF Applicable", width: 13, list: ["Yes", "No"], sample: ["No", "No"], note: "Yes / No." },
  { key: "bank_name", header: "Bank Name", width: 20, sample: ["HDFC Bank", "State Bank of India"], note: "Linked with Bank Master." },
  { key: "account_holder_name", header: "Account Holder Name", width: 22, sample: ["Rajesh Kumar Sharma", "Suresh Yadav"], note: "As per bank record." },
  { key: "account_number", header: "Account Number", width: 20, sample: ["50100123456789", "30100987654321"], note: "Bank account number." },
  { key: "ifsc_code", header: "IFSC Code", width: 14, sample: ["HDFC0000123", "SBIN0004321"], note: "11-char IFSC (e.g. HDFC0000123)." },
  { key: "bank_branch_name", header: "Bank Branch Name", width: 20, sample: ["Vashi Sector 17", "Bhiwandi Main"], note: "Optional." },
  { key: "account_type", header: "Account Type", width: 14, list: ["Savings", "Current", "Other"], sample: ["Savings", "Savings"], note: "Savings / Current / Other." },
  { key: "salary_type", header: "Salary Type", width: 14, list: ["Monthly", "Daily", "Hourly", "Per Trip"], sample: ["Monthly", "Per Trip"], note: "Monthly / Daily / Hourly / Per Trip." },
  { key: "salary_structure", header: "Salary Structure", width: 20, sample: ["Staff Standard", "Driver Trip Base"], note: "Optional salary structure." },
  { key: "basic_salary", header: "Basic Salary", width: 14, sample: ["35000", "18000"], note: "Numeric amount (>= 0)." },
  { key: "salary_effective_from", header: "Effective From Date", width: 16, sample: ["2026-04-01", "2026-04-10"], note: "YYYY-MM-DD or DD/MM/YYYY." },
  { key: "payment_mode", header: "Payment Mode", width: 16, list: ["Bank Transfer", "Cash", "Other"], sample: ["Bank Transfer", "Bank Transfer"], note: "Bank Transfer / Cash / Other." },
  { key: "payroll_applicable", header: "Payroll Applicable", width: 16, list: ["Yes", "No"], sample: ["Yes", "Yes"], note: "Yes / No." },
  { key: "remarks", header: "Remarks", width: 28, sample: ["", "Long haul licensed driver"], note: "Optional notes." }
];

const clean = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const nullStr = (v, max = 300) => {
  const s = clean(v, max);
  return s === "" ? null : s;
};
const yesNo = (v, def = "No") => {
  const s = clean(v, 10).toLowerCase();
  if (s === "yes" || s === "y" || s === "true" || s === "1") return "Yes";
  if (s === "no" || s === "n" || s === "false" || s === "0") return "No";
  return def;
};
const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
function normalizeDate(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s) return "";
  if (isoDateRe.test(s)) return s;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s;
}
function isValidEmail(val) {
  return !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}
function isValidMobile(val) {
  const digits = String(val || "").replace(/[^\d]/g, "");
  return digits.length >= 10 && digits.length <= 15;
}
function maskAadhaar(val) {
  const digits = String(val || "").replace(/\D/g, "");
  if (digits.length < 4) return digits ? "XXXX" : "";
  return `XXXX-XXXX-${digits.slice(-4)}`;
}
function colLetter(n) {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}
function actorName(user) {
  return clean(user?.full_name || user?.username || user?.email || user?.user_id || "system", 120);
}
function sanitizePhotoDataUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (s.length > MAX_PHOTO_DATAURL_LEN) {
    throw Object.assign(new Error("Profile photo must be smaller than 1.5 MB"), { statusCode: 400 });
  }
  const m = s.match(/^data:([a-z0-9/+.-]+);base64,/i);
  if (!m || !ALLOWED_PHOTO_MIME.has(m[1].toLowerCase())) {
    throw Object.assign(new Error("Profile photo must be JPG, PNG, or WEBP"), { statusCode: 400 });
  }
  return s;
}
function sanitizeDocPayload(body) {
  const docType = clean(body.doc_type, 80);
  if (!ALLOWED_DOC_TYPES.has(docType)) {
    throw Object.assign(new Error("Invalid document type"), { statusCode: 400 });
  }
  const fileName = clean(body.file_name, 180).replace(/[\/\\:*?"<>|]/g, "_");
  if (!fileName) {
    throw Object.assign(new Error("File name is required"), { statusCode: 400 });
  }
  const fileData = String(body.file_data ?? "").trim();
  if (!fileData) {
    throw Object.assign(new Error("File content is required"), { statusCode: 400 });
  }
  if (fileData.length > MAX_DOC_DATAURL_LEN) {
    throw Object.assign(new Error("Attachment file must be smaller than 3 MB"), { statusCode: 400 });
  }
  const m = fileData.match(/^data:([a-z0-9/+.-]+);base64,/i);
  const mime = m ? m[1].toLowerCase() : "";
  if (!mime || !ALLOWED_DOC_MIME.has(mime)) {
    throw Object.assign(new Error("Only PDF, JPG, PNG, and WEBP attachments are allowed"), { statusCode: 400 });
  }
  const b64Part = fileData.slice(m[0].length);
  const estSize = Math.floor((b64Part.length * 3) / 4);
  return { docType, fileName, mime, estSize, fileData };
}

function headerKey(text) {
  return clean(text, 100)
    .replace(/\*/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const HEADER_ALIAS = {
  employee_code: "employee_code",
  code: "employee_code",
  emp_code: "employee_code",
  employee_name: "employee_name",
  full_name: "employee_name",
  name: "employee_name",
  father_s_name: "father_name",
  fathers_name: "father_name",
  father_name: "father_name",
  date_of_birth: "date_of_birth",
  dob: "date_of_birth",
  gender: "gender",
  marital_status: "marital_status",
  blood_group: "blood_group",
  department: "department",
  designation: "designation",
  business_unit: "business_unit",
  division: "division",
  branch: "branch_name",
  branch_name: "branch_name",
  location: "location_name",
  location_name: "location_name",
  shift: "shift_name",
  shift_name: "shift_name",
  holiday_calendar: "holiday_calendar",
  employee_type: "employee_type",
  employment_category: "employment_category",
  date_of_joining: "date_of_joining",
  doj: "date_of_joining",
  reporting_manager: "reporting_manager_name",
  reporting_manager_name: "reporting_manager_name",
  work_location: "work_location",
  probation_months: "probation_months",
  probation_period: "probation_months",
  confirmation_date: "confirmation_date",
  employee_status: "status",
  status: "status",
  mobile_number: "mobile_number",
  mobile: "mobile_number",
  alternate_mobile: "alternate_mobile",
  alternate_mobile_number: "alternate_mobile",
  personal_email: "personal_email",
  official_email: "email",
  email: "email",
  emergency_contact_person: "emergency_contact_name",
  emergency_contact_name: "emergency_contact_name",
  emergency_contact_number: "emergency_contact_mobile",
  emergency_contact_mobile: "emergency_contact_mobile",
  emergency_relation: "emergency_contact_relation",
  emergency_contact_relationship: "emergency_contact_relation",
  emergency_contact_relation: "emergency_contact_relation",
  address_type: "address_type",
  address_line_1: "address_line1",
  address_line1: "address_line1",
  address_line_2: "address_line2",
  address_line2: "address_line2",
  country: "country",
  state: "state",
  district: "district",
  city: "city",
  pin_code: "pin_code",
  pincode: "pin_code",
  pan_number: "pan_number",
  pan: "pan_number",
  aadhaar_number: "aadhaar_number",
  aadhaar: "aadhaar_number",
  uan_number: "uan_number",
  uan: "uan_number",
  pf_applicable: "pf_applicable",
  esic_applicable: "esic_applicable",
  esic_number: "esic_number",
  pt_applicable: "pt_applicable",
  professional_tax_applicable: "pt_applicable",
  lwf_applicable: "lwf_applicable",
  labour_welfare_fund_applicable: "lwf_applicable",
  bank_name: "bank_name",
  account_holder_name: "account_holder_name",
  account_number: "account_number",
  ifsc_code: "ifsc_code",
  ifsc: "ifsc_code",
  bank_branch_name: "bank_branch_name",
  account_type: "account_type",
  salary_type: "salary_type",
  salary_structure: "salary_structure",
  basic_salary: "basic_salary",
  effective_from_date: "salary_effective_from",
  salary_effective_from: "salary_effective_from",
  payment_mode: "payment_mode",
  payroll_applicable: "payroll_applicable",
  remarks: "remarks",
  employee_remarks: "remarks"
};

async function ensureSchema(pool) {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.employees (
        employee_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        employee_code VARCHAR(32) NOT NULL,
        employee_name VARCHAR(180) NOT NULL,
        mobile_number VARCHAR(30),
        email VARCHAR(180),
        department VARCHAR(120) NOT NULL DEFAULT '',
        designation VARCHAR(120),
        assigned_branch_id BIGINT,
        status VARCHAR(24) NOT NULL DEFAULT 'Active',
        created_by VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by VARCHAR(120),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_employees_company_code UNIQUE (company_id, employee_code)
      )
    `);
    const alterCols = [
      "ALTER TABLE public.employees ALTER COLUMN status TYPE VARCHAR(24)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS father_name VARCHAR(180)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS date_of_birth DATE",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS gender VARCHAR(20)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS marital_status VARCHAR(20)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS blood_group VARCHAR(10)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS profile_photo TEXT",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS business_unit VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS division VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS location_name VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS shift_name VARCHAR(120)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS holiday_calendar VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS employee_type VARCHAR(40)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS employment_category VARCHAR(40)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS date_of_joining DATE",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS reporting_manager_id BIGINT",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS reporting_manager_name VARCHAR(180)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS work_location VARCHAR(60)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS probation_months INTEGER",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS confirmation_date DATE",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS alternate_mobile VARCHAR(30)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS personal_email VARCHAR(180)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(180)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS emergency_contact_mobile VARCHAR(30)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS emergency_contact_relation VARCHAR(40)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS address_type VARCHAR(20)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS address_line1 VARCHAR(240)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS address_line2 VARCHAR(240)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS country VARCHAR(100)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS state VARCHAR(100)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS district VARCHAR(100)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS city VARCHAR(100)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS pin_code VARCHAR(16)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS pan_number VARCHAR(16)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS aadhaar_number VARCHAR(20)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS uan_number VARCHAR(24)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS pf_applicable VARCHAR(6) DEFAULT 'No'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS esic_applicable VARCHAR(6) DEFAULT 'No'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS esic_number VARCHAR(30)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS pt_applicable VARCHAR(6) DEFAULT 'No'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS lwf_applicable VARCHAR(6) DEFAULT 'No'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS bank_name VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS account_holder_name VARCHAR(180)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS account_number VARCHAR(40)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(20)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS bank_branch_name VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS account_type VARCHAR(30)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS salary_type VARCHAR(30)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS salary_structure VARCHAR(160)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS basic_salary NUMERIC(14,2)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS salary_effective_from DATE",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(60)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS payroll_applicable VARCHAR(6) DEFAULT 'Yes'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS remarks TEXT",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED'",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS approved_by VARCHAR(120)",
      "ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ"
    ];
    for (const sql of alterCols) {
      await pool.query(sql);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.employee_documents (
        doc_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        employee_id BIGINT NOT NULL REFERENCES public.employees(employee_id) ON DELETE CASCADE,
        doc_type VARCHAR(80) NOT NULL,
        file_name VARCHAR(180) NOT NULL,
        mime_type VARCHAR(80) NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        file_data TEXT NOT NULL,
        uploaded_by VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_employee_docs_emp ON public.employee_documents (company_id, employee_id)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.employee_import_batches (
        batch_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        file_name VARCHAR(200) NOT NULL DEFAULT 'employees.xlsx',
        total_rows INTEGER NOT NULL DEFAULT 0,
        inserted_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        import_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
        error_details JSONB NOT NULL DEFAULT '[]'::jsonb,
        imported_by VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_employee_import_batches_co ON public.employee_import_batches (company_id, created_at DESC)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.employee_draft_values (
        draft_id BIGSERIAL PRIMARY KEY,
        company_id BIGINT NOT NULL,
        field_key VARCHAR(60) NOT NULL,
        field_value VARCHAR(240) NOT NULL,
        created_by VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, field_key, field_value)
      )
    `);
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

async function generateNextEmployeeCode(pool, cid) {
  const yr = new Date().getFullYear();
  const prefix = `EMP-${yr}-`;
  const r = await pool.query(
    "SELECT employee_code FROM public.employees WHERE company_id=$1 AND employee_code LIKE $2 ORDER BY employee_code DESC LIMIT 25",
    [cid, prefix + "%"]
  );
  let maxSeq = 0;
  for (const row of r.rows) {
    const m = String(row.employee_code || "").match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

async function safeQuery(pool, sql, params) {
  try {
    const r = await pool.query(sql, params);
    return r.rows || [];
  } catch {
    return [];
  }
}

async function fetchOptions(pool, cid) {
  const [
    departments,
    branches,
    companies,
    managers,
    stdRows,
    draftRows,
    existingRows
  ] = await Promise.all([
    safeQuery(pool, "SELECT department_name AS val FROM public.erp_department_master WHERE company_id=$1 AND status='ACTIVE' ORDER BY department_name LIMIT 300", [cid]),
    safeQuery(pool, "SELECT branch_id, branch_code, branch_name, city, state, is_default FROM public.branch_master WHERE company_id=$1 AND is_active=TRUE ORDER BY is_default DESC, branch_name LIMIT 200", [cid]),
    safeQuery(pool, "SELECT company_id, company_legal_name FROM public.company_master ORDER BY company_legal_name LIMIT 100", []),
    safeQuery(pool, "SELECT employee_id, employee_code, employee_name, department, designation FROM public.employees WHERE company_id=$1 AND COALESCE(status,'Active') NOT ILIKE 'inactive' ORDER BY employee_name LIMIT 400", [cid]),
    safeQuery(pool, "SELECT master_slug, record_name FROM public.erp_std_master_records WHERE company_id=$1 AND status<>'INACTIVE' AND master_slug = ANY($2::text[]) ORDER BY record_name LIMIT 2500", [
      cid,
      ["business_unit", "division", "designation", "shift", "holiday_calendar", "location", "country", "state", "district", "city", "pin_code", "bank_master", "payment_mode", "salary_structure"]
    ]),
    safeQuery(pool, "SELECT field_key, field_value FROM public.employee_draft_values WHERE company_id=$1 ORDER BY field_value", [cid]),
    safeQuery(pool, "SELECT DISTINCT department, designation, business_unit, division, location_name, shift_name, holiday_calendar, country, state, district, city, pin_code, bank_name, salary_structure, payment_mode FROM public.employees WHERE company_id=$1 LIMIT 300", [cid])
  ]);

  const bySlug = {};
  for (const r of stdRows) {
    if (!bySlug[r.master_slug]) bySlug[r.master_slug] = new Set();
    if (r.record_name) bySlug[r.master_slug].add(String(r.record_name));
  }

  const drafts = {};
  for (const r of draftRows) {
    if (!drafts[r.field_key]) drafts[r.field_key] = new Set();
    if (r.field_value) drafts[r.field_key].add(String(r.field_value));
  }

  const mergeList = (base, extraArrays) => {
    const set = new Set();
    for (const v of base) if (v) set.add(String(v));
    for (const arr of extraArrays) {
      if (!arr) continue;
      for (const v of arr) if (v) set.add(String(v));
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  };

  const fromExisting = (key) => existingRows.map((x) => x[key]).filter(Boolean);

  return {
    departments: mergeList(departments.map((d) => d.val), [drafts.department, fromExisting("department")]),
    designations: mergeList([], [bySlug.designation, drafts.designation, fromExisting("designation")]),
    business_units: mergeList([], [bySlug.business_unit, drafts.business_unit, fromExisting("business_unit")]),
    divisions: mergeList([], [bySlug.division, drafts.division, fromExisting("division")]),
    locations: mergeList([], [bySlug.location, drafts.location_name, fromExisting("location_name")]),
    shifts: mergeList(["General Shift", "Morning Shift", "Evening Shift", "Night Shift"], [bySlug.shift, drafts.shift_name, fromExisting("shift_name")]),
    holiday_calendars: mergeList([], [bySlug.holiday_calendar, drafts.holiday_calendar, fromExisting("holiday_calendar")]),
    countries: mergeList(["India"], [bySlug.country, drafts.country, fromExisting("country")]),
    states: mergeList([
      "Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa", "Gujarat",
      "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
      "Maharashtra", "Odisha", "Punjab", "Rajasthan", "Tamil Nadu", "Telangana",
      "Uttar Pradesh", "Uttarakhand", "West Bengal"
    ], [bySlug.state, drafts.state, fromExisting("state")]),
    districts: mergeList([], [bySlug.district, drafts.district, fromExisting("district")]),
    cities: mergeList([], [bySlug.city, drafts.city, fromExisting("city")]),
    pin_codes: mergeList([], [bySlug.pin_code, drafts.pin_code, fromExisting("pin_code")]),
    banks: mergeList([
      "State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank",
      "Punjab National Bank", "Bank of Baroda", "Canara Bank", "Union Bank of India", "IndusInd Bank"
    ], [bySlug.bank_master, drafts.bank_name, fromExisting("bank_name")]),
    payment_modes: mergeList(["Bank Transfer", "Cash", "Other"], [bySlug.payment_mode, drafts.payment_mode, fromExisting("payment_mode")]),
    salary_structures: mergeList([], [bySlug.salary_structure, drafts.salary_structure, fromExisting("salary_structure")]),
    branches: branches.map((b) => ({
      branch_id: Number(b.branch_id),
      branch_code: b.branch_code || "",
      branch_name: b.branch_name || "",
      label: [b.branch_code, b.branch_name, b.city].filter(Boolean).join(" · ") + (b.is_default ? " (HO)" : "")
    })),
    companies: companies.map((c) => ({
      company_id: Number(c.company_id),
      company_legal_name: c.company_legal_name || ""
    })),
    managers: managers.map((m) => ({
      employee_id: Number(m.employee_id),
      employee_code: m.employee_code || "",
      employee_name: m.employee_name || "",
      department: m.department || "",
      designation: m.designation || "",
      label: `${m.employee_name}${m.employee_code ? ` (${m.employee_code})` : ""}`
    }))
  };
}

function validateAndNormalizeEmployee(raw, opts = {}) {
  const isDraft = Boolean(opts.isDraft);
  const errors = [];

  let employee_code = clean(raw.employee_code, 32).toUpperCase();
  const employee_name = clean(raw.employee_name, 180);
  const department = clean(raw.department, 120);
  const designation = clean(raw.designation, 120);
  const mobile_number = clean(raw.mobile_number, 30);
  const date_of_joining = normalizeDate(raw.date_of_joining);
  const date_of_birth = normalizeDate(raw.date_of_birth);
  const confirmation_date = normalizeDate(raw.confirmation_date);
  const salary_effective_from = normalizeDate(raw.salary_effective_from);

  if (!employee_name) errors.push("Employee Name is required");
  if (!isDraft) {
    if (!employee_code && !opts.allowAutoCode) errors.push("Employee Code is required");
    if (!department) errors.push("Department is required");
    if (!designation) errors.push("Designation is required");
    if (!date_of_joining) errors.push("Date of Joining is required");
    if (!mobile_number) errors.push("Mobile Number is required");
  }
  if (employee_code && !/^[A-Z0-9][A-Z0-9._\/-]{1,31}$/.test(employee_code)) {
    errors.push("Employee Code: use 2–32 letters, numbers, dot, slash, underscore or hyphen");
  }
  if (mobile_number && !isValidMobile(mobile_number)) {
    errors.push("Mobile Number must have 10–15 digits");
  }
  const alternate_mobile = clean(raw.alternate_mobile, 30);
  if (alternate_mobile && !isValidMobile(alternate_mobile)) {
    errors.push("Alternate Mobile must have 10–15 digits");
  }
  const emergency_contact_mobile = clean(raw.emergency_contact_mobile, 30);
  if (emergency_contact_mobile && !isValidMobile(emergency_contact_mobile)) {
    errors.push("Emergency Contact Number must have 10–15 digits");
  }
  const email = clean(raw.email, 180);
  if (email && !isValidEmail(email)) errors.push("Official Email format is invalid");
  const personal_email = clean(raw.personal_email, 180);
  if (personal_email && !isValidEmail(personal_email)) errors.push("Personal Email format is invalid");

  if (date_of_birth && !isoDateRe.test(date_of_birth)) errors.push("Date of Birth must be YYYY-MM-DD");
  if (date_of_joining && !isoDateRe.test(date_of_joining)) errors.push("Date of Joining must be YYYY-MM-DD");
  if (confirmation_date && !isoDateRe.test(confirmation_date)) errors.push("Confirmation Date must be YYYY-MM-DD");
  if (salary_effective_from && !isoDateRe.test(salary_effective_from)) errors.push("Effective From Date must be YYYY-MM-DD");

  const pan_number = clean(raw.pan_number, 16).toUpperCase();
  if (pan_number && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan_number)) {
    errors.push("PAN Number format should be like ABCDE1234F");
  }
  const aadhaar_number = clean(raw.aadhaar_number, 20).replace(/\s+/g, "");
  if (aadhaar_number && !/^\d{12}$/.test(aadhaar_number)) {
    errors.push("Aadhaar Number must be 12 digits");
  }
  const pin_code = clean(raw.pin_code, 16);
  if (pin_code && !/^\d{6}$/.test(pin_code)) {
    errors.push("PIN Code should be 6 digits");
  }
  const ifsc_code = clean(raw.ifsc_code, 20).toUpperCase();
  if (ifsc_code && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc_code)) {
    errors.push("IFSC Code format should be like HDFC0000123");
  }

  let probation_months = null;
  if (raw.probation_months !== "" && raw.probation_months !== null && raw.probation_months !== undefined) {
    const pm = Number(raw.probation_months);
    if (!Number.isFinite(pm) || pm < 0 || pm > 60) {
      errors.push("Probation Period must be between 0 and 60 months");
    } else {
      probation_months = Math.trunc(pm);
    }
  }

  let basic_salary = null;
  if (raw.basic_salary !== "" && raw.basic_salary !== null && raw.basic_salary !== undefined) {
    const bs = Number(String(raw.basic_salary).replace(/,/g, ""));
    if (!Number.isFinite(bs) || bs < 0) {
      errors.push("Basic Salary must be a valid non-negative number");
    } else {
      basic_salary = Number(bs.toFixed(2));
    }
  }

  const statusInput = clean(raw.status, 24);
  const status = ALLOWED_STATUSES.has(statusInput) ? statusInput : "Active";

  const approvalInput = clean(raw.approval_status, 20).toUpperCase();
  const approval_status = isDraft ? "DRAFT" : (ALLOWED_APPROVAL.has(approvalInput) ? approvalInput : "APPROVED");

  const assigned_branch_id = Number(raw.assigned_branch_id);
  const reporting_manager_id = Number(raw.reporting_manager_id);

  let profile_photo = undefined;
  if (Object.prototype.hasOwnProperty.call(raw, "profile_photo")) {
    profile_photo = sanitizePhotoDataUrl(raw.profile_photo);
  }

  return {
    errors,
    data: {
      employee_code,
      employee_name,
      father_name: nullStr(raw.father_name, 180),
      date_of_birth: date_of_birth || null,
      gender: nullStr(raw.gender, 20),
      marital_status: nullStr(raw.marital_status, 20),
      blood_group: nullStr(raw.blood_group, 10),
      profile_photo,
      department: department || "",
      designation: nullStr(designation, 120),
      business_unit: nullStr(raw.business_unit, 160),
      division: nullStr(raw.division, 160),
      assigned_branch_id: Number.isSafeInteger(assigned_branch_id) && assigned_branch_id > 0 ? assigned_branch_id : null,
      location_name: nullStr(raw.location_name, 160),
      shift_name: nullStr(raw.shift_name, 120),
      holiday_calendar: nullStr(raw.holiday_calendar, 160),
      employee_type: nullStr(raw.employee_type, 40),
      employment_category: nullStr(raw.employment_category, 40),
      date_of_joining: date_of_joining || null,
      reporting_manager_id: Number.isSafeInteger(reporting_manager_id) && reporting_manager_id > 0 ? reporting_manager_id : null,
      reporting_manager_name: nullStr(raw.reporting_manager_name, 180),
      work_location: nullStr(raw.work_location, 60),
      probation_months,
      confirmation_date: confirmation_date || null,
      status,
      mobile_number: nullStr(mobile_number, 30),
      alternate_mobile: nullStr(alternate_mobile, 30),
      personal_email: nullStr(personal_email, 180),
      email: nullStr(email, 180),
      emergency_contact_name: nullStr(raw.emergency_contact_name, 180),
      emergency_contact_mobile: nullStr(emergency_contact_mobile, 30),
      emergency_contact_relation: nullStr(raw.emergency_contact_relation, 40),
      address_type: nullStr(raw.address_type, 20) || "Present",
      address_line1: nullStr(raw.address_line1, 240),
      address_line2: nullStr(raw.address_line2, 240),
      country: nullStr(raw.country, 100) || "India",
      state: nullStr(raw.state, 100),
      district: nullStr(raw.district, 100),
      city: nullStr(raw.city, 100),
      pin_code: nullStr(pin_code, 16),
      pan_number: nullStr(pan_number, 16),
      aadhaar_number: nullStr(aadhaar_number, 20),
      uan_number: nullStr(raw.uan_number, 24),
      pf_applicable: yesNo(raw.pf_applicable, "No"),
      esic_applicable: yesNo(raw.esic_applicable, "No"),
      esic_number: nullStr(raw.esic_number, 30),
      pt_applicable: yesNo(raw.pt_applicable, "No"),
      lwf_applicable: yesNo(raw.lwf_applicable, "No"),
      bank_name: nullStr(raw.bank_name, 160),
      account_holder_name: nullStr(raw.account_holder_name, 180),
      account_number: nullStr(raw.account_number, 40),
      ifsc_code: nullStr(ifsc_code, 20),
      bank_branch_name: nullStr(raw.bank_branch_name, 160),
      account_type: nullStr(raw.account_type, 30),
      salary_type: nullStr(raw.salary_type, 30),
      salary_structure: nullStr(raw.salary_structure, 160),
      basic_salary,
      salary_effective_from: salary_effective_from || null,
      payment_mode: nullStr(raw.payment_mode, 60),
      payroll_applicable: yesNo(raw.payroll_applicable, "Yes"),
      remarks: nullStr(raw.remarks, 2000),
      approval_status
    }
  };
}

function formatDateCell(v) {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function serializeListRow(r) {
  return {
    employee_id: Number(r.employee_id),
    employee_code: r.employee_code || "",
    employee_name: r.employee_name || "",
    department: r.department || "",
    designation: r.designation || "",
    business_unit: r.business_unit || "",
    division: r.division || "",
    assigned_branch_id: r.assigned_branch_id ? Number(r.assigned_branch_id) : null,
    branch_name: r.branch_name || "",
    location_name: r.location_name || "",
    shift_name: r.shift_name || "",
    holiday_calendar: r.holiday_calendar || "",
    employee_type: r.employee_type || "",
    employment_category: r.employment_category || "",
    date_of_joining: formatDateCell(r.date_of_joining),
    mobile_number: r.mobile_number || "",
    email: r.email || "",
    aadhaar_masked: maskAadhaar(r.aadhaar_number),
    status: r.status || "Active",
    approval_status: r.approval_status || "APPROVED",
    doc_count: Number(r.doc_count || 0),
    created_at: r.created_at,
    updated_at: r.updated_at
  };
}

function serializeFullRow(r) {
  return {
    ...r,
    employee_id: Number(r.employee_id),
    assigned_branch_id: r.assigned_branch_id ? Number(r.assigned_branch_id) : null,
    reporting_manager_id: r.reporting_manager_id ? Number(r.reporting_manager_id) : null,
    date_of_birth: formatDateCell(r.date_of_birth),
    date_of_joining: formatDateCell(r.date_of_joining),
    confirmation_date: formatDateCell(r.confirmation_date),
    salary_effective_from: formatDateCell(r.salary_effective_from),
    aadhaar_masked: maskAadhaar(r.aadhaar_number),
    basic_salary: r.basic_salary === null || r.basic_salary === undefined ? "" : Number(r.basic_salary),
    probation_months: r.probation_months === null || r.probation_months === undefined ? "" : Number(r.probation_months),
    approval_status: r.approval_status || "APPROVED"
  };
}

async function sendWorkbook(res, filename, wb) {
  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function buildTemplateWorkbook(includeSamples, options) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA LOGISTICS ERP";
  wb.created = new Date();

  // Sheet 1: Instructions
  const inst = wb.addWorksheet("Instructions");
  inst.columns = [
    { header: "Column Header", key: "header", width: 28 },
    { header: "Required", key: "req", width: 12 },
    { header: "Allowed / Guidance", key: "note", width: 52 }
  ];
  inst.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  inst.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  EXCEL_COLUMNS.forEach((c) => {
    inst.addRow({ header: c.header, req: c.required ? "YES (*)" : "Optional", note: c.note || "" });
  });
  inst.views = [{ state: "frozen", ySplit: 1 }];

  // Hidden Lists sheet for long dropdown validations
  const listSheet = wb.addWorksheet("Lists");
  listSheet.state = "veryHidden";
  const listMap = {};
  const addList = (key, values) => {
    const vals = [...new Set((values || []).map((x) => clean(x, 120)).filter(Boolean))].slice(0, 200);
    if (!vals.length) return;
    const colIdx = Object.keys(listMap).length + 1;
    vals.forEach((v, i) => {
      listSheet.getCell(i + 1, colIdx).value = v;
    });
    const L = colLetter(colIdx);
    listMap[key] = `Lists!$${L}$1:$${L}$${vals.length}`;
  };
  if (options) {
    addList("department", options.departments);
    addList("designation", options.designations);
    addList("business_unit", options.business_units);
    addList("division", options.divisions);
    addList("shift_name", options.shifts);
    addList("holiday_calendar", options.holiday_calendars);
    addList("state", options.states);
    addList("bank_name", options.banks);
    addList("payment_mode", options.payment_modes);
  }

  // Sheet 2: Employees_Upload
  const ws = wb.addWorksheet("Employees_Upload");
  ws.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const hdr = ws.getRow(1);
  hdr.height = 24;
  hdr.eachCell((cell, colNum) => {
    const col = EXCEL_COLUMNS[colNum - 1];
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col?.required ? "FF193247" : "FF334155" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF0F2130" } } };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(EXCEL_COLUMNS.length)}1` };

  if (includeSamples) {
    for (let s = 0; s < 2; s++) {
      const rowObj = {};
      EXCEL_COLUMNS.forEach((c) => {
        rowObj[c.key] = Array.isArray(c.sample) ? (c.sample[s] ?? "") : "";
      });
      ws.addRow(rowObj);
    }
  }

  // Apply data validations to rows 2..501
  EXCEL_COLUMNS.forEach((c, idx) => {
    const L = colLetter(idx + 1);
    const formula = c.list
      ? `"${c.list.join(",")}"`
      : (listMap[c.key] ? listMap[c.key] : null);
    if (!formula) return;
    ws.dataValidations.add(`${L}2:${L}501`, {
      type: "list",
      allowBlank: !c.required,
      formulae: [formula],
      showErrorMessage: false
    });
  });

  return wb;
}

async function buildExportWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Employees_Register");
  const cols = [
    { key: "employee_id", header: "Employee ID", width: 12 },
    ...EXCEL_COLUMNS.map((c) => ({ key: c.key, header: c.header.replace(" *", ""), width: c.width })),
    { key: "approval_status", header: "Approval Status", width: 16 },
    { key: "approved_by", header: "Approved By", width: 16 },
    { key: "created_by", header: "Created By", width: 16 },
    { key: "created_at", header: "Created Date", width: 18 },
    { key: "updated_by", header: "Updated By", width: 16 },
    { key: "updated_at", header: "Updated Date", width: 18 }
  ];
  ws.columns = cols;
  const hdr = ws.getRow(1);
  hdr.height = 24;
  hdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `${colLetter(cols.length)}1` };

  for (const r of rows) {
    const out = {};
    cols.forEach((c) => {
      if (c.key === "aadhaar_number") {
        out[c.key] = maskAadhaar(r.aadhaar_number);
      } else if (c.key === "date_of_birth" || c.key === "date_of_joining" || c.key === "confirmation_date" || c.key === "salary_effective_from") {
        out[c.key] = formatDateCell(r[c.key]);
      } else if (c.key === "created_at" || c.key === "updated_at") {
        out[c.key] = r[c.key] ? new Date(r[c.key]).toISOString().slice(0, 19).replace("T", " ") : "";
      } else {
        out[c.key] = r[c.key] ?? "";
      }
    });
    ws.addRow(out);
  }
  return wb;
}

async function buildErrorReportWorkbook(errors) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Import_Errors");
  ws.columns = [
    { key: "row", header: "Excel Row #", width: 13 },
    { key: "employee_code", header: "Employee Code", width: 18 },
    { key: "employee_name", header: "Employee Name", width: 24 },
    { key: "messages", header: "Error Details", width: 65 }
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  (errors || []).forEach((e) => {
    ws.addRow({
      row: e.row || "",
      employee_code: e.employee_code || "",
      employee_name: e.employee_name || "",
      messages: Array.isArray(e.messages) ? e.messages.join("; ") : String(e.message || "")
    });
  });
  return wb;
}

async function parseExcelBase64(workbookBase64, pool, cid) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(String(workbookBase64 || ""), "base64"));
  const ws = wb.getWorksheet("Employees_Upload") || wb.worksheets.find((s) => s.name !== "Instructions" && s.state !== "veryHidden") || wb.worksheets[0];
  if (!ws) throw Object.assign(new Error("Excel workbook has no data worksheet"), { statusCode: 400 });

  const headerMap = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, colNum) => {
    const k = headerKey(cell.text || cell.value);
    const mapped = HEADER_ALIAS[k];
    if (mapped) headerMap[colNum] = mapped;
  });

  if (!Object.values(headerMap).includes("employee_name")) {
    throw Object.assign(new Error("Missing 'Employee Name' column in header row. Please use the provided template."), { statusCode: 400 });
  }

  // Build branch name lookup map
  const branches = await safeQuery(pool, "SELECT branch_id, branch_code, branch_name FROM public.branch_master WHERE company_id=$1", [cid]);
  const branchByName = new Map();
  for (const b of branches) {
    if (b.branch_name) branchByName.set(clean(b.branch_name, 120).toLowerCase(), Number(b.branch_id));
    if (b.branch_code) branchByName.set(clean(b.branch_code, 60).toLowerCase(), Number(b.branch_id));
  }

  const validRows = [];
  const errors = [];
  const seenCodes = new Set();

  const rowCount = ws.rowCount;
  if (rowCount > 1002) {
    throw Object.assign(new Error("Maximum 1000 rows allowed per Excel upload"), { statusCode: 400 });
  }

  for (let r = 2; r <= rowCount; r++) {
    const row = ws.getRow(r);
    const raw = {};
    let hasAny = false;
    for (const [colNumStr, key] of Object.entries(headerMap)) {
      const cell = row.getCell(Number(colNumStr));
      let val = cell.value;
      if (val && typeof val === "object" && !(val instanceof Date)) {
        val = val.text || val.result || (Array.isArray(val.richText) ? val.richText.map((x) => x.text).join("") : "");
      }
      const str = val instanceof Date ? val.toISOString().slice(0, 10) : clean(val, 400);
      if (str) hasAny = true;
      raw[key] = str;
    }
    if (!hasAny) continue;

    if (raw.branch_name) {
      const matched = branchByName.get(raw.branch_name.toLowerCase());
      if (matched) raw.assigned_branch_id = matched;
    }

    const resVal = validateAndNormalizeEmployee(raw, { isDraft: false, allowAutoCode: true });
    const rowErrs = [...resVal.errors];

    if (resVal.data.employee_code) {
      if (seenCodes.has(resVal.data.employee_code)) {
        rowErrs.push(`Duplicate Employee Code '${resVal.data.employee_code}' inside this file`);
      } else {
        seenCodes.add(resVal.data.employee_code);
      }
    }

    if (rowErrs.length) {
      errors.push({
        row: r,
        employee_code: raw.employee_code || "",
        employee_name: raw.employee_name || "",
        messages: rowErrs
      });
    } else {
      validRows.push({ row: r, ...resVal.data });
    }
  }

  return {
    totalRows: validRows.length + errors.length,
    validCount: validRows.length,
    errorCount: errors.length,
    validRows,
    errors
  };
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId, securityEngine } = ctx;
  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 403, "SELECT AN AUTHORISED COMPANY FIRST");

  // Enforce superadmin OR HRA_EMPLOYEE permission
  const isSuper = user?.is_super_admin === true;
  if (!isSuper) {
    let allowed = false;
    try {
      if (securityEngine && typeof securityEngine.hasPermission === "function") {
        const permAction = req.method === "GET" ? "VIEW" : "EDIT";
        allowed = await securityEngine.hasPermission(pool, user, cid, "HRA_EMPLOYEE", permAction);
      }
    } catch {
      allowed = false;
    }
    if (!allowed) return deny(res, 403, "ACCESS DENIED: EMPLOYEE MASTER PERMISSION REQUIRED");
  }

  try {
    await ensureSchema(pool);
    const urlObj = new URL(req.url, "http://localhost");
    const sub = urlPath.replace(/^\/api\/emp-master\/?/, "").replace(/\/+$/, "");

    // ==================== GET ====================
    if (req.method === "GET") {
      if (sub === "options") {
        const options = await fetchOptions(pool, cid);
        return sendJson(res, 200, { success: true, options });
      }

      if (sub === "next-code") {
        const code = await generateNextEmployeeCode(pool, cid);
        return sendJson(res, 200, { success: true, employee_code: code });
      }

      if (sub === "import-history") {
        const r = await pool.query(
          "SELECT batch_id, file_name, total_rows, inserted_count, updated_count, error_count, import_status, error_details, imported_by, created_at FROM public.employee_import_batches WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100",
          [cid]
        );
        return sendJson(res, 200, { success: true, rows: r.rows });
      }

      if (sub === "excel/template" || sub === "excel/sample") {
        const options = await fetchOptions(pool, cid);
        const isSample = sub === "excel/sample";
        const wb = await buildTemplateWorkbook(isSample, options);
        return await sendWorkbook(res, isSample ? "Employee_Master_Sample.xlsx" : "Employee_Master_Template.xlsx", wb);
      }

      if (sub === "excel/export") {
        const q = clean(urlObj.searchParams.get("q"), 120);
        const status = clean(urlObj.searchParams.get("status"), 24);
        const approval = clean(urlObj.searchParams.get("approval"), 20).toUpperCase();
        const dept = clean(urlObj.searchParams.get("dept"), 120);
        const r = await pool.query(
          `SELECT e.*, b.branch_name
           FROM public.employees e
           LEFT JOIN public.branch_master b ON b.branch_id = e.assigned_branch_id AND b.company_id = e.company_id
           WHERE e.company_id = $1
             AND ($2 = '' OR e.employee_code ILIKE '%'||$2||'%' OR e.employee_name ILIKE '%'||$2||'%' OR COALESCE(e.mobile_number,'') ILIKE '%'||$2||'%' OR COALESCE(e.department,'') ILIKE '%'||$2||'%' OR COALESCE(e.designation,'') ILIKE '%'||$2||'%')
             AND ($3 = '' OR e.status = $3)
             AND ($4 = '' OR COALESCE(e.approval_status,'APPROVED') = $4)
             AND ($5 = '' OR e.department = $5)
           ORDER BY e.employee_name, e.employee_code`,
          [cid, q, status, approval, dept]
        );
        const wb = await buildExportWorkbook(r.rows);
        return await sendWorkbook(res, "Employee_Master_Register.xlsx", wb);
      }

      // Download a single employee document: /api/emp-master/:id/documents/:docId
      const docMatch = sub.match(/^(\d+)\/documents\/(\d+)$/);
      if (docMatch) {
        const empId = Number(docMatch[1]);
        const docId = Number(docMatch[2]);
        const r = await pool.query(
          "SELECT doc_type, file_name, mime_type, file_data FROM public.employee_documents WHERE company_id=$1 AND employee_id=$2 AND doc_id=$3",
          [cid, empId, docId]
        );
        if (!r.rowCount) return deny(res, 404, "Document not found");
        const doc = r.rows[0];
        const m = String(doc.file_data || "").match(/^data:([^;]+);base64,(.+)$/s);
        if (!m) return deny(res, 500, "Corrupt document data");
        const buf = Buffer.from(m[2], "base64");
        res.writeHead(200, {
          "Content-Type": doc.mime_type || m[1] || "application/octet-stream",
          "Content-Disposition": `attachment; filename="${clean(doc.file_name, 160).replace(/[^A-Za-z0-9._-]/g, "_")}"`,
          "Content-Length": buf.length,
          "Cache-Control": "no-store"
        });
        return res.end(buf);
      }

      // Single employee details: /api/emp-master/:id
      const idMatch = sub.match(/^(\d+)$/);
      if (idMatch) {
        const empId = Number(idMatch[1]);
        const r = await pool.query(
          `SELECT e.*, b.branch_name, b.branch_code
           FROM public.employees e
           LEFT JOIN public.branch_master b ON b.branch_id = e.assigned_branch_id AND b.company_id = e.company_id
           WHERE e.company_id = $1 AND e.employee_id = $2`,
          [cid, empId]
        );
        if (!r.rowCount) return deny(res, 404, "Employee not found");
        const docs = await pool.query(
          "SELECT doc_id, doc_type, file_name, mime_type, file_size, uploaded_by, created_at FROM public.employee_documents WHERE company_id=$1 AND employee_id=$2 ORDER BY created_at DESC",
          [cid, empId]
        );
        return sendJson(res, 200, {
          success: true,
          employee: serializeFullRow(r.rows[0]),
          documents: docs.rows
        });
      }

      // List employees
      const q = clean(urlObj.searchParams.get("q"), 120);
      const status = clean(urlObj.searchParams.get("status"), 24);
      const approval = clean(urlObj.searchParams.get("approval"), 20).toUpperCase();
      const dept = clean(urlObj.searchParams.get("dept"), 120);
      const r = await pool.query(
        `SELECT e.employee_id, e.employee_code, e.employee_name, e.department, e.designation,
                e.business_unit, e.division, e.assigned_branch_id, b.branch_name, e.location_name,
                e.shift_name, e.holiday_calendar, e.employee_type, e.employment_category,
                e.date_of_joining, e.mobile_number, e.email, e.aadhaar_number,
                e.status, COALESCE(e.approval_status, 'APPROVED') AS approval_status,
                e.created_at, e.updated_at,
                (SELECT COUNT(*) FROM public.employee_documents d WHERE d.company_id=e.company_id AND d.employee_id=e.employee_id) AS doc_count
         FROM public.employees e
         LEFT JOIN public.branch_master b ON b.branch_id = e.assigned_branch_id AND b.company_id = e.company_id
         WHERE e.company_id = $1
           AND ($2 = '' OR e.employee_code ILIKE '%'||$2||'%' OR e.employee_name ILIKE '%'||$2||'%' OR COALESCE(e.mobile_number,'') ILIKE '%'||$2||'%' OR COALESCE(e.department,'') ILIKE '%'||$2||'%' OR COALESCE(e.designation,'') ILIKE '%'||$2||'%' OR COALESCE(e.business_unit,'') ILIKE '%'||$2||'%')
           AND ($3 = '' OR e.status = $3)
           AND ($4 = '' OR COALESCE(e.approval_status,'APPROVED') = $4)
           AND ($5 = '' OR e.department = $5)
         ORDER BY e.employee_name, e.employee_code`,
        [cid, q, status, approval, dept]
      );
      return sendJson(res, 200, { success: true, rows: r.rows.map(serializeListRow) });
    }

    // ==================== POST ====================
    if (req.method === "POST") {
      const body = await readBody(req, 12 * 1024 * 1024);
      const actor = actorName(user);

      if (sub === "draft-value") {
        const fieldKey = clean(body.field_key, 60);
        const fieldVal = clean(body.field_value, 240);
        if (!DRAFT_FIELDS.has(fieldKey) || !fieldVal) {
          return deny(res, 400, "Invalid draft option value");
        }
        await pool.query(
          "INSERT INTO public.employee_draft_values(company_id, field_key, field_value, created_by) VALUES($1,$2,$3,$4) ON CONFLICT(company_id, field_key, field_value) DO NOTHING",
          [cid, fieldKey, fieldVal, actor]
        );
        return sendJson(res, 200, { success: true, field_key: fieldKey, field_value: fieldVal });
      }

      if (sub === "excel/parse") {
        if (!body.workbookBase64) return deny(res, 400, "Excel file data is required");
        const parsed = await parseExcelBase64(body.workbookBase64, pool, cid);
        return sendJson(res, 200, { success: true, ...parsed });
      }

      if (sub === "excel/error-report") {
        const errs = Array.isArray(body.errors) ? body.errors : [];
        const wb = await buildErrorReportWorkbook(errs);
        return await sendWorkbook(res, "Employee_Import_Errors.xlsx", wb);
      }

      if (sub === "excel/import") {
        const fileName = clean(body.file_name || "employees.xlsx", 200);
        const targetApproval = ALLOWED_APPROVAL.has(clean(body.approval_status, 20).toUpperCase())
          ? clean(body.approval_status, 20).toUpperCase()
          : "DRAFT";
        let validRows = Array.isArray(body.rows) ? body.rows : [];
        let parseErrors = Array.isArray(body.errors) ? body.errors : [];

        if (body.workbookBase64 && !validRows.length) {
          const parsed = await parseExcelBase64(body.workbookBase64, pool, cid);
          validRows = parsed.validRows;
          parseErrors = parsed.errors;
        }
        if (!validRows.length && !parseErrors.length) {
          return deny(res, 400, "No employee rows found to import");
        }
        if (validRows.length > 1000) {
          return deny(res, 400, "Maximum 1000 rows can be imported at once");
        }

        let inserted = 0;
        let updated = 0;
        const runtimeErrors = [...parseErrors];

        for (let i = 0; i < validRows.length; i++) {
          const raw = validRows[i];
          const resVal = validateAndNormalizeEmployee(raw, { isDraft: targetApproval === "DRAFT", allowAutoCode: true });
          if (resVal.errors.length) {
            runtimeErrors.push({
              row: raw.row || i + 2,
              employee_code: raw.employee_code || "",
              employee_name: raw.employee_name || "",
              messages: resVal.errors
            });
            continue;
          }
          const d = resVal.data;
          if (!d.employee_code) d.employee_code = await generateNextEmployeeCode(pool, cid);
          d.approval_status = targetApproval;

          try {
            const up = await pool.query(
              `INSERT INTO public.employees (
                company_id, employee_code, employee_name, father_name, date_of_birth, gender, marital_status, blood_group,
                department, designation, business_unit, division, assigned_branch_id, location_name, shift_name, holiday_calendar,
                employee_type, employment_category, date_of_joining, reporting_manager_name, work_location,
                probation_months, confirmation_date, status,
                mobile_number, alternate_mobile, personal_email, email,
                emergency_contact_name, emergency_contact_mobile, emergency_contact_relation,
                address_type, address_line1, address_line2, country, state, district, city, pin_code,
                pan_number, aadhaar_number, uan_number, pf_applicable, esic_applicable, esic_number, pt_applicable, lwf_applicable,
                bank_name, account_holder_name, account_number, ifsc_code, bank_branch_name, account_type,
                salary_type, salary_structure, basic_salary, salary_effective_from, payment_mode, payroll_applicable,
                remarks, approval_status, created_by, updated_by, approved_by, approved_at
              ) VALUES (
                $1,$2,$3,$4,$5,$6,$7,$8,
                $9,$10,$11,$12,$13,$14,$15,$16,
                $17,$18,$19,$20,$21,
                $22,$23,$24,
                $25,$26,$27,$28,
                $29,$30,$31,
                $32,$33,$34,$35,$36,$37,$38,$39,
                $40,$41,$42,$43,$44,$45,$46,$47,
                $48,$49,$50,$51,$52,$53,
                $54,$55,$56,$57,$58,$59,
                $60,$61,$62,$62,$63,$64
              )
              ON CONFLICT (company_id, employee_code) DO UPDATE SET
                employee_name=EXCLUDED.employee_name, father_name=EXCLUDED.father_name, date_of_birth=EXCLUDED.date_of_birth,
                gender=EXCLUDED.gender, marital_status=EXCLUDED.marital_status, blood_group=EXCLUDED.blood_group,
                department=EXCLUDED.department, designation=EXCLUDED.designation, business_unit=EXCLUDED.business_unit,
                division=EXCLUDED.division, assigned_branch_id=COALESCE(EXCLUDED.assigned_branch_id, public.employees.assigned_branch_id),
                location_name=EXCLUDED.location_name, shift_name=EXCLUDED.shift_name, holiday_calendar=EXCLUDED.holiday_calendar,
                employee_type=EXCLUDED.employee_type, employment_category=EXCLUDED.employment_category,
                date_of_joining=EXCLUDED.date_of_joining, reporting_manager_name=EXCLUDED.reporting_manager_name,
                work_location=EXCLUDED.work_location, probation_months=EXCLUDED.probation_months,
                confirmation_date=EXCLUDED.confirmation_date, status=EXCLUDED.status,
                mobile_number=EXCLUDED.mobile_number, alternate_mobile=EXCLUDED.alternate_mobile,
                personal_email=EXCLUDED.personal_email, email=EXCLUDED.email,
                emergency_contact_name=EXCLUDED.emergency_contact_name, emergency_contact_mobile=EXCLUDED.emergency_contact_mobile,
                emergency_contact_relation=EXCLUDED.emergency_contact_relation,
                address_type=EXCLUDED.address_type, address_line1=EXCLUDED.address_line1, address_line2=EXCLUDED.address_line2,
                country=EXCLUDED.country, state=EXCLUDED.state, district=EXCLUDED.district, city=EXCLUDED.city, pin_code=EXCLUDED.pin_code,
                pan_number=EXCLUDED.pan_number, aadhaar_number=COALESCE(EXCLUDED.aadhaar_number, public.employees.aadhaar_number),
                uan_number=EXCLUDED.uan_number, pf_applicable=EXCLUDED.pf_applicable, esic_applicable=EXCLUDED.esic_applicable,
                esic_number=EXCLUDED.esic_number, pt_applicable=EXCLUDED.pt_applicable, lwf_applicable=EXCLUDED.lwf_applicable,
                bank_name=EXCLUDED.bank_name, account_holder_name=EXCLUDED.account_holder_name,
                account_number=EXCLUDED.account_number, ifsc_code=EXCLUDED.ifsc_code,
                bank_branch_name=EXCLUDED.bank_branch_name, account_type=EXCLUDED.account_type,
                salary_type=EXCLUDED.salary_type, salary_structure=EXCLUDED.salary_structure,
                basic_salary=EXCLUDED.basic_salary, salary_effective_from=EXCLUDED.salary_effective_from,
                payment_mode=EXCLUDED.payment_mode, payroll_applicable=EXCLUDED.payroll_applicable,
                remarks=EXCLUDED.remarks, approval_status=EXCLUDED.approval_status,
                updated_by=EXCLUDED.updated_by, updated_at=NOW()
              RETURNING (xmax = 0) AS inserted`,
              [
                cid, d.employee_code, d.employee_name, d.father_name, d.date_of_birth, d.gender, d.marital_status, d.blood_group,
                d.department, d.designation, d.business_unit, d.division, d.assigned_branch_id, d.location_name, d.shift_name, d.holiday_calendar,
                d.employee_type, d.employment_category, d.date_of_joining, d.reporting_manager_name, d.work_location,
                d.probation_months, d.confirmation_date, d.status,
                d.mobile_number, d.alternate_mobile, d.personal_email, d.email,
                d.emergency_contact_name, d.emergency_contact_mobile, d.emergency_contact_relation,
                d.address_type, d.address_line1, d.address_line2, d.country, d.state, d.district, d.city, d.pin_code,
                d.pan_number, d.aadhaar_number, d.uan_number, d.pf_applicable, d.esic_applicable, d.esic_number, d.pt_applicable, d.lwf_applicable,
                d.bank_name, d.account_holder_name, d.account_number, d.ifsc_code, d.bank_branch_name, d.account_type,
                d.salary_type, d.salary_structure, d.basic_salary, d.salary_effective_from, d.payment_mode, d.payroll_applicable,
                d.remarks, d.approval_status, actor,
                d.approval_status === "APPROVED" ? actor : null,
                d.approval_status === "APPROVED" ? new Date().toISOString() : null
              ]
            );
            if (up.rows[0]?.inserted) inserted++;
            else updated++;
          } catch (e) {
            runtimeErrors.push({
              row: raw.row || i + 2,
              employee_code: d.employee_code,
              employee_name: d.employee_name,
              messages: [e.code === "23505" ? "Duplicate Employee Code" : "Database error saving row"]
            });
          }
        }

        const totalRows = inserted + updated + runtimeErrors.length;
        const importStatus = runtimeErrors.length === 0 ? "COMPLETED" : (inserted + updated > 0 ? "PARTIAL" : "FAILED");
        await pool.query(
          `INSERT INTO public.employee_import_batches
           (company_id, file_name, total_rows, inserted_count, updated_count, error_count, import_status, error_details, imported_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
          [cid, fileName, totalRows, inserted, updated, runtimeErrors.length, importStatus, JSON.stringify(runtimeErrors.slice(0, 200)), actor]
        );

        return sendJson(res, 200, {
          success: true,
          inserted,
          updated,
          errorCount: runtimeErrors.length,
          errors: runtimeErrors
        });
      }

      if (sub === "approve") {
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one employee to approve");
        const r = await pool.query(
          "UPDATE public.employees SET approval_status='APPROVED', approved_by=$3, approved_at=NOW(), updated_by=$3, updated_at=NOW() WHERE company_id=$1 AND employee_id=ANY($2::bigint[]) RETURNING employee_id",
          [cid, ids, actor]
        );
        return sendJson(res, 200, { success: true, approvedCount: r.rowCount });
      }

      if (sub === "toggle-status") {
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : [body.employee_id]).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        const nextStatus = clean(body.status, 24);
        if (!ids.length) return deny(res, 400, "Select at least one employee");
        if (!ALLOWED_STATUSES.has(nextStatus)) return deny(res, 400, "Invalid employee status");
        const r = await pool.query(
          "UPDATE public.employees SET status=$3, updated_by=$4, updated_at=NOW() WHERE company_id=$1 AND employee_id=ANY($2::bigint[]) RETURNING employee_id",
          [cid, ids, nextStatus, actor]
        );
        return sendJson(res, 200, { success: true, updatedCount: r.rowCount, status: nextStatus });
      }

      if (sub === "bulk-delete") {
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "Select at least one employee to delete");
        if (ids.length > 500) return deny(res, 400, "Maximum 500 employees can be deleted at once");
        let deletedCount = 0;
        const deletedCodes = [];
        const skipped = [];
        for (const id of ids) {
          try {
            const del = await pool.query(
              "DELETE FROM public.employees WHERE company_id=$1 AND employee_id=$2 RETURNING employee_code",
              [cid, id]
            );
            if (del.rowCount) {
              deletedCount++;
              deletedCodes.push(del.rows[0].employee_code);
            }
          } catch (e) {
            if (e.code === "23503") {
              skipped.push({ employee_id: id, reason: "Referenced in other ERP records" });
            } else {
              throw e;
            }
          }
        }
        return sendJson(res, 200, {
          success: true,
          deletedCount,
          deletedCodes,
          skipped,
          message: `Deleted ${deletedCount} employee(s)${skipped.length ? `, ${skipped.length} skipped (linked to existing records)` : ""}.`
        });
      }

      // Upload document: POST /api/emp-master/:id/documents
      const docUploadMatch = sub.match(/^(\d+)\/documents$/);
      if (docUploadMatch) {
        const empId = Number(docUploadMatch[1]);
        const exists = await pool.query("SELECT 1 FROM public.employees WHERE company_id=$1 AND employee_id=$2", [cid, empId]);
        if (!exists.rowCount) return deny(res, 404, "Employee not found");
        const doc = sanitizeDocPayload(body);
        const ins = await pool.query(
          `INSERT INTO public.employee_documents(company_id, employee_id, doc_type, file_name, mime_type, file_size, file_data, uploaded_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)
           RETURNING doc_id, doc_type, file_name, mime_type, file_size, uploaded_by, created_at`,
          [cid, empId, doc.docType, doc.fileName, doc.mime, doc.estSize, doc.fileData, actor]
        );
        return sendJson(res, 200, { success: true, document: ins.rows[0] });
      }

      // Save (Create / Update) employee: POST /api/emp-master/save
      if (sub === "save" || sub === "") {
        const empId = Number(body.employee_id) || 0;
        const isDraft = Boolean(body.save_as_draft) || clean(body.approval_status, 20).toUpperCase() === "DRAFT";
        const resVal = validateAndNormalizeEmployee(body, { isDraft, allowAutoCode: empId === 0 });
        if (resVal.errors.length) {
          return deny(res, 400, resVal.errors[0]);
        }
        const d = resVal.data;
        if (!d.employee_code) d.employee_code = await generateNextEmployeeCode(pool, cid);

        if (d.reporting_manager_id) {
          if (empId && d.reporting_manager_id === empId) {
            return deny(res, 400, "Employee cannot be their own Reporting Manager");
          }
          const mgr = await pool.query(
            "SELECT employee_name FROM public.employees WHERE company_id=$1 AND employee_id=$2",
            [cid, d.reporting_manager_id]
          );
          if (mgr.rowCount) d.reporting_manager_name = mgr.rows[0].employee_name;
        }

        if (empId > 0) {
          const photoUpdate = d.profile_photo === undefined ? "" : ", profile_photo=$60";
          const params = [
            d.employee_code, d.employee_name, d.father_name, d.date_of_birth, d.gender, d.marital_status, d.blood_group,
            d.department, d.designation, d.business_unit, d.division, d.assigned_branch_id, d.location_name, d.shift_name, d.holiday_calendar,
            d.employee_type, d.employment_category, d.date_of_joining, d.reporting_manager_id, d.reporting_manager_name, d.work_location,
            d.probation_months, d.confirmation_date, d.status,
            d.mobile_number, d.alternate_mobile, d.personal_email, d.email,
            d.emergency_contact_name, d.emergency_contact_mobile, d.emergency_contact_relation,
            d.address_type, d.address_line1, d.address_line2, d.country, d.state, d.district, d.city, d.pin_code,
            d.pan_number, d.aadhaar_number, d.uan_number, d.pf_applicable, d.esic_applicable, d.esic_number, d.pt_applicable, d.lwf_applicable,
            d.bank_name, d.account_holder_name, d.account_number, d.ifsc_code, d.bank_branch_name, d.account_type,
            d.salary_type, d.salary_structure, d.basic_salary, d.salary_effective_from, d.payment_mode, d.payroll_applicable,
          ];
          // Shift extra params cleanly
          const extra = [d.remarks, d.approval_status, actor, cid, empId];
          let sql;
          if (d.profile_photo === undefined) {
            sql = `UPDATE public.employees SET
              employee_code=$1, employee_name=$2, father_name=$3, date_of_birth=$4, gender=$5, marital_status=$6, blood_group=$7,
              department=$8, designation=$9, business_unit=$10, division=$11, assigned_branch_id=$12, location_name=$13, shift_name=$14, holiday_calendar=$15,
              employee_type=$16, employment_category=$17, date_of_joining=$18, reporting_manager_id=$19, reporting_manager_name=$20, work_location=$21,
              probation_months=$22, confirmation_date=$23, status=$24,
              mobile_number=$25, alternate_mobile=$26, personal_email=$27, email=$28,
              emergency_contact_name=$29, emergency_contact_mobile=$30, emergency_contact_relation=$31,
              address_type=$32, address_line1=$33, address_line2=$34, country=$35, state=$36, district=$37, city=$38, pin_code=$39,
              pan_number=$40, aadhaar_number=$41, uan_number=$42, pf_applicable=$43, esic_applicable=$44, esic_number=$45, pt_applicable=$46, lwf_applicable=$47,
              bank_name=$48, account_holder_name=$49, account_number=$50, ifsc_code=$51, bank_branch_name=$52, account_type=$53,
              salary_type=$54, salary_structure=$55, basic_salary=$56, salary_effective_from=$57, payment_mode=$58, payroll_applicable=$59,
              remarks=$60, approval_status=$61, updated_by=$62, updated_at=NOW()
              WHERE company_id=$63 AND employee_id=$64
              RETURNING *`;
            params.push(...extra);
          } else {
            sql = `UPDATE public.employees SET
              employee_code=$1, employee_name=$2, father_name=$3, date_of_birth=$4, gender=$5, marital_status=$6, blood_group=$7,
              department=$8, designation=$9, business_unit=$10, division=$11, assigned_branch_id=$12, location_name=$13, shift_name=$14, holiday_calendar=$15,
              employee_type=$16, employment_category=$17, date_of_joining=$18, reporting_manager_id=$19, reporting_manager_name=$20, work_location=$21,
              probation_months=$22, confirmation_date=$23, status=$24,
              mobile_number=$25, alternate_mobile=$26, personal_email=$27, email=$28,
              emergency_contact_name=$29, emergency_contact_mobile=$30, emergency_contact_relation=$31,
              address_type=$32, address_line1=$33, address_line2=$34, country=$35, state=$36, district=$37, city=$38, pin_code=$39,
              pan_number=$40, aadhaar_number=$41, uan_number=$42, pf_applicable=$43, esic_applicable=$44, esic_number=$45, pt_applicable=$46, lwf_applicable=$47,
              bank_name=$48, account_holder_name=$49, account_number=$50, ifsc_code=$51, bank_branch_name=$52, account_type=$53,
              salary_type=$54, salary_structure=$55, basic_salary=$56, salary_effective_from=$57, payment_mode=$58, payroll_applicable=$59,
              profile_photo=$60, remarks=$61, approval_status=$62, updated_by=$63, updated_at=NOW()
              WHERE company_id=$64 AND employee_id=$65
              RETURNING *`;
            params.push(d.profile_photo, ...extra);
          }
          const upd = await pool.query(sql, params);
          if (!upd.rowCount) return deny(res, 404, "Employee not found");
          void photoUpdate;
          return sendJson(res, 200, { success: true, employee: serializeFullRow(upd.rows[0]), mode: "updated" });
        }

        const ins = await pool.query(
          `INSERT INTO public.employees (
            company_id, employee_code, employee_name, father_name, date_of_birth, gender, marital_status, blood_group, profile_photo,
            department, designation, business_unit, division, assigned_branch_id, location_name, shift_name, holiday_calendar,
            employee_type, employment_category, date_of_joining, reporting_manager_id, reporting_manager_name, work_location,
            probation_months, confirmation_date, status,
            mobile_number, alternate_mobile, personal_email, email,
            emergency_contact_name, emergency_contact_mobile, emergency_contact_relation,
            address_type, address_line1, address_line2, country, state, district, city, pin_code,
            pan_number, aadhaar_number, uan_number, pf_applicable, esic_applicable, esic_number, pt_applicable, lwf_applicable,
            bank_name, account_holder_name, account_number, ifsc_code, bank_branch_name, account_type,
            salary_type, salary_structure, basic_salary, salary_effective_from, payment_mode, payroll_applicable,
            remarks, approval_status, approved_by, approved_at, created_by, updated_by
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,
            $10,$11,$12,$13,$14,$15,$16,$17,
            $18,$19,$20,$21,$22,$23,
            $24,$25,$26,
            $27,$28,$29,$30,
            $31,$32,$33,
            $34,$35,$36,$37,$38,$39,$40,$41,
            $42,$43,$44,$45,$46,$47,$48,$49,
            $50,$51,$52,$53,$54,$55,
            $56,$57,$58,$59,$60,$61,
            $62,$63,$64,$65,$66,$66
          ) RETURNING *`,
          [
            cid, d.employee_code, d.employee_name, d.father_name, d.date_of_birth, d.gender, d.marital_status, d.blood_group, d.profile_photo ?? null,
            d.department, d.designation, d.business_unit, d.division, d.assigned_branch_id, d.location_name, d.shift_name, d.holiday_calendar,
            d.employee_type, d.employment_category, d.date_of_joining, d.reporting_manager_id, d.reporting_manager_name, d.work_location,
            d.probation_months, d.confirmation_date, d.status,
            d.mobile_number, d.alternate_mobile, d.personal_email, d.email,
            d.emergency_contact_name, d.emergency_contact_mobile, d.emergency_contact_relation,
            d.address_type, d.address_line1, d.address_line2, d.country, d.state, d.district, d.city, d.pin_code,
            d.pan_number, d.aadhaar_number, d.uan_number, d.pf_applicable, d.esic_applicable, d.esic_number, d.pt_applicable, d.lwf_applicable,
            d.bank_name, d.account_holder_name, d.account_number, d.ifsc_code, d.bank_branch_name, d.account_type,
            d.salary_type, d.salary_structure, d.basic_salary, d.salary_effective_from, d.payment_mode, d.payroll_applicable,
            d.remarks, d.approval_status,
            d.approval_status === "APPROVED" ? actor : null,
            d.approval_status === "APPROVED" ? new Date().toISOString() : null,
            actor
          ]
        );
        return sendJson(res, 200, { success: true, employee: serializeFullRow(ins.rows[0]), mode: "created" });
      }
    }

    // ==================== DELETE ====================
    if (req.method === "DELETE") {
      const docDel = sub.match(/^(\d+)\/documents\/(\d+)$/);
      if (docDel) {
        const empId = Number(docDel[1]);
        const docId = Number(docDel[2]);
        const r = await pool.query(
          "DELETE FROM public.employee_documents WHERE company_id=$1 AND employee_id=$2 AND doc_id=$3 RETURNING doc_id",
          [cid, empId, docId]
        );
        if (!r.rowCount) return deny(res, 404, "Document not found");
        return sendJson(res, 200, { success: true, deletedDocId: docId });
      }

      const idMatch = sub.match(/^(\d+)$/);
      const empId = idMatch ? Number(idMatch[1]) : Number(urlObj.searchParams.get("id"));
      const hard = urlObj.searchParams.get("hard") === "1";
      if (!Number.isSafeInteger(empId) || empId < 1) return deny(res, 400, "Invalid employee ID");

      if (hard) {
        const del = await pool.query(
          "DELETE FROM public.employees WHERE company_id=$1 AND employee_id=$2 RETURNING employee_id, employee_code",
          [cid, empId]
        );
        if (!del.rowCount) return deny(res, 404, "Employee not found");
        return sendJson(res, 200, { success: true, deletedCount: 1, deletedCode: del.rows[0].employee_code });
      }
      const upd = await pool.query(
        "UPDATE public.employees SET status='Inactive', updated_by=$3, updated_at=NOW() WHERE company_id=$1 AND employee_id=$2 RETURNING employee_id",
        [cid, empId, actorName(user)]
      );
      if (!upd.rowCount) return deny(res, 404, "Employee not found");
      return sendJson(res, 200, { success: true, status: "Inactive" });
    }

    return deny(res, 405, "METHOD NOT ALLOWED");
  } catch (err) {
    if (err.statusCode) return deny(res, err.statusCode, err.message);
    if (err.code === "23505") return deny(res, 409, "Employee Code already exists in this company");
    if (err.code === "23503") return deny(res, 409, "Cannot delete: employee is referenced in other ERP records");
    console.error("EMPLOYEE MASTER API:", err);
    return deny(res, 500, "EMPLOYEE MASTER REQUEST FAILED");
  }
}

module.exports = { handle, ensureSchema, EXCEL_COLUMNS, validateAndNormalizeEmployee };
