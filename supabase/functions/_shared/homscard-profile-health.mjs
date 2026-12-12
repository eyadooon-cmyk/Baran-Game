export function parseHomsCardRetryAfterSeconds(value: string | null, nowMs = Date.now()): number {
  if (!value) return 0;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.ceil(seconds));
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 0;
  return Math.min(3600, Math.max(0, Math.ceil((date - nowMs) / 1000)));
}

export function classifyHomsCardProfileFailure(httpStatus: number | null, responseValid: boolean): {
  reachable: boolean;
  code: string;
} {
  if (httpStatus === 429) return { reachable: true, code: "rate_limited" };
  if (httpStatus === null) return { reachable: false, code: "network_or_timeout" };
  if (httpStatus < 200 || httpStatus >= 300) return { reachable: false, code: "http_" + httpStatus };
  if (!responseValid) return { reachable: false, code: "invalid_profile_response" };
  return { reachable: true, code: "unknown_profile_failure" };
}
