import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("storefront document does not contain duplicate HTML IDs", () => {
  const ids = [...html.matchAll(/\\bid=["']([^"']+)["']/gi)].map((match) => match[1]);
  const seen = new Set();
  const duplicates = new Set();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  assert.deepEqual([...duplicates], [], "duplicate IDs can route UI events and DOM updates to the wrong element");
});

test("every locally referenced JavaScript file exists", async () => {
  const scripts = [...html.matchAll(/<script\\b[^>]*\\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1].split("?")[0])
    .filter((src) => src.startsWith("./"));
  assert.ok(scripts.length > 0, "expected local JavaScript assets");
  const missing = [];
  for (const src of scripts) {
    try {
      await access(new URL("../" + src.slice(2), import.meta.url));
    } catch {
      missing.push(src);
    }
  }
  assert.deepEqual(missing, [], "all local JavaScript references in index.html must resolve");
});

test("each inline classic JavaScript block parses independently", () => {
  const vm = await import("node:vm");
  const pattern = /<script(?![^>]*\\bsrc=)([^>]*)>([\\s\\S]*?)<\\/script>/gi;
  let match;
  let checked = 0;
  while ((match = pattern.exec(html))) {
    if (/application\\/ld\\+json|type=["']module/i.test(match[1])) continue;
    const code = match[2].trim();
    if (!code) continue;
    assert.doesNotThrow(() => new vm.Script(code, { filename: "index.html:inline-script" }));
    checked += 1;
  }
  assert.ok(checked > 0, "expected inline classic JavaScript blocks");
});
