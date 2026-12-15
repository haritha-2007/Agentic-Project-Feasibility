import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Chip, Empty, Icon, severityTone } from "../components/ui.jsx";
import { Gauge, Radar, WorkloadDots, scoreColor } from "../components/charts.jsx";
import DependencyGraph from "../components/DependencyGraph.jsx";
import Gantt from "../components/Gantt.jsx";
import {
  DIMENSIONS,
  SEVERITIES,
  costBreakdown,
  deadlineDaysOf,
  downloadJson,
  feasibilityLabel,
  getDimensionEvidence,
  money,
  planWork,
  readable,
  reportToText,
  requestToValues,
  riskMatrix,
  slug,
  splitList,
  trimNumber,
  validate,
  weeksOf,
} from "../lib/analytics.js";
import { askAssistant, recalculate } from "../lib/api.js";

const TABS = [
  ["overview", "Overview"],
  ["requirements", "Requirements"],
  ["dependencies", "Dependencies"],
  ["timeline", "Timeline"],
  ["team", "Team and cost"],
  ["risks", "Risks"],
  ["whatif", "What-if"],
  ["assistant", "Assistant"],
];

const METHOD = {
  requirements: "AI-generated",
  dependencies: "AI + code checks",
  feasibility: "Calculated by code",
  risks: "AI-generated",
  recommendations: "AI-generated",
};

const stableDraft = (draft) =>
  JSON.stringify([draft.requirements.map((r) => [r.id, r.title, r.priority, r.estimated_effort_days]), draft.edges.map((e) => [e.prerequisite_id, e.dependent_id])]);

/* ---------- Overview ---------- */

function Overview({ report, request }) {
  const f = report.feasibility;
  const status = feasibilityLabel(f.overall_feasibility_score);
  return (
    <div className="stack">
      <div className="split">
        <Card title="Overall feasibility">
          <Gauge value={f.overall_feasibility_score} label="Overall feasibility" />
          <div className="center"><Chip tone={status.tone}>{status.label}</Chip></div>
          <dl className="facts">
            <div><dt>Effort</dt><dd>{trimNumber(f.estimated_total_effort_days)} days</dd></div>
            <div><dt>Cost</dt><dd>{money(f.estimated_cost, f.budget_currency)}</dd></div>
            <div><dt>Deadline</dt><dd>{trimNumber(weeksOf(request))} wk</dd></div>
            <div><dt>Team</dt><dd>{request.team_size}</dd></div>
          </dl>
        </Card>
        <Card title="Score shape">
          <Radar
            axes={DIMENSIONS.map(([label]) => label)}
            series={[{ label: "Scores", color: "#f05a22", values: DIMENSIONS.map(([, field]) => f[field]) }]}
          />
        </Card>
      </div>

      <Card title="Why each score">
        <div className="dims">
          {DIMENSIONS.map(([label, field, key]) => {
            const evidence = getDimensionEvidence(key, report, request);
            const value = f[field];
            return (
              <details key={key} className="dim">
                <summary>
                  <span className="dim-name">{label}</span>
                  <span className="dim-bar"><i style={{ width: `${value}%`, background: scoreColor(value) }} /></span>
                  <b>{value}</b>
                </summary>
                <p>{evidence.explanation}</p>
                <ul>{evidence.factors.map((text) => <li key={text}>{text}</li>)}</ul>
                {evidence.assumptions.length > 0 && <p className="muted small">Assumes: {evidence.assumptions.join(" ")}</p>}
              </details>
            );
          })}
        </div>
        <p className="muted small">Overall = Schedule 25%, Budget 15%, Technical 20%, Team 20%, Dependency 20%.</p>
      </Card>

      <div className="split">
        <Card title="Recommendations">
          <ol className="advice">
            {report.recommendations.map((item) => (
              <li key={item.action}><b>{item.action}</b><span>{item.rationale}</span></li>
            ))}
          </ol>
        </Card>
        <Card title="How this report was made">
          <ul className="methods">
            {Object.entries(report.analysis_methods || {}).map(([key, value]) => (
              <li key={key}><span className="cap">{readable(key)}</span><Chip tone={value === "deterministic" ? "good" : "neutral"}>{value === "deterministic" ? "calculated by code" : value}</Chip></li>
            ))}
          </ul>
          {f.assumptions?.length > 0 && (
            <>
              <h4>Planning assumptions</h4>
              <ul className="plain">{f.assumptions.map((text) => <li key={text}>{text}</li>)}</ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ---------- Editable requirements and dependency links ---------- */

function RecalcBar({ dirty, busy, error, onRecalculate, onReset }) {
  return (
    <div className={`recalc ${dirty ? "recalc-on" : ""}`}>
      <span>{dirty ? "You changed the plan. Recalculate to update every score." : "Edit effort, priority, requirements or links. Scores are recalculated by the backend without calling Gemini."}</span>
      <div>
        <button className="btn btn-ghost btn-small" disabled={!dirty || busy} onClick={onReset}>Undo edits</button>
        <button className="btn btn-primary btn-small" disabled={!dirty || busy} onClick={onRecalculate}>{busy ? "Recalculating…" : "Recalculate scores"}</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
    </div>
  );
}

function Requirements({ draft, setDraft, recalc }) {
  const [form, setForm] = useState({ title: "", effort: "3", priority: "medium" });
  const [formError, setFormError] = useState("");
  const change = (id, patch) =>
    setDraft((d) => ({ ...d, requirements: d.requirements.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const remove = (id) =>
    setDraft((d) => ({
      requirements: d.requirements.filter((r) => r.id !== id),
      edges: d.edges.filter((e) => e.prerequisite_id !== id && e.dependent_id !== id),
    }));
  function add(event) {
    event.preventDefault();
    const effort = Number(form.effort);
    if (!form.title.trim()) return setFormError("Enter a name for the requirement.");
    if (!Number.isFinite(effort) || effort <= 0) return setFormError("Effort must be above zero days.");
    setFormError("");
    setDraft((d) => {
      let n = d.requirements.length + 1;
      while (d.requirements.some((r) => r.id === `req-${n}`)) n += 1;
      return {
        ...d,
        requirements: [...d.requirements, { id: `req-${n}`, title: form.title.trim(), description: form.title.trim(), priority: form.priority, estimated_effort_days: effort, required_skills: [], required_technologies: [] }],
      };
    });
    setForm({ title: "", effort: "3", priority: "medium" });
  }
  return (
    <div className="stack">
      <RecalcBar {...recalc} />
      <Card title={`Requirements (${draft.requirements.length})`}>
        <div className="table-wrap">
          <table className="table req-table">
            <thead><tr><th>ID</th><th>Requirement</th><th>Priority</th><th>Effort (days)</th><th>Needs</th><th><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {draft.requirements.map((item) => (
                <tr key={item.id}>
                  <td className="mono">{item.id}</td>
                  <td>
                    <input aria-label={`Title of ${item.id}`} value={item.title} onChange={(e) => change(item.id, { title: e.target.value })} />
                    {item.description && item.description !== item.title && <small className="muted block">{item.description}</small>}
                  </td>
                  <td>
                    <select aria-label={`Priority of ${item.id}`} value={item.priority} onChange={(e) => change(item.id, { priority: e.target.value })}>
                      <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                    </select>
                  </td>
                  <td><input className="num" type="number" min="0.5" step="0.5" aria-label={`Effort of ${item.id}`} value={item.estimated_effort_days} onChange={(e) => change(item.id, { estimated_effort_days: e.target.value === "" ? "" : Number(e.target.value) })} /></td>
                  <td className="tags">{[...(item.required_technologies || []), ...(item.required_skills || [])].slice(0, 5).map((t) => <span key={t} className="tag">{t}</span>)}</td>
                  <td><button className="icon-btn" aria-label={`Remove ${item.id}`} disabled={draft.requirements.length <= 1} onClick={() => remove(item.id)}><Icon name="trash" size={16} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="add-row" onSubmit={add}>
          <input placeholder="Add a requirement" aria-label="New requirement name" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input className="num" type="number" min="0.5" step="0.5" aria-label="New requirement effort in days" value={form.effort} onChange={(e) => setForm({ ...form, effort: e.target.value })} />
          <select aria-label="New requirement priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
          <button className="btn btn-small" type="submit"><Icon name="plus" size={14} /> Add</button>
        </form>
        {formError && <p className="field-error">{formError}</p>}
      </Card>
    </div>
  );
}

function Dependencies({ report, draft, setDraft, recalc }) {
  const [link, setLink] = useState({ from: "", to: "" });
  const [error, setError] = useState("");
  const titleOf = (id) => draft.requirements.find((r) => r.id === id)?.title || id;
  function add(event) {
    event.preventDefault();
    if (!link.from || !link.to) return setError("Choose both requirements.");
    if (link.from === link.to) return setError("A requirement cannot depend on itself.");
    if (draft.edges.some((e) => e.prerequisite_id === link.from && e.dependent_id === link.to)) return setError("That link already exists.");
    setError("");
    setDraft((d) => ({ ...d, edges: [...d.edges, { prerequisite_id: link.from, dependent_id: link.to, rationale: "Added manually." }] }));
    setLink({ from: "", to: "" });
  }
  const analysis = report.dependency_analysis;
  return (
    <div className="stack">
      <RecalcBar {...recalc} />
      <Card title="Dependency graph" action={<Chip tone="neutral">Critical path {trimNumber(analysis.critical_path_effort_days)} days</Chip>}>
        <DependencyGraph analysis={analysis} />
        <p className="muted small">Orange boxes and arrows are the critical path: delaying any of them delays the whole project. Hover a link to see why it exists. The graph refreshes after you recalculate.</p>
      </Card>
      <div className="split">
        <Card title="Links">
          {draft.edges.length === 0 && <p className="muted">No dependencies. Every requirement can start at once.</p>}
          <ul className="links">
            {draft.edges.map((edge) => (
              <li key={`${edge.prerequisite_id}-${edge.dependent_id}`}>
                <span><b>{titleOf(edge.prerequisite_id)}</b> before <b>{titleOf(edge.dependent_id)}</b><small className="muted block">{edge.rationale}</small></span>
                <button className="icon-btn" aria-label="Remove link" onClick={() => setDraft((d) => ({ ...d, edges: d.edges.filter((e) => e !== edge) }))}><Icon name="trash" size={16} /></button>
              </li>
            ))}
          </ul>
          <form className="add-row" onSubmit={add}>
            <select aria-label="Prerequisite" value={link.from} onChange={(e) => setLink({ ...link, from: e.target.value })}>
              <option value="">Finish first…</option>
              {draft.requirements.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
            </select>
            <select aria-label="Dependent" value={link.to} onChange={(e) => setLink({ ...link, to: e.target.value })}>
              <option value="">Then start…</option>
              {draft.requirements.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
            </select>
            <button className="btn btn-small" type="submit"><Icon name="plus" size={14} /> Link</button>
          </form>
          {error && <p className="field-error">{error}</p>}
        </Card>
        <Card title="Busiest requirements">
          <ul className="plain">
            {analysis.nodes.slice().sort((a, b) => b.dependent_count - a.dependent_count).slice(0, 5).map((n) => (
              <li key={n.requirement_id}><b>{n.title}</b> unlocks {n.dependent_count}, waits on {n.dependency_count}{analysis.high_dependency_requirement_ids.includes(n.requirement_id) && <> · <Chip tone="warn">high dependency</Chip></>}</li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

/* ---------- Timeline, team and cost ---------- */

function usePlan(report, request) {
  return useMemo(
    () => planWork(report.requirements, report.dependency_analysis.edges, request.team_size, report.dependency_analysis.critical_path_requirement_ids),
    [report, request.team_size],
  );
}

function Timeline({ report, request }) {
  const plan = usePlan(report, request);
  const deadline = deadlineDaysOf(request);
  const late = plan.makespan > deadline;
  return (
    <Card title="Timeline" action={<Chip tone={late ? "bad" : "good"}>{late ? `Ends ${trimNumber(plan.makespan - deadline)} days after the deadline` : `Finishes ${trimNumber(deadline - plan.makespan)} days before the deadline`}</Chip>}>
      <Gantt plan={plan} deadlineDays={deadline} />
      <p className="muted small">An indicative plan: each requirement is done by one person, people work in parallel, and nothing starts before its prerequisites finish. It ends on day {trimNumber(plan.makespan)} of {deadline}. The feasibility score assumes work can be split further, so the two can differ.</p>
    </Card>
  );
}

function TeamAndCost({ report, request }) {
  const plan = usePlan(report, request);
  const cost = costBreakdown(report.requirements, report.feasibility.budget_currency);
  const over = cost.total > request.budget;
  return (
    <div className="stack">
      <div className="split">
        <Card title="Who does what">
          <WorkloadDots members={plan.members} />
          <ul className="members">
            {plan.members.map((m) => (
              <li key={m.name}>
                <b>{m.name}</b> <span className="muted">{trimNumber(m.load)} days</span>
                <div className="tags">{m.tasks.length ? m.tasks.map((t) => <span key={t.id} className="tag" title={`day ${trimNumber(t.start)} to ${trimNumber(t.end)}`}>{t.title}</span>) : <span className="muted small">No work assigned. The team is larger than the plan needs.</span>}</div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Cost by requirement" action={<Chip tone={over ? "bad" : "good"}>{over ? "Over budget" : "Within budget"}</Chip>}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Requirement</th><th>Days</th><th>Cost</th><th>Share</th></tr></thead>
              <tbody>
                {cost.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.title}</td><td>{trimNumber(row.effort)}</td><td>{money(row.cost, report.feasibility.budget_currency)}</td>
                    <td><div className="minibar"><i style={{ width: `${Math.round(row.share * 100)}%` }} /></div></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total</td><td>{trimNumber(report.feasibility.estimated_total_effort_days)}</td><td>{money(cost.total, report.feasibility.budget_currency)}</td><td>of {money(request.budget, request.budget_currency)}</td></tr></tfoot>
            </table>
          </div>
          <p className="muted small">Cost assumes {money(cost.rate, report.feasibility.budget_currency)} per person-day, the same rate the budget score uses.</p>
        </Card>
      </div>
    </div>
  );
}

/* ---------- Risks ---------- */

function Risks({ report }) {
  const rows = riskMatrix(report.risks, report.requirements);
  return (
    <div className="stack">
      <Card title="Risk matrix">
        <div className="table-wrap">
          <table className="table matrix">
            <thead><tr><th>Area</th>{SEVERITIES.map((s) => <th key={s}>{s}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  {SEVERITIES.map((s) => (
                    <td key={s}>
                      {row.cells[s].map((risk) => <span key={risk.title} className={`pill pill-${severityTone(s)}`} title={risk.title}>{risk.title}</span>)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">Risks are grouped by the requirement they affect and by severity. Gemini does not rate how likely each risk is, so likelihood is not shown.</p>
      </Card>
      <div className="grid-cards">
        {report.risks.map((risk) => (
          <Card key={risk.title} title={risk.title} action={<Chip tone={severityTone(risk.severity)}>{risk.severity}</Chip>}>
            <p>{risk.explanation}</p>
            <p className="muted small"><b>Affects:</b> {risk.affected_requirement_or_area}</p>
            <p className="mitigation"><b>Mitigation:</b> {risk.mitigation}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ---------- What-if ---------- */

function WhatIf({ request, running, onRun, scenarioCount, onCompare }) {
  const [values, setValues] = useState(() => requestToValues(request));
  const [errors, setErrors] = useState({});
  useEffect(() => {
    setValues(requestToValues(request));
  }, [request]);
  const set = (patch) => setValues((v) => ({ ...v, ...patch }));
  const presets = [
    ["+1 team member", () => set({ teamSize: String(Number(values.teamSize) + 1) })],
    ["+2 weeks", () => set({ deadlineWeeks: String(Number(values.deadlineWeeks) + 2) })],
    ["+25% budget", () => set({ budget: String(Math.round(Number(values.budget) * 1.25)) })],
  ];
  function submit(event) {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (!Object.keys(found).length) onRun(values);
  }
  const input = (name, label, props = {}) => (
    <label className="field"><span className="field-label">{label}</span>
      <input name={name} value={values[name]} onChange={(e) => set({ [name]: e.target.value })} {...props} />
      {errors[name] && <span className="field-error">{errors[name]}</span>}
    </label>
  );
  return (
    <Card title="Try different constraints" action={scenarioCount > 1 ? <button className="btn btn-small" onClick={onCompare}>Compare {scenarioCount} scenarios</button> : null}>
      <p className="muted">Change the limits and run a fresh analysis of the same project. Each run is kept as a scenario so you can compare them.</p>
      <div className="presets">{presets.map(([label, apply]) => <button key={label} type="button" className="btn btn-ghost btn-small" onClick={apply}>{label}</button>)}</div>
      <form onSubmit={submit} noValidate>
        <div className="grid-3">
          {input("deadlineWeeks", "Deadline (weeks)", { type: "number", min: "0", step: "any" })}
          {input("teamSize", "Team size", { type: "number", min: "1", step: "1" })}
          {input("budget", `Budget (${values.currency})`, { type: "number", min: "0", step: "any" })}
        </div>
        {input("technologies", "Preferred technologies")}
        {input("skills", "Team skills")}
        <button className="btn btn-primary" type="submit" disabled={running}>{running ? "Running scenario…" : "Run as new scenario"}</button>
      </form>
    </Card>
  );
}

/* ---------- Assistant ---------- */

const SUGGESTIONS = ["Which score is hurting us most?", "How can we raise the schedule score?", "What should we cut if we have two fewer weeks?"];

function Assistant({ request, report }) {
  const [turns, setTurns] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef(null);
  useEffect(() => {
    if (end.current && typeof end.current.scrollIntoView === "function") end.current.scrollIntoView({ block: "nearest" });
  }, [turns, busy]);
  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    setText("");
    setError("");
    const history = turns;
    setTurns([...history, { role: "user", text: q }]);
    setBusy(true);
    try {
      const { answer } = await askAssistant(request, report, q, history);
      setTurns((t) => [...t, { role: "assistant", text: answer }]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Ask about this report">
      <div className="chat" aria-live="polite">
        {turns.length === 0 && (
          <div className="suggest">
            <p className="muted">Ask why a score is what it is, or what to change.</p>
            {SUGGESTIONS.map((s) => <button key={s} className="btn btn-ghost btn-small" onClick={() => ask(s)}>{s}</button>)}
          </div>
        )}
        {turns.map((t, i) => <p key={i} className={`bubble bubble-${t.role}`}>{t.text}</p>)}
        {busy && <p className="bubble bubble-assistant muted">Thinking…</p>}
        {error && <p className="alert" role="alert">{error}</p>}
        <span ref={end} />
      </div>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input aria-label="Your question" placeholder="Ask a question about this analysis" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
        <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}><Icon name="send" size={16} /> Send</button>
      </form>
    </Card>
  );
}

/* ---------- Page ---------- */

export default function Report({ scenario, scenarios, running, onSelect, onRecalculated, onRunScenario, onCompare }) {
  const { report, request } = scenario;
  const [tab, setTab] = useState("overview");
  const fromReport = () => ({ requirements: report.requirements.map((r) => ({ ...r })), edges: report.dependency_analysis.edges.map((e) => ({ ...e })) });
  const [draft, setDraft] = useState(fromReport);
  const [recalcState, setRecalcState] = useState({ busy: false, error: "" });
  const [copied, setCopied] = useState(false);
  useEffect(() => { setDraft(fromReport()); setRecalcState({ busy: false, error: "" }); }, [report]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = stableDraft(draft) !== stableDraft({ requirements: report.requirements, edges: report.dependency_analysis.edges });
  const status = feasibilityLabel(report.feasibility.overall_feasibility_score);

  async function doRecalculate() {
    const invalid = draft.requirements.find((r) => !r.title.trim() || !(Number(r.estimated_effort_days) > 0));
    if (invalid) return setRecalcState({ busy: false, error: `Give ${invalid.id} a name and an effort above zero.` });
    setRecalcState({ busy: true, error: "" });
    try {
      const requirements = draft.requirements.map((r) => ({ ...r, title: r.title.trim(), estimated_effort_days: Number(r.estimated_effort_days) }));
      const result = await recalculate(request, requirements, draft.edges);
      onRecalculated({ ...report, requirements, dependency_analysis: result.dependency_analysis, feasibility: result.feasibility });
    } catch (e) {
      setRecalcState({ busy: false, error: e.message });
    }
  }
  const recalc = { dirty, busy: recalcState.busy, error: recalcState.error, onRecalculate: doRecalculate, onReset: () => { setDraft(fromReport()); setRecalcState({ busy: false, error: "" }); } };

  async function copy() {
    try {
      await navigator.clipboard.writeText(reportToText(report, request));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="stack">
      <div className="report-head">
        <div>
          <h2>{report.project_name}</h2>
          <p className="muted">
            <Chip tone={status.tone}>{status.label}</Chip>{" "}
            {scenario.edited && <Chip tone="warn">Scores recalculated from your edits</Chip>}
          </p>
        </div>
        <div className="head-actions">
          {scenarios.length > 1 && (
            <select aria-label="Scenario" value={scenario.key} onChange={(e) => onSelect(e.target.value)}>
              {scenarios.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          )}
          <button className="btn btn-ghost btn-small" onClick={() => window.print()}><Icon name="print" size={15} /> Save as PDF</button>
          <button className="btn btn-ghost btn-small" onClick={() => downloadJson(`${slug(report.project_name)}.json`, { request, report })}><Icon name="download" size={15} /> JSON</button>
          <button className="btn btn-ghost btn-small" onClick={copy}><Icon name="copy" size={15} /> {copied ? "Copied" : "Copy summary"}</button>
        </div>
      </div>
      {scenario.edited && <p className="notice">Risks and recommendations were written for the original requirements. Run a new scenario from What-if to refresh them.</p>}

      <nav className="tabs" role="tablist" aria-label="Report sections">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "tab tab-on" : "tab"} onClick={() => setTab(id)}>
            {label}{(id === "requirements" || id === "dependencies") && dirty ? " •" : ""}
          </button>
        ))}
      </nav>

      {tab === "overview" && <Overview report={report} request={request} />}
      {tab === "requirements" && <Requirements draft={draft} setDraft={setDraft} recalc={recalc} />}
      {tab === "dependencies" && <Dependencies report={report} draft={draft} setDraft={setDraft} recalc={recalc} />}
      {tab === "timeline" && <Timeline report={report} request={request} />}
      {tab === "team" && <TeamAndCost report={report} request={request} />}
      {tab === "risks" && <Risks report={report} />}
      {tab === "whatif" && <WhatIf request={request} running={running} onRun={onRunScenario} scenarioCount={scenarios.length} onCompare={onCompare} />}
      {tab === "assistant" && <Assistant request={request} report={report} />}
    </div>
  );
}

export function NoReport({ onNew }) {
  return (
    <Empty title="No report open" action={<button className="btn btn-primary" onClick={onNew}>New analysis</button>}>
      Run an analysis or open one from History to see its report.
    </Empty>
  );
}
