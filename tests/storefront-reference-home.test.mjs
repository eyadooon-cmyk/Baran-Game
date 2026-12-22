import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../baran-home-reference-match.css", import.meta.url), "utf8");
const controls = await readFile(new URL("../baran-home-reference-match.js", import.meta.url), "utf8");
const featuredScript = await readFile(new URL("../baran-home-featured-cards.js", import.meta.url), "utf8");
const heroAsset = await readFile(new URL("../assets/baran-reference-hero.webp", import.meta.url));

test("single combined PUBG and Free Fire reference banner navigates to the existing game catalogue", () => {
  const start = html.indexOf('<div class="baran-reference-hero"');
  const end = html.indexOf('<div class="baran-home-search-wrap">', start);
  assert.ok(start >= 0 && end > start, "one combined hero must exist before the existing search");
  const hero = html.slice(start, end);
  assert.equal((hero.match(/class="baran-reference-banner"/g) || []).length, 1);
  assert.equal((hero.match(/class="baran-reference-banner-art"/g) || []).length, 1);
  assert.ok(hero.includes('aria-label="شحن ألعابك المفضلة: PUBG MOBILE وFree Fire"'));
  assert.ok(hero.includes('src="./assets/baran-reference-hero.webp"'));
  assert.ok(hero.includes('alt="شحن ألعابك المفضلة بأمان وبسرعة مع PUBG MOBILE وFree Fire"'));
  assert.ok(heroAsset.length > 5000, "the original cropped banner must be committed as a real image, not a missing or tiny placeholder");
  assert.equal(heroAsset.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(heroAsset.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal((hero.match(/data-baran-home-target="automaticGames"/g) || []).length, 1);
  assert.equal((hero.match(/fetchpriority="high"/g) || []).length, 1);
  assert.ok(html.includes('id="automaticGames"'));
  assert.doesNotMatch(hero, /class="baran-reference-game /);
});

test("home benefit strip contains four concise, accessible benefit items", () => {
  const start = html.indexOf('<div class="baran-reference-benefits"');
  const end = html.indexOf('<div class="baran-home-search-wrap">', start);
  assert.ok(start >= 0 && end > start, "benefits strip must exist before the existing promise");
  const benefits = html.slice(start, end);
  assert.equal((benefits.match(/<div><span aria-hidden="true">/g) || []).length, 4);
  assert.ok(benefits.includes('aria-label="مزايا التسوق في BARAN GAME"'));
});

test("reference home styling and delegated controls are registered and mobile accessible", () => {
  assert.match(html, /baran-home-reference-match\.css\?v=20261215-v\d+/);
  assert.ok(html.includes('baran-home-reference-match.js?v=20261215-v1'));
  assert.ok(controls.includes('addEventListener("click"'));
  assert.ok(controls.includes('window.showSection(section,null)'));
  assert.ok(css.includes(".baran-reference-banner{isolation:isolate}"));
  assert.ok(css.includes(".baran-reference-brand-overlay"));
  assert.ok(css.includes(".baran-reference-brand-name"));
  assert.ok(css.includes(".baran-ref-category-grid"));
  assert.ok(css.includes(".baran-home-featured-grid"));
  assert.ok(css.includes("grid-auto-flow:row"));
  assert.doesNotMatch(css, /(?:^|[,\s])(?:body|header|button|section)\s*\{/m);
});

test("existing primary bottom navigation and store search handlers remain intact", () => {
  assert.ok(html.includes('id="baranBottomNav"'));
  for (const section of ["account", "wallet", "home", "orders", "support"]) {
    assert.ok(html.includes('data-nav="' + section + '"'));
  }
  assert.ok(html.includes('oninput="searchStore(this.value)"'));
  assert.ok(html.includes('data-baran-home-target="automaticGames"'));
});


test("home composition keeps four categories, four live featured products and the four-benefit row", () => {
  const featuredStart = html.indexOf('<section class="baran-home-featured"');
  const featuredEnd = html.indexOf('</section>', featuredStart);
  assert.ok(featuredStart >= 0 && featuredEnd > featuredStart);
  const featured = html.slice(featuredStart, featuredEnd);
  assert.ok(featured.includes('id="baranHomeFeaturedGrid"'));
  assert.ok(featured.includes('data-baran-home-featured-target="automaticGames"'));
  assert.doesNotMatch(featured, /onclick=/i);
  assert.ok(html.includes('baran-home-featured-cards.js?v=20261222-pubg-current-packs-v3'));
  const categoryStart = html.indexOf('<section class="baran-ref-category-section"');
  const categoryEnd = html.indexOf('</section>', categoryStart);
  const categories = html.slice(categoryStart, categoryEnd);
  assert.equal((categories.match(/class="baran-ref-category-card"/g) || []).length, 4);
  assert.equal((categories.match(/class="baran-ref-category-icon"/g) || []).length, 4);
  assert.ok(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
});


test("featured products use only live verified prices and preserve the existing checkout selector", () => {
  assert.ok(featuredScript.includes('action:"homscard_variable_catalog"'));
  assert.ok(featuredScript.includes('waitForClient'));
  assert.ok(featuredScript.includes('window.setTimeout(resolve,125)'));
  assert.ok(featuredScript.includes('p.price_verified_live===true'));
  assert.ok(featuredScript.includes('p.game_scope||"").toLowerCase()===pick.scope'));
  assert.ok(featuredScript.includes('amount:530'));
  assert.ok(featuredScript.includes('amount:2200'));
  assert.ok(!featuredScript.includes('amount:583'));
  assert.ok(!featuredScript.includes('amount:2420'));
  assert.ok(featuredScript.includes('amount:325'));
  assert.ok(featuredScript.includes('amount:660'));
  assert.ok(!featuredScript.includes('amount:210'));
  assert.ok(!featuredScript.includes('amount:1188'));
  assert.ok(featuredScript.includes('Number(p.price_syp)>0'));
  assert.ok(featuredScript.includes('window.baranSelectGamePackage(pick.game,product)'));
  assert.ok(featuredScript.includes('addEventListener("click"'));
  assert.ok(featuredScript.includes('window.showSection("automaticGames",null)'));
  assert.doesNotMatch(featuredScript, /3,239\.35|1,655\.52|827\.76|332\.41/);
  assert.doesNotMatch(featuredScript, /\.from\(|\.insert\(|\.update\(/i);
});


test("reference stylesheet is a real closed link, not swallowed by the previous tag", () => {
  assert.match(html, /<link rel="stylesheet" href="[^"]*baran-home-reference-match\.css\?v=20261215-v\d+">/);
  assert.ok(!html.includes('storefront-final-polish.css?v=20261204-final-2"\n<link rel='));
  assert.ok(!html.includes('</script>>'));
});


test("reference benefits are four separate cards in the screenshot order", () => {
  const start = html.indexOf('<div class="baran-reference-benefits"');
  const end = html.indexOf('<div class="baran-home-search-wrap">', start);
  assert.ok(start >= 0 && end > start);
  const benefits = html.slice(start, end);
  assert.equal((benefits.match(/<strong>/g) || []).length, 4);
  assert.ok(benefits.includes("أسعار منافسة"));
  assert.ok(benefits.includes("دعم فني"));
  assert.ok(benefits.includes("تسليم فوري"));
  assert.ok(benefits.includes("دفع آمن"));
  assert.ok(css.includes("grid-template-columns:repeat(4,minmax(0,1fr))"));
  assert.ok(featuredScript.includes('baran-home-featured-cart'));
});


test("home branding follows the supplied BARAN reference header", () => {
  const logo = html.match(/<img class="logo baran-original-logo"[^>]+>/)?.[0] || "";
  assert.ok(logo.includes('src="./assets/baran-logo-original.png"'));
  assert.ok(logo.includes('alt="BARAN GAME"'));
  assert.ok(logo.includes('width="220" height="76"'));
  assert.ok(logo.includes('fetchpriority="high" decoding="async"'));
  assert.ok(html.includes('<p class="header-subtitle">شحن أسهل .. لعب أمتع</p>'));
  assert.ok(!html.includes('class="baran-home-topline"'));
  assert.ok(!html.includes('class="header-tag"'));
});


test("guest storefront keeps all five reference bottom-navigation items visible", () => {
  const nav = html.slice(html.indexOf('id="baranBottomNav"'), html.indexOf('</nav>', html.indexOf('id="baranBottomNav"')));
  for (const key of ["account", "wallet", "home", "orders", "support"]) {
    assert.ok(nav.includes('data-nav="' + key + '"'));
  }
  assert.ok(!html.includes('#baranBottomNav [data-nav=\\"account\\"],#baranBottomNav [data-nav=\\"wallet\\"],#baranBottomNav [data-nav=\\"orders\\"],#baranBottomNav [data-nav=\\"support\\"].forEach(el=>el.classList.add("hidden"))'));
});


test("featured products remain four compact cards side by side on narrow phones", () => {
  assert.ok(css.includes("grid-template-columns:repeat(4,minmax(0,1fr))"));
  assert.ok(css.includes("grid-auto-flow:row"));
  assert.ok(css.includes("overflow-x:hidden"));
  assert.ok(css.includes("height:clamp(38px,12vw,54px)"));
  assert.ok(css.includes("font-size:7px"));
  assert.doesNotMatch(css, /!important/i);
});
