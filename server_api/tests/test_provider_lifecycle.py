"""Real subprocess/SDK lifecycle with synthetic input and no network in child."""
import asyncio
import json
from pathlib import Path
import sys
import time

import pytest
from pydantic import SecretStr

from app.ai.errors import AIError
from app.ai.provider import GeminiProvider, _JOBS
from app.config import settings


@pytest.fixture
def child(monkeypatch, tmp_path):
    processes = []
    events = tmp_path / "events.jsonl"
    real_spawn = asyncio.create_subprocess_exec

    def install(phase="success", delay=0.25, handshake=False):
        # Exercise the production worker with actual SDK initialization/cleanup;
        # only generation is replaced. All sockets are forbidden in this child.
        script = f'''
import asyncio, json, socket, time
from pathlib import Path
from functools import partial
from google import genai
from google.genai import types
from app.ai import worker
phase = {phase!r}
delay = {delay!r}
events = Path({str(events)!r})
handshake = {handshake!r}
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


async def generate(provider):
    return await provider.generate_json(system_instruction="trusted", content="synthetic", schema={"type":"object"})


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
def test_deadline_or_cancellation_kills_and_reaps_each_phase(child, phase, marker, cancel):
    processes, events = child(phase, 10)
    async def run():
        provider = adapter(2)
        task = asyncio.create_task(generate(provider))
        started = time.monotonic()
        while not events.exists() or marker not in events.read_text():
            assert time.monotonic()-started < 1.9
            await asyncio.sleep(0.005)
        if cancel:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        else:
            with pytest.raises(AIError, match="ai_timeout"):
                await task
            assert time.monotonic()-started < 2.3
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
