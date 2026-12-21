import { buildProfileRequest, parseRetryAfterSeconds, readBoundedResponseText } from "../baran-homscard-balance-poll/core.mjs";

export function classifyHealthResponse(status, payload) {
  if (status === 429) return { outcome: "rate_limited", errorCode: null };
  if (status === 401 || status === 403) return { outcome: "upstream_degraded", errorCode: "supplier_auth_rejected" };
  if (status >= 500 || status === 408 || status === 425) {
    return { outcome: "upstream_unavailable", errorCode: status === 408 ? "supplier_timeout" : "supplier_http_5xx" };
  }
  if (status < 200 || status > 299) {
    return { outcome: "upstream_degraded", errorCode: status >= 300 && status < 400 ? "supplier_redirect_rejected" : "supplier_profile_rejected" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      payload.status !== "OK" || !payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) {
    return { outcome: "upstream_degraded", errorCode: "invalid_profile_payload" };
  }
  return { outcome: "healthy", errorCode: null };
}

export async function readHealthResponse(response, maxBytes = 100000) {
  if (response.status < 200 || response.status > 299) {
    const result = classifyHealthResponse(response.status, null);
    return { ok: false, ...result };
  }
  if (!response.body) return { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" };
  let raw;
  try {
    raw = await readBoundedResponseText(response, maxBytes);
  } catch (error) {
    // A malformed UTF-8 response is a bad supplier payload, not proof of an outage.
    if (error instanceof RangeError || error instanceof TypeError) {
      return { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_payload" };
    }
    return { ok: false, outcome: "upstream_unavailable", errorCode: "supplier_network_error" };
  }
  let payload;
  try { payload = JSON.parse(raw); }
  catch { return { ok: false, outcome: "upstream_degraded", errorCode: "invalid_profile_json" }; }
  const result = classifyHealthResponse(response.status, payload);
  return { ok: result.outcome === "healthy", ...result };
}

export function buildHealthRequest(config) {
  if (config?.auth_secret_name !== "HOMSCARD_API_TOKEN" ||
      config?.auth_header_name !== "api-token") {
    throw new TypeError("Invalid HomsCard authentication configuration");
  }
  const request = buildProfileRequest(String(config.api_base_url ?? ""), String(config.health_path ?? ""));
  return { ...request, authHeader: config.auth_header_name, authPrefix: String(config.auth_prefix ?? "") };
}

export function retryAfterSeconds(headers, nowMs = Date.now()) {
  return parseRetryAfterSeconds(headers?.get?.("Retry-After") ?? null, nowMs);
}
