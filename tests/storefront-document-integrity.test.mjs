import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("storefront document does not contain duplicate HTML IDs", () => {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/gi)].map((match) => match[1]);
  const seen = new Set();
  const duplicates = new Set();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  assert.deepEqual([...duplicates], [], "duplicate IDs can route UI events and DOM updates to the wrong element");
});

test("every locally referenced JavaScript file exists", async () => {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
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
  const pattern = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let checked = 0;
  while ((match = pattern.exec(html))) {
    if (/application\/ld\+json|type=["']module/i.test(match[1])) continue;
    const code = match[2].trim();
    if (!code) continue;
    assert.doesNotThrow(() => new vm.Script(code, { filename: "index.html:inline-script" }));
    checked += 1;
  }
  assert.ok(checked > 0, "expected inline classic JavaScript blocks");
});


test("index.html does not load the same local script path more than once", () => {
  const paths = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1].split("?")[0])
    .filter((src) => src.startsWith("./"));
  const seen = new Set();
  const duplicates = new Set();
  for (const path of paths) {
    if (seen.has(path)) duplicates.add(path);
    seen.add(path);
  }
  assert.deepEqual([...duplicates], [], "duplicate script tags can initialize handlers and observers more than once");
});

test("all deferred admin JavaScript and CSS assets declared by the module loader exist", async () => {
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  const assets = [...loader.matchAll(/["']\.\/([^?"']+)(?:\?[^"']*)?["']/g)]
    .map((match) => match[1]);
  assert.ok(assets.length >= 20, "expected deferred admin styles and modules");
  const missing = [];
  for (const asset of assets) {
    try {
      await access(new URL("../" + asset, import.meta.url));
    } catch {
      missing.push(asset);
    }
  }
  assert.deepEqual(missing, [], "all deferred admin assets must exist before deployment");
});


test("all locally loaded storefront and deferred admin JavaScript files parse as classic scripts", async () => {
  const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
  const directPaths = [...html.matchAll(/<script\b([^>]*)\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .filter((match) => !/type=["']module/i.test(match[1]))
    .map((match) => match[2].split("?")[0])
    .filter((src) => src.startsWith("./"));
  const deferredPaths = [...loader.matchAll(/["']\.\/([^?"']+\.js)(?:\?[^"']*)?["']/g)]
    .map((match) => "./" + match[1]);
  const paths = [...new Set([...directPaths, ...deferredPaths])];
  assert.ok(paths.length >= 30, "expected storefront and deferred admin JavaScript assets");
  for (const path of paths) {
    const source = await readFile(new URL("../" + path.slice(2), import.meta.url), "utf8");
    assert.doesNotThrow(
      () => new vm.Script(source, { filename: path }),
      "JavaScript syntax error in " + path
    );
  }
});


test("index.html does not load duplicate local stylesheets and every local stylesheet exists", async () => {
  const paths = [...html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1].split("?")[0])
    .filter((href) => href.startsWith("./") && /\.css$/i.test(href));
  const seen = new Set();
  const duplicates = new Set();
  const missing = [];
  for (const path of paths) {
    if (seen.has(path)) duplicates.add(path);
    seen.add(path);
    try {
      await access(new URL("../" + path.slice(2), import.meta.url));
    } catch {
      missing.push(path);
    }
  }
  assert.deepEqual([...duplicates], [], "duplicate stylesheets add redundant requests and competing rules");
  assert.deepEqual(missing, [], "all local stylesheets in index.html must resolve");
});
