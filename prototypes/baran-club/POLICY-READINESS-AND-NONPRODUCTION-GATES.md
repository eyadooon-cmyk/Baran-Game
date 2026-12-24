# BARAN CLUB policy readiness — explicit non-production gates

Status: review note only. This file does not activate loyalty, award points, create coupons, or change production data.

## Confirmed policy boundaries

- Qualification is based on verified net realized profit within a rolling 365-day window.
- Customer-facing Silver threshold is 10,000 new SYP.
- Gold, Platinum, and Diamond thresholds are not approved.
- Tier qualification and point earning are separate calculations.
- Supplier settlement is a separate financial process; it must not delay an otherwise verified completed-order loyalty calculation.
- BARO manual points/orders remain retired.
- No point-to-coupon redemption or production coupon issuance is approved.
- No customer-facing display of internal profit, supplier cost, USD amounts, FX conversion, or provisional reward percentages.

## Newly identified implementation gates

### 1. Provisional reward rates must remain simulation-only

The isolated prototype module `prototypes/baran-club/reward-calculation.js` still defines a default 2% reward rate and tier-specific rates from 2.0% to 2.4%. Its unit tests assert those values as the provisional simulation baseline.

These rates have not been approved as customer policy. They must not be copied into a production policy, customer UI, admin controls, or a live award RPC. Before any release, either remove the rate-based award path or require an explicitly approved, versioned policy supplied by a trusted server-side configuration. No implicit default rate is acceptable.

### 2. Silver threshold conversion needs an auditable policy snapshot

The isolated tier calculator currently encodes Silver as 6,260 USD cents, corresponding to a prior illustrative conversion of 10,000 new SYP at 159.75 SYP/USD. The approved customer threshold is denominated in SYP; the implementation must not silently treat this historical conversion as a permanent USD threshold.

A production design must define which trusted FX snapshot applies to each realized-profit event (or another explicitly approved conversion rule), preserve the source amount/currency/rate/timestamp, and calculate the rolling 365-day qualification reproducibly. Do not fetch a live rate during a recalculation or silently overwrite historical snapshots.

### 3. Completed-order correction is not production-ready

The correction SQL under `tests/baran-club/sql/` is a disposable contract model only. There is still no authoritative production evidence-ingestion path for completed-order partial refunds or supplier credits. A customer wallet refund is not evidence that a supplier returned cost. A generic supplier balance change is not attributable to a particular order.

Do not deploy a correction RPC or accept admin-entered amounts without immutable, terminal, order-linked evidence, currency matching, idempotency, replay protection, and authorization checks.

### 4. Current CI is broader than the Club

The PostgreSQL workflow includes disposable HomsCard checkout/lock-order and catalogue rehearsals in addition to Club tests. Its successful result validates those isolated rehearsals as well; it does not mean they are part of the Club release scope or that any HomsCard production change is approved.

A future cleanup should split the Club-only disposable PostgreSQL tests from supplier/catalogue rehearsals. Do not modify the live HomsCard integration as part of this cleanup.

## Release decision

BARAN CLUB remains a prototype. Keep PR #775 as Draft and do not merge or deploy until the scope is isolated, policy defaults are corrected, FX provenance is specified, and the missing completed-refund evidence source is implemented and independently reviewed. Existing production loyalty and checkout paths remain unchanged.


## 5. Isolated SYP qualification contract (prototype only)

The tier calculator now expresses the approved Silver threshold directly as **10,000 new SYP**, not as a permanent USD-cent conversion. It consumes a verified, integer `qualificationProfitSyp` per event. For USD-source events it requires an immutable FX provenance record containing a snapshot ID, source, rate, capture timestamp, and policy version. It rejects missing provenance and does not fetch or substitute a current rate during rolling recalculation.

**Important unresolved policy decision:** this contract deliberately does not choose how the source FX rate is selected, when it is captured, or how fractional SYP conversion is rounded. The supplied normalized SYP amount must be produced and verified by a future trusted server-side policy. A demo FX snapshot in tests is only a fixture, not an approved rate or policy. Production remains blocked until that conversion rule is explicitly approved and independently tested.
