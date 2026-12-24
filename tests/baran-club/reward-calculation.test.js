#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_POLICY,
  calculateOrderReward: calculateOrderRewardCore,
  summarizeRewards: summarizeRewardsCore,
} = require('../../prototypes/baran-club/reward-calculation');

// Explicitly test-only simulation values. These are not approved customer policy.
const SIMULATION_POLICY = Object.freeze({
  policyVersion: 'simulation-only-v1',
  rewardRateBps: 200,
  rewardRatesBps: Object.freeze({ bronze: 200, silver: 210, gold: 220, platinum: 230, diamond_vip: 240 }),
  pointsPerUsd: 1000,
});
const calculateOrderReward = (order, policy = SIMULATION_POLICY) =>
  calculateOrderRewardCore(order, policy);
const summarizeRewards = (orders, policy = SIMULATION_POLICY) =>
  summarizeRewardsCore(orders, policy);

function eligibleOrder(overrides = {}) {
  return {
    status: 'completed',
    fulfillmentExists: true,
    supplierStatus: 'completed',
    dispatchState: 'succeeded',
    refundStatus: 'not_required',
    category: 'game',
    categoryVerified: true,
    costVerified: true,
    costCurrency: 'USD',
    saleCents: 103,
    costCents: 97,
    ...overrides,
  };
}

test('default policy has no reward rate and fails closed until an explicit versioned policy is supplied', () => {
  assert.equal(Object.hasOwn(DEFAULT_POLICY, 'rewardRateBps'), false);
  assert.equal(Object.hasOwn(DEFAULT_POLICY, 'rewardRatesBps'), false);
  assert.equal(calculateOrderRewardCore(eligibleOrder()).reason, 'invalid_policy');
  assert.equal(summarizeRewardsCore([eligibleOrder()]).reason, 'invalid_policy');
  assert.equal(Object.hasOwn(DEFAULT_POLICY, 'eligibleCategories'), false);
});

test('retains fractional points instead of flooring each order', () => {
  const result = calculateOrderReward(eligibleOrder({ saleCents: 103, costCents: 97 }));
  assert.equal(result.eligible, true);
  assert.equal(result.pointsMilli, 1200); // 1.200 points: $0.06 profit × 2% × 1,000
});

test('Rahaf seven-order fixture totals exactly 51 points', () => {
  const profits = [3, 38, 38, 8, 152, 10, 6];
  const orders = profits.map((profitCents) => eligibleOrder({
    saleCents: 1000 + profitCents,
    costCents: 1000,
  }));
  const summary = summarizeRewards(orders);
  assert.equal(summary.eligibleCount, 7);
  assert.equal(summary.profitCents, 255);
  assert.equal(summary.pointsMilli, 51000);
});

test('rejects missing fulfillment', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ fulfillmentExists: false })).reason, 'missing_fulfillment');
});

test('rejects non-completed order', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ status: 'pending' })).reason, 'order_not_completed');
});

test('rejects supplier not completed', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ supplierStatus: 'pending' })).reason, 'supplier_not_completed');
});

test('rejects dispatch not succeeded', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ dispatchState: 'queued' })).reason, 'dispatch_not_succeeded');
});

test('rejects refunded or unresolved refund state', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ refundStatus: 'refunded' })).reason, 'refund_not_cleared');
  assert.equal(calculateOrderReward(eligibleOrder({ refundStatus: 'pending' })).reason, 'refund_not_cleared');
});

test('covers every current and future category without an allowlist', () => {
  for (const category of ['game', 'app', 'telecom', 'wallet', 'subscription', 'digital_card', 'ai', 'vpn', 'future_category', 'unknown']) {
    const result = calculateOrderReward(eligibleOrder({ category, categoryVerified: false }));
    assert.equal(result.eligible, true, `category ${category} must not be excluded`);
  }
  assert.equal(calculateOrderReward(eligibleOrder({ category: null })).eligible, true);
});

test('supplier identity and product creation method never gate rewards', () => {
  for (const supplier of ['HomsCard', 'future_supplier', 'local_manual']) {
    for (const creationMethod of ['supplier_sync', 'manual_admin', 'api_import', 'created_after_launch']) {
      const result = calculateOrderReward(eligibleOrder({
        category: 'future_category',
        supplier,
        creationMethod,
        productCreatedAfterClubLaunch: true,
      }));
      assert.equal(result.eligible, true, `${supplier}/${creationMethod} must remain covered`);
    }
  }
});

test('rejects non-USD or invalid cost', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ costCurrency: 'SYP' })).reason, 'cost_currency_not_usd');
  assert.equal(calculateOrderReward(eligibleOrder({ costCents: 0 })).reason, 'invalid_money_amount');
});

test('coupon discount reduces realized profit and points before reward calculation', () => {
  const result = calculateOrderReward(eligibleOrder({
    listPriceCents: 150,
    discountCents: 20,
    saleCents: 130,
    costCents: 100,
  }));
  assert.equal(result.eligible, true);
  assert.equal(result.profitCents, 30);
  assert.equal(result.pointsMilli, 6000);
});

test('rejects coupon snapshots that do not reconcile to net paid revenue', () => {
  const result = calculateOrderReward(eligibleOrder({
    listPriceCents: 150,
    discountCents: 20,
    saleCents: 150,
    costCents: 100,
  }));
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'sale_discount_mismatch');
});

test('rejects a coupon discount that consumes all positive product margin', () => {
  const result = calculateOrderReward(eligibleOrder({
    listPriceCents: 150,
    discountCents: 50,
    saleCents: 100,
    costCents: 100,
  }));
  assert.equal(result.reason, 'non_positive_profit');
});

test('rejects zero or negative realized profit', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ saleCents: 100, costCents: 100 })).reason, 'non_positive_profit');
  assert.equal(calculateOrderReward(eligibleOrder({ saleCents: 90, costCents: 100 })).reason, 'non_positive_profit');
});

test('rejects unsafe floating-point money inputs', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ saleCents: 1.25 })).reason, 'invalid_money_amount');
});

test('rejects invalid policy values', () => {
  assert.equal(calculateOrderReward(eligibleOrder(), { rewardRateBps: -1, pointsPerUsd: 1000, eligibleCategories: ['game'] }).reason, 'invalid_policy');
});

test('rejects malformed policy safely', () => {
  assert.equal(calculateOrderReward(eligibleOrder(), null).reason, 'invalid_policy');
  assert.equal(calculateOrderReward(eligibleOrder(), { rewardRateBps: 200, pointsPerUsd: 0 }).reason, 'invalid_policy');
});

test('category metadata is optional while supplier cost must be verified', () => {
  assert.equal(calculateOrderReward(eligibleOrder({ categoryVerified: false, category: 'future_category' })).eligible, true);
  assert.equal(calculateOrderReward(eligibleOrder({ costVerified: false })).reason, 'cost_not_verified');
});

test('rejects reward rates above 100% of realized profit', () => {
  assert.equal(calculateOrderReward(eligibleOrder(), {
    rewardRateBps: 10001,
    pointsPerUsd: 1000,
  }).reason, 'invalid_policy');
});

test('summarizer handles malformed input without throwing', () => {
  const summary = summarizeRewards(null);
  assert.equal(summary.valid, false);
  assert.equal(summary.reason, 'invalid_orders');
  assert.equal(summary.pointsMilli, 0);
});

test('summarizer detects aggregate money overflow instead of wrapping precision', () => {
  const policy = { policyVersion: 'test-only-v1', rewardRateBps: 1, pointsPerUsd: 1 };
  const huge = eligibleOrder({ saleCents: 4600000000000000, costCents: 1 });
  const summary = summarizeRewards([huge, huge], policy);
  assert.equal(summary.valid, false);
  assert.equal(summary.reason, 'summary_overflow');
  assert.equal(summary.profitCents, null);
  assert.equal(summary.pointsMilli, null);
});


test('applies the selected membership tier reward rate to verified realized profit', () => {
  const profitOrder = eligibleOrder({ saleCents: 1100, costCents: 1000 });
  const expected = { bronze: 20000, silver: 21000, gold: 22000, platinum: 23000, diamond_vip: 24000 };
  for (const [tierCode, pointsMilli] of Object.entries(expected)) {
    const result = calculateOrderReward({ ...profitOrder, tierCode });
    assert.equal(result.eligible, true);
    assert.equal(result.pointsMilli, pointsMilli, tierCode);
  }
});

test('rejects unknown tier when a tier-specific reward rate is requested', () => {
  const result = calculateOrderReward(eligibleOrder({ tierCode: 'future_vip' }));
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'invalid_policy');
});


const { calculateCouponDiscount } = require('../../prototypes/baran-club/coupon-currency-rounding');

test('USD coupon discount is capped at 25% of verified gross profit in cents', () => {
  const result = calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 100, grossProfitMinor: 80,
  });
  assert.equal(result.faceCapMinor, 100);
  assert.equal(result.marginCapMinor, 20);
  assert.equal(result.discountMinor, 20);
  assert.equal(result.rounding, 'floor');
});

test('USD coupon face value remains the tighter cap when below the profit cap', () => {
  const result = calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 10, grossProfitMinor: 800,
  });
  assert.equal(result.marginCapMinor, 200);
  assert.equal(result.discountMinor, 10);
});

test('SYP conversion and margin cap both floor to whole pounds', () => {
  const result = calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 639,
    fxSypPerUsd: '159.75',
  });
  assert.equal(result.faceCapMinor, 159);
  assert.equal(result.marginCapMinor, 159);
  assert.equal(result.discountMinor, 159);
});

test('SYP conversion never rounds upward around a whole-pound boundary', () => {
  for (const fxSypPerUsd of ['159.749', '159.75', '159.751']) {
    const result = calculateCouponDiscount({
      currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000,
      fxSypPerUsd,
    });
    assert.equal(result.faceCapMinor, 159, fxSypPerUsd);
    assert.equal(result.discountMinor, 159, fxSypPerUsd);
  }
});

test('USD margin cap floors to the nearest cent', () => {
  const result = calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 1000, grossProfitMinor: 639,
  });
  assert.equal(result.marginCapMinor, 159);
  assert.equal(result.discountMinor, 159);
});

test('coupon rounding rejects invalid money, FX, and unsupported currency', () => {
  assert.throws(() => calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 0, grossProfitMinor: 100,
  }), /positive integer/);
  assert.throws(() => calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 100,
    fxSypPerUsd: '0',
  }), /positive/);
  assert.throws(() => calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 100,
    fxSypPerUsd: '159,75',
  }), /decimal string/);
  assert.throws(() => calculateCouponDiscount({
    currency: 'EUR', faceValueMinor: 100, grossProfitMinor: 100,
  }), /Unsupported/);
});
