# HomsCard transport response capture — isolated stage

## Purpose

This stage preserves the exact HTTP response body bytes at the HomsCard transport boundary so a later, separately reviewed evidence adapter can fingerprint and classify the original response. It does not create or persist evidence records.

## Capture allowlist

Raw response bytes are included in the internal transport result only when the caller opts in and the request is exactly one of:

- `POST /order.php`
- `GET /check.php` (query parameters are not part of the stored route identity)

All other requests retain the legacy parsed response shape and do not receive a raw-byte field. The gateway enables opt-in capture only from the HomsCard dispatch flow and the authenticated selected-order status-check flow.

## Data handling

- The HTTP response is read once as bytes, then decoded and parsed for the existing business logic.
- The raw `Uint8Array`, response content type, and receipt timestamp remain in the current request's server memory only.
- Raw bytes are not logged, returned in the customer HTTP response, sent to Supabase, written to disk, or passed to a supplier.
- Request headers, API tokens, HMAC secrets, signatures, player IDs, request bodies, and delivery content are not separately captured or logged by this stage.
- No credential fingerprint is computed in this stage.
- No classification, refund decision, wallet action, order settlement, or evidence-table insertion is performed here.

## Explicit non-goals

No database reads or writes are added by the capture helper. No migrations, RPCs, supplier calls, order creation, dispatch retries, fulfillment, pricing, wallet, refund, or customer-facing behavior are changed. The existing JSON payload remains the input to the existing dispatch and status-check logic.

## Review gates before any persistence work

A later stage must separately prove that it can bind an exact order, supplier, and supplier-attempt identity without guessing (including duplicate attempts), redact sensitive provider content, fingerprint the credential without exposing it, and persist only through an explicitly approved server-side path. This PR does not authorize or implement that work.
