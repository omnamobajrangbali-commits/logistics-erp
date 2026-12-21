"use strict";
let schemaReady=false;
async function ensureSchema(pool){
 if(schemaReady)return;
 await pool.query(`CREATE TABLE IF NOT EXISTS public.erp_budget_plans(
  plan_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL, branch_id BIGINT NOT NULL,
  financial_year VARCHAR(9) NOT NULL, period_from DATE NOT NULL, period_to DATE NOT NULL,
  plan_name VARCHAR(160) NOT NULL DEFAULT 'Annual Budget', status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  plan_data JSONB NOT NULL DEFAULT '{}'::jsonb, created_by BIGINT, updated_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by BIGINT, approved_at TIMESTAMPTZ,
  CONSTRAINT ck_erp_budget_plan_status CHECK(status IN ('DRAFT','APPROVED'))
 )`);
 await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_erp_budget_plan_scope_fy
 ON public.erp_budget_plans(company_id,branch_id,financial_year)`);
 schemaReady=true;
}
module.exports=async function budgetApi({req,res,urlPath,user,session,pool,readBody,sendJson,deny,hasCompanyAccess}){
 if(!urlPath.startsWith("/api/budget/"))return false;
 try{
  const cid=Number(session?.companyId||0),bid=Number(session?.branchId||0);
  if(session?.mode!=="admin"||!Number.isSafeInteger(cid)||cid<1||!Number.isSafeInteger(bid)||bid<1||!await hasCompanyAccess(user,cid))return deny(res,403,"SELECT AN AUTHORISED COMPANY AND BRANCH");
  await ensureSchema(pool);
  if(req.method==="GET"&&urlPath==="/api/budget/plan"){
   const fy=new URL(req.url,"http://localhost").searchParams.get("fy")||"";
   const r=await pool.query("SELECT * FROM public.erp_budget_plans WHERE company_id=$1 AND branch_id=$2 AND financial_year=$3",[cid,bid,fy]);
   return sendJson(res,200,{success:true,plan:r.rows[0]||null,actualsConnected:false});
  }
  if(req.method==="POST"&&urlPath==="/api/budget/plan"){
   const d=await readBody(req),fy=String(d.financialYear||"").trim();
   if(!/^20\\d{2}-\\d{2}$/.test(fy))return deny(res,400,"INVALID FINANCIAL YEAR");
   const from=String(d.periodFrom||""),to=String(d.periodTo||"");
   if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(from)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(to)||from>=to)return deny(res,400,"INVALID FINANCIAL YEAR DATES");
   if(!Array.isArray(d.lines)||d.lines.length>300)return deny(res,400,"INVALID BUDGET LINES");
   const lines=d.lines.map((x,i)=>({
    lineId:String(x.lineId||i+1),department:String(x.department||"").trim().slice(0,100),
    channel:String(x.channel||"").trim().slice(0,120),activity:String(x.activity||"").trim().slice(0,160),
    budget:Number(x.budget||0),target:Number(x.target||0),metric:String(x.metric||"").trim().slice(0,60),
    forecast:Number(x.forecast||0),period:String(x.period||"ANNUAL").slice(0,20),
    monthly:Array.isArray(x.monthly)?x.monthly.slice(0,12).map(v=>Math.max(0,Number(v)||0)):[]
   }));
   if(lines.some(x=>!x.department||!x.activity||![x.budget,x.target,x.forecast].every(v=>Number.isFinite(v)&&v>=0)))return deny(res,400,"CHECK REQUIRED FIELDS AND NON-NEGATIVE AMOUNTS");
   const data={lines,notes:String(d.notes||"").slice(0,4000),version:"1.0"};
   const r=await pool.query(`INSERT INTO public.erp_budget_plans(company_id,branch_id,financial_year,period_from,period_to,plan_name,status,plan_data,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,'DRAFT',$7::jsonb,$8,$8)
    ON CONFLICT(company_id,branch_id,financial_year) DO UPDATE SET
    period_from=EXCLUDED.period_from,period_to=EXCLUDED.period_to,plan_name=EXCLUDED.plan_name,
    plan_data=EXCLUDED.plan_data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
    WHERE public.erp_budget_plans.status='DRAFT' RETURNING *`,
    [cid,bid,fy,from,to,String(d.planName||"Annual Budget").slice(0,160),JSON.stringify(data),Number(user.user_id)]);
   if(!r.rowCount)return deny(res,409,"APPROVED BUDGET IS LOCKED. CREATE A REVISED BUDGET VERSION.");
   return sendJson(res,200,{success:true,plan:r.rows[0]});
  }
  if(req.method==="POST"&&urlPath==="/api/budget/plan/approve"){
   const d=await readBody(req),fy=String(d.financialYear||"");
   const r=await pool.query(`UPDATE public.erp_budget_plans SET status='APPROVED',approved_by=$4,approved_at=NOW(),updated_by=$4,updated_at=NOW()
    WHERE company_id=$1 AND branch_id=$2 AND financial_year=$3 AND status='DRAFT' RETURNING *`,[cid,bid,fy,Number(user.user_id)]);
   if(!r.rowCount)return deny(res,409,"DRAFT BUDGET NOT FOUND OR ALREADY APPROVED");
   return sendJson(res,200,{success:true,plan:r.rows[0]});
  }
  return deny(res,404,"BUDGET API ROUTE NOT FOUND");
 }catch(err){console.error("BUDGET API ERROR:",{message:err?.message,code:err?.code,stack:err?.stack});return deny(res,500,"BUDGET REQUEST FAILED");}
};