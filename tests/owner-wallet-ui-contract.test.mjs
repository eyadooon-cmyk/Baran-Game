import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("owner wallet UI exposes only the supported funding request flow", () => {
  assert.match(html, /ownerWalletRpc\("submit_funding_request",\s*\{/);
  assert.match(html, /id="ownerWalletFundingPanel"/);
  assert.match(html, /function moveOwnerWalletToolsToAdmin\(\)[\s\S]*?ownerWalletFundingPanel/);
  assert.match(html, /loadOwnerFundingHistory\(\)/);
  const ownerFundingCurrency = html.match(/<select id="ownerFundingCurrency">([\\s\\S]*?)<\\/select>/)?.[1] || "";
  assert.match(ownerFundingCurrency, /value="USD" selected/);
  assert.doesNotMatch(ownerFundingCurrency, /SYP|ليرة سورية/);
  const ownerFundingHandler = html.slice(html.indexOf("async function submitOwnerFundingRequest"), html.indexOf("async function loadOwnerFundingHistory"));
  assert.match(ownerFundingHandler, /currency!=="USD"/);
  assert.doesNotMatch(ownerFundingHandler, /currency==="SYP"/);
  assert.doesNotMatch(html, /ownerWalletRpc\("(?:get_exchange_settings|update_exchange_rates|exchange_currency|find_recipient|submit_usd_sale_request)"/);
  assert.doesNotMatch(html, /walletExchangeAdminPanel|walletExchangeRates|walletExchangeSource|ownerUsdSalePanel|submitOwnerUsdSaleRequest|findOwnerUsdSaleRecipient/);
  assert.doesNotMatch(html, /owner_usd_sale|ownerUsdSale|walletExchange|wallet_exchange|walletAdminTransfers/);
});


test("all inline classic scripts in index.html parse successfully", () => {
  const pattern = new RegExp("<script(?![^>]*src=)([^>]*)>([\\s\\S]*?)</script>", "gi");
  let match;
  let checked = 0;
  while ((match = pattern.exec(html))) {
    const attrs = match[1];
    if (/application\/ld\+json|type=["']module/i.test(attrs)) continue;
    const code = match[2].trim();
    if (!code) continue;
    assert.doesNotThrow(() => new vm.Script(code, { filename: "index.html:inline-script" }));
    checked += 1;
  }
  assert.ok(checked > 0, "expected inline JavaScript to be checked");
});


test("owner funding request handler is declared exactly once at top-level source", () => {
  const declarations = html.match(/async function submitOwnerFundingRequest\s*\(/g) || [];
  assert.equal(declarations.length, 1, "owner funding handler must not be duplicated or nested");
  assert.doesNotMatch(
    html,
    /async function submitOwnerFundingRequest\s*\(\)\s*\{\s*async function submitOwnerFundingRequest\s*\(/,
    "owner funding handler must not wrap a second declaration"
  );
});


test("owner wallet funding API accepts USD only", async () => {
  const ownerWallet = await readFile(new URL("../supabase/functions/baran-owner-wallet/index.ts", import.meta.url), "utf8");
  assert.match(ownerWallet, /actionArgs\.p_currency !== "USD"/);
  assert.match(ownerWallet, /طلبات شحن محفظة المالك تُسجّل بالدولار الأمريكي/);
});
