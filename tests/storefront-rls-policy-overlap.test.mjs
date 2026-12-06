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

const publicReadFix = await readFile(new URL("../supabase/migrations/20261206143443_fix_storefront_public_read_policies_20261206.sql", import.meta.url), "utf8");

test("anonymous storefront SELECT policies never reference the private admin_users table", () => {
  const policy = (name) => {
    const match = publicReadFix.match(new RegExp("CREATE POLICY " + name + "[\\s\\S]*?;", "i"));
    assert.ok(match, "missing policy: " + name);
    return match[0];
  };
  const categoryAnon = policy("storefront_categories_public_read");
  const placementAnon = policy("product_storefront_placements_public_read");
  assert.match(categoryAnon, /FOR SELECT TO anon/i);
  assert.match(placementAnon, /FOR SELECT TO anon/i);
  assert.doesNotMatch(categoryAnon, /admin_users/i);
  assert.doesNotMatch(placementAnon, /admin_users/i);
  assert.match(policy("storefront_categories_authenticated_read"), /admin_users/i);
  assert.match(policy("product_storefront_placements_authenticated_read"), /admin_users/i);
});
