"""Synthetic datasets for tests only. They are written to tmp dirs, never to datasets/."""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

from posture_eval.labels import LABELS

SEAT = [f"S{i:02d}" for i in range(1, 17)]
BACK = [f"B{i:02d}" for i in range(1, 7)]


def make_session(rng: np.random.Generator, subject_offset: np.ndarray, label: str, rows=30):
    """Each posture raises a different group of seat sensors; each subject has its own offset."""
    k = LABELS.index(label)
    base = np.full(16, 0.2) + subject_offset
    base[(k * 2) % 16 : (k * 2) % 16 + 3] += 0.4
    x = np.clip(base + rng.normal(0, 0.03, (rows, 16)), 0, 1)
    d = x - np.full(16, 0.2)
    left, right = x[:, [0, 1, 4, 5, 8, 9, 12, 13]].sum(1), x[:, [2, 3, 6, 7, 10, 11, 14, 15]].sum(1)
    front, back = x[:, :8].sum(1), x[:, 8:].sum(1)
    f1 = (left - right) / (left + right + 1e-6)
    f2 = (front - back) / (front + back + 1e-6)
    cols = {"t_ms": np.arange(rows) * 1000}
    cols.update({f"x_{s}": x[:, i] for i, s in enumerate(SEAT)})
    cols.update({f"x_{s}": np.full(rows, np.nan) for s in BACK})  # backrest not connected
    cols.update({f"d_{s}": d[:, i] for i, s in enumerate(SEAT)})
    cols.update({f"d_{s}": np.full(rows, np.nan) for s in BACK})
    cols.update({"f1": f1, "f2": f2, "f3": np.nan, "f4": np.nan, "f5": np.nan})
    cols.update({"df1": f1, "df2": f2, "df3": np.nan, "df4": np.nan, "df5": np.nan})
    return pd.DataFrame(cols)


@pytest.fixture
def make_manifest(tmp_path):
    def build(n_subjects=4, sessions_per_posture=2, seed=0) -> Path:
        rng = np.random.default_rng(seed)
        sessions = []
        for u in range(n_subjects):
            offset = rng.normal(0, 0.03, 16)
            for label in LABELS:
                for n in range(sessions_per_posture):
                    sid = f"U{u:02d}-{label}-{n}"
                    path = tmp_path / f"{sid}.csv"
                    make_session(rng, offset, label).to_csv(path, index=False)
                    sessions.append(
                        {
                            "session_id": sid,
                            "subject_id": f"U{u:02d}",
                            "label": label,
                            "file": path.name,
                            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                        }
                    )
        manifest = tmp_path / "manifest.yaml"
        manifest.write_text(yaml.safe_dump({"version": 1, "sessions": sessions}), encoding="utf-8")
        return manifest

    return build
