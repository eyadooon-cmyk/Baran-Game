# BARAN CLUB owner evidence gateway — threat model and response projection

**Status:** design-only review artifact. No deployed Edge Function, database object, RPC, grant, evidence store, rate limiter, or monitoring change is implemented by this document.

**Branch scope:** isolated BARAN CLUB engineering only. This document does not authorize production work.

## 1. Security objective

Permit the verified BARAN owner to investigate a narrowly scoped failed-supplier evidence case without exposing raw supplier responses, credentials, player/delivery data, customer records, or any ability to alter financial state.

The gateway is a read-only investigation boundary. It must never confirm supplier recovery, refund a customer, alter an order, post profit corrections, award/reverse points, or change wallet/balance data.

## 2. Assets and trust boundaries

### Protected assets

- Supplier evidence envelope and its immutable hash/fingerprint.
- BARAN order and supplier-attempt linkage.
- Owner identity and access-audit history.
- Supplier credentials, request signatures, and operational secrets.
- Customer/player identifiers and delivery values.
- Wallet, order, supplier settlement, realized-profit, and CLUB point ledgers.

### Trust boundaries

1. **Browser → Edge Function:** all request fields, headers other than the bearer token, and client-supplied identity/role claims are untrusted.
2. **Edge Function → Supabase Auth:** only the Auth-verified user returned by `auth.getUser(token)` is an identity source.
3. **Edge Function → private read RPC:** service-role credentials remain server-only; the actor ID is derived from the verified Auth user after exact owner-ID comparison.
4. **Private evidence store → response:** database rows are untrusted for presentation until validated and projected through an explicit allowlist.
5. **Read transaction → access audit:** one trusted database transaction must atomically check the durable per-owner rate limit, read the bounded evidence projection, and append the access audit. The transaction must return no evidence unless the audit append commits. Failure outcomes, zero-row reads, and rate-limited attempts must also be audited.

## 3. Threat model

| Threat | Required control | Verification before production |
|---|---|---|
| Customer or admin impersonates owner | Verify bearer token with Supabase Auth; compare immutable user ID to the fixed owner ID; reject everyone else | Runtime tests using real Supabase Auth sessions for owner, admin, customer, expired, and invalid tokens |
| Caller injects actor ID, role, `sub`, or `app_role` | Strict request schema; actor comes only from Auth result; RPC inaccessible to browser roles | Negative request tests plus production ACL/RLS review |
| Privileged RPC exposed to browser | No anon/authenticated EXECUTE; private schema; no direct evidence-table privileges; service-role only | Inspect deployed grants, schema exposure, RLS and function ownership |
| Evidence leaked through broad query or serialization | Explicit response projection; never serialize raw database rows or provider payloads | Unit tests asserting exact response keys and absence of forbidden fields |
| SQL or application error leaks internals | Generic client errors; detailed diagnostics only in restricted server logs with secrets redacted | Fault-injection tests and log review |
| Replayed or altered request | Read-only operation, bounded scope, rate limit, request correlation ID; audit each request | Replay, concurrency, and rate-limit tests |
| Oversized or pathological input exhausts resources | Enforce request byte limit before JSON parsing; strict field count, string lengths, UUID format, and query result limit | Boundary tests at limit, over limit, malformed JSON, and large result sets |
| Cross-origin misuse | Exact production origin allowlist; validate preflight headers; no wildcard origin with credentials | Browser preflight tests for allowed and disallowed origins |
| Evidence read occurs without audit | Audit append must be in the same trusted server transaction or otherwise guarantee no response before durable audit confirmation | Failure-injection test for audit write failure and zero-row read |
| Evidence is altered after ingestion | Append-only table/function contract; no update/delete paths; immutable payload fingerprint | Database role tests and migration review |
| Financial action smuggled into read gateway | RPC contract permits SELECT-only projection; no financial ledger writes or supplier calls | Static source scan, RPC grant review, and negative integration tests |
| Sensitive data retained or displayed unnecessarily | Data minimization, masked references, approved retention schedule and legal-hold process | Privacy/accounting approval before storage or UI rollout |

## 4. Response projection — proposed allowlist

The future Edge Function must construct a new response object from validated fields. It must not return raw RPC rows, raw HomsCard JSON, request/response headers, or arbitrary JSON objects.

Proposed top-level shape:

```json
{
  "data": {
    "case_reference": "CASE-123",
    "events": [
      {
        "event_reference": "masked-internal-reference",
        "order_reference": "masked-order-reference",
        "supplier": "homscard",
        "attempt_reference": "masked-attempt-reference",
        "provider_order_reference": "masked-provider-reference",
        "provider_status": "cancelled",
        "provider_amount": "19.04803220",
        "provider_currency": "USD",
        "evidence_fingerprint": "sha256:…",
        "received_at": "ISO-8601 timestamp",
        "recorded_at": "ISO-8601 timestamp",
        "evidence_classification": "provider_cancelled_order_return_signal",
        "assurance_note": "Authenticated HTTPS API response; provider response signature not documented"
      }
    ]
  }
}
```

This is an illustrative schema, not a claim that these fields currently exist in a production evidence table. Exact field availability and masking policy must be approved before implementation.

### Allowed only when present and validated

- Case reference supplied by the owner and matched by the server.
- Masked internal event, order, supplier-attempt, and provider-order references.
- Fixed supplier identifier from the server-side record.
- Final provider status from the allowlisted enum; unknown values must be rejected or mapped to a generic `unclassified` value.
- Provider amount as a decimal string and currency only when both were present in the authenticated, validated provider evidence.
- Evidence fingerprint/digest, not the raw response.
- Server received/recorded timestamps.
- Evidence classification and a truthful assurance note.

### Never return

- HomsCard API token, HMAC secret, authorization header, bearer token, service-role key, or any credential fingerprint that could be used as a secret.
- Raw request or response body, raw response headers, cookies, signatures, or arbitrary provider metadata.
- Player IDs, game IDs supplied by a customer, delivery codes, PINs, account credentials, or delivery result payloads.
- Customer name, email, phone, wallet balance, wallet transaction history, or unrelated order details.
- Full unmasked UUIDs unless a separately approved operational need requires them; default to masked references.
- Internal SQL, stack traces, RPC errors, table names, policy details, or environment configuration.
- Profit, recovered balance, points, tier, refund eligibility, or any inferred financial conclusion.
- Any client-supplied actor identity, role, supplier amount, evidence status, or confirmation flag.

## 5. Request and resource limits

The current dependency-injected prototype (test-only; not deployed) enforces a 4,096-byte request-body ceiling while streaming the body, matches the JSON media type exactly, accepts only POST/OPTIONS, rejects any supplied Origin except the exact production storefront origin, validates preflight method and requested headers, checks the exact owner identity before parsing the request, allows only the case reference and a required canonical order UUID, and rejects unknown request keys. Its response projection accepts at most 100 events, constructs new event objects from an explicit field allowlist, validates provider status/decimal amount/currency/timestamps, and strips unknown or sensitive fields. It also sets `Cache-Control: no-store`.

These are prototype-level controls only. They do not prove a deployed Edge Function, durable audit, database ACL, or production Supabase Auth integration. The prototype now requires one injected atomic transaction adapter rather than separate read, rate-limit, and audit calls. Its test seam verifies that evidence is never returned unless the adapter reports a committed audit, and that rate-limited/failed outcomes return no evidence. This does not implement the database transaction, durable limiter, or audit store. The prototype generates a fresh server-side UUID correlation ID after successful owner authentication and passes it to the atomic transaction adapter; it never accepts a caller-supplied request ID. The prototype still has no pagination/cursor contract or operational monitoring. The 100-event ceiling is a fail-closed response bound, not pagination; a result set above it is rejected rather than truncated.

A production design must independently review and set explicit, tested limits before implementation:

- Maximum request body bytes, enforced before JSON parsing.
- Only `POST` and `OPTIONS`; no GET query-string scope.
- Exact allowlisted JSON keys; reject unknown keys.
- Bounded case-reference length and strict format once the case-reference format is finalized.
- A required order UUID must be a canonical UUID; broad case-only reads are not supported.
- Bounded page size and maximum total rows; no unbounded evidence scan.
- Per-owner rate limit and abuse alert threshold, with no reliance on client IP as identity. Enforce this in a trusted, concurrency-safe server/database boundary, not in process memory or a client-supplied key. The current injected check is only a seam, not enforcement. Do not choose a numeric threshold until expected owner usage and operational telemetry are reviewed.
- Short response cache lifetime or `Cache-Control: no-store`; evidence responses must not be stored in shared caches.
- Request correlation ID generated server-side with Web Crypto after owner authentication; never trust a caller-provided ID as the audit identity.

The numeric limits must be chosen from expected operational use and tested; do not silently invent them in a production implementation.

## 6. Audit contract

Every attempted evidence read after successful owner authentication must be auditable, including a query that returns zero events.

Minimum audit fields:

- Immutable audit event ID.
- Auth-verified owner user ID.
- Server timestamp.
- Case reference and required order scope.
- Request correlation ID.
- Outcome category (success, zero rows, denied by scope, or failed).
- Number of rows returned.
- Projection/schema version.
- Purpose or case note only if an approved, bounded field is defined.

Do not store bearer tokens, raw request bodies, raw evidence, player identifiers, or secrets in the access audit.

If durable audit append fails, return a generic failure and do not return evidence. The audit record is append-only and cannot be edited or deleted by the normal owner read path.

## 7. Required test plan

### Identity and authorization
- Missing, malformed, expired, revoked, and invalid bearer token.
- Valid owner session succeeds.
- Valid admin and customer sessions are rejected before the evidence RPC.
- Auth service exception fails closed.
- Request-supplied actor ID, owner ID, role, `sub`, `app_role`, and metadata are rejected.
- Owner ID comparison is exact and case-sensitive.

### Input and resource handling
- Invalid JSON, null, array, primitive, unknown keys, empty case reference, excessive length.
- Invalid UUID and valid UUID.
- Request body at byte limit and one byte over.
- Oversized nested JSON and repeated keys.
- Result set at maximum and one over; stable pagination and no duplicate/omitted events.
- Rate-limit threshold, reset behavior, concurrent requests, and store outage; verify that no request bypasses a durable per-owner counter.

### Projection and privacy
- Exact response key set.
- Forbidden secret, raw payload, player/delivery, customer, wallet, and financial fields never appear.
- Unknown provider status cannot be presented as confirmed.
- Missing amount or currency is represented as unavailable, never fabricated.
- Decimal values preserve exact precision; no floating-point conversion.
- Response headers include no-store and exact CORS policy.

### Audit and failure behavior
- Successful read creates one durable audit event in the same transaction.
- Zero-row read creates one durable audit event in the same transaction.
- Rate-limit denial increments the durable per-owner counter and appends an audit event atomically.
- Read/projection failure is caught within the database transaction, audited, and returned as a generic failed outcome.
- Transaction rollback or audit failure returns no evidence.
- Concurrent reads each create distinct audit events.
- Repeated requests do not mutate evidence or financial ledgers.

### Database and deployment
- Only service_role can execute the narrow RPC.
- anon/authenticated cannot execute RPC or access evidence tables.
- service_role has no direct table SELECT/INSERT/UPDATE/DELETE unless separately justified and reviewed; prefer function-only access.
- Function owner, fixed search_path, schema qualification, RLS/force-RLS and grants reviewed against deployed Supabase state.
- Real Edge Function tests use Supabase Auth and deployed-equivalent JWT verification; dependency-injected unit tests alone are insufficient.

## 8. Explicit non-goals and release gates

This gateway is not a financial approval screen and must not offer buttons or actions to:
- confirm supplier recovery;
- refund or credit a customer;
- modify order/fulfillment state;
- adjust wallet, supplier balance, profit, points, tier, or coupons;
- edit/delete evidence or audit history;
- trigger a supplier API call.

Before any production implementation, require all of the following:

1. A separate reviewed Edge Function implementation with real Supabase Auth verification.
2. One private database transaction that atomically performs per-owner rate limiting, bounded evidence read, and append-only audit.
3. Verified private RPC grants and deployed ACL/RLS review.
4. Final response projection, masking rules, and bounded request/result limits.
5. Runtime, abuse, privacy, failure-injection, and concurrency tests listed above.
6. Approved retention, legal-hold, and disposal policy.
7. Explicit production authorization from the owner.

Until those gates are met, the current handler remains a test-only prototype and all production evidence storage/read functionality remains unimplemented.
