-- TEST ENVIRONMENT ONLY: Baran-Restore-Test.
-- Ensure evidence belongs to the exact BARAN order and supplier attempt.
ALTER TABLE private.baran_supplier_order_attempts
  ADD CONSTRAINT baran_supplier_attempt_identity_unique
  UNIQUE (id, order_id, supplier_id);

ALTER TABLE private.baran_owner_supplier_evidence
  ADD CONSTRAINT baran_owner_evidence_order_fk
  FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT,
  ADD CONSTRAINT baran_owner_evidence_attempt_fk
  FOREIGN KEY (supplier_attempt_id, order_id, supplier_id)
  REFERENCES private.baran_supplier_order_attempts(id, order_id, supplier_id)
  ON DELETE RESTRICT;
