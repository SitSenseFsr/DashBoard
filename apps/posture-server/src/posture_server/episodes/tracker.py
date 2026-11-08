"""Posture episodes, deviation time and alert state (요구사항 기능 6~8, 상세설계서 4.4).

Per confirmed second:

- P0: deviation time resets, an active alert is resolved.
- P1~P5: deviation time accumulates, also across changes between P1~P5 (설계서 4.4.2).
  Reaching the threshold raises one alert; it stays active (no repeats) until the deviation
  ends (설계서 4.4.3, 요구사항 기능 8-4).
- Not seated, or no confirmed posture (판단 보류): deviation resets and the alert is resolved
  (설계서 4.4.1).

An episode is a run of one confirmed posture (PostureEpisode). Its change type is
``sustained`` when it lasted at least the threshold, ``transient`` otherwise; P0 episodes have
no change type (요구사항 기능 7).

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from dataclasses import dataclass

REFERENCE = "P0"


@dataclass(frozen=True)
class EpisodeStarted:
    posture: str
    start_ms: int


@dataclass(frozen=True)
class EpisodeEnded:
    posture: str
    start_ms: int
    end_ms: int
    change_type: str | None  # 'sustained' | 'transient' | None for P0

    @property
    def duration_s(self) -> int:
        return round((self.end_ms - self.start_ms) / 1000)


@dataclass(frozen=True)
class AlertRaised:
    t_ms: int
    posture: str
    deviation_ms: int


@dataclass(frozen=True)
class AlertResolved:
    t_ms: int


Event = EpisodeStarted | EpisodeEnded | AlertRaised | AlertResolved


@dataclass(frozen=True)
class DeviationState:
    posture: str | None
    deviation_ms: int
    alert_active: bool
    alert_since_ms: int | None
    alert_posture: str | None


class DeviationTracker:
    def __init__(self, threshold_ms: int) -> None:
        self.threshold_ms = threshold_ms
        self._episode: tuple[str, int] | None = None  # (posture, start_ms)
        self._last_end_ms: int | None = None
        self._deviation_start_ms: int | None = None
        self._alert: tuple[int, str] | None = None  # (since_ms, posture)

    def update(self, end_ms: int, posture: str | None) -> tuple[DeviationState, list[Event]]:
        """Feed one second ``[end_ms - 1000, end_ms)`` with its confirmed posture (None when
        not seated or not confirmed)."""
        events: list[Event] = []
        start_ms = end_ms - 1000
        if self._episode is not None and self._episode[0] != posture:
            events.append(self._end_episode())
        if posture is not None and self._episode is None:
            self._episode = (posture, start_ms)
            events.append(EpisodeStarted(posture, start_ms))

        deviation_ms = 0
        if posture is None or posture == REFERENCE:
            self._deviation_start_ms = None
            if self._alert is not None:
                self._alert = None
                events.append(AlertResolved(end_ms))
        else:
            if self._deviation_start_ms is None:
                self._deviation_start_ms = start_ms
            deviation_ms = end_ms - self._deviation_start_ms
            if self._alert is None and deviation_ms >= self.threshold_ms:
                self._alert = (end_ms, posture)
                events.append(AlertRaised(end_ms, posture, deviation_ms))

        self._last_end_ms = end_ms if posture is not None else self._last_end_ms
        return self.state(posture, deviation_ms), events

    def state(self, posture: str | None, deviation_ms: int) -> DeviationState:
        return DeviationState(
            posture=posture,
            deviation_ms=deviation_ms,
            alert_active=self._alert is not None,
            alert_since_ms=self._alert[0] if self._alert else None,
            alert_posture=self._alert[1] if self._alert else None,
        )

    def close(self, t_ms: int) -> list[Event]:
        """End the current episode and resolve the alert (user change, shutdown)."""
        events: list[Event] = []
        if self._episode is not None:
            events.append(self._end_episode())
        if self._alert is not None:
            self._alert = None
            events.append(AlertResolved(t_ms))
        self._deviation_start_ms = None
        return events

    def _end_episode(self) -> EpisodeEnded:
        assert self._episode is not None
        posture, start_ms = self._episode
        end_ms = self._last_end_ms if self._last_end_ms is not None else start_ms
        self._episode = None
        if posture == REFERENCE:
            change_type = None
        elif end_ms - start_ms >= self.threshold_ms:
            change_type = "sustained"
        else:
            change_type = "transient"
        return EpisodeEnded(posture, start_ms, end_ms, change_type)
