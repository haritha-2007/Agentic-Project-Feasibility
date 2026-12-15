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

## Features

- **Dashboard** with overview cards, project summary table, overall feasibility gauge, next actions and team workload.
- **Analysis form** with a sample project, live progress for each agent, and **document upload** that pre-fills the form.
- **Report tabs:** Overview (gauge, radar chart, evidence for every score), Requirements, Dependencies, Timeline, Team and cost, Risks, What-if, Assistant.
- **Editable plan:** change effort, priority, requirements or dependency links, then recalculate every score without calling Gemini.
- **Dependency graph** with the critical path highlighted, and a **timeline (Gantt)** against the deadline.
- **Team split and cost breakdown** per requirement, and a **risk matrix** by area and severity.
- **Scenarios:** run what-if variants (more people, more weeks, more budget) and compare them side by side.
- **History:** every analysis is saved locally; reopen, compare or delete it.
- **Export:** Save as PDF (print layout), download JSON, copy a text summary.
- **Assistant:** ask follow-up questions about a report.
- **Reliability:** automatic retries and optional fallback models when Gemini is overloaded; clear error messages in the UI.
- Light and dark mode.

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
Windows (Command Prompt), from the project folder:

```cmd
cd backend
python -m venv .venv
.venv\Scripts\activate.bat
python -m pip install -r requirements.txt
copy .env.example .env
python -m uvicorn app.main:app --reload
```

PowerShell: activate with `.venv\Scripts\Activate.ps1` instead. macOS/Linux: `source .venv/bin/activate` and `cp .env.example .env`.

The API runs at http://127.0.0.1:8000 and its interactive docs at http://127.0.0.1:8000/docs. Past analyses are stored in `backend/data/history.db` (SQLite, created automatically; set `FEASIBILITY_DB` to move it).

## Gemini API configuration
Create a key at https://aistudio.google.com/apikey and put it in `backend/.env`. Never put it in the frontend.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Your Gemini key (required) |
| `GEMINI_MODEL` | Main model, for example `gemini-3.5-flash` |
| `GEMINI_FALLBACK_MODELS` | Optional, comma-separated models tried if the main one stays unavailable |
| `GEMINI_MAX_RETRIES` / `GEMINI_RETRY_DELAY` | Retries and wait (seconds) for temporary 5xx errors; defaults 3 and 2 |
| `ALLOWED_ORIGINS` | Extra frontend origins for CORS, for example your deployed site |
| `FEASIBILITY_DB` | Optional path of the history database |

Model names change over time. To list the models your key can call:

```cmd
python -c "from google import genai; c=genai.Client(api_key='YOUR_KEY'); [print(m.name) for m in c.models.list()]"
```

Restart the backend after editing `.env`; it is only read at startup.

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
| GET | `/health` | Liveness check |
| POST | `/api/v1/analyze` | Run an analysis, return the report |
| POST | `/api/v1/analyze/stream` | Same, as newline-delimited JSON with a `stage` event as each agent finishes |
| POST | `/api/v1/recalculate` | Re-score edited requirements and dependency links without calling Gemini |
| GET | `/api/v1/history` | List saved analyses |
| GET / DELETE | `/api/v1/history/{id}` | Open or delete a saved analysis |
| POST | `/api/v1/chat` | Ask a question about a report (Gemini) |
| POST | `/api/v1/extract` | Upload a PDF, Word, text or Markdown proposal and get the form fields back |

Errors: `422` invalid input, `503` missing or rejected API key, `502` Gemini unavailable or returned unusable output, `504` Gemini timed out.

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

## Scenarios and re-analysis

Open a report and use the **What-if** tab to change the deadline, team size, budget, technologies or skills (quick buttons add one person, two weeks or 25% budget). Each run is a full new analysis of the same project and is kept as a scenario. The **Compare** page shows the scenarios side by side with score changes against the first one, and a radar chart overlay. The result is whatever the backend actually returns; the UI makes no assumption that a change will help.

To test a change to the plan itself without calling Gemini, edit requirements or dependency links on the **Requirements** and **Dependencies** tabs and press **Recalculate scores**.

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

- No user accounts: history is stored in one local database for everyone using that backend.
- The timeline is an indicative plan (one person per requirement, prerequisites respected). The feasibility score assumes work can be split further, so the two can differ.
- Cost uses a fixed assumed rate per person-day (2500 INR or 50 USD), the same rate as the budget score.
- Requirements, dependencies, risks and recommendations are AI-generated estimates. After you edit requirements, scores are recalculated but risks and recommendations still describe the original plan.
- Document upload reads text only; scanned PDFs without a text layer are not supported.

## Future enhancements

- User login and per-user history
- A mentor dashboard that shows several teams at once
- Per-risk likelihood ratings

## Deployment

- **Backend (Render or any Docker host):** `render.yaml` and `backend/Dockerfile` are included. Set `GEMINI_API_KEY`, `GEMINI_MODEL` and `ALLOWED_ORIGINS=https://your-frontend-url` as environment variables. Free hosts reset their disk, so history is lost on redeploy unless you attach a persistent disk and point `FEASIBILITY_DB` at it.
- **Frontend (Vercel or Netlify):** root directory `frontend`, build command `npm run build`, output `dist`, and the environment variable `VITE_API_BASE_URL=https://your-backend-url`.
