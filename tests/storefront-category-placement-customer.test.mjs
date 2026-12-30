import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const ui=await readFile(new URL("../baran-storefront-catalog.js",import.meta.url),"utf8");
const store=await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js",import.meta.url),"utf8");
const gateway=await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts",import.meta.url),"utf8");
const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const mobilePerformance=await readFile(new URL("../baran-performance-mobile.css",import.meta.url),"utf8");
test("customer storefront renders manager-defined categories and public category pages",()=>{
 assert.match(ui,/baran_storefront_categories/);assert.match(ui,/dataset\.baranCustomStorefront/);
 assert.match(store,/custom:/);assert.match(store,/data-baran-custom-storefront/);
 assert.match(html,/baran-storefront-catalog\.js/);
 assert.match(gateway,/isPublicStorefrontCategories/);
});
test("custom category catalog is filtered by the manager's product placement",()=>{
 assert.match(gateway,/product_storefront_placements/);
 assert.match(gateway,/customPlacedSkus\.has/);
 assert.match(gateway,/category_name: isCustomSection/);
 assert.match(gateway,/const customProducts/);
 assert.match(gateway,/selectedReady/);
 assert.match(gateway,/targetPattern\.test/);
 assert.match(gateway,/supplier_sku,currency,unit_cost,input_schema,products/);
 assert.match(gateway,/supplierInputSchema/);
 assert.match(gateway,/inputSchemaReady/);
 assert.match(gateway,/targetPattern\.test\(String\(supplierInputSchema\[0\]\?\.label/);
 assert.match(gateway,/inputSchemaReady && \["homscard_fixed","homscard_variable"\]/);
});

test("games landing page renders only the games root and never telecom root",()=>{
 assert.match(ui,/const gamesRoot=categories\.find\(c=>!c\.parent_id&&String\(c\.name\|\|""\)\.trim\(\)==="ألعاب"\)/);
 assert.match(ui,/const parents=gamesRoot\?\[gamesRoot\]:\[\]/);
});

test("games landing page restores image-led game cards and keeps category navigation",()=>{
 assert.match(ui,/baran-auto-games-grid\{display:grid!important/);
 assert.match(ui,/baran-dynamic-game-art/);
 assert.match(ui,/baran-dynamic-game-card/);
 assert.match(ui,/openCategory\(child\)/);
 assert.match(store,/catalogScopeForCategory/);
});

 
test("custom storefront category reads use the public reader permitted by category RLS",()=>{
 assert.match(gateway,/const publicReader = createClient\(url, anonKey/);
 assert.match(gateway,/publicReader\.from\("storefront_categories"\)/);
 assert.match(gateway,/publicReader\.from\("product_storefront_placements"\)/);
 assert.match(gateway,/BARAN_CUSTOM_STOREFRONT_CATEGORY_READ_FAILED/);
});
 
test("dynamic game cards restore original artwork and landscape image ratio",()=>{
 assert.match(ui,/api\.thinkview\.vn\/uploads\/editor\/eu1qwl6waaactxb\.jpg/);
 assert.match(ui,/dl\.dir\.freefiremobile\.com\/common\/web_event/);
 assert.match(ui,/aspect-ratio:4\/3/);
});

 
test("games landing renders game cards directly without an extra nested category panel",()=>{
 assert.match(ui,/button\.addEventListener\("click",\(\)=>\{[\s\S]*?openCategory\(child\);[\s\S]*?\}\)/);
 assert.match(ui,/destination\.append\(button\)/);
 assert.match(ui,/const destination=\["freefire","pubg"\]\.includes\(gameKey\(child\.name\)\)\?primaryGrid:secondaryGrid/);
 assert.doesNotMatch(ui,/grid\.append\(sub\)/);
 assert.match(ui,/اختر لعبتك/);
 assert.match(ui,/اضغط على اللعبة لعرض باقاتها وأسعارها/);
});

test("game cards collapse PUBG and Free Fire aliases while keeping package navigation unchanged",()=>{
 assert.match(ui,/if\(\/pubg\|ببجي\|ببجى\/i\.test\(name\)\)return "pubg"/);
 assert.match(ui,/if\(\/free\\s\*fire\|freefire\|فري\\s\*فاير\|فريفاير\/i\.test\(name\)\)return "freefire"/);
 assert.match(ui,/const grouped=new Map\(\)/);
 assert.match(ui,/group\.sort\(\(a,b\)=>gamePriority\(a\)-gamePriority\(b\)\)\[0\]/);
 assert.match(ui,/openCategory\(child\)/);
 assert.match(store,/function renderCatalog\(host,category,scopedData\)/);
});

test("live game package counts deduplicate the same supplier SKU returned in preview and approved lists",()=>{
 assert.match(ui,/const countedSupplierProducts=new Set\(\)/);
 assert.match(ui,/const sku=String\(product\.supplier_sku\|\|product\.product_id\|\|product\.product_code\|\|""\)\.trim\(\)/);
 assert.match(ui,/if\(sku&&countedSupplierProducts\.has\(sku\)\)return/);
 assert.match(ui,/if\(sku\)countedSupplierProducts\.add\(sku\)/);
});

test("live supplier artwork is used for new game cards while fixed PUBG and Free Fire artwork stays pinned",()=>{
 assert.match(ui,/const productImage=String\(product\.image\|\|""\)/);
 assert.match(ui,/image_url:item\.image_url\|\|""/);
 assert.match(ui,/const liveArtwork=liveGameCategories\.find/);
 assert.match(ui,/artwork\?\.image\|\|String\(child\.image_url\|\|child\.image\|\|liveArtwork\)/);
 assert.match(ui,/api\.thinkview\.vn\/uploads\/editor\/eu1qwl6waaactxb\.jpg/);
 assert.match(ui,/dl\.dir\.freefiremobile\.com\/common\/web_event/);
});
test("all manager-placed custom-category products remain visible but unready products stay preview-only",()=>{
 assert.match(gateway,/if \(!selectedReady\) \{/);
 assert.match(gateway,/customProducts\.push\(\{/);
 assert.match(gateway,/preview_only: true, price_review_required: true/);
 assert.match(gateway,/const pushPreviewProduct = \(reason: string\)/);
 assert.match(gateway,/if \(!selectedReady\)[\s\S]*?pushPreviewProduct\([\s\S]*?continue;/);
 assert.match(gateway,/if \(!Number\.isFinite\(savedSaleUsd\)[\s\S]*?pushPreviewProduct\([\s\S]*?continue;/);
 assert.doesNotMatch(gateway,/if \(!isFreeFireCustomItem\) pushPreviewProduct/);
 assert.match(gateway,/if \(settingsError \|\| !settings \|\| !Number\.isFinite\(markup\) \|\| markup < 0\)/);
 assert.match(gateway,/available: false, availability_state: item\?\.available === true \? "price_review_required" : "unavailable"/);
 assert.match(gateway,/Keep every manager-placed game visible for review, including Free Fire/);
 assert.match(store,/p\?\.preview_only!==true&&typeof p\?\.product_code==="string"/);
 assert.match(store,/detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
});

test("review-only PUBG and Free Fire packages remain visible while checkout stays disabled",()=>{
 assert.match(store,/selectedFixedGames=catalog\.fixedGameProducts\.filter\(p=>isSelectedHomsCardProduct\(p\)\|\|p\?\.preview_only===true\)/);
 assert.match(store,/selectedVariableGames=catalog\.products\.filter\(p=>\(isSelectedHomsCardProduct\(p\)\|\|p\?\.preview_only===true\)&&p\.catalog_group==="homscard_variable"/);
 assert.match(store,/freeFireGameMatches=p=>isApprovedFixedFreeFire\(p\)\|\|\(p\?\.preview_only===true&&variableGameMatches/);
 assert.match(store,/if\(p\?\.preview_only===true\)return category==="PUBG Mobile"/);
 assert.match(store,/detailsBuy\.disabled=product\.preview_only===true\|\|!\(fixedGame\|\|selectedProduct\)\|\|product\.available===false/);
});
 
test("unavailable PUBG Turkish is excluded from customer game categories",()=>{
 assert.doesNotMatch(ui,/pubg-turkish|ببجي تركية|pubg turkish/i);
});

test("storefront renders database-backed categories before waiting for the live HomsCard catalog",()=>{
 const categoriesReady=ui.indexOf('categories=Array.isArray(data.categories)?data.categories:[];');
 const firstRender=ui.indexOf('render();',categoriesReady);
 const liveCatalogRequest=ui.indexOf('const live=await sb.functions.invoke("baran-order-gateway",{body:{action:"homscard_variable_catalog",catalog_section:"games"}});',firstRender);
 assert.ok(categoriesReady>=0,"category data must be assigned");
 assert.ok(firstRender>categoriesReady,"render must happen as soon as category data is ready");
 assert.ok(liveCatalogRequest>firstRender,"live supplier catalog must be requested after the first render");
 assert.match(ui,/liveGameCategories=\[\.\.\.counts\.values\(\)\];\s*render\(\);/);
});

test("authentication connection hints precede the non-blocking Supabase bootstrap",()=>{
 const cdn=html.indexOf('rel="preconnect" href="https://cdn.jsdelivr.net"');
 const fallback=html.indexOf('rel="preconnect" href="https://unpkg.com"');
 const api=html.indexOf('rel="preconnect" href="https://yabpmdzsiuyxxkcqakfs.supabase.co"');
 const bootstrap=html.indexOf("window.baranSupabaseReady = new Promise");
 assert.ok(cdn>=0&&cdn<bootstrap,"jsDelivr connection must warm before Supabase loads");
 assert.ok(fallback>=0&&fallback<bootstrap,"fallback CDN connection must warm before Supabase loads");
 assert.ok(api>=0&&api<bootstrap,"Supabase API connection must warm before session restoration");
 assert.equal(html.includes('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>'),false,"Supabase SDK must not block HTML parsing");
});

test("mobile storefront hero uses a smaller responsive image while desktop artwork remains unchanged",()=>{
 assert.match(mobilePerformance,/@media \(max-width: 700px\)/);
 assert.match(mobilePerformance,/images\.unsplash\.com\/photo-1542751371-adc38448a05e\?auto=format&fit=crop&w=900&q=58/);
 assert.match(mobilePerformance,/header \{/);
});
