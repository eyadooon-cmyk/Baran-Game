import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("legacy PUBG and Free Fire preview screens clearly direct customers to the approved catalog", () => {
  const notice = "هذه شاشة معاينة قديمة ولا تنشئ طلباً. لإتمام الشراء، استخدم المنتج المعتمد من كتالوج المتجر الرئيسي.";
  assert.equal(html.split(notice).length - 1, 2);
  assert.equal(html.split('>واجهة معاينة قديمة</button>').length - 1, 2);
  assert.doesNotMatch(html, /لن يتم إنشاء طلب أو خصم رصيد قبل تفعيل مورد معتمد واختبار الشحن والاسترجاع/);
});

test("legacy preview controls remain disabled and do not replace the real purchase path", () => {
  assert.match(html, /<section id="freeFireStore" class="hidden game-store-page"/);
  assert.match(html, /<section id="pubgStore" class="hidden game-store-page"/);
});
