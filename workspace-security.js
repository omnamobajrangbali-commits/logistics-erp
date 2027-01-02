'use strict';
(()=>{
 let stamp=0,active=null,rights=null,applyRaf=0;
 const rightsCache=new Map();
 const inflight=new Map();
 const RIGHTS_TTL=60000;
 const tabs=()=>[...document.querySelectorAll('.erp-nav-tab[data-module-code]')];
 const has=(resource,action='VIEW')=>{
  if(rights?.isSuperAdmin)return true;
  if(action==='OPEN')return !!rights?.permissions?.some(p=>p.resource_code===resource&&['ENTRY','VIEW','EDIT'].includes(p.action_code));
  const code=action==='CREATE'?'ENTRY':action;
  return !!rights?.permissions?.some(p=>p.resource_code===resource&&p.action_code===code);
 };
 function moduleAllowed(code){return rights?.isSuperAdmin||rights?.permissions?.some(p=>p.module_code===code&&['ENTRY','VIEW','EDIT'].includes(p.action_code));}
 function apply(){
  for(const t of tabs()){const allow=!!moduleAllowed(t.dataset.moduleCode);t.disabled=!allow;t.hidden=!allow;t.style.display=allow?'':'none';}
  for(const card of document.querySelectorAll('.erp-module-card[data-module-code]')){const allow=!!moduleAllowed(card.dataset.moduleCode);card.disabled=!allow;card.hidden=!allow;card.style.display=allow?'':'none';}
  for(const node of document.querySelectorAll('[data-security-resource]')){const r=node.dataset.securityResource;const a=node.dataset.securityAction||'VIEW';const ok=has(r,a);node.hidden=!ok;if('disabled'in node)node.disabled=!ok;}
  for(const node of document.querySelectorAll('[data-security-field][data-security-resource]')){const p=rights?.fields?.[node.dataset.securityResource]?.[node.dataset.securityField];node.hidden=!p?.can_view;if('readOnly'in node)node.readOnly=!p?.can_edit;if('disabled'in node)node.disabled=!p?.can_edit;}
 }
 function scheduleApply(){
  if(applyRaf)return;
  applyRaf=window.requestAnimationFrame(()=>{applyRaf=0;apply();});
 }
 function hydrate(cid,data){
  const key=String(cid||'');
  if(!key||!data||!Array.isArray(data.permissions))return;
  const existing=rightsCache.get(key)?.data;
  const merged={
   success:true,
   companyId:Number(key)||key,
   isSuperAdmin:Boolean(data.isSuperAdmin),
   permissions:data.permissions,
   fields:data.fields||existing?.fields||{}
  };
  rightsCache.set(key,{data:merged,exp:Date.now()+(data.fields?RIGHTS_TTL:10000)});
  if(String(document.documentElement.dataset.activeCompanyId||'')===key){
   active=key;
   rights=merged;
   apply();
  }
 }
 async function fetchRights(cid){
  if(inflight.has(cid))return inflight.get(cid);
  const promise=(async()=>{
   const f=window.erpPreviewDemo?.fetch||window.fetch;
   const headers={};
   if(/^\d+$/.test(cid)&&Number(cid)>0)headers['x-company-id']=cid;
   if(window.__erpCompanySelectPromise && String(window.__erpCompanySelectCid||'')===cid){
    try{await window.__erpCompanySelectPromise;}catch{}
   }
   let r=await f('/api/security/me?cid='+encodeURIComponent(cid),{cache:'no-store',credentials:'same-origin',headers});
   if(r.status===403&&/^\d+$/.test(cid)){
    const s=await f('/api/auth/select-company',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','x-company-id':cid},body:JSON.stringify({companyId:Number(cid)})});
    if(s.ok)r=await f('/api/security/me?cid='+encodeURIComponent(cid),{cache:'no-store',credentials:'same-origin',headers});
   }
   const raw=await r.text().catch(()=>'');
   let d={};
   try{d=raw?JSON.parse(raw):{};}catch{}
   if(!r.ok||!d.success||String(d.companyId)!==cid){
    const fallback=raw&&raw.length<200&&!/^\s*</.test(raw)?raw.trim():`HTTP ${r.status}`;
    throw Object.assign(new Error(d.message||d.error||`SECURITY LOAD FAILED (${fallback})`),{status:r.status});
   }
   rightsCache.set(cid,{data:d,exp:Date.now()+RIGHTS_TTL});
   return d;
  })().finally(()=>{inflight.delete(cid);});
  inflight.set(cid,promise);
  return promise;
 }
 async function refresh(force=false){
  const cid=document.documentElement.dataset.activeCompanyId||null;
  if(!cid){active=null;rights=null;apply();return;}
  if(!force&&cid===active&&rights&&rights.fields&&Object.keys(rights.fields).length>0)return;
  const n=++stamp;
  const cached=rightsCache.get(cid);
  if(cached&&!force){
   rights=cached.data;
   active=cid;
   apply();
   if(cached.exp>Date.now()&&cached.data.fields&&Object.keys(cached.data.fields).length>0)return;
  }else if(cid!==active){
   active=cid;
   rights=null;
  }
  try{
   const d=await fetchRights(cid);
   if(n!==stamp||String(document.documentElement.dataset.activeCompanyId||'')!==cid)return;
   const hadRights=Boolean(rights&&rights.permissions);
   rights=d;
   active=cid;
   apply();
   if(!hadRights&&document.documentElement.dataset.erpCurrentScreen!=='module-home'){
    const selected=tabs().find(t=>t.classList.contains('active')&&!t.disabled)||tabs().find(t=>!t.disabled);
    if(selected)selected.click();
   }
  }catch(e){
   if(n===stamp&&!rights)active=null;
   console.error('ERP SECURITY LOAD FAILED',e);
  }
 }
 window.erpSecurity={
  can:has,
  isSuperAdmin:()=>Boolean(rights?.isSuperAdmin),
  field:(r,f)=>rights?.fields?.[r]?.[f]||{can_view:false,can_edit:false},
  hydrate,
  invalidate:cid=>{if(cid)rightsCache.delete(String(cid));else rightsCache.clear();},
  refresh:(force=true)=>{active=null;return refresh(force);}
 };
 document.addEventListener('click',e=>{const t=e.target.closest?.('.erp-nav-tab[data-module-code]');if(t&&!moduleAllowed(t.dataset.moduleCode)){e.preventDefault();e.stopImmediatePropagation();}},true);
 new MutationObserver(()=>refresh(false)).observe(document.documentElement,{attributes:true,attributeFilter:['data-active-company-id']});
 // Coalesce DOM mutations so large screens (Module Explorer / 218 masters) don't run apply() synchronously hundreds of times.
 if(document.body)new MutationObserver(scheduleApply).observe(document.body,{childList:true,subtree:true});
 refresh(false);
})();
