import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const privacy = readFileSync(new URL("../privacy.html", import.meta.url), "utf8");

test("privacy policy names the active production hosting and database providers", () => {
  assert.match(privacy, /Cloudflare Pages/);
  assert.match(privacy, /Supabase/);
  assert.doesNotMatch(privacy, /GitHub Pages/);
});

test("privacy policy describes the current internal assistant without claiming OpenAI API processing", () => {
  assert.match(privacy, /قواعد داخلية على الخادم/);
  assert.match(privacy, /لا تستدعي واجهة OpenAI البرمجية لمعالجة المحادثات/);
  assert.doesNotMatch(privacy, /ويستخدم مساعد باران واجهة OpenAI البرمجية لمعالجة/);
});

test("privacy policy does not label the whole active storefront as still being prepared", () => {
  assert.doesNotMatch(privacy, /المتجر ما زال قيد التجهيز/);
});
