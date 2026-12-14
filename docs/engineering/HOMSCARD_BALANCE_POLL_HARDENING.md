# HomsCard balance poll hardening

This patch hardens the scheduled, read-only balance worker before any production activation.

- Uses a pure JavaScript .mjs parser with no TypeScript-only syntax.
- Uses a dedicated poll-claim RPC in the worker contract; the previously staged SQL candidate does not yet implement that contract (see blockers below).
- Persists the balance snapshot inside one fenced atomic success RPC; polling never changes checkout connection health.
- If the atomic success RPC fails, attempts the fenced failure RPC using the same claim token and records only the already-allowed `error` event type.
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
- The existing `baran_homscard_reconcile_hmac` Vault secret belongs to the catalog/order-reconciliation signature path. A dedicated `baran_homscard_balance_poll_hmac` secret was **not** found. Do not reuse the existing secret. Secret contents were not read or exposed.
- Existing HomsCard catalog-sync and order-reconciliation cron jobs remain active; no balance-poll cron job is active.

**Still missing from production**
- No `balance_poll_*` columns on `private.baran_supplier_api_configs` (including poll-enabled, attempt, lease, token, and retry state).
- All four worker RPCs are absent: `baran_verify_homscard_balance_signature`, `baran_homscard_balance_poll_claim`, `baran_supplier_commit_balance_poll_success`, and `baran_supplier_record_balance_failure`.
- The live event constraint already allows `error`; it does not allow `balance_check_failed`, which the new design must not introduce.

**Migration behavior requiring explicit review**
The staged migration also replaces the existing `baran_supplier_record_balance` function. Compared with the live definition, the proposed version clears `last_error` on a successful non-low snapshot and clears the Retry-After column. That change is relevant to successful poll recovery, but it changes a live shared RPC; all callers and the intended error-clearing semantics must be checked before applying it. Do not apply the migration as-is merely because the worker checks pass.


## Newly verified SQL/worker contract blockers (direct source comparison, 2026-12-13)

A fresh line-by-line comparison of the closed PR #694 migration file with the current PR #718 worker corrected earlier inaccurate notes. These are source-level findings only; no SQL was applied.

1. **The claim RPC exists, but it does not issue a fencing token.** The candidate creates `baran_homscard_balance_poll_claim()`, which matches the worker's RPC name. However, it only uses `balance_poll_last_attempt_at` as a four-minute cooldown and returns no `claim_token` or lease. The current worker requires a 20–200 character `claim_token` before contacting HomsCard, so with this candidate it would stop after claim validation and make no supplier request. A cooldown is not a fencing mechanism.
2. **The failure RPC signature is incompatible and unfenced.** The candidate function accepts supplier ID, HTTP status, error code, and retry seconds, but the worker also passes `p_claim_token` and `p_transport_failed`. It cannot satisfy the worker contract, and it has no token check to reject stale workers.
3. **The atomic success RPC is missing.** The worker calls `baran_supplier_commit_balance_poll_success`, but the candidate migration does not define it. That RPC must validate the current claim token and record the balance snapshot without calling the shared health RPC or changing checkout readiness.
4. **Failure-event constraint:** the candidate expands the live event constraint to permit `balance_check_failed`. That is internally consistent with its own failure function, but differs from the safer PR #718 contract, which uses the already-allowed `error` event with structured details. Prefer the existing allowed event type and avoid changing the shared constraint.
5. **Scheduler behavior was previously described inaccurately.** The candidate does call `cron.schedule`, but in the same migration block it then sets the newly created job's `active=false`. So the candidate does not leave that job active immediately after the migration. It still lacks the separate `poll_enabled=false` state/claim gate described by the newer design; verify the disabled job and activation process explicitly before adopting any schedule changes.
6. **Shared RPC replacement:** the candidate replaces `baran_supplier_record_balance`, changing established `last_error` and retry-state behavior. Keep its live body and grants intact; design narrow additive polling RPCs instead.

The candidate is still incompatible with PR #718 and must not be applied as-is. The correct next SQL design needs an atomic claim/lease/token, matching fenced success and failure RPCs, allowed error-event writes, a verified disabled-by-default scheduler, and no replacement of the shared balance RPC. All production DDL remains blocked by the unrecovered bootstrap-schema gate.

## Activation gate

Production activation remains blocked until the dedicated SQL migration is reconciled against the independently recovered production bootstrap schema and the shared-RPC behavior above is approved. Keep the scheduler paused until the Edge Function is deployed and verified. Do not deploy the worker or activate a balance schedule before those gates pass.

No purchase, supplier order, wallet, price, margin, mapping, customer visibility, or settlement path is changed by this PR.

## Shared balance RPC compatibility decision

The archived production definition of `baran_supplier_record_health_check` clears `last_error` on a successful transport check. The archived production definition of `baran_supplier_record_balance` then writes the low-balance warning when the newly recorded snapshot is low, while preserving the existing error text for a non-low snapshot. The current connector also calls health first and balance second (covered by its existing regression test).

The established interactive connector's health-then-balance order remains unchanged. The scheduled poller has a different contract: it must call the balance-recording RPC only, never the health RPC, because health checks update `connection_status` and `last_health_check_at`, which checkout relies on. Keep both existing shared RPC bodies and grants unchanged. Retry-after and attempt tracking belong in the new narrow polling RPCs/columns; poll failures belong in the separate error-event path.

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


## Required replacement SQL/worker contract (design only; not production SQL)

The next implementation must be designed as one matching contract. Do not copy the PR #694 migration and patch it incrementally.

### 1. Atomic claim and fencing

**Worker contract now updated to require fencing:**
- Claim RPC must return `claimed=true`, `supplier_id`, and an opaque `claim_token` (20–200 characters). The worker refuses to contact HomsCard if the token is absent or malformed.
- Successful persistence calls `baran_supplier_commit_balance_poll_success`, passing the claim token and normalized profile. This narrow RPC validates the current token under row lock and records the balance snapshot only. It must not call the shared health RPC or change checkout readiness. Neither shared RPC body or grant is replaced.
- Any poll failure calls `baran_supplier_record_balance_failure` with the same claim token, bounded Retry-After, and `p_transport_failed`. The RPC validates the current token, writes an allowed `error` event, stores transport classification only as diagnostic metadata, and releases the lease. It never changes checkout connection health. A stale token must be rejected.
- The worker never calls the shared health RPC directly. The fenced success RPC alone records the snapshot; all writes reject stale claims.


- Add only additive polling state to `private.baran_supplier_api_configs`: a last-attempt timestamp, a lease expiry, and an opaque claim token (plus the existing Retry-After timestamp). Exact names/types/defaults must be checked against the recovered bootstrap schema before any migration is authored.
- `baran_homscard_balance_poll_claim()` must lock the single active HomsCard config row, atomically check supplier active + integration enabled + poll enabled + Retry-After + current lease, and either return a skip reason or issue a fresh claim token and lease. It must not depend on `execution_enabled`; monitoring should remain independent of purchase execution.
- A claim token is a fencing token, not just a mutex. The worker must pass it to every poll-specific success/failure write. A stale worker whose lease has expired must not be able to persist a result after a newer claim has been issued.
- The worker calls only the narrow `baran_supplier_commit_balance_poll_success(..., p_claim_token, ...)` RPC. The production implementation validates the live token under row lock and calls only the existing `baran_supplier_record_balance` RPC. It does not call `baran_supplier_record_health_check`; therefore polling cannot mark checkout ready or offline. Do not replace either shared RPC body or grants.
- The failure RPC must also require and validate the claim token, record the failure, set bounded Retry-After state where applicable, and release/expire the claim. It must never advance `last_balance_check_at`.

### 2. Failure event compatibility

- The live `private.baran_supplier_events` event-type constraint currently allows `error` but not `balance_check_failed`. The safest initial design is to use the already-allowed `error` event type and add structured details such as `source=homscard_scheduled_profile_poll`, `error_code`, and `http_status`. This avoids changing a shared constraint merely to introduce a new label.
- If a dedicated `balance_check_failed` type is later required, first capture the exact live constraint name and full definition, then add it without removing or weakening any existing allowed values. Test the constraint and failure RPC together.
- Failure event writes must be best-effort but explicit in logs if they fail; a logging failure must not mark a healthy supplier transport offline.

### 3. Disabled-by-default scheduler

- The migration must not call `cron.schedule` in a way that sends requests immediately after migration.
- Store an explicit `poll_enabled=false` state. The claim RPC must return `poll_disabled` until an explicit, separately reviewed activation step flips it.
- The cron SQL must check the disabled flag before making an HTTP request, or the schedule must be created only by the explicit activation step. Prefer no active network schedule until the function has been deployed and the signed endpoint has passed an isolated non-purchase verification.
- Keep the existing catalog-sync and order-reconciliation schedules untouched.

### 4. Contract-level test matrix required before review

- Two simultaneous claims: exactly one receives a token.
- Disabled integration, inactive supplier, disabled polling, and active Retry-After each skip without a supplier request.
- An expired lease permits a new claim; the old token is rejected by both success and failure RPCs.
- A valid success token records the balance snapshot exactly once and leaves checkout connection health unchanged.
- A balance write failure rolls back the success transaction; a valid failure token records an allowed event and does not advance the successful snapshot timestamp.
- HTTP 429 stores a bounded Retry-After; no poll response changes checkout connection health.
- Migration test proves the scheduler sends no HTTP request while disabled and leaves all existing cron jobs unchanged.
- Static and database tests prove no order, checkout, dispatch, settlement, wallet, price, margin, mapping, or visibility mutations.

This section is an engineering contract only. It adds no SQL migration, does not alter production schema, does not deploy the worker, and does not activate a cron job. The unrecovered bootstrap baseline remains a hard stop for all production DDL.


## Second exact production catalog confirmation (read-only, 2026-12-13)

- `private.baran_supplier_api_configs` currently has 22 columns. The exact existing fields relevant to this worker are `supplier_id uuid`, `integration_enabled boolean NOT NULL DEFAULT false`, `execution_enabled boolean NOT NULL DEFAULT false`, `last_balance_check_at timestamptz`, `last_error text`, and `updated_at timestamptz NOT NULL DEFAULT now()`. No `balance_poll_*` columns exist yet.
- The exact live event constraint is `baran_supplier_events_event_type_check`; it permits `configuration`, `health_check`, `balance_check`, `order_submit`, `order_status`, `refund`, `error`, and `simulation`. The candidate failure RPC should use `event_type='error'` and must not invent `balance_check_failed`.
- Existing live functions are `baran_supplier_record_health_check(uuid,boolean,integer,text)` and `baran_supplier_record_balance(uuid,numeric,text,jsonb)`. The proposed fenced functions are not present in production.
- Current HomsCard cron jobs remain exactly `baran-homscard-catalog-sync-30m` (active, every 30 minutes) and `baran-homscard-reconcile-every-minute` (active, every minute). No balance-poll job exists. Both existing jobs must remain untouched.
- The new monitor must remain independent of `execution_enabled`; it is governed by integration enablement, supplier active state, and a separate explicit `poll_enabled=false` default.

This query was read-only. No production table, function, constraint, secret, or cron job was changed.


## Additional transport hardening

- The public cron endpoint now reads the incoming request body as a bounded byte stream (2 KB maximum) before JSON parsing, rather than buffering an unbounded body with `req.text()`.
- The HomsCard profile response is read as a bounded byte stream (100 KB maximum); declared oversized responses are cancelled before reading, oversized streamed responses are cancelled during reading, and malformed UTF-8 is rejected.
- Interrupted supplier response streams are classified as transport failures, while oversized or malformed payloads remain data/protocol failures.
- The outbound endpoint rejects nonstandard ports and is pinned to HTTPS `homscard.com/reseller/profile.php`; the authentication header is pinned to the live configured `api-token` header name.


## Corrected live preflight (read-only recheck, 2026-12-13)

A direct production SQL recheck queried only metadata: information_schema.columns, pg_proc, cron.job, and Vault secret names. It did not select secret contents or modify production.

- No column matching balance_poll% exists on private.baran_supplier_api_configs.
- None of the four worker RPCs exists: signature verifier, claim, atomic success, or fenced failure.
- The only matching HomsCard/Baran HMAC Vault secret found was baran_homscard_reconcile_hmac. No baran_homscard_balance_poll_hmac was found. The existing reconciliation secret must not be reused for this new route.
- The only active HomsCard schedules remain baran-homscard-catalog-sync-30m and baran-homscard-reconcile-every-minute. No balance-poll schedule exists.

This supersedes any earlier wording in this document implying that the dedicated balance-poll HMAC secret or some polling state/RPC objects already exist. The production activation gate remains closed; no secret, schema, function, or cron object was changed by this recheck.


## Confirmed production purchase-preparation gate (read-only function-definition inspection, 2026-12-13)

The live definition of `public.baran_supplier_prepare_order(uuid)` was inspected directly with `pg_get_functiondef`; no function was executed and no data was changed.

- It selects the latest `private.baran_supplier_balance_snapshots` row only when `checked_at >= now() - interval '10 minutes'`.
- If no qualifying snapshot exists, or its status is not `ok`/`low`, it sets `order_fulfillment.dispatch_state='manual_review'` with the reason that a recent safe supplier balance check is missing, and returns before queueing.
- It also compares the snapshot balance against estimated order cost and sends insufficient balance to `manual_review`.
- If checks pass, this database function queues/prepares an attempt and records an event explicitly stating that the order was prepared but not sent from the database. It does not itself call HomsCard.

Therefore, the stale-snapshot rule is a confirmed direct blocker in the order-preparation function, but removing it alone is unsafe. The actual external dispatch worker, its idempotency behavior, supplier rejection handling, and refund/uncertain-result paths must be traced and tested before changing the guard. Do not claim that the supplier's live response already decides acceptance until that dispatch path is independently verified. Preserve the insufficient-balance safety control unless a separately proven safe alternative exists.


## Verified external dispatch boundary (read-only source review, 2026-12-13)

The `main` branch `supabase/functions/baran-order-gateway/index.ts` was reviewed alongside the live preparation function. The selected checkout path invokes the preparation RPC and then calls `homscardDispatchOrder`; the gateway is the actual external HomsCard dispatcher.

- It sends `POST /reseller/order.php` with the persisted supplier UUID and selected SKU/quantity/input.
- It checks the same UUID through `/check.php` for duplicates or uncertain create outcomes.
- Confirmed supplier rejection codes are finalized as failed/refunded through the established idempotent finalization RPC; ambiguous outcomes remain `awaiting_supplier` and are not resent or auto-refunded.
- Successful completion requires a matching supplier UUID, validated reference/cost/quantity, and delivery content before finalization.

This confirms the safe near-term remedy is to keep the existing ten-minute freshness and balance-sufficiency guards intact, and make the independent read-only profile poll refresh snapshots on a reliable schedule (target every five minutes). The poller must never submit `/order.php`. If monitoring cannot produce a fresh snapshot, checkout should continue to fail closed rather than bypassing the guard. This achieves the intended customer benefit without weakening the purchase safety checks.


## Current production snapshot — read-only, 2026-12-13 21:01 UTC

The live `baran_homscard_admin_monitor_snapshot()` was queried with a service-role claim inside a rolled-back read-only transaction.

- Connection status: `ready`.
- Last recorded balance: `18.78 USD`.
- Low-balance alert threshold: `5 USD`.
- Last successful balance snapshot: `2026-12-13 01:20:59 UTC` (about 19 hours 40 minutes old at the time of this check).
- Last successful health check: `2026-12-13 01:20:59 UTC`.
- No stored supplier error at that snapshot.

The connection's `ready` label does not make the balance snapshot fresh. The existing ten-minute checkout freshness guard therefore remains stale and will fail closed until an authorized fresh profile/balance check is recorded. No supplier request was sent during this inspection.


## Scoped baseline decision update (2026-12-14)

The earlier blanket statement that the pre-ledger bootstrap must be recovered before this poller can proceed was too broad. For this isolated feature, the required target is an already-existing production table and a set of currently installed extensions—not a reconstructed initial database.

A fresh read-only production query on 2026-12-14 verified:

- `private.baran_supplier_api_configs` currently exists with 22 columns; its current columns include the supplier ID, adapter key, endpoint/auth configuration, currency, integration/execution flags, connection state, current balance/health fields, and timestamps.
- None of the five poll-state columns exists yet.
- None of the four poll-specific RPCs exists yet.
- The private replay table and dedicated poll cron job do not exist yet.
- `pg_cron`, `pg_net`, and `pgcrypto` are already installed.

The candidate migration adds only poll-specific state to that verified current table, creates a private replay table, and defines four new poll-specific RPCs. A source scan confirms it does not replace any existing function or change an existing RPC signature. The success RPC calls the existing balance-recording RPC only; it does not call the checkout health RPC. The disposable PostgreSQL integration exercises the migration and worker contract, including concurrent claim fencing, stale-token rejection, scheduler inactivity, disabled-no-request behavior, and the correctly signed request after explicit enablement.

**Decision:** recovery of the original pre-ledger bootstrap is not a prerequisite for reviewing or preparing this isolated additive poller migration. This does not establish a general baseline for other migrations and does not authorize production DDL. Production application, Edge Function deployment, dedicated Vault secret creation, enabling the poll flag, and cron activation remain separate steps requiring explicit approval and a reviewed rollout.

No production data, schema, cron job, secret, supplier endpoint, order, wallet, price, or checkout state was changed during this verification.
