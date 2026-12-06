import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const ui=await readFile(new URL("../baran-storefront-manager.js",import.meta.url),"utf8");
const intake=await readFile(new URL("../homscard-intelligence.js",import.meta.url),"utf8");
const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const loader=await readFile(new URL("../baran-admin-module-loader.js",import.meta.url),"utf8");
test("manager UI lets admin create main/subcategories and place HomsCard products",()=>{
 for(const token of ["save_category","place_product","parent_id","category_id","baranStorefrontProductList"])assert.ok(ui.includes(token),token);
 assert.ok(!html.includes("baran-storefront-manager.js"));
 assert.ok(loader.includes("baran-storefront-manager.js"));
 assert.match(intake,/renderStorefrontPlacementPicker/);
 assert.match(intake,/placeProduct\(productCode,select\.value\)/);
});
test("manager UI only changes storefront placement and never toggles purchase",()=>{
 assert.match(ui,/is_visible:true/);
 assert.doesNotMatch(ui,/baran_set_purchase_control|purchase_enabled|baran-purchase-controls/);
});
