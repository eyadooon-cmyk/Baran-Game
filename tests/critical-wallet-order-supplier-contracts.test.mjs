import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');

const selectedCheckout = migration('20261206203003_fix_homscard_telecom_checkout_markup_2_percent.sql');
const fixedCheckout = migration('20261201060000_secure_freefire_fixed_checkout.sql');
const walletOnCompletion = migration('20261120180000_baro_wallet_charge_on_completion.sql');
const supplierSettlement = migration('20261127190000_homscard_settlement_after_disable.sql');

test('HomsCard selected checkout validates request and serializes idempotent retries', () => {
  assert.match(selectedCheckout, /p_request_id\s+uuid/i);
  assert.match(selectedCheckout, /pg_advisory_xact_lock\s*\(/i);
  assert.match(selectedCheckout, /client_request_id\s*=\s*p_request_id/i);
  assert.match(selectedCheckout, /معرّف الطلب مستخدم لطلب مختلف/);
});

test('HomsCard selected checkout requires an enabled product, supplier mapping, and purchase control', () => {
  assert.match(selectedCheckout, /p\.is_active\s*=\s*true/i);
  assert.match(selectedCheckout, /p\.catalog_visible\s*=\s*true/i);
  assert.match(selectedCheckout, /sp\.is_preferred\s*=\s*true/i);
  assert.match(selectedCheckout, /baran_homscard_selected_purchase_allows/i);
  assert.match(selectedCheckout, /page_status\s*=\s*'success'/i);
});

test('HomsCard selected checkout locks the wallet and rejects insufficient balance before charging', () => {
  assert.match(selectedCheckout, /for update/i);
  assert.match(selectedCheckout, /v_balance\s*<\s*v_amount/i);
  assert.match(selectedCheckout, /update public\.wallets/i);
  assert.match(selectedCheckout, /insert into public\.wallet_transactions/i);
});

test('HomsCard selected checkout requires a real supplier attempt before a paid order can commit', () => {
  assert.match(selectedCheckout, /baran_supplier_prepare_order/i);
  assert.match(selectedCheckout, /supplier_order_uuid/i);
  assert.match(selectedCheckout, /v_attempt_id is null or v_supplier_uuid is null/i);
  assert.match(selectedCheckout, /revoke all on function/i);
  assert.match(selectedCheckout, /to service_role/i);
});

test('fixed Free Fire checkout keeps its approved product-to-SKU allowlist', () => {
  for (const sku of ['FREEFIRE_ROBOT_110', 'FREEFIRE_ROBOT_210', 'FREEFIRE_ROBOT_583', 'FREEFIRE_ROBOT_1188', 'FREEFIRE_ROBOT_2420']) {
    assert.ok(fixedCheckout.includes(sku), `Missing approved product code: ${sku}`);
  }
  assert.match(fixedCheckout, /baran_purchase_control_allows/i);
  assert.match(fixedCheckout, /v_balance\s*<\s*v_amount/i);
  assert.match(fixedCheckout, /to service_role/i);
});

test('BARO customer order creation defers wallet movement and makes retries idempotent', () => {
  assert.match(walletOnCompletion, /wallet_charge_mode in \('legacy_reserved','wallet_on_completion'\)/i);
  assert.match(walletOnCompletion, /wallet_changed',false/i);
  assert.match(walletOnCompletion, /wallet_charge_replayed/i);
  assert.match(walletOnCompletion, /idempotency_key\s*=\s*p_idempotency_key/i);
  assert.match(walletOnCompletion, /wallet_transactions_baro_manual_order_charge_uidx/i);
});

test('BARO wallet is charged only on verified completion and after a balance check', () => {
  assert.match(walletOnCompletion, /v_target_status\s*=\s*'completed'\s+and\s+v_order\.wallet_charged_at is null/i);
  assert.match(walletOnCompletion, /v_wallet\.balance_usd\s*<\s*v_amount/i);
  assert.match(walletOnCompletion, /v_wallet\.balance_syp\s*<\s*v_amount/i);
  assert.match(walletOnCompletion, /wallet_charged_at\s*=\s*case when v_target_status='completed'/i);
  assert.match(walletOnCompletion, /revoke execute on function/i);
});

test('supplier settlement binds outcomes to the exact recorded supplier attempt', () => {
  assert.match(supplierSettlement, /v_attempt_uuid is distinct from v_f\.supplier_order_uuid/i);
  assert.match(supplierSettlement, /v_attempt_status='succeeded' and p_result<>'succeeded'/i);
});

test('unknown supplier outcomes never trigger an automatic refund or resend', () => {
  const unknownBranch = supplierSettlement.split("if p_result='unknown' then")[1]?.split("elsif p_result='failed' then")[0] ?? '';
  assert.ok(unknownBranch.length > 0, 'Unknown-result branch must exist');
  assert.match(unknownBranch, /awaiting_result/i);
  assert.match(unknownBranch, /'refunded',false/i);
  assert.doesNotMatch(unknownBranch, /baran_refund_failed_supplier_order/i);
  assert.doesNotMatch(unknownBranch, /dispatch_state\s*=\s*'queued'/i);
});

test('supplier refunds are restricted to a confirmed failed result', () => {
  const failedBranch = supplierSettlement.split("elsif p_result='failed' then")[1]?.split('else\n    if p_supplier_reference')[0] ?? '';
  assert.ok(failedBranch.length > 0, 'Confirmed-failure branch must exist');
  assert.match(failedBranch, /baran_refund_failed_supplier_order/i);
  assert.match(failedBranch, /refund_status='pending'/i);
});
