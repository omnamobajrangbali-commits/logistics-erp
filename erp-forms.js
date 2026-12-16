"use strict";
(()=>{
const $=id=>document.getElementById(id);
const cid=()=>document.documentElement.dataset.activeCompanyId||"";
async function api(url,body){
 const options={cache:"no-store",credentials:"same-origin"};
 if(body!==undefined){options.method="POST";options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(body);}
 const response=await (window.erpPreviewDemo?.fetch||window.fetch)(url,options);
 const data=await response.json();
 if(!response.ok||!data.success)throw Error(data.message||"REQUEST FAILED");
 return data;
}
function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
function status(root,text,type){root.querySelectorAll("[data-status]").forEach(node=>{node.textContent=text||"";node.className="ef-status "+(type||"");});}
function home(code){
 const host=$("companyModuleContainer");if(!host)return;
 host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");host.replaceChildren();
 if(code==="OPS"){
  host.innerHTML='<section class="ef-window"><header class="ef-title">OPERATION <span class="erp-form-id-badge">MODULE: OPS</span></header><div class="ef-toolbar"><button id="efOpenEnquiry" data-security-resource="OPS_ENQUIRY" data-security-action="OPEN" data-form-code="ENQ-01" data-action-code="OPS-ENQUIRY-OPEN-001">01 · ENQUIRY FORM (ENQ-01)</button></div></section>';
  $("efOpenEnquiry").onclick=enquiry;
 }
 if(code==="MST"){
  host.innerHTML='<section class="ef-window"><header class="ef-title">MASTER <span class="erp-form-id-badge">MODULE: MST</span></header><div class="ef-toolbar"><button id="efOpenCustomer" data-security-resource="MST_CUSTOMER" data-security-action="OPEN" data-form-code="CST-01" data-action-code="MST-CUSTOMER-OPEN-001">01 · CUSTOMER MASTER (CST-01)</button></div></section>';
  $("efOpenCustomer").onclick=customer;
 }
}
document.addEventListener("click",event=>{
 const card=event.target.closest?.(".erp-module-card[data-module-code]");
 if(card)setTimeout(()=>home(card.dataset.moduleCode),0);
});

function branchMaster(){
 if(!cid())return;
 const host=$("companyModuleContainer");host.classList.add("ef-fullscreen-host");document.body.classList.add("erp-fullscreen-lock");
 host.innerHTML=`<section class="ef-window" id="efBranchMaster" data-resource-code="MST_BRANCH" data-form-code="BRN-01" data-screen-code="MST-BRANCH-001"><header class="ef-title">BRANCH MASTER <span class="erp-form-id-badge">FORM ID: BRN-01</span> <button type="button" id="efBackToMaster" class="ef-back-to-fy">← BACK</button><button type="button" class="ef-tcode-jump-btn" id="efBranchTcodeJump" title="Press Ctrl+K">T-CODE (Ctrl+K)</button><span class="ef-branch-stamp" id="efBranchActiveStamp">ACTIVE BRANCH</span></header><div class="ef-company-context"><div><span>SELECTED COMPANY</span><strong id="efBranchCompanyName"></strong><small id="efBranchCompanyCode"></small></div><button type="button" id="efChangeSelectedCompany" class="ef-change-company">CHANGE COMPANY</button></div><nav class="ef-tabs ef-branch-main-tabs" role="tablist"><button type="button" class="active" data-branch-main-tab="register">BRANCH REGISTER</button><button type="button" id="efBranchFormMainTab" data-branch-main-tab="form">CREATE / EDIT BRANCH</button></nav><div id="efBranchRegisterView" class="ef-branch-register-view"><div class="ef-toolbar"><button id="efBranchNew" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-action-code="MST-BRANCH-CREATE-001">+ CREATE BRANCH</button><button id="efBranchRefresh">REFRESH</button></div><div class="ef-register ef-register-full"><h3>BRANCH REGISTER</h3><input id="efBranchSearch" type="search" placeholder="Search branch code, name or city"><div class="ef-table-wrap ef-branch-register-wrap"><table class="ef-table ef-branch-register"><thead><tr><th>BRANCH CODE</th><th>BRANCH NAME</th><th>LOCATION</th><th>TYPE</th><th>ACTIONS</th></tr></thead><tbody id="efBranchRows"></tbody></table></div></div><div data-status class="ef-status"></div></div><div id="efBranchFormView" class="ef-branch-form-view" hidden><div class="ef-branch-form-toolbar"><div><span>BRANCH MASTER <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: BRN-01</b></span><strong id="efBranchFormModeTitle">CREATE BRANCH</strong><small class="ef-code">BRANCH ID: <b id="efBranchCode">NEW BRANCH</b></small></div><button type="button" id="efBackToBranchRegister" class="ef-back-to-fy">← BACK TO BRANCH REGISTER</button></div><form id="efBranchForm" data-resource-code="MST_BRANCH" data-form-code="MST_BRANCH" novalidate><section class="company-form-progress ef-branch-progress" id="efBranchFormProgress" aria-label="Branch form completion"><div class="company-progress-header"><div class="company-progress-title-group"><span class="company-progress-eyebrow">BRANCH REGISTRATION</span><strong class="company-progress-title">OVERALL FORM COMPLETION</strong></div><div class="company-progress-meter-group"><div class="company-progress-meta"><span class="company-progress-counts" id="efBranchOverallCounts">0 / 0 Filled</span><span class="company-progress-percent" id="efBranchOverallPercent">0%</span></div><div class="company-progress-track" id="efBranchProgressTrack" role="progressbar" aria-label="Overall branch form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="efBranchOverallFill"></span></div></div></div></section><nav class="ef-tabs ef-branch-section-tabs" role="tablist"><button type="button" class="active" data-branch-tab="ident">01 · BRANCH IDENTIFICATION</button><button type="button" data-branch-tab="address">02 · BRANCH ADDRESS</button><button type="button" id="efBranchAccessTabBtn" data-branch-tab="access">03 · USER BRANCH ACCESS</button></nav><section class="ef-page ef-section-card" data-branch-page="ident"><div class="ef-section-card-head"><div class="ef-section-head-left"><span class="ef-section-badge">01</span><div class="ef-section-head-copy"><h3>BRANCH IDENTIFICATION</h3><p>Official branch name, billing identity, and contact information</p></div></div><span class="ef-section-pill" data-branch-section-count="ident">0 / 4 Filled</span></div><div class="ef-section-card-body"><div class="ef-grid">
 <label class="ef-field"><span>BRANCH NAME *</span><input id="efBranchName" data-field-code="MST_BRANCH_BRANCH_NAME" maxlength="120" placeholder="Enter branch name" required></label>
 <label class="ef-field"><span>BILLING DISPLAY NAME (OPTIONAL)</span><input id="efBranchBilling" data-field-code="MST_BRANCH_BILLING_NAME" maxlength="160" placeholder="Blank = company display name"></label>
 <label class="ef-field"><span>CONTACT NUMBER</span><input id="efBranchPhone" data-field-code="MST_BRANCH_CONTACT_NUMBER" maxlength="30" placeholder="Enter contact number"></label>
 <label class="ef-field"><span>EMAIL</span><input id="efBranchEmail" data-field-code="MST_BRANCH_EMAIL" type="email" maxlength="160" placeholder="branch@company.com"></label>
 </div></div></section><section class="ef-page ef-section-card" data-branch-page="address" hidden><div class="ef-section-card-head"><div class="ef-section-head-left"><span class="ef-section-badge">02</span><div class="ef-section-head-copy"><h3>BRANCH ADDRESS</h3><p>Inherit registered company address or specify a separate branch location</p></div></div><span class="ef-section-pill" data-branch-section-count="address">1 / 1 Filled</span></div><div class="ef-section-card-body"><label class="ef-field ef-full ef-checkbox-card"><span><input type="checkbox" id="efBranchUseCompanyAddress" data-field-code="MST_BRANCH_USES_COMPANY_ADDRESS" checked> USE COMPANY REGISTERED ADDRESS</span><small class="ef-hint">Checked rahega toh Company Master ka registered address use hoga. Uncheck karke branch ka alag address bhar sakte ho.</small></label><div class="ef-grid ef-grid-branch-addr" id="efBranchAddressFields" hidden>
 <label class="ef-field ef-full"><span>ADDRESS LINE 1 *</span><input id="efBranchAddress1" data-field-code="MST_BRANCH_ADDRESS_LINE1" maxlength="250" placeholder="Building / House / Office"></label>
 <label class="ef-field ef-full"><span>ADDRESS LINE 2</span><input id="efBranchAddress2" data-field-code="MST_BRANCH_ADDRESS_LINE2" maxlength="250" placeholder="Street / Area / Locality"></label>
 <label class="ef-field"><span>PIN CODE</span><input id="efBranchPin" data-field-code="MST_BRANCH_PINCODE" maxlength="10" placeholder="6-digit PIN code"></label>
 <label class="ef-field"><span>CITY *</span><input id="efBranchCity" data-field-code="MST_BRANCH_CITY" maxlength="100" placeholder="Enter city"></label>
 <label class="ef-field"><span>STATE *</span><input id="efBranchState" data-field-code="MST_BRANCH_STATE" maxlength="100" placeholder="Enter state"></label>
 <label class="ef-field"><span>COUNTRY</span><input id="efBranchCountry" data-field-code="MST_BRANCH_COUNTRY" value="India" maxlength="100" placeholder="Enter country"></label>
 </div></div></section><section class="ef-page ef-section-card" id="efBranchAssignmentSection" data-branch-page="access" hidden><div class="ef-section-card-head"><div class="ef-section-head-left"><span class="ef-section-badge">03</span><div class="ef-section-head-copy"><h3>USER BRANCH ACCESS</h3><p>Assign authorized ERP users permitted to operate from this branch</p></div></div><span class="ef-section-pill" data-branch-section-count="access">0 Assigned</span></div><div class="ef-section-card-body"><p class="ef-hint">Selected users will be allowed to work from this branch. Branch access can be changed later through security administration.</p><div id="efBranchUsers" class="ef-branch-users"></div><div class="ef-toolbar ef-access-save-bar"><button type="button" id="efBranchAssignSave" class="erp-btn erp-btn-secondary" data-security-resource="MST_BRANCH" data-security-action="ASSIGN">SAVE ACCESS FOR SELECTED BRANCH</button></div></div></section><div class="ef-branch-sticky-footer erp-sticky-footer"><div class="ef-footer-left"><div class="ef-step-nav"><button type="button" id="efBranchPrevTab" class="erp-btn erp-btn-ghost" hidden>← PREVIOUS</button><button type="button" id="efBranchNextTab" class="erp-btn erp-btn-ghost">NEXT →</button></div><div data-status class="ef-status"></div></div><div class="erp-footer-actions ef-branch-form-actions"><button type="button" id="efBranchCancel" class="erp-btn erp-btn-secondary">CANCEL</button><button type="button" id="efBranchReset" class="erp-btn erp-btn-ghost">RESET</button><button type="submit" id="efBranchSave" class="erp-btn erp-btn-primary" data-security-resource="MST_BRANCH" data-security-action="CREATE">SAVE NEW BRANCH</button></div></div></form></div></section>`;
 const root=$("efBranchMaster"),userBox=$("efBranchUsers"),branchStamp=$("efBranchActiveStamp");
 const registerView=$("efBranchRegisterView"),formView=$("efBranchFormView");
 const modeTitle=$("efBranchFormModeTitle"),formMainTab=$("efBranchFormMainTab");
 const tabOrder=["ident","address","access"];
 let activeSectionTab="ident",formOpenMode="new",editingBranchSnapshot=null;
 const canCreate=()=>!!window.erpSecurity?.can("MST_BRANCH","CREATE");
 const canEdit=()=>!!window.erpSecurity?.can("MST_BRANCH","EDIT");
 const canAssign=()=>!!window.erpSecurity?.can("MST_BRANCH","ASSIGN");
 function visibleTabs(){return canAssign()?tabOrder:["ident","address"];}
 function refreshBranchProgress(){
  const identFields=["efBranchName","efBranchBilling","efBranchPhone","efBranchEmail"].map(id=>$(id)).filter(Boolean);
  const identFilled=identFields.filter(f=>String(f.value||"").trim()!=="").length;
  const identCountEl=root.querySelector('[data-branch-section-count="ident"]');
  if(identCountEl){
   identCountEl.textContent=`${identFilled} / ${identFields.length} Filled`;
   identCountEl.classList.toggle("is-complete",identFields.length>0&&identFilled===identFields.length);
  }
  const useComp=$("efBranchUseCompanyAddress")?.checked;
  let addrFilled=1,addrTotal=1;
  if(!useComp){
   const addrFields=["efBranchAddress1","efBranchAddress2","efBranchPin","efBranchCity","efBranchState","efBranchCountry"].map(id=>$(id)).filter(Boolean);
   addrTotal=addrFields.length;
   addrFilled=addrFields.filter(f=>String(f.value||"").trim()!=="").length;
  }
  const addrCountEl=root.querySelector('[data-branch-section-count="address"]');
  if(addrCountEl){
   addrCountEl.textContent=useComp?"1 / 1 Inherited":`${addrFilled} / ${addrTotal} Filled`;
   addrCountEl.classList.toggle("is-complete",addrTotal>0&&addrFilled===addrTotal);
  }
  const userInputs=[...userBox.querySelectorAll("input[type=checkbox]")];
  const checkedUsers=userInputs.filter(i=>i.checked).length;
  const accessCountEl=root.querySelector('[data-branch-section-count="access"]');
  if(accessCountEl){
   accessCountEl.textContent=userInputs.length?`${checkedUsers} / ${userInputs.length} Assigned`:"0 Users";
   accessCountEl.classList.toggle("is-complete",userInputs.length>0&&checkedUsers>0);
  }
  const hasAccessPart=canAssign()&&userInputs.length>0;
  const total=identFields.length+addrTotal+(hasAccessPart?1:0);
  const filled=identFilled+addrFilled+(hasAccessPart?(checkedUsers>0?1:0):0);
  const pct=total?Math.round((filled/total)*100):0;
  const fill=$("efBranchOverallFill"),pctEl=$("efBranchOverallPercent"),cntEl=$("efBranchOverallCounts"),track=$("efBranchProgressTrack"),card=$("efBranchFormProgress");
  if(fill)fill.style.width=pct+"%";
  if(pctEl)pctEl.textContent=pct+"%";
  if(cntEl)cntEl.textContent=`${filled} / ${total} Filled · ${total-filled} Remaining`;
  if(track)track.setAttribute("aria-valuenow",String(pct));
  if(card)card.classList.toggle("is-complete",total>0&&filled===total);
 }
 function setMainTab(tab){
  const isReg=tab==="register";
  registerView.hidden=!isReg;formView.hidden=isReg;
  const ctx=root.querySelector(".ef-company-context");
  const mainTabs=root.querySelector(".ef-branch-main-tabs");
  if(ctx)ctx.hidden=!isReg;
  if(mainTabs)mainTabs.hidden=!isReg;
  root.querySelectorAll("[data-branch-main-tab]").forEach(btn=>btn.classList.toggle("active",btn.dataset.branchMainTab===tab));
  host.scrollTo?.(0,0);
 }
 function setSectionTab(name){
  const allowed=visibleTabs();
  const target=allowed.includes(name)?name:allowed[0];
  activeSectionTab=target;
  root.querySelectorAll("[data-branch-page]").forEach(sec=>{sec.hidden=sec.dataset.branchPage!==target;});
  root.querySelectorAll("[data-branch-tab]").forEach(btn=>{btn.classList.toggle("active",btn.dataset.branchTab===target);});
  const idx=allowed.indexOf(target);
  $("efBranchPrevTab").hidden=idx<=0;
  $("efBranchNextTab").hidden=idx<0||idx>=allowed.length-1;
 }
 const showRegister=()=>{
  setMainTab("register");
  if(formMainTab)formMainTab.textContent="CREATE / EDIT BRANCH";
 };
 const showForm=(title,section="ident")=>{
  setMainTab("form");
  if(modeTitle&&title)modeTitle.textContent=title;
  if(formMainTab&&title)formMainTab.textContent=title;
  setSectionTab(section);
  refreshBranchProgress();
 };
 root.querySelectorAll("[data-branch-tab]").forEach(btn=>btn.addEventListener("click",()=>setSectionTab(btn.dataset.branchTab)));
 root.querySelectorAll("[data-branch-main-tab]").forEach(btn=>btn.addEventListener("click",()=>{
  if(btn.dataset.branchMainTab==="register"){editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();}
  else if(formView.hidden){reset();}
  else{setMainTab("form");}
 }));
 $("efBranchPrevTab").onclick=()=>{const allowed=visibleTabs();const i=allowed.indexOf(activeSectionTab);if(i>0)setSectionTab(allowed[i-1]);};
 $("efBranchNextTab").onclick=()=>{const allowed=visibleTabs();const i=allowed.indexOf(activeSectionTab);if(i>=0&&i<allowed.length-1)setSectionTab(allowed[i+1]);};
 $("efBackToBranchRegister").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 $("efBranchCancel").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 root.dataset.screenCode=window.__erpBranchBeforeFY?"MST-BRANCH-SELECT-001":"MST-BRANCH-001";
 let selectedBranchId=null,editingBranchId=null,selectedIsDefault=false,userAccess=[],allBranches=[];
 const showBranch=()=>{if(branchStamp)branchStamp.textContent="CURRENT ENTRY CONTEXT: "+(window.erpBranch?.activeName()||"NOT SELECTED")+" · "+(document.documentElement.dataset.activeBranchCode||"");};
 showBranch();document.addEventListener("erp:branchchange",showBranch);
 const companyName=$("efBranchCompanyName"),companyCode=$("efBranchCompanyCode");
 if(companyName)companyName.textContent=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
 if(companyCode)companyCode.textContent="COMPANY CODE: RJ-CMP-"+String(cid()).padStart(4,"0");
 $("efChangeSelectedCompany").onclick=()=>{const change=$("changeCompanyBtn");if(change)change.click();};
 function renderBranches(){
  const query=$("efBranchSearch").value.trim().toLowerCase();const rows=allBranches.filter(b=>[b.branch_code,b.branch_name,b.billing_name,b.city,b.state].some(v=>String(v||"").toLowerCase().includes(query)));const body=$("efBranchRows");body.replaceChildren();
  if(!rows.length){const tr=el("tr");const td=el("td","","NO BRANCH RECORDS FOUND");td.colSpan=5;tr.append(td);body.append(tr);return;}
  rows.forEach(b=>{const tr=el("tr","ef-branch-row");tr.title="Click to open branch";tr.append(el("td","",b.branch_code||""),el("td","",b.branch_name||""),el("td","",[b.city,b.state].filter(Boolean).join(", ")||"Company address"),el("td","",b.is_default?"HEAD OFFICE":"BRANCH"));const td=el("td","ef-branch-actions");const view=el("button","","VIEW");view.type="button";view.dataset.securityResource="MST_BRANCH";view.dataset.securityAction="VIEW";view.dataset.actionCode="MST-BRANCH-VIEW-003";view.disabled=!window.erpSecurity?.can("MST_BRANCH","VIEW");view.onclick=()=>openBranch(b,"view");const edit=el("button","","EDIT");edit.type="button";edit.dataset.securityResource="MST_BRANCH";edit.dataset.securityAction="EDIT";edit.dataset.actionCode="MST-BRANCH-EDIT-002";edit.disabled=!canEdit();edit.onclick=()=>openBranch(b,"edit");const select=el("button","","SELECT");select.type="button";select.dataset.actionCode="MST-BRANCH-SELECT-004";select.onclick=()=>selectBranch(b,select);const access=el("button","","ACCESS");access.type="button";access.dataset.securityResource="MST_BRANCH";access.dataset.securityAction="ASSIGN";access.hidden=!canAssign();access.onclick=()=>openBranch(b,canEdit()?"edit":"view","access");td.append(view,edit,select,access);tr.append(td);tr.addEventListener("click",ev=>{if(ev.target.closest("button"))return;if(!window.erpSecurity?.can("MST_BRANCH","VIEW")&&!canEdit())return;openBranch(b,canEdit()?"edit":"view");});body.append(tr);});
 }
 function syncAddressMode(){const use=$("efBranchUseCompanyAddress").checked;$("efBranchAddressFields").hidden=use;["efBranchAddress1","efBranchCity","efBranchState"].forEach(id=>$(id).required=!use);refreshBranchProgress();}
 $("efBranchUseCompanyAddress").addEventListener("change",syncAddressMode);
 $("efBranchForm").addEventListener("input",refreshBranchProgress);
 $("efBranchForm").addEventListener("change",refreshBranchProgress);
 function setFormMode(mode,branch){
  formOpenMode=mode;
  const readOnly=mode==="view";
  root.querySelectorAll("#efBranchForm input").forEach(input=>{input.disabled=readOnly||(selectedIsDefault&&input.id==="efBranchName");});
  $("efBranchSave").hidden=readOnly||!(mode==="new"?canCreate():canEdit());
  $("efBranchSave").dataset.securityAction=mode==="new"?"CREATE":"EDIT";$("efBranchSave").dataset.actionCode=mode==="new"?"MST-BRANCH-CREATE-001":"MST-BRANCH-EDIT-002";
  $("efBranchSave").textContent=mode==="new"?"SAVE NEW BRANCH":"SAVE CHANGES";
  $("efBranchReset").hidden=readOnly;
  $("efBranchCancel").textContent=readOnly?"BACK TO REGISTER":"CANCEL";
  $("efBranchAssignSave").hidden=readOnly||!canAssign()||!userBox.querySelector("input");
  $("efBranchAccessTabBtn").hidden=!canAssign();
  if(!canAssign()&&activeSectionTab==="access")setSectionTab("ident");
  if(branch&&branch.is_default)$("efBranchName").title="Head Office name is fixed. Update its legal identity in Company Master.";
  else $("efBranchName").title="";
 }
 function applyBranchValues(b){
  $("efBranchName").value=b.branch_name||"";$("efBranchBilling").value=b.uses_company_billing_name?"":(b.billing_name||"");
  $("efBranchPhone").value=b.uses_company_contact?"":(b.contact_number||"");$("efBranchEmail").value=b.uses_company_contact?"":(b.email||"");
  $("efBranchUseCompanyAddress").checked=!!b.uses_company_address;
  $("efBranchAddress1").value=b.uses_company_address?"":(b.address_line1||"");$("efBranchAddress2").value=b.uses_company_address?"":(b.address_line2||"");
  $("efBranchPin").value=b.uses_company_address?"":(b.pincode||"");$("efBranchCity").value=b.uses_company_address?"":(b.city||"");
  $("efBranchState").value=b.uses_company_address?"":(b.state||"");$("efBranchCountry").value=b.uses_company_address?"India":(b.country||"India");
 }
 function reset(){
  showForm("CREATE BRANCH","ident");editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;selectedBranchId=null;
  root.querySelectorAll("#efBranchForm input").forEach(x=>{x.disabled=false;if(x.type==="checkbox")x.checked=x.id==="efBranchUseCompanyAddress";else if(x.id!=="efBranchCountry")x.value="";});
  $("efBranchCountry").value="India";$("efBranchCode").textContent="NEW BRANCH";syncAddressMode();setFormMode("new");
  $("efBranchSave").hidden=!canCreate();refreshBranchProgress();status(root,"NEW BRANCH ENTRY");
 }
 async function load(preserveStatus=false){
  try{
   const data=await api("/api/branches");allBranches=data.branches||[];
   const users=data.assignableUsers||[];userAccess=data.userAccess||[];
   renderBranches();showRegister();
   userBox.replaceChildren();
   users.forEach(u=>{const label=el("label","ef-branch-user"),input=el("input");input.type="checkbox";input.value=u.user_id;label.append(input,el("span","",u.full_name+" ("+u.username+")"));userBox.append(label);});
   if(!users.length)userBox.append(el("p","ef-hint","NO ACTIVE COMPANY USERS AVAILABLE FOR BRANCH ASSIGNMENT."));
   $("efBranchAssignSave").hidden=!canAssign()||!users.length;
   const active=allBranches.find(b=>String(b.branch_id)===String(window.erpBranch?.activeId()))||allBranches.find(b=>b.is_default)||allBranches[0];
   if(active)selectBranchForAccess(active);
   refreshBranchProgress();
   if(!preserveStatus)status(root,"BRANCH REGISTER LOADED","success");
  }catch(error){status(root,error.message,"error");}
 }
 async function selectBranch(branch,button){
  try{button.disabled=true;await api("/api/branch/select",{branchId:Number(branch.branch_id)});if(window.erpBranch)await window.erpBranch.refresh();
   if(window.__erpBranchBeforeFY){window.__erpBranchBeforeFY=false;const ws=$("erpModuleWorkspace"),detail=$("erpModuleScreen"),period=$("financialPeriodScreen");if(ws)ws.hidden=true;if(detail)detail.hidden=true;if(period)period.hidden=false;host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");host.replaceChildren();document.documentElement.dataset.erpCurrentScreen="financial-period";}
   else{host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");home("MST");}
  }catch(error){status(root,error.message,"error");button.disabled=false;}
 }
 function selectBranchForAccess(branch){
  selectedBranchId=String(branch.branch_id);
  $("efBranchCode").textContent=(branch.branch_code||"")+" · "+branch.branch_name;
  const assigned=new Set(userAccess.filter(x=>String(x.branch_id)===selectedBranchId).map(x=>String(x.user_id)));
  userBox.querySelectorAll("input[type=checkbox]").forEach(input=>input.checked=assigned.has(String(input.value)));
  refreshBranchProgress();
 }
 async function openBranch(branch,mode,section="ident"){
  showForm(mode==="view"?"VIEW BRANCH":"EDIT BRANCH",section);
  try{
   const data=await api("/api/branches/"+branch.branch_id),b=data.branch;
   editingBranchId=String(b.branch_id);selectedBranchId=editingBranchId;selectedIsDefault=!!b.is_default;editingBranchSnapshot=b;
   $("efBranchCode").textContent=(b.branch_code||"")+" · "+b.branch_name;
   applyBranchValues(b);
   syncAddressMode();selectBranchForAccess(b);setFormMode(mode,b);setSectionTab(section);refreshBranchProgress();
   status(root,mode==="view"?"BRANCH DETAILS LOADED":"EDITING BRANCH","success");
  }catch(error){status(root,error.message,"error");}
 }
 $("efBranchSearch").oninput=renderBranches;
 $("efBranchEmail").addEventListener("blur",()=>{$("efBranchEmail").value=$("efBranchEmail").value.trim().toLowerCase();});
 $("efBranchAssignSave").onclick=async()=>{
  if(!selectedBranchId){status(root,"SELECT A BRANCH FIRST","error");return;}
  const btn=$("efBranchAssignSave");btn.disabled=true;
  try{const userIds=[...userBox.querySelectorAll("input:checked")].map(x=>x.value);await api("/api/branches/assign",{branchId:Number(selectedBranchId),userIds});status(root,"BRANCH USER ACCESS UPDATED","success");await load(true);showRegister();}
  catch(error){status(root,error.message,"error");}finally{btn.disabled=false;}
 };
 $("efBranchForm").onsubmit=async event=>{
  event.preventDefault();
  if(formOpenMode==="view")return;
  const branchName=$("efBranchName").value.trim();
  const branchEmail=$("efBranchEmail").value.trim();
  if(!branchName){setSectionTab("ident");$("efBranchName").focus();status(root,"BRANCH NAME IS REQUIRED","error");return;}
  if(branchEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(branchEmail)){setSectionTab("ident");$("efBranchEmail").focus();status(root,"ENTER A VALID EMAIL ADDRESS","error");return;}
  const useCompAddr=$("efBranchUseCompanyAddress").checked;
  if(!useCompAddr){
   if(!$("efBranchAddress1").value.trim()){setSectionTab("address");$("efBranchAddress1").focus();status(root,"ADDRESS LINE 1 IS REQUIRED","error");return;}
   if(!$("efBranchCity").value.trim()){setSectionTab("address");$("efBranchCity").focus();status(root,"CITY IS REQUIRED","error");return;}
   if(!$("efBranchState").value.trim()){setSectionTab("address");$("efBranchState").focus();status(root,"STATE IS REQUIRED","error");return;}
  }
  const btn=$("efBranchSave");btn.disabled=true;
  const payload={branchId:editingBranchId?Number(editingBranchId):undefined,branchName,billingName:$("efBranchBilling").value.trim(),useCompanyAddress:useCompAddr,contactNumber:$("efBranchPhone").value.trim(),email:branchEmail,addressLine1:$("efBranchAddress1").value.trim(),addressLine2:$("efBranchAddress2").value.trim(),pincode:$("efBranchPin").value.trim(),city:$("efBranchCity").value.trim(),state:$("efBranchState").value.trim(),country:$("efBranchCountry").value.trim(),userIds:[...userBox.querySelectorAll("input:checked")].map(x=>x.value)};
  try{
   const wasEditing=!!editingBranchId;
   const saved=await api(wasEditing?"/api/branches/update":"/api/branches/create",payload);
   selectedBranchId=String(saved.branch.branch_id);$("efBranchCode").textContent=saved.branch.branch_code+" · "+saved.branch.branch_name;
   if(!wasEditing){await api("/api/branch/select",{branchId:saved.branch.branch_id});if(window.erpBranch)await window.erpBranch.refresh();}
   editingBranchId=null;editingBranchSnapshot=null;
   status(root,wasEditing?"BRANCH UPDATED SUCCESSFULLY":"BRANCH CREATED SUCCESSFULLY","success");
   await load(true);showRegister();
  }catch(error){status(root,error.message,"error");}
  finally{btn.disabled=false;}
 };
 $("efBranchNew").onclick=reset;
 $("efBranchReset").onclick=()=>{
  if(formOpenMode==="edit"&&editingBranchSnapshot){
   applyBranchValues(editingBranchSnapshot);syncAddressMode();selectBranchForAccess(editingBranchSnapshot);refreshBranchProgress();status(root,"RESTORED SAVED BRANCH DETAILS");
  }else{reset();}
 };
 $("efBranchRefresh").onclick=()=>load();
 $("efBranchTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("efBackToMaster").onclick=()=>{host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");if(window.__erpBranchBeforeFY){window.__erpBranchBeforeFY=false;const erp=$("erpWorkspace");if(erp)erp.hidden=true;const gateway=$("erpGateway");if(gateway)gateway.hidden=true;const companyPanel=$("companyAccessPanel");if(companyPanel)companyPanel.hidden=false;}else{home("MST");}};
 load();
}

function enquiry(){
 if(typeof window.erpEnquiryModule==="function") return window.erpEnquiryModule({api,cid,home,status});
}
function customer(){
 if(typeof window.erpCustomerModule==="function") return window.erpCustomerModule({api,cid,home,status});
}

window.erpForms={openBranchMaster:branchMaster,openCustomerMaster:customer,openEnquiryForm:enquiry};
 function lookup(inputId,type,addButton){
 let timer;
 const input=$(inputId),box=$(inputId+"Box");
 input.addEventListener("input",()=>{
  clearTimeout(timer);const query=input.value.trim();
  timer=setTimeout(async()=>{
   if(!query){box.hidden=true;return;}
   try{
    const data=await api("/api/lookup-master?type="+type+"&q="+encodeURIComponent(query));
    box.replaceChildren();
    data.values.forEach(value=>{
     const button=el("button","ef-suggestion",value.lookup_value);button.type="button";
     button.onclick=()=>{input.value=value.lookup_value;box.hidden=true;};
     box.append(button);
    });
    box.hidden=!data.values.length;
   }catch{box.hidden=true;}
  },180);
 });
 if(addButton){
  addButton.onclick=async()=>{
   const value=input.value.trim();if(!value)return alert("Pehle value type karo.");
   try{const data=await api("/api/lookup-master",{type,value});input.value=data.value.lookup_value;box.hidden=true;}
   catch(error){alert(error.message);}
  };
 }
}
})();