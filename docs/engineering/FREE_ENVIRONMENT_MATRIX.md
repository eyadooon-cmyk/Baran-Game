# BARAN free environment matrix

Status: current-schema clone implemented; isolation guards added; latest branch checks are being rerun. No production changes were made.

This design replaces the need for a paid Supabase staging branch for repeatable engineering tests. It does not claim that a local stack is identical to the hosted production platform.

## Environment mapping

| Production / hosted environment | Free replacement | What it covers | Remaining difference |
| --- | --- | --- | --- |
| Supabase database schema | Disposable local Supabase stack in GitHub Actions | Current schema, functions, policies, indexes, triggers, sequences; no production rows | Hosted extensions/services may differ |
| Supabase Auth | Local GoTrue/Auth service in the same stack | Local auth endpoint and synthetic test identities | No production users, sessions, MFA or provider secrets |
| Supabase Data API | Local PostgREST endpoint | REST availability and schema exposure smoke checks | No production traffic or network path |
| Supabase Storage | Local Storage API | Endpoint and local bucket API smoke checks | No production objects or provider integration |
| Supabase Edge Functions | Deno checks and targeted mock-backed runtime tests | Function type/syntax plus selected isolated route behavior | Not every function has a local runtime integration test; no live supplier/payment calls |
| SQL integration DB | Disposable PostgreSQL service in GitHub Actions | Targeted transactions, locks, constraints, RPCs, ACLs and rollback assertions | Does not emulate Auth/Storage by itself |
| Browser / customer UI | Cloudflare Pages Preview + Playwright | Responsive UI and browser smoke tests | Preview is not production traffic |
| Admin browser | Isolated admin acceptance + authenticated preview session | Isolated DOM/mobile inspection of 24 panels; authenticated live admin session remains unverified | Protected read-only admin snapshot flow still needs a real protected session |
| CI / security | GitHub Actions regression, CodeQL and repository controls | Repeatable automated gates | Hosted secrets are only used by explicit read-only jobs |
| Restore rehearsal | Disposable local Supabase restore from a schema-only snapshot | Schema restore and structural parity | Not a historical pre-ledger migration replay or full disaster-recovery backup |

## Selected free isolation strategy

The accepted alternative is a **read-only current-production-schema export restored into a disposable local Supabase stack in GitHub Actions**. This is the working environment strategy for current BARAN/HomsCard engineering tests; it avoids a paid hosted Supabase branch and does not depend on replaying the historical migration chain.

The workflow intentionally does not reconstruct production customer data, hosted secrets, real provider connections, or production sessions. It clones the current database structure only, then tests against the isolated local stack. Historical migration replay is not a prerequisite or a remaining blocker for this selected workflow.

## Safety controls in the new workflow

- Production database URL is read only by `supabase db dump --remote=...`.
- The dump is schema-only. No table data or custom roles are requested.
- The SQL dump stays inside the ephemeral GitHub-hosted runner; it is not uploaded as an artifact, committed, or printed.
- The source project reference is checked before connecting.
- The dump is restored only into the local Supabase stack created by that workflow.
- Default privileges for `anon` and `authenticated` are revoked before restoring the custom schemas, so the target database's defaults do not silently broaden access.
- Structural inventories are compared after restore. The comparison covers schema names, tables/columns/constraints, indexes, policies, triggers, sequences, function signatures and DDL object counts. It does not compare function bodies, policy expressions, grants or data.
- Local Auth, REST and Storage endpoints are smoke-tested.
- The local stack and schema dump are removed at the end of the run.
- No production DDL, data writes, migration repair, Edge Function deploy, supplier request, purchase, wallet action, or price change occurs.

The workflow requires the existing GitHub Actions secret `SUPABASE_PRODUCTION_DB_URL` or `SUPABASE_DB_URL`. It never prints that value. If neither secret exists, it fails before connecting.

## Verified current-schema clone

GitHub Actions run: https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50855379930

- Run conclusion: success; head `736a7446866acf55ccf11a550d628225c56de3c7`.
- Production schema-only export, disposable local Supabase initialization, restore, inventory comparison, API smoke checks, and cleanup all completed successfully.
- Exact structural inventory equality was confirmed for schemas, tables/columns/constraints, indexes, policies, triggers, sequences, function signatures, and DDL object counts.
- Inventory counts: 91 tables, 146 functions, 85 policies, 151 indexes, and 48 triggers in both source and restored local schema.
- Local Auth, PostgREST and Storage endpoints responded successfully.
- The dump remained in ephemeral runner storage and was removed; no artifact was uploaded.

## Additional verification on PR #804 head

Head: `d30c56163332eb9d4fb156a499f6192eed2964c8`.

- [HomsCard disposable PostgreSQL integration](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50860379483): passed targeted concurrency/lease, stale-token rejection, readiness preservation, retry cap, disable-during-flight, scheduler guard, replay/signature, ACL and health-probe assertions.
- [Release safety gates](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50860379492): passed 803 top-level Node tests, tracked JavaScript checks, all tracked Edge Function Deno type-checks, isolated Chromium inspection of 24 admin panels, public storefront mobile smoke and responsive/accessibility audits.
- [CodeQL](https://github.com/eyadooon-cmyk/Baran-Game/actions/runs/50860379548): completed successfully.
- The authenticated live admin session step was skipped because no protected session was configured. Isolated panel inspection is not a substitute for that check.
- These PostgreSQL and runtime tests use disposable/test infrastructure; they do not call the live supplier or write to production.

## Remaining scope (not blockers for the isolated schema-clone workflow)

- A protected, read-only admin browser acceptance check can be performed when an authorized session is available. The isolated 24-panel DOM/mobile inspection is already green; it is not represented as an authenticated admin-session test.
- Local Edge Function runtime coverage can be expanded incrementally with synthetic/mock secrets only; this is follow-on HomsCard test coverage, not a prerequisite for the schema-clone workflow.
- The dedicated safety test `tests/supabase-local-schema-clone.safety.test.mjs` guards the workflow contract: production URL is used for schema-only dump, no remote mutation command is introduced, no schema/data artifact upload is configured, and temporary files are removed in an always-run cleanup step.

A passing run proves a useful free current-state test environment. It does not prove a full production clone: managed Supabase service versions, production secrets, customer data, real external providers and the historical bootstrap chain are intentionally excluded.
