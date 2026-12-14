'use strict';
(()=>{
 let stamp=0,active=null,rights=null;
 const tabs=()=>[...document.querySelectorAll('.erp-nav-tab[data-module-code]')];
 const has=(resource,action='VIEW')=>{
  if(action==='OPEN')return !!rights?.permissions?.some(p=>p.resource_code===resource&&['ENTRY','VIEW','EDIT'].includes(p.action_code));
  const code=action==='CREATE'?'ENTRY':action;
  return !!rights?.permissions?.some(p=>p.resource_code===resource&&p.action_code===code);
 };
 function moduleAllowed(code){return rights?.isSuperAdmin||rights?.permissions?.some(p=>p.module_code===code&&['ENTRY','VIEW','EDIT'].includes(p.action_code));}
 function apply(){for(const t of tabs()){const allow=!!moduleAllowed(t.dataset.moduleCode);t.disabled=!allow;t.hidden=!allow;t.style.display=allow?'':'none';}
  for(const card of document.querySelectorAll('.erp-module-card[data-module-code]')){const allow=!!moduleAllowed(card.dataset.moduleCode);card.disabled=!allow;card.hidden=!allow;card.style.display=allow?'':'none';}
  for(const node of document.querySelectorAll('[data-security-resource]')){const r=node.dataset.securityResource;const a=node.dataset.securityAction||'VIEW';const ok=has(r,a);node.hidden=!ok;if('disabled'in node)node.disabled=!ok;}
  for(const node of document.querySelectorAll('[data-security-field][data-security-resource]')){const p=rights?.fields?.[node.dataset.securityResource]?.[node.dataset.securityField];node.hidden=!p?.can_view;if('readOnly'in node)node.readOnly=!p?.can_edit;if('disabled'in node)node.disabled=!p?.can_edit;}
 }
 async function refresh(){const cid=document.documentElement.dataset.activeCompanyId||null;if(cid===active)return;active=cid;const n=++stamp;rights=null;apply();if(!cid)return;try{const r=await (window.erpPreviewDemo?.fetch||window.fetch)('/api/security/me',{cache:'no-store'});const d=await r.json();if(n!==stamp||!r.ok||!d.success||String(d.companyId)!==cid)return;rights=d;apply();const selected=tabs().find(t=>t.classList.contains('active')&&!t.disabled)||tabs().find(t=>!t.disabled);if(selected)selected.click();}catch(e){console.error('ERP SECURITY LOAD FAILED',e);}}
 window.erpSecurity={can:has,field:(r,f)=>rights?.fields?.[r]?.[f]||{can_view:false,can_edit:false},refresh:()=>{active=null;return refresh();}};
 document.addEventListener('click',e=>{const t=e.target.closest?.('.erp-nav-tab[data-module-code]');if(t&&!moduleAllowed(t.dataset.moduleCode)){e.preventDefault();e.stopImmediatePropagation();}},true);
 new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['data-active-company-id']});
 // New resource controls can opt in via data-security-resource/action/field attributes.
 new MutationObserver(()=>apply()).observe(document.body,{childList:true,subtree:true});refresh();
})();
