"""Production adapter checks using fake SDK clients and actual SDK mock transport."""

import asyncio
from base64 import b64decode
import json
import logging

import httpx2
import pytest
from google import genai
from google.genai import errors, types
from pydantic import SecretStr

from app.ai.errors import AIError
from app.ai.worker import SDKWorker as GeminiProvider
from app.ai.schemas import ExtractionResponse
from app.ai.worker_input import ImagePart
from app.config import settings

RAW = '{"drafts": [], "warnings": []}'


def response_with(**changes):
    return types.GenerateContentResponse(**{
        "candidates": [{"finish_reason": "STOP", "content": {
            "role": "model", "parts": [{"text": RAW}],
        }}], **changes,
    })


class FakeSDK:
    def __init__(self, *, response=None, error=None, delay=0):
        self.response = response if response is not None else response_with()
        self.error = error
        self.delay = delay
        self.calls = []
        self.options = None
        self.sync_closed = False
        self.async_closed = False
        self.cancelled = False
        self.aio = self
        self.models = self

    def factory(self, **kwargs):
        self.options = kwargs
        return self

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.sync_closed = True

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        self.async_closed = True

    async def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        try:
            await asyncio.sleep(self.delay)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        if self.error:
            raise self.error
        return self.response


def provider(sdk, **overrides):
    config = settings.model_copy(update={"gemini_api_key": SecretStr("SYNTHETIC_API_SECRET"), **overrides})
    return GeminiProvider(config, client_factory=sdk.factory)


async def generate(adapter, **kwargs):
    return await adapter.generate_json(
        system_instruction="trusted instructions", content="SYNTHETIC_CAPTURE_SECRET",
        schema=ExtractionResponse.model_json_schema(),
        **kwargs,
    )


def test_sdk_config_and_client_cleanup():
    sdk = FakeSDK()
    assert asyncio.run(generate(provider(sdk, ai_model="gemini-3.8-flash"))) == RAW
    assert sdk.sync_closed and sdk.async_closed
    assert sdk.options["vertexai"] is False
    assert sdk.options["http_options"].timeout == 30000
    assert sdk.options["http_options"].api_version == "v1"
    assert sdk.options["http_options"].retry_options.attempts == 1
    assert len(sdk.calls) == 1
    call = sdk.calls[0]
    assert call["model"] == "gemini-3.8-flash"
    assert call["contents"] == "SYNTHETIC_CAPTURE_SECRET"
    config = call["config"]
    assert config.system_instruction == "trusted instructions"
    assert config.tools == []
    assert config.automatic_function_calling.disable is True
    assert config.response_mime_type == "application/json"
    assert config.response_json_schema == ExtractionResponse.model_json_schema()
    assert config.max_output_tokens == 4096
    assert config.candidate_count == 1


@pytest.mark.parametrize("exception,code", [
    (errors.ClientError(429, {"error": {"message": "SYNTHETIC_API_SECRET"}}), "ai_upstream_quota"),
    (errors.ServerError(503, {"error": {"message": "SYNTHETIC_CAPTURE_SECRET"}}), "ai_unavailable"),
    (errors.ServerError(504, {"error": {"message": "secret"}}), "ai_timeout"),
    (errors.ClientError(408, {"error": {"message": "secret"}}), "ai_timeout"),
    (errors.ClientError(401, {"error": {"message": "secret"}}), "ai_unavailable"),
    (errors.ClientError(403, {"error": {"message": "secret"}}), "ai_unavailable"),
    (errors.ClientError(404, {"error": {"message": "secret"}}), "ai_unavailable"),
    (httpx2.ReadTimeout("SYNTHETIC_API_SECRET"), "ai_timeout"),
    (httpx2.ConnectError("SYNTHETIC_CAPTURE_SECRET"), "ai_unavailable"),
    (RuntimeError("SYNTHETIC_API_SECRET"), "ai_unavailable"),
])
def test_sdk_errors_are_translated_and_not_logged(exception, code, caplog):
    sdk = FakeSDK(error=exception)
    adapter = provider(sdk)
    with caplog.at_level(logging.DEBUG), pytest.raises(AIError) as caught:
        asyncio.run(generate(adapter))
    assert caught.value.code == code
    if isinstance(exception, errors.APIError):
        assert adapter.upstream_status == exception.code
    assert sdk.sync_closed and sdk.async_closed
    assert len(sdk.calls) == 1
    assert "SYNTHETIC_API_SECRET" not in caplog.text + str(caught.value)
    assert "SYNTHETIC_CAPTURE_SECRET" not in caplog.text + str(caught.value)


@pytest.mark.parametrize("response", [
    response_with(candidates=[]),
    response_with(prompt_feedback={"block_reason": "SAFETY"}),
    response_with(candidates=[{"finish_reason": "SAFETY"}]),
    response_with(candidates=[{"finish_reason": "MAX_TOKENS"}]),
    response_with(candidates=[{"finish_reason": "STOP"}]),
    response_with(candidates=[{"finish_reason": "STOP", "content": {"parts": []}}]),
    response_with(candidates=[{"finish_reason": "STOP", "content": {"parts": [{"text": " "}]}}]),
    response_with(candidates=[{"finish_reason": "STOP", "content": {"parts": [{"text": "secret", "thought": True}]}}]),
    response_with(candidates=[{"finish_reason": "STOP", "content": {"parts": [{"function_call": {"name": "save", "args": {}}}]}}]),
])
def test_refusal_or_unusable_result(response):
    sdk = FakeSDK(response=response)
    with pytest.raises(AIError) as caught:
        asyncio.run(generate(provider(sdk)))
    assert caught.value.status_code == 502
    assert sdk.sync_closed and sdk.async_closed


def test_missing_key_does_not_construct_client():
    sdk = FakeSDK()
    with pytest.raises(AIError, match="ai_not_configured"):
        asyncio.run(generate(provider(sdk, gemini_api_key=SecretStr(""))))
    assert sdk.options is None


@pytest.mark.parametrize("status,expected", [
    (200, None), (200, "ai_invalid_output"),
    (429, "ai_upstream_quota"), (503, "ai_unavailable"),
])
@pytest.mark.parametrize("image", [
    None, ImagePart(b"synthetic PNG fixture bytes\x00\xff", "image/png"),
    ImagePart(b"synthetic JPEG fixture bytes\xff\xd8", "image/jpeg"),
], ids=["text", "png", "jpeg"])
def test_real_sdk_serialization_and_single_transport_attempt(status, expected, caplog, image):
    requests = []
    def transport(request):
        requests.append(request)
        if expected == "ai_invalid_output":
            return httpx2.Response(200, text="SYNTHETIC_PROVIDER_SECRET invalid JSON")
        if status == 200:
            data = {"candidates": [{"finishReason": "STOP", "content": {
                "role": "model", "parts": [{"text": RAW}],
            }}]}
        else:
            data = {"error": {"code": status, "message": "SYNTHETIC_PROVIDER_SECRET", "status": "UNAVAILABLE"}}
        return httpx2.Response(status, json=data)

    async def run():
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(transport)) as async_http:
            with httpx2.Client(transport=httpx2.MockTransport(transport)) as sync_http:
                def factory(**kwargs):
                    kwargs["http_options"].httpx_client = sync_http
                    kwargs["http_options"].httpx_async_client = async_http
                    return genai.Client(**kwargs)
                adapter = GeminiProvider(
                    settings.model_copy(update={"gemini_api_key": SecretStr("SYNTHETIC_API_SECRET")}),
                    client_factory=factory,
                )
                if expected:
                    with pytest.raises(AIError, match=expected):
                        await generate(adapter, image=image)
                else:
                    assert await generate(adapter, image=image) == RAW
    with caplog.at_level(logging.DEBUG):
        asyncio.run(run())
    assert len(requests) == 1
    body = json.loads(requests[0].content)
    assert requests[0].url.path == "/v1/models/gemini-3.5-flash-lite:generateContent"
    assert body["generationConfig"]["responseMimeType"] == "application/json"
    assert body["generationConfig"]["responseJsonSchema"]["properties"]["drafts"]["maxItems"] == 5
    assert body["generationConfig"]["maxOutputTokens"] == 4096
    parts = body["contents"][0]["parts"]
    assert parts[0]["text"] == "SYNTHETIC_CAPTURE_SECRET"
    if image is None:
        assert len(parts) == 1
    else:
        assert len(parts) == 2
        inline = parts[1]["inlineData"]
        assert inline["mime_type"] == image.mime_type
        assert b64decode(inline["data"], altchars=b"-_", validate=True) == image.data
    assert not body.get("tools")
    for secret in ("SYNTHETIC_API_SECRET", "SYNTHETIC_CAPTURE_SECRET", "SYNTHETIC_PROVIDER_SECRET"):
        assert secret not in caplog.text
