"use strict";
const fs=require("fs"),path=require("path");
const {authorize,filterReadableFields,denied}=require("./security-guards");
const RESOURCE="MST_PARTY";
const fields={legalName:"legal_name",tradeName:"trade_name",constitution:"constitution",industrySector:"industry_sector",natureOfBusiness:"nature_of_business",pan:"pan",cinLlpin:"cin_llpin",udyamNumber:"udyam_number",tanNumber:"tan_number",primaryEmail:"primary_email",primaryPhone:"primary_phone",website:"website",partyStatus:"party_status",remarks:"remarks"};
const rolesAllowed=new Set(["CUSTOMER","SUPPLIER","TRANSPORTER","CONSIGNOR","CONSIGNEE","OTHER"]);
const clean=(v,n=500)=>typeof v==="string"?(v.trim().slice(0,n)||null):null;
async function ensureSchema(pool){
 await pool.query(fs.readFileSync(path.join(__dirname,"party-master-migration.sql"),"utf8"));
 const {registerResource}=require("./security-registry");
 await registerResource(pool,{moduleCode:"MST_PARTY",moduleName:"Party Master",moduleOrder:24,resourceCode:RESOURCE,resourceName:"Party Master",resourceType:"FORM",resourceOrder:10,
 actions:[{code:"ENTRY",name:"Create",order:10},{code:"VIEW",name:"View",order:20},{code:"EDIT",name:"Edit",order:30},{code:"DELETE",name:"Deactivate",order:40}],
 fields:Object.entries(fields).map(([key,name],i)=>({key:name,name:name.replace(/_/g," "),group:"IDENTITY",sensitive:["pan","cin_llpin","udyam_number","tan_number"].includes(name),order:i+1})).concat([{key:"roles",name:"Party roles",group:"ROLES",sensitive:false,order:30}])});
}
async function getProfile(db,cid,id,fp){
 const party=(await db.query("SELECT * FROM public.party_master WHERE company_id=$1 AND party_id=$2",[cid,id])).rows[0];if(!party)return null;
 const [r,c,a,t]=await Promise.all([
  db.query("SELECT role_code,is_primary,is_active,effective_from,effective_to FROM public.party_roles WHERE company_id=$1 AND party_id=$2 ORDER BY role_code",[cid,id]),
  db.query("SELECT contact_id,contact_name,designation,department,phone,alternate_phone,email,is_primary,remarks FROM public.party_contacts WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY contact_id",[cid,id]),
  db.query("SELECT address_id,address_type,address_label,address_line1,address_line2,landmark,city,district,state,state_code,pincode,country,is_primary FROM public.party_addresses WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY address_id",[cid,id]),
  db.query("SELECT tax_registration_id,registration_type,registration_number,state_code,effective_from,effective_to,is_primary FROM public.party_tax_registrations WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY tax_registration_id",[cid,id])
 ]);
 return {party:filterReadableFields(party,fp,["party_id"]),roles:fp.roles?.can_view?r.rows:[],contacts:c.rows,addresses:a.rows,taxRegistrations:t.rows};
}
module.exports.ensureSchema=ensureSchema;
module.exports.handleRequest=async function({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 const cid=Number(session.companyId);
 if(session.mode!=="admin"||!Number.isSafeInteger(cid)||cid<1||!await hasCompanyAccess(user,cid))return deny(res,403,"COMPANY ACCESS DENIED");
 const match=urlPath.match(/^\/api\/party-master\/(\d+)(?:\/(deactivate))?$/);
 if(req.method==="GET"&&urlPath==="/api/party-master"){
  const fp=await authorize(pool,user,cid,RESOURCE,"VIEW"),q=(new URL(req.url,"http://localhost").searchParams.get("q")||"").trim().slice(0,120);
  const cols=["legal_name","trade_name","party_code","industry_sector","primary_email","primary_phone","pan","cin_llpin"].filter(k=>fp[k]?.can_view);
  const where=cols.map(k=>"strpos(lower(coalesce("+k+",'')),lower($2))>0").join(" OR ")||"FALSE";
  const rows=await pool.query("SELECT party_id,party_code,legal_name,trade_name,industry_sector,party_status,primary_phone,primary_email,created_at FROM public.party_master WHERE company_id=$1 AND ($2='' OR "+where+") ORDER BY legal_name,party_id LIMIT 100",[cid,q]);
  const ids=rows.rows.map(x=>x.party_id),rr=ids.length?await pool.query("SELECT party_id,role_code FROM public.party_roles WHERE company_id=$1 AND party_id=ANY($2::bigint[]) AND is_active=TRUE ORDER BY role_code",[cid,ids]):{rows:[]};
  const rm=new Map();for(const x of rr.rows){const k=String(x.party_id);if(!rm.has(k))rm.set(k,[]);rm.get(k).push(x.role_code);}
  return sendJson(res,200,{success:true,parties:rows.rows.map(x=>({...filterReadableFields(x,fp,["party_id"]),roles:fp.roles?.can_view?rm.get(String(x.party_id))||[]:[]})),limit:100});
 }
 if(req.method==="GET"&&match&&!match[2]){
  const fp=await authorize(pool,user,cid,RESOURCE,"VIEW"),id=Number(match[1]);if(!Number.isSafeInteger(id)||id<1)return deny(res,400,"INVALID PARTY ID");
  const p=await getProfile(pool,cid,id,fp);return p?sendJson(res,200,{success:true,...p}):deny(res,404,"PARTY NOT FOUND");
 }
 if(req.method==="POST"&&urlPath==="/api/party-master/save"){
  let d;try{d=await readBody(req)}catch{return deny(res,400,"INVALID REQUEST")}
  if(!d||typeof d!=="object"||Array.isArray(d)||!d.identity||typeof d.identity!=="object"||Array.isArray(d.identity))return deny(res,400,"INVALID REQUEST");
  const id=d.partyId==null?null:Number(d.partyId);if(id!==null&&(!Number.isSafeInteger(id)||id<1))return deny(res,400,"INVALID PARTY ID");
  await authorize(pool,user,cid,RESOURCE,"VIEW");const fp=await authorize(pool,user,cid,RESOURCE,id===null?"CREATE":"EDIT");
  const patch={};for(const [k,v] of Object.entries(d.identity)){if(!Object.hasOwn(fields,k))return deny(res,400,"UNKNOWN FIELD: "+k);const col=fields[k];if(fp[col]?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: "+col);if(v!==null&&typeof v!=="string")return deny(res,400,"INVALID FIELD: "+col);patch[col]=clean(v,col==="nature_of_business"||col==="remarks"?4000:500);}
  if(patch.pan){patch.pan=patch.pan.toUpperCase();if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(patch.pan))return deny(res,400,"INVALID PAN FORMAT")}
  if(patch.party_status&&!["Active","On Hold","Blocked","Inactive"].includes(patch.party_status))return deny(res,400,"INVALID PARTY STATUS");
  if(d.roles!==undefined&&(!Array.isArray(d.roles)||d.roles.length>6||d.roles.some(x=>!rolesAllowed.has(x))))return deny(res,400,"INVALID PARTY ROLES");
  if(d.roles!==undefined&&fp.roles?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: roles");
  const db=await pool.connect();
  try{
   await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[62105,cid]);
   const old=id===null?null:(await db.query("SELECT * FROM public.party_master WHERE company_id=$1 AND party_id=$2 FOR UPDATE",[cid,id])).rows[0];
   if(id!==null&&!old)throw Object.assign(Error("PARTY NOT FOUND"),{statusCode:404});
   const next={...old,...patch};if(!clean(next.legal_name,240))throw Object.assign(Error("LEGAL NAME REQUIRED"),{statusCode:400});
   const dup=await db.query("SELECT party_id FROM public.party_master WHERE company_id=$1 AND ($2::bigint IS NULL OR party_id<>$2) AND (lower(trim(legal_name))=lower(trim($3)) OR ($4::text IS NOT NULL AND upper(trim(pan))=$4)) LIMIT 1",[cid,id,next.legal_name,next.pan||null]);
   if(dup.rowCount)throw Object.assign(Error("POSSIBLE DUPLICATE PARTY NAME OR PAN"),{statusCode:409});
   const keys=Object.values(fields),vals=keys.map(k=>next[k]??null);let saved;
   if(id===null){
    const seq=(await db.query("SELECT COALESCE(MAX(NULLIF((regexp_match(party_code,'([0-9]+)$'))[1], '')::bigint),0)+1 AS n FROM public.party_master WHERE company_id=$1 AND party_code LIKE 'PTY-%'",[cid])).rows[0].n;
    const code="PTY-"+String(Number(seq)).padStart(6,"0");
    saved=(await db.query("INSERT INTO public.party_master(company_id,party_code,"+keys.join(",")+",created_by_user_id,updated_by_user_id) VALUES($1,$2,"+keys.map((_,i)=>"$"+(i+3)).join(",")+",$"+(keys.length+3)+",$"+(keys.length+3)+") RETURNING *",[cid,code,...vals,user.user_id])).rows[0];
   }else saved=(await db.query("UPDATE public.party_master SET "+keys.map((k,i)=>k+"=$"+(i+3)).join(",")+",updated_by_user_id=$"+(keys.length+3)+",updated_at=NOW() WHERE company_id=$1 AND party_id=$2 RETURNING *",[cid,id,...vals,user.user_id])).rows[0];
   if(d.roles!==undefined){await db.query("UPDATE public.party_roles SET is_active=FALSE WHERE company_id=$1 AND party_id=$2",[cid,saved.party_id]);for(let i=0;i<d.roles.length;i++)await db.query("INSERT INTO public.party_roles(company_id,party_id,role_code,is_primary,is_active) VALUES($1,$2,$3,$4,TRUE) ON CONFLICT(company_id,party_id,role_code) DO UPDATE SET is_active=TRUE,is_primary=EXCLUDED.is_primary",[cid,saved.party_id,d.roles[i],i===0]);}
   const p=await getProfile(db,cid,saved.party_id,fp);await db.query("COMMIT");return sendJson(res,id===null?201:200,{success:true,...p});
  }catch(e){try{await db.query("ROLLBACK")}catch{};if(e.code==="23505")return deny(res,409,"DUPLICATE PARTY / PAN");if(e.statusCode)return deny(res,e.statusCode,e.message);console.error("PARTY MASTER SAVE FAILED",e.code||e.message);return deny(res,500,"PARTY MASTER SAVE FAILED")}finally{db.release()}
 }
 if(req.method==="POST"&&match&&match[2]){
  const fp=await authorize(pool,user,cid,RESOURCE,"DELETE");if(fp.party_status?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: party_status");
  const id=Number(match[1]);const r=await pool.query("UPDATE public.party_master SET party_status='Inactive',updated_at=NOW(),updated_by_user_id=$3 WHERE company_id=$1 AND party_id=$2 RETURNING party_id",[cid,id,user.user_id]);
  return r.rowCount?sendJson(res,200,{success:true}):deny(res,404,"PARTY NOT FOUND");
 }
 return deny(res,404,"PARTY API NOT FOUND");
};
