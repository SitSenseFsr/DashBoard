"""Seat presence over seconds: telling "someone is on the seat" from sensor noise.

The seat FSRs and their jumper wires are not stable. Measured on the bench rig:

- Empty seat, noise: a channel jumps for a single frame (e.g. 3909, then 0 again).
- Pressed seat, flicker: a pressed channel reads its value in only 5–12 of the 20 frames of
  a second and 0 in the rest, so its 1-second *median* is often 0 although it is pressed.

So presence is judged from the frames, not from the median. In one second a channel is
*active* when it reads above ``PRESSED_MIN`` in at least ``PRESSED_SHARE`` of the frames
(single-frame spikes are 5%), and its load is the median of those pressed samples. The second
*looks occupied* when at least ``min_channels`` channels are active and their load adds up to
``totalMin``. ``seated`` then changes only after the evidence has said the other thing for
``enter_seconds`` (empty → seated) or ``leave_seconds`` (seated → empty) seconds in a row.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import statistics
from collections.abc import Sequence
from dataclasses import dataclass, replace

from posture_server.sensors.aggregate import SecondSummary, center_of_pressure
from posture_server.sensors.frame import ADC_MAX
from posture_server.sensors.layout import Grid

PRESSED_MIN = 50  # same "pressed" line as sensors/dropout.py LOADED_MIN
PRESSED_SHARE = 0.25  # share of a second's frames a channel must be pressed in


@dataclass(frozen=True)
class PresenceConfig:
    min_channels: int = 1
    enter_seconds: int = 2
    leave_seconds: int = 3

    def __post_init__(self) -> None:
        if self.min_channels < 1 or self.enter_seconds < 1 or self.leave_seconds < 1:
            raise ValueError("presence settings must all be >= 1")


@dataclass(frozen=True)
class SeatLoad:
    channels: int  # active channels this second
    load: float  # sum of their pressed-sample medians, 0..1 each


def seat_load(raws: Sequence[Sequence[int]], seat: Grid) -> SeatLoad:
    if not raws:
        return SeatLoad(0, 0.0)
    need = PRESSED_SHARE * len(raws)
    channels, load = 0, 0.0
    for s in seat.connected():
        pressed = [f[s.channel] for f in raws if f[s.channel] > PRESSED_MIN]
        if pressed and len(pressed) >= need:
            channels += 1
            load += statistics.median(pressed) / ADC_MAX
    return SeatLoad(channels, load)


def looks_occupied(load: SeatLoad, total_min: float, min_channels: int) -> bool:
    """This one second, on its own, looks like something on the seat."""
    return load.channels >= min_channels and load.load >= total_min


class PresenceFilter:
    """Debounced ``seated`` for one live stream. Feed every second in order."""

    def __init__(self, seat: Grid, total_min: float, config: PresenceConfig | None = None) -> None:
        self.seat = seat
        self.total_min = total_min
        self.config = config or PresenceConfig()
        self.seated = False
        self.last = SeatLoad(0, 0.0)
        self._against = 0  # seconds in a row whose evidence disagrees with ``seated``

    def update(self, summary: SecondSummary, raws: Sequence[Sequence[int]]) -> SecondSummary:
        """``summary`` with ``seated`` (and ``cop``) replaced by the debounced state."""
        self.last = seat_load(raws, self.seat)
        evidence = looks_occupied(self.last, self.total_min, self.config.min_channels)
        if evidence == self.seated:
            self._against = 0
        else:
            self._against += 1
            needed = self.config.leave_seconds if self.seated else self.config.enter_seconds
            if self._against >= needed:
                self.seated = evidence
                self._against = 0
        if summary.seated == self.seated:
            return summary
        return replace(
            summary,
            seated=self.seated,
            cop=center_of_pressure(summary.norm, self.seat, self.seated),
        )
