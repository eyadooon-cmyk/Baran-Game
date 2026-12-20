# BARAN catalog mutation RPC contract — design only

Status: proposed interface and acceptance contract; **not implemented, not a migration, and not production authorization**.
Date: 2026-12-20
Base reviewed: `b969c547b3cfa1b370248b912b428744d811d0ef`.

## 1. Scope

This contract closes the partial-write gap across the five generic admin catalog actions and the two HomsCard connector mutations. It is intentionally limited to catalog records, supplier-product mappings, product purchase controls, server-owned fulfillment provenance, and admin audit records.

Covered entry points:

| Existing entry point | Required transactional operation |
|---|---|
| `baran-admin.product_save` | `save_one` |
| `baran-admin.product_bulk_save` | `save_batch` (all-or-nothing batch) |
| `baran-admin.product_status` | `set_active` |
| `baran-admin.supplier_product_save` | `save_supplier_mapping` |
| `baran-homscard-connector.prepare_link` existing product | `prepare_homscard_link` |
| `baran-homscard-connector.prepare_link` new product | `prepare_homscard_link` |
| `baran-homscard-connector.set_product_purchase(false)` | `disable_homscard_purchase` |

Read-only `quick_intake`, catalog sync/cache refresh, audit snapshots, and monitoring are outside this mutation contract.

## 2. Proposed RPC boundary

Prefer one narrowly scoped server-only function with a closed operation enum, or a small set of equally narrow functions sharing one private transactional implementation. Candidate public wrapper:

```sql
public.baran_admin_catalog_mutation(
  p_operation text,
  p_admin_id uuid,
  p_request_id uuid,
  p_payload jsonb
) returns jsonb
```

This signature is a design sketch, not a claim that the function exists. The implementation must:
- Reject every operation outside the closed enum above.
- Derive/verify the authenticated admin actor server-side; never trust `p_admin_id` merely because the Edge Function supplied it. Prefer `auth.uid()` inside the wrapper and verify `admin_is_user(auth.uid())`; if a service-role Edge Function is the only caller, pass a verified actor plus a server-only execution boundary that ordinary clients cannot invoke.
- Be `SECURITY DEFINER` only with a fixed safe `search_path`, fully qualified object references, explicit input validation, and narrowly scoped execution grants.
- Revoke EXECUTE from `PUBLIC`, `anon`, and `authenticated`; grant only to the intended service execution role. Do not grant direct table write access to clients.
- Never accept `catalog_fulfillment_class`, an automatic-eligibility boolean, supplier route status, supplier identity proof, or purchase-control authority as trusted client input.
- Return a structured result only after the transaction commits; errors must roll back every affected row.

## 3. Atomic invariants

One database transaction must cover all rows belonging to the selected product(s): product insert/update, selected supplier mapping, product-level purchase-control row, derived provenance classification, and corresponding admin audit event.

- New products begin as `review_required`. Only the database-side trusted predicate can promote the selected product to `automatic_supplier`.
- Promotion requires exactly one valid preferred mapping for that product, active supplier, enabled automatic route, valid supplier SKU, verified positive cost and supported currency, valid delivery/input contract, and enabled product purchase control. Any missing/ambiguous condition remains `review_required`.
- `manual_only` is sticky unless an explicit separate owner-approved operation is designed; none is included here.
- Any deactivation, missing mapping, route/control disable, invalid cost/currency, or failed delivery-contract proof demotes the selected product to `review_required`, never to automatic.
- Refresh only the selected product and its selected mapping. Never rewrite another product's preferred mapping or classification as a side effect.
- `product_bulk_save` is all-or-nothing: one invalid/conflicting row rolls back the batch, unless a separately approved partial-result contract is specified before implementation.
- HomsCard `prepare_link` keeps its existing strict intake checks and verified supplier page/catalog evidence. The RPC receives the verified evidence identifiers/digest and normalized product/mapping values; it must re-check freshness and identity under transaction/lock rather than trusting a browser-computed class.
- `disable_homscard_purchase` atomically disables the product purchase control, hides only local products mapped to the selected HomsCard SKU, and refreshes provenance for those selected product IDs. If any step fails, all changes roll back.
- The RPC must not change orders, fulfillment attempts, supplier dispatch, wallet, payments, customer balances, prices, FX, margin rules, or product shipping logic.

## 4. Concurrency and replay

- Lock the product row and selected mapping/control rows in a deterministic order.
- Enforce unique product code and supplier/product mapping constraints in the database, not only preflight reads.
- Require a caller-generated request UUID and persist a mutation receipt keyed by actor + request UUID. Same key + same canonical payload returns the original committed result; same key + different payload rejects with conflict.
- Concurrent duplicate create/link requests must yield one committed mutation and one replay/conflict result, never duplicate mappings or partial products.
- Admin audit is in the same transaction and records actor, operation, selected entity IDs, request UUID, and non-secret before/after summary. Never record API secrets or credentials.

## 5. Edge Function responsibilities

The Edge Functions remain responsible for authentication, admin authorization, request-shape validation, supplier catalog/page verification, and human-readable response mapping. They should call the RPC once per logical mutation and must remove the sequence of direct PostgREST writes and best-effort compensating writes only after the RPC and all tests are deployed and reviewed.

The connector must not call HomsCard order creation as part of intake/linking. The RPC must not call external networks or supplier APIs.

## 6. Required disposable integration acceptance

Use temporary tables/functions only. Inject a failure after each logical stage and assert exact snapshot equality for every table:
1. product insert/update;
2. mapping insert/upsert;
3. purchase-control insert/update;
4. provenance refresh;
5. audit insert;
6. request-receipt insert.

Exercise each entry point: one-product create/update, bulk create (including rollback of earlier rows), active/inactive status, mapping update, HomsCard existing-product repair, HomsCard new-product link, and purchase disable/hide. Also test concurrent same request ID, same ID/different payload, competing duplicate product code, competing preferred mapping, route/control disable between preflight and transaction, missing/duplicate mapping, manual-only protection, and unchanged unrelated product mappings.

Assertions must prove:
- all writes commit together or none commit;
- classification is server-derived and new/ambiguous products remain review_required;
- unrelated products and historic order snapshots never change;
- audit and idempotency receipt are present exactly once on success and absent after rollback;
- no order, wallet, payment, fulfillment, supplier dispatch, price, or FX records are touched.

## 7. Rollout order and hard blockers

1. Build migration and RPC in an isolated disposable database first.
2. Run the full acceptance matrix and existing BARAN Master Engineering Control, PostgreSQL, HomsCard live-cost, regression/Deno, browser, CodeQL, and mobile gates.
3. Review exact SQL privileges, SECURITY DEFINER search path, locking, query plans, audit payload, and migration provenance.
4. Only after explicit owner approval, prepare a separate production migration PR. Do not deploy it as part of this design task.
5. Wire Edge Functions only after the database RPC is deployed and verified. Keep a compatibility/rollback plan that does not re-enable the legacy loyalty trigger.

This contract does not authorize a production migration, deployment, catalog change, supplier API call, purchase, or BARAN CLUB activation. The existing handlers still use sequential PostgREST writes; this design document does not pretend the atomic implementation already exists.
