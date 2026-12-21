import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/baran-homscard-catalog-sync/index.ts", import.meta.url), "utf8");
const connectorSource = readFileSync(new URL("../supabase/functions/baran-homscard-connector/index.ts", import.meta.url), "utf8");

test("HomsCard catalog sync allows only production and the current full-import preview origin", () => {
  assert.match(source, /const ALLOWED_ORIGINS = new Set\(\[/);
  assert.match(source, /"https:\/\/baran-game\.pages\.dev"/);
  assert.match(source, /"https:\/\/feat-homscard-full-catalog-i\.baran-game\.pages\.dev"/);
  assert.match(source, /origin && !ALLOWED_ORIGINS\.has\(origin\)/);
});

test("HomsCard catalog sync reflects the requesting allowed origin in CORS responses", () => {
  assert.match(source, /const responseOrigin = origin && ALLOWED_ORIGINS\.has\(origin\) \? origin : allowedOrigin/);
  assert.match(source, /"Access-Control-Allow-Origin": responseOrigin/);
});

test("HomsCard connector allowlist includes the current full-import preview origin", () => {
  assert.match(connectorSource, /"https:\/\/feat-homscard-full-catalog-i\.baran-game\.pages\.dev"/);
  assert.match(connectorSource, /ALLOWED_ORIGINS\.has\(originHeader\)/);
});
