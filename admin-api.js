"use strict";
const totp2fa=require("./totp-2fa");
const activityAudit=require("./activity-audit");
module.exports=async function({req,res,urlPath,user,session,pool,sessions,readBody,hashPassword,verifyPassword,sendJson,deny,hasDatabaseConfig=true,authToken=""}){
 if(session.mode!=="admin"||!user.is_super_admin||!user.is_active)return deny(res,403,"ADMINISTRATION ACCESS DENIED");
 const audit=(db,cid,uid,type,before,after)=>db.query("INSERT INTO public.erp_security_audit(company_id,target_user_id,event_type,old_value,new_value,changed_by) VALUES($1,$2,$3,$4,$5,$6)",[cid||null,uid||null,type,before==null?null:JSON.stringify(before),after==null?null:JSON.stringify(after),user.user_id]);
 if(req.method==="GET"&&urlPath==="/api/admin/2fa/status"){
  const r=await pool.query("SELECT COALESCE(totp_enabled,FALSE) AS totp_enabled,(totp_secret IS NOT NULL AND totp_secret<>'' ) AS totp_configured FROM public.user_master WHERE user_id=$1 AND is_active=TRUE AND is_super_admin=TRUE",[user.user_id]);
  if(!r.rowCount)return deny(res,404,"ACTIVE ADMIN ACCOUNT NOT FOUND");
  return sendJson(res,200,{success:true,totpEnabled:r.rows[0].totp_enabled===true,totpConfigured:r.rows[0].totp_configured===true});
 }
 if(req.method==="POST"&&urlPath==="/api/admin/2fa/status"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}
  if(typeof d.enabled!=="boolean")return deny(res,400,"VALID 2FA ACTION REQUIRED");
  if(d.enabled===false&&(typeof d.currentPassword!=="string"||!d.currentPassword||d.currentPassword.length>256))return deny(res,400,"CURRENT ADMIN PASSWORD REQUIRED TO DEACTIVATE 2FA");
  const db=await pool.connect();
  try{
   await totp2fa.ensureSchema(pool);
   await db.query("BEGIN");
   const current=await db.query("SELECT user_id,password_hash,totp_secret,COALESCE(totp_enabled,FALSE) AS totp_enabled FROM public.user_master WHERE user_id=$1 AND is_active=TRUE AND is_super_admin=TRUE FOR UPDATE",[user.user_id]);
   if(!current.rowCount)throw Object.assign(Error("ACTIVE ADMIN ACCOUNT NOT FOUND"),{statusCode:404});
   const savedSecret=String(current.rows[0].totp_secret||"").trim();
   if(d.enabled===true&&!savedSecret)throw Object.assign(Error("NO SAVED AUTHENTICATOR KEY. OPEN FIRST-TIME QR / KEY SETUP."),{statusCode:409,code:"TOTP_SETUP_REQUIRED",setupRequired:true});
   if(d.enabled===false&&!await verifyPassword(d.currentPassword,current.rows[0].password_hash))throw Object.assign(Error("CURRENT ADMIN PASSWORD IS INCORRECT"),{statusCode:401});
   const wasEnabled=current.rows[0].totp_enabled===true;
   if(wasEnabled!==d.enabled){
    // Deliberately change only the enabled flag. Keep the saved secret, backup codes and replay-protection step intact.
    await db.query("UPDATE public.user_master SET totp_enabled=$1 WHERE user_id=$2 AND is_active=TRUE AND is_super_admin=TRUE",[d.enabled,user.user_id]);
    await audit(db,null,user.user_id,d.enabled?"2FA_ACTIVATED":"2FA_DEACTIVATED",{totpEnabled:wasEnabled},{totpEnabled:d.enabled});
   }
   await db.query("COMMIT");
   return sendJson(res,200,{success:true,totpEnabled:d.enabled,totpConfigured:!!savedSecret,message:d.enabled?"TWO-FACTOR AUTHENTICATION ACTIVATED.":"TWO-FACTOR AUTHENTICATION DEACTIVATED. YOUR AUTHENTICATOR KEY AND BACKUP CODES ARE RETAINED."});
  }catch(e){
   try{await db.query("ROLLBACK")}catch{}
   console.error("[ADMIN 2FA STATUS CHANGE FAILED]",{adminId:user.user_id,enabled:d.enabled,code:e.code||null,message:e.message,stack:e.stack});
   if(e.setupRequired)return sendJson(res,409,{success:false,setupRequired:true,code:"TOTP_SETUP_REQUIRED",message:e.message});
   return deny(res,e.statusCode||500,e.statusCode?e.message:"2FA STATUS CHANGE FAILED");
  }finally{db.release()}
 }
 if(req.method==="POST"&&urlPath==="/api/admin/2fa/setup"){
  try {
   const payload=await totp2fa.setupForAdmin({pool,user});
   return sendJson(res,200,payload);
  } catch(err) {
   const status=Number.isInteger(err.statusCode)&&err.statusCode>=400&&err.statusCode<=599?err.statusCode:500;
   console.error("[ADMIN 2FA SETUP FAILED]", {
    message:err.message||"Unknown setup error",
    code:err.code||"NO_ERROR_CODE",
    status,
    stack:err.stack
   });
   return sendJson(res,status,{
    success:false,
    message:err.message||"ADMIN 2FA SETUP FAILED",
    error:{message:err.message||"Unknown setup error",code:err.code||null}
   });
  }
 }
 if(req.method==="POST"&&urlPath==="/api/admin/2fa/enable"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}
  const result=await totp2fa.enableForAdmin({pool,user,code:d.code,auditFn:audit});
  if(!result.ok)return deny(res,result.status,result.message);
  return sendJson(res,200,result.body);
 }
 if(req.method==="GET"&&urlPath==="/api/admin/users"){
  const [u,c,a,p]=await Promise.all([pool.query("SELECT user_id::text,full_name,username,is_super_admin,can_create_company,is_active,created_at FROM public.user_master ORDER BY full_name"),pool.query("SELECT company_id,company_legal_name,trade_display_name FROM public.company_master ORDER BY company_legal_name"),pool.query("SELECT user_id::text,company_id,is_active FROM public.user_company_access"),pool.query("SELECT company_id,user_id::text,resource_code,action_code,is_allowed FROM public.erp_user_permissions")]);
  return sendJson(res,200,{success:true,currentUserId:String(user.user_id),users:u.rows,companies:c.rows,access:a.rows,userPermissions:p.rows});
 }
 if(req.method==="GET"&&urlPath==="/api/admin/security/catalog"){
  const [m,r,a,ra,f]=await Promise.all([pool.query("SELECT module_code,module_name,parent_module_code,display_order FROM public.erp_modules WHERE is_active ORDER BY display_order"),pool.query("SELECT resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order FROM public.erp_resources WHERE is_active ORDER BY display_order"),pool.query("SELECT action_code,action_name,display_order FROM public.erp_actions WHERE is_active ORDER BY display_order"),pool.query("SELECT resource_code,action_code FROM public.erp_resource_actions WHERE is_active"),pool.query("SELECT resource_code,field_key,field_name,field_group,is_sensitive,display_order,field_code FROM public.erp_resource_fields WHERE is_active ORDER BY display_order")]);
  return sendJson(res,200,{success:true,modules:m.rows,resources:r.rows,actions:a.rows,resourceActions:ra.rows,fields:f.rows});
 }
 if(req.method==="GET"&&urlPath==="/api/admin/audit"){
  const r=await pool.query("SELECT audit_id,company_id,target_user_id,event_type,changed_by,changed_at FROM public.erp_security_audit ORDER BY changed_at DESC,audit_id DESC LIMIT 250");
  return sendJson(res,200,{success:true,events:r.rows});
 }
 if(urlPath.startsWith("/api/admin/activity/")){
  const parsedQ=new URL(req.url,"http://127.0.0.1").searchParams;
  const filters={
   userId:parsedQ.get("userId")||"",
   from:parsedQ.get("from")||"",
   to:parsedQ.get("to")||"",
   status:parsedQ.get("status")||"all",
   sessionId:parsedQ.get("sessionId")||"",
   formCode:parsedQ.get("formCode")||"",
   eventType:parsedQ.get("eventType")||"",
   category:parsedQ.get("category")||"",
   q:parsedQ.get("q")||"",
   sort:parsedQ.get("sort")||"desc",
   page:parsedQ.get("page")||1,
   limit:parsedQ.get("limit")||100
  };
  const opts={hasDatabaseConfig,activeSessionsMap:sessions};
  if(req.method==="GET"&&urlPath==="/api/admin/activity/summary"){
   const summary=await activityAudit.getActivitySummary(pool,{token:authToken,user,session},opts);
   return sendJson(res,200,{success:true,...summary});
  }
  if(req.method==="GET"&&urlPath==="/api/admin/activity/logins"){
   const data=await activityAudit.getLoginSessions(pool,filters,opts);
   return sendJson(res,200,{success:true,...data});
  }
  if(req.method==="GET"&&urlPath==="/api/admin/activity/actions"){
   const data=await activityAudit.getFormActions(pool,filters,opts);
   return sendJson(res,200,{success:true,...data});
  }
  if(req.method==="GET"&&urlPath==="/api/admin/activity/export.xlsx"){
   const buf=await activityAudit.buildActivityExportWorkbook(pool,filters,opts);
   const stamp=new Date().toISOString().slice(0,10);
   res.writeHead(200,{
    "Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition":`attachment; filename="RAJA_ERP_Activity_Audit_${stamp}.xlsx"`,
    "Cache-Control":"no-store"
   });
   return res.end(Buffer.from(buf));
  }
  return deny(res,404,"ACTIVITY AUDIT API NOT FOUND");
 }
 if(req.method==="GET"&&urlPath==="/api/admin/roles"){
  const [r,p,f,a]=await Promise.all([pool.query("SELECT role_id::text,company_id,role_name,description,is_active FROM public.erp_roles ORDER BY company_id,role_name"),pool.query("SELECT company_id,role_id::text,resource_code,action_code,is_allowed FROM public.erp_role_permissions"),pool.query("SELECT company_id,role_id::text,resource_code,field_key,can_view,can_edit FROM public.erp_role_field_permissions"),pool.query("SELECT company_id,user_id::text,role_id::text,is_active FROM public.erp_user_roles")]);
  return sendJson(res,200,{success:true,roles:r.rows,permissions:p.rows,fieldPermissions:f.rows,assignments:a.rows});
 }
 if(req.method==="POST"&&urlPath==="/api/admin/users/save"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}
  const id=d.userId==null?null:String(d.userId),name=String(d.fullName||"").trim(),login=String(d.username||"").trim().toLowerCase(),pw=typeof d.password==="string"?d.password:"";
  if(id!==null&&!/^[1-9][0-9]{0,18}$/.test(id)||!name||name.length>150||!/^[a-z0-9_.-]{1,80}$/.test(login)||((id===null||pw)&& (pw.length<12||pw.length>256))||typeof d.isActive!=="boolean"||typeof d.canCreateCompany!=="boolean"||!Array.isArray(d.companyIds)||d.companyIds.some(x=>!Number.isSafeInteger(x)||x<1))return deny(res,400,"INVALID USER DETAILS");
  const cids=[...new Set(d.companyIds)],db=await pool.connect();let uid;
  try{await db.query("BEGIN");const valid=await db.query("SELECT company_id FROM public.company_master WHERE company_id=ANY($1::int[])",[cids]);if(valid.rowCount!==cids.length)throw Object.assign(Error("INVALID COMPANY"),{statusCode:400});
   if(id===null){const x=await db.query("INSERT INTO public.user_master(full_name,username,password_hash,is_super_admin,can_create_company,is_active) VALUES($1,$2,$3,FALSE,$4,$5) RETURNING user_id::text",[name,login,await hashPassword(pw),d.canCreateCompany,d.isActive]);uid=x.rows[0].user_id;await audit(db,null,uid,"USER_CREATED",null,{name,login,isActive:d.isActive});}
   else{const x=await db.query("SELECT user_id::text,is_super_admin,full_name,username,is_active FROM public.user_master WHERE user_id=$1 FOR UPDATE",[id]);if(!x.rowCount)throw Object.assign(Error("USER NOT FOUND"),{statusCode:404});if(x.rows[0].is_super_admin)throw Object.assign(Error("SYSTEM ADMIN PROTECTED"),{statusCode:403});uid=id;await db.query("UPDATE public.user_master SET full_name=$1,username=$2,password_hash=COALESCE($3,password_hash),can_create_company=$4,is_active=$5 WHERE user_id=$6",[name,login,pw?await hashPassword(pw):null,d.canCreateCompany,d.isActive,id]);await audit(db,null,uid,"USER_UPDATED",x.rows[0],{name,login,isActive:d.isActive});}
   await db.query("UPDATE public.user_company_access SET is_active=FALSE WHERE user_id=$1 AND NOT(company_id=ANY($2::int[]))",[uid,cids]);
   await db.query("INSERT INTO public.user_company_access(user_id,company_id,is_active) SELECT $1,x,TRUE FROM unnest($2::int[]) x ON CONFLICT(user_id,company_id) DO UPDATE SET is_active=TRUE",[uid,cids]);await db.query("COMMIT");
  }catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||(e.code==="23505"?409:500),e.statusCode?e.message:e.code==="23505"?"USER ID ALREADY EXISTS":"USER SAVE FAILED")}finally{db.release()}
  if(!d.isActive) await pool.query("DELETE FROM public.erp_sessions WHERE user_id=$1",[uid]);
  for(const [t,s] of sessions)if(String(s.userId)===uid && !d.isActive)sessions.delete(t);return sendJson(res,200,{success:true,userId:uid});
 }
 if(req.method==="POST"&&urlPath==="/api/admin/roles/save"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}
  const cid=Number(d.companyId),rn=String(d.roleName||"").trim(),desc=String(d.description||"").trim(),rid=d.roleId?String(d.roleId):null;if(!Number.isSafeInteger(cid)||cid<1||!rn||rn.length>120)return deny(res,400,"INVALID ROLE");
  const db=await pool.connect();try{await db.query("BEGIN");let r;if(rid){r=await db.query("UPDATE public.erp_roles SET role_name=$1,description=$2 WHERE role_id=$3 AND company_id=$4 RETURNING role_id::text",[rn,desc||null,rid,cid]);if(!r.rowCount)throw Object.assign(Error("ROLE NOT FOUND"),{statusCode:404})}else r=await db.query("INSERT INTO public.erp_roles(company_id,role_name,description,created_by) VALUES($1,$2,$3,$4) RETURNING role_id::text",[cid,rn,desc||null,user.user_id]);await audit(db,cid,null,rid?"ROLE_UPDATED":"ROLE_CREATED",null,{roleId:r.rows[0].role_id,roleName:rn});await db.query("COMMIT");return sendJson(res,200,{success:true,roleId:r.rows[0].role_id})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }
 if(req.method==="POST"&&urlPath==="/api/admin/roles/permissions"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}const cid=Number(d.companyId),rid=String(d.roleId||""),items=d.permissions;if(!Number.isSafeInteger(cid)||cid<1||!/^[1-9][0-9]*$/.test(rid)||!Array.isArray(items)||items.length>5000)return deny(res,400,"INVALID PERMISSIONS");
  const db=await pool.connect();try{await db.query("BEGIN");const role=await db.query("SELECT 1 FROM public.erp_roles WHERE role_id=$1 AND company_id=$2 AND is_active",[rid,cid]);if(!role.rowCount)throw Object.assign(Error("ROLE NOT FOUND"),{statusCode:404});for(const p of items){if(typeof p.resourceCode!=="string"||typeof p.actionCode!=="string"||typeof p.isAllowed!=="boolean")throw Object.assign(Error("INVALID PERMISSION"),{statusCode:400});const ok=await db.query("SELECT 1 FROM public.erp_resource_actions WHERE resource_code=$1 AND action_code=$2 AND is_active",[p.resourceCode,p.actionCode]);if(!ok.rowCount)throw Object.assign(Error("UNKNOWN RESOURCE/ACTION"),{statusCode:400});await db.query("INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id,role_id,resource_code,action_code) DO UPDATE SET is_allowed=EXCLUDED.is_allowed,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[cid,rid,p.resourceCode,p.actionCode,p.isAllowed,user.user_id])}await audit(db,cid,null,"ROLE_PERMISSIONS_UPDATED",null,{roleId:rid,count:items.length});await db.query("COMMIT");return sendJson(res,200,{success:true,saved:items.length})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }
 if(req.method==="POST"&&urlPath==="/api/admin/users/assign-role"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}const cid=Number(d.companyId),uid=String(d.userId||""),ids=d.roleIds;if(!Number.isSafeInteger(cid)||cid<1||!/^[1-9][0-9]*$/.test(uid)||!Array.isArray(ids))return deny(res,400,"INVALID ASSIGNMENT");
  const db=await pool.connect();try{await db.query("BEGIN");const target=await db.query("SELECT is_super_admin FROM public.user_master WHERE user_id=$1 AND is_active",[uid]);if(!target.rowCount||target.rows[0].is_super_admin)throw Object.assign(Error("USER NOT FOUND/PROTECTED"),{statusCode:404});const roles=await db.query("SELECT role_id FROM public.erp_roles WHERE company_id=$1 AND role_id=ANY($2::bigint[]) AND is_active",[cid,ids]);if(roles.rowCount!==new Set(ids.map(String)).size)throw Object.assign(Error("INVALID ROLE"),{statusCode:400});await db.query("UPDATE public.erp_user_roles SET is_active=FALSE WHERE company_id=$1 AND user_id=$2",[cid,uid]);for(const rid of ids)await db.query("INSERT INTO public.erp_user_roles(company_id,user_id,role_id,is_active,assigned_by) VALUES($1,$2,$3,TRUE,$4) ON CONFLICT(company_id,user_id,role_id) DO UPDATE SET is_active=TRUE,assigned_by=EXCLUDED.assigned_by,assigned_at=NOW()",[cid,uid,rid,user.user_id]);await audit(db,cid,uid,"USER_ROLES_ASSIGNED",null,{roleIds:ids});await db.query("COMMIT");return sendJson(res,200,{success:true})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }

 if(req.method==="POST"&&urlPath==="/api/admin/roles/field-permissions"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}const cid=Number(d.companyId),rid=String(d.roleId||""),items=d.permissions;if(!Number.isSafeInteger(cid)||cid<1||!/^[1-9][0-9]*$/.test(rid)||!Array.isArray(items)||items.length>5000)return deny(res,400,"INVALID FIELD PERMISSIONS");
  const db=await pool.connect();try{await db.query("BEGIN");const role=await db.query("SELECT 1 FROM public.erp_roles WHERE role_id=$1 AND company_id=$2 AND is_active",[rid,cid]);if(!role.rowCount)throw Object.assign(Error("ROLE NOT FOUND"),{statusCode:404});for(const p of items){if(typeof p.resourceCode!=="string"||typeof p.fieldKey!=="string"||typeof p.canView!=="boolean"||typeof p.canEdit!=="boolean"||(p.canEdit&&!p.canView))throw Object.assign(Error("INVALID FIELD PERMISSION"),{statusCode:400});const ok=await db.query("SELECT 1 FROM public.erp_resource_fields WHERE resource_code=$1 AND field_key=$2 AND is_active",[p.resourceCode,p.fieldKey]);if(!ok.rowCount)throw Object.assign(Error("UNKNOWN FIELD"),{statusCode:400});await db.query("INSERT INTO public.erp_role_field_permissions(company_id,role_id,resource_code,field_key,can_view,can_edit,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(company_id,role_id,resource_code,field_key) DO UPDATE SET can_view=EXCLUDED.can_view,can_edit=EXCLUDED.can_edit,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[cid,rid,p.resourceCode,p.fieldKey,p.canView,p.canEdit,user.user_id])}await audit(db,cid,null,"ROLE_FIELD_PERMISSIONS_UPDATED",null,{roleId:rid,count:items.length});await db.query("COMMIT");return sendJson(res,200,{success:true,saved:items.length})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }
 if(req.method==="POST"&&urlPath==="/api/admin/users/permissions"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}const cid=Number(d.companyId),uid=String(d.userId||""),items=d.permissions;if(!Number.isSafeInteger(cid)||cid<1||!/^[1-9][0-9]*$/.test(uid)||!Array.isArray(items)||items.length>5000)return deny(res,400,"INVALID USER PERMISSIONS");
  const db=await pool.connect();try{await db.query("BEGIN");const target=await db.query("SELECT is_super_admin FROM public.user_master WHERE user_id=$1 AND is_active",[uid]);if(!target.rowCount||target.rows[0].is_super_admin)throw Object.assign(Error("USER NOT FOUND/PROTECTED"),{statusCode:404});for(const p of items){if(typeof p.resourceCode!=="string"||typeof p.actionCode!=="string"||typeof p.isAllowed!=="boolean")throw Object.assign(Error("INVALID PERMISSION"),{statusCode:400});const ok=await db.query("SELECT 1 FROM public.erp_resource_actions WHERE resource_code=$1 AND action_code=$2 AND is_active",[p.resourceCode,p.actionCode]);if(!ok.rowCount)throw Object.assign(Error("UNKNOWN RESOURCE/ACTION"),{statusCode:400});await db.query("INSERT INTO public.erp_user_permissions(company_id,user_id,resource_code,action_code,is_allowed,updated_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id,user_id,resource_code,action_code) DO UPDATE SET is_allowed=EXCLUDED.is_allowed,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[cid,uid,p.resourceCode,p.actionCode,p.isAllowed,user.user_id])}await audit(db,cid,uid,"USER_PERMISSIONS_UPDATED",null,{count:items.length});await db.query("COMMIT");return sendJson(res,200,{success:true,saved:items.length})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }
 if(req.method==="POST"&&urlPath==="/api/admin/users/field-permissions"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}const cid=Number(d.companyId),uid=String(d.userId||""),items=d.permissions;if(!Number.isSafeInteger(cid)||cid<1||!/^[1-9][0-9]*$/.test(uid)||!Array.isArray(items)||items.length>5000)return deny(res,400,"INVALID USER FIELD PERMISSIONS");
  const db=await pool.connect();try{await db.query("BEGIN");const target=await db.query("SELECT is_super_admin FROM public.user_master WHERE user_id=$1 AND is_active",[uid]);if(!target.rowCount||target.rows[0].is_super_admin)throw Object.assign(Error("USER NOT FOUND/PROTECTED"),{statusCode:404});for(const p of items){if(typeof p.resourceCode!=="string"||typeof p.fieldKey!=="string"||typeof p.canView!=="boolean"||typeof p.canEdit!=="boolean"||(p.canEdit&&!p.canView))throw Object.assign(Error("INVALID FIELD PERMISSION"),{statusCode:400});const ok=await db.query("SELECT 1 FROM public.erp_resource_fields WHERE resource_code=$1 AND field_key=$2 AND is_active",[p.resourceCode,p.fieldKey]);if(!ok.rowCount)throw Object.assign(Error("UNKNOWN FIELD"),{statusCode:400});const changed=await db.query("UPDATE public.erp_field_permissions SET can_view=$5,can_edit=$6,updated_by=$7,updated_at=NOW() WHERE company_id=$1 AND user_id=$2 AND resource_code=$3 AND field_key=$4",[cid,uid,p.resourceCode,p.fieldKey,p.canView,p.canEdit,user.user_id]);if(!changed.rowCount)await db.query("INSERT INTO public.erp_field_permissions(company_id,user_id,resource_code,field_key,can_view,can_edit,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[cid,uid,p.resourceCode,p.fieldKey,p.canView,p.canEdit,user.user_id])}await audit(db,cid,uid,"USER_FIELD_PERMISSIONS_UPDATED",null,{count:items.length});await db.query("COMMIT");return sendJson(res,200,{success:true,saved:items.length})}catch(e){await db.query("ROLLBACK");return deny(res,e.statusCode||500,e.message)}finally{db.release()}
 }
 return deny(res,404,"ADMIN API NOT FOUND");
};
