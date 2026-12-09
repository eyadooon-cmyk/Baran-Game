import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const inspector = await readFile(new URL("../baran-live-inspector.js", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const notifications = await readFile(new URL("../notification-enhancements.js", import.meta.url), "utf8");

test("live inspector is loaded only after admin authorization and only for its section", () => {
  assert.match(loader, /window\.baranAdminModuleAuthorization!==true/);
  assert.match(loader, /"ai-inspector":\["\.\/baran-live-inspector\.js\?v=20261209-inspector-v3"\]/);
  assert.match(index, /data-admin-panel="ai-inspector"/);
  assert.match(index, /showAdminPanel\('ai-inspector'\)/);
  assert.match(lazy, /id==="ai-inspector"[\s\S]{0,400}mountBaranLiveInspector/);
  assert.doesNotThrow(() => new Script(inspector));
  assert.doesNotThrow(() => new Script(loader));
  assert.doesNotThrow(() => new Script(lazy));
});

test("inspector is local and read-only; it never reads customer or financial field values", () => {
  assert.doesNotMatch(inspector, /fetch\s*\(/);
  assert.doesNotMatch(inspector, /\.functions\.invoke|\.from\s*\(/);
  assert.equal((inspector.match(/report\.value/g) || []).length, 2);
  assert.doesNotMatch(inspector, /\b(?:input|control|node)\.value\b/);
  assert.equal((inspector.match(/download\.click\(\)/g) || []).length, 1);
  assert.doesNotMatch(inspector, /(?:scanButton|copyButton|captureButton)\.click\s*\(/);
  assert.match(inspector, /window\.showAdminPanel\(id\)/);
  assert.match(inspector, /getDisplayMedia/);
  assert.match(inspector, /download\.download/);
  assert.match(inspector, /الصورة لا تُرسل تلقائياً/);
  assert.match(inspector, /لم تُقرأ قيم الحقول أو بيانات العملاء أو الأرصدة أو الطلبات/);
  assert.match(inspector, /try \{ return !document\.getElementById\(decodeURIComponent\(target\)\); \}/);
  assert.match(inspector, /brokenImages/);
  assert.match(inspector, /smallTapTargets/);
  assert.match(inspector, /unlabeledLinks/);
  assert.match(inspector, /failedResources/);
  assert.match(inspector, /domReadyMs/);
  assert.match(inspector, /pageLoadMs/);
});

test("live inspector offers a full read-only runtime navigation scan for every admin section", () => {
  assert.match(inspector, /فحص حي لكل أقسام الإدارة/);
  assert.match(inspector, /window\\.showAdminPanel\\(id\\)/);
  assert.match(inspector, /expectedCount: panels\\.length/);
  assert.match(inspector, /passedCount:/);
  assert.match(inspector, /failedCount:/);
  assert.match(inspector, /newRuntimeErrors/);
  assert.match(inspector, /newFailedResources/);
  assert.match(inspector, /لم يتم تنفيذ أي شراء أو اعتماد أو تعديل/);
  assert.doesNotMatch(inspector, /(?:\\.click\\(\\)|\\.submit\\(\\))/);
});


test("notification auth listener tolerates the anonymous startup state before Supabase initializes", () => {
  assert.match(notifications, /typeof sb !== "undefined" && sb\?\.auth\?\.onAuthStateChange/);
  assert.doesNotMatch(notifications, /typeof sb !== "undefined" && sb\.auth\?\.onAuthStateChange/);
  assert.doesNotThrow(() => new Script(notifications));
});
