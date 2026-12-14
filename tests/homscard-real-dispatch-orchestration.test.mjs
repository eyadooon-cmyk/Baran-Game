import test from "node:test";
import assert from "node:assert/strict";
import { dispatchHomsCardOrder } from "../supabase/functions/_shared/homscard-dispatch.mjs";
import { normalizeHomsCardCreate, parseHomsCardCheck } from "../supabase/functions/_shared/homscard-validation.mjs";

const uuid = "123e4567-e89b-12d3-a456-426614174000";
const completed = {
  status: "OK",
  data: [{ order_uuid: uuid, order_id: "HC-12345", status: "completed",
    price: 2.5, quantity: 1, delivery: "Delivered successfully" }],
};
const pending = { status: "OK", data: [{ order_uuid: uuid, order_id: "HC-12345", status: "pending" }] };
const rejectionCodes = new Set([100, 103, 109, 110, 112, 113, 114]);

function harness({ created = {}, post, check, settle, duplicate = false } = {}) {
  const calls = [];
  const finalizedUnknown = [];
  const finalizedRejected = [];
  const queue = { post, check };
  const dispatch = dispatchHomsCardOrder({
    created: duplicate ? { duplicate: true } : created,
    orderId: "order-1", supplierSku: "123", supplierUuid: uuid, quantity: 1, playerId: "player-1",
    requestSupplier: async (path, method, data) => {
      calls.push({ path, method, data });
      if (method === "POST") {
        if (queue.post instanceof Error) throw queue.post;
        if (typeof queue.post === "function") return queue.post();
        return queue.post ?? { http_status: 200, payload: { status: "OK", data: {
          order_id: "HC-12345", status: "pending" } } };
      }
      if (queue.check instanceof Error) throw queue.check;
      if (typeof queue.check === "function") return queue.check();
      return queue.check ?? { http_status: 200, payload: pending };
    },
    settleOrder: async (payload) => {
      calls.push({ type: "settle", payload });
      if (settle instanceof Error) throw settle;
      if (typeof settle === "function") return settle(payload);
      const rows = Array.isArray(payload.data) ? payload.data : [payload.data];
      const parsed = parseHomsCardCheck({ status: payload.status, data: rows }, uuid);
      return parsed.kind === "completed" ? { status: "completed" } :
        parsed.kind === "failed" ? { status: "rejected" } : { status: "awaiting_supplier" };
    },
    finalizeUnknown: async (reason) => { finalizedUnknown.push(reason); },
    finalizeRejected: async (code, reason) => { finalizedRejected.push({ code, reason }); },
    normalizeCreate: normalizeHomsCardCreate,
    isConfirmedRejection: (code) => rejectionCodes.has(Number(code)),
    logger: () => {},
  });
  return { dispatch, calls, finalizedUnknown, finalizedRejected };
}

test("supplier accepted then HTTP times out: exact UUID check resolves success, never resends", async () => {
  const h = harness({
    post: new Error("client timeout"),
    check: { http_status: 200, payload: completed },
  });
  const result = await h.dispatch;
  assert.equal(result.status, "completed");
  assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
  assert.equal(h.calls.filter((x) => x.method === "GET").length, 1);
  assert.match(h.calls.find((x) => x.method === "GET").path, /orders=123e4567-e89b-12d3-a456-426614174000/);
  assert.equal(h.finalizedUnknown.length, 0);
  assert.equal(h.finalizedRejected.length, 0);
});

test("timeout with no definitive supplier evidence stays unknown without refund or resend", async () => {
  const h = harness({ post: new Error("timeout"),
    check: { http_status: 200, payload: { status: "OK", data: [] } } });
  const result = await h.dispatch;
  assert.equal(result.status, "awaiting_supplier");
  assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
  assert.equal(h.calls.filter((x) => x.method === "GET").length, 1);
  assert.equal(h.finalizedUnknown.length, 1);
  assert.equal(h.finalizedRejected.length, 0);
});

test("duplicate client request performs only same-UUID status lookup", async () => {
  const h = harness({ duplicate: true, check: { http_status: 200, payload: completed } });
  const result = await h.dispatch;
  assert.equal(result.status, "completed");
  assert.equal(result.duplicate, true);
  assert.equal(h.calls.some((x) => x.method === "POST"), false);
  assert.equal(h.calls.filter((x) => x.method === "GET").length, 1);
});

test("only documented definitive rejection codes enter failed/refund finalization", async () => {
  const h = harness({ post: { http_status: 200, payload: { status: "ERROR", error: { code: 109 } } } });
  const result = await h.dispatch;
  assert.equal(result.status, "rejected");
  assert.deepEqual(h.finalizedRejected.map((x) => x.code), [109]);
  assert.equal(h.finalizedUnknown.length, 0);
  assert.equal(h.calls.some((x) => x.method === "GET"), false);
});

test("malformed success response is finalized unknown and never resent/refunded", async () => {
  const h = harness({ post: { http_status: 200, payload: { status: "OK", data: { status: "completed" } } } });
  const result = await h.dispatch;
  assert.equal(result.status, "awaiting_supplier");
  assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
  assert.equal(h.finalizedUnknown.length, 1);
  assert.equal(h.finalizedRejected.length, 0);
});

test("pending, mismatched UUID, duplicate UUID rows, and malformed checks cannot become success", async (t) => {
  const cases = [
    ["pending", pending],
    ["mismatched UUID", { status: "OK", data: [{ ...completed.data[0], order_uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }] }],
    ["duplicate UUID rows", { status: "OK", data: [completed.data[0], completed.data[0]] }],
    ["malformed check", { status: "ERROR", data: [] }],
  ];
  for (const [name, payload] of cases) await t.test(name, async () => {
    const h = harness({ post: new Error("timeout"), check: { http_status: 200, payload } });
    const result = await h.dispatch;
    assert.notEqual(result.status, "completed");
    assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
    assert.equal(h.finalizedRejected.length, 0);
  });
});

test("settlement failure after supplier success does not trigger a second create", async () => {
  const h = harness({
    post: { http_status: 200, payload: { status: "OK", data: {
      order_id: "HC-12345", status: "completed", price: 2.5, quantity: 1,
      delivery: "Delivered successfully" } } },
    check: { http_status: 200, payload: { status: "OK", data: [] } },
    settle: new Error("settlement RPC failed"),
  });
  const result = await h.dispatch;
  assert.equal(result.status, "awaiting_supplier");
  assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
  assert.equal(h.finalizedRejected.length, 0);
});

test("supplier create request carries the persisted UUID and validated quantity", async () => {
  const h = harness({ post: { http_status: 200, payload: { status: "OK", data: {
    order_id: "HC-12345", status: "pending" } } } });
  await h.dispatch;
  const post = h.calls.find((x) => x.method === "POST");
  assert.equal(post.path, "/order.php");
  assert.equal(post.data.order_uuid, uuid);
  assert.equal(post.data.product_id, 123);
  assert.equal(post.data.qty, 1);
  assert.equal(post.data.player_id, "player-1");
});
