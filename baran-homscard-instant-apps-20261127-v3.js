(function(){
  "use strict";
  const GATEWAY="baran-order-gateway";
  const ROOT_ID="baranInstantAppsRoot";
  const observedSections=new WeakSet();
  const catalogPromises=new Map(),catalogLoadedAt=new Map(),catalogDataByScope=new Map();
  let activeProduct=null,quantity=100,quote=null,quoteTimer=null,quoteSequence=0,paymentCurrency="SYP",activeRequestId=null,lastOrderId=null,pollTimer=null,pollCount=0,orderSubmitted=false;
  const CATALOG_CACHE_PREFIX="baran_homscard_catalog_section_v2_";
  const CATALOG_CACHE_TTL=2*60*1000;
  // Free Fire memberships are independent local fixed products; missing gem SKUs must not hide them.
  const CATALOG_CACHE_MAX_AGE=10*60*1000;
  const catalogScopeForCategory=category=>({"PUBG Mobile":"pubg","Free Fire":"freefire","جواكر":"jawaker","تطبيقات":"apps","كتالوج الألعاب الكامل":"games"}[category]||(String(category||"").startsWith("custom:games:")?"games":(String(category||"").startsWith("custom:")?String(category).slice(7):null)));
  function restoreCatalogCache(category){
    const scope=catalogScopeForCategory(category);
    if(!scope)return false;
    try{
      const cached=JSON.parse(sessionStorage.getItem(CATALOG_CACHE_PREFIX+scope)||"null");
      const age=Date.now()-Number(cached?.savedAt);
      if(!cached||!Number.isFinite(age)||age<0||age>CATALOG_CACHE_MAX_AGE)return false;
      const scopedData={
        products:Array.isArray(cached.products)?cached.products:[],
        appProducts:Array.isArray(cached.appProducts)?cached.appProducts:[],
        fixedGameProducts:Array.isArray(cached.fixedGameProducts)?cached.fixedGameProducts.filter(p=>p&&((p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0)||p.price_review_required===true)).map(p=>({...p,price_verified_live:false,price_review_required:true})):[],
        categoryName:String(cached.categoryName||"")
      };
      catalogDataByScope.set(scope,scopedData);
      catalogLoadedAt.set(scope,Number(cached.savedAt));
      return true;
    }catch{return false;}
  }
  const $=(id)=>document.getElementById(id);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const money=(v)=>{const n=Number(v);if(!Number.isFinite(n))return "—";if(n>0&&n<1e-12)return "<0.000000000001";return n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:12});};
  // HomsCard catalog_group + a verified supplier mapping are the source of truth.
  // Never gate newly selected products by historical product-code allowlists.
  const isSelectedHomsCardProduct=p=>p?.preview_only!==true&&typeof p?.product_code==="string"&&p.product_code.length>0&&
    ["homscard_fixed","homscard_variable"].includes(String(p.catalog_group||""));
  const isApprovedFixedGame=p=>p?.product_type==="package"&&p.catalog_group==="homscard_fixed"&&isSelectedHomsCardProduct(p);
  const isApprovedFixedFreeFire=p=>isApprovedFixedGame(p)&&String(p.game_scope||"").toLowerCase()==="freefire";
  const hasSavedSypPrice=(p)=>{const syp=Number(p?.price_syp??p?.sale_unit_syp);return Number.isFinite(syp)&&syp>0;};
  const productUnitPrice=(p)=>{const syp=Number(p?.price_syp??p?.sale_unit_syp);const digits=String(p?.product_type||"").toLowerCase()==="quantity"?6:2;return Number.isFinite(syp)&&syp>0?syp.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits})+" ل.س":"السعر قيد التجهيز";};
  function appendPriceDisplay(node,product,label,reviewText){
    node.replaceChildren(el("small","",label));
    const syp=Number(product?.price_syp??product?.sale_unit_syp);
    if(Number.isFinite(syp)&&syp>0){
      const digits=String(product?.product_type||"").toLowerCase()==="quantity"?6:2;
      const stack=el("div","baran-ia-price-stack");
      const row=el("div","baran-ia-price-row");
      row.append(el("strong","baran-ia-price-value",syp.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits})),el("span","baran-ia-price-currency","ل.س"));
      stack.append(row);node.append(stack);
      if(reviewText)node.append(el("small","baran-ia-price-pending",reviewText));
      return;
    }
    node.append(el("span","baran-ia-price-pending",reviewText||"السعر قيد التجهيز"));
  }
  const safeImage=(value)=>{try{const u=new URL(String(value||""));return u.protocol==="https:"?u.href:"";}catch{return "";}};
  async function readFunctionErrorPayload(error){
    const response=error?.context;
    if(!response||typeof response.clone!=="function")return null;
    try{
      const payload=await response.clone().json();
      return payload&&typeof payload==="object"?payload:null;
    }catch{return null;}
  }
  async function invoke(body){
    if(!window.baranSupabaseClient?.functions)throw new Error("خدمة الكتالوج غير جاهزة. حدّث الصفحة وحاول مجدداً.");
    const {data,error}=await window.baranSupabaseClient.functions.invoke(GATEWAY,{body});
    if(error){
      const status=Number(error?.context?.status||error?.status||0);
      const payload=await readFunctionErrorPayload(error);
      const serverMessage=String(payload?.error||payload?.message||data?.error||"");
      const insufficient=status===402||/رصيد.{0,30}(غير كاف|لا يكفي)|insufficient funds|insufficient balance/i.test(serverMessage);
      const message=insufficient?"رصيد محفظتك غير كافٍ لشراء هذه الباقة. اشحن رصيدك ثم أعد المحاولة.":status===503?"تعذر التحقق من رصيد محفظتك حالياً. لم يتم إنشاء طلب أو خصم أي رصيد.":serverMessage||String(error.message||"تعذر الاتصال بخدمة الشحن.");
      throw new Error(message.replace(/Homs\s*Card|حمص\s*كارد/gi,"BARAN GAME").replace(/homscard/gi,"BARAN GAME"));
    }
    if(!data?.success){const message=String(data?.error||"تعذر تحميل البيانات المطلوبة.");throw new Error(message.replace(/Homs\s*Card|حمص\s*كارد/gi,"BARAN GAME").replace(/homscard/gi,"BARAN GAME"));}
    return data;
  }
  function checkoutGameTerms(product){
    const identity=[product?.product_code,product?.source_category,product?.name,product?.category].join(" ").toLocaleLowerCase("en");
    if(/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(identity))return {name:"Free Fire",currency:"جواهر"};
    if(/pubg|ببجي|ببجى/i.test(identity))return {name:"PUBG Mobile",currency:"شدات UC"};
    return null;
  }
  function checkoutSuccessLabel(product){
    const terms=checkoutGameTerms(product);
    return terms?"تم شحن "+terms.currency+" "+terms.name+" بنجاح":"تم الشحن بنجاح";
  }
  function checkoutResultMessage(product,data){
    const terms=checkoutGameTerms(product);
    if(!terms)return String(data?.message||("حالة الطلب: "+(data?.status||"قيد التحقق")+" · رقم الطلب: "+(data?.order_id||"—")));
    const status=String(data?.status||"pending").toLowerCase();
    const order=data?.order_id?" · رقم الطلب: "+data.order_id:"";
    if(status==="completed")return "تم شحن "+terms.currency+" "+terms.name+" بنجاح"+order;
    if(status==="rejected")return "تعذر إتمام شحن "+terms.currency+" "+terms.name+". راجع حالة الطلب أو الدعم"+order;
    if(terms.name==="Free Fire")return "تم استلام طلب شحن جواهر Free Fire، والحالة: "+status+order;
    return "تم استلام طلب شحن "+terms.currency+" "+terms.name+"، والحالة: "+status+order;
  }
  function showMessage(node,message,isError){node.textContent=message;node.classList.toggle("is-error",!!isError);node.classList.toggle("is-ok",!isError);}
  function sortFreeFireProducts(items){
    const digits=value=>String(value??"").replace(/[٠-٩۰-۹]/g,char=>{
      const arabic="٠١٢٣٤٥٦٧٨٩",persian="۰۱۲۳۴۵۶۷۸۹";
      const a=arabic.indexOf(char);return String(a>=0?a:persian.indexOf(char));
    });
    const amount=p=>Number((digits(p.name||"").match(/[0-9][0-9,]*/)?.[0]||"").replace(/,/g,""))||0;
    const group=p=>{
      const name=String(p.name||"").toLocaleLowerCase("ar");
      if(/جوهرة|جواهر|diamond|\bjewel\b/.test(name))return 0;
      if(/عضوية.*أسبوع|عضوية.*اسبوع|weekly/.test(name))return 1;
      if(/عضوية.*شهر|monthly/.test(name))return 2;
      if(/ترقية.*مستوى|المستوى|level\s*up/.test(name))return 3;
      return 4;
    };
    return [...items].sort((a,b)=>{
      const ga=group(a),gb=group(b);if(ga!==gb)return ga-gb;
      if(ga===0)return amount(a)-amount(b);
      if(ga===3){
        const priceA=Number(a.price_usd??a.sale_unit_usd??Infinity);
        const priceB=Number(b.price_usd??b.sale_unit_usd??Infinity);
        if(priceA!==priceB)return priceA-priceB;
        return amount(a)-amount(b);
      }
      if(ga===4)return Number(a.sort_order??Infinity)-Number(b.sort_order??Infinity);
      return 0;
    });
  }
  function renderCatalog(host,category,scopedData){
    if(!host)return;
    const catalog=scopedData||catalogDataByScope.get(catalogScopeForCategory(category))||{products:[],appProducts:[],fixedGameProducts:[]};
    host.replaceChildren();
    const gameCategories=new Set(["pubg","pubg mobile","ببجي","ببجي موبايل","ببجي تركية","ببجي عرض 🔥","free fire","freefire","فري فاير","فريفاير","mobile legends","mobile legends bang bang","النجاة في السقيع","انتقام السلاطين","بلياردو","billiards","pool","ديلتا delta force","delta force","روبلكس","roblox","لودو كلوب","يلا لودو","جواكر","games","game"]);
    const appCategories=new Set(["تطبيقات","apps","app","applications","ddlive","imo","iptv","livu","look","meyo","mixu","sugo tr","tumile","watch","yalla live","netflix","شاهد vip","نجوم تيلجرام"]);
    const isCustomCategory=String(category||"").startsWith("custom:");
    const customGameName=isCustomCategory&&String(category).startsWith("custom:games:")?decodeURIComponent(String(category).slice("custom:games:".length)):"";
    const isFixedGame=category==="PUBG Mobile"||category==="Free Fire";
    const isJawakerCatalog=category==="جواكر";
    const selectedFixedGames=catalog.fixedGameProducts.filter(p=>isSelectedHomsCardProduct(p)||p?.preview_only===true);
    const fixedSkuSet=new Set(catalog.fixedGameProducts.map(p=>String(p.supplier_sku||"")).filter(Boolean));
    const catalogGameProducts=catalog.products.filter(p=>!fixedSkuSet.has(String(p.product_id||"")));
    const selectedVariableGames=catalog.products.filter(p=>(isSelectedHomsCardProduct(p)||p?.preview_only===true)&&p.catalog_group==="homscard_variable");
    const variableGameMatches=(p,pattern)=>pattern.test(String(p.source_category||p.category||"")+" "+String(p.name||"")+" "+String(p.game_scope||""));
    const freeFireGameMatches=p=>isApprovedFixedFreeFire(p)||(p?.preview_only===true&&variableGameMatches(p,/(free\s*fire|freefire|فري\\s*فاير|فريفاير)/i));
    const sourceProducts=isCustomCategory
      ?[...catalogGameProducts,...catalog.appProducts,...catalog.fixedGameProducts]
      :isFixedGame
        ?[...selectedFixedGames.filter(p=>category==="PUBG Mobile"
            ?variableGameMatches(p,/(pubg|ببجي)/i)
            :freeFireGameMatches(p)),
          ...selectedVariableGames.filter(p=>category==="PUBG Mobile"
            ?variableGameMatches(p,/(pubg|ببجي)/i)
            :variableGameMatches(p,/(free\s*fire|freefire|فري\s*فاير|فريفاير)/i))]
        :isJawakerCatalog
          ?[...selectedFixedGames.filter(p=>isSelectedHomsCardProduct(p)&&variableGameMatches(p,/(jawaker|جواكر)/i)),
            ...selectedVariableGames.filter(p=>variableGameMatches(p,/(jawaker|جواكر)/i))]
          :category==="تطبيقات"?catalog.appProducts:catalog.products;
    let visibleProducts=sourceProducts.filter(p=>{
      if(isCustomCategory){
        if(!p)return false;
        if(customGameName){
          const identity=String(p.source_category||p.category||"")+" "+String(p.name||"");
          return identity.toLocaleLowerCase().includes(customGameName.toLocaleLowerCase())&&
            ((isSelectedHomsCardProduct(p)&&Number(p.price_usd??p.sale_unit_usd)>0&&Number(p.price_syp??p.sale_unit_syp)>0)||p.preview_only===true);
        }
        return (isSelectedHomsCardProduct(p)&&Number(p.price_usd??p.sale_unit_usd)>0&&Number(p.price_syp??p.sale_unit_syp)>0)||p.preview_only===true;
      }
      if(isFixedGame){
        if(p?.preview_only===true)return category==="PUBG Mobile"
          ?variableGameMatches(p,/(pubg|ببجي)/i)
          :variableGameMatches(p,/(free\s*fire|freefire|فري\\s*فاير|فريفاير)/i);
        return isSelectedHomsCardProduct(p)&&((Number(p.price_usd)>0&&Number(p.price_syp)>0)||p.price_review_required===true);
      }
      const source=String(p.source_category||p.category||"").trim().toLocaleLowerCase("en");
      const normalized=source.replace(/^ال/,"");
      const identity=source+" "+String(p.name||"");
      const isPubg=/pubg|ببجي|ببجى/i.test(identity);
      const isFreeFire=/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(identity);
      const isJawaker=String(p.product_code||"").startsWith("JAWAKER_")||String(p.product_id||"")==="865"||normalized==="جواكر"||/jawaker|جواكر/i.test(String(p.name||""));
      const isApp=normalized.startsWith("تطبيقات")||appCategories.has(normalized)||appCategories.has(source);
      const isGame=gameCategories.has(normalized)||isPubg||isFreeFire;
      if(category==="PUBG Mobile")return isPubg&&!isFreeFire;
      if(category==="Free Fire")return isFreeFire;
      if(category==="ألعاب")return isGame&&!isJawaker;
      if(category==="جواكر")return isJawaker;
      if(category==="تطبيقات")return isApp&&!isGame&&!isJawaker;
      if(category==="محافظ")return normalized==="محافظ";
      return false;
    });
    if(category==="Free Fire"||(isCustomCategory&&/free\s*fire|freefire|فري\s*فاير|فريفاير/i.test(String(catalog.categoryName||""))))visibleProducts=sortFreeFireProducts(visibleProducts);
    host.hidden=false;
    const sectionTitle=isCustomCategory?(customGameName||catalog.categoryName||"منتجات القسم"):category==="محافظ"?"خدمات المحافظ الرقمية":category==="ألعاب"?"باقات الألعاب":category==="PUBG Mobile"?"باقات PUBG MOBILE":category==="Free Fire"?"باقات Free Fire":category==="جواكر"?"منتجات جواكر":"التطبيقات والخدمات الرقمية";
    const sectionDescription=category==="ألعاب"?"باقات الألعاب المعتمدة في متجر باران.":category==="PUBG Mobile"?"كتالوج PUBG MOBILE المباشر من BARAN GAME.":category==="Free Fire"?"كتالوج Free Fire المباشر من BARAN GAME.":category==="جواكر"?"باقات جواكر المعتمدة في متجر باران.":"";
    const head=el("div","baran-ia-heading");
    const copy=el("div");copy.append(el("span","baran-ia-kicker","BARAN GAME"),el("h3","",sectionTitle),el("p","",sectionDescription));
    head.append(copy,el("span","baran-ia-count",visibleProducts.length+" منتج"));
    host.append(head);
    if(!visibleProducts.length){host.append(el("div","baran-ia-empty","لا توجد منتجات متاحة حالياً ضمن هذا القسم. يتم تحديث الكتالوج مباشرة عند توفر باقات جديدة."));return;}
    const grid=el("div","baran-ia-grid");
    visibleProducts.forEach(p=>{
      const card=el("article","baran-ia-card");
      const art=el("div","baran-ia-art");
      const image=safeImage(p.image);
      if(image){const img=el("img");img.src=image;img.alt=p.name;img.loading="lazy";img.onerror=()=>{img.remove();art.append(el("span","baran-ia-placeholder","✦"));};art.append(img);}
      else art.append(el("span","baran-ia-placeholder","✦"));
      const body=el("div","baran-ia-card-body");
      body.append(el("small","baran-ia-category",String(p.source_category||p.category||"منتج")));
      body.append(el("h4","",p.name),el("p","baran-ia-range",
        p.product_type==="package"?"باقة ثابتة":
        Number.isSafeInteger(Number(p.min_quantity))&&Number.isSafeInteger(Number(p.max_quantity))&&Number(p.min_quantity)>0
          ?"الكمية: "+Number(p.min_quantity).toLocaleString("en-US")+" – "+Number(p.max_quantity).toLocaleString("en-US")
          :"حدود الكمية قيد المراجعة"));
      const price=el("div","baran-ia-unit");
      const needsPriceReview=p.price_review_required===true&&p.price_verified_live!==true;
      const statusText=p.availability_state==="unavailable"?"غير متاح مؤقتاً":p.availability_state==="unverified"?"التوفر قيد التحقق":needsPriceReview&&!hasSavedSypPrice(p)?"السعر قيد التجهيز":null;
      appendPriceDisplay(price,p,(isFixedGame||isJawakerCatalog)?"السعر بالليرة السورية الجديدة":needsPriceReview?"حالة التسعير":"سعر الوحدة بالليرة السورية الجديدة",statusText);
      const button=el("button","baran-ia-buy","عرض التفاصيل");
      button.type="button";button.addEventListener("click",()=>openProductDetails(p));
      body.append(price,button);card.append(art,body);grid.append(card);
    });
    host.append(grid);
  }
  function applyCatalogSectionData(scope,data){
    const scopedData={
      products:(["jawaker","games"].includes(scope)||/^[0-9a-f-]{36}$/i.test(scope))&&Array.isArray(data.products)?data.products:[],
      appProducts:(scope==="apps"||/^[0-9a-f-]{36}$/i.test(scope))&&Array.isArray(data.app_products)?data.app_products:[],
      fixedGameProducts:(["pubg","freefire","jawaker","games"].includes(scope)||/^[0-9a-f-]{36}$/i.test(scope))&&Array.isArray(data.fixed_products)
        ?data.fixed_products.filter(p=>p&&((p.price_verified_live===true&&Number(p.price_usd)>0&&Number(p.price_syp)>0)||p.price_review_required===true)).map(p=>({...p,price_review_required:p.price_verified_live!==true})):[],
      categoryName:String(data.category_name||(scope==="games"?"كتالوج الألعاب الكامل":""))
    };
    catalogDataByScope.set(scope,scopedData);
    return scopedData;
  }
  async function refreshCatalog(category){
    const scope=catalogScopeForCategory(category);
    if(!scope)throw new Error("قسم الكتالوج غير معروف.");
    if(catalogPromises.has(scope))return catalogPromises.get(scope);
    const pending=(async()=>{
      const attempts=scope==="freefire"?3:1;
      let lastError=null;
      for(let attempt=0;attempt<attempts;attempt++){
        try{
          const data=await invoke({action:"homscard_variable_catalog",catalog_section:scope});
          if(!data||data.success===false)throw new Error(data?.error||"تعذر تحميل هذا القسم.");
          const fixedRows=Array.isArray(data.fixed_products)?data.fixed_products:[];
          // Render each independently verified Free Fire product. Missing gem SKUs
          // must not suppress legacy weekly/monthly memberships from the local catalog.
          const scopedData=applyCatalogSectionData(scope,data);
          const savedAt=Date.now();
          catalogLoadedAt.set(scope,savedAt);
          try{sessionStorage.setItem(CATALOG_CACHE_PREFIX+scope,JSON.stringify({savedAt,...scopedData}));}catch{}
          return scopedData;
        }catch(error){
          lastError=error;
          if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,1800));
        }
      }
      throw lastError||new Error("تعذر تحميل كتالوج Free Fire كاملاً.");
    })().finally(()=>catalogPromises.delete(scope));
    catalogPromises.set(scope,pending);
    return pending;
  }
  async function loadCatalog(host,category){
    if(!host)return;
    const scope=catalogScopeForCategory(category);
    if(!scope){host.replaceChildren(el("div","baran-ia-empty","هذا القسم غير متاح حالياً."));return;}
    // Free Fire always refreshes live verification, but verified memberships remain
    // visible independently when one or more current gem SKUs are absent.
    const liveOnly=scope==="freefire";
    const restored=restoreCatalogCache(category);
    const memoryData=catalogDataByScope.get(scope);
    const scopedData=restored?catalogDataByScope.get(scope):memoryData;
    const hasCache=!!scopedData;
    const loadedAt=catalogLoadedAt.get(scope)||0;
    if(hasCache){const displayData=liveOnly?{...scopedData,fixedGameProducts:scopedData.fixedGameProducts.map(p=>({...p,price_verified_live:false,price_review_required:true}))}:scopedData;renderCatalog(host,category,displayData);if(liveOnly)host.prepend(el("div","baran-ia-empty","نعرض المنتجات المحفوظة من آخر تحقق ناجح. الأسعار والشراء يخضعان للتحقق المباشر قبل أي طلب."));}
    else host.replaceChildren(
      el("div","baran-ia-empty",liveOnly?"جارٍ تحميل كتالوج Free Fire المباشر…":"جارٍ تحميل الكتالوج…"),
      ...Array.from({length:6},()=>{const skeleton=el("div","baran-ia-skeleton");skeleton.setAttribute("aria-hidden","true");return skeleton;})
    );
    if(hasCache&&!liveOnly&&Date.now()-loadedAt<CATALOG_CACHE_TTL)return;
    try{const freshData=await refreshCatalog(category);if(host.isConnected)renderCatalog(host,category,freshData);}
    catch(error){if(!hasCache)host.replaceChildren(el("div","baran-ia-empty",liveOnly?"تعذر التحقق من منتجات Free Fire حالياً. أعد المحاولة بعد قليل.":"تعذر تحديث المنتجات الآن. يرجى إعادة المحاولة بعد قليل."));else if(liveOnly)host.prepend(el("div","baran-ia-empty","تعذر تحديث الكتالوج المباشر حالياً. المنتجات المعروضة من آخر تحقق ناجح، والسعر والشراء لا يعتمدان إلا بعد تحقق مباشر جديد."));}
  }
  function ensureModal(){
    let modal=$(ROOT_ID);if(modal)return modal;
    modal=el("div","baran-ia-overlay");modal.id=ROOT_ID;modal.hidden=true;
    const panel=el("section","baran-ia-modal");panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","baranIaTitle");
    const top=el("div","baran-ia-modal-top");top.append(el("span","baran-ia-kicker","BARAN GAME · CHECKOUT"));
    const close=el("button","baran-ia-close","×");close.type="button";close.setAttribute("aria-label","إغلاق");close.addEventListener("click",closeCheckout);top.append(close);
    const title=el("h3","","إتمام الشراء");title.id="baranIaTitle";
    const summary=el("div","baran-ia-product-summary");summary.id="baranIaProduct";
    const details=el("div","baran-ia-details");details.id="baranIaDetails";
    const detailImage=el("div","baran-ia-detail-image");detailImage.id="baranIaDetailImage";
    const detailName=el("h4","","");detailName.id="baranIaDetailName";
    const detailDescription=el("p","baran-ia-detail-description","");detailDescription.id="baranIaDetailDescription";
    const detailPrice=el("div","baran-ia-detail-price","");detailPrice.id="baranIaDetailPrice";
    const detailLimits=el("p","baran-ia-detail-limits","");detailLimits.id="baranIaDetailLimits";
    const detailTarget=el("p","baran-ia-detail-target","");detailTarget.id="baranIaDetailTarget";
    const detailsBuy=el("button","baran-ia-details-buy","شراء الآن");detailsBuy.type="button";detailsBuy.disabled=true;detailsBuy.title="مراجعة باقة ثابتة معتمدة";detailsBuy.addEventListener("click",()=>{if(isApprovedFixedGame(activeProduct)||isSelectedHomsCardProduct(activeProduct))openCheckout(activeProduct);});
    details.append(detailImage,detailName,detailDescription,detailPrice,detailLimits,detailTarget,detailsBuy);
    const form=el("div","baran-ia-form");form.id="baranIaForm";form.hidden=true;
    const idLabel=el("label","","بيانات الحساب");idLabel.htmlFor="baranIaPlayer";
    const player=document.createElement("input");player.id="baranIaPlayer";player.type="text";player.autocomplete="off";player.inputMode="text";player.placeholder="أدخل معرّف الحساب";player.maxLength=100;player.dir="ltr";
    const qtyLabel=el("label","","الكمية المطلوبة");qtyLabel.htmlFor="baranIaQuantity";
    const qtyRow=el("div","baran-ia-quantity-row");
    const minus=el("button","baran-ia-step","−");minus.type="button";minus.addEventListener("click",()=>changeQuantity(-1));
    const input=document.createElement("input");input.id="baranIaQuantity";input.type="number";input.inputMode="numeric";input.min="1";input.step="1";input.addEventListener("input",()=>{const v=Number(input.value);if(!Number.isSafeInteger(v)||!activeProduct)return;quantity=Math.min(Number(activeProduct.max_quantity),Math.max(Number(activeProduct.min_quantity),v));quote=null;$("baranIaPurchase").disabled=true;updateQuantityUI();scheduleQuote();});
    const plus=el("button","baran-ia-step","＋");plus.type="button";plus.addEventListener("click",()=>changeQuantity(1));qtyRow.append(minus,input,plus);
    const presets=el("div","baran-ia-presets");presets.id="baranIaPresets";
    const quoteBox=el("div","baran-ia-quote");quoteBox.id="baranIaQuote";quoteBox.append(el("span","","الإجمالي التقديري"),el("strong","","أدخل المعرّف والكمية لحساب السعر."));
    const currencyLabel=el("label","","عملة الدفع");currencyLabel.htmlFor="baranIaCurrency";
    const currency=document.createElement("select");currency.id="baranIaCurrency";
    [["SYP","ليرة سورية جديدة"]].forEach(([v,t])=>{const o=document.createElement("option");o.value=v;o.textContent=t;currency.append(o);});
    currency.addEventListener("change",()=>{paymentCurrency=currency.value;quote=null;$("baranIaPurchase").disabled=true;scheduleQuote();});
    player.addEventListener("input",()=>{quote=null;$("baranIaPurchase").disabled=true;scheduleQuote();});
    const note=el("p","baran-ia-note","كتالوج مباشر. مراجعة السعر تتحقق من توفر الشراء؛ يظهر تأكيد الشراء فقط للمنتجات المعتمدة وبعد اجتياز الفحوصات.");note.id="baranIaNote";

    const status=el("p","baran-ia-status");status.id="baranIaStatus";status.setAttribute("role","status");
    const actions=el("div","baran-ia-actions");
    const back=el("button","baran-ia-back","رجوع لتفاصيل المنتج");back.type="button";back.addEventListener("click",()=>{form.hidden=true;details.hidden=false;summary.hidden=true;title.textContent="تفاصيل المنتج";});
    const review=el("button","baran-ia-review","مراجعة السعر");review.type="button";review.addEventListener("click",()=>fetchQuote(true));
    const purchase=el("button","baran-ia-purchase","تأكيد الشراء والشحن");purchase.type="button";purchase.disabled=true;purchase.title="يتاح فقط بعد نجاح فحص الباقة والرصيد";purchase.id="baranIaPurchase";purchase.addEventListener("click",createOrder);
    const cancel=el("button","baran-ia-cancel","إلغاء");cancel.type="button";cancel.addEventListener("click",closeCheckout);
    const check=el("button","baran-ia-check","تحديث حالة الطلب");check.type="button";check.id="baranIaCheck";check.hidden=true;check.addEventListener("click",()=>checkOrder(false));
    actions.append(back,cancel,review,purchase,check);
    form.append(idLabel,player,qtyLabel,qtyRow,presets,currencyLabel,currency,quoteBox,note,actions);
    const reviewPanel=el("div","baran-ia-review-panel");reviewPanel.id="baranIaReviewPanel";reviewPanel.hidden=true;
    reviewPanel.append(el("span","baran-ia-kicker","BARAN GAME · ORDER REVIEW"),el("h4","","مراجعة الطلب"));
    const reviewInfo=el("div","baran-ia-review-info");reviewInfo.id="baranIaReviewInfo";
    const reviewBack=el("button","baran-ia-back","رجوع للتعديل");reviewBack.type="button";reviewBack.addEventListener("click",()=>{reviewPanel.hidden=true;form.hidden=false;title.textContent="إتمام الشراء";});
    const reviewConfirm=el("button","baran-ia-review-confirm","متابعة");reviewConfirm.type="button";reviewConfirm.disabled=true;reviewConfirm.title="الشراء غير متاح حالياً";reviewConfirm.id="baranIaReviewConfirm";
    const reviewActions=el("div","baran-ia-review-actions");reviewActions.append(reviewBack,reviewConfirm);
    reviewPanel.append(reviewInfo,reviewActions);
    panel.append(top,title,details,summary,form,reviewPanel,status);modal.append(panel);
    modal.addEventListener("click",e=>{if(e.target===modal)closeCheckout();});
    document.body.append(modal);
    return modal;
  }
  function openProductDetails(product){
    quoteSequence++;
    if(quoteTimer)clearTimeout(quoteTimer);quoteTimer=null;
    if(pollTimer)clearTimeout(pollTimer);pollTimer=null;pollCount=0;
    activeProduct=product;quantity=Number(product.min_quantity)||1;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;paymentCurrency="SYP";
    const modal=ensureModal();
    $("baranIaReviewInfo").replaceChildren();$("baranIaStatus").textContent="";
    $("baranIaPlayer").value="";$("baranIaQuote").replaceChildren();
    $("baranIaTitle").textContent="تفاصيل المنتج";
    $("baranIaDetails").hidden=false;$("baranIaProduct").hidden=true;$("baranIaForm").hidden=true;$("baranIaReviewPanel").hidden=true;
    $("baranIaDetailImage").replaceChildren();
    const image=safeImage(product.image);
    if(image){const img=el("img");img.src=image;img.alt=product.name||"صورة المنتج";img.loading="lazy";img.onerror=()=>{img.remove();$("baranIaDetailImage").append(el("span","baran-ia-placeholder","✦"));};$("baranIaDetailImage").append(img);}
    else $("baranIaDetailImage").append(el("span","baran-ia-placeholder","✦"));
    $("baranIaDetailName").textContent=product.name||"المنتج";
    $("baranIaDetailDescription").textContent=product.description||("اشحن "+(product.name||"هذا المنتج")+" بالكمية التي تحتاجها. سيظهر السعر النهائي بعد حساب الكمية وقبل تأكيد الطلب.");
    appendPriceDisplay($("baranIaDetailPrice"),product,hasSavedSypPrice(product)?"السعر بالليرة السورية":"حالة السعر",product.price_review_required&&!hasSavedSypPrice(product)?"السعر قيد التجهيز":null);
    const fixedGame=isApprovedFixedGame(product);
    const gameLabel=String(product.product_code||"").startsWith("PUBG_")?"شدات PUBG":
      String(product.product_code||"").startsWith("JAWAKER_")?"جواكر":"جواهر Free Fire";
    $("baranIaDetailLimits").textContent=product.preview_only===true
      ?"بيانات المنتج للمعاينة فقط؛ لا يتم الشراء أو الشحن أو خصم الرصيد."
      :isSelectedHomsCardProduct(product)
      ?"الشراء غير متاح مؤقتاً حتى اكتمال التحقق من الباقة وبيانات الشحن."
      :fixedGame
        ?"باقة "+gameLabel+" ثابتة ومعتمدة. أدخل Player ID ثم راجع السعر المباشر؛ الشراء يبقى مغلقاً حتى اعتماد التشغيل."
        :product.product_type==="package"
          ?(product.price_verified_live===true?"باقة ثابتة — السعر مطابق للتكلفة الحية والهامش المعتمد.":"نوع المنتج: باقة ثابتة كما وردت من API. السعر وبيانات التسليم قيد المراجعة.")
          :(Number.isSafeInteger(Number(product.min_quantity))&&Number.isSafeInteger(Number(product.max_quantity))&&Number(product.min_quantity)>0
            ?"حدود الكمية: "+Number(product.min_quantity).toLocaleString("en-US")+" – "+Number(product.max_quantity).toLocaleString("en-US")
            :"حدود الكمية غير مكتملة؛ المنتج قيد المراجعة.");
    $("baranIaDetailTarget").textContent=(product.requires_target||fixedGame)
      ?"بيانات الحساب المطلوبة: "+(product.target_label||"Player ID")
      :"بيانات الحساب/التسليم غير مؤكدة بعد؛ لا يمكن اعتماد المنتج للشحن.";
    const detailsBuy=$("baranIaDetails").querySelector(".baran-ia-details-buy");
    const selectedProduct=isSelectedHomsCardProduct(product);
    detailsBuy.disabled=product.preview_only===true||!(fixedGame||selectedProduct)||product.available===false;
    detailsBuy.textContent=product.available===false?"غير متاح مؤقتاً":"شراء الآن";
    detailsBuy.title=product.available===false?"الشراء غير متاح مؤقتاً حتى اكتمال التحقق":(fixedGame||selectedProduct)?"متابعة شراء المنتج":"الشراء غير متاح لهذا المنتج";
    modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  function openCheckout(product){
    if(!product)return;
    quoteSequence++;
    if(quoteTimer)clearTimeout(quoteTimer);quoteTimer=null;
    if(pollTimer)clearTimeout(pollTimer);pollTimer=null;pollCount=0;
    activeProduct=product;
    quantity=Number(product.min_quantity)||1;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;paymentCurrency="SYP";
    const selectedProduct=isSelectedHomsCardProduct(product);
    const fixedGame=isApprovedFixedGame(product);
    const gameIdentity=String(product.product_code||"")+" "+String(product.source_category||"")+" "+String(product.name||"");
    const gameLabel=/(pubg|ببجي)/i.test(gameIdentity)?"شدات PUBG":
      /(jawaker|جواكر)/i.test(gameIdentity)?"جواكر":
      /(free\s*fire|freefire|فري\s*فاير|فريفاير)/i.test(gameIdentity)?"جواهر Free Fire":"اللعبة";
    const modal=ensureModal();
    $("baranIaReviewInfo").replaceChildren();$("baranIaStatus").textContent="";
    $("baranIaPlayer").value="";$("baranIaQuote").replaceChildren();
    $("baranIaTitle").textContent=(fixedGame||selectedProduct)?"تأكيد "+(product.product_type==="package"?"باقة ":"منتج ")+gameLabel:"حاسبة الكمية";
    $("baranIaDetails").hidden=true;$("baranIaProduct").hidden=false;$("baranIaForm").hidden=false;$("baranIaReviewPanel").hidden=true;
    $("baranIaProduct").replaceChildren(el("strong","",product.name),el("span","","مراجعة طلبك"),el("small","",productUnitPrice(product)+" للوحدة"));
    const fixedFreeFire=isApprovedFixedFreeFire(product);
    $("baranIaNote").textContent=selectedProduct
      ?"هذا المنتج معتمد في BARAN GAME. نتحقق من السعر وبيانات الشحن قبل تنفيذ الطلب. تتم معالجة رصيد محفظتك وفق حالة الطلب، مع حماية رصيدك في حال تعذّر إتمام الشحن."
      :fixedGame
        ?(fixedFreeFire?"مراجعة السعر لا تنشئ طلباً ولا تخصم رصيداً. بعد اجتياز الفحوصات ومفاتيح التشغيل سيظهر تأكيد الشراء.":"مراجعة السعر لا تنشئ طلباً ولا تخصم رصيداً. الشراء لببجي وجواكر مغلق حتى اعتماد التشغيل.")
        :"كتالوج مباشر ومعاينة أسعار فقط. زر الشراء معطّل؛ لا يتم إنشاء طلب أو خصم رصيد أو شحن.";
    const targetInput=$("baranIaPlayer"),targetLabel=document.querySelector('label[for="baranIaPlayer"]');
    targetInput.value="";targetInput.required=fixedGame||!!product.requires_target;targetInput.hidden=!(fixedGame||product.requires_target);
    targetInput.placeholder=product.target_label||"أدخل Player ID";targetLabel.hidden=!(fixedGame||product.requires_target);targetLabel.textContent=product.target_label||"Player ID";
    const quantityLabel=document.querySelector('label[for="baranIaQuantity"]');
    quantityLabel.hidden=fixedGame;$("baranIaQuantity").hidden=fixedGame;
    document.querySelector(".baran-ia-quantity-row").hidden=fixedGame;$("baranIaPresets").hidden=fixedGame;
     window.BaranPlayerNameCheck?.attach(targetInput,{product_code:product.product_code,name:product.name});
    $("baranIaStatus").textContent="";$("baranIaCurrency").value=paymentCurrency;$("baranIaPurchase").disabled=true;$("baranIaPurchase").textContent=fixedGame?"تأكيد الشراء والشحن":"مراجعة الطلب";$("baranIaReviewConfirm").textContent="متابعة";$("baranIaReviewConfirm").disabled=true;$("baranIaCheck").hidden=true;
    $("baranIaQuote").replaceChildren(el("span","",fixedGame?"مراجعة باقة ثابتة":"الإجمالي التقديري"),el("strong","",fixedGame?"أدخل Player ID لمراجعة السعر.":"أدخل الكمية لحساب السعر."));
    const presets=$("baranIaPresets");presets.replaceChildren(el("small","baran-ia-presets-label","كميات سريعة — اختيارات للكمية وليست باقات ثابتة"));
    const min=Number(product.min_quantity),max=Number(product.max_quantity);
    const step=min>=10000?10000:min>=1000?1000:min>=200?100:min;
    const snap=value=>Math.min(max,Math.max(min,min+Math.floor((value-min)/step)*step));
    const vals=[min,snap(min*10),snap(min*100),max].filter((v,i,a)=>Number.isSafeInteger(v)&&v>=min&&v<=max&&a.indexOf(v)===i);
    vals.forEach(v=>{const b=el("button","baran-ia-preset",Number(v).toLocaleString("en-US"));b.type="button";b.addEventListener("click",()=>{quantity=v;quote=null;$("baranIaPurchase").disabled=true;updateQuantityUI();scheduleQuote();});presets.append(b);});
    updateQuantityUI();modal.hidden=false;document.body.classList.add("baran-ia-modal-open");scheduleQuote();
    if(fixedGame||product.requires_target)$("baranIaPlayer").focus();else $("baranIaQuantity").focus();
  }
  function openReview(){
    showMessage($("baranIaStatus"),"مراجعة السعر للمعاينة فقط؛ تأكيد الطلب معطّل حالياً.",true);
  }
  function closeCheckout(){quoteSequence++;if(quoteTimer)clearTimeout(quoteTimer);quoteTimer=null;if(pollTimer)clearTimeout(pollTimer);pollTimer=null;const m=$(ROOT_ID);if(m)m.hidden=true;document.body.classList.remove("baran-ia-modal-open");activeProduct=null;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;}
  function changeQuantity(direction){if(!activeProduct)return;const min=Number(activeProduct.min_quantity)||1;const step=min>=10000?10000:min>=1000?1000:min>=200?100:min;quantity=Math.min(activeProduct.max_quantity,Math.max(activeProduct.min_quantity,quantity+direction*step));quote=null;$("baranIaPurchase").disabled=true;updateQuantityUI();scheduleQuote();}
  function updateQuantityUI(){const input=$("baranIaQuantity");if(input&&activeProduct){input.min=String(activeProduct.min_quantity);input.max=String(activeProduct.max_quantity);input.value=String(quantity);}}
  function scheduleQuote(){quoteSequence++;if(quoteTimer)clearTimeout(quoteTimer);quoteTimer=setTimeout(()=>{if(activeProduct)fetchQuote(false);},350);}
  async function fetchQuote(showErrors){
    if(!activeProduct)return;
    const playerId=$("baranIaPlayer").value.trim();
    const requestedProduct=activeProduct,requestedQuantity=quantity,requestedCurrency=paymentCurrency;
    const selectedProduct=isSelectedHomsCardProduct(requestedProduct);
    const fixedGame=isApprovedFixedGame(requestedProduct),sequence=++quoteSequence;
    const button=document.querySelector(".baran-ia-review");button.disabled=true;showMessage($("baranIaStatus"),"جاري التحقق من الباقة والسعر المباشر...",false);
    try{
      if(fixedGame&&!selectedProduct&&!/^[0-9]{5,24}$/.test(playerId))throw new Error("أدخل Player ID صحيحاً من 5 إلى 24 رقماً.");
      if(selectedProduct&&(playerId.length<2||playerId.length>100))throw new Error("أدخل بيانات Player ID صحيحة.");
      const data=selectedProduct
        ?await invoke({action:"homscard_selected_quote",product_code:requestedProduct.product_code,quantity:requestedQuantity,player_id:playerId,payment_currency:requestedCurrency})
        :await invoke({action:requestedProduct.preview_only===true?"homscard_app_quote":"homscard_variable_quote",product_id:requestedProduct.product_id,quantity:requestedQuantity,player_id:playerId,payment_currency:requestedCurrency});
      if(sequence!==quoteSequence||activeProduct!==requestedProduct||quantity!==requestedQuantity||paymentCurrency!==requestedCurrency)return;
      if(fixedGame||selectedProduct){
        if(String(data?.quote?.product_code??"")!==String(requestedProduct.product_code)||data.charged!==false||data.order_created!==false)
          throw new Error("تعذر مطابقة المنتج أو أن استجابة الشراء غير آمنة. لم يتم إنشاء طلب أو خصم رصيد.");
        quote={...data.quote,can_create_order:data.can_create_order===true,can_purchase:data.can_purchase===true};activeRequestId=null;
        const liveTargetLabel=String(quote.target_label||"Player ID").trim();
        if(liveTargetLabel.length>0&&liveTargetLabel.length<=60){
          const targetInput=$("baranIaPlayer"),targetLabel=document.querySelector('label[for="baranIaPlayer"]');
          targetLabel.textContent=liveTargetLabel;targetInput.placeholder="أدخل "+liveTargetLabel;
        }
        const amount=Number(quote.sale_syp||0);if(!Number.isFinite(amount)||amount<=0)throw new Error("السعر النهائي غير صالح.");
        const purchaseReady=data.can_create_order===true&&data.can_purchase===true;
        $("baranIaQuote").replaceChildren(el("span","","السعر المؤكد للمنتج"),el("strong","",amount.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س جديدة"),el("small","",(requestedProduct.product_type==="quantity"?"كمية ":"باقة ثابتة · ")+(quote.quantity||requestedQuantity)+" · Player ID: "+(quote.player_id_masked||"مخفي")));
        $("baranIaPurchase").disabled=!purchaseReady;
        showMessage($("baranIaStatus"),purchaseReady?"اجتاز المنتج الفحص ومفاتيح الشراء مفتوحة. يمكنك متابعة الشراء.":"المنتج مفحوص، لكن أحد مفاتيح الشراء ما زال مغلقاً. لم يُنشأ طلب ولم يُخصم رصيد.",false);
      }else{
        if(String(data?.quote?.product_id??"")!==String(requestedProduct.product_id??"")||String(data?.quote?.product_name??"").trim()!==String(requestedProduct.name??"").trim())
          throw new Error("تعذر مطابقة المنتج مع السعر المعتمد. حدّث الصفحة وحاول مجدداً؛ لم يتم إنشاء طلب أو خصم رصيد.");
        quote=data.quote;const amount=Number(quote.sale_syp||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س جديدة";
        const unitSyp=Number(quote.sale_syp||0)/Number(quote.quantity||requestedQuantity);
        const unitAmount=unitSyp.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س جديدة / وحدة";
        const productMeta=$("baranIaProduct")?.querySelector("small");if(productMeta)productMeta.textContent=unitAmount;
        $("baranIaQuote").replaceChildren(el("span","","الإجمالي التقديري"),el("strong","",amount),el("small","",unitAmount+" · "+Number(quote.quantity).toLocaleString("en-US")+" وحدة"));
        $("baranIaPurchase").disabled=true;showMessage($("baranIaStatus"),"تم تحديث السعر للمعاينة فقط. الشراء والشحن غير متاحين حالياً.",false);
      }
    }catch(error){if(sequence!==quoteSequence)return;quote=null;$("baranIaPurchase").disabled=true;showMessage($("baranIaStatus"),error.message,true);}
    finally{if(sequence===quoteSequence)button.disabled=false;}
  }
  async function createOrder(){
    if(!activeProduct||!quote||quote.can_create_order!==true||quote.can_purchase!==true){showMessage($("baranIaStatus"),"السعر محسوب، لكن بوابة الشراء مغلقة حالياً. لم يتم إنشاء طلب أو خصم رصيد.",true);$("baranIaPurchase").disabled=true;return;}
    const selectedProduct=isSelectedHomsCardProduct(activeProduct);
    if(!activeProduct||!quote||(!isApprovedFixedGame(activeProduct)&&!selectedProduct)){showMessage($("baranIaStatus"),"الشراء متاح فقط للمنتجات المختارة والمعتمدة بعد مراجعة السعر ومفاتيح التشغيل.",true);return;}
    const playerId=$("baranIaPlayer").value.trim();
    if(isApprovedFixedGame(activeProduct)&&!selectedProduct&&!/^[0-9]{5,24}$/.test(playerId)){showMessage($("baranIaStatus"),"أدخل Player ID صحيحاً من 5 إلى 24 رقماً.",true);return;}
    if(selectedProduct&&(playerId.length<2||playerId.length>100)){showMessage($("baranIaStatus"),"أدخل بيانات Player ID صحيحة.",true);return;}
    if(!activeRequestId)activeRequestId=crypto.randomUUID();
    const button=$("baranIaPurchase");button.disabled=true;showMessage($("baranIaStatus"),"جارٍ التحقق النهائي من الرصيد والطلب...",false);
    try{
      const data=await invoke({action:"homscard_selected_create_order",product_code:activeProduct.product_code,
        quantity,player_id:playerId,payment_currency:paymentCurrency,request_id:activeRequestId});
      lastOrderId=data.order_id||null;orderSubmitted=true;pollCount=0;$("baranIaCheck").hidden=!lastOrderId;
      $("baranIaPurchase").textContent=data.status==="completed"?checkoutSuccessLabel(activeProduct):data.status==="rejected"?"تم رفض الطلب":"تم تسجيل الطلب";
      showMessage($("baranIaStatus"),checkoutResultMessage(activeProduct,data),data.status==="rejected");
      if(lastOrderId&&data.status!=="completed"&&data.status!=="rejected")scheduleStatusPoll();
    }catch(error){showMessage($("baranIaStatus"),error.message,true);}
    finally{button.disabled=orderSubmitted||!quote;}
  }
  function scheduleStatusPoll(){
    if(pollTimer)clearTimeout(pollTimer);
    if(!lastOrderId||pollCount>=20)return;
    pollTimer=setTimeout(()=>{pollCount++;checkOrder(true);},15000);
  }
  async function checkOrder(silent){
    if(!lastOrderId||!activeProduct)return;
    const requestedProduct=activeProduct,requestedOrderId=lastOrderId;
    const button=$("baranIaCheck");button.disabled=true;
    try{
      const data=await invoke({action:"homscard_selected_check_order",order_id:requestedOrderId});
      if(activeProduct!==requestedProduct||lastOrderId!==requestedOrderId)return;
      if(!silent||data.status==="completed"||data.status==="rejected")
        showMessage($("baranIaStatus"),checkoutResultMessage(activeProduct,data),data.status==="rejected");
      if(data.status==="completed"){$("baranIaPurchase").textContent=checkoutSuccessLabel(activeProduct);$("baranIaReviewConfirm").textContent=checkoutSuccessLabel(activeProduct);if(pollTimer)clearTimeout(pollTimer);pollTimer=null;}
      else if(data.status==="rejected"){$("baranIaPurchase").textContent="تم الاسترداد";$("baranIaReviewConfirm").textContent="تم الاسترداد";if(pollTimer)clearTimeout(pollTimer);pollTimer=null;}
      else scheduleStatusPoll();
    }catch(error){if(activeProduct===requestedProduct&&lastOrderId===requestedOrderId){if(!silent)showMessage($("baranIaStatus"),error.message,true);if(silent)scheduleStatusPoll();}}
    finally{if(activeProduct===requestedProduct&&lastOrderId===requestedOrderId)button.disabled=false;}
  }
  let telecomModal=null,activeTelecomProduct=null;
  const telecomParams=(p)=>Array.isArray(p?.params)?p.params.filter(x=>typeof x==="string"&&x.trim()).slice(0,8):[];
  const telecomImage=(p)=>safeImage(p?.image);
  const telecomBrandName=(network)=>network==="MTN"?"MTN":"سيريتل";
  const TELECOM_NETWORK_LOGOS={
    "سيريتل":"https://commons.wikimedia.org/wiki/Special:FilePath/Logo_wordmark_Syriatel.png",
    "MTN":"https://commons.wikimedia.org/wiki/Special:FilePath/MTN_Logo.svg"
  };
  function telecomNetworkLogo(network){
    const wrap=el("div","baran-telecom-brand");
    const img=el("img","baran-telecom-logo");
    img.src=TELECOM_NETWORK_LOGOS[network]||TELECOM_NETWORK_LOGOS["سيريتل"];
    img.alt="شعار "+telecomBrandName(network);
    img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
    img.onerror=()=>{img.remove();wrap.append(el("span","baran-telecom-logo-fallback",telecomBrandName(network)));};
    wrap.append(img);
    return wrap;
  }
  function telecomBrandArtwork(network,compact=false){
    const art=el("div",compact?"baran-telecom-brand-art is-compact":"baran-telecom-brand-art");
    art.setAttribute("role","img");art.setAttribute("aria-label","شعار "+telecomBrandName(network));
    art.append(telecomNetworkLogo(network),el("small","baran-telecom-brand-caption","شبكة الاتصالات السورية"));
    return art;
  }
  function ensureTelecomModal(){
    if(telecomModal)return telecomModal;
    const overlay=el("div","baran-telecom-overlay");overlay.hidden=true;
    overlay.addEventListener("click",event=>{if(event.target===overlay)closeTelecomModal();});
    const panel=el("section","baran-telecom-modal");panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","baranTelecomModalTitle");
    const top=el("div","baran-telecom-modal-top");top.append(el("span","baran-ia-kicker","BARAN GAME · الاتصالات"));
    const close=el("button","baran-ia-close","×");close.type="button";close.setAttribute("aria-label","إغلاق");close.addEventListener("click",closeTelecomModal);top.append(close);
    const title=el("h3","","تفاصيل الباقة");title.id="baranTelecomModalTitle";
    const details=el("div","baran-telecom-modal-details");details.id="baranTelecomDetails";
    const purchase=el("div","baran-telecom-modal-purchase");purchase.id="baranTelecomPurchase";purchase.hidden=true;
    panel.append(top,title,details,purchase);overlay.append(panel);document.body.append(overlay);telecomModal=overlay;
    document.addEventListener("keydown",event=>{if(event.key==="Escape"&&telecomModal&&!telecomModal.hidden)closeTelecomModal();});
    return overlay;
  }
  function closeTelecomModal(){
    if(!telecomModal)return;telecomModal.hidden=true;document.body.classList.remove("baran-ia-modal-open");activeTelecomProduct=null;
  }
  function telecomPrice(p){
    const value=Number(p?.sale_price_syp);
    return Number.isFinite(value)&&value>0
      ?value.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س جديدة"
      :"السعر غير متاح";
  }
  function normalizeSyrianMobileNumber(value){
    const arabicDigits="٠١٢٣٤٥٦٧٨٩",persianDigits="۰۱۲۳۴۵۶۷۸۹";
    let digits=String(value??"").normalize("NFKC")
      .replace(/[٠-٩]/g,ch=>String(arabicDigits.indexOf(ch)))
      .replace(/[۰-۹]/g,ch=>String(persianDigits.indexOf(ch)))
      .replace(/\D/g,"");
    if(digits.startsWith("00963"))digits=digits.slice(5);
    else if(digits.startsWith("963"))digits=digits.slice(3);
    if(digits.startsWith("0"))digits=digits.slice(1);
    if(!/^9\d{8}$/.test(digits))return null;
    const prefix=digits.slice(0,2);
    const network=["90","93","98","99"].includes(prefix)?"syriatel"
      :["94","95","96"].includes(prefix)?"mtn":null;
    return network?{network,localNumber:"0"+digits}:null;
  }
  function validateTelecomTarget(value,targetType,network){
    const text=String(value??"").trim();
    if(text.length<2||text.length>100||/[\u0000-\u001f]/.test(text))
      return {valid:false,message:"أدخل رقم الهاتف أو كود الخط بشكل صحيح."};
    if(targetType==="code")return {valid:true,value:text};
    const parsed=normalizeSyrianMobileNumber(text);
    if(!parsed)return {valid:false,message:"الرقم غير مطابق لصيغة أرقام الموبايل السورية أو بادئته غير معروفة."};
    const expected=String(network??"").toUpperCase()==="MTN"?"mtn":"syriatel";
    if(parsed.network!==expected)return {valid:false,message:"بادئة الرقم تشير إلى شبكة مختلفة عن الشبكة المختارة ("+(parsed.network==="mtn"?"MTN":"سيريتل")+")."};
    return {valid:true,value:parsed.localNumber};
  }
  function showTelecomPurchase(p){
    const modal=ensureTelecomModal(),details=$("baranTelecomDetails"),purchase=$("baranTelecomPurchase");
    activeTelecomProduct=p;details.hidden=true;purchase.hidden=false;
    $("baranTelecomModalTitle").textContent="واجهة الشراء · "+p.network;purchase.replaceChildren();
    const summary=el("div","baran-telecom-summary");
    summary.append(el("strong","",p.name),el("span","",telecomPrice(p)),el("small","","رقم الباقة: "+p.product_id));purchase.append(summary);
    const params=telecomParams(p);
    const telecomInput=/phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|player\s*id|معرف اللاعب|ايدي اللاعب/i;
    const supported=Boolean(p.product_code)&&params.length===1&&telecomInput.test(params[0]);
    const field=el("div","baran-telecom-required");
    field.append(el("h4","","طريقة تحديد الخط"));
    const mode={value:"phone"};
    const wrap=el("label","baran-telecom-field");wrap.append(el("span","","رقم الهاتف"));
    const input=el("input");input.type="text";input.autocomplete="off";input.inputMode="tel";input.dir="ltr";
    input.placeholder="أدخل رقم الهاتف";input.maxLength=100;input.minLength=2;
    input.setAttribute("aria-label","رقم الهاتف");
    const inputRow=el("div","baran-telecom-input-row");inputRow.append(input);
    const networkStatus=el("span","baran-telecom-network-status");networkStatus.hidden=true;inputRow.append(networkStatus);
    wrap.append(inputRow);field.append(wrap);
    const showLocalValidation=()=>{
      const checked=validateTelecomTarget(input.value,mode.value,p.network);
      quoteReady=false;setBuyReady(false,"تأكيد الشراء");
      networkStatus.hidden=true;networkStatus.textContent="";networkStatus.className="baran-telecom-network-status";
      if(!input.value.trim())return;
      if(!checked.valid){
        networkStatus.textContent="✕ رقم غير صالح";
        networkStatus.classList.add("is-invalid");networkStatus.hidden=false;
        return;
      }
      const detected=normalizeSyrianMobileNumber(input.value);
      networkStatus.textContent="✓ "+(detected.network==="mtn"?"MTN":"Syriatel");
      networkStatus.classList.add("is-valid");networkStatus.hidden=false;
    };
     input.addEventListener("input",showLocalValidation);
    purchase.append(field);
    const note=el("p","baran-telecom-readonly-note",supported
      ?"تحقق محلي مجاني من بادئة رقم الهاتف والشبكة. هذا لا يثبت نشاط الشريحة."
      :"هذا المنتج غير معتمد للشراء المباشر؛ يلزم التحقق من بيانات الشحن أولاً.");
    purchase.append(note);
    const result=el("p","baran-telecom-result","راجع السعر أولاً. لن يتم خصم الرصيد عند مراجعة السعر.");purchase.append(result);
    const actions=el("div","baran-telecom-modal-actions");
    const back=el("button","baran-ia-back","رجوع للتفاصيل");back.type="button";back.addEventListener("click",()=>openTelecomDetails(p));
    const quote=el("button","baran-telecom-next","مراجعة السعر");quote.type="button";quote.disabled=!supported;
    const buy=el("button","baran-telecom-disabled-buy","تأكيد الشراء");buy.type="button";buy.disabled=true;buy.setAttribute("aria-disabled","true");
    const pendingKey="baran_selected_order_"+String(p.product_code||p.product_id);
    const readPending=()=>{try{return sessionStorage.getItem(pendingKey)||null;}catch{return null;}};
    const savePending=value=>{try{sessionStorage.setItem(pendingKey,value);}catch{}};
    const clearPending=()=>{try{sessionStorage.removeItem(pendingKey);}catch{}};
    let requestId=readPending(),orderId=null,quoteReady=false;
    const setBuyReady=(ready,label)=>{
      buy.disabled=!ready;
      buy.setAttribute("aria-disabled",String(!ready));
      buy.classList.toggle("is-ready",ready);
      if(label)buy.textContent=label;
    };
    quote.addEventListener("click",async()=>{
      const targetType="phone",checked=validateTelecomTarget(input.value,targetType,p.network);
      if(!checked.valid){result.textContent=checked.message;return;}
      const player=checked.value;
      quote.disabled=true;quoteReady=false;setBuyReady(false,"تأكيد الشراء");result.textContent="جارٍ التحقق من صيغة البيانات والشبكة والمنتج والسعر…";
      try{
        const data=await invoke({action:"homscard_selected_quote",product_code:p.product_code,quantity:1,player_id:player,telecom_target_type:targetType,payment_currency:"SYP"});
        if(data.charged!==false||data.order_created!==false)throw Error("استجابة غير متوقعة؛ أوقفنا المتابعة لحماية الرصيد.");
        const q=data.quote||{};result.textContent="السعر النهائي: "+Number(q.sale_syp||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" ل.س جديدة · "+(data.can_purchase?"الشراء جاهز":"الشراء متوقف من مفاتيح التحكم");
        quoteReady=data.can_purchase===true;requestId=requestId||crypto.randomUUID();savePending(requestId);
        setBuyReady(quoteReady,quoteReady?"تأكيد الشراء والشحن":"الشراء متوقف حالياً");
      }catch(error){quoteReady=false;setBuyReady(false,"أعد مراجعة السعر");result.textContent=error.message||"تعذر مراجعة السعر.";}
      finally{quote.disabled=!supported;}
    });
    buy.addEventListener("click",async()=>{
      if(!quoteReady||!requestId)return;
      const targetType="phone",checked=validateTelecomTarget(input.value,targetType,p.network);
      if(!checked.valid){result.textContent=checked.message;quoteReady=false;setBuyReady(false,"تأكيد الشراء");return;}
      const player=checked.value;buy.disabled=true;buy.setAttribute("aria-disabled","true");buy.classList.remove("is-ready");quote.disabled=true;result.textContent="جارٍ إنشاء طلبك ومعالجة عملية الشحن…";
      try{
        const data=await invoke({action:"homscard_selected_create_order",product_code:p.product_code,quantity:1,
          player_id:player,telecom_target_type:targetType,payment_currency:"SYP",request_id:requestId});
        orderId=data.order_id||null;quoteReady=false;
        if(data.status==="completed"||data.status==="rejected"){clearPending();requestId=null;}
        result.textContent=data.status==="completed"?"تم تنفيذ الطلب بنجاح.":data.status==="rejected"?"تعذّر إتمام الطلب وتمت معالجة استرداد الرصيد.":"تم تسجيل طلبك وهو قيد التحقق. رقم الطلب: "+(orderId||"—");
        if(orderId&&data.status!=="completed"&&data.status!=="rejected"){
          const check=el("button","baran-telecom-next","تحقق من حالة الطلب");check.type="button";
          check.addEventListener("click",async()=>{check.disabled=true;result.textContent="جارٍ التحقق من حالة الطلب…";try{
            const status=await invoke({action:"homscard_selected_check_order",order_id:orderId});
            if(status.status==="completed"||status.status==="rejected"){clearPending();requestId=null;}
            result.textContent=status.status==="completed"?"تم تنفيذ الطلب بنجاح.":status.status==="rejected"?"تم رفض الطلب ومعالجة الاسترداد.":"الطلب ما زال قيد التحقق؛ لا تعاود الشراء.";
          }catch(error){result.textContent=error.message||"تعذر التحقق حالياً.";}finally{check.disabled=false;}});
          actions.append(check);
        }
      }catch(error){quoteReady=false;setBuyReady(false,"أعد مراجعة السعر");result.textContent=(error.message||"تعذر حسم نتيجة الطلب.")+" إذا بقي الطلب قيد التحقق لا تعاود الشراء؛ تحقق من حالته أولاً.";}
      finally{quote.disabled=!supported;}
    });
    actions.append(back,quote,buy);purchase.append(actions);modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  function openTelecomDetails(p){
    const modal=ensureTelecomModal(),details=$("baranTelecomDetails"),purchase=$("baranTelecomPurchase");
    activeTelecomProduct=p;purchase.hidden=true;details.hidden=false;details.replaceChildren();$("baranTelecomModalTitle").textContent="تفاصيل الباقة";
    const imageUrl=telecomImage(p);
    if(imageUrl){const frame=el("div","baran-telecom-detail-art"),img=el("img");img.src=imageUrl;img.alt=p.name;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.onerror=()=>{frame.replaceChildren(telecomBrandArtwork(p.network));};frame.append(img);details.append(frame);}else details.append(telecomBrandArtwork(p.network));
    details.append(el("h4","",p.name),el("p","baran-telecom-network-label",p.network==="MTN"?"شبكة MTN سوريا":"شبكة سيريتل"));
    const price=el("div","baran-telecom-detail-price");price.append(el("span","","سعر الباقة"),el("strong","",telecomPrice(p)));details.append(price);
    const params=telecomParams(p),requirements=el("div","baran-telecom-info-block");requirements.append(el("h5","","البيانات المطلوبة حسب API"));
    if(params.length)params.forEach(label=>requirements.append(el("p","","• "+label)));
    else requirements.append(el("p","","لم تتوفر بيانات شحن واضحة لهذا المنتج؛ لا يمكن اعتماده للشراء الآلي."));
    details.append(requirements);
    const qty=p?.qty_values&&typeof p.qty_values==="object"?p.qty_values:null;
    if(qty&&(qty.min||qty.max)){const range=el("div","baran-telecom-info-block");range.append(el("h5","","حدود الكمية"));range.append(el("p","","الحد الأدنى: "+(qty.min??"غير محدد")+" · الحد الأعلى: "+(qty.max??"غير محدد")));details.append(range);}
    details.append(el("p","baran-telecom-readonly-note","تعرض هذه الصفحة معلومات الباقة وبيانات الشحن المطلوبة."));
    const next=el("button","baran-telecom-next","الانتقال إلى واجهة الشراء");next.type="button";next.addEventListener("click",()=>showTelecomPurchase(p));details.append(next);
    modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  async function loadTelecomCostCatalog(host){
    if(!host)return;host.replaceChildren(el("div","baran-ia-empty","جارٍ تحميل باقات الاتصالات من BARAN GAME مباشرة…"));
    try{
      const data=await invoke({action:"homscard_telecom_catalog"}),rows=Array.isArray(data.products)?data.products:[];
      host.replaceChildren();
      const head=el("div","baran-ia-heading"),copy=el("div");
      copy.append(el("span","baran-ia-kicker","BARAN GAME · الاتصالات"),el("h3","","باقات سيريتل وMTN"),
        el("p","","أسعار الباقات بالليرة السورية الجديدة."));
      head.append(copy,el("span","baran-ia-count",rows.length+" باقة · تحديث مباشر"));host.append(head);
      if(!rows.length){host.append(el("div","baran-ia-empty","لا توجد باقات اتصالات متاحة حالياً."));return;}
      const chooser=el("div","baran-telecom-network-choices");
      const packages=el("div","baran-telecom-network-packages");packages.hidden=true;
      const back=el("button","baran-telecom-network-back","← العودة لشركات الاتصالات");back.type="button";back.hidden=true;
      host.append(chooser,back,packages);
      const networks=[{key:"سيريتل",label:"سيريتل",sub:"باقات وخدمات سيريتل"},{key:"MTN",label:"MTN سوريا",sub:"باقات وخدمات MTN"}];
      networks.forEach(network=>{
        const group=rows.filter(p=>p.network===network.key);
        if(!group.length)return;
        const card=el("button","baran-telecom-network-card");
        card.type="button";card.append(telecomBrandArtwork(network.key,true),
          el("strong","",network.label),el("small","",network.sub),el("span","baran-telecom-network-count",group.length+" باقة"));
        card.addEventListener("click",()=>{
          chooser.hidden=true;packages.hidden=false;back.hidden=false;
          packages.replaceChildren(el("h4","baran-telecom-network-title",network.label+" · الباقات"));
          const grid=el("div","baran-ia-grid");
          group.forEach(p=>{
            const card=el("article","baran-ia-card baran-telecom-cost-card"),art=el("div","baran-ia-art baran-telecom-card-art"),image=telecomImage(p);
            if(image){const img=el("img");img.src=image;img.alt=p.name;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.onerror=()=>{art.replaceChildren(telecomBrandArtwork(p.network));};art.append(img);}
            else art.append(telecomBrandArtwork(p.network));
            const body=el("div","baran-ia-card-body");body.append(el("h4","",p.name));
            const price=el("div","baran-ia-unit");price.append(el("small","","السعر بالليرة السورية"),el("strong","",telecomPrice(p)));
            body.append(price,el("span",p.product_code?"baran-telecom-status is-ready":"baran-telecom-status is-preview",p.product_code?"جاهز لمراجعة الشراء":"بيانات الباقة"));
            const details=el("button","baran-telecom-details-button","عرض التفاصيل");details.type="button";details.addEventListener("click",()=>openTelecomDetails(p));
            card.append(art,body,details);grid.append(card);
          });
          packages.append(grid);
        });
        chooser.append(card);
      });
      back.addEventListener("click",()=>{packages.hidden=true;chooser.hidden=false;back.hidden=true;packages.replaceChildren();});
    }catch(error){host.replaceChildren(el("div","baran-ia-empty","تعذر تحميل باقات الاتصالات حالياً. حاول مرة أخرى."));}
  }
  function observeSection(){
    document.querySelectorAll("main > section[data-baran-custom-storefront]").forEach(section=>{
      if(observedSections.has(section))return;
      observedSections.add(section);
      const host=section.querySelector(".baran-variable-products");
      const category="custom:"+String(section.dataset.baranCustomStorefront||"");
      if(!host||category==="custom:")return;
      const load=()=>{if(!section.classList.contains("hidden"))loadCatalog(host,category);};
      const observer=new MutationObserver(load);observer.observe(section,{attributes:true,attributeFilter:["class"]});load();
    });
    const sections=[["pubgStore","PUBG Mobile"],["freeFireStore","Free Fire"],["jawakerStore","جواكر"],["appsStore","تطبيقات"]];
    sections.forEach(([id,category])=>{
      const section=$(id);if(!section||observedSections.has(section))return;
      observedSections.add(section);
      let host=section.querySelector(".baran-variable-products");
      if(!host&&id==="pubgStore")host=$("pubgProductCatalog");
      if(!host&&id==="freeFireStore")host=$("freeFireProductCatalog");
      if(!host&&id==="appsStore")host=$("appsProductCatalog");
      if(host)host.classList.add("baran-variable-products");
      if(!host){
        host=el("div","deposit-card baran-service-catalog baran-variable-products");
        host.setAttribute("aria-live","polite");
        const anchor=section.querySelector(".hero")||section.firstElementChild;
        if(anchor?.parentNode)anchor.parentNode.insertBefore(host,anchor.nextSibling);else section.append(host);
      }
      const load=()=>{if(!section.classList.contains("hidden"))loadCatalog(host,category);};
      const observer=new MutationObserver(load);
      observer.observe(section,{attributes:true,attributeFilter:["class"]});
      load();
    });
    const telecom=$("telecomStore");
    if(telecom&&!observedSections.has(telecom)){
      observedSections.add(telecom);
      let host=telecom.querySelector(".baran-telecom-cost-catalog");
      if(!host){
        host=el("div","deposit-card baran-service-catalog baran-telecom-cost-catalog");
        host.setAttribute("aria-live","polite");
        const anchor=telecom.querySelector(".hero")||telecom.firstElementChild;
        if(anchor?.parentNode)anchor.parentNode.insertBefore(host,anchor.nextSibling);else telecom.append(host);
      }
      const load=()=>{if(!telecom.classList.contains("hidden"))loadTelecomCostCatalog(host);};
      const observer=new MutationObserver(load);
      observer.observe(telecom,{attributes:true,attributeFilter:["class"]});
      load();
    }
  }
  window.loadBaranInstantApps=(refresh=false)=>{
    observeSection();
    if(!refresh)return;
    const section=document.querySelector("main > section[id]:not(.hidden)");
    const categoryBySection={pubgStore:"PUBG Mobile",freeFireStore:"Free Fire",appsStore:"تطبيقات",jawakerStore:"جواكر"};
    const category=categoryBySection[section?.id];
    const scope=catalogScopeForCategory(category);
    if(scope){
      catalogLoadedAt.delete(scope);catalogDataByScope.delete(scope);
      try{sessionStorage.removeItem(CATALOG_CACHE_PREFIX+scope);}catch{}
    }
    const host=section?.querySelector(".baran-variable-products");
    if(category&&host)loadCatalog(host,category);
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",observeSection,{once:true});else observeSection();
})();