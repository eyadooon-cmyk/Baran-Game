"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const number = (value, digits = 2) => Number(value || 0).toLocaleString("en-US", {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  const syp = (value) => Number(value || 0).toLocaleString("en-US", {minimumFractionDigits:2,maximumFractionDigits:2}) + " ل.س جديدة";
  const usd = (value) => number(value, 2) + " $";
  let latestPayload = null;

  const style = document.createElement("style");
  style.textContent = [
    
    "#financePricingPolicyMount{min-width:0;max-width:100%;overflow:hidden;line-height:1.65;overflow-wrap:anywhere}",
    "#financePricingPolicyMount .pricing-policy-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:stretch}",
    "#financePricingPolicyMount .pricing-policy-field,#financePricingPolicyMount .pricing-policy-result{min-width:0;max-width:100%;box-sizing:border-box}",
    "#financePricingPolicyMount .pricing-policy-field label{line-height:1.6;min-height:2.8em}",
    "#financePricingPolicyMount .pricing-policy-field input{min-height:44px;border-radius:10px}",
    "#financePricingPolicyMount .pricing-policy-result{padding:14px;overflow-wrap:anywhere;word-break:normal}",
    "#financePricingPolicyMount .pricing-policy-result strong{display:block;color:#f0e4fa;font-size:clamp(15px,3.5vw,19px);line-height:1.5;margin-top:7px;white-space:normal;overflow-wrap:anywhere}",
    "#financePricingPolicyMount .pricing-policy-result p{line-height:1.7;margin:8px 0 0}",
    "#financePricingPolicyMount .pricing-preview-wrap{max-width:100%;overflow-x:auto;overscroll-behavior-inline:contain;margin-top:12px;border:1px solid #40334b;border-radius:12px}",
    "#financePricingPolicyMount table{width:100%;min-width:980px;border-collapse:collapse;font-size:12px}",
    "#financePricingPolicyMount th,#financePricingPolicyMount td{padding:10px;border-bottom:1px solid #40334b;text-align:right;white-space:normal;line-height:1.55;vertical-align:top;overflow-wrap:anywhere}",
    "#financePricingPolicyMount td[dir=ltr]{direction:ltr;unicode-bidi:isolate;text-align:left;white-space:nowrap}",
    "#financePricingPolicyMount .pricing-policy-status{min-height:22px;color:#d7c4e8;font-size:12px;line-height:1.7;margin-top:8px;overflow-wrap:anywhere}",
    "#financePricingPolicyMount .fx-monitor-card{min-width:0;overflow:hidden}",
    "#financePricingPolicyMount .fx-monitor-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}",
    "#financePricingPolicyMount .fx-monitor-stat{min-width:0;overflow-wrap:anywhere}",
    "#financePricingPolicyMount .fx-monitor-stat strong{font-size:clamp(14px,3.2vw,17px);line-height:1.5;overflow-wrap:anywhere}",
    "@media(max-width:620px){#financePricingPolicyMount .pricing-policy-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}}",
    "@media(max-width:420px){#financePricingPolicyMount .pricing-policy-grid{grid-template-columns:minmax(0,1fr)}#financePricingPolicyMount .pricing-policy-field label{min-height:0}}",
    "#financePricingPolicyMount .pricing-policy-field{display:flex;flex-direction:column;gap:6px;min-width:0}",
    "#financePricingPolicyMount .pricing-policy-field label{font-size:12px;color:#cbb8dd}",
    "#financePricingPolicyMount .pricing-policy-field input{width:100%;min-width:0;box-sizing:border-box}",
    "#financePricingPolicyMount .pricing-policy-result{padding:12px;border:1px solid #6a4b82;border-radius:12px;background:#21182b}",
    "#financePricingPolicyMount .pricing-policy-result strong{display:block;color:#f0e4fa;font-size:19px;margin-top:5px}",
    "#financePricingPolicyMount .pricing-preview-wrap{overflow-x:auto;margin-top:12px}",
    "#financePricingPolicyMount table{width:100%;min-width:980px;border-collapse:collapse;font-size:12px}",
    "#financePricingPolicyMount th,#financePricingPolicyMount td{padding:9px;border-bottom:1px solid #40334b;text-align:right;white-space:nowrap}",
    "#financePricingPolicyMount th{background:#211a2b;color:#d7c4e8}",
    "#financePricingPolicyMount .pricing-policy-status{min-height:22px;color:#d7c4e8;font-size:12px;margin-top:8px}",
    "#financePricingPolicyMount .fx-monitor-card{padding:13px;border:1px solid #554365;border-radius:13px;background:#1d1725;margin-bottom:16px}",
    "#financePricingPolicyMount .fx-monitor-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:10px 0}",
    "#financePricingPolicyMount .fx-monitor-stat{padding:10px;border-radius:10px;background:#2a2034;min-width:0}",
    "#financePricingPolicyMount .fx-monitor-stat strong{display:block;font-size:17px;margin-top:5px;color:#f2e8fa}",
    "#financePricingPolicyMount .fx-monitor-meta{font-size:11px;color:#b9a9c7;line-height:1.6}",
    "@media(max-width:500px){#financePricingPolicyMount .fx-monitor-grid{grid-template-columns:1fr 1fr}}",
    "@media(max-width:620px){#financePricingPolicyMount .pricing-policy-grid{grid-template-columns:1fr 1fr}}",
    "@media(max-width:380px){#financePricingPolicyMount .pricing-policy-grid{grid-template-columns:1fr}}"
  ].join("");
  document.head.appendChild(style);

  function renderFxMonitor(data, message) {
    const box = $("financeFxRateMount");
    if (!box) return;
    const state = data?.state || {};
    const snapshots = Array.isArray(data?.snapshots) ? data.snapshots : [];
    const latest = {};
    snapshots.forEach((item) => {
      if (!latest[item.provider] || new Date(item.fetched_at) > new Date(latest[item.provider].fetched_at)) latest[item.provider] = item;
    });
    const liveRows = [latest.Liraty, latest.LiraScope].filter(Boolean);
    const liveFetchedAt = liveRows.length === 2
      ? Math.min(...liveRows.map((item) => new Date(item.fetched_at).getTime()))
      : 0;
    const liveQuotesAgree = liveRows.length === 2 &&
      Number(liveRows[0].sell_old) > 0 && Number(liveRows[1].sell_old) > 0 &&
      Math.abs(Number(liveRows[0].sell_old) - Number(liveRows[1].sell_old)) /
        ((Number(liveRows[0].sell_old) + Number(liveRows[1].sell_old)) / 2) * 100 <= 2;
    const fxStateUsable = state.status === "success" || state.status === "rate_decrease_pending";
    const liveSourcesFresh = liveRows.length === 2 && liveRows.every((item) => {
      const sourceUpdatedAt = new Date(item.source_updated_at).getTime();
      return Number.isFinite(sourceUpdatedAt) && sourceUpdatedAt <= Date.now() + 5 * 60 * 1000 &&
        Date.now() - sourceUpdatedAt <= 24 * 60 * 60 * 1000;
    });
    const liveMarket = fxStateUsable && liveQuotesAgree && liveSourcesFresh && Number.isFinite(liveFetchedAt) &&
      liveFetchedAt <= Date.now() && Date.now() - liveFetchedAt <= 8 * 60 * 60 * 1000
      ? (Number(liveRows[0].sell_old) + Number(liveRows[1].sell_old)) / 2
      : null;
    const statusLabels = {
      success: "المصدران متوافقان — تم تحديث سعر السوق",
      rate_decrease_pending: "السوق انخفض — التكلفة تتحدث وسعر البيع يبقى محمياً",
      source_disagreement: "اختلاف بين المصدرين — أوقفنا الاعتماد الآلي",
      source_unavailable: "تعذر الوصول للمصدرين — احتفظنا بالسعر السابق",
      stale: "تعذر آخر تحديث — آخر قراءة محفوظة غير معتمدة كتكلفة حالية",
      waiting: "بانتظار أول تحديث",
      disabled: "التحديث التلقائي متوقف"
    };
    const sourceCard = (name, row) => '<div class="fx-monitor-stat"><span class="fx-monitor-meta">' + name + '</span>' +
      (row ? '<strong dir="ltr">' + syp(Number(row.sell_old)/100) + '</strong><span class="fx-monitor-meta">مبيع الدولار · شراء المتجر للدولار</span>' +
        '<span class="fx-monitor-meta">شراء الصراف: ' + syp(Number(row.buy_old)/100) + '</span>' +
        '<span class="fx-monitor-meta">بيانات المصدر: ' + esc(new Date(row.source_updated_at).toLocaleString("ar")) + '</span>'
        : '<strong>لا توجد قراءة</strong><span class="fx-monitor-meta">لم يتم استلام سعر موثوق</span>') + '</div>';
    box.innerHTML =
      '<div class="fx-monitor-card"><div class="finance-section-heading"><div><span class="finance-kicker">LIVE SYRIAN FX</span><h3>مراقب سعر الصرف السوري التلقائي</h3>' +
      '<p class="small">مرجع دمشق · مصدران مستقلان · تحديث كل 6 ساعات · سعر السوق الفعلي يتحدث صعوداً ونزولاً؛ سعر البيع محمي من الانخفاض</p></div><span class="finance-section-icon">📡</span></div>' +
      '<div class="fx-monitor-grid">' +
      '<div class="fx-monitor-stat"><span class="fx-monitor-meta">سعر البيع المعتمد</span><strong dir="ltr">' + (state.applied_rate_old == null ? '—' : syp(Number(state.applied_rate_old)/100)) + '</strong><span class="fx-monitor-meta">لا ينخفض تلقائياً؛ يحمي أسعار الزبائن</span></div>' +
      '<div class="fx-monitor-stat"><span class="fx-monitor-meta">سعر السوق الفعلي للتكلفة</span><strong dir="ltr">' + (liveMarket == null ? '—' : syp(liveMarket/100)) + '</strong><span class="fx-monitor-meta">يتحدث صعوداً ونزولاً بعد توافق المصدرين</span></div>' +
      sourceCard("Liraty", latest.Liraty) + sourceCard("LiraScope", latest.LiraScope) +
      '</div><div class="fx-monitor-meta">الحالة: ' + esc(statusLabels[state.status] || state.status || "غير معروف") +
      ' · فرق المصدرين: ' + (state.source_difference_percent == null ? "—" : number(state.source_difference_percent,2) + "%") +
      '<br>آخر تحديث ناجح: ' + (state.last_success_at ? esc(new Date(state.last_success_at).toLocaleString("ar")) : "لم يحدث بعد") +
      '<br>آخر محاولة: ' + (state.last_attempt_at ? esc(new Date(state.last_attempt_at).toLocaleString("ar")) : "—") +
      (state.last_error ? '<br><span style="color:#e8bd83">ملاحظة: ' + esc(state.last_error) + '</span>' : '') +
      '</div><div class="ops-actions" style="margin-top:10px"><button type="button" id="financeFxRefresh">فحص السعر الآن</button></div>' +
      '<div id="financeFxStatus" class="pricing-policy-status" role="status" aria-live="polite">' + esc(message || "الأسعار استرشادية؛ عند اختلاف المصدرين بأكثر من 2% لا نغير سعر المتجر.") + '</div>' +
      '<p class="fx-monitor-meta">المصدران: <a href="https://liraty.com/developers" target="_blank" rel="noopener">Liraty</a> و <a href="https://lirascope.syria-cloud.sy/ar/api-docs" target="_blank" rel="noopener">LiraScope</a>. تُحفظ قراءات المصدر بالليرة القديمة داخلياً وتُعرض هنا بالليرة الجديدة بعد القسمة على 100. سعر المبيع هو تكلفة شراء الدولار من الصراف. سعر السوق الفعلي يتحدث صعوداً ونزولاً، أما سعر البيع فيرتفع تلقائياً ولا ينخفض تلقائياً.</p></div>';
    $("financeFxRefresh")?.addEventListener("click", async () => {
      const button = $("financeFxRefresh"), status = $("financeFxStatus");
      button.disabled = true; status.textContent = "جاري فحص المصدرين...";
      try {
        if (typeof window.callFxRatesApi !== "function") throw new Error("واجهة مراقب الصرف غير جاهزة.");
        let result;
        try { result = await window.callFxRatesApi({ action: "refresh", source: "admin" }); }
        catch (error) {
          const latestData = await window.callFxRatesApi();
          renderFxMonitor(latestData, error.message);
          return;
        }
        const latestData = await window.callFxRatesApi();
        renderFxMonitor(latestData, result.status === "rate_decrease_pending" ? "السوق انخفض؛ لم نخفض سعر المتجر. التخفيض يحتاج قرار المدير." : (result.status === "success" ? "تمت مطابقة المصدرين وتحديث سعر السوق عند الارتفاع فقط." : (result.message || "لم نعتمد سعراً جديداً.")));
        if (result.status === "success" || result.status === "rate_decrease_pending") {
          if (typeof window.loadAdminPanel === "function") await window.loadAdminPanel("finance");
        }
      } catch (error) {
        status.textContent = "تعذر الفحص: " + (error?.message || "خطأ غير معروف");
      } finally {
        const current = $("financeFxRefresh");
        if (current) current.disabled = false;
      }
    });
  }

  function loadFxMonitor() {
    const box = $("financeFxRateMount");
    if (!box || typeof window.callFxRatesApi !== "function" || box.dataset.lazyBound === "true") return;
    box.dataset.lazyBound = "true";
    box.innerHTML = '<div class="fx-monitor-card"><h3>مراقب سعر الصرف السوري التلقائي</h3><p class="small">يتم تحميل القراءات الحية عند الطلب لتخفيف فتح قسم المالية.</p><button type="button" id="financeFxLoad">تحميل بيانات مراقب الصرف</button></div>';
    $("financeFxLoad")?.addEventListener("click", async () => {
      const button = $("financeFxLoad");
      if (button) { button.disabled = true; button.textContent = "جاري تحميل بيانات الصرف..."; }
      try {
        renderFxMonitor(await window.callFxRatesApi());
      } catch (error) {
        box.innerHTML = '<div class="fx-monitor-card"><h3>مراقب سعر الصرف السوري التلقائي</h3><p class="small">تعذر تحميل حالة مراقب الصرف: ' + esc(error?.message || "خطأ غير معروف") + '</p><button type="button" id="financeFxLoad">إعادة المحاولة</button></div>';
        box.dataset.lazyBound = "false";
        $("financeFxLoad")?.addEventListener("click", loadFxMonitor);
      }
    });
  }

  function getRows(payload, policy) {
    const suppliers = Array.isArray(payload?.suppliers) ? payload.suppliers : [];
    const links = Array.isArray(payload?.supplier_products) ? payload.supplier_products : [];
    const products = Array.isArray(payload?.products) ? payload.products : [];
    const homsCard = suppliers.find((supplier) =>
      supplier.is_active === true && String(supplier.name || "").trim().toLowerCase() === "homscard"
    );
    if (!homsCard) return [];
    const byId = new Map(products.map((product) => [product.id, product]));
    const saleRate = Number(policy.market_exchange_rate || 15300);
    const costMarketRate = Number(policy.live_market_exchange_rate || 0);
    const buffer = Number(policy.fx_buffer_percent || 0);
    const markup = Number(policy.product_markup_percent || 0);
    const commercial = saleRate;
    return links.filter((link) =>
      link.supplier_id === homsCard.id && String(link.currency || "").toUpperCase() === "USD"
    ).map((link) => {
      const product = byId.get(link.product_id);
      if (!product || product.is_active !== true || product.product_code === "JAWAKER_TOKENS") return null;
      const costUsd = Number(link.unit_cost || 0);
      const configuredMarkup = product.markup_percent == null ? markup : Number(product.markup_percent);
      const productMarkup = Number.isFinite(configuredMarkup) && configuredMarkup >= 0 ? configuredMarkup : markup;
      const saleUsd = Number((costUsd * (1 + productMarkup / 100)).toFixed(2));
      const currentUsd = Number(product.price_usd || 0);
      const currentSyp = Number(product.price_syp || 0);
      const saleSyp = Math.max(currentSyp, saleUsd * commercial / 100);
      const costAtMarket = costMarketRate > 0 ? costUsd * costMarketRate / 100 : null;
      return {
        code: product.product_code,
        name: product.name,
        costUsd,
        costAtMarket,
        currentUsd,
        currentSyp,
        saleUsd,
        saleSyp,
        fxBufferSyp: costMarketRate > 0 ? saleSyp - saleUsd * costMarketRate / 100 : null,
        markupSyp: costMarketRate > 0 ? (saleUsd - costUsd) * costMarketRate / 100 : null,
        markupPercent: productMarkup,
        profitUsd: saleUsd - costUsd,
        profitSyp: costAtMarket != null ? saleSyp - costAtMarket : null,
        currency: link.currency
      };
    }).filter(Boolean).sort((a,b) => a.name.localeCompare(b.name, "ar"));
  }

  function renderTable(rows) {
    const box = $("financePricingPreview");
    if (!box) return;
    if (!rows.length) {
      box.innerHTML = '<p class="small">لم نعثر على منتجات نشطة مرتبطة بحمص كارد بتكلفة بالدولار. لم يتم تعديل أي سعر.</p>';
      return;
    }
    const hasLiveCost = rows.some((row) => row.costAtMarket != null);
    box.innerHTML = (hasLiveCost ? "" : '<p class="small" role="status">قراءة الصرف الحالية غير موثوقة أو متقادمة؛ أخفينا تكلفة الشراء المحوّلة والربح بالليرة حتى وصول قراءة مؤكدة.</p>') +
      '<div class="pricing-preview-wrap"><table><thead><tr>' +
      '<th>المنتج</th><th>تكلفة حمص كارد</th><th>التكلفة بسعر السوق</th>' +
      '<th>سعر البيع المقترح USD</th><th>هامش المنتج USD</th><th>سعر البيع المقترح SYP</th>' +
      '<th>فارق الحماية مقابل السوق</th><th>زيادة المنتج</th><th>الفارق الإجمالي قبل الرسوم</th>' +
      '<th>السعر الحالي USD / SYP</th></tr></thead><tbody>' +
      rows.map((row) => '<tr><td>' + esc(row.name) + '<small style="display:block;color:#a998b8">' + esc(row.code) + '</small></td>' +
        '<td dir="ltr">' + usd(row.costUsd) + '</td><td dir="ltr">' + (row.costAtMarket == null ? '—' : syp(row.costAtMarket)) + '</td>' +
        '<td dir="ltr">' + usd(row.saleUsd) + '</td><td dir="ltr"><strong style="color:#8ce0b2">' + usd(row.profitUsd) + '</strong></td><td dir="ltr">' + syp(row.saleSyp) + '</td>' +
        '<td dir="ltr">' + (row.fxBufferSyp == null ? '—' : syp(row.fxBufferSyp)) + '</td><td dir="ltr">' + syp(row.markupSyp) + '</td><td dir="ltr">' + (row.profitSyp == null ? '—' : syp(row.profitSyp)) + '</td><td dir="ltr">' + usd(row.currentUsd) + ' / ' + syp(row.currentSyp) + '</td></tr>'
      ).join("") + '</tbody></table></div>';
  }

  function previewFromInputs() {
    if (!latestPayload) return;
    const policy = {
      market_exchange_rate: Number($("financeMarketRate")?.value) * 100,
      live_market_exchange_rate: Number(latestPayload?.pricing_policy?.live_market_exchange_rate || 0),
      fx_buffer_percent: Number($("financeFxBuffer")?.value),
      product_markup_percent: Number($("financeProductMarkup")?.value)
    };
    const commercial = policy.market_exchange_rate;
    const output = $("financeCommercialRate");
    if (output) output.textContent = Number.isFinite(commercial) ? number(commercial / 100, 2) + " ل.س جديدة" : "—";
    renderTable(getRows(latestPayload, policy));
  }

  window.renderFinancePricingPolicy = function (payload) {
    latestPayload = payload || {};
    const mount = $("financePricingPolicyMount");
    if (!mount) return;
    const policy = payload?.pricing_policy || {};
    const market = Number(policy.market_exchange_rate || 15300);
    const baseRate = Number(payload?.exchange_rate || 0);
    const liveMarket = Number(policy.live_market_exchange_rate || 0);
    const buffer = Number(policy.fx_buffer_percent ?? 2);
    const markup = Number(policy.product_markup_percent ?? 3);
    const commercial = Number(policy.commercial_exchange_rate || market);
    const updated = policy.updated_at ? new Date(policy.updated_at).toLocaleString("ar") : "الإعدادات الأولية";
    mount.innerHTML =
      '<div id="financeFxRateMount"></div>' +
      '<div class="finance-section-heading"><div><span class="finance-kicker">PRICING POLICY</span><h3>سياسة التسعير وسعر الصرف</h3>' +
      '<p class="small">تكلفة المورد بالدولار. سعر السوق الفعلي يتحدث صعوداً ونزولاً لحساب التكلفة؛ سعر البيع يرتفع مع السوق ويبقى ثابتاً عند انخفاضه.</p></div><span class="finance-section-icon">💱</span></div>' +
      '<div class="pricing-policy-grid">' +
      '<div class="pricing-policy-field"><label for="financeMarketRate">سعر الحماية المعتمد للبيع (ل.س جديدة)</label><input id="financeMarketRate" type="number" min="0.01" step="0.01" value="' + esc(market / 100) + '"></div>' +
      '<div class="pricing-policy-field"><label for="financeFxBuffer">حماية الزيادة عند ارتفاع السوق (%)</label><input id="financeFxBuffer" type="number" min="0" max="25" step="0.1" value="' + esc(buffer) + '"></div>' +
      '<div class="pricing-policy-field"><label for="financeProductMarkup">الزيادة على تكلفة المنتج (%)</label><input id="financeProductMarkup" type="number" min="0" max="100" step="0.1" value="' + esc(markup) + '"></div>' +
      '</div>' +
      '<div class="pricing-policy-result" style="margin-top:12px"><span class="small">سعر الصرف العام المحفوظ في إعدادات المتجر</span><strong dir="ltr">' + (baseRate > 0 ? number(baseRate / 100,2) + ' ل.س جديدة' : 'غير متوفر') + '</strong><p class="small">القيمة العامة المسجلة؛ تُعرض منفصلة عن سعر السوق الحي وسعر الحماية ولا يتم تعديلها من هذه المعاينة.</p></div>' +
      '<div class="pricing-policy-result" style="margin-top:12px"><span class="small">سعر السوق الفعلي المستخدم لحساب التكلفة</span><strong dir="ltr">' + (liveMarket > 0 ? number(liveMarket / 100,2) + ' ل.س جديدة' : 'لا توجد قراءة حديثة ومتوافقة') + '</strong><p class="small">قراءة المصدرين المتوافقة خلال آخر 8 ساعات؛ لا نستخدم سعر الحماية بديلاً عنها.</p></div>' +
      '<div class="pricing-policy-result" style="margin-top:12px"><span class="small">سعر التحويل التجاري لسعر البيع</span><strong id="financeCommercialRate" dir="ltr">' + number(commercial / 100,2) + ' ل.س جديدة</strong>' +
      '<p class="small">تُضاف هذه النسبة مرة واحدة فقط عند ارتفاع السوق بما يكفي لرفع سعر البيع المحمي؛ لا تُضاف فوق السعر المحمي الحالي.</p></div>' +
      '<div class="finance-grid" style="margin-top:12px"><div class="pricing-policy-result"><span class="small">المنتج المقترح</span><strong>تكلفة المورد + ' + number(markup,1) + '%</strong></div>' +
      '<div class="pricing-policy-result"><span class="small">المورد المعتمد للمعاينة</span><strong>HomsCard · USD</strong></div></div>' +
      '<div class="ops-actions" style="margin-top:12px"><button type="button" id="financePricingSave">حفظ سياسة التسعير</button><button type="button" class="secondary" id="financePricingExport">تصدير معاينة الأسعار CSV</button></div>' +
      '<div id="financePricingStatus" class="pricing-policy-status" role="status" aria-live="polite"></div>' +
      '<div class="finance-section-heading" style="margin-top:18px"><div><span class="finance-kicker">HOMSCARD COST PREVIEW</span><h3>معاينة أسعار منتجات حمص كارد</h3>' +
      '<p class="small">اقتراحات للعرض فقط. الفارق الإجمالي يشمل أثر فرق التحويل والزيادة على التكلفة، قبل رسوم الدفع وإعادة شراء الدولار. لا يتم تغيير أسعار المنتجات الحالية أو فتح الشحن تلقائياً.</p></div><span class="finance-section-icon">🧮</span></div>' +
      '<div id="financePricingPreview"></div>' +
      '<p class="small" style="margin-top:10px">آخر حفظ لسياسة التسعير: ' + esc(updated) + '. قراءة السوق تُجلب من سجل المصدرين مباشرةً، وتُعرض جميع الأسعار التجارية بالليرة الجديدة بعد القسمة على 100.</p>';

    ["financeMarketRate","financeFxBuffer","financeProductMarkup"].forEach((id) => $(id)?.addEventListener("input", previewFromInputs));
    $("financePricingSave")?.addEventListener("click", async () => {
      const marketRate = Number($("financeMarketRate")?.value) * 100;
      const fxBuffer = Number($("financeFxBuffer")?.value);
      const markup = Number($("financeProductMarkup")?.value);
      const status = $("financePricingStatus");
      const button = $("financePricingSave");
      if (!Number.isFinite(marketRate) || marketRate <= 0 || marketRate > 100000000 ||
          !Number.isFinite(fxBuffer) || fxBuffer < 0 || fxBuffer > 25 ||
          !Number.isFinite(markup) || markup < 0 || markup > 100) {
        status.textContent = "تحقق من سعر السوق وفرق التحويل والزيادة على التكلفة.";
        return;
      }
      button.disabled = true;
      status.textContent = "جاري حفظ سياسة التسعير...";
      try {
        if (typeof window.callAdminApi !== "function") throw new Error("واجهة الإدارة غير جاهزة. حدّث الصفحة وحاول مجدداً.");
        const result = await window.callAdminApi("POST", {
          action: "pricing_policy_update",
          market_exchange_rate: marketRate,
          fx_buffer_percent: fxBuffer,
          product_markup_percent: markup
        });
        if (!result?.pricing_policy) throw new Error("لم يؤكد الخادم حفظ سياسة التسعير.");
        status.textContent = "تم حفظ سياسة التسعير. لم يتم تغيير أسعار المنتجات.";
        if (typeof window.loadAdminPanel === "function") await window.loadAdminPanel("finance");
      } catch (error) {
        status.textContent = "تعذر الحفظ: " + (error?.message || "خطأ غير معروف");
      } finally {
        if (button) button.disabled = false;
      }
    });
    $("financePricingExport")?.addEventListener("click", () => {
      const rows = getRows(latestPayload, {
        market_exchange_rate: Number($("financeMarketRate")?.value) * 100,
        live_market_exchange_rate: Number(latestPayload?.pricing_policy?.live_market_exchange_rate || 0),
        fx_buffer_percent: Number($("financeFxBuffer")?.value),
        product_markup_percent: Number($("financeProductMarkup")?.value)
      });
      const csv = [
        ["product_code","product_name","supplier_cost_usd","cost_at_market_syp","suggested_sale_usd","suggested_sale_syp","fx_buffer_reserve_syp","product_markup_syp","gross_spread_before_fees_syp","current_sale_usd","current_sale_syp"],
        ...rows.map((row) => [row.code,row.name,row.costUsd,row.costAtMarket,row.saleUsd,row.saleSyp,row.fxBufferSyp,row.markupSyp,row.profitSyp,row.currentUsd,row.currentSyp])
      ].map((line) => line.map((value) => '"' + String(value == null ? "" : value).replace(/"/g,'""') + '"').join(",")).join("\r\n");
      const blob = new Blob(["\ufeff" + csv], {type:"text/csv;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "baran-homscard-pricing-preview.csv"; anchor.click();
      URL.revokeObjectURL(url);
    });
    previewFromInputs();
    loadFxMonitor();
  };
})();
