import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
const chat = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");
const targetStart = community.indexOf("async function openBaranNotificationTarget");
const targetEnd = community.indexOf("\n}", targetStart);
assert.ok(targetStart >= 0 && targetEnd > targetStart, "notification target handler must exist");
const target = community.slice(targetStart, targetEnd);

test("direct-chat notifications are routed before generic support keyword matching", () => {
  const direct = target.indexOf('if(entityType==="direct_chat")');
  const generic = target.indexOf("const notificationText=");
  assert.ok(direct >= 0 && generic > direct, "direct-chat routing must run before title/body keyword classification");
  assert.ok(target.includes('callAdminApi("POST",{action:"notification_read",notification_id:item.id})'));
  assert.ok(target.includes('sb.rpc("baran_mark_notification_read",{p_notification_id:item.id})'));
});

test("admin direct-chat notification opens the exact conversation without navigating to the admin dashboard", () => {
  assert.ok(chat.includes("window.openBaranDirectChatNotification=async function(item,audience)"));
  assert.ok(chat.includes("return await launchAdmin(String(item.entity_id))"));
  assert.ok(chat.includes('api("GET",{conversation_id:String(id)})'));
  assert.ok(chat.includes("currentConversation=conv.id"));
  assert.ok(chat.includes("drawMessages(detail.messages||[])"));
  assert.ok(!chat.includes('showAdminPanel("user-directory")'));
  assert.ok(!chat.includes('showSection("admin"'));
  assert.ok(!chat.includes("startConversation(c)"));
  assert.ok(chat.includes("openPage(false)"));
});
