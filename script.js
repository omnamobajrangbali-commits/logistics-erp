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
    const loginPanelHomeParent = loginPanel?.parentElement || null;
    const loginPanelHomeNextSibling = loginPanel?.nextSibling || null;
    function restoreLoginPanelToHome() {
        if (!loginPanel || !loginPanelHomeParent) return;
        if (loginPanel.parentElement !== loginPanelHomeParent) {
            loginPanelHomeParent.insertBefore(
                loginPanel,
                loginPanelHomeNextSibling?.parentNode === loginPanelHomeParent ? loginPanelHomeNextSibling : null
            );
        }
    }
    const toolbar = document.getElementById("companyGatewayToolbar");
    const welcome = companyAccessPanel.querySelector(".welcome-section");
    const listSection = companyAccessPanel.querySelector(".company-list-section");
    const loginForm = document.getElementById("erpLoginForm");
    const loginMessage = document.getElementById("erpLoginMessage");
    let loginMode = "admin", generation = 0, isSystemAdmin = false, editingCompanyId = null, editingCompanySnapshot = null;
    let refreshCompanyProgress = () => {};
    let setCompanySectionOpen = () => {};
    const show = (el, visible) => { if(el) el.hidden = !visible; };
    async function erpFetch(url, opts = {}) {
        const method = String(opts.method || "GET").toUpperCase();
        const isGet = method === "GET" || method === "HEAD";
        const maxAttempts = isGet ? 2 : 1;
        const timeoutMs = isGet ? 60000 : 45000;
        const fetchFn = window.erpPreviewDemo?.fetch || window.fetch;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const controller = typeof AbortController === "function" ? new AbortController() : null;
            const abortFromCaller = () => controller?.abort(opts.signal?.reason);
            if (opts.signal?.aborted) abortFromCaller();
            else opts.signal?.addEventListener("abort", abortFromCaller, { once: true });
            const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
            let response;
            try {
                response = await fetchFn(url, { ...opts, signal: controller?.signal || opts.signal });
            } catch (err) {
                if (attempt < maxAttempts) {
                    await new Promise(resolve => setTimeout(resolve, 800));
                    continue;
                }
                if (err?.name === "AbortError") throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
                throw err;
            } finally {
                if (timer) clearTimeout(timer);
                opts.signal?.removeEventListener("abort", abortFromCaller);
            }
            if (isGet && [502, 503, 504].includes(response.status) && attempt < maxAttempts) {
                await new Promise(resolve => setTimeout(resolve, 800));
                continue;
            }
            return response;
        }
        throw new Error("Request failed. Please retry.");
    }
    async function api(url, body) {
        const r = await erpFetch(url, body === undefined ? {cache:"no-store",credentials:"include"} : {method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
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
        if(saveButton) window.erpSetBtn?.(saveButton, "save", "SAVE", "Save Company Master");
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
        window.erpWindowManager?.clearAll?.();
        window.erpCloseGroupExcelModal?.();
        const moduleHost = document.getElementById("companyModuleContainer");
        if (moduleHost) { moduleHost.classList.remove("ef-fullscreen-host"); moduleHost.replaceChildren(); }
        if (companyCreationPanel) { companyCreationPanel.classList.remove("company-form-fullscreen"); companyCreationPanel.hidden = true; }
        document.body.classList.remove("admin-security-login");
        restoreLoginPanelToHome();
        loginPanel?.classList.remove("admin-security-mode");
        loginPanel?.classList.remove("raja-security-panel--active");
        show(gateway,true); show(loginPanel,false); show(companyAccessPanel,false); show(erpWorkspace,false);
        loginForm.reset(); loginMessage.textContent="";
        document.getElementById("companyListContainer").replaceChildren();
        document.getElementById("companyListStatus").textContent="";
        delete document.documentElement.dataset.activeCompanyId;
        const branchControl=document.getElementById("activeBranchControl");
        if(branchControl) branchControl.hidden=true;
        delete document.documentElement.dataset.activeCompanyName;
        window.erpCurrentUser = null;
        window.erpLoginAt = null;
        delete document.documentElement.dataset.activeUserId;
        delete document.documentElement.dataset.activeUsername;
        const userPill = document.getElementById("headerUserPill");
        if (userPill) userPill.hidden = true;
        try {
            localStorage.removeItem("activeCompany");
            localStorage.removeItem("raja_erp_current_user");
            localStorage.removeItem("raja_erp_fy_context");
            localStorage.removeItem("raja_erp_login_at");
        } catch {}
    }
    async function logoutHome() {
        // Clear session caches immediately to prevent cross-user leakage
        companiesCache = null;
        if (typeof fyCache !== "undefined" && fyCache.clear) fyCache.clear();
        window.__erpCompanySelectPromise = null;
        window.__erpCompanySelectCid = null;
        window.erpSecurity?.invalidate?.();
        window.erpBranch?.invalidate?.();
        // Clear the ERP workspace immediately, then retry server-side session revocation
        // in case Render or the database is briefly unavailable during logout.
        home();
        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                await api("/api/auth/logout", {});
                return;
            } catch (e) {
                lastError = e;
                if (attempt < 2) {
                    await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
                }
            }
        }
        console.error("Logout request failed after 3 attempts", lastError);
    }
    let companiesCache = null;
    const COMPANIES_CACHE_TTL = 60000;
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
    const previewStatusReady = checkPreviewDemoStatus();

    const headerUserPill = document.getElementById("headerUserPill");
    const headerUserPillText = document.getElementById("headerUserPillText");
    function updateHeaderUserPill(user, loginAt) {
        if (!headerUserPill || !headerUserPillText) return;
        if (!user) {
            headerUserPill.hidden = true;
            return;
        }
        const uname = String(user.username || user.full_name || "user");
        let tLabel = "";
        if (loginAt) {
            const d = new Date(loginAt);
            if (!Number.isNaN(d.getTime())) {
                tLabel = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
            }
        }
        headerUserPillText.textContent = tLabel ? `User: ${uname} · Login ${tLabel}` : `User: ${uname}`;
        headerUserPill.hidden = false;
    }
    let lastVisitKey = "";
    let lastVisitAt = 0;
    window.erpTrackFormVisit = function (formCode, formName) {
        try {
            if (!window.erpCurrentUser) return;
            const code = String(formCode || "").trim().toUpperCase().slice(0, 32);
            if (!code || code === "AUD-01") return;
            const now = Date.now();
            if (code === lastVisitKey && now - lastVisitAt < 3000) return;
            lastVisitKey = code;
            lastVisitAt = now;
            const headers = { "Content-Type": "application/json" };
            const activeCid = document.documentElement.dataset.activeCompanyId || "";
            if (/^\d+$/.test(activeCid) && Number(activeCid) > 0) headers["x-company-id"] = activeCid;
            const activeBid = document.documentElement.dataset.activeBranchId || document.getElementById("activeBranchSelect")?.value || "";
            if (/^\d+$/.test(String(activeBid)) && Number(activeBid) > 0) headers["x-branch-id"] = String(activeBid);
            const activeFy = document.documentElement.dataset.financialYear || "";
            if (activeFy) headers["x-financial-year"] = activeFy;
            const fetchFn = window.erpPreviewDemo?.fetch || window.fetch;
            fetchFn("/api/activity/visit", {
                method: "POST",
                credentials: "include",
                cache: "no-store",
                headers,
                body: JSON.stringify({ formCode: code, formName: String(formName || code).slice(0, 120) })
            }).catch(() => {});
        } catch {}
    };

    function applyCurrentUserSession(sess) {
        if (!sess || (!sess.userId && !sess.username)) return null;
        const userObj = {
            user_id: String(sess.userId || ""),
            username: String(sess.username || ""),
            full_name: String(sess.fullName || sess.username || ""),
            is_super_admin: Boolean(sess.isSuperAdmin)
        };
        const loginAt = sess.loginAt || window.erpLoginAt || new Date().toISOString();
        window.erpCurrentUser = userObj;
        window.erpLoginAt = loginAt;
        document.documentElement.dataset.activeUserId = userObj.user_id;
        document.documentElement.dataset.activeUsername = userObj.username || userObj.full_name;
        try {
            localStorage.setItem("raja_erp_current_user", JSON.stringify(userObj));
            localStorage.setItem("raja_erp_login_at", loginAt);
        } catch {}
        updateHeaderUserPill(userObj, loginAt);
        return userObj;
    }

    async function ensureCurrentUserFromSession() {
        if (window.erpCurrentUser) return window.erpCurrentUser;
        try {
            const raw = localStorage.getItem("raja_erp_current_user");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && (parsed.user_id || parsed.username)) {
                    window.erpCurrentUser = parsed;
                    document.documentElement.dataset.activeUserId = String(parsed.user_id || "");
                    document.documentElement.dataset.activeUsername = String(parsed.username || parsed.full_name || "");
                    updateHeaderUserPill(parsed, localStorage.getItem("raja_erp_login_at") || "");
                }
            }
        } catch {}
        try {
            const d = await api("/api/admin/activity/summary");
            if (d?.currentUserSession) {
                return applyCurrentUserSession(d.currentUserSession);
            }
        } catch {}
        return window.erpCurrentUser || null;
    }

    async function openAudTrackerModal(preferredScope = "auto", initialTab = "logins") {
        let user = window.erpCurrentUser || null;
        if (!user) {
            user = await ensureCurrentUserFromSession();
        }
        if (!user) {
            const msg = "Please sign in to open Login & Activity Tracker (AUD-01).";
            if (typeof window.alert === "function") window.alert(msg);
            const gwBtn = document.getElementById("gatewayAdminBtn");
            if (gwBtn && gateway && !gateway.hidden) gwBtn.click();
            return false;
        }
        const scope = preferredScope === "me"
            ? "me"
            : (user.is_super_admin ? "admin" : "me");
        if (window.ErpActivityAudit?.openModal) {
            window.ErpActivityAudit.openModal({ scope, initialTab });
            return true;
        }
        if (user.is_super_admin) {
            window.location.assign("/admin.html?view=audit");
            return true;
        }
        if (typeof window.alert === "function") {
            window.alert("Activity Tracker script did not finish loading. Please press Ctrl+Shift+R to refresh.");
        }
        return false;
    }
    window.erpOpenAudTracker = openAudTrackerModal;

    if (headerUserPill) {
        headerUserPill.addEventListener("click", () => {
            openAudTrackerModal("me", "logins");
        });
    }
    if (!window.__erpWinAudDelegatedBound) {
        window.__erpWinAudDelegatedBound = true;
        document.addEventListener("click", (ev) => {
            const t = ev.target;
            if (!t || typeof t.closest !== "function") return;
            const audBtn = t.closest("#erpWinAudBtn");
            if (!audBtn) return;
            ev.preventDefault();
            openAudTrackerModal("auto", "logins");
        });
    }
    ensureCurrentUserFromSession();

    async function loadAdminLoginSummary() {
        const activeEl = document.getElementById("adminLoginActiveCount");
        const activeSub = document.getElementById("adminLoginActiveSub");
        const failedEl = document.getElementById("adminLoginFailedCount");
        const failedSub = document.getElementById("adminLoginFailedSub");
        const syncEl = document.getElementById("adminLoginLastSync");
        const syncSub = document.getElementById("adminLoginLastSyncSub");
        if (!activeEl && !syncEl && !failedEl) return;
        try {
            const d = await api("/api/admin/activity/summary");
            if (activeEl) activeEl.textContent = String(d.activeAdmins ?? 0);
            if (activeSub) activeSub.textContent = "LIVE ACTIVE SESSIONS";
            if (failedEl && Number.isFinite(Number(d.failedAttemptsToday))) {
                failedEl.textContent = String(d.failedAttemptsToday);
            }
            if (failedSub) failedSub.textContent = "FAILED ATTEMPTS TODAY";
            if (syncEl && d.lastSyncAt) {
                const dt = new Date(d.lastSyncAt);
                syncEl.textContent = Number.isNaN(dt.getTime())
                    ? "LIVE"
                    : dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
            }
            if (syncSub) syncSub.textContent = "SYNCED WITH AUDIT LOG";
            if (d.currentUserSession) {
                applyCurrentUserSession(d.currentUserSession);
            }
        } catch {
            if (activeSub) activeSub.textContent = "LIVE COUNT UNAVAILABLE";
            if (syncSub) syncSub.textContent = "NOT CONNECTED";
        }
    }

    async function completeLogin(loginResult, stamp) {
        if(stamp!==generation) return;
        if (loginResult?.user) {
            const loginAt = loginResult.loginAt || new Date().toISOString();
            window.erpCurrentUser = loginResult.user;
            window.erpLoginAt = loginAt;
            document.documentElement.dataset.activeUserId = String(loginResult.user.user_id || "");
            document.documentElement.dataset.activeUsername = String(loginResult.user.username || loginResult.user.full_name || "");
            updateHeaderUserPill(loginResult.user, loginAt);
            try {
                localStorage.setItem("raja_erp_current_user", JSON.stringify(loginResult.user));
                localStorage.setItem("raja_erp_login_at", loginAt);
            } catch {}
        }
        if (gatewayIntent === "administration") {
            if(!loginResult.user?.is_super_admin) throw new Error("ADMINISTRATION ACCESS DENIED");
            show(loginPanel,false);
            loginPanel.classList.remove("raja-security-panel--active");
            loginPanel.classList.remove("admin-security-mode");
            document.body.classList.remove("admin-security-login");
            restoreLoginPanelToHome();
            window.location.assign("/admin.html");
            return;
        }
        if(gatewayIntent==="create"&&!loginResult.user?.is_super_admin) throw new Error("ONLY SYSTEM ADMINISTRATOR CAN CREATE A COMPANY");
        loginForm.reset(); show(loginPanel,false); show(companyAccessPanel,true); show(toolbar,true);
        const canCreateCompany=!!loginResult.user?.is_super_admin;
        isSystemAdmin=canCreateCompany;
        show(welcome,canCreateCompany && gatewayIntent!=="select"); show(document.getElementById("startButton"),canCreateCompany && gatewayIntent!=="select");
        show(companyCreationPanel,false); show(listSection,true);
        const businessTypesPromise = loadBusinessTypes();
        if (gatewayIntent === "create") {
            businessTypesPromise.catch(() => {});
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
        if (intent === "administration") {
            if (loginPanel && loginPanel.parentElement !== document.body) document.body.appendChild(loginPanel);
        } else {
            restoreLoginPanelToHome();
        }
        loginMode=mode; show(gateway,false); show(companyAccessPanel,false); show(erpWorkspace,false); show(loginPanel,true);
        loginPanel.classList.toggle("admin-security-mode", intent === "administration");
        loginPanel.classList.toggle("raja-security-panel--active", intent === "administration");
        document.body.classList.toggle("admin-security-login", intent === "administration");
        loginForm.reset(); loginMessage.textContent="";
        const failedCount=document.getElementById("adminLoginFailedCount");
        if(failedCount) failedCount.textContent="0";
        document.getElementById("loginTitle").textContent="ADMIN LOGIN & SECURITY GATE";
        document.getElementById("loginDescription").textContent=intent==="select"?"USE YOUR ASSIGNED COMPANY AND BRANCH ACCESS":"ADMINISTRATOR ACCESS ONLY";
        document.getElementById("loginCompanyName").textContent="";
        if (previewDemoBtn) previewDemoBtn.hidden = !previewDemoAvailable;
        loadAdminLoginSummary();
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
        let loginSubmitting = false;
        let adminLoginFailedAttempts = 0;
        let pending2faChallengeToken = "";
        let pending2faEnrollment = false;
        let using2faBackupCode = false;
        const step1Box = document.getElementById("erpLoginStep1");
        const step2Box = document.getElementById("erpLoginStep2");
        const userField = document.getElementById("erpLoginUsername");
        const passField = document.getElementById("erpLoginPassword");
        const totpField = document.getElementById("erp2faCode");
        const totpLabel = document.getElementById("erp2faLabel");
        const totpToggleBtn = document.getElementById("erp2faToggleBackup");
        const totpBackBtn = document.getElementById("erp2faBackBtn");
        const totpVerifyBtn = document.getElementById("erp2faVerifyBtn");
        const enrollmentBox = document.getElementById("erp2faEnrollment");
        const enrollmentQr = document.getElementById("erp2faQr");
        const enrollmentSecret = document.getElementById("erp2faManualSecret");
        const subtitleEl = document.getElementById("erpLoginSubtitle");

        function set2faMode(isBackup) {
            using2faBackupCode = Boolean(isBackup);
            if (!totpField) return;
            totpField.value = "";
            if (using2faBackupCode) {
                totpField.classList.add("is-backup");
                totpField.maxLength = 16;
                totpField.inputMode = "text";
                totpField.placeholder = "XXXXX-XXXXX";
                if (totpLabel) totpLabel.textContent = "ONE-TIME BACKUP RECOVERY CODE";
                if (totpToggleBtn) totpToggleBtn.textContent = "Use Authenticator Code";
            } else {
                totpField.classList.remove("is-backup");
                totpField.maxLength = 6;
                totpField.inputMode = "numeric";
                totpField.placeholder = "000000";
                if (totpLabel) totpLabel.textContent = "6-DIGIT AUTHENTICATOR CODE";
                if (totpToggleBtn) totpToggleBtn.textContent = "Use Backup Code";
            }
            if (step2Box && !step2Box.hidden) totpField.focus();
        }
        function showStep1(clearToken = true) {
            if (clearToken) { pending2faChallengeToken = ""; pending2faEnrollment = false; }
            if (enrollmentBox) enrollmentBox.hidden = true;
            if (totpToggleBtn) totpToggleBtn.hidden = false;
            if (enrollmentQr) enrollmentQr.removeAttribute("src");
            if (enrollmentSecret) enrollmentSecret.textContent = "";
            if (step1Box) step1Box.hidden = false;
            if (step2Box) step2Box.hidden = true;
            if (userField) userField.disabled = false;
            if (passField) passField.disabled = false;
            if (totpField) { totpField.disabled = true; totpField.value = ""; }
            if (subtitleEl) subtitleEl.textContent = "Enter your authorized administrator credentials to open the security console.";
            set2faMode(false);
        }
        function showStep2(challengeToken, enrollment = false) {
            pending2faChallengeToken = String(challengeToken || "");
            pending2faEnrollment = Boolean(enrollment);
            if (enrollmentBox) enrollmentBox.hidden = !pending2faEnrollment;
            if (totpToggleBtn) totpToggleBtn.hidden = pending2faEnrollment;
            if (step1Box) step1Box.hidden = true;
            if (step2Box) step2Box.hidden = false;
            if (userField) userField.disabled = true;
            if (passField) passField.disabled = true;
            if (totpField) totpField.disabled = false;
            if (subtitleEl) subtitleEl.textContent = pending2faEnrollment ? "Scan the QR code with your authenticator app, then enter the generated 6-digit code to activate mandatory 2FA." : "Enter the 6-digit code from your authenticator app or KeePassXC.";
            loginMessage.className = "";
            loginMessage.textContent = "";
            set2faMode(false);
        }
        if (totpToggleBtn) {
            totpToggleBtn.addEventListener("click", () => {
                loginMessage.className = "";
                loginMessage.textContent = "";
                set2faMode(!using2faBackupCode);
            });
        }
        if (totpBackBtn) {
            totpBackBtn.addEventListener("click", () => {
                showStep1(true);
                loginMessage.className = "";
                loginMessage.textContent = "";
                if (passField) passField.focus();
            });
        }
        if (totpField) {
            totpField.addEventListener("input", () => {
                if (!using2faBackupCode) {
                    totpField.value = totpField.value.replace(/\D+/g, "").slice(0, 6);
                }
            });
        }
        const origHome = home;
        document.getElementById("loginBackBtn").onclick = () => { showStep1(true); logoutHome(); };
        document.getElementById("gatewayCreateBtn").onclick = () => { showStep1(true); openLogin("admin", "create"); };
        document.getElementById("gatewaySelectBtn").onclick = () => { showStep1(true); openLogin("admin", "select"); };
        document.getElementById("gatewayAdminBtn").onclick = () => { showStep1(true); openLogin("admin", "administration"); };
        void origHome;

        loginForm.addEventListener("submit",async e=>{
            e.preventDefault();
            if(loginSubmitting) return;
            const btn=document.getElementById("erpLoginBtn");
            const mode=loginMode, stamp=generation;
            const inStep2 = Boolean(pending2faChallengeToken && step2Box && !step2Box.hidden);
            loginSubmitting = true;
            if (btn) btn.disabled=true;
            if (totpVerifyBtn) totpVerifyBtn.disabled=true;
            if (totpBackBtn) totpBackBtn.disabled=true;
            document.getElementById("loginBackBtn").disabled=true;
            if(previewDemoBtn)previewDemoBtn.disabled=true;
            loginMessage.className="is-loading";
            loginMessage.textContent=inStep2?"VERIFYING 2FA CODE...":"VERIFYING...";
            try {
                if (inStep2) {
                    const codeVal = String(totpField?.value || "").trim();
                    if (!codeVal) throw new Error(using2faBackupCode ? "ENTER A BACKUP RECOVERY CODE" : "ENTER THE 6-DIGIT AUTHENTICATOR CODE");
                    const verifyResult = pending2faEnrollment
                        ? await api("/api/admin/2fa/enable", { challengeToken: pending2faChallengeToken, code: codeVal })
                        : await api("/api/admin/2fa/verify", {
                            challengeToken: pending2faChallengeToken,
                            code: codeVal,
                            isBackupCode: using2faBackupCode
                        });
                    if (pending2faEnrollment && Array.isArray(verifyResult.backupCodes)) {
                        window.alert("RAJA ERP 2FA ENABLED. SAVE THESE ONE-TIME BACKUP CODES SAFELY. EACH CODE CAN BE USED ONCE:\n\n" + verifyResult.backupCodes.join("\n"));
                    }
                    showStep1(true);
                    await completeLogin(verifyResult, stamp);
                } else {
                    const loginResult=await api("/api/auth/login",{username:userField.value,password:passField.value,mode});
                    if (loginResult?.requires2FA === true && loginResult?.challengeToken) {
                        showStep2(loginResult.challengeToken, false);
                        return;
                    }
                    await completeLogin(loginResult, stamp);
                }
            } catch(err) {
                if(stamp===generation) {
                    loginMessage.className="is-error";
                    loginMessage.textContent=err.message;
                    if (inStep2 && /EXPIRED/i.test(err.message || "")) {
                        showStep1(true);
                    }
                    adminLoginFailedAttempts++;
                    const failedCount=document.getElementById("adminLoginFailedCount");
                    if(failedCount) failedCount.textContent=String(adminLoginFailedAttempts);
                    loadAdminLoginSummary();
                    if (inStep2 && totpField && !step2Box.hidden) {
                        totpField.focus(); totpField.select();
                    } else if(passField) {
                        passField.focus(); passField.select();
                    }
                }
            } finally {
                loginSubmitting = false;
                if (btn) btn.disabled=false;
                if (totpVerifyBtn) totpVerifyBtn.disabled=false;
                if (totpBackBtn) totpBackBtn.disabled=false;
                document.getElementById("loginBackBtn").disabled=false;
                if(previewDemoBtn)previewDemoBtn.disabled=false;
            }
        });
        showStep1(true);
        home();
    } else { console.error("GATEWAY HTML NOT FOUND"); show(companyAccessPanel,false); }

   function openCompanyWorkspace(company, opts = {}){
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
        try {
            localStorage.setItem("activeCompany", JSON.stringify({
                company_id: companyId,
                company_legal_name: company.company_legal_name || legalName,
                trade_display_name: company.trade_display_name || "",
                business_type: company.business_type || ""
            }));
        } catch {}
        const dashboardTab = document.querySelector('.erp-nav-tab[data-module-code="DB"]');
        if (dashboardTab) dashboardTab.click();

        const periodScreen = document.getElementById("financialPeriodScreen");
        const moduleWorkspace = document.getElementById("erpModuleWorkspace");
        const tcodeBar = document.getElementById("erpTransactionBar");
        const tcodeHost = document.getElementById("erpTcodeHost");
        if (tcodeHost) tcodeHost.hidden = true;
        if (tcodeBar) tcodeBar.hidden = true;
        const selectedCompanyPanel = document.getElementById("selectedCompanyPanel");
        const fyBadge = document.getElementById("fyCompanyLinkBadge");
        if (fyBadge) {
            const labelName = String(company.trade_display_name || company.company_legal_name || legalName || "COMPANY").toUpperCase();
            fyBadge.textContent = `${labelName} · FISCAL PERIOD CONTROL`;
        }
        const manageBranchesBtn = document.getElementById("openBranchMasterBeforeFY");
        if (manageBranchesBtn && window.erpSecurity?.can) {
            manageBranchesBtn.hidden = !window.erpSecurity.can("MST_BRANCH", "OPEN");
        }

        const selectSyncPromise = opts.syncSelect
            ? (() => {
                const p = api("/api/auth/select-company", { companyId: Number(companyId) })
                    .then(selData => {
                        if (selData?.permissions && window.erpSecurity?.hydrate) {
                            window.erpSecurity.hydrate(companyId, selData);
                        }
                        if (selData?.company) {
                            const updatedLegal = selData.company.company_legal_name || selData.company.trade_display_name || legalName;
                            const updatedType = selData.company.business_type || companyType;
                            if (activeName) activeName.textContent = updatedLegal;
                            if (activeType) activeType.textContent = "BUSINESS TYPE: " + updatedType;
                            document.documentElement.dataset.activeCompanyName = updatedLegal;
                        }
                        return selData;
                    });
                window.__erpCompanySelectCid = String(companyId);
                window.__erpCompanySelectPromise = p;
                p.finally(() => {
                    if (window.__erpCompanySelectCid === String(companyId) && window.__erpCompanySelectPromise === p) {
                        window.__erpCompanySelectPromise = null;
                    }
                });
                return p;
            })()
            : Promise.resolve({ company });

        const branchPromise = window.erpBranch?.refresh ? window.erpBranch.refresh() : Promise.resolve();
        const themePromise = applyIndustryTheme(company.business_type);

        const moduleScreen = document.getElementById("erpModuleScreen");
        const moduleExplorer = document.getElementById("erpModuleExplorer");
        const explorerFrame = document.getElementById("erpExplorerFrame");
        if (selectedCompanyPanel) selectedCompanyPanel.hidden = true;

        if (opts.fyContext && opts.fyContext.financialYear) {
            document.documentElement.dataset.financialYear = String(opts.fyContext.financialYear);
            if (opts.fyContext.from) document.documentElement.dataset.periodFrom = String(opts.fyContext.from);
            if (opts.fyContext.to) document.documentElement.dataset.periodTo = String(opts.fyContext.to);
        }
        const financialPeriodReady = initializeFinancialPeriod(companyId, { preserveDataset: Boolean(opts.quietFy) });
        // Run all secondary metadata calls in parallel without blocking the screen transition.
        Promise.allSettled([selectSyncPromise, branchPromise, themePromise, financialPeriodReady]).then(results => {
            const syncRes = results[0];
            if (opts.syncSelect && syncRes.status === "rejected" && document.documentElement.dataset.activeCompanyId === String(companyId)) {
                const pm = document.getElementById("periodMessage");
                if (pm) { pm.className = "is-error"; pm.textContent = syncRes.reason?.message || "COMPANY ACCESS SYNC FAILED"; }
            }
        });

        window.__erpBranchBeforeFY = false;
        window.__erpBranchFromFY = false;
        const pendingTcode = window.__erpPendingTcode;
        if (pendingTcode) {
            window.__erpPendingTcode = "";
            if (periodScreen) periodScreen.hidden = true;
            if (moduleWorkspace) moduleWorkspace.hidden = false;
            if (moduleScreen) moduleScreen.hidden = false;
            if (moduleExplorer) moduleExplorer.hidden = true;
            if (explorerFrame) explorerFrame.hidden = true;
            Promise.resolve(financialPeriodReady).then(() => {
                setTimeout(() => {
                    const router = window.erpTcodeRouter;
                    if (router?.open) router.open(pendingTcode, { forceSameTab: true });
                    else console.error("[ERP] T-Code router is unavailable after financial period initialization:", pendingTcode);
                }, 0);
            }).catch(error => {
                console.error("[ERP] Financial period initialization failed before opening T-Code:", error);
                const status = document.getElementById("globalTcodeStatus");
                if (status) { status.textContent = "FINANCIAL PERIOD COULD NOT INITIALIZE — " + pendingTcode + " NOT OPENED"; status.className = "tcode-status is-error"; }
            });
        } else {
            window.erpWindowManager?.clearAll?.();
            if (moduleWorkspace) moduleWorkspace.hidden = true;
            if (moduleScreen) moduleScreen.hidden = true;
            if (moduleExplorer) moduleExplorer.hidden = true;
            if (explorerFrame) explorerFrame.hidden = true;
            if (periodScreen) periodScreen.hidden = false;
            document.documentElement.dataset.erpCurrentScreen = "financial-period";
        }
        if (!opts.quietFy && erpWorkspace) erpWorkspace.scrollIntoView({ behavior: "smooth", block: "start" });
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

        // Mount reusable Form Completion & Right-Side Section Navigation on CMP-01
        if (window.erpFormCompletionNav?.create && sections.length) {
            const cmpSummaryMount = document.createElement("div");
            cmpSummaryMount.id = "cmpFcnSummary";
            const cmpLayout = document.createElement("div");
            cmpLayout.className = "fcn-layout cmp-fcn-layout";
            const cmpMainScroll = document.createElement("div");
            cmpMainScroll.className = "fcn-main-scroll";
            cmpMainScroll.id = "cmpFcnScroll";
            const cmpNavMount = document.createElement("aside");
            cmpNavMount.className = "fcn-nav-panel";
            cmpNavMount.id = "cmpFcnNav";

            // Move sections (and save action bar if inside panel) into main scroll container
            const nodesToMove = Array.from(companyCreationPanel.children).filter(
                el => !el.classList.contains("company-form-toolbar") && el !== progress
            );
            nodesToMove.forEach(el => cmpMainScroll.appendChild(el));
            progress.hidden = true;
            cmpLayout.append(cmpMainScroll, cmpNavMount);
            const toolbarEl = companyCreationPanel.querySelector(".company-form-toolbar");
            if (toolbarEl) {
                toolbarEl.after(cmpSummaryMount, cmpLayout);
            } else {
                companyCreationPanel.prepend(cmpSummaryMount, cmpLayout);
            }

            const cmpSectionsCfg = sections.map((sec, idx) => {
                const secId = sec.id || `cmpSec${idx + 1}`;
                sec.id = secId;
                const titleText = (sec.querySelector(".company-toggle-title")?.textContent || `Section ${idx + 1}`).trim();
                const badgeNum = (sec.querySelector(".company-toggle-badge")?.textContent || String(idx + 1).padStart(2, "0")).trim();
                const fields = Array.from(sec.querySelectorAll("input, select, textarea"))
                    .filter(f => f.type !== "button" && f.type !== "submit" && f.type !== "reset" && f.id)
                    .map(f => {
                        const lbl = sec.querySelector(`label[for="${f.id}"]`)?.textContent?.replace(/\*/g, "").trim() || f.name || f.id;
                        return {
                            key: f.id,
                            label: lbl,
                            required: Boolean(f.required),
                            exclude: Boolean(f.readOnly || f.disabled),
                            selector: `#${f.id}`
                        };
                    });
                return { id: secId, num: badgeNum, label: titleText, fields };
            });

            const cmpCompletionNav = window.erpFormCompletionNav.create({
                formTitle: "Company Master",
                formEl: cmpMainScroll,
                scrollContainer: cmpMainScroll,
                summaryMount: cmpSummaryMount,
                navMount: cmpNavMount,
                sections: cmpSectionsCfg,
                onNavigate(sectionId) {
                    const target = document.getElementById(sectionId);
                    if (target && typeof setCompanySectionOpen === "function") {
                        setCompanySectionOpen(target, true);
                    }
                }
            });

            const origRefreshCmp = refreshCompanyProgress;
            refreshCompanyProgress = () => {
                origRefreshCmp();
                cmpCompletionNav.refresh();
            };
        }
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

                companiesCache = null;
                if (companySaveStatus) {
                    companySaveStatus.textContent = (result.message || (editingCompanyId ? "Company updated!" : "Company saved!")) + " COMPANY ID: " + result.company.company_id;
                    companySaveStatus.className = "is-success";
                }
                if(editingCompanyId){
                    editingCompanyId = null;
                    editingCompanySnapshot = null;
                    saveCompanyBtn.dataset.actionCode="MST-COMPANY-CREATE-001";saveCompanyBtn.dataset.securityAction="CREATE";saveCompanyBtn.hidden=!window.erpSecurity?.can("MST_COMPANY","CREATE");
                    window.erpSetBtn?.(saveCompanyBtn, "save", "SAVE", "Save Company Master");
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
        companyDetailsDialog.addEventListener("close",()=>{const viewBack=document.getElementById("closeCompanyDetailsBtn");if(viewBack)window.erpSetBtn?.(viewBack,"back","","Close preview & return to Company Register");if(window.__erpCompanyReturnToBranch){window.__erpCompanyReturnToBranch=false;const gateway=document.getElementById("erpGateway"),panel=document.getElementById("companyAccessPanel"),erp=document.getElementById("erpWorkspace");if(panel)panel.hidden=true;if(gateway)gateway.hidden=true;if(erp)erp.hidden=false;window.erpForms?.openBranchMaster();}});
    }

    const closeCompanyForm = () => {
        if(companyCreationPanel){companyCreationPanel.classList.remove("company-form-fullscreen");companyCreationPanel.hidden=true;}
        document.body.classList.remove("erp-fullscreen-lock");
        show(welcome, isSystemAdmin);
        show(listSection, true);
        editingCompanyId=null;
        editingCompanySnapshot=null;
        if(saveCompanyBtn){window.erpSetBtn?.(saveCompanyBtn,"save","SAVE","Save Company Master");saveCompanyBtn.dataset.actionCode="MST-COMPANY-CREATE-001";saveCompanyBtn.dataset.securityAction="CREATE";saveCompanyBtn.hidden=!window.erpSecurity?.can("MST_COMPANY","CREATE");}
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
            await window.runWithButtonRefresh(viewCompaniesBtn, async function () {
            try {
                viewCompaniesBtn.disabled = true;
                if (companyListStatus) companyListStatus.textContent = "LOADING COMPANY RECORDS...";

                let result;
                if (companiesCache && companiesCache.exp > Date.now()) {
                    result = companiesCache.payload;
                } else {
                    const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/companies");
                    result = await response.json();
                    if (!response.ok || !result.success) throw new Error(result.message || "Unable to load companies.");
                    companiesCache = { payload: result, exp: Date.now() + COMPANIES_CACHE_TTL };
                }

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
                search.id = "companyRegisterSearch";
                search.name = "company_register_search";
                search.autocomplete = "off";
                search.className = "company-register-search";
                search.placeholder = "Search by Company Name, Trade Name, Company Code, Company ID, PAN or GSTIN...";

                const wrapper = document.createElement("div");
                wrapper.className = "company-register-wrap";

                const table = document.createElement("table");
                table.className = "company-register-table";

                const thead = document.createElement("thead");
                const headerRow = document.createElement("tr");

                columns.forEach(([label]) => {
                    const th = document.createElement("th");
                    th.textContent = label;
                    headerRow.appendChild(th);
                });

                const actionHeader = document.createElement("th");
                actionHeader.textContent = "ACTION";
                actionHeader.className = "is-center";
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
                        tr.className = index % 2 === 0 ? "is-even" : "is-odd";

                        columns.forEach(([label, key]) => {
                            const td = document.createElement("td");
                            if (key === "__company_code") td.className = "is-code";
                            td.textContent = key === "__company_code" ? companyCode(company) : (company[key] == null || company[key] === "" ? "-" : String(company[key]).toUpperCase());
                            tr.appendChild(td);
                        });

                        const actionTd = document.createElement("td");
                        actionTd.className = "company-register-actions";

                        let viewBtn=null;
                        if(company.can_view){
                        viewBtn = document.createElement("button");
                        viewBtn.type = "button";
                        viewBtn.dataset.actionCode="MST-COMPANY-VIEW-003";
                        viewBtn.className = "company-row-action company-view-action is-icon";
                        window.erpSetBtn?.(viewBtn, "eye", "", "View complete company registration profile");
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
                            editBtn.type="button";editBtn.dataset.actionCode="MST-COMPANY-EDIT-002";editBtn.className="company-row-action company-edit-action is-icon";
                            window.erpSetBtn?.(editBtn, "edit", "", "Edit company identity, tax & address details");
                            editBtn.addEventListener("click",async()=>{
                                try{
                                    const detail=await api("/api/company/"+company.company_id),d=detail.company;
                                    const map={companyLegalName:"company_legal_name",companyDisplayName:"trade_display_name",companyConstitution:"business_constitution",companyBusinessType:"business_type",companyStartDate:"commencement_date",companyCIN:"cin_llpin",companyPAN:"pan",companyTAN:"tan",companyGSTIN:"gstin",companyGSTType:"gst_registration_type",companyGSTDate:"gst_registration_date",companyMSME:"msme_udyam_number",companyIEC:"iec_code",registeredAddress1:"registered_address_line1",registeredAddress2:"registered_address_line2",registeredPIN:"registered_pin",registeredCity:"registered_city",registeredState:"registered_state",registeredCountry:"registered_country",communicationAddress1:"communication_address_line1",communicationAddress2:"communication_address_line2",communicationPIN:"communication_pin",communicationCity:"communication_city",communicationState:"communication_state",communicationCountry:"communication_country",companyContact:"official_contact_number",companyEmail:"official_email",companyWebsite:"company_website"};
                                    editingCompanySnapshot = {};
                                    Object.entries(map).forEach(([id,key])=>{const field=document.getElementById(id);if(field){const raw=d[key]??"";field.value=field.type==="date"&&raw?String(raw).slice(0,10):raw;editingCompanySnapshot[id]=field.value;}});
                                    editingCompanyId=d.company_id;
                                    const save=document.getElementById("saveCompanyBtn");if(save)window.erpSetBtn?.(save,"save","UPDATE","Save edited company details");
                                    if(companyCreationPanel){show(welcome,false);show(listSection,false);document.body.classList.add("erp-fullscreen-lock");companyCreationPanel.hidden=false;companyCreationPanel.classList.add("company-form-fullscreen");const firstSec=companyCreationPanel.querySelector(".company-section[data-progress-section='1']");if(firstSec)setCompanySectionOpen(firstSec,true);refreshCompanyProgress();companyCreationPanel.scrollTo?.(0,0);}const mode=document.getElementById("companyFormModeTitle");if(mode)mode.textContent="EDIT COMPANY";if(companyCreationPanel)companyCreationPanel.dataset.screenCode="MST-COMPANY-EDIT-002";const saveAction=document.getElementById("saveCompanyBtn");if(saveAction){saveAction.dataset.actionCode="MST-COMPANY-EDIT-002";saveAction.dataset.securityAction="EDIT";saveAction.hidden=!window.erpSecurity?.can("MST_COMPANY","EDIT");}
                                    if(startButton){startButton.textContent="HIDE COMPANY FORM";startButton.setAttribute("aria-expanded","true");}
                                    if(companySaveStatus){companySaveStatus.textContent="EDITING COMPANY "+companyCode(d);companySaveStatus.className="is-loading";}
                                }catch(error){if(companyListStatus)companyListStatus.textContent=error.message;}
                            });
                            actionTd.appendChild(editBtn);
                        }

                        const selectBtn = document.createElement("button");
                        selectBtn.type = "button";
                        selectBtn.className = "company-row-action company-select-action is-icon";
                        selectBtn.dataset.actionCode="MST-COMPANY-SELECT-004";
                        window.erpSetBtn?.(selectBtn, "select", "", "Open this company workspace");

                        selectBtn.addEventListener("click", () => {
                            const stamp = generation;
                            if (stamp !== generation) return;
                            // Instant non-blocking transition; server session sync & secondary metadata run in parallel.
                            openCompanyWorkspace(company, { syncSelect: true });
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
                throw error;
            } finally {
                viewCompaniesBtn.disabled = false;
            }
            });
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

    // Auto-restore company & open requested ?tcode=... when launched in a new window/tab
    (async function autoBootTcodeFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const rawParamTcode = params.get("tcode");
        if (!rawParamTcode || !window.erpTcodeRouter) return;
        const targetTcode = window.erpTcodeRouter.normalize(rawParamTcode);
        window.__erpPendingTcode = targetTcode;

        try { await previewStatusReady; } catch {}

        if (targetTcode === "ADM-01") {
            try {
                await api("/api/admin/users");
                window.__erpPendingTcode = "";
                window.location.assign("/admin.html");
                return;
            } catch {
                openLogin("admin", "administration");
                if (loginMessage) {
                    loginMessage.className = "is-loading";
                    loginMessage.textContent = "SYSTEM ADMINISTRATOR SIGN-IN REQUIRED TO OPEN ADM-01";
                }
                return;
            }
        }

        if (targetTcode === "CMP-00") {
            try {
                await api("/api/admin/users");
                try {
                    const savedU = JSON.parse(localStorage.getItem("raja_erp_current_user") || "null");
                    if (savedU) window.erpCurrentUser = savedU;
                } catch {}
                isSystemAdmin = true;
                await loadBusinessTypes();
                window.__erpPendingTcode = "";
                window.erpTcodeRouter.open("CMP-00", { forceSameTab: true });
                return;
            } catch {
                openLogin("admin", "create");
                if (loginMessage) {
                    loginMessage.className = "is-loading";
                    loginMessage.textContent = "SYSTEM ADMINISTRATOR SIGN-IN REQUIRED TO CREATE A COMPANY";
                }
                return;
            }
        }

        if (targetTcode === "CMP-01") {
            try {
                const res = await api("/api/companies");
                if (res && res.success) {
                    if (!window.erpCurrentUser) {
                        try {
                            const savedU = JSON.parse(localStorage.getItem("raja_erp_current_user") || "null");
                            if (savedU) {
                                window.erpCurrentUser = savedU;
                                document.documentElement.dataset.activeUserId = String(savedU.user_id || "");
                                document.documentElement.dataset.activeUsername = String(savedU.username || savedU.full_name || "");
                            }
                        } catch {}
                    }
                    isSystemAdmin = Boolean(window.erpCurrentUser?.is_super_admin ?? true);
                    await loadBusinessTypes();
                    window.__erpPendingTcode = "";
                    window.erpTcodeRouter.open("CMP-01", { forceSameTab: true });
                    return;
                }
            } catch {}
        }

        let targetCid = params.get("cid") || "";
        if (!targetCid) {
            try {
                const savedCo = JSON.parse(localStorage.getItem("activeCompany") || "null");
                if (savedCo?.company_id) targetCid = String(savedCo.company_id);
            } catch {}
        }
        if (!targetCid && window.erpPreviewDemo?.isActive?.()) {
            try {
                const listRes = await api("/api/companies");
                if (listRes?.companies?.[0]?.company_id) targetCid = String(listRes.companies[0].company_id);
            } catch {}
        }

        if (targetCid) {
            try {
                if (!window.erpCurrentUser) {
                    try {
                        const savedU = JSON.parse(localStorage.getItem("raja_erp_current_user") || "null");
                        if (savedU) {
                            window.erpCurrentUser = savedU;
                            document.documentElement.dataset.activeUserId = String(savedU.user_id || "");
                            document.documentElement.dataset.activeUsername = String(savedU.username || savedU.full_name || "");
                        }
                    } catch {}
                }
                const selData = await api("/api/auth/select-company", { companyId: Number(targetCid) });
                if (selData?.company) {
                    const paramBid = params.get("bid");
                    if (paramBid) {
                        try { await api("/api/branch/select", { branchId: Number(paramBid) }); } catch {}
                    }
                    let fyCtx = null;
                    if (params.get("fy")) {
                        fyCtx = { financialYear: params.get("fy"), from: params.get("from") || "", to: params.get("to") || "" };
                    } else {
                        try {
                            const savedFy = JSON.parse(localStorage.getItem("raja_erp_fy_context") || "null");
                            if (savedFy && String(savedFy.companyId) === String(targetCid)) fyCtx = savedFy;
                        } catch {}
                    }
                    openCompanyWorkspace(selData.company, { quietFy: true, fyContext: fyCtx });
                    return;
                }
            } catch {}
        }

        // Not logged in yet — route cleanly to login so after sign-in/demo it opens targetTcode immediately
        if (gateway && !gateway.hidden) {
            openLogin("admin", "select");
            if (loginMessage) {
                loginMessage.className = "is-loading";
                loginMessage.textContent = "SIGN IN OR ENTER PREVIEW DEMO TO OPEN " + targetTcode;
            }
        }
    })();
});

window.erpGetCurrentUser = function () {
    let u = window.erpCurrentUser || null;
    if (!u) {
        try {
            const raw = localStorage.getItem("raja_erp_current_user");
            if (raw) u = JSON.parse(raw);
        } catch {}
    }
    const uid = String(u?.user_id || document.documentElement.dataset.activeUserId || "").trim();
    const uname = String(u?.username || document.documentElement.dataset.activeUsername || "").trim();
    const fname = String(u?.full_name || "").trim();
    const handle = (uname || fname || "ERP-USER").toUpperCase();
    const label = uid ? `${handle} (ID: ${uid})` : handle;
    return { userId: uid || "1", username: uname || "user", fullName: fname || handle, label };
};

window.erpLookupPincode = async function (rawPin) {
    const pin = String(rawPin || "").replace(/\D/g, "").slice(0, 6);
    if (!/^\d{6}$/.test(pin)) return { ok: false, reason: "INVALID" };

    const parsePostalPayload = (payload) => {
        const entry = Array.isArray(payload) ? payload[0] : payload;
        if (entry?.Status === "Success" && Array.isArray(entry.PostOffice) && entry.PostOffice.length > 0) {
            const po = entry.PostOffice[0];
            const block = po.Block && po.Block !== "NA" ? po.Block : "";
            const district = po.District || block || po.Name || "";
            const city = district || block || po.Name || "";
            const state = po.State || "";
            if (city || state) return { ok: true, city, district, state, country: "India", source: "POSTAL_API" };
        }
        return null;
    };

    try {
        const cid = document.documentElement?.dataset?.activeCompanyId || "";
        const headers = cid ? { "x-company-id": cid } : {};
        const geoRes = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/geo/pincode/" + pin + "?dbOnly=1", { cache: "no-store", headers });
        if (geoRes.ok) {
            const g = await geoRes.json();
            if (g && g.success !== false && (g.city_name || g.district_name || g.state_name)) {
                return {
                    ok: true,
                    city: g.city_name || g.district_name || "",
                    district: g.district_name || g.city_name || "",
                    state: g.state_name || "",
                    state_code: g.state_code || "",
                    gst_state_code: g.gst_state_code || "",
                    country: g.country_name || "India",
                    currency: g.currency_code || "INR",
                    source: "PIN-01_DB"
                };
            }
        }
    } catch {}

    try {
        const res = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/pincode/" + pin, { cache: "no-store" });
        if (res.ok) {
            const parsed = parsePostalPayload(await res.json());
            if (parsed) return parsed;
        }
    } catch {}

    const prefix3 = pin.slice(0, 3);
    const prefix2 = pin.slice(0, 2);
    const cityByPrefix3 = {
        "110": ["New Delhi", "New Delhi", "Delhi"],
        "121": ["Faridabad", "Faridabad", "Haryana"],
        "122": ["Gurugram", "Gurugram", "Haryana"],
        "141": ["Ludhiana", "Ludhiana", "Punjab"],
        "160": ["Chandigarh", "Chandigarh", "Chandigarh"],
        "201": ["Noida / Ghaziabad", "Gautam Buddha Nagar", "Uttar Pradesh"],
        "208": ["Kanpur", "Kanpur Nagar", "Uttar Pradesh"],
        "226": ["Lucknow", "Lucknow", "Uttar Pradesh"],
        "302": ["Jaipur", "Jaipur", "Rajasthan"],
        "380": ["Ahmedabad", "Ahmedabad", "Gujarat"],
        "395": ["Surat", "Surat", "Gujarat"],
        "400": ["Mumbai / Navi Mumbai", "Mumbai", "Maharashtra"],
        "411": ["Pune", "Pune", "Maharashtra"],
        "440": ["Nagpur", "Nagpur", "Maharashtra"],
        "452": ["Indore", "Indore", "Madhya Pradesh"],
        "462": ["Bhopal", "Bhopal", "Madhya Pradesh"],
        "492": ["Raipur", "Raipur", "Chhattisgarh"],
        "500": ["Hyderabad", "Hyderabad", "Telangana"],
        "530": ["Visakhapatnam", "Visakhapatnam", "Andhra Pradesh"],
        "560": ["Bengaluru", "Bengaluru Urban", "Karnataka"],
        "600": ["Chennai", "Chennai", "Tamil Nadu"],
        "641": ["Coimbatore", "Coimbatore", "Tamil Nadu"],
        "682": ["Kochi", "Ernakulam", "Kerala"],
        "700": ["Kolkata", "Kolkata", "West Bengal"],
        "711": ["Howrah", "Howrah", "West Bengal"],
        "713": ["Durgapur / Asansol", "Paschim Bardhaman", "West Bengal"],
        "734": ["Siliguri", "Darjeeling", "West Bengal"],
        "751": ["Bhubaneswar", "Khordha", "Odisha"],
        "781": ["Guwahati", "Kamrup Metro", "Assam"],
        "800": ["Patna", "Patna", "Bihar"],
        "831": ["Jamshedpur", "East Singhbhum", "Jharkhand"],
        "834": ["Ranchi", "Ranchi", "Jharkhand"]
    };
    if (cityByPrefix3[prefix3]) {
        const [city, district, state] = cityByPrefix3[prefix3];
        return { ok: true, city, district, state, country: "India", source: "REGION_PREFIX" };
    }

    const stateByPrefix2 = [
        [11, 11, "Delhi"], [12, 13, "Haryana"], [14, 15, "Punjab"], [16, 16, "Chandigarh"],
        [17, 17, "Himachal Pradesh"], [18, 19, "Jammu & Kashmir"], [20, 28, "Uttar Pradesh"],
        [30, 34, "Rajasthan"], [36, 39, "Gujarat"], [40, 44, "Maharashtra"],
        [45, 48, "Madhya Pradesh"], [49, 49, "Chhattisgarh"], [50, 50, "Telangana"],
        [51, 53, "Andhra Pradesh"], [56, 59, "Karnataka"], [60, 64, "Tamil Nadu"],
        [67, 69, "Kerala"], [70, 74, "West Bengal"], [75, 77, "Odisha"],
        [78, 78, "Assam"], [79, 79, "North East"], [80, 82, "Bihar"], [83, 85, "Jharkhand"]
    ];
    const p2Num = Number(prefix2);
    const stHit = stateByPrefix2.find(([a, b]) => p2Num >= a && p2Num <= b);
    if (stHit) {
        return { ok: true, city: "", district: "", state: stHit[2], country: "India", source: "STATE_PREFIX" };
    }
    return { ok: false, reason: "NOT_FOUND" };
};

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
            const res = await window.erpLookupPincode(pin);
            if (currentRequest !== requestNumber) return;

            if (!res.ok) {
                statusMessage.textContent = "PIN NOT FOUND. ENTER MANUALLY.";
                statusMessage.className = "pin-status is-error";
                return;
            }

            if (res.city) cityInput.value = res.city;
            if (res.state) stateInput.value = res.state;
            cityInput.dispatchEvent(new Event("input", { bubbles: true }));
            stateInput.dispatchEvent(new Event("input", { bubbles: true }));

            statusMessage.textContent = res.city
                ? `LOCATION FOUND: ${res.city}, ${res.state}`
                : `STATE DETECTED: ${res.state} (Enter City)`;
            statusMessage.className = "pin-status is-success";
        } catch {
            if (currentRequest !== requestNumber) return;
            statusMessage.textContent = "LOOKUP FAILED. ENTER MANUALLY.";
            statusMessage.className = "pin-status is-error";
        }
    });
}

// LOAD BUSINESS TYPE MASTER (cached for 5 min per session)
let businessTypesClientCache = null;
let businessTypesInflight = null;
const BUSINESS_TYPES_TTL = 5 * 60 * 1000;
async function getBusinessTypesCached() {
    if (businessTypesClientCache && businessTypesClientCache.exp > Date.now()) {
        return businessTypesClientCache.data;
    }
    if (businessTypesInflight) return businessTypesInflight;
    businessTypesInflight = (async () => {
        const response = await (window.erpPreviewDemo?.fetch || window.fetch)("/api/business-types");
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error("Unable to load business types");
        businessTypesClientCache = { data, exp: Date.now() + BUSINESS_TYPES_TTL };
        return data;
    })().finally(() => { businessTypesInflight = null; });
    return businessTypesInflight;
}
async function loadBusinessTypes() {
    const dropdown = document.getElementById("companyBusinessType");
    if (!dropdown) return;

    try {
        const data = await getBusinessTypesCached();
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
    const explorerFrame = document.getElementById("erpExplorerFrame");
    const detail = document.getElementById("erpModuleScreen");
    const back = document.getElementById("erpBackToModules");
    const title = document.getElementById("erpModuleTitle");
    const description = document.getElementById("erpModuleDescription");
    const screenCode = document.getElementById("erpActiveScreenCode");
    const info = {
        DB:  { title: "DASHBOARD", description: "COMPANY DASHBOARD WORKSPACE" },
        CRM: { title: "CRM", description: "CUSTOMER RELATIONSHIP, ENQUIRY, FOLLOW-UP & SALES PIPELINE" },
        MST: { title: "MASTER", description: "CUSTOMER & EMPLOYEE MASTER WORKSPACE" },
        OPS: { title: "OPERATION", description: "FLEET DISPATCH, TRIP EXECUTION, LR & POD OPERATIONS" },
        FIN: { title: "FINANCE", description: "CHART OF ACCOUNTS, PURCHASE VOUCHERS & SALES VOUCHERS" },
        TAX: { title: "TAX & REGULATORY", description: "GST DISPLAY REGISTER, RECONCILIATION & STATUTORY LINKS" },
        RPT: { title: "REPORT", description: "SUMMARY CALCULATIONS, KPIS & ANALYTICS" },
        HRA: { title: "HRA", description: "HUMAN RESOURCES AND ADMINISTRATION WORKSPACE" },
        BUD: { title: "BUDGET & PERFORMANCE", description: "ANNUAL BUDGET, TARGETS, RESPONSIBILITY & FORECASTING" },
        LDM: { title: "LEAD MANAGEMENT", description: "STANDALONE LEAD REGISTER, FOLLOW-UPS, EXCEL IMPORT & DUPLICATE REVIEW" }
    };

    function syncExplorerPills() {
        const cEl = document.getElementById("explorerCompanyPill");
        const bEl = document.getElementById("explorerBranchPill");
        const pEl = document.getElementById("explorerPeriodPill");
        const compName = document.documentElement.dataset.activeCompanyName || document.getElementById("activeCompanyName")?.textContent || "—";
        const brName = window.erpBranch?.activeName?.() || document.getElementById("activeBranchSelect")?.selectedOptions?.[0]?.textContent || "HEAD OFFICE";
        const fyName = document.documentElement.dataset.financialYear || "ACTIVE FY";
        const fromVal = document.documentElement.dataset.periodFrom || "";
        const toVal = document.documentElement.dataset.periodTo || "";
        const fmt = s => s ? s.split("-").reverse().join("/") : "";
        if (cEl) cEl.textContent = "COMPANY: " + compName;
        if (bEl) bEl.textContent = "BRANCH: " + brName;
        if (pEl) pEl.textContent = fromVal && toVal ? `FY ${fyName} (${fmt(fromVal)} – ${fmt(toVal)})` : `FY: ${fyName}`;
    }
    document.addEventListener("erp:branchchange", syncExplorerPills);
    document.addEventListener("erp:period-change", syncExplorerPills);

    cards.forEach(card => card.addEventListener("click", (event) => {
        if (!window.erpRequireFinancialPeriod?.()) {
            event.preventDefault(); event.stopImmediatePropagation(); return;
        }
        const code = card.dataset.moduleCode;
        const screen = card.dataset.screenCode;
        const item = info[code];
        if (!item || !detail || !explorer) return;
        const launchMode = window.erpWindowManager?.getLaunchMode?.() || "tab";
        if (launchMode === "newtab") {
            return;
        }
        if (explorerFrame) explorerFrame.hidden = true;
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
        if(window.erpSecurity?.can && !window.erpSecurity.can("MST_BRANCH","OPEN")){
            const pm=document.getElementById("periodMessage");
            if(pm){pm.textContent="BRANCH MASTER VIEW PERMISSION NOT ASSIGNED.";pm.className="is-error";}
            return;
        }
        window.__erpBranchBeforeFY=false;
        window.__erpBranchFromFY=true;
        const period=document.getElementById("financialPeriodScreen");
        const workspace=document.getElementById("erpModuleWorkspace");
        if(period)period.hidden=true;
        if(workspace)workspace.hidden=false;
        if(explorerFrame)explorerFrame.hidden=true;
        if(explorer)explorer.hidden=true;
        if(detail)detail.hidden=false;
        setTimeout(()=>window.erpForms?.openBranchMaster?.({ forceSameTab: true }),0);
    });
    const backToFinancialPeriod = document.getElementById("backToFinancialPeriod");
    if (backToFinancialPeriod) backToFinancialPeriod.addEventListener("click", () => {
        const ws = document.getElementById("erpModuleWorkspace");
        if (ws) ws.hidden = true;
        if (detail) detail.hidden = true;
        const period = document.getElementById("financialPeriodScreen");
        if (period) period.hidden = false;
        const cChip = document.getElementById("fyActiveCompanyChip");
        const bChip = document.getElementById("fyActiveBranchChip");
        if (cChip) cChip.textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";
        if (bChip) bChip.textContent = window.erpBranch?.activeName?.() || "HEAD OFFICE";
        document.documentElement.dataset.erpCurrentScreen = "financial-period";
    });
    const expTcodeBtn = document.getElementById("explorerTcodeJump");
    if (expTcodeBtn) expTcodeBtn.addEventListener("click", () => window.erpTcodeRouter?.openPalette());
    if (back) back.addEventListener("click", () => {
        if (window.erpWindowManager?.showExplorerShell) {
            window.erpWindowManager.showExplorerShell();
        } else {
            if (detail) detail.hidden = true;
            if (explorerFrame) explorerFrame.hidden = false;
            if (explorer) explorer.hidden = false;
            document.documentElement.dataset.erpCurrentScreen = "module-home";
            delete document.documentElement.dataset.activeScreenCode;
        }
        syncExplorerPills();
    });
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeERPMainNavigation);
} else {
    initializeERPMainNavigation();
}


// FINANCIAL PERIOD CONTROL
let periodController;
const fyCache = new Map();
const FY_CACHE_TTL = 2 * 60 * 1000;
async function initializeFinancialPeriod(companyId, fyOpts = {}) {
    if(periodController) periodController.abort();
    periodController=new AbortController();
    const signal=periodController.signal;
    const $=id=>document.getElementById(id);
    const fy=$("financialYear"), type=$("periodType"), part=$("periodValue"), from=$("periodFromDate"), to=$("periodToDate"), apply=$("applyPeriodBtn"), reset=$("resetPeriodBtn"), msg=$("periodMessage"), status=$("financialYearStatus"), display=$("activePeriodDisplay"), group=$("periodValueGroup");
    if(![fy,type,part,from,to,apply,reset,msg,status,display,group].every(Boolean)) return;

    const compChip=$("fyActiveCompanyChip"), branchChip=$("fyActiveBranchChip"), presetBar=$("fyPresetBar"), fyBadge=$("fyCompanyLinkBadge");
    const syncFyContext=()=>{
        const cName=document.documentElement.dataset.activeCompanyName||$("activeCompanyName")?.textContent||"SELECTED COMPANY";
        if(compChip) compChip.textContent=cName;
        if(fyBadge) fyBadge.textContent=String(cName).toUpperCase()+" · FISCAL PERIOD CONTROL";
        if(branchChip) branchChip.textContent=window.erpBranch?.activeName?.()||$("activeBranchSelect")?.selectedOptions?.[0]?.textContent||"HEAD OFFICE";
    };
    syncFyContext();
    document.addEventListener("erp:branchchange",syncFyContext,{signal});

    const controls=[fy,type,part,from,to,apply,reset];
    controls.forEach(x=>x.disabled=true);
    fy.replaceChildren(); type.replaceChildren(); part.replaceChildren(); from.value=""; to.value=""; display.textContent="NOT SELECTED"; status.textContent="";
    if (!fyOpts.preserveDataset) {
        delete document.documentElement.dataset.periodFrom; delete document.documentElement.dataset.periodTo; delete document.documentElement.dataset.financialYear;
    }
    msg.textContent="LOADING FINANCIAL YEARS..."; msg.className="is-loading";
    const iso=d=>d.toISOString().slice(0,10);
    const fmt=s=>s.split("-").reverse().join("/");
    const date=(y,m,d)=>new Date(Date.UTC(y,m,d));
    const opts=(el,arr)=>{el.replaceChildren(); for(const [v,l] of arr) el.add(new Option(l,v));};
    const setPresetActive=key=>{
        if(!presetBar) return;
        presetBar.querySelectorAll(".fy-preset-btn").forEach(b=>b.classList.toggle("active",b.dataset.fyPreset===key));
    };
    try {
        const fyKey = String(companyId);
        let data;
        const cachedFy = fyCache.get(fyKey);
        if (cachedFy && cachedFy.exp > Date.now()) {
            data = cachedFy.data;
        } else {
            if (window.__erpCompanySelectPromise && String(window.__erpCompanySelectCid || "") === fyKey) {
                try { await window.__erpCompanySelectPromise; } catch {}
            }
            const fyFetch = window.erpPreviewDemo?.fetch || window.fetch;
            const fyHeaders = { "x-company-id": fyKey };
            let r = await fyFetch("/api/financial-years/" + companyId, { cache: "no-store", credentials: "same-origin", headers: fyHeaders, signal });
            if (r.status === 403 && !signal.aborted) {
                const syncRes = await fyFetch("/api/auth/select-company", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "x-company-id": fyKey }, body: JSON.stringify({ companyId: Number(companyId) }), signal });
                if (syncRes.ok && !signal.aborted) {
                    r = await fyFetch("/api/financial-years/" + companyId, { cache: "no-store", credentials: "same-origin", headers: fyHeaders, signal });
                }
            }
            data = await r.json();
            if(!r.ok || !data.success) throw new Error(data.message || "FINANCIAL YEAR LOAD FAILED");
            fyCache.set(fyKey, { data, exp: Date.now() + FY_CACHE_TTL });
        }
        if(signal.aborted || document.documentElement.dataset.activeCompanyId!==fyKey) return;
        const years=data.years;
        if(!years.length) throw new Error("NO FINANCIAL YEARS FOUND");
        opts(fy,years.map(y=>[String(y.id),y.financial_year]));
        opts(type,[["year","FULL FINANCIAL YEAR"],["quarter","QUARTERLY"],["month","MONTHLY"],["week","WEEKLY"],["custom","CUSTOM DATE RANGE"]]);
        const current=years.find(y=>y.is_current)||years[0]; fy.value=String(current.id);
        controls.forEach(x=>x.disabled=false);
        const chosen=()=>years.find(y=>String(y.id)===fy.value);
        function valid(){const f=chosen(); return !!(f&&from.value&&to.value&&from.value<=to.value&&from.value>=f.start_date&&to.value<=f.end_date);}
        function syncActivePreset(){
            if(type.value==="year") setPresetActive("year");
            else if(type.value==="quarter") setPresetActive("q"+(Number(part.value||0)+1));
            else if(type.value==="custom") setPresetActive("custom");
            else if(type.value==="month"){
                const nowM=(new Date().getUTCMonth()+9)%12;
                setPresetActive(Number(part.value||0)===nowM?"curmonth":"");
            } else setPresetActive("");
        }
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
            syncActivePreset();
        }
        function rebuild(){
            const f=chosen(), y=Number(f.start_date.slice(0,4));
            group.hidden=!["quarter","month","week"].includes(type.value);
            if(type.value==="quarter"){ $("periodValueLabel").textContent="QUARTER"; opts(part,["APR–JUN","JUL–SEP","OCT–DEC","JAN–MAR"].map((v,i)=>[String(i),`Q${i+1} ${v}`])); }
            if(type.value==="month"){ $("periodValueLabel").textContent="MONTH"; opts(part,Array.from({length:12},(_,i)=>[String(i),date(y,3+i,1).toLocaleString("en-IN",{month:"long",year:"numeric",timeZone:"UTC"}).toUpperCase()])); }
            if(type.value==="week"){ $("periodValueLabel").textContent="WEEK"; const count=Math.ceil((Date.parse(f.end_date)-Date.parse(f.start_date)+86400000)/604800000); opts(part,Array.from({length:count},(_,i)=>[String(i),"WEEK "+(i+1)])); }
            from.value=f.start_date;to.value=f.end_date;dates();
        }
        if(presetBar){
            presetBar.querySelectorAll(".fy-preset-btn").forEach(btn=>{
                btn.addEventListener("click",()=>{
                    const key=btn.dataset.fyPreset;
                    if(key==="year"){type.value="year";rebuild();}
                    else if(key==="q1"||key==="q2"||key==="q3"||key==="q4"){type.value="quarter";rebuild();part.value=String(Number(key[1])-1);dates();}
                    else if(key==="curmonth"){const nowM=(new Date().getMonth()+9)%12;type.value="month";rebuild();part.value=String(nowM);dates();}
                    else if(key==="custom"){type.value="custom";rebuild();from.focus();}
                    setPresetActive(key);
                },{signal});
            });
        }
        function commit(){
            if(!valid()){msg.className="is-error";msg.textContent="INVALID DATE RANGE";return;}
            const root=document.documentElement;
            root.dataset.financialYear=chosen().financial_year;
            root.dataset.periodFrom=from.value;
            root.dataset.periodTo=to.value;
            try {
                localStorage.setItem("raja_erp_fy_context", JSON.stringify({
                    companyId: String(companyId),
                    financialYear: root.dataset.financialYear,
                    from: from.value,
                    to: to.value
                }));
            } catch {}
            display.textContent=fmt(from.value)+" — "+fmt(to.value);
            msg.className="is-success";msg.textContent="PERIOD APPLIED";
            const periodScreen=$("financialPeriodScreen");
            const moduleWorkspace=$("erpModuleWorkspace");
            if(periodScreen) periodScreen.hidden=true;
            if(moduleWorkspace) moduleWorkspace.hidden=false;
            const explorerFrame=$("erpExplorerFrame");
            const explorer=document.getElementById("erpModuleExplorer");
            const detail=document.getElementById("erpModuleScreen");
            if(explorerFrame)explorerFrame.hidden=false;
            if(explorer)explorer.hidden=false;
            if(detail)detail.hidden=true;
            document.documentElement.dataset.erpCurrentScreen = "module-home";
            document.dispatchEvent(new CustomEvent("erp:period-change",{detail:{companyId,financialYear:root.dataset.financialYear,from:root.dataset.periodFrom,to:root.dataset.periodTo}}));
        }
        fy.addEventListener("change",rebuild,{signal});type.addEventListener("change",rebuild,{signal});part.addEventListener("change",dates,{signal});
        for(const el of [from,to]) el.addEventListener("input",()=>{apply.disabled=!valid();msg.className=valid()?"":"is-error";msg.textContent=valid()?"":"SELECT DATES WITHIN FINANCIAL YEAR";},{signal});
        apply.addEventListener("click",commit,{signal});reset.addEventListener("click",()=>{fy.value=String(current.id);type.value="year";rebuild();msg.className="";msg.textContent="PERIOD RESET. CLICK APPLY & ENTER ERP TO CONTINUE.";},{signal});
        rebuild();
        // Default FY values are not an applied posting period; only APPLY commits the period.
    } catch(e) {if(!signal.aborted){msg.className="is-error";msg.textContent=e.message;}}
}
// =========================================
window.erpHasActiveFinancialPeriod = function () {
    const root = document.documentElement;
    return Boolean(root.dataset.activeCompanyId && root.dataset.financialYear && root.dataset.periodFrom && root.dataset.periodTo);
};
window.erpRequireFinancialPeriod = function () {
    if (window.erpHasActiveFinancialPeriod()) return true;
    const period = document.getElementById("financialPeriodScreen");
    const workspace = document.getElementById("erpModuleWorkspace");
    const moduleScreen = document.getElementById("erpModuleScreen");
    const explorer = document.getElementById("erpModuleExplorer");
    const explorerFrame = document.getElementById("erpExplorerFrame");
    if (workspace) workspace.hidden = true;
    if (moduleScreen) moduleScreen.hidden = true;
    if (explorer) explorer.hidden = true;
    if (explorerFrame) explorerFrame.hidden = true;
    if (period) period.hidden = false;
    document.documentElement.dataset.erpCurrentScreen = "financial-period";
    const message = document.getElementById("periodMessage");
    if (message) {
        message.className = "is-error";
        message.textContent = "FINANCIAL PERIOD NOT APPLIED. SELECT FY, PERIOD & DATES, THEN CLICK APPLY & ENTER ERP.";
    }
    return false;
};

// DYNAMIC INDUSTRY THEME ENGINE
// =========================================

async function applyIndustryTheme(businessType) {

    resetIndustryTheme();

    const root = document.documentElement;
    const companyId = root.dataset.activeCompanyId;

    try {

        const result = await getBusinessTypesCached();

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

  // Security Gate: live grandfather pendulum clock (separate IDs; no effect on ERP clocks).
  const securityHour = document.getElementById('securityClockHour');
  const securityMinute = document.getElementById('securityClockMinute');
  const securitySecond = document.getElementById('securityClockSecond');
  const securityTime = document.getElementById('securityClockTime');
  const securityDate = document.getElementById('securityClockDate');
  if (securityHour && securityMinute && securitySecond) {
    const securitySec = now.getSeconds();
    const securityMin = now.getMinutes();
    const securityHr = now.getHours();
    securityHour.style.transform = `rotate(${(securityHr % 12) * 30 + securityMin * 0.5}deg)`;
    securityMinute.style.transform = `rotate(${securityMin * 6 + securitySec * 0.1}deg)`;
    securitySecond.style.transform = `rotate(${securitySec * 6}deg)`;
  }
  if (securityTime) securityTime.textContent = now.toLocaleTimeString('en-IN', {hour12:true});
  if (securityDate) securityDate.textContent = now.toLocaleDateString('en-IN', {weekday:'long', day:'2-digit', month:'long', year:'numeric'}).toUpperCase();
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
// GLOBAL T-CODE ROUTER & CTRL+K PALETTE
// ======================================
(function initGlobalTcodeSystem() {
  // T-Code navigation is enabled; access is still protected by server-side login/session checks.
  const TCODE_ENABLED = true;
  // T-Codes are grouped in the quick launcher by the way an ERP is operated.
  const TCODE_DIRECTORY = [
    { code: "CMP-00", group: "COMPANY & BRANCH MANAGEMENT", title: "Create Company", module: "CMP", desc: "Register a new company in RAJA ERP", aliases: "create new add register company business organization firm setup incorporation" },
    { code: "CMP-01", group: "COMPANY & BRANCH MANAGEMENT", title: "Company Master", module: "CMP", desc: "View, edit & select registered companies", aliases: "company master business organization firm legal entity registration company list records" },
    { code: "ADM-01", group: "SYSTEM ADMINISTRATION", title: "Administration", module: "ADM", desc: "Users, roles, permissions & security audit", aliases: "admin administrator user management users access control role master permissions security audit system administration settings" },
    { code: "AUD-01", group: "SYSTEM ADMINISTRATION", title: "User Login & Activity Log", module: "ADM", desc: "Date-wise & time-wise login sessions, form action trail, Old→New diff & Excel export", aliases: "aud01 audit trail login history activity log sessions user actions diff export" },
    { code: "CRM", group: "CRM", title: "CRM Workspace", module: "CRM", desc: "Lead Management and prospect verification", aliases: "crm customer relationship follow up feedback leads" },
    { code: "LDM-01", group: "CRM", title: "Lead Management", module: "CRM", desc: "Lead Entry, Lead Register, Follow-up, Field Visit, Status & Duplicate Review", aliases: "lead leads excel import duplicate review field visit follow up" },
    { code: "MST", group: "MASTER", title: "Master Data Hub", module: "MST", desc: "Party Master Group, Lead Sources, Employee and Branch registers", aliases: "master masters hub central" },
    { code: "MRM-01", group: "MASTER", title: "Master Relationship Map", module: "MST", desc: "Interactive Parent–Child diagram & audit across all 16 Master Groups", aliases: "relationship map dependency map erd graph ecosystem master map mrm" },
    { code: "DOC-01", group: "MASTER", title: "Master Form Guide & Analyzer", module: "MST", desc: "Live metadata-driven guide, field criteria, connections & Excel dictionary for all 218 forms", aliases: "doc01 doc guide form guide manual dictionary analyzer help" },
    { code: "PRT-01", group: "MASTER", title: "Party Master", module: "MST", desc: "Reusable business party identity with Customer, Supplier, Transporter, Consignor and Consignee roles", aliases: "party parties vendor supplier transporter consignor consignee customer register" },
    { code: "CST-01", group: "MASTER", title: "Customer Master", module: "MST", desc: "Customer Master (maintained separately)", aliases: "customer customers client master kyc pan gst" },
    { code: "LSM-01", group: "MASTER", title: "Lead Source Master", module: "MST", desc: "Central reusable Lead Source Master (Active/Inactive)", aliases: "lead source source master channel" },
    { code: "ETP-01", group: "MASTER", title: "Enquiry Type Master", module: "MST", desc: "Active enquiry types linked to CRM LDM-01 Lead Entry & Excel Import", aliases: "enquiry type etp service catalogue lead enquiry type" },
    { code: "EMP-01", group: "MASTER", title: "Employee Master", module: "MST", desc: "Employee directory & department assignments", aliases: "employee staff hr master" },
    { code: "DEP-01", group: "MASTER", title: "Department Master", module: "MST", desc: "Department register and maintenance", aliases: "department dept accounts finance hr gst register" },
    { code: "BRN-01", group: "MASTER", title: "Branch Master", module: "MST", desc: "Company branch locations & user access", aliases: "branch office location warehouse depot godown site" },
    { code: "VHC-01", group: "MASTER", title: "Vehicle Master", module: "MST", desc: "12-section Vehicle Master with toggles, lookups, register & Excel", aliases: "vehicle master vhc01 basic body registration technical cargo insurance compliance" },
    { code: "VHC-02", group: "OPERATION", title: "Vehicle Compliance", module: "OPS", desc: "Registration, RTO, Hypothecation, Insurance & statutory checks (Operations)", aliases: "vehicle compliance rc insurance puc fitness permit hsrp vltd ops" },
    { code: "VHC-03", group: "OPERATION", title: "Vehicle Maintenance", module: "OPS", desc: "Maintenance records linked to Vehicle Master ID (Operations)", aliases: "vehicle maintenance service repair tyre ops" },
    { code: "VHC-04", group: "FINANCE", title: "Vehicle Accounting Mapping", module: "FIN", desc: "Asset GL, Invoice, Loan & Depreciation mapping linked to Vehicle Master (Finance)", aliases: "vehicle accounting asset ledger cost finance" },
    { code: "VHC-REG", group: "MASTER", title: "Vehicle Register", module: "MST", desc: "Vehicle Master Register (Basic & Body details) with Excel export", aliases: "vehicle register export master" },
    { code: "TCM-01", group: "MASTER", title: "Tax Classification (TCM-01)", module: "MST", desc: "6 Folders: GST Rate Classification (Excel), Income Tax (TDS/TCS), Com Act, PTAX, EPFO & ESIC", aliases: "tax classification tcm tcm01 gst income tax com act ptax epfo esic" },
    { code: "GST-001", group: "MASTER", title: "GST Rate Classification (Excel)", module: "MST", desc: "Simple Excel GST Rate Classification with HSN/SAC lookup, taxability, effective date & tax % source", aliases: "gst gst001 gst rate hsn sac classification rate cgst sgst igst" },
    { code: "TAX-01", group: "MASTER", title: "Income Tax Classification (TDS & TCS)", module: "MST", desc: "Domestic TDS, Foreign TDS and TCS section directory with date-effective rates and thresholds", aliases: "tax tds tcs income tax section 194 195 206c 397 206aa" },
    { code: "GL-01", group: "FINANCE", title: "Chart of Accounts (GL Master)", module: "FIN", desc: "Excel-style Chart of Accounts, GL hierarchy, GST/TDS flags & Vehicle GL links", aliases: "gl chart of accounts coa finance ledger account master" },
    { code: "VCH-PUR", group: "FINANCE", title: "Purchase Voucher (GST Integrated)", module: "FIN", desc: "Purchase voucher entry with auto GST fetch, RCM/ITC evaluation, GL postings & GST register", aliases: "purchase voucher bill pv gst inward itc" },
    { code: "VCH-SAL", group: "FINANCE", title: "Sales Voucher (GST Integrated)", module: "FIN", desc: "Sales invoice voucher with auto GST fetch, place of supply, GL postings & GST register", aliases: "sales voucher invoice sv gst outward" },
    { code: "GST-REG", group: "TAX & REGULATORY", title: "GST Transaction Display Register (GST-REG)", module: "TAX", desc: "Live GST transaction display register with reconciliation status", aliases: "gst register gstreg display register reconciliation outward inward" },
    { code: "RPT-01", group: "REPORTS & ANALYTICS", title: "Reports & Analytics", module: "RPT", desc: "Summary calculations, funnel KPIs, credit & workload reports", aliases: "report analytics dashboard summary kpi statement analysis" },
    { code: "BUD-01", group: "BUDGET & PERFORMANCE", title: "Budget & Performance", module: "BUD", desc: "Annual budgets, targets, responsibilities and forecasting", aliases: "budget budgeting forecast forecasting annual plan target responsibility performance" },
    { code: "ENQ-01", group: "TRANSPORT ORDER-TO-CASH", title: "Enquiry Entry (ENQ-01)", module: "OPS", desc: "On-route freight enquiry entry with 13 master tables & cargo/hazard/route lines", aliases: "enq enq01 enquiry inquiry booking request" },
    { code: "QTN-01", group: "TRANSPORT ORDER-TO-CASH", title: "Rate Quote & Margin Approval", module: "OPS", desc: "Revisions R0/R1/R2, customer freight vs internal market hire margin, PDF & Convert to Indent", aliases: "qtn qtn01 quote quotation freight rate margin" },
    { code: "IND-01", group: "TRANSPORT ORDER-TO-CASH", title: "Booking / Vehicle Indent", module: "OPS", desc: "Owned vs Attached/Market vehicle indent linked to approved QTN-01 or contract", aliases: "ind ind01 indent booking vehicle indent" },
    { code: "LR-01", group: "TRANSPORT ORDER-TO-CASH", title: "Consignment Note / Bilty (LR)", module: "OPS", desc: "Auto LR series, E-Way Bill, actual/charged weight & 3-copy A4 Bilty print", aliases: "lr lr01 bilty consignment note cn gr" },
    { code: "TRP-01", group: "TRANSPORT ORDER-TO-CASH", title: "Trip Sheet & Dispatch", module: "OPS", desc: "Vehicle compliance warning, driver/helper, 1:N LRs, opening KM & trip advances", aliases: "trp trp01 trip sheet dispatch challan" },
    { code: "POD-01", group: "TRANSPORT ORDER-TO-CASH", title: "En-Route Expenses & POD", module: "OPS", desc: "Diesel, toll/FASTag, bhatta, POD verification & closing KM -> next PM due KM", aliases: "pod pod01 proof of delivery expense diesel toll" },
    { code: "INV-01", group: "TRANSPORT ORDER-TO-CASH", title: "Freight Billing (VCH-SAL)", module: "FIN", desc: "Club POD-verified TBB LRs into GST-001 FCM/RCM Sales Bill", aliases: "inv inv01 freight bill sales invoice billing" },
    { code: "SET-01", group: "TRANSPORT ORDER-TO-CASH", title: "Market Hire Settlement (VCH-PUR)", module: "FIN", desc: "Settle market/attached balance lorry hire with TAX-01 TDS deduction", aliases: "set set01 settlement lorry hire market balance tds" }
  ];
  const MODULE_CODES = new Set(["DB", "CRM", "MST", "OPS", "FIN", "TAX", "RPT", "HRA", "BUD"]);

  function normalizeTcode(raw) {
    let s = String(raw || "").trim().toUpperCase();
    s = s.replace(/^\/[NO]\s*/i, "").trim();
    const compact = s.replace(/[^A-Z0-9]/g, "");
    if (compact === "CMP00" || compact === "CREATECOMPANY" || compact === "NEWCOMPANY") return "CMP-00";
    if (compact === "ADM01" || compact === "ADMIN" || compact === "ADMINISTRATION") return "ADM-01";
    if (compact === "AUD01" || compact === "AUD" || compact === "AUDIT" || compact === "AUDITLOG" || compact === "AUDITTRAIL" || compact === "LOGINHISTORY" || compact === "ACTIVITYLOG") return "AUD-01";
    if (compact === "CMP01" || compact === "CMP") return "CMP-01";
    if (compact === "BRN01" || compact === "BRN") return "BRN-01";
    if (compact === "VHC01" || compact === "VHC" || compact === "VEHICLE" || compact === "VEHICLEMASTER") return "VHC-01";
    if (compact === "VHC02" || compact === "VHC2" || compact === "COMPLIANCE") return "VHC-02";
    if (compact === "VHC03" || compact === "VHC3" || compact === "MAINTENANCE") return "VHC-03";
    if (compact === "VHC04" || compact === "VHC4") return "VHC-04";
    if (compact === "VHCREG" || compact === "VHCR" || compact === "VEHICLEREGISTER") return "VHC-REG";
    if (compact === "LDM01" || compact === "LDM" || compact === "LEAD" || compact === "LEADS") return "LDM-01";
    if (compact === "LSM01" || compact === "LSM" || compact === "LEADSOURCE" || compact === "SOURCEMASTER") return "LSM-01";
    if (compact === "ETP01" || compact === "ETP" || compact === "ENQUIRYTYPE" || compact === "ENQUIRYTYPEMASTER") return "ETP-01";
    if (compact === "CST01" || compact === "CST" || compact === "CUSTOMER" || compact === "CUSTOMERMASTER") return "CST-01";
    if (compact === "EMP01" || compact === "EMP" || compact === "EMPLOYEE" || compact === "EMPLOYEEMASTER") return "EMP-01";
    if (compact === "MRM01" || compact === "MRM" || compact === "RELATIONSHIPMAP" || compact === "MASTERMAP" || compact === "DEPENDENCYMAP") return "MRM-01";
    if (compact === "DOC01" || compact === "DOC" || compact === "GUIDE" || compact === "MASTERGUIDE" || compact === "FORMGUIDE") return "DOC-01";
    if (compact === "TCM01" || compact === "TCM" || compact === "TAXCLASSIFICATION" || compact === "TAXCOMPLIANCE" || compact === "TAXCOMPLIANCEMASTER") return "TCM-01";
    if (compact === "GL01" || compact === "GL" || compact === "COA" || compact === "CHARTOFACCOUNTS") return "GL-01";
    if (compact === "TAX01" || compact === "TDS" || compact === "TCS" || compact === "TDSTCS" || compact === "TAXMASTER" || compact === "INCOMETAX") return "TAX-01";
    if (compact === "GST001" || compact === "GST01" || compact === "GST" || compact === "GSTRATE" || compact === "GSTCLASS" || compact === "GSTCLASSIFICATION") return "GST-001";
    if (compact === "GSTREG" || compact === "GSTREGISTER" || compact === "GSTDISPLAY") return "GST-REG";
    if (compact === "VCHPUR" || compact === "PURCHASE" || compact === "PURCHASEVOUCHER" || compact === "PV") return "VCH-PUR";
    if (compact === "VCHSAL" || compact === "SALES" || compact === "SALESVOUCHER" || compact === "SV") return "VCH-SAL";
    if (compact === "RPT01" || compact === "RPT") return "RPT-01";
    if (compact === "BUD01" || compact === "BUD" || compact === "BUDGET" || compact === "BUDGETING") return "BUD-01";
    if (compact === "ENQ01" || compact === "ENQ" || compact === "ENQUIRY" || compact === "INQUIRY") return "ENQ-01";
    if (compact === "QTN01" || compact === "QTN" || compact === "QUOTE" || compact === "QUOTATION") return "QTN-01";
    if (compact === "IND01" || compact === "IND" || compact === "INDENT" || compact === "BOOKING") return "IND-01";
    if (compact === "LR01" || compact === "LR" || compact === "BILTY" || compact === "CN") return "LR-01";
    if (compact === "TRP01" || compact === "TRP" || compact === "TRIP" || compact === "TRIPSHEET") return "TRP-01";
    if (compact === "POD01" || compact === "POD" || compact === "DELIVERY") return "POD-01";
    if (compact === "INV01" || compact === "INV" || compact === "FREIGHTBILL") return "INV-01";
    if (compact === "SET01" || compact === "SET" || compact === "SETTLEMENT" || compact === "HIRESETTLEMENT") return "SET-01";
    if (MODULE_CODES.has(compact)) return compact;
    const stdSchemas = window.erpStdMasterSchemas;
    if (stdSchemas?.BY_CODE?.[s]) return s;
    if (Array.isArray(stdSchemas?.SCHEMAS)) {
      const matched = stdSchemas.SCHEMAS.find(sc => String(sc.code || "").replace(/[^A-Z0-9]/g, "") === compact);
      if (matched) return matched.code;
    }
    return s;
  }

  function getAllTcodeEntries() {
    const stdSchemas = window.erpStdMasterSchemas?.SCHEMAS;
    if (!Array.isArray(stdSchemas) || !stdSchemas.length) return TCODE_DIRECTORY;
    const seen = new Set(TCODE_DIRECTORY.map(item => item.code));
    const extras = [];
    for (const sc of stdSchemas) {
      if (!sc?.code || seen.has(sc.code)) continue;
      seen.add(sc.code);
      extras.push({
        code: sc.code,
        module: "MST",
        group: `STANDARD MASTERS · GROUP ${sc.group || "00"}`,
        title: sc.title || sc.code,
        desc: `Standard Master (${sc.slug})`,
        aliases: `${sc.slug || ""} ${String(sc.code).replace(/-/g, "")} standard master group ${sc.group || ""}`
      });
    }
    return TCODE_DIRECTORY.concat(extras);
  }

  const RETIRED_GEO_TCODES = new Set(["CTR-01", "STE-01", "DST-02", "CTY-02"]);
  function isValidTcode(code) {
    if (!code) return false;
    return Boolean(
      TCODE_DIRECTORY.find(t => t.code === code) ||
      MODULE_CODES.has(code) ||
      RETIRED_GEO_TCODES.has(code) ||
      window.erpStdMasterSchemas?.BY_CODE?.[code]
    );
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

  function buildTcodeUrl(tcode) {
    const u = new URL(window.location.origin + "/");
    u.searchParams.set("tcode", tcode);
    const activeCid = document.documentElement.dataset.activeCompanyId || "";
    const activeBid = window.erpBranch?.activeId?.() || document.documentElement.dataset.activeBranchId || "";
    const fy = document.documentElement.dataset.financialYear || "";
    const from = document.documentElement.dataset.periodFrom || "";
    const to = document.documentElement.dataset.periodTo || "";
    if (activeCid) u.searchParams.set("cid", activeCid);
    if (activeBid) u.searchParams.set("bid", activeBid);
    if (fy) u.searchParams.set("fy", fy);
    if (from) u.searchParams.set("from", from);
    if (to) u.searchParams.set("to", to);
    return u.pathname + u.search;
  }

  function launchInNewTab(tcode) {
    if (!TCODE_ENABLED) return;
    const code = normalizeTcode(tcode);
    if (!code) return;
    const url = buildTcodeUrl(code);
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTcodeStatus(`OPENED ${code} IN NEW WINDOW / TAB`, "success");
  }

  window.erpBuildTcodeUrl = buildTcodeUrl;
  window.erpLaunchInNewTab = launchInNewTab;

  function searchTcodeItems(query) {
    const allItems = getAllTcodeEntries();
    const q = String(query || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, " ");
    if (!q) return allItems.map(item => ({ item, score: 0 }));
    const terms = q.split(/\s+/).filter(Boolean);
    const distance = (a, b) => {
      if (Math.abs(a.length - b.length) > 1) return 2;
      let i=0,j=0,edits=0;
      while(i<a.length && j<b.length) {
        if(a[i]===b[j]) { i++; j++; }
        else { edits++; if(edits>1) return edits; if(a.length>b.length)i++; else if(b.length>a.length)j++; else {i++;j++;} }
      }
      return edits + (i<a.length || j<b.length ? 1 : 0);
    };
    return allItems.map(item => {
      const hay = [item.code,item.title,item.module,item.desc,item.aliases || ""].join(" ").toLowerCase().replace(/[^a-z0-9]+/g," ");
      const words = hay.split(/\s+/);
      let score = 0;
      for (const term of terms) {
        if (hay.includes(term)) { score += hay.startsWith(term) ? 12 : 8; continue; }
        const close = words.some(word => word.length >= 4 && distance(term,word) <= 1);
        if (close) { score += 3; continue; }
        const subsequence = words.some(word => {
          let at=0; for(const ch of word) if(ch===term[at]) at++;
          return at===term.length && term.length>=3;
        });
        if (subsequence) { score += 1; continue; }
        return { item, score: -1 };
      }
      return { item, score };
    }).filter(x => x.score >= 0).sort((a,b) => b.score-a.score);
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
          <span>T-CODE QUICK SEARCH</span>
          <span><kbd>ESC</kbd> CLOSE</span>
        </div>
        <form class="erp-tcode-palette-form" id="erpTcodePaletteForm" autocomplete="off">
          <input id="erpTcodePaletteInput" name="erp_tcode_palette_search" type="search" autocomplete="off" placeholder="Search anything: customer, staff, branch, enquiry, report..." maxlength="80" aria-label="Search ERP screens">
          <button type="submit" class="erp-btn erp-btn-primary">OPEN</button>
        </form>
        <div class="erp-tcode-palette-hint">Search by screen name, T-Code, module, or related words.</div>
        <div class="erp-tcode-palette-list" id="erpTcodePaletteList" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(palette);
    const list = palette.querySelector("#erpTcodePaletteList");
    const input = palette.querySelector("#erpTcodePaletteInput");
    function render(query) {
      const matches = searchTcodeItems(query);
      list.replaceChildren();
      if (!matches.length) {
        const empty = document.createElement("div");
        empty.className = "erp-tcode-palette-empty";
        empty.textContent = "No matching screen found. Try a screen name, code, or related word.";
        list.appendChild(empty);
        return;
      }
      let lastGroup = "";
      matches.forEach(({item}) => {
        const groupName = item.group || "OTHER MODULES";
        if (groupName !== lastGroup) {
          const heading = document.createElement("div");
          heading.className = "erp-tcode-palette-group";
          heading.textContent = groupName;
          list.appendChild(heading);
          lastGroup = groupName;
        }
        const row = document.createElement("div");
        row.className = "erp-tcode-palette-row";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "erp-tcode-palette-item";
        btn.setAttribute("role","option");
        const left = document.createElement("strong");
        left.textContent = item.code;
        const mid = document.createElement("span");
        mid.textContent = item.title;
        const right = document.createElement("small");
        right.textContent = item.desc;
        btn.append(left, mid, right);
        btn.addEventListener("click", () => {
          palette.hidden = true;
          openTcode(item.code);
        });
        const splitAct = document.createElement("button");
        splitAct.type = "button";
        splitAct.className = "erp-tcode-palette-mini";
        splitAct.textContent = "◫ SPLIT";
        splitAct.dataset.tip = `Open ${item.code} side-by-side in Split View`;
        splitAct.addEventListener("click", () => {
          palette.hidden = true;
          openTcode(item.code, { inSplit: true, forceSameTab: true });
        });
        const newTabAct = document.createElement("a");
        newTabAct.className = "erp-tcode-palette-mini is-link";
        newTabAct.href = buildTcodeUrl(item.code);
        newTabAct.target = "_blank";
        newTabAct.rel = "noopener noreferrer";
        newTabAct.textContent = "↗ TAB";
        newTabAct.dataset.tip = `Open ${item.code} in a separate browser tab`;
        newTabAct.addEventListener("click", () => { newTabAct.href = buildTcodeUrl(item.code); palette.hidden = true; });
        row.append(btn, splitAct, newTabAct);
        list.appendChild(row);
      });
    }
    input.addEventListener("input", () => render(input.value));
    palette.addEventListener("click", e => { if (e.target === palette) palette.hidden = true; });
    palette.querySelector("#erpTcodePaletteForm").addEventListener("submit", e => {
      e.preventDefault();
      const query = input.value.trim();
      const direct = normalizeTcode(query);
      const directValid = isValidTcode(direct);
      const best = searchTcodeItems(query)[0]?.item;
      palette.hidden = true;
      if (directValid) openTcode(direct);
      else if (best) openTcode(best.code);
      else setTcodeStatus("NO MATCHING T-CODE FOUND", "error");
    });
    render("");
    return palette;
  }

  function openPalette() {
    if (!TCODE_ENABLED) return;
    const palette = ensurePalette();
    palette.querySelectorAll("a.erp-tcode-palette-mini").forEach(a => {
      const code = a.closest(".erp-tcode-palette-row")?.querySelector("strong")?.textContent;
      if (code) a.href = buildTcodeUrl(code);
    });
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
    const explorerFrame = document.getElementById("erpExplorerFrame");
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
    if (explorerFrame) explorerFrame.hidden = true;
    if (explorer) explorer.hidden = true;
    if (detail) detail.hidden = false;
    if (title) title.textContent = moduleTitle;
    if (codeEl) codeEl.textContent = "";
  }

  function openTcode(rawCode, opts = {}) {
    if (!TCODE_ENABLED) return;
    let code = normalizeTcode(rawCode);
    const input = document.getElementById("globalTcodeInput");
    if (!code) return;
    if (RETIRED_GEO_TCODES.has(code)) {
      const notice = window.erpStdMasterSchemas?.RETIRED_GEO_NOTICE || "Country, State, District, City & Currency are now auto-fetched from PIN-01 (PIN Code Master).";
      setTcodeStatus(notice, "success");
      window.erpPinAutofill?.showRetiredNotice?.(notice);
      code = "PIN-01";
    }

    const valid = isValidTcode(code);
    if (!valid) {
      setTcodeStatus("UNKNOWN T-CODE: " + code + " (USE CMP-00, CMP-01, ADM-01, BRN-01, PRT-01, LDM-01, RPT-01)", "error");
      return;
    }

    const activeCid = document.documentElement.dataset.activeCompanyId || "";
    const companyPanel = document.getElementById("companyAccessPanel");
    const erpWorkspace = document.getElementById("erpWorkspace");
    const gateway = document.getElementById("erpGateway");
    const isLoggedIn = (companyPanel && !companyPanel.hidden) || (erpWorkspace && !erpWorkspace.hidden) || Boolean(activeCid);

    if (!["CMP-01", "CMP-00", "BRN-01", "ADM-01", "AUD-01"].includes(code) && !activeCid) {
      window.__erpPendingTcode = code;
      setTcodeStatus("SELECT A COMPANY FIRST TO OPEN " + code, "error");
      if (gateway && !gateway.hidden) document.getElementById("gatewaySelectBtn")?.click();
      return;
    }

    if (!["CMP-01", "CMP-00", "BRN-01", "ADM-01", "AUD-01"].includes(code) && !window.erpRequireFinancialPeriod?.()) {
      setTcodeStatus("APPLY A FINANCIAL PERIOD BEFORE OPENING " + code, "error");
      return;
    }
    const launchMode = window.erpWindowManager?.getLaunchMode?.() || "tab";
    const compactDevice = Boolean(window.matchMedia?.("(max-width: 768px), (pointer: coarse)")?.matches);
    if (!compactDevice && !opts.forceSameTab && !opts.inSplit && (opts.newTab || (launchMode === "newtab" && (activeCid || isLoggedIn)))) {
      launchInNewTab(code);
      if (input) input.value = code;
      return;
    }

    if (opts.inSplit && window.erpWindowManager?.setSplitMode) {
      window.erpWindowManager.setSplitMode(true);
    }

    if (window.erpCurrentUser && !["AUD-01"].includes(code)) {
      const dirEntry = TCODE_DIRECTORY.find(x => x.code === code);
      window.erpTrackFormVisit?.(code, dirEntry?.title || code);
    }

    if (code === "CMP-00") {
      if (!window.erpCurrentUser) {
        setTcodeStatus("SYSTEM ADMINISTRATOR LOGIN REQUIRED TO CREATE A COMPANY", "error");
        document.getElementById("gatewayCreateBtn")?.click();
        return;
      }
      if (!window.erpCurrentUser.is_super_admin) {
        setTcodeStatus("ONLY SYSTEM ADMINISTRATOR CAN CREATE A COMPANY", "error");
        return;
      }
      document.body.classList.remove("erp-fullscreen-lock");
      window.erpWindowManager?.clearAll?.();
      if (gateway) gateway.hidden = true;
      const loginPanel = document.getElementById("erpLoginPanel");
      if (loginPanel) loginPanel.hidden = true;
      if (erpWorkspace) erpWorkspace.hidden = true;
      if (companyPanel) companyPanel.hidden = false;
      // Resolve company-register elements locally; avoid undeclared globals.
      const welcomeSection = companyPanel?.querySelector(".welcome-section");
      const companyListSection = companyPanel?.querySelector(".company-list-section");
      const creationPanel = document.getElementById("companyCreationPanel");
      if (welcomeSection) welcomeSection.hidden = false;
      if (companyListSection) companyListSection.hidden = false;
      const startButton = document.getElementById("startButton");
      if (startButton) {
        startButton.hidden = false;
        startButton.textContent = "CREATE COMPANY";
        startButton.setAttribute("aria-expanded", "false");
      }
      if (creationPanel) {
        creationPanel.hidden = true;
        creationPanel.classList.remove("company-form-fullscreen");
      }
      startButton?.click();
      setTcodeStatus("OPENED CMP-00 · CREATE COMPANY", "success");
      if (input) input.value = "CMP-00";
      return;
    }

    if (code === "ADM-01") {
      if (!window.erpCurrentUser) {
        setTcodeStatus("SYSTEM ADMINISTRATOR LOGIN REQUIRED TO OPEN ADMINISTRATION", "error");
        document.getElementById("gatewayAdminBtn")?.click();
        return;
      }
      if (!window.erpCurrentUser.is_super_admin) {
        setTcodeStatus("ADMINISTRATION ACCESS DENIED · SYSTEM ADMINISTRATOR ONLY", "error");
        return;
      }
      window.location.assign("/admin.html");
      return;
    }

    if (code === "AUD-01") {
      if (typeof window.erpOpenAudTracker === "function") {
        window.erpOpenAudTracker("auto", "logins").then(opened => {
          if (opened) {
            setTcodeStatus("OPENED AUD-01 · USER LOGIN & ACTIVITY LOG", "success");
            if (input) input.value = "AUD-01";
          } else {
            setTcodeStatus("LOGIN REQUIRED TO OPEN AUD-01 ACTIVITY LOG", "error");
          }
        });
        return;
      }
      if (window.ErpActivityAudit?.openModal) {
        window.ErpActivityAudit.openModal({
          scope: window.erpCurrentUser?.is_super_admin ? "admin" : "me",
          initialTab: "logins"
        });
        setTcodeStatus("OPENED AUD-01 · USER LOGIN & ACTIVITY LOG", "success");
        if (input) input.value = "AUD-01";
        return;
      }
      window.location.assign("/admin.html?view=audit");
      return;
    }

    if (code === "CMP-01") {
      if (!isLoggedIn) {
        window.__erpPendingTcode = "CMP-01";
        setTcodeStatus("LOGIN FIRST TO OPEN CMP-01", "error");
        if (gateway && !gateway.hidden) document.getElementById("gatewaySelectBtn")?.click();
        return;
      }
      document.body.classList.remove("erp-fullscreen-lock");
      window.erpWindowManager?.clearAll?.();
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

    if (MODULE_CODES.has(code)) {
      prepareWorkspaceModuleScreen(code, code);
      window.erpForms?.openModuleHome?.(code, { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED " + code + " WORKSPACE", "success");
      if (input) input.value = code;
      return;
    }

    if (code === "BRN-01") {
      if (!window.erpForms?.openBranchMaster) {
        setTcodeStatus("BRANCH MASTER IS LOADING...", "error");
        return;
      }
      window.__erpBranchBeforeFY = false;
      prepareWorkspaceModuleScreen("MASTER", "BRN-01");
      window.erpForms.openBranchMaster({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED BRN-01 · BRANCH MASTER", "success");
      if (input) input.value = "BRN-01";
      return;
    }

    if (code === "LDM-01" || code === "LDM") {
      if (!window.erpForms?.openLeadMaster) {
        setTcodeStatus("LEAD MANAGEMENT IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("CRM · LEAD MANAGEMENT", "LDM-01");
      window.erpForms.openLeadMaster({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED CRM · LDM-01 LEAD MANAGEMENT", "success");
      if (input) input.value = "LDM-01";
      return;
    }

    if (code === "LSM-01") {
      if (!window.erpForms?.openLeadSourceMaster) {
        setTcodeStatus("LEAD SOURCE MASTER IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("MASTER · LEAD SOURCE MASTER", "LSM-01");
      window.erpForms.openLeadSourceMaster({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · LSM-01 LEAD SOURCE MASTER", "success");
      if (input) input.value = "LSM-01";
      return;
    }

    if (code === "PRT-01") {
      if (!window.erpForms?.openPartyMaster) {
        setTcodeStatus("PARTY MASTER IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("MASTER · PARTY MASTER", "PRT-01");
      window.erpForms.openPartyMaster({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · PRT-01 PARTY MASTER", "success");
      if (input) input.value = "PRT-01";
      return;
    }

    if (code === "VHC-01" || code === "VHC-02" || code === "VHC-03" || code === "VHC-04" || code === "VHC-REG") {
      const map = {
        "VHC-01": { fn: "openVehicleMaster", mod: "MASTER", label: "VHC-01 VEHICLE MASTER" },
        "VHC-02": { fn: "openVehicleCompliance", mod: "OPERATION", label: "VHC-02 VEHICLE COMPLIANCE" },
        "VHC-03": { fn: "openVehicleMaintenance", mod: "OPERATION", label: "VHC-03 VEHICLE MAINTENANCE" },
        "VHC-04": { fn: "openVehicleAccounting", mod: "FINANCE", label: "VHC-04 VEHICLE ACCOUNTING" },
        "VHC-REG": { fn: "openVehicleRegister", mod: "MASTER", label: "VHC-REG VEHICLE REGISTER" }
      };
      const cfg = map[code];
      if (!window.erpForms?.[cfg.fn]) {
        setTcodeStatus(cfg.label + " IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen(cfg.mod + " · " + cfg.label, code);
      window.erpForms[cfg.fn]({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED " + cfg.mod + " · " + cfg.label, "success");
      if (input) input.value = code;
      return;
    }

    if (code === "TCM-01") {
      prepareWorkspaceModuleScreen("MASTER · TAX CLASSIFICATION (TCM-01)", "TCM-01");
      window.erpForms?.openTaxComplianceMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · TCM-01 TAX CLASSIFICATION", "success");
      if (input) input.value = "TCM-01";
      return;
    }

    if (code === "GL-01") {
      prepareWorkspaceModuleScreen("FINANCE · CHART OF ACCOUNTS (GL-01)", "GL-01");
      window.erpForms?.openGlMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED FINANCE · GL-01 CHART OF ACCOUNTS", "success");
      if (input) input.value = "GL-01";
      return;
    }

    if (code === "TAX-01") {
      prepareWorkspaceModuleScreen("MASTER · INCOME TAX CLASSIFICATION (TAX-01)", "TAX-01");
      window.erpForms?.openTaxMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · TAX-01 INCOME TAX CLASSIFICATION", "success");
      if (input) input.value = "TAX-01";
      return;
    }

    if (code === "GST-001") {
      prepareWorkspaceModuleScreen("MASTER · GST RATE CLASSIFICATION (EXCEL)", "GST-001");
      window.erpForms?.openGstMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · GST RATE CLASSIFICATION", "success");
      if (input) input.value = "GST-001";
      return;
    }

    if (code === "GST-REG") {
      prepareWorkspaceModuleScreen("TAX & REGULATORY · GST DISPLAY REGISTER (GST-REG)", "GST-REG");
      window.erpForms?.openGstDisplayRegister?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED TAX & REGULATORY · GST-REG DISPLAY REGISTER", "success");
      if (input) input.value = "GST-REG";
      return;
    }

    if (code === "VCH-PUR") {
      prepareWorkspaceModuleScreen("FINANCE · PURCHASE VOUCHER (VCH-PUR)", "VCH-PUR");
      window.erpForms?.openPurchaseVoucher?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED FINANCE · VCH-PUR PURCHASE VOUCHER", "success");
      if (input) input.value = "VCH-PUR";
      return;
    }

    if (code === "VCH-SAL") {
      prepareWorkspaceModuleScreen("FINANCE · SALES VOUCHER (VCH-SAL)", "VCH-SAL");
      window.erpForms?.openSalesVoucher?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED FINANCE · VCH-SAL SALES VOUCHER", "success");
      if (input) input.value = "VCH-SAL";
      return;
    }

    if (code === "CST-01") {
      prepareWorkspaceModuleScreen("MASTER · CUSTOMER MASTER", "CST-01");
      window.erpForms?.openCustomerMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · CST-01 CUSTOMER MASTER", "success");
      if (input) input.value = "CST-01";
      return;
    }

    if (code === "DEP-01") {
      prepareWorkspaceModuleScreen("MASTER · DEPARTMENT MASTER", "DEP-01");
      const opened = window.erpDepartmentMaster?.open?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      if (opened) {
        setTcodeStatus("OPENED MASTER · DEP-01 DEPARTMENT MASTER", "success");
        if (input) input.value = "DEP-01";
      } else {
        setTcodeStatus("DEP-01 COULD NOT OPEN — ACTIVE COMPANY OR WINDOW MANAGER IS MISSING", "error");
      }
      return;
    }

    if (code === "MRM-01") {
      prepareWorkspaceModuleScreen("MASTER · RELATIONSHIP MAP", "MRM-01");
      const opened = window.erpMasterRelMap?.open?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      if (opened) {
        setTcodeStatus("OPENED MASTER · MRM-01 RELATIONSHIP MAP", "success");
        if (input) input.value = "MRM-01";
      } else {
        setTcodeStatus("MRM-01 COULD NOT OPEN — ACTIVE COMPANY OR WINDOW MANAGER IS MISSING", "error");
      }
      return;
    }

    if (code === "DOC-01") {
      prepareWorkspaceModuleScreen("MASTER · FORM GUIDE & ANALYZER", "DOC-01");
      const opened = window.erpMasterGuide?.open?.("", { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      if (opened) {
        setTcodeStatus("OPENED MASTER · DOC-01 FORM GUIDE & ANALYZER", "success");
        if (input) input.value = "DOC-01";
      } else {
        setTcodeStatus("DOC-01 COULD NOT OPEN — ACTIVE COMPANY OR WINDOW MANAGER IS MISSING", "error");
      }
      return;
    }

    if (window.erpStdMasterSchemas?.BY_CODE?.[code]) {
      const sc = window.erpStdMasterSchemas.BY_CODE[code];
      prepareWorkspaceModuleScreen("MASTER · " + sc.title.toUpperCase(), code);
      const opened = window.erpStdMasters?.openByCode?.(code, { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      if (opened) {
        setTcodeStatus("OPENED MASTER · " + code + " " + sc.title.toUpperCase(), "success");
        if (input) input.value = code;
      } else {
        setTcodeStatus(code + " COULD NOT OPEN — ACTIVE COMPANY MISSING", "error");
      }
      return;
    }

    if (code === "EMP-01") {
      prepareWorkspaceModuleScreen("MASTER · EMPLOYEE MASTER", "EMP-01");
      window.erpForms?.openEmployeeMaster?.({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED MASTER · EMP-01 EMPLOYEE MASTER", "success");
      if (input) input.value = "EMP-01";
      return;
    }

    if (code === "BUD-01") {
      prepareWorkspaceModuleScreen("BUDGET & PERFORMANCE", "BUD-01");
      window.erpForms?.openModuleHome?.("BUD", { forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED BUD-01 · BUDGET & PERFORMANCE", "success");
      if (input) input.value = "BUD-01";
      return;
    }

    if (code === "ENQ-01") {
      prepareWorkspaceModuleScreen("OPS · ENQUIRY ENTRY (ENQ-01)", "ENQ-01");
      const wm = window.erpWindowManager;
      const host = wm?.mount?.("ENQ-01", { title: "Enquiry Entry (ENQ-01)", tcode: "ENQ-01", module: "OPS", fresh: true });
      if (host && typeof window.erpEnquiryModule === "function") {
        window.erpEnquiryModule({
          host,
          api: async (url, body, methodOverride) => {
            const m = String(methodOverride || (body !== undefined ? "POST" : "GET")).toUpperCase();
            const isGet = m === "GET" || m === "HEAD";
            const cid = document.documentElement.dataset.activeCompanyId || "";
            const headers = cid ? { "x-company-id": cid } : {};
            const opts = { method: m, credentials: "same-origin", cache: "no-store", headers };
            if (body !== undefined) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
            const ctrl = typeof AbortController === "function" ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), isGet ? 60000 : 45000) : null;
            if (ctrl) opts.signal = ctrl.signal;
            try {
              const r = await fetch(url, opts);
              const d = await r.json().catch(() => ({}));
              if (!r.ok || d?.success === false) throw new Error(d?.message || d?.error || `HTTP ${r.status}`);
              return d;
            } finally {
              if (timer) clearTimeout(timer);
            }
          },
          initialTab: "register"
        });
        setTcodeStatus("OPENED ENQ-01 · ENQUIRY ENTRY", "success");
        if (input) input.value = "ENQ-01";
      } else {
        setTcodeStatus("ENQ-01 MODULE UNAVAILABLE — REFRESH PAGE", "error");
      }
      return;
    }

    if (["QTN-01", "IND-01", "LR-01", "TRP-01", "POD-01", "INV-01", "SET-01"].includes(code)) {
      prepareWorkspaceModuleScreen(`ORDER-TO-CASH · ${code}`, code);
      const ok = window.erpTransportOtc?.mount?.(code);
      if (ok) {
        setTcodeStatus(`OPENED ${code}`, "success");
        if (input) input.value = code;
      } else {
        setTcodeStatus(`${code} COULD NOT OPEN`, "error");
      }
      return;
    }

    if (code === "RPT-01") {
      if (!window.erpForms?.openReportWorkspace) {
        setTcodeStatus("REPORTS WORKSPACE IS LOADING...", "error");
        return;
      }
      prepareWorkspaceModuleScreen("REPORT", "RPT-01");
      window.erpForms.openReportWorkspace({ forceSameTab: true, inSplit: Boolean(opts.inSplit) });
      setTcodeStatus("OPENED RPT-01 · SUMMARY REPORTS & KPIS", "success");
      if (input) input.value = "RPT-01";
    }
  }

  window.erpTcodeRouter = { open: openTcode, normalize: normalizeTcode, openPalette, directory: TCODE_DIRECTORY, getAllEntries: getAllTcodeEntries, isValid: isValidTcode };

  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("globalTcodeBar");
    const input = document.getElementById("globalTcodeInput");
    if (form && input) {
      const suggestionList = document.getElementById("globalTcodeList");
      input.addEventListener("input", () => {
        if (!suggestionList) return;
        const matches = searchTcodeItems(input.value).slice(0, 8);
        suggestionList.replaceChildren();
        matches.forEach(({item}) => {
          const option = document.createElement("option");
          option.value = item.code;
          option.label = item.title + " — " + item.desc;
          suggestionList.appendChild(option);
        });
      });
      form.addEventListener("submit", e => {
        e.preventDefault();
        const query = input.value.trim();
        const direct = normalizeTcode(query);
        const directValid = isValidTcode(direct);
        const best = searchTcodeItems(query)[0]?.item;
        if (directValid) openTcode(direct);
        else if (best) openTcode(best.code);
        else setTcodeStatus("NO MATCHING T-CODE FOUND", "error");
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

// ======================================
// SHARED SVG SYMBOL ICONS, HOVER COMMENTS & SCREENSHOT FAB
// ======================================
(function initHoverTooltipsAndScreenshot() {
  const ICONS = {
    back: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>',
    list: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    cancel: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    reset: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M16 16h5v5"/></svg>',
    save: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    tcode: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/></svg>',
    doc: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    edit: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>',
    select: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>',
    switchCo: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    key: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
    phone: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.8L7.7 9.5a16 16 0 0 0 6.8 6.8l1.3-1.3a2 2 0 0 1 1.8-.6l2.7.5a2 2 0 0 1 1.7 2z"/></svg>',
    mapPin: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m1 0v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6h10z"/></svg>',
    camera: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
  };

  window.erpIcons = ICONS;
  window.erpSetBtn = function (el, iconKey, label, tip) {
    if (!el) return;
    const svg = ICONS[iconKey] || "";
    if (label) {
      el.innerHTML = `${svg}<span>${label}</span>`;
    } else {
      el.innerHTML = svg;
    }
    if (tip) {
      el.dataset.tip = tip;
      el.setAttribute("aria-label", tip);
    }
  };

  const TOOLTIP_BY_ID = {
    gatewayAdminBtn: "Open System Administration console for users, roles & security",
    gatewayCreateBtn: "Register a new company profile in RAJA ERP",
    gatewaySelectBtn: "Login and open an existing company workspace",
    previewDemoBtn: "Enter instant Preview Demo Mode with sample company & ERP data",
    erpLoginBtn: "Verify credentials and sign in to the ERP",
    loginBackBtn: "Return to the Company Gateway screen",
    backToGatewayBtn: "Sign out and return to Company Gateway",
    startButton: "Open the Company Registration form (CMP-01)",
    viewCompaniesBtn: "Refresh the registered companies table",
    saveCompanyBtn: "Save company registration / updates to database",
    cancelCompanyFormBtn: "Cancel & return to Company Register",
    resetCompanyFormBtn: "Reset unsaved changes in Company form",
    backFromCompanyEditBtn: "Back to Company Register",
    closeCompanyDetailsBtn: "Close preview & return to Company Register",
    changeCompanyBtn: "Switch to a different company or return to Gateway",
    applyPeriodBtn: "Lock selected Financial Year & Period and open Module Explorer",
    resetPeriodBtn: "Reset Financial Period filters",
    backToCompanySelection: "Back to Company Selection",
    backToFinancialPeriod: "Back to Financial Period Control",
    erpBackToModules: "Back to Module Explorer (01–09)",
    erpBackHistoryBtn: "Return to previous visited screen (Alt+Left)",
    erpReturnToWorkspace: "Return to previous workspace screen",
    globalTcodeGo: "Run T-Code command (e.g. LDM-01, BRN-01, CMP-01, RPT-01)",
    efBranchNew: "Create a new Branch location (BRN-01)",
    efBranchRefresh: "Reload Branch Register from server",
    efBranchSave: "Save branch details & user assignments",
    efBranchReset: "Reset branch fields to last saved state",
    efBranchCancel: "Discard edits & return to Branch Register",
    efBackToBranchRegister: "Back to Branch Register list",
    efBackToMaster: "Exit Branch Master & go back",
    efBranchTcodeJump: "Quick jump to any form via T-Code (Ctrl+K)",
    efChangeSelectedCompany: "Switch active company",
    efBranchAssignSave: "Save selected user access permissions for this branch",
    efCrmTcodeJump: "Quick jump to any form via T-Code (Ctrl+K)",
    efOpsTcodeJump: "Quick jump to any form via T-Code (Ctrl+K)",
    crmAddFollowupBtn: "Log a customer call, follow-up reminder or feedback note",
    crmGoReportBtn: "Open 06 · REPORT (RPT-01) for summary calculations, funnel KPIs & analytics",
    rptRefreshBtn: "Recalculate all KPIs & analytics from live ERP records",
    rptExportCsvBtn: "Download summary analytics report as CSV",
    erpSplitToggleBtn: "Toggle Side-by-Side Split-Screen for 2 open windows",
    erpPopoutTabBtn: "Open active screen in a separate browser window/tab",
    erpWinTcodeBtn: "Open another module or T-Code tab without closing current work (Ctrl+K)",
    erpReturnToOpenWinsBtn: "Resume your already-open ERP tabs without losing unsaved work",
    explorerTcodeJump: "Quick jump to any form via T-Code (Ctrl+K)",
    erpScreenshotBtn: "Capture & download a PNG screenshot of this screen"
  };

  function inferButtonTip(el) {
    if (!el) return "";
    if (el.dataset.tip) return el.dataset.tip;
    if (el.id && TOOLTIP_BY_ID[el.id]) return TOOLTIP_BY_ID[el.id];
    if (el.dataset.tcode) return `Quick jump directly to ${el.dataset.tcode}`;
    if (el.dataset.cstAction === "view") return "View customer profile (Read-Only)";
    if (el.dataset.cstAction === "edit") return "Edit customer KYC, addresses & credit terms";
    if (el.dataset.cstAction === "agreement") return "Preview & print A4 Credit Facility Agreement";
    if (el.dataset.enqAction === "view") return "View enquiry summary (Read-Only)";
    if (el.dataset.enqAction === "edit") return "Edit enquiry cargo, fleet & route details";
    if (el.dataset.actionCode === "MST-BRANCH-SELECT-004") return "Set this branch as active working branch";
    if (el.dataset.actionCode === "MST-BRANCH-VIEW-003") return "View branch details (Read-Only)";
    if (el.dataset.actionCode === "MST-BRANCH-EDIT-002") return "Edit branch profile, address & user access";
    if (el.dataset.securityAction === "ASSIGN") return "Manage user access rights for this branch";
    if (el.classList.contains("ef-tab-prev-btn")) return "Go to previous tab";
    if (el.classList.contains("ef-tab-next-btn")) return "Go to next tab";
    if (el.classList.contains("ef-unlock-tab-btn")) return "Unlock verified tab to edit fields";
    if (el.classList.contains("tcode-chip")) return `Open ${el.textContent.trim()} screen immediately`;
    if (el.classList.contains("company-view-action")) return "View complete company registration profile";
    if (el.classList.contains("company-edit-action")) return "Edit company identity, tax & address details";
    if (el.classList.contains("company-select-action")) return "Open this company workspace";
    if (el.dataset.moduleCode) {
      const m = el.querySelector("strong")?.textContent || el.dataset.moduleCode;
      return `Open ${m} module workspace`;
    }
    if (el.dataset.cstTab || el.dataset.enqTab || el.dataset.branchTab) {
      return `Switch to ${el.textContent.replace("🔒", "").trim()}`;
    }
    const titleAttr = el.getAttribute("title");
    if (titleAttr) {
      el.dataset.tip = titleAttr;
      el.removeAttribute("title");
      return titleAttr;
    }
    return "";
  }

  let tipEl = null;
  let activeTarget = null;

  function ensureTipEl() {
    if (tipEl) return tipEl;
    tipEl = document.createElement("div");
    tipEl.id = "erpHoverTip";
    tipEl.className = "erp-hover-tip";
    tipEl.setAttribute("role", "tooltip");
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
    return tipEl;
  }

  function showTip(target, text) {
    if (!text) return;
    const tip = ensureTipEl();
    tip.textContent = text;
    tip.hidden = false;
    tip.classList.remove("is-below");

    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const margin = 10;
    let top = rect.top - tipRect.height - margin;
    let below = false;
    if (top < 8) {
      top = rect.bottom + margin;
      below = true;
    }
    const targetCenterX = rect.left + rect.width / 2;
    let left = targetCenterX - tipRect.width / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - tipRect.width - 14));
    const arrowX = Math.max(12, Math.min(tipRect.width - 12, targetCenterX - left));
    tip.classList.toggle("is-below", below);
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.setProperty("--tip-arrow-x", `${Math.round(arrowX)}px`);
  }

  function hideTip() {
    if (tipEl) tipEl.hidden = true;
    activeTarget = null;
  }

  const onHoverOrFocus = e => {
    const target = e.target.closest?.("button, [data-tip], .erp-module-card");
    if (!target || target === activeTarget) return;
    if (target.hasAttribute("title") && !target.dataset.tip) {
      target.dataset.tip = target.getAttribute("title") || "";
      target.removeAttribute("title");
    }
    const text = inferButtonTip(target);
    if (!text) { hideTip(); return; }
    activeTarget = target;
    showTip(target, text);
  };

  document.addEventListener("mouseover", onHoverOrFocus);
  document.addEventListener("focusin", onHoverOrFocus);

  document.addEventListener("mouseout", e => {
    if (!activeTarget) return;
    const rel = e.relatedTarget?.closest?.("button, [data-tip], .erp-module-card");
    if (rel !== activeTarget) hideTip();
  });
  document.addEventListener("focusout", () => hideTip());

  document.addEventListener("mousedown", hideTip);
  document.addEventListener("scroll", hideTip, true);

  function findActiveCaptureRoot() {
    const dlg = document.querySelector("dialog[open]");
    if (dlg) return dlg;
    const compFs = document.getElementById("companyCreationPanel");
    if (compFs && !compFs.hidden && compFs.classList.contains("company-form-fullscreen")) return compFs;
    const modScreen = document.getElementById("erpModuleScreen");
    if (modScreen && !modScreen.hidden) {
      const focusedPane = modScreen.querySelector(".erp-win-pane.is-focused");
      const vp = modScreen.querySelector("#erpWinViewport");
      if (vp && vp.classList.contains("is-split")) return modScreen;
      if (focusedPane && !focusedPane.hidden) return focusedPane;
      return modScreen;
    }
    const expFrame = document.getElementById("erpExplorerFrame");
    const modWs = document.getElementById("erpModuleWorkspace");
    if (modWs && !modWs.hidden) return expFrame && !expFrame.hidden ? expFrame : modWs;
    const period = document.getElementById("financialPeriodScreen");
    if (period && !period.hidden) return period;
    const compPanel = document.getElementById("companyAccessPanel");
    if (compPanel && !compPanel.hidden) return compPanel;
    const login = document.getElementById("erpLoginPanel");
    if (login && !login.hidden) return login;
    const gw = document.getElementById("erpGateway");
    if (gw && !gw.hidden) return gw;
    return document.body;
  }

  function collectCleanCss() {
    let css = "";
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const rules = sheet.cssRules;
        if (!rules) continue;
        for (const r of Array.from(rules)) {
          if (r.type === CSSRule.IMPORT_RULE || r.type === CSSRule.FONT_FACE_RULE) continue;
          let text = r.cssText || "";
          if (!text) continue;
          text = text.replace(/url\(\s*(['"]?)(?!data:)[^)]+\1\s*\)/gi, "none");
          css += text + "\n";
        }
      } catch {}
    }
    return css.replace(/\]\]>/g, "] ]>");
  }

  function syncCloneForSvg(origRoot, cloneRoot) {
    const origInputs = origRoot.querySelectorAll("input, select, textarea");
    const cloneInputs = cloneRoot.querySelectorAll("input, select, textarea");
    origInputs.forEach((src, i) => {
      const dst = cloneInputs[i];
      if (!dst) return;
      if (src.tagName === "SELECT") {
        Array.from(dst.options || []).forEach((opt, idx) => {
          opt.selected = src.selectedIndex === idx;
          if (opt.selected) opt.setAttribute("selected", "selected");
          else opt.removeAttribute("selected");
        });
      } else if (src.type === "checkbox" || src.type === "radio") {
        if (src.checked) dst.setAttribute("checked", "checked");
        else dst.removeAttribute("checked");
      } else if (src.tagName === "TEXTAREA") {
        dst.textContent = src.value || "";
      } else {
        dst.setAttribute("value", src.value || "");
      }
    });
    cloneRoot.querySelectorAll("img").forEach(img => {
      const s = img.getAttribute("src") || "";
      if (s && !s.startsWith("data:")) img.removeAttribute("src");
    });
  }

  async function renderViaNativeSvgCanvas(target) {
    const rect = target.getBoundingClientRect();
    const w = Math.max(800, Math.min(1920, Math.round(Math.max(rect.width || 0, target.scrollWidth || 0) || window.innerWidth)));
    const h = Math.max(520, Math.min(2800, Math.round(Math.max(target.scrollHeight || 0, rect.height || 0) || window.innerHeight)));

    const clone = target.cloneNode(true);
    syncCloneForSvg(target, clone);
    clone.querySelectorAll("#erpScreenshotBtn, #erpHoverTip, #erpShotToast, [hidden]").forEach(n => n.remove());

    const wrap = document.createElement("div");
    wrap.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    wrap.style.cssText = `width:${w}px;min-height:${h}px;background:#edf3fa;overflow:hidden;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;`;
    if (target === document.body) {
      Array.from(clone.childNodes).forEach(ch => wrap.appendChild(ch));
    } else {
      clone.style.position = "static";
      clone.style.width = "100%";
      clone.style.height = "auto";
      clone.style.maxHeight = "none";
      clone.style.inset = "auto";
      clone.style.margin = "0";
      wrap.appendChild(clone);
    }

    const cssText = collectCleanCss();
    const xhtml = new XMLSerializer().serializeToString(wrap);
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><style><![CDATA[\n${cssText}\n]]></style><foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject></svg>`;
    const svgUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgMarkup);

    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("SVG render unavailable"));
      img.src = svgUrl;
    });

    const scale = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#edf3fa";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    // Test canvas readability in case browser tainted it
    canvas.toDataURL("image/png");
    return canvas;
  }

  function renderViaPureDomCanvas(target) {
    const base = target.getBoundingClientRect();
    const w = Math.max(600, Math.round(base.width || window.innerWidth));
    const h = Math.max(400, Math.round(base.height || window.innerHeight));
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#edf3fa";
    ctx.fillRect(0, 0, w, h);

    const drawRounded = (x, y, rw, rh, r) => {
      const rad = Math.min(r, rw / 2, rh / 2);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, rw, rh, rad);
      else ctx.rect(x, y, rw, rh);
    };

    const nodes = [target, ...target.querySelectorAll("*")];
    for (const node of nodes) {
      if (node.id === "erpScreenshotBtn" || node.id === "erpHoverTip" || node.id === "erpShotToast") continue;
      if (node.hidden) continue;
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const r = node.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const x = r.left - base.left;
      const y = r.top - base.top;
      if (x > w || y > h || x + r.width < 0 || y + r.height < 0) continue;

      const rad = parseFloat(cs.borderTopLeftRadius) || 0;
      const bg = cs.backgroundColor;
      if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") {
        ctx.fillStyle = bg;
        drawRounded(x, y, r.width, r.height, rad);
        ctx.fill();
      }
      const bw = parseFloat(cs.borderTopWidth) || 0;
      if (bw > 0 && cs.borderTopStyle !== "none") {
        ctx.strokeStyle = cs.borderTopColor || "#cbd5e1";
        ctx.lineWidth = Math.min(3, bw);
        drawRounded(x, y, r.width, r.height, rad);
        ctx.stroke();
      }

      if (node.tagName === "INPUT" || node.tagName === "SELECT" || node.tagName === "TEXTAREA") {
        let val = "";
        if (node.tagName === "SELECT") val = node.selectedOptions?.[0]?.textContent || "";
        else if (node.type === "checkbox") val = node.checked ? "☑" : "☐";
        else val = node.value || node.placeholder || "";
        if (val) {
          ctx.fillStyle = node.value ? (cs.color || "#152c49") : "#94a3b8";
          ctx.font = `${cs.fontWeight || 500} ${cs.fontSize || "12px"} ${cs.fontFamily || "Arial,sans-serif"}`;
          ctx.textBaseline = "middle";
          ctx.fillText(val.trim().slice(0, 80), x + 8, y + r.height / 2, Math.max(20, r.width - 14));
        }
        continue;
      }

      for (const ch of node.childNodes) {
        if (ch.nodeType !== 3) continue;
        const txt = ch.textContent.replace(/\s+/g, " ").trim();
        if (!txt) continue;
        const range = document.createRange();
        range.selectNodeContents(ch);
        const tr = range.getBoundingClientRect();
        if (!tr.width || !tr.height) continue;
        ctx.fillStyle = cs.color || "#152c49";
        ctx.font = `${cs.fontWeight || 500} ${cs.fontSize || "12px"} ${cs.fontFamily || "Arial,sans-serif"}`;
        ctx.textBaseline = "top";
        ctx.fillText(txt, tr.left - base.left, tr.top - base.top, Math.max(20, r.width));
      }
    }
    return canvas;
  }

  function showShotToast(msg, isErr = false) {
    let toast = document.getElementById("erpShotToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "erpShotToast";
      toast.className = "erp-shot-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.toggle("is-error", isErr);
    toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toast.hidden = true; }, 3200);
  }

  async function captureCurrentScreen() {
    const btn = document.getElementById("erpScreenshotBtn");
    const tip = document.getElementById("erpHoverTip");
    if (tip) tip.hidden = true;
    if (btn) btn.style.visibility = "hidden";

    try {
      if (document.fonts?.ready) {
        try { await document.fonts.ready; } catch {}
      }

      const target = findActiveCaptureRoot();
      let canvas;
      try {
        canvas = await renderViaNativeSvgCanvas(target);
      } catch {
        canvas = renderViaPureDomCanvas(target);
      }

      const code = (document.documentElement.dataset.activeScreenCode || target.dataset?.formCode || target.dataset?.screenCode || "SCREEN").replace(/[^A-Za-z0-9_-]/g, "");
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const filename = `RAJA-ERP-${code}-${stamp}.png`;

      await new Promise(resolve => {
        if (canvas.toBlob) {
          canvas.toBlob(blob => {
            const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL("image/png");
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            if (blob) setTimeout(() => URL.revokeObjectURL(url), 1500);
            resolve();
          }, "image/png");
        } else {
          const a = document.createElement("a");
          a.href = canvas.toDataURL("image/png");
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          resolve();
        }
      });
      showShotToast(`PNG screenshot saved: ${filename}`);
    } catch (err) {
      showShotToast(err?.message || "Unable to export PNG screenshot on this screen", true);
    } finally {
      if (btn) btn.style.visibility = "";
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.getElementById("erpScreenshotBtn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "erpScreenshotBtn";
    btn.className = "erp-screenshot-fab no-print";
    btn.setAttribute("aria-label", "Take Screenshot of Current Screen");
    btn.dataset.tip = "Capture & download a PNG screenshot of this screen";
    btn.innerHTML = ICONS.camera;
    btn.addEventListener("click", captureCurrentScreen);
    document.body.appendChild(btn);
  });
})();

/* ============================================================
   GLOBAL FORM ACCESSIBILITY NORMALIZER (Zero DevTools Issues)
   Ensures every visible input/select/textarea has a unique id,
   non-empty name, and proper <label for> or aria-label.
   ============================================================ */
(function () {
  "use strict";
  let autoSeq = 1;
  let normalizing = false;
  let scheduled = false;
  const FIELD_WRAPPER_SEL = ".field, .form-group, .erp-field, .vx-field, .smx-field, .vm2-field, .mqc-field, .mg-field, .otc-field, .dep-field, .emp-field, .gst-field, .tax-field, .gl-field, td, th";
  const CONTROL_SEL = "input:not([type='hidden']):not([type='button']):not([type='submit']):not([type='reset']), select, textarea";

  function slugify(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "field";
  }

  function makeUniqueId(hint, seen) {
    const base = `erp_f_${slugify(hint)}`;
    let candidate = `${base}_${autoSeq++}`;
    while (seen.has(candidate) || document.getElementById(candidate)) {
      candidate = `${base}_${autoSeq++}`;
    }
    seen.add(candidate);
    return candidate;
  }

  function normalizeFormAccessibility(root = document) {
    if (normalizing || !root || !root.querySelectorAll) return 0;
    normalizing = true;
    let fixed = 0;
    try {
      const seenIds = new Set();
      const dupLabelsByFor = new Map();

      // Track all existing IDs in document first to detect duplicates safely
      document.querySelectorAll("[id]").forEach((node) => {
        if (!node.id) return;
        if (seenIds.has(node.id)) return;
        seenIds.add(node.id);
      });

      // Track first occurrence of each id among form controls
      const claimedControlIds = new Set();
      const scopeControls = root.querySelectorAll(CONTROL_SEL);

      // Index labels within the scope (or full document when root === document)
      const labelByFor = new Map();
      const allLabels = root.querySelectorAll("label[for]");
      allLabels.forEach((lbl) => {
        const key = lbl.getAttribute("for");
        if (!key) return;
        if (!labelByFor.has(key)) labelByFor.set(key, []);
        labelByFor.get(key).push(lbl);
      });

      scopeControls.forEach((el) => {
        if (el.disabled && el.getAttribute("aria-hidden") === "true") return;

        // 1. Ensure unique deterministic id
        const origId = (el.getAttribute("id") || "").trim();
        let id = origId;
        if (!id || claimedControlIds.has(id)) {
          const hint = el.getAttribute("data-field")
            || el.getAttribute("data-key")
            || el.getAttribute("name")
            || el.getAttribute("placeholder")
            || origId
            || el.tagName.toLowerCase();
          id = makeUniqueId(hint, seenIds);
          if (origId && !dupLabelsByFor.has(origId)) {
            dupLabelsByFor.set(origId, el);
          }
          el.id = id;
          fixed++;
        }
        claimedControlIds.add(id);

        // 2. Ensure non-empty name
        if (!String(el.getAttribute("name") || "").trim()) {
          const fallbackName = el.getAttribute("data-field")
            || el.getAttribute("data-key")
            || el.id;
          if (fallbackName) {
            el.setAttribute("name", fallbackName);
            fixed++;
          }
        }

        // 3. Ensure associated <label for="..."> or aria-label
        if (el.closest("label")) return;
        const matchedLabels = labelByFor.get(el.id);
        if (matchedLabels && matchedLabels.length > 0) return;
        if (el.id && document.querySelector(`label[for="${CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\"')}"]`)) {
          return;
        }

        const wrap = el.closest(FIELD_WRAPPER_SEL) || el.parentElement;
        let bound = false;
        if (wrap) {
          const labelsInWrap = wrap.querySelectorAll("label");
          for (const lbl of labelsInWrap) {
            if (lbl.classList.contains("vm2-btn")) continue;
            const existingFor = (lbl.getAttribute("for") || "").trim();
            if (!existingFor) {
              lbl.htmlFor = el.id;
              if (!labelByFor.has(el.id)) labelByFor.set(el.id, []);
              labelByFor.get(el.id).push(lbl);
              bound = true;
              fixed++;
              break;
            }
            const target = document.getElementById(existingFor);
            if (!target || (origId && existingFor === origId && target !== el)) {
              lbl.htmlFor = el.id;
              if (!labelByFor.has(el.id)) labelByFor.set(el.id, []);
              labelByFor.get(el.id).push(lbl);
              bound = true;
              fixed++;
              break;
            }
          }
        }

        if (!bound && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")) {
          const labelText = (
            el.getAttribute("placeholder")
            || el.getAttribute("title")
            || el.getAttribute("data-label")
            || el.getAttribute("data-field")
            || el.getAttribute("data-key")
            || el.getAttribute("name")
            || el.id
          ).trim();
          if (labelText) {
            el.setAttribute("aria-label", labelText);
            fixed++;
          }
        }
      });

      // Re-point any orphan <label for="staleId"> inside root whose wrapper has a control
      allLabels.forEach((lbl) => {
        const targetId = (lbl.getAttribute("for") || "").trim();
        if (!targetId) return;
        const targetEl = document.getElementById(targetId);
        if (targetEl) return;
        const wrap = lbl.closest(FIELD_WRAPPER_SEL) || lbl.parentElement;
        const ctrl = wrap ? wrap.querySelector(CONTROL_SEL) : null;
        if (ctrl && ctrl.id) {
          lbl.htmlFor = ctrl.id;
          fixed++;
        }
      });
    } catch (_) {
      // Never break UI rendering
    } finally {
      normalizing = false;
    }
    return fixed;
  }

  function scheduleNormalize() {
    if (scheduled || normalizing) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      normalizeFormAccessibility(document);
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => setTimeout(run, 40));
    } else {
      setTimeout(run, 80);
    }
  }

  window.erpNormalizeFormAccessibility = normalizeFormAccessibility;

  const boot = () => {
    normalizeFormAccessibility(document);
    if (typeof MutationObserver !== "function" || !document.body) return;
    const obs = new MutationObserver((mutations) => {
      if (normalizing) return;
      for (let i = 0; i < mutations.length; i++) {
        if (mutations[i].addedNodes && mutations[i].addedNodes.length > 0) {
          scheduleNormalize();
          break;
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
