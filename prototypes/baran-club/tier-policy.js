/**
 * BARAN CLUB tier qualification — isolated deterministic SYP calculation.
 * This module consumes already-verified SYP-normalized profit events.
 * It does NOT choose an FX rate, perform currency conversion, or award points.
 * USD events must carry immutable FX snapshot provenance; production must
 * verify the normalized amount against that snapshot before calling this core.
 */
'use strict';

const WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const TIERS = Object.freeze([
  Object.freeze({ code: 'bronze', thresholdProfitSyp: 0 }),
  Object.freeze({ code: 'silver', thresholdProfitSyp: 10000 }),
  Object.freeze({ code: 'gold', thresholdProfitSyp: 25000 }),
  Object.freeze({ code: 'platinum', thresholdProfitSyp: 50000 }),
  Object.freeze({ code: 'diamond_vip', thresholdProfitSyp: 100000 }),
]);

function validFxSnapshot(snapshot, event) {
  if (event.sourceCurrency === 'SYP_NEW') return snapshot === null;
  if (event.sourceCurrency !== 'USD_CENT' || !snapshot || typeof snapshot !== 'object') return false;
  return typeof snapshot.snapshotId === 'string' && snapshot.snapshotId.trim().length > 0 &&
    typeof snapshot.source === 'string' && snapshot.source.trim().length > 0 &&
    typeof snapshot.rateSypPerUsd === 'string' && /^\d+(\.\d+)?$/.test(snapshot.rateSypPerUsd) &&
    typeof snapshot.capturedAt === 'string' && Number.isFinite(Date.parse(snapshot.capturedAt)) &&
    typeof snapshot.policyVersion === 'string' && snapshot.policyVersion.trim().length > 0;
}

function validProfitEvent(event) {
  return !!event && typeof event === 'object' &&
    event.verified === true &&
    Number.isSafeInteger(event.qualificationProfitSyp) &&
    Number.isSafeInteger(event.sourceProfitMinor) &&
    ['SYP_NEW', 'USD_CENT'].includes(event.sourceCurrency) &&
    typeof event.settledAt === 'string' && Number.isFinite(Date.parse(event.settledAt)) &&
    validFxSnapshot(event.fxSnapshot, event);
}

/**
 * activatedAt is mandatory: the rolling window may never include pre-launch
 * history, even if a caller accidentally supplies legacy/pre-launch events.
 */
function calculateRollingTier(profitEvents, asOf = new Date(), activatedAt) {
  if (!Array.isArray(profitEvents) || !(asOf instanceof Date) || !Number.isFinite(asOf.getTime()) ||
      !(activatedAt instanceof Date) || !Number.isFinite(activatedAt.getTime()) ||
      activatedAt.getTime() > asOf.getTime()) {
    return { valid: false, reason: 'invalid_input' };
  }

  const rollingCutoff = asOf.getTime() - WINDOW_MS;
  const windowStartMs = Math.max(rollingCutoff, activatedAt.getTime());
  let netProfitSyp = 0n;
  for (const event of profitEvents) {
    if (!validProfitEvent(event)) return { valid: false, reason: 'invalid_profit_event' };
    const settledAt = Date.parse(event.settledAt);
    if (settledAt < windowStartMs || settledAt > asOf.getTime()) continue;
    netProfitSyp += BigInt(event.qualificationProfitSyp);
  }

  if (netProfitSyp > BigInt(Number.MAX_SAFE_INTEGER) ||
      netProfitSyp < BigInt(Number.MIN_SAFE_INTEGER)) {
    return { valid: false, reason: 'profit_overflow' };
  }

  const total = Number(netProfitSyp);
  let tier = TIERS[0];
  for (const candidate of TIERS) {
    if (total >= candidate.thresholdProfitSyp) tier = candidate;
  }
  return {
    valid: true,
    netProfitSyp: total,
    tierCode: tier.code,
    windowStart: new Date(windowStartMs).toISOString(),
    windowEnd: asOf.toISOString(),
    activatedAt: activatedAt.toISOString(),
  };
}

module.exports = { TIERS, WINDOW_MS, calculateRollingTier };
