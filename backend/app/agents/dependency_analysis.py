import json

import networkx as nx
from pydantic import BaseModel, Field

from app.agents.exceptions import AgentOutputError
from app.models.schemas import (
    DependencyAnalysis,
    DependencyEdge,
    DependencyNode,
    Requirement,
)


class DependencyProposal(BaseModel):
    edges: list[DependencyEdge] = Field(default_factory=list)


class DependencyAnalysisAgent:
    def __init__(self, gemini):
        self.gemini = gemini

    def analyze(self, requirements: list[Requirement]) -> DependencyAnalysis:
        requirement_data = [item.model_dump() for item in requirements]
        prompt = (
            "Identify only direct, logically justified prerequisite relationships "
            "between these requirements. An edge means prerequisite_id must be "
            "completed before dependent_id. Do not invent dependencies; return an "
            "empty edge list when no prerequisite is justified. The result must "
            "form a directed acyclic graph. Include a short rationale for each edge.\n"
            f"Requirements:\n{json.dumps(requirement_data, indent=2)}"
        )
        proposal = self.gemini.generate_json(
            prompt=prompt,
            response_model=DependencyProposal,
        )

        graph = nx.DiGraph()
        requirement_by_id = {item.id: item for item in requirements}
        graph.add_nodes_from(
            (
                item.id,
                {
                    "title": item.title,
                    "estimated_effort_days": item.estimated_effort_days,
                },
            )
            for item in requirements
        )

        seen_edges: set[tuple[str, str]] = set()
        for edge in proposal.edges:
            if edge.prerequisite_id not in requirement_by_id:
                raise AgentOutputError(
                    f"Unknown prerequisite requirement id: {edge.prerequisite_id}"
                )
            if edge.dependent_id not in requirement_by_id:
                raise AgentOutputError(
                    f"Unknown dependent requirement id: {edge.dependent_id}"
                )
            if edge.prerequisite_id == edge.dependent_id:
                raise AgentOutputError("A requirement cannot depend on itself.")
            key = (edge.prerequisite_id, edge.dependent_id)
            if key in seen_edges:
                raise AgentOutputError(f"Duplicate dependency edge: {key}")
            seen_edges.add(key)
            graph.add_edge(
                edge.prerequisite_id,
                edge.dependent_id,
                rationale=edge.rationale,
                estimated_effort_days=requirement_by_id[
                    edge.dependent_id
                ].estimated_effort_days,
            )

        if not nx.is_directed_acyclic_graph(graph):
            raise AgentOutputError(
                "Dependency agent returned a cyclic dependency graph."
            )

        path_graph = graph.copy()
        path_start = object()
        path_graph.add_node(path_start)
        for requirement_id in graph.nodes:
            if graph.in_degree(requirement_id) == 0:
                path_graph.add_edge(
                    path_start,
                    requirement_id,
                    estimated_effort_days=requirement_by_id[
                        requirement_id
                    ].estimated_effort_days,
                )
        critical_path = [
            requirement_id
            for requirement_id in nx.dag_longest_path(
                path_graph,
                weight="estimated_effort_days",
            )
            if requirement_id is not path_start
        ]
        downstream_counts = {
            requirement_id: len(nx.descendants(graph, requirement_id))
            for requirement_id in graph.nodes
        }
        high_dependency_ids = [
            requirement_id
            for requirement_id, count in downstream_counts.items()
            if count >= 2
        ]
        nodes = [
            DependencyNode(
                requirement_id=requirement_id,
                title=data["title"],
                estimated_effort_days=data["estimated_effort_days"],
                prerequisites=list(graph.predecessors(requirement_id)),
                dependents=list(graph.successors(requirement_id)),
                dependency_count=graph.in_degree(requirement_id),
                dependent_count=graph.out_degree(requirement_id),
                is_critical_path=requirement_id in critical_path,
            )
            for requirement_id, data in graph.nodes(data=True)
        ]
        edges = [
            DependencyEdge(
                prerequisite_id=source,
                dependent_id=target,
                rationale=data["rationale"],
            )
            for source, target, data in graph.edges(data=True)
        ]
        return DependencyAnalysis(
            nodes=nodes,
            edges=edges,
            critical_path_requirement_ids=critical_path,
            high_dependency_requirement_ids=high_dependency_ids,
            critical_path_effort_days=sum(
                requirement_by_id[requirement_id].estimated_effort_days
                for requirement_id in critical_path
            ),
        )
