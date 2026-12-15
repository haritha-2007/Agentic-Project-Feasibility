import logging

from langgraph.graph import END, START, StateGraph

from app.agents.dependency_analysis import DependencyAnalysisAgent
from app.agents.feasibility_analysis import FeasibilityAnalysisAgent
from app.agents.requirement_analysis import RequirementAnalysisAgent
from app.agents.risk_recommendation import RiskRecommendationAgent
from app.graph.state import AnalysisState
from app.models.schemas import FinalReport

logger = logging.getLogger(__name__)


def build_workflow(gemini):
    requirement_agent = RequirementAnalysisAgent(gemini)
    dependency_agent = DependencyAnalysisAgent(gemini)
    feasibility_agent = FeasibilityAnalysisAgent()
    risk_agent = RiskRecommendationAgent(gemini)

    def orchestrator_node(state: AnalysisState) -> dict:
        logger.info("Orchestrator Agent started")
        return {"project": state["project"]}

    def requirement_node(state: AnalysisState) -> dict:
        logger.info("Requirement Analysis Agent started")
        return {"requirements": requirement_agent.analyze(state["project"])}

    def dependency_node(state: AnalysisState) -> dict:
        logger.info("Dependency Analysis Agent started")
        return {
            "dependency_analysis": dependency_agent.analyze(state["requirements"])
        }

    def feasibility_node(state: AnalysisState) -> dict:
        logger.info("Feasibility Analysis Agent started")
        return {
            "feasibility": feasibility_agent.analyze(
                state["project"],
                state["requirements"],
                state["dependency_analysis"],
            )
        }

    def risk_node(state: AnalysisState) -> dict:
        logger.info("Risk & Recommendation Agent started")
        return {
            "risk_recommendations": risk_agent.analyze(
                state["project"],
                state["requirements"],
                state["dependency_analysis"],
                state["feasibility"],
            )
        }

    def report_node(state: AnalysisState) -> dict:
        logger.info("Final Report generated")
        risk_recommendations = state["risk_recommendations"]
        return {
            "final_report": FinalReport(
                project_name=state["project"].project_name,
                requirements=state["requirements"],
                dependency_analysis=state["dependency_analysis"],
                feasibility=state["feasibility"],
                risks=risk_recommendations.risks,
                recommendations=risk_recommendations.recommendations,
                analysis_methods={
                    "requirements": "AI-generated",
                    "dependencies": "AI-generated + deterministic",
                    "feasibility": "deterministic",
                    "risks": "AI-generated",
                    "recommendations": "AI-generated",
                },
            )
        }

    builder = StateGraph(AnalysisState)
    builder.add_node("orchestrator", orchestrator_node)
    builder.add_node("requirement_analysis", requirement_node)
    builder.add_node("dependency_analysis", dependency_node)
    builder.add_node("feasibility_analysis", feasibility_node)
    builder.add_node("risk_recommendation", risk_node)
    builder.add_node("final_report", report_node)
    builder.add_edge(START, "orchestrator")
    builder.add_edge("orchestrator", "requirement_analysis")
    builder.add_edge("requirement_analysis", "dependency_analysis")
    builder.add_edge("dependency_analysis", "feasibility_analysis")
    builder.add_edge("feasibility_analysis", "risk_recommendation")
    builder.add_edge("risk_recommendation", "final_report")
    builder.add_edge("final_report", END)
    return builder.compile()
