import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const admin = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const start = admin.indexOf('if (body.action === "product_save")');
const end = admin.indexOf('if (body.action === "product_status")', start);
assert.ok(start >= 0 && end > start, "product_save action must exist");
const save = admin.slice(start, end);

test("explicit SYP retail price is accepted and validated independently from USD reference price", () => {
  assert.match(save, /const explicitSyp = typeof body\\.price_syp === "number" \\? body\\.price_syp : null/);
  assert.match(save, /const hasExplicitSyp = explicitSyp !== null/);
  assert.match(save, /price_syp: syp/);
});

test("editing an existing product without a new SYP value preserves its saved retail price", () => {
  assert.match(save, /select\("price_syp"\)/);
  assert.match(save, /syp = existingProduct\.price_syp === null \? null : Number\(existingProduct\.price_syp\)/);
  assert.match(save, /المنتج لا يملك سعر بيع محفوظاً/);
  assert.doesNotMatch(save, /Math\.round\(Number\(usd\) \* Number\(settings\.exchange_rate\)\)/);
});

test("new products require an explicit SYP retail price and never derive it from FX", () => {
  assert.match(save, /else if \(!hasExplicitSyp && !body\.product_id\)/);
  assert.match(save, /أدخل سعر البيع بالليرة السورية قبل إنشاء المنتج/);
  assert.doesNotMatch(save, /exchange_rate|One-time initial fallback/);
});

test("bulk-created products stay inactive until an administrator assigns a SYP price", () => {
  assert.match(admin, /price_usd: null, price_syp: null, is_active: false/);
});
