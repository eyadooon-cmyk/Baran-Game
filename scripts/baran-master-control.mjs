#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const failures = [];
const warnings = [];
const checks = [];

function check(id, ok, message, details = {}) {
  checks.push({ id, status: ok ? "pass" : "fail", message, ...details });
  if (!ok) failures.push({ id, message, ...details });
}
function warn(id, message, details = {}) {
  checks.push({ id, status: "warn", message, ...details });
  warnings.push({ id, message, ...details });
}
function filesByExt(exts) {
  const out = [];
  const walk = dir => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if ([".git","node_modules",".wrangler","dist","coverage"].includes(ent.name)) continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (exts.includes(path.extname(ent.name))) out.push(p);
    }
  };
  walk(root);
  return out;
}
function rel(p) { return path.relative(root, p).replaceAll(path.sep, "/"); }

let gitSha = "";
try { gitSha = execFileSync("git", ["rev-parse","HEAD"], {encoding:"utf8"}).trim(); } catch {}
check("git-sha", /^[0-9a-f]{40}$/.test(gitSha), "Repository commit identity is available", { gitSha });

const workflows = filesByExt([".yml",".yaml"]).filter(p => rel(p).startsWith(".github/workflows/"));
const workflowNames = new Map();
for (const p of workflows) {
  const text = fs.readFileSync(p, "utf8");
  const name = text.match(/^name:\s*(.+)$/m)?.[1]?.trim();
  if (!name) check("workflow-name", false, "Workflow has no top-level name", { file: rel(p) });
  else if (workflowNames.has(name)) check("workflow-name-unique", false, "Duplicate workflow name", { file: rel(p), duplicateOf: workflowNames.get(name), name });
  else workflowNames.set(name, rel(p));

  const jobs = [...text.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map(m => m[1]);
  if (/^on:\s*$/m.test(text) && !/permissions:\s*$/m.test(text)) {
    warn("workflow-permissions", "Workflow has no explicit permissions block; review least privilege.", { file: rel(p) });
  }
  for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
    if (!/@v[0-9]+(?:\.[0-9]+)?(?:\.[0-9]+)?$/.test(m[1])) {
      warn("workflow-action-pin", "Action is not pinned to a version tag; review before security-sensitive use.", { file: rel(p), uses: m[1] });
    }
  }
  check("workflow-has-jobs", jobs.length > 0, "Workflow contains at least one job", { file: rel(p) });
}

const html = filesByExt([".html"]);
for (const p of html) {
  const text = fs.readFileSync(p, "utf8");
  const ids = new Map();
  for (const m of text.matchAll(/\\bid=["']([^"']+)["']/gi)) {
    const id = m[1];
    if (!ids.has(id)) ids.set(id, 0);
    ids.set(id, ids.get(id) + 1);
  }
  for (const [id, count] of ids) {
    if (count > 1) check("duplicate-html-id", false, "Duplicate HTML id inside one document can break selectors and automation.", { id, file: rel(p), count });
  }
}
if (!failures.some(x => x.id === "duplicate-html-id")) {
  check("html-ids", true, "No duplicate HTML ids detected inside individual HTML documents.");
}

const tracked = (() => {
  try { return execFileSync("git", ["ls-files"], {encoding:"utf8"}).trim().split("\n").filter(Boolean); }
  catch { return []; }
})();
const trackedSensitive = tracked.filter(p => /(^|\/)(\.env|.*\.pem|.*\.key|.*credentials.*)$/i.test(p));
check("tracked-secrets", trackedSensitive.length === 0, "No obvious secret-bearing files are tracked.", { files: trackedSensitive });

const huge = tracked.map(p => {
  try { return { path:p, bytes:fs.statSync(path.join(root,p)).size }; } catch { return null; }
}).filter(Boolean).filter(x => x.bytes > 1024 * 1024).sort((a,b)=>b.bytes-a.bytes);
if (huge.length) warn("large-files", "Large tracked files are retained as engineering debt unless explicitly justified.", { files: huge.slice(0,20) });

const workflowText = workflows.map(p => fs.readFileSync(p,"utf8")).join("\n");
for (const m of workflowText.matchAll(/workflows:\s*\[([^\]]+)\]/g)) {
  for (const n of m[1].matchAll(/["']([^"']+)["']/g)) {
    if (!workflowNames.has(n[1])) check("workflow-reference", false, "workflow_run references a workflow name that does not exist.", { referenced:n[1] });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  gitSha,
  summary: { checks: checks.length, failures: failures.length, warnings: warnings.length },
  failures,
  warnings,
  checks
};
fs.mkdirSync(path.join(root,"artifacts"), {recursive:true});
fs.writeFileSync(path.join(root,"artifacts/baran-master-control.json"), JSON.stringify(report,null,2)+"\n");

console.log(JSON.stringify(report.summary));
for (const f of failures) console.error("FAIL", f.id, f.message, JSON.stringify(f));
for (const w of warnings) console.warn("WARN", w.id, w.message, JSON.stringify(w));
if (failures.length) process.exit(1);
