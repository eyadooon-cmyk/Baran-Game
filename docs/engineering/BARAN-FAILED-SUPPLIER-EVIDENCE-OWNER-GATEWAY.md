# BARAN failed-supplier evidence — owner read gateway contract

**Status:** design and isolated ACL test only. No production Edge Function, RPC, migration, grant, or evidence storage has been implemented by this document.

## Finding

The initial isolated ACL test treated `request.jwt.claim.app_role = 'owner'` as an owner credential. That is not the established BARAN authorization pattern and the test only set the claim manually. It therefore did not prove that the caller was the real store owner.

Production code uses a stronger server-side pattern:

1. Extract the bearer token from the incoming request.
2. Validate it with Supabase Auth `auth.getUser(token)`.
3. Compare the returned immutable user ID to the established `OWNER_ID` constant:
   `7c6f69ed-7786-43ce-b340-78c4c1f9a4d7`.
4. Only after that comparison, call the narrow read RPC through the server-side service-role client.
5. Never accept an owner ID, role, `app_role`, `sub`, or authorization decision from the request body or caller-controlled user metadata.

Relevant existing implementation: `supabase/functions/baran-owner-wallet/index.ts` validates the bearer token with `auth.getUser(token)` and compares `user.id` with `OWNER_ID`. The general admin gateway in `supabase/functions/baran-admin/index.ts` validates the user and then checks `admin_is_user(user.id)`; that establishes administrator membership, not owner status.

## Database boundary

The evidence read function is callable only by `service_role`. Authenticated and anonymous clients receive no execute grant and have no direct table access. The function additionally accepts an actor ID supplied by the trusted Edge Function and permits only the fixed owner ID. The RPC must not inspect `request.jwt.claim.app_role` or `request.jwt.claim.sub` to decide owner status.

The actor argument is not independently authenticated by PostgreSQL: the service-role gateway is the trust boundary. Consequently, the future Edge Function must derive it exclusively from the result of `auth.getUser(token)`, perform the exact owner comparison before the RPC call, and never forward a client-supplied actor ID. The RPC must remain inaccessible to browser clients.

## What the isolated SQL test proves — and does not prove

The disposable PostgreSQL ACL test now verifies:

- authenticated direct RPC execution is denied even when synthetic `app_role=owner` and `sub=OWNER_ID` values are set;
- authenticated and anonymous roles cannot read the evidence tables directly;
- only the service-role execution path can call the narrow read function;
- the read function rejects a non-owner actor ID and records an append-only audit row, including empty reads;
- service_role cannot directly select, update, or delete evidence rows.

It does **not** prove the future Edge Function's bearer-token validation or that the Edge Function passes only the Auth-verified user ID. That requires a separate Edge Function contract test and code review once an owner-only evidence gateway is actually implemented.

## Release blockers

- Do not create a production evidence read endpoint until the Edge Function performs the exact Auth verification and owner-ID comparison above.
- When an evidence-specific Edge Function is implemented, add runtime handler tests proving invalid/expired tokens, non-owner admins, and customer tokens are rejected before its evidence RPC is called; prove only the authenticated owner causes one RPC call with the Auth-returned user ID.
- Keep the RPC private to service_role and preserve the narrow allowlisted projection and append-only read audit.
- Do not expose raw provider payloads, player/delivery identifiers, API credentials, or unrestricted evidence tables.
- No production rollout is authorized by this contract.
