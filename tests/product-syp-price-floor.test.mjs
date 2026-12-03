import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261203172951_preserve_homscard_product_syp_price_floor.sql", import.meta.url), "utf8");

test("FX changes update mapped HomsCard product SYP prices only upward", () => {
  assert.match(migration, /greatest\(\s*coalesce\(p\.price_syp, 0\),\s*round\(p\.price_usd \* commercial_rate_new, 2\)\s*\)/);
  assert.match(migration, /AFTER UPDATE OF market_exchange_rate, fx_buffer_percent/);
  assert.match(migration, /sp\.is_preferred = true/);
  assert.match(migration, /lower\(trim\(su\.name\)\) = 'homscard'/);
  assert.match(migration, /p\.category IN \('game', 'app', 'telecom', 'wallet'\)/);
});

test("Product SYP never decreases on product updates, including supplier updates", () => {
  assert.match(migration, /coalesce\(OLD\.price_syp, 0\)/);
  assert.match(migration, /coalesce\(NEW\.price_syp, 0\)/);
  assert.match(migration, /calculated_price_syp/);
});

test("The market exchange rate is not clamped and BARO is excluded from FX repricing", () => {
  assert.doesNotMatch(migration, /greatest\([^\n]*market_exchange_rate/i);
  assert.match(migration, /Only HomsCard-mapped products are repriced/);
  assert.match(migration, /EXISTS \([\s\S]*lower\(trim\(su\.name\)\) = 'homscard'/);
});
