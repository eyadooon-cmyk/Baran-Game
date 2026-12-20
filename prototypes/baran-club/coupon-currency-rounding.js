'use strict';

function decimalToRatio(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new TypeError('FX snapshot must be a positive decimal string');
  }
  const [whole, fraction = ''] = value.split('.');
  const denominator = 10 ** fraction.length;
  const numerator = Number(whole) * denominator + Number(fraction || '0');
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator <= 0) {
    throw new RangeError('FX snapshot is outside the supported range');
  }
  return { numerator, denominator };
}

function floorRatio(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)
      || numerator < 0 || denominator <= 0) {
    throw new RangeError('Invalid minor-unit arithmetic');
  }
  return Math.floor(numerator / denominator);
}

/**
 * Conservative prototype-only coupon discount calculation.
 * faceValueMinor and grossProfitMinor are cents for USD, whole SYP for SYP.
 * SYP conversion uses the immutable SYP-per-USD FX snapshot and floors down.
 */
function calculateCouponDiscount({
  currency,
  faceValueMinor,
  grossProfitMinor,
  fxSypPerUsd,
}) {
  if (!Number.isSafeInteger(faceValueMinor) || faceValueMinor <= 0
      || !Number.isSafeInteger(grossProfitMinor) || grossProfitMinor <= 0) {
    throw new TypeError('Face value and verified gross profit must be positive integer minor units');
  }

  let faceCapMinor;
  if (currency === 'USD') {
    faceCapMinor = faceValueMinor;
  } else if (currency === 'SYP') {
    const fx = decimalToRatio(fxSypPerUsd);
    // USD cents × SYP/USD ÷ 100 cents/USD; floor, never round up.
    faceCapMinor = floorRatio(faceValueMinor * fx.numerator,
      100 * fx.denominator);
  } else {
    throw new TypeError('Unsupported checkout currency');
  }

  const marginCapMinor = floorRatio(grossProfitMinor * 25, 100);
  const discountMinor = Math.min(faceCapMinor, marginCapMinor);
  return Object.freeze({
    currency,
    faceCapMinor,
    marginCapMinor,
    discountMinor,
    netAfterDiscountMinor: null,
    rounding: 'floor',
  });
}

module.exports = { calculateCouponDiscount };
