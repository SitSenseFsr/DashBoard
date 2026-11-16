import numpy as np
import pytest

from tools.heatmap.config import grid_xy, sensor_xy
from tools.heatmap.samples import SAMPLES, load_frame, sample
from tools.heatmap.weather_interp import (
    METHODS,
    barnes,
    cressman,
    fade_factor,
    interpolate,
    mean_spacing,
    to_grid,
)

S = sensor_xy()
G = grid_xy(48)


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("name", list(SAMPLES))
def test_shape_and_range(method, name):
    out = interpolate(method, sample(name), S, G)
    assert out.shape == (48 * 48,)
    assert np.isfinite(out).all()
    assert out.min() >= 0.0 and out.max() <= 1.0


@pytest.mark.parametrize("method", ["idw", "kriging"])
def test_exact_at_sensors(method):
    v = sample("좌측 기울임")
    assert np.allclose(interpolate(method, v, S, S), v, atol=1e-6)


@pytest.mark.parametrize("method", METHODS)
def test_constant_input(method):
    out = interpolate(method, np.zeros(16), S, G, edge="fade")
    assert np.all(out == 0.0)


def test_spacing_matches_layout():
    assert mean_spacing(S) == pytest.approx(0.2333, abs=1e-3)


def test_barnes_second_pass_fits_closer():
    v = sample("기준 착석")
    one = np.abs(barnes(v, S, S, passes=1) - v).mean()
    two = np.abs(barnes(v, S, S, passes=2) - v).mean()
    assert two < one


def test_cressman_keeps_background_outside_radius():
    v = sample("기준 착석")
    far = np.array([[5.0, 5.0]])
    assert cressman(v, S, far, R=0.3, background=0.5)[0] == pytest.approx(0.5)


def test_fade_is_one_inside_and_zero_at_border():
    inside = np.array([[0.5, 0.5], [0.15, 0.85]])
    border = np.array([[0.0, 0.5], [0.5, 1.0], [1.0, 0.0]])
    assert np.allclose(fade_factor(S, inside), 1.0)
    assert np.allclose(fade_factor(S, border), 0.0)


def test_grid_rows_start_at_back():
    z = to_grid("idw", sample("후방 기울임"))
    assert z.shape == (48, 48)
    assert z[:12].mean() > z[-12:].mean()


def test_bad_method_and_edge():
    with pytest.raises(ValueError):
        interpolate("spline", sample("기준 착석"), S, G)
    with pytest.raises(ValueError):
        interpolate("idw", sample("기준 착석"), S, G, edge="mask")


def test_load_frame(tmp_path):
    path = tmp_path / "raw_frames.csv"
    header = ["pc_time", "seq", "esp_ms"] + [f"S{i:02d}" for i in range(1, 17)]
    rows = [[0.0, 0, 0] + [0] * 16, [0.05, 1, 50] + [4095] * 16, [0.10, 2, 100] + [2048] * 16]
    path.write_text("\n".join(",".join(map(str, r)) for r in [header, *rows]) + "\n")
    assert np.allclose(load_frame(path, index=1), 1.0)
    assert np.allclose(load_frame(path, time_s=0.11), 2048 / 4095)
    assert np.allclose(load_frame(path), 2048 / 4095)
