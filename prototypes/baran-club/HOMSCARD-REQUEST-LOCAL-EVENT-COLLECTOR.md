# HomsCard request-local response event collector

Status: isolated prototype only; not imported by the live gateway or dispatcher.

## Purpose

Close the testable boundary between the existing response-observation seam and the post-dispatch evidence preparation step. A fresh collector instance is created per dispatched order request. It stores eligible response events in request memory so a later orchestrator can pass the correct POST and/or GET response into the exact-attempt evidence pipeline after dispatch has resolved.

## Capture contract

- Accepts only POST `/order.php` and GET `/check.php`; query strings are retained in the event path for traceability while route eligibility is checked against the pathname.
- Preserves event order. A normal order has a POST event; an uncertain result can have POST then GET; a duplicate-order check-only flow can have GET only.
- Requires captured raw response bytes; missing bytes fail closed and are not represented as a valid evidence event.
- Copies response bytes and parsed payload on input and again when returning snapshots.
- Caps one request at eight events.
- Does not retain request bodies, player identifiers, API tokens, HMAC secrets, or other credentials.
- No network, database, logging, or persistence operations.

## Deliberate limits

The isolated `dispatchAndCaptureHomsCardEvidence` orchestrator now composes the observer seam, request-local collector, caller-supplied candidate-input builder, exact-identity evidence pipeline, and injected insert function. It runs candidate preparation and inserts only after dispatch resolves, processes POST/GET events independently, and swallows evidence/diagnostic failures without replacing the dispatch result. The new `buildHomsCardEvidenceCandidateInput` helper reads only `order_fulfillment` for the exact `order_id`, selecting `supplier_id,supplier_order_uuid`; it verifies that the stored supplier UUID equals the UUID for this dispatch. It never uses a latest-attempt fallback and never reads customer, player, delivery, or wallet fields. The resulting input passes into the existing pipeline, which performs the exact `(order_id,supplier_id,supplier_order_uuid)` attempt resolver and fails closed unless exactly one attempt matches. API token/HMAC values are supplied transiently by the caller only for one-way fingerprinting; they are not persisted as plaintext. The collector retains response bytes and transport metadata only; it deliberately does not retain parsed supplier payloads. Nothing is imported by the live gateway.

## Tests

Covers POST-only, POST+GET, duplicate GET-only, per-request isolation, defensive copies, disallowed routes/methods, missing raw bytes, and bounded event count.
