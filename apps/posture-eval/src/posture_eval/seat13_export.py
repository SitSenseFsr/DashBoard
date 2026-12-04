"""Turn a ``seat13 --save`` model into a posture-server model folder (``model.joblib`` +
``meta.json``, contracts/model-artifact.md) so ``serve --models-dir`` can decide with it.

The server builds one row per seated second: ``x_<sensor>`` is that second's norm (median / 4095)
and ``d_<sensor>`` is it minus the user's Baseline (the calibrated upright). ``seat13`` trains on
the same quantities from 0.5 s windows against the first 3 s of the upright recording, so the
columns map one to one: channel k -> the sensor wired to C<k> in the layout. Classes keep
``XR``/``XL`` (leg crossed right/left); the server accepts them next to P0..P5.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
import sklearn

from posture_eval.runner.artifact import SCHEMA_VERSION

APPS = Path(__file__).resolve().parents[3]
DEFAULT_LAYOUT = APPS / "posture-server/seeds/sensor_layout_seat13.json"


def server_columns(channels: list[int], layout: dict, input_config: str) -> list[str]:
    """``x_<id>`` then ``d_<id>`` in the model's channel order (``feature_columns`` slices)."""
    ids = {s["channel"]: s["id"] for s in layout["seat"]["sensors"] if s.get("channel") is not None}
    missing = [c for c in channels if c not in ids]
    if missing:
        raise ValueError(f"layout has no seat sensor on channels {missing}")
    x = [f"x_{ids[c]}" for c in channels]
    d = [f"d_{ids[c]}" for c in channels]
    return {"A": x, "B": d, "C": x + d}[input_config]


def loso_evaluation(run: dict, model: str) -> dict:
    """meta.json ``evaluation`` from a ``seat13 --out`` JSON: pooled over the held-out people."""
    folds = [f for f in run["folds"] if f["model"] == model]
    if not folds:
        raise ValueError(f"no {model} folds in the run")
    cm = np.sum([f["confusion_matrix"] for f in folds], axis=0)
    classes = run["classes"]
    recall = {
        c: round(float(cm[i, i] / cm[i].sum()), 4) for i, c in enumerate(classes) if cm[i].sum()
    }
    return {
        "test_subjects": [f["held_out"] for f in folds],
        "n_samples": int(cm.sum()),
        "accuracy": round(float(np.mean([f["accuracy"] for f in folds])), 4),
        "macro_f1": round(float(np.mean([f["macro_f1"] for f in folds])), 4),
        "recall": recall,
        "method": run.get("split", "leave-one-subject-out"),
    }


def export_seat13(
    saved_path: Path,
    out_dir: Path,
    *,
    layout_path: Path = DEFAULT_LAYOUT,
    loso_run: Path | None = None,
    subjects: list[str] | None = None,
) -> Path:
    saved = joblib.load(saved_path)
    layout = json.loads(layout_path.read_text(encoding="utf-8"))
    estimator = saved["estimator"]
    columns = server_columns(saved["channels"], layout, saved["input_config"])
    if getattr(estimator, "n_features_in_", len(columns)) != len(columns):
        raise ValueError("model inputs do not match the layout columns")
    evaluation = None
    if loso_run is not None:
        run = json.loads(loso_run.read_text(encoding="utf-8"))
        evaluation = loso_evaluation(run, saved["model"])
    out_dir.mkdir(parents=True, exist_ok=False)
    joblib.dump(estimator, out_dir / "model.joblib")
    meta = {
        "schema_version": SCHEMA_VERSION,
        "input_config": saved["input_config"],
        "model": saved["model"],
        "feature_columns": columns,
        "classes": [str(c) for c in estimator.classes_],
        "sklearn_version": sklearn.__version__,
        "trained_subjects": subjects or [f"S{i + 1}" for i in range(saved["n_subjects"])],
        "n_samples": int(saved["n_train"]),
        "evaluation": evaluation,
        "source": "seat13",
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    (out_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return out_dir
