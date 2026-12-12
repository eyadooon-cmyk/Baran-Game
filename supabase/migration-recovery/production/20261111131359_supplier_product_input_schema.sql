alter table public.supplier_products
  add column if not exists input_schema jsonb not null default '[]'::jsonb;

alter table public.supplier_products
  add constraint supplier_products_input_schema_array_check
  check (
    jsonb_typeof(input_schema) = 'array'
    and jsonb_array_length(input_schema) <= 12
  );