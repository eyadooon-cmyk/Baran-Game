let homscardCatalogCache=[];
let homscardLastAuditRows=[];
let homscardRequestBusy=false;
let homscardAuditRunId=null;
let homscardCatalogPage=0;
let homscardCatalogLastFilterKey=null;
const HOMSCARD_CATALOG_PAGE_SIZE=18;
function homscardCatalogGroup(product){
  const name=String(product?.name||"").normalize("NFKC").toLocaleLowerCase();
  const category=String(product?.category||"").normalize("NFKC").toLocaleLowerCase();
  const value=name+" "+category;
  const has=(re)=>re.test(value);
  if(has(/بيع حسابات|حساب للبيع|account for sale|game account|accounts sale/))return "حسابات — خارج العرض";
  if(has(/pubg|ببجي|شدات|uc pack/))return "PUBG Mobile";
  if(has(/انتقام السلاطين|النجاة في السقيع|النجاة في الصقيع|rise of kingdoms|state of survival/))return "ألعاب استراتيجية أخرى";
  if(has(/free fire|فري فاير|جواهر فري/))return "Free Fire";
  if(has(/jawaker|جواكر/))return "Jawaker";
  if(has(/yalla ludo|يلا لودو|لودو كلوب|ludo/))return "يلا لودو";
  if(has(/billiard|بلياردو|8 ball|pool/))return "ألعاب البلياردو";
  if(has(/clash of clans|clash royale|كلاش/))return "Clash of Clans / Royale";
  if(has(/delta force/))return "Delta Force";
  if(has(/mobile legends|mlbb/))return "Mobile Legends";
  if(has(/telegram stars|نجوم تيلجرام|نجوم تلغرام/))return "Telegram Stars";
  if(has(/chatgpt|openai|gpt\b|claude|gemini|midjourney|ai service|ذكاء اصطناعي/))return "خدمات الذكاء الاصطناعي";
  if(has(/vpn|nordvpn|expressvpn|surfshark/))return "اشتراكات VPN";
  if(has(/syriatel|سيرياتيل|mtn|ام تي ان|mt n|touch|alfa|الفا|ألفا|تشريج مباشر|رصيد هاتف|ميغات|دولارات الفا/))return "شحن الاتصالات";
  if(has(/itunes|ايتونز|apple gift|psn|playstation|steam|ستيم|xbox|nintendo|amazon gift|google play|razer gold|visa|فيزا|shein|شي ان|بطاقات هدايا|اكواد تشريج|أكواد تشريج|اكواد جاهزة|أكواد جاهزة/))return "بطاقات وأكواد رقمية";
  if(has(/sham cash|شام كاش|whish|usdt|wallet|محفظة|تحويل دولارات/))return "محافظ وتحويلات";
  if(has(/netflix|shahid|شاهد|iptv|watch|اشتراك|subscription|premium monthly/))return "اشتراكات رقمية";
  if(has(/domain|دومين|hosting|استضافة/))return "دومينات وخدمات مواقع";
  if(has(/sugo|livu|liv u|imo|tango|bigo|poppo|likee|tumile|meyo|mixu|yalla live|ddlive|look|telegram stars|تلغرام ستارز/))return "تطبيقات وشحن تطبيقات";
  if(category==="تطبيقات"||category==="apps"||category==="application")return "تطبيقات وشحن عملات التطبيقات — تصنيف المورد عام";
  if(has(/roblox|روبلكس|minecraft|fortnite|mobile game|game/))return "ألعاب أخرى";
  return "غير مصنف — مراجعة يدوية";
}
function homscardSafeImageUrl(value){
  const raw=String(value||"").trim();
  try{const url=new URL(raw);return url.protocol==="https:"?url.href:"";}catch(_){return "";}
}
function homscardRenderCatalogPageNav(parent,totalPages){
  if(totalPages<=1)return;
  const nav=opsNode("div","homscard-gallery-pagination");
  const previous=opsNode("button","secondary","السابق");
  const next=opsNode("button","secondary","التالي");
  const label=opsNode("span","","صفحة "+(homscardCatalogPage+1)+" من "+totalPages);
  previous.type=next.type="button";
  previous.disabled=homscardCatalogPage<=0;
  next.disabled=homscardCatalogPage>=totalPages-1;
  previous.onclick=()=>{homscardCatalogPage=Math.max(0,homscardCatalogPage-1);renderHomsCardCatalog();};
  next.onclick=()=>{homscardCatalogPage=Math.min(totalPages-1,homscardCatalogPage+1);renderHomsCardCatalog();};
  nav.append(previous,label,next);parent.appendChild(nav);
}
function renderHomsCardCatalog(){
  const toolsBox=document.getElementById("opsHomsCatalogTools");
  const results=document.getElementById("opsHomsCatalogResults");
  const count=document.getElementById("opsHomsCatalogCount");
  const search=document.getElementById("opsHomsCatalogSearch");
  const category=document.getElementById("opsHomsCatalogCategory");
  const availability=document.getElementById("opsHomsCatalogAvailability");
  const typeFilter=document.getElementById("opsHomsCatalogType");
  if(!toolsBox||!results||!count||!search||!category||!availability)return;
  toolsBox.classList.remove("hidden");
  const term=String(search.value||"").trim().toLocaleLowerCase();
  const selectedCategory=category.value;
  const selectedAvailability=availability.value;
  const selectedType=typeFilter?.value||"";
  const filterKey=[term,selectedCategory,selectedAvailability,selectedType].join("\u001f");
  if(filterKey!==homscardCatalogLastFilterKey){homscardCatalogLastFilterKey=filterKey;homscardCatalogPage=0;}
  const filtered=homscardCatalogCache.filter(p=>{
    const haystack=[p.name,p.category,p.code,p.product_code,p.id].map(v=>String(v??"")).join(" ").toLocaleLowerCase();
    if(term&&!haystack.includes(term))return false;
    if(selectedCategory&&String(p.category??"")!==selectedCategory)return false;
    if(selectedAvailability==="available"&&p.available!==true)return false;
    if(selectedAvailability==="unavailable"&&p.available!==false)return false;
    if(selectedType&&!homscardLastAuditRows.some(row=>String(row.p?.id)===String(p.id)&&row.kind===selectedType))return false;
    return true;
  });
  const totalPages=Math.max(1,Math.ceil(filtered.length/HOMSCARD_CATALOG_PAGE_SIZE));
  homscardCatalogPage=Math.min(homscardCatalogPage,totalPages-1);
  const pageRows=filtered.slice(homscardCatalogPage*HOMSCARD_CATALOG_PAGE_SIZE,(homscardCatalogPage+1)*HOMSCARD_CATALOG_PAGE_SIZE);
  count.textContent="عرض "+filtered.length+" من أصل "+homscardCatalogCache.length+" منتج · "+totalPages+" صفحة";
  results.replaceChildren();
  if(!filtered.length){results.appendChild(opsNode("div","homscard-empty","ما لقينا منتجات مطابقة. جرّب كلمة بحث أو تصنيفاً آخر."));return;}
  const groups=new Map();
  pageRows.forEach(product=>{
    const group=homscardCatalogGroup(product);
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(product);
  });
  const fragment=document.createDocumentFragment();
  [...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],"ar")).forEach(([group,products])=>{
    const section=opsNode("section","homscard-gallery-group");
    const heading=opsNode("div","homscard-gallery-group-heading");
    heading.append(opsNode("strong","",group),opsNode("span","",products.length+" منتج في هذه الصفحة"));
    section.appendChild(heading);
    const grid=opsNode("div","homscard-gallery-grid");
    products.forEach(p=>{
      const card=opsNode("article","homscard-gallery-card");
      const media=opsNode("div","homscard-product-media");
      const fallback=opsNode("div","homscard-product-image-fallback","BARAN");
      media.appendChild(fallback);
      const pageImage=Array.isArray(p.page_images)?p.page_images.find(url=>homscardSafeImageUrl(url)&&!/homscard_logo/i.test(String(url))):"";
      const imageUrl=homscardSafeImageUrl(p.image)||homscardSafeImageUrl(pageImage);
      if(imageUrl){
        const image=opsNode("img","homscard-product-image");
        image.src=imageUrl;image.alt=String(p.name||"صورة المنتج");image.loading="lazy";image.decoding="async";image.referrerPolicy="no-referrer";
        fallback.hidden=true;
        image.onerror=()=>{image.remove();fallback.hidden=false;};
        media.appendChild(image);
      }
      const body=opsNode("div","homscard-gallery-card-body");
      body.appendChild(opsNode("strong","homscard-gallery-product-name",opsText(p.name)));
      body.appendChild(opsNode("div","homscard-product-meta","تصنيف المورد: "+opsText(p.category)+" · ID: "+opsText(p.id)));
      const price=Number(p.price);
      body.appendChild(opsNode("div","homscard-product-price",Number.isFinite(price)&&price>0?price.toLocaleString("en-US",{maximumFractionDigits:8})+" USD":"السعر غير صالح / يحتاج مراجعة"));
      body.appendChild(opsNode("span","homscard-product-state"+(p.available===true?"":" unavailable"),p.available===true?"متوفر لدى المورد":p.available===false?"غير متوفر":"حالة التوفر غير معروفة"));
      const metadata=opsNode("details","homscard-product-meta homscard-product-details");
      metadata.appendChild(opsNode("summary","","تفاصيل المنتج والطلب"));
      const formatCatalogValue=value=>{
        if(value===null||value===undefined||value==="")return "غير متوفر في بيانات المورد";
        let formatted;try{formatted=typeof value==="string"?value:JSON.stringify(value);}catch(_){formatted=String(value);}
        return String(formatted).slice(0,1200);
      };
      metadata.append(
        opsNode("div","homscard-product-meta","نوع المنتج: "+formatCatalogValue(p.product_type)),
        opsNode("div","homscard-product-meta","خيارات الكمية: "+formatCatalogValue(p.qty_values)),
        opsNode("div","homscard-product-meta","حقول الطلب: "+formatCatalogValue(p.params)),
        opsNode("div","homscard-product-meta","التصنيف التنظيمي المقترح: "+group),
        opsNode("div","homscard-product-meta","حالة المراجعة: "+(p.available===true&&Number.isFinite(price)&&price>0?"متاح وسعره موجب — لا يعني اعتماد البيع":"موقوف عن العرض التجاري لحين المراجعة"))
      );
      if(p.page_description||p.page_text||p.page_images?.length){
        const pageDetails=opsNode("details","homscard-product-meta");
        pageDetails.appendChild(opsNode("summary","","تفاصيل صفحة حمص كارد الكاملة"));
        if(p.page_text)pageDetails.appendChild(opsNode("div","homscard-product-meta","النص المستخرج: "+String(p.page_text).slice(0,1200)));
        if(p.page_description)pageDetails.appendChild(opsNode("div","homscard-product-meta",String(p.page_description).slice(0,1200)));
        if(p.page_images?.length){
          const pageGallery=opsNode("div","homscard-page-image-gallery");
          p.page_images.slice(0,6).forEach((src,index)=>{
            const pageImg=opsNode("img","homscard-page-image");
            pageImg.src=homscardSafeImageUrl(src);pageImg.alt=String(p.name||"")+" — صورة "+(index+1);pageImg.loading="lazy";pageImg.referrerPolicy="no-referrer";
            pageImg.onerror=()=>pageImg.remove();
            pageGallery.appendChild(pageImg);
          });
          pageDetails.appendChild(pageGallery);
        }
        body.appendChild(pageDetails);
      }
      card.append(media,body);body.appendChild(metadata);grid.appendChild(card);
    });
    section.appendChild(grid);fragment.appendChild(section);
  });
  results.appendChild(fragment);
  homscardRenderCatalogPageNav(results,totalPages);
}
function homscardAutoAuditParse(value){
  if(value===null||value===undefined||value==="")return null;
  if(typeof value!=="string")return value;
  try{return JSON.parse(value);}catch(_){return value;}
}
function homscardStableAuditValue(value){
  if(Array.isArray(value))return value.map(homscardStableAuditValue);
  if(value&&typeof value==="object"){
    return Object.fromEntries(Object.keys(value).sort().map(key=>[key,homscardStableAuditValue(value[key])]));
  }
  return value??null;
}
function homscardProductPageFingerprint(product){
  const identity={
    id:String(product?.id??""),
    name:String(product?.name??""),
    category:String(product?.category??""),
    description:String(product?.description??""),
    product_type:String(product?.product_type??""),
    params:homscardStableAuditValue(product?.params??[]),
    qty_values:homscardStableAuditValue(product?.qty_values??null)
  };
  return JSON.stringify(identity);
}
function homscardAutoAuditText(value){
  return String(value??"").normalize("NFKC").toLocaleLowerCase().replace(/[ـًٌٍَُِّْ]/g," ").replace(/\s+/g," ").trim();
}
function homscardAutoAuditNumber(value){
  if(typeof value==="number")return Number.isFinite(value)&&value>0?value:null;
  if(typeof value!=="string")return null;
  const s=value.trim().replace(/,/g,".");
  if(!/^\d+(?:\.\d+)?$/.test(s))return null;
  const n=Number(s);
  return Number.isFinite(n)&&n>0?n:null;
}
function homscardAutoAuditQuantities(value){
  const root=homscardAutoAuditParse(value),found=[];
  const seen=new Set();
  const add=(v)=>{const n=homscardAutoAuditNumber(v);if(n!==null&&!seen.has(n)){seen.add(n);found.push(n);}};
  const visit=(node,depth=0)=>{
    if(depth>7||node===null||node===undefined)return;
    if(typeof node==="number"||typeof node==="string"){add(node);return;}
    if(Array.isArray(node)){node.forEach(v=>visit(v,depth+1));return;}
    if(typeof node==="object"){
      const keys=["value","quantity","qty","amount","count","units","min","max"];
      let used=false;
      for(const key of keys)if(Object.prototype.hasOwnProperty.call(node,key)){add(node[key]);used=true;}
      if(!used){
        for(const [key,val] of Object.entries(node)){
          if(/^\d+(?:\.\d+)?$/.test(key)&&(val===true||val===1||val==="1"))add(key);
          else if(typeof val==="object"||Array.isArray(val))visit(val,depth+1);
          else if(typeof val==="string"&&/^\d+(?:\.\d+)?$/.test(val))add(val);
        }
      }
    }
  };
  visit(root);
  return found.sort((a,b)=>a-b);
}
function homscardAutoAuditKeys(value){
  const root=homscardAutoAuditParse(value),found=[],seen=new Set();
  const add=(v)=>{
    if(typeof v!=="string")return;
    const s=v.trim();
    if(!s||s.length>120||/^\d+$/.test(s))return;
    const k=s.toLocaleLowerCase();
    if(!seen.has(k)){seen.add(k);found.push(s);}
  };
  const visit=(node,depth=0)=>{
    if(depth>7||node===null||node===undefined)return;
    if(typeof node==="string"){
      const s=node.trim();
      if((s.startsWith("{")&&s.endsWith("}"))||(s.startsWith("[")&&s.endsWith("]"))){
        try{visit(JSON.parse(s),depth+1);return;}catch(_){}
      }
      add(s);return;
    }
    if(Array.isArray(node)){node.forEach(v=>visit(v,depth+1));return;}
    if(typeof node==="object"){
      for(const [key,val] of Object.entries(node)){
        if(!/^\d+$/.test(key))add(key);
        if(typeof val==="string")add(val);
        else if(val&&typeof val==="object")visit(val,depth+1);
      }
    }
  };
  visit(root);
  return found;
}
function homscardAutoAuditOne(p){
  const name=String(p.name||""),category=String(p.category||"");
  const type=homscardAutoAuditText(p.product_type||"");
  const pageTitle=String(p.page_title||"");
  const pageText=homscardAutoAuditText([p.page_title,p.page_description,p.page_text].filter(Boolean).join(" "));
  // Classification evidence must describe the product identity, not generic page-template copy.
  const identity=homscardAutoAuditText([name,category,pageTitle].filter(Boolean).join(" "));
  const params=Array.isArray(p.params)?p.params:(p.params==null?[]:[p.params]);
  const keys=homscardAutoAuditKeys(params),paramText=homscardAutoAuditText(keys.join(" "));
  const options=homscardAutoAuditQuantities(p.qty_values);
  const subscriptionWords=/(اشتراك|شهري|شهر|سنوي|سنة|أسبوع|يوم|subscription|monthly|month|annual|yearly|weekly|duration|days?)/i;
  const explicitSubscriptionWords=/(اشتراك|subscription|membership)/i;
  const accountWords=/(player.?id|user.?id|uid|account|server|zone|email|login|معرف|آيدي|سيرفر|حساب|بريد|رقم اللاعب)/i;
  const typeSubscription=/^(subscription|membership|time|duration)$/i.test(type);
  const typeVariable=/^(quantity|variable|top.?up|recharge|amount|custom)$/i.test(type);
  const hasDuration=subscriptionWords.test(identity)||typeSubscription;
  const hasExplicitSubscription=explicitSubscriptionWords.test(identity)||typeSubscription;
  const hasVariableEvidence=options.length>0||typeVariable;
  const hasPackEvidence=/(شدات|جواهر|توكن|كوين|عملات|uc|diamond|gem|token|coin|credits|points)/i.test(identity)&&/\d/.test(identity);
  let kind="غير محسوم",confidence="منخفض",reason="المعلومات المتاحة لا تكفي لتحديد طريقة البيع دون تخمين.";
  if(typeVariable){
    kind="كمية متغيرة محتملة";
    confidence=options.length?"متوسط":"منخفض";
    reason=options.length?"نوع المورد quantity وتوجد قيم كمية منظمة؛ هذا لا يثبت أن السعر سعر وحدة.":"نوع المورد quantity لكن خيارات الكمية غير متاحة.";
  }else if(typeSubscription){
    kind="اشتراك بمدة محتملة";
    confidence="متوسط";
    reason="نوع المورد يشير إلى اشتراك؛ يلزم تأكيد المدة والتفعيل.";
  }else if(hasExplicitSubscription){
    kind="اشتراك بمدة محتملة";
    confidence="متوسط";
    reason="اسم المنتج أو تصنيفه يذكر اشتراكاً صراحةً؛ يلزم تأكيد المدة وطريقة التفعيل.";
  }else if(hasDuration){
    kind="غير محسوم";
    confidence="منخفض";
    reason="توجد إشارة زمنية في هوية المنتج فقط؛ لا تكفي وحدها لإثبات أن المنتج اشتراك.";
  }else if(type==="package"){
    kind="باقة ثابتة مؤكدة من API";
    confidence="مرتفع";
    reason="واجهة HomsCard API تصنف المنتج صراحةً package؛ لا توجد حدود كمية، لذلك يعامل كباقة ثابتة. هذا التصنيف لا يثبت نجاح تنفيذ الشحن.";
  }else if(options.length){
    kind="كمية متغيرة محتملة";
    confidence="متوسط";
    reason="توجد قيم كمية منظمة؛ هذا لا يثبت أن سعر المورد سعر وحدة.";
  }else if(hasPackEvidence){
    kind="باقة ثابتة محتملة";
    confidence="منخفض";
    reason="اسم المنتج يوحي بباقة ذات قيمة محددة؛ لم يتوفر دليل بنيوي يؤكد ثباتها.";
  }
  const price=homscardAutoAuditNumber(p.price);
  const account=accountWords.test(paramText+" "+pageText);
  const missing=[];
  if(!p.product_type)missing.push("نوع المنتج غير موجود في API");
  if(typeVariable&&!p.qty_values)missing.push("نوع quantity لكن خيارات الكمية غير متاحة");
  if(!params.length)missing.push("لا توجد حقول إدخال ظاهرة");
  if(price===null)missing.push("السعر غير رقمي أو غير صالح");
  const needsReview=kind==="غير محسوم"||confidence==="منخفض";
  return {p,kind,confidence,reason,options,keys,account,price,missing,hasDuration,hasExplicitSubscription,hasVariableEvidence,hasPackEvidence,needsReview};
}
function homscardAutoAuditSelfTests(){
  const cases=[
    [{name:"PUBG 60 UC",product_type:"package",price:"1.2"}, "باقة ثابتة محتملة"],
    [{name:"Free Fire",product_type:"package",price:1}, "غير محسوم"],
    [{name:"شحن حسب الكمية",product_type:"quantity",qty_values:[100,500],price:0.2}, "كمية متغيرة محتملة"],
    [{name:"شحن",qty_values:100,price:0.2}, "كمية متغيرة محتملة"],
    [{name:"اشتراك شهري",product_type:"package"}, "اشتراك بمدة محتملة"],
    [{name:"VPN Premium 30 days",product_type:"package"}, "غير محسوم"],
    [{name:"VPN subscription 30 days",product_type:"package"}, "اشتراك بمدة محتملة"],
    [{name:"Game credits",product_type:"package"}, "غير محسوم"],
    [{name:"خدمة",product_type:"package",qty_values:"غير محدد"}, "غير محسوم"],
    [{name:"منتج",product_type:"package",qty_values:[{"quantity":"1000"}]}, "كمية متغيرة محتملة"],
    [{id:1427,name:"Yomee ID",product_type:"quantity",qty_values:{min:1,max:365},price:0.01}, "كمية متغيرة محتملة"],
    [{name:"100M 0ModdedCar GTA5",product_type:"package",page_text:"subscription available 24/7 within one day"}, "غير محسوم"],
    [{name:"Iptv اشتراك 3 أشهر",product_type:"package",page_text:"generic product page"}, "اشتراك بمدة محتملة"],
    [{name:"Service",product_type:"package",page_text:"Price per unit · available 24/7"}, "غير محسوم"]
  ];
  const failures=cases.filter(([input,expected])=>homscardAutoAuditOne(input).kind!==expected);
  return {total:cases.length,passed:cases.length-failures.length,failures:failures.map(([input,expected])=>({name:input.name,expected,actual:homscardAutoAuditOne(input).kind}))};
}
async function homscardMergeSavedSuccessfulPages(){
  const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});
  if(error||!data?.success)throw new Error(data?.error||error?.message||"تعذر استرجاع الصفحات الناجحة السابقة");
  const saved=new Map((data.data||[]).filter(row=>row.page_status==="success"&&row.page_data?.extraction_status==="extracted").map(row=>[String(row.product_id),{
    page:row.page_data,
    productData:row.page_product_data||row.product_data,
    checkedAt:row.page_updated_at||row.updated_at
  }]));
  let restored=0;
  const freshnessMs=7*24*60*60*1000;
  for(const product of homscardCatalogCache){
    const cached=saved.get(String(product.id));
    if(!cached?.page||!cached.productData)continue;
    const sameProduct=homscardProductPageFingerprint(cached.productData)===homscardProductPageFingerprint(product);
    const checkedAt=Date.parse(cached.checkedAt||"");
    const fresh=Number.isFinite(checkedAt)&&Date.now()-checkedAt<freshnessMs;
    if(!sameProduct||!fresh)continue;
    const page=cached.page;
    // Restore only a recent successful page for the exact current product identity.
    product.page_title=page.title||"";
    product.page_description=page.description||"";
    product.page_text=page.text||"";
    product.page_images=Array.isArray(page.images)?page.images:[];
    product.page_availability=page.availability||"unknown";
    product.page_extraction_status="extracted";
    product.page_status="success";
    product.page_error="";
    restored++;
  }
  return restored;
}
const HOMSCARD_AGREED_PRODUCT_IDS=Object.freeze(["78","79","80","81","82","83","89","90","91","649","1289","1290","95","96","92","93","94","483","484"]);
const HOMSCARD_TELECOM_PAGE_AUDIT_IDS=Object.freeze(["1365","1366","1367","192","315","581","583","585","586","587","589","590","591","592","593","594","596","597","598","625"]);
async function homscardInspect8BallPoolPages(){
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHoms8BallPoolPageAuditButton");
  const ids=["140","141","142","143","144","145","146"];
  if(!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length){
    if(status)status.textContent="حمّل كتالوج HomsCard أولاً؛ لن يبدأ الفحص قبل توفر بيانات المنتجات.";
    return;
  }
  const byId=new Map(homscardCatalogCache.filter(p=>p&&/^\\d{1,10}$/.test(String(p.id??""))).map(p=>[String(p.id),p]));
  const missing=ids.filter(id=>!byId.has(id));
  if(missing.length){
    if(status)status.textContent="توقف الفحص الآمن: لم أجد معرّفات باقات 8 Ball Pool التالية في الكتالوج المحمّل: "+missing.join("، ")+". لم يبدأ أي اتصال لفحص الصفحات.";
    return;
  }
  const products=ids.map(id=>byId.get(id));
  if(button)button.disabled=true;
  let inspected=0,failed=0;
  try{
    if(status)status.textContent="جارٍ فحص صفحات باقات 8 Ball Pool السبع فقط (140–146)…";
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"product_pages",products_id:ids}});
    if(error)throw new Error(error.message||"تعذر جلب صفحات الباقات");
    if(!data?.success||!Array.isArray(data.data))throw new Error(data?.error||"تعذر قراءة نتائج فحص الصفحات");
    const resultById=new Map(data.data.map(row=>[String(row.id),row]));
    for(const p of products){
      const row=resultById.get(String(p.id));
      if(row){
        p.page_title=row.title||"";
        p.page_description=row.description||"";
        p.page_text=row.text||"";
        p.page_images=Array.isArray(row.images)?row.images:[];
        p.page_availability=row.availability||"unknown";
        p.page_extraction_status=row.page_status||row.extraction_status||"unverified";
        p.page_status=row.success===true&&p.page_extraction_status==="extracted"?"success":"failed";
        p.page_error=row.error||row.extraction_note||"";
      }else{
        p.page_status="failed";
        p.page_extraction_status="missing_response";
        p.page_error="لم يرجع الموصل نتيجة لهذا المعرّف";
      }
      if(p.page_status==="success")inspected++;else failed++;
    }
    // Store these seven page checks as a separate audit run; do not overwrite the 15-product audit.
    homscardAuditRunId=crypto.randomUUID();
    await homscardPersistAuditRows(products,products.map(p=>homscardAutoAuditOne(p)));
    if(status)status.textContent="انتهى فحص باقات 8 Ball Pool السبع فقط: نجح استخراج "+inspected+" صفحة، وتعذر استخراج "+failed+". حُفظت النتائج في تدقيق مستقل. لم يتم فحص بقية الكتالوج أو إنشاء طلب أو تنفيذ شحن.";
    if(typeof renderHomsCardCatalog==="function")renderHomsCardCatalog();
  }catch(error){
    console.error("[HomsCard 8 Ball Pool seven-page audit]",error);
    if(status)status.textContent="توقف فحص باقات 8 Ball Pool: "+(error?.message||"خطأ غير معروف")+". لم يتم إنشاء أي طلب أو شحن.";
  }finally{
    if(button)button.disabled=false;
  }
}
async function homscardInspectAgreedProductPages(){
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsAgreedPageAuditButton");
  if(!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length){if(status)status.textContent="ما تم تحميل الكتالوج بعد. اضغط أولاً «📦 جلب المنتجات من HomsCard» داخل مركز حمص كارد، وانتظر ظهور عدد المنتجات، ثم اضغط زر الفحص مرة ثانية. لم يبدأ فحص الصفحات ولم يتم تنفيذ أي طلب.";return;}
  const byId=new Map(homscardCatalogCache.filter(p=>p&&/^\d{1,10}$/.test(String(p.id??""))).map(p=>[String(p.id),p]));
  const missing=HOMSCARD_AGREED_PRODUCT_IDS.filter(id=>!byId.has(id));
  const products=HOMSCARD_AGREED_PRODUCT_IDS.filter(id=>byId.has(id)).map(id=>byId.get(id));
  if(missing.length){if(status)status.textContent="توقف الفحص الآمن: لم أجد هذه المعرّفات في الكتالوج الحالي: "+missing.join(", ")+". لم يبدأ أي طلب فحص.";return;}
  if(products.length!==HOMSCARD_AGREED_PRODUCT_IDS.length){if(status)status.textContent="توقف الفحص: عدد المنتجات لا يطابق قائمة SKU المعتمدة. لم يبدأ أي طلب.";return;}
  if(button)button.disabled=true;
  let inspected=0,failed=0;
  try{
    if(status)status.textContent="فحص باقات PUBG وFree Fire وجواكر المعتمدة (19 SKU) فقط…";
    if(!homscardAuditRunId)homscardAuditRunId=crypto.randomUUID();
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"product_pages",products_id:HOMSCARD_AGREED_PRODUCT_IDS}});
    if(error)throw new Error(error.message||"تعذر جلب صفحات المنتجات");
    if(!data?.success||!Array.isArray(data.data))throw new Error(data?.error||"تعذر قراءة نتائج فحص الصفحات");
    const resultById=new Map(data.data.map(row=>[String(row.id),row]));
    for(const p of products){
      const row=resultById.get(String(p.id));
      if(row){
        p.page_title=row.title||"";p.page_description=row.description||"";p.page_text=row.text||"";
        p.page_images=Array.isArray(row.images)?row.images:[];
        p.page_availability=row.availability||"unknown";
        p.page_extraction_status=row.page_status||row.extraction_status||"unverified";
        p.page_status=row.success===true&&p.page_extraction_status==="extracted"?"success":"failed";
        p.page_error=row.error||row.extraction_note||"";
      }else{
        p.page_status="failed";p.page_extraction_status="missing_response";p.page_error="لم يرجع الموصل نتيجة لهذا المعرّف";
      }
      if(p.page_status==="success")inspected++;else failed++;
    }
    const auditRows=products.map(p=>homscardAutoAuditOne(p));
    await homscardPersistAuditRows(products,auditRows);
    if(status)status.textContent="انتهى فحص منتجات PUBG وFree Fire وجواكر الـ19 المحددة فقط: نجح استخراج "+inspected+" صفحة، وتعذر استخراج "+failed+". لم يتم فحص أو تعديل بقية الكتالوج، ولم يُنشأ أي طلب أو شحن.";
    if(typeof renderHomsCardCatalog==="function")renderHomsCardCatalog();
  }catch(error){
    console.error("[HomsCard approved-19 SKU page audit]",error);
    if(status)status.textContent="توقف فحص المنتجات المحددة: "+(error?.message||"خطأ غير معروف")+". لم يتم إنشاء أي طلب أو شحن.";
  }finally{if(button)button.disabled=false;}
}
window.homscardInspectAgreedProductPages=homscardInspectAgreedProductPages;
async function homscardInspectTelecomProductPages(){
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsTelecomPageAuditButton");
  const output=document.getElementById("opsHomsTelecomPageAuditResults");
  if(button)button.disabled=true;
  if(output)output.replaceChildren();
  try{
    if(status)status.textContent="جارٍ قراءة سجل التدقيق المحفوظ فقط؛ لن يتم تحميل الكتالوج العام…";
    const {data:audit,error:auditError}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});
    if(auditError||!audit?.success||!Array.isArray(audit.data))throw new Error(audit?.error||auditError?.message||"تعذر قراءة سجل التدقيق المحفوظ");
    const savedById=new Map(audit.data.map(row=>[String(row.product_id),row]));
    const missing=HOMSCARD_TELECOM_PAGE_AUDIT_IDS.filter(id=>!savedById.has(id));
    if(missing.length)throw new Error("توقّف الفحص الآمن؛ معرّفات الاتصالات التالية غير موجودة في سجل التدقيق المحفوظ: "+missing.join("، ")+"، ولم يبدأ أي اتصال بصفحات المورد.");
    const products=HOMSCARD_TELECOM_PAGE_AUDIT_IDS.map(id=>{
      const row=savedById.get(id);
      return {...row.product_data,id, page_title:"",page_description:"",page_text:"",page_images:[],
        page_availability:"unknown",page_extraction_status:"not_checked",page_status:"not_checked",page_error:""};
    });
    const wrongIdentity=products.find(product=>{
      const identity=String(product.name||"")+" "+String(product.category||"");
      return String(product.id)==="625"?!/سيريتل|syriatel/i.test(identity):!/MTN|أم تي ان/i.test(identity);
    });
    if(wrongIdentity)throw new Error("توقف الفحص الآمن: هوية المنتج المحفوظ لا تطابق شبكة الاتصالات المتوقعة للمعرّف "+wrongIdentity.id+".");

    if(status)status.textContent="جارٍ فحص صفحات 19 منتج MTN وصفحة سيريتل SKU 625 فقط؛ لا يوجد تحديث للكتالوج ولا أي طلب شراء…";
    const {data:pages,error}=await sb.functions.invoke("baran-homscard-connector",{
      body:{action:"product_pages",products_id:HOMSCARD_TELECOM_PAGE_AUDIT_IDS}
    });
    if(error||!pages?.success||!Array.isArray(pages.data))throw new Error(pages?.error||error?.message||"تعذر جلب صفحات الاتصالات المحددة");
    const pageById=new Map(pages.data.map(row=>[String(row.id),row]));
    let inspected=0,failed=0;
    for(const product of products){
      const page=pageById.get(String(product.id));
      if(page){
        product.page_title=page.title||"";
        product.page_description=page.description||"";
        product.page_text=page.text||"";
        product.page_images=Array.isArray(page.images)?page.images:[];
        product.page_availability=page.availability||"unknown";
        product.page_extraction_status=page.extraction_status||page.page_status||"unverified";
        product.page_status=page.success===true&&product.page_extraction_status==="extracted"?"success":"failed";
        product.page_error=page.error||page.extraction_note||"";
      }else{
        product.page_status="failed";
        product.page_extraction_status="missing_response";
        product.page_error="لم يرجع الموصل نتيجة لهذا المعرّف";
      }
      if(product.page_status==="success")inspected++;else failed++;
    }
    const runId=crypto.randomUUID();
    const auditRows=products.map(product=>{
      const result=homscardAutoAuditOne(product);
      return {
        product_id:String(product.id),product_name:String(product.name||"").slice(0,500),
        product_data:Object.fromEntries(Object.entries(product).filter(([key])=>!key.startsWith("page_"))),
        page_data:{title:product.page_title,description:product.page_description,text:product.page_text,
          images:product.page_images,availability:product.page_availability,extraction_status:product.page_extraction_status},
        page_status:product.page_status,page_error:product.page_error,
        audit_data:{kind:result.kind,confidence:result.confidence,reason:result.reason,options:result.options,
          keys:result.keys,account:result.account,missing:result.missing}
      };
    });
    const {data:saved,error:saveError}=await sb.functions.invoke("baran-homscard-connector",{
      body:{action:"save_audit_batch",run_id:runId,catalog_count:auditRows.length,rows:auditRows}
    });
    if(saveError||!saved?.success)throw new Error(saved?.error||saveError?.message||"تعذر حفظ تدقيق صفحات الاتصالات");
    const targetPattern=/player\s*id|معرّف اللاعب|ايدي اللاعب|رقم الهاتف|phone\s*number|mobile\s*number/i;
    const targetFound=products.filter(product=>targetPattern.test(product.page_text)).length;
    const unavailable=products.filter(product=>product.page_availability==="unavailable").length;
    const available=products.filter(product=>product.page_availability==="available").length;
    const unknown=products.length-available-unavailable;
    if(output){
      output.replaceChildren();
      output.appendChild(opsNode("p","ops-muted","نتائج تدقيق الصفحات المحددة فقط — 19 MTN وSKU 625 لسيريتل. نجاح استخراج الصفحة لا يعني أن المنتج متاح للشراء."));
      const syriatel=products.find(product=>String(product.id)==="625");
      if(syriatel)output.appendChild(opsNode("p","ops-muted","سيريتل SKU 625 — نوع المورد: "+String(syriatel.product_type||"غير محدد")+"؛ آخر توفر محفوظ: "+(syriatel.available===true?"متاح":syriatel.available===false?"غير متاح":"غير محدد")+"."));
      for(const product of products){
        const target=targetPattern.test(product.page_text)?"حقل الاستهداف ظاهر":"حقل الاستهداف غير مؤكد";
        const detail=opsNode("div","ops-item",
          String(product.name||product.id)+" · النوع: "+String(product.product_type||"غير محدد")+
          " · صفحة "+(product.page_status==="success"?"مستخرجة":"تعذر استخراجها")+
          " · توفر الصفحة: "+product.page_availability+
          " · آخر توفر محفوظ: "+(product.available===true?"متاح":product.available===false?"غير متاح":"غير محدد")+
          " · "+target);
        output.appendChild(detail);
      }
    }
    if(status)status.textContent="اكتمل تدقيق صفحات الاتصالات المختارة فقط: نجح استخراج "+inspected+"، وتعذر "+failed+"؛ صفحات المورد تشير إلى التوفر في "+available+"، وغير متاحة في "+unavailable+"، وغير محسومة في "+unknown+"؛ حقل الهاتف/Player ID ظاهر في "+targetFound+" صفحة. حُفظت النتائج في سجل مستقل. لم يُحمّل الكتالوج ولم يُنشأ طلب أو يُخصم رصيد.";
  }catch(error){
    console.error("[HomsCard selected telecom page audit]",error);
    if(status)status.textContent="توقف تدقيق صفحات الاتصالات: "+(error?.message||"خطأ غير معروف")+". لم يتم إنشاء أي طلب أو شحن أو خصم.";
  }finally{
    if(button)button.disabled=false;
  }
}
window.homscardInspectTelecomProductPages=homscardInspectTelecomProductPages;
async function homscardInspectProductPages(){
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsPageAuditButton");
  if(!homscardCatalogCache.length){if(status)status.textContent="حمّل كتالوج HomsCard أولاً.";return;}
  if(button)button.disabled=true;
  let inspected=0,failed=0;
  try{
    const restored=await homscardMergeSavedSuccessfulPages();
    const products=homscardCatalogCache.filter(p=>p&&/^\d{1,10}$/.test(String(p.id??""))&&(p.page_status!=="success"||p.page_extraction_status!=="extracted"));
    if(status)status.textContent="تم الحفاظ على "+restored+" صفحة ناجحة محفوظة. جارٍ فحص الصفحات غير المحسومة: 0 / "+products.length;
    for(let i=0;i<products.length;i+=25){
      const ids=products.slice(i,i+25).map(p=>String(p.id));
      const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"product_pages",products_id:ids}});
      if(error)throw new Error(error.message||"تعذر جلب صفحات المنتجات");
      if(!data?.success||!Array.isArray(data.data))throw new Error(data?.error||"الموصل لا يدعم فحص صفحات المنتجات بعد.");
      const byId=new Map(data.data.map(row=>[String(row.id),row]));
      for(const p of products.slice(i,i+25)){
        const row=byId.get(String(p.id));
        if(row){p.page_title=row.title||"";p.page_description=row.description||"";p.page_text=row.text||"";p.page_images=Array.isArray(row.images)?row.images:[];p.page_availability=row.availability||"unknown";p.page_extraction_status=row.page_status||row.extraction_status||"unverified";p.page_status=row.success===true&&p.page_extraction_status==="extracted"?"success":"failed";p.page_error=row.error||row.extraction_note||"";if(p.page_status==="success")inspected++;else failed++;}
        else {p.page_status="failed";p.page_extraction_status="missing_response";p.page_error="لم يرجع الموصل نتيجة لهذا المعرّف";failed++;}
      }
      await homscardPersistAuditRows(products.slice(i,i+25),products.slice(i,i+25).map(p=>homscardAutoAuditOne(p)));
      if(status)status.textContent="جارٍ فحص صفحات HomsCard العامة: "+Math.min(i+25,products.length)+" / "+products.length+" · نجح "+inspected+" · تعذر "+failed;
    }
    await homscardRunAutomaticAudit();
    const totalSuccessful=homscardCatalogCache.filter(p=>p.page_status==="success").length;
    const totalFailed=homscardCatalogCache.filter(p=>p.page_status==="failed").length;
    const unaccountedSuccessful=Math.max(0,totalSuccessful-restored-inspected);
    const breakdown=unaccountedSuccessful
      ? "، و"+unaccountedSuccessful+" صفحة ناجحة موجودة في السجل ولم تدخل ضمن عدادي الاستعادة والفحص الحالي"
      : "";
    if(status)status.textContent="اكتمل التدقيق: "+totalSuccessful+" صفحة ناجحة إجمالاً (منها "+restored+" صفحة مستعادة و"+inspected+" صفحة فُحصت الآن"+breakdown+")، وتعذر "+totalFailed+" صفحة من أصل "+homscardCatalogCache.length+". لم تُستبدل أي صفحة ناجحة بخطأ مؤقت.";
  }catch(error){
    console.error("[HomsCard product page audit]",error);
    if(status)status.textContent="توقف فحص الصفحات: "+(error?.message||"خطأ غير معروف")+". لم يتم إنشاء أي طلب أو شحن.";
  }finally{if(button)button.disabled=false;}
}
async function homscardPersistAuditRows(products,auditRows){
 if(!products?.length)return;
 if(!homscardAuditRunId)homscardAuditRunId=crypto.randomUUID();
 const byId=new Map((auditRows||[]).map(x=>[String(x.p?.id),x]));
 for(let i=0;i<products.length;i+=50){
  const rows=products.slice(i,i+50).map(p=>{const a=byId.get(String(p.id))||homscardAutoAuditOne(p);return {product_id:String(p.id),product_name:String(p.name||""),product_data:Object.fromEntries(Object.entries(p).filter(([k])=>!k.startsWith("page_"))),page_data:{title:p.page_title||"",description:p.page_description||"",text:p.page_text||"",images:p.page_images||[],availability:p.page_availability||"unknown",extraction_status:p.page_extraction_status||"not_checked"},page_status:p.page_status||(p.page_text?"success":"not_checked"),page_error:p.page_error||"",audit_data:{kind:a.kind,confidence:a.confidence,reason:a.reason,options:a.options,keys:a.keys,account:a.account,missing:a.missing}};});
  const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"save_audit_batch",run_id:homscardAuditRunId,catalog_count:homscardCatalogCache.length,rows}});
  if(error||!data?.success)throw new Error(data?.error||error?.message||"تعذر حفظ نتائج التدقيق");
 }
}
async function homscardRestoreSavedAudit(){
 const status=document.getElementById("opsHomsAutoAuditStatus");
 if(status)status.textContent="جارٍ استرجاع آخر تدقيق محفوظ…";
 try{
  const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});
  if(error||!data?.success)throw new Error(data?.error||error?.message||"تعذر الاسترجاع");
  if(!data.run||!data.data?.length){if(status)status.textContent="لا يوجد تدقيق محفوظ بعد.";return;}
  // Reclassification creates a fresh audit run; never overwrite the historical run.
  homscardAuditRunId=crypto.randomUUID();
  homscardCatalogCache=data.data.map(x=>({...x.product_data,page_title:x.page_data?.title||"",page_description:x.page_data?.description||"",page_text:x.page_data?.text||"",page_images:Array.isArray(x.page_data?.images)?x.page_data.images:[],page_availability:x.page_data?.availability||"unknown",page_extraction_status:x.page_data?.extraction_status||"not_checked",page_status:x.page_status,page_error:x.page_error||""}));
  initHomsCardCatalogFilters(homscardCatalogCache);
  await homscardRunAutomaticAudit({persist:false});
  if(status)status.textContent="تم استرجاع "+homscardCatalogCache.length+" منتجاً. جارٍ استكمال الصفحات غير المفحوصة أو الفاشلة فقط…";
  await homscardInspectProductPages();
 }catch(e){if(status)status.textContent="تعذر الاسترجاع: "+(e?.message||"خطأ");}
}

async function homscardRunAutomaticAudit(options={}){
  const output=document.getElementById("opsHomsAutoAuditResults");
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsAutoAuditButton");
  if(!output||!status){
    console.error("[HomsCard audit] Missing result/status elements", {output:!!output,status:!!status});
    if(status)status.textContent="تعذر بدء الفحص: عناصر عرض النتائج غير موجودة. حدّث الصفحة وأعد تحميل الكتالوج.";
    return;
  }
  if(!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length){
    status.textContent="حمّل كتالوج حمص كارد أولاً؛ لا توجد منتجات محفوظة للفحص.";
    output.replaceChildren();
    return;
  }
  if(button)button.disabled=true;
  status.textContent="بدأ الفحص الآن… جارٍ تحليل بيانات المنتجات.";
  output.replaceChildren();
  try{
    const products=homscardCatalogCache.filter(p=>p&&typeof p==="object"&&!Array.isArray(p));
    if(!products.length)throw new Error("لم تصل بيانات منتجات قابلة للفحص من الكتالوج.");
    const rows=products.map(p=>homscardAutoAuditOne(p));
    homscardLastAuditRows=rows.slice();
    if(options.persist!==false){status.textContent="جارٍ حفظ نتائج التدقيق…";await homscardPersistAuditRows(products,rows);}
    const labels=["كمية متغيرة محتملة","باقة ثابتة محتملة","اشتراك بمدة محتملة","غير محسوم"];
    const counts=Object.fromEntries(labels.map(label=>[label,rows.filter(r=>r.kind===label).length]));
    const reviewRows=rows.filter(r=>r.needsReview);
    const preliminaryCount=rows.length-reviewRows.length;
    const tests=homscardAutoAuditSelfTests();
    status.textContent="اكتمل فحص "+rows.length+" منتجاً وحُفظت النتائج: "+preliminaryCount+" تصنيفاً مبدئياً بثقة متوسطة أو أعلى، و"+reviewRows.length+" تحتاج مراجعة (ثقة منخفضة أو تصنيف غير محسوم). الاختبارات الداخلية: "+tests.passed+"/"+tests.total;
    const summary=opsNode("div","ops-stats-grid");
    labels.forEach(label=>{const card=opsNode("div","ops-card");card.append(opsNode("strong","",String(counts[label])),opsNode("div","ops-muted",label));summary.appendChild(card);});
    output.appendChild(summary);
    output.appendChild(opsNode("p","ops-muted","التصنيفات استدلالية وليست اعتماداً تجارياً. يُحسب التصنيف مبدئياً فقط عند الثقة المتوسطة أو الأعلى؛ الثقة المنخفضة أو الحالة غير المحسومة تحتاج مراجعة. الكلمات الزمنية وحدها مثل month أو days لا تثبت الاشتراك. لا نحسب تكلفة كمية ولا نفترض أن السعر سعر وحدة."));
    output.appendChild(opsNode("div","ops-muted",tests.failures.length?"فشل اختبار داخلي: "+JSON.stringify(tests.failures):"اجتازت قواعد التصنيف الاختبارات الداخلية."));
    const list=opsNode("div","ops-list");
    rows.sort((a,b)=>labels.indexOf(b.kind)-labels.indexOf(a.kind));
    rows.forEach(r=>{
      const d=opsNode("details","ops-item");
      d.appendChild(opsNode("summary","",opsText(r.p.name)+" — "+r.kind+" · ثقة "+r.confidence+(r.needsReview?" · تحتاج مراجعة":" · تصنيف مبدئي")));
      d.append(opsNode("div","ops-muted","معرّف المورد: "+opsText(r.p.id)+" | التصنيف: "+opsText(r.p.category)),
        opsNode("div","ops-muted","السبب: "+r.reason),
        opsNode("div","ops-muted","من صفحة المورد: "+opsText([r.p.page_title,r.p.page_description].filter(Boolean).join(" — ")||"لم تُفحص الصفحة بعد").slice(0,500)),
        opsNode("div","ops-muted","نوع المورد: "+opsText(r.p.product_type||"غير محدد")),
        opsNode("div","ops-muted","سعر المورد كما ورد: "+opsText(r.p.price??"غير متاح")+" USD — لم تُحسب تكلفة كمية"),
        opsNode("div","ops-muted","خيارات كمية رقمية مستخرجة: "+(r.options.length?r.options.join("، "):"غير ظاهرة")),
        opsNode("div","ops-muted","حقول الطلب: "+(r.keys.length?r.keys.slice(0,20).join("، "):"غير ظاهرة")),
        opsNode("div","ops-muted","بيانات حساب/لاعب محتملة: "+(r.account?"نعم، راجع الحقول يدوياً":"غير ظاهرة")),
        opsNode("div","ops-muted","نواقص/تحذيرات: "+(r.missing.length?r.missing.join("؛ "):"لا توجد نواقص شكلية ظاهرة")));
      list.appendChild(d);
    });
    output.appendChild(list);
    output.scrollIntoView({behavior:"smooth",block:"nearest"});
  }catch(error){
    console.error("[HomsCard audit] Failed",error);
    status.textContent="تعذر إكمال الفحص: "+(error?.message||"خطأ غير معروف")+". جرّب إعادة تحميل الكتالوج.";
    output.replaceChildren(opsNode("div","ops-item",status.textContent));
  }finally{
    if(button)button.disabled=false;
  }
}

const HOMSCARD_LIVE_GAME_GROUPS=Object.freeze([
  {key:"pubg_tr",label:"PUBG التركية",test:/pubg\s*(turkish|turkey|التركية)|ببجي\s*(ال)?تركية/i},
  {key:"pubg_offers",label:"عروض PUBG",test:/ببجي\s*عرض|pubg\s*offers?|عرض.*pubg/i},
  {key:"pubg",label:"PUBG Mobile",test:/pubg|ببجي/i,exclude:/pubg\s*(turkish|turkey|التركية)|ببجي\s*(ال)?تركية|ببجي\s*عرض|pubg\s*offers?|عرض.*pubg/i},
  {key:"freefire",label:"Free Fire",test:/free\s*fire|فري\s*فاير/i},
  {key:"jawaker",label:"Jawaker",test:/jawaker|جواكر/i},
  {key:"ml",label:"Mobile Legends",test:/mobile\s*legends|mlbb|موبايل\s*ليجند/i},
  {key:"whiteout",label:"النجاة في السقيع",test:/whiteout\s*survival|النجاة\s*في\s*السقيع/i},
  {key:"lords",label:"انتقام السلاطين",test:/lords\s*mobile|انتقام\s*السلاطين/i},
  {key:"pool",label:"8 Ball Pool",test:/8\s*ball\s*pool|بلياردو/i},
  {key:"delta",label:"Delta Force",test:/delta\s*force|دلتا\s*فورس/i},
  {key:"roblox",label:"Roblox",test:/roblox|روبلوكس|روبلكس/i},
  {key:"ludo",label:"Ludo Club",test:/ludo\s*club|لودو\s*كلوب/i},
  {key:"yalla",label:"Yalla Ludo",test:/yalla\s*ludo|يلا\s*لودو/i}
]);
async function homscardRunLiveAgreedGamesAudit(){
  const button=document.getElementById("opsHomsLiveGamesAuditButton");
  const status=document.getElementById("opsHomsLiveGamesAuditStatus");
  const output=document.getElementById("opsHomsLiveGamesAuditResults");
  if(!status||!output)return;
  if(button)button.disabled=true;
  status.textContent="جارٍ طلب كتالوج الألعاب مباشرةً من HomsCard API عبر جلسة المدير…";
  output.replaceChildren();
  try{
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"products",available_only:false}});
    if(error)throw new Error(error.message||"تعذر استدعاء موصل HomsCard.");
    if(!data?.success||!Array.isArray(data.data))throw new Error(data?.error||"لم يرجع API كتالوجاً صالحاً.");
    const products=data.data;
    const groups=HOMSCARD_LIVE_GAME_GROUPS.map(group=>{
      const matches=products.filter(product=>{
        const identity=[product?.name,product?.category,product?.description].filter(Boolean).join(" ");
        return group.test.test(identity)&&(!group.exclude||!group.exclude.test(identity));
      });
      return {...group,products:matches};
    });
    const total=groups.reduce((sum,group)=>sum+group.products.length,0);
    const available=groups.reduce((sum,group)=>sum+group.products.filter(p=>p.available===true).length,0);
    const unavailable=groups.reduce((sum,group)=>sum+group.products.filter(p=>p.available===false).length,0);
    const unknown=total-available-unavailable;
    const heading=opsNode("div","ops-item");
    heading.append(
      opsNode("strong","","نتيجة مباشرة من HomsCard API"),
      opsNode("div","ops-muted","وقت الجلب: "+opsDate(data.fetched_at)),
      opsNode("div","ops-muted","إجمالي منتجات المورد: "+Number(data.count??products.length)+" | منتجات الألعاب المطابقة: "+total),
      opsNode("div","ops-muted","متاح: "+available+" | غير متاح: "+unavailable+" | حالة غير محددة: "+unknown),
      opsNode("div","ops-muted","المصدر: "+opsText(data.provider||"HomsCard")+" — قراءة فقط، دون حفظ أو طلب أو خصم")
    );
    output.appendChild(heading);
    groups.forEach(group=>{
      const card=opsNode("details","ops-item");
      card.open=group.products.length>0;
      card.appendChild(opsNode("summary","",group.label+" — "+group.products.length+" منتج"+(group.products.length?"":" (لم يظهر في نتيجة API)")));
      if(!group.products.length){
        card.appendChild(opsNode("div","ops-muted","لم يظهر منتج مطابق لهذا الاسم ضمن نتيجة API الحالية؛ يلزم مراجعة اسم اللعبة أو تصنيف المورد."));
      }else{
        group.products.forEach(product=>{
          const row=opsNode("div","ops-item");
          const availability=product.available===true?"متاح":product.available===false?"غير متاح":"غير محدد";
          row.append(
            opsNode("strong","",opsText(product.name)),
            opsNode("div","ops-muted","SKU: "+opsText(product.id)+" | الفئة: "+opsText(product.category)),
            opsNode("div","ops-muted","حالة المورد: "+availability+" | نوع المنتج: "+opsText(product.product_type||"غير محدد")),
            opsNode("div","ops-muted","سعر المورد كما أعاده API: "+opsText(product.price??"غير متاح")+" USD"),
            opsNode("div","ops-muted","خيارات الكمية: "+(Array.isArray(product.qty_values)&&product.qty_values.length?product.qty_values.join("، "):"غير ظاهرة")),
            opsNode("div","ops-muted","حقول الطلب: "+(Array.isArray(product.params)&&product.params.length?product.params.map(p=>p?.name||p?.label||p?.key||"حقل").join("، "):"لا توجد حقول ظاهرة"))
          );
          card.appendChild(row);
        });
      }
      output.appendChild(card);
    });
    status.textContent="اكتمل الفحص المباشر بنجاح. هذه بيانات API الحالية وليست لقطة محفوظة. لم تُفعّل المنتجات ولم يُنشأ أي طلب.";
  }catch(error){
    status.textContent="تعذر الفحص المباشر: "+(error?.message||"خطأ غير معروف")+". تحقق من تسجيل دخول المدير ثم أعد المحاولة.";
    output.replaceChildren(opsNode("div","ops-item",status.textContent));
  }finally{
    if(button)button.disabled=false;
  }
}

function homscardEnsureAutoAuditUi(){
  const panel=document.getElementById("homscardProviderPanel");
  if(!panel)return;
  let button=document.getElementById("opsHomsAutoAuditButton");
  let status=document.getElementById("opsHomsAutoAuditStatus");
  let output=document.getElementById("opsHomsAutoAuditResults");
  if(!button){button=opsNode("button","secondary full","🧠 فحص وتصنيف كل المنتجات تلقائياً");button.id="opsHomsAutoAuditButton";panel.appendChild(button);}
  button.type="button";
  button.onclick=homscardRunAutomaticAudit;
  let agreedPageButton=document.getElementById("opsHomsAgreedPageAuditButton");
  if(!agreedPageButton){agreedPageButton=opsNode("button","secondary full","🎯 فحص صفحات PUBG وFree Fire وجواكر المعتمدة (19 SKU)");agreedPageButton.id="opsHomsAgreedPageAuditButton";panel.appendChild(agreedPageButton);}
  agreedPageButton.type="button";
  agreedPageButton.onclick=homscardInspectAgreedProductPages;
  agreedPageButton.disabled=!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length;
  homscardEnsureTelecomPageAuditUi();

  let eightBallButton=document.getElementById("opsHoms8BallPoolPageAuditButton");
  if(!eightBallButton){eightBallButton=opsNode("button","secondary full","🎱 فحص باقات 8 Ball Pool السبع فقط (140–146)");eightBallButton.id="opsHoms8BallPoolPageAuditButton";panel.appendChild(eightBallButton);}
  eightBallButton.type="button";
  eightBallButton.onclick=homscardInspect8BallPoolPages;
  eightBallButton.disabled=!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length;
  let pageButton=document.getElementById("opsHomsPageAuditButton");
  if(!pageButton){pageButton=opsNode("button","secondary full","🔎 فحص صفحات HomsCard وتدقيق التفاصيل");pageButton.id="opsHomsPageAuditButton";panel.appendChild(pageButton);}
  pageButton.type="button";
  pageButton.onclick=homscardInspectProductPages;
  let restoreButton=document.getElementById("opsHomsRestoreAuditButton");
  if(!restoreButton){restoreButton=opsNode("button","secondary full","♻️ استرجاع واستكمال التدقيق المحفوظ");restoreButton.id="opsHomsRestoreAuditButton";panel.appendChild(restoreButton);}
  restoreButton.type="button";restoreButton.onclick=homscardRestoreSavedAudit;
  pageButton.disabled=!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length;
  button.disabled=!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length;
  if(!status){status=opsNode("div","ops-muted","حمّل الكتالوج ثم ابدأ الفحص التلقائي.");status.id="opsHomsAutoAuditStatus";panel.appendChild(status);}
  status.setAttribute("role","status");
  status.setAttribute("aria-live","polite");
  if(!output){output=opsNode("div","ops-list");output.id="opsHomsAutoAuditResults";panel.appendChild(output);}
  output.setAttribute("aria-live","polite");
}

function initHomsCardCatalogFilters(products){
  homscardEnsureAutoAuditUi();
  const category=document.getElementById('opsHomsCatalogCategory');
  const search=document.getElementById('opsHomsCatalogSearch');
  const availability=document.getElementById('opsHomsCatalogAvailability');
  const typeFilter=document.getElementById('opsHomsCatalogType');
  if(category){
    category.replaceChildren(new Option('كل التصنيفات',''));
    [...new Set(products.map(p=>String(p.category??'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ar')).forEach(value=>category.appendChild(new Option(value,value)));
  }
  if(search&&!search.dataset.bound){search.addEventListener('input',renderHomsCardCatalog);search.dataset.bound='1';}
  if(category&&!category.dataset.bound){category.addEventListener('change',renderHomsCardCatalog);category.dataset.bound='1';}
  if(availability&&!availability.dataset.bound){availability.addEventListener('change',renderHomsCardCatalog);availability.dataset.bound='1';}
  if(typeFilter&&!typeFilter.dataset.bound){typeFilter.addEventListener('change',renderHomsCardCatalog);typeFilter.dataset.bound='1';}
  renderHomsCardCatalog();
}
function homscardResetCatalogFilters(){
  ["opsHomsCatalogSearch","opsHomsCatalogCategory","opsHomsCatalogAvailability","opsHomsCatalogType"].forEach(id=>{
    const el=document.getElementById(id);if(el)el.value="";
  });
  renderHomsCardCatalog();
}
function homscardExportAuditCsv(){
  if(!Array.isArray(homscardLastAuditRows)||!homscardLastAuditRows.length){
    const status=document.getElementById("opsHomsAutoAuditStatus");
    if(status)status.textContent="لا يوجد تقرير للتصدير؛ حمّل الكتالوج وشغّل الفحص أولاً.";
    return;
  }
  const quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
  const rows=[["معرّف المورد","اسم المنتج","التصنيف","نوع المورد","السعر كما ورد","التصنيف المبدئي","الثقة","سبب التصنيف","خيارات الكمية","حقول الطلب","حقول حساب محتملة","النواقص","حالة الصفحة","عنوان الصفحة","وصف الصفحة","نص الصفحة","خطأ الصفحة"]];
  homscardLastAuditRows.forEach(r=>rows.push([
    r.p.id,r.p.name,r.p.category,r.p.product_type,r.p.price,r.kind,r.confidence,r.reason,
    r.options.join("، "),r.keys.join("، "),r.account?"نعم":"لا",r.missing.join("؛ "),r.p.page_status||"not_checked",r.p.page_title||"",r.p.page_description||"",r.p.page_text||"",r.p.page_error||""
  ]));
  const csv="\uFEFF"+rows.map(row=>row.map(quote).join(",")).join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;link.download="BARAN-HomsCard-Audit-"+new Date().toISOString().slice(0,10)+".csv";
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
const HOMSCARD_SUPPLIER_SNAPSHOT_KEY="baran_homscard_supplier_snapshot_v1";
function homscardSupplierSnapshotRead(){
  try{return JSON.parse(localStorage.getItem(HOMSCARD_SUPPLIER_SNAPSHOT_KEY)||"{}")||{};}catch(_){return {};}
}
function homscardSupplierSnapshotWrite(patch){
  const next={...homscardSupplierSnapshotRead(),...patch};
  try{localStorage.setItem(HOMSCARD_SUPPLIER_SNAPSHOT_KEY,JSON.stringify(next));}catch(_){}
  homscardRenderSupplierSnapshot(next);
}
function homscardRenderSupplierSnapshot(state=homscardSupplierSnapshotRead()){
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  const date=value=>value?opsDate(value):"—";
  set("homscardConnectionStatus",state.connectionStatus==="connected"||state.connectionStatus==="ready"?"متصل · آخر فحص ناجح":state.connectionStatus==="error"||state.connectionStatus==="offline"?"فشل آخر فحص":state.connectionStatus==="disabled"?"التكامل متوقف":"لم يتم التحقق بعد");
  set("homscardBalanceValue",state.balance!==undefined&&state.balance!==null?opsText(state.balance)+" "+opsText(state.currency||"USD"):"لم يتم الفحص");
  set("homscardDiscountValue",state.discount!==undefined&&state.discount!==null?opsText(state.discount)+"%":"لم يتم الفحص");
  set("homscardProfileCheckedAt",date(state.profileCheckedAt));
  set("homscardCatalogSyncedAt",date(state.catalogSyncedAt));
  set("homscardConnectionDetail",state.connectionStatus==="error"||state.connectionStatus==="offline"?"سبب آخر فشل: "+opsText(state.lastError||"راجع سجل صحة المورد"):state.connectionStatus==="connected"||state.connectionStatus==="ready"?"حالة الاتصال من سجل الخادم.":"بانتظار قراءة سجل المورد.");
  const summary=document.getElementById("homscardCatalogHealthSummary");
  if(summary){
    if(!Array.isArray(homscardCatalogCache)||!homscardCatalogCache.length){
      summary.textContent=state.catalogCount!==undefined?"آخر كتالوج محفوظ: "+state.catalogCount+" منتج — حمّل الكتالوج لتحديث تفاصيل التوفر والأسعار.":"لم يتم تحميل ملخص الكتالوج بعد.";
    }else{
      const rows=homscardCatalogCache;
      const available=rows.filter(p=>p.available===true).length;
      const unavailable=rows.filter(p=>p.available===false).length;
      const unknown=rows.length-available-unavailable;
      const zeroPrice=rows.filter(p=>{const n=Number(String(p.price??"").replace(",","."));return p.price!==null&&p.price!==undefined&&p.price!==""&&Number.isFinite(n)&&n<=0;}).length;
      const auditRows=Array.isArray(homscardLastAuditRows)?homscardLastAuditRows:[];
      const review=auditRows.length?auditRows.filter(row=>row.needsReview).length:null;
      summary.textContent="الكتالوج: "+rows.length+" منتج | متوفر: "+available+" | غير متوفر: "+unavailable+" | حالة غير معروفة: "+unknown+" | سعر صفر/غير موجب: "+zeroPrice+(review===null?" | التدقيق لم يُشغّل بعد":" | يحتاج مراجعة: "+review);
    }
  }
}
function homscardEnsureTelecomPageAuditUi(){
  const panel=document.getElementById("homscardProviderPanel");
  if(!panel)return;
  let button=document.getElementById("opsHomsTelecomPageAuditButton");
  if(!button){button=opsNode("button","secondary full","📱 تدقيق صفحات MTN وسيريتل المختارة (20 SKU فقط)");button.id="opsHomsTelecomPageAuditButton";panel.appendChild(button);}
  button.type="button";
  button.onclick=homscardInspectTelecomProductPages;
  button.disabled=false;
  let status=document.getElementById("opsHomsAutoAuditStatus");
  if(!status){status=opsNode("div","ops-muted","تدقيق صفحات الاتصالات المحددة فقط؛ لا يتم تحميل الكتالوج أو تنفيذ طلبات.");status.id="opsHomsAutoAuditStatus";panel.appendChild(status);}
  status.setAttribute("role","status");
  status.setAttribute("aria-live","polite");
  let output=document.getElementById("opsHomsTelecomPageAuditResults");
  if(!output){output=opsNode("div","ops-list");output.id="opsHomsTelecomPageAuditResults";panel.appendChild(output);}
}
function homscardRenderSupplierEvents(events=[]){
  const box=document.getElementById("homscardSupplierEvents");
  if(!box)return;
  box.replaceChildren();
  box.appendChild(opsNode("strong","","آخر أحداث صحة المورد"));
  if(!Array.isArray(events)||!events.length){
    box.appendChild(opsNode("div","ops-muted","لا توجد أحداث مسجلة ضمن آخر السجل."));
    return;
  }
  events.slice(0,8).forEach(event=>{
    const item=opsNode("article","ops-item");
    const severity=String(event.severity||"info").toLowerCase();
    const label=severity==="error"?"خطأ":severity==="warning"?"تنبيه":"معلومة";
    item.append(
      opsNode("div","ops-pill",label+" · "+opsText(event.event_type||"event")),
      opsNode("strong",""," "+opsText(event.message||"حدث مورد")),
      opsNode("div","ops-muted",event.created_at?opsDate(event.created_at):"وقت غير متاح")
    );
    const details=event.details&&typeof event.details==="object"?event.details:{};
    const detailParts=[];
    if(details.http_status!==undefined&&details.http_status!==null)detailParts.push("HTTP "+opsText(details.http_status));
    if(details.error)detailParts.push("التفصيل: "+opsText(details.error));
    if(details.connection_status)detailParts.push("حالة الاتصال: "+opsText(details.connection_status));
    if(detailParts.length)item.appendChild(opsNode("div","ops-muted",detailParts.join(" · ")));
    box.appendChild(item);
  });
}
async function homscardLoadDatabaseSnapshot(){
  const freshness=document.getElementById("homscardBalanceFreshness");
  if(freshness)freshness.textContent="جارٍ قراءة حالة الرصيد المحفوظة من قاعدة البيانات...";
  try{
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"monitor_snapshot"}});
    if(error)throw new Error(error.message||"تعذر قراءة حالة المورد.");
    if(!data?.success||!data?.data?.success)throw new Error(data?.error||"تعذر قراءة سجل المورد.");
    const snapshot=data.data;
    const config=snapshot.config||{};
    const latest=Array.isArray(snapshot.snapshots)?snapshot.snapshots[0]||{}:{};
    const checkedAt=config.last_balance_check_at||latest.checked_at||null;
    const state={
      ...homscardSupplierSnapshotRead(),
      source:"database",
      connectionStatus:config.connection_status||"unknown",
      balance:config.last_balance??latest.balance??null,
      currency:config.balance_currency||latest.currency||"USD",
      discount:null,
      profileCheckedAt:checkedAt,
      healthCheckedAt:config.last_health_check_at||null,
      lastError:config.last_error||null,
      integrationEnabled:config.integration_enabled===true,
      executionEnabled:config.execution_enabled===true,
      lowBalanceThreshold:config.low_balance_threshold??latest.threshold??null,
      latestBalanceStatus:latest.status||null
    };
    homscardSupplierSnapshotWrite(state);
    const balance=Number(state.balance);
    const threshold=Number(state.lowBalanceThreshold);
    const checkedMs=checkedAt?Date.parse(checkedAt):NaN;
    const serverNowMs=Date.parse(snapshot.fetched_at);
    const ageMs=(Number.isFinite(serverNowMs)?serverNowMs:Date.now())-checkedMs;
    const fresh=Number.isFinite(checkedMs)&&ageMs>=0&&ageMs<=10*60*1000;
    if(freshness){
      if(!Number.isFinite(checkedMs)){
        freshness.textContent="لا توجد لقطة رصيد محفوظة؛ يلزم فحص الحساب قبل اعتبار الرصيد حديثاً.";
      }else if(fresh){
        freshness.textContent="لقطة الرصيد حديثة · منذ "+Math.max(0,Math.floor(ageMs/60000))+" دقيقة · ضمن مهلة الشراء البالغة 10 دقائق.";
      }else{
        freshness.textContent="لقطة الرصيد قديمة · آخر قراءة "+opsDate(checkedAt)+" · شرط الشراء يتطلب قراءة أحدث من 10 دقائق.";
      }
      if(latest.status==="low"||(Number.isFinite(balance)&&Number.isFinite(threshold)&&threshold>0&&balance<=threshold)){
        freshness.textContent+=" تنبيه: الرصيد تحت حد التنبيه؛ هذا تنبيه مراقبة وليس تغييراً لسياسة الشراء.";
      }
    }
    homscardRenderSupplierEvents(snapshot.events||[]);
    return snapshot;
  }catch(error){
    if(freshness)freshness.textContent="تعذر قراءة حالة الرصيد وسجل الخادم: "+opsText(error?.message||"خطأ غير معروف")+". لا تعتمد على لقطة محلية قديمة.";
    const events=document.getElementById("homscardSupplierEvents");
    if(events)events.replaceChildren(opsNode("div","ops-muted","تعذر تحميل سجل صحة المورد من قاعدة البيانات."));
    return null;
  }
}
function homscardInitSupplierSnapshot(){
  homscardRenderSupplierSnapshot();
  homscardEnsureAutoAuditUi();
  homscardEnsureTelecomPageAuditUi();
  void homscardLoadDatabaseSnapshot();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",homscardInitSupplierSnapshot,{once:true});
else homscardInitSupplierSnapshot();

async function opsTestHomsCard(action){
  if(homscardRequestBusy)return;
  homscardRequestBusy=true;
  const message=document.getElementById('opsApiMessage');
  const output=document.getElementById('opsHomsCardResult');
  ["opsHomsProfileButton","opsHomsProductsButton"].forEach(id=>{const b=document.getElementById(id);if(b)b.disabled=true;});
  if(message)message.textContent=action==='profile'?'جاري قراءة الرصيد وتحديث سجل المورد...':'جاري جلب كتالوج حمص كارد للمعاينة فقط...';
  if(output)output.replaceChildren(opsNode('div','ops-muted','جارٍ الاتصال بالمورد…'));
  try{
    const {data,error}=await sb.functions.invoke('baran-homscard-connector',{body:action==="products"?{action,available_only:false}:{action}});
    if(error)throw new Error(error.message||'تعذر الاتصال بالدالة.');
    if(!data?.success)throw new Error(data?.error||'لم ينجح فحص المورد.');
    if(output)output.replaceChildren();
    if(action==='profile'){
      const p=data.data||{};
      if(output)output.append(opsNode('strong','','اتصال حمص كارد ناجح'),opsNode('div','ops-muted','الرصيد: '+opsText(p.balance)+' '+opsText(p.currency)),opsNode('div','ops-muted','خصم الحساب: '+opsText(p.discount)+'%'),opsNode('div','ops-muted','الحساب: '+opsText(p.name)));
      await homscardLoadDatabaseSnapshot();
      if(message)message.textContent='تم تحديث لقطة الرصيد وحالة الاتصال في قاعدة البيانات. لم يتم إنشاء أي طلب.';
    }else{
      homscardCatalogCache=Array.isArray(data.data)?data.data:[];
      homscardLastAuditRows=[];
      homscardSupplierSnapshotWrite({connectionStatus:"connected",catalogCount:homscardCatalogCache.length,catalogSyncedAt:new Date().toISOString()});
      homscardAuditRunId=crypto.randomUUID();
      if(output)output.appendChild(opsNode('strong','','تم استرجاع '+homscardCatalogCache.length+' منتج من حمص كارد.'));
      initHomsCardCatalogFilters(homscardCatalogCache);
      if(message)message.textContent='تم جلب الكتالوج بنجاح. استخدم البحث والتصنيفات لمراجعة المنتجات؛ لم يتم استيراد أو تعديل أي منتج.';
      if(homscardCatalogCache.length){
        const status=document.getElementById("opsHomsAutoAuditStatus");
        if(status)status.textContent="تم تحميل الكتالوج للمعاينة. الفحص والتصنيف متاحان عند الضغط على زر الفحص اليدوي.";
      }else{
        const status=document.getElementById("opsHomsAutoAuditStatus");
        if(status)status.textContent="نجح الاتصال لكن المورد لم يُرجع منتجات في هذه المرة.";
      }
    }
  }catch(error){
    const databaseSnapshot=action==="profile"?await homscardLoadDatabaseSnapshot():null;
    const errorText='تعذر فحص حمص كارد: '+(error?.message||'خطأ غير معروف');
    if(action!=="profile"||!databaseSnapshot)homscardSupplierSnapshotWrite({connectionStatus:"error",lastErrorAt:new Date().toISOString(),lastError:error?.message||"خطأ غير معروف"});
    if(message)message.textContent=errorText;
    if(output)output.appendChild(opsNode('div','ops-item',errorText));
  }finally{
    homscardRequestBusy=false;
    ["opsHomsProfileButton","opsHomsProductsButton"].forEach(id=>{const b=document.getElementById(id);if(b)b.disabled=false;});
  }
}


let homscardImportRegistryRows=[];
let homscardImportRegistryPage=0;
const HOMSCARD_IMPORT_REGISTRY_PAGE_SIZE=30;
function homscardRenderImportRegistry(){
  const results=document.getElementById("opsHomsImportRegistryResults");
  const count=document.getElementById("opsHomsImportRegistryCount");
  const summary=document.getElementById("opsHomsImportRegistrySummary");
  const search=document.getElementById("opsHomsImportRegistrySearch");
  const filter=document.getElementById("opsHomsImportRegistryFilter");
  const refresh=document.getElementById("opsHomsImportRegistryRefresh");
  if(refresh)refresh.addEventListener("click",homscardLoadImportRegistry);
  if(!results||!count||!summary||!search||!filter)return;
  const term=String(search.value||"").trim().toLocaleLowerCase();
  const mode=filter.value;
  const rows=homscardImportRegistryRows.filter(row=>{
    const hay=[row.name,row.supplier_sku,row.source_category,row.source_type,row.product_code,row.local_category].join(" ").toLocaleLowerCase();
    if(term&&!hay.includes(term))return false;
    if(mode==="available"&&row.supplier_availability!=="available")return false;
    if(mode==="unavailable"&&row.supplier_availability!=="unavailable")return false;
    if(mode==="unknown"&&row.supplier_availability!=="unknown")return false;
    if(mode==="unclassified"&&row.classification_status!=="unclassified")return false;
    if(mode==="stopped"&&row.admin_stopped!==true)return false;
    if(mode==="pending"&&row.sale_enabled===true)return false;
    return true;
  });
  const pages=Math.max(1,Math.ceil(rows.length/HOMSCARD_IMPORT_REGISTRY_PAGE_SIZE));
  homscardImportRegistryPage=Math.min(homscardImportRegistryPage,pages-1);
  const shown=rows.slice(homscardImportRegistryPage*HOMSCARD_IMPORT_REGISTRY_PAGE_SIZE,(homscardImportRegistryPage+1)*HOMSCARD_IMPORT_REGISTRY_PAGE_SIZE);
  count.textContent=rows.length+" من "+homscardImportRegistryRows.length+" سجل · صفحة "+(homscardImportRegistryPage+1)+"/"+pages;
  summary.replaceChildren();
  const totals=[
    ["إجمالي المستورد",homscardImportRegistryRows.length],
    ["متاح لدى المورد",homscardImportRegistryRows.filter(x=>x.supplier_availability==="available").length],
    ["غير متاح",homscardImportRegistryRows.filter(x=>x.supplier_availability==="unavailable").length],
    ["غير مصنف",homscardImportRegistryRows.filter(x=>x.classification_status==="unclassified").length],
    ["موقوف إدارياً",homscardImportRegistryRows.filter(x=>x.admin_stopped).length],
    ["مفعّل للبيع",homscardImportRegistryRows.filter(x=>x.sale_enabled).length]
  ];
  totals.forEach(([label,value])=>{const card=opsNode("div","ops-card");card.append(opsNode("strong","",String(value)),opsNode("div","ops-muted",label));summary.appendChild(card);});
  results.replaceChildren();
  if(!shown.length){results.appendChild(opsNode("div","homscard-empty","لا توجد نتائج مطابقة."));return;}
  shown.forEach(row=>{
    const card=opsNode("article","ops-item");
    const title=opsNode("strong","",row.name+" · SKU "+row.supplier_sku);
    card.appendChild(title);
    const availability=row.supplier_availability==="available"?"متاح لدى المورد":row.supplier_availability==="unavailable"?"غير متاح لدى المورد":"توفر المورد غير معروف";
    const readiness=[
      "التصنيف: "+(row.classification_status==="classified"?"مصنف":"غير مصنف"),
      "السعر: "+(row.pricing_ready?"جاهز":"بانتظار الاعتماد"),
      "التسليم: "+(row.delivery_ready?"جاهز":"غير متحقق"),
      "المدخلات: "+(row.input_ready?"جاهزة":"غير متحققة")
    ];
    card.append(
      opsNode("div","ops-muted","تصنيف المورد: "+(row.source_category||"غير محدد")+" · النوع: "+(row.source_type||"غير محدد")),
      opsNode("div","ops-muted",availability+" · تكلفة المورد: "+(row.unit_cost??row.source_price??"غير متاحة")+" "+(row.currency||"USD")),
      opsNode("div","ops-muted",readiness.join(" · ")),
      opsNode("div","ops-muted","الحالة الإدارية: "+(row.admin_stopped?"موقوف إدارياً":row.admin_enabled?"مسموح بمتابعة المراجعة":"بانتظار قرار الإدارة")+" · البيع: "+(row.sale_enabled?"مفعّل":"مغلق")),
      opsNode("div","ops-muted","حقول المورد: "+JSON.stringify(row.source_params??[]).slice(0,700)+" · خيارات الكمية: "+JSON.stringify(row.source_qty_values??null).slice(0,500)),
      opsNode("div","ops-muted","المنتج المحلي: "+(row.product_code||"غير مربوط")+" · آخر ظهور بالكاش: "+(row.cache_present?"موجود":"غير موجود حالياً"))
    );
    const button=opsNode("button","secondary",row.admin_stopped?"رفع الإيقاف الإداري":"إيقاف إدارياً");
    button.type="button";
    button.disabled=row._busy===true;
    button.onclick=()=>homscardSetImportAdminStop(row,!row.admin_stopped,button);
    card.appendChild(button);
    results.appendChild(card);
  });
  if(pages>1){
    const nav=opsNode("div","homscard-gallery-pagination");
    const prev=opsNode("button","secondary","السابق"),next=opsNode("button","secondary","التالي");
    prev.type=next.type="button";prev.disabled=homscardImportRegistryPage===0;next.disabled=homscardImportRegistryPage>=pages-1;
    prev.onclick=()=>{homscardImportRegistryPage=Math.max(0,homscardImportRegistryPage-1);homscardRenderImportRegistry();};
    next.onclick=()=>{homscardImportRegistryPage=Math.min(pages-1,homscardImportRegistryPage+1);homscardRenderImportRegistry();};
    nav.append(prev,opsNode("span","","صفحة "+(homscardImportRegistryPage+1)+" من "+pages),next);results.appendChild(nav);
  }
}
async function homscardLoadImportRegistry(){
  const status=document.getElementById("opsHomsImportRegistryStatus");
  const button=document.getElementById("opsHomsImportRegistryRefresh");
  if(button)button.disabled=true;
  if(status)status.textContent="جارٍ تحميل سجل الاستيراد...";
  try{
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"import_registry_list"}});
    if(error||!data?.success)throw new Error(data?.error||error?.message||"تعذر تحميل سجل الاستيراد");
    homscardImportRegistryRows=Array.isArray(data.data)?data.data:[];
    homscardImportRegistryPage=0;
    homscardRenderImportRegistry();
    if(status)status.textContent="تم تحميل "+homscardImportRegistryRows.length+" سجل استيراد. لم يتم تفعيل البيع لأي منتج.";
  }catch(error){
    if(status)status.textContent="تعذر تحميل سجل الاستيراد: "+(error?.message||"خطأ غير معروف")+". إذا لم تُعتمد migration بعد فهذه نتيجة متوقعة.";
  }finally{if(button)button.disabled=false;}
}
async function homscardSetImportAdminStop(row,stopped,button){
  const status=document.getElementById("opsHomsImportRegistryStatus");
  if(!row||row._busy)return;
  row._busy=true;if(button)button.disabled=true;
  if(status)status.textContent="جارٍ حفظ الحالة الإدارية للمنتج "+row.supplier_sku+"...";
  try{
    const {data,error}=await sb.functions.invoke("baran-homscard-connector",{
      body:{action:"import_registry_set_stop",supplier_sku:String(row.supplier_sku),stopped}
    });
    if(error||!data?.success)throw new Error(data?.error||error?.message||"تعذر حفظ الحالة");
    row.admin_stopped=stopped;row.admin_enabled=!stopped;row.sale_enabled=false;row._busy=false;
    homscardRenderImportRegistry();
    if(status)status.textContent=(stopped?"تم إيقاف":"تم رفع الإيقاف عن")+" SKU "+row.supplier_sku+" إدارياً فقط؛ البيع ما زال مغلقاً.";
  }catch(error){
    row._busy=false;if(button)button.disabled=false;
    if(status)status.textContent="لم تتغير حالة المنتج: "+(error?.message||"خطأ غير معروف");
  }
}
(function homscardBindImportRegistryFilters(){
  const search=document.getElementById("opsHomsImportRegistrySearch");
  const filter=document.getElementById("opsHomsImportRegistryFilter");
  if(search)search.addEventListener("input",()=>{homscardImportRegistryPage=0;homscardRenderImportRegistry();});
  if(filter)filter.addEventListener("change",()=>{homscardImportRegistryPage=0;homscardRenderImportRegistry();});
})();
window.homscardLoadImportRegistry=homscardLoadImportRegistry;
