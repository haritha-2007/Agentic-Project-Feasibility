import json
import math
import logging
import re
from typing import Type

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.agents.exceptions import AgentOutputError
from app.main import create_app
from app.models.schemas import HealthResponse
from app.services.gemini_service import (
    GeminiConfigurationError,
    GeminiProviderError,
    GeminiResponseError,
)


class ProjectAwareGemini:
    """Offline fake that derives response content from each request prompt."""

    def __init__(self):
        self.calls: list[str] = []

    def generate_json(self, *, prompt: str, response_model: Type[BaseModel]):
        self.calls.append(response_model.__name__)
        if response_model.__name__ == "RequirementExtraction":
            inputs = json.loads(prompt.split("Project inputs:\n", 1)[1])
            sentences = [
                sentence.strip()
                for sentence in re.split(r"(?<=[.!?])\s+", inputs["project_description"])
                if sentence.strip()
            ]
            requirements = []
            for index, sentence in enumerate(sentences[:5]):
                title = " ".join(sentence.rstrip(".!?").split()[:7])
                requirements.append(
                    {
                        "id": f"req-{index + 1}",
                        "title": title,
                        "description": sentence,
                        "priority": ("high", "medium", "low")[min(index, 2)],
                        "estimated_effort_days": 4 + len(sentence.split()) / 5,
                        "required_skills": inputs["available_team_skills"],
                        "required_technologies": inputs["preferred_technologies"],
                    }
                )
            while len(requirements) < 3:
                requirements.append(
                    {
                        "id": f"req-{len(requirements) + 1}",
                        "title": f"Implement {inputs['project_name']} workflow",
                        "description": inputs["project_description"],
                        "priority": "medium",
                        "estimated_effort_days": 5,
                        "required_skills": inputs["available_team_skills"],
                        "required_technologies": inputs["preferred_technologies"],
                    }
                )
            return response_model.model_validate({"requirements": requirements})
        if response_model.__name__ == "DependencyProposal":
            requirements = json.loads(prompt.split("Requirements:\n", 1)[1])
            edges = [
                {
                    "prerequisite_id": prerequisite["id"],
                    "dependent_id": dependent["id"],
                    "rationale": (
                        f"{dependent['title']} uses information produced by "
                        f"{prerequisite['title']}."
                    ),
                }
                for prerequisite, dependent in zip(requirements, requirements[1:])
            ]
            return response_model.model_validate({"edges": edges})
        if response_model.__name__ == "RiskRecommendationDraft":
            evidence = json.loads(prompt.split("Evidence:\n", 1)[1])
            score = evidence["feasibility"]["overall_feasibility_score"]
            project_name = evidence["project"]["project_name"]
            requirement = evidence["requirements"][0]
            severity = "high" if score < 50 else "medium"
            return response_model.model_validate(
                {
                    "risks": [
                        {
                            "title": f"Feasibility pressure for {project_name}",
                            "severity": severity,
                            "explanation": (
                                f"The deterministic overall score for {project_name} "
                                f"is {score}/100; review {requirement['title']}."
                            ),
                            "affected_requirement_or_area": requirement["title"],
                            "mitigation": (
                                f"Review the effort and scope for {requirement['title']}."
                            ),
                        }
                    ],
                    "recommendations": [
                        {
                            "action": f"Prioritize {requirement['title']} for {project_name}.",
                            "rationale": (
                                f"This is the first planned requirement for {project_name}."
                            ),
                        }
                    ],
                }
            )
        raise AssertionError(f"Unexpected Gemini response model: {response_model}")


PROJECTS = [
    {
        "project_name": "Student Attendance Management System",
        "project_description": (
            "The system records student attendance by class. "
            "Staff can mark students present or absent. "
            "Administrators can review attendance summaries."
        ),
        "deadline_weeks": 8,
        "team_size": 3,
        "budget": 50000,
        "budget_currency": "INR",
        "preferred_technologies": ["Python", "FastAPI", "PostgreSQL"],
        "available_team_skills": ["Python", "backend development", "SQL"],
    },
    {
        "project_name": "E-commerce Platform",
        "project_description": (
            "The platform lists products and manages inventory. "
            "Customers can place orders and complete checkout. "
            "Staff can review order status and fulfillment."
        ),
        "deadline_weeks": 2,
        "team_size": 6,
        "budget": 200000,
        "budget_currency": "INR",
        "preferred_technologies": ["Java", "Spring Boot", "MySQL"],
        "available_team_skills": ["Java", "payment integration", "SQL"],
    },
    {
        "project_name": "AI Appointment System",
        "project_description": (
            "The service collects appointment requests. "
            "An AI assistant matches requests to available time slots. "
            "Staff can manage confirmed appointments."
        ),
        "deadline_weeks": 12,
        "team_size": 2,
        "budget": 10000,
        "budget_currency": "INR",
        "preferred_technologies": ["Python", "FastAPI", "scikit-learn"],
        "available_team_skills": ["Python", "machine learning"],
    },
]


@pytest.mark.parametrize("project", PROJECTS)
def test_versioned_api_runs_complete_workflow_for_example_projects(
    project, caplog
):
    gemini = ProjectAwareGemini()
    client = TestClient(create_app(gemini))
    caplog.set_level(logging.INFO, logger="app.graph.workflow")

    response = client.post("/api/v1/analyze", json=project)

    assert response.status_code == 200
    report = response.json()
    assert report["project_name"] == project["project_name"]
    assert len(report["requirements"]) == 3
    assert len(report["dependency_analysis"]["nodes"]) == 3
    assert len(report["dependency_analysis"]["edges"]) == 2
    requirement_ids = {item["id"] for item in report["requirements"]}
    assert all(
        edge["prerequisite_id"] in requirement_ids
        and edge["dependent_id"] in requirement_ids
        and edge["rationale"]
        and next(
            item["title"]
            for item in report["requirements"]
            if item["id"] == edge["prerequisite_id"]
        ) in edge["rationale"]
        and next(
            item["title"]
            for item in report["requirements"]
            if item["id"] == edge["dependent_id"]
        ) in edge["rationale"]
        for edge in report["dependency_analysis"]["edges"]
    )
    assert report["dependency_analysis"]["critical_path_requirement_ids"] == [
        "req-1", "req-2", "req-3"
    ]
    assert all(
        item["description"] in project["project_description"]
        for item in report["requirements"]
    )
    assert 0 <= report["feasibility"]["overall_feasibility_score"] <= 100
    assert report["feasibility"]["budget_currency"] == project["budget_currency"]
    assert project["project_name"] in report["risks"][0]["title"]
    assert report["requirements"][0]["title"] in report["risks"][0]["affected_requirement_or_area"]
    assert report["risks"][0]["mitigation"]
    assert report["requirements"][0]["title"] in report["recommendations"][0]["action"]
    assert report["recommendations"][0]["rationale"]
    assert report["analysis_methods"]["feasibility"] == "deterministic"
    assert set(report["analysis_methods"]) == {
        "requirements", "dependencies", "feasibility", "risks", "recommendations"
    }

    feasibility = report["feasibility"]
    requirements = report["requirements"]
    effort = sum(item["estimated_effort_days"] for item in requirements)
    dependencies = report["dependency_analysis"]
    deadline_days = round(project["deadline_weeks"] * 7)
    duration = max(
        dependencies["critical_path_effort_days"],
        effort / project["team_size"],
    )
    expected_schedule = round(min(100, 100 * deadline_days / max(duration, 0.01)))
    rate = {"INR": 2500, "USD": 50}[project["budget_currency"]]
    estimated_cost = effort * rate
    expected_budget = round(min(100, 100 * project["budget"] / max(estimated_cost, 1)))
    required_technologies = {
        value.casefold() for item in requirements for value in item["required_technologies"]
    }
    preferred_technologies = {value.casefold() for value in project["preferred_technologies"]}
    expected_technical = round(
        60 + 40 * len(required_technologies & preferred_technologies) / len(required_technologies)
    )
    required_skills = {
        value.casefold() for item in requirements for value in item["required_skills"]
    }
    available_skills = {value.casefold() for value in project["available_team_skills"]}
    team_capacity = min(1, project["team_size"] / max(1, math.ceil(effort / 20)))
    skill_coverage = len(required_skills & available_skills) / len(required_skills)
    expected_team = round(100 * (0.6 * skill_coverage + 0.4 * team_capacity))
    possible_edges = len(requirements) * (len(requirements) - 1) / 2
    density = len(dependencies["edges"]) / possible_edges
    expected_dependency = round(max(60, 100 - 40 * density))
    expected_overall = round(
        0.25 * expected_schedule
        + 0.15 * expected_budget
        + 0.2 * expected_technical
        + 0.2 * expected_team
        + 0.2 * expected_dependency
    )
    assert feasibility["schedule_score"] == expected_schedule
    assert feasibility["budget_score"] == expected_budget
    assert feasibility["technical_feasibility_score"] == expected_technical
    assert feasibility["team_resource_score"] == expected_team
    assert feasibility["dependency_feasibility_score"] == expected_dependency
    assert feasibility["overall_feasibility_score"] == expected_overall
    assert gemini.calls == [
        "RequirementExtraction",
        "DependencyProposal",
        "RiskRecommendationDraft",
    ]
    ordered_log_messages = [
        "Orchestrator Agent started",
        "Requirement Analysis Agent started",
        "Dependency Analysis Agent started",
        "Feasibility Analysis Agent started",
        "Risk & Recommendation Agent started",
        "Final Report generated",
    ]
    positions = [caplog.text.index(message) for message in ordered_log_messages]
    assert positions == sorted(positions)


def test_materially_different_inputs_produce_different_feasibility_results():
    client = TestClient(create_app(ProjectAwareGemini()))
    results = [
        client.post("/api/v1/analyze", json=project).json()
        for project in PROJECTS
    ]

    score_signatures = {
        (
            result["feasibility"]["schedule_score"],
            result["feasibility"]["budget_score"],
            result["feasibility"]["technical_feasibility_score"],
            result["feasibility"]["team_resource_score"],
            result["feasibility"]["overall_feasibility_score"],
        )
        for result in results
    }
    assert len(score_signatures) > 1
    assert len({
        result["feasibility"]["overall_feasibility_score"] for result in results
    }) > 1
    assert len(
        {
            tuple(item["description"] for item in result["requirements"])
            for result in results
        }
    ) == len(PROJECTS)


def test_reanalysis_with_changed_constraints_returns_updated_backend_scores():
    client = TestClient(create_app(ProjectAwareGemini()))
    original_response = client.post("/api/v1/analyze", json=PROJECTS[0])
    changed_project = {
        **PROJECTS[0],
        "deadline_weeks": 0.1,
        "team_size": 1,
        "budget": 0,
    }

    updated_response = client.post("/api/v1/analyze", json=changed_project)

    assert original_response.status_code == updated_response.status_code == 200
    original = original_response.json()
    updated = updated_response.json()
    assert updated["project_name"] == original["project_name"]
    assert updated["feasibility"]["schedule_score"] < original["feasibility"]["schedule_score"]
    assert updated["feasibility"]["budget_score"] < original["feasibility"]["budget_score"]
    assert updated["feasibility"]["overall_feasibility_score"] < original["feasibility"]["overall_feasibility_score"]
    assert updated["requirements"] == original["requirements"]
    assert updated["dependency_analysis"] == original["dependency_analysis"]


def test_health_endpoint_returns_typed_status():
    client = TestClient(create_app(ProjectAwareGemini()))

    response = client.get("/health")

    assert response.status_code == 200
    assert HealthResponse.model_validate(response.json()).status == "ok"


def test_invalid_user_input_returns_validation_error():
    client = TestClient(create_app(ProjectAwareGemini()))

    response = client.post("/api/v1/analyze", json={"project_name": " "})

    assert response.status_code == 422
    assert "detail" in response.json()


@pytest.mark.parametrize(
    ("failure", "status_code", "message"),
    [
        (GeminiConfigurationError("GEMINI_API_KEY is not configured."), 503, "GEMINI_API_KEY"),
        (GeminiProviderError("Gemini provider request failed."), 502, "provider request failed"),
        (GeminiProviderError("Gemini quota exceeded.", http_status=429), 429, "quota"),
        (GeminiProviderError("Gemini request timed out.", http_status=504), 504, "timed out"),
        (GeminiResponseError("Gemini response did not match the required output schema."), 502, "output schema"),
        (AgentOutputError("Dependency agent returned a cyclic dependency graph."), 502, "cyclic dependency graph"),
    ],
)
def test_gemini_failures_return_useful_http_errors(failure, status_code, message):
    class FailingGemini:
        def generate_json(self, *, prompt, response_model):
            raise failure

    client = TestClient(create_app(FailingGemini()))

    response = client.post("/api/v1/analyze", json=PROJECTS[0])

    assert response.status_code == status_code
    assert message.lower() in response.json()["detail"].lower()


def test_internal_workflow_error_is_sanitized():
    class FailingGemini:
        def generate_json(self, *, prompt, response_model):
            raise RuntimeError("internal detail")

    client = TestClient(create_app(FailingGemini()))

    response = client.post("/api/v1/analyze", json=PROJECTS[0])

    assert response.status_code == 500
    assert "internal detail" not in response.text
