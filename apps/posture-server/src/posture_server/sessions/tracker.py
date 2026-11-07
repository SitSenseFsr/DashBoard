"""Automatic sessions from the per-second ``seated`` flag.

A session starts at the first seated second and ends once the seat has been empty for longer
than ``away_timeout_s``. Short absences (standing up for a moment) stay inside the session.
The session's end time is the end of the last seated second, not the moment the timeout fired.

Pure logic: no database or framework imports, so it can be tested on its own.
"""

from __future__ import annotations

from dataclasses import dataclass

DEFAULT_AWAY_TIMEOUT_S = 30


@dataclass(frozen=True)
class SessionStarted:
    start_ms: int  # start of the first seated second


@dataclass(frozen=True)
class SessionEnded:
    end_ms: int  # end of the last seated second


SessionEvent = SessionStarted | SessionEnded


class SessionTracker:
    def __init__(self, away_timeout_s: float = DEFAULT_AWAY_TIMEOUT_S) -> None:
        if away_timeout_s <= 0:
            raise ValueError("away_timeout_s must be > 0")
        self.away_timeout_ms = int(away_timeout_s * 1000)
        self._open = False
        self._last_seated_end_ms: int | None = None

    @property
    def is_open(self) -> bool:
        return self._open

    def observe(self, end_ms: int, seated: bool) -> SessionEvent | None:
        """Feed one second ``[end_ms - 1000, end_ms)``. Returns the event it caused, if any."""
        if seated:
            self._last_seated_end_ms = end_ms
            if not self._open:
                self._open = True
                return SessionStarted(start_ms=end_ms - 1000)
            return None
        if self._open and self._last_seated_end_ms is not None:
            if end_ms - self._last_seated_end_ms > self.away_timeout_ms:
                return self._end()
        return None

    def close(self) -> SessionEnded | None:
        """End an open session now (server shutdown)."""
        return self._end() if self._open else None

    def _end(self) -> SessionEnded:
        assert self._last_seated_end_ms is not None
        self._open = False
        return SessionEnded(end_ms=self._last_seated_end_ms)
