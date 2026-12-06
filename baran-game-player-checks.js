// BARAN GAME — isolated player ID checker loader.
// Keep the existing Free Fire and PUBG verification modules available
// without shipping the retired product-management UI to storefront visitors.
import("./freefire-check.js").catch(error => {
  console.error("Baran Free Fire checker could not load", error);
});
import("./pubg-check.js").catch(error => {
  console.error("Baran PUBG checker could not load", error);
});
