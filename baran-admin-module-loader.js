(function(){
  "use strict";

  // These modules are admin-only. The server-verified admin_check in index.html
  // is the only code path that enables this loader.
  const modules=[
    "./admin-operations.js?v=20261203-name-only-gallery-v1",
    "./homscard-analysis.js?v=20261127-api-package-v2",
    "./homscard-intelligence.js?v=20261202-smart-controls-v3",
    "./admin-assistant.js?v=20261130-admin-routing-v1",
    "./admin-command-center.js?v=20261119-command-v1",
    "./baran-visitor-analytics-admin.js?v=20261124-session-dedupe-1",
    "./baran-guest-support-admin.js?v=20261204-guest-ticket-target-v3",
    "./baran-admin-lazy-tools.js?v=20261206-admin-lazy-v1",
    "./baran-storefront-manager.js?v=20261202-dynamic-categories-v1"
  ];

  const loaded=window.__baranAdminModulesLoaded||(window.__baranAdminModulesLoaded=new Set());
  let loadingPromise=null;

  function appendScript(src){
    if(loaded.has(src))return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src=src;
      script.async=false;
      script.dataset.baranAdminModule="true";
      script.onload=()=>{loaded.add(src);resolve();};
      script.onerror=()=>{
        script.remove();
        reject(new Error("تعذر تحميل وحدة الإدارة: "+src.split("?")[0]));
      };
      document.head.appendChild(script);
    });
  }

  function loadBaranAdminModules(){
    if(window.baranAdminModuleAuthorization!==true)return Promise.resolve(false);
    if(loadingPromise)return loadingPromise;
    loadingPromise=(async()=>{
      try{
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
  window.dispatchEvent(new Event("baran-admin-loader-ready"));
  window.addEventListener("baran-admin-authorized",loadBaranAdminModules);
  if(window.baranAdminModuleAuthorization===true)loadBaranAdminModules();
})();