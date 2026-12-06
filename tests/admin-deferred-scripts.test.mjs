import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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

test("admin-only panels are gated behind verified admin access", () => {
  const experienceAttrs = scriptTag("./customer-experience-suite.js?v=20261119-customer-experience-separated-v2");
  assert.match(experienceAttrs, /\bdefer\b/);
  assert.doesNotMatch(experienceAttrs, /\basync\b/);
  assert.ok(!index.includes("homscard-intelligence.js"));
  assert.ok(loader.includes("./homscard-intelligence.js?v=20261202-smart-controls-v3"));
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
  assert.ok(loader.indexOf("homscard-analysis.js") < loader.indexOf("homscard-intelligence.js"));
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
