import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/baran-product-assistant/index.ts", import.meta.url), "utf8");

test("product assistant uses the defined JSON response helper for every HTTP response", () => {
  assert.match(source, /function json\(body: unknown, status = 200, origin = ""\)/);
  assert.match(source, /const reply = \(body: unknown, status = 200\) => json\(body, status, origin\)/);
  assert.doesNotMatch(source, /\\brespond\\s*\\(/);
  assert.doesNotMatch(source, /req\\.(?:respond|reply)\\s*\\(/);
  assert.match(source, /return reply\(\{ error: "Origin not allowed" \}, 403\)/);
  assert.match(source, /return reply\(\{ error: "Method not allowed" \}, 405\)/);
});

test("product assistant parses JSON using the standard Request.json API and handles malformed bodies", () => {
  assert.match(source, /const parsed: unknown = await req\.json\(\)/);
  assert.match(source, /if \(!parsed \|\| typeof parsed !== "object" \|\| Array\.isArray\(parsed\)\)/);
  assert.match(source, /body = parsed as \{ command\?: string \}/);
  assert.match(source, /catch \{ return reply\(\{ error: "Invalid JSON" \}, 400\); \}/);
});

test("product assistant authenticates and verifies administrator access before reading the command", () => {
  const auth = source.indexOf("auth.getUser(token)");
  const admin = source.indexOf('admin.rpc("admin_is_user"');
  const body = source.indexOf("await req.json()");
  assert.ok(auth >= 0 && admin > auth && body > admin);
  assert.match(source, /if \(isAdmin !== true\) return reply\(\{ error: "Administrator access required" \}, 403\)/);
});

test("product assistant only returns inactive unpriced previews and never creates products or orders", () => {
  assert.match(source, /is_active: false, price_usd: null, price_syp: null/);
  assert.match(source, /prices: "empty"/);
  assert.doesNotMatch(source, /\.from\(["']products["']\)\s*\.insert/);
  assert.doesNotMatch(source, /create_order|homscard_.*create_order|\/order\.php/i);
});

test("product assistant remains internal-rule based without external AI calls", () => {
  assert.match(source, /engine: "internal-rules-v1"/);
  assert.match(source, /model: "baran-internal-rules-v1"/);
  assert.doesNotMatch(source, /api\.openai\.com|OPENAI_API_KEY/);
});
