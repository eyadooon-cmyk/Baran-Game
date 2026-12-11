#!/usr/bin/env node
/**
 * Parse every GitHub Actions workflow with YAML 1.2 and reject syntax errors,
 * duplicate keys, or missing workflow/job declarations.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";

const dir = join(process.cwd(), ".github", "workflows");
const files = (await readdir(dir)).filter(name => /\.ya?ml$/i.test(name)).sort();
if (!files.length) {
  console.error("::error::No GitHub Actions workflow YAML files were found.");
  process.exit(1);
}
let failures = 0;
for (const name of files) {
  const path = join(dir, name);
  const source = await readFile(path, "utf8");
  const document = YAML.parseDocument(source, { uniqueKeys: true, prettyErrors: true });
  if (document.errors.length) {
    failures++;
    for (const error of document.errors) {
      console.error("::error file=" + path + "::" + error.message.replaceAll("\n", " "));
    }
    continue;
  }
  const workflow = document.toJS();
  if (!workflow || typeof workflow !== "object" || !Object.hasOwn(workflow, "on") || !workflow.jobs || typeof workflow.jobs !== "object") {
    failures++;
    console.error("::error file=" + path + "::Workflow must declare top-level on and jobs mappings.");
    continue;
  }
  console.log("Validated " + path + " (" + Object.keys(workflow.jobs).length + " jobs).");
}
if (failures) {
  console.error("Workflow YAML validation failed for " + failures + " file(s).");
  process.exit(1);
}
console.log("Validated " + files.length + " GitHub Actions workflow YAML files.");
