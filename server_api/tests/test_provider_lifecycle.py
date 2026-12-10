"""Real subprocess/SDK lifecycle with synthetic input and no network in child."""
import asyncio
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
import time

import pytest
from PIL import Image
from pydantic import SecretStr

from app.ai.errors import AIError
from app.ai.provider import GeminiProvider, _JOBS
from app.ai.worker_input import ImagePart, MAX_INLINE_IMAGE_BYTES, MAX_WORKER_HEADER_BYTES, read_worker_input
from app.config import settings


@pytest.fixture
def child(monkeypatch, tmp_path):
    processes = []
    events = tmp_path / "events.jsonl"
    real_spawn = asyncio.create_subprocess_exec

    def install(phase="success", delay=0.25, handshake=False, record_image=False):
        # Exercise the production worker with actual SDK initialization/cleanup;
        # only generation is replaced. All sockets are forbidden in this child.
        script = f'''
import asyncio, json, socket, time
from hashlib import sha256
from pathlib import Path
from functools import partial
from google import genai
from google.genai import types
from app.ai import worker
phase = {phase!r}
delay = {delay!r}
events = Path({str(events)!r})
handshake = {handshake!r}
record_image = {record_image!r}
release = events.with_suffix(".release")
def record(value):
    with events.open("a") as f: f.write(json.dumps(value)+"\\n")
def forbidden(*args, **kwargs): raise AssertionError("Network forbidden")
socket.socket.connect = forbidden
socket.create_connection = forbidden
real_factory = genai.Client
def factory(**kwargs):
    record("init_started")
    if handshake:
        record("awaiting_heartbeat")
        deadline = time.monotonic() + 4
        while not release.exists():
            if time.monotonic() >= deadline:
                raise RuntimeError("Parent event loop did not acknowledge initialization")
            time.sleep(0.005)
        record("heartbeat_acknowledged")
    if phase in ("init_slow", "init_fail"): time.sleep(delay)
    if phase == "init_fail": raise RuntimeError("synthetic init failure")
    client = real_factory(**kwargs)
    record("init_done")
    old_close = client.close
    def close():
        record("sync_cleanup_started")
        if phase == "cleanup_slow": time.sleep(delay)
        old_close()
        record("sync_closed")
    client.close = close
    return client
async def generate(*args, **kwargs):
    if record_image:
        inline = kwargs["contents"][1].inline_data
        record(["image", inline.mime_type, len(inline.data), sha256(inline.data).hexdigest()])
        assert kwargs["contents"][0].text == "synthetic"
        assert kwargs["config"].response_json_schema == {{"type": "object"}}
        assert kwargs["config"].tools == []
        assert kwargs["config"].automatic_function_calling.disable
    record("generation_started")
    if phase in ("generation_slow", "generation_fail"): await asyncio.sleep(delay)
    if phase == "generation_fail": raise RuntimeError("synthetic generation failure")
    return types.GenerateContentResponse(candidates=[{{"finish_reason":"STOP","content":{{"parts":[{{"text":'{{"drafts":[],"warnings":[]}}'}}]}}}}])
old_aclose = genai.client.AsyncClient.aclose
async def aclose(self):
    record("async_cleanup_started")
    await old_aclose(self)
    record("async_closed")
genai.client.AsyncClient.aclose = aclose
genai.models.AsyncModels.generate_content = generate
worker.SDKWorker = partial(worker.SDKWorker, client_factory=factory)
worker.main()
'''
        async def spawn(*args, **kwargs):
            assert args == (sys.executable, "-m", "app.ai.worker")
            assert "gemini_api_key" not in str(args) + str(kwargs["env"])
            process = await real_spawn(sys.executable, "-c", script, **kwargs)
            processes.append(process)
            return process
        monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
        return processes, events
    return install


async def settle():
    # Reaping is asynchronous and keeps its capacity slot until actually finished.
    jobs = list(_JOBS)
    if jobs:
        await asyncio.wait_for(asyncio.gather(*jobs, return_exceptions=True), 3)
    await asyncio.sleep(0)
    assert not _JOBS


def adapter(timeout=5):
    return GeminiProvider(settings.model_copy(update={
        "gemini_api_key": SecretStr("synthetic-offline-key"), "ai_timeout_seconds": timeout,
    }))


async def generate(provider, **kwargs):
    return await provider.generate_json(
        system_instruction="trusted", content="synthetic", schema={"type": "object"}, **kwargs
    )


@pytest.mark.parametrize("phase", ["success", "init_slow", "generation_fail", "init_fail"])
def test_success_and_failure_cleanup(child, phase):
    processes, events = child(phase, 0.1, handshake=True)
    async def run():
        ticks = []
        async def heartbeat():
            while True:
                ticks.append(time.monotonic())
                if events.exists() and "awaiting_heartbeat" in events.read_text():
                    events.with_suffix(".release").touch()
                await asyncio.sleep(0.005)
        beat = asyncio.create_task(heartbeat())
        try:
            if phase.endswith("fail"):
                with pytest.raises(AIError, match="ai_unavailable"):
                    await generate(adapter())
            else:
                assert json.loads(await generate(adapter())) == {"drafts": [], "warnings": []}
            await settle()
        finally:
            beat.cancel()
            await asyncio.gather(beat, return_exceptions=True)
        print(f"heartbeat phase={phase} max_gap={max(b-a for a,b in zip(ticks,ticks[1:])):.6f}s ticks={len(ticks)}")
        assert len(ticks) > 5
        # Wall-clock gaps include OS descheduling and process startup. Instead,
        # require this loop to unblock the synchronous SDK constructor itself.
        # The child watchdog only bounds a broken test; it is not a latency SLA.
        assert "heartbeat_acknowledged" in events.read_text()
    asyncio.run(run())
    assert all(p.returncode is not None for p in processes)
    recorded = events.read_text()
    if phase != "init_fail":
        assert '"sync_closed"' in recorded and '"async_closed"' in recorded


@pytest.mark.parametrize("phase,marker", [
    ("init_slow", "init_started"), ("generation_slow", "generation_started"),
    ("cleanup_slow", "sync_cleanup_started"),
])
@pytest.mark.parametrize("cancel", [False, True])
def test_deadline_or_cancellation_kills_and_reaps_each_phase(child, phase, marker, cancel, monkeypatch):
    processes, events = child(phase, 60)

    async def await_phase():
        while not events.exists() or f'"{marker}"' not in events.read_text():
            await asyncio.sleep(0.005)

    async def run():
        # Trigger the production timeout scope at the observed phase. SDK startup
        # and OS scheduling time are unrelated to whether cleanup works.
        deadline = asyncio.timeout(None)
        monkeypatch.setattr(asyncio, "timeout", lambda _: deadline)
        task = asyncio.create_task(generate(adapter()))
        await asyncio.wait_for(await_phase(), 15)
        if cancel:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        else:
            deadline.reschedule(asyncio.get_running_loop().time())
            with pytest.raises(AIError, match="ai_timeout"):
                await task
        await settle()
        assert processes[0].returncode is not None
    asyncio.run(run())


def test_original_one_millisecond_probe(child):
    processes, _ = child("init_slow", 0.25)
    async def run():
        started = time.monotonic()
        with pytest.raises(AIError, match="ai_timeout"):
            await generate(adapter(0.001))
        elapsed = time.monotonic()-started
        assert elapsed < 0.1
        await settle()
        print(f"original probe: ai_timeout after {elapsed:.4f}s; child reaped")
    asyncio.run(run())
    assert all(p.returncode is not None for p in processes)


def test_cancelled_spawn_is_reaped_and_capacity_is_bounded(child, monkeypatch):
    processes, _ = child("init_slow", 10)
    actual_spawn = asyncio.create_subprocess_exec
    async def delayed_spawn(*args, **kwargs):
        await asyncio.sleep(0.1)
        return await actual_spawn(*args, **kwargs)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", delayed_spawn)
    async def run():
        calls = [asyncio.create_task(generate(adapter(0.01))) for _ in range(2)]
        await asyncio.sleep(0.02)
        with pytest.raises(AIError, match="ai_unavailable"):
            await generate(adapter())
        results = await asyncio.gather(*calls, return_exceptions=True)
        assert all(isinstance(r, AIError) and r.code == "ai_timeout" for r in results)
        await settle()
        assert len(processes) == 2
        assert all(p.returncode is not None for p in processes)
    asyncio.run(run())


@pytest.fixture
def large_image():
    # Synthetic pixels keep this PNG larger than the worker's old JSON input cap.
    from random import Random

    pixels = Random(10).randbytes(480 * 480 * 3)
    with Image.frombytes("RGB", (480, 480), pixels) as image, BytesIO() as out:
        image.save(out, "PNG")
        assert out.tell() > MAX_WORKER_HEADER_BYTES
        return ImagePart(out.getvalue(), "image/png")


def test_real_worker_receives_image_bytes_and_closes_sdk(child, large_image):
    processes, events = child(record_image=True)
    provider = adapter()

    async def run():
        response = await generate(provider, image=large_image)
        assert json.loads(response) == {"drafts": [], "warnings": []}
        assert provider.generation_attempts == 1
        await settle()

    asyncio.run(run())
    received = [json.loads(line) for line in events.read_text().splitlines()]
    assert ["image", "image/png", len(large_image.data), sha256(large_image.data).hexdigest()] in received
    assert "async_closed" in received and "sync_closed" in received
    assert processes[0].returncode == 0


@pytest.mark.parametrize("cancel", [False, True])
def test_image_worker_aborts_after_generation_starts(child, large_image, monkeypatch, cancel):
    processes, events = child("generation_slow", 60, record_image=True)

    async def await_generation():
        while not events.exists() or '"generation_started"' not in events.read_text():
            await asyncio.sleep(0.005)

    async def run():
        deadline = asyncio.timeout(None)
        monkeypatch.setattr(asyncio, "timeout", lambda _: deadline)
        provider = adapter()
        task = asyncio.create_task(generate(provider, image=large_image))
        await asyncio.wait_for(await_generation(), 10)
        if cancel:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        else:
            deadline.reschedule(asyncio.get_running_loop().time())
            with pytest.raises(AIError, match="ai_timeout"):
                await task
        await settle()
        assert processes[0].returncode != 0

    asyncio.run(run())


def test_mixed_worker_slots_stay_reserved_until_processes_are_reaped(child, large_image, monkeypatch):
    processes, _ = child()
    actual_spawn = asyncio.create_subprocess_exec

    async def run():
        spawning = asyncio.Queue()
        release = asyncio.Event()

        async def blocked_spawn(*args, **kwargs):
            spawning.put_nowait(None)
            await release.wait()
            return await actual_spawn(*args, **kwargs)

        monkeypatch.setattr(asyncio, "create_subprocess_exec", blocked_spawn)
        text = asyncio.create_task(generate(adapter()))
        image = asyncio.create_task(generate(adapter(), image=large_image))
        try:
            for _ in range(2):
                await asyncio.wait_for(spawning.get(), 10)
            for task in (text, image):
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
            with pytest.raises(AIError, match="ai_unavailable"):
                await generate(adapter(), image=large_image)
        finally:
            release.set()
            await settle()
        assert len(processes) == 2
        assert all(process.returncode is not None for process in processes)
        assert json.loads(await generate(adapter(), image=large_image)) == {"drafts": [], "warnings": []}
        await settle()

    asyncio.run(run())


@pytest.mark.parametrize("image_info,body", [
    ({"mime_type": "image/tiff", "size": 1}, b"x"),
    ({"mime_type": "image/png", "size": MAX_INLINE_IMAGE_BYTES + 1}, b""),
    ({"mime_type": "image/png", "size": 3}, b"xx"),
    ({"mime_type": "image/png", "size": 1}, b"xx"),
    (None, b"x"),
])
def test_worker_rejects_invalid_binary_frames(image_info, body):
    header = json.dumps({"image": image_info}).encode() + b"\n"
    with pytest.raises(ValueError):
        read_worker_input(BytesIO(header + body))


def test_worker_rejects_input_header_above_limit():
    with pytest.raises(ValueError, match="Invalid worker header"):
        read_worker_input(BytesIO(b" " * MAX_WORKER_HEADER_BYTES + b"\n"))
