(()=> {
 "use strict";
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const client=()=>window.baranSupabaseClient||(typeof sb!=="undefined"?sb:window.sb);
 let categories=[],liveGameCategories=[];
 const approvedGameKey=value=>{
  const name=String(value||"").normalize("NFKC").trim().toLocaleLowerCase().replace(/[ً-ْ]/g,"").replace(/[\s_-]+/g," ");
  if(/^(ببجي عرض(?: 🔥)?|pubg(?: mobile)?(?: offer)?(?: 🔥)?)$/i.test(name))return "pubg";
  if(/^(يلا لودو|yalla ludo)$/i.test(name))return "yalla-ludo";
  if(/^(جواكر|jawaker)$/i.test(name))return "jawaker";
  if(/^(فري فاير|free fire|freefire)$/i.test(name))return "freefire";
  if(/^(النجاة في السقيع|whiteout survival)$/i.test(name))return "whiteout-survival";
  if(/^(انتقام السلاطين|lords mobile)$/i.test(name))return "lords-mobile";
  if(/^(mobile legends|mobile legends bang bang)$/i.test(name))return "mobile-legends";
  if(/^(بلياردو|billiards?|pool)$/i.test(name))return "billiards";
  if(/^(لودو كلوب|ludo club)$/i.test(name))return "ludo-club";
  if(/^(ديلتا delta force|delta force)$/i.test(name))return "delta-force";
  return null;
 };
 async function fetchCategories(){
  const sb=client();if(!sb?.functions)return;
  const {data,error}=await sb.functions.invoke("baran-order-gateway",{body:{action:"baran_storefront_categories"}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر تحميل أقسام المتجر");
  categories=Array.isArray(data.categories)?data.categories:[];
  // Render the database-backed storefront immediately. The live supplier catalog
  // is enrichment only and must never hold the first customer-facing render.
  liveGameCategories=[];
  render();
  try{
   const live=await sb.functions.invoke("baran-order-gateway",{body:{action:"homscard_variable_catalog",catalog_section:"games"}});
   if(!live.error&&live.data?.success){
    const rows=[...(Array.isArray(live.data.products)?live.data.products:[]),...(Array.isArray(live.data.fixed_products)?live.data.fixed_products:[])];
    const ignored=/^(games?|gaming|ألعاب|العاب|game products?)$/i;
    const counts=new Map();
    const countedSupplierProducts=new Set();
    rows.forEach(product=>{
     const sku=String(product.supplier_sku||product.product_id||product.product_code||"").trim();
     if(sku&&countedSupplierProducts.has(sku))return;
     if(sku)countedSupplierProducts.add(sku);
     const raw=String(product.source_category||product.category||"").trim();
     if(!raw||ignored.test(raw)||/اتصالات|telecom|wallet|محافظ|تطبيقات|apps?/i.test(raw))return;
     const key=raw.toLocaleLowerCase();
     const current=counts.get(key)||{name:raw,count:0,image_url:""};
     current.count++;
     const productImage=String(product.image||"").trim();
     if(!current.image_url&&/^https:\/\//i.test(productImage))current.image_url=productImage;
     counts.set(key,current);
    });
    liveGameCategories=[...counts.values()];
    render();
   }
  }catch{liveGameCategories=[];}
 }
 function openCategory(category){
  const main=document.querySelector("main");if(!main)return;
  const id="baranDynamicCategory_"+category.id;
  let section=document.getElementById(id);
  if(!section){
   section=node("section","hidden");section.id=id;section.dataset.baranCustomStorefront=category.id;section.dataset.baranCustomCategoryName=category.name||"";section.dataset.baranPublicSection="true";
   const back=node("button","secondary baran-back-button","← العودة إلى أقسام المتجر");back.type="button";back.addEventListener("click",()=>window.showSection?.("automaticGames",null));
   section.dataset.baranCustomCategoryName=category.name||"";
   const hero=node("div","hero baran-dynamic-category-hero");hero.append(node("span","baran-auto-eyebrow","BARAN GAME"),node("h2","",category.name),node("p","","باقات "+category.name+" وقسائم الشحن"));
   const host=node("div","deposit-card baran-service-catalog baran-variable-products");host.setAttribute("aria-live","polite");
   section.append(back,hero,host);main.append(section);
  }
  window.showSection?.(id,null);
  window.loadBaranInstantApps?.();
 }
 function render(){
  const section=document.getElementById("automaticGames");if(!section)return;
  const grids=section.querySelectorAll(".baran-auto-games-grid");if(!grids.length)return;
  const primaryGrid=grids[0],secondaryGrid=grids[1]||grids[0];
  const heroTitle=section.querySelector(".baran-auto-hero h2");if(heroTitle)heroTitle.textContent="اختر لعبتك";
  const heroCopy=section.querySelector(".baran-auto-hero p");if(heroCopy)heroCopy.textContent="اضغط على اللعبة لعرض باقاتها وأسعارها.";
  const search=section.querySelector(".baran-auto-search input");if(search){search.placeholder="ابحث عن قسم أو لعبة أو منتج";if(!search.dataset.baranDynamicBound){search.addEventListener("input",()=>{const q=search.value.trim().toLocaleLowerCase();grids.forEach(grid=>grid.querySelectorAll(".baran-dynamic-game-card").forEach(card=>{card.hidden=!!q&&!card.textContent.toLocaleLowerCase().includes(q);}));});search.dataset.baranDynamicBound="1";}}
  grids.forEach(grid=>grid.replaceChildren());
  const gamesRoot=categories.find(c=>!c.parent_id&&String(c.name||"").trim()==="ألعاب");
  const parents=gamesRoot?[gamesRoot]:[];
  if(!parents.length)return;
  const gameArt=[
   {test:/pubg|ببجي/i,image:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg",mark:"PUBG"},
   {test:/free\s*fire|freefire|فري\s*فاير|فريفاير/i,image:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg",mark:"FREE FIRE"},
   {test:/جواكر|jawaker/i,image:"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 160 160%27%3E%3Ccircle cx=%2780%27 cy=%2780%27 r=%2776%27 fill=%27%23b88b48%27 stroke=%27%23f4d99a%27 stroke-width=%273%27/%3E%3Cpath d=%27M43 111V55l19 17 18-33 18 33 19-17v56z%27 fill=%27%23f7e7bd%27 stroke=%27%238e6129%27 stroke-width=%274%27/%3E%3Ctext x=%2780%27 y=%27137%27 text-anchor=%27middle%27 font-family=%27Arial%27 font-size=%2714%27 font-weight=%27900%27 fill=%27%23fff1ce%27%3EJAWAKER%3C/text%3E%3C/svg%3E",mark:"جواكر"},
   {test:/بلياردو|billiard|pool/i,image:"",mark:"🎱"}
  ];
  parents.forEach(parent=>{
   const children=categories.filter(c=>c.parent_id===parent.id);
   const candidates=[...children,...liveGameCategories.map(item=>({
    id:"games:"+encodeURIComponent(item.name),name:item.name,product_count:item.count,image_url:item.image_url||"",_liveGame:true
   }))].filter(item=>approvedGameKey(item.name));
   const gameKey=value=>{
    const name=String(value||"").normalize("NFKC").trim().toLocaleLowerCase();
    if(/pubg|ببجي|ببجى/i.test(name))return "pubg";
    if(/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(name))return "freefire";
    if(/jawaker|جواكر/i.test(name))return "jawaker";
    return "name:"+name;
   };
   const gamePriority=item=>{
    const name=String(item.name||"").normalize("NFKC").trim().toLocaleLowerCase();
    const key=gameKey(name);
    if(key==="pubg")return name==="pubg mobile"?0:/ببجي موبايل|ببجى موبايل/.test(name)?1:10;
    if(key==="freefire")return name==="free fire"?0:/^فري\s*فاير$/.test(name)?1:10;
    if(key==="jawaker")return name==="جواكر"?0:name==="jawaker"?1:10;
    return item._liveGame?20:0;
   };
   const grouped=new Map();
   candidates.forEach(item=>{
    const key=gameKey(item.name);
    const current=grouped.get(key)||[];
    current.push(item);grouped.set(key,current);
   });
   const games=[...grouped.values()].map(group=>
    group.sort((a,b)=>gamePriority(a)-gamePriority(b))[0]
   );
   const priority=item=>{const key=gameKey(item.name);if(key==="freefire")return 0;if(key==="pubg")return 1;return 2;};
   games.sort((a,b)=>priority(a)-priority(b)||String(a.name||"").localeCompare(String(b.name||""),"ar"));
   if(Number(parent.direct_product_count||0)>0&&!games.length){
    const direct=node("button","baran-dynamic-game-card","");direct.type="button";
    const art=node("span","baran-dynamic-game-art");art.append(node("span","baran-dynamic-game-mark","✦"));
    direct.append(art,node("strong","","كل منتجات "+parent.name),node("small","",String(parent.direct_product_count)+" منتج"));
    direct.addEventListener("click",()=>openCategory(parent));secondaryGrid.append(direct);
   }
   if(games.length){
    games.forEach(child=>{
     const button=node("button","baran-dynamic-game-card","");button.type="button";
     const art=node("span","baran-dynamic-game-art");
     const identity=String(child.name||"");
     const artwork=gameArt.find(item=>item.test.test(identity));
     const liveArtwork=liveGameCategories.find(item=>gameKey(item.name)===gameKey(identity))?.image_url||"";
     const imageUrl=artwork?.image||String(child.image_url||child.image||liveArtwork);
     if(imageUrl){
      const image=node("img","");image.src=imageUrl;image.alt=identity;image.loading="lazy";image.decoding="async";
      image.onerror=()=>{image.remove();art.classList.add("is-fallback");art.append(node("span","baran-dynamic-game-mark",artwork?.mark||identity));};
      art.append(image);
     }else{art.classList.add("is-fallback");art.append(node("span","baran-dynamic-game-mark",artwork?.mark||identity));}
     button.append(art,node("strong","",identity),node("small","",String(child.product_count||0)+" باقة"));
     button.addEventListener("click",()=>{
      // Free Fire has one canonical live storefront. Never create the legacy
      // dynamic category page for it; both navigation paths use #freeFireStore.
      if(gameKey(child.name)==="freefire"){
       window.showSection?.("freeFireStore",null);
       return;
      }
      openCategory(child);
     });
     const destination=["freefire","pubg"].includes(gameKey(child.name))?primaryGrid:secondaryGrid;
     destination.append(button);
    });
   }
  });
 }
 let categoryLoadStarted=false;
 function loadCategoriesWhenVisible(){
  const section=document.getElementById("automaticGames");
  if(!section||section.classList.contains("hidden")||categoryLoadStarted)return;
  categoryLoadStarted=true;
  fetchCategories().catch(error=>{
   categoryLoadStarted=false;
   const grid=document.querySelector("#automaticGames .baran-auto-games-grid");
   if(grid&&!grid.querySelector("[data-baran-category-load-error]")){
    const message=node("p","baran-ia-empty","تعذر تحديث الأقسام الديناميكية حالياً؛ الأقسام الحالية بقيت كما هي. "+(error.message||""));
    message.dataset.baranCategoryLoadError="true";
    grid.append(message);
   }
  });
 }
 function start(){
  const section=document.getElementById("automaticGames");
  if(section&&!document.getElementById("baranDynamicCategoryStyles")){
   const style=node("style");style.id="baranDynamicCategoryStyles";
   style.textContent="#automaticGames .baran-auto-games-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:14px!important}.baran-dynamic-game-card{display:flex;flex-direction:column;min-width:0;gap:9px;padding:0 0 13px;overflow:hidden;border:1px solid #76558f;border-radius:18px;background:linear-gradient(155deg,#2b1d38,#100c16 82%);color:#fff;text-align:right;font:inherit;box-shadow:0 10px 24px #0006}.baran-dynamic-game-card:active{transform:scale(.985)}.baran-dynamic-game-art{display:grid;place-items:center;width:100%;height:auto;min-height:0;aspect-ratio:4/3;overflow:hidden;background:radial-gradient(circle at 50% 30%,#69457f,#1b1325 72%)}.baran-dynamic-game-art img{display:block;width:100%;height:100%;min-height:0;object-fit:cover;object-position:center 30%}.baran-dynamic-game-art.is-fallback{background:radial-gradient(circle at 50% 25%,#8053a0,#20132d 72%)}.baran-dynamic-game-mark{padding:10px;color:#fff;font-size:clamp(20px,5vw,30px);font-weight:1000;text-shadow:0 3px 12px #000}.baran-dynamic-game-card>strong,.baran-dynamic-game-card>small{padding:0 13px}.baran-dynamic-game-card>strong{font-size:15px}.baran-dynamic-game-card>small{color:#d2bde2;font-size:12px}.baran-auto-hero{margin-bottom:12px}@media(min-width:700px){#automaticGames .baran-auto-games-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:18px!important}.baran-dynamic-game-art{aspect-ratio:5/4}}";
   document.head.append(style);
  }
  if(section){
   const observer=new MutationObserver(loadCategoriesWhenVisible);
   observer.observe(section,{attributes:true,attributeFilter:["class"]});
   loadCategoriesWhenVisible();
  }
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
 window.BaranStorefrontCatalog={refresh:fetchCategories,openCategory};
})();
