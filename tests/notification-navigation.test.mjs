import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
const chat = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");
const targetStart = community.indexOf("async function openBaranNotificationTarget");
const targetEnd = community.indexOf("\n}", targetStart);
assert.ok(targetStart >= 0 && targetEnd > targetStart, "notification target handler must exist");
const target = community.slice(targetStart, targetEnd);
const adminChatStart = chat.indexOf("async function launchAdmin(id)");
const adminChatEnd = chat.indexOf("async function launchCustomerNotification", adminChatStart);
assert.ok(adminChatStart >= 0 && adminChatEnd > adminChatStart, "admin direct-chat handler must exist");
const adminChat = chat.slice(adminChatStart, adminChatEnd);

test("direct-chat notifications are routed before generic support keyword matching", () => {
  const direct = target.indexOf('if(entityType==="direct_chat")');
  const generic = target.indexOf("const notificationText=");
  assert.ok(direct >= 0 && generic > direct, "direct-chat routing must run before title/body keyword classification");
  assert.ok(target.includes('callAdminApi("POST",{action:"notification_read",notification_id:item.id})'));
  assert.ok(target.includes('sb.rpc("baran_mark_notification_read",{p_notification_id:item.id})'));
});

test("admin order notifications open the orders workspace instead of overview assistant", () => {
  const orderRoute = target.indexOf('if(isAdmin&&isOrderTarget)');
  const supportRoute = target.indexOf('// Dedicated admin support route');
  assert.ok(orderRoute >= 0 && supportRoute > orderRoute, "admin order route must run before generic admin navigation");
  const route = target.slice(orderRoute, supportRoute);
  assert.ok(route.includes('showAdminPanel("orders")'));
  assert.ok(route.includes('loadAdminPanel("orders")'));
  assert.ok(route.includes('data-notification-entity-id'));
  assert.ok(route.includes("return;"));
  assert.ok(!route.includes('showAdminPanel("overview")'));
});

test("admin direct-chat notification opens the exact conversation without generic navigation", () => {
  assert.ok(chat.includes("window.openBaranDirectChatNotification=async function(item,audience)"));
  assert.ok(chat.includes("return await launchAdmin(String(item.entity_id))"));
  assert.ok(adminChat.includes("openPage(true)"));
  assert.ok(adminChat.includes('api("GET",{conversation_id:String(id)})'));
  assert.ok(adminChat.includes("currentConversation=conv.id"));
  assert.ok(adminChat.includes("drawMessages(detail.messages||[])"));
  assert.ok(!adminChat.includes("showAdminPanel("));
  assert.ok(!adminChat.includes("showSection("));
  assert.ok(!adminChat.includes("startConversation("));
});
