import { parseHomsCardCheck, normalizeHomsCardCreate } from "../_shared/homscard-validation.mjs";
export { parseHomsCardCheck, normalizeHomsCardCreate };

export function homscardConfirmedRejection(code) {
  const numericCode = Number(code);
  return [100, 103, 109, 110, 112, 113, 114].includes(numericCode);
}

export function retryDelaySeconds(kind, retryAfterHeader) {
  if (kind === "rate_limited") {
    const parsed = Number(retryAfterHeader);
    return Number.isFinite(parsed) ? Math.min(300, Math.max(30, Math.ceil(parsed))) : 60;
  }
  if (kind === "timeout" || kind === "network_error") return 60;
  return 30;
}

export function buildCheckPath(uuid) {
  if (typeof uuid !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid)) {
    throw new TypeError("Invalid supplier order UUID");
  }
  return "/reseller/check.php?uuid=1&orders=" + encodeURIComponent(uuid);
}
