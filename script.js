/* =========================================
   RAJA LOGISTICS ERP - COMPLETE SCRIPT.JS
========================================= */
document.addEventListener("DOMContentLoaded", function () {
    const startButton = document.getElementById("startButton");
    const companyCreationPanel = document.getElementById("companyCreationPanel");
    const systemMessage = document.getElementById("systemMessage");

    // 1. START / CREATE COMPANY BUTTON
    if (startButton && companyCreationPanel) {
        startButton.addEventListener("click", function () {
            companyCreationPanel.hidden = false;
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
                            const activeHeading = document.querySelector("#activeCompanyName, .active-company-section h3");
                            if (activeHeading) {
                                activeHeading.textContent = `${company.company_legal_name} (ID: ${company.company_id})`;
                            }
