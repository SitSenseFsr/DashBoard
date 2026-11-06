import pandas as pd
import pytest
import yaml

from posture_eval.data.dataset import feature_columns, load_dataset


def test_loads_all_sessions(make_manifest):
    ds = load_dataset(make_manifest())
    assert ds.subjects == ["U00", "U01", "U02", "U03"]
    assert len(ds.frame) == 4 * 6 * 2 * 30
    assert set(ds.frame["label"]) == {"P0", "P1", "P2", "P3", "P4", "P5"}


def test_input_configs_use_seat_sensors_only_when_backrest_is_empty(make_manifest):
    ds = load_dataset(make_manifest())
    a, b, c = (feature_columns(ds, k) for k in "ABC")
    assert len(a) == 16 + 2  # x_S01..S16, f1, f2
    assert len(b) == 16 + 2  # d_S01..S16, df1, df2
    assert len(c) == 36
    assert not any("B0" in col or col in {"f3", "f4", "f5", "df3", "df4", "df5"} for col in c)
    assert all(col.startswith(("x_", "f")) for col in a)
    assert all(col.startswith("d") for col in b)


def test_unknown_config(make_manifest):
    with pytest.raises(ValueError, match="unknown input config"):
        feature_columns(load_dataset(make_manifest()), "D")


def test_partly_missing_column_is_an_error(make_manifest):
    ds = load_dataset(make_manifest())
    ds.frame.loc[0, "x_S01"] = float("nan")
    with pytest.raises(ValueError, match="some missing values"):
        feature_columns(ds, "A")


def _edit(manifest, fn):
    data = yaml.safe_load(manifest.read_text(encoding="utf-8"))
    fn(data["sessions"])
    manifest.write_text(yaml.safe_dump(data), encoding="utf-8")


def test_hash_mismatch(make_manifest):
    manifest = make_manifest(n_subjects=2)
    path = manifest.parent / "U00-P0-0.csv"
    path.write_text(path.read_text() + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="sha256 mismatch"):
        load_dataset(manifest)


def test_unknown_label(make_manifest):
    manifest = make_manifest(n_subjects=2)
    _edit(manifest, lambda s: s[0].update(label="P9"))
    with pytest.raises(ValueError, match="unknown label"):
        load_dataset(manifest)


def test_missing_file(make_manifest):
    manifest = make_manifest(n_subjects=2)
    _edit(manifest, lambda s: s[0].update(file="nope.csv"))
    with pytest.raises(ValueError, match="file not found"):
        load_dataset(manifest)


def test_empty_manifest(tmp_path):
    (tmp_path / "m.yaml").write_text("sessions: []\n", encoding="utf-8")
    with pytest.raises(ValueError, match="no sessions"):
        load_dataset(tmp_path / "m.yaml")


def test_meta_columns_added(make_manifest):
    ds = load_dataset(make_manifest(n_subjects=2))
    assert list(ds.frame.columns[:3]) == ["subject_id", "session_id", "label"]
    assert isinstance(ds.frame, pd.DataFrame)
