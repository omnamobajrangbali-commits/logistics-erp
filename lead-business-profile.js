"use strict";
window.erpLeadBusinessProfile = function ({ host, api, message }) {
  host.innerHTML = `
    <section class="ldm-v2-business-view" id="ldmV2BusinessStandalone">
      <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>
      <div class="ldm-v2-section-head">
        <div><span class="ldm-v2-step">OPEN LEAD BUSINESS PROFILE</span><h3>Open Leads</h3></div>
        <input type="search" id="ldmV2BusinessSearch" class="ldm-v2-business-search" placeholder="Search Lead ID, source, company, contact, number or address">
        <button type="button" id="ldmV2RefreshBusiness" class="ldm-v2-secondary">↻ Refresh</button>
      </div>
      <div class="ldm-v2-business-list-card">
        <div class="ldm-v2-table-scroll"><table class="ldm-v2-table ldm-v2-business-header-table">
          <thead><tr><th>Status</th><th>Lead ID</th><th>Lead Source</th><th>Company Name</th><th>Contact Person</th><th>Contact Number</th><th>Address</th><th>Actions</th></tr></thead>
          <tbody id="ldmV2BusinessLeadRows"><tr><td colspan="8" class="ldm-v2-empty">Loading Open leads...</td></tr></tbody>
        </table></div>
        <div class="ldm-v2-business-header-actions"><button type="button" id="ldmV2SaveLeadHeader" class="ldm-v2-primary" disabled>Save Lead Details</button></div>
      </div>
      <div id="ldmV2BusinessFormWrap" hidden>
        <div class="ldm-v2-business-selected"><strong id="ldmV2BusinessSelectedTitle">Lead Business Profile</strong><span id="ldmV2BusinessRecordMeta"></span></div>
        <div id="ldmV2BusinessSections" class="ldm-v2-business-sections"></div>
        <div class="ldm-v2-business-footer"><button type="button" id="ldmV2OpenEnquiry" class="ldm-v2-secondary">+ CREATE ENQUIRY</button><button type="button" id="ldmV2SaveBusinessProfile" class="ldm-v2-primary">Save / Update Business Profile</button></div>
      </div>
    </section>`;
  const $ = id => host.querySelector("#" + id);
  const options = {
    movement: ["Inbound","Outbound","Both","Not Yet Confirmed"],
    frequency: ["Regular","Seasonal","Occasional","Not Yet Confirmed"],
    quantity: ["MT","KG","CFT","CBM","Other","Not Yet Confirmed"],
    vehicle: ["Mini Truck","Pickup (Tata Ace / Chhota Hathi)","3-Wheeler Cargo","407 / LCV","709 / Intermediate Commercial Vehicle","909 / 1109","14-Wheeler Truck","16-Wheeler Truck","18-Wheeler Truck","22-Wheeler Truck","Trailer","Container Truck","Open Body Truck","Closed Body Truck","Half Body Truck","Full Body Truck","Flatbed Truck","Tanker","Tipper / Dumper","Other","Not Yet Confirmed"],
    body: ["Open Body","Closed Body","Container Body","High Side Body","Half Body","Full Body","Flatbed","Platform Body","Trailer","Semi-Trailer","Tipper / Dumper Body","Tanker Body","Refrigerated Body (Reefer)","Insulated Body","LCV Delivery Van","Special Purpose Body","Other","Not Yet Confirmed"],
    load: ["Full Truck Load (FTL)","Part Truck Load (PTL)","Both (FTL + PTL)","Not Yet Confirmed"],
    coverage: ["Single City","Multiple Cities","State","Multiple States","Region","All India","International","Not Yet Confirmed"],
    rate: ["Trip-wise","Per KM","Per MT","Monthly Contract","Other","Not Yet Confirmed"],
    payment: ["Advance Payment","Payment on Delivery (POD)","Immediate Payment","7 Days Credit","15 Days Credit","30 Days Credit","45 Days Credit","60 Days Credit","Weekly Settlement","Fortnightly Settlement","Monthly Settlement","Custom Terms","Not Yet Confirmed"],
    billing: ["Per Trip / Per Consignment","Daily","Weekly","Fortnightly","Monthly","Milestone-Based","Custom Frequency","Not Yet Confirmed"],
    arrangement: ["Own Fleet","Dedicated Transporter","Multiple Transporters","Market-Based Booking","Transport Broker / Agent","Mixed Arrangement","Not Yet Confirmed"],
    assessment: ["High Business Potential","Medium Business Potential","Low Business Potential","Not Suitable for Our Services","Further Evaluation Required","Unable to Assess"],
    problems: ["Truck Not Available","Vehicle Shortage During Peak Season","Last-Minute Vehicle Cancellation","Preferred Vehicle Not Available","Late Delivery","Irregular Delivery Schedule","Transit Delay","Missed Delivery Commitment","High Transportation Cost","Frequent Rate Fluctuation","Unexpected Additional Charges","No Competitive Rates","Poor Transporter Coordination","Delayed Response","Lack of Tracking Information","Poor Customer Support","Unprofessional Driver Behaviour","Goods Damage","Goods Shortage","Improper Loading / Unloading","Packaging Damage","Theft / Loss Concern","Delayed POD","Missing Transport Documents","Invoice / Billing Disputes","GST / E-Way Bill Coordination Issues","Unclear Billing","Payment Disputes","Unfavourable Credit Terms","Advance Payment Pressure","No Major Problem","Other (Specify)"]
  };
  const sections = [
    { key:"A", title:"A · Company Business Profile", fields:[[1,"Industry / Sector","text"],[2,"Nature of Business","text"],[3,"Main Products / Goods Handled","textarea"],[4,"Nature of Goods","text"],[5,"Business Operating Locations","textarea"]] },
    { key:"B", title:"B · Transportation Requirement", fields:[[6,"Goods Movement Type","select",options.movement],[7,"Requirement Frequency","select",options.frequency],[8,"Expected Monthly Trips","number"],[9,"Expected Monthly Quantity","number"],[10,"Quantity Unit","select",options.quantity],[11,"Preferred Vehicle Type","select",options.vehicle],[12,"Preferred Vehicle Capacity","text"],[13,"Preferred Vehicle Body Type","select",options.body],[14,"Load Type Preference","select",options.load]] },
    { key:"C", title:"C · Route & Location Information", fields:[[15,"Movement Coverage","select",options.coverage],[18,"Major Business Routes","textarea"],[19,"Other Operating Regions","textarea"],[20,"Route Remarks","textarea"]] },
    { key:"D", title:"D · Commercial Information", fields:[[21,"Preferred Rate Basis","select",options.rate],[22,"Existing Transport Rate","text"],[23,"Expected Transport Rate","text"],[24,"Payment Terms","select",options.payment],[25,"Credit Period","text"],[26,"Billing Frequency","select",options.billing],[27,"Existing Transporter","text"],[28,"Current Transport Arrangement","select",options.arrangement]] },
    { key:"E", title:"E · Business Opportunity", fields:[[29,"Current Transportation Problems","multiselect",options.problems],[30,"Additional Transport Requirement","textarea"],[31,"Expected Business Start Date","date"],[32,"Estimated Monthly Business Value","number"],[33,"Estimated Annual Business Value","number"],[34,"Business Opportunity Remarks","textarea"],[35,"Salesperson Assessment","select",options.assessment],[36,"Next Business Discussion Date","date"]] },
    { key:"F", title:"F · Record Information", fields:[[37,"Business Profile ID – Auto Generated","readonly"],[38,"Lead ID – Auto Linked","readonly"],[39,"Recorded By","readonly"],[40,"Record Date","readonly"],[41,"Last Modified By","readonly"],[42,"Last Modified Date","readonly"]] }
  ];
  let leads=[], selected=null, profile=null, routes=[], auditHistory=[], leadAuditHistory=[], locationTimer=null;
  const list=$("ldmV2BusinessLeadRows"), wrap=$("ldmV2BusinessFormWrap"), sectionsHost=$("ldmV2BusinessSections");
  const mk=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const esc=v=>String(v??"");
  function locSearch(input){
    clearTimeout(locationTimer);
    const q=input.value.trim();if(q.length<2)return;
    locationTimer=setTimeout(async()=>{
      try{
        const response=await fetch("https://lgd-json-api.vercel.app/api/search?q="+encodeURIComponent(q)+"&limit=15",{headers:{Accept:"application/json"}});
        if(!response.ok)throw new Error("Indian geographical lookup is temporarily unavailable.");
        const json=await response.json(), data=json.data||json.results||json;
        const dl=$("ldmV2LocationSuggestions");if(!dl)return;dl.replaceChildren();
        const add=x=>{
          const part=v=>typeof v==="string"?v:(v&&typeof v==="object"?(v.name||v.label||""):"");
          const value=typeof x==="string"?x:[part(x?.name||x?.label),part(x?.district_name||x?.district),part(x?.state_name||x?.state)].filter(Boolean).join(", ");
          if(value&&!Array.from(dl.options).some(o=>o.value===value)){const o=mk("option");o.value=value;dl.appendChild(o);}
        };
        if(Array.isArray(data))data.forEach(add);else if(data&&typeof data==="object")Object.values(data).forEach(v=>Array.isArray(v)?v.forEach(add):add(v));
      }catch(e){message(e.message||"Indian location lookup unavailable.","is-warning");}
    },250);
  }
  function control(field,value){
    const [no,label,type,opts]=field;let el;
    if(type==="textarea"){el=mk("textarea");el.rows=2;}
    else if(type==="select"||type==="multiselect"){
      el=mk("select");
      if(type==="multiselect"){el.multiple=true;el.size=5;}
      else{const blank=mk("option",null,"Select / Not entered");blank.value="";el.appendChild(blank);}
      (opts||[]).forEach(v=>{const o=mk("option",null,v);o.value=v;el.appendChild(o);});
    }else{el=mk("input");el.type=type==="readonly"?"text":type;}
    el.className="ldm-v2-business-input";el.dataset.fieldNo=String(no);
    if(type==="multiselect"){const vals=Array.isArray(value)?value:[];Array.from(el.options).forEach(o=>o.selected=vals.includes(o.value));}
    else el.value=value==null?"":String(value);
    if(type==="readonly"){el.readOnly=true;el.disabled=true;}
    return el;
  }
  function headerMeta(p){
    const map={37:p?.business_profile_id||"",38:selected?.lead_code||p?.lead_code||"",39:p?.recorded_by||"",40:p?.record_date||p?.created_at||"",41:p?.last_modified_by||p?.modified_by||"",42:p?.last_modified_date||p?.modified_at||""};
    return map;
  }
  function renderRoutes(){
    const panel=$("ldmV2BusinessRoutes");panel.replaceChildren();
    const title=mk("div","ldm-v2-route-head");title.appendChild(mk("strong",null,"Multiple Business Routes"));const add=mk("button","ldm-v2-secondary", "+ Add Route");add.type="button";add.addEventListener("click",()=>{routes.push({origin_location:"",destination_location:"",route_remarks:""});renderRoutes();});title.appendChild(add);panel.appendChild(title);
    const dl=mk("datalist");dl.id="ldmV2LocationSuggestions";panel.appendChild(dl);
    if(!routes.length)panel.appendChild(mk("p","ldm-v2-note","No individual route recorded. Broad coverage such as All India remains a broad statement."));
    routes.forEach((route,index)=>{
      const card=mk("div","ldm-v2-route-row");
      [["Origin Location","origin_location"],["Destination Location","destination_location"],["Route Remarks","route_remarks"]].forEach(([label,key])=>{
        const box=mk("label","ldm-v2-business-field");box.appendChild(mk("span",null,label));
        const input=key==="route_remarks"?mk("textarea"):mk("input");input.className="ldm-v2-business-input";input.value=route[key]||"";
        if(key!=="route_remarks"){input.type="search";input.setAttribute("list","ldmV2LocationSuggestions");input.addEventListener("input",()=>locSearch(input));}
        input.addEventListener("change",()=>routes[index][key]=input.value.trim());input.addEventListener("blur",()=>routes[index][key]=input.value.trim());
        box.appendChild(input);card.appendChild(box);
      });
      const remove=mk("button","ldm-v2-danger","Remove");remove.type="button";remove.addEventListener("click",()=>{routes.splice(index,1);renderRoutes();});card.appendChild(remove);panel.appendChild(card);
    });
  }
  function activateTab(key){
    host.querySelectorAll("[data-bp-tab]").forEach(b=>b.classList.toggle("is-active",b.dataset.bpTab===key));
    host.querySelectorAll("[data-bp-panel]").forEach(p=>p.hidden=p.dataset.bpPanel!==key);
  }
  function renderAuditHistory(panel){
    const wrap=mk("div","ldm-v2-audit-wrap");
    wrap.appendChild(mk("h4",null,"Business Profile Change History"));
    if(!auditHistory.length)wrap.appendChild(mk("p","ldm-v2-note","No Business Profile changes recorded yet."));
    auditHistory.forEach(item=>{
      const row=mk("div","ldm-v2-audit-entry");
      const date=mk("strong",null,new Date(item.modified_at).toLocaleString("en-IN"));
      row.appendChild(date);row.appendChild(mk("span",null,"Modified by "+(item.modified_by||"Unknown user")));
      const before=item.previous_profile_data||{},after=item.updated_profile_data||{};
      const changed=Array.from(new Set([...Object.keys(before),...Object.keys(after)])).filter(k=>JSON.stringify(before[k]??null)!==JSON.stringify(after[k]??null));
      row.appendChild(mk("small",null,changed.length?"Changed field numbers: "+changed.join(", "):"Route / record information updated"));
      wrap.appendChild(row);
    });
    wrap.appendChild(mk("h4",null,"Lead Master Correction History"));
    if(!leadAuditHistory.length)wrap.appendChild(mk("p","ldm-v2-note","No Lead Master corrections recorded."));
    leadAuditHistory.forEach(item=>{
      const row=mk("div","ldm-v2-audit-entry");
      row.appendChild(mk("strong",null,item.field_name||"Lead field"));
      row.appendChild(mk("span",null,(item.old_value||"—")+"  →  "+(item.new_value||"—")));
      row.appendChild(mk("small",null,(item.modified_by||"Unknown user")+" · "+new Date(item.modified_at).toLocaleString("en-IN")));
      wrap.appendChild(row);
    });
    panel.appendChild(wrap);
  }
  function renderProfile(p){
    sectionsHost.replaceChildren();
    const nav=mk("nav","ldm-v2-business-tabs");nav.setAttribute("aria-label","Business Profile sections");
    const data=p?.profile_data||{}, auto=headerMeta(p);
    sections.forEach((section,index)=>{
      const btn=mk("button",index===0?"is-active":"",section.title);btn.type="button";btn.dataset.bpTab=section.key;btn.addEventListener("click",()=>activateTab(section.key));nav.appendChild(btn);
      const panel=mk("section","ldm-v2-business-tab-panel");panel.dataset.bpPanel=section.key;panel.hidden=index!==0;
      const grid=mk("div","ldm-v2-business-grid");
      section.fields.forEach(field=>{
        const [no,label]=field,box=mk("label","ldm-v2-business-field");box.appendChild(mk("span",null,no+". "+label));
        const el=control(field,no>=37?auto[no]:data[String(no)]);box.appendChild(el);
        if(no===29){const other=mk("input","ldm-v2-business-input ldm-v2-problem-other");other.placeholder="Describe Other transportation problem";other.dataset.otherFor="29";other.value=data["29_other"]||"";other.hidden=!(Array.isArray(data["29"])&&data["29"].includes("Other (Specify)"));el.addEventListener("change",()=>other.hidden=!Array.from(el.selectedOptions).some(o=>o.value==="Other (Specify)"));box.appendChild(other);}
        grid.appendChild(box);
      });
      panel.appendChild(grid);
      if(section.key==="F")renderAuditHistory(panel);
      if(section.key==="C"){const routesHost=mk("div");routesHost.id="ldmV2BusinessRoutes";panel.appendChild(routesHost);}
      sectionsHost.appendChild(panel);
    });
    sectionsHost.prepend(nav);renderRoutes();
  }
  function filterOpenLeads(){
    const q=($("ldmV2BusinessSearch")?.value||"").trim().toLowerCase();
    list.querySelectorAll(".ldm-v2-business-lead-row").forEach(row=>{row.hidden=Boolean(q)&&!row.dataset.search.includes(q);});
  }
  async function load(){
    list.innerHTML='<tr><td colspan="8" class="ldm-v2-empty">Loading Open leads...</td></tr>';
    try{
      const r=await api("/api/leads/business-profiles");leads=r.leads||[];list.replaceChildren();
      if(!leads.length){list.innerHTML='<tr><td colspan="8" class="ldm-v2-empty">No Open leads.</td></tr>';wrap.hidden=true;return;}
      leads.forEach(lead=>{
        const tr=mk("tr","ldm-v2-business-lead-row");tr.dataset.id=lead.lead_id;tr.dataset.search=[lead.lead_code,lead.lead_source,lead.company_name,lead.contact_person_name,lead.contact_number,lead.address].join(" ").toLowerCase();
        tr.appendChild(mk("td","ldm-v2-fixed-cell","Open"));tr.appendChild(mk("td","ldm-v2-fixed-cell",lead.lead_code));
        [["lead_source",lead.lead_source],["company_name",lead.company_name],["contact_person_name",lead.contact_person_name],["contact_number",lead.contact_number],["address",lead.address]].forEach(([key,val])=>{
          const td=mk("td"),el=key==="address"?mk("textarea"):mk("input");el.value=val||"";el.dataset.header=key;el.className="ldm-v2-header-edit";if(key==="contact_number"){el.type="tel";el.readOnly=true;el.disabled=true;}td.appendChild(el);tr.appendChild(td);
        });
        const action=mk("td"),button=mk("button","ldm-v2-primary","Open Profile");button.type="button";button.addEventListener("click",e=>{e.stopPropagation();select(lead,tr);});action.appendChild(button);tr.appendChild(action);
        tr.addEventListener("click",()=>select(lead,tr));list.appendChild(tr);
      });
      filterOpenLeads();
    }catch(e){list.innerHTML='<tr><td colspan="8" class="ldm-v2-empty">Could not load Open leads.</td></tr>';message(e.message||"Could not load Open leads.","is-error");}
  }
  async function select(lead,tr){
    selected=lead;host.querySelectorAll(".ldm-v2-business-lead-row").forEach(x=>x.classList.toggle("is-selected",x===tr));
    try{const r=await api("/api/leads/"+lead.lead_id+"/business-profile");profile=r.lead;auditHistory=r.auditHistory||[];leadAuditHistory=r.leadAuditHistory||[];routes=(r.routes||[]).map(x=>({origin_location:x.origin_location||"",destination_location:x.destination_location||"",route_remarks:x.route_remarks||""}));wrap.hidden=false;
      $("ldmV2BusinessSelectedTitle").textContent=lead.lead_code+" · "+lead.company_name;
      $("ldmV2BusinessRecordMeta").textContent=profile.business_profile_id?"Business Profile ID "+profile.business_profile_id:"New Business Profile";
      renderProfile(profile);$("ldmV2SaveLeadHeader").disabled=false;
    }catch(e){message(e.message||"Open Lead could not be loaded.","is-error");}
  }
  function headerData(){
    const row=list.querySelector('[data-id="'+selected.lead_id+'"]');
    return {lead_source:row.querySelector('[data-header="lead_source"]').value.trim(),company_name:row.querySelector('[data-header="company_name"]').value.trim(),contact_person_name:row.querySelector('[data-header="contact_person_name"]').value.trim(),contact_number:row.querySelector('[data-header="contact_number"]').value.trim(),address:row.querySelector('[data-header="address"]').value.trim()};
  }
  function profileData(){
    const data={};
    sectionsHost.querySelectorAll("[data-field-no]").forEach(el=>{if(el.disabled)return;data[el.dataset.fieldNo]=el.multiple?Array.from(el.selectedOptions).map(o=>o.value):el.value.trim();});
    const other=sectionsHost.querySelector('[data-other-for="29"]');if(other)data["29_other"]=other.value.trim();
    return data;
  }
  async function save(){
    if(!selected)return;
    const r=await api("/api/leads/"+selected.lead_id+"/business-profile",{...headerData(),profile_data:profileData(),route_records:routes});
    selected={...selected,...r.lead};profile=r.profile;routes=r.routes||routes;
    message("Business Profile and Lead Master corrections saved. Previous Lead values are retained in audit history.","is-success");
    await load();const tr=list.querySelector('[data-id="'+selected.lead_id+'"]');if(tr)await select(selected,tr);
  }
  $("ldmV2SaveLeadHeader").addEventListener("click",async()=>{if(!selected)return;const b=$("ldmV2SaveLeadHeader");b.disabled=true;try{const r=await api("/api/leads/"+selected.lead_id+"/business-profile",{...headerData(),lead_only:true});selected={...selected,...r.lead};message("Lead Master details corrected. Previous values are available in audit history; no Business Profile was created.","is-success");await load();const tr=list.querySelector('[data-id="'+selected.lead_id+'"]');if(tr)await select(selected,tr);}catch(e){message(e.message||"Lead details were not saved.","is-error");}finally{b.disabled=false;}});
  $("ldmV2SaveBusinessProfile").addEventListener("click",async()=>{const b=$("ldmV2SaveBusinessProfile");b.disabled=true;try{await save();}catch(e){message(e.message||"Business Profile was not saved.","is-error");}finally{b.disabled=false;}});
  $("ldmV2OpenEnquiry").addEventListener("click",()=>{if(!selected)return;const h=headerData();if(window.erpForms?.openEnquiryWorkspace)window.erpForms.openEnquiryWorkspace({initialLead:{lead_id:selected.lead_id,lead_code:selected.lead_code,company_name:h.company_name,contact_person_name:h.contact_person_name,contact_number:h.contact_number,address:h.address,source_id:selected.source_id,lead_source:h.lead_source}});else message("Existing Enquiry Entry screen is unavailable.","is-error");});
  $("ldmV2BusinessSearch").addEventListener("input",filterOpenLeads);
  $("ldmV2RefreshBusiness").addEventListener("click",load);load();
};