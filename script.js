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

    function openCompanyWorkspace(company) {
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

        document.documentElement.dataset.activeCompanyId = String(companyId);
        document.documentElement.dataset.activeCompanyName = legalName;

        const operationsTab = document.querySelector('.erp-nav-tab[data-module-code="OPS"]');
        if (operationsTab) operationsTab.click();

        if (erpWorkspace) erpWorkspace.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (changeCompanyBtn) {
        changeCompanyBtn.addEventListener("click", function () {
            if (erpWorkspace) erpWorkspace.hidden = true;
            if (companyAccessPanel) companyAccessPanel.hidden = false;
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
    }

    // 1. START / CREATE COMPANY BUTTON
    if (startButton && companyCreationPanel) {
        startButton.addEventListener("click", function () {
            companyCreationPanel.hidden = false;
            startButton.setAttribute("aria-expanded", "true");
            if (systemMessage) systemMessage.textContent = "COMPANY CREATION MODULE STARTED!";
            companyCreationPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        });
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
                const savedCompaniesButton = document.getElementById("viewCompaniesBtn");
                if (savedCompaniesButton) savedCompaniesButton.click();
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

                const columns = [
                    ["COMPANY ID", "company_id"],
                    ["COMPANY LEGAL NAME", "company_legal_name"],
                    ["TRADE NAME", "trade_display_name"],
                    ["CONSTITUTION", "business_constitution"],
                    ["BUSINESS TYPE", "business_type"],
                    ["PAN", "pan"],
                    ["GSTIN", "gstin"],
                    ["CONTACT NUMBER", "official_contact_number"],
                    ["EMAIL", "official_email"],
                    ["CITY", "registered_city"],
                    ["STATE", "registered_state"]
                ];

                const search = document.createElement("input");
                search.type = "search";
                search.placeholder = "Search Company Name, PAN, GSTIN...";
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
                            td.textContent = company[key] == null || company[key] === "" ? "-" : String(company[key]).toUpperCase();
                            td.style.cssText = "padding:14px; border:1px solid #d5deea; color:#17365d;";
                            tr.appendChild(td);
                        });

                        const actionTd = document.createElement("td");
                        actionTd.style.cssText = "padding:10px 14px; border:1px solid #d5deea; text-align:center;";

                        const selectBtn = document.createElement("button");
                        selectBtn.type = "button";
                        selectBtn.textContent = "SELECT";
                        selectBtn.style.cssText = "padding:7px 14px; font-size:11px;";

                        selectBtn.addEventListener("click", () => {
                            localStorage.setItem("activeCompany", JSON.stringify(company));
                            openCompanyWorkspace(company);
                        });

        actionTd.appendChild(selectBtn);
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
        columns.some(([label, key]) => String(company[key] ?? "").toUpperCase().includes(keyword))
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

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadBusinessTypes);
} else {
    loadBusinessTypes();
}

/* =========================================
   RAJA ERP - MAIN TAB NAVIGATION
   ========================================= */

function initializeERPMainNavigation() {
    const navigationTabs = document.querySelectorAll(".erp-nav-tab");

    const moduleInfo = {
        DB:  { title: "DASHBOARD",  description: "COMPANY DASHBOARD WORKSPACE" },
        OPS: { title: "OPERATIONS", description: "ENQUIRY AND OPERATIONAL WORKSPACE" },
        FIN: { title: "FINANCE",    description: "FINANCE AND ACCOUNTS WORKSPACE" },
        RPT: { title: "REPORTS",    description: "REPORTING WORKSPACE" }
    };

    navigationTabs.forEach(function(tab) {
        tab.addEventListener("click", function() {
            navigationTabs.forEach(function(item) {
                item.classList.remove("active");
                item.setAttribute("aria-pressed", "false");
            });

            tab.classList.add("active");
            tab.setAttribute("aria-pressed", "true");

            const moduleCode = tab.dataset.moduleCode;
            const info = moduleInfo[moduleCode];
            document.documentElement.dataset.activeModule = moduleCode;

            const codeElement = document.getElementById("erpModuleCode");
            const titleElement = document.getElementById("erpModuleTitle");
            const descriptionElement = document.getElementById("erpModuleDescription");

            if (codeElement) codeElement.textContent = moduleCode;
            if (titleElement && info) titleElement.textContent = info.title;
            if (descriptionElement && info) descriptionElement.textContent = info.description;

            const enquiryPanel = document.getElementById("enquiryModule");
            if (enquiryPanel) enquiryPanel.hidden = moduleCode !== "OPS";
            if (moduleCode === "OPS") initializeEnquiryModule();
            console.log("ACTIVE ERP MODULE:", moduleCode);
        });
    });
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeERPMainNavigation);
} else {
    initializeERPMainNavigation();
}

/* ENQUIRY-FIRST OPERATIONS MODULE */
let enquiryModuleInitialized = false;
function initializeEnquiryModule() {
    if (enquiryModuleInitialized) return;
    const form = document.getElementById("enquiryForm");
    if (!form) return;
    enquiryModuleInitialized = true;
    const get = id => document.getElementById(id);
    const saveButton = get("saveEnquiryBtn");
    const status = get("enquirySaveStatus");
    const listPanel = get("enquiryListPanel");
    const listContainer = get("enquiryListContainer");
    const listStatus = get("enquiryListStatus");
    const activeCompanyId = () => Number(document.documentElement.dataset.activeCompanyId || 0);
    const setStatus = (message, type) => {
        status.textContent = message;
        status.className = "enquiry-status " + (type || "");
    };
    const showForm = () => { form.hidden = false; listPanel.hidden = true; };

    async function loadEnquiries() {
        const companyId = activeCompanyId();
        if (!companyId) return;
        listStatus.textContent = "LOADING ENQUIRIES...";
        listStatus.className = "enquiry-status is-loading";
        listContainer.replaceChildren();
        try {
            const response = await fetch("/api/enquiries/" + companyId);
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || "Unable to load enquiries.");
            const rows = result.enquiries || [];
            if (!rows.length) { listStatus.textContent = "NO ENQUIRIES FOUND FOR THIS COMPANY."; return; }
            const columns = [
                ["ENQUIRY ID", "enquiry_id"], ["CUSTOMER", "customer_name"],
                ["CONTACT", "contact_person"], ["MOBILE", "mobile"],
                ["PICKUP", "from_city"], ["DELIVERY", "to_city"],
                ["MATERIAL", "material_nature"], ["WEIGHT (TON)", "weight_ton"]
            ];
            const table = document.createElement("table");
            const thead = document.createElement("thead");
            const headRow = document.createElement("tr");
            columns.forEach(([label]) => {
                const th = document.createElement("th");
                th.textContent = label;
                headRow.appendChild(th);
            });
            thead.appendChild(headRow);
            table.appendChild(thead);
            const tbody = document.createElement("tbody");
            rows.forEach(record => {
                const tr = document.createElement("tr");
                columns.forEach(([, key]) => {
                    const td = document.createElement("td");
                    td.textContent = record[key] == null || record[key] === "" ? "-" : String(record[key]);
                    tr.appendChild(td);
                });
                tbody.appendChild(tr);
            });
            table.appendChild(tbody);
            listContainer.appendChild(table);
            listStatus.textContent = rows.length + " ENQUIRY RECORD(S) FOUND.";
            listStatus.className = "enquiry-status is-success";
        } catch (error) {
            listStatus.textContent = error.message;
            listStatus.className = "enquiry-status is-error";
        }
    }

    get("showEnquiryListBtn").addEventListener("click", async () => {
        form.hidden = true;
        listPanel.hidden = false;
        await loadEnquiries();
    });
    get("backToEnquiryBtn").addEventListener("click", showForm);

    form.addEventListener("submit", async event => {
        event.preventDefault();
        const companyId = activeCompanyId();
        if (!companyId) return setStatus("PLEASE SELECT AN ACTIVE COMPANY FIRST.", "is-error");
        const value = id => get(id).value.trim();
        const payload = {
            companyId,
            customerName: value("enqCustomerName"),
            contactPerson: value("enqContactPerson"),
            mobile: value("enqMobile"),
            designation: value("enqDesignation"),
            email: value("enqEmail"),
            leadSource: value("enqLeadSource"),
            fromPin: value("enqFromPin"),
            fromCity: value("enqFromCity"),
            fromState: value("enqFromState"),
            fromLandmark: value("enqFromLandmark"),
            toPin: value("enqToPin"),
            toCity: value("enqToCity"),
            toState: value("enqToState"),
            toLandmark: value("enqToLandmark"),
            materialNature: value("enqMaterialNature"),
            materialSize: value("enqMaterialSize"),
            weightTon: value("enqWeightTon"),
            truckType: value("enqTruckType"),
            loadType: value("enqLoadType")
        };
        if (!/^\d{6}$/.test(payload.fromPin) || !/^\d{6}$/.test(payload.toPin)) {
            return setStatus("PLEASE ENTER VALID 6-DIGIT PICKUP AND DELIVERY PIN CODES.", "is-error");
        }
        saveButton.disabled = true;
        setStatus("SAVING ENQUIRY...", "is-loading");
        try {
            const response = await fetch("/api/enquiry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || "Enquiry could not be saved.");
            setStatus("ENQUIRY SAVED SUCCESSFULLY. ENQUIRY ID: " + result.enquiryId, "is-success");
            form.reset();
        } catch (error) {
            setStatus(error.message, "is-error");
        } finally {
            saveButton.disabled = false;
        }
    });
}
