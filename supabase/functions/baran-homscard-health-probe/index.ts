import { createClient } from "npm:@supabase/supabase-js@2";
import { createHealthProbeHandler } from "./worker.mjs";
import { readBoundedRequestText } from "../baran-homscard-balance-poll/core.mjs";

Deno.serve(createHealthProbeHandler({
  env: Deno.env,
  createClient,
  fetchImpl: fetch,
  cryptoImpl: crypto,
  readBoundedRequestText,
}));
