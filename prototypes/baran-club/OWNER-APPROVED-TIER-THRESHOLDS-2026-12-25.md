# BARAN CLUB — owner-approved tier thresholds

**Decision date:** 2026-12-25  
**Status:** Approved internal membership policy; non-production until separately released.

## Five membership levels

| Tier | Internal qualifying threshold |
|---|---:|
| Bronze | Starting tier (0+) |
| Silver | 10,000 new SYP |
| Gold | 25,000 new SYP |
| Platinum | 50,000 new SYP |
| Diamond VIP | 100,000 new SYP |

## Qualification rules

- Thresholds are based on signed, verified net realized profit in new SYP over a rolling 365-day window.
- The window begins no earlier than the club's immutable activation timestamp.
- Verified gains increase the total; verified losses reduce it.
- Customer spending, deposits, order count, points balance, and supplier identity do not determine the tier.
- Only completed and successfully fulfilled orders with fully verified financial evidence qualify. Refunded, incomplete, unverified, or evidence-incomplete orders are excluded.
- Verified direct costs linked to an order reduce its qualifying profit. General overhead is not allocated to orders.
- Supplier-cost FX uses the immutable order-time snapshot already recorded on the order; never use today's FX rate to revalue old orders.
- The five thresholds are one internal policy source. Do not duplicate numeric thresholds in customer-facing code.

## Customer privacy and benefits

- **Never show the threshold amounts, BARAN profit, supplier cost, direct costs, or margin to customers.**
- Customer-facing language may explain that membership levels are based on verified qualifying activity over the last 365 days, without disclosing the internal financial formula or amounts.
- Do not display a financial amount or a monetary progress bar. Use level names and non-financial membership messaging only.
- Phase one is membership status and recognition only: no points awards, points conversion, coupons, discounts, reward rates, redemption, or monetary promises.
- Internal threshold values may appear only in authorized administrative policy views and test fixtures.

## Release boundary

This approval sets the five internal tier thresholds. It does **not** activate BARAN CLUB, write production controls, deploy a production migration/function, change orders/pricing/wallet/supplier behavior, or authorize points or rewards. The current implementation is isolated prototype/test code until a separate launch decision.
