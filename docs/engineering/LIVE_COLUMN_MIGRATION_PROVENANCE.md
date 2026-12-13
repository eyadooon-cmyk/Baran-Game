# Live column migration provenance tool

**Status:** read-only evidence tool; not a migration generator.

## Purpose

The production schema export now produces a sanitized structural inventory. This tool compares that inventory with the archived production migration SQL and reports, column by column, whether the archived ledger contains:

- a literal column declaration inside a matching `CREATE TABLE`;
- a literal `ALTER TABLE ... ADD [COLUMN]` statement;
- no matching static column DDL.

It records exact migration filenames for positive matches. SQL comments, string literals, and dollar-quoted function bodies are masked before matching to avoid treating examples or dynamic SQL as static DDL.

## Run

```sh
node scripts/engineering/compare-live-schema-columns.mjs \
  --inventory /path/to/baran-production-schema-inventory.json \
  --migrations supabase/migration-recovery/production-ledger \
  --out /tmp/live-column-provenance.json

node --test tests/engineering/live-column-provenance.test.mjs
```

## Interpretation

A positive match proves only that the archived SQL text contains the matching static statement. A missing match does **not** prove the column predates the ledger: dynamic SQL, renames, helper functions, dashboard/manual DDL, restore, or external automation may explain the current state.

The report includes live type/nullability/default-presence metadata for context, but does not infer historical definitions. It is not a schema bootstrap, migration generator, or authorization to apply DDL.

## Safety

- Local static file analysis only; no database connection or SQL execution.
- No migration repair, restore, DDL, or DML.
- Never use a no-match result to recreate a table or drop a column.
- Keep production purchase, fulfillment, wallet, deposit, and supplier paths unchanged.
