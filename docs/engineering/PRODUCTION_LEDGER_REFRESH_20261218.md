# Production migration ledger refresh — 2026-12-18

## Verified live ledger

A read-only Supabase migration-history query returned **282 applied rows**, from `20261105004511` through `20261214165425`. The previous recovery manifest and replay guard covered only 279 rows and ended at `20261212000312`.

The three additional rows were read directly from `supabase_migrations.schema_migrations`. Their exact stored SQL text was exported with `array_to_string(statements, E'\\n')`; PostgreSQL SHA-256 and character counts were calculated over that exact UTF-8 text.

| Version | Name | Characters | SHA-256 |
| --- | --- | ---: | --- |
| `20261214163646` | `homscard_balance_poll_fenced_contract_20261213210000` | 15010 | `830cd13039d6f7f2e402b04ff1fedefff5ca5b4f5ac92dadd0663120b38c3b9b` |
| `20261214163659` | `homscard_balance_poll_scheduler_inactive_20261213210500` | 2774 | `5162d5b34768952cfc240e662b1db07740837a2908294ab5d811a715845dfa76` |
| `20261214165425` | `homscard_live_cost_checkout_contract_20261214` | 5817 | `44361bd83cd8240c6f6a49c5754a8f3fc3ea1249a8607fb42452adc2b86bc1bc` |

## Scope of the three recovered bodies

- `20261214163646`: adds the fenced HomsCard balance-poll contract, replay protection, claim/success/failure RPCs, and polling configuration fields.
- `20261214163659`: creates the five-minute balance-poll cron job; the SQL body sets the job inactive at creation.
- `20261214165425`: adds service-role-only overloads for HomsCard selected checkout and supplier preparation using a verified supplier unit cost. Although the stored SQL body contains a comment calling it a candidate, this version is present in the production migration ledger and the overload definitions are present in the live catalog. The archived body is preserved exactly, without reinterpretation.

The manifest now covers 282 entries. The replay workflow and verifier counts were updated to 282 so that the archive can be checked against the current ledger history.

## Remaining hard blocker

This refresh does **not** recover the pre-ledger bootstrap schema that existed before `20261105004511`. The first tracked migration still expects the four core tables and two functions to exist already. The Nov 11 schema dump is an intermediate state, not the pre-Nov 5 baseline.

The replay workflow continues to require `supabase/migration-recovery/pre-ledger-schema.sql`. If that file is absent, the workflow skips the replay before starting a local database. No migration is copied into the active `supabase/migrations` directory.

## Safety

This change is repository evidence maintenance only. It does not execute SQL, alter production, change migration history, activate/deactivate cron jobs, or touch customer/order/wallet/supplier data. Keep the migration freeze active.
