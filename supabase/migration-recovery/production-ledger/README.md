# Production migration ledger archive

Current snapshot: 2026-12-20

This directory contains byte-exact SQL statement bodies exported read-only from the production Supabase `supabase_migrations.schema_migrations` ledger.

- 282 applied production migration records in the current snapshot.
- 282 SQL files, named `{version}_{name}.sql`.
- The original 279-body snapshot from 2026-12-12 was extended with the three later production statement bodies.
- For the three added files, the SQL text was compared byte-for-byte with the live ledger result and the manifest SHA-256 values were independently checked against PostgreSQL.

These files are deliberately outside `supabase/migrations/` and are **not** runnable migration inputs. The archive is for historical comparison and recovery only. It still does not contain the pre-first-migration bootstrap schema.

Do not move, replay, repair, or reapply these files against production. The isolated replay workflow remains blocked until a verified pre-ledger bootstrap schema is supplied.
