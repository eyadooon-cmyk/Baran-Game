/**
 * Test-only orchestration boundary for a future post-dispatch evidence write.
 * This module is deliberately not imported by the live order gateway.
 */
export async function dispatchThenPersistHomsCardEvidence({
  dispatch,
  getPersistenceCandidate,
  insertEvidence,
  onPersistenceError,
}) {
  if (typeof dispatch !== "function") throw new TypeError("dispatch must be a function");

  const dispatchResult = await dispatch();

  try {
    const candidate = typeof getPersistenceCandidate === "function"
      ? await getPersistenceCandidate(dispatchResult)
      : null;

    if (candidate != null) {
      if (typeof insertEvidence !== "function") {
        throw new TypeError("insertEvidence must be a function when a candidate exists");
      }
      await insertEvidence(candidate);
    }
  } catch (error) {
    try {
      if (typeof onPersistenceError === "function") onPersistenceError(error);
    } catch {
      // Best-effort diagnostics must not affect the dispatch result.
    }
  }

  return dispatchResult;
}
