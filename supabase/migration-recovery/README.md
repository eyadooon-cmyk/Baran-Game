# Production migration recovery snapshot

**Evidence-only copy. Not a Supabase CLI migration directory. Do not execute files from this folder.**

These 283 SQL bodies were read from the production `supabase_migrations.schema_migrations` ledger through 2026-12-21 using a read-only query. Each file is the exact joined text of the stored `statements` array. The manifest records SHA-256, source version/name, and character count for every body.

This folder exists only to recover and verify repository history. The live `supabase/migrations` directory and the production database were not changed by this snapshot. Do not copy these files into the deployable migration directory, run `db push`, or repair the migration ledger until the reconciliation procedure and isolated rehearsal are approved.
