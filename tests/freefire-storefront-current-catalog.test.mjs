import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const featured = await readFile(new URL("../baran-home-featured-cards.js", import.meta.url), "utf8");
const instantApps = await readFile(new URL("../baran-homscard-instant-apps-20261127-v3.js", import.meta.url), "utf8");

test("Free Fire storefront cache-busts the full current catalog client", () => {
  assert.match(index, /baran-homscard-instant-apps-20261127-v3\.js\?v=20261222-freefire-scope-render-v3/);
  assert.match(instantApps, /catalogScopeForCategory/);
  assert.match(instantApps, /category!==\"Free Fire\"/);
  assert.match(instantApps, /isApprovedFixedFreeFire/);
  assert.match(instantApps, /String\(p\.game_scope\|\|""\)\.toLowerCase\(\)==="freefire"/);
  assert.match(instantApps, /sortFreeFireProducts\(visibleProducts\)/);
  assert.match(index, /id===\\"freeFireStore\\"&&typeof window\\.loadBaranInstantApps===\\"function\\"\\)window\\.loadBaranInstantApps\\(true\\)/);
});

test("home featured Free Fire cards use current HomsCard gem quantities", () => {
  assert.match(featured, /scope:\"freefire\",amount:530,game:\"FreeFire\"/);
  assert.match(featured, /scope:\"freefire\",amount:2200,game:\"FreeFire\"/);
  assert.doesNotMatch(featured, /scope:\"freefire\",amount:(583|2420),/);
  assert.match(index, /baran-home-featured-cards\.js\?v=20261222-freefire-current-gems-v2/);
  assert.match(featured, /const product=exact;/);
  assert.doesNotMatch(featured, /remaining\\[Math\\.min/);
});
