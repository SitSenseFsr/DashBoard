import json

import numpy as np
import pytest

from posture_eval.runner.cli import main
from posture_eval.seat13 import (
    CHANNELS,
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
