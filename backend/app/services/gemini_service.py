import logging
import os
from pathlib import Path
import re
import time

import httpx
from dotenv import load_dotenv
from google import genai
from google.genai.errors import APIError
from pydantic import BaseModel, ValidationError

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

logger = logging.getLogger(__name__)
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"


class GeminiConfigurationError(RuntimeError):
    """Raised when the Gemini API key is not configured."""


class GeminiResponseError(RuntimeError):
    """Raised when Gemini does not return the requested structured response."""


class GeminiProviderError(RuntimeError):
    """Raised when the Gemini provider request fails."""

    def __init__(
        self,
        message: str,
        *,
        category: str = "provider_error",
        http_status: int = 502,
    ) -> None:
        super().__init__(message)
        self.category = category
        self.http_status = http_status


def _safe_detail(value: object, api_key: str) -> str:
    detail = str(value or "")
    if api_key:
        detail = detail.replace(api_key, "[REDACTED]")
    detail = re.sub(
        r"(?i)\bauthorization\s*[:=]\s*(?:bearer\s+)?[^\s,;]+(?:\s+[^\s,;]+)?",
        "authorization=[REDACTED]",
        detail,
    )
    detail = re.sub(r"(?i)\bbearer\s+[^\s,;]+", "Bearer [REDACTED]", detail)
    detail = re.sub(
        r"(?i)\b(api[_ -]?key|access[_ -]?token|refresh[_ -]?token)"
        r"(\s*[:=]\s*)[^\s,;&]+",
        r"\1\2[REDACTED]",
        detail,
    )
    detail = re.sub(
        r"(?i)([?&](?:key|api_key|access_token|token)=)[^&\s]+",
        r"\1[REDACTED]",
        detail,
    )
    detail = re.sub(r"[\r\n\t]+", " ", detail)
    return detail[:500] or "No provider detail supplied."


def _classify_api_error(error: APIError) -> tuple[str, str, int]:
    code = getattr(error, "code", None)
    status = str(getattr(error, "status", "") or "").upper()
    message = str(getattr(error, "message", "") or "")
    detail = f"{status} {message}".casefold()

    if (
        code == 429
        or status == "RESOURCE_EXHAUSTED"
        or any(term in detail for term in ("quota", "rate limit", "resource_exhausted"))
    ):
        return (
            "quota_or_rate_limit",
            "Gemini quota or rate limit exceeded. Check quota and retry later.",
            429,
        )
    if (
        code == 401
        or status == "UNAUTHENTICATED"
        or any(
            term in detail
            for term in ("api key not valid", "invalid api key", "api_key_invalid")
        )
    ):
        return (
            "invalid_api_key",
            "Gemini rejected the API key. Check GEMINI_API_KEY.",
            503,
        )
    if code == 403 or status in {"PERMISSION_DENIED", "FORBIDDEN"}:
        return (
            "access_denied",
            "Gemini API access was denied. Check the key's project permissions.",
            503,
        )
    if (
        "model" in detail
        and any(term in detail for term in ("not found", "unsupported", "not supported"))
    ):
        return (
            "unsupported_model",
            "The configured Gemini model is unavailable. Check GEMINI_MODEL.",
            502,
        )
    if any(term in detail for term in ("response schema", "json schema", "structured output")):
        return (
            "invalid_structured_request",
            "Gemini rejected the structured response configuration. Check the model and response schema.",
            502,
        )
    return (
        "provider_error",
        "Gemini provider request failed. Check service availability and API configuration.",
        502,
    )


RETRYABLE_CODES = {500, 502, 503, 504}
FALLBACK_CODES = RETRYABLE_CODES | {404, 429}


class GeminiService:
    """Thin Gemini wrapper with retries and optional fallback models.

    Environment variables (all optional):
      GEMINI_MODEL            primary model
      GEMINI_FALLBACK_MODELS  comma-separated models tried if the primary keeps failing
      GEMINI_MAX_RETRIES      retries per model for temporary errors (default 3)
      GEMINI_RETRY_DELAY      base delay in seconds, grows each retry (default 2)
    """

    def _generate(self, *, prompt: str, config: dict | None):
        api_key = os.getenv("GEMINI_API_KEY")
        if not api_key:
            raise GeminiConfigurationError(
                "GEMINI_API_KEY is not configured. Set it in backend/.env."
            )

        primary = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
        fallbacks = [
            item.strip()
            for item in os.getenv("GEMINI_FALLBACK_MODELS", "").split(",")
            if item.strip() and item.strip() != primary
        ]
        try:
            max_retries = max(0, int(os.getenv("GEMINI_MAX_RETRIES", "3")))
            base_delay = max(0.0, float(os.getenv("GEMINI_RETRY_DELAY", "2")))
        except ValueError:
            max_retries, base_delay = 3, 2.0

        client = genai.Client(api_key=api_key)
        first_error: GeminiProviderError | None = None
        first_cause: Exception | None = None

        for model in [primary, *fallbacks]:
            for attempt in range(max_retries + 1):
                try:
                    kwargs = {"model": model, "contents": prompt}
                    if config is not None:
                        kwargs["config"] = config
                    return client.models.generate_content(**kwargs)
                except APIError as error:
                    category, safe_message, http_status = _classify_api_error(error)
                    logger.error(
                        "Gemini API request failed category=%s model=%s "
                        "http_status=%s provider_status=%s detail=%s",
                        category,
                        _safe_detail(model, api_key),
                        error.code,
                        _safe_detail(error.status, api_key),
                        _safe_detail(error.message, api_key),
                    )
                    failure = GeminiProviderError(
                        safe_message, category=category, http_status=http_status
                    )
                    if first_error is None:
                        first_error, first_cause = failure, error
                    if error.code in RETRYABLE_CODES and attempt < max_retries:
                        time.sleep(base_delay * (attempt + 1))
                        continue
                    if error.code in FALLBACK_CODES:
                        break  # try the next model, if any
                    raise failure from error
                except httpx.TimeoutException as error:
                    logger.error(
                        "Gemini request timed out model=%s error_type=%s detail=%s",
                        _safe_detail(model, api_key),
                        type(error).__name__,
                        _safe_detail(str(error), api_key),
                    )
                    raise GeminiProviderError(
                        "Gemini request timed out. Try again shortly.",
                        category="timeout",
                        http_status=504,
                    ) from error
                except httpx.HTTPError as error:
                    logger.error(
                        "Gemini network request failed model=%s error_type=%s detail=%s",
                        _safe_detail(model, api_key),
                        type(error).__name__,
                        _safe_detail(str(error), api_key),
                    )
                    raise GeminiProviderError(
                        "Could not reach Gemini. Check network connectivity and try again.",
                        category="network_error",
                        http_status=502,
                    ) from error

        assert first_error is not None
        raise first_error from first_cause

    def generate_json(
        self,
        *,
        prompt: str,
        response_model: type[BaseModel],
    ) -> BaseModel:
        response = self._generate(
            prompt=prompt,
            config={
                "response_mime_type": "application/json",
                "response_schema": response_model,
            },
        )
        try:
            response_text = response.text
        except (TypeError, ValueError) as error:
            logger.warning(
                "Gemini returned an unreadable response error_type=%s",
                type(error).__name__,
            )
            raise GeminiResponseError(
                "Gemini returned a response that could not be read."
            ) from error
        if not response_text:
            logger.warning("Gemini returned an empty structured response.")
            raise GeminiResponseError("Gemini returned an empty response.")
        try:
            return response_model.model_validate_json(response_text)
        except ValidationError as error:
            logger.warning(
                "Gemini returned invalid structured output validation_error_count=%s",
                len(error.errors()),
            )
            raise GeminiResponseError(
                "Gemini response did not match the required output schema."
            ) from error

    def generate_text(self, *, prompt: str) -> str:
        response = self._generate(prompt=prompt, config=None)
        try:
            text = response.text
        except (TypeError, ValueError) as error:
            raise GeminiResponseError(
                "Gemini returned a response that could not be read."
            ) from error
        if not text:
            raise GeminiResponseError("Gemini returned an empty response.")
        return text.strip()
