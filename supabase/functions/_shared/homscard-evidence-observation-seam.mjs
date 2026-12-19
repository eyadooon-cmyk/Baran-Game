/**
 * Isolated, opt-in observation seam for HomsCard request/response pairs.
 *
 * The observer is synchronous and best-effort. It receives a defensive copy
 * so it cannot mutate the response object or raw bytes used by dispatch.
 * It must not perform network or database work. Synchronous observer errors
 * are swallowed. If a callback mistakenly returns a thenable, its rejection
 * is consumed but it is never awaited; detached work is not durable and is
 * not a persistence path. This helper is not wired into the live gateway or
 * dispatcher.
 */
function copyObservationResponse(response) {
  if (!response || typeof response !== "object") return response;

  return {
    ...response,
    ...(Object.hasOwn(response, "payload")
      ? { payload: structuredClone(response.payload) }
      : {}),
    ...(response.response_bytes instanceof Uint8Array
      ? { response_bytes: response.response_bytes.slice() }
      : {}),
  };
}

export function withHomsCardEvidenceObservation(requestSupplier, observe) {
  if (typeof requestSupplier !== "function") {
    throw new TypeError("requestSupplier must be a function");
  }
  if (typeof observe !== "function") {
    throw new TypeError("observe must be a function");
  }

  return async (path, method, data) => {
    const response = await requestSupplier(path, method, data);

    try {
      const observation = observe({
        path,
        method,
        response: copyObservationResponse(response),
      });
      // Do not await observers: dispatch timing and outcomes stay independent.
      // Consume accidental async rejection to avoid an unhandled rejection,
      // but never treat detached async work as durable or successfully saved.
      if (observation != null && typeof observation.then === "function") {
        Promise.resolve(observation).catch(() => {});
      }
    } catch {
      // Evidence observation is strictly best-effort and must not affect dispatch.
    }

    return response;
  };
}
