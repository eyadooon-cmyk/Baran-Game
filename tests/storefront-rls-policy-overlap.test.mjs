import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261206150000_split_storefront_admin_policies.sql", import.meta.url), "utf8");

test("storefront SELECT has one combined policy per table", () => {
  assert.match(migration, /storefront_categories_public_read[\s\S]*?FOR SELECT TO anon, authenticated/i);
  assert.match(migration, /product_storefront_placements_public_read[\s\S]*?FOR SELECT TO anon, authenticated/i);
  assert.match(migration, /DROP POLICY IF EXISTS storefront_categories_admin_all/i);
  assert.match(migration, /DROP POLICY IF EXISTS product_storefront_placements_admin_all/i);
  assert.doesNotMatch(migration, /FOR ALL TO authenticated/i);
});

test("storefront writes remain admin-only and separated by command", () => {
  for (const table of ["storefront_categories", "product_storefront_placements"]) {
    assert.match(migration, new RegExp(table + "_admin_insert[\\s\\S]*?FOR INSERT TO authenticated", "i"));
    assert.match(migration, new RegExp(table + "_admin_update[\\s\\S]*?FOR UPDATE TO authenticated", "i"));
    assert.match(migration, new RegExp(table + "_admin_delete[\\s\\S]*?FOR DELETE TO authenticated", "i"));
  }
  assert.match(migration, /FROM public\.admin_users a[\s\S]*?a\.user_id = \(SELECT auth\.uid\(\)\)/i);
});
