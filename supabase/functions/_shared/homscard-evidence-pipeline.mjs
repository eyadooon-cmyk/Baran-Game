/**
 * Isolated composition seam for preparing (not persisting) HomsCard evidence.
 *
 * Sequence: exact read-only attempt lookup -> transport identity binding ->
 * evidence envelope -> existing-table row mapper.
 *
 * No insert/upsert, supplier request, settlement, wallet, refund, or dispatch.
 * This module is deliberately not imported by the live order gateway.
 */
import { resolveHomsCardAttemptIdentity } from "./homscard-readonly-attempt-identity.mjs";
import { bindHomsCardTransportEvidence } from "./homscard-evidence-binding.mjs";
import { buildHomsCardEvidenceEnvelope } from "./homscard-evidence-adapter.mjs";
import { mapHomsCardEvidenceToPersistence } from "./homscard-evidence-persistence-mapper.mjs";

export async function prepareHomsCardEvidencePersistenceCandidate(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, stage: "input", reason: "invalid_input" };
  }

  const identity = await resolveHomsCardAttemptIdentity(input.admin, {
    orderId: input.orderId,
    supplierId: input.supplierId,
    supplierUuid: input.supplierUuid,
  });
  if (!identity.ok) {
    return { ok: false, stage: "identity", reason: identity.reason };
  }

  const binding = bindHomsCardTransportEvidence({
    orderId: input.orderId,
    supplierId: input.supplierId,
    supplierAttemptId: identity.attemptId,
    supplierUuid: input.supplierUuid,
    requestMethod: input.requestMethod,
    requestPath: input.requestPath,
    transportResponse: input.transportResponse,
  });
  if (!binding.ok) {
    return { ok: false, stage: "binding", reason: binding.reason };
  }

  let envelope;
  try {
    envelope = await buildHomsCardEvidenceEnvelope({
      ...binding.adapterInput,
      credentialKeyFingerprint: input.credentialKeyFingerprint,
      // HomsCard's api-token header is not assumed to be Bearer. Unless the
      // caller has separately verified the scheme, preserve it as unknown.
      requestAuthScheme: input.requestAuthScheme ?? "unknown",
      requestBodyBytes: input.requestBodyBytes ?? null,
    });
  } catch {
    return { ok: false, stage: "adapter", reason: "invalid_evidence_input" };
  }

  try {
    const row = mapHomsCardEvidenceToPersistence(envelope);
    return { ok: true, persistenceCandidate: row };
  } catch {
    return { ok: false, stage: "mapper", reason: "invalid_persistence_candidate" };
  }
}
