import { Card, Empty } from "../components/ui.jsx";
import { Radar } from "../components/charts.jsx";
import { DIMENSIONS, money, trimNumber, weeksOf } from "../lib/analytics.js";

const COLORS = ["#f05a22", "#2d6a9f", "#2f9e5b", "#8d5fd3", "#d4a017", "#c2417a"];

function Delta({ value }) {
  if (!value) return <small className="delta">no change</small>;
  return <small className={`delta ${value > 0 ? "delta-up" : "delta-down"}`}>{value > 0 ? "+" : ""}{value}</small>;
}

export default function Compare({ scenarios, activeKey, onOpen, onRemove, onNew }) {
  if (scenarios.length < 2) {
    return (
      <Empty title="Add a second scenario to compare" action={<button className="btn btn-primary" onClick={onNew}>New analysis</button>}>
        Open a report and use the What-if tab to try a different deadline, team size or budget. You can also add past analyses from History.
      </Empty>
    );
  }
  const base = scenarios[0];
  const axes = DIMENSIONS.map(([label]) => label);
  return (
    <div className="stack">
      <div className="split split-wide">
        <Card title="Scenario comparison">
          <div className="table-wrap">
            <table className="table compare-table">
              <thead>
                <tr>
                  <th>Measure</th>
                  {scenarios.map((s, i) => (
                    <th key={s.key}>
                      <span className="swatch" style={{ background: COLORS[i % COLORS.length] }} />
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="row-strong">
                  <td>Overall score</td>
                  {scenarios.map((s, i) => {
                    const v = s.report.feasibility.overall_feasibility_score;
                    return <td key={s.key}><b>{v}</b>{i > 0 && <Delta value={v - base.report.feasibility.overall_feasibility_score} />}</td>;
                  })}
                </tr>
                {DIMENSIONS.map(([label, field]) => (
                  <tr key={field}>
                    <td>{label}</td>
                    {scenarios.map((s, i) => {
                      const v = s.report.feasibility[field];
                      return (
                        <td key={s.key}>
                          <div className="minibar"><i style={{ width: `${v}%` }} /></div>
                          {v}{i > 0 && <Delta value={v - base.report.feasibility[field]} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr><td>Deadline</td>{scenarios.map((s) => <td key={s.key}>{trimNumber(weeksOf(s.request))} weeks</td>)}</tr>
                <tr><td>Team size</td>{scenarios.map((s) => <td key={s.key}>{s.request.team_size}</td>)}</tr>
                <tr><td>Budget</td>{scenarios.map((s) => <td key={s.key}>{money(s.request.budget, s.request.budget_currency)}</td>)}</tr>
                <tr><td>Effort</td>{scenarios.map((s) => <td key={s.key}>{trimNumber(s.report.feasibility.estimated_total_effort_days)} days</td>)}</tr>
                <tr><td>Estimated cost</td>{scenarios.map((s) => <td key={s.key}>{money(s.report.feasibility.estimated_cost, s.report.feasibility.budget_currency)}</td>)}</tr>
                <tr>
                  <td />
                  {scenarios.map((s) => (
                    <td key={s.key} className="actions">
                      <button className="btn btn-small" disabled={s.key === activeKey} onClick={() => onOpen(s.key)}>{s.key === activeKey ? "Open now" : "Open"}</button>
                      {scenarios.length > 2 && <button className="btn btn-small btn-quiet" onClick={() => onRemove(s.key)}>Remove</button>}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">Changes are measured against the first scenario. Each scenario is a full analysis, so requirements can differ between them.</p>
        </Card>
        <Card title="Shape of each scenario">
          <Radar axes={axes} series={scenarios.map((s, i) => ({
            label: s.label,
            color: COLORS[i % COLORS.length],
            values: DIMENSIONS.map(([, field]) => s.report.feasibility[field]),
          }))} />
        </Card>
      </div>
    </div>
  );
}
