import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../baran-performance-mobile.css", import.meta.url), "utf8");

test("storefront first-render hints are present without changing commerce flows", () => {
  assert.match(html, /rel="preload" as="script"[^>]+supabase-js/);
  assert.match(html, /rel="preconnect" href="https:\/\/images\.unsplash\.com"/);
  assert.match(html, /baran-performance-mobile\.css/);
  const images = [...html.matchAll(/<img\\b[^>]*>/g)].map(([tag]) => tag);\n  assert.ok(images.length > 0);\n  for (const tag of images) {\n    assert.match(tag, /decoding="async"/);\n    if (/loading="lazy"/.test(tag)) assert.match(tag, /fetchpriority="low"/);\n  }
  assert.ok(html.includes('<script defer src="./baran-homscard-player-name-check.js'));
  assert.ok(html.includes('<script defer src="./baran-homscard-instant-apps-20261127-v3.js'));
  assert.match(css, /header:before\s*\{\s*animation:\s*none/);
  assert.match(css, /header \.logo\s*\{\s*animation:\s*none/);
});
