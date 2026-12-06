import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

const chat = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");
const endpoint = await readFile(new URL("../supabase/functions/baran-direct-chat/index.ts", import.meta.url), "utf8");
const dispatcher = await readFile(new URL("../supabase/functions/baran-push-dispatch/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261207000100_rahaf_private_chat_push_suppression.sql", import.meta.url), "utf8");

test("only Rahaf's member account starts the private chat heartbeat", () => {
  assert.match(chat, /currentCustomer\?\.member_code===RAHAF_MEMBER_CODE/);
  assert.match(chat, /const RAHAF_MEMBER_CODE="BG-000004"/);
  assert.match(chat, /setInterval\(\(\)=>\{const stillActive=/);
  assert.match(chat, /stopRahafPresence\(\)/);
});

test("presence endpoint is admin-only and validates the exact target conversation", () => {
  assert.match(endpoint, /if \(body\.action === "presence"\)/);
  assert.match(endpoint, /if \(!isAdmin\)/);
  assert.match(endpoint, /targetConversation\?\.customer_id !== rahafCustomerId/);
  assert.match(endpoint, /baran_admin_chat_presence/);
});

test("push dispatcher suppresses only the matching Rahaf admin direct-chat push", () => {
  assert.match(dispatcher, /notification\.audience === "admin"/);
  assert.match(dispatcher, /notification\.entity_type === "direct_chat"/);
  assert.match(dispatcher, /eq\("customer_id", "a0abfadb-c66e-4943-95de-ae1b5fc29213"\)/);
  assert.match(dispatcher, /reason: "private_chat_open"/);
  assert.match(dispatcher, /last_seen_at", activeSince/);
});

test("presence table is private and retains the normal notification inbox record", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.baran_admin_chat_presence from public, anon, authenticated/i);
  assert.match(dispatcher, /baran_notifications/);
});
