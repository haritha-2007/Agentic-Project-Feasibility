import { useState } from "react";
import { Card, Chip, Empty, Icon } from "../components/ui.jsx";
import { ScoreRing } from "../components/charts.jsx";
import { feasibilityLabel, money, trimNumber } from "../lib/analytics.js";

export default function History({ history, error, onOpen, onCompare, onDelete, onNew }) {
  const [query, setQuery] = useState("");
  if (!history.length) {
    return (
      <Empty title="Nothing saved yet" action={<button className="btn btn-primary" onClick={onNew}>New analysis</button>}>
        {error || "Every finished analysis is saved here so you can reopen or compare it later."}
      </Empty>
    );
  }
  const shown = history.filter((item) => item.project_name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Card
      title="Past analyses"
      action={<input className="search" type="search" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search projects" />}
    >
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Project</th><th>Date</th><th>Deadline</th><th>Team</th><th>Budget</th><th>Status</th><th>Score</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const status = feasibilityLabel(item.overall_score);
              return (
                <tr key={item.id}>
                  <td><button className="link" onClick={() => onOpen(item.id)}>{item.project_name}</button></td>
                  <td>{new Date(item.created_at).toLocaleDateString()}</td>
                  <td>{trimNumber(item.deadline_days / 7)} wk</td>
                  <td>{item.team_size}</td>
                  <td>{money(item.budget, item.budget_currency)}</td>
                  <td><Chip tone={status.tone}>{status.label}</Chip></td>
                  <td><ScoreRing value={item.overall_score} /></td>
                  <td className="actions">
                    <button className="btn btn-small" onClick={() => onCompare(item.id)}>Add to compare</button>
                    <button className="icon-btn" aria-label={`Delete ${item.project_name}`} onClick={() => { if (window.confirm(`Delete "${item.project_name}" from history?`)) onDelete(item.id); }}>
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!shown.length && <p className="muted pad">No project matches “{query}”.</p>}
      </div>
    </Card>
  );
}
