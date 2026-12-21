"use strict";
(() => {
  const money = n => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const byId = (root, id) => root.querySelector("#" + id);
  function activeFinancialYear() {
    const from = document.documentElement.dataset.periodFrom || "";
    const date = /^\\d{4}-\\d{2}-\\d{2}$/.test(from) ? new Date(from + "T12:00:00") : new Date();
    const year = date.getFullYear() - (date.getMonth() < 3 ? 1 : 0);
    return year + "-" + String((year + 1) % 100).padStart(2, "0");
  }
  async function request(url, options = {}) {
    const response = await fetch(url, { credentials: "same-origin", headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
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
    const $ = id => byId(root, id), tbody = $("lines");
    if (!tbody) return;
    const currentFY = activeFinancialYear(), fy = $("fy"), startYear = Number(currentFY.slice(0, 4));
    fy.replaceChildren(new Option("FY " + currentFY, currentFY)); fy.value = currentFY;
    $("periodFrom").value = startYear + "-04-01"; $("periodTo").value = (startYear + 1) + "-03-31";
    const company = document.documentElement.dataset.activeCompanyName || document.getElementById("activeCompanyName")?.textContent || "Selected Company";
    const branch = window.erpBranch?.activeName?.() || document.getElementById("activeBranchSelect")?.selectedOptions?.[0]?.textContent || "HEAD OFFICE";
    const context = document.createElement("p"); context.className = "budget-context-line";
    context.textContent = "COMPANY: " + company + "  ·  BRANCH: " + branch + "  ·  ERP FINANCIAL YEAR: " + currentFY;
    $("planStatus").closest(".intro")?.append(context);
    function lines() { return [...tbody.rows].map(row => ({ department:row.querySelector(".department").value.trim(), channel:row.querySelector(".channel").value.trim(), activity:row.querySelector(".activity").value.trim(), target:Number(row.querySelector(".target").value||0), metric:row.querySelector(".metric").value.trim(), budget:Number(row.querySelector(".budget").value||0), forecast:Number(row.querySelector(".forecast").value||0), period:"ANNUAL" })); }
    function totals() { const all=lines(); $("budgetTotal").textContent=money(all.reduce((s,x)=>s+x.budget,0)); $("forecastTotal").textContent=money(all.reduce((s,x)=>s+x.forecast,0)); $("targetTotal").textContent=all.reduce((s,x)=>s+x.target,0).toLocaleString("en-IN"); }
    function addLine(value={}) {
      const tr=document.createElement("tr");
      tr.innerHTML='<td><input class="department wide" placeholder="Marketing"></td><td><input class="channel wide" placeholder="Google Ads / Area"></td><td><input class="activity wide" placeholder="Generate Leads"></td><td><input class="target" type="number" min="0" step="any"></td><td><input class="metric" placeholder="Leads"></td><td><input class="budget" type="number" min="0" step="0.01"></td><td><input class="forecast" type="number" min="0" step="0.01"></td><td><button class="remove" type="button" aria-label="Remove line">×</button></td>';
      ["department","channel","activity","target","metric","budget","forecast"].forEach(key=>{const input=tr.querySelector("."+key);input.value=value[key]??(key==="forecast"?(value.budget||0):"");input.addEventListener("input",totals);});
      tr.querySelector(".remove").addEventListener("click",()=>{tr.remove();totals();}); tbody.append(tr); totals();
    }
    function message(value,error=false){$("message").textContent=value;$("message").classList.toggle("is-error",error);}
    function renderPlan(plan) {
      tbody.replaceChildren(); const data=plan?.plan_data||{}; (data.lines||[]).forEach(addLine); if(!data.lines?.length)addLine();
      $("notes").value=data.notes||""; $("planName").value=plan?.plan_name||"Annual Budget";
      $("planStatus").textContent=plan?.status||"DRAFT"; $("planStatus").className="status "+(plan?.status==="APPROVED"?"approved":"draft");
      const locked=plan?.status==="APPROVED"; $("save").disabled=locked; $("approve").disabled=locked;
      root.querySelectorAll("#lines input,#addLine").forEach(element=>element.disabled=locked); totals();
    }
    async function load() {
      try { message("Loading saved plan…"); const result=await request("/api/budget/plan?fy="+encodeURIComponent(fy.value)); renderPlan(result.plan);
        message(result.plan?"Plan loaded for active ERP company, branch and financial year.":"No plan saved for this ERP company, branch and financial year. Add lines to begin.");
        const strong=root.querySelector(".kpis article:last-child strong"); if(strong)strong.textContent=result.actualsConnected?"CONNECTED":"INTEGRATION PENDING";
      } catch(error) { message(error.message,true); }
    }
    async function save() {
      try { const result=await request("/api/budget/plan",{method:"POST",body:JSON.stringify({financialYear:fy.value,periodFrom:$("periodFrom").value,periodTo:$("periodTo").value,planName:$("planName").value,notes:$("notes").value,lines:lines()})});
        renderPlan(result.plan); message("Draft saved in the ERP database.");
      } catch(error) { message(error.message,true); }
    }
    async function approve() {
      if(!window.confirm("Approve and lock this annual budget?"))return;
      try { const result=await request("/api/budget/plan/approve",{method:"POST",body:JSON.stringify({financialYear:fy.value})}); renderPlan(result.plan); message("Budget approved and locked."); }
      catch(error) { message(error.message,true); }
    }
    $("budgetCloseBtn").addEventListener("click",()=>window.erpWindowManager?.close("BUD"));
    $("addLine").addEventListener("click",()=>addLine()); $("save").addEventListener("click",save); $("approve").addEventListener("click",approve); $("reload").addEventListener("click",load); load();
  }
  window.erpBudgetModule={render};
})();