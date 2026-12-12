
alter table public.baran_homscard_catalog_change_events
  drop constraint if exists baran_homscard_catalog_change_events_event_type_check;

alter table public.baran_homscard_catalog_change_events
  add constraint baran_homscard_catalog_change_events_event_type_check
  check (event_type = any (array[
    'product_added',
    'product_removed',
    'product_returned',
    'supplier_price_changed',
    'availability_changed',
    'product_details_changed',
    'mapped_supplier_cost_updated'
  ]::text[]));
