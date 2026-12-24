# Production migration ledger archive

Snapshot: 2026-12-24

This directory contains byte-exact SQL statement bodies exported from the production Supabase `supabase_migrations.schema_migrations` ledger.

- 292 applied production migration records.
- 292 SQL files, named `{version}_{name}.sql`.
- The original 279/279 archive entries retain their Git blob SHA-1 verification. Thirteen later entries were recovered from the live ledger; their SQL SHA-256 values and character counts are recorded in the manifest.
- The latest finance migration, `20261224221501_separate_supplier_cost_fx_from_retail_rate.sql`, was applied only after explicit owner authorization and a successful disposable clone of the current production schema.
- These files are deliberately outside `supabase/migrations/` and are **not** runnable migration inputs.

Use this archive for historical comparison and recovery only. It does not contain the pre-first-migration bootstrap schema. Do not move, replay, repair, or reapply these files. The one-off finance migration does not lift the historical migration freeze or authorize other production DDL.
