import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../baran-performance-mobile.css", import.meta.url), "utf8");


test("retired animated ticker styles stay removed because no ticker markup or behavior remains", async () => {
  const premium = await readFile(new URL("../baran-premium.css", import.meta.url), "utf8");
  assert.doesNotMatch(html, /baran-ticker|baranTickerMove/i);
  assert.doesNotMatch(premium, /baran-ticker|baranTickerMove/i);
  assert.doesNotMatch(html, /class=["'][^"']*baran-ticker/i);
});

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


test("admin-only helpers load only after the server confirms admin access", async () => {
  const adminTools = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  assert.doesNotThrow(() => new Script(loader));
  const bootstrapStart = html.indexOf("const SUPABASE_URL=");
  const mainStart = html.lastIndexOf("<script>", bootstrapStart);
  const mainEnd = html.indexOf("</script>", mainStart);
  const mainScript = mainStart >= 0 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : "";
  assert.ok(html.includes('<script async src="./baran-admin-module-loader.js?v=20261208-parallel-styles-v1"></script>'));
  const adminAssets = [
    "admin-operations.js",
    "homscard-analysis.js",
    "homscard-intelligence.js",
    "admin-assistant.js",
    "admin-command-center.js",
    "baran-visitor-analytics-admin.js",
    "baran-guest-support-admin.js",
    "baran-admin-lazy-tools.js",
    "baran-storefront-manager.js",
    "./customer-experience-suite.js?v=20261119-customer-experience-separated-v2",
    "./finance-treasury.js?v=20261127-new-syp-v2",
    "./finance-pricing.js?v=20261203-usd-product-margin-v1",
    "./baran-purchase-controls.js?v=20261202-one-tap-sku-v1"
  ];
  for (const asset of adminAssets) {
    assert.ok(!html.includes(asset), "Admin-only script leaked into visitor HTML: "+asset);
    assert.ok(loader.includes(asset), "Missing gated admin module: "+asset);
  }
  for (const asset of ["baro.js?v=20261123-selected-game-view", "baro-management.js?v=20261119-external-sales-2"]) {
    assert.ok(loader.includes(asset), "Missing gated BARO admin module: "+asset);
    assert.ok(!html.includes(asset), "BARO admin script leaked into visitor HTML: "+asset);
  }
  assert.ok(!html.includes("baro-ai.js?v=20261121-navi-v3"), "Hidden customer BARO assistant must not load for visitors.");
  assert.ok(mainScript.includes("restoreSession();"));
  assert.ok(mainScript.includes("await callAdminApi"));
  assert.ok(mainScript.indexOf("await callAdminApi") < mainScript.indexOf("window.baranAdminModuleAuthorization=true"));
  assert.ok(loader.includes("await domReady()"));
  assert.ok(loader.includes("await appendScript(src)"));
  assert.ok(adminTools.includes("function showAdminPanel("));

  assert.ok(adminTools.includes("function loadBaranStaffList("));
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
    assert.ok(loader.includes(file), "Expected gated admin stylesheet "+file);
    assert.ok(!html.includes(file), "Admin stylesheet must not load for visitors: "+file);
  }
  const mainLoaderStart = loader.indexOf("function loadBaranAdminModules(){");
  const mainLoader = loader.slice(mainLoaderStart);
  assert.ok(mainLoader.indexOf("await appendStyle(href)") < mainLoader.indexOf("await appendScript(src)"));
  assert.ok(loader.includes("window.baranAdminModuleAuthorization!==true"));
  assert.ok(html.includes("baran-ai-assistants-readable.css"));
});

test("product detail overlay implementation is not overwritten by a legacy duplicate", () => {
  const definitions = [...html.matchAll(/function baranAddProductDetails\s*\(/g)];
  assert.equal(definitions.length, 1, "Only one product details implementation should be active.");
  assert.match(html, /overlay\.id="baranProductDetailsPage"/);
  assert.match(html, /className="bpd-cta"/);
  assert.doesNotMatch(html, /panel\.className="baran-product-detail-panel"/);
});

test("retired static apps preview is removed while the live HomsCard host remains", async () => {
  const storefront = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
  assert.doesNotMatch(html, /baran-homscard-apps-catalog-(?:data-)?20261127/);
  assert.match(html, /id="appsProductCatalog"/);
  assert.match(storefront, /if\(!host&&id==="appsStore"\)host=\$\("appsProductCatalog"\)/);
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

test("customer-center dashboard polling runs only while the admin customer panel is visible", async () => {
  const source = await readFile(new URL("../customer-center.js", import.meta.url), "utf8");
  assert.match(source, /function isUsersPanelVisible\(\)/);
  assert.match(source, /function startCustomerCenterPolling\(\)[\s\S]*?if \(!isUsersPanelVisible\(\) \|\| window\.baranCustomerCenterPoll\) return;/);
  assert.match(source, /function syncCustomerCenterPanel\(\)[\s\S]*?if \(!isUsersPanelVisible\(\) \|\| !list \|\| !list\.children\.length\) \{\s*stopCustomerCenterPolling\(\);\s*return;/);
  assert.match(source, /async function loadOnline\(\)\s*\{\s*if \(!isUsersPanelVisible\(\) \|\| customerCenterLoadBusy\) return;/);
  assert.match(source, /panelObserver\.observe\(usersPanel, \{ attributes: true, attributeFilter: \["class", "hidden"\] \}\)/);
  assert.match(source, /adminObserver\.observe\(adminRoot, \{ attributes: true, attributeFilter: \["class", "hidden"\] \}\)/);
  assert.doesNotMatch(source, /observer\.observe\(document\.documentElement/);
  assert.match(source, /customerListObserver\.observe\(customerList, \{ childList: true \}\)/);
  assert.doesNotMatch(source, /customerListObserver\.observe\(customerList, \{ childList: true, subtree: true \}\)/);
});

test("HomsCard intelligence waits until its admin-only section is opened", async () => {
  const source = await readFile(new URL("../homscard-intelligence.js", import.meta.url), "utf8");
  assert.match(source, /closest\('\[data-admin-panel="homscard"\]'\)/);
  assert.match(source, /function mountWhenAdminSectionVisible\(\)\s*\{[\s\S]*?adminSection\.classList\.contains\("hidden"\)\)return;[\s\S]*?mount\(\);/);
  assert.match(source, /new MutationObserver\(mountWhenAdminSectionVisible\)/);
  assert.match(source, /adminSectionObserver\.observe\(adminSection,\{attributes:true,attributeFilter:\["class"\]\}\)/);
  assert.doesNotMatch(source, /document\.addEventListener\("DOMContentLoaded",mount,\{once:true\}\)/);
});

test("retired product manager is excluded while Free Fire and PUBG player checks remain loaded", async () => {
  const loader = await readFile(new URL("../baran-game-player-checks.js", import.meta.url), "utf8");
  assert.match(html, /baran-game-player-checks\.js/);
  assert.doesNotMatch(html, /products\.js/);
  assert.doesNotMatch(html, /manage-products\.html/);
  assert.match(html, /showAdminPanel\(\x27homscard\x27\)/);
  assert.match(loader, /import\("\.\/freefire-check\.js"\)/);
  assert.match(loader, /import\("\.\/pubg-check\.js"\)/);
});

test("support composer batches DOM-driven setup while retaining synchronous initial setup", async () => {
  const source = await readFile(new URL("../community.js", import.meta.url), "utf8");
  assert.ok(source.indexOf('document.addEventListener("DOMContentLoaded",ensureSupportComposerExtras);') < source.indexOf("let supportComposerFrame=0;"));
  assert.ok(source.includes("if(supportComposerFrame)return;"));
  assert.ok(source.includes("supportComposerFrame=requestAnimationFrame("));
  assert.ok(source.includes("supportComposerObserver.observe(document.documentElement,{childList:true,subtree:true})"));
  assert.ok(source.includes("supportComposerFrame=0;"));
  assert.ok(source.includes("ensureSupportComposerExtras();"));
});

test("communication center batches DOM enhancement work to one pass per animation frame", async () => {
  const source = await readFile(new URL("../communication-center.js", import.meta.url), "utf8");
  assert.match(source, /let enhancementFrame=0;[\s\S]*?if\(enhancementFrame\)return;[\s\S]*?enhancementFrame=requestAnimationFrame\(/);
  assert.match(source, /enhancementObserver\.observe\(document\.documentElement,\{childList:true,subtree:true\}\)/);
});

test("communication center mount recovery batches document mutations per animation frame", async () => {
  const source = await readFile(new URL("../communication-center.js", import.meta.url), "utf8");
  assert.ok(source.includes("let communicationMountFrame=0;"));
  assert.ok(source.includes("if(communicationMountFrame)return;"));
  assert.ok(source.includes("communicationMountFrame=requestAnimationFrame("));
  assert.ok(source.includes("if(!byId(ROOT_ID))mount();"));
  assert.ok(source.includes('if(!byId("baranCustomerCommunicationCenter"))mountCustomer();'));
  assert.ok(source.includes("communicationMountObserver.observe(document.documentElement,{childList:true,subtree:true})"));
});

test("notification push monitor scopes DOM observation to the admin tree and batches mutation callbacks", async () => {
  const source = await readFile(new URL("../notification-enhancements.js", import.meta.url), "utf8");
  assert.match(source, /let mountFrame = 0;[\s\S]*?if \(mountFrame\) return;[\s\S]*?mountFrame = requestAnimationFrame\(/);
  assert.match(source, /const adminRoot = document\.getElementById\("admin"\);[\s\S]*?observer\.observe\(adminRoot, \{ childList: true, subtree: true \}\)/);
  assert.match(source, /observedRoot = adminRoot \|\| document\.documentElement;[\s\S]*?observer\.observe\(observedRoot, \{ childList: true, subtree: true \}\)/);
  assert.match(source, /if \(!document\.getElementById\("baranPushMonitor"\)\) mountPushMonitor\(\)/);
});

test("finance admin panel remains hidden until explicitly opened", async () => {
  const financeCss = await readFile(new URL("../finance-center-redesign.css", import.meta.url), "utf8");
  const financePanelTag = [...html.matchAll(/<[^>]*data-admin-panel=["']finance["'][^>]*>/g)]
    .map(([tag]) => tag)
    .find(tag => /<div\b/.test(tag));
  assert.ok(financePanelTag, "Finance admin panel markup must exist.");
  assert.match(financePanelTag, /class=["'][^"']*admin-subpanel[^"']*hidden/);
  assert.match(financePanelTag, /\bhidden\b/);
  assert.match(financeCss, /\[data-admin-panel="finance"\]\.hidden,[\s\S]*?\[data-admin-panel="finance"\]\[hidden\]\{display:none!important\}/);
});

test("dynamically added admin workgroups continue numbering without duplicates", async () => {
  const purchase = await readFile(new URL("../baran-purchase-controls.js", import.meta.url), "utf8");
  const storefront = await readFile(new URL("../baran-storefront-manager.js", import.meta.url), "utf8");
  assert.match(purchase, /node\("span","","07"\)/);
  assert.match(storefront, /node\("span","","08"\)/);
});


test("customer experience enhancement watches only new customer cards and batches work", async () => {
  const source = await readFile(new URL("../customer-experience-suite.js", import.meta.url), "utf8");
  assert.match(source, /let profileEnhancementFrame=0/);
  assert.match(source, /profileEnhancementFrame=requestAnimationFrame/);
  assert.match(source, /observer\.observe\(list,\{childList:true\}\)/);
  assert.doesNotMatch(source, /observer\.observe\(list,\{childList:true,subtree:true\}\)/);
});
