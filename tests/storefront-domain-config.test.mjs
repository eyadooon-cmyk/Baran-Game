import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const robots = readFileSync(new URL("../robots.txt", import.meta.url), "utf8");
const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");

test("SEO discovery files use the active Cloudflare Pages origin", () => {
  assert.match(robots, /^Sitemap: https:\/\/baran-game\.pages\.dev\/sitemap\.xml$/m);
  assert.match(sitemap, /<loc>https:\/\/baran-game\.pages\.dev\//);
  assert.doesNotMatch(robots + sitemap, /eyadooon-cmyk\.github\.io\/Baran-Game/i);
});
