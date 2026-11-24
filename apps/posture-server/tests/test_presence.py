from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.layout import load_layout
from posture_server.sensors.presence import (
    PresenceConfig,
    PresenceFilter,
    looks_occupied,
    seat_load,
)

SEAT = load_layout().seat
CH = [s.channel for s in SEAT.connected()]


def frames(pressed: dict[int, int], hits: int = 20, n: int = 20) -> list[tuple[int, ...]]:
    """``n`` frames; the ``pressed`` channels read their value in the first ``hits`` frames
    and 0 in the rest (the flicker of a loose FSR contact)."""
    out = []
    for i in range(n):
        raw = [0] * 16
        if i < hits:
            for k, v in pressed.items():
                raw[k] = v
        out.append(tuple(raw))
    return out


def run(seconds, config=None):
    f = PresenceFilter(SEAT, 0.6, config)
    return [f.update(summarize_second(r, SEAT, 16, 0.6), r).seated for r in seconds]


EMPTY = frames({})
SPIKE = frames({CH[3]: 3909}, hits=1)  # one noisy frame on an empty seat
FLICKER = frames({CH[2]: 4000}, hits=8)  # pressed, but read in only 8 of 20 frames
SITTING = frames({CH[0]: 2500, CH[1]: 2200, CH[2]: 1800, CH[5]: 1500})
LIGHT = frames({CH[0]: 400})  # light touch: 0.1 of the 0.6 load


def test_flickering_press_counts_although_its_median_is_zero():
    s = summarize_second(FLICKER, SEAT, 16, 0.6)
    assert s.median[CH[2]] == 0  # the plain median misses it
    load = seat_load(FLICKER, SEAT)
    assert load.channels == 1 and load.load > 0.9
    assert looks_occupied(load, 0.6, 1)


def test_one_pressed_sensor_shows_seated_after_enter_seconds():
    assert run([FLICKER] * 4) == [False, True, True, True]


def test_single_frame_noise_is_not_a_person():
    assert seat_load(SPIKE, SEAT).channels == 0
    assert run([SPIKE, SPIKE, SPIKE, EMPTY, SPIKE]) == [False] * 5


def test_light_touch_stays_empty():
    assert run([LIGHT] * 5) == [False] * 5


def test_short_dropout_while_sitting_keeps_seated():
    seq = [SITTING, SITTING, EMPTY, EMPTY, SITTING, EMPTY, EMPTY, EMPTY]
    assert run(seq) == [False, True, True, True, True, True, True, False]


def test_debounced_second_carries_cop():
    f = PresenceFilter(SEAT, 0.6)
    f.update(summarize_second(SITTING, SEAT, 16, 0.6), SITTING)
    held = f.update(summarize_second(SITTING, SEAT, 16, 0.6), SITTING)
    assert held.seated and held.cop is not None
    gone = f.update(summarize_second(EMPTY, SEAT, 16, 0.6), EMPTY)
    assert gone.seated and gone.cop is None  # held seated, but no weight to place


def test_min_channels_can_require_more_sensors():
    assert run([FLICKER] * 4, PresenceConfig(min_channels=2)) == [False] * 4
    assert run([SITTING] * 3, PresenceConfig(min_channels=2)) == [False, True, True]
