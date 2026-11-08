"""Drives one subject through Calibration and the collection protocol.

``seconds`` yields closed seconds ``(t_ms, summary)``; a real-time clock supplies them in the
CLI and a plain list does in tests. The runner never sleeps and never touches a serial port.

Calibration comes first because the delta columns (``d_*``, ``df*``) need the subject's
Baseline. Each finished step is written at once, so an interrupted run keeps what it has.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

from posture_server.baseline.calibration import Calibration, CalibrationStatus
from posture_server.baseline.model import compute_baseline
from posture_server.collect.output import (
    check_subject,
    existing_session_ids,
    session_id,
    write_session,
)
from posture_server.collect.protocol import (
    MEASURE_SECONDS,
    PREP_SECONDS,
    ROUNDS,
    Collector,
    CollectStatus,
    Step,
    build_steps,
)
from posture_server.features.vector import feature_row
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import SensorLayout


@dataclass(frozen=True)
class Hooks:
    """Optional callbacks. The mock source uses them to act out what the sitter would do."""

    on_stand: Callable[[], None] | None = None  # the sitter is asked to stand up
    on_step: Callable[[Step], None] | None = None  # the sitter is asked to take a posture
    on_update: Callable[[CalibrationStatus | CollectStatus], None] | None = None


def run_collection(
    seconds: Iterable[tuple[int, SecondSummary]],
    layout: SensorLayout,
    subject: str,
    out_dir: Path,
    manifest_name: str = "manifest.yaml",
    *,
    rounds: int = ROUNDS,
    prep_seconds: int = PREP_SECONDS,
    measure_seconds: int = MEASURE_SECONDS,
    calibration_seconds: int = 30,
    hooks: Hooks | None = None,
) -> list[Path]:
    """Return the written CSV paths. Raises if ``seconds`` ends before the protocol does."""
    hooks = hooks or Hooks()
    check_subject(subject)
    steps = build_steps(rounds)
    taken = existing_session_ids(out_dir / manifest_name)
    clash = [sid for s in steps if (sid := session_id(subject, s.label, s.round)) in taken]
    if clash:
        raise FileExistsError(
            f"{out_dir / manifest_name} already has sessions of {subject} ({clash[0]}, ...). "
            "Use another subject id, or remove those entries first."
        )

    stream = iter(seconds)
    baseline = _calibrate(stream, layout, subject, calibration_seconds, hooks)

    collector = Collector(steps, prep_seconds, measure_seconds)
    written: list[Path] = []
    previous = collector.state
    _announce_step(hooks, collector)
    for t_ms, summary in stream:
        result = collector.feed(t_ms, summary)
        state = collector.state
        if state != previous:
            if state == "waiting_stand" and hooks.on_stand:
                hooks.on_stand()
            if state == "preparing":
                _announce_step(hooks, collector)
            previous = state
        if hooks.on_update:
            hooks.on_update(collector.status())
        if result is not None:
            rows = [{"t_ms": t, **feature_row(s, baseline, layout)} for t, s in result.seconds]
            written.append(
                write_session(
                    out_dir, manifest_name, subject, result.step.label, result.step.round, rows
                )
            )
        if collector.state == "done":
            return written
    raise RuntimeError("the input ended before the collection protocol was complete")


def _announce_step(hooks: Hooks, collector: Collector) -> None:
    if hooks.on_step and collector.state != "done":
        hooks.on_step(collector.steps[collector.index])


def _calibrate(stream, layout, subject, round_seconds, hooks):
    calibration = Calibration(0, 0, round_seconds=round_seconds)
    previous = calibration.state
    for _, summary in stream:
        calibration.feed(summary)
        if calibration.state != previous:
            if calibration.state == "waiting_stand" and hooks.on_stand:
                hooks.on_stand()
            previous = calibration.state
        if hooks.on_update:
            hooks.on_update(calibration.status())
        if calibration.state == "done":
            return compute_baseline(0, calibration.samples, layout.seat)
    raise RuntimeError(f"the input ended before Calibration of {subject} was complete")
