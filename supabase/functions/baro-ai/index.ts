import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = "https://baran-game.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function normalize(value: string): string {
  return String(value || "").toLowerCase()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .replace(/\s+/g, " ").trim();
}
function hasAny(value: string, words: string[]): boolean {
  return words.some((word) => value.includes(normalize(word)));
}
function money(value: unknown, currency: "USD" | "SYP"): string {
  if (value === null || value === undefined || value === "") return "غير مسجل";
  const n = Number(value);
  if (!Number.isFinite(n)) return "غير مسجل";
  return currency === "USD" ? "$" + n.toFixed(2) : n.toLocaleString("en-US") + " ل.س";
}
type Product = {
  category_id: string | null;
  group_id: string | null;
  product_name: string;
  input_label: string | null;
  purchase_enabled: boolean;
  sale_price_usd: number | string | null;
  sale_price_syp: number | string | null;
};
function productLines(rows: Product[]): string {
  return rows.map((p) => "• " + p.product_name + " — " +
    money(p.sale_price_usd, "USD") + " / " + money(p.sale_price_syp, "SYP") +
    (p.purchase_enabled ? " — متاحة للطلب" : " — غير متاحة للطلب حالياً")).join("\n");
}
function gameFrom(text: string): string | null {
  const q = normalize(text);
  if (/(فري\s*فاير|فريفاير|free\s*fire|freefire|دايموند|دايموندز)/i.test(q)) return "freefire";
  if (/(ببجي|بجي|pubg|شدات|يوسي|uc|uc mobile)/i.test(q)) return "pubg";
  if (/(جواكر|jawaker|توكن|توكين|مسرع|مسرعات)/i.test(q)) return "jawaker";
  return null;
}
function isNumericFollowup(q: string): boolean {
  return /^(?:و?ال?\s*)?\d+(?:\s*(?:جوهرة|جواهر|شدات|uc|يوسي))?$/i.test(q);
}
function isSensitiveIssue(q: string): string | null {
  if (/(دفعت|حولت|حواله|شام كاش|ايداع|خصم|انخصم|انخصمت|رصيدي نقص|سحب من رصيدي)/.test(q)) return "payment";
  if (/(ما وصل|ما وصلني|ما انشحن|الشحن ما وصل|الشحن ما تم|فشل الشحن|شحنت وما|طلب مكتمل وما)/.test(q)) return "delivery";
  if (/(نسيت كلمه السر|نسيت كلمة المرور|ما عم اقدر فوت|ما بقدر سجل دخول|حسابي مخترق|سرقوا حسابي|تسجيل الدخول)/.test(q)) return "account";
  if (/(مشكله|مشكلة|عطل|خطا|خطأ|ما عم يشتغل|ما بيشتغل|ما عم يفتح)/.test(q)) return "technical";
  return null;
}
function issueLabel(kind: string): string {
  const labels: Record<string,string> = {
    payment: "مراجعة دفعة أو خصم مالي",
    delivery: "مراجعة مشكلة وصول الشحن",
    account: "مراجعة مشكلة الحساب أو تسجيل الدخول",
    technical: "مراجعة مشكلة تقنية في BARO",
    general: "طلب مساعدة من فريق الدعم",
  };
  return labels[kind] || labels.general;
}
function answerFor(
  question: string,
  history: Array<{role: string; content: string}>,
  products: Product[],
  intakeEnabled: boolean,
  orders: Array<Record<string, unknown>>,
): { reply: string; ticketKind?: string } {
  const q = normalize(question);
  const userHistory = history.filter((m) => m.role === "user").slice(-5);
  let lastRelevantGame: string | null = null;
  for (const priorMessage of [...userHistory].reverse()) {
    const candidateGame = gameFrom(priorMessage.content);
    if (candidateGame) { lastRelevantGame = candidateGame; break; }
    const priorText = normalize(priorMessage.content);
    if (/(سعر|اسعار|بكم|قديش|باقة|باقات|جوهرة|جواهر|شدات|توكن|متاح|متوفر)/.test(priorText)) continue;
    break;
  }
  const explicitGame = gameFrom(q);
  const shortFollowup = isNumericFollowup(q) || /^(والتانيه|التاني|الثانيه|الثاني|طيب هي|طيب التانيه|والباقة التانيه)$/i.test(q);
  const game = explicitGame || (shortFollowup ? lastRelevantGame : null);
  const gameNames: Record<string,string> = { freefire: "Free Fire", pubg: "PUBG Mobile", jawaker: "Jawaker" };
  const category = game ? products.filter((p) => p.category_id === game) : [];
  const numbers = q.match(/\d+/g) || [];
  const greetings = /^(مرحبا|اهلا|هلا|السلام عليكم|سلام|هاي|hello|hi|صباح الخير|مسا الخير)/.test(q);
  const wantsOrders = /(طلباتي|طلبي|حالة الطلب|رقم الطلب|وين طلبي|شو صار بطلب|تابع الطلب|متابعة الطلب|تأخر طلبي)/.test(q);
  const wantsPrice = /(سعر|اسعار|بكم|كم|قديش|دولار|ليره|ليرة|تكلف|ثمن|جوهرة|جواهر|شدات|توكن|باقة|باقه|دايموند)/.test(q) ||
    (shortFollowup && numbers.length > 0 && !!lastRelevantGame);
  const wantsAvailability = /(متاح|متوفر|مفتوح|استقبال|فيكن|فيكم|بقدر اطلب|اطلب هلأ|اطلب الان)/.test(q);
  const wantsSteps = /(كيف|طريقه|طريقة|خطوات|اطلب|الطلب|اشحن|الشحن|بدي اشحن)/.test(q);
  const wantsCatalog = /(شو عند|شو في|الالعاب|الالعاب الموجوده|الاقسام|المنتجات|الباقات|كل الباقات|عرض المنتجات)/.test(q);
  const issue = isSensitiveIssue(q);
  const explicitTicket = /(افتح|انشئ|انشاء|سجل|سجّل|اعمل|بدي|اريد).{0,35}(تذكره|تذكرة|طلب دعم|موظف دعم)/.test(q) ||
    /(حولني|حوّلني|حول الموضوع|حول للدعم|تواصل مع الدعم|بدي الدعم|بدي موظف)/.test(q);

  if (greetings) return { reply: "أهلاً فيك 👋 أنا BARO NAVI، دليلك للشحن اليدوي. فيني ساعدك بأسعار الباقات، توفرها، طريقة الطلب، ومتابعة طلباتك. اكتب اسم اللعبة أو سؤالك." };
  if (issue) {
    return {
      reply: "فهمت عليك. هالموضوع لازم يراجعه فريق الدعم مع سجل الطلب أو الحساب. رح أسجّل طلب متابعة للدعم إذا كانت المشكلة واضحة، وما رح أؤكد دفعة أو شحن أو أغيّر أي رصيد. لا ترسل كلمة مرور أو رمز تحقق أو PIN أو صورة حوالة ضمن المحادثة.",
      ticketKind: issue,
    };
  }
  if (explicitTicket) {
    return { reply: "أكيد، رح أحوّل طلبك لفريق الدعم حتى يتابع معك. ما رح أطلب منك أي كلمة مرور أو رمز تحقق.", ticketKind: "general" };
  }
  if (wantsOrders) {
    if (!orders.length) return { reply: "ما لقيت طلبات BARO مسجلة على حسابك حالياً. إذا كنت مرسل طلب وما ظهر، اكتب «افتح تذكرة دعم» حتى نطلب من الفريق التحقق." };
    const latest = orders.slice(0, 4).map((o) =>
      "• المرجع: " + String(o.id).slice(0, 8).toUpperCase() +
      "\n  المنتج: " + String(o.product_name_snapshot ?? "غير محدد") +
      "\n  الحالة: " + String(o.status ?? "غير محددة") +
      "\n  الدفع: " + String(o.payment_status ?? "غير محددة")
    ).join("\n");
    return { reply: "هاي آخر طلبات BARO المسجلة على حسابك:\n" + latest +
      "\nأنا بوضح الحالة المسجلة فقط؛ تأكيد الدفع وتنفيذ الشحن حصراً من فريق المتجر." };
  }
  if (wantsCatalog && !game) return { reply: "قسم BARO بيضم:\n• Free Fire — جواهر\n• PUBG Mobile — شدات وباقات\n• Jawaker — توكنز ومسرّعات\nاكتب اسم اللعبة حتى أعرضلك المنتجات والأسعار المسجلة." };

  let matched: Product[] = [];
  if (game && numbers.length) {
    matched = category.filter((p) => {
      const productNumbers: string[] = normalize(p.product_name).match(/\d+/g) || [];
      return numbers.some((n) => productNumbers.includes(n));
    });
  }
  if (wantsAvailability) {
    if (!intakeEnabled) return { reply: "حالياً استقبال طلبات BARO اليدوية مغلق. فيك تستفسر عن المنتجات والأسعار فقط." };
    if (matched.length) return { reply: matched.map((p) => p.product_name + ": " + (p.purchase_enabled ? "متاحة للطلب حالياً." : "ظاهرة بالكتالوج لكن الطلب عليها غير مفعّل.")).join("\n") };
    if (category.length) return { reply: "استقبال الطلبات مفتوح، لكن توفر كل باقة بيتحدد حسب تفعيلها بالكتالوج. ابعتلي رقم الباقة حتى أتأكدلك منها." };
    return { reply: "استقبال BARO مفتوح حالياً، لكن لازم تحدد اللعبة والباقة حتى أتأكد من توفرها." };
  }
  if (wantsSteps) return { reply: "لطلب شحن يدوي من BARO:\n1. اختار اللعبة والباقة المفعّلة.\n2. اقرأ المعلومات المطلوبة وأدخلها بدقة في نموذج الطلب.\n3. راجع السعر قبل الإرسال.\n4. أرسل الطلب وانتظر مراجعة الفريق وتحديث حالته.\n" +
    (intakeEnabled ? "استقبال الطلبات مفتوح حالياً، والطلب لا يعتبر مكتملاً إلا بعد تنفيذ الشحن وتأكيده من الفريق." : "استقبال الطلبات مغلق حالياً؛ يمكنك تصفح المنتجات والأسعار فقط.") };

  if (wantsPrice) {
    if (matched.length) return { reply: "هاي الباقة المطابقة ضمن كتالوج BARO:\n" + productLines(matched) };
    if (category.length) {
      const priced = category.filter((p) => p.sale_price_usd !== null || p.sale_price_syp !== null);
      if (priced.length) return { reply: "أسعار باقات " + gameNames[game!] + " المسجلة:\n" + productLines(priced) };
      return { reply: "منتجات " + gameNames[game!] + " ظاهرة بالكتالوج، لكن أسعار البيع غير مسجلة حالياً؛ ما رح أعطيك أسعار تقديرية." };
    }
    if (numbers.length) return { reply: "ما لقيت باقة بهالرقم ضمن كتالوج BARO. اكتب اسم اللعبة كمان حتى أبحث بدقة." };
    return { reply: "حتى أعطيك السعر الصحيح، اكتب اسم اللعبة وعدد الجواهر أو الشدات، مثلاً: فري فاير 210 جوهرة." };
  }
  if (game && category.length) return { reply: "هاي منتجات " + gameNames[game] + " الظاهرة بكتالوج BARO:\n" + productLines(category.slice(0, 15)) };
  return { reply: "فيني ساعدك بـ:\n• أسعار وباقات Free Fire وPUBG وJawaker\n• معرفة المنتجات المتاحة للطلب\n• شرح طريقة الشحن اليدوي\n• متابعة طلباتك المسجلة بحسابك\n• تحويل مشكلة واضحة لفريق الدعم\nاكتب اسم اللعبة أو سؤالك بشكل مباشر." };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("Origin");
    if (origin && origin !== allowedOrigin) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return json({ error: "سجّل الدخول لاستخدام مساعد BARO." }, 401);
    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return json({ error: "انتهت الجلسة. سجّل الدخول مجدداً." }, 401);

    let body: { messages?: Array<{ role?: string; content?: string }> };
    try { body = await req.json(); } catch { return json({ error: "الرسالة غير صالحة." }, 400); }
    if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 10) return json({ error: "المحادثة طويلة أو غير صالحة." }, 400);
    const messages = body.messages
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-10)
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content!.trim().slice(0, 1000) }))
      .filter((m) => m.content.length > 0);
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser || messages[messages.length - 1].role !== "user") return json({ error: "أرسل سؤالك أولاً." }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const [productsResult, settingsResult, ordersResult] = await Promise.all([
      admin.from("leo_manual_products").select("category_id,group_id,product_name,input_label,catalog_visible,purchase_enabled,sale_price_usd,sale_price_syp")
        .eq("catalog_visible", true).order("category_id").order("group_id").order("product_name").limit(120),
      admin.from("baro_manual_settings").select("enabled").eq("id", "main").maybeSingle(),
      admin.from("leo_manual_orders").select("id,product_name_snapshot,status,payment_status,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(6),
    ]);
    const errors = [productsResult.error, settingsResult.error, ordersResult.error].filter(Boolean);
    if (errors.length) {
      console.error("baro-ai context query failed", errors.map((e: any) => e.message));
      return json({ error: "تعذر تحميل معلومات BARO حالياً. حاول بعد قليل." }, 500);
    }
    const intakeEnabled = settingsResult.data?.enabled === true;
    const products = (productsResult.data ?? []) as Product[];
    const answer = answerFor(lastUser.content, messages.slice(0, -1), products, intakeEnabled, ordersResult.data ?? []);

    let ticketCode: string | null = null;
    let ticketCreated = false;
    if (answer.ticketKind) {
      const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const subject = issueLabel(answer.ticketKind);
      const safeMessage = "طلب متابعة من BARO NAVI: " + subject + ". يرجى مراجعة الحالة مع العميل عبر قناة الدعم. لم يتم إرفاق بيانات دفع أو كلمات مرور أو معرّفات حساسة.";
      const { data: recent, error: recentError } = await admin.from("customer_feedback")
        .select("id,ticket_code").eq("user_id", user.id).eq("feedback_type", "support")
        .in("status", ["pending", "in_progress"]).gte("created_at", cutoff)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (recentError) {
        console.error("baro-ai ticket lookup failed", recentError.message);
        return json({ error: "تعذر التحقق من تذكرة الدعم. لم يتم تأكيد تسجيلها." }, 500);
      }
      if (recent?.id) {
        ticketCode = recent.ticket_code ?? null;
      } else {
        const { data: inserted, error: insertError } = await admin.from("customer_feedback").insert({
          user_id: user.id,
          feedback_type: "support",
          subject: subject.slice(0, 120),
          message: safeMessage.slice(0, 1800),
          status: "pending",
          priority: answer.ticketKind === "payment" || answer.ticketKind === "account" ? "urgent" : "high",
        }).select("id,ticket_code").single();
        if (insertError || !inserted) {
          console.error("baro-ai ticket creation failed", insertError?.message);
          return json({ error: "ما قدرت سجّل تذكرة الدعم حالياً. ما رح أقول إنها انعملت قبل التأكد." }, 500);
        }
        ticketCode = inserted.ticket_code ?? null;
        ticketCreated = true;
      }
    }
    const reply = answer.ticketKind
      ? answer.reply + (ticketCode ? "\nرقم تذكرة الدعم: " + ticketCode : "\nتم تحويل الموضوع للدعم.")
      : answer.reply;
    console.log("baro-ai internal engine", { user_id: user.id, product_count: products.length, order_count: ordersResult.data?.length ?? 0, ticket_created: ticketCreated });
    return json({ reply, section: "BARO", order_intake_enabled: intakeEnabled, engine: "internal", escalated: !!answer.ticketKind, ticket_code: ticketCode });
  } catch (error) {
    console.error("baro-ai unexpected error", error instanceof Error ? error.message : String(error));
    return json({ error: "صار خطأ مؤقت بمساعد BARO. حاول بعد قليل." }, 500);
  }
});