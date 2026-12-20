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

## Recovery archive gap

The checked-in read-only recovery archive still contains 279 SQL bodies, with its manifest extracted on 2026-12-12 and ending at `20261212000312`.

The following three production versions are now present in the live ledger but absent from that archived 279-file snapshot:

| Version | Production migration name |
|---|---|
| `20261214163646` | `homscard_balance_poll_fenced_contract_20261213210000` |
| `20261214163659` | `homscard_balance_poll_scheduler_inactive_20261213210500` |
| `20261214165425` | `homscard_live_cost_checkout_contract_20261214` |

This is a concrete archive freshness gap. It does not imply the live database is damaged. It does mean the current archive and replay workflow cannot be described as a complete copy of today's applied production history.

The existing `.github/workflows/migration-replay-rehearsal.yml` deliberately validates exactly 279 archived files and a 279-entry manifest. Do not change that gate to 282 by merely changing counts: first recover the exact SQL bodies for the three later versions from the production migration ledger or other verified source, add them to a new dated archive snapshot, and regenerate/verify the manifest hashes. Keep the pre-ledger bootstrap requirement separate; recovering the three later bodies does not recover the missing bootstrap schema.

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

1. Recover the exact SQL bodies for the three post-2026-12-12 production migrations and verify their hashes against the live ledger statements.
2. Update the recovery archive and manifest as a new dated snapshot only after those bodies are verified; preserve the old 279-file snapshot for audit history.
3. Continue the separate search for a verified pre-ledger bootstrap schema or dated backup immediately before `2026-11-05 00:45 UTC`. The current 282-row ledger does not supply it.
4. Keep production DDL, `db push`, `migration repair`, restores-over-production, checkout changes, supplier changes, wallet/order changes, and price changes blocked until their own review and explicit authorization.

## Safety boundary

No production SQL, migration history, schema, customer data, order, wallet, supplier state, price, or purchase-control value was changed during this refresh. PR #775 remains Draft/open/unmerged.
