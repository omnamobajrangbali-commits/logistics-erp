"use strict";
(() => {
  const money = n => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const byId = (root, id) => root.querySelector("#" + id);
  const number = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;

  function activeFinancialYear() {
    const from = document.documentElement.dataset.periodFrom || "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(from + "T12:00:00") : new Date();
    const year = date.getFullYear() - (date.getMonth() < 3 ? 1 : 0);
    return year + "-" + String((year + 1) % 100).padStart(2, "0");
  }
  function fyBounds(fy) {
    const year = Number(fy.slice(0, 4));
    return { start: year + "-04-01", end: (year + 1) + "-03-31" };
  }
  function dateAt(value) { return new Date(value + "T12:00:00Z"); }
  function dateString(date) { return date.toISOString().slice(0, 10); }
  function addDays(value, days) { const d=dateAt(value); d.setUTCDate(d.getUTCDate()+days); return dateString(d); }
  function addMonths(value, months) { const d=dateAt(value); const day=d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+months); const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(); d.setUTCDate(Math.min(day,last)); return dateString(d); }
  function periodEnd(start, type, fyEnd) {
    let end=start;
    if(type==="DAILY")end=addDays(start,0);
    if(type==="WEEKLY")end=addDays(start,6);
    if(type==="MONTHLY")end=addDays(addMonths(start,1),-1);
    if(type==="QUARTERLY")end=addDays(addMonths(start,3),-1);
    if(type==="HALF_YEARLY")end=addDays(addMonths(start,6),-1);
    if(type==="ANNUAL")end=fyEnd;
    if(type==="CUSTOM")return null;
    return end>fyEnd?fyEnd:end;
  }
  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: "same-origin", cache:"no-store", headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.message || "Budget request failed");
    return data;
  }

  function render(host) {
    if (!host) return;
    host.innerHTML = '<section class="budget-module"><div class="budget-loading">Loading Budget &amp; Performance workspace…</div></section>';
    fetch("/budget.html", { credentials: "same-origin", cache: "no-store" })
      .then(response => { if (!response.ok) throw new Error("Budget workspace template could not be loaded."); return response.text(); })
      .then(markup => {
        const doc = new DOMParser().parseFromString(markup, "text/html");
        const root = document.createElement("section"); root.className = "budget-module";
        const top = doc.querySelector(".top"), shell = doc.querySelector(".shell");
        if (!top || !shell) throw new Error("Budget workspace layout is incomplete.");
        root.append(top, shell); host.replaceChildren(root); initialize(root);
      })
      .catch(error => { host.innerHTML = '<section class="budget-module"><div class="budget-error" role="alert"></div></section>'; host.querySelector(".budget-error").textContent = error.message; });
  }

  function initialize(root) {
    const $ = id => byId(root, id), tbody = $("sourceLines");
    if (!tbody) return;
    const currentFY=activeFinancialYear(), fy=$("fy");
    const currentStart=Number(currentFY.slice(0,4));
    [currentStart-1,currentStart,currentStart+1,currentStart+2].forEach(year=>{
      const value=year+"-"+String((year+1)%100).padStart(2,"0");
      fy.add(new Option("FY "+value,value));
    });
    fy.value=currentFY;
    const company=document.documentElement.dataset.activeCompanyName||document.getElementById("activeCompanyName")?.textContent||"Selected Company";
    const branch=window.erpBranch?.activeName?.()||document.getElementById("activeBranchSelect")?.selectedOptions?.[0]?.textContent||"HEAD OFFICE";
    const context=document.createElement("p");context.className="budget-context-line";
    context.textContent="COMPANY: "+company+"  ·  BRANCH: "+branch+"  ·  ERP FINANCIAL YEAR: "+currentFY;
    $("planStatus").closest(".intro")?.append(context);

    let sourceCache=[];
    let currentPlan=null;
    let isLocked=false;
    function rows() {
      return [...tbody.querySelectorAll("tr[data-source-id]")].map(row=>({
        sourceId:Number(row.dataset.sourceId),sourceCode:row.dataset.sourceCode,sourceName:row.dataset.sourceName,
        expectedLeads:number(row.querySelector(".expected-leads").value),
        expectedConversion:number(row.querySelector(".expected-conversion").value)
      }));
    }
    function totals() {
      const all=rows(),leads=all.reduce((sum,x)=>sum+x.expectedLeads,0);
      const conversions=all.reduce((sum,x)=>sum+x.expectedLeads*x.expectedConversion/100,0);
      const rate=leads?conversions/leads*100:0;
      $("leadTotal").textContent=money(leads);
      $("conversionTotal").textContent=money(conversions);
      $("conversionRate").textContent=rate.toFixed(2)+"%";
      $("sourceTotal").textContent=String(all.length);
      $("totalLeadsCell").textContent=money(leads);
      $("weightedRateCell").textContent=rate.toFixed(2)+"%";
      $("totalConversionsCell").textContent=money(conversions);
    }
    function makeRow(source, saved={}) {
      const tr=document.createElement("tr");tr.dataset.sourceId=String(source.source_id??source.sourceId);
      tr.dataset.sourceCode=String(source.source_code??source.sourceCode??"");
      tr.dataset.sourceName=String(source.source_name??source.sourceName??"");
      const code=document.createElement("td");code.className="source-code";code.textContent=tr.dataset.sourceCode;
      const name=document.createElement("td");name.className="source-name";name.textContent=tr.dataset.sourceName;
      const srcKey=String(source.source_id??source.sourceId??Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9_-]/g,"");
      const leadCell=document.createElement("td"),leadInput=document.createElement("input");
      leadInput.type="number";leadInput.id="budLead_"+srcKey;leadInput.name="expected_leads_"+srcKey;leadInput.autocomplete="off";leadInput.min="0";leadInput.step="1";leadInput.className="expected-leads";leadInput.value=saved.expectedLeads??saved.expected_leads??0;leadInput.disabled=isLocked;leadCell.append(leadInput);
      const rateCell=document.createElement("td"),rateInput=document.createElement("input");
      rateInput.type="number";rateInput.id="budRate_"+srcKey;rateInput.name="expected_conversion_"+srcKey;rateInput.autocomplete="off";rateInput.min="0";rateInput.max="100";rateInput.step="0.01";rateInput.className="expected-conversion";rateInput.value=saved.expectedConversion??saved.expected_conversion??0;rateInput.disabled=isLocked;rateCell.append(rateInput);
      const converted=document.createElement("td");converted.className="expected-business";converted.textContent=money(number(leadInput.value)*number(rateInput.value)/100);
      const status=document.createElement("td");const active=source.status!=="Inactive";status.append(Object.assign(document.createElement("span"),{className:"source-state "+(active?"active":"inactive"),textContent:active?"ACTIVE":"INACTIVE"}));
      const update=()=>{converted.textContent=money(number(leadInput.value)*number(rateInput.value)/100);totals();};
      leadInput.addEventListener("input",update);rateInput.addEventListener("input",update);
      tr.append(code,name,leadCell,rateCell,converted,status);tbody.append(tr);
    }
    function renderSources(sources, savedLines=[]) {
      tbody.replaceChildren();
      const savedById=new Map(savedLines.filter(x=>x.sourceId||x.source_id).map(x=>[Number(x.sourceId||x.source_id),x]));
      const activeIds=new Set(sources.map(x=>Number(x.source_id)));
      let merged;
      if(isLocked&&savedLines.length){
        // An approved plan is a historical snapshot: do not add new Master rows or rename its sources.
        merged=savedLines.map(line=>{
          const id=Number(line.sourceId||line.source_id);
          const live=sources.find(x=>Number(x.source_id)===id);
          return {source_id:id,source_code:line.sourceCode||line.source_code||live?.source_code||"",source_name:line.sourceName||line.source_name||line.channel||live?.source_name||"Lead Source",status:live?.status||"Inactive"};
        });
      }else{
        merged=[...sources];
        // Keep previously budgeted sources visible if they have since been deactivated in Master.
        savedLines.forEach(line=>{
          const id=Number(line.sourceId||line.source_id);
          if(id&&!activeIds.has(id))merged.push({source_id:id,source_code:line.sourceCode||line.source_code||"",source_name:line.sourceName||line.source_name||line.channel||"Inactive source",status:"Inactive"});
        });
      }
      if(!merged.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=6;td.className="empty-cell";td.textContent="No active Lead Sources found. Add sources in MASTER → Lead Source Master first.";tr.append(td);tbody.append(tr);}
      merged.forEach(source=>makeRow(source,savedById.get(Number(source.source_id))));
      $("sourceStatus").textContent=merged.length+" source(s) loaded from Lead Source Master";
      totals();
    }
    function message(value,error=false){$("message").textContent=value;$("message").classList.toggle("is-error",error);}
    function setPeriodDates(type, preserveStart=false) {
      const bounds=fyBounds(fy.value);
      let start=type==="ANNUAL"?bounds.start:(preserveStart&&$("periodFrom").value? $("periodFrom").value:bounds.start);
      if(start<bounds.start||start>bounds.end)start=bounds.start;
      $("periodFrom").value=start;
      const end=periodEnd(start,type,bounds.end);
      if(end)$("periodTo").value=end;
      else if(!$("periodTo").value||$("periodTo").value<start||$("periodTo").value>bounds.end)$("periodTo").value=bounds.end;
    }
    function applyPlan(plan) {
      currentPlan=plan||null;const data=plan?.plan_data||{};
      const savedLines=Array.isArray(data.lines)?data.lines:[];
      isLocked=plan?.status==="APPROVED";
      const type=data.budgetType||"ANNUAL";
      $("budgetType").value=type;
      const bounds=fyBounds(fy.value);
      $("periodFrom").value=plan?.period_from?String(plan.period_from).slice(0,10):bounds.start;
      $("periodTo").value=plan?.period_to?String(plan.period_to).slice(0,10):bounds.end;
      $("notes").value=data.notes||"";
      $("planName").value=plan?.plan_name||"Sales Lead Budget";
      $("planStatus").textContent=plan?.status||"DRAFT";
      $("planStatus").className="status "+(isLocked?"approved":"draft");
      renderSources(sourceCache,savedLines);
      $("save").disabled=isLocked;$("approve").disabled=isLocked;
      $("budgetType").disabled=isLocked;$("periodFrom").disabled=isLocked;$("periodTo").disabled=isLocked;$("planName").disabled=isLocked;$("notes").disabled=isLocked;
      $("reloadSources").disabled=isLocked;
      totals();
    }
    async function loadSources() {
      const result=await request("/api/budget/lead-sources");
      sourceCache=result.sources||[];
    }
    async function load() {
      try {
        message("Loading Master sources and saved budget…");
        await loadSources();
        const result=await request("/api/budget/plan?fy="+encodeURIComponent(fy.value));
        applyPlan(result.plan);
        const actual=root.querySelector(".kpis article:last-child small:last-child");
        if(actual)actual.textContent="Master-linked planning foundation";
        message(result.plan?"Saved plan loaded for this company, branch and FY.":"Master sources loaded. Enter expected leads and conversion, then save draft.");
      } catch(error) {
        message(error.message,true);
        tbody.replaceChildren();const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=6;td.className="empty-cell";td.textContent=error.message;tr.append(td);tbody.append(tr);
      }
    }
    async function save() {
      try {
        const bounds=fyBounds(fy.value),from=$("periodFrom").value,to=$("periodTo").value;
        if(!from||!to||from>to||from<bounds.start||to>bounds.end)throw new Error("Choose valid budget dates within the selected financial year.");
        const payload={financialYear:fy.value,budgetType:$("budgetType").value,periodFrom:from,periodTo:to,planName:$("planName").value.trim()||"Sales Lead Budget",notes:$("notes").value,lines:rows()};
        if(!payload.lines.length)throw new Error("No Lead Sources found. Create a Lead Source in Master first.");
        if(payload.lines.some(x=>!Number.isFinite(x.expectedLeads)||x.expectedLeads<0||!Number.isFinite(x.expectedConversion)||x.expectedConversion<0||x.expectedConversion>100))throw new Error("Expected leads must be zero or more and conversion must be between 0 and 100%.");
        const result=await request("/api/budget/plan",{method:"POST",body:JSON.stringify(payload)});
        applyPlan(result.plan);message("Lead Source Budget draft saved in the ERP database.");
      } catch(error) { message(error.message,true); }
    }
    async function approve() {
      if(!window.confirm("Approve and lock this Lead Source Budget?"))return;
      try {const result=await request("/api/budget/plan/approve",{method:"POST",body:JSON.stringify({financialYear:fy.value})});applyPlan(result.plan);message("Budget approved and locked. Master changes will not overwrite this snapshot.");}
      catch(error){message(error.message,true);}
    }

    $("budgetCloseBtn").addEventListener("click",()=>window.erpWindowManager?.close("BUD"));
    $("save").addEventListener("click",save);$("approve").addEventListener("click",approve);
    $("reload").classList.add("erp-refresh-circle-btn");$("reloadSources").classList.add("erp-refresh-circle-btn");$("reload").addEventListener("click",()=>window.runWithButtonRefresh($("reload"),load));$("reloadSources").addEventListener("click",()=>window.runWithButtonRefresh($("reloadSources"),load));
    $("fy").addEventListener("change",load);
    $("budgetType").addEventListener("change",()=>setPeriodDates($("budgetType").value,true));
    $("periodFrom").addEventListener("change",()=>{if($("budgetType").value!=="CUSTOM")setPeriodDates($("budgetType").value,true);});
    if(window.erpShortcuts){
      const saveBtn=$("save");
      if(saveBtn)window.erpShortcuts.setTitleHint(saveBtn,"Save Draft","Ctrl+S");
      window.erpShortcuts.register("BUD-01",root,{
        showStrip:true,
        meta:"BUD-01",
        items:[
          {combo:"Ctrl+S",label:"Save Draft",when:()=>!isLocked,run:()=>save()},
          {combo:"Alt+N",label:"Focus Source",when:()=>!isLocked,run:()=>{const inp=tbody.querySelector("input.expected-leads:not(:disabled)");if(inp){inp.focus();inp.select();}else message("No Lead Sources available. Add sources in Master first.",true);}}
        ]
      });
    }
    load();
  }
  window.erpBudgetModule={render};
})();
