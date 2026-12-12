
-- Evaluate auth.uid() once per statement rather than once per inserted row.
DROP POLICY IF EXISTS "Users can submit own pending deposits" ON public.deposit_requests;
CREATE POLICY "Users can submit own pending deposits"
ON public.deposit_requests
FOR INSERT
TO authenticated
WITH CHECK (
  (select auth.uid()) = user_id
  AND request_source = 'customer'
  AND payment_method = 'sham_cash'
  AND amount > 0
  AND currency IN ('USD','SYP')
  AND status = 'pending'
  AND reviewed_at IS NULL
  AND reviewer_id IS NULL
  AND length(btrim(transfer_reference)) BETWEEN 3 AND 120
  AND receipt_path IS NOT NULL
  AND receipt_path LIKE user_id::text || '/%'
);

CREATE INDEX IF NOT EXISTS wallet_exchange_settings_updated_by_idx
  ON public.wallet_exchange_settings(updated_by);
CREATE INDEX IF NOT EXISTS wallet_exchange_transactions_owner_id_idx
  ON public.wallet_exchange_transactions(owner_id);
