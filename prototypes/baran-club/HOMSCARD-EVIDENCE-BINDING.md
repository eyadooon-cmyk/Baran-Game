# HomsCard transport evidence identity binding — isolated contract

## Audit finding

The transport capture added in the preceding stage is not yet correlated to a supplier-attempt identity. The dispatch orchestration consumes the parsed JSON payload and returns its normal business result; the captured raw response is not yet passed to the evidence adapter. The authenticated status-check route also currently consumes the parsed payload for its existing workflow.

The selected-order create RPC returns an attempt identity for a newly created attempt, but its duplicate response shape does not always include `attempt_id`. Therefore the duplicate response cannot be safely bound using the create response alone.

## Contract in this stage

`bindHomsCardTransportEvidence` is a pure, fail-closed in-memory contract. It requires all four exact UUID identities:

- BARAN order ID
- HomsCard supplier ID
- supplier attempt ID
- HomsCard supplier order UUID

It also requires the exact captured response bytes, HTTP status, and response timestamp, and allows only `POST /order.php` or `GET /check.php`. Query parameters are excluded from route identity.

If any identity is missing or invalid, especially `supplierAttemptId`, the result is `ok: false` with a bounded reason. The helper does not query the database, infer an attempt, select the latest attempt, or repair missing identifiers.

## Duplicate attempts

A duplicate create response without `attempt_id` is deliberately unbindable in this stage. A future integration may use a separately reviewed exact read-only relationship lookup, but only if it proves the same order, supplier, and supplier UUID and returns exactly one attempt. Zero or multiple matches must remain unbound. No lookup is implemented here.

## Explicit non-goals

This helper is not wired into the live dispatch or selected-check routes. It performs no database access or writes, no supplier/network calls, no evidence classification, no credential fingerprinting, no persistence mapping, no settlement, no wallet/refund action, and no customer response changes. No migrations or production deployment are included.

This stage defines and tests the identity contract only; future wiring and any persistence require separate review and explicit approval.
