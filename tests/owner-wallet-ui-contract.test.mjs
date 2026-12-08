import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("owner wallet UI exposes only the supported funding request flow", () => {
  assert.match(html, /ownerWalletRpc\("submit_funding_request",\s*\{/);
  assert.match(html, /id="ownerWalletFundingPanel"/);
  assert.match(html, /function moveOwnerWalletToolsToAdmin\(\)[\s\S]*?ownerWalletFundingPanel/);
  assert.match(html, /loadOwnerFundingHistory\(\)/);
  assert.doesNotMatch(html, /ownerWalletRpc\("(?:get_exchange_settings|update_exchange_rates|exchange_currency|find_recipient|submit_usd_sale_request)"/);
  assert.doesNotMatch(html, /walletExchangeAdminPanel|walletExchangeRates|walletExchangeSource|ownerUsdSalePanel|submitOwnerUsdSaleRequest|findOwnerUsdSaleRecipient/);
  assert.doesNotMatch(html, /owner_usd_sale|ownerUsdSale|walletExchange|wallet_exchange|walletAdminTransfers/);
});
