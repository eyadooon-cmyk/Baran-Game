import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../../prototypes/baran-club/sql/qualification-read-preview-test-only.sql", import.meta.url),
  "utf8"
);

test("legacy preview is explicitly retired and cannot classify orders", () => {
  assert.match(sql, /DEPRECATED/i);
  assert.match(sql, /Do not execute it for BARAN CLUB decisions/i);
  assert.match(sql, /select\s+'deprecated_use_store_only_preview'/i);
  assert.doesNotMatch(sql, /from public\.orders/i);
});

test("retirement points to the exact-source-ID store-only preview", () => {
  assert.match(sql, /qualification-store-only-preview-test-only\.sql/i);
  assert.match(sql, /supplier_cost_exchange_rate_snapshot/i);
  assert.match(sql, /both exact/i);
});
