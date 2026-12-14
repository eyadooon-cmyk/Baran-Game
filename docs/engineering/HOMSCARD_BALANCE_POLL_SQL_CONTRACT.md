# HomsCard balance poll SQL contract (design only)

Status: implementation drafted in PR #718; both migrations are still unapplied. No production DDL, worker deployment, Vault secret creation, or cron activation has occurred.

## Goals and non-goals

- Provide a single, fenced polling contract matching `supabase/functions/baran-homscard-balance-poll/index.ts`.
- Poll the HomsCard reseller profile endpoint only; never submit supplier orders.
- Keep monitoring independent of `execution_enabled`.
- Preserve the existing shared RPC bodies, signatures, grants, connector call order, and purchase/settlement paths.
- Keep the schedule disabled until a separately approved activation procedure.
- Do not infer missing bootstrap definitions from the current catalog. Exact types, defaults, ownership, grants, dependencies, and constraints must be reconciled first.

## Existing worker RPC contract

The worker currently expects these exact RPC calls:

### Signature verification
`baran_verify_homscard_balance_signature(p_timestamp, p_body, p_signature)`

Expected result: boolean. Must verify a bounded timestamp window, HMAC over the exact raw body, constant-time signature comparison, and reject replayed requests. Secret lookup must use the existing approved secret store; never return secret material.

### Claim
`baran_homscard_balance_poll_claim()`

Expected result on a normal skip:
`{ success: true, claimed: false, reason, retry_at }`

Expected result on claim:
`{ success: true, claimed: true, supplier_id, claim_token, api_base_url, balance_path, auth_secret_name, auth_header_name, auth_prefix, balance_currency }`

The opaque claim token must be unpredictable and 20–200 characters. The worker refuses supplier network access unless supplier ID and token are valid.

### Atomic success
`baran_supplier_commit_balance_poll_success(p_supplier_id, p_claim_token, p_balance, p_currency, p_http_status, p_details)`

Expected result: `{ success: true, status }`. This function locks the config row, verifies that the supplied token is the current unexpired claim, then calls only the existing `baran_supplier_record_balance` RPC. It must not call `baran_supplier_record_health_check`: a balance snapshot is not a checkout connectivity probe and must never promote or otherwise change checkout `connection_status`. The balance write and lease release occur in the same transaction; if persistence fails, the transaction rolls back and the claim remains available for fenced failure handling. It must not replace either shared RPC.

### Fenced failure
`baran_supplier_record_balance_failure(p_supplier_id, p_claim_token, p_http_status, p_error_code, p_retry_after_seconds, p_transport_failed)`

Expected result: `{ recorded: true }`; stale or expired tokens must be rejected without changing state.

The function locks the config row and verifies the current unexpired token before writing. It writes only the already-allowed `error` event type, with bounded/sanitized details and a message within the live constraint. `p_transport_failed` is diagnostic metadata only; this balance-poll failure RPC does not call the checkout health RPC and never changes checkout `connection_status`. Local configuration errors, malformed supplier responses, HTTP 429, and database persistence failures therefore cannot mark checkout offline. It sets a bounded Retry-After timestamp when appropriate, releases the lease, and clears the token. It must not advance `last_balance_check_at`.

## Required state model

The design needs additive state on the existing supplier API config row:

- poll-enabled flag, default false;
- last-attempt timestamp;
- lease expiry timestamp;
- opaque current claim token;
- existing Retry-After timestamp, if independently confirmed and compatible.

Exact SQL names/types/defaults are deliberately not prescribed here. They must be selected only after the production bootstrap schema and all dependent objects are independently reconciled.

## Claim algorithm

Within one transaction and row lock:

1. Select the one active HomsCard supplier config.
2. Return a skip result if supplier inactive, integration disabled, poll disabled, Retry-After still in force, or an unexpired lease exists.
3. Do not gate on `execution_enabled`; monitoring and purchase execution are separate controls.
4. Generate a cryptographically unpredictable claim token and bounded lease expiry.
5. Persist attempt timestamp, token, and lease atomically.
6. Return only the minimum endpoint/auth configuration required by the worker. Never return credentials or secret values.

A cooldown timestamp alone is insufficient. Every later success/failure write must carry the token so an expired worker cannot overwrite a newer claim.

## Success algorithm

Within one transaction and row lock:

1. Find the config row for the supplier.
2. Reject if token is absent, does not match, or lease has expired.
3. Validate finite non-negative balance, supported configured currency, and bounded HTTP status/details.
4. Call only the existing balance-record RPC with normalized balance/currency/details. Do not call the health-check RPC: polling is a balance snapshot, not a checkout health probe.
5. Release lease and clear claim token only after the balance write succeeds.
6. Return success.

The existing balance RPC's low-balance warning semantics must remain unchanged. The polling wrapper must not change checkout health state.

## Failure algorithm

Within one transaction and row lock:

1. Reject stale, missing, mismatched, or expired token.
2. Sanitize error code and details; cap Retry-After to the worker's supported maximum.
3. Insert an event with `event_type='error'` (already allowed by the live event constraint), not a new event type.
4. Keep `p_transport_failed` as diagnostic metadata only; do not call the checkout health RPC or change checkout connection status.
5. Set Retry-After only for applicable upstream throttling/backoff.
6. Release lease and clear token.
7. Do not change the last successful balance timestamp or snapshot.

A failure to persist the failure event must be visible in Edge Function logs. Do not disguise a database-write failure as supplier transport failure.

## Scheduler and activation

- The cron job must be absent or explicitly inactive while the poll-enabled flag is false.
- Before reading the HMAC secret or calling `net.http_post`, the scheduler body must read the HomsCard config and return without sending any HTTP request unless `balance_poll_enabled=true`.
- The claim function must independently enforce poll-enabled=false, even if a scheduler is accidentally activated.
- The worker must be deployed and verified before enabling the poll flag.
- Activation must be a separate, explicit, auditable operation after read-only verification of the deployed worker, RPC signatures/grants, Vault secret reference, and inactive cron job.
- Do not modify the existing catalog-sync or order-reconciliation schedules.
- Do not repurpose the order reconciliation worker.

## Mandatory preflight evidence before writing any migration

1. Recover and independently verify the production bootstrap schema, including the nine core purchase/finance tables and all dependencies.
2. Capture exact current definitions, argument names/types, return types, owners, SECURITY DEFINER/search_path settings, grants, and dependencies for the relevant private tables and existing RPCs.
3. Verify current constraint names and allowed event types; use the existing `error` event.
4. Verify pg_cron job identity and inactive state without changing it.
5. Verify Vault secret name/reference only; never expose secret contents.
6. Check that the migration is additive and does not replace shared functions, alter purchase/settlement behavior, or change prices, products, balances, or wallets.
7. Run static SQL parsing and isolated database integration tests against a schema reconstructed from independently verified definitions.

If any item is missing, stop. Do not use a guessed bootstrap baseline.

## Required tests before approval

- Two concurrent claim attempts: exactly one receives a token.
- Poll disabled: scheduler sends no Edge Function HTTP request, no claim occurs, and no supplier HTTP request is made.
- Integration disabled or supplier inactive: no claim.
- `execution_enabled=false` does not prevent monitoring.
- Active lease and Retry-After both prevent claim.
- Expired token cannot commit success or failure after a newer claim.
- Valid token commits the balance snapshot only and leaves checkout connection health unchanged.
- Failure event uses allowed `error` type and respects message/severity constraints.
- Local config failure, invalid payload, HTTP 429, HTTP 5xx, timeout, and database failure have correct transport-health classification.
- Failure does not advance the last successful balance timestamp.
- Scheduler remains inactive by default; when invoked while polling is disabled, it returns before `net.http_post`. A test must assert the guard occurs before the HTTP call.
- Existing connector profile flow and order/purchase/settlement regression suites remain unchanged.

## Current decision

PR #694 is not a valid migration for the current worker contract. PR #718 remains draft. This proposal is documentation only; no migration has been applied, no worker deployed, no cron activated, and no supplier profile request made.

## Signed cron request replay protection (required)

Signature validity alone is not replay protection. The verifier must consume each signed request exactly once:

- Validate that `p_timestamp` is a canonical integer and falls within a short, explicit clock-skew window.
- Compute the expected HMAC over the exact raw body and the timestamp using the approved Vault secret; compare signatures in constant time.
- Derive a replay key from the authenticated request (for example, a cryptographic digest of timestamp + raw body + signature). Persist that key atomically with a uniqueness guarantee and a bounded expiry/cleanup policy.
- If the key already exists, reject the request as a replay. Concurrent duplicate requests must not both pass verification.
- Do not rely on an in-memory cache, a timestamp-only check, or the later supplier claim lock as a substitute: signature verification must be single-use before the worker reaches the claim RPC.
- Keep replay records free of raw secrets and avoid storing the request body unless strictly necessary.

The exact replay-ledger table, index, retention, ownership, RLS, and grants must be selected only after the bootstrap-schema gate is resolved. Add database tests for first-use acceptance, duplicate rejection, concurrent duplicate rejection, expired-window rejection, malformed timestamp rejection, and invalid-signature rejection. The worker must fail closed if replay verification is unavailable.


## Cron caller and signature wire contract (required; caller not implemented yet)

A repository-wide source search found no caller for `baran_verify_homscard_balance_signature`, no scheduler for `baran-homscard-balance-poll`, and no production verifier RPC. The Edge Function alone therefore cannot run periodically. Do not treat the worker or this SQL contract as a working monitor until the caller exists and is tested.

When the bootstrap gate is cleared, implement the caller as a separate, inactive-by-default cron job:

- Use a dedicated Vault secret named `baran_homscard_balance_poll_hmac`; do not reuse the order-reconciliation HMAC secret.
- The body must be constructed once as a PostgreSQL `jsonb` value (`jsonb_build_object('source','cron')`); derive the signed text from that same value's `::text` serialization, and pass the same `jsonb` value to `net.http_post`. Do not hand-sign a compact JSON literal while sending a JSONB-serialized body: PostgreSQL JSONB text includes canonical spacing (for example, `{"source": "cron"}`). Verify the exact raw bytes observed by the Edge Function in an integration test.
- Canonical HMAC message: `timestamp + LF + POST + LF + /functions/v1/baran-homscard-balance-poll + LF + raw_body`, HMAC-SHA256, lowercase 64-character hex.
- Send headers `x-baran-timestamp` and `x-baran-signature`, plus `Content-Type: application/json`. Never include the secret in request headers or body.
- The verifier must require exactly ten decimal timestamp digits, a 64-character hex signature, body length within the worker limit, and a narrow clock-skew window. Compare all signature characters without early exit.
- Compute a digest of timestamp + raw body + signature and insert it into a replay ledger with a unique key in the same transaction that accepts the signature. Concurrent duplicates must have exactly one winner. Expired replay rows must be cleaned with a bounded policy; the verifier must not accept a duplicate merely because a cache is unavailable.
- The verifier must return true only after both signature verification and atomic one-time replay consumption succeed. Any Vault, database, or replay-ledger error fails closed.
- The cron schedule must be created inactive or only during a separate approved activation step. Its body must check `poll_enabled=false` before making any HTTP request; the claim RPC independently enforces the same gate.
- Add an end-to-end test that captures the actual HTTP body bytes, verifies signature agreement, confirms first delivery accepted, same-request replay rejected, concurrent duplicate has one winner, and disabled polling sends no request.

Until these conditions are implemented, the new worker endpoint is not schedulable. Existing order-reconciliation cron and HMAC verifier are separate and must remain unchanged.


## Supabase RPC privilege and function-hardening requirements

- All worker RPCs must be callable by `service_role` only. Explicitly revoke EXECUTE from `PUBLIC`, `anon`, and `authenticated`, then grant only to `service_role`; do not rely on default function privileges.
- Prefer `SECURITY INVOKER` with narrowly scoped grants on the required private objects. Do not add `SECURITY DEFINER` merely to bypass an ACL or RLS error.
- If Vault access genuinely requires a privileged helper, isolate that helper in the non-exposed `private` schema, require `auth.jwt()->>'role' = 'service_role'`, use `SET search_path = ''`, fully qualify every object, and revoke execution from all untrusted roles. The public RPC wrapper must not disclose secrets or replay-ledger contents.
- Pin every function's argument names/types, return type, owner, security mode, search path, and ACL in the migration review. Test that anon/authenticated calls are denied and service_role can execute the intended operations.
- Keep replay-ledger rows private and inaccessible through the Data API. Enable RLS as defense in depth if the table resides in an exposed schema; prefer the private schema with no anon/authenticated grants.


## Existing catalog signature verifier is not reusable

A read-only inspection of production confirmed that `public.baran_verify_homscard_catalog_signature(text,text,text)` is a separate verifier for the catalog-sync route. It reads the existing `baran_homscard_reconcile_hmac` Vault secret, validates a five-minute timestamp window, and signs the catalog-sync path. It does not consume a one-time replay key, and its comparison is ordinary text equality. Its observed routine privileges are limited to `postgres` and `service_role`.

Do not call it from the balance poll worker or change it as part of this work. The balance monitor requires its own dedicated Vault secret, route-bound signature, constant-time comparison, and atomic replay consumption. Existing catalog-sync and reconciliation jobs must remain unchanged.


## Production inventory recheck (read-only; 2026-12-13)

The following facts were rechecked directly against the production catalog after the worker contract was drafted. They are current-state observations only, not a reconstructed bootstrap schema and not permission to change production:

- `private.baran_supplier_api_configs` has 22 columns. The HomsCard row currently has `integration_enabled=true`, `execution_enabled=true`, `auth_header_name='api-token'`, `auth_secret_name='HOMSCARD_API_TOKEN'`, `balance_path='/profile.php'`, and `balance_currency='USD'`.
- The table has no poll-enable, poll-attempt, lease-expiry, claim-token, or Retry-After column. It also has no existing Retry-After state to reuse. The previously observed balance timestamp remains `last_balance_check_at`; do not repurpose it as a poll-attempt timestamp.
- The only Vault secret name matching HomsCard is `baran_homscard_reconcile_hmac`. No dedicated `baran_homscard_balance_poll_hmac` secret is present. Secret values were not selected or exposed.
- The only active HomsCard cron jobs are `baran-homscard-catalog-sync-30m` and `baran-homscard-reconcile-every-minute`. Their schedules and commands were inspected read-only and must remain unchanged. No balance-poll cron job exists.
- The production HomsCard row's recorded `last_balance_check_at` is `2026-12-13 01:20:59.591259+00`. This is a stored snapshot timestamp, not a live supplier API result; no profile request was made during this inventory check.

Consequences:

1. Do not invent or silently reuse a Retry-After column; the additive state design must include its own explicitly named, bounded backoff state if required by the final SQL contract.
2. Do not reuse `baran_homscard_reconcile_hmac` for the balance worker. Provision and verify a dedicated Vault secret only in a separately approved activation step.
3. Do not edit either active cron job. The future balance caller must be a separate inactive-by-default job.
4. The bootstrap-schema recovery gate remains open. This inventory does not establish original table definitions, dependencies, ownership, or grants and therefore does not authorize migration generation or application.


## Additional live object-definition inventory (read-only; 2026-12-13)

Direct production catalog inspection also captured these exact current definitions for the monitor's existing persistence objects. This is useful for additive-contract review but does not close the bootstrap gate:

### Existing RPC definitions

- `public.baran_supplier_record_health_check(uuid, boolean, integer, text) RETURNS jsonb`
  - owner `postgres`, `SECURITY DEFINER`, `SET search_path TO ''`
  - ACL observed: `postgres` and `service_role` EXECUTE only
  - Locks the supplier config row, updates connection status and health timestamp, writes a `health_check` event, and may create admin notifications on status transition. On healthy result it clears `last_error`; on failure it stores a bounded message.
- `public.baran_supplier_record_balance(uuid, numeric, text, jsonb) RETURNS jsonb`
  - owner `postgres`, `SECURITY DEFINER`, `SET search_path TO ''`
  - ACL observed: `postgres` and `service_role` EXECUTE only
  - Locks the same config row, validates non-negative balance and USD/SYP currency, writes a balance snapshot, updates `last_balance` and `last_balance_check_at`, emits `balance_check`, and may create admin notifications on low-balance status transitions.
- The existing `public.baran_verify_homscard_catalog_signature(text,text,text)` remains a separate catalog verifier using the reconciliation secret and a five-minute timestamp window; it has no replay consumption and ordinary text equality. Do not reuse or modify it.

**Important transactional implication:** the proposed success RPC must invoke health then balance inside one transaction. This preserves current ordering and causes both writes and their existing event/notification side effects to commit or roll back together. The health RPC can clear `last_error`, after which the balance RPC restores the low-balance warning if the resulting snapshot is low. Do not bypass these established semantics with direct table writes.

### Existing event and snapshot structures

- `private.baran_supplier_events`: `id uuid NOT NULL DEFAULT gen_random_uuid()`, nullable `supplier_id uuid` and `order_id uuid`, `event_type text NOT NULL`, `severity text NOT NULL DEFAULT 'info'`, `message text NOT NULL`, `details jsonb NOT NULL DEFAULT '{}'`, `created_at timestamptz NOT NULL DEFAULT now()`.
- Live event constraints: event type allows exactly `configuration`, `health_check`, `balance_check`, `order_submit`, `order_status`, `refund`, `error`, `simulation`; severity allows `info`, `warning`, `error`, `critical`; message length must be 2–500 characters.
- `private.baran_supplier_balance_snapshots`: `id uuid NOT NULL DEFAULT gen_random_uuid()`, `supplier_id uuid NOT NULL`, nullable `balance numeric`, `currency text NOT NULL`, `threshold numeric NOT NULL DEFAULT 0`, `status text NOT NULL`, `checked_at timestamptz NOT NULL DEFAULT now()`, `details jsonb NOT NULL DEFAULT '{}'`.
- Both objects, and `private.baran_supplier_api_configs`, have RLS enabled, FORCE RLS disabled, and one deny-clients policy each. No triggers were returned for these three tables in the current information_schema trigger inventory.

### Review implications

- Failure audit must insert `event_type='error'`, with severity and message respecting the exact live checks above. No new event type is needed.
- Failure persistence must not call the success balance RPC or advance `last_balance_check_at`.
- The current success/health RPCs already produce events and sometimes notifications. The new fenced wrapper must not duplicate those effects by also inserting success/health events or notifications itself.
- The live inventory does establish the exact current definitions, columns, constraints, ownership, security mode, search_path, and service_role-only EXECUTE ACLs for the directly used supplier config/event tables and shared health/balance RPCs. That is sufficient to draft a narrowly additive migration for these objects without treating the 2026-11-11 pre-HomsCard backup as a supplier baseline. It does not prove the entire historical bootstrap or authorize production application; the new migration must first pass isolated rehearsal and protected CI.


### Exact live access policies and table ACLs

A further read-only production check confirmed:

- All three private supplier tables are owned by `postgres`.
- Table ACLs observed on each: `postgres` has full table privileges; `service_role` has table DML privileges.
- Each table has one permissive RLS policy applying to `anon` and `authenticated`, command `ALL`, with both `USING(false)` and `WITH CHECK(false)`.
- No table triggers were found in the current trigger inventory.

Any new replay-ledger table must be equally private: owner/ACL/RLS and policy behavior must be explicitly specified and tested. Do not copy broad table DML grants to client roles. The current RLS policy is deny-client defense in depth; it is not a substitute for precise RPC EXECUTE ACLs.


## Implemented fenced SQL and scheduler draft (2026-12-13)

Two new migrations are now present in this PR:

- `20261213210000_homscard_balance_poll_fenced_contract.sql`: adds a dedicated `balance_poll_enabled=false` switch, a two-minute claim lease, a cryptographically random fencing token, a five-minute attempt throttle, a private replay ledger, and the four worker RPCs. The verifier uses only `baran_homscard_balance_poll_hmac`, rejects duplicate signed requests, and fails closed if the secret or replay ledger is unavailable. The atomic success RPC calls the existing health RPC first and existing balance RPC second in the same transaction. The legacy four-argument failure RPC overload and its existing grants are preserved pending an audit of external consumers; the new worker failure RPC requires the current claim token.
- `20261213210500_homscard_balance_poll_scheduler_inactive.sql`: adds a five-minute pg_cron caller using the dedicated Vault secret and signs the exact JSONB body sent to the Edge Function. It creates the job and immediately leaves it inactive. Before reading the secret or sending the internal Edge Function request, the job checks `private.baran_supplier_api_configs.balance_poll_enabled`; when false or missing, it returns without `net.http_post`. The claim RPC independently blocks polling while `balance_poll_enabled=false`.

The migration deliberately does not replace `baran_supplier_record_health_check` or `baran_supplier_record_balance`, change their grants, or alter the ten-minute checkout freshness / low-balance-but-sufficient rules.

### Remaining deployment gates

1. Rehearse the fenced contract migration against the isolated `Baran-Restore-Test` project, which contains the earlier HomsCard staging schema. The rehearsal is not evidence that the staging database is identical to production; it verifies the new additive objects and function call contracts.
2. Run the new SQL-contract regression tests and all protected CI.
3. Deploy `baran-homscard-balance-poll` with `verify_jwt=false` because its entry point is authenticated by the dedicated HMAC verifier; it must remain undeployed until the migration is approved.
4. Create a new Vault secret named `baran_homscard_balance_poll_hmac` with at least 32 random characters. Never reuse `baran_homscard_reconcile_hmac`; its contents were not read.
5. Apply the migrations only after the isolated rehearsal and production migration guard are clear. Keep both the cron job inactive and `balance_poll_enabled=false`.
6. Perform a separately approved read-only profile poll, verify the resulting snapshot and audit event, and only then consider a separate activation approval.

The 2026-11-11 backup predates the 2026-11-25 HomsCard integration migration and is not used as the HomsCard schema baseline.


## Isolated rehearsal results (2026-12-13)

The two new migrations were applied only to `Baran-Restore-Test`, never to production.

- The fenced core migration applied successfully. It created the missing token/lease/poll-enable state, private replay ledger, and fenced RPCs.
- The scheduler migration applied successfully. The five-minute job was verified as `active=false`, then explicitly unscheduled from the test project. No HTTP request was sent.
- A transaction-only runtime rehearsal verified: default-disabled claim returns `claimed=false`; missing dedicated Vault secret makes signature verification fail closed; an enabled test claim produces a 64-character token; a second claim is blocked by the active lease; a wrong token cannot record failure; a valid 429 failure records the allowed `error` event, sets bounded Retry-After, clears the lease, and does not advance `last_balance_check_at`.
- Atomic success was exercised inside a transaction after temporarily aligning the test-only health RPC body with the exact production definition. The transaction was rolled back. The test project's original health RPC definition was restored.
- The staging project is not identical to production: its original health RPC casts the UUID `entity_id` to text and fails against its own UUID column. The live production health RPC does not have that cast. This staging mismatch was not copied into the migration and is not a production defect.

Post-rehearsal state check: `balance_poll_enabled=false`, `integration_enabled=false`, no claim token, and zero poll cron jobs remaining in the test project. Production tables, functions, secrets, and cron jobs remain unchanged.

This is a successful isolated rehearsal of the additive contract and worker-facing RPC signatures, not production activation. The dedicated Vault secret is still absent, the Edge Function is not deployed, and the production cron remains absent.


Additional rehearsal checks:
- A temporary test-only Vault secret was created inside a transaction, used to sign the exact cron request, accepted once by the verifier, and rejected on the duplicate call. The transaction was rolled back; a follow-up check confirmed zero temporary secrets, zero replay rows, and zero poll cron jobs remained.
- The failure contract records a fenced `error` event and releases the lease without calling the checkout health RPC; `p_transport_failed` is retained only as diagnostic metadata. The successful balance timestamp does not advance.
- The staging health RPC's original definition and all temporary supplier/config changes were restored by transaction rollback.
