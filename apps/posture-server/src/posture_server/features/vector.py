"""One model-input row per second (상세설계서 3.4.2 표 7).

Keys are the column names ``posture-eval`` reads: ``x_<sensor>`` (current norm),
``f1``..``f5``, ``d_<sensor>`` (norm minus Baseline mean) and ``df1``..``df5``. A value that
cannot be computed is ``None``: sensors that are not wired, f3..f5 without the back sensors,
and df3..df5 because the Baseline does not store the means of f3..f5 yet.

Without a Baseline (``baseline=None``) the ``d_``/``df`` columns are ``None``; a model that uses
only ``x_``/``f`` columns can still decide (``needs_baseline`` in posture/model.py).

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from posture_server.baseline.model import Baseline
from posture_server.features.pressure import pressure_features
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import SensorLayout


def feature_row(
    summary: SecondSummary, baseline: Baseline | None, layout: SensorLayout
) -> dict[str, float | None]:
    """Row of the seated second ``summary`` against ``baseline``.

    ``baseline`` None leaves the baseline-relative columns empty."""
    row: dict[str, float | None] = {}
    sensors = (*layout.seat.sensors, *layout.back.sensors)
    for s in sensors:
        row[f"x_{s.id}"] = None if s.channel is None else summary.norm[s.channel]

    f = pressure_features(summary.norm, layout)
    values = (f.f1, f.f2, f.f3, f.f4, f.f5)
    for i, v in enumerate(values, start=1):
        row[f"f{i}"] = v

    for s in sensors:
        mean = None if baseline is None else baseline.sensor_mean.get(s.id)
        if s.channel is None or mean is None:
            row[f"d_{s.id}"] = None
        else:
            row[f"d_{s.id}"] = summary.norm[s.channel] - mean

    baseline_means = (
        (None,) * 5 if baseline is None else (baseline.lr_mean, baseline.fb_mean, None, None, None)
    )
    for i, (v, mean) in enumerate(zip(values, baseline_means, strict=True), start=1):
        row[f"df{i}"] = None if v is None or mean is None else v - mean
    return row
