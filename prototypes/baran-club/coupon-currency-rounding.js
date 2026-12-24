'use strict';

function decimalToRatio(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new TypeError('FX snapshot must be a positive decimal string');
  }
  const [whole, fraction = ''] = value.split('.');
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole) * denominator + BigInt(fraction || '0');
  if (numerator <= 0n) throw new RangeError('FX snapshot must be positive');
  return { numerator, denominator };
}

function toSafeMinorUnits(value, label) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(label + ' exceeds the supported minor-unit range');
  }
  return Number(value);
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

  let faceCap;
  if (currency === 'USD') {
    faceCap = BigInt(faceValueMinor);
  } else if (currency === 'SYP') {
    const fx = decimalToRatio(fxSypPerUsd);
    // USD cents × SYP/USD ÷ 100 cents/USD; floor, never round up.
    faceCap = (BigInt(faceValueMinor) * fx.numerator) / (100n * fx.denominator);
  } else {
    throw new TypeError('Unsupported checkout currency');
  }

  const marginCap = (BigInt(grossProfitMinor) * 25n) / 100n;
  const discount = faceCap < marginCap ? faceCap : marginCap;
  return Object.freeze({
    currency,
    faceCapMinor: toSafeMinorUnits(faceCap, 'Converted coupon face value'),
    marginCapMinor: toSafeMinorUnits(marginCap, 'Margin cap'),
    discountMinor: toSafeMinorUnits(discount, 'Discount'),
    rounding: 'floor',
  });
}

module.exports = { calculateCouponDiscount };
