import pytest
from pydantic import BaseModel

from app.agents.dependency_analysis import (
    DependencyAnalysisAgent,
    DependencyProposal,
)
from app.agents.feasibility_analysis import FeasibilityAnalysisAgent
from app.agents.orchestrator import OrchestratorAgent
from app.agents.requirement_analysis import (
    RequirementAnalysisAgent,
    RequirementExtraction,
)
from app.agents.risk_recommendation import (
    RiskRecommendationAgent,
    RiskRecommendationDraft,
)
from app.graph.workflow import build_workflow
from app.models.schemas import (
    DependencyEdge,
    ProjectRequest,
    Recommendation,
    Requirement,
    Risk,
)


class FakeGemini:
    def __init__(self, responses):
        self.responses = list(responses)
        self.prompts = []

    def generate_json(self, *, prompt: str, response_model: type[BaseModel]):
        self.prompts.append(prompt)
        response = self.responses.pop(0)
        if isinstance(response, BaseModel):
            return response
        return response_model.model_validate(response)


def sample_project(**overrides) -> ProjectRequest:
    values = {
        "project_name": "Study Planner",
        "project_description": (
            "A small web application that lets students create study plans "
            "and track completed study sessions."
        ),
        "deadline_days": 45,
        "team_size": 3,
        "budget": 5000,
        "preferred_technologies": ["Python", "FastAPI"],
        "available_team_skills": ["Python", "API development"],
    }
    values.update(overrides)
    return ProjectRequest(**values)


def sample_requirements() -> list[Requirement]:
    return [
        Requirement(
            id="api",
            title="Build API",
            description="Create the application API.",
            priority="high",
            estimated_effort_days=8,
            required_skills=["Python", "API development"],
            required_technologies=["Python", "FastAPI"],
        ),
        Requirement(
            id="planner",
            title="Create planner",
            description="Allow students to create study plans.",
            priority="high",
            estimated_effort_days=6,
            required_skills=["Python"],
            required_technologies=["FastAPI"],
        ),
        Requirement(
            id="tracking",
            title="Track sessions",
            description="Record completed study sessions.",
            priority="medium",
            estimated_effort_days=4,
            required_skills=["Python"],
            required_technologies=["FastAPI"],
        ),
    ]


def test_requirement_agent_returns_multiple_typed_requirements():
    requirements = sample_requirements()
    requirements[0].estimated_effort_days = 0.25
    response = {"requirements": [item.model_dump() for item in requirements]}
    agent = RequirementAnalysisAgent(FakeGemini([response]))

    result = agent.analyze(sample_project())

    assert 3 <= len(result) <= 7
    assert len({item.id for item in result}) == len(result)
    assert result[0].estimated_effort_days == 0.25


def test_gemini_response_schemas_avoid_exclusive_numeric_bounds():
    response_models = (
        RequirementExtraction,
        DependencyProposal,
        RiskRecommendationDraft,
    )

    def schema_keywords(value):
        if isinstance(value, dict):
            yield from value
            for child in value.values():
                yield from schema_keywords(child)
        elif isinstance(value, list):
            for child in value:
                yield from schema_keywords(child)

    for response_model in response_models:
        keywords = set(schema_keywords(response_model.model_json_schema()))
        assert "exclusiveMinimum" not in keywords
        assert "exclusiveMaximum" not in keywords


@pytest.mark.parametrize("effort_days", [0, -0.5])
def test_requirement_rejects_non_positive_effort_estimates(effort_days):
    with pytest.raises(ValueError):
        Requirement(
            id="api",
            title="Build API",
            description="Create the application API.",
            priority="high",
            estimated_effort_days=effort_days,
        )


def test_requirement_accepts_positive_fractional_effort_estimate():
    requirement = Requirement(
        id="api",
        title="Build API",
        description="Create the application API.",
        priority="high",
        estimated_effort_days=0.25,
    )

    assert requirement.estimated_effort_days == 0.25


def test_dependency_agent_uses_justified_edges_and_finds_path():
    fake = FakeGemini(
        [
            DependencyProposal(
                edges=[
                    DependencyEdge(
                        prerequisite_id="api",
                        dependent_id="planner",
                        rationale="The planner needs the API endpoints.",
                    ),
                    DependencyEdge(
                        prerequisite_id="api",
                        dependent_id="tracking",
                        rationale="Session tracking uses the application API.",
                    ),
                ]
            )
        ]
    )
    result = DependencyAnalysisAgent(fake).analyze(sample_requirements())

    assert len(result.edges) == 2
    assert result.critical_path_requirement_ids[0] == "api"
    assert result.high_dependency_requirement_ids == ["api"]
    assert result.critical_path_effort_days == 14


def test_dependency_agent_rejects_cycles():
    fake = FakeGemini(
        [
            DependencyProposal(
                edges=[
                    DependencyEdge(
                        prerequisite_id="api",
                        dependent_id="planner",
                        rationale="API prerequisite.",
                    ),
                    DependencyEdge(
                        prerequisite_id="planner",
                        dependent_id="api",
                        rationale="Planner prerequisite.",
                    ),
                ]
            )
        ]
    )

    with pytest.raises(ValueError, match="cyclic"):
        DependencyAnalysisAgent(fake).analyze(sample_requirements())


def test_feasibility_agent_uses_inputs_and_labels_assumptions():
    requirement_list = sample_requirements()
    dependencies = DependencyAnalysisAgent(
        FakeGemini([DependencyProposal(edges=[])])
    ).analyze(requirement_list)

    result = FeasibilityAnalysisAgent().analyze(
        sample_project(deadline_days=1, budget=0, team_size=1),
        requirement_list,
        dependencies,
    )

    assert 0 <= result.overall_feasibility_score <= 100
    assert result.schedule_score < 100
    assert result.budget_score == 0
    assert any("person-day" in assumption for assumption in result.assumptions)


def test_feasibility_agent_uses_neutral_scores_when_preferences_are_missing():
    requirement_list = sample_requirements()
    dependencies = DependencyAnalysisAgent(
        FakeGemini([DependencyProposal(edges=[])])
    ).analyze(requirement_list)

    result = FeasibilityAnalysisAgent().analyze(
        sample_project(
            preferred_technologies=[],
            available_team_skills=[],
        ),
        requirement_list,
        dependencies,
    )

    assert result.technical_feasibility_score == 50
    assert result.team_resource_score > 0
    assert any("not provided" in item for item in result.assumptions)


def test_risk_agent_returns_grounded_risks_and_recommendations():
    requirement_list = sample_requirements()
    dependencies = DependencyAnalysisAgent(
        FakeGemini([DependencyProposal(edges=[])])
    ).analyze(requirement_list)
    feasibility = FeasibilityAnalysisAgent().analyze(
        sample_project(), requirement_list, dependencies
    )
    fake = FakeGemini(
        [
            RiskRecommendationDraft(
                risks=[
                    Risk(
                        title="Deadline pressure",
                        severity="high",
                        explanation=feasibility.rationale["schedule"],
                        affected_requirement_or_area="Project schedule",
                        mitigation="Re-estimate the work and reduce scope if necessary.",
                    )
                ],
                recommendations=[
                    Recommendation(
                        action="Review the schedule before implementation.",
                        rationale=feasibility.rationale["schedule"],
                    )
                ],
            )
        ]
    )

    result = RiskRecommendationAgent(fake).analyze(
        sample_project(), requirement_list, dependencies, feasibility
    )

    assert len(result.risks) == 1
    assert len(result.recommendations) == 1
    assert "schedule" in fake.prompts[0].lower()


def test_orchestrator_executes_all_agents_in_order_and_returns_report():
    requirements = [item.model_dump() for item in sample_requirements()]
    fake = FakeGemini(
        [
            RequirementExtraction(requirements=sample_requirements()),
            DependencyProposal(edges=[]),
            RiskRecommendationDraft(
                risks=[
                    Risk(
                        title="Possible schedule risk",
                        severity="medium",
                        explanation="Effort should be reviewed against the deadline.",
                        affected_requirement_or_area="Project schedule",
                        mitigation="Review effort estimates with the team.",
                    )
                ],
                recommendations=[
                    Recommendation(
                        action="Review task estimates.",
                        rationale="Estimates determine schedule confidence.",
                    )
                ],
            ),
        ]
    )

    result = OrchestratorAgent(fake).analyze(sample_project())

    assert result.project_name == "Study Planner"
    assert len(result.requirements) == len(requirements)
    assert len(fake.prompts) == 3
