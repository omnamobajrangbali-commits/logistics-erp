"use strict";
window.erpLeadBusinessProfile = function ({ host, api, message }) {
  const $ = id => host.querySelector("#"+id);
  const sections = [
    ["A. Company Business Profile",[[1,"Industry / Sector","text"],[2,"Nature of Business","text"],[3,"Main Products / Goods Handled","textarea"],[4,"Nature of Goods","text"],[6,"Business Operating Locations","textarea"]]],
    ["B. Transportation Requirement",[[7,"Goods Movement Type","select",["Inbound","Outbound","Both"]],[8,"Requirement Frequency","select",["Regular","Seasonal","Occasional"]],[9,"Expected Monthly Trips","number"],[10,"Expected Monthly Quantity","number"],[11,"Quantity Unit","select",["MT","CFT","KG","Other"]],[12,"Preferred Vehicle Type","select",["Mini Truck","Pickup (Tata Ace / Chhota Hathi)","3-Wheeler Cargo","407 / LCV","709 / Intermediate Commercial Vehicle","909 / 1109","14-Wheeler Truck","16-Wheeler Truck","18-Wheeler Truck","22-Wheeler Truck","Trailer","Container Truck","Open Body Truck","Closed Body Truck","Half Body Truck","Full Body Truck","Flatbed Truck","Tanker","Tipper / Dumper","Other","Not Yet Confirmed"]],[13,"Preferred Vehicle Capacity","text"],[14,"Preferred Vehicle Body Type","select",["Open Body","Closed Body","Container Body","High Side Body","Half Body","Full Body","Flatbed","Platform Body","Trailer","Semi-Trailer","Tipper / Dumper Body","Tanker Body","Refrigerated Body (Reefer)","Insulated Body","LCV Delivery Van","Special Purpose Body","Other","Not Yet Confirmed"]],[15,"Load Type","select",["Full Truck Load","Part Truck Load","Both"]]]],
    ["C. Route & Location Information",[[16,"Movement Coverage","select",["City","Multiple Cities","Region","All India"]],[17,"Origin Location","location"],[18,"Destination Location","location"],[19,"Major Business Routes","textarea"],[20,"Other Operating Regions","textarea"],[21,"Route Remarks","textarea"]]],
    ["D. Commercial Information",[[22,"Preferred Rate Basis","select",["Trip-wise","Per KM","Per MT","Monthly Contract","Other"]],[23,"Existing Transport Rate","text"],[24,"Expected Transport Rate","text"],[25,"Payment Terms","select",["Advance Payment","Payment on Delivery (POD)","Immediate Payment","7 Days Credit","15 Days Credit","30 Days Credit","45 Days Credit","60 Days Credit","Weekly Settlement","Fortnightly Settlement","Monthly Settlement","Custom Terms","Not Yet Confirmed"]],[26,"Credit Period","text"],[27,"Billing Frequency","select",["Per Trip / Per Consignment","Daily","Weekly","Fortnightly (Every 15 Days)","Monthly","Milestone-Based","Custom Frequency","Not Yet Confirmed"]],[28,"Existing Transporter","text"],[29,"Current Transport Arrangement","select",["Own Fleet","Dedicated Transporter","Multiple Transporter","Market-Based Booking","Transport Broker","Mixed Arrangement"]]]],
    ["E. Business Opportunity",[[30,"Current Transportation Problems","multiselect",["Truck Not Available","Vehicle Shortage During Peak Season","Last-Minute Vehicle Cancellation","Preferred Vehicle Not Available","Late Delivery","Irregular Delivery Schedule","Transit Delay","Missed Delivery Commitment","High Transportation Cost","Frequent Rate Fluctuation","Unexpected Additional Charges","No Competitive Rates","Poor Transporter Coordination","Delayed Response","Lack of Tracking Information","Poor Customer Support","Unprofessional Driver Behaviour","Goods Damage","Goods Shortage","Improper Loading / Unloading","Packaging Damage","Theft / Loss Concern","Delayed POD (Proof of Delivery)","Missing Transport Documents","Invoice / Billing Disputes","GST / E-Way Bill Coordination Issues","Unclear Billing","Payment Disputes","Unfavourable Credit Terms","Advance Payment Pressure","No Major Problem","Other (Specify)"]],[31,"Additional Transport Requirement","textarea"],[32,"Expected Business Start Date","date"],[33,"Estimated Monthly Business Value","number"],[34,"Estimated Annual Business Value","number"],[35,"Business Opportunity Remarks","textarea"],[36,"Salesperson Assessment","select",["High Business Potential","Medium Business Potential","Low Business Potential","Not Suitable for Our Services","Further Evaluation Required","Unable to Assess"]],[37,"Next Business Discussion Date","date"]]],
    ["F. Record Information",[[38,"Business Profile ID - Auto Generated","readonly"],[39,"Lead ID - Auto Linked","readonly"],[40,"Recorded By","readonly"],[41,"Record Date","readonly"],[42,"Last Modified By","readonly"],[43,"Last Modified Date","readonly"]]]
  ];
  let leads=[], selected=null, profile=null;
  const list=$("ldmV2BusinessLeadRows"), wrap=$("ldmV2BusinessFormWrap"), sectionsHost=$("ldmV2BusinessSections");
  const mk=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  async function locSearch(input){
    const q=input.value.trim();if(q.length<2)return;
    try{
      const r=await fetch("https://lgd-json-api.vercel.app/api/search?q="+encodeURIComponent(q)+"&limit=12",{headers:{Accept:"application/json"}});
      if(!r.ok)return;const j=await r.json(),data=j.data||j.results||j,dl=$("ldmV2LocationSuggestions");dl.replaceChildren();
      const add=x=>{const v=typeof x==="string"?x:(x?.name||x?.label||"");if(v){const o=mk("option");o.value=v;dl.appendChild(o);}};
      if(Array.isArray(data))data.forEach(add);else if(data&&typeof data==="object")Object.values(data).forEach(a=>Array.isArray(a)&&a.forEach(add));
    }catch(e){/* remote lookup remains optional while typing */}
  }
  function fieldControl(f,value){
    const [no,label,type,opts]=f;let el;
    if(type==="textarea"){el=mk("textarea");el.rows=2;}
    else if(type==="select"||type==="multiselect"){el=mk("select");if(type==="multiselect"){el.multiple=true;el.size=4;}else{const o=mk("option");o.value="";o.textContent="Select";el.appendChild(o);} (opts||[]).forEach(v=>{const o=mk("option",null,v);o.value=v;el.appendChild(o);});}
    else{el=mk("input");el.type=type==="location"?"search":type;if(type==="location")el.setAttribute("list","ldmV2LocationSuggestions");}
    el.className="ldm-v2-business-input";el.dataset.fieldNo=String(no);
    if(type==="multiselect"){const vals=Array.isArray(value)?value:[];Array.from(el.options).forEach(o=>o.selected=vals.includes(o.value));}
    else el.value=value==null?"":String(value);
    if(type==="readonly")el.readOnly=true;
    if(type==="location")el.addEventListener("input",()=>locSearch(el));
    return el;
  }
  function renderProfile(p){
    sectionsHost.replaceChildren();const dl=mk("datalist");dl.id="ldmV2LocationSuggestions";sectionsHost.appendChild(dl);
    const data=p?.profile_data||{};
    sections.forEach(([name,fields])=>{
      const card=mk("section","ldm-v2-business-card"),heading=mk("h4",null,name),grid=mk("div","ldm-v2-business-grid");card.appendChild(heading);
      fields.forEach(f=>{
        const [no,label,type]=f,box=mk("label","ldm-v2-business-field"),caption=mk("span",null,no+". "+label);box.appendChild(caption);
        const auto={38:p?.business_profile_id||"",39:p?.lead_id||selected?.lead_id||"",40:p?.recorded_by||"",41:p?.record_date||"",42:p?.last_modified_by||"",43:p?.last_modified_date||""};
        const el=fieldControl(f,no>=38?auto[no]:data[String(no)]);box.appendChild(el);
        if(no===30){const other=mk("input","ldm-v2-business-input ldm-v2-problem-other");other.type="text";other.placeholder="Other (Specify)";other.dataset.otherFor="30";other.value=data["30_other"]||"";other.hidden=!(Array.isArray(data["30"])&&data["30"].includes("Other (Specify)"));el.addEventListener("change",()=>other.hidden=!Array.from(el.selectedOptions).some(o=>o.value==="Other (Specify)"));box.appendChild(other);}
        grid.appendChild(box);
      });
      card.appendChild(grid);sectionsHost.appendChild(card);
    });
  }
  async function load(){
    list.innerHTML='<tr><td colspan="7" class="ldm-v2-empty">Loading Open leads...</td></tr>';
    try{
      const r=await api("/api/leads/business-profiles");leads=r.leads||[];list.replaceChildren();
      if(!leads.length){list.innerHTML='<tr><td colspan="7" class="ldm-v2-empty">No Open leads.</td></tr>';wrap.hidden=true;return;}
      leads.forEach(lead=>{
        const tr=mk("tr","ldm-v2-business-lead-row");tr.dataset.id=lead.lead_id;
        tr.appendChild(mk("td","ldm-v2-fixed-cell","Open"));tr.appendChild(mk("td","ldm-v2-fixed-cell",lead.lead_code));
        [["lead_source",lead.lead_source],["company_name",lead.company_name],["contact_person_name",lead.contact_person_name],["contact_number",lead.contact_number],["address",lead.address]].forEach(([key,val])=>{
          const td=mk("td");if(key==="contact_number"){td.textContent=val||"";td.className="ldm-v2-fixed-cell";}else{const el=key==="address"?mk("textarea"):mk("input");el.value=val||"";el.dataset.header=key;el.className="ldm-v2-header-edit";td.appendChild(el);}tr.appendChild(td);
        });
        tr.addEventListener("click",()=>select(lead,tr));list.appendChild(tr);
      });
    }catch(e){list.innerHTML='<tr><td colspan="7" class="ldm-v2-empty">Could not load Open leads.</td></tr>';message(e.message||"Could not load Open leads.","is-error");}
  }
  async function select(lead,tr){
    selected=lead;host.querySelectorAll(".ldm-v2-business-lead-row").forEach(x=>x.classList.toggle("is-selected",x===tr));
    try{const r=await api("/api/leads/"+lead.lead_id+"/business-profile");profile=r.lead;wrap.hidden=false;$("ldmV2BusinessSelectedTitle").textContent=lead.lead_code+" · "+lead.company_name;$("ldmV2BusinessRecordMeta").textContent=profile.business_profile_id?"Business Profile ID "+profile.business_profile_id:"";renderProfile(profile);$("ldmV2SaveLeadHeader").disabled=false;}
    catch(e){message(e.message||"Open Lead could not be loaded.","is-error");}
  }
  function rowData(){return list.querySelector('[data-id="'+selected.lead_id+'"]');}
  function headerData(){const r=rowData();return {lead_source:r.querySelector('[data-header="lead_source"]').value,company_name:r.querySelector('[data-header="company_name"]').value,contact_person_name:r.querySelector('[data-header="contact_person_name"]').value,address:r.querySelector('[data-header="address"]').value};}
  async function save(){
    if(!selected)return;const data={};sectionsHost.querySelectorAll("[data-field-no]").forEach(el=>{data[el.dataset.fieldNo]=el.multiple?Array.from(el.selectedOptions).map(o=>o.value):el.value.trim();});
    const other=sectionsHost.querySelector('[data-other-for="30"]');if(other)data["30_other"]=other.value.trim();
    const r=await api("/api/leads/"+selected.lead_id+"/business-profile",{...headerData(),profile_data:data});
    selected={...selected,...r.lead};profile=r.profile;message("Business Profile saved / updated.","is-success");await load();const tr=list.querySelector('[data-id="'+selected.lead_id+'"]');if(tr)await select(selected,tr);
  }
  $("ldmV2SaveLeadHeader").addEventListener("click",async()=>{if(!selected)return;const b=$("ldmV2SaveLeadHeader");b.disabled=true;try{const r=await api("/api/leads/"+selected.lead_id+"/business-profile",{...headerData(),profile_data:profile?.profile_data||{}});selected={...selected,...r.lead};message("Lead details updated.","is-success");await load();const tr=list.querySelector('[data-id="'+selected.lead_id+'"]');if(tr)await select(selected,tr);}catch(e){message(e.message||"Lead details were not saved.","is-error");}finally{b.disabled=false;}});
  $("ldmV2SaveBusinessProfile").addEventListener("click",async()=>{const b=$("ldmV2SaveBusinessProfile");b.disabled=true;try{await save();}catch(e){message(e.message||"Business Profile was not saved.","is-error");}finally{b.disabled=false;}});
  $("ldmV2OpenEnquiry").addEventListener("click",()=>{if(!selected)return;const params=new URLSearchParams({lead_id:selected.lead_id,lead_code:selected.lead_code||"",company_name:headerData().company_name,contact_person_name:headerData().contact_person_name,contact_number:selected.contact_number||"",address:headerData().address});if(window.erpForms?.openEnquiryWorkspace)window.erpForms.openEnquiryWorkspace({forceSameTab:true,initialLead:{lead_id:selected.lead_id,lead_code:selected.lead_code,company_name:params.get("company_name"),contact_person_name:params.get("contact_person_name"),contact_number:selected.contact_number,address:params.get("address"),source_id:selected.source_id,lead_source:selected.lead_source}});else message("Dedicated Enquiry Form integration is not available in the current application.","is-error");});
  $("ldmV2RefreshBusiness").addEventListener("click",load);load();
};
