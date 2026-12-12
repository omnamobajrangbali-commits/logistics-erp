"use strict";
const $ = id => document.getElementById(id);
let data = { users:[], companies:[], access:[], currentUserId:null };
let selectedUser = null, assigned = new Set(), busy = false;

function message(id, text, kind="") {
    const node=$(id); node.textContent=text; node.className="message "+kind;
}
async function api(url, body) {
    const response = await fetch(url, body === undefined ? {cache:"no-store"} : {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), cache:"no-store"
    });
    let result;
try {
    result = await response.json();
} catch {
    throw Object.assign(
        new Error("SERVER ERROR: HTTP " + response.status + " | " + url),
        { status: response.status }
    );
}    if (!response.ok || !result.success) throw Object.assign(new Error(result.message || "REQUEST FAILED"),{status:response.status});
    return result;
}
function showLogin(text="") {
    data={users:[],companies:[],access:[],currentUserId:null};
    resetEditor();
    $("adminPanel").hidden=true; $("startupMessage").hidden=true; $("adminLogin").hidden=false;
    $("loginForm").reset(); message("loginMessage",text,text?"error":"");
    $("otpEntry").hidden=true; $("sendAdminOtp").hidden=false; $("sendAdminOtp").disabled=false;
    $("verifyAdminOtp").disabled=false; $("resendAdminOtp").disabled=false;
    $("adminOtp").value="";
    $("sendAdminOtp").focus();
}
function renderUsers() {
    const needle=$("searchUsers").value.trim().toLowerCase(), list=$("userList");
    list.replaceChildren(); $("userCount").textContent=String(data.users.length);
    const users=data.users.filter(u=>(u.full_name+" "+u.username).toLowerCase().includes(needle));
    for (const u of users) {
        const b=document.createElement("button"); b.type="button"; b.className="user-row"+(selectedUser?.user_id===u.user_id?" selected":"");
        b.textContent=u.full_name;
        const meta=document.createElement("small");
        const n=data.access.filter(a=>a.user_id===u.user_id).length;
        meta.textContent=u.username+" · "+(u.is_super_admin?"SYSTEM ADMIN · ":"")+(u.is_active?"ACTIVE":"INACTIVE")+" · "+n+" COMPANY ACCESS";
        b.append(meta); b.disabled=busy; b.addEventListener("click",()=>editUser(u.user_id)); list.append(b);
    }
    if (!users.length) { const p=document.createElement("div");p.className="empty";p.textContent="No matching users.";list.append(p); }
}
function renderCompanies() {
    const needle=$("searchCompanies").value.trim().toLowerCase(), list=$("companyList"); list.replaceChildren();
    const companies=data.companies.filter(c=>c.company_legal_name.toLowerCase().includes(needle));
    for (const c of companies) {
        const label=document.createElement("label"), check=document.createElement("input");
        check.type="checkbox"; check.checked=assigned.has(Number(c.company_id)); check.disabled=busy||Boolean(selectedUser?.is_super_admin && selectedUser.user_id!==data.currentUserId);
        check.addEventListener("change",()=>{const cid=Number(c.company_id); if(check.checked)assigned.add(cid);else assigned.delete(cid);});
        label.append(check,document.createTextNode(c.company_legal_name)); list.append(label);
    }
    if (!companies.length) { const p=document.createElement("div");p.className="empty";p.textContent="No matching companies.";list.append(p); }
}
function updateControls() {
    const root=Boolean(selectedUser?.is_super_admin), protectedOther=root&&selectedUser.user_id!==data.currentUserId;
    $("fullName").disabled=busy||protectedOther; $("username").disabled=busy||root;
    $("isActive").disabled=busy||root; $("canCreate").disabled=busy||root;
    $("newPassword").disabled=busy||protectedOther; $("confirmPassword").disabled=busy||protectedOther;
    $("saveUser").disabled=busy||protectedOther; $("newUser").disabled=busy; $("cancelEdit").disabled=busy;
    $("refreshButton").disabled=busy; $("logoutButton").disabled=busy;
    renderUsers(); renderCompanies();
}
function resetEditor() {
    selectedUser=null; assigned=new Set(); $("userForm").reset(); $("searchCompanies").value="";
    $("isActive").checked=true; $("canCreate").checked=false;
    $("formTitle").textContent="CREATE USER"; $("passwordLabel").textContent="PASSWORD *";
    $("newPassword").required=true; $("confirmPassword").required=true;
    $("passwordHint").textContent="Minimum 12 characters."; $("saveUser").textContent="SAVE USER";
    message("saveMessage",""); updateControls();
}
function editUser(id) {
    const u=data.users.find(x=>x.user_id===id); if(!u)return;
    selectedUser=u; assigned=new Set(data.access.filter(a=>a.user_id===id).map(a=>Number(a.company_id)));
    $("fullName").value=u.full_name; $("username").value=u.username;
    $("isActive").checked=u.is_active; $("canCreate").checked=u.is_super_admin||u.can_create_company;
    $("newPassword").value=""; $("confirmPassword").value=""; $("newPassword").required=false; $("confirmPassword").required=false;
    $("searchCompanies").value=""; $("formTitle").textContent=u.is_super_admin?"SYSTEM ADMINISTRATOR ACCOUNT":"EDIT USER";
    $("passwordLabel").textContent="NEW PASSWORD (OPTIONAL)";
    $("passwordHint").textContent="Leave blank to retain current password. Enter a new password to reset it.";
    $("saveUser").textContent="UPDATE USER"; message("saveMessage",""); updateControls();
}
async function loadUsers() {
    data=await api("/api/admin/users");
    const actor=data.users.find(u=>u.user_id===data.currentUserId);
    $("adminName").textContent=actor?actor.full_name+" | SYSTEM ADMINISTRATOR":"SYSTEM ADMINISTRATOR";
    $("startupMessage").hidden=true; $("adminLogin").hidden=true; $("adminPanel").hidden=false;
    resetEditor();
}
async function sendAdminOtp() {
    $("sendAdminOtp").disabled=true;
    $("resendAdminOtp").disabled=true;
    message("loginMessage","SENDING OTP...");
    try {
        const result=await api("/api/auth/admin-email-otp/send",{});
        $("otpEntry").hidden=false;
        $("sendAdminOtp").hidden=true;
        $("adminOtp").value="";
        message("loginMessage",result.message+" "+result.emailMasked,"success");
        $("adminOtp").focus();
    } catch(err) {
        message("loginMessage",err.message,"error");
    } finally {
        $("sendAdminOtp").disabled=false;
        $("resendAdminOtp").disabled=false;
    }
}
$("sendAdminOtp").addEventListener("click",sendAdminOtp);
$("resendAdminOtp").addEventListener("click",sendAdminOtp);
$("verifyAdminOtp").addEventListener("click",async()=>{
    const otp=$("adminOtp").value.trim();
    if(!/^[0-9]{6}$/.test(otp)){message("loginMessage","ENTER THE 6-DIGIT OTP.","error");return;}
    $("verifyAdminOtp").disabled=true;
    $("resendAdminOtp").disabled=true;
    message("loginMessage","VERIFYING OTP...");
    try {
        await api("/api/auth/admin-email-otp/verify",{otp});
        $("loginForm").reset();
        await loadUsers();
    } catch(err) {
        message("loginMessage",err.message,"error");
    } finally {
        $("verifyAdminOtp").disabled=false;
        $("resendAdminOtp").disabled=false;
    }
});
$("searchUsers").addEventListener("input",renderUsers);
$("searchCompanies").addEventListener("input",renderCompanies);
$("newUser").addEventListener("click",resetEditor);
$("cancelEdit").addEventListener("click",resetEditor);
$("refreshButton").addEventListener("click",async()=>{
    if(busy)return; busy=true;updateControls();
    try { await loadUsers(); } catch(err) { if([401,403].includes(err.status))showLogin("Please authorize again.");else message("saveMessage",err.message,"error"); }
    finally {busy=false;updateControls();}
});
$("userForm").addEventListener("submit",async e=>{
    e.preventDefault();if(busy)return;
    const password=$("newPassword").value;
    if(password!==$("confirmPassword").value){message("saveMessage","PASSWORDS DO NOT MATCH","error");return;}
    const payload={userId:selectedUser?.user_id??null,fullName:$("fullName").value,username:$("username").value,
        password,isActive:$("isActive").checked,canCreateCompany:$("canCreate").checked,companyIds:[...assigned]};
    busy=true;updateControls();message("saveMessage","SAVING...");
    try {
        const result=await api("/api/admin/users/save",payload);
        $("newPassword").value="";$("confirmPassword").value="";
        if(result.reLogin){showLogin("Password updated. Log in with the new password.");return;}
        try {await loadUsers();editUser(result.userId);message("saveMessage",result.message,"success");}
        catch(err){if([401,403].includes(err.status))showLogin("User saved. Please authorize again.");else message("saveMessage","USER SAVED. REFRESH TO RELOAD THE LIST.","success");}
    } catch(err) {if([401,403].includes(err.status)&&err.message==="ADMINISTRATION ACCESS DENIED")showLogin("Please authorize again.");else if(err.status===401)showLogin("Please authorize again.");else message("saveMessage",err.message,"error");}
    finally {busy=false;updateControls();}
});
async function logout(home=false) {
    if(busy)return;busy=true;updateControls();
    try {await api("/api/auth/logout",{}); if(home){location.assign("/");return;}showLogin();}
    catch(err){message($("adminPanel").hidden?"loginMessage":"saveMessage",err.message,"error");}
    finally{busy=false;updateControls();}
}
$("logoutButton").addEventListener("click",()=>logout());
$("adminBackGateway").addEventListener("click",()=>logout(true));
$("loginBackGateway").addEventListener("click",event=>{event.preventDefault();location.assign("/");});
$("backHome").addEventListener("click",e=>{e.preventDefault();logout(true);});

/* ADMINISTRATION: SEPARATE SCREEN NAVIGATION */
(() => {
    const screens = {
        users: {
            node: $("adminUsersScreen"),
            title: "ADMINISTRATION / USER & COMPANY MANAGEMENT",
            subtitle: "Manage registered users and company access"
        },
        security: {
            node: $("authorizationSection"),
            title: "ADMINISTRATION / SECURITY & PERMISSIONS",
            subtitle: "Control user roles, screen access and permissions"
        },
        tcodes: {
            node: $("tcodeMasterSection"),
            title: "ADMINISTRATION / T-CODE MASTER",
            subtitle: "Register and maintain transaction codes"
        }
    };

    const caption = $("adminScreenCaption");
    const navButtons = [...document.querySelectorAll("[data-admin-screen]")];

    function openAdminScreen(key) {
        if (!screens[key]) return;
        for (const [name, screen] of Object.entries(screens)) {
            if (screen.node) screen.node.hidden = name !== key;
        }
        navButtons.forEach(button => {
            const active = button.dataset.adminScreen === key;
            button.classList.toggle("active", active);
            button.setAttribute("aria-current", active ? "page" : "false");
        });
        if (caption) {
            caption.replaceChildren();
            const title = document.createElement("span");
            title.textContent = screens[key].title;
            const subtitle = document.createElement("small");
            subtitle.textContent = screens[key].subtitle;
            caption.append(title, subtitle);
        }
        window.scrollTo({top: 0, behavior: "smooth"});
    }

    navButtons.forEach(button => {
        button.addEventListener("click", () => openAdminScreen(button.dataset.adminScreen));
    });
    window.RAJA_ADMIN_OPEN_SCREEN = openAdminScreen;
    openAdminScreen("users");
})();

loadUsers().catch(err=>showLogin([401,403].includes(err.status)?"":err.message));

/* =====================================
   T-CODE MASTER JAVASCRIPT
===================================== */

(() => {
    "use strict";

    const STORAGE_KEY = "rajaERP_tcodeMaster";

    const form = document.getElementById("tcodeForm");
    const codeInput = document.getElementById("tcodeCode");
    const nameInput = document.getElementById("tcodeName");
    const moduleInput = document.getElementById("tcodeModule");
    const formNameInput = document.getElementById("tcodeFormName");
    const formIdInput = document.getElementById("tcodeFormId");
    const assignmentInput = document.getElementById("tcodeAssignment");
    const statusInput = document.getElementById("tcodeStatus");
    const orderInput = document.getElementById("tcodeDisplayOrder");
    const descriptionInput = document.getElementById("tcodeDescription");

    const saveButton = document.getElementById("saveTcodeBtn");
    const updateButton = document.getElementById("updateTcodeBtn");
    const resetButton = document.getElementById("resetTcodeBtn");
    const searchInput = document.getElementById("tcodeMasterSearch");
    const tableBody = document.getElementById("tcodeMasterTableBody");
    const messageBox = document.getElementById("tcodeMessage");

    if (!form || !codeInput || !nameInput || !moduleInput || !tableBody) {
        console.warn("T-CODE MASTER: HTML ELEMENTS NOT FOUND");
        return;
    }

    let records = [];
    let editingId = null;

    function showMessage(text, type = "") {
        if (!messageBox) return;
        messageBox.textContent = text;
        messageBox.className = "message " + type;
    }

    function loadRecords() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
            records = Array.isArray(saved) ? saved : [];
        } catch {
            records = [];
        }
    }

    function saveRecords() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    }

    function resetForm() {
        form.reset();
        editingId = null;

        if (saveButton) saveButton.hidden = false;
        if (updateButton) updateButton.hidden = true;

        if (formIdInput) formIdInput.value = "";

        showMessage("");
    }

    function getFormRegistry() {
        let registry = window.RAJA_FORM_REGISTRY;

        if (!registry) {
            try {
                registry = JSON.parse(
                    localStorage.getItem("rajaERP_formRegistry") || "[]"
                );
            } catch {
                registry = [];
            }
        }

        if (Array.isArray(registry)) return registry;

        if (registry && typeof registry === "object") {
            return Object.values(registry).flat();
        }

        return [];
    }

    function populateForms() {
        if (!formNameInput) return;

        const selectedModule = moduleInput.value.trim();
        const registry = getFormRegistry();

        const availableForms = registry.filter(item => {
            if (!item || typeof item !== "object") return false;

            const itemModule = String(
                item.module || item.moduleName || ""
            ).trim();

            return !selectedModule ||
                itemModule.toLowerCase() === selectedModule.toLowerCase();
        });

        const previousValue = formNameInput.value;

        formNameInput.replaceChildren();

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = availableForms.length
            ? "Select Form"
            : "No registered forms available";
        formNameInput.append(placeholder);

        availableForms.forEach(item => {
            const option = document.createElement("option");

            const formName = item.formName || item.name || item.title || "";
            const formId = item.formId || item.id || item.code || "";

            option.value = String(formName);
            option.textContent = String(formName);

            option.dataset.formId = String(formId);

            formNameInput.append(option);
        });

        if (previousValue) {
            formNameInput.value = previousValue;
        }

        updateFormId();
    }

    function updateFormId() {
        if (!formIdInput || !formNameInput) return;

        const selected = formNameInput.selectedOptions[0];
        formIdInput.value = selected?.dataset.formId || "";
    }

    function renderTable() {
        const search = searchInput
            ? searchInput.value.trim().toLowerCase()
            : "";

        tableBody.replaceChildren();

        const filtered = records.filter(item => {
            const text = [
                item.code,
                item.name,
                item.module,
                item.formName,
                item.formId,
                item.assignment,
                item.status
            ].join(" ").toLowerCase();

            return text.includes(search);
        });

        if (!filtered.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 8;
            cell.textContent = "NO T-CODE RECORDS FOUND";
            cell.className = "empty";

            row.append(cell);
            tableBody.append(row);
            return;
        }

        filtered.forEach(item => {
            const row = document.createElement("tr");

            [
                item.code,
                item.name,
                item.module,
                item.formName,
                item.formId,
                item.assignment,
                item.status,
                item.displayOrder
            ].forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = value ?? "";
                row.append(cell);
            });

            const actionCell = document.createElement("td");

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "EDIT";
            editButton.addEventListener("click", () => editRecord(item.id));

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "DELETE";
            deleteButton.addEventListener("click", () => deleteRecord(item.id));

            actionCell.append(editButton, deleteButton);
            row.append(actionCell);

            tableBody.append(row);
        });
    }

    function getFormData() {
        return {
            code: codeInput.value.trim().toUpperCase(),
            name: nameInput.value.trim(),
            module: moduleInput.value.trim(),
            formName: formNameInput?.value.trim() || "",
            formId: formIdInput?.value.trim() || "",
            assignment: assignmentInput?.value || "",
            status: statusInput?.value || "Active",
            displayOrder: Number(orderInput?.value || 0),
            description: descriptionInput?.value.trim() || ""
        };
    }

    function validateRecord(item) {
        if (!item.code || !item.name || !item.module) {
            showMessage("PLEASE FILL T-CODE, NAME AND MODULE.", "error");
            return false;
        }

        const duplicate = records.some(record =>
            record.code.toLowerCase() === item.code.toLowerCase() &&
            record.id !== editingId
        );

        if (duplicate) {
            showMessage("THIS T-CODE ALREADY EXISTS.", "error");
            return false;
        }

        return true;
    }

    function editRecord(id) {
        const item = records.find(record => record.id === id);
        if (!item) return;

        editingId = id;

        codeInput.value = item.code;
        nameInput.value = item.name;
        moduleInput.value = item.module;

        populateForms();

        if (formNameInput) formNameInput.value = item.formName || "";
        if (formIdInput) formIdInput.value = item.formId || "";
        if (assignmentInput) assignmentInput.value = item.assignment || "";
        if (statusInput) statusInput.value = item.status || "Active";
        if (orderInput) orderInput.value = item.displayOrder ?? "";
        if (descriptionInput) descriptionInput.value = item.description || "";

        if (saveButton) saveButton.hidden = true;
        if (updateButton) updateButton.hidden = false;

        showMessage("EDITING T-CODE: " + item.code);
        form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function deleteRecord(id) {
        const item = records.find(record => record.id === id);
        if (!item) return;

        if (!confirm("DELETE T-CODE " + item.code + "?")) return;

        records = records.filter(record => record.id !== id);
        saveRecords();
        renderTable();
        showMessage("T-CODE DELETED SUCCESSFULLY.", "success");

        if (editingId === id) resetForm();
    }

    form.addEventListener("submit", event => {
        event.preventDefault();

        const item = getFormData();
        if (!validateRecord(item)) return;

        if (editingId !== null) {
            const index = records.findIndex(record => record.id === editingId);
            if (index === -1) return;

            records[index] = { ...records[index], ...item };
            showMessage("T-CODE UPDATED SUCCESSFULLY.", "success");
        } else {
            records.push({
                id: Date.now().toString(),
                ...item
            });

            showMessage("T-CODE SAVED SUCCESSFULLY.", "success");
        }

        saveRecords();
        renderTable();
        resetForm();
    });

    if (updateButton) {
        updateButton.addEventListener("click", () => {
            if (form.requestSubmit) form.requestSubmit();
            else form.dispatchEvent(new Event("submit", {
                bubbles: true,
                cancelable: true
            }));
        });
    }

    if (resetButton) {
        resetButton.addEventListener("click", resetForm);
    }

    if (searchInput) {
        searchInput.addEventListener("input", renderTable);
    }

    moduleInput.addEventListener("change", populateForms);

    if (formNameInput) {
        formNameInput.addEventListener("change", updateFormId);
    }

    loadRecords();
    populateForms();
    renderTable();
    resetForm();

    console.log("T-CODE MASTER: INITIALIZED SUCCESSFULLY");
})();


