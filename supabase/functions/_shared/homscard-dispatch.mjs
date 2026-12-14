/**
 * Production HomsCard dispatch orchestration.
 * All external effects are injected so the exact production flow can be tested offline.
 */
export async function dispatchHomsCardOrder({
  created, orderId, supplierSku, supplierUuid, quantity, playerId,
  requestSupplier, settleOrder, finalizeUnknown, finalizeRejected,
  normalizeCreate, isConfirmedRejection, logger = (..._args) => {},
}) {
  const checkPath = "/check.php?uuid=1&orders=" + encodeURIComponent(supplierUuid);
  const checkExisting = async () => {
    const checked = await requestSupplier(checkPath, "GET");
    if (checked.http_status !== 200 || checked.payload?.status !== "OK") return null;
    const rows = Array.isArray(checked.payload?.data) ? checked.payload.data :
      checked.payload?.data && typeof checked.payload.data === "object" ? [checked.payload.data] : [];
    return rows.length ? await settleOrder(checked.payload) : null;
  };

  if (created?.duplicate === true) {
    try {
      const result = await checkExisting();
      if (result) return { duplicate: true, ...result };
    } catch (error) {
      logger("HOMSCARD_DUPLICATE_CHECK_FAILED", error);
    }
    return { duplicate: true, status: "awaiting_supplier",
      message: "الطلب مسجل مسبقاً. نتحقق من نفس UUID لمنع أي خصم أو شحن مكرر." };
  }

  try {
    const sent = await requestSupplier("/order.php", "POST", {
      product_id: Number(supplierSku), order_uuid: supplierUuid, qty: quantity,
      ...(playerId ? { player_id: playerId } : {}),
    });
    if (sent.payload?.status === "OK" && sent.payload?.data) {
      const normalized = normalizeCreate(sent.payload, supplierUuid, quantity);
      if (normalized) return await settleOrder(normalized);
      await finalizeUnknown("رد order.php لا يطابق صيغة النجاح/الحالة الموثقة أو ينقصه تحقق السعر/الكمية/التسليم.");
      return { status: "awaiting_supplier",
        message: "وصل رد إنشاء غير مكتمل أو غير مطابق؛ أبقينا الطلب قيد التحقق دون استرداد أو إعادة إرسال." };
    }

    const code = Number(sent.payload?.error?.code);
    if (isConfirmedRejection(code)) {
      const reasons = {
        100: "تعذر تنفيذ الطلب بسبب عدم كفاية رصيد التنفيذ.",
        103: "بيانات اللاعب المطلوبة غير مكتملة؛ رفض المورد الطلب.",
        109: "المنتج غير متاح حالياً.",
        110: "المنتج غير متاح حالياً.",
        112: "الكمية أقل من الحد الأدنى لدى المورد.",
        113: "الكمية أكبر من الحد الأعلى لدى المورد.",
        114: "تم رفض الطلب؛ تتم معالجة الحالة المالية وفق سجل العملية.",
      };
      await finalizeRejected(code, reasons[code]);
      return { status: "rejected", refunded: true, supplier_error_code: code,
        message: "رفض المورد الطلب وتمت معالجة استرداد رصيد الزبون في باران." };
    }
    if (sent.http_status >= 500 || code === 500 || code === 102) {
      const checked = await checkExisting();
      if (checked) return checked;
      await finalizeUnknown("انقطع أو تعذر حسم رد إنشاء الطلب؛ تم فحص UUID ولم تظهر نتيجة مؤكدة.");
      return { status: "awaiting_supplier",
        message: "الطلب قيد التحقق لدى المورد؛ لم نعد إرساله ولم نسترد المبلغ." };
    }
    await finalizeUnknown(String(sent.payload?.error?.message ||
      "لم يصل رد نجاح مؤكد؛ لا يمكن إثبات أن الطلب لم يُنشأ.").slice(0, 500));
    return { status: "awaiting_supplier",
      message: "لم يصل تأكيد نهائي من المورد. أبقينا الطلب قيد التحقق دون إعادة إرسال أو استرداد." };
  } catch (error) {
    logger("HOMSCARD_ORDER_DISPATCH_UNCERTAIN", error);
    try {
      const checked = await checkExisting();
      if (checked) return checked;
    } catch (checkError) {
      logger("HOMSCARD_ORDER_STATUS_CHECK_FAILED", checkError);
    }
    await finalizeUnknown("انقطع الاتصال أثناء الإرسال وتعذر التحقق؛ الطلب معلّق لمنع التكرار.");
    return { status: "awaiting_supplier",
      message: "انقطع الاتصال أثناء الإرسال. حفظنا UUID ونعلّق الطلب للتحقق؛ لا يوجد إعادة إرسال أو استرداد تلقائي." };
  }
}
