# Secure production schema export (read-only)

This workflow creates an encrypted, schema-only snapshot to recover the exact production object definitions before any additive HomsCard migration is designed.

## Required GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

1. Database connection URI: the workflow first uses `SUPABASE_PRODUCTION_DB_URL`; if that secret is absent, it falls back to the existing `SUPABASE_DB_URL`. Either value must be the PostgreSQL connection URI for production project `yabpmdzsiuyxxkcqakfs`. If neither secret exists, add `SUPABASE_PRODUCTION_DB_URL` from Supabase **Project Settings → Database → Connection string**. Use a connection option supported by your network; the project reference must remain present in the URI. Never paste this URI into an issue, PR, chat, or workflow file.
2. `BARAN_SCHEMA_DUMP_PASSPHRASE`: a unique, randomly generated passphrase of at least 24 characters. Save it somewhere secure because it is needed to decrypt the artifact. Do not reuse the database password.

Do not put either value in repository files or logs.

## Run it

Open **Actions → BARAN secure production schema export → Run workflow** and run it against the default branch. The workflow checks that the database URI identifies the expected production project before connecting.

The workflow uses the Supabase CLI schema dump for only `public` and `private`, requests no data or custom roles, and generates a sanitized inventory containing table and column identifiers plus DDL object counts. The inventory excludes defaults, function bodies, data, secrets, and full DDL. It then encrypts the SQL with symmetric AES-256 OpenPGP (integrity-protected), deletes the plaintext file before upload, and retains the artifacts for one day. The repository is public, so uploading plaintext SQL is prohibited; only the encrypted SQL and sanitized inventory may be uploaded.

## Decrypt after downloading the artifact

Download and extract the artifact on a trusted device with GnuPG installed. Verify the encrypted artifact checksum first:

```sh
sha256sum -c baran-production-schema.sql.gpg.sha256
```

Then enter the passphrase without putting it in shell history:

```sh
read -rsp "Schema artifact passphrase: " BARAN_SCHEMA_DUMP_PASSPHRASE
echo
gpg --batch --yes --pinentry-mode loopback \
  --passphrase-fd 3 \
  --output baran-production-schema.sql \
  --decrypt baran-production-schema.sql.gpg 3<<<"$BARAN_SCHEMA_DUMP_PASSPHRASE"
unset BARAN_SCHEMA_DUMP_PASSPHRASE
```

Keep the decrypted SQL private. It contains database structure, function definitions, policies, and privilege statements. Do not commit it to this public repository or paste it into a public issue.

## Safety boundary

- This is a manually dispatched, read-only export. It does not apply migrations, alter schema, change data, run `db push`, or enable a cron job.
- It does not export table rows or custom roles.
- The Supabase CLI excludes managed schemas such as `auth`, `storage`, and extension-owned schemas by default. This is not a full disaster-recovery backup.
- A successful artifact is evidence of the current live schema, not by itself proof of the historical pre-ledger bootstrap schema. We will compare it with the 279 archived migrations and the production catalog before drafting any migration.
- Never restore this dump directly to production or use it as an apply script.
