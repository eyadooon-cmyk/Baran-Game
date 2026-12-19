# HomsCard exact attempt identity resolver — isolated candidate

## Purpose
Provide a narrowly scoped, read-only lookup for duplicate-order evidence correlation. It matches the exact BARAN order ID, HomsCard supplier ID, and HomsCard supplier order UUID against `private.baran_supplier_order_attempts`.

## Fail-closed behavior
- Exactly one matching row: return its attempt ID and the three matched identifiers.
- Zero rows: return no identity.
- More than one row: return no identity.
- RPC errors or any returned identity mismatch: caller rejects the binding.
- Only the `service_role` JWT may execute the SQL function.

## Safety boundary
The SQL function is `STABLE`, uses `SECURITY INVOKER` with a pinned empty `search_path`, and performs SELECT only. `service_role` receives column-scoped SELECT on only `id`, `order_id`, `supplier_id`, and `supplier_order_uuid`; function execution is revoked from PUBLIC, anon, and authenticated. It has no writes, locks, network calls, supplier calls, evidence persistence, classification, settlement, wallet/refund, or dispatch behavior.

This PR adds a candidate SQL file and offline tests only. It does not deploy the function, alter production schema, wire the resolver into the live gateway, or change any order path. Deployment and runtime integration require separate review and explicit approval.
