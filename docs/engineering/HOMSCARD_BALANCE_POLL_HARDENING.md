# HomsCard balance poll hardening

This patch hardens the scheduled, read-only balance worker before any production activation.

- Uses a pure JavaScript .mjs parser with no TypeScript-only syntax.
- Uses a dedicated poll-claim RPC in the worker contract; the previously staged SQL candidate does not yet implement that contract (see blockers below).
- Persists successful transport health before the balance snapshot.
- If either persistence RPC fails, attempts a separate durable `balance_check_failed` event.
- A balance database-write failure does not mark a healthy supplier API connection offline.
- Uses a randomized HomsCard request timestamp kept inside the documented five-minute acceptance window.
- Adds executable tests for call ordering, thrown persistence failures, failure recording, and timestamp bounds.

## Production schema preflight (read-only audit, 2026-12-13)

The live production catalog was queried without changing data or schema.

**Already present and compatible**
- `private.baran_supplier_api_configs` contains the existing supplier endpoint/auth configuration, currency, integration/execution flags, `last_error`, and `updated_at`.
- `public.suppliers` contains `id`, `name`, and `is_active`.
- Existing `baran_supplier_record_health_check` and `baran_supplier_record_balance` RPCs exist and are executable by `service_role`, not by `anon`.
- `private.baran_supplier_events` exists with its current event-type check constraint.
- `pg_cron`, `pg_net`, and `pgcrypto` are installed.
- The Vault HMAC secret required by the staged cron migration exists and meets its minimum length requirement. Secret contents were not read or exposed.
- Existing HomsCard catalog-sync and order-reconciliation cron jobs remain active; no balance-poll cron job is active.

**Still missing from production**
- Columns `balance_poll_retry_after_until` and `balance_poll_last_attempt_at` on `private.baran_supplier_api_configs`.
- RPCs `baran_verify_homscard_balance_signature`, `baran_homscard_balance_poll_claim`, and `baran_supplier_record_balance_failure`.
- The current event-type constraint does not yet allow `balance_check_failed`.

**Migration behavior requiring explicit review**
The staged migration also replaces the existing `baran_supplier_record_balance` function. Compared with the live definition, the proposed version clears `last_error` on a successful non-low snapshot and clears the Retry-After column. That change is relevant to successful poll recovery, but it changes a live shared RPC; all callers and the intended error-clearing semantics must be checked before applying it. Do not apply the migration as-is merely because the worker checks pass.


## Newly confirmed SQL/worker contract blockers (read-only PR review, 2026-12-13)

A line-by-line comparison of the closed PR #694 migration candidate with this worker found that the candidate is **not deployable as written**. These are source-level findings; no SQL was applied.

1. **Claim RPC mismatch:** the worker calls `baran_homscard_balance_poll_claim`, but the candidate migration creates `baran_homscard_balance_poll_config()` and does not create the claim RPC. It also adds only `balance_poll_retry_after_until`; it does not add the documented `balance_poll_last_attempt_at` field or a lease/claim mechanism. Deploying this worker with that migration would stop at the claim step with an unavailable RPC.
2. **Failure-event constraint mismatch:** `baran_supplier_record_balance_failure` inserts event type `balance_check_failed`, but the live `private.baran_supplier_events` constraint currently excludes that value, and the candidate migration does not update the constraint. The supposedly durable failure write would therefore fail.
3. **Cron activation mismatch:** the candidate migration calls `cron.schedule` directly for the five-minute job. It does not create the job paused or wait for a successful worker deployment/read-only verification. Applying it would activate polling immediately, contrary to the stated safety gate.
4. **Shared RPC replacement:** the candidate replaces `baran_supplier_record_balance` even though the recovered live behavior must remain unchanged. Keep this function body and grants intact; design narrow additive polling RPCs instead.

These blockers explain why PR #718 remains unmerged and why no migration, worker deployment, or cron activation is authorized. The next SQL design must add a real atomic claim/lease contract, reconcile the event constraint safely, keep the schedule disabled until explicit activation, and leave the established balance RPC unchanged. All of that remains subject to the unrecovered bootstrap-schema gate.

## Activation gate

Production activation remains blocked until the dedicated SQL migration is reconciled against the independently recovered production bootstrap schema and the shared-RPC behavior above is approved. Keep the scheduler paused until the Edge Function is deployed and verified. Do not deploy the worker or activate a balance schedule before those gates pass.

No purchase, supplier order, wallet, price, margin, mapping, customer visibility, or settlement path is changed by this PR.

## Shared balance RPC compatibility decision

The archived production definition of `baran_supplier_record_health_check` clears `last_error` on a successful transport check. The archived production definition of `baran_supplier_record_balance` then writes the low-balance warning when the newly recorded snapshot is low, while preserving the existing error text for a non-low snapshot. The current connector also calls health first and balance second (covered by its existing regression test).

Therefore the scheduled worker's health-then-balance order is required, and the proposed migration must **not replace** `baran_supplier_record_balance` merely to clear stale errors or retry state. Keep the existing shared RPC body and grants unchanged. Retry-after and attempt tracking belong in the new narrow polling RPCs/columns; durable poll failure audit belongs in its separate failure RPC. This avoids changing the established connector and low-balance notification semantics.

This decision is based on the recovered production migration definition and current connector source. It does not authorize applying any migration: the bootstrap-schema reconciliation gate remains in force.

## Additional live catalog evidence (read-only, 2026-12-13)

A second catalog-only inspection captured the exact current shape of the four objects this worker depends on. This is evidence of the **current production objects**, not proof of their original bootstrap definitions.

- `private.baran_supplier_api_configs`: 22 columns, primary key `supplier_id`; FK to `public.suppliers(id)` with `ON DELETE CASCADE`, and optional `updated_by` FK to `auth.users(id)` with `ON DELETE SET NULL`. Existing checks constrain adapter to `homscard`, currency to USD/SYP, connection status to the six current states, threshold non-negative, HTTPS base URL, safe header/secret names, and relative bounded endpoint paths.
- `private.baran_supplier_balance_snapshots`: 8 columns, UUID primary key, FK to suppliers with `ON DELETE CASCADE`; checks currency USD/SYP, status in ok/low/unknown/error, and non-negative threshold.
- `private.baran_supplier_events`: 8 columns, UUID primary key; supplier FK uses `ON DELETE SET NULL`, order FK uses `ON DELETE SET NULL`; event-type check currently permits configuration, health_check, balance_check, order_submit, order_status, refund, error, and simulation; message length must be 2–500; severity is info/warning/error/critical.
- `public.suppliers`: 9 columns, UUID primary key; name and notes checks remain in place.
- RLS is enabled on all three private tables. Their table ACLs grant table access to `postgres` and `service_role`; no direct anon/authenticated table grants appeared in the catalog ACL.
- The live function definitions confirm that successful `baran_supplier_record_health_check` clears `last_error`, while `baran_supplier_record_balance` sets the low-balance warning for a low snapshot and otherwise preserves the current error text.

This additional inspection narrows the additive migration design, but does not recover the complete pre-ledger bootstrap schema or all historical dependencies. Therefore it does **not** lift the production activation gate and no SQL was applied.
