(() => {
  "use strict";
  const root = document.getElementById("baranClubPage");
  if (!root || root.dataset.initialized === "true") return;
  root.dataset.initialized = "true";
  root.innerHTML = `
  <div class="bclub-app-shell">
    <header class="bclub-topbar">
      <a class="bclub-brand" href="#" data-club-view="home" aria-label="BARAN CLUB الرئيسية">
        <span class="bclub-brand-mark">♛</span><span class="bclub-brand-copy"><b>BARAN</b><small>CLUB <i>·</i> MEMBERSHIP</small></span>
      </a>
      <div class="bclub-top-actions"><span class="bclub-demo-pill" style="border-color:#6c512f;background:#302317;color:#f1d49a"><i></i> عضوية العملاء</span><span class="bclub-avatar" aria-hidden="true">♛</span></div>
    </header>
    <div class="bclub-club-main">
      <section class="bclub-view bclub-active" id="club-home" aria-label="الرئيسية">
        <div class="bclub-welcome-row"><div><span class="bclub-eyebrow">مساحتك الخاصة</span><h1>أهلاً بك في <em>BARAN CLUB</em></h1><p>تابع مستوى عضويتك وتقدمك ضمن نادي باران.</p></div><span class="bclub-sparkle" aria-hidden="true">✦</span></div>
        <article class="bclub-member-card">
          <div class="bclub-card-orbit bclub-orbit-one"></div><div class="bclub-card-orbit bclub-orbit-two"></div>
          <div class="bclub-card-top"><div class="bclub-member-brand"><span>♛</span><div><b>BARAN</b><small>MEMBERSHIP</small></div></div><span class="bclub-member-status"><i></i> بيانات العضوية</span></div>
          <div class="bclub-member-main"><div><span class="bclub-card-label">حالة عضويتك</span><h2 style="font-size:26px;letter-spacing:0">بانتظار البيانات</h2><span class="bclub-member-caption">سيظهر مستواك بعد ربط القراءة المعتمدة.</span></div><div class="bclub-tier-emblem"><span>♛</span><small>CLUB</small></div></div>
          <div class="bclub-card-divider"></div><div class="bclub-member-bottom"><div><small>BARAN CLUB</small><b>عضوية العملاء</b></div><div class="bclub-member-id"><small>حالة الربط</small><b>قيد الاستكمال</b></div></div>
        </article>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">نظرة سريعة</span><h2>رصيدك وإنجازك</h2></div></div>
        <div class="bclub-stats-grid">
          <article class="bclub-metric-card bclub-points-card"><div class="bclub-metric-icon">✧</div><span>النقاط المتاحة</span><strong>—</strong><small>ستظهر عند توفر قراءة النقاط المعتمدة.</small></article>
          <article class="bclub-metric-card bclub-lifetime-card"><div class="bclub-metric-icon">↗</div><span>تقدم العضوية</span><strong>—</strong><small>لا نعرض تقدماً غير محسوب من بيانات موثوقة.</small></article>
        </div>
        <div class="bclub-club-live-state" role="status"><strong>بيانات العضوية غير متاحة حالياً</strong><p>واجهة النادي جاهزة، لكن مصدر بيانات التقدم الآمن لم يُربط بعد. لذلك لن نعرض رصيداً وهمياً أو مستوى غير مؤكد.</p></div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">اكتشف أكثر</span><h2>عالم BARAN CLUB</h2></div></div>
        <div class="bclub-shortcut-grid">
          <button class="bclub-shortcut" type="button" data-club-view="rewards"><span class="bclub-shortcut-icon bclub-gift">✧</span><span><b>النقاط</b><small>حالة رصيدك وسجل النقاط</small></span><i>←</i></button>
          <button class="bclub-shortcut" type="button" data-club-view="tiers"><span class="bclub-shortcut-icon bclub-crown">♛</span><span><b>المستويات</b><small>تعرّف على مستويات العضوية</small></span><i>←</i></button>
        </div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">كيف يُحسب تقدمك؟</span><h2>الربح المحقق هو الأساس</h2></div></div>
        <div class="bclub-benefit-strip"><span>✓</span><div><b>مراجعة العمليات المؤهلة</b><small>يعتمد التقدم على صافي الربح المحقق والموثق من عمليات المتجر الآلي خلال آخر 365 يوماً.</small></div></div>
        <div class="bclub-benefit-strip"><span>✧</span><div><b>المكافآت قيد الاعتماد</b><small>لا توجد حالياً نسبة مكافأة أو قيمة استبدال نقاط معتمدة.</small></div></div>
      </section>
      <section class="bclub-view" id="club-rewards" aria-label="النقاط" hidden>
        <div class="bclub-page-intro"><span class="bclub-eyebrow">POINTS OVERVIEW</span><h1>نقاطك <em>ومكاسبك</em></h1><p>متابعة رصيد النقاط عند توفر البيانات المعتمدة.</p></div>
        <article class="bclub-balance-banner"><div><span>النقاط المتاحة</span><strong>— <small>غير متاح</small></strong></div><span class="bclub-balance-glyph">✧</span></article>
        <div class="bclub-club-live-state" role="status"><strong>رصيد النقاط غير متاح حالياً</strong><p>لم يتم ربط مصدر قراءة النقاط الجديد. لا يتم استخدام أرصدة أو قسائم النظام القديم، ولا يوجد استبدال أو منح نقاط مفعّل من هذه الواجهة.</p></div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">POINTS POLICY</span><h2>سياسة النقاط</h2></div></div>
        <div class="bclub-benefit-strip"><span>1</span><div><b>لا نقاط تجريبية</b><small>لن يظهر أي رصيد قبل وصول بيانات موثوقة من الخادم.</small></div></div>
        <div class="bclub-benefit-strip"><span>2</span><div><b>لا استبدال حالياً</b><small>لم تُعتمد قيمة النقطة أو قواعد القسائم، لذلك لا يوجد زر استبدال.</small></div></div>
      </section>
      <section class="bclub-view" id="club-tiers" aria-label="المستويات" hidden>
        <div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP JOURNEY</span><h1>ارتقِ <em>بمستواك</em></h1><p>تُحدد العضوية وفق صافي الربح المحقق والموثق خلال آخر 365 يوماً.</p></div>
        <div class="bclub-tier-policy-note"><b>أساس الترقية</b><span>يُحتسب التقدم من صافي الربح المحقق للعمليات المؤهلة، وليس من إجمالي الإنفاق أو عدد النقاط.</span><small>حد Silver المعتمد: 10,000 ل.س جديدة. لم تُعتمد الحدود الرقمية لبقية المستويات.</small></div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">FIVE MEMBERSHIP LEVELS</span><h2>مستويات النادي</h2></div></div>
        <div class="bclub-tier-list">
          <article class="bclub-tier-row bclub-club-level-bronze"><span class="bclub-tier-icon">♛</span><div><b>BRONZE</b><small>مستوى البداية</small></div><span class="bclub-tier-state">البداية</span></article>
          <article class="bclub-tier-row bclub-club-level-silver"><span class="bclub-tier-icon">♛</span><div><b>SILVER</b><small>حد الترقية: 10,000 ل.س جديدة</small></div><span class="bclub-tier-state">10,000 ل.س</span></article>
          <article class="bclub-tier-row bclub-club-level-gold"><span class="bclub-tier-icon">♛</span><div><b>GOLD</b><small>حد الترقية قيد التحديد</small></div><span class="bclub-tier-state">قيد التحديد</span></article>
          <article class="bclub-tier-row bclub-club-level-platinum"><span class="bclub-tier-icon">♛</span><div><b>PLATINUM</b><small>حد الترقية قيد التحديد</small></div><span class="bclub-tier-state">قيد التحديد</span></article>
          <article class="bclub-tier-row bclub-club-level-diamond"><span class="bclub-tier-icon">✧</span><div><b>DIAMOND VIP</b><small>حد الترقية قيد التحديد</small></div><span class="bclub-tier-state">قيد التحديد</span></article>
        </div>
        <div class="bclub-club-live-state"><strong>مستواك الشخصي لم يُحمّل بعد</strong><p>نعرض أسماء المستويات والحد المؤكد فقط. لن ننسب لك مستوى قبل ربط مصدر البيانات المعتمد.</p></div>
      </section>
      <section class="bclub-view" id="club-history" aria-label="السجل" hidden>
        <div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP ACTIVITY</span><h1>سجل <em>نشاطك</em></h1><p>سجل واضح لحركات النقاط والعضوية.</p></div>
        <div class="bclub-history-summary"><div><span>حركات النقاط</span><b>— <small>غير متاح</small></b></div><span class="bclub-history-summary-icon">◷</span></div>
        <div class="bclub-club-live-state" role="status"><strong>السجل غير متاح حالياً</strong><p>لم يتم ربط سجل الحركات الجديد. السجلات القديمة محفوظة للتدقيق ولا تُعرض هنا كأنها سجل النادي الجديد.</p></div>
      </section>
    </div>
    <nav class="bclub-bottom-nav" aria-label="التنقل الرئيسي">
      <button class="bclub-active" type="button" data-club-view="home"><span>⌂</span><small>الرئيسية</small></button>
      <button type="button" data-club-view="rewards"><span>✧</span><small>النقاط</small></button>
      <button type="button" data-club-view="tiers"><span>♛</span><small>المستويات</small></button>
      <button type="button" data-club-view="history"><span>◷</span><small>السجل</small></button>
    </nav>
  </div>`;
  const views = ["home","rewards","tiers","history"];
  let clubFlags = null;
  let clubFlagsPromise = null;
  async function ensureClubFlags() {
    if (clubFlags) return true;
    if (clubFlagsPromise) return clubFlagsPromise;
    root.classList.add("bclub-club-checking");
    clubFlagsPromise = (async () => {
      try {
        const client = window.sb;
        if (!client?.functions?.invoke) throw new Error("تعذر الوصول إلى خدمة النادي.");
        const { data, error } = await client.functions.invoke("baran-club-public", { body: {} });
        if (error || !data || typeof data.club_enabled !== "boolean" || typeof data.points_enabled !== "boolean") {
          throw new Error(data?.error || error?.message || "تعذر التحقق من حالة النادي.");
        }
        clubFlags = { club_enabled: data.club_enabled, points_enabled: data.points_enabled && data.club_enabled };
        root.classList.remove("bclub-club-checking");
        if (!clubFlags.club_enabled) {
          root.innerHTML = '<div class="bclub-app-shell"><div class="bclub-club-paused-state"><span>♛</span><h2>BARAN CLUB</h2><strong>النادي متوقف حالياً</strong><p>سيعود قسم النادي عند إعادة تفعيله من الإدارة.</p></div></div>';
          return false;
        }
        if (!clubFlags.points_enabled) {
          const pointsView = root.querySelector("#club-rewards");
          if (pointsView) pointsView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">POINTS STATUS</span><h1>قسم <em>النقاط</em></h1><p>مستويات العضوية تبقى متاحة حتى عند إيقاف النقاط.</p></div><div class="bclub-club-live-state"><strong>النقاط متوقفة حالياً</strong><p>تم إيقاف قسم النقاط من الإدارة. هذا لا يؤثر على مستويات العضوية أو متابعة التقدم.</p></div>';
          const historyView = root.querySelector("#club-history");
          if (historyView) historyView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP ACTIVITY</span><h1>سجل <em>نشاط العضوية</em></h1></div><div class="bclub-club-live-state"><strong>سجل النقاط متوقف حالياً</strong><p>سيظهر سجل النقاط عند إعادة تفعيل النقاط وربط مصدر البيانات المعتمد.</p></div>';
        }
        return true;
      } catch (error) {
        root.classList.remove("bclub-club-checking");
        root.innerHTML = '<div class="bclub-app-shell"><div class="bclub-club-paused-state" role="alert"><span>♛</span><h2>BARAN CLUB</h2><strong>تعذر التحقق من حالة النادي</strong><p>لم نفتح بيانات النادي لأن الاتصال الآمن لم يكتمل. حدّث الصفحة وحاول مجدداً.</p></div></div>';
        return false;
      }
    })();
    return clubFlagsPromise;
  }
  async function show(view) {
    if (!views.includes(view)) return;
    if (!await ensureClubFlags()) return;
    views.forEach(name => {
      const panel = root.querySelector("#club-" + name);
      if (panel) {
        panel.hidden = name !== view;
        panel.classList.toggle("bclub-active", name === view);
      }
    });
    root.querySelectorAll("[data-club-view]").forEach(button => {
      const active = button.dataset.clubView === view;
      if (button.closest(".bclub-bottom-nav")) button.classList.toggle("bclub-active", active);
      if (button.tagName === "BUTTON") button.setAttribute("aria-current", active ? "page" : "false");
    });
    root.querySelector(".bclub-app-shell")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
  }
  document.addEventListener("click", event => {
    const opener = event.target instanceof Element ? event.target.closest("[data-open-section='rewards']") : null;
    if (!opener) return;
    event.preventDefault();
    if (typeof window.showSection === "function") window.showSection("rewards", null);
  });
  root.addEventListener("click", event => {
    const control = event.target instanceof Element ? event.target.closest("[data-club-view]") : null;
    if (!control) return;
    event.preventDefault();
    void show(control.dataset.clubView);
  });
  window.loadBaranClubCustomerState = ensureClubFlags;
})();