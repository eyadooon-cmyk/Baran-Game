import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sync = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const costPolicy = await readFile(new URL("../supabase/functions/_shared/homscard-cost-sync-policy.mjs", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261205230000_homscard_telecom_margin_two_percent.sql", import.meta.url), "utf8");

test("scheduled cost reconciliation includes only verified game and telecom mappings", () => {
  assert.match(sync, /isEligibleHomsCardAutoCostMapping\(local\)/);
  assert.match(costPolicy, /\["game", "telecom"\]\.includes\(localProduct\.category\)/);
  assert.match(costPolicy, /JAWAKER_PREMIUM_SILVER/);
  assert.match(costPolicy, /JAWAKER_PREMIUM_PLUS/);
  assert.match(sync, /live\.available !== true/);
  assert.match(sync, /Number\.isFinite\(supplierCost\).*supplierCost <= 0/s);
  assert.match(sync, /\.eq\("is_preferred", true\)/);
  assert.match(sync, /\.eq\("currency", "USD"\)/);
  assert.match(sync, /mapped_supplier_cost_updated/);
  assert.doesNotMatch(sync, /local\.category === "wallet"|\["game", "telecom", "wallet"\]/);
});

test("supplier-cost changes preserve the upward-only telecom USD sale price and 2% margin", () => {
  assert.match(migration, /p\.category = 'telecom' THEN 2/);
  assert.match(migration, /greatest\([\s\S]*coalesce\(p\.price_usd, 0\)[\s\S]*round\(NEW\.unit_cost \* 1\.02, 8\)/);
  assert.match(migration, /market_exchange_rate[\s\S]*fx_buffer_percent/);
});

test("migration remains isolated from order execution, wallets, and checkout gateway", () => {
  assert.doesNotMatch(sync, /homscardDispatchOrder|homscard_create_order|baran_create_homscard/);
  assert.doesNotMatch(sync, /from\("orders"\)|wallet_transactions|wallet_charged:\s*true/);
  assert.doesNotMatch(migration, /baran-order-gateway|INSERT INTO public\.orders|UPDATE public\.wallet/);
});
