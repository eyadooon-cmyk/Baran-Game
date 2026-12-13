# Historical Bootstrap and Access-Control Chat Evidence

**Status:** Historical conversation evidence inventory — not bootstrap DDL.
**Prepared:** 2026-12-14. No production writes or schema changes were performed.

## Evidence classes
- Exact text recovered: statement is available verbatim in recovered conversation material.
- Summary only: event/object described, but original full SQL/message unavailable.
- Current catalog only: present-day state, not proof of original bootstrap.

## 2026-11-04 — initial Supabase setup
The recovered conversation summary records successful setup at 15:46:45 UTC and user confirmation that four tables appeared at 15:49:55 UTC.

Summarized original table definitions:
- profiles: id UUID primary key referencing auth.users(id) ON DELETE CASCADE; full_name text; created_at timestamptz DEFAULT now().
- wallets: user_id UUID primary key referencing auth.users(id) ON DELETE CASCADE; balance_usd numeric(12,2) DEFAULT 0; balance_syp numeric(14,2) DEFAULT 0; created_at timestamptz DEFAULT now().
- orders: id UUID primary key DEFAULT gen_random_uuid(); user_id UUID NOT NULL referencing auth.users(id); product_code text NOT NULL; player_id text; quantity integer DEFAULT 1 CHECK > 0; status text DEFAULT 'pending'; created_at timestamptz DEFAULT now().
- wallet_transactions: id UUID primary key DEFAULT gen_random_uuid(); user_id UUID NOT NULL referencing auth.users(id); amount numeric(12,2) NOT NULL; currency text CHECK IN USD/SYP; transaction_type text NOT NULL; description text; created_at timestamptz DEFAULT now().

The summary describes handle_new_user() inserting into profiles and wallets, plus on_auth_user_created AFTER INSERT on auth.users. The literal original CREATE TABLE/function/trigger SQL was not recovered byte-for-byte.

Initial policy names recorded: Read own profile; Update own profile; Read own wallet; Read own orders; Create own orders; Read own transactions. The summary says auth.uid() ownership predicates were used, but does not preserve all original role/command clauses or exact SQL.

## 2026-11-04 — wallet permission repair
Exact SQL text recovered:
```sql
GRANT SELECT ON TABLE public.wallets TO authenticated;
```
The associated summary records permission denied for table wallets, RLS remaining enabled, and a policy named Users can view their own wallet using auth.uid() = user_id. The full DROP/CREATE POLICY statement and exact execution timestamp were not recovered.

A later policy inventory around 22:21 UTC reportedly showed duplicate wallet read policies. The exact pasted inventory is unavailable; duplication is not grounds to drop a live policy.

## 2026-11-05 — deposit request service-role read
Exact SQL text recovered:
```sql
GRANT SELECT ON TABLE public.deposit_requests TO service_role;
```
The summary records successful execution (Success. No rows returned.) and subsequent restoration of an admin control requiring server-side reads. This is a narrow read grant.

## 2026-11-06 — admin/profile and monitoring errors
The summary records a baran-admin profiles read failure around 15:01 UTC and a 403 involving admin_monitor_snapshot around 15:26 UTC. Permission/cron fixes are summarized, but exact SQL and complete role context are unavailable. Do not synthesize grants from these summaries.

## Provenance cross-check
- First tracked migration 20261105004511 proves orders, wallet_transactions, profiles, and wallets existed when it ran; it does not contain their original CREATE TABLE statements.
- That migration revokes browser-role EXECUTE on pre-existing zero-argument handle_new_user() and rls_auto_enable(), and drops wallet policy Users can view their own wallet with IF EXISTS. This does not prove the policy's earlier definition.
- Migration 20261121154653_create_loyalty_account_for_new_auth_users.sql later adds customer_loyalty provisioning to handle_new_user(); do not backdate that behavior into the initial setup.
- Current production RLS, functions, grants, triggers, and catalog metadata are present-day evidence only.

## Safe reconstruction decision
1. Preserve exact recovered SQL snippets as evidence, not as a complete migration.
2. Keep summarized table definitions and policy names marked summary-only.
3. Do not create a synthetic bootstrap migration from these fragments.
4. Do not alter production grants, policies, functions, triggers, or tables based on this document.
5. Keep the migration freeze until a dated pre-ledger export or original bootstrap artifact is found and an isolated replay achieves explainable catalog parity.