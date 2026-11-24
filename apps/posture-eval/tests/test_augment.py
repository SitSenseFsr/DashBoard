import csv
import json

import pytest

from posture_eval.augment.weight import (
    ADC_MAX,
    CHANNELS,
    AugmentParams,
    augment_file,
    is_synthetic,
    to_adc,
    to_load,
)
from posture_eval.data.dataset import Dataset, load_dataset
from posture_eval.runner.cli import main
from posture_eval.runner.experiment import run_experiment

QUIET = dict(
    contact_sigma=0,
    shape_sigma=0,
    sensor_sigma=0,
    spread_per_lnw=0,
    spread_sigma=0,
    reseat_sigma=0,
    noise_sigma=0,
    dropout_rate=0,
)
HEADER = ["participant_id", "session_id", "trial_id", "posture", "second", "sample_count"]


def write_measured(path, rows_per_trial=5):
    """One made-up participant: a mid-range channel, a clipped one and a dead one."""
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(HEADER + [f"C{k}" for k in range(CHANNELS)])
        for posture, bump in (("upright", 0), ("lean_left", 600)):
            for s in range(1, rows_per_trial + 1):
                values = [2000.0 + 50 * k + bump for k in range(CHANNELS)]
                values[3] = float(ADC_MAX)  # clipped
                values[7] = 0.0  # no contact
                w.writerow(["U01", "S01", f"trial-{posture}", posture, s, 20, *values])
    return path


def read(path):
    with path.open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def test_load_and_adc_are_inverse():
    for adc in (100.0, 2000.0, 3900.5):
        assert to_adc(to_load(adc, 0.95), 0.95) == pytest.approx(adc, abs=0.5)


def test_same_weight_without_noise_reproduces_the_input(tmp_path):
    src = write_measured(tmp_path / "m.csv")
    out, subjects, rows = augment_file(
        src, tmp_path / "aug", AugmentParams(weights=(70,), per_weight=1, **QUIET)
    )
    assert (subjects, rows) == (1, 10)
    for a, b in zip(read(src), read(out), strict=True):
        assert b["participant_id"] == "AUG-W070-01" and is_synthetic(b["participant_id"])
        assert (b["posture"], b["second"]) == (a["posture"], a["second"])
        for k in range(CHANNELS):
            assert float(b[f"C{k}"]) == pytest.approx(float(a[f"C{k}"]), abs=0.5)


def test_heavier_reads_higher_and_dead_channels_stay_dead(tmp_path):
    src = write_measured(tmp_path / "m.csv")
    fixed = dict(beta_range=(1.0, 1.0), per_weight=1, **QUIET)
    light = read(augment_file(src, tmp_path / "l", AugmentParams(weights=(45,), **fixed))[0])
    heavy = read(augment_file(src, tmp_path / "h", AugmentParams(weights=(110,), **fixed))[0])
    for a, lo, hi in zip(read(src), light, heavy, strict=True):
        assert float(lo["C0"]) < float(a["C0"]) < float(hi["C0"])
        assert float(lo["C7"]) == float(hi["C7"]) == 0.0
        assert float(hi["C3"]) == ADC_MAX  # clipped stays clipped when heavier
        assert all(0 <= float(hi[f"C{k}"]) <= ADC_MAX for k in range(CHANNELS))


def test_seed_makes_it_repeatable_and_meta_is_written(tmp_path):
    src = write_measured(tmp_path / "m.csv")
    a = augment_file(src, tmp_path / "a", AugmentParams(seed=3))[0].read_text()
    b = augment_file(src, tmp_path / "b", AugmentParams(seed=3))[0].read_text()
    c = augment_file(src, tmp_path / "c", AugmentParams(seed=4))[0].read_text()
    assert a == b != c
    meta = json.loads((tmp_path / "a" / "augment_meta.json").read_text())
    assert meta["synthetic"] is True and meta["source_participant"] == "U01"
    assert len(meta["subjects"]) == 14 * 3


def test_refuses_to_augment_synthetic_data(tmp_path):
    src = write_measured(tmp_path / "m.csv")
    out = augment_file(src, tmp_path / "a", AugmentParams(weights=(60,), per_weight=1))[0]
    with pytest.raises(ValueError, match="already synthetic"):
        augment_file(out, tmp_path / "again", AugmentParams())


def test_cli_augment(tmp_path, capsys):
    src = write_measured(tmp_path / "m.csv")
    main(["augment", str(src), str(tmp_path / "out"), "--weights", "50,90", "--per-weight", "2"])
    assert "4 synthetic participants, 40 rows" in capsys.readouterr().out
    assert {r["participant_id"] for r in read(tmp_path / "out" / "augmented.csv")} == {
        "AUG-W050-01",
        "AUG-W050-02",
        "AUG-W090-01",
        "AUG-W090-02",
    }


def with_synthetic(make_manifest) -> Dataset:
    """U02 and U03 of the test dataset renamed as if they were augmented."""
    frame = load_dataset(make_manifest()).frame
    rename = {"U02": "AUG-W050-01", "U03": "AUG-W090-01"}
    return Dataset(frame.assign(subject_id=frame["subject_id"].replace(rename)))


def test_synthetic_subjects_are_never_tested_on(make_manifest):
    ds = with_synthetic(make_manifest)
    base = {"input_configs": ["A"], "models": ["decision_tree"]}
    (r,) = run_experiment(ds, {**base, "split": {"type": "loso"}})
    assert [f["fold"] for f in r["folds"]] == ["U00", "U01"]
    with pytest.raises(ValueError, match="cannot be test subjects"):
        run_experiment(ds, {**base, "split": {"type": "holdout", "test_subjects": ["AUG-W050-01"]}})
