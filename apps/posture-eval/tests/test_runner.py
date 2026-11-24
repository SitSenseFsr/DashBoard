import json

import joblib
import pytest
import yaml

from posture_eval.data.dataset import load_dataset
from posture_eval.runner.artifact import export_artifact
from posture_eval.runner.cli import main
from posture_eval.runner.experiment import run_experiment, summary_rows, write_run

PROTOCOL = {
    "input_configs": ["A", "B", "C"],
    "models": ["svm", "knn", "decision_tree", "random_forest", "logistic_regression"],
    "split": {"type": "loso"},
}


def test_run_experiment_covers_every_combination(make_manifest):
    ds = load_dataset(make_manifest())
    results = run_experiment(ds, PROTOCOL)
    assert len(results) == 15
    assert {(r["input_config"], r["model"]) for r in results} == {
        (c, m) for c in "ABC" for m in PROTOCOL["models"]
    }
    for r in results:
        assert len(r["folds"]) == 4  # one fold per held-out subject
        assert r["pooled"]["accuracy"] > 1 / 6  # sanity: better than chance on separable data
    rows = summary_rows(results)
    assert [r["macro_f1"] for r in rows] == sorted((r["macro_f1"] for r in rows), reverse=True)


def test_holdout_split(make_manifest):
    ds = load_dataset(make_manifest())
    protocol = {
        **PROTOCOL,
        "models": ["decision_tree"],
        "input_configs": ["A"],
        "split": {"type": "holdout", "test_subjects": ["U03"]},
    }
    (r,) = run_experiment(ds, protocol)
    assert [f["fold"] for f in r["folds"]] == ["holdout"]
    assert sum(sum(row) for row in r["pooled"]["confusion_matrix"]) == 6 * 2 * 30


def test_unknown_split(make_manifest):
    ds = load_dataset(make_manifest(n_subjects=2))
    with pytest.raises(ValueError, match="unknown split"):
        run_experiment(ds, {**PROTOCOL, "split": {"type": "random"}})


def test_write_run(make_manifest, tmp_path):
    ds = load_dataset(make_manifest(n_subjects=3))
    protocol = {**PROTOCOL, "models": ["decision_tree"]}
    out = write_run(run_experiment(ds, protocol), protocol, tmp_path / "runs")
    assert (out / "results.csv").read_text().startswith("input_config,model")
    details = json.loads((out / "details.json").read_text())
    assert details["protocol"]["models"] == ["decision_tree"]


def test_export_artifact_roundtrip(make_manifest, tmp_path):
    ds = load_dataset(make_manifest())
    out = export_artifact(ds, "C", "random_forest", tmp_path / "art", exclude_subjects=("U03",))
    meta = json.loads((out / "meta.json").read_text())
    assert meta["trained_subjects"] == ["U00", "U01", "U02"]
    assert meta["classes"] == ["P0", "P1", "P2", "P3", "P4", "P5"]
    assert len(meta["feature_columns"]) == 36
    model = joblib.load(out / "model.joblib")
    pred = model.predict(ds.frame[meta["feature_columns"]].head(3).to_numpy(dtype=float))
    assert len(pred) == 3
    with pytest.raises(FileExistsError):
        export_artifact(ds, "C", "random_forest", out)


def test_export_without_any_training_rows(make_manifest, tmp_path):
    ds = load_dataset(make_manifest(n_subjects=2))
    with pytest.raises(ValueError, match="no training rows"):
        export_artifact(ds, "A", "svm", tmp_path / "x", exclude_subjects=("U00", "U01"))


def test_cli_run_and_error_exit(make_manifest, tmp_path, capsys):
    manifest = make_manifest(n_subjects=3)
    protocol = tmp_path / "p.yaml"
    protocol.write_text(yaml.safe_dump({**PROTOCOL, "models": ["decision_tree"]}), encoding="utf-8")
    main(["run", str(protocol), "--manifest", str(manifest), "--runs-dir", str(tmp_path / "runs")])
    assert "saved:" in capsys.readouterr().out
    with pytest.raises(SystemExit, match="error:"):
        main(["run", str(protocol), "--manifest", str(tmp_path / "missing.yaml")])


def test_export_scores_the_model_on_excluded_measured_subjects(make_manifest, tmp_path):
    ds = load_dataset(make_manifest(n_subjects=4))
    out = export_artifact(ds, "B", "decision_tree", tmp_path / "a", exclude_subjects=("U03",))
    ev = json.loads((out / "meta.json").read_text())["evaluation"]
    assert ev["test_subjects"] == ["U03"] and ev["n_samples"] == 6 * 2 * 30
    assert 0 <= ev["accuracy"] <= 1 and set(ev["recall"]) == {"P0", "P1", "P2", "P3", "P4", "P5"}
    out = export_artifact(ds, "B", "decision_tree", tmp_path / "b")
    assert json.loads((out / "meta.json").read_text())["evaluation"] is None


def test_cli_export_all_writes_one_folder_per_model(make_manifest, tmp_path, capsys):
    manifest = make_manifest(n_subjects=3)
    main(
        [
            "export",
            "--input-config",
            "B",
            "--model",
            "all",
            "--out",
            str(tmp_path / "models"),
            "--manifest",
            str(manifest),
            "--exclude-subject",
            "U02",
        ]
    )
    assert capsys.readouterr().out.count("saved:") == 5
    assert sorted(p.name for p in (tmp_path / "models").iterdir()) == [
        "decision_tree-B",
        "knn-B",
        "logistic_regression-B",
        "random_forest-B",
        "svm-B",
    ]
    meta = json.loads((tmp_path / "models" / "svm-B" / "meta.json").read_text())
    assert meta["evaluation"]["test_subjects"] == ["U02"]
