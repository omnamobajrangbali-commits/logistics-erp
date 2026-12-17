"use strict";
(() => {
 const $=id=>document.getElementById(id);
 const root=document.documentElement;
 let companyId=null,loading=false;
 async function request(url,body){
  const options={cache:"no-store",credentials:"same-origin"};
  if(body!==undefined){options.method="POST";options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(body);}
  const response=await (window.erpPreviewDemo?.fetch||window.fetch)(url,options),data=await response.json();
  if(!response.ok||!data.success)throw Error(data.message||"BRANCH REQUEST FAILED");
  return data;
 }
 function setBranch(branch){
  if(!branch)return;
  root.dataset.activeBranchId=String(branch.branch_id);
  root.dataset.activeBranchCode=branch.branch_code||"";
  root.dataset.activeBranchName=branch.branch_name||"";
  const select=$("activeBranchSelect"),code=$("activeBranchCode"),control=$("activeBranchControl");
  if(control)control.hidden=false;
  if(select)select.value=String(branch.branch_id);
  if(code)code.textContent=(branch.branch_code||"")+" · "+(branch.branch_name||"");
  document.dispatchEvent(new CustomEvent("erp:branchchange",{detail:{branch}}));
 }
 function clear(){
  const select=$("activeBranchSelect"),control=$("activeBranchControl");
  if(control)control.hidden=true;
  if(select){select.replaceChildren(new Option("SELECT COMPANY FIRST",""));select.disabled=true;}
  if($("activeBranchCode"))$("activeBranchCode").textContent="NO ACTIVE BRANCH";
  delete root.dataset.activeBranchId;delete root.dataset.activeBranchCode;delete root.dataset.activeBranchName;
 }
 async function refresh(){
  const cid=root.dataset.activeCompanyId||"";
  if(!cid){companyId=null;clear();return;}
  if(cid===companyId&&loading)return;
  companyId=cid;loading=true;
  const select=$("activeBranchSelect");
  if(select){select.disabled=true;select.replaceChildren(new Option("LOADING BRANCHES...",""));}
  try{
   const data=await request("/api/branch/context");
   if(root.dataset.activeCompanyId!==cid)return;
   if(select){
    select.replaceChildren();
    (data.branches||[]).forEach(b=>select.add(new Option(b.branch_name+" ("+b.branch_code+")",String(b.branch_id))));
    select.disabled=(data.branches||[]).length<2;
   }
   if(data.activeBranch)setBranch(data.activeBranch);
   else {clear();if(select)select.replaceChildren(new Option("NO BRANCH ACCESS",""));}
  }catch(error){
   if(root.dataset.activeCompanyId===cid){clear();if($("activeBranchCode"))$("activeBranchCode").textContent=error.message;}
  }finally{loading=false;}
 }
 async function selectBranch(id){
  const select=$("activeBranchSelect");
  if(!id)return;
  select.disabled=true;
  try{const data=await request("/api/branch/select",{branchId:Number(id)});setBranch(data.branch);}
  catch(error){if($("activeBranchCode"))$("activeBranchCode").textContent=error.message||"BRANCH SWITCH FAILED";await refresh();}
  finally{if(root.dataset.activeCompanyId)select.disabled=false;}
 }
 document.addEventListener("DOMContentLoaded",()=>{
  const select=$("activeBranchSelect");
  if(select)select.addEventListener("change",()=>selectBranch(select.value));
  new MutationObserver(()=>refresh()).observe(root,{attributes:true,attributeFilter:["data-active-company-id"]});
  refresh();
 });
 window.addEventListener("pageshow",refresh);
 window.erpBranch={refresh,activeId:()=>root.dataset.activeBranchId||null,activeName:()=>root.dataset.activeBranchName||null};
})();