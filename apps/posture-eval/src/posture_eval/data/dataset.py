"""Load per-second feature CSVs listed in ``datasets/manifest.yaml``.

The CSVs are produced by posture-server's ``export-features``. This module only reads them;
it never recomputes features (see README, "하지 않는 일").
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path

import pandas as pd
import yaml

from posture_eval.labels import LABELS

CURRENT_RE = re.compile(r"^(x_.+|f\d+)$")  # current sensor values, current pressure features
DELTA_RE = re.compile(r"^(d_.+|df\d+)$")  # change from the subject's Baseline
INPUT_CONFIGS = {"A": (CURRENT_RE,), "B": (DELTA_RE,), "C": (CURRENT_RE, DELTA_RE)}
META_COLUMNS = ["subject_id", "session_id", "label"]


@dataclass(frozen=True)
class Dataset:
    frame: pd.DataFrame  # META_COLUMNS + every feature column found in the CSVs

    @property
    def subjects(self) -> list[str]:
        return sorted(self.frame["subject_id"].unique())


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_dataset(manifest_path: str | Path) -> Dataset:
    """Read the manifest and the CSVs it lists. Raises ValueError on any inconsistency."""
    manifest_path = Path(manifest_path)
    manifest = yaml.safe_load(manifest_path.read_text(encoding="utf-8")) or {}
    sessions = manifest.get("sessions") or []
    if not sessions:
        raise ValueError(f"{manifest_path}: no sessions listed")

    frames = []
    for s in sessions:
        missing = {"session_id", "subject_id", "label", "file"} - s.keys()
        if missing:
            raise ValueError(f"session {s.get('session_id', '?')}: missing {sorted(missing)}")
        if s["label"] not in LABELS:
            raise ValueError(f"session {s['session_id']}: unknown label {s['label']!r}")
        path = manifest_path.parent / s["file"]
        if not path.is_file():
            raise ValueError(f"session {s['session_id']}: file not found: {path}")
        if "sha256" in s and s["sha256"] != _sha256(path):
            raise ValueError(f"session {s['session_id']}: sha256 mismatch for {path}")
        df = pd.read_csv(path)
        df.insert(0, "label", s["label"])
        df.insert(0, "session_id", s["session_id"])
        df.insert(0, "subject_id", s["subject_id"])
        frames.append(df)
    return Dataset(pd.concat(frames, ignore_index=True))


def feature_columns(dataset: Dataset, config: str) -> list[str]:
    """Columns of input configuration A, B or C, in file order.

    Columns that are empty in the whole dataset (e.g. backrest sensors not connected) are
    dropped so the same code trains on the 16 seat sensors alone. A column that is only
    partly empty is an error: it would silently distort training.
    """
    if config not in INPUT_CONFIGS:
        raise ValueError(f"unknown input config {config!r}; use one of {sorted(INPUT_CONFIGS)}")
    frame = dataset.frame
    cols = [
        c
        for c in frame.columns
        if c not in META_COLUMNS and any(p.match(c) for p in INPUT_CONFIGS[config])
    ]
    empty = [c for c in cols if frame[c].isna().all()]
    kept = [c for c in cols if c not in empty]
    partial = [c for c in kept if frame[c].isna().any()]
    if partial:
        raise ValueError(f"columns with some missing values: {partial}")
    if not kept:
        raise ValueError(f"input config {config}: no usable columns")
    return kept
