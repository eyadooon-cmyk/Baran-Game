(()=> {
 "use strict";
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const client=()=>window.baranSupabaseClient||(typeof sb!=="undefined"?sb:window.sb);
 let categories=[];
 const artSvg=(kind)=>{
  const palette=kind==="cards"?["#7b3fa5","#24102f"]:kind==="billiards"?["#17634d","#092b25"]:["#65438b","#170f22"];
  const motif=kind==="cards"
   ?'<g transform="translate(145 42) rotate(13)"><rect x="0" y="0" width="72" height="96" rx="9" fill="#fff3"/><rect x="-32" y="12" width="72" height="96" rx="9" fill="#fff" stroke="#e8d8f6" stroke-width="3"/><text x="4" y="58" font-size="39" text-anchor="middle" fill="#8d294e">♥</text></g>'
   :kind==="billiards"
   ?'<g><circle cx="150" cy="82" r="35" fill="#f3f0e8"/><circle cx="150" cy="82" r="25" fill="#18202a"/><text x="150" y="91" font-size="24" text-anchor="middle" fill="#fff">8</text><circle cx="202" cy="125" r="23" fill="#d9a51f"/><circle cx="96" cy="133" r="23" fill="#b92d39"/></g>'
   :'<g><path d="M92 46h110v78H92z" fill="#fff2" stroke="#fff9" stroke-width="3"/><path d="M108 65h78M108 84h54M108 103h67" stroke="#fff" stroke-width="7" stroke-linecap="round"/></g>';
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="'+palette[0]+'"/><stop offset="1" stop-color="'+palette[1]+'"/></linearGradient></defs><rect width="300" height="180" fill="url(#g)"/><circle cx="42" cy="25" r="85" fill="#fff" opacity=".07"/><circle cx="270" cy="160" r="100" fill="#fff" opacity=".06"/>'+motif+'</svg>');
 };
 const categoryArt=(category)=>{
  const name=String(category.name||"").toLocaleLowerCase();
  if(/pubg|ببجي/.test(name))return "https://shfliapiproject.s3.eu-central-1.amazonaws.com/prod/clients_files/images/v2/2025/12/21/09_46_23_1766310383039.webp";
  if(/free\s*fire|freefire|فري\s*فاير|فريفاير/.test(name))return "https://staticg.sportskeeda.com/editor/2022/02/fcc09-16441468734743-1920.jpg";
  if(/jawaker|جواكر/.test(name))return artSvg("cards");
  if(/بلياردو|billiard|pool/.test(name))return artSvg("billiards");
  return artSvg("default");
 };
 async function fetchCategories(){
  const sb=client();if(!sb?.functions)return;
  const {data,error}=await sb.functions.invoke("baran-order-gateway",{body:{action:"baran_storefront_categories"}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر تحميل أقسام المتجر");
  categories=Array.isArray(data.categories)?data.categories:[];
  render();
 }
 function openCategory(category){
  const main=document.querySelector("main");if(!main)return;
  const id="baranDynamicCategory_"+category.id;
  let section=document.getElementById(id);
  if(!section){
   section=node("section","hidden");section.id=id;section.dataset.baranCustomStorefront=category.id;section.dataset.baranPublicSection="true";
   const back=node("button","secondary baran-back-button","← العودة إلى أقسام الألعاب");back.type="button";back.addEventListener("click",()=>window.showSection?.("automaticGames",null));
   const hero=node("div","hero baran-dynamic-category-hero");hero.append(node("span","baran-auto-eyebrow","BARAN GAME"),node("h2","",category.name),node("p","","اختر الباقة المناسبة من المنتجات المتاحة"));
   const host=node("div","deposit-card baran-service-catalog baran-variable-products");host.setAttribute("aria-live","polite");
   section.append(back,hero,host);main.append(section);
  }
  window.showSection?.(id,null);
  window.loadBaranInstantApps?.();
 }
 function makeTile(category){
  const card=node("article","baran-dynamic-category-tile");
  const button=node("button","baran-dynamic-category-open");button.type="button";button.setAttribute("aria-label","فتح "+category.name);
  const art=node("div","baran-dynamic-category-art");
  const img=node("img","",undefined);img.src=categoryArt(category);img.alt=category.name;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
  img.addEventListener("error",()=>{img.src=artSvg(/بلياردو|billiard|pool/i.test(category.name)?"billiards":/جواكر|jawaker/i.test(category.name)?"cards":"default");},{once:true});
  art.append(img);
  const copy=node("div","baran-dynamic-category-copy");
  copy.append(node("strong","",category.name),node("small","",String(category.product_count||0)+" باقة متاحة"));
  button.append(art,copy,node("span","baran-dynamic-category-arrow","استعراض الباقات ←"));
  button.addEventListener("click",()=>openCategory(category));
  card.append(button);return card;
 }
 function render(){
  const section=document.getElementById("automaticGames");if(!section)return;
  const grid=section.querySelector(".baran-auto-games-grid");if(!grid)return;
  const heroTitle=section.querySelector(".baran-auto-hero h2");if(heroTitle)heroTitle.textContent="اختر لعبتك";
  const heroCopy=section.querySelector(".baran-auto-hero p");if(heroCopy)heroCopy.textContent="افتح اللعبة لتشاهد باقاتها وأسعارها المتاحة.";
  const search=section.querySelector(".baran-auto-search input");if(search){search.placeholder="ابحث عن لعبة أو قسم";if(!search.dataset.baranDynamicBound){search.addEventListener("input",()=>{const q=search.value.trim().toLocaleLowerCase();grid.querySelectorAll(".baran-dynamic-category-tile").forEach(card=>{card.hidden=!!q&&!card.textContent.toLocaleLowerCase().includes(q);});});search.dataset.baranDynamicBound="1";}}
  grid.replaceChildren();
  const gamesRoot=categories.find(c=>!c.parent_id&&String(c.name||"").trim()==="ألعاب");
  if(!gamesRoot){grid.append(node("div","baran-ia-empty","لا توجد ألعاب معتمدة للعرض حالياً."));return;}
  const children=categories.filter(c=>c.parent_id===gamesRoot.id);
  const directCount=Number(gamesRoot.direct_product_count||0);
  if(directCount>0)grid.append(makeTile(gamesRoot));
  children.forEach(child=>grid.append(makeTile(child)));
  if(!grid.children.length)grid.append(node("div","baran-ia-empty","لا توجد ألعاب معتمدة للعرض حالياً."));
 }
 function start(){
  const section=document.getElementById("automaticGames");
  if(section&&!document.getElementById("baranDynamicCategoryStyles")){
   const style=node("style");style.id="baranDynamicCategoryStyles";
   style.textContent=`
    #automaticGames .baran-auto-games-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important;align-items:stretch!important;width:100%!important}
    .baran-dynamic-category-tile{min-width:0;overflow:hidden;border:1px solid #73558b;border-radius:18px;background:linear-gradient(155deg,#24172f,#100d17);box-shadow:0 10px 24px #0005}
    .baran-dynamic-category-open{display:flex;width:100%;height:100%;min-width:0;flex-direction:column;align-items:stretch;gap:0;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;color:#fff!important;text-align:right!important}
    .baran-dynamic-category-art{height:clamp(125px,38vw,190px);overflow:hidden;background:#21172c}
    .baran-dynamic-category-art img{display:block;width:100%;height:100%;object-fit:cover;object-position:center 30%}
    .baran-dynamic-category-copy{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:12px 11px 5px}
    .baran-dynamic-category-copy strong{min-width:0;color:#fff;font-size:14px;font-weight:900;line-height:1.5}
    .baran-dynamic-category-copy small{flex:0 0 auto;color:#cbb6dc;font-size:10px}
    .baran-dynamic-category-arrow{display:block;margin:7px 10px 11px;padding:9px 10px;border:1px solid #a77bc966;border-radius:10px;background:linear-gradient(110deg,#38234b,#24172f);color:#e8d4f7;font-size:11px;font-weight:900;text-align:center}
    .baran-dynamic-category-tile[hidden]{display:none!important}
    .baran-dynamic-category-hero{margin-bottom:14px}
    @media(min-width:700px){#automaticGames .baran-auto-games-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:17px!important}.baran-dynamic-category-art{height:190px}}
    @media(max-width:360px){#automaticGames .baran-auto-games-grid{gap:8px!important}.baran-dynamic-category-copy{align-items:flex-start;flex-direction:column;padding:10px 9px 4px}.baran-dynamic-category-copy strong{font-size:13px}.baran-dynamic-category-arrow{margin:6px 8px 9px}}
   `;
   document.head.append(style);
  }
  fetchCategories().catch(error=>{const grid=document.querySelector("#automaticGames .baran-auto-games-grid");if(grid)grid.append(node("p","baran-ia-empty","تعذر تحديث الأقسام الديناميكية حالياً؛ الأقسام الحالية بقيت كما هي. "+(error.message||"")));});
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
 window.BaranStorefrontCatalog={refresh:fetchCategories,openCategory};
})();