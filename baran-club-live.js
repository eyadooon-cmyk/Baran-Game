(() => {
  "use strict";
  const host = document.getElementById("baranClubPage");
  if (!host || host.dataset.initialized === "true") return;
  host.dataset.initialized = "true";
  const root = host.shadowRoot || host.attachShadow({ mode: "open" });
  const CLUB_CSS = ":host{\n color-scheme:dark;--bg:#0b0712;--surface:#15101d;--surface2:#1d1428;--line:#342441;--purple:#a96be8;--lav:#d9b8fa;--gold:#e9c47c;--muted:#a99bb8;--text:#f7f1fc;--green:#62d8a4;\n margin:0;min-height:100vh;background:radial-gradient(ellipse at 50% -12%,#3b2055 0,transparent 42%),radial-gradient(ellipse at 100% 42%,#20132e 0,transparent 35%),var(--bg);color:var(--text);font-family:Tahoma,Arial,sans-serif\n}\n:host *{box-sizing:border-box}\n:host button,:host a{-webkit-tap-highlight-color:transparent}\n:host button{font:inherit}\n:host .bclub-app-shell{max-width:560px;min-height:100vh;margin:auto;padding:0 17px 112px}\n:host .bclub-topbar{height:76px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #ffffff0d;margin-bottom:23px}\n:host .bclub-brand{display:flex;align-items:center;gap:9px;color:inherit;text-decoration:none}\n:host .bclub-brand-mark{width:37px;height:37px;display:grid;place-items:center;border:1px solid #c18cf0;border-radius:12px;background:linear-gradient(145deg,#49265f,#1c1227);color:#f3d9a0;font-size:21px;box-shadow:0 0 22px #a96be833}\n:host .bclub-brand-copy b{display:block;font-size:17px;letter-spacing:2px;line-height:1.1}\n:host .bclub-brand-copy small{display:block;margin-top:4px;color:#c7a6e2;font-size:9px;letter-spacing:3px}\n:host .bclub-brand-copy i{color:var(--gold);font-style:normal}\n:host .bclub-top-actions{display:flex;align-items:center;gap:9px}\n:host .bclub-demo-pill{display:flex;align-items:center;gap:6px;border:1px solid #6c512f;background:#302317;color:#f1d49a;border-radius:30px;padding:7px 10px;font-size:9px}\n:host .bclub-demo-pill i,:host .bclub-member-status i{width:6px;height:6px;border-radius:50%;background:#e8c477;box-shadow:0 0 9px #e8c477;display:inline-block}\n:host .bclub-avatar{width:35px;height:35px;border:1px solid #76518f;border-radius:50%;background:linear-gradient(145deg,#56316f,#21142e);color:#f4d9ff;font-weight:bold}\n:host .bclub-welcome-row{display:flex;justify-content:space-between;align-items:center;margin:0 2px 18px}\n:host .bclub-eyebrow{display:block;color:#b997d4;font-size:9px;letter-spacing:1.3px;font-weight:bold}\n:host .bclub-welcome-row h1,:host .bclub-page-intro h1{font-size:21px;line-height:1.5;margin:5px 0 2px;font-weight:800}\n:host .bclub-welcome-row h1 em,:host .bclub-page-intro h1 em{font-style:normal;color:#e7c47e}\n:host .bclub-welcome-row p,:host .bclub-page-intro p{font-size:11px;color:var(--muted);margin:0;line-height:1.8}\n:host .bclub-sparkle{font-size:30px;color:#e8c47e;text-shadow:0 0 24px #e8c47e88;padding:0 8px}\n:host .bclub-member-card{position:relative;isolation:isolate;overflow:hidden;padding:20px 19px 16px;border:1px solid #9870b8;border-radius:23px;background:linear-gradient(125deg,#49265e 0%,#281735 47%,#17101f 100%);box-shadow:0 17px 45px #0007,inset 0 1px #ffffff20}\n:host .bclub-member-card:before{content:\"\";position:absolute;z-index:-1;inset:0;background:radial-gradient(circle at 85% 30%,#eac77a25,transparent 34%),linear-gradient(110deg,transparent 38%,#ffffff08 52%,transparent 65%)}\n:host .bclub-card-orbit{position:absolute;z-index:-1;border:1px solid #e8c47e26;border-radius:50%;pointer-events:none}\n:host .bclub-orbit-one{width:230px;height:230px;left:-125px;top:-112px;box-shadow:0 0 0 17px #e8c47e08,0 0 0 35px #e8c47e06}\n:host .bclub-orbit-two{width:165px;height:165px;right:-90px;bottom:-105px;box-shadow:0 0 0 16px #c18cf00a}\n:host .bclub-card-top,:host .bclub-member-bottom{display:flex;align-items:center;justify-content:space-between;position:relative}\n:host .bclub-member-brand{display:flex;align-items:center;gap:8px}\n:host .bclub-member-brand>span{font-size:24px;color:#f1d08b}\n:host .bclub-member-brand b{display:block;font-size:13px;letter-spacing:2px}\n:host .bclub-member-brand small{display:block;font-size:8px;letter-spacing:2px;color:#d4b8e4;margin-top:3px}\n:host .bclub-member-status{display:flex;align-items:center;gap:6px;padding:6px 9px;border:1px solid #e9c47c66;border-radius:30px;color:#f3d99f;font-size:9px;background:#1a122a55}\n:host .bclub-member-main{display:flex;align-items:center;justify-content:space-between;margin:23px 0 20px;position:relative}\n:host .bclub-card-label{font-size:10px;color:#dfcbe9}\n:host .bclub-member-main h2{font-size:39px;letter-spacing:4px;color:#f1d18f;text-shadow:0 4px 24px #e8c47e55;margin:5px 0 1px}\n:host .bclub-member-caption{font-size:10px;color:#d8c6e4}\n:host .bclub-tier-emblem{width:77px;height:77px;border:1px solid #e9c47c99;border-radius:50%;display:grid;place-items:center;align-content:center;background:radial-gradient(circle,#f1d28d2a,#3a2450 70%);box-shadow:0 0 0 7px #e8c47e0c,0 0 25px #e8c47e1e;color:#f2d18b}\n:host .bclub-tier-emblem span{font-size:34px;line-height:1}\n:host .bclub-tier-emblem small{font-size:8px;letter-spacing:3px;margin-top:4px}\n:host .bclub-card-divider{height:1px;background:linear-gradient(90deg,transparent,#e9c47c77,transparent)}\n:host .bclub-member-bottom{padding-top:13px}\n:host .bclub-member-bottom small{display:block;color:#c4a9d7;font-size:7px;letter-spacing:1.4px;margin-bottom:5px}\n:host .bclub-member-bottom b{font-size:9px;letter-spacing:1px;color:#f4e5fa}\n:host .bclub-card-chip{display:flex;gap:3px;opacity:.65}\n:host .bclub-card-chip i{display:block;width:4px;height:16px;border:1px solid #e9c47c;border-radius:5px}\n:host .bclub-section-heading{display:flex;align-items:end;justify-content:space-between;margin:25px 2px 12px}\n:host .bclub-section-heading h2{font-size:15px;margin:4px 0 0}\n:host .bclub-demo-caption{font-size:9px;color:#c9ad83}\n:host .bclub-stats-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}\n:host .bclub-metric-card{position:relative;min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:17px;padding:14px;background:linear-gradient(145deg,#21172c,#14101c);box-shadow:0 8px 20px #0003}\n:host .bclub-metric-card:after{content:\"\";position:absolute;width:95px;height:95px;border-radius:50%;left:-48px;bottom:-55px;background:#b17add0b}\n:host .bclub-metric-icon{width:29px;height:29px;display:grid;place-items:center;border-radius:10px;background:#58376c;color:#f0d39a;font-size:16px;margin-bottom:12px}\n:host .bclub-lifetime-card .bclub-metric-icon{background:#263c3a;color:#7ce0b1}\n:host .bclub-metric-card>span{display:block;font-size:10px;color:#c8b7d4}\n:host .bclub-metric-card strong{display:block;font-size:27px;letter-spacing:.5px;margin:5px 0;color:#fff}\n:host .bclub-metric-card small{display:block;font-size:9px;line-height:1.6;color:#9e90ad;min-height:28px}\n:host .bclub-progress-card{margin-top:11px;padding:16px;border:1px solid #57416a;border-radius:17px;background:linear-gradient(120deg,#24162f,#17101f)}\n:host .bclub-progress-top{display:flex;align-items:center;justify-content:space-between}\n:host .bclub-progress-top h3{font-size:12px;margin:5px 0 0}\n:host .bclub-progress-top h3 b{color:#e8c47e;letter-spacing:.7px}\n:host .bclub-progress-percent{font-size:25px;color:#f0d18e;font-weight:bold}\n:host .bclub-progress-percent small{font-size:11px}\n:host .bclub-progress-track{height:8px;border-radius:20px;background:#3a2a46;margin:15px 0 9px;overflow:hidden}\n:host .bclub-progress-track span{display:block;width:60%;height:100%;border-radius:20px;background:linear-gradient(90deg,#9d5bd3,#f0d08a);box-shadow:0 0 14px #c17bec88}\n:host .bclub-progress-foot{display:flex;justify-content:space-between;gap:7px;color:#a99bb8;font-size:8px}\n:host .bclub-progress-foot span:first-child{color:#e7c47e}\n:host .bclub-progress-foot span:last-child{color:#d7b4f3}\n:host .bclub-progress-foot i{font-style:normal;font-size:7px}\n:host .bclub-shortcut-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}\n:host .bclub-shortcut{display:flex;align-items:center;gap:9px;text-align:right;padding:12px 10px;border:1px solid var(--line);border-radius:15px;background:#181120;color:inherit;cursor:pointer;min-width:0}\n:host .bclub-shortcut-icon{width:35px;height:35px;flex:0 0 35px;display:grid;place-items:center;border-radius:12px;background:#392448;color:#e9c47c;font-size:19px}\n:host .bclub-shortcut-icon.bclub-crown{color:#e9c47c}\n:host .bclub-shortcut>span:nth-child(2){min-width:0;flex:1}\n:host .bclub-shortcut b,:host .bclub-shortcut small{display:block}\n:host .bclub-shortcut b{font-size:11px}\n:host .bclub-shortcut small{font-size:9px;color:var(--muted);margin-top:4px}\n:host .bclub-shortcut>i{font-style:normal;color:#a98aba}\n:host .bclub-benefit-strip{display:flex;align-items:center;gap:12px;margin-top:8px;padding:13px;border:1px solid #2e223a;border-radius:14px;background:#15101d}\n:host .bclub-benefit-strip>span:first-child{width:32px;height:32px;display:grid;place-items:center;border-radius:10px;background:#30203d;color:#e8c47e}\n:host .bclub-benefit-strip div{flex:1}\n:host .bclub-benefit-strip b,:host .bclub-benefit-strip small{display:block}\n:host .bclub-benefit-strip b{font-size:10px}\n:host .bclub-benefit-strip small{font-size:9px;color:var(--muted);margin-top:4px;line-height:1.6}\n:host .bclub-benefit-arrow{color:#9e80b5}\n:host .bclub-page-intro{padding:7px 2px 18px}\n:host .bclub-page-intro h1{font-size:26px;margin:7px 0 3px}\n:host .bclub-balance-banner,:host .bclub-history-summary{display:flex;align-items:center;justify-content:space-between;padding:17px 18px;border:1px solid #64477b;border-radius:18px;background:linear-gradient(110deg,#3b2050,#1b1228)}\n:host .bclub-balance-banner>div>span,:host .bclub-history-summary>div>span{display:block;font-size:10px;color:#d7c1e6}\n:host .bclub-balance-banner strong,:host .bclub-history-summary b{display:block;font-size:27px;color:#f0d18e;margin-top:5px}\n:host .bclub-balance-banner strong small,:host .bclub-history-summary b small{font-size:10px;color:#e0c9ed}\n:host .bclub-balance-glyph,:host .bclub-history-summary-icon{font-size:36px;color:#e9c47e;text-shadow:0 0 24px #e9c47e55}\n:host .bclub-reward-feature{overflow:hidden;border:1px solid #5b3e70;border-radius:19px;background:#171020}\n:host .bclub-reward-art{height:142px;position:relative;display:grid;place-items:center;overflow:hidden;background:radial-gradient(circle at 50% 50%,#8d5cae 0,#45265b 36%,#21132e 75%)}\n:host .bclub-reward-art:before,:host .bclub-reward-art:after{content:\"\";position:absolute;width:180px;height:180px;border:1px solid #e9c47e66;border-radius:50%;box-shadow:0 0 0 14px #e9c47e0b,0 0 0 30px #e9c47e08}\n:host .bclub-reward-art:after{width:240px;height:240px}\n:host .bclub-reward-gift{font-size:65px;color:#f3d99f;text-shadow:0 0 32px #f4dca6aa;z-index:1}\n:host .bclub-reward-stamp{position:absolute;left:15px;bottom:13px;border:1px solid #e9c47e88;border-radius:9px;padding:6px 9px;color:#f0d18e;font-size:8px;letter-spacing:2px;text-align:center;line-height:1.5}\n:host .bclub-reward-content{padding:16px}\n:host .bclub-reward-tag{font-size:9px;color:#e8c47e}\n:host .bclub-reward-content h2{font-size:18px;margin:7px 0}\n:host .bclub-reward-content p{font-size:10px;color:var(--muted);line-height:1.8;margin:0}\n:host .bclub-outline-action{width:100%;display:flex;align-items:center;justify-content:space-between;margin-top:14px;padding:11px 12px;border:1px solid #785b8d;border-radius:11px;background:#261831;color:#e9d8f3;font-size:10px;cursor:pointer}\n:host .bclub-outline-action b{font-size:15px;color:#e8c47e}\n:host .bclub-info-note{display:flex;gap:9px;margin:14px 0;padding:12px;border:1px solid #59462f;border-radius:13px;background:#211a17;color:#e7c98f}\n:host .bclub-info-note>span{font-size:15px}\n:host .bclub-info-note p{font-size:9px;line-height:1.8;color:#d6c3a2;margin:0}\n:host .bclub-coming-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}\n:host .bclub-coming-grid>div{display:flex;flex-direction:column;align-items:center;text-align:center;gap:7px;padding:14px 5px;border:1px solid var(--line);border-radius:13px;background:#17111f}\n:host .bclub-coming-grid span{font-size:20px;color:#e8c47e}\n:host .bclub-coming-grid b{font-size:9px}\n:host .bclub-coming-grid small{font-size:8px;color:var(--muted)}\n:host .bclub-tier-showcase{padding:0 4px}\n:host .bclub-tier-large{position:relative;overflow:hidden;padding:19px;border-radius:20px;border:1px solid #b78a4c;background:radial-gradient(circle at 80% 55%,#e9c47e30,transparent 33%),linear-gradient(120deg,#60421f,#25182b 75%);box-shadow:0 14px 35px #0005}\n:host .bclub-tier-large:after{content:\"\";position:absolute;width:185px;height:185px;left:-85px;top:-85px;border:1px solid #f1d18e55;border-radius:50%;box-shadow:0 0 0 15px #f1d18e0a,0 0 0 31px #f1d18e08}\n:host .bclub-tier-large-top,:host .bclub-tier-large-foot{display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#e4cfa8;position:relative}\n:host .bclub-current-label{border:1px solid #e9c47e88;border-radius:20px;padding:5px 9px;color:#f4d998;letter-spacing:1px}\n:host .bclub-tier-large-symbol{font-size:38px;color:#f2d18d;margin-top:16px;text-shadow:0 0 25px #f1d18e77}\n:host .bclub-tier-large h2{font-size:32px;letter-spacing:4px;color:#f5d99e;margin:0}\n:host .bclub-tier-large p{font-size:10px;color:#e2cda8;margin:3px 0 20px}\n:host .bclub-tier-large-foot{border-top:1px solid #f2d18e44;padding-top:12px}\n:host .bclub-tier-large-foot b{letter-spacing:2px;color:#f2d18e}\n:host .bclub-tier-list{display:grid;gap:8px}\n:host .bclub-tier-row{display:flex;align-items:center;gap:11px;padding:12px;border:1px solid var(--line);border-radius:14px;background:#17111f}\n:host .bclub-tier-icon{width:36px;height:36px;display:grid;place-items:center;border-radius:12px;background:#302237;font-size:20px}\n:host .bclub-tier-row>div{flex:1}\n:host .bclub-tier-row b,:host .bclub-tier-row small{display:block}\n:host .bclub-tier-row b{font-size:11px;letter-spacing:1px}\n:host .bclub-tier-row small{font-size:9px;color:var(--muted);margin-top:4px}\n:host .bclub-tier-state{font-size:9px;color:var(--muted)}\n:host .bclub-bronze-row .bclub-tier-icon{color:#d99a64;background:#3b281f}\n:host .bclub-silver-row .bclub-tier-icon{color:#d9e1ec;background:#29303a}\n:host .bclub-gold-row .bclub-tier-icon{color:#f2ca70;background:#44331e}\n:host .bclub-platinum-row .bclub-tier-icon{color:#c79bff;background:#342344}\n:host .bclub-gold-row.bclub-selected{border-color:#9c7440;background:linear-gradient(100deg,#38281d,#1b1420)}\n:host .bclub-gold-row .bclub-tier-state{color:#f0cf86}\n:host .bclub-history-summary{margin-bottom:22px}\n:host .bclub-activity-list{border:1px solid var(--line);border-radius:17px;padding:0 13px;background:#17111f}\n:host .bclub-activity-row{display:flex;align-items:center;gap:10px;padding:14px 0;border-bottom:1px solid #302439}\n:host .bclub-activity-row:last-child{border-bottom:0}\n:host .bclub-activity-icon{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:11px;font-size:16px}\n:host .bclub-activity-icon.bclub-earned{background:#193329;color:#69d7a4}\n:host .bclub-activity-icon.bclub-bonus{background:#382a1b;color:#e9c47e}\n:host .bclub-activity-icon.bclub-used{background:#39202b;color:#ed9ca9}\n:host .bclub-activity-copy{flex:1;min-width:0}\n:host .bclub-activity-copy b{display:block;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n:host .bclub-activity-copy small{display:block;font-size:8px;color:var(--muted);margin-top:5px}\n:host .bclub-activity-row>strong{font-size:11px;white-space:nowrap}\n:host .bclub-activity-row>strong small{font-size:8px;font-weight:normal}\n:host .bclub-plus{color:var(--green)}\n:host .bclub-minus{color:#ef9ca8}\n:host .bclub-bottom-nav{position:fixed;z-index:10;bottom:0;left:50%;transform:translateX(-50%);width:min(100%,560px);display:flex;justify-content:space-around;gap:4px;padding:9px 13px calc(9px + env(safe-area-inset-bottom));border-top:1px solid #4a3558;background:#100b18ed;backdrop-filter:blur(18px);box-shadow:0 -10px 30px #0004}\n:host .bclub-bottom-nav button{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;border:0;border-radius:12px;padding:6px 3px;background:transparent;color:#9f8cab;cursor:pointer}\n:host .bclub-bottom-nav button span{font-size:19px;line-height:1.1}\n:host .bclub-bottom-nav button small{font-size:9px}\n:host .bclub-bottom-nav button.bclub-active{background:#342143;color:#f0d5ff}\n:host .bclub-bottom-nav button.bclub-active span{color:#e9c47e}\n:host .bclub-view{display:none}\n:host .bclub-view.bclub-active{display:block}\n:host button:focus-visible,:host a:focus-visible{outline:2px solid #f0d18e;outline-offset:3px}\n\n/* Five-level qualification guide — prototype only. */\n:host .bclub-tier-policy-note{display:grid;gap:6px;margin:12px 0 14px;padding:13px;border:1px solid #5b426f;border-radius:14px;background:linear-gradient(120deg,#24172f,#17111f)}\n:host .bclub-tier-policy-note b{font-size:11px;color:#e5c4ff}\n:host .bclub-tier-policy-note span{font-size:10px;line-height:1.8;color:#d8c9e2}\n:host .bclub-tier-policy-note small{font-size:9px;line-height:1.7;color:#d7b97e}\n:host .bclub-diamond-row{border-color:#8066a0;background:linear-gradient(100deg,#2c2039,#17111f)}\n:host .bclub-diamond-row .bclub-tier-icon{color:#e4caff;background:#49345e}\n:host .bclub-diamond-row .bclub-tier-state{color:#e1c4ff}\n:host .bclub-tier-state{white-space:nowrap;font-variant-numeric:tabular-nums}\n\n\n/* Read-state presentation for fixture-only QA; keeps unavailable separate from zero. */\n:host .bclub-customer-data-state{margin:12px 0 16px;padding:16px;border:1px solid #59436d;border-radius:15px;background:linear-gradient(120deg,#24172f,#17111f);box-shadow:0 8px 20px #0003}\n:host .bclub-customer-data-state b{display:block;font-size:12px;color:#f0d7ff}\n:host .bclub-customer-data-state p{margin:7px 0 0;font-size:10px;line-height:1.9;color:#c7b7d2}\n:host .bclub-customer-data-state.bclub-loading{border-color:#8066a0}\n:host .bclub-customer-data-state.bclub-empty{border-color:#526b61}\n:host .bclub-customer-data-state.bclub-unavailable{border-color:#8a5a55;background:linear-gradient(120deg,#30201f,#1b1418)}\n:host .bclub-customer-data-state.bclub-partial{border-color:#806c45}\n\n/* Respect the native hidden attribute when fixture values are suppressed. */\n:host [hidden]{display:none}\n\n/* Production-safe states: never display prototype fixtures or inferred balances. */\n:host .bclub-club-live-state{margin:12px 0;padding:16px;border:1px solid #6c4a83;border-radius:16px;background:linear-gradient(145deg,#24172f,#15101d);color:#eadcf5}\n:host .bclub-club-live-state strong{display:block;color:#f5eafa;font-size:13px;margin-bottom:6px}\n:host .bclub-club-live-state p{margin:0;color:#bbaac9;font-size:11px;line-height:1.9}\n:host .bclub-club-value-pending{display:block;font-size:23px;font-weight:900;color:#d9b8fa;margin:7px 0}\n:host .bclub-tier-policy-note{margin:12px 0;padding:15px;border:1px solid #5b456d;border-radius:16px;background:#1a1322}\n:host .bclub-tier-policy-note b,:host .bclub-tier-policy-note span,:host .bclub-tier-policy-note small{display:block}\n:host .bclub-tier-policy-note b{font-size:12px;color:#f1e4fa;margin-bottom:7px}\n:host .bclub-tier-policy-note span,:host .bclub-tier-policy-note small{font-size:10px;line-height:1.9;color:#c1b1cf}\n:host .bclub-tier-policy-note small{margin-top:7px;color:#a998b8}\n:host .bclub-tier-list{display:grid;gap:9px}\n:host .bclub-tier-row{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid #403047;border-radius:14px;background:#18121f}\n:host .bclub-tier-row .bclub-tier-icon{display:grid;place-items:center;width:37px;height:37px;border-radius:12px;background:#30213b;color:#e5c27c;font-size:19px}\n:host .bclub-tier-row>div{flex:1;min-width:0}\n:host .bclub-tier-row b,:host .bclub-tier-row small{display:block}\n:host .bclub-tier-row b{font-size:11px;letter-spacing:1px}\n:host .bclub-tier-row small{font-size:9px;color:#aa9ab8;margin-top:4px;line-height:1.6}\n:host .bclub-tier-row .bclub-tier-state{font-size:9px;color:#cdb6df;text-align:left}\n:host .bclub-club-level-bronze{border-color:#806047}\n:host .bclub-club-level-silver{border-color:#8c8a9b}\n:host .bclub-club-level-gold{border-color:#94713b}\n:host .bclub-club-level-platinum{border-color:#647f91}\n:host .bclub-club-level-diamond{border-color:#6b6b9b}\n:host .bclub-bottom-nav button{cursor:pointer}\n:host .bclub-bottom-nav button:focus-visible,:host .bclub-shortcut:focus-visible{outline:2px solid #d9b8fa;outline-offset:3px}\n:host .bclub-view[hidden],:host .bclub-club-live-state[hidden]{display:none!important}\n@media(max-width:390px){:host .bclub-app-shell{padding-inline:12px}:host .bclub-member-card{padding:16px 14px}}\n\n:host .bclub-club-paused-state{display:grid;place-items:center;gap:12px;min-height:55vh;padding:30px 22px;text-align:center;border:1px solid #604773;border-radius:22px;background:radial-gradient(ellipse at 50% 0%,#4a2d6255,transparent 65%),linear-gradient(145deg,#21172c,#100b16);color:#f3e8fa}\n:host .bclub-club-paused-state>span{display:grid;place-items:center;width:58px;height:58px;border:1px solid #a17bba;border-radius:18px;color:#e5c27c;font-size:30px}\n:host .bclub-club-paused-state h2{margin:0;font-size:22px;letter-spacing:2px}\n:host .bclub-club-paused-state strong{font-size:15px;color:#e4c4fa}\n:host .bclub-club-paused-state p{max-width:290px;margin:0;color:#bbaac9;font-size:12px;line-height:1.9}\n\n:host{position:relative}\n:host.bclub-club-checking>.bclub-app-shell{visibility:hidden}\n:host.bclub-club-checking:after{content:\"جارٍ التحقق من حالة BARAN CLUB…\";position:absolute;inset:30px 12px auto;display:grid;place-items:center;min-height:180px;padding:24px;border:1px solid #604773;border-radius:20px;background:linear-gradient(145deg,#21172c,#100b16);color:#e4c4fa;font-size:13px;text-align:center}\n\n:host .bclub-member-waiting{font-size:26px!important;letter-spacing:0!important}\n";
  const setMarkup = content => { root.innerHTML = "<style>" + CLUB_CSS + "</style>" + content; };
  setMarkup(`
  <div class="bclub-app-shell">
    <header class="bclub-topbar">
      <a class="bclub-brand" href="#" data-club-view="home" aria-label="BARAN CLUB الرئيسية">
        <span class="bclub-brand-mark">♛</span><span class="bclub-brand-copy"><b>BARAN</b><small>CLUB <i>·</i> MEMBERSHIP</small></span>
      </a>
      <div class="bclub-top-actions"><span class="bclub-demo-pill"><i></i> عضوية العملاء</span><span class="bclub-avatar" aria-hidden="true">♛</span></div>
    </header>
    <div class="bclub-club-main">
      <section class="bclub-view bclub-active" id="club-home" aria-label="الرئيسية">
        <div class="bclub-welcome-row"><div><span class="bclub-eyebrow">مساحتك الخاصة</span><h1>أهلاً بك في <em>BARAN CLUB</em></h1><p>تابع مستوى عضويتك وتقدمك ضمن نادي باران.</p></div><span class="bclub-sparkle" aria-hidden="true">✦</span></div>
        <article class="bclub-member-card">
          <div class="bclub-card-orbit bclub-orbit-one"></div><div class="bclub-card-orbit bclub-orbit-two"></div>
          <div class="bclub-card-top"><div class="bclub-member-brand"><span>♛</span><div><b>BARAN</b><small>MEMBERSHIP</small></div></div><span class="bclub-member-status"><i></i> بيانات العضوية</span></div>
          <div class="bclub-member-main"><div><span class="bclub-card-label">حالة عضويتك</span><h2 class="bclub-member-waiting">قبل الإطلاق</h2><span class="bclub-member-caption">ستظهر عضويتك الشخصية بعد إطلاق النادي.</span></div><div class="bclub-tier-emblem"><span>♛</span><small>CLUB</small></div></div>
          <div class="bclub-card-divider"></div><div class="bclub-member-bottom"><div><small>BARAN CLUB</small><b>عضوية العملاء</b></div><div class="bclub-member-id"><small>حالة النادي</small><b>معاينة قبل الإطلاق</b></div></div>
        </article>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">نظرة سريعة</span><h2>رصيدك وإنجازك</h2></div></div>
        <div class="bclub-stats-grid">
          <article class="bclub-metric-card bclub-points-card"><div class="bclub-metric-icon">✧</div><span>النقاط المتاحة</span><strong>—</strong><small>ستظهر عند توفر قراءة النقاط المعتمدة.</small></article>
          <article class="bclub-metric-card bclub-lifetime-card"><div class="bclub-metric-icon">↗</div><span>تقدم العضوية</span><strong>—</strong><small>لا نعرض تقدماً غير محسوب من بيانات موثوقة.</small></article>
        </div>
        <div class="bclub-club-live-state" role="status"><strong>بيانات العضوية الشخصية بعد الإطلاق</strong><p>هذه معاينة تعريفية قبل إطلاق النادي. ستظهر بيانات عضويتك ورصيدك بعد الإطلاق والتحقق من البيانات المعتمدة؛ ولن نعرض رصيداً وهمياً أو مستوى غير مؤكد.</p></div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">اكتشف أكثر</span><h2>عالم BARAN CLUB</h2></div></div>
        <div class="bclub-shortcut-grid">
          <button class="bclub-shortcut" type="button" data-club-view="rewards"><span class="bclub-shortcut-icon bclub-gift">✧</span><span><b>النقاط</b><small>حالة رصيدك وسجل النقاط</small></span><i>←</i></button>
          <button class="bclub-shortcut" type="button" data-club-view="tiers"><span class="bclub-shortcut-icon bclub-crown">♛</span><span><b>المستويات</b><small>تعرّف على مستويات العضوية</small></span><i>←</i></button>
        </div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">كيف يُحسب تقدمك؟</span><h2>نشاطك المؤهل هو الأساس</h2></div></div>
        <div class="bclub-benefit-strip"><span>✓</span><div><b>مراجعة العمليات المؤهلة</b><small>يعتمد التقدم على استيفاء شروط العضوية من نشاطك المؤهل خلال آخر 365 يوماً.</small></div></div>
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
        <div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP JOURNEY</span><h1>ارتقِ <em>بمستواك</em></h1><p>تُحدد العضوية وفق شروط التأهل المعتمدة خلال آخر 365 يوماً.</p></div>
        <div class="bclub-tier-policy-note"><b>أساس الترقية</b><span>تُحدد المستويات حسب إجمالي مشترياتك المكتملة والمدفوعة خلال آخر 365 يوماً.</span><small>تُخصم الطلبات المستردة أو الملغاة، ولا تُحتسب الطلبات غير المكتملة أو المجانية.</small></div>
        <div class="bclub-section-heading"><div><span class="bclub-eyebrow">FIVE MEMBERSHIP LEVELS</span><h2>مستويات النادي</h2></div></div>
        <div class="bclub-tier-list">
          <article class="bclub-tier-row bclub-club-level-bronze"><span class="bclub-tier-icon">♛</span><div><b>BRONZE</b><small>مستوى البداية</small></div><span class="bclub-tier-state">البداية</span></article>
          <article class="bclub-tier-row bclub-club-level-silver"><span class="bclub-tier-icon">♛</span><div><b>SILVER</b><small>المشتريات المؤهلة: 10,000 ل.س</small></div><span class="bclub-tier-state">مستوى مميز</span></article>
          <article class="bclub-tier-row bclub-club-level-gold"><span class="bclub-tier-icon">♛</span><div><b>GOLD</b><small>المشتريات المؤهلة: 25,000 ل.س</small></div><span class="bclub-tier-state">قيد التحديد</span></article>
          <article class="bclub-tier-row bclub-club-level-platinum"><span class="bclub-tier-icon">♛</span><div><b>PLATINUM</b><small>المشتريات المؤهلة: 50,000 ل.س</small></div><span class="bclub-tier-state">مستوى أعلى</span></article>
          <article class="bclub-tier-row bclub-club-level-diamond"><span class="bclub-tier-icon">✧</span><div><b>DIAMOND VIP</b><small>المشتريات المؤهلة: 100,000 ل.س</small></div><span class="bclub-tier-state">مستوى أعلى</span></article>
        </div>
        <div class="bclub-club-live-state"><strong>مستواك الشخصي يظهر بعد الإطلاق</strong><p>هذه معاينة تعريفية للمستويات الخمسة. سيظهر مستواك بعد إطلاق النادي والتحقق من بيانات العضوية.</p></div>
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
  </div>`);
  const views = ["home","rewards","tiers","history"];
  let clubFlags = null;
  let clubFlagsPromise = null;
  const TIER_LABELS = Object.freeze({
    bronze: "BRONZE",
    silver: "SILVER",
    gold: "GOLD",
    platinum: "PLATINUM",
    diamond_vip: "DIAMOND VIP"
  });
  const TIER_ORDER = Object.freeze(["bronze", "silver", "gold", "platinum", "diamond_vip"]);
  function renderVerifiedMembership(membership) {
    if (!membership || !TIER_LABELS[membership.tier_code]) {
      throw new Error("مستوى العضوية الموثّق غير متاح.");
    }
    const currentCode = membership.tier_code;
    const currentLabel = TIER_LABELS[currentCode];
    const currentIndex = TIER_ORDER.indexOf(currentCode);
    const cardTier = root.querySelector(".bclub-member-waiting");
    if (cardTier) {
      cardTier.textContent = currentLabel;
      cardTier.classList.remove("bclub-member-waiting");
      cardTier.classList.add("bclub-member-active");
      cardTier.style.fontSize = currentCode === "diamond_vip" ? "23px" : "";
      cardTier.style.letterSpacing = currentCode === "diamond_vip" ? "1px" : "";
    }
    const cardCaption = root.querySelector(".bclub-member-caption");
    if (cardCaption) cardCaption.textContent = "مستواك الحالي في BARAN CLUB.";
    const memberStatus = root.querySelector(".bclub-member-status");
    if (memberStatus) memberStatus.textContent = "عضوية فعّالة";
    const memberId = root.querySelector(".bclub-member-id");
    if (memberId) {
      const label = memberId.querySelector("small");
      const value = memberId.querySelector("b");
      if (label) label.textContent = "حالة العضوية";
      if (value) value.textContent = "فعّالة";
    }
    const emblem = root.querySelector(".bclub-tier-emblem small");
    if (emblem) emblem.textContent = "MEMBER";
    const topPill = root.querySelector(".bclub-demo-pill");
    if (topPill) topPill.textContent = "عضوية فعّالة";

    const homeHeading = root.querySelector("#club-home .bclub-section-heading h2");
    if (homeHeading) homeHeading.textContent = "عضويتك ومستواك";
    const pointsCard = root.querySelector(".bclub-points-card");
    if (pointsCard) {
      const label = pointsCard.querySelector("span");
      const value = pointsCard.querySelector("strong");
      const note = pointsCard.querySelector("small");
      if (label) label.textContent = "النقاط";
      if (value) value.textContent = "—";
      if (note) note.textContent = "المرحلة الأولى مخصصة للمستويات فقط.";
    }
    const tierCard = root.querySelector(".bclub-lifetime-card");
    if (tierCard) {
      const label = tierCard.querySelector("span");
      const value = tierCard.querySelector("strong");
      const note = tierCard.querySelector("small");
      if (label) label.textContent = "مستواك الحالي";
      if (value) {
        value.textContent = currentLabel;
        value.style.fontSize = currentCode === "diamond_vip" ? "15px" : "";
      }
      if (value) value.textContent = currentLabel;
      if (note) note.textContent = "مستواك حسب مشترياتك المكتملة والمدفوعة خلال آخر 365 يوماً.";
    }
    const statsGrid = root.querySelector("#club-home .bclub-stats-grid");
    if (statsGrid) {
      let progressCard = root.querySelector("#club-purchase-progress");
      if (!progressCard) {
        progressCard = document.createElement("section");
        progressCard.id = "club-purchase-progress";
        progressCard.className = "bclub-progress-card";
        progressCard.innerHTML = '<div class="bclub-progress-top"><div><span class="bclub-eyebrow">MEMBERSHIP PROGRESS</span><h3>تقدمك نحو <b></b></h3></div><strong class="bclub-progress-percent"></strong></div><div class="bclub-progress-track"><span></span></div><div class="bclub-progress-foot"><span></span><span></span></div>';
        statsGrid.insertAdjacentElement("afterend", progressCard);
      }
      const nextLabel = TIER_LABELS[membership.next_tier_code] || "أعلى مستوى";
      const formatSyp = value => Number(value || 0).toLocaleString("en-US",{maximumFractionDigits:2})+" ل.س";
      const percent = Math.max(0,Math.min(100,Number(membership.progress_percent)||0));
      progressCard.querySelector("h3 b").textContent = membership.next_tier_code ? nextLabel : "أعلى مستوى";
      progressCard.querySelector(".bclub-progress-percent").textContent = percent.toFixed(1)+"%";
      progressCard.querySelector(".bclub-progress-track span").style.width = percent+"%";
      progressCard.querySelector(".bclub-progress-foot span:first-child").textContent =
        "مشترياتك: "+formatSyp(membership.purchase_total_syp);
      progressCard.querySelector(".bclub-progress-foot span:last-child").textContent =
        membership.next_tier_code
          ? "متبقي "+formatSyp(membership.remaining_to_next_tier_syp)
          : "وصلت لأعلى مستوى";
    }
    const homeNotice = root.querySelector("#club-home .bclub-club-live-state");
    if (homeNotice) {
      const heading = homeNotice.querySelector("strong");
      const note = homeNotice.querySelector("p");
      if (heading) heading.textContent = "عضويتك مفعّلة";
      if (note) note.textContent = "يُحتسب تقدمك من قيمة مشترياتك المكتملة والمدفوعة خلال آخر 365 يوماً.";
    }
    const tierNotice = root.querySelector("#club-tiers .bclub-club-live-state");
    if (tierNotice) {
      const heading = tierNotice.querySelector("strong");
      const note = tierNotice.querySelector("p");
      if (heading) heading.textContent = "مستواك الحالي: " + currentLabel;
      if (note) note.textContent = "تُحدد المستويات وفق قيمة مشترياتك المكتملة والمدفوعة خلال آخر 365 يوماً.";
    }
    const tierClasses = [
      "bclub-club-level-bronze",
      "bclub-club-level-silver",
      "bclub-club-level-gold",
      "bclub-club-level-platinum",
      "bclub-club-level-diamond"
    ];
    tierClasses.forEach((className, index) => {
      const item = root.querySelector(".bclub-tier-row." + className);
      if (!item) return;
      const state = item.querySelector(".bclub-tier-state");
      if (state) {
        state.textContent = index === currentIndex
          ? "مستواك الحالي"
          : index < currentIndex ? "تم الوصول" : "مستوى أعلى";
      }
      item.classList.toggle("bclub-tier-current", index === currentIndex);
    });
  }
  async function ensureClubFlags() {
    if (clubFlags) return true;
    if (clubFlagsPromise) return clubFlagsPromise;
    host.classList.add("bclub-club-checking");
    clubFlagsPromise = (async () => {
      try {
        const client = window.baranSupabaseClient || window.sb;
        if (!client?.functions?.invoke) throw new Error("تعذر الوصول إلى خدمة النادي.");
        const { data, error } = await client.functions.invoke("baran-club-public", { body: {} });
        if (error || !data || typeof data.club_enabled !== "boolean" || typeof data.points_enabled !== "boolean") {
          throw new Error(data?.error || error?.message || "تعذر التحقق من حالة النادي.");
        }
        clubFlags = { club_enabled: data.club_enabled, points_enabled: data.points_enabled && data.club_enabled };
        host.classList.remove("bclub-club-checking");
        if (clubFlags.club_enabled) {
          if (!data.membership || data.membership.active !== true ||
              typeof data.membership.tier_code !== "string") {
            throw new Error("تعذر تحميل مستوى عضويتك الموثّق.");
          }
          renderVerifiedMembership(data.membership);
        }
        if (!clubFlags.club_enabled) {
          const homeView = root.querySelector("#club-home");
          if (homeView) {
            const notice = document.createElement("div");
            notice.className = "bclub-club-live-state";
            notice.setAttribute("role", "status");
            notice.innerHTML = '<strong>معاينة تعريفية — النادي لم يُطلق بعد</strong><p>تعرّف على BARAN CLUB ومستويات العضوية. هذه معاينة فقط؛ لا يتم احتساب تقدم أو منح نقاط أو تفعيل مكافآت حالياً.</p>';
            homeView.prepend(notice);
          }
          const rewardsView = root.querySelector("#club-rewards");
          if (rewardsView) rewardsView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">POINTS STATUS</span><h1>قسم <em>النقاط</em></h1><p>معلومات القسم ستتوفر عند الإطلاق.</p></div><div class="bclub-club-live-state" role="status"><strong>النقاط غير مفعّلة حالياً</strong><p>هذه المعاينة لا تمنح نقاطاً ولا تتيح استبدالها أو استخدام قسائم.</p></div>';
          const historyView = root.querySelector("#club-history");
          if (historyView) historyView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP ACTIVITY</span><h1>سجل <em>النشاط</em></h1></div><div class="bclub-club-live-state" role="status"><strong>السجل غير متاح قبل إطلاق النادي</strong><p>لن تظهر حركات أو أرصدة تجريبية في هذه الصفحة.</p></div>';
          return true;
        }
        if (!clubFlags.points_enabled) {
          const pointsView = root.querySelector("#club-rewards");
          if (pointsView) pointsView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">POINTS STATUS</span><h1>قسم <em>النقاط</em></h1><p>مستويات العضوية تبقى متاحة حتى عند إيقاف النقاط.</p></div><div class="bclub-club-live-state"><strong>النقاط متوقفة حالياً</strong><p>تم إيقاف قسم النقاط من الإدارة. هذا لا يؤثر على مستويات العضوية أو متابعة التقدم.</p></div>';
          const historyView = root.querySelector("#club-history");
          if (historyView) historyView.innerHTML = '<div class="bclub-page-intro"><span class="bclub-eyebrow">MEMBERSHIP ACTIVITY</span><h1>سجل <em>نشاط العضوية</em></h1></div><div class="bclub-club-live-state"><strong>سجل النقاط متوقف حالياً</strong><p>سيظهر سجل النقاط عند إعادة تفعيل النقاط وربط مصدر البيانات المعتمد.</p></div>';
        }
        return true;
      } catch (error) {
        clubFlags = null;
        clubFlagsPromise = null;
        host.classList.remove("bclub-club-checking");
        setMarkup('<div class="bclub-app-shell"><div class="bclub-club-paused-state" role="alert"><span>♛</span><h2>BARAN CLUB</h2><strong>تعذر التحقق من حالة النادي</strong><p>لم نفتح بيانات النادي لأن الاتصال الآمن لم يكتمل. حدّث الصفحة وحاول مجدداً.</p></div></div>');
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