REVOKE EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text, uuid) TO authenticated;