import { isHomsCardEvidenceTransportRequest } from "./homscard-transport-response.mjs";

const MAX_EVENTS_PER_REQUEST = 8;

function copyResponse(response) {
  if (!response || typeof response !== "object") return null;
  return {
    http_status: response.http_status,
    payload: response.payload === undefined ? undefined : structuredClone(response.payload),
    json_parse_ok: response.json_parse_ok,
    raw_length: response.raw_length,
    response_bytes: response.response_bytes instanceof Uint8Array
      ? response.response_bytes.slice()
      : null,
    response_content_type: response.response_content_type ?? null,
    response_received_at: response.response_received_at ?? null,
  };
}

function copyEvent(event) {
  return {
    method: event.method,
    path: event.path,
    http_status: event.http_status,
    json_parse_ok: event.json_parse_ok,
    raw_length: event.raw_length,
    response_content_type: event.response_content_type,
    response_received_at: event.response_received_at,
    response_bytes: event.response_bytes?.slice() ?? null,
    payload: event.payload === undefined ? undefined : structuredClone(event.payload),
  };
}

/**
 * Request-local, memory-only collector for the exact HomsCard calls eligible
 * for evidence capture. Create one instance per dispatched order request.
 * It never performs I/O, persists, logs, or retains request bodies/credentials.
 */
export function createHomsCardRequestLocalEvidenceCollector() {
  const events = [];

  function observe({ path, method, response } = {}) {
    const verb = String(method ?? "").toUpperCase();
    if (!isHomsCardEvidenceTransportRequest(path, verb)) return false;
    if (events.length >= MAX_EVENTS_PER_REQUEST) return false;

    const copied = copyResponse(response);
    if (!copied || !(copied.response_bytes instanceof Uint8Array)) return false;

    const event = {
      method: verb,
      path: String(path),
      http_status: Number.isInteger(copied.http_status) ? copied.http_status : null,
      json_parse_ok: copied.json_parse_ok === true,
      raw_length: Number.isFinite(copied.raw_length) ? copied.raw_length : null,
      response_content_type: copied.response_content_type,
      response_received_at: copied.response_received_at,
      response_bytes: copied.response_bytes,
      ...(copied.payload === undefined ? {} : { payload: copied.payload }),
    };
    events.push(event);
    return true;
  }

  return Object.freeze({
    observe,
    getEvents() {
      return events.map(copyEvent);
    },
    get size() {
      return events.length;
    },
  });
}
