from posture_server.baseline.calibration import (
    WARN_STOOD_UP,
    WARN_UNSTABLE,
    Calibration,
)
from posture_server.baseline.model import compute_baseline
from posture_server.episodes.tracker import (
    AlertRaised,
    AlertResolved,
    DeviationTracker,
    EpisodeEnded,
    EpisodeStarted,
)
from posture_server.posture.rules import classify
from posture_server.posture.stabilizer import MajorityVote
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import load_layout

SEAT = load_layout().seat


def sec(seated=True, lr=0.0, fb=0.0, frames=20):
    norm = [0.4] * 16 if seated else [0.0] * 16
    return SecondSummary(
        frames=frames,
        median=[int(v * 4095) for v in norm],
        norm=norm,
        total=sum(norm),
        seated=seated and frames > 0,
        cop=(0.0, 0.1) if seated else None,
        balance=(lr, fb),
    )


def run_calibration(cal, plan):
    for item in plan:
        cal.feed(item)


def test_calibration_three_rounds_with_stand_up_between():
    cal = Calibration(1, user_id=1, rounds=3, round_seconds=3)
    assert cal.state == "waiting_seat"
    run_calibration(cal, [sec(False), sec(), sec(), sec()])
    assert cal.state == "waiting_stand" and cal.round == 2
    run_calibration(cal, [sec()])  # still seated: no progress
    assert cal.state == "waiting_stand"
    run_calibration(cal, [sec(False), sec(), sec()])
    assert cal.state == "measuring" and cal.status().collected == 2
    run_calibration(cal, [sec(), sec(False), sec(), sec(), sec()])
    assert cal.state == "done"
    assert len(cal.samples) == 9


def test_standing_up_mid_round_restarts_it():
    cal = Calibration(1, 1, rounds=1, round_seconds=3)
    run_calibration(cal, [sec(), sec(), sec(False)])
    assert cal.state == "waiting_seat" and cal.warning == WARN_STOOD_UP
    run_calibration(cal, [sec()])
    assert cal.warning is None and cal.status().collected == 1


def test_unstable_round_is_measured_again():
    cal = Calibration(1, 1, rounds=1, round_seconds=4)
    run_calibration(cal, [sec(lr=0.0), sec(lr=0.3), sec(lr=-0.3), sec(lr=0.0)])
    assert cal.state == "measuring" and cal.warning == WARN_UNSTABLE
    run_calibration(cal, [sec()] * 4)
    assert cal.state == "done" and len(cal.samples) == 4


def test_cancel_and_no_data():
    cal = Calibration(1, 1)
    cal.feed(sec(frames=0))
    assert cal.warning is not None
    cal.cancel()
    assert cal.status().finished and cal.state == "cancelled"


def test_compute_baseline_means_and_stds():
    b = compute_baseline(7, [sec(lr=0.1, fb=-0.1), sec(lr=0.3, fb=-0.1)], SEAT)
    assert b.user_id == 7
    assert abs(b.lr_mean - 0.2) < 1e-9 and abs(b.lr_std - 0.1) < 1e-9
    assert b.fb_std == 0
    assert set(b.sensor_mean) == {f"S{i:02d}" for i in range(1, 17)}
    assert abs(b.sensor_mean["S01"] - 0.4) < 1e-9


def test_rules_against_baseline():
    b = compute_baseline(1, [sec(lr=0.05, fb=0.1)] * 10, SEAT)
    assert classify(sec(lr=0.05, fb=0.1), b) == "P0"
    assert classify(sec(lr=0.25, fb=0.1), b) == "P3"  # left heavier
    assert classify(sec(lr=-0.2, fb=0.1), b) == "P4"
    assert classify(sec(lr=0.05, fb=0.4), b) == "P1"  # front heavier
    assert classify(sec(lr=0.05, fb=-0.2), b) == "P2"
    assert classify(sec(lr=0.25, fb=0.5), b) == "P1"  # larger relative move wins
    assert classify(sec(seated=False), b) is None


def test_majority_vote_needs_five_and_keeps_previous_on_tie():
    v = MajorityVote()
    assert [v.push(p) for p in ["P0", "P0", "P3", "P0"]] == [None] * 4
    assert v.push("P0") == "P0"
    assert v.push("P3") == "P0"  # P0 x3, P3 x2
    assert v.push("P3") == "P3"  # P0 x2, P3 x3
    v.reset()
    assert v.push("P1") is None


def test_deviation_tracker_alert_once_and_resolve():
    t = DeviationTracker(threshold_ms=3000)
    events = []
    for i, p in enumerate(["P0", "P3", "P3", "P4", "P4", "P4", "P0"]):
        state, ev = t.update((i + 1) * 1000, p)
        events += ev
    kinds = [type(e).__name__ for e in events]
    # deviation P3→P4 is summed (설계서 4.4.2): alert at the 3rd deviating second only once
    assert kinds.count("AlertRaised") == 1
    raised = next(e for e in events if isinstance(e, AlertRaised))
    assert raised.t_ms == 4000 and raised.posture == "P4"
    assert any(isinstance(e, EpisodeStarted) and e.posture == "P0" for e in events[-2:])
    assert any(isinstance(e, AlertResolved) and e.t_ms == 7000 for e in events)
    ended = [e for e in events if isinstance(e, EpisodeEnded)]
    assert [(e.posture, e.change_type) for e in ended] == [
        ("P0", None),
        ("P3", "transient"),
        ("P4", "sustained"),
    ]
    assert state.deviation_ms == 0 and not state.alert_active


def test_away_resets_deviation():
    t = DeviationTracker(threshold_ms=2000)
    t.update(1000, "P3")
    state, _ = t.update(2000, None)
    assert state.deviation_ms == 0
    state, ev = t.update(3000, "P3")
    assert state.deviation_ms == 1000 and not any(isinstance(e, AlertRaised) for e in ev)
