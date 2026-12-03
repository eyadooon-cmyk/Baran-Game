import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const ui=await readFile(new URL("../baran-storefront-catalog.js",import.meta.url),"utf8");
const store=await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js",import.meta.url),"utf8");
const gateway=await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts",import.meta.url),"utf8");
const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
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
});

test("games landing page renders only the games root and never telecom root",()=>{
 assert.match(ui,/const gamesRoot=categories\.find\(c=>!c\.parent_id&&String\(c\.name\|\|""\)\.trim\(\)==="ألعاب"\)/);
 assert.match(ui,/const children=categories\.filter\(c=>c\.parent_id===gamesRoot\.id\)/);\n assert.match(ui,/children\.forEach\(child=>grid\.append\(makeTile\(child\)\)\)/);
});

test("game landing page uses large illustrated category tiles instead of tiny text buttons",()=>{
 assert.match(ui,/const categoryArt=\(category\)=>/);
 assert.match(ui,/function makeTile\(category\)/);
 assert.match(ui,/baran-dynamic-category-art/);
 assert.match(ui,/baran-dynamic-category-arrow/);
 assert.match(ui,/category\.product_count/);
 assert.match(ui,/اختر لعبتك/);
 assert.doesNotMatch(ui,/baran-dynamic-subcategories/);
});
