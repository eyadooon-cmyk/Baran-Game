import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildProfileRequest, createHomsCardHmacTimestamp, normalizeHomsCardProfile, parseRetryAfterSeconds, persistBalanceSnapshot } from "../supabase/functions/baran-homscard-balance-poll/core.mjs";
const worker = await readFile(new URL("../supabase/functions/baran-homscard-balance-poll/index.ts", import.meta.url), "utf8");

test("profile parser accepts only successful non-negative configured-currency balances", () => {
  assert.deepEqual(normalizeHomsCardProfile({status:"OK",data:{balance:"18.7800",currency:"USD",discount:-1}}, "USD"), {balance:18.78,currency:"USD",discount:-1});
  assert.throws(()=>normalizeHomsCardProfile({status:"ERROR",data:{balance:10}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"-1"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"NaN"}},"USD"),TypeError);
  assert.throws(()=>normalizeHomsCardProfile({status:"OK",data:{balance:"5",currency:"SYP"}},"USD"),TypeError);
});
test("profile request is pinned to HomsCard reseller profile over HTTPS",()=>{
  assert.deepEqual(buildProfileRequest("https://homscard.com/reseller","/profile.php"), {url:"https://homscard.com/reseller/profile.php",signingPath:"/reseller/profile.php"});
  assert.throws(()=>buildProfileRequest("http://homscard.com/reseller","/profile.php"),TypeError);
  assert.throws(()=>buildProfileRequest("https://evil.example/reseller","/profile.php"),TypeError);
  assert.throws(()=>buildProfileRequest("https://homscard.com/reseller","/order.php"),TypeError);
});
test("Retry-After accepts seconds/date and is bounded",()=>{
  const now=Date.parse("2026-12-12T12:00:00Z");
  assert.equal(parseRetryAfterSeconds("120",now),120);
  assert.equal(parseRetryAfterSeconds("9000",now),3600);
  assert.equal(parseRetryAfterSeconds("bad",now),0);
  assert.equal(parseRetryAfterSeconds("Sat, 12 Dec 2026 12:02:00 GMT",now),120);
});
test("persistence is sequential and records a durable event if health persistence fails",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name)=>{calls.push(name);return name==="baran_supplier_record_health_check"?{error:{message:"db unavailable"}}:{data:{success:true}};},"supplier-1",{balance:10,currency:"USD",discount:null},200);
  assert.deepEqual(calls,["baran_supplier_record_health_check","baran_supplier_record_balance_failure"]);
  assert.equal(result.success,false);assert.equal(result.failureRecorded,true);
});
test("persistence records failure after balance write failure without marking healthy transport offline",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name)=>{calls.push(name);if(name==="baran_supplier_record_balance")return {error:{message:"write failed"}};return {data:{success:true}};},"supplier-1",{balance:10,currency:"USD",discount:null},200);
  assert.deepEqual(calls,["baran_supplier_record_health_check","baran_supplier_record_balance","baran_supplier_record_balance_failure"]);
  assert.equal(result.success,false);assert.equal(result.stage,"balance_record");assert.equal(result.failureRecorded,true);
});
test("success writes health then balance and no concurrent RPCs",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name)=>{calls.push(name);return name==="baran_supplier_record_balance"?{data:{status:"ok"}}:{data:true};},"supplier-1",{balance:10,currency:"USD",discount:null},200);
  assert.deepEqual(calls,["baran_supplier_record_health_check","baran_supplier_record_balance"]);
  assert.equal(result.success,true);assert.equal(result.balanceResult.status,"ok");
  assert.doesNotMatch(worker,/Promise\.all/);
  assert.doesNotMatch(worker,/baran_supplier_prepare_order|baran_supplier_finalize_order|baran-order-gateway/);
});
test("thrown balance persistence errors are contained and never mark transport unhealthy",async()=>{
  const calls=[];
  const result=await persistBalanceSnapshot(async(name)=>{
    calls.push(name);
    if(name==="baran_supplier_record_balance") throw new Error("connection reset");
    if(name==="baran_supplier_record_balance_failure") throw new Error("failure logger unavailable");
    return {data:{success:true}};
  },"supplier-1",{balance:10,currency:"USD",discount:null},200);
  assert.deepEqual(calls,["baran_supplier_record_health_check","baran_supplier_record_balance","baran_supplier_record_balance_failure"]);
  assert.equal(result.success,false);
  assert.equal(result.stage,"balance_record");
  assert.equal(result.failureRecorded,false);
});
test("HomsCard HMAC timestamps remain within the documented five-minute window",()=>{
  const now=1797119400;
  assert.equal(createHomsCardHmacTimestamp(now,0),String(now));
  assert.equal(createHomsCardHmacTimestamp(now,239),String(now-239));
  assert.equal(createHomsCardHmacTimestamp(now,240),String(now));
  assert.throws(()=>createHomsCardHmacTimestamp(now,-1),TypeError);
});
test("local missing API credentials do not mark HomsCard transport offline",()=>{
  const block=worker.match(/if \(!apiToken\) \{([\s\S]*?)\n  \}/)?.[1] ?? "";
  assert.match(block,/recordFailure\("supplier_api_token_missing"/);
  assert.doesNotMatch(block,/recordHealthFailure/);
});
test("poll audit RPC failures are caught and do not escape the worker handler",()=>{
  assert.match(worker,/try \{\s*const result = await admin\.rpc\("baran_verify_homscard_balance_signature"/);
  assert.match(worker,/try \{\s*const result = await admin\.rpc\("baran_homscard_balance_poll_claim"/);
  assert.match(worker,/BARAN_HOMSCARD_BALANCE_FAILURE_RECORD_FAILED/);
  assert.match(worker,/BARAN_HOMSCARD_BALANCE_HEALTH_RECORD_FAILED/);
});

test("local endpoint configuration and invalid profile data never mark transport offline",()=>{
  assert.match(worker,/invalid_supplier_profile_endpoint/);
  const sizeBlock=worker.match(/if \(!raw \|\| raw\.length > 100000\) \{([\s\S]*?)\n    \}/)?.[1] ?? "";
  const jsonBlock=worker.match(/catch \{\n      await recordFailure\("invalid_profile_json"[\s\S]*?\n    \}/)?.[0] ?? "";
  const profileBlock=worker.match(/catch \{\n      const errorCode = String\([\s\S]*?\n    \}/)?.[0] ?? "";
  assert.doesNotMatch(sizeBlock,/recordHealthFailure/);
  assert.doesNotMatch(jsonBlock,/recordHealthFailure/);
  assert.doesNotMatch(profileBlock,/recordHealthFailure/);
});

test("local signing/runtime failures do not mark supplier transport offline",()=>{
  assert.match(worker,/let supplierTransportInFlight = false/);
  assert.match(worker,/supplierTransportInFlight = true;\s*const response = await fetch/);
  assert.match(worker,/supplierTransportInFlight = false;\s*if \(response\.status === 429\)/);
  assert.match(worker,/if \(supplierTransportInFlight\) await recordHealthFailure/);
  assert.match(worker,/supplierTransportInFlight \? "supplier_network_error" : "local_worker_error"/);
});
test("supplier auth and client HTTP errors do not mark transport offline",()=>{
  const block=worker.match(/if \(!response\.ok\) \{([\s\S]*?)\n    \}/)?.[1] ?? "";
  assert.match(block,/recordFailure\("supplier_http_" \+ response\.status/);
  assert.match(block,/response\.status === 408 \|\| response\.status === 425 \|\| response\.status >= 500/);
  assert.match(block,/if \(response\.status === 408 \|\| response\.status === 425 \|\| response\.status >= 500\) \{\s*await recordHealthFailure\(response\.status/);
});

test("supplier profile requests do not forward credentials through redirects",()=>{
  const fetchBlock=worker.match(/const response = await fetch\(request\.url, \{([\s\S]*?)\n    \}\);/)?.[1] ?? "";
  assert.match(fetchBlock,/redirect: "manual"/);
});
