"""Small SQLite store that keeps past analyses so they can be reopened."""

import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from app.models.schemas import FinalReport, HistoryRecord, HistorySummary, ProjectRequest

DEFAULT_DB_PATH = Path(__file__).resolve().parents[2] / "data" / "history.db"


class HistoryStore:
    def __init__(self, path: str | os.PathLike | None = None) -> None:
        self.path = Path(path or os.getenv("FEASIBILITY_DB") or DEFAULT_DB_PATH)
        self._ready = False

    def _connect(self) -> sqlite3.Connection:
        if not self._ready:
            self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path)
        connection.row_factory = sqlite3.Row
        if not self._ready:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS analyses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    project_name TEXT NOT NULL,
                    overall_score INTEGER NOT NULL,
                    request_json TEXT NOT NULL,
                    report_json TEXT NOT NULL
                )
                """
            )
            connection.commit()
            self._ready = True
        return connection

    def save(self, request: ProjectRequest, report: FinalReport) -> int:
        created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with closing(self._connect()) as connection:
            cursor = connection.execute(
                "INSERT INTO analyses (created_at, project_name, overall_score,"
                " request_json, report_json) VALUES (?, ?, ?, ?, ?)",
                (
                    created_at,
                    report.project_name,
                    report.feasibility.overall_feasibility_score,
                    request.model_dump_json(),
                    report.model_dump_json(),
                ),
            )
            connection.commit()
            return int(cursor.lastrowid)

    @staticmethod
    def _summary(row: sqlite3.Row) -> HistorySummary:
        request = json.loads(row["request_json"])
        feasibility = json.loads(row["report_json"])["feasibility"]
        return HistorySummary(
            id=row["id"],
            created_at=row["created_at"],
            project_name=row["project_name"],
            overall_score=row["overall_score"],
            deadline_days=request["deadline_days"],
            team_size=request["team_size"],
            budget=request["budget"],
            budget_currency=request["budget_currency"],
            total_effort_days=feasibility["estimated_total_effort_days"],
            estimated_cost=feasibility["estimated_cost"],
        )

    def list(self, limit: int = 100) -> list[HistorySummary]:
        with closing(self._connect()) as connection:
            rows = connection.execute(
                "SELECT * FROM analyses ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [self._summary(row) for row in rows]

    def get(self, analysis_id: int) -> HistoryRecord | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT * FROM analyses WHERE id = ?", (analysis_id,)
            ).fetchone()
        if row is None:
            return None
        summary = self._summary(row)
        return HistoryRecord(
            **summary.model_dump(),
            request=ProjectRequest.model_validate_json(row["request_json"]),
            report=FinalReport.model_validate_json(row["report_json"]),
        )

    def delete(self, analysis_id: int) -> bool:
        with closing(self._connect()) as connection:
            cursor = connection.execute(
                "DELETE FROM analyses WHERE id = ?", (analysis_id,)
            )
            connection.commit()
            return cursor.rowcount > 0
