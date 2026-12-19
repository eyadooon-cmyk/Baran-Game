# HomsCard post-dispatch evidence persistence boundary

Status: isolated prototype only; not imported by the live gateway.

## Purpose

Prove the safest first persistence boundary without changing order dispatch:
1. Run the existing dispatch and await its exact result.
2. Only after dispatch resolves, prepare the evidence persistence candidate.
3. Await one insert attempt.
4. If candidate preparation, insert, or best-effort diagnostics fail, return the original dispatch result unchanged.

A dispatch failure propagates normally and no evidence insert is attempted.

## Deliberate limits

- No live gateway or dispatcher imports this helper.
- No Supabase client, credentials, RPC, network request, supplier call, or production database write.
- No schema or migration changes.
- This helper does not decide evidence classification or attempt identity; it accepts only a candidate produced by the separately tested exact-identity pipeline.
- The insert adapter is expected to target the existing append-only evidence table and use its unique key on supplier attempt plus response digest with conflict-safe behavior.
- This is awaited best-effort persistence, not guaranteed durable capture. A database outage can leave evidence absent.
- Added latency equals candidate preparation plus the insert round trip. Production latency has not been measured.

## Tests

The unit tests prove ordering, unchanged dispatch-result identity, swallowed persistence errors, dispatch-error propagation, and the no-candidate path. The existing disposable PostgreSQL idempotency test continues to exercise the insert constraints and replay behavior.
