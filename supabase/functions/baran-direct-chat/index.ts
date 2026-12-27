import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://baran-game.pages.dev",
  "https://eyadooon-cmyk.github.io",
]);
const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
function headersFor(origin: string | null) {
  return {
    ...corsHeaders,
    "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin)
      ? origin
      : "https://baran-game.pages.dev",
  };
}
function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: headersFor(origin) });
}
function readKeyObject(name: string): string | undefined {
  const raw = Deno.env.get(name);
  if (!raw) return undefined;
  try { return JSON.parse(raw).default; } catch { return undefined; }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rahafCustomerId = "a0abfadb-c66e-4943-95de-ae1b5fc29213";
// This private thread belongs only to the primary BARAN administrator.
const rahafPrivateAdminId = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7";

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const respond = (body: unknown, status = 200) => json(body, status, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: headersFor(origin) });
  if (req.method !== "GET" && req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? readKeyObject("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = readKeyObject("SUPABASE_SECRET_KEYS");
    if (!url || !anonKey || !serviceKey || !(secretKey || serviceKey)) return respond({ error: "Server configuration is incomplete" }, 500);
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return respond({ error: "Authentication required" }, 401);

    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return respond({ error: "Invalid session" }, 401);

    const db = createClient(url, secretKey ?? serviceKey, { global: { headers: { Authorization: `Bearer ${serviceKey}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: adminFlag, error: adminErr } = await db.rpc("admin_is_user", { p_user_id: user.id });
    if (adminErr) return respond({ error: "تعذر التحقق من صلاحيات الحساب." }, 500);
    const isAdmin = adminFlag === true;

    if (!isAdmin) {
      const { data: control, error: controlErr } = await db.from("customer_account_controls").select("status,banned_until").eq("user_id", user.id).maybeSingle();
      if (controlErr) return respond({ error: "تعذر التحقق من حالة الحساب." }, 500);
      if (control?.status === "banned" && (!control.banned_until || new Date(control.banned_until).getTime() > Date.now())) {
        return respond({ error: "هذا الحساب موقوف حالياً. تواصل مع الإدارة." }, 403);
      }
    }

    if (req.method === "GET") {
      const params = new URL(req.url).searchParams;
      if (isAdmin && params.get("action") === "customers") {
        const q = (params.get("q") || "").trim().slice(0, 80);
        let query = db.from("profiles").select("id,full_name,phone,member_code,created_at").order("created_at", { ascending: false }).limit(100);
        if (q) query = query.or(`full_name.ilike.%${q.replace(/[,%()]/g, "")}%,phone.ilike.%${q.replace(/[,%()]/g, "")}%,member_code.ilike.%${q.replace(/[,%()]/g, "")}%`);
        const { data: profiles, error } = await query;
        if (error) return respond({ error: "تعذر تحميل قائمة العملاء." }, 500);
        const visibleProfiles = (profiles || []).filter((p) => p.id !== rahafCustomerId || user.id === rahafPrivateAdminId);
        const ids = visibleProfiles.map((p) => p.id);
        const [{ data: authUsers }, { data: convs }] = await Promise.all([
          db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
          ids.length ? db.from("baran_direct_conversations").select("id,customer_id,last_message,last_message_at").in("customer_id", ids) : Promise.resolve({ data: [] }),
        ]);
        const emailById = new Map((authUsers?.users || []).map((u) => [u.id, u.email || null]));
        const convByUser = new Map((convs || []).map((c) => [c.customer_id, c]));
        return respond({ success: true, customers: visibleProfiles.map((p) => ({ ...p, email: emailById.get(p.id) || null, conversation: convByUser.get(p.id) || null })) });
      }

      const requestedId = params.get("conversation_id");
      if (isAdmin && !requestedId) {
        const { data: convs, error } = await db.from("baran_direct_conversations").select("id,customer_id,started_by,created_at,updated_at,last_message,last_message_at").order("last_message_at", { ascending: false, nullsFirst: false }).limit(100);
        if (error) return respond({ error: "تعذر تحميل المحادثات." }, 500);
        const visibleConversations = (convs || []).filter((c) => c.customer_id !== rahafCustomerId || user.id === rahafPrivateAdminId);
        const ids = visibleConversations.map((c) => c.customer_id);
        const { data: profiles } = ids.length ? await db.from("profiles").select("id,full_name,phone,member_code").in("id", ids) : { data: [] };
        const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
        return respond({ success: true, conversations: visibleConversations.map((c) => ({ ...c, customer: profileMap.get(c.customer_id) || null })) });
      }

      let convQuery = db.from("baran_direct_conversations").select("id,customer_id,started_by,created_at,updated_at,last_message,last_message_at");
      if (requestedId && uuid.test(requestedId)) convQuery = convQuery.eq("id", requestedId);
      else if (!isAdmin) convQuery = convQuery.eq("customer_id", user.id);
      else return respond({ success: true, conversation: null, messages: [] });
      const { data: conv, error: convError } = await convQuery.maybeSingle();
      if (convError) return respond({ error: "تعذر تحميل المحادثة." }, 500);
      if (!conv || (!isAdmin && conv.customer_id !== user.id)) return respond({ success: true, conversation: null, messages: [] });
      if (conv.customer_id === rahafCustomerId && isAdmin && user.id !== rahafPrivateAdminId) return respond({ error: "هذه المحادثة خاصة ولا تملك صلاحية الوصول." }, 403);
      await db.from("baran_direct_messages").update({ read_at: new Date().toISOString() }).eq("conversation_id", conv.id).neq("sender_id", user.id).is("read_at", null);
      const before = params.get("before");\n      const beforeId = params.get("before_id");
      const pageSize = 100;
      let messagesQuery = db.from("baran_direct_messages")
        .select("id,conversation_id,sender_id,sender_role,message,created_at,read_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(pageSize + 1);
      if (before && !Number.isNaN(Date.parse(before))) {\n        if (beforeId && uuid.test(beforeId)) messagesQuery = messagesQuery.or(`created_at.lt.${before},and(created_at.eq.${before},id.lt.${beforeId})`);\n        else messagesQuery = messagesQuery.lt("created_at", before);\n      }
      const { data: messageRows, error: msgError } = await messagesQuery;
      if (msgError) return respond({ error: "تعذر تحميل الرسائل." }, 500);
      const hasMoreMessages = (messageRows || []).length > pageSize;
      const messages = (messageRows || []).slice(0, pageSize).reverse();
      let customer = null;
      if (isAdmin) {
        const { data: profile } = await db.from("profiles").select("full_name,phone,member_code").eq("id", conv.customer_id).maybeSingle();
        const { data: authUser } = await db.auth.admin.getUserById(conv.customer_id);
        customer = { ...profile, email: authUser?.user?.email || null };
      }
      let peerPresence = null;
      if (conv.customer_id === rahafCustomerId) {
        if (isAdmin) {
          const { data } = await db.from("baran_customer_chat_presence").select("last_seen_at")
            .eq("customer_user_id", conv.customer_id).eq("conversation_id", conv.id).maybeSingle();
          peerPresence = data || null;
        } else {
          const { data } = await db.from("baran_admin_chat_presence").select("last_seen_at")
            .eq("conversation_id", conv.id).order("last_seen_at", { ascending: false }).limit(1).maybeSingle();
          peerPresence = data || null;
        }
      }
      return respond({ success: true, conversation: conv, customer, messages: messages || [], has_more: hasMoreMessages, is_admin: isAdmin, peer_presence: peerPresence });
    }

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return respond({ error: "بيانات الطلب غير صالحة." }, 400); }
    if (body.action === "presence") {
      const conversationId = typeof body.conversation_id === "string" ? body.conversation_id : "";
      const sessionId = typeof body.session_id === "string" && uuid.test(body.session_id) ? body.session_id : "";
      if (!conversationId) {
        const table = isAdmin ? "baran_admin_chat_presence" : "baran_customer_chat_presence";
        const userColumn = isAdmin ? "admin_user_id" : "customer_user_id";
        const { error } = await db.from(table).delete().eq(userColumn, user.id);
        if (error) return respond({ error: "تعذر إنهاء حالة المحادثة الخاصة." }, 500);
        return respond({ success: true, active: false });
      }
      if (!uuid.test(conversationId) || !sessionId) return respond({ error: "بيانات حالة المحادثة غير صالحة." }, 400);
      const { data: targetConversation, error: targetError } = await db.from("baran_direct_conversations")
        .select("id,customer_id").eq("id", conversationId).maybeSingle();
      if (targetError) return respond({ error: "تعذر التحقق من المحادثة." }, 500);
      if (isAdmin) {
        if (targetConversation?.customer_id === rahafCustomerId && user.id !== rahafPrivateAdminId) return respond({ error: "هذه المحادثة خاصة بحساب الإدارة الأساسي." }, 403);
        if (targetConversation?.customer_id !== rahafCustomerId) {
          const { error } = await db.from("baran_admin_chat_presence").delete().eq("admin_user_id", user.id);
          if (error) return respond({ error: "تعذر تحديث حالة المحادثة." }, 500);
          return respond({ success: true, active: false });
        }
        const { error: presenceError } = await db.from("baran_admin_chat_presence").upsert({
          admin_user_id: user.id, conversation_id: conversationId, session_id: sessionId,
          last_seen_at: new Date().toISOString()
        }, { onConflict: "admin_user_id" });
        if (presenceError) return respond({ error: "تعذر تفعيل وضع المحادثة الخاصة." }, 500);
        return respond({ success: true, active: true });
      }
      if (user.id !== rahafCustomerId || targetConversation?.customer_id !== user.id) {
        const { error } = await db.from("baran_customer_chat_presence").delete().eq("customer_user_id", user.id);
        if (error) return respond({ error: "تعذر تحديث حالة المحادثة." }, 500);
        return respond({ success: true, active: false });
      }
      const { error: customerPresenceError } = await db.from("baran_customer_chat_presence").upsert({
        customer_user_id: user.id, conversation_id: conversationId, session_id: sessionId,
        last_seen_at: new Date().toISOString()
      }, { onConflict: "customer_user_id" });
      if (customerPresenceError) return respond({ error: "تعذر تفعيل خصوصية المحادثة." }, 500);
      return respond({ success: true, active: true });
    }

    if (body.action === "ensure") {
      if (isAdmin) return respond({ error: "هذا الإجراء مخصص لحساب العميل." }, 403);
      const selection = "id,customer_id,started_by,created_at,updated_at,last_message,last_message_at";
      const { data: existing, error: lookupError } = await db.from("baran_direct_conversations")
        .select(selection).eq("customer_id", user.id).maybeSingle();
      if (lookupError) return respond({ error: "تعذر تحميل محادثتك الحالية." }, 500);
      if (existing) return respond({ success: true, conversation: existing });
      const { data: created, error: createError } = await db.from("baran_direct_conversations")
        .insert({ customer_id: user.id, started_by: user.id }).select(selection).single();
      if (!createError && created) return respond({ success: true, conversation: created });
      if (createError?.code === "23505") {
        const { data: raced } = await db.from("baran_direct_conversations")
          .select(selection).eq("customer_id", user.id).maybeSingle();
        if (raced) return respond({ success: true, conversation: raced });
      }
      return respond({ error: "تعذر تجهيز محادثتك. حاول مجدداً." }, 500);
    }

    if (body.action === "start") {
      if (!isAdmin) return respond({ error: "بدء المحادثة متاح للإدارة فقط." }, 403);
      const customerId = typeof body.customer_id === "string" ? body.customer_id : "";
      if (!uuid.test(customerId) || customerId === user.id) return respond({ error: "حدد حساب عميل صحيح." }, 400);
      if (customerId === rahafCustomerId && user.id !== rahafPrivateAdminId) return respond({ error: "هذه المحادثة خاصة بحساب الإدارة الأساسي." }, 403);
      const { data: target } = await db.auth.admin.getUserById(customerId);
      if (!target?.user) return respond({ error: "العميل غير موجود." }, 404);
      const { data: existing } = await db.from("baran_direct_conversations").select("id").eq("customer_id", customerId).maybeSingle();
      const { data: conv, error } = await db.from("baran_direct_conversations").upsert({ customer_id: customerId, started_by: user.id }, { onConflict: "customer_id" }).select("*").single();
      if (error || !conv) return respond({ error: "تعذر فتح المحادثة." }, 500);
      if (customerId === rahafCustomerId) {
        // Remove any legacy inbox entries for this private conversation; messages remain untouched.
        const { error: cleanupError } = await db.from("baran_notifications").delete()
          .eq("entity_type", "direct_chat").eq("entity_id", conv.id);
        if (cleanupError) console.error("private direct-chat notification cleanup failed", cleanupError.message);
      } else if (!existing) {
        const { error: noticeErr } = await db.from("baran_notifications").insert({
          recipient_id: customerId, audience: "customer", kind: "support_update",
          title: "رسالة مباشرة من إدارة باران",
          body: "بدأت الإدارة محادثة مباشرة معك. اضغط لفتح الرسائل.",
          entity_type: "direct_chat", entity_id: conv.id
        });
        if (noticeErr) console.error("direct-chat start notification failed", noticeErr.message);
      }
      return respond({ success: true, conversation: conv });
    }

    if (body.action === "send") {
      const conversationId = typeof body.conversation_id === "string" ? body.conversation_id : "";
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!uuid.test(conversationId) || message.length < 1 || message.length > 2000) return respond({ error: "اكتب رسالة من 1 إلى 2000 حرف." }, 400);
      const { data: conv, error: convError } = await db.from("baran_direct_conversations").select("id,customer_id").eq("id", conversationId).maybeSingle();
      if (convError || !conv || (!isAdmin && conv.customer_id !== user.id)) return respond({ error: "المحادثة غير موجودة أو لا تملك صلاحية الوصول." }, 404);
      if (conv.customer_id === rahafCustomerId && isAdmin && user.id !== rahafPrivateAdminId) return respond({ error: "هذه المحادثة خاصة ولا تملك صلاحية الإرسال." }, 403);
      const { data: inserted, error: insertError } = await db.from("baran_direct_messages").insert({
        conversation_id: conv.id, sender_id: user.id, sender_role: isAdmin ? "admin" : "customer", message
      }).select("id,conversation_id,sender_id,sender_role,message,created_at,read_at").single();
      if (insertError || !inserted) return respond({ error: "تعذر إرسال الرسالة." }, 500);
      await db.from("baran_direct_conversations").update({ last_message: message.slice(0, 240), last_message_at: inserted.created_at, updated_at: inserted.created_at }).eq("id", conv.id);
      if (conv.customer_id === rahafCustomerId) {
        // The private conversation is intentionally absent from both notification inboxes.
        // Delete only notification records for this exact thread; keep all chat messages and unread state.
        const { error: cleanupError } = await db.from("baran_notifications").delete()
          .eq("entity_type", "direct_chat").eq("entity_id", conv.id);
        if (cleanupError) console.error("private direct-chat notification cleanup failed", cleanupError.message);
      } else {
        const recipients: Array<{ recipient_id: string; audience: string }> = [];
        if (isAdmin) recipients.push({ recipient_id: conv.customer_id, audience: "customer" });
        else {
          const { data: admins } = await db.from("admin_users").select("user_id");
          for (const a of admins || []) if (a.user_id !== user.id) recipients.push({ recipient_id: a.user_id, audience: "admin" });
        }
        if (recipients.length) {
          const title = isAdmin ? "رسالة جديدة من إدارة باران" : "رسالة جديدة من عميل";
          const bodyText = message.length > 430 ? message.slice(0, 427) + "..." : message;
          const { error: noticeErr } = await db.from("baran_notifications").insert(recipients.map((r) => ({
            ...r, kind: "support_update", title, body: bodyText, entity_type: "direct_chat", entity_id: conv.id
          })));
          if (noticeErr) console.error("direct-chat message notification failed", noticeErr.message);
        }
      }
      return respond({ success: true, message: inserted });
    }
    return respond({ error: "عملية غير معروفة." }, 400);
  } catch (error) {
    console.error("baran-direct-chat error", error);
    return respond({ error: "حدث خطأ غير متوقع في المحادثات المباشرة." }, 500);
  }
});