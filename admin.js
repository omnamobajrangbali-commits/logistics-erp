"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById(id), msg=(s,bad=false)=>{ $("adminMessage").textContent=s; $("adminMessage").className=bad?"error":"success"; };
 const api=async(url,body)=>{const r=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});const d=await r.json();if(!r.ok||!d.success)throw Error(d.message||"REQUEST FAILED");return d;};
 let users=[],companies=[],roles=[];
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function showView(v){document.querySelectorAll(".view").forEach(x=>x.hidden=x.id!=="view-"+v);document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x.dataset.view===v));$("pageTitle").textContent=({users:"User Master",roles:"Role Master",permissions:"Permission Master",company:"Company Access Control",audit:"Security Audit Log"})[v];}
 document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
 async function load(){try{
  const [u,r,c,a]=await Promise.all([api("/api/admin/users"),api("/api/admin/roles"),api("/api/admin/security/catalog"),api("/api/admin/audit")]);
  users=u.users;companies=u.companies;roles=r.roles;
  $("companyIds").innerHTML=companies.map(x=>'<option value="'+esc(x.company_id)+'">'+esc(x.company_legal_name||x.trade_display_name)+'</option>').join("");
  $("roleCompany").innerHTML=companies.map(x=>'<option value="'+esc(x.company_id)+'">'+esc(x.company_legal_name||x.trade_display_name)+'</option>').join("");
  $("usersBody").innerHTML=users.map(x=>'<tr><td>'+esc(x.full_name)+'</td><td>'+esc(x.username)+'</td><td>'+(x.is_super_admin?"SYSTEM ADMIN":"USER")+'</td><td>'+(x.is_active?"ACTIVE":"INACTIVE")+'</td><td>'+(x.is_super_admin?"PROTECTED":'<button data-edit="'+esc(x.user_id)+'">EDIT</button>')+'</td></tr>').join("");
  $("rolesBody").innerHTML=roles.map(x=>'<tr><td>'+esc(companies.find(c=>String(c.company_id)===String(x.company_id))?.company_legal_name||x.company_id)+'</td><td>'+esc(x.role_name)+'</td><td>'+esc(x.description||"—")+'</td><td>'+(x.is_active?"ACTIVE":"INACTIVE")+'</td></tr>').join("");
  $("accessBody").innerHTML=u.access.map(a=>'<tr><td>'+esc(companies.find(c=>String(c.company_id)===String(a.company_id))?.company_legal_name||a.company_id)+'</td><td>'+esc(users.find(x=>String(x.user_id)===String(a.user_id))?.full_name||a.user_id)+'</td><td>'+(a.is_active?"ACTIVE":"INACTIVE")+'</td></tr>').join("");
  $("permissionSummary").textContent=c.modules.length+" modules · "+c.resources.length+" resources · "+c.actions.length+" actions · "+c.fields.length+" protected fields registered.";
  $("auditBody").innerHTML=a.events.map(x=>\x27<tr><td>\x27+esc(x.changed_at||"—")+\x27</td><td>\x27+esc(x.event_type)+\x27</td><td>\x27+esc(x.target_user_id||x.changed_by||"—")+\x27</td><td>\x27+esc(x.company_id||"GLOBAL")+\x27</td></tr>\x27).join("");
  document.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>{const x=users.find(v=>String(v.user_id)===b.dataset.edit);$("userId").value=x.user_id;$("fullName").value=x.full_name;$("username").value=x.username;$("password").value="";$("canCreateCompany").checked=x.can_create_company;$("isActive").checked=x.is_active;document.querySelectorAll("#companyIds option").forEach(o=>o.selected=u.access.some(a=>String(a.user_id)===String(x.user_id)&&String(a.company_id)===o.value&&a.is_active));$("userForm").scrollIntoView({behavior:"smooth"});}));
 }catch(e){msg(e.message,true);}}
 $("userForm").addEventListener("submit",async e=>{e.preventDefault();try{const d=await api("/api/admin/users/save",{userId:$("userId").value||null,fullName:$("fullName").value,username:$("username").value,password:$("password").value,isActive:$("isActive").checked,canCreateCompany:$("canCreateCompany").checked,companyIds:Array.from($("companyIds").selectedOptions).map(o=>Number(o.value))});msg("User saved: "+d.userId);$("userForm").reset();$("userId").value="";load();}catch(x){msg(x.message,true);}});
 $("roleForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/admin/roles/save",{companyId:Number($("roleCompany").value),roleName:$("roleName").value,description:$("roleDescription").value,roleId:$("roleId").value||null});msg("Role saved.");$("roleForm").reset();load();}catch(x){msg(x.message,true);}});
 $("adminLogout").addEventListener("click",async()=>{try{await fetch("/api/auth/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});}finally{location.href="/";}});
 load();
});