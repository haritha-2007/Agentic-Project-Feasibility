import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from google.genai.errors import APIError

from app.main import create_app
from app.services import gemini_service
from app.services.gemini_service import GeminiProviderError, GeminiService
from test_api import PROJECTS, ProjectAwareGemini
from pydantic import BaseModel
from typing import Literal


class TextGemini(ProjectAwareGemini):
    def generate_text(self, *, prompt: str) -> str:
        assert "User: How do I raise my schedule score?" in prompt
        return "Add a team member or extend the deadline."

    def generate_json(self, *, prompt, response_model):
        if response_model.__name__ == "ExtractedProject":
            return response_model(
                project_name="Library App",
                project_description="A library system that tracks book loans.",
                deadline_weeks=6,
                team_size=3,
            )
        return super().generate_json(prompt=prompt, response_model=response_model)


def client():
    return TestClient(create_app(TextGemini()))


def test_analysis_is_saved_and_can_be_listed_opened_and_deleted():
    api = client()
    assert api.get("/api/v1/history").json() == []
    assert api.post("/api/v1/analyze", json=PROJECTS[0]).status_code == 200
    items = api.get("/api/v1/history").json()
    assert len(items) == 1 and items[0]["project_name"] == PROJECTS[0]["project_name"]
    record = api.get(f"/api/v1/history/{items[0]['id']}").json()
    assert record["report"]["requirements"] and record["request"]["team_size"] == 3
    assert api.delete(f"/api/v1/history/{items[0]['id']}").json() == {"deleted": True}
    assert api.get(f"/api/v1/history/{items[0]['id']}").status_code == 404


def test_stream_reports_each_stage_then_the_report():
    api = client()
    response = api.post("/api/v1/analyze/stream", json=PROJECTS[0])
    events = [json.loads(line) for line in response.text.splitlines() if line]
    stages = [e["stage"] for e in events if e["event"] == "stage"]
    assert stages == [
        "orchestrator",
        "requirement_analysis",
        "dependency_analysis",
        "feasibility_analysis",
        "risk_recommendation",
        "final_report",
    ]
    assert events[-1]["event"] == "report" and events[-1]["analysis_id"] == 1


def test_stream_sends_an_error_event_when_gemini_is_not_configured(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    api = TestClient(create_app(GeminiService()))
    response = api.post("/api/v1/analyze/stream", json=PROJECTS[0])
    last = json.loads(response.text.splitlines()[-1])
    assert last["event"] == "error" and last["status"] == 503


def test_recalculate_rescoring_uses_edited_requirements_without_gemini():
    api = client()
    report = api.post("/api/v1/analyze", json=PROJECTS[0]).json()
    requirements = report["requirements"]
    edges = report["dependency_analysis"]["edges"]
    request = api.get("/api/v1/history/1").json()["request"]
    first = api.post(
        "/api/v1/recalculate",
        json={"project": request, "requirements": requirements, "edges": edges},
    ).json()
    assert first["feasibility"] == report["feasibility"]

    requirements[0]["estimated_effort_days"] = 200
    heavier = api.post(
        "/api/v1/recalculate",
        json={"project": request, "requirements": requirements, "edges": edges},
    ).json()
    assert heavier["feasibility"]["schedule_score"] < first["feasibility"]["schedule_score"]


def test_recalculate_rejects_cycles_and_duplicate_ids():
    api = client()
    report = api.post("/api/v1/analyze", json=PROJECTS[0]).json()
    request = api.get("/api/v1/history/1").json()["request"]
    ids = [r["id"] for r in report["requirements"]]
    cycle = [
        {"prerequisite_id": ids[0], "dependent_id": ids[1], "rationale": "a"},
        {"prerequisite_id": ids[1], "dependent_id": ids[0], "rationale": "b"},
    ]
    bad = api.post(
        "/api/v1/recalculate",
        json={"project": request, "requirements": report["requirements"], "edges": cycle},
    )
    assert bad.status_code == 422
    dupes = report["requirements"] + [report["requirements"][0]]
    assert (
        api.post(
            "/api/v1/recalculate",
            json={"project": request, "requirements": dupes, "edges": []},
        ).status_code
        == 422
    )


def test_chat_answers_from_report():
    api = client()
    report = api.post("/api/v1/analyze", json=PROJECTS[0]).json()
    reply = api.post(
        "/api/v1/chat",
        json={
            "question": "How do I raise my schedule score?",
            "project": api.get("/api/v1/history/1").json()["request"],
            "report": report,
        },
    )
    assert reply.json() == {"answer": "Add a team member or extend the deadline."}


def test_extract_reads_a_text_upload_and_rejects_unknown_types():
    api = client()
    ok = api.post(
        "/api/v1/extract",
        files={"file": ("idea.txt", b"A library system that tracks loans for students.", "text/plain")},
    )
    assert ok.status_code == 200 and ok.json()["project_name"] == "Library App"
    bad = api.post(
        "/api/v1/extract", files={"file": ("idea.exe", b"binary binary binary binary", "x")}
    )
    assert bad.status_code == 422


class Reply(BaseModel):
    result: Literal["ok"]


def _api_error(code, status):
    return APIError(code, {"error": {"code": code, "status": status, "message": "busy"}})


def _service(monkeypatch, outcomes, models_seen):
    class Models:
        def generate_content(self, **kwargs):
            models_seen.append(kwargs["model"])
            outcome = outcomes.pop(0)
            if isinstance(outcome, Exception):
                raise outcome
            return SimpleNamespace(text=outcome)

    class Client:
        def __init__(self, *, api_key):
            self.models = Models()

    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setenv("GEMINI_MODEL", "main-model")
    monkeypatch.setenv("GEMINI_MAX_RETRIES", "2")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)
    return GeminiService()


def test_temporary_overload_is_retried_on_the_same_model(monkeypatch):
    seen = []
    service = _service(
        monkeypatch, [_api_error(503, "UNAVAILABLE"), '{"result":"ok"}'], seen
    )
    assert service.generate_json(prompt="p", response_model=Reply).result == "ok"
    assert seen == ["main-model", "main-model"]


def test_fallback_model_is_used_when_the_main_model_stays_down(monkeypatch):
    seen = []
    outcomes = [_api_error(503, "UNAVAILABLE")] * 3 + ['{"result":"ok"}']
    service = _service(monkeypatch, outcomes, seen)
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "backup-model")
    assert service.generate_json(prompt="p", response_model=Reply).result == "ok"
    assert seen == ["main-model"] * 3 + ["backup-model"]


def test_original_error_is_raised_when_every_model_fails(monkeypatch):
    seen = []
    service = _service(monkeypatch, [_api_error(503, "UNAVAILABLE")] * 6, seen)
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS", "backup-model")
    with pytest.raises(GeminiProviderError) as raised:
        service.generate_json(prompt="p", response_model=Reply)
    assert raised.value.http_status == 502 and len(seen) == 6


def test_invalid_key_is_not_retried(monkeypatch):
    seen = []
    service = _service(monkeypatch, [_api_error(400, "INVALID_ARGUMENT")], seen)
    monkeypatch.setattr(
        gemini_service,
        "_classify_api_error",
        lambda e: ("invalid_api_key", "Gemini rejected the API key.", 503),
    )
    with pytest.raises(GeminiProviderError):
        service.generate_json(prompt="p", response_model=Reply)
    assert seen == ["main-model"]
