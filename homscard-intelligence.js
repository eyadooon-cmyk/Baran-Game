(function () {
"use strict";
const PANEL="homscardProviderPanel", ROOT="homscardIntelligenceCenter", SIZE=30;
const auditEngine=window.BaranHomsCardAuditEngine;
const AGREED_PRODUCT_IDS=Object.freeze(["78","79","80","81","82","83","92","93","94","95","96","483","865","89","90","91","649"]);
let rows=[], filtered=[], page=0, busy=false, runId=null, catalogCount=0;
let productScope="detail", catalogOffset=0, catalogTotal=0, catalogRows=[], catalogBusy=false;
let supplierMonitorSnapshot=null;
let changeLogRows=[], changeLogTotal=0, changeLogSearch="", changeLogType="";
const $=id=>document.getElementById(id);
const node=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=String(txt);return n;};
const data=r=>r.product_data||r;
const arr=v=>Array.isArray(v)?v.filter(x=>x!=null&&String(x).trim()).map(String):[];
const text=r=>String(r.page_data?.text||"");
const norm=s=>String(s||"").toLocaleLowerCase().replace(/\s+/g," ").trim();
const money=v=>v==null?"غير متوفر":Number(v).toLocaleString("en-US",{maximumFractionDigits:8})+" USD";

function isApiPackage(r){return String(data(r).product_type||"").toLowerCase()==="package";}
function auditKind(r){return isApiPackage(r)?"باقة ثابتة (حسب API)":(r.audit_data?.kind||kind(r));}
function kind(r){const d=data(r),t=String(d.product_type||"").toLowerCase(),q=d.qty_values;if(isApiPackage(r))return"باقة ثابتة";if(t==="quantity"&&q?.min!==undefined&&q?.max!==undefined)return"كمية متغيرة";if(t==="quantity")return"كمية متغيرة ناقصة الحدود";if(t==="package")return"باقة";return"غير محسوم";}
function fulfillment(r){const t=text(r),a=[];if(/تنفيذ يدوي/.test(t))a.push("تنفيذ يدوي");if(/كود جاهز/.test(t))a.push("كود جاهز");if(/تسليم فوري/.test(t))a.push("تسليم فوري");return a.length?a:["طريقة التسليم غير محددة بوضوح"];}
function pageDetails(r){const t=text(r),start=t.indexOf("📄 تفاصيل المنتج");if(start<0)return t;let part=t.slice(start+"📄 تفاصيل المنتج".length);const end=part.indexOf("من نحن");if(end>=0)part=part.slice(0,end);return part.replace(/\s+/g," ").trim();}
function pageUnitPrice(r){const m=pageDetails(r).match(/للوحدة\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*\$/i);return m?Number(m[1].replace(/,/g,"")):null;}
function confidence(r){return isApiPackage(r)?"نوع الباقة محدد من API":(r.audit_data?.confidence||"غير محددة");}
function pageHealth(r){const t=text(r);if(!t.trim())return"نص الصفحة فارغ";if(/عذراً، حدث خطأ في الاتصال|عذرا، حدث خطأ في الاتصال/.test(t))return"صفحة أعادت رسالة خطأ";if(!t.includes("📄 تفاصيل المنتج"))return"قسم تفاصيل المنتج غير موجود";return"تفاصيل المنتج موجودة";}
function apiFields(r){const d=data(r),p=arr(d.params),q=d.qty_values,out=[];if(p.length)p.forEach(x=>out.push(x));else out.push("لا توجد حقول إدخال مسجلة في API");if(q&&(q.min!==undefined||q.max!==undefined))out.push("حدود الكمية المسجلة: "+(q.min??"غير محدد")+" إلى "+(q.max??"غير محدد"));else if(String(d.product_type)==="package")out.push("نوع المورد package؛ لا توجد حدود كمية مسجلة");return out;}
function snippets(r){return pageDetails(r);}


function pageUnderstanding(r){
 const t=pageDetails(r),n=String(data(r).name||r.product_name||""),out=[];
 if(/email\s*password/i.test(t)||/بيانات تسجيل الدخول/.test(t))out.push("بيانات email/password مذكورة كمخرجات تُسلّم للمشتري، وليست حقول إدخال للعميل.");
 if(/كود تحقق|رمز تحقق|رمز التحقق|كود التأكيد/i.test(t))out.push("قد يحتاج المشتري إلى متابعة دعم للحصول على رمز تحقق بعد التسليم.");
 if(/الدولة حسب اختيارك|اختر الدولة|الدولة المحددة/.test(t))out.push("يوجد اختيار دولة/منطقة مذكور في الوصف؛ لم يظهر كحقل API مستقل.");
 if(/بعد شراء هذه الخدمة|بعد الشراء ستحصل|بعد إتمام الشراء/.test(t)&&/حساب|بيانات|تسجيل الدخول/.test(t))out.push("الوصف يشرح بيانات أو حساباً يُسلّم بعد الشراء.");
 if(/أدخل\s+(?:Player ID|User ID|UID|ID)/i.test(t))out.push("الصفحة تطلب معرف لاعب/مستخدم كمدخل من العميل.");
 if(/كود جاهز/.test(t))out.push("الصفحة تصف المنتج بأنه كود جاهز يُسلّم للمشتري.");
 if(/تنفيذ يدوي/.test(t))out.push("الصفحة تصف التنفيذ بأنه يدوي؛ لا نفترض أنه شحن آلي.");
 if(/تسليم تلقائي فوري|الطلب يُنفَّذ تلقائياً/.test(t))out.push("الصفحة تدّعي التسليم التلقائي الفوري؛ هذا وصف المورد وليس اختبار تنفيذ فعلي.");
 const duration=n.match(/(?:\b\d+\s*(?:days?|months?|years?)\b|\d+\s*(?:أيام|يوم|شهر|اشهر|أشهر|سنة|سنوات))/i);
 if(duration)out.push("الاسم يتضمن مدة محتملة ("+duration[0]+")؛ لم نثبتها كمدة اشتراك من API.");
 return out;
}

function assessment(r){
 const d=data(r),t=pageDetails(r),p=arr(d.params),pp=pageUnitPrice(r),api=Number(d.price),issues=[];
 const pageOk=pageHealth(r)==="تفاصيل المنتج موجودة";
 const pageHasCode=/كود جاهز/.test(t),pageHasManual=/تنفيذ يدوي/.test(t),pageHasInstant=/تسليم فوري/.test(t);
 const pageMentionsId=/أدخل\s+(?:Player ID|User ID|UID|ID)/i.test(t);
 const unmatched=p.filter(x=>!norm(t).includes(norm(x)));
 let gap=null;
 if(!isApiPackage(r)&&pp!==null&&Number.isFinite(api)&&api>0){const comparison=auditEngine?.priceComparison(api,pp);gap=comparison?.comparable?comparison.absolutePct:Math.abs(pp-api)/api*100;}
 
 if(!pageOk)issues.push("صفحة التفاصيل غير قابلة للاعتماد حالياً");
 if(d.available===false)issues.push("المنتج غير متاح حسب API");
 if(String(d.product_type).toLowerCase()==="quantity"&&(!d.qty_values||d.qty_values.min==null||d.qty_values.max==null))issues.push("نوع quantity لكن حدود الكمية ناقصة");
 if(!p.length)issues.push("API لا يسجل حقول إدخال؛ يلزم تأكيد طريقة التسليم");
 if(unmatched.length)issues.push("حقول API غير مثبتة في نص الصفحة: "+unmatched.join("، "));
 if(pageMentionsId&&!p.some(x=>/player|user|uid|(^|\s)id($|\s)/i.test(x)))issues.push("صفحة المورد تطلب معرف لاعب لكن API لا يعرض حقلاً مطابقاً");
 
 const critical=!pageOk||d.available===false,review=issues.length>0;
 const delivery=pageHasCode?"كود جاهز حسب الصفحة":pageHasManual?"تنفيذ يدوي حسب الصفحة":pageHasInstant?"تسليم فوري حسب الصفحة":"غير موضح";
 return {level:critical?"critical":review?"review":"ok",issues,delivery,pp,api,gap,unmatched};
}

function pageSignals(r){
 const t=pageDetails(r),out=[];
 const patterns=[
  [/أدخل\s+([A-Za-z0-9_ -]{2,40})/gi,"حقل إدخال مذكور بالنص"],
  [/تأكّد من صحة\s+([^—.،]{2,60})/gi,"تعليمات تحقق مذكورة بالنص"],
  [/الكمية\s*\(من\s*([0-9,]+)\s*إلى\s*([0-9,]+)\)/gi,"مدى كمية مذكور بالنص"]
 ];
 for(const [re,label] of patterns){let m;while((m=re.exec(t))!==null){const val=m.slice(1).filter(Boolean).join(" إلى ");if(val&&!out.some(x=>x===label+": "+val))out.push(label+": "+val);}}
 return out;
}
function savedMissingItems(r){return arr(r.audit_data?.missing);}
function legacyPackageWarnings(r){if(!isApiPackage(r))return [];const old=["نوع المنتج قد يكون افتراضياً من الموصل","لا توجد خيارات كمية مؤكدة"];return savedMissingItems(r).filter(x=>old.includes(x));}
function normalizedAuditData(r){
 const old=r.audit_data&&typeof r.audit_data==="object"?r.audit_data:{};
 const missingNotes=savedMissingItems(r).filter(x=>!["نوع المنتج قد يكون افتراضياً من الموصل","لا توجد خيارات كمية مؤكدة"].includes(x));
 if(isApiPackage(r))return {...old,kind:"باقة ثابتة مؤكدة من API",confidence:"مرتفع",reason:"أكدت بيانات HomsCard API أن product_type=package؛ هذا يحدد نوع المنتج فقط ولا يثبت نجاح تنفيذ الشحن.",missing:missingNotes};
 const d=data(r);
 if(String(d.product_type||"").toLowerCase()==="quantity")return {...old,kind:d.qty_values?.min!=null&&d.qty_values?.max!=null?"كمية متغيرة مؤكدة من API":"كمية متغيرة وحدودها تحتاج تأكيداً",confidence:d.qty_values?.min!=null&&d.qty_values?.max!=null?"مرتفع":"متوسط",reason:"أكدت بيانات HomsCard API أن product_type=quantity؛ يجب التحقق من حدود الكمية قبل اعتماد الإدخال.",missing:missingNotes};
 return {...old,missing:missingNotes};
}
function productImage(r){const d=data(r);return auditEngine?.imageUrl(r)||(/^https:\/\//i.test(String(d.image||""))?d.image:"");}
function missing(r){const d=data(r),m=[];if(!d.name)m.push("اسم المنتج");if(d.price==null)m.push("سعر API");if(!d.category)m.push("التصنيف");if(!d.product_type)m.push("نوع المورد");if(!Array.isArray(d.params))m.push("حقل params غير موجود");else if(!d.params.length)m.push("لا توجد حقول إدخال مسجلة في API");if(!productImage(r))m.push("الصورة غير متوفرة في API وصفحة المورد");if(r.page_status!=="success")m.push("فشل جلب صفحة التفاصيل");else if(pageHealth(r)!=="تفاصيل المنتج موجودة")m.push(pageHealth(r));if(confidence(r)==="منخفض")m.push("ثقة التدقيق منخفضة — مراجعة بشرية");return m;}
function card(r){const d=data(r),c=node("details","hci-card"),s=node("summary","hci-summary"),url=productImage(r);if(/^https?:\/\//i.test(url)){const im=node("img","hci-img");im.src=url;im.alt="";im.loading="lazy";im.referrerPolicy="no-referrer";s.appendChild(im);}else s.appendChild(node("span","hci-img","؟"));const title=node("div","hci-title");title.append(node("b","",d.name||r.product_name||"منتج بلا اسم"),node("small","","ID "+(d.id??r.product_id)+" · "+(d.category||"بلا تصنيف")),node("em","",kind(r)+" · ثقة: "+confidence(r)));s.append(title,node("strong","hci-price",money(d.price)));c.appendChild(s);
const body=node("div","hci-body"),grid=node("div","hci-grid"),q=d.qty_values,pp=pageUnitPrice(r),fields=[["نوع المورد من API",d.product_type],["التوفر حسب API",d.available===true?"متوفر":d.available===false?"غير متوفر":"غير محدد"],["سعر API المسجل",money(d.price)],["السعر المعروض بصفحة المورد",pp===null?"غير مستخرج":money(pp)],["حقول الإدخال المسجلة حرفياً",arr(d.params).join("، ")||"لا توجد حقول مسجلة"],["الحد الأدنى",q?.min??"غير مسجل"],["الحد الأعلى",q?.max??"غير مسجل"],["حالة صفحة المنتج",pageHealth(r)+" (HTTP: "+r.page_status+")"],["طريقة التسليم المذكورة بالصفحة",fulfillment(r).join(" + ")],["مصدر تصنيف النوع",confidence(r)],["خطأ جلب الصفحة",r.page_error||"لا يوجد"]];fields.forEach(([k,v])=>{const x=node("div","hci-cell");x.append(node("small","",k),node("b","",v==null||v===""?"غير متوفر":v));grid.appendChild(x);});body.appendChild(grid);
const assess=assessment(r),intel=node("section","hci-section");intel.appendChild(node("b","","خلاصة فهم المنتج ومطابقة البيانات"));intel.appendChild(node("p","hci-muted","الحالة: "+(assess.level==="critical"?"مشكلة أساسية":assess.level==="review"?"يحتاج مراجعة":"لا توجد إشارة خطر واضحة")+" · التسليم المذكور: "+assess.delivery));if(assess.gap!==null){const signed=(assess.pp-assess.api)/assess.api*100;intel.appendChild(node("p","hci-muted","فرق سعر الصفحة عن API: "+(signed>0?"+":"")+signed.toFixed(2)+"% (قيمة مطلقة "+assess.gap.toFixed(2)+"%) — فرق وصفي للمقارنة فقط؛ لا نعتبره خطأ ولا نعتمد سعراً تلقائياً."));}if(assess.issues.length){const il=node("ul","");assess.issues.forEach(v=>il.appendChild(node("li","",v)));intel.appendChild(il);}else intel.appendChild(node("p","hci-muted","لم تظهر تعارضات آلية ضمن الحقول المقروءة؛ هذا ليس اعتماداً للشحن."));const next=node("p","hci-note");next.textContent="الإجراء التالي: "+(r.page_status!=="success"?"يحتاج إعادة محاولة قراءة صفحة المورد أو تأكيداً من دعم HomsCard إذا استمر الخطأ.":assess.issues.length?"راجع حقول API مقابل وصف المورد، ولا تعتمد أي حقل أو سعر مختلف دون توثيق المورد.":"لا يلزم إجراء آلي ظاهر حالياً؛ أبقِ المنتج في وضع المعاينة حتى اختبار المورد.");intel.appendChild(next);body.appendChild(intel);
const h=node("section","hci-section");h.appendChild(node("b","","متطلبات الشحن المسجلة في API (بدون تخمين)"));const ul=node("ul","");apiFields(r).forEach(v=>ul.appendChild(node("li","",v)));h.appendChild(ul);body.appendChild(h);
const understand=pageUnderstanding(r),uBox=node("section","hci-section");uBox.appendChild(node("b","","ما فهمه النظام من وصف المورد (قراءة نصية)"));if(understand.length){const uu=node("ul","");understand.forEach(v=>uu.appendChild(node("li","",v)));uBox.appendChild(uu);}else uBox.appendChild(node("p","hci-muted","لم تظهر تعليمات تسليم خاصة واضحة في النص المتاح."));body.appendChild(uBox);
const sec=node("section","hci-section");sec.appendChild(node("b","","إشارات إدخال/كمية وردت في صفحة المورد (غير معتمدة)"));const sig=pageSignals(r);if(sig.length){const su=node("ul","");sig.forEach(v=>su.appendChild(node("li","",v)));sec.appendChild(su);}else sec.appendChild(node("p","hci-muted","لم يُعثر على إشارات إدخال أو مدى كمية واضحة في نص التفاصيل."));sec.appendChild(node("p","hci-note","هذه إشارات نصية فقط. المرجع المعتمد لحقول الشحن هو params وqty_values في API؛ لا تُحوّل هذه الإشارات إلى حقول إلزامية قبل مطابقتها مع توثيق المورد وتجربة آمنة."));sec.appendChild(node("details","hci-raw")).append(node("summary","","عرض نص صفحة المورد الكامل"),node("pre","",snippets(r)||"لا يوجد نص"));body.appendChild(sec);
const a=r.audit_data||{},audit=node("section","hci-section");audit.appendChild(node("b","","نتيجة التدقيق وملاحظاته"));audit.appendChild(node("p","hci-muted","التصنيف التحليلي المعروض: "+auditKind(r)));if(isApiPackage(r))audit.appendChild(node("p","hci-note","نوع المنتج package محدد من بيانات API؛ هذا لا يثبت نجاح تنفيذ الشحن."));if(a.reason&&!isApiPackage(r))audit.appendChild(node("p","hci-muted","سبب التصنيف: "+a.reason));const m=missing(r);audit.appendChild(node("p","hci-muted",m.length?"نواقص/تحذيرات: "+m.join("، "):"لا توجد نواقص تقنية ظاهرة؛ هذا لا يعني اعتماد المنتج للبيع أو الشحن."));const savedNotes=savedMissingItems(r),legacy=legacyPackageWarnings(r);if(savedNotes.length)audit.appendChild(node("p","hci-muted","كل الملاحظات المحفوظة الخام: "+savedNotes.join("، ")));if(legacy.length)audit.appendChild(node("p","hci-note","تحذيرات تاريخية أُنشئت قبل تثبيت نوع الباقة، ولا تُعامل كنقص حالي: "+legacy.join("، ")));body.appendChild(audit);
const raw=node("details","hci-raw");raw.appendChild(node("summary","","عرض البيانات الخام كاملة"));raw.appendChild(node("pre","",JSON.stringify({product_data:d,page_data:r.page_data||{},audit_data:a},null,2)));body.appendChild(raw);c.appendChild(body);return c;}
function filter(){
 const q=norm($("hciSearch")?.value),cat=$("hciCategory")?.value||"",typ=$("hciType")?.value||"",av=$("hciAvailability")?.value||"",risk=$("hciRisk")?.value||"";
 filtered=rows.filter(r=>{
  const d=data(r),hay=norm([d.name,d.id,d.category,d.product_type,...arr(d.params),text(r)].join(" ")),a=assessment(r);
  if(q&&!hay.includes(q))return false;if(cat&&d.category!==cat)return false;if(typ&&kind(r)!==typ)return false;
  if(av==="yes"&&d.available!==true)return false;if(av==="no"&&d.available!==false)return false;if(av==="unknown"&&d.available!=null)return false;
  if(risk&&a.level!==risk)return false;
  if(activeView==="review"&&!(a.level!=="ok"||missing(r).length>0))return false;
  if(activeView==="prices"&&a.gap===null)return false;
  return true;
 });
 page=0;render();
}
function render(){
 const box=$("hciResults"),reviewBox=$("hciReviewResults"),priceBox=$("hciPriceResults");
 const current=filtered.slice(page*SIZE,(page+1)*SIZE);
 const fill=(target,items)=>{if(!target)return;target.replaceChildren();items.forEach(r=>target.appendChild(card(r)));if(!items.length)target.appendChild(node("div","hci-empty","لا توجد نتائج في هذا القسم حالياً."));};
 const reviewRows=rows.filter(r=>assessment(r).level!=="ok"||missing(r).length>0);
 const priceRows=rows.filter(r=>assessment(r).gap!==null);
 fill(box,activeView==="products"?current:[]);
 fill(reviewBox,activeView==="review"?current:[]);
 fill(priceBox,activeView==="prices"?current:[]);
 if($("hciCount"))$("hciCount").textContent="النتائج: "+filtered.length+" من "+rows.length;
 if($("hciReviewCount"))$("hciReviewCount").textContent="منتجات تتطلب مراجعة: "+reviewRows.length;
 if($("hciPriceCount"))$("hciPriceCount").textContent="منتجات لها سعر صفحة قابل للمقارنة: "+priceRows.length;
 const nav=node("div","hci-nav"),prev=node("button","","السابق"),next=node("button","","التالي");
 prev.type=next.type="button";prev.disabled=page===0;next.disabled=(page+1)*SIZE>=filtered.length;
 prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
 nav.append(prev,node("span","","صفحة "+(page+1)+" / "+Math.max(1,Math.ceil(filtered.length/SIZE))),next);
 if(box&&activeView==="products")box.appendChild(nav);
}
function stats(){
 const box=$("hciStats");box.replaceChildren();
 const auditSummary=auditEngine?.summarize(rows)||{};
 const q=rows.filter(r=>String(data(r).product_type).toLowerCase()==="quantity").length;
 const packages=rows.filter(r=>String(data(r).product_type).toLowerCase()==="package").length;
 const unresolved=rows.filter(r=>!isApiPackage(r)&&(/غير محسوم|غير محدد|unresolved/i.test(norm(r.audit_data?.kind||""))||!["quantity","package"].includes(String(data(r).product_type||"").toLowerCase()))).length;
 const ok=rows.filter(r=>pageHealth(r)==="تفاصيل المنتج موجودة").length,pageErr=rows.length-ok;
 const params=rows.filter(r=>!arr(data(r).params).length).length,noimg=rows.filter(r=>!productImage(r)).length,pageImages=rows.filter(r=>arr(r.page_data?.images).length>0).length;
 const manual=rows.filter(r=>fulfillment(r).includes("تنفيذ يدوي")).length,codes=rows.filter(r=>fulfillment(r).includes("كود جاهز")).length;
 const playerPages=rows.filter(r=>/أدخل\s+Player ID/i.test(pageDetails(r)));
 const playerMatched=playerPages.filter(r=>arr(data(r).params).some(x=>/player/i.test(x))).length;
 const accountData=rows.filter(r=>pageUnderstanding(r).some(x=>x.includes("email/password"))).length;
 const otp=rows.filter(r=>/كود تحقق|رمز تحقق|رمز التحقق|كود التأكيد/.test(pageDetails(r))).length;
 const rowsWithMissing=rows.filter(r=>missing(r).length>0).length;
 const savedMissing=rows.filter(r=>savedMissingItems(r).length>0).length;
 const legacyWarnings=rows.reduce((n,r)=>n+legacyPackageWarnings(r).length,0);
 const needsReview=rows.filter(r=>assessment(r).level==="review"||assessment(r).level==="critical"||missing(r).length>0).length;
 const stats=[[rows.length,"إجمالي المنتجات"],[q,"كمية متغيرة"],[packages,"باقات"],[unresolved,"نوع غير محسوم فعلياً"],[ok,"تفاصيل صفحة موجودة"],[pageErr,"صفحات تحتاج مراجعة"],[params,"بلا حقول API"],[needsReview,"منتجات تحتاج مراجعة"],[rowsWithMissing,"منتجات لديها نواقص"],[savedMissing,"منتجات لديها ملاحظات محفوظة خام"],[legacyWarnings,"تحذيرات قديمة مستبعدة بعد تأكيد الباقة"],[pageImages,"صفحات فيها صور مستخرجة"],[auditSummary.anyImages??(rows.length-noimg),"منتجات لديها صورة قابلة للعرض"],[rows.filter(r=>assessment(r).gap!==null&&assessment(r).gap>0.5).length,"فروق سعر تتجاوز 0.5%"],[playerMatched+" / "+playerPages.length,"مطابقة Player ID"],[accountData,"صفحات تسليم بيانات حساب"],[otp,"صفحات تذكر رمز تحقق"],[noimg,"بلا صور"],[manual,"تذكر تنفيذ يدوي"],[codes,"تذكر كود جاهز"]];
 stats.forEach(([n,l])=>{const x=node("div","hci-stat");x.append(node("b","",n),node("small","",l));box.appendChild(x);});
}
function csvCell(v){
 let s=String(v==null?"":v);
 if(/^[=+\-@\t\r]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
function exportReport(){
 if(!rows.length){$("hciStatus").textContent="اقرأ التدقيق أولاً قبل تصدير التقرير.";return;}
 const head=["Product ID","Product name","Category","API type","Available","API price USD","Page unit price USD","Page/API gap %","API input fields","Qty min","Qty max","Page health","Page delivery wording","Page interpretation","Review level","Review notes"];
 const lines=[head.map(csvCell).join(",")];
 rows.forEach(r=>{
  const d=data(r),a=assessment(r);
  lines.push([d.id??r.product_id,d.name||r.product_name,d.category,d.product_type,d.available===true?"yes":d.available===false?"no":"unknown",d.price,a.pp,a.gap===null?"":a.gap.toFixed(3),arr(d.params).join(" | "),d.qty_values?.min,d.qty_values?.max,pageHealth(r),a.delivery,pageUnderstanding(r).join(" | "),a.level,a.issues.join(" | ")].map(csvCell).join(","));
 });
 const blob=new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="BARAN-HomsCard-Intelligence-Report.csv";
 document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
 $("hciStatus").textContent="تم تجهيز تقرير CSV من "+rows.length+" منتجاً. التقرير للقراءة والمراجعة فقط.";
}

function categories(){const s=$("hciCategory");s.replaceChildren();const o=node("option","","كل التصنيفات");o.value="";s.appendChild(o);[...new Set(rows.map(r=>data(r).category).filter(Boolean))].sort().forEach(v=>{const x=node("option","",v);x.value=v;s.appendChild(x);});}
async function load(){if(busy)return;busy=true;$("hciReload").disabled=true;$("hciStatus").textContent="جارٍ قراءة التدقيق المحفوظ من قاعدة البيانات…";try{const client=typeof sb!=="undefined"?sb:window.sb;if(!client?.functions)throw Error("جلسة المدير غير متاحة.");const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});if(error||!data?.success)throw Error(data?.error||error?.message||"تعذرت القراءة.");if(!Array.isArray(data.data)||!data.data.length)throw Error("لا يوجد تدقيق محفوظ؛ حمّل الكتالوج وافحصه أولاً.");runId=data.run?.run_id||null;catalogCount=Number(data.run?.catalog_count||data.count||data.data.length);const agreedIds=new Set(AGREED_PRODUCT_IDS);
const savedRows=data.data.map(r=>({product_id:String(r.product_id),product_name:r.product_name,product_data:r.product_data||{},page_data:r.page_data||{},page_status:r.page_status||"not_checked",page_error:r.page_error||"",audit_data:r.audit_data||{}}));
const matched=savedRows.filter(r=>agreedIds.has(r.product_id));
const missing=[...agreedIds].filter(id=>!matched.some(r=>r.product_id===id));
if(missing.length)throw Error("التدقيق المحفوظ لا يحتوي كل المنتجات الـ17 المتفق عليها. المعرّفات الناقصة: "+missing.join(", ")+". لم نعرض بقية الكتالوج.");
rows=matched;
stats();categories();filter();$("hciStatus").textContent="تمت قراءة المنتجات الـ17 المتفق عليها فقط من سجل التدقيق المحفوظ. إجمالي السجل الأصلي: "+catalogCount+" منتجاً؛ المعروض والمصدّر والمعاد فحصه هنا يقتصر على 17. معاينة فقط؛ لا شراء ولا شحن ولا خصم رصيد.";}catch(e){$("hciStatus").textContent="تعذر تحميل البيانات: "+(e?.message||"خطأ غير معروف");}finally{busy=false;$("hciReload").disabled=false;}}

async function smartRun(){
 if(busy)return;
 const ids=AGREED_PRODUCT_IDS;
 const client=typeof sb!=="undefined"?sb:window.sb;
 if(!client?.functions){$("hciStatus").textContent="جلسة الإدارة غير متاحة؛ لم يتم تنفيذ أي تغيير.";return;}
 busy=true;
 ["hciSmartRun","hciReload","hciExport"].forEach(id=>{const b=$(id);if(b)b.disabled=true;});
 $("hciStatus").textContent="1/4 — جلب بيانات API للمنتجات الـ17 المحددة فقط…";
 try{
  const api=await client.functions.invoke("baran-homscard-connector",{body:{action:"products",products_id:ids}});
  if(api.error||!api.data?.success||!Array.isArray(api.data.data))throw Error(api.data?.error||api.error?.message||"تعذر جلب كتالوج API.");
  const byApi=new Map(api.data.data.map(p=>[String(p.id),p]));
  const absent=ids.filter(id=>!byApi.has(id));
  if(absent.length)throw Error("توقف آمن: لم يرجع API المنتجات ذات المعرفات "+absent.join("، ")+". لم نحفظ نتيجة ناقصة.");
  if(byApi.size!==17)throw Error("عدد المنتجات المسترجعة لا يساوي 17؛ أوقفنا الحفظ.");
  $("hciStatus").textContent="2/4 — استرجاع آخر صفحات ناجحة لتجنب إعادة فحصها…";
  const saved=await client.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});
  if(saved.error||!saved.data?.success)throw Error(saved.data?.error||saved.error?.message||"تعذرت قراءة سجل التدقيق السابق.");
  const previous=Array.isArray(saved.data.data)?saved.data.data:[];
  const oldById=new Map(previous.map(r=>[String(r.product_id),r]));
  const working=ids.map(id=>{
   const apiProduct=byApi.get(id),old=oldById.get(id);
   const oldPage=old?.page_data||{};
   const pageOk=old?.page_status==="success"&&String(oldPage.text||"").trim().length>0;
   return {product_id:id,product_name:apiProduct.name||old?.product_name||"",product_data:apiProduct,
    page_data:pageOk?oldPage:{},page_status:pageOk?"success":"not_checked",page_error:pageOk?"":(old?.page_error||""),
    audit_data:old?.audit_data||{}};
  });
  const targets=working;
  $("hciStatus").textContent="3/4 — تحديث صفحات المنتجات الـ17 كلها، مع الاحتفاظ بآخر صفحة ناجحة عند تعذر المورد…";
  if(targets.length){
   const pages=await client.functions.invoke("baran-homscard-connector",{body:{action:"product_pages",products_id:targets.map(r=>r.product_id)}});
   if(pages.error||!pages.data?.success||!Array.isArray(pages.data.data))throw Error(pages.data?.error||pages.error?.message||"تعذر إعادة جلب صفحات المنتجات.");
   const pageById=new Map(pages.data.data.map(p=>[String(p.id),p]));
   for(const r of targets){
    const fresh=pageById.get(r.product_id);
    if(fresh?.success===true&&fresh.extraction_status==="extracted"){
     r.page_data={title:fresh.title||"",description:fresh.description||"",text:fresh.text||"",images:Array.isArray(fresh.images)?fresh.images:[],availability:fresh.availability||"unknown",extraction_status:fresh.extraction_status};
     r.page_status="success";r.page_error="";
    }else{
     r.page_status="failed";r.page_error=fresh?.error||fresh?.extraction_note||"تعذر استخراج صفحة المورد؛ احتفظنا بنتيجة الصفحة الناجحة السابقة إن وجدت.";
    }
   }
  }
  $("hciStatus").textContent="4/4 — حفظ سجل جديد مستقل وعرض التشخيص…";
  const newRunId=crypto.randomUUID();
  const payload=working.map(r=>({product_id:r.product_id,product_name:r.product_name,product_data:r.product_data,page_data:r.page_data,page_status:r.page_status,page_error:r.page_error,audit_data:normalizedAuditData(r)}));
  const persisted=await client.functions.invoke("baran-homscard-connector",{body:{action:"save_audit_batch",run_id:newRunId,catalog_count:17,rows:payload}});
  if(persisted.error||!persisted.data?.success)throw Error(persisted.data?.error||persisted.error?.message||"تعذر حفظ سجل الفحص الجديد.");
  runId=newRunId;catalogCount=17;rows=working;stats();categories();filter();
  const ok=rows.filter(r=>r.page_status==="success").length,failed=17-ok;
  const issueCount=rows.filter(r=>assessment(r).level!=="ok"||missing(r).length>0).length;
  $("hciStatus").textContent="اكتمل تحديث التدقيق التفصيلي: جُلبت بيانات API للـ17، وحُدّثت صفحاتها. صفحات مؤكدة: "+ok+"/17؛ صفحات تحتاج معالجة من المورد: "+failed+"؛ منتجات تحتاج مراجعة: "+issueCount+". حُفظ سجل مستقل للـ17، ولم نغيّر أسعار البيع أو الأرصدة أو الطلبات، ولم ننشئ شراءً أو شحناً.";
 }catch(e){$("hciStatus").textContent="توقف الفحص بأمان: "+(e?.message||"خطأ غير معروف")+". لم يتم تنفيذ شراء أو شحن أو تعديل مالي.";}
 finally{busy=false;["hciSmartRun","hciReload","hciExport"].forEach(id=>{const b=$(id);if(b)b.disabled=false;});}
}

async function recheckPages(){if(busy)return;if(!runId){$("hciStatus").textContent="لا يوجد رقم سجل تدقيق محفوظ لإعادة الفحص.";return;}const targets=rows.filter(r=>pageHealth(r)!=="تفاصيل المنتج موجودة");if(!targets.length){$("hciStatus").textContent="كل صفحات المنتجات تحتوي حالياً على قسم التفاصيل المتوقع.";return;}busy=true;$("hciRecheck").disabled=true;$("hciReload").disabled=true;let refreshed=0,failed=0;try{const client=typeof sb!=="undefined"?sb:window.sb;for(let offset=0;offset<targets.length;offset+=25){const batch=targets.slice(offset,offset+25),ids=batch.map(r=>String(r.product_id));$("hciStatus").textContent="إعادة فحص صفحات المورد: "+Math.min(offset+batch.length,targets.length)+" / "+targets.length+"…";const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"product_pages",products_id:ids}});if(error||!data?.success||!Array.isArray(data.data))throw Error(data?.error||error?.message||"فشل طلب إعادة فحص الصفحات.");const byId=new Map(data.data.map(x=>[String(x.id),x]));const updated=batch.map(old=>{const fresh=byId.get(String(old.product_id));if(!fresh||fresh.success!==true){failed++;return {...old,page_status:"failed",page_error:fresh?.error||"لم ترجع صفحة المنتج نتيجة صالحة"};}refreshed++;return {...old,page_data:{title:fresh.title||"",description:fresh.description||"",text:fresh.text||""},page_status:"success",page_error:""};});const payload=updated.map(r=>({product_id:r.product_id,product_name:r.product_name,product_data:r.product_data,page_data:r.page_data,page_status:r.page_status,page_error:r.page_error,audit_data:normalizedAuditData(r)}));const {data:saved,error:saveError}=await client.functions.invoke("baran-homscard-connector",{body:{action:"save_audit_batch",run_id:runId,catalog_count:catalogCount,rows:payload}});if(saveError||!saved?.success)throw Error(saved?.error||saveError?.message||"تعذر حفظ نتيجة إعادة الفحص.");const updatedMap=new Map(updated.map(r=>[String(r.product_id),r]));rows=rows.map(r=>updatedMap.get(String(r.product_id))||r);stats();filter();} $("hciStatus").textContent="انتهت إعادة الفحص: تم تحديث "+refreshed+" صفحة، وفشل جلب "+failed+". لم يتم تنفيذ أي شراء أو شحن.";}catch(e){$("hciStatus").textContent="توقفت إعادة الفحص بعد حفظ الدفعات المكتملة: "+(e?.message||"خطأ غير معروف");}finally{busy=false;$("hciRecheck").disabled=false;$("hciReload").disabled=false;}}
function styles(){
 if($("hciWorkspaceStyles"))return;
 const st=node("style");st.id="hciWorkspaceStyles";
 st.textContent=`
 #${ROOT}{margin:18px 0;padding:0;border:1px solid #76558f;border-radius:22px;overflow:hidden;background:radial-gradient(ellipse at 10% 0%,#9c6ac52a,transparent 38%),linear-gradient(155deg,#21172c,#0d0912 76%);color:#f5eafa;box-shadow:0 18px 42px #0007}
 #${ROOT} *{box-sizing:border-box}
 #${ROOT} .hci-readiness-report{margin:14px 0 0!important;border:1px solid #7652a8!important;border-radius:16px!important;background:linear-gradient(145deg,rgba(65,38,91,.38),rgba(16,13,24,.96))!important;color:#f5eafa}
 #${ROOT} .hci-readiness-report h2{color:#f3e5ff}
 #${ROOT} .hci-readiness-report button{width:100%;min-height:48px;border-radius:12px}
 #${ROOT} .hci-legacy-tools{margin:0 13px 14px;border:1px solid #68517b;border-radius:14px;background:linear-gradient(145deg,#191221,#100c16);overflow:hidden}
 #${ROOT} .hci-legacy-tools>summary{padding:14px;cursor:pointer;list-style:none;color:#ead8f8;font-size:12px;font-weight:900}
 #${ROOT} .hci-legacy-tools>summary::-webkit-details-marker{display:none}
 #${ROOT} .hci-legacy-tools>summary:after{content:"＋";float:left;color:#c9a6e5;font-size:17px}
 #${ROOT} .hci-legacy-tools[open]>summary:after{content:"−"}
 #${ROOT} .hci-legacy-tools #${PANEL}{margin:0;border:0;border-top:1px solid #493653;border-radius:0;background:transparent}
 #${ROOT} .hci-legacy-tools .homscard-audit-launch{display:none!important}
 #${ROOT} .hci-hero{position:relative;padding:20px;background:linear-gradient(115deg,#382447dd,#17101f 70%);border-bottom:1px solid #614875}
 #${ROOT} .hci-eyebrow{display:inline-flex;align-items:center;gap:7px;padding:6px 10px;border:1px solid #9a75b5;border-radius:999px;background:#120d19;color:#e6cff7;font-size:10px;font-weight:900}
 #${ROOT} .hci-heading{margin:12px 0 5px;font-size:clamp(20px,4vw,27px);font-weight:1000;line-height:1.4}
 #${ROOT} .hci-intro{max-width:780px;margin:0;color:#cbb9d9;font-size:12px;line-height:1.9}
 #${ROOT} .hci-hero-meta{display:flex;flex-wrap:wrap;gap:7px;margin-top:13px}
 #${ROOT} .hci-chip{padding:6px 9px;border:1px solid #584267;border-radius:9px;background:#110c17;color:#ddc8ee;font-size:10px}
 #${ROOT} .hci-body-wrap{padding:13px}
 #${ROOT} .hci-actions{display:grid;grid-template-columns:1fr;gap:9px;margin:0 0 9px}
 #${ROOT} .hci-actions .hci-sync{min-height:52px;background:linear-gradient(110deg,#c59be4,#9569b7);color:#180e21;border-color:#e3c9f5;font-weight:1000}
 #${ROOT} .hci-advanced-actions,#${ROOT} .hci-audit-stats{margin:0 0 14px;border:1px solid #554067;border-radius:13px;background:linear-gradient(145deg,#191221,#100c16);overflow:hidden}
 #${ROOT} .hci-advanced-actions>summary,#${ROOT} .hci-audit-stats>summary{padding:12px 14px;cursor:pointer;list-style:none;color:#dfc5f0;font-size:11px;font-weight:900}
 #${ROOT} .hci-advanced-actions>summary::-webkit-details-marker,#${ROOT} .hci-audit-stats>summary::-webkit-details-marker{display:none}
 #${ROOT} .hci-advanced-actions>summary:after,#${ROOT} .hci-audit-stats>summary:after{content:"＋";float:left;color:#c9a6e5;font-size:16px}
 #${ROOT} .hci-advanced-actions[open]>summary:after,#${ROOT} .hci-audit-stats[open]>summary:after{content:"−"}
 #${ROOT} .hci-advanced-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:0 12px 12px}
 #${ROOT} .hci-advanced-grid button{min-height:42px;padding:9px;border:1px solid #59446c;border-radius:10px;background:#21172d;color:#e8d8f3;font-size:11px;font-weight:800;white-space:normal}
 #${ROOT} .hci-audit-stats .hci-stats{padding:0 12px 12px;margin:0}
 #${ROOT} .hci-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}
 #${ROOT} .hci-view-title{padding-bottom:8px;border-bottom:1px solid #4a3858}
 #${ROOT} .hci-change-log{margin:0;padding:0;border:0;background:transparent}
 #${ROOT} .hci-change-log>.hci-view-title{display:none}
 #${ROOT} .hci-actions button{min-height:49px;padding:10px;border:1px solid #74558c;border-radius:12px;background:linear-gradient(145deg,#30203d,#1b1424);color:#f5eafa;font-size:12px;font-weight:850;white-space:normal;line-height:1.6}
 #${ROOT} .hci-actions .hci-primary{grid-column:1/-1;background:linear-gradient(110deg,#c59be4,#9569b7);color:#180e21;border-color:#e3c9f5;font-weight:1000}
 #${ROOT} button:disabled{opacity:.55}
 #${ROOT} .hci-status{margin:0 0 13px;padding:11px;border:1px solid #514064;border-radius:11px;background:#120d18;color:#e2cdef;font-size:11px;line-height:1.8}
 #${ROOT} .hci-change-log{margin:0 0 14px;padding:12px;border:1px solid #59436d;border-radius:14px;background:linear-gradient(145deg,#1d1427,#100c16)}
 #${ROOT} .hci-change-row{margin:8px 0;padding:10px;border:1px solid #493653;border-radius:11px;background:#17111f}
 #${ROOT} .hci-log-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:9px 0}
 #${ROOT} .hci-log-controls input,#${ROOT} .hci-log-controls select{min-width:0;width:100%;padding:10px;border:1px solid #59436d;border-radius:9px;background:#120d18;color:#f2e7fa;font-size:11px}
 #${ROOT} .hci-log-controls button{grid-column:1/-1}
 #${ROOT} .hci-log-controls button,#${ROOT} .hci-log-more{min-height:40px;padding:8px 12px;border:1px solid #74558c;border-radius:9px;background:#30203d;color:#f5eafa;font-size:11px;font-weight:800}
 #${ROOT} .hci-log-meta{margin:5px 0;color:#c3b0d1;font-size:10px}
 #${ROOT} .hci-change-details{margin-top:7px;color:#d9c8e7;font-size:10px}
 #${ROOT} .hci-change-details pre{max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:8px;border-radius:8px;background:#100b15;color:#d9c8e7}
 #${ROOT} .hci-log-more{width:100%;margin-top:8px}
 #${ROOT} .hci-change-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
 #${ROOT} .hci-change-head b{color:#e7d2f6;font-size:12px}
 #${ROOT} .hci-change-head small{color:#bbaacb;font-size:10px;text-align:left}
 #${ROOT} .hci-change-row>strong{display:block;color:#fff;font-size:12px}
 #${ROOT} .hci-change-row p{margin:5px 0 0;font-size:11px;line-height:1.7}
 #${ROOT} .hci-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 14px}
 #${ROOT} .hci-stat{min-width:0;padding:11px 6px;border:1px solid #4f3b60;border-radius:13px;background:linear-gradient(145deg,#21182b,#130e19);text-align:center}
 #${ROOT} .hci-stat b{display:block;color:#e6cafa;font-size:clamp(18px,4vw,24px);overflow-wrap:anywhere}
 #${ROOT} .hci-stat small{display:block;margin-top:4px;color:#c1afcf;font-size:10px;line-height:1.5}
 #${ROOT} .hci-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin:0 0 12px;padding:5px;border:1px solid #4e3a5e;border-radius:13px;background:#0d0912}
 #${ROOT} .hci-tab{min-width:0;min-height:43px;padding:7px 4px;border:1px solid transparent;border-radius:9px;background:transparent;color:#cbb9d9;font-size:11px;font-weight:850}
 #${ROOT} .hci-tab[aria-selected="true"]{border-color:#9c75ba;background:linear-gradient(145deg,#49305d,#2a1c37);color:#fff;box-shadow:0 4px 12px #0005}
 #${ROOT} .hci-view-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0;color:#f0e2fa;font-size:14px;font-weight:950}
 #${ROOT} .hci-view-title small{color:#c3b0d1;font-size:10px;font-weight:500}
 #${ROOT} .hci-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0}
 #${ROOT} input,#${ROOT} select{width:100%;min-width:0;padding:11px;border:1px solid #614a75;border-radius:10px;background:#0d0912;color:white;font:inherit;font-size:12px}
 #${ROOT} .hci-count{margin:10px 0;color:#cbb7dc;font-size:11px}
 #${ROOT} .hci-results{display:grid;gap:9px}
 #${ROOT} .hci-purchase-state{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:11px 0;padding:10px 12px;border:1px solid #4d3b5d;border-radius:11px;background:#100c16}
 #${ROOT} .hci-purchase-on{color:#8ee0b0;font-size:12px} #${ROOT} .hci-purchase-off{color:#e8c28c;font-size:12px}
 #${ROOT} .hci-purchase-state small{flex:1 1 100%;color:#cbb9d9}
 #${ROOT} .hci-purchase-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
 #${ROOT} .hci-purchase-actions button{width:100%;min-width:0;min-height:46px;padding:10px;border-radius:11px;font-weight:850;white-space:normal}
 #${ROOT} .hci-purchase-actions .hci-intake-button{border:1px solid #a77bc5;background:linear-gradient(110deg,#563b70,#342341);color:#fff}
 #${ROOT} .hci-purchase-actions .hci-disable-button{border:1px solid #85515b;background:#2c171d;color:#ffdce1}
 @media(max-width:520px){#${ROOT} .hci-purchase-actions{grid-template-columns:1fr}}
 #${ROOT} .hci-card{border:1px solid #554167;border-radius:13px;background:#181220;overflow:hidden}
 #${ROOT} .hci-summary{display:grid;grid-template-columns:50px minmax(0,1fr) auto;gap:8px;align-items:center;padding:9px;cursor:pointer;list-style:none}
 #${ROOT} .hci-img{width:50px;height:50px;object-fit:cover;border-radius:9px;background:#2b2035;display:grid;place-items:center}
 #${ROOT} .hci-title{min-width:0;display:grid;gap:3px}
 #${ROOT} .hci-title b{font-size:13px;overflow-wrap:anywhere}
 #${ROOT} .hci-title small{font-size:10px;color:#bca9cb}
 #${ROOT} .hci-title em{font-size:10px;color:#d9b8f1;font-style:normal}
 #${ROOT} .hci-price{font-size:11px;white-space:nowrap;direction:ltr;color:#e0c2f4}
 #${ROOT} .hci-body{padding:10px;border-top:1px solid #40334c}
 #${ROOT} .hci-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #${ROOT} .hci-cell{padding:8px;border:1px solid #40334c;border-radius:9px;background:#110d17;min-width:0}
 #${ROOT} .hci-cell small{display:block;color:#bba9ca;font-size:10px;margin-bottom:4px}
 #${ROOT} .hci-cell b{display:block;font-size:11px;overflow-wrap:anywhere;line-height:1.6}
 #${ROOT} .hci-section{margin-top:11px;padding:10px;border:1px solid #463650;border-radius:10px;background:#130e19;font-size:11px;line-height:1.8}
 #${ROOT} .hci-section>b{color:#e4cdf3}
 #${ROOT} .hci-note{font-size:10px;color:#e7c99b;line-height:1.7}
 #${ROOT} ul{padding-inline-start:20px;margin:5px 0;color:#e3d6ec}
 #${ROOT} .hci-raw{margin-top:10px}
 #${ROOT} .hci-raw summary{cursor:pointer;color:#d7b8ed;font-weight:800}
 #${ROOT} pre{max-height:360px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;text-align:left;background:#09070d;padding:10px;border-radius:9px;font-size:10px}
 #${ROOT} .hci-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0}
 #${ROOT} .hci-nav span{font-size:11px;color:#cbb8da}
 #${ROOT} .hci-nav button{min-height:38px;padding:7px 12px;border:1px solid #59446c;border-radius:9px;background:#21172d;color:#f2e7fa}
 #${ROOT} .hci-empty{padding:18px;text-align:center;border:1px dashed #5b466e;border-radius:10px;color:#c7b5d5}
 #${ROOT} .hci-overview-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:12px 0}
 #${ROOT} .hci-overview-card{padding:13px;border:1px solid #4f3b60;border-radius:13px;background:linear-gradient(145deg,#21182b,#130e19)}
 #${ROOT} .hci-overview-card b{display:block;color:#f0e3fa;font-size:12px}
 #${ROOT} .hci-overview-card span{display:block;margin-top:5px;color:#bfaecc;font-size:10px;line-height:1.7}
 #${ROOT} .hci-readiness-link{width:100%;min-height:47px;margin:4px 0 12px;padding:10px;border:1px solid #a77dc5;border-radius:12px;background:linear-gradient(110deg,#3b2850,#21172e);color:#f6eafa;font-weight:900}
 #${ROOT} .hci-view[hidden]{display:none!important}
 @media(max-width:520px){#${ROOT}{border-radius:16px}#${ROOT} .hci-hero{padding:16px 13px}#${ROOT} .hci-body-wrap{padding:10px}#${ROOT} .hci-actions{grid-template-columns:1fr}#${ROOT} .hci-advanced-grid{grid-template-columns:1fr}#${ROOT} .hci-actions .hci-primary{grid-column:auto}#${ROOT} .hci-stats{grid-template-columns:repeat(2,minmax(0,1fr))}#${ROOT} .hci-tabs{grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px}#${ROOT} .hci-tab{font-size:10px;padding:6px 2px}#${ROOT} .hci-controls{grid-template-columns:1fr}#${ROOT} .hci-overview-grid{grid-template-columns:1fr}#${ROOT} .hci-summary{grid-template-columns:43px minmax(0,1fr) auto;gap:6px}#${ROOT} .hci-img{width:43px;height:43px}#${ROOT} .hci-price{font-size:10px}}

 /* 2026-11-29 professional workspace refinement */
 #homscardIntelligenceCenter{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;margin:10px 0 0!important;border-radius:18px!important;box-shadow:0 12px 30px #0006!important}
 #homscardHubSection{width:100%!important;max-width:none!important;margin:10px 0 16px!important;padding:10px!important;border-radius:18px!important}
 #homscardHubSection>.deposit-card#homscardProviderPanel{min-height:0!important;width:100%!important;max-width:none!important;margin:10px 0 0!important;padding:12px!important}
 .admin-subpanel[data-admin-panel="homscard"]{padding:10px!important}
 .admin-subpanel[data-admin-panel="homscard"]>.admin-subpanel-head{margin:0 0 10px!important;padding:0 0 8px!important;gap:10px!important}
 .admin-subpanel[data-admin-panel="homscard"]>.admin-workspace-index{margin:8px 0 12px!important;padding:12px!important;border-radius:14px!important}
 .admin-subpanel[data-admin-panel="homscard"] .admin-workspace-index-links{display:grid!important;grid-template-columns:repeat(5,minmax(0,1fr))!important;gap:6px!important}
 .admin-subpanel[data-admin-panel="homscard"] .admin-workspace-index-link{min-width:0!important;padding:8px!important;font-size:11px!important;line-height:1.45!important}
 #homscardIntelligenceCenter .hci-hero{padding:18px 20px!important}
 #homscardIntelligenceCenter .hci-heading{margin:8px 0 4px!important;font-size:clamp(21px,2.4vw,29px)!important;letter-spacing:-.25px}
 #homscardIntelligenceCenter .hci-intro{max-width:980px!important;font-size:12px!important;line-height:1.7!important}
 #homscardIntelligenceCenter .hci-hero-meta{gap:6px!important;margin-top:10px!important}
 #homscardIntelligenceCenter .hci-body-wrap{padding:12px!important}
 #homscardIntelligenceCenter .hci-actions{margin:0 0 9px!important}
 #homscardIntelligenceCenter .hci-actions .hci-sync{min-height:48px!important}
 #homscardIntelligenceCenter .hci-advanced-actions{margin-bottom:10px!important}
 #homscardIntelligenceCenter .hci-status-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;margin:0 0 12px!important}
 #homscardIntelligenceCenter .hci-status{min-width:0!important;margin:0!important;padding:9px 11px!important;line-height:1.65!important}
 #homscardIntelligenceCenter .hci-tabs{grid-template-columns:repeat(6,minmax(0,1fr))!important;gap:5px!important;margin:0 0 10px!important;padding:5px!important}
 #homscardIntelligenceCenter .hci-tab{min-height:40px!important;font-size:11px!important}
 #homscardIntelligenceCenter .hci-view-title{margin:8px 0 10px!important}
 #homscardIntelligenceCenter .hci-overview-grid{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:8px!important;margin:10px 0!important}
 #homscardIntelligenceCenter .hci-overview-card{min-width:0!important;padding:11px!important}
 #homscardIntelligenceCenter .hci-overview-card span{font-size:10px!important;line-height:1.6!important}
 #homscardIntelligenceCenter .hci-readiness-link{min-height:42px!important;margin:3px 0 8px!important}
 #homscardIntelligenceCenter .hci-stats{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:7px!important;margin-bottom:10px!important}
 #homscardIntelligenceCenter .hci-stat{padding:9px 6px!important}
 #homscardIntelligenceCenter .hci-controls{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:7px!important;margin:9px 0!important}
 #homscardIntelligenceCenter .hci-count{margin:8px 0!important}
 #homscardIntelligenceCenter .hci-results{gap:7px!important}
 #homscardIntelligenceCenter .hci-change-row{margin:6px 0!important;padding:9px!important}
 #homscardIntelligenceCenter .hci-legacy-tools{margin:0 0 10px!important}
 #homscardIntelligenceCenter .hci-readiness-report{margin-top:10px!important;padding:12px!important}
 #homscardIntelligenceCenter .hci-live-games-audit{margin:10px 0 0!important;padding:13px!important}
 @media(max-width:900px){
  .admin-subpanel[data-admin-panel="homscard"] .admin-workspace-index-links{grid-template-columns:repeat(3,minmax(0,1fr))!important}
  #homscardIntelligenceCenter .hci-overview-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  #homscardIntelligenceCenter .hci-controls{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  #homscardIntelligenceCenter .hci-tabs{grid-template-columns:repeat(3,minmax(0,1fr))!important}
 }
 @media(max-width:520px){
  #homscardHubSection{padding:7px!important;margin:7px 0 12px!important}
  #homscardHubSection>.deposit-card#homscardProviderPanel{padding:8px!important}
  .admin-subpanel[data-admin-panel="homscard"]{padding:7px!important}
  .admin-subpanel[data-admin-panel="homscard"] .admin-workspace-index-links{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  .admin-subpanel[data-admin-panel="homscard"] .admin-workspace-index-link{font-size:10px!important;padding:7px!important}
  #homscardIntelligenceCenter{margin-top:7px!important;border-radius:15px!important}
  #homscardIntelligenceCenter .hci-hero{padding:15px 12px!important}
  #homscardIntelligenceCenter .hci-body-wrap{padding:8px!important}
  #homscardIntelligenceCenter .hci-status-grid{grid-template-columns:1fr!important;gap:6px!important}
  #homscardIntelligenceCenter .hci-tabs{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:4px!important}
  #homscardIntelligenceCenter .hci-overview-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:7px!important}
  #homscardIntelligenceCenter .hci-overview-card{padding:9px!important}
  #homscardIntelligenceCenter .hci-stats{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  #homscardIntelligenceCenter .hci-controls{grid-template-columns:1fr!important}
  #homscardIntelligenceCenter .hci-summary{grid-template-columns:42px minmax(0,1fr) auto!important}
 }

 `;
 document.head.appendChild(st);
}
let activeView="overview";
let supplierPriceRows=[],supplierPriceTotal=0,supplierPriceQuery="";
function supplierPriceNumber(v){const n=Number(v);return Number.isFinite(n)?n:null;}
function supplierPriceDelta(e){const old=supplierPriceNumber(e.old_value?.price),next=supplierPriceNumber(e.new_value?.price);if(old===null||next===null)return null;return {old,next,delta:next-old,pct:old!==0?(next-old)/Math.abs(old)*100:null};}
function renderSupplierPriceMonitor(events,total){
 const box=$("hciSupplierPriceMonitor");if(!box)return;
 supplierPriceRows=Array.isArray(events)?events:[];
 supplierPriceTotal=Number(total)||supplierPriceRows.length;
 box.replaceChildren();
 const heading=node("div","hci-view-title","📈 مراقب أسعار المورد");
 box.append(heading,node("p","hci-muted","مراقبة مستقلة لتكلفة المورد المسجلة في سجل التغيّرات فقط. لا تُقارن بسعر الدولار أو سعر البيع، ولا تنفّذ أي تعديل على المنتجات."));
 const controls=node("div","hci-log-controls");
 const search=document.createElement("input");search.type="search";search.maxLength=80;search.placeholder="ابحث باسم المنتج أو رقمه";search.value=supplierPriceQuery;
 const apply=node("button","","تطبيق البحث");apply.type="button";apply.onclick=()=>{supplierPriceQuery=search.value.trim();renderSupplierPriceMonitor(supplierPriceRows,supplierPriceTotal);};
 const refresh=node("button","","تحديث بيانات المراقبة");refresh.type="button";refresh.onclick=()=>void loadSupplierPriceMonitor();
 controls.append(search,apply,refresh);box.append(controls);
 const valid=supplierPriceRows.map(e=>({event:e,change:supplierPriceDelta(e)})).filter(x=>x.change);
 const rises=valid.filter(x=>x.change.delta>0),falls=valid.filter(x=>x.change.delta<0),same=valid.filter(x=>x.change.delta===0);
 const cards=node("div","hci-stats");
 [["إجمالي تغيّرات السعر",supplierPriceTotal], ["ارتفاع تكلفة المورد",rises.length], ["انخفاض تكلفة المورد",falls.length], ["بدون فرق",same.length]].forEach(([label,value])=>{const c=node("article","hci-stat");c.append(node("small","",label),node("b","",String(value)));cards.append(c);});
 box.append(cards);
 const list=node("div","hci-results");
 const filtered=valid.filter(x=>!supplierPriceQuery||String(x.event.product_name||"").toLocaleLowerCase().includes(supplierPriceQuery.toLocaleLowerCase())||String(x.event.product_id||"").includes(supplierPriceQuery));
 filtered.sort((a,b)=>b.change.delta-a.change.delta);
 if(!filtered.length)list.append(node("p","hci-empty","لا توجد تغيّرات أسعار مطابقة ضمن آخر الأحداث المحمّلة."));
 filtered.forEach(({event,change})=>{
  const card=node("article","hci-change-row");
  const sign=change.delta>0?"ارتفاع تكلفة":change.delta<0?"انخفاض تكلفة":"دون تغيير";
  const pct=change.pct===null?"—":(change.pct>0?"+":"")+change.pct.toFixed(2)+"%";
  card.append(node("div","hci-change-head",sign),node("strong","","#"+event.product_id+" · "+(event.product_name||"منتج غير مسمى")));
  card.append(node("p","hci-muted","التكلفة القديمة: "+change.old.toLocaleString("en-US",{maximumFractionDigits:8})+" USD · الجديدة: "+change.next.toLocaleString("en-US",{maximumFractionDigits:8})+" USD"));
  card.append(node("p","hci-muted","الفرق: "+(change.delta>0?"+":"")+change.delta.toLocaleString("en-US",{maximumFractionDigits:8})+" USD · النسبة: "+pct));
  card.append(node("small","hci-muted",event.detected_at?new Date(event.detected_at).toLocaleString("ar"):"وقت غير محدد"));
  list.append(card);
 });
 box.append(node("p","hci-log-meta","المعروض: "+filtered.length+" من "+supplierPriceTotal+" تغيير سعر مسجل. القائمة مبنية على آخر 50 حدث سعر."));
 const exportButton=node("button","hci-log-more","تصدير تغيّرات أسعار المورد CSV");exportButton.type="button";
 exportButton.onclick=()=>{const rows=[["product_id","product_name","detected_at","old_supplier_price_usd","new_supplier_price_usd","delta_usd","change_percent"],...filtered.map(({event,change})=>[event.product_id,event.product_name,event.detected_at,change.old,change.next,change.delta,change.pct??""])];const csv=rows.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\\r\\n");const blob=new Blob(["\\ufeff"+csv],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=node("a");a.href=url;a.download="baran-homscard-supplier-price-changes.csv";a.click();URL.revokeObjectURL(url);};
 box.append(exportButton,list);
 search.addEventListener("keydown",event=>{if(event.key==="Enter")apply.click();});
}
async function loadSupplierPriceMonitor(){
 const box=$("hciSupplierPriceMonitor");if(!box)return;
 box.replaceChildren(node("p","hci-muted","جارٍ تحميل تغيّرات تكلفة المورد…"));
 try{
  const client=typeof sb!=="undefined"?sb:window.sb;
  if(!client?.functions)throw Error("جلسة المدير غير متاحة.");
  const {data,error}=await client.functions.invoke("baran-homscard-catalog-sync",{body:{source:"admin",action:"status",event_type:"supplier_price_changed",offset:0,limit:50}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر تحميل سجل أسعار المورد.");
  renderSupplierPriceMonitor(data.events||[],data.events_count??0);
 }catch(error){box.replaceChildren(node("p","hci-status","تعذر تحميل المراقب: "+(error?.message||"خطأ غير معروف")));}
}

let supplierAccountSnapshot=null;
async function loadSupplierAccountMonitor(){
 const box=$("hciSupplierAccountMonitor");if(!box)return;
 supplierAccountSnapshot=null;supplierMonitorSnapshot=null;
 box.replaceChildren(node("p","hci-muted","جارٍ فحص الحساب وقراءة السجل الإداري…"));
 const client=typeof sb!=="undefined"?sb:window.sb;
 if(!client?.functions){box.replaceChildren(node("p","hci-status","جلسة المدير غير متاحة."));return;}
 const errors=[];
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"profile"}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر فحص الحساب.");
  const profile=data.data||{};supplierAccountSnapshot={...profile,fetched_at:data.fetched_at||new Date().toISOString()};
 }catch(error){errors.push("فحص API: "+(error?.message||"تعذر الاتصال"));}
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"supplier_monitor"}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر قراءة سجل المورد.");
  supplierMonitorSnapshot=data;
 }catch(error){errors.push("سجل الرصيد والتنبيهات: "+(error?.message||"تعذرت القراءة"));}
 renderSupplierAccountMonitor(errors);
}
function renderSupplierAccountMonitor(errors=[]){
 const box=$("hciSupplierAccountMonitor");if(!box)return;box.replaceChildren();
 const p=supplierAccountSnapshot,m=supplierMonitorSnapshot||{},cfg=m.config||{},events=Array.isArray(m.events)?m.events:[];
 const snapshots=Array.isArray(m.snapshots)?m.snapshots:[];
 box.append(node("p","hci-muted","فحص الحساب مباشر ومستقل عن مزامنة الكتالوج. البيانات التالية للإدارة فقط؛ لا يوجد أي إجراء شراء أو شحن أو دفع."));
 const controls=node("div","hci-log-controls"),refresh=node("button","","فحص الحساب الآن");refresh.type="button";refresh.onclick=()=>void loadSupplierAccountMonitor();controls.append(refresh);box.append(controls);
 if(p){
  const grid=node("div","hci-stats");
  const balance=p.balance==null?"غير متاح":Number(p.balance).toLocaleString("en-US",{maximumFractionDigits:8})+" "+String(p.currency||"USD");
  const discount=p.discount==null?"غير متاح":String(p.discount);
  [["رصيد المورد · فحص مباشر",balance],["خصم حسابنا",discount],["آخر فحص API",new Date(p.fetched_at).toLocaleString("ar")],["مستوى VIP","غير متاح من API الحالي"]].forEach(([label,value])=>{const c=node("article","hci-stat");c.append(node("small","",label),node("b","",value));grid.append(c);});
  box.append(grid);
 }else box.append(node("p","hci-status","لم ينجح فحص API المباشر في هذه المحاولة؛ لا نعرض قراءة قديمة على أنها رصيد حالي."));
 const health=events.find(e=>e.event_type==="health_check");
 const healthOk=!!p||(health?.details?.http_status===200&&!health?.details?.error);
 const statusGrid=node("div","hci-stats");
 const statusItems=[
  ["استجابة API",healthOk?"استجاب API بنجاح":"لا يوجد نجاح حديث مؤكد"],
  ["التكامل",cfg.integration_enabled===true?"مفعّل":"غير مفعّل"],
  ["تنفيذ الطلبات",cfg.execution_enabled===true?"مفعّل":"متوقف"],
  ["حد تنبيه الرصيد",cfg.low_balance_threshold==null?"غير متاح":Number(cfg.low_balance_threshold).toFixed(2)+" "+String(cfg.balance_currency||"USD")]
 ];
 statusItems.forEach(([label,value])=>{const c=node("article","hci-stat");c.append(node("small","",label),node("b","",value));statusGrid.append(c);});
 box.append(node("div","hci-view-title","حالات الربط والتنفيذ"),statusGrid);
 const configNote=node("p","hci-note","حالة الاتصال الفني منفصلة عن إعداد التكامل: نجاح استجابة API لا يعني تفعيل التكامل أو السماح بتنفيذ الطلبات. حالة الإعداد المسجلة: "+String(cfg.connection_status||"غير محددة")+".");
 box.append(configNote);
 if(cfg.last_error)box.append(node("p","hci-status","آخر خطأ مسجل: "+String(cfg.last_error)));
 box.append(node("div","hci-view-title","سجل آخر 10 قراءات للرصيد"));
 if(!snapshots.length)box.append(node("p","hci-empty","لا توجد قراءات محفوظة حتى الآن."));
 snapshots.forEach(s=>{
  const row=node("article","hci-change-row");
  const when=s.checked_at?new Date(s.checked_at).toLocaleString("ar"):"وقت غير محدد";
  const bal=Number(s.balance).toLocaleString("en-US",{maximumFractionDigits:8})+" "+String(s.currency||"USD");
  const historicalThreshold=s.threshold==null?"غير مسجل":Number(s.threshold).toFixed(2)+" "+String(s.currency||"USD");
  row.append(node("b","",bal),node("small","",when),node("p","hci-muted","حالة القراءة: "+String(s.status||"غير محددة")+" · حد التنبيه وقت القراءة: "+historicalThreshold));
  box.append(row);
 });
 box.append(node("p","hci-note","حد التنبيه الحالي مأخوذ من إعداد الحساب أعلاه. حد كل قراءة في السجل تاريخي وقد يختلف عن الحد الحالي؛ لذلك لا نعيد كتابة القراءات القديمة."));
 box.append(node("div","hci-view-title","سجل التنبيهات وفحوص الاتصال"));
 const alerts=events.filter(e=>e.severity==="warning"||e.severity==="critical"||(e.event_type==="health_check"&&e.details?.http_status!==200));
 if(!alerts.length)box.append(node("p","hci-empty","لا توجد تنبيهات تحذيرية محفوظة ضمن آخر الأحداث المعروضة."));
 alerts.forEach(e=>{const row=node("article","hci-change-row");row.append(node("b","",e.message||"تنبيه مورد"),node("small","",e.created_at?new Date(e.created_at).toLocaleString("ar"):"وقت غير محدد"),node("p","hci-muted","النوع: "+String(e.event_type||"غير محدد")+" · المستوى: "+String(e.severity||"غير محدد")));box.append(row);});
 if(errors.length)box.append(node("p","hci-status","بعض البيانات لم تُحمّل: "+errors.join(" · ")));
 box.append(node("small","hci-muted","آخر تحديث لسجل المورد: "+(m.fetched_at?new Date(m.fetched_at).toLocaleString("ar"):"غير متاح")));
}

function catalogCard(r){
 const d=r.product_data||{},card=node("details","hci-card"),summary=node("summary","hci-summary");
 const image=typeof d.image==="string"&&/^https:\/\//i.test(d.image)?d.image:"";
 if(image){const img=node("img","hci-img");img.src=image;img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";summary.append(img);}else summary.append(node("span","hci-img","؟"));
 const title=node("div","hci-title");title.append(node("b","",d.name||r.product_name||"منتج بلا اسم"),node("small","","ID "+String(r.product_id)+" · "+String(d.category||"بلا تصنيف")),node("em","","كتالوج المورد · "+(d.product_type||"نوع غير محدد")));
 summary.append(title,node("strong","hci-price",d.price==null?"السعر غير متاح":Number(d.price).toLocaleString("en-US",{maximumFractionDigits:8})+" USD"));
 const body=node("div","hci-body"),grid=node("div","hci-grid");
 const fields=[["التصنيف",d.category||"غير مصنف"],["نوع المنتج",d.product_type||"غير محدد"],["التوفر",d.available===true?"متوفر":d.available===false?"غير متوفر":"غير محدد"],["سعر المورد",d.price==null?"غير متاح":Number(d.price).toLocaleString("en-US",{maximumFractionDigits:8})+" USD"],["حقول API",Array.isArray(d.params)&&d.params.length?d.params.join("، "):"لا توجد حقول مسجلة"],["آخر ظهور في الكتالوج",r.last_seen_at?new Date(r.last_seen_at).toLocaleString("ar"):"غير محدد"]];
 grid.append(...fields.map(([label,value])=>{const cell=node("div","hci-cell");cell.append(node("small","",label),node("b","",value));return cell;}));
 const purchaseState=node("div","hci-purchase-state");
 purchaseState.append(node("strong",r.purchase_control_enabled?"hci-purchase-on":"hci-purchase-off",r.purchase_control_enabled?"الشراء مفعّل لهذا المنتج":"الشراء متوقف لهذا المنتج"));
 if(r.purchase_control_enabled&&!r.purchase_allowed)purchaseState.append(node("small","hci-note","مفتاح المنتج مفعّل، لكن أحد شروط التشغيل العامة أو اتصال المورد غير جاهز حالياً."));
 const purchaseActions=node("div","hci-purchase-actions");
 const intakeButton=node("button","hci-intake-button",r.purchase_control_enabled?"إعادة فحص وتجهيز المنتج":"تفعيل الشراء تلقائياً");
 intakeButton.type="button";intakeButton.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();void quickIntakeProduct(r,intakeButton,body);});
 const disableButton=node("button","hci-disable-button","إيقاف الشراء");
 disableButton.type="button";disableButton.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();void disableProductPurchase(r,disableButton,purchaseState);});
 purchaseActions.append(intakeButton,disableButton);
 const intakeResult=node("div","hci-intake-result");intakeResult.hidden=true;
 body.append(grid,purchaseState,node("p","hci-note","تفعيل الشراء يفحص المنتج ويقرأ نوع التنفيذ وحقول HomsCard ويبني الربط والتكلفة تلقائياً. إذا لم يكن عقد الشحن مدعوماً، يبقى المنتج متوقفاً مع توضيح السبب. إيقاف الشراء يخفي المنتج ويحفظ ربطه وسجله دون حذف أو إلغاء طلبات قائمة."),purchaseActions,intakeResult);
 card.append(summary,body);return card;
}
async function disableProductPurchase(row,button,statusHost){
 const client=typeof sb!=="undefined"?sb:window.sb;
 if(!client?.functions){const status=$("hciCatalogStatus");if(status)status.textContent="جلسة المدير غير متاحة؛ لم يتغير وضع الشراء.";return;}
 button.disabled=true;button.textContent="جارٍ إيقاف الشراء…";
 const status=$("hciCatalogStatus");
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"set_product_purchase",product_id:String(row.product_id),enabled:false}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر إيقاف الشراء.");
  row.purchase_control_enabled=false;row.purchase_allowed=false;
  statusHost.replaceChildren(node("strong","hci-purchase-off","الشراء متوقف لهذا المنتج"));
  if(status)status.textContent="تم إيقاف شراء المنتج #"+String(row.product_id)+" وإخفاؤه من المتجر. بقي الربط والسجل محفوظين.";
  renderCatalogSnapshot();
 }catch(error){
  if(status)status.textContent="لم يكتمل إيقاف المنتج #"+String(row.product_id)+": "+(error?.message||"خطأ غير معروف");
 }finally{button.disabled=false;button.textContent="إيقاف الشراء";}
}
async function quickIntakeProduct(row,button,host){
 const client=typeof sb!=="undefined"?sb:window.sb;
 if(!client?.functions){const status=$("hciCatalogStatus");if(status)status.textContent="جلسة المدير غير متاحة؛ لم يبدأ الفحص.";return;}
 const resultBox=host.querySelector(".hci-intake-result");
 button.disabled=true;button.textContent="جارٍ الفحص والتجهيز…";
 const status=$("hciCatalogStatus");if(status)status.textContent="فحص المنتج #"+String(row.product_id)+" ثم تجهيز ربط محلي آمن إذا نجحت الشروط…";
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"quick_intake",product_id:String(row.product_id)}});
  if(error||!data?.success||!data.result)throw Error(data?.error||error?.message||"تعذر إكمال الفحص السريع.");
  const r=data.result;resultBox.replaceChildren();
  const head=node("strong",r.status==="ready_for_manual_approval"?"hci-intake-ready":"hci-intake-review",r.status_label||"نتيجة الفحص");
  resultBox.append(head,node("p","hci-note","التصنيف: "+String(r.classification?.label||"غير محسوم")+" · الثقة: "+String(r.classification?.confidence||"غير محددة")));
  const list=node("ul","hci-intake-checks");
  (r.checks||[]).forEach(check=>{const item=node("li",check.ok?"is-ok":"is-blocked",(check.ok?"✓ ":"• ")+String(check.message||check.key));list.append(item);});
  resultBox.append(list);
  if(r.page_reused)resultBox.append(node("small","hci-note","تم استخدام فحص صفحة محفوظ سابقاً؛ لم نكرر طلب المورد."));
  if(r.blockers?.length)resultBox.append(node("p","hci-note","المطلوب فقط: "+r.blockers.join(" · ")));
  const checks=Array.isArray(r.checks)?r.checks:[];
  const requiredCheckKeys=["catalog_freshness","available","supplier_price","classification","product_page","page_availability","input_contract","delivery_method"];
  const checksReady=requiredCheckKeys.every(key=>checks.some(check=>check.key===key))&&checks.every(check=>check.key==="mapping"||check.ok);
  if(checksReady){
   const statusLine=node("p","hci-note","نجح فحص المورد والتوفر والتكلفة. لم يتم الربط أو التفعيل بعد؛ راجع نتيجة الفحص ثم أكّد اعتماد هذا المنتج بنفسك.");
   resultBox.append(statusLine);
   const runButton=node("button","hci-intake-button","اعتماد وربط هذا المنتج");
   runButton.type="button";
   runButton.addEventListener("click",()=>{void prepareManualLink(row,"",runButton,resultBox,status);});
   resultBox.append(runButton);
  }else{
   resultBox.append(node("p","hci-note","لم يجتز المنتج كل شروط المورد؛ لن نفعّله ولن نفتح شراءه. أصلح الملاحظة الظاهرة ثم أعد اختياره."));
  }
  resultBox.append(node("p","hci-note","حماية ثابتة: الاختيار لا ينشئ طلباً ولا يرسل شحناً ولا يخصم رصيداً؛ يجهّز المنتج للبيع فقط. الطلب والخصم لا يحدثان إلا عندما يشتري الزبون فعلياً."));
  resultBox.hidden=false;
  if(status)status.textContent=r.status_label+" للمنتج #"+String(row.product_id)+" · "+(resultBox.querySelector(".hci-draft-created")?"تم تجهيز المسودة والربط للمراجعة.":"تم حفظ نتيجة الفحص.");
 }catch(error){
  resultBox.append(node("p","hci-note","تعذر إكمال العملية: "+(error?.message||"خطأ غير معروف")+". لم يتم تفعيل شراء أو شحن."));
  resultBox.hidden=false;if(status)status.textContent="توقفت العملية للمنتج #"+String(row.product_id)+"؛ لا يوجد اعتماد تلقائي.";
 }finally{button.disabled=false;button.textContent="إعادة الفحص والتجهيز بضغطة واحدة";}
}
async function renderStorefrontPlacementPicker(productCode,resultBox){
 const manager=window.BaranStorefrontManager;
 const section=node("section","hci-section"),title=node("b","","مكان ظهور المنتج في المتجر");
 section.append(title,node("p","hci-note","اختر القسم الرئيسي أو الفرعي الذي ستظهر فيه بطاقة المنتج. هذا الاختيار لا يغيّر تصنيف المورد ولا حالة الشراء."));
 const select=document.createElement("select");select.className="hci-input";select.append(new Option("اختر مكان العرض",""));
 const save=node("button","hci-intake-button","إضافة البطاقة إلى المتجر");save.type="button";save.disabled=true;
 const manage=node("button","hci-intake-button","إنشاء أو تنظيم الأقسام");manage.type="button";
 const status=node("p","hci-note","");
 manage.addEventListener("click",()=>window.showAdminPanel?.("storefront-manager"));
 select.addEventListener("change",()=>{save.disabled=!select.value;});
 section.append(select,save,manage,status);resultBox.append(section);
 if(!manager?.getCategories||!manager?.placeProduct){status.textContent="افتح مدير أقسام المتجر لتحديد مكان العرض.";return;}
 try{
  const categories=await manager.getCategories(),parents=categories.filter(c=>!c.parent_id&&c.is_active);
  parents.forEach(parent=>{
   const children=categories.filter(c=>c.parent_id===parent.id&&c.is_active);
   if(!children.length)select.append(new Option(parent.name,parent.id));
   else{const group=document.createElement("optgroup");group.label=parent.name;group.append(new Option("منتجات القسم الرئيسي",parent.id));children.forEach(child=>group.append(new Option(child.name,child.id)));select.append(group);}
  });
  if(!parents.length)status.textContent="أنشئ قسماً رئيسياً أولاً، ثم اختره هنا.";
  save.addEventListener("click",async()=>{
   save.disabled=true;manage.disabled=true;status.textContent="جارٍ حفظ مكان البطاقة…";
   try{await manager.placeProduct(productCode,select.value);status.textContent="✓ تمت إضافة البطاقة إلى "+(select.selectedOptions[0]?.textContent||"القسم")+"، وسيظهر القسم في المتجر.";save.textContent="تمت الإضافة";}
   catch(error){status.textContent=error?.message||"تعذر حفظ مكان العرض.";save.disabled=false;}
   finally{manage.disabled=false;}
  });
 }catch(error){status.textContent=error?.message||"تعذر تحميل أقسام المتجر. افتح مدير الأقسام وحاول التحديث.";}
}
async function prepareManualLink(row,localCategory,button,resultBox,status){
 const allowed=new Set(["game","app","wallet","telecom"]);
 if(localCategory&&!allowed.has(localCategory)){if(status)status.textContent="تصنيف داخلي غير صالح؛ لم يتم إنشاء أي سجل.";return;}
 const client=typeof sb!=="undefined"?sb:window.sb;
 button.disabled=true;button.textContent="جارٍ إنشاء مسودة وربطها…";
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"prepare_link",product_id:String(row.product_id),...(localCategory?{local_category:localCategory}:{})}});
  if(error||!data?.success||!data.result)throw Error(data?.error||error?.message||"تعذر تجهيز الربط.");
  const linked=data.result;
  if(linked.status==="selected_ready"){
   row.purchase_control_enabled=true;row.purchase_allowed=linked.purchase_ready_by_controls===true;
   const state=resultBox.parentElement?.querySelector(".hci-purchase-state");
   if(state){state.replaceChildren(node("strong","hci-purchase-on","الشراء مفعّل لهذا المنتج"));if(!row.purchase_allowed)state.append(node("small","hci-note","مفتاح المنتج مفعّل، لكن أحد شروط التشغيل العامة أو اتصال المورد غير جاهز حالياً."));}
   const actionButton=resultBox.parentElement?.querySelector(".hci-intake-button");if(actionButton)actionButton.textContent="إعادة فحص وتجهيز المنتج";
   const ready=node("section","hci-draft-created");
   ready.append(node("strong","","✓ تم ربط المنتج واعتماده كمنتج محدد للشراء"));
   ready.append(node("p","hci-note","التصنيف: "+String(linked.local_product?.category||localCategory||"—")+" · المنتج: "+String(linked.local_product?.name||row.product_name)+" · الرمز المحلي: "+String(linked.local_product?.product_code||"HOMSCARD_"+row.product_id)+" · SKU المورد: "+String(row.product_id)));
   ready.append(node("p","hci-note","السعر المحسوب: "+String(linked.pricing?.sale_price_usd||"—")+" USD · هامش الربح: "+String(linked.pricing?.markup_percent??"—")+"% · السعر بالليرة الجديدة: "+String(linked.pricing?.sale_price_syp||"—")));
   ready.append(node("p","hci-note",linked.purchase_ready_by_controls
    ?"تم اعتماد SKU هذا فقط، ومفاتيح المتجر والمورد العامة مفتوحة حالياً. يعاد فحص توفر المورد والتكلفة عند كل طلب."
    :"تم اعتماد SKU هذا فقط؛ أحد مفاتيح المتجر أو المورد العامة متوقف حالياً، لذلك لن يمر الطلب حتى يُفتح المفتاح المطلوب."));
   resultBox.append(ready);
   await renderStorefrontPlacementPicker(String(linked.local_product?.product_code||"HOMSCARD_"+row.product_id),resultBox);
  }else if(linked.status==="draft_created"){
   const draft=node("section","hci-draft-created");
   draft.append(node("strong","","تم إنشاء مسودة وربطها بالمورد؛ السعر يحتاج اعتماداً"));
   draft.append(node("p","hci-note","السعر المقترح بالليرة الجديدة: "+String(linked.pricing?.sale_price_syp||"—")+" · تكلفة المورد بالدولار: "+String(linked.pricing?.supplier_cost_usd||"—")+" · هامش الاقتراح: "+String(linked.pricing?.markup_percent??"—")+"%"));
   draft.append(node("p","hci-note","سعر السوق المستخدم للاقتراح: "+String(linked.pricing?.live_market_rate_old ? Number(linked.pricing.live_market_rate_old/100).toFixed(2) : "—")+" ل.س جديدة لكل دولار."));
   draft.append(node("p","hci-note","هذا اقتراح أولي فقط؛ المنتج غير مفعّل ولا يظهر للزبائن. يلزم اعتماد سعر البيع بالليرة من الإدارة قبل فتح الشراء."));
   resultBox.append(draft);
  }else if(linked.status==="already_linked")resultBox.append(node("p","hci-note","هذا المنتج مرتبط مسبقاً؛ لم ننشئ نسخة مكررة."));
  else resultBox.append(node("p","hci-note",linked.status_label||"الربط السابق يحتاج مراجعة."));
  resultBox.append(node("p","hci-note","حماية ثابتة: لا طلب، لا شحن، ولا خصم رصيد أثناء التجهيز."));
  if(status)status.textContent=linked.status_label||"انتهى تجهيز المسودة.";
 }catch(error){
  resultBox.append(node("p","hci-note","تعذر إنشاء المسودة: "+(error?.message||"خطأ غير معروف")+". لم يتم تفعيل شراء أو شحن."));
  if(status)status.textContent="توقف الربط بأمان للمنتج #"+String(row.product_id)+".";
 }finally{button.disabled=false;button.textContent="إعادة الفحص وتجهيز المنتج";}
}
function renderCatalogSnapshot(){
 const box=$("hciCatalogResults");if(!box)return;box.replaceChildren();
 const meta=$("hciCatalogCount");if(meta)meta.textContent="الكتالوج الكامل: "+catalogTotal+" منتجاً · المعروض بهذه الصفحة: "+catalogRows.length;
 const scopeButton=$("hciScopeCatalog");if(scopeButton)scopeButton.textContent="الكتالوج الكامل · "+catalogTotal;
 catalogRows.forEach(r=>box.appendChild(catalogCard(r)));
 if(!catalogRows.length)box.appendChild(node("div","hci-empty","لا توجد منتجات تطابق البحث أو الفلاتر."));
 const nav=node("div","hci-nav"),prev=node("button","","السابق"),next=node("button","","التالي");
 prev.type=next.type="button";prev.disabled=catalogOffset===0;next.disabled=catalogOffset+catalogRows.length>=catalogTotal;
 prev.onclick=()=>{catalogOffset=Math.max(0,catalogOffset-30);void loadCatalogSnapshot();};
 next.onclick=()=>{catalogOffset+=30;void loadCatalogSnapshot();};
 nav.append(prev,node("span","","عرض "+(catalogTotal?catalogOffset+1:0)+"–"+Math.min(catalogOffset+catalogRows.length,catalogTotal)+" من "+catalogTotal),next);box.append(nav);
}
async function loadCatalogSnapshot(reset=false){
 if(catalogBusy)return;
 const client=typeof sb!=="undefined"?sb:window.sb,box=$("hciCatalogResults");
 if(!client?.functions){if(box)box.textContent="جلسة المدير غير متاحة.";return;}
 if(reset)catalogOffset=0;
 catalogBusy=true;
 const status=$("hciCatalogStatus");if(status)status.textContent="جارٍ تحميل صفحة من الكتالوج الكامل المحفوظ…";
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-connector",{body:{action:"catalog_snapshot",offset:catalogOffset,limit:30,search:$("hciCatalogSearch")?.value||"",category:$("hciCatalogCategory")?.value||"",availability:$("hciCatalogAvailability")?.value||""}});
  if(error||!data?.success||!Array.isArray(data.data))throw Error(data?.error||error?.message||"تعذرت قراءة الكتالوج الكامل.");
  catalogRows=data.data;catalogTotal=Number(data.count||0);
  const category=$("hciCatalogCategory"),selected=category?.value||"";
  if(category&&Array.isArray(data.categories)){category.replaceChildren();const all=node("option","","كل التصنيفات");all.value="";category.append(all);data.categories.forEach(value=>{const o=node("option","",value);o.value=value;category.append(o);});category.value=selected;}
  if(status)status.textContent="الكتالوج الكامل من آخر مزامنة ناجحة. لكل SKU حالة شراء مستقلة وأزرار تفعيل وإيقاف؛ تفاصيل التدقيق منفصلة عن إدارة الشراء.";
  renderCatalogSnapshot();
 }catch(error){if(status)status.textContent="تعذر تحميل الكتالوج: "+(error?.message||"خطأ غير معروف");if(box)box.replaceChildren(node("p","hci-status","تعذر تحميل بيانات الكتالوج."));}
 finally{catalogBusy=false;}
}
function setProductScope(scope){
 productScope=scope==="catalog"?"catalog":"detail";
 const full=productScope==="catalog";
 const deepRefresh=$("hciSmartRun");if(deepRefresh)deepRefresh.hidden=full;
 ["hciDetailControls","hciCount","hciResults"].forEach(id=>{const el=$(id);if(el)el.hidden=full;});
 ["hciCatalogControls","hciCatalogCount","hciCatalogStatus","hciCatalogResults"].forEach(id=>{const el=$(id);if(el)el.hidden=!full;});
 const fullButton=$("hciScopeCatalog"),detailButton=$("hciScopeDetail");
 if(fullButton)fullButton.setAttribute("aria-pressed",String(full));
 if(detailButton)detailButton.setAttribute("aria-pressed",String(!full));
 if(full)void loadCatalogSnapshot();else filter();
}
function setView(view){
 activeView=view;
 const root=$(ROOT);if(!root)return;
 root.querySelectorAll(".hci-tab").forEach(tab=>tab.setAttribute("aria-selected",String(tab.dataset.view===view)));
 root.querySelectorAll(".hci-view").forEach(panel=>panel.hidden=panel.dataset.panel!==view);
 if(view==="review"){if($("hciRisk"))$("hciRisk").value="";filter();}
 else if(view==="prices"){if($("hciRisk"))$("hciRisk").value="";filter();}
 else if(view==="products"){if($("hciRisk"))$("hciRisk").value="";filter();}
 if(view==="supplier-prices")void loadSupplierPriceMonitor();
 if(view==="supplier-account")void loadSupplierAccountMonitor();
 if(view==="products"&&productScope==="catalog")void loadCatalogSnapshot();
}
function readinessReport(){
 const report=document.getElementById("baranCatalogReadinessReport");
 if(report){report.scrollIntoView({behavior:"smooth",block:"start"});const button=document.getElementById("baranCatalogReportButton");if(button)button.focus({preventScroll:true});}
 if(typeof window.baranLoadCatalogReadinessReport==="function")window.baranLoadCatalogReadinessReport();
 else {const status=document.getElementById("baranCatalogReportStatus");if(status)status.textContent="زر تقرير الجاهزية غير متاح في هذه النسخة. حدّث الصفحة أو راجع تحميل لوحة الإدارة.";}
}
function renderChangeLog(events,total,append=false){
 const box=$("hciChangeLog");if(!box)return;
 const incoming=Array.isArray(events)?events:[];
 changeLogRows=append?changeLogRows.concat(incoming):incoming;
 changeLogTotal=Number.isFinite(Number(total))?Number(total):changeLogRows.length;
 box.replaceChildren();
 box.appendChild(node("div","hci-view-title","🧾 سجل تغيّرات الكتالوج"));
 const controls=node("div","hci-log-controls");
 const search=document.createElement("input");search.type="search";search.maxLength=80;
 search.placeholder="ابحث باسم المنتج أو رقمه";search.value=changeLogSearch;
 search.setAttribute("aria-label","بحث في سجل تغيّرات الكتالوج");
 const type=document.createElement("select");type.setAttribute("aria-label","تصفية نوع التغيير");
 [["","كل أنواع التغييرات"],["product_added","منتج جديد"],["product_removed","منتج اختفى"],["product_returned","منتج عاد"],["supplier_price_changed","تغيّر سعر المورد"],["availability_changed","تغيّر التوفر"],["product_details_changed","تغيّرت تفاصيل المنتج"]]
  .forEach(([value,label])=>{const option=node("option","",label);option.value=value;type.appendChild(option);});
 type.value=changeLogType;
 const apply=node("button","","بحث وتصفية");apply.type="button";
 controls.append(search,type,apply);box.appendChild(controls);
 box.appendChild(node("p","hci-log-meta","المعروض: "+changeLogRows.length+" من "+changeLogTotal));
 const labels={product_added:"منتج جديد",product_removed:"منتج اختفى من الكتالوج",product_returned:"منتج عاد للظهور",supplier_price_changed:"تغيّر سعر المورد",availability_changed:"تغيّرت حالة التوفر",product_details_changed:"تغيّرت تفاصيل المنتج"};
 if(!changeLogRows.length)box.appendChild(node("p","hci-muted","لا توجد تغيّرات تطابق البحث الحالي."));
 changeLogRows.forEach(e=>{
  const card=node("article","hci-change-row");
  const head=node("div","hci-change-head");
  head.append(node("b","",labels[e.event_type]||"تغيير في المنتج"),node("small","",e.detected_at?new Date(e.detected_at).toLocaleString("ar"):"وقت غير محدد"));
  card.append(head,node("strong","","#"+String(e.product_id)+" · "+String(e.product_name||"منتج")));
  const old=e.old_value||{},next=e.new_value||{};
  let detail="";
  if(e.event_type==="supplier_price_changed")detail="سعر المورد: "+(old.price??"غير معروف")+" USD ← "+(next.price??"غير معروف")+" USD";
  else if(e.event_type==="availability_changed")detail="التوفر: "+(old.available===true?"متوفر":old.available===false?"غير متوفر":"غير محدد")+" ← "+(next.available===true?"متوفر":next.available===false?"غير متوفر":"غير محدد");
  else if(e.event_type==="product_added")detail="السعر: "+(next.price??"غير معروف")+" USD · التوفر: "+(next.available===true?"متوفر":next.available===false?"غير متوفر":"غير محدد");
  else if(e.event_type==="product_removed")detail="أزيل من قائمة المنتجات الموجودة حالياً؛ تم الاحتفاظ بسجل المنتج السابق.";
  else if(e.event_type==="product_returned")detail="عاد إلى الكتالوج بعد أن كان غائباً.";
  else detail="تم رصد تعديل في بيانات المنتج أو إعداداته.";
  card.appendChild(node("p","hci-muted",detail));
  if(Object.keys(old).length||Object.keys(next).length){
   const details=node("details","hci-change-details");details.appendChild(node("summary","","عرض القيم قبل وبعد"));
   details.appendChild(node("pre","",JSON.stringify({before:old,after:next},null,2)));card.appendChild(details);
  }
  box.appendChild(card);
 });
 const more=node("button","hci-log-more","تحميل التغييرات الأقدم");more.type="button";
 more.hidden=changeLogRows.length>=changeLogTotal||incoming.length===0;
 more.onclick=()=>void loadSyncStatus(true);
 box.appendChild(more);
 const runSearch=()=>{changeLogSearch=search.value.trim();changeLogType=type.value;void loadSyncStatus(false);};
 apply.onclick=runSearch;search.addEventListener("keydown",event=>{if(event.key==="Enter")runSearch();});
}
async function loadSyncStatus(appendEvents=false){
 const box=$("hciSyncStatus");if(!box)return;
 try{
  const client=typeof sb!=="undefined"?sb:window.sb;
  if(!client?.functions)throw Error("جلسة المدير غير متاحة.");
  const eventOffset=appendEvents?changeLogRows.length:0;
  const {data,error}=await client.functions.invoke("baran-homscard-catalog-sync",{body:{source:"admin",action:"status",search:changeLogSearch,event_type:changeLogType,offset:eventOffset,limit:30}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر قراءة حالة المزامنة.");
  renderChangeLog(data.events||[],data.events_count??(data.events||[]).length,appendEvents);
  const latest=data.latest;
  if(!latest){box.textContent="المزامنة الخادمية مهيأة كل 30 دقيقة؛ بانتظار أول تشغيل مؤكد.";const el=$("homscardConnectionStatus");if(el)el.textContent="بانتظار أول مزامنة";return;}
  const when=latest.completed_at||latest.started_at;
  const date=when?new Date(when).toLocaleString("ar"):"غير محدد";
  const set=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
  if(latest.status==="success"){
   const count=Number(data.present_count||0),added=Number(latest.added_count||0),changed=Number(latest.changed_count||0),removed=Number(latest.removed_count||0);
   box.textContent="المزامنة الخادمية: كل 30 دقيقة · آخر نجاح: "+date+" · إجمالي المنتجات: "+count+" · جديدة: "+added+" · تغيّرت: "+changed+" · اختفت: "+removed+".";
   set("homscardConnectionStatus","مزامنة الكتالوج ناجحة");
   set("homscardCatalogSyncedAt",date);
   set("homscardCatalogHealthSummary","الكتالوج الحي: "+count+" منتجاً محفوظاً · آخر دورة: "+(added+changed+removed)+" تغييراً (جديد/معدّل/مختفٍ).");
   set("homscardConnectionDetail","تم التحقق من اتصال الكتالوج عبر مزامنة خادمية ناجحة. بيانات الرصيد والخصم تحتاج فحص الحساب المباشر بشكل مستقل.");
  }else if(latest.status==="running"){
   box.textContent="المزامنة الخادمية تعمل الآن منذ "+date+" · المنتجات المحفوظة: "+Number(data.present_count||0)+".";
   set("homscardConnectionStatus","مزامنة الكتالوج قيد التنفيذ");
   set("homscardCatalogHealthSummary","النسخة المحفوظة حالياً: "+Number(data.present_count||0)+" منتجاً.");
  }else{
   box.textContent="آخر محاولة مزامنة فشلت بتاريخ "+date+"؛ النسخة السابقة محفوظة كما هي. لم تتغير أسعار البيع أو الأرصدة أو الطلبات.";
   set("homscardConnectionStatus","تعذر آخر تحديث · النسخة السابقة محفوظة");
   set("homscardConnectionDetail","فشل آخر تشغيل للمزامنة؛ راجع تفاصيل الحالة أعلاه. لم يتم تنفيذ أي شراء أو شحن.");
  }
 }catch(e){box.textContent="تعذر تحميل حالة المزامنة: "+(e?.message||"خطأ غير معروف");}
}
async function syncNow(){
 if(busy)return;
 const client=typeof sb!=="undefined"?sb:window.sb,button=$("hciSyncNow");
 if(!client?.functions){$("hciStatus").textContent="جلسة المدير غير متاحة؛ لم تبدأ المزامنة.";return;}
 busy=true;if(button)button.disabled=true;
 $("hciStatus").textContent="جارٍ جلب الكتالوج الحي ومقارنته بآخر نسخة محفوظة…";
 try{
  const {data,error}=await client.functions.invoke("baran-homscard-catalog-sync",{body:{source:"admin"}});
  if(error||!data?.success)throw Error(data?.error||error?.message||"فشلت المزامنة.");
  $("hciStatus").textContent="اكتملت المزامنة الحية: "+Number(data.product_count||0)+" منتجاً · جديد: "+Number(data.added||0)+" · تغيّر: "+Number(data.changed||0)+" · اختفى: "+Number(data.removed||0)+". لم يتم إنشاء طلب أو تنفيذ شراء أو شحن، ولم تتغير أسعار البيع أو الأرصدة.";
  await loadSyncStatus();
 }catch(e){$("hciStatus").textContent="تعذرت المزامنة: "+(e?.message||"خطأ غير معروف")+". احتفظنا بآخر نسخة محفوظة ولم ننفذ أي شراء أو شحن.";}
 finally{busy=false;if(button)button.disabled=false;}
}

function mount(){
 const panel=$(PANEL);if(!panel||$(ROOT))return;
 const root=node("section","");root.id=ROOT;
 const hero=node("header","hci-hero");
 hero.append(node("span","hci-eyebrow","✦ BARAN GAME · HOMSCARD INTELLIGENCE"));
 hero.append(node("div","hci-heading","مركز إدارة HomsCard الذكي"));
 hero.append(node("p","hci-intro","مركز HomsCard مقسّم بوضوح: المورد والاتصال، الكتالوج الكامل، تفعيل وإيقاف شراء كل منتج، التدقيق، وسجل التغيّرات. كل منتج له تحكم مستقل؛ التجهيز تلقائي ولا ينشئ طلباً ولا يخصم رصيداً أثناء الإعداد."));
 const meta=node("div","hci-hero-meta");
 ["مزامنة خادمية كل 30 دقيقة","تحكم مستقل لكل منتج","تجهيز تلقائي دون طلب أو خصم أثناء الإعداد"].forEach(x=>meta.append(node("span","hci-chip",x)));
 hero.append(meta);
 const wrap=node("div","hci-body-wrap");
 const actions=node("div","hci-actions");
 const smart=node("button","hci-primary","↻ تحديث التدقيق التفصيلي للـ17");
 smart.type="button";smart.id="hciSmartRun";smart.onclick=smartRun;
 const reload=node("button","","📂 قراءة آخر تدقيق محفوظ");reload.type="button";reload.id="hciReload";reload.onclick=load;
 const exp=node("button","","⬇️ تصدير تقرير HomsCard CSV");exp.type="button";exp.id="hciExport";exp.onclick=exportReport;
 const readiness=node("button","","📋 فحص جاهزية المنتجات الـ17");readiness.type="button";readiness.onclick=readinessReport;
 const sync=node("button","hci-sync","🔄 مزامنة الكتالوج الآن");sync.type="button";sync.id="hciSyncNow";sync.onclick=syncNow;
 const advanced=node("details","hci-advanced-actions");
 const advancedSummary=node("summary","","⚙️ أدوات الفحص والتقارير المتقدمة");
 advanced.append(advancedSummary);
 const advancedGrid=node("div","hci-advanced-grid");
 advancedGrid.append(reload,exp,readiness);
 advanced.append(advancedGrid);
 actions.append(sync);
 const status=node("div","hci-status","الاتصال والمزامنة الحية متاحان؛ تنفيذ الشراء والشحن متوقف مؤقتاً.");
 status.id="hciStatus";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const syncStatus=node("div","hci-status","جارٍ تحميل حالة المزامنة الخادمية…");syncStatus.id="hciSyncStatus";syncStatus.setAttribute("role","status");syncStatus.setAttribute("aria-live","polite");
 const statusGrid=node("div","hci-status-grid");statusGrid.append(status,syncStatus);
 const changeLog=node("section","hci-change-log");changeLog.id="hciChangeLog";
 const statsBox=node("div","hci-stats");statsBox.id="hciStats";
 const tabs=node("nav","hci-tabs");tabs.setAttribute("aria-label","أقسام مركز HomsCard");
 [["overview","نظرة عامة"],["products","المنتجات"],["log","سجل التغيّرات"],["supplier-prices","مراقب المورد"],["supplier-account","حساب المورد"],["review","تحتاج مراجعة"],["prices","فروقات الأسعار"]].forEach(([view,label])=>{const b=node("button","hci-tab",label);b.type="button";b.dataset.view=view;b.setAttribute("aria-selected",String(view==="overview"));b.onclick=()=>setView(view);tabs.append(b);});
 const overview=node("section","hci-view");overview.dataset.panel="overview";
 overview.append(node("div","hci-view-title","ملخص العمل"));
 const overviewGrid=node("div","hci-overview-grid");
 [["المورد والاتصال","حالة حساب HomsCard والاتصال والمزامنة في قسم مستقل."],["الكتالوج وإدارة الشراء","استعراض جميع منتجات المورد مع زر تفعيل وزر إيقاف لكل SKU."],["التجهيز التلقائي","قراءة نوع المنتج وحقول API وبناء الربط والتكلفة دون إدخال يدوي."],["التدقيق والسجل","عرض النواقص والأخطاء والتغييرات دون خلطها بأزرار الشراء."]].forEach(([title,desc])=>{const c=node("article","hci-overview-card");c.append(node("b","",title),node("span","",desc));overviewGrid.append(c);});
 overview.append(overviewGrid);
 const goProducts=node("button","hci-readiness-link","فتح الكتالوج الكامل وإدارة الشراء ←");goProducts.type="button";goProducts.onclick=()=>{setView("products");setProductScope("catalog");};overview.append(goProducts);
 const goReadiness=node("button","hci-readiness-link","فتح التدقيق التفصيلي للمنتجات الـ17 ←");goReadiness.type="button";goReadiness.onclick=()=>{setView("products");setProductScope("detail");readinessReport();};overview.append(goReadiness);
 const productsView=node("section","hci-view");productsView.dataset.panel="products";productsView.hidden=true;
 const reviewView=node("section","hci-view");reviewView.dataset.panel="review";reviewView.hidden=true;
 const pricesView=node("section","hci-view");pricesView.dataset.panel="prices";pricesView.hidden=true;
 const supplierPricesView=node("section","hci-view");supplierPricesView.dataset.panel="supplier-prices";supplierPricesView.hidden=true;
 const logView=node("section","hci-view");logView.dataset.panel="log";logView.hidden=true;
 logView.append(node("div","hci-view-title","🧾 سجل تغيّرات الكتالوج"));
 logView.append(changeLog);
 const supplierMonitor=node("section","hci-change-log");supplierMonitor.id="hciSupplierPriceMonitor";
 const supplierHeading=node("div","hci-view-title");supplierHeading.append(node("span","","مراقب أسعار المورد"),node("small","","تكلفة HomsCard فقط — دون تعديل أسعار البيع أو الصرف"));
 supplierPricesView.append(supplierHeading,supplierMonitor);
 const supplierAccountView=node("section","hci-view");supplierAccountView.dataset.panel="supplier-account";supplierAccountView.hidden=true;
 const supplierAccountHeading=node("div","hci-view-title");supplierAccountHeading.append(node("span","","مراقب حساب المورد"),node("small","","الرصيد والخصم وحالة الحساب — فحص مستقل"));
 const supplierAccountMonitor=node("section","hci-change-log");supplierAccountMonitor.id="hciSupplierAccountMonitor";
 supplierAccountView.append(supplierAccountHeading,supplierAccountMonitor);
 const makeTitle=(target,title,desc)=>{const h=node("div","hci-view-title");h.append(node("span","",title),node("small","",desc));target.append(h);};
 makeTitle(productsView,"كتالوج HomsCard وإدارة الشراء","كل منتجات المورد · تحكم مستقل بالتفعيل والإيقاف · التدقيق التفصيلي قسم منفصل");
 productsView.append(smart);
 makeTitle(reviewView,"قائمة المراجعة","المشكلات والنواقص التي تتطلب تدقيقاً");
 makeTitle(pricesView,"مقارنة الأسعار","الفروق المحسوبة بين صفحة المورد وAPI");
 const controls=node("div","hci-controls");
 const search=node("input");search.id="hciSearch";search.type="search";search.placeholder="ابحث باسم المنتج أو ID أو حقل API";
 const cat=node("select");cat.id="hciCategory";
 const typ=node("select");typ.id="hciType";[["","كل الأنواع"],["كمية متغيرة","كمية متغيرة"],["كمية متغيرة ناقصة الحدود","quantity بحدود ناقصة"],["باقة ثابتة","باقات ثابتة مؤكدة"],["باقة","نوع package"],["غير محسوم","نوع غير محسوم"]].forEach(([v,l])=>{const o=node("option","",l);o.value=v;typ.append(o);});
 const av=node("select");av.id="hciAvailability";[["","كل حالات التوفر"],["yes","متوفر"],["no","غير متوفر"],["unknown","غير محدد"]].forEach(([v,l])=>{const o=node("option","",l);o.value=v;av.append(o);});
 const risk=node("select");risk.id="hciRisk";[["","كل مستويات المراجعة"],["critical","مشاكل أساسية"],["review","تحتاج مراجعة"],["ok","لا توجد إشارات خطر"]].forEach(([v,l])=>{const o=node("option","",l);o.value=v;risk.append(o);});
 const scopeSwitch=node("div","hci-log-controls");
 const scopeCatalog=node("button","","الكتالوج الكامل · 729");scopeCatalog.type="button";scopeCatalog.id="hciScopeCatalog";scopeCatalog.onclick=()=>setProductScope("catalog");
 const scopeDetail=node("button","","التدقيق التفصيلي · 17");scopeDetail.type="button";scopeDetail.id="hciScopeDetail";scopeDetail.onclick=()=>setProductScope("detail");
 scopeSwitch.append(scopeCatalog,scopeDetail);productsView.append(scopeSwitch);
 controls.id="hciDetailControls";controls.append(search,cat,typ,av,risk);
 productsView.append(controls);
 const count=node("div","hci-count");count.id="hciCount";
 const results=node("div","hci-results");results.id="hciResults";
 productsView.append(count,results);
 const catalogControls=node("div","hci-controls");catalogControls.id="hciCatalogControls";catalogControls.hidden=true;
 const catalogSearch=node("input");catalogSearch.id="hciCatalogSearch";catalogSearch.type="search";catalogSearch.placeholder="ابحث باسم المنتج أو رقمه";
 const catalogCategory=node("select");catalogCategory.id="hciCatalogCategory";
 const catalogAvailability=node("select");catalogAvailability.id="hciCatalogAvailability";[["","كل حالات التوفر"],["yes","متوفر"],["no","غير متوفر"],["unknown","غير محدد"]].forEach(([v,l])=>{const o=node("option","",l);o.value=v;catalogAvailability.append(o);});
 const catalogApply=node("button","","بحث وتصفية");catalogApply.type="button";catalogApply.onclick=()=>void loadCatalogSnapshot(true);
 catalogControls.append(catalogSearch,catalogCategory,catalogAvailability,catalogApply);productsView.append(catalogControls);
 const catalogCountLabel=node("div","hci-count");catalogCountLabel.id="hciCatalogCount";catalogCountLabel.hidden=true;productsView.append(catalogCountLabel);
 const catalogStatus=node("p","hci-muted","الكتالوج الكامل منفصل عن التدقيق التفصيلي.");catalogStatus.id="hciCatalogStatus";catalogStatus.hidden=true;productsView.append(catalogStatus);
 const catalogResults=node("div","hci-results");catalogResults.id="hciCatalogResults";catalogResults.hidden=true;productsView.append(catalogResults);
 catalogSearch.addEventListener("keydown",event=>{if(event.key==="Enter")void loadCatalogSnapshot(true);});
 catalogCategory.onchange=()=>void loadCatalogSnapshot(true);catalogAvailability.onchange=()=>void loadCatalogSnapshot(true);
 const reviewCount=node("div","hci-count");reviewCount.id="hciReviewCount";
 const reviewResults=node("div","hci-results");reviewResults.id="hciReviewResults";reviewView.append(reviewCount,reviewResults);
 const priceCount=node("div","hci-count");priceCount.id="hciPriceCount";
 const priceResults=node("div","hci-results");priceResults.id="hciPriceResults";pricesView.append(priceCount,priceResults);
 search.oninput=filter;cat.onchange=filter;typ.onchange=filter;av.onchange=filter;risk.onchange=filter;
 const report=$("baranCatalogReadinessReport");
 // The intelligence workspace must be a sibling of the provider panel, never its child.
 // Otherwise appending the provider panel inside the workspace creates a DOM hierarchy cycle.
 const host=panel.parentElement;
 if(!host) return;
 host.insertBefore(root,panel);
 // Keep the live agreed-games API audit in the visible workspace, not inside the collapsed legacy tools.
 let liveAudit=null;
 const liveAuditButton=$("opsHomsLiveGamesAuditButton");
 const liveAuditStatus=$("opsHomsLiveGamesAuditStatus");
 const liveAuditResults=$("opsHomsLiveGamesAuditResults");
 if(liveAuditButton&&liveAuditStatus&&liveAuditResults){
  liveAudit=node("section","hci-live-games-audit");
  liveAudit.setAttribute("aria-label","فحص مباشر للألعاب المتفق عليها من HomsCard API");
  liveAudit.style.cssText="margin:14px 0;padding:16px;border:1px solid #8b6bb0;border-radius:16px;background:linear-gradient(145deg,rgba(65,38,91,.38),rgba(16,13,24,.94));";
  const liveTitle=node("h3","hci-live-games-title","🎮 فحص مباشر للألعاب المتفق عليها");
  liveTitle.style.cssText="margin:0 0 6px;font-size:17px;color:#f0e5ff";
  const liveIntro=node("p","hci-live-games-intro","اقرأ أحدث بيانات الألعاب مباشرة من HomsCard API، دون حفظ نتائج أو تفعيل منتجات أو إنشاء طلبات أو خصم أرصدة.");
  liveIntro.style.cssText="margin:0 0 12px;color:#c8b7d8;font-size:13px;line-height:1.7";
  liveAuditButton.classList.add("hci-live-games-button");
  liveAuditButton.classList.add("full");
  liveAuditButton.style.cssText="width:100%;min-height:48px;white-space:normal";
  liveAuditStatus.style.cssText="margin-top:10px";
  liveAuditResults.style.cssText="display:grid;gap:10px;margin-top:10px";
  liveAudit.append(liveTitle,liveIntro,liveAuditButton,liveAuditStatus,liveAuditResults);
 }
 const legacy=node("details","hci-legacy-tools");
 const legacySummary=node("summary","","🔌 إعدادات الاتصال والكتالوج المباشر");
 legacy.append(legacySummary);
 const auditStats=node("details","hci-audit-stats");
 auditStats.append(node("summary","","📊 تفاصيل إحصائية موسّعة"),statsBox);
 advanced.append(auditStats);
 wrap.append(actions,advanced,statusGrid,tabs,overview,productsView,logView,reviewView,pricesView,supplierPricesView,supplierAccountView);
 setProductScope("catalog");
 if(report){report.classList.add("hci-readiness-report");advanced.append(report);}
 if(liveAudit)wrap.append(liveAudit);
 legacy.append(panel);
 advanced.append(legacy);
 root.append(hero,wrap);
 styles();
 setProductScope("catalog");
 void loadSyncStatus();
}
// The HomsCard intelligence workspace belongs to the hidden admin subpanel.
const providerPanel=$(PANEL);
const adminSection=providerPanel?.closest('[data-admin-panel="homscard"]');
function mountWhenAdminSectionVisible(){
 if(!providerPanel||!adminSection||adminSection.classList.contains("hidden"))return;
 mount();
}
if(adminSection){
 const adminSectionObserver=new MutationObserver(mountWhenAdminSectionVisible);
 adminSectionObserver.observe(adminSection,{attributes:true,attributeFilter:["class"]});
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mountWhenAdminSectionVisible,{once:true});
 else mountWhenAdminSectionVisible();
}
window.BaranHomsCardIntelligence={reload:load,syncNow,loadSyncStatus};
})();