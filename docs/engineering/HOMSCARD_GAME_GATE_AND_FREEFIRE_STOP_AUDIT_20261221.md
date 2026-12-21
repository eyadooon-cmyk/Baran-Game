# HomsCard game gate and Free Fire stop audit

**Audit date:** 2026-12-21  
**Environment:** read-only inspection of Supabase production project `Baran-Game`  
**PR:** #775 — Draft, open, not merged

## Confirmed live checkout gate

The live `public.baran_homscard_selected_purchase_allows(text)` definition checks exactly three purchase-control rows:
- `store/checkout`
- `supplier/homscard`
- `product/<selected SKU>`

It does not read `game/freefire`, `game/pubg`, or `game/jawaker`.

The live `baran_create_homscard_selected_order` overloads call this helper, and `baran-order-gateway` calls it before creating an order. Therefore a game-only control change does not block the current checkout gate when store, supplier, and selected-product controls remain enabled.

The admin `baran-purchase-controls` Edge Function accepts the `game` scope and calls `baran_set_purchase_control`, so a game-only change is an available admin action. A read-only logic check for Free Fire SKU 95 showed:
- current live helper result: true;
- simulated four-scope result with only `game/freefire=false`: false.

No control value was changed during this audit.

## Confirmed live Free Fire stop behavior

The live `public.baran_admin_set_freefire_launch(boolean,uuid,text)` definition matches the applied migration ledger entry `20261202132120_freefire_membership_launch_20261202`, not the later local isolation migration.

On `p_enabled=false`, the live function:
- sets HomsCard `execution_enabled=false`;
- disables `store/checkout` and `supplier/homscard`;
- disables `game/freefire` and the seven Free Fire product controls;
- also sets `game/pubg` and `game/jawaker` to false.

This is broader than a Free Fire-only stop: it blocks all HomsCard checkout, including unrelated supplier catalog products, and forces the other game switches off. The live function locks the supplier config, then updates product rows, then purchase controls.

## Production state at audit time

Read-only snapshot:
- HomsCard integration enabled; execution enabled; connection status `ready`.
- Store checkout, HomsCard supplier, Free Fire, PUBG, and Jawaker controls all enabled.
- Thus the broad stop side effects are latent; this audit did not stop the supplier or change any controls.

## Important test-source correction

The repository contains `supabase/migrations/20261208193000_isolate_freefire_launch_controls.sql`, which is a later isolated design. Its version `20261208193000` is **not** present in the production migration ledger. The live function body is materially different.

The existing test fixture `tests/baran-club/sql/homscard-freefire-launch-captured-rpc.integration.sql` copied that local isolation migration, despite describing it as the exact captured production RPC. Consequently the prior 66/66 PostgreSQL run did not validate the current live Free Fire stop function. It validated the later local isolated version. The lock-order concept was exercised, but the prior claim of exact live-RPC coverage must not be relied on.

The current test-only purchase-control helper also includes a game-scope lock/check not present in the live helper. The candidate migration currently rewrites checkout lock order but does not itself replace the live helper with a game-aware implementation.

## Required correction before release

1. Replace the mislabeled launch fixture with the exact `pg_get_functiondef` source from production ledger version `20261202132120`.
2. Add disposable regression coverage proving:
   - turning off only `game/freefire` blocks all Free Fire checkout paths while unrelated PUBG/Jawaker/telecom paths are unaffected;
   - stopping Free Fire does not turn off store checkout, HomsCard supplier execution, PUBG, or Jawaker;
   - the seven Free Fire product controls and products are stopped atomically;
   - checkout and stop share a compatible lock order.
3. Update the candidate helper to derive game identity fail-closed from the local product plus current supplier audit, and require the matching game control for game-category products. Keep non-game categories on the existing three-control rule.
4. Test both checkout overloads, all seven Free Fire products including membership SKUs 483/484, PUBG, Jawaker, telecom, and variable-quantity catalog paths.
5. Re-run full PostgreSQL, unit, release, mobile smoke, admin, master-engineering, and CodeQL gates.

## Security and release boundary

All inspected SECURITY DEFINER RPCs in this set are executable only by `service_role` (plus owner); anon and authenticated roles have no direct EXECUTE privilege. Edge Functions perform admin authentication before service-role calls.

This document records findings only. No production function, ACL, purchase control, supplier config, product, order, wallet, price, or migration was changed. Do not apply a migration or merge PR #775 based on the earlier test result.


## Follow-up correction and candidate — 2026-12-21

The disposable launch/stop fixture has now been replaced with the exact live function text returned by `pg_get_functiondef('public.baran_admin_set_freefire_launch(boolean,uuid,text)')`. Its body was compared against the database result; the only textual difference is the final newline before the SQL statement terminator. The source matches the currently deployed function, whose ACL is:
- owner `postgres`;
- `EXECUTE` for `service_role`;
- no `EXECUTE` for `anon` or `authenticated`.

The exact-live fixture now seeds PUBG and Jawaker controls as enabled so the old function's collateral behavior can be observed rather than inferred.

Two proposal-only files were added:
- `supabase/migration-proposals/20261220_homscard_checkout_global_lock_order_proposal.sql` now locks the dynamically identified game control (Free Fire, PUBG, or Jawaker) in the shared order.
- `supabase/migration-proposals/20261221_homscard_game_scoped_controls_proposal.sql` replaces the purchase gate with a four-scope check for known games and proposes a Free Fire-only launch/stop function. Stopping Free Fire leaves global HomsCard execution, store/supplier controls, PUBG, and Jawaker unchanged. Launch requires those global controls and supplier execution to already be enabled; it does not silently enable global HomsCard execution.

New disposable regression coverage checks:
- Free Fire fixed products and membership SKUs 483/484 are governed by `game/freefire`.
- PUBG, Jawaker fixed/variable products, and telecom remain independently purchasable when Free Fire is stopped.
- A game-only Free Fire disable rejects checkout before order/wallet writes.
- The scoped stop and checkout serialize in both lock schedules.

**Status:** these latest changes are committed to the Draft branch, but the new PostgreSQL/CI run has not yet been reviewed. Do not treat the candidate as validated or production-fixed until the run passes. No production object or data was changed.


## Separate global supplier execution control

A further read-only inspection found that `baran_admin_prepare_homscard_integration` intentionally sets `execution_enabled=false`, and the old Free Fire launch RPC was the only discovered admin action that re-enabled it. Therefore simply removing global execution changes from the Free Fire RPC would leave no explicit way to enable supplier execution after integration preparation.

The candidate now adds a separate service-role-only, admin-authenticated global execution snapshot/set RPC pair and exposes it as a distinct control in the purchase-control admin panel. Enabling requires fresh successful HomsCard health and balance evidence plus enabled global store/supplier purchase controls. Disabling locks the supplier config and changes only `execution_enabled`; it does not change game/product controls or product visibility. The Free Fire launch/stop RPC requires global execution to already be enabled and never toggles it.

This keeps three layers separate:
1. global HomsCard execution (technical supplier execution);
2. supplier/store purchase-control gates;
3. individual game and product purchase-control gates.

The candidate keeps non-mapped game products such as the currently active Yalla Ludo SKU 106 and Cash Ball SKU 139 on their existing store/supplier/product gate, while recognized Free Fire, PUBG, and Jawaker products also require their matching game switch. This avoids turning off those current routes merely because they do not have one of the three named game switches.

The new UI and RPC are still proposal/branch work only. They are not deployed.


## Applied-migration root cause confirmed

The production migration ledger contains all three relevant versions:
- `20261202140330_homscard_selected_game_purchase_controls`
- `20261202143432_remove_homscard_game_sku_exceptions`
- `20261202173309_allow_homscard_telecom_phone_checkout`

The first two installed a PL/pgSQL helper that resolved game identity and required four switches for known game products. The later telecom migration replaced it with a SQL helper that only counted store, supplier, and product switches. Its non-game checkout support was necessary for telecom, but it unintentionally removed the game check for every game category.

The candidate therefore restores the game check only for the known independently controlled games (Free Fire, PUBG, Jawaker) and retains the three-switch path for other currently working HomsCard game products. A live read-only sample confirmed Yalla Ludo SKU 106 and Cash Ball SKU 139 are active, visible, and currently allowed; the candidate tests include representative unknown-game products so these routes are not accidentally blocked.

The candidate adds a separate global HomsCard execution toggle because `baran_admin_prepare_homscard_integration` intentionally resets `execution_enabled=false`, and the old Free Fire RPC was the only discovered action that turned it back on. The new global toggle is explicit, audited, and readiness-gated; Free Fire launch/stop no longer doubles as a supplier-wide switch.


## Disposable validation completed 2026-12-21

The corrected test suite passed on exact branch head `489fd5ded822536e48ffe03f69a21a296e5201bd`:

- PostgreSQL integration push run `50684720650`: 66/66 passed.
- PostgreSQL integration PR run `50684724718`: 66/66 passed.
- Isolated unit tests: `50684724724` and `50684720619` passed.
- Master engineering control: `50684724694` passed.
- HomsCard live-cost PostgreSQL integration: `50684724693` passed.
- Admin prototype browser tests: `50684724741` passed.
- CodeQL: `50684724691` passed.
- Release safety gates: `50684724717` passed, including full regression/syntax and real mobile browser smoke.

Coverage includes the exact captured production Free Fire launch/stop function from applied ledger version `20261202132120`, its broad current side effects, the captured production checkout RPC, the candidate common lock order, the scoped Free Fire replacement, the independent global HomsCard execution toggle, game-only blocking, and preservation of PUBG, Jawaker, telecom, Yalla Ludo, and Cash Ball test routes.

The exact production function was exercised only in a disposable PostgreSQL database. The proposed replacement functions and checkout changes were also applied only to that disposable database for testing. These passing runs validate the test models and proposal behavior; they do **not** mean the production database has been changed or that a deployable migration has been applied.

## Release status

PR #775 remains open, Draft, and unmerged. Both candidate SQL files remain under `supabase/migration-proposals/`, outside the deployable `supabase/migrations/` directory. No production function, ACL, purchase control, supplier config, order, wallet, price, or migration was changed.


## Staging environment suitability check

I inspected the existing Supabase project `Baran-Restore-Test` read-only before considering a full Supabase rehearsal. It is **not a matching staging copy** for this change:

- Production `Baran-Game`: 282 applied migrations.
- `Baran-Restore-Test`: 132 applied migrations.
- The test project is missing the production migrations that define the live Free Fire stop RPC (`20261202132120`), the current telecom/game-gate helper replacement (`20261202173309`), and the live-cost checkout contract (`20261214165425`).
- It also contains existing owner-evidence audit/rate-state rows, so it is not an empty disposable database.

I did not apply anything to `Baran-Restore-Test`. Rehearsing the candidate there would give misleading results because the schema and live function set are incomplete. The 66/66 CI run uses a disposable PostgreSQL fixture with the exact captured production function sources; a full Supabase rehearsal still needs a staging branch/database matching the 282-migration production ledger. Any branch/project with nonzero compute cost requires your approval first.

## Combined release bundle

A single atomic candidate bundle is now available at:

`supabase/migration-proposals/20261221_homscard_scoped_controls_and_lock_order_bundle.sql`

It combines the game-scoped helper/admin controls first, then both checkout overloads with the common supplier-first lock order. It remains outside deployable migrations. A new CI step applies this bundle in one disposable PostgreSQL transaction and verifies all six SECURITY DEFINER function signatures and service-role-only ACLs.


## Atomic bundle and ACL revalidation completed

The combined candidate bundle was applied with PostgreSQL single-transaction mode in the disposable integration job, then the six-function signature/SECURITY DEFINER/least-privilege ACL verification passed.

Latest exact code head: `92850b73e6ccd8feb1c41d74a4459cc2bf5ad5ce`.

- PostgreSQL integration push run `50685424720`: completed success; all workflow steps passed, including atomic bundle application and ACL verification.
- PostgreSQL integration PR run `50685429182`: completed success.
- Unit tests `50685429230`: success.
- Master engineering `50685429170`: success.
- HomsCard live-cost PostgreSQL `50685429235`: success.
- Admin prototype browser tests `50685429221`: success.
- CodeQL `50685429163`: success.
- Release safety `50685429232`: success, including full regression/syntax and real mobile browser smoke.

The code validation is complete in disposable PostgreSQL. The existing `Baran-Restore-Test` remains unsuitable and untouched. No production migration or deployment has occurred.


## Rollback rehearsal completed 2026-12-21

The exact production rollback snapshot was applied atomically after the combined candidate bundle in disposable PostgreSQL. The rollback verification passed:
- Restored the original purchase gate helper, Free Fire launch/stop RPC, and both checkout overloads.
- Confirmed SECURITY DEFINER and exact owner + service_role execute ACLs.
- Confirmed the two candidate-only global execution RPCs were removed.
- No production data was touched.

Latest exact code head: `281117eca54c2ddc3adab899d94195764fcd1bc5`.
- PostgreSQL integration run `50686113207`: success, all 73 workflow steps passed, including candidate bundle apply, ACL verification, rollback apply, and rollback verification.
- HomsCard live-cost integration `50686113213`: success.
- Unit tests `50686113123`: success.
- Master engineering `50686113137`: success.
- Admin browser `50686113182`: success.
- CodeQL `50686113217`: success.
- Release safety `50686113139`: success, including full regression/syntax and real mobile browser smoke.

PR #775 remains Draft, open, and unmerged. The candidate bundle and rollback snapshot remain in `supabase/migration-proposals/`; no production migration or deployment has been applied.


## Exact-source checkout fixture correction and second-database rehearsal — 2026-12-21

A deeper comparison against live `pg_get_functiondef` found that `tests/baran-club/sql/production-checkout-rpc-contract.integration.sql` is a BARAN CLUB-extended test harness, not a byte-exact copy of the live production checkout RPC: its seven-argument test function contains an additional test-only `catalog_fulfillment_class='automatic_supplier'` guard that is absent from both live production overloads. The guard remains useful for CLUB provenance tests, but that fixture must not be described as the exact production source.

To close this evidence gap:
- Added `tests/baran-club/sql/homscard-exact-production-checkout-source.integration.sql`, captured read-only from production on 2026-12-21.
- Compared function bodies from the file against live `pg_get_functiondef`; exact body matches were confirmed for:
  - `baran_homscard_selected_purchase_allows(text)`
  - `baran_admin_set_freefire_launch(boolean,uuid,text)`
  - six-argument `baran_create_homscard_selected_order(...,uuid)`
  - seven-argument `baran_create_homscard_selected_order(...,uuid,numeric)`
- Added a separate-database rehearsal script. It clones the already bootstrapped disposable PostgreSQL database, installs the exact source functions, reproduces the original lock race, applies the candidate bundle, tests both cost-sync and game-scoped stop schedules, verifies ACLs, then applies and verifies the rollback snapshot. The existing CLUB-extended harness remains separate and unchanged.
- Expanded game-gate regression to prove missing `game/freefire` control rows fail closed and both checkout overloads reject a game-only Free Fire disable without order or wallet residue.

Read-only production catalog classification at the time of this check:
- Free Fire: 7 active HomsCard mappings (five fixed bundles plus memberships 483/484).
- PUBG: 6 active mappings.
- Jawaker: 7 active mappings.
- Other game routes: Yalla Ludo SKU 106 and Cash Ball SKU 139 (remain on store/supplier/product controls).
- Telecom: 33 active mappings (remain on store/supplier/product controls).
- Wallet: 3 active mappings (remain on store/supplier/product controls).

The exact-source clone workflow has been added but its latest run is still pending. No production data, function, ACL, control, supplier setting, order, wallet, price, or deployment was changed.

## Exact-production-source clone rehearsal passed — 2026-12-21

The separate disposable PostgreSQL clone rehearsal now passes. This closes the earlier source-fixture and clone-state gaps.

- The clone was created from the local GitHub Actions PostgreSQL database; it did not create or bill a Supabase project.
- It applied the four exact production function definitions captured from live PostgreSQL, then reproduced the original checkout/Free Fire lock inversion.
- It applied the candidate bundle atomically and passed candidate checkout vs cost-sync, candidate checkout vs scoped Free Fire stop, and game-gate smoke tests.
- Both six- and seven-argument checkout overloads reject Free Fire when only `game/freefire` is disabled, without order or wallet residue.
- A missing `game/freefire` control row fails closed.
- A different game whose display name contains “Free Fire” remains on its own route; classification now uses BARAN `product_code` only, not product display text.
- The candidate ACL verification passed, then the exact rollback snapshot restored all four production RPC definitions and their service_role-only execution boundary; candidate-only RPCs were removed.

Exact workflow evidence on code head `52532ea677bfefa06a2c3fd9a35710fbd8edf83d`:
- PostgreSQL push run `50690095396`: 74/74 steps passed.
- PostgreSQL PR run `50690100227`: passed.
- Release safety `50690100112`: full regression/syntax and real mobile browser smoke passed.
- Unit tests `50690100127`, admin browser `50690100211`, master engineering `50690100153`, HomsCard live-cost `50690100188`, and CodeQL `50690100166`: all passed.

The exact-source rehearsal remains isolated CI evidence, not a live Supabase staging test. No production function, ACL, control value, order, wallet, price, supplier setting, migration, or deployment was changed. PR #775 remains Draft and unmerged.


## Read-only production preflight prepared — 2026-12-21

Added `supabase/migration-proposals/20261221_homscard_scoped_controls_production_preflight_readonly.sql`. It uses `BEGIN READ ONLY` and SELECT statements only. It reports function signatures/ACLs, candidate-RPC presence, HomsCard readiness and health freshness, balance snapshot freshness, required purchase-control rows, seven Free Fire product states, duplicate preferred mappings, and game-code classification. It does not expose secret values or mutate anything. A CI step validates it against disposable PostgreSQL.

Latest read-only production observation at database time `2026-12-20 22:46:55 UTC`:
- HomsCard supplier active; integration enabled; global execution enabled; connection status ready.
- Latest balance: `8.13 USD`, threshold `5.00 USD`; persisted balance snapshot age about 1 minute 50 seconds.
- Last health check and successful health event: `2026-12-13 01:20:59 UTC`, age about 7 days 21 hours. This is stale for the launch RPC.
- The existing Free Fire/global enable function requires both a health timestamp and a successful HTTP 200 health event within 10 minutes, plus a successful balance snapshot within 10 minutes. Therefore, do not toggle global execution or re-enable Free Fire until the admin profile check has refreshed health. The scheduled balance poll alone does not refresh this health event.
- All required store/supplier/game/product control rows were present and enabled at the time of the query.
- No duplicate preferred HomsCard SKU or product mappings were returned.

No HomsCard profile request was made and no production setting was changed. The profile action can refresh health later, but it is an external supplier read and should be performed deliberately before a future enable operation.


## Critical production behavior clarified: Free Fire stop toggles global execution

Correction based on the exact live `pg_get_functiondef` and captured production source: the current production `baran_admin_set_freefire_launch` writes `private.baran_supplier_api_configs.execution_enabled` to `true` when enabling Free Fire and to `false` when stopping it. This couples a single-game action to the global HomsCard execution switch.

The candidate deliberately removes both writes:
- Free Fire enable requires global HomsCard execution to already be enabled and healthy.
- Free Fire stop changes only the seven Free Fire product states and the Free Fire game/product purchase controls.
- A separate owner/admin RPC controls global HomsCard execution.
- Tests verify stopping Free Fire leaves global execution, store/supplier controls, PUBG, Jawaker, and telecom unchanged.

This is a material behavior correction, not merely a lock-order refactor. The exact-source baseline test preserves the old behavior for comparison; candidate tests assert the new scoped behavior. No production function was changed.

## Final preflight + exact-source rehearsal CI — 2026-12-21

On code/workflow head `c887ad`, PostgreSQL integration completed **75/75 steps successfully**:
- The read-only production preflight SQL executed successfully against disposable PostgreSQL.
- The separate exact-production-source clone rehearsal passed.
- The candidate bundle, game/cost-sync concurrency, both checkout overloads, ACL checks, and exact rollback verification all passed.

Run: `50690952087` (PR PostgreSQL integration). This validates the read-only preflight syntax and disposable clone only; the SQL preflight has not been run against production.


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
