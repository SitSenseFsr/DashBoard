"""Pressure features f1..f5 (상세설계서 3.4.1 표 5).

f1 and f2 come from ``sensors.aggregate.balance``. f3..f5 need the back sensors and are
``None`` while none of them is connected.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from posture_server.sensors.aggregate import EPSILON, balance
from posture_server.sensors.layout import Grid, Sensor, SensorLayout


@dataclass(frozen=True)
class PressureFeatures:
    f1: float  # seat left-right
    f2: float  # seat front-back
    f3: float | None  # back contact ratio B / (S + B + eps)
    f4: float | None  # back left-right
    f5: float | None  # back up-down, middle row left out


def _group_sum(norm: Sequence[float], channels: Sequence[int]) -> float:
    return math.fsum(norm[c] for c in channels)


def _difference(a: float, b: float) -> float:
    return (a - b) / (a + b + EPSILON)


def pressure_features(norm: Sequence[float], layout: SensorLayout) -> PressureFeatures:
    """f1..f5 of one second. ``norm`` is indexed by frame channel."""
    f1, f2 = balance(norm, layout.seat)
    back = layout.back.connected()
    if not back:
        return PressureFeatures(f1=f1, f2=f2, f3=None, f4=None, f5=None)

    seat_sum = _group_sum(norm, [s.channel for s in layout.seat.connected()])
    back_sum = _group_sum(norm, [s.channel for s in back])
    left = _group_sum(norm, _back_channels(layout.back, lambda s: s.col < layout.back.cols / 2))
    right = _group_sum(norm, _back_channels(layout.back, lambda s: s.col >= layout.back.cols / 2))
    middle = (layout.back.rows - 1) / 2  # the middle row of an odd grid is left out of f5
    upper = _group_sum(norm, _back_channels(layout.back, lambda s: s.row < middle))
    lower = _group_sum(norm, _back_channels(layout.back, lambda s: s.row > middle))
    return PressureFeatures(
        f1=f1,
        f2=f2,
        f3=back_sum / (seat_sum + back_sum + EPSILON),
        f4=_difference(left, right),
        f5=_difference(upper, lower),
    )


def _back_channels(grid: Grid, keep: Callable[[Sensor], bool]) -> list[int]:
    return [s.channel for s in grid.connected() if keep(s)]
