"""Train one model on all (or all but some) subjects and save it with its metadata."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import joblib
import sklearn

from posture_eval.data.dataset import Dataset, feature_columns
from posture_eval.models.zoo import make_model

SCHEMA_VERSION = 1  # of meta.json; the server-side artifact contract is not defined yet


def export_artifact(
    dataset: Dataset,
    input_config: str,
    model_name: str,
    out_dir: Path,
    exclude_subjects: tuple[str, ...] = (),
) -> Path:
    frame = dataset.frame[~dataset.frame["subject_id"].isin(exclude_subjects)]
    if frame.empty:
        raise ValueError("no training rows left after excluding subjects")
    cols = feature_columns(dataset, input_config)
    model = make_model(model_name).fit(frame[cols].to_numpy(dtype=float), frame["label"])
    out_dir.mkdir(parents=True, exist_ok=False)
    joblib.dump(model, out_dir / "model.joblib")
    meta = {
        "schema_version": SCHEMA_VERSION,
        "input_config": input_config,
        "model": model_name,
        "feature_columns": cols,
        "classes": [str(c) for c in model.classes_],
        "sklearn_version": sklearn.__version__,
        "trained_subjects": sorted(frame["subject_id"].unique()),
        "n_samples": int(len(frame)),
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    (out_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return out_dir
