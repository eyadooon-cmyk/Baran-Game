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
      ".baran-inspector-copy-parts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}",
      ".baran-inspector-copy-parts button{min-width:0;min-height:44px;white-space:normal;overflow-wrap:anywhere}",
      "@media(max-width:540px){.baran-inspector-copy-parts{grid-template-columns:1fr}}",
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

  function auditAdminButtons(panelOverride, options = {}) {
    const activePanel = panelOverride || document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])");
    if (!activePanel) {
      return { panel: null, total: 0, visible: 0, disabled: 0, unnamed: 0, directWiringEvidence: 0, wiringUnverified: 0, sensitiveSkipped: 0, safeOptIn: 0, exercised: 0, safeInteractionsPassed: 0, safeInteractionsFailed: 0, safeInteractions: [], records: [] };
    }
    const isVisible = node => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && !node.hidden;
    };
    const nodes = [...activePanel.querySelectorAll("button, [role=button]")].filter(isVisible);
    const records = nodes.map((node, index) => {
      const labelForClassification = String(node.getAttribute("aria-label") || node.getAttribute("title") || node.textContent || "").trim();
      const accessibleName = !!labelForClassification;
      const type = String(node.getAttribute("type") || (node.tagName === "BUTTON" && node.closest("form") ? "submit" : "button")).toLowerCase();
      const actionHint = [node.getAttribute("data-action"), node.getAttribute("name"), node.id, node.getAttribute("formaction")].filter(Boolean).join(" ").toLowerCase();
      const sensitive = /buy|purchase|order|payment|approve|confirm|delete|remove|refund|wallet|balance|credit|debit|finance|shamcash|شراء|طلب|دفع|اعتماد|تأكيد|حذف|إزالة|استرداد|محفظة|رصيد|مالية|شام.?كاش/.test((labelForClassification + " " + actionHint).toLowerCase()) ||
        type === "submit" || !!node.getAttribute("formaction");
      const safeAction = node.getAttribute("data-baran-inspector-safe-click") || "";
      // DOM inspection can prove inline handlers, but cannot enumerate ordinary
      // addEventListener/delegated handlers. Keep that distinction explicit.
      const directWiringEvidence = typeof node.onclick === "function" || !!node.getAttribute("onclick");
      const wiringStatus = directWiringEvidence ? "inline-handler-observed" : "not-observable-from-dom";
      const disabled = !!node.disabled || node.getAttribute("aria-disabled") === "true";
      const inForm = !!node.closest("form");
      const controlledId = node.getAttribute("aria-controls") || "";
      const controlled = controlledId ? document.getElementById(controlledId) : null;
      const validTab = safeAction === "tab-navigation-v1" && node.tagName === "BUTTON" &&
        type === "button" && node.getAttribute("role") === "tab" &&
        !!controlled && activePanel.contains(controlled) && controlled.getAttribute("role") === "tabpanel" &&
        activePanel.querySelectorAll('button[data-baran-inspector-safe-click="tab-navigation-v1"][role="tab"]').length >= 2;
      const safeOptIn = !sensitive && !disabled && !inForm && validTab;
      return {
        index: index + 1,
        labelPresent: accessibleName,
        panel: activePanel.dataset.adminPanel || "admin",
        type,
        visible: true,
        disabled,
        accessibleName,
        directWiringEvidence,
        wiringStatus,
        wiringEvidence: directWiringEvidence ? "inline-handler" : "listener-not-enumerable",
        inForm,
        role: node.getAttribute("role") || (node.tagName === "BUTTON" ? "button" : "custom"),
        sensitive,
        skipReason: sensitive ? (type === "submit" ? "form-submit-or-sensitive-action" : "sensitive-action") : null,
        safeAction: safeOptIn ? safeAction : null,
        safeOptIn,
        safeToExercise: safeOptIn
      };
    });
    const safeInteractions = options.exerciseSafe === true
      ? exerciseSafeAdminTabs(activePanel, nodes, records)
      : [];
    return {
      panel: activePanel.dataset.adminPanel || "admin",
      total: records.length,
      visible: records.length,
      disabled: records.filter(item => item.disabled).length,
      unnamed: records.filter(item => !item.accessibleName).length,
      directWiringEvidence: records.filter(item => item.directWiringEvidence).length,
      wiringUnverified: records.filter(item => item.wiringStatus === "not-observable-from-dom").length,
      sensitiveSkipped: records.filter(item => item.sensitive).length,
      safeOptIn: records.filter(item => item.safeOptIn).length,
      exercised: safeInteractions.filter(item => item.status === "passed").length,
      safeInteractionsPassed: safeInteractions.filter(item => item.status === "passed").length,
      safeInteractionsFailed: safeInteractions.filter(item => item.status === "failed").length,
      safeInteractions,
      records
    };
  }

  function exerciseSafeAdminTabs(panel, nodes, records) {
    const candidates = nodes.map((node, index) => ({ node, record: records[index] }))
      .filter(item => item.record.safeToExercise && !item.node.disabled);
    const selected = candidates.find(item => item.node.getAttribute("aria-selected") === "true");
    const targetTab = candidates.find(item => item !== selected);
    if (!selected || !targetTab) return [];
    const previousPanel = document.getElementById(selected.node.getAttribute("aria-controls"));
    const targetPanel = document.getElementById(targetTab.node.getAttribute("aria-controls"));
    if (!previousPanel || !targetPanel || !panel.contains(previousPanel) || !panel.contains(targetPanel)) return [];
    let passed = false;
    try {
      targetTab.node.click();
      passed = targetTab.node.getAttribute("aria-selected") === "true" &&
        targetPanel.hidden === false && selected.node.getAttribute("aria-selected") === "false" &&
        previousPanel.hidden === true;
    } catch (_) {
      passed = false;
    } finally {
      try { selected.node.click(); } catch (_) {}
    }
    const restored = selected.node.getAttribute("aria-selected") === "true" &&
      previousPanel.hidden === false && targetPanel.hidden === true;
    return [{ action: "tab-navigation", status: passed && restored ? "passed" : "failed", stateRestored: restored }];
  }

  function parentTagForClip(node, clippingParents, scope) {
    for (let parent = node.parentElement; parent && scope.contains(parent); parent = parent.parentElement) {
      if (clippingParents.has(parent)) return parent.tagName.toLowerCase();
      if (parent === scope) break;
    }
    return null;
  }

  function parentIdForClip(node, clippingParents, scope) {
    for (let parent = node.parentElement; parent && scope.contains(parent); parent = parent.parentElement) {
      if (clippingParents.has(parent)) return parent.id || "";
      if (parent === scope) break;
    }
    return "";
  }

  function auditVisualLayout() {
    const activePanel = document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])");
    const scope = activePanel || document.querySelector("#admin");
    if (!scope) return { horizontalOverflow: false, overflowContainers: 0, clippedElements: 0, zeroSizeInteractive: 0, smallTapTargets: 0, brokenImages: 0, records: [] };
    // Ignore controls hidden by an ancestor (including collapsed <details>),
    // but keep genuinely rendered zero-size controls measurable.
    const rendered = node => {
      for (let current = node; current && current.nodeType === 1; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden" ||
            style.visibility === "collapse" || current.hidden) return false;
        if (current.tagName === "DETAILS" && !current.open) {
          const summary = current.querySelector(":scope > summary");
          if (!summary || !summary.contains(node)) return false;
        }
      }
      return true;
    };
    const visible = node => {
      const rect = node.getBoundingClientRect();
      return rendered(node) && rect.width > 0 && rect.height > 0;
    };
    const records = [];
    const candidates = [scope, ...scope.querySelectorAll("*")].filter(visible);
    let overflowContainers = 0;
    let clippedElements = 0;
    const clippingParents = new Map();
    for (const parent of candidates) {
      const style = getComputedStyle(parent);
      const clipsX = /hidden|clip/.test(style.overflowX);
      const clipsY = /hidden|clip/.test(style.overflowY);
      const hasOverflowX = clipsX && parent.scrollWidth > parent.clientWidth + 4;
      const hasOverflowY = clipsY && parent.scrollHeight > parent.clientHeight + 4;
      if (hasOverflowX || hasOverflowY) {
        overflowContainers++;
        records.push({ kind: "overflow-container", tag: parent.tagName.toLowerCase(), idPresent: !!parent.id });
      }
      if (clipsX || clipsY) clippingParents.set(parent, { clipsX, clipsY, rect: parent.getBoundingClientRect() });
    }
    // Check every rendered descendant against every clipping ancestor, not just
    // direct children. This catches deeply nested controls cut off by wrappers.
    for (const node of candidates) {
      if (node === scope) continue;
      const rect = node.getBoundingClientRect();
      let clipped = false;
      for (let parent = node.parentElement; parent && scope.contains(parent); parent = parent.parentElement) {
        const clip = clippingParents.get(parent);
        if (!clip) continue;
        if ((clip.clipsX && (rect.left < clip.rect.left - 2 || rect.right > clip.rect.right + 2)) ||
            (clip.clipsY && (rect.top < clip.rect.top - 2 || rect.bottom > clip.rect.bottom + 2))) {
          clipped = true;
          break;
        }
        if (parent === scope) break;
      }
      if (clipped) {
        clippedElements++;
        records.push({
          kind: "clipped-descendant",
          tag: node.tagName.toLowerCase(),
          idPresent: !!node.id,
          clippingParentTag: parentTagForClip(node, clippingParents, scope),
          clippingParentIdPresent: !!parentIdForClip(node, clippingParents, scope)
        });
      }
    }
    const interactive = [...scope.querySelectorAll("button,[role=button],a[href],input,select,textarea")].filter(rendered);
    const zeroSizeInteractive = interactive.filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.width < 1 || rect.height < 1;
    }).length;
    const smallTapTargets = interactive.filter(node => {
      // A checkbox/radio inside a sufficiently large wrapping label has the
      // label's full hit area; measuring only the 22px glyph is a false positive.
      if (node.tagName === "INPUT" && /^(checkbox|radio)$/i.test(node.type)) {
        const labels = node.labels ? [...node.labels] : [];
        const wrappingLabel = labels.find(label => {
          const labelRect = label.getBoundingClientRect();
          return rendered(label) && labelRect.width >= 44 && labelRect.height >= 44;
        });
        if (wrappingLabel) return false;
      }
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
    }).length;
    const images = [...scope.querySelectorAll("img")];
    const brokenImages = images.filter(img => img.complete && img.naturalWidth === 0 && !!img.currentSrc).length;
    const viewportWidth = document.documentElement.clientWidth;
    const documentWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0);
    return {
      horizontalOverflow: documentWidth > viewportWidth + 4,
      overflowContainers,
      clippedElements,
      zeroSizeInteractive,
      smallTapTargets,
      brokenImages,
      records
    };
  }

  function inspect() {
    const ids = new Map();
    document.querySelectorAll("[id]").forEach(node => {
      const id = node.id;
      if (id) ids.set(id, (ids.get(id) || 0) + 1);
    });
    const duplicateIds = [...ids.entries()].filter(([, count]) => count > 1);
    const brokenAriaReferences = [...document.querySelectorAll("[aria-controls],[aria-labelledby],[aria-describedby]")].reduce((count, node) => {
      return count + ["aria-controls", "aria-labelledby", "aria-describedby"].reduce((inner, attr) => {
        const value = String(node.getAttribute(attr) || "").trim();
        if (!value) return inner;
        return inner + value.split(/\s+/).filter(id => !document.getElementById(id)).length;
      }, 0);
    }, 0);
    const buttons = [...document.querySelectorAll("button,[role=button]")];
    const buttonAudit = auditAdminButtons();
    const visualAudit = auditVisualLayout();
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
      buttonAudit,
      visualAudit,
      controlCount: controls.length,
      duplicateIds,
      brokenAriaReferences,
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
      "تدقيق أزرار الإدارة:",
      "إجمالي الأزرار: " + result.buttonAudit.total,
      "الأزرار الظاهرة: " + result.buttonAudit.visible,
      "الأزرار المعطلة: " + result.buttonAudit.disabled,
      "أزرار بلا اسم واضح: " + result.buttonAudit.unnamed,
      "أزرار لديها دليل ربط مباشر: " + result.buttonAudit.directWiringEvidence,
      "أزرار ربطها غير مثبت (ولا يعني أنها معطلة): " + result.buttonAudit.wiringUnverified,
      "أزرار حساسة لم يتم الضغط عليها: " + result.buttonAudit.sensitiveSkipped,
      "أزرار موسومة صراحة للاختبار الآمن: " + result.buttonAudit.safeOptIn,
      "تفاعلات آمنة ناجحة: " + (result.buttonAudit.safeInteractionsPassed || 0),
      "تفاعلات آمنة فاشلة: " + (result.buttonAudit.safeInteractionsFailed || 0),
      "تفاعلات آمنة منفذة: " + result.buttonAudit.exercised,
      "تفاصيل التفاعلات الآمنة: " + JSON.stringify(result.buttonAudit.perPanel || []),
      "",
      "الملاحظات البنيوية:",
      "معرّفات HTML مكررة: " + result.duplicateIds.length,
      "مراجع ARIA تشير إلى عناصر غير موجودة: " + result.brokenAriaReferences,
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
      "تجاوز أفقي لمقاس الشاشة: " + (result.visualAudit.horizontalOverflow ? "نعم" : "لا"),
      "حاويات بها محتوى متجاوز: " + result.visualAudit.overflowContainers,
      "عناصر يُحتمل قصّها بصرياً: " + result.visualAudit.clippedElements,
      "عناصر تفاعلية بحجم صفري: " + result.visualAudit.zeroSizeInteractive,
      "أهداف لمس أصغر من 44px: " + result.visualAudit.smallTapTargets,
      "صور معطوبة ضمن القسم المفتوح: " + result.visualAudit.brokenImages,
      "",
      "أقسام الإدارة:",
      ...result.sections.map(section => "- " + section.title + " [" + section.id + "]"),
      "",
      "تفاصيل الأزرار (رقم الزر والقسم والحالة فقط؛ دون حفظ نص الزر أو بياناته):",
      ...result.buttonAudit.records.map(item => "- زر #" + item.index + " [" + item.panel + "] " + (item.labelPresent ? "له اسم" : "بلا اسم") + "، " + (item.visible ? "ظاهر" : "مخفي") + (item.disabled ? "، معطل" : "") + (item.sensitive ? "، حساس/تجاوز آمن" : "") + (item.wiringStatus === "unverified" ? "، الربط غير مثبت" : "، دليل ربط مباشر") + (item.sensitive ? "، حساس: تخطّي آمن (" + item.skipReason + ")" : "")),
      "",
      "الخصوصية: لم تُقرأ قيم الحقول أو بيانات العملاء أو الأرصدة أو الطلبات، ولم تُرسل أي بيانات إلى خادم خارجي.",
      "حدود الفحص: الأزرار محسوبة من القسم المفتوح والظاهر فقط. يُثبت الفاحص معالج onclick الصريح فقط؛ أما addEventListener ومعالجات التفويض فلا يمكن تعدادها بأمان من DOM، لذا تصنّف غير قابلة للرصد ولا تُعد معطلة. الفحص السريع لا ينفذ نقرات. في الاختبار الحي تُختبر فقط تبويبات العرض الموسومة صراحةً التي تبدّل لوحات داخل القسم نفسه، ثم يُعاد التبويب السابق. تُتخطى الإجراءات الحساسة وإرسال النماذج دائماً."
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
      element("p", "baran-inspector-muted", "يستخدم جلسة المدير المفتوحة للتحقق من صلاحية الإدارة وفحص اللوحات. يتضمن تدقيقاً للأزرار دون الضغط على إجراءات حقيقية. لا يقرأ بيانات الزبائن أو الأرصدة ولا ينفذ شراءً أو تعديلاً.")
    );
    const stats = element("div", "baran-inspector-grid");
    const findings = element("div", "baran-inspector-findings");
    const status = element("p", "baran-inspector-muted", "جاهز للفحص. افتح أي قسم ثم شغّل الفحص لمراجعته.");
    const report = element("textarea", "baran-inspector-report");
    const copyParts = element("div", "baran-inspector-copy-parts");
    let reportChunks = [];
    const copyPartsHint = element("p", "baran-inspector-muted", "بعد الفحص سيظهر التقرير في 3 أقسام فقط، انسخها بالترتيب.");
    report.readOnly = true;
    report.setAttribute("aria-label", "تقرير الفحص المحلي");
    report.placeholder = "سيظهر التقرير هنا بعد الفحص.";
    const actions = element("div", "baran-inspector-actions");
    const scanButton = element("button", "", "🔍 افحص الواجهة الحالية");
    scanButton.type = "button";
    const liveAdminButton = element("button", "", "🛡️ اختبار حي لكل لوحات الإدارة بحسابي الحالي");
    liveAdminButton.type = "button";
    const captureButton = element("button", "secondary", "📷 التقط صورة للواجهة");
    captureButton.type = "button";
    const copyButton = element("button", "secondary", "نسخ القسم الأول");
    copyButton.type = "button";
    copyButton.disabled = true;
    actions.append(liveAdminButton, scanButton, captureButton, copyButton);
    intro.append(actions, copyPartsHint, copyParts, status);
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

    async function copyTextPart(value, index, total, button) {
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = "تم نسخ الجزء " + index + " من " + total + ". أرسله ثم انسخ الجزء التالي.";
      } catch (_) {
        report.value = value;
        report.focus();
        report.select();
        status.textContent = "تم تحديد الجزء " + index + " من " + total + ". اختر نسخ من قائمة المتصفح ثم انتقل للجزء التالي.";
      }
    }

    function setReport(value) {
      const fullText = String(value || "");
      report.value = fullText;
      copyParts.replaceChildren();
      if (!fullText) return;
      const chunks = [];
      const boundaries = [];
      for (let part = 1; part <= 2; part++) {
        const target = Math.floor(fullText.length * part / 3);
        const previous = boundaries.length ? boundaries[boundaries.length - 1] : 0;
        const before = fullText.lastIndexOf("\n", target);
        const after = fullText.indexOf("\n", target);
        const candidates = [before >= previous ? before + 1 : -1, after > previous ? after + 1 : -1]
          .filter(point => point > previous && point < fullText.length);
        const boundary = candidates.length
          ? candidates.reduce((best, point) => Math.abs(point - target) < Math.abs(best - target) ? point : best)
          : target;
        boundaries.push(boundary);
      }
      chunks.push(fullText.slice(0, boundaries[0]));
      chunks.push(fullText.slice(boundaries[0], boundaries[1]));
      chunks.push(fullText.slice(boundaries[1]));
      reportChunks = chunks;
      copyButton.textContent = chunks.length ? "نسخ القسم 1 من 3" : "لا يوجد تقرير";
      copyButton.disabled = !chunks.length;
      chunks.slice(1).forEach((chunk, offset) => {
        const index = offset + 1;
        const button = element("button", "secondary", "نسخ القسم " + (index + 1) + " من 3");
        button.type = "button";
        button.addEventListener("click", () => copyTextPart(chunk, index + 1, chunks.length, button));
        copyParts.appendChild(button);
      });
      copyPartsHint.textContent = chunks.length > 1
        ? "قسّمنا التقرير إلى 3 أقسام فقط. انسخ الأقسام بالترتيب من الأزرار أعلاه."
        : "استخدم زر نسخ الجزء الأول بالأعلى.";
    }

    function render(result) {
      const values = [
        ["المعرّفات المكررة", result.duplicateIds.length],
        ["مراجع ARIA مكسورة", result.brokenAriaReferences],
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
        ["تجاوز أفقي", result.visualAudit.horizontalOverflow ? "نعم" : "لا"],
        ["حاويات محتواها متجاوز", result.visualAudit.overflowContainers],
        ["عناصر مقصوصة محتملة", result.visualAudit.clippedElements],
        ["عناصر تفاعلية بحجم صفري", result.visualAudit.zeroSizeInteractive],
        ["أهداف لمس صغيرة", result.visualAudit.smallTapTargets],
        ["القسم المفتوح", result.activeSection],
        ["أزرار الإدارة", result.buttonAudit.total],
        ["أزرار حساسة متجاوزة", result.buttonAudit.sensitiveSkipped],
        ["أزرار ربطها غير مثبت", result.buttonAudit.wiringUnverified]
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
      if (result.brokenAriaReferences) issues.push(["warning", "يوجد " + result.brokenAriaReferences + " مرجع ARIA يشير إلى عنصر غير موجود."]);
      if (result.unnamedButtons) issues.push(["warning", "يوجد " + result.unnamedButtons + " زر بلا اسم وصول واضح."]);
      if (result.unlabeledControls) issues.push(["warning", "يوجد " + result.unlabeledControls + " حقل إدخال بلا تسمية وصول واضحة."]);
      if (result.brokenAnchors) issues.push(["warning", "يوجد " + result.brokenAnchors + " رابط داخلي يشير إلى هدف غير موجود."]);
      if (result.emptyLinks) issues.push(["warning", "يوجد " + result.emptyLinks + " رابط فارغ أو يشير إلى # فقط."]);
      if (result.brokenImages) issues.push(["warning", "يوجد " + result.brokenImages + " صورة لم تُحمّل بشكل صحيح."]);
      if (result.smallTapTargets) issues.push(["warning", "يوجد " + result.smallTapTargets + " زر أصغر من 44px وقد يصعب الضغط عليه على الهاتف."]);
      if (result.unlabeledLinks) issues.push(["warning", "يوجد " + result.unlabeledLinks + " رابط بلا اسم واضح لقارئ الشاشة."]);
      if (result.failedResources) issues.push(["warning", "رُصدت " + result.failedResources + " استجابة مورد HTTP فاشلة ضمن الموارد التي يكشف المتصفح حالتها."]);
      if (result.visualAudit.horizontalOverflow) issues.push(["warning", "يوجد تجاوز أفقي في عرض الصفحة؛ قد يظهر تمرير جانبي غير مقصود."]);
      if (result.visualAudit.overflowContainers) issues.push(["warning", "يوجد " + result.visualAudit.overflowContainers + " حاوية لديها محتوى يتجاوز المساحة المرئية مع قص أو إخفاء التمرير."]);
      if (result.visualAudit.clippedElements) issues.push(["warning", "يوجد " + result.visualAudit.clippedElements + " عنصر قد يكون مقصوصاً بسبب حدود حاوية؛ يلزم مراجعته بصرياً."]);
      if (result.visualAudit.zeroSizeInteractive) issues.push(["warning", "يوجد " + result.visualAudit.zeroSizeInteractive + " عنصر تفاعلي بحجم صفري أو شبه صفري."]);
      if (result.visualAudit.smallTapTargets) issues.push(["warning", "يوجد " + result.visualAudit.smallTapTargets + " هدف لمس أصغر من 44px وقد يصعب الضغط عليه على الهاتف."]);
      if (result.visualAudit.brokenImages) issues.push(["warning", "يوجد " + result.visualAudit.brokenImages + " صورة معطوبة ضمن القسم المفتوح."]);
      if (result.runtimeErrors) issues.push(["warning", "تم رصد " + result.runtimeErrors + " خطأ JavaScript منذ فتح الفاحص."]);
      if (result.buttonAudit.unnamed) issues.push(["warning", "يوجد " + result.buttonAudit.unnamed + " زر إدارة بلا اسم واضح."]);
      if (result.buttonAudit.wiringUnverified) issues.push(["info", "يوجد " + result.buttonAudit.wiringUnverified + " زر لا يمكن رصد مستمعاته من DOM؛ قد يكون مربوطاً عبر addEventListener أو التفويض، ولا يُعد ذلك دليلاً على تعطله."]);
      if (!issues.length) issues.push(["success", "لم يرصد الفحص البنيوي ملاحظات ضمن الاختبارات الحالية. هذا لا يغني عن اختبار الأزرار والعمليات فعلياً."]);
      issues.forEach(([level, message]) => {
        const item = element("div", "baran-inspector-finding", message);
        item.dataset.level = level;
        findings.appendChild(item);
      });
      setReport(buildReport(result));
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

    liveAdminButton.addEventListener("click", async () => {
      if (liveAdminButton.disabled) return;
      liveAdminButton.disabled = true;
      const previousPanel = document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])")?.dataset.adminPanel || "overview";
      status.textContent = "جاري التحقق من جلسة المدير الحالية وصلاحيتها...";
      const failures = [];
      const checked = [];
      const visualAudits = [];
      const buttonAudits = [];
      try {
        const client = window.baranSupabaseClient || window.sb;
        if (!client?.auth || !client?.rpc) throw new Error("اتصال Supabase غير جاهز.");
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        const user = sessionData?.session?.user;
        if (sessionError || !user?.id) throw new Error("لا توجد جلسة دخول فعالة في المتجر. افتح الأداة من حساب المدير المسجل حالياً.");
        const { data: adminRow, error: roleError } = await client
          .from("admin_users")
          .select("user_id")
          .eq("user_id", user.id)
          .maybeSingle();
        if (roleError) {
          const code = roleError.code ? " [" + roleError.code + "]" : "";
          throw new Error("تعذر قراءة إثبات صلاحية المدير من جدول admin_users" + code + ": " + String(roleError.message || "خطأ قاعدة بيانات").slice(0, 180));
        }
        if (!adminRow?.user_id) throw new Error("الجلسة فعالة، لكن الحساب الحالي غير موجود في جدول admin_users. لم يبدأ فحص اللوحات.");
        const panels = [...document.querySelectorAll("#admin .admin-subpanel[data-admin-panel]")];
        const ownerOnlyPanelIds = new Set(["shamcash-control", "wallet-finance", "staff-management"]);
        const isOwner = typeof window.baranIsOwnerSession === "function" && window.baranIsOwnerSession();
        const skipped = [];
        const panelIds = panels.map(panel => String(panel.dataset.adminPanel || "").trim());
        const invalidPanels = panelIds.filter(id => !id);
        const duplicatePanelIds = panelIds.filter((id, index) => panelIds.indexOf(id) !== index);
        if (!panels.length) throw new Error("لم يتم العثور على لوحات إدارة قابلة للفحص. لم يبدأ الاختبار.");
        if (invalidPanels.length || duplicatePanelIds.length) {
          throw new Error("قائمة لوحات الإدارة غير سليمة: " +
            (invalidPanels.length ? invalidPanels.length + " لوحة بلا معرّف. " : "") +
            (duplicatePanelIds.length ? "معرّفات مكررة: " + [...new Set(duplicatePanelIds)].join(", ") : ""));
        }
        for (const original of panels) {
          const id = original.dataset.adminPanel;
          if (ownerOnlyPanelIds.has(id) && !isOwner) {
            skipped.push({ id, reason: "هذا القسم مخصص لحساب المالك فقط؛ لم تُجرّب محاولة فتحه." });
            continue;
          }
          try {
            if (typeof window.showAdminPanel !== "function") throw new Error("نظام تنقل الإدارة غير متاح.");
            await window.showAdminPanel(id);
            const panel = document.querySelector('#admin .admin-subpanel[data-admin-panel="' + CSS.escape(id) + '"]');
            const visible = !!panel && !panel.hidden && !panel.classList.contains("hidden") &&
              getComputedStyle(panel).display !== "none" && panel.getBoundingClientRect().height > 0;
            const heading = !!panel?.querySelector("h1,h2,h3,h4,[role=heading]");
            const hasStructure = !!panel && panel.childElementCount > 0;
            if (!visible || !heading || !hasStructure) throw new Error("القسم لم يصبح مرئياً أو يفتقد بنية العنوان والمحتوى.");
            visualAudits.push({ id, ...auditVisualLayout() });
            buttonAudits.push({ id, ...auditAdminButtons(panel, { exerciseSafe: true }) });
            checked.push({ id, status: "ok" });
          } catch (error) {
            failures.push({ id, error: String(error?.message || error).slice(0, 160) });
            checked.push({ id, status: "failed" });
          }
        }
        await Promise.resolve(window.showAdminPanel(previousPanel)).catch(() => {});
        const passed = checked.filter(item => item.status === "ok").length;
        const visualAudit = {
          panelsChecked: visualAudits.length,
          horizontalOverflowPanels: visualAudits.filter(item => item.horizontalOverflow).length,
          overflowContainers: visualAudits.reduce((sum, item) => sum + item.overflowContainers, 0),
          clippedElements: visualAudits.reduce((sum, item) => sum + item.clippedElements, 0),
          zeroSizeInteractive: visualAudits.reduce((sum, item) => sum + item.zeroSizeInteractive, 0),
          smallTapTargets: visualAudits.reduce((sum, item) => sum + item.smallTapTargets, 0),
          brokenImages: visualAudits.reduce((sum, item) => sum + item.brokenImages, 0),
          perPanel: visualAudits
        };
        const buttonAudit = {
          panelCount: buttonAudits.length,
          total: buttonAudits.reduce((sum, item) => sum + item.total, 0),
          visible: buttonAudits.reduce((sum, item) => sum + item.visible, 0),
          disabled: buttonAudits.reduce((sum, item) => sum + item.disabled, 0),
          unnamed: buttonAudits.reduce((sum, item) => sum + item.unnamed, 0),
          directWiringEvidence: buttonAudits.reduce((sum, item) => sum + item.directWiringEvidence, 0),
          wiringUnverified: buttonAudits.reduce((sum, item) => sum + item.wiringUnverified, 0),
          sensitiveSkipped: buttonAudits.reduce((sum, item) => sum + item.sensitiveSkipped, 0),
          safeOptIn: buttonAudits.reduce((sum, item) => sum + item.safeOptIn, 0),
          exercised: buttonAudits.reduce((sum, item) => sum + item.exercised, 0),
          safeInteractionsPassed: buttonAudits.reduce((sum, item) => sum + item.safeInteractionsPassed, 0),
          safeInteractionsFailed: buttonAudits.reduce((sum, item) => sum + item.safeInteractionsFailed, 0),
          perPanel: buttonAudits
        };
        const result = {
          checkedAt: new Date().toISOString(),
          mode: "in-app-authenticated-read-only",
          adminVerified: true,
          discoveredPanels: panels.length,
          discoveredPanelIds: panelIds,
          checkedPanels: checked.length,
          passedPanels: passed,
          skippedPanels: skipped,
          failedPanels: failures,
          runtimeErrorsSinceInspectorLoaded: errorLog.length,
          buttonAudit,
          visualAudit,
          privacy: "لم تُقرأ قيم حقول أو بيانات زبائن أو أرصدة أو طلبات. تم تدقيق الأزرار والقياسات البصرية فقط؛ لم تُضغط أزرار إجراءات أو شراء أو اعتماد أو تعديل؛ اقتصر التفاعل على تبويبات عرض موسومة صراحةً، مع إعادة العرض السابق. تم التحقق من صلاحية المدير بقراءة سجل الحساب الحالي فقط من admin_users."
        };
        render(inspect());
        setReport(JSON.stringify(result, null, 2));
        copyButton.disabled = false;
        status.textContent = "اكتمل الاختبار الحي: " + passed + "/" + checked.length + " لوحة ناجحة؛ تدقيق " + result.buttonAudit.total + " زر؛ اختبار " + result.buttonAudit.exercised + " تفاعل آمن؛ فحص بصري " + result.visualAudit.clippedElements + " قص محتمل و" + result.visualAudit.overflowContainers + " حاويات متجاوزة؛ " + skipped.length + " أقسام محمية متجاوزة؛ " + failures.length + " إخفاق.";
        if (skipped.length) { const note = element("div", "baran-inspector-finding", skipped.length + " أقسام لم تُفحص لأنها مخصصة للمالك فقط. لم يتم تجاوز صلاحيات الوصول."); note.dataset.level = "warning"; findings.prepend(note); }
        if (failures.length) { const warning = element("div", "baran-inspector-finding", "الاختبار الحي رصد إخفاقاً في " + failures.length + " لوحة. راجع التقرير التفصيلي."); warning.dataset.level = "warning"; findings.prepend(warning); }
      } catch (error) {
        status.textContent = "تعذر تشغيل الاختبار الحي: " + String(error?.message || error);
      } finally {
        liveAdminButton.disabled = false;
      }
    });

    scanButton.addEventListener("click", () => {
      scanButton.disabled = true;
      status.textContent = "جاري فحص عناصر الواجهة دون قراءة بيانات الحقول...";
      try { render(inspect()); }
      catch (error) { status.textContent = "تعذر إكمال الفحص: " + (error?.message || "خطأ غير معروف"); }
      finally { scanButton.disabled = false; }
    });
    copyButton.addEventListener("click", () => {
      if (!reportChunks.length) return;
      copyTextPart(reportChunks[0], 1, reportChunks.length, copyButton);
    });
  };
})();
