# Production migration ledger archive

Snapshot: 2026-12-21

This directory contains byte-exact SQL statement bodies exported read-only from the production Supabase `supabase_migrations.schema_migrations` ledger.

- 283 applied production migration records.
- 283 SQL files, named `{version}_{name}.sql`.
- The original 279/279 archive entries retain their Git blob SHA-1 verification. Four later entries were recovered from the live ledger and their SQL SHA-256 values and character counts are recorded in the manifest.
- These files are deliberately outside `supabase/migrations/` and are **not** runnable migration inputs.

Use this archive for historical comparison and recovery only. It does not contain the pre-first-migration bootstrap schema. Do not move, replay, repair, or reapply these files without a separate reviewed reconciliation and isolated replay.
