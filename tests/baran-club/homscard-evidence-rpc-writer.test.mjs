import test from "node:test";
import assert from "node:assert/strict";
import { insertHomsCardEvidenceViaRpc } from "../../supabase/functions/_shared/homscard-evidence-rpc-writer.mjs";

const candidate = Object.freeze({
  order_id: "11111111-1111-4111-8111-111111111111",
  supplier_id: "22222222-2222-4222-8222-222222222222",
  supplier_attempt_id: "33333333-3333-4333-8333-333333333333",
  supplier: "homscard",
  provider_order_uuid: "44444444-4444-4444-8444-444444444444",
  provider_status: "cancelled",
  response_sha256: "\\x" + "a".repeat(64),
});

test("calls only the narrow evidence RPC with the exact sanitized candidate", async () => {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: "inserted", error: null };
    },
  };
  const result = await insertHomsCardEvidenceViaRpc(admin, candidate);
  assert.deepEqual(result, { ok: true, outcome: "inserted" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "baran_homscard_evidence_ingest");
  assert.deepEqual(calls[0].args, { p_candidate: candidate });
});

test("treats replay as successful duplicate without issuing a second write", async () => {
  let calls = 0;
  const result = await insertHomsCardEvidenceViaRpc({
    rpc: async () => { calls += 1; return { data: "duplicate", error: null }; },
  }, candidate);
  assert.deepEqual(result, { ok: true, outcome: "duplicate" });
  assert.equal(calls, 1);
});

test("fails closed for missing RPC client or malformed candidate", async () => {
  assert.deepEqual(
    await insertHomsCardEvidenceViaRpc(null, candidate),
    { ok: false, reason: "invalid_rpc_input" },
  );
  assert.deepEqual(
    await insertHomsCardEvidenceViaRpc({ rpc() {} }, null),
    { ok: false, reason: "invalid_rpc_input" },
  );
});

test("does not expose raw database errors or candidate data", async () => {
  const result = await insertHomsCardEvidenceViaRpc({
    rpc: async () => ({ data: null, error: { message: "sensitive database detail" } }),
  }, candidate);
  assert.deepEqual(result, { ok: false, reason: "ingest_rpc_failed" });
  assert.doesNotMatch(JSON.stringify(result), /sensitive database detail|11111111/);
});

test("rejects unexpected RPC payloads and thrown client errors safely", async () => {
  assert.deepEqual(
    await insertHomsCardEvidenceViaRpc({ rpc: async () => ({ data: { inserted: true }, error: null }) }, candidate),
    { ok: false, reason: "unexpected_ingest_rpc_result" },
  );
  assert.deepEqual(
    await insertHomsCardEvidenceViaRpc({ rpc: async () => { throw new Error("secret"); } }, candidate),
    { ok: false, reason: "ingest_rpc_failed" },
  );
});

test("never uses direct table insert APIs", async () => {
  const admin = {
    from() { throw new Error("direct table access is forbidden"); },
    rpc: async () => ({ data: "inserted", error: null }),
  };
  assert.deepEqual(await insertHomsCardEvidenceViaRpc(admin, candidate), { ok: true, outcome: "inserted" });
});
