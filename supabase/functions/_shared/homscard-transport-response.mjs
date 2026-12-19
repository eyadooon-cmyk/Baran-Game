/**
 * HomsCard HTTP response reader with opt-in exact-byte capture.
 *
 * Default behavior matches the gateway's former response.text()/JSON.parse()
 * contract. Raw response bytes are returned only when explicitly requested
 * for POST /order.php or GET /check.php. Callers must keep captured bytes
 * in request memory only; this module never logs or persists them. The caller
 * is responsible for not exposing the optional byte buffer outside the request.
 */
export function isHomsCardEvidenceTransportRequest(path, method) {
  const verb = String(method ?? "").toUpperCase();
  const pathname = String(path ?? "").split("?", 1)[0];
  return (verb === "POST" && pathname === "/order.php") ||
    (verb === "GET" && pathname === "/check.php");
}

export async function readHomsCardTransportResponse(response, options = {}) {
  const captureRequested = options.captureRawResponseBytes === true;
  const captureAllowed = captureRequested &&
    isHomsCardEvidenceTransportRequest(options.requestPath, options.requestMethod);

  const responseBytes = new Uint8Array(await response.arrayBuffer());
  const raw = new TextDecoder("utf-8").decode(responseBytes);
  let payload;
  let jsonParseOk = true;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    jsonParseOk = false;
    payload = {};
  }

  const result = { http_status: response.status, payload, json_parse_ok: jsonParseOk, raw_length: raw.length };
  if (captureAllowed) {
    result.response_bytes = responseBytes;
    result.response_content_type = response.headers.get("content-type");
    result.response_received_at = new Date().toISOString();
  }
  return result;
}
