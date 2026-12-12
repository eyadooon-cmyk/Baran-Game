# Production migration ledger archive

Snapshot: 2026-12-12

This directory contains byte-exact SQL statement bodies exported read-only from the production Supabase `supabase_migrations.schema_migrations` ledger.

- 279 applied production migration records.
- 279 SQL files, named `{version}_{name}.sql`.
- 279/279 Git blob SHA-1 values independently matched the corresponding production statement body.
- These files are deliberately outside `supabase/migrations/` and are **not** runnable migration inputs.

Use this archive for historical comparison and recovery only. It does not contain the pre-first-migration bootstrap schema. Do not move, replay, repair, or reapply these files without a separate reviewed reconciliation and isolated replay.
