/* BARAN GAME — Android / browser back navigation
 * Keeps Android system Back inside the app and asks before leaving from Home.
 */
(() => {
  "use strict";

  const originalShowSection = window.showSection;
  let originalShowAdminPanel = null;
  let originalCloseAdminPanel = null;
  const originalGoBackSection = window.goBackSection;
  if (typeof originalShowSection !== "function") return;

  let rootReady = false;
  let exitApproved = false;
  let handlingPopstate = false;
  const adminPanelHistory = [];

  // The legacy four-card "games" hub duplicates the new reference homepage.
  // Route old history entries and links back to the current storefront instead.
  const normalizeSection = section => section === "games" ? "home" : section;

  const currentSection = () =>
    document.querySelector("main > section[id]:not(.hidden)")?.id || "home";

  const currentAdminPanel = () =>
    document.querySelector("#admin .admin-subpanel:not(.hidden)")?.dataset.adminPanel || null;

  function ensureAppRoot(section = currentSection()) {
    if (rootReady || history.state?.baranGame === true) {
      rootReady = true;
      return;
    }
    history.pushState(
      { baranGame: true, root: true, section, adminPanel: null },
      "",
      location.href
    );
    rootReady = true;
  }

  function pushAppState(section, adminPanel = null) {
    history.pushState(
      { baranGame: true, root: false, section, adminPanel },
      "",
      location.href
    );
  }

  window.showSection = function (id, button, options) {
    id = normalizeSection(id);
    const before = currentSection();
    if (window.currentUser || typeof currentUser !== "undefined" && currentUser) {
      ensureAppRoot(before);
    }
    const result = originalShowSection.call(this, id, button, options);
    const after = currentSection();
    // Only create browser history after the requested section actually became active.
    // Invalid IDs and permission-denied destinations must not create phantom Back entries.
    if (!options?.fromHistory && after === id && after !== before &&
        (window.currentUser || typeof currentUser !== "undefined" && currentUser)) {
      pushAppState(after, null);
    }
    return result;
  };

  function installAdminPanelNavigation() {
    const current = window.showAdminPanel;
    if (typeof current !== "function") return false;
    if (current.__baranBackNavigationWrapped === true) {
      originalShowAdminPanel = current.__baranBackNavigationOriginal || current;
      originalCloseAdminPanel = typeof window.closeAdminPanel === "function"
        ? window.closeAdminPanel
        : originalCloseAdminPanel;
      return true;
    }
    originalShowAdminPanel = current;
    originalCloseAdminPanel = typeof window.closeAdminPanel === "function"
      ? window.closeAdminPanel
      : null;
    const wrapped = function (id, ...args) {
      const previous = currentAdminPanel();
      const result = originalShowAdminPanel.call(this, id, ...args);
      const active = currentAdminPanel();
      if (!handlingPopstate && active === id && previous !== active &&
          (window.currentUser || typeof currentUser !== "undefined" && currentUser)) {
        adminPanelHistory.push(previous);
        if (adminPanelHistory.length > 30) adminPanelHistory.shift();
        ensureAppRoot("admin");
        pushAppState("admin", id);
      }
      return result;
    };
    wrapped.__baranBackNavigationWrapped = true;
    wrapped.__baranBackNavigationOriginal = originalShowAdminPanel;
    window.showAdminPanel = wrapped;
    return true;
  }

  window.addEventListener("baran-admin-modules-ready", installAdminPanelNavigation);
  if (window.baranAdminModulesReady === true) installAdminPanelNavigation();

  function showAdminHubFromBack() {
    adminPanelHistory.pop();
    if (typeof originalCloseAdminPanel === "function") {
      originalCloseAdminPanel.call(window);
    }
  }

  window.addEventListener("popstate", (event) => {
    if (exitApproved) return;
    if (!(window.currentUser || typeof currentUser !== "undefined" && currentUser)) return;

    const state = event.state;
    const activeSection = currentSection();
    const activeAdminPanel = currentAdminPanel();

    if (state?.baranGame === true) {
      handlingPopstate = true;
      try {
        if (activeSection === "admin" && activeAdminPanel) {
          if (state.adminPanel) {
            if (adminPanelHistory.length) adminPanelHistory.pop();
            if (typeof originalShowAdminPanel === "function") {
              originalShowAdminPanel.call(window, state.adminPanel);
            }
          } else {
            showAdminHubFromBack();
          }
        } else if (state.section && normalizeSection(state.section) !== activeSection) {
          if (typeof baranSectionHistory !== "undefined" && baranSectionHistory.length) {
            baranSectionHistory.pop();
          }
          originalShowSection.call(window, normalizeSection(state.section), null, { fromHistory: true });
        }
      } finally {
        handlingPopstate = false;
      }
      rootReady = true;
      return;
    }

    // Close an open admin workspace before leaving the admin area.
    if (activeSection === "admin" && activeAdminPanel) {
      handlingPopstate = true;
      try { showAdminHubFromBack(); } finally { handlingPopstate = false; }
      history.pushState(
        { baranGame: true, root: true, section: "admin", adminPanel: null },
        "",
        location.href
      );
      rootReady = true;
      return;
    }

    // A browser Back from a nested page should first return to the app home.
    if (activeSection !== "home") {
      handlingPopstate = true;
      try {
        if (typeof baranSectionHistory !== "undefined" && baranSectionHistory.length) {
          baranSectionHistory.pop();
        }
        originalShowSection.call(window, "home", null, { fromHistory: true });
      } finally {
        handlingPopstate = false;
      }
      history.pushState(
        { baranGame: true, root: true, section: "home", adminPanel: null },
        "",
        location.href
      );
      rootReady = true;
      return;
    }

    // Trap the Back action at Home so Android does not close the app immediately.
    history.pushState(
      { baranGame: true, root: true, section: "home", adminPanel: null },
      "",
      location.href
    );
    rootReady = true;
    if (exitApproved) return;
    const leave = window.confirm("هل تريد الخروج من BARAN GAME؟");
    if (leave) {
      exitApproved = true;
      history.back();
    }
  });

  // The in-page Back buttons use the same browser history as Android's system Back.
  window.goBackSection = function () {
    const signedIn = !!(window.currentUser || typeof currentUser !== "undefined" && currentUser);
    // Guests browse public storefront sections without login; use the in-app stack directly.
    if (!signedIn) {
      if (typeof originalGoBackSection === "function") originalGoBackSection.call(window);
      return;
    }
    if (history.state?.baranGame === true && !history.state.root) {
      history.back();
      return;
    }
    if (typeof originalGoBackSection === "function") originalGoBackSection.call(window);
  };

  // Make the root history entry available immediately after a successful login.
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === "function") {
    window.showApp = function (...args) {
      const result = originalShowApp.apply(this, args);
      ensureAppRoot("home");
      return result;
    };
  }
})();
