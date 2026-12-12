
create index if not exists baran_supplier_api_configs_updated_by_idx
  on private.baran_supplier_api_configs(updated_by);
create index if not exists baran_supplier_events_order_idx
  on private.baran_supplier_events(order_id);
create index if not exists baran_supplier_attempts_supplier_idx
  on private.baran_supplier_order_attempts(supplier_id);
