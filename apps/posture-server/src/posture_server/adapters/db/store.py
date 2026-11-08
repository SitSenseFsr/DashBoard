"""SQLite storage (상세설계서 5.1). Uses only the standard library ``sqlite3``.

One ``Store`` owns one connection. Writes happen on the event loop thread once per second
(about 20 rows in one transaction), which takes well under a millisecond on a local disk.
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import Grid, SensorLayout

SCHEMA_VERSION = 1
SCHEMA_PATH = Path(__file__).with_name("schema.sql")

DEFAULT_USER_ID = 1
DEFAULT_USER_NAME = "기본 사용자"


def iso(t_ms: int) -> str:
    """Epoch milliseconds → UTC ISO 8601 with milliseconds, e.g. 2026-11-08T03:12:45.000Z."""
    dt = datetime.fromtimestamp(t_ms / 1000, tz=UTC)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t_ms % 1000:03d}Z"


class Store:
    def __init__(self, path: Path | str, layout: SensorLayout) -> None:
        self.path = Path(path)
        if str(path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.execute("PRAGMA journal_mode = WAL")
        self._migrate()
        self._seed_layout(layout)
        self._ensure_default_user()
        # channel -> sensor_id for the seat sensors that are wired to a frame channel
        self._seat_channels = {s.channel: s.id for s in layout.seat.connected()}

    def close(self) -> None:
        self.conn.close()

    # setup -----------------------------------------------------------------------------

    def _migrate(self) -> None:
        version = self.conn.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError(
                f"{self.path}: schema version {version} is newer than this server "
                f"({SCHEMA_VERSION})"
            )
        if version < SCHEMA_VERSION:
            with self.conn:
                self.conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
                self.conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")

    def _seed_layout(self, layout: SensorLayout) -> None:
        """Mirror seeds/sensor_layout.json into sensor_layout. Re-run on every start so the
        table follows the seed file."""
        rows = [*_layout_rows(layout.seat, "seat"), *_layout_rows(layout.back, "back")]
        with self.conn:
            self.conn.executemany(
                """INSERT INTO sensor_layout (sensor_id, part, side, region, pos_x, pos_y, channel)
                   VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (sensor_id) DO UPDATE SET
                     part = excluded.part, side = excluded.side, region = excluded.region,
                     pos_x = excluded.pos_x, pos_y = excluded.pos_y, channel = excluded.channel""",
                rows,
            )

    def _ensure_default_user(self) -> None:
        """Until user management exists (step 2), every session belongs to user 1."""
        with self.conn:
            self.conn.execute(
                "INSERT OR IGNORE INTO user (user_id, user_name, created_at) VALUES (?, ?, ?)",
                (DEFAULT_USER_ID, DEFAULT_USER_NAME, iso(_now_ms())),
            )

    # sessions --------------------------------------------------------------------------

    def close_dangling_sessions(self) -> int:
        """Sessions left open by a crash or kill: end them at their last stored second
        (or their start if nothing was stored). Returns how many were closed."""
        with self.conn:
            cur = self.conn.execute(
                """UPDATE session SET end_at = COALESCE(
                       (SELECT MAX(measured_at) FROM sensor_frame f
                        WHERE f.session_id = session.session_id),
                       start_at)
                   WHERE end_at IS NULL"""
            )
        return cur.rowcount

    def start_session(
        self, start_ms: int, user_id: int = DEFAULT_USER_ID, mode: str = "normal"
    ) -> int:
        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO session (user_id, mode, start_at) VALUES (?, ?, ?)",
                (user_id, mode, iso(start_ms)),
            )
        return int(cur.lastrowid)

    def end_session(self, session_id: int, end_ms: int) -> None:
        with self.conn:
            self.conn.execute(
                "UPDATE session SET end_at = ? WHERE session_id = ?", (iso(end_ms), session_id)
            )

    # per-second records ----------------------------------------------------------------

    def record_second(self, session_id: int, seq: int, end_ms: int, s: SecondSummary) -> int:
        """Store one second: sensor_frame + one sensor_value per wired seat sensor +
        posture_record, in a single transaction. Returns the frame_id."""
        cop_x, cop_y = s.cop if s.cop is not None else (None, None)
        with self.conn:
            cur = self.conn.execute(
                """INSERT INTO sensor_frame (session_id, seq, frame_count, measured_at)
                   VALUES (?, ?, ?, ?)""",
                (session_id, seq, s.frames, iso(end_ms)),
            )
            frame_id = int(cur.lastrowid)
            self.conn.executemany(
                "INSERT INTO sensor_value (frame_id, sensor_id, raw_value) VALUES (?, ?, ?)",
                [(frame_id, sid, s.median[ch]) for ch, sid in self._seat_channels.items()],
            )
            self.conn.execute(
                """INSERT INTO posture_record
                     (frame_id, is_seated, lr_ratio, fb_ratio, cop_x, cop_y)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (frame_id, int(s.seated), s.balance[0], s.balance[1], cop_x, cop_y),
            )
        return frame_id


def _layout_rows(grid: Grid, part: str) -> list[tuple]:
    rows = []
    for s in grid.sensors:
        x = _unit(s.col, grid.cols)
        y = _unit(s.row, grid.rows)
        side = "left" if s.col < grid.cols / 2 else "right"
        if part == "seat":
            region = "front" if s.row < grid.rows / 2 else "back"
        else:
            region = "upper" if s.row < grid.rows / 2 else "lower"
        rows.append((s.id, part, side, region, x, y, s.channel))
    return rows


def _unit(index: int, size: int) -> float:
    """Same mapping as Grid.coordinates(): index → -1..1."""
    return 0.0 if size <= 1 else index / (size - 1) * 2 - 1


def _now_ms() -> int:
    return int(datetime.now(tz=UTC).timestamp() * 1000)
