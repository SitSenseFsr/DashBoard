"""Standard Baseline for the 13-sensor seat: the typical upright of the training people, which
posture-server uses for a sitter who has not calibrated yet (``standard-baseline.json`` in the
models folder, contracts/model-artifact.md).

Per person the upright reference is the same as in training (``seat13.reference``: mean of the
first 3 s of ``P0_upright``); the standard is the median over people, per sensor, so one
unusual person or a dead channel does not pull it.

``evaluate_models`` then fills ``meta.json`` ``evaluation_without_baseline`` of every model
folder that uses the Baseline (``d_`` columns): the held-out people judged against the standard
instead of their own upright.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
from sklearn.metrics import accuracy_score, f1_score

from posture_eval.seat13 import CHANNELS, CLASS_ORDER, Recording, reference, samples

FILE = "standard-baseline.json"


def _sensor_ids(layout: dict) -> dict[int, str]:
    ids = {s["channel"]: s["id"] for s in layout["seat"]["sensors"] if s.get("channel") is not None}
    missing = [c for c in CHANNELS if c not in ids]
    if missing:
        raise ValueError(f"layout has no seat sensor on channels {missing}")
    return ids


def standard_reference(recordings: dict[str, Recording]) -> np.ndarray:
    """Median of the people's upright references (13 channels, 0~1)."""
    if not recordings:
        raise ValueError("no recordings")
    return np.median([reference(r["P0_upright"]) for r in recordings.values()], axis=0)


def write_standard(recordings: dict[str, Recording], layout: dict, out: Path) -> np.ndarray:
    ref = standard_reference(recordings)
    ids = _sensor_ids(layout)
    body = {
        "schema_version": 1,
        "source": "seat13",
        "method": "median over people of the mean of the first 3 s of P0_upright",
        "subjects": sorted(recordings),
        "sensor_mean": {ids[c]: round(float(v), 5) for c, v in zip(CHANNELS, ref, strict=True)},
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    out.write_text(json.dumps(body, ensure_ascii=False, indent=2), encoding="utf-8")
    return ref


def _predictor(folder: Path, meta: dict):
    """Rows in ``meta.feature_columns`` order -> predicted classes."""
    if (folder / "model.npz").exists():
        from posture_eval import seat13_cnn as cnn

        with np.load(folder / "model.npz", allow_pickle=False) as z:
            arrays = {k: z[k] for k in z.files}
        op = arrays.pop("heatmap")
        n = len(CHANNELS)
        classes = list(meta["classes"])

        def predict(rows: np.ndarray) -> list[str]:
            size = int(round(np.sqrt(op.shape[0])))
            maps = rows.reshape(len(rows), -1, n) @ op.T
            images = maps.reshape(len(rows), -1, size, size).astype(np.float32)
            return cnn.predict(arrays, classes, images)

        return predict
    model = joblib.load(folder / "model.joblib")
    return lambda rows: [str(p) for p in model.predict(rows)]


def evaluate_models(
    models_dir: Path, tests: dict[str, Recording], ref: np.ndarray, layout: dict
) -> dict[str, float]:
    """Fill ``evaluation_without_baseline`` of each model folder that uses ``d_`` columns.
    Returns folder name -> accuracy (mean over the test people)."""
    ids = _sensor_ids(layout)
    index = {ids[c]: i for i, c in enumerate(CHANNELS)}
    n = len(CHANNELS)
    data = {s: samples(r) for s, r in tests.items()}
    done: dict[str, float] = {}
    for folder in sorted(p for p in models_dir.iterdir() if p.is_dir()):
        meta_path = folder / "meta.json"
        if not meta_path.is_file():
            continue
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        columns = meta.get("feature_columns", [])
        if not any(c.startswith("d_") for c in columns):
            continue
        if any(c.split("_", 1)[1] not in index for c in columns):
            continue  # not a seat13 model
        predict = _predictor(folder, meta)
        accs, f1s, n_samples = [], [], 0
        hits: dict[str, list[bool]] = {}
        for x_d, y in data.values():
            x = x_d[:, :n]
            d = x - ref
            rows = np.column_stack(
                [(x if c.startswith("x_") else d)[:, index[c.split("_", 1)[1]]] for c in columns]
            )
            pred = predict(rows)
            present = [c for c in CLASS_ORDER if c in set(y)]
            accs.append(float(accuracy_score(y, pred)))
            f1s.append(float(f1_score(y, pred, labels=present, average="macro")))
            n_samples += len(y)
            for p, t in zip(pred, y, strict=True):
                hits.setdefault(t, []).append(p == t)
        meta["evaluation_without_baseline"] = {
            "test_subjects": sorted(tests),
            "n_samples": n_samples,
            "accuracy": round(float(np.mean(accs)), 4),
            "macro_f1": round(float(np.mean(f1s)), 4),
            "recall": {c: round(float(np.mean(hits[c])), 4) for c in CLASS_ORDER if c in hits},
            "method": "holdout, standard baseline instead of the person's own upright",
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        done[folder.name] = meta["evaluation_without_baseline"]["accuracy"]
    return done
