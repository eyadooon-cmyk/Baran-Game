/**
 * Shared HomsCard status validation used by direct checkout and background reconciliation.
 * Keep ambiguous or incomplete supplier results in unknown state; never settle them as success.
 */
function safeSupplierDiagnostic(value, maxLength = 240) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).replace(/[\\u0000-\\u001f\\u007f]/g, " ").replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim();
  return text ? text.slice(0, maxLength) : null;
}

function cancellationDetails(row) {
  const error = row?.error && typeof row.error === "object" ? row.error : null;
  const code = safeSupplierDiagnostic(row?.error_code ?? row?.code ?? error?.code, 40);
  const message = safeSupplierDiagnostic(
    row?.error_message ?? row?.message ?? row?.reason ?? row?.description ??
    error?.message ?? error?.description,
    240,
  );
  const parts = [];
  if (code) parts.push("code " + code);
  if (message) parts.push(message);
  return {
    supplierErrorCode: code,
    reason: parts.length
      ? "HomsCard cancelled the order (" + parts.join(": ") + ")"
      : "HomsCard confirmed the order was cancelled; supplier provided no cancellation detail",
  };
}

export function parseHomsCardCheck(payload, expectedUuid) {
  if (!payload || payload.status !== "OK" || !Array.isArray(payload.data)) {
    return { kind: "unknown", reason: "Malformed or unsuccessful supplier response" };
  }
  const expected = String(expectedUuid ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expected)) {
    return { kind: "unknown", reason: "Expected supplier UUID is missing or invalid" };
  }
  const matchingRows = payload.data.filter((item) =>
    item && String(item.order_uuid ?? "").toLowerCase() === expected
  );
  if (matchingRows.length === 0) {
    return { kind: "unknown", reason: "Supplier response did not contain the exact order UUID" };
  }
  if (matchingRows.length !== 1) {
    return { kind: "unknown", reason: "Supplier response contained duplicate records for the exact order UUID" };
  }
  const row = matchingRows[0];

  const status = String(row.status ?? "").toLowerCase();
  const rawSupplierOrderId = typeof row.order_id === "string" ? row.order_id.trim() : "";
  const supplierOrderId = rawSupplierOrderId && rawSupplierOrderId.length <= 160 ? rawSupplierOrderId : null;
  if (status === "pending") {
    return { kind: "pending", supplierOrderId: supplierOrderId || null };
  }
  if (status === "cancelled") {
    return { kind: "failed", supplierOrderId: supplierOrderId || null, ...cancellationDetails(row) };
  }
  if (status !== "completed") return { kind: "unknown", reason: "Unrecognized supplier order status" };

  const totalCost = Number(row.price);
  const quantity = Number(row.quantity);
  const delivery = typeof row.delivery === "string" ? row.delivery.trim() : "";
  if (!/^HC-[A-Za-z0-9-]{1,140}$/i.test(supplierOrderId ?? "") ||
      !Number.isFinite(totalCost) || totalCost <= 0 ||
      !Number.isSafeInteger(quantity) || quantity < 1 ||
      !delivery || delivery.length > 2000) {
    return { kind: "unknown", reason: "Completed response is missing a valid HomsCard reference, positive cost, quantity, or delivery confirmation" };
  }

  const normalizedDelivery = delivery.toLowerCase().replace(/[\s.!؟?،,:;_-]+/g, " ").trim();
  const nonFinalMessages = new Set([
    "processing", "processing order", "pending", "pending order", "in progress",
    "order in progress", "order is processing", "order is being processed",
    "your order is being processed", "please wait",
    "قيد المعالجة", "قيد التنفيذ", "قيد التحقق", "جاري المعالجة",
    "جاري التنفيذ", "الطلب قيد المعالجة", "الطلب قيد التنفيذ",
    "الطلب قيد التحقق", "يرجى الانتظار",
  ]);
  if (nonFinalMessages.has(normalizedDelivery)) {
    return { kind: "unknown", reason: "Supplier status says completed but delivery text still describes processing; keep the order under verification" };
  }
  return { kind: "completed", supplierOrderId, totalCost, quantity, delivery };
}


/**
 * Normalize order.php's object response through the same supplier identity and
 * completion requirements used for check.php results.
 */
export function normalizeHomsCardCreate(payload, expectedUuid, expectedQuantity) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(expectedUuid ?? "").trim()) ||
      !payload || payload.status !== "OK" || !payload.data ||
      typeof payload.data !== "object" || Array.isArray(payload.data)) return null;
  const row = payload.data;
  const status = String(row.status ?? "").toLowerCase();
  const supplierOrderId = typeof row.order_id === "string" ? row.order_id.trim() : "";
  if (status === "pending" || status === "cancelled") {
    return {
      status: "OK",
      data: [{
        order_uuid: expectedUuid,
        order_id: supplierOrderId && supplierOrderId.length <= 160 ? supplierOrderId : null,
        status,
        ...(status === "cancelled" ? {
          error_code: row.error_code ?? row.code ?? row.error?.code ?? null,
          error_message: row.error_message ?? row.message ?? row.reason ?? row.description ??
            row.error?.message ?? row.error?.description ?? null,
        } : {}),
      }],
    };
  }
  if (status !== "completed") return null;
  const quantity = Number(row.quantity);
  const price = Number(row.price);
  const delivery = typeof row.delivery === "string" ? row.delivery.trim() : "";
  if (!/^HC-[A-Za-z0-9-]{1,140}$/i.test(supplierOrderId) ||
      !Number.isSafeInteger(quantity) || quantity !== expectedQuantity ||
      !Number.isFinite(price) || price <= 0 || !delivery || delivery.length > 2000) return null;
  return {
    status: "OK",
    data: [{
      order_uuid: expectedUuid,
      order_id: supplierOrderId,
      status: "completed",
      price,
      quantity,
      delivery,
    }],
  };
}
