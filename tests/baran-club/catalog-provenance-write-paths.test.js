import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const admin = readFileSync(new URL("../../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const connector = readFileSync(new URL("../../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");

function actionBlock(source, marker, nextMarkers) {
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing action marker: ${marker}`);
  const ends = nextMarkers.map((value) => source.indexOf(value, start + marker.length)).filter((value) => value !== -1);
  const end = ends.length ? Math.min(...ends) : source.length;
  return source.slice(start, end);
}

test("generic admin product write paths remain inventoried and do not accept client provenance", () => {
  const bulk = actionBlock(admin, 'if (body.action === "product_bulk_save")', ['if (body.action === "product_save")']);
  const save = actionBlock(admin, 'if (body.action === "product_save")', ['if (body.action === "product_status")']);
  const status = actionBlock(admin, 'if (body.action === "product_status")', ['if (body.action === "supplier_api_config_save")']);
  const mapping = actionBlock(admin, 'if (body.action === "supplier_product_save")', ['if (body.action === "order_fulfillment_update")']);

  assert.match(bulk, /from\("products"\)\.insert/);
  assert.match(save, /from\("products"\)\.insert/);
  assert.match(save, /from\("products"\)\.update/);
  assert.match(status, /from\("products"\)\s*\n\s*\.update\(\{ is_active:/);
  assert.match(mapping, /from\("supplier_products"\)\.upsert/);

  for (const block of [bulk, save, status, mapping]) {
    assert.doesNotMatch(block, /body\.catalog_fulfillment_class|body\.fulfillment_class/);
  }
});

test("HomsCard quick intake is read-only while prepare_link is a product and mapping write path", () => {
  const quick = actionBlock(connector, 'if (action === "quick_intake")', ['if (action === "prepare_link")']);
  const prepare = actionBlock(connector, 'if (action === "prepare_link")', ['if (action === "profile")']);

  assert.match(quick, /Read-only intake assessment/);
  assert.doesNotMatch(quick, /from\("products"\)\.(insert|update|delete)/);
  assert.doesNotMatch(quick, /from\("supplier_products"\)\.(insert|upsert|update|delete)/);

  assert.match(prepare, /from\("products"\)\.insert/);
  assert.match(prepare, /from\("products"\)\.update/);
  assert.match(prepare, /from\("supplier_products"\)\.insert/);
  assert.match(prepare, /from\("supplier_products"\)\.update/);
  assert.match(prepare, /baran_set_purchase_control/);
  assert.match(prepare, /\(existingMappings \?\? \[\]\)\.length === 1/);
  assert.match(prepare, /existingMappings\[0\]\.is_preferred === true/);
  assert.match(prepare, /inputSchemaReady/);
  assert.match(prepare, /verified\.page_data\?\.text/);
  assert.match(prepare, /\["package","quantity"\]/);
});

test("HomsCard purchase disable path is separately covered as a control and visibility mutation", () => {
  const disable = actionBlock(connector, 'if (action === "set_product_purchase")', ['if (action === "quick_intake")']);
  assert.match(disable, /baran_set_purchase_control/);
  assert.match(disable, /from\("products"\)\.update\(\{ catalog_visible: false \}\)/);
  assert.match(disable, /order_created: false/);
  assert.match(disable, /supplier_order_sent: false/);
  assert.match(disable, /wallet_charged: false/);
});
