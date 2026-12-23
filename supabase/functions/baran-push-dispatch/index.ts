import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://baran-game.pages.dev",
  "Access-Control-Allow-Headers": "content-type, x-baran-hook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

async function persistDeliveryState(
  admin: ReturnType<typeof createClient>,
  notificationId: string,
  subscriptionId: string,
  values: Record<string, unknown>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await admin.from("baran_push_delivery_logs")
      .update(values)
      .eq("notification_id", notificationId)
      .eq("subscription_id", subscriptionId)
      .select("id")
      .maybeSingle();
    if (!error && data?.id) return true;
    console.error("push delivery state persistence failed", {
      status: values.status,
      attempt: attempt + 1,
      error: error?.message || "delivery row was not updated",
    });
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expected = Deno.env.get("BARAN_PUSH_WEBHOOK_SECRET");
  const supplied = req.headers.get("x-baran-hook-secret");
  if (!expected || !supplied || supplied !== expected) return json({ error: "Unauthorized" }, 401);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const vapidPublic = Deno.env.get("BARAN_VAPID_PUBLIC_KEY");
    const vapidPrivate = Deno.env.get("BARAN_VAPID_PRIVATE_KEY");
    if (!url || !service || !vapidPublic || !vapidPrivate) {
      console.error("push dispatch configuration incomplete");
      return json({ error: "Push sender is not configured" }, 503);
    }
    const body = await req.json().catch(() => null);
    const notificationId = body?.notification_id;
    if (typeof notificationId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)) {
      return json({ error: "Invalid notification id" }, 400);
    }

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: notification, error: notificationError } = await admin
      .from("baran_notifications")
      .select("id,recipient_id,audience,kind,title,body,entity_type,entity_id")
      .eq("id", notificationId).maybeSingle();
    if (notificationError || !notification) return json({ error: "Notification not found" }, 404);

    // Keep Rahaf's direct-chat push private while the admin is actively viewing that exact conversation.
    // The notification row remains in the in-app inbox; only the phone push is suppressed.
    if (notification.audience === "admin" && notification.entity_type === "direct_chat" && notification.entity_id) {
      const { data: rahafConversation, error: rahafConversationError } = await admin
        .from("baran_direct_conversations").select("id")
        .eq("id", notification.entity_id).eq("customer_id", "a0abfadb-c66e-4943-95de-ae1b5fc29213").maybeSingle();
      if (rahafConversationError) {
        console.error("private chat target lookup failed", rahafConversationError.message);
        return json({ error: "Could not verify private chat target" }, 500);
      }
      if (rahafConversation) {
        const activeSince = new Date(Date.now() - 45000).toISOString();
        const { data: activeChat, error: activeChatError } = await admin
          .from("baran_admin_chat_presence").select("admin_user_id")
          .eq("admin_user_id", notification.recipient_id)
          .eq("conversation_id", notification.entity_id)
          .gt("last_seen_at", activeSince).maybeSingle();
        if (activeChatError) {
          console.error("private chat presence lookup failed", activeChatError.message);
          return json({ error: "Could not verify private chat presence" }, 500);
        }
        if (activeChat) {
          console.info("BARAN_PUSH_SKIPPED", { notification_id: notification.id, reason: "private_chat_open" });
          return json({ success: true, sent: 0, reason: "private_chat_open" });
        }
      }
    }

    // Suppress Rahaf's own phone push when she is actively viewing her direct chat with the admin.
    // This affects only the phone push; the in-app notification row remains available in her inbox.
    if (notification.audience === "customer" && notification.entity_type === "direct_chat" && notification.entity_id &&
        notification.recipient_id === "a0abfadb-c66e-4943-95de-ae1b5fc29213") {
      const { data: rahafConversation, error: customerConversationError } = await admin
        .from("baran_direct_conversations").select("id")
        .eq("id", notification.entity_id).eq("customer_id", notification.recipient_id).maybeSingle();
      if (customerConversationError) {
        console.error("private customer chat target lookup failed", customerConversationError.message);
        return json({ error: "Could not verify private customer chat target" }, 500);
      }
      if (rahafConversation) {
        const activeSince = new Date(Date.now() - 45000).toISOString();
        const { data: activeCustomerChat, error: customerPresenceError } = await admin
          .from("baran_customer_chat_presence").select("customer_user_id")
          .eq("customer_user_id", notification.recipient_id)
          .eq("conversation_id", notification.entity_id)
          .gt("last_seen_at", activeSince).maybeSingle();
        if (customerPresenceError) {
          console.error("private customer chat presence lookup failed", customerPresenceError.message);
          return json({ error: "Could not verify private customer chat presence" }, 500);
        }
        if (activeCustomerChat) {
          console.info("BARAN_PUSH_SKIPPED", { notification_id: notification.id, reason: "private_chat_open" });
          return json({ success: true, sent: 0, reason: "private_chat_open" });
        }
      }
    }

    const { data: preferences, error: preferencesError } = await admin.from("baran_notification_preferences")
      .select("support_enabled,wallet_enabled,orders_enabled,offers_enabled,security_enabled,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,timezone")
      .eq("user_id", notification.recipient_id).maybeSingle();
    if (preferencesError) {
      console.error("push preference lookup failed", preferencesError.message);
      return json({ error: "Could not verify notification preferences" }, 503);
    }
    const textForCategory = [notification.kind, notification.title, notification.body, notification.entity_type]
      .filter(Boolean).join(" ").toLowerCase();
    const category = /support|ticket|reply|رسالة|دعم|تذكرة/.test(textForCategory) ? "support"
      : /deposit|wallet|payment|transfer|إيداع|محفظة|حوالة|دفع|رصيد/.test(textForCategory) ? "wallet"
      : /order|top.?up|purchase|طلب|شحن|شراء/.test(textForCategory) ? "orders"
      : /security|login|password|أمان|دخول|حماية/.test(textForCategory) ? "security"
      : /announcement|promotion|offer|coupon|إعلان|عرض|كوبون|خصم/.test(textForCategory) ? "offers" : "general";
    const categoryEnabled = category === "support" ? preferences?.support_enabled
      : category === "wallet" ? preferences?.wallet_enabled
      : category === "orders" ? preferences?.orders_enabled
      : category === "offers" ? preferences?.offers_enabled
      : category === "security" ? preferences?.security_enabled : true;
    if (!["wallet", "security"].includes(category) && categoryEnabled === false) {
      console.info("BARAN_PUSH_SKIPPED", { notification_id: notification.id, reason: "category_muted", category });
      return json({ success: true, sent: 0, reason: "category_muted", category });
    }
    if (preferences?.quiet_hours_enabled && category === "offers") {
      let quiet = false;
      try {
        const timezone = preferences.timezone || "UTC";
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        }).formatToParts(new Date());
        const part = (name: string) => Number(parts.find((item) => item.type === name)?.value || 0);
        const nowMinutes = part("hour") * 60 + part("minute");
        const toMinutes = (value: string) => {
          const [hour, minute] = String(value || "00:00").split(":").map(Number);
          return hour * 60 + minute;
        };
        const start = toMinutes(preferences.quiet_hours_start);
        const end = toMinutes(preferences.quiet_hours_end);
        quiet = start !== end && (start < end
          ? nowMinutes >= start && nowMinutes < end
          : nowMinutes >= start || nowMinutes < end);
      } catch (error) {
        console.warn("invalid quiet-hours timezone; push not muted", error instanceof Error ? error.message : "unknown");
      }
      if (quiet) {
        console.info("BARAN_PUSH_SKIPPED", { notification_id: notification.id, reason: "quiet_hours", category });
        return json({ success: true, sent: 0, reason: "quiet_hours", category });
      }
    }

    const { data: subscriptions, error: subscriptionsError } = await admin
      .from("baran_push_subscriptions")
      .select("id,endpoint,p256dh,auth")
      .eq("user_id", notification.recipient_id);
    if (subscriptionsError) return json({ error: "Could not load subscriptions" }, 500);
    if (!subscriptions?.length) {
      console.info("BARAN_PUSH_SKIPPED", { notification_id: notification.id, reason: "no_subscriptions" });
      return json({ success: true, sent: 0, reason: "no_subscriptions" });
    }

    webpush.setVapidDetails("mailto:support@barangame.example", vapidPublic, vapidPrivate);
    const payload = JSON.stringify({
      title: String(notification.title || "Baran Game").slice(0, 100),
      body: String(notification.body || "لديك إشعار جديد").slice(0, 240),
      url: "./?baran_notification=" + encodeURIComponent(notification.id),
      tag: "baran-" + notification.id,
      notification_id: notification.id,
      entity_type: notification.entity_type,
      entity_id: notification.entity_id,
      kind: notification.kind,
      audience: notification.audience
    });

    let sent = 0, removed = 0, failed = 0, skipped = 0, logPersistenceFailures = 0, acceptedUnrecorded = 0;
    for (const sub of subscriptions) {
      let delivered = false, expired = false, tried = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: claimed, error: claimError } = await admin.rpc("baran_claim_push_delivery", {
          p_notification_id: notification.id,
          p_subscription_id: sub.id,
          p_max_attempts: 5
        });
        if (claimError) {
          console.error("push delivery claim failed", claimError.message);
          failed++;
          break;
        }
        if (!claimed) { skipped++; break; }
        tried = true;
        try {
          await webpush.sendNotification({
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth }
          }, payload, { TTL: 86400 });
          const sentAt = new Date().toISOString();
          const persisted = await persistDeliveryState(admin, notification.id, sub.id, {
            status: "sent", sent_at: sentAt, updated_at: sentAt,
            http_status: 201, error_code: null, last_error: null
          });
          delivered = true;
          if (!persisted) {
            logPersistenceFailures++;
            acceptedUnrecorded++;
            console.error("push accepted by provider but delivery state is not durable", {
              notification_id: notification.id, subscription_id: sub.id
            });
            break;
          }
          sent++;
          break;
        } catch (error) {
          const status = Number((error as { statusCode?: number })?.statusCode || 0);
          const message = status ? "Push provider returned HTTP " + status : "Network delivery error";
          if (status === 404 || status === 410) {
            const expiredAt = new Date().toISOString();
            const persisted = await persistDeliveryState(admin, notification.id, sub.id, {
              status: "expired", http_status: status, error_code: String(status),
              last_error: "Subscription expired", updated_at: expiredAt
            });
            if (!persisted) {
              logPersistenceFailures++;
              break;
            }
            const { error: removeError } = await admin.from("baran_push_subscriptions").delete().eq("id", sub.id);
            if (removeError) {
              logPersistenceFailures++;
              console.error("expired push subscription cleanup failed", removeError.message);
            } else {
              removed++;
            }
            expired = true;
            break;
          }
          const failedAt = new Date().toISOString();
          const persisted = await persistDeliveryState(admin, notification.id, sub.id, {
            status: "failed", http_status: status || null,
            error_code: status ? String(status) : "NETWORK_ERROR",
            last_error: message, updated_at: failedAt
          });
          if (!persisted) {
            logPersistenceFailures++;
            break;
          }
          if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
      if (!delivered && !expired && tried) failed++;
    }
    const result = {
      success: logPersistenceFailures === 0,
      sent,
      accepted_unrecorded: acceptedUnrecorded,
      removed,
      failed,
      skipped,
      log_persistence_failures: logPersistenceFailures,
      retries: 3
    };
    return json(result, logPersistenceFailures > 0 ? 503 : 200);
  } catch (error) {
    console.error("push dispatch error", error instanceof Error ? error.message : String(error));
    return json({ error: "Unexpected push dispatch error" }, 500);
  }
});
