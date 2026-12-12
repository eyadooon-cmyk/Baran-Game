#!/usr/bin/env node
/**
 * Cross-reference current live catalog objects against archived production
 * migrations using table-scoped, category-specific DDL patterns.
 *
 * Results are explicit DDL evidence leads, not proof of original creation.
 * The scan is local/read-only and never connects to PostgreSQL or executes SQL.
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
function q(name) { return '(?:"' + name.replaceAll('"', '""') + '"|' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')'; }
function tableRef(table) { return '(?:(?:"?public"?\\s*\\.\\s*)?)' + q(table); }
function lineAt(sql, index) { return sql.slice(0, index).split('\\n').length; }
function snippetAt(sql, index, length) {
  return sql.slice(Math.max(0, index - 100), Math.min(sql.length, index + length + 150)).replace(/\\s+/g, ' ').trim();
}
function createTableBodies(sql, table) {
  const re = new RegExp('CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?' + tableRef(table) + '\\s*\\(', 'ig');
  const found = [];
  let m;
  while ((m = re.exec(sql))) {
    let i = re.lastIndex, depth = 1, quote = '';
    for (; i < sql.length && depth; i++) {
      const c = sql[i];
      if (quote) {
        if (c === quote && sql[i + 1] === quote) { i++; continue; }
        if (c === quote) quote = '';
        continue;
      }
      if (c === "'" || c === '"') { quote = c; continue; }
      if (c === '(') depth++;
      else if (c === ')') depth--;
    }
    if (!depth) found.push({ start: m.index, body: sql.slice(re.lastIndex, i - 1) });
    re.lastIndex = Math.max(re.lastIndex, i);
  }
  return found;
}
function ddlMatches(category, table, name, sql, schema = 'public') {
  const n = q(name), t = table ? tableRef(table) : '';
  const patterns = {
    column: [
      ...createTableBodies(sql, table).flatMap(x => {
        const re = new RegExp('(?:^|,)\\s*' + n + '\\s+(?=[A-Za-z"])', 'ig');
        return [...x.body.matchAll(re)].map(m => ({ index: x.start + m.index, length: m[0].length }));
      }),
      ...[...sql.matchAll(new RegExp('ALTER\\s+TABLE\\s+(?:ONLY\\s+)?' + t + '[\\s\\S]*?;', 'ig'))].flatMap(m => {
        const stmt = m[0];
        const re = new RegExp('(?:ADD\\s+(?:COLUMN\\s+)?|ALTER\\s+COLUMN\\s+|DROP\\s+COLUMN\\s+(?:IF\\s+EXISTS\\s+)?|RENAME\\s+COLUMN\\s+)' + n + '(?=\\s|,|;)', 'ig');
        return [...stmt.matchAll(re)].map(x => ({ index: m.index + x.index, length: x[0].length }));
      })
    ],
    constraint: [
      ...createTableBodies(sql, table).flatMap(x => [...x.body.matchAll(new RegExp('\\bCONSTRAINT\\s+' + n + '\\b', 'ig'))].map(m => ({ index: x.start + m.index, length: m[0].length }))),
      ...[...sql.matchAll(new RegExp('ALTER\\s+TABLE\\s+(?:ONLY\\s+)?' + t + '[\\s\\S]*?;', 'ig'))].flatMap(m => [...m[0].matchAll(new RegExp('ADD\\s+CONSTRAINT\\s+' + n + '\\b', 'ig'))].map(x => ({ index: m.index + x.index, length: x[0].length })))
    ],
    index: [...sql.matchAll(new RegExp('CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?' + n + '\\b[\\s\\S]*?\\bON\\s+' + t + '\\b', 'ig'))].map(m => ({ index: m.index, length: m[0].length })),
    policy: [...sql.matchAll(new RegExp('CREATE\\s+POLICY\\s+' + n + '\\s+ON\\s+' + t + '\\b', 'ig'))].map(m => ({ index: m.index, length: m[0].length })),
    trigger: [...sql.matchAll(new RegExp('CREATE\\s+(?:CONSTRAINT\\s+)?TRIGGER\\s+' + n + '[\\s\\S]*?\\bON\\s+' + t + '\\b', 'ig'))].map(m => ({ index: m.index, length: m[0].length })),
    function: [...sql.matchAll(new RegExp('CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:(?:"?' + schema + '"?)\\s*\\.\\s*)?' + n + '\\s*\\(', 'ig'))].map(m => ({ index: m.index, length: m[0].length })),
    sequence: [...sql.matchAll(new RegExp('CREATE\\s+(?:TEMPORARY\\s+|TEMP\\s+)?SEQUENCE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:(?:"?' + schema + '"?)\\s*\\.\\s*)?' + n + '\\b', 'ig'))].map(m => ({ index: m.index, length: m[0].length }))
  };
  return (patterns[category] ?? []).map(x => ({
    line: lineAt(sql, x.index),
    snippet: snippetAt(sql, x.index, x.length)
  }));
}
const objects = [];
function add(category, table, name, definitionHint = '', schema = 'public') {
  if (typeof name !== 'string' || !name) return;
  const matches = [];
  for (const file of sqlFiles) {
    const hits = ddlMatches(category, table, name, file.sql, schema);
    if (hits.length) matches.push({ version: file.version, file: file.file, occurrences: hits.length, examples: hits.slice(0, 3) });
  }
  objects.push({
    category, table, name, definition_hint: definitionHint,
    explicit_ddl_match_count: matches.reduce((n, x) => n + x.occurrences, 0),
    migration_matches: matches
  });
}
for (const t of snapshot.tables ?? []) {
  const tableName = t.table ?? t.name ?? '';
  for (const c of t.columns ?? []) add('column', tableName, c.name, (c.type ?? '') + (c.not_null ? ' NOT NULL' : '') + (c.default ? ' DEFAULT ' + c.default : ''));
  for (const c of t.constraints ?? []) add('constraint', tableName, c.name, c.definition ?? '');
  for (const index of t.indexes ?? []) {
    if (typeof index === 'string') {
      const m = index.match(/\\bINDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?("?[^"\\s]+"?)/i);
      if (m) add('index', tableName, m[1].replaceAll('"', ''), index);
    } else if (index && typeof index === 'object') add('index', tableName, index.name, index.definition ?? '');
  }
  for (const p of t.policies ?? []) add('policy', tableName, p.name, p.command ?? '');
  for (const trigger of t.triggers ?? []) {
    if (typeof trigger === 'string') {
      const m = trigger.match(/CREATE\\s+TRIGGER\\s+("?[^"\\s]+"?)/i);
      if (m) add('trigger', tableName, m[1].replaceAll('"', ''), trigger);
    } else if (trigger && typeof trigger === 'object') add('trigger', tableName, trigger.name, trigger.definition ?? '');
  }
}
const routines = snapshot.functions ?? snapshot.routines_and_dependencies?.trigger_functions ?? [];
for (const fn of routines) add('function', fn.schema ?? 'public', fn.name ?? fn.proname, (fn.arguments ?? fn.args ?? '') + ' RETURNS ' + (fn.returns ?? ''), fn.schema ?? 'public');
const sequences = snapshot.sequences ?? snapshot.routines_and_dependencies?.sequences ?? [];
for (const seq of sequences) add('sequence', seq.schema ?? 'public', seq.name, seq.owner_table ?? 'ownership unresolved', seq.schema ?? 'public');
const summary = {
  generated_at: new Date().toISOString(),
  snapshot_captured_at: snapshot.captured_at,
  migration_files_scanned: files.length,
  objects_scanned: objects.length,
  objects_with_explicit_ddl_matches: objects.filter(x => x.explicit_ddl_match_count > 0).length,
  objects_without_explicit_ddl_matches: objects.filter(x => x.explicit_ddl_match_count === 0).length,
  by_category: {},
  objects,
  interpretation: 'Only category-specific DDL patterns scoped to the relevant table/schema are counted. These are explicit DDL evidence leads, not proof of original creation or current surviving definition. Dynamic SQL, renamed objects, implicit system-generated constraints/indexes, and nonstandard DDL may be missed. Read the full SQL statement and dependencies before assigning provenance.',
  safety: 'Local read-only file scan. No database connection, SQL execution, migration repair, restore, DDL, or DML. Never use this report as a bootstrap schema.'
};
for (const category of [...new Set(objects.map(x => x.category))]) {
  const rows = objects.filter(x => x.category === category);
  summary.by_category[category] = {
    total: rows.length,
    matched: rows.filter(x => x.explicit_ddl_match_count > 0).length,
    unmatched: rows.filter(x => x.explicit_ddl_match_count === 0).length
  };
}
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2) + '\n');
console.log('Scanned ' + objects.length + ' live object names across ' + files.length +
  ' migrations: ' + summary.objects_with_explicit_ddl_matches + ' explicit DDL leads, ' +
  summary.objects_without_explicit_ddl_matches + ' without explicit DDL matches.');
console.log('Wrote ' + path.relative(root, outputPath));
