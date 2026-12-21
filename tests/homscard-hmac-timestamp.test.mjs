import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { allocateHomsCardHmacTimestamp } from "../supabase/functions/_shared/homscard-hmac-timestamp.mjs";

const migration = await readFile(new URL("../supabase/migrations/20261222150000_add_homscard_hmac_timestamp_allocator.sql", import.meta.url), "utf8");

test("allocates a server-issued timestamp for the exact HomsCard method and route", async () => {
  let call;
  const value = await allocateHomsCardHmacTimestamp(async (name, args) => {
    call = { name, args };
    return { data: "1797854400" };
  }, "GET", "/reseller/products.php?available=1");
  assert.equal(value, "1797854400");
  assert.equal(call.name, "baran_allocate_homscard_hmac_timestamp");
  assert.deepEqual(call.args, { p_method: "GET", p_path: "/reseller/products.php?available=1" });
});

test("rejects invalid routes, unsupported methods, RPC errors and malformed timestamps", async () => {
  const rpc = async () => ({ data: String(Math.floor(Date.now() / 1000)) });
  await assert.rejects(() => allocateHomsCardHmacTimestamp(rpc, "DELETE", "/reseller/products.php"), TypeError);
  await assert.rejects(() => allocateHomsCardHmacTimestamp(rpc, "GET", "https://homscard.com/reseller/products.php"), TypeError);
  await assert.rejects(() => allocateHomsCardHmacTimestamp(async () => ({ error: new Error("denied") }), "GET", "/reseller/profile.php"), /ALLOCATION_FAILED/);
  await assert.rejects(() => allocateHomsCardHmacTimestamp(async () => ({ data: "1" }), "GET", "/reseller/profile.php"), /INVALID/);
});

test("SQL allocator is atomic per method/path and restricted to service_role", () => {
  assert.match(migration, /primary key \\(request_method, request_path\\)/i);
  assert.match(migration, /on conflict \\(request_method, request_path\\)/i);
  assert.match(migration, /greatest\\(state\\.last_timestamp \\+ 1, excluded\\.last_timestamp\\)/i);
  assert.match(migration, /v_timestamp > v_now \\+ 240/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /revoke all on function .* from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function .* to service_role/i);
});
