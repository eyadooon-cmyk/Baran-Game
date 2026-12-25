/**
 * BARAN CLUB membership-only simulator.
 * Synthetic fixtures only. No live customer/order/Supabase data is read.
 * It models verified SYP profit and rolling tiers only.
 * It has no points, conversion, coupon, redemption, or reward-liability logic.
 */
'use strict';

const { TIERS, calculateRollingTier } = require('./tier-policy');

function isSafeInteger(value) {
  return Number.isSafeInteger(value);
}

function simulateClubEconomics(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.customers) ||
      !isSafeInteger(input.months ?? 12) || (input.months ?? 12) < 1 ||
      (input.months ?? 12) > 24) {
    return { valid: false, reason: 'invalid_input' };
  }

  const months = input.months ?? 12;
  const activatedAt = new Date(input.activatedAt ?? input.startAt ?? '2026-01-01T00:00:00.000Z');
  if (!Number.isFinite(activatedAt.getTime())) return { valid: false, reason: 'invalid_activation_date' };

  const seenCustomers = new Set();
  const customerResults = [];
  let totalVerifiedOrders = 0;
  let totalExcludedOrders = 0;
  let totalProfitSyp = 0n;
  const finalTierCounts = Object.fromEntries(TIERS.map(({ code }) => [code, 0]));

  for (const customer of input.customers) {
    if (!customer || typeof customer.id !== 'string' || !customer.id.trim() ||
        seenCustomers.has(customer.id) || !Array.isArray(customer.ordersByMonth) ||
        customer.ordersByMonth.length !== months) {
      return { valid: false, reason: 'invalid_customer_fixture' };
    }
    seenCustomers.add(customer.id);

    const profitEvents = [];
    const monthly = [];
    let customerProfitSyp = 0n;
    let customerVerifiedOrders = 0;
    let customerExcludedOrders = 0;

    for (let month = 0; month < months; month++) {
      const orders = customer.ordersByMonth[month];
      if (!Array.isArray(orders)) return { valid: false, reason: 'invalid_month_fixture' };
      let monthProfitSyp = 0n;
      let monthVerifiedOrders = 0;
      let monthExcludedOrders = 0;

      for (let index = 0; index < orders.length; index++) {
        const order = orders[index];
        const validEvidence = order && order.verified === true &&
          order.status === 'completed' && order.fulfillmentExists === true &&
          order.supplierStatus === 'completed' && order.dispatchState === 'succeeded' &&
          order.refundStatus === 'not_required' && order.costVerified === true;
        const validAmounts = validEvidence && isSafeInteger(order.saleSyp) &&
          isSafeInteger(order.supplierCostSyp) &&
          isSafeInteger(order.directCostsSyp ?? 0) &&
          order.saleSyp >= 0 && order.supplierCostSyp > 0 &&
          (order.directCostsSyp ?? 0) >= 0;
        if (!validAmounts) {
          monthExcludedOrders++;
          continue;
        }

        const settledAt = new Date(Date.UTC(
          activatedAt.getUTCFullYear(), activatedAt.getUTCMonth() + month, 15, 12, index
        ));
        if (settledAt < activatedAt) {
          monthExcludedOrders++;
          continue;
        }

        const realizedProfitSyp = order.saleSyp - order.supplierCostSyp - (order.directCostsSyp ?? 0);
        const preOrderTier = calculateRollingTier(profitEvents, settledAt, activatedAt);
        if (!preOrderTier.valid) return { valid: false, reason: 'invalid_profit_history' };

        profitEvents.push({
          verified: true,
          qualificationProfitSyp: realizedProfitSyp,
          sourceProfitMinor: realizedProfitSyp,
          sourceCurrency: 'SYP_NEW',
          fxSnapshot: null,
          settledAt: settledAt.toISOString(),
        });
        monthProfitSyp += BigInt(realizedProfitSyp);
        customerProfitSyp += BigInt(realizedProfitSyp);
        totalProfitSyp += BigInt(realizedProfitSyp);
        monthVerifiedOrders++;
        customerVerifiedOrders++;
        totalVerifiedOrders++;
      }

      const monthEnd = new Date(Date.UTC(
        activatedAt.getUTCFullYear(), activatedAt.getUTCMonth() + month + 1, 0, 23, 59, 59, 999
      ));
      const tierAtMonthEnd = calculateRollingTier(profitEvents, monthEnd, activatedAt);
      if (!tierAtMonthEnd.valid) return { valid: false, reason: 'invalid_month_end_tier' };

      monthly.push({
        month: month + 1,
        verifiedOrders: monthVerifiedOrders,
        excludedOrders: monthExcludedOrders,
        realizedProfitSyp: Number(monthProfitSyp),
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
      realizedProfitSyp: Number(customerProfitSyp),
      finalTier,
      monthly,
    });
  }

  if (totalProfitSyp > BigInt(Number.MAX_SAFE_INTEGER) ||
      totalProfitSyp < BigInt(Number.MIN_SAFE_INTEGER)) {
    return { valid: false, reason: 'aggregate_overflow' };
  }

  return {
    valid: true,
    reason: 'ok',
    months,
    activatedAt: activatedAt.toISOString(),
    syntheticCustomerCount: customerResults.length,
    verifiedOrders: totalVerifiedOrders,
    excludedOrders: totalExcludedOrders,
    realizedProfitSyp: Number(totalProfitSyp),
    finalTierCounts,
    customers: customerResults,
    disclaimer: 'Synthetic membership-only scenario. No points, rewards, liabilities, or live data are modeled.',
  };
}

module.exports = { simulateClubEconomics };
