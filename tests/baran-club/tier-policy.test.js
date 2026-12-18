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

test('tier boundaries are inclusive at exact net realized-profit thresholds', () => {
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
    assert.equal(result.tierCode, tierCode, `net profit cents ${profitCents}`);
    assert.equal(result.rewardRateBps, rate, `net profit cents ${profitCents}`);
  }
});

test('verified order losses reduce net tier-qualifying profit but never create points', () => {
  const result = calculateRollingTier([
    event(12000),
    event(-2500),
  ], asOf);
  assert.equal(result.netProfitCents, 9500);
  assert.equal(result.tierCode, 'bronze');
  // Reward calculation is intentionally separate and only accepts positive realized profit.
});

test('a negative net rolling profit remains at Bronze and is not clamped before tier selection', () => {
  const result = calculateRollingTier([
    event(4000),
    event(-7000),
  ], asOf);
  assert.equal(result.netProfitCents, -3000);
  assert.equal(result.tierCode, 'bronze');
});

test('rolling window includes exact 365-day cutoff and excludes older or future events', () => {
  const cutoff = new Date(asOf.getTime() - WINDOW_MS).toISOString();
  const older = new Date(asOf.getTime() - WINDOW_MS - 1).toISOString();
  const future = new Date(asOf.getTime() + 1).toISOString();
  const result = calculateRollingTier([
    event(10000, cutoff),
    event(-50000, older),
    event(-50000, future),
  ], asOf);
  assert.equal(result.netProfitCents, 10000);
  assert.equal(result.tierCode, 'silver');
});

test('unverified or malformed profit events fail closed', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, { verified: false })], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(1.5)], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(10000, 'not-a-date')], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier(null, asOf).reason, 'invalid_input');
});

test('does not silently use floating-point monetary amounts', () => {
  assert.equal(calculateRollingTier([event(100.5)], asOf).reason, 'invalid_profit_event');
});
