import json

from pydantic import BaseModel, Field

from app.models.schemas import (
    DependencyAnalysis,
    FeasibilityAnalysis,
    ProjectRequest,
    Recommendation,
    Requirement,
    Risk,
    RiskRecommendationAnalysis,
)


class RiskRecommendationDraft(BaseModel):
    risks: list[Risk] = Field(min_length=1, max_length=5)
    recommendations: list[Recommendation] = Field(min_length=1, max_length=5)


class RiskRecommendationAgent:
    def __init__(self, gemini):
        self.gemini = gemini

    def analyze(
        self,
        project: ProjectRequest,
        requirements: list[Requirement],
        dependencies: DependencyAnalysis,
        feasibility: FeasibilityAnalysis,
    ) -> RiskRecommendationAnalysis:
        evidence = {
            "project": project.model_dump(),
            "requirements": [item.model_dump() for item in requirements],
            "dependency_analysis": dependencies.model_dump(),
            "feasibility": feasibility.model_dump(),
        }
        prompt = (
            "Produce 1 to 5 material project risks and 1 to 5 actionable "
            "recommendations. Base every item only on the supplied project data "
            "and analysis. Do not invent external facts or generic unrelated "
            "features. For each risk provide title, severity (low, medium, high, "
            "or critical), an explanation that cites relevant evidence, the "
            "affected requirement or area, and a practical mitigation. "
            "For each recommendation provide an action and explain which analysis "
            "finding it addresses.\n"
            f"Evidence:\n{json.dumps(evidence, indent=2)}"
        )
        result = self.gemini.generate_json(
            prompt=prompt,
            response_model=RiskRecommendationDraft,
        )
        return RiskRecommendationAnalysis(
            risks=result.risks,
            recommendations=result.recommendations,
        )
