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


def test_cushion_layout_matches_the_real_wiring():
    """seeds/sensor_layout_cushion.json: the first real cushion, as the person sits on it.
    The dashboard shows the same wiring seen from the front (C9 C8 | C1 C0 on top)."""
    from pathlib import Path

    seeds = Path(__file__).resolve().parents[1] / "seeds"
    layout = load_layout(seeds / "sensor_layout_cushion.json")
    layout.validate_channels(16)
    seat = layout.seat
    assert sorted(seat.left_channels()) == list(range(8))
    assert sorted(seat.front_channels()) == [4, 5, 6, 7, 12, 13, 14, 15]
    assert {s.channel: s.id for s in seat.sensors} == {k: f"S{k + 1:02d}" for k in range(16)}


def test_seat13_layout_matches_the_drawing():
    """seeds/sensor_layout_seat13.json: 13 seat sensors on a 5x5 grid (2026-11-24).
    Seen from the front of the chair (top = back):
         C3  C1  C0
    C8               C5
    C9      C14      C2
    C11              C4
    C12     C6       C7
    The middle column and the middle row belong to neither half."""
    from pathlib import Path

    seeds = Path(__file__).resolve().parents[1] / "seeds"
    layout = load_layout(seeds / "sensor_layout_seat13.json")
    assert layout.frame_channels() == 32
    layout.validate_channels(32)
    seat = layout.seat
    assert (seat.rows, seat.cols) == (5, 5)
    # C10 was replaced by C14 at the centre on 2026-11-24
    assert sorted(s.channel for s in seat.sensors) == [*range(10), 11, 12, 14]
    front_view = {(seat.rows - 1 - s.row, seat.cols - 1 - s.col): s.channel for s in seat.sensors}
    assert front_view == {
        (0, 1): 3,
        (0, 2): 1,
        (0, 3): 0,
        (1, 0): 8,
        (1, 4): 5,
        (2, 0): 9,
        (2, 2): 14,
        (2, 4): 2,
        (3, 0): 11,
        (3, 4): 4,
        (4, 0): 12,
        (4, 2): 6,
        (4, 4): 7,
    }
    assert sorted(seat.left_channels()) == [0, 2, 4, 5, 7]
    assert sorted(seat.right_channels()) == [3, 8, 9, 11, 12]
    assert sorted(seat.front_channels()) == [4, 6, 7, 11, 12]
    assert sorted(seat.back_channels()) == [0, 1, 3, 5, 8]
    # four back FSRs on a 2x2 grid (2026-11-29), on MUX 2 inputs 0..3 = C16..C19
    back = layout.back
    assert (back.rows, back.cols) == (2, 2)
    # row 0 = top, col 0 = the sitter's left; positions checked by pressing each sensor (2026-12-01)
    assert {(s.row, s.col): s.channel for s in back.sensors} == {
        (0, 0): 16, (0, 1): 19,
        (1, 0): 17, (1, 1): 18,
    }


def test_frame_channels_follow_the_back_mux():
    """16 channels (MUX 1) until a sensor sits on MUX 2 (C16..C31), then 32."""
    seat = {"rows": 1, "cols": 1, "sensors": [{"id": "S01", "channel": 0, "row": 0, "col": 0}]}

    def back(channel):
        return {
            "rows": 1,
            "cols": 1,
            "sensors": [{"id": "B01", "channel": channel, "row": 0, "col": 0}],
        }

    assert load_layout().frame_channels() == 16
    assert parse_layout({"seat": seat, "back": back(None)}).frame_channels() == 16
    wired = parse_layout({"seat": seat, "back": back(19)})
    assert wired.frame_channels() == 32
    wired.validate_channels(32)
    with pytest.raises(ValueError):
        wired.validate_channels(16)
