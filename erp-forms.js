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
function getUserStamp(){
 return window.erpGetCurrentUser?window.erpGetCurrentUser():{userId:"1",username:"user",fullName:"ERP USER",label:"ERP-USER"};
}
function fmtShortTime(iso){
 if(!iso)return "";
 try{return new Date(iso).toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});}catch{return "";}
}

function loadCrmFollowups(){
 try{
  const raw=localStorage.getItem("raja_crm_followups_"+(cid()||"default"));
  const parsed=raw?JSON.parse(raw):[];
  return Array.isArray(parsed)?parsed:[];
 }catch{return [];}
}
function saveCrmFollowups(items){
 try{localStorage.setItem("raja_crm_followups_"+(cid()||"default"),JSON.stringify(items||[]));}catch{}
}

function renderCrmWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-crm-hub" id="efCrmHub" data-form-code="CRM-HUB">
  <header class="ef-title">
   <span>CRM · CUSTOMER PIPELINE &amp; ENQUIRY DESK</span>
   <span class="erp-form-id-badge">MODULE: CRM</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efCrmTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via SAP T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-toolbar ef-crm-toolbar">
   <button id="efOpenEnquiry" data-security-resource="OPS_ENQUIRY" data-security-action="OPEN" data-form-code="ENQ-01" data-action-code="OPS-ENQUIRY-OPEN-001" data-tip="Open CRM Logistics Enquiry Register &amp; 6-tab entry form (ENQ-01)">01 · ENQUIRY &amp; LEAD MANAGEMENT (ENQ-01)</button>
   <button id="efOpenLeadChannel" data-security-resource="CRM_LEAD_CHANNEL" data-security-action="OPEN" data-form-code="LCH-01" data-action-code="CRM-CHANNEL-OPEN-001" data-tip="Configure Lead Sources, Providers, Budgets &amp; Monthly Planning History (LCH-01)">02 · LEAD CHANNEL MASTER (LCH-01)</button>
   <button id="efCrmOpenCustomer" data-security-resource="MST_CUSTOMER" data-security-action="OPEN" data-form-code="CST-01" data-tip="Open Customer Master directory (CST-01)">03 · CUSTOMER DIRECTORY (CST-01)</button>
   <button id="crmAddFollowupBtn" class="ef-crm-followup-btn" data-tip="Log a customer call, quotation follow-up or feedback remark">+ LOG FOLLOW-UP / FEEDBACK</button>
  </div>
  <div class="ef-crm-body">
   <div class="ef-crm-kpi-grid" id="crmKpiGrid">
    <div class="ef-crm-kpi is-blue"><span>REGISTERED CUSTOMERS</span><strong id="crmStatCustomers">0</strong><small>CST-01 Directory</small></div>
    <div class="ef-crm-kpi is-amber"><span>ACTIVE ENQUIRIES</span><strong id="crmStatOpenEnq">0</strong><small>Draft &amp; Open Leads</small></div>
    <div class="ef-crm-kpi is-purple"><span>QUOTATIONS SENT</span><strong id="crmStatQuoted">0</strong><small>Quoted Pipeline</small></div>
    <div class="ef-crm-kpi is-green"><span>WON / PO / SALES ORDER</span><strong id="crmStatWon">0</strong><small>Converted for Operations</small></div>
    <div class="ef-crm-kpi is-rose"><span>LOST / CLOSED</span><strong id="crmStatLost">0</strong><small>Closed Opportunities</small></div>
    <div class="ef-crm-kpi is-teal"><span>FEEDBACK &amp; FOLLOW-UPS</span><strong id="crmStatFollowups">0</strong><small>Logged CRM Interactions</small></div>
   </div>

   <div class="ef-crm-pipeline-strip">
    <div class="ef-pipe-step is-enq"><span>STAGE 01</span><strong>Enquiry Entry (ENQ-01)</strong><b id="pipeStageEnq">0 Leads</b></div>
    <div class="ef-pipe-arrow">→</div>
    <div class="ef-pipe-step is-quo"><span>STAGE 02</span><strong>Quotation &amp; Follow-up</strong><b id="pipeStageQuoted">0 Quoted</b></div>
    <div class="ef-pipe-arrow">→</div>
    <div class="ef-pipe-step is-po"><span>STAGE 03</span><strong>PO / Sales Order</strong><b id="pipeStageWon">0 Confirmed</b></div>
    <div class="ef-pipe-arrow">→</div>
    <div class="ef-pipe-step is-ops"><span>STAGE 04</span><strong>Operation Execution</strong><b>Handover to OPS</b></div>
   </div>

   <section class="ef-crm-card" id="crmFollowupFormCard" hidden>
    <div class="ef-crm-card-head">
     <div><strong>LOG CUSTOMER FOLLOW-UP / FEEDBACK</strong><small>Track sales calls, quotation feedback &amp; PO/Sales Order commitment</small></div>
    </div>
    <div class="ef-crm-form-grid">
     <label class="ef-field"><span>CUSTOMER NAME *</span><input id="crmFuCustomer" list="crmCustomerDatalist" placeholder="Type or choose registered customer"></label>
     <datalist id="crmCustomerDatalist"></datalist>
     <label class="ef-field"><span>LINKED ENQUIRY NO.</span><select id="crmFuEnquiry"><option value="">General Account / No Specific Enquiry</option></select></label>
     <label class="ef-field"><span>PIPELINE STAGE</span>
      <select id="crmFuStage">
       <option value="Enquiry Follow-up">Enquiry Follow-up</option>
       <option value="Quotation Sent">Quotation Sent</option>
       <option value="Customer Feedback">Customer Feedback</option>
       <option value="PO / Sales Order">PO / Sales Order</option>
       <option value="Lost / Dropped">Lost / Dropped</option>
      </select>
     </label>
     <label class="ef-field"><span>NEXT FOLLOW-UP DATE</span><input id="crmFuDate" type="date"></label>
     <label class="ef-field ef-full"><span>CUSTOMER FEEDBACK / SUMMARY REMARK *</span><input id="crmFuRemark" maxlength="400" placeholder="Enter client rate feedback, PO timeline, or service review..."></label>
    </div>
    <div class="ef-crm-form-actions erp-act-dock">
     <button type="button" id="crmFuCancelBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Cancel Follow-up" data-tip="Close follow-up form without saving">${ic("cancel")}</button>
     <button type="button" id="crmFuSaveBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-tip="Save follow-up &amp; feedback remark">${ic("save")}<span>SAVE</span></button>
    </div>
   </section>

   <div class="ef-crm-split-grid">
    <section class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>CUSTOMER SUMMARY STATUS</strong><small>Live account &amp; enquiry pipeline overview</small></div>
      <span class="ef-section-pill" id="crmSummaryPill">0 Accounts</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>CUSTOMER</th><th>CREDIT / STATUS</th><th>ENQUIRIES</th><th>LATEST STAGE</th></tr></thead>
       <tbody id="crmSummaryRows"></tbody>
      </table>
     </div>
    </section>

    <section class="ef-crm-card">
     <div class="ef-crm-card-head">
      <div><strong>FOLLOW-UPS &amp; CUSTOMER FEEDBACK LOG</strong><small>Call logs, client reviews &amp; action reminders</small></div>
      <span class="ef-section-pill" id="crmFollowupPill">0 Entries</span>
     </div>
     <div class="ef-table-wrap">
      <table class="ef-table ef-crm-table">
       <thead><tr><th>CUSTOMER / ENQUIRY</th><th>STAGE &amp; FEEDBACK</th><th>DUE / BY</th><th>ACTION</th></tr></thead>
       <tbody id="crmFollowupRows"></tbody>
      </table>
     </div>
    </section>
   </div>
  </div>
 </section>`;

 $("efOpenEnquiry").onclick=enquiry;
 $("efOpenLeadChannel").onclick=()=>leadChannel();
 $("efCrmOpenCustomer").onclick=customer;
 $("efCrmTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();

 const fuCard=$("crmFollowupFormCard");
 $("crmAddFollowupBtn").onclick=()=>{
  fuCard.hidden=!fuCard.hidden;
  if(!fuCard.hidden)$("crmFuCustomer").focus();
 };
 $("crmFuCancelBtn").onclick=()=>{fuCard.hidden=true;};

 let followups=loadCrmFollowups();
 let customers=[],enquiries=[];

 function renderFollowups(){
  const tbody=$("crmFollowupRows");
  const pill=$("crmFollowupPill");
  const stat=$("crmStatFollowups");
  if(pill)pill.textContent=`${followups.length} ${followups.length===1?"Entry":"Entries"}`;
  if(stat)stat.textContent=String(followups.length);
  tbody.replaceChildren();
  if(!followups.length){
   const tr=el("tr"),td=el("td","","NO FOLLOW-UPS LOGGED YET. CLICK '+ LOG FOLLOW-UP / FEEDBACK' TO ADD ONE.");
   td.colSpan=4;tr.append(td);tbody.append(tr);return;
  }
  followups.forEach((f,idx)=>{
   const tr=el("tr");
   const cTd=el("td");
   cTd.append(el("strong","",f.customer||"—"),el("small","ef-crm-sub",f.enquiryNo||"Account Level"));
   const rTd=el("td");
   const badge=el("span","ef-status-badge "+(f.done?"is-won":"is-open"),f.done?`${f.stage} · Done`:f.stage);
   rTd.append(badge,el("div","ef-crm-remark",f.remark||""));
   const mTd=el("td");
   mTd.append(el("div","ef-crm-sub",f.nextDate?`Due: ${f.nextDate}`:"No reminder"),el("small","ef-crm-sub",f.loggedBy||""));
   const aTd=el("td","ef-branch-actions");
   const tog=el("button","erp-mini-icon-btn "+(f.done?"is-warn":"is-save"));
   tog.type="button";tog.dataset.securityAction=f.done?"REOPEN":"DONE";
   window.erpSetBtn?.(tog,f.done?"reset":"save","",f.done?"Reopen this follow-up":"Mark follow-up completed");
   tog.onclick=()=>{followups[idx].done=!followups[idx].done;saveCrmFollowups(followups);renderFollowups();};
   const del=el("button","erp-mini-icon-btn is-danger");
   del.type="button";del.dataset.securityAction="DELETE";
   window.erpSetBtn?.(del,"trash","","Delete this follow-up entry");
   del.onclick=()=>{followups.splice(idx,1);saveCrmFollowups(followups);renderFollowups();};
   aTd.append(tog,del);
   tr.append(cTd,rTd,mTd,aTd);
   tbody.append(tr);
  });
 }

 $("crmFuSaveBtn").onclick=()=>{
  const customerVal=$("crmFuCustomer").value.trim();
  const remarkVal=$("crmFuRemark").value.trim();
  if(!customerVal||!remarkVal)return;
  followups.unshift({
   id:Date.now(),
   customer:customerVal,
   enquiryNo:$("crmFuEnquiry").value,
   stage:$("crmFuStage").value,
   nextDate:$("crmFuDate").value,
   remark:remarkVal,
   loggedBy:getUserStamp().label,
   createdAt:new Date().toISOString(),
   done:false
  });
  saveCrmFollowups(followups);
  $("crmFuCustomer").value="";$("crmFuRemark").value="";$("crmFuDate").value="";$("crmFuEnquiry").value="";
  fuCard.hidden=true;
  renderFollowups();
 };

 function renderCrmStatsAndSummary(){
  const draftOpen=enquiries.filter(e=>["draft","open"].includes(String(e.enquiry_status||"Open").toLowerCase())).length;
  const quoted=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="quoted").length;
  const won=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
  const lost=enquiries.filter(e=>String(e.enquiry_status||"").toLowerCase()==="lost").length;

  $("crmStatCustomers").textContent=String(customers.length);
  $("crmStatOpenEnq").textContent=String(draftOpen);
  $("crmStatQuoted").textContent=String(quoted);
  $("crmStatWon").textContent=String(won);
  $("crmStatLost").textContent=String(lost);
  $("pipeStageEnq").textContent=`${draftOpen} Active`;
  $("pipeStageQuoted").textContent=`${quoted} Quoted`;
  $("pipeStageWon").textContent=`${won} Confirmed`;
  $("crmSummaryPill").textContent=`${customers.length} Accounts`;

  const dl=$("crmCustomerDatalist");
  if(dl){dl.replaceChildren();customers.forEach(c=>{const o=document.createElement("option");o.value=`${c.customer_code} · ${c.customer_name}`;dl.append(o);});}
  const eqSel=$("crmFuEnquiry");
  if(eqSel){
   const cur=eqSel.value;
   eqSel.innerHTML='<option value="">General Account / No Specific Enquiry</option>';
   enquiries.forEach(e=>{const o=document.createElement("option");o.value=e.enquiry_number||`ENQ-${e.enquiry_id}`;o.textContent=`${o.value} — ${e.customer_name||""}`;eqSel.append(o);});
   eqSel.value=cur;
  }

  const sBody=$("crmSummaryRows");
  sBody.replaceChildren();
  if(!customers.length){
   const tr=el("tr"),td=el("td","","NO CUSTOMERS REGISTERED IN CST-01 YET.");
   td.colSpan=4;tr.append(td);sBody.append(tr);return;
  }
  customers.slice(0,12).forEach(c=>{
   const custEnqs=enquiries.filter(e=>Number(e.customer_id)===Number(c.customer_id));
   const latest=custEnqs[0]?.enquiry_status||(custEnqs.length?"Open":"No Enquiry");
   const tr=el("tr");
   const nTd=el("td");nTd.append(el("strong","",c.customer_name||""),el("small","ef-crm-sub",`${c.customer_code||""} · ${c.city||"—"}`));
   const cTd=el("td");cTd.append(el("span","ef-status-badge is-"+String(c.customer_status||"Active").toLowerCase(),c.customer_status||"Active"),el("small","ef-crm-sub",`${c.payment_terms||"Credit"} (${c.credit_days??0}d)`));
   const eTd=el("td","ef-mono",String(custEnqs.length));
   const lTd=el("td");lTd.append(el("span","ef-status-badge is-"+String(latest).toLowerCase().replace(/\s+/g,"-"),latest));
   tr.append(nTd,cTd,eTd,lTd);
   sBody.append(tr);
  });
 }

 renderFollowups();
 Promise.allSettled([api("/api/cst/customers"),api("/api/enq/enquiries")]).then(([cRes,eRes])=>{
  if(cRes.status==="fulfilled")customers=cRes.value.customers||[];
  if(eRes.status==="fulfilled")enquiries=eRes.value.enquiries||[];
  renderCrmStatsAndSummary();
 });
}

function renderOpsWorkspace(host){
 const ic=k=>window.erpIcons?.[k]||"";
 host.innerHTML=`
 <section class="ef-window ef-ops-hub" id="efOpsHub" data-form-code="OPS-HUB">
  <header class="ef-title">
   <span>OPERATION · FLEET DISPATCH &amp; TRIP EXECUTION</span>
   <span class="erp-form-id-badge">MODULE: OPS</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efOpsTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via SAP T-Code (Ctrl+K)">${ic("tcode")}</button>
   </div>
  </header>
  <div class="ef-crm-body">
   <div class="ef-ops-notice">
    <div>
     <strong>OPERATIONS EXECUTION WORKSPACE</strong>
     <p>Enquiries, quotations, POs &amp; customer follow-ups are handled inside <b>02 · CRM</b>. Operation handles vehicle placement, Lorry Receipt (LR), live transit tracking &amp; POD execution for confirmed orders.</p>
    </div>
    <button type="button" id="efOpsGoCrmBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-pill" data-tip="Jump to CRM Pipeline &amp; Enquiry Register (ENQ-01)">${ic("select")}<span>CRM (ENQ-01)</span></button>
   </div>
   <div class="ef-ops-grid">
    <div class="ef-ops-card is-blue">
     <span>01 · DISPATCH</span>
     <h3>Vehicle Placement &amp; Indent</h3>
     <p>Assign market / own fleet, verify driver license &amp; match loading point gate slots for confirmed CRM orders.</p>
     <strong id="opsConfirmedOrders">0 Confirmed Orders Ready</strong>
    </div>
    <div class="ef-ops-card is-teal">
     <span>02 · CONSIGNMENT</span>
     <h3>Lorry Receipt (LR / Bilty)</h3>
     <p>Generate consignment notes, attach E-Way Bill numbers, cargo weight &amp; consignor/consignee tax particulars.</p>
     <strong>Branch-Locked LR Series</strong>
    </div>
    <div class="ef-ops-card is-amber">
     <span>03 · TRANSIT</span>
     <h3>Fleet Tracking &amp; Detention</h3>
     <p>Monitor loaded trips, border check-posts, unloading slot delays &amp; multi-point delivery progress.</p>
     <strong>Live Route Supervision</strong>
    </div>
    <div class="ef-ops-card is-purple">
     <span>04 · CLOSURE</span>
     <h3>POD &amp; Billing Handover</h3>
     <p>Upload clean signed POD copies, record shortage/damage remarks &amp; push verified trips to Finance billing.</p>
     <strong>Audit-Ready POD Desk</strong>
    </div>
   </div>
  </div>
 </section>`;

 $("efOpsTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("efOpsGoCrmBtn").onclick=()=>window.erpTcodeRouter?.open("ENQ-01");
 api("/api/enq/enquiries").then(data=>{
  const won=(data.enquiries||[]).filter(e=>String(e.enquiry_status||"").toLowerCase()==="won").length;
  const elCount=$("opsConfirmedOrders");
  if(elCount)elCount.textContent=`${won} Confirmed Order${won===1?"":"s"} Ready`;
 }).catch(()=>{});
}

function home(code){
 const host=$("companyModuleContainer");if(!host)return;
 host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");host.replaceChildren();
 if(code==="CRM"){renderCrmWorkspace(host);return;}
 if(code==="OPS"){renderOpsWorkspace(host);return;}
 if(code==="MST"){
  host.innerHTML='<section class="ef-window"><header class="ef-title">MASTER <span class="erp-form-id-badge">MODULE: MST</span></header><div class="ef-toolbar"><button id="efOpenCustomer" data-security-resource="MST_CUSTOMER" data-security-action="OPEN" data-form-code="CST-01" data-action-code="MST-CUSTOMER-OPEN-001">01 · CUSTOMER MASTER (CST-01)</button><button id="efOpenEmployee" data-security-resource="HRA_EMPLOYEE" data-security-action="OPEN" data-form-code="EMP-01" data-action-code="HRA-EMPLOYEE-OPEN-001">02 · EMPLOYEE MASTER (EMP-01)</button></div></section>';
  $("efOpenCustomer").onclick=customer;
  $("efOpenEmployee").onclick=()=>employee();
 }
 if(code==="HRA"){
  host.innerHTML='<section class="ef-window"><header class="ef-title">HRA · HUMAN RESOURCES &amp; ADMINISTRATION <span class="erp-form-id-badge">MODULE: HRA</span></header><div class="ef-toolbar"><button id="efHraOpenEmployee" data-security-resource="HRA_EMPLOYEE" data-security-action="OPEN" data-form-code="EMP-01" data-action-code="HRA-EMPLOYEE-OPEN-001">01 · EMPLOYEE MASTER (EMP-01)</button></div></section>';
  $("efHraOpenEmployee").onclick=()=>employee();
 }
}
document.addEventListener("click",event=>{
 const card=event.target.closest?.(".erp-module-card[data-module-code]");
 if(card)setTimeout(()=>home(card.dataset.moduleCode),0);
});

function branchMaster(){
 if(!cid())return;
 const ic=k=>window.erpIcons?.[k]||"";
 const host=$("companyModuleContainer");host.classList.add("ef-fullscreen-host");document.body.classList.add("erp-fullscreen-lock");
 host.innerHTML=`<section class="ef-window" id="efBranchMaster" data-resource-code="MST_BRANCH" data-form-code="BRN-01" data-screen-code="MST-BRANCH-001">
  <header class="ef-title">
   <span>BRANCH MASTER</span>
   <span class="erp-form-id-badge">FORM ID: BRN-01</span>
   <span class="ef-branch-stamp" id="efBranchActiveStamp">ACTIVE BRANCH</span>
   <div class="ef-header-actions">
    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="efBranchTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via SAP T-Code (Ctrl+K)">${ic("tcode")}</button>
    <button type="button" id="efBackToMaster" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Back" data-tip="Exit Branch Master &amp; go back">${ic("back")}</button>
   </div>
  </header>
  <div class="ef-company-context">
   <div><span>SELECTED COMPANY</span><strong id="efBranchCompanyName"></strong><small id="efBranchCompanyCode"></small></div>
   <button type="button" id="efChangeSelectedCompany" class="ef-change-company erp-icon-btn" aria-label="Change Company" data-tip="Switch active company">${ic("switchCo")}</button>
  </div>
  <nav class="ef-tabs ef-branch-main-tabs" role="tablist">
   <button type="button" class="active" data-branch-main-tab="register">BRANCH REGISTER</button>
   <button type="button" id="efBranchFormMainTab" data-branch-main-tab="form">CREATE / EDIT BRANCH</button>
  </nav>
  <div id="efBranchRegisterView" class="ef-branch-register-view">
   <div class="ef-toolbar">
    <button id="efBranchNew" class="erp-icon-btn is-pill is-save" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-action-code="MST-BRANCH-CREATE-001" data-tip="Create a new Branch location (BRN-01)">${ic("plus")}<span>NEW BRANCH</span></button>
    <button id="efBranchRefresh" class="erp-icon-btn" aria-label="Refresh Branch Register" data-tip="Reload Branch Register from server">${ic("refresh")}</button>
   </div>
   <div class="ef-register ef-register-full">
    <h3>BRANCH REGISTER</h3>
    <input id="efBranchSearch" type="search" placeholder="Search branch code, name or city">
    <div class="ef-table-wrap ef-branch-register-wrap">
     <table class="ef-table ef-branch-register">
      <thead><tr><th>BRANCH CODE</th><th>BRANCH NAME</th><th>LOCATION</th><th>TYPE</th><th>ACTIONS</th></tr></thead>
      <tbody id="efBranchRows"></tbody>
     </table>
    </div>
   </div>
   <div data-status class="ef-status"></div>
  </div>
  <div id="efBranchFormView" class="ef-branch-form-view" hidden>
   <div class="ef-branch-form-toolbar">
    <div>
     <span>BRANCH MASTER <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: BRN-01</b></span>
     <strong id="efBranchFormModeTitle">CREATE BRANCH</strong>
     <small class="ef-code">BRANCH ID: <b id="efBranchCode">NEW BRANCH</b></small>
    </div>
    <div class="ef-form-toolbar-actions erp-act-dock">
     <div data-status class="ef-status ef-toolbar-status"></div>
     <button type="button" id="efBackToBranchRegister" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Back to Register" data-tip="Back to Branch Register list">${ic("list")}</button>
     <button type="button" id="efBranchCancel" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Cancel" data-tip="Cancel &amp; return to Branch Register">${ic("cancel")}</button>
     <button type="button" id="efBranchReset" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Reset" data-tip="Reset branch fields to last saved state">${ic("reset")}</button>
     <button type="submit" form="efBranchForm" id="efBranchSave" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_BRANCH" data-security-action="CREATE" data-tip="Save branch details &amp; user assignments">${ic("save")}<span>SAVE</span></button>
    </div>
   </div>
   <form id="efBranchForm" data-resource-code="MST_BRANCH" data-form-code="MST_BRANCH" novalidate>
    <section class="company-form-progress ef-branch-progress" id="efBranchFormProgress" aria-label="Branch form completion">
     <div class="company-progress-header">
      <div class="company-progress-title-group">
       <span class="company-progress-eyebrow">BRANCH REGISTRATION</span>
       <strong class="company-progress-title">OVERALL FORM COMPLETION</strong>
      </div>
      <div class="company-progress-meter-group">
       <div class="company-progress-meta">
        <span class="company-progress-counts" id="efBranchOverallCounts">0 / 0 Filled</span>
        <span class="company-progress-percent" id="efBranchOverallPercent">0%</span>
       </div>
       <div class="company-progress-track" id="efBranchProgressTrack" role="progressbar" aria-label="Overall branch form completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <span id="efBranchOverallFill"></span>
       </div>
      </div>
     </div>
    </section>
    <nav class="ef-tabs ef-branch-section-tabs" role="tablist">
     <button type="button" class="active" data-branch-tab="ident"><span>01 · BRANCH IDENTIFICATION</span><span class="ef-tab-verified-dot" data-brn-dot="ident" hidden>🔒</span></button>
     <button type="button" data-branch-tab="address"><span>02 · BRANCH ADDRESS</span><span class="ef-tab-verified-dot" data-brn-dot="address" hidden>🔒</span></button>
     <button type="button" id="efBranchAccessTabBtn" data-branch-tab="access"><span>03 · USER BRANCH ACCESS</span><span class="ef-tab-verified-dot" data-brn-dot="access" hidden>🔒</span></button>
    </nav>
    <section class="ef-page ef-section-card" data-branch-page="ident">
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">01</span><div class="ef-section-head-copy"><h3>BRANCH IDENTIFICATION</h3><p>Official branch name, billing identity, and contact information</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="ident">0 / 4 Filled</span>
     </div>
     <div class="ef-section-card-body">
      <div class="ef-grid">
       <label class="ef-field"><span>BRANCH NAME *</span><input id="efBranchName" data-field-code="MST_BRANCH_BRANCH_NAME" maxlength="120" placeholder="Enter branch name" required></label>
       <label class="ef-field"><span>BILLING DISPLAY NAME (OPTIONAL)</span><input id="efBranchBilling" data-field-code="MST_BRANCH_BILLING_NAME" maxlength="160" placeholder="Blank = company display name"></label>
       <label class="ef-field"><span>CONTACT NUMBER</span><input id="efBranchPhone" data-field-code="MST_BRANCH_CONTACT_NUMBER" maxlength="30" placeholder="Enter contact number"></label>
       <label class="ef-field"><span>EMAIL</span><input id="efBranchEmail" data-field-code="MST_BRANCH_EMAIL" type="email" maxlength="160" placeholder="branch@company.com"></label>
      </div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_ident"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_ident" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_ident" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="ident" hidden>← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="ident">NEXT →</button>
      </div>
     </div>
    </section>
    <section class="ef-page ef-section-card" data-branch-page="address" hidden>
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">02</span><div class="ef-section-head-copy"><h3>BRANCH ADDRESS</h3><p>Inherit registered company address or specify a separate branch location</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="address">1 / 1 Filled</span>
     </div>
     <div class="ef-section-card-body">
      <label class="ef-field ef-full ef-checkbox-card"><span><input type="checkbox" id="efBranchUseCompanyAddress" data-field-code="MST_BRANCH_USES_COMPANY_ADDRESS" checked> USE COMPANY REGISTERED ADDRESS</span><small class="ef-hint">Checked rahega toh Company Master ka registered address use hoga. Uncheck karke branch ka alag address bhar sakte ho.</small></label>
      <div class="ef-grid ef-grid-branch-addr" id="efBranchAddressFields" hidden>
       <label class="ef-field ef-full"><span>ADDRESS LINE 1 *</span><input id="efBranchAddress1" data-field-code="MST_BRANCH_ADDRESS_LINE1" maxlength="250" placeholder="Building / House / Office"></label>
       <label class="ef-field ef-full"><span>ADDRESS LINE 2</span><input id="efBranchAddress2" data-field-code="MST_BRANCH_ADDRESS_LINE2" maxlength="250" placeholder="Street / Area / Locality"></label>
       <label class="ef-field"><span>PIN CODE (AUTO-FETCH)</span><input id="efBranchPin" data-field-code="MST_BRANCH_PINCODE" maxlength="6" placeholder="6-digit PIN code"><small id="efBranchPinStatus" class="ef-pin-hint"></small></label>
       <label class="ef-field"><span>CITY *</span><input id="efBranchCity" data-field-code="MST_BRANCH_CITY" maxlength="100" placeholder="Enter city"></label>
       <label class="ef-field"><span>STATE *</span><input id="efBranchState" data-field-code="MST_BRANCH_STATE" maxlength="100" placeholder="Enter state"></label>
       <label class="ef-field"><span>COUNTRY</span><input id="efBranchCountry" data-field-code="MST_BRANCH_COUNTRY" value="India" maxlength="100" placeholder="Enter country"></label>
      </div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_address"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_address" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_address" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="address">← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="address">NEXT →</button>
      </div>
     </div>
    </section>
    <section class="ef-page ef-section-card" id="efBranchAssignmentSection" data-branch-page="access" hidden>
     <div class="ef-section-card-head">
      <div class="ef-section-head-left"><span class="ef-section-badge">03</span><div class="ef-section-head-copy"><h3>USER BRANCH ACCESS</h3><p>Assign authorized ERP users permitted to operate from this branch</p></div></div>
      <span class="ef-section-pill" data-branch-section-count="access">0 Assigned</span>
     </div>
     <div class="ef-section-card-body">
      <p class="ef-hint">Selected users will be allowed to work from this branch. Branch access can be changed later through security administration.</p>
      <div id="efBranchUsers" class="ef-branch-users"></div>
      <div class="ef-toolbar ef-access-save-bar"><button type="button" id="efBranchAssignSave" class="erp-btn erp-btn-secondary" data-security-resource="MST_BRANCH" data-security-action="ASSIGN">SAVE ACCESS FOR SELECTED BRANCH</button></div>
     </div>
     <div class="ef-tab-card-footer">
      <div class="ef-tab-verify-group">
       <label class="ef-tab-verify-toggle"><input type="checkbox" id="efBranchVerify_access"><span>Tab Verified</span></label>
       <span class="ef-tab-lock-badge" id="efBranchLockBadge_access" hidden></span>
       <button type="button" class="ef-unlock-tab-btn" id="efBranchUnlock_access" hidden aria-label="Unlock tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
      </div>
      <div class="ef-tab-card-nav">
       <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-brn-prev="access">← PREV</button>
       <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-brn-next="access" hidden>NEXT →</button>
      </div>
     </div>
    </section>
   </form>
  </div>
 </section>`;

 const root=$("efBranchMaster"),userBox=$("efBranchUsers"),branchStamp=$("efBranchActiveStamp");
 const registerView=$("efBranchRegisterView"),formView=$("efBranchFormView");
 const modeTitle=$("efBranchFormModeTitle"),formMainTab=$("efBranchFormMainTab");
 const tabOrder=["ident","address","access"];
 let activeSectionTab="ident",formOpenMode="new",editingBranchSnapshot=null;
 let selectedBranchId=null,editingBranchId=null,selectedIsDefault=false,userAccess=[],allBranches=[];
 let branchTabLocks={ident:{verified:false,verifiedBy:"",verifiedAt:""},address:{verified:false,verifiedBy:"",verifiedAt:""},access:{verified:false,verifiedBy:"",verifiedAt:""}};
 const canCreate=()=>!!window.erpSecurity?.can("MST_BRANCH","CREATE");
 const canEdit=()=>!!window.erpSecurity?.can("MST_BRANCH","EDIT");
 const canAssign=()=>!!window.erpSecurity?.can("MST_BRANCH","ASSIGN");
 function visibleTabs(){return canAssign()?tabOrder:["ident","address"];}

 function branchLockStorageKey(bId){return `raja_brn_tab_locks_${cid()}_${bId||"new"}`;}
 function loadBranchLocks(bId){
  const fresh={ident:{verified:false,verifiedBy:"",verifiedAt:""},address:{verified:false,verifiedBy:"",verifiedAt:""},access:{verified:false,verifiedBy:"",verifiedAt:""}};
  if(!bId)return fresh;
  try{
   const raw=localStorage.getItem(branchLockStorageKey(bId));
   if(raw){
    const parsed=JSON.parse(raw);
    tabOrder.forEach(t=>{if(parsed[t])fresh[t]={...fresh[t],...parsed[t]};});
   }
  }catch{}
  return fresh;
 }
 function saveBranchLocks(){
  if(!editingBranchId)return;
  try{localStorage.setItem(branchLockStorageKey(editingBranchId),JSON.stringify(branchTabLocks));}catch{}
 }

 function applyBranchTabLock(tabKey){
  const page=root.querySelector(`[data-branch-page="${tabKey}"]`);
  if(!page)return;
  const info=branchTabLocks[tabKey]||{verified:false};
  const locked=Boolean(info.verified);
  const readOnly=formOpenMode==="view";
  const body=page.querySelector(".ef-section-card-body");
  if(body){
   body.querySelectorAll("input, select, textarea, button").forEach(ctrl=>{
    const isDefaultLockedName=selectedIsDefault&&ctrl.id==="efBranchName";
    ctrl.disabled=readOnly||locked||isDefaultLockedName;
   });
  }
  page.classList.toggle("is-tab-locked",locked);
  const cb=$("efBranchVerify_"+tabKey);
  if(cb){
   cb.checked=locked;
   cb.disabled=readOnly||locked;
  }
  const badge=$("efBranchLockBadge_"+tabKey);
  if(badge){
   badge.hidden=!locked;
   if(locked){
    const when=fmtShortTime(info.verifiedAt);
    badge.textContent=`🔒 LOCKED · Verified by ${info.verifiedBy||"ERP-USER"}${when?" · "+when:""}`;
   }else badge.textContent="";
  }
  const unlockBtn=$("efBranchUnlock_"+tabKey);
  if(unlockBtn)unlockBtn.hidden=readOnly||!locked;
  const dot=root.querySelector(`[data-brn-dot="${tabKey}"]`);
  if(dot)dot.hidden=!locked;
 }

 tabOrder.forEach((tabKey,idx)=>{
  const cb=$("efBranchVerify_"+tabKey);
  if(cb){
   cb.addEventListener("change",()=>{
    if(cb.checked){
     branchTabLocks[tabKey]={verified:true,verifiedBy:getUserStamp().label,verifiedAt:new Date().toISOString()};
     saveBranchLocks();
     applyBranchTabLock(tabKey);
     refreshBranchProgress();
     status(root,`TAB ${idx+1} VERIFIED & LOCKED BY ${branchTabLocks[tabKey].verifiedBy}`,"success");
    }
   });
  }
  const unlockBtn=$("efBranchUnlock_"+tabKey);
  if(unlockBtn){
   unlockBtn.addEventListener("click",()=>{
    if(formOpenMode==="view")return;
    branchTabLocks[tabKey]={verified:false,verifiedBy:"",verifiedAt:""};
    saveBranchLocks();
    applyBranchTabLock(tabKey);
    syncAddressMode();
    refreshBranchProgress();
    status(root,`TAB ${idx+1} UNLOCKED FOR EDITING`);
   });
  }
  root.querySelector(`[data-brn-prev="${tabKey}"]`)?.addEventListener("click",()=>{
   const allowed=visibleTabs();const i=allowed.indexOf(tabKey);if(i>0)setSectionTab(allowed[i-1]);
  });
  root.querySelector(`[data-brn-next="${tabKey}"]`)?.addEventListener("click",()=>{
   const allowed=visibleTabs();const i=allowed.indexOf(tabKey);if(i>=0&&i<allowed.length-1)setSectionTab(allowed[i+1]);
  });
 });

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
  const prev=root.querySelector(`[data-brn-prev="${target}"]`);
  const next=root.querySelector(`[data-brn-next="${target}"]`);
  if(prev)prev.hidden=idx<=0;
  if(next)next.hidden=idx<0||idx>=allowed.length-1;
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
 $("efBackToBranchRegister").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 $("efBranchCancel").onclick=()=>{editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;showRegister();};
 root.dataset.screenCode=window.__erpBranchBeforeFY?"MST-BRANCH-SELECT-001":"MST-BRANCH-001";
 const showBranch=()=>{if(branchStamp)branchStamp.textContent="ACTIVE BRANCH: "+(window.erpBranch?.activeName()||"NOT SELECTED")+" · "+(document.documentElement.dataset.activeBranchCode||"");};
 showBranch();document.addEventListener("erp:branchchange",showBranch);
 const companyName=$("efBranchCompanyName"),companyCode=$("efBranchCompanyCode");
 if(companyName)companyName.textContent=document.documentElement.dataset.activeCompanyName||"SELECTED COMPANY";
 if(companyCode)companyCode.textContent="COMPANY CODE: RJ-CMP-"+String(cid()).padStart(4,"0");
 $("efChangeSelectedCompany").onclick=()=>{const change=$("changeCompanyBtn");if(change)change.click();};

 // Live PIN Auto-Fetch for Branch Address
 const pinInput=$("efBranchPin"),pinStatus=$("efBranchPinStatus");
 let branchPinReq=0;
 if(pinInput){
  pinInput.addEventListener("input",async()=>{
   const pin=pinInput.value.replace(/\D/g,"").slice(0,6);
   pinInput.value=pin;
   branchPinReq++;
   const req=branchPinReq;
   if(pin.length!==6){if(pinStatus)pinStatus.textContent="";return;}
   if(pinStatus)pinStatus.textContent="Checking PIN Code...";
   try{
    const res=window.erpLookupPincode?await window.erpLookupPincode(pin):{ok:false};
    if(req!==branchPinReq)return;
    if(res.ok){
     if(res.city)$("efBranchCity").value=res.city;
     if(res.state)$("efBranchState").value=res.state;
     if(res.country)$("efBranchCountry").value=res.country;
     if(pinStatus)pinStatus.textContent=res.city?`Found: ${res.city}, ${res.state}`:`State detected: ${res.state} (Enter City)`;
     refreshBranchProgress();
    }else if(pinStatus){
     pinStatus.textContent="PIN not found — enter City & State manually";
    }
   }catch{
    if(req===branchPinReq&&pinStatus)pinStatus.textContent="Lookup failed — enter manually";
   }
  });
 }

 function renderBranches(){
  const query=$("efBranchSearch").value.trim().toLowerCase();const rows=allBranches.filter(b=>[b.branch_code,b.branch_name,b.billing_name,b.city,b.state].some(v=>String(v||"").toLowerCase().includes(query)));const body=$("efBranchRows");body.replaceChildren();
  if(!rows.length){const tr=el("tr");const td=el("td","","NO BRANCH RECORDS FOUND");td.colSpan=5;tr.append(td);body.append(tr);return;}
  rows.forEach(b=>{const tr=el("tr","ef-branch-row");tr.append(el("td","",b.branch_code||""),el("td","",b.branch_name||""),el("td","",[b.city,b.state].filter(Boolean).join(", ")||"Company address"),el("td","",b.is_default?"HEAD OFFICE":"BRANCH"));const td=el("td","ef-branch-actions");const view=el("button","erp-mini-icon-btn");view.type="button";view.dataset.securityResource="MST_BRANCH";view.dataset.securityAction="VIEW";view.dataset.actionCode="MST-BRANCH-VIEW-003";view.disabled=!window.erpSecurity?.can("MST_BRANCH","VIEW");window.erpSetBtn?.(view,"eye","","View branch details");view.onclick=()=>openBranch(b,"view");const edit=el("button","erp-mini-icon-btn");edit.type="button";edit.dataset.securityResource="MST_BRANCH";edit.dataset.securityAction="EDIT";edit.dataset.actionCode="MST-BRANCH-EDIT-002";edit.disabled=!canEdit();window.erpSetBtn?.(edit,"edit","","Edit branch details");edit.onclick=()=>openBranch(b,"edit");const select=el("button","erp-mini-icon-btn");select.type="button";select.dataset.actionCode="MST-BRANCH-SELECT-004";window.erpSetBtn?.(select,"select","","Set as active working branch");select.onclick=()=>selectBranch(b,select);const access=el("button","erp-mini-icon-btn");access.type="button";access.dataset.securityResource="MST_BRANCH";access.dataset.securityAction="ASSIGN";access.hidden=!canAssign();window.erpSetBtn?.(access,"key","","Manage branch user access");access.onclick=()=>openBranch(b,canEdit()?"edit":"view","access");td.append(view,edit,select,access);tr.append(td);tr.addEventListener("click",ev=>{if(ev.target.closest("button"))return;if(!window.erpSecurity?.can("MST_BRANCH","VIEW")&&!canEdit())return;openBranch(b,canEdit()?"edit":"view");});body.append(tr);});
 }
 function syncAddressMode(){const use=$("efBranchUseCompanyAddress").checked;$("efBranchAddressFields").hidden=use;["efBranchAddress1","efBranchCity","efBranchState"].forEach(id=>$(id).required=!use);refreshBranchProgress();}
 $("efBranchUseCompanyAddress").addEventListener("change",syncAddressMode);
 $("efBranchForm").addEventListener("input",refreshBranchProgress);
 $("efBranchForm").addEventListener("change",refreshBranchProgress);
 function setFormMode(mode,branch){
  formOpenMode=mode;
  const readOnly=mode==="view";
  $("efBranchSave").hidden=readOnly||!(mode==="new"?canCreate():canEdit());
  $("efBranchSave").dataset.securityAction=mode==="new"?"CREATE":"EDIT";$("efBranchSave").dataset.actionCode=mode==="new"?"MST-BRANCH-CREATE-001":"MST-BRANCH-EDIT-002";
  window.erpSetBtn?.($("efBranchSave"),"save",mode==="new"?"SAVE":"UPDATE",mode==="new"?"Save new branch":"Save branch changes");
  $("efBranchReset").hidden=readOnly;
  window.erpSetBtn?.($("efBranchCancel"),readOnly?"back":"cancel","",readOnly?"Back to Branch Register":"Cancel & return to Branch Register");
  $("efBranchAssignSave").hidden=readOnly||!canAssign()||!userBox.querySelector("input");
  $("efBranchAccessTabBtn").hidden=!canAssign();
  if(!canAssign()&&activeSectionTab==="access")setSectionTab("ident");
  if(branch&&branch.is_default)$("efBranchName").title="Head Office name is fixed. Update its legal identity in Company Master.";
  else $("efBranchName").title="";
  tabOrder.forEach(applyBranchTabLock);
 }
 function applyBranchValues(b){
  $("efBranchName").value=b.branch_name||"";$("efBranchBilling").value=b.uses_company_billing_name?"":(b.billing_name||"");
  $("efBranchPhone").value=b.uses_company_contact?"":(b.contact_number||"");$("efBranchEmail").value=b.uses_company_contact?"":(b.email||"");
  $("efBranchUseCompanyAddress").checked=!!b.uses_company_address;
  $("efBranchAddress1").value=b.uses_company_address?"":(b.address_line1||"");$("efBranchAddress2").value=b.uses_company_address?"":(b.address_line2||"");
  $("efBranchPin").value=b.uses_company_address?"":(b.pincode||"");$("efBranchCity").value=b.uses_company_address?"":(b.city||"");
  $("efBranchState").value=b.uses_company_address?"":(b.state||"");$("efBranchCountry").value=b.uses_company_address?"India":(b.country||"India");
  if(pinStatus)pinStatus.textContent="";
 }
 function reset(){
  showForm("CREATE BRANCH","ident");editingBranchId=null;editingBranchSnapshot=null;selectedIsDefault=false;selectedBranchId=null;
  branchTabLocks=loadBranchLocks(null);
  root.querySelectorAll("#efBranchForm input").forEach(x=>{x.disabled=false;if(x.type==="checkbox")x.checked=x.id==="efBranchUseCompanyAddress";else if(x.id!=="efBranchCountry")x.value="";});
  $("efBranchCountry").value="India";$("efBranchCode").textContent="NEW BRANCH";
  if(pinStatus)pinStatus.textContent="";
  syncAddressMode();setFormMode("new");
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
   branchTabLocks=loadBranchLocks(editingBranchId);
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
   if(!wasEditing){editingBranchId=selectedBranchId;saveBranchLocks();await api("/api/branch/select",{branchId:saved.branch.branch_id});if(window.erpBranch)await window.erpBranch.refresh();}
   else{saveBranchLocks();}
   editingBranchId=null;editingBranchSnapshot=null;
   status(root,wasEditing?"BRANCH UPDATED SUCCESSFULLY":"BRANCH CREATED SUCCESSFULLY","success");
   await load(true);showRegister();
  }catch(error){status(root,error.message,"error");}
  finally{btn.disabled=false;}
 };
 $("efBranchNew").onclick=reset;
 $("efBranchReset").onclick=()=>{
  if(formOpenMode==="edit"&&editingBranchSnapshot){
   branchTabLocks=loadBranchLocks(editingBranchSnapshot.branch_id);
   applyBranchValues(editingBranchSnapshot);syncAddressMode();selectBranchForAccess(editingBranchSnapshot);tabOrder.forEach(applyBranchTabLock);refreshBranchProgress();status(root,"RESTORED SAVED BRANCH DETAILS");
  }else{reset();}
 };
 $("efBranchRefresh").onclick=()=>load();
 $("efBranchTcodeJump").onclick=()=>window.erpTcodeRouter?.openPalette();
 $("efBackToMaster").onclick=()=>{host.classList.remove("ef-fullscreen-host");document.body.classList.remove("erp-fullscreen-lock");if(window.__erpBranchBeforeFY){window.__erpBranchBeforeFY=false;const erp=$("erpWorkspace");if(erp)erp.hidden=true;const gateway=$("erpGateway");if(gateway)gateway.hidden=true;const companyPanel=$("companyAccessPanel");if(companyPanel)companyPanel.hidden=false;}else{home("MST");}};
 load();
}

function enquiry(opts={}){
 if(typeof window.erpEnquiryModule==="function") return window.erpEnquiryModule({api,cid,home,status,...opts});
}
function customer(){
 if(typeof window.erpCustomerModule==="function") return window.erpCustomerModule({api,cid,home,status});
}
function leadChannel(opts={}){
 const host=$("companyModuleContainer");
 const adaptStatus=(msg,isErr)=>host&&status(host,msg,isErr?"error":"success");
 if(typeof window.erpLeadChannelModule==="function") return window.erpLeadChannelModule({api,cid,home,status:adaptStatus,...opts});
}
function employee(opts={}){
 const host=$("companyModuleContainer");
 const adaptStatus=(msg,isErr)=>host&&status(host,msg,isErr?"error":"success");
 if(typeof window.erpEmployeeModule==="function") return window.erpEmployeeModule({api,cid,home,status:adaptStatus,...opts});
}

window.erpForms={openBranchMaster:branchMaster,openCustomerMaster:customer,openEnquiryForm:enquiry,openLeadChannelMaster:leadChannel,openEmployeeMaster:employee};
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