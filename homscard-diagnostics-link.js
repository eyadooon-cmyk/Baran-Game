(function(){
  "use strict";
  const NOTEBOOK_URL="https://supabase.com/dashboard/project/yabpmdzsiuyxxkcqakfs/explorer/notebook/fb66b635-0c48-4c47-9540-ac8910942c94";
  function mountHomsCardDiagnosticsLink(){
    if(window.baranAdminModuleAuthorization!==true)return false;
    const host=document.getElementById("homscardHubSection");
    if(!host||document.getElementById("homscardDiagnosticsNotebookCard"))return false;
    const card=document.createElement("section");
    card.id="homscardDiagnosticsNotebookCard";
    card.className="deposit-card";
    card.style.cssText="margin:12px 0;padding:14px;border:1px solid #8b6ba8;border-radius:14px;background:linear-gradient(145deg,rgba(65,38,91,.34),rgba(16,13,24,.94))";
    const title=document.createElement("strong");
    title.textContent="🩺 تشخيص أعطال المورد";
    const description=document.createElement("p");
    description.className="small";
    description.style.margin="8px 0";
    description.textContent="افتح تقريراً للقراءة فقط يعرض نتائج مزامنة الكتالوج، تغيّر الأسعار والتوفر، وأخطاء الاتصال وبوابة الطلبات. لا ينفّذ شراءً ولا يغيّر بيانات المتجر.";
    const link=document.createElement("a");
    link.href=NOTEBOOK_URL;
    link.target="_blank";
    link.rel="noopener noreferrer";
    link.className="secondary";
    link.style.cssText="display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:9px 14px;border:1px solid #9c78b7;border-radius:10px;color:#f5eafa;text-decoration:none;font-weight:700";
    link.textContent="فتح تقرير تشخيص HomsCard ↗";
    card.append(title,description,link);
    const anchor=host.querySelector("#homscardProviderPanel")||host.firstElementChild;
    if(anchor&&anchor.parentNode===host)anchor.insertAdjacentElement("afterend",card);
    else host.prepend(card);
    return true;
  }
  if(window.baranAdminModuleAuthorization===true){
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mountHomsCardDiagnosticsLink,{once:true});
    else mountHomsCardDiagnosticsLink();
    window.addEventListener("baran-admin-authorized",mountHomsCardDiagnosticsLink);
  }
})();
