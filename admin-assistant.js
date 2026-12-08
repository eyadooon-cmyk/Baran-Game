// Baran Game — secure internal admin assistant.
// Financial and customer data are loaded only by the administrator-only Edge Function.
(function () {
  "use strict";
  let history = [];
  let busy = false;
  const aiResponseCache = new Map();
  function canCacheAiResponse(q) {
    return q.length <= 300 && !isLikelyAdminAction(q) &&
      !/(باران|متجر|طلب|رصيد|محفظ|إيداع|دفع|ربح|مبيعات|زبون|تذكرة|مورد|منتج|سعر|أمان|مشكلة|حالة|اليوم|الشهر|مراقب|تقرير|فحص|تحديث|ذاكرة|المؤجل|المؤجلة)/i.test(q);
  }

  function addMessage(value, role, isError) {
    const box = document.getElementById("baranAdminAssistantMessages");
    if (!box) return null;
    const node = document.createElement("div");
    node.className = "ai-chat-message " + (role === "user" ? "user" : "bot") + (isError ? " error" : "");
    node.textContent = String(value || "");
    box.appendChild(node);
    box.scrollTop = box.scrollHeight;
    return node;
  }

  async function send(question) {
    if (busy) return;
    const clean = String(question || "").trim();
    if (!clean) return;
    if (clean.length > 1200) {
      addMessage("اختصر السؤال إلى 1200 حرف كحد أقصى.", "bot", true);
      return;
    }
    if (typeof sb === "undefined" || !sb) {
      addMessage("تعذر الاتصال بقاعدة بيانات المتجر. حدّث الصفحة وسجّل الدخول من جديد.", "bot", true);
      return;
    }
    addMessage(clean, "user");
    history.push({ role: "user", content: clean });
    history = history.slice(-10);
    const pending = addMessage("عم راجع بيانات الإدارة الحقيقية وبحلل طلبك…", "bot");
    const input = document.getElementById("baranAdminAssistantInput");
    const button = document.getElementById("baranAdminAssistantSend");
    busy = true;
    if (input) input.disabled = true;
    if (button) button.disabled = true;
    try {
      const { data: sessionData, error: sessionError } = await sb.auth.getSession();
      const session = sessionData?.session;
      if (sessionError || !session) throw new Error("انتهت جلسة الدخول. سجّل دخولك من جديد.");
      // Financial analysis is a dedicated, authenticated read-only route. It must
      // run before the legacy action classifier (which can mistake "السجلات" for "سجل").
      if (isFinancialReadOnlyQuery(clean)) {
        const response = await fetch(SUPABASE_URL + "/functions/v1/baran-finance-report", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + session.access_token,
            "apikey": SUPABASE_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ action: "report" })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.reply) throw new Error(result.error || "تعذر تجهيز التقرير المالي المباشر.");
        if (pending) pending.remove();
        addMessage(result.reply, "bot");
        history.push({ role: "assistant", content: result.reply });
        history = history.slice(-10);
        const status = document.getElementById("baranAdminAssistantStatus");
        if (status) status.textContent = "تحليل مالي مباشر — قراءة فقط — " + new Date(result.checked_at || Date.now()).toLocaleString("ar");
        return;
      }
      // All non-mutating admin assistant conversations use the deterministic internal engine.
      // Only explicit, allow-listed admin actions continue to the preview/approval workflow.
      if (!isLikelyAdminAction(clean)) {
        const offline = await fetch(SUPABASE_URL + "/functions/v1/baran-admin-offline", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + session.access_token,
            "apikey": SUPABASE_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ question: clean })
        });
        let offlineResult = {};
        try { offlineResult = await offline.json(); } catch (_) {}
        if (!offline.ok || !offlineResult.reply) {
          throw new Error(offlineResult.error || "تعذر تجهيز التقرير المباشر من قاعدة البيانات.");
        }
        if (pending) pending.remove();
        const report = formatOfflineReport(offlineResult);
        const message = "🟣 تقرير مباشر من Baran — بمحرك داخلي دون API خارجي\n" + report.reply;
        addMessage(message, "bot");
        history.push({ role: "assistant", content: message });
        history = history.slice(-10);
        const status = document.getElementById("baranAdminAssistantStatus");
        if (status) status.textContent = "قراءة مباشرة من قاعدة البيانات — " + report.stamp;
        return;
      }
      if (isLikelyAdminAction(clean)) {
        if (pending) pending.remove();
        await handleMainChatAction(clean);
        return;
      }
      const cacheable = canCacheAiResponse(clean);
      const cached = cacheable ? aiResponseCache.get(clean.toLocaleLowerCase()) : null;
      if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
        if (pending) pending.remove();
        const message = cached.reply + "\n\n(إجابة محفوظة مؤقتاً لتجنب طلب مكرر — " + new Date(cached.at).toLocaleTimeString("ar") + ")";
        addMessage(message, "bot");
        history.push({ role: "assistant", content: cached.reply });
        history = history.slice(-10);
        const status = document.getElementById("baranAdminAssistantStatus");
        if (status) status.textContent = "إجابة عامة من الذاكرة المؤقتة — لا تتضمن قراءة بيانات المتجر.";
        return;
      }
      const response = await fetch(SUPABASE_URL + "/functions/v1/baran-admin-assistant", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + session.access_token,
          "apikey": SUPABASE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ messages: history })
      });
      let result = {};
      try { result = await response.json(); } catch (_) {}
      if (!response.ok) {
        if (response.status === 429) {
          const offline = await fetch(SUPABASE_URL + "/functions/v1/baran-admin-offline", {
            method: "POST",
            headers: {
              "Authorization": "Bearer " + session.access_token,
              "apikey": SUPABASE_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ question: clean })
          });
          let offlineResult = {};
          try { offlineResult = await offline.json(); } catch (_) {}
          if (!offline.ok || !offlineResult.reply) {
            throw new Error(offlineResult.error || "تعذر تجهيز التقرير الاحتياطي. لم يتم أي تعديل.");
          }
          if (pending) pending.remove();
          const report = formatOfflineReport(offlineResult);
          const message = "⚠️ وضع Baran الاحتياطي المستقل\n" +
            report.reply +
            (offlineResult.unavailable?.length ? "\nأقسام لم تتوفر: " + offlineResult.unavailable.join("، ") : "");
          addMessage(message, "bot");
          history.push({ role: "assistant", content: message });
          history = history.slice(-10);
          const status = document.getElementById("baranAdminAssistantStatus");
          if (status) status.textContent = "وضع احتياطي مستقل — قراءة مباشرة من قاعدة البيانات، آخر تحديث: " + new Date(offlineResult.data_updated_at || Date.now()).toLocaleString("ar");
          return;
        }
        throw new Error(result.error || "تعذر الوصول إلى مساعد الإدارة.");
      }
      if (!result.reply) throw new Error("وصل رد غير مكتمل من المساعد.");
      if (pending) pending.remove();
      if (cacheable && !result.sent && !result.memory_saved) {
        aiResponseCache.set(clean.toLocaleLowerCase(), { reply: result.reply, at: Date.now() });
        if (aiResponseCache.size > 30) aiResponseCache.delete(aiResponseCache.keys().next().value);
      }
      addMessage((result.sent ? "✅ تم إرسال الرد إلى صاحب التذكرة " + result.ticket_code + " ووصل إشعار داخل المتجر.\n\n" : "") + result.reply, "bot");
      history.push({ role: "assistant", content: result.reply });
      history = history.slice(-10);
      if (result.data_updated_at) {
        const stamp = new Date(result.data_updated_at).toLocaleString("ar");
        const status = document.getElementById("baranAdminAssistantStatus");
        if (status) status.textContent = "آخر تحديث للبيانات: " + stamp + " — قراءة وتحليل مباشر من قاعدة البيانات.";
      }
    } catch (error) {
      if (pending) pending.remove();
      addMessage(error?.message || "تعذر تشغيل المساعد حالياً.", "bot", true);
    } finally {
      busy = false;
      if (input) { input.disabled = false; input.focus(); }
      if (button) button.disabled = false;
    }
  }

  window.askBaranAdminPrompt = function (question) {
    const input = document.getElementById("baranAdminAssistantInput");
    const prompt = String(question || "");
    if (input) input.value = "";    void send(prompt);
  };

  window.askBaranAdminAssistant = function (event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    const input = document.getElementById("baranAdminAssistantInput");
    const question = input?.value || "";
    if (input) input.value = "";
    void send(question);
    return false;
  };

  // Department-focused AI team: uses the existing admin-only, read-only data context.
  const teamTasks = [
    ["🧭", "قائد الفريق", "اعمل تقريراً تنفيذياً عن وضع Baran Game من البيانات الحالية: ملخص الحالة، أهم 3 أولويات، ما يعمل جيداً، ما تعطل، وما يحتاج تدخلي. رتّب كل مشكلة حسب أثرها واذكر الدليل والخطوة التالية. لا تنفذ أي إجراء."],
    ["📦", "مسؤول الطلبات", "حلل الطلبات المعلقة والمتأخرة والفاشلة والمكتملة، واربطها بتنفيذ المورد وتكلفته إن وجدت. اعرض الحالات التي تحتاج متابعة مع رقم الطلب والحالة والدليل. لا تغيّر حالة ولا تنفذ شحناً أو استرداداً."],
    ["🎧", "مسؤول خدمة الزبائن", "راجع تذاكر الدعم المفتوحة فقط، اجمع المشاكل المتشابهة، صنّف الأولوية وسببها، واكتب مسودات ردود قصيرة باللهجة الشامية. لا ترسل أي رد ولا تغيّر حالة تذكرة."],
    ["💰", "المحلل المالي", "حلل المبيعات والتكاليف والمصاريف والأرباح من السجلات المتاحة. افصل USD عن SYP، وميّز الإجمالي عن الصافي، واشرح ما ينقص للوصول لحساب دقيق. قراءة فقط دون أي حركة مالية."],
    ["🛡️", "مسؤول الأمان", "راجع سجل التدقيق والتنبيهات والأحداث الأمنية المتاحة. صنّف المخاطر، اذكر الدليل والأثر والإجراء الوقائي. لا تعرض أسراراً أو بيانات شخصية ولا تغيّر صلاحيات أو إعدادات."],
    ["⚙️", "مسؤول التشغيل", "حلل المراقبة والأعطال والتنبيهات والطلبات التي تنتظر المورد وتكاليف المورد الناقصة. افصل المشكلة المؤكدة عن الاحتمال، ورتّب خطوات الفحص دون تنفيذ تغييرات."],
    ["🛍️", "مدير المنتجات", "اعمل تدقيقاً كاملاً لكتالوج المنتجات: التكرار، الرموز، الأسماء، التصنيفات، الأوصاف، الأسعار الفارغة، المنتجات المخفية والترتيب. اقترح تحسينات محددة دون تعديل أو حفظ أي منتج."],
    ["🔌", "خبير الموردين وAPI", "راجع جاهزية الموردين وربط المنتجات وتكاليف الشراء وحالات التنفيذ والبيانات الناقصة. حدّد ما هو مربوط فعلياً وما هو مجرد تسجيل يدوي، وما المعلومات المطلوبة قبل تفعيل API. لا تدّع وجود تكامل غير مثبت ولا تنفذ طلبات."],
    ["📣", "مدير تجربة الزبون", "حلل آراء وتذاكر الزبائن المتاحة لاكتشاف أكثر أسباب الشكاوى والاحتياجات المتكررة. اقترح تحسينات واضحة في رحلة الشراء والواجهة والرسائل، دون كشف معلومات شخصية."],
    ["🚀", "مخطط التطوير", "ضع خطة تطوير عملية لـ Baran Game اعتماداً على حالة المتجر الفعلية: ما الذي يمنع الإطلاق، ما الأولوية التالية، وما الذي يمكن تأجيله. قسّم الخطة إلى مراحل صغيرة مع معيار نجاح لكل مرحلة، ولا تفترض أن ميزة غير منفذة تعمل."]
  ];;

  async function runProductCatalogAudit() {
    if (busy) return;
    if (typeof sb === "undefined" || !sb) {
      addMessage("تعذر الاتصال بقاعدة بيانات المتجر. حدّث الصفحة وسجّل الدخول من جديد.", "bot", true);
      return;
    }
    busy = true;
    const input = document.getElementById("baranAdminAssistantInput");
    const button = document.getElementById("baranAdminAssistantSend");
    if (input) input.disabled = true;
    if (button) button.disabled = true;
    addMessage("🛍️ تدقيق كتالوج المنتجات — قراءة فقط", "user");
    const pending = addMessage("جاري قراءة الكتالوج وفحص الرموز والأسماء والأسعار والتصنيفات والظهور والترتيب…", "bot");
    try {
      const { data: sessionData, error: sessionError } = await sb.auth.getSession();
      const session = sessionData?.session;
      if (sessionError || !session?.access_token) throw new Error("انتهت جلسة الدخول. سجّل دخولك مجدداً.");
      const response = await fetch(SUPABASE_URL + "/functions/v1/baran-product-audit", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + session.access_token,
          "apikey": SUPABASE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ action: "audit" })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.summary) throw new Error(result.error || "تعذر تدقيق كتالوج المنتجات.");
      const s = result.summary;
      const lines = [
        "🟣 تقرير تدقيق الكتالوج — قراءة مباشرة فقط",
        "وقت الفحص: " + new Date(result.checked_at || Date.now()).toLocaleString("ar"),
        "إجمالي المنتجات: " + s.total + " | النشطة: " + s.active + " | غير النشطة: " + s.inactive,
        "ظاهرة للزبائن حسب catalog_visible: " + s.visible + " | مخفية: " + s.not_visible,
        "أسماء مكررة: " + s.duplicate_names + " | رموز غير صالحة: " + s.invalid_codes,
        "تصنيفات غير معروفة: " + s.invalid_categories + " | أوصاف فارغة: " + s.empty_descriptions,
        "أسعار USD فارغة/صفرية: " + s.missing_usd_prices + " | أسعار SYP فارغة/صفرية: " + s.missing_syp_prices,
        "تعارضات ترتيب sort_order: " + s.duplicate_sort_orders,
        "",
        "الملاحظات والتوصيات:"
      ];
      (result.findings || []).forEach((item, index) => lines.push((index + 1) + ". " + item));
      lines.push("", "المنتجات التي تحتاج مراجعة:");
      (result.review_items || []).slice(0, 30).forEach((p, index) => {
        const flags = (p.issues || []).join("، ");
        lines.push((index + 1) + ". " + p.product_code + " — " + p.name + " | " + (flags || "لا توجد ملاحظة"));
      });
      lines.push("", "🔒 قراءة فقط: لم يتم حفظ أو تعديل أو إخفاء أو تفعيل أي منتج، ولم يتم تغيير أي سعر أو رصيد أو طلب أو إعداد شراء أو BARO.");
      if (pending) pending.remove();
      addMessage(lines.join("\n"), "bot");
      const status = document.getElementById("baranAdminAssistantStatus");
      if (status) status.textContent = "اكتمل تدقيق الكتالوج — قراءة فقط — " + new Date(result.checked_at || Date.now()).toLocaleString("ar");
    } catch (error) {
      if (pending) pending.remove();
      addMessage(error?.message || "تعذر تشغيل تدقيق المنتجات.", "bot", true);
    } finally {
      busy = false;
      if (input) { input.disabled = false; input.focus(); }
      if (button) button.disabled = false;
    }
  }

  async function installAiUsagePanel() {
    const host = document.getElementById("baranAdminAssistant");
    if (!host || document.getElementById("baranAiUsagePanel")) return;
    const panel = document.createElement("section");
    panel.id = "baranAiUsagePanel";
    panel.style.cssText = "margin-top:14px;padding:14px;border:1px solid #675078;border-radius:14px;background:#100b16";
    const title = document.createElement("h3"); title.textContent = "📊 سجل الاستخدام السابق والتحول للمحرك الداخلي";
    const note = document.createElement("p"); note.className = "small"; note.textContent = "عداد تقريبي للطلبات الناجحة/المحاولة المسجلة. لا يخزن نص السؤال أو الرد. يبدأ القياس من وقت تفعيل هذه الإضافة.";
    const stats = document.createElement("div"); stats.style.cssText = "white-space:pre-wrap;line-height:1.9;margin:8px 0";
    const refresh = document.createElement("button"); refresh.type = "button"; refresh.textContent = "تحديث الإحصائيات";
    refresh.addEventListener("click", load);
    async function load() {
      refresh.disabled = true; stats.textContent = "جارٍ تحميل الإحصائيات…";
      try {
        const client = window.baranSupabaseClient;
        if (!client) throw new Error("تعذر تهيئة اتصال المتجر. حدّث الصفحة ثم جرّب مجدداً.");
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError || !sessionData?.session) throw new Error("انتهت جلسة الدخول.");
        const response = await fetch(SUPABASE_URL + "/functions/v1/baran-ai-usage-stats", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + sessionData.session.access_token,
            "apikey": SUPABASE_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({})
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "تعذر تحميل الإحصائيات من الخادم.");
        const highUsageWarning = Number(result.openai_attempts_24h || 0) >= 15
          ? "\nملاحظة: تُعرض هنا سجلات الاستخدام الخارجي السابقة فقط؛ المسارات الحالية تعمل داخلياً."
          : "";
        stats.textContent = "آخر 30 يوم (منذ تفعيل العداد)\nمحاولات الخدمة الخارجية المسجلة سابقاً: " + result.openai_attempts +
          "\nتقارير مباشرة بالمحرك الداخلي: " + result.offline_reports +
          "\nنسبة المسار المباشر: " + result.direct_route_percent + "%" +
          "\n\nآخر 24 ساعة\nمحاولات الخدمة الخارجية السابقة: " + Number(result.openai_attempts_24h || 0) +
          "\nتقارير مباشرة: " + Number(result.offline_reports_24h || 0) + highUsageWarning +
          "\n\nإجمالي الاستخدام المسجل: " + result.total_recorded +
          "\n\n📉 قياس الرموز من الطلبات الجديدة" +
          "\nرموز الإدخال: " + Number(result.openai_input_tokens || 0).toLocaleString("en-US") +
          "\nرموز الإخراج: " + Number(result.openai_output_tokens || 0).toLocaleString("en-US") +
          "\nإجمالي الرموز: " + Number(result.openai_total_tokens || 0).toLocaleString("en-US") +
          "\nالطلبات المقاسة بالرموز: " + Number(result.openai_successful_with_token_data || 0) +
          "\n\nآخر فحص: " + new Date(result.checked_at || Date.now()).toLocaleString("ar") +
          "\n\n🟢 المسارات المطوّرة تعمل بمحركات داخلية ولا تستدعي خدمة ذكاء اصطناعي خارجية. الأرقام أعلاه تاريخية من سجلات الاستخدام السابقة فقط؛ هذا العداد لا ينفذ أي استدعاء خارجي.";
      } catch (e) { stats.textContent = "تعذر تحميل الإحصائيات: " + (e?.message || "تحقق من صلاحية قراءة سجل التدقيق."); }
      finally { refresh.disabled = false; }
    }
    stats.textContent = "اضغط «تحديث الإحصائيات» لقراءة السجل عند الحاجة.";
    panel.append(title,note,stats,refresh);
    const status = document.getElementById("baranAdminAssistantStatus");
    if (status && status.parentNode === host) status.insertAdjacentElement("afterend", panel); else host.appendChild(panel);
  }

  function installDepartmentTeam() {
    const host = document.getElementById("baranAdminAssistant");
    if (!host || document.getElementById("baranAiTeam")) return;
    const panel = document.createElement("div");
    panel.id = "baranAiTeam";
    panel.style.cssText = "margin-top:16px;padding:14px;border:1px solid #675078;border-radius:14px;background:#100b16";
    const heading = document.createElement("h3");
    heading.textContent = "🤖 فريق Baran AI — مساعدين متخصصين";
    heading.style.margin = "0 0 6px";
    const note = document.createElement("p");
    note.className = "small";
    note.textContent = "اختر خبيراً من فريق Baran AI. كل خبير يراجع بيانات المتجر المتاحة ويعطيك تشخيصاً وأولويات وخطوات عملية. الفريق لا ينفذ تغييرات بنفسه.";
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px";
    teamTasks.forEach(([emoji, label, prompt]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = emoji + " " + label;
      button.style.cssText = "width:100%;min-height:46px;padding:10px;font-size:13px";
      button.addEventListener("click", () => { if (label === "مدير المنتجات") void runProductCatalogAudit(); else void send(prompt); });
      grid.appendChild(button);
    });
    const safety = document.createElement("div");
    safety.className = "ops-muted";
    safety.style.marginTop = "10px";
    safety.textContent = "🔒 الفريق للتحليل والتخطيط فقط. لا يغيّر الأرصدة أو الإيداعات أو الاستردادات أو الطلبات أو الأسعار أو الموردين أو إعدادات API، ولا يدّعي تنفيذ شيء لم ينفذه.";
    panel.append(heading, note, grid, safety);
    const status = document.getElementById("baranAdminAssistantStatus");
    if (status && status.parentNode === host) status.insertAdjacentElement("afterend", panel);
    else host.appendChild(panel);
  }


  // Safe administrative actions: AI drafts a restricted product edit; administrator previews and confirms.
  let pendingSafeProposal = null;
  async function callSafeAction(payload) {
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    const session = sessionData?.session;
    if (sessionError || !session) throw new Error("انتهت جلسة الدخول. سجّل دخولك من جديد.");
    const response = await fetch(SUPABASE_URL + "/functions/v1/baran-admin-safe-actions", {
      method: "POST",
      headers: {"Authorization":"Bearer " + session.access_token,"apikey":SUPABASE_KEY,"Content-Type":"application/json"},
      body: JSON.stringify(payload)
    });
    let result = {};
    try { result = await response.json(); } catch (_) {}
    if (!response.ok) throw new Error(result.error || "تعذر تنفيذ طلب الإدارة الآمن.");
    return result;
  }
  function formatOfflineReport(result) {
    const stamp = new Date(result?.data_updated_at || Date.now()).toLocaleString("ar");
    const reply = String(result?.reply || "").replace(/وقت قراءة البيانات:\s*[^\n]*/, "وقت قراءة البيانات: " + stamp);
    return { reply, stamp };
  }

  function isOfflineReadOnlyQuery(command) {
    return /(?:تقرير|ملخص|حالة|افحص|فحص|راجع|اعرض|قائمة|تحليل|حلل|كم عدد|عدد|مراقبة|الأولويات|الأولوية|التذاكر|الطلبات|المنتجات|الموردين|المورد|الربح|الأرباح|المبيعات|التقييمات|سجل التدقيق|الأمان|جاهزية المتجر|وضع المتجر|شو بتتذكر|شو تتذكر|الذاكرة|قرارات المشروع|المشاكل|مشكلة|عطل|أعطال|تشخيص|المؤجل|المؤجلة|شو ناقص|شو لازم|شو صار)/i.test(command);
  }
  function isFinancialReadOnlyQuery(command) {
    const financial = /(?:مال(?:ي|ية)|مبيعات|المبيعات|إيراد|ايراد|تكلفة|تكاليف|مصاريف|مصروفات|أرباح|ارباح|ربح|صافي)/i.test(command);
    const analysis = /(?:حلل|تحليل|تقرير|قراءة فقط|من السجلات|افصل|ميّز|ميز|اشرح|ما ينقص|دون أي حركة|بدون تعديل)/i.test(command);
    const explicitMutation = /(?:ضيف مصروف|أضف مصروف|اضف مصروف|سجل مصروف|سجّل مصروف|اعتمد|ارفض|حوّل|حول|نفّذ|نفذ|عدّل|عدل|غيّر|غير|اربط|افتح|أغلق)/i.test(command);
    return financial && analysis && !explicitMutation;
  }
  function isLikelyAdminAction(command) {
    // Structured create commands must enter the safe preview flow even when
    // the user omits an explicit verb such as "أنشئ".
    if (/^\s*(?:منتج\s+جديد|مورد\s+جديد|إعلان\s+صيانة)\s*:/i.test(command)) return true;
    const explicitAction = /(?:ضيف|أضف|اضف|نضيف|أضيف|انشئ|أنشئ|إنشاء|اضافة|إضافة|سجّل|سجل\s+(?:مصروف|ملاحظة|سلفة|حوالة|دفعة|قيد(?:\s+مالي)?|طلب\s+يدوي)|عدّل|عدل|نعدل|غيّر|غير|اربط|نربط|فعّل|فعل|نفعّل|عطّل|عطل|اعتمد|ارفض|أغلق|اغلق|افتح|انشر|حدّث|حدث|اجعل|حوّل|حول|حط|بدّل|بدل|اكتب ملاحظة|ضيف ملاحظة|سجل ملاحظة|نفّذ|نفذ|تفعيل|تعطيل|نشر مسودة|تعديل سعر|تعديل منتج|تغيير حالة)/i.test(command);
    const intentAction = /(?:بدي|اريد|أريد|خلينا|ممكن)\s+.{0,35}(?:إضافة|اضافة|إنشاء|انشاء|تعديل|ربط|تفعيل|تعطيل|نشر|اعتماد|رفض)/i.test(command);
    return explicitAction || intentAction;
  }
  async function handleMainChatAction(command) {
    const card = addMessage("🛠️ عم حضّر معاينة المهمة من نفس المحادثة…", "bot");
    try {
      const planned = await callSafeAction({mode:"plan",command});
      if (planned?.diagnostic && Array.isArray(planned.diagnostic.tables)) {
        const d = planned.diagnostic;
        const lines = d.tables.map((t) =>
          (t.accessible ? "✅ " : "❌ ") + t.table +
          " — " + (t.accessible ? ("السجلات: " + (t.row_count ?? "غير معروف")) : ("خطأ: " + (t.error || "تعذر القراءة")))
        );
        const message = "🟣 تشخيص نظام الولاء — قراءة فقط\n" +
          (d.message || "فحص مباشر للجداول دون تعديل البيانات.") + "\n\n" +
          lines.join("\n") + "\n\n" +
          (d.all_accessible ? "✅ جميع الجداول الستة قابلة للقراءة." : "⚠️ بعض الجداول تحتاج مراجعة صلاحيات.") +
          "\nلم يتم تغيير النقاط أو القسائم أو أرصدة الزبائن.";
        if (card) { card.textContent = message; card.style.whiteSpace = "pre-wrap"; }
        history.push({role:"assistant",content:message}); history=history.slice(-10);
        return;
      }
      const p = planned?.proposal;
      if (!p) { if (card) card.textContent = planned?.error || "ما قدرت أجهّز معاينة آمنة. ما تم تغيير أي بيانات."; return; }
      const labels = {product:"تعديل منتج",product_create:"إنشاء منتج",supplier:"تعديل مورد",supplier_create:"إضافة مورد",supplier_product:"تعديل ربط مورد ومنتج",supplier_product_create:"إنشاء ربط مورد ومنتج",ticket:"تحديث تذكرة",review:"تحديث تقييم",order_status:"تحديث حالة طلب",announcement_create:"إنشاء مسودة إعلان",announcement_publish:"نشر إعلان",fulfillment_note:"تعديل ملاحظة تنفيذ",supplier_product_note:"تعديل ملاحظة ربط"};
      const details = JSON.stringify({العنصر:p.target_name||p.target_key,السبب:p.reason,قبل:p.before,التغييرات:p.changes,تنبيه:planned.notice||""},null,2);
      if (planned.auto_execute === true) {
        const done = await callSafeAction({mode:"execute",confirm:true,proposal:p});
        const message = "✅ " + (done.message || "تم تنفيذ المهمة وتسجيلها.") + "\n" + (done.notice || "");
        if (card) card.textContent = message;
        history.push({role:"assistant",content:message}); history=history.slice(-10); return;
      }
      if (card) {
        card.textContent = "📋 معاينة: " + (labels[p.target_type] || "مهمة إدارية") + "\n" + details + "\n\nراجع التفاصيل قبل التأكيد. لم يتم تنفيذ أي تغيير بعد.";
        card.style.whiteSpace="pre-wrap";card.style.padding="12px";card.style.border="1px solid #8b6ab0";card.style.borderRadius="12px";
      }
      const actions=document.createElement("div");actions.style.cssText="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px";
      const confirm=document.createElement("button");confirm.type="button";confirm.textContent="✅ تأكيد التنفيذ";confirm.style.cssText="padding:9px 14px;border:0;border-radius:9px;background:#6d3ca0;color:#fff;font-weight:600";
      const cancel=document.createElement("button");cancel.type="button";cancel.textContent="إلغاء";cancel.style.cssText="padding:9px 14px;border:1px solid #888;border-radius:9px;background:transparent;color:inherit";
      actions.append(confirm,cancel);card.appendChild(actions);
      confirm.addEventListener("click",async()=>{
        confirm.disabled=true;cancel.disabled=true;confirm.textContent="جارٍ التنفيذ…";
        try{
          const done=await callSafeAction({mode:"execute",confirm:true,proposal:p});actions.remove();
          const resultText="✅ "+(done.message||"تم تنفيذ المهمة وتسجيلها.")+(done.warning?"\n⚠️ "+done.warning:"")+(done.notice?"\n"+done.notice:"");
          card.appendChild(document.createTextNode("\n"+resultText));history.push({role:"assistant",content:resultText});history=history.slice(-10);
        }catch(error){confirm.disabled=false;cancel.disabled=false;confirm.textContent="إعادة المحاولة";const err=document.createElement("p");err.textContent="لم يتم تأكيد التنفيذ: "+(error?.message||"خطأ غير معروف");card.appendChild(err);}
      });
      cancel.addEventListener("click",()=>{actions.remove();card.appendChild(document.createTextNode("\nتم إلغاء المعاينة؛ لم يتم تغيير أي بيانات."));history.push({role:"assistant",content:"تم إلغاء المعاينة؛ لم يتم تغيير أي بيانات."});history=history.slice(-10);});
    }catch(error){
      const reason=String(error?.message||"");
      if(/429|rate.?limit|quota|الحد المؤقت|وصلنا للحد/i.test(reason)){
        try{
          const {data:sessionData}=await sb.auth.getSession();
          const session=sessionData?.session;
          if(!session)throw new Error("انتهت جلسة الدخول.");
          const response=await fetch(SUPABASE_URL+"/functions/v1/baran-admin-offline",{
            method:"POST",
            headers:{"Authorization":"Bearer "+session.access_token,"apikey":SUPABASE_KEY,"Content-Type":"application/json"},
            body:JSON.stringify({question:command})
          });
          const result=await response.json().catch(()=>({}));
          if(!response.ok||!result.reply)throw new Error(result.error||"تعذر تجهيز قراءة احتياطية.");
          if(card)card.textContent="⚠️ تعذر تحليل أمر التغيير بالمحرك الداخلي. لم يتم أي تعديل.\n\n"+result.reply;
          return;
        }catch(fallbackError){
          if(card)card.textContent="تعذر تجهيز المعاينة الداخلية والتقرير الاحتياطي: "+(fallbackError?.message||"خطأ غير معروف")+"\nلم يتم تنفيذ أي تغيير.";
          return;
        }
      }
      if(card)card.textContent="تعذر تجهيز المعاينة: "+reason+"\nلم يتم تنفيذ أي تغيير.";
    }
  }
  function installSafeActions() {
    const host = document.getElementById("baranSafeActionsHost");
    if (!host || document.getElementById("baranSafeActions")) return;
    const panel = document.createElement("section");
    panel.id = "baranSafeActions";
    panel.style.cssText = "margin-top:16px;padding:14px;border:1px solid #8b6ab0;border-radius:14px;background:#171020";
    const heading = document.createElement("h3"); heading.textContent = "🛠️ تنفيذ المهام الإدارية الآمنة"; heading.style.margin = "0 0 6px";
    const note = document.createElement("p"); note.className = "small";
    note.textContent = "يعمل مخطط المهام بقواعد داخلية محددة فقط، دون أي خدمة ذكاء اصطناعي خارجية. الأوامر التي لا يفهمها بدقة يرفضها ويطلب توضيحاً بدلاً من التخمين. يمكنه تجهيز تعديلات المنتجات والموردين والتذاكر والتقييمات والروابط ضمن الصلاحيات المحددة. راجع المعاينة قبل التأكيد؛ المنتجات الجديدة تُنشأ غير نشطة. العمليات المالية الحساسة خارج صلاحياته."
    const input = document.createElement("textarea"); input.id = "baranSafeActionInput"; input.rows = 3; input.maxLength = 700;
    input.placeholder = "اكتب طلبك بشكل طبيعي… مثال: ضيف ملاحظة داخلية على ربط منتج HomsCard";
    input.style.cssText = "width:100%;box-sizing:border-box;margin:8px 0;padding:11px;border-radius:9px;background:#0e0a13;color:#fff;border:1px solid #69527c";
    const plan = document.createElement("button"); plan.type = "button"; plan.textContent = "جهّز معاينة التعديل"; plan.style.cssText = "width:100%;min-height:44px;margin:4px 0;padding:10px";
    const preview = document.createElement("div"); preview.id = "baranSafeActionPreview";
    preview.style.cssText = "display:none;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px;padding:12px;border:1px solid #554363;border-radius:10px;background:#0d0a12;font-size:13px;line-height:1.7";
    const confirm = document.createElement("button"); confirm.type = "button"; confirm.textContent = "أوافق على تنفيذ التعديل المعروض";
    confirm.style.cssText = "display:none;width:100%;min-height:46px;margin-top:9px;padding:10px;background:#6d3fa0;color:#fff;border:0;border-radius:9px";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "إلغاء المعاينة";
    cancel.style.cssText = "display:none;width:100%;min-height:40px;margin-top:6px;padding:8px";
    const status = document.createElement("p"); status.className = "small"; status.style.marginTop = "8px"; status.setAttribute("aria-live","polite");
    const safe = document.createElement("p"); safe.className = "ops-muted";
    safe.textContent = "🔒 صلاحيات المساعد التنفيذي: إنشاء منتجات جديدة كمسودات غير نشطة، وتعديل بيانات المنتجات وأسعار البيع بالدولار والليرة؛ إنشاء ربط بين منتج ومورد وإدارة رمز المورد وتكلفة الشراء وعملتها والأولوية ومدة التنفيذ والملاحظات؛ تغيير حالة تذاكر الدعم؛ اعتماد/رفض التقييمات؛ إضافة مورد أو تعديل بياناته العامة؛ وإدارة الملاحظات الداخلية. أي سعر بيع أو تكلفة شراء أو أولوية مورد تحتاج معاينة وموافقة صريحة قبل الحفظ. تغيير حالة الطلب محصور بالانتقال من pending إلى processing أو من processing إلى failed وقد يرسل إشعاراً للزبون. يمكنه إنشاء مسودة إعلان، أما النشر الجماعي فيحتاج موافقة منفصلة. لا يملك مسار الإجراءات هذا صلاحية تعديل أرصدة الزبائن أو المحافظ أو الإيداعات أو التحويلات أو الاستردادات أو سعر الصرف، ولا تنفيذ شحن فعلي أو استدعاء API مورد أو تغيير مفاتيح API أو الصلاحيات. جميع التعديلات تسجل في سجل التدقيق.";
    panel.append(heading,note,input,plan,preview,confirm,cancel,status,safe);
    const headingNode = host.querySelector("h2");
    if (headingNode && headingNode.parentNode === host) headingNode.insertAdjacentElement("afterend", panel);
    else host.insertBefore(panel, host.firstChild);

    plan.addEventListener("click", async () => {
      const command = input.value.trim();
      if (command.length < 5) { status.textContent = "اكتب طلباً واضحاً أولاً."; return; }
      plan.disabled = true; confirm.style.display = "none"; cancel.style.display = "none"; pendingSafeProposal = null;
      status.textContent = "عم حضّر اقتراحاً وأتحقق من حدود الصلاحيات…";
      try {
        const result = await callSafeAction({mode:"plan",command});
        if (result.auto_execute === true) {
          const p = result.proposal;
          if (!p || !["fulfillment_note","supplier_product_note","supplier"].includes(p.target_type) ||
              (p.target_type === "supplier" && (Object.keys(p.changes || {}).length !== 1 || !Object.prototype.hasOwnProperty.call(p.changes,"notes")))) {
            throw new Error("رفضت الواجهة التنفيذ التلقائي لأن نوع المهمة لا يطابق قائمة المهام الداخلية المسموحة.");
          }
          preview.textContent = "مهمة داخلية آمنة: " + p.target_name + " (" + p.target_key + ")\n" +
            "طريقة الفهم: محرك داخلي بقواعد محددة\n" +
            "التغيير: " + JSON.stringify(p.changes,null,2) + "\n" +
            "سيتم حفظ الملاحظة الداخلية فقط، مع سجل تدقيق، دون إشعار الزبون.";
          preview.style.display = "block";
          status.textContent = "تم التحقق من أنها مهمة داخلية فقط. جاري التنفيذ والتسجيل…";
          const done = await callSafeAction({mode:"execute",confirm:true,proposal:p});
          preview.textContent += "\n\nالنتيجة المسجلة:\n" + JSON.stringify(done.record || {},null,2);
          status.textContent = done.warning || "✅ " + (done.message || "تم تنفيذ المهمة الداخلية وتسجيلها في سجل التدقيق.");
          return;
        }
        pendingSafeProposal = result.proposal; const p = result.proposal;
        preview.textContent = (p.target_type === "product_create" ? "إنشاء منتج جديد: " : p.target_type === "ticket" ? "تذكرة الدعم: " : p.target_type === "review" ? "تقييم الزبون: " : (p.target_type === "supplier" || p.target_type === "supplier_create") ? "المورد: " : p.target_type === "fulfillment_note" ? "ملاحظات تنفيذ الطلب: " : (p.target_type === "supplier_product_note" || p.target_type === "supplier_product") ? "ربط المورد بالمنتج: " : p.target_type === "supplier_product_create" ? "إنشاء ربط مورد ومنتج: " : p.target_type === "order_status" ? "حالة الطلب: " : (p.target_type === "announcement_create" || p.target_type === "announcement_publish") ? "إعلان المتجر: " : "المنتج: ") + p.target_name + " (" + p.target_key + ")\nسبب التعديل: " + p.reason +
          "\n\nالقيم الحالية:\n" + JSON.stringify(p.before,null,2) +
          "\n\nالقيم المقترحة:\n" + JSON.stringify(p.changes,null,2) +
          "\n\n" + (p.target_type === "ticket" ? "تنبيه: تغيير حالة التذكرة قد يرسل إشعاراً للزبون. " : p.target_type === "review" ? "سيتم اعتماد التقييم أو رفضه فقط، دون كتابة رد أو حذف. " : p.target_type === "order_status" ? "تنبيه: تغيير الحالة قد يرسل إشعاراً للزبون، ولا يسمح بإكمال الطلب أو إلغائه. " : p.target_type === "announcement_create" ? "سيتم إنشاء مسودة فقط دون إرسال إشعارات. " : p.target_type === "announcement_publish" ? "تنبيه: سيتم إرسال إشعار لكل حساب زبون غير إداري، وقد تصل إشعارات الهاتف حسب الاشتراك. لا يمكن التراجع عن الإرسال. " : "") + "لن يتم الحفظ إلا بعد موافقتك الصريحة.";
        preview.style.display = "block"; confirm.style.display = "block"; cancel.style.display = "block";
        status.textContent = "المعاينة جاهزة. راجع كل قيمة قبل التأكيد.";
      } catch(error) { preview.style.display = "none"; status.textContent = error?.message || "تعذر إعداد المعاينة."; }
      finally { plan.disabled = false; }
    });
    cancel.addEventListener("click", () => {
      pendingSafeProposal = null; preview.style.display = "none"; confirm.style.display = "none"; cancel.style.display = "none";
      status.textContent = "تم إلغاء المعاينة؛ لم يتم تغيير أي بيانات.";
    });
    confirm.addEventListener("click", async () => {
      if (!pendingSafeProposal) { status.textContent = "لا توجد معاينة صالحة للتنفيذ."; return; }
      confirm.disabled = true; cancel.disabled = true; status.textContent = "عم نفّذ التعديل المؤكد وأسجّل العملية…";
      try {
        const result = await callSafeAction({mode:"execute",confirm:true,proposal:pendingSafeProposal});
        pendingSafeProposal = null; confirm.style.display = "none"; cancel.style.display = "none";
        status.textContent = result.warning || "✅ " + (result.message || "تم تنفيذ التعديل وتسجيله.");
        preview.textContent = "النتيجة المسجلة:\n" + JSON.stringify(result.record || result.product || {},null,2);
      } catch(error) { status.textContent = error?.message || "تعذر تنفيذ التعديل."; }
      finally { confirm.disabled = false; cancel.disabled = false; }
    });
  }

  function initializeAdminEnhancements() {
    // The admin host can be inserted before the main inline script creates
    // the Supabase client. Wait for the client; the main page calls this again
    // immediately after assigning window.baranSupabaseClient.
    if (!window.baranSupabaseClient) return;
    try { installSafeActions(); } catch (error) { console.error("Baran safe actions UI:", error); }
    try { installDepartmentTeam(); } catch (error) { console.error("Baran AI team UI:", error); }
    try { installAiUsagePanel(); } catch (error) { console.error("Baran AI usage UI:", error); }
  }
  window.initializeBaranAdminEnhancements = initializeAdminEnhancements;
  window.refreshBaranAiUsageStats = function () {
    initializeAdminEnhancements();
    const panel = document.getElementById("baranAiUsagePanel");
    const button = panel && panel.querySelector("button");
    if (button) button.click();
    else {
      const status = document.getElementById("baranAdminAssistantStatus");
      if (status) status.textContent = "تعذر إظهار عدّاد الإحصائيات. تحقق من اتصال الإدارة ثم حدّث الصفحة.";
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeAdminEnhancements, { once: true });
  } else {
    initializeAdminEnhancements();
  }
})();
