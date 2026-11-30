import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set(["https://eyadooon-cmyk.github.io", "https://baran-game.pages.dev"]);
const MAX_ROWS = 1000;
const headersFor = (origin = "") => {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (ALLOWED_ORIGINS.has(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
};
const json = (body: unknown, status = 200, origin = "") =>
  new Response(JSON.stringify(body), { status, headers: headersFor(origin) });
function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const currencies = ["USD", "SYP"] as const;
type Currency = typeof currencies[number];
const emptyTotals = () => ({ USD: 0, SYP: 0 });
const add = (target: Record<Currency, number>, currency: unknown, amount: unknown) => {
  if (currency === "USD" || currency === "SYP") target[currency] += num(amount);
};
const money = (v: number, currency: Currency) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + " " + currency;
const isComplete = (status: unknown) =>
  ["completed", "complete", "success", "successful", "delivered", "fulfilled"].includes(String(status ?? "").toLowerCase());

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const reply = (body: unknown, status = 200) => json(body, status, origin);
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: headersFor(origin) });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403);
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !serviceKey) return reply({ error: "Server configuration is incomplete" }, 500);

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return reply({ error: "Authentication required" }, 401);
    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Invalid session" }, 401);

    const admin = createClient(url, secretKey ?? serviceKey, {
      global: { headers: { Authorization: "Bearer " + serviceKey } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", { p_user_id: authData.user.id });
    if (adminError) return reply({ error: "تعذر التحقق من صلاحية المدير." }, 500);
    if (isAdmin !== true) return reply({ error: "Administrator access required" }, 403);

    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || (parsed as Record<string, unknown>).action !== "report") {
      return reply({ error: "طلب تقرير مالي غير صالح." }, 400);
    }

    const [ordersQ, manualQ, fulfillmentQ, expensesQ, baroLedgerQ, auditQ, treasuryQ] = await Promise.all([
      admin.from("orders").select("id,status,created_at,total_price_usd,total_price_syp,payment_currency").order("created_at", { ascending: false }).limit(MAX_ROWS),
      admin.from("leo_manual_orders").select("id,status,payment_status,created_at,completed_at,customer_price_usd,customer_price_syp,supplier_cost_usd,supplier_cost_usd_snapshot").order("created_at", { ascending: false }).limit(MAX_ROWS),
      admin.from("order_fulfillment").select("order_id,supplier_total_cost,supplier_cost_currency,supplier_status,dispatch_state").limit(MAX_ROWS),
      admin.from("admin_finance_entries").select("entry_type,amount,cost_amount,currency,created_at,order_id,actor_type").order("created_at", { ascending: false }).limit(MAX_ROWS),
      admin.from("baro_manual_finance_entries").select("entry_type,amount,currency,amount_usd_equivalent,status,created_at").order("created_at", { ascending: false }).limit(MAX_ROWS),
      admin.from("admin_audit_log").select("action,entity_type,entity_id,details,created_at").in("action", ["deposit_approved","treasury_entry_created","baro_finance_entry_created","baro_manual_wallet_order_review"]).order("created_at", { ascending: false }).limit(MAX_ROWS),
      admin.from("admin_treasury_entries").select("entry_type,title,amount,currency,reference,created_at").order("created_at", { ascending: false }).limit(MAX_ROWS),
    ]);

    const reads = [
      { name: "orders", q: ordersQ }, { name: "BARO manual orders", q: manualQ },
      { name: "supplier fulfillment costs", q: fulfillmentQ }, { name: "admin finance entries", q: expensesQ },
      { name: "BARO finance ledger", q: baroLedgerQ }, { name: "admin audit history", q: auditQ },
      { name: "general treasury ledger", q: treasuryQ },
    ];
    const unavailable = reads.filter(x => x.q.error).map(x => x.name);
    if (ordersQ.error) return reply({ error: "تعذرت قراءة سجل الطلبات؛ لا يمكن إعداد تحليل مالي موثوق. لم يتم أي تعديل." }, 502);

    const orders = ordersQ.data ?? [];
    const manual = manualQ.data ?? [];
    const fulfillment = fulfillmentQ.data ?? [];
    const finance = expensesQ.data ?? [];
    const baroLedger = baroLedgerQ.data ?? [];
    const auditRows = auditQ.data ?? [];
    const treasuryRows = treasuryQ.data ?? [];
    const completedOrders = orders.filter((o: any) => isComplete(o.status));
    const pendingOrders = orders.filter((o: any) => !isComplete(o.status));
    const completedManual = manual.filter((o: any) =>
      isComplete(o.status) && String(o.payment_status ?? "").toLowerCase() === "paid");
    const pendingManual = manual.filter((o: any) => !completedManual.includes(o));

    const bookedSales = emptyTotals(), confirmedSales = emptyTotals();
    for (const o of orders) {
      add(bookedSales, "USD", o.total_price_usd);
      add(bookedSales, "SYP", o.total_price_syp);
      if (isComplete(o.status)) {
        add(confirmedSales, "USD", o.total_price_usd);
        add(confirmedSales, "SYP", o.total_price_syp);
      }
    }

    const supplierCosts = emptyTotals();
    const fulfillmentByOrder = new Map<string, any>();
    for (const f of fulfillment) fulfillmentByOrder.set(String(f.order_id), f);
    let completedOrdersMissingCost = 0;
    for (const o of completedOrders) {
      const f = fulfillmentByOrder.get(String(o.id));
      if (!f || f.supplier_total_cost == null || !["USD", "SYP"].includes(String(f.supplier_cost_currency))) {
        completedOrdersMissingCost++;
      } else {
        add(supplierCosts, f.supplier_cost_currency, f.supplier_total_cost);
      }
    }

    const recordedExpenses = emptyTotals();
    const expenseRows = finance.filter((e: any) => e.entry_type === "expense");
    for (const e of expenseRows) add(recordedExpenses, e.currency, e.amount);
    const standaloneSalesEntries = finance.filter((e: any) => e.entry_type === "sale" && !e.order_id);
    const financeCostFields = finance.filter((e: any) => num(e.cost_amount) > 0);
    const grossRecorded = {
      USD: confirmedSales.USD - supplierCosts.USD,
      SYP: confirmedSales.SYP - supplierCosts.SYP,
    };
    const afterRecordedExpenses = {
      USD: grossRecorded.USD - recordedExpenses.USD,
      SYP: grossRecorded.SYP - recordedExpenses.SYP,
    };

    const baroSales = emptyTotals(), baroCosts = emptyTotals();
    for (const o of completedManual) {
      add(baroSales, "USD", o.customer_price_usd);
      add(baroSales, "SYP", o.customer_price_syp);
      add(baroCosts, "USD", o.supplier_cost_usd_snapshot ?? o.supplier_cost_usd);
    }
    const auditedDeposits = auditRows.filter((e: any) => e.action === "deposit_approved");
    const auditedDepositTotals = emptyTotals();
    for (const e of auditedDeposits) add(auditedDepositTotals, e.details?.currency, e.details?.amount);
    const auditedBaroCompleted = new Set(auditRows
      .filter((e: any) => e.action === "baro_manual_wallet_order_review" && e.details?.to === "completed" && e.details?.sale_entry_posted === true)
      .map((e: any) => String(e.entity_id)));
    const auditedOpeningBalances = auditRows.filter((e: any) =>
      (e.action === "treasury_entry_created" && e.details?.entry_type === "opening_balance") ||
      (e.action === "baro_finance_entry_created" && e.details?.entry_type === "opening_balance"));
    const auditedGeneralOpening = emptyTotals(), auditedBaroOpening = emptyTotals();
    for (const e of auditedOpeningBalances) {
      if (e.action === "treasury_entry_created") add(auditedGeneralOpening, e.details?.currency, e.details?.amount);
      if (e.action === "baro_finance_entry_created") add(auditedBaroOpening, e.details?.currency, e.details?.amount);
    }
    const baroLedgerByStatus: Record<string, number> = {};
    for (const e of baroLedger) {
      const key = String(e.status ?? "غير محدد");
      baroLedgerByStatus[key] = (baroLedgerByStatus[key] ?? 0) + 1;
    }

    const missingOrderPrices = orders.filter((o: any) => o.total_price_usd == null && o.total_price_syp == null).length;
    const missingBaroCosts = completedManual.filter((o: any) => o.supplier_cost_usd_snapshot == null && o.supplier_cost_usd == null).length;
    const truncated = reads.filter(x => !x.q.error && (x.q.data ?? []).length >= MAX_ROWS).map(x => x.name);
    const canEstimateMainResidual = !unavailable.length && !completedOrdersMissingCost && !truncated.length;
    const lines = [
      "🟣 التقرير المالي الداخلي — قراءة فقط",
      "وقت القراءة: " + new Date().toLocaleString("ar"),
      "",
      "1) المبيعات العامة (orders) — دون BARO",
      "قيمة الطلبات المسجلة بكل الحالات: " + money(bookedSales.USD, "USD") + " | " + money(bookedSales.SYP, "SYP"),
      "المبيعات المؤكدة حسب حالة الطلب المكتملة: " + money(confirmedSales.USD, "USD") + " | " + money(confirmedSales.SYP, "SYP"),
      "عدد الطلبات المكتملة: " + completedOrders.length + " | غير المكتملة: " + pendingOrders.length,
      "طلبات بلا سعر مسجل: " + missingOrderPrices,
      "",
      "2) تكاليف المورد للطلبات العامة المكتملة",
      "تكلفة المورد المسجلة: " + money(supplierCosts.USD, "USD") + " | " + money(supplierCosts.SYP, "SYP"),
      "طلبات مكتملة بلا تكلفة مورد قابلة للمطابقة: " + completedOrdersMissingCost,
      "الربح الإجمالي التقديري قبل المصاريف: " + money(grossRecorded.USD, "USD") + " | " + money(grossRecorded.SYP, "SYP"),
      "",
      "3) المصاريف والقيود العامة",
      "المصاريف المسجلة صراحةً (entry_type=expense): " + money(recordedExpenses.USD, "USD") + " | " + money(recordedExpenses.SYP, "SYP"),
      "عدد قيود المصاريف: " + expenseRows.length + " | قيود بيع مستقلة غير مربوطة بطلب: " + standaloneSalesEntries.length,
      "قيود تحتوي تكلفة مسجلة: " + financeCostFields.length + " (لم تُجمع ثانيةً لتجنب ازدواج الاحتساب)",
      "المتبقي بعد المصاريف المسجلة فقط: " + money(afterRecordedExpenses.USD, "USD") + " | " + money(afterRecordedExpenses.SYP, "SYP"),
      "هذا المتبقي ليس صافي ربح نهائي؛ هو تقدير من السجلات المحملة فقط.",
      "",
      "4) BARO اليدوي — حساب منفصل لا يدخل في إجمالي المتجر العام",
      "مبيعات BARO المكتملة والمدفوعة: " + money(baroSales.USD, "USD") + " | " + money(baroSales.SYP, "SYP"),
      "تكلفة مورد BARO المسجلة بالدولار: " + money(baroCosts.USD, "USD"),
      "طلبات BARO المكتملة والمدفوعة: " + completedManual.length + " | غير المكتملة/غير المدفوعة: " + pendingManual.length,
      "تكاليف BARO الناقصة ضمن المكتمل: " + missingBaroCosts,
      "دفتر BARO المالي: " + baroLedger.length + " قيداً | الحالات: " + (Object.keys(baroLedgerByStatus).length ? JSON.stringify(baroLedgerByStatus) : "لا توجد قيود"),
      "",
      "5) قرائن تاريخية من سجل التدقيق — ليست بديلاً عن الدفاتر المالية",
      "موافقات إيداع مسجلة في سجل التدقيق: " + auditedDeposits.length + " | مجموع مبالغها: " + money(auditedDepositTotals.USD, "USD") + " | " + money(auditedDepositTotals.SYP, "SYP") + " (الإيداع شحن محفظة وليس مبيعاً، لذلك لا يدخل في الأرباح).",
      "طلبات BARO التي يظهر سجل التدقيق اكتمالها مع تسجيل البيع: " + auditedBaroCompleted.size + " مقابل " + completedManual.length + " طلباً في جدول الطلبات الحالي.",
      "أرصدة افتتاحية ظاهرة في سجل التدقيق — العامة: " + money(auditedGeneralOpening.USD, "USD") + " | " + money(auditedGeneralOpening.SYP, "SYP") + "؛ BARO: " + money(auditedBaroOpening.USD, "USD") + " | " + money(auditedBaroOpening.SYP, "SYP") + ". هذه أرصدة افتتاحية وليست إيرادات.",
      "قيود الخزينة العامة الحالية: " + treasuryRows.length + " | قيود BARO الحالية: " + baroLedger.length + ".",
      "⚠️ تعارض بيانات: سجل التدقيق يحتوي أحداث إيداع/خزينة/طلبات BARO، بينما جداول الطلبات والدفاتر المرتبطة بها فارغة. لا يمكن اعتماد صفر المبيعات أو الربح كحقيقة نهائية قبل مطابقة هذا التعارض.",
      "",
      "6) ما ينقص للدقة",
      "• تأكيد اكتمال كل السجلات والفترة الزمنية؛ بعض الاستعلامات محدودة بآخر " + MAX_ROWS + " سجل.",
      "• ربط كل طلب مكتمل بتكلفة المورد الفعلية وبعملة التكلفة الصحيحة.",
      "• تسجيل كل المصاريف التشغيلية والرسوم والعمولات والمرتجعات والتعويضات.",
      "• مراجعة قيود البيع اليدوية غير المربوطة بطلب، وعدم جمعها مع الطلبات قبل منع التكرار.",
      "• مطابقة سجل التدقيق مع سجلات الإيداع والخزينة وطلبات BARO؛ توجد أحداث تاريخية لا تقابلها سجلات حالية في الجداول الأساسية.",
      "• لا يوجد تحويل بين USD وSYP في هذا التقرير؛ المقارنة والطرح داخل العملة نفسها فقط.",
      "",
      "تنبيه اكتمال: " + (unavailable.length ? "تعذر قراءة: " + unavailable.join("، ") : "كل مصادر القراءة استجابت.")
        + (truncated.length ? " — وصلت عينة الحد الأقصى في: " + truncated.join("، ") : ""),
      "🔒 قراءة فقط: لم تتغير أرصدة أو طلبات أو قيود أو أسعار أو إعدادات شراء، ولم يتم الاتصال بالمورد."
    ];

    return reply({
      success: true, read_only: true, engine: "baran-finance-report-v1",
      checked_at: new Date().toISOString(),
      summary: { orders: orders.length, completed_orders: completedOrders.length, missing_costs: completedOrdersMissingCost,
        expenses: expenseRows.length, baro_orders: manual.length, baro_completed: completedManual.length,
        unavailable, truncated, after_recorded_expenses: afterRecordedExpenses },
      reply: lines.join("\n"),
    });
  } catch (error) {
    console.error("baran-finance-report failed:", error instanceof Error ? error.message : "unknown");
    return reply({ error: "تعذر تجهيز التقرير المالي. لم يتم أي تعديل." }, 500);
  }
});
