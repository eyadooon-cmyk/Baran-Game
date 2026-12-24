#!/usr/bin/env node
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TIERS, WINDOW_MS, calculateRollingTier } = require('../../prototypes/baran-club/tier-policy');

const asOf = new Date('2026-12-18T12:00:00.000Z');
const event = (qualificationProfitSyp, settledAt = '2026-12-18T11:00:00.000Z', extra = {}) => ({
  verified: true,
  qualificationProfitSyp,
  sourceProfitMinor: qualificationProfitSyp,
  sourceCurrency: 'SYP_NEW',
  fxSnapshot: null,
  settledAt,
  ...extra,
});
const usdEvent = (qualificationProfitSyp, settledAt = '2026-12-18T11:00:00.000Z', extra = {}) => ({
  verified: true,
  qualificationProfitSyp,
  sourceProfitMinor: 100,
  sourceCurrency: 'USD_CENT',
  fxSnapshot: {
    snapshotId: 'fx-snapshot-demo-001',
    source: 'approved-demo-source',
    rateSypPerUsd: '159.75',
    capturedAt: '2026-12-18T10:00:00.000Z',
    policyVersion: 'demo-fx-policy-v1',
  },
  settledAt,
  ...extra,
});

test('tier calculator uses the approved new-SYP Silver threshold and no USD cents constant', () => {
  assert.deepEqual(TIERS, [
    { code: 'bronze', thresholdProfitSyp: 0 },
    { code: 'silver', thresholdProfitSyp: 10000 },
  ]);
});

test('tier boundaries are inclusive at exact net realized-profit thresholds', () => {
  for (const [profit, tier] of [[0,'bronze'],[9999,'bronze'],[10000,'silver'],[50000,'silver']]) {
    const result = calculateRollingTier([event(profit)], asOf);
    assert.equal(result.tierCode, tier);
    assert.equal(Object.hasOwn(result, 'rewardRateBps'), false);
  }
});

test('verified order losses reduce net tier-qualifying profit', () => {
  const result = calculateRollingTier([event(12000), event(-2500)], asOf);
  assert.equal(result.netProfitSyp, 9500);
  assert.equal(result.tierCode, 'bronze');
});

test('negative net rolling profit remains negative and Bronze', () => {
  const result = calculateRollingTier([event(4000), event(-7000)], asOf);
  assert.equal(result.netProfitSyp, -3000);
  assert.equal(result.tierCode, 'bronze');
});

test('rolling window includes exact cutoff and excludes older or future events', () => {
  const cutoff = new Date(asOf.getTime() - WINDOW_MS).toISOString();
  const older = new Date(asOf.getTime() - WINDOW_MS - 1).toISOString();
  const future = new Date(asOf.getTime() + 1).toISOString();
  const result = calculateRollingTier([event(10000, cutoff), event(-50000, older), event(-50000, future)], asOf);
  assert.equal(result.netProfitSyp, 10000);
  assert.equal(result.tierCode, 'silver');
});

test('USD-denominated event requires immutable FX snapshot provenance', () => {
  const valid = calculateRollingTier([usdEvent(10000)], asOf);
  assert.equal(valid.valid, true);
  assert.equal(valid.tierCode, 'silver');
  assert.equal(calculateRollingTier([{
    ...usdEvent(10000), fxSnapshot: null,
  }], asOf).reason, 'invalid_profit_event');
});

test('FX snapshot missing source, rate, timestamp, id, or policy version is rejected', () => {
  for (const field of ['snapshotId','source','rateSypPerUsd','capturedAt','policyVersion']) {
    const item = usdEvent(10000);
    const snapshot = { ...item.fxSnapshot };
    delete snapshot[field];
    assert.equal(calculateRollingTier([{ ...item, fxSnapshot: snapshot }], asOf).reason, 'invalid_profit_event', field);
  }
});

test('SYP-denominated event rejects an unnecessary or misleading FX snapshot', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, {
    fxSnapshot: { snapshotId: 'not-applicable' },
  })], asOf).reason, 'invalid_profit_event');
});

test('unverified, malformed, or floating-point monetary events fail closed', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, { verified: false })], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(1.5)], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(10000, 'not-a-date')], asOf).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier(null, asOf).reason, 'invalid_input');
});

test('Silver downgrades after its qualifying event ages out of the rolling window', () => {
  const realizedAt = new Date(asOf.getTime() - 300 * 24 * 60 * 60 * 1000).toISOString();
  const onlyEvent = [event(10000, realizedAt)];
  assert.equal(calculateRollingTier(onlyEvent, asOf).tierCode, 'silver');
  const afterExpiry = new Date(Date.parse(realizedAt) + WINDOW_MS + 1);
  const after = calculateRollingTier(onlyEvent, afterExpiry);
  assert.equal(after.netProfitSyp, 0);
  assert.equal(after.tierCode, 'bronze');
});

test('unapproved upper-tier thresholds cannot be inferred by the calculator', () => {
  const result = calculateRollingTier([event(200000)], asOf);
  assert.equal(result.tierCode, 'silver');
  assert.equal(Object.hasOwn(result, 'rewardRateBps'), false);
});
