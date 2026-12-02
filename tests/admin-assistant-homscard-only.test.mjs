import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync(new URL("../supabase/functions/baran-admin-safe-actions/index.ts", import.meta.url), "utf8");
const client = readFileSync(new URL("../admin-assistant.js", import.meta.url), "utf8");

test("admin assistant only loads the approved HomsCard supplier", () => {
  assert.match(edge, /from\("suppliers"\)[\s\S]{0,180}\.ilike\("name","HomsCard"\)/);
});

test("admin assistant cannot create or edit legacy supplier records", () => {
  assert.doesNotMatch(edge, /const newSupplier=command\.match/);
  assert.match(edge, /\["supplier","supplier_create"\]\.includes\(proposal\.target_type\)/);
});

test("supplier product links remain manageable and the old RTC example is gone", () => {
  assert.match(edge, /supplier_product_create/);
  assert.match(edge, /validSupplierProductCreate/);
  assert.doesNotMatch(client, /RTC MARKET/);
  assert.match(client, /HomsCard/);
});
