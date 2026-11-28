(function(){
  "use strict";
  const GATEWAY="baran-order-gateway";
  const ROOT_ID="baranInstantAppsRoot";
  const observedSections=new WeakSet();
  let products=[],activeProduct=null,quantity=100,quote=null,quoteTimer=null,quoteSequence=0,catalogPromise=null,paymentCurrency="USD",activeRequestId=null,lastOrderId=null,pollTimer=null,pollCount=0,orderSubmitted=false;
  const CATALOG_CACHE_KEY="baran_homscard_variable_catalog_v3";
  try{const cached=JSON.parse(sessionStorage.getItem(CATALOG_CACHE_KEY)||"null");if(cached&&Date.now()-cached.savedAt<10*60*1000&&Array.isArray(cached.products))products=cached.products;}catch{}
  const $=(id)=>document.getElementById(id);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const money=(v)=>{const n=Number(v);if(!Number.isFinite(n))return "—";if(n>0&&n<1e-12)return "<0.000000000001";return n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:12});};
  const productUnitPrice=(p)=>Number(p?.sale_unit_usd)>0?money(p.sale_unit_usd)+" $ · "+Number(p.sale_unit_syp||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:8})+" ل.س جديدة":"يُحسب حسب الكمية";
  const safeImage=(value)=>{try{const u=new URL(String(value||""));return u.protocol==="https:"?u.href:"";}catch{return "";}};
  async function invoke(body){
    if(!window.baranSupabaseClient?.functions)throw new Error("جلسة المتجر غير جاهزة. حدّث الصفحة وسجّل الدخول.");
    const {data,error}=await window.baranSupabaseClient.functions.invoke(GATEWAY,{body});
    if(error)throw new Error(data?.error||error.message||"تعذر الاتصال بخدمة الشحن.");
    if(!data?.success)throw new Error(data?.error||"تعذر تحميل البيانات المطلوبة.");
    return data;
  }
  function showMessage(node,message,isError){node.textContent=message;node.classList.toggle("is-error",!!isError);node.classList.toggle("is-ok",!isError);}
  function renderCatalog(host,category){
    if(!host)return;
    host.replaceChildren();
    const visibleProducts=products.filter(p=>{
      const c=String(p.category||"").replace(/^ال/,"");
      const source=String(p.source_category||"").trim().replace(/^ال/,"");
      const isJawaker=source==="جواكر"||/jawaker|جواكر/i.test(String(p.name||""));
      // Jawaker variable tokens belong inside the Jawaker game card, not the generic games list.
      if(category==="ألعاب"&&isJawaker)return false;
      if(category==="جواكر")return isJawaker;
      return c.includes(category)||category.includes(c);
    });
    host.hidden=category==="ألعاب"&&!visibleProducts.length;
    if(host.hidden)return;
    const head=el("div","baran-ia-heading");
    const sectionTitle=category==="محافظ"?"خدمات المحافظ الرقمية":"منتجات الشحن حسب الكمية";
      const sectionDescription=category==="محافظ"?"بيانات المحافظ وحدود التحويل وحقول الحساب كما يرسلها HomsCard API.":"كتالوج مباشر من HomsCard؛ الأسعار والتوفر وحدود الكمية حسب بيانات المورد.";
      const copy=el("div");copy.append(el("span","baran-ia-kicker","BARAN GAME · HomsCard API"),el("h3","",sectionTitle),el("p","",sectionDescription));/*,el("h3","","منتجات الشحن حسب الكمية"),el("p","","اختر المنتج، أدخل معرّف الحساب إذا طُلب، وحدد الكمية قبل مراجعة السعر."));
    head.append(copy,el("span","baran-ia-count",visibleProducts.length+" منتج"));
    host.append(head);
    if(!visibleProducts.length){host.append(el("div","baran-ia-empty","لا توجد منتجات متاحة حالياً ضمن هذا القسم. يرجى المحاولة لاحقاً."));return;}
    const grid=el("div","baran-ia-grid");
    visibleProducts.forEach(p=>{
      const card=el("article","baran-ia-card");
      const art=el("div","baran-ia-art");
      const image=safeImage(p.image);
      if(image){const img=el("img");img.src=image;img.alt=p.name;img.loading="lazy";img.onerror=()=>{img.remove();art.append(el("span","baran-ia-placeholder","✦"));};art.append(img);}
      else art.append(el("span","baran-ia-placeholder","✦"));

      const body=el("div","baran-ia-card-body");
      body.append(el("h4","",p.name),el("p","baran-ia-range","الكمية: "+Number(p.min_quantity).toLocaleString("en-US")+" – "+Number(p.max_quantity).toLocaleString("en-US")));
      const price=el("div","baran-ia-unit");price.append(el("small","","سعر الوحدة"),el("strong","",productUnitPrice(p)));
      const button=el("button","baran-ia-buy","عرض التفاصيل");
      button.type="button";button.addEventListener("click",()=>openProductDetails(p));
      body.append(price,button);card.append(art,body);grid.append(card);
    });
    host.append(grid);
  }
  async function refreshCatalog(){
    if(catalogPromise)return catalogPromise;
    catalogPromise=invoke({action:"homscard_variable_catalog"}).then(data=>{
      products=Array.isArray(data.products)?data.products:[];
      try{sessionStorage.setItem(CATALOG_CACHE_KEY,JSON.stringify({savedAt:Date.now(),products}));}catch{}
      document.querySelectorAll(".baran-variable-products").forEach(host=>{
        const section=host.closest("section");
        const category=section?.id==="automaticGames"?"ألعاب":section?.id==="jawakerStore"?"جواكر":section?.id==="appsStore"?"تطبيقات":section?.id==="telecomStore"?"اتصالات":"محافظ";
        if(host.isConnected)renderCatalog(host,category);
      });
      return products;
    }).finally(()=>{catalogPromise=null;});
    return catalogPromise;
  }
  async function loadCatalog(host,category){
    if(!host)return;
    if(products.length)renderCatalog(host,category);
    else host.replaceChildren(...Array.from({length:6},()=>{const skeleton=el("div","baran-ia-skeleton");skeleton.setAttribute("aria-hidden","true");return skeleton;}));
    try{await refreshCatalog();if(host.isConnected)renderCatalog(host,category);}
    catch(error){if(!products.length)host.replaceChildren(el("div","baran-ia-empty","تعذر تحديث المنتجات الآن. يرجى إعادة المحاولة بعد قليل."));}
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
    const detailsBuy=el("button","baran-ia-details-buy","شراء الآن");detailsBuy.type="button";detailsBuy.disabled=true;detailsBuy.title="الشراء غير متاح حالياً";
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
    [["USD","دولار أمريكي"],["SYP","ليرة سورية جديدة"]].forEach(([v,t])=>{const o=document.createElement("option");o.value=v;o.textContent=t;currency.append(o);});
    currency.addEventListener("change",()=>{paymentCurrency=currency.value;quote=null;$("baranIaPurchase").disabled=true;scheduleQuote();});
    player.addEventListener("input",()=>{quote=null;$("baranIaPurchase").disabled=true;scheduleQuote();});
    const note=el("p","baran-ia-note","كتالوج مباشر ومعاينة أسعار فقط. زر الشراء معطّل؛ لا يتم إنشاء طلب أو خصم رصيد أو شحن.");

    const status=el("p","baran-ia-status");status.id="baranIaStatus";status.setAttribute("role","status");
    const actions=el("div","baran-ia-actions");
    const back=el("button","baran-ia-back","رجوع لتفاصيل المنتج");back.type="button";back.addEventListener("click",()=>{form.hidden=true;details.hidden=false;summary.hidden=true;title.textContent="تفاصيل المنتج";});
    const review=el("button","baran-ia-review","مراجعة السعر");review.type="button";review.addEventListener("click",()=>fetchQuote(true));
    const purchase=el("button","baran-ia-purchase","مراجعة الطلب");purchase.type="button";purchase.disabled=true;purchase.title="الشراء غير متاح حالياً";purchase.id="baranIaPurchase";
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
    activeProduct=product;quantity=Number(product.min_quantity)||1;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;paymentCurrency="USD";
    const modal=ensureModal();$("baranIaTitle").textContent="تفاصيل المنتج";
    $("baranIaDetails").hidden=false;$("baranIaProduct").hidden=true;$("baranIaForm").hidden=true;$("baranIaReviewPanel").hidden=true;
    $("baranIaDetailImage").replaceChildren();
    const image=safeImage(product.image);
    if(image){const img=el("img");img.src=image;img.alt=product.name||"صورة المنتج";img.loading="lazy";img.onerror=()=>{img.remove();$("baranIaDetailImage").append(el("span","baran-ia-placeholder","✦"));};$("baranIaDetailImage").append(img);}
    else $("baranIaDetailImage").append(el("span","baran-ia-placeholder","✦"));
    $("baranIaDetailName").textContent=product.name||"المنتج";
    $("baranIaDetailDescription").textContent=product.description||("اشحن "+(product.name||"هذا المنتج")+" بالكمية التي تحتاجها. سيظهر السعر النهائي بعد حساب الكمية وقبل تأكيد الطلب.");
    $("baranIaDetailPrice").replaceChildren(el("small","","سعر الوحدة الحالي"),el("strong","",productUnitPrice(product)));
    $("baranIaDetailLimits").textContent="حدود الكمية: "+Number(product.min_quantity).toLocaleString("en-US")+" – "+Number(product.max_quantity).toLocaleString("en-US");
    $("baranIaDetailTarget").textContent=product.requires_target?"البيانات المطلوبة عند الشراء: "+(product.target_label||"معرّف الحساب"):"لا يتطلب هذا المنتج معرّف حساب إضافياً.";
    modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  function openCheckout(product){
    if(product)activeProduct=product;if(!activeProduct)return;product=activeProduct;
    quantity=Number(product.min_quantity)||1;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;paymentCurrency="USD";
    const modal=ensureModal();$("baranIaTitle").textContent="حاسبة الكمية";
    $("baranIaDetails").hidden=true;$("baranIaProduct").hidden=false;$("baranIaForm").hidden=false;$("baranIaReviewPanel").hidden=true;
    $("baranIaProduct").replaceChildren(el("strong","",product.name),el("span","","مراجعة طلبك"),el("small","",productUnitPrice(product)+" للوحدة"));
    const targetInput=$("baranIaPlayer"),targetLabel=document.querySelector('label[for="baranIaPlayer"]');
    targetInput.value="";targetInput.required=!!product.requires_target;targetInput.hidden=!product.requires_target;
    targetInput.placeholder=product.target_label||"أدخل بيانات الحساب";targetLabel.hidden=!product.requires_target;targetLabel.textContent=product.target_label||"بيانات الحساب";
     window.BaranPlayerNameCheck?.attach(targetInput,{product_code:product.product_code,name:product.name});
    $("baranIaStatus").textContent="";$("baranIaCurrency").value=paymentCurrency;$("baranIaPurchase").disabled=true;$("baranIaPurchase").textContent="مراجعة الطلب";$("baranIaReviewConfirm").textContent="متابعة";$("baranIaReviewConfirm").disabled=false;$("baranIaCheck").hidden=true;
    $("baranIaQuote").replaceChildren(el("span","","الإجمالي التقديري"),el("strong","","أدخل الكمية لحساب السعر."));
    const presets=$("baranIaPresets");presets.replaceChildren(el("small","baran-ia-presets-label","كميات سريعة — اختيارات للكمية وليست باقات ثابتة"));
    const min=Number(product.min_quantity),max=Number(product.max_quantity);
    const step=min>=10000?10000:min>=1000?1000:min>=200?100:min;
    const snap=value=>Math.min(max,Math.max(min,min+Math.floor((value-min)/step)*step));
    const vals=[min,snap(min*10),snap(min*100),max].filter((v,i,a)=>Number.isSafeInteger(v)&&v>=min&&v<=max&&a.indexOf(v)===i);
    vals.forEach(v=>{const b=el("button","baran-ia-preset",Number(v).toLocaleString("en-US"));b.type="button";b.addEventListener("click",()=>{quantity=v;quote=null;$("baranIaPurchase").disabled=true;updateQuantityUI();scheduleQuote();});presets.append(b);});
    updateQuantityUI();modal.hidden=false;document.body.classList.add("baran-ia-modal-open");scheduleQuote();
    if(product.requires_target)$("baranIaPlayer").focus();else $("baranIaQuantity").focus();
  }
  function openReview(){
    showMessage($("baranIaStatus"),"مراجعة السعر للمعاينة فقط؛ تأكيد الطلب معطّل حالياً.",true);
    return;
    if(!activeProduct||!quote)return;
    const playerId=$("baranIaPlayer").value.trim();
    if(activeProduct.requires_target&&playerId.length<2){showMessage($("baranIaStatus"),"أدخل معرّف الحساب أولاً.",true);return;}
    const total=paymentCurrency==="USD"?money(quote.sale_usd)+" $":Number(quote.sale_syp||0).toLocaleString("en-US")+" ل.س جديدة";
    const unit=paymentCurrency==="USD"?money(Number(quote.sale_usd||0)/Number(quote.quantity||quantity))+" $":(Number(quote.sale_syp||0)/Number(quote.quantity||quantity)).toLocaleString("en-US",{maximumFractionDigits:6})+" ل.س جديدة";
    const info=$("baranIaReviewInfo");info.replaceChildren();
    const row=(label,value)=>{const line=el("div","baran-ia-review-row");line.append(el("span","",label),el("strong","",value));info.append(line);};
    row("المنتج",activeProduct.name||"منتج الشحن");
    if(activeProduct.requires_target)row("Player ID",playerId);
    row("الكمية",Number(quote.quantity||quantity).toLocaleString("en-US")+" وحدة");
    row("سعر الوحدة",unit);
    row("الرصيد", "يُتحقق منه عند المتابعة");
    row("الإجمالي",total);
    $("baranIaForm").hidden=true;$("baranIaReviewPanel").hidden=false;$("baranIaTitle").textContent="مراجعة الطلب";
    showMessage($("baranIaStatus"),"راجع تفاصيل الطلب قبل المتابعة. لن يتم خصم الرصيد في مرحلة المعاينة.",false);
  }
  function closeCheckout(){if(pollTimer)clearTimeout(pollTimer);pollTimer=null;const m=$(ROOT_ID);if(m)m.hidden=true;document.body.classList.remove("baran-ia-modal-open");activeProduct=null;quote=null;activeRequestId=null;lastOrderId=null;orderSubmitted=false;}
  function changeQuantity(direction){if(!activeProduct)return;const min=Number(activeProduct.min_quantity)||1;const step=min>=10000?10000:min>=1000?1000:min>=200?100:min;quantity=Math.min(activeProduct.max_quantity,Math.max(activeProduct.min_quantity,quantity+direction*step));quote=null;$("baranIaPurchase").disabled=true;updateQuantityUI();scheduleQuote();}
  function updateQuantityUI(){const input=$("baranIaQuantity");if(input&&activeProduct){input.min=String(activeProduct.min_quantity);input.max=String(activeProduct.max_quantity);input.value=String(quantity);}}
  function scheduleQuote(){quoteSequence++;if(quoteTimer)clearTimeout(quoteTimer);quoteTimer=setTimeout(()=>{if(activeProduct)fetchQuote(false);},350);}
  async function fetchQuote(showErrors){
    if(!activeProduct)return;
    const playerId=$("baranIaPlayer").value.trim();
    const requestedProduct=activeProduct,requestedQuantity=quantity,requestedCurrency=paymentCurrency;
    const sequence=++quoteSequence;
    const button=document.querySelector(".baran-ia-review");button.disabled=true;showMessage($("baranIaStatus"),"جاري تحديث السعر حسب الكمية...",false);
    try{
      const data=await invoke({action:"homscard_variable_quote",product_id:requestedProduct.product_id,quantity:requestedQuantity,player_id:playerId,payment_currency:requestedCurrency});
      if(sequence!==quoteSequence||activeProduct!==requestedProduct||quantity!==requestedQuantity||paymentCurrency!==requestedCurrency)return;
      if(String(data?.quote?.product_id??"")!==String(requestedProduct.product_id??"") ||
         String(data?.quote?.product_name??"").trim()!==String(requestedProduct.name??"").trim()) {
        throw new Error("تعذر مطابقة المنتج مع تسعيرة المورد. حدّث الصفحة وحاول مجدداً؛ لم يتم إنشاء طلب أو خصم رصيد.");
      }
      quote=data.quote;
      const amount=requestedCurrency==="USD"?money(quote.sale_usd)+" $":Number(quote.sale_syp||0).toLocaleString("en-US")+" ل.س جديدة";
      const quotedUnit=Number(quote.sale_usd||0)/Number(quote.quantity||requestedQuantity);
      const unitAmount=requestedCurrency==="USD"?money(quotedUnit)+" $ / وحدة":(Number(quote.sale_syp||0)/Number(quote.quantity||requestedQuantity)).toLocaleString("en-US",{maximumFractionDigits:6})+" ل.س جديدة / وحدة";
      const productMeta=$("baranIaProduct")?.querySelector("small");
      if(productMeta)productMeta.textContent=requestedCurrency==="USD"?money(quotedUnit)+" $ للوحدة":(Number(quote.sale_syp||0)/Number(quote.quantity||requestedQuantity)).toLocaleString("en-US",{maximumFractionDigits:6})+" ل.س جديدة للوحدة";
      $("baranIaQuote").replaceChildren(el("span","","الإجمالي التقديري"),el("strong","",amount),el("small","",unitAmount+" · "+Number(quote.quantity).toLocaleString("en-US")+" وحدة"));
      const needsTarget=requestedProduct.requires_target&&playerId.length<2;
      $("baranIaPurchase").disabled=true;
      showMessage($("baranIaStatus"),"تم تحديث السعر للمعاينة فقط. الشراء والشحن غير متاحين حالياً.",false);
    }catch(error){
      if(sequence!==quoteSequence)return;
      quote=null;$("baranIaPurchase").disabled=true;showMessage($("baranIaStatus"),error.message,true);
    }finally{if(sequence===quoteSequence)button.disabled=false;}
  }
  async function createOrder(){
    showMessage($("baranIaStatus"),"الشراء والشحن غير متاحين حالياً. لم يتم إنشاء طلب أو خصم رصيد.",true);
    return;
    if(!activeProduct||!quote)return;
    const playerId=$("baranIaPlayer").value.trim();
    if(activeProduct.requires_target&&playerId.length<2){showMessage($("baranIaStatus"),"أدخل بيانات الحساب المطلوبة أولاً.",true);return;}
    if(!activeRequestId)activeRequestId=crypto.randomUUID();
    const button=$("baranIaReviewConfirm");button.disabled=true;
    showMessage($("baranIaStatus"),"جاري التحقق من جاهزية المورد وإنشاء الطلب...",false);
    try{
      const data=await invoke({action:"homscard_variable_create_order",product_id:activeProduct.product_id,
        quantity,player_id:playerId,payment_currency:paymentCurrency,request_id:activeRequestId});
      lastOrderId=data.order_id;activeRequestId=null;orderSubmitted=true;pollCount=0;$("baranIaCheck").hidden=false;
      showMessage($("baranIaStatus"),data.message||("تم تسجيل الطلب. الحالة: "+(data.status||"قيد المعالجة")+". رقم الطلب: "+data.order_id),false);
      $("baranIaPurchase").textContent="تم تسجيل الطلب";$("baranIaReviewConfirm").textContent="تم تسجيل الطلب";
      if(data.status!=="completed"&&data.status!=="rejected")scheduleStatusPoll();
    }catch(error){
      showMessage($("baranIaStatus"),error.message,true);
      // Keep the same request UUID on uncertain network failures to prevent duplicate orders.
    }finally{button.disabled=!quote||orderSubmitted;}
  }
  function scheduleStatusPoll(){
    if(pollTimer)clearTimeout(pollTimer);
    if(!lastOrderId||pollCount>=20)return;
    pollTimer=setTimeout(()=>{pollCount++;checkOrder(true);},15000);
  }
  async function checkOrder(silent){
    if(!lastOrderId)return;
    const button=$("baranIaCheck");button.disabled=true;
    try{
      const data=await invoke({action:"homscard_variable_check_order",order_id:lastOrderId});
      if(!silent||data.status==="completed"||data.status==="rejected")
        showMessage($("baranIaStatus"),data.message||("حالة الطلب: "+data.status),data.status==="rejected");
      if(data.status==="completed"){$("baranIaPurchase").textContent="تم الشحن بنجاح";$("baranIaReviewConfirm").textContent="تم الشحن بنجاح";if(pollTimer)clearTimeout(pollTimer);pollTimer=null;}
      else if(data.status==="rejected"){$("baranIaPurchase").textContent="تم الاسترداد";$("baranIaReviewConfirm").textContent="تم الاسترداد";if(pollTimer)clearTimeout(pollTimer);pollTimer=null;}
      else scheduleStatusPoll();
    }catch(error){if(!silent)showMessage($("baranIaStatus"),error.message,true);if(silent)scheduleStatusPoll();}
    finally{button.disabled=false;}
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
  const BARAN_USD_SYP_RATE=15657;
  const toSyp=(usd)=>Math.round(Number(usd)*BARAN_USD_SYP_RATE);
  function telecomPrice(p){
    const value=toSyp(p.supplier_cost_usd);
    return Number.isFinite(value)?value.toLocaleString("en-US")+" ل.س":"—";
  }
  function showTelecomPurchase(p){
    const modal=ensureTelecomModal(),details=$("baranTelecomDetails"),purchase=$("baranTelecomPurchase");
    activeTelecomProduct=p;details.hidden=true;purchase.hidden=false;
    $("baranTelecomModalTitle").textContent="واجهة الشراء · "+p.network;purchase.replaceChildren();
    const summary=el("div","baran-telecom-summary");
    summary.append(el("strong","",p.name),el("span","",telecomPrice(p)),el("small","","رقم الباقة: "+p.product_id));purchase.append(summary);
    const phoneSection=el("div","baran-telecom-required");
    const phoneTitle=el("h4","","رقم الهاتف المطلوب للشحن");
    const phoneWrap=el("label","baran-telecom-field");
    phoneWrap.append(el("span","",p.network==="MTN"?"رقم هاتف MTN":"رقم هاتف سيريتل"));
    const phoneInput=el("input");phoneInput.type="tel";phoneInput.name="telecom_phone";phoneInput.required=true;
    phoneInput.autocomplete="tel";phoneInput.inputMode="tel";phoneInput.dir="ltr";
    phoneInput.placeholder="09xxxxxxxx أو +9639xxxxxxxx";phoneInput.maxLength=14;phoneInput.minLength=9;
    phoneInput.pattern="(?:09\\d{8}|9\\d{8}|\\+9639\\d{8}|009639\\d{8})";
    phoneInput.title="أدخل رقم الخط السوري بصيغة 09xxxxxxxx أو +9639xxxxxxxx";
    phoneInput.setAttribute("aria-label",p.network==="MTN"?"رقم هاتف MTN":"رقم هاتف سيريتل");
    phoneWrap.append(phoneInput);phoneSection.append(phoneTitle,phoneWrap,
      el("small","baran-telecom-phone-hint","رقم الهاتف إلزامي لإتمام تعبئة الرصيد."));
    purchase.append(phoneSection);
    const params=telecomParams(p);
    if(params.length){
      const section=el("div","baran-telecom-required");section.append(el("h4","","حقول إضافية حسب API"));
      params.forEach(label=>{const wrap=el("label","baran-telecom-field");wrap.append(el("span","",label));const input=el("input");input.type="text";input.autocomplete="off";input.placeholder="أدخل "+label;input.setAttribute("aria-label",label);wrap.append(input);section.append(wrap);});
      purchase.append(section);
    }
    purchase.append(el("p","baran-telecom-readonly-note","واجهة معاينة فقط. الشراء والشحن وخصم المحفظة متوقفة حالياً."));
    const actions=el("div","baran-telecom-modal-actions");
    const back=el("button","baran-ia-back","رجوع للتفاصيل");back.type="button";back.addEventListener("click",()=>openTelecomDetails(p));
    const buy=el("button","baran-telecom-disabled-buy","شراء");buy.type="button";buy.disabled=true;buy.setAttribute("aria-disabled","true");
    actions.append(back,buy);purchase.append(actions);modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  function openTelecomDetails(p){
    const modal=ensureTelecomModal(),details=$("baranTelecomDetails"),purchase=$("baranTelecomPurchase");
    activeTelecomProduct=p;purchase.hidden=true;details.hidden=false;details.replaceChildren();$("baranTelecomModalTitle").textContent="تفاصيل الباقة";
    const imageUrl=telecomImage(p);
    if(imageUrl){const frame=el("div","baran-telecom-detail-art"),img=el("img");img.src=imageUrl;img.alt=p.name;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.onerror=()=>{frame.replaceChildren(telecomBrandArtwork(p.network));};frame.append(img);details.append(frame);}else details.append(telecomBrandArtwork(p.network));
    details.append(el("h4","",p.name),el("p","baran-telecom-network-label",p.network==="MTN"?"شبكة MTN سوريا":"شبكة سيريتل"));
    const price=el("div","baran-telecom-detail-price");price.append(el("span","","سعر الباقة"),el("strong","",telecomPrice(p)));details.append(price);
    const params=telecomParams(p),requirements=el("div","baran-telecom-info-block");requirements.append(el("h5","","البيانات المطلوبة للشحن"));
    requirements.append(el("p","","• رقم هاتف "+(p.network==="MTN"?"MTN":"سيريتل")+" — إلزامي لكل الباقات"));
    params.forEach(label=>requirements.append(el("p","","• "+label)));
    details.append(requirements);
    const qty=p?.qty_values&&typeof p.qty_values==="object"?p.qty_values:null;
    if(qty&&(qty.min||qty.max)){const range=el("div","baran-telecom-info-block");range.append(el("h5","","حدود الكمية"));range.append(el("p","","الحد الأدنى: "+(qty.min??"غير محدد")+" · الحد الأعلى: "+(qty.max??"غير محدد")));details.append(range);}
    details.append(el("p","baran-telecom-readonly-note","تعرض هذه الصفحة معلومات الباقة وبيانات الشحن المطلوبة."));
    const next=el("button","baran-telecom-next","الانتقال إلى واجهة الشراء");next.type="button";next.addEventListener("click",()=>showTelecomPurchase(p));details.append(next);
    modal.hidden=false;document.body.classList.add("baran-ia-modal-open");
  }
  async function loadTelecomCostCatalog(host){
    if(!host)return;host.replaceChildren(el("div","baran-ia-empty","جارٍ تحميل باقات الاتصالات من HomsCard مباشرة…"));
    try{
      const data=await invoke({action:"homscard_telecom_catalog"}),rows=Array.isArray(data.products)?data.products:[];
      host.replaceChildren();
      const head=el("div","baran-ia-heading"),copy=el("div");
      copy.append(el("span","baran-ia-kicker","BARAN GAME · الاتصالات"),el("h3","","باقات سيريتل وMTN"),
        el("p","","الأسعار بالليرة السورية حسب سعر الصرف المعتمد، دون أرباح. الصور وتفاصيل الباقات للمعاينة فقط."));
      head.append(copy,el("span","baran-ia-count",rows.length+" باقة · تحديث مباشر"));host.append(head);
      if(!rows.length){host.append(el("div","baran-ia-empty","لا توجد باقات اتصالات متاحة حالياً."));return;}
      const chooser=el("div","baran-telecom-network-choices");
      const packages=el("div","baran-telecom-network-packages");packages.hidden=true;
      const back=el("button","baran-telecom-network-back","← العودة لشركات الاتصالات");back.type="button";back.hidden=true;
      const imageNote=el("p","baran-telecom-image-note","جميع الباقات معروضة للمعاينة فقط، وحالة الشحن: غير متاح حالياً.");
      host.append(chooser,imageNote,back,packages);
      const networks=[{key:"سيريتل",label:"سيريتل",sub:"باقات وخدمات سيريتل"},{key:"MTN",label:"MTN سوريا",sub:"باقات وخدمات MTN"}];
      networks.forEach(network=>{
        const group=rows.filter(p=>p.network===network.key);
        if(!group.length)return;
        const card=el("button","baran-telecom-network-card");
        card.type="button";card.append(telecomBrandArtwork(network.key,true),
          el("strong","",network.label),el("small","",network.sub),el("span","baran-telecom-network-count",group.length+" باقة"));
        card.addEventListener("click",()=>{
          chooser.hidden=true;imageNote.hidden=true;packages.hidden=false;back.hidden=false;
          packages.replaceChildren(el("h4","baran-telecom-network-title",network.label+" · الباقات"));
          const grid=el("div","baran-ia-grid");
          group.forEach(p=>{
            const card=el("article","baran-ia-card baran-telecom-cost-card"),art=el("div","baran-ia-art baran-telecom-card-art"),image=telecomImage(p);
            if(image){const img=el("img");img.src=image;img.alt=p.name;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.onerror=()=>{art.replaceChildren(telecomBrandArtwork(p.network));};art.append(img);}
            else art.append(telecomBrandArtwork(p.network));
            const body=el("div","baran-ia-card-body");body.append(el("h4","",p.name));
            const price=el("div","baran-ia-unit");price.append(el("small","","السعر بالليرة السورية"),el("strong","",telecomPrice(p)));
            body.append(price,el("span","baran-telecom-status is-unavailable","غير متاح حالياً"));
            const details=el("button","baran-telecom-details-button","عرض التفاصيل");details.type="button";details.addEventListener("click",()=>openTelecomDetails(p));
            if(image)card.append(telecomNetworkLogo(p.network));
            card.append(art,body,details);grid.append(card);
          });
          packages.append(grid);
        });
        chooser.append(card);
      });
      back.addEventListener("click",()=>{packages.hidden=true;chooser.hidden=false;imageNote.hidden=false;back.hidden=true;packages.replaceChildren();});
    }catch(error){host.replaceChildren(el("div","baran-ia-empty","تعذر تحميل باقات الاتصالات: "+(error?.message||"خطأ غير معروف")));}
  }
  function observeSection(){
    const sections=[["automaticGames","ألعاب"],["appsStore","تطبيقات"],["digitalWalletsStore","محافظ"]];
    sections.forEach(([id,category])=>{
      const section=$(id);if(!section||observedSections.has(section))return;
      observedSections.add(section);
      if(id==="digitalWalletsStore"){
        const legacyWalletCatalog=section.querySelector(".baran-wallet-services");
        if(legacyWalletCatalog)legacyWalletCatalog.hidden=true;
      }
      let host=section.querySelector(".baran-variable-products");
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
  window.loadBaranInstantApps=()=>observeSection();
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",observeSection,{once:true});else observeSection();
})();