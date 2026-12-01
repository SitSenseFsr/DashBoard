"""Reads a measured-seconds CSV (contracts/measured-seconds.md): one row per second, the
1-second median of the raw ADC value per channel, labelled with the posture that was held.

Used by ``import-raw`` (training data) and by the replay source. External input is checked
here; the rest of the server works on ``Trial`` objects.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path

from posture_server.collect.output import check_subject
from posture_server.sensors.frame import ADC_MAX, MUX_CHANNELS

# posture column -> posture id. The ids themselves are accepted too.
POSTURE_NAMES = {
    "upright": "P0",
    "lean_forward": "P1",
    "lean_backward": "P2",
    "lean_left": "P3",
    "lean_right": "P4",
    "slouch": "P5",
}
META_COLUMNS = ("participant_id", "session_id", "trial_id", "posture", "second")


@dataclass(frozen=True)
class Trial:
    """One posture held once: consecutive seconds, ``channel_count`` ADC medians each."""

    participant: str
    session: str
    trial_id: str
    label: str  # P0..P5
    seconds: tuple[tuple[int, ...], ...]


def read_measured(path: Path, channel_count: int = 16) -> list[Trial]:
    """Trials in file order. Raises ValueError naming the line that is wrong.

    A file recorded before the back MUX has only C0..C15: its C16 and later are read as 0.
    """
    channels = [f"C{k}" for k in range(channel_count)]
    trials: dict[tuple[str, str, str], list[tuple[int, str, tuple[int, ...]]]] = {}
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        fields = reader.fieldnames or []
        absent = {c for c in channels[MUX_CHANNELS:] if c not in fields}
        missing = [c for c in (*META_COLUMNS, *channels) if c not in fields and c not in absent]
        if missing:
            raise ValueError(f"{path}: missing columns {missing}")
        for line, row in enumerate(reader, start=2):
            try:
                participant = check_subject(row["participant_id"])
                posture = row["posture"].strip()
                label = POSTURE_NAMES.get(posture, posture)
                if label not in POSTURE_NAMES.values():
                    raise ValueError(f"unknown posture {posture!r}")
                second = int(row["second"])
                values = tuple(0 if c in absent else int(round(float(row[c]))) for c in channels)
                if not all(0 <= v <= ADC_MAX for v in values):
                    raise ValueError(f"values must be 0..{ADC_MAX}")
            except (ValueError, TypeError, AttributeError) as e:
                raise ValueError(f"{path}:{line}: {e}") from e
            key = (participant, row["session_id"], row["trial_id"])
            trials.setdefault(key, []).append((second, label, values))
    if not trials:
        raise ValueError(f"{path}: no rows")
    out = []
    for (participant, session, trial_id), rows in trials.items():
        labels = {label for _, label, _ in rows}
        if len(labels) != 1:
            raise ValueError(f"{path}: trial {trial_id} mixes postures {sorted(labels)}")
        rows.sort(key=lambda r: r[0])
        out.append(
            Trial(participant, session, trial_id, labels.pop(), tuple(v for _, _, v in rows))
        )
    return out


def by_participant(trials: list[Trial]) -> dict[str, list[Trial]]:
    out: dict[str, list[Trial]] = {}
    for t in trials:
        out.setdefault(t.participant, []).append(t)
    return out


def calibration_trials(trials: list[Trial]) -> list[Trial]:
    """Trials that stand in for Calibration: the reference posture (P0) of the participant's
    first session. The measured files have no separate Calibration."""
    first = min(t.session for t in trials)
    return [t for t in trials if t.session == first and t.label == "P0"]
