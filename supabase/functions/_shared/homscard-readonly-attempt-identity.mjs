/**
 * Calls the narrowly scoped, read-only HomsCard attempt identity RPC.
 * No writes, supplier requests, settlement, wallet, refund, or dispatch.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validUuid = value => typeof value === "string" && UUID_RE.test(value.trim());

export async function resolveHomsCardAttemptIdentity(admin, input) {
  if (!admin || typeof admin.rpc !== "function" || !input || typeof input !== "object") {
    return { ok: false, reason: "invalid_input" };
  }
  if (!validUuid(input.orderId)) return { ok: false, reason: "invalid_order_id" };
  if (!validUuid(input.supplierId)) return { ok: false, reason: "invalid_supplier_id" };
  if (!validUuid(input.supplierUuid)) return { ok: false, reason: "invalid_supplier_uuid" };

  const { data, error } = await admin.rpc("baran_resolve_homscard_attempt_identity", {
    p_order_id: input.orderId.trim().toLowerCase(),
    p_supplier_id: input.supplierId.trim().toLowerCase(),
    p_supplier_uuid: input.supplierUuid.trim().toLowerCase(),
  });
  if (error) return { ok: false, reason: "identity_lookup_failed" };
  if (!Array.isArray(data)) return { ok: false, reason: "invalid_lookup_result" };
  if (data.length !== 1) return { ok: false, reason: data.length === 0 ? "no_exact_attempt_match" : "multiple_exact_attempt_matches" };

  const row = data[0];
  if (!validUuid(row?.attempt_id) ||
      row.order_id?.toLowerCase() !== input.orderId.trim().toLowerCase() ||
      row.supplier_id?.toLowerCase() !== input.supplierId.trim().toLowerCase() ||
      row.supplier_order_uuid?.toLowerCase() !== input.supplierUuid.trim().toLowerCase()) {
    return { ok: false, reason: "lookup_identity_mismatch" };
  }
  return { ok: true, attemptId: row.attempt_id.toLowerCase() };
}
