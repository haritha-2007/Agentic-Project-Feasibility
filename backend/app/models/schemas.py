from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


Priority = Literal["high", "medium", "low"]
Severity = Literal["low", "medium", "high", "critical"]
BudgetCurrency = Literal["INR", "USD"]


class ProjectRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    project_name: str = Field(min_length=1, max_length=120)
    project_description: str = Field(min_length=20, max_length=10000)
    deadline_days: int = Field(default=0, ge=0)
    deadline_weeks: float | None = Field(default=None, gt=0)
    team_size: int = Field(gt=0)
    budget: float = Field(ge=0)
    budget_currency: BudgetCurrency = "INR"
    preferred_technologies: list[str] = Field(default_factory=list)
    available_team_skills: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def normalize_deadline(self):
        if self.deadline_days == 0:
            if self.deadline_weeks is None:
                raise ValueError("Provide deadline_days or deadline_weeks.")
            self.deadline_days = round(self.deadline_weeks * 7)
        elif (
            self.deadline_weeks is not None
            and self.deadline_days != round(self.deadline_weeks * 7)
        ):
            raise ValueError(
                "deadline_days and deadline_weeks must represent the same deadline."
            )
        return self


class Requirement(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=1000)
    priority: Priority
    estimated_effort_days: float = Field(ge=0.01)
    required_skills: list[str] = Field(default_factory=list)
    required_technologies: list[str] = Field(default_factory=list)


class DependencyEdge(BaseModel):
    prerequisite_id: str
    dependent_id: str
    rationale: str = Field(min_length=1, max_length=500)


class DependencyNode(BaseModel):
    requirement_id: str
    title: str
    estimated_effort_days: float
    prerequisites: list[str]
    dependents: list[str]
    dependency_count: int
    dependent_count: int
    is_critical_path: bool


class DependencyAnalysis(BaseModel):
    nodes: list[DependencyNode]
    edges: list[DependencyEdge]
    critical_path_requirement_ids: list[str]
    high_dependency_requirement_ids: list[str]
    critical_path_effort_days: float = Field(ge=0)


class FeasibilityAnalysis(BaseModel):
    schedule_score: int = Field(ge=0, le=100)
    budget_score: int = Field(ge=0, le=100)
    technical_feasibility_score: int = Field(ge=0, le=100)
    team_resource_score: int = Field(ge=0, le=100)
    dependency_feasibility_score: int = Field(ge=0, le=100)
    overall_feasibility_score: int = Field(ge=0, le=100)
    estimated_total_effort_days: float = Field(ge=0)
    estimated_cost: float = Field(ge=0)
    budget_currency: BudgetCurrency
    assumptions: list[str]
    rationale: dict[str, str]


class Risk(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    severity: Severity
    explanation: str = Field(min_length=1, max_length=1000)
    affected_requirement_or_area: str = Field(min_length=1, max_length=200)
    mitigation: str = Field(min_length=1, max_length=500)


class Recommendation(BaseModel):
    action: str = Field(min_length=1, max_length=500)
    rationale: str = Field(min_length=1, max_length=1000)


class RiskRecommendationAnalysis(BaseModel):
    risks: list[Risk]
    recommendations: list[Recommendation]


class FinalReport(BaseModel):
    project_name: str
    requirements: list[Requirement]
    dependency_analysis: DependencyAnalysis
    feasibility: FeasibilityAnalysis
    risks: list[Risk]
    recommendations: list[Recommendation]
    analysis_methods: dict[
        str, Literal["AI-generated", "deterministic", "AI-generated + deterministic"]
    ]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class HistorySummary(BaseModel):
    id: int
    created_at: str
    project_name: str
    overall_score: int
    deadline_days: int
    team_size: int
    budget: float
    budget_currency: BudgetCurrency
    total_effort_days: float
    estimated_cost: float


class HistoryRecord(HistorySummary):
    request: ProjectRequest
    report: FinalReport


class RecalculateRequest(BaseModel):
    project: ProjectRequest
    requirements: list[Requirement] = Field(min_length=1, max_length=20)
    edges: list[DependencyEdge] = Field(default_factory=list)


class RecalculateResponse(BaseModel):
    dependency_analysis: DependencyAnalysis
    feasibility: FeasibilityAnalysis


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    project: ProjectRequest
    report: FinalReport
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)


class ChatResponse(BaseModel):
    answer: str


class ExtractedProject(BaseModel):
    project_name: str | None = None
    project_description: str | None = None
    deadline_weeks: float | None = None
    team_size: int | None = None
    budget: float | None = None
    budget_currency: BudgetCurrency | None = None
    preferred_technologies: list[str] = Field(default_factory=list)
    available_team_skills: list[str] = Field(default_factory=list)
