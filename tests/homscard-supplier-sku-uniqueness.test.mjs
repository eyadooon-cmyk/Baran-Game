import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261202200000_enforce_supplier_sku_uniqueness.sql", import.meta.url), "utf8");
const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");

test("supplier SKU is unique per supplier while blank legacy SKUs remain allowed", () => {
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS supplier_products_supplier_sku_key/);
  assert.match(migration, /ON public\.supplier_products \(supplier_id, supplier_sku\)/);
  assert.match(migration, /WHERE supplier_sku IS NOT NULL AND btrim\(supplier_sku\) <> ''/);
});

test("duplicate concurrent intake is handled as a conflict and never leaves a second supplier mapping", () => {
  const start = connector.indexOf('if (action === "prepare_link")');
  const end = connector.indexOf('if (!apiToken) return json', start);
  const link = connector.slice(start, end);
  assert.match(link, /linkError\?\.code === "23505"/);
  assert.match(link, /تم ربط رمز SKU هذا بالفعل/);
  assert.match(link, /\.from\("products"\)\.delete\(\)\.eq\("id", created\.id\)/);
});
