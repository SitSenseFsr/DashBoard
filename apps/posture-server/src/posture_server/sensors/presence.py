"""Seat presence over seconds: telling "someone is sitting" from sensor noise (#seat-noise).

The seat FSRs and their jumper wires are not stable. Two things go wrong with a plain
per-second ``total >= totalMin``:

- Empty chair, noisy values: one channel can sit high for a second (a loose wire, a sensor
  bent under the cushion), and one channel near 4095 already reaches ``totalMin`` 0.6.
- Someone sitting, values flicker: whole frames drop to 0 for a moment, so a single second's
  median can fall to 0 while the person is still there.

So a second counts as *occupied-looking* only when ``total >= totalMin`` **and** at least
``min_channels`` channels have a median above ``PRESSED_MIN`` (a body loads several sensors,
noise rarely does). ``seated`` then changes only after the evidence has said the other thing
for ``enter_seconds`` (empty → seated) or ``leave_seconds`` (seated → empty) seconds in a row.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from posture_server.sensors.aggregate import SecondSummary, center_of_pressure
from posture_server.sensors.layout import Grid

PRESSED_MIN = 50  # same "pressed" line as sensors/dropout.py LOADED_MIN


@dataclass(frozen=True)
class PresenceConfig:
    min_channels: int = 2
    enter_seconds: int = 2
    leave_seconds: int = 3

    def __post_init__(self) -> None:
        if self.min_channels < 1 or self.enter_seconds < 1 or self.leave_seconds < 1:
            raise ValueError("presence settings must all be >= 1")


def pressed_channels(summary: SecondSummary, seat: Grid) -> int:
    return sum(1 for s in seat.connected() if summary.median[s.channel] > PRESSED_MIN)


def looks_occupied(summary: SecondSummary, seat: Grid, total_min: float, min_channels: int) -> bool:
    """This one second, on its own, looks like a person on the seat."""
    return (
        summary.frames > 0
        and summary.total >= total_min
        and pressed_channels(summary, seat) >= min_channels
    )


class PresenceFilter:
    """Debounced ``seated`` for one live stream. Feed every second in order."""

    def __init__(self, seat: Grid, total_min: float, config: PresenceConfig | None = None) -> None:
        self.seat = seat
        self.total_min = total_min
        self.config = config or PresenceConfig()
        self.seated = False
        self._against = 0  # seconds in a row whose evidence disagrees with ``seated``

    def update(self, summary: SecondSummary) -> SecondSummary:
        """``summary`` with ``seated`` (and ``cop``) replaced by the debounced state."""
        evidence = looks_occupied(summary, self.seat, self.total_min, self.config.min_channels)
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
