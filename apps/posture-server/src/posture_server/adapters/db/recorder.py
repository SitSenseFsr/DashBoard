"""Connects the 1-second clock to storage: sessions from ``seated``, one stored row set per
second while a session is open.

Seconds are stored only inside a session, including the short absences that do not end it,
so an empty chair does not fill the database. A storage error is logged and the live stream
keeps running (요구사항 명세서 성능 4: 일부 오류가 전체 동작을 멈추지 않는다).
"""

from __future__ import annotations

import logging

from posture_server.adapters.db.store import Store
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sessions.tracker import SessionEnded, SessionStarted, SessionTracker

log = logging.getLogger(__name__)


class Recorder:
    def __init__(self, store: Store, tracker: SessionTracker) -> None:
        self.store = store
        self.tracker = tracker
        self.session_id: int | None = None
        self._seq = 0
        closed = store.close_dangling_sessions()
        if closed:
            log.warning("closed %d session(s) left open by a previous run", closed)

    def on_second(self, end_ms: int, summary: SecondSummary) -> None:
        try:
            self._on_second(end_ms, summary)
        except Exception:  # noqa: BLE001 - storage must never stop the live stream
            log.exception("failed to store second %d", end_ms)

    def _on_second(self, end_ms: int, summary: SecondSummary) -> None:
        event = self.tracker.observe(end_ms, summary.seated)
        if isinstance(event, SessionStarted):
            self.session_id = self.store.start_session(event.start_ms)
            log.info("session %d started", self.session_id)
        elif isinstance(event, SessionEnded):
            self._end(event)
            return
        if self.session_id is not None:
            self._seq += 1
            self.store.record_second(self.session_id, self._seq, end_ms, summary)

    def close(self) -> None:
        """End the open session (if any) and close the database."""
        try:
            event = self.tracker.close()
            if event is not None:
                self._end(event)
        finally:
            self.store.close()

    def _end(self, event: SessionEnded) -> None:
        if self.session_id is None:
            return
        self.store.end_session(self.session_id, event.end_ms)
        log.info("session %d ended", self.session_id)
        self.session_id = None
