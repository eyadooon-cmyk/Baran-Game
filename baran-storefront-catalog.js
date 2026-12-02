(()=> {
 "use strict";
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const client=()=>window.baranSupabaseClient||(typeof sb!=="undefined"?sb:window.sb);
 let categories=[];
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
   const back=node("button","secondary baran-back-button","← العودة إلى أقسام المتجر");back.type="button";back.addEventListener("click",()=>window.showSection?.("automaticGames",null));
   const hero=node("div","hero baran-dynamic-category-hero");hero.append(node("span","baran-auto-eyebrow","BARAN GAME"),node("h2","",category.name),node("p","","المنتجات المعتمدة في هذا القسم"));
   const host=node("div","deposit-card baran-service-catalog baran-variable-products");host.setAttribute("aria-live","polite");
   section.append(back,hero,host);main.append(section);
  }
  window.showSection?.(id,null);
  window.loadBaranInstantApps?.();
 }
 function render(){
  const section=document.getElementById("automaticGames");if(!section)return;
  const grid=section.querySelector(".baran-auto-games-grid");if(!grid)return;
  const heroTitle=section.querySelector(".baran-auto-hero h2");if(heroTitle)heroTitle.textContent="اختر القسم الذي تريد تصفحه";
  const heroCopy=section.querySelector(".baran-auto-hero p");if(heroCopy)heroCopy.textContent="ألعاب وتطبيقات وخدمات رقمية — الأقسام التي تعتمدها الإدارة تظهر هنا تلقائياً.";
  const search=section.querySelector(".baran-auto-search input");if(search){search.placeholder="ابحث عن قسم أو لعبة أو منتج";if(!search.dataset.baranDynamicBound){search.addEventListener("input",()=>{const q=search.value.trim().toLocaleLowerCase();grid.querySelectorAll(".baran-dynamic-category-card").forEach(card=>{card.hidden=!!q&&!card.textContent.toLocaleLowerCase().includes(q);});});search.dataset.baranDynamicBound="1";}}
  grid.replaceChildren();
  const gamesRoot=categories.find(c=>!c.parent_id&&String(c.name||"").trim()==="ألعاب");
  const parents=gamesRoot?[gamesRoot]:[];
  if(!parents.length){grid.append(node("div","baran-ia-empty","لا توجد أقسام تحتوي على منتجات معتمدة حالياً."));return;}
  const gameArt=[
   {test:/pubg|ببجي/i,image:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg",mark:"PUBG"},
   {test:/free\s*fire|freefire|فري\s*فاير|فريفاير/i,image:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg",mark:"FREE FIRE"},
   {test:/جواكر|jawaker/i,image:"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 160 160%27%3E%3Ccircle cx=%2780%27 cy=%2780%27 r=%2776%27 fill=%27%23b88b48%27 stroke=%27%23f4d99a%27 stroke-width=%273%27/%3E%3Cpath d=%27M43 111V55l19 17 18-33 18 33 19-17v56z%27 fill=%27%23f7e7bd%27 stroke=%27%238e6129%27 stroke-width=%274%27/%3E%3Ctext x=%2780%27 y=%27137%27 text-anchor=%27middle%27 font-family=%27Arial%27 font-size=%2714%27 font-weight=%27900%27 fill=%27%23fff1ce%27%3EJAWAKER%3C/text%3E%3C/svg%3E",mark:"جواكر"},
   {test:/بلياردو|billiard|pool/i,image:"",mark:"🎱"}
  ];
  parents.forEach(parent=>{
   const children=categories.filter(c=>c.parent_id===parent.id);
   const card=node("article","baran-dynamic-category-card");
   const head=node("div","baran-dynamic-category-head");head.append(node("strong","",parent.name),node("small","",String(parent.product_count||0)+" منتج"));
   card.append(head);
   const games=children.length?children:[parent];
   if(Number(parent.direct_product_count||0)>0&&!children.length){
    const direct=node("button","baran-dynamic-game-card","");direct.type="button";
    const art=node("span","baran-dynamic-game-art");art.append(node("span","baran-dynamic-game-mark","✦"));
    direct.append(art,node("strong","","كل منتجات "+parent.name),node("small","",String(parent.direct_product_count)+" منتج"));
    direct.addEventListener("click",()=>openCategory(parent));card.append(direct);
   }
   if(children.length){
    const sub=node("div","baran-dynamic-games-grid");
    games.forEach(child=>{
     const button=node("button","baran-dynamic-game-card","");button.type="button";
     const art=node("span","baran-dynamic-game-art");
     const identity=String(child.name||"");
     const artwork=gameArt.find(item=>item.test.test(identity));
     const imageUrl=artwork?.image||String(child.image_url||child.image||"");
     if(imageUrl){
      const image=node("img","");image.src=imageUrl;image.alt=identity;image.loading="lazy";image.decoding="async";
      image.onerror=()=>{image.remove();art.classList.add("is-fallback");art.append(node("span","baran-dynamic-game-mark",artwork?.mark||identity));};
      art.append(image);
     }else{art.classList.add("is-fallback");art.append(node("span","baran-dynamic-game-mark",artwork?.mark||identity));}
     button.append(art,node("strong","",identity),node("small","",String(child.product_count||0)+" باقة"));
     button.addEventListener("click",()=>openCategory(child));sub.append(button);
    });
    card.append(sub);
   }
   grid.append(card);
  });
 }
 function start(){
  const section=document.getElementById("automaticGames");
  if(section&&!document.getElementById("baranDynamicCategoryStyles")){
   const style=node("style");style.id="baranDynamicCategoryStyles";
   style.textContent=".baran-dynamic-category-card{display:grid;align-content:start;gap:14px;min-width:0;padding:14px;border:1px solid #73558b;border-radius:19px;background:linear-gradient(145deg,#24172f,#100d17);color:#fff}.baran-dynamic-category-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.baran-dynamic-category-head strong{font-size:17px}.baran-dynamic-category-head small{color:#cbb6dc}.baran-dynamic-games-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.baran-dynamic-game-card{display:flex;flex-direction:column;min-width:0;gap:8px;padding:0 0 11px;overflow:hidden;border:1px solid #76558f;border-radius:16px;background:linear-gradient(155deg,#2b1d38,#100c16 82%);color:#fff;text-align:right;font:inherit;box-shadow:0 8px 20px #0005}.baran-dynamic-game-card:active{transform:scale(.98)}.baran-dynamic-game-art{display:grid;place-items:center;width:100%;height:auto;min-height:0;aspect-ratio:16/9;overflow:hidden;background:radial-gradient(circle at 50% 30%,#69457f,#1b1325 72%)}.baran-dynamic-game-art img{display:block;width:100%;height:100%;min-height:0;object-fit:cover;object-position:center 30%}.baran-dynamic-game-art.is-fallback{background:radial-gradient(circle at 50% 25%,#8053a0,#20132d 72%)}.baran-dynamic-game-mark{padding:10px;color:#fff;font-size:clamp(20px,5vw,30px);font-weight:1000;text-shadow:0 3px 12px #000}.baran-dynamic-game-card>strong,.baran-dynamic-game-card>small{padding:0 11px}.baran-dynamic-game-card>strong{font-size:14px}.baran-dynamic-game-card>small{color:#d2bde2;font-size:11px}.baran-dynamic-category-hero{margin-bottom:14px}@media(min-width:700px){.baran-dynamic-games-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}";
   document.head.append(style);
  }
  fetchCategories().catch(error=>{const grid=document.querySelector("#automaticGames .baran-auto-games-grid");if(grid)grid.append(node("p","baran-ia-empty","تعذر تحديث الأقسام الديناميكية حالياً؛ الأقسام الحالية بقيت كما هي. "+(error.message||"")));});
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
 window.BaranStorefrontCatalog={refresh:fetchCategories,openCategory};
})();
