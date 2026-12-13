import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildProfileRequest, createHomsCardHmacTimestamp, normalizeHomsCardProfile,
  parseRetryAfterSeconds, persistBalanceSnapshot, readBoundedRequestText, readBoundedResponseText,
} from "../supabase/functions/baran-homscard-balance-poll/core.mjs";

const worker = await readFile(new URL("../supabase/functions/baran-homscard-balance-poll/index.ts", import.meta.url), "utf8");

test("profile parser accepts only successful non-negative configured-currency balances", () => {
  assert.deepEqual(normalizeHomsCardProfile({status:"OK",data:{balance:"18.7800",currency:"USD",discount:-1}}, "USD"), {balance:18.78,currency:"USD",discount:-1});
  assert.throws(()=>normalizeHomsCardProfile({status:"ERROR",data:{balance:10}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"-1"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"NaN"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:true}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:false}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:[1]}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"0x10"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"1e3"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"5",currency:"SYP"}},"USD"),TypeError);
});
test("profile request is pinned to HomsCard reseller profile over HTTPS",()=>{
  assert.deepEqual(buildProfileRequest("https://homscard.com/reseller","/profile.php"), {url:"https://homscard.com/reseller/profile.php",signingPath:"/reseller/profile.php"});
  assert.throws(()=>buildProfileRequest("http://homscard.com/reseller","/profile.php"),TypeError);
  assert.throws(()=>buildProfileRequest("https://evil.example/reseller","/profile.php"),TypeError);
  assert.throws(()=>buildProfileRequest("https://homscard.com:8443/reseller","/profile.php"),TypeError);
  assert.throws(()=>buildProfileRequest("https://homscard.com/reseller","/order.php"),TypeError);
});
test("Retry-After accepts seconds/date and is bounded",()=>{
  const now=Date.parse("2026-12-12T12:00:00Z");
  assert.equal(parseRetryAfterSeconds("120",now),120);
  assert.equal(parseRetryAfterSeconds("9000",now),3600);
  assert.equal(parseRetryAfterSeconds("bad",now),0);
  assert.equal(parseRetryAfterSeconds("Sat, 12 Dec 2026 12:02:00 GMT",now),120);
});
test("atomic success RPC receives the claim token and cannot write in two unfenced steps",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name,args)=>{calls.push({name,args});return {data:{success:true,status:"ok"}};},
    "supplier-1","claim-token-123456789012345",{balance:10,currency:"USD",discount:null},200);
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,"baran_supplier_commit_balance_poll_success");
  assert.equal(calls[0].args.p_claim_token,"claim-token-123456789012345");
  assert.equal(result.success,true);
  assert.doesNotMatch(worker,/baran_supplier_record_health_check|baran_supplier_record_balance\(/);
});
test("failed atomic success records failure with same claim token",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name,args)=>{calls.push({name,args});return name==="baran_supplier_commit_balance_poll_success"
    ? {error:{message:"lease expired"}} : {data:{recorded:true}};},
    "supplier-1","claim-token-123456789012345",{balance:10,currency:"USD",discount:null},200);
  assert.deepEqual(calls.map(x=>x.name),["baran_supplier_commit_balance_poll_success","baran_supplier_record_balance_failure"]);
  assert.equal(calls[1].args.p_claim_token,"claim-token-123456789012345");
  assert.equal(calls[1].args.p_transport_failed,false);
  assert.equal(result.failureRecorded,true);
});
test("thrown success and failure RPC errors are contained",async()=>{
  const result=await persistBalanceSnapshot(async(name)=>{if(name==="baran_supplier_commit_balance_poll_success") throw new Error("db reset"); throw new Error("logger down");},
    "supplier-1","claim-token-123456789012345",{balance:10,currency:"USD",discount:null},200);
  assert.equal(result.success,false);
  assert.equal(result.failureRecorded,false);
});
test("HomsCard HMAC timestamps remain within documented five-minute window",()=>{
  const now=1797119400;
  assert.equal(createHomsCardHmacTimestamp(now,0),String(now));
  assert.equal(createHomsCardHmacTimestamp(now,239),String(now-239));
  assert.equal(createHomsCardHmacTimestamp(now,240),String(now));
  assert.throws(()=>createHomsCardHmacTimestamp(now,-1),TypeError);
});
test("claim contract requires a fenced token before supplier work",()=>{
  assert.match(worker,/baran_homscard_balance_poll_claim/);
  assert.match(worker,/config\.claimed !== true/);
  assert.match(worker,/typeof config\.claim_token !== "string"/);
  assert.match(worker,/p_claim_token: config\.claim_token/);
});
test("local configuration failures do not falsely mark transport offline",()=>{
  assert.match(worker,/supplier_api_token_missing/);
  assert.match(worker,/invalid_supplier_profile_endpoint/);
  assert.doesNotMatch(worker,/recordHealthFailure/);
});
test("429 and upstream failures are recorded with bounded retry/transport classification",()=>{
  assert.match(worker,/parseRetryAfterSeconds/);
  assert.match(worker,/recordFailure\("rate_limited", response\.status, retryAfter, false\)/);
  assert.match(worker,/const transportFailed = response\.status === 408 \|\| response\.status === 425 \|\| response\.status >= 500/);
});
test("poll worker cannot dispatch or settle orders or modify wallets",()=>{
  assert.doesNotMatch(worker,/baran_supplier_prepare_order|baran_supplier_finalize_order|baran-order-gateway|wallet|orders\.insert/);
});
test("supplier profile requests do not forward credentials through redirects",()=>{
  const fetchBlock=worker.match(/const response = await fetch\(request\.url, \{([^]*?)\n    \}\);/)?.[1] ?? "";
  assert.match(fetchBlock,/redirect: "manual"/);
});


test("all poll failure writes are fenced and transport health changes only through the failure RPC",()=>{
  assert.match(worker,/p_claim_token: config\.claim_token/);
  assert.match(worker,/p_transport_failed: transportFailed/);
  assert.match(worker,/p_retry_after_seconds: retryAfterSeconds/);
  assert.doesNotMatch(worker,/admin\.rpc\("baran_supplier_record_health_check"/);
  assert.doesNotMatch(worker,/admin\.rpc\("baran_supplier_record_balance"/);
});


test("signed cron replay verification is completed before claim or supplier network access", () => {
  const verifyAt = worker.indexOf('admin.rpc("baran_verify_homscard_balance_signature"');
  const claimAt = worker.indexOf('admin.rpc("baran_homscard_balance_poll_claim"');
  const fetchAt = worker.indexOf("await fetch(request.url");
  assert.ok(verifyAt >= 0 && claimAt > verifyAt && fetchAt > claimAt);
  assert.match(worker, /p_timestamp: timestamp, p_body: rawBody, p_signature: signature/);
  assert.match(worker, /if \(!signatureValid\) return json\(\{ success: false, error: "Unauthorized" \}, 401\)/);
  assert.match(worker, /Signature verification unavailable/);
});

test("supplier HTTP call is gated by a successful claim and valid claim token", () => {
  const claimAt = worker.indexOf('admin.rpc("baran_homscard_balance_poll_claim"');
  const tokenGuardAt = worker.indexOf('config.claim_token.length < 20');
  const fetchAt = worker.indexOf("await fetch(request.url");
  assert.ok(claimAt >= 0 && tokenGuardAt > claimAt && fetchAt > tokenGuardAt);
  assert.match(worker, /if \(config.claimed !== true\)/);
  assert.match(worker, /typeof config.supplier_id !== "string"/);
});

test("worker fails closed when signature verification cannot be reached", () => {
  assert.match(worker, /if \(result.error\)[^]*?Signature verification unavailable/);
  assert.match(worker, /catch \(error\)[^]*?BARAN_HOMSCARD_BALANCE_SIGNATURE_CHECK_FAILED/);
  assert.match(worker, /return json\(\{ success: false, error: "Signature verification unavailable" \}, 503\)/);
});


test("supplier response reader enforces byte limit while streaming", async () => {
  const ok = new Response(new TextEncoder().encode('{"status":"OK"}'));
  assert.equal(await readBoundedResponseText(ok, 32), '{"status":"OK"}');
  const oversized = new Response(new Uint8Array(64).fill(65));
  await assert.rejects(() => readBoundedResponseText(oversized, 32), RangeError);
});

test("supplier response reader rejects oversized declared bodies before reading", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() { cancelled = true; },
    start(controller) { controller.enqueue(new Uint8Array([65])); },
  });
  const response = new Response(stream, { headers: { "Content-Length": "999999" } });
  await assert.rejects(() => readBoundedResponseText(response, 100), RangeError);
  assert.equal(cancelled, true);
});

test("supplier response reader rejects malformed UTF-8", async () => {
  const response = new Response(new Uint8Array([0xc3, 0x28]));
  await assert.rejects(() => readBoundedResponseText(response, 32), TypeError);
});


test("supplier response stream failures are distinguishable from invalid payloads", async () => {
  const stream = new ReadableStream({
    start(controller) { controller.error(new Error("connection reset")); },
  });
  const response = new Response(stream);
  await assert.rejects(
    () => readBoundedResponseText(response, 100),
    (error) => error?.name === "SupplierResponseStreamError",
  );
  assert.match(worker, /streamFailed \? "supplier_response_stream_failed"/);
  assert.match(worker, /response\.status, 0, streamFailed/);
});


test("worker pins HomsCard credentials to the configured api-token header", () => {
  assert.match(worker, /config\.auth_header_name !== "api-token"/);
  assert.match(worker, /\[config\.auth_header_name\]: String\(config\.auth_prefix/);
});


test("incoming cron payload is byte-limited before JSON parsing", async () => {
  const valid = new Request("https://example.test/poll", { method: "POST", body: '{"source":"cron"}' });
  assert.equal(await readBoundedRequestText(valid, 32), '{"source":"cron"}');
  const oversized = new Request("https://example.test/poll", { method: "POST", body: "A".repeat(64) });
  await assert.rejects(() => readBoundedRequestText(oversized, 32), RangeError);
});

test("incoming cron payload rejects malformed UTF-8", async () => {
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([0xc3, 0x28])); controller.close(); } });
  const request = new Request("https://example.test/poll", { method: "POST", body, duplex: "half" });
  await assert.rejects(() => readBoundedRequestText(request, 32), TypeError);
});
