import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

const chat = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");
const endpoint = await readFile(new URL("../supabase/functions/baran-direct-chat/index.ts", import.meta.url), "utf8");
const dispatcher = await readFile(new URL("../supabase/functions/baran-push-dispatch/index.ts", import.meta.url), "utf8");
const adminMigration = await readFile(new URL("../supabase/migrations/20261207000100_rahaf_private_chat_push_suppression.sql", import.meta.url), "utf8");
const customerMigration = await readFile(new URL("../supabase/migrations/20261207000200_rahaf_customer_private_chat_presence.sql", import.meta.url), "utf8");

test("admin heartbeat is restricted to Rahaf's member account", () => {
  assert.match(chat, /currentCustomer\?\.member_code===RAHAF_MEMBER_CODE/);
  assert.match(chat, /const RAHAF_MEMBER_CODE="BG-000004"/);
  assert.match(chat, /setInterval\(\(\)=>\{const stillOpen=/);
  assert.match(chat, /stopRahafPresence\(\)/);
});

test("customer heartbeat is sent only for the visible direct chat and server validates Rahaf identity", () => {
  assert.match(chat, /adminMode\?\(open&&currentCustomer\?\.member_code===RAHAF_MEMBER_CODE\):open/);
  assert.match(chat, /startRahafPresence\(\);\$\("bcpInput"\)\.disabled=false/);
  assert.match(endpoint, /user\.id !== rahafCustomerId \|\| targetConversation\?\.customer_id !== user\.id/);
  assert.match(endpoint, /baran_customer_chat_presence/);
});

test("admin phone push is suppressed only for Rahaf's matching open conversation", () => {
  assert.match(dispatcher, /notification\.audience === "admin"/);
  assert.match(dispatcher, /notification\.entity_type === "direct_chat"/);
  assert.match(dispatcher, /baran_admin_chat_presence/);
  assert.match(dispatcher, /reason: "private_chat_open"/);
});

test("Rahaf customer phone push is suppressed only for her matching open conversation", () => {
  assert.match(dispatcher, /notification\.audience === "customer"/);
  assert.match(dispatcher, /notification\.recipient_id === "a0abfadb-c66e-4943-95de-ae1b5fc29213"/);
  assert.match(dispatcher, /baran_customer_chat_presence/);
});

test("both presence tables are private and Rahaf direct-chat alerts are excluded from both inboxes", () => {
  assert.match(adminMigration, /enable row level security/i);
  assert.match(adminMigration, /revoke all on table public\.baran_admin_chat_presence from public, anon, authenticated/i);
  assert.match(customerMigration, /enable row level security/i);
  assert.match(customerMigration, /revoke all on table public\.baran_customer_chat_presence from public, anon, authenticated/i);
  assert.match(endpoint, /if \(customerId === rahafCustomerId\)/);
  assert.match(endpoint, /if \(conv\.customer_id === rahafCustomerId\)/);
  assert.match(endpoint, /\.delete\(\)[\s\S]*?\.eq\("entity_type", "direct_chat"\)[\s\S]*?\.eq\("entity_id", conv\.id\)/);
  assert.match(endpoint, /baran_direct_messages/);
  assert.match(dispatcher, /private_chat_open/);
});
