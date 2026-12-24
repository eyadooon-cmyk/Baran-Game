#!/usr/bin/env node
/**
 * Build a read-only provenance index for the archived production migration SQL.
 * SQL inside comments, quoted strings, and dollar-quoted function bodies is
 * excluded from literal DDL matching to avoid counting code examples/dynamic SQL
 * as top-level CREATE TABLE statements.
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
  ['create_index_on', /\bcreate\s+(?:unique\s+)?index\b[^;]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['create_trigger_on', /\bcreate\s+(?:constraint\s+)?trigger\b[^;]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['create_policy_on', /\bcreate\s+policy\b[^;]*?\bon\s+(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?/ig],
  ['enable_rls', /\balter\s+table\s+(?:if\s+exists\s+)?(?:"?([a-z_][\w$]*)"?\s*\.\s*)?"?([a-z_][\w$]*)"?[^;]{0,180}?\b(?:enable|force|disable)\s+row\s+level\s+security\b/ig]
];

// Mask comments, string literals, and dollar-quoted bodies while preserving
// offsets and newlines. Quoted identifiers remain visible to the DDL patterns.
function maskNonCode(sql) {
  const chars = sql.split('');
  const blank = (from, to) => {
    for (let n = from; n < to; n++) if (chars[n] !== '\n' && chars[n] !== '\r') chars[n] = ' ';
  };
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i);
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
        if (sql[j] === '\\' && /[eE]/.test(sql[i - 1] || '') && j + 1 < sql.length) j += 2;
        else j++;
      }
      blank(i, j); i = j; continue;
    }
    if (sql[i] === '$') {
      const tag = sql.slice(i).match(/^\$(?:[a-zA-Z_][\w]*)?\$/)?.[0];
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

const index = new Map();

// Exact current public-table inventory captured read-only from production
// pg_catalog on 2026-12-21. This makes coverage explicit (74/74), while
// structural matches may additionally include historical tables no longer live.
const knownCurrentTables = [
  'account_recovery_audit','admin_audit_log','admin_finance_entries','admin_treasury_entries',
  'admin_users','admin_wallet_advances','ai_usage_events','baran_admin_chat_presence',
  'baran_admin_memory','baran_admin_work_plan','baran_auto_support_queue','baran_club_controls',
  'baran_customer_chat_presence','baran_direct_conversations','baran_direct_messages',
  'baran_guest_support_messages','baran_guest_support_tickets','baran_homscard_audit_items',
  'baran_homscard_audit_runs','baran_homscard_catalog_cache','baran_homscard_catalog_change_events',
  'baran_homscard_catalog_sync_runs','baran_homscard_import_registry','baran_notification_preferences','baran_notifications',
  'baran_push_delivery_logs','baran_push_subscriptions','baran_staff_roles','baran_support_messages',
  'baran_visitor_events','baro_manual_backup_snapshots','baro_manual_external_sales',
  'baro_manual_finance_entries','baro_manual_product_price_history','baro_manual_settings',
  'baro_manual_supplier_events','baro_manual_supplier_products','baro_manual_suppliers',
  'baro_manual_wallet_holds','baro_staff_permissions','coupon_redemptions',
  'customer_account_controls','customer_admin_notes','customer_auth_attempts','customer_feedback',
  'customer_loyalty','customer_presence','customer_referrals','customer_security_events',
  'customer_vip_tags','deposit_requests','fx_rate_snapshots','fx_rate_state',
  'leo_manual_order_events','leo_manual_orders','leo_manual_products','loyalty_coupons',
  'loyalty_tiers','loyalty_transactions','order_fulfillment','order_status_events','orders',
  'product_storefront_placements','products','profiles','store_announcements','store_campaigns',
  'store_coupons','store_settings','storefront_categories','supplier_products','suppliers',
  'wallet_transactions','wallet_transfers','wallets'
];
const currentTableSet = new Set(knownCurrentTables);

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
  const codeOnly = maskNonCode(migration.sql);
  const searchable = migration.sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  for (const [kind, pattern] of patterns) {
    pattern.lastIndex = 0;
    for (const match of codeOnly.matchAll(pattern)) {
      const schema = (match[1] || 'public').replaceAll('"', '');
      const table = match[2].replaceAll('"', '');
      if (schema !== 'public') continue;
      entry(table)[kind].push({version:migration.version,name:migration.name,file:migration.file});
    }
  }
  for (const table of index.keys()) {
    const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(searchable)) {
      entry(table).mentions.push({version:migration.version,name:migration.name,file:migration.file});
    }
  }
}

const rows = [...index.values()].sort((a,b)=>a.table.localeCompare(b.table)).map(row => ({
  ...row,
  is_current_live_table: currentTableSet.has(row.table),
  classification: row.create_table.length ? 'explicit_create_in_ledger' :
    row.alter_table.length ? 'altered_but_create_not_found' :
    row.mentions.length ? 'mentioned_only_no_create_or_alter' : 'no_ledger_mention'
}));
const currentRows = rows.filter(row => row.is_current_live_table);
const classificationCounts = Object.fromEntries(
  [...new Set(currentRows.map(row => row.classification))].map(kind =>
    [kind, currentRows.filter(row => row.classification === kind).length])
);
const result = {
  generated_at: new Date().toISOString(),
  archive_directory: 'supabase/migration-recovery/production-ledger',
  migration_files_scanned: statements.length,
  current_live_public_tables_expected: knownCurrentTables.length,
  current_live_public_tables_indexed: currentRows.length,
  current_live_table_classification_counts: classificationCounts,
  current_live_tables_without_literal_create: currentRows
    .filter(row => row.create_table.length === 0).map(row => row.table),
  all_indexed_table_names_including_historical: rows.length,
  caveat: 'Literal DDL matching excludes comments, quoted strings, and dollar-quoted function bodies. Dynamic SQL inside those bodies is not counted as a top-level CREATE TABLE. Mentions remain text evidence only. This is not a SQL parser or bootstrap generator; validate dynamic SQL and object provenance separately. Never use this report for db push, migration repair, or production DDL.',
  tables: rows
};
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(`Scanned ${statements.length} archived migrations; indexed ${currentRows.length}/${knownCurrentTables.length} current live tables and ${rows.length} names including historical references.`);
console.log(`Current live classification counts: ${JSON.stringify(classificationCounts)}`);
console.log(`Wrote ${path.relative(root, output)}`);
