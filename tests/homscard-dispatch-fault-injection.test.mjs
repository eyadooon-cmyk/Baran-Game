import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseHomsCardCheck,
  homscardConfirmedRejection,
} from "../supabase/functions/baran-homscard-reconcile/core.mjs";

const uuid = "ecbdd545-e616-4aee-8770-7eefa977bcd1";
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const settlement = await readFile(new URL("../supabase/migrations/20261127190000_homscard_settlement_after_disable.sql", import.meta.url), "utf8");

const start = gateway.indexOf("async function homscardDispatchOrder");
const end = gateway.indexOf("\n}\n\nDeno.serve", start);
assert.ok(start >= 0 && end > start, "dispatch function must remain discoverable for contract checks");
const dispatch = gateway.slice(start, end + 2);

/*
 * Deterministic fault-injection fixture for the dispatch contract.
 * It models supplier transport outcomes; it never contacts HomsCard, Supabase,
 * wallets, or customer orders. Production-source assertions below ensure the
 * real gateway retains the one-create / status-check-only recovery structure.
 */
async function runFixture({ duplicate = false, create, check }) {
  const calls = { creates: 0, checks: 0, refunds: 0, result: null };
  const statusCheck = async () => {
    calls.checks++;
    return check ? check() : null;
  };

  if (duplicate) {
    const found = await statusCheck();
    calls.result = found ?? "awaiting_supplier";
    return calls;
  }

  calls.creates++;
  try {
    const response = await create();
    if (response?.kind === "confirmed_rejection") {
      calls.refunds++;
      calls.result = "rejected_refunded";
      return calls;
    }
    if (response?.kind === "confirmed_success") {
      calls.result = "succeeded";
      return calls;
    }
    const found = await statusCheck();
    calls.result = found ?? "awaiting_supplier";
    return calls;
  } catch {
    const found = await statusCheck();
    calls.result = found ?? "awaiting_supplier";
    return calls;
  }
}

test("production dispatch issues one create request and recovers by checking the same UUID", () => {
  assert.match(dispatch, /homscardRequest\("\/order\.php","POST"/);
  assert.equal((dispatch.match(/homscardRequest\("\/order\.php","POST"/g) ?? []).length, 1);
  assert.match(dispatch, /checkPath=.*check\\.php/);
  assert.match(dispatch, /encodeURIComponent\\(supplierUuid\\)/);
  assert.match(dispatch, /checkExisting\(\)/);
  assert.match(dispatch, /p_result:"unknown"/);
  assert.match(dispatch, /لم نعد إرساله ولم نسترد المبلغ/);
  assert.match(dispatch, /دون إعادة إرسال أو استرداد/);
});

test("supplier accepted order but client timed out: exact UUID status resolves success without resend", async () => {
  const result = await runFixture({
    create: async () => { throw new Error("simulated response timeout after supplier acceptance"); },
    check: () => parseHomsCardCheck({
      status: "OK",
      data: [{ order_uuid: uuid, status: "completed", order_id: "HC-FAULT-1", price: "2.50", quantity: 1, delivery: "DELIVERY-CODE" }],
    }, uuid).kind === "completed" ? "succeeded" : null,
  });
  assert.deepEqual(result, { creates: 1, checks: 1, refunds: 0, result: "succeeded" });
});

test("timeout with no supplier evidence stays pending and is never resent or refunded", async () => {
  const result = await runFixture({
    create: async () => { throw new Error("simulated network reset"); },
    check: () => null,
  });
  assert.deepEqual(result, { creates: 1, checks: 1, refunds: 0, result: "awaiting_supplier" });
});

test("duplicate client request performs status lookup only and never creates a second supplier order", async () => {
  const result = await runFixture({
    duplicate: true,
    create: async () => { throw new Error("must never be called"); },
    check: () => "awaiting_supplier",
  });
  assert.deepEqual(result, { creates: 0, checks: 1, refunds: 0, result: "awaiting_supplier" });
  assert.match(dispatch, /if\(created\?\.duplicate===true\)[\s\S]*?checkExisting\(\)/);
});

test("only documented definitive rejection codes can enter the refund branch", async () => {
  for (const code of [100, 103, 109, 110, 112, 113, 114]) {
    assert.equal(homscardConfirmedRejection(code), true);
  }
  for (const code of [102, 120, 121, 128, 129, 500, 0]) {
    assert.equal(homscardConfirmedRejection(code), false);
  }
  assert.match(dispatch, /if\(homscardConfirmedRejection\(code\)\)/);
  assert.match(dispatch, /p_result:"failed"/);
});

test("pending, malformed, mismatched and duplicate UUID responses never settle as success", () => {
  const row = { order_uuid: uuid, status: "completed", order_id: "HC-1", price: "1.25", quantity: 1, delivery: "CODE" };
  assert.equal(parseHomsCardCheck({ status: "OK", data: [{ ...row, status: "pending" }] }, uuid).kind, "pending");
  assert.equal(parseHomsCardCheck({ status: "OK", data: [{ ...row, order_uuid: "00000000-0000-4000-8000-000000000000" }] }, uuid).kind, "unknown");
  assert.equal(parseHomsCardCheck({ status: "OK", data: [row, { ...row, order_id: "HC-2" }] }, uuid).kind, "unknown");
  assert.equal(parseHomsCardCheck({ status: "ERROR", data: [] }, uuid).kind, "unknown");
});

test("unknown result never refunds; confirmed failure is the separate refund path", () => {
  const unknownStart = settlement.indexOf("if p_result='unknown' then");
  const failedStart = settlement.indexOf("elsif p_result='failed' then");
  assert.ok(unknownStart >= 0 && failedStart > unknownStart);
  const unknownBranch = settlement.slice(unknownStart, failedStart);
  const failedBranch = settlement.slice(failedStart);
  assert.doesNotMatch(unknownBranch, /baran_refund_failed_supplier_order/);
  assert.match(unknownBranch, /dispatch_state='awaiting_result'/);
  assert.match(failedBranch, /baran_refund_failed_supplier_order/);
});

test("successful delivery evidence is persisted before success settlement", () => {
  const deliveryWrite = gateway.indexOf('admin.from("order_fulfillment")', gateway.indexOf("async function homscardSettleOrder"));
  const successSettlement = gateway.indexOf('p_result:"succeeded"', deliveryWrite);
  assert.ok(deliveryWrite >= 0 && successSettlement > deliveryWrite);
});
