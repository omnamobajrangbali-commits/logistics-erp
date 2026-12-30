SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
-- Drop only redundant, independently verified index copies. Retain the exact equivalent
-- index (including every constraint-owned PK/unique index). No table/row is dropped.
DO $audit$
DECLARE rec record; verified integer := 0;
BEGIN
  FOR rec IN with pairs(drop_idx,keep_idx) as (values ('cst_document_requests_customer_idx','idx_cst_doc_requests_company_customer_status'),('erp_field_perm_natural_uq','erp_field_permissions_company_id_user_id_resource_code_fiel_key'),('erp_role_perm_natural_uq','erp_role_permissions_pkey'),('idx_erp_security_audit','idx_erp_audit_lookup'),('erp_user_role_natural_uq','erp_user_roles_pkey'),('mst_vehicle_reference_options_name_uq','mst_vehicle_reference_options_name_ci_uq')) select drop_idx,keep_idx,d.indisvalid and k.indisvalid and d.indisready and k.indisready and d.indrelid=k.indrelid and d.indisunique=k.indisunique and d.indnullsnotdistinct=k.indnullsnotdistinct and d.indimmediate=k.indimmediate and d.indkey=k.indkey and d.indclass=k.indclass and d.indcollation=k.indcollation and d.indoption=k.indoption and coalesce(pg_get_expr(d.indexprs,d.indrelid),'')=coalesce(pg_get_expr(k.indexprs,k.indrelid),'') and coalesce(pg_get_expr(d.indpred,d.indrelid),'')=coalesce(pg_get_expr(k.indpred,k.indrelid),'') and dc.relam=kc.relam as equivalent, d.indisprimary as is_primary, d.indisreplident as is_replica_identity,d.indisclustered as is_clustered,(select count(*) from pg_constraint c where c.conindid=d.indexrelid) as constraint_dependencies from pairs join pg_index d on d.indexrelid=to_regclass('public.'||drop_idx) join pg_index k on k.indexrelid=to_regclass('public.'||keep_idx) join pg_class dc on dc.oid=d.indexrelid join pg_class kc on kc.oid=k.indexrelid LOOP
    IF rec.equivalent IS DISTINCT FROM TRUE OR rec.is_primary OR rec.is_replica_identity OR rec.is_clustered OR rec.constraint_dependencies <> 0 THEN
      RAISE EXCEPTION 'Duplicate index safety check failed for %',rec.drop_idx;
    END IF;
    verified := verified + 1;
  END LOOP;
  IF verified <> 6 THEN RAISE EXCEPTION 'Expected six duplicate index pairs, found %',verified; END IF;
  FOR rec IN with pairs(drop_idx,keep_idx) as (values ('cst_document_requests_customer_idx','idx_cst_doc_requests_company_customer_status'),('erp_field_perm_natural_uq','erp_field_permissions_company_id_user_id_resource_code_fiel_key'),('erp_role_perm_natural_uq','erp_role_permissions_pkey'),('idx_erp_security_audit','idx_erp_audit_lookup'),('erp_user_role_natural_uq','erp_user_roles_pkey'),('mst_vehicle_reference_options_name_uq','mst_vehicle_reference_options_name_ci_uq')) select drop_idx,keep_idx,d.indisvalid and k.indisvalid and d.indisready and k.indisready and d.indrelid=k.indrelid and d.indisunique=k.indisunique and d.indnullsnotdistinct=k.indnullsnotdistinct and d.indimmediate=k.indimmediate and d.indkey=k.indkey and d.indclass=k.indclass and d.indcollation=k.indcollation and d.indoption=k.indoption and coalesce(pg_get_expr(d.indexprs,d.indrelid),'')=coalesce(pg_get_expr(k.indexprs,k.indrelid),'') and coalesce(pg_get_expr(d.indpred,d.indrelid),'')=coalesce(pg_get_expr(k.indpred,k.indrelid),'') and dc.relam=kc.relam as equivalent, d.indisprimary as is_primary, d.indisreplident as is_replica_identity,d.indisclustered as is_clustered,(select count(*) from pg_constraint c where c.conindid=d.indexrelid) as constraint_dependencies from pairs join pg_index d on d.indexrelid=to_regclass('public.'||drop_idx) join pg_index k on k.indexrelid=to_regclass('public.'||keep_idx) join pg_class dc on dc.oid=d.indexrelid join pg_class kc on kc.oid=k.indexrelid LOOP
    EXECUTE format('DROP INDEX public.%I',rec.drop_idx);
  END LOOP;
END
$audit$;
-- All six original definitions are reproducible from their retained, identical indexes.
