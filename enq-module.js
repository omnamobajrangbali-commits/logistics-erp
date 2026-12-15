"use strict";
(() => {
    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function fmtDateTime(val) {
        if (!val) return "";
        const dt = new Date(val);
        if (Number.isNaN(dt.getTime())) return String(val);
        return dt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }

    function defaultLoadingPoint() {
        return {
            pinCode: "",
            city: "",
            state: "",
            addressLandmark: "",
            loadingResponsibility: "Customer",
            accessibility: "",
            approxHours: "",
            placementDateTime: ""
        };
    }

    function defaultUnloadingPoint() {
        return {
            pinCode: "",
            city: "",
            state: "",
            addressLandmark: "",
            unloadingResponsibility: "Customer",
            accessibility: "",
            approxHours: "",
            deliveryDeadline: "",
            ewayBillResponsibility: "Customer"
        };
    }

    window.erpEnquiryModule = function openEnquiryModule({ api, cid, home, status }) {
        const host = document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;
        host.classList.add("ef-fullscreen-host");

        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efEnquiryMaster" data-resource-code="OPS_ENQUIRY" data-form-code="ENQ-01" data-screen-code="ENQ-01">
            <header class="ef-title">
                <span>LOGISTICS ENQUIRY</span>
                <span class="erp-form-id-badge">FORM ID: ENQ-01</span>
                <span class="ef-branch-stamp" id="enqBranchStamp">ACTIVE BRANCH</span>
                <button type="button" class="ef-tcode-jump-btn" id="enqTcodeJump" title="Press Ctrl+K">T-CODE (Ctrl+K)</button>
                <button type="button" id="enqCloseModule" class="ef-back-to-fy">← BACK TO OPERATION</button>
            </header>

            <div class="ef-company-context">
                <div>
                    <span>SELECTED COMPANY</span>
                    <strong id="enqCompanyName"></strong>
                    <small id="enqCompanyCode"></small>
                </div>
                <div>
                    <button type="button" id="enqRegisterTabBtn" class="erp-btn erp-btn-secondary">ENQUIRY REGISTER</button>
                    <button type="button" id="enqNewTopBtn" class="erp-btn erp-btn-primary" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE">+ NEW ENQUIRY</button>
                </div>
            </div>

            <!-- VIEW 1: FULL-SCREEN ENQUIRY REGISTER -->
            <div id="enqRegisterView" class="ef-saas-register-view">
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="enqSearchInput" type="search" placeholder="Search by Enquiry No., Customer Name/Code, Commodity, Load Type or Source...">
                        <select id="enqStatusFilter" aria-label="Filter by enquiry status">
                            <option value="">All Statuses</option>
                            <option value="Draft">Draft</option>
                            <option value="Open">Open</option>
                            <option value="Quoted">Quoted</option>
                            <option value="Won">Won</option>
                            <option value="Lost">Lost</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions">
                        <button type="button" id="enqRefreshBtn" class="erp-btn erp-btn-secondary">REFRESH</button>
                        <button type="button" id="enqCreateBtn" class="erp-btn erp-btn-primary" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE">+ NEW ENQUIRY</button>
                    </div>
                </div>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>ENQUIRY REGISTER</h3>
                            <p>Track all freight &amp; logistics enquiries linked with registered Customer Master accounts</p>
                        </div>
                        <span class="ef-section-pill" id="enqTotalCountPill">0 Enquiries</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>ENQUIRY NO.</th>
                                    <th>DATE &amp; TIME</th>
                                    <th>CUSTOMER (CST-01)</th>
                                    <th>ORIGIN → DESTINATION</th>
                                    <th>COMMODITY &amp; QTY</th>
                                    <th>LOAD / VEHICLE</th>
                                    <th>STATUS</th>
                                    <th>ACTIONS</th>
                                </tr>
                            </thead>
                            <tbody id="enqRegisterRows"></tbody>
                        </table>
                    </div>
                </div>
                <div data-status class="ef-status"></div>
            </div>

            <!-- VIEW 2: 6-GROUP ENQUIRY ENTRY FORM -->
            <div id="enqFormView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>LOGISTICS ENQUIRY <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: ENQ-01</b></span>
                        <strong id="enqFormModeTitle">NEW ENQUIRY</strong>
                        <small class="ef-code">ENQUIRY NO.: <b id="enqNumberBadge">AUTO ON SAVE</b></small>
                    </div>
                    <div class="ef-form-toolbar-actions">
                        <button type="button" id="enqExpandAllBtn" class="erp-btn erp-btn-ghost">EXPAND ALL</button>
                        <button type="button" id="enqCollapseAllBtn" class="erp-btn erp-btn-ghost">COLLAPSE ALL</button>
                        <button type="button" id="enqBackToRegisterBtn" class="erp-btn erp-btn-secondary">← BACK TO ENQUIRY REGISTER</button>
                    </div>
                </div>

                <form id="enqForm" novalidate>
                    <section class="company-form-progress ef-saas-progress" id="enqFormProgress">
                        <div class="company-progress-header">
                            <div class="company-progress-title-group">
                                <span class="company-progress-eyebrow">LOGISTICS ENQUIRY ENTRY (ENQ-01)</span>
                                <strong class="company-progress-title">OVERALL FORM COMPLETION</strong>
                            </div>
                            <div class="company-progress-meter-group">
                                <div class="company-progress-meta">
                                    <span class="company-progress-counts" id="enqOverallCounts">0 / 0 Filled</span>
                                    <span class="company-progress-percent" id="enqOverallPercent">0%</span>
                                </div>
                                <div class="company-progress-track" id="enqProgressTrack" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                                    <span id="enqOverallFill"></span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <div class="ef-enq-jump-pills">
                        <button type="button" data-jump="1">01 · Header</button>
                        <button type="button" data-jump="2">02 · Customer (CST-01)</button>
                        <button type="button" data-jump="3">03 · Source &amp; Team</button>
                        <button type="button" data-jump="4">04 · Cargo &amp; Risk</button>
                        <button type="button" data-jump="5">05 · Dispatch &amp; Billing</button>
                        <button type="button" data-jump="6">06 · Loading &amp; Unloading</button>
                    </div>

                    <!-- GROUP 1: ENQUIRY HEADER -->
                    <section class="ef-enq-group is-open" data-enq-group="1">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">01</span>
                                <span class="ef-section-head-copy">
                                    <strong>ENQUIRY HEADER (AUTO-CONTROLLED)</strong>
                                    <small>Auto-generated enquiry reference number, timestamp &amp; lifecycle status</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="1">0 / 4</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-grid ef-grid-4">
                                <label class="ef-field"><span>ENQUIRY NUMBER (AUTO)</span><input id="enq_enquiry_number" readonly placeholder="ENQ-2026-XXXX"></label>
                                <label class="ef-field"><span>ENQUIRY DATE (AUTO)</span><input id="enq_enquiry_date" readonly></label>
                                <label class="ef-field"><span>ENQUIRY TIME (AUTO)</span><input id="enq_enquiry_time" readonly></label>
                                <label class="ef-field"><span>ENQUIRY STATUS</span>
                                    <select id="enq_enquiry_status">
                                        <option value="Draft">Draft</option>
                                        <option value="Open" selected>Open</option>
                                        <option value="Quoted">Quoted</option>
                                        <option value="Won">Won</option>
                                        <option value="Lost">Lost</option>
                                    </select>
                                </label>
                            </div>
                        </div>
                    </section>

                    <!-- GROUP 2: CUSTOMER DETAILS (STRICTLY LINKED TO CST-01) -->
                    <section class="ef-enq-group is-open" data-enq-group="2">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">02</span>
                                <span class="ef-section-head-copy">
                                    <strong>CUSTOMER DETAILS (LINKED TO CUSTOMER MASTER CST-01)</strong>
                                    <small>Strict registered customer picker — auto-fetches profile, contact &amp; live credit status</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="2">Select Customer</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-grid ef-grid-3">
                                <div class="ef-field ef-customer ef-full">
                                    <span>CUSTOMER NUMBER / SEARCH REGISTERED CUSTOMER (CST-01) *</span>
                                    <div class="ef-picker-row">
                                        <input id="enq_customer_picker" autocomplete="off" placeholder="Search by Customer ID (CUST-0001), Name, City or GSTIN...">
                                        <button type="button" id="enqOpenCstBtn" class="erp-btn erp-btn-secondary">+ Register New in CST-01</button>
                                    </div>
                                    <div id="enqCustomerSuggest" class="ef-suggest" hidden></div>
                                    <input id="enq_customer_id" type="hidden">
                                </div>
                                <label class="ef-field"><span>CUSTOMER NUMBER</span><input id="enq_customer_code" readonly placeholder="Select from CST-01"></label>
                                <label class="ef-field"><span>CUSTOMER NAME</span><input id="enq_customer_name" readonly placeholder="Auto-fetched from CST-01"></label>
                                <label class="ef-field"><span>CUSTOMER TYPE</span><input id="enq_customer_type" readonly placeholder="Auto-fetched"></label>
                                <label class="ef-field"><span>PRIMARY CONTACT PERSON</span><input id="enq_contact_person" maxlength="160" placeholder="Auto-fetched (editable)"></label>
                                <label class="ef-field"><span>CONTACT MOBILE</span><input id="enq_mobile" type="tel" maxlength="30" placeholder="Auto-fetched"></label>
                                <label class="ef-field"><span>CONTACT EMAIL</span><input id="enq_email" type="email" maxlength="180" placeholder="Auto-fetched"></label>
                            </div>
                            <div id="enqCreditBanner" class="ef-credit-banner is-unselected">
                                Select a registered customer from Customer Master (CST-01) to view live Credit Status &amp; Approval Indicator. Free-text customer entry is disabled.
                            </div>
                        </div>
                    </section>

                    <!-- GROUP 3: ENQUIRY SOURCE & INTERNAL ASSIGNMENT -->
                    <section class="ef-enq-group is-open" data-enq-group="3">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">03</span>
                                <span class="ef-section-head-copy">
                                    <strong>ENQUIRY SOURCE &amp; INTERNAL ASSIGNMENT</strong>
                                    <small>Lead channel, referral tracking &amp; internal branch/employee ownership</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="3">0 / 7</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-grid ef-grid-3">
                                <label class="ef-field"><span>ENQUIRY SOURCE</span>
                                    <select id="enq_enquiry_source">
                                        <option value="">Select Source</option>
                                        <option>Phone</option><option>Email</option><option>Website</option>
                                        <option>Reference</option><option>Tender</option><option>Existing Customer</option><option>Other</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>REFERENCE PERSON</span><input id="enq_reference_person" maxlength="160" placeholder="Referrer name"></label>
                                <label class="ef-field"><span>ENQUIRY RECEIVED BY (EMP ID)</span><input id="enq_received_by_emp_id" maxlength="80" placeholder="e.g. EMP-102"></label>
                                <label class="ef-field"><span>ENQUIRY HANDLED BY (EMP ID)</span><input id="enq_handled_by_emp_id" maxlength="80" placeholder="e.g. EMP-108"></label>
                                <label class="ef-field"><span>ASSIGNED BRANCH</span><input id="enq_assigned_branch" maxlength="120" placeholder="Branch name"></label>
                                <label class="ef-field"><span>ASSIGNED DEPARTMENT</span><input id="enq_assigned_department" maxlength="120" placeholder="e.g. FTL Operations"></label>
                                <label class="ef-field ef-full"><span>SOURCE REMARKS</span><input id="enq_source_remarks" maxlength="500" placeholder="Additional source notes or tender reference"></label>
                            </div>
                        </div>
                    </section>

                    <!-- GROUP 4: CARGO SPECIFICATIONS & RISK MATRIX -->
                    <section class="ef-enq-group is-open" data-enq-group="4">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">04</span>
                                <span class="ef-section-head-copy">
                                    <strong>CARGO / MATERIAL SPECIFICATIONS &amp; RISK MATRIX</strong>
                                    <small>Load specs, Liquid vs Non-Liquid dimensions, insurance, toll &amp; liability clauses</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="4">0 / 12</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-grid ef-grid-3">
                                <label class="ef-field"><span>LOAD TYPE</span>
                                    <select id="enq_load_type">
                                        <option value="Full Truck Load (FTL)">Full Truck Load (FTL)</option>
                                        <option value="Part Load (PTL)">Part Load (PTL)</option>
                                        <option value="Semi">Semi</option>
                                        <option value="ODC">ODC</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>COMMODITY / MATERIAL NAME *</span><input id="enq_commodity_name" required maxlength="200" placeholder="e.g. HR Steel Coils / Industrial Resin"></label>
                                <label class="ef-field"><span>TOTAL QUANTITY (IN TONS)</span><input id="enq_total_quantity_tons" type="number" min="0" step="0.001" placeholder="e.g. 28"></label>
                                <label class="ef-field"><span>MATERIAL NATURE</span>
                                    <select id="enq_material_nature">
                                        <option value="General">General</option><option value="Fragile">Fragile</option>
                                        <option value="Hazardous">Hazardous</option><option value="Perishable">Perishable</option>
                                        <option value="Bulk">Bulk</option><option value="Liquid">Liquid</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>MATERIAL PACKAGING TYPE</span>
                                    <select id="enq_packaging_type">
                                        <option value="Loose">Loose</option><option value="Bags">Bags</option>
                                        <option value="Drums">Drums</option><option value="Pallets">Pallets</option>
                                        <option value="Tanker">Tanker</option><option value="Boxes / Cartons">Boxes / Cartons</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>CARGO STATE (LIQUID VS. NON-LIQUID)</span>
                                    <select id="enq_is_liquid">
                                        <option value="false">NO — Non-Liquid Cargo</option>
                                        <option value="true">YES — Liquid Cargo</option>
                                    </select>
                                </label>
                            </div>

                            <!-- LIQUID CONDITIONAL PANEL -->
                            <div id="enqLiquidBox" class="ef-conditional-box" hidden>
                                <h4>LIQUID CARGO SPECIFICATIONS (TANKER / DRUM)</h4>
                                <div class="ef-grid">
                                    <label class="ef-field"><span>TANKER / DRUM SPECIFICATIONS</span><input id="enq_tanker_spec" maxlength="160" placeholder="e.g. SS 316 Insulated Tanker / 200L HDPE Drums"></label>
                                    <label class="ef-field"><span>KL CAPACITY (KILOLITRES)</span><input id="enq_kl_capacity" type="number" min="0" step="0.01" placeholder="e.g. 24"></label>
                                </div>
                            </div>

                            <!-- NON-LIQUID CONDITIONAL PANEL -->
                            <div id="enqNonLiquidBox" class="ef-conditional-box">
                                <h4>NON-LIQUID CARGO DIMENSIONS &amp; UNIT WEIGHT</h4>
                                <div class="ef-grid ef-grid-5">
                                    <label class="ef-field"><span>LENGTH</span><input id="enq_cargo_length" type="number" min="0" step="0.01" placeholder="L"></label>
                                    <label class="ef-field"><span>WIDTH</span><input id="enq_cargo_width" type="number" min="0" step="0.01" placeholder="W"></label>
                                    <label class="ef-field"><span>HEIGHT</span><input id="enq_cargo_height" type="number" min="0" step="0.01" placeholder="H"></label>
                                    <label class="ef-field"><span>UNIT</span>
                                        <select id="enq_dimension_unit"><option value="ft">ft</option><option value="m">m</option><option value="cm">cm</option></select>
                                    </label>
                                    <label class="ef-field"><span>WEIGHT PER UNIT (TON/KG)</span><input id="enq_weight_per_unit" type="number" min="0" step="0.001" placeholder="Weight/unit"></label>
                                </div>
                            </div>

                            <h4 class="ef-sub-heading">COMMERCIAL, TRANSIT RISK &amp; LIABILITY CLAUSES</h4>
                            <div class="ef-grid ef-grid-3">
                                <label class="ef-field"><span>TRANSIT INSURANCE RESPONSIBILITY</span>
                                    <select id="enq_transit_insurance_by">
                                        <option value="Customer">Customer</option><option value="Our Company">Our Company</option><option value="Shared">Shared</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>ROUTE TOLL &amp; BORDER TAX</span>
                                    <select id="enq_toll_border_tax_terms">
                                        <option value="Included in Freight">Included in Freight</option><option value="Extra at Actuals">Extra at Actuals</option><option value="Customer">Customer</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>SPECIAL VEHICLE DEMAND</span>
                                    <select id="enq_special_vehicle_demand">
                                        <option value="">Standard Open Truck</option><option>32ft MXL</option><option>32ft SXL</option>
                                        <option>Container</option><option>Flatbed</option><option>Hydraulic</option><option>40ft High Bed Trailer</option><option>Tanker</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>SPECIAL VEHICLE LICENSE / PERMIT?</span>
                                    <select id="enq_special_vehicle_permit_required">
                                        <option value="false">No</option><option value="true">Yes</option>
                                    </select>
                                </label>
                                <label class="ef-field" id="enqPermitDetailsWrap" hidden><span>PERMIT / ODC ESCORT DETAILS</span><input id="enq_special_vehicle_permit_details" maxlength="200" placeholder="Specify state/ODC permit"></label>
                                <label class="ef-field"><span>SPECIAL DRIVER TRAINING / LICENSE?</span>
                                    <select id="enq_special_driver_training_required">
                                        <option value="false">No</option><option value="true">Yes (e.g. Hazmat)</option>
                                    </select>
                                </label>
                                <label class="ef-field" id="enqDriverDetailsWrap" hidden><span>DRIVER CERTIFICATION DETAILS</span><input id="enq_special_driver_training_details" maxlength="200" placeholder="e.g. Hazardous Goods Endorsement"></label>
                                <label class="ef-field"><span>FREE COMPANY TOLERANCE LIMIT</span><input id="enq_damage_tolerance_limit" maxlength="120" placeholder="e.g. 0.5% Shortage / Moisture"></label>
                                <label class="ef-field"><span>PENALTY / DEDUCTION RATE</span><input id="enq_damage_penalty_rate" maxlength="120" placeholder="Rate beyond tolerance"></label>
                                <label class="ef-field"><span>MAX LIABILITY CAP</span><input id="enq_max_liability_cap" maxlength="120" placeholder="e.g. Invoice Value / ₹5,00,000"></label>
                            </div>
                        </div>
                    </section>

                    <!-- GROUP 5: DISPATCH SCHEDULE, FLEET & BILLING TERMS -->
                    <section class="ef-enq-group is-open" data-enq-group="5">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">05</span>
                                <span class="ef-section-head-copy">
                                    <strong>DISPATCH SCHEDULE, FLEET &amp; BILLING TERMS</strong>
                                    <small>Fleet sizing, dispatch cadence, return load turnaround &amp; POD billing milestone</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="5">0 / 7</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-grid ef-grid-3">
                                <label class="ef-field"><span>TOTAL EXPECTED GOODS VOLUME</span><input id="enq_total_expected_volume" maxlength="120" placeholder="e.g. 150 MT / Month"></label>
                                <label class="ef-field"><span>EXPECTED NUMBER OF VEHICLES</span><input id="enq_expected_vehicle_count" type="number" min="1" step="1" placeholder="e.g. 2"></label>
                                <label class="ef-field"><span>DISPATCH PATTERN</span>
                                    <select id="enq_dispatch_pattern">
                                        <option value="Single Bulk Dispatch">Single Bulk Dispatch</option>
                                        <option value="Regular Daily-Weekly Schedule">Regular Daily-Weekly Schedule</option>
                                        <option value="Staggered with Gap">Staggered with Gap</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>GAP / FREQUENCY NOTES</span><input id="enq_dispatch_frequency_notes" maxlength="250" placeholder="e.g. 2 trucks every Monday &amp; Thursday"></label>
                                <label class="ef-field"><span>RETURN LOAD ALLOWED</span>
                                    <select id="enq_return_load_allowed">
                                        <option value="false">No</option>
                                        <option value="true">Yes</option>
                                    </select>
                                </label>
                                <label class="ef-field" id="enqReturnTatWrap" hidden><span>EXPECTED RETURN TURNAROUND TIME</span><input id="enq_return_turnaround_time" maxlength="120" placeholder="e.g. 7 Days Round Trip"></label>
                                <label class="ef-field"><span>BILLING MILESTONE</span>
                                    <select id="enq_billing_milestone">
                                        <option value="On Loading">On Loading</option>
                                        <option value="On POD Submission" selected>On POD Submission</option>
                                        <option value="Monthly Cycle">Monthly Cycle</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>POD REQUIREMENT</span>
                                    <select id="enq_pod_requirement">
                                        <option value="Digital / Online POD">Digital / Online POD</option>
                                        <option value="Physical Hard-Copy POD">Physical Hard-Copy POD</option>
                                    </select>
                                </label>
                            </div>
                        </div>
                    </section>

                    <!-- GROUP 6: MULTI-POINT LOADING & UNLOADING -->
                    <section class="ef-enq-group is-open" data-enq-group="6">
                        <button type="button" class="ef-enq-group-toggle" aria-expanded="true">
                            <span class="ef-section-head-left">
                                <span class="ef-section-badge">06</span>
                                <span class="ef-section-head-copy">
                                    <strong>MULTI-POINT LOADING (ORIGIN) &amp; UNLOADING (DESTINATION)</strong>
                                    <small>Repeatable pickup &amp; delivery points with PIN auto-fetch, placement time &amp; E-Way Bill terms</small>
                                </span>
                            </span>
                            <span class="ef-enq-toggle-right">
                                <span class="ef-section-pill" data-enq-pill="6">1 Load · 1 Unload</span>
                                <span class="ef-chevron">▾</span>
                            </span>
                        </button>
                        <div class="ef-enq-group-body">
                            <div class="ef-repeater-header">
                                <div>
                                    <h4>LOADING POINTS (ORIGIN)</h4>
                                    <p>Add one or more loading points with placement schedule and site accessibility</p>
                                </div>
                                <button type="button" id="enqAddLoadingBtn" class="erp-btn erp-btn-secondary">+ Add Loading Location</button>
                            </div>
                            <div id="enqLoadingList" class="ef-repeater-list"></div>

                            <div class="ef-repeater-header">
                                <div>
                                    <h4>UNLOADING POINTS (DESTINATION)</h4>
                                    <p>Add one or more unloading points with delivery deadline and E-Way Bill responsibility</p>
                                </div>
                                <button type="button" id="enqAddUnloadingBtn" class="erp-btn erp-btn-secondary">+ Add Unloading Location</button>
                            </div>
                            <div id="enqUnloadingList" class="ef-repeater-list"></div>
                        </div>
                    </section>

                    <div class="ef-branch-sticky-footer erp-sticky-footer">
                        <div class="ef-footer-left">
                            <div data-status class="ef-status"></div>
                        </div>
                        <div class="erp-footer-actions ef-branch-form-actions">
                            <button type="button" id="enqCancelBtn" class="erp-btn erp-btn-secondary">CANCEL</button>
                            <button type="button" id="enqResetBtn" class="erp-btn erp-btn-ghost">RESET</button>
                            <button type="submit" id="enqSaveBtn" class="erp-btn erp-btn-primary" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE">SAVE ENQUIRY</button>
                        </div>
                    </div>
                </form>
            </div>
        </section>`;

        const root = document.getElementById("efEnquiryMaster");
        const regView = document.getElementById("enqRegisterView");
        const formView = document.getElementById("enqFormView");

        let enquiriesList = [];
        let customersCatalog = [];
        let editingEnquiryId = null;
        let editingSnapshot = null;
        let formMode = "new";
        let loadingPoints = [defaultLoadingPoint()];
        let unloadingPoints = [defaultUnloadingPoint()];

        const showBranch = () => {
            const stamp = document.getElementById("enqBranchStamp");
            if (stamp) stamp.textContent = "ACTIVE BRANCH: " + (window.erpBranch?.activeName() || "NOT SELECTED") + " · " + (document.documentElement.dataset.activeBranchCode || "");
        };
        showBranch();
        document.addEventListener("erp:branchchange", showBranch);

        document.getElementById("enqCompanyName").textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";
        document.getElementById("enqCompanyCode").textContent = "COMPANY CODE: RJ-CMP-" + String(cid()).padStart(4, "0");
        document.getElementById("enqTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("enqCloseModule").onclick = () => {
            host.classList.remove("ef-fullscreen-host");
            home("OPS");
        };

        // Group Accordion Toggles & Quick Jump Pills
        function setGroupOpen(groupNode, open) {
            groupNode.classList.toggle("is-open", open);
            const body = groupNode.querySelector(".ef-enq-group-body");
            const btn = groupNode.querySelector(".ef-enq-group-toggle");
            if (body) body.hidden = !open;
            if (btn) btn.setAttribute("aria-expanded", String(open));
        }

        root.querySelectorAll(".ef-enq-group").forEach(grp => {
            grp.querySelector(".ef-enq-group-toggle").addEventListener("click", () => {
                setGroupOpen(grp, !grp.classList.contains("is-open"));
            });
        });

        root.querySelectorAll("[data-jump]").forEach(btn => {
            btn.addEventListener("click", () => {
                const grp = root.querySelector(`.ef-enq-group[data-enq-group="${btn.dataset.jump}"]`);
                if (!grp) return;
                setGroupOpen(grp, true);
                grp.scrollIntoView({ behavior: "smooth", block: "start" });
            });
        });

        document.getElementById("enqExpandAllBtn").onclick = () => root.querySelectorAll(".ef-enq-group").forEach(g => setGroupOpen(g, true));
        document.getElementById("enqCollapseAllBtn").onclick = () => root.querySelectorAll(".ef-enq-group").forEach(g => setGroupOpen(g, false));

        // Strict Customer Master (CST-01) Searchable Picker
        const pickerInput = document.getElementById("enq_customer_picker");
        const suggestBox = document.getElementById("enqCustomerSuggest");
        const custIdHidden = document.getElementById("enq_customer_id");
        const creditBanner = document.getElementById("enqCreditBanner");

        function updateCreditBanner(cust) {
            if (!cust) {
                creditBanner.className = "ef-credit-banner is-unselected";
                creditBanner.textContent = "Select a registered customer from Customer Master (CST-01) to view live Credit Status & Approval Indicator. Free-text customer entry is disabled.";
                return;
            }
            const cStatus = cust.customer_status || "Active";
            const blocked = String(cStatus).toLowerCase() === "blocked";
            creditBanner.className = "ef-credit-banner " + (blocked ? "is-blocked" : "is-approved");
            creditBanner.replaceChildren();
            const badge = el("strong", "", `CREDIT STATUS: ${cStatus.toUpperCase()} · ${cust.payment_terms || "Credit"} (${cust.credit_days ?? 0} Days)`);
            const details = el("span", "", `Sanctioned Limit: ${cust.default_currency === "USD" ? "$" : "₹"}${Number(cust.credit_limit || 0).toLocaleString("en-IN")} · KYC Verification: ${cust.overall_verification_status || "Pending"}`);
            creditBanner.append(badge, details);
        }

        function selectCustomer(c) {
            custIdHidden.value = String(c.customer_id);
            pickerInput.value = `${c.customer_code} · ${c.customer_name}`;
            document.getElementById("enq_customer_code").value = c.customer_code || "";
            document.getElementById("enq_customer_name").value = c.customer_name || "";
            document.getElementById("enq_customer_type").value = c.customer_type || "";
            document.getElementById("enq_contact_person").value = c.primary_contact_person || "";
            document.getElementById("enq_mobile").value = c.mobile_number || "";
            document.getElementById("enq_email").value = c.email_address || "";
            suggestBox.hidden = true;
            updateCreditBanner(c);
            refreshProgress();
        }

        function renderCustomerSuggestions(query) {
            const q = String(query || "").trim().toLowerCase();
            const matches = customersCatalog.filter(c =>
                !q || [c.customer_code, c.customer_name, c.trade_name, c.city, c.gstin_number].some(v => String(v || "").toLowerCase().includes(q))
            ).slice(0, 12);
            suggestBox.replaceChildren();
            if (!matches.length) {
                const empty = el("div", "ef-suggestion");
                empty.append(el("b", "", "No matching customer in CST-01"), el("small", "", "Use '+ Register New in CST-01' to onboard customer first."));
                suggestBox.append(empty);
            } else {
                matches.forEach(c => {
                    const btn = el("button", "ef-suggestion");
                    btn.type = "button";
                    btn.append(
                        el("b", "", `${c.customer_code} — ${c.customer_name}`),
                        el("small", "", `${c.customer_type || "Customer"} · ${c.city || ""} · ${c.payment_terms || "Credit"} (${c.credit_days ?? 0}d) · ${c.customer_status || "Active"}`)
                    );
                    btn.onclick = () => selectCustomer(c);
                    suggestBox.append(btn);
                });
            }
            suggestBox.hidden = false;
        }

        pickerInput.addEventListener("focus", () => {
            if (formMode !== "view") renderCustomerSuggestions(pickerInput.value);
        });
        pickerInput.addEventListener("input", () => {
            custIdHidden.value = "";
            document.getElementById("enq_customer_code").value = "";
            document.getElementById("enq_customer_name").value = "";
            document.getElementById("enq_customer_type").value = "";
            updateCreditBanner(null);
            renderCustomerSuggestions(pickerInput.value);
            refreshProgress();
        });
        document.addEventListener("click", e => {
            if (!e.target.closest?.("#enq_customer_picker, #enqCustomerSuggest")) suggestBox.hidden = true;
        });

        document.getElementById("enqOpenCstBtn").onclick = () => window.erpTcodeRouter?.open("CST-01");

        // Conditional toggles: Liquid vs Non-Liquid, Permit, Driver Training, Return Load
        const liquidSel = document.getElementById("enq_is_liquid");
        const liquidBox = document.getElementById("enqLiquidBox");
        const nonLiquidBox = document.getElementById("enqNonLiquidBox");
        function syncCargoState() {
            const isLiq = liquidSel.value === "true";
            liquidBox.hidden = !isLiq;
            nonLiquidBox.hidden = isLiq;
        }
        liquidSel.addEventListener("change", () => { syncCargoState(); refreshProgress(); });

        const permitSel = document.getElementById("enq_special_vehicle_permit_required");
        const permitWrap = document.getElementById("enqPermitDetailsWrap");
        const driverSel = document.getElementById("enq_special_driver_training_required");
        const driverWrap = document.getElementById("enqDriverDetailsWrap");
        const returnSel = document.getElementById("enq_return_load_allowed");
        const returnWrap = document.getElementById("enqReturnTatWrap");

        function syncConditionals() {
            permitWrap.hidden = permitSel.value !== "true";
            driverWrap.hidden = driverSel.value !== "true";
            returnWrap.hidden = returnSel.value !== "true";
        }
        [permitSel, driverSel, returnSel].forEach(s => s.addEventListener("change", () => { syncConditionals(); refreshProgress(); }));

        // Repeatable Loading & Unloading Points
        async function lookupPin(pin, pt, rerender) {
            if (!/^\d{6}$/.test(pin)) return;
            try {
                const r = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/pincode/" + pin, { cache: "no-store" });
                const d = await r.json();
                const resObj = Array.isArray(d) ? d[0] : d;
                if (resObj?.Status === "Success" && resObj.PostOffice?.length) {
                    const po = resObj.PostOffice[0];
                    pt.city = po.District || po.Block || po.Name || pt.city;
                    pt.state = po.State || pt.state;
                    rerender();
                }
            } catch {}
        }

        function renderPoints(listData, containerId, kind) {
            const box = document.getElementById(containerId);
            box.replaceChildren();
            listData.forEach((pt, idx) => {
                const card = el("div", "ef-repeater-card");
                const head = el("div", "ef-repeater-card-head");
                head.append(el("strong", "", `${kind === "loading" ? "Loading" : "Unloading"} Point #${idx + 1}`));
                if (formMode !== "view" && listData.length > 1) {
                    const rm = el("button", "erp-btn erp-btn-ghost ef-btn-sm", "Remove");
                    rm.type = "button";
                    rm.onclick = () => {
                        listData.splice(idx, 1);
                        renderPoints(listData, containerId, kind);
                        refreshProgress();
                    };
                    head.append(rm);
                }

                const grid = el("div", "ef-grid ef-grid-4");
                const makeInp = (label, key, placeholder, type = "text", full = false) => {
                    const w = el("label", "ef-field" + (full ? " ef-full" : ""));
                    w.append(el("span", "", label));
                    const inp = el("input");
                    inp.type = type;
                    inp.value = pt[key] || "";
                    inp.placeholder = placeholder || "";
                    inp.disabled = formMode === "view";
                    inp.oninput = () => { pt[key] = inp.value; refreshProgress(); };
                    if (key === "pinCode") {
                        inp.maxLength = 6;
                        inp.oninput = () => {
                            pt.pinCode = inp.value.replace(/\D/g, "").slice(0, 6);
                            inp.value = pt.pinCode;
                            if (pt.pinCode.length === 6) lookupPin(pt.pinCode, pt, () => renderPoints(listData, containerId, kind));
                            refreshProgress();
                        };
                    }
                    w.append(inp);
                    grid.append(w);
                };

                const makeSel = (label, key, options) => {
                    const w = el("label", "ef-field");
                    w.append(el("span", "", label));
                    const sel = el("select");
                    options.forEach(o => { const opt = document.createElement("option"); opt.value = o; opt.textContent = o; sel.append(opt); });
                    sel.value = pt[key] || options[0];
                    sel.disabled = formMode === "view";
                    sel.onchange = () => { pt[key] = sel.value; };
                    w.append(sel);
                    grid.append(w);
                };

                makeInp("PIN CODE *", "pinCode", "6-digit PIN");
                makeInp("CITY", "city", "City");
                makeInp("STATE", "state", "State");
                if (kind === "loading") {
                    makeSel("LOADING RESPONSIBILITY", "loadingResponsibility", ["Customer", "Company", "Labor Extra"]);
                    makeInp("SITE ACCESSIBILITY", "accessibility", "e.g. 24x7 Crane / 10-Whl Entry");
                    makeInp("APPROX LOADING TIME (HRS)", "approxHours", "e.g. 3", "number");
                    makeInp("REQUIRED PLACEMENT DATE & TIME", "placementDateTime", "", "datetime-local");
                } else {
                    makeSel("UNLOADING RESPONSIBILITY", "unloadingResponsibility", ["Customer", "Company"]);
                    makeInp("SITE ACCESSIBILITY", "accessibility", "e.g. Night Entry / Forklift");
                    makeInp("APPROX UNLOADING TIME (HRS)", "approxHours", "e.g. 4", "number");
                    makeInp("EXPECTED DELIVERY DEADLINE", "deliveryDeadline", "", "datetime-local");
                    makeSel("E-WAY BILL RESPONSIBILITY", "ewayBillResponsibility", ["Customer", "Company", "Both"]);
                }
                makeInp("FULL ADDRESS & LANDMARK", "addressLandmark", "Factory gate, industrial estate & landmark", "text", true);

                card.append(head, grid);
                box.append(card);
            });
        }

        document.getElementById("enqAddLoadingBtn").onclick = () => {
            if (formMode === "view") return;
            loadingPoints.push(defaultLoadingPoint());
            renderPoints(loadingPoints, "enqLoadingList", "loading");
            refreshProgress();
        };
        document.getElementById("enqAddUnloadingBtn").onclick = () => {
            if (formMode === "view") return;
            unloadingPoints.push(defaultUnloadingPoint());
            renderPoints(unloadingPoints, "enqUnloadingList", "unloading");
            refreshProgress();
        };

        function refreshProgress() {
            let totalAll = 0, filledAll = 0;
            root.querySelectorAll(".ef-enq-group").forEach(grp => {
                const idx = grp.dataset.enqGroup;
                const pill = grp.querySelector(`[data-enq-pill="${idx}"]`);
                if (idx === "6") {
                    if (pill) {
                        pill.textContent = `${loadingPoints.length} Load · ${unloadingPoints.length} Unload`;
                        const ok = loadingPoints.every(p => /^\d{6}$/.test(p.pinCode)) && unloadingPoints.every(p => /^\d{6}$/.test(p.pinCode));
                        pill.classList.toggle("is-complete", ok);
                    }
                    totalAll += loadingPoints.length + unloadingPoints.length;
                    filledAll += loadingPoints.filter(p => /^\d{6}$/.test(p.pinCode)).length + unloadingPoints.filter(p => /^\d{6}$/.test(p.pinCode)).length;
                    return;
                }
                const fields = Array.from(grp.querySelectorAll("input, select, textarea"))
                    .filter(f => !f.disabled && !f.closest("[hidden]") && f.type !== "hidden" && f.type !== "button");
                const filled = fields.filter(f => String(f.value || "").trim() !== "").length;
                totalAll += fields.length;
                filledAll += filled;
                if (pill) {
                    if (idx === "2") {
                        pill.textContent = custIdHidden.value ? "Customer Linked ✓" : "Select Customer";
                        pill.classList.toggle("is-complete", Boolean(custIdHidden.value));
                    } else {
                        pill.textContent = `${filled} / ${fields.length}`;
                        pill.classList.toggle("is-complete", fields.length > 0 && filled === fields.length);
                    }
                }
            });
            const pct = totalAll ? Math.round((filledAll / totalAll) * 100) : 0;
            document.getElementById("enqOverallFill").style.width = pct + "%";
            document.getElementById("enqOverallPercent").textContent = pct + "%";
            document.getElementById("enqOverallCounts").textContent = `${filledAll} / ${totalAll} Filled`;
            document.getElementById("enqProgressTrack").setAttribute("aria-valuenow", String(pct));
            document.getElementById("enqFormProgress").classList.toggle("is-complete", totalAll > 0 && filledAll === totalAll);
        }

        document.getElementById("enqForm").addEventListener("input", refreshProgress);
        document.getElementById("enqForm").addEventListener("change", refreshProgress);

        function showRegisterView() {
            regView.hidden = false;
            formView.hidden = true;
            editingEnquiryId = null;
            editingSnapshot = null;
        }

        function setFormMode(mode) {
            formMode = mode;
            const ro = mode === "view";
            document.getElementById("enqFormModeTitle").textContent = mode === "new" ? "NEW ENQUIRY" : mode === "edit" ? "EDIT ENQUIRY" : "VIEW ENQUIRY";
            document.getElementById("enqSaveBtn").hidden = ro;
            document.getElementById("enqSaveBtn").textContent = mode === "new" ? "SAVE ENQUIRY" : "SAVE CHANGES";
            document.getElementById("enqResetBtn").hidden = ro;
            document.getElementById("enqCancelBtn").textContent = ro ? "BACK TO REGISTER" : "CANCEL";
            document.getElementById("enqAddLoadingBtn").hidden = ro;
            document.getElementById("enqAddUnloadingBtn").hidden = ro;
            root.querySelectorAll("#enqForm input, #enqForm select, #enqForm textarea").forEach(n => {
                if (["enq_enquiry_number", "enq_enquiry_date", "enq_enquiry_time", "enq_customer_code", "enq_customer_name", "enq_customer_type"].includes(n.id)) return;
                n.disabled = ro;
            });
            renderPoints(loadingPoints, "enqLoadingList", "loading");
            renderPoints(unloadingPoints, "enqUnloadingList", "unloading");
        }

        function applyEnquiryData(e) {
            const setVal = (id, v) => { const n = document.getElementById(id); if (n) n.value = v ?? ""; };
            const now = new Date();
            setVal("enq_enquiry_number", e.enquiry_number || "");
            document.getElementById("enqNumberBadge").textContent = e.enquiry_number || "AUTO ON SAVE";
            setVal("enq_enquiry_date", e.enquiry_date ? String(e.enquiry_date).slice(0, 10) : now.toISOString().slice(0, 10));
            setVal("enq_enquiry_time", e.enquiry_time || now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }));
            setVal("enq_enquiry_status", e.enquiry_status || "Open");

            if (e.customer_id) {
                custIdHidden.value = String(e.customer_id);
                pickerInput.value = `${e.customer_code || ("CUST-" + e.customer_id)} · ${e.customer_name || ""}`;
                setVal("enq_customer_code", e.customer_code || "");
                setVal("enq_customer_name", e.customer_name || "");
                setVal("enq_customer_type", e.customer_type || "");
                setVal("enq_contact_person", e.contact_person || "");
                setVal("enq_mobile", e.mobile || "");
                setVal("enq_email", e.email || "");
                const matched = customersCatalog.find(c => c.customer_id === Number(e.customer_id));
                updateCreditBanner(matched || e.credit_status_snapshot || null);
            } else {
                custIdHidden.value = "";
                pickerInput.value = "";
                setVal("enq_customer_code", "");
                setVal("enq_customer_name", "");
                setVal("enq_customer_type", "");
                setVal("enq_contact_person", "");
                setVal("enq_mobile", "");
                setVal("enq_email", "");
                updateCreditBanner(null);
            }

            setVal("enq_enquiry_source", e.enquiry_source || "");
            setVal("enq_reference_person", e.reference_person || "");
            setVal("enq_source_remarks", e.source_remarks || "");
            setVal("enq_received_by_emp_id", e.received_by_emp_id || "");
            setVal("enq_handled_by_emp_id", e.handled_by_emp_id || "");
            setVal("enq_assigned_branch", e.assigned_branch || window.erpBranch?.activeName() || "");
            setVal("enq_assigned_department", e.assigned_department || "");

            setVal("enq_load_type", e.load_type || "Full Truck Load (FTL)");
            setVal("enq_commodity_name", e.commodity_name || "");
            setVal("enq_total_quantity_tons", e.total_quantity_tons ?? "");
            setVal("enq_material_nature", e.material_nature || "General");
            setVal("enq_packaging_type", e.packaging_type || "Loose");
            setVal("enq_is_liquid", e.is_liquid ? "true" : "false");
            setVal("enq_tanker_spec", e.tanker_spec || "");
            setVal("enq_kl_capacity", e.kl_capacity ?? "");
            setVal("enq_cargo_length", e.cargo_length ?? "");
            setVal("enq_cargo_width", e.cargo_width ?? "");
            setVal("enq_cargo_height", e.cargo_height ?? "");
            setVal("enq_dimension_unit", e.dimension_unit || "ft");
            setVal("enq_weight_per_unit", e.weight_per_unit ?? "");

            setVal("enq_transit_insurance_by", e.transit_insurance_by || "Customer");
            setVal("enq_toll_border_tax_terms", e.toll_border_tax_terms || "Included in Freight");
            setVal("enq_special_vehicle_demand", e.special_vehicle_demand || "");
            setVal("enq_special_vehicle_permit_required", e.special_vehicle_permit_required ? "true" : "false");
            setVal("enq_special_vehicle_permit_details", e.special_vehicle_permit_details || "");
            setVal("enq_special_driver_training_required", e.special_driver_training_required ? "true" : "false");
            setVal("enq_special_driver_training_details", e.special_driver_training_details || "");
            setVal("enq_damage_tolerance_limit", e.damage_tolerance_limit || "");
            setVal("enq_damage_penalty_rate", e.damage_penalty_rate || "");
            setVal("enq_max_liability_cap", e.max_liability_cap || "");

            setVal("enq_total_expected_volume", e.total_expected_volume || "");
            setVal("enq_expected_vehicle_count", e.expected_vehicle_count ?? "");
            setVal("enq_dispatch_pattern", e.dispatch_pattern || "Single Bulk Dispatch");
            setVal("enq_dispatch_frequency_notes", e.dispatch_frequency_notes || "");
            setVal("enq_return_load_allowed", e.return_load_allowed ? "true" : "false");
            setVal("enq_return_turnaround_time", e.return_turnaround_time || "");
            setVal("enq_billing_milestone", e.billing_milestone || "On POD Submission");
            setVal("enq_pod_requirement", e.pod_requirement || "Digital / Online POD");

            loadingPoints = Array.isArray(e.loading_points) && e.loading_points.length ? JSON.parse(JSON.stringify(e.loading_points)) : [defaultLoadingPoint()];
            unloadingPoints = Array.isArray(e.unloading_points) && e.unloading_points.length ? JSON.parse(JSON.stringify(e.unloading_points)) : [defaultUnloadingPoint()];

            syncCargoState();
            syncConditionals();
            renderPoints(loadingPoints, "enqLoadingList", "loading");
            renderPoints(unloadingPoints, "enqUnloadingList", "unloading");
            refreshProgress();
        }

        function collectPayload() {
            const g = id => (document.getElementById(id)?.value || "").trim();
            return {
                enquiry_id: editingEnquiryId || undefined,
                enquiry_time: g("enq_enquiry_time"),
                enquiry_status: g("enq_enquiry_status") || "Open",
                customer_id: custIdHidden.value ? Number(custIdHidden.value) : null,
                contact_person: g("enq_contact_person"),
                mobile: g("enq_mobile"),
                email: g("enq_email"),
                enquiry_source: g("enq_enquiry_source"),
                reference_person: g("enq_reference_person"),
                source_remarks: g("enq_source_remarks"),
                received_by_emp_id: g("enq_received_by_emp_id"),
                handled_by_emp_id: g("enq_handled_by_emp_id"),
                assigned_branch: g("enq_assigned_branch"),
                assigned_department: g("enq_assigned_department"),
                load_type: g("enq_load_type"),
                commodity_name: g("enq_commodity_name"),
                total_quantity_tons: g("enq_total_quantity_tons") === "" ? null : Number(g("enq_total_quantity_tons")),
                material_nature: g("enq_material_nature"),
                packaging_type: g("enq_packaging_type"),
                is_liquid: g("enq_is_liquid") === "true",
                tanker_spec: g("enq_tanker_spec"),
                kl_capacity: g("enq_kl_capacity") === "" ? null : Number(g("enq_kl_capacity")),
                cargo_length: g("enq_cargo_length") === "" ? null : Number(g("enq_cargo_length")),
                cargo_width: g("enq_cargo_width") === "" ? null : Number(g("enq_cargo_width")),
                cargo_height: g("enq_cargo_height") === "" ? null : Number(g("enq_cargo_height")),
                dimension_unit: g("enq_dimension_unit") || "ft",
                weight_per_unit: g("enq_weight_per_unit") === "" ? null : Number(g("enq_weight_per_unit")),
                transit_insurance_by: g("enq_transit_insurance_by"),
                toll_border_tax_terms: g("enq_toll_border_tax_terms"),
                special_vehicle_demand: g("enq_special_vehicle_demand"),
                special_vehicle_permit_required: g("enq_special_vehicle_permit_required") === "true",
                special_vehicle_permit_details: g("enq_special_vehicle_permit_details"),
                special_driver_training_required: g("enq_special_driver_training_required") === "true",
                special_driver_training_details: g("enq_special_driver_training_details"),
                damage_tolerance_limit: g("enq_damage_tolerance_limit"),
                damage_penalty_rate: g("enq_damage_penalty_rate"),
                max_liability_cap: g("enq_max_liability_cap"),
                total_expected_volume: g("enq_total_expected_volume"),
                expected_vehicle_count: g("enq_expected_vehicle_count") === "" ? null : Number(g("enq_expected_vehicle_count")),
                dispatch_pattern: g("enq_dispatch_pattern"),
                dispatch_frequency_notes: g("enq_dispatch_frequency_notes"),
                return_load_allowed: g("enq_return_load_allowed") === "true",
                return_turnaround_time: g("enq_return_turnaround_time"),
                billing_milestone: g("enq_billing_milestone"),
                pod_requirement: g("enq_pod_requirement"),
                loading_points: loadingPoints,
                unloading_points: unloadingPoints
            };
        }

        function openNewEnquiry() {
            regView.hidden = true;
            formView.hidden = false;
            editingEnquiryId = null;
            editingSnapshot = null;
            applyEnquiryData({});
            setFormMode("new");
            root.querySelectorAll(".ef-enq-group").forEach(g => setGroupOpen(g, true));
            status(root, "NEW ENQUIRY ENTRY (ENQ-01)");
        }

        async function openEnquiry(id, mode = "edit") {
            try {
                const res = await api("/api/enq/enquiries/" + id);
                editingEnquiryId = res.enquiry.enquiry_id;
                editingSnapshot = JSON.parse(JSON.stringify(res.enquiry));
                regView.hidden = true;
                formView.hidden = false;
                applyEnquiryData(res.enquiry);
                setFormMode(mode);
                root.querySelectorAll(".ef-enq-group").forEach(g => setGroupOpen(g, true));
                status(root, `${res.enquiry.enquiry_number} LOADED`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        function renderRegister() {
            const q = document.getElementById("enqSearchInput").value.trim().toLowerCase();
            const st = document.getElementById("enqStatusFilter").value.trim().toLowerCase();
            const filtered = enquiriesList.filter(e => {
                if (st && String(e.enquiry_status || "").toLowerCase() !== st) return false;
                if (!q) return true;
                return [e.enquiry_number, e.customer_name, e.customer_code, e.commodity_name, e.load_type, e.enquiry_source]
                    .some(v => String(v || "").toLowerCase().includes(q));
            });

            document.getElementById("enqTotalCountPill").textContent = `${filtered.length} Enquiries`;
            const tbody = document.getElementById("enqRegisterRows");
            tbody.replaceChildren();
            if (!filtered.length) {
                const tr = el("tr");
                const td = el("td", "", "NO ENQUIRIES FOUND. CLICK '+ NEW ENQUIRY' TO CREATE ONE.");
                td.colSpan = 8;
                tr.append(td);
                tbody.append(tr);
                return;
            }

            filtered.forEach(e => {
                const tr = el("tr", "ef-branch-row");
                const firstLoad = Array.isArray(e.loading_points) && e.loading_points[0] ? e.loading_points[0] : {};
                const firstUnload = Array.isArray(e.unloading_points) && e.unloading_points[0] ? e.unloading_points[0] : {};
                const origin = [firstLoad.city || e.from_city, firstLoad.pinCode || e.from_pincode].filter(Boolean).join(" ") || "—";
                const dest = [firstUnload.city || e.to_city, firstUnload.pinCode || e.to_pincode].filter(Boolean).join(" ") || "—";
                const routeText = `${origin} → ${dest}` + ((e.loading_points?.length > 1 || e.unloading_points?.length > 1) ? ` (+${Math.max(0, (e.loading_points?.length || 1) - 1)}/${Math.max(0, (e.unloading_points?.length || 1) - 1)})` : "");

                const stTd = el("td");
                stTd.append(el("span", "ef-status-badge is-" + String(e.enquiry_status || "Open").toLowerCase(), e.enquiry_status || "Open"));

                tr.append(
                    el("td", "ef-mono", e.enquiry_number || ("ENQ-" + e.enquiry_id)),
                    el("td", "", fmtDateTime(e.enquiry_datetime) || `${e.enquiry_date || ""} ${e.enquiry_time || ""}`),
                    el("td", "ef-strong-cell", `${e.customer_code ? e.customer_code + " · " : ""}${e.customer_name || ""}`),
                    el("td", "", routeText),
                    el("td", "", `${e.commodity_name || "—"}${e.total_quantity_tons ? " (" + e.total_quantity_tons + " T)" : ""}`),
                    el("td", "", `${e.load_type || "FTL"}${e.special_vehicle_demand ? " · " + e.special_vehicle_demand : ""}`),
                    stTd
                );

                const actTd = el("td", "ef-branch-actions");
                const viewBtn = el("button", "", "VIEW");
                viewBtn.type = "button";
                viewBtn.onclick = () => openEnquiry(e.enquiry_id, "view");
                const editBtn = el("button", "", "EDIT");
                editBtn.type = "button";
                editBtn.onclick = () => openEnquiry(e.enquiry_id, "edit");
                actTd.append(viewBtn, editBtn);
                tr.append(actTd);

                tr.addEventListener("click", ev => {
                    if (ev.target.closest("button")) return;
                    openEnquiry(e.enquiry_id, "edit");
                });
                tbody.append(tr);
            });
        }

        async function loadAll(preserveMsg = false) {
            try {
                const [enqData, cstData] = await Promise.all([
                    api("/api/enq/enquiries"),
                    api("/api/cst/customers")
                ]);
                enquiriesList = enqData.enquiries || [];
                customersCatalog = cstData.customers || [];
                renderRegister();
                if (!preserveMsg) status(root, `LOADED ${enquiriesList.length} ENQUIRY RECORDS`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        document.getElementById("enqForm").onsubmit = async ev => {
            ev.preventDefault();
            if (formMode === "view") return;
            const payload = collectPayload();
            if (!payload.customer_id) {
                setGroupOpen(root.querySelector('[data-enq-group="2"]'), true);
                pickerInput.focus();
                status(root, "SELECT A REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01)", "error");
                return;
            }
            if (!payload.commodity_name) {
                setGroupOpen(root.querySelector('[data-enq-group="4"]'), true);
                document.getElementById("enq_commodity_name").focus();
                status(root, "COMMODITY / MATERIAL NAME IS REQUIRED", "error");
                return;
            }
            for (let i = 0; i < loadingPoints.length; i++) {
                if (!/^\d{6}$/.test(loadingPoints[i].pinCode)) {
                    setGroupOpen(root.querySelector('[data-enq-group="6"]'), true);
                    status(root, `VALID 6-DIGIT PIN CODE REQUIRED FOR LOADING POINT #${i + 1}`, "error");
                    return;
                }
            }
            for (let i = 0; i < unloadingPoints.length; i++) {
                if (!/^\d{6}$/.test(unloadingPoints[i].pinCode)) {
                    setGroupOpen(root.querySelector('[data-enq-group="6"]'), true);
                    status(root, `VALID 6-DIGIT PIN CODE REQUIRED FOR UNLOADING POINT #${i + 1}`, "error");
                    return;
                }
            }

            const saveBtn = document.getElementById("enqSaveBtn");
            saveBtn.disabled = true;
            try {
                const res = await api("/api/enq/enquiries/save", payload);
                editingEnquiryId = res.enquiry.enquiry_id;
                editingSnapshot = JSON.parse(JSON.stringify(res.enquiry));
                applyEnquiryData(res.enquiry);
                setFormMode("edit");
                status(root, `ENQUIRY SAVED: ${res.enquiry.enquiry_number}`, "success");
                await loadAll(true);
            } catch (err) {
                status(root, err.message, "error");
            } finally {
                saveBtn.disabled = false;
            }
        };

        document.getElementById("enqCreateBtn").onclick = openNewEnquiry;
        document.getElementById("enqNewTopBtn").onclick = openNewEnquiry;
        document.getElementById("enqRegisterTabBtn").onclick = showRegisterView;
        document.getElementById("enqBackToRegisterBtn").onclick = showRegisterView;
        document.getElementById("enqCancelBtn").onclick = showRegisterView;
        document.getElementById("enqResetBtn").onclick = () => {
            if (editingSnapshot) applyEnquiryData(editingSnapshot);
            else openNewEnquiry();
            status(root, editingSnapshot ? "RESTORED SAVED ENQUIRY" : "FORM RESET");
        };
        document.getElementById("enqRefreshBtn").onclick = () => loadAll();
        document.getElementById("enqSearchInput").addEventListener("input", renderRegister);
        document.getElementById("enqStatusFilter").addEventListener("change", renderRegister);

        showRegisterView();
        loadAll();
    };
})();
