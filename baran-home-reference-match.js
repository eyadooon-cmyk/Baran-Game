/* BARAN GAME — home reference controls.
   Delegated listeners preserve the repository's no-inline-handler growth policy. */
(()=> {
  "use strict";
  const logo=document.querySelector("header .logo");
  if(logo&&!logo.querySelector(".baran-reference-wordmark")){
    logo.replaceChildren();
    const crown=document.createElement("span");
    crown.className="baran-reference-crown";
    crown.setAttribute("aria-hidden","true");
    crown.textContent="♛";
    const wordmark=document.createElement("span");
    wordmark.className="baran-reference-wordmark";
    const baran=document.createElement("span");
    baran.className="baran-reference-baran";
    baran.textContent="BARAN";
    const game=document.createElement("span");
    game.className="baran-reference-game";
    game.textContent="GAME";
    wordmark.append(baran,game);
    logo.append(crown,wordmark);
  }
  document.addEventListener("click",event=>{
    const trigger=event.target?.closest?.("[data-baran-home-target]");
    if(!trigger||!document.querySelector("#home .baran-reference-hero")?.contains(trigger))return;
    const section=String(trigger.dataset.baranHomeTarget||"");
    if(section!=="automaticGames")return;
    if(typeof window.showSection==="function")window.showSection(section,null);
  });
})();
