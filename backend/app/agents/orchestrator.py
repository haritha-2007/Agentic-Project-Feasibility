from app.graph.workflow import build_workflow
from app.models.schemas import FinalReport, ProjectRequest


class OrchestratorAgent:
    def __init__(self, gemini):
        self.workflow = build_workflow(gemini)

    def analyze(self, project: ProjectRequest) -> FinalReport:
        result = self.workflow.invoke({"project": project})
        report = result.get("final_report")
        if not isinstance(report, FinalReport):
            raise RuntimeError("The LangGraph workflow did not produce a final report.")
        return report
