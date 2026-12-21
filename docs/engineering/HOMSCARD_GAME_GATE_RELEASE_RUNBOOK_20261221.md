# HomsCard game-scoped controls and lock-order release runbook

**Status:** proposal only — not approved for production  
**PR:** #797 — Draft, open, unmerged (standalone HomsCard candidate; earlier #775 evidence is historical)  
**Production project:** `Baran-Game`  
**Candidate bundle:** `supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_bundle.sql`

## What this change is intended to fix

1. Restore game-level purchase gates for Free Fire, PUBG, and Jawaker after the applied telecom checkout migration removed the game check from the shared helper.
2. Keep unknown/current HomsCard game routes (including Yalla Ludo and Cash Ball), telecom, and other non-target products on the existing store/supplier/product gates.
3. Make Free Fire stop affect only its seven products and eight game/product controls; do not turn off global HomsCard execution, store checkout, supplier checkout, PUBG, or Jawaker.
4. Add an explicit, audited global HomsCard execution switch with fresh health/balance readiness requirements.
5. Standardize lock order: supplier config -> preferred supplier mapping -> product -> purchase controls.
6. Keep checkout idempotency, supplier cost validation, price-floor logic, Player ID validation, and wallet/order write semantics intact.

## Evidence completed

On code head `489fd5ded822536e48ffe03f69a21a296e5201bd`:
- PostgreSQL integration: 66/66 passed on both push and PR runs.
- Exact production Free Fire launch/stop function source was exercised in disposable PostgreSQL.
- Captured production checkout RPC was exercised against the exact production stop function.
- Candidate scoped Free Fire stop, global execution switch, game-only blocking, and preserved routes passed.
- Unit tests, HomsCard live-cost integration, master engineering, admin browser, CodeQL, release safety, and real mobile browser smoke passed.

The run IDs and evidence boundaries are recorded in `HOMSCARD_GAME_GATE_AND_FREEFIRE_STOP_AUDIT_20261221.md`.

## Staging blocker

The existing `Baran-Restore-Test` project is not suitable for this rehearsal:
- It has 132 migrations versus 282 in production.
- It lacks applied production migrations `20261202132120`, `20261202173309`, and `20261214165425`.
- It contains existing audit/rate-state records and is not empty.

Do not apply the bundle there. A matching Supabase staging branch/database must first be provisioned from the current production schema. Creating a branch/project may incur compute charges; obtain owner approval for any nonzero cost before creating it.

## Required rollout order after staging approval

1. Verify the staging migration ledger matches all 282 production migrations and check required tables, constraints, triggers, and function overloads.
2. Apply the single combined SQL bundle in one transaction.
3. Verify six function signatures, SECURITY DEFINER status, service-role-only ACLs, search paths, and no PUBLIC/anon/authenticated EXECUTE.
4. Run the exact PostgreSQL integration, cost-sync concurrency, coupon/refund/idempotency tests, and game-scoped route tests against staging.
5. Deploy the updated `baran-purchase-controls` Edge Function only after the new RPCs exist.
6. Deploy the updated admin UI/module cache only after the Edge Function is ready.
7. Perform authenticated real-mobile admin smoke tests: read controls, turn a game switch off/on in staging, verify global HomsCard execution is independent, and verify unrelated routes remain available. Do not execute real supplier purchases, wallet changes, refunds, or customer orders during smoke.
8. Compare the staging schema/functions/ACLs with the approved candidate and present the exact production diff for owner approval.
9. Only after explicit approval, schedule production rollout with a read-only preflight and immediate post-deploy verification.

## Rollback requirements

Before any production rollout:
- The exact pre-change definitions for both checkout overloads, the purchase gate helper, and Free Fire launch/stop RPC were captured read-only from production in `supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_rollback_snapshot.sql`, including service-role-only ACL restoration.
- Apply and verify that rollback snapshot in disposable PostgreSQL before any production rollout.
- Record current store/supplier/game/product control values and HomsCard execution state.
- Prepare a tested rollback SQL that restores those exact function definitions and ACLs.
- Do not use a generic reverse migration or infer control values. Restore only the recorded preflight state.
- No rollback step may write wallet balances, orders, supplier attempts, customer payments, or product prices.

## Current safety boundary

No production SQL, migration, Edge Function deployment, Pages deployment, supplier call, order, wallet, refund, price, or purchase-control change has been made. All SQL proposals and the combined bundle remain under `supabase/migration-proposals/`. PR #797 remains Draft and unmerged.


## Atomic bundle CI result (2026-12-21)

The combined bundle and final ACL verification now pass in CI on code head `92850b73e6ccd8feb1c41d74a4459cc2bf5ad5ce`:
- PostgreSQL integration push run `50685424720`: success.
- PostgreSQL integration PR run `50685429182`: success.
- The combined six-function bundle applied under `psql --single-transaction`.
- The final verifier confirmed all six functions are SECURITY DEFINER and executable only by `service_role` plus owner; no PUBLIC, anon, or authenticated execution.

The full regression, real mobile browser smoke, unit tests, admin browser, master engineering, HomsCard live-cost, and CodeQL gates also passed. This remains disposable-CI evidence only.


## Rollback rehearsal completed in CI

The exact production rollback snapshot now passes in disposable PostgreSQL:
- The combined candidate bundle was applied atomically.
- Candidate function signatures and service-role-only ACLs passed.
- The rollback snapshot was then applied atomically.
- The original four production RPC definitions and ACLs were restored, and the two candidate-only execution RPCs were removed.
- PostgreSQL integration run `50686113207` passed all 73 workflow steps on code head `281117eca54c2ddc3adab899d94195764fcd1bc5`.
- All other gates on that code head passed, including full regression, real mobile browser smoke, unit tests, admin browser, master engineering, HomsCard live-cost, and CodeQL.

This validates the candidate and rollback SQL in disposable PostgreSQL only. The existing `Baran-Restore-Test` is still not a suitable matching Supabase staging environment.


## Exact-source checkout verification boundary — 2026-12-21

Correction: `tests/baran-club/sql/production-checkout-rpc-contract.integration.sql` is a BARAN CLUB-extended contract fixture and adds a test-only `catalog_fulfillment_class` guard. It is not byte-exact production source. Keep it for CLUB provenance tests, but do not use it as the sole evidence for HomsCard lock-order validation.

The new `tests/baran-club/sql/homscard-exact-production-checkout-source.integration.sql` contains the exact live helper, Free Fire launch/stop RPC, and both checkout overloads captured read-only from production. Their function bodies were compared to live `pg_get_functiondef` and all four matched exactly.

A new workflow step clones the bootstrapped disposable PostgreSQL database and replays:
1. exact production source functions;
2. original lock-race reproduction;
3. combined candidate bundle and game/cost-sync concurrency checks;
4. candidate ACL verification;
5. exact rollback snapshot and rollback verification.

This clone is local to GitHub Actions and incurs no Supabase compute cost. Its result is pending; do not treat it as passed until the run completes.

## Exact-source clone rehearsal result — 2026-12-21

The no-cost GitHub Actions clone rehearsal passed on `52532ea677bfefa06a2c3fd9a35710fbd8edf83d`:
- Exact live production function bodies were loaded into a second disposable PostgreSQL database.
- The original deadlock schedule was reproduced; the candidate common lock order passed both cost-sync and Free Fire stop concurrency.
- Both checkout overloads were tested against game-only Free Fire disable; missing game control fails closed and unrelated routes remain independent.
- The candidate bundle and exact rollback snapshot both applied atomically; ACL and restoration verifiers passed.
- PostgreSQL run `50690095396`: 74/74 steps; PR counterpart `50690100227` passed.
- Full regression/syntax, real mobile browser smoke, unit, admin browser, master engineering, HomsCard live-cost, and CodeQL gates all passed.

This clone uses the local GitHub Actions PostgreSQL service, not a paid Supabase branch. It does not replace a real Supabase staging rehearsal. PR #775 remains Draft; production remains untouched.


## Read-only production preflight and health freshness gate

Prepared `supabase/migration-proposals/20261221_homscard_scoped_controls_production_preflight_readonly.sql`. It is explicitly read-only and reports function ACLs, global/game/product controls, supplier readiness, health/balance freshness, product state, mapping anomalies, and current code-based game classification. CI now runs it against disposable PostgreSQL only.

A live read-only check found:
- HomsCard integration and global execution are currently enabled; connection status is ready.
- Balance is `8.13 USD` against a `5.00 USD` threshold, with a fresh persisted snapshot at the time checked.
- The last successful health check/event is from 2026-12-13 and is stale. The existing launch/global-enable contract requires a successful HTTP 200 health event and health timestamp within 10 minutes, plus a fresh balance snapshot.
- Before a future attempt to re-enable Free Fire or global execution, an administrator must deliberately run the existing HomsCard profile check. The scheduled balance poll is not a substitute for that health event.

No profile request was made, and no supplier or production settings were changed.


## Critical behavior change to preserve during rollout

The exact live production Free Fire launch/stop RPC currently toggles the global HomsCard `execution_enabled` flag: enabling Free Fire sets it true; stopping Free Fire sets it false. This is the source of unintended cross-game shutdown.

The candidate removes that coupling. Free Fire enable requires global execution to already be on; Free Fire stop changes only Free Fire's seven products and eight scoped purchase controls. Global execution has its own separate RPC. Do not merge this change with a policy that auto-enables the supplier globally.

## Final CI confirmation

The latest PostgreSQL PR run `50690952087` on code/workflow head `c887ad` passed **75/75 steps**, including both the read-only preflight SQL check and the exact-production-source clone rehearsal. The preflight SQL has only been executed against disposable PostgreSQL, not against production.


## Latest isolated validation — 2026-12-21

The standalone package was assembled from the HomsCard-only candidate files in PR #775 head `5cb205909625d510d297170561c178c8cb62e0a8`. The latest GitHub Actions evidence on that exact source head:
- BARAN CLUB PostgreSQL integration: all 71 substantive steps passed, including candidate bundle apply, ACL verification, exact production source clone rehearsal, and rollback verification: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247679
- Release safety gates: both regression/syntax and mobile browser jobs succeeded: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247622
- CodeQL: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247621
- HomsCard live-cost integration: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247624
- Unit tests: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247695
- Admin prototype browser tests: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247652
- Master engineering control: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247733

Evidence boundary: these runs executed on PR #775's source branch, not on this newly separated branch. The candidate SQL was applied only to disposable GitHub Actions PostgreSQL databases. The mobile job did not have an authenticated protected admin session. This package has not been applied to Supabase production or a matching Supabase staging branch.


## Standalone HomsCard PR #797 validation — 2026-12-21

This section supersedes earlier pending-status notes above for the standalone release candidate. The historical PR #775 results remain historical evidence only.

- Standalone PR: https://github.com/eyadooon-cmyk/Baran-Game/pull/797
- Exact validated head: `111f8358828509df3d2412f14efae64f2818c0ad`
- PR state at verification: open, Draft, unmerged.
- HomsCard isolated exact-source/candidate/ACL/rollback rehearsal: success, run [50695570819](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50695570819).
- PR HomsCard candidate workflow: success, run [50695576344](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50695576344).
- Release safety gates: regression/syntax and mobile browser smoke both success, run [50695576257](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50695576257).
- Master engineering control: success, run [50695576269](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50695576269).
- CodeQL: success, run [50695576295](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50695576295).

Evidence boundary: the exact-source rehearsal, candidate SQL application, ACL verification, and rollback all ran in disposable GitHub Actions PostgreSQL. The mobile smoke did not establish an authenticated protected production-admin session. No matching Supabase staging database is available; the existing Baran-Restore-Test project is not a valid baseline. No production migration, SQL, Edge Function, Pages deployment, supplier request, purchase, order, wallet, refund, price, or purchase-control change was made. Do not merge or deploy until a matching staging rehearsal and explicit owner approval are complete.


## Fail-closed execution-control UI follow-up — 2026-12-21

The standalone PR #797 received a small UI safety hardening on exact head `8785bdbd41b6eb75b1d5a7e22a712dbe0e488ff4`:
- The global HomsCard execution toggle starts disabled.
- It becomes actionable only after the snapshot RPC returns both `success=true` and `available=true`.
- A failed/unknown execution snapshot keeps the toggle disabled and clears its pressed-state indication.
- Added regression assertions for these fail-closed conditions.

Exact-head checks:
- HomsCard scoped release candidate, including exact production-source/candidate/ACL/rollback rehearsal: success, [run 50697106661](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50697106661).
- Release safety gates: success, [run 50697106667](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50697106667). Full regression/syntax **25/25**; free Chromium inspected all 24 admin panels and ran public storefront responsive/accessibility audits.
- Master engineering control: success, [run 50697106654](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50697106654).
- CodeQL: success, [run 50697106700](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50697106700).
- Cloudflare Pages preview for this exact head: [https://homscard-scoped-release-cand.baran-game.pages.dev](https://homscard-scoped-release-cand.baran-game.pages.dev).

Important coverage boundary: the isolated Chromium inspection used a test fixture and did not authenticate to the protected live admin session. The authenticated live-admin inspection step was skipped because no protected session was configured. No production SQL/migration/Edge Function deployment, supplier call, order, purchase, wallet or refund action occurred. PR #797 remains open, Draft, and unmerged. Matching staging and explicit owner approval remain required before any production rollout.


## Independent fail-closed browser acceptance — 2026-12-21

Validated HomsCard execution-control UI hardening on exact code/test head `b9af064de3b2aca740cac64afdbbd2076ad22db3`:
- Global execution control starts disabled and requires a complete snapshot: `success=true`, `available=true`, boolean `integration_enabled`, boolean `execution_enabled`, and string `connection_status`.
- An unavailable, malformed, or failed execution snapshot leaves the execution toggle disabled.
- Purchase-control snapshot failure is isolated: the independently verified execution snapshot can still render; an unavailable execution snapshot does not prevent the independent purchase-control list from loading.
- Added real Chromium interaction tests using a local mock Supabase client only (no network, supplier, production database, wallet, order, or purchase activity). Five cases passed: unavailable snapshot, incomplete snapshot, execution RPC error, purchase-controls RPC error with independent execution success, and complete valid snapshot.

Exact-head CI evidence:
- HomsCard exact-production-source/candidate/ACL/rollback rehearsal: success, [run 50698223682](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50698223682).
- Release safety gates: success, [run 50698223717](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50698223717). Full regression/syntax checks completed **25/25**; free Chromium static inspection of all 24 admin panels and the five HomsCard fail-closed interaction cases passed; visual baseline comparison passed; public mobile smoke and storefront responsive/accessibility audits passed.
- Master engineering control: success, [run 50698223686](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50698223686).
- CodeQL: success, [run 50698223750](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50698223750).
- Exact code preview: [https://422b531c.baran-game.pages.dev](https://422b531c.baran-game.pages.dev).

Coverage boundary remains unchanged: no authenticated protected admin session was configured, so the real live-admin acceptance step was skipped. The isolated Chromium tests use mock data and do not establish production admin permissions. The candidate remains Draft/unmerged; no production migration, SQL, Edge Function deployment, supplier request, purchase, order, wallet, refund, or control change was made. Matching staging and explicit owner approval remain required before production rollout.



## Final standalone candidate validation and protected session acceptance — 2026-12-21

Validated exact PR #797 head `f6d4a5388631503962bface8d98b301f5b20255d`:
- Full regression and syntax checks: success.
- Real mobile browser smoke: success.
- CodeQL: success.
- Master engineering control: success.
- HomsCard exact-production-source/candidate/ACL/rollback rehearsal: success.
- Cloudflare Pages preview deployment: success.
- The previous admin-session acceptance test failure was isolated to the Playwright test harness: the Turnstile/Supabase mocks were initialized before `page.setContent`. The test now installs mocks after document setup and before loading the acceptance-page script. This changed only the test harness, not production authentication or application logic.

Manual protected-admin session acceptance was then completed by the owner on the preview page:
- Cloudflare Turnstile challenge and Supabase production Auth login completed successfully.
- The BARAN server verified the signed-in account as an administrator.
- The read-only `snapshot` action returned 60 control keys.
- No control key was changed. The acceptance page has no execution toggle or commerce write controls.
- The authentication request contacted production Supabase Auth; the browser session remained scoped to the Cloudflare Pages preview hostname.
- This validates the acceptance-page authentication and snapshot flow only. It is not evidence that all protected admin panels were manually inspected in a live session.

Exact-head workflow evidence:
- Release safety gates run: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50706317681
- CodeQL run: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50706317730
- HomsCard candidate rehearsal: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50706317692
- Master engineering control: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50706317685
- Cloudflare Pages deployment: https://github.com/eyadooon-cmyk/Baran-Game/runs/156466600681
- Preview acceptance page: https://homscard-scoped-release-cand.baran-game.pages.dev/admin-session-acceptance.html

## Remaining production-release blockers

1. No matching Supabase staging database is available. `Baran-Restore-Test` remains unsuitable (132 applied migrations versus 282 in production). The exact-source GitHub Actions clone is no-cost and passed, but is not a Supabase staging rehearsal.
2. Creating a matching Supabase branch/project may incur compute charges. Do not create one without explicit owner approval of any nonzero cost.
3. The separate checkout health-event evidence remained stale (last_health_check_at was 2026-12-13 in the read-only inspection). A successful scheduled profile/balance poll is a distinct signal and must not be treated as a checkout health event. The independent fenced health-probe prototype is now implemented and passed its disposable PostgreSQL and worker contract tests on candidate CI, but remains proposal-only, disabled by default, undeployed, unscheduled, and has not contacted HomsCard. It therefore has not refreshed production health evidence. After a matching staging rehearsal and explicit approval, the probe would need a separately approved deployment/activation and a successful real health result; the readiness gate and independent balance-safety requirement must remain unchanged. Do not issue a supplier request or deploy/activate the probe merely to refresh evidence without explicit authorization.
4. After staging is available, complete the runbook staging steps, verify the exact function/ACL diff and rollback, then obtain explicit owner approval before any production rollout.

PR #797 remains open, Draft, and unmerged. No production SQL/migration, Edge Function deployment, purchase-control change, supplier request, purchase, order, wallet, refund, or price change was performed by this validation.


## Clarification: scheduled profile poll is live health evidence — 2026-12-21

A further read-only production inspection clarifies the earlier health-freshness note above:

- The configured HomsCard `health_path` and `balance_path` are both `/profile.php`, under `https://homscard.com/reseller`.
- The active `baran-homscard-balance-poll` Edge Function performs a real authenticated `GET` to that profile endpoint. It rejects non-2xx responses, invalid JSON, a non-`OK` profile status, missing/invalid balance, and currency mismatch before persisting a balance snapshot.
- Production records show repeated successful profile polls with HTTP 200 and a validated balance of `8.13 USD` against the `5.00 USD` threshold. The latest inspected snapshot was `2026-12-21 01:20:04 UTC`.
- Therefore, the old statement that the scheduled balance poll is not a substitute for contacting the profile endpoint is too broad: the poll already contacts the same configured profile endpoint and provides fresh network/profile-response evidence.
- However, this worker records balance-poll success and does **not** call `baran_supplier_record_health_check`; consequently `last_health_check_at` remains `2026-12-13` and the separate health-event gate remains stale. This is a health-evidence bookkeeping/integration gap, not evidence that the supplier profile endpoint is currently unreachable.
- The service-health monitor itself reports `direct_health_checks_configured=1` and `direct_health_checks_performed=0`; it monitors recent order attempts/events rather than issuing direct supplier health requests.

Safe next engineering step: update the **candidate only** so a successful, fully validated profile poll also records the corresponding health-success evidence (or deliberately use the existing health-recording path), with tests for both success and failure. Do not change production functions, timestamps, health events, supplier settings, or schedules as part of this proposal. No additional supplier request is needed merely to prove recent profile connectivity: the scheduled poll already supplies that evidence.

This clarification supersedes the earlier blanket wording that the scheduled balance poll is not a substitute for a profile check. The candidate readiness gate must still be satisfied by correctly recorded fresh health evidence, not by manually editing timestamps or weakening the gate.


## Poller fencing clarification — 2026-12-21

A source-level review of the current scheduled worker and its hardening contract narrows the proposed health-evidence integration:

- The worker validates the signed request, obtains a claim token, fetches only the HomsCard `/profile.php` endpoint, validates HTTP success plus the JSON profile status, configured currency, and non-negative balance, then commits the snapshot through the token-fenced `baran_supplier_commit_balance_poll_success` RPC.
- The successful snapshot details already include `source=homscard_scheduled_profile_poll` and the actual `http_status`. The balance snapshot is therefore attributable to a validated profile poll.
- The worker intentionally does not call `baran_supplier_record_health_check`. The existing hardening contract requires the poll's success and failure writes to be fenced by the current claim token; the shared health RPC is not fenced and also changes checkout `connection_status` / `last_health_check_at`. Calling it directly would bypass the poller's stale-worker protection and could let an expired worker overwrite newer health state.
- The interactive connector's health-then-balance sequence is a separate, existing path. Its behavior must not be copied into the scheduled poll without redesigning the fencing contract.
- Do not weaken the candidate readiness gate, manually update timestamps, or call the shared health RPC from the poll worker.

Required next design step, candidate only: choose and test one of two explicit contracts before changing SQL:
1. Add a narrow health-evidence write to the poll's existing token-fenced success transaction, with a matching fenced failure rule for genuine upstream connectivity failures only. Database persistence failures, local configuration errors, invalid payloads, and expired claims must not mark transport health offline. Preserve low-balance warning precedence and do not let stale claims write health.
2. Keep checkout health state independent, and make the launch gate accept a recent, token-committed profile snapshot only as profile-endpoint evidence while retaining the existing `connection_status='ready'` requirement. This must not claim that the separate health timestamp was refreshed.

The preferred design must be selected by comparing the live RPC semantics, snapshot details, lock order, and all current poller tests. Add regression tests for stale-token rejection, profile success, upstream failure, persistence failure, low-balance warning preservation, and no wallet/order/settlement side effects. No production function, migration, schedule, supplier request, or database record is changed by this clarification.


## Decision: keep scheduled balance polling separate from checkout health — 2026-12-21

The current poller contract and SQL design documentation were compared with the candidate global-execution readiness gate. The decision is to **keep checkout health independent**; do not implement either a direct health-RPC call from the balance worker or a readiness shortcut based only on the balance snapshot.

Reasons:
- The scheduled worker is specifically a balance/profile poll. Its atomic success RPC verifies the current unexpired claim token and records the balance through the existing balance RPC only.
- The worker's successful profile response is useful evidence that the profile endpoint answered and returned a valid balance. It is not, under the established poller contract, a checkout connectivity probe and must not promote or overwrite checkout `connection_status`.
- The shared `baran_supplier_record_health_check` RPC is not claim-token fenced and changes checkout readiness, health timestamps, health events, and error state. Calling it from the poll worker could let an expired worker overwrite newer health state.
- Treating the profile snapshot as a substitute for the independent health event would silently weaken the existing launch gate and blur two different readiness signals.

Required next candidate-only work:
1. Keep the existing ten-minute `connection_status='ready'`, health timestamp, successful health-event, and safe-balance requirements unchanged.
2. If automated health freshness is required, design a **separate health-probe workflow** with its own atomic claim/lease/token and token-fenced success/failure persistence. It must not reuse the balance poller's claim or call the unfenced shared health RPC after its lease expires.
3. Failure classification must distinguish genuine upstream transport/connectivity failures from local configuration errors, malformed payloads, rate limiting, database persistence failures, and stale claims. Only a current, valid health-probe claim may write its health result.
4. Preserve low-balance warning precedence and the existing low-balance-but-sufficient checkout policy. Do not write wallet/order/settlement state.
5. Add concurrency tests proving that an expired health-probe worker cannot change health state after a newer claim, plus success/failure classification, low-balance preservation, ACL, and no-commerce-side-effect tests.

Until a separately fenced health probe exists and passes its tests, a stale health event remains a legitimate fail-closed launch blocker even when recent balance snapshots exist. Do not manually refresh timestamps, weaken readiness checks, alter production functions, deploy, or change schedules under this candidate-only task.

This is a documentation/design decision only. No worker code, SQL, production data, supplier request, cron schedule, checkout path, wallet, order, refund, or price was changed.


## Independent health-probe protocol drafted — 2026-12-21

A dedicated design document now specifies a separate, token-fenced HomsCard health-probe workflow:

- `docs/engineering/HOMSCARD_HEALTH_PROBE_FENCED_DESIGN_20261221.md`
- The health probe has its own enable flag, attempt/lease/token/retry state and service-role-only claim/result RPC contract; it never reuses balance-poll claim state.
- It defines explicit outcomes for healthy, upstream unavailable/rejected, HTTP 429, local error, persistence error, and stale claim.
- HTTP 429 does not refresh successful-health freshness; local configuration/persistence errors and stale claims do not mark the supplier offline.
- Health success must preserve low-balance warning precedence; the existing ten-minute readiness gate and low-balance-but-sufficient checkout policy remain unchanged.
- The probe is limited to authenticated HTTPS profile/health GET. No order, catalog mutation, purchase, or balance-snapshot write is permitted.
- Required disposable tests cover expired-worker fencing, parallel claims, 429 handling, failure classification, ACL, low-balance preservation, and absence of commerce side effects.

Implementation and candidate CI validation — 2026-12-21:

- Implemented the disabled-by-default prototype in `supabase/functions/baran-homscard-health-probe/`, with its independent claim/lease/token and fenced result persistence contract.
- Added the candidate-only SQL proposal `supabase/migration-proposals/20261221_homscard_health_probe_fenced_prototype.sql`; it remains outside `supabase/migrations/`.
- Added worker contract tests in `tests/homscard-health-probe.core.test.mjs` and disposable PostgreSQL integration tests in `tests/postgres/homscard-health-probe.integration.sh`.
- Wired those tests into the standalone HomsCard candidate workflow. Run 50884822925 completed successfully on exact head `559d2d56b2c616acb08409f5c8534db7247cb351`; both the separate health-probe PostgreSQL rehearsal and worker contract-test steps passed.
- The same exact head also passed full regression/syntax, real mobile browser smoke, Master Engineering Control, CodeQL, isolated admin-session Chromium, and Cloudflare Pages preview checks.
- These results validate candidate code and disposable CI databases only. They do not mean the probe is deployed, scheduled, enabled, or has contacted HomsCard. No production SQL, Edge Function deployment, schedule, supplier request, purchase, order, wallet, refund, price, or purchase-control change was made.

PR #797 remains Draft/open/unmerged. Matching Supabase staging and explicit owner approval remain required before any production rollout.
