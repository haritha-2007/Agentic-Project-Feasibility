export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

const FRIENDLY = {
  422: "The backend could not accept these details. Check the form and try again.",
  429: "Gemini's usage limit was reached. Wait a minute and try again.",
  503: "Gemini is not set up correctly. Check GEMINI_API_KEY in backend/.env.",
  504: "Gemini took too long to answer. Try again.",
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function describeError(status, detail) {
  const text = typeof detail === "string" && detail ? detail : "";
  if (status === 422 && text) return text;
  if (status === 502 || status === 500) return text || "The analysis failed on the server.";
  if (status === 503 && text) return text;
  return FRIENDLY[status] || text || `The server returned an error (${status}).`;
}

function networkError() {
  return new ApiError(
    `Cannot reach the backend at ${API_BASE_URL}. Start it with: python -m uvicorn app.main:app --reload`,
    0,
  );
}

async function request(path, options) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, options);
  } catch {
    throw networkError();
  }
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = Array.isArray(body.detail) ? "" : body.detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(describeError(response.status, detail), response.status);
  }
  return response.json();
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Runs an analysis and reports each finished stage through onStage(name). */
export async function analyze(payload, onStage = () => {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/analyze/stream`, json("POST", payload));
  } catch {
    throw networkError();
  }
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.json()).detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(describeError(response.status, detail), response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result = null;

  const handle = (line) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.event === "stage") onStage(event.stage);
    if (event.event === "error") throw new ApiError(describeError(event.status, event.detail), event.status);
    if (event.event === "report") result = { report: event.report, analysisId: event.analysis_id };
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer);
  if (!result) throw new ApiError("The analysis ended without a report. Try again.", 0);
  return result;
}

export const fetchHistory = () => request("/api/v1/history");
export const fetchHistoryItem = (id) => request(`/api/v1/history/${id}`);
export const deleteHistoryItem = (id) => request(`/api/v1/history/${id}`, { method: "DELETE" });
export const recalculate = (project, requirements, edges) =>
  request("/api/v1/recalculate", json("POST", { project, requirements, edges }));
export const askAssistant = (project, report, question, history) =>
  request("/api/v1/chat", json("POST", { project, report, question, history }));
export function extractProject(file) {
  const form = new FormData();
  form.append("file", file);
  return request("/api/v1/extract", { method: "POST", body: form });
}
