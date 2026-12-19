import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../prototypes/baran-club/owner-evidence-gateway/edge-function/index.ts", import.meta.url),
  "utf8",
);
const rpcSql = readFileSync(
  new URL("../../prototypes/baran-club/sql/009_owner_evidence_owner_jwt_hardening_test_only.sql", import.meta.url),
  "utf8",
);

function indexOfOrFail(needle) {
  const index = source.indexOf(needle);
  assert.notEqual(index, -1, "missing Edge Function contract: " + needle);
  return index;
}

test("test Edge Function validates Supabase Auth before exact owner authorization and RPC", () => {
  const getUser = indexOfOrFail("userClient.auth.getUser(token)");
  const ownerCheck = indexOfOrFail("if (user.id !== OWNER_ID)");
  const rpcCall = indexOfOrFail('userClient.rpc("baran_owner_evidence_read_gateway"');
  assert.ok(getUser < ownerCheck);
  assert.ok(ownerCheck < rpcCall);
  assert.match(source, /const OWNER_ID = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"/);
  assert.match(source, /p_actor_id: user\.id/);
});

test("browser input cannot supply actor, role, or request ID", () => {
  assert.match(source, /new Set\(\["case_reference", "order_id"\]\)/);
  assert.match(source, /const requestId = crypto\.randomUUID\(\)/);
  assert.doesNotMatch(source, /p_actor_id:\s*parsed\.body/);
  assert.doesNotMatch(source, /p_request_id:\s*parsed\.body/);
  assert.doesNotMatch(source, /parsed\.body\.actor_id|parsed\.body\.role|parsed\.body\.request_id/);
});

test("Edge Function calls one read-only RPC and has no financial or supplier actions", () => {
  assert.match(source, /userClient\.rpc\("baran_owner_evidence_read_gateway"/);
  assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY|serviceRoleJwt|adminClient/);
  assert.doesNotMatch(source, /rpc\("(?:baran_owner_wallet_gateway|baran_supplier_finalize_order|baran_supplier_dispatch_order|redeem_loyalty_coupon)"/);
  assert.doesNotMatch(source, /fetch\([^)]*homscard|SUPPLIER_API|HOMSCARD_API/);
  assert.doesNotMatch(source, /wallet|balance|settlement|points|coupon/i);
});

test("responses require a committed audit and bounded allowlisted projection", () => {
  assert.match(source, /const MAX_EVENTS = 25/);
  assert.match(source, /rpcData\.audit_persisted !== true/);
  assert.match(source, /rpcData\.events\.length > MAX_EVENTS/);
  assert.match(source, /rpcData\.outcome === "rate_limited"/);
  assert.match(source, /rpcData\.outcome === "failed"/);
  assert.match(source, /function projectEvent/);
  assert.match(source, /request_path/);
  assert.match(source, /credential_key_fingerprint/);
  assert.match(source, /request_body_fingerprint/);
  assert.match(source, /request_hmac_key_fingerprint/);
  assert.match(source, /response_signature_status/);
  assert.match(source, /provider_event_id/);
  assert.match(source, /provider_order_uuid/);
  assert.match(source, /provider_error_code/);
  assert.match(source, /provider_error_message_redacted/);
  assert.match(source, /Provider error text is not accepted/);
  assert.match(source, /provider_created_at/);
  const projectionStart = source.indexOf("function projectEvent");
  const projectionEnd = source.indexOf("\nDeno.serve", projectionStart);
  const projection = source.slice(projectionStart, projectionEnd);
  assert.doesNotMatch(projection, /raw_response|player_id|serviceRoleJwt|SUPABASE_SERVICE_ROLE_KEY/i);
  assert.doesNotMatch(source, /raw_response|player_id/i);
  assert.match(source, /Cache-Control/);
});

test("test deployment is designed for verified JWT and only the isolated test preview origin", () => {
  assert.match(source, /const ALLOWED_ORIGINS = new Set\(\[/);
  assert.match(source, /https:\/\/baran-club-refund-evidence-v\.baran-game\.pages\.dev/);
  assert.match(source, /https:\/\/baran-club-owner-evidence-ma\.baran-game\.pages\.dev/);
  assert.doesNotMatch(source, /https:\/\/baran-game\.pages\.dev/);
  assert.match(source, /https:\/\/baran-club-refund-evidence-v\.baran-game\.pages\.dev/);
  assert.match(source, /ALLOWED_ORIGINS\.has\(origin\)/);
  assert.match(source, /Origin not allowed/);
  assert.match(source, /Access-Control-Allow-Methods", "POST, OPTIONS"/);
  assert.match(source, /crypto\.randomUUID\(\)/);
});

test("database RPC is bound to the exact authenticated owner JWT and not service_role", () => {
  assert.match(rpcSql, /v_jwt_role IS DISTINCT FROM 'authenticated'/);
  assert.match(rpcSql, /v_jwt_sub IS DISTINCT FROM v_owner::text/);
  assert.ok(rpcSql.includes("REVOKE ALL ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)"));
  assert.ok(rpcSql.includes("FROM PUBLIC, anon, authenticated, service_role"));
  assert.ok(rpcSql.includes("GRANT EXECUTE ON FUNCTION public.baran_owner_evidence_read_gateway(uuid,text,uuid,uuid)"));
  assert.ok(rpcSql.includes("TO authenticated"));
  assert.match(rpcSql, /'provider_error_message_redacted', NULL/);
  assert.doesNotMatch(rpcSql, /'provider_error_message_redacted', e\\.provider_error_message_redacted/);
});
