"use strict";
const fs=require("fs"),path=require("path");
const {authorize,filterReadableFields}=require("./security-guards");
const RESOURCE="MST_PARTY";
const identity={legalName:"legal_name",tradeName:"trade_name",constitution:"constitution",industrySector:"industry_sector",natureOfBusiness:"nature_of_business",pan:"pan",cinLlpin:"cin_llpin",udyamNumber:"udyam_number",tanNumber:"tan_number",primaryEmail:"primary_email",primaryPhone:"primary_phone",website:"website",partyStatus:"party_status",remarks:"remarks"};
const roleSet=new Set(["CUSTOMER","SUPPLIER","TRANSPORTER","CONSIGNOR","CONSIGNEE","OTHER"]);
const statusSet=new Set(["Active","On Hold","Blocked","Inactive"]);
const specs={
 contacts:{table:"party_contacts",id:"contact_id",columns:{contactName:"contact_name",designation:"designation",department:"department",phone:"phone",alternatePhone:"alternate_phone",email:"email",isPrimary:"is_primary",remarks:"remarks"},required:"contact_name"},
 addresses:{table:"party_addresses",id:"address_id",columns:{addressType:"address_type",addressLabel:"address_label",addressLine1:"address_line1",addressLine2:"address_line2",landmark:"landmark",city:"city",district:"district",state:"state",stateCode:"state_code",pincode:"pincode",country:"country",isPrimary:"is_primary"},required:"address_line1"},
 taxRegistrations:{table:"party_tax_registrations",id:"tax_registration_id",columns:{registrationType:"registration_type",registrationNumber:"registration_number",stateCode:"state_code",effectiveFrom:"effective_from",effectiveTo:"effective_to",isPrimary:"is_primary"},required:"registration_number"}
};
const profileFields={
 accountingProfile:{table:"party_accounting_profiles",id:"accounting_profile_id",columns:{ledgerName:"ledger_name",accountingGroup:"accounting_group",paymentTerms:"payment_terms",creditLimit:"credit_limit",creditDays:"credit_days",billingCurrency:"billing_currency",tdsApplicable:"tds_applicable",tcsApplicable:"tcs_applicable"}},
 supplierProfile:{table:"party_supplier_profiles",id:"supplier_profile_id",columns:{supplyCategories:"supply_categories",goodsOrServicesDescription:"goods_or_services_description",paymentTerms:"payment_terms",bankName:"bank_name",bankAccountName:"bank_account_name",bankIfsc:"bank_ifsc",verificationStatus:"verification_status",verificationRemarks:"verification_remarks"}},
};
const documentColumns={documentType:"document_type",documentNumber:"document_number",fileName:"file_name",mimeType:"mime_type",fileSize:"file_size",availabilityStatus:"availability_status",reason:"reason",verificationStatus:"verification_status",remarks:"remarks"};
const clean=(v,n=500)=>typeof v==="string"?(v.trim().slice(0,n)||null):null;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function fieldMap(input,map,fp,prefix=""){
 const out={};
 for(const [key,value] of Object.entries(input)){
  if(!own(map,key))throw Object.assign(Error("UNKNOWN FIELD: "+prefix+key),{statusCode:400});
  const col=map[key],perm=fp[prefix+col];
  if(perm?.can_edit!==true)throw Object.assign(Error("FIELD ACCESS DENIED: "+prefix+col),{statusCode:403});
  out[col]=value;
 }
 return out;
}
function registerFields(){
 const out=[];
 const add=(key,name,sensitive=false,group="IDENTITY")=>out.push({key,name,sensitive,group,order:out.length+1});
 add("party_code","Party code",false,"SYSTEM");
 for(const [k,v] of Object.entries(identity))add(v,v.replace(/_/g," "),["pan","cin_llpin","udyam_number","tan_number"].includes(v));
 add("roles","Party roles",false,"ROLES");
 for(const [group,spec] of Object.entries(specs))for(const col of Object.values(spec.columns))add(group+"."+col,col.replace(/_/g," "),["registration_number"].includes(col),group.toUpperCase());
 for(const [group,spec] of Object.entries(profileFields))for(const col of Object.values(spec.columns))add(group+"."+col,col.replace(/_/g," "),["bank_name","bank_account_name","bank_ifsc","verification_remarks"].includes(col),group.toUpperCase());
 for(const col of Object.values(documentColumns))add("documents."+col,col.replace(/_/g," "),["document_number","file_name","mime_type"].includes(col),"DOCUMENTS");
 return out;
}
async function ensureSchema(pool){
 await pool.query(fs.readFileSync(path.join(__dirname,"party-master-migration.sql"),"utf8"));
 const {registerResource}=require("./security-registry");
 await registerResource(pool,{moduleCode:"MST_PARTY",moduleName:"Party Master",moduleOrder:24,resourceCode:RESOURCE,resourceName:"Party Master",resourceType:"FORM",resourceOrder:10,actions:[{code:"CREATE",name:"Create",order:10},{code:"VIEW",name:"View",order:20},{code:"EDIT",name:"Edit",order:30},{code:"DELETE",name:"Deactivate",order:40}],fields:registerFields()});
}
function maskRows(rows,fp,group,idField){
 const allowed=Object.fromEntries(Object.entries(fp).filter(([k,p])=>k.startsWith(group+".")&&p.can_view).map(([k,p])=>[k.slice(group.length+1),p]));
 return Object.keys(allowed).length?rows.map(row=>filterReadableFields(row,allowed,[idField])):[];
}
async function getProfile(db,cid,id,fp){
 const party=(await db.query("SELECT * FROM public.party_master WHERE company_id=$1 AND party_id=$2",[cid,id])).rows[0];if(!party)return null;
 const roles=await db.query("SELECT role_code,is_primary,is_active,effective_from,effective_to FROM public.party_roles WHERE company_id=$1 AND party_id=$2 ORDER BY role_code",[cid,id]);
 const [contacts,addresses,tax,accounting,supplier,documents]=await Promise.all([
  db.query("SELECT * FROM public.party_contacts WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY contact_id",[cid,id]),
  db.query("SELECT * FROM public.party_addresses WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY address_id",[cid,id]),
  db.query("SELECT * FROM public.party_tax_registrations WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE ORDER BY tax_registration_id",[cid,id]),
  db.query("SELECT * FROM public.party_accounting_profiles WHERE company_id=$1 AND party_id=$2 AND is_active=TRUE",[cid,id]),
  db.query("SELECT supplier_profile_id,supply_categories,goods_or_services_description,payment_terms,bank_name,bank_account_name,bank_ifsc,verification_status,verified_by_user_id,verified_at,verification_remarks FROM public.party_supplier_profiles WHERE company_id=$1 AND party_id=$2",[cid,id]),
  db.query("SELECT document_id,document_type,document_number,file_name,mime_type,file_size,availability_status,reason,verification_status,verified_by_user_id,verified_at,remarks,uploaded_at FROM public.party_documents WHERE company_id=$1 AND party_id=$2 ORDER BY document_id",[cid,id])
 ]);
 return {party:filterReadableFields(party,fp,["party_id"]),roles:fp.roles?.can_view?roles.rows:[],contacts:maskRows(contacts.rows,fp,"contacts","contact_id"),addresses:maskRows(addresses.rows,fp,"addresses","address_id"),taxRegistrations:maskRows(tax.rows,fp,"taxRegistrations","tax_registration_id"),accountingProfile:maskRows(accounting.rows,fp,"accountingProfile","accounting_profile_id")[0]||null,supplierProfile:maskRows(supplier.rows,fp,"supplierProfile","supplier_profile_id")[0]||null,documents:maskRows(documents.rows,fp,"documents","document_id")};
}
async function companyAllowed(pool,user,cid,session,hasCompanyAccess){
 return session.mode==="admin"&&Number.isSafeInteger(cid)&&cid>0&&await hasCompanyAccess(user,cid);
}
module.exports.ensureSchema=ensureSchema;
module.exports.handleRequest=async function({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 const cid=Number(session.companyId);
 if(!await companyAllowed(pool,user,cid,session,hasCompanyAccess))return deny(res,403,"COMPANY ACCESS DENIED");
 const match=urlPath.match(/^\/api\/party-master\/(\d+)(?:\/(deactivate))?$/);
 if(req.method==="GET"&&urlPath==="/api/party-master"){
  const fp=await authorize(pool,user,cid,RESOURCE,"VIEW"),q=(new URL(req.url,"http://localhost").searchParams.get("q")||"").trim().slice(0,120);
  const searchable=["legal_name","trade_name","party_code","industry_sector","primary_email","primary_phone","pan","cin_llpin"].filter(k=>fp[k]?.can_view);
  const where=searchable.map(k=>"strpos(lower(coalesce("+k+",'')),lower($2))>0").join(" OR ")||"FALSE";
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
  let patch;try{patch=fieldMap(d.identity,identity,fp)}catch(e){return deny(res,e.statusCode||400,e.message)}
  for(const [k,v] of Object.entries(patch)){if(v!==null&&typeof v!=="string")return deny(res,400,"INVALID FIELD: "+k);patch[k]=clean(v,k==="nature_of_business"||k==="remarks"?4000:500)}
  if(patch.pan){patch.pan=patch.pan.toUpperCase();if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(patch.pan))return deny(res,400,"INVALID PAN FORMAT")}
  for(const k of ["cin_llpin","udyam_number","tan_number"])if(patch[k])patch[k]=patch[k].toUpperCase();
  if(patch.party_status&&!statusSet.has(patch.party_status))return deny(res,400,"INVALID PARTY STATUS");
  if(d.roles!==undefined&&(!Array.isArray(d.roles)||d.roles.length>6||d.roles.some(x=>!roleSet.has(x))))return deny(res,400,"INVALID PARTY ROLES");
  if(d.roles!==undefined&&fp.roles?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: roles");
  for(const key of Object.keys(specs))if(d[key]!==undefined&&(!Array.isArray(d[key])||d[key].length>100))return deny(res,400,"INVALID "+key.toUpperCase());
  for(const key of Object.keys(profileFields))if(d[key]!==undefined&&(!d[key]||typeof d[key]!=="object"||Array.isArray(d[key])))return deny(res,400,"INVALID "+key.toUpperCase());
  if(d.documents!==undefined&&(!Array.isArray(d.documents)||d.documents.length>100||d.documents.some(x=>!x||typeof x!=="object"||Array.isArray(x))))return deny(res,400,"INVALID DOCUMENTS");
  for(const group of Object.keys(specs))if(d[group]?.some(x=>!x||typeof x!=="object"||Array.isArray(x)))return deny(res,400,"INVALID "+group.toUpperCase());
  const db=await pool.connect();
  try{
   await db.query("BEGIN");
   await db.query("SET LOCAL statement_timeout = '20000'");await db.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[62105,cid]);
   const old=id===null?null:(await db.query("SELECT * FROM public.party_master WHERE company_id=$1 AND party_id=$2 FOR UPDATE",[cid,id])).rows[0];
   if(id!==null&&!old)throw Object.assign(Error("PARTY NOT FOUND"),{statusCode:404});
   const next={...old,...patch};if(!clean(next.legal_name,240))throw Object.assign(Error("LEGAL NAME REQUIRED"),{statusCode:400});
   const dup=await db.query("SELECT party_id FROM public.party_master WHERE company_id=$1 AND ($2::bigint IS NULL OR party_id<>$2) AND (lower(trim(legal_name))=lower(trim($3)) OR ($4::text IS NOT NULL AND upper(trim(pan))=$4) OR ($5::text IS NOT NULL AND upper(trim(cin_llpin))=$5) OR ($6::text IS NOT NULL AND upper(trim(udyam_number))=$6)) LIMIT 1",[cid,id,next.legal_name,next.pan||null,next.cin_llpin||null,next.udyam_number||null]);
   if(dup.rowCount)throw Object.assign(Error("POSSIBLE DUPLICATE PARTY NAME OR PAN"),{statusCode:409});
   const keys=Object.values(identity),vals=keys.map(k=>next[k]??null);let saved;
   if(id===null){
    const seq=(await db.query("SELECT COALESCE(MAX(NULLIF((regexp_match(party_code,'([0-9]+)$'))[1], '')::bigint),0)+1 AS n FROM public.party_master WHERE company_id=$1 AND party_code LIKE 'PTY-%'",[cid])).rows[0].n;
    const code="PTY-"+String(Number(seq)).padStart(6,"0");
    saved=(await db.query("INSERT INTO public.party_master(company_id,party_code,"+keys.join(",")+",created_by_user_id,updated_by_user_id) VALUES($1,$2,"+keys.map((_,i)=>"$"+(i+3)).join(",")+",$"+(keys.length+3)+",$"+(keys.length+3)+") RETURNING *",[cid,code,...vals,user.user_id])).rows[0];
   }else saved=(await db.query("UPDATE public.party_master SET "+keys.map((k,i)=>k+"=$"+(i+3)).join(",")+",updated_by_user_id=$"+(keys.length+3)+",updated_at=NOW() WHERE company_id=$1 AND party_id=$2 RETURNING *",[cid,id,...vals,user.user_id])).rows[0];
   if(d.roles!==undefined){await db.query("UPDATE public.party_roles SET is_active=FALSE WHERE company_id=$1 AND party_id=$2",[cid,saved.party_id]);for(let i=0;i<d.roles.length;i++)await db.query("INSERT INTO public.party_roles(company_id,party_id,role_code,is_primary,is_active) VALUES($1,$2,$3,$4,TRUE) ON CONFLICT(company_id,party_id,role_code) DO UPDATE SET is_active=TRUE,is_primary=EXCLUDED.is_primary",[cid,saved.party_id,d.roles[i],i===0]);}
   for(const group of Object.keys(specs))if(d[group]!==undefined){
    const spec=specs[group];const mapped=d[group].map(item=>fieldMap(item,spec.columns,fp,group+"."));
    await db.query("UPDATE public."+spec.table+" SET is_active=FALSE WHERE company_id=$1 AND party_id=$2",[cid,saved.party_id]);
    for(const m of mapped){
     if(!clean(m[spec.required],group==="contacts"?180:240))throw Object.assign(Error(group.toUpperCase()+" REQUIRED FIELD MISSING"),{statusCode:400});
     const cols=Object.keys(m),vals=cols.map(k=>k==="is_primary"?(typeof m[k]==="boolean"?m[k]:(()=>{throw Object.assign(Error("INVALID BOOLEAN"),{statusCode:400})})()):clean(m[k],k==="remarks"?2000:500));
     if(group==="addresses"&&m.address_type&&!["REGISTERED","BILLING","PICKUP","DELIVERY","WAREHOUSE","OFFICE","OTHER"].includes(m.address_type))throw Object.assign(Error("INVALID ADDRESS TYPE"),{statusCode:400});
     if(group==="taxRegistrations"&&!["GSTIN","TAN","IEC","OTHER"].includes(m.registration_type))throw Object.assign(Error("INVALID TAX TYPE"),{statusCode:400});
     if(group==="taxRegistrations"){
      if(m.registration_type==="GSTIN"){m.registration_number=String(m.registration_number).toUpperCase();if(!/^[0-9]{2}[A-Z0-9]{13}$/.test(m.registration_number))throw Object.assign(Error("INVALID GSTIN FORMAT"),{statusCode:400});if(next.pan&&m.registration_number.slice(2,12)!==next.pan)throw Object.assign(Error("GSTIN PAN DOES NOT MATCH PARTY PAN"),{statusCode:400});}
      if(m.registration_type==="TAN"){m.registration_number=String(m.registration_number).toUpperCase();if(!/^[A-Z]{4}[0-9]{5}[A-Z]$/.test(m.registration_number))throw Object.assign(Error("INVALID TAN FORMAT"),{statusCode:400});}
      if(m.registration_type==="IEC"&&!/^[0-9]{10}$/.test(String(m.registration_number)))throw Object.assign(Error("INVALID IEC FORMAT"),{statusCode:400});
      vals[cols.indexOf("registration_number")]=m.registration_number;
     }
     await db.query("INSERT INTO public."+spec.table+"(company_id,party_id,"+cols.join(",")+") VALUES($1,$2,"+cols.map((_,i)=>"$"+(i+3)).join(",")+")",[cid,saved.party_id,...vals]);
    }
   }
   for(const group of Object.keys(profileFields))if(d[group]!==undefined){
    const spec=profileFields[group],mapped=fieldMap(d[group],spec.columns,fp,group+".");
    const cols=Object.keys(mapped),vals=cols.map(k=>{
     const v=mapped[k];if(v===null||v===undefined)return null;
     if(["credit_limit","credit_days"].includes(k)){const n=Number(v);if(!Number.isFinite(n)||n<0)throw Object.assign(Error("INVALID "+k.toUpperCase()),{statusCode:400});return n;}
     if(["tds_applicable","tcs_applicable"].includes(k)){if(typeof v!=="boolean")throw Object.assign(Error("INVALID BOOLEAN"),{statusCode:400});return v;}
     if(k==="supply_categories"){if(!Array.isArray(v)||v.length>50||v.some(x=>typeof x!=="string"))throw Object.assign(Error("INVALID SUPPLY CATEGORIES"),{statusCode:400});return JSON.stringify(v.map(x=>x.trim().slice(0,100)).filter(Boolean));}
     if(k==="verification_status"&&!["Pending","In Review","Verified","Rejected","On Hold"].includes(v))throw Object.assign(Error("INVALID VERIFICATION STATUS"),{statusCode:400});
     if(k==="bank_ifsc"){const ifsc=String(v).toUpperCase();if(!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))throw Object.assign(Error("INVALID IFSC"),{statusCode:400});return ifsc;}
     return clean(String(v),k==="goods_or_services_description"||k==="verification_remarks"?4000:500);
    });
    if(group==="supplierProfile"&&mapped.verification_status){
     if(mapped.verification_status!=="Pending"&&!user.is_super_admin)throw Object.assign(Error("ONLY SUPERADMIN MAY CHANGE SUPPLIER VERIFICATION STATUS"),{statusCode:403});
     cols.push("verified_by_user_id","verified_at");
     vals.push(mapped.verification_status==="Verified"?user.user_id:null,mapped.verification_status==="Verified"?new Date():null);
    }
    if(cols.length){await db.query("INSERT INTO public."+spec.table+"(company_id,party_id,"+cols.join(",")+") VALUES($1,$2,"+cols.map((_,i)=>"$"+(i+3)).join(",")+") ON CONFLICT(company_id,party_id) DO UPDATE SET "+cols.map(k=>k+"=EXCLUDED."+k).join(",")+",updated_at=NOW()",[cid,saved.party_id,...vals]);}
   }
   if(d.documents!==undefined){
    for(const doc of d.documents){
     const m=fieldMap(doc,documentColumns,fp,"documents.");
     if(!clean(m.document_type,80))throw Object.assign(Error("DOCUMENT TYPE REQUIRED"),{statusCode:400});
     if(m.availability_status&&!["Available","Not Available","Will Submit Later","Pending"].includes(m.availability_status))throw Object.assign(Error("INVALID DOCUMENT AVAILABILITY"),{statusCode:400});
     if(["Not Available","Will Submit Later"].includes(m.availability_status)&&!clean(m.reason,2000))throw Object.assign(Error("DOCUMENT REASON REQUIRED"),{statusCode:400});
     if(m.verification_status&&!["Pending","Verified","Rejected","Expired"].includes(m.verification_status))throw Object.assign(Error("INVALID DOCUMENT VERIFICATION STATUS"),{statusCode:400});
     if(m.verification_status&&m.verification_status!=="Pending"&&!user.is_super_admin)throw Object.assign(Error("ONLY SUPERADMIN MAY VERIFY DOCUMENTS"),{statusCode:403});
     if(m.file_size!==undefined&&m.file_size!==null&&(!Number.isSafeInteger(Number(m.file_size))||Number(m.file_size)<0))throw Object.assign(Error("INVALID FILE SIZE"),{statusCode:400});
     const cols=Object.keys(m),vals=cols.map(k=>k==="file_size"?(m[k]==null?null:Number(m[k])):clean(m[k],k==="remarks"||k==="reason"?2000:500));
     const verificationColumns=["verified_by_user_id","verified_at"];
     const verified=m.verification_status==="Verified";
     if(m.verification_status&&m.verification_status!=="Pending"&&!user.is_super_admin)throw Object.assign(Error("ONLY SUPERADMIN MAY VERIFY DOCUMENTS"),{statusCode:403});
     await db.query("INSERT INTO public.party_documents(company_id,party_id,"+cols.concat(verificationColumns).join(",")+",uploaded_by_user_id) VALUES($1,$2,"+cols.concat(verificationColumns).map((_,i)=>"$"+(i+3)).join(",")+",$"+(cols.length+5)+")",[cid,saved.party_id,...vals,verified?user.user_id:null,verified?new Date():null,user.user_id]);
    }
   }
   const p=await getProfile(db,cid,saved.party_id,fp);await db.query("COMMIT");return sendJson(res,id===null?201:200,{success:true,...p});
  }catch(e){try{await db.query("ROLLBACK")}catch{};const code=String(e?.code||"");if(code==="57014"||code==="55P03"||code==="57P03"||code==="08006"||code==="08001"||code==="ECONNREFUSED"||code==="ETIMEDOUT")return deny(res,503,"Database timed out or temporarily busy. Please retry.");if(e.code==="23505")return deny(res,409,"DUPLICATE PARTY / REGISTRATION");if(e.statusCode)return deny(res,e.statusCode,e.message);console.error("PARTY MASTER SAVE FAILED",e.code||e.message);return deny(res,500,"PARTY MASTER SAVE FAILED")}finally{db.release()}
 }
 if(req.method==="POST"&&match&&match[2]){
  const fp=await authorize(pool,user,cid,RESOURCE,"DELETE");if(fp.party_status?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: party_status");
  const id=Number(match[1]);const r=await pool.query("UPDATE public.party_master SET party_status='Inactive',updated_at=NOW(),updated_by_user_id=$3 WHERE company_id=$1 AND party_id=$2 RETURNING party_id",[cid,id,user.user_id]);
  return r.rowCount?sendJson(res,200,{success:true}):deny(res,404,"PARTY NOT FOUND");
 }
 if(req.method==="POST"&&urlPath==="/api/party-master/bulk-delete"){
  const fp=await authorize(pool,user,cid,RESOURCE,"DELETE");if(fp.party_status?.can_edit!==true)return deny(res,403,"FIELD ACCESS DENIED: party_status");
  const d=await readBody(req,8*1024*1024);
  const ids=[...new Set((Array.isArray(d.ids)?d.ids:[]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))];
  if(!ids.length)return deny(res,400,"NO PARTY IDS PROVIDED");
  let deletedCount=0;
  for(let i=0;i<ids.length;i+=500){
   const batch=ids.slice(i,i+500);
   const r=await pool.query("UPDATE public.party_master SET party_status='Inactive',updated_at=NOW(),updated_by_user_id=$3 WHERE company_id=$1 AND party_id=ANY($2::bigint[]) RETURNING party_id",[cid,batch,user.user_id]);
   deletedCount+=r.rowCount;
  }
  return sendJson(res,200,{success:true,deletedCount,skipped:[],message:`Deactivated ${deletedCount} party record(s).`});
 }
 return deny(res,404,"PARTY API NOT FOUND");
};
