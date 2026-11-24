"""Fan-out of live messages to WebSocket clients, and the 1-second aggregation clock."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field

from posture_server.adapters.db.store import iso
from posture_server.adapters.http import messages
from posture_server.adapters.source import FrameSource
from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.dropout import DropoutFiller
from posture_server.sensors.frame import Frame
from posture_server.sensors.layout import SensorLayout
from posture_server.sensors.presence import PresenceConfig, PresenceFilter
from posture_server.sessions.monitor import SeatMonitor

log = logging.getLogger(__name__)

CLIENT_QUEUE_SIZE = 100  # ~5 s of frames
STATUS_EVERY_S = 5.0
STATUS_POLL_S = 0.2
SECOND_GRACE_S = 0.05  # wait this long past a wall-clock second for late frames


class ClientQueue:
    """Bounded per-client outbox. When full, the oldest ``frame`` message is dropped;
    ``hello``/``status``/``second`` are never dropped (asyncio.Queue cannot drop selectively)."""

    def __init__(self, maxsize: int = CLIENT_QUEUE_SIZE) -> None:
        self._items: deque[tuple[bool, str]] = deque()  # (is_frame, text)
        self._maxsize = maxsize
        self._ready = asyncio.Event()
        self.dropped = 0

    def put(self, text: str, is_frame: bool = False) -> None:
        if len(self._items) >= self._maxsize:
            oldest_frame = next((i for i, (f, _) in enumerate(self._items) if f), None)
            if oldest_frame is not None:
                del self._items[oldest_frame]
                self.dropped += 1
            elif is_frame:
                self.dropped += 1
                return
        self._items.append((is_frame, text))
        self._ready.set()

    async def get(self) -> str:
        while not self._items:
            self._ready.clear()
            await self._ready.wait()
        return self._items.popleft()[1]

    def __len__(self) -> int:
        return len(self._items)


@dataclass
class LiveConfig:
    channel_count: int
    total_min: float
    presence: PresenceConfig = field(default_factory=PresenceConfig)


class LiveHub:
    def __init__(
        self,
        source: FrameSource,
        layout: SensorLayout,
        config: LiveConfig,
        monitor: SeatMonitor | None = None,
    ) -> None:
        self.source = source
        self.layout = layout
        self.config = config
        self.monitor = monitor  # sessions, calibration, posture, alerts; once per second
        if monitor is not None:
            monitor.on_change = self.broadcast_hello
        self.clients: set[ClientQueue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._seq = 0
        self._buckets: dict[int, list[tuple[int, ...]]] = {}
        # FSR 접촉 불량(0)을 빈 값으로 다루고 직전 유효값으로 채운다(#85)
        self._dropouts = DropoutFiller(config.channel_count)
        # 빈 의자의 노이즈와 앉아 있을 때의 값 끊김에 seated가 흔들리지 않게 한다
        self._presence = PresenceFilter(layout.seat, config.total_min, config.presence)
        self._emitted_up_to = 0  # ms; frames before this boundary arrive too late
        self._tasks: list[asyncio.Task[None]] = []

    # lifecycle -------------------------------------------------------------------------

    async def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._tasks = [
            asyncio.create_task(self._second_clock(), name="second-clock"),
            asyncio.create_task(self._status_loop(), name="status-loop"),
        ]
        self.source.start(self._on_raw_threadsafe)
        log.info("source %s started", self.source.name)

    async def stop(self) -> None:
        await asyncio.to_thread(self.source.stop)
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError):
                await task

    # clients ---------------------------------------------------------------------------

    def connect(self) -> ClientQueue:
        queue = ClientQueue()
        queue.put(messages.dumps(self.hello()))
        queue.put(messages.dumps(self.status()))
        cal = self.monitor.calibration_status() if self.monitor is not None else None
        if cal is not None and not cal.finished:
            queue.put(messages.dumps(messages.calibration(_now_ms(), cal)))
        self.clients.add(queue)
        log.info("client connected (%d open)", len(self.clients))
        return queue

    def disconnect(self, queue: ClientQueue) -> None:
        if queue in self.clients:
            self.clients.discard(queue)
            log.info(
                "client disconnected (%d open, %d frames dropped for it)",
                len(self.clients),
                queue.dropped,
            )

    def hello(self) -> dict:
        m = self.monitor
        user = m.user() if m is not None else None
        baseline = m.baseline if m is not None else None
        return messages.hello(
            self.source.name,
            self.config.channel_count,
            self.layout,
            self.config.total_min,
            presence=self.config.presence,
            user={"id": user.user_id, "name": user.name} if user else None,
            baseline=None
            if baseline is None or baseline.created_ms is None
            else {"id": baseline.baseline_id, "createdAt": iso(baseline.created_ms)},
            threshold_ms=m.threshold_ms if m is not None else messages.ALERT_THRESHOLD_MS,
            alert_method=m.alert_method if m is not None else "dashboard",
            confirm_pending=m.pending if m is not None else False,
            model=m.model() if m is not None else None,
        )

    def run_soon(self, fn: Callable[[], None]) -> None:
        """Run ``fn`` on the event loop thread (the thread that owns the monitor and the
        database). For source threads that need to change server state."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        with contextlib.suppress(RuntimeError):  # loop closing during shutdown
            loop.call_soon_threadsafe(fn)

    def broadcast_hello(self) -> None:
        """Re-send hello when the user, their settings or their Baseline changed."""
        self._broadcast(self.hello())

    def status(self) -> dict:
        return messages.status(_now_ms(), self.source.state.snapshot())

    def _broadcast(self, message: dict, is_frame: bool = False) -> None:
        if not self.clients:
            return
        text = messages.dumps(message)
        for queue in self.clients:
            queue.put(text, is_frame)

    # frames ----------------------------------------------------------------------------

    def _on_raw_threadsafe(self, raw: tuple[int, ...]) -> None:
        """Called from the source thread for each valid frame."""
        t_ms = _now_ms()
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        with contextlib.suppress(RuntimeError):  # loop closing during shutdown
            loop.call_soon_threadsafe(self._on_raw, raw, t_ms)

    def _on_raw(self, raw: tuple[int, ...], t_ms: int) -> None:
        self._seq += 1
        bucket = t_ms - t_ms % 1000
        if bucket >= self._emitted_up_to:
            self._buckets.setdefault(bucket, []).append(raw)
        self._broadcast(messages.frame(Frame(t_ms=t_ms, seq=self._seq, raw=raw)), is_frame=True)

    def close_second(self, end_ms: int) -> list[dict]:
        """Summarize the frames received in [end_ms - 1000, end_ms) into a ``second``
        (and a ``calibration`` message while one runs)."""
        start_ms = end_ms - 1000
        raws = self._buckets.pop(start_ms, [])
        for stale in [b for b in self._buckets if b < start_ms]:
            del self._buckets[stale]
        self._emitted_up_to = end_ms
        summary = summarize_second(
            raws,
            self.layout.seat,
            self.config.channel_count,
            self.config.total_min,
            self._dropouts,
        )
        summary = self._presence.update(summary, raws)
        # A replay source knows what was sitting on the chair in this second (the true label).
        note = getattr(self.source, "second_note", None)
        replay = note(start_ms) if note is not None else None
        if self.monitor is None:
            return [
                messages.second(end_ms, summary, replay=replay, presence=self._presence.last)
            ]
        r = self.monitor.on_second(end_ms, summary)
        out = [
            messages.second(
                end_ms,
                summary,
                r.posture,
                r.deviation_ms,
                r.alert,
                r.inference,
                replay,
                presence=self._presence.last,
            )
        ]
        if r.calibration is not None:
            out.append(messages.calibration(end_ms, r.calibration))
        return out

    async def _second_clock(self) -> None:
        last = 0
        while True:
            now_ms = _now_ms()
            boundary = max(now_ms - now_ms % 1000 + 1000, last + 1000)
            await asyncio.sleep(max(0, boundary - now_ms) / 1000 + SECOND_GRACE_S)
            last = boundary
            for message in self.close_second(boundary):
                self._broadcast(message)

    # status ----------------------------------------------------------------------------

    async def _status_loop(self) -> None:
        last_key = None
        last_sent = 0.0
        while True:
            snap = self.source.state.snapshot()
            key = (snap.status, snap.port, snap.stale)
            now = time.monotonic()
            if key != last_key:
                if last_key is not None:
                    log.info("serial status: %s port=%s stale=%s", *key)
                last_key = key
                last_sent = 0.0  # force a send
            if now - last_sent >= STATUS_EVERY_S:
                self._broadcast(messages.status(_now_ms(), snap))
                last_sent = now
            await asyncio.sleep(STATUS_POLL_S)


def _now_ms() -> int:
    return time.time_ns() // 1_000_000
