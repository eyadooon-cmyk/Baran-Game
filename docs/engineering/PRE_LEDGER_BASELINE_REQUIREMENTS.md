# Pre-ledger Baseline Requirements — Derived Manifest

**Snapshot:** 2026-12-12  
**Purpose:** Record only what the first tracked migration proves it expected to find before it ran. This is a requirements manifest, not recovered bootstrap DDL.

## Directly proven by migration 20261105004511

| Object | Required pre-existing state | Evidence strength |
| --- | --- | --- |
| `public.orders` | Relation exists and accepts an index on `user_id`; has a `user_id` column suitable for a B-tree index | Direct |
| `public.profiles` | Relation exists and is named in a table-level REVOKE | Direct |
| `public.wallet_transactions` | Relation exists and accepts an index on `user_id`; has a `user_id` column suitable for a B-tree index | Direct |
| `public.wallets` | Relation exists and is named in a table-level REVOKE; a policy named `Users can view their own wallet` is targeted by DROP POLICY IF EXISTS | Direct for relation; policy existence is not proven |
| `public.handle_new_user()` | Function exists with a callable zero-argument signature, because privileges are revoked on that exact signature | Direct |
| `public.rls_auto_enable()` | Function exists with a callable zero-argument signature, because privileges are revoked on that exact signature | Direct |
| `public.orders_user_id_idx` | Created if absent on `orders(user_id)` | Direct post-migration action; no pre-migration existence implied |
| `public.wallet_transactions_user_id_idx` | Created if absent on `wallet_transactions(user_id)` | Direct post-migration action; no pre-migration existence implied |

## Privilege changes made by the first migration

The migration revokes `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN` on the four listed tables from `anon` and `authenticated`.

It revokes `EXECUTE` on `handle_new_user()` and `rls_auto_enable()` from `PUBLIC`, `anon`, and `authenticated`.

These statements prove the named objects had to resolve at migration time. They do not reconstruct the complete grants before the migration.

## Policy interpretation

The migration runs:

```sql
DROP POLICY IF EXISTS "Users can view their own wallet" ON public.wallets;
```

This proves that the migration safely removes that named policy if present. Because of `IF EXISTS`, it does **not** prove that the policy existed in the production baseline, nor does it reveal its original expression, roles, or command scope.

## Function / trigger interpretation

The migration comments that existing auth/event triggers continue to invoke their functions. Combined with live inspection, this is consistent with the auth-user trigger invoking `handle_new_user()` and the DDL event trigger invoking `rls_auto_enable()`. The live trigger definitions are not, by themselves, proof of their exact pre-ledger definitions.

## What this manifest intentionally does not infer

It does not specify:
- Original table columns beyond the indexed `user_id` fields.
- Original column types, nullability, defaults, primary keys, foreign keys, checks, or indexes.
- Original RLS enablement state or complete policy set.
- Original trigger definitions, trigger ordering, or function bodies.
- Whether the two new indexes already existed before the first migration.
- Any bootstrap SQL that would be safe to replay on a blank database.

## Recovery gate

A verified pre-ledger backup/export or original bootstrap artifact is still required to recover historical DDL. Until then, this manifest is a constraint list for comparing candidate artifacts only.

**Do not** turn this manifest into a migration, run `db push`, repair migration history, or execute DDL against production. Keep production unchanged.


## Separate recovered conversation evidence — 2026-12-19

This requirements manifest intentionally describes only what migration `20261105004511` proves by itself. A separate review of prior conversations now establishes that the operator approved and successfully executed the initial manual Supabase schema creation on 2026-11-04. That bootstrap included the four core tables and an initial wallet policy named `Users can view their own wallet`; a permission error later that day led to a SELECT grant and creation of that policy. Thus the first migration's `DROP POLICY IF EXISTS` target is now conversation-proven to have existed in this project, although the migration alone could not prove it.

See `docs/engineering/PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md` for the recovered partial schema, policies, timeline, and still-unknown definitions. This does not turn the requirements manifest into executable bootstrap SQL.
