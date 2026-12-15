// Pure helpers: form <-> request conversion, scoring evidence, planning and export.

export const DIMENSIONS = [
  ["Schedule", "schedule_score", "schedule"],
  ["Budget", "budget_score", "budget"],
  ["Technical", "technical_feasibility_score", "technical"],
  ["Team / Resource", "team_resource_score", "team_resource"],
  ["Dependency", "dependency_feasibility_score", "dependency"],
];

export const STAGES = [
  ["orchestrator", "Orchestrator", "Starts the workflow"],
  ["requirement_analysis", "Requirements", "Extracts and estimates requirements"],
  ["dependency_analysis", "Dependencies", "Maps prerequisites and the critical path"],
  ["feasibility_analysis", "Scoring", "Calculates the five scores"],
  ["risk_recommendation", "Risks and advice", "Finds risks and recommendations"],
  ["final_report", "Final report", "Assembles the report"],
];

export const EMPTY_VALUES = {
  projectName: "",
  description: "",
  deadlineWeeks: "",
  teamSize: "",
  budget: "",
  currency: "INR",
  technologies: "",
  skills: "",
};

export const SAMPLE_VALUES = {
  projectName: "Student Attendance Management System",
  description:
    "The system records student attendance by class. Staff can mark students present or absent. Administrators can review attendance summaries and export them each month.",
  deadlineWeeks: "8",
  teamSize: "3",
  budget: "50000",
  currency: "INR",
  technologies: "Python, FastAPI, PostgreSQL, React",
  skills: "Python, backend development, SQL, JavaScript",
};

export const COST_PER_DAY = { INR: 2500, USD: 50 };

export function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function buildRequest(values) {
  return {
    project_name: values.projectName.trim(),
    project_description: values.description.trim(),
    deadline_weeks: Number(values.deadlineWeeks),
    team_size: Number(values.teamSize),
    budget: Number(values.budget),
    budget_currency: values.currency,
    preferred_technologies: splitList(values.technologies),
    available_team_skills: splitList(values.skills),
  };
}

export function weeksOf(request) {
  if (request.deadline_weeks) return Number(request.deadline_weeks);
  return Math.round((request.deadline_days / 7) * 10) / 10;
}

export function deadlineDaysOf(request) {
  if (request.deadline_days) return Number(request.deadline_days);
  return Math.round(Number(request.deadline_weeks) * 7);
}

export function requestToValues(request) {
  return {
    projectName: request.project_name,
    description: request.project_description,
    deadlineWeeks: String(weeksOf(request)),
    teamSize: String(request.team_size),
    budget: String(request.budget),
    currency: request.budget_currency || "INR",
    technologies: (request.preferred_technologies || []).join(", "),
    skills: (request.available_team_skills || []).join(", "),
  };
}

export function validate(values) {
  const errors = {};
  if (!values.projectName.trim()) errors.projectName = "Enter a project name.";
  if (values.description.trim().length < 20) {
    errors.description = "Describe the project in at least 20 characters.";
  }
  const deadline = Number(values.deadlineWeeks);
  if (!values.deadlineWeeks || !Number.isFinite(deadline) || deadline <= 0) {
    errors.deadlineWeeks = "Enter a deadline greater than zero weeks.";
  }
  const team = Number(values.teamSize);
  if (!values.teamSize || !Number.isInteger(team) || team <= 0) {
    errors.teamSize = "Team size must be a whole number above zero.";
  }
  const budget = Number(values.budget);
  if (values.budget === "" || !Number.isFinite(budget) || budget < 0) {
    errors.budget = "Enter a budget of zero or more.";
  }
  return errors;
}

export function feasibilityLabel(score) {
  if (score >= 80) return { label: "Highly feasible", tone: "good" };
  if (score >= 65) return { label: "Feasible", tone: "ok" };
  if (score >= 45) return { label: "Moderate", tone: "warn" };
  return { label: "Low feasibility", tone: "bad" };
}

export function readable(value) {
  return String(value).replaceAll("_", " ");
}

export function trimNumber(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0";
  return String(Math.round(n * 10 ** digits) / 10 ** digits);
}

export function money(value, currency) {
  const symbol = currency === "USD" ? "$" : "₹";
  return `${symbol}${Math.round(value).toLocaleString(currency === "USD" ? "en-US" : "en-IN")}`;
}

function normalizedSet(values) {
  return new Set(
    values.map((value) => value.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean),
  );
}

function intersectCount(left, right) {
  let count = 0;
  for (const value of left) if (right.has(value)) count += 1;
  return count;
}

export function getDimensionEvidence(key, report, request) {
  const feasibility = report.feasibility;
  const requirements = report.requirements || [];
  const assumptions = feasibility.assumptions || [];
  const effort = feasibility.estimated_total_effort_days;
  const dependencies = report.dependency_analysis;
  const requiredTechnologies = normalizedSet(requirements.flatMap((item) => item.required_technologies || []));
  const preferredTechnologies = normalizedSet(request.preferred_technologies || []);
  const requiredSkills = normalizedSet(requirements.flatMap((item) => item.required_skills || []));
  const availableSkills = normalizedSet(request.available_team_skills || []);
  const matches = intersectCount(requiredTechnologies, preferredTechnologies);
  const skillMatches = intersectCount(requiredSkills, availableSkills);
  const pairs = (dependencies.nodes.length * (dependencies.nodes.length - 1)) / 2;
  const density = pairs ? dependencies.edges.length / pairs : 0;

  const evidence = {
    schedule: {
      explanation: feasibility.rationale.schedule,
      factors: [
        `Deadline: ${weeksOf(request)} weeks. Team size: ${request.team_size}.`,
        `Total effort: ${trimNumber(effort)} person-days. Critical path: ${trimNumber(dependencies.critical_path_effort_days)} person-days.`,
        "Score = deadline days ÷ max(critical path, total effort ÷ team size), capped at 100.",
      ],
      terms: ["effort estimates", "schedule capacity"],
    },
    budget: {
      explanation: feasibility.rationale.budget,
      factors: [
        `Budget: ${request.budget} ${request.budget_currency}.`,
        `Estimated cost: ${Math.round(feasibility.estimated_cost)} ${feasibility.budget_currency}.`,
        "Score = budget ÷ estimated cost, capped at 100.",
      ],
      terms: ["budget is treated"],
    },
    technical: {
      explanation: feasibility.rationale.technical,
      factors: [
        `Technologies needed: ${requiredTechnologies.size}. Technologies you prefer: ${preferredTechnologies.size}.`,
        requiredTechnologies.size
          ? `Matches: ${matches} of ${requiredTechnologies.size}.`
          : "No technologies were identified, so the neutral score of 75 applies.",
        "Score = 60 + 40 × matches ÷ technologies needed (50 if no preferences were given).",
      ],
      terms: ["preferred technologies"],
    },
    team_resource: {
      explanation: feasibility.rationale.team_resource,
      factors: [
        requiredSkills.size && availableSkills.size
          ? `Skill matches: ${skillMatches} of ${requiredSkills.size}.`
          : "Skills are missing on one side, so coverage is a neutral 50%.",
        `Team size: ${request.team_size}. Effort: ${trimNumber(effort)} person-days.`,
        "Score = 60% skill coverage + 40% team capacity (one person covers about 20 person-days).",
      ],
      terms: ["team sizing", "available team skills"],
    },
    dependency: {
      explanation: feasibility.rationale.dependency,
      factors: [
        `${dependencies.edges.length} dependency link(s) across ${dependencies.nodes.length} requirement(s).`,
        `Density: ${Math.round(density * 100)}% of possible pairs.`,
        dependencies.critical_path_requirement_ids?.length
          ? `Critical path: ${dependencies.critical_path_requirement_ids.join(" → ")}.`
          : "No critical path was returned.",
        "Score = max(60, 100 − 40 × density).",
      ],
      terms: [],
    },
  }[key];

  return {
    ...evidence,
    assumptions: assumptions.filter((text) =>
      evidence.terms.some((term) => text.toLowerCase().includes(term)),
    ),
  };
}

/**
 * Indicative work plan: every requirement is done by one person, people work in
 * parallel, and a requirement starts only after its prerequisites finish.
 * Returns task dates (in days), who does what, and each member's load.
 */
export function planWork(requirements, edges, teamSize, criticalIds = []) {
  const people = Math.max(1, Math.floor(Number(teamSize)) || 1);
  const byId = new Map(requirements.map((item) => [item.id, item]));
  const prerequisites = new Map(requirements.map((item) => [item.id, []]));
  const dependents = new Map(requirements.map((item) => [item.id, []]));
  for (const edge of edges) {
    if (byId.has(edge.prerequisite_id) && byId.has(edge.dependent_id)) {
      prerequisites.get(edge.dependent_id).push(edge.prerequisite_id);
      dependents.get(edge.prerequisite_id).push(edge.dependent_id);
    }
  }

  const tails = new Map();
  const tailOf = (id, seen = new Set()) => {
    if (tails.has(id)) return tails.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const own = Number(byId.get(id).estimated_effort_days) || 0;
    const after = Math.max(0, ...dependents.get(id).map((next) => tailOf(next, seen)));
    tails.set(id, own + after);
    return own + after;
  };
  requirements.forEach((item) => tailOf(item.id));

  const freeAt = Array(people).fill(0);
  const load = Array(people).fill(0);
  const done = new Map();
  const remaining = new Set(requirements.map((item) => item.id));
  const critical = new Set(criticalIds);
  const tasks = [];

  while (remaining.size) {
    const ready = [...remaining].filter((id) => prerequisites.get(id).every((p) => done.has(p)));
    if (!ready.length) break; // a cycle: the backend rejects these, so this is only a safeguard
    let best = null;
    for (const id of ready) {
      const readyAt = Math.max(0, ...prerequisites.get(id).map((p) => done.get(p).end));
      for (let member = 0; member < people; member += 1) {
        const start = Math.max(freeAt[member], readyAt);
        const better =
          !best ||
          start < best.start - 1e-9 ||
          (Math.abs(start - best.start) < 1e-9 &&
            (tails.get(id) > best.tail + 1e-9 ||
              (Math.abs(tails.get(id) - best.tail) < 1e-9 && load[member] < load[best.member])));
        if (better) best = { id, member, start, tail: tails.get(id) };
      }
    }
    const item = byId.get(best.id);
    const effort = Number(item.estimated_effort_days) || 0;
    const task = {
      id: item.id,
      title: item.title,
      effort,
      priority: item.priority,
      member: best.member,
      start: best.start,
      end: best.start + effort,
      critical: critical.has(item.id),
    };
    freeAt[best.member] = task.end;
    load[best.member] += effort;
    done.set(item.id, task);
    remaining.delete(item.id);
    tasks.push(task);
  }

  const members = Array.from({ length: people }, (_, index) => ({
    name: `Member ${index + 1}`,
    load: load[index],
    tasks: tasks.filter((task) => task.member === index),
  }));
  return { tasks, members, makespan: Math.max(0, ...tasks.map((task) => task.end)) };
}

export function costBreakdown(requirements, currency) {
  const rate = COST_PER_DAY[currency] || COST_PER_DAY.INR;
  const rows = requirements.map((item) => ({
    id: item.id,
    title: item.title,
    effort: Number(item.estimated_effort_days) || 0,
    cost: (Number(item.estimated_effort_days) || 0) * rate,
  }));
  const total = rows.reduce((sum, row) => sum + row.cost, 0);
  return { rate, rows: rows.map((row) => ({ ...row, share: total ? row.cost / total : 0 })), total };
}

export const SEVERITIES = ["low", "medium", "high", "critical"];

export function riskMatrix(risks, requirements) {
  const rowFor = (risk) => {
    const area = String(risk.affected_requirement_or_area || "").toLowerCase();
    const hit = requirements.find(
      (item) =>
        area === item.id.toLowerCase() ||
        area.includes(item.id.toLowerCase()) ||
        (item.title && area.includes(item.title.toLowerCase())) ||
        (item.title && item.title.toLowerCase().includes(area) && area.length > 3),
    );
    return hit ? { key: hit.id, label: hit.title } : { key: "project", label: "Project-wide" };
  };
  const rows = new Map();
  for (const risk of risks) {
    const { key, label } = rowFor(risk);
    if (!rows.has(key)) rows.set(key, { key, label, cells: { low: [], medium: [], high: [], critical: [] } });
    rows.get(key).cells[risk.severity]?.push(risk);
  }
  return [...rows.values()];
}

export function reportToText(report, request) {
  const f = report.feasibility;
  const verdict = feasibilityLabel(f.overall_feasibility_score).label;
  const lines = [
    `${report.project_name} — feasibility ${f.overall_feasibility_score}/100 (${verdict})`,
    `Deadline ${weeksOf(request)} weeks, team of ${request.team_size}, budget ${request.budget} ${request.budget_currency}.`,
    "",
    "Scores",
    ...DIMENSIONS.map(([label, field]) => `- ${label}: ${f[field]}/100`),
    "",
    "Requirements",
    ...report.requirements.map(
      (item) => `- ${item.title} (${item.priority}, ${trimNumber(item.estimated_effort_days)} days)`,
    ),
    "",
    `Critical path: ${report.dependency_analysis.critical_path_requirement_ids.join(" → ") || "none"}`,
    "",
    "Risks",
    ...report.risks.map((risk) => `- [${risk.severity}] ${risk.title}: ${risk.mitigation}`),
    "",
    "Recommendations",
    ...report.recommendations.map((item) => `- ${item.action}`),
  ];
  return lines.join("\n");
}

export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "report";
}
