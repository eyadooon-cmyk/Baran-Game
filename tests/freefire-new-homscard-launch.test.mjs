import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261222002000_freefire_new_homscard_diamonds_launch.sql", import.meta.url), "utf8");

test("Free Fire launch is scoped only to the five current HomsCard diamond SKUs", () => {
  for (const sku of ["1621","1622","1623","1624","1625"]) assert.ok(migration.includes("'" + sku + "'"));
  assert.match(migration, /HOMSCARD_1621/);
  assert.match(migration, /HOMSCARD_1625/);
  assert.match(migration, /legacy_skus_changed',false/);
  assert.match(migration, /memberships_changed',false/);
  assert.doesNotMatch(migration, /FREEFIRE_ROBOT_(110|210|583|1188|2420)/);
  assert.doesNotMatch(migration, /'95'|'96'|'92'|'93'|'94'|'483'|'484'/);
});

test("new SKU gates are seeded closed and only enabled after five successful direct audits", () => {
  assert.match(migration, /SELECT 'product', sku, false/);
  assert.match(migration, /v_verified_count <> 5/);
  assert.match(migration, /page_status='success'/);
  assert.match(migration, /updated_at >= now\(\)-interval '30 minutes'/);
  assert.match(migration, /product_type'='package'/);
  assert.match(migration, /available'\)::boolean,false\)=true/);
  assert.match(migration, /jsonb_array_length\(la\.product_data->'params'\)=1/);
  assert.match(migration, /ILIKE '%player id%'/);
  assert.match(migration, /تنفيذ يدوي/);
  assert.match(migration, /is_preferred=true/);
});

test("launch uses the existing five-minute automatic balance poll and does not add health probes or schedules", () => {
  assert.match(migration, /last_balance_check_at < now\(\)-interval '10 minutes'/);
  assert.match(migration, /v_balance\.checked_at < now\(\)-interval '10 minutes'/);
  assert.doesNotMatch(migration, /last_health_check_at/);
  assert.doesNotMatch(migration, /event_type='health_check'/);
  assert.match(migration, /balance_poll_schedule_changed',false/);
  assert.doesNotMatch(migration, /cron\.schedule|pg_cron/);
});

test("new diamond prices use the current supplier audit cost and existing store markup and FX settings", () => {
  assert.match(migration, /unit_cost=\(la\.product_data->>'price'\)::numeric/);
  assert.match(migration, /markup_percent=v_markup/);
  assert.match(migration, /round\(sp\.unit_cost\*\(1\+v_markup\/100\),2\)/);
  assert.match(migration, /v_rate\*\(1\+v_buffer\/100\)\/100/);
  assert.match(migration, /greatest\(/);
});

test("launch preserves legacy products, memberships, global checkout, supplier execution, PUBG and Jawaker", () => {
  assert.match(migration, /supplier_execution_changed',false/);
  assert.match(migration, /store_checkout_changed',false/);
  assert.match(migration, /legacy_skus_changed',false/);
  assert.match(migration, /memberships_changed',false/);
  assert.doesNotMatch(migration, /scope_key IN \('92'|'95'|'483'/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.baran_admin_set_freefire_launch/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.baran_admin_set_freefire_launch/);
});
