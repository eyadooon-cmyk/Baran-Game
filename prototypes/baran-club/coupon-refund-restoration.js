'use strict';

/**
 * Isolated reference model for completed-order coupon replacement.
 * No database, payment provider, supplier, or production integration.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

function reject(reason) {
  return { ok: false, reason, replacement: null, pointsToRestore: 0 };
}

function validId(value) {
  return typeof value === 'string' && value.trim().length >= 3;
}

function validTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function issueFullRefundCouponReplacement(originalCoupon, refund, existingReplacements = []) {
  if (!originalCoupon || typeof originalCoupon !== 'object' ||
      !refund || typeof refund !== 'object' || !Array.isArray(existingReplacements)) {
    return reject('invalid_input');
  }

  if (originalCoupon.status !== 'redeemed' ||
      !validId(originalCoupon.id) || !validId(originalCoupon.redeemedOrderId)) {
    return reject('original_coupon_not_redeemed');
  }
  if (!Number.isSafeInteger(originalCoupon.actualDiscountCents) ||
      originalCoupon.actualDiscountCents <= 0 ||
      !Number.isSafeInteger(originalCoupon.pointsSpent) || originalCoupon.pointsSpent < 0) {
    return reject('invalid_original_discount_snapshot');
  }
  if (refund.orderId !== originalCoupon.redeemedOrderId ||
      !validId(refund.orderId) || !validId(refund.settlementId)) {
    return reject('refund_identity_mismatch');
  }
  if (!validId(refund.providerKey) || !validId(refund.providerEventId) ||
      !validId(refund.originalPaymentIntentId) || !validId(refund.originalPaymentTransactionId) ||
      !validId(refund.sourceDigest) || refund.evidenceVerified !== true) {
    return reject('authoritative_refund_evidence_missing');
  }
  if (refund.status !== 'settled' || refund.final !== true) {
    return reject('refund_not_finally_settled');
  }
  if (!Number.isSafeInteger(refund.originalCapturedNetPaidMinor) ||
      refund.originalCapturedNetPaidMinor <= 0 ||
      !Number.isSafeInteger(refund.priorCumulativeSettledRefundMinor) ||
      refund.priorCumulativeSettledRefundMinor < 0 ||
      !Number.isSafeInteger(refund.settledRefundMinor) ||
      refund.settledRefundMinor <= 0 ||
      !Number.isSafeInteger(refund.cumulativeSettledRefundMinor) ||
      refund.cumulativeSettledRefundMinor <= 0 ||
      refund.cumulativeSettledRefundMinor > refund.originalCapturedNetPaidMinor ||
      refund.priorCumulativeSettledRefundMinor + refund.settledRefundMinor !== refund.cumulativeSettledRefundMinor) {
    return reject('invalid_refund_amounts');
  }
  if (typeof refund.currency !== 'string' || !/^[A-Z]{3}$/.test(refund.currency) ||
      refund.currency !== refund.originalCurrency) {
    return reject('refund_currency_mismatch');
  }
  if (refund.cumulativeSettledRefundMinor !== refund.originalCapturedNetPaidMinor) {
    return reject('full_refund_not_reached');
  }
  if (!validTime(refund.settledAt) || !validTime(refund.issuedAt) ||
      Date.parse(refund.settledAt) > Date.parse(refund.issuedAt)) {
    return reject('invalid_settlement_time');
  }

  const prior = existingReplacements.find(item =>
    item && item.originalCouponId === originalCoupon.id &&
    item.orderId === originalCoupon.redeemedOrderId
  );
  if (prior) {
    if (prior.settlementId === refund.settlementId &&
        prior.faceValueCents === originalCoupon.actualDiscountCents &&
        prior.currency === refund.currency) {
      return { ok: true, reason: 'already_issued', replacement: { ...prior }, pointsToRestore: 0 };
    }
    return reject('replacement_already_exists');
  }

  const expires = new Date(Date.parse(refund.issuedAt) + 30 * DAY_MS);
  const replacement = {
    idempotencyKey: 'refund-coupon-replacement:' + originalCoupon.id + ':' + refund.orderId,
    originalCouponId: originalCoupon.id,
    orderId: refund.orderId,
    settlementId: refund.settlementId,
    providerKey: refund.providerKey,
    providerEventId: refund.providerEventId,
    originalPaymentIntentId: refund.originalPaymentIntentId,
    originalPaymentTransactionId: refund.originalPaymentTransactionId,
    sourceDigest: refund.sourceDigest,
    faceValueCents: originalCoupon.actualDiscountCents,
    currency: refund.currency,
    pointsSpentOnOriginal: originalCoupon.pointsSpent,
    pointsToRestore: 0,
    status: 'available',
    oneUse: true,
    transferable: false,
    stackableWithClubCoupon: false,
    issuedAt: refund.issuedAt,
    expiresAt: expires.toISOString(),
  };

  return { ok: true, reason: 'replacement_issued', replacement, pointsToRestore: 0 };
}

module.exports = { issueFullRefundCouponReplacement };
