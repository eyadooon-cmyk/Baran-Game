# HomsCard Fenced Health Probe — Prototype Notes

Status: candidate-only, not deployed, not scheduled, disabled by default.

## Components

- SQL proposal: `supabase/migration-proposals/20261221_homscard_health_probe_fenced_prototype.sql`
- Edge Function prototype: `supabase/functions/baran-homscard-health-probe/index.ts`
- Pure response/request core: `supabase/functions/baran-homscard-health-probe/core.mjs`
- PostgreSQL integration test: `tests/postgres/homscard-health-probe.integration.sh`
- Worker unit tests: `tests/homscard-health-probe.core.test.mjs`

## Safety boundaries

- The probe has its own claim token, lease, retry-after state, signature verifier, and replay ledger. It does not reuse balance-poll claim or signature state.
- The worker performs only an authenticated GET to the configured HomsCard profile endpoint. It validates the response envelope but never stores or updates the returned balance.
- It does not read or write customer orders, wallets, refunds, prices, catalog rows, or purchase records.
- A successful health probe preserves a low-balance warning.
- The commit RPC rechecks `health_probe_enabled`, integration enablement, and supplier active state after the outbound request. Disabling the probe or deactivating the supplier in flight releases the lease without changing health status/timestamps or writing events/notifications.
- HTTP 429 preserves the current connection status and last successful health timestamp; retry-after is bounded to one hour.
- Expired/stale claims are rejected before health event or status writes.
- SQL remains under `migration-proposals/`; no deployable migration is added.

## Required setup before any future deployment

1. Reconcile the proposal against the exact production schema and migration ledger again.
2. Apply the proposal only to a matching disposable/staging database first.
3. Provision a distinct Vault secret named `baran_homscard_health_probe_hmac` with at least 32 characters. Do not reuse the balance-poll HMAC secret.
4. Configure the Edge Function's existing required Supabase environment and supplier API credentials. No new secret should be copied into source code.
5. Deploy the Edge Function only after SQL and Deno type-checks pass in the approved staging environment.
6. Add a separate scheduler only after explicit owner approval. The signed body is exactly `{"source": "cron"}`; the HMAC domain is POST plus `/functions/v1/baran-homscard-health-probe`.
7. Keep `health_probe_enabled=false` until separately approved and tested.

## Current validation

The disposable PostgreSQL integration suite verifies signature replay protection, strict canonical timestamp/signature lengths, disabled-by-default behavior, concurrent claims, lease fencing, disable/deactivation during flight, 429 handling, low-balance preservation, upstream outage versus supplier-side rejection distinctions, and service-role-only RPC ACLs.

The Node unit suite verifies response classification (including diagnostic-only supplier authentication/payload rejection), bounded Retry-After, and the fixed HomsCard endpoint/auth contract.

These tests do not prove a production deployment or a live supplier request. No supplier request is performed by the test suite.
