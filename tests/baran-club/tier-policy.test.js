#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TIERS, WINDOW_MS, calculateRollingTier } = require('../../prototypes/baran-club/tier-policy');

const asOf = new Date('2026-12-18T12:00:00.000Z');
const event = (profitCents, settledAt = '2026-12-18T11:00:00.000Z', extra = {}) => ({
  verified: true, profitCents, settledAt, ...extra,
});

test('tier schedule contains five owner-confirmed levels and reward rates', () => {
  assert.deepEqual(TIERS.map(({ code, thresholdProfitCents, rewardRateBps }) => [code, thresholdProfitCents, rewardRateBps]), [
    ['bronze', 0, 200],
    ['silver', 10000, 210],
    ['gold', 30000, 220],
    ['platinum', 75000, 230],
    ['diamond_vip', 150000, 240],
  ]);
});

test('tier boundaries are inclusive at exact realized-profit thresholds', () => {
  for (const [profitCents, tierCode, rate] of [
    [0, 'bronze', 200],
    [9999, 'bronze', 200],
    [10000, 'silver', 210],
    [29999, 'silver', 210],
    [30000, 'gold', 220],
    [74999, 'gold', 220],
    [75000, 'platinum', 230],
    [149999, 'platinum', 230],
    [150000, 'diamond_vip', 240],
  ]) {
    const result = calculateRollingTier([event(profitCents)], asOf);
    assert.equal(result.tierCode, tierCode, `profit cents ${profitCents}`);
    assert.equal(result.rewardRateBps, rate, `profit cents ${profitCents}`);
  }
});

test('rolling window includes the exact 365-day cutoff and excludes older or future events', () => {
  const cutoff = new Date(asOf.getTime() - WINDOW_MS).toISOString();
  const older = new Date(asOf.getTime() - WINDOW_MS - 1).toISOString();
  const future = new Date(asOf.getTime() + 1).toISOString();
  const result = calculateRollingTier([
    event(10000, cutoff),
    event(50000, older),
    event(50000, future),
  ], asOf);
  assert.equal(result.eligibleProfitCents, 10000);
  assert.equal(result.tierCode, 'silver');
});

test('partial reversals reduce rolling qualifying profit without rewriting the original event', () => {
  const result = calculateRollingTier([
    event(30000, '2026-12-18T11:00:00.000Z', { reversedProfitCents: 5000 }),
  ], asOf);
  assert.equal(result.eligibleProfitCents, 25000);
  assert.equal(result.tierCode, 'silver');
});

test('unverified or malformed profit events fail closed', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, { verified: false })], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(-1)], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(10000, 'not-a-date')], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier(null, asOf).reason, 'invalid_input');
});

test('does not silently use a floating-point monetary amount', () => {
  assert.equal(calculateRollingTier([event(100.5)], asOf).reason, 'invalid_profit_event');
});
