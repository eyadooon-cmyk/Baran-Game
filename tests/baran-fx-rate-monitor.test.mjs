import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read("../supabase/migrations/20261127173000_baran_fx_rate_monitor.sql");
const worker = read("../supabase/functions/baran-fx-rates/index.ts");
const ui = read("../finance-pricing.js");
const index = read("../index.html");

test("FX monitor stores new and old Syrian pound units separately", () => {
  assert.match(migration, /buy_new numeric/);
  assert.match(migration, /sell_new numeric/);
  assert.match(migration, /buy_old numeric/);
  assert.match(migration, /sell_old numeric/);
  assert.match(worker, /const OLD_FACTOR = 100/);
  assert.match(worker, /redenomination_factor\)!==100/);
});

test("FX monitor reads two documented Damascus market providers", () => {
  assert.match(worker, /https:\/\/liraty\.com\/api\/v1\/latest\?city=damascus/);
  assert.match(worker, /https:\/\/jihat\.org\/api\/v1\/prices\/usd/);
  assert.match(worker, /Promise\.allSettled\(\[liraty\(\),jihat\(\)\]\)/);
});

test("Jihat response must explicitly identify the new Syrian lira before normalization", () => {
  assert.match(worker, /https:\/\/jihat\.org\/api\/v1\/prices\/usd/);
  assert.match(worker, /d\?\.unit!=="الليرة السورية الجديدة"/);
  assert.match(worker, /d\?\.black_market/);
  assert.match(worker, /normalized\("Jihat"/);
  assert.match(worker, /retail_prices_changed:false,store_settings_changed:false/);
});

test("Provider mismatch or stale data never replaces the latest accepted snapshot", () => {
  assert.match(worker, /MAX_AGE = 24 \* 60 \* 60 \* 1000/);
  assert.match(worker, /divergence>2/);
  assert.match(worker, /retained_previous_rate:true/);
  assert.match(worker, /status:"source_disagreement"/);
});

test("Automatic refresh is scheduled conservatively within the free provider quota", () => {
  assert.match(migration, /'0 \*\/6 \* \* \*'/);
  assert.match(migration, /baran-fx-market-rate-refresh/);
  assert.match(worker, /MANUAL_MIN_GAP = 6 \* 60 \* 60 \* 1000/);
  assert.match(worker, /CRON_MIN_GAP = 15 \* 60 \* 1000/);
});

test("FX refresh stores market evidence without changing retail settings or product prices", () => {
  assert.match(worker, /const candidate=Number\(\(\(a\.sell_old\+b\.sell_old\)\/2\)\.toFixed\(2\)\)/);
  assert.match(worker, /average_of_two_provider_sell_quotes_for_supplier_cost_accounting/);
  assert.match(worker, /retail_prices_changed:false,store_settings_changed:false/);
  assert.doesNotMatch(worker, /protectedCandidate|fx_buffer_percent|market_exchange_rate/);
});

test("Admin FX monitor UI provides a manual check and shows both sources", () => {
  assert.match(index, /callFxRatesApi/);
  assert.match(ui, /مراقب سعر الصرف السوري التلقائي/);
  assert.match(ui, /financeFxRefresh/);
  assert.match(ui, /Liraty/);
  assert.match(ui, /Jihat/);
  assert.match(ui, /\/100/);
});

test("Market decreases are accepted as market data, not held as retail-price changes", () => {
  assert.match(worker, /status:"success",last_success_at:now,applied_rate_old:candidate/);
  assert.match(worker, /rate_basis:"average_of_two_provider_sell_quotes_for_supplier_cost_accounting"/);
  assert.match(worker, /retail_prices_changed:false,store_settings_changed:false/);
  assert.match(ui, /rate_decrease_pending: "قراءة السوق صالحة لتكلفة المورد/);
});

test("A failed latest refresh cannot make old FX snapshots appear as live cost rates", () => {
  assert.ok(ui.includes('const fxStateUsable = ["success", "rate_decrease_pending"].includes'));
  assert.match(ui, /sourceUpdatedAt <= Date\.now\(\) \+ 5 \* 60 \* 1000/);
  assert.match(ui, /تعذر آخر تحديث — آخر قراءة محفوظة غير معتمدة كتكلفة حالية/);
});

test("FX provider fetch retries transient failures without weakening two-source consensus", () => {
  assert.match(worker, /for\(let attempt=0;attempt<2;attempt\+\+\)/);
  assert.match(worker, /AbortSignal\.timeout\(8000\)/);
  assert.match(worker, /Promise\.allSettled\(\[liraty\(\),jihat\(\)\]\)/);
  assert.match(worker, /good\.length!==2/);
});


test("FX monitor renders the latest common provider batch only", () => {
  assert.ok(ui.includes("const latestBatchAt = relevantSnapshots[0]?.fetched_at"));
  assert.ok(ui.includes("lastSuccessAt >= liveFetchedAt"));
  assert.ok(ui.includes("const latest = Object.fromEntries(liveRows.map"));
});

test("FX monitor never presents the retired protected rate as a supplier-cost rate", () => {
  assert.doesNotMatch(ui, /applied_rate_old/);
  assert.match(ui, /أسعار البيع للزبائن/);
  assert.match(ui, /محفوظة بالليرة/);
});
