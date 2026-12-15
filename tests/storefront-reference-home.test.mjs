import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../baran-home-reference-match.css", import.meta.url), "utf8");
  assert.match(html, /baran-home-reference-match\\.js\\?v=20261215-v1/);
  assert.match(controls, /addEventListener\\("click"/);
  assert.match(controls, /window\\.showSection\\(section,null\\)/);
const controls = await readFile(new URL("../baran-home-reference-match.js", import.meta.url), "utf8");

test("reference-led PUBG and Free Fire hero cards are present and navigate to the existing game catalogue", () => {
  const start = html.indexOf('<div class="baran-reference-hero"');
  const end = html.indexOf("</div>", start);
  assert.ok(start >= 0 && end > start, "home hero must exist");
  const hero = html.slice(start, end);
  assert.equal((hero.match(/class="baran-reference-game /g) || []).length, 2);
  assert.match(hero, /aria-label="استعرض باقات PUBG MOBILE"/);
  assert.match(hero, /aria-label="استعرض باقات Free Fire"/);
  assert.equal((hero.match(/data-baran-home-target="automaticGames"/g) || []).length, 2);
  assert.match(html, /id="automaticGames"/);
});

test("home benefit strip contains four concise, accessible benefit items", () => {
  const start = html.indexOf('<div class="baran-reference-benefits"');
  const end = html.indexOf("</div>\n\n      <div class=\"baran-home-promise\"", start);
  assert.ok(start >= 0 && end > start, "benefits strip must exist before the existing promise");
  const benefits = html.slice(start, end);
  assert.equal((benefits.match(/<div><span aria-hidden="true">/g) || []).length, 4);
  assert.match(benefits, /aria-label="مزايا التسوق في BARAN GAME"/);
});

test("reference home styling is isolated, responsive, keyboard-visible and motion-aware", () => {
  assert.match(html, /baran-home-reference-match\.css\?v=20261215-v1/);
  assert.match(css, /#appShell \.baran-reference-hero/);
  assert.match(css, /@media\(max-width:520px\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(css, /(?:^|[,\s])(?:body|header|button|section)\s*\{/m);
});

test("existing primary bottom navigation and store search handlers remain intact", () => {
  assert.match(html, /id="baranBottomNav"/);
  for (const section of ["account", "wallet", "home", "orders", "support"]) {
    assert.match(html, new RegExp('data-nav="' + section + '"'));
  }
  assert.match(html, /oninput="searchStore\(this\.value\)"/);
  assert.match(html, /data-baran-home-target="automaticGames"/);
});
