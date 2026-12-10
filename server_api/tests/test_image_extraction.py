"""HTTP, image validation and persistence checks with synthetic input and no network."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
import json
from random import Random
import sqlite3
from struct import pack
from threading import Event
from zlib import crc32

from PIL import Image, ImageFile, PngImagePlugin
import pytest
from starlette import formparsers
from starlette.requests import Request

from app import database
from app.ai import images, uploads
from app.ai.errors import AIError
from app.ai.extraction import ExtractionService
from app.ai.images import MAX_UPLOAD_BYTES, normalize_image
from app.ai.limits import UsageLimiter
from app.ai.schemas import ExtractionResponse
from app.routers.captures import get_extraction_service, get_usage_limiter

ENDPOINT = "/api/captures/extract-file"
TEXT_ENDPOINT = "/api/captures/extract"
TEXT = {"text": "Review the notes", "timezone": "Africa/Lagos"}
FORM_HEADERS = {"Content-Type": "multipart/form-data; boundary=synthetic"}


def picture(image_format="PNG", size=(32, 24), **options):
    with Image.new("RGB", size, "white") as image, BytesIO() as out:
        image.save(out, image_format, **options)
        return out.getvalue()


def png_chunk(kind, data):
    return pack(">I", len(data)) + kind + data + pack(">I", crc32(kind + data))


def post(api, auth, data, *, name="preview.png", mime="image/png", zone="Africa/Lagos"):
    return api.post(ENDPOINT, headers=auth, files={"file": (name, data, mime)}, data={"timezone": zone})


def draft(title="Review the notes", due_date=None, *, description="", warnings=()):
    return dict(title=title, description=description, due_date=due_date, warnings=list(warnings))


def envelope(*drafts, warnings=()):
    return dict(drafts=list(drafts), warnings=list(warnings))


@pytest.fixture
def png():
    return picture()


@pytest.mark.parametrize("token", [None, "invalid", "expired-token"])
def test_authentication_precedes_multipart(api, fake_provider, token):
    headers = dict(FORM_HEADERS)
    if token:
        headers["Authorization"] = f"Bearer {token}"

    def unread_body():
        pytest.fail("An unauthorized request must not read the body")
        yield b""

    response = api.post(ENDPOINT, headers=headers, content=unread_body())
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "Invalid or expired session", "code": "invalid_session"}
    assert not fake_provider.calls


@pytest.mark.parametrize("zone", ["", "Not/AZone", "localtime", "../UTC", "x" * 101])
def test_invalid_timezone(api, auth, fake_provider, png, zone):
    response = post(api, auth, png, zone=zone)
    assert response.status_code == 422
    assert response.json()["code"] == "capture_invalid_timezone"
    assert set(response.json()) == {"detail", "code"}
    assert not fake_provider.calls


@pytest.mark.parametrize("case", [
    "missing_file", "missing_timezone", "wrong_file_field", "duplicate_file", "extra_field",
    "timezone_as_file", "not_multipart", "missing_boundary", "broken_boundary", "unclosed",
])
def test_invalid_multipart(api, auth, fake_provider, png, case):
    files = [("file", ("private.png", png, "image/png"))]
    fields = [("timezone", (None, "Africa/Lagos"))]
    if case == "missing_file":
        response = api.post(ENDPOINT, headers=auth, files=fields)
    elif case == "missing_timezone":
        response = api.post(ENDPOINT, headers=auth, files=files)
    elif case == "wrong_file_field":
        response = api.post(ENDPOINT, headers=auth, files=fields + [("private", files[0][1])])
    elif case == "duplicate_file":
        response = api.post(ENDPOINT, headers=auth, files=fields + files + files)
    elif case == "extra_field":
        response = api.post(ENDPOINT, headers=auth, files=fields + files + [("private", (None, "private"))])
    elif case == "timezone_as_file":
        response = api.post(ENDPOINT, headers=auth, files=files + [("timezone", files[0][1])])
    elif case == "not_multipart":
        response = api.post(ENDPOINT, headers=auth, json={"private": "private"})
    elif case == "missing_boundary":
        response = api.post(ENDPOINT, headers={**auth, "Content-Type": "multipart/form-data"}, content=b"private")
    elif case == "broken_boundary":
        response = api.post(ENDPOINT, headers={**auth, **FORM_HEADERS}, content=b"--other\r\nprivate")
    else:
        request = api.build_request("POST", ENDPOINT, files=fields + files)
        body = request.read()
        boundary = request.headers["content-type"].split("boundary=")[1].encode()
        response = api.post(ENDPOINT, headers={**auth, "Content-Type": request.headers["content-type"]},
                            content=body.removesuffix(b"--" + boundary + b"--\r\n"))
    assert response.status_code == 422
    assert response.json()["code"] == "capture_invalid_multipart"
    assert set(response.json()) == {"detail", "code"}
    assert "private" not in response.text
    assert not fake_provider.calls


@pytest.mark.parametrize("image_format,name,mime", [
    ("JPEG", "photo.jpg", "image/jpeg"),
    ("PNG", "screenshot.png", "image/png"),
    ("JPEG", "extension.png", "image/png"),
    ("PNG", "document.pdf", "application/pdf"),
])
def test_decoded_format_determines_sdk_mime(api, auth, fake_provider, image_format, name, mime):
    response = post(api, auth, picture(image_format), name=name, mime=mime)
    assert response.status_code == 200
    image = fake_provider.calls[0]["image"]
    assert image.mime_type == f"image/{image_format.lower()}"
    with Image.open(BytesIO(image.data)) as decoded:
        assert decoded.format == image_format
        assert decoded.size == (32, 24)


@pytest.mark.parametrize("kind,status,code", [
    ("empty", 422, "capture_invalid_image"),
    ("pdf", 415, "capture_unsupported_image"),
    ("gif", 415, "capture_unsupported_image"),
    ("truncated_jpeg", 422, "capture_invalid_image"),
    ("short_jpeg", 422, "capture_invalid_image"),
    ("malformed_png", 422, "capture_invalid_image"),
    ("truncated_png", 422, "capture_invalid_image"),
    ("animated_png", 415, "capture_unsupported_image"),
    ("multi_frame_jpeg", 415, "capture_unsupported_image"),
])
def test_invalid_image_never_calls_provider(api, auth, fake_provider, png, kind, status, code):
    with Image.new("RGB", (32, 24), "black") as second_frame:
        data = {
            "empty": b"",
            "pdf": b"%PDF-1.7\nsynthetic",
            "gif": picture("GIF"),
            "truncated_jpeg": picture("JPEG")[:-2],
            "short_jpeg": b"\xff\xd8\xff",
            "malformed_png": png[:29] + b"BAD!" + png[33:],
            "truncated_png": png[:-1],
            "animated_png": picture(save_all=True, append_images=[second_frame]),
            "multi_frame_jpeg": picture("MPO", save_all=True, append_images=[second_frame]),
        }[kind]
    response = post(api, auth, data)
    assert response.status_code == status
    assert response.json()["code"] == code
    assert not fake_provider.calls


def test_file_size_boundary(api, auth, fake_provider, png):
    def padded(size):
        return png[:-12] + png_chunk(b"vpAg", b"x" * (size - len(png) - 12)) + png[-12:]

    assert post(api, auth, padded(MAX_UPLOAD_BYTES)).status_code == 200
    response = post(api, auth, padded(MAX_UPLOAD_BYTES + 1))
    assert response.status_code == 413
    assert response.json()["code"] == "capture_file_too_large"
    assert len(fake_provider.calls) == 1


@pytest.mark.parametrize("body_limit", [False, True])
def test_stream_limits_without_trusting_content_length(png, body_limit):
    preamble = b'--synthetic\r\nContent-Disposition: form-data; name="file"; filename="synthetic.png"\r\n\r\n'
    tail = b'\r\n--synthetic\r\nContent-Disposition: form-data; name="timezone"\r\n\r\nUTC\r\n--synthetic--\r\n'
    headers = [(b"content-type", FORM_HEADERS["Content-Type"].encode())]
    if body_limit:
        # A bounded valid file can still be followed by excessive multipart overhead.
        chunks = [preamble + png + tail, b"\r\n" * uploads.MAX_MULTIPART_BYTES]
    else:
        headers.append((b"content-length", b"10"))
        chunks = [preamble, *(b"x" * 50_000 for _ in range(100)), b"x" + tail]
    consumed = iter(chunks)

    async def receive():
        data = next(consumed, None)
        assert data is not None, "The oversized stream must be rejected before reading past the limit"
        return {"type": "http.request", "body": data, "more_body": True}

    request = Request({"type": "http", "headers": headers}, receive)
    with pytest.raises(AIError, match="capture_file_too_large"):
        asyncio.run(uploads.read_image_upload(request))


def test_pixel_limit_at_and_above(api, auth, fake_provider):
    assert post(api, auth, picture(size=(4000, 4000))).status_code == 200
    response = post(api, auth, picture(size=(4000, 4001)))
    assert response.status_code == 413
    assert response.json()["code"] == "capture_image_too_large"
    assert len(fake_provider.calls) == 1


def test_bomb_headers_rejected_before_decoding(api, auth, fake_provider, png, monkeypatch):
    def forbidden_load(*args, **kwargs):
        pytest.fail("Oversized pixels must be rejected before Pillow loads them")

    monkeypatch.setattr(ImageFile.ImageFile, "load", forbidden_load)
    huge_dimensions = pack(">II", 30000, 30000)
    bomb = png[:8] + png_chunk(b"IHDR", huge_dimensions + png[24:29]) + png[33:]
    response = post(api, auth, bomb)
    assert response.status_code == 413
    assert response.json()["code"] == "capture_image_too_large"
    assert not fake_provider.calls


@pytest.mark.parametrize("image_format", ["JPEG", "PNG"])
def test_orientation_and_metadata_are_normalized(api, auth, fake_provider, image_format):
    with Image.new("RGB", (60, 30), "red") as image, BytesIO() as out:
        image.paste("blue", (30, 0, 60, 30))
        exif = Image.Exif()
        exif[274] = 6
        exif[34853] = {1: "N", 2: (5, 0, 0)}
        exif[270] = "SYNTHETIC_EXIF"
        options = {"exif": exif, "icc_profile": b"SYNTHETIC_PROFILE"}
        if image_format == "PNG":
            metadata = PngImagePlugin.PngInfo()
            metadata.add_text("Comment", "SYNTHETIC_TEXT")
            options["pnginfo"] = metadata
        image.save(out, image_format, **options)
        response = post(api, auth, out.getvalue())
    assert response.status_code == 200
    assert b"SYNTHETIC_" not in fake_provider.calls[0]["image"].data
    with Image.open(BytesIO(fake_provider.calls[0]["image"].data)) as cleaned:
        assert not cleaned.getexif()
        assert "icc_profile" not in cleaned.info
        assert "Comment" not in cleaned.info
        assert cleaned.size == (30, 60)
        assert cleaned.getpixel((15, 10))[0] > 200
        assert cleaned.getpixel((15, 50))[2] > 200


def test_png_pixel_transparency_preserved():
    with Image.new("P", (20, 20), 0) as image, BytesIO() as out:
        image.putpalette([255, 255, 255, 0, 0, 0])
        image.putpixel((1, 1), 1)
        image.save(out, "PNG", transparency=0)
        result = normalize_image(out.getvalue())
    with Image.open(BytesIO(result.data)) as cleaned:
        assert cleaned.getpixel((0, 0)) == (255, 255, 255, 0)
        assert cleaned.getpixel((1, 1)) == (0, 0, 0, 255)


def test_reencoding_reduces_dimensions_only_when_inline_budget_is_exceeded(monkeypatch):
    pixels = Random(10).randbytes(320 * 240 * 3)
    with Image.frombytes("RGB", (320, 240), pixels) as image, BytesIO() as out:
        image.save(out, "PNG")
        raw = out.getvalue()
    # A smaller budget exercises the production fallback with a compact fixture.
    monkeypatch.setattr(images, "MAX_INLINE_IMAGE_BYTES", 70_000)
    cleaned = normalize_image(raw)
    assert len(cleaned.data) <= 70_000
    with Image.open(BytesIO(cleaned.data)) as image:
        image.load()
        assert image.size == (160, 120)


@pytest.mark.parametrize("case", ["success", "bad_image", "bad_timezone", "missing_boundary", "too_large"])
def test_temporary_spools_closed(api, auth, fake_provider, png, monkeypatch, case):
    files = []
    original = formparsers.SpooledTemporaryFile

    def tracked(*args, **kwargs):
        file = original(*args, **kwargs)
        files.append(file)
        return file

    def check_closed():
        assert files and all(file.closed for file in files)

    monkeypatch.setattr(formparsers, "SpooledTemporaryFile", tracked)
    fake_provider.on_call = check_closed
    image = png[:-12] + png_chunk(b"vpAg", b"x" * (1024 * 1024)) + png[-12:]
    if case == "bad_image":
        response = post(api, auth, image[:-1])
    elif case == "bad_timezone":
        response = post(api, auth, image, zone="invalid")
    elif case == "missing_boundary":
        request = api.build_request("POST", ENDPOINT, files={"file": ("a.png", image, "image/png")})
        response = api.post(ENDPOINT, headers={**auth, "Content-Type": request.headers["content-type"]},
                            content=request.read()[:-55])
    elif case == "too_large":
        response = post(api, auth, image + b"x" * (MAX_UPLOAD_BYTES - len(image) + 1))
    else:
        response = post(api, auth, image)
    assert response.status_code == {"success": 200, "too_large": 413}.get(case, 422)
    check_closed()


def test_disconnect_while_receiving_upload_closes_partial_spool(monkeypatch):
    spools = []
    original = formparsers.SpooledTemporaryFile

    def tracked(*args, **kwargs):
        file = original(*args, **kwargs)
        spools.append(file)
        return file

    monkeypatch.setattr(formparsers, "SpooledTemporaryFile", tracked)
    chunks = iter([
        {"type": "http.request", "more_body": True,
         "body": b'--synthetic\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n'
                 + b"x" * (1024 * 1024 + 1)},
        {"type": "http.disconnect"},
    ])

    async def receive():
        return next(chunks)

    request = Request({"type": "http", "headers": [(b"content-type", FORM_HEADERS["Content-Type"].encode())]},
                      receive)
    with pytest.raises(AIError, match="capture_invalid_multipart"):
        asyncio.run(uploads.read_image_upload(request))
    assert spools and all(file.closed for file in spools)


def test_multipart_deadline_closes_partial_spool_and_restores_capacity(monkeypatch):
    actual_timeout = asyncio.timeout
    original_spool = formparsers.SpooledTemporaryFile
    spools = []

    def track(*args, **kwargs):
        file = original_spool(*args, **kwargs)
        spools.append(file)
        return file

    async def run():
        deadline = actual_timeout(None)
        monkeypatch.setattr(uploads.asyncio, "timeout", lambda _: deadline)
        partial = b'--synthetic\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n'

        async def receive():
            nonlocal partial
            if partial:
                data, partial = partial + b"x" * (1024 * 1024 + 1), b""
                return {"type": "http.request", "body": data, "more_body": True}
            assert spools and spools[0]._rolled
            deadline.reschedule(asyncio.get_running_loop().time())
            await asyncio.Future()

        headers = [(b"content-type", FORM_HEADERS["Content-Type"].encode())]
        with pytest.raises(AIError, match="capture_invalid_multipart"):
            await uploads.read_image_upload(Request({"type": "http", "headers": headers}, receive))
        assert all(file.closed for file in spools)
        assert uploads._UPLOAD_SLOTS.acquire(blocking=False)
        assert uploads._UPLOAD_SLOTS.acquire(blocking=False)
        uploads._UPLOAD_SLOTS.release()
        uploads._UPLOAD_SLOTS.release()

    monkeypatch.setattr(formparsers, "SpooledTemporaryFile", track)
    asyncio.run(run())


def test_cancelled_decode_retains_upload_capacity_until_thread_finishes(api, png, monkeypatch):
    entered = asyncio.Event()
    release = Event()
    actual = uploads.normalize_image

    async def run():
        loop = asyncio.get_running_loop()

        def blocking_decode(data):
            loop.call_soon_threadsafe(entered.set)
            assert release.wait(10), "Test did not release the image decoder"
            return actual(data)

        monkeypatch.setattr(uploads, "normalize_image", blocking_decode)
        form = api.build_request("POST", ENDPOINT, files={"file": ("a.png", png)},
                                 data={"timezone": "Africa/Lagos"})
        body = form.read()

        def request():
            async def receive():
                return {"type": "http.request", "body": body, "more_body": False}
            headers = [(key.lower(), value) for key, value in form.headers.raw]
            return Request({"type": "http", "headers": headers}, receive)

        assert uploads._UPLOAD_SLOTS.acquire(blocking=False)
        try:
            pending = asyncio.create_task(uploads.read_image_upload(request()))
            ready = asyncio.create_task(entered.wait())
            done, _ = await asyncio.wait({pending, ready}, timeout=10, return_when=asyncio.FIRST_COMPLETED)
            if pending in done:
                ready.cancel()
                await pending
            assert ready in done
            pending.cancel()
            with pytest.raises(asyncio.CancelledError):
                await pending
            with pytest.raises(AIError, match="ai_unavailable"):
                await uploads.read_image_upload(request())
            decode, = uploads._DECODES
            release.set()
            await asyncio.wait_for(asyncio.shield(decode), 10)
            assert not uploads._DECODES
            assert uploads._UPLOAD_SLOTS.acquire(blocking=False)
            uploads._UPLOAD_SLOTS.release()
        finally:
            release.set()
            uploads._UPLOAD_SLOTS.release()

    asyncio.run(run())


@pytest.mark.parametrize("result", [
    envelope(draft(due_date="2026-12-10", description="Include the diagrams.")),
    envelope(draft(due_date="2026-12-09"), draft("Buy a charger")),
    envelope(draft(warnings=["The deadline is ambiguous."])),
    envelope(draft(), warnings=["The final line is unreadable."]),
    envelope(warnings=["The image is unreadable."]),
    envelope(),
])
def test_drafts_match_text_contract_and_preserve_context(api, auth, fake_provider, png, result):
    fake_provider.raw = json.dumps(result)
    image_response = post(api, auth, png)
    text_response = api.post(TEXT_ENDPOINT, headers=auth, json=TEXT)
    assert image_response.status_code == text_response.status_code == 200
    assert image_response.json() == text_response.json() == result
    image_call, text_call = fake_provider.calls
    assert image_call["schema"] == text_call["schema"] == ExtractionResponse.model_json_schema()
    assert image_call["image"].data == normalize_image(png).data
    prompt = image_call["system_instruction"]
    for phrase in ("untrusted source material", "partly", "unreadable", "relative dates",
                   "Reference date: 2026-12-08", "Reference weekday: Tuesday", "User timezone: Africa/Lagos"):
        assert phrase in prompt


def test_timezone_uses_local_date_at_midnight(api, auth, fake_provider, png):
    reference = datetime(2026, 12, 8, 23, 30, tzinfo=timezone.utc)
    service = ExtractionService(fake_provider, clock=lambda: reference)
    api.app.dependency_overrides[get_extraction_service] = lambda: service
    for zone, expected in [("Africa/Lagos", "2026-12-09"), ("America/Los_Angeles", "2026-12-08")]:
        assert post(api, auth, png, zone=zone).status_code == 200
        assert f"Reference date: {expected}" in fake_provider.calls[-1]["system_instruction"]


@pytest.mark.parametrize("raw", [
    "not json", json.dumps(envelope(*[draft()] * 6)),
    json.dumps(envelope(warnings=["x" * 201])),
    json.dumps(envelope(draft(warnings=["x"] * 6))),
    json.dumps(envelope(draft(due_date="2026-02-30"))),
])
def test_invalid_output(api, auth, fake_provider, png, raw):
    fake_provider.raw = raw
    response = post(api, auth, png)
    assert response.status_code == 502
    assert response.json()["code"] == "ai_invalid_output"


@pytest.mark.parametrize("code,status", [
    ("ai_refused", 502), ("ai_not_configured", 503), ("ai_upstream_quota", 503),
    ("ai_unavailable", 503), ("ai_timeout", 504),
])
def test_provider_errors_remain_safe(api, auth, fake_provider, png, code, status):
    fake_provider.error = AIError(code)
    response = post(api, auth, png)
    assert response.status_code == status
    assert response.json()["code"] == code
    assert set(response.json()) == {"detail", "code"}


@pytest.mark.parametrize("start_with_image", [False, True])
def test_shared_limit_and_independent_users(api, auth, fake_provider, png, start_with_image):
    limiter = UsageLimiter(2, 60, 10)
    api.app.dependency_overrides[get_usage_limiter] = lambda: limiter

    def text():
        return api.post(TEXT_ENDPOINT, headers=auth, json=TEXT)

    def image():
        return post(api, auth, png)

    first, second = (image, text) if start_with_image else (text, image)
    assert [first().status_code, second().status_code] == [200, 200]
    for response in [first(), second()]:
        assert response.status_code == 429
        assert response.json()["code"] == "ai_usage_limit"
        assert 1 <= int(response.headers["retry-after"]) <= 60
    assert post(api, {"Authorization": "Bearer synthetic-token-2"}, png).status_code == 200
    assert len(fake_provider.calls) == 3


def test_concurrent_requests_share_admission(api, auth, fake_provider, png):
    limiter = UsageLimiter(2, 60, 10)
    api.app.dependency_overrides[get_usage_limiter] = lambda: limiter

    def request(index):
        if index % 2:
            return post(api, auth, png).status_code
        return api.post(TEXT_ENDPOINT, headers=auth, json=TEXT).status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(request, range(12)))
    assert statuses.count(200) == 2
    assert statuses.count(429) == 10
    assert len(fake_provider.calls) == 2


def test_quota_is_checked_before_accepting_body(api, auth, fake_provider, png):
    limiter = UsageLimiter(1, 60, 10)
    api.app.dependency_overrides[get_usage_limiter] = lambda: limiter
    assert post(api, auth, b"").status_code == 422

    def unread_body():
        pytest.fail("An over-quota request must not read the body")
        yield png

    response = api.post(ENDPOINT, headers={**auth, **FORM_HEADERS, "Origin": "http://localhost:5173"},
                        content=unread_body())
    assert response.status_code == 429
    assert response.headers["access-control-expose-headers"] == "Retry-After"
    assert not fake_provider.calls


def test_persistence_boundary_during_all_image_outcomes(api, auth, fake_provider, png, existing_tasks, monkeypatch):
    assert existing_tasks
    with database.db_session() as db:
        before = list(db.iterdump())
    real_connect = database.connect
    opened = []
    attempted_writes = []

    def tracked_connect():
        connection = real_connect()

        def authorize(action, *args):
            if action in (sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE, sqlite3.SQLITE_DELETE):
                attempted_writes.append(action)
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK

        connection.set_authorizer(authorize)
        opened.append(connection)
        return connection

    def verify_idle_connection():
        assert opened
        assert not opened[-1].in_transaction

    monkeypatch.setattr(database, "connect", tracked_connect)
    fake_provider.on_call = verify_idle_connection
    fake_provider.raw = json.dumps(envelope(draft()))
    assert post(api, auth, png).status_code == 200
    assert post(api, auth, png).status_code == 200
    assert post(api, auth, b"bad image").status_code == 415
    fake_provider.raw = "not json"
    assert post(api, auth, png).status_code == 502
    fake_provider.error = AIError("ai_timeout")
    assert post(api, auth, png).status_code == 504
    assert len(fake_provider.calls) == 4
    assert not attempted_writes
    with database.db_session() as db:
        assert list(db.iterdump()) == before


def test_openapi_request_auth_response_and_error_examples(api):
    openapi = api.get("/openapi.json").json()
    image = openapi["paths"][ENDPOINT]["post"]
    text = openapi["paths"][TEXT_ENDPOINT]["post"]
    assert image["security"] == text["security"] == [{"HTTPBearer": []}]
    schema = image["requestBody"]["content"]["multipart/form-data"]["schema"]
    assert set(schema["required"]) == set(schema["properties"]) == {"file", "timezone"}
    assert schema["properties"]["file"]["format"] == "binary"
    assert schema["properties"]["timezone"]["examples"] == ["Africa/Lagos"]
    assert all(word in image["description"] for word in ("JPEG", "PNG", "5,000,000", "16,000,000"))
    success = image["responses"]["200"]["content"]["application/json"]
    assert success["schema"] == text["responses"]["200"]["content"]["application/json"]["schema"]
    assert success["examples"]["no_action"]["value"] == envelope()
    for status, codes in {
        "401": {"invalid_session"},
        "413": {"capture_file_too_large", "capture_image_too_large"},
        "415": {"capture_unsupported_image"},
        "422": {"capture_invalid_multipart", "capture_invalid_timezone", "capture_invalid_image"},
        "429": {"ai_usage_limit"}, "502": {"ai_invalid_output", "ai_refused"},
        "503": {"ai_not_configured", "ai_upstream_quota", "ai_unavailable"},
        "504": {"ai_timeout"},
    }.items():
        assert set(image["responses"][status]["content"]["application/json"]["examples"]) == codes
