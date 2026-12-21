/**
 * Return bounded, allow-listed metadata for an invalid HomsCard catalog response.
 * Never include raw response text, credentials, request headers, or customer data.
 */
function boundedHeader(headers, names, maxLength) {
  for (const name of names) {
    const value = headers?.get?.(name);
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, maxLength);
  }
  return null;
}

export function summarizeHomsCardCatalogResponse(response, raw, payload, jsonParseOk) {
  const payloadIsObject = payload !== null && typeof payload === "object" && !Array.isArray(payload);
  const payloadKeys = payloadIsObject
    ? Object.keys(payload).slice(0, 20).map((key) => String(key).slice(0, 64))
    : [];
  const supplierStatus = payloadIsObject ? payload.status : null;
  const supplierErrorCode = payloadIsObject && payload.error && typeof payload.error === "object"
    ? payload.error.code : null;

  return {
    http_status: Number.isInteger(response?.status) ? response.status : null,
    content_type: boundedHeader(response?.headers, ["content-type"], 120),
    response_server: boundedHeader(response?.headers, ["server"], 80),
    request_id: boundedHeader(response?.headers, ["x-request-id", "x-correlation-id", "cf-ray"], 120),
    json_parse_ok: jsonParseOk === true,
    response_body_length: typeof raw === "string" ? raw.length : 0,
    payload_type: Array.isArray(payload) ? "array" : payload === null ? "null" : typeof payload,
    payload_keys: payloadKeys,
    supplier_status: typeof supplierStatus === "string" || typeof supplierStatus === "number"
      ? String(supplierStatus).slice(0, 40) : null,
    supplier_error_code: typeof supplierErrorCode === "string" || typeof supplierErrorCode === "number"
      ? String(supplierErrorCode).slice(0, 40) : null,
  };
}
