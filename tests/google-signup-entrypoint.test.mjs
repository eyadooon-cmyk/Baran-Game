import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("Google OAuth is offered on both login and account creation screens", () => {
  const signupStart = html.indexOf('<div id="signupScreen"');
  const signupEnd = html.indexOf('<div id="passwordRecoveryScreen"', signupStart);
  assert.notEqual(signupStart, -1);
  assert.notEqual(signupEnd, -1);
  const signupMarkup = html.slice(signupStart, signupEnd);
  assert.match(html, /id="googleLoginButton"[^>]*onclick="signInWithGoogle\(\)"/);
  assert.match(signupMarkup, /id="signupGoogleButton"[^>]*onclick="signInWithGoogle\(\)"/);
});

test("Google sign-up reuses the existing Google OAuth provider and active site redirect", () => {
  const start = html.indexOf("async function signInWithGoogle()");
  const end = html.indexOf("\n}", start);
  assert.notEqual(start, -1);
  const handler = html.slice(start, end);
  assert.match(handler, /provider:"google"/);
  assert.match(handler, /redirectTo:window\.BARAN_AUTH_REDIRECT_URL/);
  assert.match(handler, /signupGoogleButton/);
  assert.match(handler, /googleLoginButton/);
});

test("email registration and referral-code handling remain available", () => {
  assert.match(html, /async function signUp\(\)/);
  assert.match(html, /sb\.auth\.signUp\(/);
  assert.match(html, /referral_code/);
  assert.match(html, /id="signupSubmitButton"/);
});

test("email registration requires and stores the customer's full name", () => {
  const signupStart = html.indexOf('<div id="signupScreen"');
  const signupEnd = html.indexOf('<div id="passwordRecoveryScreen"', signupStart);
  const signupMarkup = html.slice(signupStart, signupEnd);
  assert.match(signupMarkup, /id="signupFullName"[^>]*autocomplete="name"/);
  const start = html.indexOf("async function signUp()");
  const end = html.indexOf("\n}", start);
  const handler = html.slice(start, end);
  assert.match(handler, /fullName\.length<2/);
  assert.match(handler, /data:\{full_name:fullName/);
});

test("new-user trigger stores auth metadata names and preserves existing names", () => {
  const migration = readFileSync(new URL("../supabase/migrations/20261224020000_capture_customer_names_on_signup.sql", import.meta.url), "utf8");
  assert.match(migration, /new\.raw_user_meta_data ->> 'full_name'/);
  assert.match(migration, /new\.raw_user_meta_data ->> 'name'/);
  assert.match(migration, /coalesce\(\\s*nullif\(btrim\(public\.profiles\.full_name\)/);
  assert.match(migration, /update public\.profiles as profile/);
  assert.match(migration, /auth_user\.raw_user_meta_data/);
});
