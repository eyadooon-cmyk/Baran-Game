/**
 * BARAN CLUB coupon lifecycle reference model.
 * Pure deterministic state machine for isolated tests only; not production-connected.
 */
'use strict';

const STATES = Object.freeze(['available', 'reserved', 'redeemed', 'cancelled', 'expired']);

function result(ok, reason, coupon) {
  return { ok, reason, coupon: coupon ? { ...coupon } : null };
}

function validCoupon(coupon) {
  return !!coupon && typeof coupon === 'object' &&
    typeof coupon.id === 'string' && coupon.id.length > 0 &&
    typeof coupon.ownerId === 'string' && coupon.ownerId.length > 0 &&
    STATES.includes(coupon.status) &&
    Number.isFinite(Date.parse(coupon.expiresAt));
}

function validNow(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function transitionCoupon(coupon, command) {
  if (!validCoupon(coupon) || !command || typeof command !== 'object' || !validNow(command.now)) {
    return result(false, 'invalid_input', coupon);
  }
  const now = Date.parse(command.now);
  const expiresAt = Date.parse(coupon.expiresAt);
  const next = { ...coupon };

  switch (command.type) {
    case 'reserve': {
      if (command.actorUserId !== coupon.ownerId) return result(false, 'not_owner', coupon);
      if (coupon.status === 'reserved' && coupon.reservedOrderId === command.orderId &&
          Date.parse(coupon.reservationExpiresAt) > now) {
        return result(true, 'already_reserved_for_order', coupon);
      }
      if (coupon.status !== 'available') return result(false, 'coupon_not_available', coupon);
      if (expiresAt <= now) return result(false, 'coupon_expired', coupon);
      if (typeof command.orderId !== 'string' || !command.orderId ||
          !validNow(command.reservationExpiresAt)) return result(false, 'invalid_reservation', coupon);
      const reservationExpiresAt = Date.parse(command.reservationExpiresAt);
      if (reservationExpiresAt <= now || reservationExpiresAt > expiresAt) {
        return result(false, 'invalid_reservation_expiry', coupon);
      }
      if (!Number.isSafeInteger(command.postDiscountProfitCents) || command.postDiscountProfitCents <= 0) {
        return result(false, 'non_positive_post_discount_profit', coupon);
      }
      if (!Number.isSafeInteger(command.couponFaceValueCents) || command.couponFaceValueCents <= 0 ||
          !Number.isSafeInteger(command.preDiscountGrossProfitCents) || command.preDiscountGrossProfitCents <= 0 ||
          !Number.isSafeInteger(command.actualDiscountCents) || command.actualDiscountCents <= 0 ||
          command.actualDiscountCents > Math.min(
            command.couponFaceValueCents,
            Math.floor(command.preDiscountGrossProfitCents * 0.25)
          ) ||
          command.postDiscountProfitCents !== command.preDiscountGrossProfitCents - command.actualDiscountCents) {
        return result(false, 'discount_exceeds_face_or_margin_cap', coupon);
      }
      next.status = 'reserved';
      next.reservedOrderId = command.orderId;
      next.reservationExpiresAt = command.reservationExpiresAt;
      return result(true, 'reserved', next);
    }
    case 'release': {
      if (coupon.status !== 'reserved' || command.orderId !== coupon.reservedOrderId) {
        return result(false, 'reservation_mismatch', coupon);
      }
      if (!validNow(coupon.reservationExpiresAt)) return result(false, 'invalid_reservation', coupon);
      if (command.settlementConfirmed !== true ||
          command.settlementOutcome !== 'failed' ||
          typeof command.proofId !== 'string' || command.proofId.trim().length < 3) {
        return result(false, 'settlement_not_verified', coupon);
      }
      next.status = expiresAt <= now ? 'expired' : 'available';
      next.reservedOrderId = null;
      next.reservationExpiresAt = null;
      return result(true, next.status === 'expired' ? 'released_expired_coupon' : 'released', next);
    }
    case 'redeem': {
      if (coupon.status === 'redeemed' && command.orderId === coupon.redeemedOrderId &&
          command.settlementConfirmed === true) {
        return result(true, 'already_redeemed_for_order', coupon);
      }
      if (coupon.status !== 'reserved' || command.orderId !== coupon.reservedOrderId) {
        return result(false, 'reservation_mismatch', coupon);
      }
      if (command.settlementConfirmed !== true) return result(false, 'settlement_not_confirmed', coupon);
      // A valid reservation remains attached while the supplier result is unresolved.
      // Its timer schedules reconciliation; it must not invalidate a later verified success.
      if (!validNow(coupon.reservationExpiresAt)) return result(false, 'invalid_reservation', coupon);
      if (!Number.isSafeInteger(command.actualDiscountCents) || command.actualDiscountCents <= 0 ||
          command.currency !== 'USD') return result(false, 'invalid_applied_discount', coupon);
      next.status = 'redeemed';
      next.redeemedOrderId = command.orderId;
      next.redeemedAt = command.now;
      next.actualDiscountCents = command.actualDiscountCents;
      next.reservedOrderId = null;
      next.reservationExpiresAt = null;
      return result(true, 'redeemed', next);
    }
    case 'expire': {
      if (coupon.status === 'reserved') return result(false, 'reservation_pending_settlement', coupon);
      if (coupon.status === 'redeemed' || coupon.status === 'cancelled' || coupon.status === 'expired') {
        return result(false, 'terminal_state', coupon);
      }
      if (expiresAt > now) return result(false, 'not_yet_expired', coupon);
      next.status = 'expired';
      return result(true, 'expired', next);
    }
    case 'cancel': {
      if (command.authorized !== true || typeof command.reason !== 'string' || command.reason.trim().length < 3) {
        return result(false, 'unauthorized_or_missing_reason', coupon);
      }
      if (coupon.status === 'reserved') return result(false, 'reservation_requires_verified_release', coupon);
      if (coupon.status !== 'available') return result(false, 'terminal_state', coupon);
      next.status = 'cancelled';
      next.cancelReason = command.reason.trim();
      next.reservedOrderId = null;
      next.reservationExpiresAt = null;
      return result(true, 'cancelled', next);
    }
    default:
      return result(false, 'unknown_command', coupon);
  }
}

module.exports = { STATES, transitionCoupon };
