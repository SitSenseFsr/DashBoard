"""``import-raw``: measured-seconds trials -> the training-data files ``collect`` writes
(contracts/training-data.md), with the same 1-second summary and feature code as the live server.

The Baseline of a participant is computed from the reference-posture seconds of their first
session, because these files have no separate Calibration. Those seconds are written as P0
rows too, so their Baseline-relative columns sit near zero by construction.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

from posture_server.adapters.measured.reader import Trial, by_participant, calibration_seconds
from posture_server.baseline.model import Baseline, compute_baseline
from posture_server.collect.output import write_session
from posture_server.features.vector import feature_row
from posture_server.sensors.aggregate import SecondSummary, summarize_second
from posture_server.sensors.layout import SensorLayout

FRAMES_PER_SECOND = 20


def summarize(values: tuple[int, ...], layout: SensorLayout, total_min: float) -> SecondSummary:
    """The summary the live server would make of a second whose frames all equal ``values``."""
    return summarize_second([values] * FRAMES_PER_SECOND, layout.seat, len(values), total_min)


def baseline_of(trials: list[Trial], layout: SensorLayout, total_min: float) -> Baseline:
    """Baseline of one participant. Raises ValueError without reference-posture seconds."""
    seconds = calibration_seconds(trials)
    if not seconds:
        raise ValueError(f"{trials[0].participant}: no reference posture (P0) in the first session")
    return compute_baseline(1, [summarize(s, layout, total_min) for s in seconds], layout.seat)


def import_trials(
    trials: list[Trial],
    layout: SensorLayout,
    out_dir: Path,
    total_min: float = 0.6,
    manifest_name: str = "manifest.yaml",
) -> int:
    """Write one session per trial. Returns the number of sessions written."""
    written = 0
    for participant, own in by_participant(trials).items():
        baseline = baseline_of(own, layout, total_min)
        rounds: Counter[str] = Counter()
        for trial in own:
            rounds[trial.label] += 1
            rows = [
                {
                    "t_ms": (i + 1) * 1000,
                    **feature_row(summarize(s, layout, total_min), baseline, layout),
                }
                for i, s in enumerate(trial.seconds)
            ]
            write_session(
                out_dir, manifest_name, participant, trial.label, rounds[trial.label], rows
            )
            written += 1
    return written
