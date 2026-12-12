# HomsCard scheduled balance monitor

## Current status: inactive; stable reconciler restored

The production balance poller is **not active**. The stable `baran-homscard-reconcile` Edge Function is deployed as version 4, and the existing one-minute order-status reconciliation schedule remains unchanged.

The first poller experiment attempted direct PostgREST access to the `private` schema. Supabase rejected that request with `Invalid schema: private`. The failed poll did not create a balance snapshot or alter supplier configuration, orders, customer wallets, prices, margins, or mappings. The corrective rollback restored the stable reconciler and removed the unshippable direct-private-schema implementation.

At the latest read-only check, HomsCard remained `ready` with no stored error, but its last balance and health timestamps were `2026-12-12 00:33 UTC`, older than the ten-minute checkout freshness window. The existing checkout preparation therefore fails closed until a fresh balance snapshot is recorded by an authorized health/profile check.

## Verified existing service-only RPCs

The live database already provides the following functions, all executable by `service_role` and not by `anon` or `authenticated`:

- `baran_homscard_admin_monitor_snapshot()`: reads the HomsCard configuration, recent balance snapshots, and health/balance events. It is a read-only snapshot, not an atomic claim.
- `baran_supplier_record_balance(p_supplier_id, p_balance, p_currency, p_details)`: stores a balance snapshot, calculates `ok` / `low`, updates the successful balance timestamp, and creates low-balance/recovery notifications.
- `baran_supplier_record_health_check(p_supplier_id, p_is_healthy, p_http_status, p_error_message)`: updates the health timestamp and `ready` / `offline` status, stores a durable health event, and notifies admins on state transitions.

The private schema must not be exposed through PostgREST to make the Edge Function work.

## Exact missing interface

A safe scheduled poll still needs one narrowly scoped service-role-only atomic claim RPC. It should:

1. Lock the HomsCard configuration row in a transaction.
2. Enforce a five-minute minimum interval using a dedicated `last_balance_poll_attempt_at` field or equivalent claim record.
3. Return only the integration-enabled flag and required non-secret polling settings.
4. Avoid changing `last_balance_check_at` or the recorded balance when merely claiming a slot.
5. Reject concurrent claims and expire/release a claim safely after a bounded lease.

A failed profile request can then use the existing `baran_supplier_record_health_check(..., false, ...)` RPC to mark the connection offline and write the durable event. A successful response uses the existing balance and health RPCs. No new failure-recording RPC is required unless the reviewed implementation demonstrates a missing audit field.

## Checkout semantics that must be preserved

Production `baran_supplier_prepare_order` accepts a recent balance snapshot with status `ok` **or** `low`, then checks whether the balance is sufficient for the particular order. Production migration history includes `treat_homscard_low_balance_as_alert_not_block`.

The local, unapplied `20261208190000_homscard_selected_checkout_safety_gates.sql` requires status `ok` and balance above the threshold. Applying it unchanged would turn the low-balance warning into a hard checkout block, even if a particular order is affordable. It must not be applied unchanged.

The current checkout path also has a ten-minute balance-snapshot freshness check and requires `connection_status='ready'`. Those protections must remain unchanged or become stricter only after a reviewed, tested replacement is approved.

## Safe implementation sequence

1. Finish production/local migration reconciliation and preserve the applied migration ledger.
2. Design and review the atomic claim RPC and its dedicated attempt timestamp.
3. Add regression tests for concurrent claims, five-minute throttling, failure logging, low-balance-but-sufficient orders, and stale snapshots.
4. Rehearse the migration on an isolated database that matches the production schema.
5. Apply the migration only after the migration guard is legitimately cleared.
6. Deploy the signed read-only profile poll using the existing scheduler, keeping order-status reconciliation first.
7. Verify a fresh successful snapshot, a simulated failed health check, and that checkout remains blocked on stale data.

## Non-negotiable safety

- No changes to supplier order creation, dispatch, reconciliation settlement/refunds, customer wallets, product mappings, sale prices, or margins as part of the balance monitor.
- Do not change the existing ten-minute checkout freshness requirement.
- Do not change the low-balance alert-not-block policy.
- Do not expose the `private` schema through PostgREST.
- Do not add/activate a cron job or bypass the migration guard.
