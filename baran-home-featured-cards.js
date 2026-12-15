/* BARAN GAME — read-only featured products for the home screen.
   Uses only the approved live fixed catalog. No order, wallet, price or supplier writes. */
(()=> {
  "use strict";
  const host=document.getElementById("baranHomeFeaturedGrid");
  if(!host)return;
  const client=()=>window.baranSupabaseClient||window.sb;
  const picks=[
    {code:/^PUBG_MOBILE_210_UC$/i,game:"PUBG",fallback:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg"},
    {code:/^FREEFIRE_LIVE_583$/i,game:"FreeFire",fallback:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg"},
    {code:/^PUBG_MOBILE_1188_UC$/i,game:"PUBG",fallback:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg"},
    {code:/^FREEFIRE_LIVE_2420$/i,game:"FreeFire",fallback:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg"}
  ];
  const node=(tag,cls,value)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
  const render=products=>{
    const verified=Array.isArray(products)?products.filter(p=>p&&p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0):[];
    const cards=picks.map(pick=>({pick,product:verified.find(p=>pick.code.test(String(p.product_code||"")))})).filter(item=>item.product);
    host.replaceChildren();
    if(!cards.length){host.append(node("p","baran-home-featured-status","لا توجد حالياً باقات ألعاب بأسعار معتمدة للعرض."));return;}
    cards.forEach(({pick,product})=>{
      const card=node("button","baran-home-featured-card");card.type="button";
      const image=node("img","baran-home-featured-art");const candidate=typeof product.image==="string"&&/^https:\/\//i.test(product.image)?product.image:pick.fallback;
      image.src=candidate;image.alt=product.name||product.product_code||"منتج ألعاب";image.loading="lazy";image.decoding="async";
      image.addEventListener("error",()=>{if(image.src!==pick.fallback)image.src=pick.fallback;else image.hidden=true;},{once:true});
      const name=node("span","baran-home-featured-name",product.name||product.product_code);
      const price=Number(product.price_syp);
      const label=price.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س";
      const priceNode=node("span","baran-home-featured-price",label);
      card.setAttribute("aria-label",(product.name||product.product_code)+" — "+label+" — شراء");
      card.append(image,name,priceNode);
      card.addEventListener("click",()=>{
        if(typeof window.baranSelectGamePackage==="function")window.baranSelectGamePackage(pick.game,product);
        else if(typeof window.showSection==="function")window.showSection(pick.game==="PUBG"?"pubgStore":"freeFireStore",null);
      });
      host.append(card);
    });
  };
  const waitForClient=async()=>{
    for(let attempt=0;attempt<80;attempt++){
      const sb=client();
      if(sb?.functions)return sb;
      await new Promise(resolve=>window.setTimeout(resolve,125));
    }
    throw new Error("storefront client did not become ready");
  };
  const load=async()=>{
    try{
      const sb=await waitForClient();
      const {data,error}=await sb.functions.invoke("baran-order-gateway",{body:{action:"homscard_variable_catalog",catalog_section:"games"}});
      if(error||data?.success!==true||!Array.isArray(data.fixed_products))throw error||new Error(data?.error||"live game catalog unavailable");
      render(data.fixed_products);
    }catch(error){
      console.warn("BARAN featured catalog is temporarily unavailable:",error);
      host.replaceChildren(node("p","baran-home-featured-status","تعذر تحديث المنتجات المعتمدة الآن؛ لن نعرض أسعاراً قديمة."));
    }
  };
  document.addEventListener("click",event=>{
    const target=event.target?.closest?.("[data-baran-home-featured-target]");
    if(!target||target.dataset.baranHomeFeaturedTarget!=="automaticGames")return;
    if(typeof window.showSection==="function")window.showSection("automaticGames",null);
  });
  const search=document.querySelector("#home .baran-home-search-wrap");
  const account=document.querySelector("#home .baran-home-account");
  const promise=document.querySelector("#home .baran-home-promise");
  const benefits=document.querySelector("#home .baran-reference-benefits");
  if(search&&benefits){
    benefits.after(search);
    if(account)search.after(account);
    if(promise)(account||search).after(promise);
  }
  void load();
})();
