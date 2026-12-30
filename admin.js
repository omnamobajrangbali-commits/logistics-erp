"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById(id);
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const msg=(s,bad=false)=>{ $("adminMessage").textContent=s; $("adminMessage").className=bad?"error":"success"; };
 const api=async(url,body)=>{const r=await (window.erpPreviewDemo?.fetch||window.fetch)(url,body?{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store",credentials:"include"});const d=await r.json();if(!r.ok||!d.success)throw Error(d.message||"REQUEST FAILED");return d;};
 let users=[],companies=[],roles=[],resources=[],actions=[],userPermissions=[],access=[],auditWidget=null;
 const allowedActions=["ENTRY","VIEW","EDIT"];
 function showView(v){
  const safeV=({users:1,permissions:1,roles:1,company:1,audit:1,twofa:1})[v]?v:"users";
  document.querySelectorAll(".view").forEach(x=>x.hidden=x.id!=="view-"+safeV);
  document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x.dataset.view===safeV));
  $("pageTitle").textContent=({users:"User Master",permissions:"User Permissions",roles:"Role Master",company:"Company Access Control",audit:"Login & Activity Tracker (AUD-01)",twofa:"2FA Security Setup"})[safeV];
  if(safeV==="audit"&&window.ErpActivityAudit&&$("audAdminPanel")){
   if(!auditWidget)auditWidget=window.ErpActivityAudit.mount($("audAdminPanel"),{scope:"admin",initialTab:"logins"});
   else auditWidget.refresh();
  }
 }
 document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
 $("adminOpenAudTrackerBtn")?.addEventListener("click",()=>showView("audit"));
 const companyLabel=x=>x.company_legal_name||x.trade_display_name||("COMPANY "+x.company_id);
 function fillCompanies(){
  const options=companies.map(x=>'<option value="'+esc(x.company_id)+'">'+esc(companyLabel(x))+'</option>').join("");
  $("companyIds").innerHTML=options;$("roleCompany").innerHTML=options;$("permissionCompany").innerHTML=options;
 }
 function fillUsers(){
  $("permissionUser").innerHTML=users.filter(x=>!x.is_super_admin).map(x=>'<option value="'+esc(x.user_id)+'">'+esc(x.full_name+' ('+x.username+')')+'</option>').join("");
 }
 function renderPermissionMatrix(){
  const cid=$("permissionCompany").value,uid=$("permissionUser").value,body=$("userPermissionRows");
  body.replaceChildren();
  const current=new Map(userPermissions.filter(p=>String(p.company_id)===String(cid)&&String(p.user_id)===String(uid)).map(p=>[p.resource_code+"|"+p.action_code,p.is_allowed]));
  const relevant=resources.slice().sort((a,b)=>(a.module_name||"").localeCompare(b.module_name||"")||(a.display_order||0)-(b.display_order||0));
  for(const r of relevant){
   const tr=document.createElement("tr");
   const title=document.createElement("td");title.textContent=(r.module_name||r.module_code)+" / "+r.resource_name;tr.append(title);
   const code=document.createElement("td");code.textContent=r.resource_code;code.className="resource-code";tr.append(code);
   for(const action of allowedActions){
    const td=document.createElement("td"),label=document.createElement("label");label.className="permission-check";
    const input=document.createElement("input");input.type="checkbox";const permKey=String(r.resource_code+"_"+action).toLowerCase().replace(/[^a-z0-9_]+/g,"_");input.id="permChk_"+permKey;input.name="perm_"+permKey;input.autocomplete="off";input.dataset.resource=r.resource_code;input.dataset.action=action;input.checked=current.get(r.resource_code+"|"+action)===true;
    label.append(input);td.append(label);tr.append(td);
   }
   body.append(tr);
  }
  $("permissionStatus").textContent=uid&&cid?"Permissions loaded. Save after making changes.":"Select a company and user.";
 }
 async function loadTwoFaStatus(){
  try{
   const d=await api("/api/admin/2fa/status");
   const active=d.totpEnabled===true,configured=d.totpConfigured===true;
   $("twofaStatus").textContent=active?"Two-factor authentication is active. Admin login requires your current 6-digit code.":configured?"2FA is deactivated. Your existing authenticator key and backup codes are retained.":"2FA is not configured yet. Generate a QR/key to complete first-time setup."; 
   $("twofaBadge").hidden=false;
   $("twofaBadge").textContent=active?"ACTIVE":"DEACTIVE";
   $("twofaBadge").className="twofa-badge "+(active?"is-enabled":"is-paused");
   $("twofaManage").hidden=!configured;
   $("twofaDeactivate").hidden=!active;
   $("twofaActivate").hidden=active||!configured;
   $("twofaReset").hidden=!configured||active;
   $("twofaActionForm").hidden=true;
   $("twofaCurrentPassword").value="";
   $("twofaStart").hidden=configured;
   $("twofaEnrollment").hidden=true;
   $("twofaBackupPanel").hidden=true;
   return d;
  }catch(e){$("twofaStatus").textContent=e.message;msg(e.message,true);throw e;}
 }
 $("twofaDeactivate").addEventListener("click",()=>{$("twofaActionForm").hidden=false;$("twofaCurrentPassword").focus();});
 $("twofaCancelDeactivate").addEventListener("click",()=>{$("twofaActionForm").hidden=true;$("twofaCurrentPassword").value="";});
 $("twofaActivate").addEventListener("click",async()=>{
  const b=$("twofaActivate");b.disabled=true;
  try{const d=await api("/api/admin/2fa/status",{enabled:true});await loadTwoFaStatus();msg(d.message||"2FA ACTIVATED.");}
  catch(e){msg(e.message,true);if(e.message.includes("FIRST-TIME QR")||e.message.includes("NO SAVED AUTHENTICATOR")){$("twofaStart").hidden=false;$("twofaStatus").textContent=e.message;}}
  finally{b.disabled=false;}
 });
 $("twofaActionForm").addEventListener("submit",async e=>{
  e.preventDefault();const password=$("twofaCurrentPassword").value;
  if(!password){msg("ENTER YOUR CURRENT ADMIN PASSWORD.",true);$("twofaCurrentPassword").focus();return;}
  const b=$("twofaConfirmDeactivate");b.disabled=true;
  try{const d=await api("/api/admin/2fa/status",{enabled:false,currentPassword:password});$("twofaCurrentPassword").value="";await loadTwoFaStatus();msg(d.message||"2FA DEACTIVATED. SAVED KEY RETAINED.");}
  catch(err){msg(err.message,true);}
  finally{b.disabled=false;}
 });
 $("twofaReset").addEventListener("click",async()=>{
  if(!window.confirm("Generate a brand-new 2FA secret? Your existing authenticator key will stop working and existing backup codes will be replaced after setup."))return;
  const b=$("twofaReset");b.disabled=true;
  try{
   const d=await api("/api/admin/2fa/setup",{});
   $("twofaQr").src=d.qrCodeDataUrl;$("twofaSecret").textContent=d.secret;
   $("twofaEnrollment").hidden=false;$("twofaCode").value="";$("twofaManage").hidden=true;
   $("twofaStatus").textContent="New key generated. Scan this QR code and confirm a current 6-digit code to enable 2FA again.";
   $("twofaBadge").hidden=true;
  }catch(err){msg(err.message,true);$("twofaStatus").textContent=err.message;}
  finally{b.disabled=false;}
 });
 $("twofaStart").addEventListener("click",async()=>{const b=$("twofaStart");b.disabled=true;try{const d=await api("/api/admin/2fa/setup",{});$("twofaQr").src=d.qrCodeDataUrl;$("twofaSecret").textContent=d.secret;$("twofaEnrollment").hidden=false;$("twofaCode").value="";$("twofaStatus").textContent="Scan QR or enter the manual key in KeePassXC, then confirm with a current code.";}catch(e){msg(e.message,true);$("twofaStatus").textContent=e.message;}finally{b.disabled=false;}});
 $("twofaConfirmForm").addEventListener("submit",async e=>{e.preventDefault();const code=$("twofaCode").value.replace(/\D/g,"").slice(0,6);if(!/^\d{6}$/.test(code)){msg("ENTER A VALID 6-DIGIT CODE.",true);return;}const b=$("twofaConfirmForm").querySelector("button");b.disabled=true;try{const d=await api("/api/admin/2fa/enable",{code});$("twofaBackupCodes").textContent=(d.backupCodes||[]).join("\n");$("twofaBackupPanel").hidden=false;$("twofaEnrollment").hidden=true;$("twofaStart").hidden=true;$("twofaManage").hidden=false;$("twofaBadge").hidden=false;$("twofaBadge").textContent="ENABLED";$("twofaBadge").className="twofa-badge is-enabled";$("twofaPause").hidden=false;$("twofaResume").hidden=true;$("twofaReset").hidden=true;$("twofaStatus").textContent="2FA ENABLED SUCCESSFULLY. Save all 8 backup codes now.";msg("TOTP 2FA enabled. Save the one-time backup codes.");}catch(err){msg(err.message,true);}finally{b.disabled=false;}});
 async function load(){
  try{
   await loadTwoFaStatus();
   const [u,r,c,a]=await Promise.all([api("/api/admin/users"),api("/api/admin/roles"),api("/api/admin/security/catalog"),api("/api/admin/audit")]);
   users=u.users||[];companies=u.companies||[];roles=r.roles||[];access=u.access||[];userPermissions=u.userPermissions||[];
   resources=c.resources||[];actions=c.actions||[];
   fillCompanies();fillUsers();
   $("usersBody").innerHTML=users.map(x=>'<tr><td>'+esc(x.full_name)+'</td><td>'+esc(x.username)+'</td><td>'+(x.is_super_admin?"SYSTEM ADMIN":"USER")+'</td><td>'+(x.is_active?"ACTIVE":"INACTIVE")+'</td><td>'+(x.is_super_admin?"PROTECTED":'<button data-edit="'+esc(x.user_id)+'">EDIT</button>')+'</td></tr>').join("");
   $("rolesBody").innerHTML=roles.map(x=>'<tr><td>'+esc(companyLabel(companies.find(c=>String(c.company_id)===String(x.company_id))||{company_id:x.company_id}))+'</td><td>'+esc(x.role_name)+'</td><td>'+esc(x.description||"—")+'</td><td>'+(x.is_active?"ACTIVE":"INACTIVE")+'</td></tr>').join("");
   $("accessBody").innerHTML=access.map(a=>'<tr><td>'+esc(companyLabel(companies.find(c=>String(c.company_id)===String(a.company_id))||{company_id:a.company_id}))+'</td><td>'+esc(users.find(x=>String(x.user_id)===String(a.user_id))?.full_name||a.user_id)+'</td><td>'+(a.is_active?"ACTIVE":"INACTIVE")+'</td></tr>').join("");
   $("permissionSummary").textContent=(c.modules||[]).length+" modules · "+resources.length+" module / submodule / form resources · ENTRY / VIEW / EDIT permission foundation active.";
   $("auditBody").innerHTML=(a.events||[]).map(x=>'<tr><td>'+esc(x.changed_at||"—")+'</td><td>'+esc(x.event_type)+'</td><td>'+esc(x.target_user_id||x.changed_by||"—")+'</td><td>'+esc(x.company_id||"GLOBAL")+'</td></tr>').join("");
   document.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>{const x=users.find(v=>String(v.user_id)===b.dataset.edit);$("userId").value=x.user_id;$("fullName").value=x.full_name;$("username").value=x.username;$("password").value="";$("canCreateCompany").checked=x.can_create_company;$("isActive").checked=x.is_active;document.querySelectorAll("#companyIds option").forEach(o=>o.selected=access.some(a=>String(a.user_id)===String(x.user_id)&&String(a.company_id)===o.value&&a.is_active));$("userForm").scrollIntoView({behavior:"smooth"});}));
   renderPermissionMatrix();
  }catch(e){msg(e.message,true);}
 }
 $("userForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/api/admin/users/save",{userId:$("userId").value||null,fullName:$("fullName").value,username:$("username").value,password:$("password").value,isActive:$("isActive").checked,canCreateCompany:$("canCreateCompany").checked,companyIds:Array.from($("companyIds").selectedOptions).map(o=>Number(o.value))});msg("User saved: "+d.userId);$("userForm").reset();$("userId").value="";await load();}catch(x){msg(x.message,true);}});
 $("resetUser").addEventListener("click",()=>{$("userForm").reset();$("userId").value="";});
 $("roleForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/admin/roles/save",{companyId:Number($("roleCompany").value),roleName:$("roleName").value,description:$("roleDescription").value,roleId:$("roleId").value||null});msg("Role saved.");$("roleForm").reset();await load();}catch(x){msg(x.message,true);}});
 $("permissionCompany").addEventListener("change",renderPermissionMatrix);
 $("permissionUser").addEventListener("change",renderPermissionMatrix);
 $("saveUserPermissions").addEventListener("click",async()=>{
  const companyId=Number($("permissionCompany").value),userId=$("permissionUser").value;
  if(!companyId||!userId){$("permissionStatus").textContent="SELECT COMPANY AND USER FIRST.";return;}
  const permissions=[...$("userPermissionRows").querySelectorAll("input[data-resource]")].map(x=>({resourceCode:x.dataset.resource,actionCode:x.dataset.action,isAllowed:x.checked}));
  const button=$("saveUserPermissions");button.disabled=true;$("permissionStatus").textContent="SAVING PERMISSIONS...";
  try{await api("/api/admin/users/permissions",{companyId,userId,permissions});userPermissions=userPermissions.filter(p=>!(String(p.company_id)===String(companyId)&&String(p.user_id)===String(userId)));permissions.forEach(p=>userPermissions.push({company_id:companyId,user_id:userId,resource_code:p.resourceCode,action_code:p.actionCode,is_allowed:p.isAllowed}));$("permissionStatus").textContent="SAVED: "+permissions.length+" PERMISSION SETTINGS.";msg("User permissions saved.");}
  catch(e){$("permissionStatus").textContent=e.message;msg(e.message,true);}
  finally{button.disabled=false;}
 });
 $("adminLogout").addEventListener("click",async()=>{try{await (window.erpPreviewDemo?.fetch||window.fetch)("/api/auth/logout",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}"});}finally{location.href="/";}});
 if(window.erpShortcuts){
  const mainEl=document.querySelector(".admin-content")||document.body;
  const activeViewId=()=>document.querySelector(".view:not([hidden])")?.id||"view-users";
  window.erpShortcuts.register("ADM-01",mainEl,{
   showStrip:true,
   fixed:true,
   meta:"ADM-01",
   closeModal:()=>{
    if(!$("twofaActionForm").hidden){$("twofaActionForm").hidden=true;$("twofaCurrentPassword").value="";return true;}
    if(!$("twofaEnrollment").hidden){$("twofaEnrollment").hidden=true;return true;}
    return false;
   },
   items:[
    {combo:"Ctrl+S",label:"Save",run:()=>{
     const v=activeViewId();
     if(v==="view-users")$("userForm")?.requestSubmit();
     else if(v==="view-roles")$("roleForm")?.requestSubmit();
     else if(v==="view-permissions")$("saveUserPermissions")?.click();
    }},
    {combo:"F2",label:"New / Reset",run:()=>{
     const v=activeViewId();
     if(v==="view-users"){$("userForm").reset();$("userId").value="";$("fullName")?.focus();}
     else if(v==="view-roles"){$("roleForm").reset();$("roleId").value="";$("roleName")?.focus();}
    }},
    {combo:"Escape",label:"Close",when:()=>!$("twofaActionForm").hidden||!$("twofaEnrollment").hidden,run:()=>{if(!$("twofaActionForm").hidden){$("twofaActionForm").hidden=true;$("twofaCurrentPassword").value="";}else if(!$("twofaEnrollment").hidden){$("twofaEnrollment").hidden=true;}}}
   ]
  });
 }
 const qp=new URLSearchParams(window.location.search);
 if(qp.get("view")==="audit"||String(qp.get("tcode")||"").toUpperCase()==="AUD-01"){
  showView("audit");
 }
 load();
});