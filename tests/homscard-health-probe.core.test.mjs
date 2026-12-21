import test from "node:test";
import assert from "node:assert/strict";
import { buildHealthRequest, classifyHealthResponse, readHealthResponse, retryAfterSeconds } from "../supabase/functions/baran-homscard-health-probe/core.mjs";

test("accepts only a successful HomsCard profile envelope", () => {
  assert.deepEqual(classifyHealthResponse(200, { status: "OK", data: { balance: 8.13 } }),
    { outcome: "healthy", errorCode: null });
  assert.equal(classifyHealthResponse(200, { status: "ERROR", data: {} }).outcome, "upstream_rejected");
  assert.equal(classifyHealthResponse(200, { status: "OK", data: [] }).outcome, "upstream_rejected");
});

test("classifies upstream failures without confusing rate limits", () => {
  assert.deepEqual(classifyHealthResponse(429, null), { outcome: "rate_limited", errorCode: null });
  assert.equal(classifyHealthResponse(503, null).outcome, "upstream_unavailable");
  assert.equal(classifyHealthResponse(403, null).outcome, "upstream_rejected");
  assert.equal(classifyHealthResponse(302, null).errorCode, "supplier_redirect_rejected");
});

test("parses bounded profile response and rejects invalid JSON", async () => {
  const ok = await readHealthResponse(new Response(JSON.stringify({ status: "OK", data: {} }), { status: 200 }));
  assert.equal(ok.ok, true);
  const invalid = await readHealthResponse(new Response("{broken", { status: 200 }));
  assert.equal(invalid.errorCode, "invalid_profile_json");
});

test("locks the worker to the known HomsCard profile endpoint and auth contract", () => {
  const result = buildHealthRequest({
    api_base_url: "https://homscard.com/reseller",
    health_path: "/profile.php",
    auth_secret_name: "HOMSCARD_API_TOKEN",
    auth_header_name: "api-token",
    auth_prefix: "",
  });
  assert.equal(result.url, "https://homscard.com/reseller/profile.php");
  assert.throws(() => buildHealthRequest({
    api_base_url: "https://example.com/reseller",
    health_path: "/profile.php",
    auth_secret_name: "HOMSCARD_API_TOKEN",
    auth_header_name: "api-token",
  }));
  assert.throws(() => buildHealthRequest({
    api_base_url: "https://homscard.com/reseller",
    health_path: "/other.php",
    auth_secret_name: "HOMSCARD_API_TOKEN",
    auth_header_name: "api-token",
  }));
});

test("parses Retry-After with the shared one-hour bound", () => {
  assert.equal(retryAfterSeconds(new Headers({ "Retry-After": "120" })), 120);
  assert.equal(retryAfterSeconds(new Headers({ "Retry-After": "99999" })), 3600);
});
