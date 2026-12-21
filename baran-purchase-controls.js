(()=> {
  "use strict";
  const CLIENT=()=>window.baranSupabaseClient||window.sb;
  const labels={
    "store:checkout":["الشراء العام","القفل الرئيسي لكل عمليات الشراء"],
    "supplier:homscard":["بوابة شراء HomsCard","مفتاح الشراء العام للمورد، مستقل عن حالة تنفيذ API"],
    "game:freefire":["Free Fire","تشغيل أو إيقاف اللعبة"],
    "game:pubg":["PUBG Mobile","يبقى مستقلاً عن فري فاير"],
    "game:jawaker":["Jawaker","يبقى مستقلاً عن فري فاير"],
    "product:95":["110 جوهرة","SKU 95"],
    "product:96":["210 جوهرة","SKU 96"],
    "product:92":["583 جوهرة","SKU 92"],
    "product:93":["1188 جوهرة","SKU 93"],
    "product:94":["2420 جوهرة","SKU 94"]
  };
  let ready=false,loading=false,executionEnabled=false,integrationEnabled=false,executionStateKnown=false;
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function mount(){
    if(ready)return;
    const admin=document.getElementById("admin"),hub=document.getElementById("adminHub");
    if(!admin||!hub)return;
    ready=true;
    const group=node("section","admin-hub-group");
    group.dataset.adminGroup="";
    const head=node("div","admin-hub-group-title");
    const number=node("span","","07");
    const copy=node("div");copy.append(node("strong","","التحكم بالشراء والشحن"),node("small","","تشغيل مستقل لكل لعبة ومورد وباقة"));
    head.append(number,copy,node("em","","PURCHASE CONTROL"));
    const grid=node("div","admin-hub-grid");
    const card=node("button","admin-hub-card");
    card.type="button";card.dataset.adminSearch="الشراء الشحن تفعيل تعطيل فري فاير المورد الباقات";
    card.append(node("span","admin-hub-icon","🎛️"),node("strong","","مفاتيح تشغيل المتجر"),node("small","","تحكم مستقل مع سجل تدقيق وحماية افتراضية مغلقة"),node("span","admin-hub-open","فتح مركز التحكم ←"));
    card.addEventListener("click",()=>window.showAdminPanel?.("purchase-controls"));
    grid.append(card);group.append(head,grid);hub.append(group);
    const panel=node("section","admin-subpanel hidden");
    panel.dataset.adminPanel="purchase-controls";panel.hidden=true;panel.style.display="none";
    const panelHead=node("div","admin-subpanel-head");
    const back=node("button","secondary admin-back","← رجوع للأقسام");back.type="button";back.addEventListener("click",()=>window.closeAdminPanel?.());
    panelHead.append(back,node("h2","","مركز التحكم بالشراء والشحن"));
    const intro=node("div","deposit-card");
    intro.append(node("strong","","كل مفتاح مستقل عن الثاني"),node("p","small","التشغيل لا يتم إلا بعد اجتياز الفحوصات. إيقاف مفتاح واحد لا يغيّر بقية الأقسام."));
    const executionCard=node("div","deposit-card");
    executionCard.append(node("strong","","تنفيذ HomsCard العام"));
    executionCard.append(node("p","small","هذا مفتاح التنفيذ الفني لكل منتجات HomsCard. إيقافه يمنع الشحن عبر المورد كله، لكنه لا يغيّر مفاتيح المتجر أو الألعاب أو المنتجات."));
    const executionStatus=node("p","small");executionStatus.id="baranHomscardExecutionStatus";executionStatus.setAttribute("role","status");
    const executionButton=node("button","secondary","جاري قراءة حالة التنفيذ…");executionButton.type="button";executionButton.id="baranHomscardExecutionToggle";executionButton.disabled=true;
    executionButton.addEventListener("click",setExecution);
    executionCard.append(executionStatus,executionButton);
    const status=node("p","small");status.id="baranPurchaseControlsStatus";status.setAttribute("role","status");
    const list=node("div","baran-purchase-control-list");list.id="baranPurchaseControlsList";
    const refresh=node("button","secondary","تحديث الحالة");refresh.type="button";refresh.addEventListener("click",load);
    panel.append(panelHead,intro,executionCard,status,refresh,list);
    admin.append(panel);
    const style=node("style");
    style.textContent=".baran-purchase-control-list{display:grid;gap:10px;margin-top:14px}.baran-purchase-control-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px;border:1px solid #554064;border-radius:13px;background:#19131f}.baran-purchase-control-row strong{display:block;color:#f0e5f7}.baran-purchase-control-row small{display:block;color:#b9a9c9;margin-top:4px}.baran-purchase-control-row button{min-width:94px}.baran-purchase-control-row button:disabled,#baranHomscardExecutionToggle:disabled{opacity:.55;cursor:not-allowed}#baranHomscardExecutionToggle{margin-top:8px;min-width:180px}.baran-purchase-control-row button[aria-pressed=true]{background:#684b80;color:#fff}.baran-purchase-control-row button[aria-pressed=false]{background:#332a39;color:#ddd;border:1px solid #554064}";
    document.head.append(style);
    const original=window.showAdminPanel;
    if(typeof original==="function"&&!original.__purchaseWrapped){
      const wrapped=function(id,...args){
        if(id==="purchase-controls")load();
        return original.call(this,id,...args);
      };
      wrapped.__purchaseWrapped=true;window.showAdminPanel=wrapped;
    }
  }
  async function invoke(body){
    const client=CLIENT();
    if(!client?.functions)throw Error("جلسة الإدارة غير جاهزة.");
    const {data,error}=await client.functions.invoke("baran-purchase-controls",{body});
    if(error||!data?.success)throw Error(data?.error||error?.message||"تعذر الاتصال بمركز التحكم.");
    return data;
  }
  function draw(controls){
    const list=document.getElementById("baranPurchaseControlsList");if(!list)return;
    list.replaceChildren();
    const groups=[["store","التحكم العام"],["supplier","الموردون"],["game","الألعاب"],["product","المنتجات المحددة من المورد"]];
    for(const [scope,title] of groups){
      const heading=node("h3","",title);list.append(heading);
      for(const c of controls.filter(x=>x.scope===scope)){
        const key=scope+":"+c.scope_key,[label,desc]=labels[key]||[scope==="product"?"منتج محدد · SKU "+c.scope_key:c.scope_key,c.note||""];
        const row=node("div","baran-purchase-control-row");
        const copy=node("div");copy.append(node("strong","",label),node("small","",desc));
        const button=node("button","",c.enabled?"مفعّل":"متوقف");
        button.type="button";button.setAttribute("aria-pressed",String(c.enabled));
        button.addEventListener("click",async()=>{
          const next=!c.enabled;
          const reason=c.scope==="product"
            ? (next?"تفعيل شراء SKU ":"إيقاف شراء SKU ")+c.scope_key+" من لوحة التحكم"
            : window.prompt(next?"اكتب سبب التفعيل (5 أحرف على الأقل):":"اكتب سبب الإيقاف (5 أحرف على الأقل):");
          if(reason===null)return;
          if(typeof reason!=="string"||reason.trim().length<5){window.alert("اكتب سبباً واضحاً قبل الحفظ.");return;}
          button.disabled=true;
          try{await invoke({action:"set",scope:c.scope,scope_key:c.scope_key,enabled:next,reason:reason.trim()});await load();}
          catch(e){window.alert(e.message||"تعذر تغيير المفتاح.");button.disabled=false;}
        });
        row.append(copy,button);list.append(row);
      }
    }
  }
  function renderExecution(data){
    const status=document.getElementById("baranHomscardExecutionStatus");
    const button=document.getElementById("baranHomscardExecutionToggle");
    if(!status||!button)return;
    executionStateKnown=data?.success===true&&data?.available===true&&typeof data?.integration_enabled==="boolean"&&typeof data?.execution_enabled==="boolean"&&typeof data?.connection_status==="string";
    if(!executionStateKnown){
      executionEnabled=false;integrationEnabled=false;
      status.textContent="حالة تنفيذ HomsCard غير متاحة؛ الزر مقفول حتى نجاح القراءة.";
      button.textContent="حالة التنفيذ غير متاحة";
      button.disabled=true;
      button.removeAttribute("aria-pressed");
      return;
    }
    executionEnabled=data.execution_enabled===true;
    integrationEnabled=data.integration_enabled===true;
    const connection=data.connection_status||"غير معروف";
    status.textContent="التكامل: "+(integrationEnabled?"مفعّل":"غير مفعّل")+" · اتصال المورد: "+connection+" · تنفيذ API: "+(executionEnabled?"مفعّل":"متوقف");
    button.textContent=executionEnabled?"إيقاف تنفيذ HomsCard":"تفعيل تنفيذ HomsCard";
    button.setAttribute("aria-pressed",String(executionEnabled));
    button.disabled=!executionEnabled&&(!integrationEnabled||connection!=="ready");
  }
  async function setExecution(){
    if(!executionStateKnown)return;
    const next=!executionEnabled;
    const reason=window.prompt(next
      ?"اكتب سبب تفعيل تنفيذ HomsCard العام (5 أحرف على الأقل):"
      :"اكتب سبب إيقاف تنفيذ HomsCard العام (5 أحرف على الأقل):");
    if(reason===null)return;
    if(typeof reason!=="string"||reason.trim().length<5){window.alert("اكتب سبباً واضحاً قبل الحفظ.");return;}
    const button=document.getElementById("baranHomscardExecutionToggle");
    if(button)button.disabled=true;
    try{await invoke({action:"set_execution",enabled:next,reason:reason.trim()});await load();}
    catch(e){window.alert(e.message||"تعذر تغيير تنفيذ HomsCard.");if(button)button.disabled=false;}
  }
  async function load(){
    if(loading)return;loading=true;
    const status=document.getElementById("baranPurchaseControlsStatus");
    if(status)status.textContent="جاري قراءة حالة مفاتيح التحكم…";
    try{
      const [controlsResult,executionResult]=await Promise.allSettled([
        invoke({action:"snapshot"}),
        invoke({action:"execution_snapshot"})
      ]);
      const messages=[];
      if(controlsResult.status==="fulfilled"){
        const data=controlsResult.value;
        draw(Array.isArray(data.controls)?data.controls:[]);
      }else{
        draw([]);
        messages.push("تعذر قراءة مفاتيح الشراء المستقلة.");
      }
      if(executionResult.status==="fulfilled"){
        renderExecution(executionResult.value);
      }else{
        renderExecution({success:false,available:false});
        messages.push("تعذر قراءة حالة تنفيذ HomsCard؛ زر التنفيذ مقفول.");
      }
      if(status)status.textContent=messages.length?messages.join(" "):"تم تحديث الحالة. مفاتيح الألعاب والمنتجات مستقلة عن تنفيذ المورد العام.";
    }
    catch(e){
      executionStateKnown=false;
      renderExecution({success:false,available:false});
      if(status)status.textContent=e.message||"تعذر تحميل حالة مفاتيح التحكم.";
    }
    finally{loading=false;}
  }
  function start(){mount();}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
  window.BaranPurchaseControls={refresh:load};
})();
