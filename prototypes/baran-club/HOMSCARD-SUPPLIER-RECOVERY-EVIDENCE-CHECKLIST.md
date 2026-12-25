# BARAN CLUB — supplier recovery evidence acceptance checklist

**Status:** design-only. This checklist does not authorize supplier API calls, supplier account changes, production schema changes, or any BARAN wallet/order/points behavior.

## Purpose

BARAN must not treat a customer refund as proof that the supplier returned BARAN's cost. Supplier recovery can reduce the cost side of realized profit only when the supplier provides independently verifiable, order-attributable credit evidence.

## Verified public HomsCard documentation (reviewed 2026-12-24)

The public reseller API documents profile/balance, products, order submission, and order-status lookup. It documents automatic return of the supplier amount for failed/cancelled orders, but the documented response does not expose a credit-note ID or a separate order-linked supplier-credit event. The profile endpoint exposes only an aggregate account balance. The public contract reviewed here does not document a dedicated credit-note, refund-ledger, or supplier-recovery endpoint.

HomsCard's public refund policy says:
- a successfully delivered digital product cannot be cancelled or refunded;
- refund eligibility is described for supplier execution failure, technical delivery failure, or cancellation before execution;
- an eligible refund is returned to the HomsCard account wallet, not the original payment method, and is usually credited automatically when the order is cancelled.

These statements describe HomsCard's public customer policy and documented reseller API behavior. They do **not** prove that BARAN has access to a transaction-level wallet ledger, a credit-note record, or an order-attributed supplier-recovery event. An aggregate balance change remains insufficient evidence.

Sources reviewed:
- API contract: https://homscard.com/api-docs.php
- Public refund policy: https://homscard.com/pages/refund.php

## Minimum provider evidence contract

A supplier integration is acceptable only if it can provide all of the following for each credit or cost adjustment:

1. Stable supplier account/reseller identity.
2. Stable original supplier order UUID/reference, matching the persisted BARAN fulfillment record.
3. Unique provider-side credit-note, refund, cancellation-credit, or adjustment transaction ID.
4. Explicit relationship between the credit and original supplier order (not merely a timestamp or amount coincidence).
5. Final terminal state, distinguishing pending, rejected, reversed, and settled/posted.
6. Exact credited amount and currency, including sign semantics.
7. Effective/posted timestamp and provider event timestamp.
8. Evidence provenance: authenticated API response, signed webhook, downloadable provider statement, or provider-issued credit note with verifiable reference.
9. Replay-safe event identity and a documented way to retrieve/reconcile an event after timeout.
10. Partial-credit support and cumulative allocation rules, including protection against credits exceeding the attributable original cost unless an explicit provider correction is documented.

## Explicitly insufficient evidence

Do not count any of these as supplier recovery:
- customer BARAN wallet refund or the supplier event named `refund` in BARAN's internal event log;
- HomsCard `/profile.php` aggregate balance alone;
- a changed aggregate balance without order-level reference;
- supplier order status alone;
- support chat, verbal promise, screenshot without a verifiable reference, or unconfirmed credit note;
- matching amounts/timestamps without an explicit order allocation;
- a BARAN-internal admin-entered amount or boolean.

## HomsCard discovery status

The currently reviewed documented HomsCard routes are order submission (`/reseller/order.php`), order status lookup (`/check.php`), and aggregate profile/balance (`/profile.php`). The public contract also documents automatic balance return for failed/cancelled orders. No documented order-linked credit-note or supplier-recovery route was found in the reviewed API contract.

Until HomsCard supplies a verifiable source meeting this checklist, supplier recovery for completed-order corrections remains **unknown and quarantined**. Do not silently substitute zero, infer credit from a balance delta, or assume the supplier refunded cost because BARAN refunded a customer.

## Provider questions to resolve before implementation

- Is there an API route or statement export for supplier-side refunds, credit notes, cancellations, and cost adjustments?
- For automatically returned failed/cancelled orders, can HomsCard provide a transaction-level wallet-credit record with the original supplier order UUID?
- Does each event include the original supplier order UUID?
- Is there a unique immutable credit transaction/reference ID?
- Which states mean the credit is final and posted to the reseller account?
- Are amounts gross/net, and what are the exact currency and sign conventions?
- Can credits be partial or split across events?
- How are duplicate events and reversals represented?
- Can an event be queried by its ID after a webhook or API timeout?
- Is there a signed webhook or authenticated statement proving event origin?
- Can support issue a provider document with the same stable transaction ID if no API exists?

## Release gate

No completed-order profit correction, points reversal, or points recovery-due event may rely on supplier recovery until the evidence source is documented, independently reconciled against sample supplier orders, and covered by duplicate, partial-credit, reversal, mismatch, and concurrency tests in disposable PostgreSQL.

Supplier recovery evidence remains separate from customer refund settlement evidence. Both must pass independently.
