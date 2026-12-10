"""Bounded Gemini process lifecycle; no blocking SDK work on the API event loop."""

import asyncio
import json
import os
from pathlib import Path
import sys
from threading import BoundedSemaphore
from typing import Any, Protocol

from ..config import Settings
from .errors import AIError, ERRORS
from .worker_input import IMAGE_MIME_TYPES, MAX_INLINE_IMAGE_BYTES, MAX_WORKER_HEADER_BYTES, ImagePart

# Single-instance MVP: retained until the OS process has actually exited/reaped.
# Never queue unbounded initialization jobs after client cancellation.
_WORKER_SLOTS = BoundedSemaphore(2)
_JOBS: set[asyncio.Task] = set()


class StructuredProvider(Protocol):
    async def generate_json(
        self, *, system_instruction: str, content: str, schema: dict[str, Any],
        image: ImagePart | None = None,
    ) -> str: ...


class GeminiProvider:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.generation_attempts = 0
        self.last_usage = None
        self.last_upstream_status = None

    async def generate_json(
        self, *, system_instruction: str, content: str, schema: dict[str, Any],
        image: ImagePart | None = None,
    ) -> str:
        key = self.settings.gemini_api_key.get_secret_value().strip()
        if not key:
            raise AIError("ai_not_configured")
        if not _WORKER_SLOTS.acquire(blocking=False):
            raise AIError("ai_unavailable")
        process = None
        aborted = False

        def kill():
            if process is not None and process.returncode is None:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass

        async def run():
            nonlocal process
            try:
                # No shell, no credentials in argv or inherited AI environment.
                process = await asyncio.create_subprocess_exec(
                    sys.executable, "-m", "app.ai.worker",
                    cwd=Path(__file__).resolve().parents[2],
                    env={"PATH": os.defpath, "PYTHONUTF8": "1",
                         **({"SYSTEMROOT": os.environ["SYSTEMROOT"]} if "SYSTEMROOT" in os.environ else {})},
                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL, limit=262144,
                )
                if aborted:
                    kill()
                    return None
                payload = {
                    "settings": {
                        "gemini_api_key": key, "ai_model": self.settings.ai_model,
                        "ai_timeout_seconds": self.settings.ai_timeout_seconds,
                        "ai_max_output_tokens": self.settings.ai_max_output_tokens,
                    },
                    "system_instruction": system_instruction, "content": content, "schema": schema,
                }
                if image is not None:
                    if image.mime_type not in IMAGE_MIME_TYPES or not 0 < len(image.data) <= MAX_INLINE_IMAGE_BYTES:
                        raise AIError("ai_unavailable")
                    payload["image"] = {"mime_type": image.mime_type, "size": len(image.data)}
                header = json.dumps(payload).encode() + b"\n"
                if len(header) > MAX_WORKER_HEADER_BYTES:
                    raise AIError("ai_unavailable")
                process.stdin.write(header)
                await process.stdin.drain()
                if image is not None:
                    # Bounded writes keep the pipe buffer small and yield for cancellation.
                    for offset in range(0, len(image.data), 65536):
                        process.stdin.write(image.data[offset:offset + 65536])
                        await process.stdin.drain()
                process.stdin.close()
                # One start marker and one final result only. Bound IPC output.
                message = json.loads(await process.stdout.readline())
                if message.get("event") == "generation_started":
                    self.generation_attempts += 1
                    message = json.loads(await process.stdout.readline())
                await process.wait()
                if process.returncode != 0:
                    raise AIError("ai_unavailable")
                if "code" in message:
                    status = message.get("upstream_status")
                    self.last_upstream_status = status if type(status) is int and 100 <= status <= 599 else None
                    raise AIError(message["code"] if message["code"] in ERRORS else "ai_unavailable")
                raw = message.get("result")
                if not isinstance(raw, str) or len(raw) > 32768:
                    raise AIError("ai_invalid_output")
                self.last_usage = message.get("usage")
                return raw
            finally:
                kill()
                if process is not None:
                    await process.wait()

        job = asyncio.create_task(run())
        _JOBS.add(job)

        def finished(task):
            _JOBS.discard(task)
            _WORKER_SLOTS.release()
            if not task.cancelled():
                task.exception()  # Consume failures after the caller has left; never log contents.

        job.add_done_callback(finished)
        try:
            async with asyncio.timeout(self.settings.ai_timeout_seconds):
                return await asyncio.shield(job)
        except TimeoutError:
            aborted = True
            kill()
            raise AIError("ai_timeout") from None
        except asyncio.CancelledError:
            aborted = True
            kill()
            raise
        except AIError:
            raise
        except Exception:
            raise AIError("ai_unavailable") from None
