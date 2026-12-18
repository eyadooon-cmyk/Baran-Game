#!/usr/bin/env node
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const checkout = read('supabase/migrations/20261202065022_20261202100000_homscard_selected_product_checkout.sql');
const legacyRemoval = read('supabase/migrations/20261202170000_remove_legacy_homscard_checkout_rpcs.sql');
const finalize = read('supabase/migrations/20261127190000_homscard_settlement_after_disable.sql');
const gateway = read('supabase/functions/baran-order-gateway/index.ts');
const reconcile = read('supabase/functions/baran-homscard-reconcile/index.ts');

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `Missing section start: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing section end: ${end}`);
  return source.slice(from, to);
}

test('managed HomsCard checkout serializes idempotent requests before creating or charging an order', () => {
  assert.match(checkout, /pg_advisory_xact_lock\s*\(/i);
  assert.match(checkout, /client_request_id\s*=\s*p_request_id/i);
  assert.match(checkout, /IF FOUND THEN[\s\S]*?RETURN jsonb_build_object\('success',true,'duplicate',true/i);
  assert.match(checkout, /INSERT INTO public\.orders\s*\(/i);
  assert.match(checkout, /SELECT CASE WHEN p_payment_currency[\s\S]*?FOR UPDATE/i);
  assert.match(checkout, /UPDATE public\.wallets SET[\s\S]*?balance_usd[\s\S]*?balance_syp/i);
  assert.match(checkout, /INSERT INTO public\.wallet_transactions[\s\S]*?'order_payment'/i);
  assert.match(checkout, /INSERT INTO public\.order_fulfillment/i);
  assert.match(checkout, /baran_supplier_prepare_order\s*\(/i);
  assert.match(checkout, /supplier_order_uuid\s*=\s*v_supplier_uuid/i);
});

test('current production checkout is explicitly recognized as not coupon-discount capable', () => {
  const signature = section(checkout, 'CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(', ')\nRETURNS jsonb');
  assert.match(signature, /p_user_id uuid[\s\S]*p_request_id uuid/i);
  assert.doesNotMatch(signature, /coupon|discount/i);
  assert.doesNotMatch(checkout, /baran_club_private\.coupons|reserve_coupon|discount_amount|net_paid_amount/i);
  assert.match(checkout, /v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END/i);
    assert.ok(checkout.includes("VALUES(p_user_id,v_amount,p_payment_currency,'order_payment'"));
});

test('legacy fixed and variable HomsCard RPCs are removed in favor of one selected-product path', () => {
  assert.match(legacyRemoval, /drop function if exists public\.baran_create_homscard_fixed_order/i);
  assert.match(legacyRemoval, /drop function if exists public\.baran_create_homscard_variable_order/i);
  assert.match(legacyRemoval, /all managed HomsCard fixed\/quantity products now use the selected-product RPC/i);
  assert.match(legacyRemoval, /comment on function public\.baran_create_homscard_selected_order/i);
});

test('only the exact recorded supplier attempt can complete an order', () => {
  assert.match(finalize, /v_attempt_uuid is distinct from v_f\.supplier_order_uuid/i);
  assert.match(finalize, /v_attempt_status='succeeded' and p_result<>'succeeded'/i);
  const success = section(finalize, "else\n    if p_supplier_reference", "\n  end if;\nend;\n\$function\$;");
  assert.match(success, /attempt_status='succeeded'/i);
  assert.match(success, /supplier_status='completed'/i);
  assert.match(success, /dispatch_state='succeeded'/i);
  assert.match(success, /refund_status='not_required'/i);
  assert.match(success, /update public\.orders set status='completed'/i);
  assert.match(success, /insert into public\.order_status_events/i);
});

test('unknown supplier results remain pending and never auto-refund or resend', () => {
  const unknown = section(finalize, "if p_result='unknown' then", "elsif p_result='failed' then");
  assert.match(unknown, /dispatch_state='awaiting_result'/i);
  assert.match(unknown, /status='awaiting_supplier'/i);
  assert.doesNotMatch(unknown, /baran_refund_failed_supplier_order/i);
  assert.doesNotMatch(unknown, /dispatch_state\s*=\s*'queued'/i);
});

test('confirmed supplier failure alone enters the failed-order refund routine', () => {
  const failed = section(finalize, "elsif p_result='failed' then", "else\n    if p_supplier_reference");
  assert.match(failed, /supplier_status='failed'/i);
  assert.match(failed, /dispatch_state='failed'/i);
  assert.match(failed, /refund_status='pending'/i);
  assert.match(failed, /baran_refund_failed_supplier_order\s*\(/i);
});

test('gateway and reconciliation both use the same authoritative finalizer', () => {
  assert.match(gateway, /admin\.rpc\("baran_supplier_finalize_order"/);
  assert.match(reconcile, /admin\.rpc\(\s*"baran_supplier_finalize_order"/);
  assert.match(reconcile, /Number\(order\.quantity\) !== result\.quantity/);
});
