/**
 * BARAN CLUB membership-profit ledger prototype.
 * TEST/PROTOTYPE ONLY: in-memory append-only reference model. No Supabase,
 * production writes, activation, points awards, or refund/correction workflow.
 * Monetary values are exact decimal strings with up to 6 fractional digits.
 */
'use strict';
const { TIERS } = require('./tier-policy');
const SCALE = 6;
const FACTOR = 10n ** BigInt(SCALE);
const MAX_DATE_SKEW_MS = 5 * 60 * 1000;

function parseSyp(value) {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d{1,6})?$/.test(value)) return null;
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const parts = unsigned.split('.');
  const units = BigInt(parts[0]) * FACTOR + BigInt(((parts[1] || '') + '0'.repeat(SCALE)).slice(0, SCALE));
  return negative ? -units : units;
}
function formatSyp(units) {
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const whole = absolute / FACTOR;
  const fraction = (absolute % FACTOR).toString().padStart(SCALE, '0').replace(/0+$/, '');
  return (negative ? '-' : '') + whole.toString() + (fraction ? '.' + fraction : '');
}
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}
function validDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function sameAmount(a, b) {
  const left = parseSyp(a), right = parseSyp(b);
  return left !== null && right !== null && left === right;
}
function validUsdFx(order, fulfillment, financeUsd, nowMs) {
  const fx = order.supplierCostFxSnapshot;
  if (!fx || typeof fx !== 'object' || typeof fx.snapshotId !== 'string' || !fx.snapshotId.trim() || typeof fx.rateSypPerUsd !== 'string' ||
      parseSyp(fx.rateSypPerUsd) === null || parseSyp(fx.rateSypPerUsd) <= 0n ||
      !validDate(fx.capturedAt) || !validDate(order.createdAt)) return false;
  const captured = Date.parse(fx.capturedAt), created = Date.parse(order.createdAt);
  if (captured < created - 8 * 60 * 60 * 1000 || captured > created + MAX_DATE_SKEW_MS ||
      captured > nowMs + MAX_DATE_SKEW_MS) return false;
  if (fulfillment.orderFxSnapshotId !== fx.snapshotId ||
      !sameAmount(financeUsd.supplierCostAmount, fulfillment.supplierCostAmount)) return false;
  const a = fx.sourceA, b = fx.sourceB;
  if (!a || !b || !a.id || !b.id || a.id === b.id || !a.batchId || a.batchId !== b.batchId ||
      !['Liraty', 'LiraScope'].includes(a.provider) || !['Liraty', 'LiraScope'].includes(b.provider) ||
      a.provider === b.provider || a.currency !== 'USD' || b.currency !== 'USD' ||
      a.market !== 'Damascus' || b.market !== 'Damascus' ||
      !validDate(a.fetchedAt) || !validDate(b.fetchedAt) ||
      !validDate(a.sourceUpdatedAt) || !validDate(b.sourceUpdatedAt)) return false;
  for (const source of [a, b]) {
    const fetched = Date.parse(source.fetchedAt), updated = Date.parse(source.sourceUpdatedAt);
    if (fetched > captured + MAX_DATE_SKEW_MS || captured - fetched > 8 * 60 * 60 * 1000 ||
        updated > captured + MAX_DATE_SKEW_MS || captured - updated > 24 * 60 * 60 * 1000) return false;
  }
  const rateA = parseSyp(a.rateSypPerUsd), rateB = parseSyp(b.rateSypPerUsd);
  if (rateA === null || rateB === null || rateA <= 0n || rateB <= 0n) return false;
  const high = rateA > rateB ? rateA : rateB, low = rateA > rateB ? rateB : rateA;
  const capturedRate = parseSyp(fx.rateSypPerUsd);
  const averageTwice = rateA + rateB;
  const averageMismatchTwice = capturedRate * 2n - averageTwice;
  return (high - low) * 100n <= low * 2n &&
    (averageMismatchTwice >= -1n && averageMismatchTwice <= 1n);
}

function validateInitial(input, now = new Date()) {
  const fail = reason => ({ valid: false, reason });
  if (!input || typeof input !== 'object' || !(now instanceof Date) || !Number.isFinite(now.getTime())) return fail('invalid_input');
  const { order, fulfillment, financeEntries, payments, refundEvidence } = input;
  if (!order || !fulfillment || !Array.isArray(financeEntries) || !Array.isArray(payments) || !refundEvidence) return fail('missing_evidence');
  if (typeof input.policyVersion !== 'string' || !input.policyVersion.trim() ||
      typeof order.id !== 'string' || !order.id.trim() || typeof order.customerId !== 'string' ||
      !order.customerId.trim() || typeof order.productId !== 'string' || !order.productId.trim() ||
      order.automaticStore !== true) return fail('unresolved_order_identity');
  if (!validDate(input.activatedAt) || !validDate(order.createdAt) || !validDate(order.completedAt) ||
      Date.parse(order.completedAt) < Date.parse(input.activatedAt) ||
      Date.parse(order.completedAt) > now.getTime() + MAX_DATE_SKEW_MS ||
      Date.parse(order.createdAt) > Date.parse(order.completedAt)) return fail('pre_activation_or_invalid_activation');
  if (input.wholeClubPaused !== false) return fail('whole_club_pause_state_unverified');
  if (order.status !== 'completed' || fulfillment.dispatchState !== 'succeeded' ||
      fulfillment.orderId !== order.id || !fulfillment.id) return fail('order_not_fully_fulfilled');

  const sypRows = financeEntries.filter(row => row && row.kind === 'sale' && row.currency === 'SYP_NEW' && row.orderId === order.id);
  const usdRows = financeEntries.filter(row => row && row.kind === 'sale' && row.currency === 'USD' && row.orderId === order.id);
  if (sypRows.length !== 1 || usdRows.length !== 1 || financeEntries.length !== 2 ||
      typeof sypRows[0]?.id !== 'string' || typeof usdRows[0]?.id !== 'string') return fail('finance_snapshot_not_unique');
  const financeSyp = sypRows[0], financeUsd = usdRows[0];
  if (!sameAmount(financeSyp.saleAmount, order.saleAmountSyp) ||
      !sameAmount(financeUsd.saleAmount, order.saleAmountUsd) ||
      parseSyp(financeSyp.saleAmount) === null || parseSyp(financeSyp.supplierCostAmount) === null ||
      parseSyp(financeUsd.saleAmount) === null || parseSyp(financeUsd.supplierCostAmount) === null ||
      parseSyp(financeSyp.supplierCostAmount) <= 0n || parseSyp(financeUsd.supplierCostAmount) <= 0n) return fail('finance_snapshot_mismatch');

  if (payments.length !== 1) return fail('payment_not_unique');
  const payment = payments[0];
  if (payment.orderId !== order.id || payment.customerId !== order.customerId ||
      payment.currency !== 'SYP_NEW' || !sameAmount(payment.amount, financeSyp.saleAmount) ||
      payment.status !== 'settled' || !payment.transactionId) return fail('payment_mismatch');
  if (refundEvidence.status !== 'not_required' || !Array.isArray(refundEvidence.transactionIds) ||
      refundEvidence.transactionIds.length !== 0) return fail('refund_evidence_ambiguous');

  if (!order.supplierCostFxSnapshot ||
      !sameAmount(fulfillment.supplierCostSypSnapshot, financeSyp.supplierCostAmount) ||
      fulfillment.supplierCostSypFxSnapshotId !== order.supplierCostFxSnapshot.snapshotId ||
      financeSyp.supplierCostFxSnapshotId !== order.supplierCostFxSnapshot.snapshotId ||
      fulfillment.supplierCostCurrency !== 'USD' ||
      !sameAmount(fulfillment.supplierCostAmount, financeUsd.supplierCostAmount)) return fail('supplier_cost_snapshot_mismatch');
  if (!validUsdFx(order, fulfillment, financeUsd, now.getTime())) return fail('supplier_fx_provenance_invalid');

  if (!Array.isArray(input.directCosts)) return fail('direct_cost_evidence_missing');
  let directCostUnits = 0n;
  for (const cost of input.directCosts) {
    const amount = cost && parseSyp(cost.amountSyp);
    if (!cost || cost.orderId !== order.id || cost.currency !== 'SYP_NEW' ||
        cost.verified !== true || !cost.transactionId || amount === null || amount < 0n) return fail('direct_cost_evidence_invalid');
    directCostUnits += amount;
  }
  const saleUnits = parseSyp(financeSyp.saleAmount);
  const supplierCostUnits = parseSyp(financeSyp.supplierCostAmount);
  const profitUnits = saleUnits - supplierCostUnits - directCostUnits;
  return {
    valid: true,
    event: {
      eventId: 'membership-profit:' + order.id + ':' + input.policyVersion,
      idempotencyKey: 'initial:' + order.id + ':' + input.policyVersion,
      orderId: order.id, customerId: order.customerId, eventKind: 'initial_realization',
      policyVersion: input.policyVersion, evidenceDigest: stableStringify(input), signedProfitSyp: formatSyp(profitUnits),
      saleSyp: formatSyp(saleUnits), supplierCostSyp: formatSyp(supplierCostUnits),
      directCostsSyp: formatSyp(directCostUnits), paymentTransactionId: payment.transactionId,
      fulfillmentId: fulfillment.id, productId: order.productId, settledAt: order.completedAt,
      activatedAt: input.activatedAt,
      evidenceRefs: {
        financeSypEntryId: financeSyp.id, financeUsdEntryId: financeUsd.id,
        paymentTransactionId: payment.transactionId, fulfillmentId: fulfillment.id,
        fxSnapshotId: order.supplierCostFxSnapshot.snapshotId,
        fxSourceAId: order.supplierCostFxSnapshot.sourceA.id,
        fxSourceBId: order.supplierCostFxSnapshot.sourceB.id,
        directCostTransactionIds: input.directCosts.map(cost => cost.transactionId).sort(),
      },
    },
  };
}

class AppendOnlyMembershipProfitLedger {
  #events = new Map();
  #orders = new Map();

  appendInitial(input, now = new Date()) {
    const checked = validateInitial(input, now);
    if (!checked.valid) return checked;
    const event = checked.event, payload = stableStringify(event);
    const existing = this.#events.get(event.idempotencyKey);
    if (existing) {
      if (existing.payload !== payload) return { valid: false, reason: 'idempotency_payload_conflict' };
      return { valid: true, replayed: true, event: existing.event };
    }
    const orderKey = event.orderId + ':' + event.policyVersion;
    if (this.#orders.has(orderKey)) return { valid: false, reason: 'duplicate_initial_event' };
    const immutable = Object.freeze({ ...event, evidenceRefs: Object.freeze({ ...event.evidenceRefs,
      directCostTransactionIds: Object.freeze([...event.evidenceRefs.directCostTransactionIds]) }) });
    this.#events.set(event.idempotencyKey, { payload, event: immutable });
    this.#orders.set(orderKey, event.idempotencyKey);
    return { valid: true, replayed: false, event: immutable };
  }

  listEvents() { return Array.from(this.#events.values(), entry => entry.event); }

  projectTier(customerId, asOf, activatedAt) {
    if (typeof customerId !== 'string' || !validDate(asOf) || !validDate(activatedAt)) return { valid: false, reason: 'invalid_projection_input' };
    const end = Date.parse(asOf), activation = Date.parse(activatedAt);
    const start = Math.max(end - 365 * 24 * 60 * 60 * 1000, activation);
    let total = 0n;
    for (const event of this.listEvents()) {
      if (event.customerId !== customerId) continue;
      if (Date.parse(event.activatedAt) !== activation) return { valid: false, reason: 'activation_snapshot_mismatch' };
      const at = Date.parse(event.settledAt);
      if (at < start || at > end || at < activation) continue;
      total += parseSyp(event.signedProfitSyp);
    }
    const tier = [...TIERS].reverse().find(item => total >= BigInt(item.thresholdProfitSyp) * FACTOR) || TIERS[0];
    return { valid: true, netProfitSyp: formatSyp(total), tierCode: tier.code };
  }
}
module.exports = { AppendOnlyMembershipProfitLedger, validateInitial, parseSyp, formatSyp };
