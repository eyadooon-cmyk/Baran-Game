import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const connector = await readFile(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const workspace = await readFile(new URL("../homscard-admin-workspace.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migration-recovery/candidates/20261222140000_homscard_full_catalog_import.sql", import.meta.url), "utf8");
const sync = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");

test("admin registry reads the complete imported set and exposes readiness without customer access", () => {
  assert.match(connector, /action === "import_registry_list"/);
  assert.match(connector, /from\("baran_homscard_import_registry"\)/);
  assert.match(connector, /admin_is_user/);
  assert.match(html, /opsHomsImportRegistryResults/);
  assert.match(workspace, /homscardLoadImportRegistry/);
  assert.match(workspace, /pricing_ready/);
  assert.match(workspace, /delivery_ready/);
  assert.match(workspace, /input_ready/);
});

test("admin stop control never activates customer sale or changes product price", () => {
  assert.match(connector, /action === "import_registry_set_stop"/);
  assert.match(migration, /admin_stopped=p_stopped/);
  assert.match(migration, /admin_enabled=not p_stopped/);
  assert.match(migration, /sale_enabled=false/);
  assert.doesNotMatch(migration, /set price_usd\s*=/i);
  assert.match(workspace, /sale_enabled=false/);
});

test("full catalog importer is serialized, rejects duplicate SKU atomically, and preserves admin decisions", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /HOMSCARD_IMPORT_DUPLICATE_SKU/);
  assert.match(migration, /on conflict \(supplier_id,supplier_sku\) do update set/);
  assert.doesNotMatch(migration, /admin_stopped=excluded\.admin_stopped/);
  assert.doesNotMatch(migration, /sale_enabled=excluded\.sale_enabled/);
  assert.match(sync, /baran_import_homscard_catalog/);
});
