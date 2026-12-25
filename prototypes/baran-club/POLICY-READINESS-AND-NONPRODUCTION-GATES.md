# BARAN CLUB policy readiness — explicit non-production gates

Status: isolated prototype and review note only. No production loyalty, points, coupons, wallet, checkout, supplier, or database behavior is activated by this work.

## Confirmed policy boundaries

- Qualification is based on verified net realized profit within a rolling 365-day window.
- The only approved customer-facing tier threshold is Silver at 10,000 new SYP.
- Gold, Platinum, and Diamond thresholds are not approved.
- Tier qualification and point earning are separate calculations.
- Supplier settlement is a separate financial process; it must not delay an otherwise verified completed-order loyalty calculation.
- BARO manual points remain retired.
- No point-to-coupon redemption, production coupon issuance, or production points activation is approved.
- Never display internal profit, supplier cost, USD amounts, FX conversion, or provisional reward percentages to customers.

## Emergency pause controls — prototype only

The Club preview includes two independent controls: pause the entire Club, or pause points while leaving tier progress available. Pausing the entire Club always disables points as well. The preview stores these switches locally in the same browser only so reviewers can test the customer-facing states.

These browser controls are not an administrative security boundary, do not persist across devices, and do not control production. Before any production launch, implement server-enforced feature flags with authorized admin roles, an immutable audit trail, immediate propagation to earning and redemption paths, and explicit behavior for already-earned points and in-flight operations. A client-side toggle or local storage must never be treated as production enforcement.

## Reward policy gate

The isolated reward calculator has no default reward rate. It fails closed unless a trusted caller supplies an explicit, versioned policy. Any rates used in tests or economics simulations are simulation-only fixtures; they are not approved customer policy and must not be copied into production configuration, customer UI, admin controls, or a live award operation.

Before production release, the business must explicitly approve whether rewards are granted, their calculation basis, the exact rates or alternative rule, policy versioning, and effective-date behavior. No implicit default rate is acceptable.

## Tier and FX provenance gate

The isolated tier calculator expresses Silver directly as 10,000 new SYP; it does not retain the old 6,260 USD-cent threshold. It consumes a verified integer `qualificationProfitSyp` for each event. USD-source events require immutable FX provenance containing a snapshot ID, source, rate, capture timestamp, and policy version. The calculator does not fetch a live rate or rewrite historical snapshots during rolling recalculation.

**Still undecided:** the trusted FX source, when the snapshot is captured, whether the rate is fixed per order or per realized-profit event, the rounding rule for fractional SYP, and who is authorized to attest the snapshot. Test fixtures are not an approved FX source or policy. Production remains blocked until these choices are explicitly approved and independently tested.

## Completed-order refund and supplier-credit evidence gate

The SQL under `tests/baran-club/sql/` is a disposable contract model, not a production ledger or RPC. There is no authoritative production evidence-ingestion path for completed-order partial refunds or order-linked supplier credits.

The existing failed-supplier refund path is limited to a full BARAN wallet refund for failed fulfillment; it is not a general completed-order refund settlement. Preserve the existing one-refund-per-order wallet index. Do not overload the current supplier `refund` event: it records a BARAN customer-wallet refund, not a HomsCard supplier credit.

A future correction requires immutable, terminal, order-linked customer refund evidence tied to the original payment and currency. Supplier recovery must be evidenced independently by a provider-side credit/refund reference mapped to the original supplier order and BARAN order. Aggregate supplier balances, support messages, customer refund amounts, and supplier status checks are not proof of supplier cost recovery.

Until those sources exist and are independently reviewed:
- do not implement a completed-order correction RPC;
- do not accept admin-entered amounts as evidence;
- do not infer supplier recovery from a customer refund;
- do not create point reversals or recovery-due entries from unverified events;
- do not modify the existing failed-supplier refund routine or its unique index.

## Validation status and scope

PR #866 is the isolated BARAN CLUB draft. Its current head has passed the isolated unit tests, PostgreSQL correction/concurrency contract, CodeQL, and the configured public mobile/browser and regression checks. The authenticated protected-admin inspection was skipped because no protected session was configured. These results validate the isolated prototype and disposable fixtures only; they do not prove production integration or customer refund evidence availability.

The PR is limited to Club prototype assets, Club tests, and its dedicated workflow. It contains no production storefront/admin/edge-function/checkout/wallet/loyalty changes, no production Supabase migrations, and no HomsCard integration or supplier/catalogue controls.

## Release decision

Keep PR #866 as Draft and unmerged. Do not deploy or activate points, coupons, redemption, or reward rates until the reward policy, FX provenance policy, completed-order refund evidence, supplier-credit evidence, legacy-loyalty cutover, and independent production migration review are closed. Existing production loyalty, checkout, wallet, and HomsCard paths remain unchanged.


## Owner-approved five-tier thresholds — 2026-12-25 (supersedes prior upper-tier statements)

The owner approved the complete internal tier ladder: Bronze is the starting tier; Silver 10,000; Gold 25,000; Platinum 50,000; Diamond VIP 100,000 new SYP. These are internal qualification thresholds based on signed, verified net realized profit over a rolling 365-day window beginning no earlier than activation. Verified losses reduce the total. This decision supersedes earlier statements in this document that upper-tier thresholds were unset or unapproved.

**Customer privacy:** Never expose any threshold amount, BARAN profit, supplier cost, direct cost, or margin in customer-facing UI or copy. Customer messaging may refer only to qualifying activity and membership levels; do not show financial amounts or financial progress bars. Thresholds belong in the internal policy engine and authorized admin views only.

This policy approval does not activate the club or authorize points, coupons, discounts, reward rates, production writes, migrations, function deployments, or changes to checkout, wallet, orders, pricing, or suppliers. Canonical decision file: prototypes/baran-club/OWNER-APPROVED-TIER-THRESHOLDS-2026-12-25.md.
