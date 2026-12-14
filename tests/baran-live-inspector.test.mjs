import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const inspector = await readFile(new URL("../baran-live-inspector.js", import.meta.url), "utf8");
const loader = await readFile(new URL("../baran-admin-module-loader.js", import.meta.url), "utf8");
const lazy = await readFile(new URL("../baran-admin-lazy-tools.js", import.meta.url), "utf8");
const command = await readFile(new URL("../admin-command-center.js", import.meta.url), "utf8");
const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
const notifications = await readFile(new URL("../notification-enhancements.js", import.meta.url), "utf8");
const mobileDom = await readFile(new URL("./e2e/admin-panels-dom-mobile.spec.mjs", import.meta.url), "utf8");

test("live inspector is loaded only after admin authorization and only for its section", () => {
  assert.match(loader, /window\.baranAdminModuleAuthorization!==true/);
  assert.match(loader, /"ai-inspector":\["\.\/baran-live-inspector\.js\?v=20261213-visual-audit-precision-v1"\]/);
  assert.match(index, /data-admin-panel="ai-inspector"/);
  assert.match(index, /showAdminPanel\('ai-inspector'\)/);
  assert.match(lazy, /id==="ai-inspector"[\s\S]{0,400}mountBaranLiveInspector/);
  assert.doesNotThrow(() => new Script(inspector));
  assert.doesNotThrow(() => new Script(loader));
  assert.doesNotThrow(() => new Script(lazy));
});

test("inspector is local and read-only; it never reads customer or financial field values", () => {
  assert.doesNotMatch(inspector, /fetch\s*\(/);
  assert.doesNotMatch(inspector, /\.functions\.invoke/);
  assert.match(inspector, /\.from\("admin_users"\)[\s\S]{0,100}\.select\("user_id"\)[\s\S]{0,100}\.eq\("user_id", user\.id\)/);
  assert.doesNotMatch(inspector, /\.from\("(?!admin_users")[^"]+"\)/);
  assert.ok((inspector.match(/report\.value/g) || []).length >= 2);
  assert.doesNotMatch(inspector, /\b(?:input|control|node)\.value\b/);
  assert.equal((inspector.match(/download\.click\(\)/g) || []).length, 1);
  assert.doesNotMatch(inspector, /(?:scanButton|copyButton|captureButton)\.click\s*\(/);
  assert.match(inspector, /window\.showAdminPanel\(id\)/);
  assert.match(inspector, /const panels = \[\.\.\.document\.querySelectorAll\("#admin \.admin-subpanel\[data-admin-panel\]"\)\]/);
  assert.match(inspector, /discoveredPanels: panels\.length/);
  assert.match(inspector, /discoveredPanelIds: panelIds/);
  assert.match(inspector, /ownerOnlyPanelIds = new Set\(\["shamcash-control", "wallet-finance", "staff-management"\]\)/);
  assert.match(inspector, /window\.baranIsOwnerSession\(\)/);
  assert.match(inspector, /skippedPanels: skipped/);
  assert.match(lazy, /window\.baranIsOwnerSession = function\(\)\{ return !!currentUser && currentUser\.id === BARAN_OWNER_ID; \}/);
  assert.doesNotMatch(inspector, /panels\.length !== 24|\/24 لوحة/);
  assert.doesNotMatch(inspector, /panel\?\.innerText|panel\.innerText/);
  assert.match(inspector, /getDisplayMedia/);
  assert.match(inspector, /download\.download/);
  assert.match(inspector, /الصورة لا تُرسل تلقائياً/);
  assert.match(inspector, /لم تُقرأ قيم الحقول أو بيانات العملاء أو الأرصدة أو الطلبات/);
  assert.match(inspector, /try \{ return !document\.getElementById\(decodeURIComponent\(target\)\); \}/);
  assert.match(inspector, /brokenImages/);
  assert.match(inspector, /smallTapTargets/);
  assert.match(inspector, /unlabeledLinks/);
  assert.match(inspector, /failedResources/);
  assert.match(inspector, /domReadyMs/);
  assert.match(inspector, /pageLoadMs/);
});


test("notification auth listener tolerates the anonymous startup state before Supabase initializes", () => {
  assert.match(notifications, /typeof sb !== "undefined" && sb\?\.auth\?\.onAuthStateChange/);
  assert.doesNotMatch(notifications, /typeof sb !== "undefined" && sb\.auth\?\.onAuthStateChange/);
  assert.doesNotThrow(() => new Script(notifications));
});


test("inspector offers in-app live admin verification using the current authenticated session", () => {
  assert.match(inspector, /window\.baranSupabaseClient \|\| window\.sb/);
  assert.match(inspector, /client\.auth\.getSession\(\)/);
  assert.match(inspector, /\.from\("admin_users"\)/);
  assert.match(inspector, /\.eq\("user_id", user\.id\)/);
  assert.match(inspector, /roleError\.code/);
  assert.match(inspector, /الحساب الحالي غير موجود في جدول admin_users/);

  assert.match(inspector, /in-app-authenticated-read-only/);
  assert.match(inspector, /اختبار حي لكل لوحات الإدارة بحسابي الحالي/);
  assert.match(inspector, /لم تُضغط أزرار إجراءات أو شراء أو اعتماد أو تعديل/);
  assert.match(inspector, /قراءة سجل الحساب الحالي فقط من admin_users/);
  assert.doesNotMatch(inspector, /signInWithPassword|password\s*:/);
});


test("admin button audit is scoped to the visible active panel and never labels unobservable handlers as unbound", () => {
  assert.ok(inspector.includes("function auditAdminButtons("));
  assert.ok(inspector.includes('document.querySelector("#admin .admin-subpanel:not(.hidden):not([hidden])")'));
  assert.ok(inspector.includes('activePanel.querySelectorAll("button, [role=button]")].filter(isVisible)'));
  assert.ok(inspector.includes('const wiringStatus = directWiringEvidence ? "inline-handler-observed" : "not-observable-from-dom"'));
  assert.ok(inspector.includes('wiringEvidence: directWiringEvidence ? "inline-handler" : "listener-not-enumerable"'));
  assert.ok(inspector.includes("addEventListener/delegated handlers"));
  assert.ok(inspector.includes("wiringUnverified"));
  assert.ok(inspector.includes("wiringUnverified"));
  assert.ok(inspector.includes("directWiringEvidence"));
  assert.ok(inspector.includes("safeToExercise: safeOptIn"));
  assert.ok(inspector.includes("function exerciseSafeAdminTabs"));
  assert.ok(inspector.includes("options.exerciseSafe === true"));
  assert.ok(inspector.includes("targetTab.node.click()"));
  assert.ok(inspector.includes("selected.node.click()"));
  assert.ok(inspector.includes("safeInteractionsPassed"));
  assert.ok(inspector.includes("buttonAudits.push({ id, ...auditAdminButtons(panel, { exerciseSafe: true }) })"));
  assert.ok(command.includes('button.dataset.baranInspectorSafeClick="tab-navigation-v1"'));
  assert.ok(command.includes('button.addEventListener("click",()=>activate(item.id))'));
  assert.ok(command.includes("group.hidden=!active"));
  assert.ok(command.includes('tab.setAttribute("aria-selected",String(active))'));
  assert.ok(inspector.includes("sensitiveSkipped"));
  assert.ok(inspector.includes("skipReason"));
  assert.ok(inspector.includes("targetTab.node.click()"));
  assert.doesNotMatch(inspector, /noWiringEvidence/);
  assert.doesNotMatch(inspector, /label: labelForClassification/);
  assert.equal(/(?:node|control|input)\.value\b/.test(inspector), false);
});


test("visual audit detects measurable layout clipping, overflow, and mobile tap-target risks", () => {
  assert.match(inspector, /function auditVisualLayout\(\)/);
  assert.match(inspector, /const clippingParents = new Map\(\)/);
  assert.match(inspector, /clipped-descendant/);
  assert.match(inspector, /brokenAriaReferences/);
  assert.match(inspector, /aria-controls.*aria-labelledby.*aria-describedby/);
  assert.match(inspector, /overflowContainers/);
  assert.match(inspector, /clippedElements/);
  assert.match(inspector, /zeroSizeInteractive/);
  assert.match(inspector, /smallTapTargets/);
  assert.match(inspector, /brokenImages/);
  assert.match(inspector, /const visualAudit = auditVisualLayout\(\)/);
  assert.match(inspector, /visualAudits\.push\(\{ id, \.\.\.auditVisualLayout\(\) \}\)/);
  assert.match(inspector, /panelsChecked: visualAudits\.length/);
  assert.match(inspector, /perPanel: visualAudits/);
  assert.match(inspector, /عناصر يُحتمل قصّها بصرياً/);
  assert.match(inspector, /أهداف لمس أصغر من 44px/);
  assert.match(inspector, /مراجع ARIA تشير إلى عناصر غير موجودة/);
  assert.match(inspector, /لا يمكن تعدادها بأمان من DOM/);
  assert.match(inspector, /فحص بصري/);
});

test("live inspector always divides reports into exactly three copyable sections", () => {
  assert.match(inspector, /function setReport\(value\)/);
  assert.match(inspector, /for \(let part = 1; part <= 2; part\+\+\)/);
  assert.match(inspector, /chunks\.push\(fullText\.slice\(0, boundaries\[0\]\)\)/);
  assert.match(inspector, /chunks\.push\(fullText\.slice\(boundaries\[0\], boundaries\[1\]\)\)/);
  assert.match(inspector, /chunks\.push\(fullText\.slice\(boundaries\[1\]\)\)/);
  assert.match(inspector, /نسخ القسم الأول/);
  assert.match(inspector, /نسخ القسم /);
  assert.match(inspector, /قسّمنا التقرير إلى 3 أقسام فقط/);
  assert.match(inspector, /copyTextPart\(chunk, index \+ 1, chunks\.length, button\)/);
  assert.match(inspector, /navigator\.clipboard\.writeText\(value\)/);
  assert.match(inspector, /report\.value = value;[\s\S]{0,100}report\.select\(\)/);
  assert.match(inspector, /intro\.append\(actions, copyPartsHint, copyParts, status\)/);
  assert.match(inspector, /chunks\.slice\(1\)\.forEach/);
  assert.doesNotMatch(inspector, /const maxChars = 2200/);
  assert.doesNotMatch(inspector, /navigator\.clipboard\.writeText\(report\.value\)/);
});


test("visual audit excludes controls hidden inside collapsed details and hidden ancestors", () => {
  assert.match(inspector, /for \(let current = node; current && current\.nodeType === 1; current = current\.parentElement\)/);
  assert.match(inspector, /current\.tagName === "DETAILS" && !current\.open/);
  assert.match(inspector, /current\.hidden/);
  assert.match(inspector, /style\.visibility === "collapse"/);
});

test("visual audit treats a large wrapping checkbox label as the effective tap target", () => {
  assert.match(inspector, /node\.tagName === "INPUT" && \/\^\(checkbox\|radio\)\$\/i\.test\(node\.type\)/);
  assert.match(inspector, /node\.labels \? \[\.\.\.node\.labels\] : \[\]/);
  assert.match(inspector, /labelRect\.width >= 44 && labelRect\.height >= 44/);
});

test("clipping findings identify the ancestor responsible instead of reporting only descendant tags", () => {
  assert.match(inspector, /let clippingParent = null/);
  assert.match(inspector, /clippingParent = parent/);
  assert.match(inspector, /clippingParentTag: clippingParent\?\.tagName\.toLowerCase\(\) \|\| null/);
  assert.match(inspector, /clippingParentId: clippingParent\?\.id \|\| null/);
  assert.match(inspector, /clippingParentClasses: clippingParent \? \[\.\.\.clippingParent\.classList\]\.slice\(0, 8\) : \[\]/);
});


test("mobile DOM smoke test measures checkbox labels and ignores collapsed details", () => {
  assert.match(mobileDom, /current\.tagName === "DETAILS" && !current\.open/);
  assert.match(mobileDom, /const tapTargetFor = node =>/);
  assert.match(mobileDom, /rect\.width >= 44 && rect\.height >= 44/);
  assert.match(mobileDom, /const target = tapTargetFor\(node\)/);
});
