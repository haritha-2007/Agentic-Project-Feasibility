import pytest


@pytest.fixture(autouse=True)
def isolated_history_db(tmp_path, monkeypatch):
    """Keep tests from writing to the real history database."""
    monkeypatch.setenv("FEASIBILITY_DB", str(tmp_path / "history.db"))
    monkeypatch.setenv("GEMINI_RETRY_DELAY", "0")
