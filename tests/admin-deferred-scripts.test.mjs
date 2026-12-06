import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const intelligence = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
const experience = await readFile(new URL("../customer-experience-suite.js", import.meta.url), "utf8");
const operations = await readFile(new URL("../admin-operations.js", import.meta.url), "utf8");
const retiredSupplierMigration = await readFile(new URL("../supabase/migrations/20261202190000_drop_retired_syrimarket_catalog.sql", import.meta.url), "utf8");

function scriptTag(path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return index.match(new RegExp("<script\\b([^>]*)src=[\\\"']" + escaped + "[\\\"'][^>]*>"))?.[1] || "";
}

test("large admin-only panels are gated behind server authorization", () => {
  const paths = [
    "./admin-operations.js?v=20261203-name-only-gallery-v1",
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./homscard-intelligence.js?v=20261202-smart-controls-v3",
  ];
  for (const path of paths) {
    assert.ok(loader.includes(path), "Missing gated admin module: "+path);
    assert.ok(!index.includes(path));
  }
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
  assert.doesNotThrow(() => new Script(loader));
  assert.ok(index.includes('<script async src="./baran-admin-module-loader.js?v=20261206-gated-v2"></script>'));
  const adminStyles = [
    "customer-management-redesign.css",
    "admin-command-center.css",
    "finance-center-redesign.css",
    "baran-club-admin-premium.css",
    "admin-dashboard-redesign.css",
    "admin-homscard-only.css",
    "customer-admin-redesign.css",
    "admin-store-support-ui.css"
  ];
  for (const style of adminStyles) {
    assert.ok(loader.includes(style), "Missing gated admin style: "+style);
    assert.ok(!index.includes(style), "Admin style loaded for visitors: "+style);
  }
});

test("deferred panels retain their prerequisites and DOM-ready initialization", () => {
  const analysisTag = loader.indexOf("homscard-analysis.js");
  const intelligenceTag = loader.indexOf("homscard-intelligence.js");
  const configInline = index.indexOf('const SUPABASE_URL=');
  const experienceTag = index.indexOf("customer-experience-suite.js");
  assert.ok(analysisTag >= 0 && analysisTag < intelligenceTag);
  assert.ok(configInline >= 0 && configInline < experienceTag);
  assert.match(intelligence, /document\.addEventListener\("DOMContentLoaded",mount/);
  assert.match(experience, /document\.addEventListener\("DOMContentLoaded"/);
  assert.match(operations, /window\.renderBaranCustomerExperience\(data\|\|\{\}\)/);
});

test("admin panel renderer remains optional until the deferred suite has executed", () => {
  assert.match(operations, /typeof window\.renderBaranCustomerExperience==="function"/);
});

test("retired SyriaMarket catalog code and empty catalog artifacts are removed", () => {
  assert.doesNotMatch(operations, /SyriaMarket|syriaMarket|syrimarket/);
  assert.doesNotMatch(index, /baran-syrimarket|syriaMarket/);
  assert.match(retiredSupplierMigration, /cron\.unschedule/);
  for (const table of [
    "public.syrimarket_catalog_cache",
    "public.syrimarket_catalog_sync_stage",
    "public.syrimarket_catalog_sync_state",
    "public.syrimarket_catalog_page_audit",
    "public.syrimarket_catalog_audit_product_ids",
    "public.syrimarket_catalog_audit_runs",
    "private.syrimarket_catalog_classification_draft",
    "private.syrimarket_catalog_backups",
  ]) assert.ok(retiredSupplierMigration.includes(table), "missing retired table: "+table);
});
