"""Shared pieces of the frame sources (serial port, mock generator)."""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

SerialStatus = Literal["searching", "connected", "disconnected"]
RawCallback = Callable[[tuple[int, ...]], None]

FRAME_RATE_WINDOW_S = 5.0
STALE_AFTER_S = 2.0


@dataclass(frozen=True)
class SerialSnapshot:
    status: SerialStatus
    port: str | None
    frame_hz: float
    last_frame_ago_ms: int | None
    stale: bool  # port open but no valid frame for STALE_AFTER_S


class SerialState:
    """Thread-safe connection state written by a source thread and read by the server."""

    def __init__(self, status: SerialStatus = "searching", port: str | None = None) -> None:
        self._lock = threading.Lock()
        self._status: SerialStatus = status
        self._port = port
        self._connected_at: float | None = None
        self._last_frame: float | None = None
        self._recent: deque[float] = deque()

    def set_status(self, status: SerialStatus, port: str | None) -> None:
        with self._lock:
            if status == "connected" and self._status != "connected":
                self._connected_at = time.monotonic()
            self._status, self._port = status, port

    def record_frame(self, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        with self._lock:
            self._last_frame = now
            self._recent.append(now)
            self._prune(now)

    def last_frame_monotonic(self) -> float | None:
        with self._lock:
            return self._last_frame

    def snapshot(self, now: float | None = None) -> SerialSnapshot:
        now = time.monotonic() if now is None else now
        with self._lock:
            self._prune(now)
            last = self._last_frame
            since = max((t for t in (last, self._connected_at) if t is not None), default=None)
            stale = (
                self._status == "connected" and since is not None and now - since > STALE_AFTER_S
            )
            return SerialSnapshot(
                status=self._status,
                port=self._port,
                frame_hz=round(len(self._recent) / FRAME_RATE_WINDOW_S, 1),
                last_frame_ago_ms=None if last is None else int((now - last) * 1000),
                stale=stale,
            )

    def _prune(self, now: float) -> None:
        while self._recent and now - self._recent[0] > FRAME_RATE_WINDOW_S:
            self._recent.popleft()


class FrameSource(Protocol):
    name: str  # "serial" | "mock", reported as hello.source
    state: SerialState

    def start(self, on_raw: RawCallback) -> None: ...

    def stop(self) -> None: ...
