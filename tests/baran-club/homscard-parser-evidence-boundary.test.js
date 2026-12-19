import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseHomsCardCheck } from "../../supabase/functions/_shared/homscard-validation.mjs";
import { dispatchHomsCardOrder } from "../../supabase/functions/_shared/homscard-dispatch.mjs";

const uuid = "123e4567-e89b-12d3-a456-426614174000";

test("real HomsCard parser keeps cancelled status fail-closed but does not expose a recovery receipt", () => {
  const result = parseHomsCardCheck({
    status: "OK",
    data: [{
      order_uuid: uuid,
      order_id: "HC-CANCELLED-123",
      status: "cancelled",
      price: "7.25000000",
      quantity: 1,
    }],
  }, uuid);

  assert.equal(result.kind, "failed");
  assert.equal(result.supplierOrderId, "HC-CANCELLED-123");
  assert.equal(typeof result.reason, "string");
  assert.equal(Object.hasOwn(result, "totalCost"), false);
  assert.equal(Object.hasOwn(result, "providerPrice"), false);
  assert.equal(Object.hasOwn(result, "status"), false);
});

test("real dispatch sends immediate rejection to the existing customer-failure callback without a supplier receipt", async () => {
  const received = [];
  const result = await dispatchHomsCardOrder({
    created: {},
    orderId: "synthetic-order",
    supplierSku: "123",
    supplierUuid: uuid,
    quantity: 1,
    playerId: "synthetic-player",
    requestSupplier: async () => ({
      http_status: 200,
      payload: { status: "ERROR", error: { code: 114, message: "returned" } },
    }),
    settleOrder: async () => { throw new Error("unexpected settle"); },
    finalizeUnknown: async () => { throw new Error("unexpected unknown"); },
    finalizeRejected: async (...args) => { received.push(args); },
    normalizeCreate: () => null,
    isConfirmedRejection: (code) => Number(code) === 114,
    logger: () => {},
  });

  assert.equal(result.status, "rejected");
  assert.equal(result.supplier_error_code, 114);
  assert.equal(received.length, 1);
  assert.equal(received[0][0], 114);
  assert.equal(typeof received[0][1], "string");
  assert.equal(received[0].length, 2);
});

test("production transport wrapper currently returns parsed payload, not a retained response envelope", async () => {
  const gateway = await readFile(
    new URL("../../supabase/functions/baran-order-gateway/index.ts", import.meta.url),
    "utf8",
  );
  assert.match(gateway, /response\.text\(\)/);
  assert.match(gateway, /JSON\.parse\(raw\)/);
  assert.match(gateway, /return \{ http_status: response\.status, payload \};/);
});
