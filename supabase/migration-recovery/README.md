# Production migration recovery snapshot

**Evidence archive only. Not a Supabase CLI migration directory. Do not execute files from this folder.**

The `production-ledger/` directory and manifest now contain 292 exact SQL bodies matching the live production `supabase_migrations.schema_migrations` ledger through version `20261224221501`. This includes the specifically authorized finance migration, archived byte-for-byte after application.

The original 279-row archive remains in `production/` as a historical snapshot; the complete current ledger is in `production-ledger/`. The manifest records SHA-256, source version/name, and character count for every current body.

This archive exists only to recover and verify repository history. The pre-2026-11-05 bootstrap schema is still missing, so this does not establish a clean-install replay baseline. Do not copy these files into `supabase/migrations/`, run `db push`, use `migration repair`, or replay the archive. The historical migration freeze remains active.
