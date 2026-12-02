-- Remove obsolete HomsCard checkout RPCs that used hard-coded SKU allowlists.
-- All managed HomsCard fixed/quantity products now use the selected-product RPC.
-- Completed orders and all financial/order history remain untouched.
drop function if exists public.baran_create_homscard_fixed_order(uuid, text, text, text, uuid);
drop function if exists public.baran_create_homscard_variable_order(uuid, text, integer, text, text, uuid);

comment on function public.baran_create_homscard_selected_order(uuid, text, integer, text, text, uuid)
  is 'Single HomsCard checkout path for explicitly selected local products with live supplier, audit, pricing, game-scope and purchase-control validation.';
