#!/usr/bin/env node
/**
 * Second-pass evidence scanner for the nine core tables.
 * Unlike the literal-DDL indexer, this intentionally inspects SQL inside
 * dollar-quoted function bodies and string literals to surface dynamic DDL,
 * renames, LIKE/INHERITS and helper-based creation clues.
 *
 * It is evidence discovery only: it never connects to PostgreSQL or executes SQL.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const archive = path.join(root, 'supabase/migration-recovery/production-ledger');
const outputIndex = process.argv.indexOf('--out');
const output = outputIndex >= 0
  ? path.resolve(process.argv[outputIndex + 1])
  : path.join(root, 'docs/engineering/pre-ledger-deep-evidence.json');

const targets = [
  'orders', 'profiles', 'wallets', 'wallet_transactions', 'deposit_requests',
  'suppliers', 'supplier_products', 'order_fulfillment', 'order_status_events'
];

if (!fs.existsSync(archive)) {
  console.error(`Missing archived ledger directory: ${archive}`);
  process.exit(2);
}

const files = fs.readdirSync(archive).filter(name => /^\d+_.*\.sql$/.test(name)).sort();
const evidence = new Map(targets.map(table => [table, []]));
const patterns = [
  ['literal_create_or_like', /\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:only\s+)?(?:public\s*\.\s*)?["']?TARGET["']?(?=\s|\(|;|$)|\bcreate\s+(?:unlogged\s+)?table\b[^;]{0,300}\blike\s+(?:public\s*\.\s*)?["']?TARGET["']?/ig],
  ['create_inherits_from', /\\bcreate\\s+(?:unlogged\\s+)?table\\b[^;]{0,500}\\binherits\\s*\\(\\s*(?:public\\s*\\.\\s*)?[\"']?TARGET[\"']?/ig],
  ['rename_source', /\balter\s+table\s+(?:only\s+)?(?:public\s*\.\s*)?["']?TARGET["']?[^;]{0,300}\brename\s+to\b/ig],
  ['rename_destination', /\balter\s+table\b[^;]{0,300}\brename\s+to\s+(?:public\s*\.\s*)?["']?TARGET["']?/ig],
  ['dynamic_sql_context', /\b(?:execute|format)\b[^;]{0,500}TARGET/ig],
  ['function_or_trigger_context', /\b(?:create\s+(?:or\s+replace\s+)?function|create\s+(?:or\s+replace\s+)?trigger|create\s+event\s+trigger)\b[^;]{0,1200}TARGET/ig],
  ['table_dependency_context', /\b(?:references|insert\s+into|update|delete\s+from|truncate\s+table)\s+(?:only\s+)?(?:public\s*\.\s*)?["']?TARGET["']?/ig],
  ['general_reference', /\bTARGET\b/ig]
];

function lineAt(source, offset) {
  return source.slice(0, offset).split('\n').length;
}

for (const file of files) {
  const sql = fs.readFileSync(path.join(archive, file), 'utf8');
  const version = file.match(/^(\d+)_/)?.[1] ?? '';
  const name = file.replace(/^\d+_/, '').replace(/\.sql$/, '');
  for (const table of targets) {
    for (const [kind, template] of patterns) {
      const regex = new RegExp(template.source.replaceAll('TARGET', table), template.flags);
      let match;
      while ((match = regex.exec(sql)) !== null) {
        const start = Math.max(0, match.index - 100);
        const end = Math.min(sql.length, match.index + match[0].length + 180);
        const snippet = sql.slice(start, end).replace(/\s+/g, ' ').trim();
        const key = `${file}:${kind}:${match.index}`;
        if (!evidence.get(table).some(item => item.key === key)) {
          evidence.get(table).push({
            key, kind, version, migration: name, file,
            line: lineAt(sql, match.index), snippet
          });
        }
        if (match[0].length === 0) regex.lastIndex++;
      }
    }
  }
}

const tables = targets.map(table => {
  const hits = evidence.get(table).sort((a,b) =>
    a.version.localeCompare(b.version) || a.line - b.line || a.kind.localeCompare(b.kind));
  const strong = hits.filter(hit =>
    ['literal_create_or_like', 'create_inherits_from', 'rename_destination', 'rename_source'].includes(hit.kind));
  const dynamic = hits.filter(hit =>
    ['dynamic_sql_context', 'function_or_trigger_context'].includes(hit.kind));
  return {
    table,
    evidence_count: hits.length,
    direct_ddl_or_rename_hits: strong.length,
    dynamic_or_helper_hits: dynamic.length,
    evidence: hits
  };
});

const result = {
  generated_at: new Date().toISOString(),
  archive_directory: 'supabase/migration-recovery/production-ledger',
  migration_files_scanned: files.length,
  targets_scanned: targets.length,
  total_evidence_hits: tables.reduce((sum, row) => sum + row.evidence_count, 0),
  tables,
  interpretation: 'This second-pass scanner deliberately searches inside strings and function bodies. A hit is a lead, not proof of object creation. Inspect the complete migration and dependency chain. No hit does not exclude dashboard/manual DDL, restore, external automation, differently named helpers, or artifacts outside this archive.',
  safety: 'Read-only local file scan. No database connection, SQL execution, migration repair, restore, DDL, or DML. Never use this report as a bootstrap schema.'
};
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(`Deep-scanned ${files.length} migrations for ${targets.length} core tables; found ${result.total_evidence_hits} evidence hits.`);
for (const row of tables) console.log(`${row.table}: ${row.evidence_count} hits (${row.direct_ddl_or_rename_hits} DDL/rename, ${row.dynamic_or_helper_hits} dynamic/helper)`);
console.log(`Wrote ${path.relative(root, output)}`);
