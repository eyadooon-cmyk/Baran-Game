/**
 * BARAN CLUB reward calculation — pure deterministic test module.
 * Product category/supplier/creation method never gate eligibility; only verified order economics and lifecycle do.
 * Money is integer USD cents; points are integer milli-points (1 point = 1000 milli-points).
 * This is not wired to production or customer data.
 */
'use strict';

// Deliberately contains no reward rate. No points can be calculated until an
// explicitly approved, versioned policy is supplied by a trusted caller.
const DEFAULT_POLICY = Object.freeze({
  pointsPerUsd: 1000,
});

function calculateOrderReward(order, policy = DEFAULT_POLICY) {
  const tierCode = order && typeof order === 'object' ? (order.tierCode || 'bronze') : 'bronze';
  const configuredRate = order && order.tierCode ? policy?.rewardRatesBps?.[tierCode] : policy?.rewardRateBps;
  if (!policy ||
      typeof policy.policyVersion !== 'string' || !policy.policyVersion.trim() ||
      !Number.isSafeInteger(configuredRate) || configuredRate < 0 || configuredRate > 10000 ||
      !Number.isSafeInteger(policy.pointsPerUsd) || policy.pointsPerUsd <= 0) {
    return { eligible: false, reason: 'invalid_policy', pointsMilli: 0 };
  }
  if (!order || typeof order !== 'object') return { eligible: false, reason: 'invalid_order', pointsMilli: 0 };
  if (order.status !== 'completed') return { eligible: false, reason: 'order_not_completed', pointsMilli: 0 };
  if (order.fulfillmentExists !== true) return { eligible: false, reason: 'missing_fulfillment', pointsMilli: 0 };
  if (order.supplierStatus !== 'completed') return { eligible: false, reason: 'supplier_not_completed', pointsMilli: 0 };
  if (order.dispatchState !== 'succeeded') return { eligible: false, reason: 'dispatch_not_succeeded', pointsMilli: 0 };
  if (order.refundStatus !== 'not_required') return { eligible: false, reason: 'refund_not_cleared', pointsMilli: 0 };
  if (order.costVerified !== true) return { eligible: false, reason: 'cost_not_verified', pointsMilli: 0 };
  if (order.costCurrency !== 'USD') return { eligible: false, reason: 'cost_currency_not_usd', pointsMilli: 0 };
  if (!Number.isSafeInteger(order.saleCents) || !Number.isSafeInteger(order.costCents) || order.costCents <= 0 || order.saleCents < 0) {
    return { eligible: false, reason: 'invalid_money_amount', pointsMilli: 0 };
  }
  // saleCents is net realized revenue after every discount, including a club coupon.
  // When list/discount snapshots are supplied, require them to reconcile exactly.
  const hasListPrice = Object.hasOwn(order, 'listPriceCents');
  const hasDiscount = Object.hasOwn(order, 'discountCents');
  if (hasListPrice || hasDiscount) {
    if (!hasListPrice || !hasDiscount ||
        !Number.isSafeInteger(order.listPriceCents) || order.listPriceCents < 0 ||
        !Number.isSafeInteger(order.discountCents) || order.discountCents < 0 ||
        order.discountCents > order.listPriceCents ||
        order.saleCents !== order.listPriceCents - order.discountCents) {
      return { eligible: false, reason: 'sale_discount_mismatch', pointsMilli: 0 };
    }
  }
  const profitCents = order.saleCents - order.costCents;
  if (profitCents <= 0) return { eligible: false, reason: 'non_positive_profit', pointsMilli: 0 };
  // milli-points = profit cents × rate basis points × points/USD ÷ 1000
  const numerator = BigInt(profitCents) * BigInt(configuredRate) * BigInt(policy.pointsPerUsd);
  const milli = numerator / 1000n;
  if (milli > BigInt(Number.MAX_SAFE_INTEGER)) return { eligible: false, reason: 'reward_overflow', pointsMilli: 0 };
  return { eligible: true, reason: 'eligible', profitCents, pointsMilli: Number(milli) };
}

function summarizeRewards(orders, policy = DEFAULT_POLICY) {
  if (!Array.isArray(orders)) {
    return { valid: false, reason: 'invalid_orders', orderCount: 0, eligibleCount: 0, profitCents: 0, pointsMilli: 0, results: [] };
  }
  const hasBaseRate = Number.isSafeInteger(policy?.rewardRateBps);
  const hasTierRates = policy?.rewardRatesBps && typeof policy.rewardRatesBps === 'object' &&
    Object.values(policy.rewardRatesBps).some(Number.isSafeInteger);
  if (!policy || typeof policy.policyVersion !== 'string' || !policy.policyVersion.trim() ||
      (!hasBaseRate && !hasTierRates) ||
      !Number.isSafeInteger(policy.pointsPerUsd) || policy.pointsPerUsd <= 0) {
    return { valid: false, reason: 'invalid_policy', orderCount: orders.length, eligibleCount: 0, profitCents: 0, pointsMilli: 0, results: [] };
  }
  const results = orders.map((order) => calculateOrderReward(order, policy));
  const profitCents = results.reduce((sum, result) => sum + BigInt(result.eligible ? result.profitCents : 0), 0n);
  const pointsMilli = results.reduce((sum, result) => sum + BigInt(result.pointsMilli), 0n);
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (profitCents > max || pointsMilli > max) {
    return {
      valid: false,
      reason: 'summary_overflow',
      orderCount: orders.length,
      eligibleCount: results.filter((result) => result.eligible).length,
      profitCents: null,
      pointsMilli: null,
      results,
    };
  }
  return {
    valid: true,
    reason: 'ok',
    orderCount: orders.length,
    eligibleCount: results.filter((result) => result.eligible).length,
    profitCents: Number(profitCents),
    pointsMilli: Number(pointsMilli),
    results,
  };
}

module.exports = { DEFAULT_POLICY, calculateOrderReward, summarizeRewards };
