(()=> {
 "use strict";
 const client=()=>window.baranSupabaseClient||(typeof sb!=="undefined"?sb:window.sb);
 const $=id=>document.getElementById(id);
 const node=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
 let state={categories:[],products:[],loading:false};
 async function rpc(action,payload={}){
  const sb=client();if(!sb?.rpc)throw Error("جلسة الإدارة غير جاهزة.");
  const {data,error}=await sb.rpc("baran_admin_storefront_manager",{p_action:action,p_payload:payload});
  if(error)throw error;return data||{};
 }
 function categoryLabel(id){
  const c=state.categories.find(x=>x.id===id);if(!c)return "غير محدد";
  const parent=state.categories.find(x=>x.id===c.parent_id);
  return parent?parent.name+" ← "+c.name:c.name;
 }
 function fillCategorySelect(select,value=""){
  select.replaceChildren(new Option("اختر مكان ظهور المنتج",""));
  const parents=state.categories.filter(c=>!c.parent_id&&c.is_active);
  parents.forEach(parent=>{
   const group=document.createElement("optgroup");group.label=parent.name;
   const children=state.categories.filter(c=>c.parent_id===parent.id&&c.is_active);
   if(!children.length){const option=new Option(parent.name,parent.id);group.append(option);}
   else{
    group.append(new Option("منتجات القسم الرئيسي",parent.id));
    children.forEach(child=>group.append(new Option(child.name,child.id)));
   }
   select.append(group);
  });
  if(value)select.value=value;
 }
 function draw(){
  const categoriesBox=$("baranStorefrontCategoryList"),productsBox=$("baranStorefrontProductList");
  if(categoriesBox){
   categoriesBox.replaceChildren();
   const parents=state.categories.filter(c=>!c.parent_id);
   if(!parents.length)categoriesBox.append(node("p","baran-storefront-muted","لم تنشئ أقساماً بعد."));
   parents.forEach(parent=>{
    const row=node("div","baran-storefront-category-row");
    row.append(node("strong","",parent.name),node("small","",parent.is_active?"رئيسي · نشط":"رئيسي · متوقف"));
    const children=state.categories.filter(c=>c.parent_id===parent.id);
    if(children.length)row.append(node("small","",children.map(c=>c.name+(c.is_active?"":" (متوقف)")).join(" · ")));
    categoriesBox.append(row);
   });
  }
  if(productsBox){
   productsBox.replaceChildren();
   if(!state.products.length){productsBox.append(node("p","baran-storefront-muted","لا توجد منتجات HomsCard معتمدة محلياً بعد. اختر منتجاً من مركز فحص الكتالوج وجهّز ربطه أولاً."));return;}
   state.products.forEach(p=>{
    const card=node("article","baran-storefront-product");
    const info=node("div","");info.append(node("strong","",p.name||p.product_code),node("small","", "SKU "+(p.supplier_sku||"—")+" · "+p.product_code));
    info.append(node("small","", "تصنيف المورد الأصلي: "+(p.supplier_category||"غير محدد")));
    info.append(node("small","", "التصنيف الداخلي: "+(p.local_category||"غير محدد")+" · طريقة الربط: "+(p.catalog_group||"—")));
    const select=document.createElement("select");fillCategorySelect(select,p.category_id||"");
    const save=node("button","baran-storefront-save","حفظ مكان العرض");save.type="button";
    const status=node("small","baran-storefront-muted",p.category_id?"مكان العرض: "+categoryLabel(p.category_id):"غير مضاف إلى واجهة المتجر");
    save.addEventListener("click",async()=>{
     save.disabled=true;
     try{
      await rpc("place_product",{product_code:p.product_code,category_id:select.value||null,is_visible:true});
      status.textContent=select.value?"تم حفظ مكان العرض: "+categoryLabel(select.value):"تمت إزالة البطاقة من واجهة المتجر";
      await load();
     }catch(e){status.textContent=e.message||"تعذر حفظ مكان العرض";save.disabled=false;}
    });
    card.append(info,select,save,status);productsBox.append(card);
   });
  }
 }
 async function load(){
  if(state.loading)return;state.loading=true;
  const status=$("baranStorefrontManagerStatus");if(status)status.textContent="جاري تحميل الأقسام والمنتجات…";
  try{
   const data=await rpc("list");state.categories=Array.isArray(data.categories)?data.categories:[];state.products=Array.isArray(data.products)?data.products:[];
   const parent=$("baranStorefrontParent");
   if(parent){parent.replaceChildren(new Option("قسم رئيسي جديد",""));state.categories.filter(c=>!c.parent_id&&c.is_active).forEach(c=>parent.append(new Option("قسم فرعي ضمن: "+c.name,c.id)));}
   draw();window.BaranStorefrontCatalog?.refresh?.();if(status)status.textContent="تم التحميل: "+state.categories.filter(c=>c.is_active).length+" قسم نشط · "+state.products.length+" منتج HomsCard معتمد. مكان العرض مستقل عن حالة الشراء.";
  }catch(e){if(status)status.textContent=e.message||"تعذر تحميل مدير أقسام المتجر.";}
  finally{state.loading=false;}
 }
 function mount(){
  const admin=$("admin"),hub=$("adminHub");if(!admin||!hub||$("baranStorefrontManagerPanel"))return;
  const group=node("section","admin-hub-group");group.dataset.adminGroup="";
  const head=node("div","admin-hub-group-title");head.append(node("span","","08"));
  const copy=node("div","");copy.append(node("strong","","تنظيم أقسام المتجر"),node("small","","تحديد مكان ظهور كل منتج وإنشاء أقسام رئيسية وفرعية"));
  head.append(copy,node("em","","STOREFRONT"));const grid=node("div","admin-hub-grid");
  const card=node("button","admin-hub-card");card.type="button";card.dataset.adminSearch="أقسام المتجر تصنيف عرض المنتجات HomsCard";
  card.append(node("span","admin-hub-icon","🗂️"),node("strong","","مدير أقسام المتجر"),node("small","","توزيع المنتجات على أقسام تختارها أنت"),node("span","admin-hub-open","فتح مدير الأقسام ←"));
  card.addEventListener("click",()=>window.showAdminPanel?.("storefront-manager"));grid.append(card);group.append(head,grid);hub.append(group);
  const panel=node("section","admin-subpanel hidden");panel.id="baranStorefrontManagerPanel";panel.dataset.adminPanel="storefront-manager";panel.hidden=true;panel.style.display="none";
  const panelHead=node("div","admin-subpanel-head"),back=node("button","secondary admin-back","← رجوع للأقسام");back.type="button";back.onclick=()=>window.closeAdminPanel?.();
  panelHead.append(back,node("h2","","مدير أقسام المتجر"));
  const intro=node("div","deposit-card");intro.append(node("strong","","تصنيف العرض منفصل عن المورد والشراء"),node("p","small","لا نغيّر تصنيف HomsCard أو نوع المنتج أو حقول الشحن أو الأسعار أو مفاتيح الشراء عند نقل البطاقة بين الأقسام."));
  const status=node("p","baran-storefront-status","");status.id="baranStorefrontManagerStatus";
  const create=node("section","baran-storefront-create"),createTitle=node("h3","","إنشاء قسم جديد");
  const name=document.createElement("input");name.id="baranStorefrontCategoryName";name.placeholder="اسم القسم الرئيسي أو الفرعي";
  const parent=document.createElement("select");parent.id="baranStorefrontParent";parent.append(new Option("قسم رئيسي جديد",""));
  const createBtn=node("button","","إضافة القسم");createBtn.type="button";
  createBtn.onclick=async()=>{
   const value=name.value.trim();if(value.length<2){status.textContent="اكتب اسماً من حرفين على الأقل.";return;}
   createBtn.disabled=true;
   try{await rpc("save_category",{name:value,parent_id:parent.value||null});name.value="";await load();}
   catch(e){status.textContent=e.message||"تعذر إنشاء القسم.";}
   finally{createBtn.disabled=false;}
  };
  create.append(createTitle,name,parent,createBtn);
  const cats=node("section","baran-storefront-block"),catTitle=node("h3","","الأقسام الحالية"),catList=node("div","baran-storefront-category-list");catList.id="baranStorefrontCategoryList";cats.append(catTitle,catList);
  const products=node("section","baran-storefront-block"),productsTitle=node("h3","","المنتجات المعتمدة ومكان ظهورها"),productsList=node("div","baran-storefront-product-list");productsList.id="baranStorefrontProductList";products.append(productsTitle,productsList);
  const refresh=node("button","secondary","تحديث البيانات");refresh.type="button";refresh.onclick=load;
  panel.append(panelHead,intro,status,create,cats,products,refresh);admin.append(panel);
  const style=node("style","");
  style.textContent=".baran-storefront-create,.baran-storefront-block{display:grid;gap:10px;margin:14px 0;padding:14px;border:1px solid #554064;border-radius:15px;background:#17111f}.baran-storefront-create input,.baran-storefront-create select,.baran-storefront-product select{width:100%;min-height:42px;padding:9px;border-radius:10px;background:#21182b;color:#fff;border:1px solid #665078}.baran-storefront-category-list,.baran-storefront-product-list{display:grid;gap:9px}.baran-storefront-category-row,.baran-storefront-product{display:grid;gap:8px;padding:12px;border:1px solid #493958;border-radius:12px;background:#1d1626}.baran-storefront-category-row small,.baran-storefront-product small,.baran-storefront-muted{display:block;color:#b9a9c9;font-size:12px}.baran-storefront-save{min-height:40px;border:0;border-radius:10px;background:#684b80;color:#fff;font-weight:700}.baran-storefront-status{color:#d8c8ff;line-height:1.7}";
  document.head.append(style);
  const original=window.showAdminPanel;
  if(typeof original==="function"&&!original.__storefrontManagerWrapped){
   const wrapped=function(id,...args){if(id==="storefront-manager")load();return original.call(this,id,...args);};
   wrapped.__storefrontManagerWrapped=true;window.showAdminPanel=wrapped;
  }
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
 async function getCategories(){const data=await rpc("list");return Array.isArray(data.categories)?data.categories:[];}
 async function placeProduct(productCode,categoryId){
  const result=await rpc("place_product",{product_code:productCode,category_id:categoryId||null,is_visible:true});
  await load();return result;
 }
 window.BaranStorefrontManager={refresh:load,getCategories,placeProduct};
})();
