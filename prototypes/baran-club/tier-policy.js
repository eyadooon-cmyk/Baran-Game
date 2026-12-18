/**
 * BARAN CLUB tier policy — isolated deterministic calculation.
 * Tier qualification uses verified realized profit over a rolling 365-day window.
 * Monetary inputs are integer USD cents; no floating-point accounting.
 * No grace-period behavior is implemented until its business rule is approved.
 */
'use strict';

const WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

const TIERS = Object.freeze([
  Object.freeze({ code: 'bronze', thresholdProfitCents: 0, rewardRateBps: 200 }),
  Object.freeze({ code: 'silver', thresholdProfitCents: 10000, rewardRateBps: 210 }),
  Object.freeze({ code: 'gold', thresholdProfitCents: 30000, rewardRateBps: 220 }),
  Object.freeze({ code: 'platinum', thresholdProfitCents: 75000, rewardRateBps: 230 }),
  Object.freeze({ code: 'diamond_vip', thresholdProfitCents: 150000, rewardRateBps: 240 }),
]);

function calculateRollingTier(profitEvents, asOf = new Date()) {
  if (!Array.isArray(profitEvents) || !(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) {
    return { valid: false, reason: 'invalid_input' };
  }

  const cutoff = asOf.getTime() - WINDOW_MS;
  let eligibleProfitCents = 0n;

  for (const event of profitEvents) {
    if (!event || typeof event !== 'object' ||
        event.verified !== true ||
        !Number.isSafeInteger(event.profitCents) || event.profitCents < 0 ||
        !Number.isSafeInteger(event.reversedProfitCents ?? 0) ||
        (event.reversedProfitCents ?? 0) < 0 ||
        (event.reversedProfitCents ?? 0) > event.profitCents ||
        typeof event.settledAt !== 'string' || !Number.isFinite(Date.parse(event.settledAt))) {
      return { valid: false, reason: 'invalid_profit_event' };
    }

    const settledAt = Date.parse(event.settledAt);
    if (settledAt < cutoff || settledAt > asOf.getTime()) continue;

    eligibleProfitCents += BigInt(event.profitCents - (event.reversedProfitCents ?? 0));
  }

  if (eligibleProfitCents > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { valid: false, reason: 'profit_overflow' };
  }

  const total = Number(eligibleProfitCents);
  let tier = TIERS[0];
  for (const candidate of TIERS) {
    if (total >= candidate.thresholdProfitCents) tier = candidate;
  }

  return {
    valid: true,
    eligibleProfitCents: total,
    eligibleProfitUsd: total / 100,
    tierCode: tier.code,
    rewardRateBps: tier.rewardRateBps,
    windowStart: new Date(cutoff).toISOString(),
    windowEnd: asOf.toISOString(),
  };
}

module.exports = { TIERS, WINDOW_MS, calculateRollingTier };
