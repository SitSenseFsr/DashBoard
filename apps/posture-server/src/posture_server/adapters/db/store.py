"""SQLite storage (상세설계서 5.1). Uses only the standard library ``sqlite3``.

One ``Store`` owns one connection. Writes happen on the event loop thread once per second
(about 20 rows in one transaction), which takes well under a millisecond on a local disk.
"""

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from posture_server.baseline.model import Baseline
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import Grid, SensorLayout

SCHEMA_VERSION = 2
SCHEMA_PATH = Path(__file__).with_name("schema.sql")

DEFAULT_USER_ID = 1
DEFAULT_USER_NAME = "기본 사용자"
DEFAULT_THRESHOLD_SEC = 30
ALERT_METHODS = ("dashboard", "vibration")
ACTIVE_USER_KEY = "active_user_id"


@dataclass(frozen=True)
class User:
    user_id: int
    name: str
    threshold_sec: int
    alert_method: str
    created_at: str
    has_baseline: bool


@dataclass(frozen=True)
class AlertRow:
    alert_id: int
    session_id: int
    user_id: int
    posture: str
    alerted_at: str
    method: str
    status: str
    resolved_at: str | None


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

    @property
    def persistent(self) -> bool:
        return str(self.path) != ":memory:"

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
            # Every statement is CREATE ... IF NOT EXISTS, so re-running the script on an older
            # file only adds what is new.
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
        """A fresh chair gets user 1 so it works before anyone adds a profile. Only when there is
        no user at all: a profile that was deleted must not come back on the next start."""
        with self.conn:
            self.conn.execute(
                "INSERT INTO user (user_id, user_name, created_at)"
                " SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user)",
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
        self,
        start_ms: int,
        user_id: int = DEFAULT_USER_ID,
        mode: str = "normal",
        baseline_id: int | None = None,
    ) -> int:
        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO session (user_id, baseline_id, mode, start_at) VALUES (?, ?, ?, ?)",
                (user_id, baseline_id, mode, iso(start_ms)),
            )
        return int(cur.lastrowid)

    def end_session(self, session_id: int, end_ms: int) -> None:
        with self.conn:
            self.conn.execute(
                "UPDATE session SET end_at = ? WHERE session_id = ?", (iso(end_ms), session_id)
            )

    # per-second records ----------------------------------------------------------------

    def record_second(
        self,
        session_id: int,
        seq: int,
        end_ms: int,
        s: SecondSummary,
        posture: str | None = None,
    ) -> int:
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
                     (frame_id, is_seated, lr_ratio, fb_ratio, cop_x, cop_y, posture)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (frame_id, int(s.seated), s.balance[0], s.balance[1], cop_x, cop_y, posture),
            )
        return frame_id

    # users -----------------------------------------------------------------------------

    _USER_SELECT = """SELECT u.user_id, u.user_name, u.threshold_sec, u.alert_method, u.created_at,
                             EXISTS (SELECT 1 FROM baseline b
                                     WHERE b.user_id = u.user_id AND b.is_active = 1) AS has_bl
                      FROM user u"""

    def list_users(self) -> list[User]:
        rows = self.conn.execute(self._USER_SELECT + " ORDER BY u.user_id").fetchall()
        return [_user(r) for r in rows]

    def get_user(self, user_id: int) -> User | None:
        row = self.conn.execute(self._USER_SELECT + " WHERE u.user_id = ?", (user_id,)).fetchone()
        return _user(row) if row else None

    def create_user(self, name: str, t_ms: int | None = None) -> User:
        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO user (user_name, threshold_sec, alert_method, created_at) "
                "VALUES (?, ?, 'dashboard', ?)",
                (name, DEFAULT_THRESHOLD_SEC, iso(t_ms if t_ms is not None else _now_ms())),
            )
        user = self.get_user(int(cur.lastrowid))
        assert user is not None
        return user

    def update_user(
        self,
        user_id: int,
        name: str | None = None,
        threshold_sec: int | None = None,
        alert_method: str | None = None,
    ) -> User | None:
        with self.conn:
            if name is not None:
                self.conn.execute(
                    "UPDATE user SET user_name = ? WHERE user_id = ?", (name, user_id)
                )
            if threshold_sec is not None:
                self.conn.execute(
                    "UPDATE user SET threshold_sec = ? WHERE user_id = ?", (threshold_sec, user_id)
                )
            if alert_method is not None:
                if alert_method not in ALERT_METHODS:
                    raise ValueError(f"alert_method must be one of {ALERT_METHODS}")
                self.conn.execute(
                    "UPDATE user SET alert_method = ? WHERE user_id = ?", (alert_method, user_id)
                )
        return self.get_user(user_id)

    def delete_user(self, user_id: int) -> bool:
        """Delete the user and everything recorded for them, children first, in one transaction
        (nothing is deleted if a step fails). False when there is no such user. The schema has no
        ON DELETE CASCADE on purpose: an existing database file could not be given one."""
        if self.get_user(user_id) is None:
            return False
        sessions = "SELECT session_id FROM session WHERE user_id = ?"
        frames = f"SELECT frame_id FROM sensor_frame WHERE session_id IN ({sessions})"
        episodes = f"SELECT episode_id FROM posture_episode WHERE session_id IN ({sessions})"
        steps = (
            f"DELETE FROM alert_event WHERE episode_id IN ({episodes})",
            f"DELETE FROM posture_episode WHERE session_id IN ({sessions})",
            f"DELETE FROM posture_record WHERE frame_id IN ({frames})",
            f"DELETE FROM sensor_value WHERE frame_id IN ({frames})",
            f"DELETE FROM sensor_frame WHERE session_id IN ({sessions})",
            "DELETE FROM session WHERE user_id = ?",
            "DELETE FROM baseline WHERE user_id = ?",
            "DELETE FROM user WHERE user_id = ?",
        )
        with self.conn:
            for sql in steps:
                self.conn.execute(sql, (user_id,) * (sql.count("?")))
        return True

    def get_active_user_id(self) -> int:
        row = self.conn.execute(
            "SELECT value FROM app_setting WHERE key = ?", (ACTIVE_USER_KEY,)
        ).fetchone()
        if row is not None and self.get_user(int(row[0])) is not None:
            return int(row[0])
        first = self.conn.execute("SELECT MIN(user_id) FROM user").fetchone()[0]
        return int(first) if first is not None else DEFAULT_USER_ID

    def set_active_user_id(self, user_id: int) -> None:
        with self.conn:
            self.conn.execute(
                "INSERT INTO app_setting (key, value) VALUES (?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                (ACTIVE_USER_KEY, str(user_id)),
            )

    def get_setting(self, key: str) -> str | None:
        row = self.conn.execute("SELECT value FROM app_setting WHERE key = ?", (key,)).fetchone()
        return None if row is None else str(row[0])

    def set_setting(self, key: str, value: str) -> None:
        with self.conn:
            self.conn.execute(
                "INSERT INTO app_setting (key, value) VALUES (?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                (key, value),
            )

    # baselines -------------------------------------------------------------------------

    def insert_baseline(self, b: Baseline, t_ms: int) -> Baseline:
        """Store a new Baseline and make it the user's only active one."""
        with self.conn:
            self.conn.execute("UPDATE baseline SET is_active = 0 WHERE user_id = ?", (b.user_id,))
            cur = self.conn.execute(
                """INSERT INTO baseline
                     (user_id, sensor_mean, sensor_std, lr_ratio_mean, lr_ratio_std,
                      fb_ratio_mean, fb_ratio_std, cop_x_mean, cop_y_mean, back_contact_mean,
                      is_active, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                (
                    b.user_id,
                    json.dumps(b.sensor_mean),
                    json.dumps(b.sensor_std),
                    b.lr_mean,
                    b.lr_std,
                    b.fb_mean,
                    b.fb_std,
                    b.cop_x_mean,
                    b.cop_y_mean,
                    b.back_contact_mean,
                    iso(t_ms),
                ),
            )
        stored = self.get_baseline(int(cur.lastrowid))
        assert stored is not None
        return stored

    def get_baseline(self, baseline_id: int) -> Baseline | None:
        row = self.conn.execute(
            "SELECT * FROM baseline WHERE baseline_id = ?", (baseline_id,)
        ).fetchone()
        return _baseline(row) if row else None

    def get_active_baseline(self, user_id: int) -> Baseline | None:
        row = self.conn.execute(
            "SELECT * FROM baseline WHERE user_id = ? AND is_active = 1 "
            "ORDER BY baseline_id DESC LIMIT 1",
            (user_id,),
        ).fetchone()
        return _baseline(row) if row else None

    def list_baselines(self, user_id: int) -> list[tuple[Baseline, bool]]:
        rows = self.conn.execute(
            "SELECT * FROM baseline WHERE user_id = ? ORDER BY baseline_id DESC", (user_id,)
        ).fetchall()
        return [(_baseline(r), bool(r["is_active"])) for r in rows]

    def activate_baseline(self, baseline_id: int) -> Baseline | None:
        b = self.get_baseline(baseline_id)
        if b is None:
            return None
        with self.conn:
            self.conn.execute("UPDATE baseline SET is_active = 0 WHERE user_id = ?", (b.user_id,))
            self.conn.execute(
                "UPDATE baseline SET is_active = 1 WHERE baseline_id = ?", (baseline_id,)
            )
        return b

    # episodes and alerts ---------------------------------------------------------------

    def start_episode(self, session_id: int, posture: str, start_ms: int) -> int:
        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO posture_episode (session_id, posture, start_at) VALUES (?, ?, ?)",
                (session_id, posture, iso(start_ms)),
            )
        return int(cur.lastrowid)

    def end_episode(
        self, episode_id: int, end_ms: int, duration_sec: int, change_type: str | None
    ) -> None:
        with self.conn:
            self.conn.execute(
                "UPDATE posture_episode SET end_at = ?, duration_sec = ?, change_type = ? "
                "WHERE episode_id = ?",
                (iso(end_ms), duration_sec, change_type, episode_id),
            )

    def raise_alert(self, episode_id: int, t_ms: int, method: str) -> int:
        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO alert_event (episode_id, alerted_at, method, status) "
                "VALUES (?, ?, ?, 'raised')",
                (episode_id, iso(t_ms), method),
            )
        return int(cur.lastrowid)

    def resolve_alert(self, alert_id: int, t_ms: int) -> None:
        with self.conn:
            self.conn.execute(
                "UPDATE alert_event SET status = 'resolved', resolved_at = ? WHERE alert_id = ?",
                (iso(t_ms), alert_id),
            )

    def list_alerts(
        self,
        user_id: int | None = None,
        from_iso: str | None = None,
        to_iso: str | None = None,
        limit: int = 100,
    ) -> list[AlertRow]:
        where, args = ["1"], []
        if user_id is not None:
            where.append("s.user_id = ?")
            args.append(user_id)
        if from_iso is not None:
            where.append("a.alerted_at >= ?")
            args.append(from_iso)
        if to_iso is not None:
            where.append("a.alerted_at < ?")
            args.append(to_iso)
        rows = self.conn.execute(
            f"""SELECT a.alert_id, e.session_id, s.user_id, e.posture, a.alerted_at, a.method,
                       a.status, a.resolved_at
                FROM alert_event a
                JOIN posture_episode e ON e.episode_id = a.episode_id
                JOIN session s ON s.session_id = e.session_id
                WHERE {" AND ".join(where)}
                ORDER BY a.alerted_at DESC LIMIT ?""",
            (*args, limit),
        ).fetchall()
        return [AlertRow(*tuple(r)) for r in rows]


def _user(row: sqlite3.Row) -> User:
    return User(
        user_id=row["user_id"],
        name=row["user_name"],
        threshold_sec=row["threshold_sec"],
        alert_method=row["alert_method"],
        created_at=row["created_at"],
        has_baseline=bool(row["has_bl"]),
    )


def _baseline(row: sqlite3.Row) -> Baseline:
    return Baseline(
        user_id=row["user_id"],
        sensor_mean=json.loads(row["sensor_mean"]),
        sensor_std=json.loads(row["sensor_std"]),
        lr_mean=row["lr_ratio_mean"],
        lr_std=row["lr_ratio_std"],
        fb_mean=row["fb_ratio_mean"],
        fb_std=row["fb_ratio_std"],
        cop_x_mean=row["cop_x_mean"],
        cop_y_mean=row["cop_y_mean"],
        back_contact_mean=row["back_contact_mean"],
        baseline_id=row["baseline_id"],
        created_ms=_parse_iso(row["created_at"]),
    )


def _parse_iso(text: str) -> int:
    return int(datetime.strptime(text, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=UTC).timestamp()
               * 1000)


def _layout_rows(grid: Grid, part: str) -> list[tuple]:
    rows = []
    for s in grid.sensors:
        x = _unit(s.col, grid.cols)
        y = _unit(s.row, grid.rows)
        side = _half(s.col, grid.cols, "left", "right")
        if part == "seat":
            region = _half(s.row, grid.rows, "front", "back")
        else:
            region = _half(s.row, grid.rows, "upper", "lower")
        rows.append((s.id, part, side, region, x, y, s.channel))
    return rows


def _half(index: int, size: int, low: str, high: str) -> str:
    """Which half an index falls in; an odd grid's middle row or column is 'center'."""
    middle = (size - 1) / 2
    return low if index < middle else high if index > middle else "center"


def _unit(index: int, size: int) -> float:
    """Same mapping as Grid.coordinates(): index → -1..1."""
    return 0.0 if size <= 1 else index / (size - 1) * 2 - 1


def _now_ms() -> int:
    return int(datetime.now(tz=UTC).timestamp() * 1000)
