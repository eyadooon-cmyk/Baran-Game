import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261127171000_baran_general_pricing_policy.sql");
const edge = read("../supabase/functions/baran-admin/index.ts");
const index = read("../index.html");
const adminLoader = read("../baran-admin-module-loader.js");
const pricing = read("../finance-pricing.js");
const fxRates = read("../supabase/functions/baran-fx-rates/index.ts");

test("BARAN pricing policy is separate from the legacy exchange rate and has agreed launch defaults", () => {
  assert.match(migration, /market_exchange_rate numeric\(20,6\) not null default 15300/);
  assert.match(migration, /fx_buffer_percent numeric\(6,3\) not null default 2/);
  assert.match(migration, /product_markup_percent numeric\(6,3\) not null default 3/);
  assert.match(migration, /pricing_updated_at/);
  assert.match(migration, /pricing_updated_by/);
  assert.match(migration, /revoke all on function public\.admin_update_pricing_policy[\s\S]*from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.admin_update_pricing_policy[\s\S]*to service_role/);
});

test("Pricing policy updates remain validated server-side and audited", () => {
  assert.match(edge, /body\.action === "pricing_policy_update"/);
  assert.match(edge, /admin_update_pricing_policy/);
  assert.match(edge, /pricing_policy: \{/);
  assert.match(edge, /commercial_exchange_rate:/);
  assert.match(migration, /pricing_policy_updated/);
  assert.match(migration, /admin_audit_log/);
});

test("Finance hub loads HomsCard USD costs and keeps the retail rate separate", () => {
  assert.match(index, /id="financePricingPolicyMount"/);
  assert.match(index, /renderFinancePricingPolicy\(result\)/);
  assert.match(adminLoader, /finance-pricing\.js\?v=20261203-usd-product-margin-v1/);
  assert.doesNotMatch(index, /finance-pricing\.js\?v=/);
  assert.match(pricing, /homscard/);
  assert.match(pricing, /USD/);
  assert.match(pricing, /product_markup_percent/);
  assert.match(pricing, /saleSyp/);
  assert.match(pricing, /const profitUsd = profitSyp != null && costMarketRate > 0[\s\S]*?profitSyp \/ \(costMarketRate \/ 100\)/);
  assert.doesNotMatch(pricing, /saleUsd|currentUsd/);
  assert.match(pricing, /سعر البيع المحفوظ/);
});

test("Live market rate is derived read-only from two recent agreeing provider snapshots", () => {
  assert.match(edge, /from\("fx_rate_snapshots"\)/);
  assert.match(edge, /snapshot\.provider === "Liraty" \|\| snapshot\.provider === "LiraScope"/);
  assert.match(edge, /Date\.now\(\) - fxFetchedAt <= 8 \* 60 \* 60 \* 1000/);
  assert.match(edge, /live_market_exchange_rate: liveMarketRate/);
  assert.doesNotMatch(edge, /\.update\(\{\s*live_market_exchange_rate/);
  assert.match(fxRates, /insert\(rows\)/);
  assert.match(fxRates, /retail_prices_changed:false,store_settings_changed:false/);
  assert.doesNotMatch(fxRates, /protectedCandidate|fx_buffer_percent|market_exchange_rate/);
  assert.doesNotMatch(fxRates, /live_market_exchange_rate/);
  assert.match(pricing, /const costAtMarket = costMarketRate > 0 \? costUsd \* costMarketRate \/ 100 : null/);
  assert.match(pricing, /const saleSyp = costAtMarket == null \? null : Number\(\(costAtMarket \* \(1 \+ productMarkup \/ 100\)\)\.toFixed\(2\)\)/);
  assert.match(pricing, /const profitSyp = costAtMarket != null \? currentSyp - costAtMarket : null/);
  assert.doesNotMatch(pricing, /fxBufferSyp/);
  assert.match(pricing, /لا توجد قراءة حديثة ومتوافقة/);
});

test("Missing live market quote never silently falls back to the protected sale rate", () => {
  assert.match(pricing, /const costMarketRate = Number\(policy\.live_market_exchange_rate \|\| 0\)/);
  assert.doesNotMatch(pricing, /live_market_exchange_rate \|\| saleRate/);
  assert.match(pricing, /live_market_exchange_rate: Number\(latestPayload\?\.pricing_policy\?\.live_market_exchange_rate \|\| 0\)/);
  assert.match(pricing, /row\.costAtMarket == null \? '—'/);
  assert.match(pricing, /row\.profitSyp == null \? '—'/);
  assert.match(pricing, /live_market_exchange_rate: Number\(latestPayload\?\.pricing_policy\?\.live_market_exchange_rate \|\| 0\)/);
  assert.match(pricing, /#financePricingPolicyMount\{min-width:0;max-width:100%;overflow:hidden/);
  assert.match(pricing, /overflow-wrap:anywhere/);
  assert.match(pricing, /@media\(max-width:420px\).*grid-template-columns:minmax\(0,1fr\)/);
});

test("Finance preview is read-only and does not mutate current product prices", () => {
  assert.match(pricing, /اقتراحات للعرض فقط/);
  assert.match(pricing, /لا يتم تعديل أسعار المنتجات الحالية تلقائياً/);
  assert.match(pricing, /لم يتم تغيير أسعار المنتجات/);
});


test("Finance cost conversion requires a successful FX state and fresh provider source timestamps", () => {
  assert.match(edge, /from\("fx_rate_state"\)/);
  assert.match(edge, /source_updated_at/);
  assert.ok(edge.includes('const fxStateUsable = ["success", "rate_decrease_pending"].includes'));
  assert.match(edge, /Date\.now\(\) - sourceUpdatedAt <= 24 \* 60 \* 60 \* 1000/);
  assert.match(edge, /fx_state: fxState/);
  assert.ok(pricing.includes('const fxStateUsable = ["success", "rate_decrease_pending"].includes'));
  assert.match(pricing, /liveSourcesFresh/);
  assert.match(pricing, /liveProvidersDistinct/);
  assert.match(pricing, /مرجع السوق المسجل لتكلفة المورد/);
  assert.match(pricing, /أسعار البيع المحفوظة/);
  assert.doesNotMatch(pricing, /سعر البيع محمي من الانخفاض|سعر البيع يرتفع تلقائياً/);
  assert.match(pricing, /أخفينا تكلفة الشراء المحوّلة والربح بالليرة/);
});


test("Finance preview uses each product's configured markup instead of the global default", () => {
  assert.match(pricing, /product\.markup_percent == null \? markup : Number\(product\.markup_percent\)/);
  assert.match(pricing, /const productMarkup = Number\.isFinite\(configuredMarkup\) && configuredMarkup >= 0 \? configuredMarkup : markup/);
  assert.match(pricing, /costAtMarket \* \(1 \+ productMarkup \/ 100\)/);
  assert.doesNotMatch(pricing, /costAtMarket \* \(1 \+ markup \/ 100\)/);
});

test("Pricing policy save accepts only the suggestion markup and ignores retired FX settings", () => {
  const start = edge.indexOf('if (body.action === "pricing_policy_update")');
  const end = edge.indexOf('if (body.action === "exchange_rate_update")', start);
  assert.ok(start >= 0 && end > start);
  const action = edge.slice(start, end);
  assert.match(action, /const productMarkup = body\.product_markup_percent/);
  assert.match(action, /p_market_exchange_rate: 0/);
  assert.match(action, /p_fx_buffer_percent: 0/);
  assert.doesNotMatch(action, /\.from\("store_settings"\)|\.select\("market_exchange_rate,fx_buffer_percent"\)/);
  assert.doesNotMatch(action, /body\.market_exchange_rate|body\.fx_buffer_percent/);
  assert.doesNotMatch(pricing, /(?<!live_)market_exchange_rate: Number\(latestPayload/);
  assert.doesNotMatch(pricing, /fx_buffer_percent: 0/);
});


test("Finance preview offers a confirmed per-product price approval action", () => {
  assert.match(pricing, /data-approve-price/);
  assert.match(pricing, /window\.confirm\(message\)/);
  assert.match(pricing, /action: "pricing_suggestion_approve"/);
  assert.match(pricing, /price_syp: Number\(row\.saleSyp\.toFixed\(2\)\)/);
  assert.match(pricing, /لم يتم تفعيل المنتج أو تغيير سعر الدولار/);
});


test("Finance API derives cost FX from the latest common two-source batch", () => {
  assert.ok(edge.includes("latestFxBatchAt"));
  assert.ok(edge.includes("fxLastSuccessAt >= fxFetchedAt"));
});


test("Finance overview distinguishes USD-equivalent reporting from actual SYP customer payments", () => {
  const renderer = index.slice(index.indexOf("function renderFinance(finance)"), index.indexOf("function updateFinanceForm()"));
  assert.match(renderer, /دفتر القيمة المكافئة بالدولار/);
  assert.match(renderer, /طلبات الزبائن المسددة بالليرة/);
  assert.match(renderer, /لا تجمع صافي الدفترين معاً/);
  assert.match(renderer, /رأس المال المسجل في دفتر المالية/);
});

test("HomsCard supplier top-up expense is visibly flagged for classification review without changing ledger values", () => {
  const renderer = index.slice(index.indexOf("function renderFinance(finance)"), index.indexOf("function updateFinanceForm()"));
  assert.match(renderer, /تعبئة رصيد مورد HomsCard/);
  assert.match(renderer, /لم نغيّر تصنيفه أو قيمته/);
  assert.match(renderer, /إيصال الدفع وسجل رصيد المورد/);
});

test("FX monitor explains both snapshot freshness and source-data age", () => {
  assert.match(pricing, /عمر البيانات: /);
  assert.match(pricing, /الحد الأقصى 24 ساعة/);
  assert.match(pricing, /الجلب المشترك خلال آخر 8 ساعات/);
});
