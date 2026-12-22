import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const scheduler = await readFile(new URL("../supabase/operations/baran-homscard-pubg-live-intake-cron.sql", import.meta.url), "utf8");
const cronStart = worker.indexOf('if (body.source === "cron") {');
const adminBranch = worker.indexOf('} else {', cronStart);
const intakeStart = worker.indexOf('if (body.action === "quick_intake")');
const intakeEnd = worker.indexOf("const started = Date.now()", intakeStart);
assert.ok(cronStart >= 0 && adminBranch > cronStart && intakeStart > cronStart && intakeEnd > intakeStart);
const cronBranch = worker.slice(cronStart, adminBranch);
const intake = worker.slice(intakeStart, intakeEnd);

test("PUBG system intake is only reachable after the existing signed-cron HMAC verification", () => {
  const verify = cronBranch.indexOf('"baran_verify_homscard_catalog_signature"');
  assert.ok(verify >= 0);
  assert.ok(cronBranch.indexOf("if (verifyError || valid !== true)") > verify);
  assert.ok(cronBranch.indexOf('if (body.action === "quick_intake")') > cronBranch.indexOf("if (verifyError || valid !== true)"));
  assert.match(worker, /quick_intake is reserved for signed cron requests/);
});

test("system intake is restricted to the six known PUBG supplier SKUs", () => {
  assert.match(intake, /\["78","79","80","81","82","83"\]\.includes\(productId\)/);
  assert.match(intake, /SKU خارج قائمة PUBG المحددة/);
});

test("every SKU is read directly from the live HomsCard reseller API and matched exactly", () => {
  assert.match(intake, /pubgSkuPaths: Record<string, { live: string; livePath: string; page: string }>/);
  for (const sku of ["78","79","80","81","82","83"]) {
    assert.match(intake, new RegExp('products_id=' + sku));
    assert.match(intake, new RegExp('product\\.php\\?id=' + sku));
  }
  assert.match(intake, /fetch\(liveUrl,/);
  assert.match(intake, /api-token/);
  assert.match(intake, /X-Timestamp/);
  assert.match(intake, /X-Signature/);
  assert.match(intake, /normalizeHomsCardCatalog\(livePayload\)/);
  assert.match(intake, /fetch\(pubgSkuPaths\[productId\]\.page,/);
  assert.match(intake, /const livePath = pubgSkuPaths\[productId\]\.livePath/);
  assert.match(intake, /liveRows\.filter\(\(row: any\) => row\.id === productId\)/);
  assert.match(intake, /exactLiveRows\.length !== 1/);
});

test("system intake reuses the established product-page and validation contract", () => {
  for (const key of ["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method","mapping"]) {
    assert.match(intake, new RegExp('key: "' + key + '"'));
  }
  assert.match(intake, /status: blockers\.length \? "needs_review" : "ready_for_manual_approval"/);
  assert.match(intake, /identity_fingerprint/);
});

test("system audit is attributable and never changes product, mapping, checkout, order, or wallet state", () => {
  assert.match(intake, /execution_source: "signed_cron"/);
  assert.doesNotMatch(intake, /from\("admin_users"\)/);
  assert.doesNotMatch(intake, /created_by:\s*actorId/);
  assert.match(intake, /execution_source: "signed_cron"/);
  assert.match(intake, /from\("baran_homscard_catalog_sync_runs"\)/);
  assert.match(intake, /console\.log\("HOMSCARD_PUBG_SYSTEM_INTAKE_RESULT"/);
  assert.match(intake, /sync_run_id: syncRun\.id/);
  assert.doesNotMatch(intake, /from\("baran_homscard_catalog_change_events"\)\s*\.insert/);
  assert.doesNotMatch(intake, /from\("baran_homscard_audit_runs"\)/);
  assert.doesNotMatch(intake, /from\("baran_homscard_audit_items"\)\s*\.(?:insert|upsert|update|delete)/);
  assert.match(intake, /purchase_enabled: false/);
  assert.match(intake, /order_created: false/);
  assert.match(intake, /supplier_order_sent: false/);
  assert.match(intake, /wallet_charged: false/);
  assert.doesNotMatch(intake, /from\("(?:products|supplier_products|baran_purchase_controls|orders|wallet_transactions)"\)\s*\.(?:insert|update|delete)/);
});

test("the existing 30-minute catalog sync path remains present and unchanged as a fallback", () => {
  assert.match(worker, /const path = "\/reseller\/products\.php"/);
  assert.match(worker, /baran_homscard_catalog_sync_runs/);
  assert.match(worker, /normalizeHomsCardCatalog\(payload\)/);
});

test("post-deploy scheduler runs all six fixed PUBG SKUs after the existing catalog sync", () => {
  assert.match(scheduler, /2,32 \* \* \* \*/);
  assert.match(scheduler, /baran_homscard_reconcile_hmac/);
  assert.match(scheduler, /baran_verify_homscard_catalog_signature|x-baran-signature/);
  assert.match(scheduler, /array\['78','79','80','81','82','83'\]/);
  assert.match(scheduler, /action', 'quick_intake'/);
  assert.match(scheduler, /baran-homscard-catalog-sync/);
});

test("supplier product page images use a hostname-boundary allowlist", () => {
  assert.match(worker, /host === domain \|\| host\.endsWith\("\." \+ domain\)/);
  assert.match(worker, /allowedImageDomains = \["homscard\.com", "amazonaws\.com", "cloudfront\.net"\]/);
  assert.doesNotMatch(worker, /\(homscard\\\.com\|amazonaws\\\.com\|cloudfront\\\.net\)\$/);
});

test("supplier HTML entities are decoded exactly once", () => {
  const decoder = worker.slice(worker.indexOf("function decodeHtml"), worker.indexOf("function htmlAttr"));
  assert.equal((decoder.match(/\\.replace\\(/g) ?? []).length, 1);
  assert.match(decoder, /return value\.replace\(/);
  assert.match(decoder, /Number\.isInteger\(codePoint\).*codePoint <= 0x10ffff/);
  assert.doesNotMatch(decoder, /replace\(\/&amp;\/gi, "&"\).*replace\(\/&lt;\/gi/);
});
