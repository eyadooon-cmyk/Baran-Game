/**
 * Isolated writer for the private HomsCard evidence store.
 *
 * Calls only the narrow public SECURITY INVOKER RPC. It never uses direct
 * table inserts, never returns raw database errors, and performs no financial
 * or supplier action. This module is not imported by the live order gateway.
 */
const RPC_NAME = "baran_homscard_evidence_ingest";

export async function insertHomsCardEvidenceViaRpc(admin, candidate) {
  if (!admin || typeof admin.rpc !== "function" ||
      !candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: false, reason: "invalid_rpc_input" };
  }

  let result;
  try {
    result = await admin.rpc(RPC_NAME, { p_candidate: candidate });
  } catch {
    return { ok: false, reason: "ingest_rpc_failed" };
  }

  if (result?.error) {
    // Do not echo provider/database error details or candidate contents.
    return { ok: false, reason: "ingest_rpc_failed" };
  }
  if (result?.data === "inserted" || result?.data === "duplicate") {
    return { ok: true, outcome: result.data };
  }
  return { ok: false, reason: "unexpected_ingest_rpc_result" };
}
