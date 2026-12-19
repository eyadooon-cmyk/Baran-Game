import test from "node:test";
import assert from "node:assert/strict";
import { dispatchThenPersistHomsCardEvidence } from "../../supabase/functions/_shared/homscard-post-dispatch-evidence.mjs";

test("dispatch completes before candidate preparation and awaited insert", async () => {
  const events = [];
  const expectedResult = { status: "completed", orderId: "order-1" };
  const candidate = { order_id: "order-1", response_sha256: "\\x" + "a".repeat(64) };

  const result = await dispatchThenPersistHomsCardEvidence({
    dispatch: async () => {
      events.push("dispatch:start");
      await Promise.resolve();
      events.push("dispatch:done");
      return expectedResult;
    },
    getPersistenceCandidate: (value) => {
      events.push("candidate");
      assert.equal(value, expectedResult);
      return candidate;
    },
    insertEvidence: async (row) => {
      events.push("insert:start");
      assert.equal(row, candidate);
      await Promise.resolve();
      events.push("insert:done");
    },
  });

  assert.deepEqual(events, ["dispatch:start", "dispatch:done", "candidate", "insert:start", "insert:done"]);
  assert.equal(result, expectedResult);
});

test("insert failure never changes the successful dispatch result", async () => {
  const expectedResult = { status: "completed", orderId: "order-2" };
  const reported = [];
  const result = await dispatchThenPersistHomsCardEvidence({
    dispatch: async () => expectedResult,
    getPersistenceCandidate: () => ({ order_id: "order-2" }),
    insertEvidence: async () => { throw new Error("temporary database outage"); },
    onPersistenceError: (error) => reported.push(error.message),
  });
  assert.equal(result, expectedResult);
  assert.deepEqual(reported, ["temporary database outage"]);
});

test("candidate preparation and diagnostic failures are isolated", async () => {
  const expectedResult = { status: "pending", orderId: "order-3" };
  const result = await dispatchThenPersistHomsCardEvidence({
    dispatch: async () => expectedResult,
    getPersistenceCandidate: () => { throw new Error("mapping failed"); },
    insertEvidence: async () => assert.fail("insert must not run"),
    onPersistenceError: () => { throw new Error("diagnostic failed"); },
  });
  assert.equal(result, expectedResult);
});

test("dispatch failure propagates and no evidence insert is attempted", async () => {
  let insertCalled = false;
  await assert.rejects(dispatchThenPersistHomsCardEvidence({
    dispatch: async () => { throw new Error("dispatch failed"); },
    getPersistenceCandidate: () => ({ order_id: "order-4" }),
    insertEvidence: async () => { insertCalled = true; },
  }), /dispatch failed/);
  assert.equal(insertCalled, false);
});

test("no candidate means no insert", async () => {
  const expectedResult = { status: "cancelled", orderId: "order-5" };
  const result = await dispatchThenPersistHomsCardEvidence({
    dispatch: async () => expectedResult,
    getPersistenceCandidate: () => null,
    insertEvidence: async () => assert.fail("insert must not run"),
  });
  assert.equal(result, expectedResult);
});

test("asynchronous candidate preparation is awaited before insert", async () => {
  const events = [];
  const expectedResult = { status: "completed", orderId: "order-6" };
  const candidate = { order_id: "order-6" };

  const result = await dispatchThenPersistHomsCardEvidence({
    dispatch: async () => expectedResult,
    getPersistenceCandidate: async (value) => {
      events.push("candidate:start");
      assert.equal(value, expectedResult);
      await Promise.resolve();
      events.push("candidate:done");
      return candidate;
    },
    insertEvidence: async (row) => {
      events.push("insert");
      assert.equal(row, candidate);
    },
  });

  assert.deepEqual(events, ["candidate:start", "candidate:done", "insert"]);
  assert.equal(result, expectedResult);
});
