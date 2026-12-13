"""Cleanup worker shutdown waits for its bounded in-flight database batch."""

import asyncio
from contextlib import suppress
from threading import Event


def test_periodic_cleanup_finishes_current_batch_before_cancellation(monkeypatch):
    from app import main as main_module

    started = Event()
    release = Event()
    finished = Event()

    def cleanup():
        started.set()
        release.wait(timeout=5)
        finished.set()
        return 0, 0

    monkeypatch.setattr(main_module, "CLEANUP_INTERVAL_SECONDS", 0)
    monkeypatch.setattr(main_module, "cleanup_expired_rows", cleanup)

    async def exercise():
        task = asyncio.create_task(main_module._cleanup_loop())
        assert await asyncio.to_thread(started.wait, 5)
        task.cancel()
        await asyncio.sleep(0)
        assert not task.done()
        release.set()
        with suppress(asyncio.CancelledError):
            await task
        return task.cancelled() and finished.is_set()

    assert asyncio.run(exercise())
