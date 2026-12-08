import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../supabase/functions/baran-admin-safe-actions/index.ts", import.meta.url),
  "utf8",
);

test("safe admin actions allow production and project-owned Cloudflare Pages preview origins", () => {
  assert.ok(source.includes('"https://baran-game.pages.dev"'));
  assert.ok(source.includes('"https://eyadooon-cmyk.github.io"'));
  assert.ok(source.includes("function isAllowedOrigin(origin:string):boolean"));
  assert.ok(source.includes("/^https:\\/\\/[a-z0-9-]+\\.baran-game\\.pages\\.dev$/"));
  assert.ok(source.includes('const responseOrigin=isAllowedOrigin(origin)?origin:""'));
  assert.ok(source.includes("headers:corsHeaders(responseOrigin)"));
});

test("safe admin actions do not allow unrelated Pages domains or broad wildcard CORS", () => {
  const previewOrigin = /^https:\/\/[a-z0-9-]+\.baran-game\.pages\.dev$/;
  assert.equal(previewOrigin.test("https://feature-preview.baran-game.pages.dev"), true);
  assert.equal(previewOrigin.test("https://baran-game.pages.dev.evil.test"), false);
  assert.equal(previewOrigin.test("https://evil.pages.dev"), false);
  assert.equal(previewOrigin.test("https://nested.preview.baran-game.pages.dev"), false);
  assert.doesNotMatch(source, /Access-Control-Allow-Origin["']?\s*:\s*["']\*["']/);
});
