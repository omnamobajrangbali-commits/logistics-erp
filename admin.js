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
    $("loginUsername").focus();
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
$("loginForm").addEventListener("submit",async e=>{
    e.preventDefault(); $("loginButton").disabled=true; message("loginMessage","VERIFYING...");
    try {
        await api("/api/auth/login",{username:$("loginUsername").value,password:$("loginPassword").value,mode:"admin"});
        $("loginForm").reset(); await loadUsers();
    } catch(err) { message("loginMessage",err.message,"error"); }
    finally { $("loginPassword").value=""; $("loginButton").disabled=false; }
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

loadUsers().catch(err=>showLogin([401,403].includes(err.status)?"":err.message));
