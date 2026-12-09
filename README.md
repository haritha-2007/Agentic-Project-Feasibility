# Agentic AI-Based Project Feasibility Analysis System

An academic planning tool that turns a software project idea into scoped
requirements, a dependency analysis, deterministic feasibility scores, risks,
and actionable recommendations. The system analyzes one submission at a time;
it does not save projects or guarantee delivery outcomes.

## Problem statement

Student teams often begin implementation without checking whether the proposed
scope fits their deadline, budget, skills, technology choices, and dependencies.
This project provides a structured first-pass feasibility analysis to support
discussion before development begins.

## Project objective

Accept a project description and constraints, coordinate a small agent workflow,
and return an explainable report. AI-generated planning content is clearly
separated from score calculations performed by backend code.

## System overview and architecture

The React client submits one project to FastAPI. A LangGraph workflow uses the
existing five agent roles, NetworkX validates and summarizes the dependency
graph, and the API returns a typed Pydantic report. Gemini is called only by the
backend.

```mermaid
flowchart LR
    U[Student / Project Guide] --> F[React + Vite Frontend]
    F -->|POST /api/v1/analyze| A[FastAPI + Pydantic]
    A --> O[Orchestrator Agent]
    O --> R[Requirement Analysis Agent]
    R --> D[Dependency Analysis Agent]
    D --> N[NetworkX DAG validation and critical path]
    N --> S[Deterministic Feasibility Analysis Agent]
    S --> K[Risk and Recommendation Agent]
    K --> J[Final report assembly]
    R -. structured generation .-> G[Gemini API]
    D -. dependency proposals .-> G
    K -. risks and actions .-> G
    J -->|Typed JSON response| F
```

### Agent descriptions

1. **Orchestrator Agent** — starts the workflow and passes project state
   through the analysis stages.
2. **Requirement Analysis Agent** — asks Gemini for 3–7 distinct, relevant
   implementation requirements, with effort, priority, technologies, and skills.
3. **Dependency Analysis Agent** — asks Gemini for justified prerequisites.
   NetworkX rejects invalid/cyclic relationships and calculates dependency
   counts and a critical path.
4. **Feasibility Analysis Agent** — calculates schedule, budget, technical,
   team/resource, dependency, and overall scores deterministically from the
   input and earlier analysis.
5. **Risk & Recommendation Agent** — asks Gemini for evidence-based risks and
   practical recommendations using the project and analysis as context.

The final-report workflow node assembles the validated results; it is not an
additional AI agent. The frontend shows the known workflow stages and does not
claim to report execution timings.

## Agentic workflow

1. Validate the submitted project details.
2. Extract scoped requirements.
3. Propose and validate requirement dependencies; calculate the critical path.
4. Calculate feasibility scores and planning assumptions.
5. Generate risks and recommendations from the collected evidence.
6. Assemble and return the final typed report.

## Technology stack

- **Frontend:** React, Vite, JavaScript, responsive CSS, Vitest, Testing Library
- **Backend:** Python, FastAPI, Pydantic, LangGraph
- **Analysis:** Gemini structured output and NetworkX
- **Tests:** pytest with mock Gemini responses; Vitest with mocked HTTP requests

## Backend setup

From the project root in PowerShell:

```powershell
Set-Location .\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend\.env` and set `GEMINI_API_KEY` to a valid key. Then run:

```powershell
python -m uvicorn app.main:app --reload
```

The API listens at `http://127.0.0.1:8000` by default.

## Gemini API configuration

Set `GEMINI_API_KEY` in `backend\.env`; the key is read by the backend and must
never be placed in frontend environment variables or source. `GEMINI_MODEL` is
optional and defaults to `gemini-3.5-flash-lite`. Without a valid key, health
checks still work, but analysis returns a service-unavailable error. Automated
tests use mocks and do not call Gemini.

## Frontend setup

Open another PowerShell window at the project root:

```powershell
Set-Location .\frontend
npm ci
Copy-Item .env.example .env
npm run dev
```

Vite runs at `http://localhost:5173`. `VITE_API_BASE_URL` defaults to
`http://127.0.0.1:8000`; change it in `frontend\.env` only when the backend
uses another base URL. The backend CORS allowlist is limited to the local Vite
origins `localhost:5173` and `127.0.0.1:5173`.

## API endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Backend health response |
| `POST` | `/api/v1/analyze` | Run the agent workflow and return a final report |

Interactive API documentation is available at `http://127.0.0.1:8000/docs`.
Invalid request fields return HTTP 422; missing Gemini configuration returns
503; provider or structured-response failures return 502. Unexpected server
errors return a sanitized 500 response.

### Example project input

```json
{
  "project_name": "Student Attendance Management System",
  "project_description": "The system records student attendance by class. Staff can mark students present or absent. Administrators can review attendance summaries.",
  "deadline_weeks": 8,
  "team_size": 3,
  "budget": 50000,
  "budget_currency": "INR",
  "preferred_technologies": ["Python", "FastAPI", "PostgreSQL"],
  "available_team_skills": ["Python", "backend development", "SQL"]
}
```

The API also accepts `deadline_days`; provide either a positive `deadline_weeks`
or a positive `deadline_days` value. Currency is `INR` or `USD`. Technologies
and skills are optional lists.

### Example analysis response structure

The values below illustrate the response shape; requirement wording, scores,
risks, and recommendations are produced per request.

```json
{
  "project_name": "Student Attendance Management System",
  "requirements": [
    {
      "id": "req-1",
      "title": "Record attendance by class",
      "description": "Store and retrieve attendance records for each class.",
      "priority": "high",
      "estimated_effort_days": 6,
      "required_skills": ["Python", "SQL"],
      "required_technologies": ["FastAPI", "PostgreSQL"]
    },
    {
      "id": "req-2",
      "title": "Mark attendance",
      "description": "Allow staff to mark students present or absent.",
      "priority": "high",
      "estimated_effort_days": 4,
      "required_skills": ["Python", "SQL"],
      "required_technologies": ["FastAPI", "PostgreSQL"]
    },
    {
      "id": "req-3",
      "title": "Review attendance summaries",
      "description": "Allow administrators to review attendance summaries.",
      "priority": "medium",
      "estimated_effort_days": 3,
      "required_skills": ["Python", "SQL"],
      "required_technologies": ["FastAPI", "PostgreSQL"]
    }
  ],
  "dependency_analysis": {
    "nodes": [
      {
        "requirement_id": "req-1",
        "title": "Record attendance by class",
        "estimated_effort_days": 6,
        "prerequisites": [],
        "dependents": ["req-2"],
        "dependency_count": 0,
        "dependent_count": 1,
        "is_critical_path": true
      },
      {
        "requirement_id": "req-2",
        "title": "Mark attendance",
        "estimated_effort_days": 4,
        "prerequisites": ["req-1"],
        "dependents": ["req-3"],
        "dependency_count": 1,
        "dependent_count": 1,
        "is_critical_path": true
      },
      {
        "requirement_id": "req-3",
        "title": "Review attendance summaries",
        "estimated_effort_days": 3,
        "prerequisites": ["req-2"],
        "dependents": [],
        "dependency_count": 1,
        "dependent_count": 0,
        "is_critical_path": true
      }
    ],
    "edges": [
      {
        "prerequisite_id": "req-1",
        "dependent_id": "req-2",
        "rationale": "Attendance marking uses the recorded class roster."
      },
      {
        "prerequisite_id": "req-2",
        "dependent_id": "req-3",
        "rationale": "Summaries use the attendance marks."
      }
    ],
    "critical_path_requirement_ids": ["req-1", "req-2", "req-3"],
    "high_dependency_requirement_ids": ["req-1"],
    "critical_path_effort_days": 13
  },
  "feasibility": {
    "schedule_score": 100,
    "budget_score": 100,
    "technical_feasibility_score": 100,
    "team_resource_score": 100,
    "dependency_feasibility_score": 73,
    "overall_feasibility_score": 95,
    "estimated_total_effort_days": 13,
    "estimated_cost": 32500,
    "budget_currency": "INR",
    "assumptions": ["Effort estimates are planning estimates in person-days."],
    "rationale": {
      "schedule": "Estimated duration is 13 days versus 56 available days.",
      "budget": "Estimated planning cost is 32500 INR against a supplied budget of 50000 INR.",
      "technical": "Compared 2 required technologies with the stated preferences.",
      "team_resource": "Matched 2 of 2 distinct required skills; team size is 3.",
      "dependency": "Found 2 justified edges across 3 requirements."
    }
  },
  "risks": [
    {
      "title": "Example project risk",
      "severity": "medium",
      "explanation": "Evidence-based explanation for the risk.",
      "affected_requirement_or_area": "req-2",
      "mitigation": "A practical mitigation action."
    }
  ],
  "recommendations": [
    {
      "action": "Review the attendance workflow with staff.",
      "rationale": "Why this action addresses an analysis finding."
    }
  ],
  "analysis_methods": {
    "requirements": "AI-generated",
    "dependencies": "AI-generated + deterministic",
    "feasibility": "deterministic",
    "risks": "AI-generated",
    "recommendations": "AI-generated"
  }
}
```

The response schema requires 3–7 requirements and 1–5 risks and
recommendations. This complete example uses three illustrative
requirements connected by two justified dependency relationships.

## Feasibility scoring and explainability

All scores are integer values from 0 to 100 and are calculated by the backend.
The results page shows the returned score, backend rationale, relevant factors,
and applicable planning assumptions. Requirements, dependency proposals,
risks, and recommendations are Gemini-generated; scores are not.

- **Schedule:** `required_duration = max(critical_path_effort_days, total_effort_days / team_size)`.
  Score is `round(min(100, 100 × deadline_days / max(required_duration, 0.01)))`.
- **Budget:** estimated cost is total effort multiplied by an assumed
  `2,500 INR` or `50 USD` per person-day. Score is
  `round(min(100, 100 × budget / max(estimated_cost, 1)))`.
- **Technical:** if no required technologies are identified, the score is 75;
  if required technologies exist but no preferences are supplied, it is 50.
  Otherwise it is `round(60 + 40 × matched_required_technologies / required_technologies)`.
- **Team/resource:** missing required or available skills use neutral 50%
  skill coverage. Team capacity is capped at 100%, with one team member assumed
  to cover about 20 person-days. The score weights skill coverage 60% and team
  capacity 40%.
- **Dependency:** the backend validates the proposed directed acyclic graph.
  Its deterministic score is `round(max(60, 100 − 40 × dependency_density))`,
  where density is the number of edges divided by `n × (n − 1) / 2` possible
  requirement pairs (zero when there are fewer than two requirements).
- **Overall:** the rounded weighted sum is Schedule 25%, Budget 15%, Technical
  20%, Team/Resource 20%, and Dependency 20%.

The frontend's labels are presentation bands based on the returned overall
score: 80–100 Highly Feasible, 65–79 Feasible, 45–64 Moderately Feasible, and
0–44 Low Feasibility. The score itself remains the backend value. These
assumptions support comparison and discussion; they are not delivery guarantees.

## Dynamic re-analysis

After the first successful analysis, the original request and report are kept
in page state as the comparison baseline. Edit deadline, team size, budget,
technologies, or skills and choose **Re-analyze with Updated Constraints**.
The frontend sends the edited inputs to the same API; comparison cards and the
dimension table use the two actual returned reports. The UI shows score
deltas and both sets of backend dimension rationales, and makes no assumption
that a particular change improves feasibility.

If inputs are edited after a result, that result is marked as belonging to the
last submitted values and score comparison is hidden until a successful
re-analysis completes. If re-analysis fails, the original baseline is retained
and no stale updated comparison is shown.

## Testing and production build

Backend, from `backend\` with its virtual environment active:

```powershell
python -m compileall -q app tests
python -m pytest -q
```

Frontend, from `frontend\`:

```powershell
npm test
npm run build
npm audit
```

The automated API scenarios cover the Student Attendance Management System,
E-commerce Platform, and AI Appointment System with an offline Gemini fake.
Frontend tests mock `fetch`, including successful analysis, loading, form
validation, changed-constraint comparison, request failure, and stale-result
handling. No automated test requires a live Gemini key.

## Known limitations

- Requirement wording and risk/recommendation quality depend on Gemini output
  and can vary between runs.
- Effort, cost-per-person-day, staffing capacity, score weights, and score
  interpretation bands are planning assumptions, not empirically calibrated
  estimates.
- A live analysis needs a valid Gemini API key and network access. No key is
  bundled with the project.
- The backend response has concise per-dimension rationales and assumptions,
  not a separate generated narrative report or agent timing data.
- The frontend keeps the baseline only in the current page session; it does not
  persist projects or reports.

## Future enhancements

- Calibrate estimation assumptions against completed student projects.
- Add exportable reports with provenance for each planning input.
- Collect guide/team feedback to improve requirement and risk quality.
- Add additional deterministic validation of generated content while retaining
  the current explainable workflow.
