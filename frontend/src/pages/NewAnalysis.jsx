import { useRef, useState } from "react";
import { Card, Icon } from "../components/ui.jsx";
import { SAMPLE_VALUES, STAGES, validate } from "../lib/analytics.js";
import { extractProject } from "../lib/api.js";

function Field({ label, error, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

export function StageList({ run }) {
  const doneCount = run.done.length;
  return (
    <ol className="stages">
      {STAGES.map(([id, name, text], index) => {
        const state = run.done.includes(id) ? "done" : run.status === "running" && index === doneCount ? "active" : "idle";
        return (
          <li key={id} className={`stage stage-${state}`}>
            <span className="stage-mark">{state === "done" ? <Icon name="check" size={14} /> : index + 1}</span>
            <div>
              <b>{name}</b>
              <small>{text}</small>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function NewAnalysis({ values, setValues, run, onSubmit }) {
  const [errors, setErrors] = useState({});
  const [upload, setUpload] = useState({ busy: false, message: "", error: "" });
  const fileInput = useRef(null);

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  function submit(event) {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length === 0) onSubmit(values);
  }

  async function readFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUpload({ busy: true, message: "", error: "" });
    try {
      const data = await extractProject(file);
      setValues((current) => ({
        ...current,
        projectName: data.project_name || current.projectName,
        description: data.project_description || current.description,
        deadlineWeeks: data.deadline_weeks ? String(data.deadline_weeks) : current.deadlineWeeks,
        teamSize: data.team_size ? String(data.team_size) : current.teamSize,
        budget: data.budget != null ? String(data.budget) : current.budget,
        currency: data.budget_currency || current.currency,
        technologies: data.preferred_technologies?.length ? data.preferred_technologies.join(", ") : current.technologies,
        skills: data.available_team_skills?.length ? data.available_team_skills.join(", ") : current.skills,
      }));
      setErrors({});
      setUpload({ busy: false, message: `Filled in the form from ${file.name}. Check each field before analyzing.`, error: "" });
    } catch (error) {
      setUpload({ busy: false, message: "", error: error.message });
    }
  }

  const running = run.status === "running";

  return (
    <div className="split">
      <Card title="Project details" className="form-card" action={
        <button type="button" className="btn btn-ghost" onClick={() => { setValues(SAMPLE_VALUES); setErrors({}); }}>
          <Icon name="spark" size={16} /> Use sample project
        </button>
      }>
        <form onSubmit={submit} noValidate>
          <Field label="Project name" error={errors.projectName}>
            <input name="projectName" value={values.projectName} onChange={update} maxLength={120} placeholder="Student Attendance Management System" />
          </Field>
          <Field label="What will it do?" error={errors.description} hint="Two or three sentences are enough.">
            <textarea name="description" rows={4} value={values.description} onChange={update} placeholder="Describe who uses the system and what they can do." />
          </Field>
          <div className="grid-3">
            <Field label="Deadline (weeks)" error={errors.deadlineWeeks}>
              <input name="deadlineWeeks" type="number" min="0" step="any" value={values.deadlineWeeks} onChange={update} />
            </Field>
            <Field label="Team size" error={errors.teamSize}>
              <input name="teamSize" type="number" min="1" step="1" value={values.teamSize} onChange={update} />
            </Field>
            <Field label="Budget" error={errors.budget}>
              <div className="input-pair">
                <input name="budget" type="number" min="0" step="any" value={values.budget} onChange={update} />
                <select name="currency" value={values.currency} onChange={update} aria-label="Budget currency">
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </Field>
          </div>
          <Field label="Preferred technologies" hint="Separate with commas.">
            <input name="technologies" value={values.technologies} onChange={update} placeholder="Python, FastAPI, React" />
          </Field>
          <Field label="Team skills" hint="Separate with commas.">
            <input name="skills" value={values.skills} onChange={update} placeholder="Python, SQL, UI design" />
          </Field>
          {run.status === "error" && <p className="alert" role="alert">{run.error}</p>}
          <button className="btn btn-primary" type="submit" disabled={running}>
            {running ? "Analyzing…" : "Analyze project"}
          </button>
        </form>
      </Card>

      <div className="stack">
        <Card title={running ? "Analysis in progress" : "How the analysis runs"}>
          <StageList run={run} />
          {!running && <p className="muted small">Scores are calculated by code. Requirements, dependencies, risks and advice come from Gemini.</p>}
        </Card>
        <Card title="Start from a document">
          <p className="muted">Upload a proposal and the form fills itself. Supports PDF, Word, text and Markdown up to 5 MB.</p>
          <input ref={fileInput} type="file" accept=".pdf,.docx,.txt,.md" onChange={readFile} hidden />
          <button type="button" className="btn btn-ghost" disabled={upload.busy} onClick={() => fileInput.current?.click()}>
            <Icon name="upload" size={16} /> {upload.busy ? "Reading document…" : "Upload proposal"}
          </button>
          {upload.message && <p className="notice" role="status">{upload.message}</p>}
          {upload.error && <p className="alert" role="alert">{upload.error}</p>}
        </Card>
      </div>
    </div>
  );
}
