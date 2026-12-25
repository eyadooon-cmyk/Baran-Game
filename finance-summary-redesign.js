"use strict";
(function () {
  const summary = () => document.getElementById("financeSummary");
  const visualStyles = "/* GENERAL FINANCE — visual ledger redesign; presentation only. */\n[data-admin-panel=\"finance\"] #financeSummary.finance-grid{\n  display:grid!important;\n  grid-template-columns:minmax(0,1fr)!important;\n  gap:14px!important;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-card{\n  min-width:0;padding:clamp(14px,2.2vw,22px);\n  border:1px solid #554067;border-radius:18px;\n  background:linear-gradient(150deg,#21182c 0%,#17111f 62%,#120d18 100%);\n  box-shadow:0 10px 24px #0003;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-card-head{\n  display:flex;align-items:center;justify-content:space-between;gap:12px;\n  padding-bottom:12px;border-bottom:1px solid #4b385b;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-card-head h4{\n  margin:0;color:#f4eaff;font-size:clamp(16px,2vw,20px);line-height:1.5;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-currency{\n  flex:0 0 auto;padding:5px 10px;border:1px solid #765792;border-radius:999px;\n  background:#30213d;color:#e8d7f7;font-size:11px;font-weight:800;letter-spacing:.04em;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-description{\n  margin:11px 0 0;color:#c7b8d2;font-size:12px;line-height:1.8;\n}\n[data-admin-panel=\"finance\"] .finance-capital-note{\n  margin-top:12px;padding:10px 12px;border:1px solid #51415e;border-radius:11px;\n  background:#100c16;color:#cbbbd8;font-size:12px;line-height:1.7;\n}\n[data-admin-panel=\"finance\"] .finance-net-hero{\n  display:flex;align-items:center;justify-content:space-between;gap:12px;\n  margin-top:12px;padding:15px 16px;border:1px solid #74568b;border-radius:14px;\n  background:linear-gradient(110deg,#352044,#21172c);\n}\n[data-admin-panel=\"finance\"] .finance-net-hero .finance-visual-label{\n  color:#e7d8f2;font-size:13px;font-weight:800;\n}\n[data-admin-panel=\"finance\"] .finance-net-hero .finance-visual-value{\n  color:#fff;font-size:clamp(22px,4vw,30px);font-weight:900;\n  direction:ltr;unicode-bidi:isolate;white-space:nowrap;\n}\n[data-admin-panel=\"finance\"] .finance-visual-metric{\n  display:flex;align-items:flex-start;justify-content:space-between;gap:9px;\n  min-width:0;padding:9px 10px;border:1px solid #3e304b;border-radius:10px;\n  background:#17111f;\n}\n[data-admin-panel=\"finance\"] .finance-visual-label{\n  color:#c8b9d3;font-size:11px;line-height:1.65;\n}\n[data-admin-panel=\"finance\"] .finance-visual-value{\n  color:#f1e8f7;font-size:13px;font-weight:800;line-height:1.55;\n  direction:ltr;unicode-bidi:isolate;text-align:left;white-space:nowrap;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-overview{\n  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin-top:10px;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-overview .finance-visual-metric{\n  flex-direction:column;gap:5px;min-height:66px;\n}\n[data-admin-panel=\"finance\"] .finance-ledger-overview .finance-visual-value{font-size:15px}\n[data-admin-panel=\"finance\"] .finance-period-grid{\n  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px;\n}\n[data-admin-panel=\"finance\"] .finance-period-card{\n  min-width:0;margin:0;padding:12px;border:1px solid #40304e;border-radius:13px;\n  background:linear-gradient(160deg,#191321,#120e18);\n}\n[data-admin-panel=\"finance\"] .finance-period-card h5{\n  margin:0 0 10px;padding-bottom:8px;border-bottom:1px solid #44334f;\n  color:#eadcf5;font-size:13px;font-weight:800;\n}\n[data-admin-panel=\"finance\"] .finance-period-metrics{display:grid;gap:7px}\n[data-admin-panel=\"finance\"] .finance-period-net{\n  border-color:#715287;background:#2a1d35;\n}\n[data-admin-panel=\"finance\"] .finance-period-net .finance-visual-label,\n[data-admin-panel=\"finance\"] .finance-period-net .finance-visual-value{color:#f3e7ff;font-weight:900}\n[data-admin-panel=\"finance\"] .finance-visual-metric.is-negative .finance-visual-value,\n[data-admin-panel=\"finance\"] .finance-net-hero.is-negative .finance-visual-value{color:#ff9eaa}\n[data-admin-panel=\"finance\"] .finance-visual-metric.is-positive .finance-visual-value{color:#8ee0b1}\n[data-admin-panel=\"finance\"] .finance-ledger-caution{\n  grid-column:1/-1;margin:0;padding:12px 14px;border:1px solid #765d3b;border-right:4px solid #d5a45f;\n  border-radius:12px;background:#2a2118;color:#f0d7ae;font-size:12px;line-height:1.8;\n}\n[data-admin-panel="finance"] .finance-product-profit-card{
  margin:10px 0;padding:13px;border:1px solid #493657;border-radius:14px;
  background:linear-gradient(145deg,#21182c,#15101c);box-shadow:0 8px 20px #0002;
}
[data-admin-panel="finance"] .finance-product-profit-name{
  display:block;margin-bottom:10px;color:#f4eaff;font-size:14px;line-height:1.6;
}
[data-admin-panel="finance"] .finance-product-profit-metrics{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;
}
[data-admin-panel="finance"] .finance-product-profit-metric{
  display:flex;flex-direction:column;gap:5px;min-width:0;padding:9px;
  border:1px solid #3e304b;border-radius:10px;background:#17111f;
}
[data-admin-panel="finance"] .finance-product-profit-metric span{
  color:#c8b9d3;font-size:11px;line-height:1.5;
}
[data-admin-panel="finance"] .finance-product-profit-metric strong{
  color:#f1e8f7;font-size:13px;direction:ltr;unicode-bidi:isolate;
  overflow-wrap:anywhere;
}
[data-admin-panel="finance"] .finance-product-profit-metric.is-profit{
  border-color:#547d69;background:#17271f;
}
[data-admin-panel="finance"] .finance-product-profit-metric.is-profit strong{
  color:#9ce3b9;font-size:15px;font-weight:900;
}
[data-admin-panel="finance"] .ops-profit-summary{
  margin-top:8px;padding:10px 12px;border:1px solid #5b456d;border-radius:10px;
  background:#21182c;color:#f0e5f8;font-weight:800;line-height:1.7;
}
@media(max-width:600px){
  [data-admin-panel="finance"] .finance-product-profit-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:760px){\n  [data-admin-panel=\"finance\"] .finance-period-grid{grid-template-columns:1fr}\n  [data-admin-panel=\"finance\"] .finance-period-card{padding:11px}\n  [data-admin-panel=\"finance\"] .finance-period-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}\n  [data-admin-panel=\"finance\"] .finance-period-metrics .finance-period-net{grid-column:1/-1}\n}\n@media(max-width:420px){\n  [data-admin-panel=\"finance\"] .finance-ledger-overview{grid-template-columns:1fr}\n  [data-admin-panel=\"finance\"] .finance-ledger-overview .finance-visual-metric{min-height:0}\n  [data-admin-panel=\"finance\"] .finance-visual-metric{padding:8px;gap:5px}\n  [data-admin-panel=\"finance\"] .finance-visual-label{font-size:10px}\n  [data-admin-panel=\"finance\"] .finance-visual-value{font-size:12px}\n  [data-admin-panel=\"finance\"] .finance-net-hero{align-items:flex-start;flex-direction:column}\n}\n";
  function ensureVisualStyles() {
    if (document.getElementById("baran-finance-visual-styles")) return;
    const style = document.createElement("style");
    style.id = "baran-finance-visual-styles";
    style.textContent = visualStyles;
    document.head.appendChild(style);
  }
  const splitMetric = (text) => {
    const value = String(text || "");
    const at = value.lastIndexOf(":");
    return at < 0 ? { label: value, value: "" } : {
      label: value.slice(0, at).trim(),
      value: value.slice(at + 1).trim()
    };
  };
  const metric = (text, extraClass) => {
    const parts = splitMetric(text);
    const item = document.createElement("div");
    item.className = "finance-visual-metric" + (extraClass ? " " + extraClass : "");
    const label = document.createElement("span");
    label.className = "finance-visual-label";
    label.textContent = parts.label;
    const value = document.createElement("strong");
    value.className = "finance-visual-value";
    value.textContent = parts.value;
    const numeric = Number(parts.value.replace(/[^0-9.\-]/g, ""));
    if (Number.isFinite(numeric) && numeric < 0) item.classList.add("is-negative");
    else if (Number.isFinite(numeric) && numeric > 0) item.classList.add("is-positive");
    item.append(label, value);
    return item;
  };
  function enhanceFinanceSummary() {
    const root = summary();
    if (!root) return;
    ensureVisualStyles();
    const cards = Array.from(root.querySelectorAll(":scope > .finance-card"));
    if (!cards.length) return;
    cards.forEach((card) => {
      if (card.dataset.visualRedesigned === "true") return;
      const children = Array.from(card.children);
      const heading = children[0]?.textContent || "";
      const note = children[1]?.textContent || "";
      const lines = children.slice(2).map((node) => node.textContent || "");
      if (lines.length < 23) return;

      const shell = document.createElement("div");
      shell.className = "finance-ledger-card";
      const head = document.createElement("div");
      head.className = "finance-ledger-card-head";
      const title = document.createElement("h4");
      title.textContent = heading;
      const currency = document.createElement("span");
      currency.className = "finance-ledger-currency";
      currency.textContent = heading.includes("الدولار") ? "USD" : "SYP";
      head.append(title, currency);

      const description = document.createElement("p");
      description.className = "finance-ledger-description";
      description.textContent = note;

      const capital = document.createElement("div");
      capital.className = "finance-capital-note";
      capital.textContent = lines[0];

      const net = metric(lines[4], "finance-net-result");
      net.classList.add("finance-net-hero");
      const overview = document.createElement("div");
      overview.className = "finance-ledger-overview";
      [lines[1], lines[2], lines[3]].forEach((line) => overview.appendChild(metric(line)));

      const periods = [
        { title: "اليوم", start: 5, end: 11, icon: "☀️" },
        { title: "آخر 7 أيام", start: 11, end: 17, icon: "📅" },
        { title: "هذا الشهر", start: 17, end: 23, icon: "📊" }
      ];
      const periodGrid = document.createElement("div");
      periodGrid.className = "finance-period-grid";
      periods.forEach((period) => {
        const panel = document.createElement("section");
        panel.className = "finance-period-card";
        const periodHead = document.createElement("h5");
        periodHead.textContent = period.icon + "  " + period.title;
        const metrics = document.createElement("div");
        metrics.className = "finance-period-metrics";
        const rows = lines.slice(period.start + 1, period.end);
        rows.forEach((line, index) => {
          metrics.appendChild(metric(line, index === rows.length - 1 ? "finance-period-net" : ""));
        });
        panel.append(periodHead, metrics);
        periodGrid.appendChild(panel);
      });

      shell.append(head, description, capital, net, overview, periodGrid);
      card.replaceWith(shell);
    });
    const caution = root.querySelector(":scope > p.small");
    if (caution) caution.classList.add("finance-ledger-caution");
  }

  const original = window.renderFinance;
  if (typeof original === "function" && !original.__baranVisualWrapped) {
    const wrapped = function (...args) {
      const result = original.apply(this, args);
      enhanceFinanceSummary();
      return result;
    };
    wrapped.__baranVisualWrapped = true;
    window.renderFinance = wrapped;
  }
  enhanceFinanceSummary();
})();