# BARAN GAME — Reference-Matched Storefront Work

## Scope and safety
- Target is the existing BARAN GAME customer storefront, not a new project.
- Visual target: the user's original black/purple BARAN GAME mobile screenshot, with the agreed restrained Next-Gen Premium glass/depth treatment.
- Preserve all existing customer authentication, product/catalog sources, pricing, checkout, order, wallet, supplier, notification, and support behavior.
- No database migrations, Edge Function changes, supplier calls, real purchases, balance changes, price/FX changes, or production deployment are part of this UI work.
- Work only on this feature branch until all visual, interaction, regression, and mobile checks pass; production merge/deploy requires explicit approval.

## Initial repository audit (main @ 508e0124de34597b8b0c6e2c2542988e10a1f2e8)
- Main entry is a large single-page `index.html` (785,710 characters at audit time), Arabic RTL.
- Existing home section is `#home.baran-home-v3`; it currently contains search, four discover/category cards, account shortcuts, and a service promise.
- Existing home markup does not currently present the complete reference composition (notably the large PUBG/Free Fire hero banner, the reference-style featured product row, and the full four-feature strip).
- Existing primary navigation is `#baranBottomNav.baran-bottom-nav`, with five working section-navigation buttons: account, wallet, home/store, orders, support.
- Existing customer sections include games, apps, telecom, digital wallets, favorites, wallet, account, orders, and support. Keep their IDs and existing navigation targets stable.
- Existing CSS is layered across multiple files, including `baran-premium.css`, `baran-bottom-nav.css`, `baran-store-premium-20261127-v1.css`, `baran-visual-consistency-20261129.css`, and `storefront-final-polish.css`. Avoid broad overrides that can conflict with page-specific layouts.
- `#customerNotificationsModal` has dedicated behavior and layout; do not repurpose it.
- No duplicate HTML IDs were found in the initial extraction of `index.html`.

## Visual acceptance criteria
1. Match the reference's mobile composition and hierarchy: compact top brand/header controls; large promotional PUBG/Free Fire banner; four category cards; featured products with image, title, SYP price and purchase affordance; four trust/benefit tiles; five-item bottom navigation.
2. Keep the original dark/black and violet identity. Apply glass, subtle depth, controlled violet glow, and restrained motion without changing the layout hierarchy.
3. Preserve Arabic RTL, readable Cairo typography, safe-area spacing, and responsive behavior on narrow Android screens.
4. Use existing product data and existing navigation/checkout functions. Never hardcode sample prices or invent product availability.
5. Every visible interactive control must have a verified action and accessible name/focus state. No decorative dead buttons.
6. Do not remove or hide existing sections or working controls to make the screenshot easier to imitate.

## Implementation sequence
- Phase A: finish inventory of home/catalog data sources, banner assets, product rendering, and button handlers.
- Phase B: implement the home composition in isolated, scoped markup/styles; keep existing section IDs and business logic unchanged.
- Phase C: map and test every home control plus the five bottom-nav destinations.
- Phase D: run regression/syntax, CodeQL, and real mobile browser smoke; compare a phone screenshot against the supplied reference.
- Phase E: open a draft PR for review. Do not merge or deploy without explicit user approval.

## Initial blockers / verification still required
- Confirm which existing product-rendering function/data source can safely provide the featured home products without adding a second catalog path.
- Confirm the current hero/banner asset candidates and licensing/availability before selecting them.
- Capture a real mobile screenshot from the branch and compare against the original reference before claiming visual equivalence.


## Preview identity follow-up (15 Dec 2026)
- The first mobile smoke attempt correctly rejected a Cloudflare Pages deployment whose commit SHA matched but whose published branch name was the preceding working branch.
- Keep the exact-commit AND exact-branch check; do not weaken it. A fresh commit on this PR head branch is required to make Cloudflare publish the matching branch identity before rerunning the phone-browser smoke test.
- This is validation bookkeeping only and does not authorize production merge or deployment.
