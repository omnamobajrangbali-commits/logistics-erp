"use strict";
const {CUSTOMER,authorize,maskProfile,filterReadableFields,validateWritableFields,denied}=require("./security-guards");

// Customer Master phase 1: identity, search, legacy contact display and audit.
// All requests use the authenticated user's selected company, never a body company ID.
const fields = ["customer_name", "trade_name", "customer_group", "business_constitution", "nature_of_business", "contact_person", "mobile", "contact_phone", "designation", "email", "city", "state", "pincode", "company_email", "company_phone", "company_address", "pan", "gstin", "cin_llpin", "udyam_number", "tan_number", "epfo_registration_number", "esic_registration_number", "iec_number", "factory_licence_number", "shops_establishment_number", "trade_licence_number", "fssai_licence_number", "pollution_consent_number", "statutory_applicability"];
const labels = {customer_name:"Company name", trade_name:"Trade name", customer_group:"Customer group", business_constitution:"Company type", nature_of_business:"Nature of business", contact_person:"Contact person", mobile:"Contact number", contact_phone:"Contact phone", designation:"Designation", email:"Contact email", city:"City", state:"State", pincode:"PIN code", company_email:"Company email", company_phone:"Company contact number", company_address:"Company address", pan:"PAN", gstin:"GSTIN / VAT / CST", cin_llpin:"CIN / LLPIN", udyam_number:"MSME / Udyam", tan_number:"TAN", epfo_registration_number:"EPFO registration", esic_registration_number:"ESIC registration", iec_number:"IEC", factory_licence_number:"Factory licence", shops_establishment_number:"Shops & Establishment", trade_licence_number:"Trade licence", fssai_licence_number:"FSSAI licence", pollution_consent_number:"Pollution Control Board consent", statutory_applicability:"Statutory applicability"};
const clean = v => typeof v === "string" ? v.trim() || null : null;
const present = v => v !== null && v !== undefined && String(v).trim() !== "";

async function profile(db, cid, id, branchIds) {
    const result = await db.query("SELECT * FROM public.customer_master WHERE company_id=$1 AND customer_id=$2 AND branch_id=ANY($3::bigint[])", [cid,id,branchIds]);
    if (!result.rowCount) return null;
    const customer = result.rows[0];
    const [contacts, addresses, gst, rules] = await Promise.all([
        db.query("SELECT * FROM public.customer_contacts WHERE company_id=$1 AND customer_id=$2 AND is_active=TRUE ORDER BY contact_id", [cid,id]),
        db.query("SELECT * FROM public.customer_addresses WHERE company_id=$1 AND customer_id=$2 AND is_active=TRUE ORDER BY address_id", [cid,id]),
        db.query("SELECT * FROM public.customer_gst_registrations WHERE company_id=$1 AND customer_id=$2 AND is_active=TRUE ORDER BY gst_registration_id", [cid,id]),
        db.query("SELECT field_key,field_label,applicability_rule FROM public.customer_field_rules WHERE company_id=$1 AND is_active=TRUE AND include_in_completeness=TRUE ORDER BY display_order,rule_id", [cid])
    ]);
    // Phase 1 default: only basic identity fields. Conditional and cross-table rules are deferred.
    const configured = rules.rows.length > 0;
    const applicable = configured ? rules.rows.filter(r => fields.includes(r.field_key) && JSON.stringify(r.applicability_rule || {}) === '{}') : ["customer_name","business_constitution","nature_of_business"].map(k=>({field_key:k,field_label:labels[k]}));
    const pending = applicable.filter(r=>!present(customer[r.field_key]));
    return {customer, contacts:contacts.rows, addresses:addresses.rows, gstRegistrations:gst.rows,
        completeness:{scope:"BASIC_PROFILE_ONLY",total:applicable.length,completed:applicable.length-pending.length,percentage:applicable.length?Math.round(100*(applicable.length-pending.length)/applicable.length):null,pending:pending.map(r=>({key:r.field_key,label:r.field_label}))}};
}

async function accessibleBranchIds(db,cid,user) {
    if(user.is_super_admin) return (await db.query("SELECT branch_id FROM public.branch_master WHERE company_id=$1 AND is_active=TRUE",[cid])).rows.map(r=>String(r.branch_id));
    return (await db.query("SELECT branch_id FROM public.user_branch_access WHERE company_id=$1 AND user_id=$2 AND is_active=TRUE",[cid,user.user_id])).rows.map(r=>String(r.branch_id));
}

module.exports = async function customerApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}) {
    const cid = session.companyId;
    if (session.mode !== "admin" || !Number.isSafeInteger(cid) || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
    const branchIds=await accessibleBranchIds(pool,cid,user);
    if(!branchIds.length || !branchIds.includes(String(session.branchId))) return deny(res,403,"BRANCH ACCESS DENIED");
    if (req.method === "GET" && urlPath === "/api/customer-master") {
        const fp=await authorize(pool,user,cid,CUSTOMER,"VIEW");
        const q = (new URL(req.url,"http://localhost").searchParams.get("q") || "").trim().slice(0,150);
        // Only search fields the caller may read; never search hidden GST/PAN as an oracle.
        const searchColumns=[...new Set([...fields,"customer_code"])].filter(k=>k!=="statutory_applicability"&&fp[k]?.can_view);
        const predicates=searchColumns.map(k=>`strpos(lower(coalesce(${k},'')),lower($2))>0`);
        if(fp['gstRegistrations.gstin']?.can_view)predicates.push("EXISTS (SELECT 1 FROM public.customer_gst_registrations g WHERE g.company_id=$1 AND g.customer_id=customer_master.customer_id AND g.is_active=TRUE AND lower(g.gstin)=lower($2))");
        const order=fp.customer_name?.can_view?'customer_name,customer_id':'customer_id';
        const r=await pool.query(`SELECT customer_id,customer_code,customer_name,trade_name,customer_status,pan,gstin,cin_llpin FROM public.customer_master WHERE company_id=$1 AND branch_id=ANY($3::bigint[]) AND ($2='' OR ${predicates.join(' OR ')||'FALSE'}) ORDER BY ${order} LIMIT 100`,[cid,q,branchIds]);
        return sendJson(res,200,{success:true,customers:r.rows.map(r=>filterReadableFields(r,fp,['customer_id'])),limit:100});
    }
    const match = urlPath.match(/^\/api\/customer-master\/(\d+)$/);
    if (req.method === "GET" && match) {
        const fp=await authorize(pool,user,cid,CUSTOMER,"VIEW");
        const id=Number(match[1]);
        if (!Number.isSafeInteger(id)||id<1||id>2147483647) return deny(res,400,"INVALID CUSTOMER ID");
        const p=await profile(pool,cid,id,branchIds);
        return p?sendJson(res,200,{success:true,...maskProfile(p,fp)}):deny(res,404,"CUSTOMER NOT FOUND");
    }
    if (req.method !== "POST" || urlPath !== "/api/customer-master/save") return deny(res,404,"CUSTOMER API NOT FOUND");
    let d; try {d=await readBody(req);} catch {return deny(res,400,"INVALID REQUEST");}
    if (!d || typeof d!=="object" || Array.isArray(d)) return deny(res,400,"INVALID REQUEST");
    const id=d.customer_id==null?null:Number(d.customer_id);
    if(id!==null&&(!Number.isSafeInteger(id)||id<1||id>2147483647)) return deny(res,400,"INVALID CUSTOMER ID");
    // VIEW is required for this editor; CREATE and EDIT are separate permissions.
    await authorize(pool,user,cid,CUSTOMER,"VIEW");
    const fp=await authorize(pool,user,cid,CUSTOMER,id===null?"CREATE":"EDIT");
    for(const k of Object.keys(d))if(k!=="customer_id"&&!fields.includes(k))return deny(res,400,"UNKNOWN FIELD: "+k);
    const patch={};
    for(const k of fields) if(Object.prototype.hasOwnProperty.call(d,k)) {
        if (k === "statutory_applicability") {
            if (d[k] !== null && (typeof d[k] !== "object" || Array.isArray(d[k]))) return deny(res,400,"INVALID FIELD: "+k);
            patch[k] = d[k] && Object.fromEntries(Object.entries(d[k]).filter(([key,value]) => /^[a-z_]{2,60}$/.test(key) && typeof value === "boolean"));
            continue;
        }
        if(d[k]!==null&&typeof d[k]!=="string") return deny(res,400,"INVALID FIELD: "+k);
        patch[k]=clean(d[k]);
        if(patch[k]&&patch[k].length>250) return deny(res,400,"FIELD TOO LONG: "+k);
    }
    if(patch.pan) {patch.pan=patch.pan.toUpperCase();if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(patch.pan))return deny(res,400,"INVALID PAN FORMAT");}
    for (const k of ["gstin","cin_llpin","udyam_number","tan_number","epfo_registration_number","esic_registration_number","iec_number","factory_licence_number","shops_establishment_number","trade_licence_number","fssai_licence_number","pollution_consent_number"]) if (patch[k]) patch[k]=patch[k].toUpperCase();
    const db=await pool.connect();
    try {
        await db.query("BEGIN");
        // Serialize Customer Master saves within a company; existing enquiry API is not yet integrated.
        await db.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[62104,cid]);
        const old=id===null?null:(await db.query("SELECT * FROM public.customer_master WHERE company_id=$1 AND customer_id=$2 AND branch_id=ANY($3::bigint[]) FOR UPDATE",[cid,id,branchIds])).rows[0];
        if(id!==null&&!old){await db.query("ROLLBACK");return deny(res,404,"CUSTOMER NOT FOUND");}
        // A read-only field may be round-tripped by an older client if unchanged.
        // Hidden fields must be omitted; never let an empty input erase them.
        for(const k of Object.keys(patch)){
            if(fp[k]?.can_edit)continue;
            if(id!==null&&fp[k]?.can_view&&patch[k]===(old[k]??null)){delete patch[k];continue;}
            await db.query("ROLLBACK");return deny(res,403,"FIELD ACCESS DENIED: "+k);
        }
        const next={...old,...patch};
        if(!present(next.customer_name)){await db.query("ROLLBACK");return deny(res,400,"CUSTOMER NAME REQUIRED");}
        const dup=await db.query("SELECT customer_id FROM public.customer_master WHERE company_id=$1 AND ($2::int IS NULL OR customer_id<>$2) AND (lower(trim(customer_name))=lower(trim($3)) OR ($4::text IS NOT NULL AND upper(trim(pan))=$4) OR ($5::text IS NOT NULL AND upper(trim(cin_llpin))=$5) OR ($6::text IS NOT NULL AND upper(trim(gstin))=$6)) LIMIT 1",[cid,id,next.customer_name,next.pan||null,next.cin_llpin||null,next.gstin||null]);
        if(dup.rowCount){await db.query("ROLLBACK");return deny(res,409,"POSSIBLE DUPLICATE CUSTOMER");}
        const vals=fields.map(k=>next[k]??null);
        const insertColumns=fields.join(",");
        const insertPlaceholders=fields.map((_,i)=>"$"+(i+2)).join(",");
        const insertUserParam="$"+(fields.length+2);
        const updateAssignments=fields.map((k,i)=>k+"=$"+(i+3)).join(",");
        const updateUserParam="$"+(fields.length+3);
        let saved;
        if(id===null){
            saved=(await db.query(
                `INSERT INTO public.customer_master(company_id,branch_id,created_branch_id,${insertColumns},creation_source,created_by,updated_by,updated_at)
                 VALUES ($1,$2,$2,${insertPlaceholders.replace(/\$(\d+)/g,(_,n)=>'
            )).rows[0];
        }else{
            saved=(await db.query(
                `UPDATE public.customer_master SET ${updateAssignments},updated_by=${updateUserParam},updated_at=NOW()
                 WHERE company_id=$1 AND customer_id=$2 RETURNING *`,
                [cid,id,...vals,user.user_id]
            )).rows[0];
        }
        for(const k of fields){
            const before=old?.[k]??null, after=saved[k]??null;
            if(before===after)continue;
            await db.query(`INSERT INTO public.customer_audit_log(company_id,customer_id,action_type,table_name,record_id,field_name,old_value,new_value,source_module,changed_by) VALUES ($1,$2,$3,'customer_master',$4,$5,$6::jsonb,$7::jsonb,'CUSTOMER_MASTER',$8)`,[cid,saved.customer_id,id===null?'CREATE':'UPDATE',String(saved.customer_id),k,JSON.stringify(before),JSON.stringify(after),user.user_id]);
        }
        const p=await profile(db,cid,saved.customer_id,branchIds);
        await db.query("COMMIT");
        return sendJson(res,id===null?201:200,{success:true,...maskProfile(p,fp)});
    } catch(e){
        try{await db.query("ROLLBACK");}catch{}
        if(e.code==='23505')return deny(res,409,"DUPLICATE CUSTOMER");
        console.error("CUSTOMER SAVE FAILED",e.code||e.message);
        return deny(res,500,"CUSTOMER SAVE FAILED");
    }finally{db.release();}
};
+(Number(n)+1))},'CUSTOMER_MASTER',${insertUserParam.replace(/\$(\d+)/g,(_,n)=>'
            )).rows[0];
        }else{
            saved=(await db.query(
                `UPDATE public.customer_master SET ${updateAssignments},updated_by=${updateUserParam},updated_at=NOW()
                 WHERE company_id=$1 AND customer_id=$2 RETURNING *`,
                [cid,id,...vals,user.user_id]
            )).rows[0];
        }
        for(const k of fields){
            const before=old?.[k]??null, after=saved[k]??null;
            if(before===after)continue;
            await db.query(`INSERT INTO public.customer_audit_log(company_id,customer_id,action_type,table_name,record_id,field_name,old_value,new_value,source_module,changed_by) VALUES ($1,$2,$3,'customer_master',$4,$5,$6::jsonb,$7::jsonb,'CUSTOMER_MASTER',$8)`,[cid,saved.customer_id,id===null?'CREATE':'UPDATE',String(saved.customer_id),k,JSON.stringify(before),JSON.stringify(after),user.user_id]);
        }
        const p=await profile(db,cid,saved.customer_id);
        await db.query("COMMIT");
        return sendJson(res,id===null?201:200,{success:true,...maskProfile(p,fp)});
    } catch(e){
        try{await db.query("ROLLBACK");}catch{}
        if(e.code==='23505')return deny(res,409,"DUPLICATE CUSTOMER");
        console.error("CUSTOMER SAVE FAILED",e.code||e.message);
        return deny(res,500,"CUSTOMER SAVE FAILED");
    }finally{db.release();}
};
+(Number(n)+1))},${insertUserParam.replace(/\$(\d+)/g,(_,n)=>'
            )).rows[0];
        }else{
            saved=(await db.query(
                `UPDATE public.customer_master SET ${updateAssignments},updated_by=${updateUserParam},updated_at=NOW()
                 WHERE company_id=$1 AND customer_id=$2 RETURNING *`,
                [cid,id,...vals,user.user_id]
            )).rows[0];
        }
        for(const k of fields){
            const before=old?.[k]??null, after=saved[k]??null;
            if(before===after)continue;
            await db.query(`INSERT INTO public.customer_audit_log(company_id,customer_id,action_type,table_name,record_id,field_name,old_value,new_value,source_module,changed_by) VALUES ($1,$2,$3,'customer_master',$4,$5,$6::jsonb,$7::jsonb,'CUSTOMER_MASTER',$8)`,[cid,saved.customer_id,id===null?'CREATE':'UPDATE',String(saved.customer_id),k,JSON.stringify(before),JSON.stringify(after),user.user_id]);
        }
        const p=await profile(db,cid,saved.customer_id);
        await db.query("COMMIT");
        return sendJson(res,id===null?201:200,{success:true,...maskProfile(p,fp)});
    } catch(e){
        try{await db.query("ROLLBACK");}catch{}
        if(e.code==='23505')return deny(res,409,"DUPLICATE CUSTOMER");
        console.error("CUSTOMER SAVE FAILED",e.code||e.message);
        return deny(res,500,"CUSTOMER SAVE FAILED");
    }finally{db.release();}
};
+(Number(n)+1))},NOW()) RETURNING *`,
                [cid,session.branchId,...vals,user.user_id]
            )).rows[0];
        }else{
            saved=(await db.query(
                `UPDATE public.customer_master SET ${updateAssignments},updated_by=${updateUserParam},updated_at=NOW()
                 WHERE company_id=$1 AND customer_id=$2 RETURNING *`,
                [cid,id,...vals,user.user_id]
            )).rows[0];
        }
        for(const k of fields){
            const before=old?.[k]??null, after=saved[k]??null;
            if(before===after)continue;
            await db.query(`INSERT INTO public.customer_audit_log(company_id,customer_id,action_type,table_name,record_id,field_name,old_value,new_value,source_module,changed_by) VALUES ($1,$2,$3,'customer_master',$4,$5,$6::jsonb,$7::jsonb,'CUSTOMER_MASTER',$8)`,[cid,saved.customer_id,id===null?'CREATE':'UPDATE',String(saved.customer_id),k,JSON.stringify(before),JSON.stringify(after),user.user_id]);
        }
        const p=await profile(db,cid,saved.customer_id);
        await db.query("COMMIT");
        return sendJson(res,id===null?201:200,{success:true,...maskProfile(p,fp)});
    } catch(e){
        try{await db.query("ROLLBACK");}catch{}
        if(e.code==='23505')return deny(res,409,"DUPLICATE CUSTOMER");
        console.error("CUSTOMER SAVE FAILED",e.code||e.message);
        return deny(res,500,"CUSTOMER SAVE FAILED");
    }finally{db.release();}
};
