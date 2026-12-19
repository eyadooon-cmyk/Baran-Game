/* BARAN GAME — legacy loyalty customer module retired in the isolated BARAN CLUB branch.
 * Historical database records remain preserved for audit.
 * This module intentionally performs no Supabase reads, writes, RPC calls, or coupon actions.
 * The replacement BARAN CLUB experience will be connected only after its policies and
 * production-safe server contracts have passed their release gates.
 */
(() => {
  "use strict";
  window.loadMyRewards = async function loadMyRewards() {
    const message = "نظام BARAN CLUB الجديد قيد التجهيز. تم إيقاف نظام النقاط والقسائم السابق.";
    ["customerLoyaltyBalance", "customerLoyaltyTier", "customerRewardCatalog", "customerLoyaltyHistory"]
      .forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.textContent = message;
      });
  };
})();
