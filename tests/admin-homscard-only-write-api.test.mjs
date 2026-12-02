import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");

test("generic supplier create/update endpoint is retired", () => {
  const block = source.match(/if \(body\.action === "supplier_save"\) \{([\s\S]*?)\n      \}/)?.[1] || "";
  assert.match(block, /410/);
  assert.match(block, /إدارة الموردين العامة متوقفة نهائياً/);
  assert.doesNotMatch(block, /\.insert\(|\.update\(/);
});

test("supplier product cost and input schema writes require the active HomsCard supplier", () => {
  const block = source.slice(source.indexOf('if (body.action === "supplier_product_save")'), source.indexOf('if (body.action === "supplier_api_config_save")'));
  assert.match(block, /from\("suppliers"\)\.select\("id,name,is_active"\)/);
  assert.match(block, /toLowerCase\(\) !== "homscard"/);
  assert.match(block, /approvedSupplier\.is_active !== true/);
  assert.match(block, /from\("supplier_products"\)\.upsert/);
});
