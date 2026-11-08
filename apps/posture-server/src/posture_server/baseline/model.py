"""Personal Baseline (상세설계서 3.3.2): per-sensor and per-feature mean and standard deviation
over the calibration seconds.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import math
import statistics
from collections.abc import Sequence
from dataclasses import dataclass

from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import Grid


@dataclass(frozen=True)
class Baseline:
    user_id: int
    sensor_mean: dict[str, float]  # sensor id -> mean of the 0..1 norm
    sensor_std: dict[str, float]
    lr_mean: float  # f1 (second.balance.leftRight)
    lr_std: float
    fb_mean: float  # f2 (second.balance.frontBack)
    fb_std: float
    cop_x_mean: float
    cop_y_mean: float
    back_contact_mean: float | None = None  # 등받이 연결 전이라 None
    baseline_id: int | None = None
    created_ms: int | None = None


def _mean_std(values: Sequence[float]) -> tuple[float, float]:
    """Population mean and standard deviation (1/N, 상세설계서 3.3.2)."""
    mean = math.fsum(values) / len(values)
    return mean, statistics.pstdev(values, mu=mean)


def compute_baseline(user_id: int, samples: Sequence[SecondSummary], seat: Grid) -> Baseline:
    """Baseline from seated calibration seconds. Raises ValueError without samples."""
    if not samples:
        raise ValueError("no calibration samples")
    sensor_mean: dict[str, float] = {}
    sensor_std: dict[str, float] = {}
    for sensor in seat.connected():
        mean, std = _mean_std([s.norm[sensor.channel] for s in samples])
        sensor_mean[sensor.id] = mean
        sensor_std[sensor.id] = std
    lr_mean, lr_std = _mean_std([s.balance[0] for s in samples])
    fb_mean, fb_std = _mean_std([s.balance[1] for s in samples])
    cops = [s.cop for s in samples if s.cop is not None]
    cop_x = math.fsum(c[0] for c in cops) / len(cops) if cops else 0.0
    cop_y = math.fsum(c[1] for c in cops) / len(cops) if cops else 0.0
    return Baseline(
        user_id=user_id,
        sensor_mean=sensor_mean,
        sensor_std=sensor_std,
        lr_mean=lr_mean,
        lr_std=lr_std,
        fb_mean=fb_mean,
        fb_std=fb_std,
        cop_x_mean=cop_x,
        cop_y_mean=cop_y,
    )
