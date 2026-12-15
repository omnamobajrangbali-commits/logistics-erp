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
  host.classList.remove("ef-fullscreen-host");host.replaceChildren();
 if(code==="CRM"){
  host.innerHTML='<section class="ef-window ef-module-home"><header class="ef-title">CUSTOMER RELATIONSHIP MANAGEMENT <span class="ef-screen-code">CRM WORKSPACE</span></header><div class="ef-module-launch-grid"><button type="button" id="efOpenEnquiry" class="ef-launch-card" data-security-resource="OPS_ENQUIRY" data-security-action="OPEN" data-form-code="ENQ-01" data-action-code="OPS-ENQUIRY-OPEN-001"><span class="ef-launch-no">01</span><span class="ef-launch-copy"><strong>ENQUIRY FORM</strong><small>Capture customer requirements and transport enquiries</small><em>FORM ID · ENQ-01</em></span><span class="ef-launch-arrow">›</span></button></div></section>';
  $("efOpenEnquiry").onclick=enquiry;
 }
 if(code==="MST"){
  host.innerHTML='<section class="ef-window ef-module-home"><header class="ef-title">MASTER DATA MANAGEMENT <span class="ef-screen-code">MASTER WORKSPACE</span></header><div class="ef-module-launch-grid"><button type="button" id="efOpenCustomer" class="ef-launch-card" data-security-resource="MST_CUSTOMER" data-security-action="OPEN" data-form-code="CUS-01" data-action-code="MST-CUSTOMER-OPEN-001"><span class="ef-launch-no">01</span><span class="ef-launch-copy"><strong>CUSTOMER MASTER</strong><small>Maintain verified customer identity, contacts and statutory details</small><em>FORM ID · CUS-01</em></span><span class="ef-launch-arrow">›</span></button></div></section>';
  $("efOpenCustomer").onclick=customer;
 }
}
document.addEventListener("click",event=>{
 const card=event.target.closest?.(".erp-module-card[data-module-code]");
 if(card)setTimeout(()=>home(card.dataset.moduleCode),0);
});

function branchMaster(){
 if(!cid())return;
 const host=$("companyModuleContainer");host.classList.add("ef-fullscreen-host");
 host.innerHTML=`<section class="ef-window" id="efBranchMaster" data-resource-code="MST_BRANCH" data-form-code="MST_BRANCH" data-screen-code="MST-BRANCH-001"><header class="ef-title">BRANCH MASTER <button type="button" id="efBackToMaster" class="ef-back-to-fy">← BACK</button><span class="ef-branch-stamp" id="efBranchActiveStamp">ACTIVE BRANCH</span></header><div class="ef-company-context"><div><span>SELECTED COMPANY</span><strong id="efBranchCompanyName"></strong><small id="efBranchCompanyCode"></small></div><button type="button" id="efChangeSelectedCompany" class="ef-change-company">CHANGE COMPANY</button></div><nav class="ef-tabs ef-branch-main-tabs" role="tablist"><button type="button" class="active" data-branch-main-tab="register">BRANCH REGISTER</button><button type="button" id="efBranchFormMainTab" data-branch-main-tab="form">CREATE / EDIT BRANCH</button></nav><div id="efBranchRegisterView" class="ef-branch-register-view"><div class="ef-toolbar"><button id="efBranchNew" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-action-code="MST-BRANCH-CREATE-001">+ CREATE BRANCH</button><button id="efBranchRefresh">REFRESH</button></div><div class="ef-register ef-register-full"><h3>BRANCH REGISTER</h3><input id="efBranchSearch" type="search" placeholder="Search branch code, name or city"><div class="ef-table-wrap ef-branch-register-wrap"><table class="ef-table ef-branch-register"><thead><tr><th>BRANCH CODE</th><th>BRANCH NAME</th><th>LOCATION</th><th>TYPE</th><th>ACTIONS</th></tr></thead><tbody id="efBranchRows"></tbody></table></div></div><div data-status class="ef-status"></div></div><div id="efBranchFormView" class="ef-branch-form-view" hidden><div class="ef-branch-form-toolbar"><div><span>BRANCH MASTER</span><strong id="efBranchFormModeTitle">CREATE BRANCH</strong><small class="ef-code">BRANCH ID: <b id="efBranchCode">NEW BRANCH</b></small></div><button type="button" id="efBackToBranchRegister" class="ef-back-to-fy">← BACK TO BRANCH REGISTER</button></div><form id="efBranchForm" data-resource-code="MST_BRANCH" data-form-code="MST_BRANCH" novalidate><section class="company-form-progress ef-branch-progress" id="efBranchFormProgress" aria-label="Branch form completion"><div class="company-progress-header"><div class="company-progress-title-group"><span class="company-progress-eyebrow">BRANCH REGISTRATION</span><strong class="company-progress-title">OVERALL FORM COMPLETION</strong></div><div class="company-progress-meter-group"><div class="company-progress-meta"><span class="company-progress-counts" id="efBranchOverallCounts">0 / 0 Filled</span><span class="company-progress-percent" id="efBranchOverallPercent">0%</span></div><div class="company-progress-track" id="efBranchProgressTrack" role="progressbar" aria-label="Overall branch form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span id="efBranchOverallFill"></span></div></div></div></section><nav class="ef-tabs ef-branch-section-tabs" role="tablist"><button type="button" class="active" data-branch-tab="ident">01 · BRANCH IDENTIFICATION</button><button type="button" data-branch-tab="address">02 · BRANCH ADDRESS</button><button type="button" id="efBranchAccessTabBtn" data-branch-tab="access">03 · USER BRANCH ACCESS</button></nav><section class="ef-page ef-section-card" data-branch-page="ident"><div class="ef-section-card-head"><div class="ef-section-head-left"><span class="ef-section-badge">01</span><div class="ef-section-head-copy"><h3>BRANCH IDENTIFICATION</h3><p>Official branch name, billing identity, and contact information</p></div></div><span class="ef-section-pill" data-branch-section-count="ident">0 / 4 Filled</span></div><div class="ef-section-card-body"><div class="ef-grid">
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
   if(window.__erpBranchBeforeFY){window.__erpBranchBeforeFY=false;const ws=$("erpModuleWorkspace"),detail=$("erpModuleScreen"),period=$("financialPeriodScreen");if(ws)ws.hidden=true;if(detail)detail.hidden=true;if(period)period.hidden=false;host.classList.remove("ef-fullscreen-host");host.replaceChildren();document.documentElement.dataset.erpCurrentScreen="financial-period";}
   else{host.classList.remove("ef-fullscreen-host");home("MST");}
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
 $("efBackToMaster").onclick=()=>{host.classList.remove("ef-fullscreen-host");if(window.__erpBranchBeforeFY){window.__erpBranchBeforeFY=false;const erp=$("erpWorkspace");if(erp)erp.hidden=true;const gateway=$("erpGateway");if(gateway)gateway.hidden=true;const companyPanel=$("companyAccessPanel");if(companyPanel)companyPanel.hidden=false;}else{home("MST");}};
 load();
}

window.erpForms={openBranchMaster:branchMaster};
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
function enquiry(){
 const host=$("companyModuleContainer");if(!cid())return;host.classList.add("ef-fullscreen-host");
 host.innerHTML='<section class="ef-window" id="efEnq" data-resource-code="OPS_ENQUIRY" data-form-code="ENQ-01" data-screen-code="CRM-ENQUIRY-001"><header class="ef-title">NEW ENQUIRY · CRM <span class="ef-branch-stamp" id="efEntryBranch">ACTIVE BRANCH</span><button type="button" id="efCloseEnquiry" class="ef-back-to-fy">← BACK TO CRM</button></header><div class="ef-toolbar"><button id="efReset">NEW ENQUIRY</button><button id="efSave" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE" data-action-code="OPS-ENQUIRY-ENTRY-002">SAVE ENQUIRY</button></div><div class="ef-body">'+
 '<section class="ef-section"><h3>01 · ENQUIRY BASIC DETAILS</h3><div class="ef-grid">'+
 '<label class="ef-field"><span>ENQUIRY ID</span><input id="efId" readonly placeholder="Generated after save"></label><label class="ef-field"><span>ENQUIRY DATE & TIME</span><input id="efDate" readonly></label>'+
 '<div class="ef-field ef-customer"><label>CUSTOMER / PARTY NAME *</label><input id="efParty" autocomplete="off" placeholder="Search existing customer"><div id="efPartyBox" class="ef-suggest" hidden></div><button id="efCreateCustomer" type="button" hidden>+ CREATE NEW CUSTOMER</button><input id="efPartyId" type="hidden"></div>'+
 '<div class="ef-field"><label>LEAD / ENQUIRY SOURCE</label><input id="efSource" autocomplete="off"><div id="efSourceBox" class="ef-suggest" hidden></div><button id="efAddSource" type="button">+ ADD TO MASTER</button></div>'+
 '<label class="ef-field"><span>CONTACT PERSON NAME *</span><input id="efPerson" required></label><label class="ef-field"><span>MOBILE NUMBER *</span><input id="efMobile" type="tel" required></label><label class="ef-field"><span>DESIGNATION</span><input id="efDesignation"></label><label class="ef-field"><span>EMAIL ID</span><input id="efEmail" type="email"></label></div>'+
 '<div id="efNewCustomerBox" class="ef-inline" hidden><b>NEW CUSTOMER BASIC DETAILS</b><p class="ef-hint">Enquiry save karte hi Customer Master mein permanent Customer ID banega.</p><div class="ef-grid">'+
 '<label class="ef-field"><span>TYPE OF COMPANY</span><input id="efCompanyType" autocomplete="off"><div id="efCompanyTypeBox" class="ef-suggest" hidden></div><button id="efAddCompanyType" type="button">+ ADD TO MASTER</button></label>'+
 '<label class="ef-field"><span>COMPANY PIN CODE</span><input id="efCompanyPin" maxlength="6"></label><label class="ef-field"><span>COMPANY CITY</span><input id="efCompanyCity"></label><label class="ef-field"><span>COMPANY STATE</span><input id="efCompanyState"></label>'+
 '<label class="ef-field"><span>COMPANY EMAIL</span><input id="efCompanyEmail" type="email"></label><label class="ef-field"><span>COMPANY CONTACT NO</span><input id="efCompanyPhone" type="tel"></label><label class="ef-field ef-full"><span>COMPANY ADDRESS</span><input id="efCompanyAddress"></label></div></div></section>'+
 '<section class="ef-section"><h3>02 · ROUTE & LOCATION DETAILS</h3><div class="ef-route"><div><h4>LOADING (FROM)</h4><div class="ef-grid"><label class="ef-field"><span>PIN CODE *</span><input id="efFromPin" maxlength="6" required></label><label class="ef-field"><span>CITY / DISTRICT</span><input id="efFromCity"></label><label class="ef-field"><span>STATE</span><input id="efFromState"></label><label class="ef-field"><span>LANDMARK</span><input id="efFromLandmark"></label></div></div><div><h4>UNLOADING (TO)</h4><div class="ef-grid"><label class="ef-field"><span>PIN CODE *</span><input id="efToPin" maxlength="6" required></label><label class="ef-field"><span>CITY / DISTRICT</span><input id="efToCity"></label><label class="ef-field"><span>STATE</span><input id="efToState"></label><label class="ef-field"><span>LANDMARK</span><input id="efToLandmark"></label></div></div></div></section>'+
 '<section class="ef-section"><h3>03 · MATERIAL & CARGO DETAILS</h3><div class="ef-grid"><div class="ef-field"><label>MATERIAL / COMMODITY NAME *</label><input id="efMaterial" autocomplete="off"><div id="efMaterialBox" class="ef-suggest" hidden></div><button id="efAddMaterial" type="button">+ ADD TO MASTER</button></div><div class="ef-field"><label>PACKAGING TYPE</label><input id="efPackaging" autocomplete="off"><div id="efPackagingBox" class="ef-suggest" hidden></div><button id="efAddPackaging" type="button">+ ADD TO MASTER</button></div><label class="ef-field"><span>HEIGHT</span><input id="efHeight" type="number" min="0" step=".001"></label><label class="ef-field"><span>WIDTH</span><input id="efWidth" type="number" min="0" step=".001"></label><label class="ef-field"><span>LENGTH</span><input id="efLength" type="number" min="0" step=".001"></label><label class="ef-field"><span>WEIGHT (TON)</span><input id="efWeight" type="number" min="0" step=".001"></label></div></section>'+
 '<section class="ef-section"><h3>04 · VEHICLE & SCHEDULE REQUIREMENT</h3><div class="ef-grid"><div class="ef-field"><label>LOAD TYPE</label><input id="efLoadType" value="FTL" autocomplete="off"><div id="efLoadTypeBox" class="ef-suggest" hidden></div><button id="efAddLoadType" type="button">+ ADD TO MASTER</button></div><div class="ef-field"><label>REQUIRED TRUCK TYPE</label><input id="efTruckType" autocomplete="off"><div id="efTruckTypeBox" class="ef-suggest" hidden></div><button id="efAddTruckType" type="button">+ ADD TO MASTER</button></div><label class="ef-field"><span>NO. OF TRUCKS REQUIRED</span><input id="efTruckCount" type="number" min="1" step="1"></label><label class="ef-field"><span>EXPECTED LOADING DATE</span><input id="efLoadDate" type="date"></label><label class="ef-field"><span>TARGET / EXPECTED RATE (₹)</span><input id="efRate" type="number" min="0" step=".01"></label></div></section><div data-status class="ef-status"></div></div></section>';
 const root=$("efEnq");let searchTimer,creating=false;
 const enquiryFieldCodes={efId:"ENQUIRY_ID",efDate:"ENQUIRY_DATETIME",efParty:"CUSTOMER_NAME",efPartyId:"CUSTOMER_ID",efPerson:"CONTACT_PERSON",efMobile:"MOBILE",efDesignation:"DESIGNATION",efEmail:"EMAIL",efSource:"LEAD_SOURCE",efFromPin:"FROM_PINCODE",efFromCity:"FROM_CITY",efFromState:"FROM_STATE",efFromLandmark:"FROM_LANDMARK",efToPin:"TO_PINCODE",efToCity:"TO_CITY",efToState:"TO_STATE",efToLandmark:"TO_LANDMARK",efMaterial:"MATERIAL_NATURE",efPackaging:"PACKAGING_TYPE",efHeight:"CARGO_HEIGHT",efWidth:"CARGO_WIDTH",efLength:"CARGO_LENGTH",efWeight:"WEIGHT_TON",efLoadType:"LOAD_TYPE",efTruckType:"TRUCK_TYPE",efTruckCount:"NO_OF_TRUCKS",efLoadDate:"EXPECTED_LOADING_DATE",efRate:"EXPECTED_RATE"};
 Object.entries(enquiryFieldCodes).forEach(([id,code])=>{const field=$(id);if(field){field.dataset.resourceCode="OPS_ENQUIRY";field.dataset.fieldCode="OPS_ENQUIRY_"+code;}});
 const customerFieldCodes={efCompanyType:"BUSINESS_CONSTITUTION",efCompanyPin:"PINCODE",efCompanyCity:"CITY",efCompanyState:"STATE",efCompanyEmail:"COMPANY_EMAIL",efCompanyPhone:"COMPANY_PHONE",efCompanyAddress:"COMPANY_ADDRESS"};
 Object.entries(customerFieldCodes).forEach(([id,code])=>{const field=$(id);if(field){field.dataset.resourceCode="MST_CUSTOMER";field.dataset.fieldCode="MST_CUSTOMER_"+code;}});

 const branchStamp=$("efEntryBranch");
 const showBranch=()=>{if(branchStamp)branchStamp.textContent="ENTRY BRANCH: "+(window.erpBranch?.activeName()||"NOT SELECTED")+" · "+(document.documentElement.dataset.activeBranchCode||"");};
 showBranch();document.addEventListener("erp:branchchange",showBranch);
 const stamp=()=>$("efDate").value=new Date().toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
 function reset(){root.querySelectorAll("input").forEach(input=>{if(!["efId","efDate","efLoadType"].includes(input.id))input.value="";});$("efId").value="";$("efLoadType").value="FTL";$("efPartyId").value="";$("efNewCustomerBox").hidden=true;$("efCreateCustomer").hidden=true;creating=false;stamp();status(root,"");}
 $("efParty").oninput=()=>{
  clearTimeout(searchTimer);creating=false;$("efPartyId").value="";const query=$("efParty").value.trim();
  searchTimer=setTimeout(async()=>{
   const box=$("efPartyBox");if(query.length<2){box.hidden=true;$("efCreateCustomer").hidden=true;return;}
   try{
    const data=await api("/api/enquiry/customers?q="+encodeURIComponent(query));box.replaceChildren();
    data.customers.forEach(customer=>{
     const button=el("button","ef-suggestion");button.type="button";button.append(el("b","",customer.customer_name),el("small","",customer.customer_code||("CUS-"+customer.customer_id)));
     button.onclick=()=>{$("efParty").value=customer.customer_name;$("efPartyId").value=customer.customer_id;$("efPerson").value=customer.contact_person||"";$("efMobile").value=customer.mobile||"";$("efDesignation").value=customer.designation||"";$("efEmail").value=customer.email||"";$("efCompanyType").value=customer.business_constitution||"";$("efCompanyPin").value=customer.pincode||"";$("efCompanyCity").value=customer.city||"";$("efCompanyState").value=customer.state||"";$("efCompanyEmail").value=customer.company_email||"";$("efCompanyPhone").value=customer.company_phone||"";$("efCompanyAddress").value=customer.company_address||"";box.hidden=true;$("efCreateCustomer").hidden=true;$("efNewCustomerBox").hidden=true;};
     box.append(button);
    });
    box.hidden=!data.customers.length;$("efCreateCustomer").hidden=data.customers.some(c=>c.customer_name.toLowerCase()===query.toLowerCase());
   }catch(error){status(root,error.message,"error");}
  },220);
 };
 $("efCreateCustomer").onclick=()=>{creating=true;$("efNewCustomerBox").hidden=false;$("efCreateCustomer").hidden=true;$("efPartyId").value="";};
 lookup("efSource","LEAD_SOURCE",$("efAddSource"));
 lookup("efMaterial","MATERIAL",$("efAddMaterial"));
 lookup("efPackaging","PACKAGING",$("efAddPackaging"));
 lookup("efLoadType","LOAD_TYPE",$("efAddLoadType"));
 lookup("efTruckType","TRUCK_TYPE",$("efAddTruckType"));
 lookup("efCompanyType","COMPANY_TYPE",$("efAddCompanyType"));
 async function pin(inputId,cityId,stateId){
  const value=$(inputId).value.trim();if(!/^\d{6}$/.test(value))return;
  try{const response=await (window.erpPreviewDemo?.fetch||window.fetch)("/api/pincode/"+value,{cache:"no-store"});const data=await response.json();if(data.Status==="Success"&&data.PostOffice?.length){$(cityId).value=data.PostOffice[0].District||data.PostOffice[0].Name||"";$(stateId).value=data.PostOffice[0].State||"";}}
  catch{status(root,"PIN CODE LOOKUP FAILED. CITY / STATE MANUALLY ENTER KARO.","error");}
 }
 $("efFromPin").onblur=()=>pin("efFromPin","efFromCity","efFromState");
 $("efToPin").onblur=()=>pin("efToPin","efToCity","efToState");
 $("efCompanyPin").onblur=()=>pin("efCompanyPin","efCompanyCity","efCompanyState");
 $("efSave").onclick=async()=>{
  const required=[["efParty","CUSTOMER / PARTY NAME"],["efPerson","CONTACT PERSON"],["efMobile","MOBILE NUMBER"],["efFromPin","LOADING PIN CODE"],["efToPin","UNLOADING PIN CODE"],["efMaterial","MATERIAL / COMMODITY"]];
  for(const [id,label] of required)if(!$(id).value.trim()){status(root,label+" REQUIRED","error");$(id).focus();return;}
  if(!/^\d{6}$/.test($("efFromPin").value.trim())||!/^\d{6}$/.test($("efToPin").value.trim())){status(root,"VALID 6-DIGIT LOADING AND UNLOADING PIN REQUIRED","error");return;}
  if(!$("efPartyId").value&&!creating){status(root,"EXISTING CUSTOMER SELECT KARO YA + CREATE NEW CUSTOMER CLICK KARO","error");return;}
  if(creating&&$("efCompanyPin").value&&!/^\d{6}$/.test($("efCompanyPin").value.trim())){status(root,"CUSTOMER COMPANY PIN CODE INVALID","error");return;}
  const data={companyId:Number(cid()),customerId:$("efPartyId").value||null,customerName:$("efParty").value.trim(),leadSource:$("efSource").value||null,contactPerson:$("efPerson").value.trim(),mobile:$("efMobile").value.trim(),designation:$("efDesignation").value||null,email:$("efEmail").value||null,fromPin:$("efFromPin").value.trim(),fromCity:$("efFromCity").value||null,fromState:$("efFromState").value||null,fromLandmark:$("efFromLandmark").value||null,toPin:$("efToPin").value.trim(),toCity:$("efToCity").value||null,toState:$("efToState").value||null,toLandmark:$("efToLandmark").value||null,materialNature:$("efMaterial").value.trim(),packagingType:$("efPackaging").value||null,cargoHeight:$("efHeight").value||null,cargoWidth:$("efWidth").value||null,cargoLength:$("efLength").value||null,weightTon:$("efWeight").value||null,loadType:$("efLoadType").value||null,truckType:$("efTruckType").value||null,noOfTrucks:$("efTruckCount").value||null,expectedLoadingDate:$("efLoadDate").value||null,expectedRate:$("efRate").value||null};
  if(creating)Object.assign(data,{companyType:$("efCompanyType").value||null,companyEmail:$("efCompanyEmail").value||null,companyPhone:$("efCompanyPhone").value||null,companyAddress:$("efCompanyAddress").value||null,customerPin:$("efCompanyPin").value||null,customerCity:$("efCompanyCity").value||null,customerState:$("efCompanyState").value||null});
  $("efSave").disabled=true;
  try{const result=await api("/api/enquiry",data);$("efId").value="ENQ-"+String(result.enquiryId).padStart(7,"0");$("efPartyId").value=result.customerId;creating=false;status(root,"ENQUIRY SAVED · "+$("efId").value+" · CUSTOMER ID "+result.customerId,"success");}
  catch(error){status(root,error.message,"error");}
  finally{$("efSave").disabled=false;}
 };
 $("efCloseEnquiry").onclick=()=>{host.classList.remove("ef-fullscreen-host");home("CRM");};
 $("efReset").onclick=reset;reset();
}
async function register(){
 try{
  const data=await api("/api/enquiries/"+encodeURIComponent(cid()));const host=$("companyModuleContainer");host.classList.add("ef-fullscreen-host");
  host.innerHTML='<section class="ef-window"><header class="ef-title">ENQUIRY REGISTER</header><div class="ef-toolbar"><button id="efBack">← BACK TO ENQUIRY</button></div><div class="ef-table-wrap"><table class="ef-table"><thead><tr><th>ID</th><th>DATE</th><th>CUSTOMER</th><th>FROM</th><th>TO</th><th>MATERIAL</th><th>TRUCK</th></tr></thead><tbody id="efRows"></tbody></table></div></section>';
  data.enquiries.forEach(row=>{const tr=el("tr");["ENQ-"+String(row.enquiry_id).padStart(7,"0"),row.enquiry_datetime||row.created_at,row.customer_name,[row.from_city,row.from_state].filter(Boolean).join(", "),[row.to_city,row.to_state].filter(Boolean).join(", "),row.material_nature,row.truck_type].forEach(value=>tr.append(el("td","",value==null?"":String(value))));$("efRows").append(tr);});
  $("efBack").onclick=enquiry;
 }catch(error){$("companyModuleContainer").textContent=error.message;}
}
const customerBasic=[["customer_name","COMPANY NAME","text"],["business_constitution","TYPE OF COMPANY","lookup"],["trade_name","TRADE NAME","text"],["nature_of_business","NATURE OF BUSINESS","lookup"],["pincode","PIN CODE","text"],["city","CITY","text"],["state","STATE","text"],["company_address","ADDRESS","text"],["company_email","COMPANY EMAIL ID","email"],["company_phone","COMPANY CONTACT NO","tel"]];
const customerContact=[["contact_person","PERSON NAME","text"],["mobile","CONTACT NO","tel"],["contact_phone","PHONE NO","tel"],["designation","DESIGNATION","text"],["email","EMAIL ID","email"]];
const customerDocs=[["pan","PAN NO"],["gstin","GSTIN / VAT / CST"],["cin_llpin","CIN / COMPANY ESTABLISHMENT NO"],["udyam_number","MSME / UDYAM"],["tan_number","TAN NO"],["epfo_registration_number","EPFO REGISTRATION NO"],["esic_registration_number","ESIC REGISTRATION NO"],["iec_number","IEC NUMBER"],["factory_licence_number","FACTORY LICENCE NUMBER"],["shops_establishment_number","SHOPS & ESTABLISHMENT"],["trade_licence_number","TRADE LICENCE"],["fssai_licence_number","FSSAI LICENCE"],["pollution_consent_number","POLLUTION CONTROL BOARD CONSENT"]];
function customer(){
 if(!cid())return;const host=$("companyModuleContainer");host.classList.add("ef-fullscreen-host");
 host.innerHTML='<section class="ef-window" id="efCustomer" data-resource-code="MST_CUSTOMER" data-form-code="MST_CUSTOMER" data-screen-code="MST-CUSTOMER-001"><header class="ef-title">CUSTOMER MASTER <span class="ef-branch-stamp" id="efCustomerBranch">ACTIVE BRANCH</span><button type="button" id="efCloseCustomer" class="ef-back-to-fy">← BACK TO MASTER</button></header><div class="ef-toolbar"><button id="efNew" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-action-code="MST-CUSTOMER-CREATE-002">+ NEW CUSTOMER</button><button id="efSaveCustomer" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-action-code="MST-CUSTOMER-CREATE-002">SAVE CUSTOMER</button><button id="efRefresh" data-security-resource="MST_CUSTOMER" data-security-action="VIEW">REFRESH</button></div><div class="ef-layout"><aside class="ef-register"><h3>CUSTOMER REGISTER</h3><input id="efSearch" placeholder="Search company, customer code, PAN, GSTIN"><div id="efRows"></div></aside><main class="ef-editor"><div class="ef-code">CUSTOMER ID: <b id="efCode">NEW CUSTOMER</b></div><nav class="ef-tabs"><button data-tab="basic" class="active">1 · COMPANY BASIC DETAILS</button><button data-tab="contact">2 · CONTACT PERSON</button><button data-tab="statutory">3 · STATUTORY DETAILS</button><button data-tab="attachment">4 · ATTACHMENT</button></nav><section class="ef-page" data-page="basic"><div class="ef-grid" id="efBasic"></div></section><section class="ef-page" data-page="contact" hidden><div class="ef-grid" id="efContact"></div></section><section class="ef-page" data-page="statutory" hidden><p class="ef-hint">Har document ke liye YES / NO select karo. YES par number field khulega.</p><div id="efStatutory"></div></section><section class="ef-page" data-page="attachment" hidden><p class="ef-warning">Private document storage abhi configure nahi hai. Isliye file upload ko disabled rakha hai; koi file save hone ka galat claim nahi hoga.</p><div id="efAttachments"></div></section><div data-status class="ef-status"></div></main></div></section>';
 const root=$("efCustomer");let selected=null;
 const branchStamp=$("efCustomerBranch");
 const showBranch=()=>{if(branchStamp)branchStamp.textContent="ACTIVE BRANCH: "+(window.erpBranch?.activeName()||"NOT SELECTED")+" · "+(document.documentElement.dataset.activeBranchCode||"");};
 showBranch();document.addEventListener("erp:branchchange",showBranch);
 function addFields(fields,target){
  fields.forEach(([key,label,type])=>{
   const wrap=el("label","ef-field");wrap.append(el("span","",label));
   const input=el("input");input.id="efc_"+key;input.type=type==="lookup"?"text":type;input.maxLength=250;input.dataset.resourceCode="MST_CUSTOMER";input.dataset.fieldKey=key;input.dataset.fieldCode="MST_CUSTOMER_"+key.toUpperCase();wrap.append(input);
   if(type==="lookup"){
    const lookupType=key==="business_constitution"?"COMPANY_TYPE":"NATURE_OF_BUSINESS";
    const box=el("div","ef-suggest");box.id=input.id+"Box";box.hidden=true;wrap.append(box);
    const add=el("button","","+ ADD TO MASTER");add.type="button";wrap.append(add);lookup(input.id,lookupType,add);
   }
   $(target).append(wrap);
  });
 }
 addFields(customerBasic,"efBasic");addFields(customerContact,"efContact");
 customerDocs.forEach(([key,label])=>{
  const row=el("div","ef-doc-row");row.append(el("strong","",label));
  const yes=el("select");yes.id="efyes_"+key;yes.innerHTML='<option value="">SELECT YES / NO</option><option value="true">YES</option><option value="false">NO</option>';
  const input=el("input");input.id="efc_"+key;input.placeholder=label;input.hidden=true;input.dataset.resourceCode="MST_CUSTOMER";input.dataset.fieldKey=key;input.dataset.fieldCode="MST_CUSTOMER_"+key.toUpperCase();
  yes.onchange=()=>{input.hidden=yes.value!=="true";if(yes.value==="false")input.value="";};
  row.append(yes,input);$("efStatutory").append(row);
  const attachment=el("div","ef-doc-row");attachment.append(el("strong","",label+" ATTACHMENT"));
  const file=el("input");file.type="file";file.disabled=true;file.id="eff_"+key;attachment.append(file);$("efAttachments").append(attachment);
  yes.addEventListener("change",()=>file.disabled=yes.value!=="true");
 });
 function page(name){root.querySelectorAll("[data-page]").forEach(item=>item.hidden=item.dataset.page!==name);root.querySelectorAll("[data-tab]").forEach(item=>item.classList.toggle("active",item.dataset.tab===name));}
 root.querySelectorAll("[data-tab]").forEach(button=>button.onclick=()=>page(button.dataset.tab));
 function reset(){
  selected=null;$("efSaveCustomer").dataset.actionCode="MST-CUSTOMER-CREATE-002";$("efSaveCustomer").dataset.securityAction="CREATE";$("efSaveCustomer").hidden=!window.erpSecurity?.can("MST_CUSTOMER","CREATE");$("efNew").hidden=!window.erpSecurity?.can("MST_CUSTOMER","CREATE");root.querySelectorAll("input").forEach(input=>{if(input.type!=="file")input.value="";});
  customerDocs.forEach(([key])=>{const select=$("efyes_"+key);select.value="";$("efc_"+key).hidden=true;$("eff_"+key).disabled=true;});
  $("efCode").textContent="NEW CUSTOMER";page("basic");status(root,"");
 }
 async function list(){
  try{
   const data=await api("/api/customer-master?q="+encodeURIComponent($("efSearch").value.trim()));$("efRows").replaceChildren();
   data.customers.forEach(record=>{
    const button=el("button","ef-customer-row");button.type="button";button.append(el("b","",record.customer_name),el("small","",(record.customer_code||("CUS-"+record.customer_id))+(record.branch_code?" · "+record.branch_code+" "+(record.branch_name||""):"")));
    button.onclick=()=>open(record.customer_id);$("efRows").append(button);
   });
  }catch(error){status(root,error.message,"error");}
 }
 async function open(id){
  try{
   const data=await api("/api/customer-master/"+id),record=data.customer;selected=record.customer_id;
   [...customerBasic,...customerContact].forEach(([key])=>{const input=$("efc_"+key);if(input)input.value=record[key]||"";});
   const flags=record.statutory_applicability||{};
   customerDocs.forEach(([key])=>{const select=$("efyes_"+key);select.value=flags[key]===true?"true":flags[key]===false?"false":"";$("efc_"+key).value=record[key]||"";$("efc_"+key).hidden=select.value!=="true";$("eff_"+key).disabled=select.value!=="true";});
   $("efCode").textContent=record.customer_code||("CUS-"+String(record.customer_id).padStart(6,"0"));$("efSaveCustomer").dataset.actionCode="MST-CUSTOMER-EDIT-003";$("efSaveCustomer").dataset.securityAction="EDIT";$("efSaveCustomer").dataset.securityAction="EDIT";page("basic");status(root,"CUSTOMER LOADED","success");
  }catch(error){status(root,error.message,"error");}
 }
 async function save(){
  const payload={customer_id:selected,statutory_applicability:{}};
  [...customerBasic,...customerContact].forEach(([key])=>payload[key]=$("efc_"+key).value.trim()||null);
  customerDocs.forEach(([key])=>{const answer=$("efyes_"+key).value;payload.statutory_applicability[key]=answer==="true";payload[key]=answer==="true"?$("efc_"+key).value.trim()||null:null;});
  if(!payload.customer_name){status(root,"COMPANY NAME REQUIRED","error");page("basic");return;}
  if(payload.pan&&!/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(payload.pan)){status(root,"INVALID PAN FORMAT","error");page("statutory");return;}
  if(payload.pincode&&!/^\d{6}$/.test(payload.pincode)){status(root,"PIN CODE MUST BE 6 DIGITS","error");page("basic");return;}
  $("efSaveCustomer").disabled=true;
  try{
   const data=await api("/api/customer-master/save",payload);selected=data.customer.customer_id;$("efSaveCustomer").dataset.actionCode="MST-CUSTOMER-EDIT-003";
   $("efCode").textContent=data.customer.customer_code||("CUS-"+selected);status(root,"CUSTOMER SAVED SUCCESSFULLY","success");await list();
  }catch(error){status(root,error.message,"error");}
  finally{$("efSaveCustomer").disabled=false;}
 }
 $("efCloseCustomer").onclick=()=>{host.classList.remove("ef-fullscreen-host");home("MST");};
 $("efNew").onclick=reset;$("efSaveCustomer").onclick=save;$("efRefresh").onclick=list;
 let timer;$("efSearch").oninput=()=>{clearTimeout(timer);timer=setTimeout(list,220);};
 let duplicateTimer;
 $("efc_customer_name").oninput=()=>{
  clearTimeout(duplicateTimer);
  const value=$("efc_customer_name").value.trim();
  if(value.length<3){status(root,"");return;}
  duplicateTimer=setTimeout(async()=>{
   try{
    const found=await api("/api/customer-master?q="+encodeURIComponent(value));
    const matches=found.customers.filter(item=>item.customer_name&&item.customer_name.toLowerCase()===value.toLowerCase()&&item.customer_id!==selected);
    if(matches.length)status(root,"CUSTOMER NAME ALREADY EXISTS — REGISTER SE SELECT KARO","error");
    else if(found.customers.length)status(root,"SIMILAR CUSTOMER RECORDS MIL SAKTE HAIN — SAVE SE PEHLE REGISTER CHECK KARO","");
   }catch{}
  },250);
 };
 $("efc_pincode").onblur=async()=>{
  const pin=$("efc_pincode").value.trim();if(!/^\d{6}$/.test(pin))return;
  try{const response=await (window.erpPreviewDemo?.fetch||window.fetch)("/api/pincode/"+pin,{cache:"no-store"}),data=await response.json();if(data.Status==="Success"&&data.PostOffice?.length){$("efc_city").value=data.PostOffice[0].District||data.PostOffice[0].Name||"";$("efc_state").value=data.PostOffice[0].State||"";}}
  catch{status(root,"PIN CODE LOOKUP FAILED. CITY / STATE MANUALLY ENTER KARO.","error");}
 };
 reset();list();
}

})();