# Isolated HomsCard Evidence Adapter

**Status:** prototype only; not connected to production.

## Why this exists

The current HomsCard transport in `supabase/functions/baran-order-gateway/index.ts` reads `response.text()`, parses JSON, and returns only `http_status` plus `payload`. The current parser in `supabase/functions/_shared/homscard-validation.mjs` deliberately returns a narrow settlement result. The existing BARAN CLUB owner-evidence gateway is read-only and has no HomsCard ingestion path.

Existing work is intentionally reused:
- PR #779: owner-only read gateway.
- PR #777: completed/partial refund evidence contract.
- PR #778: evidence gateway and parser-boundary tests.
- PR #748: production dispatch orchestration fault-injection tests.
- PR #747: separate draft dispatch fault-injection test; not an ingestion adapter.

## Prototype boundary

`buildHomsCardEvidenceEnvelope()` is a pure transformation:
- accepts exact response bytes, bounded request metadata, validated order/supplier/attempt identifiers, and a one-way credential fingerprint (never the credential);
- computes SHA-256 over the exact supplied response bytes and optional request-body bytes; the future persistence boundary must explicitly decode the hex digests into PostgreSQL `bytea`;
- extracts only allow-listed provider metadata;
- maps provider states to the existing test-only evidence enum: `cancelled`, `rejected`, `pending`, or `unclassified`;
- conforms to the isolated table's required credential fingerprint and request-auth enum constraints, but returns a record-shaped object only and performs no insert or RPC.

It does not:
- call HomsCard or Supabase;
- alter `baran-order-gateway`, `homscardRequest`, `homscardSettleOrder`, or reconciliation;
- store delivery payloads, player IDs, credentials, signatures, or arbitrary provider messages;
- change order state, refunds, customer wallet, finance ledger, profit, points, or VIP tier.

## Important schema constraint

The existing isolated table's `provider_status` check permits only `cancelled`, `rejected`, `pending`, and `unclassified`. Therefore a HomsCard `completed` response is deliberately mapped to `unclassified` by this recovery-evidence adapter; successful delivery belongs to the existing fulfillment path, not failed-supplier recovery evidence.

## Required tests before any integration proposal

- Exact-byte response fingerprint changes when one byte changes.
- Exact UUID matching; missing, mismatched, or duplicate rows fail closed.
- Only documented rejection codes become `rejected`.
- Pending stays pending.
- Completed is not misrepresented as refund evidence.
- Delivery/player values and arbitrary error text never enter the returned envelope.
- Invalid IDs, request paths, HTTP status, and malformed JSON fail closed.
- No database or network imports exist in this module.

## Future integration gates (not authorized or implemented)

1. Decide how to capture exact response bytes in the transport without reading a response stream twice.
2. Establish authoritative `supplier_attempt_id` linkage from the existing dispatch attempt record; never synthesize one.
3. Validate that the order and supplier IDs belong to that attempt before any insert.
4. Decide how authenticated request metadata/fingerprints are obtained without exposing credentials.
5. Add a test-environment-only persistence adapter and idempotency/concurrency tests against the existing table.
6. Review data retention, redaction, and owner-gateway exposure.
7. Only after separate approval, consider any production integration. This prototype does not authorize migration, deployment, or changes to shipping/refund behavior.
