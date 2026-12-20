#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

# The workflow decodes the captured fixture on the Ubuntu runner and copies it here.
PRODUCTION_FUNCTIONS_SQL=/tmp/baran-production-functions.sql
test -s "$PRODUCTION_FUNCTIONS_SQL" || { echo "Missing decoded production function fixture."; exit 1; }


"${PSQL[@]}" <<'SQL'
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA private;
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  catalog_group text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  catalog_visible boolean NOT NULL DEFAULT true,
  price_usd numeric NOT NULL,
  price_syp numeric NOT NULL,
  markup_percent numeric
);
CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.supplier_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL,
  product_id uuid NOT NULL,
  supplier_sku text NOT NULL,
  unit_cost numeric NOT NULL,
  currency text NOT NULL,
  is_preferred boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  input_schema jsonb NOT NULL
);
CREATE TABLE public.store_settings (
  id text PRIMARY KEY,
  product_markup_percent numeric NOT NULL,
  market_exchange_rate numeric NOT NULL,
  fx_buffer_percent numeric NOT NULL
);
CREATE TABLE private.baran_supplier_api_configs (
  supplier_id uuid PRIMARY KEY,
  integration_enabled boolean NOT NULL,
  execution_enabled boolean NOT NULL,
  connection_status text NOT NULL,
  create_order_path text NOT NULL,
  order_status_path text NOT NULL,
  auth_secret_name text
);
CREATE TABLE public.baran_homscard_audit_items (
  product_id text NOT NULL,
  product_name text,
  product_data jsonb NOT NULL,
  page_data jsonb NOT NULL,
  page_status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.baran_homscard_catalog_cache (
  product_id text NOT NULL,
  product_data jsonb NOT NULL,
  is_present boolean NOT NULL,
  last_seen_at timestamptz NOT NULL
);
CREATE TABLE private.baran_supplier_balance_snapshots (
  supplier_id uuid NOT NULL,
  balance numeric NOT NULL,
  currency text NOT NULL,
  status text NOT NULL,
  checked_at timestamptz NOT NULL
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  product_code text NOT NULL,
  player_id text,
  quantity integer NOT NULL,
  payment_currency text NOT NULL,
  client_request_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  total_price_usd numeric NOT NULL DEFAULT 8,
  total_price_syp numeric NOT NULL DEFAULT 1200,
  exchange_rate numeric NOT NULL DEFAULT 150
);
CREATE TABLE public.wallets (
  user_id uuid PRIMARY KEY,
  balance_usd numeric NOT NULL DEFAULT 0,
  balance_syp numeric NOT NULL DEFAULT 0
);
CREATE TABLE public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount numeric NOT NULL,
  currency text NOT NULL,
  transaction_type text NOT NULL,
  description text NOT NULL,
  order_id uuid NOT NULL
);
CREATE TABLE public.order_fulfillment (
  order_id uuid PRIMARY KEY,
  supplier_status text NOT NULL,
  dispatch_state text NOT NULL,
  dispatch_attempt_count integer NOT NULL DEFAULT 0,
  supplier_id uuid,
  failure_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  supplier_order_uuid uuid,
  last_dispatch_at timestamptz,
  idempotency_key text,
  refund_status text
);
CREATE TABLE private.baran_supplier_order_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  attempt_number integer NOT NULL,
  idempotency_key text NOT NULL,
  attempt_status text NOT NULL,
  supplier_order_uuid uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE public.order_status_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL,
  old_status text,
  new_status text,
  customer_message text
);
CREATE TABLE private.baran_supplier_events (
  id bigserial PRIMARY KEY,
  supplier_id uuid NOT NULL,
  order_id uuid NOT NULL,
  event_type text NOT NULL,
  severity text NOT NULL,
  message text NOT NULL,
  details jsonb NOT NULL
);
CREATE FUNCTION public.baran_homscard_selected_purchase_allows(text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SQL

# Install the two exact production function definitions (not hand-written stubs).
"${PSQL[@]}" -f /tmp/baran-production-functions.sql

# Apply the PR candidate only inside this disposable PostgreSQL instance.
"${PSQL[@]}" -f supabase/migration-recovery/candidates/20261214120000_homscard_live_cost_checkout_contract.sql

"${PSQL[@]}" <<'SQL'
-- Fixed deterministic test fixtures; no real user, supplier, wallet, or order data.
INSERT INTO public.products(id,product_code,name,category,catalog_group,price_usd,price_syp,markup_percent)
VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','TEST_GAME_1','Disposable game','game','homscard_fixed',8,1200,4);
INSERT INTO public.suppliers(id,name,is_active)
VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','HomsCard',true);
INSERT INTO public.supplier_products(supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,input_schema)
VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','12345',5,'USD',true,'[{"label":"Player ID","name":"player_id","required":true}]');
INSERT INTO public.store_settings(id,product_markup_percent,market_exchange_rate,fx_buffer_percent)
VALUES('main',4,15000,0);
INSERT INTO private.baran_supplier_api_configs(supplier_id,integration_enabled,execution_enabled,connection_status,create_order_path,order_status_path,auth_secret_name)
VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true,true,'ready','/order.php','/check.php','test_secret');
INSERT INTO public.baran_homscard_audit_items(product_id,product_name,product_data,page_data,page_status)
VALUES('12345','Disposable game','{"available":true,"product_type":"package","params":["Player ID"]}','{"text":"Player ID"}','success');
INSERT INTO public.baran_homscard_catalog_cache(product_id,product_data,is_present,last_seen_at)
VALUES('12345','{"price":"5","available":true}',true,now());
INSERT INTO private.baran_supplier_balance_snapshots(supplier_id,balance,currency,status,checked_at)
VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',7.5,'USD','ok',now());
INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',20,0);

DO $acl$
DECLARE
  prep oid := 'public.baran_supplier_prepare_order(uuid,numeric)'::regprocedure;
  checkout oid := 'public.baran_create_homscard_selected_order(uuid,text,integer,text,text,uuid,numeric)'::regprocedure;
BEGIN
  IF NOT has_function_privilege('service_role',prep,'EXECUTE')
     OR has_function_privilege('anon',prep,'EXECUTE')
     OR has_function_privilege('authenticated',prep,'EXECUTE')
     OR has_function_privilege('service_role',checkout,'EXECUTE') IS NOT TRUE
     OR has_function_privilege('anon',checkout,'EXECUTE')
     OR has_function_privilege('authenticated',checkout,'EXECUTE') THEN
    RAISE EXCEPTION 'New HomsCard overload ACL is not service-role-only';
  END IF;
END
$acl$;
SELECT 'PASS: new overloads exist and are executable only by service_role.' AS result;

-- Case 1: live cost is ABOVE the mapping (7 vs 5). Margin is covered, supplier
-- balance is 7.5, and the attempt must record the live estimate of 7, not 5.
DO $above_mapping$
DECLARE result jsonb;
attempt_cost numeric;
BEGIN
  result := public.baran_create_homscard_selected_order(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-123',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',7
  );
  IF coalesce((result->>'success')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Live cost above mapping did not create the isolated order: %',result;
  END IF;
  SELECT (details->>'estimated_cost')::numeric INTO attempt_cost
  FROM private.baran_supplier_events ORDER BY id DESC LIMIT 1;
  IF attempt_cost<>7 THEN RAISE EXCEPTION 'Expected supplier estimate 7 from live cost, got %',attempt_cost; END IF;
  IF (SELECT unit_cost FROM public.supplier_products LIMIT 1)<>5 THEN
    RAISE EXCEPTION 'Supplier mapping was unexpectedly modified';
  END IF;
  IF (SELECT balance_usd FROM public.wallets WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>12 THEN
    RAISE EXCEPTION 'Successful isolated checkout did not debit the expected fixture amount';
  END IF;
END
$above_mapping$;
SELECT 'PASS: live cost above mapping drives margin and supplier balance estimate; mapping remains unchanged.' AS result;

-- Case 2: live cost is BELOW the mapping (4 vs 5). Balance 4.5 must be enough
-- because the new preparation overload uses 4, not the stale mapping cost 5.
UPDATE public.products SET price_usd=5,price_syp=750 WHERE product_code='TEST_GAME_1';
UPDATE private.baran_supplier_balance_snapshots SET balance=4.5 WHERE supplier_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $below_mapping$
DECLARE result jsonb;
attempt_cost numeric;
BEGIN
  result := public.baran_create_homscard_selected_order(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-456',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',4
  );
  IF coalesce((result->>'success')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Live cost below mapping did not create the isolated order: %',result;
  END IF;
  SELECT (details->>'estimated_cost')::numeric INTO attempt_cost
  FROM private.baran_supplier_events ORDER BY id DESC LIMIT 1;
  IF attempt_cost<>4 THEN RAISE EXCEPTION 'Expected supplier estimate 4 from live cost, got %',attempt_cost; END IF;
END
$below_mapping$;
SELECT 'PASS: live cost below mapping is used for supplier balance sufficiency.' AS result;

-- Case 3: current sale price cannot cover the live cost plus 4% markup.
UPDATE public.products SET price_usd=6.9,price_syp=1035 WHERE product_code='TEST_GAME_1';
DO $margin_block$
DECLARE caught boolean := false;
BEGIN
  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-789',
      'ffffffff-ffff-4fff-8fff-ffffffffffff',7
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%سعر البيع أقل من تكلفة المورد والهامش%' THEN RAISE; END IF;
    caught := true;
  END;
  IF NOT caught THEN RAISE EXCEPTION 'Insufficient sale margin was not rejected'; END IF;
  IF (SELECT balance_usd FROM public.wallets WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>4 THEN
    RAISE EXCEPTION 'Margin rejection changed the wallet';
  END IF;
  IF (SELECT count(*) FROM public.orders)<>2 THEN
    RAISE EXCEPTION 'Margin rejection created an order';
  END IF;
END
$margin_block$;
SELECT 'PASS: insufficient sale margin is rejected before order creation or wallet debit.' AS result;

-- Case 4: price is valid, but supplier balance (6.99) is below live cost (7).
-- Refill only the disposable fixture wallet so this test reaches supplier preparation.
-- The checkout transaction must roll back its provisional order and wallet debit.
UPDATE public.wallets SET balance_usd=20 WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
UPDATE public.products SET price_usd=8,price_syp=1200 WHERE product_code='TEST_GAME_1';
UPDATE private.baran_supplier_balance_snapshots SET balance=6.99 WHERE supplier_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $balance_block$
DECLARE caught boolean := false;
BEGIN
  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-999',
      '99999999-9999-4999-8999-999999999999',7
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%رصيد HomsCard لا يكفي%' THEN
      -- The preparation function's exact message may be wrapped by the checkout RPC.
      IF SQLERRM NOT LIKE '%رصيد المورد لا يكفي للتكلفة التقديرية%' THEN RAISE; END IF;
    END IF;
    caught := true;
  END;
  IF NOT caught THEN RAISE EXCEPTION 'Insufficient supplier balance was not rejected'; END IF;
  IF (SELECT balance_usd FROM public.wallets WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>20 THEN
    RAISE EXCEPTION 'Supplier balance rejection changed the wallet';
  END IF;
  IF (SELECT count(*) FROM public.orders)<>2 THEN
    RAISE EXCEPTION 'Supplier balance rejection did not roll back the provisional order';
  END IF;
  IF (SELECT count(*) FROM public.wallet_transactions)<>2 THEN
    RAISE EXCEPTION 'Supplier balance rejection left a wallet transaction';
  END IF;
END
$balance_block$;
SELECT 'PASS: insufficient supplier balance uses live cost and rolls back order and wallet transaction.' AS result;


-- Case 5: identical request replay must return the original order without a
-- second wallet debit, transaction, supplier attempt, or order row.
UPDATE public.wallets SET balance_usd=20 WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
UPDATE public.products SET price_usd=8,price_syp=1200 WHERE product_code='TEST_GAME_1';
UPDATE private.baran_supplier_balance_snapshots SET balance=7.5 WHERE supplier_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
DO $idempotent_replay$
DECLARE
  first_result jsonb;
  replay_result jsonb;
  first_order uuid;
  replay_order uuid;
BEGIN
  first_result := public.baran_create_homscard_selected_order(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-REPLAY',
    'aaaaaaaa-9999-4999-8999-aaaaaaaaaaaa',7
  );
  first_order := (first_result->>'order_id')::uuid;
  IF coalesce((first_result->>'success')::boolean,false) IS NOT TRUE
     OR coalesce((first_result->>'duplicate')::boolean,false) IS TRUE THEN
    RAISE EXCEPTION 'Initial idempotency fixture checkout failed: %',first_result;
  END IF;

  replay_result := public.baran_create_homscard_selected_order(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-REPLAY',
    'aaaaaaaa-9999-4999-8999-aaaaaaaaaaaa',7
  );
  replay_order := (replay_result->>'order_id')::uuid;
  IF coalesce((replay_result->>'success')::boolean,false) IS NOT TRUE
     OR coalesce((replay_result->>'duplicate')::boolean,false) IS NOT TRUE
     OR replay_order IS DISTINCT FROM first_order THEN
    RAISE EXCEPTION 'Same request replay did not return the original order: %',replay_result;
  END IF;

  IF (SELECT balance_usd FROM public.wallets WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>12
     OR (SELECT count(*) FROM public.orders)<>3
     OR (SELECT count(*) FROM public.wallet_transactions)<>3
     OR (SELECT count(*) FROM private.baran_supplier_order_attempts)<>3 THEN
    RAISE EXCEPTION 'Idempotent replay duplicated a debit, order, transaction, or supplier attempt';
  END IF;
END
$idempotent_replay$;
SELECT 'PASS: identical checkout replay returns the original order without a second debit or supplier attempt.' AS result;

-- Reusing the request ID for different customer input must be rejected and
-- must leave all previously committed fixture state unchanged.
DO $idempotency_conflict$
DECLARE caught boolean := false;
BEGIN
  BEGIN
    PERFORM public.baran_create_homscard_selected_order(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc','TEST_GAME_1',1,'USD','PLAYER-DIFFERENT',
      'aaaaaaaa-9999-4999-8999-aaaaaaaaaaaa',7
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%معرّف الطلب مستخدم لطلب مختلف%' THEN RAISE; END IF;
    caught := true;
  END;
  IF NOT caught THEN RAISE EXCEPTION 'Conflicting request-ID replay was accepted'; END IF;
  IF (SELECT balance_usd FROM public.wallets WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc')<>12
     OR (SELECT count(*) FROM public.orders)<>3
     OR (SELECT count(*) FROM public.wallet_transactions)<>3 THEN
    RAISE EXCEPTION 'Conflicting request replay changed committed checkout state';
  END IF;
END
$idempotency_conflict$;
SELECT 'PASS: request-ID reuse with different input is rejected without side effects.' AS result;

SELECT 'ALL HOMSCARD LIVE-COST POSTGRESQL ASSERTIONS PASSED.' AS result;
SQL
