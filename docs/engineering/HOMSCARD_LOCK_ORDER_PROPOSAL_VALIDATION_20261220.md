# HomsCard checkout lock-order proposal — validation record

**Date:** 2026-12-20  
**Branch:** `baran-club-visual-prototype`  
**PR:** #775 — open, Draft, not merged  
**Validated commit:** `0b36343a2d934ddbae6e1380954b0ebd15b908de`

## Result

The proposed checkout lock-order SQL compiled and passed its disposable PostgreSQL integration coverage. All seven PR workflows completed successfully on the validated commit.

| Gate | Result |
|---|---:|
| BARAN CLUB PostgreSQL integration | 66/66 steps passed |
| Full regression and syntax checks | 25/25 steps passed |
| Real mobile browser smoke job | success |
| HomsCard live-cost PostgreSQL integration | success |
| BARAN CLUB isolated unit tests | success |
| BARAN CLUB admin prototype browser coverage | success |
| BARAN master engineering control | success |
| CodeQL security analysis | success |

Workflow run links:
- PostgreSQL: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724604
- Release safety gates: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724649
- HomsCard live-cost PostgreSQL: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724599
- Unit tests: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724607
- Admin prototype browser: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724698
- Master engineering control: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724654
- CodeQL: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50679724602

## What the disposable PostgreSQL run exercised

- Existing captured production checkout RPC contracts and purchase-control disable serialization.
- Reproduction of the prior lock inversion with the captured production checkout and Free Fire launch/stop RPCs.
- Candidate checkout SQL applied only inside the disposable PostgreSQL workflow database.
- Candidate checkout serialized against the exact captured Free Fire stop RPC; both transactions completed without deadlock and the seven managed products/eight controls ended disabled.
- Candidate checkout serialized against the HomsCard cost-sync trigger in both tested schedules; mapping cost was committed before checkout, with the upward-only sale-price floor preserved.
- Existing coupon, refund, idempotency, catalog mutation, and ledger guard tests continued through the full 66-step suite.

## Evidence boundary

The checkout and Free Fire launch/stop definitions are captured from production source for isolated testing. Test-only helper overrides and controlled pauses are used to make lock schedules observable. The candidate SQL is applied only to the disposable PostgreSQL service in CI. A passing test is evidence for the proposal, not proof of a production deployment.

The mobile workflow passed, but no authenticated protected admin session was configured; its 24-panel admin inspection is isolated static DOM/mobile coverage, not live authenticated admin acceptance.

## Release boundary

- Candidate SQL remains under `supabase/migration-proposals/`, outside deployable `supabase/migrations/`.
- No production migration was applied, no `db push`, no deployment, and no production function/ACL change.
- No orders, wallets, supplier balances, prices, or customer data were modified.
- PR #775 remains Draft and unmerged.
- Any production migration must receive a separate source/ACL review and explicit approval before application.


## Correction added 2026-12-21 — Free Fire RPC source mismatch

The original 66/66 run did **not** validate the currently deployed Free Fire launch/stop RPC. The test fixture used the repository-local migration `20261208193000_isolate_freefire_launch_controls.sql`, but that migration version is absent from the production migration ledger. The live production function instead matches applied ledger version `20261202132120_freefire_membership_launch_20261202`.

Therefore:
- The 66/66 result remains valid for the checks it actually ran, including the captured checkout RPC, checkout/control lock serialization, and cost-sync scenarios.
- Its claim that the exact production Free Fire launch/stop RPC had been captured and exercised is withdrawn.
- Its candidate checkout-vs-Free-Fire-stop result must be treated as a local-fixture test, not exact live-RPC evidence.

On 2026-12-21 the launch/stop fixture was replaced with the exact `pg_get_functiondef` text read from the live production database. The test now seeds all 12 control rows touched by the live function and checks the actual global side effects. A fresh PostgreSQL run is required before claiming that this corrected coverage passes.

The separate audit report `HOMSCARD_GAME_GATE_AND_FREEFIRE_STOP_AUDIT_20261221.md` records the source mismatch, the applied migration that removed game-level purchase checks, and the scoped replacement proposal. No production changes were made.


## Corrected revalidation completed 2026-12-21

After replacing the mislabeled Free Fire fixture with the exact production function body and correcting the disposable test data, the full suite passed on `489fd5ded822536e48ffe03f69a21a296e5201bd`:

- PostgreSQL push run `50684720650`: 66/66 passed.
- PostgreSQL PR run `50684724718`: 66/66 passed.
- Unit tests, master engineering, HomsCard live-cost PostgreSQL, admin browser, CodeQL, and release safety gates all passed.
- Release safety included the real mobile browser smoke test.

This new run **does** include the exact current production Free Fire launch/stop RPC captured from the live database (applied ledger migration `20261202132120`), its global side effects, and the proposed scoped replacement/global execution switch in a disposable PostgreSQL database. The earlier 66/66 result described in the original section above remains subject to the source-mismatch correction; use this 2026-12-21 run for the corrected evidence.

The candidate migrations remain proposals only. No production migration, function, ACL, purchase control, supplier config, order, wallet, or price was changed. PR #775 remains Draft and unmerged.


## Atomic combined-bundle revalidation completed 2026-12-21

On code head `92850b73e6ccd8feb1c41d74a4459cc2bf5ad5ce`, the PostgreSQL workflow also applied the combined six-function proposal bundle with `psql --single-transaction` and passed the final ACL verification. This explicitly confirms the two checkout overloads retain the production service-role-only boundary along with the helper and new admin RPCs.

- PostgreSQL push run `50685424720`: success.
- PostgreSQL PR run `50685429182`: success.
- Unit, master engineering, HomsCard live-cost, admin browser, CodeQL, and release safety gates all passed.
- Release safety included the real mobile browser smoke test.

The bundle is still a proposal and remains outside `supabase/migrations/`. `Baran-Restore-Test` was inspected and not used because it has only 132 migrations versus 282 in production and lacks the relevant live HomsCard migrations. No production changes were made.


## Rollback rehearsal completed 2026-12-21

On code head `281117eca54c2ddc3adab899d94195764fcd1bc5`, the PostgreSQL workflow:
1. Applied the combined six-function candidate bundle in one transaction.
2. Verified function signatures, SECURITY DEFINER, and exact owner + service_role execute ACLs.
3. Applied the exact pre-change production rollback snapshot in one transaction.
4. Verified the original helper, Free Fire stop RPC, and both checkout overloads were restored with their original ACLs, and the two candidate-only execution RPCs were removed.

PostgreSQL run `50686113207` passed all 73 workflow steps. All unit, master engineering, HomsCard live-cost, admin browser, CodeQL, release safety, full regression, and real mobile browser smoke gates passed on the same code head.

This remains isolated-CI evidence. PR #775 is still Draft and unmerged; no production migration, function, ACL, setting, order, wallet, price, or deployment was changed.

## Exact-production-source clone validation passed — 2026-12-21

The separate PostgreSQL clone rehearsal passed on `52532ea677bfefa06a2c3fd9a35710fbd8edf83d`:
- Exact production source bodies for the purchase gate helper, Free Fire launch/stop RPC, and both checkout overloads were installed in a disposable clone.
- Original production lock inversion reproduced against those exact checkout and Free Fire RPC bodies.
- Candidate bundle applied atomically; candidate lock-order tests against cost-sync and Free Fire stop passed.
- Both checkout overloads rejected Free Fire while its game-only control was disabled, with no order/wallet residue.
- Missing game control failed closed; misleading display-name text did not classify an unrelated game as Free Fire.
- Candidate ACL checks passed; exact rollback restored the four original functions and service_role-only ACLs.

PostgreSQL push run `50690095396`: 74/74 steps passed. PostgreSQL PR run `50690100227` passed. Full regression, real mobile browser smoke, unit, admin browser, master engineering, HomsCard live-cost, and CodeQL gates all passed on the same head.

This remains local disposable PostgreSQL evidence only; no Supabase staging project or production deployment was created.

## Final preflight/clone CI confirmation

PostgreSQL PR run `50690952087` on code/workflow head `c887ad` passed **75/75 steps**, including the new read-only production preflight script and the separate exact-production-source clone rehearsal. This does not constitute a live production preflight or deployment.


## Latest isolated validation — 2026-12-21

The HomsCard-only source package was extracted from PR #775 head `5cb205909625d510d297170561c178c8cb62e0a8`. On that exact source head, the PostgreSQL workflow completed all 71 substantive steps successfully, including candidate bundle apply, least-privilege ACL checks, exact-production-source clone rehearsal, and rollback verification: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50691247679

The companion release-safety, CodeQL, HomsCard live-cost, unit, admin-browser, and master-engineering workflows also completed successfully (run IDs: 50691247622, 50691247621, 50691247624, 50691247695, 50691247652, 50691247733).

These are source-branch test results, not tests run on this extracted branch. The SQL rehearsal used disposable GitHub Actions PostgreSQL only. No Supabase staging or production changes occurred. Authenticated protected-admin browser acceptance was unavailable because no protected session was configured.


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
