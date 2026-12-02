-- SyriaMarket was retired when HomsCard became the only approved supplier.
-- Its catalog/cache/audit tables are empty and have no financial or order references.
-- Keep supplier/order/finance history untouched; remove only unused catalog artifacts.
DO $$
DECLARE
  v_job record;
BEGIN
  FOR v_job IN
    SELECT jobid FROM cron.job
     WHERE jobname IN (
       'baran-syrimarket-catalog-auto-sync',
       'baran-syrimarket-catalog-audit-sync'
     )
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;
END;
$$;

DROP TABLE IF EXISTS public.syrimarket_catalog_audit_product_ids;
DROP TABLE IF EXISTS public.syrimarket_catalog_audit_runs;
DROP TABLE IF EXISTS public.syrimarket_catalog_page_audit;
DROP TABLE IF EXISTS public.syrimarket_catalog_sync_stage;
DROP TABLE IF EXISTS public.syrimarket_catalog_sync_state;
DROP TABLE IF EXISTS public.syrimarket_catalog_cache;
DROP TABLE IF EXISTS private.syrimarket_catalog_classification_draft;
DROP TABLE IF EXISTS private.syrimarket_catalog_backups;
