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
