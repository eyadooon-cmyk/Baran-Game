/* Isolated staging runtime configuration. Never use on production. */
(function () {
  "use strict";
  const config = Object.freeze({
    environment: "staging",
    supabaseProjectRef: "tjvuqgcyvbowyfenrpau",
    supabaseUrl: "https://tjvuqgcyvbowyfenrpau.supabase.co",
    supabaseKey: "sb_publishable_XIiPW1f__6kJJ03dUyinBg_Fn4iUao-",
    turnstileSiteKey: "1x00000000000000000000AA"
  });
  if (location.hostname === "baran-game.pages.dev") {
    throw new Error("Staging configuration refused to run on the production BARAN GAME host.");
  }
  if (!config.supabaseUrl.includes(config.supabaseProjectRef + ".supabase.co") ||
      !config.supabaseKey.startsWith("sb_publishable_")) {
    throw new Error("Invalid staging Supabase configuration.");
  }
  Object.defineProperty(window, "BARAN_RUNTIME_CONFIG", {
    value: config, writable: false, configurable: false
  });
})();
