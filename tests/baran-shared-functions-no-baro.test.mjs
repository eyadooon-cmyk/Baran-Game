import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sharedFunctions = [
  ["admin assistant", "../supabase/functions/baran-admin-assistant/index.ts"],
  ["admin offline", "../supabase/functions/baran-admin-offline/index.ts"],
  ["finance report", "../supabase/functions/baran-finance-report/index.ts"],
].map(([name, path]) => ({
  name,
  source: readFileSync(new URL(path, import.meta.url), "utf8"),
}));

test("shared production Edge Functions have no BARO manual table or RPC dependencies", () => {
  for (const { name, source } of sharedFunctions) {
    assert.doesNotMatch(
      source,
      /leo_manual_|baro_manual_|baran-baro-manual|baro-ai-admin|baro-ai\b/i,
      `${name} must not depend on retired BARO endpoints or schema`,
    );
  }
});

test("shared admin and finance capabilities remain present after BARO decoupling", () => {
  const adminAssistant = sharedFunctions.find(item => item.name === "admin assistant").source;
  const adminOffline = sharedFunctions.find(item => item.name === "admin offline").source;
  const financeReport = sharedFunctions.find(item => item.name === "finance report").source;

  assert.match(adminAssistant, /orders/);
  assert.match(adminOffline, /orders/);
  assert.match(financeReport, /wallet_transactions|admin_treasury_entries|finance/i);
});
