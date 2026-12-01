"""1-second aggregation: per-channel median, 0..1 normalization, seated, CoP, balance.

Semantics follow ``contracts/ws-live.md`` (message ``second``).
"""

from __future__ import annotations

import math
import statistics
from collections.abc import Sequence
from dataclasses import dataclass

from posture_server.sensors.dropout import DropoutFiller, valid_medians
from posture_server.sensors.frame import ADC_MAX
from posture_server.sensors.layout import Grid

EPSILON = 1e-6


@dataclass(frozen=True)
class SecondSummary:
    frames: int
    median: list[int]
    norm: list[float]
    total: float
    seated: bool
    cop: tuple[float, float] | None
    balance: tuple[float, float]
    # 접촉 불량으로 이 1초에 유효한 값이 없던 채널(sensors/dropout.py). 값은 직전 유효값으로 채웠다
    missing: tuple[int, ...] = ()


def median_per_channel(raws: Sequence[Sequence[int]], channel_count: int) -> list[int]:
    """Median of each channel over the frames. Even counts average the two middle values,
    rounded half up to an integer ADC value. No frames → all zeros."""
    if not raws:
        return [0] * channel_count
    return [
        math.floor(statistics.median(frame[k] for frame in raws) + 0.5)
        for k in range(channel_count)
    ]


def normalize(median: Sequence[int]) -> list[float]:
    return [v / ADC_MAX for v in median]


def total(norm: Sequence[float]) -> float:
    return math.fsum(norm)


def is_seated(total_value: float, total_min: float) -> bool:
    return total_value >= total_min


def center_of_pressure(
    norm: Sequence[float], seat: Grid, seated: bool = True
) -> tuple[float, float] | None:
    """Norm-weighted mean of seat grid coordinates in -1..1. None if not seated or no weight."""
    if not seated:
        return None
    weight = sx = sy = 0.0
    for channel, (x, y) in seat.coordinates().items():
        w = norm[channel]
        weight += w
        sx += w * x
        sy += w * y
    if weight <= 0:
        return None
    return sx / weight, sy / weight


def balance(norm: Sequence[float], seat: Grid) -> tuple[float, float]:
    """(left_right, front_back) = f1, f2. Positive means left-heavy / front-heavy."""
    s_l = math.fsum(norm[c] for c in seat.left_channels())
    s_r = math.fsum(norm[c] for c in seat.right_channels())
    s_f = math.fsum(norm[c] for c in seat.front_channels())
    s_b = math.fsum(norm[c] for c in seat.back_channels())
    return (s_l - s_r) / (s_l + s_r + EPSILON), (s_f - s_b) / (s_f + s_b + EPSILON)


def summarize_second(
    raws: Sequence[Sequence[int]],
    seat: Grid,
    channel_count: int,
    total_min: float,
    dropouts: DropoutFiller | None = None,
) -> SecondSummary:
    """``dropouts`` set: zeros from lost FSR contact are left out of the median and missing
    channels keep their last valid value (sensors/dropout.py). None: plain median."""
    missing: tuple[int, ...] = ()
    if dropouts is not None and raws:
        wired = [s.channel for s in seat.connected()]
        median, missing = dropouts.fill(valid_medians(raws, channel_count, wired))
    else:
        median = median_per_channel(raws, channel_count)
    norm = normalize(median)
    # seat sensors only: leaning on the back, or an open MUX 2 input, is not weight on the seat
    tot = total([norm[s.channel] for s in seat.connected()])
    seated = bool(raws) and is_seated(tot, total_min)
    return SecondSummary(
        frames=len(raws),
        median=median,
        norm=norm,
        total=tot,
        seated=seated,
        cop=center_of_pressure(norm, seat, seated),
        balance=balance(norm, seat),
        missing=missing,
    )
