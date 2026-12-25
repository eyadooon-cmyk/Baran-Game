/**
 * BARAN CLUB 12-month economics simulator.
 * Synthetic fixtures only: no customer/order/Supabase data is read.
 * All money inputs/outputs are integer USD cents; reward points are milli-points.
 * Conversion scenarios are sensitivity assumptions, not approved customer policy.
 */
'use strict';

const { calculateOrderReward } = require('./reward-calculation');

// Explicit prototype-only assumptions. Not an approved customer policy.
const SIMULATION_REWARD_POLICY = Object.freeze({
  policyVersion: 'simulation-only-v1',
  rewardRateBps: 200,
  rewardRatesBps: Object.freeze({ bronze: 200, silver: 210 }),
  pointsPerUsd: 1000,
});
const { calculateRollingTier } = require('./tier-policy');

const DEFAULT_CONVERSIONS = Object.freeze([500, 1000, 2000, 5000]);

function isSafeInteger(value) {
  return Number.isSafeInteger(value);
}

function liabilityMicros(pointsMilli, pointsPerUsd) {
  const numerator = BigInt(pointsMilli) * 1000n;
  const denominator = BigInt(pointsPerUsd);
  return Number((numerator + denominator - 1n) / denominator);
}

function simulateClubEconomics(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.customers) ||
      !isSafeInteger(input.months ?? 12) || (input.months ?? 12) < 1 ||
      (input.months ?? 12) > 24) {
    return { valid: false, reason: 'invalid_input' };
  }

  const months = input.months ?? 12;
  const start = new Date(input.startAt ?? '2026-01-01T00:00:00.000Z');
  if (!Number.isFinite(start.getTime())) return { valid: false, reason: 'invalid_start_date' };

  const conversions = input.pointsPerUsdScenarios ?? DEFAULT_CONVERSIONS;
  if (!Array.isArray(conversions) || conversions.length === 0 ||
      conversions.some((value) => !isSafeInteger(value) || value <= 0) ||
      new Set(conversions).size !== conversions.length) {
    return { valid: false, reason: 'invalid_conversion_scenarios' };
  }

  const seenCustomers = new Set();
  const customerResults = [];
  let totalVerifiedOrders = 0;
  let totalExcludedOrders = 0;
  let totalProfitCents = 0n;
  let totalPointsMilli = 0n;
  const finalTierCounts = { bronze: 0, silver: 0, gold: 0, platinum: 0, diamond_vip: 0 };

  for (const customer of input.customers) {
    if (!customer || typeof customer.id !== 'string' || !customer.id.trim() ||
        seenCustomers.has(customer.id) || !Array.isArray(customer.ordersByMonth) ||
        customer.ordersByMonth.length !== months) {
      return { valid: false, reason: 'invalid_customer_fixture' };
    }
    seenCustomers.add(customer.id);

    const profitEvents = [];
    const monthly = [];
    let customerProfitCents = 0n;
    let customerPointsMilli = 0n;
    let customerVerifiedOrders = 0;
    let customerExcludedOrders = 0;

    for (let month = 0; month < months; month++) {
      const orders = customer.ordersByMonth[month];
      if (!Array.isArray(orders)) return { valid: false, reason: 'invalid_month_fixture' };

      let monthProfitCents = 0n;
      let monthPointsMilli = 0n;
      let monthVerifiedOrders = 0;
      let monthExcludedOrders = 0;

      for (let index = 0; index < orders.length; index++) {
        const order = orders[index];
        if (!order || order.verified !== true || order.status !== 'completed' ||
            order.fulfillmentExists !== true || order.supplierStatus !== 'completed' ||
            order.dispatchState !== 'succeeded' || order.refundStatus !== 'not_required' ||
            order.costVerified !== true || order.costCurrency !== 'USD' ||
            !isSafeInteger(order.saleCents) || !isSafeInteger(order.costCents) ||
            order.saleCents < 0 || order.costCents <= 0) {
          monthExcludedOrders++;
          continue;
        }

        const settledAt = new Date(Date.UTC(
          start.getUTCFullYear(), start.getUTCMonth() + month, 15, 12, index
        )).toISOString();
        if (!isSafeInteger(order.qualificationProfitSyp)) {
          return { valid: false, reason: 'missing_syp_profit_fixture' };
        }
        const realizedProfitCents = order.saleCents - order.costCents;
        if (Math.sign(order.qualificationProfitSyp) !== Math.sign(realizedProfitCents)) {
          return { valid: false, reason: 'syp_profit_sign_mismatch' };
        }
        const preOrderTier = calculateRollingTier(profitEvents, new Date(settledAt), start);
        if (!preOrderTier.valid) return { valid: false, reason: 'invalid_profit_history' };

        const reward = calculateOrderReward({
          ...order,
          tierCode: preOrderTier.tierCode,
        }, SIMULATION_REWARD_POLICY);
        // SYP tier economics are supplied as a separate synthetic fixture; this
        // simulator must never invent a historical or current FX conversion.
        // Verified losses and zero-profit orders affect tier qualification but never earn points.
        profitEvents.push({
          verified: true,
          qualificationProfitSyp: order.qualificationProfitSyp,
          sourceProfitMinor: order.qualificationProfitSyp,
          sourceCurrency: 'SYP_NEW',
          fxSnapshot: null,
          settledAt,
        });
        monthProfitCents += BigInt(realizedProfitCents);
        customerProfitCents += BigInt(realizedProfitCents);
        totalProfitCents += BigInt(realizedProfitCents);
        monthVerifiedOrders++;
        customerVerifiedOrders++;
        totalVerifiedOrders++;

        if (reward.eligible) {
          monthPointsMilli += BigInt(reward.pointsMilli);
          customerPointsMilli += BigInt(reward.pointsMilli);
          totalPointsMilli += BigInt(reward.pointsMilli);
        }
      }

      const monthEnd = new Date(Date.UTC(
        start.getUTCFullYear(), start.getUTCMonth() + month + 1, 0, 23, 59, 59, 999
      ));
      const tierAtMonthEnd = calculateRollingTier(profitEvents, monthEnd, start);
      if (!tierAtMonthEnd.valid) return { valid: false, reason: 'invalid_month_end_tier' };

      monthly.push({
        month: month + 1,
        verifiedOrders: monthVerifiedOrders,
        excludedOrders: monthExcludedOrders,
        realizedProfitCents: Number(monthProfitCents),
        pointsEarnedMilli: Number(monthPointsMilli),
        rollingProfitSyp: tierAtMonthEnd.netProfitSyp,
        tierCode: tierAtMonthEnd.tierCode,
      });
      customerExcludedOrders += monthExcludedOrders;
      totalExcludedOrders += monthExcludedOrders;
    }

    const finalTier = monthly[monthly.length - 1]?.tierCode ?? 'bronze';
    finalTierCounts[finalTier]++;
    customerResults.push({
      customerId: customer.id,
      verifiedOrders: customerVerifiedOrders,
      excludedOrders: customerExcludedOrders,
      realizedProfitCents: Number(customerProfitCents),
      pointsEarnedMilli: Number(customerPointsMilli),
      finalTier,
      monthly,
    });
  }

  const safeMax = BigInt(Number.MAX_SAFE_INTEGER);
  if ([totalProfitCents, totalPointsMilli].some((value) => value > safeMax || value < -safeMax)) {
    return { valid: false, reason: 'aggregate_overflow' };
  }

  const totalProfit = Number(totalProfitCents);
  const totalPoints = Number(totalPointsMilli);
  const liabilityScenarios = conversions.map((pointsPerUsd) => {
    const micros = liabilityMicros(totalPoints, pointsPerUsd);
    return {
      pointsPerUsd,
      liabilityUsdMicros: micros,
      liabilityCentsCeiling: Math.ceil(micros / 10000),
      liabilityBasisPointsOfPositiveProfit: totalProfit > 0
        ? Math.floor(micros / totalProfit)
        : null,
    };
  });

  return {
    valid: true,
    reason: 'ok',
    months,
    syntheticCustomerCount: customerResults.length,
    verifiedOrders: totalVerifiedOrders,
    excludedOrders: totalExcludedOrders,
    realizedProfitCents: totalProfit,
    pointsEarnedMilli: totalPoints,
    finalTierCounts,
    liabilityScenarios,
    customers: customerResults,
    disclaimer: 'Synthetic scenario only. No live customer/order data. Conversion scenarios are not approved policy.',
  };
}

module.exports = { DEFAULT_CONVERSIONS, simulateClubEconomics };
