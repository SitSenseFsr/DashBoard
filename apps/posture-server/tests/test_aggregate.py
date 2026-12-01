import pytest

from posture_server.sensors.aggregate import (
    balance,
    center_of_pressure,
    is_seated,
    median_per_channel,
    normalize,
    summarize_second,
    total,
)
from posture_server.sensors.layout import load_layout

SEAT = load_layout().seat


def test_median_ignores_outlier_frame():
    frames = [[100] * 16 for _ in range(19)] + [[4095] * 16]
    assert median_per_channel(frames, 16) == [100] * 16


def test_median_even_count_rounds_half_up():
    assert median_per_channel([[1], [2]], 1) == [2]
    assert median_per_channel([[10], [20], [30], [41]], 1) == [25]


def test_median_empty_is_zeros():
    assert median_per_channel([], 16) == [0] * 16


def test_normalize_bounds():
    norm = normalize([0, 4095, 2047])
    assert norm[0] == 0.0
    assert norm[1] == 1.0
    assert 0 < norm[2] < 1


def test_is_seated_threshold():
    assert is_seated(0.6, 0.6)
    assert not is_seated(0.5999, 0.6)


def test_cop_single_front_left_sensor():
    norm = [0.0] * 16
    norm[0] = 0.8  # S01: front-left
    assert center_of_pressure(norm, SEAT) == pytest.approx((-1.0, -1.0))


def test_cop_single_back_right_sensor():
    norm = [0.0] * 16
    norm[15] = 0.5  # S16: back-right
    assert center_of_pressure(norm, SEAT) == pytest.approx((1.0, 1.0))


def test_cop_uniform_is_centre():
    assert center_of_pressure([0.4] * 16, SEAT) == pytest.approx((0.0, 0.0))


def test_cop_none_when_not_seated_or_no_weight():
    assert center_of_pressure([0.4] * 16, SEAT, seated=False) is None
    assert center_of_pressure([0.0] * 16, SEAT) is None


def test_balance_signs():
    left_heavy = [0.0] * 16
    for c in SEAT.left_channels():
        left_heavy[c] = 0.5
    lr, fb = balance(left_heavy, SEAT)
    assert lr == pytest.approx(1.0, abs=1e-5)
    assert fb == pytest.approx(0.0, abs=1e-9)

    front_heavy = [0.1] * 16
    for c in SEAT.front_channels():
        front_heavy[c] = 0.7
    lr, fb = balance(front_heavy, SEAT)
    assert lr == pytest.approx(0.0, abs=1e-9)
    assert fb > 0
    assert fb == pytest.approx((5.6 - 0.8) / (5.6 + 0.8 + 1e-6))

    right_back = [0.0] * 16
    right_back[15] = 1.0
    lr, fb = balance(right_back, SEAT)
    assert lr < 0 and fb < 0


def test_balance_zero_input_is_zero():
    assert balance([0.0] * 16, SEAT) == (0.0, 0.0)


def test_empty_second():
    s = summarize_second([], SEAT, 16, 0.6)
    assert s.frames == 0
    assert s.median == [0] * 16
    assert s.norm == [0.0] * 16
    assert s.total == 0.0
    assert s.seated is False
    assert s.cop is None
    assert s.balance == (0.0, 0.0)


def test_empty_second_not_seated_even_with_zero_threshold():
    assert summarize_second([], SEAT, 16, 0.0).seated is False


def test_seated_second():
    frames = [[2000] * 16 for _ in range(20)]
    s = summarize_second(frames, SEAT, 16, 0.6)
    assert s.frames == 20
    assert s.total == pytest.approx(total(normalize([2000] * 16)))
    assert s.seated
    assert s.cop == pytest.approx((0.0, 0.0))


def test_light_second_not_seated():
    s = summarize_second([[20] * 16] * 20, SEAT, 16, 0.6)
    assert not s.seated
    assert s.cop is None


def test_total_counts_seat_sensors_only():
    """Back sensors and open MUX 2 inputs (C16..C31) are not weight on the seat."""
    frames = [[2000] * 16 + [4095] * 16 for _ in range(20)]
    s = summarize_second(frames, SEAT, 32, 0.6)
    assert len(s.norm) == 32
    assert s.total == pytest.approx(total(normalize([2000] * 16)))
