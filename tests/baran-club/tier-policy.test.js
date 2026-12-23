#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TIERS, WINDOW_MS, calculateRollingTier } = require('../../prototypes/baran-club/tier-policy');

const asOf = new Date('2026-12-18T12:00:00.000Z');
const event = (profitCents, settledAt = '2026-12-18T11:00:00.000Z', extra = {}) => ({
  verified: true, profitCents, settledAt, ...extra,
});

test('tier calculator contains five isolated simulation levels; upper thresholds are not owner-confirmed', () => {
  assert.deepEqual(TIERS.map(({ code, thresholdProfitCents, rewardRateBps }) => [code, thresholdProfitCents, rewardRateBps]), [
    ['bronze', 0, 200],
    ['silver', 6260, 210],
    ['gold', 18780, 220],
    ['platinum', 46950, 230],
    ['diamond_vip', 93900, 240],
  ]);
});

test('tier boundaries are inclusive at exact net realized-profit thresholds', () => {
  for (const [profitCents, tierCode, rate] of [
    [0, 'bronze', 200],
    [6259, 'bronze', 200],
    [6260, 'silver', 210],
    [18779, 'silver', 210],
    [18780, 'gold', 220],
    [46949, 'gold', 220],
    [46950, 'platinum', 230],
    [93899, 'platinum', 230],
    [93900, 'diamond_vip', 240],
  ]) {
    const result = calculateRollingTier([event(profitCents)], asOf);
    assert.equal(result.tierCode, tierCode, `net profit cents ${profitCents}`);
    assert.equal(result.rewardRateBps, rate, `net profit cents ${profitCents}`);
  }
});

test('verified order losses reduce net tier-qualifying profit but never create points', () => {
  const result = calculateRollingTier([
    event(7000),
    event(-2500),
  ], asOf);
  assert.equal(result.netProfitCents, 4500);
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
    event(6260, cutoff),
    event(-50000, older),
    event(-50000, future),
  ], asOf);
  assert.equal(result.netProfitCents, 6260);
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

test('tier downgrades after qualifying profit ages out without any new order', () => {
  const realizedAt = new Date(asOf.getTime() - 300 * 24 * 60 * 60 * 1000).toISOString();
  const onlyEvent = [event(40000, realizedAt)];

  const beforeExpiry = calculateRollingTier(onlyEvent, asOf);
  assert.equal(beforeExpiry.netProfitCents, 40000);
  assert.equal(beforeExpiry.tierCode, 'gold');

  // Advance time beyond the event's 365-day eligibility window; do not add an order.
  const afterExpiry = new Date(Date.parse(realizedAt) + WINDOW_MS + 1);
  const after = calculateRollingTier(onlyEvent, afterExpiry);
  assert.equal(after.netProfitCents, 0);
  assert.equal(after.tierCode, 'bronze');
  assert.equal(after.rewardRateBps, 200);
});

test('tier and reward rate are recalculated from the same as-of instant', () => {
  const realizedAt = new Date(asOf.getTime() - 364 * 24 * 60 * 60 * 1000).toISOString();
  const onlyEvent = [event(80000, realizedAt)];

  const beforeExpiry = calculateRollingTier(onlyEvent, asOf);
  const afterExpiry = calculateRollingTier(onlyEvent, new Date(asOf.getTime() + 2 * 24 * 60 * 60 * 1000));

  assert.equal(beforeExpiry.tierCode, 'platinum');
  assert.equal(beforeExpiry.rewardRateBps, 230);
  assert.equal(afterExpiry.tierCode, 'bronze');
  assert.equal(afterExpiry.rewardRateBps, 200);
});

