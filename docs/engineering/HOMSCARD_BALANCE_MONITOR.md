# HomsCard scheduled balance monitor

## Status: blocked before activation

The proposed five-minute balance poll was tested against production after deployment and exposed a platform boundary: Supabase PostgREST rejects direct access to the `private` schema (`Invalid schema: private`), even when the Edge Function uses the service-role key and the database grants the role table privileges.

The attempted poller was rolled back from the live `baran-homscard-reconcile` Edge Function. The stable order-status reconciler is active again. No balance snapshot, supplier config, order, wallet, price, or mapping was changed by the failed poll attempt.

## Verified existing infrastructure

- The existing `baran-homscard-reconcile-every-minute` cron job remains active.
- It uses the existing Vault-backed, path-bound HMAC authentication for `/functions/v1/baran-homscard-reconcile`.
- The worker already has the `HOMSCARD_API_TOKEN` and optional `HOMSCARD_HMAC_SECRET` environment secrets.
- The existing public RPCs can record balance snapshots and health status:
  - `baran_supplier_record_balance`
  - `baran_supplier_record_health_check`
- The existing checkout preparation still requires a recent balance snapshot and a supplier connection status of `ready`.

## Why the implementation is paused

The monitor needs to read `integration_enabled` and `last_balance_check_at`, atomically claim a five-minute polling slot, and record a durable failure without relying on direct REST access to the private schema. No suitable public service-only read/claim RPC exists today.

Adding that safe interface requires a reviewed SQL migration. The production migration ledger is still under reconciliation, so the migration guard correctly blocks this change. Do not expose the private schema through PostgREST, weaken the checkout freshness gate, or bypass the migration guard.

## Safe next steps after migration reconciliation

1. Add a narrowly scoped service-role-only RPC for reading and atomically claiming the HomsCard balance poll slot.
2. Add a corresponding service-only failure-recording RPC that writes the error event and leaves checkout fail-closed.
3. Reuse the existing signed one-minute scheduler, polling no more than once every five minutes.
4. Keep order-status reconciliation first; defer balance polling while its three-item queue is full.
5. Verify the poll against a controlled read-only HomsCard profile response, then confirm the next scheduled cycle and checkout guard behavior.
6. Only then mark the monitor active.

## Non-negotiable safety

- No changes to order creation, supplier dispatch, order settlement/refunds, customer wallets, product mappings, sale prices, or margins.
- Do not change the existing ten-minute checkout balance freshness requirement.
- Do not enable a new cron job or modify the existing schedule for this feature.
- Do not activate monitoring until the service-only database interface is deployed and verified.
