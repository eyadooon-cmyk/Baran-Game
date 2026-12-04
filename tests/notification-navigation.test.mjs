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
  assert.match(target, /if\(isAdmin\)await callAdminApi\("POST",\{action:"notification_read",notification_id:item\.id\}\)/);
  assert.match(target, /sb\.rpc\("baran_mark_notification_read",\{p_notification_id:item\.id\}\)/);
});

test("admin direct-chat notification opens the exact conversation without navigating to the admin dashboard", () => {
  assert.match(chat, /window\\.openBaranDirectChatNotification=async function\\(item,audience\\)/);
  assert.match(chat, /await launchAdmin\\(String\\(item\\.entity_id\\)\\)/);
  assert.match(chat, /api\\("GET",\\{conversation_id:String\\(id\\)\\}\\)/);
  assert.match(chat, /currentConversation=conv\\.id/);
  assert.match(chat, /drawMessages\\(detail\\.messages\\|\\|\\[\\]\\)/);
  assert.doesNotMatch(chat, /showAdminPanel\\("user-directory"\\)/);
  assert.doesNotMatch(chat, /showSection\\("admin"/);
  assert.doesNotMatch(chat, /startConversation\\(c\\)/);
  assert.match(chat, /openPage\\(false\\)/);
});
