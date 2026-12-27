"use strict";
const crypto=require("node:crypto");
let schemaReady=null;
async function ensureSchema(pool){
 if(!schemaReady)schemaReady=(async()=>{
  await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_master(
   department_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
   department_code VARCHAR(40) NOT NULL, department_name VARCHAR(160) NOT NULL,
   description TEXT NOT NULL DEFAULT '', department_head_name VARCHAR(180),
   status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
   remarks TEXT NOT NULL DEFAULT '', created_by BIGINT, updated_by BIGINT,
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   UNIQUE(company_id,department_code))`);
  await pool.query("CREATE INDEX IF NOT EXISTS idx_erp_department_company_name ON public.erp_department_master(company_id,LOWER(department_name))");
 })().catch(e=>{schemaReady=null;throw e;});
 return schemaReady;
}
function clean(v,max=500){return String(v??"").trim().slice(0,max);}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId}=ctx;
 const cid=await resolveAuthorizedCompanyId(req,user,session);
 if(!cid)return deny(res,403,"SELECT AN AUTHORISED COMPANY FIRST");
 try{
  await ensureSchema(pool);
  if(req.method==="GET"){
   const q=new URL(req.url,"http://localhost").searchParams;
   const search=clean(q.get("q"),160), status=clean(q.get("status"),12).toUpperCase();
   const r=await pool.query(`SELECT department_id,department_code,department_name,description,department_head_name,status,remarks,created_at,updated_at
    FROM public.erp_department_master WHERE company_id=$1
    AND ($2='' OR department_code ILIKE '%'||$2||'%' OR department_name ILIKE '%'||$2||'%' OR COALESCE(department_head_name,'') ILIKE '%'||$2||'%')
    AND ($3='' OR status=$3) ORDER BY department_code`,[cid,search,status]);
   return sendJson(res,200,{success:true,rows:r.rows});
  }
  if(req.method==="POST"){
   const body=await readBody(req,2*1024*1024);
   if(urlPath.endsWith("/import")){
    const rows=Array.isArray(body.rows)?body.rows:[];
    if(!rows.length||rows.length>1000)return deny(res,400,"IMPORT 1 TO 1000 ROWS");
    let inserted=0,updated=0,errors=[];
    for(let i=0;i<rows.length;i++){
     const x=rows[i],code=clean(x.department_code||x.code,40).toUpperCase(),name=clean(x.department_name||x.name,160);
     if(!code||!name){errors.push({row:i+2,message:"Department Code and Name required"});continue;}
     const r=await pool.query(`INSERT INTO public.erp_department_master(company_id,department_code,department_name,description,department_head_name,status,remarks,created_by,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)
      ON CONFLICT(company_id,department_code) DO UPDATE SET department_name=EXCLUDED.department_name,description=EXCLUDED.description,department_head_name=EXCLUDED.department_head_name,status=EXCLUDED.status,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=NOW()
      RETURNING (xmax=0) AS inserted`,[cid,code,name,clean(x.description,1000),clean(x.department_head_name||x.department_head,180)||null,clean(x.status,12).toUpperCase()==="INACTIVE"?"INACTIVE":"ACTIVE",clean(x.remarks,1000),user?.user_id||null]);
     if(r.rows[0].inserted)inserted++;else updated++;
    }
    return sendJson(res,200,{success:true,inserted,updated,errors});
   }
   const code=clean(body.department_code,40).toUpperCase(),name=clean(body.department_name,160);
   if(!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code))return deny(res,400,"Department Code: use 2–40 letters, numbers, dot, underscore or hyphen");
   if(!name)return deny(res,400,"Department Name is required");
   const r=await pool.query(`INSERT INTO public.erp_department_master(company_id,department_code,department_name,description,department_head_name,status,remarks,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)
    ON CONFLICT(company_id,department_code) DO UPDATE SET department_name=EXCLUDED.department_name,description=EXCLUDED.description,department_head_name=EXCLUDED.department_head_name,status=EXCLUDED.status,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=NOW()
    RETURNING department_id,department_code,department_name,description,department_head_name,status,remarks,created_at,updated_at`,
    [cid,code,name,clean(body.description,1000),clean(body.department_head_name,180)||null,body.status==="INACTIVE"?"INACTIVE":"ACTIVE",clean(body.remarks,1000),user?.user_id||null]);
   return sendJson(res,200,{success:true,row:r.rows[0]});
  }
  if(req.method==="DELETE"){
   const id=Number(new URL(req.url,"http://localhost").searchParams.get("id"));
   if(!Number.isSafeInteger(id)||id<1)return deny(res,400,"INVALID DEPARTMENT ID");
   const r=await pool.query("UPDATE public.erp_department_master SET status='INACTIVE',updated_at=NOW(),updated_by=$3 WHERE company_id=$1 AND department_id=$2 RETURNING department_id",[cid,id,user?.user_id||null]);
   if(!r.rowCount)return deny(res,404,"DEPARTMENT NOT FOUND");
   return sendJson(res,200,{success:true});
  }
  return deny(res,405,"METHOD NOT ALLOWED");
 }catch(e){if(e.code==="23505")return deny(res,409,"Department Code already exists");console.error("DEPARTMENT MASTER API:",e);return deny(res,500,"DEPARTMENT MASTER REQUEST FAILED");}
}
module.exports={handle};
