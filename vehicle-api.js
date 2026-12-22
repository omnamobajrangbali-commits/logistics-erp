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
    const registration_no = clean(body.registration_no, 40).toUpperCase();
    const chassis_no = clean(body.chassis_no, 80).toUpperCase();
    const engine_no = clean(body.engine_no, 80).toUpperCase();
    const manufacturer_id = validUuid(body.manufacturer_id);
    const model_name = clean(body.model_name, 120);
    const variant = clean(body.variant, 120) || null;
    const vehicle_colour = clean(body.vehicle_colour, 60) || null;
    const manufacturing_year = Number(body.manufacturing_year);
    const status = clean(body.status || "Active", 10);
    if (!registration_no || !chassis_no || !engine_no || !model_name) {
        throw Object.assign(new Error("REGISTRATION, CHASSIS, ENGINE AND MODEL DETAILS ARE REQUIRED"), { statusCode: 400 });
    }
    if (!Number.isInteger(manufacturing_year) || manufacturing_year < 1900 || manufacturing_year > new Date().getFullYear() + 1) {
        throw Object.assign(new Error("ENTER A VALID MANUFACTURING YEAR"), { statusCode: 400 });
    }
    if (!["Active", "Inactive"].includes(status)) {
        throw Object.assign(new Error("INVALID VEHICLE STATUS"), { statusCode: 400 });
    }
    return { registration_no, chassis_no, engine_no, manufacturer_id, model_name, variant, manufacturing_year, vehicle_colour, status };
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
            const q = clean(params.get("q"), 100);
            const status = clean(params.get("status"), 10);
            const result = await pool.query(
                `SELECT v.vehicle_id, v.vehicle_code, v.registration_no, v.chassis_no, v.engine_no,
                        v.manufacturer_id, m.manufacturer_code, m.manufacturer_name,
                        v.model_name, v.variant, v.manufacturing_year, v.vehicle_colour, v.status,
                        v.created_at, v.created_by, cu.full_name AS created_by_name,
                        v.modified_at, v.modified_by, mu.full_name AS modified_by_name
                 FROM public.mst_vehicles v
                 JOIN public.mst_vehicle_manufacturers m
                   ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
                 LEFT JOIN public.user_master cu ON cu.user_id=v.created_by
                 LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by
                 WHERE v.company_id=$1
                   AND ($2='' OR v.status=$2)
                   AND ($3='' OR v.vehicle_code ILIKE '%'||$3||'%' OR v.registration_no ILIKE '%'||$3||'%'
                        OR v.chassis_no ILIKE '%'||$3||'%' OR v.engine_no ILIKE '%'||$3||'%'
                        OR m.manufacturer_name ILIKE '%'||$3||'%' OR v.model_name ILIKE '%'||$3||'%')
                 ORDER BY v.vehicle_code DESC LIMIT 500`,
                [companyId, ["Active", "Inactive"].includes(status) ? status : "", q]
            );
            return sendJson(res, 200, { success: true, vehicles: result.rows });
        }
        if (urlPath === "/api/vehicles" && req.method === "POST") {
            const d = vehicleInput(await readBody(req));
            const maker = await pool.query(
                "SELECT manufacturer_id FROM public.mst_vehicle_manufacturers WHERE company_id=$1 AND manufacturer_id=$2 AND status='Active'",
                [companyId, d.manufacturer_id]
            );
            if (!maker.rowCount) return deny(res, 400, "SELECT AN ACTIVE MANUFACTURER");
            const result = await pool.query(
                `INSERT INTO public.mst_vehicles
                    (company_id, registration_no, chassis_no, engine_no, manufacturer_id, model_name,
                     variant, manufacturing_year, vehicle_colour, status, created_by, modified_by)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
                 RETURNING vehicle_id, vehicle_code, registration_no, chassis_no, engine_no, manufacturer_id,
                           model_name, variant, manufacturing_year, vehicle_colour, status,
                           created_at, created_by, modified_at, modified_by`,
                [companyId, d.registration_no, d.chassis_no, d.engine_no, d.manufacturer_id, d.model_name,
                    d.variant, d.manufacturing_year, d.vehicle_colour, d.status, actorId]
            );
            return sendJson(res, 201, { success: true, vehicle: result.rows[0] });
        }
        const vehicleMatch = urlPath.match(/^\/api\/vehicles\/([0-9a-f-]+)(?:\/(status))?$/i);
        if (vehicleMatch && req.method === "GET" && !vehicleMatch[2]) {
            const id = validUuid(vehicleMatch[1]);
            const result = await pool.query(
                `SELECT v.*, m.manufacturer_code, m.manufacturer_name,
                        cu.full_name AS created_by_name, mu.full_name AS modified_by_name
                 FROM public.mst_vehicles v
                 JOIN public.mst_vehicle_manufacturers m
                   ON m.company_id=v.company_id AND m.manufacturer_id=v.manufacturer_id
                 LEFT JOIN public.user_master cu ON cu.user_id=v.created_by
                 LEFT JOIN public.user_master mu ON mu.user_id=v.modified_by
                 WHERE v.company_id=$1 AND v.vehicle_id=$2`,
                [companyId, id]
            );
            if (!result.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
            return sendJson(res, 200, { success: true, vehicle: result.rows[0] });
        }
        if (vehicleMatch && req.method === "PUT" && !vehicleMatch[2]) {
            const id = validUuid(vehicleMatch[1]);
            const d = vehicleInput(await readBody(req));
            const old = await pool.query(
                "SELECT manufacturer_id FROM public.mst_vehicles WHERE company_id=$1 AND vehicle_id=$2",
                [companyId, id]
            );
            if (!old.rowCount) return deny(res, 404, "VEHICLE NOT FOUND");
            const maker = await pool.query(
                `SELECT manufacturer_id FROM public.mst_vehicle_manufacturers
                 WHERE company_id=$1 AND manufacturer_id=$2 AND (status='Active' OR manufacturer_id=$3)`,
                [companyId, d.manufacturer_id, old.rows[0].manufacturer_id]
            );
            if (!maker.rowCount) return deny(res, 400, "SELECT AN ACTIVE MANUFACTURER");
            const result = await pool.query(
                `UPDATE public.mst_vehicles
                 SET registration_no=$3, chassis_no=$4, engine_no=$5, manufacturer_id=$6,
                     model_name=$7, variant=$8, manufacturing_year=$9, vehicle_colour=$10,
                     status=$11, modified_at=NOW(), modified_by=$12
                 WHERE company_id=$1 AND vehicle_id=$2
                 RETURNING vehicle_id, vehicle_code, registration_no, chassis_no, engine_no, manufacturer_id,
                           model_name, variant, manufacturing_year, vehicle_colour, status,
                           created_at, created_by, modified_at, modified_by`,
                [companyId, id, d.registration_no, d.chassis_no, d.engine_no, d.manufacturer_id, d.model_name,
                    d.variant, d.manufacturing_year, d.vehicle_colour, d.status, actorId]
            );
            return sendJson(res, 200, { success: true, vehicle: result.rows[0] });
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
