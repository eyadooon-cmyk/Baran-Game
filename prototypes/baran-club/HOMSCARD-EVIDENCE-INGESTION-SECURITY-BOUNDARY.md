# HomsCard evidence ingestion security boundary

**Status:** isolated design proposal only. This document does not implement a writer, grant privileges, change a database, or wire the live gateway.

## Verified current boundary

The owner evidence store is not an ordinary service-role table:

- In Baran-Restore-Test, `private.baran_owner_supplier_evidence` is in the non-exposed `private` schema.
- The evidence table has RLS enabled and forced.
- The dedicated `baran_owner_evidence_exec` role is NOLOGIN and NOBYPASSRLS.
- In Baran-Restore-Test, `service_role` has no direct evidence-table privileges and cannot execute the owner read RPC.
- The owner read RPC is intentionally restricted to the verified owner JWT. It is not an ingestion interface.
- The repository threat model explicitly states that no HomsCard ingestion function exists yet.

Therefore the earlier direct `service_role` insert proposal in the integration-boundary notes is not implementable under the current ACL/RLS contract. Do not call `.schema("private").from("baran_owner_supplier_evidence").insert(...)` from the gateway, do not expose the private schema, and do not grant broad table privileges to `service_role`.

## Environment parity findings (read-only)

The production and test projects are not currently schema-aligned for this evidence feature:

- Production has `private.baran_supplier_order_attempts.supplier_order_uuid`, but `private.baran_owner_supplier_evidence` is absent from the production schema inspected. The production migration history contains no owner-evidence migrations. There is therefore no production evidence table or ingestion destination today.
- Baran-Restore-Test has `private.baran_owner_supplier_evidence` and the owner-read gateway migrations, but its `private.baran_supplier_order_attempts` table currently lacks `supplier_order_uuid`.
- The test project's migration history does not include the HomsCard variable-order lifecycle migration that adds `supplier_order_uuid`. The candidate resolver in PR #783 references that column and cannot be applied to the current test schema as-is.
- In the test project, `service_role` has neither SELECT nor INSERT on the attempt or evidence tables. The owner executor role has SELECT but not INSERT on the evidence table.

These are catalog, ACL, and migration-history observations only. No migration, query with side effects, synthetic row, grant, or schema change was performed. Before any database integration test, the disposable/test schema must be aligned with the intended production contract; do not make production changes to fix test drift.

## Identity contract

The Edge Function may read only the exact `order_fulfillment` row for the current `order_id`, selecting `supplier_id,supplier_order_uuid`. It must compare the stored UUID with the UUID used by the dispatcher.

Attempt identity must then match exactly one row on the full tuple:

`(order_id, supplier_id, supplier_order_uuid)`

Zero or multiple matches fail closed. No latest-attempt, timestamp, SKU, supplier-name, or guessed-ID fallback is allowed. The duplicate-create response may omit `attempt_id`; the exact tuple resolver is the supported recovery path for that case.

The ingestion database function must independently re-check the tuple at insert time. A prior Edge Function lookup is not sufficient as the final foreign-key/security boundary.

## Candidate server-only ingestion interface

If separately approved, add a narrowly scoped public RPC (candidate name: `baran_homscard_evidence_ingest`) with these properties:

1. `SECURITY DEFINER`, fixed empty `search_path`, fully qualified object references.
2. Owned by a dedicated `NOLOGIN NOBYPASSRLS` executor role, separate from the owner-read gateway role.
3. Executable only by `service_role`; never by `anon` or `authenticated`.
4. The executor role receives only the minimum required privileges: column-scoped SELECT on attempt identity fields and INSERT on the evidence table. It receives no evidence SELECT, UPDATE, DELETE, wallet, order, or financial privileges.
5. The evidence table gets one narrowly scoped RLS INSERT policy for that executor role. Existing append-only triggers and owner-read permissions remain unchanged.
6. The RPC accepts only the sanitized persistence candidate (not raw response bytes, raw JSON, request bodies, headers, API tokens, HMAC secrets, player IDs, delivery content, or arbitrary provider messages).
7. The RPC validates the exact key allowlist, UUIDs, supplier slug, method/path pair, HTTP status, timestamps, digest lengths, credential fingerprints, status/classification allowlists, and field-length/range constraints.
8. It verifies exactly one matching attempt row using `order_id + supplier_id + supplier_order_uuid`, then inserts using `ON CONFLICT (supplier_attempt_id,response_sha256) DO NOTHING`. It must not use UPDATE/upsert semantics.
9. It returns only a bounded outcome such as inserted / duplicate / rejected. It must not return evidence rows or any financial decision.
10. No changes are made to the owner read RPC, its owner-JWT checks, or its audit behavior.

This preserves the separation: a trusted backend may append sanitized supplier evidence; only the verified owner may read it through the existing owner gateway.

## Required isolated tests before any production proposal

- service_role can execute the new ingestion RPC but cannot directly SELECT or INSERT into the private evidence table.
- anon and authenticated cannot execute the ingestion RPC.
- the owner-read RPC remains inaccessible to service_role and remains restricted to the exact owner JWT.
- exact identity succeeds for one matching attempt; missing, mismatched, and multiple matches insert nothing.
- unknown JSON keys, malformed UUIDs, wrong supplier, query-string paths, unsupported method/path pairs, invalid digests/fingerprints, oversized text, and unsupported statuses are rejected.
- replay of the same attempt + response digest is a no-op; a different digest creates a second immutable event.
- UPDATE and DELETE remain rejected.
- an insert failure or RPC failure cannot alter the dispatcher result, retry the supplier call, settle/refund an order, or change wallet/loyalty/finance data.
- test all SQL only in a disposable PostgreSQL schema/container and test Supabase ACL/RLS only in Baran-Restore-Test. No synthetic rows in live BARAN.

## Live gateway boundary

The current default-branch gateway does not capture raw response bytes. PR #781 adds opt-in capture to the isolated stack; PR #788 adds request-local event collection and post-dispatch orchestration but deliberately does not import it into the live gateway.

Even after a writer is tested, any future wiring must:
- keep the existing supplier POST/GET sequence and parsed dispatch behavior unchanged;
- capture only POST `/order.php` and GET `/check.php`;
- preserve each response as a separate request-local event;
- await persistence only after the existing dispatch/settlement result is decided;
- swallow and safely report evidence-write failures without replacing the dispatch result;
- measure added latency and Edge Function completion behavior.

## Explicit non-actions

No production DDL/DML, grants, RPC deployment, private-schema exposure, Edge Function deployment, gateway import, supplier call, order, wallet, refund, settlement, loyalty, or finance action is authorized by this proposal.
