from posture_server.adapters.mock.source import MockSource
from posture_server.sensors.aggregate import summarize_second
from posture_server.sensors.layout import load_layout

SEAT = load_layout().seat


def seconds(source, start, end):
    """Aggregate mock frames second by second over [start, end)."""
    out = []
    for s in range(start, end):
        raws = [source.frame_at(s + i * 0.05) for i in range(20)]
        out.append(summarize_second(raws, SEAT, 16, 0.6))
    return out


def test_mock_frames_are_valid():
    source = MockSource(SEAT, 16, seed=3)
    for i in range(200):
        raw = source.frame_at(i * 0.05)
        assert len(raw) == 16
        assert all(0 <= v <= 4095 for v in raw)


def test_mock_sits_then_stands_up():
    source = MockSource(SEAT, 16, seed=7, first_stand_after_s=(20, 20))
    summaries = seconds(source, 0, 60)
    assert all(s.seated for s in summaries[2:19])
    assert not any(s.seated for s in summaries[22:30])  # stand lasts at least 10 s
    assert any(s.seated for s in summaries[31:])  # back within 30 s + ramp
    standing = summaries[25]
    assert standing.cop is None
    assert standing.total < 0.2


def test_mock_cop_drifts():
    source = MockSource(SEAT, 16, seed=11, first_stand_after_s=(500, 500))
    xs = [s.cop[0] for s in seconds(source, 0, 120)]
    assert max(xs) - min(xs) > 0.2
    assert all(-0.8 < x < 0.8 for x in xs)
