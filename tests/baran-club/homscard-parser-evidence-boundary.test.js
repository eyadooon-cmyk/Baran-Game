import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseHomsCardCheck, normalizeHomsCardCreate } from "../../supabase/functions/_shared/homscard-validation.mjs";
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
      payload: { status: "ERROR", error: { code: 114, message: "returned" }, data: { order_id: "HC-REJECT-114", price: "7.25", currency: "USD" } },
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


test("real HomsCard parser rejects pending, missing UUID, mismatched UUID, and duplicate UUID rows as recovery evidence", () => {
  const pending = parseHomsCardCheck({
    status: "OK",
    data: [{ order_uuid: uuid, order_id: "HC-PENDING-1", status: "pending", price: "7.25" }],
  }, uuid);
  assert.equal(pending.kind, "pending");
  assert.equal(Object.hasOwn(pending, "totalCost"), false);

  const missingUuid = parseHomsCardCheck({
    status: "OK",
    data: [{ order_id: "HC-CANCELLED-2", status: "cancelled", price: "7.25" }],
  }, uuid);
  assert.equal(missingUuid.kind, "unknown");

  const mismatch = parseHomsCardCheck({
    status: "OK",
    data: [{ order_uuid: "123e4567-e89b-12d3-a456-426614174001", order_id: "HC-CANCELLED-3", status: "cancelled", price: "7.25" }],
  }, uuid);
  assert.equal(mismatch.kind, "unknown");

  const duplicate = parseHomsCardCheck({
    status: "OK",
    data: [
      { order_uuid: uuid, order_id: "HC-CANCELLED-4", status: "cancelled", price: "7.25" },
      { order_uuid: uuid, order_id: "HC-CANCELLED-4", status: "cancelled", price: "7.25" },
    ],
  }, uuid);
  assert.equal(duplicate.kind, "unknown");
});

test("cancelled parser result is not supplier recovery evidence even when order ID and price exist", () => {
  const cancelled = parseHomsCardCheck({
    status: "OK",
    data: [{
      order_uuid: uuid,
      order_id: "HC-CANCELLED-5",
      status: "cancelled",
      price: "7.25000000",
      quantity: 1,
    }],
  }, uuid);
  assert.deepEqual(
    Object.keys(cancelled).sort(),
    ["kind", "reason", "supplierOrderId"].sort(),
  );
  assert.equal(cancelled.kind, "failed");
});

test("completed parser output requires positive cost, quantity, and non-placeholder delivery", () => {
  const base = {
    order_uuid: uuid,
    order_id: "HC-COMPLETED-6",
    status: "completed",
    price: "7.25000000",
    quantity: 1,
    delivery: "Delivered successfully",
  };
  const valid = parseHomsCardCheck({ status: "OK", data: [base] }, uuid);
  assert.equal(valid.kind, "completed");
  assert.equal(valid.totalCost, 7.25);

  for (const patch of [
    { price: "0" },
    { price: "-1" },
    { quantity: 0 },
    { delivery: "processing" },
  ]) {
    const invalid = parseHomsCardCheck({ status: "OK", data: [{ ...base, ...patch }] }, uuid);
    assert.equal(invalid.kind, "unknown");
  }
});


test("create-response cancelled normalization still does not produce supplier recovery amount", () => {
  const normalized = normalizeHomsCardCreate({
    status: "OK",
    data: { status: "cancelled", order_id: "HC-CREATE-CANCELLED-7", price: "7.25000000" },
  }, uuid, 1);

  assert.equal(normalized.data[0].order_uuid, uuid);
  assert.equal(normalized.data[0].status, "cancelled");
  assert.equal(Object.hasOwn(normalized.data[0], "price"), false);

  const parsed = parseHomsCardCheck(normalized, uuid);
  assert.equal(parsed.kind, "failed");
  assert.equal(Object.hasOwn(parsed, "totalCost"), false);
});


test("gateway cancellation and immediate-114 adapters only invoke the existing failed-order finalizer", async () => {
  const gateway = await readFile(
    new URL("../../supabase/functions/baran-order-gateway/index.ts", import.meta.url),
    "utf8",
  );

  const settleStart = gateway.indexOf("async function homscardSettleOrder");
  const dispatchStart = gateway.indexOf("async function homscardDispatchOrder", settleStart);
  assert.ok(settleStart >= 0 && dispatchStart > settleStart);
  const settleAdapter = gateway.slice(settleStart, dispatchStart);
  const cancelledBranch = settleAdapter.slice(
    settleAdapter.indexOf('if(parsed.kind==="failed")'),
    settleAdapter.indexOf("const {error}=await admin.rpc", settleAdapter.indexOf('if(parsed.kind==="failed")')),
  );
  assert.match(settleAdapter, /p_result:"failed",p_supplier_reference:parsed\.supplierOrderId/);
  assert.match(settleAdapter, /تم تأكيد إلغاء الطلب/);
  assert.doesNotMatch(settleAdapter, /supplier_recovery|supplier_credit|provider_price|recovery_amount/i);

  const rejectedStart = settleAdapter.indexOf("if(parsed.kind===");
  assert.ok(rejectedStart >= 0);
  const dispatchAdapter = gateway.slice(dispatchStart, gateway.indexOf("\\n}", dispatchStart) + 2);
  assert.match(dispatchAdapter, /finalizeRejected:async\\(code:number,reason:string\\)/);
  assert.match(dispatchAdapter, /p_result:"failed"/);
  assert.match(dispatchAdapter, /code \\+\\"): \\+reason/);
  assert.doesNotMatch(dispatchAdapter, /payload\\.data|providerPrice|supplier_credit|recovery_amount/i);
});
