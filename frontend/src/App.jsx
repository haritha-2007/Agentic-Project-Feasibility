import { useState } from "react";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000")
  .replace(/\/+$/, "");

const WORKFLOW_STAGES = [
  ["Orchestrator Agent", "Coordinates the analysis workflow.", []],
  ["Requirement Analysis Agent", "Identifies and estimates project requirements.", ["requirements"]],
  ["Dependency Analysis Agent", "Maps requirement relationships and critical path.", ["dependencies"]],
  ["Feasibility Analysis Agent", "Calculates feasibility scores from project evidence.", ["feasibility"]],
  ["Risk & Recommendation Agent", "Identifies risks and proposes evidence-based actions.", ["risks", "recommendations"]],
  ["Final Report", "Combines the completed analysis into the report.", []],
];

const DIMENSIONS = [
  ["Schedule", "schedule_score", "schedule"],
  ["Budget", "budget_score", "budget"],
  ["Technical", "technical_feasibility_score", "technical"],
  ["Team / Resource", "team_resource_score", "team_resource"],
  ["Dependency", "dependency_feasibility_score", "dependency"],
];

function splitList(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function buildRequest(values) {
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

function normalizedSet(values) {
  return new Set(values.map((value) => value.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean));
}

function intersectCount(left, right) {
  let count = 0;
  for (const value of left) if (right.has(value)) count += 1;
  return count;
}

function getDimensionEvidence(key, report, request) {
  const feasibility = report.feasibility;
  const requirements = report.requirements || [];
  const assumptions = feasibility.assumptions || [];
  const effort = feasibility.estimated_total_effort_days;
  const dependencies = report.dependency_analysis;
  const requiredTechnologies = normalizedSet(requirements.flatMap((item) => item.required_technologies || []));
  const preferredTechnologies = normalizedSet(request.preferred_technologies);
  const requiredSkills = normalizedSet(requirements.flatMap((item) => item.required_skills || []));
  const availableSkills = normalizedSet(request.available_team_skills);
  const matches = intersectCount(requiredTechnologies, preferredTechnologies);
  const skillMatches = intersectCount(requiredSkills, availableSkills);
  const possibleDependencyPairs = dependencies.nodes.length * (dependencies.nodes.length - 1) / 2;
  const dependencyDensity = possibleDependencyPairs
    ? dependencies.edges.length / possibleDependencyPairs
    : 0;

  const evidence = {
    schedule: {
      explanation: feasibility.rationale.schedule,
      method: "Deterministic calculation",
      factors: [
        `Submitted deadline: ${request.deadline_weeks} weeks; team size: ${request.team_size}.`,
        `Estimated total effort: ${effort} person-days; critical-path effort: ${dependencies.critical_path_effort_days} person-days.`,
        "The backend compares deadline days with max(critical-path effort, total effort ÷ team size), then caps the result at 100.",
      ],
      assumptionTerms: ["effort estimates", "schedule capacity"],
    },
    budget: {
      explanation: feasibility.rationale.budget,
      method: "Deterministic calculation",
      factors: [
        `Submitted budget: ${request.budget} ${request.budget_currency}.`,
        `Estimated backend cost: ${feasibility.estimated_cost} ${feasibility.budget_currency}.`,
        "The backend uses round(min(100, 100 × budget ÷ max(estimated cost, 1))).",
      ],
      assumptionTerms: ["budget is treated"],
    },
    technical: {
      explanation: feasibility.rationale.technical,
      method: "Deterministic calculation",
      factors: [
        `Required technologies identified: ${requiredTechnologies.size}; preferred technologies supplied: ${preferredTechnologies.size}.`,
        requiredTechnologies.size
          ? `Technology matches: ${matches} of ${requiredTechnologies.size}.`
          : "No required technologies were returned; the backend uses its neutral score of 75.",
        requiredTechnologies.size && !preferredTechnologies.size
          ? "No technology preferences were supplied; the backend uses its neutral score of 50."
          : "With both sets available, the backend uses round(60 + 40 × matches ÷ required technologies).",
      ],
      assumptionTerms: ["preferred technologies"],
    },
    team_resource: {
      explanation: feasibility.rationale.team_resource,
      method: "Deterministic calculation",
      factors: [
        requiredSkills.size && availableSkills.size
          ? `Required skill matches: ${skillMatches} of ${requiredSkills.size}.`
          : "Skill coverage uses the backend's neutral 50% when required or available skills are missing.",
        `Submitted team size: ${request.team_size}; estimated effort: ${effort} person-days.`,
        "The backend weights skill coverage 60% and team-capacity coverage 40%, with capacity of one member per 20 person-days.",
      ],
      assumptionTerms: ["team sizing", "available team skills"],
    },
    dependency: {
      explanation: feasibility.rationale.dependency,
      method: "Gemini-proposed graph; deterministic score",
      factors: [
        `Dependency graph: ${dependencies.edges.length} relationship(s) across ${dependencies.nodes.length} requirement(s).`,
        `Dependency density: ${dependencies.edges.length} of ${possibleDependencyPairs} possible requirement pairs (${Math.round(dependencyDensity * 100)}%).`,
        `The backend score uses max(60, 100 − 40 × density); the graph is validated by the backend.`,
        dependencies.critical_path_requirement_ids?.length
          ? `Critical path: ${dependencies.critical_path_requirement_ids.join(" → ")}.`
          : "No critical-path requirement IDs were returned.",
      ],
      assumptionTerms: [],
    },
  }[key];

  return {
    ...evidence,
    assumptions: assumptions.filter((assumption) =>
      evidence.assumptionTerms.some((term) => assumption.toLowerCase().includes(term)),
    ),
  };
}

function feasibilityLabel(score) {
  if (score >= 80) return "Highly Feasible";
  if (score >= 65) return "Feasible";
  if (score >= 45) return "Moderately Feasible";
  return "Low Feasibility";
}

function readable(value) {
  return value.replaceAll("_", " ");
}

function ValidationMessage({ children }) {
  return children ? <span className="field-error">{children}</span> : null;
}

function App() {
  const [values, setValues] = useState({
    projectName: "",
    description: "",
    deadlineWeeks: "",
    teamSize: "",
    budget: "",
    currency: "INR",
    technologies: "",
    skills: "",
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [baseline, setBaseline] = useState(null);
  const [currentAnalysis, setCurrentAnalysis] = useState(null);

  function updateValue(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  function validate() {
    const nextErrors = {};
    if (!values.projectName.trim()) nextErrors.projectName = "Enter a project name.";
    if (values.description.trim().length < 20) {
      nextErrors.description = "Enter a description of at least 20 characters.";
    }

    const deadline = Number(values.deadlineWeeks);
    if (!values.deadlineWeeks || !Number.isFinite(deadline) || deadline <= 0) {
      nextErrors.deadlineWeeks = "Enter a deadline greater than zero weeks.";
    }

    const teamSize = Number(values.teamSize);
    if (!values.teamSize || !Number.isInteger(teamSize) || teamSize <= 0) {
      nextErrors.teamSize = "Team size must be a whole number greater than zero.";
    }

    const budget = Number(values.budget);
    if (values.budget === "" || !Number.isFinite(budget) || budget < 0) {
      nextErrors.budget = "Enter a valid budget of zero or more.";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function submitAnalysis(event) {
    event.preventDefault();
    if (loading || !validate()) return;

    setLoading(true);
    setApiError("");
    setCurrentAnalysis(null);
    const payload = buildRequest(values);

    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        if (response.status === 422) {
          setApiError("The backend could not validate these project details. Review the form and try again.");
        } else {
          setApiError("Analysis could not be completed. Please check the backend server and Gemini configuration.");
        }
        return;
      }

      const result = { request: payload, report: await response.json() };
      setBaseline((original) => original || result);
      setCurrentAnalysis(result);
    } catch {
      setApiError("Analysis could not be completed. Please check the backend server and Gemini configuration.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page-shell">
      <header className="page-header">
        <p className="eyebrow">Academic Project Planning</p>
        <h1>Agentic AI-Based Project Feasibility Analysis</h1>
        <p className="intro">
          Describe your software project to receive an evidence-based review of
          its schedule, budget, technical fit, team readiness, dependencies, and risks.
        </p>
      </header>

      <section className="panel form-panel" aria-labelledby="project-details-heading">
        <div className="section-heading">
          <span className="section-number">01</span>
          <div>
            <h2 id="project-details-heading">Project Details</h2>
            <p>Scores are calculated by the backend; Gemini supports requirement, dependency, risk, and recommendation analysis.</p>
          </div>
        </div>
        <form onSubmit={submitAnalysis} noValidate>
          <div className="form-grid">
            <label className="field full-width" htmlFor="projectName">
              <span>Project Name <span className="required">*</span></span>
              <input
                id="projectName"
                name="projectName"
                value={values.projectName}
                onChange={updateValue}
                maxLength={120}
                autoComplete="off"
                aria-invalid={Boolean(errors.projectName)}
                aria-describedby={errors.projectName ? "projectName-error" : undefined}
              />
              <ValidationMessage>{errors.projectName && <span id="projectName-error">{errors.projectName}</span>}</ValidationMessage>
            </label>

            <label className="field full-width" htmlFor="description">
              <span>Project Description <span className="required">*</span></span>
              <textarea
                id="description"
                name="description"
                value={values.description}
                onChange={updateValue}
                rows="4"
                maxLength={10000}
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? "description-error" : undefined}
              />
              <ValidationMessage>{errors.description && <span id="description-error">{errors.description}</span>}</ValidationMessage>
            </label>

            <label className="field" htmlFor="deadlineWeeks">
              <span>Deadline <span className="required">*</span></span>
              <div className="input-with-unit">
                <input
                  id="deadlineWeeks"
                  name="deadlineWeeks"
                  type="number"
                  min="0.1"
                  step="any"
                  value={values.deadlineWeeks}
                  onChange={updateValue}
                  aria-invalid={Boolean(errors.deadlineWeeks)}
                  aria-describedby={errors.deadlineWeeks ? "deadlineWeeks-error" : undefined}
                />
                <span>weeks</span>
              </div>
              <ValidationMessage>{errors.deadlineWeeks && <span id="deadlineWeeks-error">{errors.deadlineWeeks}</span>}</ValidationMessage>
            </label>

            <label className="field" htmlFor="teamSize">
              <span>Team Size <span className="required">*</span></span>
              <input
                id="teamSize"
                name="teamSize"
                type="number"
                min="1"
                step="1"
                value={values.teamSize}
                onChange={updateValue}
                aria-invalid={Boolean(errors.teamSize)}
                aria-describedby={errors.teamSize ? "teamSize-error" : undefined}
              />
              <ValidationMessage>{errors.teamSize && <span id="teamSize-error">{errors.teamSize}</span>}</ValidationMessage>
            </label>

            <label className="field" htmlFor="budget">
              <span>Budget <span className="required">*</span></span>
              <div className="input-with-unit budget-input">
                <input
                  id="budget"
                  name="budget"
                  type="number"
                  min="0"
                  step="any"
                  value={values.budget}
                  onChange={updateValue}
                  aria-invalid={Boolean(errors.budget)}
                  aria-describedby={errors.budget ? "budget-error" : undefined}
                />
                <select
                  name="currency"
                  aria-label="Budget currency"
                  value={values.currency}
                  onChange={updateValue}
                >
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <ValidationMessage>{errors.budget && <span id="budget-error">{errors.budget}</span>}</ValidationMessage>
            </label>

            <label className="field full-width" htmlFor="technologies">
              <span>Technologies</span>
              <input
                id="technologies"
                name="technologies"
                value={values.technologies}
                onChange={updateValue}
                placeholder="e.g. Python, FastAPI, PostgreSQL"
              />
              <span className="field-hint">Separate technologies with commas.</span>
            </label>

            <label className="field full-width" htmlFor="skills">
              <span>Team Skills</span>
              <input
                id="skills"
                name="skills"
                value={values.skills}
                onChange={updateValue}
                placeholder="e.g. Python, API development, SQL"
              />
              <span className="field-hint">Separate skills with commas.</span>
            </label>
          </div>

          {apiError && <p className="alert error-alert" role="alert">{apiError}</p>}
          {loading && <p className="loading-message" role="status">{baseline ? "Re-analyzing project with updated constraints..." : "Analyzing project..."}</p>}
          <button className="primary-button" type="submit" disabled={loading}>
            {loading ? "Analyzing..." : baseline ? "Re-analyze with Updated Constraints" : "Analyze Project"}
            {!loading && <span aria-hidden="true">→</span>}
          </button>
        </form>
      </section>

      {baseline && !currentAnalysis && (
        <BaselineSummary baseline={baseline} loading={loading} />
      )}
      {currentAnalysis && (
        <AnalysisResults
          report={currentAnalysis.report}
          request={currentAnalysis.request}
          baseline={baseline}
          current={currentAnalysis}
          inputsChanged={JSON.stringify(buildRequest(values)) !== JSON.stringify(currentAnalysis.request)}
        />
      )}
    </main>
  );
}

function BaselineSummary({ baseline, loading }) {
  const score = baseline.report.feasibility.overall_feasibility_score;
  return (
    <section className="baseline-summary" aria-labelledby="baseline-heading">
      <div>
        <p className="eyebrow">Original analysis retained</p>
        <h2 id="baseline-heading">{baseline.report.project_name}</h2>
        <p>
          {loading
            ? "The original result remains available while the updated constraints are being analyzed."
            : "No updated result is available yet. Review the inputs and retry; the original result is kept as the comparison baseline."}
        </p>
      </div>
      <div className="score-display" aria-label={`Original score ${score} out of 100`}>
        <strong>{score}</strong><span>/ 100 original</span>
      </div>
    </section>
  );
}

function ComparisonPanel({ baseline, current }) {
  const rows = [
    ["Overall", "overall_feasibility_score", null],
    ...DIMENSIONS.map(([label, key, rationaleKey]) => [label, key, rationaleKey]),
  ];
  const changes = rows.map(([label, key, rationaleKey]) => {
    const originalScore = baseline.report.feasibility[key];
    const updatedScore = current.report.feasibility[key];
    return {
      label,
      key,
      rationaleKey,
      originalScore,
      updatedScore,
      difference: updatedScore - originalScore,
    };
  });
  const changedRows = changes.filter((item) => item.difference !== 0);

  return (
    <section className="comparison-panel" aria-labelledby="comparison-heading">
      <div className="section-title-row">
        <div>
          <p className="eyebrow">Constraint comparison</p>
          <h3 id="comparison-heading">Original vs. Updated Analysis</h3>
        </div>
      </div>
      <div className="comparison-score-cards">
        <article className="comparison-score-card">
          <span>Original overall score</span>
          <strong>{baseline.report.feasibility.overall_feasibility_score}<small>/100</small></strong>
        </article>
        <article className="comparison-score-card">
          <span>Updated overall score</span>
          <strong>{current.report.feasibility.overall_feasibility_score}<small>/100</small></strong>
        </article>
        <article className="comparison-score-card delta-card">
          <span>Score difference</span>
          <strong className={changes[0].difference > 0 ? "delta-positive" : changes[0].difference < 0 ? "delta-negative" : ""}>
            {changes[0].difference > 0 ? "+" : ""}{changes[0].difference}
          </strong>
          <small>points</small>
        </article>
      </div>
      <div className="comparison-table-wrap">
        <table className="comparison-table">
          <thead><tr><th>Dimension</th><th>Original</th><th>Updated</th><th>Change</th></tr></thead>
          <tbody>
            {changes.map((item) => (
              <tr className={item.difference === 0 ? "" : "dimension-changed"} key={item.key}>
                <th scope="row">{item.label}</th>
                <td>{item.originalScore}</td>
                <td>{item.updatedScore}</td>
                <td className={item.difference > 0 ? "delta-positive" : item.difference < 0 ? "delta-negative" : ""}>
                  {item.difference > 0 ? "+" : ""}{item.difference}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="comparison-explanation">
        <h4>Why the scores changed</h4>
        <p>
          These differences come from two successful backend analyses using the submitted input snapshots.
          Compare the returned dimension rationales below; the interface does not assume that changing a
          constraint always improves feasibility.
        </p>
        {changedRows.length > 0 ? (
          <ul>
            {changedRows.map((item) => (
              <li key={item.key}>
                <strong>{item.label} ({item.difference > 0 ? "+" : ""}{item.difference}):</strong>{" "}
                {item.rationaleKey
                  ? `Original: ${baseline.report.feasibility.rationale[item.rationaleKey]} Updated: ${current.report.feasibility.rationale[item.rationaleKey]}`
                  : "This weighted score changed with the returned feasibility dimension scores."}
              </li>
            ))}
          </ul>
        ) : <p>No returned feasibility score changed between these analyses.</p>}
      </div>
    </section>
  );
}

function AnalysisResults({ report, request, baseline, current, inputsChanged }) {
  const feasibility = report.feasibility || {};
  const dependencies = report.dependency_analysis || {};
  const requirements = Array.isArray(report.requirements) ? report.requirements : [];
  const risks = Array.isArray(report.risks) ? report.risks : [];
  const recommendations = Array.isArray(report.recommendations) ? report.recommendations : [];
  const score = feasibility.overall_feasibility_score;
  const dimensionScores = DIMENSIONS.filter(([, key]) => Number.isFinite(feasibility[key]));
  const hasComparison = baseline && current !== baseline && !inputsChanged;

  return (
    <section className="results" aria-labelledby="analysis-heading">
      <div className="results-heading">
        <div className="section-heading">
          <span className="section-number">02</span>
          <div>
            <h2 id="analysis-heading">{inputsChanged ? "Last Successful Analysis" : "Analysis Result"}</h2>
            <p>{report.project_name}</p>
          </div>
        </div>
        <span className="report-tag">{inputsChanged ? "Previous submitted inputs" : "Final report"}</span>
      </div>

      {inputsChanged && (
        <p className="alert warning-alert" role="status">
          The form has changed since this result was generated. These results and comparisons are for the last
          successful submission; re-analyze to assess the current inputs.
        </p>
      )}

      <section className="panel overall-panel" aria-labelledby="overall-heading">
        <div>
          <p className="eyebrow">Overall Feasibility</p>
          <h3 id="overall-heading" className="overall-label">
            {Number.isFinite(score) ? feasibilityLabel(score) : "Score unavailable"}
          </h3>
          <p className="overall-explanation">
            The score is a deterministic weighted calculation from the backend dimensions:
            Schedule 25%, Budget 15%, Technical 20%, Team/Resource 20%, and Dependency 20%.
          </p>
          <ul className="overall-factor-list">
            {dimensionScores.map(([label, key]) => {
              const weight = key === "schedule_score" ? 0.25 : key === "budget_score" ? 0.15 : 0.2;
              return <li key={key}>{label}: {feasibility[key]} × {weight * 100}%</li>;
            })}
          </ul>
          <p className="calculation-label">Method: deterministic weighted score; not Gemini-generated.</p>
          {feasibility.assumptions?.length > 0 && (
            <div className="overall-assumptions">
              <strong>Planning assumptions used in this score</strong>
              <ul>{feasibility.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
            </div>
          )}
        </div>
        {Number.isFinite(score) && (
          <div className="score-display" aria-label={`Overall score ${score} out of 100`}>
            <strong>{score}</strong><span>/ 100</span>
          </div>
        )}
      </section>

      {hasComparison && <ComparisonPanel baseline={baseline} current={current} />}

      <section className="result-section" aria-labelledby="dimensions-heading">
        <h3 id="dimensions-heading">Feasibility Dimensions</h3>
        <div className="dimension-grid">
          {dimensionScores.map(([label, key, rationaleKey]) => {
            const evidence = getDimensionEvidence(rationaleKey, report, request);
            return (
              <article className="dimension-card" key={key}>
                <div className="dimension-topline">
                  <h4>{label}</h4>
                  <strong>{feasibility[key]}<span>/100</span></strong>
                </div>
                <div className="score-track" aria-hidden="true">
                  <span style={{ width: `${feasibility[key]}%` }} />
                </div>
                <span className="method-badge">{evidence.method}</span>
                <p className="dimension-explanation">{evidence.explanation}</p>
                <h5>Main factors</h5>
                <ul className="factor-list">{evidence.factors.map((factor) => <li key={factor}>{factor}</li>)}</ul>
                {evidence.assumptions.length > 0 && (
                  <div className="dimension-assumptions">
                    <strong>Relevant planning assumptions</strong>
                    <ul>{evidence.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
        <p className="calculation-label">
          Gemini-generated content: requirements, proposed dependency relationships, risks, and recommendations.
          Feasibility scores and their weights are calculated deterministically by the backend.
        </p>
      </section>

      <section className="result-section" aria-labelledby="requirements-heading">
        <div className="section-title-row">
          <h3 id="requirements-heading">Requirements</h3>
          <span className="count-badge">{requirements.length} identified</span>
        </div>
        {requirements.length > 0 ? (
          <div className="requirement-grid">
            {requirements.map((item) => (
              <article className="content-card requirement-card" key={item.id}>
                <div className="card-title-row">
                  <span className="requirement-id">{item.id}</span>
                  <span className={`priority-badge priority-${item.priority}`}>{item.priority}</span>
                </div>
                <h4>{item.title}</h4>
                <p>{item.description}</p>
                <dl className="detail-list">
                  <div><dt>Estimated effort</dt><dd>{item.estimated_effort_days} days</dd></div>
                  <div><dt>Required skills</dt><dd>{item.required_skills?.join(", ") || "Not specified"}</dd></div>
                  <div><dt>Required technologies</dt><dd>{item.required_technologies?.join(", ") || "Not specified"}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        ) : <p className="empty-note">No requirements were returned.</p>}
      </section>

      <section className="result-section" aria-labelledby="dependencies-heading">
        <h3 id="dependencies-heading">Dependency Analysis</h3>
        <div className="dependency-summary">
          <article className="metric-card"><strong>{dependencies.nodes?.length ?? 0}</strong><span>Dependency nodes</span></article>
          <article className="metric-card"><strong>{dependencies.edges?.length ?? 0}</strong><span>Relationships</span></article>
          {Number.isFinite(dependencies.critical_path_effort_days) && (
            <article className="metric-card"><strong>{dependencies.critical_path_effort_days}</strong><span>Critical path effort (days)</span></article>
          )}
        </div>
        {dependencies.high_dependency_requirement_ids?.length > 0 && (
          <p className="dependency-note">
            <strong>High-impact dependencies:</strong> {dependencies.high_dependency_requirement_ids.join(", ")}
          </p>
        )}
        {dependencies.critical_path_requirement_ids?.length > 0 && (
          <p className="dependency-note">
            <strong>Critical path:</strong> {dependencies.critical_path_requirement_ids.join(" → ")}
          </p>
        )}
        {dependencies.edges?.length > 0 && (
          <ul className="edge-list">
            {dependencies.edges.map((edge) => (
              <li key={`${edge.prerequisite_id}-${edge.dependent_id}`}>
                <strong>{edge.prerequisite_id} → {edge.dependent_id}</strong>
                <span>{edge.rationale}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="result-section" aria-labelledby="risks-heading">
        <div className="section-title-row">
          <h3 id="risks-heading">Risks</h3>
          <span className="count-badge">{risks.length} identified</span>
        </div>
        {risks.length > 0 ? (
          <div className="content-grid">
            {risks.map((risk, index) => (
              <article className={`content-card risk-card severity-${risk.severity}`} key={`${risk.title}-${index}`}>
                <div className="card-title-row">
                  <h4>{risk.title}</h4>
                  <span className={`severity-badge severity-label-${risk.severity}`}>{risk.severity}</span>
                </div>
                <p>{risk.explanation}</p>
                <p><strong>Affected:</strong> {risk.affected_requirement_or_area}</p>
                <p><strong>Mitigation:</strong> {risk.mitigation}</p>
              </article>
            ))}
          </div>
        ) : <p className="empty-note">No risks were returned.</p>}
      </section>

      <section className="result-section" aria-labelledby="recommendations-heading">
        <div className="section-title-row">
          <h3 id="recommendations-heading">Recommendations</h3>
          <span className="count-badge">{recommendations.length} returned</span>
        </div>
        {recommendations.length > 0 ? (
          <ol className="recommendation-list">
            {recommendations.map((item, index) => (
              <li className="content-card recommendation-card" key={`${item.action}-${index}`}>
                <span className="recommendation-number">{String(index + 1).padStart(2, "0")}</span>
                <div><h4>{item.action}</h4><p>{item.rationale}</p></div>
              </li>
            ))}
          </ol>
        ) : <p className="empty-note">No recommendations were returned.</p>}
      </section>

      <section className="result-section" aria-labelledby="activity-heading">
        <h3 id="activity-heading">Agent Activity</h3>
        <ol className="workflow-list">
          {WORKFLOW_STAGES.map(([name, description, methodKeys], index) => {
            const methods = [...new Set(methodKeys.map((key) => report.analysis_methods?.[key]).filter(Boolean))];
            return (
              <li key={name}>
                <span className="workflow-index">{String(index + 1).padStart(2, "0")}</span>
                <div><h4>{name}</h4><p>{description}</p></div>
                {methods.length > 0 && <span className="method-badge">{methods.join(" / ")}</span>}
              </li>
            );
          })}
        </ol>
        <p className="workflow-caption">Workflow stages reflect the backend process; individual execution timings are not provided.</p>
      </section>

      <section className="result-section final-report" aria-labelledby="final-report-heading">
        <h3 id="final-report-heading">Final Summary</h3>
        <p>
          This report evaluates <strong>{report.project_name}</strong> using the submitted project details,
          identified requirements, dependency structure, feasibility scores, risks, and recommendations.
          The score rationale below is returned by the backend.
        </p>
        {feasibility.rationale && (
          <ul className="summary-rationale">
            {Object.entries(feasibility.rationale).map(([key, value]) => (
              <li key={key}><strong>{readable(key)}:</strong> {value}</li>
            ))}
          </ul>
        )}
        {feasibility.assumptions?.length > 0 && (
          <>
            <h4>Planning assumptions</h4>
            <ul className="summary-rationale">
              {feasibility.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}
            </ul>
          </>
        )}
      </section>
    </section>
  );
}

export default App;
