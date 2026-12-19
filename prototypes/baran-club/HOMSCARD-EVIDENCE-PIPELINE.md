# HomsCard evidence pipeline — isolated composition stage

**Status:** isolated prototype only. Not imported by the live order gateway. No evidence is persisted.

## Composition order

`prepareHomsCardEvidencePersistenceCandidate()` composes the existing isolated pieces:

1. Calls the exact, read-only `baran_resolve_homscard_attempt_identity` RPC using the supplied order ID, supplier ID, and supplier UUID.
2. Requires exactly one returned attempt and verifies all returned identity fields. Zero, multiple, malformed, or mismatched results stop the pipeline.
3. Binds the exact captured HTTP response bytes to that attempt. Query parameters are removed from the stored path; `/check.php?...` becomes `/check.php`.
4. Builds the allow-listed evidence envelope and SHA-256 digest from the original response bytes.
5. Maps the envelope to the existing evidence-table insert shape and returns it as a candidate only.

The helper does not call `insert`, `upsert`, or any database write. The only possible database operation is the explicitly read-only exact-identity RPC. The helper does not issue supplier requests, alter dispatch, settle orders, or change wallets/refunds/finance/loyalty.

## Classification guard

A documented HomsCard rejection code is accepted as `rejected` only from `POST /order.php`. An `ERROR` response from `GET /check.php` is always `unclassified`; a status-check error is not proof that the original supplier order was rejected. Pending and cancelled states still require an exact supplier UUID match in a successful JSON response. Completed remains outside this recovery evidence contract.

## Authentication metadata

The current HomsCard request uses an `api-token` header and may optionally include HMAC headers. The isolated credential helper computes SHA-256 fingerprints of the exact API token and, when present, the HMAC secret in memory. The API token is not mislabeled as Bearer: auth scheme is `unknown` without HMAC and `hmac-sha256` when the HMAC signature is also used. The output contains fingerprints only; raw secrets are never returned or logged. Production use still requires review of secret source, rotation behavior, and whether the fingerprint retention policy is appropriate.

## Data boundary

- Raw response bytes are used only in request memory to calculate the digest and parse the allow-listed fields.
- The returned candidate contains the digest, bounded metadata, exact IDs, and no response bytes, delivery payload, player ID, credential, or raw provider message.
- The mapper returns a row-shaped object only. No database insert occurs.
- The exact identity lookup must return one and only one attempt. No latest-attempt fallback is allowed.

## Tests

The isolated workflow runs the pipeline composition tests with the existing adapter, binding, transport, mapper, and identity tests, plus the disposable PostgreSQL candidate SQL tests. Test RPC calls are stubbed in Node tests; the SQL test runs only against an ephemeral PostgreSQL service.

## Explicit non-goals and gates

This stage does not wire the pipeline into `baran-order-gateway`, `homscard-dispatch.mjs`, or any customer/order flow. It does not deploy the candidate resolver SQL, create evidence rows, or alter any production database. Before any future integration, separately review the actual API-token fingerprint derivation, HMAC configuration handling, response/attempt correlation for both new and duplicate requests, and idempotent persistence behavior. Production wiring and persistence require separate explicit approval.
