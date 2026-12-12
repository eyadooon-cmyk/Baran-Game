
REVOKE INSERT ON TABLE public.customer_feedback FROM authenticated;

GRANT INSERT (
  user_id,
  feedback_type,
  subject,
  message,
  rating,
  order_id
) ON TABLE public.customer_feedback TO authenticated;

ALTER FUNCTION public.baran_emit_notifications()
  SET search_path = '';
