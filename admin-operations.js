let latestBaranOperations=null;

function opsText(value){return value===null||value===undefined||value===""?"—":String(value);}
function opsCustomerDisplayName(customer){
  const name=String(customer?.full_name||customer?.display_name||customer?.name||"").trim();
  if(name)return name;
  const id=String(customer?.id||"").replace(/-/g,"");
  return id?"عضو BARAN #"+id.slice(0,6).toUpperCase():"عضو BARAN";
}
function opsDate(value){return value?new Date(value).toLocaleString("ar"): "—";}
function opsMoney(value,currency){return Number(value||0).toLocaleString("en-US",{maximumFractionDigits:2})+(currency==="USD"?" $":" ل.س");}
function opsNode(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
function opsOption(select,value,label){const o=document.createElement("option");o.value=value;o.textContent=label;select.appendChild(o);}

function renderOpsNotifications(rows){
  const box=document.getElementById("adminNotifications");
  if(!box)return;
  box.replaceChildren();
  const notifications=Array.isArray(rows)?rows:[];
  const unread=notifications.filter(item=>!item.read_at).length;
  const summary=opsNode("div","notification-admin-summary");
  const total=opsNode("span","", "آخر التنبيهات: "+notifications.length);
  const pending=opsNode("span","", "غير مقروءة: "+unread);
  summary.append(total,pending);box.appendChild(summary);
  if(!notifications.length){
    const empty=opsNode("div","notification-empty-state");
    empty.append(opsNode("span","","✦"),opsNode("strong","","كل شيء هادئ"),opsNode("p","","لا توجد تنبيهات إدارية تحتاج انتباهك حالياً."));
    box.appendChild(empty);return;
  }
  notifications.forEach(item=>{
    if(typeof buildBaranNotificationCard==="function"){
      box.appendChild(buildBaranNotificationCard(item,"admin"));
      return;
    }
    const card=opsNode("article","notification-item notification-clickable"+(item.read_at?"":" unread"));
    card.tabIndex=0;card.setAttribute("role","button");card.onclick=()=>openBaranNotificationTarget(item,"admin");
    card.append(opsNode("strong","",item.title||"تنبيه إداري"),opsNode("p","",item.body||""),opsNode("time","",opsDate(item.created_at)));
    box.appendChild(card);
  });
}

let baranMonitorBusy=false;
async function loadOpsMonitor(){
  const statusBox=document.getElementById("opsMonitorStatus");
  const alertsBox=document.getElementById("opsMonitorAlerts");
  if(!statusBox||!alertsBox||baranMonitorBusy||!currentUser)return;
  baranMonitorBusy=true;
  try{
    const {data:{session},error:sessionError}=await sb.auth.getSession();
    if(sessionError||!session)throw new Error("انتهت جلسة المدير.");
    const response=await fetch(SUPABASE_URL+"/functions/v1/baran-admin-monitor",{
      method:"POST",
      headers:{
        "Authorization":"Bearer "+session.access_token,
        "apikey":SUPABASE_KEY,
        "Content-Type":"application/json"
      },
      body:"{}"
    });
    let result={};try{result=await response.json();}catch(_){}
    if(!response.ok)throw new Error(result.error||"تعذر جلب حالة المراقبة.");
    const monitor=result.monitor||{};
    const job=monitor.job||{};
    const check=monitor.latest_check||{};
    const service=monitor.service_check||{};
    const lastRun=monitor.last_run||null;
    const parts=[];
    parts.push(job.active?"المراقبة مفعّلة":"المراقبة غير مفعّلة");
    parts.push("الفحص المجدول: "+opsText(job.schedule||"—"));
    parts.push("آخر فحص: "+(service.checked_at?opsDate(service.checked_at):(check.checked_at?opsDate(check.checked_at):"لم يسجل بعد")));
    parts.push("آخر تشغيل: "+(lastRun?.started_at?opsDate(lastRun.started_at)+" — "+opsText(lastRun.status):"بانتظار أول تشغيل تلقائي"));
    parts.push("التنبيهات المفتوحة: "+Number(monitor.active_alert_count||0));
    parts.push("الخدمات المتدهورة: "+Number(service.degraded_services||0));
    statusBox.textContent=parts.join(" | ");
    alertsBox.replaceChildren();

    const coverage=opsNode("div","ops-item");
    coverage.append(
      opsNode("strong","","تغطية مراقبة الموردين"),
      opsNode("div","ops-muted",service.coverage_note||"تعتمد المراقبة على سجلات محاولات الشحن الفعلية."),
      opsNode("div","ops-muted","واجهات فحص مباشر مهيأة: "+Number(service.direct_health_checks_configured||0)+" | فحوص مباشرة منفذة: "+Number(service.direct_health_checks_performed||0))
    );
    alertsBox.appendChild(coverage);

    const metrics=Array.isArray(service.service_metrics)?service.service_metrics:[];
    const metricHeading=opsNode("div","ops-muted","مؤشرات الشحن الفعلية — آخر "+Number(service.window_minutes||10)+" دقائق");
    alertsBox.appendChild(metricHeading);
    if(!metrics.length){
      alertsBox.appendChild(opsNode("div","ops-item","لا توجد طلبات أو محاولات أو أحداث فشل مسجلة ضمن نافذة الرصد الحالية؛ لا يمكن الحكم على توفر الخدمة من دون نشاط فعلي."));
    }else{
      metrics.slice(0,20).forEach(metric=>{
        const card=opsNode("article","ops-item");
        const failed=Number(metric.failures_10m||0);
        const attempts=Number(metric.attempts_10m||0);
        card.append(
          opsNode("strong","",(metric.supplier_name||"مورد غير معروف")+" — "+(metric.product_code||"منتج غير محدد")),
          opsNode("div","ops-muted","مصدر الرصد: "+({supplier_api:"محاولات API",order_status:"حالة الطلب",manual_order:"طلب BARO يدوي",supplier_event:"حدث المورد"}[metric.source_system]||metric.source_system||"غير محدد")),
          opsNode("div","ops-muted","المحاولات: "+attempts+" | الفشل: "+failed+" | نسبة الفشل: "+Number(metric.failure_rate_percent||0)+"%"),
          opsNode("div","ops-muted","429: "+Number(metric.rate_limited_10m||0)+" | أخطاء 5xx: "+Number(metric.upstream_5xx_10m||0)+" | أخطاء اتصال: "+Number(metric.connection_errors_10m||0)),
          opsNode("div","ops-muted","متوسط الاستجابة المسجل: "+(metric.avg_latency_ms===null||metric.avg_latency_ms===undefined?"غير متاح":Number(metric.avg_latency_ms)+" ms")+" | آخر رمز خطأ: "+opsText(metric.last_error_code))
        );
        alertsBox.appendChild(card);
      });
    }

    const alerts=Array.isArray(monitor.active_alerts)?monitor.active_alerts:[];
    alertsBox.appendChild(opsNode("div","ops-muted","التنبيهات التي تحتاج متابعة"));
    if(!alerts.length){
      alertsBox.appendChild(opsNode("div","ops-item","لا توجد مشاكل مفتوحة حسب آخر فحص."));
    }else{
      alerts.forEach(alert=>{
        const card=opsNode("article","ops-item");
        const severity=alert.severity==="critical"?"حرج":alert.severity==="warning"?"تحذير":"معلومة";
        const d=alert.details||{};
        const serviceDetail=d.supplier_name
          ? "المورد: "+opsText(d.supplier_name)+" | المنتج: "+opsText(d.product_code)+" | الفشل: "+Number(d.failures||0)+"/"+Number(d.attempts||0)+" ("+Number(d.failure_rate_percent||0)+"%)"
          : "العدد الحالي: "+opsText(d.count);
        card.append(
          opsNode("strong","",severity+" — "+opsText(alert.message)),
          opsNode("div","ops-muted",serviceDetail),
          opsNode("div","ops-muted","429: "+Number(d.rate_limited||0)+" | أخطاء 5xx: "+Number(d.upstream_5xx||0)+" | متوسط الاستجابة: "+(d.avg_latency_ms==null?"—":Number(d.avg_latency_ms)+" ms")),
          opsNode("div","ops-muted","آخر رصد: "+opsDate(alert.last_seen_at)+" | تكرار الرصد: "+Number(alert.occurrences||1))
        );
        alertsBox.appendChild(card);
      });
    }
  }catch(error){
    statusBox.textContent="تعذر تحميل حالة المراقبة: "+(error?.message||"خطأ غير معروف");
    alertsBox.replaceChildren();
  }finally{
    baranMonitorBusy=false;
  }
}
// لا نبدأ مراقبة الإدارة بمؤقّت عام؛ يتم جلبها عند تحميل لوحة الإدارة فقط.


function updateAdminDrawerBadges(stats){
  const ordersBadge=document.getElementById("adminDrawerOrdersCount");
  const supportBadge=document.getElementById("adminDrawerSupportCount");
  const update=(badge,value)=>{
    if(!badge)return;
    const count=Math.max(0,Number(value)||0);
    const number=badge.querySelector("b");
    if(number)number.textContent=count>99?"99+":String(count);
    badge.classList.toggle("hidden",count===0);
  };
  update(ordersBadge,stats?.pending_orders);
  update(supportBadge,stats?.unread_support_tickets);
}
function renderOperationsDashboard(data){
  latestBaranOperations=data||{};
  window.baranCustomerExperienceData=data||{};
  const stats=data.stats||{};
  updateAdminDrawerBadges(stats);
  void loadOpsMonitor();
  const statBox=document.getElementById("opsStats");
  if(statBox){
    statBox.replaceChildren();
    const cards=[
      ["المستخدمون",stats.users||0],
      ["إجمالي الطلبات",stats.orders||0],
      ["المنتجات",stats.products||0],
      ["الموردون",stats.suppliers||0]
    ];
    cards.forEach(([label,value])=>{
      const card=opsNode("div","ops-card");
      card.append(opsNode("div","ops-muted",label),opsNode("div","ops-value",Number(value).toLocaleString("en-US")));
      statBox.appendChild(card);
    });
    Object.entries(stats.order_statuses||{}).forEach(([status,count])=>{
      const labels={pending:"قيد المراجعة",processing:"قيد التنفيذ",awaiting_supplier:"بانتظار المورد",completed:"مكتمل",rejected:"مرفوض",cancelled:"ملغي"};
      const card=opsNode("div","ops-card");
      card.append(opsNode("div","ops-muted",labels[status]||status),opsNode("div","ops-value",String(count)));
      statBox.appendChild(card);
    });
  }
  renderOpsCustomers(data.customers||[]);
  if(typeof window.renderBaranCustomerExperience==="function")window.renderBaranCustomerExperience(data||{});
  renderOpsOrders(data.orders||[]);
  renderOpsSuppliers(data.suppliers||[],data.supplier_products||[],data.products||[]);
  renderOpsSupplierIntegration(data.supplier_integration||{},data.suppliers||[]);
  renderOpsLoyalty(data.customers||[],data.loyalty_customers||[]);
  renderOpsAuditLog(data.audit_log||[]);
  renderOpsNotifications(data.notifications||[]);
}
function renderOpsCustomers(customers){
  const box=document.getElementById("opsCustomers");if(!box)return;box.replaceChildren();
  if(!customers.length){box.textContent="لا توجد حسابات مسجلة.";return;}
  customers.forEach((customer,index)=>{
    const card=opsNode("div","ops-item customer-directory-item");
    if(customer.id)card.dataset.customerId=customer.id;
    card.append(opsNode("strong","",((index+1)+". "+opsCustomerDisplayName(customer))));
    card.append(opsNode("div","ops-muted","الهاتف: "+opsText(customer.phone)+" | التسجيل: "+opsDate(customer.created_at)));
    box.appendChild(card);
  });
}
function renderOpsOrders(orders){
  const box=document.getElementById("opsOrders");if(!box)return;box.replaceChildren();
  if(!orders.length){box.textContent="لا توجد طلبات مسجلة حالياً.";return;}
  const labels={pending:"قيد المراجعة",processing:"قيد التنفيذ",awaiting_supplier:"بانتظار المورد",completed:"مكتمل",rejected:"مرفوض",cancelled:"ملغي"};
  orders.forEach(order=>{
    const card=opsNode("div","ops-item");
    card.dataset.notificationEntityId=order.id;
    card.append(opsNode("strong","","طلب رقم "+order.id.slice(0,8)));
    card.append(opsNode("div","","الزبون: "+opsText(order.customer_name||"زبون الطلب")));
    if(order.customer_phone)card.append(opsNode("div","ops-muted","الهاتف: "+opsText(order.customer_phone)));
    card.append(opsNode("div","","المنتج: "+opsText(order.product_code)+" | اللاعب/المعرّف: "+opsText(order.player_id)));
    card.append(opsNode("div","","الكمية: "+order.quantity+" | التاريخ: "+opsDate(order.created_at)));
    const orderSyp=Number(order.total_price_syp||0)/(Number(order.exchange_rate)>1000?100:1);
    card.append(opsNode("div","","السعر: "+(order.total_price_usd!==null?opsMoney(order.total_price_usd,"USD"):"—")+" | "+(order.total_price_syp!==null?opsMoney(orderSyp,"SYP")+" جديدة":"—")));
    const fulfillment=order.fulfillment;
    if(fulfillment){
      card.append(opsNode("div","ops-muted","المورد: "+opsText((latestBaranOperations.suppliers||[]).find(s=>s.id===fulfillment.supplier_id)?.name)+" | حالة المورد: "+opsText(fulfillment.supplier_status)));
      if(fulfillment.supplier_total_cost!==null&&fulfillment.supplier_total_cost!==undefined){
        const costCurrency=fulfillment.supplier_cost_currency||"USD";
        card.append(opsNode("div","ops-muted","تكلفة المورد الفعلية: "+opsMoney(fulfillment.supplier_total_cost,costCurrency)));
        const costUsd=costCurrency==="USD"?Number(fulfillment.supplier_total_cost):Number(fulfillment.supplier_total_cost)/Number(fulfillment.supplier_cost_exchange_rate||0);
        if(Number.isFinite(costUsd)&&Number(fulfillment.supplier_cost_exchange_rate)>0&&order.total_price_usd!==null){
          card.append(opsNode("div","ops-muted","الربح الإجمالي التقديري: "+opsMoney(Number(order.total_price_usd)-costUsd,"USD")+" (قبل المصاريف الأخرى)"));
        }
      }
      if(fulfillment.internal_notes)card.append(opsNode("div","ops-muted","ملاحظة داخلية: "+fulfillment.internal_notes));
    }
    const row=opsNode("div","ops-actions");
    const select=document.createElement("select");
    select.id="opsOrderStatus_"+order.id;
    Object.entries(labels).forEach(([value,label])=>opsOption(select,value,label));
    select.value=order.status;
    const note=document.createElement("input");
    note.id="opsOrderMessage_"+order.id;
    note.maxLength=500;note.placeholder="رسالة تظهر للزبون (اختياري)";
    const save=opsNode("button","","تحديث الحالة");
    save.type="button";save.onclick=()=>opsUpdateOrder(order.id);
    row.append(select,save);
    card.append(row,note);
    const supplierPanel=opsNode("div","ops-form");
    supplierPanel.append(opsNode("strong","","متابعة تنفيذ المورد (داخلية)"));
    const supplierSelect=document.createElement("select");
    supplierSelect.id="opsFulfillmentSupplier_"+order.id;
    opsOption(supplierSelect,"","لم يتم تعيين مورد");
    (latestBaranOperations.suppliers||[]).forEach(s=>opsOption(supplierSelect,s.id,s.name));
    supplierSelect.value=fulfillment?.supplier_id||"";
    const supplierReference=document.createElement("input");
    supplierReference.id="opsFulfillmentRef_"+order.id;
    supplierReference.maxLength=160;supplierReference.placeholder="رقم الطلب لدى المورد";
    supplierReference.value=fulfillment?.supplier_reference||"";
    const supplierStatus=document.createElement("select");
    supplierStatus.id="opsFulfillmentStatus_"+order.id;
    [["not_sent","لم يُرسل"],["sent","تم الإرسال"],["accepted","قبله المورد"],["processing","قيد التنفيذ"],["completed","اكتمل"],["failed","تعذر التنفيذ"]]
      .forEach(([v,l])=>opsOption(supplierStatus,v,l));
    supplierStatus.value=fulfillment?.supplier_status||"not_sent";
    const internalNotes=document.createElement("textarea");
    internalNotes.id="opsFulfillmentNotes_"+order.id;
    internalNotes.maxLength=2000;internalNotes.rows=2;
    internalNotes.placeholder="ملاحظات داخلية لا تظهر للزبون";
    internalNotes.value=fulfillment?.internal_notes||"";
    const supplierUnitCost=document.createElement("input");
    supplierUnitCost.id="opsFulfillmentCost_"+order.id;
    supplierUnitCost.type="number";supplierUnitCost.min="0";supplierUnitCost.step="0.0001";
    supplierUnitCost.placeholder="تكلفة الوحدة الفعلية لدى المورد (اختياري)";
    supplierUnitCost.value=fulfillment?.supplier_unit_cost??"";
    const supplierCostCurrency=document.createElement("select");
    supplierCostCurrency.id="opsFulfillmentCostCurrency_"+order.id;
    opsOption(supplierCostCurrency,"USD","تكلفة المورد بالدولار");
    opsOption(supplierCostCurrency,"SYP","تكلفة المورد بالليرة");
    supplierCostCurrency.value=fulfillment?.supplier_cost_currency||"USD";
    const fulfillmentSave=opsNode("button","","حفظ متابعة المورد");
    fulfillmentSave.type="button";fulfillmentSave.onclick=()=>opsSaveFulfillment(order.id);
    supplierPanel.append(supplierSelect,supplierReference,supplierStatus,supplierUnitCost,supplierCostCurrency,internalNotes,fulfillmentSave);
    card.appendChild(supplierPanel);
    if(fulfillment?.supplier_status==="failed" && fulfillment?.refund_status!=="completed"){
      const refundButton=opsNode("button","secondary","إعادة رصيد الزبون بعد تأكيد الفشل");
      refundButton.type="button";
      refundButton.onclick=async()=>{
        const reason=prompt("اكتب سبب فشل المورد بعد التأكد من أن العملية لم تنفذ:");
        if(!reason||reason.trim().length<3)return;
        if(!confirm("سيتم إعادة مبلغ الطلب إلى محفظة الزبون مرة واحدة فقط. هل تأكدت من فشل العملية لدى المورد؟"))return;
        refundButton.disabled=true;
        try{
          const result=await callAdminApi("POST",{action:"supplier_order_refund",order_id:order.id,failure_reason:reason.trim()});
          alert(result.refund?.already_refunded?"تم اكتشاف أن المبلغ مسترد سابقاً، ولم تتم إضافة رصيد جديد.":"تمت إعادة المبلغ إلى محفظة الزبون مرة واحدة.");
          await loadAdminPanel("orders");
        }catch(error){alert("تعذر الاسترداد: "+error.message);refundButton.disabled=false;}
      };
      card.appendChild(refundButton);
    }
    if(fulfillment?.refund_status==="completed")card.appendChild(opsNode("div","ops-pill","تمت إعادة المبلغ للزبون"));
    box.appendChild(card);
  });
}
function renderOpsSuppliers(suppliers,links,products,searchOnly=false){
  window.__baranSuppliersCache=suppliers;window.__baranSupplierLinksCache=links;window.__baranProductsCache=products;
  const box=document.getElementById("opsSuppliers");if(box){
    const query=(document.getElementById("opsSupplierSearch")?.value||"").trim().toLocaleLowerCase();
    const filteredSuppliers=suppliers.filter(s=>!query||[s.name,s.contact_name,s.contact_phone,s.contact_email,s.notes].some(v=>String(v||"").toLocaleLowerCase().includes(query)));
    const statsBox=document.getElementById("opsSupplierStats");
    if(statsBox){
      statsBox.replaceChildren();
      const active=suppliers.filter(s=>s.is_active).length;
      const preferred=links.filter(link=>link.is_preferred).length;
      [["إجمالي الموردين",suppliers.length],["موردون فعّالون",active],["روابط المنتجات",links.length],["روابط المورد المفضل",preferred]].forEach(([label,value])=>{
        const item=opsNode("div","ops-card");item.append(opsNode("div","ops-muted",label),opsNode("div","ops-value",String(value)));statsBox.appendChild(item);
      });
    }
    box.replaceChildren();
    if(!filteredSuppliers.length)box.textContent=suppliers.length?"لا توجد نتائج مطابقة للبحث.":"لم تتم إضافة موردين بعد.";
    filteredSuppliers.forEach(s=>{
      const supplierLinks=links.filter(link=>link.supplier_id===s.id);
      const card=opsNode("div","ops-item");
      card.append(opsNode("strong","",s.name),opsNode("div","ops-muted","التواصل: "+opsText(s.contact_name)+" | "+opsText(s.contact_phone)),
        opsNode("div","ops-muted",opsText(s.contact_email)),opsNode("div","ops-muted",s.is_active?"مورد فعّال":"مورد متوقف"),
        opsNode("div","ops-muted","المنتجات المرتبطة: "+supplierLinks.length));
      if(s.notes)card.append(opsNode("div","ops-muted",s.notes));
      const edit=opsNode("button","secondary","تعديل بيانات المورد");edit.type="button";
      edit.onclick=()=>{
        const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=value??"";};
        set("opsSupplierId",s.id);set("opsSupplierName",s.name);set("opsSupplierContact",s.contact_name);
        set("opsSupplierPhone",s.contact_phone);set("opsSupplierEmail",s.contact_email);set("opsSupplierNotes",s.notes);
        const activeBox=document.getElementById("opsSupplierIsActive");if(activeBox)activeBox.checked=s.is_active===true;
        document.getElementById("opsSupplierMessage").textContent="تعديل بيانات المورد: "+s.name;
        document.getElementById("opsSupplierName")?.scrollIntoView({behavior:"smooth",block:"center"});
      };
      const toggle=opsNode("button","secondary",s.is_active?"إيقاف المورد":"إعادة تفعيل المورد");toggle.type="button";
      toggle.onclick=()=>opsToggleSupplierStatus(s);
      card.append(edit,toggle);box.appendChild(card);
    });
  }
  if(searchOnly)return;
  const supplierSelect=document.getElementById("opsSupplierSelect");
  const productSelect=document.getElementById("opsProductSelect");
  if(supplierSelect){supplierSelect.replaceChildren();opsOption(supplierSelect,"","اختر المورد");suppliers.filter(s=>s.is_active).forEach(s=>opsOption(supplierSelect,s.id,s.name));}
  if(productSelect){productSelect.replaceChildren();opsOption(productSelect,"","اختر المنتج");products.forEach(p=>opsOption(productSelect,p.id,p.name+" ("+p.product_code+")"));}
  const linksBox=document.getElementById("opsSupplierProducts");
  if(linksBox){
    linksBox.replaceChildren();
    if(!links.length)linksBox.textContent="لا توجد أسعار موردين مسجلة.";
    links.forEach(link=>{
      const supplier=suppliers.find(s=>s.id===link.supplier_id);
      const product=products.find(p=>p.id===link.product_id);
      const card=opsNode("div","ops-item");
      card.append(opsNode("strong","",opsText(product?.name)+" — "+opsText(supplier?.name)));
      card.append(opsNode("div","", "تكلفة الوحدة: "+opsMoney(link.unit_cost,link.currency)));
      card.append(opsNode("div","ops-muted","رمز المورد: "+opsText(link.supplier_sku)+" | مدة التوريد: "+(link.lead_time_hours===null?"—":link.lead_time_hours+" ساعة")));
      if(link.is_preferred)card.append(opsNode("span","ops-pill","المورد المفضل"));
      const schema=Array.isArray(link.input_schema)?link.input_schema:[];
      card.append(opsNode("div","ops-muted","حقول بيانات الزبون: "+(schema.length?schema.map(f=>opsText(f.label)).join("، "):"لا توجد حقول إضافية")));
      if(link.notes)card.append(opsNode("div","ops-muted",link.notes));
      const editFields=opsNode("button","secondary","تعديل حقول الطلب");
      editFields.type="button";
      editFields.onclick=()=>{
        const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=value??"";};
        set("opsSupplierSelect",link.supplier_id);set("opsProductSelect",link.product_id);
        set("opsSupplierSku",link.supplier_sku);set("opsUnitCost",link.unit_cost);
        set("opsCostCurrency",link.currency);set("opsLeadTime",link.lead_time_hours);
        set("opsSupplierProductNotes",link.notes);
        const preferred=document.getElementById("opsPreferredSupplier");if(preferred)preferred.checked=link.is_preferred===true;
        const schemaInput=document.getElementById("opsSupplierInputSchema");if(schemaInput)schemaInput.value=JSON.stringify(schema,null,2);
        document.getElementById("opsSupplierSelect")?.scrollIntoView({behavior:"smooth",block:"center"});
      };
      card.append(editFields);
      linksBox.appendChild(card);
    });
  }
}
async function opsRegisterShamCashWebhook(button,output){
  if(!window.confirm("سيتم تسجيل عنوان Webhook الخاص بباران لدى ShamCash API. لن يتم تفعيل إضافة الرصيد تلقائياً. هل تريد المتابعة؟"))return;
  button.disabled=true;
  output.textContent="جارٍ التحقق من جلسة المدير والتسجيل لدى ShamCash…";
  try{
    const {data:{session},error:sessionError}=await sb.auth.getSession();
    if(sessionError||!session?.access_token)throw new Error("انتهت جلسة المدير. سجّل الدخول من جديد.");
    const response=await fetch(SUPABASE_URL+"/functions/v1/baran-shamcash-register",{
      method:"POST",
      headers:{
        "Authorization":"Bearer "+session.access_token,
        "apikey":SUPABASE_KEY,
        "Content-Type":"application/json"
      },
      body:"{}",
      cache:"no-store"
    });
    let result={};try{result=await response.json();}catch(_){}
    if(!response.ok||result.registered!==true)throw new Error(result.error||"رفضت ShamCash تسجيل Webhook.");
    output.replaceChildren();
    if(result.secret_received===true&&typeof result.signing_secret==="string"){
      output.appendChild(opsNode("strong","","تم قبول التسجيل واستلام مفتاح التوقيع."));
      output.appendChild(opsNode("p","ops-muted","انسخ المفتاح مباشرة إلى Supabase Edge Function Secrets بالاسم SHAMCASH_WEBHOOK_SIGNING_SECRET. لا ترسله في المحادثة."));
      const secretInput=document.createElement("input");
      secretInput.type="password";secretInput.readOnly=true;secretInput.autocomplete="off";
      secretInput.value=result.signing_secret;secretInput.style.width="100%";secretInput.style.margin="8px 0";
      const row=opsNode("div","ops-actions");
      const reveal=opsNode("button","secondary","إظهار/إخفاء المفتاح");reveal.type="button";
      reveal.onclick=()=>{secretInput.type=secretInput.type==="password"?"text":"password";};
      const copy=opsNode("button","primary","نسخ المفتاح");copy.type="button";
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(secretInput.value);copy.textContent="تم النسخ";copy.disabled=true;}
        catch(_){output.appendChild(opsNode("p","ops-muted","تعذر النسخ التلقائي؛ أظهر المفتاح وانسخه يدوياً من هذه الصفحة فقط."));}
      };
      row.append(reveal,copy);
      output.append(secretInput,row);
    }else{
      output.appendChild(opsNode("strong","","قبلت ShamCash طلب التسجيل، لكن لم يصل مفتاح التوقيع المتوقع."));
      output.appendChild(opsNode("p","ops-muted",result.warning||"لا تعتبر استقبال Webhook جاهزاً بعد. راجع استجابة مزود الخدمة."));
    }
  }catch(error){
    output.textContent="لم يكتمل التسجيل: "+(error?.message||"خطأ غير معروف");
  }finally{
    button.disabled=false;
  }
}
async function callSyriaMarketCatalog(action,extraPayload={}){
  if(typeof sb==="undefined"||!currentUser)throw new Error("سجّل الدخول بحساب الإدارة أولاً.");
  const {data:{session},error:sessionError}=await sb.auth.getSession();
  if(sessionError||!session?.access_token)throw new Error("انتهت جلسة المدير. سجّل الدخول مجدداً.");
  const response=await fetch(SUPABASE_URL+"/functions/v1/baran-syrimarket-v1-catalog",{
    method:"POST",
    headers:{"Authorization":"Bearer "+session.access_token,"apikey":SUPABASE_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({action,...extraPayload}),
    cache:"no-store"
  });
  let result={};try{result=await response.json();}catch(_){}
  if(!response.ok||result.success!==true)throw new Error(result.error||"تعذر تحميل كتالوج سوريا ماركت.");
  return result;
}
function renderSyriaMarketCatalog(result){
  const status=document.getElementById("syriaMarketV1CatalogStatus");
  const box=document.getElementById("syriaMarketV1CatalogList");
  if(!box)return;
  const products=Array.isArray(result.products)?result.products:[];
  const categories=Array.isArray(result.categories)?result.categories:[];
  const pageInfo=Number(result.total_pages??0)>0?" | الصفحة: "+Number(result.current_page??1)+"/"+Number(result.total_pages):"";
  const completion=result.sync_complete===true?" | اكتملت كل الصفحات":(Number(result.total_pages??0)>1?" | انتظر 65 ثانية ثم اضغط مزامنة للمتابعة":"");
  if(status)status.textContent="آخر تحديث: "+opsDate(result.fetched_at)+" | المنتجات المحفوظة: "+Number(result.product_count??products.length)+" | الفئات: "+Number(result.category_count??categories.length)+pageInfo+completion+(result.cached?" | نسخة محفوظة":" | تحديث جديد");
  box.replaceChildren();
  if(categories.length){
    const cats=opsNode("div","ops-item");
    cats.append(opsNode("strong","","الفئات ("+categories.length+")"),opsNode("div","ops-muted",categories.map(c=>String(c?.name??c?.title??c?.id??c)).join(" · ")));
    box.appendChild(cats);
  }
  if(!products.length){box.appendChild(opsNode("div","ops-item","لم يرجع المورد منتجات ضمن الكاتلوج."));return;}
  products.forEach((p,index)=>{
    const card=opsNode("article","ops-item");
    const name=p?.name??p?.title??p?.product_name??("منتج "+(index+1));
    const id=p?.id??p?.product_id??p?.public_product_id??"—";
    const category=p?.category_name??p?.category??p?.category_path??"غير مصنف";
    card.append(opsNode("strong","",String(name)),opsNode("div","ops-muted","معرّف المورد: "+String(id)+" | الفئة: "+String(category)));
    const price=p?.price??p?.cost??p?.amount??p?.pricing??p?.quantity_options??null;
    if(price!==null)card.append(opsNode("div","ops-muted","بيانات السعر/الخيارات: "+(typeof price==="object"?JSON.stringify(price):String(price))));
    const details=document.createElement("details");
    const summary=document.createElement("summary");summary.textContent="تفاصيل المنتج من المورد";
    const pre=document.createElement("pre");pre.textContent=JSON.stringify(p,null,2);pre.style.whiteSpace="pre-wrap";pre.style.wordBreak="break-word";pre.style.fontSize="12px";pre.style.direction="ltr";pre.style.textAlign="left";
    details.append(summary,pre);card.appendChild(details);box.appendChild(card);
  });
}

async function lookupSyriaMarketAuditIds(){
  const status=document.getElementById("syriaMarketAuditLookupStatus");
  const box=document.getElementById("syriaMarketAuditLookupResults");
  const button=document.getElementById("syriaMarketAuditLookupButton");
  if(!status||!box||!button)return;
  button.disabled=true;status.textContent="جارٍ فحص 4 معرّفات مباشرة لدى المورد (قراءة فقط)...";box.replaceChildren();
  try{
    const result=await callSyriaMarketCatalog("audit_lookup_ids",{product_ids:["1161","1772","1781","212"]});
    const rows=Array.isArray(result.found)?result.found:[];
    status.textContent="اكتمل فحص المعرّفات الأربعة · الصفحات المقروءة: "+Number(result.scanned_pages||0)+" · الكتالوج الحي لم يتغير.";
    rows.forEach(item=>{
      const card=opsNode("article","ops-item");
      card.append(
        opsNode("strong","", "معرّف المورد: "+opsText(item.id)),
        opsNode("div","ops-muted","الاسم: "+opsText(item.name)),
        opsNode("div","ops-muted","التصنيف: "+opsText(item.category)),
        opsNode("div","ops-muted","التصنيف ID: "+opsText(item.category_id)),
        opsNode("div","ops-muted","السعر: "+opsText(item.price)+(item.currency?" "+item.currency:"")),
        opsNode("div","ops-muted","الحالة: "+opsText(item.status))
      );
      if(item.found===false)card.appendChild(opsNode("div","ops-muted","لم يظهر هذا المعرّف ضمن الصفحات التي تم فحصها."));
      box.appendChild(card);
    });
  }catch(error){
    status.textContent="تعذر البحث: "+(error?.message||"خطأ غير معروف");
  }finally{button.disabled=false;}
}
async function startSyriaMarketFullAudit(){
  const button=document.getElementById("syriaMarketFullAuditButton");
  const status=document.getElementById("syriaMarketFullAuditStatus");
  if(!button||!status)return;
  button.disabled=true;
  status.textContent="جارٍ طلب بدء تدقيق شامل جديد... لن يتم تعديل الكتالوج الحي.";
  try{
    const result=await callSyriaMarketCatalog("audit_start");
    const runId=result.run_id||"";
    status.textContent=(result.already_running?"يوجد تدقيق شامل قيد التنفيذ بالفعل.":"تم بدء التدقيق الشامل بنجاح.")+
      " الحالة: "+opsText(result.status)+" | الصفحة التالية: "+Number(result.next_page||1)+
      (runId?" | رقم الدورة: "+runId:"")+
      " | سيعالج المجدول صفحة كل دقيقة تقريباً، دون لمس الكاش أو الأسعار أو الطلبات.";
  }catch(error){
    status.textContent="تعذر بدء التدقيق: "+(error?.message||"خطأ غير معروف");
  }finally{
    button.disabled=false;
  }
}
async function loadSyriaMarketCatalog(){
  const status=document.getElementById("syriaMarketV1CatalogStatus");
  if(status)status.textContent="جاري تحميل النسخة المحفوظة...";
  try{const result=await callSyriaMarketCatalog("get");renderSyriaMarketCatalog(result);}
  catch(error){if(status)status.textContent="تعذر تحميل الكاتلوج: "+(error?.message||"خطأ غير معروف");}
}
async function syncSyriaMarketCatalog(){
  const button=document.getElementById("syriaMarketCatalogSyncButton");
  const status=document.getElementById("syriaMarketV1CatalogStatus");
  if(button)button.disabled=true;
  if(status)status.textContent="جاري الاتصال بسوريا ماركت وسحب المنتجات... لن يتم إنشاء أي طلب.";
  try{const result=await callSyriaMarketCatalog("sync");renderSyriaMarketCatalog(result);}
  catch(error){if(status)status.textContent="لم تكتمل المزامنة: "+(error?.message||"خطأ غير معروف");}
  finally{if(button)button.disabled=false;}
}

async function opsHomsCardLaunchAction(action,enabled=true){
  const message=document.getElementById("opsHomsLaunchMessage")||document.getElementById("opsApiMessage");
  const reason=action==="launch_freefire"?(window.prompt(enabled
    ?"سبب اعتماد تشغيل الشراء لباقات Free Fire الخمس فقط:"
    :"سبب إيقاف شراء Free Fire:")||"").trim():"";
  if(action==="launch_freefire"&&reason.length<5){
    if(message)message.textContent="اكتب سبباً واضحاً من 5 أحرف على الأقل.";
    return;
  }
  if(action==="launch_freefire"&&!window.confirm(enabled
    ?"سيتم فتح الشراء للباقات الخمس الثابتة لفري فاير فقط، مع إبقاء PUBG وجواكر والشراء المتغير مغلقاً. هل تؤكد؟"
    :"سيتم إيقاف شراء فري فاير وإخفاء باقاته الخمس. هل تؤكد؟"))return;
  if(action==="prepare_homscard"&&!window.confirm("سيتم تجهيز تكامل HomsCard للقراءة والفحص فقط. لن يتم فتح الشراء أو تنفيذ أي طلب. متابعة؟"))return;
  const buttons=[...document.querySelectorAll("[data-homscard-launch-action]")];
  buttons.forEach(button=>button.disabled=true);
  if(message)message.textContent=action==="prepare_homscard"
    ?"جاري تجهيز اتصال HomsCard للقراءة فقط..."
    :(enabled?"جاري التحقق واعتماد تشغيل فري فاير...":"جاري إيقاف شراء فري فاير...");
  try{
    const {data,error}=await sb.functions.invoke("baran-purchase-controls",{
      body:action==="prepare_homscard"?{action}:{action,enabled,reason}
    });
    if(error)throw new Error(error.message||"تعذر تنفيذ الإجراء.");
    if(!data?.success)throw new Error(data?.error||"لم يكتمل الإجراء.");
    if(message)message.textContent=action==="prepare_homscard"
      ?"تم تجهيز الربط للقراءة فقط. اضغط الآن «فحص اتصال حمص كارد» لتحديث الرصيد والفحص الحي؛ بعدها اعتمد تشغيل فري فاير."
      :(enabled
        ?"تم اعتماد تشغيل باقات Free Fire الخمس فقط. PUBG وجواكر والشراء المتغير ما زالت مغلقة."
        :"تم إيقاف شراء فري فاير وإخفاء الباقات الخمس.");
    await loadAdminPanel("suppliers");
  }catch(error){
    if(message)message.textContent="لم يتم التغيير: "+(error?.message||"خطأ غير معروف");
    buttons.forEach(button=>button.disabled=false);
  }
}

function renderOpsHomsLaunchControls(configs,suppliers){
  const panel=document.getElementById("opsHomsLaunchControls");
  const status=document.getElementById("opsHomsLaunchStatus");
  const actions=document.getElementById("opsHomsLaunchActions");
  if(!panel||!status||!actions)return;
  actions.replaceChildren();
  const supplier=(suppliers||[]).find(s=>String(s.name||"").toLowerCase().includes("homscard"));
  const config=supplier?(configs||[]).find(c=>c.supplier_id===supplier.id):null;
  if(!supplier||!config){
    status.textContent="لم تصل إعدادات HomsCard من سجل الإدارة بعد. حدّث لوحة الإدارة أو افحص اتصال المورد.";
    return;
  }
  status.textContent="حالة الربط: "+(config.integration_enabled?"مجهّز":"غير مجهّز")
    +" · التنفيذ: "+(config.execution_enabled?"مفعّل":"متوقف للحماية")
    +" · آخر فحص رصيد: "+opsDate(config.last_balance_check_at)
    +" · الرصيد المحفوظ: "+(config.last_balance===null?"غير معروف":opsMoney(config.last_balance,config.balance_currency));
  if(!config.integration_enabled){
    const prepare=opsNode("button","secondary full","⚙️ تجهيز الربط للقراءة فقط");
    prepare.type="button";prepare.dataset.homscardLaunchAction="prepare";
    prepare.onclick=()=>opsHomsCardLaunchAction("prepare_homscard");
    actions.appendChild(prepare);
    actions.appendChild(opsNode("div","ops-muted","بعد التجهيز نفّذ فحص الحساب المباشر من الزر الموجود أعلاه. لن يتم فتح الشراء بهذه الخطوة."));
  }else{
    const launch=opsNode("button",config.execution_enabled?"secondary full":"full",
      config.execution_enabled?"⛔ إيقاف شراء Free Fire":"🚀 اعتماد تشغيل Free Fire");
    launch.type="button";launch.dataset.homscardLaunchAction="launch";
    launch.onclick=()=>opsHomsCardLaunchAction("launch_freefire",!config.execution_enabled);
    actions.appendChild(launch);
    if(!config.execution_enabled)actions.appendChild(opsNode("div","ops-muted",
      "يلزم فحص الملف الشخصي المباشر ورصيد ناجح خلال آخر 10 دقائق قبل الاعتماد. سيبقى PUBG وجواكر والشراء المتغير مغلقاً."));
  }
}

function renderOpsSupplierIntegration(integration,suppliers){
  const select=document.getElementById("opsApiSupplierSelect");
  const statusBox=document.getElementById("opsApiStatus");
  const eventsBox=document.getElementById("opsApiEvents");
  const attemptsBox=document.getElementById("opsApiAttempts");
  const configs=Array.isArray(integration.configs)?integration.configs:[];
  renderOpsHomsLaunchControls(configs,suppliers);
  if(select){
    const old=select.value;select.replaceChildren();opsOption(select,"","اختر المورد");
    suppliers.forEach(s=>opsOption(select,s.id,s.name));
    if(old)select.value=old;
    select.onchange=()=>{
      const c=configs.find(x=>x.supplier_id===select.value);
      const fields={opsApiAdapter:c?.adapter_key||"pending",opsApiBaseUrl:c?.api_base_url||"",
        opsApiHealthPath:c?.health_path||"",opsApiBalancePath:c?.balance_path||"",
        opsApiCreatePath:c?.create_order_path||"",opsApiStatusPath:c?.order_status_path||"",
        opsApiSecretName:c?.auth_secret_name||"",opsApiHeaderName:c?.auth_header_name||"Authorization",
        opsApiPrefix:c?.auth_prefix??"Bearer ",opsApiLowBalance:c?.low_balance_threshold??0,
        opsApiCurrency:c?.balance_currency||"USD",opsApiEnabled:String(c?.integration_enabled===true)};
      Object.entries(fields).forEach(([id,value])=>{
        const el=document.getElementById(id);if(!el)return;
        if(el.type==="checkbox")el.checked=value==="true";else el.value=value;
      });
    };
  }
  if(statusBox){
    statusBox.replaceChildren();
    if(!configs.length)statusBox.textContent="لا توجد إعدادات API محفوظة.";
    configs.forEach(c=>{
      const supplier=suppliers.find(s=>s.id===c.supplier_id);
      const labels={not_configured:"غير مهيأ",pending_credentials:"بانتظار بيانات الاتصال",ready:"جاهز بعد التحقق",degraded:"يعمل مع تحذير",offline:"متوقف",disabled:"معطّل"};
      const card=opsNode("article","ops-item");
      card.append(opsNode("strong","",opsText(supplier?.name)+" — "+(labels[c.connection_status]||c.connection_status)));
      card.append(opsNode("div","ops-muted","الموصل: "+c.adapter_key+" | التكامل: "+(c.integration_enabled?"قيد التجهيز":"غير مفعّل")));
      card.append(opsNode("div","ops-muted","التنفيذ الحقيقي: "+(c.execution_enabled?"مفعّل":"متوقف للحماية")));
      card.append(opsNode("div","ops-muted","آخر فحص رصيد: "+opsDate(c.last_balance_check_at)+" | الرصيد: "+(c.last_balance===null?"غير معروف":opsMoney(c.last_balance,c.balance_currency))));
      if(c.last_error)card.append(opsNode("div","ops-muted","آخر خطأ: "+c.last_error));
      statusBox.appendChild(card);
    });
  }
  if(eventsBox){
    eventsBox.replaceChildren();
    const events=Array.isArray(integration.events)?integration.events:[];
    if(!events.length)eventsBox.textContent="لا توجد أحداث اتصال مسجلة.";
    events.forEach(e=>{
      const card=opsNode("article","ops-item");
      card.append(opsNode("strong","",e.event_type+" — "+e.message),
        opsNode("div","ops-muted","الخطورة: "+e.severity+" | "+opsDate(e.created_at)));
      if(e.details)card.append(opsNode("div","ops-muted",JSON.stringify(e.details)));
      eventsBox.appendChild(card);
    });
  }
  if(attemptsBox){
    attemptsBox.replaceChildren();
    const attempts=Array.isArray(integration.attempts)?integration.attempts:[];
    if(!attempts.length)attemptsBox.textContent="لا توجد محاولات تنفيذ مسجلة.";
    attempts.forEach(a=>{
      const card=opsNode("article","ops-item");
      card.append(opsNode("strong","","طلب "+String(a.order_id||"").slice(0,8)+" — "+a.attempt_status),
        opsNode("div","ops-muted","المحاولة: "+a.attempt_number+" | رقم المورد: "+opsText(a.supplier_reference)),
        opsNode("div","ops-muted",opsDate(a.created_at)));
      if(a.error_message)card.append(opsNode("div","ops-muted",a.error_message));
      attemptsBox.appendChild(card);
    });
  }
}
async function opsSaveSupplierApiConfig(){
  const message=document.getElementById("opsApiMessage");
  const supplierId=document.getElementById("opsApiSupplierSelect")?.value;
  if(!supplierId){message.textContent="اختر المورد أولاً.";return;}
  const value=id=>document.getElementById(id)?.value??"";
  const payload={action:"supplier_api_config_save",supplier_id:supplierId,
    adapter_key:value("opsApiAdapter"),api_base_url:value("opsApiBaseUrl").trim()||null,
    health_path:value("opsApiHealthPath").trim()||null,balance_path:value("opsApiBalancePath").trim()||null,
    create_order_path:value("opsApiCreatePath").trim()||null,order_status_path:value("opsApiStatusPath").trim()||null,
    auth_secret_name:value("opsApiSecretName").trim()||null,auth_header_name:value("opsApiHeaderName").trim()||"Authorization",
    auth_prefix:value("opsApiPrefix"),low_balance_threshold:Number(value("opsApiLowBalance")||0),
    balance_currency:value("opsApiCurrency"),integration_enabled:document.getElementById("opsApiEnabled")?.checked===true};
  message.textContent="جاري حفظ الإعدادات التحضيرية...";
  try{
    await callAdminApi("POST",payload);
    message.textContent="تم حفظ الإعدادات. التنفيذ التلقائي ما زال متوقفاً، ولم يتم الاتصال بالمورد.";
    await loadAdminPanel("suppliers");
    const select=document.getElementById("opsApiSupplierSelect");if(select)select.value=supplierId;
  }catch(error){message.textContent="تعذر حفظ الإعدادات: "+error.message;}
}
async function opsSimulateSupplierApi(){
  const message=document.getElementById("opsApiMessage");
  const supplierId=document.getElementById("opsApiSupplierSelect")?.value;
  if(!supplierId){message.textContent="اختر المورد أولاً.";return;}
  message.textContent="جاري فحص الحقول محلياً دون إرسال أي طلب...";
  try{
    const result=await callAdminApi("POST",{action:"supplier_api_simulate",supplier_id:supplierId});
    const s=result.simulation||{};
    message.textContent=(s.message||"اكتمل الفحص المحلي.")+" "+(s.missing_fields?.length?"الحقول الناقصة: "+s.missing_fields.join("، "):"لا توجد حقول أساسية ناقصة.");
    await loadAdminPanel("suppliers");
    const select=document.getElementById("opsApiSupplierSelect");if(select)select.value=supplierId;
  }catch(error){message.textContent="تعذر الفحص المحلي: "+error.message;}
}

function renderOpsLoyalty(customers,loyaltyRows){
  const select=document.getElementById("opsLoyaltyCustomer");
  const box=document.getElementById("opsLoyaltyCustomers");
  const statsBox=document.getElementById("opsLoyaltyStats");
  const balances=new Map(loyaltyRows.map(row=>[row.user_id,row]));
  if(statsBox){
    const totalPoints=loyaltyRows.reduce((sum,row)=>sum+Number(row.points_balance||0),0);
    const lifetimePoints=loyaltyRows.reduce((sum,row)=>sum+Number(row.lifetime_earned||0),0);
    const activeMembers=loyaltyRows.filter(row=>Number(row.points_balance||0)>0).length;
    statsBox.replaceChildren();
    [["أعضاء البرنامج",customers.length],["أعضاء لديهم نقاط",activeMembers],["إجمالي النقاط الحالية",totalPoints],["النقاط المكتسبة تاريخياً",lifetimePoints]].forEach(([label,value])=>{
      const card=opsNode("div","ops-card");
      card.append(opsNode("div","ops-muted",label),opsNode("div","ops-value",Number(value).toLocaleString("en-US")));
      statsBox.appendChild(card);
    });
  }
  if(select){
    const old=select.value;select.replaceChildren();opsOption(select,"","اختر الزبون");
    customers.forEach(c=>opsOption(select,c.id,opsCustomerDisplayName(c)));
    if(old)select.value=old;
  }
  if(box){
    box.replaceChildren();
    if(!customers.length){box.textContent="لا توجد حسابات لعرضها.";return;}
    customers.forEach(c=>{
      const points=balances.get(c.id);
      const card=opsNode("div","ops-item");
      card.append(opsNode("strong","",opsCustomerDisplayName(c)));
      card.append(opsNode("div","","النقاط الحالية: "+Number(points?.points_balance||0).toLocaleString("en-US")));
      card.append(opsNode("div","ops-muted","إجمالي النقاط المكتسبة: "+Number(points?.lifetime_earned||0).toLocaleString("en-US")));
      box.appendChild(card);
    });
  }
}
async function opsSaveSupplier(){
  const message=document.getElementById("opsSupplierMessage");
  const name=document.getElementById("opsSupplierName").value.trim();
  const supplierId=document.getElementById("opsSupplierId")?.value||"";
  if(name.length<2){message.textContent="اكتب اسم المورد بشكل صحيح.";return;}
  try{
    await callAdminApi("POST",{action:"supplier_save",supplier_id:supplierId||undefined,supplier_name:name,
      contact_name:document.getElementById("opsSupplierContact").value,
      contact_phone:document.getElementById("opsSupplierPhone").value,
      contact_email:document.getElementById("opsSupplierEmail").value,
      notes:document.getElementById("opsSupplierNotes").value,
      is_active:document.getElementById("opsSupplierIsActive")?.checked!==false});
    opsResetSupplierForm();
    message.textContent=supplierId?"تم تحديث بيانات المورد.":"تم حفظ المورد.";
    await loadAdminPanel("suppliers");
  }catch(error){message.textContent="تعذر حفظ المورد: "+error.message;}
}
function opsResetSupplierForm(){
  ["opsSupplierId","opsSupplierName","opsSupplierContact","opsSupplierPhone","opsSupplierEmail","opsSupplierNotes"].forEach(id=>{const el=document.getElementById(id);if(el)el.value="";});
  const active=document.getElementById("opsSupplierIsActive");if(active)active.checked=true;
  const message=document.getElementById("opsSupplierMessage");if(message)message.textContent="نموذج مورد جديد.";
}
async function opsToggleSupplierStatus(supplier){
  const next=supplier.is_active!==true;
  if(!window.confirm((next?"إعادة تفعيل":"إيقاف")+" المورد "+supplier.name+"؟"))return;
  const message=document.getElementById("opsSupplierMessage");
  message.textContent="جارٍ تحديث حالة المورد...";
  try{
    await callAdminApi("POST",{action:"supplier_save",supplier_id:supplier.id,supplier_name:supplier.name,
      contact_name:supplier.contact_name||"",contact_phone:supplier.contact_phone||"",
      contact_email:supplier.contact_email||"",notes:supplier.notes||"",is_active:next});
    message.textContent=next?"تمت إعادة تفعيل المورد.":"تم إيقاف المورد. لم تُحذف روابط المنتجات أو الأسعار.";
    await loadAdminPanel("suppliers");
  }catch(error){message.textContent="تعذر تحديث حالة المورد: "+error.message;}
}
async function opsSaveSupplierProduct(){
  const message=document.getElementById("opsSupplierProductMessage");
  const supplier=document.getElementById("opsSupplierSelect").value;
  const product=document.getElementById("opsProductSelect").value;
  const cost=Number(document.getElementById("opsUnitCost").value);
  let inputSchema=[];
  try{
    const raw=document.getElementById("opsSupplierInputSchema")?.value.trim()||"[]";
    inputSchema=JSON.parse(raw);
    if(!Array.isArray(inputSchema))throw new Error("يجب أن تكون الحقول قائمة JSON.");
  }catch(error){message.textContent="صيغة حقول الطلب غير صحيحة: "+error.message;return;}
  if(!supplier||!product||!Number.isFinite(cost)||cost<0){message.textContent="اختر المورد والمنتج وأدخل تكلفة صحيحة.";return;}
  try{
    await callAdminApi("POST",{action:"supplier_product_save",supplier_id:supplier,product_id:product,
      supplier_sku:document.getElementById("opsSupplierSku").value,unit_cost:cost,
      currency:document.getElementById("opsCostCurrency").value,
      lead_time_hours:document.getElementById("opsLeadTime").value===""?null:Number(document.getElementById("opsLeadTime").value),
      is_preferred:document.getElementById("opsPreferredSupplier").checked,
      input_schema:inputSchema,
      notes:document.getElementById("opsSupplierProductNotes").value});
    message.textContent="تم حفظ ربط المورد وحقول البيانات المطلوبة للطلب.";
    await loadAdminPanel("suppliers");
  }catch(error){message.textContent="تعذر حفظ الربط: "+error.message;}
}
async function opsUpdateOrder(orderId){
  const status=document.getElementById("opsOrderStatus_"+orderId).value;
  const message=document.getElementById("opsOrderMessage_"+orderId).value.trim();
  if(!confirm("تأكيد تحديث حالة الطلب؟"))return;
  try{
    await callAdminApi("POST",{action:"order_status_update",order_id:orderId,new_status:status,customer_message:message});
    document.getElementById("adminMessage").textContent="تم تحديث حالة الطلب وتسجيل الحدث.";
    await loadAdminPanel("orders");
  }catch(error){document.getElementById("adminMessage").textContent="تعذر تحديث الطلب: "+error.message;}
}
async function opsAdjustLoyalty(){
  const customer=document.getElementById("opsLoyaltyCustomer").value;
  const delta=Number(document.getElementById("opsPointsDelta").value);
  const reason=document.getElementById("opsPointsReason").value.trim();
  const message=document.getElementById("opsLoyaltyMessage");
  if(!customer||!Number.isInteger(delta)||delta===0||reason.length<2){message.textContent="اختر زبوناً وأدخل نقاطاً صحيحة وسبب التعديل.";return;}
  if(!confirm("تأكيد "+(delta>0?"إضافة ":"خصم ")+Math.abs(delta)+" نقطة؟"))return;
  try{
    const result=await callAdminApi("POST",{action:"loyalty_adjust",target_user_id:customer,points_delta:delta,description:reason});
    message.textContent="تم تحديث النقاط. الرصيد الجديد: "+result.loyalty.points_balance;
    document.getElementById("opsPointsDelta").value="";
    document.getElementById("opsPointsReason").value="";
    await loadAdminPanel("loyalty");
  }catch(error){message.textContent="تعذر تعديل النقاط: "+error.message;}
}


function filterMyOrders(){
  const box=document.getElementById("customerOrdersList");
  if(!box)return;
  const query=(document.getElementById("customerOrderSearch")?.value||"").trim().toLocaleLowerCase();
  const status=document.getElementById("customerOrderStatusFilter")?.value||"all";
  const cards=[...box.querySelectorAll(".customer-order-card")];
  let visible=0;
  cards.forEach(card=>{
    const matchesText=!query||(card.dataset.orderSearch||card.textContent.toLocaleLowerCase()).includes(query);
    const matchesStatus=status==="all"||card.dataset.orderStatus===status;
    card.hidden=!(matchesText&&matchesStatus);
    if(!card.hidden)visible++;
  });
  const count=document.getElementById("customerOrderFilterCount");
  if(count)count.textContent=cards.length
    ? "عرض "+visible+" من أصل "+cards.length+" طلب"
    : "";
}

async function loadMyOrders(){
  const box=document.getElementById("customerOrdersList");
  if(!box||!currentUser)return;
  box.textContent="جاري تحميل طلباتك...";
  const labels={pending:"قيد المراجعة",processing:"قيد التنفيذ",awaiting_supplier:"بانتظار المورد",completed:"مكتمل",rejected:"مرفوض",cancelled:"ملغي"};
  const statusTone={pending:"pending",processing:"active",awaiting_supplier:"active",completed:"done",rejected:"failed",cancelled:"failed"};
  try{
    const {data:orders,error}=await sb.from("orders")
      .select("id,product_code,player_id,quantity,status,created_at,total_price_usd,total_price_syp")
      .eq("user_id",currentUser.id)
      .order("created_at",{ascending:false})
      .limit(50);
    if(error)throw error;
    box.replaceChildren();
    if(!orders?.length){
      const summary=document.getElementById("customerOrderSummary");
      if(summary){
        summary.replaceChildren();
        [["كل الطلبات","0"],["قيد التنفيذ","0"],["مكتملة","0"]].forEach(([label,value])=>{
          const stat=opsNode("div","customer-order-stat");
          stat.append(opsNode("span","",label),opsNode("strong","",value));
          summary.appendChild(stat);
        });
      }
      const count=document.getElementById("customerOrderFilterCount");
      if(count)count.textContent="";
      box.textContent="ما عندك طلبات مسجلة حالياً. لما تنشئ أول طلب، رح تلاقي تفاصيله وتحديثاته هون.";
      return;
    }
    const orderIds=orders.map(order=>order.id);
    const {data:events,error:eventError}=await sb.from("order_status_events")
      .select("id,order_id,old_status,new_status,customer_message,created_at")
      .in("order_id",orderIds)
      .order("created_at",{ascending:true});
    if(eventError)throw eventError;
    const eventsByOrder=new Map();
    (events||[]).forEach(event=>{
      if(!eventsByOrder.has(event.order_id))eventsByOrder.set(event.order_id,[]);
      eventsByOrder.get(event.order_id).push(event);
    });
    const summary=document.getElementById("customerOrderSummary");
    if(summary){
      const active=orders.filter(order=>["pending","processing","awaiting_supplier"].includes(order.status)).length;
      const completed=orders.filter(order=>order.status==="completed").length;
      summary.replaceChildren();
      [["كل الطلبات",orders.length],["قيد التنفيذ",active],["مكتملة",completed]].forEach(([label,value])=>{
        const stat=opsNode("div","customer-order-stat");
        stat.append(opsNode("span","",label),opsNode("strong","",String(value)));
        summary.appendChild(stat);
      });
    }
    orders.forEach(order=>{
      const card=opsNode("article","ops-item customer-order-card");
      card.dataset.orderStatus=order.status||"";
      card.dataset.orderSearch=[order.id,order.id.slice(0,8),order.product_code,order.player_id||""].join(" ").toLocaleLowerCase();
      card.dataset.notificationEntityId=order.id;
      const top=opsNode("div","customer-order-top");
      top.append(
        opsNode("strong","","طلب #"+order.id.slice(0,8)),
        opsNode("span","order-status-pill "+(statusTone[order.status]||"pending"),labels[order.status]||order.status)
      );
      card.appendChild(top);
      card.append(opsNode("div","","المنتج: "+opsText(order.product_code)+" | الكمية: "+order.quantity));
      if(order.player_id)card.append(opsNode("div","","معرّف اللاعب: "+opsText(order.player_id)));
      card.append(opsNode("div","ops-muted","تاريخ الطلب: "+opsDate(order.created_at)));
      if(order.total_price_usd!==null||order.total_price_syp!==null){
        const totals=[];
        if(order.total_price_usd!==null)totals.push(opsMoney(order.total_price_usd,"USD"));
        if(order.total_price_syp!==null)totals.push(opsMoney(order.total_price_syp,"SYP"));
        card.append(opsNode("div","ops-muted","إجمالي الطلب: "+totals.join(" | ")));
      }
      const timeline=opsNode("div","order-timeline");
      timeline.appendChild(opsNode("strong","","سجل متابعة الطلب"));
      const history=eventsByOrder.get(order.id)||[];
      if(!history.length){
        timeline.appendChild(opsNode("div","ops-muted","تم استلام الطلب. سيظهر هنا كل تحديث جديد."));
      }else{
        history.forEach((event,index)=>{
          const item=opsNode("div","order-timeline-item");
          item.appendChild(opsNode("span","order-timeline-dot "+(index===history.length-1?"current":"")));
          const content=opsNode("div","order-timeline-content");
          content.append(
            opsNode("strong","",labels[event.new_status]||event.new_status),
            opsNode("time","ops-muted",opsDate(event.created_at))
          );
          if(event.customer_message)content.appendChild(opsNode("p","",event.customer_message));
          item.appendChild(content);
          timeline.appendChild(item);
        });
      }
      card.appendChild(timeline);
      box.appendChild(card);
    });
    filterMyOrders();
  }catch(error){
    const summary=document.getElementById("customerOrderSummary");
    if(summary)summary.replaceChildren();
    box.textContent="تعذر تحميل الطلبات حالياً. حاول التحديث مرة أخرى.";
    console.error("Baran order tracking:",error);
  }
}
async function loadMyRewards(){
  const balanceBox=document.getElementById("customerLoyaltyBalance");
  const historyBox=document.getElementById("customerLoyaltyHistory");
  const tierBox=document.getElementById("customerLoyaltyTier");
  if(!balanceBox||!historyBox||!currentUser)return;
  balanceBox.textContent="جاري تحميل رصيد النقاط...";
  if(tierBox)tierBox.textContent="جاري تحميل مستوى عضويتك...";
  try{
    const [{data:account,error},{data:history,error:historyError},{data:tiers,error:tiersError}]=await Promise.all([
      sb.from("customer_loyalty").select("points_balance,lifetime_earned,updated_at").eq("user_id",currentUser.id).maybeSingle(),
      sb.from("loyalty_transactions").select("points,transaction_type,description,created_at")
        .eq("user_id",currentUser.id).order("created_at",{ascending:false}).limit(50),
      sb.from("loyalty_tiers").select("tier_code,tier_name,min_lifetime_points,sort_order,badge_emoji,benefits")
        .eq("is_active",true).order("sort_order",{ascending:true})
    ]);
    if(error)throw error;if(historyError)throw historyError;if(tiersError)throw tiersError;
    const lifetime=Number(account?.lifetime_earned||0);
    const ordered=Array.isArray(tiers)?tiers:[];
    const current=[...ordered].reverse().find(t=>lifetime>=Number(t.min_lifetime_points))||ordered[0];
    const next=ordered.find(t=>Number(t.min_lifetime_points)>lifetime);
    if(tierBox){
      tierBox.replaceChildren();
      const head=opsNode("div","ops-muted","مستوى عضويتك في BARAN VIP");
      const name=opsNode("div","ops-value",(current?.badge_emoji||"⭐")+" "+(current?.tier_name||"برونزي"));
      const progress=opsNode("div","ops-muted",next
        ? "تحتاج "+Math.max(0,Number(next.min_lifetime_points)-lifetime).toLocaleString("en-US")+" نقطة مكتسبة للوصول إلى "+next.tier_name
        : "وصلت إلى أعلى مستوى عضوية!");
      tierBox.append(head,name,progress);
      if(current?.benefits?.length){
        const benefits=opsNode("div","ops-list");
        current.benefits.forEach(item=>benefits.appendChild(opsNode("div","ops-muted","✓ "+item)));
        tierBox.appendChild(benefits);
      }
      if(next){
        const track=opsNode("div","ops-muted","التقدم: "+Math.min(100,Math.floor(lifetime/Math.max(1,Number(next.min_lifetime_points))*100))+"%");
        tierBox.appendChild(track);
      }
    }
    balanceBox.replaceChildren();
    balanceBox.append(opsNode("div","ops-muted","رصيد نقاطك الحالي"),
      opsNode("div","ops-value",Number(account?.points_balance||0).toLocaleString("en-US")+" نقطة"),
      opsNode("div","ops-muted","إجمالي النقاط المكتسبة: "+lifetime.toLocaleString("en-US")),
      opsNode("div","ops-muted","كل 1,000 نقطة = قسيمة 1$. اكتساب النقاط يتضاعف حسب مستوى VIP، بسقف ربح يبدأ من 5% في Bronze ويصل إلى 10% في Platinum حسب مستوى VIP."));
    historyBox.replaceChildren();
    if(!history?.length){historyBox.textContent="لا توجد حركات نقاط مسجلة حتى الآن.";return;}
    history.forEach(item=>{
      const card=opsNode("div","ops-item");
      const sign=item.transaction_type==="redeem"?"−":"+";
      card.append(opsNode("strong","",sign+Number(item.points).toLocaleString("en-US")+" نقطة"));
      card.append(opsNode("div","",item.description));
      card.append(opsNode("div","ops-muted",opsDate(item.created_at)));
      historyBox.appendChild(card);
    });
  }catch(error){
    balanceBox.textContent="تعذر تحميل النقاط: "+error.message;
    if(tierBox)tierBox.textContent="تعذر تحميل مستوى العضوية.";
    historyBox.replaceChildren();
  }
}

async function opsSaveFulfillment(orderId){
  const supplier=document.getElementById("opsFulfillmentSupplier_"+orderId).value||null;
  const reference=document.getElementById("opsFulfillmentRef_"+orderId).value.trim();
  const status=document.getElementById("opsFulfillmentStatus_"+orderId).value;
  const notes=document.getElementById("opsFulfillmentNotes_"+orderId).value.trim();
  const costInput=document.getElementById("opsFulfillmentCost_"+orderId).value;
  const cost=costInput===""?null:Number(costInput);
  const costCurrency=document.getElementById("opsFulfillmentCostCurrency_"+orderId).value;
  if(cost!==null&&(!Number.isFinite(cost)||cost<0)){
    document.getElementById("adminMessage").textContent="أدخل تكلفة مورد صحيحة أو اتركها فارغة.";
    return;
  }
  try{
    await callAdminApi("POST",{action:"order_fulfillment_update",order_id:orderId,
      supplier_id:supplier,supplier_reference:reference,supplier_status:status,internal_notes:notes,
      supplier_unit_cost:cost,supplier_cost_currency:costCurrency});
    document.getElementById("adminMessage").textContent="تم حفظ متابعة المورد (معلومات داخلية).";
    await loadAdminPanel("orders");
  }catch(error){document.getElementById("adminMessage").textContent="تعذر حفظ متابعة المورد: "+error.message;}
}

function renderOpsAuditLog(rows){
  const box=document.getElementById("opsAuditLog");if(!box)return;box.replaceChildren();
  if(!rows.length){box.textContent="لا توجد عمليات إدارية مسجلة بعد.";return;}
  rows.forEach(item=>{
    const card=opsNode("div","ops-item");
    card.append(opsNode("strong","",item.action));
    card.append(opsNode("div","ops-muted","النوع: "+opsText(item.entity_type)+" | المعرّف: "+opsText(item.entity_id)));
    card.append(opsNode("div","ops-muted","المدير: "+opsText(item.admin_id)+" | "+opsDate(item.created_at)));
    if(item.details)card.append(opsNode("div","ops-muted",JSON.stringify(item.details)));
    box.appendChild(card);
  });
}


/* BARAN promotions manager — isolated from all assistant and finance workflows */
let baranPromotionsCache={products:[],coupons:[],campaigns:[]};
function promoSelectedProducts(prefix){
  return Array.from(document.querySelectorAll('input[name="'+prefix+'"]:checked')).map(el=>el.value);
}
function promoRenderProducts(rows){
  ["promoCouponProducts","promoCampaignProducts"].forEach((id,index)=>{
    const box=document.getElementById(id);if(!box)return;box.replaceChildren();
    const group=index===0?"promoCouponProduct":"promoCampaignProduct";
    if(!rows.length){box.textContent="لا توجد منتجات فعالة حالياً.";return;}
    rows.forEach(p=>{
      const label=document.createElement("label");label.className="ops-muted";label.style.display="flex";label.style.gap="8px";label.style.alignItems="center";
      const input=document.createElement("input");input.type="checkbox";input.name=group;input.value=p.product_code;
      const span=document.createElement("span");span.textContent=(p.name||p.product_code)+" · "+p.category;
      label.append(input,span);box.appendChild(label);
    });
  });
}
function promoDateValue(id){
  const value=document.getElementById(id)?.value;
  return value?new Date(value).toISOString():null;
}
function promoMessage(id,message,isError=false){
  const el=document.getElementById(id);if(el){el.textContent=message;el.style.color=isError?"#ff9b9b":"#b9e8c9";}
}
function promoCouponTypeChanged(){
  const fixed=document.getElementById("promoCouponType")?.value==="fixed";
  document.getElementById("promoCouponCurrencyWrap")?.classList.toggle("hidden",!fixed);
}
async function baranPromotionsRpc(action,payload={}){
  if(typeof sb==="undefined"||!currentUser)throw new Error("سجّل الدخول بحساب الإدارة أولاً.");
  const {data,error}=await sb.rpc("baran_admin_promotions",{p_action:action,p_payload:payload});
  if(error)throw error;return data||{};
}
async function loadBaranPromotionsManager(){
  const couponsBox=document.getElementById("promoCouponsList");
  if(!couponsBox)return;
  couponsBox.textContent="جاري تحميل بيانات العروض...";
  try{
    const data=await baranPromotionsRpc("list");
    baranPromotionsCache={products:data.products||[],coupons:data.coupons||[],campaigns:data.campaigns||[]};
    promoRenderProducts(baranPromotionsCache.products);
    promoRenderSavedLists();
    promoCouponTypeChanged();
  }catch(error){
    couponsBox.textContent="تعذر تحميل القسم: "+(error.message||"تحقق من صلاحية حساب الإدارة.");
    const campaigns=document.getElementById("promoCampaignsList");if(campaigns)campaigns.textContent="تعذر تحميل البيانات.";
  }
}
function promoRenderSavedLists(){
  const coupons=document.getElementById("promoCouponsList");
  const campaigns=document.getElementById("promoCampaignsList");
  if(coupons){coupons.replaceChildren();if(!baranPromotionsCache.coupons.length)coupons.textContent="لا توجد كوبونات محفوظة.";
    baranPromotionsCache.coupons.forEach(c=>{
      const card=opsNode("article","ops-card");
      card.append(opsNode("strong","",c.code+" — "+c.title),opsNode("p","",c.discount_type==="percent"?(c.discount_value+"% خصم"):(c.discount_value+" "+(c.currency||""))),
        opsNode("div","ops-muted","المنتجات: "+(c.product_codes||[]).join("، ")+" | الاستخدامات: "+c.redeemed_count+" | "+(c.is_active?"مفعّل":"مسودة غير مفعّلة")));
      coupons.appendChild(card);
    });
  }
  if(campaigns){campaigns.replaceChildren();if(!baranPromotionsCache.campaigns.length)campaigns.textContent="لا توجد عروض محفوظة.";
    baranPromotionsCache.campaigns.forEach(c=>{
      const card=opsNode("article","ops-card");
      card.append(opsNode("strong","",c.title),opsNode("p","",c.description||""),
        opsNode("div","ops-muted","المنتجات: "+(c.product_codes||[]).join("، ")+" | الحالة: "+c.status));
      const actions=opsNode("div","ops-actions");
      [["draft","مسودة"],["published","نشر العرض"],["paused","إيقاف"]].forEach(([status,label])=>{
        const button=opsNode("button","secondary",label);button.type="button";button.disabled=c.status===status;
        button.onclick=async()=>{button.disabled=true;try{await baranPromotionsRpc("campaign_status",{id:c.id,status});await loadBaranPromotionsManager();}catch(e){button.disabled=false;alert("تعذر تحديث العرض: "+(e.message||""));}};
        actions.appendChild(button);
      });
      card.appendChild(actions);campaigns.appendChild(card);
    });
  }
}
async function saveBaranCouponDraft(){
  const message="promoCouponMessage";
  try{
    const payload={code:document.getElementById("promoCouponCode").value.trim().toUpperCase(),title:document.getElementById("promoCouponTitle").value.trim(),
      description:document.getElementById("promoCouponDescription").value.trim(),discount_type:document.getElementById("promoCouponType").value,
      discount_value:document.getElementById("promoCouponValue").value,currency:document.getElementById("promoCouponCurrency").value,
      min_order_amount:document.getElementById("promoCouponMin").value,max_redemptions:document.getElementById("promoCouponLimit").value,
      per_user_limit:document.getElementById("promoCouponUserLimit").value,starts_at:promoDateValue("promoCouponStart"),ends_at:promoDateValue("promoCouponEnd"),
      product_codes:promoSelectedProducts("promoCouponProduct")};
    await baranPromotionsRpc("save_coupon",payload);
    promoMessage(message,"تم حفظ الكوبون كمسودة غير مفعّلة. لم يُطبّق أي خصم.");
    ["promoCouponCode","promoCouponTitle","promoCouponDescription","promoCouponValue","promoCouponLimit","promoCouponStart","promoCouponEnd"].forEach(id=>{const el=document.getElementById(id);if(el)el.value="";});
    document.querySelectorAll('input[name="promoCouponProduct"]').forEach(el=>el.checked=false);
    await loadBaranPromotionsManager();
  }catch(error){promoMessage(message,error.message||"تعذر حفظ الكوبون.",true);}
}
async function saveBaranCampaignDraft(){
  const message="promoCampaignMessage";
  try{
    const payload={title:document.getElementById("promoCampaignTitle").value.trim(),badge_text:document.getElementById("promoCampaignBadge").value.trim(),
      description:document.getElementById("promoCampaignDescription").value.trim(),starts_at:promoDateValue("promoCampaignStart"),
      ends_at:promoDateValue("promoCampaignEnd"),priority:document.getElementById("promoCampaignPriority").value,
      product_codes:promoSelectedProducts("promoCampaignProduct")};
    await baranPromotionsRpc("save_campaign",payload);
    promoMessage(message,"تم حفظ العرض كمسودة. لا يوجد خصم مالي مرتبط به.");
    ["promoCampaignTitle","promoCampaignDescription","promoCampaignStart","promoCampaignEnd"].forEach(id=>{const el=document.getElementById(id);if(el)el.value="";});
    document.querySelectorAll('input[name="promoCampaignProduct"]').forEach(el=>el.checked=false);
    await loadBaranPromotionsManager();
  }catch(error){promoMessage(message,error.message||"تعذر حفظ العرض.",true);}
}


let homscardCatalogCache=[];
let homscardLastAuditRows=[];
let homscardRequestBusy=false;
let homscardAuditRunId=null;
function renderHomsCardCatalog(){
  const toolsBox=document.getElementById('opsHomsCatalogTools');
  const results=document.getElementById('opsHomsCatalogResults');
  const count=document.getElementById('opsHomsCatalogCount');
  const search=document.getElementById('opsHomsCatalogSearch');
  const category=document.getElementById('opsHomsCatalogCategory');
  const availability=document.getElementById('opsHomsCatalogAvailability');
  const typeFilter=document.getElementById('opsHomsCatalogType');
  if(!toolsBox||!results||!count||!search||!category||!availability)return;
  toolsBox.classList.remove('hidden');
  const term=String(search.value||'').trim().toLocaleLowerCase();
  const selectedCategory=category.value;
  const selectedAvailability=availability.value;
  const selectedType=typeFilter?.value||"";
  const filtered=homscardCatalogCache.filter(p=>{
    const haystack=[p.name,p.category,p.code,p.product_code,p.id].map(v=>String(v??'')).join(' ').toLocaleLowerCase();
    if(term&&!haystack.includes(term))return false;
    if(selectedCategory&&String(p.category??'')!==selectedCategory)return false;
    if(selectedAvailability==='available'&&p.available!==true)return false;
    if(selectedAvailability==='unavailable'&&p.available!==false)return false;
    if(selectedType){
      const audit=homscardAutoAuditOne(p);
      if(audit.kind!==selectedType)return false;
    }
    return true;
  });
  count.textContent='عرض '+filtered.length+' من أصل '+homscardCatalogCache.length+' منتج'+(selectedType?' · حسب التصنيف المبدئي':'');
  results.replaceChildren();
  if(!filtered.length){results.appendChild(opsNode('div','homscard-empty','ما لقينا منتجات مطابقة. جرّب كلمة بحث أو تصنيفاً آخر.'));return;}
  const fragment=document.createDocumentFragment();
  filtered.forEach(p=>{
    const row=opsNode('article','homscard-product-row');
    const info=opsNode('div','');
    info.appendChild(opsNode('div','homscard-product-name',opsText(p.name)));
    info.appendChild(opsNode('div','homscard-product-meta','التصنيف: '+opsText(p.category)+(p.code||p.product_code?' | الرمز: '+opsText(p.code||p.product_code):'')));
    info.appendChild(opsNode('div','homscard-product-state'+(p.available?'':' unavailable'),p.available===true?'متوفر':p.available===false?'غير متوفر':'حالة API غير معروفة'));
    if(p.image){const image=document.createElement("img");image.src=p.image;image.alt=String(p.name||"");image.loading="lazy";image.referrerPolicy="no-referrer";image.className="homscard-product-image";info.appendChild(image);}
    if(p.page_availability&&p.page_availability!=="unknown")info.appendChild(opsNode("div","homscard-product-meta","حالة صفحة المورد: "+(p.page_availability==="unavailable"?"غير متاح":"متاح")));
    if(p.page_images?.length){const pageImages=opsNode("div","homscard-product-meta","صور صفحة المورد: "+p.page_images.length);info.appendChild(pageImages);}
    const metadata=opsNode('details','homscard-product-meta');
    metadata.appendChild(opsNode('summary','','تفاصيل نوع المنتج والطلب'));
    const formatCatalogValue=value=>{
      if(value===null||value===undefined||value==='')return 'غير متوفر في بيانات المورد';
      let formatted;
      try{formatted=typeof value==='string'?value:JSON.stringify(value);}catch(_){formatted=String(value);}
      return String(formatted).slice(0,1200);
    };
    metadata.append(
      opsNode('div','homscard-product-meta','معرّف المورد: '+opsText(p.id)),
      opsNode('div','homscard-product-meta','نوع المنتج: '+formatCatalogValue(p.product_type)),
      opsNode('div','homscard-product-meta','خيارات الكمية qty_values: '+formatCatalogValue(p.qty_values)),
      opsNode('div','homscard-product-meta','البيانات المطلوبة params: '+formatCatalogValue(p.params))
    );
    info.appendChild(metadata);
    if(p.page_description||p.page_text||p.page_images?.length){
      const pageDetails=opsNode("details","homscard-product-meta");
      pageDetails.appendChild(opsNode("summary","","تفاصيل صفحة حمص كارد الكاملة"));
      if(p.page_description)pageDetails.appendChild(opsNode("div","homscard-product-meta","الوصف: "+p.page_description));
      if(p.page_text)pageDetails.appendChild(opsNode("div","homscard-product-meta","النص المستخرج: "+p.page_text));
      if(p.page_images?.length){
        const gallery=opsNode("div","homscard-page-image-gallery");
        p.page_images.slice(0,12).forEach((src,index)=>{
          const image=document.createElement("img");image.src=src;image.alt=String(p.name||"")+" — صورة "+(index+1);image.loading="lazy";image.referrerPolicy="no-referrer";image.className="homscard-page-image";
          gallery.appendChild(image);
        });
        pageDetails.appendChild(gallery);
      }
      if(p.page_error)pageDetails.appendChild(opsNode("div","homscard-product-meta","ملاحظة الاستخراج: "+p.page_error));
      info.appendChild(pageDetails);
    }
    row.append(info,opsNode('div','homscard-product-price',opsText(p.price)+' USD'));
    fragment.appendChild(row);
  });
  results.appendChild(fragment);
}

function homscardAutoAuditParse(value){
  if(value===null||value===undefined||value==="")return null;
  if(typeof value!=="string")return value;
  try{return JSON.parse(value);}catch(_){return value;}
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
  const saved=new Map((data.data||[]).filter(row=>row.page_status==="success"&&row.page_data?.extraction_status==="extracted").map(row=>[String(row.product_id),row.page_data]));
  let restored=0;
  for(const product of homscardCatalogCache){
    const page=saved.get(String(product.id));
    if(!page)continue;
    // Preserve current API catalog fields; only restore verified public-page data.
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
  const status=document.getElementById("opsHomsAgreedPageAuditTopStatus")||document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsAgreedPageAuditTopButton")||document.getElementById("opsHomsAgreedPageAuditButton");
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
async function homscardInspectSyriatelPackagePages(){
  const status=document.getElementById("opsHomsAutoAuditStatus");
  const button=document.getElementById("opsHomsSyriatelPackageAuditButton");
  const output=document.getElementById("opsHomsTelecomPageAuditResults");
  if(button)button.disabled=true;
  if(output)output.replaceChildren();
  try{
    if(status)status.textContent="جارٍ تحديد باقات سيريتل من سجل الكتالوج المحفوظ فقط؛ سيتم استثناء الفواتير وسيريتل كاش…";
    const {data:audit,error:auditError}=await sb.functions.invoke("baran-homscard-connector",{body:{action:"get_latest_audit"}});
    if(auditError||!audit?.success||!Array.isArray(audit.data))throw new Error(audit?.error||auditError?.message||"تعذر قراءة سجل التدقيق المحفوظ");
    const products=audit.data.map(row=>({...row.product_data,id:String(row.product_id)})).filter(product=>{
      const identity=String(product.name||"")+" "+String(product.category||"");
      return /^\d{1,10}$/.test(String(product.id)) &&
        /سيريتل|سيرياتيل|syriatel/i.test(identity) &&
        String(product.product_type||"").toLowerCase()==="package" &&
        !/فواتير|كاش|cash|invoice/i.test(String(product.name||""));
    });
    const unique=[...new Map(products.map(product=>[String(product.id),product])).values()];
    if(!unique.length)throw new Error("لم تُعثر على باقات سيريتل مؤكدة في سجل الكتالوج المحفوظ؛ لم يتم الاتصال بصفحات المورد.");
    const batches=[];
    for(let i=0;i<unique.length;i+=20)batches.push(unique.slice(i,i+20));
    if(status)status.textContent="تم تحديد "+unique.length+" باقة سيريتل. جارٍ فحص الصفحات على دفعات صغيرة؛ لا فواتير ولا كاش ولا طلبات شراء…";
    const pageById=new Map();
    for(const batch of batches){
      const {data:pages,error}=await sb.functions.invoke("baran-homscard-connector",{
        body:{action:"product_pages",products_id:batch.map(product=>String(product.id))}
      });
      if(error||!pages?.success||!Array.isArray(pages.data))throw new Error(pages?.error||error?.message||"تعذر جلب صفحات باقات سيريتل");
      pages.data.forEach(page=>pageById.set(String(page.id),page));
    }
    const inspected=unique.map(product=>{
      const page=pageById.get(String(product.id));
      const text=String(page?.text||"");
      const extraction=page?.extraction_status||page?.page_status||"unverified";
      return {
        ...product,
        page_title:page?.title||"",
        page_description:page?.description||"",
        page_text:text,
        page_images:Array.isArray(page?.images)?page.images:[],
        page_availability:page?.availability||"unknown",
        page_extraction_status:extraction,
        page_status:page?.success===true&&extraction==="extracted"?"success":"failed",
        page_error:page?.error||page?.extraction_note||(!page?"لم يرجع الموصل نتيجة لهذا المعرّف":"")
      };
    });
    const runId=crypto.randomUUID();
    const auditRows=inspected.map(product=>{
      const result=homscardAutoAuditOne(product);
      return {
        product_id:String(product.id),product_name:String(product.name||product.id).slice(0,500),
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
    if(saveError||!saved?.success)throw new Error(saved?.error||saveError?.message||"تعذر حفظ تدقيق باقات سيريتل");
    const available=inspected.filter(product=>product.page_availability==="available").length;
    const unavailable=inspected.filter(product=>product.page_availability==="unavailable").length;
    const unknown=inspected.length-available-unavailable;
    const success=inspected.filter(product=>product.page_status==="success").length;
    const failed=inspected.length-success;
    const targetPattern=/player\s*id|معرّف اللاعب|ايدي اللاعب|رقم الهاتف|phone\s*number|mobile\s*number/i;
    const targetFound=inspected.filter(product=>targetPattern.test(product.page_text)).length;
    if(output){
      output.replaceChildren();
      output.appendChild(opsNode("p","ops-muted","تدقيق باقات سيريتل فقط. استُبعدت فواتير سيريتل SKU 625 وسيريتل كاش SKU 627 وأي منتج ليس من نوع package."));
      inspected.forEach(product=>{
        output.appendChild(opsNode("div","ops-item",
          String(product.name||product.id)+" · SKU "+product.id+
          " · الصفحة: "+(product.page_status==="success"?"مستخرجة":"فشل الاستخراج")+
          " · التوفر بالصفحة: "+product.page_availability+
          " · الاستهداف: "+(targetPattern.test(product.page_text)?"ظاهر":"غير مؤكد")));
      });
    }
    if(status)status.textContent="اكتمل تدقيق باقات سيريتل: "+success+"/"+inspected.length+" صفحة مستخرجة، "+failed+" فشل؛ متاح حسب الصفحة "+available+"، غير متاح "+unavailable+"، غير محسوم "+unknown؛" .replace("؛","")+"؛ حقل الهاتف/الاستهداف ظاهر في "+targetFound+" صفحة. حُفظت النتائج بسجل مستقل. لم يُنفذ شراء أو شحن أو خصم.";
  }catch(error){
    console.error("[HomsCard Syriatel package page audit]",error);
    if(status)status.textContent="توقف تدقيق باقات سيريتل: "+(error?.message||"خطأ غير معروف")+". لم يتم إنشاء أي طلب أو شحن أو خصم.";
  }finally{
    if(button)button.disabled=false;
  }
}
window.homscardInspectSyriatelPackagePages=homscardInspectSyriatelPackagePages;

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
  set("homscardConnectionStatus",state.connectionStatus==="connected"?"متصل · آخر فحص ناجح":state.connectionStatus==="error"?"فشل آخر فحص":"لم يتم التحقق بعد");
  set("homscardBalanceValue",state.balance!==undefined&&state.balance!==null?opsText(state.balance)+" "+opsText(state.currency||"USD"):"لم يتم الفحص");
  set("homscardDiscountValue",state.discount!==undefined&&state.discount!==null?opsText(state.discount)+"%":"لم يتم الفحص");
  set("homscardProfileCheckedAt",date(state.profileCheckedAt));
  set("homscardCatalogSyncedAt",date(state.catalogSyncedAt));
  set("homscardConnectionDetail",state.connectionStatus==="error"?"سبب آخر فشل: "+opsText(state.lastError||"غير محدد"):state.connectionStatus==="connected"?"آخر اتصال ناجح مؤكد من واجهة المورد.":"بانتظار أول فحص للحساب أو الكتالوج.");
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
      const review=rows.filter(p=>{try{return homscardAutoAuditOne(p).needsReview;}catch(_){return false;}}).length;
      summary.textContent="الكتالوج: "+rows.length+" منتج | متوفر: "+available+" | غير متوفر: "+unavailable+" | حالة غير معروفة: "+unknown+" | سعر صفر/غير موجب: "+zeroPrice+" | يحتاج مراجعة: "+review;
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
  let syriatelButton=document.getElementById("opsHomsSyriatelPackageAuditButton");
  if(!syriatelButton){syriatelButton=opsNode("button","secondary full","📱 تدقيق صفحات باقات سيريتل فقط (استثناء الفواتير والكاش)");syriatelButton.id="opsHomsSyriatelPackageAuditButton";panel.appendChild(syriatelButton);}
  syriatelButton.type="button";
  syriatelButton.onclick=homscardInspectSyriatelPackagePages;
  syriatelButton.disabled=false;
  let status=document.getElementById("opsHomsAutoAuditStatus");
  if(!status){status=opsNode("div","ops-muted","تدقيق صفحات الاتصالات المحددة فقط؛ لا يتم تحميل الكتالوج أو تنفيذ طلبات.");status.id="opsHomsAutoAuditStatus";panel.appendChild(status);}
  status.setAttribute("role","status");
  status.setAttribute("aria-live","polite");
  let output=document.getElementById("opsHomsTelecomPageAuditResults");
  if(!output){output=opsNode("div","ops-list");output.id="opsHomsTelecomPageAuditResults";panel.appendChild(output);}
}
function homscardInitSupplierSnapshot(){
  homscardRenderSupplierSnapshot();
  homscardEnsureTelecomPageAuditUi();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",homscardInitSupplierSnapshot,{once:true});
else homscardInitSupplierSnapshot();

async function opsTestHomsCard(action){
  if(homscardRequestBusy)return;
  homscardRequestBusy=true;
  const message=document.getElementById('opsApiMessage');
  const output=document.getElementById('opsHomsCardResult');
  ["opsHomsProfileButton","opsHomsProductsButton"].forEach(id=>{const b=document.getElementById(id);if(b)b.disabled=true;});
  if(message)message.textContent=action==='profile'?'جاري فحص اتصال حمص كارد وقراءة الحساب...':'جاري جلب كتالوج حمص كارد للمعاينة فقط...';
  if(output)output.replaceChildren(opsNode('div','ops-muted','جارٍ الاتصال بالمورد…'));
  try{
    const {data,error}=await sb.functions.invoke('baran-homscard-connector',{body:action==="products"?{action,available_only:false}:{action}});
    if(error)throw new Error(error.message||'تعذر الاتصال بالدالة.');
    if(!data?.success)throw new Error(data?.error||'لم ينجح فحص المورد.');
    if(output)output.replaceChildren();
    if(action==='profile'){
      const p=data.data||{};
      if(output)output.append(opsNode('strong','','اتصال حمص كارد ناجح'),opsNode('div','ops-muted','الرصيد: '+opsText(p.balance)+' '+opsText(p.currency)),opsNode('div','ops-muted','خصم الحساب: '+opsText(p.discount)+'%'),opsNode('div','ops-muted','الحساب: '+opsText(p.name)));
      homscardSupplierSnapshotWrite({connectionStatus:"connected",balance:p.balance,currency:p.currency,discount:p.discount,profileCheckedAt:new Date().toISOString()});
      if(message)message.textContent='تم فحص الملف الشخصي بنجاح. لم يتم إنشاء أي طلب.';
    }else{
      homscardCatalogCache=Array.isArray(data.data)?data.data:[];
      homscardSupplierSnapshotWrite({connectionStatus:"connected",catalogCount:homscardCatalogCache.length,catalogSyncedAt:new Date().toISOString()});
      homscardAuditRunId=crypto.randomUUID();
      if(output)output.appendChild(opsNode('strong','','تم استرجاع '+homscardCatalogCache.length+' منتج من حمص كارد.'));
      initHomsCardCatalogFilters(homscardCatalogCache);
      if(message)message.textContent='تم جلب الكتالوج بنجاح. استخدم البحث والتصنيفات لمراجعة المنتجات؛ لم يتم استيراد أو تعديل أي منتج.';
      if(homscardCatalogCache.length)homscardRunAutomaticAudit();
      else{
        const status=document.getElementById("opsHomsAutoAuditStatus");
        if(status)status.textContent="نجح الاتصال لكن المورد لم يُرجع منتجات في هذه المرة.";
      }
    }
  }catch(error){
    const errorText='تعذر فحص حمص كارد: '+(error?.message||'خطأ غير معروف');
    homscardSupplierSnapshotWrite({connectionStatus:"error",lastErrorAt:new Date().toISOString(),lastError:error?.message||"خطأ غير معروف"});
    if(message)message.textContent=errorText;
    if(output)output.appendChild(opsNode('div','ops-item',errorText));
  }finally{
    homscardRequestBusy=false;
    ["opsHomsProfileButton","opsHomsProductsButton"].forEach(id=>{const b=document.getElementById(id);if(b)b.disabled=false;});
  }
}
