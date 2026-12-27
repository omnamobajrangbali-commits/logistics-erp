"use strict";
(()=>{
const $=id=>document.getElementById(id);
const api=async(url,opts={})=>{const cid=document.documentElement.dataset.activeCompanyId||"";const headers={...(opts.headers||{})};if(cid)headers["x-company-id"]=cid;if(opts.body)headers["Content-Type"]="application/json";const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...opts,headers});const d=await r.json();if(!r.ok||!d.success)throw Error(d.message||"Request failed");return d;};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fields=["department_code","department_name","description","department_head_name"];
function open(opts={}){
 if(!document.documentElement.dataset.activeCompanyId)return;
 const wm=window.erpWindowManager;if(wm?.shouldAutoNewTab("DEP-01",opts)){window.erpLaunchInNewTab?.("DEP-01");return;}
 if(wm?.has("DEP-01")&&!opts.forceReload){wm.focus("DEP-01");return;}
 const host=wm?.mount("DEP-01",{title:"MASTER · DEPARTMENT MASTER",tcode:"DEP-01",module:"MST",fresh:true});
 if(!host)return;
 host.innerHTML=`<section class="ef-window dep-window" id="depMaster">
 <header class="ef-title"><span>MASTER · DEPARTMENT MASTER (DEP-01)</span><span class="erp-form-id-badge">DEPARTMENT REGISTER</span><div class="ef-header-actions"><button type="button" id="depClose" class="ef-back-to-fy">CLOSE ×</button></div></header>
 <div class="dep-toolbar"><div><b>DEPARTMENT REGISTER</b><small>Company-wise department master</small></div><div class="dep-actions"><button id="depTemplate" type="button">DOWNLOAD EXCEL TEMPLATE</button><button id="depExport" type="button">EXPORT REGISTER</button><label class="dep-upload">UPLOAD EXCEL<input id="depUpload" type="file" accept=".xlsx,.xls,.csv"></label></div></div>
 <div class="dep-layout"><aside class="dep-list"><div class="dep-search"><input id="depSearch" type="search" placeholder="Search code, name, head…"><select id="depFilter"><option value="">All Status</option><option>ACTIVE</option><option>INACTIVE</option></select></div><div id="depRows" class="dep-rows"></div><div id="depCount" class="dep-count"></div></aside>
 <main class="dep-editor"><div class="dep-editor-head"><div><small id="depMode">NEW RECORD</small><h2 id="depHeading">Add Department</h2></div><span id="depId" class="dep-id">AUTO ID · ON SAVE</span></div>
 <form id="depForm"><div class="dep-grid">
 <label>Department Code *<div class="dep-combo"><input id="department_code" maxlength="40" required autocomplete="off" placeholder="ACC / FIN / HR / GST"><div class="dep-suggest" data-for="department_code"></div></div></label>
 <label>Department Name *<div class="dep-combo"><input id="department_name" maxlength="160" required autocomplete="off" placeholder="Accounts / Finance / HR"><div class="dep-suggest" data-for="department_name"></div></div></label>
 <label class="dep-wide">Description<div class="dep-combo"><input id="description" maxlength="1000" autocomplete="off" placeholder="Short department description"><div class="dep-suggest" data-for="description"></div></div></label>
 <label>Department Head (Optional)<div class="dep-combo"><input id="department_head_name" maxlength="180" autocomplete="off" placeholder="Search or add head name"><div class="dep-suggest" data-for="department_head_name"></div></div></label>
 <label>Status<select id="status"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>
 <label class="dep-wide">Remarks<textarea id="remarks" rows="3" maxlength="1000" placeholder="Optional remarks"></textarea></label></div>
 <div id="depNotice" role="status"></div><div class="dep-form-actions"><button type="button" id="depNew">NEW</button><button type="button" id="depDeactivate" disabled>MARK INACTIVE</button><button type="submit" class="dep-save">SAVE DEPARTMENT</button></div></form></main></div></section>`;
 let rows=[],selected=null;
 const notice=(s,bad=false)=>{const n=$("depNotice");n.textContent=s;n.className=bad?"is-error":"is-ok";};
 const fill=row=>{selected=row||null;fields.forEach(k=>$(k).value=row?.[k]||"");$("remarks").value=row?.remarks||"";$("status").value=row?.status||"ACTIVE";$("depId").textContent=row?"DEPARTMENT ID · "+row.department_id:"AUTO ID · ON SAVE";$("depMode").textContent=row?"EDIT RECORD":"NEW RECORD";$("depHeading").textContent=row?"Edit Department":"Add Department";$("depDeactivate").disabled=!row||row.status==="INACTIVE";$("depRows").querySelectorAll(".dep-row").forEach(x=>x.classList.toggle("active",Number(x.dataset.id)===Number(row?.department_id)));};
 const render=()=>{const root=$("depRows");root.replaceChildren();rows.forEach(row=>{const b=document.createElement("button");b.type="button";b.className="dep-row";b.dataset.id=row.department_id;b.innerHTML=`<span class="dep-row-code">${esc(row.department_code)}</span><span class="dep-row-name">${esc(row.department_name)}</span><small>${esc(row.department_head_name||"No department head")}</small><i class="${row.status==="ACTIVE"?"active":"inactive"}">${row.status}</i>`;b.onclick=()=>fill(row);root.append(b);});$("depCount").textContent=rows.length+" department(s)";};
 const load=async()=>{try{const d=await api("/api/department-master?q="+encodeURIComponent($("depSearch").value)+"&status="+encodeURIComponent($("depFilter").value));rows=d.rows;render();}catch(e){notice(e.message,true);}};
 const suggestions=(input)=>{const key=input.id,box=$("depMaster").querySelector('[data-for="'+key+'"]');const q=input.value.trim().toLowerCase();box.replaceChildren();if(!q){box.hidden=true;return;}const vals=[...new Set(rows.map(r=>r[key]).filter(Boolean))].filter(v=>String(v).toLowerCase().includes(q)).slice(0,6);vals.forEach(v=>{const b=document.createElement("button");b.type="button";b.textContent=v;b.onclick=()=>{input.value=v;box.hidden=true;};box.append(b);});if(!vals.some(v=>String(v).toLowerCase()===q)){const b=document.createElement("button");b.type="button";b.className="dep-create";b.textContent='+ Create "'+input.value.trim()+'"';b.onclick=()=>{input.dataset.pending="1";box.hidden=true;notice("New value kept as pending in this department form. Save the form to commit.");};box.append(b);}box.hidden=false;};
 fields.forEach(k=>{const input=$(k);input.addEventListener("input",()=>suggestions(input));input.addEventListener("focus",()=>suggestions(input));input.addEventListener("keydown",e=>{if(e.key==="Escape")$("depMaster").querySelector('[data-for="'+k+'"]').hidden=true;});});
 $("depSearch").oninput=()=>load();$("depFilter").onchange=()=>load();
 $("depNew").onclick=()=>{ $("depForm").reset();fill(null);notice("");};
 $("depClose").onclick=()=>wm.close("DEP-01");
 $("depForm").onsubmit=async e=>{e.preventDefault();const body={};fields.forEach(k=>body[k]=$(k).value.trim());body.status=$("status").value;body.remarks=$("remarks").value.trim();try{const d=await api("/api/department-master",{method:"POST",body:JSON.stringify(body)});await load();const saved=rows.find(r=>Number(r.department_id)===Number(d.row.department_id))||d.row;fill(saved);notice("Department saved successfully.");}catch(err){notice(err.message,true);}};
 $("depDeactivate").onclick=async()=>{if(!selected)return;try{await api("/api/department-master?id="+selected.department_id,{method:"DELETE"});await load();fill(null);notice("Department marked inactive.");}catch(e){notice(e.message,true);}};
 const csv=(data)=>{const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';return data.map(row=>row.map(quote).join(",")).join("\r\n");};
 const headers=["department_code","department_name","description","department_head_name","status","remarks"];
 const download=(name,content,type)=>{const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);};
 $("depTemplate").onclick=()=>download("Department_Master_Template.csv",csv([headers,["ACC","Accounts","Accounting and bookkeeping","","ACTIVE",""]]),"text/csv;charset=utf-8");
 $("depExport").onclick=()=>download("Department_Register.csv",csv([headers,...rows.map(r=>headers.map(k=>r[k]))]),"text/csv;charset=utf-8");
 $("depUpload").onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{let data;if(file.name.toLowerCase().endsWith(".csv")){const text=await file.text();const lines=text.split(/\r?\n/).filter(Boolean).map(line=>line.match(/(".*?"|[^,]+)(?=,|$)/g)?.map(v=>v.replace(/^"|"$/g,"").replace(/""/g,'"'))||[]);const hs=lines.shift().map(x=>x.trim().toLowerCase());data=lines.map(line=>Object.fromEntries(hs.map((h,i)=>[h,line[i]||""])));}else{const buf=await file.arrayBuffer();const book=await window.erpReadExcelWorkbook?.(buf);if(!book?.rows)throw Error("XLSX reader unavailable. Please upload CSV template.");data=book.rows;}const result=await api("/api/department-master/import",{method:"POST",body:JSON.stringify({rows:data})});await load();notice("Import done: "+result.inserted+" added, "+result.updated+" updated, "+result.errors.length+" row errors.");}catch(err){notice(err.message,true);}finally{e.target.value="";}};
 load();fill(null);
}
window.erpDepartmentMaster={open};
})();