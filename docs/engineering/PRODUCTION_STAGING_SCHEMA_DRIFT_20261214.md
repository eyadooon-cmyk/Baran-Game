# Production vs Staging Schema Drift — 2026-12-14

## Scope and safety

Read-only comparison of Supabase production project `yabpmdzsiuyxxkcqakfs` and isolated rehearsal project `tjvuqgcyvbowyfenrpau`. No SQL writes, migrations, data reads, supplier requests, or production changes were performed for this audit.

This report is evidence about current schema drift. It is **not** a reconstructed pre-ledger bootstrap schema and must not be used to reset, seed, or migrate production.

## Migration ledger comparison

- Production: 279 migration ledger entries.
- Rehearsal project: 125 migration ledger entries.
- Production-only versions: 191.
- Rehearsal-only versions: 37.

The rehearsal project is therefore not a faithful current-production schema baseline. Its migration history is substantially behind and includes rehearsal-only migration entries. Do not infer production's original schema from it.

Production ledger range observed: `20261105004511` through `20261212000312`.
Rehearsal ledger latest entries include the HomsCard balance-poll rehearsal migrations from 2026-12-12/13.

## Current core-table column comparison

The following counts and differences were read from live schema metadata only; no row values were queried.

| Table | Production columns | Rehearsal columns | Differences |
|---|---:|---:|---|
| profiles | 5 | 5 | no column-name difference |
| wallets | 4 | 4 | no column-name difference |
| orders | 14 | 14 | no column-name difference |
| wallet_transactions | 10 | 9 | production-only: `baro_manual_order_id` |
| deposit_requests | 13 | 14 | rehearsal-only: `recipient_id`, `owner_exchange_rate`; production-only: `reviewer_type` |
| suppliers | 9 | 9 | no column-name difference |
| supplier_products | 12 | 12 | no column-name difference |
| order_fulfillment | 21 | 19 | production-only: `supplier_delivery`, `supplier_order_uuid` |
| order_status_events | 7 | 7 | no column-name difference |

Identical column names do not prove identical defaults, constraints, indexes, policies, triggers, grants, or function bodies. A complete structural diff remains required.

## Confirmed provenance clues

1. The first production migration `20261105004511` operates on pre-existing `orders`, `profiles`, `wallets`, and `wallet_transactions`. It revokes privileges, drops a wallet policy by name, and creates indexes; it does not create these relations.
2. `20261105004548` adds nonnegative wallet constraints, confirming the wallet relation predates that migration.
3. `20261107141959` adds `deposit_requests.request_source`.
4. `20261208111810` explicitly drops `deposit_requests.recipient_id` and `owner_exchange_rate`; production currently has neither. The rehearsal schema retaining them is expected drift, not evidence that production is wrong.
5. Production currently has `deposit_requests.reviewer_type`; it is not present in the rehearsal schema snapshot. Its exact provenance must be traced through the full recovered SQL archive and live catalog before any bootstrap claim.
6. Production `wallet_transactions` includes `baro_manual_order_id`; production `order_fulfillment` includes `supplier_delivery` and `supplier_order_uuid`. The rehearsal project is missing these production columns.

## Consequence for migration freeze

The rehearsal database cannot serve as the production-equivalent target for validating a reconstructed bootstrap. Its ledger and schema differ materially. The global migration freeze must remain in place until:
- a complete read-only production catalog export is retained (columns, types, defaults, constraints, indexes, policies, triggers, functions, grants, extensions, sequences);
- all 279 archived migration SQL bodies and hashes are verified against the production ledger;
- every pre-first-ledger object is classified as proven, inferred, or unknown;
- an isolated database is built from a documented candidate bootstrap and the exact migration sequence is replayed;
- the resulting catalog is diffed against the live production catalog with zero unexplained differences.

## Next safe work

Continue read-only provenance extraction from the production catalog and recovered migration archive. Build a candidate bootstrap only in a disposable isolated database, label inferred definitions explicitly, and never apply it to production. Keep HomsCard balance-poll PR #729 draft/inactive until the repository-wide migration freeze is legitimately cleared.
