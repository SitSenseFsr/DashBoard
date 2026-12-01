"""Posture classifiers the server can decide with: the interim rules, and scikit-learn models
exported by ``posture-eval export`` (contracts/model-artifact.md).

One classifier is active at a time (``SeatMonitor.model_id``). Each gives one raw decision per
seated second; the 5-vote majority, deviation time and alerts stay the same for all of them.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from posture_server.baseline.model import Baseline
from posture_server.features.vector import feature_row
from posture_server.posture.cnn import ARCHS, HeatmapCnn
from posture_server.posture.rules import classify
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import SensorLayout

log = logging.getLogger(__name__)

RULES_ID = "rules"
MODEL_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
# P0..P5 (상세설계서 4.1 표 8), and leg crossing from the 13-sensor seat models
# (posture-eval seat13): XR = right leg over the left, XL = left over the right.
# Like P1..P5 they count as deviation.
POSTURE_IDS = ("P0", "P1", "P2", "P3", "P4", "P5", "XR", "XL")


@dataclass(frozen=True)
class Evaluation:
    """How the model did on measured subjects kept out of its training (meta.json)."""

    accuracy: float
    macro_f1: float
    n_samples: int
    test_subjects: int
    recall: dict[str, float]  # posture id -> recall


@dataclass(frozen=True)
class ModelInfo:
    id: str  # "rules", or the artifact folder name
    kind: str  # "rules" | "sklearn" | "cnn"
    name: str  # "rules", "random_forest", "svm", ...
    input_config: str | None = None  # "A" | "B" | "C"
    n_features: int | None = None
    classes: tuple[str, ...] = ()
    n_samples: int | None = None
    trained_subjects: int | None = None
    created_at: str | None = None
    evaluation: Evaluation | None = None
    # True when the input has baseline-relative columns (d_*, df*) or the decision is the
    # baseline-relative rules: a personal Baseline changes (and usually improves) the decision.
    uses_baseline: bool = True
    # True when it cannot decide for a sitter without a personal Baseline. The server clears it
    # for every classifier when a standard Baseline is loaded (baseline/standard.py).
    needs_baseline: bool = True
    # Same held-out people judged with the standard Baseline instead of their own upright
    # (meta.json "evaluation_without_baseline"). For a model that does not use a Baseline it
    # is ``evaluation``.
    evaluation_without_baseline: Evaluation | None = None


@dataclass(frozen=True)
class Inference:
    """One second's raw decision, before the majority vote."""

    model_id: str
    prediction: str
    proba: dict[str, float] | None  # class -> probability; None when the classifier has none


class Classifier(Protocol):
    info: ModelInfo

    def infer(
        self, s: SecondSummary, baseline: Baseline | None, layout: SensorLayout
    ) -> Inference | None:
        """Decision for one seated second, or None when it cannot be judged.

        ``baseline`` is the sitter's own or the standard one; None only when
        ``info.needs_baseline`` is False."""


class RulesClassifier:
    """Baseline-relative f1/f2 thresholds (posture/rules.py). No probabilities, no P5."""

    info = ModelInfo(RULES_ID, "rules", "rules", classes=("P0", "P1", "P2", "P3", "P4"))

    def infer(
        self, s: SecondSummary, baseline: Baseline | None, layout: SensorLayout
    ) -> Inference | None:
        if baseline is None:
            return None
        prediction = classify(s, baseline)
        return None if prediction is None else Inference(RULES_ID, prediction, None)


class SklearnClassifier:
    def __init__(self, info: ModelInfo, model: Any, columns: list[str]) -> None:
        self.info = info
        self._model = model
        self._columns = columns

    def infer(
        self, s: SecondSummary, baseline: Baseline | None, layout: SensorLayout
    ) -> Inference | None:
        if not s.seated or s.frames == 0:
            return None
        row = feature_row(s, baseline, layout)
        x = [[row[c] for c in self._columns]]
        if any(v is None for v in x[0]):
            return None
        proba = None
        if hasattr(self._model, "predict_proba"):
            p = self._model.predict_proba(x)[0]
            proba = {str(c): float(v) for c, v in zip(self._model.classes_, p, strict=True)}
            prediction = max(proba, key=proba.__getitem__)
        else:
            prediction = str(self._model.predict(x)[0])
        return Inference(self.info.id, prediction, proba)


def available_columns(layout: SensorLayout) -> set[str]:
    """Feature columns ``feature_row`` can fill with this layout (wired sensors, f1, f2)."""
    cols = {"f1", "f2", "df1", "df2"}
    for sensor in (*layout.seat.sensors, *layout.back.sensors):
        if sensor.channel is not None:
            cols |= {f"x_{sensor.id}", f"d_{sensor.id}"}
    return cols


def _evaluation(meta: dict[str, Any], key: str = "evaluation") -> Evaluation | None:
    """``meta.json`` ``key``, or None when it is missing or not in the expected shape."""
    ev = meta.get(key)
    try:
        subjects = ev["test_subjects"]
        return Evaluation(
            accuracy=float(ev["accuracy"]),
            macro_f1=float(ev["macro_f1"]),
            n_samples=int(ev["n_samples"]),
            test_subjects=len(subjects) if isinstance(subjects, list) else int(subjects),
            recall={str(k): float(v) for k, v in ev.get("recall", {}).items()},
        )
    except (KeyError, TypeError, ValueError):
        return None


def load_model(folder: Path, layout: SensorLayout) -> SklearnClassifier:
    """Read ``model.joblib`` (or a heatmap CNN's ``model.npz``) + ``meta.json``. Raises
    ValueError when the server cannot use it.

    ``joblib.load`` runs code from the file: only point the server at folders you made.
    ``model.npz`` holds plain arrays and is read without pickle (posture/cnn.py).
    """
    import joblib
    import sklearn

    if not MODEL_ID_PATTERN.fullmatch(folder.name):
        raise ValueError("folder name must be letters, digits, '_', '.' or '-'")
    try:
        meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        columns = [str(c) for c in meta["feature_columns"]]
        classes = tuple(str(c) for c in meta["classes"])
    except (OSError, KeyError, TypeError, json.JSONDecodeError) as e:
        raise ValueError(f"meta.json: {e}") from e
    missing = sorted(set(columns) - available_columns(layout))
    if missing:
        raise ValueError(f"needs features this server cannot compute: {missing[:5]}")
    unknown = sorted(set(classes) - set(POSTURE_IDS))
    if not classes or unknown:
        raise ValueError(f"classes must be posture ids {POSTURE_IDS}, got {classes}")
    if (folder / "model.npz").exists():
        model: Any = _load_cnn(folder, meta, list(classes), len(columns))
    else:
        trained_with = meta.get("sklearn_version")
        if trained_with != sklearn.__version__:
            log.warning(
                "model %s was saved with scikit-learn %s, this server has %s",
                folder.name,
                trained_with,
                sklearn.__version__,
            )
        model = joblib.load(folder / "model.joblib")
    if [str(c) for c in getattr(model, "classes_", [])] != list(classes):
        raise ValueError("meta.json classes do not match the model")
    subjects = meta.get("trained_subjects")
    uses_baseline = any(c.startswith(("d_", "df")) for c in columns)
    evaluation = _evaluation(meta)
    info = ModelInfo(
        id=folder.name,
        kind="cnn" if isinstance(model, HeatmapCnn) else "sklearn",
        name=str(meta.get("model", folder.name)),
        input_config=meta.get("input_config"),
        n_features=len(columns),
        classes=classes,
        n_samples=meta.get("n_samples"),
        trained_subjects=len(subjects) if isinstance(subjects, list) else None,
        created_at=meta.get("created_at"),
        evaluation=evaluation,
        uses_baseline=uses_baseline,
        needs_baseline=uses_baseline,
        evaluation_without_baseline=(
            _evaluation(meta, "evaluation_without_baseline") if uses_baseline else evaluation
        ),
    )
    return SklearnClassifier(info, model, columns)


def _load_cnn(folder: Path, meta: dict[str, Any], classes: list[str], n_columns: int) -> Any:
    import numpy as np

    if meta.get("arch") not in ARCHS:
        raise ValueError(f"unknown CNN arch {meta.get('arch')!r}; this server knows {ARCHS}")
    with np.load(folder / "model.npz", allow_pickle=False) as z:
        arrays = {k: z[k] for k in z.files}
    return HeatmapCnn(arrays, classes, n_columns)


def load_models(models_dir: Path, layout: SensorLayout) -> dict[str, Classifier]:
    """Every usable artifact folder under ``models_dir``, by id. Bad ones are logged and skipped."""
    found: dict[str, Classifier] = {}
    for folder in sorted(p for p in models_dir.iterdir() if p.is_dir()):
        if not any((folder / f).is_file() for f in ("model.joblib", "model.npz")):
            continue
        try:
            found[folder.name] = load_model(folder, layout)
            log.info("model %s loaded", folder.name)
        except Exception as e:  # noqa: BLE001 - one bad artifact must not stop the server
            log.warning("model %s skipped: %s", folder.name, e)
    return found
