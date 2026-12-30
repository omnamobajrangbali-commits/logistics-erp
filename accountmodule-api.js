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
  await pool.query("ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS default_gst_classification_id bigint, ADD COLUMN IF NOT EXISTS default_itc_treatment varchar(16), ADD COLUMN IF NOT EXISTS gst_effective_from date, ADD COLUMN IF NOT EXISTS gst_effective_to date").catch(()=>{});
  const metaSql=[
   "INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES('FIN','Finance & Tax Compliance',NULL,5) ON CONFLICT(module_code) DO UPDATE SET module_name='Finance & Tax Compliance'",
   "INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GL_MASTER','FIN','Chart of Accounts (GL Master)','FORM',NULL,10) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE",
   "INSERT INTO public.erp_actions(action_code,action_name,display_order) VALUES('VIEW','View',10),('ENTRY','Create',20),('EDIT','Edit',30),('ACTIVATE','Activate',40),('DEACTIVATE','Deactivate',50),('SEED','Seed Defaults',60) ON CONFLICT(action_code) DO NOTHING",
   "INSERT INTO public.erp_resource_actions(resource_code,action_code) SELECT 'FIN_GL_MASTER',x.action_code FROM (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE'),('SEED')) x(action_code) ON CONFLICT DO NOTHING",
   "INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) SELECT r.company_id,r.role_id,'FIN_GL_MASTER',a.action_code,TRUE,(SELECT user_id FROM public.user_master WHERE is_super_admin=TRUE LIMIT 1) FROM public.erp_roles r CROSS JOIN (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE'),('SEED')) a(action_code) WHERE r.is_active=TRUE AND LOWER(TRIM(r.role_name)) IN ('finance','finance admin','admin','administrator') ON CONFLICT(company_id,role_id,resource_code,action_code) DO UPDATE SET is_allowed=TRUE,updated_by=EXCLUDED.updated_by,updated_at=now()"
  ];
  for(const sql of metaSql){
   await pool.query(sql).catch(e=>console.warn("[GL MASTER RBAC META]",e?.code||"",e?.message||e));
  }
 })().catch(e=>{schemaPromise=null;throw e;});
 return schemaPromise;
}
function error(code,msg){throw Object.assign(new Error(msg),{statusCode:code});}
async function permit(pool,user,cid,action){
 if(!user)return false;
 if(user.is_super_admin===true)return true;
 return require("./security-engine").checkPermission(pool,user.user_id,cid,"FIN_GL_MASTER",action);
}
async function context(req,user,session,pool,resolveAuthorizedCompanyId,hasCompanyAccess){
 const cid=await resolveAuthorizedCompanyId(req,user,session);
 if(session.mode!=="admin"||!cid||!await hasCompanyAccess(user,cid))error(403,"COMPANY ACCESS DENIED");
 let fy=String(req.headers["x-financial-year"]||"").trim();
 if(!/^[0-9]{4}-[0-9]{2}$/.test(fy)){
  if(req.method==="GET"){
   const f=await pool.query("SELECT financial_year FROM public.financial_year_master WHERE company_id=$1 ORDER BY financial_year DESC LIMIT 1",[cid]).catch(()=>({rows:[]}));
   fy=f.rows[0]?.financial_year||"";
  }
  if(!/^[0-9]{4}-[0-9]{2}$/.test(fy))error(400,"ACTIVE FINANCIAL YEAR REQUIRED");
 }
 const r=await pool.query("SELECT 1 FROM public.financial_year_master WHERE company_id=$1 AND financial_year=$2",[cid,fy]);
 if(!r.rowCount){
  if(req.method==="GET"){
   const fallback=await pool.query("SELECT financial_year FROM public.financial_year_master WHERE company_id=$1 ORDER BY financial_year DESC LIMIT 1",[cid]).catch(()=>({rows:[]}));
   if(fallback.rows[0]?.financial_year)return {cid,fy:fallback.rows[0].financial_year};
  }
  error(403,"FINANCIAL YEAR DOES NOT BELONG TO ACTIVE COMPANY");
 }
 return {cid,fy};
}
const ROOT_TYPES={ASSET:"1000",LIABILITY:"2000",EQUITY:"3000",INCOME:"4000",EXPENSE:"5000"};
function parseParentToken(raw){
 const s=String(raw||"").trim();
 if(!s)return {parentId:null,inferredType:null,isRootBand:false};
 if(s.startsWith("ROOT:")){
  const t=s.slice(5).toUpperCase();
  if(TYPES.includes(t))return {parentId:null,inferredType:t,isRootBand:true};
 }
 return {parentId:s,inferredType:null,isRootBand:false};
}
function normalize(d,fallbackType,fallbackGroup){
 const parsed=parseParentToken(d.parent_gl_id);
 const type=String(d.account_type||parsed.inferredType||fallbackType||"").toUpperCase();
 const name=String(d.account_name||"").trim();
 const isGroup=d.is_group===true?true:(d.is_group===false?false:Boolean(fallbackGroup));
 const sub=isGroup?"NONE":String(d.sub_ledger_type||"NONE").toUpperCase();
 const tds=isGroup?"":String(d.tds_section||"").trim().toUpperCase();
 if(!TYPES.includes(type))error(400,"SELECT A VALID PARENT HEADING OR ACCOUNT TYPE");
 if(!name||name.length>180)error(400,"NAME IS REQUIRED (MAX 180 CHARACTERS)");
 if(!["NONE","VEHICLE","CUSTOMER","VENDOR","EMPLOYEE","BANK"].includes(sub))error(400,"INVALID SUB-LEDGER TYPE");
 if(tds&&!/^[0-9A-Z]{2,12}$/.test(tds))error(400,"INVALID TDS SECTION");
 const gstClsRaw=d.default_gst_classification_id;
 const gstClsId=isGroup||gstClsRaw===undefined||gstClsRaw===null||gstClsRaw===""?null:Number(gstClsRaw);
 if(gstClsId!==null&&(!Number.isSafeInteger(gstClsId)||gstClsId<=0))error(400,"INVALID DEFAULT GST CLASSIFICATION");
 const itcRaw=isGroup?"":String(d.default_itc_treatment||"").trim().toUpperCase();
 if(itcRaw&&!["ELIGIBLE","INELIGIBLE","RESTRICTED","PARTIAL"].includes(itcRaw))error(400,"INVALID DEFAULT ITC TREATMENT");
 const effFrom=isGroup||!d.gst_effective_from?null:String(d.gst_effective_from).slice(0,10);
 const effTo=isGroup||!d.gst_effective_to?null:String(d.gst_effective_to).slice(0,10);
 if(effFrom&&!/^\d{4}-\d{2}-\d{2}$/.test(effFrom))error(400,"INVALID GST EFFECTIVE FROM DATE");
 if(effTo&&!/^\d{4}-\d{2}-\d{2}$/.test(effTo))error(400,"INVALID GST EFFECTIVE TO DATE");
 if(effFrom&&effTo&&effTo<effFrom)error(400,"GST EFFECTIVE TO CANNOT BE EARLIER THAN EFFECTIVE FROM");
 return {
  type,name,sub,tds:tds||null,balance:BALANCE[type],
  parent:parsed.parentId,
  group:isGroup,
  gst:isGroup?false:(d.gst_applicable===true),
  defaultGstClassificationId:gstClsId,
  defaultItcTreatment:itcRaw||null,
  gstEffectiveFrom:effFrom,
  gstEffectiveTo:effTo,
  journal:isGroup?false:(d.allow_manual_journal!==false)
 };
}
async function parentInfo(pool,cid,parent,type,self){
 if(!parent)return null;
 if(String(parent)===String(self))error(400,"AN ACCOUNT CANNOT BE ITS OWN PARENT");
 const r=await pool.query("SELECT id,gl_code,account_name,account_type,is_group FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parent]);
 if(!r.rowCount||!r.rows[0].is_group)error(400,"PARENT MUST BE A GROUP / HEADING ACCOUNT");
 if(type&&r.rows[0].account_type!==type)error(400,"PARENT ACCOUNT TYPE MUST MATCH");
 if(self){
  const c=await pool.query("WITH RECURSIVE d AS (SELECT id FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 UNION ALL SELECT a.id FROM public.gl_accounts a JOIN d ON a.parent_gl_id=d.id WHERE a.company_id=$1) SELECT 1 FROM d WHERE id=$3",[cid,self,parent]);
  if(c.rowCount)error(400,"CIRCULAR ACCOUNT HIERARCHY IS NOT ALLOWED");
 }
 return r.rows[0];
}
async function nextCode(pool,cid,type,parentRaw){
 const parsed=parseParentToken(parentRaw);
 let resolvedType=String(type||parsed.inferredType||"").toUpperCase();
 if(parsed.parentId){
  const p=await pool.query("SELECT gl_code,account_name,account_type,is_group FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parsed.parentId]);
  if(!p.rowCount||!p.rows[0].is_group)error(400,"SELECT A VALID PARENT GROUP / HEADING");
  if(resolvedType&&p.rows[0].account_type!==resolvedType)error(400,"SELECT A VALID GROUP PARENT OF THE SAME ACCOUNT TYPE");
  resolvedType=p.rows[0].account_type;
  const prefix=p.rows[0].gl_code+"-";
  const existing=(await pool.query("SELECT gl_code FROM public.gl_accounts WHERE company_id=$1 AND gl_code LIKE $2",[cid,prefix+"%"])).rows;
  let max=0,width=2;
  for(const row of existing){
   const tail=String(row.gl_code).slice(prefix.length);
   if(/^[0-9]{2,3}$/.test(tail)){
    if(tail.length===3)width=3;
    max=Math.max(max,Number(tail));
   }
  }
  return {gl_code:prefix+String(max+1).padStart(width,"0"),parent_group:p.rows[0].account_name,account_type:resolvedType};
 }
 if(!TYPES.includes(resolvedType))error(400,"INVALID ACCOUNT TYPE");
 const start=(TYPES.indexOf(resolvedType)+1)*1000;
 const r=await pool.query("SELECT COALESCE(MAX(CASE WHEN gl_code ~ '^[1-5][0-9]00$' THEN gl_code::int END),$2)+100 AS n FROM public.gl_accounts WHERE company_id=$1 AND account_type=$3",[cid,start,resolvedType]);
 return {gl_code:String(r.rows[0].n),parent_group:null,account_type:resolvedType};
}
async function usage(pool,cid,id){const r=await pool.query("SELECT COUNT(*)::int AS n FROM public.gl_account_usage WHERE company_id=$1 AND gl_account_id=$2",[cid,id]);return r.rows[0].n;}
const DEFAULT_COA_ROWS=[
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
async function seed(pool,cid){
 const R=DEFAULT_COA_ROWS;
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
   const r=await pool.query("SELECT id,company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,default_gst_classification_id,default_itc_treatment,gst_effective_from,gst_effective_to,tds_section,allow_manual_journal,status,created_at,updated_at FROM public.gl_accounts WHERE "+w.join(" AND ")+" ORDER BY account_type,gl_code",v);
   const [clsRes,mapRes]=await Promise.all([
    pool.query("SELECT id,classification_code,classification_name,supply_nature,gst_treatment,itc_eligibility,rcm_applicable FROM public.gst_classifications WHERE company_id=$1",[cid]).catch(()=>({rows:[]})),
    pool.query("SELECT id,ledger_id,gst_classification_id,itc_treatment,is_default,effective_from,effective_to,is_active FROM public.ledger_gst_mappings WHERE company_id=$1 AND is_active=TRUE ORDER BY is_default DESC,effective_from DESC",[cid]).catch(()=>({rows:[]}))
   ]);
   const clsById=new Map(clsRes.rows.map(c=>[String(c.id),c]));
   const mapsByLedger=new Map();
   for(const mp of mapRes.rows){
    const c=clsById.get(String(mp.gst_classification_id));
    const entry={...mp,classification_code:c?.classification_code||"",classification_name:c?.classification_name||""};
    if(!mapsByLedger.has(mp.ledger_id))mapsByLedger.set(mp.ledger_id,[]);
    mapsByLedger.get(mp.ledger_id).push(entry);
   }
   const enriched=r.rows.map(a=>{
    const def=a.default_gst_classification_id?clsById.get(String(a.default_gst_classification_id)):null;
    return {...a,default_gst_classification_code:def?.classification_code||"",default_gst_classification_name:def?.classification_name||"",gst_mappings:mapsByLedger.get(a.id)||[]};
   });
   const keys=["ENTRY","EDIT","ACTIVATE","DEACTIVATE","SEED"],perms=await Promise.all(keys.map(a=>permit(pool,user,cid,a)));
   return sendJson(res,200,{success:true,companyId:cid,financialYear:fy,accounts:enriched,permissions:{canCreate:perms[0],canEdit:perms[1],canActivate:perms[2],canDeactivate:perms[3],canSeed:perms[4]}});
  }
  if(req.method==="GET"&&urlPath===base+"/vehicle-mapping"){
   if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
   const u=new URL(req.url,"http://localhost"),ownership=String(u.searchParams.get("ownership_type")||"").toUpperCase();
   if(!["OWNED","ATTACHED","MARKET"].includes(ownership))return deny(res,400,"OWNERSHIP TYPE MUST BE OWNED, ATTACHED OR MARKET");
   const activeRows=(await pool.query("SELECT id,gl_code,account_name,account_type,is_group,sub_ledger_type FROM public.gl_accounts WHERE company_id=$1 AND status='ACTIVE' AND is_group=FALSE ORDER BY gl_code",[cid])).rows;
   const resolveGl=(preferredCode,predicate)=>activeRows.find(x=>x.gl_code===preferredCode)||activeRows.find(predicate)||null;
   const maintExpense=resolveGl("5200-001",x=>x.account_type==="EXPENSE"&&/repair|maint/i.test(x.account_name));
   const tyreExpense=resolveGl("5200-002",x=>x.account_type==="EXPENSE"&&/tyre|spare/i.test(x.account_name));
   const fuelExpense=resolveGl("5100-003",x=>x.account_type==="EXPENSE"&&/diesel|fuel/i.test(x.account_name));
   const complianceExpense=resolveGl("5200-003",x=>x.account_type==="EXPENSE"&&/insurance|fitness|permit|compliance/i.test(x.account_name));
   if(ownership==="OWNED"){
    const assetAccounts=activeRows.filter(x=>x.account_type==="ASSET");
    const accumDepreciation=resolveGl("1519-001",x=>x.account_type==="ASSET"&&/accumulated\s+dep/i.test(x.account_name));
    const depExpense=resolveGl("5300-003",x=>x.account_type==="EXPENSE"&&/depreciation/i.test(x.account_name));
    const loanLiability=resolveGl("2200-001",x=>x.account_type==="LIABILITY"&&/vehicle\s+loan|emi|hypothecation/i.test(x.account_name));
    return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:true,assetAccounts,hireExpense:null,vendorPayable:null,accumDepreciation,depExpense,loanLiability,maintExpense,tyreExpense,fuelExpense,complianceExpense});
   }
   const hireExpense=ownership==="ATTACHED"
    ?resolveGl("5100-001",x=>x.account_type==="EXPENSE"&&/lorry\s+hire|attached/i.test(x.account_name))
    :resolveGl("5100-002",x=>x.account_type==="EXPENSE"&&/market\s+vehicle|hire/i.test(x.account_name));
   const vendorPayable=resolveGl("2100-001",x=>x.account_type==="LIABILITY"&&x.sub_ledger_type==="VENDOR");
   return sendJson(res,200,{success:true,ownershipType:ownership,assetGlEnabled:false,assetAccounts:[],hireExpense,vendorPayable,accumDepreciation:null,depExpense:null,loanLiability:null,maintExpense,tyreExpense,fuelExpense,complianceExpense});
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
   const d=await readBody(req);
   const parsedParent=parseParentToken(d.parent_gl_id);
   let inferredType=d.account_type||parsedParent.inferredType||null;
   if(!inferredType&&parsedParent.parentId){
    const pr=await pool.query("SELECT account_type FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parsedParent.parentId]);
    inferredType=pr.rows[0]?.account_type||null;
   }
   const v=normalize(d,inferredType,d.is_group===true);
   const p=await parentInfo(pool,cid,v.parent,v.type);
   const n=await nextCode(pool,cid,v.type,v.parent);
   const code=String(d.gl_code||n.gl_code).trim();
   if(!/^[1-5][0-9]{3}(-[0-9]{2,3})*$/.test(code))return deny(res,400,"INVALID GL CODE FORMAT");
   const r=await pool.query("INSERT INTO public.gl_accounts(company_id,gl_code,account_name,account_type,parent_group,parent_gl_id,is_group,normal_balance,sub_ledger_type,gst_applicable,default_gst_classification_id,default_itc_treatment,gst_effective_from,gst_effective_to,tds_section,allow_manual_journal,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'ACTIVE') RETURNING *",[cid,code,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.defaultGstClassificationId,v.defaultItcTreatment,v.gstEffectiveFrom,v.gstEffectiveTo,v.tds,v.journal]);
   if(r.rows[0]&&v.gst&&v.defaultGstClassificationId){
    await pool.query("UPDATE public.ledger_gst_mappings SET is_default=FALSE WHERE company_id=$1 AND ledger_id=$2",[cid,r.rows[0].id]).catch(()=>{});
    await pool.query("INSERT INTO public.ledger_gst_mappings(company_id,ledger_id,gst_classification_id,itc_treatment,is_default,effective_from,effective_to,is_active,created_by) VALUES($1,$2,$3,$4,TRUE,$5,$6,TRUE,$7)",[cid,r.rows[0].id,v.defaultGstClassificationId,v.defaultItcTreatment||"ELIGIBLE",v.gstEffectiveFrom||new Date().toISOString().slice(0,10),v.gstEffectiveTo,user?.user_id||null]).catch(()=>{});
   }
   return sendJson(res,201,{success:true,account:r.rows[0]});
  }
  const gstMapMatch=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})\/gst-mappings(?:\/(\d+))?$/i);
  if(gstMapMatch){
   const ledgerId=gstMapMatch[1],mapId=gstMapMatch[2]?Number(gstMapMatch[2]):null;
   if(req.method==="GET"&&!mapId){
    if(!await permit(pool,user,cid,"VIEW"))return deny(res,403,"GL MASTER VIEW ACCESS DENIED");
    const mr=await pool.query("SELECT m.*,c.classification_code,c.classification_name,c.supply_nature,c.gst_treatment,c.rcm_applicable,c.itc_eligibility FROM public.ledger_gst_mappings m JOIN public.gst_classifications c ON c.id=m.gst_classification_id WHERE m.company_id=$1 AND m.ledger_id=$2 AND m.is_active=TRUE ORDER BY m.is_default DESC,m.effective_from DESC",[cid,ledgerId]).catch(()=>({rows:[]}));
    return sendJson(res,200,{success:true,mappings:mr.rows});
   }
   if(req.method==="POST"&&!mapId){
    if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
    const d=await readBody(req);
    const clsId=Number(d.gst_classification_id);
    if(!Number.isSafeInteger(clsId)||clsId<=0)return deny(res,400,"SELECT A VALID GST CLASSIFICATION");
    const itc=String(d.itc_treatment||"ELIGIBLE").toUpperCase();
    if(!["ELIGIBLE","INELIGIBLE","RESTRICTED","PARTIAL"].includes(itc))return deny(res,400,"INVALID ITC TREATMENT");
    const ef=String(d.effective_from||new Date().toISOString().slice(0,10)).slice(0,10);
    const et=d.effective_to?String(d.effective_to).slice(0,10):null;
    const isDef=d.is_default===true;
    if(isDef)await pool.query("UPDATE public.ledger_gst_mappings SET is_default=FALSE WHERE company_id=$1 AND ledger_id=$2",[cid,ledgerId]);
    const ins=await pool.query("INSERT INTO public.ledger_gst_mappings(company_id,ledger_id,gst_classification_id,itc_treatment,is_default,effective_from,effective_to,is_active,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,TRUE,$8) RETURNING *",[cid,ledgerId,clsId,itc,isDef,ef,et,user?.user_id||null]);
    if(isDef)await pool.query("UPDATE public.gl_accounts SET gst_applicable=TRUE,default_gst_classification_id=$3,default_itc_treatment=$4,gst_effective_from=$5,gst_effective_to=$6,updated_at=now() WHERE company_id=$1 AND id=$2",[cid,ledgerId,clsId,itc,ef,et]);
    return sendJson(res,201,{success:true,mapping:ins.rows[0]});
   }
   if(req.method==="DELETE"&&mapId){
    if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
    await pool.query("UPDATE public.ledger_gst_mappings SET is_active=FALSE,updated_at=now() WHERE company_id=$1 AND ledger_id=$2 AND id=$3",[cid,ledgerId,mapId]);
    return sendJson(res,200,{success:true});
   }
  }
  const m=urlPath.match(/^\/api\/finance\/gl-accounts\/([0-9a-f-]{36})(?:\/(status))?$/i);
  if(m&&req.method==="PATCH"&&!m[2]){
   if(!await permit(pool,user,cid,"EDIT"))return deny(res,403,"GL MASTER EDIT ACCESS DENIED");
   const id=m[1],d=await readBody(req);
   const old=await pool.query("SELECT * FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,id]);
   if(!old.rowCount)return deny(res,404,"GL ACCOUNT NOT FOUND");
   const prev=old.rows[0];
   const parsedParent=parseParentToken(d.parent_gl_id!==undefined?d.parent_gl_id:prev.parent_gl_id);
   let inferredType=d.account_type||parsedParent.inferredType||prev.account_type;
   if(!d.account_type&&parsedParent.parentId&&String(parsedParent.parentId)!==String(prev.parent_gl_id||"")){
    const pr=await pool.query("SELECT account_type FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,parsedParent.parentId]);
    if(pr.rows[0]?.account_type)inferredType=pr.rows[0].account_type;
   }
   const merged={
    ...d,
    parent_gl_id:d.parent_gl_id!==undefined?d.parent_gl_id:prev.parent_gl_id,
    is_group:d.is_group!==undefined?d.is_group:prev.is_group,
    sub_ledger_type:d.sub_ledger_type!==undefined?d.sub_ledger_type:prev.sub_ledger_type,
    gst_applicable:d.gst_applicable!==undefined?d.gst_applicable:prev.gst_applicable,
    default_gst_classification_id:d.default_gst_classification_id!==undefined?d.default_gst_classification_id:prev.default_gst_classification_id,
    default_itc_treatment:d.default_itc_treatment!==undefined?d.default_itc_treatment:prev.default_itc_treatment,
    gst_effective_from:d.gst_effective_from!==undefined?d.gst_effective_from:prev.gst_effective_from,
    gst_effective_to:d.gst_effective_to!==undefined?d.gst_effective_to:prev.gst_effective_to,
    tds_section:d.tds_section!==undefined?d.tds_section:prev.tds_section,
    allow_manual_journal:d.allow_manual_journal!==undefined?d.allow_manual_journal:prev.allow_manual_journal
   };
   const v=normalize(merged,inferredType,prev.is_group);
   const count=await usage(pool,cid,id),children=await pool.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,id]);
   if(v.type!==prev.account_type&&(count>0||children.rowCount))return deny(res,409,"ACCOUNT TYPE CANNOT CHANGE WHILE TRANSACTIONS OR CHILD ACCOUNTS EXIST");
   if(!v.group&&children.rowCount)return deny(res,409,"GROUP WITH CHILD ACCOUNTS CANNOT BECOME A POSTING LEDGER");
   const p=await parentInfo(pool,cid,v.parent,v.type,id);
   const parentChanged=String(v.parent||"")!==String(prev.parent_gl_id||"");
   const newCode=(v.type!==prev.account_type||parentChanged)&&count===0&&!children.rowCount?(await nextCode(pool,cid,v.type,v.parent)).gl_code:prev.gl_code;
   const r=await pool.query("UPDATE public.gl_accounts SET gl_code=$3,account_name=$4,account_type=$5,parent_group=$6,parent_gl_id=$7,is_group=$8,normal_balance=$9,sub_ledger_type=$10,gst_applicable=$11,default_gst_classification_id=$12,default_itc_treatment=$13,gst_effective_from=$14,gst_effective_to=$15,tds_section=$16,allow_manual_journal=$17,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING *",[cid,id,newCode,v.name,v.type,p?.account_name||d.parent_group||null,v.parent,v.group,v.balance,v.sub,v.gst,v.defaultGstClassificationId,v.defaultItcTreatment,v.gstEffectiveFrom,v.gstEffectiveTo,v.tds,v.journal]);
   if(r.rows[0]&&v.gst&&v.defaultGstClassificationId){
    await pool.query("UPDATE public.ledger_gst_mappings SET is_default=FALSE WHERE company_id=$1 AND ledger_id=$2",[cid,id]).catch(()=>{});
    await pool.query("INSERT INTO public.ledger_gst_mappings(company_id,ledger_id,gst_classification_id,itc_treatment,is_default,effective_from,effective_to,is_active,created_by) VALUES($1,$2,$3,$4,TRUE,$5,$6,TRUE,$7)",[cid,id,v.defaultGstClassificationId,v.defaultItcTreatment||"ELIGIBLE",v.gstEffectiveFrom||new Date().toISOString().slice(0,10),v.gstEffectiveTo,user?.user_id||null]).catch(()=>{});
   }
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
  if(req.method==="POST"&&urlPath===base+"/bulk-delete"){
   if(!await permit(pool,user,cid,"DEACTIVATE"))return deny(res,403,"GL MASTER DELETE ACCESS DENIED");
   const d=await readBody(req);
   const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   const ids=[...new Set((Array.isArray(d.ids)?d.ids:[]).map(x=>String(x||"").trim()).filter(x=>uuidRe.test(x)))];
   if(!ids.length)return deny(res,400,"NO GL ACCOUNT IDS PROVIDED");
   if(ids.length>500)return deny(res,400,"MAX 500 RECORDS PER BULK DELETE");
   const deleted=[],skipped=[];
   const client=await pool.connect();
   try{
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '20000'");
    // Sort so child/deeper rows (longer codes) are evaluated before parents
    const found=await client.query("SELECT id,gl_code,account_name FROM public.gl_accounts WHERE company_id=$1 AND id=ANY($2::uuid[]) ORDER BY length(gl_code) DESC, gl_code DESC",[cid,ids]);
    for(const row of found.rows){
     const childRes=await client.query("SELECT 1 FROM public.gl_accounts WHERE company_id=$1 AND parent_gl_id=$2 LIMIT 1",[cid,row.id]);
     if(childRes.rowCount){skipped.push({id:row.id,code:row.gl_code,reason:"Has child groups/ledgers"});continue;}
     const used=await usage(client,cid,row.id);
     if(used>0){skipped.push({id:row.id,code:row.gl_code,reason:"Referenced in transactions/vehicle accounting"});continue;}
     await client.query("DELETE FROM public.gl_accounts WHERE company_id=$1 AND id=$2",[cid,row.id]);
     deleted.push({id:row.id,code:row.gl_code});
    }
    await client.query("COMMIT");
    return sendJson(res,200,{success:true,deletedCount:deleted.length,deleted,skipped,message:`Deleted ${deleted.length} GL record(s)`+(skipped.length?`, skipped ${skipped.length} referenced record(s).`:".")});
   }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
  }
  return deny(res,404,"GL MASTER ENDPOINT NOT FOUND");
 }catch(e){
  const code=String(e?.code||"");
  if(code==="57014"||code==="55P03"||code==="57P03"||code==="08006"||code==="08001"||code==="ECONNREFUSED"||code==="ETIMEDOUT"){
   console.error("[GL MASTER API TIMEOUT/DB]",code,e?.message||e);
   return deny(res,503,"Database timed out or temporarily busy. No partial data was saved. Please retry.");
  }
  console.error("[GL MASTER API]",e);
  return deny(res,e.statusCode||500,e.message||"GL MASTER REQUEST FAILED");
 }
}
module.exports={handle,ensureSchema,DEFAULT_COA_ROWS,BALANCE,TYPES,ROOT_TYPES};