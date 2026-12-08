/* =========================================
   RAJA LOGISTICS ERP - BUG-FREE SCRIPT.JS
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

                if (companyListStatus) companyListStatus.textContent = result.companies.length + " COMPANY RECORD(S) FOUND.";
                result.companies.forEach(company => {
                    const card = document.createElement("div");
                    card.className = "company-record-card";

                    const heading = document.createElement("h3");
                    heading.textContent = company.company_legal_name || "";
                    card.appendChild(heading);

                    [
                        ["Company ID", company.company_id],
                        ["Trade Name", company.trade_display_name],
                        ["Constitution", company.business_constitution],
                        ["Business Type", company.business_type],
                        ["PAN", company.pan],
                        ["GSTIN", company.gstin],
                        ["Contact", company.official_contact_number],
                        ["Email", company.official_email],
                        ["City", company.registered_city],
                        ["State", company.registered_state]
                    ].forEach(([label, value]) => {
                        const p = document.createElement("p");
                        p.textContent = label + ": " + (value || "Not Available");
                        card.appendChild(p);
                    });

                    companyListContainer.appendChild(card);
                });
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

        dropdown.innerHTML = '<option value="">Select Business Type</option>';

        data.businessTypes.forEach(item => {
            const option = document.createElement("option");
            option.value = item.business_type;
            option.textContent = item.business_type;
            dropdown.appendChild(option);
        });

    } catch (error) {
        console.error("Business Type Master:", error);
        dropdown.innerHTML = '<option value="">Error loading master</option>';
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadBusinessTypes);
} else {
    loadBusinessTypes();
}
