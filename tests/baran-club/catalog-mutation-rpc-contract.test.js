import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const contract = readFileSync(new URL("prototypes/baran-club/BARAN-CATALOG-MUTATION-RPC-CONTRACT.md", root), "utf8");
const admin = readFileSync(new URL("supabase/functions/baran-admin/index.ts", root), "utf8");
const connector = readFileSync(new URL("supabase/functions/baran-homscard-connector/index.ts", root), "utf8");

function block(source, marker, nextMarker) {
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing source action: ${marker}`);
  const end = source.indexOf(nextMarker, start + marker.length);
  return source.slice(start, end < 0 ? source.length : end);
}

test("atomic catalog RPC contract covers every current catalog mutation entry point", () => {
  for (const action of [
    "baran-admin.product_save",
    "baran-admin.product_bulk_save",
    "baran-admin.product_status",
    "baran-admin.supplier_product_save",
    "baran-homscard-connector.prepare_link",
    "baran-homscard-connector.set_product_purchase(false)",
  ]) assert.ok(contract.includes(action), `contract omits ${action}`);
  for (const invariant of [
    "all-or-nothing",
    "review_required",
    "manual_only",
    "SECURITY DEFINER",
    "p_request_id",
    "unrelated product",
    "historic order snapshots",
    "temporary tables/functions only",
    "does not authorize a production migration",
  ]) assert.ok(contract.toLowerCase().includes(invariant.toLowerCase()), `contract omits invariant: ${invariant}`);
});

test("current direct-write gap remains explicit until transactional RPC wiring is separately approved", () => {
  const bulk = block(admin, 'if (body.action === "product_bulk_save")', 'if (body.action === "product_save")');
  const save = block(admin, 'if (body.action === "product_save")', 'if (body.action === "product_status")');
  const status = block(admin, 'if (body.action === "product_status")', 'if (body.action === "supplier_api_config_save")');
  const mapping = block(admin, 'if (body.action === "supplier_product_save")', 'if (body.action === "order_fulfillment_update")');
  const prepare = block(connector, 'if (action === "prepare_link")', 'if (action === "profile")');
  const disable = block(connector, 'if (action === "set_product_purchase")', 'if (action === "quick_intake")');

  assert.match(bulk, /from\("products"\)\.insert/);
  assert.match(save, /from\("products"\)\.(insert|update)/);
  assert.match(status, /from\("products"\)\s*\n\s*\.update/);
  assert.match(mapping, /from\("supplier_products"\)\.upsert/);
  assert.match(prepare, /from\("products"\)\.(insert|update)/);
  assert.match(prepare, /from\("supplier_products"\)\.(insert|update)/);
  assert.match(disable, /baran_set_purchase_control/);
  assert.match(disable, /from\("products"\)\.update/);

  for (const sourceBlock of [bulk, save, status, mapping, prepare, disable]) {
    assert.doesNotMatch(sourceBlock, /rpc\(["']baran_admin_catalog_mutation["']/,
      "do not claim production RPC wiring before its implementation and rollout");
  }
});

test("RPC security boundary derives actor from JWT and forbids caller-supplied admin identity", () => {
  const signature = contract.match(/public\.baran_admin_catalog_mutation\([\s\S]*?\) returns jsonb/);
  assert.ok(signature, "candidate RPC signature must remain documented");
  assert.doesNotMatch(signature[0], /p_admin_id/i, "public RPC must not accept a caller-supplied actor UUID");
  for (const requirement of [
    "auth.uid()",
    "null actor",
    "original end-user Authorization JWT",
    "Revoke from",
    "ordinary authenticated",
    "forged actor field",
    "search_path",
    "operation-specific allowlist",
  ]) assert.ok(contract.toLowerCase().includes(requirement.toLowerCase()), `security review omits ${requirement}`);
});

test("RPC security contract uses end-user JWT identity and no service-role bypass", () => {
  for (const requirement of [
    "auth.uid()",
    "admin_is_user(auth.uid())",
    "user-scoped client",
    "original JWT",
    "Grant EXECUTE to `authenticated`",
    "Revoke from `PUBLIC`, `anon`, and `service_role`",
  ]) assert.ok(contract.includes(requirement), `security boundary omits ${requirement}`);
  const section = contract.slice(contract.indexOf("## 2."), contract.indexOf("## 3."));
  assert.doesNotMatch(section, /p_admin_id|grant only to the intended service execution role/i);
});

test("JWT-bound mutation serializes concurrent retries before checking the idempotency receipt", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-rpc-privilege-boundary.integration.sql", root), "utf8");
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION cm_security.catalog_control_mutation(");
  assert.notEqual(start, -1, "combined JWT/control mutation fixture must exist");
  const end = sql.indexOf("END $$;", start);
  const fn = sql.slice(start, end);
  const lock = fn.indexOf("pg_advisory_xact_lock(hashtextextended(actor::text || ':' || p_request_id::text,0))");
  const receiptLookup = fn.indexOf("SELECT * INTO prior FROM cm_security.mutation_receipts");
  assert.ok(lock >= 0 && receiptLookup > lock,
    "same actor/request retries must serialize before receipt lookup");
});

test("combined high-fidelity rehearsal acceptance gate is documented before implementation", () => {
  const section = contract.slice(contract.indexOf("## 20."));
  assert.ok(section.length > 1000, "combined rehearsal acceptance section must exist");
  for (const requirement of [
    "one transactionally invoked function",
    "auth.uid()",
    "request UUID advisory transaction lock",
    "store/checkout",
    "supplier/homscard",
    "product/<SKU>",
    "price-trigger contract",
    "manual_only",
    "byte-for-byte unchanged",
    "Free Fire/PUBG",
    "production migration and handler cutover remain blocked",
  ]) assert.ok(section.toLowerCase().includes(requirement.toLowerCase()),
    `combined rehearsal contract omits: ${requirement}`);
});


test("unified rehearsal status records the exact current coverage and prevents overclaiming", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  const status = readFileSync(new URL("prototypes/baran-club/UNIFIED-CATALOG-MUTATION-REHEARSAL-STATUS.md", root), "utf8");
  for (const evidence of [
    "auth.uid()",
    "pg_advisory_xact_lock",
    "cm_full.controls",
    "cm_full.control_events",
    "cm_full.audit_events",
    "cm_full.receipts",
    "after_product",
    "after_mapping",
    "after_control",
    "after_provenance",
    "after_audit",
    "after_receipt",
    "price_floor",
  ]) assert.ok(sql.includes(evidence), `unified fixture omits evidence: ${evidence}`);
  for (const limitation of [
    "first-pass model",
    "does not yet model",
    "existing product",
    "telecom 2%",
    "Free Fire/PUBG",
    "wallets",
    "implementation-ready",
  ]) assert.ok(status.toLowerCase().includes(limitation.toLowerCase()),
    `status report omits limitation: ${limitation}`);
});


test("unified catalog mutation rehearsal covers existing HomsCard mapping repair and protected game sentinels", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  for (const evidence of [
    "v_operation:=coalesce(p_payload->>'operation','create')",
    "v_operation NOT IN ('create','repair','hide','set_active','disable_sku','disable_supplier_route')",
    "IF v_operation='disable_supplier_route' THEN",
    "UPDATE cm_full.suppliers SET route_enabled=false",
    "UPDATE cm_full.controls SET allowed=false",
    "old_enabled boolean",
    "new_enabled boolean NOT NULL",
    "reason text NOT NULL",
    "control_event_test_requests",
    "RETURNING id INTO v_event_id",
    "catalog control event exact production columns mismatch",
    "NULLIF(btrim(p_payload->>'unit_cost'),'')::numeric",
    "unsupported supplier cost currency",
    "all three purchase-control rows are required",
    "ORDER BY scope,scope_key FOR UPDATE",
    "store or supplier purchase gate is disabled",
    "'route-prod-a'",
    "'route-prod-b'",
    "supplier route disable demotion, audit, or unrelated SKU isolation failed",
    "FOR UPDATE",
    "existing product not found for repair",
    "preferred HomsCard mapping not found for repair",
    "repair SKU mismatch",
    "UPDATE cm_full.mappings SET unit_cost=v_cost",
    "protected-ff",
    "protected-pubg",
    "FF-PROTECTED-SKU",
    "PUBG-PROTECTED-SKU",
    "existing product/mapping repair failed",
    "Unified repaired",
  ]) assert.ok(sql.includes(evidence), `existing mapping repair rehearsal omits: ${evidence}`);
});


test("unified catalog mutation rehearsal snapshots financial and shipping surfaces for non-interference", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  for (const evidence of [
    "CREATE TABLE cm_full.orders",
    "CREATE TABLE cm_full.fulfillment",
    "CREATE TABLE cm_full.wallets",
    "CREATE TABLE cm_full.payment_intents",
    "CREATE TABLE cm_full.supplier_attempts",
    "CREATE TABLE cm_full.dispatch_logs",
    "'orders',(SELECT jsonb_agg",
    "'fulfillment',(SELECT jsonb_agg",
    "'wallets',(SELECT jsonb_agg",
    "'payment_intents',(SELECT jsonb_agg",
    "'supplier_attempts',(SELECT jsonb_agg",
    "'dispatch_logs',(SELECT jsonb_agg",
    "before_state IS DISTINCT FROM after_state",
  ]) assert.ok(sql.includes(evidence), `catalog non-interference snapshot omits: ${evidence}`);
});


test("unified catalog RPC keeps hide, activation and SKU-disable semantics independent", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  for (const evidence of [
    "IF v_operation='hide' THEN",
    "manual_only product cannot be promoted by supplier repair",
    "protected-manual",
    "manual_only product or mapping changed during rejected repair",
    "DO "+"$op$",
    "END "+"$op$;",
    "UPDATE cm_full.products SET visible=false",
    "IF v_operation='set_active' THEN",
    "UPDATE cm_full.products SET active=v_active",
    "IF v_operation='disable_sku' THEN",
    "UPDATE cm_full.controls SET allowed=false WHERE scope='product' AND scope_key=v_sku",
    "UPDATE cm_full.products SET fulfillment_class='review_required'",
    "hide changed activation, provenance, or SKU purchase control",
    "activation changed visibility, provenance, or SKU purchase control",
    "selected SKU disable changed unrelated product state or failed demotion",
    "FF-PROTECTED-SKU",
    "PUBG-PROTECTED-SKU",
  ]) assert.ok(sql.includes(evidence), `operation separation rehearsal omits: ${evidence}`);
});


test("unified catalog mutation rejects missing verified cost and unsupported currency before provenance promotion", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  assert.ok(sql.includes("missing or invalid catalog identity, SKU, or verified positive cost"));
  assert.ok(sql.includes("unsupported supplier cost currency"));
  assert.ok(sql.includes("all three purchase-control rows are required"));
  assert.ok(sql.includes("store or supplier purchase gate is disabled"));
  assert.ok(sql.includes("PERFORM 1 FROM cm_full.controls"));
  assert.ok(sql.includes("GET DIAGNOSTICS v_affected = ROW_COUNT"));
});

test("unified catalog fixture rejects missing cost, unsupported currency, missing preferred mapping and duplicate preferred mapping", () => {
  const sql = readFileSync(new URL("tests/baran-club/sql/catalog-mutation-jwt-atomic.integration.sql", root), "utf8");
  for (const evidence of [
    "missing verified cost unexpectedly passed",
    "unsupported currency unexpectedly passed",
    "preferred HomsCard mapping not found for repair",
    "multiple preferred mappings unexpectedly passed",
    "cm_full_one_preferred_mapping",
    "invalid catalog evidence changed catalog, audit, or receipt state",
    "NULLIF(btrim(p_payload->>'unit_cost'),'')::numeric",
  ]) assert.ok(sql.includes(evidence), `invalid evidence test omits: ${evidence}`);
});
