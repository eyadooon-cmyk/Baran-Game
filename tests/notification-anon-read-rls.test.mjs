import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261206143000_anon_notification_select_rls_safe.sql", import.meta.url), "utf8");

test("anonymous notification reads require RLS and do not add an anon row policy", () => {
  assert.match(migration, /c\.relrowsecurity\s*=\s*true/i);
  assert.match(migration, /RAISE EXCEPTION/i);
  assert.match(migration, /GRANT SELECT ON TABLE public\.baran_notifications TO anon/i);
  assert.doesNotMatch(migration, /CREATE\s+POLICY[\s\S]*?TO\s+anon/i);
});

test("migration leaves authenticated recipient-scoped policies untouched", () => {
  assert.doesNotMatch(migration, /DROP\s+POLICY|ALTER\s+POLICY|CREATE\s+POLICY/i);
  assert.doesNotMatch(migration, /GRANT\s+(INSERT|UPDATE|DELETE|ALL)/i);
});
