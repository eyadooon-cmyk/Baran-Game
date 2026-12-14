import test from "node:test";
import assert from "node:assert/strict";
import { auditHomsCardPollerReadiness } from "../../scripts/engineering/audit-homscard-poller-readiness.mjs";

const base = {
  tables: [
    { schema: "private", name: "baran_supplier_api_configs", columns: [{name:"supplier_id"}], constraints: [] },
    { schema: "private", name: "baran_supplier_events", columns: [], constraints: [{name:"baran_supplier_events_event_type_check",kind:"check"}] },
    { schema: "private", name: "baran_supplier_balance_snapshots", columns: [], constraints: [] }
  ],
  functions: [
    {schema:"public",name:"baran_supplier_record_health_check",argument_count:4},
    {schema:"public",name:"baran_supplier_record_balance",argument_count:4}
  ]
};

test("blocks migration and activation when poll state and fenced functions are absent", () => {
  const report = auditHomsCardPollerReadiness(base);
  assert.equal(report.summary.migration_ready, false);
  assert.equal(report.summary.activation_ready, false);
  assert.ok(report.checks.find(c=>c.id==="poll_state_columns").status==="block");
  assert.ok(report.checks.find(c=>c.id==="fenced_poll_functions").status==="block");
  assert.ok(report.checks.find(c=>c.id==="replay_protection").status==="block");
});

test("does not claim activation readiness even if structural prerequisites appear", () => {
  const complete = structuredClone(base);
  complete.tables[0].columns.push(
    ...["balance_poll_enabled","balance_poll_lease_expires_at","balance_poll_claim_token","balance_poll_last_attempt_at"].map(name => ({name}))
  );
  for (const name of ["baran_homscard_balance_poll_claim","baran_supplier_commit_balance_poll_success","baran_supplier_record_balance_failure","baran_verify_homscard_balance_signature"]) {
    complete.functions.push({schema:"public",name,argument_count:1});
  }
  const report = auditHomsCardPollerReadiness(complete);
  assert.equal(report.summary.activation_ready, false);
  assert.equal(report.checks.find(c=>c.id==="replay_protection").status,"block");
  assert.equal(report.checks.find(c=>c.id==="service_role_acl").status,"review");
});

test("reports absent base tables as blockers", () => {
  const report = auditHomsCardPollerReadiness({tables:[],functions:[]});
  assert.equal(report.checks.find(c=>c.id==="api_config_table").status,"block");
  assert.equal(report.checks.find(c=>c.id==="balance_snapshots_table").status,"block");
});

test("readiness scanner uses the exact lease column declared by the poll migration", async () => {
  const { readFile } = await import("node:fs/promises");
  const migration = await readFile(new URL("../../supabase/migration-recovery/candidates/20261213210000_homscard_balance_poll_fenced_contract.sql", import.meta.url), "utf8");
  assert.match(migration, /add column if not exists balance_poll_lease_expires_at timestamptz/i);
  assert.doesNotMatch(migration, /add column if not exists balance_poll_lease_until\b/i);
  const complete = structuredClone(base);
  complete.tables[0].columns.push(
    ...["balance_poll_enabled","balance_poll_lease_expires_at","balance_poll_claim_token","balance_poll_last_attempt_at"].map(name => ({name}))
  );
  for (const name of ["baran_homscard_balance_poll_claim","baran_supplier_commit_balance_poll_success","baran_supplier_record_balance_failure","baran_verify_homscard_balance_signature"]) {
    complete.functions.push({schema:"public",name,argument_count:1});
  }
  const report = auditHomsCardPollerReadiness(complete);
  assert.equal(report.checks.find(c=>c.id==="poll_state_columns").status,"pass");
});
