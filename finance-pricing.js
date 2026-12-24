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
  let latestRows = [];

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
    const relevantSnapshots = snapshots.filter((item) =>
      item.provider === "Liraty" || item.provider === "LiraScope");
    const latestBatchAt = relevantSnapshots[0]?.fetched_at ?? null;
    const liveRows = latestBatchAt
      ? relevantSnapshots.filter((item) => item.fetched_at === latestBatchAt)
      : [];
    const liveProviderSet = new Set(liveRows.map((item) => String(item.provider)));
    const liveProvidersDistinct = liveRows.length === 2 && liveProviderSet.size === 2 &&
      liveProviderSet.has("Liraty") && liveProviderSet.has("LiraScope");
    const latest = Object.fromEntries(liveRows.map((item) => [item.provider, item]));
    const liveFetchedAt = liveRows.length === 2
      ? Math.min(...liveRows.map((item) => new Date(item.fetched_at).getTime()))
      : 0;
    const liveQuotesAgree = liveRows.length === 2 &&
      Number(liveRows[0].sell_old) > 0 && Number(liveRows[1].sell_old) > 0 &&
      Math.abs(Number(liveRows[0].sell_old) - Number(liveRows[1].sell_old)) /
        ((Number(liveRows[0].sell_old) + Number(liveRows[1].sell_old)) / 2) * 100 <= 2;
    const fxStateUsable = ["success", "rate_decrease_pending"].includes(String(state.status ?? ""));
    const lastSuccessAt = new Date(String(state.last_success_at ?? "")).getTime();
    const fxStateFresh = Number.isFinite(lastSuccessAt) && lastSuccessAt <= Date.now() + 5 * 60 * 1000 &&
      lastSuccessAt >= liveFetchedAt;
    const liveSourcesFresh = liveProvidersDistinct && liveRows.every((item) => {
      const sourceUpdatedAt = new Date(item.source_updated_at).getTime();
      return Number.isFinite(sourceUpdatedAt) && sourceUpdatedAt <= Date.now() + 5 * 60 * 1000 &&
        Date.now() - sourceUpdatedAt <= 24 * 60 * 60 * 1000;
    });
    const liveMarket = fxStateUsable && fxStateFresh && liveQuotesAgree && liveSourcesFresh && Number.isFinite(liveFetchedAt) &&
      liveFetchedAt <= Date.now() && Date.now() - liveFetchedAt <= 8 * 60 * 60 * 1000
      ? (Number(liveRows[0].sell_old) + Number(liveRows[1].sell_old)) / 2
      : null;
    const statusLabels = {
      success: "المصدران متوافقان — تم تحديث سعر السوق",
      rate_decrease_pending: "قراءة السوق صالحة لتكلفة المورد؛ لم يتغير سعر البيع المحفوظ",
      source_disagreement: "اختلاف بين المصدرين — أوقفنا الاعتماد الآلي",
      source_unavailable: "تعذر الوصول للمصدرين — احتفظنا بالسعر السابق",
      stale: "تعذر آخر تحديث — آخر قراءة محفوظة غير معتمدة كتكلفة حالية",
      waiting: "بانتظار أول تحديث",
      disabled: "التحديث التلقائي متوقف"
    };
    const sourceCard = (name, row) => {
      if (!row) return '<div class="fx-monitor-stat"><span class="fx-monitor-meta">' + name + '</span><strong>لا توجد قراءة</strong><span class="fx-monitor-meta">لم يتم استلام سعر موثوق</span></div>';
      const sourceUpdatedAt = new Date(row.source_updated_at).getTime();
      const sourceAgeMs = Date.now() - sourceUpdatedAt;
      const sourceAge = !Number.isFinite(sourceUpdatedAt) || sourceAgeMs < 0
        ? "وقت المصدر غير صالح"
        : sourceAgeMs < 60 * 60 * 1000
          ? "عمر البيانات: " + Math.max(0, Math.floor(sourceAgeMs / 60000)) + " دقيقة"
          : "عمر البيانات: " + (sourceAgeMs / (60 * 60 * 1000)).toFixed(1) + " ساعة";
      return '<div class="fx-monitor-stat"><span class="fx-monitor-meta">' + name + '</span>' +
        '<strong dir="ltr">' + syp(Number(row.sell_old)/100) + '</strong><span class="fx-monitor-meta">مبيع الدولار · شراء المتجر للدولار</span>' +
        '<span class="fx-monitor-meta">شراء الصراف: ' + syp(Number(row.buy_old)/100) + '</span>' +
        '<span class="fx-monitor-meta">تحديث المصدر: ' + esc(Number.isFinite(sourceUpdatedAt) ? new Date(sourceUpdatedAt).toLocaleString("ar") : "غير معروف") + '</span>' +
        '<span class="fx-monitor-meta">' + esc(sourceAge) + ' · الحد الأقصى 24 ساعة</span></div>';
    };
    box.innerHTML =
      '<div class="fx-monitor-card"><div class="finance-section-heading"><div><span class="finance-kicker">LIVE SYRIAN FX</span><h3>مراقب سعر الصرف السوري التلقائي</h3>' +
      '<p class="small">مرجع دمشق · مصدران مستقلان · تحديث كل 6 ساعات · سعر السوق الفعلي يتحدث صعوداً ونزولاً ويُستخدم لتكلفة المورد فقط؛ أسعار البيع محفوظة</p></div><span class="finance-section-icon">📡</span></div>' +
      '<div class="fx-monitor-grid">' +
      '<div class="fx-monitor-stat"><span class="fx-monitor-meta">أسعار البيع للزبائن</span><strong>محفوظة بالليرة</strong><span class="fx-monitor-meta">لا تتغير تلقائياً؛ تعديلها بعد مراجعة واعتماد الإدارة</span></div>' +
      '<div class="fx-monitor-stat"><span class="fx-monitor-meta">سعر السوق الفعلي للتكلفة</span><strong dir="ltr">' + (liveMarket == null ? '—' : syp(liveMarket/100)) + '</strong><span class="fx-monitor-meta">متوسط المصدرين المستقلين بعد التوافق</span></div>' +
      sourceCard("Liraty", latest.Liraty) + sourceCard("LiraScope", latest.LiraScope) +
      '</div><div class="fx-monitor-meta">الحالة: ' + esc(statusLabels[state.status] || state.status || "غير معروف") +
      ' · فرق المصدرين: ' + (state.source_difference_percent == null ? "—" : number(state.source_difference_percent,2) + "%") +
      '<br>آخر جلب مشترك للمصدرين: ' + (Number.isFinite(liveFetchedAt) && liveFetchedAt > 0 ? esc(new Date(liveFetchedAt).toLocaleString("ar")) : "لا توجد قراءة مشتركة") +
      '<br>صلاحية الاعتماد: الجلب المشترك خلال آخر 8 ساعات، وعمر بيانات كل مصدر لا يتجاوز 24 ساعة.' +
      '<br>آخر تحديث ناجح: ' + (state.last_success_at ? esc(new Date(state.last_success_at).toLocaleString("ar")) : "لم يحدث بعد") +
      '<br>آخر محاولة: ' + (state.last_attempt_at ? esc(new Date(state.last_attempt_at).toLocaleString("ar")) : "—") +
      (state.last_error ? '<br><span style="color:#e8bd83">ملاحظة: ' + esc(state.last_error) + '</span>' : '') +
      '</div><div class="ops-actions" style="margin-top:10px"><button type="button" id="financeFxRefresh">فحص السعر الآن</button></div>' +
      '<div id="financeFxStatus" class="pricing-policy-status" role="status" aria-live="polite">' + esc(message || "عند اختلاف المصدرين بأكثر من 2% لا نعتمد قراءة جديدة لتكلفة المورد.") + '</div>' +
      '<p class="fx-monitor-meta">المصدران: <a href="https://liraty.com/developers" target="_blank" rel="noopener">Liraty</a> و <a href="https://lirascope.syria-cloud.sy/ar/api-docs" target="_blank" rel="noopener">LiraScope</a>. تُحفظ قراءات المصدر بالليرة القديمة داخلياً وتُعرض هنا بالليرة الجديدة بعد القسمة على 100. سعر المبيع هو تكلفة شراء الدولار من الصراف. تُستخدم القراءة لتسجيل تكلفة المورد وقت الطلب فقط، ولا تُعدّل أسعار البيع المحفوظة تلقائياً.</p></div>';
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
        renderFxMonitor(latestData, result.status === "success" ? "تمت مطابقة المصدرين وتحديث مرجع تكلفة المورد. أسعار البيع لم تتغير." : (result.message || "لم نعتمد قراءة جديدة لتكلفة المورد."));
        if (result.status === "success") {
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
    const costMarketRate = Number(policy.live_market_exchange_rate || 0);
    const markup = Number(policy.product_markup_percent || 0);
    const suggestionCategories = new Set(["game","app","ai","vpn","gift_card"]);
    return links.filter((link) =>
      link.supplier_id === homsCard.id && String(link.currency || "").toUpperCase() === "USD"
    ).map((link) => {
      const product = byId.get(link.product_id);
      const inactiveDraft = product && product.is_active !== true && product.catalog_visible === false &&
        ["homscard_fixed","homscard_variable"].includes(String(product.catalog_group || ""));
      if (!product || !suggestionCategories.has(String(product.category)) ||
          (product.is_active !== true && !inactiveDraft) || product.product_code === "JAWAKER_TOKENS") return null;
      const costUsd = Number(link.unit_cost || 0);
      const configuredMarkup = product.markup_percent == null ? markup : Number(product.markup_percent);
      const productMarkup = Number.isFinite(configuredMarkup) && configuredMarkup >= 0 ? configuredMarkup : markup;
      const currentSyp = Number(product.price_syp || 0);
      const costAtMarket = costMarketRate > 0 ? costUsd * costMarketRate / 100 : null;
      const saleSyp = costAtMarket == null ? null : Number((costAtMarket * (1 + productMarkup / 100)).toFixed(2));
      const profitSyp = costAtMarket != null ? currentSyp - costAtMarket : null;
      const profitUsd = profitSyp != null && costMarketRate > 0
        ? Number((profitSyp / (costMarketRate / 100)).toFixed(2)) : null;
      return {
        productId: product.id,
        category: product.category,
        isActive: product.is_active === true,
        code: product.product_code,
        name: product.name,
        costUsd,
        costAtMarket,
        currentSyp,
        saleSyp,
        markupSyp: costAtMarket == null ? null : Number((costAtMarket * productMarkup / 100).toFixed(2)),
        markupPercent: productMarkup,
        profitUsd,
        profitSyp,
        currency: link.currency
      };
    }).filter(Boolean).sort((a,b) => a.name.localeCompare(b.name, "ar"));
  }

  async function approveSuggestedPrice(productId, button) {
    const row = latestRows.find((item) => String(item.productId) === String(productId));
    if (!row || row.saleSyp == null || !Number.isFinite(Number(row.saleSyp))) return;
    if (!["game","app","ai","vpn","gift_card"].includes(String(row.category))) {
      const status = $("financePricingStatus");
      if (status) status.textContent = "اعتماد الأسعار عبر هذه الشاشة غير متاح لهذا التصنيف.";
      return;
    }
    const message = "اعتماد سعر البيع المقترح للمنتج: " + row.name +
      "\\nالسعر الحالي: " + syp(row.currentSyp) +
      "\\nالسعر المقترح: " + syp(row.saleSyp) +
      "\\nسيتم حفظ سعر الليرة فقط، ولن يتغير سعر الدولار أو حالة تفعيل المنتج.";
    if (typeof window.confirm !== "function") throw new Error("تعذر عرض تأكيد اعتماد السعر؛ لم يتم الحفظ.");
    if (!window.confirm(message)) return;
    const status = $("financePricingStatus");
    if (button) { button.disabled = true; button.textContent = "جارٍ الاعتماد..."; }
    try {
      if (typeof window.callAdminApi !== "function") throw new Error("واجهة الإدارة غير جاهزة.");
      const result = await window.callAdminApi("POST", {
        action: "pricing_suggestion_approve",
        product_id: row.productId,
        price_syp: Number(row.saleSyp.toFixed(2))
      });
      if (!result?.approval?.approved) throw new Error("لم يؤكد الخادم اعتماد السعر.");
      const product = (latestPayload?.products || []).find((item) => String(item.id) === String(row.productId));
      if (product) product.price_syp = Number(result.approval.price_syp);
      const message = result.approval.activated === false
        ? "تم اعتماد السعر وتسجيل الموافقة. لم يتم تفعيل المنتج أو تغيير سعر الدولار."
        : "تم اعتماد السعر المقترح.";
      if (status) status.textContent = message;
      renderTable(getRows(latestPayload, {
        live_market_exchange_rate: Number(latestPayload?.pricing_policy?.live_market_exchange_rate || 0),
        product_markup_percent: Number($("financeProductMarkup")?.value)
      }));
    } catch (error) {
      if (status) status.textContent = "تعذر اعتماد السعر: " + (error?.message || "خطأ غير معروف");
      if (button) { button.disabled = false; button.textContent = "اعتماد السعر"; }
    }
  }

  function renderTable(rows) {
    const box = $("financePricingPreview");
    if (!box) return;
    latestRows = Array.isArray(rows) ? rows : [];
    if (!latestRows.length) {
      box.innerHTML = '<p class="small">لم نعثر على منتجات مرتبطة بحمص كارد بتكلفة بالدولار. لم يتم تعديل أي سعر.</p>';
      return;
    }
    const hasLiveCost = latestRows.some((row) => row.costAtMarket != null);
    box.innerHTML = (hasLiveCost ? "" : '<p class="small" role="status">قراءة الصرف الحالية غير موثوقة أو متقادمة؛ أخفينا تكلفة الشراء المحوّلة والربح بالليرة حتى وصول قراءة مؤكدة.</p>') +
      '<div class="pricing-preview-wrap"><table><thead><tr>' +
      '<th>المنتج</th><th>تكلفة المورد</th><th>التكلفة بسعر السوق</th>' +
      '<th>سعر البيع المسجل SYP</th><th>سعر البيع المقترح SYP</th>' +
      '<th>الربح الحالي قبل الرسوم SYP</th><th>الربح الحالي المكافئ USD</th>' +
      '<th>نسبة الاقتراح</th><th>زيادة الاقتراح SYP</th><th>اعتماد السعر</th></tr></thead><tbody>' +
      latestRows.map((row) => {
        const canApprove = row.costAtMarket != null && row.saleSyp != null &&
          ["game","app","ai","vpn","gift_card"].includes(String(row.category));
        const state = row.isActive ? "نشط" : "مسودة غير مفعّلة";
        return '<tr><td>' + esc(row.name) + '<small style="display:block;color:#a998b8">' + esc(row.code) +
          '</small><small style="display:block;color:#a998b8">' + state + '</small></td>' +
          '<td dir="ltr">' + usd(row.costUsd) + '</td><td dir="ltr">' + (row.costAtMarket == null ? '—' : syp(row.costAtMarket)) + '</td>' +
          '<td dir="ltr">' + syp(row.currentSyp) + '</td><td dir="ltr">' + (row.saleSyp == null ? '—' : syp(row.saleSyp)) + '</td>' +
          '<td dir="ltr">' + (row.profitSyp == null ? '—' : syp(row.profitSyp)) + '</td><td dir="ltr">' + (row.profitUsd == null ? '—' : usd(row.profitUsd)) + '</td>' +
          '<td dir="ltr">' + number(row.markupPercent,1) + '%</td><td dir="ltr">' + (row.markupSyp == null ? '—' : syp(row.markupSyp)) + '</td>' +
          '<td>' + (canApprove ? '<button type="button" class="secondary" data-approve-price="' + esc(row.productId) + '">اعتماد السعر</button>' : '—') + '</td></tr>';
      }).join("") + '</tbody></table></div>';
    box.querySelectorAll("[data-approve-price]").forEach((button) => {
      button.addEventListener("click", () => void approveSuggestedPrice(button.getAttribute("data-approve-price"), button));
    });
  }

  function previewFromInputs() {
    if (!latestPayload) return;
    const policy = {
      live_market_exchange_rate: Number(latestPayload?.pricing_policy?.live_market_exchange_rate || 0),
      product_markup_percent: Number($("financeProductMarkup")?.value)
    };
    renderTable(getRows(latestPayload, policy));
  }

  window.renderFinancePricingPolicy = function (payload) {
    latestPayload = payload || {};
    const mount = $("financePricingPolicyMount");
    if (!mount) return;
    const policy = payload?.pricing_policy || {};
    const liveMarket = Number(policy.live_market_exchange_rate || 0);
    const markup = Number(policy.product_markup_percent ?? 3);
    const updated = policy.updated_at ? new Date(policy.updated_at).toLocaleString("ar") : "الإعدادات الأولية";
    mount.innerHTML =
      '<div id="financeFxRateMount"></div>' +
      '<div class="finance-section-heading"><div><span class="finance-kicker">PRICING POLICY</span><h3>سياسة التسعير وسعر الصرف</h3>' +
      '<p class="small">سعر السوق يُستخدم لتسجيل تكلفة المورد وقت الطلب فقط. أسعار البيع المحفوظة بالليرة لا تتغير تلقائياً عند صعود الدولار أو هبوطه.</p></div><span class="finance-section-icon">💱</span></div>' +
      '<div class="pricing-policy-grid">' +
      '<div class="pricing-policy-field"><label for="financeProductMarkup">هامش الربح الافتراضي للاقتراحات (%)</label><input id="financeProductMarkup" type="number" min="0" max="100" step="0.1" value="' + esc(markup) + '"></div>' +
      '</div>' +
      '<div class="pricing-policy-result" style="margin-top:12px"><span class="small">مرجع السوق المسجل لتكلفة المورد</span><strong dir="ltr">' + (liveMarket > 0 ? number(liveMarket / 100,2) + ' ل.س جديدة' : 'لا توجد قراءة حديثة ومتوافقة') + '</strong><p class="small">جلب مشترك خلال آخر 8 ساعات، مع حد أقصى لعمر بيانات كل مصدر 24 ساعة. لا يُستخدم لتغيير سعر البيع المحفوظ.</p></div>' +
      '<div class="pricing-policy-result" style="margin-top:12px"><span class="small">سعر البيع</span><strong>محفوظ بالليرة السورية ويُعدّل بقرار الإدارة</strong><p class="small">تُعرض اقتراحات الأسعار للمراجعة فقط، ولا تُطبق تلقائياً.</p></div>' +
      '<div class="finance-grid" style="margin-top:12px"><div class="pricing-policy-result"><span class="small">المنتج المقترح</span><strong>تكلفة المورد + ' + number(markup,1) + '%</strong></div>' +
      '<div class="pricing-policy-result"><span class="small">المورد المعتمد للمعاينة</span><strong>HomsCard · USD</strong></div></div>' +
      '<div class="ops-actions" style="margin-top:12px"><button type="button" id="financePricingSave">حفظ سياسة التسعير</button><button type="button" class="secondary" id="financePricingExport">تصدير معاينة الأسعار CSV</button></div>' +
      '<div id="financePricingStatus" class="pricing-policy-status" role="status" aria-live="polite"></div>' +
      '<div class="finance-section-heading" style="margin-top:18px"><div><span class="finance-kicker">HOMSCARD COST PREVIEW</span><h3>معاينة أسعار منتجات حمص كارد</h3>' +
      '<p class="small">اقتراحات للعرض فقط: نقارن السعر الحالي بتكلفة المورد بسعر السوق، ونحسب سعراً مقترحاً بهامش الربح المحدد. الاتصالات لها سياسة تسعير منفصلة ولا تدخل في هذه الاقتراحات. لا يتم تعديل أسعار المنتجات الحالية تلقائياً؛ كل تغيير يحتاج موافقة صريحة على المنتج.</p></div><span class="finance-section-icon">🧮</span></div>' +
      '<div id="financePricingPreview"></div>' +
      '<p class="small" style="margin-top:10px">آخر حفظ لسياسة التسعير: ' + esc(updated) + '. قراءة السوق تُجلب من سجل المصدرين مباشرةً، وتُعرض جميع الأسعار التجارية بالليرة الجديدة بعد القسمة على 100.</p>';

    ["financeProductMarkup"].forEach((id) => $(id)?.addEventListener("input", previewFromInputs));
    $("financePricingSave")?.addEventListener("click", async () => {
      const markup = Number($("financeProductMarkup")?.value);
      const status = $("financePricingStatus");
      const button = $("financePricingSave");
      if (!Number.isFinite(markup) || markup < 0 || markup > 100) {
        status.textContent = "تحقق من هامش الربح الافتراضي للاقتراحات.";
        return;
      }
      button.disabled = true;
      status.textContent = "جاري حفظ سياسة التسعير...";
      try {
        if (typeof window.callAdminApi !== "function") throw new Error("واجهة الإدارة غير جاهزة. حدّث الصفحة وحاول مجدداً.");
        const result = await window.callAdminApi("POST", {
          action: "pricing_policy_update",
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
        live_market_exchange_rate: Number(latestPayload?.pricing_policy?.live_market_exchange_rate || 0),
        product_markup_percent: Number($("financeProductMarkup")?.value)
      });
      const csv = [
        ["product_code","product_name","supplier_cost_usd","cost_at_market_syp","current_sale_syp","suggested_sale_syp","current_profit_before_fees_syp","current_profit_equivalent_usd","suggested_markup_percent","suggested_markup_syp"],
        ...rows.map((row) => [row.code,row.name,row.costUsd,row.costAtMarket,row.currentSyp,row.saleSyp,row.profitSyp,row.profitUsd,row.markupPercent,row.markupSyp])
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
