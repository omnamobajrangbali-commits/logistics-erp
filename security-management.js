"use strict";
const {getFieldPermissions,getUserPermissions}=require('./security-engine');
const id=v=>/^[1-9]\d{0,18}$/.test(String(v??''))&&BigInt(v)<=9223372036854775807n;
const fail=(message,statusCode=400)=>{throw Object.assign(new Error(message),{statusCode});};
const text=(v,max=200)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max;
module.exports=async function management({req,res,urlPath,user,session,pool,readBody,sendJson,deny}){
 if(session.mode!=='admin'||!user.is_super_admin)return deny(res,403,'ADMIN ACCESS DENIED');
 const q=new URL(req.url,'http://localhost').searchParams;
 let d;
 try { d=req.method==='POST'?await readBody(req):Object.fromEntries(q); } catch{return deny(res,400,'INVALID REQUEST');}
 if(!d||typeof d!=='object'||Array.isArray(d))return deny(res,400,'INVALID REQUEST');
 const cid=Number(d.companyId);
 if(!Number.isInteger(cid)||cid<1||cid>2147483647)return deny(res,400,'INVALID COMPANY');
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const actor=(await client.query('SELECT is_super_admin,is_active FROM public.user_master WHERE user_id=$1 FOR UPDATE',[user.user_id])).rows[0];
  if(!actor?.is_super_admin||!actor.is_active)fail('ADMIN ACCESS DENIED',403);
  if(!(await client.query('SELECT 1 FROM public.company_master WHERE company_id=$1',[cid])).rowCount)fail('COMPANY NOT FOUND',404);
  const roles=async()=> (await client.query('SELECT role_id::text,role_name,description,is_active FROM public.erp_roles WHERE company_id=$1 ORDER BY role_name',[cid])).rows;
  const target=async(uid)=>{
   if(!id(uid))fail('INVALID USER');
   if(!(await client.query(`SELECT 1 FROM public.user_master u JOIN public.user_company_access a ON a.user_id=u.user_id WHERE u.user_id=$1 AND a.company_id=$2 AND a.is_active AND u.is_active AND NOT u.is_super_admin`,[uid,cid])).rowCount)fail('ASSIGN ACTIVE COMPANY ACCESS FIRST',403);
  };
  const role=async(rid,active=false)=>{
   if(!id(rid))fail('INVALID ROLE');
   const r=(await client.query('SELECT * FROM public.erp_roles WHERE company_id=$1 AND role_id=$2 FOR UPDATE',[cid,rid])).rows[0];
   if(!r||(active&&!r.is_active))fail('ROLE NOT FOUND OR INACTIVE',404);return r;
  };
  const audit=async(event,uid,r,a,before,after,remarks)=>client.query(`INSERT INTO public.erp_security_audit(company_id,target_user_id,resource_code,action_code,event_type,old_value,new_value,changed_by,remarks) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9)`,[cid,uid,r,a,event,JSON.stringify(before??null),JSON.stringify(after??null),user.user_id,remarks]);
  let out={};
  if(req.method==='GET'){
   out.roles=await roles();
   out.fields=(await client.query(`SELECT f.*,r.resource_name,r.module_code FROM public.erp_resource_fields f JOIN public.erp_resources r USING(resource_code) JOIN public.erp_modules m USING(module_code) WHERE f.is_active AND r.is_active AND m.is_active ORDER BY r.display_order,f.field_group,f.display_order,f.field_key`)).rows;
   if(d.userId){
    await target(d.userId);
    out.assignedRoles=(await client.query('SELECT role_id::text FROM public.erp_user_roles WHERE company_id=$1 AND user_id=$2 AND is_active',[cid,d.userId])).rows.map(x=>x.role_id);
    out.fieldPermissions=(await client.query('SELECT resource_code,field_key,can_view,can_edit FROM public.erp_field_permissions WHERE company_id=$1 AND user_id=$2',[cid,d.userId])).rows;
    out.effectiveFields={};
    for(const r of new Set(out.fields.map(f=>f.resource_code)))out.effectiveFields[r]=await getFieldPermissions(client,d.userId,cid,r);
   }
   if(d.roleId){
    await role(d.roleId);
    out.rolePermissions=(await client.query('SELECT resource_code,action_code,is_allowed FROM public.erp_role_permissions WHERE company_id=$1 AND role_id=$2',[cid,d.roleId])).rows;
    out.roleFields=(await client.query('SELECT resource_code,field_key,can_view,can_edit FROM public.erp_role_field_permissions WHERE company_id=$1 AND role_id=$2',[cid,d.roleId])).rows;
   }
   if(d.audit==='1')out.audit=(await client.query(`SELECT a.changed_at,a.event_type,a.resource_code,a.action_code,a.old_value,a.new_value,a.remarks,u.full_name AS changed_by_name,t.full_name AS target_name FROM public.erp_security_audit a LEFT JOIN public.user_master u ON u.user_id=a.changed_by LEFT JOIN public.user_master t ON t.user_id=a.target_user_id WHERE a.company_id=$1 ORDER BY a.audit_id DESC LIMIT 100`,[cid])).rows;
  }else if(req.method==='POST'){
   switch(d.operation){
    case 'saveRole':{
     if(!text(d.roleName,150)||typeof d.isActive!=='boolean'||(d.description!=null&&typeof d.description!=='string')||String(d.description||'').length>1000)fail('INVALID ROLE DETAILS');
     const rid=d.roleId||null;
     const before=rid?await role(rid):null;
     if((await client.query('SELECT 1 FROM public.erp_roles WHERE company_id=$1 AND lower(trim(role_name))=lower(trim($2)) AND ($3::bigint IS NULL OR role_id<>$3)',[cid,d.roleName,rid])).rowCount)fail('ROLE NAME ALREADY EXISTS',409);
     const after=rid?(await client.query('UPDATE public.erp_roles SET role_name=$3,description=$4,is_active=$5 WHERE company_id=$1 AND role_id=$2 RETURNING *',[cid,rid,d.roleName.trim(),d.description||null,d.isActive])).rows[0]:(await client.query('INSERT INTO public.erp_roles(company_id,role_name,description,is_active,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',[cid,d.roleName.trim(),d.description||null,d.isActive,user.user_id])).rows[0];
     await audit('ROLE_SAVED',null,null,null,before,after,'Role '+after.role_id);out.roleId=String(after.role_id);break;
    }
    case 'assignRoles':{
     await target(d.userId);
     if(!Array.isArray(d.roleIds)||d.roleIds.length>500||d.roleIds.some(x=>!id(x)))fail('INVALID ROLE LIST');
     const ids=[...new Set(d.roleIds.map(String))];for(const rid of ids)await role(rid,true);
     const before=(await client.query('SELECT role_id::text FROM public.erp_user_roles WHERE company_id=$1 AND user_id=$2 AND is_active',[cid,d.userId])).rows.map(x=>x.role_id);
     await client.query('UPDATE public.erp_user_roles SET is_active=false WHERE company_id=$1 AND user_id=$2',[cid,d.userId]);
     for(const rid of ids)await client.query(`INSERT INTO public.erp_user_roles(company_id,user_id,role_id,is_active,assigned_by) VALUES($1,$2,$3,true,$4) ON CONFLICT(company_id,user_id,role_id) DO UPDATE SET is_active=true,assigned_by=EXCLUDED.assigned_by,assigned_at=now()`,[cid,d.userId,rid,user.user_id]);
     await audit('ROLES_ASSIGNED',d.userId,null,null,before,ids,null);break;
    }
    case 'saveRoleActions':case 'saveRoleFields':case 'saveUserFields':{
     const isUser=d.operation==='saveUserFields', isField=d.operation!=='saveRoleActions';
     const subject=isUser?d.userId:d.roleId;
     if(isUser)await target(subject);else await role(subject);
     if(!Array.isArray(d.permissions)||d.permissions.length>1000)fail('INVALID PERMISSIONS');
     const table=isUser?'erp_field_permissions':isField?'erp_role_field_permissions':'erp_role_permissions';
     const subjectColumn=isUser?'user_id':'role_id', itemColumn=isField?'field_key':'action_code';
     for(const p of d.permissions){
      if(!p||!text(p.resource_code)||!text(p[itemColumn]))fail('INVALID PERMISSION');
      const v=isField?p.mode:p.is_allowed;
      if(isField?!['inherit','hide','view','edit'].includes(v):!(v===null||typeof v==='boolean'))fail('INVALID PERMISSION VALUE');
      const valid=isField?`SELECT 1 FROM public.erp_resource_fields f JOIN public.erp_resources r USING(resource_code) JOIN public.erp_modules m USING(module_code) WHERE f.resource_code=$1 AND f.field_key=$2 AND f.is_active AND r.is_active AND m.is_active`:`SELECT 1 FROM public.erp_resource_actions f JOIN public.erp_resources r USING(resource_code) JOIN public.erp_modules m USING(module_code) JOIN public.erp_actions a USING(action_code) WHERE f.resource_code=$1 AND f.action_code=$2 AND f.is_active AND r.is_active AND m.is_active AND a.is_active`;
      if(!(await client.query(valid,[p.resource_code,p[itemColumn]])).rowCount)fail('RESOURCE OR PERMISSION NOT REGISTERED');
      const args=[cid,subject,p.resource_code,p[itemColumn]];
      const predicate=`company_id=$1 AND ${subjectColumn}=$2 AND resource_code=$3 AND ${itemColumn}=$4`;
      const cols=isField?'can_view,can_edit':'is_allowed';
      const before=(await client.query(`SELECT ${cols} FROM public.${table} WHERE ${predicate}`,args)).rows[0]||null;
      let after=null;
      if(v===null||v==='inherit')await client.query(`DELETE FROM public.${table} WHERE ${predicate}`,args);
      else if(isField){
       after={can_view:v!=='hide',can_edit:v==='edit'};
       await client.query(`INSERT INTO public.${table}(company_id,${subjectColumn},resource_code,field_key,can_view,can_edit,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(company_id,${subjectColumn},resource_code,field_key) DO UPDATE SET can_view=EXCLUDED.can_view,can_edit=EXCLUDED.can_edit,updated_by=EXCLUDED.updated_by,updated_at=now()`,[...args,after.can_view,after.can_edit,user.user_id]);
      }else{
       after={is_allowed:v};await client.query(`INSERT INTO public.${table}(company_id,role_id,resource_code,action_code,is_allowed,updated_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id,role_id,resource_code,action_code) DO UPDATE SET is_allowed=EXCLUDED.is_allowed,updated_by=EXCLUDED.updated_by,updated_at=now()`,[...args,v,user.user_id]);
      }
      if(JSON.stringify(before)!==JSON.stringify(after))await audit(isField?'FIELD_PERMISSION_CHANGED':'ROLE_PERMISSION_CHANGED',isUser?subject:null,p.resource_code,isField?null:p.action_code,before,after,`${isUser?'User':'Role'} ${subject}${isField?' / '+p.field_key:''}`);
     }break;
    }
    default:fail('UNKNOWN OPERATION');
   }
  }else fail('METHOD NOT ALLOWED',405);
  await client.query('COMMIT');return sendJson(res,200,{success:true,...out});
 }catch(e){try{await client.query('ROLLBACK');}catch{};if(!e.statusCode)console.error('SECURITY MANAGEMENT',e.code||e.message);return deny(res,e.statusCode||500,e.statusCode?e.message:'SECURITY MANAGEMENT FAILED');}finally{client.release();}
};
