"""Run an input-config x model comparison with a subject-wise split."""

from __future__ import annotations

import csv
import json
from datetime import datetime
from pathlib import Path

import numpy as np

from posture_eval.augment.weight import is_synthetic
from posture_eval.data.dataset import Dataset, feature_columns
from posture_eval.metrics.classification import evaluate
from posture_eval.models.zoo import make_model
from posture_eval.splits.subjects import holdout, leave_one_subject_out


def _folds(dataset: Dataset, split: dict):
    """Yield ``(name, train_idx, test_idx)`` for the protocol's split."""
    subjects = dataset.frame["subject_id"].to_numpy()
    kind = split.get("type")
    if kind == "loso":
        # A synthetic (augmented) subject is never the one held out: it only adds training rows.
        measured = 0
        for held_out, train, test in leave_one_subject_out(subjects):
            if not is_synthetic(held_out):
                measured += 1
                yield held_out, train, test
        if measured == 0:
            raise ValueError("every subject is synthetic; nothing measured to test on")
    elif kind == "holdout":
        test_subjects = split.get("test_subjects", [])
        synthetic = sorted(s for s in test_subjects if is_synthetic(s))
        if synthetic:
            raise ValueError(f"synthetic subjects cannot be test subjects: {synthetic}")
        train, test = holdout(subjects, test_subjects)
        yield "holdout", train, test
    else:
        raise ValueError(f"unknown split type {kind!r}; use 'loso' or 'holdout'")


def run_experiment(dataset: Dataset, protocol: dict) -> list[dict]:
    """One result per (input config, model). Predictions of all folds are pooled for the
    headline metrics; per-fold accuracy and Macro F1 are kept to see subject-to-subject spread."""
    frame = dataset.frame
    y = frame["label"].to_numpy()
    results = []
    for config in protocol["input_configs"]:
        cols = feature_columns(dataset, config)
        X = frame[cols].to_numpy(dtype=float)
        for name in protocol["models"]:
            y_true: list[str] = []
            y_pred: list[str] = []
            folds = []
            for fold, train, test in _folds(dataset, protocol["split"]):
                model = make_model(name).fit(X[train], y[train])
                pred = model.predict(X[test])
                m = evaluate(y[test], pred)
                folds.append({"fold": fold, "accuracy": m["accuracy"], "macro_f1": m["macro_f1"]})
                y_true.extend(y[test])
                y_pred.extend(pred)
            results.append(
                {
                    "input_config": config,
                    "model": name,
                    "n_features": len(cols),
                    "n_samples": int(len(frame)),
                    "pooled": evaluate(y_true, y_pred),
                    "folds": folds,
                }
            )
    return results


def summary_rows(results: list[dict]) -> list[dict]:
    """Table rows sorted by pooled Macro F1 (the selection metric, design doc 4.2.2)."""
    rows = [
        {
            "input_config": r["input_config"],
            "model": r["model"],
            "n_features": r["n_features"],
            "macro_f1": round(r["pooled"]["macro_f1"], 4),
            "accuracy": round(r["pooled"]["accuracy"], 4),
            "macro_f1_fold_std": round(float(np.std([f["macro_f1"] for f in r["folds"]])), 4),
        }
        for r in results
    ]
    return sorted(rows, key=lambda row: row["macro_f1"], reverse=True)


def write_run(results: list[dict], protocol: dict, runs_dir: Path) -> Path:
    """Write ``results.csv`` and ``details.json`` under ``runs_dir/<timestamp>/``."""
    out = runs_dir / datetime.now().strftime("%Y%m%d-%H%M%S")
    out.mkdir(parents=True, exist_ok=False)
    rows = summary_rows(results)
    with (out / "results.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    (out / "details.json").write_text(
        json.dumps({"protocol": protocol, "results": results}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return out
