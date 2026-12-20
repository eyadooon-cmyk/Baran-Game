'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCouponDiscount } = require('../../prototypes/baran-club/coupon-currency-rounding');

test('SYP conversion floors USD face value using exact FX snapshot', () => {
  const result = calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000, fxSypPerUsd: '159.75',
  });
  assert.equal(result.faceCapMinor, 159);
  assert.equal(result.marginCapMinor, 250);
  assert.equal(result.discountMinor, 159);
  assert.equal(result.rounding, 'floor');
});

test('25 percent margin cap is floored in SYP minor units', () => {
  const result = calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 10000, grossProfitMinor: 639, fxSypPerUsd: '159.75',
  });
  assert.equal(result.faceCapMinor, 15975);
  assert.equal(result.marginCapMinor, 159);
  assert.equal(result.discountMinor, 159);
});

test('discount never exceeds either converted face value or margin cap', () => {
  for (const grossProfitMinor of [1, 3, 4, 99, 100, 639, 1000, 10001]) {
    const result = calculateCouponDiscount({
      currency: 'SYP', faceValueMinor: 500, grossProfitMinor, fxSypPerUsd: '159.75',
    });
    assert.ok(result.discountMinor <= result.faceCapMinor);
    assert.ok(result.discountMinor <= Math.floor(grossProfitMinor * 0.25));
  }
});

test('values around whole-SYP boundaries never round upward', () => {
  const below = calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000, fxSypPerUsd: '159.749',
  });
  const above = calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000, fxSypPerUsd: '159.751',
  });
  assert.equal(below.discountMinor, 159);
  assert.equal(above.discountMinor, 159);
});

test('USD checkout remains in cents and floors 25 percent margin cap', () => {
  const result = calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 100, grossProfitMinor: 639,
  });
  assert.equal(result.faceCapMinor, 100);
  assert.equal(result.marginCapMinor, 159);
  assert.equal(result.discountMinor, 100);
});

test('USD margin cap cannot be exceeded by a coupon face value', () => {
  const result = calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 1000, grossProfitMinor: 639,
  });
  assert.equal(result.discountMinor, 159);
});

test('unsupported currencies, invalid FX, and non-positive values fail closed', () => {
  assert.throws(() => calculateCouponDiscount({
    currency: 'EUR', faceValueMinor: 100, grossProfitMinor: 1000,
  }));
  assert.throws(() => calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000, fxSypPerUsd: '0',
  }));
  assert.throws(() => calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000, fxSypPerUsd: '159,75',
  }));
  assert.throws(() => calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 0, grossProfitMinor: 1000,
  }));
  assert.throws(() => calculateCouponDiscount({
    currency: 'USD', faceValueMinor: 100, grossProfitMinor: 0,
  }));
});

test('missing SYP FX snapshot fails closed', () => {
  assert.throws(() => calculateCouponDiscount({
    currency: 'SYP', faceValueMinor: 100, grossProfitMinor: 1000,
  }));
});
