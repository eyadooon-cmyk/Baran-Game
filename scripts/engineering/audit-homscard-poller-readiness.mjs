#!/usr/bin/env node
import fs from "node:fs";

const REQUIRED_POLL_COLUMNS = [
  "balance_poll_enabled",
  "balance_poll_lease_expires_at",
  "balance_poll_claim_token",
  "balance_poll_last_attempt_at"
];
const REQUIRED_POLL_FUNCTIONS = [
  "baran_homscard_balance_poll_claim",
  "baran_supplier_commit_balance_poll_success",
  "baran_supplier_record_balance_failure",
  "baran_verify_homscard_balance_signature"
];
const BASE_FUNCTIONS = [
  "baran_supplier_record_health_check",
  "baran_supplier_record_balance"
];

export function auditHomsCardPollerReadiness(inventory) {
  const tables = inventory?.tables ?? [];
  const functions = inventory?.functions ?? [];
  const config = tables.find(t => t.schema === "private" && t.name === "baran_supplier_api_configs");
  const events = tables.find(t => t.schema === "private" && t.name === "baran_supplier_events");
  const snapshots = tables.find(t => t.schema === "private" && t.name === "baran_supplier_balance_snapshots");
  const columns = new Set((config?.columns ?? []).map(c => c.name));
  const functionNames = new Set(functions.filter(f => f.schema === "public").map(f => f.name));
  const eventConstraint = (events?.constraints ?? []).find(c => c.name === "baran_supplier_events_event_type_check");
  const checks = [];

  const add = (id, status, detail) => checks.push({ id, status, detail });
  add("api_config_table", config ? "pass" : "block",
    config ? "private.baran_supplier_api_configs exists in supplied inventory." : "Required private API config table is absent.");
  add("balance_snapshots_table", snapshots ? "pass" : "block",
    snapshots ? "Existing balance snapshot table is present." : "Balance snapshot table is absent.");
  add("supplier_events_table", events ? "pass" : "block",
    events ? "Existing supplier event table is present." : "Supplier event table is absent.");

  const missingColumns = REQUIRED_POLL_COLUMNS.filter(name => !columns.has(name));
  add("poll_state_columns", missingColumns.length ? "block" : "pass",
    missingColumns.length ? "Missing additive poll-state columns: " + missingColumns.join(", ") :
      "All required poll-state columns are present.");

  const missingFunctions = REQUIRED_POLL_FUNCTIONS.filter(name => !functionNames.has(name));
  add("fenced_poll_functions", missingFunctions.length ? "block" : "pass",
    missingFunctions.length ? "Missing dedicated verifier/claim/success/failure functions: " + missingFunctions.join(", ") :
      "All dedicated poll functions are present.");

  const missingBase = BASE_FUNCTIONS.filter(name => !functionNames.has(name));
  add("existing_recording_rpcs", missingBase.length ? "block" : "pass",
    missingBase.length ? "Existing shared recording RPCs missing: " + missingBase.join(", ") :
      "Existing health and balance recording RPCs are present.");

  add("event_error_type", eventConstraint ? "review" : "block",
    eventConstraint ? "Named event constraint exists; inventory does not expose its expression, so confirm it allows event_type='error' against live catalog." :
      "Expected event-type constraint was not found.");

  add("replay_protection", "block",
    "Structural inventory cannot prove atomic one-time replay consumption, unique digest enforcement, expiry, or constant-time signature comparison.");
  add("service_role_acl", "review",
    "Inventory omits EXECUTE grants, function owners, SECURITY DEFINER settings, and RLS policies; verify live privileges separately.");
  add("cron_disabled", "review",
    "Inventory omits cron.job; verify no balance poll schedule is active before any activation.");
  add("purchase_freshness_guard", "review",
    "Inventory does not prove the live 10-minute purchase freshness and balance-sufficiency guards; preserve and independently re-check them.");

  const blocked = checks.filter(c => c.status === "block").length;
  const review = checks.filter(c => c.status === "review").length;
  return {
    report_type: "homscard_balance_poller_readiness",
    source: "sanitized structural schema inventory",
    safety: "read-only; no database connection, SQL execution, supplier request, or production mutation",
    checks,
    summary: {
      pass: checks.filter(c => c.status === "pass").length,
      review,
      block: blocked,
      migration_ready: blocked === 0 && review === 0,
      activation_ready: false
    },
    limitations: [
      "A structural inventory is not a bootstrap schema or migration generator.",
      "A passing report does not authorize applying migrations or enabling cron.",
      "Replay protection, privileges, cron state, and purchase guards require independent live verification."
    ]
  };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const input = arg("--input");
  const output = arg("--output");
  if (!input || !output) {
    console.error("Usage: node scripts/engineering/audit-homscard-poller-readiness.mjs --input inventory.json --output report.json");
    process.exitCode = 2;
  } else {
    const inventory = JSON.parse(fs.readFileSync(input, "utf8"));
    const report = auditHomsCardPollerReadiness(inventory);
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report.summary));
  }
}
