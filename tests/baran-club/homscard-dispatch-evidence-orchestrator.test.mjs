import test from "node:test";
import assert from "node:assert/strict";
import { dispatchAndCaptureHomsCardEvidence } from "../../supabase/functions/_shared/homscard-dispatch-evidence-orchestrator.mjs";

function makeResponse(status, payloadText, timestamp) {
  return {
    http_status: status,
    payload: JSON.parse(payloadText),
    json_parse_ok: true,
    raw_length: payloadText.length,
    response_bytes: new TextEncoder().encode(payloadText),
    response_content_type: "application/json",
    response_received_at: timestamp,
  };
}

test("POST-only dispatch prepares and inserts evidence only after dispatch resolves", async () => {
  const order = [];
  const dispatchResult = { ok: true, orderId: "order-1" };
  const inserted = [];
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => makeResponse(200, '{"status":"pending"}', "t1"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/order.php", "POST", { uuid: "supplier-1" });
      order.push("dispatch-complete");
      return dispatchResult;
    },
    buildCandidateInput: async (dispatch, event) => {
      assert.equal(order[0], "dispatch-complete");
      return { orderId: dispatch.orderId, requestMethod: event.method, transportResponse: event };
    },
    prepareCandidate: async input => ({ ok: true, persistenceCandidate: input }),
    insertEvidence: async row => inserted.push(row),
  });

  assert.strictEqual(result, dispatchResult);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].requestMethod, "POST");
});

test("uncertain POST then GET are prepared and inserted as separate ordered events", async () => {
  const inserted = [];
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async (path, method) => method === "POST"
      ? makeResponse(503, '{"status":"error"}', "t1")
      : makeResponse(200, '{"status":"pending"}', "t2"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/order.php", "POST", {});
      await requestSupplier("/check.php?uuid=1&orders=supplier-uuid", "GET");
      return { ok: true };
    },
    buildCandidateInput: (_dispatch, event) => ({
      requestMethod: event.method,
      requestPath: event.path,
      transportResponse: event,
    }),
    prepareCandidate: async input => ({ ok: true, persistenceCandidate: input }),
    insertEvidence: async row => inserted.push(row),
  });

  assert.equal(result.ok, true);
  assert.deepEqual(inserted.map(row => [row.requestMethod, row.requestPath]), [
    ["POST", "/order.php"],
    ["GET", "/check.php?uuid=1&orders=supplier-uuid"],
  ]);
});

test("duplicate check-only dispatch prepares GET evidence without synthetic POST", async () => {
  const inserted = [];
  await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => makeResponse(200, '{"status":"completed"}', "t1"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?uuid=1&orders=existing", "GET");
      return { ok: true };
    },
    buildCandidateInput: (_dispatch, event) => ({ method: event.method }),
    prepareCandidate: async input => ({ ok: true, persistenceCandidate: input }),
    insertEvidence: async row => inserted.push(row),
  });
  assert.deepEqual(inserted, [{ method: "GET" }]);
});

test("candidate preparation and insert failures never alter the dispatch result", async () => {
  const dispatchResult = { ok: true, status: "completed" };
  const errors = [];
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => makeResponse(200, '{"status":"completed"}', "t1"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/check.php?orders=uuid", "GET");
      return dispatchResult;
    },
    buildCandidateInput: () => ({}),
    prepareCandidate: async () => { throw new Error("resolver unavailable"); },
    insertEvidence: async () => { throw new Error("must not be called"); },
    onPersistenceError: error => errors.push(error.message),
  });
  assert.strictEqual(result, dispatchResult);
  assert.deepEqual(errors, ["resolver unavailable"]);
});

test("dispatch failure propagates and no candidate or insert is attempted", async () => {
  const failure = new Error("supplier dispatch failed");
  let prepared = false;
  let inserted = false;
  await assert.rejects(dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => makeResponse(200, '{"status":"ok"}', "t1"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/order.php", "POST", {});
      throw failure;
    },
    buildCandidateInput: () => ({}),
    prepareCandidate: async () => { prepared = true; return { ok: true, persistenceCandidate: {} }; },
    insertEvidence: async () => { inserted = true; },
  }), error => error === failure);
  assert.equal(prepared, false);
  assert.equal(inserted, false);
});

test("missing candidate dependencies leave dispatch result untouched", async () => {
  const dispatchResult = { ok: true };
  const result = await dispatchAndCaptureHomsCardEvidence({
    requestSupplier: async () => makeResponse(200, '{"status":"ok"}', "t1"),
    dispatch: async ({ requestSupplier }) => {
      await requestSupplier("/order.php", "POST", {});
      return dispatchResult;
    },
  });
  assert.strictEqual(result, dispatchResult);
});
