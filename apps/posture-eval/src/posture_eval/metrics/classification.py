"""Accuracy, Macro F1, per-class precision/recall/F1, confusion matrix."""

from __future__ import annotations

from collections.abc import Sequence

from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support

from posture_eval.labels import LABELS


def evaluate(y_true: Sequence[str], y_pred: Sequence[str]) -> dict:
    """Metrics over the classes that occur in ``y_true``.

    Macro F1 averages only those classes, so a fold that lacks a posture is not penalized
    for it. The confusion matrix always uses all LABELS in fixed order (rows = true).
    """
    present = [c for c in LABELS if c in set(y_true)]
    p, r, f, support = precision_recall_fscore_support(
        y_true, y_pred, labels=present, zero_division=0
    )
    return {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "macro_f1": float(f.mean()),
        "per_class": {
            c: {"precision": float(p[i]), "recall": float(r[i]), "f1": float(f[i]),
                "support": int(support[i])}
            for i, c in enumerate(present)
        },
        "labels": LABELS,
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=LABELS).tolist(),
    }
