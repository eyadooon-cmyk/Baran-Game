## Change safety checklist

- [ ] I identified the exact user-visible behavior this change is intended to affect.
- [ ] I checked callers, shared globals, event listeners, lazy-loaded modules, and dependent pages before editing.
- [ ] I added or updated a regression test that fails on the old behavior.
- [ ] I ran the relevant existing tests and checked the full regression workflow.
- [ ] I verified mobile layout and navigation when the change affects the storefront or admin UI.
- [ ] I verified that unrelated pages and flows remain unchanged.
- [ ] I did not change wallet balances, order creation, supplier dispatch, HomsCard, pricing, deposits, or refunds unless explicitly required and separately tested.
- [ ] If a database migration is included, it is additive, reviewed, and has a safe rollback/recovery plan.
- [ ] If deployment behavior is affected, I verified the preview before production and the live site after deployment.

## Impact boundaries

**Files/areas changed:**

**Expected behavior change:**

**Unchanged critical flows:**

**Tests and evidence:**

**Rollback plan:**
