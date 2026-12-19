import test from "node:test";
import assert from "node:assert/strict";
import { createHomsCardRequestLocalEvidenceCollector } from "../../supabase/functions/_shared/homscard-request-local-evidence-collector.mjs";

function response(status, text, receivedAt) {
  return {
    http_status: status,
    payload: { status: text },
    json_parse_ok: true,
    raw_length: text.length,
    response_bytes: new TextEncoder().encode(text),
    response_content_type: "application/json",
    response_received_at: receivedAt,
  };
}

test("ordinary order dispatch records its POST response only", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  assert.equal(collector.observe({
    path: "/order.php",
    method: "POST",
    response: response(200, '{"status":"pending"}', "2026-12-19T18:00:00.000Z"),
  }), true);
  assert.equal(collector.size, 1);
  const [event] = collector.getEvents();
  assert.equal(event.method, "POST");
  assert.equal(event.path, "/order.php");
  assert.equal(event.http_status, 200);
});

test("uncertain POST followed by GET remains two ordered distinct response events", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  collector.observe({
    path: "/order.php",
    method: "POST",
    response: response(503, '{"status":"ERROR"}', "2026-12-19T18:00:00.000Z"),
  });
  collector.observe({
    path: "/check.php?uuid=1&orders=supplier-uuid",
    method: "GET",
    response: response(200, '{"status":"pending"}', "2026-12-19T18:00:02.000Z"),
  });

  const events = collector.getEvents();
  assert.deepEqual(events.map(({ method, path, http_status }) => [method, path, http_status]), [
    ["POST", "/order.php", 503],
    ["GET", "/check.php?uuid=1&orders=supplier-uuid", 200],
  ]);
  assert.notDeepEqual(events[0].response_bytes, events[1].response_bytes);
});

test("duplicate-order check-only flow records GET without inventing a POST", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  collector.observe({
    path: "/check.php?uuid=1&orders=existing-uuid",
    method: "GET",
    response: response(200, '{"status":"completed"}', "2026-12-19T18:00:03.000Z"),
  });
  assert.deepEqual(collector.getEvents().map(event => event.method), ["GET"]);
});

test("each collector is request-local and cannot leak events to another order", () => {
  const first = createHomsCardRequestLocalEvidenceCollector();
  const second = createHomsCardRequestLocalEvidenceCollector();
  first.observe({ path: "/order.php", method: "POST", response: response(200, "first", "t1") });
  assert.equal(first.size, 1);
  assert.equal(second.size, 0);
  assert.deepEqual(second.getEvents(), []);
});

test("snapshots and input byte/payload buffers are defensive copies", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  const input = response(200, '{"status":"pending"}', "t1");
  collector.observe({ path: "/order.php", method: "POST", response: input });

  input.response_bytes[0] = 0;
  input.payload.status = "mutated";
  const firstSnapshot = collector.getEvents();
  firstSnapshot[0].response_bytes[0] = 1;
  firstSnapshot[0].payload.status = "snapshot-mutated";

  const nextSnapshot = collector.getEvents();
  assert.equal(new TextDecoder().decode(nextSnapshot[0].response_bytes), '{"status":"pending"}');
  assert.equal(nextSnapshot[0].payload.status, '{"status":"pending"}');
});

test("unexpected methods, routes, and missing raw bytes are ignored", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  assert.equal(collector.observe({ path: "/order.php", method: "GET", response: response(200, "x", "t1") }), false);
  assert.equal(collector.observe({ path: "/check.php", method: "POST", response: response(200, "x", "t1") }), false);
  assert.equal(collector.observe({ path: "/admin.php", method: "POST", response: response(200, "x", "t1") }), false);
  assert.equal(collector.observe({
    path: "/order.php",
    method: "POST",
    response: { http_status: 200, payload: {}, response_bytes: null },
  }), false);
  assert.equal(collector.size, 0);
});

test("collector bounds event count and refuses further events without throwing", () => {
  const collector = createHomsCardRequestLocalEvidenceCollector();
  for (let i = 0; i < 8; i++) {
    assert.equal(collector.observe({
      path: "/check.php?orders=uuid",
      method: "GET",
      response: response(200, `{"n":${i}}`, `t${i}`),
    }), true);
  }
  assert.equal(collector.observe({
    path: "/check.php?orders=uuid",
    method: "GET",
    response: response(200, '{"n":9}', "t9"),
  }), false);
  assert.equal(collector.size, 8);
});
