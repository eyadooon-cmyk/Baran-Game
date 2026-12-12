#!/usr/bin/env node
/**
 * Build a provenance index for the archived production migration SQL.
 * Read-only: never executes SQL and never writes to the database.
 *
 * Usage:
 *   node scripts/engineering/build-migration-provenance.mjs
 *   node scripts/engineering/build-migration-provenance.mjs --out /tmp/provenance.json
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const archive = path.join(root, 'supabase/migration-recovery/production-ledger');
const outputArg = process.argv.indexOf('--out');
const output = outputArg >= 0 ? path.resolve(process.argv[outputArg + 1]) :
  path.join(root, 'docs/engineering/production-migration-provenance-index.json');

if (!fs.existsSync(archive)) {
  console.error(`Missing archived ledger directory: ${archive}`);
  process.exit(2);
}

const files = fs.readdirSync(archive).filter(name => name.endsWith('.sql')).sort();
const statements = files.map(file => {
  const match = file.match(/^(\d+)_([^.]*)\.sql$/);
  return {
    version: match?.[1] ?? '',
    name: match?.[2] ?? file,
    file,
    sql: fs.readFileSync(path.join(archive, file), 'utf8')
  };
});

const patterns = [
  ['create_table', /\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:only\s+)?(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['alter_table', /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['drop_table', /\bdrop\s+table\s+(?:if\s+exists\s+)?(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['create_index_on', /\bcreate\s+(?:unique\s+)?index\b[\s\S]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['create_trigger_on', /\bcreate\s+(?:constraint\s+)?trigger\b[\s\S]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['create_policy_on', /\bcreate\s+policy\b[\s\S]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['enable_rls', /\balter\s+table\s+(?:if\s+exists\s+)?(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?[\s\S]{0,180}?\b(?:enable|force|disable)\s+row\s+level\s+security\b/ig]
];

const index = new Map();

// Seed with the 34 live public tables that had no direct literal CREATE TABLE
// evidence in the initial ledger scan. This lets the report distinguish
// mention-only tables from tables with no textual ledger evidence at all.
const knownCurrentTables = [
  'admin_audit_log','admin_users','admin_wallet_advances','baran_admin_memory',
  'baran_auto_support_queue','baran_direct_messages','baran_guest_support_messages',
  'baran_homscard_audit_items','baran_homscard_catalog_cache','baran_staff_roles',
  'baro_manual_backup_snapshots','baro_manual_finance_entries','baro_manual_supplier_events',
  'baro_manual_supplier_products','baro_staff_permissions','coupon_redemptions',
  'customer_loyalty','customer_security_events','deposit_requests','fx_rate_state',
  'leo_manual_order_events','leo_manual_orders','loyalty_tiers','loyalty_transactions',
  'order_fulfillment','order_status_events','orders','profiles','store_announcements',
  'store_campaigns','supplier_products','suppliers','wallet_transactions','wallets'
];

function entry(table) {
  if (!index.has(table)) index.set(table, {
    table, create_table: [], alter_table: [], drop_table: [],
    create_index_on: [], create_trigger_on: [], create_policy_on: [],
    enable_rls: [], mentions: []
  });
  return index.get(table);
}

for (const table of knownCurrentTables) entry(table);

for (const migration of statements) {
  const normalized = migration.sql.replace(/--[^\n]*/g, ' ');
  for (const [kind, pattern] of patterns) {
    pattern.lastIndex = 0;
    for (const match of normalized.matchAll(pattern)) {
      const schema = (match[1] || 'public').replaceAll('"', '');
      const table = match[2].replaceAll('"', '');
      if (schema !== 'public') continue;
      entry(table)[kind].push({version:migration.version,name:migration.name,file:migration.file});
    }
  }
  for (const table of index.keys()) {
    const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(normalized)) {
      entry(table).mentions.push({version:migration.version,name:migration.name,file:migration.file});
    }
  }
}

const rows = [...index.values()].sort((a,b)=>a.table.localeCompare(b.table)).map(row => ({
  ...row,
  classification: row.create_table.length ? 'explicit_create_in_ledger' :
    row.alter_table.length ? 'altered_but_create_not_found' :
    row.mentions.length ? 'mentioned_only_no_create_or_alter' : 'no_ledger_mention'
}));
const result = {
  generated_at: new Date().toISOString(),
  archive_directory: 'supabase/migration-recovery/production-ledger',
  migration_files_scanned: statements.length,
  public_tables_with_any_structural_match: rows.length,
  caveat: 'Text-pattern evidence only. Dynamic SQL, quoted/multiline edge cases, renamed objects, and objects created outside this ledger require manual/catalog validation. Never treat this report as a bootstrap schema or migration script.',
  tables: rows
};
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(`Scanned ${statements.length} archived migrations; indexed ${rows.length} public table names.`);
console.log(`Wrote ${path.relative(root, output)}`);
