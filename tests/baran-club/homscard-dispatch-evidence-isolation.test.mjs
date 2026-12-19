import test from "node:test";
import assert from "node:assert/strict";
import { dispatchHomsCardOrder } from "../../supabase/functions/_shared/homscard-dispatch.mjs";

const base = {
  created: { duplicate: false },
  orderId: "10000000-0000-4000-8000-000000000001",
  supplierSku: "SKU-110",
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
    product_id: 0,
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
