"use strict";
const TYPES=["ASSET","LIABILITY","EQUITY","INCOME","EXPENSE"];
const BALANCE={ASSET:"DEBIT",EXPENSE:"DEBIT",LIABILITY:"CREDIT",EQUITY:"CREDIT",INCOME:"CREDIT"};
let schemaPromise=null;
async function ensureSchema(pool){
 if(!schemaPromise)schemaPromise=(async()=>{
  await pool.query("CREATE TABLE IF NOT EXISTS public.gl_accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id integer NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,gl_code varchar(40) NOT NULL,account_name varchar(180) NOT NULL,account_type varchar(12) NOT NULL CHECK(account_type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),parent_group varchar(180),parent_gl_id uuid REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,is_group boolean NOT NULL DEFAULT false,normal_balance varchar(6) NOT NULL CHECK(normal_balance IN ('DEBIT','CREDIT')),sub_ledger_type varchar(10) NOT NULL DEFAULT 'NONE' CHECK(sub_ledger_type IN ('NONE','VEHICLE','CUSTOMER','VENDOR','EMPLOYEE','BANK')),gst_applicable boolean NOT NULL DEFAULT false,tds_section varchar(12),allow_manual_journal boolean NOT NULL DEFAULT true,status varchar(8) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,gl_code),UNIQUE(id,company_id),CHECK(normal_balance=CASE WHEN account_type IN ('ASSET','EXPENSE') THEN 'DEBIT' ELSE 'CREDIT' END))");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_gl_accounts_company_tree ON public.gl_accounts(company_id,parent_gl_id,gl_code)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_gl_accounts_company_search ON public.gl_accounts(company_id,account_name,gl_code)");
  await pool.query("CREATE TABLE IF NOT EXISTS public.gl_account_usage(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id integer NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,gl_account_id uuid NOT NULL,financial_year varchar(12),source_module varchar(40) NOT NULL,source_record_id varchar(100) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(gl_account_id,company_id) REFERENCES public.gl_accounts(id,company_id) ON DELETE RESTRICT,UNIQUE(company_id,source_module,source_record_id,gl_account_id))");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_gl_account_usage_account ON public.gl_account_usage(company_id,gl_account_id)");
  await pool.query("INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES('FIN','FINANCE',NULL,5) ON CONFLICT(module_code) DO NOTHING");
  await pool.query("INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GL_MASTER','FIN','Chart of Accounts (GL Master)','FORM',NULL,10) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE");
  await pool.query("INSERT INTO public.erp_actions(action_code,action_name,display_order) VALUES('VIEW','View',10),('ENTRY','Create',20),('EDIT','Edit',30),('ACTIVATE','Activate',40),('DEACTIVATE','Deactivate',50),('SEED','Seed Defaults',60) ON CONFLICT(action_code) DO NOTHING");
  await pool.query("INSERT INTO public.erp_resource_actions(resource_code,action_code) SELECT 'FIN_GL_MASTER',x.action_code FROM (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE'),('SEED')) x(action_code) ON CONFLICT DO NOTHING");
  await pool.query("DO $gl$ BEGIN IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='erp_roles' AND column_name='role_name') THEN EXECUTE 'INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) SELECT r.company_id,r.role_id,''FIN_GL_MASTER'',a.action_code,TRUE,COALESCE((SELECT MIN(user_id) FROM public.user_master WHERE is_super_admin=TRUE),1) FROM public.erp_roles r CROSS JOIN (VALUES(''VIEW''),(''ENTRY''),(''EDIT''),(''ACTIVATE''),(''DEACTIVATE''),(''SEED'')) a(action_code) WHERE r.is_active=TRUE AND LOWER(TRIM(r.role_name)) IN (''finance'',''finance admin'',''admin'',''administrator'') ON CONFLICT(role_id,company_id,resource_code,action_code) DO UPDATE SET is_allowed=TRUE'; END IF; END $gl$");
 })().catch(e=>{schemaPromise=null;throw e;});
 return schemaPromise;
}
function error(code,msg){throw Object.assign(new Error(msg),{statusCode:code});}
async function permit(pool,user,cid,action){if(action==="VIEW")return true;return user.is_super_admin===true||require("../security-engine").checkPermission(pool,user.user_id,cid,"FIN_GL_MASTER",action);}
async function context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess){
 const cid=await resolveAuthorizedCompanyId(req,user,session);
 if(session.mode!=="admin"||!cid||!await hasCompanyAccess(user,cid))error(403,"COMPANY ACCESS DENIED");
 const fy=String(req.headers["x-financial-year"]||"").trim();
 if(!/^[0-9]{4}-[0-9]{2}$/.test(fy))error(400,"ACTIVE FINANCIAL YEAR REQUIRED");
 const r=await pool.query("SELECT 1 FROM public.financial_year_master WHERE company_id=$1 AND financial_year=$2",[cid,fy]);
 if(!r.rowCount)error(403,"FINANCIAL YEAR DOES NOT BELONG TO ACTIVE COMPANY");
 return {cid,fy};
}
function normalize(d){
 const type=String(d.account_type||"").toUpperCase(),name=String(d.account_name||"").trim(),sub=String(d.sub_ledger_type||"NONE").toUpperCase(),tds=String(d.tds_section||"").trim().toUpperCase();
 if(!TYPES.includes(type))error(400,"SELECT A VALID ACCOUNT TYPE");
 if(!name||name.length>180)error(400,"ACCOUNT NAME IS REQUIRED (MAX 180 CHARACTERS)");
 if(!["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub))error(400,"INVALID SUB-LEDGER TYPE");
 if(tds&&!/^[0-9A-Z]{2,12}$/.test(tds))error(400,"INVALID TDS SECTION");
 return {type,name,sub,tds:tds||null,balance:BALANCE[type],parent:d.parent_gl_id||null,group:d.is_group===true,gst:d.gst_applicable===true,journal:d.allow_manual_journal!==false};
}
async function parentInfo(pool,cid,parent,type,self){
 if(!parent)return null;
 if(String(parent)===String(self))error(400,"AN ACCOUNT CANNOT BE ITS OWN PARENT");
 const r=await pool.query("SELECT id,account_name,account_type,is_group FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parent]);
 if(!r.rowCount||!r.rows[0].is_group)error(400,"PARENT MUST BE A GROUP ACCOUNT");
 if(r.rows[0].account_type!==type)error(400,"PARENT ACCOUNT TYPE MUST MATCH");
 if(self){
  const c=await pool.query("WITH RECURSIVE d AS (SELECT id FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 UNION ALL SELECT a.id FROM public.gl_accounts a JOIN d ON a.parent_gl_id=d.id WHERE a.company_id=$1) SELECT 1 FROM d WHERE id=$3",[cid,self,parent]);
  if(c.rowCount)error(400,"CIRCULAR ACCOUNT HIERARCHY IS NOT ALLOWED");
 }
 return r.rows[0];
}
async function nextCode(pool,cid,type,parent){
 if(!TYPES.includes(type))error(400,"INVALID ACCOUNT TYPE");
 if(parent){
  const p=await pool.query("SELECT gl_code,account_name,account_type,is_group FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parent]);
  if(!p.rowCount||!p.rows[0].is_group||p.rows[0].account_type!==type)error(400,"SELECT A VALID GROUP PARENT OF THE SAME ACCOUNT TYPE");
  const r=await pool.query("SELECT COALESCE(MAX(CASE WHEN RIGHT(gl_code,3) ~ '^[0-9]{3}",[cid,p.rows[0].gl_code+"-%"]);
  return {gl_code:p.rows[0].gl_code+"-"+String(r.rows[0].n).padStart(3,"0"),parent_group:p.rows[0].account_name};
 }
 const start=(TYPES.indexOf(type)+1)*1000;
 const r=await pool.query("SELECT COALESCE(MAX(CASE WHEN gl_code ~ '^[1-5][0-9]{3}",[cid,start,type]);
 return {gl_code:String(r.rows[0].n),parent_group:null};
}
async function usage(pool,cid,id){const r=await pool.query("SELECT COUNT(*)::int AS n FROM public.gl_account_usage WHERE company_id=$1 AND gl_account_id=$2",[cid,id]);return r.rows[0].n;}
async function seed(pool,cid){
 const R=[
 ["1100","Cash & Bank","ASSET",null,1,"NONE",0,null],["1100-001","Cash in Hand","ASSET","1100",0,"NONE",0,null],["1100-002","Operating Bank Accounts","ASSET","1100",0,"BANK",0,null],["1100-003","FASTag Wallet","ASSET","1100",0,"BANK",0,null],
 ["1200","Accounts Receivable","ASSET",null,1,"NONE",0,null],["1200-001","Trade Debtors - Freight","ASSET","1200",0,"CUSTOMER",1,null],["1200-002","Unbilled Revenue","ASSET","1200",0,"NONE",1,null],
 ["1300","Loans, Advances & Deposits","ASSET",null,1,"NONE",0,null],["1300-001","Driver Trip Advances","ASSET","1300",0,"EMPLOYEE",0,null],["1300-002","Security Deposits","ASSET","1300",0,"NONE",0,null],
 ["1400","Statutory Assets","ASSET",null,1,"NONE",0,null],["1400-001","GST Input Credit - CGST","ASSET","1400",0,"NONE",1,null],["1400-002","GST Input Credit - SGST","ASSET","1400",0,"NONE",1,null],["1400-003","GST Input Credit - IGST","ASSET","1400",0,"NONE",1,null],["1400-004","TDS Receivable","ASSET","1400",0,"NONE",0,null],
 ["1500","Fixed Assets","ASSET",null,1,"NONE",0,null],["1510","Vehicles","ASSET","1500",1,"NONE",0,null],["1510-001","Commercial Vehicles - Heavy (HGV)","ASSET","1510",0,"VEHICLE",0,null],["1510-002","Light Commercial Vehicles (LCV)","ASSET","1510",0,"VEHICLE",0,null],["1519","Accumulated Depreciation - Vehicles","ASSET","1500",1,"NONE",0,null],["1519-001","Accumulated Depreciation - Vehicles","ASSET","1519",0,"VEHICLE",0,null],
 ["2100","Accounts Payable","LIABILITY",null,1,"NONE",0,null],["2100-001","Vendor / Truck Owner Payable","LIABILITY","2100",0,"VENDOR",0,null],["2100-002","Broker Lorry Hire Payable","LIABILITY","2100",0,"VENDOR",0,null],
 ["2200","Vehicle Loans & EMI Payable","LIABILITY",null,1,"NONE",0,null],["2200-001","Vehicle Loans & EMI Payable","LIABILITY","2200",0,"NONE",0,null],
 ["2300","Statutory Liabilities","LIABILITY",null,1,"NONE",0,null],["2300-001","GST Output - CGST","LIABILITY","2300",0,"NONE",1,null],["2300-002","GST Output - SGST","LIABILITY","2300",0,"NONE",1,null],["2300-003","GST Output - IGST","LIABILITY","2300",0,"NONE",1,null],["2300-004","TDS Payable - 194C","LIABILITY","2300",0,"VENDOR",0,"194C"],["2300-005","PF Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],["2300-006","ESI Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],
 ["3100","Share Capital / Owner Capital","EQUITY",null,1,"NONE",0,null],["3100-001","Owner Capital","EQUITY","3100",0,"NONE",0,null],["3200","Retained Earnings","EQUITY",null,0,"NONE",0,null],
 ["4100","Operating Revenue","INCOME",null,1,"NONE",0,null],["4100-001","Freight Income - FTL","INCOME","4100",0,"NONE",1,null],["4100-002","Freight Income - PTL / Express","INCOME","4100",0,"NONE",1,null],["4100-003","Detention & Halting Income","INCOME","4100",0,"NONE",1,null],["4100-004","Loading / Unloading Income","INCOME","4100",0,"NONE",1,null],
 ["5100","Direct Trip & Fleet Expenses","EXPENSE",null,1,"NONE",0,null],["5100-001","Lorry Hire / Attached Vehicle Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-002","Market Vehicle Hire Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-003","Diesel & Fuel Expense","EXPENSE","5100",0,"VEHICLE",1,null],["5100-004","Toll & Border Charges","EXPENSE","5100",0,"NONE",0,null],["5100-005","Driver Trip Allowance / Bata","EXPENSE","5100",0,"EMPLOYEE",0,null],
 ["5200","Maintenance & Statutory","EXPENSE",null,1,"NONE",0,null],["5200-001","Repairs & Maintenance","EXPENSE","5200",0,"VEHICLE",1,null],["5200-002","Tyre & Spares Expense","EXPENSE","5200",0,"VEHICLE",1,null],["5200-003","Vehicle Insurance, Fitness & Permit Expense","EXPENSE","5200",0,"VEHICLE",0,null],
 ["5300","Admin & Payroll","EXPENSE",null,1,"NONE",0,null],["5300-001","Staff & Driver Salaries","EXPENSE","5300",0,"EMPLOYEE",0,null],["5300-002","Office Rent","EXPENSE","5300",0,"NONE",0,null],["5300-003","Depreciation Expense","EXPENSE","5300",0,"VEHICLE",0,null]
 ];
 const ids=new Map();
 for(const x of R){
  const p=x[3]?ids.get(x[3]):null;
  const z=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'ACTIVE') ON CONFLICT(company_id,gl_code) DO NOTHING RETURNING id",[cid,x[0],x[1],x[2],x[3]?R.find(y=>y[0]===x[3])[1]:null,p||null,!!x[4],BALANCE[x[2]],x[5],!!x[6],x[7]]);
  const id=z.rows[0]?.id||(await pool.query("SELECT id FROM public.gl_accounts WHERE company_id=$1 AND gl_code=$2",[cid,x[0]])).rows[0]?.id;
  if(id)ids.set(x[0],id);
 }
 return R.length;
}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess}=ctx;
 if(!urlPath.startsWith("/api/finance/gl-accounts"))return false;
 try{
  await ensureSchema(pool);
  const {cid,fy}=await context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess);
  const base="/api/finance/gl-accounts";
  if(req.method==="GET"&&urlPath===base){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),v=[cid],w=["company_id=$1"];
   const add=(col,val)=>{v.push(val);w.push(col+"=$"+v.length);};
   const type=u.searchParams.get("type"),sub=u.searchParams.get("sub_ledger_type"),group=u.searchParams.get("is_group"),st=u.searchParams.get("status")||"ACTIVE",q=(u.searchParams.get("q")||"").trim();
   if(type&&TYPES.includes(type.toUpperCase()))add("account_type",type.toUpperCase());
   if(sub&&["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub.toUpperCase()))add("sub_ledger_type",sub.toUpperCase());
   if(group==="true"||group==="false")add("is_group",group==="true");
   if(st!=="ALL")add("status",st==="INACTIVE"?"INACTIVE":"ACTIVE");
   if(q){v.push("%"+q.replace(/[%_]/g,"\\$&")+"%");w.push("(gl_code ILIKE $"+v.length+" OR account_name ILIKE $"+v.length+")");}
   const r=await pool.query("SELECT id,company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status,created_at,updated_at FROM public.gl_accounts WHERE "+w.join(" AND ")+" ORDER BY account_type,gl_code",v);
   const keys=["ENTRY","EDIT","ACTIVATE","DEACTIVATE","SEED"],perms=await Promise.all(keys.map(a=>permit(pool,user,cid,a)));
   return sendJson(res,200,{success:true,companyId:cid,financialYear:fy,accounts:r.rows,permissions:{canCreate:perms[0],canEdit:perms[1],canActivate:perms[2],canDeactivate:perms[3],canSeed:perms[4]}});
  }
  if(req.method==="GET"&&urlPath===base+"/vehicle-mapping"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),ownership=String(u.searchParams.get("ownership_type")||"").toUpperCase();
   if(!["OWNED","ATTACHED","MARKET"].includes(ownership))return deny(res,400,"OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
   if(ownership==="OWNED"){
    const a=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND account_type='ASSET' AND is_group=FALSE AND status='ACTIVE' ORDER BY gl_code",[cid]);
    return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:true,assetAccounts:a.rows,hireExpense:null,vendorPayable:null});
   }
   const hireCode=ownership==="ATTACHED"?"5100-001":"5100-002";
   const r=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND gl_code=ANY($2::text[]) AND status='ACTIVE' AND is_group=FALSE",[cid,[hireCode,"2100-001"]]);
   return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:false,assetAccounts:[],hireExpense:r.rows.find(x=>x.gl_code===hireCode)||null,vendorPayable:r.rows.find(x=>x.gl_code==="2100-001")||null});
  }
  if(req.method==="GET"&&urlPath===base+"/next-code"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),n=await nextCode(pool,cid,String(u.searchParams.get("type")||"").toUpperCase(),u.searchParams.get("parent_gl_id"));
   return sendJson(res,200,{success:true,...n});
  }
  if(req.method==="POST"&&urlPath===base+"/seed"){
   if(!await permit(pool,user,cid,"SEED"))return deny(res,403,"GL MASTER SEED ACCESS DENIED");
   return sendJson(res,200,{success:true,seeded:await seed(pool,cid),message:"DEFAULT LOGISTICS COA SEEDED SAFELY; EXISTING GL CODES WERE NOT OVERWRITTEN"});
  }
  if(req.method==="POST"&&urlPath===base){
   if(!await permit(pool,user,cid,"ENTRY"))return deny(res,403,"GL MASTER CREATE ACCESS DENIED");
   const d=await readBody(req),v=normalize(d),p=await parentInfo(pool,cid,v.parent,v.type),n=await nextCode(pool,cid,v.type,v.parent),code=String(d.gl_code||n.gl_code).trim();
   if(!/^[1-5][0-9]{3}(-[0-9]{3})*$/.test(code))return deny(res,400,"INVALID GL CODE FORMAT");
   const r=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ACTIVE') RETURNING *",[cid,code,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,201,{success:true,account:r.rows[0]});
  }
  const m=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
  if(m&&req.method==="PATCH"&&!m[2]){
   if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
   const id=m[1],d=await readBody(req),v=normalize(d),old=await pool.query("SELECT * FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,id]);
   if(!old.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   const prev=old.rows[0],count=await usage(pool,cid,id),children=await pool.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,id]);
   if(v.type!==prev.account_type&&(count>0||children.rowCount))return deny(res,409,"ACCOUNT TYPE CANNOT CHANGE WHILE TRANSACTIONS OR CHILD ACCOUNTS EXIST");
   if(!v.group&&children.rowCount)return deny(res,409,"GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
   const p=await parentInfo(pool,cid,v.parent,v.type,id),newCode=v.type!==prev.account_type?(await nextCode(pool,cid,v.type,v.parent)).gl_code:prev.gl_code;
   const r=await pool.query("UPDATE public.gl_accounts SET gl_code=$3,account_name=$4,account_type=$5,parent_group=$6,parent_gl_id=$7,is_group=$8,normal_balance=$9,sub_ledger_type=$10,gst_applicable=$11,tds_section=$12,allow_manual_journal=$13,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING *",[cid,id,newCode,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  if(m&&req.method==="POST"&&m[2]){
   const d=await readBody(req),st=String(d.status||"").toUpperCase();
   if(st==="INACTIVE"&&!await permit(pool,user,cid,"DEACTIVATE"))return deny(res,403,"GL MASTER DEACTIVATE ACCESS DENIED");
   if(st==="ACTIVE"&&!await permit(pool,user,cid,"ACTIVATE"))return deny(res,403,"GL MASTER ACTIVATE ACCESS DENIED");
   if(!["ACTIVE","INACTIVE"].includes(st))return deny(res,400,"INVALID STATUS");
   const r=await pool.query("UPDATE public.gl_accounts SET status=$3,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING id,gl_code,status",[cid,m[1],st]);
   if(!r.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  return deny(res,404,"GL MASTER ENDPOINT NOT FOUND");
 }catch(e){console.error("[GL MASTER API]",e);return deny(res,e.statusCode||500,e.message||"GL MASTER REQUEST FAILED");}
}
module.exports={handle,ensureSchema};
 THEN RIGHT(gl_code,3)::int END),0)+1 AS n FROM public.gl_accounts WHERE company_id=$1 AND gl_code LIKE $2",[cid,p.rows[0].gl_code+"-%"]);
  return {gl_code:p.rows[0].gl_code+"-"+String(r.rows[0].n).padStart(3,"0"),parent_group:p.rows[0].account_name};
 }
 const start=(TYPES.indexOf(type)+1)*1000;
 const r=await pool.query("SELECT COALESCE(MAX(gl_code::int),$2)+100 AS n FROM public.gl_accounts WHERE company_id=$1 AND account_type=$3 AND gl_code ~ '^[1-5][0-9]{3}$'",[cid,start,type]);
 return {gl_code:String(r.rows[0].n),parent_group:null};
}
async function usage(pool,cid,id){const r=await pool.query("SELECT COUNT(*)::int AS n FROM public.gl_account_usage WHERE company_id=$1 AND gl_account_id=$2",[cid,id]);return r.rows[0].n;}
async function seed(pool,cid){
 const R=[
 ["1100","Cash & Bank","ASSET",null,1,"NONE",0,null],["1100-001","Cash in Hand","ASSET","1100",0,"NONE",0,null],["1100-002","Operating Bank Accounts","ASSET","1100",0,"BANK",0,null],["1100-003","FASTag Wallet","ASSET","1100",0,"BANK",0,null],
 ["1200","Accounts Receivable","ASSET",null,1,"NONE",0,null],["1200-001","Trade Debtors - Freight","ASSET","1200",0,"CUSTOMER",1,null],["1200-002","Unbilled Revenue","ASSET","1200",0,"NONE",1,null],
 ["1300","Loans, Advances & Deposits","ASSET",null,1,"NONE",0,null],["1300-001","Driver Trip Advances","ASSET","1300",0,"EMPLOYEE",0,null],["1300-002","Security Deposits","ASSET","1300",0,"NONE",0,null],
 ["1400","Statutory Assets","ASSET",null,1,"NONE",0,null],["1400-001","GST Input Credit - CGST","ASSET","1400",0,"NONE",1,null],["1400-002","GST Input Credit - SGST","ASSET","1400",0,"NONE",1,null],["1400-003","GST Input Credit - IGST","ASSET","1400",0,"NONE",1,null],["1400-004","TDS Receivable","ASSET","1400",0,"NONE",0,null],
 ["1500","Fixed Assets","ASSET",null,1,"NONE",0,null],["1510","Vehicles","ASSET","1500",1,"NONE",0,null],["1510-001","Commercial Vehicles - Heavy (HGV)","ASSET","1510",0,"VEHICLE",0,null],["1510-002","Light Commercial Vehicles (LCV)","ASSET","1510",0,"VEHICLE",0,null],["1519","Accumulated Depreciation - Vehicles","ASSET","1500",1,"NONE",0,null],["1519-001","Accumulated Depreciation - Vehicles","ASSET","1519",0,"VEHICLE",0,null],
 ["2100","Accounts Payable","LIABILITY",null,1,"NONE",0,null],["2100-001","Vendor / Truck Owner Payable","LIABILITY","2100",0,"VENDOR",0,null],["2100-002","Broker Lorry Hire Payable","LIABILITY","2100",0,"VENDOR",0,null],
 ["2200","Vehicle Loans & EMI Payable","LIABILITY",null,1,"NONE",0,null],["2200-001","Vehicle Loans & EMI Payable","LIABILITY","2200",0,"NONE",0,null],
 ["2300","Statutory Liabilities","LIABILITY",null,1,"NONE",0,null],["2300-001","GST Output - CGST","LIABILITY","2300",0,"NONE",1,null],["2300-002","GST Output - SGST","LIABILITY","2300",0,"NONE",1,null],["2300-003","GST Output - IGST","LIABILITY","2300",0,"NONE",1,null],["2300-004","TDS Payable - 194C","LIABILITY","2300",0,"VENDOR",0,"194C"],["2300-005","PF Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],["2300-006","ESI Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],
 ["3100","Share Capital / Owner Capital","EQUITY",null,1,"NONE",0,null],["3100-001","Owner Capital","EQUITY","3100",0,"NONE",0,null],["3200","Retained Earnings","EQUITY",null,0,"NONE",0,null],
 ["4100","Operating Revenue","INCOME",null,1,"NONE",0,null],["4100-001","Freight Income - FTL","INCOME","4100",0,"NONE",1,null],["4100-002","Freight Income - PTL / Express","INCOME","4100",0,"NONE",1,null],["4100-003","Detention & Halting Income","INCOME","4100",0,"NONE",1,null],["4100-004","Loading / Unloading Income","INCOME","4100",0,"NONE",1,null],
 ["5100","Direct Trip & Fleet Expenses","EXPENSE",null,1,"NONE",0,null],["5100-001","Lorry Hire / Attached Vehicle Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-002","Market Vehicle Hire Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-003","Diesel & Fuel Expense","EXPENSE","5100",0,"VEHICLE",1,null],["5100-004","Toll & Border Charges","EXPENSE","5100",0,"NONE",0,null],["5100-005","Driver Trip Allowance / Bata","EXPENSE","5100",0,"EMPLOYEE",0,null],
 ["5200","Maintenance & Statutory","EXPENSE",null,1,"NONE",0,null],["5200-001","Repairs & Maintenance","EXPENSE","5200",0,"VEHICLE",1,null],["5200-002","Tyre & Spares Expense","EXPENSE","5200",0,"VEHICLE",1,null],["5200-003","Vehicle Insurance, Fitness & Permit Expense","EXPENSE","5200",0,"VEHICLE",0,null],
 ["5300","Admin & Payroll","EXPENSE",null,1,"NONE",0,null],["5300-001","Staff & Driver Salaries","EXPENSE","5300",0,"EMPLOYEE",0,null],["5300-002","Office Rent","EXPENSE","5300",0,"NONE",0,null],["5300-003","Depreciation Expense","EXPENSE","5300",0,"VEHICLE",0,null]
 ];
 const ids=new Map();
 for(const x of R){
  const p=x[3]?ids.get(x[3]):null;
  const z=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'ACTIVE') ON CONFLICT(company_id,gl_code) DO NOTHING RETURNING id",[cid,x[0],x[1],x[2],x[3]?R.find(y=>y[0]===x[3])[1]:null,p||null,!!x[4],BALANCE[x[2]],x[5],!!x[6],x[7]]);
  const id=z.rows[0]?.id||(await pool.query("SELECT id FROM public.gl_accounts WHERE company_id=$1 AND gl_code=$2",[cid,x[0]])).rows[0]?.id;
  if(id)ids.set(x[0],id);
 }
 return R.length;
}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess}=ctx;
 if(!urlPath.startsWith("/api/finance/gl-accounts"))return false;
 try{
  await ensureSchema(pool);
  const {cid,fy}=await context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess);
  const base="/api/finance/gl-accounts";
  if(req.method==="GET"&&urlPath===base){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),v=[cid],w=["company_id=$1"];
   const add=(col,val)=>{v.push(val);w.push(col+"=$"+v.length);};
   const type=u.searchParams.get("type"),sub=u.searchParams.get("sub_ledger_type"),group=u.searchParams.get("is_group"),st=u.searchParams.get("status")||"ACTIVE",q=(u.searchParams.get("q")||"").trim();
   if(type&&TYPES.includes(type.toUpperCase()))add("account_type",type.toUpperCase());
   if(sub&&["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub.toUpperCase()))add("sub_ledger_type",sub.toUpperCase());
   if(group==="true"||group==="false")add("is_group",group==="true");
   if(st!=="ALL")add("status",st==="INACTIVE"?"INACTIVE":"ACTIVE");
   if(q){v.push("%"+q.replace(/[%_]/g,"\\$&")+"%");w.push("(gl_code ILIKE $"+v.length+" OR account_name ILIKE $"+v.length+")");}
   const r=await pool.query("SELECT id,company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status,created_at,updated_at FROM public.gl_accounts WHERE "+w.join(" AND ")+" ORDER BY account_type,gl_code",v);
   const keys=["ENTRY","EDIT","ACTIVATE","DEACTIVATE","SEED"],perms=await Promise.all(keys.map(a=>permit(pool,user,cid,a)));
   return sendJson(res,200,{success:true,companyId:cid,financialYear:fy,accounts:r.rows,permissions:{canCreate:perms[0],canEdit:perms[1],canActivate:perms[2],canDeactivate:perms[3],canSeed:perms[4]}});
  }
  if(req.method==="GET"&&urlPath===base+"/vehicle-mapping"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),ownership=String(u.searchParams.get("ownership_type")||"").toUpperCase();
   if(!["OWNED","ATTACHED","MARKET"].includes(ownership))return deny(res,400,"OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
   if(ownership==="OWNED"){
    const a=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND account_type='ASSET' AND is_group=FALSE AND status='ACTIVE' ORDER BY gl_code",[cid]);
    return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:true,assetAccounts:a.rows,hireExpense:null,vendorPayable:null});
   }
   const hireCode=ownership==="ATTACHED"?"5100-001":"5100-002";
   const r=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND gl_code=ANY($2::text[]) AND status='ACTIVE' AND is_group=FALSE",[cid,[hireCode,"2100-001"]]);
   return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:false,assetAccounts:[],hireExpense:r.rows.find(x=>x.gl_code===hireCode)||null,vendorPayable:r.rows.find(x=>x.gl_code==="2100-001")||null});
  }
  if(req.method==="GET"&&urlPath===base+"/next-code"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),n=await nextCode(pool,cid,String(u.searchParams.get("type")||"").toUpperCase(),u.searchParams.get("parent_gl_id"));
   return sendJson(res,200,{success:true,...n});
  }
  if(req.method==="POST"&&urlPath===base+"/seed"){
   if(!await permit(pool,user,cid,"SEED"))return deny(res,403,"GL MASTER SEED ACCESS DENIED");
   return sendJson(res,200,{success:true,seeded:await seed(pool,cid),message:"DEFAULT LOGISTICS COA SEEDED SAFELY; EXISTING GL CODES WERE NOT OVERWRITTEN"});
  }
  if(req.method==="POST"&&urlPath===base){
   if(!await permit(pool,user,cid,"ENTRY"))return deny(res,403,"GL MASTER CREATE ACCESS DENIED");
   const d=await readBody(req),v=normalize(d),p=await parentInfo(pool,cid,v.parent,v.type),n=await nextCode(pool,cid,v.type,v.parent),code=String(d.gl_code||n.gl_code).trim();
   if(!/^[1-5][0-9]{3}(-[0-9]{3})*$/.test(code))return deny(res,400,"INVALID GL CODE FORMAT");
   const r=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ACTIVE') RETURNING *",[cid,code,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,201,{success:true,account:r.rows[0]});
  }
  const m=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
  if(m&&req.method==="PATCH"&&!m[2]){
   if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
   const id=m[1],d=await readBody(req),v=normalize(d),old=await pool.query("SELECT * FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,id]);
   if(!old.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   const prev=old.rows[0],count=await usage(pool,cid,id),children=await pool.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,id]);
   if(v.type!==prev.account_type&&(count>0||children.rowCount))return deny(res,409,"ACCOUNT TYPE CANNOT CHANGE WHILE TRANSACTIONS OR CHILD ACCOUNTS EXIST");
   if(!v.group&&children.rowCount)return deny(res,409,"GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
   const p=await parentInfo(pool,cid,v.parent,v.type,id),newCode=v.type!==prev.account_type?(await nextCode(pool,cid,v.type,v.parent)).gl_code:prev.gl_code;
   const r=await pool.query("UPDATE public.gl_accounts SET gl_code=$3,account_name=$4,account_type=$5,parent_group=$6,parent_gl_id=$7,is_group=$8,normal_balance=$9,sub_ledger_type=$10,gst_applicable=$11,tds_section=$12,allow_manual_journal=$13,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING *",[cid,id,newCode,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  if(m&&req.method==="POST"&&m[2]){
   const d=await readBody(req),st=String(d.status||"").toUpperCase();
   if(st==="INACTIVE"&&!await permit(pool,user,cid,"DEACTIVATE"))return deny(res,403,"GL MASTER DEACTIVATE ACCESS DENIED");
   if(st==="ACTIVE"&&!await permit(pool,user,cid,"ACTIVATE"))return deny(res,403,"GL MASTER ACTIVATE ACCESS DENIED");
   if(!["ACTIVE","INACTIVE"].includes(st))return deny(res,400,"INVALID STATUS");
   const r=await pool.query("UPDATE public.gl_accounts SET status=$3,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING id,gl_code,status",[cid,m[1],st]);
   if(!r.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  return deny(res,404,"GL MASTER ENDPOINT NOT FOUND");
 }catch(e){console.error("[GL MASTER API]",e);return deny(res,e.statusCode||500,e.message||"GL MASTER REQUEST FAILED");}
}
module.exports={handle,ensureSchema};
 THEN gl_code::int END),$2)+100 AS n FROM public.gl_accounts WHERE company_id=$1 AND account_type=$3",[cid,start,type]);
 return {gl_code:String(r.rows[0].n),parent_group:null};
}
async function usage(pool,cid,id){const r=await pool.query("SELECT COUNT(*)::int AS n FROM public.gl_account_usage WHERE company_id=$1 AND gl_account_id=$2",[cid,id]);return r.rows[0].n;}
async function seed(pool,cid){
 const R=[
 ["1100","Cash & Bank","ASSET",null,1,"NONE",0,null],["1100-001","Cash in Hand","ASSET","1100",0,"NONE",0,null],["1100-002","Operating Bank Accounts","ASSET","1100",0,"BANK",0,null],["1100-003","FASTag Wallet","ASSET","1100",0,"BANK",0,null],
 ["1200","Accounts Receivable","ASSET",null,1,"NONE",0,null],["1200-001","Trade Debtors - Freight","ASSET","1200",0,"CUSTOMER",1,null],["1200-002","Unbilled Revenue","ASSET","1200",0,"NONE",1,null],
 ["1300","Loans, Advances & Deposits","ASSET",null,1,"NONE",0,null],["1300-001","Driver Trip Advances","ASSET","1300",0,"EMPLOYEE",0,null],["1300-002","Security Deposits","ASSET","1300",0,"NONE",0,null],
 ["1400","Statutory Assets","ASSET",null,1,"NONE",0,null],["1400-001","GST Input Credit - CGST","ASSET","1400",0,"NONE",1,null],["1400-002","GST Input Credit - SGST","ASSET","1400",0,"NONE",1,null],["1400-003","GST Input Credit - IGST","ASSET","1400",0,"NONE",1,null],["1400-004","TDS Receivable","ASSET","1400",0,"NONE",0,null],
 ["1500","Fixed Assets","ASSET",null,1,"NONE",0,null],["1510","Vehicles","ASSET","1500",1,"NONE",0,null],["1510-001","Commercial Vehicles - Heavy (HGV)","ASSET","1510",0,"VEHICLE",0,null],["1510-002","Light Commercial Vehicles (LCV)","ASSET","1510",0,"VEHICLE",0,null],["1519","Accumulated Depreciation - Vehicles","ASSET","1500",1,"NONE",0,null],["1519-001","Accumulated Depreciation - Vehicles","ASSET","1519",0,"VEHICLE",0,null],
 ["2100","Accounts Payable","LIABILITY",null,1,"NONE",0,null],["2100-001","Vendor / Truck Owner Payable","LIABILITY","2100",0,"VENDOR",0,null],["2100-002","Broker Lorry Hire Payable","LIABILITY","2100",0,"VENDOR",0,null],
 ["2200","Vehicle Loans & EMI Payable","LIABILITY",null,1,"NONE",0,null],["2200-001","Vehicle Loans & EMI Payable","LIABILITY","2200",0,"NONE",0,null],
 ["2300","Statutory Liabilities","LIABILITY",null,1,"NONE",0,null],["2300-001","GST Output - CGST","LIABILITY","2300",0,"NONE",1,null],["2300-002","GST Output - SGST","LIABILITY","2300",0,"NONE",1,null],["2300-003","GST Output - IGST","LIABILITY","2300",0,"NONE",1,null],["2300-004","TDS Payable - 194C","LIABILITY","2300",0,"VENDOR",0,"194C"],["2300-005","PF Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],["2300-006","ESI Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],
 ["3100","Share Capital / Owner Capital","EQUITY",null,1,"NONE",0,null],["3100-001","Owner Capital","EQUITY","3100",0,"NONE",0,null],["3200","Retained Earnings","EQUITY",null,0,"NONE",0,null],
 ["4100","Operating Revenue","INCOME",null,1,"NONE",0,null],["4100-001","Freight Income - FTL","INCOME","4100",0,"NONE",1,null],["4100-002","Freight Income - PTL / Express","INCOME","4100",0,"NONE",1,null],["4100-003","Detention & Halting Income","INCOME","4100",0,"NONE",1,null],["4100-004","Loading / Unloading Income","INCOME","4100",0,"NONE",1,null],
 ["5100","Direct Trip & Fleet Expenses","EXPENSE",null,1,"NONE",0,null],["5100-001","Lorry Hire / Attached Vehicle Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-002","Market Vehicle Hire Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-003","Diesel & Fuel Expense","EXPENSE","5100",0,"VEHICLE",1,null],["5100-004","Toll & Border Charges","EXPENSE","5100",0,"NONE",0,null],["5100-005","Driver Trip Allowance / Bata","EXPENSE","5100",0,"EMPLOYEE",0,null],
 ["5200","Maintenance & Statutory","EXPENSE",null,1,"NONE",0,null],["5200-001","Repairs & Maintenance","EXPENSE","5200",0,"VEHICLE",1,null],["5200-002","Tyre & Spares Expense","EXPENSE","5200",0,"VEHICLE",1,null],["5200-003","Vehicle Insurance, Fitness & Permit Expense","EXPENSE","5200",0,"VEHICLE",0,null],
 ["5300","Admin & Payroll","EXPENSE",null,1,"NONE",0,null],["5300-001","Staff & Driver Salaries","EXPENSE","5300",0,"EMPLOYEE",0,null],["5300-002","Office Rent","EXPENSE","5300",0,"NONE",0,null],["5300-003","Depreciation Expense","EXPENSE","5300",0,"VEHICLE",0,null]
 ];
 const ids=new Map();
 for(const x of R){
  const p=x[3]?ids.get(x[3]):null;
  const z=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'ACTIVE') ON CONFLICT(company_id,gl_code) DO NOTHING RETURNING id",[cid,x[0],x[1],x[2],x[3]?R.find(y=>y[0]===x[3])[1]:null,p||null,!!x[4],BALANCE[x[2]],x[5],!!x[6],x[7]]);
  const id=z.rows[0]?.id||(await pool.query("SELECT id FROM public.gl_accounts WHERE company_id=$1 AND gl_code=$2",[cid,x[0]])).rows[0]?.id;
  if(id)ids.set(x[0],id);
 }
 return R.length;
}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess}=ctx;
 if(!urlPath.startsWith("/api/finance/gl-accounts"))return false;
 try{
  await ensureSchema(pool);
  const {cid,fy}=await context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess);
  const base="/api/finance/gl-accounts";
  if(req.method==="GET"&&urlPath===base){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),v=[cid],w=["company_id=$1"];
   const add=(col,val)=>{v.push(val);w.push(col+"=$"+v.length);};
   const type=u.searchParams.get("type"),sub=u.searchParams.get("sub_ledger_type"),group=u.searchParams.get("is_group"),st=u.searchParams.get("status")||"ACTIVE",q=(u.searchParams.get("q")||"").trim();
   if(type&&TYPES.includes(type.toUpperCase()))add("account_type",type.toUpperCase());
   if(sub&&["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub.toUpperCase()))add("sub_ledger_type",sub.toUpperCase());
   if(group==="true"||group==="false")add("is_group",group==="true");
   if(st!=="ALL")add("status",st==="INACTIVE"?"INACTIVE":"ACTIVE");
   if(q){v.push("%"+q.replace(/[%_]/g,"\\$&")+"%");w.push("(gl_code ILIKE $"+v.length+" OR account_name ILIKE $"+v.length+")");}
   const r=await pool.query("SELECT id,company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status,created_at,updated_at FROM public.gl_accounts WHERE "+w.join(" AND ")+" ORDER BY account_type,gl_code",v);
   const keys=["ENTRY","EDIT","ACTIVATE","DEACTIVATE","SEED"],perms=await Promise.all(keys.map(a=>permit(pool,user,cid,a)));
   return sendJson(res,200,{success:true,companyId:cid,financialYear:fy,accounts:r.rows,permissions:{canCreate:perms[0],canEdit:perms[1],canActivate:perms[2],canDeactivate:perms[3],canSeed:perms[4]}});
  }
  if(req.method==="GET"&&urlPath===base+"/vehicle-mapping"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),ownership=String(u.searchParams.get("ownership_type")||"").toUpperCase();
   if(!["OWNED","ATTACHED","MARKET"].includes(ownership))return deny(res,400,"OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
   if(ownership==="OWNED"){
    const a=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND account_type='ASSET' AND is_group=FALSE AND status='ACTIVE' ORDER BY gl_code",[cid]);
    return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:true,assetAccounts:a.rows,hireExpense:null,vendorPayable:null});
   }
   const hireCode=ownership==="ATTACHED"?"5100-001":"5100-002";
   const r=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND gl_code=ANY($2::text[]) AND status='ACTIVE' AND is_group=FALSE",[cid,[hireCode,"2100-001"]]);
   return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:false,assetAccounts:[],hireExpense:r.rows.find(x=>x.gl_code===hireCode)||null,vendorPayable:r.rows.find(x=>x.gl_code==="2100-001")||null});
  }
  if(req.method==="GET"&&urlPath===base+"/next-code"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),n=await nextCode(pool,cid,String(u.searchParams.get("type")||"").toUpperCase(),u.searchParams.get("parent_gl_id"));
   return sendJson(res,200,{success:true,...n});
  }
  if(req.method==="POST"&&urlPath===base+"/seed"){
   if(!await permit(pool,user,cid,"SEED"))return deny(res,403,"GL MASTER SEED ACCESS DENIED");
   return sendJson(res,200,{success:true,seeded:await seed(pool,cid),message:"DEFAULT LOGISTICS COA SEEDED SAFELY; EXISTING GL CODES WERE NOT OVERWRITTEN"});
  }
  if(req.method==="POST"&&urlPath===base){
   if(!await permit(pool,user,cid,"ENTRY"))return deny(res,403,"GL MASTER CREATE ACCESS DENIED");
   const d=await readBody(req),v=normalize(d),p=await parentInfo(pool,cid,v.parent,v.type),n=await nextCode(pool,cid,v.type,v.parent),code=String(d.gl_code||n.gl_code).trim();
   if(!/^[1-5][0-9]{3}(-[0-9]{3})*$/.test(code))return deny(res,400,"INVALID GL CODE FORMAT");
   const r=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ACTIVE') RETURNING *",[cid,code,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,201,{success:true,account:r.rows[0]});
  }
  const m=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
  if(m&&req.method==="PATCH"&&!m[2]){
   if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
   const id=m[1],d=await readBody(req),v=normalize(d),old=await pool.query("SELECT * FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,id]);
   if(!old.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   const prev=old.rows[0],count=await usage(pool,cid,id),children=await pool.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,id]);
   if(v.type!==prev.account_type&&(count>0||children.rowCount))return deny(res,409,"ACCOUNT TYPE CANNOT CHANGE WHILE TRANSACTIONS OR CHILD ACCOUNTS EXIST");
   if(!v.group&&children.rowCount)return deny(res,409,"GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
   const p=await parentInfo(pool,cid,v.parent,v.type,id),newCode=v.type!==prev.account_type?(await nextCode(pool,cid,v.type,v.parent)).gl_code:prev.gl_code;
   const r=await pool.query("UPDATE public.gl_accounts SET gl_code=$3,account_name=$4,account_type=$5,parent_group=$6,parent_gl_id=$7,is_group=$8,normal_balance=$9,sub_ledger_type=$10,gst_applicable=$11,tds_section=$12,allow_manual_journal=$13,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING *",[cid,id,newCode,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  if(m&&req.method==="POST"&&m[2]){
   const d=await readBody(req),st=String(d.status||"").toUpperCase();
   if(st==="INACTIVE"&&!await permit(pool,user,cid,"DEACTIVATE"))return deny(res,403,"GL MASTER DEACTIVATE ACCESS DENIED");
   if(st==="ACTIVE"&&!await permit(pool,user,cid,"ACTIVATE"))return deny(res,403,"GL MASTER ACTIVATE ACCESS DENIED");
   if(!["ACTIVE","INACTIVE"].includes(st))return deny(res,400,"INVALID STATUS");
   const r=await pool.query("UPDATE public.gl_accounts SET status=$3,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING id,gl_code,status",[cid,m[1],st]);
   if(!r.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  return deny(res,404,"GL MASTER ENDPOINT NOT FOUND");
 }catch(e){console.error("[GL MASTER API]",e);return deny(res,e.statusCode||500,e.message||"GL MASTER REQUEST FAILED");}
}
module.exports={handle,ensureSchema};
 THEN RIGHT(gl_code,3)::int END),0)+1 AS n FROM public.gl_accounts WHERE company_id=$1 AND gl_code LIKE $2",[cid,p.rows[0].gl_code+"-%"]);
  return {gl_code:p.rows[0].gl_code+"-"+String(r.rows[0].n).padStart(3,"0"),parent_group:p.rows[0].account_name};
 }
 const start=(TYPES.indexOf(type)+1)*1000;
 const r=await pool.query("SELECT COALESCE(MAX(gl_code::int),$2)+100 AS n FROM public.gl_accounts WHERE company_id=$1 AND account_type=$3 AND gl_code ~ '^[1-5][0-9]{3}$'",[cid,start,type]);
 return {gl_code:String(r.rows[0].n),parent_group:null};
}
async function usage(pool,cid,id){const r=await pool.query("SELECT COUNT(*)::int AS n FROM public.gl_account_usage WHERE company_id=$1 AND gl_account_id=$2",[cid,id]);return r.rows[0].n;}
async function seed(pool,cid){
 const R=[
 ["1100","Cash & Bank","ASSET",null,1,"NONE",0,null],["1100-001","Cash in Hand","ASSET","1100",0,"NONE",0,null],["1100-002","Operating Bank Accounts","ASSET","1100",0,"BANK",0,null],["1100-003","FASTag Wallet","ASSET","1100",0,"BANK",0,null],
 ["1200","Accounts Receivable","ASSET",null,1,"NONE",0,null],["1200-001","Trade Debtors - Freight","ASSET","1200",0,"CUSTOMER",1,null],["1200-002","Unbilled Revenue","ASSET","1200",0,"NONE",1,null],
 ["1300","Loans, Advances & Deposits","ASSET",null,1,"NONE",0,null],["1300-001","Driver Trip Advances","ASSET","1300",0,"EMPLOYEE",0,null],["1300-002","Security Deposits","ASSET","1300",0,"NONE",0,null],
 ["1400","Statutory Assets","ASSET",null,1,"NONE",0,null],["1400-001","GST Input Credit - CGST","ASSET","1400",0,"NONE",1,null],["1400-002","GST Input Credit - SGST","ASSET","1400",0,"NONE",1,null],["1400-003","GST Input Credit - IGST","ASSET","1400",0,"NONE",1,null],["1400-004","TDS Receivable","ASSET","1400",0,"NONE",0,null],
 ["1500","Fixed Assets","ASSET",null,1,"NONE",0,null],["1510","Vehicles","ASSET","1500",1,"NONE",0,null],["1510-001","Commercial Vehicles - Heavy (HGV)","ASSET","1510",0,"VEHICLE",0,null],["1510-002","Light Commercial Vehicles (LCV)","ASSET","1510",0,"VEHICLE",0,null],["1519","Accumulated Depreciation - Vehicles","ASSET","1500",1,"NONE",0,null],["1519-001","Accumulated Depreciation - Vehicles","ASSET","1519",0,"VEHICLE",0,null],
 ["2100","Accounts Payable","LIABILITY",null,1,"NONE",0,null],["2100-001","Vendor / Truck Owner Payable","LIABILITY","2100",0,"VENDOR",0,null],["2100-002","Broker Lorry Hire Payable","LIABILITY","2100",0,"VENDOR",0,null],
 ["2200","Vehicle Loans & EMI Payable","LIABILITY",null,1,"NONE",0,null],["2200-001","Vehicle Loans & EMI Payable","LIABILITY","2200",0,"NONE",0,null],
 ["2300","Statutory Liabilities","LIABILITY",null,1,"NONE",0,null],["2300-001","GST Output - CGST","LIABILITY","2300",0,"NONE",1,null],["2300-002","GST Output - SGST","LIABILITY","2300",0,"NONE",1,null],["2300-003","GST Output - IGST","LIABILITY","2300",0,"NONE",1,null],["2300-004","TDS Payable - 194C","LIABILITY","2300",0,"VENDOR",0,"194C"],["2300-005","PF Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],["2300-006","ESI Payable","LIABILITY","2300",0,"EMPLOYEE",0,null],
 ["3100","Share Capital / Owner Capital","EQUITY",null,1,"NONE",0,null],["3100-001","Owner Capital","EQUITY","3100",0,"NONE",0,null],["3200","Retained Earnings","EQUITY",null,0,"NONE",0,null],
 ["4100","Operating Revenue","INCOME",null,1,"NONE",0,null],["4100-001","Freight Income - FTL","INCOME","4100",0,"NONE",1,null],["4100-002","Freight Income - PTL / Express","INCOME","4100",0,"NONE",1,null],["4100-003","Detention & Halting Income","INCOME","4100",0,"NONE",1,null],["4100-004","Loading / Unloading Income","INCOME","4100",0,"NONE",1,null],
 ["5100","Direct Trip & Fleet Expenses","EXPENSE",null,1,"NONE",0,null],["5100-001","Lorry Hire / Attached Vehicle Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-002","Market Vehicle Hire Expense","EXPENSE","5100",0,"VENDOR",0,null],["5100-003","Diesel & Fuel Expense","EXPENSE","5100",0,"VEHICLE",1,null],["5100-004","Toll & Border Charges","EXPENSE","5100",0,"NONE",0,null],["5100-005","Driver Trip Allowance / Bata","EXPENSE","5100",0,"EMPLOYEE",0,null],
 ["5200","Maintenance & Statutory","EXPENSE",null,1,"NONE",0,null],["5200-001","Repairs & Maintenance","EXPENSE","5200",0,"VEHICLE",1,null],["5200-002","Tyre & Spares Expense","EXPENSE","5200",0,"VEHICLE",1,null],["5200-003","Vehicle Insurance, Fitness & Permit Expense","EXPENSE","5200",0,"VEHICLE",0,null],
 ["5300","Admin & Payroll","EXPENSE",null,1,"NONE",0,null],["5300-001","Staff & Driver Salaries","EXPENSE","5300",0,"EMPLOYEE",0,null],["5300-002","Office Rent","EXPENSE","5300",0,"NONE",0,null],["5300-003","Depreciation Expense","EXPENSE","5300",0,"VEHICLE",0,null]
 ];
 const ids=new Map();
 for(const x of R){
  const p=x[3]?ids.get(x[3]):null;
  const z=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,'ACTIVE') ON CONFLICT(company_id,gl_code) DO NOTHING RETURNING id",[cid,x[0],x[1],x[2],x[3]?R.find(y=>y[0]===x[3])[1]:null,p||null,!!x[4],BALANCE[x[2]],x[5],!!x[6],x[7]]);
  const id=z.rows[0]?.id||(await pool.query("SELECT id FROM public.gl_accounts WHERE company_id=$1 AND gl_code=$2",[cid,x[0]])).rows[0]?.id;
  if(id)ids.set(x[0],id);
 }
 return R.length;
}
async function handle(ctx){
 const {req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess}=ctx;
 if(!urlPath.startsWith("/api/finance/gl-accounts"))return false;
 try{
  await ensureSchema(pool);
  const {cid,fy}=await context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess);
  const base="/api/finance/gl-accounts";
  if(req.method==="GET"&&urlPath===base){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),v=[cid],w=["company_id=$1"];
   const add=(col,val)=>{v.push(val);w.push(col+"=$"+v.length);};
   const type=u.searchParams.get("type"),sub=u.searchParams.get("sub_ledger_type"),group=u.searchParams.get("is_group"),st=u.searchParams.get("status")||"ACTIVE",q=(u.searchParams.get("q")||"").trim();
   if(type&&TYPES.includes(type.toUpperCase()))add("account_type",type.toUpperCase());
   if(sub&&["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub.toUpperCase()))add("sub_ledger_type",sub.toUpperCase());
   if(group==="true"||group==="false")add("is_group",group==="true");
   if(st!=="ALL")add("status",st==="INACTIVE"?"INACTIVE":"ACTIVE");
   if(q){v.push("%"+q.replace(/[%_]/g,"\\$&")+"%");w.push("(gl_code ILIKE $"+v.length+" OR account_name ILIKE $"+v.length+")");}
   const r=await pool.query("SELECT id,company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status,created_at,updated_at FROM public.gl_accounts WHERE "+w.join(" AND ")+" ORDER BY account_type,gl_code",v);
   const keys=["ENTRY","EDIT","ACTIVATE","DEACTIVATE","SEED"],perms=await Promise.all(keys.map(a=>permit(pool,user,cid,a)));
   return sendJson(res,200,{success:true,companyId:cid,financialYear:fy,accounts:r.rows,permissions:{canCreate:perms[0],canEdit:perms[1],canActivate:perms[2],canDeactivate:perms[3],canSeed:perms[4]}});
  }
  if(req.method==="GET"&&urlPath===base+"/vehicle-mapping"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),ownership=String(u.searchParams.get("ownership_type")||"").toUpperCase();
   if(!["OWNED","ATTACHED","MARKET"].includes(ownership))return deny(res,400,"OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
   if(ownership==="OWNED"){
    const a=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND account_type='ASSET' AND is_group=FALSE AND status='ACTIVE' ORDER BY gl_code",[cid]);
    return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:true,assetAccounts:a.rows,hireExpense:null,vendorPayable:null});
   }
   const hireCode=ownership==="ATTACHED"?"5100-001":"5100-002";
   const r=await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND gl_code=ANY($2::text[]) AND status='ACTIVE' AND is_group=FALSE",[cid,[hireCode,"2100-001"]]);
   return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:false,assetAccounts:[],hireExpense:r.rows.find(x=>x.gl_code===hireCode)||null,vendorPayable:r.rows.find(x=>x.gl_code==="2100-001")||null});
  }
  if(req.method==="GET"&&urlPath===base+"/next-code"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),n=await nextCode(pool,cid,String(u.searchParams.get("type")||"").toUpperCase(),u.searchParams.get("parent_gl_id"));
   return sendJson(res,200,{success:true,...n});
  }
  if(req.method==="POST"&&urlPath===base+"/seed"){
   if(!await permit(pool,user,cid,"SEED"))return deny(res,403,"GL MASTER SEED ACCESS DENIED");
   return sendJson(res,200,{success:true,seeded:await seed(pool,cid),message:"DEFAULT LOGISTICS COA SEEDED SAFELY; EXISTING GL CODES WERE NOT OVERWRITTEN"});
  }
  if(req.method==="POST"&&urlPath===base){
   if(!await permit(pool,user,cid,"ENTRY"))return deny(res,403,"GL MASTER CREATE ACCESS DENIED");
   const d=await readBody(req),v=normalize(d),p=await parentInfo(pool,cid,v.parent,v.type),n=await nextCode(pool,cid,v.type,v.parent),code=String(d.gl_code||n.gl_code).trim();
   if(!/^[1-5][0-9]{3}(-[0-9]{3})*$/.test(code))return deny(res,400,"INVALID GL CODE FORMAT");
   const r=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ACTIVE') RETURNING *",[cid,code,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,201,{success:true,account:r.rows[0]});
  }
  const m=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
  if(m&&req.method==="PATCH"&&!m[2]){
   if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
   const id=m[1],d=await readBody(req),v=normalize(d),old=await pool.query("SELECT * FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,id]);
   if(!old.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   const prev=old.rows[0],count=await usage(pool,cid,id),children=await pool.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,id]);
   if(v.type!==prev.account_type&&(count>0||children.rowCount))return deny(res,409,"ACCOUNT TYPE CANNOT CHANGE WHILE TRANSACTIONS OR CHILD ACCOUNTS EXIST");
   if(!v.group&&children.rowCount)return deny(res,409,"GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
   const p=await parentInfo(pool,cid,v.parent,v.type,id),newCode=v.type!==prev.account_type?(await nextCode(pool,cid,v.type,v.parent)).gl_code:prev.gl_code;
   const r=await pool.query("UPDATE public.gl_accounts SET gl_code=$3,account_name=$4,account_type=$5,parent_group=$6,parent_gl_id=$7,is_group=$8,normal_balance=$9,sub_ledger_type=$10,gst_applicable=$11,tds_section=$12,allow_manual_journal=$13,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING *",[cid,id,newCode,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.tds,v.journal]);
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  if(m&&req.method==="POST"&&m[2]){
   const d=await readBody(req),st=String(d.status||"").toUpperCase();
   if(st==="INACTIVE"&&!await permit(pool,user,cid,"DEACTIVATE"))return deny(res,403,"GL MASTER DEACTIVATE ACCESS DENIED");
   if(st==="ACTIVE"&&!await permit(pool,user,cid,"ACTIVATE"))return deny(res,403,"GL MASTER ACTIVATE ACCESS DENIED");
   if(!["ACTIVE","INACTIVE"].includes(st))return deny(res,400,"INVALID STATUS");
   const r=await pool.query("UPDATE public.gl_accounts SET status=$3,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING id,gl_code,status",[cid,m[1],st]);
   if(!r.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   return sendJson(res,200,{success:true,account:r.rows[0]});
  }
  return deny(res,404,"GL MASTER ENDPOINT NOT FOUND");
 }catch(e){console.error("[GL MASTER API]",e);return deny(res,e.statusCode||500,e.message||"GL MASTER REQUEST FAILED");}
}
module.exports={handle,ensureSchema};
