/**
 * Read-only exact order_fulfillment context builder for HomsCard evidence.
 *
 * Uses only the named order row. It never searches for the latest attempt,
 * never reads customer/player/delivery data, and never writes to the database.
 */
export async function buildHomsCardEvidenceCandidateInput({
  admin,
  orderId,
  supplierUuid,
  event,
  apiToken,
  hmacSecret = null,
} = {}) {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!admin || typeof admin.from !== "function" ||
      typeof orderId !== "string" || !UUID_RE.test(orderId) ||
      typeof supplierUuid !== "string" || !UUID_RE.test(supplierUuid) ||
      !event || typeof event !== "object") {
    return { ok: false, reason: "invalid_input" };
  }

  let query;
  try {
    query = admin.from("order_fulfillment")
      .select("supplier_id,supplier_order_uuid")
      .eq("order_id", orderId.trim().toLowerCase());
  } catch {
    return { ok: false, reason: "identity_lookup_failed" };
  }
  if (!query || typeof query.maybeSingle !== "function") {
    return { ok: false, reason: "identity_lookup_failed" };
  }

  let result;
  try {
    result = await query.maybeSingle();
  } catch {
    return { ok: false, reason: "identity_lookup_failed" };
  }
  if (result?.error || !result?.data) {
    return { ok: false, reason: "identity_lookup_failed" };
  }

  const row = result.data;
  if (typeof row.supplier_id !== "string" || !UUID_RE.test(row.supplier_id) ||
      typeof row.supplier_order_uuid !== "string" ||
      row.supplier_order_uuid.trim().toLowerCase() !== supplierUuid.trim().toLowerCase()) {
    return { ok: false, reason: "order_fulfillment_identity_mismatch" };
  }

  const method = String(event.method ?? "").toUpperCase();
  const path = String(event.path ?? "");
  if (!((method === "POST" && path.split("?", 1)[0] === "/order.php") ||
        (method === "GET" && path.split("?", 1)[0] === "/check.php"))) {
    return { ok: false, reason: "unsupported_transport_event" };
  }

  return {
    ok: true,
    input: {
      admin,
      orderId: orderId.trim().toLowerCase(),
      supplierId: row.supplier_id.trim().toLowerCase(),
      supplierUuid: supplierUuid.trim().toLowerCase(),
      requestMethod: method,
      requestPath: path,
      transportResponse: {
        http_status: event.http_status,
        response_bytes: event.response_bytes instanceof Uint8Array
          ? event.response_bytes.slice()
          : null,
        response_content_type: event.response_content_type ?? null,
        response_received_at: event.response_received_at ?? null,
      },
      apiToken,
      hmacSecret,
    },
  };
}
