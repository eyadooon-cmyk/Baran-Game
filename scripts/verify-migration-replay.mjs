import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Client } = require(process.env.PG_MODULE_PATH || "pg");
const databaseUrl = process.env.DB_URL;
if (!databaseUrl) throw new Error("DB_URL is required for the isolated replay verifier");

const manifest = JSON.parse(await readFile(
  new URL("../supabase/migration-recovery/manifest.json", import.meta.url),
  "utf8",
));
assert.equal(manifest.status, "read_only_recovery_snapshot_not_deployable");
assert.equal(manifest.migration_count, 283);

const client = new Client({
  connectionString: databaseUrl,
  ssl: false,
  connectionTimeoutMillis: 15000,
});
await client.connect();
try {
  const applied = await client.query(
    "select version, name, array_to_string(statements, E'\\n') as sql from supabase_migrations.schema_migrations order by version",
  );
  assert.equal(applied.rows.length, manifest.entries.length, "applied migration count");
  for (let i = 0; i < manifest.entries.length; i++) {
    const expected = manifest.entries[i];
    const actual = applied.rows[i];
    assert.equal(actual.version, expected.version, expected.file + " version");
    assert.equal(actual.name, expected.name, expected.file + " name");
    const digest = createHash("sha256").update(actual.sql, "utf8").digest("hex");
    assert.equal(digest, expected.sha256, expected.file + " executed SQL SHA-256");
  }

  const cronSetting = await client.query("show cron.launch_active_jobs");
  assert.equal(String(cronSetting.rows[0].cron_launch_active_jobs ?? Object.values(cronSetting.rows[0])[0]), "off",
    "pg_cron must remain disabled during rehearsal");

  const cronRuns = await client.query("select count(*)::int as count from cron.job_run_details");
  assert.equal(cronRuns.rows[0].count, 0, "no scheduled jobs may execute during replay");

  const httpTable = await client.query("select to_regclass('net._http_response') as table_name");
  if (httpTable.rows[0].table_name) {
    const httpResponses = await client.query("select count(*)::int as count from net._http_response");
    assert.equal(httpResponses.rows[0].count, 0, "no pg_net HTTP requests may be sent during replay");
  }

  console.log(JSON.stringify({
    success: true,
    replayed_migrations: applied.rows.length,
    sql_bodies_hash_matched: applied.rows.length,
    cron_launch_active_jobs: "off",
    cron_job_runs: cronRuns.rows[0].count,
    pg_net_http_responses: 0,
    environment: "isolated-local-supabase",
  }));
} finally {
  await client.end();
}
