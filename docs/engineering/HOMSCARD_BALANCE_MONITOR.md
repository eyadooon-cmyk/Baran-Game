# HomsCard scheduled balance monitor

## Scope

This worker performs one read-only request to the HomsCard reseller profile endpoint every five minutes. It records balance snapshots and health status through the existing supplier audit RPCs. It never creates or checks supplier orders and never changes customer wallets, product mappings, prices, or margins.

## Authentication

- The worker accepts only the `source: "cron"` payload.
- The scheduler signs the exact request body with the existing Vault secret `baran_homscard_reconcile_hmac`.
- A separate database verifier binds the signature to `/functions/v1/baran-homscard-balance-poll`, requires the service role, validates a 64-character HMAC-SHA256 signature, and rejects timestamps older than five minutes.
- The HomsCard API token remains in Supabase Edge Function secrets. The supplier-side HMAC header is added only when `HOMSCARD_HMAC_SECRET` is configured.

## Poll behavior

1. Read the active HomsCard supplier and its integration-enabled flag through a service-only RPC.
2. Request only `GET /reseller/profile.php` with a 15-second timeout.
3. Validate HTTP success, provider status, non-negative finite balance, and supported currency.
4. Record healthy connection state and a balance snapshot using `baran_supplier_record_balance`.
5. On failure, record a snapshot with status `error`, update the last check timestamp and error summary, and add a supplier event. The latest error snapshot causes the existing checkout freshness gate to reject the stale balance.
6. Do not retry immediately; the next five-minute scheduled run is the retry boundary. HTTP 429 is recorded as a rate-limit failure.

## Safety invariants

- Poll interval: five minutes, not more frequently.
- Existing checkout freshness requirement remains ten minutes and is not weakened.
- Monitoring does not depend on `execution_enabled`; disabling automated ordering must not disable balance visibility. The integration itself must remain enabled.
- No supplier order endpoint, reconciliation endpoint, wallet, order, customer balance, pricing, or mapping operation is called.
- The scheduled job is activated only after the Edge Function and verifier migration have both been deployed/applied.
- This PR does not deploy the Edge Function or create the production cron job. Those are separate ordered release steps.
