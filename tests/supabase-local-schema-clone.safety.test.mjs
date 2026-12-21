import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(
  new URL("../.github/workflows/supabase-local-schema-clone.yml", import.meta.url),
  "utf8",
);

test("production connection is used only for schema-only export", () => {
  assert.match(
    workflow,
    /supabase db dump \\\n\s+--remote="\$SUPABASE_PRODUCTION_DB_URL"/,
    "production URL must be passed to schema dump",
  );
  assert.doesNotMatch(workflow, /supabase\s+(db\s+push|migration\s+up|functions\s+deploy|secrets\s+set)/i);
  assert.doesNotMatch(workflow, /psql[^\n]*(SUPABASE_PRODUCTION_DB_URL|SUPABASE_DB_URL)/i);
  assert.doesNotMatch(workflow, /curl[^\n]*(SUPABASE_PRODUCTION_DB_URL|SUPABASE_DB_URL)/i);
  assert.doesNotMatch(workflow, /^\\s+--data-only(?:\\s|$)|^\\s+--use-copy(?:\\s|$)/im);
});

test("schema snapshot is never uploaded or committed as an artifact", () => {
  assert.doesNotMatch(workflow, /actions\/upload-artifact/i);
  assert.doesNotMatch(workflow, /git\s+add\s+.*(schema\.sql|inventory\.json)/i);
  assert.match(workflow, /- name: Remove schema and stop disposable stack\n\s+if: always\(\)/);
  assert.match(workflow, /rm -rf "\$RUNNER_TEMP\/baran-supabase-clone"/);
  assert.match(workflow, /rm -f "\$RUNNER_TEMP\/baran-supabase-local\.env"/);
});
