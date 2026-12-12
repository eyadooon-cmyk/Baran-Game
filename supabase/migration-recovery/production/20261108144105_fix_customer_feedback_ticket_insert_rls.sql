
DROP POLICY IF EXISTS customer_feedback_insert_own ON public.customer_feedback;

CREATE POLICY customer_feedback_insert_own
ON public.customer_feedback
FOR INSERT
TO authenticated
WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND status = 'pending'
  AND admin_reply IS NULL
  AND reviewed_at IS NULL
  AND reviewer_id IS NULL
);
