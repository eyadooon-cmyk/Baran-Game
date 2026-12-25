(function(){
  "use strict";
  const styles=[
    "./customer-management-redesign.css?v=20261119-v2",
    "./admin-command-center.css?v=20261119-command-v1",
    "./finance-center-redesign.css?v=20261225-ledger-visual-v1",
    "./baran-club-admin-premium.css?v=20261225-admin-club-entry-v1",
    "./admin-dashboard-redesign.css?v=20261119-admin-v1",
    "./admin-homscard-only.css?v=20261202-homscard-only-v1",
    "./customer-admin-redesign.css?v=20261119-crm-v1",
    "./admin-store-support-ui.css?v=20261222-security-notice-redesign-v2",
    "./admin-visual-audit-remediation.css?v=20261210-homscard-promo-touch-v1"
  ];
  const modules=[
    "./customer-experience-suite.js?v=20261223-customer-experience-stat-guard-v1",
    "./finance-treasury.js?v=20261127-new-syp-v2",
    "./finance-pricing.js?v=20261225-finance-source-age-v2",
    "./finance-summary-redesign.js?v=20261225-ledger-visual-v1",
    "./admin-operations.js?v=20261217-audit-pagination-v1",


    "./admin-assistant.js?v=20261130-admin-routing-v1",
    "./admin-command-center.js?v=20261119-command-v1",




    "./baran-admin-lazy-tools.js?v=20261206-admin-lazy-v1",
    "./baran-purchase-controls.js?v=20261202-one-tap-sku-v1",
    "./baran-storefront-manager.js?v=20261202-dynamic-categories-v1"
  ];
  const sectionModules={
    "ai-inspector":["./baran-live-inspector.js?v=20261210-deep-audit-v2"],
    homscard:[
      "./homscard-analysis.js?v=20261127-api-package-v2",
      "./homscard-intelligence.js?v=20261202-smart-controls-v3",
      "./homscard-admin-workspace.js?v=20261222-full-import-registry-v1",
      "./homscard-diagnostics-link.js?v=20261216-readonly-notebook-v1"
    ],
    "guest-support":["./baran-guest-support-admin.js?v=20261204-guest-ticket-target-v3"],
    "visitor-analytics":["./baran-visitor-analytics-admin.js?v=20261124-session-dedupe-1"],
    baro:[
      "./baro.js?v=20261123-selected-game-view-0eb45a5",
      "./baro-management.js?v=20261119-external-sales-2"
    ],
    "baro-orders":[
      "./baro.js?v=20261123-selected-game-view-0eb45a5",
      "./baro-management.js?v=20261119-external-sales-2"
    ],
    "baro-finance":[
      "./baro.js?v=20261123-selected-game-view-0eb45a5",
      "./baro-management.js?v=20261119-external-sales-2"
    ]
  };
  const loaded=window.__baranAdminModulesLoaded||(window.__baranAdminModulesLoaded=new Set());
  const pendingScripts=window.__baranAdminModulePromises||(window.__baranAdminModulePromises=new Map());
  const loadedStyles=window.__baranAdminStylesLoaded||(window.__baranAdminStylesLoaded=new Set());
  let loadingPromise=null;
  function domReady(){
    if(document.readyState!=="loading")return Promise.resolve();
    return new Promise(resolve=>document.addEventListener("DOMContentLoaded",resolve,{once:true}));
  }
  function appendStyle(href){
    if(loadedStyles.has(href))return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const link=document.createElement("link");link.rel="stylesheet";link.href=href;link.dataset.baranAdminStyle="true";
      link.onload=()=>{loadedStyles.add(href);resolve();};
      link.onerror=()=>{link.remove();reject(new Error("تعذر تحميل تنسيق الإدارة: "+href.split("?")[0]));};
      document.head.appendChild(link);
    });
  }
  function appendScript(src){
    if(loaded.has(src))return Promise.resolve();
    if(pendingScripts.has(src))return pendingScripts.get(src);
    const promise=new Promise((resolve,reject)=>{
      const script=document.createElement("script");script.src=src;script.async=false;script.dataset.baranAdminModule="true";
      script.onload=()=>{loaded.add(src);pendingScripts.delete(src);resolve();};
      script.onerror=()=>{script.remove();pendingScripts.delete(src);reject(new Error("تعذر تحميل وحدة الإدارة: "+src.split("?")[0]));};
      document.head.appendChild(script);
    });
    pendingScripts.set(src,promise);
    return promise;
  }
  async function loadBaranAdminSectionModules(sectionId){
    if(window.baranAdminModuleAuthorization!==true)return false;
    const required=sectionModules[sectionId]||[];
    try{
      for(const src of required){
        if(window.baranAdminModuleAuthorization!==true)return false;
        await appendScript(src);
      }
      return true;
    }catch(error){
      window.baranAdminModulesError=error.message;
      console.error("BARAN admin section modules failed to load:",error);
      return false;
    }
  }
  function loadBaranAdminModules(){
    if(window.baranAdminModuleAuthorization!==true)return Promise.resolve(false);
    if(loadingPromise)return loadingPromise;
    loadingPromise=(async()=>{
      try{
        await domReady();
        const styleErrors=[];
        await Promise.all(styles.map(async href=>{
          if(window.baranAdminModuleAuthorization!==true)return;
          try{
            await appendStyle(href);
          }catch(error){
            styleErrors.push(error.message);
            console.warn("BARAN admin style failed to load; continuing with admin modules:",error);
          }
        }));
        window.baranAdminStylesErrors=styleErrors;
        for(const src of modules){
          if(window.baranAdminModuleAuthorization!==true)return false;
          await appendScript(src);
        }
        window.baranAdminModulesReady=true;
        window.dispatchEvent(new Event("baran-admin-modules-ready"));
        return true;
      }catch(error){
        loadingPromise=null;
        window.baranAdminModulesError=error.message;
        console.error("BARAN admin modules failed to load:",error);
        return false;
      }
    })();
    return loadingPromise;
  }
  window.loadBaranAdminModules=loadBaranAdminModules;
  window.loadBaranAdminSectionModules=loadBaranAdminSectionModules;
  window.dispatchEvent(new Event("baran-admin-loader-ready"));
  window.addEventListener("baran-admin-authorized",loadBaranAdminModules);
  if(window.baranAdminModuleAuthorization===true)loadBaranAdminModules();
})();