/* BARAN GAME — home reference controls.
   Delegated listeners preserve the repository's no-inline-handler growth policy. */
(()=> {
  "use strict";
  const banner=document.querySelector("#home .baran-reference-banner");
  if(banner&&!banner.querySelector(".baran-reference-brand-overlay")){
    const overlay=document.createElement("span");
    overlay.className="baran-reference-brand-overlay";
    overlay.setAttribute("aria-hidden","true");
    const brand=document.createElement("span");
    brand.className="baran-reference-brand-name";
    const crown=document.createElement("span");
    crown.className="baran-reference-brand-crown";
    crown.textContent="♛";
    const name=document.createElement("span");
    name.textContent="BARAN GAME";
    brand.append(crown,name);
    const slogan=document.createElement("span");
    slogan.className="baran-reference-brand-slogan";
    slogan.textContent="شحن أسهل .. لعب أمتع";
    overlay.append(brand,slogan);
    banner.append(overlay);
  }
  document.addEventListener("click",event=>{
    const trigger=event.target?.closest?.("[data-baran-home-target]");
    if(!trigger||!document.querySelector("#home .baran-reference-hero")?.contains(trigger))return;
    const section=String(trigger.dataset.baranHomeTarget||"");
    if(section!=="automaticGames")return;
    if(typeof window.showSection==="function")window.showSection(section,null);
  });
})();
