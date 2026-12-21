/**
 * Validate a recent, complete HomsCard catalog snapshot for storefront display only.
 * Every cache row must belong to the same successful sync interval and match its SKU.
 */
export function inspectRecentCompleteHomsCardSnapshot({
  run,
  rows = [],
  now = Date.now(),
  maxAgeMs = 35 * 60 * 1000,
} = {}) {
  const expectedCount = Number(run?.product_count);
  const startedAt = Date.parse(String(run?.started_at ?? ""));
  const completedAt = Date.parse(String(run?.completed_at ?? ""));
  const ageMs = now - completedAt;
  const result = (valid, reason, actualCount = Array.isArray(rows) ? rows.length : 0) => ({
    valid, reason, ageMs: Number.isFinite(ageMs) ? ageMs : null, expectedCount, actualCount,
  });
  if (run?.status !== "success") return result(false, "run_not_successful");
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > 10000) return result(false, "invalid_product_count");
  if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt) || startedAt > completedAt) return result(false, "invalid_run_window");
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > maxAgeMs) return result(false, "snapshot_expired");
  if (!Array.isArray(rows) || rows.length !== expectedCount) return result(false, "incomplete_row_count");
  const seen = new Set();
  for (const row of rows) {
    const sku = String(row?.product_id ?? "");
    const data = row?.product_data;
    const seenAt = Date.parse(String(row?.last_seen_at ?? ""));
    if (row?.is_present !== true || !/^\\d{1,10}$/.test(sku) || seen.has(sku)) return result(false, "invalid_or_duplicate_row");
    if (!Number.isFinite(seenAt) || seenAt < startedAt || seenAt > completedAt) return result(false, "row_outside_sync_window");
    if (!data || typeof data !== "object" || Array.isArray(data) || String(data.id ?? "") !== sku ||
        typeof data.name !== "string" || !data.name.trim() || !Number.isFinite(Number(data.price)) || Number(data.price) < 0) {
      return result(false, "invalid_cached_product");
    }
    seen.add(sku);
  }
  return result(true, null);
}
