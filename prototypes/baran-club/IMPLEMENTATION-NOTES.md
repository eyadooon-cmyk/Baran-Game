# BARAN CLUB — implementation notes (draft)

## Scope and safety
- This work is isolated on branch `baran-club-visual-prototype`.
- The prototype at `prototypes/baran-club/index.html` is standalone, uses fictional sample data, and is not linked from the production storefront.
- No Supabase writes, migrations, production pricing, balances, orders, supplier calls, or purchase/shipping paths were changed.
- No automatic loyalty awards or coupon redemption are enabled by this work.

## Existing implementation audit
- Customer UI logic currently lives in `loyalty-coupons.js`.
- It reads `customer_loyalty`, `loyalty_tiers`, `loyalty_transactions`, `get_my_loyalty_coupons`, and `get_my_loyalty_reward_config`.
- Current tier display is based on `lifetime_earned` and `loyalty_tiers.min_lifetime_points`, not rolling 12-month eligible spend.
- Existing coupon UI explicitly says the coupon is usable for eligible BARO orders only. This is incompatible with the intended BARAN CLUB direction and must not be reused as an automatic-order redemption path.
- Existing redeem RPC is tied to a 1,000-point / $1 coupon model. Coupon application to ordinary automatic orders has not been verified as a safe, complete flow.
- Existing order-award trigger for automatic orders was found disabled in the prior read-only audit. The BARO manual path is out of scope and must remain untouched.
- The current points schema stores integer points; fractional carry for very low-margin items requires a separate design decision.
- Existing tier multipliers/config and duplicated thresholds need a single authoritative configuration before activation.

## Draft business policy — not approved
- Four membership levels: Bronze, Silver, Gold, Platinum.
- Candidate thresholds discussed: $0 / $50 / $150 / $400 of eligible net spend in a rolling 12-month window. These are illustrative only and require simulation against historical orders.
- Candidate point value: 1,000 points = up to $1 coupon. Not cash and not wallet credit.
- Rewards must be based on verified realized gross profit after supplier cost is known; no reward for failed, cancelled, unverified-cost, or non-profitable orders.
- Coupon application must independently enforce order eligibility and post-discount profitability.
- Refund/reversal, duplicate processing, concurrent redemption, and audit-log behavior must be specified and tested.
- Do not use the earlier proposed 3.9% reward cap or tier multipliers as approved policy. Simulate multiple scenarios first.

## Visual prototype
- Mobile-first, Arabic RTL, dark purple premium style with level-specific metallic accents.
- Four local navigation views: home, rewards, tiers, history.
- All figures and coupon examples are fake; no backend is connected.
- Buttons are demo-only and cannot deduct points or issue coupons.

## Detailed design
- See `TECHNICAL-DESIGN-v1.md` for the proposed earning, ledger, coupon, refund, tier, security, and test contracts. It is design-only and does not authorize schema changes.

## Next engineering gates
1. Simulate proposed tier thresholds against actual eligible spend for 12 months and report customer distribution.
2. Model reward liability against realized profit by category and customer, including low-margin and refund cases.
3. Design a unified ledger and coupon lifecycle without touching the legacy manual BARO flow.
4. Implement server-side idempotency, concurrency protection, eligibility, and refund reversals in an isolated test environment.
5. Connect a read-only customer preview first; activate awarding/redemption only after explicit approval and passing tests.
6. Keep existing purchase, wallet, supplier, Free Fire, and PUBG paths unchanged.
