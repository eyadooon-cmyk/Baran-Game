import test from "node:test";
import assert from "node:assert/strict";
import { withHomsCardEvidenceObservation } from "../../supabase/functions/_shared/homscard-evidence-observation-seam.mjs";

test("observation records POST and GET as distinct events without changing response identity", async () => {
  const events = [];
  const responses = [
    {
      http_status: 503,
      payload: { status: "ERROR", error: { code: 500 } },
      response_bytes: new Uint8Array([0x7b, 0x7d]),
      response_content_type: "application/json",
      response_received_at: "2026-12-19T18:00:00.000Z",
    },
    {
      http_status: 200,
      payload: { status: "OK", data: [{ status: "pending" }] },
      response_bytes: new Uint8Array([0x5b, 0x5d]),
      response_content_type: "application/json",
      response_received_at: "2026-12-19T18:00:01.000Z",
    },
  ];
  const requestSupplier = async () => responses.shift();
  const wrapped = withHomsCardEvidenceObservation(requestSupplier, event => events.push(event));

  const post = await wrapped("/order.php", "POST", { order_uuid: "supplier-uuid" });
  const get = await wrapped("/check.php?uuid=1&orders=supplier-uuid", "GET", undefined);

  assert.notStrictEqual(post, events[0].response);
  assert.notStrictEqual(get, events[1].response);
  assert.deepEqual(events[0].response.payload, post.payload);
  assert.deepEqual(events[1].response.payload, get.payload);
  assert.deepEqual(events.map(({ method, path }) => [method, path]), [
    ["POST", "/order.php"],
    ["GET", "/check.php?uuid=1&orders=supplier-uuid"],
  ]);
  assert.notStrictEqual(post.response_bytes, events[0].response.response_bytes);
  assert.notStrictEqual(get.response_bytes, events[1].response.response_bytes);
  assert.deepEqual(post.response_bytes, events[0].response.response_bytes);
  assert.deepEqual(get.response_bytes, events[1].response.response_bytes);
});

test("observer exceptions cannot replace or mutate the supplier response", async () => {
  const response = {
    http_status: 200,
    payload: { status: "OK", data: { status: "pending" } },
    response_bytes: new Uint8Array([0x7b, 0x7d]),
  };
  const wrapped = withHomsCardEvidenceObservation(
    async () => response,
    () => {
      throw new Error("observer failed");
    },
  );

  const actual = await wrapped("/order.php", "POST", {});
  assert.strictEqual(actual, response);
  assert.deepEqual(actual.payload, { status: "OK", data: { status: "pending" } });
});

test("supplier request failures still propagate unchanged", async () => {
  const failure = new Error("supplier transport failed");
  let observed = false;
  const wrapped = withHomsCardEvidenceObservation(
    async () => {
      throw failure;
    },
    () => {
      observed = true;
    },
  );

  await assert.rejects(wrapped("/order.php", "POST", {}), error => error === failure);
  assert.equal(observed, false);
});

test("an accidental rejected async observer cannot become an unhandled rejection or alter dispatch", async () => {
  const response = {
    http_status: 200,
    payload: { status: "OK", data: { status: "pending" } },
  };
  const wrapped = withHomsCardEvidenceObservation(
    async () => response,
    () => Promise.reject(new Error("detached observer failed")),
  );

  const actual = await wrapped("/check.php?uuid=1&orders=supplier-uuid", "GET");
  assert.strictEqual(actual, response);
  // Let the promise rejection handler attached by the seam run.
  await new Promise(resolve => setImmediate(resolve));
});


test("observer mutation of its defensive copy cannot mutate the dispatch response", async () => {
  const response = {
    http_status: 200,
    payload: { status: "OK", data: [{ status: "pending" }] },
    response_bytes: new Uint8Array([0x7b, 0x7d]),
    response_content_type: "application/json",
    response_received_at: "2026-12-19T18:00:00.000Z",
  };
  const wrapped = withHomsCardEvidenceObservation(
    async () => response,
    event => {
      event.response.http_status = 503;
      event.response.payload.status = "ERROR";
      event.response.payload.data[0].status = "cancelled";
      event.response.response_bytes[0] = 0x00;
    },
  );

  const actual = await wrapped("/order.php", "POST", {});
  assert.strictEqual(actual, response);
  assert.equal(actual.http_status, 200);
  assert.equal(actual.payload.status, "OK");
  assert.equal(actual.payload.data[0].status, "pending");
  assert.deepEqual(Array.from(actual.response_bytes), [0x7b, 0x7d]);
});
