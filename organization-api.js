"use strict";

module.exports = async function organizationApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny}) {
    if (session.mode !== "admin" || !user.is_super_admin) {
        return deny(res,403,"ADMINISTRATION ACCESS DENIED");
    }
    const getCompanyId = value => {
        const id=Number(value);
        return Number.isSafeInteger(id)&&id>0&&id<=2147483647?id:null;
    };
    const read = async () => {
        try { const body=await readBody(req); return body&&typeof body==="object"&&!Array.isArray(body)?body:null; }
        catch { return null; }
    };
    const companyIdFrom = d => getCompanyId(d?.companyId ?? new URL(req.url,"http://localhost").searchParams.get("companyId"));

    if(req.method==="GET" && urlPath==="/api/admin/organization/companies") {
        const r=await pool.query("SELECT company_id,company_legal_name,trade_display_name FROM public.company_master ORDER BY company_legal_name");
        return sendJson(res,200,{success:true,companies:r.rows});
    }
    if(req.method==="GET" && urlPath==="/api/admin/organization/data") {
        const cid=companyIdFrom();
        if(!cid)return deny(res,400,"SELECT A VALID COMPANY");
        const [types,nodes,people,users]=await Promise.all([
            pool.query("SELECT node_type_id::text,type_code,type_label,code_prefix,is_active FROM public.organization_node_types WHERE company_id=$1 ORDER BY type_label",[cid]),
            pool.query(`SELECT n.node_id::text,n.node_type_id::text,n.parent_node_id::text,n.node_name,n.node_code,n.description,n.is_active,t.type_code,t.type_label,t.code_prefix
                FROM public.organization_nodes n JOIN public.organization_node_types t ON t.company_id=n.company_id AND t.node_type_id=n.node_type_id
                WHERE n.company_id=$1 ORDER BY n.node_name`,[cid]),
            pool.query(`SELECT p.employee_id::text,p.employee_code,p.full_name,p.linked_user_id::text,p.is_active,
                a.assignment_id::text,a.node_id::text,a.manager_employee_id::text,a.effective_from::text,a.effective_to::text,
                n.node_name AS assigned_node_name,n.node_code AS assigned_node_code,m.full_name AS manager_name
                FROM public.organization_people p
                LEFT JOIN LATERAL (SELECT * FROM public.organization_employee_assignments x
                    WHERE x.company_id=p.company_id AND x.employee_id=p.employee_id AND x.is_active=TRUE AND x.effective_to IS NULL
                    ORDER BY x.effective_from DESC LIMIT 1) a ON TRUE
                LEFT JOIN public.organization_nodes n ON n.company_id=p.company_id AND n.node_id=a.node_id
                LEFT JOIN public.organization_people m ON m.company_id=p.company_id AND m.employee_id=a.manager_employee_id
                WHERE p.company_id=$1 ORDER BY p.full_name`,[cid]),
            pool.query("SELECT u.user_id::text,u.full_name,u.username FROM public.user_master u JOIN public.user_company_access a ON a.user_id=u.user_id AND a.company_id=$1 AND a.is_active=TRUE WHERE u.is_active=TRUE ORDER BY u.full_name",[cid])
        ]);
        return sendJson(res,200,{success:true,types:types.rows,nodes:nodes.rows,people:people.rows,users:users.rows});
    }
    if(req.method!=="POST")return deny(res,405,"METHOD NOT ALLOWED");
    const d=await read();
    if(!d)return deny(res,400,"INVALID REQUEST");
    const cid=companyIdFrom(d);
    if(!cid)return deny(res,400,"SELECT A VALID COMPANY");

    if(urlPath==="/api/admin/organization/types") {
        const label=typeof d.label==="string"?d.label.trim():"";
        const prefix=typeof d.prefix==="string"?d.prefix.trim().toUpperCase():"";
        const code=typeof d.code==="string"?d.code.trim().toUpperCase():"";
        const typeCode=code||("CUSTOM_"+label.toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_|_$/g,"").slice(0,30));
        if(!label||label.length>100||!/^[A-Z][A-Z0-9_]{1,39}$/.test(typeCode)||!/^[A-Z0-9]{2,10}$/.test(prefix))
            return deny(res,400,"ENTER A VALID TYPE NAME AND CODE PREFIX");
        try {
            const r=await pool.query(`INSERT INTO public.organization_node_types(company_id,type_code,type_label,code_prefix)
                VALUES($1,$2,$3,$4) RETURNING node_type_id::text,type_code,type_label,code_prefix,is_active`,[cid,typeCode,label,prefix]);
            return sendJson(res,201,{success:true,type:r.rows[0]});
        } catch(err) {
            if(err.code==="23505")return deny(res,409,"TYPE CODE OR PREFIX ALREADY EXISTS FOR THIS COMPANY");
            throw err;
        }
    }
    if(urlPath==="/api/admin/organization/nodes") {
        const nodeId=d.nodeId?String(d.nodeId):null;
        const typeId=String(d.typeId||"");
        const parentId=d.parentId?String(d.parentId):null;
        const name=typeof d.name==="string"?d.name.trim():"";
        let code=typeof d.code==="string"?d.code.trim().toUpperCase():"";
        const description=typeof d.description==="string"?d.description.trim():"";
        if(!/^[1-9]\d{0,18}$/.test(typeId)||!name||name.length>150||description.length>500||
            (parentId&&!/^[1-9]\d{0,18}$/.test(parentId))||
            (nodeId&&!/^[1-9]\d{0,18}$/.test(nodeId)))return deny(res,400,"INVALID NODE DETAILS");
        const type=await pool.query("SELECT code_prefix FROM public.organization_node_types WHERE company_id=$1 AND node_type_id=$2 AND is_active=TRUE",[cid,typeId]);
        if(!type.rowCount)return deny(res,400,"SELECT AN ACTIVE NODE TYPE");
        if(!code){
            const n=await pool.query("SELECT COALESCE(MAX(NULLIF(regexp_replace(node_code,'^[A-Z0-9]+-',''),'')::bigint),0)+1 AS next_no FROM public.organization_nodes WHERE company_id=$1 AND node_code LIKE $2",[cid,type.rows[0].code_prefix+"-%"]);
            code=type.rows[0].code_prefix+"-"+String(n.rows[0].next_no).padStart(4,"0");
        }
        if(!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code))return deny(res,400,"ENTER A VALID NODE CODE");
        if(parentId===nodeId)return deny(res,400,"A NODE CANNOT BE ITS OWN PARENT");
        if(parentId){
            const parent=await pool.query("SELECT node_id FROM public.organization_nodes WHERE company_id=$1 AND node_id=$2 AND is_active=TRUE",[cid,parentId]);
            if(!parent.rowCount)return deny(res,400,"SELECT A VALID ACTIVE PARENT");
            if(nodeId){
                const cycle=await pool.query(`WITH RECURSIVE descendants AS (
                    SELECT node_id FROM public.organization_nodes WHERE company_id=$1 AND parent_node_id=$2
                    UNION ALL SELECT n.node_id FROM public.organization_nodes n JOIN descendants d ON n.parent_node_id=d.node_id WHERE n.company_id=$1
                ) SELECT 1 FROM descendants WHERE node_id=$3 LIMIT 1`,[cid,nodeId,parentId]);
                if(cycle.rowCount)return deny(res,400,"THIS PARENT WOULD CREATE A HIERARCHY LOOP");
            }
        }
        try {
            let r;
            if(nodeId){
                r=await pool.query(`UPDATE public.organization_nodes SET node_type_id=$1,parent_node_id=$2,node_name=$3,node_code=$4,description=$5,updated_at=NOW()
                    WHERE company_id=$6 AND node_id=$7 RETURNING node_id::text`,[typeId,parentId,name,code,description||null,cid,nodeId]);
            } else {
                r=await pool.query(`INSERT INTO public.organization_nodes(company_id,node_type_id,parent_node_id,node_name,node_code,description,created_by)
                    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING node_id::text`,[cid,typeId,parentId,name,code,description||null,user.user_id]);
            }
            if(!r.rowCount)return deny(res,404,"ORGANIZATION NODE NOT FOUND");
            return sendJson(res,200,{success:true,nodeId:r.rows[0].node_id,message:nodeId?"NODE UPDATED":"NODE SAVED"});
        } catch(err) {
            if(err.code==="23505")return deny(res,409,"NODE CODE ALREADY EXISTS IN THIS COMPANY");
            if(err.code==="23503")return deny(res,409,"PARENT OR TYPE IS IN USE / NOT FOUND");
            throw err;
        }
    }
    if(urlPath==="/api/admin/organization/nodes/status") {
        if(!/^[1-9]\d{0,18}$/.test(String(d.nodeId||""))||typeof d.isActive!=="boolean")return deny(res,400,"INVALID STATUS REQUEST");
        const r=await pool.query("UPDATE public.organization_nodes SET is_active=$1,updated_at=NOW() WHERE company_id=$2 AND node_id=$3 RETURNING node_id",[d.isActive,cid,d.nodeId]);
        if(!r.rowCount)return deny(res,404,"NODE NOT FOUND");
        return sendJson(res,200,{success:true});
    }
    if(urlPath==="/api/admin/organization/nodes/delete") {
        if(!/^[1-9]\d{0,18}$/.test(String(d.nodeId||"")))return deny(res,400,"INVALID NODE");
        try{
            const r=await pool.query("DELETE FROM public.organization_nodes WHERE company_id=$1 AND node_id=$2 RETURNING node_id",[cid,d.nodeId]);
            if(!r.rowCount)return deny(res,404,"NODE NOT FOUND");
            return sendJson(res,200,{success:true});
        }catch(err){
            if(err.code==="23503")return deny(res,409,"THIS NODE HAS CHILD NODES OR EMPLOYEE ASSIGNMENTS. MOVE THEM FIRST.");
            throw err;
        }
    }
    if(urlPath==="/api/admin/organization/people") {
        const employeeId=d.employeeId?String(d.employeeId):null;
        const name=typeof d.fullName==="string"?d.fullName.trim():"";
        const code=typeof d.employeeCode==="string"?d.employeeCode.trim().toUpperCase():"";
        const linkedUserId=d.linkedUserId?String(d.linkedUserId):null;
        const nodeId=d.nodeId?String(d.nodeId):null;
        const managerId=d.managerEmployeeId?String(d.managerEmployeeId):null;
        if(!name||name.length>150||!code||!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)||
            (employeeId&&!/^[1-9]\d{0,18}$/.test(employeeId))||
            (linkedUserId&&!/^[1-9]\d{0,18}$/.test(linkedUserId))||
            (nodeId&&!/^[1-9]\d{0,18}$/.test(nodeId))||
            (managerId&&!/^[1-9]\d{0,18}$/.test(managerId)))return deny(res,400,"ENTER VALID EMPLOYEE DETAILS");
        const client=await pool.connect();
        try{
            await client.query("BEGIN");
            let r;
            if(employeeId){
                r=await client.query(`UPDATE public.organization_people SET employee_code=$1,full_name=$2,linked_user_id=$3,updated_at=NOW()
                    WHERE company_id=$4 AND employee_id=$5 RETURNING employee_id::text`,[code,name,linkedUserId,cid,employeeId]);
            }else{
                r=await client.query(`INSERT INTO public.organization_people(company_id,employee_code,full_name,linked_user_id)
                    VALUES($1,$2,$3,$4) RETURNING employee_id::text`,[cid,code,name,linkedUserId]);
            }
            if(!r.rowCount){await client.query("ROLLBACK");return deny(res,404,"EMPLOYEE NOT FOUND");}
            const savedId=r.rows[0].employee_id;
            if(nodeId){
                const validNode=await client.query("SELECT node_id FROM public.organization_nodes WHERE company_id=$1 AND node_id=$2 AND is_active=TRUE",[cid,nodeId]);
                if(!validNode.rowCount){await client.query("ROLLBACK");return deny(res,400,"SELECT AN ACTIVE ORGANIZATION NODE");}
                if(managerId){
                    const validManager=await client.query("SELECT employee_id FROM public.organization_people WHERE company_id=$1 AND employee_id=$2 AND is_active=TRUE",[cid,managerId]);
                    if(!validManager.rowCount){await client.query("ROLLBACK");return deny(res,400,"SELECT AN ACTIVE REPORTING MANAGER");}
                }
                if(managerId===savedId){await client.query("ROLLBACK");return deny(res,400,"EMPLOYEE CANNOT REPORT TO THEMSELVES");}
                if(managerId){
                    const loop=await client.query(`WITH RECURSIVE reporting_chain AS (
                        SELECT employee_id,manager_employee_id FROM public.organization_employee_assignments
                        WHERE company_id=$1 AND employee_id=$2 AND is_active=TRUE AND effective_to IS NULL
                        UNION ALL
                        SELECT a.employee_id,a.manager_employee_id FROM public.organization_employee_assignments a
                        JOIN reporting_chain r ON a.employee_id=r.manager_employee_id
                        WHERE a.company_id=$1 AND a.is_active=TRUE AND a.effective_to IS NULL
                    ) SELECT 1 FROM reporting_chain WHERE employee_id=$3 LIMIT 1`,[cid,managerId,savedId]);
                    if(loop.rowCount){await client.query("ROLLBACK");return deny(res,400,"THIS REPORTING MANAGER WOULD CREATE A REPORTING LOOP");}
                }
                await client.query("UPDATE public.organization_employee_assignments SET is_active=FALSE,effective_to=CURRENT_DATE WHERE company_id=$1 AND employee_id=$2 AND is_active=TRUE AND effective_to IS NULL",[cid,savedId]);
                await client.query(`INSERT INTO public.organization_employee_assignments(company_id,employee_id,node_id,manager_employee_id)
                    VALUES($1,$2,$3,$4)`,[cid,savedId,nodeId,managerId]);
            }
            await client.query("COMMIT");
            return sendJson(res,200,{success:true,employeeId:savedId,message:employeeId?"EMPLOYEE UPDATED":"EMPLOYEE SAVED"});
        }catch(err){
            await client.query("ROLLBACK").catch(()=>{});
            if(err.code==="23505")return deny(res,409,"EMPLOYEE CODE ALREADY EXISTS");
            if(err.code==="23503")return deny(res,400,"CHECK THE SELECTED POSITION OR REPORTING MANAGER");
            throw err;
        }finally{client.release();}
    }
    if(urlPath==="/api/admin/organization/people/status") {
        if(!/^[1-9]\d{0,18}$/.test(String(d.employeeId||""))||typeof d.isActive!=="boolean")return deny(res,400,"INVALID EMPLOYEE STATUS");
        const client=await pool.connect();
        try{
            await client.query("BEGIN");
            const r=await client.query("UPDATE public.organization_people SET is_active=$1,updated_at=NOW() WHERE company_id=$2 AND employee_id=$3 RETURNING employee_id",[d.isActive,cid,d.employeeId]);
            if(!r.rowCount){await client.query("ROLLBACK");return deny(res,404,"EMPLOYEE NOT FOUND");}
            if(!d.isActive)await client.query("UPDATE public.organization_employee_assignments SET is_active=FALSE,effective_to=COALESCE(effective_to,CURRENT_DATE) WHERE company_id=$1 AND employee_id=$2 AND is_active=TRUE",[cid,d.employeeId]);
            await client.query("COMMIT");
            return sendJson(res,200,{success:true});
        }catch(err){await client.query("ROLLBACK").catch(()=>{});throw err;}
        finally{client.release();}
    }
    return deny(res,404,"ORGANIZATION API NOT FOUND");
};
