/* BARAN Live Inspector — local, read-only UI diagnostics. No network calls or customer values. */
(function () {
  "use strict";
  if (window.mountBaranLiveInspector) return;

  const errorLog = [];
  window.addEventListener("error", event => {
    errorLog.push({ type: "error", message: String(event.message || "Runtime error").slice(0, 120) });
    if (errorLog.length > 20) errorLog.shift();
  });
  window.addEventListener("unhandledrejection", event => {
    const reason = event.reason;
    errorLog.push({ type: "promise", message: String(reason?.message || reason || "Unhandled rejection").slice(0, 120) });
    if (errorLog.length > 20) errorLog.shift();
  });

  const styleId = "baran-live-inspector-style";
  function addStyles() {
    if (document.getElementById(styleId)) return;
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = [
      ".baran-inspector{display:grid;gap:14px;margin:14px 0}",
      ".baran-inspector-card{min-width:0;padding:14px;border:1px solid #574369;border-radius:15px;background:linear-gradient(145deg,#21182b,#120e17)}",
      ".baran-inspector-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}",
      ".baran-inspector-stat{padding:11px;border:1px solid #493858;border-radius:11px;background:#100c15;min-width:0}",
      ".baran-inspector-stat strong{display:block;font-size:22px;color:#e5d4f1}",
      ".baran-inspector-stat span,.baran-inspector-muted{font-size:12px;color:#b9a9c9}",
      ".baran-inspector-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}",
      ".baran-inspector-actions button{flex:1 1 145px}",
      ".baran-inspector-findings{display:grid;gap:7px;margin-top:10px}",
      ".baran-inspector-finding{padding:10px;border:1px solid #493858;border-radius:10px;background:#100c15;overflow-wrap:anywhere}",
      ".baran-inspector-finding[data-level=warning]{border-color:#8b7047}",
      ".baran-inspector-finding[data-level=success]{border-color:#47765d}",
      ".baran-inspector-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}",
      ".baran-inspector-nav button{min-width:0;white-space:normal}",
      ".baran-inspector-report{width:100%;min-height:145px;margin-top:9px;padding:10px;border:1px solid #493858;border-radius:10px;background:#0b0910;color:#eee8f4;font:12px/1.7 monospace;direction:ltr;text-align:left}",
      "@media(max-width:540px){.baran-inspector-grid,.baran-inspector-nav{grid-template-columns:1fr}.baran-inspector-card{padding:11px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function inspect() {
    const ids = new Map();
    document.querySelectorAll("[id]").forEach(node => {
      const id = node.id;
      if (id) ids.set(id, (ids.get(id) || 0) + 1);
    });
    const duplicateIds = [...ids.entries()].filter(([, count]) => count > 1);
    const buttons = [...document.querySelectorAll("button,[role=button]")];
    const unnamedButtons = buttons.filter(node =>
      !String(node.getAttribute("aria-label") || "").trim() &&
      !String(node.getAttribute("title") || "").trim() &&
      !String(node.textContent || "").trim()
    );
    const controls = [...document.querySelectorAll("input,select,textarea")];
    const unlabeledControls = controls.filter(node => {
      if (node.type === "hidden" || node.getAttribute("aria-hidden") === "true") return false;
      const id = node.id;
      const hasLabel = !!node.labels?.length || !!node.closest("label");
      return !hasLabel && !String(node.getAttribute("aria-label") || "").trim() &&
        !String(node.getAttribute("aria-labelledby") || "").trim();
    });
    const anchors = [...document.querySelectorAll('a[href^="#"]')];
    const brokenAnchors = anchors.filter(node => {
      const target = node.getAttribute("href").slice(1);
      if (!target) return false;
      try { return !document.getElementById(decodeURIComponent(target)); }
      catch (_) { return true; }
    });
    const emptyLinks = [...document.querySelectorAll("a")].filter(node => {
      const href = String(node.getAttribute("href") || "").trim();
      return !href || href === "#";
    });
    const brokenImages = [...document.images].filter(img => img.complete && img.naturalWidth === 0 && !!img.currentSrc).length;
    const smallTapTargets = buttons.filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
    }).length;
    const unlabeledLinks = [...document.querySelectorAll("a[href]")].filter(node =>
      !String(node.getAttribute("aria-label") || "").trim() &&
      !String(node.textContent || "").trim() &&
      !node.querySelector("img[alt],svg[aria-label],svg title")
    ).length;
    const failedResources = performance.getEntriesByType("resource").filter(entry =>
      typeof entry.responseStatus === "number" && entry.responseStatus >= 400
    ).length;
    const navigationTiming = performance.getEntriesByType("navigation")[0];
    const domReadyMs = navigationTiming ? Math.round(navigationTiming.domContentLoadedEventEnd - navigationTiming.startTime) : null;
    const pageLoadMs = navigationTiming && navigationTiming.loadEventEnd > 0 ? Math.round(navigationTiming.loadEventEnd - navigationTiming.startTime) : null;
    const activePanel = document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])");
    const viewportWidth = document.documentElement.clientWidth;
    const documentWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0);
    const sections = [...document.querySelectorAll("#admin .admin-subpanel[data-admin-panel]")].map(panel => ({
      id: panel.dataset.adminPanel,
      title: panel.querySelector(".admin-subpanel-head h2")?.textContent?.trim() || panel.dataset.adminPanel
    }));
    return {
      checkedAt: new Date().toISOString(),
      viewport: viewportWidth + "px",
      horizontalOverflow: documentWidth > viewportWidth + 4,
      activeSection: activePanel?.dataset.adminPanel || "مركز الأقسام",
      sectionCount: sections.length,
      buttonCount: buttons.length,
      controlCount: controls.length,
      duplicateIds,
      unnamedButtons: unnamedButtons.length,
      unlabeledControls: unlabeledControls.length,
      brokenAnchors: brokenAnchors.length,
      emptyLinks: emptyLinks.length,
      brokenImages,
      smallTapTargets,
      unlabeledLinks,
      failedResources,
      domReadyMs,
      pageLoadMs,
      runtimeErrors: errorLog.length,
      sections
    };
  }

  function buildReport(result) {
    const lines = [
      "BARAN GAME — تقرير فحص الواجهة المحلي",
      "وقت الفحص: " + result.checkedAt,
      "القسم المفتوح: " + result.activeSection,
      "عرض الشاشة: " + result.viewport,
      "أقسام الإدارة: " + result.sectionCount,
      "الأزرار والعناصر القابلة للنقر: " + result.buttonCount,
      "حقول الإدخال: " + result.controlCount,
      "",
      "الملاحظات البنيوية:",
      "معرّفات HTML مكررة: " + result.duplicateIds.length,
      "أزرار بلا اسم واضح لقارئ الشاشة: " + result.unnamedButtons,
      "حقول بلا تسمية وصول: " + result.unlabeledControls,
      "روابط داخلية هدفها مفقود: " + result.brokenAnchors,
      "روابط فارغة أو # فقط: " + result.emptyLinks,
      "صور لم تُحمّل: " + result.brokenImages,
      "أزرار أصغر من 44px: " + result.smallTapTargets,
      "روابط بلا اسم وصول: " + result.unlabeledLinks,
      "موارد HTTP فاشلة المرصودة: " + result.failedResources,
      "زمن جاهزية DOM: " + (result.domReadyMs === null ? "غير متاح" : result.domReadyMs + "ms"),
      "زمن تحميل الصفحة: " + (result.pageLoadMs === null ? "غير متاح" : result.pageLoadMs + "ms"),
      "أخطاء JavaScript المرصودة منذ فتح الفاحص: " + result.runtimeErrors,
      "تجاوز أفقي لمقاس الشاشة: " + (result.horizontalOverflow ? "نعم" : "لا"),
      "",
      "أقسام الإدارة:",
      ...result.sections.map(section => "- " + section.title + " [" + section.id + "]"),
      "",
      "الفحص الحي لجميع الأقسام:",
      ...(result.liveScan ? [
        "تم فحصه: " + result.liveScan.checkedCount + "/" + result.liveScan.expectedCount,
        "ناجح: " + result.liveScan.passedCount,
        "فاشل: " + result.liveScan.failedCount,
        "أخطاء JavaScript الجديدة: " + result.liveScan.newRuntimeErrors.length,
        "موارد فاشلة جديدة: " + result.liveScan.newFailedResources.length,
        ...result.liveScan.sections.map(section => "- " + section.id + ": " + section.status + (section.reason ? " — " + section.reason : ""))
      ] : ["لم يُشغّل بعد."]),
      "",
      "الخصوصية: لم تُقرأ قيم الحقول أو بيانات العملاء أو الأرصدة أو الطلبات، ولم تُرسل أي بيانات إلى خادم خارجي.",
      "حدود الفحص: هذا فحص بنيوي للواجهة وليس إثباتاً بأن كل زر أو عملية خلفية تعمل."
    ];
    return lines.join("\n");
  }

  window.mountBaranLiveInspector = function (mount) {
    const target = mount || document.getElementById("baranLiveInspectorMount");
    if (!target || target.dataset.mounted === "true") return;
    target.dataset.mounted = "true";
    addStyles();

    const root = element("div", "baran-inspector");
    const intro = element("div", "baran-inspector-card");
    intro.append(
      element("h3", "", "🧭 فاحص BARAN المباشر"),
      element("p", "baran-inspector-muted", "يفحص الواجهة الحالية أو يفتح أقسام الإدارة واحداً واحداً عبر نظام التنقل الحقيقي ويتأكد من تحميلها وعرضها. الفحص قراءة فقط؛ لا يضغط أزرار العمليات ولا يقرأ قيم الحقول أو بيانات الزبائن والأرصدة.")
    );
    const stats = element("div", "baran-inspector-grid");
    const findings = element("div", "baran-inspector-findings");
    const status = element("p", "baran-inspector-muted", "جاهز للفحص. افتح أي قسم ثم شغّل الفحص لمراجعته.");
    const report = element("textarea", "baran-inspector-report");
    report.readOnly = true;
    report.setAttribute("aria-label", "تقرير الفحص المحلي");
    report.placeholder = "سيظهر التقرير هنا بعد الفحص.";
    const actions = element("div", "baran-inspector-actions");
    const scanButton = element("button", "", "🔍 افحص الواجهة الحالية");
    scanButton.type = "button";
    const liveScanButton = element("button", "secondary", "🧪 فحص حي لكل أقسام الإدارة");
    liveScanButton.type = "button";
    const captureButton = element("button", "secondary", "📷 التقط صورة للواجهة");
    captureButton.type = "button";
    const copyButton = element("button", "secondary", "نسخ تقرير الفحص");
    copyButton.type = "button";
    copyButton.disabled = true;
    actions.append(scanButton, liveScanButton, captureButton, copyButton);
    intro.append(actions, status);
    const findingsCard = element("div", "baran-inspector-card");
    findingsCard.append(element("h3", "", "نتائج الفحص"));
    findingsCard.append(stats, findings);
    const navigationCard = element("div", "baran-inspector-card");
    navigationCard.append(element("h3", "", "التنقل بين أقسام الإدارة"));
    navigationCard.append(element("p", "baran-inspector-muted", "اختر قسماً لفتحه. لن ينفذ الفاحص أزرار الشراء أو الاعتماد أو التعديل داخله."));
    const nav = element("div", "baran-inspector-nav");
    const sections = [...document.querySelectorAll("#admin .admin-subpanel[data-admin-panel]")];
    sections.forEach(panel => {
      const id = panel.dataset.adminPanel;
      const title = panel.querySelector(".admin-subpanel-head h2")?.textContent?.trim() || id;
      const button = element("button", "secondary", title);
      button.type = "button";
      button.addEventListener("click", async () => {
        if (typeof window.showAdminPanel !== "function") {
          status.textContent = "تعذر الوصول إلى نظام تنقل لوحة الإدارة.";
          return;
        }
        button.disabled = true;
        status.textContent = "جاري فتح قسم " + title + "...";
        try {
          await window.showAdminPanel(id);
          status.textContent = "تم فتح القسم. ارجع إلى الفاحص من مركز الإدارة لإجراء فحص جديد.";
        } catch (error) {
          status.textContent = "تعذر فتح القسم: " + (error?.message || "خطأ غير معروف");
        } finally {
          button.disabled = false;
        }
      });
      nav.appendChild(button);
    });
    navigationCard.appendChild(nav);
    const reportCard = element("div", "baran-inspector-card");
    reportCard.append(element("h3", "", "تقرير قابل للمشاركة"));
    reportCard.append(element("p", "baran-inspector-muted", "التقط صورة للشاشة الحالية إن كان المتصفح يدعم مشاركة الشاشة، أو استخدم لقطة شاشة الهاتف. الصورة لا تُرسل تلقائياً؛ ارفعها بنفسك في محادثتنا حتى أراجع التصميم بصرياً."));
    reportCard.append(report);
    root.append(intro, findingsCard, navigationCard, reportCard);
    target.replaceChildren(root);

    function render(result) {
      const values = [
        ["المعرّفات المكررة", result.duplicateIds.length],
        ["أزرار بلا تسمية", result.unnamedButtons],
        ["حقول بلا تسمية", result.unlabeledControls],
        ["روابط داخلية مكسورة", result.brokenAnchors],
        ["روابط فارغة", result.emptyLinks],
        ["صور معطوبة", result.brokenImages],
        ["أزرار صغيرة", result.smallTapTargets],
        ["روابط بلا تسمية", result.unlabeledLinks],
        ["موارد فاشلة", result.failedResources],
        ["جاهزية DOM (ms)", result.domReadyMs === null ? "—" : result.domReadyMs],
        ["تحميل الصفحة (ms)", result.pageLoadMs === null ? "—" : result.pageLoadMs],
        ["أخطاء JavaScript", result.runtimeErrors],
        ["تجاوز أفقي", result.horizontalOverflow ? "نعم" : "لا"],
        ["أقسام فُحصت حياً", result.liveScan ? result.liveScan.passedCount + "/" + result.liveScan.expectedCount : "لم يُشغّل"],
        ["أقسام فشل فحصها", result.liveScan ? result.liveScan.failedCount : "—"],
        ["القسم المفتوح", result.activeSection]
      ];
      stats.replaceChildren();
      values.forEach(([label, value]) => {
        const card = element("div", "baran-inspector-stat");
        card.append(element("strong", "", String(value)), element("span", "", label));
        stats.appendChild(card);
      });
      findings.replaceChildren();
      const issues = [];
      if (result.duplicateIds.length) issues.push(["warning", "يوجد " + result.duplicateIds.length + " معرّف HTML مكرر."]);
      if (result.unnamedButtons) issues.push(["warning", "يوجد " + result.unnamedButtons + " زر بلا اسم وصول واضح."]);
      if (result.unlabeledControls) issues.push(["warning", "يوجد " + result.unlabeledControls + " حقل إدخال بلا تسمية وصول واضحة."]);
      if (result.brokenAnchors) issues.push(["warning", "يوجد " + result.brokenAnchors + " رابط داخلي يشير إلى هدف غير موجود."]);
      if (result.emptyLinks) issues.push(["warning", "يوجد " + result.emptyLinks + " رابط فارغ أو يشير إلى # فقط."]);
      if (result.brokenImages) issues.push(["warning", "يوجد " + result.brokenImages + " صورة لم تُحمّل بشكل صحيح."]);
      if (result.smallTapTargets) issues.push(["warning", "يوجد " + result.smallTapTargets + " زر أصغر من 44px وقد يصعب الضغط عليه على الهاتف."]);
      if (result.unlabeledLinks) issues.push(["warning", "يوجد " + result.unlabeledLinks + " رابط بلا اسم واضح لقارئ الشاشة."]);
      if (result.failedResources) issues.push(["warning", "رُصدت " + result.failedResources + " استجابة مورد HTTP فاشلة ضمن الموارد التي يكشف المتصفح حالتها."]);
      if (result.horizontalOverflow) issues.push(["warning", "عرض الصفحة أكبر من عرض الشاشة؛ قد يظهر تمرير أفقي."]);
      if (result.runtimeErrors) issues.push(["warning", "تم رصد " + result.runtimeErrors + " خطأ JavaScript منذ فتح الفاحص."]);
      if (result.liveScan?.failedCount) issues.push(["warning", "فشل تحميل أو عرض " + result.liveScan.failedCount + " قسم أثناء التنقل الحي. راجع تفاصيل التقرير."]);
      if (result.liveScan && !result.liveScan.failedCount && !result.liveScan.newRuntimeErrors.length && !result.liveScan.newFailedResources.length) issues.push(["success", "نجح التنقل الحي وعرض جميع الأقسام دون أخطاء تشغيل أو موارد جديدة فاشلة."]);
      if (!issues.length) issues.push(["success", "لم يرصد الفحص البنيوي ملاحظات ضمن الاختبارات الحالية. هذا لا يغني عن اختبار الأزرار والعمليات فعلياً."]);
      issues.forEach(([level, message]) => {
        const item = element("div", "baran-inspector-finding", message);
        item.dataset.level = level;
        findings.appendChild(item);
      });
      report.value = buildReport(result);
      copyButton.disabled = false;
      status.textContent = "اكتمل الفحص المحلي. " + result.sectionCount + " أقسام إدارة مرئية في خريطة التنقل.";
    }

    captureButton.addEventListener("click", async () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== "function") {
        status.textContent = "هذا المتصفح لا يدعم التقاط الشاشة من داخل الصفحة. استخدم لقطة شاشة الهاتف (زر التشغيل + خفض الصوت) ثم ارفع الصورة في محادثتنا.";
        return;
      }
      captureButton.disabled = true;
      let stream;
      try {
        status.textContent = "اختر مشاركة علامة تبويب المتجر من نافذة المتصفح. لن تُرسل الصورة إلى أي خادم.";
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!video.videoWidth || !video.videoHeight) throw new Error("تعذر قراءة إطار الشاشة");
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("تعذر تجهيز الصورة");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("تعذر إنشاء ملف الصورة")), "image/png"));
        const imageUrl = URL.createObjectURL(blob);
        const download = element("a");
        download.href = imageUrl;
        download.download = "baran-visual-review-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
        download.click();
        window.setTimeout(() => URL.revokeObjectURL(imageUrl), 30000);
        status.textContent = "تم تجهيز صورة الشاشة وحفظها على جهازك. ارفعها هنا لتحليل الألوان والتوزيع والمسافات.";
      } catch (error) {
        status.textContent = "لم تكتمل اللقطة (ربما ألغيت المشاركة أو رفضها المتصفح). يمكنك استخدام لقطة شاشة الهاتف ورفعها هنا.";
      } finally {
        if (stream) stream.getTracks().forEach(track => track.stop());
        captureButton.disabled = false;
      }
    });

    scanButton.addEventListener("click", () => {
      scanButton.disabled = true;
      status.textContent = "جاري فحص عناصر الواجهة دون قراءة بيانات الحقول...";
      try { render(inspect()); }
      catch (error) { status.textContent = "تعذر إكمال الفحص: " + (error?.message || "خطأ غير معروف"); }
      finally { scanButton.disabled = false; }
    });
    liveScanButton.addEventListener("click", async () => {
      if (typeof window.showAdminPanel !== "function") {
        status.textContent = "تعذر الوصول إلى نظام التنقل الحقيقي للوحة الإدارة.";
        return;
      }
      const panels = [...document.querySelectorAll("#admin .admin-subpanel[data-admin-panel]")];
      if (!panels.length) {
        status.textContent = "لم يتم العثور على أقسام الإدارة لفحصها.";
        return;
      }
      const originalPanel = document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])");
      const originalId = originalPanel?.dataset.adminPanel || "ai-inspector";
      const errorsBefore = errorLog.length;
      const failedBefore = new Set(performance.getEntriesByType("resource")
        .filter(entry => typeof entry.responseStatus === "number" && entry.responseStatus >= 400)
        .map(entry => entry.name));
      const sectionResults = [];
      liveScanButton.disabled = true;
      scanButton.disabled = true;
      captureButton.disabled = true;
      status.textContent = "بدأ الفحص الحي. سيتم فتح كل قسم عبر نظام الإدارة دون الضغط على أزرار تنفيذ العمليات...";
      try {
        for (let index = 0; index < panels.length; index++) {
          const panel = panels[index];
          const id = panel.dataset.adminPanel;
          status.textContent = "فحص القسم " + (index + 1) + "/" + panels.length + ": " + id;
          try {
            await Promise.race([
              window.showAdminPanel(id),
              new Promise((_, reject) => window.setTimeout(() => reject(new Error("تجاوز تحميل القسم 20 ثانية")), 20000))
            ]);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const metrics = {
              visible: !panel.hidden && !panel.classList.contains("hidden") && getComputedStyle(panel).display !== "none",
              headings: [...panel.querySelectorAll("h1,h2,h3,h4,[role=heading]")].filter(node => {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
              }).length,
              controls: [...panel.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab]")].filter(node => {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
              }).length,
              textLength: (panel.innerText || "").trim().length,
              horizontalOverflow: panel.scrollWidth > panel.clientWidth + 4
            };
            const valid = metrics.visible && metrics.headings > 0 && metrics.textLength > 20 && !metrics.horizontalOverflow;
            sectionResults.push({ id, status: valid ? "passed" : "failed", ...metrics,
              ...(!valid ? { reason: !metrics.visible ? "القسم لم يصبح مرئياً" : metrics.headings === 0 ? "لا يوجد عنوان ظاهر" : metrics.textLength <= 20 ? "محتوى القسم غير كافٍ" : "تجاوز أفقي داخل القسم" } : {}) });
          } catch (error) {
            sectionResults.push({ id, status: "failed", reason: String(error?.message || "تعذر فتح القسم").slice(0, 140) });
          }
        }
      } finally {
        try {
          await window.showAdminPanel(originalId);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        } catch (error) {
          sectionResults.push({ id: originalId, status: "failed", reason: "تعذر الرجوع للقسم الأصلي: " + String(error?.message || "خطأ").slice(0, 100) });
        }
        liveScanButton.disabled = false;
        scanButton.disabled = false;
        captureButton.disabled = false;
      }
      const newFailedResources = performance.getEntriesByType("resource")
        .filter(entry => typeof entry.responseStatus === "number" && entry.responseStatus >= 400 && !failedBefore.has(entry.name))
        .map(entry => ({ path: (() => { try { return new URL(entry.name).pathname; } catch { return "resource"; } })(), status: entry.responseStatus }));
      const liveScan = {
        checkedAt: new Date().toISOString(),
        expectedCount: panels.length,
        checkedCount: sectionResults.length,
        passedCount: sectionResults.filter(section => section.status === "passed").length,
        failedCount: sectionResults.filter(section => section.status === "failed").length,
        newRuntimeErrors: errorLog.slice(Math.min(errorsBefore, errorLog.length)).map(item => ({ type: item.type, message: item.message })),
        newFailedResources,
        sections: sectionResults
      };
      render({ ...inspect(), liveScan });
      status.textContent = "اكتمل الفحص الحي: " + liveScan.passedCount + "/" + liveScan.expectedCount + " قسم ناجح. لم يتم تنفيذ أي شراء أو اعتماد أو تعديل.";
    });
    copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(report.value);
        status.textContent = "تم نسخ التقرير. أرسله في محادثتنا لتحليل النتائج.";
      } catch (_) {
        report.focus();
        report.select();
        status.textContent = "تعذر النسخ التلقائي. تم تحديد التقرير؛ اختر نسخ من قائمة المتصفح.";
      }
    });
  };
})();
