#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateClubEconomics } = require('../../prototypes/baran-club/economics-simulation');

const order = (overrides = {}) => ({
  verified: true,
  status: 'completed',
  fulfillmentExists: true,
  supplierStatus: 'completed',
  dispatchState: 'succeeded',
  refundStatus: 'not_required',
  costVerified: true,
  saleSyp: 12000,
  supplierCostSyp: 2000,
  directCostsSyp: 0,
  ...overrides,
});

const simulate = (orders, extra = {}) => simulateClubEconomics({
  months: 1,
  activatedAt: '2026-01-01T00:00:00.000Z',
  customers: [{ id: 'synthetic-customer', ordersByMonth: [orders] }],
  ...extra,
});

test('membership-only simulator qualifies Silver from verified realized SYP profit', () => {
  const result = simulate([order()]);
  assert.equal(result.valid, true);
  assert.equal(result.customers[0].finalTier, 'silver');
  assert.equal(result.customers[0].realizedProfitSyp, 10000);
  assert.equal(result.customers[0].monthly[0].rollingProfitSyp, 10000);
  assert.equal(Object.hasOwn(result, 'pointsEarnedMilli'), false);
  assert.equal(Object.hasOwn(result, 'liabilityScenarios'), false);
});

test('all five approved tiers are selected at their exact profit thresholds', () => {
  for (const [profit, tier] of [[10000,'silver'],[25000,'gold'],[50000,'platinum'],[100000,'diamond_vip']]) {
    const result = simulate([order({ saleSyp: profit + 2000, supplierCostSyp: 2000 })]);
    assert.equal(result.customers[0].finalTier, tier);
    assert.equal(result.finalTierCounts[tier], 1);
  }
  assert.deepEqual(Object.keys(simulate([order()]).finalTierCounts), ['bronze','silver','gold','platinum','diamond_vip']);
});

test('verified direct order costs reduce the qualifying profit', () => {
  const result = simulate([order({ directCostsSyp: 2500 })]);
  assert.equal(result.customers[0].realizedProfitSyp, 7500);
  assert.equal(result.customers[0].finalTier, 'bronze');
});

test('verified losses reduce rolling profit and never produce an award field', () => {
  const result = simulate([
    order({ saleSyp: 12000, supplierCostSyp: 2000 }),
    order({ saleSyp: 1000, supplierCostSyp: 4000 }),
  ]);
  assert.equal(result.customers[0].realizedProfitSyp, 7000);
  assert.equal(result.customers[0].finalTier, 'bronze');
  assert.equal(Object.hasOwn(result.customers[0], 'pointsEarnedMilli'), false);
});

test('incomplete, refunded, or unverified orders are excluded', () => {
  const result = simulate([
    order({ refundStatus: 'completed' }),
    order({ dispatchState: 'pending' }),
    order({ verified: false }),
  ]);
  assert.equal(result.verifiedOrders, 0);
  assert.equal(result.excludedOrders, 3);
  assert.equal(result.realizedProfitSyp, 0);
});

test('missing or malformed SYP snapshots fail closed by excluding the order', () => {
  const result = simulate([
    order({ saleSyp: undefined }),
    order({ supplierCostSyp: 0 }),
    order({ directCostsSyp: -1 }),
  ]);
  assert.equal(result.verifiedOrders, 0);
  assert.equal(result.excludedOrders, 3);
});

test('synthetic activation timestamp is mandatory and pre-launch orders are not modeled', () => {
  const result = simulate([order()], { activatedAt: 'not-a-date' });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'invalid_activation_date');
});
