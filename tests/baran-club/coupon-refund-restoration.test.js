#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { issueFullRefundCouponReplacement } = require('../../prototypes/baran-club/coupon-refund-restoration');

const original = (overrides = {}) => ({
  id: 'coupon-original-01',
  status: 'redeemed',
  redeemedOrderId: 'order-completed-01',
  actualDiscountCents: 160,
  pointsSpent: 1000,
  ...overrides,
});
const refund = (overrides = {}) => ({
  orderId: 'order-completed-01',
  settlementId: 'provider-refund-settlement-01',
  providerKey: 'payment-provider',
  providerEventId: 'provider-event-01',
  originalPaymentIntentId: 'payment-intent-01',
  originalPaymentTransactionId: 'payment-txn-01',
  sourceDigest: 'sha256:refund-evidence-01',
  evidenceVerified: true,
  status: 'settled',
  final: true,
  originalCapturedNetPaidMinor: 1840,
  priorCumulativeSettledRefundMinor: 0,
  settledRefundMinor: 1840,
  cumulativeSettledRefundMinor: 1840,
  currency: 'USD',
  originalCurrency: 'USD',
  settledAt: '2026-12-19T10:00:00.000Z',
  issuedAt: '2026-12-19T11:00:00.000Z',
  ...overrides,
});

test('issues one replacement at the exact applied discount after full final settlement', () => {
  const r = issueFullRefundCouponReplacement(original(), refund());
  assert.equal(r.ok, true);
  assert.equal(r.reason, 'replacement_issued');
  assert.equal(r.replacement.faceValueCents, 160);
  assert.equal(r.replacement.currency, 'USD');
  assert.equal(r.replacement.pointsToRestore, 0);
  assert.equal(r.pointsToRestore, 0);
});

test('replacement is one-use, non-transferable, non-stackable and expires after 30 days', () => {
  const r = issueFullRefundCouponReplacement(original(), refund());
  assert.equal(r.replacement.oneUse, true);
  assert.equal(r.replacement.transferable, false);
  assert.equal(r.replacement.stackableWithClubCoupon, false);
  assert.equal(Date.parse(r.replacement.expiresAt) - Date.parse(r.replacement.issuedAt), 30 * 86400000);
});

test('does not restore points used to issue the original coupon', () => {
  const r = issueFullRefundCouponReplacement(original({ pointsSpent: 9000 }), refund());
  assert.equal(r.ok, true);
  assert.equal(r.pointsToRestore, 0);
  assert.equal(r.replacement.pointsToRestore, 0);
  assert.equal(r.replacement.pointsSpentOnOriginal, 9000);
});

test('pending, failed, or non-final refund is rejected', () => {
  for (const patch of [
    { status: 'pending', final: false },
    { status: 'failed', final: true },
    { status: 'settled', final: false },
  ]) assert.equal(issueFullRefundCouponReplacement(original(), refund(patch)).reason, 'refund_not_finally_settled');
});

test('partial refund does not restore coupon', () => {
  assert.equal(
    issueFullRefundCouponReplacement(original(), refund({ settledRefundMinor: 1000, cumulativeSettledRefundMinor: 1000 })).reason,
    'full_refund_not_reached'
  );
});

test('cumulative refund above captured payment is rejected', () => {
  assert.equal(
    issueFullRefundCouponReplacement(original(), refund({ settledRefundMinor: 1841, cumulativeSettledRefundMinor: 1841 })).reason,
    'invalid_refund_amounts'
  );
});

test('refund must match original order and currency', () => {
  assert.equal(issueFullRefundCouponReplacement(original(), refund({ orderId: 'other-order' })).reason, 'refund_identity_mismatch');
  assert.equal(issueFullRefundCouponReplacement(original(), refund({ currency: 'EUR' })).reason, 'refund_currency_mismatch');
});

test('reserved failed-supplier coupon is not eligible for completed-order replacement', () => {
  assert.equal(issueFullRefundCouponReplacement(original({ status: 'reserved' }), refund()).reason, 'original_coupon_not_redeemed');
});

test('same settlement replay returns same replacement without a second issue', () => {
  const first = issueFullRefundCouponReplacement(original(), refund());
  const replay = issueFullRefundCouponReplacement(original(), refund(), [first.replacement]);
  assert.equal(replay.ok, true);
  assert.equal(replay.reason, 'already_issued');
  assert.deepEqual(replay.replacement, first.replacement);
  assert.equal(replay.pointsToRestore, 0);
});

test('conflicting second settlement cannot issue another replacement', () => {
  const first = issueFullRefundCouponReplacement(original(), refund());
  const second = issueFullRefundCouponReplacement(original(), refund({ settlementId: 'different-settlement' }), [first.replacement]);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'replacement_already_exists');
});

test('does not mutate original redeemed coupon', () => {
  const before = original();
  issueFullRefundCouponReplacement(before, refund());
  assert.deepEqual(before, original());
});

test('rejects invalid snapshots and impossible timestamps', () => {
  assert.equal(issueFullRefundCouponReplacement(original({ actualDiscountCents: 0 }), refund()).reason, 'invalid_original_discount_snapshot');
  assert.equal(issueFullRefundCouponReplacement(original(), refund({ settledAt: 'bad' })).reason, 'invalid_settlement_time');
});

test('requires linked authoritative refund and original-payment evidence', () => {
  for (const patch of [
    { evidenceVerified: false },
    { providerEventId: '' },
    { originalPaymentIntentId: '' },
    { originalPaymentTransactionId: '' },
    { sourceDigest: '' },
  ]) {
    assert.equal(
      issueFullRefundCouponReplacement(original(), refund(patch)).reason,
      'authoritative_refund_evidence_missing'
    );
  }
});

test('cumulative refund must equal prior settled total plus this provider settlement event', () => {
  assert.equal(
    issueFullRefundCouponReplacement(original(), refund({
      priorCumulativeSettledRefundMinor: 500,
      settledRefundMinor: 1840,
      cumulativeSettledRefundMinor: 1840,
    })).reason,
    'invalid_refund_amounts'
  );
  assert.equal(
    issueFullRefundCouponReplacement(original(), refund({
      priorCumulativeSettledRefundMinor: 500,
      settledRefundMinor: 1340,
      cumulativeSettledRefundMinor: 1840,
    })).ok,
    true
  );
});
