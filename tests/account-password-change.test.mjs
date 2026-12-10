import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../account-security.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = source.indexOf("async function changeAccountPassword()");
const end = source.indexOf("\n}\n", start);
assert.notEqual(start, -1, "password-change handler must exist");
assert.notEqual(end, -1, "password-change handler must be complete");
const handler = source.slice(start, end + 2);

test("password change verifies the current password through Supabase updateUser", () => {
  assert.match(handler, /sb\.auth\.updateUser\(\{current_password:current,password:next\}\)/);
  assert.doesNotMatch(handler, /signInWithPassword/);
});

test("password change never labels every auth failure as an incorrect current password", () => {
  assert.doesNotMatch(handler, /كلمة المرور الحالية غير صحيحة/);
  assert.match(handler, /if\(error\)throw error/);
});

test("password change retains confirmation, policy and leaked-password checks", () => {
  assert.match(handler, /passwordMeetsPolicy\(next\)/);
  assert.match(handler, /next!==confirmNext/);
  assert.match(handler, /checkPasswordExposure\(next\)/);
  assert.match(handler, /current_password:current/);
});


test("password change loads a Supabase JS version that supports current_password", () => {
  assert.match(html, /@supabase\/supabase-js@2\.102\.0\/dist\/umd\/supabase\.js/);
  assert.equal((html.match(/@supabase\/supabase-js@2\.102\.0\/dist\/umd\/supabase\.js/g) || []).length, 3);
});
