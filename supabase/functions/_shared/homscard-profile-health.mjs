export function parseHomsCardRetryAfterSeconds(value, nowMs = Date.now()) {
  if (!value) return 0;
  const seconds = Number(String(value).trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.ceil(seconds));
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 0;
  return Math.min(3600, Math.max(0, Math.ceil((date - nowMs) / 1000)));
}

export function classifyHomsCardProfileFailure(httpStatus, responseValid) {
  if (httpStatus === 429) return { reachable: true, code: "rate_limited" };
  if (httpStatus === null) return { reachable: false, code: "network_or_timeout" };
  if (httpStatus < 200 || httpStatus >= 300) return { reachable: false, code: "http_" + httpStatus };
  if (!responseValid) return { reachable: false, code: "invalid_profile_response" };
  return { reachable: true, code: "unknown_profile_failure" };
}
