#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { transitionCoupon } = require('../../prototypes/baran-club/coupon-lifecycle');

const NOW = '2026-12-18T12:00:00.000Z';
const coupon = (overrides = {}) => ({
  id: 'coupon-1',
  ownerId: 'customer-1',
  status: 'available',
  expiresAt: '2027-01-01T00:00:00.000Z',
  reservedOrderId: null,
  reservationExpiresAt: null,
  ...overrides,
});
const reserve = (overrides = {}) => ({
  type: 'reserve',
  actorUserId: 'customer-1',
  orderId: 'order-1',
  now: NOW,
  reservationExpiresAt: '2026-12-18T12:10:00.000Z',
  couponFaceValueCents: 10,
  preDiscountGrossProfitCents: 40,
  actualDiscountCents: 10,
  postDiscountProfitCents: 30,
  ...overrides,
});

test('reserves an available coupon for its owner and one order', () => {
  const result = transitionCoupon(coupon(), reserve());
  assert.equal(result.ok, true);
  assert.equal(result.coupon.status, 'reserved');
  assert.equal(result.coupon.reservedOrderId, 'order-1');
});

test('rejects another customer', () => {
  assert.equal(transitionCoupon(coupon(), reserve({ actorUserId: 'other' })).reason, 'not_owner');
});

test('rejects reuse while reserved for another order', () => {
  const reserved = coupon({ status: 'reserved', reservedOrderId: 'order-2', reservationExpiresAt: '2026-12-18T12:10:00.000Z' });
  assert.equal(transitionCoupon(reserved, reserve()).reason, 'coupon_not_available');
});

test('same order reservation replay is idempotent', () => {
  const reserved = coupon({ status: 'reserved', reservedOrderId: 'order-1', reservationExpiresAt: '2026-12-18T12:10:00.000Z' });
  const result = transitionCoupon(reserved, reserve());
  assert.equal(result.ok, true);
  assert.equal(result.reason, 'already_reserved_for_order');
});

test('rejects expired coupon and reservation beyond coupon expiry', () => {
  assert.equal(transitionCoupon(coupon({ expiresAt: '2026-12-18T11:00:00.000Z' }), reserve()).reason, 'coupon_expired');
  assert.equal(transitionCoupon(coupon({ expiresAt: '2026-12-18T12:05:00.000Z' }), reserve()).reason, 'invalid_reservation_expiry');
});

test('rejects zero or negative post-discount profit', () => {
  assert.equal(transitionCoupon(coupon(), reserve({ postDiscountProfitCents: 0 })).reason, 'non_positive_post_discount_profit');
  assert.equal(transitionCoupon(coupon(), reserve({ postDiscountProfitCents: -1 })).reason, 'non_positive_post_discount_profit');
});

test('does not redeem before authoritative settlement confirmation', () => {
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  assert.equal(transitionCoupon(reserved, { type: 'redeem', orderId: 'order-1', now: NOW, settlementConfirmed: false, actualDiscountCents: 100, currency: 'USD' }).reason, 'settlement_not_confirmed');
});

test('redeems once after confirmed settlement even if the reservation timer elapsed', () => {
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  const redeemed = transitionCoupon(reserved, { type: 'redeem', orderId: 'order-1', now: '2026-12-18T12:11:00.000Z', settlementConfirmed: true, actualDiscountCents: 100, currency: 'USD' });
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.coupon.status, 'redeemed');
  assert.equal(redeemed.coupon.actualDiscountCents, 100);
  const replay = transitionCoupon(redeemed.coupon, { type: 'redeem', orderId: 'order-1', now: '2026-12-18T12:11:00.000Z', settlementConfirmed: true, actualDiscountCents: 100, currency: 'USD' });
  assert.equal(replay.ok, true);
  assert.equal(replay.reason, 'already_redeemed_for_order');
  assert.equal(transitionCoupon(redeemed.coupon, { type: 'redeem', orderId: 'order-2', now: NOW, settlementConfirmed: true, actualDiscountCents: 100, currency: 'USD' }).reason, 'reservation_mismatch');
});

test('keeps an expired reservation held until the supplier outcome is verified', () => {
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  const expiredAttempt = transitionCoupon(reserved, { type: 'expire', now: '2027-01-02T00:00:00.000Z' });
  assert.equal(expiredAttempt.reason, 'reservation_pending_settlement');
  assert.equal(expiredAttempt.coupon.status, 'reserved');
  assert.equal(expiredAttempt.coupon.reservedOrderId, 'order-1');
  const released = transitionCoupon(reserved, {
    type: 'release', orderId: 'order-1', now: '2027-01-02T00:00:00.000Z',
    settlementConfirmed: true, settlementOutcome: 'failed', proofId: 'supplier-fail-1',
  });
  assert.equal(released.ok, true);
  assert.equal(released.coupon.status, 'expired');
});

test('rejects pre-dispatch cancellation release until an authoritative no-charge proof contract exists', () => {
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  const released = transitionCoupon(reserved, {
    type: 'release', orderId: 'order-1', now: NOW,
    settlementConfirmed: true, settlementOutcome: 'cancelled', proofId: 'checkout-cancel-1',
  });
  assert.equal(released.ok, false);
  assert.equal(released.reason, 'settlement_not_verified');
  assert.equal(released.coupon.status, 'reserved');
  assert.equal(released.coupon.reservedOrderId, 'order-1');
});

test('does not release a reservation from a timer or an unverified outcome', () => {
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  assert.equal(transitionCoupon(reserved, { type: 'release', orderId: 'order-1', now: '2026-12-18T12:11:00.000Z' }).reason, 'settlement_not_verified');
});

test('expires an unused coupon only after its expiry date', () => {
  const expired = transitionCoupon(coupon(), { type: 'expire', now: '2027-01-02T00:00:00.000Z' });
  assert.equal(expired.ok, true);
  assert.equal(expired.coupon.status, 'expired');
});

test('cancellation requires authorization and an audit reason', () => {
  assert.equal(transitionCoupon(coupon(), { type: 'cancel', now: NOW, authorized: false, reason: 'admin request' }).reason, 'unauthorized_or_missing_reason');
  const cancelled = transitionCoupon(coupon(), { type: 'cancel', now: NOW, authorized: true, reason: 'customer request' });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.coupon.status, 'cancelled');
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  assert.equal(transitionCoupon(reserved, { type: 'cancel', now: NOW, authorized: true, reason: 'admin cancellation' }).reason, 'reservation_requires_verified_release');
});

test('terminal coupons cannot be cancelled or expired again', () => {
  assert.equal(transitionCoupon(coupon({ status: 'redeemed' }), { type: 'cancel', now: NOW, authorized: true, reason: 'refund' }).reason, 'terminal_state');
});

test('rejects malformed command and invalid discount currency', () => {
  assert.equal(transitionCoupon(coupon(), { type: 'reserve', now: 'bad' }).reason, 'invalid_input');
  const reserved = transitionCoupon(coupon(), reserve()).coupon;
  assert.equal(transitionCoupon(reserved, { type: 'redeem', orderId: 'order-1', now: NOW, settlementConfirmed: true, actualDiscountCents: 100, currency: 'SYP' }).reason, 'invalid_applied_discount');
});


test('enforces the lesser of coupon face value and 25% of verified pre-discount gross profit', () => {
  assert.equal(transitionCoupon(coupon(), reserve()).ok, true);
  assert.equal(
    transitionCoupon(coupon(), reserve({ actualDiscountCents: 11, postDiscountProfitCents: 29 })).reason,
    'discount_exceeds_face_or_margin_cap'
  );
  assert.equal(
    transitionCoupon(coupon(), reserve({
      couponFaceValueCents: 20,
      actualDiscountCents: 11,
      postDiscountProfitCents: 29,
    })).reason,
    'discount_exceeds_face_or_margin_cap'
  );
  assert.equal(
    transitionCoupon(coupon(), reserve({
      couponFaceValueCents: 10,
      preDiscountGrossProfitCents: 80,
      actualDiscountCents: 11,
      postDiscountProfitCents: 69,
    })).reason,
    'discount_exceeds_face_or_margin_cap'
  );
});

test('rejects inconsistent post-discount profit arithmetic', () => {
  assert.equal(
    transitionCoupon(coupon(), reserve({ postDiscountProfitCents: 29 })).reason,
    'discount_exceeds_face_or_margin_cap'
  );
});
