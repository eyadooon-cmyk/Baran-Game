# Production Migration Ledger Refresh — 2026-12-20

**Status:** read-only evidence update; production migration freeze remains active.  
**Project:** `Baran-Game` (`yabpmdzsiuyxxkcqakfs`), PostgreSQL 17.11.  
**Branch:** `baran-club-visual-prototype` (PR #775).

## Fresh production ledger read

A new read-only call to the Supabase migration-history API returned **282 applied migration versions**.

- First applied version: `20261105004511` — `tighten_barangame_security_and_indexes_20261105`.
- Last applied version: `20261214165425` — `homscard_live_cost_checkout_contract_20261214`.
- Project status at inspection: `ACTIVE_HEALTHY`.

This supersedes the older 279-row count in the 2026-12-12 recovery documents. The 279-row figure was accurate for that earlier snapshot, not for the current ledger.

## Recovery archive refresh

The three versions present in the live ledger after the 2026-12-12 snapshot were recovered read-only from `supabase_migrations.schema_migrations.statements`, with SHA-256 computed by PostgreSQL using the same UTF-8 SQL body representation as the archive manifest.

| Version | Production migration name | SQL characters | SHA-256 |
|---|---|---:|---|
| `20261214163646` | `homscard_balance_poll_fenced_contract_20261213210000` | 15,010 | `830cd13039d6f7f2e402b04ff1fedefff5ca5b4f5ac92dadd0663120b38c3b9b` |
| `20261214163659` | `homscard_balance_poll_scheduler_inactive_20261213210500` | 2,774 | `5162d5b34768952cfc240e662b1db07740837a2908294ab5d811a715845dfa76` |
| `20261214165425` | `homscard_live_cost_checkout_contract_20261214` | 5,817 | `44361bd83cd8240c6f6a49c5754a8f3fc3ea1249a8607fb42452adc2b86bc1bc` |

Each newly archived file was fetched back from GitHub and compared byte-for-byte with the SQL returned by the live production ledger; all three matched. Their manifest SHA-256 values also matched the live database hashes. The original 2026-12-12 manifest remains an immutable 279-entry snapshot and the replay workflow continues to validate only that historical `production/` directory. The three later exact SQL bodies live separately under `production-ledger/` with their own extension manifest. Together, the two archives account for all 282 currently applied production migration bodies, but the 279-file replay rehearsal is deliberately not relabeled as a full 282-file replay. The three-file archive freshness gap is closed; the pre-ledger bootstrap schema remains missing.

## Lock-order CI status on current draft head

On PR #775 head `b440cf814689e9a9422b799f68a5baca025596a2`:

- BARAN CLUB PostgreSQL integration: **63/63 steps passed**.
- Release safety gates: both jobs completed successfully (full regression/syntax and real mobile browser smoke).
- Isolated unit tests: passed.
- Master engineering control: passed.
- Admin prototype browser tests: passed.
- HomsCard live-cost PostgreSQL integration: passed.
- CodeQL: passed.

The PostgreSQL run executes the captured selected-checkout and Free Fire launch/stop function definitions in a disposable database. It reproduces the inverted lock-order deadlock and verifies the candidate supplier-config-first serialization in that harness. Test-only lock helpers/instrumentation are used where documented. This is not a production repair.

## Required next actions

1. Continue the separate search for a verified pre-ledger bootstrap schema or dated backup immediately before `2026-11-05 00:45 UTC`. The current 282-row ledger does not supply it.
2. After baseline recovery, run the 282-body replay only in an isolated environment and compare schema, ACLs, functions, triggers, and policies.
3. Keep production DDL, `db push`, `migration repair`, restores-over-production, checkout changes, supplier changes, wallet/order changes, and price changes blocked until their own review and explicit authorization.

## Safety boundary

No production SQL, migration history, schema, customer data, order, wallet, supplier state, price, or purchase-control value was changed during this refresh. PR #775 remains Draft/open/unmerged.


## Live HomsCard balance-poll cross-check — 2026-12-20

A separate read-only inspection found the operational state differs from the original scheduler migration's inactive-by-default setup:

- Cron job `baran-homscard-balance-poll-every-five-minutes` exists with schedule `*/5 * * * *` and `active=true`.
- HomsCard config currently has `balance_poll_enabled=true`; integration is enabled and connection status is `ready`.
- The dedicated HMAC secret name exists in Vault (the secret value was not read).
- Recent HTTP responses show successful scheduled profile-poll results with status `ok` at 20:30, 20:35, 20:45, and 20:50 UTC on 2026-12-20. The 20:40 and 20:55 calls returned `poll_throttled` with a retry time shortly after the five-minute boundary.
- The latest cron executions themselves returned `succeeded`; the Edge Function response determines whether a particular poll was performed or skipped.

This confirms the poll is operationally enabled, not merely configured as an inactive job. It is a read-only balance-profile check; the reviewed RPC contract explicitly does not promote checkout health or execute purchases. No scheduler flag, secret, supplier setting, order, wallet, price, or database object was changed during this inspection. Do not disable or alter the poll as part of the migration-archive work without a separate explicit decision.


## Production overload / privilege cross-check

The current live catalog contains both the original and the additional HomsCard checkout/preparation signatures recorded by the final archived migration:

- `baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid)`
- `baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)`
- `baran_supplier_prepare_order(uuid)`
- `baran_supplier_prepare_order(uuid,numeric)`

A read-only `pg_proc`/ACL inspection found all four are `SECURITY DEFINER` and their execution ACL is limited to `postgres` and `service_role`; no `PUBLIC`, `anon`, or `authenticated` execute grant appeared. The three balance-poll RPCs and HMAC verifier are likewise service-role-only.

The archived SQL body for `20261214165425` begins with the comment “Candidate only: not a deployable migration”, but that exact body is present in the production migration ledger and the overloads are present in the live catalog. Treat the comment as historical text, not evidence that the migration was unapplied. Before any future checkout change, review the live overload bodies, their Edge Function caller, and the precise argument source for the verified live cost. No function body or ACL was changed during this inspection.
