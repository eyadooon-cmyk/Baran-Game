# BARAN database baseline — accepted reconstruction and forward path

**Decision:** ACCEPT BEST-AVAILABLE BASELINE; CLOSE THE HISTORICAL-BACKUP SEARCH  
**Project:** `Baran-Game` (`yabpmdzsiuyxxkcqakfs`)  
**Historical cutoff:** before first tracked migration `20261105004511`  
**Production impact:** none — documentation only  
**Deployability:** this document is not SQL and is not a bootstrap/migration script.

## 1. Decision

The missing verbatim 2026-11-04 SQL Editor transcript and a pre-ledger database dump are accepted as unavailable historical artifacts. They are no longer blockers to understanding or maintaining the live system.

BARAN's working baseline is now represented by three complementary records:

1. **Historical bootstrap evidence:** `PRE_LEDGER_CHAT_BOOTSTRAP_EVIDENCE.md` — recovered conversation evidence for the 2026-11-04 manual bootstrap, including partial table definitions, RLS policies, auth trigger behavior, and the later wallet SELECT correction.
2. **Migration history:** the 282 applied production migration records and recovered SQL bodies, beginning at `20261105004511` and ending at `20261214165425`. These are the authoritative tracked forward changes, not a substitute for the missing original bootstrap SQL.
3. **Current live schema snapshot:** `prototypes/pre-ledger-baseline-candidate/live-catalog-snapshot.json` — read-only production catalog evidence for the captured current state. It is the reference for current structure only, never proof of the original 2026-11-04 DDL.

The machine-readable `candidate-inventory.json` remains the object/attribute-level evidence index. It must remain non-deployable.

## 2. Accepted historical baseline

The recovered conversation establishes that the operator approved and successfully executed a manual Supabase schema setup on 2026-11-04 at approximately 15:44 UTC. The initial core relations were:

- `public.profiles`
- `public.wallets`
- `public.orders`
- `public.wallet_transactions`

The conversation record includes partial columns, keys, defaults, RLS enablement, five initial policies, and the `handle_new_user()` / `on_auth_user_created` behavior. A later same-day wallet SELECT permission correction is also documented.

The recovered conversation is a summarized record, not a verbatim SQL transcript. The details explicitly listed there are accepted as conversation-proven; anything omitted remains unknown. In particular, do not manufacture original types, nullability, constraints, indexes, grants, trigger DDL, or full function bodies.

## 3. Evidence classification rules

Use these labels consistently in future engineering work:

| Label | Meaning | Permitted use |
|---|---|---|
| `conversation-proven` | Explicitly described in the recovered 2026-11-04 conversation summary and confirmed successful by the operator | Historical fact, limited to recorded details |
| `direct-precondition` | Required to exist by the first tracked migration | Historical existence/requirement only |
| `later-ledger-delta` | Explicit change in an applied migration after the cutoff | Exact forward change from that migration onward |
| `current-only` | Observed in the read-only live catalog | Current-state reference only |
| `inferred` | Tentative deduction from multiple sources | Hypothesis only; never silently promoted to fact |
| `unknown` | No adequate evidence | Leave unspecified; do not guess |

A current column or policy may have been added, renamed, removed, or manually changed after the historical cutoff. Current catalog state must not be copied backward into the historical baseline without dated evidence.

## 4. Objects not to fold into the Nov 4 bootstrap

- `deposit_requests`: proven to exist by the first manual Sham Cash UI commit on 2026-11-05 01:41:20 UTC, but its creation time and original DDL are unresolved. It is not proven to be part of the Nov 4 four-table bootstrap.
- `wallet_transfers`: a later feature created by a tracked migration; not part of the initial wallet bootstrap.
- `wallet_exchange_settings` and `wallet_exchange_transactions`: later owner-exchange feature objects, now retired; not part of the initial bootstrap.
- Supplier, fulfillment, notification, loyalty, BARO, and other later objects must be traced through their own migrations and evidence. Do not backdate them into the initial schema.

## 5. Forward engineering baseline — how to proceed

From this point, engineering should proceed from the **verified current production schema plus the applied migration ledger**, not by attempting to replay a guessed pre-ledger schema.

For every future schema change:

1. Inspect the current live object and all callers/dependencies read-only.
2. Identify the latest applied migration boundary and the relevant tracked SQL history.
3. Write a new forward-only migration through the repository's established migration workflow; never rewrite or replay the historical baseline.
4. Test the migration and dependent application paths in a disposable environment.
5. Compare the resulting schema and behavior against the captured current-state contract.
6. Require explicit review before merge/deploy. No production change is implied by this document.

A fresh blank-database bootstrap remains a separate future deliverable. It must be produced only from a separately reviewed, fully evidenced reconstruction or a newly designed clean-install baseline. It must not be represented as the original 2026-11-04 SQL.

## 6. Safety invariants

This reconstruction work must not change:

- orders, checkout, fulfillment, supplier dispatch, HomsCard catalog or supplier controls;
- customer or admin wallets, wallet transactions, deposits, finance ledgers, balances, or loyalty points;
- prices, FX values, product visibility, or purchase paths;
- Sham Cash provider controls — customer deposits remain manual and `auto_credit_enabled=false` is intentional;
- production schema, migration ledger, or data.

No production DDL/DML, migration replay/repair, `db push`, restore, supplier API call, purchase, or financial action is authorized by this baseline decision.

## 7. Completion criteria

The historical reconstruction task is considered complete for operational purposes when:

- the Nov 4 four-table bootstrap and its partial details are recorded with their evidence source;
- the first tracked migration and all 282 applied migration entries are reconciled and preserved;
- the current live catalog snapshot is retained separately and labelled current-only;
- unresolved historical details are explicitly listed rather than guessed;
- future work uses forward-only migrations against the verified current baseline.

**Status:** criteria satisfied by the evidence records linked above. The missing verbatim historical SQL remains a documented limitation, not an active blocker.
