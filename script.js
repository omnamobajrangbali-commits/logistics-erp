/* =========================================
   RAJA LOGISTICS ERP - COMPLETE SCRIPT.JS
========================================= */
document.addEventListener("DOMContentLoaded", function () {
    const startButton = document.getElementById("startButton");
    const companyCreationPanel = document.getElementById("companyCreationPanel");
    const systemMessage = document.getElementById("systemMessage");
    const companyAccessPanel = document.getElementById("companyAccessPanel");
    const erpWorkspace = document.getElementById("erpWorkspace");
    const changeCompanyBtn = document.getElementById("changeCompanyBtn");


    const gateway = document.getElementById("erpGateway");
    const loginPanel = document.getElementById("erpLoginPanel");
    const toolbar = document.getElementById("companyGatewayToolbar");
    const welcome = companyAccessPanel.querySelector(".welcome-section");
    const listSection = companyAccessPanel.querySelector(".company-list-section");
    const loginForm = document.getElementById("erpLoginForm");
    const loginMessage = document.getElementById("erpLoginMessage");
    let loginMode = "admin", generation = 0;
    const show = (el, visible) => { if(el) el.hidden = !visible; };
    async function api(url, body) {
        const r = await fetch(url, body === undefined ? {cache:"no-store"} : {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
        const d = await r.json();
        if(!r.ok || !d.success) throw new Error(d.message || "REQUEST FAILED");
        return d;
    }
    function home() {
        generation++;
        if(periodController) periodController.abort();
        for(const field of companyCreationPanel.querySelectorAll("input,select,textarea")) {
            if(field.tagName==="SELECT") field.selectedIndex=0;
            else if(field.type==="checkbox" || field.type==="radio") field.checked=field.defaultChecked;
            else field.value=field.type==="file"?"":field.defaultValue;
        }
        for(const id of ["companySaveStatus","systemMessage","activeCompanyName","activeCompanyType","activeCompanyId"]) { const el=document.getElementById(id); if(el) el.textContent=""; }
        delete document.documentElement.dataset.financialYear;
        delete document.documentElement.dataset.periodFrom;
        delete document.documentElement.dataset.periodTo;
        show(gateway,true); show(loginPanel,false); show(companyAccessPanel,false); show(erpWorkspace,false);
        loginForm.reset(); loginMessage.textContent="";
        document.getElementById("companyListContainer").replaceChildren();
        document.getElementById("companyListStatus").textContent="";
        delete document.documentElement.dataset.activeCompanyId;
        const branchControl=document.getElementById("activeBranchControl");
        if(branchControl) branchControl.hidden=true;
        delete document.documentElement.dataset.activeCompanyName;
        try { localStorage.removeItem("activeCompany"); } catch {}
    }
    async function logoutHome() {
        home();
        try { await api("/api/auth/logout",{}); } catch(e) { console.error("Logout request failed",e); }
    }
    let gatewayIntent = "admin";
    function openLogin(mode, intent = "admin") {
       updateGatewayLoginDesign(mode);
        gatewayIntent = intent;
        generation++;
        loginMode=mode; show(gateway,false); show(companyAccessPanel,false); show(erpWorkspace,false); show(loginPanel,true);
        loginForm.reset(); loginMessage.textContent="";
        document.getElementById("loginTitle").textContent=intent==="select"?"USER / BRANCH LOGIN":"ADMIN LOGIN";
        document.getElementById("loginDescription").textContent=intent==="select"?"USE YOUR ASSIGNED COMPANY AND BRANCH ACCESS":"ADMINISTRATOR ACCESS ONLY";
        document.getElementById("loginCompanyName").textContent="";
        document.getElementById("erpLoginUsername").focus();
    }
    if(gateway && loginPanel && loginForm) {
        document.getElementById("gatewayCreateBtn").onclick=()=>openLogin("admin","create");
        document.getElementById("gatewaySelectBtn").onclick=()=>openLogin("admin","select");
        document.getElementById("gatewayAdminBtn").onclick=()=>openLogin("admin","administration");
        document.getElementById("loginBackBtn").onclick=logoutHome;
        document.getElementById("backToGatewayBtn").onclick=logoutHome;
        loginForm.addEventListener("submit",async e=>{
            e.preventDefault(); const btn=document.getElementById("erpLoginBtn");
            const mode=loginMode, stamp=generation;
            btn.disabled=true; document.getElementById("loginBackBtn").disabled=true; loginMessage.className="is-loading"; loginMessage.textContent="VERIFYING...";
            try {
                const loginResult=await api("/api/auth/login",{username:document.getElementById("erpLoginUsername").value,password:document.getElementById("erpLoginPassword").value,mode});
                if(stamp!==generation) return;
                if (gatewayIntent === "administration") {
                    if(!loginResult.user?.is_super_admin) throw new Error("ADMINISTRATION ACCESS DENIED");
                    window.location.assign("/admin.html");
                    return;
                }
                if(gatewayIntent==="create"&&!loginResult.user?.is_super_admin) throw new Error("ONLY SYSTEM ADMINISTRATOR CAN CREATE A COMPANY");
                loginForm.reset(); show(loginPanel,false); show(companyAccessPanel,true); show(toolbar,true);
                const canCreateCompany=!!loginResult.user?.is_super_admin;
                show(welcome,canCreateCompany); show(document.getElementById("startButton"),canCreateCompany);
                show(companyCreationPanel,false); show(listSection,true);
                await loadBusinessTypes();
                if (gatewayIntent === "create") {
                    document.getElementById("startButton").click();
                } else {
                    document.getElementById("viewCompaniesBtn").click();
                }
                gatewayIntent = "admin";
            } catch(err) { if(stamp===generation) { loginMessage.className="is-error"; loginMessage.textContent=err.message; } }
            finally { btn.disabled=false; document.getElementById("loginBackBtn").disabled=false; }
        });
        home();
    } else { console.error("GATEWAY HTML NOT FOUND"); show(companyAccessPanel,false); }

   function openCompanyWorkspace(company){
      const legalName = company.company_legal_name || company.trade_display_name || "SELECTED COMPANY";
        const companyType = company.business_type || "NOT SPECIFIED";
        const companyId = company.company_id ?? "";

        const activeName = document.getElementById("activeCompanyName");
        const activeType = document.getElementById("activeCompanyType");
        const activeId = document.getElementById("activeCompanyId");

        if (activeName) activeName.textContent = legalName;
        if (activeType) activeType.textContent = "BUSINESS TYPE: " + companyType;
        if (activeId) activeId.textContent = "COMPANY ID: " + companyId;

        if (companyAccessPanel) companyAccessPanel.hidden = true;
        if (erpWorkspace) erpWorkspace.hidden = false;

        const gatewayTcodeBar = document.querySelector(".raja-tcode-bar");
        if (gatewayTcodeBar) gatewayTcodeBar.hidden = true;

        document.documentElement.dataset.activeCompanyId = String(companyId);
        const branchControl=document.getElementById("activeBranchControl");
        if(branchControl) branchControl.hidden=false;
        document.documentElement.dataset.activeCompanyName = legalName;
      applyIndustryTheme(company.business_type);

        const dashboardTab = document.querySelector('.erp-nav-tab[data-module-code="DB"]');
        if (dashboardTab) dashboardTab.click();

        const periodScreen = document.getElementById("financialPeriodScreen");
        const moduleWorkspace = document.getElementById("erpModuleWorkspace");
        const tcodeBar = document.getElementById("erpTransactionBar");
        const tcodeHost = document.getElementById("erpTcodeHost");
        if (tcodeHost) tcodeHost.hidden = false;
        if (tcodeBar) tcodeBar.hidden = false;
        const selectedCompanyPanel = document.getElementById("selectedCompanyPanel");
        if (periodScreen) periodScreen.hidden = false;
        if (moduleWorkspace) moduleWorkspace.hidden = true;
        if (selectedCompanyPanel) selectedCompanyPanel.hidden = true;
        initializeFinancialPeriod(companyId);
        if (erpWorkspace) erpWorkspace.scrollIntoView({ behavior: "smooth", block: "start" });
    }

 if (changeCompanyBtn) {
    changeCompanyBtn.addEventListener("click", function () {
        resetIndustryTheme();
        const gatewayTcodeBar = document.querySelector(".raja-tcode-bar");
        if (gatewayTcodeBar) gatewayTcodeBar.hidden = false;
        logoutHome();
    });
}
    // 1. CREATE COMPANY PANEL + SECTION TOGGLES + LIVE COMPLETION TRACKER
    let refreshCompanyProgress = () => {};
    if (startButton && companyCreationPanel) {
        startButton.addEventListener("click", function () {
            const willOpen = companyCreationPanel.hidden;
            companyCreationPanel.hidden = !willOpen;
            startButton.setAttribute("aria-expanded", String(willOpen));
            startButton.textContent = willOpen ? "HIDE COMPANY FORM" : "CREATE COMPANY";
            if (systemMessage) systemMessage.textContent = willOpen ? "COMPANY CREATION MODULE OPENED." : "COMPANY CREATION MODULE COLLAPSED.";
            if (willOpen) {
                refreshCompanyProgress();
                companyCreationPanel.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        });
    }

    if (companyCreationPanel) {
        const progress = document.createElement("section");
        progress.className = "company-form-progress";
        progress.id = "companyFormProgress";
        progress.setAttribute("aria-label", "Company form completion");
        progress.innerHTML = `
            <div class="company-progress-heading">
                <div><span>COMPANY REGISTRATION</span><strong>OVERALL FORM COMPLETION</strong></div>
                <b id="companyOverallPercent">0%</b>
            </div>
            <div class="company-progress-track" role="progressbar" aria-label="Overall form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="companyOverallFill"></span></div>
            <div class="company-progress-counts" id="companyOverallCounts">0 Filled · 0 To Be Filled · 0 Total Fields</div>
        `;
        companyCreationPanel.prepend(progress);

        const sections = Array.from(companyCreationPanel.querySelectorAll(".company-section"));
        sections.forEach((section, index) => {
            const heading = section.querySelector(":scope > .section-heading");
            if (!heading) return;
            const body = document.createElement("div");
            body.className = "company-section-body";
            const children = Array.from(section.children).filter(node => node !== heading);
            children.forEach(node => body.appendChild(node));

            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "company-section-toggle";
            toggle.setAttribute("aria-expanded", "false");
            toggle.innerHTML = `
                <span class="company-toggle-heading">
                    <span class="company-toggle-title"></span>
                    <span class="company-toggle-description"></span>
                </span>
                <span class="company-section-count" data-section-count>0 Filled · 0 To Be Filled · 0 Total Fields</span>
                <span class="company-toggle-chevron" aria-hidden="true">⌄</span>
            `;
            toggle.querySelector(".company-toggle-title").textContent = heading.querySelector("h2")?.textContent || ("SECTION " + (index + 1));
            toggle.querySelector(".company-toggle-description").textContent = heading.querySelector("p")?.textContent || "";
            heading.remove();
            section.append(toggle, body);
            body.hidden = true;
            toggle.addEventListener("click", () => {
                const open = body.hidden;
                body.hidden = !open;
                toggle.setAttribute("aria-expanded", String(open));
                section.classList.toggle("is-open", open);
            });
            section.dataset.progressSection = String(index + 1);
        });

        const getFields = root => Array.from(root.querySelectorAll("input, select, textarea"))
            .filter(field => !field.disabled && field.type !== "button" && field.type !== "submit" && field.type !== "reset");
        const isFilled = field => field.type === "file"
            ? Boolean(field.files && field.files.length)
            : field.type === "checkbox" || field.type === "radio"
                ? field.checked
                : String(field.value || "").trim() !== "";

        const setProgress = (track, fill, counts, percent, filled, total) => {
            const remaining = total - filled;
            const value = total ? Math.round((filled / total) * 100) : 0;
            if (fill) fill.style.width = value + "%";
            if (percent) percent.textContent = value + "%";
            if (counts) counts.textContent = `${filled} Filled · ${remaining} To Be Filled · ${total} Total Fields`;
            if (track) track.setAttribute("aria-valuenow", String(value));
            if (track) track.style.setProperty("--completion", value + "%");
        };

        refreshCompanyProgress = () => {
            let allFilled = 0, allTotal = 0;
            sections.forEach(section => {
                const fields = getFields(section);
                const filled = fields.filter(isFilled).length;
                allFilled += filled;
                allTotal += fields.length;
                const count = section.querySelector("[data-section-count]");
                if (count) count.textContent = `${filled} Filled · ${fields.length - filled} To Be Filled · ${fields.length} Total Fields`;
            });
            setProgress(
                companyCreationPanel.querySelector(".company-progress-track"),
                document.getElementById("companyOverallFill"),
                document.getElementById("companyOverallCounts"),
                document.getElementById("companyOverallPercent"),
                allFilled,
                allTotal
            );
        };
        companyCreationPanel.addEventListener("input", refreshCompanyProgress);
        companyCreationPanel.addEventListener("change", refreshCompanyProgress);
        refreshCompanyProgress();
    }

    // 2. SAVE COMPANY BUTTON
    const saveCompanyBtn = document.getElementById("saveCompanyBtn");
    const companySaveStatus = document.getElementById("companySaveStatus");

    if (saveCompanyBtn) {
        saveCompanyBtn.addEventListener("click", async function () {
            const getValue = (id) => document.getElementById(id)?.value.trim() || "";

            const companyData = {
                companyLegalName: getValue("companyLegalName"),
                companyDisplayName: getValue("companyDisplayName"),
                companyConstitution: getValue("companyConstitution"),
                companyBusinessType: getValue("companyBusinessType"),
                companyStartDate: getValue("companyStartDate"),
                companyCIN: getValue("companyCIN"),
                companyPAN: getValue("companyPAN"),
                companyTAN: getValue("companyTAN"),
                companyGSTIN: getValue("companyGSTIN"),
                companyGSTType: getValue("companyGSTType"),
                companyGSTDate: getValue("companyGSTDate"),
                companyMSME: getValue("companyMSME"),
                companyIEC: getValue("companyIEC"),
                registeredAddress1: getValue("registeredAddress1"),
                registeredAddress2: getValue("registeredAddress2"),
                registeredPIN: getValue("registeredPIN"),
                registeredCity: getValue("registeredCity"),
                registeredState: getValue("registeredState"),
                registeredCountry: getValue("registeredCountry"),
                communicationAddress1: getValue("communicationAddress1"),
                communicationAddress2: getValue("communicationAddress2"),
                communicationPIN: getValue("communicationPIN"),
                communicationCity: getValue("communicationCity"),
                communicationState: getValue("communicationState"),
                communicationCountry: getValue("communicationCountry"),
                companyContact: getValue("companyContact"),
                companyEmail: getValue("companyEmail"),
                companyWebsite: getValue("companyWebsite")
            };

            if (!companyData.companyLegalName || !companyData.companyConstitution || !companyData.companyBusinessType ||
                !companyData.companyPAN || !companyData.registeredAddress1 || !companyData.registeredPIN ||
                !companyData.registeredCity || !companyData.registeredState || !companyData.companyContact || !companyData.companyEmail) {
                if (companySaveStatus) {
                    companySaveStatus.textContent = "PLEASE FILL ALL REQUIRED FIELDS (*).";
                    companySaveStatus.className = "is-error";
                }
                return;
            }

            try {
                saveCompanyBtn.disabled = true;
                if (companySaveStatus) {
                    companySaveStatus.textContent = "SAVING COMPANY...";
                    companySaveStatus.className = "is-loading";
                }

                const response = await fetch("/api/company", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(companyData)
                });

                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || "Company save failed.");

                if (companySaveStatus) {
                    companySaveStatus.textContent = result.message + " COMPANY ID: " + result.company.company_id;
                    companySaveStatus.className = "is-success";
                }
                // Company creation remains separate from company selection.
            } catch (error) {
                if (companySaveStatus) {
                    companySaveStatus.textContent = error.message;
                    companySaveStatus.className = "is-error";
                }
            } finally {
                saveCompanyBtn.disabled = false;
            }
        });
    }

    // 3. VIEW SAVED COMPANIES BUTTON
    const viewCompaniesBtn = document.getElementById("viewCompaniesBtn");
    const companyListStatus = document.getElementById("companyListStatus");
    const companyListContainer = document.getElementById("companyListContainer");

    const companyDetailsDialog = document.getElementById("companyDetailsDialog");
    const closeCompanyDetailsBtn = document.getElementById("closeCompanyDetailsBtn");
    if (closeCompanyDetailsBtn && companyDetailsDialog) {
        closeCompanyDetailsBtn.addEventListener("click", () => companyDetailsDialog.close ? companyDetailsDialog.close() : companyDetailsDialog.removeAttribute("open"));
    }

    if (viewCompaniesBtn && companyListContainer) {
        viewCompaniesBtn.addEventListener("click", async function () {
            try {
                viewCompaniesBtn.disabled = true;
                if (companyListStatus) companyListStatus.textContent = "LOADING COMPANY RECORDS...";

                const response = await fetch("/api/companies");
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || "Unable to load companies.");

                companyListContainer.replaceChildren();
                if (result.companies.length === 0) {
                    if (companyListStatus) companyListStatus.textContent = "NO COMPANY RECORDS FOUND.";
                    return;
                }

                const companyCode = company => {
                    const raw = String(company.company_id ?? "").replace(/\D/g, "");
                    return raw ? "RJ-CMP-" + raw.padStart(4, "0") : "RJ-CMP-" + String(company.company_id || "").toUpperCase();
                };
                const columns = [
                    ["COMPANY CODE", "__company_code"],
                    ["COMPANY LEGAL NAME", "company_legal_name"],
                    ["TRADE NAME", "trade_display_name"],
                    ["BUSINESS TYPE", "business_type"]
                ];

                const search = document.createElement("input");
                search.type = "search";
                search.placeholder = "Search by Company Name, Trade Name, Company Code, Company ID, PAN or GSTIN...";
                search.style.cssText = "width:100%; padding:14px; margin-bottom:16px; border:1px solid #b8c7da; border-radius:6px; font-size:14px; box-sizing:border-box;";

                const wrapper = document.createElement("div");
                wrapper.style.cssText = "width:100%; overflow-x:auto; border:1px solid #d5deea; border-radius:8px;";

                const table = document.createElement("table");
                table.style.cssText = "width:100%; border-collapse:collapse; white-space:nowrap; font-size:13px;";

                const thead = document.createElement("thead");
                const headerRow = document.createElement("tr");

                columns.forEach(([label]) => {
                    const th = document.createElement("th");
                    th.textContent = label;
                    th.style.cssText = "background:#17365d; color:#ffffff; padding:15px; text-align:left; border:1px solid #34516f;";
                    headerRow.appendChild(th);
                });

                const actionHeader = document.createElement("th");
                actionHeader.textContent = "ACTION";
                actionHeader.style.cssText = "background:#17365d; color:#ffffff; padding:15px; text-align:center; border:1px solid #34516f;";
                headerRow.appendChild(actionHeader);

                thead.appendChild(headerRow);
                table.appendChild(thead);

                const tbody = document.createElement("tbody");
                table.appendChild(tbody);

                function renderCompanyRows(records) {
                    tbody.replaceChildren();

                    records.forEach((company, index) => {
                        const tr = document.createElement("tr");
                        tr.style.background = index % 2 === 0 ? "#ffffff" : "#f1f5f9";

                        columns.forEach(([label, key]) => {
                            const td = document.createElement("td");
                            td.textContent = key === "__company_code" ? companyCode(company) : (company[key] == null || company[key] === "" ? "-" : String(company[key]).toUpperCase());
                            td.style.cssText = "padding:14px; border:1px solid #d5deea; color:#17365d;";
                            tr.appendChild(td);
                        });

                        const actionTd = document.createElement("td");
                        actionTd.style.cssText = "padding:10px 14px; border:1px solid #d5deea; text-align:center;";

                        const viewBtn = document.createElement("button");
                        viewBtn.type = "button";
                        viewBtn.textContent = "VIEW";
                        viewBtn.className = "company-row-action company-view-action";
                        viewBtn.addEventListener("click", () => {
                            const dialog = document.getElementById("companyDetailsDialog");
                            const title = document.getElementById("companyDetailsTitle");
                            const body = document.getElementById("companyDetailsBody");
                            if (!dialog || !title || !body) return;
                            title.textContent = company.company_legal_name || company.trade_display_name || "COMPANY PROFILE";
                            const fields = [
                                ["COMPANY CODE", companyCode(company)], ["COMPANY ID", company.company_id],
                                ["LEGAL NAME", company.company_legal_name], ["TRADE NAME", company.trade_display_name],
                                ["BUSINESS TYPE", company.business_type], ["PAN", company.pan], ["GSTIN", company.gstin],
                                ["REGISTERED STATE", company.registered_state], ["REGISTERED CITY", company.registered_city],
                                ["EMAIL", company.email], ["CONTACT", company.contact_number]
                            ];
                            body.replaceChildren();
                            fields.forEach(([label, value]) => {
                                const item = document.createElement("div"); item.className = "company-detail-item";
                                const caption = document.createElement("span"); caption.textContent = label;
                                const valueNode = document.createElement("strong"); valueNode.textContent = value == null || value === "" ? "—" : String(value);
                                item.append(caption, valueNode); body.appendChild(item);
                            });
                            if (typeof dialog.showModal === "function") dialog.showModal();
                            else dialog.setAttribute("open", "");
                        });

                        const selectBtn = document.createElement("button");
                        selectBtn.type = "button";
                        selectBtn.textContent = "SELECT";
                        selectBtn.className = "company-row-action company-select-action";

                        selectBtn.addEventListener("click", async () => {
                            selectBtn.disabled=true;
                            const stamp=generation;
                            try {
                                const data=await api("/api/auth/select-company",{companyId:company.company_id});
                                if(stamp===generation) openCompanyWorkspace(data.company);
                            } catch(e) { if(stamp===generation && companyListStatus) companyListStatus.textContent=e.message; }
                            finally { selectBtn.disabled=false; }
                        });

        actionTd.append(viewBtn, selectBtn);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
    });

    if (companyListStatus) {
        companyListStatus.textContent = records.length + " COMPANY RECORD(S) FOUND.";
    }
}

search.addEventListener("input", function () {
    const keyword = search.value.trim().toUpperCase();
    const filtered = result.companies.filter(company =>
        [companyCode(company), company.company_id, company.company_legal_name, company.trade_display_name, company.business_type, company.pan, company.gstin].some(value => String(value ?? "").toUpperCase().includes(keyword))
    );
    renderCompanyRows(filtered);
});

wrapper.appendChild(table);
companyListContainer.style.display = "block";
companyListContainer.appendChild(search);
companyListContainer.appendChild(wrapper);

renderCompanyRows(result.companies);
            } catch (error) {
                if (companyListStatus) companyListStatus.textContent = error.message;
            } finally {
                viewCompaniesBtn.disabled = false;
            }
        });
    }

    // 4. PIN CODE LOOKUP
    setupPinLookup("registeredPIN", "registeredCity", "registeredState", "registeredPINStatus");
    setupPinLookup("communicationPIN", "communicationCity", "communicationState", "communicationPINStatus");

    // 5. CIN & GSTIN AUTO-FILL
    async function handleTaxOrCinLookup(val) {
        if (systemMessage) systemMessage.textContent = "CHECKING " + val + "...";
        try {
            const res = await fetch("/api/lookup/" + val);
            const result = await res.json();
            if (!result.success) return;

            const d = result.data;
            if (d.company_legal_name) document.getElementById("companyLegalName").value = d.company_legal_name;
            if (d.business_constitution) document.getElementById("companyConstitution").value = d.business_constitution;
            if (d.pan) document.getElementById("companyPAN").value = d.pan;
            if (d.gstin) document.getElementById("companyGSTIN").value = d.gstin;
            if (d.registered_state) document.getElementById("registeredState").value = d.registered_state;

            if (systemMessage) {
                systemMessage.textContent = "AUTO-FILLED: " + [d.company_legal_name, d.registered_state, d.business_constitution, d.pan ? "PAN: " + d.pan : ""].filter(Boolean).join(" | ");
            }
        } catch (err) {
            console.error(err);
        }
    }

    const cinBox = document.getElementById("companyCIN");
    if (cinBox) {
        cinBox.addEventListener("input", () => {
            const val = cinBox.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 21);
            cinBox.value = val;
            if (val.length === 21) handleTaxOrCinLookup(val);
        });
    }

    const gstBox = document.getElementById("companyGSTIN");
    if (gstBox) {
        gstBox.addEventListener("input", () => {
            const val = gstBox.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15);
            gstBox.value = val;
            if (val.length === 15) handleTaxOrCinLookup(val);
        });
    }
});

function setupPinLookup(pinId, cityId, stateId, statusId) {
    const pinInput = document.getElementById(pinId);
    const cityInput = document.getElementById(cityId);
    const stateInput = document.getElementById(stateId);
    const statusMessage = document.getElementById(statusId);

    if (!pinInput || !cityInput || !stateInput || !statusMessage) return;

    let requestNumber = 0;

    pinInput.addEventListener("input", async function () {
        const pin = pinInput.value.replace(/\D/g, "").slice(0, 6);
        pinInput.value = pin;
        requestNumber++;
        const currentRequest = requestNumber;

        if (pin.length !== 6) {
            statusMessage.textContent = "";
            statusMessage.className = "pin-status";
            return;
        }

        statusMessage.textContent = "Checking PIN Code...";
        statusMessage.className = "pin-status is-loading";

        try {
            const response = await fetch("/api/pincode/" + pin);
            if (!response.ok) throw new Error("PIN API failed.");
            const result = await response.json();
            if (currentRequest !== requestNumber) return;

            if (!result || result[0].Status !== "Success" || !result[0].PostOffice || result[0].PostOffice.length === 0) {
                statusMessage.textContent = "INVALID PIN CODE.";
                statusMessage.className = "pin-status is-error";
                return;
            }

            const office = result[0].PostOffice[0];
            cityInput.value = office.District || office.Block || office.Name || "";
            stateInput.value = office.State || "";

            statusMessage.textContent = "LOCATION FOUND: " + cityInput.value + ", " + stateInput.value;
            statusMessage.className = "pin-status is-success";
        } catch (error) {
            if (currentRequest !== requestNumber) return;
            statusMessage.textContent = "LOOKUP FAILED. ENTER MANUALLY.";
            statusMessage.className = "pin-status is-error";
        }
    });
}

// LOAD BUSINESS TYPE MASTER
async function loadBusinessTypes() {
    const dropdown = document.getElementById("companyBusinessType");
    if (!dropdown) return;

    try {
        const response = await fetch("/api/business-types");
        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error("Unable to load business types");
        }

        dropdown.innerHTML = "<option value=''>Select Business Type</option>";
        data.businessTypes.forEach(item => {
            const option = document.createElement("option");
            option.value = item.business_type;
            option.textContent = item.business_type;
            dropdown.appendChild(option);
        });
    } catch (error) {
        console.error("Business Type Master:", error);
        dropdown.innerHTML = "<option value=''>Error loading master</option>";
    }
}

/* =========================================
   RAJA ERP - MAIN TAB NAVIGATION
   ========================================= */

function initializeERPMainNavigation() {
    const cards = document.querySelectorAll(".erp-module-card");
    const explorer = document.getElementById("erpModuleExplorer");
    const detail = document.getElementById("erpModuleScreen");
    const back = document.getElementById("erpBackToModules");
    const title = document.getElementById("erpModuleTitle");
    const description = document.getElementById("erpModuleDescription");
    const screenCode = document.getElementById("erpActiveScreenCode");
    const info = {
        DB:  { title: "DASHBOARD", description: "COMPANY DASHBOARD WORKSPACE" },
        CRM: { title: "CRM", description: "CUSTOMER RELATIONSHIP MANAGEMENT WORKSPACE" },
        MST: { title: "MASTER", description: "CUSTOMER MASTER WORKSPACE" },
        OPS: { title: "OPERATION", description: "ENQUIRY FORM WORKSPACE" },
        FIN: { title: "FINANCE", description: "FINANCE AND ACCOUNTS WORKSPACE" },
        RPT: { title: "REPORT", description: "REPORTING AND ANALYSIS WORKSPACE" },
        HRA: { title: "HRA", description: "HUMAN RESOURCES AND ADMINISTRATION WORKSPACE" }
    };
    cards.forEach(card => card.addEventListener("click", () => {
        const code = card.dataset.moduleCode;
        const screen = card.dataset.screenCode;
        const item = info[code];
        if (!item || !detail || !explorer) return;
        explorer.hidden = true;
        detail.hidden = false;
        if (title) title.textContent = item.title;
        if (description) description.textContent = item.description;
        if (screenCode) screenCode.textContent = "SCREEN CODE: " + screen;
        document.documentElement.dataset.erpCurrentScreen = "module-detail";
        document.documentElement.dataset.activeModule = code;
        document.documentElement.dataset.activeScreenCode = screen;
    }));
    const backToCompanySelection = document.getElementById("backToCompanySelection");
    if (backToCompanySelection) backToCompanySelection.addEventListener("click", () => {
        const change = document.getElementById("changeCompanyBtn");
        if (change) change.click();
    });
    const backToFinancialPeriod = document.getElementById("backToFinancialPeriod");
    if (backToFinancialPeriod) backToFinancialPeriod.addEventListener("click", () => {
        if (explorer) explorer.closest("#erpModuleWorkspace").hidden = true;
        const detailPanel = document.getElementById("erpModuleScreen");
        if (detailPanel) detailPanel.hidden = true;
        const period = document.getElementById("financialPeriodScreen");
        if (period) period.hidden = false;
        document.documentElement.dataset.erpCurrentScreen = "financial-period";
    });
    if (back) back.addEventListener("click", () => {
        if (detail) detail.hidden = true;
        if (explorer) explorer.hidden = false;
        document.documentElement.dataset.erpCurrentScreen = "module-home";
        delete document.documentElement.dataset.activeScreenCode;
    });
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeERPMainNavigation);
} else {
    initializeERPMainNavigation();
}


// FINANCIAL PERIOD CONTROL
let periodController;
async function initializeFinancialPeriod(companyId) {
    if(periodController) periodController.abort();
    periodController=new AbortController();
    const signal=periodController.signal;
    const $=id=>document.getElementById(id);
    const fy=$("financialYear"), type=$("periodType"), part=$("periodValue"), from=$("periodFromDate"), to=$("periodToDate"), apply=$("applyPeriodBtn"), reset=$("resetPeriodBtn"), msg=$("periodMessage"), status=$("financialYearStatus"), display=$("activePeriodDisplay"), group=$("periodValueGroup");
    if(![fy,type,part,from,to,apply,reset,msg,status,display,group].every(Boolean)) return;
    const controls=[fy,type,part,from,to,apply,reset];
    controls.forEach(x=>x.disabled=true);
    fy.replaceChildren(); type.replaceChildren(); part.replaceChildren(); from.value=""; to.value=""; display.textContent="NOT SELECTED"; status.textContent="";
    delete document.documentElement.dataset.periodFrom; delete document.documentElement.dataset.periodTo; delete document.documentElement.dataset.financialYear;
    msg.textContent="LOADING FINANCIAL YEARS..."; msg.className="is-loading";
    const iso=d=>d.toISOString().slice(0,10);
    const fmt=s=>s.split("-").reverse().join("/");
    const date=(y,m,d)=>new Date(Date.UTC(y,m,d));
    const opts=(el,arr)=>{el.replaceChildren(); for(const [v,l] of arr) el.add(new Option(l,v));};
    try {
        const r=await fetch("/api/financial-years/"+companyId,{cache:"no-store",signal}); const data=await r.json();
        if(!r.ok || !data.success) throw new Error(data.message || "FINANCIAL YEAR LOAD FAILED");
        if(signal.aborted || document.documentElement.dataset.activeCompanyId!==String(companyId)) return;
        const years=data.years;
        if(!years.length) throw new Error("NO FINANCIAL YEARS FOUND");
        opts(fy,years.map(y=>[String(y.id),y.financial_year]));
        opts(type,[["year","FULL FINANCIAL YEAR"],["quarter","QUARTERLY"],["month","MONTHLY"],["week","WEEKLY"],["custom","CUSTOM DATE RANGE"]]);
        const current=years.find(y=>y.is_current)||years[0]; fy.value=String(current.id);
        controls.forEach(x=>x.disabled=false);
        const chosen=()=>years.find(y=>String(y.id)===fy.value);
        function valid(){const f=chosen(); return !!(f&&from.value&&to.value&&from.value<=to.value&&from.value>=f.start_date&&to.value<=f.end_date);}
        function dates(){
            const f=chosen(), y=Number(f.start_date.slice(0,4)), i=Number(part.value||0);
            status.textContent="FY STATUS: "+f.status;
            from.min=to.min=f.start_date; from.max=to.max=f.end_date;
            from.readOnly=to.readOnly=type.value!=="custom";
            if(type.value==="year"){from.value=f.start_date;to.value=f.end_date;}
            if(type.value==="quarter"){from.value=iso(date(y,3+i*3,1));to.value=iso(date(y,6+i*3,0));}
            if(type.value==="month"){from.value=iso(date(y,3+i,1));to.value=iso(date(y,4+i,0));}
            if(type.value==="week"){const a=new Date(Date.parse(f.start_date)+i*604800000);from.value=iso(a);to.value=iso(new Date(Math.min(a.getTime()+518400000,Date.parse(f.end_date))));}
            apply.disabled=!valid(); msg.className="";msg.textContent="";
        }
        function rebuild(){
            const f=chosen(), y=Number(f.start_date.slice(0,4));
            group.hidden=!["quarter","month","week"].includes(type.value);
            if(type.value==="quarter"){ $("periodValueLabel").textContent="QUARTER"; opts(part,["APR–JUN","JUL–SEP","OCT–DEC","JAN–MAR"].map((v,i)=>[String(i),`Q${i+1} ${v}`])); }
            if(type.value==="month"){ $("periodValueLabel").textContent="MONTH"; opts(part,Array.from({length:12},(_,i)=>[String(i),date(y,3+i,1).toLocaleString("en-IN",{month:"long",year:"numeric",timeZone:"UTC"}).toUpperCase()])); }
            if(type.value==="week"){ $("periodValueLabel").textContent="WEEK"; const count=Math.ceil((Date.parse(f.end_date)-Date.parse(f.start_date)+86400000)/604800000); opts(part,Array.from({length:count},(_,i)=>[String(i),"WEEK "+(i+1)])); }
            from.value=f.start_date;to.value=f.end_date;dates();
        }
        function commit(){
            if(!valid()){msg.className="is-error";msg.textContent="INVALID DATE RANGE";return;}
            const root=document.documentElement;
            root.dataset.financialYear=chosen().financial_year;
            root.dataset.periodFrom=from.value;
            root.dataset.periodTo=to.value;
            display.textContent=fmt(from.value)+" — "+fmt(to.value);
            msg.className="is-success";msg.textContent="PERIOD APPLIED";
            const periodScreen=$("financialPeriodScreen");
            const moduleWorkspace=$("erpModuleWorkspace");
            if(periodScreen) periodScreen.hidden=true;
            if(moduleWorkspace) moduleWorkspace.hidden=false;
            document.documentElement.dataset.erpCurrentScreen = "module-home";
            document.dispatchEvent(new CustomEvent("erp:period-change",{detail:{companyId,financialYear:root.dataset.financialYear,from:root.dataset.periodFrom,to:root.dataset.periodTo}}));
        }
        fy.addEventListener("change",rebuild,{signal});type.addEventListener("change",rebuild,{signal});part.addEventListener("change",dates,{signal});
        for(const el of [from,to]) el.addEventListener("input",()=>{apply.disabled=!valid();msg.className=valid()?"":"is-error";msg.textContent=valid()?"":"SELECT DATES WITHIN FINANCIAL YEAR";},{signal});
        apply.addEventListener("click",commit,{signal});reset.addEventListener("click",()=>{fy.value=String(current.id);type.value="year";rebuild();commit();},{signal});
        rebuild();
    } catch(e) {if(!signal.aborted){msg.className="is-error";msg.textContent=e.message;}}
}
// =========================================
// DYNAMIC INDUSTRY THEME ENGINE
// =========================================

async function applyIndustryTheme(businessType) {

    resetIndustryTheme();

    const root = document.documentElement;
    const companyId = root.dataset.activeCompanyId;

    try {

        const response = await fetch("/api/business-types");

        if (!response.ok) {
            throw new Error("Industry master unavailable");
        }

        const result = await response.json();

        if (!result.success) return;

        const normalize = value =>
            String(value || "").trim().toUpperCase();

        const industry = result.businessTypes.find(item =>
            normalize(item.business_type) ===
            normalize(businessType)
        );

        if (!industry) return;

        // Prevent an old request applying to another company

        if (root.dataset.activeCompanyId !== companyId) return;

        if (normalize(
            document.getElementById("activeCompanyType")
                ?.textContent.replace(/^BUSINESS TYPE:\s*/i, "")
        ) !== normalize(businessType)) return;

        const validColor = (value, fallback) =>
            /^#[0-9A-Fa-f]{6}$/.test(value || "")
                ? value
                : fallback;

        root.dataset.industry = industry.image_key || "corporate";

        root.style.setProperty(
            "--industry-color",
            validColor(industry.theme_color, "#315d7f")
        );

        root.style.setProperty(
            "--industry-dark",
            validColor(industry.theme_dark_color, "#19364f")
        );

        root.style.setProperty(
            "--industry-light",
            validColor(industry.theme_light_color, "#e6ebf0")
        );

    } catch (error) {

        console.error("INDUSTRY THEME ERROR:", error);

    }
}

function resetIndustryTheme() {

    const root = document.documentElement;

    delete root.dataset.industry;

    root.style.removeProperty("--industry-color");
    root.style.removeProperty("--industry-dark");
    root.style.removeProperty("--industry-light");
}

// =========================================
// GATEWAY & DUAL LOGIN DESIGN ENGINE
// =========================================

function updateGatewayLoginDesign(mode) {

    const panel = document.getElementById(
        "erpLoginPanel"
    );

    if (!panel) return;

    const isAdmin = mode === "admin";

    panel.dataset.loginMode =
        isAdmin ? "create" : "select";

    const setText = (id, value) => {

        const element = document.getElementById(id);

        if (element) {
            element.textContent = value;
        }

    };

    // ADMIN AUTHORIZATION DESIGN

    if (isAdmin) {

        setText(
            "gwLoginWindowTitle",
            "RAJA ERP ADMIN LOGIN"
        );

        setText(
            "gwLoginBreadcrumb",
            "Admin Login"
        );

        setText(
            "gwLoginVisualTitle",
            "Company Administration"
        );

        setText(
            "gwLoginVisualText",
            "ADMINISTRATOR ACCESS — COMPANY MANAGEMENT"
        );

        setText(
            "gwLoginFeature1",
            "User & Company Management"
        );

        setText(
            "gwLoginFeature2",
            "Company Selection & ERP Access"
        );

        setText(
            "gwLoginFeature3",
            "Administrative Permissions"
        );

        setText(
            "gwWelcomeTitle",
            "Administrator Login"
        );

        setText(
            "gwUsernameLabel",
            "ADMIN USER ID"
        );

        setText(
            "erpLoginBtn",
            "LOGIN & CONTINUE"
        );

        setText(
            "gwLoginStatus",
            "SUPER ADMINISTRATOR ONLY"
        );

    } else {

        // COMPANY ACCESS LOGIN DESIGN

        setText(
            "gwLoginWindowTitle",
            "ENTERPRISE COMPANY ACCESS"
        );

        setText(
            "gwLoginBreadcrumb",
            "Select Company"
        );

        setText(
            "gwLoginVisualTitle",
            "Business Workspace"
        );

        setText(
            "gwLoginVisualText",
            "ONE SYSTEM. MULTIPLE COMPANIES."
        );

        setText(
            "gwLoginFeature1",
            "Authorized Company Access"
        );

        setText(
            "gwLoginFeature2",
            "Integrated Business Modules"
        );

        setText(
            "gwLoginFeature3",
            "Centralized Data Management"
        );

        setText(
            "gwWelcomeTitle",
            "Welcome Back"
        );

        setText(
            "gwUsernameLabel",
            "USER ID"
        );

        setText(
            "erpLoginBtn",
            "LOGIN & SELECT COMPANY"
        );

        setText(
            "gwLoginStatus",
            "AUTHORIZED COMPANY ACCESS"
        );

    }

    const username = document.getElementById(
        "erpLoginUsername"
    );

    if (username) {

        username.placeholder = isAdmin
            ? "Enter Administrator ID"
            : "Enter User ID";

    }

    resetGatewayPasswordVisibility();

}


// =========================================
// PASSWORD VISIBILITY RESET
// =========================================

function resetGatewayPasswordVisibility() {

    const password = document.getElementById(
        "erpLoginPassword"
    );

    const toggle = document.getElementById(
        "gwTogglePassword"
    );

    if (password) {
        password.type = "password";
    }

    if (toggle) {

        toggle.textContent = "SHOW";

        toggle.setAttribute(
            "aria-pressed", "false"
        );

        toggle.setAttribute(
            "aria-label", "Show password"
        );

    }

}


// =========================================
// PASSWORD SHOW / HIDE CONTROL
// =========================================

function initializeGatewayLoginDesign() {

    const password = document.getElementById(
        "erpLoginPassword"
    );

    const toggle = document.getElementById(
        "gwTogglePassword"
    );

    const form = document.getElementById(
        "erpLoginForm"
    );

    if (!password || !toggle || !form) return;

    toggle.addEventListener("click", function () {

        const makeVisible =
            password.type === "password";

        password.type = makeVisible
            ? "text"
            : "password";

        toggle.textContent = makeVisible
            ? "HIDE"
            : "SHOW";

        toggle.setAttribute(
            "aria-pressed",
            String(makeVisible)
        );

        toggle.setAttribute(
            "aria-label",
            makeVisible
                ? "Hide password"
                : "Show password"
        );

    });

    form.addEventListener("reset", function () {
        resetGatewayPasswordVisibility();
    });

    form.addEventListener("submit", function () {
        resetGatewayPasswordVisibility();
    }, true);

}

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initializeGatewayLoginDesign
    );

} else {

    initializeGatewayLoginDesign();

}

function updateErpWatch() {
  const now = new Date();

  // Analog Hands Rotation
  const sec = now.getSeconds();
  const min = now.getMinutes();
  const hr = now.getHours();

  const secDeg = sec * 6;
  const minDeg = min * 6 + sec * 0.1;
  const hrDeg = (hr % 12) * 30 + min * 0.5;

  const hourHand = document.getElementById('hourHand');
  const minuteHand = document.getElementById('minuteHand');
  const secondHand = document.getElementById('secondHand');

  if (hourHand && minuteHand && secondHand) {
    hourHand.style.transform = `rotate(${hrDeg}deg)`;
    minuteHand.style.transform = `rotate(${minDeg}deg)`;
    secondHand.style.transform = `rotate(${secDeg}deg)`;
  }

  // Day & Date Update
  const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const dayEl = document.getElementById('watchDay');
  const dateEl = document.getElementById('watchDate');

  if (dayEl) dayEl.textContent = days[now.getDay()];
  if (dateEl) {
    const d = String(now.getDate()).padStart(2, '0');
    const m = months[now.getMonth()];
    const y = now.getFullYear();
    dateEl.textContent = `${d} ${m} ${y}`;
  }
}

setInterval(updateErpWatch, 1000);
updateErpWatch();
document.addEventListener("DOMContentLoaded", function () {
  const gwMain = document.querySelector("#erpGateway .gw-main");
  if (!gwMain) return;

  // Purana .gw-visual hata kar fresh 4D Monitor box lagao
  const oldVisual = gwMain.querySelector(".gw-visual");
  if (oldVisual) oldVisual.remove();

  const rightBox = document.createElement("div");
  rightBox.className = "gw-visual gw-4d-stage";
  rightBox.innerHTML = `
    <div class="monitor-4d-wrapper">
      <div class="monitor-4d-glow"></div>
      <div class="monitor-4d-frame">
        <div class="monitor-4d-header">
          <div class="m-dots">
            <span class="d-red"></span>
            <span class="d-amber"></span>
            <span class="d-green"></span>
          </div>
          <span class="m-brand">RAJA ERP • CORE ENGINE 4.0</span>
          <span class="m-live">LIVE</span>
        </div>

        <div class="monitor-4d-screen">
          <div class="m-grid-bg"></div>
          
          <div class="analog-watch-4d">
            <div class="watch-ring"></div>
            <span class="c-num n12">12</span>
            <span class="c-num n3">3</span>
            <span class="c-num n6">6</span>
            <span class="c-num n9">9</span>
            <div class="c-hand h-hand" id="hourHand"></div>
            <div class="c-hand m-hand" id="minuteHand"></div>
            <div class="c-hand s-hand" id="secondHand"></div>
            <div class="c-center"></div>
          </div>

          <div class="m-telemetry">
            <div class="m-day" id="watchDay">THURSDAY</div>
            <div class="m-date" id="watchDate">10 DEC 2026</div>
            <div class="m-divider"></div>
            <div class="m-status-row">
              <span class="pulse-dot"></span> SERVER ACTIVE
            </div>
            <div class="m-bars">
              <span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </div>
      <div class="monitor-4d-neck"></div>
      <div class="monitor-4d-base"></div>
    </div>
    <div class="gw-4d-caption">
      <strong>INTEGRATED ERP PLATFORM</strong>
      <span>ONE SYSTEM • MULTIPLE BUSINESSES</span>
    </div>
  `;

  gwMain.appendChild(rightBox);

  // Instant Analog Clock Engine
  function run4dClock() {
    const now = new Date();
    const sec = now.getSeconds();
    const min = now.getMinutes();
    const hr = now.getHours();

    const sEl = document.getElementById("secondHand");
    const mEl = document.getElementById("minuteHand");
    const hEl = document.getElementById("hourHand");

    if (sEl) sEl.style.transform = `rotate(${sec * 6}deg)`;
    if (mEl) mEl.style.transform = `rotate(${min * 6 + sec * 0.1}deg)`;
    if (hEl) hEl.style.transform = `rotate(${(hr % 12) * 30 + min * 0.5}deg)`;

    const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
    const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    const dEl = document.getElementById("watchDay");
    const dtEl = document.getElementById("watchDate");

    if (dEl) dEl.textContent = days[now.getDay()];
    if (dtEl) {
      dtEl.textContent = `${String(now.getDate()).padStart(2, "0")} ${months[now.getMonth()]} ${now.getFullYear()}`;
    }
  }
  setInterval(run4dClock, 1000);
  run4dClock();
});


// ======================================
// RAJA ERP - CENTRAL T-CODE MASTER
// ======================================

const rajaTcodeMaster = [
    {
        code: "RJ-CMP-001",
        name: "Create Company",
        module: "Company",
        action: "create"
    },
    {
        code: "RJ-CMP-002",
        name: "Select Company",
        module: "Company",
        action: "select"
    },
    {
        code: "RJ-ADM-001",
        name: "Administration",
        module: "Admin",
        action: "admin"
    }
];

// HTML ELEMENTS
const rajaTcodeInput = document.getElementById("rajaTcodeInput");
const rajaTcodeOpenBtn = document.getElementById("rajaTcodeOpenBtn");
const rajaTcodeMessage = document.getElementById("rajaTcodeMessage");
const rajaTcodeResults = document.getElementById("rajaTcodeResults");

let rajaTcodeMatches = [];
let rajaTcodeActiveIndex = -1;
let rajaTcodeSelected = null;


// ======================================
// SEARCH T-CODE MASTER
// ======================================

function searchRajaTcodes() {

    const query = rajaTcodeInput.value.trim().toLowerCase();

    rajaTcodeResults.innerHTML = "";
    rajaTcodeMatches = [];
    rajaTcodeActiveIndex = -1;
    rajaTcodeSelected = null;
    rajaTcodeMessage.textContent = "";

    if (!query) {
        rajaTcodeResults.hidden = true;
        return;
    }

    rajaTcodeMatches = rajaTcodeMaster.filter(item =>
        item.code.toLowerCase().includes(query) ||
        item.name.toLowerCase().includes(query) ||
        item.module.toLowerCase().includes(query)
    );

    if (rajaTcodeMatches.length === 0) {
        rajaTcodeResults.hidden = true;
        rajaTcodeMessage.textContent = "Transaction Not Found";
        return;
    }

    rajaTcodeMatches.forEach((item, index) => {

        const result = document.createElement("div");
        result.className = "tcode-result-item";

        const code = document.createElement("strong");
        code.textContent = item.code;

        const name = document.createElement("small");
        name.textContent = item.name + " | " + item.module;

        result.appendChild(code);
        result.appendChild(name);

        result.addEventListener("click", function() {
            selectRajaTcode(item);
            openRajaTransaction();
        });

        rajaTcodeResults.appendChild(result);
    });

    rajaTcodeResults.hidden = false;
}


// ======================================
// SELECT SEARCH RESULT
// ======================================

function selectRajaTcode(item) {

    rajaTcodeSelected = item;
    rajaTcodeInput.value = item.code;

    rajaTcodeResults.hidden = true;
    rajaTcodeMessage.textContent = "";
}


// ======================================
// KEYBOARD NAVIGATION
// ======================================

function handleRajaTcodeKeyboard(event) {

    if (event.key === "ArrowDown") {

        if (rajaTcodeResults.hidden || !rajaTcodeMatches.length) return;

        event.preventDefault();

        rajaTcodeActiveIndex =
            (rajaTcodeActiveIndex + 1) % rajaTcodeMatches.length;

    } else if (event.key === "ArrowUp") {

        if (rajaTcodeResults.hidden || !rajaTcodeMatches.length) return;

        event.preventDefault();

        rajaTcodeActiveIndex =
            (rajaTcodeActiveIndex - 1 + rajaTcodeMatches.length) %
            rajaTcodeMatches.length;

    } else if (event.key === "Enter") {

        event.preventDefault();

        if (rajaTcodeActiveIndex >= 0) {
            selectRajaTcode(rajaTcodeMatches[rajaTcodeActiveIndex]);
        }

        openRajaTransaction();
        return;

    } else if (event.key === "Escape") {

        rajaTcodeResults.hidden = true;
        return;
    }

    const resultItems =
        rajaTcodeResults.querySelectorAll(".tcode-result-item");

    resultItems.forEach((item, index) => {
        item.classList.toggle(
            "active",
            index === rajaTcodeActiveIndex
        );
    });
}


// ======================================
// OPEN SELECTED TRANSACTION
// ======================================

function openRajaTransaction() {

    const query = rajaTcodeInput.value.trim().toLowerCase();

    if (!query) {
        rajaTcodeMessage.textContent = "Enter a Transaction Code or Name.";
        return;
    }

    let item = rajaTcodeSelected;

    if (!item || item.code.toLowerCase() !== query) {

        item = rajaTcodeMaster.find(entry =>
            entry.code.toLowerCase() === query ||
            entry.name.toLowerCase() === query
        );
    }

    if (!item) {
        rajaTcodeMessage.textContent = "Please select a valid transaction.";
        return;
    }

    rajaTcodeResults.hidden = true;
    rajaTcodeMessage.textContent = "";

    if (item.action === "create") {

        const createButton = document.getElementById("gatewayCreateBtn");

        if (createButton) {
            createButton.click();
        } else {
            rajaTcodeMessage.textContent = "Create Company is unavailable.";
        }

    } else if (item.action === "select") {

        const adminButton = document.getElementById("gatewayCreateBtn");

        if (adminButton) {
            adminButton.click();
        } else {
            rajaTcodeMessage.textContent = "Admin Login is unavailable.";
        }

    } else if (item.action === "admin") {

        window.location.href = "/admin.html";
    }
}


// ======================================
// EVENT LISTENERS
// ======================================

if (
    rajaTcodeInput &&
    rajaTcodeOpenBtn &&
    rajaTcodeMessage &&
    rajaTcodeResults
) {

    rajaTcodeInput.addEventListener("input", searchRajaTcodes);

    rajaTcodeInput.addEventListener("keydown", handleRajaTcodeKeyboard);

    rajaTcodeOpenBtn.addEventListener("click", openRajaTransaction);

}
