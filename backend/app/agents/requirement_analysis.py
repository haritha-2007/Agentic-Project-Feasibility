import json

from pydantic import BaseModel, Field

from app.agents.exceptions import AgentOutputError
from app.models.schemas import ProjectRequest, Requirement


class RequirementExtraction(BaseModel):
    requirements: list[Requirement] = Field(min_length=3, max_length=7)


class RequirementAnalysisAgent:
    def __init__(self, gemini):
        self.gemini = gemini

    def analyze(self, project: ProjectRequest) -> list[Requirement]:
        prompt = (
            "Convert this software project idea into 3 to 7 distinct, meaningful "
            "implementation requirements. Do not combine the entire project into "
            "one requirement or add unrelated features. Estimate person-days "
            "transparently from the described scope; treat each estimate as a "
            "planning assumption, not a commitment. Use the user's preferred "
            "technologies and team skills when relevant. Give each requirement "
            "a unique short id, title, description, priority (high, medium, or low), "
            "estimated_effort_days, required_skills, and required_technologies.\n"
            f"Project inputs:\n{json.dumps(project.model_dump(), indent=2)}"
        )
        result = self.gemini.generate_json(
            prompt=prompt,
            response_model=RequirementExtraction,
        )
        requirements = result.requirements
        ids = [requirement.id for requirement in requirements]
        if len(set(ids)) != len(ids):
            raise AgentOutputError(
                "Requirement agent returned duplicate requirement ids."
            )
        return requirements
