#!/usr/bin/env node
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AppendOnlyMembershipProfitLedger, validateInitial, parseSyp, formatSyp,
} = require('../../prototypes/baran-club/membership-profit-ledger');

const NOW = new Date('2026-12-25T12:00:00.000Z');
const base = () => ({
  policyVersion: 'membership-profit-v1',
  activatedAt: '2026-12-01T00:00:00.000Z',
  wholeClubPaused: false,
  order: {
    id: 'order-001', customerId: 'customer-001', productId: 'product-001',
    automaticStore: true, status: 'completed', createdAt: '2026-12-25T10:00:00.000Z',
    completedAt: '2026-12-25T11:00:00.000Z', saleAmountSyp: '12000.00', saleAmountUsd: '0.80',
    supplierCostFxSnapshot: {
      snapshotId: 'fx-snapshot-001', rateSypPerUsd: '15000.000000',
      capturedAt: '2026-12-25T10:00:00.000Z',
      sourceA: {
        id: 'fx-a', batchId: 'batch-001', provider: 'Liraty', currency: 'USD',
        market: 'Damascus', rateSypPerUsd: '14950.000000',
        fetchedAt: '2026-12-25T10:00:00.000Z', sourceUpdatedAt: '2026-12-25T09:55:00.000Z',
      },
      sourceB: {
        id: 'fx-b', batchId: 'batch-001', provider: 'LiraScope', currency: 'USD',
        market: 'Damascus', rateSypPerUsd: '15050.000000',
        fetchedAt: '2026-12-25T10:00:00.000Z', sourceUpdatedAt: '2026-12-25T09:55:00.000Z',
      },
    },
  },
  fulfillment: {
    id: 'fulfillment-001', orderId: 'order-001', dispatchState: 'succeeded',
    supplierCostCurrency: 'USD', supplierCostAmount: '0.133333',
    supplierCostSypSnapshot: '2000.00', supplierCostSypFxSnapshotId: 'fx-snapshot-001', orderFxSnapshotId: 'fx-snapshot-001',
  },
  financeEntries: [
    { id: 'finance-syp-001', orderId: 'order-001', kind: 'sale', currency: 'SYP_NEW', saleAmount: '12000.00', supplierCostAmount: '2000.00', supplierCostFxSnapshotId: 'fx-snapshot-001' },
    { id: 'finance-usd-001', orderId: 'order-001', kind: 'sale', currency: 'USD', saleAmount: '0.80', supplierCostAmount: '0.133333' },
  ],
  payments: [{
    transactionId: 'payment-001', orderId: 'order-001', customerId: 'customer-001',
    currency: 'SYP_NEW', amount: '12000.00', status: 'settled',
  }],
  refundEvidence: { status: 'not_required', transactionIds: [] },
  directCosts: [],
});

test('decimal SYP arithmetic is exact and never uses floating point', () => {
  assert.equal(formatSyp(parseSyp('12000.10') - parseSyp('2000.05')), '10000.05');
  assert.equal(parseSyp('1.000000'), 1000000n);
  assert.equal(parseSyp('1.0000001'), null);
});

test('valid completed automatic order appends one verified SYP profit event', () => {
  const result = validateInitial(base(), NOW);
  assert.equal(result.valid, true);
  assert.equal(result.event.signedProfitSyp, '10000');
  assert.equal(result.event.eventKind, 'initial_realization');
  assert.equal(result.event.directCostsSyp, '0');
});

test('idempotent replay returns the same event without appending a duplicate', () => {
  const ledger = new AppendOnlyMembershipProfitLedger();
  const first = ledger.appendInitial(base(), NOW);
  const replay = ledger.appendInitial(base(), NOW);
  assert.equal(first.valid, true);
  assert.equal(first.replayed, false);
  assert.equal(replay.valid, true);
  assert.equal(replay.replayed, true);
  assert.equal(ledger.listEvents().length, 1);
});

test('same idempotency key with changed economics is rejected', () => {
  const ledger = new AppendOnlyMembershipProfitLedger();
  ledger.appendInitial(base(), NOW);
  const changed = base();
  changed.financeEntries[0].saleAmount = '13000.00';
  changed.order.saleAmountSyp = '13000.00';
  changed.order.saleAmountUsd = '0.866667';
  changed.financeEntries[1].saleAmount = '0.866667';
  changed.payments[0].amount = '13000.00';
  assert.equal(ledger.appendInitial(changed, NOW).reason, 'idempotency_payload_conflict');
  assert.equal(ledger.listEvents().length, 1);
});

test('pre-activation orders and whole-club pause fail closed', () => {
  const pre = base();
  pre.order.completedAt = '2026-11-30T23:59:59.000Z';
  assert.equal(validateInitial(pre, NOW).reason, 'pre_activation_or_invalid_activation');
  const paused = base();
  paused.wholeClubPaused = true;
  assert.equal(validateInitial(paused, NOW).reason, 'whole_club_pause_state_unverified');
  const unknownPause = base(); delete unknownPause.wholeClubPaused;
  assert.equal(validateInitial(unknownPause, NOW).reason, 'whole_club_pause_state_unverified');
});

test('incomplete fulfillment, unresolved product, and manual flow are excluded', () => {
  const pending = base(); pending.fulfillment.dispatchState = 'pending';
  assert.equal(validateInitial(pending, NOW).reason, 'order_not_fully_fulfilled');
  const noProduct = base(); noProduct.order.productId = '';
  assert.equal(validateInitial(noProduct, NOW).reason, 'unresolved_order_identity');
  const manual = base(); manual.order.automaticStore = false;
  assert.equal(validateInitial(manual, NOW).reason, 'unresolved_order_identity');
});

test('missing, duplicate, or mismatched customer payment is quarantined', () => {
  const missing = base(); missing.payments = [];
  assert.equal(validateInitial(missing, NOW).reason, 'payment_not_unique');
  const duplicate = base(); duplicate.payments.push({ ...duplicate.payments[0], transactionId: 'payment-002' });
  assert.equal(validateInitial(duplicate, NOW).reason, 'payment_not_unique');
  const mismatch = base(); mismatch.payments[0].amount = '11999.99';
  assert.equal(validateInitial(mismatch, NOW).reason, 'payment_mismatch');
});

test('ambiguous refund evidence and malformed finance snapshots are quarantined', () => {
  const refunded = base(); refunded.refundEvidence = { status: 'unknown', transactionIds: [] };
  assert.equal(validateInitial(refunded, NOW).reason, 'refund_evidence_ambiguous');
  const duplicateFinance = base(); duplicateFinance.financeEntries.push({ ...duplicateFinance.financeEntries[0], id: 'duplicate' });
  assert.equal(validateInitial(duplicateFinance, NOW).reason, 'finance_snapshot_not_unique');
});

test('USD supplier evidence requires immutable two-source same-batch FX provenance', () => {
  const missing = base(); missing.order.supplierCostFxSnapshot.sourceB.id = '';
  assert.equal(validateInitial(missing, NOW).reason, 'supplier_fx_provenance_invalid');
  const batchMismatch = base(); batchMismatch.order.supplierCostFxSnapshot.sourceB.batchId = 'other-batch';
  assert.equal(validateInitial(batchMismatch, NOW).reason, 'supplier_fx_provenance_invalid');
  const averageMismatch = base(); averageMismatch.order.supplierCostFxSnapshot.rateSypPerUsd = '15500.000000';
  assert.equal(validateInitial(averageMismatch, NOW).reason, 'supplier_fx_provenance_invalid');
  const sypLinkMismatch = base(); sypLinkMismatch.financeEntries[0].supplierCostFxSnapshotId = 'other-snapshot';
  assert.equal(validateInitial(sypLinkMismatch, NOW).reason, 'supplier_cost_snapshot_mismatch');
  const stale = base(); stale.order.supplierCostFxSnapshot.sourceA.fetchedAt = '2026-12-24T00:00:00.000Z';
  assert.equal(validateInitial(stale, NOW).reason, 'supplier_fx_provenance_invalid');
});

test('verified linked direct costs reduce profit and unverified costs are rejected', () => {
  const withCost = base();
  withCost.directCosts = [{
    orderId: 'order-001', transactionId: 'direct-cost-001',
    currency: 'SYP_NEW', amountSyp: '2500.00', verified: true,
  }];
  const result = validateInitial(withCost, NOW);
  assert.equal(result.event.signedProfitSyp, '7500');
  const unverified = base();
  unverified.directCosts = [{ ...withCost.directCosts[0], verified: false }];
  assert.equal(validateInitial(unverified, NOW).reason, 'direct_cost_evidence_invalid');
});

test('rolling tier projection uses signed verified events and five approved tiers', () => {
  const ledger = new AppendOnlyMembershipProfitLedger();
  ledger.appendInitial(base(), NOW);
  const tier = ledger.projectTier('customer-001', '2026-12-25T12:00:00.000Z', '2026-12-01T00:00:00.000Z');
  assert.deepEqual(tier, { valid: true, netProfitSyp: '10000', tierCode: 'silver' });
  assert.equal(Object.keys(ledger.listEvents()[0]).some(key => /points|reward|coupon|liability/i.test(key)), false);
  assert.equal(ledger.projectTier('customer-001', '2026-12-25T12:00:00.000Z', '2026-11-30T00:00:00.000Z').reason, 'activation_snapshot_mismatch');
  assert.throws(() => { ledger.listEvents()[0].signedProfitSyp = '1'; }, TypeError);
});


test('a verified loss is stored as a signed negative event, not clamped to zero', () => {
  const loss = base();
  loss.order.id = 'order-loss';
  loss.order.saleAmountSyp = '1000.00';
  loss.order.saleAmountUsd = '0.066667';
  loss.financeEntries[0].id = 'finance-syp-loss';
  loss.financeEntries[0].orderId = 'order-loss';
  loss.financeEntries[0].saleAmount = '1000.00';
  loss.financeEntries[1].id = 'finance-usd-loss';
  loss.financeEntries[1].orderId = 'order-loss';
  loss.financeEntries[1].saleAmount = '0.066667';
  loss.fulfillment.id = 'fulfillment-loss';
  loss.fulfillment.orderId = 'order-loss';
  loss.payments[0].transactionId = 'payment-loss';
  loss.payments[0].orderId = 'order-loss';
  loss.payments[0].amount = '1000.00';
  const ledger = new AppendOnlyMembershipProfitLedger();
  const result = ledger.appendInitial(loss, NOW);
  assert.equal(result.valid, true);
  assert.equal(result.event.signedProfitSyp, '-1000');
  assert.equal(ledger.projectTier('customer-001', '2026-12-25T12:00:00.000Z', '2026-12-01T00:00:00.000Z').tierCode, 'bronze');
});
