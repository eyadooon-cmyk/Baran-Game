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
  parents.forEach(parent=>{
   const children=categories.filter(c=>c.parent_id===parent.id);
   const card=node("article","baran-dynamic-category-card");
   const head=node("div","baran-dynamic-category-head");head.append(node("strong","",parent.name),node("small","",String(parent.product_count||0)+" منتج"));
   card.append(head);
   if(Number(parent.direct_product_count||0)>0){
    const direct=node("button","baran-dynamic-category-link","كل منتجات "+parent.name);direct.type="button";direct.addEventListener("click",()=>openCategory(parent));card.append(direct);
   }
   if(children.length){
    const sub=node("div","baran-dynamic-subcategories");
    children.forEach(child=>{
     const button=node("button","baran-dynamic-category-link",child.name+" · "+Number(child.product_count||0));button.type="button";button.addEventListener("click",()=>openCategory(child));sub.append(button);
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
   style.textContent=".baran-dynamic-category-card{display:grid;align-content:start;gap:12px;min-width:0;padding:16px;border:1px solid #73558b;border-radius:17px;background:linear-gradient(145deg,#24172f,#100d17);color:#fff}.baran-dynamic-category-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.baran-dynamic-category-head strong{font-size:17px}.baran-dynamic-category-head small{color:#cbb6dc}.baran-dynamic-subcategories{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.baran-dynamic-category-link{min-width:0;padding:10px;border:1px solid #654b78;border-radius:11px;background:#30213c;color:#fff;text-align:center;font:inherit;font-size:12px;font-weight:700}.baran-dynamic-category-link:active{transform:scale(.98)}.baran-dynamic-category-hero{margin-bottom:14px}";
   document.head.append(style);
  }
  fetchCategories().catch(error=>{const grid=document.querySelector("#automaticGames .baran-auto-games-grid");if(grid)grid.append(node("p","baran-ia-empty","تعذر تحديث الأقسام الديناميكية حالياً؛ الأقسام الحالية بقيت كما هي. "+(error.message||"")));});
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
 window.BaranStorefrontCatalog={refresh:fetchCategories,openCategory};
})();
