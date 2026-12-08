# BARAN GAME — Release Safety Policy

## Non-negotiable release rules

1. Never make unrelated changes in the same pull request.
2. Never edit `main` directly. All code changes must be proposed through a pull request.
3. Never merge while any required check is pending, failing, or skipped.
4. Never treat static checks as proof that the real browser experience works.
5. Every bug fix must include a regression test that would have caught the original bug.
6. Every shared runtime, navigation, authentication, wallet, order, supplier, and pricing change must identify its callers and dependencies before editing.
7. Keep changes to wallet, deposit, order, supplier dispatch, HomsCard, pricing, and refunds isolated from visual/UI work.
8. Never run live paid orders as a routine test. Use mocks, fixtures, and supplier sandbox/test credentials.
9. Never deploy a database migration without checking permissions, data impact, idempotency, and a recovery strategy.
10. After deployment, run the live mobile browser smoke test and inspect runtime errors.

## Required validation layers

- Static integrity: HTML references, duplicate IDs/assets, missing files, and JavaScript syntax.
- Regression tests: all top-level `tests/*.test.mjs` suites.
- Browser acceptance: Playwright Chromium at a mobile viewport against the deployed storefront.
- Domain checks: feature-specific tests for auth, notifications, finance, telecom, supplier, and checkout contracts.
- Production check: HTTP response, page title, Arabic RTL document, visible storefront header, local asset responses, and uncaught browser exceptions.

## Dependency and impact discipline

Before editing a shared file:
- Search all references and callers.
- Identify global functions, event handlers, lazy-loading order, and initialization dependencies.
- Map the change to the smallest set of affected features.
- Add a test for both the intended behavior and the most likely regression.
- Do not silently swallow runtime errors or convert a real failure into a success state.

## Deployment and rollback

- Use a preview deployment first.
- Promote only the exact commit that passed all required checks.
- Keep the last known-good deployment/commit available.
- If the live smoke test fails, stop further rollout and restore the last known-good deployment.
- Re-run the live smoke test after rollback.

## GitHub repository settings still required

The repository's `main` branch was observed without branch protection. A repository administrator must enable a ruleset/branch protection for `main` with:
- Require a pull request before merging.
- Require the `Full regression and syntax checks` and `Real mobile browser smoke test` checks.
- Require branches to be up to date before merging.
- Block force pushes and branch deletion.
- Restrict direct pushes to `main`.
- Do not require a second approval if the repository has only one maintainer; keep the checks mandatory regardless.

The current GitHub connection can create code and pull requests but does not expose the repository ruleset/branch-protection write operation. Therefore this setting must be enabled by an administrator in GitHub Settings; adding a workflow alone does not lock the branch.
