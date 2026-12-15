from typing import Literal
from types import SimpleNamespace

import httpx
import pytest
from pydantic import BaseModel

from google.genai.errors import APIError
from app.services import gemini_service
from app.services.gemini_service import (
    DEFAULT_GEMINI_MODEL,
    GeminiConfigurationError,
    GeminiProviderError,
    GeminiResponseError,
    GeminiService,
)


class ExampleResponse(BaseModel):
    result: Literal["ok"]


def test_gemini_service_uses_key_and_validates_structured_output(
    monkeypatch,
):
    observed = {}

    class ModelClient:
        def generate_content(self, **kwargs):
            observed.update(kwargs)
            return SimpleNamespace(text='{"result":"ok"}')

    class Client:
        def __init__(self, *, api_key):
            observed["api_key"] = api_key
            self.models = ModelClient()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)

    result = GeminiService().generate_json(
        prompt="Test prompt", response_model=ExampleResponse
    )

    assert result == ExampleResponse(result="ok")
    assert observed["api_key"] == "test-key"
    assert observed["contents"] == "Test prompt"
    assert observed["model"] == DEFAULT_GEMINI_MODEL
    assert observed["config"]["response_mime_type"] == "application/json"
    assert observed["config"]["response_schema"] is ExampleResponse


def test_gemini_service_reports_missing_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    with pytest.raises(GeminiConfigurationError, match="GEMINI_API_KEY"):
        GeminiService().generate_json(
            prompt="Test prompt", response_model=ExampleResponse
        )


@pytest.mark.parametrize("text", ["", '{"unknown":"value"}', "not-json"])
def test_gemini_service_rejects_malformed_structured_output(monkeypatch, text):
    class ModelClient:
        def generate_content(self, **kwargs):
            return SimpleNamespace(text=text)

    class Client:
        def __init__(self, *, api_key):
            self.models = ModelClient()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)

    with pytest.raises(GeminiResponseError):
        GeminiService().generate_json(
            prompt="Test prompt", response_model=ExampleResponse
        )


def test_gemini_service_maps_network_errors(monkeypatch):
    class ModelClient:
        def generate_content(self, **kwargs):
            raise httpx.ConnectError("network unavailable")

    class Client:
        def __init__(self, *, api_key):
            self.models = ModelClient()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)

    with pytest.raises(GeminiProviderError, match="Could not reach Gemini") as error:
        GeminiService().generate_json(
            prompt="Test prompt", response_model=ExampleResponse
        )
    assert error.value.category == "network_error"
    assert error.value.http_status == 502


def test_gemini_service_maps_timeout_errors(monkeypatch):
    class ModelClient:
        def generate_content(self, **kwargs):
            raise httpx.ReadTimeout("request timed out")

    class Client:
        def __init__(self, *, api_key):
            self.models = ModelClient()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)

    with pytest.raises(GeminiProviderError, match="timed out") as error:
        GeminiService().generate_json(
            prompt="Test prompt", response_model=ExampleResponse
        )
    assert error.value.category == "timeout"
    assert error.value.http_status == 504


@pytest.mark.parametrize(
    ("code", "status", "message", "category", "http_status"),
    [
        (
            400,
            "INVALID_ARGUMENT",
            "API key not valid; api_key=test-secret",
            "invalid_api_key",
            503,
        ),
        (
            403,
            "PERMISSION_DENIED",
            "The caller does not have permission.",
            "access_denied",
            503,
        ),
        (
            429,
            "RESOURCE_EXHAUSTED",
            "Quota exceeded.",
            "quota_or_rate_limit",
            429,
        ),
        (
            404,
            "NOT_FOUND",
            "Model gemini-unknown is not found.",
            "unsupported_model",
            502,
        ),
        (
            400,
            "INVALID_ARGUMENT",
            "Invalid response schema.",
            "invalid_structured_request",
            502,
        ),
    ],
)
def test_gemini_service_classifies_api_errors_without_logging_secrets(
    monkeypatch,
    caplog,
    code,
    status,
    message,
    category,
    http_status,
):
    class ModelClient:
        def generate_content(self, **kwargs):
            raise APIError(
                code,
                {"error": {"code": code, "status": status, "message": message}},
            )

    class Client:
        def __init__(self, *, api_key):
            self.models = ModelClient()

    monkeypatch.setenv("GEMINI_API_KEY", "test-secret")
    monkeypatch.setattr(gemini_service.genai, "Client", Client)

    with pytest.raises(GeminiProviderError) as error:
        GeminiService().generate_json(
            prompt="Private project prompt", response_model=ExampleResponse
        )

    assert error.value.category == category
    assert error.value.http_status == http_status
    assert "test-secret" not in caplog.text
    assert "Private project prompt" not in caplog.text
    assert f"http_status={code}" in caplog.text
    assert f"provider_status={status}" in caplog.text
