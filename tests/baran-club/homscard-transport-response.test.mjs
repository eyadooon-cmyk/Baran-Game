import test from "node:test";
import assert from "node:assert/strict";
import {
  isHomsCardEvidenceTransportRequest,
  readHomsCardTransportResponse,
} from "../../supabase/functions/_shared/homscard-transport-response.mjs";

test("only the exact HomsCard order and check endpoints are eligible", () => {
  assert.equal(isHomsCardEvidenceTransportRequest("/order.php", "POST"), true);
  assert.equal(isHomsCardEvidenceTransportRequest("/check.php?uuid=1&orders=abc", "GET"), true);
  assert.equal(isHomsCardEvidenceTransportRequest("/order.php", "GET"), false);
  assert.equal(isHomsCardEvidenceTransportRequest("/check.php", "POST"), false);
  assert.equal(isHomsCardEvidenceTransportRequest("/products.php", "GET"), false);
  assert.equal(isHomsCardEvidenceTransportRequest("/check.php/other", "GET"), false);
});

test("capture is opt-in and returns the exact response bytes without changing parsed payload", async () => {
  const raw = new Uint8Array([0x7b, 0x22, 0x73, 0x74, 0x61, 0x74, 0x75, 0x73, 0x22, 0x3a, 0x22, 0x4f, 0x4b, 0x22, 0x7d]);
  const response = new Response(raw, {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
  const result = await readHomsCardTransportResponse(response, {
    captureRawResponseBytes: true,
    requestMethod: "POST",
    requestPath: "/order.php",
  });
  assert.deepEqual(result.payload, { status: "OK" });
  assert.deepEqual(result.response_bytes, raw);
  assert.equal(result.response_content_type, "application/json; charset=utf-8");
  assert.ok(Number.isFinite(Date.parse(result.response_received_at)));
});

test("capture request cannot capture catalog, wrong-method, or unrelated paths", async () => {
  for (const [requestPath, requestMethod] of [
    ["/products.php", "GET"],
    ["/order.php", "GET"],
    ["/check.php", "POST"],
    ["/check.php/extra", "GET"],
  ]) {
    const result = await readHomsCardTransportResponse(new Response('{"status":"OK"}'), {
      captureRawResponseBytes: true, requestPath, requestMethod,
    });
    assert.equal(Object.hasOwn(result, "response_bytes"), false);
    assert.deepEqual(result.payload, { status: "OK" });
  }
});

test("capture disabled preserves the legacy response shape", async () => {
  const result = await readHomsCardTransportResponse(new Response('{"status":"OK"}'), {
    requestPath: "/order.php", requestMethod: "POST",
  });
  assert.deepEqual(result, { http_status: 200, payload: { status: "OK" }, json_parse_ok: true, raw_length: 15 });
});

test("malformed response remains parse-safe while exact bytes are retained only for eligible transport", async () => {
  const raw = new Uint8Array([0xff, 0x00, 0x7b]);
  const result = await readHomsCardTransportResponse(new Response(raw), {
    captureRawResponseBytes: true, requestPath: "/check.php?uuid=1", requestMethod: "GET",
  });
  assert.deepEqual(result.response_bytes, raw);
  assert.equal(result.json_parse_ok, false);
  assert.deepEqual(result.payload, {});
});
