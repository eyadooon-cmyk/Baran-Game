import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../direct-chat.js", import.meta.url), "utf8");
const edgeSource = await readFile(new URL("../supabase/functions/baran-direct-chat/index.ts", import.meta.url), "utf8");

test("direct chat starts its refresh timer only when the chat opens", () => {
  assert.match(source, /function startChatPolling\(\)/);
  assert.ok(source.includes('app.classList.add("open");document.body.classList.add("baran-chat-page-open");startChatPolling();'));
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

test("customer chat reuses its persistent thread and allows first-contact initialization", () => {
  assert.match(source, /async function ensureCustomerConversation\(\)/);
  assert.match(source, /if\(!currentConversation\)await ensureCustomerConversation\(\)/);
  assert.match(source, /const sameMode=adminMode===nextAdmin/);
  assert.match(source, /async function sendMessage\(e\)[\s\S]*?if\(!adminMode&&!currentConversation\)await ensureCustomerConversation\(\)/);
});

test("direct chat includes an emoji picker and mobile-friendly message composer", () => {
  assert.match(source, /bcpEmojiPanel/);
  assert.match(source, /function insertEmoji\(emoji\)/);
  assert.match(source, /ev\.key==="Enter"&&!ev\.shiftKey/);
  assert.match(source, /m\.read_at/);
});

test("direct chat Edge Function allows the active Cloudflare Pages origin and GitHub Pages fallback", () => {
  assert.match(edgeSource, /"https:\/\/baran-game\.pages\.dev"/);
  assert.match(edgeSource, /"https:\/\/eyadooon-cmyk\.github\.io"/);
  assert.match(edgeSource, /function headersFor\(origin: string \| null\)/);
  assert.match(edgeSource, /headers: headersFor\(origin\)/);
  assert.match(edgeSource, /const respond = \(body: unknown, status = 200\) => json\(body, status, origin\)/);
});

test("customer direct chat is a standalone full-screen page with a formal conversation title", () => {
  assert.match(source, /width:100vw;height:100vh;height:100dvh/);
  assert.match(source, /\.customer-page \.bcp-sidebar\{display:none!important\}/);
  assert.match(source, /محادثة الدعم الرسمية/);
  assert.match(source, /القناة الرسمية للتواصل مع إدارة BARAN GAME/);
  assert.match(source, /العودة للمتجر/);
  assert.ok(source.includes("body.baran-chat-page-open> :not(#baranChatApp){display:none!important}"));
  assert.ok(source.includes("body.baran-chat-page-open>#baranChatApp{display:flex!important;position:fixed!important;inset:0!important"));
  assert.ok(source.includes('document.body.classList.add("baran-chat-page-open")'));
  assert.ok(source.includes('function customerTitle(customer)'));
  assert.match(source, /function startConversation\(c\)[\s\S]*?customerTitle\(c\)/);
  assert.match(source, /function closePage\(\)[\s\S]*?classList.remove\("baran-chat-page-open"\)/);
});

test("Rahaf private thread is visible and writable only by the primary administrator", () => {
  assert.match(edgeSource, /const rahafPrivateAdminId = "7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"/);
  assert.match(edgeSource, /visibleProfiles = \(profiles \|\| \[\]\)\.filter\(\(p\) => p\.id !== rahafCustomerId \|\| user\.id === rahafPrivateAdminId\)/);
  assert.match(edgeSource, /visibleConversations = \(convs \|\| \[\]\)\.filter\(\(c\) => c\.customer_id !== rahafCustomerId \|\| user\.id === rahafPrivateAdminId\)/);
  assert.match(edgeSource, /conv\.customer_id === rahafCustomerId && isAdmin && user\.id !== rahafPrivateAdminId/);
  assert.match(edgeSource, /customerId === rahafCustomerId && user\.id !== rahafPrivateAdminId/);
  assert.match(edgeSource, /targetConversation\?\.customer_id === rahafCustomerId && user\.id !== rahafPrivateAdminId/);
});

test("customer accounts can only use their own admin-support conversation, never another customer's thread", () => {
  assert.match(edgeSource, /else if \(!isAdmin\) convQuery = convQuery\.eq\("customer_id", user\.id\)/);
  assert.match(edgeSource, /!isAdmin && conv\.customer_id !== user\.id/);
  assert.match(edgeSource, /if \(isAdmin\) return respond\(\{ error: "هذا الإجراء مخصص لحساب العميل\." \}, 403\)/);
  assert.doesNotMatch(edgeSource, /recipient_customer_id|peer_customer_id|customer_to_customer/);
});

test("direct chat provides natural reply, copy, in-thread search and jump-to-latest tools", () => {
  assert.match(source, /function beginReply\(message\)/);
  assert.match(source, /function clearReply\(\)/);
  assert.match(source, /bcpReplyPreview/);
  assert.match(source, /bcpMessageSearch/);
  assert.match(source, /function filterVisibleMessages\(\)/);
  assert.match(source, /navigator\.clipboard\.writeText/);
  assert.match(source, /bcpJumpLatest/);
  assert.match(source, /bcp-reply-quote/);
  assert.match(source, /replyTarget\?"↪ "/);
});

test("private chat reports peer online and last-seen status without new presence tables", () => {
  assert.match(edgeSource, /let peerPresence = null/);
  assert.match(edgeSource, /baran_customer_chat_presence/);
  assert.match(edgeSource, /baran_admin_chat_presence/);
  assert.match(edgeSource, /peer_presence: peerPresence/);
  assert.match(source, /function updatePeerPresence\(presence,peerLabel\)/);
  assert.match(source, /متصل الآن/);
  assert.match(source, /آخر ظهور منذ/);
});

test("direct chat header is isolated from global storefront hero header styles", () => {
  assert.ok(source.includes("#baranChatApp header.bcp-top{"));
  assert.ok(source.includes("background-image:linear-gradient(110deg,#261831 0%,#1a1222 58%,#24152f 100%)!important"));
  assert.ok(source.includes("#baranChatApp header.bcp-top:before,#baranChatApp header.bcp-top:after{display:none!important"));
  assert.ok(source.includes("#baranChatApp header.bcp-top{height:56px!important;min-height:56px!important"));
});


test("direct chat renders the server-confirmed message immediately before relying on refresh", () => {
  assert.match(source, /let renderedMessages=\[\]/);
  assert.match(source, /renderedMessages=Array\.isArray\(rows\)\?rows\.slice\(\):\[\]/);
  assert.match(source, /const sent=await api\("POST",\{\}, \{action:"send",conversation_id:currentConversation,message\}\);if\(sent\?\.message\?\.id&&!renderedMessages\.some\(m=>m\.id===sent\.message\.id\)\)drawMessages\(\[\.\.\.renderedMessages,sent\.message\]\)/);
});


test("admin chat ignores stale overlapping refresh responses when switching threads", () => {
  assert.match(source, /adminThreadLoadSeq=0/);
  assert.match(source, /const conversationId=currentConversation;[\s\S]*?const seq=\+\+adminThreadLoadSeq/);
  assert.match(source, /seq!==adminThreadLoadSeq\|\|currentConversation!==conversationId\|\|!adminMode/);
  assert.match(source, /if\(seq===adminThreadLoadSeq&&currentConversation===conversationId\)/);
});


test("both sides of direct chat preserve previously received messages when a refresh briefly returns stale history", () => {
  assert.match(source, /function mergeKnownMessages\(rows\)/);
  assert.match(source, /for\(const m of renderedMessages\)\{if\(m\?\.id&&!merged\.has\(m\.id\)\)merged\.set\(m\.id,m\);\}/);
  assert.match(source, /drawMessages\(mergeKnownMessages\(d\.messages\|\|\[\]\)\)/);
  assert.match(source, /if\(sent\?\.message\?\.id&&!renderedMessages\.some\(m=>m\.id===sent\.message\.id\)\)drawMessages\(\[\.\.\.renderedMessages,sent\.message\]\)/);
});

test("admin chat preserves known messages when a stale refresh omits them", () => {
  assert.match(source, /async function loadThread\(\)[\s\S]*?drawMessages\(mergeKnownMessages\(d\.messages\|\|\[\]\)\)/);
  assert.match(source, /async function startConversation\(c\)[\s\S]*?renderedMessages=\[\]/);
  assert.match(source, /if\(!sameMode\|\|adminMode\)\{currentConversation=null;currentCustomer=null;renderedMessages=\[\];\}/);
});

test("opening a different customer notification thread clears the previous thread cache", () => {
  assert.match(source, /async function launchCustomerNotification\(id\)[\s\S]*?renderedMessages=\[\];try\{/);
});


test("direct chat loads the newest page first and exposes older messages through a cursor", () => {
  assert.match(edgeSource, /const pageSize = 100/);
  assert.match(edgeSource, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.ok(edgeSource.includes("messagesQuery.or("));
  assert.match(edgeSource, /has_more: hasMoreMessages/);
  assert.match(source, /async function loadOlderMessages\(\)/);
  assert.match(source, /function syncMessagePaging\(data\)/);
  assert.match(source, /before:olderMessagesCursor,before_id:olderMessagesCursorId/);
  assert.match(source, /thread\.scrollTop<=48/);
});
