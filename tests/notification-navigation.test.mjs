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

test("direct-chat notification handler opens the exact admin conversation or customer thread", () => {
  assert.match(chat, /window\.openBaranDirectChatNotification=async function\(item,audience\)/);
  assert.match(chat, /await launchAdmin\(String\(item\.entity_id\)\)/);
  assert.match(chat, /openPage\(false\)/);
  assert.doesNotMatch(chat, /const old=window\.openBaranNotificationTarget/);
});
