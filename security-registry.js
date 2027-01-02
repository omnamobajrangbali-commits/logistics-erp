'use strict';
// Call only from trusted server-side initialization or migrations, never from browser input.
async function registerResource(pool,c){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  await db.query(`INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES($1,$2,$3,$4) ON CONFLICT(module_code) DO UPDATE SET module_name=EXCLUDED.module_name,display_order=EXCLUDED.display_order,parent_module_code=EXCLUDED.parent_module_code`,[c.moduleCode,c.moduleName,c.parentModuleCode||null,c.moduleOrder||0]);
  await db.query(`INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,resource_type=EXCLUDED.resource_type,parent_resource_code=EXCLUDED.parent_resource_code,display_order=EXCLUDED.display_order`,[c.resourceCode,c.moduleCode,c.resourceName,c.resourceType||'FORM',c.parentResourceCode||null,c.resourceOrder||0]);
  for(const a of c.actions||[]){
   await db.query(`INSERT INTO public.erp_actions(action_code,action_name,display_order) VALUES($1,$2,$3) ON CONFLICT(action_code) DO NOTHING`,[a.code,a.name,a.order||0]);
   await db.query(`INSERT INTO public.erp_resource_actions(resource_code,action_code) VALUES($1,$2) ON CONFLICT DO NOTHING`,[c.resourceCode,a.code]);
  }
  for(const f of c.fields||[])await db.query(`INSERT INTO public.erp_resource_fields(resource_code,field_key,field_name,field_group,is_sensitive,display_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(resource_code,field_key) DO UPDATE SET field_name=EXCLUDED.field_name,field_group=EXCLUDED.field_group,is_sensitive=EXCLUDED.is_sensitive,display_order=EXCLUDED.display_order`,[c.resourceCode,f.key,f.name,f.group||'GENERAL',f.sensitive!==false,f.order||0]);
  await db.query('COMMIT');
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
}
module.exports={registerResource};
