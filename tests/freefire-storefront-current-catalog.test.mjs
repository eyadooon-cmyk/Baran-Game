import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const featured = await readFile(new URL("../baran-home-featured-cards.js", import.meta.url), "utf8");
const instantApps = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("Free Fire section waits for all five exact live gem SKUs", () => {
  assert.match(index, /baran-homscard-instant-apps-20261127-v3\\.js\\?v=20261222-freefire-exact-gems-v6/);
  assert.match(instantApps, /catalogScopeForCategory/);
  assert.match(instantApps, /const attempts=scope==="freefire"\\?3:1/);
  assert.match(instantApps, /FREE_FIRE_REQUIRED_GEM_SKUS=new Set\\(\\["1621","1622","1623","1624","1625"\\]\\)/);
  assert.match(instantApps, /const missingGemSkus=\\[\\.\\.\\.FREE_FIRE_REQUIRED_GEM_SKUS\\]\\.filter/);
  assert.match(instantApps, /price_verified_live===true&&Number\\(p\\.price_usd\\)>0&&Number\\(p\\.price_syp\\)>0/);
  assert.match(instantApps, /لم تكتمل باقات جواهر Free Fire المباشرة/);
  assert.match(instantApps, /setTimeout\\(resolve,1800\\)/);
  assert.match(instantApps, /const liveOnly=scope==="freefire"/);
  assert.match(instantApps, /const restored=liveOnly\\?false:restoreCatalogCache\\(category\\)/);
  assert.match(instantApps, /if\\(hasCache&&!liveOnly\\)renderCatalog\\(host,category,scopedData\\)/);
  assert.match(instantApps, /if\\(!hasCache\\|\\|liveOnly\\)host\\.replaceChildren/);
  assert.match(instantApps, /isApprovedFixedFreeFire/);
  assert.match(instantApps, /String\\(p\\.game_scope\\|\\|""\\)\\.toLowerCase\\(\\)==="freefire"/);
  assert.match(instantApps, /sortFreeFireProducts\\(visibleProducts\\)/);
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
