from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.dropout import (
    HOLD_SECONDS,
    DropoutFiller,
    dropout_channels,
    valid_medians,
)
from posture_server.sensors.layout import load_layout

SEAT = load_layout().seat
WIRED = list(range(16))


def loaded(**over: int) -> list[int]:
    raw = [2000] * 16
    for k, v in over.items():
        raw[int(k[1:])] = v
    return raw


def test_single_zero_among_loaded_channels_is_a_dropout():
    assert dropout_channels(loaded(c1=0), WIRED) == {1}


def test_empty_chair_zeros_are_real():
    assert dropout_channels([0] * 16, WIRED) == set()


def test_zero_with_most_channels_unloaded_is_real():
    raw = [0] * 16
    raw[0] = raw[1] = raw[2] = 3000
    assert dropout_channels(raw, WIRED) == set()


def test_median_ignores_dropout_samples():
    frames = [loaded(c1=0)] * 5 + [loaded(c1=1000)] * 15
    assert valid_medians(frames, 16, WIRED)[1] == 1000


def test_channel_missing_when_most_samples_drop():
    frames = [loaded(c1=0)] * 15 + [loaded(c1=1000)] * 5
    assert valid_medians(frames, 16, WIRED)[1] is None


def test_missing_channel_holds_last_value_then_zero():
    f = DropoutFiller(16)
    good = summarize_second([loaded(c1=1200)] * 20, SEAT, 16, 0.6, f)
    assert good.missing == ()
    for _ in range(HOLD_SECONDS):
        s = summarize_second([loaded(c1=0)] * 20, SEAT, 16, 0.6, f)
        assert s.missing == (1,)
        assert s.median[1] == 1200
    s = summarize_second([loaded(c1=0)] * 20, SEAT, 16, 0.6, f)
    assert s.median[1] == 0


def test_channels_unloaded_by_a_posture_change_read_zero_after_two_seconds():
    """Leaning forward without standing up takes the load off the back row. Those zeros look
    like dropouts, so the upright values stay for the hold; it must not outlast 2 s."""
    f = DropoutFiller(16)
    summarize_second([loaded()] * 20, SEAT, 16, 0.6, f)
    lean = [loaded(c0=0, c1=0, c9=0)] * 20
    held = [summarize_second(lean, SEAT, 16, 0.6, f) for _ in range(2)]
    assert [[s.median[k] for k in (0, 1, 9)] for s in held] == [[2000] * 3] * 2
    after = summarize_second(lean, SEAT, 16, 0.6, f)
    assert [after.median[k] for k in (0, 1, 9)] == [0, 0, 0]
    assert after.missing == (0, 1, 9)  # still reported while the zeros last


def test_standing_up_still_reads_empty_with_dropout_filler():
    f = DropoutFiller(16)
    summarize_second([loaded()] * 20, SEAT, 16, 0.6, f)
    s = summarize_second([[0] * 16] * 20, SEAT, 16, 0.6, f)
    assert s.seated is False
    assert s.missing == ()
