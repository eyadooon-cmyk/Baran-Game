import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isEligibleHomsCardAutoCostMapping } from "../supabase/functions/_shared/homscard-cost-sync-policy.mjs";

const sync = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");

test("hidden Jawaker subscription products are excluded from automatic supplier cost refresh", () => {
  assert.equal(isEligibleHomsCardAutoCostMapping({
    product_code: "JAWAKER_PREMIUM_SILVER", category: "game",
  }), false);
  assert.equal(isEligibleHomsCardAutoCostMapping({
    product_code: "JAWAKER_PREMIUM_PLUS", category: "game",
  }), false);
});

test("visible game and telecom mappings remain eligible", () => {
  assert.equal(isEligibleHomsCardAutoCostMapping({
    product_code: "JAWAKER_TOKENS", category: "game",
  }), true);
  assert.equal(isEligibleHomsCardAutoCostMapping({
    product_code: "FREEFIRE_ROBOT_110", category: "game",
  }), true);
  assert.equal(isEligibleHomsCardAutoCostMapping({
    product_code: "MTN_4500", category: "telecom",
  }), true);
});

test("wallets, apps, unknown categories, and missing product records remain excluded", () => {
  assert.equal(isEligibleHomsCardAutoCostMapping({ product_code: "WALLET_X", category: "wallet" }), false);
  assert.equal(isEligibleHomsCardAutoCostMapping({ product_code: "APP_X", category: "app" }), false);
  assert.equal(isEligibleHomsCardAutoCostMapping({ product_code: "OTHER_X", category: "subscription" }), false);
  assert.equal(isEligibleHomsCardAutoCostMapping(null), false);
});

test("catalog cost sync fetches product_code and applies the explicit policy before any cost write", () => {
  assert.match(sync, /select\("id,product_code,name,category,price_usd"\)/);
  assert.match(sync, /!isEligibleHomsCardAutoCostMapping\(local\)/);
  assert.ok(sync.indexOf("!isEligibleHomsCardAutoCostMapping(local)") <
    sync.indexOf('.update({ unit_cost: supplierCost, currency: "USD", updated_at: now })'));
});
