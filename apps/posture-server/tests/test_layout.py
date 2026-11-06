import pytest

from posture_server.sensors.layout import load_layout, parse_layout


def test_seed_loads():
    layout = load_layout()
    assert (layout.seat.rows, layout.seat.cols) == (4, 4)
    assert (layout.back.rows, layout.back.cols) == (3, 2)
    seat_channels = [s.channel for s in layout.seat.sensors]
    assert len(seat_channels) == 16
    assert sorted(seat_channels) == list(range(16))
    assert all(s.channel is None for s in layout.back.sensors)
    assert len(layout.back.sensors) == 6
    layout.validate_channels(16)


def test_seed_orientation():
    seat = load_layout().seat
    by_id = {s.id: s for s in seat.sensors}
    assert (by_id["S01"].row, by_id["S01"].col) == (0, 0)  # front left
    assert (by_id["S04"].row, by_id["S04"].col) == (0, 3)  # front right
    assert (by_id["S16"].row, by_id["S16"].col) == (3, 3)  # back right
    assert sorted(seat.left_channels()) == [0, 1, 4, 5, 8, 9, 12, 13]
    assert sorted(seat.right_channels()) == [2, 3, 6, 7, 10, 11, 14, 15]
    assert sorted(seat.front_channels()) == list(range(8))
    assert sorted(seat.back_channels()) == list(range(8, 16))
    coords = seat.coordinates()
    assert coords[0] == (-1.0, -1.0)
    assert coords[15] == (1.0, 1.0)


def test_hello_layout_shape():
    d = load_layout().to_dict()
    assert set(d) == {"seat", "back"}
    assert d["seat"]["sensors"][0] == {"id": "S01", "channel": 0, "row": 0, "col": 0}
    assert d["back"]["sensors"][0]["channel"] is None


def test_validate_channels_rejects_out_of_range():
    layout = load_layout()
    with pytest.raises(ValueError):
        layout.validate_channels(8)


def test_parse_rejects_duplicate_ids_and_bad_coords():
    grid = {
        "rows": 1,
        "cols": 2,
        "sensors": [
            {"id": "S01", "channel": 0, "row": 0, "col": 0},
            {"id": "S01", "channel": 1, "row": 0, "col": 1},
        ],
    }
    with pytest.raises(ValueError):
        parse_layout({"seat": grid, "back": {"rows": 1, "cols": 1, "sensors": []}})
    grid["sensors"][1] = {"id": "S02", "channel": 1, "row": 0, "col": 5}
    with pytest.raises(ValueError):
        parse_layout({"seat": grid, "back": {"rows": 1, "cols": 1, "sensors": []}})
