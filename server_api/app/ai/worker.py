"""SDK lifecycle confined to a disposable local process; never import settings here."""

import asyncio
import json
from typing import Any

import httpx2
from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from .errors import AIError
from .worker_input import ImagePart, read_worker_input


class SDKWorker:
    def __init__(self, settings, client_factory=genai.Client, on_attempt=lambda: None):
        self.on_attempt = on_attempt
        self.usage = None
        self.upstream_status = None
        self.settings = settings
        self.client_factory = client_factory

    async def generate_json(
        self, *, system_instruction: str, content: str, schema: dict[str, Any],
        image: ImagePart | None = None,
    ) -> str:
        key = self.settings.gemini_api_key.get_secret_value().strip()
        if not key:
            raise AIError("ai_not_configured")
        try:
            contents = content if image is None else [
                types.Part.from_text(text=content),
                types.Part.from_bytes(data=image.data, mime_type=image.mime_type),
            ]
            with self.client_factory(
                api_key=key,
                vertexai=False,
                http_options=types.HttpOptions(
                    api_version="v1",
                    timeout=max(1, int(self.settings.ai_timeout_seconds * 1000)),
                    retry_options=types.HttpRetryOptions(attempts=1),
                ),
            ) as client:
                async with client.aio as async_client:
                    self.on_attempt()
                    response = await async_client.models.generate_content(
                        model=self.settings.ai_model,
                        contents=contents,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            response_json_schema=schema,
                            max_output_tokens=self.settings.ai_max_output_tokens,
                            candidate_count=1,
                            tools=[],
                            automatic_function_calling=types.AutomaticFunctionCallingConfig(
                                disable=True
                            ),
                        ),
                    )

            if response.prompt_feedback and response.prompt_feedback.block_reason:
                raise AIError("ai_refused")
            if not response.candidates or len(response.candidates) != 1:
                raise AIError("ai_refused")
            candidate = response.candidates[0]
            if candidate.finish_reason != types.FinishReason.STOP:
                raise AIError("ai_refused")
            if not candidate.content or not candidate.content.parts:
                raise AIError("ai_refused")
            # Avoid response.text: it can warn with non-text provider content.
            parts = candidate.content.parts
            if any(part.function_call or part.function_response for part in parts):
                raise AIError("ai_invalid_output")
            result = "".join(part.text or "" for part in parts if not part.thought)
            if not result.strip():
                raise AIError("ai_refused")
            if len(result) > 32768:
                raise AIError("ai_invalid_output")
            if response.usage_metadata:
                self.usage = {name: getattr(response.usage_metadata, name, None) for name in (
                    "prompt_token_count", "candidates_token_count", "total_token_count"
                )}
            return result
        except AIError:
            raise
        except (TimeoutError, httpx2.TimeoutException):
            raise AIError("ai_timeout") from None
        except (ValidationError, json.JSONDecodeError):
            raise AIError("ai_invalid_output") from None
        except errors.APIError as exc:
            self.upstream_status = exc.code
            if exc.code in (408, 504):
                code = "ai_timeout"
            elif exc.code == 429:
                code = "ai_upstream_quota"
            else:
                code = "ai_unavailable"
            raise AIError(code) from None
        except Exception:
            # Includes transport, credential/model configuration and SDK errors.
            # Never log or return SDK messages, which may contain request data.
            raise AIError("ai_unavailable") from None


def main() -> None:
    import sys
    from types import SimpleNamespace
    from pydantic import SecretStr

    # Credentials travel only over stdin, never command arguments, logs or files.
    def emit(value):
        print(json.dumps(value), flush=True)

    worker = None
    try:
        data, image = read_worker_input(sys.stdin.buffer)
        config = SimpleNamespace(**data.pop("settings"))
        config.gemini_api_key = SecretStr(config.gemini_api_key)
        worker = SDKWorker(config, on_attempt=lambda: emit({"event": "generation_started"}))
        result = asyncio.run(worker.generate_json(**data, image=image))
        emit({"result": result, "usage": worker.usage})
    except AIError as exc:
        emit({"code": exc.code, "upstream_status": worker.upstream_status if worker else None})
    except Exception:
        emit({"code": "ai_unavailable"})


if __name__ == "__main__":
    main()
