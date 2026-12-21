import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { buildHealthRequest, classifyHealthResponse, readHealthResponse, retryAfterSeconds } from "../supabase/functions/baran-homscard-health-probe/core.mjs";
import { createHealthProbeHandler } from "../supabase/functions/baran-homscard-health-probe/worker.mjs";
import { createHomsCardHmacTimestamp, readBoundedRequestText } from "../supabase/functions/baran-homscard-balance-poll/core.mjs";

test("accepts only a successful HomsCard profile envelope", () => {
  assert.deepEqual(classifyHealthResponse(200, { status: "OK", data: { balance: 8.13 } }),
    { outcome: "healthy", errorCode: null });
  assert.equal(classifyHealthResponse(200, { status: "ERROR", data: {} }).outcome, "upstream_degraded");
  assert.equal(classifyHealthResponse(200, { status: "OK", data: [] }).outcome, "upstream_degraded");
});

test("classifies upstream failures without confusing rate limits", () => {
  assert.deepEqual(classifyHealthResponse(429, null), { outcome: "rate_limited", errorCode: null });
  assert.equal(classifyHealthResponse(503, null).outcome, "upstream_unavailable");
  assert.equal(classifyHealthResponse(403, null).outcome, "upstream_degraded");
  assert.equal(classifyHealthResponse(302, null).errorCode, "supplier_redirect_rejected");
});

test("classifies authentication, timeout, early-data and server failures distinctly", () => {
  for (const status of [401, 403]) {
    assert.deepEqual(classifyHealthResponse(status, null),
      { outcome: "upstream_degraded", errorCode: "supplier_auth_rejected" });
  }
  assert.deepEqual(classifyHealthResponse(408, null),
    { outcome: "upstream_unavailable", errorCode: "supplier_timeout" });
  for (const status of [425, 500, 502, 503, 504]) {
    assert.deepEqual(classifyHealthResponse(status, null),
      { outcome: "upstream_unavailable", errorCode: "supplier_http_5xx" });
  }
});

test("parses bounded profile response and rejects invalid JSON", async () => {
  const ok = await readHealthResponse(new Response(JSON.stringify({ status: "OK", data: {} }), { status: 200 }));
  assert.equal(ok.ok, true);
  const invalid = await readHealthResponse(new Response("{broken", { status: 200 }));
  assert.equal(invalid.errorCode, "invalid_profile_json");
});

test("rejects missing, oversized and structurally invalid successful response bodies", async () => {
  const missing = await readHealthResponse(new Response(null, { status: 200 }));
  assert.deepEqual(missing, { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" });
  const oversized = await readHealthResponse(
    new Response(JSON.stringify({ status: "OK", data: { value: "too-long" } }), { status: 200 }), 8);
  assert.deepEqual(oversized, { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" });
  const invalidEnvelope = await readHealthResponse(
    new Response(JSON.stringify({ status: "OK", data: [] }), { status: 200 }));
  assert.deepEqual(invalidEnvelope, { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" });
  const invalidUtf8 = await readHealthResponse(new Response(new Uint8Array([0xff, 0xfe]), { status: 200 }));
  assert.deepEqual(invalidUtf8, { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" });
});

test("locks the worker to the known HomsCard profile endpoint and auth contract", () => {
  const result = buildHealthRequest({
    api_base_url: "https://homscard.com/reseller", health_path: "/profile.php",
    auth_secret_name: "HOMSCARD_API_TOKEN", auth_header_name: "api-token", auth_prefix: "",
  });
  assert.equal(result.url, "https://homscard.com/reseller/profile.php");
  assert.throws(() => buildHealthRequest({
    api_base_url: "https://example.com/reseller", health_path: "/profile.php",
    auth_secret_name: "HOMSCARD_API_TOKEN", auth_header_name: "api-token",
  }));
  assert.throws(() => buildHealthRequest({
    api_base_url: "https://homscard.com/reseller", health_path: "/other.php",
    auth_secret_name: "HOMSCARD_API_TOKEN", auth_header_name: "api-token",
  }));
});

test("parses Retry-After with the shared one-hour bound", () => {
  assert.equal(retryAfterSeconds(new Headers({ "Retry-After": "120" })), 120);
  assert.equal(retryAfterSeconds(new Headers({ "Retry-After": "99999" })), 3600);
  assert.equal(retryAfterSeconds(new Headers({ "Retry-After": "-1" })), 0);
});

const claim = {
  success: true, claimed: true, supplier_id: "supplier-test",
  claim_token: "a".repeat(64), api_base_url: "https://homscard.com/reseller",
  health_path: "/profile.php", auth_secret_name: "HOMSCARD_API_TOKEN",
  auth_header_name: "api-token", auth_prefix: "",
};

function harness({ verified = true, claimed = claim, commit = { recorded: true },
  fetchImpl = async () => new Response(JSON.stringify({ status: "OK", data: { balance: 8.13 } }), { status: 200 }),
  apiToken = "test-token", extraEnv = {}, rpcThrows = [], cryptoImpl = webcrypto,
  createTimestamp = createHomsCardHmacTimestamp } = {}) {
  const calls = [];
  const envValues = {
    SUPABASE_URL: "https://supabase.invalid", SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    HOMSCARD_API_TOKEN: apiToken, ...extraEnv,
  };
  const env = { get: (key) => envValues[key] ?? undefined };
  const admin = { rpc: async (name, args) => {
    calls.push({ name, args });
    if (rpcThrows.includes(name)) throw new Error("simulated RPC transport failure");
    if (name === "baran_verify_homscard_health_probe_signature") return { data: verified };
    if (name === "baran_homscard_health_probe_claim") return { data: claimed };
    if (name === "baran_homscard_health_probe_commit") return { data: commit };
    throw new Error("Unexpected RPC: " + name);
  } };
  const handler = createHealthProbeHandler({
    env, createClient: () => admin, fetchImpl, cryptoImpl,
    readBoundedRequestText, createHomsCardHmacTimestamp: createTimestamp,
    now: () => 1797854400000,
    timeoutSignal: (ms) => { assert.equal(ms, 15000); return AbortSignal.timeout(ms); },
  });
  const request = () => new Request("https://worker.invalid/functions/v1/baran-homscard-health-probe", {
    method: "POST", headers: { "x-baran-timestamp": "1797854400", "x-baran-signature": "f".repeat(64) },
    body: '{"source": "cron"}',
  });
  return { handler, request, calls };
}

test("runtime: successful signed invocation performs one GET and commits healthy result", async () => {
  let outbound = 0;
  let requestOptions;
  const h = harness({ fetchImpl: async (url, options) => {
    outbound++; requestOptions = options;
    assert.equal(url, "https://homscard.com/reseller/profile.php");
    return new Response(JSON.stringify({ status: "OK", data: { balance: 8.13 } }), { status: 200 });
  } });
  const response = await h.handler(h.request());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "healthy");
  assert.equal(outbound, 1);
  assert.equal(requestOptions.method, "GET");
  assert.equal(requestOptions.redirect, "manual");
  assert.equal(requestOptions.headers["api-token"], "test-token");
  assert.equal(h.calls.filter((c) => c.name === "baran_homscard_health_probe_commit")[0].args.p_outcome, "healthy");
});

test("runtime: configured supplier HMAC secret signs the exact fixed GET path", async () => {
  let requestOptions;
  const secret = "test-supplier-hmac-secret-material";
  const supplierTimestamp = "1700000000";
  const h = harness({
    extraEnv: { HOMSCARD_HMAC_SECRET: secret },
    createTimestamp: () => supplierTimestamp,
    fetchImpl: async (_url, options) => {
      requestOptions = options;
      return new Response(JSON.stringify({ status: "OK", data: {} }), { status: 200 });
    },
  });
  const response = await h.handler(h.request());
  assert.equal(response.status, 200);
  assert.equal(requestOptions.headers["X-Timestamp"], supplierTimestamp);
  const key = await webcrypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = new Uint8Array(await webcrypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(supplierTimestamp + "\nGET\n/reseller/profile.php\n")));
  const expectedHex = Array.from(expected, (byte) => byte.toString(16).padStart(2, "0")).join("");
  assert.equal(requestOptions.headers["X-Signature"], expectedHex);
});

test("runtime: HTTP 429 commits rate limit with bounded Retry-After and does not mislabel offline", async () => {
  const h = harness({ fetchImpl: async () => new Response("slow down", {
    status: 429, headers: { "Retry-After": "120" },
  }) });
  const response = await h.handler(h.request());
  const commit = h.calls.find((c) => c.name === "baran_homscard_health_probe_commit");
  assert.equal(response.status, 429);
  assert.equal(commit.args.p_outcome, "rate_limited");
  assert.equal(commit.args.p_retry_after_seconds, 120);
});

test("runtime: supplier authentication rejection is committed as upstream_degraded", async () => {
  const h = harness({ fetchImpl: async () => new Response("denied", { status: 401 }) });
  const response = await h.handler(h.request());
  const commit = h.calls.find((c) => c.name === "baran_homscard_health_probe_commit");
  assert.equal(response.status, 502);
  assert.equal(commit.args.p_outcome, "upstream_degraded");
  assert.equal(commit.args.p_error_code, "supplier_auth_rejected");
});

test("runtime: network timeout is committed as upstream_unavailable", async () => {
  const h = harness({ fetchImpl: async () => {
    const error = new Error("timed out"); error.name = "TimeoutError"; throw error;
  } });
  const response = await h.handler(h.request());
  const commit = h.calls.find((c) => c.name === "baran_homscard_health_probe_commit");
  assert.equal(response.status, 502);
  assert.equal(commit.args.p_outcome, "upstream_unavailable");
  assert.equal(commit.args.p_error_code, "supplier_timeout");
});

test("runtime: stale claim commit is rejected with HTTP 409", async () => {
  const h = harness({ commit: { recorded: false, reason: "stale_claim" } });
  const response = await h.handler(h.request());
  assert.equal(response.status, 409);
  assert.equal(h.calls.find((c) => c.name === "baran_homscard_health_probe_commit").args.p_claim_token, claim.claim_token);
});

test("runtime: invalid signature stops before claim and supplier network access", async () => {
  let outbound = 0;
  const h = harness({ verified: false, fetchImpl: async () => { outbound++; return new Response("unexpected"); } });
  const response = await h.handler(h.request());
  assert.equal(response.status, 401);
  assert.equal(outbound, 0);
  assert.equal(h.calls.some((c) => c.name === "baran_homscard_health_probe_claim"), false);
});

test("runtime: disabled claim is a successful skip with no supplier request", async () => {
  let outbound = 0;
  const h = harness({ claimed: { success: true, claimed: false, reason: "probe_disabled" },
    fetchImpl: async () => { outbound++; return new Response("unexpected"); } });
  const response = await h.handler(h.request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).reason, "probe_disabled");
  assert.equal(outbound, 0);
});

test("runtime: missing supplier token records local_error and never contacts supplier", async () => {
  let outbound = 0;
  const h = harness({ apiToken: "", fetchImpl: async () => { outbound++; return new Response("unexpected"); } });
  const response = await h.handler(h.request());
  const commit = h.calls.find((c) => c.name === "baran_homscard_health_probe_commit");
  assert.equal(response.status, 503);
  assert.equal(commit.args.p_outcome, "local_error");
  assert.equal(commit.args.p_error_code, "missing_api_token");
  assert.equal(outbound, 0);
});

test("source-level guard: Deno adapter only wires dependencies into the tested handler", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/index.ts", import.meta.url), "utf8");
  assert.match(source, /Deno\.serve\(createHealthProbeHandler\(/);
  assert.match(source, /readBoundedRequestText/);
  assert.match(source, /createHomsCardHmacTimestamp/);
});

test("source-level guard: worker verifies signature before claim and has a single fixed GET supplier call", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/worker.mjs", import.meta.url), "utf8");
  const verify = source.indexOf('invokeRpc("baran_verify_homscard_health_probe_signature"');
  const reject = source.indexOf("if (verified.data !== true)");
  const claimIndex = source.indexOf('invokeRpc("baran_homscard_health_probe_claim"');
  const supplierFetch = source.indexOf("response = await fetchImpl(request.url");
  assert.ok(verify >= 0 && reject > verify && claimIndex > reject && supplierFetch > claimIndex);
  assert.match(source, /method: "GET", headers, redirect: "manual", signal: timeoutSignal\(15000\)/);
  assert.equal((source.match(/\bfetchImpl\s*\(/g) ?? []).length, 1);
});

test("source-level guard: worker persists only through the fenced commit RPC", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../supabase/functions/baran-homscard-health-probe/worker.mjs", import.meta.url), "utf8");
  assert.match(source, /invokeRpc\("baran_homscard_health_probe_commit"/);
  assert.doesNotMatch(source, /admin\.from\s*\(/);
  assert.match(source, /p_claim_token:\s*config\.claim_token/);
});


test("runtime: signature verifier RPC transport failure returns 503 without claiming or contacting supplier", async () => {
  let outbound = 0;
  const h = harness({ rpcThrows: ["baran_verify_homscard_health_probe_signature"],
    fetchImpl: async () => { outbound++; return new Response("unexpected"); } });
  const response = await h.handler(h.request());
  assert.equal(response.status, 503);
  assert.equal(outbound, 0);
  assert.equal(h.calls.some((c) => c.name === "baran_homscard_health_probe_claim"), false);
});

test("runtime: claim RPC transport failure returns 503 without contacting supplier", async () => {
  let outbound = 0;
  const h = harness({ rpcThrows: ["baran_homscard_health_probe_claim"],
    fetchImpl: async () => { outbound++; return new Response("unexpected"); } });
  const response = await h.handler(h.request());
  assert.equal(response.status, 503);
  assert.equal(outbound, 0);
});

test("runtime: commit RPC transport failure returns a controlled stale/rejected result", async () => {
  const h = harness({ rpcThrows: ["baran_homscard_health_probe_commit"] });
  const response = await h.handler(h.request());
  assert.equal(response.status, 409);
});

test("runtime: supplier request signing failure commits local_error and never contacts supplier", async () => {
  let outbound = 0;
  const brokenCrypto = {
    getRandomValues() { throw new Error("simulated crypto failure"); },
    subtle: webcrypto.subtle,
  };
  const h = harness({
    cryptoImpl: brokenCrypto,
    fetchImpl: async () => { outbound++; return new Response("unexpected"); },
  });
  const response = await h.handler(h.request());
  const commit = h.calls.find((c) => c.name === "baran_homscard_health_probe_commit");
  assert.equal(response.status, 503);
  assert.equal(outbound, 0);
  assert.equal(commit.args.p_outcome, "local_error");
  assert.equal(commit.args.p_error_code, "supplier_request_signing_failed");
});
