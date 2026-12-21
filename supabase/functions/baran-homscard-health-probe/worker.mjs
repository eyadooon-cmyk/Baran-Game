import { buildHealthRequest, readHealthResponse, retryAfterSeconds } from "./core.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signSupplierRequest(timestamp, path, secret, cryptoImpl) {
  const key = await cryptoImpl.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await cryptoImpl.subtle.sign("HMAC", key,
    new TextEncoder().encode(timestamp + "\nGET\n" + path + "\n"));
  return toHex(signature);
}

// All external effects are injected so Node tests can exercise the actual handler
// without Deno, Supabase, credentials, or a network connection.
export function createHealthProbeHandler({
  env,
  createClient,
  fetchImpl = fetch,
  cryptoImpl = crypto,
  readBoundedRequestText,
  createHomsCardHmacTimestamp,
  now = () => Date.now(),
  timeoutSignal = (milliseconds) => AbortSignal.timeout(milliseconds),
}) {
  if (!env || typeof env.get !== "function" || typeof createClient !== "function" ||
      typeof readBoundedRequestText !== "function" || typeof createHomsCardHmacTimestamp !== "function") {
    throw new TypeError("Health probe worker dependencies are incomplete");
  }

  return async function handleHealthProbe(req) {
    if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);
    const url = env.get("SUPABASE_URL");
    const serviceKey = env.get("SUPABASE_SERVICE_ROLE_KEY");
    const apiToken = env.get("HOMSCARD_API_TOKEN");
    if (!url || !serviceKey) return json({ success: false, error: "Worker server configuration is incomplete" }, 503);

    let rawBody;
    try {
      rawBody = await readBoundedRequestText(req, 2000);
    } catch (error) {
      if (error instanceof RangeError) return json({ success: false, error: "Payload too large" }, 413);
      return json({ success: false, error: "Invalid request body" }, 400);
    }
    if (rawBody.length > 2000 || rawBody !== '{"source": "cron"}') {
      return json({ success: false, error: "Invalid worker payload" }, 400);
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const invokeRpc = async (name, args) => {
      try { return await admin.rpc(name, args); }
      catch (error) {
        return { error: { message: error instanceof Error ? error.message : "RPC request failed" } };
      }
    };
    const timestamp = req.headers.get("x-baran-timestamp") ?? "";
    const signature = req.headers.get("x-baran-signature") ?? "";
    const verified = await invokeRpc("baran_verify_homscard_health_probe_signature", {
      p_timestamp: timestamp, p_body: rawBody, p_signature: signature,
    });
    if (verified.error) {
      console.error("BARAN_HOMSCARD_HEALTH_SIGNATURE_CHECK_FAILED", verified.error.message);
      return json({ success: false, error: "Signature verification unavailable" }, 503);
    }
    if (verified.data !== true) return json({ success: false, error: "Unauthorized" }, 401);

    const claimed = await invokeRpc("baran_homscard_health_probe_claim", {});
    if (claimed.error || !claimed.data?.success) {
      console.error("BARAN_HOMSCARD_HEALTH_CLAIM_FAILED", claimed.error?.message ?? claimed.data?.error ?? "missing claim");
      return json({ success: false, error: "Health probe claim unavailable" }, 503);
    }
    const config = claimed.data;
    if (config.claimed !== true) {
      return json({ success: true, skipped: true, reason: config.reason ?? "not_claimed", retry_at: config.retry_at ?? null });
    }
    if (typeof config.supplier_id !== "string" || typeof config.claim_token !== "string" ||
        !/^[0-9a-f]{64}$/.test(config.claim_token)) {
      return json({ success: false, error: "Health probe claim is invalid" }, 503);
    }

    const commit = async (outcome, httpStatus, errorCode, retryAfter = 0) => {
      const result = await invokeRpc("baran_homscard_health_probe_commit", {
        p_supplier_id: config.supplier_id,
        p_claim_token: config.claim_token,
        p_outcome: outcome,
        p_http_status: httpStatus,
        p_error_code: errorCode,
        p_retry_after_seconds: retryAfter,
      });
      if (result.error || result.data?.recorded !== true) {
        console.error("BARAN_HOMSCARD_HEALTH_COMMIT_REJECTED", result.error?.message ?? result.data?.reason ?? "claim rejected");
        return false;
      }
      return true;
    };

    if (!apiToken) {
      await commit("local_error", null, "missing_api_token");
      return json({ success: false, error: "Supplier API credential is unavailable" }, 503);
    }

    let request;
    try { request = buildHealthRequest(config); }
    catch {
      await commit("local_error", null, "invalid_health_endpoint");
      return json({ success: false, error: "Supplier health endpoint configuration is invalid" }, 503);
    }

    let headers;
    try {
      const random = new Uint32Array(1);
      cryptoImpl.getRandomValues(random);
      const supplierTimestamp = createHomsCardHmacTimestamp(now() / 1000, random[0]);
      headers = {
        [request.authHeader]: request.authPrefix + apiToken,
        Accept: "application/json",
      };
      const hmacSecret = env.get("HOMSCARD_HMAC_SECRET") ?? "";
      if (hmacSecret) {
        headers["X-Timestamp"] = supplierTimestamp;
        headers["X-Signature"] = await signSupplierRequest(supplierTimestamp, request.signingPath, hmacSecret, cryptoImpl);
      }
    } catch (error) {
      console.error("BARAN_HOMSCARD_HEALTH_REQUEST_SIGNING_FAILED",
        error instanceof Error ? error.message : "request signing failed");
      const saved = await commit("local_error", null, "supplier_request_signing_failed");
      return json({ success: false, error: "Supplier request signing is unavailable", recorded: saved }, 503);
    }

    let response;
    try {
      response = await fetchImpl(request.url, {
        method: "GET", headers, redirect: "manual", signal: timeoutSignal(15000),
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      const code = timeout ? "supplier_timeout" : "supplier_network_error";
      const saved = await commit("upstream_unavailable", null, code);
      return json({ success: false, error: "Supplier health request failed", recorded: saved }, 502);
    }

    if (response.status === 429) {
      const retry = retryAfterSeconds(response.headers, now());
      const saved = await commit("rate_limited", 429, null, retry);
      return json({ success: false, status: "rate_limited", recorded: saved, retry_after_seconds: retry }, 429);
    }

    const checked = await readHealthResponse(response);
    const saved = await commit(checked.outcome, response.status, checked.errorCode);
    if (!saved) return json({ success: false, error: "Health result was not accepted (possibly stale claim)" }, 409);
    return json({
      success: checked.ok,
      status: checked.outcome,
      http_status: response.status,
      checked_at: new Date(now()).toISOString(),
      source: "scheduled_independent_health_probe",
    }, checked.ok ? 200 : 502);
  };
}
