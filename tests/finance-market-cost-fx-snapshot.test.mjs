import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migration-recovery/candidates/20261224200000_separate_supplier_cost_fx_from_retail_rate.sql", import.meta.url), "utf8");
const providerMigration = readFileSync(new URL("../supabase/migrations/20261230160000_add_jihat_fx_provider.sql", import.meta.url), "utf8");
const gateway = readFileSync(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const connector = readFileSync(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");
const adminFinanceSource = readFileSync(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");
const financePricingSource = readFileSync(new URL("../finance-pricing.js", import.meta.url), "utf8");

test("Saved SYP retail prices are independent from FX and legacy protection settings", () => {
  assert.match(migration, /NEW\.unit_price_syp := v_price_syp/);
  assert.match(migration, /NEW\.unit_price_usd := round\(v_price_syp \/ v_cost_rate,8\)/);
  assert.match(migration, /NEW\.total_price_usd := round\(NEW\.unit_price_usd \* NEW\.quantity,8\)/);
  assert.match(migration, /NEW\.total_price_syp := round\(v_price_syp \* NEW\.quantity,2\)/);
  assert.match(migration, /sync_product_syp_prices\(\)[\s\S]*?RETURN NEW/);
  assert.match(migration, /sync_homscard_product_syp_price_floor\(\)[\s\S]*?RETURN NEW/);
  assert.match(migration, /Legacy protected-rate settings are ignored/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET/i);
  assert.doesNotMatch(migration, /UPDATE public\.admin_finance_entries/i);
});

test("USD supplier cost uses a separate immutable two-source market snapshot", () => {
  assert.match(migration, /supplier_cost_exchange_rate_snapshot numeric\(20,6\)/);
  assert.match(migration, /supplier_cost_fx_source_a_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_source_b_id bigint REFERENCES public\.fx_rate_snapshots\(id\)/);
  assert.match(migration, /supplier_cost_fx_captured_at timestamptz/);
  assert.match(migration, /s\.provider IN \('Liraty','Jihat'\)/);
  assert.match(migration, /s\.fetched_at>=now\(\)-interval '8 hours'/);
  assert.match(migration, /s\.source_updated_at>=now\(\)-interval '24 hours'/);
  assert.match(migration, /v_source_count<>2 OR v_row_count<>2/);
  assert.match(gateway, /readFreshMarketFxEvidence/);
  assert.match(gateway, /\["success", "rate_decrease_pending"\]/);
  assert.match(gateway, /sellNew/);
  assert.match(migration, /v_divergence>2/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate_snapshot := round\(v_cost_rate,6\)/);
  assert.match(migration, /لم ننشئ الطلب ولم نخصم الرصيد/);
});

test("Jihat is additive while historical LiraScope snapshots remain accepted", () => {
  assert.match(providerMigration, /CHECK \(provider IN \('Liraty','LiraScope','Jihat'\)\)/);
  assert.match(providerMigration, /provider IN \('Liraty','LiraScope','Jihat'\)/);
  assert.match(providerMigration, /max\(s\.id\) FILTER \(WHERE s\.provider IN \('LiraScope','Jihat'\)\)/);
  assert.doesNotMatch(providerMigration, /UPDATE public\.(orders|products)|DELETE FROM public\.fx_rate_snapshots/i);
});

test("Both automated and manual fulfilment use the order-time supplier-cost FX snapshot", () => {
  assert.match(migration, /apply_order_supplier_cost_fx_to_fulfillment/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OF supplier_cost_currency,supplier_cost_exchange_rate/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate := v_snapshot/);
  assert.match(migration, /Legacy orders keep their old rate/);
});

test("Captured order FX evidence cannot be rewritten and historical records stay unchanged", () => {
  assert.match(migration, /prevent_order_supplier_cost_fx_snapshot_change/);
  assert.match(migration, /BEFORE UPDATE OF supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /OLD\.supplier_cost_exchange_rate_snapshot IS DISTINCT FROM NEW\.supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /قيد تسوية منفصل/);
  assert.doesNotMatch(migration, /UPDATE public\.orders\s+SET/i);
  assert.doesNotMatch(migration, /DELETE FROM public\.(orders|admin_finance_entries)/i);
});

test("Telecom retail prices are read from saved SYP prices while supplier cost FX stays separate", () => {
  assert.match(migration, /NEW\.unit_price_syp := v_price_syp/);
  assert.match(migration, /NEW\.supplier_cost_exchange_rate_snapshot := round\(v_cost_rate,6\)/);
  assert.doesNotMatch(migration, /current_rate := 1\.5/);
});


test("Selected HomsCard checkout validates saved SYP retail against order-time market supplier cost", () => {
  assert.match(migration, /baran_create_homscard_selected_order\(uuid,text,integer,text,text,uuid,numeric\)/);
  assert.match(migration, /v_order\.supplier_cost_exchange_rate_snapshot/);
  assert.match(migration, /round\(v_cost\*v_order\.supplier_cost_exchange_rate_snapshot,2\)/);
  assert.match(migration, /سعر البيع المحفوظ لا يغطي تكلفة المورد بسعر السوق وقت الطلب/);
  assert.match(gateway, /from\("fx_rate_state"\)/);
  assert.match(gateway, /const savedRetailUnitSyp=Number\(product\.price_syp\)/);
  assert.match(gateway, /savedRetailUnitSyp\*quantity/);
  assert.match(gateway, /savedRetailUnitSyp\+0\.001>=costAtMarketSyp/);
});

test("HomsCard imports never reprice an existing retail product or auto-activate a new unpriced product", () => {
  assert.match(connector, /retail_price_changed: false/);
  assert.match(connector, /const savedPriceSyp = Number\(linkedProduct\?\.price_syp\)/);
  assert.doesNotMatch(connector, /pricePatch/);
  assert.match(connector, /const canAutoApprove = false/);
});


test("Price approval is explicit, server-validated, and audited without activating the product", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_approve_product_syp_price/);
  assert.match(migration, /p_price_syp\+0\.001<round\(v_supplier_cost\*v_market_rate,2\)/);
  assert.match(migration, /product_syp_price_suggestion_approved/);
  assert.match(migration, /'product_activated',false/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_approve_product_syp_price\(uuid,uuid,numeric\)/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_approve_product_syp_price\(uuid,uuid,numeric\)\s+TO service_role/);
  assert.match(adminFinanceSource, /body.action === "pricing_suggestion_approve"/);
  assert.match(adminFinanceSource, /admin_approve_product_syp_price/);
});



test("changing the default suggestion markup syncs inherited metadata without changing retail prices", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.sync_default_product_markup()");
  const end = migration.indexOf("$function$;", start) + "$function$;".length;
  assert.ok(start >= 0 && end > start);
  const fn = migration.slice(start, end);
  assert.match(fn, /SET markup_percent = NEW\.product_markup_percent/);
  assert.doesNotMatch(fn, /SET (?:price_syp|price_usd)\s*=/);
});

test("Supplier mapping triggers cannot rewrite retail prices and SYP is never derived from FX", () => {
  assert.ok(migration.includes("CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()"));
  const usdSyncStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()");
  const usdSyncEnd = migration.indexOf("$function$;", usdSyncStart);
  const usdSync = migration.slice(usdSyncStart, usdSyncEnd);
  assert.match(usdSync, /p\.category='telecom'/);
  assert.match(usdSync, /SET price_usd=greatest/);
  assert.match(usdSync, /coalesce\(p\.price_usd,0\)<round\(NEW\.unit_cost\*1\.02,8\)/);
  assert.doesNotMatch(usdSync, /price_syp\s*=/);

  const sypTriggerStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.set_product_price_syp_new_currency()");
  const sypTriggerEnd = migration.indexOf("$function$;", sypTriggerStart);
  const sypTrigger = migration.slice(sypTriggerStart, sypTriggerEnd);
  assert.match(sypTrigger, /BEGIN\s+RETURN NEW/);
  assert.doesNotMatch(sypTrigger, /price_usd|exchange_rate|ceil\(/);
});

test("Approved game retail prices remain fixed in storefront catalog responses", () => {
  assert.ok(gateway.includes("sale_unit_syp: Number(pricing.salePriceFloorSyp)"));
  assert.ok(gateway.includes("price_syp: Number(pricing.salePriceFloorSyp)"));
  assert.ok(gateway.includes("const savedSaleSyp = Number(product.price_syp)"));
  assert.ok(gateway.includes("const saleSyp = savedSaleSyp"));
  assert.ok(gateway.includes("savedSaleSyp + 0.001 < liveCostAtMarketSyp"));
});

test("Only selected checkout overload with verified live supplier cost remains executable", () => {
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order("));
  assert.ok(migration.includes("FROM PUBLIC, anon, authenticated, service_role;"));
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(\n  uuid,text,integer,text,text,uuid,numeric\n) FROM PUBLIC, anon, authenticated, service_role;"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order("));
  assert.ok(migration.includes("uuid,text,integer,text,text,uuid,numeric"));
});

test("A legacy retail-decrease hold does not invalidate fresh two-source supplier-cost FX", () => {
  assert.ok(migration.includes("v_fx_status IS NULL OR v_fx_status NOT IN ('success','rate_decrease_pending')"));
  assert.ok(gateway.includes("async function readFreshMarketFxEvidence"));
  assert.ok(gateway.includes('["success", "rate_decrease_pending"].includes'));
  assert.ok(gateway.includes("sellNew"));
  assert.ok(gateway.includes("sellOld"));
});

test("Market FX order snapshots reject future state timestamps", () => {
  assert.ok(migration.includes("v_last_success>now()+interval '5 minutes'"));
  assert.ok(gateway.includes("lastSuccessAt > now + 5 * 60 * 1000"));
});

test("Market evidence and FX state must refer to the exact same successful batch", () => {
  assert.ok(gateway.includes("lastSuccessAt < fetchedAt"));
  assert.ok(adminFinanceSource.includes("latestFxBatchAt"));
  assert.ok(adminFinanceSource.includes("fxLastSuccessAt >= fxFetchedAt"));
});


test("Telecom and unsupported product categories stay outside FX-based retail suggestions", () => {
  assert.match(financePricingSource, /suggestionCategories = new Set\(\["game","app","ai","vpn","gift_card"\]\)/);
  assert.match(financePricingSource, /!suggestionCategories\.has\(String\(product\.category\)\)/);
  assert.match(financePricingSource, /الاتصالات لها سياسة تسعير منفصلة ولا تدخل في هذه الاقتراحات/);
});
