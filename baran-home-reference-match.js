/* BARAN GAME — home reference controls.
   Delegated listeners preserve the repository's no-inline-handler growth policy. */
(()=> {
  "use strict";
  document.addEventListener("click",event=>{
    const trigger=event.target?.closest?.("[data-baran-home-target]");
    if(!trigger||!document.querySelector("#home .baran-reference-hero")?.contains(trigger))return;
    const section=String(trigger.dataset.baranHomeTarget||"");
    if(section!=="automaticGames")return;
    if(typeof window.showSection==="function")window.showSection(section,null);
  });
})();
