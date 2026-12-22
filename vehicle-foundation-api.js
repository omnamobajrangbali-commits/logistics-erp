"use strict";
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CHECKS=[
 ["FACTORY_IDENTITY","Factory identity"],["CHASSIS","Chassis / VIN"],["ENGINE","Original engine number"],
 ["MANUFACTURER","Manufacturer"],["TECHNICAL_DNA","Original technical DNA"],["REGISTRATION","Registration identity"],
 ["OWNERSHIP","Registered ownership"],["PURCHASE_DOCUMENT","Purchase / acquisition evidence"]
];
const clean=(v,n=180)=>String(v??"").trim().replace(/\s+/g," ").slice(0,n);
const uuid=v=>{const s=String(v||"");if(!UUID_RE.test(s))throw Object.assign(new Error("INVALID VEHICLE ID"),{statusCode:400});return s;};
const num=v=>v===""||v==null?null:Number(v);
const date=v=>v?String(v).slice(0,10):null;
const fail=(res,s,m)=>res.writeHead(s,{"Content-Type":"application/json; charset=utf-8"}).end(JSON.stringify({success:false,message:m}));
const dbMessage=e=>e?.code==="23505"?"A duplicate value already exists.":e?.code==="23503"?"A selected reference is invalid.":e?.code==="23514"?"One or more values are outside the allowed range.":e?.message||"DATABASE REQUEST FAILED";
function coreInput(b){
 const d={
  registration_no:clean(b.registration_no,40).toUpperCase()||null,
  chassis_no:clean(b.chassis_no,80).toUpperCase(),engine_no:clean(b.engine_no,80).toUpperCase(),vehicle_colour:clean(b.vehicle_colour,60)||null,
  manufacturer_id:uuid(b.manufacturer_id),model_name:clean(b.model_name,120),variant:clean(b.variant,120)||null,
  manufacturing_year:num(b.manufacturing_year),manufacturing_plant:clean(b.manufacturing_plant,160)||null,
  original_fuel_type_id:b.original_fuel_type_id?uuid(b.original_fuel_type_id):null,
  original_engine_type_id:b.original_engine_type_id?uuid(b.original_engine_type_id):null,
  engine_capacity_cc:num(b.engine_capacity_cc),engine_power_value:num(b.engine_power_value),
  engine_power_unit:clean(b.engine_power_unit,12)||null,
  original_axle_configuration_id:b.original_axle_configuration_id?uuid(b.original_axle_configuration_id):null,
  original_axle_count:num(b.original_axle_count),original_wheel_count:num(b.original_wheel_count),
  original_transmission_type_id:b.original_transmission_type_id?uuid(b.original_transmission_type_id):null,
  original_gvw_kg:num(b.original_gvw_kg),original_payload_kg:num(b.original_payload_kg),
  original_vehicle_class_id:b.original_vehicle_class_id?uuid(b.original_vehicle_class_id):null,
  original_vehicle_category_id:b.original_vehicle_category_id?uuid(b.original_vehicle_category_id):null,
  original_factory_class:clean(b.original_factory_class,120)||null,
  original_factory_variant:clean(b.original_factory_variant,120)||null,
  original_manufacturing_country:clean(b.original_manufacturing_country,100)||null,
  status:clean(b.status||"Active",10)
 };
 if(!d.chassis_no||!d.engine_no||!d.model_name)throw Object.assign(new Error("CHASSIS, ORIGINAL ENGINE NUMBER AND MODEL ARE REQUIRED"),{statusCode:400});
 if(!Number.isInteger(d.manufacturing_year)||d.manufacturing_year<1900||d.manufacturing_year>new Date().getFullYear()+1)throw Object.assign(new Error("ENTER A VALID MANUFACTURING YEAR"),{statusCode:400});
 for(const k of ["engine_capacity_cc","engine_power_value","original_axle_count","original_wheel_count","original_gvw_kg","original_payload_kg"])if(d[k]!==null&&(!Number.isFinite(d[k])||d[k]<0))throw Object.assign(new Error("TECHNICAL VALUES MUST BE ZERO OR POSITIVE"),{statusCode:400});
 if(!["Active","Inactive"].includes(d.status))throw Object.assign(new Error("INVALID VEHICLE STATUS"),{statusCode:400});
 return d;
}
async function ensureVehicle(pool,companyId,id){
 const r=await pool.query("SELECT vehicle_id FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2",[companyId,id]);
 if(!r.rowCount)throw Object.assign(new Error("VEHICLE NOT FOUND"),{statusCode:404});
}
async function addRegistration(client,cid,vid,a,actor,reason){
 const type=clean(a.registration_type,20).toUpperCase(),number=clean(a.registration_number,40).toUpperCase();
 if(!["TEMPORARY","PERMANENT"].includes(type)||!number)throw Object.assign(new Error("REGISTRATION TYPE AND NUMBER ARE REQUIRED"),{statusCode:400});
 await client.query("UPDATE public.mst_vehicle_registrations SET is_current=FALSE,change_reason=COALESCE($4,change_reason) WHERE company_id=$1 AND vehicle_id=$2 AND registration_type=$3 AND is_current=TRUE",[cid,vid,type,clean(reason,500)||null]);
 const r=await client.query("INSERT INTO public.mst_vehicle_registrations(company_id,vehicle_id,registration_type,registration_number,issue_date,valid_until,registration_state,registering_authority,rc_reference,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
 [cid,vid,type,number,date(a.issue_date),date(a.valid_until),clean(a.registration_state,100)||null,clean(a.registering_authority,160)||null,clean(a.rc_reference,120)||null,clean(reason,500)||null,actor]);
 const effective=await client.query("SELECT registration_number,registration_state,registering_authority,issue_date,rc_reference FROM public.mst_vehicle_registrations WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE AND (valid_until IS NULL OR valid_until>=CURRENT_DATE) ORDER BY CASE registration_type WHEN 'PERMANENT' THEN 1 ELSE 2 END LIMIT 1",[cid,vid]);
 const e=effective.rows[0]||{};
 await client.query("UPDATE public.mst_vehicles SET registration_no=$3,registration_date=$4,registration_state=$5,registering_authority=$6,rc_reference=$7,modified_at=NOW(),modified_by=$8 WHERE company_id=$1 AND vehicle_id=$2",[cid,vid,e.registration_number||null,e.issue_date||null,e.registration_state||null,e.registering_authority||null,e.rc_reference||null,actor]);
 return r.rows[0];
}
async function addAcquisition(client,cid,vid,a,actor){
 if(!a||!Object.values(a).some(v=>v!==null&&v!==undefined&&String(v).trim()!==""))return null;
 const type=clean(a.acquisition_type||"PURCHASE",20).toUpperCase();
 if(!["PURCHASE","TRANSFER","LEASE","OTHER"].includes(type))throw Object.assign(new Error("INVALID ACQUISITION TYPE"),{statusCode:400});
 const n=["taxable_value","cgst_amount","sgst_amount","igst_amount","total_amount"].map(k=>num(a[k]));
 if(n.some(v=>v!==null&&(!Number.isFinite(v)||v<0)))throw Object.assign(new Error("ACQUISITION AMOUNTS MUST BE ZERO OR POSITIVE"),{statusCode:400});
 const r=await client.query("INSERT INTO public.mst_vehicle_acquisitions(company_id,vehicle_id,acquisition_type,acquisition_date,invoice_number,invoice_date,seller_supplier_name,seller_gstin,taxable_value,cgst_amount,sgst_amount,igst_amount,total_amount,purchase_order_reference,currency_code,remarks,created_by,modified_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17) RETURNING *",
 [cid,vid,type,date(a.acquisition_date),clean(a.invoice_number,100)||null,date(a.invoice_date),clean(a.seller_supplier_name,180)||null,clean(a.seller_gstin,15).toUpperCase()||null,...n,clean(a.purchase_order_reference,100)||null,clean(a.currency_code||"INR",3).toUpperCase(),clean(a.remarks,2000)||null,actor]);
 return r.rows[0];
}
async function setOwner(client,cid,vid,a,actor,asset=false){
 if(!a||!clean(asset?a.asset_owner_name:a.owner_name,180))return null;
 if(asset){
  const name=clean(a.asset_owner_name,180);
  await client.query("UPDATE public.mst_vehicle_asset_ownership SET is_current=FALSE,effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE",[cid,vid,date(a.effective_from)]);
  const r=await client.query("INSERT INTO public.mst_vehicle_asset_ownership(company_id,vehicle_id,asset_owner_name,asset_owner_type,effective_from,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[cid,vid,name,clean(a.asset_owner_type,30)||null,date(a.effective_from)||new Date().toISOString().slice(0,10),clean(a.change_reason,500)||null,actor]);return r.rows[0];
 }
 const name=clean(a.owner_name,180);
 await client.query("UPDATE public.mst_vehicle_ownership_history SET is_current=FALSE,effective_to=COALESCE($3::date,CURRENT_DATE) WHERE company_id=$1 AND vehicle_id=$2 AND is_current=TRUE",[cid,vid,date(a.effective_from)]);
 const r=await client.query("INSERT INTO public.mst_vehicle_ownership_history(company_id,vehicle_id,owner_name,owner_type,owner_pan,owner_gstin,effective_from,change_reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",[cid,vid,name,clean(a.owner_type,30)||"OTHER",clean(a.owner_pan,10).toUpperCase()||null,clean(a.owner_gstin,15).toUpperCase()||null,date(a.effective_from)||new Date().toISOString().slice(0,10),clean(a.change_reason,500)||null,actor]);return r.rows[0];
}
module.exports=async function vehicleFoundationApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 try{
  const cid=Number(session?.companyId),actor=Number(user?.user_id);
  if(session?.mode!=="admin"||!Number.isSafeInteger(cid)||cid<1||!await hasCompanyAccess(user,cid))return deny(res,403,"COMPANY ACCESS DENIED");
  if(!Number.isSafeInteger(actor)||actor<1)return deny(res,401,"VALID ERP USER SESSION REQUIRED");
  const isApprover=user?.is_super_admin===true;
  if(urlPath==="/api/vehicle-foundation/excel-template"&&req.method==="GET"){
   const wb=new ExcelJS.Workbook();wb.creator="RAJA ERP";wb.subject="Vehicle technical master import";wb.created=new Date();
   const ws=wb.addWorksheet("Vehicle Technical Data");ws.columns=[
    {header:"Manufacturer",key:"manufacturer",width:24},{header:"Vehicle Category",key:"category",width:22},{header:"Model",key:"model",width:24},{header:"Variant",key:"variant",width:22},{header:"Manufacturing Year",key:"year",width:18},{header:"Manufacturing Plant",key:"plant",width:24},{header:"Manufacturing Country",key:"country",width:22},{header:"Chassis Number",key:"chassis",width:28},{header:"Engine Number",key:"engineNo",width:24},{header:"Vehicle Class",key:"vclass",width:20},{header:"Fuel Type",key:"fuel",width:18},{header:"Engine Type",key:"engine",width:20},{header:"Engine Capacity CC",key:"cc",width:18},{header:"Engine Power",key:"power",width:16},{header:"Power Unit",key:"powerUnit",width:14},{header:"Axle Configuration",key:"axle",width:22},{header:"Axle Count",key:"axleCount",width:13},{header:"Wheel Count",key:"wheelCount",width:13},{header:"Transmission Type",key:"transmission",width:22},{header:"GVW KG",key:"gvw",width:14},{header:"Payload KG",key:"payload",width:14},{header:"Vehicle Colour",key:"colour",width:18},{header:"Status",key:"status",width:14}
   ];
   ws.getRow(1).font={bold:true,color:{argb:"FFFFFFFF"}};ws.getRow(1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF174A78"}};ws.views=[{state:"frozen",ySplit:1}];ws.autoFilter={from:"A1",to:"V1"};
   const guide=wb.addWorksheet("Instructions");guide.addRows([["RAJA ERP · GEN-001 Vehicle Technical Master"],["Fill one vehicle per row in the first sheet."],["Manufacturer must already exist in Manufacturer master. Use Add New in GEN-001 before importing a new manufacturer."],["Reference values such as category, fuel, engine, axle, transmission and class must already exist in their masters."],["Required: Manufacturer, Model, Manufacturing Year, Chassis Number and Engine Number."],["Do not change column headings. Blank optional cells are allowed."],["Upload this workbook in GEN-001. Valid rows are saved; invalid rows are reported with Excel row numbers."]]);guide.getColumn(1).width=120;
   const buffer=await wb.xlsx.writeBuffer();return sendJson(res,200,{success:true,file_name:"RAJA_ERP_Vehicle_Technical_Template.xlsx",file_base64:Buffer.from(buffer).toString("base64")});
  }
  if(urlPath==="/api/vehicle-foundation/excel-import"&&req.method==="POST"){
   const b=await readBody(req,12*1024*1024),base64=String(b.file_base64||"").replace(/^data:[^,]*,/,"");
   if(!base64||base64.length>11_000_000) return deny(res,400,"VALID EXCEL FILE REQUIRED (MAXIMUM 8 MB)");
   const bytes=Buffer.from(base64,"base64"),wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);
   const ws=wb.getWorksheet("Vehicle Technical Data")||wb.worksheets[0];if(!ws||ws.rowCount<2)return deny(res,400,"NO VEHICLE ROWS FOUND IN THE WORKBOOK");
   const headers={};ws.getRow(1).eachCell((c,n)=>headers[String(c.value||"").trim().toLowerCase()]=n);
   const col=name=>headers[name.toLowerCase()]||0,cell=(row,name)=>{const n=col(name);if(!n)return "";const v=row.getCell(n).value;return v&&typeof v==="object"&&v.text!==undefined?String(v.text).trim():String(v??"").trim();};
   const refCache=new Map(),getRef=async(type,name)=>{if(!name)return null;const key=type+"|"+name.toLowerCase();if(refCache.has(key))return refCache.get(key);const q=await pool.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND status='Active' AND LOWER(option_name)=LOWER($3) LIMIT 1",[cid,type,name]);const id=q.rows[0]?.option_id||null;refCache.set(key,id);return id;};
   const imported=[],errors=[];
   for(let n=2;n<=ws.rowCount;n++){
    const row=ws.getRow(n);if(!row.hasValues)continue;
    const client=await pool.connect();
    try{
     await client.query("BEGIN");
     const makerName=cell(row,"Manufacturer"),maker=await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND status='Active' AND LOWER(manufacturer_name)=LOWER($2) LIMIT 1",[cid,makerName]);
     if(!maker.rowCount)throw new Error("Manufacturer not found in Manufacturer Master: "+(makerName||"(blank)"));
     const d=coreInput({manufacturer_id:maker.rows[0].manufacturer_id,model_name:cell(row,"Model"),variant:cell(row,"Variant"),manufacturing_year:cell(row,"Manufacturing Year"),manufacturing_plant:cell(row,"Manufacturing Plant"),original_manufacturing_country:cell(row,"Manufacturing Country"),chassis_no:cell(row,"Chassis Number"),engine_no:cell(row,"Engine Number"),original_factory_variant:cell(row,"Variant"),original_factory_class:cell(row,"Vehicle Class"),original_vehicle_class_id:await getRef("VEHICLE_CLASS",cell(row,"Vehicle Class")),vehicle_colour:cell(row,"Vehicle Colour"),original_vehicle_category_id:await getRef("VEHICLE_CATEGORY",cell(row,"Vehicle Category")),original_fuel_type_id:await getRef("FUEL_TYPE",cell(row,"Fuel Type")),original_engine_type_id:await getRef("ENGINE_TYPE",cell(row,"Engine Type")),engine_capacity_cc:cell(row,"Engine Capacity CC"),engine_power_value:cell(row,"Engine Power"),engine_power_unit:cell(row,"Power Unit"),original_axle_configuration_id:await getRef("AXLE_CONFIGURATION",cell(row,"Axle Configuration")),original_axle_count:cell(row,"Axle Count"),original_wheel_count:cell(row,"Wheel Count"),original_transmission_type_id:await getRef("TRANSMISSION_TYPE",cell(row,"Transmission Type")),original_gvw_kg:cell(row,"GVW KG"),original_payload_kg:cell(row,"Payload KG"),status:cell(row,"Status")||"Active"});
     const missing=[];for(const [label,type,name] of [["Vehicle Category","VEHICLE_CATEGORY",cell(row,"Vehicle Category")],["Fuel Type","FUEL_TYPE",cell(row,"Fuel Type")],["Engine Type","ENGINE_TYPE",cell(row,"Engine Type")],["Axle Configuration","AXLE_CONFIGURATION",cell(row,"Axle Configuration")],["Transmission Type","TRANSMISSION_TYPE",cell(row,"Transmission Type")],["Vehicle Class","VEHICLE_CLASS",cell(row,"Vehicle Class")]])if(name&&!await getRef(type,name))missing.push(label+" not found: "+name);
     if(missing.length)throw new Error(missing.join("; "));
     const cols=["company_id","registration_no","chassis_no","engine_no","manufacturer_id","model_name","variant","manufacturing_year","manufacturing_plant","original_fuel_type_id","original_engine_type_id","engine_capacity_cc","engine_power_value","engine_power_unit","original_axle_configuration_id","original_axle_count","original_wheel_count","original_transmission_type_id","original_gvw_kg","original_payload_kg","original_vehicle_class_id","original_vehicle_category_id","original_factory_class","original_factory_variant","original_manufacturing_country","vehicle_colour","status","verification_status","record_stage","approval_status","created_by","modified_by"];
     const vals=[cid,null,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.original_vehicle_category_id,d.original_factory_class,d.original_factory_variant,d.original_manufacturing_country,cell(row,"Vehicle Colour")||null,d.status,"Pending","DRAFT","DRAFT",actor,actor];
     const params=vals.map((_,i)=>"$"+(i+1)).join(",");
     const saved=await client.query("INSERT INTO public.mst_vehicles("+cols.join(",")+") VALUES("+params+") RETURNING vehicle_id,vehicle_code",vals);
     await client.query("COMMIT");imported.push({row:n,vehicle_code:saved.rows[0].vehicle_code,vehicle_id:saved.rows[0].vehicle_id});
    }catch(e){try{await client.query("ROLLBACK");}catch(_){}errors.push({row:n,message:e.message||"Import failed"});}
    finally{client.release();}
   }
   return sendJson(res,200,{success:true,imported:imported.length,skipped:errors.length,vehicles:imported,errors});
  }
  if(urlPath==="/api/vehicle-foundation"&&req.method==="POST"){
   const b=await readBody(req),d=coreInput(b),client=await pool.connect();
   try{
    await client.query("BEGIN");
    const maker=await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'",[cid,d.manufacturer_id]);
    if(!maker.rowCount)throw Object.assign(new Error("SELECT AN ACTIVE MANUFACTURER"),{statusCode:400});
    const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id],["VEHICLE_CATEGORY",d.original_vehicle_category_id]];
    for(const [t,id] of refs)if(id){const q=await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[cid,t,id]);if(!q.rowCount)throw Object.assign(new Error("SELECT AN ACTIVE "+t.replace(/_/g," ")),{statusCode:400});}
    const cols=["company_id","registration_no","chassis_no","engine_no","manufacturer_id","model_name","variant","manufacturing_year","manufacturing_plant","original_fuel_type_id","original_engine_type_id","engine_capacity_cc","engine_power_value","engine_power_unit","original_axle_configuration_id","original_axle_count","original_wheel_count","original_transmission_type_id","original_gvw_kg","original_payload_kg","original_vehicle_class_id","original_vehicle_category_id","original_factory_class","original_factory_variant","original_manufacturing_country","vehicle_colour","status","verification_status","record_stage","approval_status","created_by","modified_by"];
    const vals=[cid,d.registration_no,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.original_vehicle_category_id,d.original_factory_class,d.original_factory_variant,d.original_manufacturing_country,d.vehicle_colour,d.status,"Pending","DRAFT","DRAFT",actor,actor];
    const params=vals.map((_,i)=>"$"+(i+1)).join(",");
    const v=(await client.query("INSERT INTO public.mst_vehicles("+cols.join(",")+") VALUES("+params+") RETURNING *",vals)).rows[0];
    for(const reg of (Array.isArray(b.registrations)?b.registrations:[]))await addRegistration(client,cid,v.vehicle_id,reg,actor,"Initial registration record");
    if(b.acquisition)await addAcquisition(client,cid,v.vehicle_id,b.acquisition,actor);
    if(b.owner)await setOwner(client,cid,v.vehicle_id,b.owner,actor,false);
    if(b.asset_owner)await setOwner(client,cid,v.vehicle_id,b.asset_owner,actor,true);
    for(const [code,label] of CHECKS)await client.query("INSERT INTO public.mst_vehicle_verification_checks(company_id,vehicle_id,check_code,check_label,modified_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,vehicle_id,check_code) DO NOTHING",[cid,v.vehicle_id,code,label,actor]);
    await client.query("INSERT INTO public.mst_vehicle_approval_history(company_id,vehicle_id,event_type,to_status,remarks,event_by) VALUES($1,$2,'DRAFT_SAVED','DRAFT','Initial vehicle foundation record created',$3)",[cid,v.vehicle_id,actor]);
    await client.query("COMMIT");
    return sendJson(res,201,{success:true,vehicle:v});
   }catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(urlPath==="/api/vehicle-document-types"&&req.method==="GET"){
   const p=new URL(req.url,"http://localhost").searchParams,category=clean(p.get("category"),40).toUpperCase();
   const r=await pool.query("SELECT document_type_id,document_category,document_type_name,is_mandatory,requires_validity,status FROM public.mst_vehicle_document_types WHERE company_id=$1 AND status='Active' AND ($2='' OR document_category=$2) ORDER BY document_category,document_type_name",[cid,category]);
   return sendJson(res,200,{success:true,types:r.rows});
  }
  if(urlPath==="/api/vehicle-document-types"&&req.method==="POST"){
   const b=await readBody(req),category=clean(b.document_category||"OTHER",40).toUpperCase(),name=clean(b.document_type_name,120);
   if(!name)return deny(res,400,"DOCUMENT TYPE NAME IS REQUIRED");
   const r=await pool.query("INSERT INTO public.mst_vehicle_document_types(company_id,document_category,document_type_name,is_mandatory,requires_validity,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING document_type_id,document_category,document_type_name,is_mandatory,requires_validity,status",[cid,category,name,b.is_mandatory===true,b.requires_validity===true,actor]);
   return sendJson(res,201,{success:true,type:r.rows[0]});
  }
  const m=urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)(?:\/(registrations|acquisition|ownership|asset-owner|documents|verification|approval|history|documents\/([0-9a-f-]+)\/file|documents\/([0-9a-f-]+)\/verify))?$/i);
  if(!m)return false;
  const vid=uuid(m[1]),action=m[2]||"record";
  if(req.method==="GET"&&action==="record"){
   const core=await pool.query("SELECT v.*,m.manufacturer_name,m.manufacturer_code,ft.option_name AS original_fuel_type_name,et.option_name AS original_engine_type_name,ax.option_name AS original_axle_configuration_name,tt.option_name AS original_transmission_type_name,vc.option_name AS original_vehicle_class_name,cat.option_name AS original_vehicle_category_name,cu.full_name AS created_by_name,mu.full_name AS modified_by_name FROM public.mst_vehicles v JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id LEFT JOIN public.mst_vehicle_reference_options ft ON ft.company_id=v.company_id AND ft.option_id=v.original_fuel_type_id LEFT JOIN public.mst_vehicle_reference_options et ON et.company_id=v.company_id AND et.option_id=v.original_engine_type_id LEFT JOIN public.mst_vehicle_reference_options ax ON ax.company_id=v.company_id AND ax.option_id=v.original_axle_configuration_id LEFT JOIN public.mst_vehicle_reference_options tt ON tt.company_id=v.company_id AND tt.option_id=v.original_transmission_type_id LEFT JOIN public.mst_vehicle_reference_options vc ON vc.company_id=v.company_id AND vc.option_id=v.original_vehicle_class_id LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id LEFT JOIN public.user_master cu ON cu.user_id=v.created_by LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by WHERE v.company_id=$1 AND v.vehicle_id=$2",[cid,vid]);
   if(!core.rowCount)return deny(res,404,"VEHICLE NOT FOUND");
   const queries=await Promise.all([
    pool.query("SELECT * FROM public.mst_vehicle_registrations WHERE company_id=$1 AND vehicle_id=$2 ORDER BY CASE WHEN valid_until IS NOT NULL AND valid_until<CURRENT_DATE THEN 3 WHEN registration_type='PERMANENT' THEN 1 ELSE 2 END,created_at DESC",[cid,vid]),
    pool.query("SELECT * FROM public.mst_vehicle_acquisitions WHERE company_id=$1 AND vehicle_id=$2 ORDER BY acquisition_date DESC NULLS LAST,created_at DESC",[cid,vid]),
    pool.query("SELECT * FROM public.mst_vehicle_ownership_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY effective_from DESC",[cid,vid]),
    pool.query("SELECT * FROM public.mst_vehicle_asset_ownership WHERE company_id=$1 AND vehicle_id=$2 ORDER BY effective_from DESC",[cid,vid]),
    pool.query("SELECT document_id,document_code,document_category,document_type_id,document_name,document_number,document_date,issuing_authority,valid_from,valid_until,copy_type,verification_status,original_filename,content_type,file_size_bytes,file_sha256,remarks,uploaded_at,uploaded_by,verified_at,verified_by,verification_remarks FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 ORDER BY uploaded_at DESC",[cid,vid]),
    pool.query("SELECT * FROM public.mst_vehicle_verification_checks WHERE company_id=$1 AND vehicle_id=$2 ORDER BY check_code",[cid,vid]),
    pool.query("SELECT * FROM public.mst_vehicle_approval_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY event_at DESC",[cid,vid]),
    pool.query("SELECT audit_id,field_name,old_value,new_value,change_reason,changed_at,changed_by FROM public.mst_vehicle_identity_audit WHERE company_id=$1 AND vehicle_id=$2 ORDER BY changed_at DESC LIMIT 200",[cid,vid])
   ]);
   return sendJson(res,200,{success:true,vehicle:core.rows[0],registrations:queries[0].rows,acquisitions:queries[1].rows,owners:queries[2].rows,asset_owners:queries[3].rows,documents:queries[4].rows,checks:queries[5].rows,approvals:queries[6].rows,audit:queries[7].rows});
  }
  await ensureVehicle(pool,cid,vid);
  if(req.method==="PUT"&&action==="record"){
   const b=await readBody(req),d=coreInput(b),client=await pool.connect();
   try{
    await client.query("BEGIN");
    const oldR=await client.query("SELECT * FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2 FOR UPDATE",[cid,vid]);
    if(!oldR.rowCount)throw Object.assign(new Error("VEHICLE NOT FOUND"),{statusCode:404});
    const old=oldR.rows[0];
    const maker=await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'",[cid,d.manufacturer_id]);
    if(!maker.rowCount)throw Object.assign(new Error("SELECT AN ACTIVE MANUFACTURER"),{statusCode:400});
    const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id],["VEHICLE_CATEGORY",d.original_vehicle_category_id]];for(const [t,rid] of refs)if(rid){const q=await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[cid,t,rid]);if(!q.rowCount)throw Object.assign(new Error("SELECT AN ACTIVE "+t.replace(/_/g," ")),{statusCode:400});}
    const tracked=["chassis_no","engine_no","manufacturer_id","model_name","variant","manufacturing_year","manufacturing_plant","original_fuel_type_id","original_engine_type_id","engine_capacity_cc","engine_power_value","engine_power_unit","original_axle_configuration_id","original_axle_count","original_wheel_count","original_transmission_type_id","original_gvw_kg","original_payload_kg","original_vehicle_class_id","original_vehicle_category_id","original_factory_class","original_factory_variant","original_manufacturing_country","vehicle_colour"];
    const changes=tracked.filter(k=>String(old[k]??"")!==String(d[k]??""));
    const reason=clean(b.change_reason,500);
    if(changes.length&&!reason)throw Object.assign(new Error("CHANGE REASON IS REQUIRED FOR FACTORY IDENTITY / TECHNICAL CHANGES"),{statusCode:400});
    for(const k of changes)await client.query("INSERT INTO public.mst_vehicle_identity_audit(company_id,vehicle_id,field_name,old_value,new_value,change_reason,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[cid,vid,k,String(old[k]??""),String(d[k]??""),reason,actor]);
    if(changes.length){await client.query("UPDATE public.mst_vehicles SET approval_status='DRAFT',record_stage='DRAFT',approved_at=NULL,approved_by=NULL,verification_status='Pending',verified_by=NULL,verified_at=NULL WHERE company_id=$1 AND vehicle_id=$2",[cid,vid]);await client.query("UPDATE public.mst_vehicle_verification_checks SET check_status='PENDING',verified_by=NULL,verified_at=NULL,modified_at=NOW(),modified_by=$3 WHERE company_id=$1 AND vehicle_id=$2",[cid,vid,actor]);await client.query("UPDATE public.mst_vehicle_documents SET verification_status='PENDING',verified_by=NULL,verified_at=NULL WHERE company_id=$1 AND vehicle_id=$2",[cid,vid]);}
    const sets=tracked.map((k,i)=>k+"=$"+(i+3));
    const vals=[cid,vid,...tracked.map(k=>d[k]),d.status,actor];
    await client.query("UPDATE public.mst_vehicles SET "+sets.join(",")+",status=$"+(tracked.length+3)+",modified_at=NOW(),modified_by=$"+(tracked.length+4)+" WHERE company_id=$1 AND vehicle_id=$2",vals);
    if(b.acquisition)await addAcquisition(client,cid,vid,b.acquisition,actor);
    if(b.owner)await setOwner(client,cid,vid,b.owner,actor,false);
    if(b.asset_owner)await setOwner(client,cid,vid,b.asset_owner,actor,true);
    await client.query("INSERT INTO public.mst_vehicle_approval_history(company_id,vehicle_id,event_type,to_status,remarks,event_by) VALUES($1,$2,'DRAFT_SAVED','DRAFT','Vehicle foundation draft updated',$3)",[cid,vid,actor]);
    await client.query("COMMIT");
    return sendJson(res,200,{success:true,message:"VEHICLE FOUNDATION SAVED"});
   }catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="POST"&&action==="registrations"){
   const b=await readBody(req),client=await pool.connect();try{await client.query("BEGIN");const row=await addRegistration(client,cid,vid,b,actor,b.change_reason);await client.query("COMMIT");return sendJson(res,201,{success:true,registration:row});}catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="POST"&&action==="acquisition"){
   const b=await readBody(req),client=await pool.connect();try{await client.query("BEGIN");const row=await addAcquisition(client,cid,vid,b,actor);await client.query("COMMIT");return sendJson(res,201,{success:true,acquisition:row});}catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="POST"&&(action==="ownership"||action==="asset-owner")){
   const b=await readBody(req),client=await pool.connect();try{await client.query("BEGIN");const row=await setOwner(client,cid,vid,b,actor,action==="asset-owner");await client.query("COMMIT");return sendJson(res,201,{success:true,record:row});}catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="POST"&&action==="documents"){
   const b=await readBody(req,8000000),name=clean(b.document_name,180),base64=String(b.file_base64||"").replace(/^data:[^,]*,/,"");
   if(!name||!base64)throw Object.assign(new Error("DOCUMENT NAME AND ATTACHMENT ARE REQUIRED"),{statusCode:400});
   if(base64.length>7_000_000)throw Object.assign(new Error("FILE IS TOO LARGE. MAXIMUM SIZE IS 5 MB."),{statusCode:413});
   const bytes=Buffer.from(base64,"base64");if(!bytes.length||bytes.length>5*1024*1024)throw Object.assign(new Error("INVALID FILE OR FILE EXCEEDS 5 MB"),{statusCode:400});
   const mime=clean(b.content_type,120).toLowerCase();if(!["application/pdf","image/jpeg","image/png"].includes(mime))throw Object.assign(new Error("ONLY PDF, JPG AND PNG FILES ARE ALLOWED"),{statusCode:400});
   if(b.document_type_id){const dt=await pool.query("SELECT document_type_id FROM public.mst_vehicle_document_types WHERE company_id=$1 AND document_type_id=$2 AND status=$3",[cid,uuid(b.document_type_id),"Active"]);if(!dt.rowCount)throw Object.assign(new Error("SELECT A VALID ACTIVE DOCUMENT TYPE"),{statusCode:400});}
   const code="VDC-"+crypto.randomUUID().slice(0,8).toUpperCase(),hash=crypto.createHash("sha256").update(bytes).digest("hex");
   const r=await pool.query("INSERT INTO public.mst_vehicle_documents(document_code,company_id,vehicle_id,document_category,document_type_id,document_name,document_number,document_date,issuing_authority,valid_from,valid_until,copy_type,original_filename,content_type,file_size_bytes,file_sha256,file_data,remarks,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING document_id,document_code,document_name,verification_status,uploaded_at",
   [code,cid,vid,clean(b.document_category||"OTHER",40).toUpperCase(),b.document_type_id?uuid(b.document_type_id):null,name,clean(b.document_number,120)||null,date(b.document_date),clean(b.issuing_authority,180)||null,date(b.valid_from),date(b.valid_until),clean(b.copy_type||"SCANNED_COPY",24).toUpperCase(),clean(b.original_filename,255)||"attachment",clean(b.content_type,120)||"application/octet-stream",bytes.length,hash,bytes,clean(b.remarks,2000)||null,actor]);
   return sendJson(res,201,{success:true,document:r.rows[0]});
  }
  const fileM=urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/file$/i);
  if(req.method==="GET"&&fileM){const d=await pool.query("SELECT original_filename,content_type,file_data FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 AND document_id=$3",[cid,vid,uuid(fileM[2])]);if(!d.rowCount)return deny(res,404,"DOCUMENT NOT FOUND");return sendJson(res,200,{success:true,filename:d.rows[0].original_filename,content_type:d.rows[0].content_type,file_base64:d.rows[0].file_data?.toString("base64")||""});}
  const verifyM=urlPath.match(/^\/api\/vehicle-foundation\/([0-9a-f-]+)\/documents\/([0-9a-f-]+)\/verify$/i);
  if(req.method==="POST"&&verifyM){if(!isApprover)return deny(res,403,"ONLY AN AUTHORISED APPROVER CAN VERIFY DOCUMENTS");const b=await readBody(req),status=clean(b.verification_status,20).toUpperCase();if(!["VERIFIED","REJECTED","PENDING"].includes(status))return deny(res,400,"INVALID DOCUMENT VERIFICATION STATUS");const r=await pool.query("UPDATE public.mst_vehicle_documents SET verification_status=$4,verified_by=CASE WHEN $4='VERIFIED' THEN $5 ELSE NULL END,verified_at=CASE WHEN $4='VERIFIED' THEN NOW() ELSE NULL END,verification_remarks=$6 WHERE company_id=$1 AND vehicle_id=$2 AND document_id=$3 RETURNING document_id,verification_status,verified_at,verified_by",[cid,vid,uuid(verifyM[2]),status,actor,clean(b.remarks,1000)||null]);if(!r.rowCount)return deny(res,404,"DOCUMENT NOT FOUND");return sendJson(res,200,{success:true,document:r.rows[0]});}
  if(req.method==="POST"&&action==="verification"){
   const b=await readBody(req);if(!isApprover&&Array.isArray(b.checks)&&b.checks.some(x=>["VERIFIED","REJECTED"].includes(String(x.check_status).toUpperCase())))return deny(res,403,"ONLY AN AUTHORISED APPROVER CAN VERIFY OR REJECT CHECKS");
   const client=await pool.connect();try{await client.query("BEGIN");for(const c of (Array.isArray(b.checks)?b.checks:[])){const status=clean(c.check_status||"PENDING",20).toUpperCase();if(!["PENDING","VERIFIED","REJECTED","NOT_APPLICABLE"].includes(status))throw Object.assign(new Error("INVALID VERIFICATION STATUS"),{statusCode:400});await client.query("INSERT INTO public.mst_vehicle_verification_checks(company_id,vehicle_id,check_code,check_label,check_status,verified_by,verified_at,remarks,rejection_reason,evidence_document_id,modified_at,modified_by) VALUES($1,$2,$3,$4,$5,CASE WHEN $5='VERIFIED' THEN $6 ELSE NULL END,CASE WHEN $5='VERIFIED' THEN NOW() ELSE NULL END,$7,$8,$9,NOW(),$6) ON CONFLICT(company_id,vehicle_id,check_code) DO UPDATE SET check_label=EXCLUDED.check_label,check_status=EXCLUDED.check_status,verified_by=EXCLUDED.verified_by,verified_at=EXCLUDED.verified_at,remarks=EXCLUDED.remarks,rejection_reason=EXCLUDED.rejection_reason,evidence_document_id=EXCLUDED.evidence_document_id,modified_at=NOW(),modified_by=EXCLUDED.modified_by",[cid,vid,clean(c.check_code,50),clean(c.check_label,120),status,actor,clean(c.remarks,1000)||null,clean(c.rejection_reason,1000)||null,c.evidence_document_id?uuid(c.evidence_document_id):null]);}await client.query("COMMIT");return sendJson(res,200,{success:true,message:"VERIFICATION CHECKS SAVED"});}catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="POST"&&action==="approval"){
   const b=await readBody(req),event=clean(b.event_type,20).toUpperCase(),remarks=clean(b.remarks,2000)||null;
   if(!["SUBMITTED","IN_REVIEW","APPROVED","REJECTED","RESUBMITTED"].includes(event))return deny(res,400,"INVALID APPROVAL ACTION");
   if(["APPROVED","REJECTED","IN_REVIEW"].includes(event)&&!isApprover)return deny(res,403,"ONLY AN AUTHORISED APPROVER CAN TAKE THIS ACTION");
   const current=(await pool.query("SELECT approval_status FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2",[cid,vid])).rows[0]?.approval_status||"DRAFT";
   if(event==="APPROVED"){
    const pending=await pool.query("SELECT COUNT(*)::int AS n FROM public.mst_vehicle_verification_checks WHERE company_id=$1 AND vehicle_id=$2 AND check_status NOT IN ('VERIFIED','NOT_APPLICABLE')",[cid,vid]);
    const docs=await pool.query("SELECT COUNT(*)::int AS n FROM public.mst_vehicle_documents WHERE company_id=$1 AND vehicle_id=$2 AND verification_status IN ('PENDING','REJECTED')",[cid,vid]);
    if(pending.rows[0].n||docs.rows[0].n)return deny(res,409,"ALL VERIFICATION CHECKS AND DOCUMENTS MUST BE VERIFIED BEFORE APPROVAL");
   }
   const next=event==="SUBMITTED"||event==="RESUBMITTED"?"SUBMITTED":event==="IN_REVIEW"?"IN_REVIEW":event;
   const client=await pool.connect();try{await client.query("BEGIN");await client.query("UPDATE public.mst_vehicles SET approval_status=$3,record_stage=$3,submitted_at=CASE WHEN $3='SUBMITTED' THEN NOW() ELSE submitted_at END,approved_at=CASE WHEN $3='APPROVED' THEN NOW() ELSE NULL END,approved_by=CASE WHEN $3='APPROVED' THEN $4 ELSE NULL END,verification_status=CASE WHEN $3='APPROVED' THEN 'Verified' WHEN $3='REJECTED' THEN 'Rejected' ELSE verification_status END,verified_by=CASE WHEN $3='APPROVED' THEN $4 ELSE verified_by END,verified_at=CASE WHEN $3='APPROVED' THEN NOW() ELSE verified_at END,modified_at=NOW(),modified_by=$4 WHERE company_id=$1 AND vehicle_id=$2",[cid,vid,next,actor]);await client.query("INSERT INTO public.mst_vehicle_approval_history(company_id,vehicle_id,event_type,from_status,to_status,remarks,event_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[cid,vid,event,current,next,remarks,actor]);await client.query("COMMIT");return sendJson(res,200,{success:true,approval_status:next});}catch(e){try{await client.query("ROLLBACK");}catch(_){}throw e;}finally{client.release();}
  }
  if(req.method==="GET"&&action==="history"){const r=await pool.query("SELECT * FROM public.mst_vehicle_approval_history WHERE company_id=$1 AND vehicle_id=$2 ORDER BY event_at DESC",[cid,vid]);return sendJson(res,200,{success:true,history:r.rows});}
  return false;
 }catch(e){console.error("[GEN001 FOUNDATION API]",req.method,urlPath,"code="+(e?.code||"N/A"),"constraint="+(e?.constraint||"N/A"),e?.message||e);return fail(res,Number(e?.statusCode)||(e?.code==="23505"?409:500),dbMessage(e));}
};