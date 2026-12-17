"use strict";
(() => {
    const COMMON_DEPARTMENTS = [
        "CRM & Sales",
        "FTL Operations",
        "ODC & Project Cargo",
        "PTL & Express",
        "East Zone Commercial",
        "West Zone Commercial",
        "North Zone Commercial",
        "South Zone Commercial",
        "Fleet & Vendor Sourcing",
        "Customer Support",
        "Accounts & Billing",
        "Administration & HR",
        "Management"
    ];

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function fmtDateTime(val) {
        if (!val) return "—";
        const dt = new Date(val);
        if (Number.isNaN(dt.getTime())) return String(val);
        return dt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }

    window.erpEmployeeModule = function openEmployeeModule({ api, cid, home, status, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("EMP-01", { title: "EMPLOYEE MASTER", tcode: "EMP-01", module: "MST", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efEmployeeMaster" data-resource-code="HRA_EMPLOYEE" data-form-code="EMP-01" data-screen-code="EMP-01">
            <div class="ef-header ef-saas-header">
                <div class="ef-header-left">
                    <span class="ef-form-id-badge">FORM ID: EMP-01</span>
                    <div>
                        <h3>EMPLOYEE MASTER · INTERNAL DIRECTORY</h3>
                        <p>Manage company employees, departments &amp; branch assignments for CRM &amp; ERP workflows</p>
                    </div>
                </div>
                <div class="ef-header-actions" id="empHeaderActions">
                    <button type="button" class="erp-btn erp-btn-primary" id="empAddBtn" data-security-resource="HRA_EMPLOYEE" data-security-action="ENTRY">+ ADD EMPLOYEE</button>
                    <button type="button" class="erp-btn ef-icon-btn ef-icon-btn--nav" id="empBackBtn" data-tip="Back to Module Explorer" title="Back to Module Explorer"><span class="ef-btn-ic">${ic("back")}</span><span class="ef-btn-lbl">BACK</span></button>
                </div>
            </div>

            <div data-status class="ef-status ef-module-status-bar"></div>
            <div class="ef-register-view" id="empRegisterView">
                <div class="ef-filter-bar">
                    <input type="search" id="empSearchInput" placeholder="Search Employee Code (STD: EMP-2026-0001), Name, Department, Designation, Branch...">
                    <select id="empStatusFilter" aria-label="Employee status filter">
                        <option value="all">All Statuses</option>
                        <option value="Active">Active Only</option>
                        <option value="Inactive">Inactive Only</option>
                    </select>
                    <button type="button" class="erp-btn erp-btn-secondary" id="empRefreshBtn">REFRESH</button>
                </div>
                <div id="empSummaryBar" class="ef-summary-strip"></div>
                <div class="ef-table-wrap">
                    <table class="ef-saas-table">
                        <thead>
                            <tr>
                                <th>EMPLOYEE CODE</th>
                                <th>EMPLOYEE NAME</th>
                                <th>DEPARTMENT</th>
                                <th>DESIGNATION</th>
                                <th>MOBILE / EMAIL</th>
                                <th>ASSIGNED BRANCH</th>
                                <th>STATUS</th>
                                <th>ACTIONS</th>
                            </tr>
                        </thead>
                        <tbody id="empRegisterBody"></tbody>
                    </table>
                </div>
            </div>

            <div class="ef-form-view" id="empFormView" hidden>
                <div class="ef-form-subbar">
                    <div>
                        <span class="ef-form-id-badge">FORM ID: EMP-01</span>
                        <strong id="empFormModeTitle">NEW EMPLOYEE</strong>
                        <span class="ef-code-chip" id="empCodeBadge">AUTO ON SAVE</span>
                    </div>
                    <div class="ef-form-subbar-actions">
                        <button type="button" class="erp-btn erp-btn-secondary" id="empBackToRegBtn">BACK TO REGISTER</button>
                        <button type="button" class="erp-btn erp-btn-secondary" id="empSwitchToEditBtn" hidden>EDIT RECORD</button>
                        <button type="button" class="erp-btn erp-btn-warning" id="empResetBtn">RESET</button>
                        <button type="button" class="erp-btn erp-btn-success" id="empSaveBtn">SAVE EMPLOYEE</button>
                    </div>
                </div>

                <div class="ef-saas-section" id="empFormCard">
                    <div class="ef-saas-section-head">
                        <span class="ef-sec-num">01</span>
                        <div>
                            <h4>EMPLOYEE PROFILE &amp; ORGANIZATIONAL ASSIGNMENT</h4>
                            <p>Auto-generated employee code with department &amp; existing Branch Master linkage</p>
                        </div>
                        <span class="ef-sec-pill" id="empAuditPill">Ready</span>
                    </div>
                    <div class="ef-grid ef-grid-3">
                        <div class="ef-field">
                            <label for="emp_code">EMPLOYEE CODE (AUTO)</label>
                            <input id="emp_code" type="text" readonly value="AUTO ON SAVE" placeholder="STD: EMP-2026-0001">
                        </div>
                        <div class="ef-field">
                            <label for="emp_name">EMPLOYEE NAME *</label>
                            <input id="emp_name" type="text" maxlength="180" placeholder="Full Name of Employee">
                        </div>
                        <div class="ef-field">
                            <label for="emp_status">STATUS *</label>
                            <select id="emp_status">
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                            </select>
                        </div>
                        <div class="ef-field">
                            <label for="emp_department">DEPARTMENT *</label>
                            <input id="emp_department" type="text" list="empDeptDatalist" maxlength="120" placeholder="e.g. CRM & Sales / FTL Operations">
                            <datalist id="empDeptDatalist"></datalist>
                        </div>
                        <div class="ef-field">
                            <label for="emp_designation">DESIGNATION</label>
                            <input id="emp_designation" type="text" maxlength="120" placeholder="e.g. Sales Coordinator / Branch Executive">
                        </div>
                        <div class="ef-field">
                            <label for="emp_assigned_branch_id">ASSIGNED BRANCH (FROM BRANCH MASTER) *</label>
                            <select id="emp_assigned_branch_id"></select>
                        </div>
                        <div class="ef-field">
                            <label for="emp_mobile">MOBILE NUMBER</label>
                            <input id="emp_mobile" type="tel" maxlength="30" placeholder="10-digit mobile number">
                        </div>
                        <div class="ef-field">
                            <label for="emp_email">EMAIL ADDRESS</label>
                            <input id="emp_email" type="email" maxlength="180" placeholder="name@company.com">
                        </div>
                        <div class="ef-field">
                            <label for="emp_audit_stamp">LAST UPDATED / BY</label>
                            <input id="emp_audit_stamp" type="text" readonly placeholder="Will stamp automatically on save">
                        </div>
                    </div>
                </div>
            </div>
        </section>`;

        const state = {
            employees: [],
            branches: [],
            currentId: null,
            readOnly: false
        };

        const $ = id => document.getElementById(id);
        const regView = $("empRegisterView");
        const formView = $("empFormView");
        const deptList = $("empDeptDatalist");
        COMMON_DEPARTMENTS.forEach(dep => {
            const opt = document.createElement("option");
            opt.value = dep;
            deptList.append(opt);
        });

        function showMode(mode) {
            const isForm = mode === "form";
            regView.hidden = isForm;
            formView.hidden = !isForm;
            $("empAddBtn").hidden = isForm;
        }

        function setFormReadOnly(ro) {
            state.readOnly = Boolean(ro);
            const inputs = formView.querySelectorAll("input:not(#emp_code):not(#emp_audit_stamp), select");
            inputs.forEach(inp => {
                inp.disabled = state.readOnly;
            });
            $("empSaveBtn").hidden = state.readOnly;
            $("empResetBtn").hidden = state.readOnly;
            $("empSwitchToEditBtn").hidden = !state.readOnly;
        }

        async function loadBranches(includeBranchId = 0) {
            try {
                const res = await api(`/api/crm/assignment-branches?includeId=${Number(includeBranchId) || 0}`);
                state.branches = res.branches || [];
            } catch {
                state.branches = [];
            }
            const sel = $("emp_assigned_branch_id");
            sel.replaceChildren();
            const blank = document.createElement("option");
            blank.value = "";
            blank.textContent = "Select Assigned Branch";
            sel.append(blank);
            state.branches.forEach(b => {
                const opt = document.createElement("option");
                opt.value = String(b.branch_id);
                opt.textContent = b.display_label || `${b.branch_code || b.branch_id} | ${b.branch_name}`;
                sel.append(opt);
            });
        }

        function renderSummary() {
            const bar = $("empSummaryBar");
            bar.replaceChildren();
            const total = state.employees.length;
            const active = state.employees.filter(e => String(e.status).toLowerCase() === "active").length;
            const inactive = total - active;
            const depts = new Set(state.employees.map(e => e.department).filter(Boolean)).size;
            [
                ["TOTAL EMPLOYEES", String(total)],
                ["ACTIVE", String(active)],
                ["INACTIVE", String(inactive)],
                ["DEPARTMENTS", String(depts)]
            ].forEach(([k, v]) => {
                const chip = el("div", "ef-summary-chip");
                chip.append(el("span", "", k), el("strong", "", v));
                bar.append(chip);
            });
        }

        function renderTable() {
            const tbody = $("empRegisterBody");
            tbody.replaceChildren();
            if (!state.employees.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", "No employee records found matching current filter.");
                td.colSpan = 8;
                tr.append(td);
                tbody.append(tr);
                return;
            }
            state.employees.forEach(emp => {
                const tr = el("tr");
                tr.append(el("td", "ef-mono-strong", emp.employee_code || "—"));
                tr.append(el("td", "ef-name-strong", emp.employee_name || "—"));
                tr.append(el("td", "", emp.department || "—"));
                tr.append(el("td", "", emp.designation || "—"));

                const contactTd = el("td");
                contactTd.append(el("div", "", emp.mobile_number || "—"));
                if (emp.email) contactTd.append(el("small", "ef-muted", emp.email));
                tr.append(contactTd);

                const brTd = el("td");
                const brText = emp.branch_name ? (emp.branch_code ? `${emp.branch_code} · ${emp.branch_name}` : emp.branch_name) : (emp.assigned_branch_label || "Head Office");
                const brPill = el("span", "ef-branch-pill", brText);
                if (emp.assigned_branch_label) brPill.title = emp.assigned_branch_label;
                brTd.append(brPill);
                tr.append(brTd);

                const statusTd = el("td");
                const isActive = String(emp.status || "Active").toLowerCase() === "active";
                const pill = el("span", `ef-status-pill ef-status-pill--${isActive ? "active" : "inactive"}`, emp.status || "Active");
                statusTd.append(pill);
                tr.append(statusTd);

                const actTd = el("td", "ef-table-actions");
                const viewBtn = el("button", "erp-btn erp-btn-secondary ef-btn-xs", "VIEW");
                viewBtn.type = "button";
                viewBtn.addEventListener("click", () => openEmployee(emp.employee_id, true));

                const editBtn = el("button", "erp-btn erp-btn-primary ef-btn-xs", "EDIT");
                editBtn.type = "button";
                editBtn.addEventListener("click", () => openEmployee(emp.employee_id, false));

                const toggleBtn = el("button", `erp-btn ${isActive ? "erp-btn-danger" : "erp-btn-success"} ef-btn-xs`, isActive ? "DEACTIVATE" : "ACTIVATE");
                toggleBtn.type = "button";
                toggleBtn.addEventListener("click", () => toggleEmployeeStatus(emp));

                actTd.append(viewBtn, editBtn, toggleBtn);
                tr.append(actTd);
                tbody.append(tr);
            });
        }

        async function loadRegister() {
            const q = encodeURIComponent($("empSearchInput").value.trim());
            const st = encodeURIComponent($("empStatusFilter").value);
            try {
                const res = await api(`/api/employees?q=${q}&status=${st}`);
                state.employees = res.employees || [];
                renderSummary();
                renderTable();
            } catch (err) {
                status(err.message, true);
            }
        }

        async function openNewEmployee() {
            state.currentId = null;
            await loadBranches(0);
            $("empFormModeTitle").textContent = "NEW EMPLOYEE";
            $("empCodeBadge").textContent = "AUTO ON SAVE";
            $("empAuditPill").textContent = "New Record";
            $("emp_code").value = "AUTO ON SAVE";
            $("emp_name").value = "";
            $("emp_status").value = "Active";
            $("emp_department").value = "";
            $("emp_designation").value = "";
            $("emp_mobile").value = "";
            $("emp_email").value = "";
            $("emp_audit_stamp").value = "";
            const currentWorkingId = window.erpBranch?.activeId?.();
            const activeBr = (currentWorkingId && state.branches.find(b => String(b.branch_id) === String(currentWorkingId)))
                || state.branches.find(b => b.is_default)
                || state.branches[0];
            $("emp_assigned_branch_id").value = activeBr ? String(activeBr.branch_id) : "";
            setFormReadOnly(false);
            showMode("form");
            $("emp_name").focus();
        }

        async function openEmployee(empId, readOnly = false) {
            try {
                const res = await api(`/api/employees/${empId}`);
                const emp = res.employee;
                state.currentId = emp.employee_id;
                await loadBranches(emp.assigned_branch_id || 0);
                $("empFormModeTitle").textContent = readOnly ? "VIEW EMPLOYEE" : "EDIT EMPLOYEE";
                $("empCodeBadge").textContent = emp.employee_code || "";
                $("empAuditPill").textContent = emp.status || "Active";
                $("emp_code").value = emp.employee_code || "";
                $("emp_name").value = emp.employee_name || "";
                $("emp_status").value = emp.status || "Active";
                $("emp_department").value = emp.department || "";
                $("emp_designation").value = emp.designation || "";
                $("emp_assigned_branch_id").value = emp.assigned_branch_id ? String(emp.assigned_branch_id) : "";
                $("emp_mobile").value = emp.mobile_number || "";
                $("emp_email").value = emp.email || "";
                $("emp_audit_stamp").value = emp.updated_by ? `${emp.updated_by} · ${fmtDateTime(emp.updated_at)}` : fmtDateTime(emp.created_at);
                setFormReadOnly(readOnly);
                showMode("form");
            } catch (err) {
                status(err.message, true);
            }
        }

        async function saveEmployee() {
            const payload = {
                employee_id: state.currentId,
                employee_name: $("emp_name").value.trim(),
                status: $("emp_status").value,
                department: $("emp_department").value.trim(),
                designation: $("emp_designation").value.trim(),
                assigned_branch_id: $("emp_assigned_branch_id").value ? Number($("emp_assigned_branch_id").value) : null,
                mobile_number: $("emp_mobile").value.trim(),
                email: $("emp_email").value.trim()
            };
            if (!payload.employee_name) return status("EMPLOYEE NAME IS REQUIRED.", true);
            if (!payload.department) return status("DEPARTMENT IS REQUIRED.", true);
            if (!payload.assigned_branch_id) return status("ASSIGNED BRANCH IS REQUIRED.", true);

            const saveBtn = $("empSaveBtn");
            saveBtn.disabled = true;
            try {
                const res = await api("/api/employees/save", payload);
                status(`EMPLOYEE SAVED: ${res.employee.employee_code} — ${res.employee.employee_name}`);
                document.dispatchEvent(new CustomEvent("erp:employeeschange"));
                await loadRegister();
                showMode("register");
            } catch (err) {
                status(err.message, true);
            } finally {
                saveBtn.disabled = false;
            }
        }

        async function toggleEmployeeStatus(emp) {
            const nextStatus = String(emp.status).toLowerCase() === "active" ? "Inactive" : "Active";
            try {
                await api("/api/employees/toggle-status", { employee_id: emp.employee_id, status: nextStatus });
                status(`EMPLOYEE ${emp.employee_code} MARKED ${nextStatus.toUpperCase()}.`);
                document.dispatchEvent(new CustomEvent("erp:employeeschange"));
                await loadRegister();
            } catch (err) {
                status(err.message, true);
            }
        }

        $("empAddBtn").addEventListener("click", openNewEmployee);
        $("empRefreshBtn").addEventListener("click", loadRegister);
        $("empSearchInput").addEventListener("input", loadRegister);
        $("empStatusFilter").addEventListener("change", loadRegister);
        $("empBackToRegBtn").addEventListener("click", () => showMode("register"));
        $("empSwitchToEditBtn").addEventListener("click", () => {
            $("empFormModeTitle").textContent = "EDIT EMPLOYEE";
            setFormReadOnly(false);
        });
        $("empResetBtn").addEventListener("click", () => {
            if (state.currentId) openEmployee(state.currentId, false);
            else openNewEmployee();
        });
        $("empSaveBtn").addEventListener("click", saveEmployee);
        $("empBackBtn").addEventListener("click", () => {
            if (window.erpWindowManager) {
                window.erpWindowManager.close("EMP-01");
            } else {
                host.classList.remove("ef-fullscreen-host");
                document.body.classList.remove("erp-fullscreen-lock");
                if (typeof onClose === "function") onClose();
                else home("MST");
            }
        });

        loadRegister();
    };
})();
