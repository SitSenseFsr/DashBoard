import sqlite3

import pytest

from posture_server.adapters.db.store import SCHEMA_VERSION, Store, iso
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import load_layout
from posture_server.sessions.monitor import SeatMonitor
from posture_server.sessions.tracker import SessionTracker

T0 = 1_762_000_000_000

TABLES = {
    "user",
    "baseline",
    "sensor_layout",
    "session",
    "sensor_frame",
    "sensor_value",
    "posture_record",
    "posture_episode",
    "alert_event",
}


def summary(seated: bool) -> SecondSummary:
    median = [100 * (k + 1) for k in range(16)] if seated else [0] * 16
    return SecondSummary(
        frames=20,
        median=median,
        norm=[m / 4095 for m in median],
        total=sum(median) / 4095,
        seated=seated,
        cop=(0.1, -0.2) if seated else None,
        balance=(0.05, -0.1),
    )


@pytest.fixture
def layout():
    return load_layout()


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "data" / "test.db"


class Recorder:
    """The monitor plus the store it writes to, closed together (as the app does)."""

    def __init__(self, store: Store, tracker: SessionTracker) -> None:
        self.store = store
        self.monitor = SeatMonitor(store, load_layout().seat, tracker)

    def on_second(self, end_ms: int, s: SecondSummary) -> None:
        self.monitor.on_second(end_ms, s)

    def close(self) -> None:
        self.monitor.close()
        self.store.close()


def count(path, table, where="1"):
    with sqlite3.connect(path) as conn:
        return conn.execute(f"SELECT COUNT(*) FROM {table} WHERE {where}").fetchone()[0]


def test_creates_schema_layout_and_default_user(db_path, layout):
    store = Store(db_path, layout)
    store.close()
    with sqlite3.connect(db_path) as conn:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert TABLES <= tables
        assert conn.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION
        assert conn.execute("SELECT user_name FROM user WHERE user_id = 1").fetchone() == (
            "기본 사용자",
        )
        s01 = conn.execute(
            "SELECT part, side, region, pos_x, pos_y, channel FROM sensor_layout"
            " WHERE sensor_id = 'S01'"
        ).fetchone()
        assert s01 == ("seat", "left", "front", -1.0, -1.0, 0)
    assert count(db_path, "sensor_layout") == 22
    assert count(db_path, "sensor_layout", "channel IS NULL") == 6


def test_reopening_keeps_data_and_one_default_user(db_path, layout):
    Store(db_path, layout).close()
    Store(db_path, layout).close()
    assert count(db_path, "user") == 1


def test_monitor_stores_seconds_inside_a_session(db_path, layout):
    recorder = Recorder(Store(db_path, layout), SessionTracker(away_timeout_s=3))
    flags = [False, False, True, True, True, False, False, False, False, False]
    for i, seated in enumerate(flags):
        recorder.on_second(T0 + (i + 1) * 1000, summary(seated))
    recorder.close()

    # session: seconds 2..4 seated, ends 3 s after the last seated second → 4 empty seconds stored
    with sqlite3.connect(db_path) as conn:
        sessions = conn.execute("SELECT start_at, end_at, mode, user_id FROM session").fetchall()
        assert sessions == [(iso(T0 + 2000), iso(T0 + 5000), "normal", 1)]
        seqs = [r[0] for r in conn.execute("SELECT seq FROM sensor_frame ORDER BY seq")]
        assert seqs == [1, 2, 3, 4, 5, 6]
        assert conn.execute("SELECT frame_count FROM sensor_frame LIMIT 1").fetchone() == (20,)
        values = conn.execute(
            "SELECT sensor_id, raw_value FROM sensor_value WHERE frame_id = 1"
            " AND sensor_id IN ('S01', 'S16') ORDER BY sensor_id"
        ).fetchall()
        assert values == [("S01", 100), ("S16", 1600)]
        records = conn.execute(
            "SELECT is_seated, lr_ratio, cop_x, posture FROM posture_record ORDER BY record_id"
        ).fetchall()
        assert records[0] == (1, 0.05, 0.1, None)
        assert records[-1] == (0, 0.05, None, None)
    assert count(db_path, "sensor_value") == 6 * 16
    assert count(db_path, "posture_record") == 6


def test_close_ends_the_open_session(db_path, layout):
    recorder = Recorder(Store(db_path, layout), SessionTracker(30))
    recorder.on_second(T0 + 1000, summary(True))
    recorder.on_second(T0 + 2000, summary(True))
    recorder.close()
    assert count(db_path, "session", f"end_at = '{iso(T0 + 2000)}'") == 1


def test_dangling_session_is_closed_on_next_start(db_path, layout):
    store = Store(db_path, layout)
    recorder = Recorder(store, SessionTracker(30))
    recorder.on_second(T0 + 1000, summary(True))
    recorder.on_second(T0 + 2000, summary(True))
    store.close()  # simulate a crash: the session was never ended
    assert count(db_path, "session", "end_at IS NULL") == 1

    Recorder(Store(db_path, layout), SessionTracker(30)).close()
    assert count(db_path, "session", f"end_at = '{iso(T0 + 2000)}'") == 1


def test_storage_error_does_not_raise(db_path, layout, caplog):
    store = Store(db_path, layout)
    recorder = Recorder(store, SessionTracker(30))
    store.conn.close()  # every write will now fail
    recorder.on_second(T0 + 1000, summary(True))  # must not raise
    assert "failed" in caplog.text
