import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../admin-assistant.js", import.meta.url), "utf8");

function getActionPattern() {
  const match = source.match(/return (\\/.*?\\/i)\\.test\\(command\\)/);
  assert.ok(match, "admin action classifier regex must exist");
  const literal = match[1];
  const lastSlash = literal.lastIndexOf("/");
  return new RegExp(literal.slice(1, lastSlash), literal.slice(lastSlash + 1));
}

test("read-only security review mentioning audit log is not treated as a mutation", () => {
  const pattern = getActionPattern();
  assert.equal(pattern.test("راجع سجل التدقيق والتنبيهات والأحداث الأمنية المتاحة"), false);
  assert.equal(pattern.test("حلل المبيعات والتكاليف من السجلات المتاحة قراءة فقط"), false);
});

test("explicit financial/manual record commands still enter the action preview", () => {
  const pattern = getActionPattern();
  assert.equal(pattern.test("سجل مصروف 500 SYP"), true);
  assert.equal(pattern.test("سجل سلفة 1000 لرهف"), true);
  assert.equal(pattern.test("سجل ملاحظة للمنتج PUBG"), true);
});

test("dedicated financial read-only route remains before the action classifier", () => {
  const financial = source.indexOf("if (isFinancialReadOnlyQuery(clean))");
  const action = source.indexOf("if (!isLikelyAdminAction(clean))");
  assert.ok(financial >= 0 && action > financial);
});
