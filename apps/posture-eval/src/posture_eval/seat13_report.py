"""One JSON of the 13-sensor seat results for the dashboard's 분류 모델 screen (``seat13-report``).

Inputs are ``seat13 --out`` run files and a ``seat13 --save`` model trained on fewer people. The
output holds only anonymous IDs and aggregates, so it can be committed; never put recording paths
in it.
"""

from __future__ import annotations

import numpy as np

from posture_eval.seat13 import CLASS_ORDER, WINDOW, Recording, feature_columns, samples

MAIN_MODEL = "random_forest"  # per-posture, per-person and confusion detail
FRAME_HZ = 20


def _r4(v) -> float:
    return round(float(v), 4)


def _rf_folds(run: dict) -> list[dict]:
    return [r for r in run["folds"] if r["model"] == MAIN_MODEL]


def _summed_confusion(run: dict) -> np.ndarray:
    return np.sum([r["confusion_matrix"] for r in _rf_folds(run)], axis=0)


def _recall(run: dict) -> dict[str, float]:
    cm = _summed_confusion(run)
    return {c: _r4(cm[i, i] / cm[i].sum()) for i, c in enumerate(CLASS_ORDER)}


def _settings(runs: list[dict]) -> list[dict]:
    """(model, augmented) -> the LOSO mean of each run (one per augment seed), in input order."""
    out: dict[tuple[str, bool], dict] = {}
    for run in runs:
        by_model: dict[str, list[dict]] = {}
        for r in run["folds"]:
            by_model.setdefault(r["model"], []).append(r)
        for model, rows in by_model.items():
            augmented = run["augment"] is not None
            s = out.setdefault((model, augmented), {
                "model": model, "augment": augmented, "accuracy": [], "macroF1": [],
            })
            s["accuracy"].append(_r4(np.mean([r["accuracy"] for r in rows])))
            s["macroF1"].append(_r4(np.mean([r["macro_f1"] for r in rows])))
    return list(out.values())


def transfer_accuracy(artifact: dict, recordings: dict[str, Recording]) -> dict[str, float]:
    """Accuracy of a saved model on each person's real recording (0.5 s windows)."""
    cols = feature_columns(artifact["input_config"])
    out = {}
    for sid, rec in recordings.items():
        x, y = samples(rec)
        pred = artifact["estimator"].predict(x[:, cols])
        out[sid] = float(np.mean([p == t for p, t in zip(pred, y, strict=True)]))
    return out


def build_report(noaug: dict, aug: list[dict], transfer: dict[str, float],
                 trained_on: list[str], date: str) -> dict:
    """``aug[0]`` gives the detail (recall, per person, confusion, the 8-person transfer side)."""
    for run in [noaug, *aug]:
        if run["classes"] != CLASS_ORDER:
            raise ValueError(f"run classes {run['classes']} differ from {CLASS_ORDER}")
    detail = aug[0]
    subjects = [r["held_out"] for r in _rf_folds(noaug)]
    acc_noaug = {r["held_out"]: r["accuracy"] for r in _rf_folds(noaug)}
    acc_aug = {r["held_out"]: r["accuracy"] for r in _rf_folds(detail)}
    unknown = sorted(set(transfer) - set(subjects))
    if unknown:
        raise ValueError(f"transfer IDs {unknown} are not in the runs")
    tested = [s for s in subjects if s in transfer]
    cm = _summed_confusion(detail)
    window_s = WINDOW / FRAME_HZ
    windows_per_posture = int(cm.sum()) / (len(subjects) * len(CLASS_ORDER))
    return {
        "date": date,
        "subjects": subjects,
        "classes": CLASS_ORDER,
        "protocol": {
            "postures": len(CLASS_ORDER),
            "secondsPerPosture": round(windows_per_posture * window_s),
            "windowSeconds": window_s,
            "inputConfig": detail["input_config"],
        },
        "settings": _settings([noaug, *aug]),
        "recall": {"noAugment": _recall(noaug), "augment": _recall(detail)},
        "perSubject": [
            {"id": s, "noAugment": _r4(acc_noaug[s]), "augment": _r4(acc_aug[s])}
            for s in subjects
        ],
        "confusion": cm.tolist(),
        "transfer": {
            "trainedOn": trained_on,
            "testedOn": tested,
            "fewerPeople": _r4(np.mean([transfer[s] for s in tested])),
            "allPeople": _r4(np.mean([acc_aug[s] for s in tested])),
            "perSubject": [
                {"id": s, "fewerPeople": _r4(transfer[s]), "allPeople": _r4(acc_aug[s])}
                for s in tested
            ],
        },
    }
