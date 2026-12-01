import json

import numpy as np
import pytest

from posture_eval.runner.cli import main
from posture_eval.seat13 import (
    CHANNELS,
    CLASS_ORDER,
    CLASSES,
    MIRROR,
    Seat13Augment,
    augment_subject,
    load_copy,
    loso,
    mirror_recording,
    read_recording,
    reference,
    samples,
    window_features,
)
from posture_eval.seat13_report import build_report


def fake_recording(seed: int) -> dict[str, np.ndarray]:
    """Upright: everything near 4000. Each posture empties a different group of channels."""
    rng = np.random.default_rng(seed)
    drop = {"P0_upright": [], "P3_left": [3, 8, 9, 11, 12], "P4_right": [0, 2, 4, 5, 7],
            "P2_back": [6, 4, 11], "cross_R": [11, 12, 9], "cross_L": [4, 7, 2]}
    rec = {}
    for label, chans in drop.items():
        frames = np.full((60, 16), 4000.0) + rng.normal(0, 30, (60, 16))
        frames[:, chans] = 800 + rng.normal(0, 30, (60, len(chans)))
        frames[:, [10, 13, 15]] = 0
        rec[label] = np.clip(frames, 0, 4095)
    return rec


def write_jsonl(path, rec):
    with path.open("w", encoding="utf-8") as f:
        for label, frames in rec.items():
            for row in frames:
                f.write(json.dumps({"type": "frame", "raw": row.tolist(), "_label": label}) + "\n")
            f.write(json.dumps({"type": "second", "_label": label}) + "\n")


def test_mirror_is_a_symmetric_swap():
    assert all(MIRROR[MIRROR[c]] == c for c in MIRROR)
    assert sorted(MIRROR) == sorted(CHANNELS)
    rec = fake_recording(0)
    m = mirror_recording(rec)
    # right-lean empties the sitter's left; mirrored, it is a left lean emptying the right
    np.testing.assert_array_equal(m["P3_left"][:, 12], rec["P4_right"][:, 7])
    np.testing.assert_array_equal(m["cross_L"][:, 4], rec["cross_R"][:, 11])
    back = mirror_recording(m)
    for label in rec:
        np.testing.assert_array_equal(back[label], rec[label])


def test_load_copy_without_variation_keeps_unclipped_values():
    p = Seat13Augment(weight_sigma=0, sensor_sigma=0, noise_adc=0, dead_prob=0)
    rec = {"P0_upright": np.array([[2000.0] * 16, [0.0] * 16])}
    out = load_copy(rec, np.random.default_rng(0), p)
    np.testing.assert_allclose(out["P0_upright"][0], 2000, atol=0.5)
    assert (out["P0_upright"][1] == 0).all()  # no contact stays no contact


def test_augment_keeps_the_real_recording_first():
    rec = fake_recording(0)
    copies = augment_subject(rec, Seat13Augment(copies=2))
    assert len(copies) == 2 + 2 * 2  # real + mirror, then 2 load copies of each
    assert copies[0] is rec


def test_samples_use_the_upright_reference():
    x, y = samples(fake_recording(0))
    n = len(CHANNELS)
    assert x.shape == (len(y), 2 * n)
    upright = x[[i for i, c in enumerate(y) if c == "P0"]]
    assert np.abs(upright[:, n:]).max() < 0.05  # d ~ 0 when sitting as at the reference
    assert set(y) <= set(CLASSES.values())


def test_loso_tests_only_real_people():
    recs = {"S1": fake_recording(1), "S2": fake_recording(2), "S3": fake_recording(3)}
    rows = loso(recs, ["random_forest"], Seat13Augment(copies=1), "C")
    real_n = len(samples(recs["S1"])[1])
    assert [r["held_out"] for r in rows] == ["S1", "S2", "S3"]
    assert all(r["n_test"] == real_n for r in rows)
    assert all(r["n_train"] > 2 * real_n for r in rows)  # synthetic copies went to training
    assert np.mean([r["accuracy"] for r in rows]) > 0.9


def test_cli_seat13(tmp_path, capsys):
    paths = []
    for i in range(2):
        p = tmp_path / f"s{i}.jsonl"
        write_jsonl(p, fake_recording(i))
        paths.append(f"S{i}={p}")
    out = tmp_path / "run.json"
    saved = tmp_path / "model.joblib"
    main(["seat13", "--rec", paths[0], "--rec", paths[1], "--copies", "1", "--out", str(out),
          "--save", str(saved)])
    assert "mean" in capsys.readouterr().out
    assert len(json.loads(out.read_text())["folds"]) == 2
    import joblib

    art = joblib.load(saved)
    assert art["n_subjects"] == 2 and art["input_config"] == "C"
    rec = fake_recording(5)
    x = window_features(rec["P4_right"][:10], reference(rec["P0_upright"]))
    assert art["estimator"].predict([x])[0] == "P4"
    assert read_recording(tmp_path / "s0.jsonl").keys() == fake_recording(0).keys()


def test_cli_seat13_rejects_bad_rec(tmp_path):
    with pytest.raises(SystemExit):
        main(["seat13", "--rec", "no-equals-sign"])


def test_live_classifier_takes_a_reference_then_classifies():
    from posture_eval.seat13 import Seat13Augment, fit_all
    from posture_eval.seat13_live import SETTLE_SKIP_FRAMES, LiveClassifier

    recs = {"S1": fake_recording(1), "S2": fake_recording(2)}
    est, _ = fit_all(recs, "random_forest", Seat13Augment(copies=1), "C")
    clf = LiveClassifier({"estimator": est, "input_config": "C", "window_frames": 10,
                          "ref_frames": 60})
    person = fake_recording(7)
    assert clf.on_frame(person["P0_upright"][0].tolist()) is None  # nobody seated yet
    assert "기준" in clf.on_seated(True)
    upright = np.vstack([person["P0_upright"]] * 2)[: SETTLE_SKIP_FRAMES + 60]
    outs = [clf.on_frame(r.tolist()) for r in upright]
    assert outs[-1] == "기준을 잡았어요. 이제 자세를 바꿔 보세요."
    shown = [clf.on_frame(r.tolist()) for r in person["P4_right"][:30]]
    assert [o[0] for o in shown if isinstance(o, tuple)][-1] == "P4"
    assert "자리 비움" in clf.on_seated(False)
    assert clf.ref is None


def fold(held_out, model, accuracy, wrong=None):
    """2 windows per posture, all right except ``wrong`` = (truth, prediction) for one window."""
    cm = (np.eye(7, dtype=int) * 2).tolist()
    if wrong:
        t, p = (CLASS_ORDER.index(c) for c in wrong)
        cm[t][t] -= 1
        cm[t][p] += 1
    return {"held_out": held_out, "model": model, "accuracy": accuracy, "macro_f1": accuracy,
            "confusion_matrix": cm}


def run(augment_seed, folds):
    return {"classes": CLASS_ORDER, "input_config": "C",
            "augment": None if augment_seed is None else {"seed": augment_seed}, "folds": folds}


def test_report_aggregates_runs_for_the_dashboard():
    noaug = run(None, [fold("S1", "random_forest", 0.5, ("P1", "P0")),
                       fold("S2", "random_forest", 1.0)])
    seed0 = run(0, [fold("S1", "random_forest", 0.6, ("XL", "P4")), fold("S1", "knn", 0.2),
                    fold("S2", "random_forest", 0.8), fold("S2", "knn", 0.4)])
    seed1 = run(1, [fold("S1", "random_forest", 0.7), fold("S2", "random_forest", 0.9)])
    rep = build_report(noaug, [seed0, seed1], {"S2": 0.25}, ["S1"], "2026-11-24")

    assert rep["subjects"] == ["S1", "S2"]
    assert rep["protocol"]["secondsPerPosture"] == 1  # 2 windows of 0.5 s
    assert rep["settings"] == [
        {"model": "random_forest", "augment": False, "accuracy": [0.75], "macroF1": [0.75]},
        {"model": "random_forest", "augment": True, "accuracy": [0.7, 0.8], "macroF1": [0.7, 0.8]},
        {"model": "knn", "augment": True, "accuracy": [0.3], "macroF1": [0.3]},
    ]
    # recall from the random forest confusion summed over people; augment = the first seed
    assert rep["recall"]["noAugment"]["P1"] == 0.75 and rep["recall"]["noAugment"]["XL"] == 1.0
    assert rep["recall"]["augment"]["P1"] == 1.0 and rep["recall"]["augment"]["XL"] == 0.75
    assert rep["confusion"][CLASS_ORDER.index("XL")] == [0, 0, 0, 0, 1, 0, 3]
    assert rep["perSubject"] == [{"id": "S1", "noAugment": 0.5, "augment": 0.6},
                                 {"id": "S2", "noAugment": 1.0, "augment": 0.8}]
    assert rep["transfer"] == {
        "trainedOn": ["S1"], "testedOn": ["S2"], "fewerPeople": 0.25, "allPeople": 0.8,
        "perSubject": [{"id": "S2", "fewerPeople": 0.25, "allPeople": 0.8}],
    }


def test_cli_seat13_report_tests_unseen_people_and_writes_no_paths(tmp_path):
    from posture_eval.seat13 import fit_all, save_model

    recs = {}
    for sid, seed in [("S1", 1), ("S2", 2)]:
        recs[sid] = tmp_path / f"real-name-{sid}.jsonl"
        write_jsonl(recs[sid], fake_recording(seed))
    est, n = fit_all({"S1": fake_recording(1)}, "random_forest", Seat13Augment(copies=1), "C")
    save_model(est, tmp_path / "m.joblib", model="random_forest", input_config="C",
               n_subjects=1, n_train=n, augment=None)
    noaug = run(None, [fold("S1", "random_forest", 0.5), fold("S2", "random_forest", 1.0)])
    aug = run(0, [fold("S1", "random_forest", 0.6), fold("S2", "random_forest", 0.8)])
    for name, payload in [("noaug.json", noaug), ("aug.json", aug)]:
        (tmp_path / name).write_text(json.dumps(payload))
    out = tmp_path / "report.json"
    main(["seat13-report", "--noaug", str(tmp_path / "noaug.json"),
          "--aug", str(tmp_path / "aug.json"), "--transfer-model", str(tmp_path / "m.joblib"),
          "--trained-on", "S1", "--rec", f"S1={recs['S1']}", "--rec", f"S2={recs['S2']}",
          "--date", "2026-11-24", "--out", str(out)])
    text = out.read_text(encoding="utf-8")
    t = json.loads(text)["transfer"]
    assert t["testedOn"] == ["S2"] and t["fewerPeople"] > 0.9
    assert str(tmp_path) not in text and "real-name" not in text


def test_read_recording_keeps_the_seat_channels_of_32_channel_frames(tmp_path):
    path = tmp_path / "s32.jsonl"
    with path.open("w", encoding="utf-8") as f:
        frame = {"type": "frame", "raw": list(range(32)), "_label": "P0_upright"}
        f.write(json.dumps(frame) + "\n")
    rec = read_recording(path)
    np.testing.assert_array_equal(rec["P0_upright"], [list(range(16))])


def test_record_take_flags_missing_frames_and_standing():
    from posture_eval.seat13_record import POSTURES, Take

    assert POSTURES[0][0] == "P0_upright"  # the reference comes from the first upright seconds
    assert Take(frames=200, seconds=10, seated_seconds=10).problems(10) == []
    problems = Take(frames=100, seconds=10, seated_seconds=8).problems(10)
    assert len(problems) == 2


def test_seat13_export_writes_a_server_model_folder(tmp_path):
    from posture_eval.seat13 import fit_all, save_model
    from posture_eval.seat13_export import export_seat13

    est, n = fit_all({"S1": fake_recording(1)}, "random_forest", None, "C")
    saved = tmp_path / "m.joblib"
    save_model(est, saved, model="random_forest", input_config="C", n_subjects=1, n_train=n,
               augment=None)
    run = tmp_path / "run.json"
    run.write_text(json.dumps({"classes": CLASS_ORDER, "folds": [
        {"held_out": "S1", "model": "random_forest", "accuracy": 0.5, "macro_f1": 0.4,
         "confusion_matrix": [[2 if i == j else 0 for j in range(7)] for i in range(7)]}]}))
    out = export_seat13(saved, tmp_path / "Cu", loso_run=run, subjects=["U03"])
    meta = json.loads((out / "meta.json").read_text(encoding="utf-8"))
    assert meta["feature_columns"][:2] == ["x_S01", "x_S02"]
    assert meta["feature_columns"][13] == "d_S01" and len(meta["feature_columns"]) == 26
    assert "x_S11" not in meta["feature_columns"]  # C10 is not wired
    assert set(meta["classes"]) <= set(CLASS_ORDER)
    assert meta["evaluation"]["recall"]["P0"] == 1.0 and meta["trained_subjects"] == ["U03"]
    assert (out / "model.joblib").is_file()


def test_cli_standard_baseline_is_the_median_upright_and_scores_models(tmp_path, capsys):
    recs = {}
    for i in range(3):
        p = tmp_path / f"s{i}.jsonl"
        write_jsonl(p, fake_recording(i))
        recs[f"S{i}"] = p
    saved = tmp_path / "model.joblib"
    main(["seat13", "--rec", f"S0={recs['S0']}", "--rec", f"S1={recs['S1']}", "--copies", "1",
          "--save", str(saved)])
    models = tmp_path / "models"
    models.mkdir()
    main(["seat13-export", str(saved), "--out", str(models / "Nd-v1")])
    std = models / "standard-baseline.json"
    main(["seat13-standard-baseline", "--rec", f"S0={recs['S0']}", "--rec", f"S1={recs['S1']}",
          "--test", f"S2={recs['S2']}", "--out", str(std), "--models-dir", str(models)])
    assert "Nd-v1" in capsys.readouterr().out

    body = json.loads(std.read_text())
    assert body["subjects"] == ["S0", "S1"] and len(body["sensor_mean"]) == 13
    want = np.median([reference(fake_recording(i)["P0_upright"]) for i in range(2)], axis=0)
    assert list(body["sensor_mean"].values()) == pytest.approx(want.tolist(), abs=1e-4)
    meta = json.loads((models / "Nd-v1" / "meta.json").read_text())
    ev = meta["evaluation_without_baseline"]
    assert ev["test_subjects"] == ["S2"] and 0 <= ev["accuracy"] <= 1


def test_cli_standard_baseline_keeps_test_people_out(tmp_path):
    p = tmp_path / "s.jsonl"
    write_jsonl(p, fake_recording(0))
    with pytest.raises(SystemExit, match="both"):
        main(["seat13-standard-baseline", "--rec", f"S0={p}", "--test", f"S0={p}",
              "--out", str(tmp_path / "x.json"), "--models-dir", str(tmp_path)])
