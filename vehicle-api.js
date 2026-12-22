"use strict";
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REF_TYPES=["FUEL_TYPE","ENGINE_TYPE","AXLE_CONFIGURATION","TRANSMISSION_TYPE","VEHICLE_CLASS","VEHICLE_CATEGORY","VEHICLE_MODEL","VEHICLE_VARIANT","MANUFACTURING_PLANT","REGISTRATION_STATE","RTO"];
function clean(v,n=120){return String(v??"").trim().replace(/\s+/g," ").slice(0,n);}
function validUuid(v){const x=String(v||"").trim();if(!UUID_RE.test(x))throw Object.assign(new Error("INVALID RECORD ID"),{statusCode:400});return x;}
function fail(res,s,m){return res.writeHead(s,{"Content-Type":"application/json; charset=utf-8"}).end(JSON.stringify({success:false,message:m}));}
function dbError(e){if(e?.code==="23505"){const c=String(e.constraint||"");if(c.includes("manufacturer"))return "MANUFACTURER NAME OR CODE ALREADY EXISTS";if(c.includes("registration"))return "REGISTRATION NUMBER ALREADY EXISTS";if(c.includes("chassis"))return "CHASSIS NUMBER ALREADY EXISTS";if(c.includes("engine"))return "ENGINE NUMBER ALREADY EXISTS";if(c.includes("option"))return "THIS REFERENCE VALUE ALREADY EXISTS";return "A DUPLICATE RECORD ALREADY EXISTS";}if(e?.code==="23503")return "SELECTED MANUFACTURER OR REFERENCE VALUE IS INVALID";if(e?.code==="23514")return "ONE OR MORE VALUES ARE OUTSIDE THE ALLOWED RANGE";return e?.message||"DATABASE REQUEST FAILED";}
function manufacturerInput(b){const name=clean(b.manufacturer_name,120),status=clean(b.status||"Active",10);if(!name)throw Object.assign(new Error("MANUFACTURER NAME IS REQUIRED"),{statusCode:400});if(!["Active","Inactive"].includes(status))throw Object.assign(new Error("INVALID MANUFACTURER STATUS"),{statusCode:400});return{manufacturer_name:name,status};}
function vehicleInput(b){
 const d={registration_no:clean(b.registration_no,40).toUpperCase(),chassis_no:clean(b.chassis_no,80).toUpperCase(),engine_no:clean(b.engine_no,80).toUpperCase(),manufacturer_id:validUuid(b.manufacturer_id),model_name:clean(b.model_name,120),variant:clean(b.variant,120)||null,manufacturing_year:Number(b.manufacturing_year),manufacturing_plant:clean(b.manufacturing_plant,160)||null,original_fuel_type_id:b.original_fuel_type_id?validUuid(b.original_fuel_type_id):null,original_engine_type_id:b.original_engine_type_id?validUuid(b.original_engine_type_id):null,engine_capacity_cc:b.engine_capacity_cc===""||b.engine_capacity_cc==null?null:Number(b.engine_capacity_cc),engine_power_value:b.engine_power_value===""||b.engine_power_value==null?null:Number(b.engine_power_value),engine_power_unit:clean(b.engine_power_unit,12)||null,original_axle_configuration_id:b.original_axle_configuration_id?validUuid(b.original_axle_configuration_id):null,original_axle_count:b.original_axle_count===""||b.original_axle_count==null?null:Number(b.original_axle_count),original_wheel_count:b.original_wheel_count===""||b.original_wheel_count==null?null:Number(b.original_wheel_count),original_transmission_type_id:b.original_transmission_type_id?validUuid(b.original_transmission_type_id):null,original_gvw_kg:b.original_gvw_kg===""||b.original_gvw_kg==null?null:Number(b.original_gvw_kg),original_payload_kg:b.original_payload_kg===""||b.original_payload_kg==null?null:Number(b.original_payload_kg),original_vehicle_class_id:b.original_vehicle_class_id?validUuid(b.original_vehicle_class_id):null,original_vehicle_category_id:b.original_vehicle_category_id?validUuid(b.original_vehicle_category_id):null,registration_date:b.registration_date||null,registering_authority:clean(b.registering_authority,160)||null,registration_state:clean(b.registration_state,100)||null,rc_reference:clean(b.rc_reference,120)||null,homologation_reference:clean(b.homologation_reference,120)||null,status:clean(b.status||"Active",10),verification_status:clean(b.verification_status||"Pending",20),change_reason:clean(b.change_reason,500)||null};
 if(!d.registration_no||!d.chassis_no||!d.engine_no||!d.model_name)throw Object.assign(new Error("REGISTRATION, CHASSIS, ENGINE, MODEL AND MANUFACTURER ARE REQUIRED"),{statusCode:400});
 if(!Number.isInteger(d.manufacturing_year)||d.manufacturing_year<1900||d.manufacturing_year>new Date().getFullYear()+1)throw Object.assign(new Error("ENTER A VALID MANUFACTURING YEAR"),{statusCode:400});
 for(const k of ["engine_capacity_cc","engine_power_value","original_axle_count","original_wheel_count","original_gvw_kg","original_payload_kg"])if(d[k]!==null&&(!Number.isFinite(d[k])||d[k]<0))throw Object.assign(new Error("TECHNICAL VALUES MUST BE ZERO OR POSITIVE NUMBERS"),{statusCode:400});
 if(d.original_axle_count!==null&&!Number.isInteger(d.original_axle_count))throw Object.assign(new Error("AXLE COUNT MUST BE A WHOLE NUMBER"),{statusCode:400});
 if(d.original_wheel_count!==null&&!Number.isInteger(d.original_wheel_count))throw Object.assign(new Error("WHEEL COUNT MUST BE A WHOLE NUMBER"),{statusCode:400});
 if(d.registration_date&&!/^\d{4}-\d{2}-\d{2}$/.test(d.registration_date))throw Object.assign(new Error("INVALID REGISTRATION DATE"),{statusCode:400});
 if(!["Active","Inactive"].includes(d.status))throw Object.assign(new Error("INVALID VEHICLE STATUS"),{statusCode:400});
 if(!["Pending","Verified","Rejected"].includes(d.verification_status))throw Object.assign(new Error("INVALID VERIFICATION STATUS"),{statusCode:400});
 return d;
}
module.exports=async function vehicleApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 try{
  const companyId=Number(session?.companyId),actorId=Number(user?.user_id);
  if(session?.mode!=="admin"||!Number.isSafeInteger(companyId)||companyId<1||!await hasCompanyAccess(user,companyId))return deny(res,403,"COMPANY ACCESS DENIED");
  if(!Number.isSafeInteger(actorId)||actorId<1)return deny(res,401,"VALID ERP USER SESSION REQUIRED");
  if(urlPath==="/api/vehicle-reference-options"&&req.method==="GET"){
   const p=new URL(req.url,"http://localhost").searchParams,type=clean(p.get("type"),40).toUpperCase(),q=clean(p.get("q"),100);
   if(!REF_TYPES.includes(type))return deny(res,400,"INVALID REFERENCE TYPE");
   const r=await pool.query("SELECT option_id,option_type,option_code,option_name,status FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND status='Active' AND ($3='' OR option_name ILIKE '%'||$3||'%') ORDER BY option_name LIMIT 200",[companyId,type,q]);
   const merged=[...r.rows];
   const seen=new Set(merged.map(x=>String(x.option_name||"").trim().toLowerCase()));
   const textColMap={VEHICLE_MODEL:"model_name",VEHICLE_VARIANT:"variant",MANUFACTURING_PLANT:"manufacturing_plant"};
   const col=textColMap[type];
   if(col){
    const extra=await pool.query(`SELECT DISTINCT BTRIM(${col}) AS option_name FROM public.mst_vehicles WHERE company_id=$1 AND NULLIF(BTRIM(${col}),'') IS NOT NULL AND ($2='' OR ${col} ILIKE '%'||$2||'%') ORDER BY option_name LIMIT 200`,[companyId,q]);
    for(const row of extra.rows){
     const name=String(row.option_name||"").trim();
     const key=name.toLowerCase();
     if(name&&!seen.has(key)){
      seen.add(key);
      merged.push({option_id:null,option_type:type,option_code:null,option_name:name,status:"Active",from_history:true});
     }
    }
    merged.sort((a,b)=>String(a.option_name||"").localeCompare(String(b.option_name||"")));
   }
   return sendJson(res,200,{success:true,options:merged.slice(0,250)});
  }
  if(urlPath==="/api/vehicle-reference-options"&&req.method==="POST"){
   const b=await readBody(req),type=clean(b.option_type,40).toUpperCase(),name=clean(b.option_name,120);
   if(!REF_TYPES.includes(type)||!name)return deny(res,400,"VALID REFERENCE TYPE AND NAME REQUIRED");
   const existing=await pool.query("SELECT option_id,option_type,option_code,option_name,status FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND LOWER(BTRIM(option_name))=LOWER(BTRIM($3)) LIMIT 1",[companyId,type,name]);
   if(existing.rowCount){
    if(existing.rows[0].status!=="Active"){
     const react=await pool.query("UPDATE public.mst_vehicle_reference_options SET status='Active',modified_at=NOW(),modified_by=$3 WHERE company_id=$1 AND option_id=$2 RETURNING option_id,option_type,option_code,option_name,status",[companyId,existing.rows[0].option_id,actorId]);
     return sendJson(res,200,{success:true,option:react.rows[0],existing:true});
    }
    return sendJson(res,200,{success:true,option:existing.rows[0],existing:true});
   }
   const slug=name.toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,14)||"VAL";
   let code=(type.slice(0,3)+"-"+slug).slice(0,24);
   const clash=await pool.query("SELECT 1 FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_code=$3 LIMIT 1",[companyId,type,code]);
   if(clash.rowCount){
    const suf="-"+Math.floor(1000+Math.random()*9000);
    code=(type.slice(0,3)+"-"+slug.slice(0,24-4-suf.length)+suf).slice(0,24);
   }
   const r=await pool.query("INSERT INTO public.mst_vehicle_reference_options(company_id,option_type,option_code,option_name,created_by,modified_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING option_id,option_type,option_code,option_name,status",[companyId,type,code,name,actorId]);
   return sendJson(res,201,{success:true,option:r.rows[0]});
  }
  if(urlPath==="/api/vehicle-manufacturers"&&req.method==="GET"){
   const p=new URL(req.url,"http://localhost").searchParams,q=clean(p.get("q"),100),inactive=p.get("includeInactive")==="true";
   const r=await pool.query("SELECT manufacturer_id,manufacturer_code,manufacturer_name,status,created_at,created_by,modified_at,modified_by FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND ($2::boolean OR status='Active') AND ($3='' OR manufacturer_name ILIKE '%'||$3||'%') ORDER BY manufacturer_name ASC LIMIT 500",[companyId,inactive,q]);
   return sendJson(res,200,{success:true,manufacturers:r.rows});
  }
  if(urlPath==="/api/vehicle-manufacturers"&&req.method==="POST"){
   const d=manufacturerInput(await readBody(req));
   const existing=await pool.query("SELECT manufacturer_id,manufacturer_code,manufacturer_name,status,created_at,created_by,modified_at,modified_by FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND LOWER(BTRIM(manufacturer_name))=LOWER(BTRIM($2)) LIMIT 1",[companyId,d.manufacturer_name]);
   if(existing.rowCount){
    if(existing.rows[0].status!=="Active"&&d.status==="Active"){
     const react=await pool.query("UPDATE public.mst_vehicle_manufacturers SET status='Active',modified_at=NOW(),modified_by=$3 WHERE company_id=$1 AND manufacturer_id=$2 RETURNING manufacturer_id,manufacturer_code,manufacturer_name,status,created_at,created_by,modified_at,modified_by",[companyId,existing.rows[0].manufacturer_id,actorId]);
     return sendJson(res,200,{success:true,manufacturer:react.rows[0],existing:true});
    }
    return sendJson(res,200,{success:true,manufacturer:existing.rows[0],existing:true});
   }
   const r=await pool.query("INSERT INTO public.mst_vehicle_manufacturers(company_id,manufacturer_name,status,created_by,modified_by) VALUES($1,$2,$3,$4,$4) RETURNING manufacturer_id,manufacturer_code,manufacturer_name,status,created_at,created_by,modified_at,modified_by",[companyId,d.manufacturer_name,d.status,actorId]);
   return sendJson(res,201,{success:true,manufacturer:r.rows[0]});
  }
  const mm=urlPath.match(/^\/api\/vehicle-manufacturers\/([0-9a-f-]+)(?:\/(status))?$/i);
  if(mm&&req.method==="PUT"&&!mm[2]){
   const id=validUuid(mm[1]),d=manufacturerInput(await readBody(req));
   const r=await pool.query("UPDATE public.mst_vehicle_manufacturers SET manufacturer_name=$3,status=$4,modified_at=NOW(),modified_by=$5 WHERE company_id=$1 AND manufacturer_id=$2 RETURNING manufacturer_id,manufacturer_code,manufacturer_name,status,created_at,created_by,modified_at,modified_by",[companyId,id,d.manufacturer_name,d.status,actorId]);
   if(!r.rowCount)return deny(res,404,"MANUFACTURER NOT FOUND");return sendJson(res,200,{success:true,manufacturer:r.rows[0]});
  }
  if(mm&&req.method==="PATCH"&&mm[2]){
   const id=validUuid(mm[1]),d=await readBody(req),s=clean(d.status,10);if(!["Active","Inactive"].includes(s))return deny(res,400,"INVALID MANUFACTURER STATUS");
   const r=await pool.query("UPDATE public.mst_vehicle_manufacturers SET status=$3,modified_at=NOW(),modified_by=$4 WHERE company_id=$1 AND manufacturer_id=$2 RETURNING manufacturer_id,manufacturer_code,manufacturer_name,status",[companyId,id,s,actorId]);
   if(!r.rowCount)return deny(res,404,"MANUFACTURER NOT FOUND");return sendJson(res,200,{success:true,manufacturer:r.rows[0]});
  }
  const vehicleSelect="SELECT v.*,m.manufacturer_code,m.manufacturer_name,ft.option_name AS original_fuel_type_name,et.option_name AS original_engine_type_name,ax.option_name AS original_axle_configuration_name,tt.option_name AS original_transmission_type_name,vc.option_name AS original_vehicle_class_name,cat.option_name AS original_vehicle_category_name,cu.full_name AS created_by_name,mu.full_name AS modified_by_name FROM public.mst_vehicles v JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id LEFT JOIN public.mst_vehicle_reference_options ft ON ft.company_id=v.company_id AND ft.option_id=v.original_fuel_type_id LEFT JOIN public.mst_vehicle_reference_options et ON et.company_id=v.company_id AND et.option_id=v.original_engine_type_id LEFT JOIN public.mst_vehicle_reference_options ax ON ax.company_id=v.company_id AND ax.option_id=v.original_axle_configuration_id LEFT JOIN public.mst_vehicle_reference_options tt ON tt.company_id=v.company_id AND tt.option_id=v.original_transmission_type_id LEFT JOIN public.mst_vehicle_reference_options vc ON vc.company_id=v.company_id AND vc.option_id=v.original_vehicle_class_id LEFT JOIN public.mst_vehicle_reference_options cat ON cat.company_id=v.company_id AND cat.option_id=v.original_vehicle_category_id LEFT JOIN public.user_master cu ON cu.user_id=v.created_by LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by";
  if(urlPath==="/api/vehicles"&&req.method==="GET"){
   const p=new URL(req.url,"http://localhost").searchParams,q=clean(p.get("q"),100),s=clean(p.get("status"),10);
   const r=await pool.query(vehicleSelect+" WHERE v.company_id=$1 AND ($2='' OR v.status=$2) AND ($3='' OR v.vehicle_code ILIKE '%'||$3||'%' OR v.registration_no ILIKE '%'||$3||'%' OR v.chassis_no ILIKE '%'||$3||'%' OR v.engine_no ILIKE '%'||$3||'%' OR m.manufacturer_name ILIKE '%'||$3||'%' OR v.model_name ILIKE '%'||$3||'%') ORDER BY v.vehicle_code DESC LIMIT 500",[companyId,["Active","Inactive"].includes(s)?s:"",q]);
   return sendJson(res,200,{success:true,vehicles:r.rows});
  }
  if(urlPath==="/api/vehicles"&&req.method==="POST"){
   const d=vehicleInput(await readBody(req)),maker=await pool.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'",[companyId,d.manufacturer_id]);
   if(!maker.rowCount)return deny(res,400,"SELECT AN ACTIVE MANUFACTURER");
   const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id],["VEHICLE_CATEGORY",d.original_vehicle_category_id]];
   for(const [type,id] of refs)if(id){const r=await pool.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[companyId,type,id]);if(!r.rowCount)return deny(res,400,"SELECT AN ACTIVE "+type.replace(/_/g," "));}
   const sql="INSERT INTO public.mst_vehicles(company_id,registration_no,chassis_no,engine_no,manufacturer_id,model_name,variant,manufacturing_year,manufacturing_plant,original_fuel_type_id,original_engine_type_id,engine_capacity_cc,engine_power_value,engine_power_unit,original_axle_configuration_id,original_axle_count,original_wheel_count,original_transmission_type_id,original_gvw_kg,original_payload_kg,original_vehicle_class_id,original_vehicle_category_id,registration_date,registering_authority,registration_state,rc_reference,homologation_reference,status,verification_status,verified_by,verified_at,created_by,modified_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,CASE WHEN $29='Verified' THEN $30 ELSE NULL END,CASE WHEN $29='Verified' THEN NOW() ELSE NULL END,$30,$30) RETURNING *";
   const vals=[companyId,d.registration_no,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.original_vehicle_category_id,d.registration_date,d.registering_authority,d.registration_state,d.rc_reference,d.homologation_reference,d.status,d.verification_status,actorId];
   const r=await pool.query(sql,vals);return sendJson(res,201,{success:true,vehicle:r.rows[0]});
  }
  const vm=urlPath.match(/^\/api\/vehicles\/([0-9a-f-]+)(?:\/(status|history))?$/i);
  if(vm&&req.method==="GET"&&vm[2]==="history"){
   const id=validUuid(vm[1]);
   const r=await pool.query("SELECT a.audit_id,a.field_name,a.old_value,a.new_value,a.change_reason,a.changed_at,a.changed_by,u.full_name AS changed_by_name FROM public.mst_vehicle_identity_audit a LEFT JOIN public.user_master u ON u.user_id=a.changed_by WHERE a.company_id=$1 AND a.vehicle_id=$2 ORDER BY a.changed_at DESC LIMIT 100",[companyId,id]);
   return sendJson(res,200,{success:true,history:r.rows});
  }
  if(vm&&req.method==="GET"&&!vm[2]){
   const id=validUuid(vm[1]),r=await pool.query(vehicleSelect+" WHERE v.company_id=$1 AND v.vehicle_id=$2",[companyId,id]);
   if(!r.rowCount)return deny(res,404,"VEHICLE NOT FOUND");return sendJson(res,200,{success:true,vehicle:r.rows[0]});
  }
  if(vm&&req.method==="PUT"&&!vm[2]){
   const id=validUuid(vm[1]),d=vehicleInput(await readBody(req)),client=await pool.connect();
   try{
    await client.query("BEGIN");
    const oldR=await client.query("SELECT * FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2 FOR UPDATE",[companyId,id]);
    if(!oldR.rowCount){await client.query("ROLLBACK");return deny(res,404,"VEHICLE NOT FOUND");}
    const old=oldR.rows[0];
    const maker=await client.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND (status='Active' OR manufacturer_id=$3)",[companyId,d.manufacturer_id,old.manufacturer_id]);
    if(!maker.rowCount){await client.query("ROLLBACK");return deny(res,400,"SELECT AN ACTIVE MANUFACTURER");}
    const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id],["VEHICLE_CATEGORY",d.original_vehicle_category_id]];
    for(const [type,rid] of refs)if(rid){const r=await client.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[companyId,type,rid]);if(!r.rowCount){await client.query("ROLLBACK");return deny(res,400,"SELECT AN ACTIVE "+type.replace(/_/g," "));}}
    const tracked=["registration_no","chassis_no","engine_no","manufacturer_id","model_name","variant","manufacturing_year","manufacturing_plant","original_fuel_type_id","original_engine_type_id","engine_capacity_cc","engine_power_value","engine_power_unit","original_axle_configuration_id","original_axle_count","original_wheel_count","original_transmission_type_id","original_gvw_kg","original_payload_kg","original_vehicle_class_id","original_vehicle_category_id","registration_date","registering_authority","registration_state","rc_reference","homologation_reference"];
    const changes=tracked.filter(k=>String(old[k]??"")!==String(d[k]??""));
    if(changes.length&&!d.change_reason){await client.query("ROLLBACK");return deny(res,400,"CHANGE REASON IS REQUIRED WHEN MODIFYING AN EXISTING IDENTITY OR LEGAL VALUE");}
    for(const k of changes)await client.query("INSERT INTO public.mst_vehicle_identity_audit(company_id,vehicle_id,field_name,old_value,new_value,change_reason,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[companyId,id,k,String(old[k]??""),String(d[k]??""),d.change_reason,actorId]);
    const sql="UPDATE public.mst_vehicles SET registration_no=$3,chassis_no=$4,engine_no=$5,manufacturer_id=$6,model_name=$7,variant=$8,manufacturing_year=$9,manufacturing_plant=$10,original_fuel_type_id=$11,original_engine_type_id=$12,engine_capacity_cc=$13,engine_power_value=$14,engine_power_unit=$15,original_axle_configuration_id=$16,original_axle_count=$17,original_wheel_count=$18,original_transmission_type_id=$19,original_gvw_kg=$20,original_payload_kg=$21,original_vehicle_class_id=$22,original_vehicle_category_id=$23,registration_date=$24,registering_authority=$25,registration_state=$26,rc_reference=$27,homologation_reference=$28,status=$29,verification_status=$30,verified_by=CASE WHEN $30='Verified' THEN $31 ELSE NULL END,verified_at=CASE WHEN $30='Verified' THEN NOW() ELSE NULL END,modified_at=NOW(),modified_by=$31 WHERE company_id=$1 AND vehicle_id=$2 RETURNING *";
    const vals=[companyId,id,d.registration_no,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.original_vehicle_category_id,d.registration_date,d.registering_authority,d.registration_state,d.rc_reference,d.homologation_reference,d.status,d.verification_status,actorId];
    const result=await client.query(sql,vals);
    await client.query("COMMIT");
    return sendJson(res,200,{success:true,vehicle:result.rows[0]});
   }catch(err){try{await client.query("ROLLBACK");}catch(_){}throw err;}
   finally{client.release();}
  }
  if(vm&&req.method==="PATCH"&&vm[2]){
   const id=validUuid(vm[1]),d=await readBody(req),s=clean(d.status,10);if(!["Active","Inactive"].includes(s))return deny(res,400,"INVALID VEHICLE STATUS");
   const r=await pool.query("UPDATE public.mst_vehicles SET status=$3,modified_at=NOW(),modified_by=$4 WHERE company_id=$1 AND vehicle_id=$2 RETURNING vehicle_id,vehicle_code,registration_no,status,modified_at,modified_by",[companyId,id,s,actorId]);
   if(!r.rowCount)return deny(res,404,"VEHICLE NOT FOUND");return sendJson(res,200,{success:true,vehicle:r.rows[0]});
  }
  return false;
 }catch(e){console.error("[GEN001 VEHICLE API]",req.method,urlPath,"code="+(e?.code||"N/A"),"constraint="+(e?.constraint||"N/A"),e?.message||e);const s=Number(e?.statusCode)||(e?.code==="23505"?409:500);return fail(res,s,dbError(e));}
};