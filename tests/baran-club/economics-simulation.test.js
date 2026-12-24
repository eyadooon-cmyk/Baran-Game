#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateClubEconomics } = require('../../prototypes/baran-club/economics-simulation');

function order(profitCents, overrides = {}) {
  return {
    verified: true,
    status: 'completed',
    fulfillmentExists: true,
    supplierStatus: 'completed',
    dispatchState: 'succeeded',
    refundStatus: 'not_required',
    costVerified: true,
    costCurrency: 'USD',
    saleCents: 10000 + profitCents,
    costCents: 10000,
    ...overrides,
  };
}

function fixture() {
  return {
    months: 12,
    startAt: '2026-01-01T00:00:00.000Z',
    customers: [
      {
        id: 'small',
        ordersByMonth: Array.from({ length: 12 }, () => [order(500)]),
      },
      {
        id: 'growing',
        ordersByMonth: Array.from({ length: 12 }, (_, month) => [
          order(month < 3 ? 2500 : 5000),
          ...(month === 5 ? [order(-2000)] : []),
        ]),
      },
      {
        id: 'loss-making',
        ordersByMonth: Array.from({ length: 12 }, (_, month) => [
          order(month % 2 === 0 ? 1000 : -2500),
        ]),
      },
    ],
  };
}

test('runs a deterministic 12-month synthetic cohort without live data', () => {
  const result = simulateClubEconomics(fixture());
  assert.equal(result.valid, true);
  assert.equal(result.months, 12);
  assert.equal(result.syntheticCustomerCount, 3);
  assert.ok(result.verifiedOrders > 0);
  assert.equal(result.customers.length, 3);
  assert.match(result.disclaimer, /Synthetic scenario only/);
});

test('applies the tier held before each order and never infers unapproved upper thresholds', () => {
  const result = simulateClubEconomics(fixture());
  const growing = result.customers.find((customer) => customer.customerId === 'growing');
  assert.equal(growing.monthly[0].tierCode, 'bronze');
  assert.equal(growing.monthly[11].tierCode, 'silver');
  assert.ok(growing.monthly[11].rollingProfitCents > growing.monthly[0].rollingProfitCents);
});

test('verified losses reduce tier profit and never award points', () => {
  const data = fixture();
  data.customers = [{
    id: 'loss-test',
    ordersByMonth: Array.from({ length: 12 }, (_, month) => [
      month === 0 ? order(12000) : order(-2500),
    ]),
  }];
  const result = simulateClubEconomics(data);
  const customer = result.customers[0];
  assert.ok(customer.realizedProfitCents < 0);
  assert.ok(customer.pointsEarnedMilli > 0);
  assert.equal(customer.finalTier, 'bronze');
  assert.equal(customer.monthly[1].pointsEarnedMilli, 0);
});

test('conversion sensitivity changes liability but never changes points earned', () => {
  const data = fixture();
  const result = simulateClubEconomics(data);
  const low = result.liabilityScenarios.find((scenario) => scenario.pointsPerUsd === 500);
  const baseline = result.liabilityScenarios.find((scenario) => scenario.pointsPerUsd === 1000);
  const high = result.liabilityScenarios.find((scenario) => scenario.pointsPerUsd === 2000);
  assert.ok(low.liabilityUsdMicros > baseline.liabilityUsdMicros);
  assert.ok(baseline.liabilityUsdMicros > high.liabilityUsdMicros);
  assert.equal(result.pointsEarnedMilli, simulateClubEconomics({
    ...data, pointsPerUsdScenarios: [1000],
  }).pointsEarnedMilli);
});

test('unverified, incomplete, refunded, or uncosted orders are excluded fail-closed', () => {
  const data = fixture();
  data.customers = [{
    id: 'bad-orders',
    ordersByMonth: Array.from({ length: 12 }, () => [
      order(500, { verified: false }),
      order(500, { status: 'pending' }),
      order(500, { refundStatus: 'pending' }),
      order(500, { costVerified: false }),
    ]),
  }];
  const result = simulateClubEconomics(data);
  assert.equal(result.verifiedOrders, 0);
  assert.equal(result.excludedOrders, 48);
  assert.equal(result.pointsEarnedMilli, 0);
});

test('invalid inputs and duplicate customer fixture IDs fail closed', () => {
  assert.equal(simulateClubEconomics(null).reason, 'invalid_input');
  const data = fixture();
  data.customers.push(data.customers[0]);
  assert.equal(simulateClubEconomics(data).reason, 'invalid_customer_fixture');
  assert.equal(simulateClubEconomics({ ...fixture(), months: 25 }).reason, 'invalid_input');
});

test('invalid conversion assumptions are rejected', () => {
  assert.equal(simulateClubEconomics({
    ...fixture(), pointsPerUsdScenarios: [1000, 0],
  }).reason, 'invalid_conversion_scenarios');
});

test('reference cohort produces exact aggregate profit, points, and liability sensitivities', () => {
  const result = simulateClubEconomics(fixture());
  assert.equal(result.realizedProfitCents, 47500);
  assert.equal(result.pointsEarnedMilli, 13350000);
  assert.deepEqual(result.finalTierCounts, {
    bronze: 2, silver: 1, gold: 0, platinum: 0, diamond_vip: 0,
  });
  assert.deepEqual(result.liabilityScenarios.map((scenario) => [
    scenario.pointsPerUsd,
    scenario.liabilityUsdMicros,
    scenario.liabilityBasisPointsOfPositiveProfit,
  ]), [
    [500, 26700000, 562],
    [1000, 13350000, 281],
    [2000, 6675000, 140],
    [5000, 2670000, 56],
  ]);
});
