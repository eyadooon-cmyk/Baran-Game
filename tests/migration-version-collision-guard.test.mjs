import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

const migrationDirectory = resolve("supabase/migrations");
const files = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith(".sql"))
  .sort();

const approvedExistingCollisions = new Map([
  ["20261117210000", [
    "20261117210000_baro_player_id_confirmation_and_status_notifications.sql",
    "20261117210000_customer_account_controls.sql",
  ]],
  ["20261127000100", [
    "20261127000100_homscard_automatic_game_cost_mappings.sql",
    "20261127000100_homscard_variable_order_lifecycle.sql",
  ]],
  ["20261127000200", [
    "20261127000200_homscard_fixed_order_lifecycle.sql",
    "20261127000200_new_syp_currency_and_homscard_prices.sql",
  ]],
  ["20261202100000", [
    "20261202100000_allow_telecom_product_category.sql",
    "20261202100000_homscard_catalog_purchase_controls.sql",
  ]],
  ["20261202120000", [
    "20261202120000_manager_selected_storefront_categories.sql",
    "20261202120000_retire_legacy_supplier_adapters.sql",
  ]],
]);

test("no new Supabase migration version collisions are introduced", () => {
  const byVersion = new Map();
  for (const file of files) {
    const match = file.match(/^(\\d{14})_.+\\.sql$/);
    assert.ok(match, "Migration filename must begin with a 14-digit version: " + file);
    const names = byVersion.get(match[1]) || [];
    names.push(file);
    byVersion.set(match[1], names);
  }

  const collisions = [...byVersion.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([version, names]) => [version, names.sort()])
    .sort(([a], [b]) => a.localeCompare(b));
  const expected = [...approvedExistingCollisions.entries()]
    .map(([version, names]) => [version, [...names].sort()])
    .sort(([a], [b]) => a.localeCompare(b));

  assert.deepEqual(
    collisions,
    expected,
    "Migration version collisions must exactly match the five documented legacy groups. Reconcile production history before changing versions.",
  );
});
