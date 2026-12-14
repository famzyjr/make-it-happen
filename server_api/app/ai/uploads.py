"""Bound multipart reads before decoding or contacting the provider."""

import asyncio
from collections.abc import AsyncGenerator
from threading import BoundedSemaphore

from fastapi import HTTPException, Request
from pydantic import TypeAdapter, ValidationError
from python_multipart.multipart import parse_options_header
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import FormData, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.requests import ClientDisconnect

from .capture_limits import MAX_UPLOAD_BYTES
from .errors import AIError
from .images import normalize_image
from .pdf import extract_pdf
from .schemas import CaptureTimezone
from .worker_input import ImagePart

# Allow ordinary multipart headers and a timezone without admitting large fields.
MAX_MULTIPART_BYTES = MAX_UPLOAD_BYTES + 16_384
PARSE_CHUNK_BYTES = 65_536
MULTIPART_TIMEOUT_SECONDS = 90
TIMEZONE_ADAPTER = TypeAdapter(CaptureTimezone)
# Bound aggregate spool/decode work separately from the Gemini worker slots.
_UPLOAD_SLOTS = BoundedSemaphore(2)
_DECODES: set[asyncio.Task[ImagePart]] = set()


async def bounded_body(request: Request) -> AsyncGenerator[bytes, None]:
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_MULTIPART_BYTES:
            raise AIError("capture_file_too_large")
        for offset in range(0, len(chunk), PARSE_CHUNK_BYTES):
            yield chunk[offset:offset + PARSE_CHUNK_BYTES]


class CaptureMultipartParser(MultiPartParser):
    def __init__(self, request: Request):
        super().__init__(request.headers, bounded_body(request), max_files=1, max_fields=1, max_part_size=1024)
        self.complete = False
        self.file_bytes = 0

    def on_part_data(self, data: bytes, start: int, end: int) -> None:
        # Starlette's max_part_size only applies to non-file form fields.
        if self._current_part.file is not None:
            self.file_bytes += end - start
            if self.file_bytes > MAX_UPLOAD_BYTES:
                raise AIError("capture_file_too_large")
        super().on_part_data(data, start, end)

    def on_end(self) -> None:
        # python-multipart's finalize does not enforce a closing boundary.
        self.complete = True

    async def parse(self) -> FormData:
        form = await super().parse()
        if not self.complete:
            # An unfinished file part is absent from FormData. Close all spools
            # using the same list Starlette uses when parsing raises.
            for file in self._files_to_close_on_error:
                file.close()
            raise MultiPartException("Missing closing multipart boundary")
        return form


async def read_pdf_upload(request: Request, data: bytes) -> str:
    async def wait_for_disconnect() -> None:
        while (await request.receive())["type"] != "http.disconnect":
            pass

    parser = asyncio.create_task(extract_pdf(data))
    disconnect = asyncio.create_task(wait_for_disconnect())
    try:
        await asyncio.wait((parser, disconnect), return_when=asyncio.FIRST_COMPLETED)
        if disconnect.done():
            disconnect.result()
            raise HTTPException(status_code=499, detail="Client disconnected")
        return parser.result()
    finally:
        parser.cancel()
        disconnect.cancel()
        await asyncio.gather(parser, disconnect, return_exceptions=True)


async def read_capture_upload(request: Request) -> tuple[ImagePart | str, str]:
    if not _UPLOAD_SLOTS.acquire(blocking=False):
        raise AIError("ai_unavailable")
    decode = None
    try:
        content_type, params = parse_options_header(request.headers.get("content-type", ""))
        if content_type != b"multipart/form-data" or not 0 < len(params.get(b"boundary", b"")) <= 70:
            raise AIError("capture_invalid_multipart")

        parser = CaptureMultipartParser(request)
        try:
            # Bound slot occupancy even when a client keeps sending partial chunks.
            async with asyncio.timeout(MULTIPART_TIMEOUT_SECONDS):
                form = await parser.parse()
        except (MultiPartException, ClientDisconnect, TimeoutError):
            raise AIError("capture_invalid_multipart") from None
        try:
            upload = form.get("file")
            timezone_value = form.get("timezone")
            if (
                len(form) != 2
                or not isinstance(upload, UploadFile)
                or not isinstance(timezone_value, str)
            ):
                raise AIError("capture_invalid_multipart")
            try:
                timezone = TIMEZONE_ADAPTER.validate_python(timezone_value)
            except ValidationError:
                raise AIError("capture_invalid_timezone") from None
            data = await upload.read(MAX_UPLOAD_BYTES + 1)
        finally:
            await form.close()

        if data.startswith(b"%PDF"):
            return await read_pdf_upload(request, data), timezone

        decode = asyncio.create_task(run_in_threadpool(normalize_image, data))
        _DECODES.add(decode)
        decode.add_done_callback(finish_decode)
        return await asyncio.shield(decode), timezone
    finally:
        if decode is None:
            _UPLOAD_SLOTS.release()


def finish_decode(task: asyncio.Task[ImagePart]) -> None:
    # A cancelled caller cannot interrupt Pillow. Keep capacity charged until it
    # returns and consume any exception if the caller has already gone.
    _DECODES.discard(task)
    _UPLOAD_SLOTS.release()
    if not task.cancelled():
        task.exception()
