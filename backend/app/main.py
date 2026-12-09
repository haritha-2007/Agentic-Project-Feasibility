import logging
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.agents.exceptions import AgentOutputError
from app.agents.orchestrator import OrchestratorAgent
from app.models.schemas import FinalReport, HealthResponse, ProjectRequest
from app.services.gemini_service import (
    GeminiConfigurationError,
    GeminiProviderError,
    GeminiResponseError,
    GeminiService,
)

logger = logging.getLogger(__name__)


def create_app(gemini: Any | None = None) -> FastAPI:
    app = FastAPI(
        title="Agentic AI-Based Project Feasibility Analysis System",
        version="0.1.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )
    orchestrator = OrchestratorAgent(gemini or GeminiService())

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse()

    @app.post("/analyze", response_model=FinalReport, include_in_schema=False)
    @app.post("/api/v1/analyze", response_model=FinalReport)
    def analyze_project(project: ProjectRequest) -> FinalReport:
        try:
            return orchestrator.analyze(project)
        except GeminiConfigurationError as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
        except GeminiProviderError as error:
            raise HTTPException(
                status_code=error.http_status,
                detail=str(error),
            ) from error
        except (GeminiResponseError, AgentOutputError) as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
        except Exception as error:
            logger.exception("Unexpected analysis workflow failure")
            raise HTTPException(
                status_code=500,
                detail="An internal error occurred while analyzing the project.",
            ) from error

    return app


app = create_app()
