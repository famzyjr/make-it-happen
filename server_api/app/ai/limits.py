"""Bounded, process-local sliding-window quota for the single-instance MVP."""

import math
from collections import deque
from threading import Lock
from time import monotonic

from .errors import AIError


class UsageLimiter:
    def __init__(self, limit: int, window_seconds: int, max_users: int, clock=monotonic):
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_users = max_users
        self.clock = clock
        self._users: dict[int, deque[float]] = {}
        self._lock = Lock()

    def acquire(self, user_id: int) -> None:
        with self._lock:
            now = self.clock()
            cutoff = now - self.window_seconds
            # Prune before admission; never evict an active user's accounting.
            for key in list(self._users):
                timestamps = self._users[key]
                while timestamps and timestamps[0] <= cutoff:
                    timestamps.popleft()
                if not timestamps:
                    del self._users[key]
            timestamps = self._users.get(user_id)
            if timestamps is not None and len(timestamps) >= self.limit:
                raise AIError(
                    "ai_usage_limit",
                    retry_after=max(1, math.ceil(timestamps[0] + self.window_seconds - now)),
                )
            if timestamps is None:
                if len(self._users) >= self.max_users:
                    raise AIError("ai_usage_limit", retry_after=self.window_seconds)
                timestamps = self._users[user_id] = deque()
            timestamps.append(now)
