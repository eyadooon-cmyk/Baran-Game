import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const walletMigration = await readFile(new URL("../supabase/migrations/20261128000100_prepare_private_wallet_receipts.sql", import.meta.url), "utf8");
const walletFlow = html.match(/<script id="baran-wallet-two-step-logic-20261129">([\s\S]*?)<\/script>/)?.[1] ?? "";
const walletSection = html.match(/<section id="digitalWalletsStore"[\s\S]*?<\/section>/)?.[0] ?? "";
const walletGateway = gateway.slice(gateway.indexOf("if (isPublicWalletCatalog)"), gateway.indexOf('if (body?.action === "homscard_telecom_catalog")'));

test("wallet storefront calls the matching public read-only API contract", () => {
  assert.match(walletFlow, /body:\{action:"baran_wallet_catalog"\}/);
  assert.match(walletFlow, /Array\.isArray\(data\.products\)/);
  assert.match(walletFlow, /liveWalletProducts=Array\.isArray\(data\.products\)\?data\.products:\[\]/);
  assert.match(gateway, /const isPublicWalletCatalog = body\?\.action === "baran_wallet_catalog"/);
  assert.match(walletGateway, /products,/);
  assert.doesNotMatch(walletFlow, /wallet_products|homscard_variable_catalog/);
});

test("wallet catalog is limited to the three approved products and never creates orders", () => {
  for (const code of ["HOMSCARD_WALLET_USDT_BEP20","HOMSCARD_WALLET_WHISH_MONEY","HOMSCARD_WALLET_SHAM_CASH"]) {
    assert.ok(walletGateway.includes(code));
  }
  for (const sku of ['"1217"','"1218"','"1219"']) assert.ok(walletGateway.includes(sku));
  assert.match(walletGateway, /can_purchase: false/);
  assert.match(walletGateway, /can_create_order: false/);
  assert.match(walletGateway, /charged: false/);
  assert.match(walletGateway, /order_created: false/);
  assert.doesNotMatch(walletGateway, /homscardDispatchOrder|order\.php|baran_supplier_create_order/i);
});

test("wallet receipt is explicitly a local preview and is not falsely presented as submitted", () => {
  assert.match(walletFlow, /URL\.createObjectURL\(file\)/);
  assert.match(walletFlow, /URL\.revokeObjectURL/);
  assert.match(walletFlow, /معاينة محلية فقط/);
  assert.match(walletFlow, /لن يُرسل الإيصال لأن طلب التحويل غير مفعّل حالياً/);
  assert.doesNotMatch(walletFlow, /\.storage\.from\(|\.upload\(/);
  assert.match(walletMigration, /'baran-wallet-receipts'[\s\S]*?false/);
  assert.match(walletMigration, /Deliberately no client-facing storage\.objects policies/);
});

test("wallet checkout stays disabled and cannot charge or create an order", () => {
  assert.match(walletFlow, /الشراء قريباً — غير متاح حالياً/);
  assert.match(walletFlow, /disabled\.disabled=true/);
  assert.doesNotMatch(walletFlow, /action:"(?:homscard_variable_create|create_order|wallet_debit|wallet_charge)"/);
  assert.match(walletSection, /data-wallet-live-grid/);
  assert.match(walletSection, /data-wallet-live-count/);
});

test("wallet pricing and limits are accepted only from validated live catalog rows", () => {
  assert.match(walletFlow, /product\.min_quantity/);
  assert.match(walletFlow, /product\.sale_unit_usd/);
  assert.match(walletFlow, /product\.sale_unit_syp/);
  assert.match(walletFlow, /product\.market_rate_new/);
  assert.match(walletFlow, /if\(!Number\.isSafeInteger\(min\)/);
  assert.doesNotMatch(walletFlow, /\.from\("products"\)|HOMSCARD_WALLET_/);
});
