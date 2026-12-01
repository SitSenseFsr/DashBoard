"""Trained classifiers: loading artifacts, switching the active one, what the stream reports."""

import json

import joblib
import pytest
from fastapi.testclient import TestClient
from sklearn.tree import DecisionTreeClassifier

from posture_server.adapters.http import messages
from posture_server.adapters.http.app import create_app
from posture_server.adapters.mock.source import MockSource
from posture_server.baseline.model import compute_baseline
from posture_server.baseline.standard import STANDARD_BASELINE_FILE, load_standard_baseline
from posture_server.posture.model import RULES_ID, load_model, load_models
from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.layout import load_layout

LAYOUT = load_layout()
SEAT_IDS = [s.id for s in LAYOUT.seat.sensors]
COLUMNS = [f"d_{s}" for s in SEAT_IDS] + ["df1", "df2"]
T0 = 1_762_000_000_000


def second(left: int, right: int):
    """All left-column sensors at ``left``, right-column sensors at ``right`` (ADC)."""
    raw = tuple(left if s.col < 2 else right for s in LAYOUT.seat.sensors)
    return summarize_second([raw] * 20, LAYOUT.seat, 16, 0.6)


def make_artifact(folder, classes=("P0", "P3"), columns=COLUMNS, **meta):
    """A tiny tree: left heavier than at Baseline (df1 > 0.2) means P3."""
    folder.mkdir(parents=True)
    x = [[0.0] * len(columns), [0.0] * len(columns)]
    x[1][columns.index("df1")] = 0.4
    model = DecisionTreeClassifier(random_state=0).fit(x, list(classes))
    joblib.dump(model, folder / "model.joblib")
    body = {
        "model": "decision_tree",
        "input_config": "B",
        "feature_columns": columns,
        "classes": list(classes),
        "sklearn_version": "0",
        "n_samples": 2,
        "trained_subjects": ["U01", "AUG-W050-01"],
        "created_at": "2026-11-24T00:00:00+00:00",
    }
    (folder / "meta.json").write_text(json.dumps({**body, **meta}), encoding="utf-8")
    return folder


def test_loaded_model_classifies_with_probabilities(tmp_path):
    clf = load_model(make_artifact(tmp_path / "tree-B"), LAYOUT)
    assert (clf.info.id, clf.info.name, clf.info.input_config) == ("tree-B", "decision_tree", "B")
    assert (clf.info.n_features, clf.info.trained_subjects) == (18, 2)
    baseline = compute_baseline(1, [second(2000, 2000)] * 3, LAYOUT.seat)
    upright = clf.infer(second(2000, 2000), baseline, LAYOUT)
    leaning = clf.infer(second(3200, 800), baseline, LAYOUT)
    assert (upright.prediction, leaning.prediction) == ("P0", "P3")
    assert leaning.proba == {"P0": 0.0, "P3": 1.0}
    assert clf.infer(second(0, 0), baseline, LAYOUT) is None  # empty chair


def test_evaluation_from_meta_reaches_the_api_body(tmp_path):
    ev = {
        "test_subjects": ["U07", "U08"],
        "n_samples": 400,
        "accuracy": 0.9,
        "macro_f1": 0.88,
        "recall": {"P0": 1.0, "P3": 0.8},
    }
    info = load_model(make_artifact(tmp_path / "scored", evaluation=ev), LAYOUT).info
    assert (info.evaluation.accuracy, info.evaluation.test_subjects) == (0.9, 2)
    assert messages.model_body(info)["evaluation"] == {
        "accuracy": 0.9,
        "macroF1": 0.88,
        "nSamples": 400,
        "testSubjects": 2,
        "recall": {"P0": 1.0, "P3": 0.8},
    }
    plain = load_model(make_artifact(tmp_path / "plain", evaluation={"oops": 1}), LAYOUT).info
    assert plain.evaluation is None and messages.model_body(plain)["evaluation"] is None


def test_the_chosen_model_is_remembered_in_the_database(tmp_path):
    from posture_server.adapters.db.store import Store

    classifiers = load_models(make_artifact(tmp_path / "models" / "tree-B").parent, LAYOUT)
    source = MockSource(LAYOUT.seat, 16, seed=1)
    db = tmp_path / "s.db"
    first = create_app(source, LAYOUT, 16, 0.6, Store(db, LAYOUT), classifiers=classifiers)
    assert first.state.monitor.model_id == RULES_ID
    first.state.monitor.set_model("tree-B")
    again = create_app(source, LAYOUT, 16, 0.6, Store(db, LAYOUT), classifiers=classifiers)
    assert again.state.monitor.model_id == "tree-B"
    gone = create_app(source, LAYOUT, 16, 0.6, Store(db, LAYOUT))  # started without the folder
    assert gone.state.monitor.model_id == RULES_ID


def test_unusable_artifacts_are_skipped(tmp_path):
    make_artifact(tmp_path / "good")
    make_artifact(tmp_path / "needs-backrest", columns=[*COLUMNS, "x_B01"])
    make_artifact(tmp_path / "odd-classes", classes=("P0", "P9"))
    (tmp_path / "no-model").mkdir()
    assert list(load_models(tmp_path, LAYOUT)) == ["good"]
    with pytest.raises(ValueError, match="cannot compute"):
        load_model(tmp_path / "needs-backrest", LAYOUT)


@pytest.fixture
def client(tmp_path):
    classifiers = load_models(make_artifact(tmp_path / "tree-B").parent, LAYOUT)
    app = create_app(MockSource(LAYOUT.seat, 16, seed=1), LAYOUT, 16, 0.6, classifiers=classifiers)
    c = TestClient(app)  # no ``with``: the real clock does not run
    c.app_state = app.state
    return c


def test_models_api_lists_and_switches(client):
    models = client.get("/api/models").json()
    assert [(m["id"], m["kind"], m["active"]) for m in models] == [
        (RULES_ID, "rules", True),
        ("tree-B", "sklearn", False),
    ]
    assert models[1]["inputConfig"] == "B" and models[1]["trainedSubjects"] == 2
    r = client.put("/api/active-model", json={"modelId": "tree-B"})
    assert r.status_code == 200 and r.json()["active"] is True
    assert client.app_state.hub.hello()["model"]["id"] == "tree-B"
    r = client.put("/api/active-model", json={"modelId": "nope"})
    assert (r.status_code, r.json()["code"]) == (404, "model_not_found")


def test_second_reports_the_raw_decision_of_the_active_model(client):
    monitor = client.app_state.monitor
    monitor.confirm()  # the first seat after start asks for confirmation
    store = monitor.repo
    store.insert_baseline(compute_baseline(1, [second(2000, 2000)] * 3, LAYOUT.seat), T0)
    monitor.baseline_changed(1)

    r = monitor.on_second(T0 + 1000, second(3200, 800))
    assert (r.inference.model_id, r.inference.prediction, r.inference.proba) == (
        RULES_ID,
        "P3",
        None,
    )

    monitor.set_model("tree-B")
    results = [monitor.on_second(T0 + 2000 + i * 1000, second(3200, 800)) for i in range(5)]
    assert results[0].posture is None  # the vote started over with the new model
    assert results[-1].posture == "P3"
    msg = messages.second(
        T0,
        second(3200, 800),
        "P3",
        0,
        None,
        results[-1].inference,
        {"participant": "U01", "posture": "P3"},
    )
    assert msg["inference"] == {
        "modelId": "tree-B",
        "prediction": "P3",
        "proba": {"P0": 0.0, "P3": 1.0},
    }
    assert msg["replay"] == {"participant": "U01", "posture": "P3"}


def test_a_failing_model_does_not_stop_the_stream(client):
    monitor = client.app_state.monitor
    monitor.repo.insert_baseline(compute_baseline(1, [second(2000, 2000)] * 3, LAYOUT.seat), T0)
    monitor.baseline_changed(1)
    monitor.set_model("tree-B")
    monitor.classifiers["tree-B"]._model = object()  # predict() is gone
    r = monitor.on_second(T0 + 1000, second(3200, 800))
    assert r.inference is None and r.posture is None


def test_leg_cross_classes_load_and_have_labels(tmp_path):
    clf = load_model(make_artifact(tmp_path / "cross", classes=("P0", "XR")), LAYOUT)
    baseline = compute_baseline(1, [second(2000, 2000)] * 3, LAYOUT.seat)
    assert clf.infer(second(3200, 800), baseline, LAYOUT).prediction == "XR"
    assert messages.POSTURE_LABELS["XR"] == "오른다리 꼬기"
    assert messages.POSTURE_LABELS["XL"] == "왼다리 꼬기"


X_COLUMNS = [f"x_{s}" for s in SEAT_IDS]


def make_x_artifact(folder):
    """A tiny tree on raw x values only: left column clearly heavier than right means P3."""
    folder.mkdir(parents=True)
    left = [s.col < 2 for s in LAYOUT.seat.sensors]
    even = [0.5] * len(X_COLUMNS)
    lean = [0.8 if is_left else 0.2 for is_left in left]
    model = DecisionTreeClassifier(random_state=0).fit([even, lean], ["P0", "P3"])
    joblib.dump(model, folder / "model.joblib")
    meta = {
        "model": "decision_tree",
        "input_config": "A",
        "feature_columns": X_COLUMNS,
        "classes": ["P0", "P3"],
        "sklearn_version": "0",
    }
    (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return folder


def test_a_model_on_raw_values_does_not_need_a_baseline(tmp_path):
    raw = load_model(make_x_artifact(tmp_path / "raw-A"), LAYOUT)
    relative = load_model(make_artifact(tmp_path / "tree-B"), LAYOUT)
    assert (raw.info.needs_baseline, relative.info.needs_baseline) == (False, True)
    assert messages.model_body(raw.info)["needsBaseline"] is False
    assert raw.infer(second(3200, 800), None, LAYOUT).prediction == "P3"
    assert relative.infer(second(3200, 800), None, LAYOUT) is None  # d_ columns are missing


def test_without_a_baseline_only_a_baseline_free_model_judges(tmp_path):
    folder = tmp_path / "models"
    make_x_artifact(folder / "raw-A")
    make_artifact(folder / "tree-B")
    app = create_app(
        MockSource(LAYOUT.seat, 16, seed=1),
        LAYOUT,
        16,
        0.6,
        classifiers=load_models(folder, LAYOUT),
    )
    monitor = app.state.monitor
    monitor.confirm()
    assert monitor.baseline is None

    r = monitor.on_second(T0, second(3200, 800))  # rules need a baseline
    assert r.inference is None and r.posture is None
    monitor.set_model("tree-B")
    r = monitor.on_second(T0 + 1000, second(3200, 800))
    assert r.inference is None and r.posture is None

    monitor.set_model("raw-A")
    results = [monitor.on_second(T0 + 2000 + i * 1000, second(3200, 800)) for i in range(5)]
    assert results[0].inference.prediction == "P3"
    assert results[-1].posture == "P3"


def standard_file(folder, value=0.5, **override):
    """``standard-baseline.json`` with every seat sensor at ``value``."""
    folder.mkdir(parents=True, exist_ok=True)
    means = {s.id: value for s in LAYOUT.seat.connected()} | override
    path = folder / STANDARD_BASELINE_FILE
    path.write_text(json.dumps({"sensor_mean": means}), encoding="utf-8")
    return path


def test_a_standard_baseline_lets_every_model_judge_until_the_sitter_calibrates(tmp_path):
    folder = tmp_path / "models"
    make_artifact(folder / "tree-B")
    standard = load_standard_baseline(standard_file(folder), LAYOUT)
    assert (standard.lr_mean, standard.fb_mean) == pytest.approx((0.0, 0.0), abs=1e-6)
    app = create_app(
        MockSource(LAYOUT.seat, 16, seed=1),
        LAYOUT,
        16,
        0.6,
        classifiers=load_models(folder, LAYOUT),
        standard_baseline=standard,
    )
    monitor = app.state.monitor
    monitor.confirm()
    assert monitor.baseline is None
    for c in monitor.classifiers.values():
        body = messages.model_body(c.info)
        assert (body["needsBaseline"], body["usesBaseline"]) == (False, True)

    for i, model_id in enumerate((RULES_ID, "tree-B")):
        monitor.set_model(model_id)
        r = monitor.on_second(T0 + i * 1000, second(3200, 800))  # left-heavy vs a level seat
        assert r.inference.prediction == "P3", model_id

    # The sitter's own Baseline wins: sitting left-heavy is their upright.
    monitor.baseline = compute_baseline(1, [second(3200, 800)] * 3, LAYOUT.seat)
    assert monitor.on_second(T0 + 5000, second(3200, 800)).inference.prediction == "P0"


def test_a_bad_standard_baseline_is_refused(tmp_path):
    first = LAYOUT.seat.connected()[0].id
    with pytest.raises(ValueError, match="0..1"):
        load_standard_baseline(standard_file(tmp_path / "a", **{first: None}), LAYOUT)
    path = standard_file(tmp_path / "b")
    means = json.loads(path.read_text())["sensor_mean"]
    del means[first]
    path.write_text(json.dumps({"sensor_mean": means}))
    with pytest.raises(ValueError, match="no upright value"):
        load_standard_baseline(path, LAYOUT)
    with pytest.raises(ValueError, match="0..1"):
        load_standard_baseline(standard_file(tmp_path / "c", **{first: 3.0}), LAYOUT)
    (tmp_path / "d.json").write_text("{}")
    with pytest.raises(ValueError):
        load_standard_baseline(tmp_path / "d.json", LAYOUT)


def test_meta_gives_the_accuracy_without_a_baseline(tmp_path):
    ev = {"test_subjects": 2, "n_samples": 10, "accuracy": 0.9, "macro_f1": 0.9}
    without = {**ev, "accuracy": 0.7}
    relative = load_model(
        make_artifact(tmp_path / "rel", evaluation=ev, evaluation_without_baseline=without), LAYOUT
    ).info
    assert (relative.evaluation.accuracy, relative.evaluation_without_baseline.accuracy) == (
        0.9,
        0.7,
    )
    assert messages.model_body(relative)["evaluationWithoutBaseline"]["accuracy"] == 0.7
    raw = load_model(make_x_artifact(tmp_path / "raw"), LAYOUT).info
    assert raw.uses_baseline is False
    assert raw.evaluation_without_baseline == raw.evaluation


def make_cnn_artifact(folder, seed=0):
    """A random heatmap CNN on the x_ columns (one channel, 8x8 heatmap)."""
    import numpy as np

    folder.mkdir(parents=True)
    rng = np.random.default_rng(seed)
    n, size = len(X_COLUMNS), 8
    op = rng.random((size * size, n)).astype(np.float32)
    op /= op.sum(axis=1, keepdims=True)
    shapes = {
        "c1_w": (4, 1, 3, 3),
        "c1_b": (4,),
        "c2_w": (4, 4, 3, 3),
        "c2_b": (4,),
        "c3_w": (6, 4, 3, 3),
        "c3_b": (6,),
        "f1_w": (5, 6 * 2 * 2),
        "f1_b": (5,),
        "f2_w": (2, 5),
        "f2_b": (2,),
    }
    weights = {k: rng.normal(size=v).astype(np.float32) for k, v in shapes.items()}
    np.savez(folder / "model.npz", heatmap=op, **weights)
    meta = {
        "model": "cnn",
        "arch": "heatmap-cnn-1",
        "input_config": "A",
        "feature_columns": X_COLUMNS,
        "classes": ["P0", "P3"],
    }
    (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return folder, op, weights


def _naive_conv(x, w, b):
    import numpy as np

    n, c, h, wd = x.shape
    xp = np.pad(x, ((0, 0), (0, 0), (1, 1), (1, 1)))
    out = np.zeros((n, w.shape[0], h, wd))
    for o in range(w.shape[0]):
        for i in range(h):
            for j in range(wd):
                out[:, o, i, j] = (xp[:, :, i : i + 3, j : j + 3] * w[o]).sum(axis=(1, 2, 3)) + b[o]
    return out


def test_a_heatmap_cnn_folder_loads_and_matches_a_plain_convolution(tmp_path):
    import numpy as np

    from posture_server.posture import cnn

    folder, op, w = make_cnn_artifact(tmp_path / "Pu-v1")
    clf = load_model(folder, LAYOUT)
    assert (clf.info.kind, clf.info.name, clf.info.needs_baseline) == ("cnn", "cnn", False)
    r = clf.infer(second(3200, 800), None, LAYOUT)
    assert r is not None and set(r.proba) == {"P0", "P3"}
    assert abs(sum(r.proba.values()) - 1) < 1e-5

    x = np.random.default_rng(1).random((3, 1, 8, 8)).astype(np.float32)
    fast = cnn._conv(x, w["c1_w"], w["c1_b"])
    assert np.allclose(fast, _naive_conv(x, w["c1_w"], w["c1_b"]), atol=1e-4)


def test_the_models_folder_scan_picks_up_cnn_folders(tmp_path):
    make_cnn_artifact(tmp_path / "models" / "Pu-v1")
    make_artifact(tmp_path / "models" / "tree-B")
    found = load_models(tmp_path / "models", LAYOUT)
    assert {k: c.info.kind for k, c in found.items()} == {"Pu-v1": "cnn", "tree-B": "sklearn"}


def test_a_cnn_folder_with_a_wrong_shape_is_skipped(tmp_path):
    import numpy as np

    folder, op, w = make_cnn_artifact(tmp_path / "models" / "Pu-v1")
    np.savez(folder / "model.npz", heatmap=op[:, :5], **w)  # 5 sensors, meta has 13 columns
    assert load_models(folder.parent, LAYOUT) == {}
