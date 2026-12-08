import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261208193000_isolate_freefire_launch_controls.sql", import.meta.url),
  "utf8",
);

test("Free Fire launch and stop only modify Free Fire controls and seven approved products", () => {
  assert.match(migration, /\('game','freefire'\)/);
  for (const sku of ["95","96","92","93","94","483","484"]) {
    assert.match(migration, new RegExp("\\('product','" + sku + "'\\)"));
  }
  assert.match(migration, /WHERE product_code IN \([\s\S]*'HOMSCARD_484'/);
  assert.doesNotMatch(migration, /\('game','pubg'\)|\('game','jawaker'\)/);
  assert.doesNotMatch(migration, /scope='store' AND scope_key='checkout'[\s\S]{0,200}UPDATE/i);
  assert.doesNotMatch(migration, /UPDATE private\.baran_supplier_api_configs/i);
});

test("Free Fire launch requires global store and supplier switches to be independently enabled", () => {
  assert.match(migration, /scope='store' AND scope_key='checkout' AND enabled=true/);
  assert.match(migration, /scope='supplier' AND scope_key='homscard' AND enabled=true/);
  assert.match(migration, /NOT v_config\.execution_enabled/);
  assert.match(migration, /supplier_execution_changed',false/);
});

test("Free Fire stop does not disable PUBG, Jawaker, store checkout, or HomsCard execution", () => {
  assert.match(migration, /store_checkout_changed',false/);
  assert.match(migration, /supplier_execution_changed',false/);
  assert.match(migration, /pubg_changed',false/);
  assert.match(migration, /jawaker_changed',false/);
  assert.match(migration, /'pubg_enabled',v_pubg_enabled/);
  assert.match(migration, /'jawaker_enabled',v_jawaker_enabled/);
});

test("Free Fire launch preserves the fresh health, balance, audit, Player ID, and pricing checks", () => {
  assert.match(migration, /last_health_check_at < now\(\)-interval '10 minutes'/);
  assert.match(migration, /last_balance_check_at < now\(\)-interval '10 minutes'/);
  assert.match(migration, /v_balance\.checked_at < now\(\)-interval '10 minutes'/);
  assert.match(migration, /v_balance\.status <> 'ok'/);
  assert.match(migration, /v_verified_count <> 7/);
  assert.match(migration, /la\.page_status='success'/);
  assert.match(migration, /player id/i);
  assert.match(migration, /round\(sp\.unit_cost\*/);
});
