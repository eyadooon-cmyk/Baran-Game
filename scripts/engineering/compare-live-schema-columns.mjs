#!/usr/bin/env node
/**
 * Compare a sanitized live schema inventory with archived production migrations.
 * This is a static evidence scanner only; it never connects to or executes SQL.
 *
 * Usage:
 * node scripts/engineering/compare-live-schema-columns.mjs \
 *   --inventory /path/to/baran-production-schema-inventory.json \
 *   --migrations supabase/migration-recovery/production-ledger \
 *   --out /tmp/live-column-provenance.json
 */
import fs from 'node:fs';
import path from 'node:path';

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}
const inventoryPath = path.resolve(arg('--inventory', 'baran-production-schema-inventory.json'));
const migrationsDir = path.resolve(arg('--migrations', 'supabase/migration-recovery/production-ledger'));
const outputPath = path.resolve(arg('--out', 'docs/engineering/live-column-provenance.json'));

if (!fs.existsSync(inventoryPath) || !fs.existsSync(migrationsDir)) {
  console.error('Missing inventory or archived migration directory. Supply --inventory and --migrations.');
  process.exit(2);
}
const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
if (!Array.isArray(inventory.tables)) throw new Error('Inventory must contain a tables array.');

function maskNonCode(sql) {
  const chars = [...sql];
  const blank = (start, end) => {
    for (let i = start; i < end; i++) if (chars[i] !== '\\n' && chars[i] !== '\\r') chars[i] = ' ';
  };
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\\n', i);
      const stop = end < 0 ? sql.length : end;
      blank(i, stop); i = stop; continue;
    }
    if (sql.startsWith('/*', i)) {
      let depth = 1, j = i + 2;
      while (j < sql.length && depth) {
        if (sql.startsWith('/*', j)) { depth++; j += 2; }
        else if (sql.startsWith('*/', j)) { depth--; j += 2; }
        else j++;
      }
      blank(i, j); i = j; continue;
    }
    if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") { j += 2; continue; }
        if (sql[j] === "'") { j++; break; }
        if (sql[j] === '\\\\' && /[eE]/.test(sql[i - 1] || '') && j + 1 < sql.length) j += 2;
        else j++;
      }
      blank(i, j); i = j; continue;
    }
    if (sql[i] === '$') {
      const tag = sql.slice(i).match(/^\\$(?:[a-zA-Z_][\\w]*)?\\$/)?.[0];
      if (tag) {
        const close = sql.indexOf(tag, i + tag.length);
        const end = close < 0 ? sql.length : close + tag.length;
        blank(i, end); i = end; continue;
      }
    }
    i++;
  }
  return chars.join('');
}

function unquote(identifier) {
  return identifier?.replace(/^"|"$/g, '') ?? '';
}
function splitTopLevel(source) {
  const parts = [];
  let start = 0, depth = 0, quoted = false;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '"' && source[i + 1] === '"' && quoted) { i++; continue; }
    if (source[i] === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (source[i] === '(') depth++;
    else if (source[i] === ')') depth--;
    else if (source[i] === ',' && depth === 0) {
      parts.push(source.slice(start, i).trim()); start = i + 1;
    }
  }
  if (source.slice(start).trim()) parts.push(source.slice(start).trim());
  return parts;
}
function createTableColumnEvidence(sql, targetSchema, targetTable) {
  const evidence = new Set();
  const pattern = /\\bCREATE\\s+(?:UNLOGGED\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:(?:"?([a-zA-Z_][\\w$]*)"?)[.]\\s*)?"?([a-zA-Z_][\\w$]*)"?\\s*\\(/ig;
  for (const match of sql.matchAll(pattern)) {
    const schema = match[1] || 'public';
    const table = match[2];
    if (schema.toLowerCase() !== targetSchema.toLowerCase() || table.toLowerCase() !== targetTable.toLowerCase()) continue;
    const open = match.index + match[0].lastIndexOf('(');
    let depth = 1, quoted = false, end = open + 1;
    for (; end < sql.length && depth > 0; end++) {
      const ch = sql[end];
      if (ch === '"' && sql[end + 1] === '"' && quoted) { end++; continue; }
      if (ch === '"') { quoted = !quoted; continue; }
      if (quoted) continue;
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    if (depth !== 0) continue;
    for (const item of splitTopLevel(sql.slice(open + 1, end - 1))) {
      const first = item.match(/^\\s*(?:"((?:""|[^"])*)"|([a-zA-Z_][\\w$]*))\\s+/);
      if (!first) continue;
      const name = (first[1] ?? first[2]).replaceAll('""', '"');
      if (!/^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)$/i.test(name)) evidence.add(name);
    }
  }
  return evidence;
}
function alterColumnEvidence(sql, schema, table) {
  const found = new Set();
  const pattern = /\\bALTER\\s+TABLE\\s+(?:ONLY\\s+)?(?:(?:"?([a-zA-Z_][\\w$]*)"?)[.]\\s*)?"?([a-zA-Z_][\\w$]*)"?\\s+ADD\\s+(?:COLUMN\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:"((?:""|[^"])*)"|([a-zA-Z_][\\w$]*))/ig;
  for (const match of sql.matchAll(pattern)) {
    const actualSchema = match[1] || 'public';
    if (actualSchema.toLowerCase() !== schema.toLowerCase() || match[2].toLowerCase() !== table.toLowerCase()) continue;
    found.add((match[3] ?? match[4]).replaceAll('""', '"'));
  }
  return found;
}

const files = fs.readdirSync(migrationsDir).filter(file => /^\\d+_.*\\.sql$/.test(file)).sort();
if (!files.length) throw new Error('No archived migration SQL files found.');
const evidence = new Map();
for (const table of inventory.tables) {
  const tableKey = `${table.schema}.${table.name}`;
  const created = new Set(), altered = new Set(), sourceFiles = new Map();
  for (const file of files) {
    const sql = maskNonCode(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    for (const column of createTableColumnEvidence(sql, table.schema, table.name)) {
      created.add(column);
      if (!sourceFiles.has(column)) sourceFiles.set(column, []);
      sourceFiles.get(column).push({kind:'create_table_column', file});
    }
    for (const column of alterColumnEvidence(sql, table.schema, table.name)) {
      altered.add(column);
      if (!sourceFiles.has(column)) sourceFiles.set(column, []);
      sourceFiles.get(column).push({kind:'alter_add_column', file});
    }
  }
  const columns = (table.columns ?? []).map(column => {
    const createMatch = created.has(column.name);
    const alterMatches = sourceFiles.get(column.name)?.filter(item => item.kind === 'alter_add_column') ?? [];
    const createMatches = sourceFiles.get(column.name)?.filter(item => item.kind === 'create_table_column') ?? [];
    return {
      name: column.name,
      type: column.type,
      nullable: column.nullable,
      has_default: column.has_default,
      generated: column.generated,
      classification: createMatch ? 'literal_create_table_column' :
        alterMatches.length ? 'literal_alter_add_column' : 'no_literal_column_ddl_found',
      migration_evidence: [...createMatches, ...alterMatches]
    };
  });
  const counts = {
    literal_create_table_column: columns.filter(c => c.classification === 'literal_create_table_column').length,
    literal_alter_add_column: columns.filter(c => c.classification === 'literal_alter_add_column').length,
    no_literal_column_ddl_found: columns.filter(c => c.classification === 'no_literal_column_ddl_found').length
  };
  evidence.set(tableKey, {schema:table.schema, table:table.name, live_column_count:columns.length, counts, columns});
}
const tables = [...evidence.values()].sort((a,b)=>`${a.schema}.${a.table}`.localeCompare(`${b.schema}.${b.table}`));
const result = {
  report_type:'live_column_migration_provenance',
  generated_at:new Date().toISOString(),
  inventory_source:path.basename(inventoryPath),
  migration_files_scanned:files.length,
  table_count:tables.length,
  summary:tables.reduce((acc,table)=>{
    for (const [key,value] of Object.entries(table.counts)) acc[key]=(acc[key]??0)+value;
    return acc;
  },{}),
  tables,
  limitation:'A literal match proves only that the archived SQL text contains a matching static CREATE TABLE column or ALTER TABLE ADD COLUMN statement. No match does not prove a pre-ledger origin; dynamic SQL, renames, helper routines, dashboard/manual DDL, restore, or external automation may explain the current column. This report does not reconstruct historical types/defaults/constraints and is not a bootstrap or migration generator.',
  safety:'Static local file analysis only. No database connection, SQL execution, migration repair, restore, DDL, or DML.'
};
fs.mkdirSync(path.dirname(outputPath),{recursive:true});
fs.writeFileSync(outputPath,JSON.stringify(result,null,2)+'\\n');
console.log(`Scanned ${files.length} migrations against ${tables.length} live tables and ${result.summary.literal_create_table_column+result.summary.literal_alter_add_column+result.summary.no_literal_column_ddl_found} live columns.`);
console.log(JSON.stringify(result.summary));
console.log(`Wrote ${path.relative(process.cwd(),outputPath)}`);
