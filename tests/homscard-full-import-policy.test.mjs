import test from "node:test";
import assert from "node:assert/strict";
import { classifyHomsCardProduct, planHomsCardImport } from "../supabase/functions/_shared/homscard-full-import-policy.mjs";

test("imports every supplier category without legacy exclusions", () => {
  const categories = ["تطبيقات","تشريج مباشر","محافظ","بطاقات هدايا","اشتراكات","VPN","ذكاء اصطناعي","فئة مستقبلية"];
  const result = planHomsCardImport(categories.map((category,i)=>({id:String(i+1),data:{name:"Item "+i,category,product_type:"package",price:2,available:true}})));
  assert.equal(result.length, categories.length);
  assert.deepEqual(result.map(x=>x.sku), categories.map((_,i)=>String(i+1)));
  assert.ok(result.every(x=>x.sale_enabled===false && x.pricing_ready===false && x.delivery_ready===false));
  assert.equal(result.at(-1).classification_status,"unclassified");
  assert.equal(result.at(-1).classification_status,"unclassified");
});

test("classifies metadata but preserves original supplier labels", () => {
  const [item] = planHomsCardImport([{id:"123",data:{name:"Premium",category:"اشتراكات",product_type:"package",price:3,available:false,params:["Account"]}}]);
  assert.equal(item.category,"subscription");
  assert.equal(item.source_category,"اشتراكات");
  assert.equal(item.supplier_availability,"unavailable");
  assert.deepEqual(item.params,["Account"]);
});

test("zero and invalid costs remain imported but price-pending", () => {
  const result=planHomsCardImport([{id:"1",data:{name:"A",price:0}},{id:"2",data:{name:"B",price:"bad"}}]);
  assert.deepEqual(result.map(x=>x.unit_cost),[0,0]);
  assert.ok(result.every(x=>!x.pricing_ready && !x.sale_enabled));
});

test("rejects duplicate or malformed supplier SKU", () => {
  assert.throws(()=>planHomsCardImport([{id:"1",data:{}},{id:"1",data:{}}]),/DUPLICATE/);
  assert.throws(()=>planHomsCardImport([{id:"x",data:{}}]),/INVALID_SKU/);
});
