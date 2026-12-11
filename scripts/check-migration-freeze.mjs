#!/usr/bin/env node
/**
 * Fail closed when a PR changes Supabase migration files.
 * The current local migration history is not reconciled with production.
 * No database calls or writes are made by this guard.
 */
import { execFileSync } from "node:child_process";

const base = process.env.BARAN_MIGRATION_BASE_SHA || "";
if (!/^[a-f0-9]{40}$/i.test(base)) {
  console.error("::error::Cannot verify migration changes: the PR base commit SHA is missing or invalid.");
  process.exit(1);
}
let changed = "";
try {
  changed = execFileSync("git", ["diff", "--name-only", base + "...HEAD", "--", "supabase/migrations"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
} catch (error) {
  console.error("::error::Unable to compare migration files against the PR base commit.");
  console.error(String(error.stderr || error.message || error).slice(0, 1000));
  process.exit(1);
}
const paths = changed.split(/\r?\n/).map(path => path.trim()).filter(Boolean);
if (paths.length) {
  console.error("::error::Supabase migration changes are temporarily blocked until production/local migration history is reconciled.");
  for (const path of paths) console.error(" - " + path);
  console.error("See docs/engineering/MIGRATION_RECONCILIATION.md. Do not rename, delete, repair, or reapply existing migrations as a workaround.");
  process.exit(1);
}
console.log("Migration safety guard passed: this PR does not change Supabase migration files.");
