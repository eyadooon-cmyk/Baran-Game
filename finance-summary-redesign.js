"use strict";
(function () {
  const summary = () => document.getElementById("financeSummary");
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