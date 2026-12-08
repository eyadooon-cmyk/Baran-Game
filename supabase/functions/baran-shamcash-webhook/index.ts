import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}
function constantTimeHexEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(a) || !/^[a-f0-9]{64}$/.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function verifySignature(raw: string, header: string | null, secret: string): Promise<boolean> {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(header ?? "");
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (!Number.isSafeInteger(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(match[1] + "." + raw));
  return constantTimeHexEqual(hex(new Uint8Array(signed)), match[2]);
}
function safeId(value: unknown, max = 120): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\r\n]/.test(value);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const path = new URL(req.url).pathname.replace(/\/$/, "");
  const eventKind = path.endsWith("/transactions") ? "transactions"
    : path.endsWith("/invoice") ? "invoice" : null;
  if (!eventKind) return json({ error: "Unknown webhook route" }, 404);

  const secret = Deno.env.get("SHAMCASH_WEBHOOK_SIGNING_SECRET");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !serviceKey) return json({ error: "Webhook is not configured" }, 503);

  const raw = await req.text();
  if (raw.length === 0 || new TextEncoder().encode(raw).length > 256_000) {
    return json({ error: "Invalid payload size" }, 413);
  }
  if (!(req.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return json({ error: "JSON required" }, 415);
  }
  if (!await verifySignature(raw, req.headers.get("X-ShamCash-Signature"), secret)) {
    return json({ error: "Invalid webhook signature" }, 401);
  }

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!Array.isArray(payload) || payload.length < 1 || payload.length > 100) {
    return json({ error: "Invalid event batch" }, 400);
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const bodyHash = await sha256(raw);
  const deliveryId = req.headers.get("X-ShamCash-Event-ID");
  if (deliveryId !== null && !safeId(deliveryId, 180)) {
    return json({ error: "Invalid webhook event id" }, 400);
  }
  const rows: Record<string, unknown>[] = [];
  let itemIndex = 0;
  for (const group of payload as any[]) {
    if (!group || typeof group !== "object" || !safeId(group.account_id, 120)) {
      return json({ error: "Invalid account event" }, 400);
    }
    const items = eventKind === "transactions" ? group.transactions : group.invoices;
    if (!Array.isArray(items) || items.length > 100) return json({ error: "Invalid event items" }, 400);
    for (const item of items) {
      if (!item || typeof item !== "object") return json({ error: "Invalid event item" }, 400);
      let eventId: string;
      let details: Record<string, unknown>;
      let tx: string | null = null;
      if (eventKind === "transactions") {
        if (!safeId(item.transaction_id, 120)) return json({ error: "Missing transaction id" }, 400);
        eventId = "tx:" + group.account_id + ":" + item.transaction_id;
        details = {
          account_id: group.account_id,
          transaction_id: item.transaction_id,
          direction: typeof item.direction === "string" ? item.direction.slice(0, 20) : null,
          amount: typeof item.amount === "string" ? item.amount.slice(0, 40) : null,
          currency: typeof item.currency === "string" ? item.currency.slice(0, 8) : null,
          occurred_at: typeof item.occurred_at === "string" ? item.occurred_at.slice(0, 50) : null,
          payment_note_present: typeof item.payment_note === "string" && item.payment_note.length > 0,
        };
      } else {
        if (!safeId(item.invoice_id, 120)) return json({ error: "Missing invoice id" }, 400);
        tx = item.payment && safeId(item.payment.transaction_id, 120) ? item.payment.transaction_id : null;
        eventId = "inv:" + group.account_id + ":" + item.invoice_id + ":" + bodyHash.slice(0, 24);
        details = {
          account_id: group.account_id,
          invoice_id: item.invoice_id,
          invoice_status: typeof item.status === "string" ? item.status.slice(0, 40) : null,
          payment_result: typeof item.payment_result === "string" ? item.payment_result.slice(0, 40) : null,
          transaction_id: tx,
          amount: item.payment && typeof item.payment.amount === "string" ? item.payment.amount.slice(0, 40) : null,
          currency: item.payment && typeof item.payment.currency === "string" ? item.payment.currency.slice(0, 8) : null,
        };
      }
      if (eventId.length > 200) return json({ error: "Event identifier too long" }, 400);
      // The provider delivery ID is stable across retries. Include route and item
      // position because one delivery may contain multiple account events.
      // Canonical transaction identity is shared across both webhook routes.
      // This prevents the same transfer appearing once as a transaction and
      // again as an invoice payment from being recorded as two separate events.
      const stableEventId = eventKind === "transactions"
        ? eventId
        : tx
          ? "tx:" + group.account_id + ":" + tx
          : deliveryId
            ? "invoice:delivery:" + deliveryId + ":" + itemIndex
            : eventId;
      itemIndex++;
      rows.push({
        provider_key: "sham_cash",
        provider_event_id: stableEventId,
        event_type: eventKind,
        processing_status: "review_required",
        payload_sha256: bodyHash,
        safe_details: details,
      });
    }
  }
  if (rows.length < 1 || rows.length > 500) return json({ error: "Invalid event count" }, 400);

  const { data, error } = await db.rpc("baran_receive_shamcash_webhook", { p_rows: rows });
  if (error || !data) {
    console.error("ShamCash webhook persistence failed", error?.code ?? "NO_RPC_DATA");
    return json({ error: "Could not safely record webhook" }, 500);
  }
  return json(data, 200);
});