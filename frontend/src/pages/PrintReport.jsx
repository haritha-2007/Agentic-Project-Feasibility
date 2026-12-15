import { DIMENSIONS, costBreakdown, feasibilityLabel, money, planWork, trimNumber, weeksOf } from "../lib/analytics.js";

/** Plain, chart-free layout shown only when printing or saving as PDF. */
export default function PrintReport({ scenario }) {
  if (!scenario) return null;
  const { report, request } = scenario;
  const f = report.feasibility;
  const plan = planWork(report.requirements, report.dependency_analysis.edges, request.team_size, report.dependency_analysis.critical_path_requirement_ids);
  const cost = costBreakdown(report.requirements, f.budget_currency);
  return (
    <article className="print-only">
      <h1>{report.project_name}</h1>
      <p>
        Feasibility {f.overall_feasibility_score}/100 ({feasibilityLabel(f.overall_feasibility_score).label}). Deadline {trimNumber(weeksOf(request))} weeks, team of {request.team_size}, budget {money(request.budget, request.budget_currency)}.
      </p>
      <p>{request.project_description}</p>

      <h2>Scores</h2>
      <table>
        <tbody>
          {DIMENSIONS.map(([label, field, key]) => (
            <tr key={key}><th>{label}</th><td>{f[field]}/100</td><td>{f.rationale[key]}</td></tr>
          ))}
        </tbody>
      </table>

      <h2>Requirements</h2>
      <table>
        <thead><tr><th>ID</th><th>Requirement</th><th>Priority</th><th>Days</th><th>Cost</th></tr></thead>
        <tbody>
          {report.requirements.map((item, i) => (
            <tr key={item.id}><td>{item.id}</td><td>{item.title}</td><td>{item.priority}</td><td>{trimNumber(item.estimated_effort_days)}</td><td>{money(cost.rows[i].cost, f.budget_currency)}</td></tr>
          ))}
        </tbody>
      </table>
      <p>Critical path: {report.dependency_analysis.critical_path_requirement_ids.join(" → ") || "none"} ({trimNumber(report.dependency_analysis.critical_path_effort_days)} days).</p>

      <h2>Dependencies</h2>
      <ul>{report.dependency_analysis.edges.map((e) => <li key={`${e.prerequisite_id}${e.dependent_id}`}>{e.prerequisite_id} before {e.dependent_id}: {e.rationale}</li>)}{!report.dependency_analysis.edges.length && <li>None.</li>}</ul>

      <h2>Team plan</h2>
      <table>
        <thead><tr><th>Member</th><th>Days</th><th>Work</th></tr></thead>
        <tbody>{plan.members.map((m) => <tr key={m.name}><td>{m.name}</td><td>{trimNumber(m.load)}</td><td>{m.tasks.map((t) => `${t.title} (day ${trimNumber(t.start)}–${trimNumber(t.end)})`).join("; ") || "—"}</td></tr>)}</tbody>
      </table>

      <h2>Risks</h2>
      <ul>{report.risks.map((r) => <li key={r.title}><b>[{r.severity}] {r.title}.</b> {r.explanation} Mitigation: {r.mitigation}</li>)}</ul>

      <h2>Recommendations</h2>
      <ol>{report.recommendations.map((r) => <li key={r.action}><b>{r.action}</b> {r.rationale}</li>)}</ol>

      <h2>Planning assumptions</h2>
      <ul>{f.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="print-note">Scores are calculated by code. Requirements, dependencies, risks and recommendations are AI-generated planning estimates, not delivery guarantees.</p>
    </article>
  );
}
