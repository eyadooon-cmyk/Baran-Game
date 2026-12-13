import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ui = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("selected game checkout copy does not falsely claim all purchases are disabled", () => {
  assert.match(ui, /مراجعة السعر تتحقق من توفر الشراء/);
  assert.match(ui, /هذا المنتج معتمد في BARAN GAME\. نتحقق من السعر وبيانات الشحن واتصال المورد قبل تنفيذ الطلب/);
  assert.doesNotMatch(ui, /كتالوج مباشر ومعاينة أسعار فقط\. الشراء والشحن متوقفان/);
});

test("selected-product purchase remains gated by the live quote and server purchase controls", () => {
  assert.match(ui, /const purchaseReady=data\.can_create_order===true&&data\.can_purchase===true/);
  assert.match(ui, /if\(!activeProduct\|\|!quote\|\|quote\.can_create_order!==true\|\|quote\.can_purchase!==true\)/);
  assert.match(ui, /action:"homscard_selected_create_order"/);
  assert.match(ui, /action:"homscard_selected_check_order"/);
});

test("legacy package preview copy no longer makes a blanket claim that checkout is disabled", () => {
  assert.match(html, /توفر الشراء يتحدد بعد مراجعة السعر والتحقق من المنتج ومفاتيح التشغيل/);
  assert.doesNotMatch(html, /الشراء والشحن غير مفعّلين حالياً حتى التحقق من المورد ومسار التنفيذ/);
});
