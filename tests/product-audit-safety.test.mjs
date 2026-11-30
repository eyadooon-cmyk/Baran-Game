import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/baran-product-audit/index.ts", import.meta.url), "utf8");

test("product audit authenticates user and administrator before reading products", () => {
  const auth = source.indexOf("auth.getUser(token)");
  const admin = source.indexOf('admin.rpc("admin_is_user"');
  const read = source.indexOf('admin.from("products")');
  assert.ok(auth >= 0 && admin > auth && read > admin);
  assert.match(source, /isAdmin !== true/);
});

test("product audit reads only catalog columns and is read-only", () => {
  assert.match(source, /from\("products"\)\s*\.select\("product_code,name,category,description,price_usd,price_syp,is_active,sort_order,catalog_visible"\)/);
  assert.doesNotMatch(source, /\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
  assert.doesNotMatch(source, /create_order|homscard_.*create_order|\/order\.php/i);
  assert.match(source, /read_only: true/);
});

test("product audit checks duplicates, categories, prices, visibility and ordering", () => {
  for (const marker of ["duplicateNames", "duplicateCodes", "invalidCategories", "missingUsd", "missingSyp", "notVisible", "duplicateOrders"]) {
    assert.ok(source.includes(marker), "missing audit check: " + marker);
  }
});

test("product audit requires the explicit audit action and returns no product mutations", () => {
  assert.match(source, /body\.action !== "audit"/);
  assert.match(source, /engine: "baran-product-audit-v1"/);
  assert.match(source, /review_items/);
});
