#!/usr/bin/env node
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TIERS, WINDOW_MS, calculateRollingTier } = require('../../prototypes/baran-club/tier-policy');

const asOf = new Date('2026-12-18T12:00:00.000Z');
const event = (profitCents, settledAt = '2026-12-18T11:00:00.000Z', extra = {}) => ({
  verified: true, profitCents, settledAt, ...extra,
});

test('tier calculator contains only approved Bronze and Silver thresholds and no reward rates', () => {
  assert.deepEqual(TIERS, [
    { code: 'bronze', thresholdProfitCents: 0 },
    { code: 'silver', thresholdProfitCents: 6260 },
  ]);
});

test('tier boundaries are inclusive at exact net realized-profit thresholds', () => {
  for (const [profitCents, tierCode] of [
    [0, 'bronze'],
    [6259, 'bronze'],
    [6260, 'silver'],
    [18780, 'silver'],
    [93900, 'silver'],
  ]) {
    const result = calculateRollingTier([event(profitCents)], asOf);
    assert.equal(result.tierCode, tierCode, `net profit cents ${profitCents}`);
    assert.equal(Object.hasOwn(result, 'rewardRateBps'), false, 'unapproved reward rate must not be emitted');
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

test('Silver downgrades after its only approved threshold event ages out', () => {
  const realizedAt = new Date(asOf.getTime() - 300 * 24 * 60 * 60 * 1000).toISOString();
  const onlyEvent = [event(6260, realizedAt)];

  const beforeExpiry = calculateRollingTier(onlyEvent, asOf);
  assert.equal(beforeExpiry.netProfitCents, 6260);
  assert.equal(beforeExpiry.tierCode, 'silver');

  // Advance time beyond the event's 365-day eligibility window; do not add an order.
  const afterExpiry = new Date(Date.parse(realizedAt) + WINDOW_MS + 1);
  const after = calculateRollingTier(onlyEvent, afterExpiry);
  assert.equal(after.netProfitCents, 0);
  assert.equal(after.tierCode, 'bronze');
});

test('unapproved upper-tier thresholds cannot be inferred by the isolated calculator', () => {
  const result = calculateRollingTier([event(200000)], asOf);
  assert.equal(result.tierCode, 'silver');
  assert.equal(result.tierCode, 'silver');
  assert.equal(Object.hasOwn(result, 'rewardRateBps'), false);
});

