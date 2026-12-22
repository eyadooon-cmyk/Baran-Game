import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const featured = await readFile(new URL("../baran-home-featured-cards.js", import.meta.url), "utf8");
const instantApps = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const storefrontCatalog = await readFile(new URL("../baran-storefront-catalog.js", import.meta.url), "utf8");

test("Free Fire section waits for all five exact live gem SKUs", () => {
  assert.ok(index.includes("baran-homscard-instant-apps-20261127-v3.js?v=20261222-telecom-150-pricing-v7"));
  assert.ok(instantApps.includes('const attempts=scope==="freefire"?3:1'));
  assert.ok(instantApps.includes('const FREE_FIRE_REQUIRED_GEM_SKUS=new Set(["1621","1622","1623","1624","1625"]);'));
  assert.ok(instantApps.includes('const missingGemSkus=[...FREE_FIRE_REQUIRED_GEM_SKUS].filter'));
  assert.ok(instantApps.includes('p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0'));
  assert.ok(instantApps.includes("لم تكتمل باقات جواهر Free Fire المباشرة"));
  assert.ok(instantApps.includes("const liveOnly=scope===\"freefire\";"));
  assert.ok(instantApps.includes("const restored=liveOnly?false:restoreCatalogCache(category)"));
  assert.ok(instantApps.includes("if(hasCache&&!liveOnly)renderCatalog(host,category,scopedData)"));
  assert.ok(instantApps.includes("if(!hasCache||liveOnly)host.replaceChildren"));
  assert.ok(instantApps.includes("isApprovedFixedFreeFire"));
  assert.ok(instantApps.includes("sortFreeFireProducts(visibleProducts)"));
  assert.ok(index.includes('if(id==="freeFireStore"&&typeof window.loadBaranInstantApps==="function")window.loadBaranInstantApps(true);'));
});

test("home featured game cards use current HomsCard PUBG and Free Fire quantities", () => {
  assert.match(featured, /scope:\"freefire\",amount:530,game:\"FreeFire\"/);
  assert.match(featured, /scope:\"freefire\",amount:2200,game:\"FreeFire\"/);
  assert.doesNotMatch(featured, /scope:\"freefire\",amount:(583|2420),/);
  assert.match(index, /baran-home-featured-cards\.js\?v=20261222-pubg-current-packs-v3/);
  assert.match(featured, /const product=exact;/);
  assert.equal(featured.includes("remaining[Math.min"), false);
});

test("Free Fire game tile and featured cards use one canonical storefront", () => {
  assert.match(storefrontCatalog, /if\(gameKey\(child\.name\)==="freefire"\)\{\s*window\.showSection\?\.\("freeFireStore",null\);\s*return;\s*\}\s*openCategory\(child\)/);
  assert.match(index, /if\(id==="freeFireStore"&&typeof window\.loadBaranInstantApps==="function"\)window\.loadBaranInstantApps\(true\);/);
  assert.match(index, /baran-storefront-catalog\.js\?v=20261222-single-freefire-store-v2/);
});
