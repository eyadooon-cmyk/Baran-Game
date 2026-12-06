import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");

test("direct chat starts its refresh timer only when the chat opens", () => {
  assert.match(source, /function startChatPolling\(\)/);
  assert.match(source, /function openPage\(isAdmin\)[\s\S]*?app\.classList\.add\("open"\);document\.body\.classList\.add\("baran-chat-page-open"\);startChatPolling\(\)/);
  assert.match(source, /poll=setInterval\([\s\S]*?\},8000\)/);
  assert.doesNotMatch(source, /if\(poll\)clearInterval\(poll\);poll=setInterval/);
});

test("direct chat stops polling on close and while the page is hidden", () => {
  assert.match(source, /function closePage\(\)[\s\S]*?stopChatPolling\(\)/);
  assert.match(source, /document\.addEventListener\("visibilitychange",[\s\S]*?else stopChatPolling\(\)/);
  assert.match(source, /if\(poll\)clearInterval\(poll\);poll=null/);
});

test("direct chat resumes refresh on visibility and preserves the existing admin/customer refresh routes", () => {
  assert.match(source, /if\(document\.visibilityState==="visible"\)\{refreshOpenChat\(\);startChatPolling\(\);\}/);
  assert.match(source, /if\(adminMode&&currentConversation\)void loadThread\(\)/);
  assert.match(source, /else if\(adminMode\)void loadAdminList\(\)/);
  assert.match(source, /else void loadCustomerThread\(\)/);
});
