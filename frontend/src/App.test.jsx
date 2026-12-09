import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function completeForm() {
  fireEvent.change(screen.getByLabelText(/project name/i), {
    target: { value: "Student Planner" },
  });
  fireEvent.change(screen.getByLabelText(/project description/i), {
    target: {
      value: "A web application that helps students plan study sessions and track progress.",
    },
  });
  fireEvent.change(screen.getByLabelText(/deadline/i), {
    target: { value: "8" },
  });
  fireEvent.change(screen.getByLabelText(/team size/i), {
    target: { value: "3" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: /budget/i }), {
    target: { value: "50000" },
  });
  fireEvent.change(screen.getByLabelText(/technologies/i), {
    target: { value: "React, Vite" },
  });
  fireEvent.change(screen.getByLabelText(/team skills/i), {
    target: { value: "JavaScript" },
  });
}

const report = {
  project_name: "Student Planner",
  requirements: [{
    id: "REQ-1",
    title: "Plan study sessions",
    description: "Students can schedule and review study sessions.",
    priority: "high",
    estimated_effort_days: 5,
    required_skills: ["JavaScript"],
    required_technologies: ["React"],
  }],
  dependency_analysis: {
    nodes: [{ requirement_id: "REQ-1" }],
    edges: [],
    critical_path_requirement_ids: ["REQ-1"],
    high_dependency_requirement_ids: [],
    critical_path_effort_days: 5,
  },
  feasibility: {
    schedule_score: 100,
    budget_score: 100,
    technical_feasibility_score: 100,
    team_resource_score: 100,
    dependency_feasibility_score: 100,
    overall_feasibility_score: 100,
    estimated_total_effort_days: 5,
    estimated_cost: 12500,
    budget_currency: "INR",
    assumptions: [
      "Effort estimates are planning estimates in person-days.",
      "Budget is treated as INR and uses an assumed 2500 INR per person-day.",
      "Team sizing assumes one team member can cover about 20 person-days.",
    ],
    rationale: {
      schedule: "Estimated duration is 5.0 days versus 56 available days.",
      budget: "Estimated planning cost is 12500 INR against a supplied budget of 50000 INR.",
      technical: "Compared 1 required technologies with the stated preferences.",
      team_resource: "Matched 1 of 1 distinct required skills; team size is 3.",
      dependency: "Found 0 justified edges across 1 requirements.",
    },
  },
  risks: [{
    title: "Scope pressure",
    severity: "medium",
    explanation: "The scope needs review.",
    affected_requirement_or_area: "REQ-1",
    mitigation: "Prioritize the core flow.",
  }],
  recommendations: [{
    action: "Prioritize the core flow.",
    rationale: "It addresses the main scope risk.",
  }],
  analysis_methods: {
    requirements: "AI-generated",
    dependencies: "AI-generated + deterministic",
    feasibility: "deterministic",
    risks: "AI-generated",
    recommendations: "AI-generated",
  },
};

describe("Project feasibility form", () => {
  it("renders the project form and blocks missing required values", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<App />);

    expect(screen.getByRole("heading", { name: /project details/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /analyze project/i }));

    expect(screen.getByText("Enter a project name.")).toBeInTheDocument();
    expect(screen.getByText("Enter a description of at least 20 characters.")).toBeInTheDocument();
    expect(screen.getByText("Enter a deadline greater than zero weeks.")).toBeInTheDocument();
    expect(screen.getByText("Team size must be a whole number greater than zero.")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid budget of zero or more.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the backend request, shows loading, and renders the returned analysis", async () => {
    let resolveResponse;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => {
      resolveResponse = resolve;
    })));
    render(<App />);
    completeForm();
    fireEvent.click(screen.getByRole("button", { name: /analyze project/i }));

    expect(screen.getByRole("status")).toHaveTextContent("Analyzing project...");
    expect(screen.getByRole("button", { name: /analyzing/i })).toBeDisabled();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8000/api/v1/analyze");
    expect(JSON.parse(options.body)).toMatchObject({
      project_name: "Student Planner",
      deadline_weeks: 8,
      team_size: 3,
      budget: 50000,
      preferred_technologies: ["React", "Vite"],
      available_team_skills: ["JavaScript"],
    });

    resolveResponse({ ok: true, json: async () => report });
    expect(await screen.findByRole("heading", { name: "Highly Feasible" })).toBeInTheDocument();
    expect(screen.getByLabelText("Overall score 100 out of 100")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Plan study sessions" })).toBeInTheDocument();
    expect(screen.getAllByText("Main factors")).toHaveLength(5);
    expect(screen.getAllByText("Relevant planning assumptions").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Scope pressure" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Prioritize the core flow." })).toBeInTheDocument();
    expect(screen.getByText("It addresses the main scope risk.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Final Summary" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Final Report" }).closest("li")).not.toHaveTextContent("AI-generated");
  });

  it("renders a clear API error without exposing backend details", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ detail: "Sensitive provider detail" }),
    }));
    render(<App />);
    completeForm();
    fireEvent.click(screen.getByRole("button", { name: /analyze project/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Analysis could not be completed. Please check the backend server and Gemini configuration.",
    );
    expect(screen.queryByText("Sensitive provider detail")).not.toBeInTheDocument();
  });

  it("re-analyzes changed constraints and compares the two backend reports", async () => {
    const updatedReport = {
      ...report,
      feasibility: {
        ...report.feasibility,
        schedule_score: 40,
        budget_score: 40,
        technical_feasibility_score: 50,
        team_resource_score: 70,
        overall_feasibility_score: 60,
        estimated_cost: 12500,
        assumptions: [
          "Effort estimates are planning estimates in person-days.",
          "Budget is treated as INR and uses an assumed 2500 INR per person-day.",
          "Team sizing assumes one team member can cover about 20 person-days.",
          "Available team skills were not provided; team skill coverage is treated as neutral.",
          "Preferred technologies were not provided; technical feasibility is treated as neutral.",
        ],
        rationale: {
          schedule: "Estimated duration is 5.0 days versus 2 available days.",
          budget: "Estimated planning cost is 12500 INR against a supplied budget of 5000 INR.",
          technical: "Compared 1 required technologies with the stated preferences.",
          team_resource: "Matched 0 of 1 distinct required skills; team size is 1.",
          dependency: "Found 0 justified edges across 1 requirements.",
        },
      },
    };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => report })
      .mockResolvedValueOnce({ ok: true, json: async () => updatedReport }));
    render(<App />);
    completeForm();
    fireEvent.click(screen.getByRole("button", { name: /analyze project/i }));
    await screen.findByRole("heading", { name: "Highly Feasible" });

    fireEvent.change(screen.getByLabelText(/deadline/i), { target: { value: "0.3" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /team size/i }), { target: { value: "1" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /budget/i }), { target: { value: "5000" } });
    fireEvent.change(screen.getByLabelText(/technologies/i), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/team skills/i), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /re-analyze with updated constraints/i }));

    expect(await screen.findByRole("heading", { name: "Original vs. Updated Analysis" })).toBeInTheDocument();
    expect(screen.getByText("Original overall score")).toBeInTheDocument();
    expect(screen.getByText("Updated overall score")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Overall 100 60 -40/ })).toBeInTheDocument();
    expect(screen.getByText(/No technology preferences were supplied/)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      deadline_weeks: 0.3,
      team_size: 1,
      budget: 5000,
      preferred_technologies: [],
      available_team_skills: [],
    });
  });

  it("does not display stale comparison data when a re-analysis fails", async () => {
    const updatedReport = {
      ...report,
      feasibility: {
        ...report.feasibility,
        budget_score: 8,
        overall_feasibility_score: 86,
        rationale: {
          ...report.feasibility.rationale,
          budget: "Estimated planning cost is 12500 INR against a supplied budget of 1000 INR.",
        },
      },
    };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => report })
      .mockResolvedValueOnce({ ok: true, json: async () => updatedReport })
      .mockRejectedValueOnce(new Error("backend offline")));
    render(<App />);
    completeForm();
    fireEvent.click(screen.getByRole("button", { name: /analyze project/i }));
    await screen.findByRole("heading", { name: "Highly Feasible" });

    fireEvent.change(screen.getByRole("spinbutton", { name: /budget/i }), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: /re-analyze with updated constraints/i }));
    await screen.findByRole("heading", { name: "Original vs. Updated Analysis" });
    expect(screen.getByRole("row", { name: /Overall 100 86 -14/ })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/deadline/i), { target: { value: "1" } });
    expect(screen.queryByRole("heading", { name: "Original vs. Updated Analysis" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("form has changed since this result was generated");
    fireEvent.click(screen.getByRole("button", { name: /re-analyze with updated constraints/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Analysis could not be completed. Please check the backend server and Gemini configuration.",
    );
    expect(screen.getByText("Original analysis retained")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Original vs. Updated Analysis" })).not.toBeInTheDocument();
    expect(screen.queryByText("Updated overall score")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /re-analyze with updated constraints/i })).toBeEnabled();
  });
});
