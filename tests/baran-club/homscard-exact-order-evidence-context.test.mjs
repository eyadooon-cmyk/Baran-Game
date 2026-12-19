import test from "node:test";
import assert from "node:assert/strict";
import { buildHomsCardEvidenceCandidateInput } from "../../supabase/functions/_shared/homscard-exact-order-evidence-context.mjs";

const orderId = "11111111-1111-4111-8111-111111111111";
const supplierId = "22222222-2222-4222-8222-222222222222";
const supplierUuid = "33333333-3333-4333-8333-333333333333";

function adminFor(result, seen) {
  return {
    from(table) {
      seen.table = table;
      return {
        select(columns) {
          seen.columns = columns;
          return {
            eq(column, value) {
              seen.filter = [column, value];
              return { maybeSingle: async () => result };
            },
          };
        },
      };
    },
  };
}

const event = {
  method: "GET",
  path: "/check.php?uuid=1&orders=provider-id",
  http_status: 200,
  response_bytes: new TextEncoder().encode('{"status":"pending"}'),
  response_content_type: "application/json",
  response_received_at: "2026-12-19T18:00:00.000Z",
};

test("reads only exact order fulfillment identity and builds pipeline input", async () => {
  const seen = {};
  const result = await buildHomsCardEvidenceCandidateInput({
    admin: adminFor({ data: { supplier_id: supplierId, supplier_order_uuid: supplierUuid }, error: null }, seen),
    orderId,
    supplierUuid,
    event,
    apiToken: "test-token",
    hmacSecret: "test-hmac",
  });

  assert.equal(result.ok, true);
  assert.equal(seen.table, "order_fulfillment");
  assert.equal(seen.columns, "supplier_id,supplier_order_uuid");
  assert.deepEqual(seen.filter, ["order_id", orderId]);
  assert.equal(result.input.supplierId, supplierId);
  assert.equal(result.input.supplierUuid, supplierUuid);
  assert.equal(result.input.requestMethod, "GET");
  assert.equal(result.input.requestPath, event.path);
  assert.equal(result.input.transportResponse.http_status, 200);
  assert.notStrictEqual(result.input.transportResponse.response_bytes, event.response_bytes);
  assert.equal(result.input.apiToken, "test-token");
});

test("fails closed when the exact order row is missing", async () => {
  const result = await buildHomsCardEvidenceCandidateInput({
    admin: adminFor({ data: null, error: null }, {}),
    orderId, supplierUuid, event, apiToken: "token",
  });
  assert.deepEqual(result, { ok: false, reason: "identity_lookup_failed" });
});

test("fails closed when the stored supplier UUID differs from this request", async () => {
  const result = await buildHomsCardEvidenceCandidateInput({
    admin: adminFor({ data: { supplier_id: supplierId, supplier_order_uuid: "44444444-4444-4444-8444-444444444444" }, error: null }, {}),
    orderId, supplierUuid, event, apiToken: "token",
  });
  assert.deepEqual(result, { ok: false, reason: "order_fulfillment_identity_mismatch" });
});

test("fails closed on duplicate/missing fulfillment row errors and never falls back to latest", async () => {
  const result = await buildHomsCardEvidenceCandidateInput({
    admin: adminFor({ data: null, error: { code: "PGRST116" } }, {}),
    orderId, supplierUuid, event, apiToken: "token",
  });
  assert.deepEqual(result, { ok: false, reason: "identity_lookup_failed" });
});

test("rejects unsupported transport routes before producing candidate input", async () => {
  const seen = {};
  const badEvent = { ...event, path: "/products.php", method: "GET" };
  const result = await buildHomsCardEvidenceCandidateInput({
    admin: adminFor({ data: { supplier_id: supplierId, supplier_order_uuid: supplierUuid }, error: null }, seen),
    orderId, supplierUuid, event: badEvent, apiToken: "token",
  });
  assert.deepEqual(result, { ok: false, reason: "unsupported_transport_event" });
});

import { dispatchAndCaptureHomsCardEvidence } from "../../supabase/functions/_shared/homscard-dispatch-evidence-orchestrator.mjs";
import { prepareHomsCardEvidencePersistenceCandidate } from "../../supabase/functions/_shared/homscard-evidence-pipeline.mjs";

const attemptId = "55555555-5555-4555-8555-555555555555";

function fullAdmin({ fulfillment = { supplier_id: supplierId, supplier_order_uuid: supplierUuid }, attempts = [{
  attempt_id: attemptId, order_id: orderId, supplier_id: supplierId, supplier_order_uuid: supplierUuid,
}] } = {}) {
  return {
    from(table) {
      assert.equal(table, "order_fulfillment");
      return {
        select(columns) {
          assert.equal(columns, "supplier_id,supplier_order_uuid");
          return {
            eq(column, value) {
              assert.equal(column, "order_id");
              assert.equal(value, orderId);
              return { maybeSingle: async () => ({ data: fulfillment, error: null }) };
            },
          };
        },
      };
    },
    rpc: async (name, args) => {
      assert.equal(name, "baran_resolve_homscard_attempt_identity");
      assert.deepEqual(args, {
        p_order_id: orderId, p_supplier_id: supplierId, p_supplier_uuid: supplierUuid,
      });
      return { data: attempts, error: null };
    },
  };
}

test("end-to-end isolated orchestration builds candidate from exact order row and exact attempt", async () => {
  const admin = fullAdmin();
  const inserted = [];
  const dispatchResult = { ok: true, orderId };
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => ({
      http_status: 200,
      payload: { status: "OK", data: [{ order_uuid: supplierUuid, status: "cancelled" }] },
      json_parse_ok: true,
      raw_length: 80,
      response_bytes: new TextEncoder().encode(JSON.stringify({
        status: "OK", data: [{ order_uuid: supplierUuid, status: "cancelled" }],
      })),
      response_content_type: "application/json",
      response_received_at: "2026-12-19T18:00:00.000Z",
    }),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?uuid=1&orders=" + supplierUuid, "GET");
      return dispatchResult;
    },
    buildCandidateInput: (dispatch, event) => buildHomsCardEvidenceCandidateInput({
      admin,
      orderId: dispatch.orderId,
      supplierUuid,
      event,
      apiToken: "test-api-token",
    }),
    prepareCandidate: prepareHomsCardEvidencePersistenceCandidate,
    insertEvidence: async row => inserted.push(row),
  });

  assert.strictEqual(result, dispatchResult);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].order_id, orderId);
  assert.equal(inserted[0].supplier_id, supplierId);
  assert.equal(inserted[0].supplier_attempt_id, attemptId);
  assert.equal(inserted[0].provider_status, "cancelled");
  assert.equal(inserted[0].request_method, "GET");
  assert.equal(inserted[0].request_path, "/check.php");
});

test("end-to-end orchestration refuses wrong fulfillment UUID and performs no insert", async () => {
  const admin = fullAdmin({
    fulfillment: {
      supplier_id: supplierId,
      supplier_order_uuid: "66666666-6666-4666-8666-666666666666",
    },
  });
  const inserted = [];
  await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => ({
      http_status: 200,
      response_bytes: new TextEncoder().encode('{"status":"OK","data":[]}'),
      response_content_type: "application/json",
      response_received_at: "2026-12-19T18:00:00.000Z",
    }),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?orders=" + supplierUuid, "GET");
      return { ok: true, orderId };
    },
    buildCandidateInput: (dispatch, event) => buildHomsCardEvidenceCandidateInput({
      admin, orderId: dispatch.orderId, supplierUuid, event, apiToken: "test-api-token",
    }),
    prepareCandidate: prepareHomsCardEvidencePersistenceCandidate,
    insertEvidence: async row => inserted.push(row),
  });
  assert.equal(inserted.length, 0);
});

test("end-to-end orchestration refuses missing or ambiguous attempt and performs no insert", async () => {
  for (const attempts of [[], [
    { attempt_id: attemptId, order_id: orderId, supplier_id: supplierId, supplier_order_uuid: supplierUuid },
    { attempt_id: "77777777-7777-4777-8777-777777777777", order_id: orderId, supplier_id: supplierId, supplier_order_uuid: supplierUuid },
  ]]) {
    const admin = fullAdmin({ attempts });
    const inserted = [];
    await dispatchAndCaptureHomsCardEvidence({
      requestSupplier: async () => ({
        http_status: 200,
        response_bytes: new TextEncoder().encode('{"status":"OK","data":[]}'),
        response_content_type: "application/json",
        response_received_at: "2026-12-19T18:00:00.000Z",
      }),
      dispatch: async ({ requestSupplier }) => {
        await requestSupplier("/check.php?orders=" + supplierUuid, "GET");
        return { ok: true, orderId };
      },
      buildCandidateInput: (dispatch, event) => buildHomsCardEvidenceCandidateInput({
        admin, orderId: dispatch.orderId, supplierUuid, event, apiToken: "test-api-token",
      }),
      prepareCandidate: prepareHomsCardEvidencePersistenceCandidate,
      insertEvidence: async row => inserted.push(row),
    });
    assert.equal(inserted.length, 0);
  }
});


import { insertHomsCardEvidenceViaRpc } from "../../supabase/functions/_shared/homscard-evidence-rpc-writer.mjs";

test("full isolated dispatch-to-RPC path persists only the sanitized exact-attempt candidate", async () => {
  const admin = fullAdmin();
  const rpcCalls = [];
  const resolverRpc = admin.rpc;
  admin.rpc = async (name, args) => {
    if (name === "baran_resolve_homscard_attempt_identity") {
      return resolverRpc(name, args);
    }
    if (name === "baran_homscard_evidence_ingest") {
      rpcCalls.push({ name, args });
      return { data: "inserted", error: null };
    }
    throw new Error("unexpected RPC");
  };

  const dispatchResult = { ok: true, orderId };
  let supplierCalls = 0;
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => {
      supplierCalls += 1;
      return {
        http_status: 200,
        payload: { status: "OK", data: [{ order_uuid: supplierUuid, status: "cancelled" }] },
        json_parse_ok: true,
        raw_length: 80,
        response_bytes: new TextEncoder().encode(JSON.stringify({
          status: "OK", data: [{ order_uuid: supplierUuid, status: "cancelled" }],
        })),
        response_content_type: "application/json",
        response_received_at: "2026-12-19T18:00:00.000Z",
      };
    },
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?uuid=1&orders=" + supplierUuid, "GET");
      return dispatchResult;
    },
    buildCandidateInput: (dispatch, event) => buildHomsCardEvidenceCandidateInput({
      admin, orderId: dispatch.orderId, supplierUuid, event, apiToken: "test-api-token",
    }),
    prepareCandidate: prepareHomsCardEvidencePersistenceCandidate,
    insertEvidence: row => insertHomsCardEvidenceViaRpc(admin, row),
  });

  assert.strictEqual(result, dispatchResult);
  assert.equal(supplierCalls, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "baran_homscard_evidence_ingest");
  const row = rpcCalls[0].args.p_candidate;
  assert.equal(row.order_id, orderId);
  assert.equal(row.supplier_id, supplierId);
  assert.equal(row.supplier_attempt_id, attemptId);
  assert.equal(row.provider_order_uuid, supplierUuid);
  assert.equal(row.supplier, "homscard");
  assert.equal(row.request_method, "GET");
  assert.equal(row.request_path, "/check.php");
  assert.equal(row.provider_status, "cancelled");
  assert.equal(typeof row.response_sha256, "string");
  assert.equal(Object.hasOwn(row, "response_bytes"), false);
  assert.equal(Object.hasOwn(row, "apiToken"), false);
  assert.equal(Object.hasOwn(row, "player_id"), false);
});

test("evidence RPC failure is swallowed and cannot change dispatch or retry supplier", async () => {
  const admin = fullAdmin();
  const resolverRpc = admin.rpc;
  let supplierCalls = 0;
  let evidenceCalls = 0;
  admin.rpc = async (name, args) => {
    if (name === "baran_resolve_homscard_attempt_identity") return resolverRpc(name, args);
    if (name === "baran_homscard_evidence_ingest") {
      evidenceCalls += 1;
      return { data: null, error: { message: "sensitive database failure" } };
    }
    throw new Error("unexpected RPC");
  };

  const dispatchResult = { ok: true, orderId };
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => {
      supplierCalls += 1;
      return {
        http_status: 200,
        response_bytes: new TextEncoder().encode('{"status":"OK","data":[]}'),
        response_content_type: "application/json",
        response_received_at: "2026-12-19T18:00:00.000Z",
      };
    },
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?orders=" + supplierUuid, "GET");
      return dispatchResult;
    },
    buildCandidateInput: (dispatch, event) => buildHomsCardEvidenceCandidateInput({
      admin, orderId: dispatch.orderId, supplierUuid, event, apiToken: "test-api-token",
    }),
    prepareCandidate: prepareHomsCardEvidencePersistenceCandidate,
    insertEvidence: row => insertHomsCardEvidenceViaRpc(admin, row),
  });

  assert.strictEqual(result, dispatchResult);
  assert.equal(supplierCalls, 1);
  assert.equal(evidenceCalls, 1);
});
