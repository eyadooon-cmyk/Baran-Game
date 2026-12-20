import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const sourcePath = resolve("supabase/functions/baran-owner-wallet/index.ts");

test("owner gateway authenticates the bearer token before checking owner identity", async () => {
  const source = await readFile(sourcePath, "utf8");
  const auth = source.indexOf("userClient.auth.getUser(token)");
  const ownerGuard = source.indexOf("if (user.id !== OWNER_ID)");
  const rpc = source.indexOf('admin.rpc("baran_owner_wallet_gateway"');

  assert.ok(auth >= 0, "must validate the bearer token with Supabase Auth");
  assert.ok(ownerGuard > auth, "owner identity check must happen after Auth validation");
  assert.ok(rpc > ownerGuard, "no privileged RPC may run before owner validation");
  assert.match(source, /const OWNER_ID\s*=\s*"7c6f69ed-7786-43ce-b340-78c4c1f9a4d7"/);
  assert.match(source, /p_actor_id:\s*user\.id/);
});

test("owner gateway rejects missing, invalid, and non-owner sessions before privileged RPC", async () => {
  const source = await readFile(sourcePath, "utf8");
  const auth = source.indexOf("userClient.auth.getUser(token)");
  const invalidSession = source.indexOf('if (authError || !user) return json({ error: "Invalid session" }, 401)');
  const nonOwner = source.indexOf('if (user.id !== OWNER_ID) return json({ error: "هذه الخدمة متاحة لمالك المتجر فقط." }, 403)');
  const rpc = source.indexOf('admin.rpc("baran_owner_wallet_gateway"');

  assert.ok(invalidSession > auth && invalidSession < rpc);
  assert.ok(nonOwner > invalidSession && nonOwner < rpc);
  assert.match(source, /if \(!authHeader\.startsWith\("Bearer "\)\) return json\(\{ error: "Authentication required" \}, 401\)/);
});

test("owner identity is not sourced from request payload or user metadata", async () => {
  const source = await readFile(sourcePath, "utf8");
  assert.doesNotMatch(source, /payload\.(?:actor_id|owner_id|role|app_role)/i);
  assert.doesNotMatch(source, /user\.app_metadata|user\.user_metadata/);
});
