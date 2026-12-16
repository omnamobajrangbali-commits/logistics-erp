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
    let loginMode = "admin", generation = 0, isSystemAdmin = false, editingCompanyId = null, editingCompanySnapshot = null;
    let refreshCompanyProgress = () => {};
    let setCompanySectionOpen = () => {};
    const show = (el, visible) => { if(el) el.hidden = !visible; };
    const erpFetch = (url, opts) => (window.erpPreviewDemo?.fetch || window.fetch)(url, opts);
    async function api(url, body) {
        const r = await erpFetch(url, body === undefined ? {cache:"no-store"} : {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
        const ct = (r.headers.get("content-type") || "").toLowerCase();
        if (!ct.includes("application/json")) {
            throw new Error("API RESPONSE UNAVAILABLE IN PREVIEW");
        }
        const d = await r.json();
        if(!r.ok || !d.success) throw new Error(d.message || "REQUEST FAILED");
        return d;
    }
    function home() {
        generation++;
        editingCompanyId = null;
        editingCompanySnapshot = null;
        const saveButton = document.getElementById("saveCompanyBtn");
        if(saveButton) saveButton.textContent = "SAVE COMPANY";
        if(periodController) periodController.abort();
        for(const field of companyCreationPanel.querySelectorAll("input,select,textarea")) {
            if(field.tagName==="SELECT") field.selectedIndex=0;
            else if(field.type==="checkbox" || field.type==="radio") field.checked=field.defaultChecked;
            else field.value=field.type==="file"?"":field.defaultValue;
        }
        refreshCompanyProgress();
        for(const id of ["companySaveStatus","systemMessage","activeCompanyName","activeCompanyType","activeCompanyId"]) { const el=document.getElementById(id); if(el) el.textContent=""; }
        delete document.documentElement.dataset.financialYear;
        delete document.documentElement.dataset.periodFrom;
        delete document.documentElement.dataset.periodTo;
        document.body.classList.remove("erp-fullscreen-lock");
        const moduleHost = document.getElementById("companyModuleContainer");
        if (moduleHost) { moduleHost.classList.remove("ef-fullscreen-host"); moduleHost.replaceChildren(); }
        if (companyCreationPanel) { companyCreationPanel.classList.remove("company-form-fullscreen"); companyCreationPanel.hidden = true; }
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
    let previewDemoAvailable = false;
    const previewDemoBtn = document.getElementById("previewDemoBtn");
    async function checkPreviewDemoStatus() {
        try {
            if (window.erpPreviewDemo?.checkAvailability) {
                previewDemoAvailable = await window.erpPreviewDemo.checkAvailability();
            } else {
                const data = await api("/api/preview-status");
                previewDemoAvailable = Boolean(data.previewDemoAvailable);
            }
        } catch {
            previewDemoAvailable = true;
        }
        if (previewDemoBtn) previewDemoBtn.hidden = !previewDemoAvailable;
    }
    checkPreviewDemoStatus();

    async function completeLogin(loginResult, stamp) {
        if(stamp!==generation) return;
        if (gatewayIntent === "administration") {
            if(!loginResult.user?.is_super_admin) throw new Error("ADMINISTRATION ACCESS DENIED");
            window.location.assign("/admin.html");
            return;
        }
        if(gatewayIntent==="create"&&!loginResult.user?.is_super_admin) throw new Error("ONLY SYSTEM ADMINISTRATOR CAN CREATE A COMPANY");
        loginForm.reset(); show(loginPanel,false); show(companyAccessPanel,true); show(toolbar,true);
        const canCreateCompany=!!loginResult.user?.is_super_admin;
        isSystemAdmin=canCreateCompany;
        show(welcome,canCreateCompany && gatewayIntent!=="select"); show(document.getElementById("startButton"),canCreateCompany && gatewayIntent!=="select");
        show(companyCreationPanel,false); show(listSection,true);
        await loadBusinessTypes();
        if (gatewayIntent === "create") {
            document.getElementById("startButton").click();
        } else {
            document.getElementById("viewCompaniesBtn").click();
        }
        gatewayIntent = "admin";
    }

    function openLogin(mode, intent = "admin") {
       updateGatewayLoginDesign(mode);
        gatewayIntent = intent;
        generation++;
        loginMode=mode; show(gateway,false); show(companyAccessPanel,false); show(erpWorkspace,false); show(loginPanel,true);
        loginForm.reset(); loginMessage.textContent="";
        document.getElementById("loginTitle").textContent=intent==="select"?"USER / BRANCH LOGIN":"ADMIN LOGIN";
        document.getElementById("loginDescription").textContent=intent==="select"?"USE YOUR ASSIGNED COMPANY AND BRANCH ACCESS":"ADMINISTRATOR ACCESS ONLY";
        document.getElementById("loginCompanyName").textContent="";
        if (previewDemoBtn) previewDemoBtn.hidden = !previewDemoAvailable;
        document.getElementById("erpLoginUsername").focus();
    }
    if(gateway && loginPanel && loginForm) {
        document.getElementById("gatewayCreateBtn").onclick=()=>openLogin("admin","create");
        document.getElementById("gatewaySelectBtn").onclick=()=>openLogin("admin","select");
        document.getElementById("gatewayAdminBtn").onclick=()=>openLogin("admin","administration");
        document.getElementById("loginBackBtn").onclick=logoutHome;
        document.getElementById("backToGatewayBtn").onclick=logoutHome;
        if (previewDemoBtn) {
            previewDemoBtn.addEventListener("click", async () => {
                if (!previewDemoAvailable) return;
                const btn=document.getElementById("erpLoginBtn"), back=document.getElementById("loginBackBtn"), stamp=generation;
                previewDemoBtn.disabled=true; if(btn)btn.disabled=true; if(back)back.disabled=true;
                loginMessage.className="is-loading"; loginMessage.textContent="ENTERING PREVIEW DEMO MODE...";
                try {
                    window.erpPreviewDemo?.activate();
                    const loginResult=await api("/api/auth/preview-demo",{});
                    await completeLogin(loginResult, stamp);
                } catch(err) {
                    if(stamp===generation) { loginMessage.className="is-error"; loginMessage.textContent=err.message; }
                } finally {
                    previewDemoBtn.disabled=false; if(btn)btn.disabled=false; if(back)back.disabled=false;
                }
            });
        }
        loginForm.addEventListener("submit",async e=>{
            e.preventDefault(); const btn=document.getElementById("erpLoginBtn");
            const mode=loginMode, stamp=generation;
            btn.disabled=true; document.getElementById("loginBackBtn").disabled=true; if(previewDemoBtn)previewDemoBtn.disabled=true;
            loginMessage.className="is-loading"; loginMessage.textContent="VERIFYING...";
            try {
                const loginResult=await api("/api/auth/login",{username:document.getElementById("erpLoginUsername").value,password:document.getElementById("erpLoginPassword").value,mode});
                await completeLogin(loginResult, stamp);
            } catch(err) { if(stamp===generation) { loginMessage.className="is-error"; loginMessage.textContent=err.message; } }
            finally { btn.disabled=false; document.getElementById("loginBackBtn").disabled=false; if(previewDemoBtn)previewDemoBtn.disabled=false; }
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
        const gateway=document.getElementById("erpGateway");if(gateway)gateway.hidden=true;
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
        if (tcodeHost) tcodeHost.hidden = true;
        if (tcodeBar) tcodeBar.hidden = true;
        const selectedCompanyPanel = document.getElementById("selectedCompanyPanel");
        if (periodScreen) periodScreen.hidden = true;
        if (moduleWorkspace) moduleWorkspace.hidden = false;
        const moduleScreen=document.getElementById("erpModuleScreen");
        const moduleExplorer=document.getElementById("erpModuleExplorer");
        if(moduleScreen)moduleScreen.hidden=false;
        if(moduleExplorer)moduleExplorer.hidden=true;
        if (selectedCompanyPanel) selectedCompanyPanel.hidden = true;
        initializeFinancialPeriod(companyId);
        window.__erpBranchBeforeFY=true;
        if(window.erpForms?.openBranchMaster)window.erpForms.openBranchMaster();
        else { if(companyListStatus)companyListStatus.textContent="BRANCH MASTER IS STILL LOADING. REFRESH ONCE."; }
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
    if (startButton && companyCreationPanel) {
        startButton.addEventListener("click", function () {
            const willOpen = companyCreationPanel.hidden;
            companyCreationPanel.hidden = !willOpen;
            companyCreationPanel.classList.toggle("company-form-fullscreen", willOpen);
            document.body.classList.toggle("erp-fullscreen-lock", willOpen);
            show(welcome, !willOpen && isSystemAdmin);
            show(listSection, !willOpen);
            startButton.setAttribute("aria-expanded", String(willOpen));
            startButton.textContent = willOpen ? "HIDE COMPANY FORM" : "CREATE COMPANY";
            if (systemMessage) systemMessage.textContent = willOpen ? "COMPANY CREATION MODULE OPENED." : "COMPANY CREATION MODULE COLLAPSED.";
            if (willOpen) {
                const firstSec = companyCreationPanel.querySelector(".company-section[data-progress-section='1']");
                if (firstSec) setCompanySectionOpen(firstSec, true);
                refreshCompanyProgress();
                companyCreationPanel.scrollTo?.(0, 0);
            }
        });
    }

    if (companyCreationPanel) {
        const progress = document.createElement("section");
        progress.className = "company-form-progress";
        progress.id = "companyFormProgress";
        progress.setAttribute("aria-label", "Company form completion");
        progress.innerHTML = `
            <div class="company-progress-header">
                <div class="company-progress-title-group">
                    <span class="company-progress-eyebrow">COMPANY REGISTRATION</span>
                    <strong class="company-progress-title">OVERALL FORM COMPLETION</strong>
                </div>
                <div class="company-progress-meter-group">
                    <div class="company-progress-meta">
                        <span class="company-progress-counts" id="companyOverallCounts">0 / 0 Fields Filled</span>
                        <span class="company-progress-percent" id="companyOverallPercent">0%</span>
                    </div>
                    <div class="company-progress-track" role="progressbar" aria-label="Overall form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                        <span id="companyOverallFill"></span>
                    </div>
                </div>
            </div>
        `;
        const toolbarNode = companyCreationPanel.querySelector(".company-form-toolbar");
        if (toolbarNode) toolbarNode.after(progress);
        else companyCreationPanel.prepend(progress);

        const sections = Array.from(companyCreationPanel.querySelectorAll(".company-section"));
        setCompanySectionOpen = (section, open) => {
            if (!section) return;
            const body = section.querySelector(":scope > .company-section-body");
            const toggle = section.querySelector(":scope > .company-section-toggle");
            if (!body || !toggle) return;
            body.hidden = !open;
            toggle.setAttribute("aria-expanded", String(open));
            section.classList.toggle("is-open", open);
        };

        sections.forEach((section, index) => {
            const heading = section.querySelector(":scope > .section-heading");
            if (!heading) return;
            const body = document.createElement("div");
            body.className = "company-section-body";
            const children = Array.from(section.children).filter(node => node !== heading);
            children.forEach(node => body.appendChild(node));

            const rawTitle = (heading.querySelector("h2")?.textContent || ("SECTION " + (index + 1))).trim();
            const match = rawTitle.match(/^(\d+)\s*[.\-·:]\s*(.+)$/);
            const badgeNum = match ? match[1].padStart(2, "0") : String(index + 1).padStart(2, "0");
            const cleanTitle = match ? match[2].trim() : rawTitle;

            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "company-section-toggle";
            toggle.setAttribute("aria-expanded", "false");
            toggle.innerHTML = `
                <span class="company-toggle-left">
                    <span class="company-toggle-badge"></span>
                    <span class="company-toggle-heading">
                        <span class="company-toggle-title"></span>
                        <span class="company-toggle-description"></span>
                    </span>
                </span>
                <span class="company-toggle-right">
                    <span class="company-section-count" data-section-count>0 / 0 Filled</span>
                    <span class="company-toggle-chevron" aria-hidden="true">
                        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7.5L10 12.5L15 7.5"/></svg>
                    </span>
                </span>
            `;
            toggle.querySelector(".company-toggle-badge").textContent = badgeNum;
            toggle.querySelector(".company-toggle-title").textContent = cleanTitle;
            toggle.querySelector(".company-toggle-description").textContent = heading.querySelector("p")?.textContent || "";
            heading.remove();
            section.append(toggle, body);
            body.hidden = true;
            toggle.addEventListener("click", () => {
                setCompanySectionOpen(section, body.hidden);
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
            if (counts) counts.textContent = `${filled} / ${total} Filled · ${remaining} Remaining`;
            if (track) track.setAttribute("aria-valuenow", String(value));
            if (track) track.style.setProperty("--completion", value + "%");
            progress.classList.toggle("is-complete", total > 0 && filled === total);
        };

        refreshCompanyProgress = () => {
            let allFilled = 0, allTotal = 0;
            sections.forEach(section => {
                const fields = getFields(section);
                const filled = fields.filter(isFilled).length;
                allFilled += filled;
                allTotal += fields.length;
                const count = section.querySelector("[data-section-count]");
                const isDone = fields.length > 0 && filled === fields.length;
                if (count) {
                    count.textContent = `${filled} / ${fields.length} Filled`;
                    count.classList.toggle("is-complete", isDone);
                }
                section.classList.toggle("is-complete", isDone);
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

            const requiredIds = [
                ["companyLegalName", companyData.companyLegalName],
                ["companyConstitution", companyData.companyConstitution],
                ["companyBusinessType", companyData.companyBusinessType],
                ["companyPAN", companyData.companyPAN],
                ["registeredAddress1", companyData.registeredAddress1],
                ["registeredPIN", companyData.registeredPIN],
                ["registeredCity", companyData.registeredCity],
                ["registeredState", companyData.registeredState],
                ["companyContact", companyData.companyContact],
                ["companyEmail", companyData.companyEmail]
            ];
            const firstMissing = requiredIds.find(([, val]) => !val);
            if (firstMissing) {
                const missingEl = document.getElementById(firstMissing[0]);
                const missingSection = missingEl?.closest(".company-section");
                if (missingSection) setCompanySectionOpen(missingSection, true);
                missingEl?.focus();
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

                if(editingCompanyId) companyData.companyId = editingCompanyId;
                const response = await (window.erpPreviewDemo?.fetch || window.fetch)(editingCompanyId ? "/api/company/update" : "/api/company", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(companyData)
                });

                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || "Company save failed.");

                if (companySaveStatus) {
                    companySaveStatus.textContent = (result.message || (editingCompanyId ? "Company updated!" : "Company saved!")) + " COMPANY ID: " + result.company.company_id;
                    companySaveStatus.className = "is-success";
                }
                if(editingCompanyId){
                    editingCompanyId = null;
                    editingCompanySnapshot = null;
                    saveCompanyBtn.textContent = "SAVE COMPANY";saveCompanyBtn.dataset.actionCode="MST-COMPANY-CREATE-001";saveCompanyBtn.dataset.securityAction="CREATE";saveCompanyBtn.hidden=!window.erpSecurity?.can("MST_COMPANY","CREATE");
                    if(companyCreationPanel){companyCreationPanel.classList.remove("company-form-fullscreen");companyCreationPanel.hidden=true;}
                    document.body.classList.remove("erp-fullscreen-lock");
                    show(welcome, isSystemAdmin);
                    show(listSection, true);
                    if(startButton){startButton.textContent="CREATE COMPANY";startButton.setAttribute("aria-expanded","false");}
                    const mode=document.getElementById("companyFormModeTitle");if(mode)mode.textContent="CREATE COMPANY";if(companyCreationPanel)companyCreationPanel.dataset.screenCode="MST-COMPANY-001";
                    document.getElementById("viewCompaniesBtn")?.click();
                    if(window.__erpCompanyReturnToBranch){window.__erpCompanyReturnToBranch=false;const gateway=document.getElementById("erpGateway"),panel=document.getElementById("companyAccessPanel"),erp=document.getElementById("erpWorkspace");if(panel)panel.hidden=true;if(gateway)gateway.hidden=true;if(erp)erp.hidden=false;window.erpForms?.openBranchMaster();}
                } else {
                    if(companyCreationPanel){companyCreationPanel.classList.remove("company-form-fullscreen");companyCreationPanel.hidden=true;}
                    document.body.classList.remove("erp-fullscreen-lock");
                    show(welcome, isSystemAdmin);
                    show(listSection, true);
                    if(startButton){startButton.textContent="CREATE COMPANY";startButton.setAttribute("aria-expanded","false");}
                    document.getElementById("viewCompaniesBtn")?.click();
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
        companyDetailsDialog.addEventListener("close",()=>{const viewBack=document.getElementById("closeCompanyDetailsBtn");if(viewBack)viewBack.textContent="← BACK TO COMPANY REGISTER";if(window.__erpCompanyReturnToBranch){window.__erpCompanyReturnToBranch=false;const gateway=document.getElementById("erpGateway"),panel=document.getElementById("companyAccessPanel"),erp=document.getElementById("erpWorkspace");if(panel)panel.hidden=true;if(gateway)gateway.hidden=true;if(erp)erp.hidden=false;window.erpForms?.openBranchMaster();}});
    }

    const closeCompanyForm = () => {
        if(companyCreationPanel){companyCreationPanel.classList.remove("company-form-fullscreen");companyCreationPanel.hidden=true;}
        document.body.classList.remove("erp-fullscreen-lock");
        show(welcome, isSystemAdmin);
        show(listSection, true);
        editingCompanyId=null;
        editingCompanySnapshot=null;
        if(saveCompanyBtn){saveCompanyBtn.textContent="SAVE COMPANY";saveCompanyBtn.dataset.actionCode="MST-COMPANY-CREATE-001";saveCompanyBtn.dataset.securityAction="CREATE";saveCompanyBtn.hidden=!window.erpSecurity?.can("MST_COMPANY","CREATE");}
        if(startButton){startButton.textContent="CREATE COMPANY";startButton.setAttribute("aria-expanded","false");}
        const mode=document.getElementById("companyFormModeTitle");if(mode)mode.textContent="CREATE COMPANY";
        if(companyCreationPanel)companyCreationPanel.dataset.screenCode="MST-COMPANY-001";
        if(systemMessage && startButton) systemMessage.textContent = "COMPANY CREATION MODULE COLLAPSED.";
        if(!companyListContainer?.children?.length) document.getElementById("viewCompaniesBtn")?.click();
        if(window.__erpCompanyReturnToBranch){window.__erpCompanyReturnToBranch=false;const gateway=document.getElementById("erpGateway"),panel=document.getElementById("companyAccessPanel"),erp=document.getElementById("erpWorkspace");if(panel)panel.hidden=true;if(gateway)gateway.hidden=true;if(erp)erp.hidden=false;window.erpForms?.openBranchMaster();}
    };
    const backFromCompanyEditBtn=document.getElementById("backFromCompanyEditBtn");
    if(backFromCompanyEditBtn) backFromCompanyEditBtn.addEventListener("click", closeCompanyForm);
    const cancelCompanyFormBtn=document.getElementById("cancelCompanyFormBtn");
    if(cancelCompanyFormBtn) cancelCompanyFormBtn.addEventListener("click", closeCompanyForm);
    const resetCompanyFormBtn=document.getElementById("resetCompanyFormBtn");
    if(resetCompanyFormBtn && companyCreationPanel) {
        resetCompanyFormBtn.addEventListener("click", () => {
            if (editingCompanyId && editingCompanySnapshot) {
                Object.entries(editingCompanySnapshot).forEach(([id, val]) => {
                    const field = document.getElementById(id);
                    if (field) field.value = val;
                });
            } else {
                for (const field of companyCreationPanel.querySelectorAll("input,select,textarea")) {
                    if (field.tagName === "SELECT") field.selectedIndex = 0;
                    else if (field.type === "checkbox" || field.type === "radio") field.checked = field.defaultChecked;
                    else field.value = field.type === "file" ? "" : field.defaultValue;
                }
            }
            ["registeredPINStatus", "communicationPINStatus"].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.textContent = ""; el.className = "pin-status"; }
            });
            if (companySaveStatus) {
                companySaveStatus.textContent = editingCompanyId ? "RESTORED SAVED COMPANY DETAILS." : "FORM FIELDS RESET.";
                companySaveStatus.className = "is-loading";
            }
            refreshCompanyProgress();
        });
    }

    if (viewCompaniesBtn && companyListContainer) {
        viewCompaniesBtn.addEventListener("click", async function () {
            try {
                viewCompaniesBtn.disabled = true;
                if (companyListStatus) companyListStatus.textContent = "LOADING COMPANY RECORDS...";

                const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/companies");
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
                        tr.dataset.companyId=String(company.company_id);
                        tr.style.background = index % 2 === 0 ? "#ffffff" : "#f1f5f9";

                        columns.forEach(([label, key]) => {
                            const td = document.createElement("td");
                            td.textContent = key === "__company_code" ? companyCode(company) : (company[key] == null || company[key] === "" ? "-" : String(company[key]).toUpperCase());
                            td.style.cssText = "padding:14px; border:1px solid #d5deea; color:#17365d;";
                            tr.appendChild(td);
                        });

                        const actionTd = document.createElement("td");
                        actionTd.style.cssText = "padding:10px 14px; border:1px solid #d5deea; text-align:center;";

                        let viewBtn=null;
                        if(company.can_view){
                        viewBtn = document.createElement("button");
                        viewBtn.type = "button";
                        viewBtn.textContent = "VIEW";
                        viewBtn.dataset.actionCode="MST-COMPANY-VIEW-003";
                        viewBtn.className = "company-row-action company-view-action";
                        viewBtn.addEventListener("click", async () => {
                            const dialog = document.getElementById("companyDetailsDialog");
                            const title = document.getElementById("companyDetailsTitle");
                            const body = document.getElementById("companyDetailsBody");
                            if (!dialog || !title || !body) return;
                            try{
                                const detail=await api("/api/company/"+company.company_id);
                                const d=detail.company;
                                title.textContent=d.company_legal_name||d.trade_display_name||"COMPANY PROFILE";
                                const fields=[
                                  ["COMPANY CODE",companyCode(d)],["COMPANY ID",d.company_id],["LEGAL NAME",d.company_legal_name],["TRADE NAME",d.trade_display_name],
                                  ["CONSTITUTION",d.business_constitution],["BUSINESS TYPE",d.business_type],["COMMENCEMENT DATE",d.commencement_date],
                                  ["CIN / LLPIN",d.cin_llpin],["PAN",d.pan],["TAN",d.tan],["GSTIN",d.gstin],["GST TYPE",d.gst_registration_type],
                                  ["GST REGISTRATION DATE",d.gst_registration_date],["MSME / UDYAM",d.msme_udyam_number],["IEC",d.iec_code],
                                  ["REGISTERED ADDRESS",d.registered_address_line1],["REGISTERED ADDRESS 2",d.registered_address_line2],["REGISTERED PIN",d.registered_pin],
                                  ["REGISTERED CITY",d.registered_city],["REGISTERED STATE",d.registered_state],["REGISTERED COUNTRY",d.registered_country],
                                  ["COMMUNICATION ADDRESS",d.communication_address_line1],["COMMUNICATION ADDRESS 2",d.communication_address_line2],
                                  ["COMMUNICATION PIN",d.communication_pin],["COMMUNICATION CITY",d.communication_city],["COMMUNICATION STATE",d.communication_state],
                                  ["COMMUNICATION COUNTRY",d.communication_country],["OFFICIAL CONTACT",d.official_contact_number],["OFFICIAL EMAIL",d.official_email],["WEBSITE",d.company_website]
                                ];
                                body.replaceChildren();
                                const dateFields=new Set(["COMMENCEMENT DATE","GST REGISTRATION DATE"]);fields.forEach(([label,value])=>{const item=document.createElement("div");item.className="company-detail-item";const caption=document.createElement("span");caption.textContent=label;const valueNode=document.createElement("strong");let shown=value;if(dateFields.has(label)&&value){const dt=new Date(value);if(!Number.isNaN(dt.getTime()))shown=dt.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"});}valueNode.textContent=shown==null||shown===""?"—":String(shown);item.append(caption,valueNode);body.appendChild(item);});
                                if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
                            }catch(error){if(companyListStatus)companyListStatus.textContent=error.message;}
                        });
                        }

                        if(company.can_edit){
                            const editBtn=document.createElement("button");
                            editBtn.type="button";editBtn.textContent="EDIT";editBtn.dataset.actionCode="MST-COMPANY-EDIT-002";editBtn.className="company-row-action company-edit-action";
                            editBtn.addEventListener("click",async()=>{
                                try{
                                    const detail=await api("/api/company/"+company.company_id),d=detail.company;
                                    const map={companyLegalName:"company_legal_name",companyDisplayName:"trade_display_name",companyConstitution:"business_constitution",companyBusinessType:"business_type",companyStartDate:"commencement_date",companyCIN:"cin_llpin",companyPAN:"pan",companyTAN:"tan",companyGSTIN:"gstin",companyGSTType:"gst_registration_type",companyGSTDate:"gst_registration_date",companyMSME:"msme_udyam_number",companyIEC:"iec_code",registeredAddress1:"registered_address_line1",registeredAddress2:"registered_address_line2",registeredPIN:"registered_pin",registeredCity:"registered_city",registeredState:"registered_state",registeredCountry:"registered_country",communicationAddress1:"communication_address_line1",communicationAddress2:"communication_address_line2",communicationPIN:"communication_pin",communicationCity:"communication_city",communicationState:"communication_state",communicationCountry:"communication_country",companyContact:"official_contact_number",companyEmail:"official_email",companyWebsite:"company_website"};
                                    editingCompanySnapshot = {};
                                    Object.entries(map).forEach(([id,key])=>{const field=document.getElementById(id);if(field){const raw=d[key]??"";field.value=field.type==="date"&&raw?String(raw).slice(0,10):raw;editingCompanySnapshot[id]=field.value;}});
                                    editingCompanyId=d.company_id;
                                    const save=document.getElementById("saveCompanyBtn");if(save)save.textContent="SAVE CHANGES";
                                    if(companyCreationPanel){show(welcome,false);show(listSection,false);document.body.classList.add("erp-fullscreen-lock");companyCreationPanel.hidden=false;companyCreationPanel.classList.add("company-form-fullscreen");const firstSec=companyCreationPanel.querySelector(".company-section[data-progress-section='1']");if(firstSec)setCompanySectionOpen(firstSec,true);refreshCompanyProgress();companyCreationPanel.scrollTo?.(0,0);}const mode=document.getElementById("companyFormModeTitle");if(mode)mode.textContent="EDIT COMPANY";if(companyCreationPanel)companyCreationPanel.dataset.screenCode="MST-COMPANY-EDIT-002";const saveAction=document.getElementById("saveCompanyBtn");if(saveAction){saveAction.dataset.actionCode="MST-COMPANY-EDIT-002";saveAction.dataset.securityAction="EDIT";saveAction.hidden=!window.erpSecurity?.can("MST_COMPANY","EDIT");}
                                    if(startButton){startButton.textContent="HIDE COMPANY FORM";startButton.setAttribute("aria-expanded","true");}
                                    if(companySaveStatus){companySaveStatus.textContent="EDITING COMPANY "+companyCode(d);companySaveStatus.className="is-loading";}
                                }catch(error){if(companyListStatus)companyListStatus.textContent=error.message;}
                            });
                            actionTd.appendChild(editBtn);
                        }

                        const selectBtn = document.createElement("button");
                        selectBtn.type = "button";
                        selectBtn.textContent = "SELECT";
                        selectBtn.className = "company-row-action company-select-action";
                        selectBtn.dataset.actionCode="MST-COMPANY-SELECT-004";

                        selectBtn.addEventListener("click", async () => {
                            selectBtn.disabled=true;
                            const stamp=generation;
                            try {
                                const data=await api("/api/auth/select-company",{companyId:company.company_id});
                                if(stamp===generation) openCompanyWorkspace(data.company);
                            } catch(e) { if(stamp===generation && companyListStatus) companyListStatus.textContent=e.message; }
                            finally { selectBtn.disabled=false; }
                        });

        if(viewBtn) actionTd.prepend(viewBtn);
        actionTd.append(selectBtn);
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
            const res = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/lookup/" + val);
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
            const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/pincode/" + pin);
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
            cityInput.dispatchEvent(new Event("input", { bubbles: true }));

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
        const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/business-types");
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
        detail.dataset.actionCode = "MOD-" + code + "-OPEN-002";
        detail.dataset.screenCode = screen;
    }));
    const backToCompanySelection = document.getElementById("backToCompanySelection");
    if (backToCompanySelection) backToCompanySelection.addEventListener("click", () => {
        const change = document.getElementById("changeCompanyBtn");
        if (change) change.click();
    });
    const openBranchBeforeFY=document.getElementById("openBranchMasterBeforeFY");
    if(openBranchBeforeFY) openBranchBeforeFY.addEventListener("click",()=>{
        if(!window.erpSecurity?.can("MST_BRANCH","OPEN")){alert("BRANCH MASTER VIEW PERMISSION NOT ASSIGNED.");return;}
        window.__erpBranchFromFY=true;
        const period=document.getElementById("financialPeriodScreen");
        const workspace=document.getElementById("erpModuleWorkspace");
        const explorer=document.getElementById("erpModuleExplorer");
        const detail=document.getElementById("erpModuleScreen");
        if(period)period.hidden=true;
        if(workspace)workspace.hidden=false;
        if(explorer)explorer.hidden=false;
        if(detail)detail.hidden=true;
        const masterCard=document.querySelector('.erp-module-card[data-module-code="MST"]');
        if(masterCard)masterCard.click();
        setTimeout(()=>window.erpForms?.openBranchMaster?.(),0);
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
        const r=await (window.erpPreviewDemo?.fetch || window.fetch)("/api/financial-years/"+companyId,{cache:"no-store",signal}); const data=await r.json();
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
            const explorer=document.getElementById("erpModuleExplorer");
            const detail=document.getElementById("erpModuleScreen");
            if(explorer)explorer.hidden=false;
            if(detail)detail.hidden=true;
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

        const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/business-types");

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
// GLOBAL SAP-STYLE T-CODE ROUTER & CTRL+K PALETTE
// ======================================
(function initGlobalTcodeSystem() {
  const TCODE_DIRECTORY = [
    { code: "CMP-01", title: "Company Master", module: "MST", desc: "Create, edit & select company" },
    { code: "BRN-01", title: "Branch Master", module: "MST", desc: "Manage branches & user access" },
    { code: "CST-01", title: "Customer Master", module: "MST", desc: "6-tab customer KYC, credit & agreement" },
    { code: "ENQ-01", title: "Enquiry Entry Form", module: "OPS", desc: "Logistics enquiry register & 6-group entry" }
  ];

  function normalizeTcode(raw) {
    let s = String(raw || "").trim().toUpperCase();
    s = s.replace(/^\/[NO]\s*/i, "").trim();
    const compact = s.replace(/[^A-Z0-9]/g, "");
    if (compact === "CMP01" || compact === "CMP") return "CMP-01";
    if (compact === "BRN01" || compact === "BRN") return "BRN-01";
    if (compact === "CST01" || compact === "CST") return "CST-01";
    if (compact === "ENQ01" || compact === "ENQ") return "ENQ-01";
    return s;
  }

  let statusTimer = null;
  function setTcodeStatus(msg, type = "") {
    const el = document.getElementById("globalTcodeStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "tcode-status" + (type ? " is-" + type : "");
    clearTimeout(statusTimer);
    if (msg) {
      statusTimer = setTimeout(() => {
        el.textContent = "";
        el.className = "tcode-status";
      }, 4200);
    }
  }

  function ensurePalette() {
    let palette = document.getElementById("erpTcodePalette");
    if (palette) return palette;
    palette = document.createElement("div");
    palette.id = "erpTcodePalette";
    palette.className = "erp-tcode-palette";
    palette.hidden = true;
    palette.innerHTML = `
      <div class="erp-tcode-palette-card" role="dialog" aria-modal="true" aria-label="T-Code Command Bar">
        <div class="erp-tcode-palette-head">
          <span>SAP-STYLE T-CODE QUICK NAVIGATION</span>
          <span><kbd>ESC</kbd> CLOSE</span>
        </div>
        <form class="erp-tcode-palette-form" id="erpTcodePaletteForm" autocomplete="off">
          <input id="erpTcodePaletteInput" type="text" placeholder="Type /n CST-01, ENQ-01, BRN-01, CMP-01..." maxlength="30">
          <button type="submit" class="erp-btn erp-btn-primary">OPEN</button>
        </form>
        <div class="erp-tcode-palette-list" id="erpTcodePaletteList"></div>
      </div>
    `;
    document.body.appendChild(palette);
    const list = palette.querySelector("#erpTcodePaletteList");
    TCODE_DIRECTORY.forEach(item => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "erp-tcode-palette-item";
      const left = document.createElement("strong");
      left.textContent = item.code;
      const mid = document.createElement("span");
      mid.textContent = item.title;
      const right = document.createElement("small");
      right.textContent = item.desc;
      right.style.color = "#64748b";
      btn.append(left, mid, right);
      btn.addEventListener("click", () => {
        palette.hidden = true;
        openTcode(item.code);
      });
      list.appendChild(btn);
    });
    palette.addEventListener("click", e => {
      if (e.target === palette) palette.hidden = true;
    });
    palette.querySelector("#erpTcodePaletteForm").addEventListener("submit", e => {
      e.preventDefault();
      const val = palette.querySelector("#erpTcodePaletteInput").value;
      palette.hidden = true;
      openTcode(val);
    });
    return palette;
  }

  function openPalette() {
    const palette = ensurePalette();
    palette.hidden = false;
    const inp = palette.querySelector("#erpTcodePaletteInput");
    if (inp) {
      inp.value = "";
      inp.focus();
    }
  }

  function prepareWorkspaceModuleScreen(moduleTitle, formId) {
    const gateway = document.getElementById("erpGateway");
    const login = document.getElementById("erpLoginPanel");
    const companyPanel = document.getElementById("companyAccessPanel");
    const creationPanel = document.getElementById("companyCreationPanel");
    const erp = document.getElementById("erpWorkspace");
    const period = document.getElementById("financialPeriodScreen");
    const ws = document.getElementById("erpModuleWorkspace");
    const explorer = document.getElementById("erpModuleExplorer");
    const detail = document.getElementById("erpModuleScreen");
    const title = document.getElementById("erpModuleTitle");
    const codeEl = document.getElementById("erpActiveScreenCode");
    const selPanel = document.getElementById("selectedCompanyPanel");

    if (creationPanel) {
      creationPanel.classList.remove("company-form-fullscreen");
      creationPanel.hidden = true;
    }
    if (gateway) gateway.hidden = true;
    if (login) login.hidden = true;
    if (companyPanel) companyPanel.hidden = true;
    if (erp) erp.hidden = false;
    if (selPanel) selPanel.hidden = true;
    if (period) period.hidden = true;
    if (ws) ws.hidden = false;
    if (explorer) explorer.hidden = true;
    if (detail) detail.hidden = false;
    if (title) title.textContent = moduleTitle;
    if (codeEl) codeEl.textContent = "FORM ID: " + formId;
  }

  function openTcode(rawCode) {
    const code = normalizeTcode(rawCode);
    const input = document.getElementById("globalTcodeInput");
    if (!code) return;

    const valid = TCODE_DIRECTORY.find(t => t.code === code);
    if (!valid) {
      setTcodeStatus("UNKNOWN T-CODE: " + code + " (USE CMP-01, BRN-01, CST-01, ENQ-01)", "error");
      return;
    }

    const activeCid = document.documentElement.dataset.activeCompanyId || "";
    const companyPanel = document.getElementById("companyAccessPanel");
    const erpWorkspace = document.getElementById("erpWorkspace");
    const gateway = document.getElementById("erpGateway");
    const isLoggedIn = (companyPanel && !companyPanel.hidden) || (erpWorkspace && !erpWorkspace.hidden) || Boolean(activeCid);

    if (code === "CMP-01") {
      if (!isLoggedIn) {
        setTcodeStatus("LOGIN FIRST TO OPEN CMP-01", "error");
        if (gateway && !gateway.hidden) document.getElementById("gatewaySelectBtn")?.click();
        return;
      }
      document.body.classList.remove("erp-fullscreen-lock");
      const host = document.getElementById("companyModuleContainer");
      if (host) {
        host.classList.remove("ef-fullscreen-host");
        host.replaceChildren();
      }
      const creationPanel = document.getElementById("companyCreationPanel");
      if (creationPanel) {
        creationPanel.classList.remove("company-form-fullscreen");
        creationPanel.hidden = true;
      }
      if (erpWorkspace) erpWorkspace.hidden = true;
      if (gateway) gateway.hidden = true;
      if (companyPanel) {
        companyPanel.hidden = false;
        const w = companyPanel.querySelector(".welcome-section");
        const l = companyPanel.querySelector(".company-list-section");
        if (w) w.hidden = !document.getElementById("startButton") || document.getElementById("startButton").hidden;
        if (l) l.hidden = false;
      }
      document.getElementById("viewCompaniesBtn")?.click();
      setTcodeStatus("OPENED CMP-01 · COMPANY MASTER", "success");
      if (input) input.value = "CMP-01";
      return;
    }

    if (!activeCid) {
      setTcodeStatus("SELECT A COMPANY FIRST TO OPEN " + code, "error");
      if (gateway && !gateway.hidden) document.getElementById("gatewaySelectBtn")?.click();
      return;
    }

    if (code === "BRN-01") {
      if (!window.erpForms?.openBranchMaster) {
        setTcodeStatus("BRANCH MASTER IS LOADING...", "error");
        return;
      }
      window.__erpBranchBeforeFY = false;
      prepareWorkspaceModuleScreen("MASTER", "BRN-01");
      window.erpForms.openBranchMaster();
      setTcodeStatus("OPENED BRN-01 · BRANCH MASTER", "success");
      if (input) input.value = "BRN-01";
      return;
    }

    if (code === "CST-01") {
      if (!window.erpForms?.openCustomerMaster) {
        setTcodeStatus("CUSTOMER MASTER IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("MASTER", "CST-01");
      window.erpForms.openCustomerMaster();
      setTcodeStatus("OPENED CST-01 · CUSTOMER MASTER", "success");
      if (input) input.value = "CST-01";
      return;
    }

    if (code === "ENQ-01") {
      if (!window.erpForms?.openEnquiryForm) {
        setTcodeStatus("ENQUIRY FORM IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("OPERATION", "ENQ-01");
      window.erpForms.openEnquiryForm();
      setTcodeStatus("OPENED ENQ-01 · ENQUIRY ENTRY", "success");
      if (input) input.value = "ENQ-01";
    }
  }

  window.erpTcodeRouter = { open: openTcode, normalize: normalizeTcode, openPalette, directory: TCODE_DIRECTORY };

  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("globalTcodeBar");
    const input = document.getElementById("globalTcodeInput");
    if (form && input) {
      form.addEventListener("submit", e => {
        e.preventDefault();
        openTcode(input.value);
      });
      form.querySelectorAll(".tcode-chip[data-tcode]").forEach(btn => {
        btn.addEventListener("click", () => openTcode(btn.dataset.tcode));
      });
    }
  });

  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k") {
      e.preventDefault();
      const host = document.getElementById("companyModuleContainer");
      const compPanel = document.getElementById("companyCreationPanel");
      const inFullscreenOverlay = (host && host.classList.contains("ef-fullscreen-host")) || (compPanel && compPanel.classList.contains("company-form-fullscreen"));
      const headerInput = document.getElementById("globalTcodeInput");
      if (inFullscreenOverlay || !headerInput || headerInput.offsetParent === null) {
        openPalette();
      } else {
        headerInput.focus();
        headerInput.select();
      }
    } else if (e.key === "Escape") {
      const palette = document.getElementById("erpTcodePalette");
      if (palette && !palette.hidden) palette.hidden = true;
    }
  });
})();

