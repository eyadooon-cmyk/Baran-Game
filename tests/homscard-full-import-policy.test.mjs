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

test("classifies observed HomsCard source categories and product names", () => {
  const samples = [
    [{ category: "اكواد تشريج", name: "Credit 1$" }, "telecom"],
    [{ category: "أيام بدون دولارات", name: "Touch validity" }, "telecom"],
    [{ category: "ميغات", name: "1GB Gift" }, "telecom"],
    [{ category: "نجوم تيلجرام", name: "100 Telegram star" }, "app"],
    [{ category: "شي ان", name: "SHEIN GIFT 800" }, "gift_card"],
    [{ category: "ChatGPT", name: "ChatGPT Plus 1 Month" }, "ai"],
    [{ category: "شامنا", name: "اشتراك شامنا" }, "subscription"],
    [{ category: "Look", name: "Look اشتراك 3 اشهر" }, "subscription"],
    [{ category: "وي بلاي", name: "Weplay 10000" }, "app"],
    [{ category: "روبلكس", name: "Roblox 10$ US" }, "gift_card"],
    [{ category: "النجاة في السقيع", name: "Whiteout Survival 99 D" }, "game"],
  ];
  for (const [data, expected] of samples) assert.equal(classifyHomsCardProduct(data), expected);
});
