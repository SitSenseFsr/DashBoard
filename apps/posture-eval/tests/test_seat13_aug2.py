"""Augmentation v2 of the 13-sensor seat: v1 stays reproducible, the options do what they say,
and nothing of the held-out person reaches training."""

import json

import numpy as np
import pytest
from test_seat13 import fake_recording, write_jsonl

from posture_eval.augment.weight import to_adc, to_adc_array, to_load, to_load_array
from posture_eval.runner.cli import main
from posture_eval.seat13 import (
    CHANNELS,
    REF_FRAMES,
    SEAT_POS,
    V2_RECIPE,
    WINDOW,
    Seat13Augment,
    augment_subject,
    augment_subject_v2,
    fold_training_set,
    holdout,
    load_copy_v2,
    loso,
    samples,
    training_samples,
    window_features,
)

QUIET = {"weight_sigma": 0, "sensor_sigma": 0, "noise_adc": 0, "dead_prob": 0}


def test_v1_path_is_unchanged_draw_for_draw():
    # values from the v1 code before augmentation v2 (origin/main, 2026-12-04)
    a = Seat13Augment(copies=3, seed=4)
    assert not a.v2
    x = np.vstack([samples(c)[0] for c in augment_subject(fake_recording(0), a)])
    assert x.shape == (288, 26)
    assert float(x.sum()) == pytest.approx(2241.524394128435, abs=1e-9)
    assert float(x[:, 3].sum()) == pytest.approx(241.5018753645776, abs=1e-9)
    x2, _ = training_samples(fake_recording(0), a)
    np.testing.assert_array_equal(x, x2)


def test_samples_match_window_features_per_window():
    rec = fake_recording(3)
    x, y = samples(rec)
    from posture_eval.seat13 import reference

    ref = reference(rec["P0_upright"])
    want = [window_features(f[i : i + WINDOW], ref)
            for f in rec.values() for i in range(0, len(f) - WINDOW + 1, WINDOW)]
    np.testing.assert_array_equal(x, np.asarray(want))
    xo, yo = samples(rec, stride=5)
    assert len(yo) == sum((len(f) - WINDOW) // 5 + 1 for f in rec.values())
    np.testing.assert_array_equal(xo[::2][: len(x) // 6], x[: len(x) // 6])


def test_array_load_transforms_match_the_scalar_ones():
    adc = np.concatenate([np.linspace(0, 4095, 4001), [4096.0]])
    load = to_load_array(adc, 0.95)
    np.testing.assert_array_equal(load, [to_load(v, 0.95) for v in adc])
    np.testing.assert_array_equal(to_adc_array(load * 1.7, 0.95),
                                  [to_adc(v * 1.7, 0.95) for v in load])


def test_seat_positions_follow_the_layout():
    from posture_eval.seat13_cnn import default_layout

    layout = default_layout()["seat"]["sensors"]
    assert SEAT_POS == {s["channel"]: (s["row"], s["col"]) for s in layout
                        if s.get("channel") is not None}
    assert sorted(SEAT_POS) == sorted(CHANNELS)


def rngs(seed=0):
    return {k: np.random.default_rng([seed, k]) for k in range(6)}


def test_v2_engine_without_options_keeps_values_and_zeros():
    rec = fake_recording(0)
    rec["P0_upright"][:5, 2] = 0
    p = Seat13Augment(vectorized=True, **QUIET)
    out, ref_start = load_copy_v2(rec, p, rngs())
    assert ref_start == 0
    unclipped = (rec["P3_left"] > 0) & (rec["P3_left"] < 4090)
    np.testing.assert_allclose(out["P3_left"][unclipped], rec["P3_left"][unclipped], atol=0.5)
    assert (out["P0_upright"][:5, 2] == 0).all()


def test_flaky_takes_a_channel_away_for_part_of_the_recording():
    rec = fake_recording(0)
    p = Seat13Augment(flaky_prob=1.0, **QUIET)
    modes = set()
    for seed in range(30):
        out, _ = load_copy_v2(rec, p, rngs(seed))
        zero = {lb: [c for c in CHANNELS if (f[:, c] == 0).any() and (rec[lb][:, c] > 0).all()]
                for lb, f in out.items()}
        hit = {lb for lb, cs in zero.items() if cs}
        assert hit  # one channel went to 0 somewhere it was alive
        if hit == {"P0_upright"}:
            modes.add("reference only")
        elif "P0_upright" not in hit and len(hit) == len(rec) - 1:
            modes.add("all but reference")
        elif len(hit) == 1:
            modes.add("part of one posture")
    assert modes == {"reference only", "all but reference", "part of one posture"}


def test_ref_jitter_moves_the_reference_window():
    rec = fake_recording(0)
    rec["P0_upright"] = np.vstack([rec["P0_upright"]] * 3)  # 9 s of upright, as recorded
    p = Seat13Augment(copies=5, ref_jitter=True, **QUIET)
    copies = augment_subject_v2(rec, p, "S")
    starts = [r for _, r in copies]
    assert starts[:2] == [0, 0]  # the real recording and its mirror keep the first 3 s
    assert len(set(starts[2:])) > 1
    assert all(0 <= r <= len(rec["P0_upright"]) - REF_FRAMES for r in starts)


def test_intensity_scales_the_change_from_upright_but_not_upright():
    rec = {"P0_upright": np.full((60, 16), 2000.0), "P1_forward": np.full((60, 16), 1000.0)}
    p = Seat13Augment(intensity=0.3, **QUIET)
    seen = []
    for seed in range(20):
        out, _ = load_copy_v2(rec, p, rngs(seed))
        np.testing.assert_allclose(out["P0_upright"], 2000, atol=0.5)
        ref, now = to_load(2000, 0.95), to_load(out["P1_forward"][0, 0], 0.95)
        seen.append((now - ref) / (to_load(1000, 0.95) - ref))
    assert 0.69 < min(seen) and max(seen) < 1.31 and max(seen) - min(seen) > 0.2


def test_mixup_blends_every_posture_with_one_lambda():
    a = {"P0_upright": np.full((60, 16), 1000.0), "P2_back": np.full((60, 16), 3000.0)}
    b = {"P0_upright": np.full((40, 16), 2000.0), "P2_back": np.full((50, 16), 500.0)}
    p = Seat13Augment(mixup_prob=1.0, **QUIET)
    out, _ = load_copy_v2(a, p, rngs(), partner=b)
    assert len(out["P0_upright"]) == 40 and len(out["P2_back"]) == 50  # the shorter one
    lam = [(to_load(out[lb][0, 0], 0.95) - to_load(vb, 0.95))
           / (to_load(va, 0.95) - to_load(vb, 0.95))
           for lb, va, vb in [("P0_upright", 1000, 2000), ("P2_back", 3000, 500)]]
    assert lam[0] == pytest.approx(lam[1], abs=1e-3) and 0.3 <= lam[0] <= 0.7


def test_gradient_is_smooth_front_to_back():
    rec = {"P0_upright": np.full((20, 16), 1500.0)}
    out, _ = load_copy_v2(rec, Seat13Augment(gradient_sigma=0.3, **QUIET), rngs(1))
    load = {c: to_load(out["P0_upright"][0, c], 0.95) for c in CHANNELS}
    # the log-gain is linear in the seat row (here along the left edge, col 0)
    rows = {}
    for c, (r, col) in SEAT_POS.items():
        if col == 0:
            rows[r] = np.log(load[c])
    steps = np.diff([rows[r] for r in sorted(rows)])
    np.testing.assert_allclose(steps, steps[0], atol=2e-3)


def test_overlap_doubles_training_windows_only():
    rec = fake_recording(0)
    plain, _ = training_samples(rec, Seat13Augment(copies=1, vectorized=True), "S")
    more, _ = training_samples(rec, Seat13Augment(copies=1, overlap=True), "S")
    assert len(more) == 4 * sum((len(f) - WINDOW) // 5 + 1 for f in rec.values())
    assert len(more) > 1.8 * len(plain)
    recs = {"S1": fake_recording(1), "S2": fake_recording(2)}
    rows = loso(recs, ["decision_tree"], Seat13Augment(copies=1, overlap=True), "C")
    assert all(r["n_test"] == len(samples(recs[r["held_out"]])[1]) for r in rows)


def test_option_streams_are_independent():
    rec = fake_recording(0)
    v1v = training_samples(rec, Seat13Augment(copies=2, vectorized=True), "S")[0]
    p = Seat13Augment(copies=2, gradient_sigma=1e-9, gradient_lr_sigma=0)
    grad = training_samples(rec, p, "S")[0]
    np.testing.assert_allclose(v1v, grad, atol=1e-3)  # gradient ~ off: the same v1 draws


def short_person(seed: int) -> dict[str, np.ndarray]:
    """A recording with 40 frames per posture (others have 60): a copy blended with it is cut
    to 40 frames, so its windows show up in the training row count."""
    return {k: v[:40] for k, v in fake_recording(seed).items()}


def test_no_held_out_data_reaches_training(monkeypatch):
    import posture_eval.seat13 as s13

    recs = {"S1": fake_recording(1), "S2": fake_recording(2), "HELD": short_person(3)}
    p = Seat13Augment(copies=2, mixup_prob=1.0, ref_jitter=True, overlap=True, flaky_prob=0.5)
    seen: list[tuple[str, list[int]]] = []
    real = s13.training_samples

    def spy(rec, augment, key="", partners=()):
        seen.append((key, [len(r["P0_upright"]) for r in partners]))
        return real(rec, augment, key, partners)

    monkeypatch.setattr(s13, "training_samples", spy)
    rows = loso(recs, ["decision_tree"], p, "C")  # folds in order: S1, S2, HELD
    # the HELD fold trains S1 and S2, each blended only with the other (and its mirror)
    assert [k for k, _ in seen[-2:]] == ["S1", "S2"]
    assert all(lengths == [60, 60] for _, lengths in seen[-2:])
    # the other folds may blend with HELD, which is in their training set
    assert any(40 in lengths for _, lengths in seen[:-2])
    fold = [r for r in rows if r["held_out"] == "HELD"][0]
    monkeypatch.undo()
    x, _ = fold_training_set({s: recs[s] for s in ["S1", "S2"]}, ["S1", "S2"], p)
    assert fold["n_train"] == len(x)
    # tests are real recordings, stride 10, first-3-s reference
    assert fold["n_test"] == len(samples(recs["HELD"])[1])


def test_holdout_refuses_a_test_person_in_training():
    recs = {"S1": fake_recording(1), "S2": fake_recording(2)}
    with pytest.raises(ValueError, match="both"):
        holdout(recs, {"S2": recs["S2"]}, ["decision_tree"], None)
    rows = holdout({"S1": recs["S1"]}, {"S2": recs["S2"]}, ["decision_tree"],
                   Seat13Augment(copies=1, mixup_prob=1.0))
    assert [r["held_out"] for r in rows] == ["S2"]


def test_cli_seat13_holdout_with_v2_recipe(tmp_path):
    paths = []
    for i in range(3):
        p = tmp_path / f"s{i}.jsonl"
        write_jsonl(p, fake_recording(i))
        paths += ["--rec", f"S{i}={p}"]
    out = tmp_path / "run.json"
    saved = tmp_path / "m.joblib"
    main(["seat13", *paths, "--test", "S2", "--copies", "1", "--augment-recipe", "v2",
          "--models", "decision_tree", "--out", str(out), "--save", str(saved)])
    run = json.loads(out.read_text())
    assert run["split"] == "holdout" and run["train"] == ["S0", "S1"]
    assert [f["held_out"] for f in run["folds"]] == ["S2"]
    for k, v in V2_RECIPE.items():
        assert run["augment"][k] == (list(v) if isinstance(v, tuple) else v)
    import joblib

    assert joblib.load(saved)["n_subjects"] == 2
    from posture_eval.seat13_export import export_seat13

    meta_dir = export_seat13(saved, tmp_path / "Nd", loso_run=out, subjects=["S0", "S1"])
    meta = json.loads((meta_dir / "meta.json").read_text())
    assert meta["evaluation"]["method"] == "holdout"
    assert meta["evaluation"]["test_subjects"] == ["S2"]


def test_cnn_progress_callback_only_logs():
    pytest.importorskip("torch")
    from posture_eval import seat13_cnn as cnn

    rng = np.random.default_rng(0)
    images = rng.random((300, 1, 20, 20)).astype(np.float32)
    labels = list(rng.choice(["P0", "P1", "P2"], 300))
    plain, _ = cnn.train(images, labels, epochs=2, seed=1)
    seen = []
    logged, _ = cnn.train(images, labels, epochs=2, seed=1,
                          progress=lambda e, n, loss: seen.append((e, n, loss)))
    assert all(np.array_equal(plain[k], logged[k]) for k in plain)
    assert [(e, n) for e, n, _ in seen] == [(1, 2), (2, 2)] and seen[0][2] > 0
