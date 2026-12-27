"use strict";
const ExcelJS=require("exceljs");
let schemaReady=null;
async function ensureSchema(pool){
 if(!schemaReady)schemaReady=(async()=>{
  await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_master(
   department_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
   department_code VARCHAR(40) NOT NULL, department_name VARCHAR(160) NOT NULL,
   description TEXT NOT NULL DEFAULT '', department_head_employee_id BIGINT,
   department_head_name VARCHAR(180), status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
   remarks TEXT NOT NULL DEFAULT '', created_by BIGINT, updated_by BIGINT,
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   UNIQUE(company_id,department_code))`);
  await pool.query("ALTER TABLE public.erp_department_master ADD COLUMN IF NOT EXISTS department_head_employee_id BIGINT");
  await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_department_pending_values(pending_id BIGSERIAL PRIMARY KEY,company_id BIGINT NOT NULL,field_key VARCHAR(40) NOT NULL,field_value VARCHAR(1000) NOT NULL,created_by VARCHAR(120),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(company_id,field_key,field_value))`);
  await pool.query("CREATE INDEX IF NOT EXISTS idx_erp_department_company_name ON public.erp_department_master(company_id,LOWER(department_name))");
 })().catch(e=>{schemaReady=null;throw e;});
 return schemaReady;
}
const clean=(v,max=500)=>String(v??"").trim().slice(0,max);
const columns=["department_code","department_name","description","department_head_name","status","remarks"];
function workbookRows(rows){return rows.map(r=>columns.map(k=>r[k]??""));}
async function sendWorkbook(res,name,rows){
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet("Departments");
 ws.columns=columns.map(k=>({header:k, key:k, width:Math.max(18,k.length+3)}));
 rows.forEach(r=>ws.addRow(Object.fromEntries(columns.map(k=>[k,r[k]??""]))));
 ws.getRow(1).font={bold:true,color:{argb:"FFFFFFFF"}};ws.getRow(1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF1D4ED8"}};
 ws.views=[{state:"frozen",ySplit:1}];ws.autoFilter={from:"A1",to:"F1"};
 const buffer=await wb.xlsx.writeBuffer();
 res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":'attachment; filename="'+name+'"',"Content-Length":buffer.length});
 res.end(Buffer.from(buffer));
}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId}=ctx;
 const cid=await resolveAuthorizedCompanyId(req,user,session);
 if(!cid)return deny(res,403,"SELECT AN AUTHORISED COMPANY FIRST");
 try{
  await ensureSchema(pool);
  if(req.method==="GET"){
   if(urlPath.endsWith("/pending-values")){const d=await pool.query("SELECT field_key,field_value FROM public.erp_department_pending_values WHERE company_id=$1 ORDER BY field_value",[cid]);return sendJson(res,200,{success:true,rows:d.rows});}
   const q=new URL(req.url,"http://localhost").searchParams;
   if(q.get("format")==="xlsx"){
    const data=await pool.query("SELECT department_code,department_name,description,department_head_name,status,remarks FROM public.erp_department_master WHERE company_id=$1 ORDER BY department_code",[cid]);
    return await sendWorkbook(res,"Department_Register.xlsx",data.rows);
   }
   if(q.get("format")==="template"){
    return await sendWorkbook(res,"Department_Master_Template.xlsx",[{department_code:"ACC",department_name:"Accounts",description:"Accounting and bookkeeping",department_head_name:"",status:"ACTIVE",remarks:""}]);
   }
   if(q.get("options")==="employees"){
    const d=await pool.query("SELECT employee_id,employee_code,employee_name,department,designation FROM public.employees WHERE company_id=$1 AND COALESCE(status,'Active') NOT ILIKE 'inactive' ORDER BY employee_name",[cid]);
    return sendJson(res,200,{success:true,employees:d.rows});
   }
   const search=clean(q.get("q"),160),status=clean(q.get("status"),12).toUpperCase();
   const r=await pool.query(`SELECT department_id,department_code,department_name,description,department_head_employee_id,department_head_name,status,remarks,created_at,updated_at
    FROM public.erp_department_master WHERE company_id=$1 AND ($2='' OR department_code ILIKE '%'||$2||'%' OR department_name ILIKE '%'||$2||'%' OR COALESCE(department_head_name,'') ILIKE '%'||$2||'%')
    AND ($3='' OR status=$3) ORDER BY department_code`,[cid,search,status]);
   return sendJson(res,200,{success:true,rows:r.rows});
  }
  if(req.method==="POST"){
   const body=await readBody(req,10*1024*1024);
   if(urlPath.endsWith("/pending-values")){const field=clean(body.field_key,40),value=clean(body.field_value,1000);if(!["department_code","department_name","description","department_head_name"].includes(field)||!value)return deny(res,400,"INVALID PENDING VALUE");await pool.query("INSERT INTO public.erp_department_pending_values(company_id,field_key,field_value,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,field_key,field_value) DO NOTHING",[cid,field,value,String(user?.user_id||"")]);return sendJson(res,200,{success:true});}
   if(urlPath.endsWith("/import")){
    let rows=Array.isArray(body.rows)?body.rows:[];
    if(body.workbookBase64){
     const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(body.workbookBase64,"base64"));
     const ws=wb.worksheets[0];if(!ws)return deny(res,400,"Excel workbook has no worksheet");
     const headers=[];ws.getRow(1).eachCell((cell,col)=>headers[col]=clean(cell.value,80).toLowerCase().replace(/\s+/g,"_"));
     rows=[];ws.eachRow((row,n)=>{if(n===1)return;const x={};headers.forEach((h,col)=>{if(h)x[h]=row.getCell(col).text;});if(Object.values(x).some(v=>clean(v)))rows.push(x);});
    }
    if(!rows.length||rows.length>1000)return deny(res,400,"IMPORT 1 TO 1000 ROWS");
    let inserted=0,updated=0,errors=[];
    for(let i=0;i<rows.length;i++){
     const x=rows[i],code=clean(x.department_code||x.code,40).toUpperCase(),name=clean(x.department_name||x.name,160);
     if(!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code)||!name){errors.push({row:i+2,message:"Valid Department Code and Name required"});continue;}
     const r=await pool.query(`INSERT INTO public.erp_department_master(company_id,department_code,department_name,description,department_head_name,status,remarks,created_by,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)
      ON CONFLICT(company_id,department_code) DO UPDATE SET department_name=EXCLUDED.department_name,description=EXCLUDED.description,department_head_name=EXCLUDED.department_head_name,status=EXCLUDED.status,remarks=EXCLUDED.remarks,updated_by=EXCLUDED.updated_by,updated_at=NOW()
      RETURNING (xmax=0) AS inserted`,[cid,code,name,clean(x.description,1000),clean(x.department_head_name||x.department_head,180)||null,clean(x.status,12).toUpperCase()==="INACTIVE"?"INACTIVE":"ACTIVE",clean(x.remarks,1000),user?.user_id||null]);
     if(r.rows[0].inserted)inserted++;else updated++;
    }
    return sendJson(res,200,{success:true,inserted,updated,errors});
   }
   if(urlPath.endsWith("/bulk-delete")){
    const rawIds=Array.isArray(body.ids)?body.ids:[];
    const ids=[...new Set(rawIds.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))];
    if(!ids.length)return deny(res,400,"Select at least one department to delete");
    if(ids.length>500)return deny(res,400,"Maximum 500 departments can be deleted at once");
    const del=await pool.query("DELETE FROM public.erp_department_master WHERE company_id=$1 AND department_id=ANY($2::bigint[]) RETURNING department_id,department_code",[cid,ids]);
    return sendJson(res,200,{success:true,deletedCount:del.rowCount,deletedCodes:del.rows.map(x=>x.department_code),skipped:[],message:`Deleted ${del.rowCount} department(s).`});
   }
   const code=clean(body.department_code,40).toUpperCase(),name=clean(body.department_name,160),headId=Number(body.department_head_employee_id)||null;
   if(!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code))return deny(res,400,"Department Code: use 2–40 letters, numbers, dot, underscore or hyphen");
   if(!name)return deny(res,400,"Department Name is required");
   if(headId){
    const h=await pool.query("SELECT employee_name FROM public.employees WHERE company_id=$1 AND employee_id=$2 LIMIT 1",[cid,headId]);
    if(!h.rowCount)return deny(res,400,"Selected Department Head is not an employee in this company");
    body.department_head_name=h.rows[0].employee_name;
   }
   const values=[code,name,clean(body.description,1000),headId,clean(body.department_head_name,180)||null,body.status==="INACTIVE"?"INACTIVE":"ACTIVE",clean(body.remarks,1000),user?.user_id||null,cid];
   let r;
   if(Number(body.department_id)>0){
    r=await pool.query(`UPDATE public.erp_department_master SET department_code=$1,department_name=$2,description=$3,department_head_employee_id=$4,department_head_name=$5,status=$6,remarks=$7,updated_by=$8,updated_at=NOW() WHERE company_id=$9 AND department_id=$10 RETURNING department_id,department_code,department_name,description,department_head_employee_id,department_head_name,status,remarks,created_at,updated_at`,[...values,Number(body.department_id)]);
    if(!r.rowCount)return deny(res,404,"DEPARTMENT NOT FOUND");
   }else{
    r=await pool.query(`INSERT INTO public.erp_department_master(department_code,department_name,description,department_head_employee_id,department_head_name,status,remarks,created_by,updated_by,company_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,$9)
     RETURNING department_id,department_code,department_name,description,department_head_employee_id,department_head_name,status,remarks,created_at,updated_at`,values);
   }
   return sendJson(res,200,{success:true,row:r.rows[0]});
  }
  if(req.method==="DELETE"){
   const sp=new URL(req.url,"http://localhost").searchParams;
   const id=Number(sp.get("id"));
   const hard=sp.get("hard")==="1";
   if(!Number.isSafeInteger(id)||id<1)return deny(res,400,"INVALID DEPARTMENT ID");
   if(hard){
    const d=await pool.query("DELETE FROM public.erp_department_master WHERE company_id=$1 AND department_id=$2 RETURNING department_id,department_code",[cid,id]);
    if(!d.rowCount)return deny(res,404,"DEPARTMENT NOT FOUND");
    return sendJson(res,200,{success:true,deletedCount:1,deletedCode:d.rows[0].department_code});
   }
   const r=await pool.query("UPDATE public.erp_department_master SET status='INACTIVE',updated_at=NOW(),updated_by=$3 WHERE company_id=$1 AND department_id=$2 RETURNING department_id",[cid,id,user?.user_id||null]);
   if(!r.rowCount)return deny(res,404,"DEPARTMENT NOT FOUND");
   return sendJson(res,200,{success:true});
  }
  return deny(res,405,"METHOD NOT ALLOWED");
 }catch(e){if(e.code==="23505")return deny(res,409,"Department Code already exists");console.error("DEPARTMENT MASTER API:",e);return deny(res,500,"DEPARTMENT MASTER REQUEST FAILED");}
}
module.exports={handle};
