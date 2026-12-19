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

This collector does not choose an event, resolve supplier attempt identity, classify a supplier response, create a persistence row, or write evidence. It is not wired to the live gateway. The next isolated step must explicitly assemble the per-request dispatch context and selected response event(s) for the existing candidate pipeline, while preserving the original dispatch result on any evidence failure.

## Tests

Covers POST-only, POST+GET, duplicate GET-only, per-request isolation, defensive copies, disallowed routes/methods, missing raw bytes, and bounded event count.
