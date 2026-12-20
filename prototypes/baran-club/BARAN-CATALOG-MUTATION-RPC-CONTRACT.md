# BARAN catalog mutation RPC contract — design only

Status: proposed interface and acceptance contract; **not implemented, not a migration, and not production authorization**.
Date: 2026-12-20
Base reviewed: `b969c547b3cfa1b370248b912b428744d811d0ef`.

## 1. Scope

This contract closes the partial-write gap across the four generic admin catalog actions and the three HomsCard connector mutation cases. It is intentionally limited to catalog records, supplier-product mappings, product purchase controls, server-owned fulfillment provenance, and admin audit records.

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
  p_request_id uuid,
  p_payload jsonb
) returns jsonb
```

This signature is a design sketch, not a claim that the function exists. The implementation must:
- Reject every operation outside the closed enum above.
- Derive the actor exclusively from `auth.uid()` inside the database request context; never accept an actor UUID, email, role, or admin boolean in the payload. Verify `admin_is_user(auth.uid())` before touching catalog rows.
- The current Edge Functions already authenticate the end-user JWT and create a user-scoped client. The mutation path must call the RPC through a user-scoped client carrying that same original JWT, not through the service-role client. The Edge Function's prior admin check is an additional gate, not a substitute for the database check.
- Grant EXECUTE to `authenticated` only after the function itself verifies the admin predicate before any catalog access. Revoke from `PUBLIC`, `anon`, and `service_role`. Do not grant direct table write access to clients.
- Be `SECURITY DEFINER` only with a fixed safe `search_path`, fully qualified object references, explicit input validation, and narrowly scoped execution grants.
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


## 8. Security review — mandatory changes before implementation

An earlier draft briefly proposed a caller-supplied `p_admin_id`; that proposal is superseded and must not be implemented. The current candidate signature in section 2 deliberately omits it. An actor UUID supplied by an Edge Function request is not proof of identity, even when the caller says it came from an admin session.

Preferred boundary:
- Remove `p_admin_id` from the public RPC signature. Derive the actor only from `auth.uid()` in the database request context.
- Forward the original end-user Authorization JWT from the authenticated Edge Function request to the database RPC; do not replace it with a service-role Authorization header for this call. The RPC must reject a null actor and independently verify the actor with the repository's authoritative admin predicate (confirm the exact predicate and its semantics in the isolated database before coding).
- Grant EXECUTE to `authenticated` only if the function body performs the admin check before reading or mutating any catalog row. Revoke from `PUBLIC`, `anon`, and `service_role` unless a separately reviewed server-only entry point is introduced. This is safer than accepting a caller-provided actor ID.
- Both current Edge Functions already receive the original JWT and authenticate it. Ensure each creates or uses a user-scoped Supabase client with `Authorization: Bearer <original JWT>` for this RPC. If the connector's current client lacks that header, add a dedicated user-scoped client for the RPC; do not use its service-role client for the mutation.
- Keep the implementation function in a non-exposed private schema where possible. If a public wrapper is required by PostgREST, make it a minimal checked wrapper delegating to a private implementation; schema exposure is not authorization.
- Pin `search_path` to trusted schemas (or empty path where feasible), schema-qualify every relation/function/type, revoke default function privileges, and audit ownership. The function owner must be a narrowly privileged non-login role, not a broadly privileged application role, where the platform supports it.
- Validate JSON keys and types against an operation-specific allowlist; reject unknown keys, duplicate/ambiguous identifiers, oversized batches, malformed UUIDs, non-finite numeric values, unsupported currencies, and unexpected nulls. Never accept provenance class or trusted supplier evidence as writable client fields.
- Lock and re-read the authoritative admin record, selected product, supplier, mapping, purchase control, and route evidence in the same transaction. Preflight evidence from the Edge Function is only a locator; freshness and identity must be checked against trusted server-side records.
- Make the audit event and idempotency receipt append-only, actor-bound, and written in the same transaction. Avoid storing secrets, raw authorization headers, full supplier credentials, or unnecessary customer data in audit payloads.
- Add negative privilege tests for anonymous, ordinary authenticated, revoked admin, forged actor field, service-role direct wrapper invocation, and execution through an unexpected schema. Verify catalog tables remain non-writable directly by clients.
- Add a test proving an Edge Function cannot turn a non-admin JWT into an admin mutation by supplying a forged actor field in the JSON payload; prove the actor always equals `auth.uid()`.

The existing handler implementation has not been changed by this review. These are implementation blockers and acceptance requirements, not evidence that the current production handlers or database already satisfy this proposed boundary.


## 9. Current Edge Function integration findings (read-only source review)

Reviewed current branch source without changing either handler:
- `baran-admin` constructs a user-scoped Supabase client with the original bearer JWT in the global Authorization header and validates the token with `auth.getUser(token)`. It separately constructs a service-role client used by the existing direct catalog writes.
- `baran-homscard-connector` validates the incoming JWT with `userClient.auth.getUser(jwt)`, but its user client is currently constructed without a global Authorization header. Its catalog mutations use a separate service-role client.
- Therefore, the connector's current user client cannot simply be reused for a JWT-context RPC without first ensuring the original JWT is attached to the RPC request. The reviewed source does not establish that it is attached.
- Before wiring the proposed checked RPC, create or configure a dedicated user-scoped client for the RPC with `global.headers.Authorization = Bearer <original incoming JWT>`; preserve the existing service-role client for unrelated existing operations only. The RPC itself must derive `auth.uid()` and check admin membership.
- Do not switch the existing direct-write operations to a partially configured user client. The migration must be atomic across the DB RPC and handler switch, tested on an isolated database, and separately approved before production deployment.

This is a source-level integration finding only. No handler code, deployed Edge Function, production database, supplier route, order, wallet, price, or balance was changed.


## 10. Verified generic bulk-save behavior — compatibility gate

A read-only review of `supabase/functions/baran-admin/index.ts` at the reviewed branch head confirms that the current `product_bulk_save` handler is not an all-or-nothing transaction:
- It validates and processes each product sequentially.
- Invalid rows are appended to the response as `invalid` and processing continues.
- Duplicate product codes are returned as `skipped_duplicate` and processing continues.
- Successful inserts remain committed even if a later row fails; the response reports created, skipped, and failed counts.
- Each product insert is a separate service-role PostgREST request.

This differs from the proposed `save_batch` atomic contract in section 3. Do not silently change the admin UX or response semantics while replacing the handler. Before implementation, explicitly settle one of these contracts:
1. Preserve current partial-result semantics with a transactional per-row RPC and clearly documented independent outcomes; or
2. Adopt all-or-nothing batch semantics, update the admin UI to explain that one invalid/conflicting row rejects the complete batch, and add tests proving rollback of every earlier row.

The existing draft contract currently chooses all-or-nothing, so option 2 remains the target unless the owner explicitly revises it. The isolated acceptance suite must test both the API response shape and the actual database rollback behavior. A loop of RPC calls is not an atomic batch.

This finding is source evidence only. No handler or production behavior was changed. The current direct-write path remains in place until the complete transactional implementation, JWT boundary, connector integration, and isolated tests are ready together.


## 11. Full catalog write-path review — product activation and HomsCard prepare_link

A source-level review of both current Edge Functions confirms the following mutation entry points and sequencing. These findings are based on the branch source, not a production write or runtime experiment.

### `baran-admin` generic catalog operations

- `product_save`: directly inserts or updates `products`; it accepts an active flag (default true). There is no provenance refresh call in this branch of the handler.
- `product_status`: directly updates `products.is_active`; no provenance refresh call follows.
- `product_bulk_save`: as described in section 10, validates and inserts rows one by one. It can create rows active by default (`is_active !== false`) and has no provenance refresh call.
- `supplier_product_save`: directly upserts `supplier_products` after an application-level HomsCard-active check; it then writes an audit row as a separate request. It does not atomically update provenance or couple the audit receipt to the mapping write.

### `baran-homscard-connector` operations

- `set_product_purchase` only accepts disable requests. It first calls `baran_set_purchase_control`, then separately reads mappings and hides mapped products. A later mapping-read or hide failure can therefore leave purchase disabled while visibility remains unchanged.
- `prepare_link`, existing mapping path: after supplier/page/intake checks, it updates the local product to active/visible and changes category/group/prices; next it updates supplier cost and input schema; next it enables the SKU purchase control. On later failure it attempts compensating product updates, but compensation is another independent request and does not provide transaction rollback. The supplier mapping may already have changed when the control call fails.
- `prepare_link`, new product path: it inserts the local product first (and can mark it active/visible when `canAutoApprove` is true), inserts the supplier mapping in a second request, then enables purchase control in a third request. It attempts deletes if mapping/control fails, but these compensations are independent requests and can themselves fail. This means a partially-created row/mapping/control state is possible.
- `prepare_link` currently decides `canAutoApprove` from its supplier intake and Player ID checks and may activate a new product immediately. Under the CLUB provenance design, new products must begin as `review_required`; eligibility promotion must be performed by the trusted transactional database mutation after re-reading all authoritative supplier, mapping, route, control, and product evidence. A valid Player ID contract alone is not the CLUB provenance decision.

### Required atomic operation contract

The eventual database mutation boundary must cover, in one transaction, the scoped product insert/update, supplier mapping insert/update, product purchase-control mutation, trusted provenance refresh, immutable audit/idempotency receipt, and the final eligibility result. It must preserve current supplier validation, product pricing rules, protected Free Fire/PUBG behavior, and the existing purchase-control semantics. It must not alter supplier master switches, checkout dispatch, wallet, order, cost verification, or shipping behavior.

For existing products, the RPC must lock the selected product and selected mapping and only mutate the selected product/SKU relationship; it must not globally displace unrelated preferred mappings. For new products, any failure at any step must roll back the product, mapping, control and provenance changes together. For disable, purchase control and provenance demotion must be atomic; visibility changes must either be included in the same transaction or deliberately remain a separate presentation-only action with explicit partial-result semantics.

The Edge Functions must switch each covered operation as a complete unit to the RPC. Do not mix RPC mutation with leftover direct PostgREST writes for the same operation. The connector must pass the original authenticated user JWT to a dedicated user-scoped RPC client so the database derives `auth.uid()`; its existing service-role client must not invoke this user-admin mutation wrapper.

### Explicit no-change boundary

No Edge Function source, deployed function, database schema, RPC, trigger, grants, product, mapping, purchase control, price, order, wallet, or supplier state was changed during this audit. No HomsCard API order or live purchase was sent. The existing direct-write implementation remains active until a complete isolated implementation and regression suite are reviewed and separately approved.


## 12. Production schema and trigger compatibility — read-only database verification

A read-only inspection of the live Baran-Game database (PostgreSQL 17.11) on 2026-12-20 confirmed these implementation constraints. This was schema/function metadata inspection only; no rows or schema were changed.

### Existing catalog tables and constraints

- `public.products` has unique `id` and `product_code`; relevant fields include category, active/visibility flags, catalog group, prices, and markup. It has no production provenance-class or immutable order-snapshot columns.
- `public.supplier_products` has unique `(supplier_id, product_id)` and a partial unique `(supplier_id, supplier_sku)` when SKU is non-empty. Its preferred mapping is indexed by `(product_id, is_preferred)`, but there is no unique constraint limiting a product to one preferred mapping. The new RPC must lock and validate all preferred mappings for the selected product; do not assume the index enforces one preferred row.
- `private.baran_purchase_controls` is keyed by `(scope, scope_key)`; control events are stored separately in `private.baran_purchase_control_events`.
- `public.admin_is_user(uuid)` is the current admin predicate and checks `public.admin_users`. The RPC must independently verify membership for the actor derived from `auth.uid()` (either by a fully-qualified lookup inside its SECURITY DEFINER body or by calling the helper from that trusted definer context); never accept an actor ID from payload. Do not grant authenticated direct EXECUTE on the existing helper.

### Active price triggers that must remain intact

Live enabled triggers were confirmed:
- `products_price_homscard_on_insert` calls `price_new_homscard_product_on_insert()` after product insert. For eligible categories it may calculate USD price from the existing preferred HomsCard USD cost and markup, using `greatest(existing, calculated)`.
- `a_reprice_homscard_product_on_margin_change` calls `reprice_homscard_product_on_margin_change()` before markup updates and prevents a calculated price decrease by taking the greatest of old/new/calculated values.
- `set_product_price_syp_new_currency` runs before product insert/update.
- `supplier_products_sync_homscard_usd_price` runs after relevant supplier mapping changes and may update product markup/price. For telecom it applies the existing 2% markup behavior; for other eligible categories it uses the stored markup.

The new transactional RPC must not disable, bypass, reorder, or replace these triggers. Tests must assert the existing monotonic price protection and telecom behavior remain unchanged for product create, markup update, and preferred HomsCard mapping update. Do not introduce any price decrease or price-policy change as part of provenance work.

### Existing purchase-control function is not reusable from the proposed user-JWT RPC

The live `public.baran_set_purchase_control(text,text,boolean,text,uuid)` is SECURITY DEFINER with an empty search_path, but it explicitly requires `auth.jwt()->>'role' = 'service_role'` and accepts `p_actor_id`. It locks/upserts the control and writes `private.baran_purchase_control_events` using that supplied actor. This is intentionally a different trust boundary from the proposed authenticated-admin RPC.

Therefore the new user-JWT RPC must **not call this function** and must not weaken its existing service-role requirement. Instead, within its own transaction it must derive `v_actor := auth.uid()`, verify `public.admin_is_user(v_actor)`, validate the narrow allowed product control scope, lock/upsert `private.baran_purchase_controls`, update the control, and append `private.baran_purchase_control_events` with `v_actor`. This preserves audit semantics without trusting a client-supplied actor or changing the existing helper.

The existing purchase gate `public.baran_homscard_selected_purchase_allows(text)` also checks three controls (store checkout, HomsCard supplier, selected product SKU) plus active supplier/API configuration and ready connection. Provenance promotion must evaluate this authoritative gate/its underlying state inside the transaction; it must not treat a product-level enabled flag alone as sufficient.

### Explicit verification boundary

These findings are live schema and function-definition metadata, not proof of runtime behavior for every row or of an approved production mutation. No production DDL/DML, grants, RPC, trigger, Edge Function, product, mapping, price, purchase control, order, wallet, or supplier state was changed. The only deliverable from this step is this implementation constraint record on the open PR branch.


## 13. Review of the existing disposable RPC rehearsal — remaining fidelity gaps

The CI workflow already runs `catalog-mutation-rpc-atomic.integration.sql`, a shared multi-session idempotency fixture, and a separate JWT/privilege-boundary model. The latest run for the preceding contract revision completed successfully. These are valuable contract rehearsals, but review confirms they are **not an implementation of the proposed production RPC** and must not be reported as one.

Specific limits that must be closed before calling the database implementation ready:

1. The atomic rehearsal uses a constant synthetic actor (`test-admin`); actor authentication is modeled separately in the privilege-boundary SQL. No single tested function yet combines JWT-derived identity, admin predicate, catalog writes, audit, and request receipt.
2. Its purchase-control fixture is one boolean per product. Production uses scoped controls (`store/checkout`, `supplier/homscard`, and `product/<SKU>`) and the selected-purchase gate also checks active supplier/API configuration and connection readiness. The next rehearsal must model all three controls and the supplier execution readiness gate.
3. The current `set_active` and `disable_homscard_purchase` fixture operations simplify production behavior by coupling product activity and purchase permission. Production generic status changes, connector SKU purchase-control changes, and catalog visibility are distinct writes; the next fixture must preserve those separate semantics and explicitly test partial-failure rollback.
4. The atomic rehearsal does not instantiate the live HomsCard price triggers. The next fixture must reproduce the verified monotonic-price and telecom 2% behavior for product insert, preferred mapping changes, and markup changes, and prove no catalog RPC path bypasses or lowers those prices.
5. The concurrency fixture proves request-key serialization for a simplified product write, but does not yet contend on a real preferred supplier mapping, SKU purchase-control row, or competing product-code insert. Those cases remain acceptance tests.
6. The rehearsal models audit and receipts but does not yet assert the exact production purchase-control event shape or immutable event semantics.

Accordingly, current green CI is evidence that the **existing abstract contract models pass**, not evidence that the production RPC exists, that all production trigger behavior has been reproduced, or that Edge Functions are wired. The next implementation increment is to improve the disposable schema/fixture fidelity and run it in CI. Only after that should a candidate SQL migration be drafted against the captured production schema; production deployment remains a separate explicitly approved step.

Read-only production privilege inspection also confirmed `admin_is_user(uuid)`, `baran_set_purchase_control(...)`, and `baran_homscard_selected_purchase_allows(text)` are executable by `service_role` only (not `anon` or `authenticated`). The proposed user-JWT RPC must therefore use its own in-transaction admin check and scoped control/audit writes; it must not assume these helpers are callable as `authenticated`.


## 14. Visibility is not fulfillment provenance — regression correction

The disposable row-lock race fixture initially included product visibility in its simplified automatic-eligibility predicate. That was stricter than the owner-approved policy and the cutover design: storefront visibility is not an eligibility condition. A hidden product can remain `automatic_supplier` when its active state, trusted supplier mapping, supplier route/readiness, and purchase controls remain valid; hiding alone must not demote it.

The row-lock rehearsal has therefore been corrected to exclude visibility from provenance derivation and now explicitly asserts that hiding an otherwise eligible product leaves its classification unchanged. The separate purchase-disable operation still disables the purchase control and therefore demotes the product to `review_required`; visibility is not being used as a substitute for purchase control.

This is a correction to the disposable test model only. Production catalog write paths still do not call a provenance refresh, and no production schema, handler, control, product, mapping, price, order, wallet, or supplier state was changed. The fixture still models a simplified single supplier-route boolean; it does not yet reproduce all three production control scopes or the complete HomsCard readiness predicate. Those remain explicit implementation blockers under sections 12–13.


## 15. Expanded control-scope and supplier-readiness rehearsal

The row-lock rehearsal now models the three production purchase-control scopes independently: store checkout, HomsCard supplier, and the selected product SKU. It locks those control rows in deterministic order and requires all three to exist and be enabled. It also models supplier active, integration-enabled, execution-enabled, and connection-ready gates as conjunctive requirements. Tests disable each scope and each supplier-readiness gate independently and assert fail-closed demotion. The visibility-only regression remains: hidden status alone does not demote an otherwise eligible product.

This increases fidelity of the disposable model only. It still does not reproduce the exact production control-event table schema, production admin JWT identity in the same mutation transaction, actual supplier mapping/SKU locking, live price triggers, or the real production purchase gate implementation. Those remain blockers; no production function or handler has been changed.


## 16. Exact production purchase-control event and admin boundary — read-only verification

A fresh read-only inspection of the live PostgreSQL schema on 2026-12-20 verified the exact audit structures and current protection:

### Event contract

`private.baran_purchase_control_events` contains:
- `id bigint` primary key
- `scope text`, `scope_key text`
- `old_enabled boolean NULL`, `new_enabled boolean NOT NULL`
- `reason text NOT NULL`
- `actor_id uuid NOT NULL`
- `created_at timestamptz NOT NULL DEFAULT now()`

The live table has only its primary-key index; no request-id/idempotency key, foreign key to the control row, or trigger was found. RLS is enabled, with no row policies. `service_role` has SELECT and INSERT only; no UPDATE or DELETE grant was found. The table therefore provides a useful append-oriented record for the service role, but immutability is not enforced against the table owner/database owner. The new RPC must not claim stronger immutability than this schema provides; a future candidate should make its audit receipt append-only by privilege design and explicit tests, without modifying the existing table or grants during this work.

The live controls table has primary key `(scope, scope_key)`, scope/key checks, and RLS enabled. `service_role` has SELECT/INSERT/UPDATE. It has no DELETE grant in the inspected role grants. The existing function inserts a disabled row when absent, locks the row, updates it, then appends the event. Preserve this exact event shape and transactional ordering when reproducing control changes.

### Current event history snapshot

The table contained 99 events at inspection time, all with non-null actor IDs and one distinct actor; events span 2026-12-01 through 2026-12-04. This is a read-only aggregate, not a validation of the actor's current authorization or proof that every historical event has an idempotency receipt. No event rows were changed.

### Admin identity and function ownership clarification

`public.admin_users` has columns `user_id uuid` and `created_at`, RLS enabled, and an authenticated SELECT policy limited to `user_id = auth.uid()`. Both existing `public.admin_is_user(uuid)` and `public.baran_set_purchase_control(...)` are SECURITY DEFINER functions owned by `postgres`, with an empty search_path. Their EXECUTE grants remain service_role-only.

The service-role-only grant means an authenticated client must not invoke `admin_is_user` directly. A new SECURITY DEFINER RPC owned by the trusted database owner can perform its own fully-qualified `EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())` check inside the function; it must not grant authenticated access to the existing helper or change its grants. The RPC must derive the actor exclusively from `auth.uid()`, reject NULL/non-admin actors, and use that same value for both `updated_by` and the event `actor_id`. The current `baran_set_purchase_control` remains service_role-only and must not be called by the user-JWT path or have its role guard weakened.

### Acceptance tests added to the required future rehearsal

Before drafting a production migration, the combined disposable RPC rehearsal must assert:
1. authenticated non-admin and missing JWT identity are rejected;
2. authenticated admin identity is derived from JWT and cannot be forged through payload fields;
3. a successful control change writes the exact event columns above in the same transaction, with old/new enabled values, bounded reason, and JWT-derived actor;
4. any failure after control mutation rolls back both control and event;
5. caller roles cannot UPDATE/DELETE audit events or directly write controls/events;
6. duplicate request IDs replay the original outcome without duplicate control events, and conflicting payload reuse is rejected;
7. existing service_role-only helper grants and role guard remain unchanged.

This is live metadata and aggregate inspection only. No production DDL/DML, grants, RPC, trigger, Edge Function, purchase control, product, mapping, price, order, wallet, or supplier state was changed.


## 17. JWT-bound concurrent retry serialization — disposable contract hardening

The combined JWT/admin + purchase-control event rehearsal now takes a transaction-scoped advisory lock keyed by the authenticated actor UUID and request UUID **before** looking up the idempotency receipt. This makes the ordering explicit: concurrent retries for the same actor/request wait, then the later transaction reads and returns the first committed result rather than racing the receipt insert. The static contract test asserts that lock-before-lookup order.

The existing two-session PostgreSQL fixture separately exercises real concurrent sessions and verifies one product mutation, one audit event, and one receipt for a duplicate request key, plus rejection of same-key/different-payload reuse. The combined JWT fixture remains a disposable model; the two-session fixture remains simplified and does not prove that a deployed production RPC exists or is wired to catalog entry points. The future implementation must retain actor-bound keying, payload conflict rejection, and transactional audit/receipt semantics. No production function, grant, table, Edge Function, catalog item, control, or supplier state was changed.


## 18. Catalog-sync boundary — source audit and regression guard

A direct read of `supabase/functions/baran-homscard-catalog-sync/index.ts` confirms that the worker has two distinct responsibilities:

- it refreshes `baran_homscard_catalog_cache` and catalog change/run logs;
- for already-preferred HomsCard USD mappings that pass the existing SKU, live availability, positive verified cost, local-product category, and price checks, it updates only `supplier_products.unit_cost/currency/updated_at`.

The worker does not insert/update/delete `products`, does not write a CLUB provenance class, and does not touch `orders` or order-time snapshots. It reports `mode: catalog_sync_only`. The cost update can still invoke the existing database price triggers on supplier mappings; this is a pricing behavior and must retain the existing upward-only protection, not be conflated with eligibility promotion.

Added a source-level regression assertion to `tests/baran-club/catalog-provenance-write-paths.test.js`: the sync worker may update cache and verified mapped cost, but must not directly mutate product activation/provenance or historical orders. This is intentionally a guard on the current boundary, not a claim that the worker performs a trusted provenance refresh. A supplier cost change alone must never promote an item; any future re-evaluation must be a separate trusted transaction that rechecks mapping, all purchase-control scopes, supplier readiness, and route eligibility.

No production worker, supplier mapping, cost, customer price, product, order, provenance field, database function, or deployment was changed.


## 19. Live catalog mutation entry-point audit — non-atomic legacy paths

A source review of the current production handlers identifies two independent catalog mutation surfaces that must be migrated together only after the transactional contract and rehearsal are complete.

### `baran-admin`

- `product_bulk_save` performs per-item duplicate lookup followed by a direct `products.insert`; batches can partially succeed and return per-row results.
- `product_save` directly inserts or updates `products`.
- `product_status` directly updates `products.is_active`.
- These operations do not currently create supplier mappings or a trusted CLUB provenance snapshot in the same transaction. The new RPC must preserve the existing admin validation and user-JWT identity, while making the product write and its audit/receipt atomic. Bulk save must either call the transactional operation per product with stable per-item request IDs or use an explicitly designed batch RPC with all-or-nothing semantics; do not silently change its current partial-success contract.

### `baran-homscard-connector:prepare_link`

- Existing mapping repair updates product attributes/visibility/activation first, then supplier mapping cost/schema, then calls the service-role-only `baran_set_purchase_control`, then performs a final selected-purchase gate read.
- New mapping creation inserts the product, inserts the supplier mapping, optionally enables the product purchase control, then reads the selected-purchase gate.
- These are sequential PostgREST operations, not one database transaction. Compensation is best-effort: a later failure can leave a partially changed product, mapping, or control if rollback itself fails. The handler also performs current category/Player-ID and supplier checks before writes; these checks must be repeated authoritatively inside the future DB transaction, not trusted from the Edge Function alone.
- Do not route the new authenticated RPC through the existing `baran_set_purchase_control`: it is explicitly service_role-only and must remain so. The RPC should derive actor from `auth.uid()`, verify admin membership internally, lock all relevant records/control scopes, and append the purchase-control event itself.

### Migration boundary

The eventual migration must cover `product_save`, `product_status`, `product_bulk_save`, and `prepare_link` as one reviewed cutover. Until then, keep the current handlers untouched; do not partially switch one handler to the proposed RPC or make the old helpers more permissive. Catalog sync remains a cost/cache refresher only. Product price triggers and upward-only price protection must continue to run normally.

No production handler, RPC, grant, product, mapping, purchase control, price, order, wallet, supplier state, or deployment was changed by this audit.


## 20. Combined high-fidelity disposable rehearsal — next acceptance increment

The next PostgreSQL fixture must close the split-model gap identified in section 13. It must be one transactionally invoked function in the disposable schema, not a sequence of unrelated tests. This remains a test model, not candidate production SQL.

### Single invocation boundary

The fixture must, in one function call:
1. Read the actor from the simulated JWT claim through the fixture's `auth.uid()`; reject NULL and non-admin actors before any catalog lookup.
2. Acquire the actor + request UUID advisory transaction lock before receipt lookup.
3. Canonicalize and hash the operation payload; replay the stored result for an identical key/hash and reject a conflicting hash.
4. Lock the selected product (if existing), the selected supplier mapping and relevant supplier row, then lock controls in deterministic order: `store/checkout`, `supplier/homscard`, `product/<SKU>`.
5. Re-read supplier active/integration/execution/connection readiness, mapping preferred status, SKU, verified positive cost/currency, delivery contract, and all three enabled controls. Never accept a provenance class or trusted readiness boolean from caller JSON.
6. Apply only the selected product and mapping mutation. New products begin `review_required`; `manual_only` remains protected. Visibility is independent from eligibility.
7. Reproduce the active price-trigger contract in disposable triggers: insert pricing, mapping-cost sync, telecom 2% markup behavior, and monotonic `greatest(old, calculated)` protection. These triggers must execute normally; the mutation function may not disable them.
8. Apply scoped purchase-control changes using the exact event shape from section 16, with actor from JWT; do not call or weaken the live service-role-only helper.
9. Derive provenance from the post-mutation authoritative state, append the admin audit event, and insert the actor-bound request receipt.
10. Return only after commit; injected exceptions at any stage must roll back every affected table.

### Required mutation cases inside this combined fixture

- create product + preferred HomsCard mapping + SKU control;
- repair an existing product/mapping without changing unrelated preferred mappings;
- disable selected SKU purchase and demote only the affected product(s);
- hide a product without changing otherwise-valid provenance;
- activate/deactivate product without conflating activity, visibility, and purchase-control state;
- reject new/ambiguous/multiple-preferred mappings and invalid supplier readiness;
- preserve `manual_only` and keep missing/uncosted/unsupported-currency records at `review_required`;
- preserve price monotonicity on insert, mapping cost change, and markup update;
- reject a concurrent competing product-code or supplier-SKU uniqueness race cleanly;
- serialize concurrent same-actor/same-request retries, replay identical payload, and reject changed payload;
- reject forged actor, forged provenance, forged supplier readiness, non-admin, and missing JWT;
- assert exact control event columns and actor, one audit and one receipt on success;
- inject failure after product, mapping, each control, provenance, price-trigger side effect, audit, and receipt, then compare full before/after snapshots.

### Isolation and non-interference assertions

The fixture must snapshot and compare unrelated products, mappings, controls, control events, prices, order snapshots, orders, fulfillment, wallets, payment intents, supplier attempts, and dispatch logs. Catalog operations must leave every order/payment/shipping surface unchanged. Existing Free Fire/PUBG products and purchase paths must be included as protected sentinel rows whose values remain byte-for-byte unchanged.

The rehearsal must run in a disposable PostgreSQL database or transaction-local fixture only. Do not query or mutate production rows from the test, do not deploy an RPC, and do not switch Edge Function handlers. A green run proves only that the combined fixture meets its stated model; a later separate schema-diff review is still required before drafting migration SQL against the captured live schema.

### Completion gate

Do not call the RPC implementation-ready until the combined fixture, all legacy focused tests, HomsCard live-cost tests, browser/mobile smoke, Master Engineering Control, Release Safety, and CodeQL all pass on the same head SHA. Record the exact SHA and run IDs. Even then, production migration and handler cutover remain blocked on explicit owner approval.

## 21. HomsCard cost evidence boundary — source review and production blocker

A direct source review of the current production baran-homscard-catalog-sync worker confirms the following sequence:

1. It fetches the HomsCard reseller catalog and requires an HTTP-success response, status === OK, a non-empty data array, and a bounded catalog size.
2. It normalizes the response, hashes product data, and refreshes baran_homscard_catalog_cache in batches.
3. It reads preferred HomsCard mappings and matching local products, then checks the live SKU exists, is available, has a finite positive supplier price, and maps to an eligible local game/telecom product with a positive local price.
4. It updates supplier_products.unit_cost, currency='USD', and updated_at for changed eligible mappings.
5. Only after these writes does it save catalog change events and mark the sync-run row status='success'.

A closer control-flow review found a separate completion-semantics defect: if inserting `baran_homscard_catalog_change_events` fails, the worker sets `changeEventsSaved = false` and logs the error, but does not throw or stop. It continues to update the sync-run row to `status='success'` and returns a successful response with `change_events_saved: false`. Therefore the current `success` status does not mean every required sync stage succeeded. The existing cost-evidence model must not treat that status alone as sufficient.

The disposable cost-evidence fixture now models this case explicitly: a run can have mapping-cost updates staged, but if the change-event stage is unsuccessful it must finish as failed for evidence purposes and create zero verified evidence records. A successful evidence run must explicitly attest that the required change-event stage completed. This is a proposed acceptance contract only; the live worker and production sync-run schema have not been changed.

This ordering exposes an important evidence gap: a mapping cost can be updated before the run is finally marked successful. A later failure while saving change events or finalizing the run can leave a changed supplier_products cost even though the run is not recorded as successful. The current worker is not one atomic transaction across cache, mappings, events, and run status. Therefore supplier_products.unit_cost by itself, updated_at by itself, or a cache row by itself is not a sufficient proof that the cost belongs to a fully completed successful sync run.

### Required trusted-cost contract before any production RPC

- The mutation RPC must not accept unit_cost, currency, supplier readiness, availability, or provenance as trusted values from the browser or Edge Function JSON.
- A trusted server-side evidence record must bind, at minimum: supplier identity, supplier SKU, local product/mapping identity, normalized positive cost, currency, supplier availability, source catalog content hash, source sync-run identity, successful completion timestamp, and evidence creation timestamp.
- The evidence must be tied to a fully validated supplier response and a completed successful sync. A partial/failed run must not produce promotable evidence, even if an earlier stage already updated a mapping.
- The transaction must re-lock and re-check the exact preferred mapping, unique mapping cardinality, active supplier, execution/connection readiness, all three purchase-control scopes, and evidence-to-SKU/product identity. Evidence for one SKU must never authorize another mapping.
- Evidence freshness must be an explicit server-side policy with a bounded maximum age. If evidence is stale, absent, ambiguous, currency-mismatched, or not linked to the selected mapping, the product remains review_required.
- The authoritative order-time supplier cost and FX snapshot must still be copied into immutable fulfillment/order finance records at checkout/finalization. A later catalog sync or evidence refresh must never rewrite historical order cost or realized profit.
- Evidence records should be append-only or versioned, with deterministic source digest and replay protection. Replacing a newer cost must not erase the prior evidence needed to explain an earlier catalog decision.
- Catalog sync remains a cost/cache refresher until this evidence contract is implemented. Do not add a direct provenance promotion to the current worker as a shortcut.

### Required failure and recovery tests

The disposable combined rehearsal must include:
1. supplier response invalid/incomplete: no trusted evidence and no promotion;
2. one or more mapping cost updates succeed, then a later change-event write or run finalization fails: no SKU from that partially completed multi-mapping run receives completed/promotable evidence;
3. successful completed run: one evidence record per unique eligible SKU/mapping with matching digest and source run;
4. stale evidence, absent cache item, available=false, zero/negative/non-finite cost, unsupported currency, duplicate preferred mapping, and mapping/SKU mismatch: fail closed;
5. evidence replay or same run/SKU duplicate: deterministic idempotent result;
6. cost changes after evidence creation: old evidence remains attributable to its source run; new evidence is separately versioned;
7. checkout snapshots the verified cost actually used, and later sync cannot alter the historical order/fulfillment snapshot; the cost-evidence boundary fixture now includes an immutable order-cost snapshot sentinel and proves a later mapping-cost update does not rewrite it.

This is a source-review finding and a future acceptance contract only. No catalog sync worker, mapping cost, catalog cache, database schema, Edge Function, supplier request, purchase path, price, order, wallet, or production state was changed.


## 22. HomsCard catalog-sync stage contract — source review

Reviewed source: `supabase/functions/baran-homscard-catalog-sync/index.ts` at PR head `86e31590cf44fc3938d7109dc5548e71d132affa`. This section records source behavior; it does not change the worker or assert a production evidence ledger exists.

### Observed stage order

1. Validate worker payload and authenticate cron signature or admin JWT/admin status.
2. Insert a `baran_homscard_catalog_sync_runs` row with `status='running'`.
3. Fetch `/reseller/products.php`; require HTTP success, supplier `status='OK'`, non-empty data array, and no more than 10,000 rows.
4. Normalize supplier products and read up to 10,000 existing cache rows for comparison.
5. Upsert normalized cache rows in batches of 100.
6. Mark cached products absent from the returned supplier catalog.
7. Read the HomsCard supplier, preferred USD mappings, and local products; validate each candidate mapping against live SKU availability, positive finite supplier cost, eligible local product, and positive local sale price.
8. Update changed `supplier_products.unit_cost/currency/updated_at` values. These writes happen before change-event persistence.
9. Insert accumulated catalog change events. If this insert fails, the worker logs `HOMSCARD_CHANGE_LOG_FAILED`, sets response-local `changeEventsSaved=false`, but does not throw.
10. Update the run row to `status='success'` and return `success:true`, including response-local `change_events_saved`.

### Consequences for a trusted cost-evidence contract

- A `success` run status is not a sufficient completion proof: event insertion can fail without changing that status to failed.
- `change_events_saved` is currently response-local in this worker; the inspected run update does not persist it. A later reader of the run table cannot reconstruct that stage's success from the run row alone.
- Mapping-cost writes can already have committed before the event insert fails. A current mapping value or `updated_at` is therefore not, by itself, proof that the whole sync completed with all required audit stages.
- A zero-event run is a legitimate possible outcome; the stage contract should record successful evaluation with an explicit zero count rather than interpreting absence of event rows as a failed write.
- The worker's cache, mapping, event, and run-status writes are separate PostgREST operations, not one database transaction. A thrown error after earlier writes can leave partial state; the catch block marks the run failed best-effort, but does not roll back prior cache or mapping writes.
- The source limits the existing-cache comparison to 10,000 rows. The supplier response is also capped at 10,000, but the code does not establish that the existing local cache can never contain more than that. Before relying on removed-product/change-event completeness, either prove and enforce the cache cardinality bound or paginate/read the full relevant cache set.
- `mapped_costs_skipped` is not automatically a failed sync: ineligible/ambiguous mappings are intentionally skipped. Evidence must be per exact mapping and must never infer eligibility for a skipped mapping.

### Required durable stage record before any production evidence promotion

A future separately approved implementation should record server-owned, run-bound attestations for:
- supplier response validation and normalized catalog digest/count;
- cache upsert completion, including expected/committed row counts;
- absent-product reconciliation completion and the exact comparison scope;
- mapping-cost evaluation completion, with per-mapping outcomes (updated, unchanged, skipped with reason) and exact supplier/product/SKU identity;
- change-event persistence completion, including an explicit zero-event success;
- final run completion, timestamps, and terminal outcome.

The attestation must be created/committed by trusted server/database code, not supplied by the browser or inferred from a client response. Cost evidence should be issued only after every required stage is durably complete for the same run and digest. A failed stage must leave the run ineligible even if earlier cache or mapping writes remain. Evidence must bind to the exact mapping identity and cost observed, have a freshness policy, and be immutable; order-time cost snapshots must remain immutable and independent of later catalog refreshes.

### Safe boundary

No worker change, schema change, migration, RPC, grant, or production write was made during this review. The disposable SQL fixture only tests the fail-closed rule for the known event-log failure. It does not yet model every stage above, prove a durable production stage ledger, or make current production mapping costs trustworthy evidence. PR #775 remains Draft/open/unmerged.


## 23. Current HomsCard cost-refresh eligibility is narrower than the CLUB catalog policy

Reviewed:
- `supabase/functions/_shared/homscard-cost-sync-policy.mjs`
- `supabase/functions/_shared/homscard-catalog-contract.mjs`
- `supabase/functions/baran-homscard-catalog-sync/index.ts`

The current catalog-cost refresh helper accepts local products only when category is `game` or `telecom`, and explicitly excludes `JAWAKER_PREMIUM_SILVER` and `JAWAKER_PREMIUM_PLUS`. The worker also selects preferred HomsCard mappings whose currency is USD, and only updates a mapping when the exact supplier SKU exists in the latest catalog, is explicitly `available === true`, has a finite positive supplier price, the local product passes that helper, and local `price_usd` is positive. Wallet mappings are explicitly outside this refresh path.

This is a cost-refresh implementation scope, not the BARAN CLUB automatic catalog policy. Do not silently conclude that every future automatic product category (for example apps) has fresh HomsCard cost evidence merely because the product is eligible for automatic fulfillment. Any category added to the automatic catalog needs its own verified cost-refresh and evidence path before it can earn CLUB points.

The normalizer also permits a supplier row with zero price or unknown availability into the cached catalog representation; those rows are not eligible for cost refresh. Catalog presence is therefore not equivalent to cost eligibility or purchase-route readiness.

No category policy or cost-sync code was changed. Do not broaden this helper or alter the Free Fire/PUBG purchase path as part of this audit. A future scope expansion requires a separate per-category supplier cost and delivery-contract review, followed by isolated tests.



## 24. Read-only live HomsCard cache and latest-run cross-check — 2026-12-20

A read-only production query checked the actual cache and latest sync records after the five-stage disposable fixture passed:

- `baran_homscard_catalog_cache`: 791 total rows, 611 marked present, 180 marked absent.
- Latest recorded cron run: `927d2782-d5f4-4d4e-9f7e-79f8e4afff88`, status `success`, product_count 611, completed at 2026-12-20 18:30:09 UTC.
- The exact latest run has four rows in `baran_homscard_catalog_change_events`.
- The live cache cardinality (791) is currently below the worker's 10,000-row comparison limit. Therefore the known limit is not currently truncating this cache read; it remains a future scale/completeness risk if the cache grows beyond 10,000.
- The sync-run table still does not persist the worker's response-local `change_events_saved` flag or durable stage attestations. The four event rows establish event records exist for this particular run, but do not prove all other sync stages are durably attested or atomic.

This is a read-only point-in-time audit, not a guarantee about future runs. No production rows, schema, worker, mappings, prices, supplier state, or purchase paths were changed.



## 25. Proposed production sync architecture — staged, atomic promotion contract (design only)

The disposable five-stage fixture is not itself a production implementation. Based on the live worker's separate PostgREST writes, response-local event flag, and bounded cache read, the production-safe direction is to separate **supplier fetch/staging** from **authoritative promotion**.

### A. Run identity and source snapshot
- Create a server-owned run record with a UUID, supplier identity, start time, source, and state `staging`.
- Fetch and validate the HomsCard response once. Normalize it deterministically and compute the catalog digest on trusted server code from the complete normalized payload. Persist the exact source digest, row count, and normalization-contract version with the run.
- Enforce supplier response bounds and reject duplicate supplier SKU/product IDs before staging. Never accept a browser-supplied digest, supplier readiness, availability, or cost as authority.
- Every staging row and stage attestation is bound to the same run UUID and digest. A retry with the same run/stage/chunk key and identical digest is idempotent; a conflicting payload for the same key is rejected.

### B. Run-scoped staging, no live financial writes
- Write normalized catalog rows into private run-scoped staging tables in deterministic chunks. Each chunk records expected row count, committed row count, ordinal/range, and content digest.
- Stage the existing-cache comparison scope using database-side pagination or a complete server-side query. Do not rely on a client `limit(10000)` as proof that the full prior cache was read. If a hard maximum is desired, enforce it in the database and fail closed above it.
- Evaluate each preferred HomsCard mapping against the staged catalog and trusted local records. Persist one explicit outcome per exact mapping: `updated_candidate`, `unchanged_candidate`, or `skipped` with a constrained reason. Bind supplier ID, mapping ID, product ID, SKU, old cost, candidate cost, currency, availability, and source digest. Duplicate/ambiguous mappings are quarantined, never silently selected.
- Staging must not update live `products`, `supplier_products`, purchase controls, storefront visibility, orders, fulfillment, wallets, payment intents, or supplier attempts.

### C. Finalization transaction — single promotion boundary
A narrowly scoped database finalizer, called only by the authenticated server worker, must acquire a per-supplier/run lock and validate all of the following before any authoritative writes:
1. Run is still staging, not expired, and its digest/normalization version match every staged chunk.
2. All expected catalog chunks are present exactly once and committed row counts equal expected counts.
3. Full prior-cache comparison scope is proven complete (or a database-enforced bound is satisfied); absent-item reconciliation is based on that exact scope.
4. Mapping evaluation is complete for the full selected preferred-mapping set; every mapping has exactly one explicit outcome and exact mapping/SKU/product identity still matches under row locks.
5. Supplier identity and current readiness plus all relevant route/control checks are revalidated inside the transaction. Staged data cannot authorize a disabled supplier or route.
6. All catalog-change events for the run are prepared, including an explicit successful zero-event result when there are none.
7. No conflicting finalized run or stale mapping version has superseded this run.

Only then, in the same database transaction:
- upsert the authoritative catalog cache and reconcile absent rows;
- apply only validated changed mapping costs, preserving existing price triggers and upward-only customer-price protections;
- insert all change events;
- create immutable per-mapping cost evidence bound to this run/digest and exact mapping/SKU/cost;
- append the successful stage attestations and terminal run record.

If any statement fails, the transaction rolls back all authoritative cache/mapping/event/evidence writes. The run is marked failed in a separate minimal failure-recording operation; staged rows remain non-authoritative and can be expired/cleaned later. A partial staging or failed finalization must never produce promotable evidence.

### D. Append-only evidence and freshness
- Stage attestations, mapping evaluation outcomes, finalization receipts, and cost evidence are append-only (or versioned with immutable history). UPDATE/DELETE must be denied to runtime roles; retention cleanup uses a separately controlled maintenance path with explicit audit.
- Evidence uniqueness must prevent duplicate promotion for the same run + mapping + SKU + digest. Replays return the original result; a different payload under the same idempotency key is rejected.
- Evidence freshness is checked at the point of use and is bounded by an explicit policy. Revalidate mapping identity, preferred status, supplier readiness, SKU and purchase route at checkout; historical order cost/FX snapshots remain immutable.
- A later catalog sync creates a new evidence version; it never rewrites an earlier order snapshot or erases prior evidence needed for audit.

### E. Recovery, observability, and rollout gates
- A worker crash before finalization leaves only staging data; a retry may resume only with the same run/digest and verified chunk receipts.
- A finalization timeout is resolved by reading the immutable finalization receipt, not by blindly replaying writes. If no receipt exists, retry under the same idempotency key and lock.
- Expired staging runs are marked abandoned and cleaned by a separately audited retention task; never promote an abandoned run.
- Emit stage-specific counts and failure reasons without secrets or customer data. Alert on repeated partial runs, stale evidence, cache-scope overflow, duplicate SKU/mapping ambiguity, and finalization conflicts.
- Roll out first in shadow mode: compare staged outcomes with current sync output without changing authoritative tables. Then require owner review of discrepancies, test rollback and retry against a production-shaped clone, and obtain explicit approval before any production schema/worker deployment.

### Explicit exclusions
This architecture does not authorize or implement a migration, new production table/function, grant, worker deployment, price update, catalog mutation, purchase-control change, supplier request, order/wallet/refund operation, or BARAN CLUB activation. It preserves the current live worker and checkout until a separately approved implementation and complete test plan exist.
