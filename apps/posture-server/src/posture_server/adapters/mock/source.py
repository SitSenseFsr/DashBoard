"""Synthetic 16-channel seat frames at 20 Hz for development without hardware.

A sitter with two sit-bone pressure bumps, left and right of a pressure centre that wanders
slowly around the middle of the seat (periods of tens of seconds), who stands up for 10-30 s
every 2-4 minutes. While standing every channel
sits on a low noise floor. Status is always ``connected`` on port ``"mock"``.

``settle()``, ``stand()`` and ``lean()`` let a developer drive the sitter (REST
``/api/mock/*``), e.g. to stand up between calibration rounds or to hold a lean long enough
for an alert.
"""

from __future__ import annotations

import math
import random
import threading
import time

from posture_server.adapters.source import RawCallback, SerialState
from posture_server.sensors.frame import ADC_MAX
from posture_server.sensors.layout import Grid

FRAME_PERIOD_S = 0.05
NOISE_FLOOR = 25
PEAK = 3000
SIGMA = 0.4  # width of each sit-bone bump, in -1..1 grid units
SIT_BONE_X = 0.35  # the two bumps sit this far left and right of the pressure centre
RAMP_S = 1.5


class MockSource:
    name = "mock"

    def __init__(
        self,
        seat: Grid,
        channel_count: int = 16,
        seed: int | None = None,
        first_stand_after_s: tuple[float, float] = (60.0, 120.0),
    ) -> None:
        self.state = SerialState("connected", "mock")
        self._coords = seat.coordinates()
        self._channel_count = channel_count
        self._rng = random.Random(seed)
        self._phase = [self._rng.uniform(0, 2 * math.pi) for _ in range(4)]
        self._sit_until = self._rng.uniform(*first_stand_after_s)
        self._stand_until = -RAMP_S  # start fully seated
        self._t = 0.0  # latest frame time, seconds after start
        self._drift = 1.0  # scale of the slow wandering; settle() makes it small
        self._forced_stand: tuple[float, float] | None = None  # (from_t, until_t)
        self._lean: tuple[float, float, float, float] | None = None  # (x, y, from_t, until_t)
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._on_raw: RawCallback | None = None

    def start(self, on_raw: RawCallback) -> None:
        self._on_raw = on_raw
        self._thread = threading.Thread(target=self._run, name="mock-source", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=3)

    def stand(self, seconds: float) -> None:
        """Stand up now for ``seconds`` (thread-safe enough: one tuple assignment)."""
        self._forced_stand = (self._t, self._t + seconds)

    def settle(self, drift: float = 0.2) -> None:
        """From now on the sitter wanders much less (as if sitting in the reference posture)."""
        self._drift = drift

    def lean(self, x: float, y: float, seconds: float) -> None:
        """Move the pressure centre to (x, y) in -1..1 and hold it for ``seconds``."""
        self._lean = (x, y, self._t, self._t + seconds)

    def frame_at(self, t: float) -> tuple[int, ...]:
        """Frame for ``t`` seconds after start. Calls must have non-decreasing ``t``."""
        self._t = t
        load = self._load(t)
        forced = self._forced_stand
        if forced is not None and t < forced[1] + RAMP_S:
            if t < forced[1]:
                load = min(load, max(0.0, 1 - (t - forced[0]) / RAMP_S))
            else:
                load = min(load, (t - forced[1]) / RAMP_S)
        p = self._phase
        cx = _wave(t, 0.30, 47, p[0]) + _wave(t, 0.12, 13, p[1])  # left/right drift
        cy = _wave(t, 0.25, 61, p[2]) + _wave(t, 0.10, 17, p[3])  # front/back drift
        cx, cy = cx * self._drift, cy * self._drift
        lean = self._lean
        if lean is not None and t < lean[3] + RAMP_S:
            k = min(1.0, (t - lean[2]) / RAMP_S, max(0.0, (lean[3] + RAMP_S - t) / RAMP_S))
            cx = cx * 0.15 + (lean[0] - cx * 0.15) * k + cx * 0.85 * (1 - k)
            cy = cy * 0.15 + (lean[1] - cy * 0.15) * k + cy * 0.85 * (1 - k)
        raw = [self._rng.randint(0, NOISE_FLOOR) for _ in range(self._channel_count)]
        for channel, (x, y) in self._coords.items():
            pressure = PEAK * sum(
                math.exp(-((x - (cx + dx)) ** 2 + (y - cy) ** 2) / (2 * SIGMA**2))
                for dx in (-SIT_BONE_X, SIT_BONE_X)
            )
            value = raw[channel] + load * pressure * self._rng.uniform(0.95, 1.05)
            raw[channel] = max(0, min(ADC_MAX, int(value)))
        return tuple(raw)

    def _load(self, t: float) -> float:
        """0 (standing) .. 1 (fully seated), with a short ramp at each transition."""
        # _sit_until: when the next stand begins. _stand_until: when the latest stand ends.
        if t >= self._sit_until and self._stand_until <= self._sit_until:
            self._stand_until = self._sit_until + self._rng.uniform(10, 30)
        if t >= self._stand_until > self._sit_until:
            self._sit_until = self._stand_until + self._rng.uniform(120, 240)
        if t >= self._sit_until:  # standing: unload over RAMP_S
            return max(0.0, 1 - (t - self._sit_until) / RAMP_S)
        return min(1.0, (t - self._stand_until) / RAMP_S)  # seated: load over RAMP_S

    def _run(self) -> None:
        start = time.monotonic()
        next_at = start
        while not self._stop.is_set():
            now = time.monotonic()
            if now < next_at:
                self._stop.wait(next_at - now)
                continue
            raw = self.frame_at(now - start)
            self.state.record_frame(now)
            if self._on_raw is not None:
                self._on_raw(raw)
            next_at += FRAME_PERIOD_S
            if now - next_at > 1.0:  # fell far behind (e.g. laptop sleep): resync
                next_at = now + FRAME_PERIOD_S


def _wave(t: float, amplitude: float, period_s: float, phase: float) -> float:
    return amplitude * math.sin(2 * math.pi * t / period_s + phase)
