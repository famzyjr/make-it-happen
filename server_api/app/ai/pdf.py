"""Supervise the PDF worker and validate its bounded response."""

import asyncio
from contextlib import suppress
import json
from pathlib import Path
import signal
import sys
from threading import BoundedSemaphore

from .capture_limits import MAX_SOURCE_CHARACTERS
from .errors import AIError, PDF_ERRORS

PDF_TIMEOUT_SECONDS = 10
# JSON can use two six-byte escapes per Unicode character.
MAX_PDF_REPLY_BYTES = MAX_SOURCE_CHARACTERS * 12 + 128
_PDF_SLOTS = BoundedSemaphore(2)
_PDF_JOBS: set[asyncio.Task[str]] = set()


async def extract_pdf(data: bytes) -> str:
    if sys.platform != "linux" or not _PDF_SLOTS.acquire(blocking=False):
        raise AIError("capture_pdf_unavailable")

    process = None
    aborted = False

    def kill() -> None:
        if process is not None and process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()

    async def run() -> str:
        nonlocal process
        try:
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-B", "-s", "-X", "utf8", "-m", "app.ai.pdf_worker",
                cwd=Path(__file__).resolve().parents[2],
                env={},
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
                close_fds=True,
                limit=MAX_PDF_REPLY_BYTES,
            )
            if aborted:
                raise AIError("capture_pdf_unavailable")

            with suppress(BrokenPipeError, ConnectionResetError):
                for offset in range(0, len(data), 65_536):
                    process.stdin.write(data[offset:offset + 65_536])
                    await process.stdin.drain()
            process.stdin.close()

            try:
                await process.stdout.readexactly(MAX_PDF_REPLY_BYTES + 1)
                raise AIError("capture_pdf_unavailable")
            except asyncio.IncompleteReadError as reply:
                output = reply.partial

            status = await process.wait()
            if status in (-signal.SIGXCPU, -signal.SIGKILL):
                raise AIError("capture_pdf_resource_limit")
            if status != 0 or not output:
                raise AIError("capture_pdf_unavailable")

            message = json.loads(output)
            if isinstance(message, dict) and len(message) == 1:
                code = message.get("code")
                if isinstance(code, str) and code in PDF_ERRORS:
                    raise AIError(code)
                source = message.get("text")
                if isinstance(source, str) and 0 < len(source) <= MAX_SOURCE_CHARACTERS and source.strip():
                    # Reject Unicode that cannot pass through the text service's transport.
                    source.encode("utf-8")
                    return source
            raise AIError("capture_pdf_unavailable")
        except (OSError, ValueError, RuntimeError):
            raise AIError("capture_pdf_unavailable") from None
        finally:
            if process is not None:
                kill()
                process.stdin.close()
                # A killed worker may have left the stdout transport paused on a full buffer.
                await process.stdout.read()
                await process.wait()

    job = asyncio.create_task(run())
    _PDF_JOBS.add(job)

    def release(task: asyncio.Task[str]) -> None:
        _PDF_JOBS.discard(task)
        _PDF_SLOTS.release()
        if not task.cancelled():
            task.exception()

    job.add_done_callback(release)
    try:
        async with asyncio.timeout(PDF_TIMEOUT_SECONDS):
            return await asyncio.shield(job)
    except TimeoutError:
        aborted = True
        kill()
        raise AIError("capture_pdf_timeout") from None
    except asyncio.CancelledError:
        aborted = True
        kill()
        raise
