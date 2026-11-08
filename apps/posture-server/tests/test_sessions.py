import pytest

from posture_server.sessions.tracker import SessionEnded, SessionStarted, SessionTracker

T0 = 1_762_000_000_000  # an arbitrary second boundary in ms


def feed(tracker, seated_flags, start=T0):
    """Feed one flag per second; return [(second_index, event)] for the events produced."""
    events = []
    for i, seated in enumerate(seated_flags):
        event = tracker.observe(start + (i + 1) * 1000, seated)
        if event is not None:
            events.append((i, event))
    return events


def test_empty_seat_never_starts():
    assert feed(SessionTracker(30), [False] * 100) == []


def test_starts_at_first_seated_second():
    tracker = SessionTracker(30)
    events = feed(tracker, [False, False, True, True])
    assert events == [(2, SessionStarted(start_ms=T0 + 2000))]
    assert tracker.is_open


def test_short_absence_keeps_the_session():
    tracker = SessionTracker(30)
    events = feed(tracker, [True] * 5 + [False] * 30 + [True] * 5)
    assert [type(e) for _, e in events] == [SessionStarted]
    assert tracker.is_open


def test_ends_after_timeout_at_last_seated_second():
    tracker = SessionTracker(30)
    events = feed(tracker, [True] * 5 + [False] * 31)
    assert events[-1] == (35, SessionEnded(end_ms=T0 + 5000))
    assert not tracker.is_open


def test_sitting_again_starts_a_new_session():
    tracker = SessionTracker(3)
    events = feed(tracker, [True, True, False, False, False, False, True])
    assert [type(e) for _, e in events] == [SessionStarted, SessionEnded, SessionStarted]


def test_close_ends_open_session_only():
    tracker = SessionTracker(30)
    assert tracker.close() is None
    feed(tracker, [True, True])
    assert tracker.close() == SessionEnded(end_ms=T0 + 2000)
    assert tracker.close() is None


def test_rejects_non_positive_timeout():
    with pytest.raises(ValueError):
        SessionTracker(0)
