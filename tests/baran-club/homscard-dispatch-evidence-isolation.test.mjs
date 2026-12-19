import test from "node:test";
import assert from "node:assert/strict";
import { dispatchHomsCardOrder } from "../../supabase/functions/_shared/homscard-dispatch.mjs";
import { withHomsCardEvidenceObservation } from "../../supabase/functions/_shared/homscard-evidence-observation-seam.mjs";

const base = {
  created: { duplicate: false },
  orderId: "10000000-0000-4000-8000-000000000001",
  supplierSku: "110",
  supplierUuid: "20000000-0000-4000-8000-000000000002",
  quantity: 1,
  playerId: "PLAYER-123",
  normalizeCreate: payload => payload.data,
  isConfirmedRejection: code => [100, 103, 109, 110, 112, 113, 114].includes(code),
  logger: () => {},
};

test("optional transport evidence fields do not change the confirmed create dispatch contract", async () => {
  const calls = [];
  const settled = [];
  const result = await dispatchHomsCardOrder({
    ...base,
    requestSupplier: async (path, method, data) => {
      calls.push({ path, method, data });
      return {
        http_status: 200,
        payload: { status: "OK", data: { order_uuid: base.supplierUuid, status: "pending" } },
        response_bytes: new Uint8Array([0x7b, 0x7d]),
        response_content_type: "application/json",
        response_received_at: "2026-12-19T18:00:00.000Z",
      };
    },
    settleOrder: async payload => {
      settled.push(payload);
      return { status: "awaiting_supplier" };
    },
    finalizeUnknown: async () => assert.fail("unexpected unknown finalization"),
    finalizeRejected: async () => assert.fail("unexpected rejection finalization"),
  });

  assert.deepEqual(calls.map(call => [call.method, call.path]), [["POST", "/order.php"]]);
  assert.deepEqual(calls[0].data, {
    product_id: 110,
    order_uuid: base.supplierUuid,
    qty: 1,
    player_id: base.playerId,
  });
  assert.equal(settled.length, 1);
  assert.deepEqual(result, { status: "awaiting_supplier" });
});

test("uncertain create performs one same-UUID check and never resends order.php", async () => {
  const calls = [];
  const settled = [];
  const result = await dispatchHomsCardOrder({
    ...base,
    requestSupplier: async (path, method, data) => {
      calls.push({ path, method, data });
      if (method === "POST") {
        return {
          http_status: 500,
          payload: { status: "ERROR", error: { code: 500 } },
          response_bytes: new Uint8Array([0x7b, 0x7d]),
        };
      }
      return {
        http_status: 200,
        payload: { status: "OK", data: [{ order_uuid: base.supplierUuid, status: "pending" }] },
        response_bytes: new Uint8Array([0x7b, 0x7d]),
      };
    },
    settleOrder: async payload => {
      settled.push(payload);
      return { status: "awaiting_supplier", checked: true };
    },
    finalizeUnknown: async () => assert.fail("check result should settle"),
    finalizeRejected: async () => assert.fail("unexpected rejection finalization"),
  });

  assert.deepEqual(calls.map(call => [call.method, call.path]), [
    ["POST", "/order.php"],
    ["GET", "/check.php?uuid=1&orders=" + encodeURIComponent(base.supplierUuid)],
  ]);
  assert.equal(settled.length, 1);
  assert.deepEqual(result, { status: "awaiting_supplier", checked: true });
});

test("duplicate create checks the existing UUID only and does not send order.php", async () => {
  const calls = [];
  const result = await dispatchHomsCardOrder({
    ...base,
    created: { duplicate: true },
    requestSupplier: async (path, method, data) => {
      calls.push({ path, method, data });
      return {
        http_status: 200,
        payload: { status: "OK", data: [{ order_uuid: base.supplierUuid, status: "pending" }] },
        response_bytes: new Uint8Array([0x7b, 0x7d]),
      };
    },
    settleOrder: async () => ({ status: "awaiting_supplier", checked: true }),
    finalizeUnknown: async () => assert.fail("unexpected unknown finalization"),
    finalizeRejected: async () => assert.fail("unexpected rejection finalization"),
  });

  assert.deepEqual(calls.map(call => [call.method, call.path]), [
    ["GET", "/check.php?uuid=1&orders=" + encodeURIComponent(base.supplierUuid)],
  ]);
  assert.deepEqual(result, { duplicate: true, status: "awaiting_supplier", checked: true });
});


test("uncertain create captures the exact POST and follow-up GET responses without changing dispatch result", async () => {
  const events = [];
  const responses = [
    {
      http_status: 503,
      payload: { status: "ERROR", error: { code: 500 } },
      response_bytes: new Uint8Array([0x7b, 0x22, 0x70, 0x22, 0x3a, 0x31, 0x7d]),
    },
    {
      http_status: 200,
      payload: { status: "OK", data: [{ order_uuid: base.supplierUuid, status: "pending" }] },
      response_bytes: new Uint8Array([0x5b, 0x5d]),
    },
  ];
  const postResponseBytes = responses[0].response_bytes;
  const supplier = async () => responses.shift();
  const requestSupplier = withHomsCardEvidenceObservation(supplier, event => events.push(event));
  const result = await dispatchHomsCardOrder({
    ...base,
    requestSupplier,
    settleOrder: async () => ({ status: "awaiting_supplier", checked: true }),
    finalizeUnknown: async () => assert.fail("check result should settle"),
    finalizeRejected: async () => assert.fail("unexpected rejection finalization"),
  });

  assert.deepEqual(events.map(({ method, path }) => [method, path]), [
    ["POST", "/order.php"],
    ["GET", "/check.php?uuid=1&orders=" + encodeURIComponent(base.supplierUuid)],
  ]);
  assert.deepEqual(events.map(event => event.response.http_status), [503, 200]);
  assert.notStrictEqual(events[0].response.response_bytes, postResponseBytes);
  assert.deepEqual(events[0].response.response_bytes, postResponseBytes);
  assert.deepEqual(result, { status: "awaiting_supplier", checked: true });
});

test("duplicate dispatch observation captures only the existing-UUID GET", async () => {
  const events = [];
  const response = {
    http_status: 200,
    payload: { status: "OK", data: [{ order_uuid: base.supplierUuid, status: "pending" }] },
    response_bytes: new Uint8Array([0x5b, 0x5d]),
  };
  const requestSupplier = withHomsCardEvidenceObservation(
    async () => response,
    event => events.push(event),
  );
  const result = await dispatchHomsCardOrder({
    ...base,
    created: { duplicate: true },
    requestSupplier,
    settleOrder: async () => ({ status: "awaiting_supplier", checked: true }),
    finalizeUnknown: async () => assert.fail("unexpected unknown finalization"),
    finalizeRejected: async () => assert.fail("unexpected rejection finalization"),
  });

  assert.deepEqual(events.map(({ method, path }) => [method, path]), [
    ["GET", "/check.php?uuid=1&orders=" + encodeURIComponent(base.supplierUuid)],
  ]);
  assert.notStrictEqual(events[0].response, response);
  assert.deepEqual(events[0].response, response);
  assert.deepEqual(result, { duplicate: true, status: "awaiting_supplier", checked: true });
});
