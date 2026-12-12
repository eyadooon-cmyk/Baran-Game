# HomsCard scheduled balance monitor

## Scope

The existing signed `baran-homscard-reconcile` Edge Function already runs every minute. This implementation adds a separate read-only balance-poll helper inside that worker. It checks the existing supplier configuration timestamp and calls HomsCard no more than once every five minutes.

It performs only `GET /reseller/profile.php`. It never creates or checks supplier orders as part of the balance poll, and never changes customer wallets, product mappings, prices, or margins.

## Authentication and scheduling

- Reuses the existing cron job `baran-homscard-reconcile-every-minute`.
- Reuses its existing Vault-backed, path-bound HMAC authentication for `/functions/v1/baran-homscard-reconcile`.
- Reuses the existing `HOMSCARD_API_TOKEN` and optional `HOMSCARD_HMAC_SECRET` Edge Function secrets.
- No new migration, cron job, Vault secret, or signature verifier is required.
- The five-minute interval is enforced using `last_balance_check_at` from the existing supplier configuration. The profile request is deferred whenever all three existing order-reconciliation slots are occupied, so order status checks keep priority.

## Poll behavior

1. Read only the HomsCard integration flag, last balance check timestamp, threshold, and currency from the private supplier configuration using the existing service-role worker.
2. Skip if integration is disabled or a successful/failed poll was recorded within the previous five minutes.
3. Request only `GET /reseller/profile.php` with the existing supplier HMAC signing helper.
4. Validate HTTP success, provider status, non-negative finite balance, and supported currency.
5. On success, record the balance using `baran_supplier_record_balance` and mark health healthy using `baran_supplier_record_health_check`.
6. On failure, mark the supplier offline using the existing health RPC and persist the failed poll timestamp/error in the private supplier configuration. The health RPC also writes a durable supplier event. The existing checkout preparation checks `connection_status='ready'` before it checks the balance snapshot, so offline status blocks dispatch even if an older snapshot remains in the table.
7. Do not retry immediately; the next five-minute due check is the retry boundary. HTTP 429 is treated as a failed poll and logged.

## Safety invariants

- Poll interval: no more frequently than every five minutes; a poll may be deferred while the order-reconciliation queue is saturated.
- Existing checkout freshness requirement remains ten minutes and is not weakened.
- Monitoring depends on `integration_enabled`, not `execution_enabled`; disabling automated ordering does not disable balance visibility.
- The balance helper is isolated from the existing order-status reconciliation loop. It does not call `order.php`, create supplier orders, or settle/refund customer orders.
- On balance failure, supplier connection status becomes offline, which blocks new automatic supplier dispatch through the existing prepare-order guard.
- No production cron changes or SQL migrations are included.
