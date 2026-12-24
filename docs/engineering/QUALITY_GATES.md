# BARAN Engineering Quality Gates

This document defines the minimum engineering contract for changes to BARAN GAME.

## Non-negotiable principles

1. A green syntax check is not proof that a feature works.
2. A static DOM inspection is not an authenticated live-admin test.
3. A screenshot artifact is not a visual-regression baseline until an approved reference is compared against it.
4. No automatic deletion or mass refactoring based only on text similarity.
5. Tests must never make real purchases, debit wallets, approve orders, or mutate supplier/finance production data.
6. Every UI change must be checked at mobile and desktop widths and its screenshots reviewed.
7. Every database or Edge Function change must be checked for compatibility, authorization, idempotency, and failure recovery.
8. No PR is considered verified until the exact tested commit is the one merged and deployed.

## Current automated gates

- Repository inventory: file counts, largest files, workflow/test inventory, inline versus linked HTML assets, and local asset references.
- PostCSS-based CSS cascade audit across tracked stylesheets and inline style blocks; high-risk conflicts include exact source locations and are uploaded as a review artifact. Parse errors block the gate; inherited conflicts remain advisory until safely reconciled.
- Existing duplicate/workflow audit: broken test references are blockers; repeated code candidates are advisory only.
- YAML 1.2 validation for every GitHub Actions workflow, including duplicate-key checks.
- JavaScript and MJS syntax checks across the repository.
- Node regression suite.
- Supabase Edge Function type checks.
- Isolated Chromium inspection of all 24 admin panels using real HTML and local CSS, without scripts or production data; every visible admin interactive target must be at least 44px in both dimensions where applicable, with mobile CSS using a 48px safety floor.
- Public mobile browser smoke test against the exact Cloudflare Pages preview.
- Public storefront layout and accessibility checks on mobile and desktop, including keyboard navigation and focus management for the side drawer.
- Web Vitals and resource-size telemetry (LCP, CLS, long tasks, navigation timing, JS/CSS/image/font transfer sizes) at mobile and desktop widths; CLS is gated at 0.1, while other budgets remain report-only.
- Main-branch screenshot baseline capture for all 24 admin panels, exact-production-commit smoke tests after automatic merges, and dimension-aware pixel-diff reports on pull requests; legitimate height/width changes are compared on a common canvas with uncovered space marked visibly and recorded for review rather than misclassified as corrupt screenshots.
- Migration freeze guard: PRs cannot modify Supabase migration files until production/local migration history is reconciled.
- Inline-markup debt guard: PRs may keep or reduce existing inline event handlers, style attributes, style blocks, and inline scripts, but may not increase their aggregate count across HTML files.
- CodeQL security analysis for JavaScript and TypeScript.
- Privacy-safe CI artifacts for screenshots and machine-readable reports.

## What each kind of evidence proves

| Evidence | What it proves | What it does not prove |
| --- | --- | --- |
| Syntax/type checks | Code parses and types are valid | Runtime correctness |
| Unit/regression tests | Tested logic contracts hold | Uncovered flows |
| Isolated admin DOM inspection | Static markup/CSS structure and panel layout | Login, permissions, live data |
| Public browser smoke | Preview loads and public flows render | Protected admin correctness |
| Authenticated admin smoke | Protected panels can be opened in a dedicated read-only session | Write workflows unless explicitly tested in a safe sandbox |
| Screenshot artifact and pixel diff | What the tested build looked like and which pixels changed against the latest main baseline | Whether a difference is intentional or should be accepted without review |
| CodeQL | Detected security/code-quality patterns | All security defects |

## Required release discipline

- Keep production and test identities/data separate.
- Use dedicated test accounts and read-only sessions for protected inspection.
- Keep secrets in GitHub/Supabase secret stores; never put them in test reports.
- Review screenshots and accessibility findings before accepting visual changes.
- Add an approved visual baseline before enabling strict pixel-diff blocking for a page.
- Prefer small, reversible PRs over broad mechanical rewrites.
- Automatic merge must wait for the release gates and CodeQL to succeed on the exact same commit SHA.
- If a gate is skipped, publish the exact reason and do not describe it as passed.

## Next engineering layers

1. Explicit visual-change approval and baseline-update flow; pixel diffs remain review-only until that approval path exists.
2. Dedicated authenticated admin read-only browser session.
3. Accessibility debt reduction to zero serious/critical violations.
4. Performance budgets based on measured production baselines.
5. Dependency and migration inventory with rollback verification.
6. Module boundaries and safe extraction plan for the large storefront entrypoint.


### Migration gate clarification — 2026-12-24

The migration-freeze check applies to changes under the active supabase/migrations directory only. It must not block work in supabase/migration-recovery/, catalog evidence, tests, or isolated rehearsal workflows. Those recovery artifacts are explicitly non-deployable until reviewed. The freeze is not a blanket ban on database engineering; it is a boundary preventing unreconciled SQL from entering the deployable migration history.
