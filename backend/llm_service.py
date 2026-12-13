import os
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))


class LLMError(Exception):
    """Base error for requests to the language-model service."""


class LLMConfigurationError(LLMError):
    """The service is missing required configuration."""


class ModelBusyError(LLMError):
    """The provider is unavailable or has exceeded its rate limit."""


def complete(messages: list[dict[str, str]]) -> str:
    api_key = os.getenv("LLM_API_KEY", "").strip()
    base_url = os.getenv("LLM_BASE_URL", "").strip().rstrip("/")
    model = os.getenv("LLM_MODEL", "").strip()

    if not api_key:
        raise LLMConfigurationError("LLM_API_KEY is not configured")
    if not base_url:
        raise LLMConfigurationError("LLM_BASE_URL is not configured")
    if not model:
        raise LLMConfigurationError("LLM_MODEL is not configured")
    url = f"{base_url}/chat/completions"
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.4,
        "response_format": {"type": "json_object"},
    }

    try:
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
            timeout=httpx.Timeout(45.0, connect=10.0),
        )
    except (httpx.TimeoutException, httpx.TransportError) as exc:
        raise ModelBusyError("The model service did not respond") from exc

    if response.status_code == 429 or response.status_code >= 500:
        raise ModelBusyError(f"The model service returned HTTP {response.status_code}")
    if response.is_error:
        raise LLMError(f"The model service returned HTTP {response.status_code}")

    try:
        result = response.json()
        content = result["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise LLMError("The model service returned an unexpected response") from exc

    if not isinstance(content, str) or not content.strip():
        raise LLMError("The model service returned an empty response")
    return content.strip()
