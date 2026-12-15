from collections.abc import Iterator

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

    def analyze_stream(self, project: ProjectRequest) -> Iterator[tuple[str, object]]:
        """Yield ("stage", node_name) as each node finishes, then ("report", report)."""
        report = None
        for update in self.workflow.stream({"project": project}, stream_mode="updates"):
            for node, data in update.items():
                yield "stage", node
                if node == "final_report":
                    report = data.get("final_report")
        if not isinstance(report, FinalReport):
            raise RuntimeError("The LangGraph workflow did not produce a final report.")
        yield "report", report
