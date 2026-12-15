import { describe, expect, it } from "vitest";
import {
  buildRequest,
  costBreakdown,
  deadlineDaysOf,
  feasibilityLabel,
  planWork,
  requestToValues,
  riskMatrix,
  validate,
  weeksOf,
} from "./analytics.js";

const req = (id, effort) => ({ id, title: `Task ${id}`, priority: "high", estimated_effort_days: effort });
const edge = (a, b) => ({ prerequisite_id: a, dependent_id: b, rationale: "x" });

describe("planWork", () => {
  it("respects dependencies and runs independent work in parallel", () => {
    const plan = planWork([req("a", 4), req("b", 3), req("c", 5)], [edge("a", "c")], 2, ["a", "c"]);
    const byId = Object.fromEntries(plan.tasks.map((t) => [t.id, t]));
    expect(byId.c.start).toBe(4);
    expect(byId.b.start).toBe(0);
    expect(byId.b.member).not.toBe(byId.a.member);
    expect(plan.makespan).toBe(9);
    expect(byId.a.critical).toBe(true);
  });

  it("queues everything on one person when the team has one member", () => {
    const plan = planWork([req("a", 2), req("b", 3)], [], 1);
    expect(plan.makespan).toBe(5);
    expect(plan.members).toHaveLength(1);
    expect(plan.members[0].load).toBe(5);
  });

  it("never schedules a task before its prerequisite ends", () => {
    const plan = planWork([req("a", 2), req("b", 2), req("c", 2)], [edge("a", "b"), edge("b", "c")], 3);
    const byId = Object.fromEntries(plan.tasks.map((t) => [t.id, t]));
    expect(byId.b.start).toBeGreaterThanOrEqual(byId.a.end);
    expect(byId.c.start).toBeGreaterThanOrEqual(byId.b.end);
  });
});

describe("helpers", () => {
  it("labels scores by band", () => {
    expect(feasibilityLabel(85).label).toBe("Highly feasible");
    expect(feasibilityLabel(70).label).toBe("Feasible");
    expect(feasibilityLabel(50).label).toBe("Moderate");
    expect(feasibilityLabel(10).label).toBe("Low feasibility");
  });

  it("splits cost by requirement using the currency rate", () => {
    const cost = costBreakdown([req("a", 2), req("b", 2)], "USD");
    expect(cost.total).toBe(200);
    expect(cost.rows[0].share).toBe(0.5);
  });

  it("groups risks by affected requirement and falls back to project-wide", () => {
    const rows = riskMatrix(
      [
        { title: "r1", severity: "high", affected_requirement_or_area: "a" },
        { title: "r2", severity: "low", affected_requirement_or_area: "Budget" },
      ],
      [req("a", 1)],
    );
    expect(rows.map((r) => r.key).sort()).toEqual(["a", "project"]);
  });

  it("round-trips the form and request", () => {
    const values = { projectName: " P ", description: "d".repeat(30), deadlineWeeks: "8", teamSize: "3", budget: "100", currency: "USD", technologies: "A, B", skills: "" };
    const request = buildRequest(values);
    expect(request.project_name).toBe("P");
    expect(request.preferred_technologies).toEqual(["A", "B"]);
    expect(requestToValues(request).technologies).toBe("A, B");
    expect(weeksOf({ deadline_days: 14 })).toBe(2);
    expect(deadlineDaysOf({ deadline_weeks: 8 })).toBe(56);
    expect(deadlineDaysOf({ deadline_days: 56, deadline_weeks: null })).toBe(56);
  });

  it("validates required fields", () => {
    const errors = validate({ projectName: "", description: "short", deadlineWeeks: "", teamSize: "1.5", budget: "-1" });
    expect(Object.keys(errors).sort()).toEqual(["budget", "deadlineWeeks", "description", "projectName", "teamSize"]);
  });
});
