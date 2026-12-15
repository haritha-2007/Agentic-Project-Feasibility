import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.jsx";

const REPORT = {
  project_name: "Library App",
  requirements: [
    { id: "req-1", title: "Loan books", description: "Loan books", priority: "high", estimated_effort_days: 4, required_skills: ["SQL"], required_technologies: ["Python"] },
    { id: "req-2", title: "Return books", description: "Return books", priority: "medium", estimated_effort_days: 3, required_skills: [], required_technologies: [] },
    { id: "req-3", title: "Fines", description: "Fines", priority: "low", estimated_effort_days: 2, required_skills: [], required_technologies: [] },
  ],
  dependency_analysis: {
    nodes: [
      { requirement_id: "req-1", title: "Loan books", estimated_effort_days: 4, prerequisites: [], dependents: ["req-2"], dependency_count: 0, dependent_count: 1, is_critical_path: true },
      { requirement_id: "req-2", title: "Return books", estimated_effort_days: 3, prerequisites: ["req-1"], dependents: [], dependency_count: 1, dependent_count: 0, is_critical_path: true },
      { requirement_id: "req-3", title: "Fines", estimated_effort_days: 2, prerequisites: [], dependents: [], dependency_count: 0, dependent_count: 0, is_critical_path: false },
    ],
    edges: [{ prerequisite_id: "req-1", dependent_id: "req-2", rationale: "Returns need loans." }],
    critical_path_requirement_ids: ["req-1", "req-2"],
    high_dependency_requirement_ids: [],
    critical_path_effort_days: 7,
  },
  feasibility: {
    schedule_score: 90, budget_score: 80, technical_feasibility_score: 70, team_resource_score: 60, dependency_feasibility_score: 95, overall_feasibility_score: 78,
    estimated_total_effort_days: 9, estimated_cost: 22500, budget_currency: "INR", assumptions: ["Effort estimates are planning estimates in person-days."],
    rationale: { schedule: "ok", budget: "ok", technical: "ok", team_resource: "ok", dependency: "ok" },
  },
  risks: [{ title: "Scope creep", severity: "medium", explanation: "e", affected_requirement_or_area: "req-1", mitigation: "m" }],
  recommendations: [{ action: "Start with loans", rationale: "r" }],
  analysis_methods: { requirements: "AI-generated", feasibility: "deterministic" },
};

function ndjson(events) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      events.forEach((e) => controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)));
      controller.close();
    },
  });
  return { ok: true, status: 200, body, json: async () => ({}) };
}

function mockBackend({ history = [], stream } = {}) {
  global.fetch = vi.fn(async (url) => {
    if (String(url).endsWith("/api/v1/history")) return { ok: true, status: 200, json: async () => history };
    if (String(url).endsWith("/api/v1/analyze/stream")) return stream;
    throw new Error(`unexpected ${url}`);
  });
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("App", () => {
  it("invites the first analysis when history is empty", async () => {
    mockBackend();
    render(<App />);
    expect(await screen.findByText("No analyses yet")).toBeInTheDocument();
  });

  it("shows validation errors and does not call the backend", async () => {
    mockBackend();
    render(<App />);
    fireEvent.click(screen.getAllByText("New analysis")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    expect(await screen.findByText("Enter a project name.")).toBeInTheDocument();
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes("analyze"))).toBe(false);
  });

  it("runs the sample project and opens the report", async () => {
    mockBackend({ stream: ndjson([{ event: "start" }, { event: "stage", stage: "orchestrator" }, { event: "report", analysis_id: 1, report: REPORT }]) });
    render(<App />);
    fireEvent.click(screen.getAllByText("New analysis")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Use sample project/ }));
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    expect(await screen.findByRole("heading", { name: "Library App" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Timeline" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Timeline" }));
    expect(await screen.findByText(/Indicative plan|An indicative plan/)).toBeInTheDocument();
  });

  it("explains a backend failure in plain words", async () => {
    mockBackend({ stream: ndjson([{ event: "start" }, { event: "error", status: 502, detail: "Gemini quota or rate limit exceeded. Check quota and retry later." }]) });
    render(<App />);
    fireEvent.click(screen.getAllByText("New analysis")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Use sample project/ }));
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("quota or rate limit"));
  });

  it("tells the user when the backend cannot be reached", async () => {
    global.fetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    render(<App />);
    fireEvent.click(screen.getAllByText("New analysis")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Use sample project/ }));
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Cannot reach the backend"));
  });
});
