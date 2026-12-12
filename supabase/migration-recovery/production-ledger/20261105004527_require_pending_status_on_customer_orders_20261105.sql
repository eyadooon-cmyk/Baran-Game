
DROP POLICY IF EXISTS "Create own orders" ON public.orders;
CREATE POLICY "Create own pending orders"
ON public.orders
FOR INSERT
TO authenticated
WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND status = 'pending'
);
