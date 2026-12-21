"use strict";
let schemaReady=false;
async function ensureSchema(pool){
 if(schemaReady)return;
 await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_budget_plans(
  plan_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  financial_year VARCHAR(9) NOT NULL, period_from DATE NOT NULL, period_to DATE NOT NULL,
  plan_name VARCHAR(160) NOT NULL DEFAULT 'Sales Lead Budget', status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  plan_data JSONB NOT NULL DEFAULT '{}'::jsonb, created_by BIGINT, updated_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by BIGINT, approved_at TIMESTAMPTZ,
  CONSTRAINT ck_erp_budget_plan_status CHECK(status IN ('DRAFT','APPROVED'))
 )`);
 await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_erp_budget_plan_scope_fy
 ON public.erp_budget_plans(company_id,branch_id,financial_year)`);
 schemaReady=true;
}
function validFinancialYear(fy){return /^20\d{2}-\d{2}$/.test(fy)&&Number(fy.slice(5))===(Number(fy.slice(0,4))+1)%100;}
module.exports=async function budgetApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 if(!urlPath.startsWith("/api/budget/"))return false;
 try{
  const cid=Number(session?.companyId||0),bid=Number(session?.branchId||0);
  if(session?.mode!=="admin"||!Number.isSafeInteger(cid)||cid<1||!Number.isSafeInteger(bid)||bid<1||!await hasCompanyAccess(user,cid))return deny(res,403,"SELECT AN AUTHORISED COMPANY AND BRANCH");
  await ensureSchema(pool);

  // Read-only link to the existing company-level Lead Source Master.
  if(req.method==="GET"&&urlPath==="/api/budget/lead-sources"){
   const r=await pool.query(`SELECT source_id,source_code,source_name,status
    FROM public.lead_sources WHERE company_id=$1 AND status='Active'
    ORDER BY LOWER(source_name) ASC,source_id ASC`,[cid]);
   return sendJson(res,200,{success:true,sources:r.rows});
  }

  if(req.method==="GET"&&urlPath==="/api/budget/plan"){
   const fy=new URL(req.url,"http://localhost").searchParams.get("fy")||"";
   if(!validFinancialYear(fy))return deny(res,400,"INVALID FINANCIAL YEAR");
   const r=await pool.query("SELECT * FROM public.erp_budget_plans WHERE company_id=$1 AND branch_id=$2 AND financial_year=$3",[cid,bid,fy]);
   return sendJson(res,200,{success:true,plan:r.rows[0]||null,actualsConnected:false});
  }
  if(req.method==="POST"&&urlPath==="/api/budget/plan"){
   const d=await readBody(req),fy=String(d.financialYear||"").trim();
   if(!validFinancialYear(fy))return deny(res,400,"INVALID FINANCIAL YEAR");
   const from=String(d.periodFrom||""),to=String(d.periodTo||"");
   const fyStart=fy.slice(0,4)+"-04-01",fyEnd=String(Number(fy.slice(0,4))+1)+"-03-31";
   if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to||from<fyStart||to>fyEnd)return deny(res,400,"BUDGET DATES MUST BE WITHIN THE SELECTED FINANCIAL YEAR");
   const allowedTypes=new Set(["DAILY","WEEKLY","MONTHLY","QUARTERLY","HALF_YEARLY","ANNUAL","CUSTOM"]);
   const budgetType=String(d.budgetType||"ANNUAL").toUpperCase();
   if(!allowedTypes.has(budgetType))return deny(res,400,"INVALID BUDGET PERIOD");
   if(!Array.isArray(d.lines)||d.lines.length>300)return deny(res,400,"INVALID BUDGET LINES");
   const rawLines=d.lines.map((x,i)=>({
    lineId:String(x.lineId||i+1),sourceId:Number(x.sourceId),sourceCode:String(x.sourceCode||"").trim().slice(0,40),
    sourceName:String(x.sourceName||"").trim().slice(0,120),expectedLeads:Number(x.expectedLeads||0),
    expectedConversion:Number(x.expectedConversion||0)
   }));
   if(rawLines.some(x=>!Number.isSafeInteger(x.sourceId)||x.sourceId<1||!x.sourceCode||!x.sourceName||
     !Number.isFinite(x.expectedLeads)||x.expectedLeads<0||!Number.isFinite(x.expectedConversion)||x.expectedConversion<0||x.expectedConversion>100))
     return deny(res,400,"CHECK SOURCE, EXPECTED LEADS AND CONVERSION (0–100%)");
   if(new Set(rawLines.map(x=>x.sourceId)).size!==rawLines.length)return deny(res,400,"DUPLICATE LEAD SOURCE IN BUDGET");
   if(rawLines.length){
    const ids=rawLines.map(x=>x.sourceId);
    const master=await pool.query("SELECT source_id,source_code,source_name FROM public.lead_sources WHERE company_id=$1 AND source_id=ANY($2::bigint[])",[cid,ids]);
    if(master.rowCount!==ids.length)return deny(res,400,"ONE OR MORE LEAD SOURCES DO NOT BELONG TO THIS COMPANY");
    const byId=new Map(master.rows.map(x=>[Number(x.source_id),x]));
    for(const line of rawLines){const src=byId.get(line.sourceId);line.sourceCode=src.source_code;line.sourceName=src.source_name;}
   }
   const data={budgetType,lines:rawLines,notes:String(d.notes||"").slice(0,4000),version:"1.1",foundation:"LEAD_SOURCE_TARGETS"};
   const r=await pool.query(`INSERT INTO public.erp_budget_plans(company_id,branch_id,financial_year,period_from,period_to,plan_name,status,plan_data,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,'DRAFT',$7::jsonb,$8,$8)
    ON CONFLICT(company_id,branch_id,financial_year) DO UPDATE SET
    period_from=EXCLUDED.period_from,period_to=EXCLUDED.period_to,plan_name=EXCLUDED.plan_name,
    plan_data=EXCLUDED.plan_data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
    WHERE public.erp_budget_plans.status='DRAFT' RETURNING *`,
    [cid,bid,fy,from,to,String(d.planName||"Sales Lead Budget").slice(0,160),JSON.stringify(data),Number(user.user_id)]);
   if(!r.rowCount)return deny(res,409,"APPROVED BUDGET IS LOCKED. CREATE A REVISED BUDGET VERSION.");
   return sendJson(res,200,{success:true,plan:r.rows[0]});
  }
  if(req.method==="POST"&&urlPath==="/api/budget/plan/approve"){
   const d=await readBody(req),fy=String(d.financialYear||"");
   if(!validFinancialYear(fy))return deny(res,400,"INVALID FINANCIAL YEAR");
   const r=await pool.query(`UPDATE public.erp_budget_plans SET status='APPROVED',approved_by=$4,approved_at=NOW(),updated_by=$4,updated_at=NOW()
    WHERE company_id=$1 AND branch_id=$2 AND financial_year=$3 AND status='DRAFT' RETURNING *`,[cid,bid,fy,Number(user.user_id)]);
   if(!r.rowCount)return deny(res,409,"DRAFT BUDGET NOT FOUND OR ALREADY APPROVED");
   return sendJson(res,200,{success:true,plan:r.rows[0]});
  }
  return deny(res,404,"BUDGET API ROUTE NOT FOUND");
 }catch(err){console.error("BUDGET API ERROR:",{message:err?.message,code:err?.code,stack:err?.stack});return deny(res,500,"BUDGET REQUEST FAILED");}
};
