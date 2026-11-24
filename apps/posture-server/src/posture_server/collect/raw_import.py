"""``import-raw``: measured-seconds trials -> the training-data files ``collect`` writes
(contracts/training-data.md), with the same 1-second summary and feature code as the live server.

A trial goes through the same contact-dropout handling as the live stream (sensors/dropout.py),
so a model is trained on the values it will be given: a zero that the live server would replace
with the last valid value of that channel is replaced here too. Every trial starts with nothing
to hold, as after an empty chair, because the trials of a file were measured apart.

The Baseline of a participant is computed from the reference-posture seconds of their first
session, because these files have no separate Calibration. Those seconds are written as P0
rows too, so their Baseline-relative columns sit near zero by construction.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

from posture_server.adapters.measured.reader import Trial, by_participant, calibration_trials
from posture_server.baseline.model import Baseline, compute_baseline
from posture_server.collect.output import write_session
from posture_server.features.vector import feature_row
from posture_server.sensors.aggregate import SecondSummary, summarize_second
from posture_server.sensors.dropout import DropoutFiller
from posture_server.sensors.layout import SensorLayout

FRAMES_PER_SECOND = 20


def summarize_trial(
    seconds: tuple[tuple[int, ...], ...], layout: SensorLayout, total_min: float
) -> list[SecondSummary]:
    """The summaries the live server would make of ``seconds`` played in order after an empty
    chair, every second as frames that all equal its row."""
    dropouts = DropoutFiller(len(seconds[0]))
    return [
        summarize_second(
            [values] * FRAMES_PER_SECOND, layout.seat, len(values), total_min, dropouts
        )
        for values in seconds
    ]


def baseline_of(trials: list[Trial], layout: SensorLayout, total_min: float) -> Baseline:
    """Baseline of one participant. Raises ValueError without reference-posture seconds."""
    samples = [
        summary
        for trial in calibration_trials(trials)
        for summary in summarize_trial(trial.seconds, layout, total_min)
    ]
    if not samples:
        raise ValueError(f"{trials[0].participant}: no reference posture (P0) in the first session")
    return compute_baseline(1, samples, layout.seat)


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
                {"t_ms": (i + 1) * 1000, **feature_row(summary, baseline, layout)}
                for i, summary in enumerate(summarize_trial(trial.seconds, layout, total_min))
            ]
            write_session(
                out_dir, manifest_name, participant, trial.label, rounds[trial.label], rows
            )
            written += 1
    return written
