import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../supabase/functions/baran-admin/index.ts", import.meta.url), "utf8");

test("baran-admin CORS allows only this project's single-label Pages previews", () => {
  assert.ok(source.includes("function isAllowedOrigin(origin: string): boolean"));
  assert.ok(source.includes("ALLOWED_ORIGINS.has(origin)"));
  assert.ok(source.includes("if (origin && !isAllowedOrigin(origin))"));
  assert.match(source, /if \(req\.method === "OPTIONS"\)[\s\S]*?if \(origin && !isAllowedOrigin\(origin\)\) return respond\(\{ error: "Origin not allowed" \}, 403, origin\);/);
  assert.ok(source.includes("/^https:\\\/\\\/[a-z0-9-]+\\\.baran-game\\\.pages\\\.dev$/"));
  assert.ok(source.includes('if (isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;'));
});

test("preview origin policy does not allow unrelated Pages sites or nested domains", () => {
  const previewOrigin = /^https:\/\/[a-z0-9-]+\.baran-game\.pages\.dev$/;
  assert.equal(previewOrigin.test("https://55c2501f.baran-game.pages.dev"), true);
  assert.equal(previewOrigin.test("https://perf-customer-directory-page.baran-game.pages.dev"), true);
  assert.equal(previewOrigin.test("https://evil.pages.dev"), false);
  assert.equal(previewOrigin.test("https://baran-game.pages.dev.evil.test"), false);
  assert.equal(previewOrigin.test("https://nested.preview.baran-game.pages.dev"), false);
  assert.equal(previewOrigin.test("http://preview.baran-game.pages.dev"), false);
});
