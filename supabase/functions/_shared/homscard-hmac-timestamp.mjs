export async function allocateHomsCardHmacTimestamp(rpc, method, path) {
  if (typeof rpc !== "function") throw new TypeError("HomsCard timestamp RPC is unavailable");
  if (method !== "GET" && method !== "POST") throw new TypeError("Unsupported HomsCard request method");
  if (typeof path !== "string" || !path.startsWith("/reseller/") || path.length > 2048 ||
      path.includes(String.fromCharCode(10)) || path.includes(String.fromCharCode(13)) || path.includes("#")) {
    throw new TypeError("Invalid HomsCard signing path");
  }
  let result;
  try {
    // Key by endpoint path rather than query string so variable SKU filters do not grow the state table.
    const allocatorPath = path.split("?", 1)[0];
    result = await rpc("baran_allocate_homscard_hmac_timestamp", { p_method: method, p_path: allocatorPath });
  } catch {
    throw new Error("HOMSCARD_HMAC_TIMESTAMP_ALLOCATION_FAILED");
  }
  if (result?.error) throw new Error("HOMSCARD_HMAC_TIMESTAMP_ALLOCATION_FAILED");
  const timestamp = typeof result?.data === "string" ? result.data : String(result?.data ?? "");
  if (!/^[0-9]{10}$/.test(timestamp)) throw new Error("HOMSCARD_HMAC_TIMESTAMP_INVALID");
  const skewSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isSafeInteger(skewSeconds) || skewSeconds > 240) {
    throw new Error("HOMSCARD_HMAC_TIMESTAMP_OUTSIDE_WINDOW");
  }
  return timestamp;
}
