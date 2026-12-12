# HomsCard scheduled balance monitor

## Scope

The existing signed `baran-homscard-reconcile` Edge Function already runs every minute. This implementation adds a read-only balance-poll helper inside that worker. It calls HomsCard no more frequently than once every five minutes.

It performs only `GET /reseller/profile.php`. It never creates or checks supplier orders as part of the balance poll, and never changes customer wallets, product mappings, prices, or margins.

## Authentication and scheduling

- Reuses the existing cron job `baran-homscard-reconcile-every-minute`.
- Reuses its existing Vault-backed, path-bound HMAC authentication for `/functions/v1/baran-homscard-reconcile`.
- Reuses the existing `HOMSCARD_API_TOKEN` and optional `HOMSCARD_HMAC_SECRET` Edge Function secrets.
- No new migration, cron job, Vault secret, or signature verifier is required.
- Reads the private supplier configuration only through the existing service-role-only RPC `baran_homscard_admin_monitor_snapshot`; it does not expose the private schema through PostgREST.
- The five-minute throttle uses the newer of `last_balance_check_at` and `last_health_check_at`. Successful balance records and failed health checks both update one of these timestamps.
- Existing order-status reconciliation runs first. The profile poll is deferred whenever all three reconciliation slots are occupied. The profile request itself has an eight-second timeout.

## Poll behavior

1. Read the HomsCard integration flag, balance currency, and last-check timestamps from the service-role monitor snapshot RPC.
2. Skip if integration is disabled or a successful/failed poll or health check occurred within the previous five minutes.
3. Request only `GET /reseller/profile.php` with the existing supplier HMAC signing helper.
4. Validate HTTP success, provider status, non-negative finite balance, and supported currency.
5. On success, record the balance using `baran_supplier_record_balance` and mark health healthy using `baran_supplier_record_health_check`.
6. On failure, call `baran_supplier_record_health_check` with a failure result. This updates the supplier connection to offline, stores the error, and creates a durable supplier health event. The existing checkout preparation checks `connection_status='ready'` and then checks a balance snapshot no older than ten minutes, so it fails closed.
7. Do not retry immediately; the health-check timestamp enforces the five-minute retry boundary. HTTP 429 is treated as a failed poll and logged.

## Safety invariants

- Poll interval: at least five minutes; a poll may be deferred while the order-reconciliation queue is saturated.
- Existing checkout freshness requirement remains ten minutes and is not weakened.
- Monitoring depends on `integration_enabled`, not `execution_enabled`; disabling automated ordering does not disable balance visibility.
- The balance helper is isolated from the existing order-status reconciliation loop. It does not call `order.php`, create supplier orders, or settle/refund customer orders.
- On balance failure, supplier connection status becomes offline, blocking new automatic supplier dispatch through the existing prepare-order guard.
- No production cron changes or SQL migrations are included.
