#!/usr/bin/env node
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TIERS, WINDOW_MS, calculateRollingTier } = require('../../prototypes/baran-club/tier-policy');

const asOf = new Date('2026-12-18T12:00:00.000Z');
const activatedAt = new Date('2026-01-01T00:00:00.000Z');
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

test('tier calculator uses the five owner-approved new-SYP thresholds', () => {
  assert.deepEqual(TIERS, [
    { code: 'bronze', thresholdProfitSyp: 0 },
    { code: 'silver', thresholdProfitSyp: 10000 },
    { code: 'gold', thresholdProfitSyp: 25000 },
    { code: 'platinum', thresholdProfitSyp: 50000 },
    { code: 'diamond_vip', thresholdProfitSyp: 100000 },
  ]);
});

test('tier boundaries are inclusive at exact net realized-profit thresholds', () => {
  for (const [profit, tier] of [[0,'bronze'],[9999,'bronze'],[10000,'silver'],[24999,'silver'],[25000,'gold'],[49999,'gold'],[50000,'platinum'],[99999,'platinum'],[100000,'diamond_vip'],[200000,'diamond_vip']]) {
    const result = calculateRollingTier([event(profit)], asOf, activatedAt);
    assert.equal(result.tierCode, tier);
    assert.equal(Object.hasOwn(result, 'rewardRateBps'), false);
  }
});

test('verified order losses reduce net tier-qualifying profit', () => {
  const result = calculateRollingTier([event(12000), event(-2500)], asOf, activatedAt);
  assert.equal(result.netProfitSyp, 9500);
  assert.equal(result.tierCode, 'bronze');
});

test('negative net rolling profit remains negative and Bronze', () => {
  const result = calculateRollingTier([event(4000), event(-7000)], asOf, activatedAt);
  assert.equal(result.netProfitSyp, -3000);
  assert.equal(result.tierCode, 'bronze');
});

test('rolling window includes exact cutoff and excludes older or future events', () => {
  const cutoff = new Date(asOf.getTime() - WINDOW_MS).toISOString();
  const older = new Date(asOf.getTime() - WINDOW_MS - 1).toISOString();
  const future = new Date(asOf.getTime() + 1).toISOString();
  const earlyActivation = new Date('2025-01-01T00:00:00.000Z');
  const result = calculateRollingTier([
    event(10000, cutoff), event(-50000, older), event(-50000, future),
  ], asOf, earlyActivation);
  assert.equal(result.netProfitSyp, 10000);
  assert.equal(result.tierCode, 'silver');
});

test('pre-activation events are permanently excluded even when inside the 365-day window', () => {
  const oneMillisecondBefore = new Date(activatedAt.getTime() - 1).toISOString();
  const result = calculateRollingTier([
    event(50000, oneMillisecondBefore),
    event(4000, activatedAt.toISOString()),
  ], asOf, activatedAt);
  assert.equal(result.netProfitSyp, 4000);
  assert.equal(result.tierCode, 'bronze');
  assert.equal(result.windowStart, activatedAt.toISOString());
});

test('the 365-day cutoff and activation boundary are inclusive', () => {
  const cutoff = new Date(asOf.getTime() - WINDOW_MS);
  const result = calculateRollingTier([
    event(10000, cutoff.toISOString()),
    event(-50000, new Date(cutoff.getTime() - 1).toISOString()),
  ], asOf, new Date('2025-01-01T00:00:00.000Z'));
  assert.equal(result.netProfitSyp, 10000);
});

test('activation timestamp is mandatory, valid, and cannot be in the future', () => {
  assert.equal(calculateRollingTier([event(10000)], asOf).reason, 'invalid_input');
  assert.equal(calculateRollingTier([event(10000)], asOf, new Date('invalid')).reason, 'invalid_input');
  assert.equal(calculateRollingTier([event(10000)], asOf, new Date('2027-01-01T00:00:00.000Z')).reason, 'invalid_input');
});

test('USD-denominated event requires immutable FX snapshot provenance', () => {
  const valid = calculateRollingTier([usdEvent(10000)], asOf, activatedAt);
  assert.equal(valid.valid, true);
  assert.equal(valid.tierCode, 'silver');
  assert.equal(calculateRollingTier([
    { ...usdEvent(10000), fxSnapshot: null },
  ], asOf, activatedAt).reason, 'invalid_profit_event');
});

test('FX snapshot missing source, rate, timestamp, id, or policy version is rejected', () => {
  for (const field of ['snapshotId','source','rateSypPerUsd','capturedAt','policyVersion']) {
    const item = usdEvent(10000);
    const snapshot = { ...item.fxSnapshot };
    delete snapshot[field];
    assert.equal(calculateRollingTier([
      { ...item, fxSnapshot: snapshot },
    ], asOf, activatedAt).reason, 'invalid_profit_event', field);
  }
});

test('SYP-denominated event rejects an unnecessary or misleading FX snapshot', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, {
    fxSnapshot: { snapshotId: 'not-applicable' },
  })], asOf, activatedAt).reason, 'invalid_profit_event');
});

test('unverified, malformed, or floating-point monetary events fail closed', () => {
  assert.equal(calculateRollingTier([event(10000, undefined, { verified: false })], asOf, activatedAt).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(1.5)], asOf, activatedAt).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier([event(10000, 'not-a-date')], asOf, activatedAt).reason, 'invalid_profit_event');
  assert.equal(calculateRollingTier(null, asOf, activatedAt).reason, 'invalid_input');
});

test('Silver downgrades after its qualifying event ages out of the rolling window', () => {
  const realizedAt = new Date(asOf.getTime() - 300 * 24 * 60 * 60 * 1000).toISOString();
  const onlyEvent = [event(10000, realizedAt)];
  assert.equal(calculateRollingTier(onlyEvent, asOf, activatedAt).tierCode, 'silver');
  const afterExpiry = new Date(Date.parse(realizedAt) + WINDOW_MS + 1);
  const after = calculateRollingTier(onlyEvent, afterExpiry, activatedAt);
  assert.equal(after.netProfitSyp, 0);
  assert.equal(after.tierCode, 'bronze');
});

test('approved upper-tier thresholds select the correct tier without reward fields', () => {
  for (const [profit, tier] of [[25000,'gold'],[50000,'platinum'],[100000,'diamond_vip']]) {
    const result = calculateRollingTier([event(profit)], asOf, activatedAt);
    assert.equal(result.tierCode, tier);
    assert.equal(Object.hasOwn(result, 'rewardRateBps'), false);
  }
});

// Keep the isolated membership-profit ledger contract in the existing CI test entrypoint.
require('./membership-profit-ledger.test.js');
