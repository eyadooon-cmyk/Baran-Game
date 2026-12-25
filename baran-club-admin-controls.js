(() => {
  "use strict";
  let saved = null;
  let loaded = false;
  const byId = id => document.getElementById(id);
  const clubInput = () => byId("baranClubEnabled");
  const pointsInput = () => byId("baranClubPointsEnabled");
  const saveButton = () => byId("baranClubControlsSave");
  const refreshButton = () => byId("baranClubControlsRefresh");
  const statusBox = () => byId("baranClubAdminStatus");
  function status(message, error = false) {
    const box = statusBox();
    if (!box) return;
    box.textContent = message;
    box.classList.toggle("is-error", error);
  }
  function updateDirty() {
    const club = clubInput(), points = pointsInput(), save = saveButton();
    if (!loaded || !club || !points || !save || !saved) return;
    if (!club.checked) points.checked = false;
    points.disabled = !club.checked;
    const dirty = club.checked !== saved.club_enabled || points.checked !== saved.points_enabled;
    save.disabled = !dirty;
    status(dirty ? "لديك تغييرات غير محفوظة." : "الإعدادات مطابقة للحالة المحفوظة.");
  }
  window.renderBaranClubAdminControls = controls => {
    if (!controls || typeof controls.club_enabled !== "boolean" || typeof controls.points_enabled !== "boolean") {
      loaded = false;
      [clubInput(), pointsInput(), saveButton()].forEach(el => { if (el) el.disabled = true; });
      status("لم تصل حالة موثوقة للمفاتيح. لم يتم تعديل أي إعداد.", true);
      return;
    }
    saved = {
      club_enabled: controls.club_enabled,
      points_enabled: controls.points_enabled && controls.club_enabled,
      activated_at: typeof controls.activated_at === "string" ? controls.activated_at : null,
    };
    loaded = true;
    const club = clubInput(), points = pointsInput(), save = saveButton();
    if (club) { club.checked = saved.club_enabled; club.disabled = false; }
    if (points) { points.checked = saved.points_enabled; points.disabled = !saved.club_enabled; }
    if (save) save.disabled = true;
    if (refreshButton()) refreshButton().disabled = false;
    const activatedLabel = saved.activated_at
      ? "تاريخ الإطلاق المسجل: " + new Date(saved.activated_at).toLocaleString("ar")
      : "لم يُسجّل إطلاق النادي بعد.";
    status("تم تحميل الحالة المحفوظة على الخادم. " + activatedLabel);
  };
  window.loadBaranClubAdminControls = async () => {
    if (!statusBox()) return;
    status("جاري قراءة حالة مفاتيح النادي...");
    [clubInput(), pointsInput(), saveButton(), refreshButton()].forEach(el => { if (el) el.disabled = true; });
    try {
      const result = await callAdminApi("GET", null, "baran-club-controls");
      window.renderBaranClubAdminControls(result.controls || null);
    } catch (error) {
      loaded = false;
      [clubInput(), pointsInput(), saveButton()].forEach(el => { if (el) el.disabled = true; });
      if (refreshButton()) refreshButton().disabled = false;
      status("تعذر تحميل الحالة: " + (error?.message || "خطأ غير معروف"), true);
    }
  };
  window.saveBaranClubAdminControls = async () => {
    const club = clubInput(), points = pointsInput(), save = saveButton();
    if (!loaded || !saved || !club || !points || !save || save.disabled) return;
    const next = { club_enabled: club.checked, points_enabled: points.checked && club.checked };
    if (next.points_enabled && !next.club_enabled) {
      status("لا يمكن تشغيل النقاط عندما يكون النادي متوقفاً.", true);
      return;
    }
    const changeSummary = [
      "حالة النادي: " + (next.club_enabled ? "تشغيل" : "إيقاف"),
      "حالة النقاط: " + (next.points_enabled ? "تشغيل" : "إيقاف"),
    ].join("\n");
    if (!window.confirm("تأكيد حفظ مفاتيح BARAN CLUB؟\n\n" + changeSummary + "\n\nسيُسجّل التغيير في سجل الإدارة.")) return;
    [club, points, save, refreshButton()].forEach(el => { if (el) el.disabled = true; });
    status("جاري حفظ التغيير وتسجيله في سجل الإدارة...");
    try {
      const result = await callAdminApi("POST", {
        action: "baran_club_controls_update",
        club_enabled: next.club_enabled,
        points_enabled: next.points_enabled,
      });
      window.renderBaranClubAdminControls(result.controls || null);
      status("تم حفظ المفاتيح وتسجيل التغيير في سجل الإدارة.");
    } catch (error) {
      club.checked = saved.club_enabled;
      points.checked = saved.points_enabled;
      status("لم يتم تأكيد الحفظ: " + (error?.message || "خطأ غير معروف") + ". أُعيدت القيم المعروضة للحالة المحفوظة.", true);
      club.disabled = false;
      points.disabled = !saved.club_enabled;
      save.disabled = true;
      if (refreshButton()) refreshButton().disabled = false;
    }
  };
  document.addEventListener("change", event => {
    if (event.target === clubInput() || event.target === pointsInput()) updateDirty();
  });
  document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest("[data-open-customer-club-preview],[data-open-admin-panel],[data-close-admin-panel],[data-refresh-baran-club-controls],[data-save-baran-club-controls]") : null;
    if (!target) return;
    if (target.hasAttribute("data-open-customer-club-preview")) {
      if (typeof window.showSection === "function") window.showSection("rewards", null);
    } else if (target.hasAttribute("data-open-admin-panel")) {
      if (typeof window.showAdminPanel === "function") void window.showAdminPanel(target.dataset.openAdminPanel);
    } else if (target.hasAttribute("data-close-admin-panel")) {
      if (typeof window.closeAdminPanel === "function") window.closeAdminPanel();
    } else if (target.hasAttribute("data-refresh-baran-club-controls")) {
      void window.loadBaranClubAdminControls();
    } else if (target.hasAttribute("data-save-baran-club-controls")) {
      void window.saveBaranClubAdminControls();
    }
  });
})();