import { withHomsCardEvidenceObservation } from "./homscard-evidence-observation-seam.mjs";
import { createHomsCardRequestLocalEvidenceCollector } from "./homscard-request-local-evidence-collector.mjs";

/**
 * Isolated end-to-end orchestration seam.
 *
 * The dispatch callback receives a requestSupplier that observes eligible
 * HomsCard responses into a request-local collector. Only after dispatch
 * resolves are events mapped to exact attempt candidate inputs and prepared.
 * Persistence is injected and best-effort; dispatch result identity is kept.
 *
 * This module is not imported by the live gateway.
 */
export async function dispatchAndCaptureHomsCardEvidence({
  dispatch,
  requestSupplier,
  buildCandidateInput,
  prepareCandidate,
  insertEvidence,
  onPersistenceError,
} = {}) {
  if (typeof dispatch !== "function") throw new TypeError("dispatch must be a function");
  if (typeof requestSupplier !== "function") throw new TypeError("requestSupplier must be a function");

  const collector = createHomsCardRequestLocalEvidenceCollector();
  const observedRequestSupplier = withHomsCardEvidenceObservation(
    requestSupplier,
    collector.observe,
  );

  // Supplier/dispatch failures retain their normal behavior and skip evidence.
  const dispatchResult = await dispatch({ requestSupplier: observedRequestSupplier });

  try {
    if (typeof buildCandidateInput !== "function" ||
        typeof prepareCandidate !== "function" ||
        typeof insertEvidence !== "function") {
      return dispatchResult;
    }

    const events = collector.getEvents();
    for (let index = 0; index < events.length; index += 1) {
      try {
        const built = await buildCandidateInput(dispatchResult, events[index], index);
        if (built == null || built?.ok === false) continue;
        const input = built?.ok === true && Object.hasOwn(built, "input") ? built.input : built;
        if (input == null) continue;

        const prepared = await prepareCandidate(input);
        if (!prepared?.ok || prepared.persistenceCandidate == null) continue;

        await insertEvidence(prepared.persistenceCandidate);
      } catch (error) {
        try {
          if (typeof onPersistenceError === "function") {
            onPersistenceError(error, { eventIndex: index });
          }
        } catch {
          // Diagnostic failures must never alter the dispatch result.
        }
      }
    }
  } catch (error) {
    try {
      if (typeof onPersistenceError === "function") onPersistenceError(error);
    } catch {
      // Best-effort diagnostics only.
    }
  }

  return dispatchResult;
}
