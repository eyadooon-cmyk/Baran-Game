import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { summarizeHomsCardCatalogResponse } from "../supabase/functions/_shared/homscard-catalog-response-diagnostics.mjs";

const source = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");

test("catalog response diagnostics classify an HTTP 200 HTML body without exposing its contents", () => {
  const raw = "<html><title>Temporary upstream response</title></html>";
  const response = new Response(raw, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cf-ray": "ray-id-123",
      "server": "cloudflare",
    },
  });
  const result = summarizeHomsCardCatalogResponse(response, raw, null, false);
  assert.equal(result.http_status, 200);
  assert.equal(result.content_type, "text/html; charset=utf-8");
  assert.equal(result.response_server, "cloudflare");
  assert.equal(result.request_id, "ray-id-123");
  assert.equal(result.json_parse_ok, false);
  assert.equal(result.response_body_length, raw.length);
  assert.equal(result.payload_type, "null");
  assert.deepEqual(result.payload_keys, []);
  assert.equal(Object.hasOwn(result, "raw"), false);
  assert.equal(JSON.stringify(result).includes(raw), false);
  assert.equal(JSON.stringify(result).includes("Temporary upstream response"), false);
});

test("catalog response diagnostics bound payload metadata and ignore arbitrary body fields", () => {
  const response = new Response(null, {
    status: 503,
    headers: {
      "content-type": "application/json".repeat(30),
      "x-request-id": "r".repeat(300),
    },
  });
  const payload = {
    status: "ERROR".repeat(20),
    error: { code: "UPSTREAM_BUSY".repeat(20), message: "do not log this message" },
    secret: "do not log this value",
  };
  const result = summarizeHomsCardCatalogResponse(response, "{}", payload, true);
  assert.equal(result.http_status, 503);
  assert.equal(result.content_type.length, 120);
  assert.equal(result.request_id.length, 120);
  assert.equal(result.supplier_status.length, 40);
  assert.equal(result.supplier_error_code.length, 40);
  assert.deepEqual(result.payload_keys, ["status", "error", "secret"]);
  assert.equal(JSON.stringify(result).includes("do not log"), false);
  assert.equal(JSON.stringify(result).includes("secret value"), false);
});

test("catalog sync logs safe diagnostics before rejecting malformed or incomplete supplier responses", () => {
  assert.match(source, /summarizeHomsCardCatalogResponse/);
  assert.match(source, /HOMSCARD_CATALOG_RESPONSE_DIAGNOSTIC/);
  assert.match(source, /failure_reason: failureReason/);
  assert.match(source, /if \(!jsonParseOk\) throw new Error\("Supplier returned invalid JSON"\)/);
  assert.doesNotMatch(source, /HOMSCARD_CATALOG_RESPONSE_DIAGNOSTIC[\s\S]{0,800}console\.error\([^\n]*raw\b/);
});
