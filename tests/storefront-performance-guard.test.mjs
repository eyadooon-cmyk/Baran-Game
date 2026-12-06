import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../baran-performance-mobile.css", import.meta.url), "utf8");

test("storefront first-render hints are present without changing commerce flows", () => {
  assert.match(html, /rel="preload" as="script"[^>]+supabase-js/);
  assert.match(html, /rel="preload" as="style" href="https:\/\/fonts\.googleapis\.com\/css2/);
  assert.match(html, /this\.rel=['"]stylesheet['"]/);
  assert.match(html, /<noscript><link href="https:\/\/fonts\.googleapis\.com\/css2/);
  assert.match(html, /rel="preconnect" href="https:\/\/images\.unsplash\.com"/);
  assert.match(html, /baran-performance-mobile\.css/);
  const images = [...html.matchAll(/<img\b[^>]*>/g)].map(([tag]) => tag);
  assert.ok(images.length > 0);
  assert.match(html, /<img class="wallet-watermark"[^>]+loading="lazy"/);
  assert.match(html, /<img src="https:\/\/i0\.wp\.com\/www\.zarkachat\.com\/[^"]+" alt="شعار شام كاش" loading="lazy"/);
  for (const tag of images) {
    assert.match(tag, /decoding="async"/);
    if (/loading="lazy"/.test(tag)) assert.match(tag, /fetchpriority="low"/);
  }
  assert.ok(html.includes('<script defer src="./baran-homscard-player-name-check.js'));
  assert.ok(html.includes('<script defer src="./baran-homscard-instant-apps-20261127-v3.js'));
  assert.match(css, /header:before\s*\{\s*animation:\s*none/);
  assert.match(css, /header \.logo\s*\{\s*animation:\s*none/);
});


test("storefront loads only the game player checkers, not the legacy product admin runtime", async () => {
  const loader = await readFile(new URL("../baran-player-check-loader.js", import.meta.url), "utf8");
  assert.ok(!html.includes("products.js?v=20261129-clean-legacy-catalog-v1"));
  assert.ok(html.includes("baran-player-check-loader.js?v=20261206-player-checks-v1"));
  assert.ok(loader.includes('import("./freefire-check.js")'));
  assert.ok(loader.includes('import("./pubg-check.js")'));
  assert.ok(loader.includes("Baran Free Fire checker could not load"));
  assert.ok(loader.includes("Baran PUBG checker could not load"));
});

test("storefront player-check bootstrap preserves both game validators and parses cleanly", async () => {
  const loader = await readFile(new URL("../baran-player-check-loader.js", import.meta.url), "utf8");
  assert.doesNotThrow(() => new Script(loader));
  assert.ok(loader.includes('import("./freefire-check.js")'));
  assert.ok(loader.includes('import("./pubg-check.js")'));
  assert.ok(!html.includes("products.js?v=20261129-clean-legacy-catalog-v1"));
  assert.ok(html.includes("baran-player-check-loader.js?v=20261206-player-checks-v1"));
});

test("admin-only helpers load only after the server confirms admin access", async () => {
  const adminTools = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  const bootstrapStart = html.indexOf("const SUPABASE_URL=");
  const mainStart = html.lastIndexOf("<script>", bootstrapStart);
  const mainEnd = html.indexOf("</script>", mainStart);
  const mainScript = mainStart >= 0 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : "";
  assert.ok(html.includes('<script async src="./baran-admin-module-loader.js?v=20261206-gated-v1"></script>'));
  assert.ok(!html.includes("admin-operations.js"));
  assert.ok(!html.includes("baran-admin-lazy-tools.js"));
  assert.ok(mainScript.includes("restoreSession();"));
  assert.ok(mainScript.includes("const BARAN_OWNER_ID="));
  assert.ok(mainScript.includes('await callAdminApi("POST",{action:"admin_check"})'));
  assert.ok(mainScript.includes("window.baranAdminModuleAuthorization=true"));
  assert.ok(mainScript.indexOf('await callAdminApi("POST",{action:"admin_check"})') < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(!mainScript.includes("function showAdminPanel("));
  assert.ok(!mainScript.includes("function loadBaranStaffList("));
  assert.ok(loader.includes("if(window.baranAdminModuleAuthorization!==true)return Promise.resolve(false)"));
  assert.ok(loader.includes('"./admin-operations.js?v=20261203-name-only-gallery-v1"'));
  assert.ok(loader.includes('"./baran-admin-lazy-tools.js?v=20261206-admin-lazy-v1"'));
  assert.ok(adminTools.includes("function showAdminPanel("));
  assert.ok(adminTools.includes("function loadBaranStaffList("));
  assert.ok(adminTools.includes("const BARAN_SECTION_ASSISTANTS="));
  assert.ok(!adminTools.includes("baran-checkout"));
  assert.ok(!adminTools.includes("baran-order"));
});


test("admin-only stylesheets are fetched only after admin authorization", async () => {
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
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
  for (const file of adminStyles) {
    assert.ok(loader.includes(file), `Expected gated admin stylesheet ${file}`);
    assert.ok(!html.includes(file), `Admin stylesheet ${file} must not load for visitors`);
  }
  assert.ok(loader.indexOf("await appendStyle(href)") < loader.indexOf("await appendScript(src)"));
  assert.ok(loader.includes("baranAdminModuleAuthorization!==true"));
  assert.ok(html.includes("baran-ai-assistants-readable.css"));
});

test("dynamic game categories do not request database or live supplier catalogs on the home screen", async () => {
  const catalog = await readFile(new URL("../baran-storefront-catalog.js", import.meta.url), "utf8");
  assert.match(catalog, /function loadCategoriesWhenVisible\(\)/);
  assert.match(catalog, /section\.classList\.contains\("hidden"\)/);
  assert.match(catalog, /new MutationObserver\(loadCategoriesWhenVisible\)/);
  const startAt = catalog.indexOf("function start(){");
  const startEnd = catalog.indexOf('if(document.readyState==="loading")', startAt);
  assert.ok(startAt >= 0 && startEnd > startAt);
  const startup = catalog.slice(startAt, startEnd);
  assert.doesNotMatch(startup, /fetchCategories\(\)\.catch/);
  assert.match(startup, /observer\.observe\(section/);
});

test("customer-center admin polling is not installed for signed-out visitors", async () => {
  const source = await readFile(new URL("../customer-center.js", import.meta.url), "utf8");
  assert.match(source, /function installPanel\(\)\s*\{\s*\/\/ Do not create an admin-only polling loop for signed-out visitors\.\s*if \(!currentAccessToken\) return;/);
  assert.match(source, /async function syncSession\(\)[\s\S]*?if \(!token\) return;\s*installPanel\(\);/);
  assert.match(source, /client\.auth\.onAuthStateChange\([\s\S]*?if \(currentAccessToken\) \{\s*installPanel\(\);/);
});

test("HomsCard intelligence waits until its admin-only section is opened", async () => {
  const source = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
  assert.match(source, /closest\('\[data-admin-panel="homscard"\]'\)/);
  assert.match(source, /function mountWhenAdminSectionVisible\(\)\s*\{[\s\S]*?adminSection\.classList\.contains\("hidden"\)\)return;[\s\S]*?mount\(\);/);
  assert.match(source, /new MutationObserver\(mountWhenAdminSectionVisible\)/);
  assert.match(source, /adminSectionObserver\.observe\(adminSection,\{attributes:true,attributeFilter:\["class"\]\}\)/);
  assert.doesNotMatch(source, /document\.addEventListener\("DOMContentLoaded",mount,\{once:true\}\)/);
});
