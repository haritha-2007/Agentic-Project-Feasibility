import { useCallback, useEffect, useState } from "react";
import { Card, Icon } from "./components/ui.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import NewAnalysis, { StageList } from "./pages/NewAnalysis.jsx";
import Report, { NoReport } from "./pages/Report.jsx";
import History from "./pages/History.jsx";
import Compare from "./pages/Compare.jsx";
import PrintReport from "./pages/PrintReport.jsx";
import { EMPTY_VALUES, buildRequest, requestToValues } from "./lib/analytics.js";
import { analyze, deleteHistoryItem, fetchHistory, fetchHistoryItem } from "./lib/api.js";

const NAV = [
  ["dashboard", "Dashboard", "dashboard"],
  ["report", "Report", "report"],
  ["compare", "Compare", "compare"],
  ["history", "History", "history"],
];
const TITLES = { dashboard: "Dashboard", new: "New analysis", report: "Report", compare: "Compare scenarios", history: "History" };

let counter = 0;
const nextKey = () => `scenario-${(counter += 1)}`;

function readTheme() {
  try {
    const saved = window.localStorage.getItem("feasibility-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* storage unavailable */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function App() {
  const [theme, setTheme] = useState(readTheme);
  const [page, setPage] = useState("dashboard");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [values, setValues] = useState(EMPTY_VALUES);
  const [run, setRun] = useState({ status: "idle", done: [], error: "" });
  const [scenarios, setScenarios] = useState([]);
  const [activeKey, setActiveKey] = useState(null);
  const [notice, setNotice] = useState("");
  const current = scenarios.find((s) => s.key === activeKey) || null;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("feasibility-theme", theme);
    } catch {
      /* storage unavailable */
    }
  }, [theme]);

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await fetchHistory());
      setHistoryError("");
    } catch (error) {
      setHistoryError(error.message);
    }
  }, []);
  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  function go(next) {
    setNotice("");
    setPage(next);
  }

  async function execute(request, { label, reset }) {
    setRun({ status: "running", done: [], error: "" });
    try {
      const { report, analysisId } = await analyze(request, (stage) =>
        setRun((state) => ({ ...state, done: [...state.done, stage] })),
      );
      const scenario = { key: nextKey(), label, request, report, analysisId, edited: false };
      setScenarios((previous) => (reset ? [scenario] : [...previous, scenario]));
      setActiveKey(scenario.key);
      setRun({ status: "idle", done: [], error: "" });
      refreshHistory();
      return scenario;
    } catch (error) {
      setRun({ status: "error", done: [], error: error.message });
      return null;
    }
  }

  async function submitNew(formValues) {
    const scenario = await execute(buildRequest(formValues), { label: "Original", reset: true });
    if (scenario) go("report");
  }

  async function runScenario(formValues) {
    const label = `Scenario ${scenarios.length + 1}`;
    const scenario = await execute(buildRequest(formValues), { label, reset: false });
    if (scenario) setNotice(`${label} added. Switch scenarios from the menu above, or open Compare to see them side by side.`);
  }

  async function openHistory(id) {
    try {
      const record = await fetchHistoryItem(id);
      const scenario = { key: nextKey(), label: "Original", request: record.request, report: record.report, analysisId: id, edited: false };
      setScenarios([scenario]);
      setActiveKey(scenario.key);
      setRun({ status: "idle", done: [], error: "" });
      go("report");
    } catch (error) {
      setHistoryError(error.message);
    }
  }

  async function compareHistory(id) {
    try {
      const record = await fetchHistoryItem(id);
      const scenario = { key: nextKey(), label: record.report.project_name, request: record.request, report: record.report, analysisId: id, edited: false };
      setScenarios((previous) => [...previous, scenario]);
      setActiveKey((key) => key || scenario.key);
      go("compare");
    } catch (error) {
      setHistoryError(error.message);
    }
  }

  async function removeHistory(id) {
    try {
      await deleteHistoryItem(id);
      await refreshHistory();
    } catch (error) {
      setHistoryError(error.message);
    }
  }

  function recalculated(report) {
    setScenarios((previous) => previous.map((s) => (s.key === activeKey ? { ...s, report, edited: true } : s)));
  }

  function newAnalysis() {
    if (current) setValues(requestToValues(current.request));
    go("new");
  }

  let view;
  if (page === "dashboard") {
    view = <Dashboard history={history} current={current} error={historyError} onNew={() => go("new")} onOpen={openHistory} />;
  } else if (page === "new") {
    view = <NewAnalysis values={values} setValues={setValues} run={run} onSubmit={submitNew} />;
  } else if (page === "report") {
    view = current ? (
      <>
        {run.status === "running" && <Card title="Running scenario"><StageList run={run} /></Card>}
        {run.status === "error" && <p className="alert" role="alert">{run.error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <Report
          scenario={current}
          scenarios={scenarios}
          running={run.status === "running"}
          onSelect={setActiveKey}
          onRecalculated={recalculated}
          onRunScenario={runScenario}
          onCompare={() => go("compare")}
        />
      </>
    ) : (
      <NoReport onNew={() => go("new")} />
    );
  } else if (page === "compare") {
    view = (
      <Compare
        scenarios={scenarios}
        activeKey={activeKey}
        onOpen={(key) => { setActiveKey(key); go("report"); }}
        onRemove={(key) => { setScenarios((p) => p.filter((s) => s.key !== key)); if (key === activeKey) setActiveKey(scenarios.find((s) => s.key !== key)?.key || null); }}
        onNew={() => go("new")}
      />
    );
  } else {
    view = <History history={history} error={historyError} onOpen={openHistory} onCompare={compareHistory} onDelete={removeHistory} onNew={() => go("new")} />;
  }

  return (
    <>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand"><span className="brand-mark" aria-hidden="true" /> Feasibility</div>
          <button className="btn-new" onClick={newAnalysis}>
            <span className="btn-new-plus"><Icon name="plus" size={16} /></span> New analysis
          </button>
          <nav aria-label="Main">
            {NAV.map(([id, label, icon]) => (
              <button key={id} className={page === id ? "nav nav-on" : "nav"} aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
                <Icon name={icon} size={18} /> {label}
              </button>
            ))}
          </nav>
          <button className="nav nav-theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
            <Icon name={theme === "dark" ? "sun" : "moon"} size={18} /> {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
        </aside>
        <main className="main">
          <header className="topbar">
            <h1>{TITLES[page]}</h1>
            {current && page !== "report" && <button className="pill-btn" onClick={() => go("report")}>{current.report.project_name}</button>}
          </header>
          {view}
        </main>
      </div>
      <PrintReport scenario={current} />
    </>
  );
}
