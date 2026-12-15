import json
import logging
import os
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.agents.dependency_analysis import build_dependency_analysis
from app.agents.exceptions import AgentOutputError
from app.agents.feasibility_analysis import FeasibilityAnalysisAgent
from app.agents.orchestrator import OrchestratorAgent
from app.models.schemas import (
    ChatRequest,
    ChatResponse,
    ExtractedProject,
    FinalReport,
    HealthResponse,
    HistoryRecord,
    HistorySummary,
    ProjectRequest,
    RecalculateRequest,
    RecalculateResponse,
)
from app.services.document_text import DocumentError, extract_text
from app.services.gemini_service import (
    GeminiConfigurationError,
    GeminiProviderError,
    GeminiResponseError,
    GeminiService,
)
from app.services.history_store import HistoryStore

logger = logging.getLogger(__name__)

LOCAL_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


def _allowed_origins() -> list[str]:
    extra = [
        item.strip().rstrip("/")
        for item in os.getenv("ALLOWED_ORIGINS", "").split(",")
        if item.strip()
    ]
    return [*LOCAL_ORIGINS, *extra]


def _to_http_error(error: Exception) -> tuple[int, str]:
    """Map a workflow failure to an HTTP status and a safe message."""
    if isinstance(error, GeminiConfigurationError):
        return 503, str(error)
    if isinstance(error, GeminiProviderError):
        return error.http_status, str(error)
    if isinstance(error, (GeminiResponseError, AgentOutputError)):
        return 502, str(error)
    logger.error("Unexpected analysis workflow failure", exc_info=error)
    return 500, "An internal error occurred while analyzing the project."


def create_app(gemini: Any | None = None, history: HistoryStore | None = None) -> FastAPI:
    app = FastAPI(
        title="Agentic AI-Based Project Feasibility Analysis System",
        version="0.2.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_allowed_origins(),
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type"],
    )
    gemini = gemini or GeminiService()
    orchestrator = OrchestratorAgent(gemini)
    store = history or HistoryStore()

    def remember(project: ProjectRequest, report: FinalReport) -> int | None:
        try:
            return store.save(project, report)
        except Exception:  # history must never break an analysis
            logger.exception("Could not save the analysis to history")
            return None

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse()

    @app.post("/analyze", response_model=FinalReport, include_in_schema=False)
    @app.post("/api/v1/analyze", response_model=FinalReport)
    def analyze_project(project: ProjectRequest) -> FinalReport:
        try:
            report = orchestrator.analyze(project)
        except Exception as error:
            status, detail = _to_http_error(error)
            raise HTTPException(status_code=status, detail=detail) from error
        remember(project, report)
        return report

    @app.post("/api/v1/analyze/stream")
    def analyze_project_stream(project: ProjectRequest) -> StreamingResponse:
        """Newline-delimited JSON: stage events, then a report (or error) event."""

        def events():
            yield json.dumps({"event": "start"}) + "\n"
            try:
                for kind, value in orchestrator.analyze_stream(project):
                    if kind == "stage":
                        yield json.dumps({"event": "stage", "stage": value}) + "\n"
                    else:
                        analysis_id = remember(project, value)
                        yield json.dumps(
                            {
                                "event": "report",
                                "analysis_id": analysis_id,
                                "report": value.model_dump(mode="json"),
                            }
                        ) + "\n"
            except Exception as error:
                status, detail = _to_http_error(error)
                yield json.dumps(
                    {"event": "error", "status": status, "detail": detail}
                ) + "\n"

        return StreamingResponse(events(), media_type="application/x-ndjson")

    @app.post("/api/v1/recalculate", response_model=RecalculateResponse)
    def recalculate(payload: RecalculateRequest) -> RecalculateResponse:
        """Re-run only the deterministic steps on user-edited requirements."""
        ids = [item.id for item in payload.requirements]
        if len(set(ids)) != len(ids):
            raise HTTPException(status_code=422, detail="Requirement ids must be unique.")
        try:
            dependencies = build_dependency_analysis(payload.requirements, payload.edges)
        except AgentOutputError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        feasibility = FeasibilityAnalysisAgent().analyze(
            payload.project, payload.requirements, dependencies
        )
        return RecalculateResponse(
            dependency_analysis=dependencies, feasibility=feasibility
        )

    @app.get("/api/v1/history", response_model=list[HistorySummary])
    def list_history() -> list[HistorySummary]:
        return store.list()

    @app.get("/api/v1/history/{analysis_id}", response_model=HistoryRecord)
    def get_history(analysis_id: int) -> HistoryRecord:
        record = store.get(analysis_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Analysis not found.")
        return record

    @app.delete("/api/v1/history/{analysis_id}")
    def delete_history(analysis_id: int) -> dict[str, bool]:
        if not store.delete(analysis_id):
            raise HTTPException(status_code=404, detail="Analysis not found.")
        return {"deleted": True}

    @app.post("/api/v1/chat", response_model=ChatResponse)
    def chat(payload: ChatRequest) -> ChatResponse:
        report = payload.report.model_dump(mode="json")
        conversation = "\n".join(
            f"{turn.role.capitalize()}: {turn.text}" for turn in payload.history[-8:]
        )
        prompt = (
            "You are an assistant inside a project feasibility tool. Answer the "
            "user's question using ONLY the project inputs and analysis below. "
            "Scores are calculated by backend code (schedule, budget, technical, "
            "team/resource, dependency, overall); requirements, dependencies, risks "
            "and recommendations are AI-generated planning estimates, not guarantees. "
            "When asked how to improve a score, explain which input drives it and "
            "what change would help. Be concise (under 150 words) and plain.\n"
            f"Project inputs:\n{json.dumps(payload.project.model_dump(), indent=1)}\n"
            f"Analysis:\n{json.dumps(report)}\n"
            f"Conversation so far:\n{conversation or '(none)'}\n"
            f"User: {payload.question}"
        )
        try:
            answer = gemini.generate_text(prompt=prompt)
        except Exception as error:
            status, detail = _to_http_error(error)
            raise HTTPException(status_code=status, detail=detail) from error
        return ChatResponse(answer=answer)

    @app.post("/api/v1/extract", response_model=ExtractedProject)
    async def extract_project(file: UploadFile = File(...)) -> ExtractedProject:
        data = await file.read()
        try:
            text = extract_text(file.filename or "", data)
        except DocumentError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        prompt = (
            "Read this project proposal and fill in the project details it states. "
            "Leave a field empty (null or an empty list) when the document does not "
            "say it; never guess numbers. project_description should be a faithful "
            "2 to 6 sentence summary of what the system does. deadline_weeks is the "
            "time available in weeks. budget_currency is INR or USD.\n"
            f"Document:\n{text}"
        )
        try:
            return gemini.generate_json(prompt=prompt, response_model=ExtractedProject)
        except Exception as error:
            status, detail = _to_http_error(error)
            raise HTTPException(status_code=status, detail=detail) from error

    return app


app = create_app()
