/* BARAN GAME — read-only featured products for the home screen.
   Uses only the approved live fixed catalog. No order, wallet, price or supplier writes. */
(()=> {
  "use strict";
  const host=document.getElementById("baranHomeFeaturedGrid");
  if(!host)return;
  const client=()=>window.baranSupabaseClient||window.sb;
  const picks=[
    {scope:"pubg",amount:210,game:"PUBG",fallback:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg",fallbackIndex:0},
    {scope:"freefire",amount:530,game:"FreeFire",fallback:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg"},
    {scope:"pubg",amount:1188,game:"PUBG",fallback:"https://api.thinkview.vn/uploads/editor/eu1qwl6waaactxb.jpg",fallbackIndex:1},
    {scope:"freefire",amount:2200,game:"FreeFire",fallback:"https://dl.dir.freefiremobile.com/common/web_event/official2.ff.garena.all/202210/12bd8e3061aa30c9136889ddaa911392.jpg"}
  ];
  const node=(tag,cls,value)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
  const render=products=>{
    const verified=Array.isArray(products)?products.filter(p=>p&&p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0):[];
    const used=new Set();
    const cards=picks.map(pick=>{
      const candidates=verified.filter(p=>String(p.game_scope||"").toLowerCase()===pick.scope)
        .sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0));
      const hasAmount=p=>new RegExp("(^|[^0-9])"+pick.amount+"([^0-9]|$)").test(String((p.name||"")+" "+(p.product_code||"")).replace(/[،,]/g,""));
      const key=p=>String(p.product_code||p.product_id||p.name||"");
      const exact=candidates.find(p=>hasAmount(p)&&!used.has(key(p)));
      // Never substitute a different package quantity in a featured slot.
      // If the exact live SKU is missing, omit that card instead of showing 100/210 by fallback.
      const product=exact;
      if(product)used.add(key(product));
      return {pick,product};
    }).filter(item=>item.product);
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
      const priceNode=node("span","baran-home-featured-price");priceNode.append(node("span","baran-home-featured-price-value",label),node("span","baran-home-featured-cart","🛒"));
      card.setAttribute("aria-label",(product.name||product.product_code)+" — "+label+" — شراء");
      card.append(image,name,priceNode);
      card.addEventListener("click",()=>{
        const targetSection=pick.game==="PUBG"?"pubgStore":"freeFireStore";
        // The checkout panel lives inside the game section. Open that section first;
        // otherwise showSection keeps its parent hidden and the checkout appears empty.
        if(typeof window.showSection==="function")window.showSection(targetSection,null);
        if(typeof window.baranSelectGamePackage==="function")window.baranSelectGamePackage(pick.game,product);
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
  // Home sections are authored in their final visual order in index.html.
  // Avoid post-paint DOM moves that create cumulative layout shift on mobile.
  void load();
})();
