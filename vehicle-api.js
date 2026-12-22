"use strict";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function clean(value, max = 120) {
    return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}
function validUuid(value) {
    const id = String(value || "").trim();
    if (!UUID_RE.test(id)) throw Object.assign(new Error("INVALID RECORD ID"), { statusCode: 400 });
    return id;
}
function fail(res, status, message) {
    return res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ success: false, message }));
}
function dbError(err) {
    if (err?.code === "23505") {
        const c = String(err.constraint || "");
        if (c.includes("manufacturer")) return "MANUFACTURER NAME OR CODE ALREADY EXISTS";
        if (c.includes("registration")) return "REGISTRATION NUMBER ALREADY EXISTS";
        if (c.includes("chassis")) return "CHASSIS NUMBER ALREADY EXISTS";
        if (c.includes("engine")) return "ENGINE NUMBER ALREADY EXISTS";
        return "A DUPLICATE RECORD ALREADY EXISTS";
    }
    if (err?.code === "23503") return "SELECTED MANUFACTURER OR USER REFERENCE IS INVALID";
    if (err?.code === "23514") return "ONE OR MORE VALUES ARE OUTSIDE THE ALLOWED RANGE";
    return err?.message || "DATABASE REQUEST FAILED";
}
function vehicleInput(body) {
    const d = {
        registration_no: clean(body.registration_no,40).toUpperCase(),
        chassis_no: clean(body.chassis_no,80).toUpperCase(),
        engine_no: clean(body.engine_no,80).toUpperCase(),
        manufacturer_id: validUuid(body.manufacturer_id),
        model_name: clean(body.model_name,120),
        variant: clean(body.variant,120)||null,
        manufacturing_year: Number(body.manufacturing_year),
        manufacturing_plant: clean(body.manufacturing_plant,160)||null,
        original_fuel_type_id: body.original_fuel_type_id ? validUuid(body.original_fuel_type_id) : null,
        original_engine_type_id: body.original_engine_type_id ? validUuid(body.original_engine_type_id) : null,
        engine_capacity_cc: body.engine_capacity_cc===""||body.engine_capacity_cc==null?null:Number(body.engine_capacity_cc),
        engine_power_value: body.engine_power_value===""||body.engine_power_value==null?null:Number(body.engine_power_value),
        engine_power_unit: clean(body.engine_power_unit,12)||null,
        original_axle_configuration_id: body.original_axle_configuration_id ? validUuid(body.original_axle_configuration_id) : null,
        original_axle_count: body.original_axle_count===""||body.original_axle_count==null?null:Number(body.original_axle_count),
        original_wheel_count: body.original_wheel_count===""||body.original_wheel_count==null?null:Number(body.original_wheel_count),
        original_transmission_type_id: body.original_transmission_type_id ? validUuid(body.original_transmission_type_id) : null,
        original_gvw_kg: body.original_gvw_kg===""||body.original_gvw_kg==null?null:Number(body.original_gvw_kg),
        original_payload_kg: body.original_payload_kg===""||body.original_payload_kg==null?null:Number(body.original_payload_kg),
        original_vehicle_class_id: body.original_vehicle_class_id ? validUuid(body.original_vehicle_class_id) : null,
        registration_date: body.registration_date||null,
        registering_authority: clean(body.registering_authority,160)||null,
        registration_state: clean(body.registration_state,100)||null,
        rc_reference: clean(body.rc_reference,120)||null,
        homologation_reference: clean(body.homologation_reference,120)||null,
        status: clean(body.status||"Active",10),
        verification_status: clean(body.verification_status||"Pending",20),
        change_reason: clean(body.change_reason,500)||null
    };
    if(!d.registration_no||!d.chassis_no||!d.engine_no||!d.model_name)
        throw Object.assign(new Error("REGISTRATION, CHASSIS, ENGINE, MODEL AND MANUFACTURER ARE REQUIRED"),{statusCode:400});
    if(!Number.isInteger(d.manufacturing_year)||d.manufacturing_year<1900||d.manufacturing_year>new Date().getFullYear()+1)
        throw Object.assign(new Error("ENTER A VALID MANUFACTURING YEAR"),{statusCode:400});
    for(const k of ["engine_capacity_cc","engine_power_value","original_axle_count","original_wheel_count","original_gvw_kg","original_payload_kg"])
        if(d[k]!==null&&(!Number.isFinite(d[k])||d[k]<0)) throw Object.assign(new Error("TECHNICAL VALUES MUST BE ZERO OR POSITIVE NUMBERS"),{statusCode:400});
    if(d.original_axle_count!==null&&!Number.isInteger(d.original_axle_count)) throw Object.assign(new Error("AXLE COUNT MUST BE A WHOLE NUMBER"),{statusCode:400});
    if(d.original_wheel_count!==null&&!Number.isInteger(d.original_wheel_count)) throw Object.assign(new Error("WHEEL COUNT MUST BE A WHOLE NUMBER"),{statusCode:400});
    if(d.registration_date&&!/^\d{4}-\d{2}-\d{2}$/.test(d.registration_date)) throw Object.assign(new Error("INVALID REGISTRATION DATE"),{statusCode:400});
    if(!["Active","Inactive"].includes(d.status)) throw Object.assign(new Error("INVALID VEHICLE STATUS"),{statusCode:400});
    if(!["Pending","Verified","Rejected"].includes(d.verification_status)) throw Object.assign(new Error("INVALID VERIFICATION STATUS"),{statusCode:400});
    return d;
}
function manufacturerInput(body) {
    const manufacturer_name = clean(body.manufacturer_name, 120);
    const status = clean(body.status || "Active", 10);
    if (!manufacturer_name) throw Object.assign(new Error("MANUFACTURER NAME IS REQUIRED"), { statusCode: 400 });
    if (!["Active", "Inactive"].includes(status)) throw Object.assign(new Error("INVALID MANUFACTURER STATUS"), { statusCode: 400 });
    return { manufacturer_name, status };
}

module.exports = async function vehicleApi({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
    try {
        const companyId = Number(session?.companyId);
        if (session?.mode !== "admin" || !Number.isSafeInteger(companyId) || companyId < 1 || !await hasCompanyAccess(user, companyId)) {
            return deny(res, 403, "COMPANY ACCESS DENIED");
        }
        const actorId = Number(user?.user_id);
        if (!Number.isSafeInteger(actorId) || actorId < 1) return deny(res, 401, "VALID ERP USER SESSION REQUIRED");

        // Searchable, company-scoped reference options used by Vehicle Core Identity.
        if (urlPath === "/api/vehicle-reference-options" && req.method === "GET") {
            const params = new URL(req.url, "http://localhost").searchParams;
            const type = clean(params.get("type"), 40).toUpperCase();
            const q = clean(params.get("q"), 100);
            const allowed = ["FUEL_TYPE","ENGINE_TYPE","AXLE_CONFIGURATION","TRANSMISSION_TYPE","VEHICLE_CLASS"];
            if (!allowed.includes(type)) return deny(res, 400, "INVALID REFERENCE TYPE");
            const result = await pool.query(
                `SELECT option_id, option_type, option_code, option_name, status
                 FROM public.mst_vehicle_reference_options
                 WHERE company_id=$1 AND option_type=$2 AND status='Active'
                   AND ($3='' OR option_name ILIKE '%' || $3 || '%')
                 ORDER BY option_name LIMIT 200`, [companyId, type, q]
            );
            return sendJson(res, 200, { success:true, options:result.rows });
        }
        if (urlPath === "/api/vehicle-reference-options" && req.method === "POST") {
            const d = await readBody(req);
            const type = clean(d.option_type, 40).toUpperCase();
            const name = clean(d.option_name, 120);
            const allowed = ["FUEL_TYPE","ENGINE_TYPE","AXLE_CONFIGURATION","TRANSMISSION_TYPE","VEHICLE_CLASS"];
            if (!allowed.includes(type) || !name) return deny(res, 400, "VALID REFERENCE TYPE AND NAME REQUIRED");
            const code = type.slice(0,3) + "-" + name.toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,16);
            const result = await pool.query(
                `INSERT INTO public.mst_vehicle_reference_options
                    (company_id, option_type, option_code, option_name, created_by, modified_by)
                 VALUES ($1,$2,$3,$4,$5,$5)
                 RETURNING option_id, option_type, option_code, option_name, status`,
                [companyId,type,code,name,actorId]
            );
            return sendJson(res, 201, {success:true, option:result.rows[0]});
        }

        // Manufacturer Register
        if (urlPath === "/api/vehicle-manufacturers" && req.method === "GET") {
            const params = new URL(req.url, "http://localhost").searchParams;
            const q = clean(params.get("q"), 100);
            const includeInactive = params.get("includeInactive") === "true";
            const result = await pool.query(
                `SELECT manufacturer_id, manufacturer_code, manufacturer_name, status,
                        created_at, created_by, modified_at, modified_by
                 FROM public.mst_vehicle_manufacturers
                 WHERE company_id=$1
                   AND ($2::boolean OR status='Active')
                   AND ($3='' OR manufacturer_name ILIKE '%' || $3 || '%')
                 ORDER BY manufacturer_code DESC LIMIT 500`,
                [companyId, includeInactive, q]
            );
            return sendJson(res, 200, { success: true, manufacturers: result.rows });
        }
        if (urlPath === "/api/vehicle-manufacturers" && req.method === "POST") {
            const d = manufacturerInput(await readBody(req));
            const result = await pool.query(
                `INSERT INTO public.mst_vehicle_manufacturers
                    (company_id, manufacturer_name, status, created_by, modified_by)
                 VALUES ($1,$2,$3,$4,$4)
                 RETURNING manufacturer_id, manufacturer_code, manufacturer_name, status,
                           created_at, created_by, modified_at, modified_by`,
                [companyId, d.manufacturer_name, d.status, actorId]
            );
            return sendJson(res, 201, { success: true, manufacturer: result.rows[0] });
        }
        const manufacturerMatch = urlPath.match(/^\/api\/vehicle-manufacturers\/([0-9a-f-]+)(?:\/(status))?$/i);
        if (manufacturerMatch && req.method === "PUT" && !manufacturerMatch[2]) {
            const id = validUuid(manufacturerMatch[1]);
            const d = manufacturerInput(await readBody(req));
            const result = await pool.query(
                `UPDATE public.mst_vehicle_manufacturers
                 SET manufacturer_name=$3, status=$4, modified_at=NOW(), modified_by=$5
                 WHERE company_id=$1 AND manufacturer_id=$2
                 RETURNING manufacturer_id, manufacturer_code, manufacturer_name, status,
                           created_at, created_by, modified_at, modified_by`,
                [companyId, id, d.manufacturer_name, d.status, actorId]
            );
            if (!result.rowCount) return deny(res, 404, "MANUFACTURER NOT FOUND");
            return sendJson(res, 200, { success: true, manufacturer: result.rows[0] });
        }
        if (manufacturerMatch && req.method === "PATCH" && manufacturerMatch[2]) {
            const id = validUuid(manufacturerMatch[1]);
            const d = await readBody(req);
            const nextStatus = clean(d.status, 10);
            if (!["Active", "Inactive"].includes(nextStatus)) return deny(res, 400, "INVALID MANUFACTURER STATUS");
            const result = await pool.query(
                `UPDATE public.mst_vehicle_manufacturers
                 SET status=$3, modified_at=NOW(), modified_by=$4
                 WHERE company_id=$1 AND manufacturer_id=$2
                 RETURNING manufacturer_id, manufacturer_code, manufacturer_name, status`,
                [companyId, id, nextStatus, actorId]
            );
            if (!result.rowCount) return deny(res, 404, "MANUFACTURER NOT FOUND");
            return sendJson(res, 200, { success: true, manufacturer: result.rows[0] });
        }

        // Vehicle Register
        if (urlPath === "/api/vehicles" && req.method === "GET") {
            const params = new URL(req.url, "http://localhost").searchParams;
            const q = clean(params.get("q"),100), status = clean(params.get("status"),10);
            const result = await pool.query(
                \`SELECT v.*, m.manufacturer_code, m.manufacturer_name,
                    ft.option_name AS original_fuel_type_name, et.option_name AS original_engine_type_name,
                    ax.option_name AS original_axle_configuration_name, tt.option_name AS original_transmission_type_name,
                    vc.option_name AS original_vehicle_class_name,
                    cu.full_name AS created_by_name, mu.full_name AS modified_by_name
                 FROM public.mst_vehicles v
                 JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
                 LEFT JOIN public.mst_vehicle_reference_options ft ON ft.option_id=v.original_fuel_type_id
                 LEFT JOIN public.mst_vehicle_reference_options et ON et.option_id=v.original_engine_type_id
                 LEFT JOIN public.mst_vehicle_reference_options ax ON ax.option_id=v.original_axle_configuration_id
                 LEFT JOIN public.mst_vehicle_reference_options tt ON tt.option_id=v.original_transmission_type_id
                 LEFT JOIN public.mst_vehicle_reference_options vc ON vc.option_id=v.original_vehicle_class_id
                 LEFT JOIN public.user_master cu ON cu.user_id=v.created_by
                 LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by
                 WHERE v.company_id=$1 AND ($2='' OR v.status=$2)
                   AND ($3='' OR v.vehicle_code ILIKE '%'||$3||'%' OR v.registration_no ILIKE '%'||$3||'%'
                    OR v.chassis_no ILIKE '%'||$3||'%' OR v.engine_no ILIKE '%'||$3||'%'
                    OR m.manufacturer_name ILIKE '%'||$3||'%' OR v.model_name ILIKE '%'||$3||'%')
                 ORDER BY v.vehicle_code DESC LIMIT 500\`,
                [companyId,["Active","Inactive"].includes(status)?status:"",q]
            );
            return sendJson(res,200,{success:true,vehicles:result.rows});
        }
        if (urlPath === "/api/vehicles" && req.method === "POST") {
            const d=vehicleInput(await readBody(req));
            const maker=await pool.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'",[companyId,d.manufacturer_id]);
            if(!maker.rowCount)return deny(res,400,"SELECT AN ACTIVE MANUFACTURER");
            const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id]];
            for(const [type,id] of refs){if(id){const r=await pool.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[companyId,type,id]);if(!r.rowCount)return deny(res,400,"SELECT AN ACTIVE "+type.replace(/_/g," "));}}
            const result=await pool.query(
                \`INSERT INTO public.mst_vehicles
                (company_id,registration_no,chassis_no,engine_no,manufacturer_id,model_name,variant,manufacturing_year,
                 manufacturing_plant,original_fuel_type_id,original_engine_type_id,engine_capacity_cc,engine_power_value,engine_power_unit,
                 original_axle_configuration_id,original_axle_count,original_wheel_count,original_transmission_type_id,
                 original_gvw_kg,original_payload_kg,original_vehicle_class_id,registration_date,registering_authority,
                 registration_state,rc_reference,homologation_reference,status,verification_status,verified_by,verified_at,created_by,modified_by)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,
                 CASE WHEN $28='Verified' THEN $29 ELSE NULL END,CASE WHEN $28='Verified' THEN NOW() ELSE NULL END,$29,$29)
                RETURNING *\`,
                [companyId,d.registration_no,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,
                 d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,
                 d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,
                 d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.registration_date,d.registering_authority,
                 d.registration_state,d.rc_reference,d.homologation_reference,d.status,d.verification_status,actorId]
            );
            return sendJson(res,201,{success:true,vehicle:result.rows[0]});
        }
        const vehicleMatch = urlPath.match(/^\/api\/vehicles\/([0-9a-f-]+)(?:\/(status))?$/i);
        if (vehicleMatch && req.method === "GET" && !vehicleMatch[2]) {
            const id=validUuid(vehicleMatch[1]);
            const result=await pool.query(
                \`SELECT v.*,m.manufacturer_code,m.manufacturer_name,
                    ft.option_name AS original_fuel_type_name,et.option_name AS original_engine_type_name,
                    ax.option_name AS original_axle_configuration_name,tt.option_name AS original_transmission_type_name,
                    vc.option_name AS original_vehicle_class_name,
                    cu.full_name AS created_by_name,mu.full_name AS modified_by_name
                 FROM public.mst_vehicles v
                 JOIN public.mst_vehicle_manufacturers m ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
                 LEFT JOIN public.mst_vehicle_reference_options ft ON ft.option_id=v.original_fuel_type_id
                 LEFT JOIN public.mst_vehicle_reference_op        if (vehicleMatch && req.method === "PUT" && !vehicleMatch[2]) {
            const id=validUuid(vehicleMatch[1]),d=vehicleInput(await readBody(req));
            const oldResult=await pool.query("SELECT * FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2",[companyId,id]);
            if(!oldResult.rowCount)return deny(res,404,"VEHICLE NOT FOUND");
            const old=oldResult.rows[0];
            const maker=await pool.query("SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND (status='Active' OR manufacturer_id=$3)",[companyId,d.manufacturer_id,old.manufacturer_id]);
            if(!maker.rowCount)return deny(res,400,"SELECT AN ACTIVE MANUFACTURER");
            const refs=[["FUEL_TYPE",d.original_fuel_type_id],["ENGINE_TYPE",d.original_engine_type_id],["AXLE_CONFIGURATION",d.original_axle_configuration_id],["TRANSMISSION_TYPE",d.original_transmission_type_id],["VEHICLE_CLASS",d.original_vehicle_class_id]];
            for(const [type,rid] of refs){if(rid){const r=await pool.query("SELECT option_id FROM public.mst_vehicle_reference_options WHERE company_id=$1 AND option_type=$2 AND option_id=$3 AND status='Active'",[companyId,type,rid]);if(!r.rowCount)return deny(res,400,"SELECT AN ACTIVE "+type.replace(/_/g," "));}}
            const tracked=["registration_no","chassis_no","engine_no","manufacturer_id","model_name","variant","manufacturing_year","manufacturing_plant","original_fuel_type_id","original_engine_type_id","engine_capacity_cc","engine_power_value","engine_power_unit","original_axle_configuration_id","original_axle_count","original_wheel_count","original_transmission_type_id","original_gvw_kg","original_payload_kg","original_vehicle_class_id","registration_date","registering_authority","registration_state","rc_reference","homologation_reference"];
            const changes=tracked.filter(k=>String(old[k]??"")!==String(d[k]??""));
            if(changes.length&&!d.change_reason)return deny(res,400,"CHANGE REASON IS REQUIRED WHEN MODIFYING AN EXISTING IDENTITY OR LEGAL VALUE");
            for(const k of changes){await pool.query(
                \`INSERT INTO public.mst_vehicle_identity_audit(company_id,vehicle_id,field_name,old_value,new_value,change_reason,changed_by)
                 VALUES($1,$2,$3,$4,$5,$6,$7)\`,
                [companyId,id,k,String(old[k]??""),String(d[k]??""),d.change_reason,actorId]);}
            const result=await pool.query(
                \`UPDATE public.mst_vehicles SET
                 registration_no=$3,chassis_no=$4,engine_no=$5,manufacturer_id=$6,model_name=$7,variant=$8,manufacturing_year=$9,
                 manufacturing_plant=$10,original_fuel_type_id=$11,original_engine_type_id=$12,engine_capacity_cc=$13,
                 engine_power_value=$14,engine_power_unit=$15,original_axle_configuration_id=$16,original_axle_count=$17,
                 original_wheel_count=$18,original_transmission_type_id=$19,original_gvw_kg=$20,original_payload_kg=$21,
                 original_vehicle_class_id=$22,registration_date=$23,registering_authority=$24,registration_state=$25,
                 rc_reference=$26,homologation_reference=$27,status=$28,verification_status=$29,
                 verified_by=CASE WHEN $29='Verified' THEN $30 ELSE NULL END,
                 verified_at=CASE WHEN $29='Verified' THEN NOW() ELSE NULL END,modified_at=NOW(),modified_by=$30
                 WHERE company_id=$1 AND vehicle_id=$2 RETURNING *\`,
                [companyId,id,d.registration_no,d.chassis_no,d.engine_no,d.manufacturer_id,d.model_name,d.variant,d.manufacturing_year,
                 d.manufacturing_plant,d.original_fuel_type_id,d.original_engine_type_id,d.engine_capacity_cc,d.engine_power_value,d.engine_power_unit,
                 d.original_axle_configuration_id,d.original_axle_count,d.original_wheel_count,d.original_transmission_type_id,
                 d.original_gvw_kg,d.original_payload_kg,d.original_vehicle_class_id,d.registration_date,d.registering_authority,
                 d.registration_state,d.rc_reference,d.homologation_reference,d.status,d.verification_status,actorId]);
            return sendJson(res,200,{success:true,vehicle:result.rows[0]});
        }
        if (vehicleMatch && req.method === "PATCH" && vehicleMatch[2]) {
            const id = validUuid(vehicleMatch[1]);
            const d = await readBody(req);
            const nextStatus = clean(d.status, 10);
            if (!["Active", "Inactive"].includes(nextStatus)) return deny(res, 400, "INVALID VEHICLE STATUS");
            const result = await pool.query(
                `UPDATE public.mst_vehicles
                 SET status=$3, modified_at=NOW(), modified_by=$4
                 WHERE company_id=$1 AND vehicle_id=$2
                 RETURNING vehicle_id, vehicle_code, registration_no, status, modified_at, modified_by`,
                [companyId, id, nextStatus, actorId]
            );
            if (!result.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
            return sendJson(res, 200, { success: true, vehicle: result.rows[0] });
        }
        return false;
    } catch (err) {
        const statusCode = Number(err?.statusCode) || (err?.code === "23505" ? 409 : 500);
        return fail(res, statusCode, dbError(err));
    }
};
