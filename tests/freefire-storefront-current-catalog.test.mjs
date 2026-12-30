import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const featured = await readFile(new URL("../baran-home-featured-cards.js", import.meta.url), "utf8");
const instantApps = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const storefrontCatalog = await readFile(new URL("../baran-storefront-catalog.js", import.meta.url), "utf8");

test("verified Free Fire memberships remain independent of incomplete gem catalog", () => {
  assert.ok(index.includes("baran-homscard-instant-apps-20261127-v3.js?v=20261230-review-only-game-previews-v1"));
  assert.ok(instantApps.includes('const attempts=scope==="freefire"?3:1'));
  assert.doesNotMatch(instantApps, /FREE_FIRE_REQUIRED_GEM_SKUS|missingGemSkus/);
  assert.match(instantApps, /fixedGameProducts:.*data\.fixed_products\.filter\(p=>p&&\(\(p\.price_verified_live===true&&Number\(p\.price_usd\)>0&&Number\(p\.price_syp\)>0\)\|\|p\.price_review_required===true\)/s);
  assert.ok(instantApps.includes("const liveOnly=scope===\"freefire\";"));
  assert.ok(instantApps.includes("const restored=restoreCatalogCache(category);"));
  assert.ok(instantApps.includes("if(hasCache){const displayData=liveOnly?"));
  assert.ok(instantApps.includes("price_verified_live:false,price_review_required:true"));
  assert.ok(instantApps.includes("if(!hasCache)host.replaceChildren"));
  assert.ok(instantApps.includes("المنتجات المعروضة من آخر تحقق ناجح"));
  assert.match(instantApps, /p\.price_review_required===true/);
  assert.match(instantApps, /غير متاح مؤقتاً/);
  assert.match(instantApps, /product\.available===false/);
  assert.ok(instantApps.includes("isApprovedFixedFreeFire"));
  assert.ok(instantApps.includes("sortFreeFireProducts(visibleProducts)"));
  assert.match(instantApps, /عضوية.*أسبوع|عضوية.*اسبوع|weekly/);
  assert.match(instantApps, /عضوية.*شهر|monthly/);
  assert.ok(index.includes('if(id==="freeFireStore"&&typeof window.loadBaranInstantApps==="function")window.loadBaranInstantApps(true);'));
});

test("Free Fire checkout remains restricted to independently verified selected products", () => {
  assert.ok(instantApps.includes('p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0'));
  assert.ok(instantApps.includes('["homscard_fixed","homscard_variable"].includes(String(p.catalog_group||""))'));
  assert.ok(instantApps.includes('invoke({action:"homscard_selected_quote"'));
  assert.ok(instantApps.includes('invoke({action:"homscard_selected_create_order"'));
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

test("all selected Free Fire SKUs are individually verified when absent from the bulk catalog", () => {
  assert.match(gateway, /const localFreeFireProduct =/);
  assert.match(gateway, /let liveCatalogUnavailable = false/);
  assert.match(gateway, /live_unavailable_local_freefire_products_only/);
  assert.match(gateway, /const pushFixedGamePending =/);
  assert.match(gateway, /availability_state: availabilityState/);
    assert.ok(gateway.includes("price_usd: Number(product.price_usd) > 0 ? Number(product.price_usd) : 0"));
    assert.ok(gateway.includes("price_syp: Number(product.price_syp) > 0 ? Number(product.price_syp) : 0"));
  assert.match(gateway, /price_display_only: true/);
  assert.match(gateway, /available: false, availability_state: availabilityState/);
  assert.match(gateway, /price_verified_live: false, price_review_required: true/);
  assert.match(gateway, /\["HOMSCARD_483", "HOMSCARD_484"\]/);
  assert.match(gateway, /if \(!live && catalogSection === "freefire" && localFreeFireProduct\)/);
  assert.doesNotMatch(gateway, /localFreeFireProduct && !liveCatalogUnavailable/);
  assert.ok(gateway.includes('homscardRequest("/products.php?products_id=" + encodeURIComponent(sku), "GET")'));
  assert.match(gateway, /candidate\?\.available === true/);
  assert.match(gateway, /supplierIdentifiesFreeFire \|\| localFreeFireProduct/);
  assert.match(gateway, /String\(live\.product_type \?\? ""\)\.toLowerCase\(\) !== "package"/);
  assert.match(gateway, /price_verified_live: true/);
});


test("saved SYP retail prices remain visible during review while purchase stays unavailable", () => {
  assert.match(instantApps, /const hasSavedSypPrice=\(p\)=>/);
  assert.match(instantApps, /if\(reviewText\)node\.append\(el\("small","baran-ia-price-pending",reviewText\)\)/);
  assert.match(instantApps, /needsPriceReview&&!hasSavedSypPrice\(p\)/);
  assert.match(instantApps, /detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
  assert.match(gateway, /\.or\("price_usd\.gt\.0,price_syp\.gt\.0"\)/);
  assert.match(gateway, /const localPubgProduct =/);
  assert.match(gateway, /price_display_only: true/);
  assert.match(gateway, /available: false, availability_state: availabilityState/);
});
