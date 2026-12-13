import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("storefront copy does not falsely claim all purchases and shipping are disabled", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /تتوفر إمكانية الشراء للمنتجات المعتمدة/);
  assert.match(html, /تظهر المنتجات المعتمدة وأسعارها وتوفرها الفعلي/);
  assert.doesNotMatch(html, /أزرار الشراء والشحن تبقى معطّلة حتى اعتماد الجاهزية/);
  assert.doesNotMatch(html, /لا يتم تفعيل أي شراء أو شحن قبل جاهزية الخدمة واعتمادها/);
});
