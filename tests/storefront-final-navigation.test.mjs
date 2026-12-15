import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../storefront-final-polish.css", import.meta.url), "utf8");
const community = await readFile(new URL("../community.js", import.meta.url), "utf8");
const back = await readFile(new URL("../android-back-navigation.js", import.meta.url), "utf8");

test("final storefront stylesheet is registered in the document head", () => {
  assert.match(html, /storefront-final-polish\.css\?v=20261204-final-2/);
  assert.ok(html.indexOf("storefront-final-polish.css") < html.indexOf("</head>"));
  assert.match(html, /community\.js\?v=20261212-unified-inbox-v1/);
  assert.match(html, /android-back-navigation\.js\?v=20261204-final-nav-v1/);
});

test("notification messages own the remaining viewport instead of summary cards", () => {
  assert.match(css, /notification-summary\{\s*display:none!important/);
  assert.match(css, /#customerNotificationsModal\.notification-modal:not\(\.hidden\)\{/);
  assert.match(css, /width:100vw!important;height:100vh!important;height:100dvh!important;[\s\S]*?padding:0!important/);
  assert.match(css, /notification-list,[\s\S]*?flex:1 1 0!important;min-height:0!important/);
  assert.match(css, /notification-filters\{[\s\S]*?max-height:48px!important/);
  assert.match(css, /position:relative!important;top:auto!important;z-index:1!important;[\s\S]*?flex-wrap:nowrap!important/);
  assert.match(css, /max-height:none!important;[\s\S]*?overflow-x:hidden!important;overflow-y:auto!important/);
});

test("notification bell has one canonical opener and no legacy dropdown override", () => {
  assert.match(html, /function openCustomerNotifications\(\)\{/);
  assert.equal(community.includes("function openCustomerNotifications(){"), false);
  assert.doesNotMatch(community, /notification-bell-dropdown\.css/);
  for (const legacy of ["startBaranNotificationPolling", "stopBaranNotificationPolling", "renderAdminFeedback", "saveAdminFeedback"]) {
    assert.equal(community.includes("function " + legacy + "("), false, legacy + " must have one owner");
    assert.equal(html.includes("function " + legacy + "("), true, legacy + " must retain its canonical implementation");
  }
});

test("index and community scripts do not define competing global functions", () => {
  const names = source => [...source.matchAll(/(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)]
    .map(match => match[1]);
  const indexNames = new Set(names(html));
  const duplicates = [...new Set(names(community))].filter(name => indexNames.has(name));
  assert.deepEqual(duplicates, []);
});

test("all statically linked storefront sections exist and guest catalog browsing includes wallets", () => {
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]));
  const routes = [...html.matchAll(/(?:onclick|onchange)=["'][^"']*?showSection\(\s*['"]([^'"]+)['"]/g)]
    .map(match => match[1]);
  assert.ok(routes.length > 0);
  assert.deepEqual([...new Set(routes)].filter(id => !ids.has(id)), []);
  const publicList = html.match(/const publicSections=new Set\(\[([^\]]+)\]\)/);
  assert.ok(publicList);
  assert.match(publicList[1], /"digitalWalletsStore"/);
});

test("opening and closing the drawer consistently locks and restores page scrolling", () => {
  assert.match(html, /document\.body\.classList\.add\("baran-drawer-open"\)/);
  assert.match(html, /document\.body\.classList\.remove\("baran-drawer-open"\)/);
  assert.match(css, /body\.baran-drawer-open\{[\s\S]*?overflow:hidden!important/);
});

test("floating assistant cannot sit above the open navigation drawer backdrop", () => {
  assert.match(css, /#sideDrawer\.open ~ #aiAssistantFab\{[\s\S]*?visibility:hidden!important;pointer-events:none!important/);
});


test("Back from a game store cannot restore the retired four-category hub", () => {
  const listeners = new Map();
  let activeSection = "freeFireStore";
  const history = {
    state: { baranGame: true, root: false, section: "freeFireStore" },
    pushState(state) { this.state = state; },
    back() {}
  };
  const window = {
    currentUser: { id: "customer-test" },
    addEventListener(name, callback) { listeners.set(name, callback); },
    showSection(id) { activeSection = id; },
    goBackSection() {},
    showApp() {}
  };
  const document = {
    querySelector(selector) {
      if (selector === "main > section[id]:not(.hidden)") return { id: activeSection };
      return null;
    }
  };
  runInNewContext(back, {
    window,
    document,
    history,
    location: { href: "https://baran-game.pages.dev/" }
  });

  window.showSection("games", null);
  assert.equal(activeSection, "home", "legacy games links must resolve to the reference homepage");

  activeSection = "freeFireStore";
  listeners.get("popstate")({
    state: { baranGame: true, root: false, section: "games" }
  });
  assert.equal(activeSection, "home", "old browser-history entries must also resolve to the reference homepage");
});

test("legacy four-category games hub redirects to the current reference home on all navigation paths", () => {
  assert.match(back, /const normalizeSection = section => section === "games" \? "home" : section/);
  assert.match(back, /id = normalizeSection\(id\)/);
  assert.match(back, /normalizeSection\(state\.section\)/);
  assert.match(html, /onclick="showSection\('automaticGames',this\)">الألعاب<\/button>/);
  assert.match(html, /<section id="games" class="hidden">/);
});

test("browser Back history is added only after the requested section is actually active", () => {
  assert.match(back, /const after = currentSection\(\);[\s\S]*?after === id && after !== before/);
  assert.match(back, /const active = currentAdminPanel\(\);[\s\S]*?active === id && previous !== active/);
});

test("notification target closes the overlay before any awaited routing", () => {
  const start = community.indexOf("async function openBaranNotificationTarget");
  const end = community.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const target = community.slice(start, end);
  const close = target.indexOf("closeCustomerNotifications(false)");
  const firstAwait = target.indexOf("await ");
  assert.ok(close >= 0 && firstAwait > close);
});

test("in-app section history ignores duplicate current-section navigation", () => {
  assert.match(back, /if\s*\(!options\?\.fromHistory && after === id && after !== before/);
  assert.match(back, /originalShowSection\.call\(window, normalizeSection\(state\.section\), null, \{ fromHistory: true \}\)/);
  assert.match(back, /if\s*\(!signedIn\)[\s\S]*?originalGoBackSection\.call\(window\)/);
});

test("notification routing remains entity-first and dedicated direct chat stays isolated", () => {
  assert.match(community, /if\(entityType===\"direct_chat\"\)[\s\S]*?openBaranDirectChatNotification/);
  assert.match(community, /const notificationText=/);
  assert.match(community, /entityType===\"baran_guest_support_tickets\"/);
});


test("admin back navigation binds open and close handlers after deferred admin modules load", () => {
  assert.match(back, /let originalShowAdminPanel = null/);
  assert.match(back, /let originalCloseAdminPanel = null/);
  assert.match(back, /function installAdminPanelNavigation\(\)/);
  assert.match(back, /window\.addEventListener\("baran-admin-modules-ready", installAdminPanelNavigation\)/);
  assert.match(back, /if \(window\.baranAdminModulesReady === true\) installAdminPanelNavigation\(\)/);
  assert.match(back, /originalCloseAdminPanel = typeof window\.closeAdminPanel === "function"/);
  assert.match(back, /wrapped\.__baranBackNavigationWrapped = true/);
  assert.match(back, /originalShowAdminPanel\.call\(window, state\.adminPanel\)/);
});


test("Android Back wraps admin navigation when its functions are defined after startup", () => {
  const listeners = new Map();
  let activeAdminPanel = null;
  const history = {
    state: null,
    entries: [],
    pushState(state) {
      this.state = state;
      this.entries.push(state);
    },
    back() {}
  };
  const window = {
    currentUser: { id: "admin-test" },
    addEventListener(name, callback) { listeners.set(name, callback); },
    confirm() { return false; },
    scrollTo() {},
    showSection() {},
    goBackSection() {},
    showApp() {}
  };
  const document = {
    querySelector(selector) {
      if (selector === "main > section[id]:not(.hidden)") return { id: "admin" };
      if (selector === "#admin .admin-subpanel:not(.hidden)") {
        return activeAdminPanel ? { dataset: { adminPanel: activeAdminPanel } } : null;
      }
      return null;
    }
  };
  runInNewContext(back, {
    window,
    document,
    history,
    location: { href: "https://baran-game.pages.dev/" }
  });

  assert.equal(window.showAdminPanel, undefined, "admin navigation must be absent before the gated module loads");
  let closeCalls = 0;
  window.showAdminPanel = function (id) {
    activeAdminPanel = id;
    return "opened";
  };
  window.closeAdminPanel = function () {
    closeCalls += 1;
    activeAdminPanel = null;
  };

  listeners.get("baran-admin-modules-ready")();
  assert.equal(window.showAdminPanel.__baranBackNavigationWrapped, true);
  assert.equal(window.showAdminPanel("finance"), "opened");
  assert.equal(history.state.adminPanel, "finance");

  listeners.get("popstate")({
    state: { baranGame: true, root: true, section: "admin", adminPanel: null }
  });
  assert.equal(closeCalls, 1, "Back must call the late-loaded closeAdminPanel function");
  assert.equal(activeAdminPanel, null, "Back must return to the admin hub");
});
