import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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


test("admin-only helpers are deferred without moving session or commerce bootstrap", async () => {
  const adminTools = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
  const bootstrapStart = html.indexOf("const SUPABASE_URL=");
  const mainStart = html.lastIndexOf("<script>", bootstrapStart);
  const mainEnd = html.indexOf("</script>", mainStart);
  const mainScript = mainStart >= 0 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : "";
  assert.ok(html.includes('<script defer src="./baran-admin-lazy-tools.js?v=20261206-admin-lazy-v1"></script>'));
  assert.ok(mainScript.includes("restoreSession();"));
  assert.ok(mainScript.includes("const BARAN_OWNER_ID="));
  assert.ok(!mainScript.includes("function showAdminPanel("));
  assert.ok(!mainScript.includes("function loadBaranStaffList("));
  assert.ok(adminTools.includes("function showAdminPanel("));
  assert.ok(adminTools.includes("function loadBaranStaffList("));
  assert.ok(adminTools.includes("const BARAN_SECTION_ASSISTANTS="));
  assert.ok(!adminTools.includes("baran-checkout"));
  assert.ok(!adminTools.includes("baran-order"));
});


test("admin-only stylesheets load without blocking the storefront while shared customer styles remain unchanged", () => {
  const lines = html.split(/\r?\n/);
  const asyncAdminStyles = [
    "admin-command-center.css",
    "baran-club-admin-premium.css",
    "admin-dashboard-redesign.css",
    "admin-homscard-only.css"
  ];
  for (const file of asyncAdminStyles) {
    const tag = lines.find(line => line.includes(file));
    assert.ok(tag, `Expected admin stylesheet link for ${file}`);
    assert.match(tag, /rel="stylesheet"/);
    assert.match(tag, /media="print"/);
    assert.match(tag, /onload="this\.media='all'"/);
  }
  const sharedCustomerStyles = [
    "customer-management-redesign.css",
    "finance-center-redesign.css",
    "customer-admin-redesign.css",
    "admin-store-support-ui.css"
  ];
  for (const file of sharedCustomerStyles) {
    const tag = lines.find(line => line.includes(file));
    assert.ok(tag, `Expected shared stylesheet link for ${file}`);
    assert.match(tag, /rel="stylesheet"/);
    assert.doesNotMatch(tag, /media="print"|onload=/);
  }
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

test("retired product manager is excluded while Free Fire and PUBG player checks remain loaded", async () => {
  const loader = await readFile(new URL("../baran-game-player-checks.js", import.meta.url), "utf8");
  assert.match(html, /baran-game-player-checks\.js/);
  assert.doesNotMatch(html, /products\.js/);
  assert.doesNotMatch(html, /manage-products\.html/);
  assert.match(html, /showAdminPanel\(\x27homscard\x27\)/);
  assert.match(loader, /import\("\.\/freefire-check\.js"\)/);
  assert.match(loader, /import\("\.\/pubg-check\.js"\)/);
});
