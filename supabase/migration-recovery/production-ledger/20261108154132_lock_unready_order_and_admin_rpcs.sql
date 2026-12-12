
-- These endpoints are intentionally unavailable to browser-authenticated users
-- until the customer checkout/supplier fulfillment flow is activated.
-- The admin deposit review is called by the authenticated baran-admin Edge Function
-- using its server-side service-role client.
REVOKE EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.baran_create_wallet_order(text, integer, text, text, uuid) FROM authenticated;
