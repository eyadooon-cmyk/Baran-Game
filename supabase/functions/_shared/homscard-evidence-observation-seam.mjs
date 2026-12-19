/**
 * Isolated, opt-in observation seam for HomsCard request/response pairs.
 *
 * The observer is synchronous and best-effort. It must not perform network or
 * database work. Any observer exception is swallowed so it cannot replace the
 * supplier response or dispatch decision. This helper is not wired into the
 * live gateway or dispatcher.
 */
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
      observe({
        path,
        method,
        response,
      });
    } catch {
      // Evidence observation is strictly best-effort and must not affect dispatch.
    }

    return response;
  };
}
