#!/usr/bin/env node
import fs from 'node:fs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error('Usage: node build-schema-inventory.mjs <schema.sql> <report.json>');
  process.exit(2);
}
const sql = fs.readFileSync(inputPath, 'utf8');
if (!sql.trim()) throw new Error('Schema dump is empty.');

const tables = [];
const tablePattern = /CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:(?:"([^"]+)"|([\\w$]+))\\.)?(?:"([^"]+)"|([\\w$]+))\\s*\\(([\\s\\S]*?)\\n\\);/gi;
for (const match of sql.matchAll(tablePattern)) {
  const schema = match[1] || match[2] || 'public';
  const name = match[3] || match[4];
  const body = match[5];
  const columns = [];
  for (const line of body.split('\\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^(CONSTRAINT|PRIMARY\\s+KEY|UNIQUE|CHECK|FOREIGN\\s+KEY|EXCLUDE)\\b/i.test(trimmed)) continue;
    const column = trimmed.match(/^"((?:[^"]|"")+)"/) || trimmed.match(/^([A-Za-z_][\\w$]*)\\s+/);
    if (column) columns.push(column[1].replace(/""/g, '"'));
  }
  tables.push({ schema, name, columns: [...new Set(columns)] });
}
if (!tables.length) throw new Error('No CREATE TABLE definitions were recognized; refusing to emit an incomplete report.');

const count = (pattern) => [...sql.matchAll(pattern)].length;
const report = {
  report_type: 'sanitized_schema_inventory',
  limitation: 'Names and column identifiers only; excludes defaults, data, function bodies, secrets, grants, and full DDL. Not a restore script.',
  schemas: ['public', 'private'],
  table_count: tables.length,
  tables: tables.sort((a,b) => (a.schema + '.' + a.name).localeCompare(b.schema + '.' + b.name)),
  ddl_counts: {
    create_tables: count(/^CREATE\\s+TABLE\\b/gim),
    alter_tables: count(/^ALTER\\s+TABLE\\b/gim),
    create_indexes: count(/^CREATE\\s+(?:UNIQUE\\s+)?INDEX\\b/gim),
    create_functions: count(/^CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\b/gim),
    create_triggers: count(/^CREATE\\s+TRIGGER\\b/gim),
    create_policies: count(/^CREATE\\s+POLICY\\b/gim),
    create_sequences: count(/^CREATE\\s+SEQUENCE\\b/gim)
  }
};
fs.writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\\n', { mode: 0o600 });
