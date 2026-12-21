import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizeHomsCardCatalog } from "../_shared/homscard-catalog-contract.mjs";
import { planHomsCardImport } from "../_shared/homscard-full-import-policy.mjs";
import { isEligibleHomsCardAutoCostMapping } from "../_shared/homscard-cost-sync-policy.mjs";
import { inspectHomsCardMappedProductBatch, selectHomsCardMappedRecoverySkus } from "../_shared/homscard-catalog-recovery-policy.mjs";

const allowedOrigin = "https://baran-game.pages.dev";
const ALLOWED_ORIGINS = new Set([
  allowedOrigin,
  "https://feat-homscard-full-catalog-i.baran-game.pages.dev",
]);
const headers = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

function homscardHmacTimestamp(): string {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(Math.floor(Date.now() / 1000) - (random[0] % 240));
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function signHmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}
async function hashJson(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}
function stableJson(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const responseOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : allowedOrigin;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Access-Control-Allow-Origin": responseOrigin },
  });
  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: { ...headers, "Access-Control-Allow-Origin": responseOrigin } });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const apiToken = Deno.env.get("HOMSCARD_API_TOKEN");
  const hmacSecret = Deno.env.get("HOMSCARD_HMAC_SECRET") ?? "";
  if (!url || !serviceKey || !anonKey || !apiToken) return json({ error: "Worker configuration unavailable" }, 503);

  const rawBody = await req.text();
  let body: any;
  try { body = rawBody ? JSON.parse(rawBody) : null; }
  catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || !["cron", "admin"].includes(body.source)) {
    return json({ error: "Invalid worker payload" }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (body.source === "cron") {
    const timestamp = req.headers.get("x-baran-timestamp") ?? "";
    const signature = req.headers.get("x-baran-signature") ?? "";
    const { data: valid, error: verifyError } = await admin.rpc(
      "baran_verify_homscard_catalog_signature",
      { p_timestamp: timestamp, p_body: rawBody, p_signature: signature },
    );
    if (verifyError || valid !== true) return json({ error: "Unauthorized" }, 401);
  } else {
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return json({ error: "Authentication required" }, 401);
    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
    const { data: isAdmin, error: adminError } = await admin.rpc("admin_is_user", { p_user_id: authData.user.id });
    if (adminError || isAdmin !== true) return json({ error: "Administrator access required" }, 403);

    if (body.action === "status") {
      const rawSearch = String(body.search ?? "").trim().slice(0, 80);
      const search = rawSearch.replace(/[^0-9A-Za-z\u0600-\u06FF _-]/g, "").trim();
      const eventType = String(body.event_type ?? "").trim();
      const offset = Number.isInteger(body.offset) ? Math.max(0, Math.min(body.offset, 10000)) : 0;
      const limit = Number.isInteger(body.limit) ? Math.max(1, Math.min(body.limit, 50)) : 30;
      if (eventType && !/^[a-z][a-z0-9_]{0,63}$/.test(eventType)) return json({ error: "Invalid event type filter" }, 400);
      const latestQuery = admin.from("baran_homscard_catalog_sync_runs")
        .select("id,status,product_count,added_count,changed_count,removed_count,duration_ms,error_message,started_at,completed_at")
        .order("started_at", { ascending: false }).limit(1).maybeSingle();
      const countQuery = admin.from("baran_homscard_catalog_cache")
        .select("product_id", { count: "exact", head: true }).eq("is_present", true);
      let eventsQuery = admin.from("baran_homscard_catalog_change_events")
        .select("id,product_id,product_name,event_type,old_value,new_value,detected_at", { count: "exact" })
        .order("detected_at", { ascending: false }).range(offset, offset + limit - 1);
      if (eventType) eventsQuery = eventsQuery.eq("event_type", eventType);
      if (search) eventsQuery = eventsQuery.or("product_id.ilike.%" + search + "%,product_name.ilike.%" + search + "%");
      const [{ data: latest, error: latestError }, { count, error: countError }, { data: events, error: eventsError, count: eventsCount }] = await Promise.all([
        latestQuery, countQuery, eventsQuery,
      ]);
      if (latestError || countError || eventsError) return json({ error: "Unable to load catalog sync status" }, 500);
      return json({ success: true, latest: latest ?? null, present_count: count ?? 0, events: events ?? [],
        events_count: eventsCount ?? 0, events_offset: offset, events_limit: limit,
        schedule: "*/30 * * * *", schedule_label: "كل 30 دقيقة" });
    }
  }

  const started = Date.now();
  const { data: run, error: runInsertError } = await admin.from("baran_homscard_catalog_sync_runs")
    .insert({ status: "running", source: body.source }).select("id").single();
  if (runInsertError || !run?.id) {
    console.error("HOMSCARD_CATALOG_RUN_CREATE_FAILED", runInsertError?.message ?? "missing run id");
    return json({ error: "Unable to start catalog sync" }, 500);
  }

  try {
    const path = "/reseller/products.php";
    const requestHeaders: Record<string, string> = { "api-token": apiToken, "Accept": "application/json" };
    if (hmacSecret) {
      const ts = homscardHmacTimestamp();
      requestHeaders["X-Timestamp"] = ts;
      requestHeaders["X-Signature"] = await signHmac(hmacSecret, ts + "\nGET\n" + path + "\n");
    }
    const response = await fetch("https://homscard.com" + path, {
      method: "GET", headers: requestHeaders, signal: AbortSignal.timeout(25000),
    });
    const raw = await response.text();
    let payload: any;
    try { payload = raw ? JSON.parse(raw) : null; }
    catch { throw new Error("Supplier returned invalid JSON"); }
    if (!response.ok || payload?.status !== "OK" || !Array.isArray(payload?.data) || payload.data.length < 1) {
      throw new Error("Supplier catalog response was not a complete successful catalog");
    }
    if (payload.data.length > 10000) throw new Error("Supplier catalog exceeded the safety limit");

    const catalogProducts = normalizeHomsCardCatalog(payload);
    // The bulk catalog is authoritative for ordinary sync. A missing row is NOT proof
    // of deletion: recover only previously cached, active preferred mappings through
    // the same per-product read endpoint used by checkout before refreshing their cache.
    const products = [...catalogProducts];

    const { data: existing, error: existingError } = await admin.from("baran_homscard_catalog_cache")
      .select("product_id,product_name,product_data,content_hash,is_present,first_seen_at,last_changed_at").limit(10000);
    if (existingError) throw new Error("Unable to compare the previous catalog");
    const old = new Map((existing ?? []).map((r: any) => [String(r.product_id), r]));

    let recoveredMappedProducts = 0;
    let recoveryCandidateCount = 0;
    const recoveryFailureCounts = {
      http_status: 0,
      invalid_json: 0,
      provider_status: 0,
      data_missing: 0,
      exact_sku_missing: 0,
      invalid_row_type: 0,
      invalid_name: 0,
      invalid_price: 0,
      invalid_expected_sku: 0,
      normalization_error: 0,
      duplicate_sku: 0,
      network_error: 0,
    };
    const { data: fallbackSupplier, error: fallbackSupplierError } = await admin.from("suppliers")
      .select("id,is_active").eq("name", "HomsCard").maybeSingle();
    if (fallbackSupplierError) throw new Error("Unable to identify HomsCard for mapped-product verification");
    if (fallbackSupplier?.id && fallbackSupplier.is_active === true) {
      const { data: fallbackMappings, error: fallbackMappingsError } = await admin.from("supplier_products")
        .select("product_id,supplier_sku,is_preferred").eq("supplier_id", fallbackSupplier.id).eq("is_preferred", true);
      if (fallbackMappingsError) throw new Error("Unable to load preferred HomsCard mappings for recovery");
      const fallbackProductIds = [...new Set((fallbackMappings ?? []).map((m: any) => m.product_id).filter(Boolean))];
      const { data: fallbackLocalProducts, error: fallbackLocalError } = fallbackProductIds.length
        ? await admin.from("products").select("id,is_active,catalog_visible").in("id", fallbackProductIds)
        : { data: [], error: null };
      if (fallbackLocalError) throw new Error("Unable to validate locally approved HomsCard mappings");
      const missingMappedSkus = selectHomsCardMappedRecoverySkus({
        mappings: fallbackMappings ?? [],
        localProducts: fallbackLocalProducts ?? [],
        bulkProducts: catalogProducts,
        cachedProducts: existing ?? [],
        limit: 20,
      });
      recoveryCandidateCount = missingMappedSkus.length;

      // HomsCard documents products_id as a comma-separated SKU filter.
      // Batch the bounded candidates in one read-only request; accept only exact IDs.
      if (missingMappedSkus.length) {
        const detailPath = "/products.php?products_id=" + missingMappedSkus.join(",");
        try {
          const detailHeaders: Record<string, string> = { "api-token": apiToken, "Accept": "application/json" };
          if (hmacSecret) {
            const detailTimestamp = homscardHmacTimestamp();
            detailHeaders["X-Timestamp"] = detailTimestamp;
            detailHeaders["X-Signature"] = await signHmac(hmacSecret,
              detailTimestamp + "\nGET\n/reseller" + detailPath + "\n");
          }
          const detailResponse = await fetch("https://homscard.com/reseller" + detailPath, {
            method: "GET", headers: detailHeaders, signal: AbortSignal.timeout(20000),
          });
          if (!detailResponse.ok) {
            recoveryFailureCounts.http_status += missingMappedSkus.length;
          } else {
            const detailRaw = await detailResponse.text();
            let detailPayload: any;
            let detailJsonOk = true;
            try { detailPayload = detailRaw ? JSON.parse(detailRaw) : null; }
            catch {
              detailJsonOk = false;
              recoveryFailureCounts.invalid_json += missingMappedSkus.length;
            }
            if (detailJsonOk) {
              const inspected = inspectHomsCardMappedProductBatch(detailPayload, missingMappedSkus);
              for (const product of inspected.products) {
                products.push(product);
                recoveredMappedProducts++;
              }
              for (const [reason, count] of Object.entries(inspected.failureCounts)) {
                if (Object.prototype.hasOwnProperty.call(recoveryFailureCounts, reason)) {
                  recoveryFailureCounts[reason as keyof typeof recoveryFailureCounts] += count;
                } else {
                  recoveryFailureCounts.normalization_error += count;
                }
              }
            }
          }
        } catch {
          recoveryFailureCounts.network_error += missingMappedSkus.length;
          console.error("HOMSCARD_MAPPED_SKU_BATCH_RECOVERY_FAILED", {
            candidate_count: missingMappedSkus.length,
          });
        }
      }
    }
    const ids = products.map((product) => product.id);
    const now = new Date().toISOString();
    const rows = [];
    const changeEvents: any[] = [];
    let added = 0, changed = 0;
    const event = (product: any, eventType: string, oldValue: unknown, newValue: unknown) => {
      changeEvents.push({ sync_run_id: run.id, product_id: product.id, product_name: product.name,
        event_type: eventType, old_value: oldValue ?? null, new_value: newValue ?? null, detected_at: now });
    };
    for (const product of products) {
      const contentHash = await hashJson(product.data);
      const previous: any = old.get(product.id);
      const before = previous?.product_data ?? null;
      if (!previous) {
        added++;
        event(product, "product_added", null, { price: product.data.price, available: product.data.available, category: product.data.category });
      } else {
        if (previous.is_present === false) event(product, "product_returned", null, { price: product.data.price, available: product.data.available });
        if (before && Number(before.price) !== Number(product.data.price)) {
          event(product, "supplier_price_changed", { price: before.price }, { price: product.data.price });
        }
        if (before && before.available !== product.data.available) {
          event(product, "availability_changed", { available: before.available }, { available: product.data.available });
        }
        const detailBefore = before ? { name: before.name, category: before.category, product_type: before.product_type,
          qty_values: before.qty_values, params: before.params, image: before.image, description: before.description } : null;
        const detailAfter = { name: product.data.name, category: product.data.category, product_type: product.data.product_type,
          qty_values: product.data.qty_values, params: product.data.params, image: product.data.image, description: product.data.description };
        if (before && stableJson(detailBefore) !== stableJson(detailAfter)) {
          event(product, "product_details_changed", detailBefore, detailAfter);
        }
        if (previous.content_hash !== contentHash || previous.is_present === false) changed++;
      }
      rows.push({
        product_id: product.id, product_name: product.name, product_data: product.data,
        content_hash: contentHash, is_present: true,
        first_seen_at: previous?.first_seen_at ?? now, last_seen_at: now,
        last_changed_at: !previous || previous.content_hash !== contentHash ? now : (previous.last_changed_at ?? now),
      });
    }
    for (let offset = 0; offset < rows.length; offset += 100) {
      const { error } = await admin.from("baran_homscard_catalog_cache")
        .upsert(rows.slice(offset, offset + 100), { onConflict: "product_id" });
      if (error) throw new Error("Unable to save the supplier catalog");
    }
    // Full import is an atomic, service-role-only RPC. It creates hidden, inactive
    // local identities and non-preferred mappings; it never opens checkout or reprices.
    const { data: importSupplier, error: importSupplierError } = await admin
      .from("suppliers").select("id").eq("name", "HomsCard").maybeSingle();
    if (importSupplierError || !importSupplier?.id) {
      throw new Error("Unable to identify HomsCard for full catalog import");
    }
    const importPlan = planHomsCardImport(products);
    const { data: importResult, error: importError } = await admin.rpc("baran_import_homscard_catalog", {
      p_supplier_id: importSupplier.id,
      p_products: importPlan,
    });
    if (importError) {
      console.error("HOMSCARD_FULL_IMPORT_FAILED", importError.message);
      throw new Error("Full HomsCard catalog import failed; cache snapshot was retained");
    }

    const present = new Set(ids);
    // A single successful-looking bulk response can still be partial. Keep prior cache
    // state for every omitted SKU; stale rows are already excluded by the storefront's
    // last_seen_at freshness gate. Only a positively re-read mapped SKU is refreshed above.
    const missingFromSnapshot = (existing ?? [])
      .filter((r: any) => r.is_present === true && !present.has(String(r.product_id))).length;
    const removed = 0;

    // Sync only verified, already-priced HomsCard game and telecom mappings into supplier_products.
    // Wallet mappings stay excluded. Database triggers preserve upward-only customer pricing
    // and recalculate SYP with the current FX buffer.
    let mappedCostsUpdated = 0;
    let mappedCostsSkipped = 0;
    const { data: homscardSupplier, error: supplierLookupError } = await admin
      .from("suppliers").select("id").eq("name", "HomsCard").maybeSingle();
    if (supplierLookupError) throw new Error("Unable to identify the approved supplier");
    if (homscardSupplier?.id) {
      const { data: mappings, error: mappingsError } = await admin
        .from("supplier_products")
        .select("id,product_id,supplier_sku,unit_cost,currency,is_preferred")
        .eq("supplier_id", homscardSupplier.id)
        .eq("is_preferred", true)
        .eq("currency", "USD");
      if (mappingsError) throw new Error("Unable to load approved supplier product mappings");
      const productIds = [...new Set((mappings ?? []).map((m: any) => m.product_id).filter(Boolean))];
      const { data: localProducts, error: localProductsError } = productIds.length
        ? await admin.from("products").select("id,product_code,name,category,price_usd").in("id", productIds)
        : { data: [], error: null };
      if (localProductsError) throw new Error("Unable to validate local game and telecom products");
      const localById = new Map((localProducts ?? []).map((p: any) => [p.id, p]));
      const liveBySku = new Map<string, any>(catalogProducts.map((p: any): [string, any] => [String(p.id), p.data]));
      for (const mapping of mappings ?? []) {
        const sku = String(mapping.supplier_sku ?? "");
        const live = liveBySku.get(sku);
        const local: any = localById.get(mapping.product_id);
        const supplierCost = Number(live?.price);
        // No zero/missing/unavailable prices, unpriced local products, non-game
        // products, or ambiguous mappings are allowed to alter financial data.
        if (!/^\d{1,10}$/.test(sku) || !live || live.available !== true ||
            !Number.isFinite(supplierCost) || supplierCost <= 0 ||
            !local || !isEligibleHomsCardAutoCostMapping(local) || Number(local.price_usd) <= 0) {
          mappedCostsSkipped++;
          continue;
        }
        const previousCost = Number(mapping.unit_cost);
        if (Number.isFinite(previousCost) && Math.abs(previousCost - supplierCost) < 0.0000005) continue;
        const { error: costUpdateError } = await admin.from("supplier_products")
          .update({ unit_cost: supplierCost, currency: "USD", updated_at: now })
          .eq("id", mapping.id);
        if (costUpdateError) throw new Error("Unable to sync a verified supplier cost");
        mappedCostsUpdated++;
        changeEvents.push({
          sync_run_id: run.id,
          product_id: sku,
          product_name: local.name ?? live.name ?? ("منتج " + sku),
          event_type: "mapped_supplier_cost_updated",
          old_value: { unit_cost: Number.isFinite(previousCost) ? previousCost : null, currency: "USD" },
          new_value: { unit_cost: supplierCost, currency: "USD" },
          detected_at: now,
        });
      }
    }

    let changeEventsSaved = true;
    if (changeEvents.length) {
      const { error: eventError } = await admin.from("baran_homscard_catalog_change_events").insert(changeEvents);
      if (eventError) {
        changeEventsSaved = false;
        console.error("HOMSCARD_CHANGE_LOG_FAILED", eventError.message);
      }
    }
    const duration = Date.now() - started;
    const { error: finishError } = await admin.from("baran_homscard_catalog_sync_runs").update({
      status: "success", completed_at: new Date().toISOString(), product_count: rows.length,
      added_count: added, changed_count: changed, removed_count: removed, duration_ms: duration,
    }).eq("id", run.id);
    if (finishError) throw new Error("Unable to finalize catalog sync log");
    return json({ success: true, mode: "catalog_sync_and_full_import", product_count: rows.length,
      full_import: importResult ?? null,
      added, changed, removed, missing_from_snapshot: missingFromSnapshot,
      recovery_candidates: recoveryCandidateCount,
      recovered_mapped_products: recoveredMappedProducts,
      recovery_failed: Object.values(recoveryFailureCounts).reduce((sum, count) => sum + count, 0),
      recovery_failure_counts: recoveryFailureCounts,
      mapped_costs_updated: mappedCostsUpdated,
      mapped_costs_skipped: mappedCostsSkipped,
      change_events_saved: changeEventsSaved, change_events_count: changeEventsSaved ? changeEvents.length : 0,
      duration_ms: duration, checked_at: new Date().toISOString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    console.error("HOMSCARD_CATALOG_SYNC_FAILED", message.slice(0, 300));
    await admin.from("baran_homscard_catalog_sync_runs").update({
      status: "failed", completed_at: new Date().toISOString(),
      duration_ms: Date.now() - started, error_message: message.slice(0, 500),
    }).eq("id", run.id);
    return json({ error: "Catalog synchronization failed" }, 502);
  }
});
