import { Card, Chip, Empty, Icon } from "../components/ui.jsx";
import { Gauge, ScoreRing, WorkloadDots } from "../components/charts.jsx";
import { feasibilityLabel, money, planWork, trimNumber } from "../lib/analytics.js";
import { severityTone } from "../components/ui.jsx";

function Stat({ tone, label, value, note }) {
  return (
    <div className={`stat stat-${tone}`}>
      <span className="stat-dot" />
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

export default function Dashboard({ history, current, onNew, onOpen, error }) {
  if (!history.length && !current) {
    return (
      <Empty
        title="No analyses yet"
        action={<button className="btn btn-primary" onClick={onNew}><Icon name="plus" size={16} /> Analyze your first project</button>}
      >
        {error || "Describe a project idea and get scores, risks, a timeline and a team plan in about a minute."}
      </Empty>
    );
  }

  const scores = history.map((item) => item.overall_score);
  const average = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const best = scores.length ? Math.max(...scores) : 0;
  const strong = history.filter((item) => item.overall_score >= 65).length;
  const middle = history.filter((item) => item.overall_score >= 45 && item.overall_score < 65).length;
  const weak = history.filter((item) => item.overall_score < 45).length;
  const latest = current?.report.feasibility.overall_feasibility_score ?? history[0]?.overall_score ?? 0;

  const plan = current
    ? planWork(
        current.report.requirements,
        current.report.dependency_analysis.edges,
        current.request.team_size,
        current.report.dependency_analysis.critical_path_requirement_ids,
      )
    : null;

  return (
    <div className="stack">
      <Card title="Overview">
        <div className="stats">
          <Stat tone="purple" label="Analyses run" value={history.length} note="saved on this computer" />
          <Stat tone="orange" label="Average score" value={`${average}/100`} note={feasibilityLabel(average).label} />
          <Stat tone="blue" label="Best score" value={`${best}/100`} note="highest so far" />
          <Stat tone="yellow" label="Need rework" value={weak} note="below 45 overall" />
        </div>
      </Card>

      <div className="split split-wide">
        <Card title="Project summary">
          {history.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Name</th><th>Team</th><th>Effort</th><th>Cost</th><th>Status</th><th>Score</th></tr>
                </thead>
                <tbody>
                  {history.slice(0, 6).map((item) => {
                    const status = feasibilityLabel(item.overall_score);
                    return (
                      <tr key={item.id} className="row-link" onClick={() => onOpen(item.id)}>
                        <td><button className="link" onClick={(e) => { e.stopPropagation(); onOpen(item.id); }}>{item.project_name}</button></td>
                        <td>{item.team_size}</td>
                        <td>{trimNumber(item.total_effort_days)} d</td>
                        <td>{money(item.estimated_cost, item.budget_currency)}</td>
                        <td><Chip tone={status.tone}>{status.label}</Chip></td>
                        <td><ScoreRing value={item.overall_score} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">Saved analyses appear here.</p>
          )}
        </Card>

        <Card title="Overall feasibility">
          <Gauge value={latest} label="Latest feasibility score" />
          <p className="gauge-note">{current ? current.report.project_name : history[0]?.project_name}</p>
          <div className="counts">
            <div><strong>{history.length}</strong><span>Total</span></div>
            <div className="c-good"><strong>{strong}</strong><span>Feasible</span></div>
            <div className="c-warn"><strong>{middle}</strong><span>Moderate</span></div>
            <div className="c-bad"><strong>{weak}</strong><span>Low</span></div>
          </div>
        </Card>
      </div>

      {current && (
        <div className="split split-wide">
          <Card title="Next actions">
            <ul className="tasks">
              {current.report.recommendations.map((item) => (
                <li key={item.action}><span className="task-check"><Icon name="check" size={12} /></span><span>{item.action}</span></li>
              ))}
              {current.report.risks.slice(0, 3).map((risk) => (
                <li key={risk.title}>
                  <span className="task-check task-open" />
                  <span>{risk.mitigation}</span>
                  <Chip tone={severityTone(risk.severity)}>{risk.severity}</Chip>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Team workload">
            <WorkloadDots members={plan.members} />
            <p className="muted small">Person-days per member for {current.report.project_name}.</p>
          </Card>
        </div>
      )}
    </div>
  );
}
