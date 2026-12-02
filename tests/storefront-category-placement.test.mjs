import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261202120000_manager_selected_storefront_categories.sql", import.meta.url), "utf8");
const storefrontUi = await readFile(new URL("../baran-storefront-manager.js", import.meta.url), "utf8");

test("storefront placement is separate from supplier identity and purchase switches", () => {
  assert.match(migration, /create table if not exists public\.storefront_categories/i);
  assert.match(migration, /create table if not exists public\.product_storefront_placements/i);
  assert.match(migration, /supplier_category/);
  assert.match(migration, /local_category/);
  assert.match(migration, /catalog_visible=true/);
  assert.match(migration, /on conflict \(product_id\) do nothing/i);
  assert.match(migration, /PUBG Mobile/);
  assert.match(migration, /Free Fire/);
  assert.match(migration, /سيريتل/);
  assert.match(migration, /p\.catalog_group in \('homscard_fixed','homscard_variable'\)/);
  assert.doesNotMatch(migration, /update public\.products set (category|is_active|catalog_visible)/i);
  assert.match(migration, /admin_users/);
  assert.match(migration, /revoke all on function public\.baran_admin_storefront_manager/);
});

test("storefront manager never enables purchasing when assigning a product", () => {
  assert.match(storefrontUi, /place_product/);
  assert.match(storefrontUi, /is_visible/);
  assert.doesNotMatch(storefrontUi, /purchase_enabled\s*=\s*true|supplier:homscard/);
});
