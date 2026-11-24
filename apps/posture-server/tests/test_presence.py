from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.layout import load_layout
from posture_server.sensors.presence import PresenceConfig, PresenceFilter, looks_occupied

SEAT = load_layout().seat
CH = [s.channel for s in SEAT.connected()]


def second(values: dict[int, int], frames: int = 20):
    raw = [0] * 16
    for k, v in values.items():
        raw[k] = v
    return summarize_second([tuple(raw)] * frames, SEAT, 16, 0.6)


SITTING = second({CH[0]: 2500, CH[1]: 2200, CH[2]: 1800, CH[5]: 1500})
EMPTY = second({})
ONE_NOISY = second({CH[3]: 4095})  # one loose channel stuck high: total 1.0 >= 0.6


def run(seq, config=None):
    f = PresenceFilter(SEAT, 0.6, config)
    return [f.update(s).seated for s in seq]


def test_one_noisy_channel_is_not_a_person():
    assert ONE_NOISY.seated  # the plain per-second rule is fooled
    assert not looks_occupied(ONE_NOISY, SEAT, 0.6, 2)
    assert run([ONE_NOISY] * 10) == [False] * 10


def test_sitting_needs_enter_seconds_in_a_row():
    assert run([SITTING, EMPTY, SITTING, SITTING, SITTING]) == [False, False, False, True, True]


def test_short_flicker_while_sitting_keeps_seated():
    seq = [SITTING, SITTING, EMPTY, EMPTY, SITTING, EMPTY, EMPTY, EMPTY]
    assert run(seq) == [False, True, True, True, True, True, True, False]


def test_debounced_second_carries_cop():
    f = PresenceFilter(SEAT, 0.6)
    f.update(SITTING)
    held = f.update(SITTING)
    assert held.seated and held.cop is not None
    gone = f.update(EMPTY)
    assert gone.seated and gone.cop is None  # held seated, but no weight to place


def test_config_is_adjustable():
    assert run([ONE_NOISY] * 3, PresenceConfig(min_channels=1, enter_seconds=1)) == [True] * 3
