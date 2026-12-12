#!/usr/bin/env node
/**
 * Cross-reference current live catalog object names against archived production
 * migrations. This is a lead generator, NOT proof of creation/provenance.
 * It never connects to PostgreSQL or executes SQL.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? path.resolve(process.argv[i + 1]) : fallback;
}
const snapshotPath = arg('--snapshot', path.join(root, 'docs/engineering/evidence/core-schema-live-catalog-snapshot.json'));
const archivePath = arg('--archive', path.join(root, 'supabase/migration-recovery/production-ledger'));
const outputPath = arg('--out', path.join(root, 'docs/engineering/core-schema-object-name-provenance.json'));
if (!fs.existsSync(snapshotPath) || !fs.existsSync(archivePath)) {
  console.error('Missing snapshot or production ledger archive');
  process.exit(2);
}
const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
const files = fs.readdirSync(archivePath).filter(x => /^\d+_.*\.sql$/.test(x)).sort();
const sqlFiles = files.map(file => ({
  file,
  version: file.match(/^(\d+)_/)?.[1] ?? '',
  sql: fs.readFileSync(path.join(archivePath, file), 'utf8')
}));
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function occurrences(sql, name) {
  const re = new RegExp('(?<![A-Za-z0-9_$])' + escapeRe(name) + '(?![A-Za-z0-9_$])', 'ig');
  const out = [];
  let m;
  while ((m = re.exec(sql)) !== null) {
    const start = Math.max(0, m.index - 90);
    const end = Math.min(sql.length, m.index + name.length + 130);
    out.push({
      line: sql.slice(0, m.index).split('\n').length,
      snippet: sql.slice(start, end).replace(/\s+/g, ' ').trim()
    });
  }
  return out;
}
const objects = [];
function add(category, table, name, definitionHint = '') {
  if (typeof name !== 'string' || !name) return;
  const matches = [];
  for (const file of sqlFiles) {
    const hits = occurrences(file.sql, name);
    if (hits.length) matches.push({
      version: file.version,
      file: file.file,
      occurrences: hits.length,
      examples: hits.slice(0, 3)
    });
  }
  objects.push({
    category, table, name, definition_hint: definitionHint,
    match_count: matches.reduce((n, x) => n + x.occurrences, 0),
    migration_matches: matches
  });
}
for (const t of snapshot.tables ?? []) {
  const tableName = t.table ?? t.name ?? '';
  for (const c of t.columns ?? []) {
    add('column', tableName, c.name,
      (c.type ?? '') + (c.not_null ? ' NOT NULL' : '') + (c.default ? ' DEFAULT ' + c.default : ''));
  }
  for (const c of t.constraints ?? []) add('constraint', tableName, c.name, c.definition ?? '');
  for (const index of t.indexes ?? []) {
    if (typeof index === 'string') {
      const m = index.match(/\bINDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?("?[^"\s]+"?)/i);
      if (m) add('index', tableName, m[1].replaceAll('"', ''), index);
    } else if (index && typeof index === 'object') {
      add('index', tableName, index.name, index.definition ?? '');
    }
  }
  for (const p of t.policies ?? []) add('policy', tableName, p.name, p.command ?? '');
  for (const trigger of t.triggers ?? []) {
    if (typeof trigger === 'string') {
      const m = trigger.match(/CREATE\s+TRIGGER\s+("?[^"\s]+"?)/i);
      if (m) add('trigger', tableName, m[1].replaceAll('"', ''), trigger);
    } else if (trigger && typeof trigger === 'object') {
      add('trigger', tableName, trigger.name, trigger.definition ?? '');
    }
  }
}
const routines = snapshot.functions ?? snapshot.routines_and_dependencies?.trigger_functions ?? [];
for (const fn of routines) {
  add('function', fn.schema ?? 'public', fn.name ?? fn.proname,
    (fn.arguments ?? fn.args ?? '') + ' RETURNS ' + (fn.returns ?? ''));
}
const sequences = snapshot.sequences ?? snapshot.routines_and_dependencies?.sequences ?? [];
for (const seq of sequences) {
  add('sequence', seq.schema ?? 'public', seq.name, seq.owner_table ?? 'ownership unresolved');
}
const summary = {
  generated_at: new Date().toISOString(),
  snapshot_captured_at: snapshot.captured_at,
  migration_files_scanned: files.length,
  objects_scanned: objects.length,
  objects_with_name_matches: objects.filter(x => x.match_count > 0).length,
  objects_without_name_matches: objects.filter(x => x.match_count === 0).length,
  by_category: {},
  objects,
  interpretation: 'Exact-name matches are search leads only. A match can be a create, alter, drop, reference, comment, or function-body mention. No match does not prove pre-ledger origin. Read the full SQL statement and dependencies before assigning provenance.',
  safety: 'Local read-only file scan. No database connection, SQL execution, migration repair, restore, DDL, or DML. Never use this report as a bootstrap schema.'
};
for (const category of [...new Set(objects.map(x => x.category))]) {
  const rows = objects.filter(x => x.category === category);
  summary.by_category[category] = {
    total: rows.length,
    matched: rows.filter(x => x.match_count > 0).length,
    unmatched: rows.filter(x => x.match_count === 0).length
  };
}
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2) + '\n');
console.log('Scanned ' + objects.length + ' live object names across ' + files.length +
  ' migrations: ' + summary.objects_with_name_matches + ' matched, ' +
  summary.objects_without_name_matches + ' unmatched.');
console.log('Wrote ' + path.relative(root, outputPath));
