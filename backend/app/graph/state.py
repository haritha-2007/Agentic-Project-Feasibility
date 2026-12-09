from typing import TypedDict

from app.models.schemas import (
    DependencyAnalysis,
    FeasibilityAnalysis,
    FinalReport,
    ProjectRequest,
    Requirement,
    RiskRecommendationAnalysis,
)


class AnalysisState(TypedDict, total=False):
    project: ProjectRequest
    requirements: list[Requirement]
    dependency_analysis: DependencyAnalysis
    feasibility: FeasibilityAnalysis
    risk_recommendations: RiskRecommendationAnalysis
    final_report: FinalReport
