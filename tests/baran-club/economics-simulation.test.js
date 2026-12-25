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
  costCurrency: 'USD',
  saleCents: 103,
  costCents: 97,
  qualificationProfitSyp: 10000,
  ...overrides,
});

test('synthetic simulator qualifies tiers from explicit SYP fixtures and respects activation', () => {
  const result = simulateClubEconomics({
    months: 1,
    startAt: '2026-01-01T00:00:00.000Z',
    customers: [{ id: 'synthetic-customer-1', ordersByMonth: [[order()]] }],
  });
  assert.equal(result.valid, true);
  assert.equal(result.customers[0].finalTier, 'silver');
  assert.equal(result.customers[0].monthly[0].rollingProfitSyp, 10000);
  assert.equal(result.customers[0].monthly[0].pointsEarnedMilli, 1200);
});

test('synthetic simulator refuses to invent SYP qualification profit from USD cents', () => {
  const result = simulateClubEconomics({
    months: 1,
    startAt: '2026-01-01T00:00:00.000Z',
    customers: [{ id: 'synthetic-customer-2', ordersByMonth: [[order({ qualificationProfitSyp: undefined })]] }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'missing_syp_profit_fixture');
});

test('synthetic simulator rejects a SYP profit sign that conflicts with USD economics', () => {
  const result = simulateClubEconomics({
    months: 1,
    startAt: '2026-01-01T00:00:00.000Z',
    customers: [{ id: 'synthetic-customer-3', ordersByMonth: [[order({ qualificationProfitSyp: -100 })]] }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'syp_profit_sign_mismatch');
});
