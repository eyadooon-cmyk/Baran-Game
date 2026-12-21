#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1)

"${PSQL[@]}" <<'SQL'
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
CREATE TABLE public.suppliers(id uuid PRIMARY KEY,name text,is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.admin_users(user_id uuid PRIMARY KEY);
CREATE TABLE public.baran_notifications(
  id bigserial PRIMARY KEY,recipient_id uuid,audience text,kind text,title text,body text,
  entity_type text,entity_id uuid
);
CREATE TABLE private.baran_supplier_api_configs(
  supplier_id uuid PRIMARY KEY REFERENCES public.suppliers(id),
  adapter_key text NOT NULL DEFAULT 'homscard',
  api_base_url text,health_path text,auth_secret_name text,auth_header_name text,auth_prefix text,
  integration_enabled boolean NOT NULL DEFAULT true,
  connection_status text NOT NULL DEFAULT 'degraded',
  last_health_check_at timestamptz,last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.baran_supplier_events(
  id bigserial PRIMARY KEY,supplier_id uuid,event_type text,severity text,message text,details jsonb
);
CREATE TABLE private.baran_supplier_balance_snapshots(
  supplier_id uuid,status text,checked_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.suppliers(id,name,is_active)
VALUES('11111111-1111-4111-8111-111111111111','HomsCard',true);
INSERT INTO private.baran_supplier_api_configs(
  supplier_id,api_base_url,health_path,auth_secret_name,auth_header_name,auth_prefix,
  integration_enabled,connection_status,last_error
) VALUES (
  '11111111-1111-4111-8111-111111111111','https://homscard.com/reseller','/profile.php',
  'HOMSCARD_API_TOKEN','api-token','',true,'degraded','رصيد المورد أقل من الحد المحدد'
);
INSERT INTO private.baran_supplier_balance_snapshots(supplier_id,status)
VALUES('11111111-1111-4111-8111-111111111111','low');
SQL

"${PSQL[@]}" -f supabase/migration-proposals/20261221_homscard_health_probe_fenced_prototype.sql

claim() {
  "${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_homscard_health_probe_claim();" | tail -n 1
}
commit_result() {
  local token="$1" outcome="$2" status="$3" code="$4" retry="${5:-0}"
  local status_sql="$status" code_sql="$code"
  [[ -n "$status_sql" ]] || status_sql="NULL"
  [[ -n "$code_sql" ]] && code_sql="'$code_sql'" || code_sql="NULL"
  "${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_homscard_health_probe_commit('11111111-1111-4111-8111-111111111111','$token','$outcome',$status_sql,$code_sql,$retry);"
}

"${PSQL[@]}" -c "INSERT INTO vault.decrypted_secrets(name,decrypted_secret) VALUES('baran_homscard_health_probe_hmac','test-secret-material-longer-than-32-bytes');" >/dev/null

timestamp=$(date +%s)
body='{"source": "cron"}'
signature=$("${PSQL[@]}" -At -c "SELECT encode(extensions.hmac(convert_to('$timestamp'||chr(10)||'POST'||chr(10)||'/functions/v1/baran-homscard-health-probe'||chr(10)||'$body','UTF8'),convert_to('test-secret-material-longer-than-32-bytes','UTF8'),'sha256'),'hex')")
verified=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_verify_homscard_health_probe_signature('$timestamp','$body','$signature');" | tail -n 1)
[[ "$verified" == t ]] || { echo 'Valid independent health probe signature was rejected.'; exit 1; }
replayed=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.baran_verify_homscard_health_probe_signature('$timestamp','$body','$signature');" | tail -n 1)
[[ "$replayed" == f ]] || { echo 'Health probe signature replay was accepted.'; exit 1; }
bad_timestamp="${timestamp:0:9}x"
malformed_timestamp=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,false); select public.baran_verify_homscard_health_probe_signature('$bad_timestamp','$body','$signature');" | tail -n 1)
[[ "$malformed_timestamp" == f ]] || { echo 'Health probe accepted a timestamp with a trailing suffix.'; exit 1; }
bad_signature="${signature:0:63}z"
malformed_signature=$("${PSQL[@]}" -At -c "select set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,false); select public.baran_verify_homscard_health_probe_signature('$timestamp','$body','$bad_signature');" | tail -n 1)
[[ "$malformed_signature" == f ]] || { echo 'Health probe accepted a signature with a trailing suffix.'; exit 1; }
echo 'PASS: health probe rejects replay and non-canonical timestamp/signature lengths.'

disabled=$(claim)
grep -q '"reason": "probe_disabled"' <<<"$disabled" || { echo "Disabled-by-default gate failed: $disabled"; exit 1; }
echo 'PASS: probe is disabled by default and claim does not issue work.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_enabled=true;" >/dev/null
claim_a_file=$(mktemp); claim_b_file=$(mktemp)
claim >"$claim_a_file" & a=$!
claim >"$claim_b_file" & b=$!
wait "$a"; wait "$b"
claims="$(cat "$claim_a_file" "$claim_b_file")"
count=$(grep -c '"claimed": true' <<<"$claims" || true)
[[ "$count" == 1 ]] || { echo "Expected one fenced claim, got $count"; cat "$claim_a_file" "$claim_b_file"; exit 1; }
token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' "$claim_a_file" "$claim_b_file" | head -n 1)
[[ "${#token}" == 64 ]] || { echo 'Claim token is not 256-bit hex.'; exit 1; }
echo 'PASS: concurrent health claims admit exactly one worker with a 256-bit token.'

healthy=$(commit_result "$token" healthy 200 '')
grep -q '"recorded": true' <<<"$healthy" || { echo "Healthy result failed: $healthy"; exit 1; }
row=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_error,last_health_check_at IS NOT NULL FROM private.baran_supplier_api_configs")
[[ "$row" == "ready|رصيد المورد أقل من الحد المحدد|t" ]] || { echo "Health success failed to preserve low-balance warning: $row"; exit 1; }
echo 'PASS: healthy result updates health state without erasing low-balance warning.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
rate_claim=$(claim); rate_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$rate_claim")
before=$("${PSQL[@]}" -At -c "SELECT last_health_check_at::text FROM private.baran_supplier_api_configs")
rate=$(commit_result "$rate_token" rate_limited 429 '' 99999)
grep -q '"recorded": true' <<<"$rate" || { echo "429 result failed: $rate"; exit 1; }
rate_row=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text='$before',health_probe_retry_after_until>clock_timestamp(),health_probe_retry_after_until<=clock_timestamp()+interval '1 hour'+interval '5 seconds' FROM private.baran_supplier_api_configs")
[[ "$rate_row" == "ready|t|t|t" ]] || { echo "429 changed readiness/timestamp or missed bounded backoff: $rate_row"; exit 1; }
echo 'PASS: HTTP 429 preserves readiness and successful timestamp; Retry-After is capped at one hour.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_retry_after_until=NULL,health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
failure_claim=$(claim); failure_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$failure_claim")
failure=$(commit_result "$failure_token" upstream_unavailable 503 supplier_http_5xx)
grep -q '"connection_status": "offline"' <<<"$failure" || { echo "Upstream failure did not set offline: $failure"; exit 1; }
row=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_error FROM private.baran_supplier_api_configs")
[[ "$row" == "offline|رصيد المورد أقل من الحد المحدد" ]] || { echo "Upstream failure overwrote low-balance warning: $row"; exit 1; }
echo 'PASS: real upstream failure marks offline while preserving low-balance warning precedence.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET connection_status='ready',last_health_check_at='2026-12-21 10:00:00+00',health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
local_claim=$(claim); local_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$local_claim")
before=$( "${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
local_result=$(commit_result "$local_token" local_error  '' invalid_health_endpoint)
grep -q '"recorded": true' <<<"$local_result" || { echo "Local error was not recorded: $local_result"; exit 1; }
after=$( "${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
[[ "$before" == "$after" ]] || { echo "Local error changed supplier readiness/health timestamp: $before -> $after"; exit 1; }
echo 'PASS: local configuration errors preserve supplier readiness and last successful health timestamp.'

# Supplier-side rejection means the endpoint responded; do not mark the supplier offline.
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
auth_claim=$(claim); auth_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$auth_claim")
before=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
auth_result=$(commit_result "$auth_token" upstream_degraded 401 supplier_auth_rejected)
grep -q '"recorded": true' <<<"$auth_result" || { echo "Authentication diagnostic was not recorded: $auth_result"; exit 1; }
after=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
[[ "$before" == "$after" ]] || { echo "Authentication rejection changed supplier readiness/health timestamp: $before -> $after"; exit 1; }
echo 'PASS: supplier authentication rejection is diagnostic-only and preserves readiness and last successful health timestamp.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
payload_claim=$(claim); payload_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$payload_claim")
before=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
payload_result=$(commit_result "$payload_token" upstream_degraded 200 invalid_profile_payload)
grep -q '"recorded": true' <<<"$payload_result" || { echo "Invalid profile diagnostic was not recorded: $payload_result"; exit 1; }
after=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
[[ "$before" == "$after" ]] || { echo "Invalid profile payload changed supplier readiness/health timestamp: $before -> $after"; exit 1; }
echo 'PASS: invalid profile payload is diagnostic-only and preserves readiness and last successful health timestamp.'
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET connection_status='ready',last_health_check_at='2026-12-21 10:00:00+00',health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
signing_claim=$(claim); signing_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$signing_claim")
before=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
signing_result=$(commit_result "$signing_token" local_error '' supplier_request_signing_failed)
grep -q '"recorded": true' <<<"$signing_result" || { echo "Supplier signing failure was not recorded: $signing_result"; exit 1; }
after=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text FROM private.baran_supplier_api_configs")
[[ "$before" == "$after" ]] || { echo "Signing diagnostic changed supplier readiness/health timestamp: $before -> $after"; exit 1; }
echo 'PASS: supplier request signing failures preserve readiness and last successful health timestamp.'

"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes';" >/dev/null
stale_claim=$(claim); stale_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$stale_claim")
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_lease_expires_at=clock_timestamp()-interval '1 second';" >/dev/null
events_before=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
if commit_result "$stale_token" healthy 200 '' >/dev/null 2>&1; then echo 'Expired health claim was accepted.'; exit 1; fi
events_after=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
[[ "$events_before" == "$events_after" ]] || { echo 'Stale claim wrote a health event.'; exit 1; }
echo 'PASS: expired claim is rejected with zero health-event writes.'

# Disabling the probe after claim must release the lease without persisting a result.
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_enabled=true,health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes',connection_status='ready',last_health_check_at='2026-12-21 10:00:00+00',last_error='keep this diagnostic';" >/dev/null
disable_claim=$(claim); disable_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$disable_claim")
disable_before=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text,last_error FROM private.baran_supplier_api_configs")
disable_events_before=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_enabled=false;" >/dev/null
disable_result=$(commit_result "$disable_token" healthy 200 '')
grep -q '"recorded": false' <<<"$disable_result" && grep -q '"reason": "probe_disabled_during_flight"' <<<"$disable_result" || { echo "Disable-during-flight was not rejected: $disable_result"; exit 1; }
disable_after=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text,last_error FROM private.baran_supplier_api_configs")
disable_events_after=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
disable_claim_released=$("${PSQL[@]}" -At -c "SELECT health_probe_claim_token IS NULL AND health_probe_lease_expires_at IS NULL FROM private.baran_supplier_api_configs")
[[ "$disable_before" == "$disable_after" && "$disable_events_before" == "$disable_events_after" && "$disable_claim_released" == t ]] || {
  echo "Disable-during-flight changed health state or retained claim: $disable_before -> $disable_after"; exit 1;
}
echo 'PASS: disabling the probe in flight releases the claim without health writes.'

# Deactivating the supplier after claim must have the same fail-closed behavior.
"${PSQL[@]}" -c "UPDATE private.baran_supplier_api_configs SET health_probe_enabled=true,health_probe_last_attempt_at=clock_timestamp()-interval '6 minutes'; UPDATE public.suppliers SET is_active=true;" >/dev/null
inactive_claim=$(claim); inactive_token=$(sed -n 's/.*"claim_token": "\([0-9a-f]*\)".*/\1/p' <<<"$inactive_claim")
inactive_before=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text,last_error FROM private.baran_supplier_api_configs")
inactive_events_before=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
"${PSQL[@]}" -c "UPDATE public.suppliers SET is_active=false;" >/dev/null
inactive_result=$(commit_result "$inactive_token" healthy 200 '')
grep -q '"recorded": false' <<<"$inactive_result" && grep -q '"reason": "supplier_inactive_during_probe"' <<<"$inactive_result" || { echo "Inactive-supplier flight was not rejected: $inactive_result"; exit 1; }
inactive_after=$("${PSQL[@]}" -At -F '|' -c "SELECT connection_status,last_health_check_at::text,last_error FROM private.baran_supplier_api_configs")
inactive_events_after=$("${PSQL[@]}" -At -c "SELECT count(*) FROM private.baran_supplier_events")
inactive_claim_released=$("${PSQL[@]}" -At -c "SELECT health_probe_claim_token IS NULL AND health_probe_lease_expires_at IS NULL FROM private.baran_supplier_api_configs")
[[ "$inactive_before" == "$inactive_after" && "$inactive_events_before" == "$inactive_events_after" && "$inactive_claim_released" == t ]] || {
  echo "Inactive-supplier flight changed health state or retained claim: $inactive_before -> $inactive_after"; exit 1;
}
echo 'PASS: supplier deactivation in flight releases the claim without health writes.'

acl=$("${PSQL[@]}" -At -c "SELECT has_function_privilege('service_role','public.baran_homscard_health_probe_claim()','EXECUTE') AND NOT has_function_privilege('authenticated','public.baran_homscard_health_probe_claim()','EXECUTE') AND NOT has_function_privilege('anon','public.baran_homscard_health_probe_claim()','EXECUTE')")
[[ "$acl" == t ]] || { echo 'Health probe claim RPC ACL is not service-role-only.'; exit 1; }
echo 'PASS: claim RPC is service-role-only.'
acl=$("${PSQL[@]}" -At -c "SELECT has_function_privilege('service_role','public.baran_verify_homscard_health_probe_signature(text,text,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.baran_verify_homscard_health_probe_signature(text,text,text)','EXECUTE') AND NOT has_function_privilege('anon','public.baran_verify_homscard_health_probe_signature(text,text,text)','EXECUTE')")
[[ "$acl" == t ]] || { echo 'Health probe signature RPC ACL is not service-role-only.'; exit 1; }
echo 'PASS: signature verifier is service-role-only.'
replay_acl=$("${PSQL[@]}" -At -c "SELECT relrowsecurity AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','SELECT') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','INSERT') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','UPDATE') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','DELETE') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','TRUNCATE') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','REFERENCES') AND NOT has_table_privilege('service_role','private.baran_homscard_health_probe_replays','TRIGGER') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','SELECT') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','INSERT') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','UPDATE') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','DELETE') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','TRUNCATE') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','REFERENCES') AND NOT has_table_privilege('anon','private.baran_homscard_health_probe_replays','TRIGGER') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','SELECT') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','INSERT') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','UPDATE') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','DELETE') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','TRUNCATE') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','REFERENCES') AND NOT has_table_privilege('authenticated','private.baran_homscard_health_probe_replays','TRIGGER') FROM pg_class WHERE oid='private.baran_homscard_health_probe_replays'::regclass")
[[ "$replay_acl" == t ]] || { echo 'Replay ledger is not RLS-enabled and inaccessible to API roles.'; exit 1; }
echo 'PASS: replay ledger has RLS enabled and no direct API-role table access.'

acl=$("${PSQL[@]}" -At -c "SELECT has_function_privilege('service_role','public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer)','EXECUTE') AND NOT has_function_privilege('authenticated','public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer)','EXECUTE') AND NOT has_function_privilege('anon','public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer)','EXECUTE')")
[[ "$acl" == t ]] || { echo 'Health probe commit RPC ACL is not service-role-only.'; exit 1; }
echo 'PASS: commit RPC is service-role-only.'

definer_config=$("${PSQL[@]}" -At -c "SELECT count(*)=3 AND bool_and(prosecdef AND coalesce(proconfig,ARRAY[]::text[]) @> ARRAY['search_path=' || chr(34) || chr(34)]) FROM pg_proc WHERE oid IN ('public.baran_verify_homscard_health_probe_signature(text,text,text)'::regprocedure,'public.baran_homscard_health_probe_claim()'::regprocedure,'public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer)'::regprocedure)")
[[ "$definer_config" == t ]] || { echo 'A health probe RPC is missing SECURITY DEFINER or an empty search_path.'; exit 1; }
echo 'PASS: all three health probe RPCs are SECURITY DEFINER with an empty search_path.'


owner_check=$("${PSQL[@]}" -At -c "SELECT count(*)=3 AND bool_and(pg_get_userbyid(proowner)='postgres') FROM pg_proc WHERE oid IN ('public.baran_verify_homscard_health_probe_signature(text,text,text)'::regprocedure,'public.baran_homscard_health_probe_claim()'::regprocedure,'public.baran_homscard_health_probe_commit(uuid,text,text,integer,text,integer)'::regprocedure)")
[[ "$owner_check" == t ]] || { echo 'A SECURITY DEFINER health probe RPC is not owned by postgres.'; exit 1; }
echo 'PASS: all SECURITY DEFINER RPCs are owned by the trusted postgres migration role.'

echo 'ALL HEALTH PROBE POSTGRESQL ASSERTIONS PASSED.'
