import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261203173203_preserve_homscard_order_syp_price_floor.sql", import.meta.url), "utf8");

test("HomsCard order snapshots never undercut the retained product SYP price", () => {
  assert.match(migration, /SELECT p\.price_usd, p\.price_syp, p\.catalog_group/);
  assert.match(migration, /greatest\([\s\S]*round\(current_price \* current_rate\)[\s\S]*coalesce\(current_price_syp, 0\)/);
  assert.match(migration, /new\.total_price_syp := round\(new\.unit_price_syp \* new\.quantity, 2\)/);
});

test("Only HomsCard fixed and variable order pricing is changed", () => {
  assert.match(migration, /product_group IN \('homscard_variable','homscard_fixed'\)/);
  assert.match(migration, /ELSE\s+new\.unit_price_syp := round\(current_price \* current_rate\)/);
  assert.match(migration, /ELSE\\s+new.total_price_syp := round\(current_price \* current_rate \* new\.quantity, 2\)/);
  const executableSql = migration.replace(/--[^\\r\\n]*/g, "");
  assert.doesNotMatch(executableSql, /supplier|dispatch|fulfill|purchase_enabled/i);
});
