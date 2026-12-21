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


// Source-level safety guards for the Deno entrypoint. These are regression
// tripwires, not a substitute for executing the Worker with mocked dependencies.
test("worker verifies the signed cron request before claiming or contacting HomsCard", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/index.ts", import.meta.url), "utf8");
  const verify = source.indexOf('admin.rpc("baran_verify_homscard_health_probe_signature"');
  const reject = source.indexOf('if (verified.data !== true)');
  const claim = source.indexOf('admin.rpc("baran_homscard_health_probe_claim"');
  const supplierFetch = source.indexOf('response = await fetch(request.url');
  assert.ok(verify >= 0 && reject > verify && claim > reject && supplierFetch > claim,
    "signature rejection must precede claim and supplier network access");
  assert.match(source.slice(reject, claim), /return json\(\{ success: false, error: "Unauthorized" \}, 401\)/);
});

test("worker supplier request is fixed to GET with redirects disabled and a bounded timeout", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/index.ts", import.meta.url), "utf8");
  assert.match(source, /fetch\(request\.url,\s*\{\s*method: "GET",\s*headers,\s*redirect: "manual",\s*signal: AbortSignal\.timeout\(15000\)/);
  assert.equal((source.match(/\bfetch\s*\(/g) ?? []).length, 1,
    "the worker must have exactly one outbound fetch call site");
});

test("worker persists probe outcomes only through the fenced commit RPC", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/index.ts", import.meta.url), "utf8");
  assert.match(source, /admin\.rpc\("baran_homscard_health_probe_commit"/);
  assert.doesNotMatch(source, /admin\.from\s*\(/,
    "the Worker must not write tables directly");
  assert.match(source, /p_claim_token:\s*config\.claim_token/);
});
