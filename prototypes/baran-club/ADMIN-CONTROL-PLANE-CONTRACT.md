# BARAN CLUB Admin Control-Plane Contract (Prototype Only)

**Status:** design contract; not production authorization  
**Scope:** isolated BARAN CLUB administration experience inside the existing Draft PR #775  
**Data mode:** synthetic fixtures only  
**Runtime mode:** read-only; no production RPCs, no Supabase writes, no supplier calls

## 1. Non-negotiable boundary

This prototype is a review surface, not an operational admin panel. It must not read or change live customer records, balances, wallet transactions, orders, supplier costs, supplier balances, coupons, points, or tier assignments.

The prototype must not:
- approve deposits, payments, refunds, manual adjustments, or staff actions;
- issue, redeem, cancel, or restore points or coupons;
- change tier thresholds, reward rates, customer balances, or account state;
- call supplier APIs, checkout RPCs, Edge Functions, or production database functions;
- expose customer PII, internal supplier data, fraud signals, or staff-only notes.

No button may imply that a real action has occurred. Controls that represent future actions must be visibly disabled or explicitly labelled as local-only demonstrations.

## 2. Admin information architecture

Keep BARAN CLUB administration isolated from existing financial, wallet, order, supplier, and staff-management controls. The prototype contains these sections:

1. **Overview** — fixture-only counts and health indicators; show data timestamp and a permanent "بيانات تجريبية" marker.
2. **Members** — search only synthetic member IDs; show tier, 365-day qualifying realized profit, points available, and recovery due as separate values. No real names, phone numbers, emails, wallet balances, or order identifiers.
3. **Tier policy** — display Bronze and the confirmed Silver threshold of 10,000 new SYP. Gold, Platinum, and Diamond VIP remain visible by name only with "قيد التحديد"; never display candidate numeric thresholds as approved. Simulation reward rates must be labelled as assumptions, not customer entitlements.
4. **Points ledger** — append-only example events with event type, policy version, before/after points, and fixture reference. Never present editable ledger rows.
5. **Recovery due** — explain the separate recovery-due model and show synthetic examples; no settlement or waiver controls.
6. **Refund impact preview** — calculator-style explanation using synthetic values only. Clearly separate customer refund amount from supplier recovery evidence; never submit or post a refund.
7. **Audit & release gates** — show unresolved policy gates and test evidence. No "approve", "publish", or "enable" action.

## 3. Read-model contract

All prototype screens consume a single local fixture bundle. No fetch/XHR, Supabase client, service-role key, authentication session, network endpoint, or browser storage is required.

Minimum fixture fields:
- fixture_id, generated_at, policy_version, window_days;
- member: synthetic member_ref, tier_code, qualifying_realized_profit_usd, points_available, points_recovery_due;
- ledger event: event_ref, event_type, delta_points, policy_version, source_ref, occurred_at;
- refund preview: original_realized_profit_usd, customer_refund_confirmed_usd, supplier_recovery_confirmed_usd, corrected_realized_profit_usd.

Do not add real customer attributes. Missing or unverified fields must display "غير متاح" rather than be inferred.

## 4. Policy display rules

- Tier qualification uses verified net realized profit over a rolling 365-day window, not spend or points.
- - Silver qualification threshold: 10,000 new SYP (confirmed for customer display; internal profit accounting remains USD using the fixed display reference where needed).
- Gold, Platinum, and Diamond VIP qualification thresholds: undecided; display "قيد التحديد" and do not infer numeric values.
- 2.0%–2.4% reward rates may appear only as clearly labelled simulation assumptions until the final policy is confirmed.
- No value in this prototype is a live configuration.
- Only positive realized profit earns points; losses affect qualifying net profit but do not earn points.
- The rate used for an order is the member's tier rate immediately before that order.
- If reversal points exceed the available points, the remainder is represented separately as recovery due; do not make points available negative. Future earned points settle recovery due before increasing spendable points.
- Coupon conversion, redemption limits, expiry, tier grace periods, and downgrade timing remain unresolved. Do not invent values or enable coupon controls.

## 5. Refund and correction display

Use the approved design equation:

corrected_realized_profit = original_realized_profit - customer_refund_confirmed + supplier_recovery_confirmed

Customer refund and supplier recovery are independent evidence events. Supplier recovery is included only when confirmed. Partial refunds are incremental events and require unique idempotency keys in any future production implementation.

The prototype may calculate and display a preview from fixtures but must never persist the result or alter historical events.

## 6. Security and permissions model for any future implementation

This prototype has no authenticated admin role. Do not simulate a successful login or claim that a real owner/admin session was verified.

Before production implementation, require:
- server-side authorization on every read and action;
- least-privilege roles separated for policy viewing, policy editing, customer support, finance, and owner-only actions;
- explicit dual-control approval for financial or irreversible actions;
- append-only audit events with actor, reason, policy version, before/after values, correlation ID, and idempotency key;
- server-authoritative calculations; clients never calculate or submit authoritative tier/points/profit values;
- redaction of supplier internals and customer-sensitive data from customer-facing surfaces;
- no client-side service-role credentials.

No role or permission is granted by this document.

## 7. UI contract

- Arabic-first RTL, mobile-first, matching BARAN's premium purple/black visual language.
- Clear separation between overview, member detail, policy, ledger, recovery, refund preview, and release gates.
- Every page shows a persistent prototype/data-fixture warning.
- Tables must wrap safely on narrow screens; avoid clipped columns and overlapping text.
- Disabled future-action controls must explain why they are unavailable.
- Empty, loading, missing-data, and error states must be designed even though fixtures are local.
- No supplier name, supplier cost, or internal margin appears in a member-facing view.

## 8. Required test gates

- Assert that the admin prototype makes zero network requests.
- Assert that no production Supabase URL/key or production RPC name is referenced by the prototype bundle.
- Assert that all fixture records are synthetic and contain no contact or account identifiers.
- Assert that no enabled control performs a mutation or navigation to an operational financial workflow.
- Mobile viewport audit: no horizontal overflow, clipped content, overlapping text, broken images, or tap targets below 24px.
- Accessibility audit: keyboard navigation, visible focus, labels, contrast, and no critical/serious violations.
- Verify all seven sections and all disabled-action explanations.
- Keep the existing BARAN purchase, wallet, shipping, supplier, and notification paths unchanged.

## 9. Release gates

This prototype remains within PR #775 as Draft. Production integration requires a separate explicit owner decision after all policy gaps are resolved, the read-model/auth design is reviewed, refund evidence and coupon lifecycle are approved, atomic checkout behavior is proven, and full regression plus real authenticated mobile-admin acceptance pass.

Passing prototype checks does not authorize merge, production deployment, database migration, or activation of loyalty rewards.
