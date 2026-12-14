#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

"${PSQL[@]}" <<'SQL'
do $roles$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $roles$;
create schema private; create schema auth; create schema vault; create schema extensions; create schema cron; create schema net;
create extension pgcrypto with schema extensions;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create table vault.decrypted_secrets(name text primary key,decrypted_secret text not null);
create table cron.job(jobid bigserial primary key,jobname text,schedule text,command text,active boolean not null default true);
create table net.requests(id bigserial primary key,url text,headers jsonb,body jsonb,timeout_milliseconds integer);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $cron_schedule$
declare v_id bigint;
begin insert into cron.job(jobname,schedule,command,active) values($1,$2,$3,true) returning jobid into v_id; return v_id; end; $cron_schedule$;
create function cron.unschedule(bigint) returns boolean language plpgsql as $cron_unschedule$
begin delete from cron.job where jobid=$1; return found; end; $cron_unschedule$;
create function cron.alter_job(bigint,active boolean) returns void language sql as $cron_alter$ update cron.job set active=$2 where jobid=$1 $cron_alter$;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language plpgsql as $net_post$
declare v_id bigint;
begin insert into net.requests(url,headers,body,timeout_milliseconds) values($1,$2,$3,$4) returning id into v_id; return v_id; end; $net_post$;
create table public.suppliers(id uuid primary key,name text,is_active boolean not null default true);
create table private.baran_supplier_api_configs(
 supplier_id uuid primary key references public.suppliers(id), adapter_key text not null,
 api_base_url text not null,balance_path text not null,auth_secret_name text not null,
 auth_header_name text not null,auth_prefix text,balance_currency text not null,
 integration_enabled boolean not null default false,execution_enabled boolean not null default false,
 connection_status text not null default 'degraded',created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),last_balance_check_at timestamptz,last_error text);
create table private.baran_supplier_events(id bigserial primary key,supplier_id uuid,event_type text,severity text,message text,details jsonb);
create table private.baran_supplier_balance_snapshots(supplier_id uuid primary key,balance numeric,currency text,details jsonb);
create function public.baran_supplier_record_balance(uuid,numeric,text,jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
begin
 insert into private.baran_supplier_balance_snapshots values($1,$2,$3,coalesce($4,'{}'::jsonb))
 on conflict(supplier_id) do update set balance=excluded.balance,currency=excluded.currency,details=excluded.details;
 update private.baran_supplier_api_configs set last_balance_check_at=clock_timestamp() where supplier_id=$1;
 return jsonb_build_object('success',true,'status','recorded');
end; $$;
SQL

"${PSQL[@]}" -f supabase/migration-recovery/candidates/20261213210000_homscard_balance_poll_fenced_contract.sql
"${PSQL[@]}" <<'SQL'
insert into public.suppliers values('11111111-1111-4111-8111-111111111111','HomsCard test',true);
insert into private.baran_supplier_api_configs(supplier_id,adapter_key,api_base_url,balance_path,auth_secret_name,auth_header_name,balance_currency,integration_enabled,connection_status,balance_poll_enabled)
values('11111111-1111-4111-8111-111111111111','homscard','https://homscard.com/reseller','/profile.php','test_secret','api-token','USD',true,'degraded',true);
SQL

claim() { "${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_homscard_balance_poll_claim();" | tail -n 1; }
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_last_attempt_at=null,balance_poll_lease_expires_at=null,balance_poll_claim_token=null;" >/dev/null
claim > /tmp/claim-a.json & a=$!
claim > /tmp/claim-b.json & b=$!
wait "$a"; wait "$b"
count=$(cat /tmp/claim-a.json /tmp/claim-b.json | grep -c '"claimed": true' || true)
[[ "$count" == 1 ]] || { echo "Expected one concurrent claim, got $count"; cat /tmp/claim-a.json /tmp/claim-b.json; exit 1; }
old=$(cat /tmp/claim-a.json /tmp/claim-b.json | sed -n 's/.*"claim_token": "\([^"]*\)".*/\1/p')
echo 'PASS: concurrent claim lock admits exactly one worker.'

"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes',balance_poll_lease_expires_at=clock_timestamp()-interval '1 second';" >/dev/null
fresh=$(claim); token=$(sed -n 's/.*"claim_token": "\([^"]*\)".*/\1/p' <<<"$fresh")
[[ -n "$token" && "$token" != "$old" ]] || { echo 'Expired lease did not issue a fresh token.'; exit 1; }
stale=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$old',503,'stale_test',0,true);")
grep -q 'stale_or_expired_claim' <<<"$stale" || { echo "Stale failure token accepted: $stale"; exit 1; }
if "${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$old',10,'USD',200,'{}'::jsonb);" >/dev/null 2>&1; then echo 'Stale success token accepted.'; exit 1; fi
echo 'PASS: expired lease issues new token and stale success/failure tokens are rejected.'

"${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$token',12.5,'USD',200,'{}'::jsonb);" >/dev/null
health=$("${PSQL[@]}" -At -c "select connection_status from private.baran_supplier_api_configs")
[[ "$health" == degraded ]] || { echo "Checkout health changed to $health"; exit 1; }
echo 'PASS: valid balance commit leaves checkout connection health unchanged.'

last_balance_before=$("${PSQL[@]}" -At -c "select coalesce(last_balance_check_at::text,'null') from private.baran_supplier_api_configs")
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
failure_claim=$(claim); failure_token=$(sed -n 's/.*"claim_token": "\([^"]*\)".*/\1/p' <<<"$failure_claim")
failure=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$failure_token',429,'rate_limited',99999,true);")
grep -q '"recorded": true' <<<"$failure" || { echo "Valid 429 failure was not recorded: $failure"; exit 1; }
failure_row=$("${PSQL[@]}" -At -F '|' -c "select e.event_type,e.details->>'retry_after_seconds',c.connection_status from private.baran_supplier_events e cross join private.baran_supplier_api_configs c order by e.id desc limit 1")
[[ "$failure_row" == 'error|3600|degraded' ]] || { echo "Failure event or bounded Retry-After incorrect: $failure_row"; exit 1; }
last_balance_after=$("${PSQL[@]}" -At -c "select coalesce(last_balance_check_at::text,'null') from private.baran_supplier_api_configs")
[[ "$last_balance_before" == "$last_balance_after" ]] || { echo 'Failure path advanced the successful balance timestamp.'; exit 1; }
retry_ok=$("${PSQL[@]}" -At -c "select balance_poll_retry_after_until>clock_timestamp() and balance_poll_retry_after_until<=clock_timestamp()+interval '1 hour'+interval '5 seconds' from private.baran_supplier_api_configs")
[[ "$retry_ok" == t ]] || { echo '429 Retry-After was not bounded to one hour.'; exit 1; }
echo 'PASS: 429 failure records an error event, caps Retry-After, preserves health and successful snapshot timestamp.'


"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=true,balance_poll_retry_after_until=null,balance_poll_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
flight=$(claim); flight_token=$(sed -n 's/.*"claim_token": "\([^"]*\)".*/\1/p' <<<"$flight")
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=false;" >/dev/null
if "${PSQL[@]}" -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_commit_balance_poll_success('11111111-1111-4111-8111-111111111111','$flight_token',13,'USD',200,'{}'::jsonb);" >/dev/null 2>&1; then echo 'Success accepted after polling was disabled.'; exit 1; fi
disabled=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_supplier_record_balance_failure('11111111-1111-4111-8111-111111111111','$flight_token',503,'disabled_test',0,true);")
grep -q 'poll_disabled_during_request' <<<"$disabled" || { echo "Disable-in-flight was not released safely: $disabled"; exit 1; }
events=$("${PSQL[@]}" -At -c 'select count(*) from private.baran_supplier_events')
[[ "$events" == 1 ]] || { echo "Disable-in-flight unexpectedly changed failure event count: $events"; exit 1; }
echo 'PASS: disable-during-flight rejects success and releases claim without failure event.'

# Exercise the separate scheduler candidate against disposable cron/net stubs.
# Execute the stored job body directly so the disabled gate is tested while the job remains inactive.
"${PSQL[@]}" -c "update private.baran_supplier_api_configs set balance_poll_enabled=false;" >/dev/null
"${PSQL[@]}" -f supabase/migration-recovery/candidates/20261213210500_homscard_balance_poll_scheduler_inactive.sql
"${PSQL[@]}" <<'SQL'
DO $scheduler_disabled$
DECLARE v_command text; v_active boolean;
BEGIN
  SELECT command,active INTO v_command,v_active FROM cron.job WHERE jobname='baran-homscard-balance-poll-every-five-minutes';
  IF v_command IS NULL OR v_active IS NOT FALSE THEN RAISE EXCEPTION 'Balance poll scheduler was not created inactive'; END IF;
  EXECUTE v_command;
  IF (SELECT count(*) FROM net.requests)<>0 THEN RAISE EXCEPTION 'Disabled scheduler sent an HTTP request'; END IF;
END
$scheduler_disabled$;
SELECT 'PASS: scheduler is installed inactive and disabled guard sends no HTTP request.' AS result;
INSERT INTO vault.decrypted_secrets(name,decrypted_secret) VALUES('baran_homscard_balance_poll_hmac',repeat('k',48));
UPDATE private.baran_supplier_api_configs SET balance_poll_enabled=true;
DO $scheduler_enabled$
DECLARE v_command text;
BEGIN
  SELECT command INTO v_command FROM cron.job WHERE jobname='baran-homscard-balance-poll-every-five-minutes';
  EXECUTE v_command;
  IF (SELECT count(*) FROM net.requests)<>1 THEN RAISE EXCEPTION 'Enabled scheduler did not send exactly one HTTP request'; END IF;
  IF NOT EXISTS (SELECT 1 FROM net.requests WHERE url='https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-homscard-balance-poll' AND body='{"source":"cron"}'::jsonb AND length(headers->>'x-baran-signature')=64 AND (headers->>'x-baran-signature') !~ '[^0-9a-f]' AND length(headers->>'x-baran-timestamp')=10 AND (headers->>'x-baran-timestamp') !~ '[^0-9]' AND timeout_milliseconds=25000) THEN
    RAISE EXCEPTION 'Enabled scheduler request did not match the signed endpoint contract';
  END IF;
END
$scheduler_enabled$;
SELECT 'PASS: explicit enable sends one correctly signed request to the dedicated balance-poll endpoint.' AS result;
SELECT 'ALL POLLER AND SCHEDULER POSTGRESQL ASSERTIONS PASSED.' AS result;
SQL
