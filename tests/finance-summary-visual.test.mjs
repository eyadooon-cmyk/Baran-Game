import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const visual = read("../finance-summary-redesign.js");
const loader = read("../baran-admin-module-loader.js");
const styles = read("../finance-center-redesign.css");

test("general finance visual module wraps the existing renderer without changing its data", () => {
  assert.match(visual, /window\.renderFinance/);
  assert.match(visual, /original\.apply\(this, args\)/);
  assert.match(visual, /finance-ledger-card/);
  assert.match(visual, /finance-period-grid/);
  assert.match(visual, /finance-ledger-caution/);
  assert.doesNotMatch(visual, /\bfetch\s*\(|\bsupabase\s*\.\s*(?:from|insert|update|delete)\s*\(/);
});

test("finance visual module loads after the existing finance renderers", () => {
  const pricingIndex = loader.indexOf("./finance-pricing.js");
  const visualIndex = loader.indexOf("./finance-summary-redesign.js");
  const operationsIndex = loader.indexOf("./admin-operations.js");
  assert.ok(pricingIndex >= 0 && visualIndex > pricingIndex && operationsIndex > visualIndex);
  assert.match(loader, /finance-center-redesign\.css\?v=20261225-ledger-visual-v1/);
});

test("finance ledger layout stays readable on mobile and distinguishes net results", () => {
  assert.match(visual, /finance-net-hero/);
  assert.match(visual, /finance-period-grid/);
  assert.match(visual, /finance-ledger-caution/);
  assert.match(visual, /baran-finance-visual-styles/);
  assert.match(visual, /@media\(max-width:760px\)/);
  assert.match(visual, /@media\(max-width:420px\)/);
});
