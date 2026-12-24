import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const gateway = await readFile(new URL("../supabase/functions/baran-order-gateway/index.ts", import.meta.url), "utf8");
const walletMigration = await readFile(new URL("../supabase/migrations/20261130000100_restore_homscard_wallet_catalog.sql", import.meta.url), "utf8");
const walletFlow = html.match(/<script id="baran-wallet-two-step-logic-20261129">([\s\S]*?)<\/script>/)?.[1] ?? "";
const walletSection = html.match(/<section id="digitalWalletsStore"[\s\S]*?<\/section>/)?.[0] ?? "";
const walletGateway = gateway.match(/const approvedWallets = new Map\([\s\S]*?wallet_products: scopedWallets,[\s\S]*?\n      \}\);/)?.[0] ?? "";
const walletProductPush = gateway.match(/walletProducts\.push\(\{[\s\S]*?\}\);/)?.[0] ?? "";

test("wallet receipt flow keeps the requested field order", () => {
  const fields = ["current.field","رقم الحوالة / رمز التحويل","صورة إيصال التحويل","مبلغ الشحن بالليرة السورية الجديدة","function refreshReview()"];
  let previous = -1;
  for (const field of fields) {
    const index = walletFlow.indexOf(field);
    assert.ok(index > previous, `wallet field order missing or incorrect: ${field}`);
    previous = index;
  }
});

test("wallet receipt preview remains local and is never uploaded", () => {
  assert.match(walletFlow, /URL\.createObjectURL\(file\)/);
  assert.match(walletFlow, /URL\.revokeObjectURL/);
  assert.match(walletFlow, /معاينة محلية فقط/);
  assert.doesNotMatch(walletFlow, /\.storage\.from\(|\.upload\(/);
});

test("wallet section reads the dedicated live catalog and has no static supplier prices", () => {
  assert.match(html, /action:"homscard_variable_catalog"/);
  assert.match(walletFlow, /client\.functions\.invoke\("baran-order-gateway"/);
  assert.match(walletFlow, /window\.refreshBaranWalletCatalog/);
  assert.match(walletSection, /data-wallet-live-grid/);
  assert.match(walletSection, /data-wallet-live-count/);
  assert.match(walletFlow, /visible=liveWalletProducts\.filter\(product=>cfg\[product\.wallet_key\]\?\.available===true\)/);
  assert.match(walletFlow, /String\(product\.name\|\|item\.name\)/);
  assert.doesNotMatch(walletSection, /data-wallet-price=|\$1\.0[45]|165\.74|164\.16|حمص\s*كارد|HomsCard/i);
});

test("wallet catalog endpoint is public, read-only, and limited to the three approved products", () => {
  assert.match(gateway, /const isPublicVariableCatalog = body\?\.action === "homscard_variable_catalog"/);
  assert.match(gateway, /!isPublicTelecomCatalog && !isPublicWalletCatalog && !isPublicVariableCatalog/);
  assert.match(walletGateway, /HOMSCARD_WALLET_USDT_BEP20/);
  assert.match(walletGateway, /HOMSCARD_WALLET_WHISH_MONEY/);
  assert.match(walletGateway, /HOMSCARD_WALLET_SHAM_CASH/);
  assert.match(walletGateway, /\["1217", "1218", "1219"\]/);
  assert.match(walletGateway, /can_purchase: false/);
  assert.match(walletGateway, /can_create_order: false/);
  assert.match(walletGateway, /charged: false/);
  assert.match(walletGateway, /order_created: false/);
  assert.doesNotMatch(walletGateway, /homscardDispatchOrder|order\.php|baran_supplier_create_order/i);
  assert.match(walletProductPush, /wallet_key: walletKey/);
  assert.doesNotMatch(walletProductPush, /provider:|source:/);
});

test("wallet pricing and quantity limits are sourced from the live API response", () => {
  assert.match(walletGateway, /live\.price/);
  assert.match(walletGateway, /live\.qty_values/);
  assert.match(walletGateway, /live\.params/);
  assert.match(walletFlow, /product\.min_quantity/);
  assert.match(walletFlow, /product\.sale_unit_usd/);
  assert.match(walletFlow, /product\.sale_unit_syp/);
  assert.match(walletFlow, /product\.market_rate_new/);
  assert.doesNotMatch(walletFlow, /\.from\("products"\)|HOMSCARD_WALLET_/);
});

test("wallet purchase remains disabled and no order or wallet debit action is exposed", () => {
  assert.match(walletFlow, /disabled\.disabled=true/);
  assert.match(walletFlow, /الشراء قريباً — غير متاح حالياً/);
  assert.match(html, /action:"homscard_variable_catalog"/);
  assert.doesNotMatch(walletFlow, /action:"(?:homscard_variable_create|create_order|wallet_debit|wallet_charge)"/);
  assert.doesNotMatch(walletFlow, /wallet_transactions|baran_order_gateway/i);
});

test("USDT BEP20 and Whish Money do not ask for Sham Cash receipt fields", () => {
  assert.match(walletFlow, /if\(current!==cfg\.usdt&&current!==cfg\.whish\)\{/);
  assert.match(walletFlow, /current===cfg\.usdt\|\|current===cfg\.whish\?\[\]:\[\["رمز التحويل"/);
  assert.match(walletFlow, /field:"رقم محفظة Whish Money"/);
});

test("wallet details cannot proceed without a valid live API product", () => {
  assert.match(walletFlow, /next\.disabled=!current\.available/);
  assert.match(walletFlow, /if\(step===2&&!current\.available\)step=1/);
  assert.match(walletFlow, /الخدمة غير متاحة حالياً/);
});

test("wallet catalog restores the three approved products and preferred supplier mappings", () => {
  for (const code of ["HOMSCARD_WALLET_USDT_BEP20","HOMSCARD_WALLET_WHISH_MONEY","HOMSCARD_WALLET_SHAM_CASH"]) {
    assert.ok(walletMigration.includes(code));
  }
  for (const sku of ["1217","1218","1219"]) assert.ok(walletMigration.includes("'"+sku+"'"));
  assert.match(walletMigration, /products_category_check[\s\S]*'wallet'/);
  assert.match(walletMigration, /category\s*=\s*'wallet'/);
  assert.match(walletMigration, /markup_percent\s*=\s*5\.000/);
  assert.match(walletMigration, /is_preferred\s*=\s*true/);
  assert.match(walletMigration, /catalog_visible\s*=\s*false/);
  assert.match(walletMigration, /raise exception/i);
  assert.match(gateway, /wallet_products: scopedWallets/);
  assert.match(gateway, /can_purchase: false/);
  assert.match(gateway, /can_create_order: false/);
});


test("wallet storefront uses the dedicated public read-only catalog contract", () => {
  assert.match(walletFlow, /body:\{action:"baran_wallet_catalog"\}/);
  assert.match(walletFlow, /Array\.isArray\(data\.products\)/);
  assert.match(walletFlow, /liveWalletProducts=Array\.isArray\(data\.products\)\?data\.products:\[\]/);
  assert.doesNotMatch(walletFlow, /wallet_products|homscard_variable_catalog/);
  assert.match(gateway, /const isPublicWalletCatalog = body\?\.action === "baran_wallet_catalog"/);
  const dedicatedWalletCatalog = gateway.slice(gateway.indexOf("if (isPublicWalletCatalog)"), gateway.indexOf('if (body?.action === "homscard_telecom_catalog")'));
  assert.match(dedicatedWalletCatalog, /products,/);
  assert.match(dedicatedWalletCatalog, /can_purchase: false/);
  assert.match(dedicatedWalletCatalog, /can_create_order: false/);
  assert.match(dedicatedWalletCatalog, /charged: false/);
  assert.match(dedicatedWalletCatalog, /order_created: false/);
});

test("Wallet retail unit prices stay saved in SYP while live FX only converts the requested nominal amount", () => {
  const dedicatedWalletCatalog = gateway.slice(gateway.indexOf("if (isPublicWalletCatalog)"), gateway.indexOf('if (body?.action === "homscard_telecom_catalog")'));
  assert.match(dedicatedWalletCatalog, /price_syp/);
  assert.match(dedicatedWalletCatalog, /const saleUnitSyp = Number\(product\.price_syp\)/);
  assert.match(dedicatedWalletCatalog, /market_rate_new: marketRateNew/);
  assert.match(gateway, /const saleUnitSyp = Number\(product\.price_syp\)[\s\S]*?walletProducts\.push/);
  assert.match(walletProductPush, /market_rate_new: Number\(marketFxEvidence\?\.sellNew\)/);
});
