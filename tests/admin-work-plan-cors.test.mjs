import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../supabase/functions/baran-admin-work-plan/index.ts", import.meta.url),
  "utf8",
);

test("work-plan CORS allows production and only this project's single-label Pages previews", () => {
  assert.match(source, /function isAllowedOrigin\(origin: string\): boolean/);
  assert.match(source, /ALLOWED_ORIGINS\.has\(origin\)/);
  assert.ok(source.includes("/^https:\\/\\/[a-z0-9-]+\\.baran-game\\.pages\\.dev$/"), "only this project's single-label Pages previews are allowed");
  assert.match(source, /if \(isAllowedOrigin\(origin\)\) headers\["Access-Control-Allow-Origin"\] = origin/);
  assert.match(source, /if \(origin && !isAllowedOrigin\(origin\)\)/);
  assert.match(source, /if \(req\.method === "OPTIONS"\)[\s\S]*?corsHeaders\(origin\)/);
  assert.match(source, /const respond = \(body: unknown, status = 200, responseOrigin = origin\) => json\(body, status, responseOrigin\)/);
  assert.doesNotMatch(source.slice(source.indexOf("Deno.serve(")), /return json\(/, "all handler responses must carry the request origin's CORS headers");
});

test("work-plan preview origin policy rejects unrelated, nested, and insecure origins", () => {
  const previewOrigin = /^https:\/\/[a-z0-9-]+\.baran-game\.pages\.dev$/;
  assert.equal(previewOrigin.test("https://60437abc.baran-game.pages.dev"), true);
  assert.equal(previewOrigin.test("https://codex-admin-section-coverage.baran-game.pages.dev"), true);
  assert.equal(previewOrigin.test("https://evil.pages.dev"), false);
  assert.equal(previewOrigin.test("https://baran-game.pages.dev.evil.test"), false);
  assert.equal(previewOrigin.test("https://nested.preview.baran-game.pages.dev"), false);
  assert.equal(previewOrigin.test("http://preview.baran-game.pages.dev"), false);
});
