"use strict";
(() => {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const API_BASE = "/api/emp-master";
  const DOC_TYPES = [
    "Photograph",
    "Identity Proof",
    "Address Proof",
    "Educational Certificate",
    "Experience Certificate",
    "Appointment Letter",
    "Other Documents"
  ];
  const STATUS_OPTIONS = ["Active", "Inactive", "On Leave", "Suspended", "Resigned"];
  const GENDER_OPTIONS = ["Male", "Female", "Other"];
  const MARITAL_OPTIONS = ["Single", "Married", "Other"];
  const BLOOD_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
  const EMP_TYPE_OPTIONS = ["Permanent", "Contractual", "Temporary", "Trainee"];
  const EMP_CAT_OPTIONS = ["Staff", "Worker", "Driver", "Helper", "Supervisor", "Manager"];
  const WORK_LOC_OPTIONS = ["Office", "Warehouse", "Project Site", "Workshop"];
  const RELATION_OPTIONS = ["Father", "Mother", "Spouse", "Other"];
  const ADDR_TYPE_OPTIONS = ["Present", "Permanent"];
  const YES_NO = ["Yes", "No"];
  const ACCT_TYPE_OPTIONS = ["Savings", "Current", "Other"];
  const SALARY_TYPE_OPTIONS = ["Monthly", "Daily", "Hourly", "Per Trip"];

  async function api(url, opts = {}) {
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = { ...(opts.headers || {}) };
    if (cid) headers["x-company-id"] = cid;
    if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(d.message || "Request failed");
    return d;
  }

  async function downloadWithAuth(url, filename, postBody) {
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = {};
    if (cid) headers["x-company-id"] = cid;
    const opts = { credentials: "same-origin", cache: "no-store", headers };
    if (postBody) {
      opts.method = "POST";
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(postBody);
    }
    const r = await fetch(url, opts);
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.message || "Download failed");
    }
    const blob = await r.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ""));
      fr.onerror = () => reject(new Error("Could not read file"));
      fr.readAsDataURL(file);
    });
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function fmtDate(val) {
    if (!val) return "—";
    const s = String(val).slice(0, 10);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
  }

  function fmtDateTime(val) {
    if (!val) return "—";
    try {
      return new Date(val).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    } catch {
      return String(val).slice(0, 19);
    }
  }

  function statusTag(s) {
    const v = String(s || "Active");
    const cls =
      v === "Active" ? "emp-tag-active" :
      v === "On Leave" ? "emp-tag-warn" :
      (v === "Suspended" || v === "Resigned") ? "emp-tag-danger" :
      "emp-tag-inactive";
    return `<span class="emp-tag ${cls}">${esc(v)}</span>`;
  }

  function approvalTag(a) {
    const v = String(a || "APPROVED").toUpperCase();
    const cls = v === "APPROVED" ? "emp-tag-approved" : (v === "DRAFT" ? "emp-tag-draft" : "emp-tag-warn");
    return `<span class="emp-tag ${cls}">${esc(v)}</span>`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function emptyForm() {
    return {
      employee_id: 0,
      employee_code: "",
      employee_name: "",
      father_name: "",
      date_of_birth: "",
      gender: "Male",
      marital_status: "Single",
      blood_group: "",
      profile_photo: "",
      department: "",
      designation: "",
      business_unit: "",
      division: "",
      assigned_branch_id: "",
      location_name: "",
      shift_name: "",
      holiday_calendar: "",
      employee_type: "Permanent",
      employment_category: "Staff",
      date_of_joining: new Date().toISOString().slice(0, 10),
      reporting_manager_id: "",
      reporting_manager_name: "",
      work_location: "Office",
      probation_months: "",
      confirmation_date: "",
      status: "Active",
      mobile_number: "",
      alternate_mobile: "",
      personal_email: "",
      email: "",
      emergency_contact_name: "",
      emergency_contact_mobile: "",
      emergency_contact_relation: "Father",
      address_type: "Present",
      address_line1: "",
      address_line2: "",
      country: "India",
      state: "",
      district: "",
      city: "",
      pin_code: "",
      pan_number: "",
      aadhaar_number: "",
      uan_number: "",
      pf_applicable: "No",
      esic_applicable: "No",
      esic_number: "",
      pt_applicable: "No",
      lwf_applicable: "No",
      bank_name: "",
      account_holder_name: "",
      account_number: "",
      ifsc_code: "",
      bank_branch_name: "",
      account_type: "Savings",
      salary_type: "Monthly",
      salary_structure: "",
      basic_salary: "",
      salary_effective_from: "",
      payment_mode: "Bank Transfer",
      payroll_applicable: "Yes",
      remarks: "",
      approval_status: "APPROVED",
      created_at: "",
      created_by: "",
      updated_at: "",
      updated_by: ""
    };
  }

  function open(opts = {}) {
    if (!document.documentElement.dataset.activeCompanyId) {
      console.error("[EMP-01] Active company ID is missing.");
      return false;
    }
    const wm = window.erpWindowManager;
    if (!wm) {
      console.error("[EMP-01] Window manager is unavailable.");
      return false;
    }
    if (wm.shouldAutoNewTab("EMP-01", opts)) {
      window.erpLaunchInNewTab?.("EMP-01");
      return true;
    }
    const existing = wm.getBody("EMP-01");
    if (existing?.querySelector("#empMasterRoot") && !opts.forceReload) {
      wm.focus("EMP-01");
      return true;
    }
    const host = wm.mount("EMP-01", {
      title: "MASTER · EMPLOYEE MASTER",
      tcode: "EMP-01",
      module: "MST",
      fresh: true,
      onClose: opts.onClose
    });
    if (!host) return false;

    const state = {
      view: "register",
      rows: [],
      selectedIds: new Set(),
      lastCheckedIdx: -1,
      options: {
        departments: [], designations: [], business_units: [], divisions: [],
        locations: [], shifts: [], holiday_calendars: [], countries: ["India"],
        states: [], districts: [], cities: [], pin_codes: [], banks: [],
        payment_modes: ["Bank Transfer", "Cash", "Other"], salary_structures: [],
        branches: [], companies: [], managers: []
      },
      form: emptyForm(),
      photoDirty: false,
      documents: [],
      pendingDocs: [], // docs queued before first save
      excelParsed: null,
      excelFileName: "",
      excelBase64: ""
    };

    const SECTIONS = [
      { id: "empSec1", num: "01", label: "Basic Information" },
      { id: "empSec2", num: "02", label: "Employment Information" },
      { id: "empSec3", num: "03", label: "Contact Information" },
      { id: "empSec4", num: "04", label: "Address Information" },
      { id: "empSec5", num: "05", label: "Identity & Statutory" },
      { id: "empSec6", num: "06", label: "Bank Information" },
      { id: "empSec7", num: "07", label: "Salary Information" },
      { id: "empSec8", num: "08", label: "Documents & Attachments" },
      { id: "empSec9", num: "09", label: "Additional Information" }
    ];

    host.innerHTML = `
      <section class="emp-window" id="empMasterRoot" data-form-code="EMP-01">
        <header class="emp-topbar">
          <div class="emp-title-group">
            <span class="emp-code-tag">EMP-01</span>
            <h2>Employee Master</h2>
            <span class="emp-top-sep">|</span>
            <span class="emp-top-count" id="empTopCount">0 employees</span>
          </div>
          <div class="emp-top-actions">
            <div class="emp-view-tabs" role="tablist" aria-label="Employee Master Views">
              <button type="button" class="emp-vtab" data-view="form" id="empTabForm" role="tab">[F4] Entry Form</button>
              <button type="button" class="emp-vtab is-active" data-view="register" id="empTabReg" role="tab">[F5] Register</button>
            </div>
            <button type="button" class="emp-close-btn" id="empCloseBtn" aria-label="Close Employee Master">Close ×</button>
          </div>
        </header>

        <div class="emp-notice" id="empNotice" hidden role="status" aria-live="polite">
          <span id="empNoticeText"></span>
          <button type="button" class="emp-notice-x" id="empNoticeClose" aria-label="Dismiss message">×</button>
        </div>

        <!-- ========== VIEW 1: REGISTER [F5] ========== -->
        <div class="emp-view" id="empViewRegister">
          <div class="emp-toolbar">
            <div class="emp-toolbar-group">
              <input type="text" class="emp-search-input" id="empSearch" name="emp_search" placeholder="Search code, name, mobile, dept..." aria-label="Search employees">
              <select class="emp-filter-select" id="empFilterDept" name="emp_filter_dept" aria-label="Filter by Department">
                <option value="">All Departments</option>
              </select>
              <select class="emp-filter-select" id="empFilterStatus" name="emp_filter_status" aria-label="Filter by Employee Status">
                <option value="">All Status</option>
                ${STATUS_OPTIONS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
              </select>
              <select class="emp-filter-select" id="empFilterApproval" name="emp_filter_approval" aria-label="Filter by Approval Status">
                <option value="">All Approvals</option>
                <option value="APPROVED">Approved</option>
                <option value="PENDING">Pending</option>
                <option value="DRAFT">Draft</option>
              </select>
              <button type="button" class="emp-btn" id="empRefreshBtn">Refresh</button>
            </div>
            <div class="emp-toolbar-group">
              <button type="button" class="emp-btn emp-btn-ok" id="empBulkApproveTop" disabled>Approve Selected (0)</button>
              <button type="button" class="emp-btn emp-btn-danger" id="empBulkDeleteTop" disabled>Delete Selected (0)</button>
              <button type="button" class="emp-btn emp-btn-primary" id="empNewBtn">+ New Employee [F4]</button>
            </div>
          </div>

          <div class="emp-excel-bar">
            <div class="emp-toolbar-group">
              <span class="emp-excel-label">Excel Tools:</span>
              <button type="button" class="emp-btn emp-btn-sm" id="empDlTemplateBtn">Download Template</button>
              <button type="button" class="emp-btn emp-btn-sm" id="empSampleTemplateBtn">Sample Template</button>
              <button type="button" class="emp-btn emp-btn-sm emp-btn-primary" id="empUploadExcelBtn">Upload Excel</button>
              <button type="button" class="emp-btn emp-btn-sm" id="empExportExcelBtn">Export Excel</button>
              <button type="button" class="emp-btn emp-btn-sm" id="empImportRegBtn">Import Register</button>
            </div>
            <span class="emp-footer-hint">Shift+Click to select range</span>
          </div>

          <div class="emp-bulk-bar" id="empBulkBar" hidden>
            <span id="empBulkCountText">0 selected</span>
            <div class="emp-toolbar-group">
              <button type="button" class="emp-btn emp-btn-sm" id="empClearSelBtn">Clear Selection</button>
              <button type="button" class="emp-btn emp-btn-sm emp-btn-ok" id="empBulkApproveBtn">Approve Selected</button>
              <button type="button" class="emp-btn emp-btn-sm" id="empBulkInactiveBtn">Mark Inactive</button>
              <button type="button" class="emp-btn emp-btn-sm emp-btn-danger-solid" id="empBulkDeleteBtn">Delete Selected</button>
            </div>
          </div>

          <div class="emp-table-wrap">
            <table class="emp-table" aria-label="Employee Master Register">
              <thead>
                <tr>
                  <th style="width:42px;text-align:center;">#</th>
                  <th style="width:36px;text-align:center;">
                    <input type="checkbox" id="empSelectAll" name="emp_select_all" aria-label="Select all employees">
                  </th>
                  <th style="width:128px;">Code</th>
                  <th>Employee Name</th>
                  <th>Department</th>
                  <th>Designation</th>
                  <th>Business Unit</th>
                  <th>Branch</th>
                  <th style="width:116px;">Mobile</th>
                  <th style="width:100px;">Type</th>
                  <th style="width:94px;">DOJ</th>
                  <th style="width:92px;">Status</th>
                  <th style="width:92px;">Approval</th>
                  <th style="width:52px;text-align:center;">Docs</th>
                  <th style="width:112px;text-align:center;">Actions</th>
                </tr>
              </thead>
              <tbody id="empTbody">
                <tr><td colspan="15" class="emp-empty-cell">Loading employee register...</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- ========== VIEW 2: ENTRY FORM [F4] ========== -->
        <div class="emp-view" id="empViewForm" hidden>
          <div class="emp-form-layout">
            <nav class="emp-form-nav" aria-label="Employee Form Sections">
              <div class="emp-form-nav-title">Sections (1–9)</div>
              ${SECTIONS.map((s, idx) => `
                <button type="button" class="emp-nav-item ${idx === 0 ? "is-active" : ""}" data-target="${s.id}">
                  <span class="emp-nav-num">${s.num}</span>
                  <span>${esc(s.label)}</span>
                </button>`).join("")}
            </nav>

            <form class="emp-form-scroll" id="empForm" autocomplete="off" novalidate>
              <div class="emp-form-header">
                <div class="emp-form-header-left">
                  <div>
                    <h3 id="empFormHeading">Add New Employee</h3>
                    <div class="emp-form-sub" id="empFormSub">Employee ID: Auto-generated on save</div>
                  </div>
                </div>
                <div id="empFormApprovalBadge"></div>
              </div>

              <!-- 1. Basic Information -->
              <section class="emp-section" id="empSec1">
                <div class="emp-section-head"><h4>1. Basic Information</h4></div>
                <div class="emp-section-body emp-basic-flex">
                  <div class="emp-photo-col">
                    <div class="emp-photo-box" id="empPhotoPreview">No Photo</div>
                    <input type="file" id="empPhotoInput" name="profile_photo_file" accept="image/jpeg,image/png,image/webp" hidden>
                    <button type="button" class="emp-btn emp-btn-sm" id="empPhotoBtn">Upload Photo</button>
                    <button type="button" class="emp-btn emp-btn-sm emp-btn-danger" id="empPhotoClearBtn" hidden>Remove</button>
                  </div>
                  <div class="emp-basic-fields emp-grid">
                    <div class="emp-field">
                      <label for="emp_id_disp">Employee ID</label>
                      <input class="emp-input" id="emp_id_disp" name="employee_id_disp" readonly placeholder="Auto-generated">
                    </div>
                    <div class="emp-field">
                      <label for="emp_code">Employee Code <span class="req">*</span></label>
                      <div class="emp-code-row">
                        <input class="emp-input" id="emp_code" name="employee_code" placeholder="EMP-2026-0001" maxlength="32">
                        <button type="button" class="emp-btn emp-btn-sm" id="empAutoCodeBtn" title="Auto-generate Employee Code">Auto</button>
                      </div>
                    </div>
                    <div class="emp-field">
                      <label for="emp_name">Employee Name (Full Name) <span class="req">*</span></label>
                      <input class="emp-input" id="emp_name" name="employee_name" placeholder="Enter full name" maxlength="180">
                    </div>
                    <div class="emp-field">
                      <label for="emp_father">Father's Name</label>
                      <input class="emp-input" id="emp_father" name="father_name" placeholder="Optional" maxlength="180">
                    </div>
                    <div class="emp-field">
                      <label for="emp_dob">Date of Birth</label>
                      <input type="date" class="emp-input" id="emp_dob" name="date_of_birth">
                    </div>
                    <div class="emp-field">
                      <label for="emp_gender">Gender</label>
                      <select class="emp-select" id="emp_gender" name="gender">
                        <option value="">Select</option>
                        ${GENDER_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                      </select>
                    </div>
                    <div class="emp-field">
                      <label for="emp_marital">Marital Status</label>
                      <select class="emp-select" id="emp_marital" name="marital_status">
                        <option value="">Select</option>
                        ${MARITAL_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                      </select>
                    </div>
                    <div class="emp-field">
                      <label for="emp_blood">Blood Group</label>
                      <select class="emp-select" id="emp_blood" name="blood_group">
                        <option value="">Select</option>
                        ${BLOOD_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                      </select>
                    </div>
                  </div>
                </div>
              </section>

              <!-- 2. Employment Information -->
              <section class="emp-section" id="empSec2">
                <div class="emp-section-head"><h4>2. Employment Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field" data-combo="department" data-draft="department">
                    <label for="emp_department">Department <span class="req">*</span></label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_department" name="department" placeholder="Search or add department">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle department list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="designation" data-draft="designation">
                    <label for="emp_designation">Designation <span class="req">*</span></label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_designation" name="designation" placeholder="Search or add designation">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle designation list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="business_unit" data-draft="business_unit">
                    <label for="emp_business_unit">Business Unit</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_business_unit" name="business_unit" placeholder="Linked with Business Unit">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle business unit list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="division" data-draft="division">
                    <label for="emp_division">Division</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_division" name="division" placeholder="Linked with Division Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle division list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field">
                    <label for="emp_branch">Branch</label>
                    <select class="emp-select" id="emp_branch" name="assigned_branch_id">
                      <option value="">Select Branch</option>
                    </select>
                  </div>
                  <div class="emp-field" data-combo="location_name" data-draft="location_name">
                    <label for="emp_location">Location</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_location" name="location_name" placeholder="Linked with Location Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle location list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="shift_name" data-draft="shift_name">
                    <label for="emp_shift">Shift</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_shift" name="shift_name" placeholder="Linked with Shift Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle shift list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="holiday_calendar" data-draft="holiday_calendar">
                    <label for="emp_holiday">Holiday Calendar</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_holiday" name="holiday_calendar" placeholder="Linked with Holiday Calendar">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle holiday calendar list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field">
                    <label for="emp_type">Employee Type</label>
                    <select class="emp-select" id="emp_type" name="employee_type">
                      <option value="">Select</option>
                      ${EMP_TYPE_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_category">Employment Category</label>
                    <select class="emp-select" id="emp_category" name="employment_category">
                      <option value="">Select</option>
                      ${EMP_CAT_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_doj">Date of Joining <span class="req">*</span></label>
                    <input type="date" class="emp-input" id="emp_doj" name="date_of_joining">
                  </div>
                  <div class="emp-field">
                    <label for="emp_manager">Reporting Manager</label>
                    <select class="emp-select" id="emp_manager" name="reporting_manager_id">
                      <option value="">Select Reporting Manager</option>
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_work_loc">Work Location</label>
                    <select class="emp-select" id="emp_work_loc" name="work_location">
                      <option value="">Select</option>
                      ${WORK_LOC_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_probation">Probation Period (Months)</label>
                    <input type="number" min="0" max="60" class="emp-input" id="emp_probation" name="probation_months" placeholder="e.g. 6">
                  </div>
                  <div class="emp-field">
                    <label for="emp_confirm_date">Confirmation Date</label>
                    <input type="date" class="emp-input" id="emp_confirm_date" name="confirmation_date">
                  </div>
                  <div class="emp-field">
                    <label for="emp_status">Employee Status</label>
                    <select class="emp-select" id="emp_status" name="status">
                      ${STATUS_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                </div>
              </section>

              <!-- 3. Contact Information -->
              <section class="emp-section" id="empSec3">
                <div class="emp-section-head"><h4>3. Contact Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field">
                    <label for="emp_mobile">Mobile Number <span class="req">*</span></label>
                    <input type="tel" class="emp-input" id="emp_mobile" name="mobile_number" placeholder="Primary 10-digit mobile" maxlength="15">
                  </div>
                  <div class="emp-field">
                    <label for="emp_alt_mobile">Alternate Mobile Number</label>
                    <input type="tel" class="emp-input" id="emp_alt_mobile" name="alternate_mobile" placeholder="Optional" maxlength="15">
                  </div>
                  <div class="emp-field">
                    <label for="emp_personal_email">Personal Email</label>
                    <input type="email" class="emp-input" id="emp_personal_email" name="personal_email" placeholder="Optional">
                  </div>
                  <div class="emp-field">
                    <label for="emp_official_email">Official Email</label>
                    <input type="email" class="emp-input" id="emp_official_email" name="email" placeholder="Optional">
                  </div>
                  <div class="emp-field">
                    <label for="emp_emg_name">Emergency Contact Person</label>
                    <input class="emp-input" id="emp_emg_name" name="emergency_contact_name" placeholder="Name">
                  </div>
                  <div class="emp-field">
                    <label for="emp_emg_mobile">Emergency Contact Number</label>
                    <input type="tel" class="emp-input" id="emp_emg_mobile" name="emergency_contact_mobile" placeholder="Mobile Number" maxlength="15">
                  </div>
                  <div class="emp-field">
                    <label for="emp_emg_rel">Emergency Contact Relationship</label>
                    <select class="emp-select" id="emp_emg_rel" name="emergency_contact_relation">
                      <option value="">Select</option>
                      ${RELATION_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                </div>
              </section>

              <!-- 4. Address Information -->
              <section class="emp-section" id="empSec4">
                <div class="emp-section-head"><h4>4. Address Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field">
                    <label for="emp_addr_type">Address Type</label>
                    <select class="emp-select" id="emp_addr_type" name="address_type">
                      ${ADDR_TYPE_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field is-wide">
                    <label for="emp_addr1">Address Line 1</label>
                    <input class="emp-input" id="emp_addr1" name="address_line1" placeholder="House Number / Street">
                  </div>
                  <div class="emp-field is-wide">
                    <label for="emp_addr2">Address Line 2</label>
                    <input class="emp-input" id="emp_addr2" name="address_line2" placeholder="Area / Locality">
                  </div>
                  <div class="emp-field" data-combo="country" data-draft="country">
                    <label for="emp_country">Country</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_country" name="country" placeholder="Linked with Country Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle country list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="state" data-draft="state">
                    <label for="emp_state">State</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_state" name="state" placeholder="Linked with State Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle state list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="district" data-draft="district">
                    <label for="emp_district">District</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_district" name="district" placeholder="Linked with District Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle district list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="city" data-draft="city">
                    <label for="emp_city">City</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_city" name="city" placeholder="Linked with City Master">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle city list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field" data-combo="pin_code" data-draft="pin_code">
                    <label for="emp_pin">PIN Code</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_pin" name="pin_code" placeholder="6-digit PIN" maxlength="6">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle PIN list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                </div>
              </section>

              <!-- 5. Identity & Statutory Information -->
              <section class="emp-section" id="empSec5">
                <div class="emp-section-head"><h4>5. Identity &amp; Statutory Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field">
                    <label for="emp_pan">PAN Number</label>
                    <input class="emp-input" id="emp_pan" name="pan_number" placeholder="ABCDE1234F" maxlength="10" style="text-transform:uppercase">
                  </div>
                  <div class="emp-field">
                    <label for="emp_aadhaar">Aadhaar Number (Optional)</label>
                    <input class="emp-input" id="emp_aadhaar" name="aadhaar_number" placeholder="12-digit Aadhaar (masked in register)" maxlength="12">
                  </div>
                  <div class="emp-field">
                    <label for="emp_uan">UAN Number</label>
                    <input class="emp-input" id="emp_uan" name="uan_number" placeholder="EPF Universal Account No." maxlength="24">
                  </div>
                  <div class="emp-field">
                    <label for="emp_pf">PF Applicable</label>
                    <select class="emp-select" id="emp_pf" name="pf_applicable">
                      ${YES_NO.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_esic_app">ESIC Applicable</label>
                    <select class="emp-select" id="emp_esic_app" name="esic_applicable">
                      ${YES_NO.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_esic_no">ESIC Number</label>
                    <input class="emp-input" id="emp_esic_no" name="esic_number" placeholder="Employee Insurance Number" maxlength="30">
                  </div>
                  <div class="emp-field">
                    <label for="emp_pt">Professional Tax Applicable</label>
                    <select class="emp-select" id="emp_pt" name="pt_applicable">
                      ${YES_NO.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field">
                    <label for="emp_lwf">Labour Welfare Fund Applicable</label>
                    <select class="emp-select" id="emp_lwf" name="lwf_applicable">
                      ${YES_NO.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                </div>
              </section>

              <!-- 6. Bank Information -->
              <section class="emp-section" id="empSec6">
                <div class="emp-section-head"><h4>6. Bank Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field" data-combo="bank_name" data-draft="bank_name">
                    <label for="emp_bank">Bank Name</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_bank" name="bank_name" placeholder="Search or add bank">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle bank list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field">
                    <label for="emp_acct_holder">Account Holder Name</label>
                    <input class="emp-input" id="emp_acct_holder" name="account_holder_name" placeholder="As per bank passbook">
                  </div>
                  <div class="emp-field">
                    <label for="emp_acct_no">Account Number</label>
                    <input class="emp-input" id="emp_acct_no" name="account_number" placeholder="Bank account number" maxlength="40">
                  </div>
                  <div class="emp-field">
                    <label for="emp_ifsc">IFSC Code</label>
                    <input class="emp-input" id="emp_ifsc" name="ifsc_code" placeholder="HDFC0000123" maxlength="11" style="text-transform:uppercase">
                  </div>
                  <div class="emp-field">
                    <label for="emp_bank_branch">Branch Name</label>
                    <input class="emp-input" id="emp_bank_branch" name="bank_branch_name" placeholder="Bank branch">
                  </div>
                  <div class="emp-field">
                    <label for="emp_acct_type">Account Type</label>
                    <select class="emp-select" id="emp_acct_type" name="account_type">
                      ${ACCT_TYPE_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                </div>
              </section>

              <!-- 7. Salary Information -->
              <section class="emp-section" id="empSec7">
                <div class="emp-section-head"><h4>7. Salary Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field">
                    <label for="emp_sal_type">Salary Type</label>
                    <select class="emp-select" id="emp_sal_type" name="salary_type">
                      ${SALARY_TYPE_OPTIONS.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                  <div class="emp-field" data-combo="salary_structure" data-draft="salary_structure">
                    <label for="emp_sal_struct">Salary Structure</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_sal_struct" name="salary_structure" placeholder="Search or add salary structure">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle salary structure list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field">
                    <label for="emp_basic_sal">Basic Salary (₹)</label>
                    <input type="number" step="0.01" min="0" class="emp-input" id="emp_basic_sal" name="basic_salary" placeholder="0.00">
                  </div>
                  <div class="emp-field">
                    <label for="emp_sal_eff">Effective From Date</label>
                    <input type="date" class="emp-input" id="emp_sal_eff" name="salary_effective_from">
                  </div>
                  <div class="emp-field" data-combo="payment_mode" data-draft="payment_mode">
                    <label for="emp_pay_mode">Payment Mode</label>
                    <div class="emp-combo">
                      <input class="emp-input" id="emp_pay_mode" name="payment_mode" placeholder="Bank Transfer / Cash / Other">
                      <button type="button" class="emp-combo-toggle" tabindex="-1" aria-label="Toggle payment mode list">▾</button>
                      <div class="emp-combo-menu" hidden></div>
                    </div>
                  </div>
                  <div class="emp-field">
                    <label for="emp_payroll_app">Payroll Applicable</label>
                    <select class="emp-select" id="emp_payroll_app" name="payroll_applicable">
                      ${YES_NO.map((o) => `<option value="${o}">${o}</option>`).join("")}
                    </select>
                  </div>
                </div>
              </section>

              <!-- 8. Documents & Attachments -->
              <section class="emp-section" id="empSec8">
                <div class="emp-section-head">
                  <h4>8. Documents &amp; Attachments</h4>
                  <span class="emp-form-sub">PDF, JPG, PNG, WEBP · Max 3 MB per file</span>
                </div>
                <div class="emp-section-body">
                  <div class="emp-doc-grid" id="empDocGrid"></div>
                </div>
              </section>

              <!-- 9. Additional Information -->
              <section class="emp-section" id="empSec9">
                <div class="emp-section-head"><h4>9. Additional Information</h4></div>
                <div class="emp-section-body emp-grid">
                  <div class="emp-field is-full">
                    <label for="emp_remarks">Employee Remarks</label>
                    <textarea class="emp-textarea" id="emp_remarks" name="remarks" placeholder="Additional notes or instructions"></textarea>
                  </div>
                  <div class="emp-field">
                    <label for="emp_created_at_disp">Created Date</label>
                    <input class="emp-input" id="emp_created_at_disp" name="created_at_disp" readonly>
                  </div>
                  <div class="emp-field">
                    <label for="emp_created_by_disp">Created By</label>
                    <input class="emp-input" id="emp_created_by_disp" name="created_by_disp" readonly>
                  </div>
                  <div class="emp-field">
                    <label for="emp_updated_at_disp">Last Updated Date</label>
                    <input class="emp-input" id="emp_updated_at_disp" name="updated_at_disp" readonly>
                  </div>
                  <div class="emp-field">
                    <label for="emp_updated_by_disp">Updated By</label>
                    <input class="emp-input" id="emp_updated_by_disp" name="updated_by_disp" readonly>
                  </div>
                  <div class="emp-field">
                    <label for="emp_approval_disp">Approval Status</label>
                    <input class="emp-input" id="emp_approval_disp" name="approval_status_disp" readonly>
                  </div>
                </div>
              </section>
            </form>
          </div>

          <div class="emp-form-footer">
            <div class="emp-toolbar-group">
              <button type="button" class="emp-btn" id="empCancelBtn">Cancel</button>
              <button type="button" class="emp-btn" id="empClearBtn">Clear</button>
              <button type="button" class="emp-btn emp-btn-danger" id="empFormDeleteBtn" hidden>Delete</button>
            </div>
            <div class="emp-toolbar-group">
              <button type="button" class="emp-btn" id="empSaveDraftBtn">Save as Draft</button>
              <button type="button" class="emp-btn emp-btn-ok" id="empFormApproveBtn" hidden>Approve</button>
              <button type="button" class="emp-btn emp-btn-primary" id="empSaveBtn">Save Employee [Ctrl+S]</button>
            </div>
          </div>
        </div>

        <footer class="emp-statusbar">
          <span>[F4] Entry Form · [F5] Register · [Ctrl+S] Save · [Esc] Close Dialog</span>
          <span id="empStatusHint">Ready</span>
        </footer>

        <!-- View Employee Modal -->
        <div class="emp-modal-backdrop" id="empViewModal" hidden role="dialog" aria-modal="true" aria-labelledby="empViewModalTitle">
          <div class="emp-modal emp-modal-wide">
            <div class="emp-modal-head">
              <h3 id="empViewModalTitle">Employee Details</h3>
              <button type="button" class="emp-close-btn" id="empViewCloseX">Close ×</button>
            </div>
            <div class="emp-modal-body" id="empViewModalBody"></div>
            <div class="emp-modal-foot">
              <button type="button" class="emp-btn emp-btn-ok" id="empViewApproveBtn" hidden>Approve</button>
              <button type="button" class="emp-btn emp-btn-primary" id="empViewEditBtn">Edit Employee</button>
              <button type="button" class="emp-btn" id="empViewCloseBtn">Close</button>
            </div>
          </div>
        </div>

        <!-- Excel Upload / Validate / Import Modal -->
        <div class="emp-modal-backdrop" id="empExcelModal" hidden role="dialog" aria-modal="true" aria-labelledby="empExcelModalTitle">
          <div class="emp-modal">
            <div class="emp-modal-head">
              <h3 id="empExcelModalTitle">Excel Upload &amp; Validation</h3>
              <button type="button" class="emp-close-btn" id="empExcelCloseX">Close ×</button>
            </div>
            <div class="emp-modal-body">
              <div class="emp-dropzone" id="empDropzone">
                <input type="file" id="empExcelFileInput" name="emp_excel_file" accept=".xlsx,.xls" hidden>
                <strong>Drop your .xlsx file here or click to browse</strong>
                <div style="margin-top:6px;font-size:12px;color:#64748b;" id="empExcelFileName">Use Download Template or Sample Template for exact column formatting</div>
              </div>
              <div class="emp-toolbar-group" style="margin-bottom:12px;justify-content:space-between;">
                <div class="emp-toolbar-group">
                  <button type="button" class="emp-btn emp-btn-primary" id="empValidateBtn" disabled>Validate Excel</button>
                  <button type="button" class="emp-btn emp-btn-danger" id="empDlErrorReportBtn" hidden>Download Error Report (.xlsx)</button>
                </div>
                <label style="font-size:12px;font-weight:600;color:#334155;">
                  Import As:
                  <select id="empImportStatusSel" name="import_approval_status" class="emp-filter-select" style="margin-left:6px;">
                    <option value="DRAFT">DRAFT (Review later)</option>
                    <option value="APPROVED">APPROVED</option>
                    <option value="PENDING">PENDING</option>
                  </select>
                </label>
              </div>
              <div id="empExcelPreview"></div>
            </div>
            <div class="emp-modal-foot">
              <button type="button" class="emp-btn" id="empExcelCloseBtn">Cancel</button>
              <button type="button" class="emp-btn emp-btn-ok" id="empImportBtn" disabled>Import Excel (0 Valid)</button>
            </div>
          </div>
        </div>

        <!-- Import Register History Modal -->
        <div class="emp-modal-backdrop" id="empImportRegModal" hidden role="dialog" aria-modal="true" aria-labelledby="empImportRegTitle">
          <div class="emp-modal emp-modal-wide">
            <div class="emp-modal-head">
              <h3 id="empImportRegTitle">Employee Import Register (History)</h3>
              <button type="button" class="emp-close-btn" id="empImportRegCloseX">Close ×</button>
            </div>
            <div class="emp-modal-body" id="empImportRegBody">Loading...</div>
            <div class="emp-modal-foot">
              <button type="button" class="emp-btn" id="empImportRegCloseBtn">Close</button>
            </div>
          </div>
        </div>
      </section>
    `;

    const el = (id) => host.querySelector(`#${id}`);
    let activeViewEmployeeId = 0;

    function notify(msg, type = "info") {
      const box = el("empNotice");
      const txt = el("empNoticeText");
      if (!box || !txt) return;
      txt.textContent = msg;
      box.className = `emp-notice ${type === "ok" ? "is-ok" : type === "error" ? "is-error" : ""}`;
      box.hidden = false;
      el("empStatusHint").textContent = msg.slice(0, 64);
    }

    function setView(v) {
      state.view = v;
      el("empViewRegister").hidden = v !== "register";
      el("empViewForm").hidden = v !== "form";
      el("empTabReg").classList.toggle("is-active", v === "register");
      el("empTabForm").classList.toggle("is-active", v === "form");
      if (v === "register") renderTable();
      if (v === "form") renderDocs();
    }

    function getOptionList(key) {
      const map = {
        department: state.options.departments,
        designation: state.options.designations,
        business_unit: state.options.business_units,
        division: state.options.divisions,
        location_name: state.options.locations,
        shift_name: state.options.shifts,
        holiday_calendar: state.options.holiday_calendars,
        country: state.options.countries,
        state: state.options.states,
        district: state.options.districts,
        city: state.options.cities,
        pin_code: state.options.pin_codes,
        bank_name: state.options.banks,
        salary_structure: state.options.salary_structures,
        payment_mode: state.options.payment_modes
      };
      return Array.isArray(map[key]) ? map[key] : [];
    }

    function populateStaticSelects() {
      const brSel = el("emp_branch");
      const curBr = brSel.value || state.form.assigned_branch_id || "";
      brSel.innerHTML = `<option value="">Select Branch</option>` +
        state.options.branches.map((b) => `<option value="${b.branch_id}">${esc(b.label)}</option>`).join("");
      brSel.value = curBr ? String(curBr) : "";

      const mgSel = el("emp_manager");
      const curMg = mgSel.value || state.form.reporting_manager_id || "";
      mgSel.innerHTML = `<option value="">Select Reporting Manager</option>` +
        state.options.managers
          .filter((m) => m.employee_id !== Number(state.form.employee_id || 0))
          .map((m) => `<option value="${m.employee_id}">${esc(m.label)}</option>`).join("");
      mgSel.value = curMg ? String(curMg) : "";

      const dFilter = el("empFilterDept");
      const curDept = dFilter.value || "";
      dFilter.innerHTML = `<option value="">All Departments</option>` +
        state.options.departments.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
      dFilter.value = curDept;
    }

    // Wire searchable/creatable single-value comboboxes (zero duplicate pill chips)
    function closeAllCombos(except) {
      host.querySelectorAll(".emp-combo-menu").forEach((m) => {
        if (m !== except) m.hidden = true;
      });
    }

    host.querySelectorAll(".emp-field[data-combo]").forEach((wrap) => {
      const key = wrap.dataset.combo;
      const draftKey = wrap.dataset.draft;
      const input = wrap.querySelector(".emp-input");
      const toggle = wrap.querySelector(".emp-combo-toggle");
      const menu = wrap.querySelector(".emp-combo-menu");
      let hiIdx = -1;

      function renderMenu(filterText) {
        const q = String(filterText || "").trim().toLowerCase();
        const list = getOptionList(key);
        const matches = q ? list.filter((x) => String(x).toLowerCase().includes(q)) : list.slice(0, 60);
        const exact = list.some((x) => String(x).toLowerCase() === q);
        let html = matches.slice(0, 50).map((val) =>
          `<div class="emp-combo-opt" data-val="${esc(val)}">${esc(val)}</div>`
        ).join("");
        if (q && !exact && draftKey) {
          html += `<div class="emp-combo-opt is-create" data-create="${esc(String(filterText).trim())}">+ Create "${esc(String(filterText).trim())}"</div>`;
        }
        if (!html) html = `<div class="emp-combo-empty">No matching options</div>`;
        menu.innerHTML = html;
        hiIdx = -1;
        closeAllCombos(menu);
        menu.hidden = false;
      }

      async function pickOption(val, isCreate) {
        input.value = val;
        menu.hidden = true;
        if (isCreate && draftKey) {
          try {
            await api(`${API_BASE}/draft-value`, {
              method: "POST",
              body: JSON.stringify({ field_key: draftKey, field_value: val })
            });
            const list = getOptionList(key);
            if (!list.includes(val)) list.push(val);
            notify(`Added "${val}" to ${key.replace(/_/g, " ")} options.`, "ok");
          } catch (e) {
            notify(e.message, "error");
          }
        }
      }

      input.addEventListener("focus", () => renderMenu(input.value));
      input.addEventListener("input", () => renderMenu(input.value));
      input.addEventListener("keydown", (e) => {
        const optsEls = [...menu.querySelectorAll(".emp-combo-opt")];
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (menu.hidden) { renderMenu(input.value); return; }
          hiIdx = Math.min(optsEls.length - 1, hiIdx + 1);
          optsEls.forEach((o, i) => o.classList.toggle("is-hi", i === hiIdx));
          optsEls[hiIdx]?.scrollIntoView({ block: "nearest" });
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          hiIdx = Math.max(0, hiIdx - 1);
          optsEls.forEach((o, i) => o.classList.toggle("is-hi", i === hiIdx));
          optsEls[hiIdx]?.scrollIntoView({ block: "nearest" });
        } else if (e.key === "Enter" && !menu.hidden && hiIdx >= 0 && optsEls[hiIdx]) {
          e.preventDefault();
          const opt = optsEls[hiIdx];
          if (opt.dataset.create) pickOption(opt.dataset.create, true);
          else pickOption(opt.dataset.val, false);
        } else if (e.key === "Escape") {
          menu.hidden = true;
        }
      });
      toggle.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!menu.hidden) menu.hidden = true;
        else { renderMenu(""); input.focus(); }
      });
      menu.addEventListener("mousedown", (e) => {
        const opt = e.target.closest(".emp-combo-opt");
        if (!opt) return;
        e.preventDefault();
        if (opt.dataset.create) pickOption(opt.dataset.create, true);
        else pickOption(opt.dataset.val, false);
      });
    });

    document.addEventListener("click", (e) => {
      if (!host.contains(e.target) || !e.target.closest(".emp-combo")) {
        closeAllCombos(null);
      }
    });

    function updatePhotoPreview() {
      const box = el("empPhotoPreview");
      const rmBtn = el("empPhotoClearBtn");
      if (state.form.profile_photo) {
        box.innerHTML = `<img src="${esc(state.form.profile_photo)}" alt="Employee photograph">`;
        rmBtn.hidden = false;
      } else {
        box.textContent = "No Photo";
        rmBtn.hidden = true;
      }
    }

    function fillForm(emp) {
      state.form = { ...emptyForm(), ...(emp || {}) };
      state.photoDirty = false;
      const f = el("empForm");
      Object.entries(state.form).forEach(([k, v]) => {
        const inp = f.elements.namedItem(k);
        if (inp && inp.type !== "file") inp.value = v ?? "";
      });
      const isEdit = Number(state.form.employee_id) > 0;
      el("emp_id_disp").value = isEdit ? String(state.form.employee_id) : "";
      el("emp_created_at_disp").value = isEdit ? fmtDateTime(state.form.created_at) : "Auto on save";
      el("emp_created_by_disp").value = isEdit ? (state.form.created_by || "—") : "Auto on save";
      el("emp_updated_at_disp").value = isEdit ? fmtDateTime(state.form.updated_at) : "Auto on save";
      el("emp_updated_by_disp").value = isEdit ? (state.form.updated_by || "—") : "Auto on save";
      el("emp_approval_disp").value = state.form.approval_status || "APPROVED";
      el("empFormHeading").textContent = isEdit ? `Edit Employee: ${state.form.employee_name}` : "Add New Employee";
      el("empFormSub").textContent = isEdit
        ? `Employee ID: ${state.form.employee_id} · Code: ${state.form.employee_code}`
        : "Employee ID: Auto-generated on save";
      el("empFormApprovalBadge").innerHTML = approvalTag(state.form.approval_status || "APPROVED");
      el("empSaveBtn").textContent = isEdit ? "Update Employee [Ctrl+S]" : "Save Employee [Ctrl+S]";
      el("empFormDeleteBtn").hidden = !isEdit;
      el("empFormApproveBtn").hidden = !isEdit || state.form.approval_status === "APPROVED";
      populateStaticSelects();
      updatePhotoPreview();
      renderDocs();
    }

    function readFormPayload(extra = {}) {
      const f = el("empForm");
      const data = { employee_id: Number(state.form.employee_id) || 0 };
      for (const inp of f.elements) {
        if (!inp.name || inp.type === "file" || inp.name.endsWith("_disp")) continue;
        data[inp.name] = inp.value;
      }
      if (state.photoDirty) data.profile_photo = state.form.profile_photo || "";
      const mgrSel = el("emp_manager");
      if (mgrSel.value) {
        const mgr = state.options.managers.find((m) => String(m.employee_id) === String(mgrSel.value));
        if (mgr) data.reporting_manager_name = mgr.employee_name;
      }
      return { ...data, ...extra };
    }

    function renderDocs() {
      const grid = el("empDocGrid");
      if (!grid) return;
      const empId = Number(state.form.employee_id) || 0;
      grid.innerHTML = DOC_TYPES.map((type) => {
        const saved = state.documents.filter((d) => d.doc_type === type);
        const queued = state.pendingDocs.filter((d) => d.doc_type === type);
        const listHtml = [
          ...saved.map((d) => `
            <div class="emp-doc-item">
              <span class="emp-doc-name" title="${esc(d.file_name)}">${esc(d.file_name)} <small style="color:#64748b">(${formatBytes(d.file_size)})</small></span>
              <div class="emp-doc-actions">
                <button type="button" class="emp-btn emp-btn-sm" data-doc-dl="${d.doc_id}" data-doc-name="${esc(d.file_name)}">Download</button>
                <button type="button" class="emp-btn emp-btn-sm emp-btn-danger" data-doc-del="${d.doc_id}">×</button>
              </div>
            </div>`),
          ...queued.map((d, i) => `
            <div class="emp-doc-item" style="border-color:#93c5fd;background:#eff6ff;">
              <span class="emp-doc-name">${esc(d.file_name)} <small>(queued — uploads on save)</small></span>
              <button type="button" class="emp-btn emp-btn-sm emp-btn-danger" data-pending-del="${encodeURIComponent(type + "::" + i)}">×</button>
            </div>`)
        ].join("") || `<div style="font-size:11.5px;color:#94a3b8;">No file attached</div>`;

        return `
          <div class="emp-doc-slot">
            <div class="emp-doc-slot-head">
              <strong>${esc(type)}</strong>
              <label class="emp-btn emp-btn-sm" style="cursor:pointer;">
                + Attach
                <input type="file" data-doc-upload="${esc(type)}" accept=".pdf,image/jpeg,image/png,image/webp" hidden>
              </label>
            </div>
            <div class="emp-doc-list">${listHtml}</div>
          </div>`;
      }).join("");

      grid.querySelectorAll("input[data-doc-upload]").forEach((inp) => {
        inp.onchange = async () => {
          const file = inp.files?.[0];
          if (!file) return;
          if (file.size > 3 * 1024 * 1024) {
            notify("Attachment must be smaller than 3 MB.", "error");
            inp.value = "";
            return;
          }
          try {
            const dataUrl = await fileToDataUrl(file);
            const docType = inp.dataset.docUpload;
            if (empId > 0) {
              const res = await api(`${API_BASE}/${empId}/documents`, {
                method: "POST",
                body: JSON.stringify({ doc_type: docType, file_name: file.name, file_data: dataUrl })
              });
              state.documents.unshift(res.document);
              notify(`Uploaded "${file.name}" under ${docType}.`, "ok");
            } else {
              state.pendingDocs.push({ doc_type: docType, file_name: file.name, file_data: dataUrl });
              notify(`Queued "${file.name}" — it will upload automatically when you save.`, "info");
            }
            renderDocs();
          } catch (e) {
            notify(e.message, "error");
          }
          inp.value = "";
        };
      });

      grid.querySelectorAll("button[data-doc-dl]").forEach((btn) => {
        btn.onclick = () => {
          downloadWithAuth(`${API_BASE}/${empId}/documents/${btn.dataset.docDl}`, btn.dataset.docName || "document")
            .catch((e) => notify(e.message, "error"));
        };
      });
      grid.querySelectorAll("button[data-doc-del]").forEach((btn) => {
        btn.onclick = async () => {
          try {
            await api(`${API_BASE}/${empId}/documents/${btn.dataset.docDel}`, { method: "DELETE" });
            state.documents = state.documents.filter((d) => String(d.doc_id) !== String(btn.dataset.docDel));
            renderDocs();
            notify("Document removed.", "ok");
          } catch (e) {
            notify(e.message, "error");
          }
        };
      });
      grid.querySelectorAll("button[data-pending-del]").forEach((btn) => {
        btn.onclick = () => {
          const [t] = decodeURIComponent(btn.dataset.pendingDel).split("::");
          const idx = state.pendingDocs.findIndex((d) => d.doc_type === t);
          if (idx >= 0) state.pendingDocs.splice(idx, 1);
          renderDocs();
        };
      });
    }

    async function flushPendingDocs(empId) {
      if (!state.pendingDocs.length || !empId) return;
      const queue = [...state.pendingDocs];
      state.pendingDocs = [];
      let uploaded = 0;
      for (const doc of queue) {
        try {
          const res = await api(`${API_BASE}/${empId}/documents`, {
            method: "POST",
            body: JSON.stringify(doc)
          });
          state.documents.unshift(res.document);
          uploaded++;
        } catch (e) {
          notify(`Saved employee, but failed uploading "${doc.file_name}": ${e.message}`, "error");
        }
      }
      if (uploaded) notify(`Saved employee and uploaded ${uploaded} document(s).`, "ok");
    }

    function updateBulkBar() {
      const n = state.selectedIds.size;
      el("empBulkApproveTop").disabled = n === 0;
      el("empBulkApproveTop").textContent = `Approve Selected (${n})`;
      el("empBulkDeleteTop").disabled = n === 0;
      el("empBulkDeleteTop").textContent = `Delete Selected (${n})`;
      el("empBulkBar").hidden = n === 0;
      el("empBulkCountText").textContent = `${n} employee(s) selected`;
      const all = el("empSelectAll");
      if (all) {
        all.checked = state.rows.length > 0 && n === state.rows.length;
        all.indeterminate = n > 0 && n < state.rows.length;
      }
    }

    function renderTable() {
      const tbody = el("empTbody");
      el("empTopCount").textContent = `${state.rows.length} employee${state.rows.length === 1 ? "" : "s"}`;
      if (!state.rows.length) {
        tbody.innerHTML = `<tr><td colspan="15" class="emp-empty-cell">No employees found. Click <strong>+ New Employee [F4]</strong> or use <strong>Upload Excel</strong> to add employees.</td></tr>`;
        updateBulkBar();
        return;
      }
      tbody.innerHTML = state.rows.map((r, i) => {
        const checked = state.selectedIds.has(r.employee_id);
        return `
          <tr class="${checked ? "is-selected" : ""}" data-id="${r.employee_id}" data-idx="${i}">
            <td class="num">${i + 1}</td>
            <td style="text-align:center;">
              <input type="checkbox" class="emp-row-chk" data-id="${r.employee_id}" data-idx="${i}" ${checked ? "checked" : ""} aria-label="Select ${esc(r.employee_name)}">
            </td>
            <td class="code">${esc(r.employee_code)}</td>
            <td class="name-cell" data-view-id="${r.employee_id}">${esc(r.employee_name)}</td>
            <td>${esc(r.department)}</td>
            <td>${esc(r.designation)}</td>
            <td>${esc(r.business_unit || "—")}</td>
            <td>${esc(r.branch_name || r.location_name || "—")}</td>
            <td style="font-family:'Roboto Mono',monospace;font-size:12px;">${esc(r.mobile_number || "—")}</td>
            <td>${esc(r.employee_type || "—")}</td>
            <td style="font-family:'Roboto Mono',monospace;font-size:12px;">${fmtDate(r.date_of_joining)}</td>
            <td>${statusTag(r.status)}</td>
            <td>${approvalTag(r.approval_status)}</td>
            <td class="num">${r.doc_count || 0}</td>
            <td style="text-align:center;white-space:nowrap;">
              <button type="button" class="emp-btn emp-btn-sm" data-view-btn="${r.employee_id}">View</button>
              <button type="button" class="emp-btn emp-btn-sm emp-btn-primary" data-edit-btn="${r.employee_id}">Edit</button>
            </td>
          </tr>`;
      }).join("");

      tbody.querySelectorAll(".emp-row-chk").forEach((chk) => {
        chk.addEventListener("click", (e) => {
          const id = Number(chk.dataset.id);
          const idx = Number(chk.dataset.idx);
          if (e.shiftKey && state.lastCheckedIdx >= 0) {
            const [a, b] = [Math.min(state.lastCheckedIdx, idx), Math.max(state.lastCheckedIdx, idx)];
            for (let k = a; k <= b; k++) {
              const rowId = state.rows[k]?.employee_id;
              if (!rowId) continue;
              if (chk.checked) state.selectedIds.add(rowId);
              else state.selectedIds.delete(rowId);
            }
          } else {
            if (chk.checked) state.selectedIds.add(id);
            else state.selectedIds.delete(id);
          }
          state.lastCheckedIdx = idx;
          renderTable();
        });
      });

      tbody.querySelectorAll("[data-view-btn],[data-view-id]").forEach((node) => {
        node.addEventListener("click", () => openViewModal(Number(node.dataset.viewBtn || node.dataset.viewId)));
      });
      tbody.querySelectorAll("[data-edit-btn]").forEach((btn) => {
        btn.addEventListener("click", () => loadEmployeeForEdit(Number(btn.dataset.editBtn)));
      });
      updateBulkBar();
    }

    async function loadOptions() {
      try {
        const res = await api(`${API_BASE}/options`);
        state.options = { ...state.options, ...(res.options || {}) };
        populateStaticSelects();
      } catch (e) {
        notify(`Could not load master dropdowns: ${e.message}`, "error");
      }
    }

    async function loadRegister() {
      const params = new URLSearchParams();
      const q = el("empSearch").value.trim();
      const dept = el("empFilterDept").value;
      const status = el("empFilterStatus").value;
      const approval = el("empFilterApproval").value;
      if (q) params.set("q", q);
      if (dept) params.set("dept", dept);
      if (status) params.set("status", status);
      if (approval) params.set("approval", approval);
      try {
        const res = await api(`${API_BASE}?${params.toString()}`);
        state.rows = Array.isArray(res.rows) ? res.rows : [];
        const validIds = new Set(state.rows.map((r) => r.employee_id));
        [...state.selectedIds].forEach((id) => { if (!validIds.has(id)) state.selectedIds.delete(id); });
        renderTable();
      } catch (e) {
        el("empTbody").innerHTML = `<tr><td colspan="15" class="emp-empty-cell" style="color:#b91c1c;">${esc(e.message)}</td></tr>`;
        notify(e.message, "error");
      }
    }

    async function loadEmployeeForEdit(id) {
      try {
        const res = await api(`${API_BASE}/${id}`);
        state.documents = Array.isArray(res.documents) ? res.documents : [];
        state.pendingDocs = [];
        fillForm(res.employee);
        setView("form");
      } catch (e) {
        notify(e.message, "error");
      }
    }

    async function saveEmployee(saveAsDraft = false) {
      const payload = readFormPayload({ save_as_draft: saveAsDraft });
      if (!saveAsDraft && !payload.employee_name?.trim()) {
        notify("Employee Name is required.", "error");
        el("emp_name").focus();
        return;
      }
      el("empSaveBtn").disabled = true;
      el("empSaveDraftBtn").disabled = true;
      try {
        const res = await api(`${API_BASE}/save`, {
          method: "POST",
          body: JSON.stringify(payload)
        });
        const saved = res.employee;
        state.form = { ...emptyForm(), ...saved };
        state.photoDirty = false;
        await flushPendingDocs(saved.employee_id);
        fillForm(saved);
        await loadOptions();
        await loadRegister();
        notify(`${saved.employee_name} (${saved.employee_code}) ${res.mode === "updated" ? "updated" : "saved"}${saveAsDraft ? " as DRAFT" : ""}.`, "ok");
      } catch (e) {
        notify(e.message, "error");
      } finally {
        el("empSaveBtn").disabled = false;
        el("empSaveDraftBtn").disabled = false;
      }
    }

    async function confirmAndDeleteIds(ids) {
      if (!ids.length) return;
      const label = ids.length === 1 ? "this employee" : `${ids.length} selected employees`;
      let confirmed = false;
      if (window.erpBulkSelect?.confirmDelete) {
        confirmed = await window.erpBulkSelect.confirmDelete({
          title: `Delete ${ids.length === 1 ? "Employee" : "Selected Employees"}`,
          message: `Permanently delete ${label} and their attached documents from the database? This cannot be undone.`,
          count: ids.length,
          confirmLabel: `Delete (${ids.length})`
        });
      }
      if (!confirmed) return;
      try {
        const res = await api(`${API_BASE}/bulk-delete`, {
          method: "POST",
          body: JSON.stringify({ ids })
        });
        ids.forEach((id) => state.selectedIds.delete(id));
        if (ids.includes(Number(state.form.employee_id))) {
          state.documents = [];
          state.pendingDocs = [];
          fillForm(emptyForm());
          setView("register");
        }
        await loadRegister();
        await loadOptions();
        notify(res.message || `Deleted ${res.deletedCount} employee(s).`, "ok");
      } catch (e) {
        notify(e.message, "error");
      }
    }

    async function approveIds(ids) {
      if (!ids.length) return;
      try {
        const res = await api(`${API_BASE}/approve`, {
          method: "POST",
          body: JSON.stringify({ ids })
        });
        notify(`Approved ${res.approvedCount} employee(s).`, "ok");
        await loadRegister();
        if (ids.includes(Number(state.form.employee_id))) {
          await loadEmployeeForEdit(Number(state.form.employee_id));
        }
      } catch (e) {
        notify(e.message, "error");
      }
    }

    async function setStatusForIds(ids, status) {
      if (!ids.length) return;
      try {
        const res = await api(`${API_BASE}/toggle-status`, {
          method: "POST",
          body: JSON.stringify({ ids, status })
        });
        notify(`Updated ${res.updatedCount} employee(s) to ${status}.`, "ok");
        state.selectedIds.clear();
        await loadRegister();
      } catch (e) {
        notify(e.message, "error");
      }
    }

    async function openViewModal(id) {
      try {
        const res = await api(`${API_BASE}/${id}`);
        const e = res.employee;
        const docs = res.documents || [];
        activeViewEmployeeId = e.employee_id;
        el("empViewModalTitle").textContent = `${e.employee_code} · ${e.employee_name}`;
        el("empViewApproveBtn").hidden = e.approval_status === "APPROVED";
        const kv = (lbl, val) => `<div class="emp-kv"><label>${esc(lbl)}</label><span>${esc(val || "—")}</span></div>`;
        el("empViewModalBody").innerHTML = `
          <div class="emp-section">
            <div class="emp-section-head"><h4>1. Basic Information</h4><div>${statusTag(e.status)} ${approvalTag(e.approval_status)}</div></div>
            <div class="emp-section-body emp-basic-flex">
              <div class="emp-photo-box" style="flex:0 0 110px;height:126px;">
                ${e.profile_photo ? `<img src="${esc(e.profile_photo)}" alt="Photo">` : "No Photo"}
              </div>
              <div class="emp-kv-grid" style="flex:1">
                ${kv("Employee ID", e.employee_id)}
                ${kv("Employee Code", e.employee_code)}
                ${kv("Employee Name", e.employee_name)}
                ${kv("Father's Name", e.father_name)}
                ${kv("Date of Birth", fmtDate(e.date_of_birth))}
                ${kv("Gender", e.gender)}
                ${kv("Marital Status", e.marital_status)}
                ${kv("Blood Group", e.blood_group)}
              </div>
            </div>
          </div>
          <div class="emp-section">
            <div class="emp-section-head"><h4>2. Employment Information</h4></div>
            <div class="emp-section-body emp-kv-grid">
              ${kv("Department", e.department)}${kv("Designation", e.designation)}${kv("Business Unit", e.business_unit)}
              ${kv("Division", e.division)}${kv("Branch", e.branch_name)}${kv("Location", e.location_name)}
              ${kv("Shift", e.shift_name)}${kv("Holiday Calendar", e.holiday_calendar)}${kv("Employee Type", e.employee_type)}
              ${kv("Category", e.employment_category)}${kv("Date of Joining", fmtDate(e.date_of_joining))}${kv("Reporting Manager", e.reporting_manager_name)}
              ${kv("Work Location", e.work_location)}${kv("Probation (Months)", e.probation_months)}${kv("Confirmation Date", fmtDate(e.confirmation_date))}
            </div>
          </div>
          <div class="emp-section">
            <div class="emp-section-head"><h4>3. Contact &amp; 4. Address</h4></div>
            <div class="emp-section-body emp-kv-grid">
              ${kv("Mobile", e.mobile_number)}${kv("Alternate Mobile", e.alternate_mobile)}${kv("Official Email", e.email)}
              ${kv("Personal Email", e.personal_email)}${kv("Emergency Contact", e.emergency_contact_name)}${kv("Emergency Mobile", e.emergency_contact_mobile)}
              ${kv("Relation", e.emergency_contact_relation)}${kv("Address Type", e.address_type)}${kv("Address", [e.address_line1, e.address_line2].filter(Boolean).join(", "))}
              ${kv("City / District", [e.city, e.district].filter(Boolean).join(", "))}${kv("State / Country", [e.state, e.country].filter(Boolean).join(", "))}${kv("PIN Code", e.pin_code)}
            </div>
          </div>
          <div class="emp-section">
            <div class="emp-section-head"><h4>5. Identity &amp; Statutory · 6. Bank · 7. Salary</h4></div>
            <div class="emp-section-body emp-kv-grid">
              ${kv("PAN", e.pan_number)}${kv("Aadhaar (Masked)", e.aadhaar_masked)}${kv("UAN", e.uan_number)}
              ${kv("PF / ESIC", `PF: ${e.pf_applicable || "No"} · ESIC: ${e.esic_applicable || "No"}`)}${kv("ESIC No.", e.esic_number)}${kv("PT / LWF", `PT: ${e.pt_applicable || "No"} · LWF: ${e.lwf_applicable || "No"}`)}
              ${kv("Bank Name", e.bank_name)}${kv("Account Holder", e.account_holder_name)}${kv("Account No.", e.account_number)}
              ${kv("IFSC / Branch", [e.ifsc_code, e.bank_branch_name].filter(Boolean).join(" · "))}${kv("Account Type", e.account_type)}${kv("Salary Type", e.salary_type)}
              ${kv("Salary Structure", e.salary_structure)}${kv("Basic Salary", e.basic_salary !== "" ? `₹${Number(e.basic_salary).toLocaleString("en-IN")}` : "")}${kv("Effective From", fmtDate(e.salary_effective_from))}
              ${kv("Payment Mode", e.payment_mode)}${kv("Payroll Applicable", e.payroll_applicable)}
            </div>
          </div>
          <div class="emp-section">
            <div class="emp-section-head"><h4>8. Documents (${docs.length})</h4></div>
            <div class="emp-section-body">
              ${docs.length ? docs.map((d) => `
                <div class="emp-doc-item" style="margin-bottom:4px;">
                  <span><strong>${esc(d.doc_type)}:</strong> ${esc(d.file_name)} <small style="color:#64748b">(${formatBytes(d.file_size)})</small></span>
                  <button type="button" class="emp-btn emp-btn-sm" data-view-doc-dl="${d.doc_id}" data-doc-name="${esc(d.file_name)}">Download</button>
                </div>`).join("") : `<div style="color:#64748b;font-size:12.5px;">No documents uploaded yet.</div>`}
            </div>
          </div>
          <div class="emp-section">
            <div class="emp-section-head"><h4>9. Audit &amp; Remarks</h4></div>
            <div class="emp-section-body emp-kv-grid">
              ${kv("Remarks", e.remarks)}${kv("Created By / Date", `${e.created_by || "—"} · ${fmtDateTime(e.created_at)}`)}${kv("Updated By / Date", `${e.updated_by || "—"} · ${fmtDateTime(e.updated_at)}`)}
            </div>
          </div>`;
        el("empViewModalBody").querySelectorAll("[data-view-doc-dl]").forEach((btn) => {
          btn.onclick = () => downloadWithAuth(`${API_BASE}/${e.employee_id}/documents/${btn.dataset.viewDocDl}`, btn.dataset.docName || "document")
            .catch((err) => notify(err.message, "error"));
        });
        el("empViewModal").hidden = false;
      } catch (err) {
        notify(err.message, "error");
      }
    }

    async function openImportRegister() {
      el("empImportRegModal").hidden = false;
      el("empImportRegBody").innerHTML = "Loading import history...";
      try {
        const res = await api(`${API_BASE}/import-history`);
        const rows = res.rows || [];
        if (!rows.length) {
          el("empImportRegBody").innerHTML = `<div class="emp-empty-cell">No Excel imports recorded yet.</div>`;
          return;
        }
        el("empImportRegBody").innerHTML = `
          <table class="emp-table" style="min-width:720px;">
            <thead><tr>
              <th>Date &amp; Time</th><th>File Name</th><th>Total</th><th>Inserted</th><th>Updated</th><th>Errors</th><th>Status</th><th>Imported By</th>
            </tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td style="white-space:nowrap;font-family:'Roboto Mono',monospace;font-size:12px;">${fmtDateTime(r.created_at)}</td>
                  <td><strong>${esc(r.file_name)}</strong></td>
                  <td class="num">${r.total_rows}</td>
                  <td class="num" style="color:#15803d;font-weight:700;">${r.inserted_count}</td>
                  <td class="num" style="color:#0369a1;font-weight:700;">${r.updated_count}</td>
                  <td class="num" style="color:${r.error_count ? "#b91c1c" : "#64748b"};font-weight:700;">${r.error_count}</td>
                  <td>${approvalTag(r.import_status === "COMPLETED" ? "APPROVED" : r.import_status === "PARTIAL" ? "PENDING" : "DRAFT").replace(/>[^<]+</, `>${esc(r.import_status)}<`)}</td>
                  <td>${esc(r.imported_by || "—")}</td>
                </tr>`).join("")}
            </tbody>
          </table>`;
      } catch (e) {
        el("empImportRegBody").innerHTML = `<div class="emp-empty-cell" style="color:#b91c1c;">${esc(e.message)}</div>`;
      }
    }

    function resetExcelModal() {
      state.excelParsed = null;
      state.excelBase64 = "";
      state.excelFileName = "";
      el("empExcelFileName").textContent = "Use Download Template or Sample Template for exact column formatting";
      el("empValidateBtn").disabled = true;
      el("empImportBtn").disabled = true;
      el("empImportBtn").textContent = "Import Excel (0 Valid)";
      el("empDlErrorReportBtn").hidden = true;
      el("empExcelPreview").innerHTML = "";
    }

    async function handleExcelFile(file) {
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        state.excelBase64 = arrayBufferToBase64(buf);
        state.excelFileName = file.name;
        state.excelParsed = null;
        el("empExcelFileName").innerHTML = `Selected: <strong>${esc(file.name)}</strong> (${formatBytes(file.size)})`;
        el("empValidateBtn").disabled = false;
        el("empImportBtn").disabled = true;
        el("empDlErrorReportBtn").hidden = true;
        el("empExcelPreview").innerHTML = `<div style="font-size:12.5px;color:#334155;">Click <strong>Validate Excel</strong> to check every row before importing.</div>`;
      } catch (e) {
        notify(e.message, "error");
      }
    }

    // Event bindings
    el("empNoticeClose").onclick = () => { el("empNotice").hidden = true; };
    el("empCloseBtn").onclick = () => {
      if (typeof opts.onClose === "function") opts.onClose();
      else wm.close("EMP-01");
    };
    el("empTabReg").onclick = () => setView("register");
    el("empTabForm").onclick = () => setView("form");
    el("empNewBtn").onclick = () => {
      state.documents = [];
      state.pendingDocs = [];
      fillForm(emptyForm());
      setView("form");
      el("emp_code").focus();
    };
    el("empRefreshBtn").onclick = () => { loadOptions(); loadRegister(); };

    let searchTimer = null;
    el("empSearch").addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadRegister, 220);
    });
    ["empFilterDept", "empFilterStatus", "empFilterApproval"].forEach((id) => {
      el(id).addEventListener("change", loadRegister);
    });

    el("empSelectAll").addEventListener("change", (e) => {
      if (e.target.checked) state.rows.forEach((r) => state.selectedIds.add(r.employee_id));
      else state.selectedIds.clear();
      renderTable();
    });
    el("empClearSelBtn").onclick = () => { state.selectedIds.clear(); renderTable(); };
    el("empBulkApproveTop").onclick = () => approveIds([...state.selectedIds]);
    el("empBulkApproveBtn").onclick = () => approveIds([...state.selectedIds]);
    el("empBulkInactiveBtn").onclick = () => setStatusForIds([...state.selectedIds], "Inactive");
    el("empBulkDeleteTop").onclick = () => confirmAndDeleteIds([...state.selectedIds]);
    el("empBulkDeleteBtn").onclick = () => confirmAndDeleteIds([...state.selectedIds]);

    // Excel buttons
    el("empDlTemplateBtn").onclick = () => downloadWithAuth(`${API_BASE}/excel/template`, "Employee_Master_Template.xlsx").catch((e) => notify(e.message, "error"));
    el("empSampleTemplateBtn").onclick = () => downloadWithAuth(`${API_BASE}/excel/sample`, "Employee_Master_Sample.xlsx").catch((e) => notify(e.message, "error"));
    el("empExportExcelBtn").onclick = () => {
      const p = new URLSearchParams();
      if (el("empSearch").value.trim()) p.set("q", el("empSearch").value.trim());
      if (el("empFilterDept").value) p.set("dept", el("empFilterDept").value);
      if (el("empFilterStatus").value) p.set("status", el("empFilterStatus").value);
      if (el("empFilterApproval").value) p.set("approval", el("empFilterApproval").value);
      downloadWithAuth(`${API_BASE}/excel/export?${p.toString()}`, "Employee_Master_Register.xlsx").catch((e) => notify(e.message, "error"));
    };
    el("empUploadExcelBtn").onclick = () => { resetExcelModal(); el("empExcelModal").hidden = false; };
    el("empImportRegBtn").onclick = openImportRegister;

    // Excel modal controls
    ["empExcelCloseX", "empExcelCloseBtn"].forEach((id) => { el(id).onclick = () => { el("empExcelModal").hidden = true; }; });
    const dz = el("empDropzone");
    const fi = el("empExcelFileInput");
    dz.onclick = () => fi.click();
    fi.onchange = () => handleExcelFile(fi.files?.[0]);
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("is-drag"); };
    dz.ondragleave = () => dz.classList.remove("is-drag");
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.classList.remove("is-drag");
      handleExcelFile(e.dataTransfer?.files?.[0]);
    };

    el("empValidateBtn").onclick = async () => {
      if (!state.excelBase64) return;
      el("empValidateBtn").disabled = true;
      el("empExcelPreview").innerHTML = "Validating workbook rows...";
      try {
        const res = await api(`${API_BASE}/excel/parse`, {
          method: "POST",
          body: JSON.stringify({ workbookBase64: state.excelBase64 })
        });
        state.excelParsed = res;
        el("empImportBtn").disabled = res.validCount === 0;
        el("empImportBtn").textContent = `Import Excel (${res.validCount} Valid)`;
        el("empDlErrorReportBtn").hidden = res.errorCount === 0;
        const errRows = (res.errors || []).slice(0, 100).map((er) =>
          `<tr><td class="num">${er.row}</td><td class="code">${esc(er.employee_code || "—")}</td><td>${esc(er.employee_name || "—")}</td><td style="color:#991b1b;">${esc((er.messages || []).join("; "))}</td></tr>`
        ).join("");
        el("empExcelPreview").innerHTML = `
          <div class="emp-summary-row">
            <div class="emp-stat"><strong>${res.totalRows}</strong><span>Total Rows</span></div>
            <div class="emp-stat is-ok"><strong>${res.validCount}</strong><span>Valid Rows</span></div>
            <div class="emp-stat is-err"><strong>${res.errorCount}</strong><span>Error Rows</span></div>
          </div>
          ${res.errorCount ? `
            <div style="max-height:220px;overflow:auto;border:1px solid #fca5a5;background:#fff;">
              <table class="emp-table" style="min-width:560px;">
                <thead><tr><th>Row #</th><th>Code</th><th>Name</th><th>Validation Error</th></tr></thead>
                <tbody>${errRows}</tbody>
              </table>
            </div>` : `<div style="padding:10px;background:#f0fdf4;border:1px solid #86efac;color:#166534;font-weight:600;">All rows passed validation! Click Import Excel to save.</div>`}`;
      } catch (e) {
        el("empExcelPreview").innerHTML = `<div style="color:#b91c1c;font-weight:600;">${esc(e.message)}</div>`;
      } finally {
        el("empValidateBtn").disabled = false;
      }
    };

    el("empDlErrorReportBtn").onclick = () => {
      if (!state.excelParsed?.errors?.length) return;
      downloadWithAuth(`${API_BASE}/excel/error-report`, "Employee_Import_Errors.xlsx", { errors: state.excelParsed.errors })
        .catch((e) => notify(e.message, "error"));
    };

    el("empImportBtn").onclick = async () => {
      if (!state.excelParsed?.validRows?.length) return;
      el("empImportBtn").disabled = true;
      try {
        const res = await api(`${API_BASE}/excel/import`, {
          method: "POST",
          body: JSON.stringify({
            file_name: state.excelFileName || "employees.xlsx",
            approval_status: el("empImportStatusSel").value,
            rows: state.excelParsed.validRows,
            errors: state.excelParsed.errors
          })
        });
        el("empExcelModal").hidden = true;
        await loadOptions();
        await loadRegister();
        notify(`Import complete: ${res.inserted} inserted, ${res.updated} updated, ${res.errorCount} errors.`, "ok");
      } catch (e) {
        notify(e.message, "error");
        el("empImportBtn").disabled = false;
      }
    };

    // View & Import Register modal controls
    ["empViewCloseX", "empViewCloseBtn"].forEach((id) => { el(id).onclick = () => { el("empViewModal").hidden = true; }; });
    el("empViewEditBtn").onclick = () => { el("empViewModal").hidden = true; loadEmployeeForEdit(activeViewEmployeeId); };
    el("empViewApproveBtn").onclick = async () => { el("empViewModal").hidden = true; await approveIds([activeViewEmployeeId]); };
    ["empImportRegCloseX", "empImportRegCloseBtn"].forEach((id) => { el(id).onclick = () => { el("empImportRegModal").hidden = true; }; });

    // Form actions & nav
    host.querySelectorAll(".emp-nav-item").forEach((btn) => {
      btn.onclick = () => {
        host.querySelectorAll(".emp-nav-item").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const target = el(btn.dataset.target);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });

    el("empAutoCodeBtn").onclick = async () => {
      try {
        const res = await api(`${API_BASE}/next-code`);
        el("emp_code").value = res.employee_code;
      } catch (e) {
        notify(e.message, "error");
      }
    };

    el("empPhotoBtn").onclick = () => el("empPhotoInput").click();
    el("empPhotoInput").onchange = async () => {
      const file = el("empPhotoInput").files?.[0];
      if (!file) return;
      if (file.size > 1.5 * 1024 * 1024) {
        notify("Profile photo must be smaller than 1.5 MB.", "error");
        el("empPhotoInput").value = "";
        return;
      }
      try {
        state.form.profile_photo = await fileToDataUrl(file);
        state.photoDirty = true;
        updatePhotoPreview();
      } catch (e) {
        notify(e.message, "error");
      }
      el("empPhotoInput").value = "";
    };
    el("empPhotoClearBtn").onclick = () => {
      state.form.profile_photo = "";
      state.photoDirty = true;
      updatePhotoPreview();
    };

    el("empSaveBtn").onclick = () => saveEmployee(false);
    el("empSaveDraftBtn").onclick = () => saveEmployee(true);
    el("empClearBtn").onclick = () => {
      state.documents = [];
      state.pendingDocs = [];
      fillForm(emptyForm());
      notify("Form cleared.", "info");
    };
    el("empCancelBtn").onclick = () => setView("register");
    el("empFormDeleteBtn").onclick = () => {
      const id = Number(state.form.employee_id);
      if (id > 0) confirmAndDeleteIds([id]);
    };
    el("empFormApproveBtn").onclick = () => {
      const id = Number(state.form.employee_id);
      if (id > 0) approveIds([id]);
    };

    // Scoped keyboard shortcuts (cleaned up when detached)
    const onKey = (e) => {
      if (!document.body.contains(el("empMasterRoot"))) {
        document.removeEventListener("keydown", onKey);
        return;
      }
      if (e.key === "Escape") {
        if (!el("empViewModal").hidden) { el("empViewModal").hidden = true; return; }
        if (!el("empExcelModal").hidden) { el("empExcelModal").hidden = true; return; }
        if (!el("empImportRegModal").hidden) { el("empImportRegModal").hidden = true; return; }
        closeAllCombos(null);
        return;
      }
      const winActive = el("empMasterRoot").closest(".erp-win-tab-pane")?.style.display !== "none";
      if (!winActive) return;
      if (e.key === "F4") { e.preventDefault(); setView("form"); }
      else if (e.key === "F5") { e.preventDefault(); setView("register"); loadRegister(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && state.view === "form") {
        e.preventDefault();
        saveEmployee(false);
      }
    };
    document.addEventListener("keydown", onKey);

    // Initial load
    fillForm(emptyForm());
    loadOptions().then(loadRegister);
    return true;
  }

  window.erpEmployeeMaster = { open };
})();
