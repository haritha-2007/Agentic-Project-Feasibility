import math

from app.models.schemas import (
    DependencyAnalysis,
    FeasibilityAnalysis,
    ProjectRequest,
    Requirement,
)


def _normalized(value: str) -> str:
    return " ".join(value.casefold().split())


class FeasibilityAnalysisAgent:
    def analyze(
        self,
        project: ProjectRequest,
        requirements: list[Requirement],
        dependencies: DependencyAnalysis,
    ) -> FeasibilityAnalysis:
        total_effort = sum(item.estimated_effort_days for item in requirements)
        required_duration = max(
            dependencies.critical_path_effort_days,
            total_effort / project.team_size,
        )
        schedule_score = round(
            min(100.0, 100 * project.deadline_days / max(required_duration, 0.01))
        )

        # Planning assumptions vary by the explicitly selected budget currency.
        cost_per_person_day = {"INR": 2500, "USD": 50}[project.budget_currency]
        estimated_cost = total_effort * cost_per_person_day
        budget_score = round(
            min(100.0, 100 * project.budget / max(estimated_cost, 1))
        )

        required_technologies = {
            _normalized(value)
            for item in requirements
            for value in item.required_technologies
        }
        preferred_technologies = {
            _normalized(value) for value in project.preferred_technologies
        }
        if not required_technologies:
            technical_score = 75
        elif not preferred_technologies:
            technical_score = 50
        else:
            technology_coverage = (
                len(required_technologies & preferred_technologies)
                / len(required_technologies)
            )
            # A non-preferred technology is possible, but may need ramp-up.
            technical_score = round(60 + 40 * technology_coverage)

        required_skills = {
            _normalized(value)
            for item in requirements
            for value in item.required_skills
        }
        available_skills = {
            _normalized(value) for value in project.available_team_skills
        }
        if not required_skills or not available_skills:
            skill_coverage = 0.5
        else:
            skill_coverage = (
                len(required_skills & available_skills) / len(required_skills)
            )

        # Planning assumption: one team member can cover about 20 person-days.
        baseline_team_size = max(1, math.ceil(total_effort / 20))
        team_size_coverage = min(1.0, project.team_size / baseline_team_size)
        team_score = round(100 * (0.6 * skill_coverage + 0.4 * team_size_coverage))

        possible_edges = len(requirements) * (len(requirements) - 1) / 2
        dependency_density = (
            len(dependencies.edges) / possible_edges if possible_edges else 0
        )
        dependency_score = round(max(60.0, 100 - 40 * dependency_density))

        overall_score = round(
            0.25 * schedule_score
            + 0.15 * budget_score
            + 0.20 * technical_score
            + 0.20 * team_score
            + 0.20 * dependency_score
        )

        assumptions = [
            "Effort estimates are planning estimates in person-days.",
            (
                f"Budget is treated as {project.budget_currency}; estimated cost "
                f"uses an assumed {cost_per_person_day} {project.budget_currency} "
                "per person-day."
            ),
            "Schedule capacity assumes team members can work in parallel where dependencies allow.",
            "Team sizing assumes one team member can cover about 20 person-days.",
        ]
        if not project.available_team_skills:
            assumptions.append(
                "Available team skills were not provided; team skill coverage is treated as neutral."
            )
        if not project.preferred_technologies:
            assumptions.append(
                "Preferred technologies were not provided; technical feasibility is treated as neutral."
            )

        return FeasibilityAnalysis(
            schedule_score=schedule_score,
            budget_score=budget_score,
            technical_feasibility_score=technical_score,
            team_resource_score=team_score,
            dependency_feasibility_score=dependency_score,
            overall_feasibility_score=overall_score,
            estimated_total_effort_days=total_effort,
            estimated_cost=estimated_cost,
            budget_currency=project.budget_currency,
            assumptions=assumptions,
            rationale={
                "schedule": (
                    f"Estimated duration is {required_duration:.1f} days versus "
                    f"{project.deadline_days} available days."
                ),
                "budget": (
                    f"Estimated planning cost is {estimated_cost:.0f} "
                    f"{project.budget_currency} against a supplied budget of "
                    f"{project.budget:.0f} {project.budget_currency}."
                ),
                "technical": (
                    f"Compared {len(required_technologies)} required technologies "
                    "with the stated preferences."
                ),
                "team_resource": (
                    f"Matched {len(required_skills & available_skills)} of "
                    f"{len(required_skills)} distinct required skills; team size "
                    f"is {project.team_size}."
                ),
                "dependency": (
                    f"Found {len(dependencies.edges)} justified edges across "
                    f"{len(requirements)} requirements."
                ),
            },
        )
