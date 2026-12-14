#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

echo "Preparing isolated PostgreSQL fixture..."
"${PSQL[@]}" <<'SQL'
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end
$roles$;
create schema if not exists private;
create schema if not exists auth;
create schema if not exists vault;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text not null);
create table public.suppliers(
  id uuid primary key, name text not null, is_active boolean not null default true
);
create table private.baran_supplier_api_configs(
  supplier_id uuid primary key references public.suppliers(id),
  adapter_key text not null,
  api_base_url text not null,
  balance_path text not null,
  auth_secret_name text not null,
  auth_header_name text not null,
  auth_prefix text,
  balance_currency text not null,
  integration_enabled boolean not null default false,
  execution_enabled boolean not null default false,
  connection_status text not null default 'degraded',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_balance_check_at timestamptz,
  last_error text
);
create table private.baran_supplier_events(
  id bigserial primary key,
  supplier_id uuid,
  event_type text not null,
  severity text not null,
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table private.baran_supplier_balance_snapshots(
  supplier_id uuid primary key,
  balance numeric not null,
  currency text not null,
  details jsonb not null default '{}'::jsonb
);
create or replace function public.baran_supplier_record_balance(
  p_supplier_id uuid,p_balance numeric,p_currency text,p_details jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  insert into private.baran_supplier_balance_snapshots(supplier_id,balance,currency,details)
  values(p_supplier_id,p_balance,p_currency,coalesce(p_details,'{}'::jsonb))
  on conflict(supplier_id) do update set balance=excluded.balance,currency=excluded.currency,details=excluded.details;
  update private.baran_supplier_api_configs set last_balance_check_at=clock_timestamp()
  where supplier_id=p_supplier_id;
  return jsonb_build_object('success',true,'status','recorded');
end;
$$;
SQL

echo "Applying candidate SQL only to disposable PostgreSQL..."
"${PSQL[@]}" -f supabase/migration-recovery/candidates/20261213210000_homscard_balance_poll_fenced_contract.sql
"${PSQL[@]}" <<'SQL'
insert into public.suppliers(id,name,is_active)
values('11111111-1111-4111-8111-111111111111','HomsCard test supplier',true);
insert into private.baran_supplier_api_configs(
  supplier_id,adapter_key,api_base_url,balance_path,auth_secret_name,
  auth_header_name,auth_prefix,balance_currency,integration_enabled,
  execution_enabled,connection_status,balance_poll_enabled
) values(
  '11111111-1111-4111-8111-111111111111','homscard','https://homscard.com/reseller',
  '/profile.php','test_secret','api-token',null,'USD',true,false,'degraded',true
);
SQL

claim() {
  "${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_homscard_balance_poll_claim();" | tail -n 1
}

echo "Testing two concurrent claims..."
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_last_attempt_at=null,balance_poll_lease_expires_at=null,balance_poll_claim_token=null where adapter_key='homscard';" >/dev/null
claim > /tmp/baran-claim-a.json &
pid_a=$!
claim > /tmp/baran-claim-b.json &
pid_b=$!
wait "$pid_a"
wait "$pid_b"
claimed_count="$(cat /tmp/baran-claim-a.json /tmp/baran-claim-b.json | grep -c '"claimed": true' || true)"
if [[ "$claimed_count" != "1" ]]; then
  echo "Expected exactly one concurrent claim, got $claimed_count"
  cat /tmp/baran-claim-a.json /tmp/baran-claim-b.json
  exit 1
fi
old_token="$(cat /tmp/baran-claim-a.json /tmp/baran-claim-b.json | jq -r 'select(.claimed == true) | .claim_token')"
echo "Concurrent claim fencing passed."

echo "Testing expired lease, fresh token, and stale-token rejection..."
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes',balance_poll_lease_expires_at=clock_timestamp()-interval '1 second' where adapter_key='homscard';" >/dev/null
new_claim="$(claim)"
new_token="$(jq -r '.claim_token' <<<"$new_claim")"
if [[ -z "$new_token" || "$new_token" == "$old_token" ]]; then
  echo "Expired lease did not issue a fresh fencing token."
  exit 1
fi
old_failure="$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$old_token',503,'stale_test',0,true);")"
if ! grep -q 'stale_or_expired_claim' <<<"$old_failure"; then
  echo "Stale failure token was not rejected: $old_failure"
  exit 1
fi
"${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$old_token',10,'USD',200,'{}'::jsonb);" >/dev/null 2>&1 && { echo "Stale success token unexpectedly accepted."; exit 1; } || true
echo "Expired lease and stale-token rejection passed."

echo "Testing successful commit does not alter checkout health..."
"${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$new_token',12.5,'USD',200,'{}'::jsonb);" >/dev/null
health="$("${PSQL[@]}" -At -c "select connection_status from private.baran_supplier_api_configs where adapter_key='homscard'")"
if [[ "$health" != "degraded" ]]; then
  echo "Poll success unexpectedly changed checkout health to $health"
  exit 1
fi

echo "Testing disable-during-flight fencing..."
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=true,balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes' where adapter_key='homscard';" >/dev/null
disable_claim="$(claim)"
disable_token="$(jq -r '.claim_token' <<<"$disable_claim")"
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=false where adapter_key='homscard';" >/dev/null
"${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$disable_token',13,'USD',200,'{}'::jsonb);" >/dev/null 2>&1 && { echo "Success accepted after polling was disabled."; exit 1; } || true
disable_result="$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$disable_token',503,'disabled_test',0,true);")"
if ! grep -q 'poll_disabled_during_request' <<<"$disable_result"; then
  echo "Expected disabled-in-flight claim to be released without a supplier failure: $disable_result"
  exit 1
fi
events="$("${PSQL[@]}" -At -c "select count(*) from private.baran_supplier_events")"
if [[ "$events" != "0" ]]; then
  echo "Disabled-in-flight test unexpectedly wrote $events supplier events."
  exit 1
fi

echo "PASS: PostgreSQL integration covered concurrent claims, lease expiry, stale success/failure tokens, successful balance commit, checkout-health isolation, and disable-during-flight."if "${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$old_token',10,'USD',200,'{}'::jsonb);" >/dev/null 2>&1; then
  echo "Stale success token unexpectedly accepted."
  exit 1
fi
echo "Expired lease and stale-token rejection passed."

echo "Testing successful commit does not alter checkout health..."
"${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$new_token',12.5,'USD',200,'{}'::jsonb);" >/dev/null
health="$("${PSQL[@]}" -At -c "select connection_status from private.baran_supplier_api_configs where adapter_key='homscard'")"
if [[ "$health" != "degraded" ]]; then
  echo "Poll success unexpectedly changed checkout health to $health"
  exit 1
fi

echo "Testing disable-during-flight fencing..."
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=true,balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes' where adapter_key='homscard';" >/dev/null
disable_claim="$(claim)"
disable_token="$(jq -r '.claim_token' <<<"$disable_claim")"
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=false where adapter_key='homscard';" >/dev/null
"${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$disable_token',13,'USD',200,'{}'::jsonb);" >/dev/null 2>&1 && { echo "Success accepted after polling was disabled."; exit 1; } || true
disable_result="$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$disable_token',503,'disabled_test',0,true);")"
if ! grep -q 'poll_disabled_during_request' <<<"$disable_result"; then
  echo "Expected disabled-in-flight claim to be released without a supplier failure: $disable_result"
  exit 1
fi
events="$("${PSQL[@]}" -At -c "select count(*) from private.baran_supplier_events")"
if [[ "$events" != "0" ]]; then
  echo "Disabled-in-flight test unexpectedly wrote $events supplier events."
  exit 1
fi

echo "PASS: PostgreSQL integration covered concurrent claims, lease expiry, stale success/failure tokens, successful balance commit, checkout-health isolation, and disable-during-flight."if "${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$disable_token',13,'USD',200,'{}'::jsonb);" >/dev/null 2>&1; then
  echo "Success accepted after polling was disabled."
  exit 1
fi
disable_result="$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$disable_token',503,'disabled_test',0,true);")"
if ! grep -q 'poll_disabled_during_request' <<<"$disable_result"; then
  echo "Expected disabled-in-flight claim to be released without a supplier failure: $disable_result"
  exit 1
fi
events="$("${PSQL[@]}" -At -c "select count(*) from private.baran_supplier_events")"
if [[ "$events" != "0" ]]; then
  echo "Disabled-in-flight test unexpectedly wrote $events supplier events."
  exit 1
fi

echo "PASS: PostgreSQL integration covered concurrent claims, lease expiry, stale success/failure tokens, successful balance commit, checkout-health isolation, and disable-during-flight."if "${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$old_token',10,'USD',200,'{}'::jsonb);" >/dev/null 2>&1; then
  echo "Stale success token unexpectedly accepted."
  exit 1
fi
echo "Expired lease and stale-token rejection passed."

echo "Testing successful commit does not alter checkout health..."
"${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$new_token',12.5,'USD',200,'{}'::jsonb);" >/dev/null
health="$("${PSQL[@]}" -At -c "select connection_status from private.baran_supplier_api_configs where adapter_key='homscard'")"
if [[ "$health" != "degraded" ]]; then
  echo "Poll success unexpectedly changed checkout health to $health"
  exit 1
fi

echo "Testing disable-during-flight fencing..."
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=true,balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes' where adapter_key='homscard';" >/dev/null
disable_claim="$(claim)"
disable_token="$(jq -r '.claim_token' <<<"$disable_claim")"
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=false where adapter_key='homscard';" >/dev/null
"${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$disable_token',13,'USD',200,'{}'::jsonb);" >/dev/null 2>&1 && { echo "Success accepted after polling was disabled."; exit 1; } || true
disable_result="$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$disable_token',503,'disabled_test',0,true);")"
if ! grep -q 'poll_disabled_during_request' <<<"$disable_result"; then
  echo "Expected disabled-in-flight claim to be released without a supplier failure: $disable_result"
  exit 1
fi
events="$("${PSQL[@]}" -At -c "select count(*) from private.baran_supplier_events")"
if [[ "$events" != "0" ]]; then
  echo "Disabled-in-flight test unexpectedly wrote $events supplier events."
  exit 1
fi

echo "PASS: PostgreSQL integration covered concurrent claims, lease expiry, stale success/failure tokens, successful balance commit, checkout-health isolation, and disable-during-flight."
