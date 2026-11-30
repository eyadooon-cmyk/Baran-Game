import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../admin-assistant.js", import.meta.url), "utf8");
const functionSource = source.match(/function isLikelyAdminAction\(command\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(functionSource, "admin action classifier must exist");
const isLikelyAdminAction = runInNewContext("(" + functionSource + ")");

test("read-only security review mentioning audit log is not treated as a mutation", () => {
  assert.equal(isLikelyAdminAction("راجع سجل التدقيق والتنبيهات والأحداث الأمنية المتاحة"), false);
  assert.equal(isLikelyAdminAction("حلل المبيعات والتكاليف من السجلات المتاحة قراءة فقط"), false);
});

test("explicit financial/manual record commands still enter the action preview", () => {
  assert.equal(isLikelyAdminAction("سجل مصروف 500 SYP"), true);
  assert.equal(isLikelyAdminAction("سجل سلفة 1000 لرهف"), true);
  assert.equal(isLikelyAdminAction("سجل ملاحظة للمنتج PUBG"), true);
});

test("structured create commands and explicit natural-language requests remain actions", () => {
  assert.equal(isLikelyAdminAction("منتج جديد: FF110 | 110 جوهرة | game"), true);
  assert.equal(isLikelyAdminAction("بدي إضافة منتج جديد"), true);
});

test("dedicated financial read-only route remains before the action classifier", () => {
  const financial = source.indexOf("if (isFinancialReadOnlyQuery(clean))");
  const action = source.indexOf("if (!isLikelyAdminAction(clean))");
  assert.ok(financial >= 0 && action > financial);
});
