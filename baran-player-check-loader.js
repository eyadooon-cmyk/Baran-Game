// Storefront-only game ID validation bootstrap.
// Keep the existing Free Fire and PUBG checkers unchanged; do not load the legacy
// manual product-management and exchange-rate editor on the customer storefront.
import("./freefire-check.js").catch(error=>console.error("Baran Free Fire checker could not load",error));
import("./pubg-check.js").catch(error=>console.error("Baran PUBG checker could not load",error));
