import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261202120000_retire_legacy_supplier_adapters.sql", import.meta.url), "utf8");
const controlCenter = readFileSync(new URL("../baran-ai-control-center.html", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("runtime supplier adapter contract accepts HomsCard only", () => {
  assert.match(migration, /check \(adapter_key = 'homscard'\)/);
  assert.match(migration, /p_adapter_key is distinct from 'homscard'/);
  for (const old of ["rtc_market","flow1st","generic_rest","pending","custom"]) {
    assert.ok(!migration.includes("'" + old + "'"), "legacy adapter remains accepted: " + old);
  }
});

test("orphaned RTC supplier is deleted only after every operational reference is absent", () => {
  assert.match(migration, /exists\(select 1 from public\.supplier_products/);
  assert.match(migration, /exists\(select 1 from private\.baran_supplier_api_configs/);
  assert.match(migration, /exists\(select 1 from private\.baran_supplier_balance_snapshots/);
  assert.match(migration, /exists\(select 1 from private\.baran_supplier_events/);
  assert.match(migration, /exists\(select 1 from private\.baran_supplier_order_attempts/);
  assert.match(migration, /exists\(select 1 from public\.order_fulfillment/);
});

test("retired supplier manager is removed from the current AI control center", () => {
  assert.doesNotMatch(controlCenter, /baran-supplier-manager|data-role="suppliers"/);
});


test("retired supplier AI endpoint has no remaining storefront runtime hook", () => {
  assert.doesNotMatch(index, /baranSupplierAiAsk|baran-supplier-manager|supplierAiQuestion|supplierAiStatus|supplierAiReply|supplierAiCounts|supplierAiSummaryButton|supplierAiAskButton/);
});
