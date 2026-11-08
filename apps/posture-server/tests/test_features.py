import pytest

from posture_server.baseline.model import Baseline
from posture_server.features.pressure import pressure_features
from posture_server.features.vector import feature_row
from posture_server.sensors.aggregate import balance, summarize_second
from posture_server.sensors.layout import SensorLayout, load_layout, parse_layout

SEAT_ONLY = load_layout()  # seeds: seat wired, back not wired
BACK_CHANNELS = list(range(16, 22))  # B01..B06 -> C16..C21


def _with_back() -> SensorLayout:
    data = SEAT_ONLY.to_dict()
    for i, sensor in enumerate(data["back"]["sensors"]):
        sensor["channel"] = BACK_CHANNELS[i]
    return parse_layout({"version": 1, **data})


WITH_BACK = _with_back()


def _baseline(**overrides) -> Baseline:
    values = {
        "user_id": 1,
        "sensor_mean": {s.id: 0.4 for s in SEAT_ONLY.seat.sensors},
        "sensor_std": {s.id: 0.01 for s in SEAT_ONLY.seat.sensors},
        "lr_mean": 0.1,
        "lr_std": 0.02,
        "fb_mean": -0.2,
        "fb_std": 0.02,
        "cop_x_mean": 0.0,
        "cop_y_mean": 0.0,
    }
    values.update(overrides)
    return Baseline(**values)


def test_f1_f2_match_balance_and_back_features_are_none_without_back():
    norm = [0.1 * (k % 5) for k in range(16)]
    f = pressure_features(norm, SEAT_ONLY)
    assert (f.f1, f.f2) == balance(norm, SEAT_ONLY.seat)
    assert (f.f3, f.f4, f.f5) == (None, None, None)


def test_uniform_pressure_has_no_left_right_or_front_back_difference():
    f = pressure_features([0.5] * 22, WITH_BACK)
    assert f.f1 == pytest.approx(0.0, abs=1e-9)
    assert f.f2 == pytest.approx(0.0, abs=1e-9)
    assert f.f4 == pytest.approx(0.0, abs=1e-9)


def test_f3_is_back_share_of_total_signal():
    norm = [0.5] * 16 + [1.0] * 6  # S = 8, B = 6
    f = pressure_features(norm, WITH_BACK)
    assert f.f3 == pytest.approx(6 / 14, abs=1e-5)


def test_f4_positive_when_back_left_column_is_pressed():
    norm = [0.0] * 22
    for sensor in WITH_BACK.back.sensors:
        if sensor.col == 0:
            norm[sensor.channel] = 0.5
    assert pressure_features(norm, WITH_BACK).f4 == pytest.approx(1.0, abs=1e-5)


def test_f5_uses_top_and_bottom_rows_and_leaves_the_middle_row_out():
    norm = [0.0] * 22
    for sensor in WITH_BACK.back.sensors:
        if sensor.row == 0:
            norm[sensor.channel] = 0.5  # top
        if sensor.row == 1:
            norm[sensor.channel] = 1.0  # middle: must not count
    assert pressure_features(norm, WITH_BACK).f5 == pytest.approx(1.0, abs=1e-5)

    norm = [0.0] * 22
    for sensor in WITH_BACK.back.sensors:
        if sensor.row == 2:
            norm[sensor.channel] = 0.5  # bottom
    assert pressure_features(norm, WITH_BACK).f5 == pytest.approx(-1.0, abs=1e-5)


def test_row_matches_baseline_when_nothing_changed():
    raws = [[1638] * 16 for _ in range(20)]  # norm = 1638 / 4095 = 0.4
    s = summarize_second(raws, SEAT_ONLY.seat, 16, 0.6)
    f = pressure_features(s.norm, SEAT_ONLY)
    row = feature_row(s, _baseline(lr_mean=f.f1, fb_mean=f.f2), SEAT_ONLY)
    for sensor in SEAT_ONLY.seat.sensors:
        assert row[f"d_{sensor.id}"] == pytest.approx(0.0, abs=1e-9)
    assert row["df1"] == pytest.approx(0.0, abs=1e-12)
    assert row["df2"] == pytest.approx(0.0, abs=1e-12)


def test_row_delta_is_current_minus_baseline_mean():
    raws = [[2457] * 16 for _ in range(20)]  # norm 0.6
    s = summarize_second(raws, SEAT_ONLY.seat, 16, 0.6)
    row = feature_row(s, _baseline(), SEAT_ONLY)
    assert row["x_S01"] == pytest.approx(0.6)
    assert row["d_S01"] == pytest.approx(0.2)
    assert row["df1"] == pytest.approx(row["f1"] - 0.1)
    assert row["df2"] == pytest.approx(row["f2"] + 0.2)


def test_row_marks_values_that_cannot_be_computed_as_none():
    s = summarize_second([[2000] * 16], SEAT_ONLY.seat, 16, 0.6)
    row = feature_row(s, _baseline(), SEAT_ONLY)
    for sensor in SEAT_ONLY.back.sensors:
        assert row[f"x_{sensor.id}"] is None
        assert row[f"d_{sensor.id}"] is None
    for name in ("f3", "f4", "f5", "df3", "df4", "df5"):
        assert row[name] is None


def test_row_has_the_columns_posture_eval_reads_in_order():
    s = summarize_second([[2000] * 16], SEAT_ONLY.seat, 16, 0.6)
    row = feature_row(s, _baseline(), SEAT_ONLY)
    ids = [x.id for x in (*SEAT_ONLY.seat.sensors, *SEAT_ONLY.back.sensors)]
    expected = (
        [f"x_{i}" for i in ids]
        + [f"f{i}" for i in range(1, 6)]
        + [f"d_{i}" for i in ids]
        + [f"df{i}" for i in range(1, 6)]
    )
    assert list(row) == expected


def test_back_features_and_their_deltas_with_back_wired():
    s = summarize_second([[2000] * 22], WITH_BACK.seat, 22, 0.6)
    row = feature_row(s, _baseline(), WITH_BACK)
    assert row["f3"] is not None and row["f4"] is not None and row["f5"] is not None
    assert row["x_B01"] == pytest.approx(2000 / 4095)
    assert row["d_B01"] is None  # Baseline has no mean for B01 yet
    assert row["df3"] is None  # Baseline does not store f3..f5 means yet
