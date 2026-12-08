import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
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
    "./customer-experience-suite.js?v=20261119-customer-experience-separated-v2",
    "./finance-treasury.js?v=20261127-new-syp-v2",
    "./finance-pricing.js?v=20261203-usd-product-margin-v1",
    "./admin-operations.js?v=20261208-core-split-v1",
    "./baran-purchase-controls.js?v=20261202-one-tap-sku-v1",
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./homscard-intelligence.js?v=20261202-smart-controls-v3",
    "./homscard-admin-workspace.js?v=20261208-homscard-admin-lazy-v1",
  ];
  for (const path of paths) {
    assert.ok(loader.includes(path), "Missing gated admin module: "+path);
    assert.ok(!index.includes(path));
  }
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
  assert.doesNotThrow(() => new Script(loader));
  assert.ok(index.includes('<script async src="./baran-admin-module-loader.js?v=20261208-parallel-styles-v1"></script>'));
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
  const analysisTag = loader.indexOf('"./homscard-analysis.js');
  const intelligenceTag = loader.indexOf('"./homscard-intelligence.js');
  const configInline = index.indexOf('const SUPABASE_URL=');
  const experienceTag = loader.indexOf("customer-experience-suite.js");
  const operationsTag = loader.indexOf("admin-operations.js");
  const lazyToolsTag = loader.indexOf("baran-admin-lazy-tools.js");
  const purchaseControlsTag = loader.indexOf("baran-purchase-controls.js");
  const eagerModules = loader.slice(loader.indexOf("const modules=["), loader.indexOf("const sectionModules="));
  assert.ok(analysisTag >= 0 && analysisTag < intelligenceTag);
  assert.ok(loader.includes("sectionModules="));
  assert.ok(loader.includes("./homscard-admin-workspace.js?v=20261208-homscard-admin-lazy-v1"));
  const eager = loader.slice(loader.indexOf("const modules=["), loader.indexOf("const sectionModules="));
  assert.equal(eager.includes("homscard-admin-workspace.js"), false, "HomsCard admin workspace must load only when its section opens");
  assert.ok(loader.includes('"baro-finance":['));
  assert.ok(loader.includes('"guest-support":['));
  assert.ok(loader.includes('"visitor-analytics":['));
  assert.ok(configInline >= 0 && experienceTag >= 0 && operationsTag >= 0 && experienceTag > operationsTag);
  assert.equal(eagerModules.includes("customer-experience-suite.js"), false);
  assert.equal(eagerModules.includes("finance-treasury.js"), false);
  assert.equal(eagerModules.includes("finance-pricing.js"), false);
  assert.equal(eagerModules.includes("admin-assistant.js"), false);
  assert.equal(eagerModules.includes("admin-command-center.js"), false);
  assert.ok(loader.includes('users:["./customer-experience-suite.js'));
  assert.ok(loader.includes('"customer-experience":["./customer-experience-suite.js'));
  assert.ok(loader.includes('finance:[\n      "./finance-treasury.js'));
  assert.ok(loader.includes('overview:[\n      "./admin-assistant.js'));
  assert.ok(lazyToolsTag >= 0 && lazyToolsTag < purchaseControlsTag);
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


test("large section-only modules are not loaded during initial admin entry", () => {
  const eagerModules = loader.slice(loader.indexOf("const modules=["), loader.indexOf("const sectionModules="));
  for (const file of ["homscard-analysis.js", "homscard-intelligence.js", "baran-guest-support-admin.js", "baran-visitor-analytics-admin.js", "baro.js", "baro-management.js"]) assert.equal(eagerModules.includes(file), false, file + " must be deferred");
  assert.ok(loader.includes("window.loadBaranAdminSectionModules=loadBaranAdminSectionModules"));
  assert.ok(loader.includes("pendingScripts.has(src)"));
});

test("admin section navigation awaits its own deferred modules before showing the panel", () => {
  const start = lazy.indexOf("async function showAdminPanel(id){");
  const end = lazy.indexOf("\nfunction closeAdminPanel", start);
  assert.ok(start >= 0 && end > start);
  const show = lazy.slice(start, end);
  assert.ok(show.includes("await window.loadBaranAdminSectionModules(id)"));
  assert.ok(show.indexOf("await window.loadBaranAdminSectionModules(id)") < show.indexOf('if(id==="baro-finance")'));
});


test("guest support is a shortcut into the unified support workspace, not a duplicate panel", () => {
  assert.doesNotMatch(index, /data-admin-panel="guest-support"/);
  assert.match(lazy, /const openGuestSupport=id==="guest-support";\s*if\(openGuestSupport\)id="support"/);
  assert.match(lazy, /if\(openGuestSupport&&typeof switchSupportTab==="function"\)switchSupportTab\("guests"\)/);
  assert.match(loader, /support:\["\.\/baran-guest-support-admin\.js/);
});
