"""Standard Baseline: the typical upright of the people the models were trained on, used for a
sitter who has no Baseline of their own yet, so every classifier can decide from the first
seated second.

``posture-eval seat13-standard-baseline`` writes it as ``standard-baseline.json`` in the models
folder (contracts/model-artifact.md). A personal Baseline, once calibrated, always wins.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from pathlib import Path

from posture_server.baseline.model import Baseline
from posture_server.sensors.aggregate import balance
from posture_server.sensors.layout import SensorLayout

STANDARD_BASELINE_FILE = "standard-baseline.json"
STANDARD_USER_ID = 0  # not a profile: the Baseline belongs to no one


def standard_baseline(sensor_mean: Mapping[str, float], layout: SensorLayout) -> Baseline:
    """Baseline from per-sensor upright means (0..1). Every wired seat sensor must have one.

    f1/f2 are computed from those means; the standard deviations are 0, so the rules use their
    minimum tolerance."""
    seat = layout.seat.connected()
    missing = sorted(s.id for s in seat if s.id not in sensor_mean)
    if missing:
        raise ValueError(f"no upright value for seat sensors {missing}")
    means: dict[str, float] = {}
    for s in seat:
        v = sensor_mean[s.id]
        if not isinstance(v, int | float) or not math.isfinite(v) or not 0 <= v <= 1:
            raise ValueError(f"{s.id}: upright value must be 0..1, got {v!r}")
        means[s.id] = float(v)
    norm = [0.0] * (max(s.channel for s in seat) + 1)
    for s in seat:
        norm[s.channel] = means[s.id]
    lr, fb = balance(norm, layout.seat)
    return Baseline(
        user_id=STANDARD_USER_ID,
        sensor_mean=means,
        sensor_std=dict.fromkeys(means, 0.0),
        lr_mean=lr,
        lr_std=0.0,
        fb_mean=fb,
        fb_std=0.0,
        cop_x_mean=0.0,
        cop_y_mean=0.0,
    )


def load_standard_baseline(path: Path, layout: SensorLayout) -> Baseline:
    """Read ``standard-baseline.json``. Raises ValueError when the server cannot use it."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        sensor_mean = data["sensor_mean"]
    except (OSError, KeyError, TypeError, json.JSONDecodeError) as e:
        raise ValueError(f"{path.name}: {e}") from e
    if not isinstance(sensor_mean, dict):
        raise ValueError(f"{path.name}: sensor_mean must be an object")
    return standard_baseline(sensor_mean, layout)
