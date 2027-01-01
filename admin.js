"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById(id);
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const msg=(s,bad=false)=>{ $("adminMessage").textContent=s; $("adminMessage").className=bad?"error":"success"; };
 const api=async(url,body)=>{const r=await (window.erpPreviewDemo?.fetch||window.fetch)(url,body?{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store",credentials:"include"});const d=await r.json();if(!r.ok||!d.success)throw Error(d.message||"REQUEST FAILED");return d;};
 let users=[],companies=[],roles=[],resources=[],actions=[],userPermissions=[],access=[],auditWidget=null;
 const allowedActions=["ENTRY","VIEW","EDIT"];
 function showView(v){
  const safeV=({users:1,permissions:1,roles:1,company:1,audit:1,seeder:1,twofa:1})[v]?v:"users";
  document.querySelectorAll(".view").forEach(x=>x.hidden=x.id!=="view-"+safeV);
  document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x.dataset.view===safeV));
  $("pageTitle").textContent=({users:"User Master",permissions:"User Permissions",roles:"Role Master",company:"Company Access Control",audit:"Login & Activity Tracker (AUD-01)",seeder:"Bulk Data Seeder",twofa:"2FA Security Setup"})[safeV];
  if(safeV==="audit"&&window.ErpActivityAudit&&$("audAdminPanel")){
   if(!auditWidget)auditWidget=window.ErpActivityAudit.mount($("audAdminPanel"),{scope:"admin",initialTab:"logins"});
   else auditWidget.refresh();
  }
  if(safeV==="seeder"){loadSeedMasters();}
 }
 document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
 $("adminOpenAudTrackerBtn")?.addEventListener("click",()=>showView("audit"));
 const companyLabel=x=>x.company_legal_name||x.trade_display_name||("COMPANY "+x.company_id);
 function fillCompanies(){
  const options=companies.map(x=>'<option value="'+esc(x.company_id)+'">'+esc(companyLabel(x))+'</option>').join("");
  $("companyIds").innerHTML=options;$("roleCompany").innerHTML=options;$("permissionCompany").innerHTML=options;
  if($("seedCompany"))$("seedCompany").innerHTML=options;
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
 // === BULK DATA SEEDER ===
 let seedMastersLoaded=false,seedPollTimer=null,seedParsedRows=[],seedCancelRequested=false,seedUploading=false;
 async function loadSeedMasters(){
  if(seedMastersLoaded||!$("seedMasterSlug"))return;
  try{
   const d=await api("/api/admin/seed/masters");
   const list=Array.isArray(d.masters)?d.masters:[];
   if(list.length){
    const sel=$("seedMasterSlug");
    sel.replaceChildren();
    list.forEach(m=>{
     const o=document.createElement("option");
     o.value=m.slug;
     o.textContent=m.code+" · "+m.title+" ("+m.slug+")";
     sel.append(o);
    });
    sel.value="pin_code";
   }
   seedMastersLoaded=true;
  }catch(_){}
 }
 function setSeedProgress(prefix,pct,statusText,countText,detailText,state){
  const wrap=$(prefix+"ProgressWrap"),fill=$(prefix+"ProgressFill"),st=$(prefix+"StatusText"),cnt=$(prefix+"CountText"),dt=$(prefix+"JobDetail");
  if(wrap)wrap.hidden=false;
  const clamped=Math.max(0,Math.min(100,Number(pct)||0));
  if(fill){
   fill.style.width=clamped+"%";
   fill.className="seed-progress-fill"+(state==="done"?" is-done":state==="fail"?" is-fail":"");
  }
  if(st)st.textContent=statusText||"";
  if(cnt)cnt.textContent=countText||"";
  if(dt)dt.textContent=detailText||"";
 }
 function stopPinPolling(){if(seedPollTimer){clearInterval(seedPollTimer);seedPollTimer=null;}}
 async function pollPinJob(jobId){
  stopPinPolling();
  const btn=$("seedPinSyncBtn");
  const tick=async()=>{
   try{
    const j=await api("/api/admin/seed/jobs/"+encodeURIComponent(jobId));
    const total=Number(j.total)||0,processed=Number(j.processed)||0;
    const pct=total>0?Math.round((processed/total)*100):(j.status==="completed"?100:10);
    const label=j.status==="completed"?"Completed":j.status==="failed"?"Failed":j.status==="running"?"Syncing...":"Queued...";
    setSeedProgress("seedPin",pct,label,processed.toLocaleString("en-IN")+" / "+total.toLocaleString("en-IN"),"Job "+j.jobId+(j.error?" · Error: "+j.error:j.finishedAt?" · Finished "+new Date(j.finishedAt).toLocaleTimeString():""),j.status==="completed"?"done":j.status==="failed"?"fail":"");
    if(j.status==="completed"||j.status==="failed"){
     stopPinPolling();
     if(btn)btn.disabled=false;
     if(j.status==="completed")msg("PIN-01 sync completed: "+processed.toLocaleString("en-IN")+" PIN codes upserted.");
     else msg("PIN-01 sync failed: "+(j.error||"Unknown error"),true);
    }
   }catch(err){
    stopPinPolling();
    if(btn)btn.disabled=false;
    setSeedProgress("seedPin",0,"Polling failed","—",err.message,"fail");
    msg(err.message,true);
   }
  };
  await tick();
  if($("seedPinSyncBtn")?.disabled){seedPollTimer=setInterval(tick,1000);}
 }
 $("seedPinSyncBtn")?.addEventListener("click",async()=>{
  const btn=$("seedPinSyncBtn");
  const companyId=Number($("seedCompany")?.value)||0;
  btn.disabled=true;
  setSeedProgress("seedPin",5,"Starting job...","0 / 0","Requesting background GeoNames India sync...","");
  try{
   const d=await api("/api/admin/seed/pincodes",{companyId});
   await pollPinJob(d.jobId);
  }catch(err){
   btn.disabled=false;
   setSeedProgress("seedPin",0,"Failed to start","0 / 0",err.message,"fail");
   msg(err.message,true);
  }
 });
 function parseDelimitedText(text){
  const clean=String(text||"").replace(/^\uFEFF/,"");
  const firstNl=clean.search(/\r?\n/);
  const firstLine=firstNl>=0?clean.slice(0,firstNl):clean;
  const tabCount=(firstLine.match(/\t/g)||[]).length;
  const commaCount=(firstLine.match(/,/g)||[]).length;
  const delim=tabCount>=commaCount&&tabCount>0?"\t":",";
  const rows=[];let cur=[],cell="",inQ=false;
  for(let i=0;i<clean.length;i++){
   const ch=clean[i],nx=clean[i+1];
   if(inQ){
    if(ch==='"'&&nx==='"'){cell+='"';i++;}
    else if(ch==='"'){inQ=false;}
    else cell+=ch;
   }else{
    if(ch==='"'&&cell.length===0){inQ=true;}
    else if(ch===delim){cur.push(cell.trim());cell="";}
    else if(ch==="\r"||ch==="\n"){
     if(ch==="\r"&&nx==="\n")i++;
     cur.push(cell.trim());cell="";
     if(cur.some(x=>x!==""))rows.push(cur);
     cur=[];
    }else cell+=ch;
   }
  }
  if(cell.length||cur.length){cur.push(cell.trim());if(cur.some(x=>x!==""))rows.push(cur);}
  if(!rows.length)return[];
  // Detect headerless GeoNames IN.txt format: IN \t 6-digit PIN \t place \t state ...
  const first=rows[0];
  if(delim==="\t"&&first.length>=4&&first[0].toUpperCase()==="IN"&&/^\d{6}$/.test(first[1])){
   return rows.filter(r=>r[0].toUpperCase()==="IN"&&/^\d{6}$/.test(r[1]||"")).map(r=>({
    pin_code:r[1],area_name:r[2]||r[1],state_name:r[3]||"",state_code:r[4]||"",district_name:r[5]||"",city_name:r[7]||r[5]||r[2]||"",country_iso:"IN",country_name:"India",currency_code:"INR",geo_source:"geonames_tsv"
   }));
  }
  const headers=first.map(h=>h.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,""));
  return rows.slice(1).map(cols=>{
   const obj={};
   headers.forEach((h,idx)=>{if(h)obj[h]=cols[idx]??"";});
   return obj;
  });
 }
 async function handleSeedFile(file){
  if(!file||seedUploading)return;
  if($("seedFileSummary"))$("seedFileSummary").textContent="Reading "+file.name+"...";
  if($("seedUploadStartBtn"))$("seedUploadStartBtn").disabled=true;
  try{
   const txt=await file.text();
   seedParsedRows=parseDelimitedText(txt);
   if(!seedParsedRows.length)throw new Error("No data rows found in "+file.name+".");
   if($("seedDropLabel"))$("seedDropLabel").textContent="Selected: "+file.name;
   if($("seedFileSummary"))$("seedFileSummary").textContent=seedParsedRows.length.toLocaleString("en-IN")+" rows ready ("+Math.ceil(seedParsedRows.length/500)+" batch(es) of 500)";
   if($("seedUploadStartBtn"))$("seedUploadStartBtn").disabled=false;
   setSeedProgress("seedBatch",0,"Ready to upload","0 / "+seedParsedRows.length.toLocaleString("en-IN"),"Click Start Batch Upload to stream rows to server.","");
  }catch(err){
   seedParsedRows=[];
   if($("seedFileSummary"))$("seedFileSummary").textContent="";
   setSeedProgress("seedBatch",0,"Parse error","0 / 0",err.message,"fail");
   msg(err.message,true);
  }finally{
   if($("seedFileInput"))$("seedFileInput").value="";
  }
 }
 const dropEl=$("seedDropzone"),fileInp=$("seedFileInput");
 if(dropEl&&fileInp){
  dropEl.addEventListener("click",()=>fileInp.click());
  dropEl.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();fileInp.click();}});
  dropEl.addEventListener("dragover",e=>{e.preventDefault();dropEl.classList.add("is-over");});
  dropEl.addEventListener("dragleave",()=>dropEl.classList.remove("is-over"));
  dropEl.addEventListener("drop",e=>{e.preventDefault();dropEl.classList.remove("is-over");handleSeedFile(e.dataTransfer?.files?.[0]);});
  fileInp.addEventListener("change",()=>handleSeedFile(fileInp.files?.[0]));
 }
 $("seedUploadCancelBtn")?.addEventListener("click",()=>{seedCancelRequested=true;});
 $("seedUploadStartBtn")?.addEventListener("click",async()=>{
  if(!seedParsedRows.length||seedUploading)return;
  const masterSlug=$("seedMasterSlug")?.value||"pin_code";
  const companyId=Number($("seedCompany")?.value)||0;
  const startBtn=$("seedUploadStartBtn"),cancelBtn=$("seedUploadCancelBtn");
  const BATCH=500,total=seedParsedRows.length;
  let processed=0,upserted=0,skipped=0;
  seedUploading=true;seedCancelRequested=false;
  startBtn.disabled=true;if(cancelBtn)cancelBtn.hidden=false;
  try{
   for(let i=0;i<total;i+=BATCH){
    if(seedCancelRequested){
     setSeedProgress("seedBatch",Math.round((processed/total)*100),"Stopped",processed.toLocaleString("en-IN")+" / "+total.toLocaleString("en-IN"),"Stopped by user · "+upserted.toLocaleString("en-IN")+" upserted, "+skipped.toLocaleString("en-IN")+" skipped.","fail");
     return;
    }
    const chunk=seedParsedRows.slice(i,i+BATCH);
    const res=await api("/api/admin/seed/master-batch",{masterSlug,companyId,batchSize:BATCH,rows:chunk});
    processed+=chunk.length;
    upserted+=Number(res.upserted)||0;
    skipped+=Number(res.skipped)||0;
    const pct=Math.round((processed/total)*100);
    setSeedProgress("seedBatch",pct,"Uploading "+masterSlug+"...",processed.toLocaleString("en-IN")+" / "+total.toLocaleString("en-IN"),"Upserted: "+upserted.toLocaleString("en-IN")+" · Skipped: "+skipped.toLocaleString("en-IN"),"");
   }
   setSeedProgress("seedBatch",100,"Completed",total.toLocaleString("en-IN")+" / "+total.toLocaleString("en-IN"),"Done · Upserted: "+upserted.toLocaleString("en-IN")+" · Skipped: "+skipped.toLocaleString("en-IN"),"done");
   msg("Batch seed complete ("+masterSlug+"): "+upserted.toLocaleString("en-IN")+" upserted, "+skipped.toLocaleString("en-IN")+" skipped.");
  }catch(err){
   setSeedProgress("seedBatch",Math.round((processed/total)*100),"Failed",processed.toLocaleString("en-IN")+" / "+total.toLocaleString("en-IN"),err.message,"fail");
   msg(err.message,true);
  }finally{
   seedUploading=false;seedCancelRequested=false;
   if(cancelBtn)cancelBtn.hidden=true;
   startBtn.disabled=!seedParsedRows.length;
  }
 });

 const qp=new URLSearchParams(window.location.search);
 if(qp.get("view")==="audit"||String(qp.get("tcode")||"").toUpperCase()==="AUD-01"){
  showView("audit");
 }else if(qp.get("view")==="seeder"){
  showView("seeder");
 }
 load();
});