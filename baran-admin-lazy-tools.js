/* BARAN admin-only helpers: loaded after HTML parsing; no commerce or fulfillment logic. */
/* مساعدين متخصصين داخل أقسام الإدارة — قراءة وتحليل فقط */
window.baranIsOwnerSession = function(){ return !!currentUser && currentUser.id === BARAN_OWNER_ID; };
const BARAN_SECTION_ASSISTANTS={
  overview:{title:"مساعد الإحصائيات",icon:"📊",scope:"أنت متخصص قسم الرئيسية والإحصائيات. حلّل مؤشرات المتجر والأداء والتنبيهات والاتجاهات، وميّز الأرقام المؤكدة عن الاستنتاجات."},
  "financial-support":{title:"مساعد التذاكر المالية",icon:"🧾",scope:"أنت متخصص مراجعة التذاكر المالية. صنّف الحالات واشرح المخاطر وما يجب على المدير التحقق منه يدوياً. ممنوع اعتماد حوالة أو تعديل رصيد أو اقتراح اعتبار رسالة الزبون إثبات دفع."},
  users:{title:"مساعد المستخدمين",icon:"👥",scope:"أنت متخصص حسابات المستخدمين. حلّل مشاكل التسجيل والدخول والحسابات والولاء بشكل يحمي الخصوصية. لا تطلب كلمات مرور أو رموز تحقق ولا تكشف بيانات شخصية."},
  orders:{title:"مساعد الطلبات",icon:"📦",scope:"أنت متخصص متابعة الطلبات. راجع الحالات المعلقة والمتأخرة والفاشلة والتنفيذ وتكاليف الموردين، واشرح سبباً مرجحاً وخطوات تشخيص آمنة. لا تغيّر حالة طلب ولا تعد بموعد غير مثبت."},
  suppliers:{title:"مساعد الموردين والمنتجات",icon:"🤝",scope:"أنت متخصص الموردين والمنتجات. حلّل الربط والأسعار والتكاليف والتوفر ومشاكل API وهوامش الربح، وقدّم توصيات فقط ولا تعدّل مورداً أو سعراً."},
  loyalty:{title:"مساعد نقاط الولاء",icon:"🎁",scope:"أنت متخصص تحليل برنامج الولاء. راجع النقاط والاتجاهات واكتشف الحالات غير المعتادة واقترح مراجعة، ولا تضف أو تخصم نقاطاً."},
  security:{title:"مساعد الأمان",icon:"🛡️",scope:"أنت متخصص الأمان وسجل التدقيق. حلّل الأحداث والتنبيهات ومحاولات الدخول والأنشطة غير المعتادة، واذكر الدليل ومستوى الخطورة وخطوات التحقق. لا تغيّر صلاحيات أو إعدادات أمان."},
  recovery:{title:"مساعد استعادة الحسابات",icon:"🔐",scope:"أنت متخصص إجراءات استعادة الحساب. ساعد المدير على فهم سجل التحقق والنواقص، ولا تتجاوز التحقق من الملكية ولا تكشف أسرار الحساب."},
  support:{title:"مساعد الدعم الفني",icon:"🎧",scope:"أنت متخصص الدعم الفني. صنّف التذاكر واقترح خطوات حل وردوداً مسودة فقط. لا ترسل الردود ولا تغيّر حالة التذكرة من هذه الواجهة."},
  finance:{title:"المحلل المالي",icon:"💰",scope:"أنت محلل مالي للقراءة فقط. حلّل المبيعات والتكاليف والمصاريف وصافي الربح وافصل USD عن SYP. لا تعدّل أرصدة أو دفعات أو قيوداً مالية ولا تنفذ أي إجراء مالي."}
};
const baranSectionAssistantHistory={};
function ensureBaranSectionAssistant(sectionId){
  const config=BARAN_SECTION_ASSISTANTS[sectionId];
  const panel=document.querySelector('[data-admin-panel="'+sectionId+'"]');
  if(!config||!panel)return;
  const existing=panel.querySelector(".baran-section-assistant");
  if(existing){panel.appendChild(existing);return;}
  const card=document.createElement("section");
  card.className="baran-section-assistant";
  card.style.cssText="margin:18px 0;padding:15px;background:linear-gradient(145deg,#21182c,#100d15);border:1px solid #8b6ba8;border-radius:15px";
  const heading=document.createElement("h3");
  heading.textContent=config.icon+" "+config.title;
  heading.style.cssText="margin:0 0 6px;color:#d7c4e8";
  const intro=document.createElement("p");
  intro.className="small";
  intro.textContent="مساعد متخصص بهذا القسم، يقرأ بيانات المتجر ويحللها ويقترح الخطوات. لا ينفذ تغييرات أو عمليات حساسة.";
  const messages=document.createElement("div");
  messages.className="baran-section-assistant-messages";
  messages.style.cssText="height:190px;overflow-y:auto;padding:10px;margin:10px 0;background:#100b16;border:1px solid #40334b;border-radius:11px;display:flex;flex-direction:column;gap:8px";
  const greeting=document.createElement("div");
  greeting.className="ai-chat-message bot";
  greeting.textContent="أهلاً! أنا "+config.title+"، جاهز أساعدك بتحليل هذا القسم.";
  messages.appendChild(greeting);
  const form=document.createElement("form");
  form.className="ai-assistant-form";
  const input=document.createElement("input");
  input.type="text";input.maxLength=500;input.autocomplete="off";
  input.placeholder="اكتب سؤالك عن هذا القسم...";
  input.setAttribute("aria-label","سؤال "+config.title);
  const send=document.createElement("button");
  send.type="submit";send.textContent="اسأل";
  form.append(input,send);
  const status=document.createElement("div");
  status.className="ops-muted";
  status.style.marginTop="8px";
  status.textContent="🔒 قراءة وتحليل فقط — العمليات الحساسة تبقى بيدك.";
  form.addEventListener("submit",event=>{
    event.preventDefault();
    sendBaranSectionAssistant(sectionId,input,messages,status,send);
  });
  card.append(heading,intro,messages,form,status);
  panel.appendChild(card);
}
function appendBaranSectionMessage(container,role,value){
  const bubble=document.createElement("div");
  bubble.className="ai-chat-message "+(role==="user"?"user":"bot");
  bubble.textContent=String(value||"");
  container.appendChild(bubble);
  container.scrollTop=container.scrollHeight;
}
async function sendBaranSectionAssistant(sectionId,input,messages,status,sendButton){
  const config=BARAN_SECTION_ASSISTANTS[sectionId];
  const question=String(input.value||"").trim();
  if(!config||!question)return;
  input.value="";
  input.disabled=true;sendButton.disabled=true;
  appendBaranSectionMessage(messages,"user",question);
  const history=baranSectionAssistantHistory[sectionId]||(baranSectionAssistantHistory[sectionId]=[]);
  history.push({role:"user",content:"[القسم الحالي: "+config.title+"] "+config.scope+"\nطلب المدير: "+question});
  status.textContent="جاري تحليل بيانات القسم...";
  const pending=document.createElement("div");
  pending.className="ai-chat-message bot";pending.textContent="لحظة، عم راجع البيانات...";
  messages.appendChild(pending);messages.scrollTop=messages.scrollHeight;
  try{
    const {data:{session},error:sessionError}=await sb.auth.getSession();
    if(sessionError||!session?.access_token)throw new Error("انتهت جلسة الدخول. سجّل الدخول مجدداً.");
    const response=await fetch(SUPABASE_URL+"/functions/v1/baran-admin-assistant",{
      method:"POST",
      headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+session.access_token},
      body:JSON.stringify({messages:history.slice(-10)})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||typeof result.reply!=="string")throw new Error(result.error||"تعذر الحصول على رد المساعد.");
    pending.textContent=result.reply;
    history.push({role:"assistant",content:result.reply.slice(0,1200)});
    if(history.length>10)history.splice(0,history.length-10);
    status.textContent="تم تحديث التحليل: "+new Date().toLocaleTimeString("ar");
  }catch(error){
    pending.textContent="تعذر التحليل: "+(error.message||"خطأ غير معروف");
    pending.classList.add("error");
    history.pop();
    status.textContent="لم يكتمل الطلب. يمكنك المحاولة مجدداً.";
  }finally{
    input.disabled=false;sendButton.disabled=false;input.focus();
    messages.scrollTop=messages.scrollHeight;
  }
}

async function callBaranStaffPortal(action,payload={}){
  const {data,error}=await sb.functions.invoke("baran-staff-portal",{
    body:{action,...payload}
  });
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  return data?.result;
}
function staffEscapeHtml(value){
  return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
async function loadBaranStaffList(){
  const box=document.getElementById("staffCurrentList");
  if(!box)return;
  if(!currentUser||currentUser.id!==BARAN_OWNER_ID){box.textContent="غير مصرح.";return;}
  box.textContent="جاري تحميل قائمة المشرفين...";
  try{
    const rowsResult=await callBaranStaffPortal("staff_list");
    const rows=Array.isArray(rowsResult)?rowsResult:[];
    if(!rows.length){box.textContent="لا يوجد مشرفون مسجلون حالياً.";return;}
    box.innerHTML=rows.map(row=>{
      const email=staffEscapeHtml(row.email);
      const active=!!row.is_active;
      return '<div class="ops-item"><strong>'+email+'</strong><p class="small">الدور: '+staffEscapeHtml(row.role||"moderator")+' — الحالة: '+(active?"مفعّل":"موقوف")+'</p>'+(active?'<button type="button" class="secondary" data-staff-email="'+email+'" data-staff-enabled="false">إلغاء صلاحية المشرف</button>':'')+'</div>';
    }).join("");
    box.querySelectorAll("button[data-staff-email]").forEach(button=>{
      button.addEventListener("click",()=>setBaranModerator(button.dataset.staffEmail,button.dataset.staffEnabled==="true"));
    });
  }catch(error){
    box.textContent="تعذر تحميل قائمة المشرفين: "+(error.message||"خطأ غير معروف");
  }
}
async function findBaranStaffUser(){
  const input=document.getElementById("staffEmailInput");
  const result=document.getElementById("staffFindResult");
  const button=document.getElementById("staffFindButton");
  if(!input||!result||!button)return;
  if(!currentUser||currentUser.id!==BARAN_OWNER_ID){result.textContent="غير مصرح.";return;}
  const email=input.value.trim();
  if(!email){result.textContent="اكتب البريد الإلكتروني أولاً.";return;}
  button.disabled=true;result.textContent="جاري البحث...";
  try{
    const data=await callBaranStaffPortal("staff_find_user",{email});
    if(!data||!data.found){result.textContent="لم يتم العثور على حساب بهذا البريد. يجب أن يكون الحساب مسجلاً مسبقاً.";return;}
    if(data.is_owner){result.textContent="هذا بريد حساب المالك، ولا يمكن تحويله إلى مشرف.";return;}
    const safeEmail=staffEscapeHtml(data.email);
    result.innerHTML='<div class="ops-item"><strong>تم العثور على الحساب</strong><p dir="ltr">'+safeEmail+'</p><p class="small">'+(data.already_moderator?"هذا الحساب مشرف مفعّل حالياً.":"الحساب غير مفعّل كمشرف.")+'</p>'+(data.already_moderator?'':'<button type="button" class="full" data-staff-email="'+safeEmail+'" data-staff-enabled="true">تفعيل صلاحية المشرفة</button>')+'</div>';
    result.querySelector("button[data-staff-email]")?.addEventListener("click",event=>{
      const target=event.currentTarget;
      setBaranModerator(target.dataset.staffEmail,target.dataset.staffEnabled==="true");
    });
  }catch(error){result.textContent="تعذر البحث: "+(error.message||"خطأ غير معروف");}
  finally{button.disabled=false;}
}
async function setBaranModerator(email,enabled){
  if(!currentUser||currentUser.id!==BARAN_OWNER_ID){alert("هذا الإجراء للمالك فقط.");return;}
  if(enabled){
    const portalReady=await sb.functions.invoke("baran-staff-portal",{body:{action:"dashboard"}});
    if(portalReady.error||!portalReady.data||portalReady.data.role!=="owner"){
      alert("تعذر التحقق من جاهزية بوابة المشرفة. لم يتم منح أي صلاحية.");
      return;
    }
  }
  const action=enabled?"تفعيل صلاحية المشرف المحدودة لهذا الحساب":"إلغاء صلاحية المشرف عن هذا الحساب";
  if(!confirm("تأكيد "+action+"؟\n"+email+"\n\nلن تُمنح صلاحيات مالية."))return;
  const result=document.getElementById("staffFindResult");
  if(result)result.textContent="جاري تنفيذ التغيير...";
  try{
    await callBaranStaffPortal("staff_set_moderator",{email,enabled});
    if(result)result.textContent=enabled?"تم تفعيل دور المشرف في قاعدة البيانات.":"تم إلغاء دور المشرف في قاعدة البيانات.";
    await loadBaranStaffList();
  }catch(error){
    if(result)result.textContent="لم يتم تغيير الصلاحية: "+(error.message||"خطأ غير معروف");
  }
}

function buildAdminSectionNav(panel,id){
  if(!panel)return;
  panel.querySelectorAll(":scope > .admin-workspace-index").forEach(node=>node.remove());
  panel.querySelectorAll(".admin-workspace-heading").forEach(node=>node.classList.remove("admin-workspace-heading"));
  panel.querySelectorAll("[data-admin-workspace-anchor]").forEach(node=>{if(node.dataset.adminWorkspaceGeneratedId==="true")node.removeAttribute("id");node.removeAttribute("data-admin-workspace-anchor");node.removeAttribute("data-admin-workspace-generated-id");node.removeAttribute("tabindex");});
  // التبويبات الموجودة في الدعم والأمان هي طريقة التنقل الأساسية لهذين القسمين.
  if(panel.querySelector(":scope .support-tabs,:scope .security-tabs"))return;
  // اعرض عناوين المهام الرئيسية فقط؛ عناوين h3 داخل البطاقات ليست أقسام تنقّل مستقلة.
  const headings=[...panel.querySelectorAll("h2")].filter(heading=>{
    if(heading.closest(".admin-subpanel")!==panel)return false;
    if(heading.closest(".admin-subpanel-head,.baran-section-assistant,.admin-workspace-index,.announcement-panel"))return false;
    if(heading.closest(".hidden,[hidden]"))return false;
    const label=(heading.textContent||"").replace(/\s+/g," ").trim();
    return label.length>2;
  });
  const seen=new Set();
  const stops=headings.filter(heading=>{
    const label=(heading.textContent||"").replace(/\s+/g," ").trim();
    const key=label.toLocaleLowerCase("ar");
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
  if(stops.length<2)return;
  const nav=document.createElement("nav");
  nav.className="admin-workspace-index";
  nav.setAttribute("aria-label","التنقل بين مهام هذا القسم");
  const intro=document.createElement("div");
  intro.className="admin-workspace-index-intro";
  const title=document.createElement("strong");title.textContent="خريطة القسم";
  const note=document.createElement("span");note.textContent="انتقل مباشرة إلى المهمة التي تريدها";
  intro.append(title,note);
  const links=document.createElement("div");links.className="admin-workspace-index-links";
  stops.forEach((heading,index)=>{
    const anchor=heading.id||("admin-workspace-"+id+"-"+(index+1));
    if(!heading.id){heading.id=anchor;heading.dataset.adminWorkspaceGeneratedId="true";}
    heading.tabIndex=-1;heading.dataset.adminWorkspaceAnchor="true";
    heading.classList.add("admin-workspace-heading");
    const link=document.createElement("button");
    link.type="button";link.className="admin-workspace-index-link";
    link.textContent=String(index+1).padStart(2,"0")+" · "+(heading.textContent||"").replace(/\s+/g," ").trim();
    link.addEventListener("click",()=>{
      heading.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});
      heading.focus({preventScroll:true});
    });
    links.appendChild(link);
  });
  const count=document.createElement("span");count.className="admin-workspace-index-count";count.textContent=stops.length+" محطات";
  nav.append(intro,links,count);
  const head=panel.querySelector(":scope > .admin-subpanel-head");
  if(head)head.insertAdjacentElement("afterend",nav);else panel.insertBefore(nav,panel.firstChild);
}
function filterAdminHub(query){
  const root=document.getElementById("adminHub");if(!root)return;
  const q=String(query||"").trim().toLocaleLowerCase("ar");
  const cards=[...root.querySelectorAll(".admin-hub-card")];let shown=0;
  cards.forEach(card=>{const hay=(card.innerText+" "+(card.dataset.adminSearch||"")).toLocaleLowerCase("ar");const match=!q||hay.includes(q);card.classList.toggle("admin-search-hidden",!match);if(match&&!card.classList.contains("hidden"))shown++;});
  root.querySelectorAll("[data-admin-group]").forEach(group=>{const visible=[...group.querySelectorAll(".admin-hub-card")].some(card=>!card.classList.contains("admin-search-hidden")&&!card.classList.contains("hidden"));group.classList.toggle("admin-search-hidden",!visible);});
  const status=document.getElementById("adminHubSearchStatus"),empty=document.getElementById("adminHubNoResults");
  if(status)status.textContent=q?(shown+" قسم متاح لبحثك. اختر النتيجة المناسبة للمتابعة."):"اختر مجالاً للبدء أو اكتب اسم القسم للوصول إليه مباشرة.";
  if(empty)empty.classList.toggle("hidden",!q||shown>0);
}
function clearAdminHubSearch(){const input=document.getElementById("adminHubSearch");if(input)input.value="";filterAdminHub("");if(input)input.focus();}
async function showAdminPanel(id){
  if(id==="loyalty"){alert("تم إيقاف إدارة النقاط والقسائم القديمة. BARAN CLUB الجديد قيد التطوير.");return Promise.resolve();}
  if(id==="user-directory")id="users";
  let deferredSectionModules=null;
  if(typeof window.loadBaranAdminSectionModules==="function"){
    if(id==="homscard"){
      // أظهر مساحة HomsCard أولاً؛ تحميل أدواتها الثقيلة يجري بعد ظهور اللوحة.
      deferredSectionModules=window.loadBaranAdminSectionModules(id);
    }else{
      const ready=await window.loadBaranAdminSectionModules(id);
      if(!ready)throw new Error("تعذر تحميل وحدات هذا القسم. حدّث الصفحة وحاول مجدداً.");
    }
  }
  if(id==="baro-finance"){const admin=document.getElementById("admin");if(!admin||!currentUser)return Promise.resolve();const hub=document.getElementById("adminHub");if(hub)hub.classList.add("hidden");admin.querySelectorAll(".admin-subpanel").forEach(panel=>{const active=panel.dataset.adminPanel==="baro-finance";panel.classList.toggle("hidden",!active);panel.hidden=!active;panel.style.setProperty("display",active?"block":"none","important");});window.scrollTo({top:0,behavior:"smooth"});if(typeof window.loadBaroFinanceWorkspace==="function")return window.loadBaroFinanceWorkspace();const mount=document.getElementById("baroFinanceStandaloneMount");if(mount)mount.innerHTML='<div class="deposit-card" role="alert">تعذر تحميل ملف مالية BARO. حدّث الصفحة، وإذا استمرت المشكلة أرسل لنا هذه الرسالة.</div>';return Promise.resolve();}
  if(id==="baro"||id==="baro-orders"){const admin=document.getElementById("admin");if(!admin||!currentUser)return Promise.resolve();const hub=document.getElementById("adminHub");if(hub)hub.classList.add("hidden");admin.querySelectorAll(".admin-subpanel").forEach(panel=>{const active=panel.dataset.adminPanel===id;panel.classList.toggle("hidden",!active);panel.hidden=!active;panel.style.setProperty("display",active?"block":"none","important");});window.scrollTo({top:0,behavior:"smooth"});return typeof loadBaroAdmin==="function"?Promise.resolve(loadBaroAdmin()):Promise.resolve();}
  const admin=document.getElementById("admin");
  if(!admin||!currentUser)return Promise.resolve();
  if((id==="wallet-finance"||id==="staff-management"||id==="shamcash-control")&&currentUser.id!=="7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"){alert("هذا القسم مخصص للمالك فقط.");return Promise.resolve();}
  const hub=document.getElementById("adminHub");
  if(hub)hub.classList.add("hidden");
  admin.querySelectorAll(".admin-subpanel").forEach(panel=>{const active=panel.dataset.adminPanel===id;panel.classList.toggle("hidden",!active);panel.hidden=!active;panel.style.setProperty("display",active?"block":"none","important");});
  if(id==="homscard"){
    const homsPanel=admin.querySelector('.admin-subpanel[data-admin-panel="homscard"]');
    const providerCard=document.getElementById("homscardProviderPanel");
    if(homsPanel){homsPanel.hidden=false;homsPanel.classList.remove("hidden");homsPanel.style.removeProperty("display");}
    if(providerCard){providerCard.hidden=false;providerCard.removeAttribute("hidden");providerCard.classList.remove("hidden");providerCard.style.setProperty("display","block","important");providerCard.style.setProperty("visibility","visible","important");providerCard.style.setProperty("opacity","1","important");}
    window.scrollTo({top:0,behavior:"auto"});
    if(deferredSectionModules){
      let loading=document.getElementById("homscardModuleLoadStatus");
      if(!loading){
        loading=document.createElement("div");
        loading.id="homscardModuleLoadStatus";
        loading.className="deposit-card";
        loading.setAttribute("role","status");
        loading.setAttribute("aria-live","polite");
        loading.style.cssText="margin:12px 0;padding:12px;border:1px solid #8b6ba8;border-radius:12px";
        loading.textContent="جاري تجهيز أدوات حمص كارد...";
        const host=document.getElementById("homscardHubSection")||homsPanel;
        host.prepend(loading);
      }
      const ready=await deferredSectionModules;
      if(!ready){
        loading.setAttribute("role","alert");
        loading.textContent="ظهرت لوحة حمص كارد، لكن تعذّر تحميل بعض الأدوات. حدّث الصفحة وحاول مجدداً.";
        return Promise.resolve();
      }
      loading.remove();
    }
  }
  buildAdminSectionNav(admin.querySelector('.admin-subpanel[data-admin-panel="'+id+'"]'),id);
  if(BARAN_SECTION_ASSISTANTS[id])ensureBaranSectionAssistant(id);
  let panelLoad=Promise.resolve();
  if(id==="overview"||id==="financial-support"||id==="users"||id==="user-directory"||id==="customer-experience"||id==="orders"||id==="suppliers"||id==="loyalty"||id==="baran-club"||id==="security"||id==="recovery"||id==="support"||id==="finance"||id==="shamcash-control"){
    if(typeof loadAdminPanel==="function")panelLoad=loadAdminPanel(id==="overview"?"overview":id==="security"?"deposits":(id==="users"||id==="user-directory")?"customers":id==="orders"?"orders":id==="finance"?"finance":id==="shamcash-control"?"shamcash-control":(id==="support"||id==="financial-support")?"support":id==="recovery"?"recovery":id==="suppliers"?"suppliers":id==="loyalty"?"loyalty":id==="baran-club"?"baran-club-controls":id==="customer-experience"?"customer-experience":"all");
  }
  if(id==="guest-support"&&typeof window.loadBaranGuestSupportAdmin==="function")panelLoad=Promise.resolve(window.loadBaranGuestSupportAdmin());
  if(id==="visitor-analytics"&&typeof window.loadBaranVisitorAnalytics==="function")panelLoad=Promise.resolve(window.loadBaranVisitorAnalytics());
  if(id==="promotions"&&typeof loadBaranPromotionsManager==="function")panelLoad=loadBaranPromotionsManager();
  if(id==="staff-management")loadBaranStaffList();
  if(id==="wallet-finance"){
    if(typeof loadWalletExchangeSettings==="function")loadWalletExchangeSettings();
    if(typeof loadWalletExchangeHistory==="function")loadWalletExchangeHistory();
    if(typeof loadOwnerFundingHistory==="function")loadOwnerFundingHistory();
  }
  window.scrollTo({top:0,behavior:"smooth"});
  return panelLoad.then(result=>{
    if(id==="ai-inspector"){
      const activePanel=admin.querySelector('.admin-subpanel[data-admin-panel="ai-inspector"]');
      const mount=activePanel?.querySelector("#baranLiveInspectorMount");
      if(mount&&typeof window.mountBaranLiveInspector==="function")window.mountBaranLiveInspector(mount);
    }
    if(BARAN_SECTION_ASSISTANTS[id]){
      ensureBaranSectionAssistant(id);
      const activePanel=admin.querySelector('.admin-subpanel[data-admin-panel="'+id+'"]');
      if(activePanel){
        // اجمع مساعدي هذا القسم في النهاية بعد اكتمال تحميل محتواه الديناميكي.
        [".baran-section-assistant","#baranAdminAssistant","#supplierManagerAi"].forEach(selector=>{
          const assistant=activePanel.querySelector(selector);
          if(assistant)activePanel.appendChild(assistant);
        });
        // أعد بناء فهرس القسم بعد اكتمال التحميل حتى يشمل عناوين المهام التي رُسمت ديناميكياً.
        buildAdminSectionNav(activePanel,id);
      }
    }
    return result;
  });
}
function closeAdminPanel(){
  const admin=document.getElementById("admin");
  if(!admin)return;
  admin.querySelectorAll(".admin-subpanel").forEach(panel=>{panel.classList.add("hidden");panel.hidden=true;panel.style.setProperty("display","none","important");});
  const hub=document.getElementById("adminHub");
  if(hub)hub.classList.remove("hidden");
  window.scrollTo({top:0,behavior:"smooth"});
}
