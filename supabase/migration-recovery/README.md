# Production migration recovery snapshot

**Evidence-only copy. Not a Supabase CLI migration directory. Do not execute files from this folder.**

This archive contains **282 exact SQL bodies** recovered from the production `supabase_migrations.schema_migrations` ledger. The original 279 bodies were extracted on 2026-12-12; three additional production ledger rows dated 2026-12-14 were read and hash-verified on 2026-12-18. Each file is the exact joined text of its stored `statements` array. The manifest records source version/name, SHA-256, and character count for every body.

The archive is evidence-only. The live `supabase/migrations` directory and production database are not changed by this snapshot. Do not copy these files into the deployable migration directory, run `db push`, or repair the migration ledger. The separate pre-ledger bootstrap schema is still missing, so a clean-room replay remains blocked.
