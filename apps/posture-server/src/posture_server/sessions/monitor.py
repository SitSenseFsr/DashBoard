"""Per-second work for the chair: sessions, calibration, posture, deviation and alerts, and
what gets stored. One ``SeatMonitor`` serves the one user who is sitting on the chair now
(the active profile).

Order for each closed second:

0. Seat confirmation: after a long absence (or the first seat since the server started) the
   monitor waits until the sitter confirms who they are. While it waits nothing below runs, so
   nothing is judged or stored for a profile that may be the wrong person.
1. Session lifecycle from ``seated`` (start, end after the away timeout).
2. While a calibration runs: feed it, store the Baseline when it is done. No posture or
   alert is judged during calibration.
3. Otherwise, with an active Baseline: the active classifier (rules or a trained model,
   posture/model.py) → 5-vote majority → deviation tracker.
   Without a personal Baseline the standard one (baseline/standard.py) stands in, when the
   server loaded it; then every classifier judges from the first seated second. Without either,
   only a classifier that does not need one (``needs_baseline`` False, e.g. a model on raw
   ``x_`` values) judges; otherwise ``posture`` and ``alert`` stay None.
4. Store the second, episodes and alerts.

Storage goes through ``Repository`` (the SQLite ``Store`` in production). A storage error is
logged and the live stream keeps going (요구사항 성능 3-3). This module imports neither
FastAPI nor sqlite3.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import Any, Protocol

from posture_server.baseline.calibration import Calibration, CalibrationStatus
from posture_server.baseline.model import Baseline, compute_baseline
from posture_server.episodes.tracker import (
    AlertRaised,
    AlertResolved,
    DeviationTracker,
    EpisodeEnded,
    EpisodeStarted,
    Event,
)
from posture_server.posture.model import (
    RULES_ID,
    Classifier,
    Inference,
    ModelInfo,
    RulesClassifier,
)
from posture_server.posture.stabilizer import MajorityVote
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import Grid, SensorLayout
from posture_server.sessions.tracker import SessionEnded, SessionStarted, SessionTracker

log = logging.getLogger(__name__)

# Away this long (or the first seat after the server started) and the next sitter is asked
# whether they are the active profile. Unrelated to the 30 s that ends a session.
RESEAT_CONFIRM_MS = 10 * 60 * 1000
ACTIVE_MODEL_KEY = "active_model_id"  # app_setting: the classifier chosen last time


class Repository(Protocol):
    def get_active_user_id(self) -> int: ...
    def set_active_user_id(self, user_id: int) -> None: ...
    def get_setting(self, key: str) -> str | None: ...
    def set_setting(self, key: str, value: str) -> None: ...
    def get_user(self, user_id: int) -> Any: ...
    def get_active_baseline(self, user_id: int) -> Baseline | None: ...
    def insert_baseline(self, b: Baseline, t_ms: int) -> Baseline: ...
    def close_dangling_sessions(self) -> int: ...
    def start_session(
        self, start_ms: int, user_id: int, mode: str, baseline_id: int | None
    ) -> int: ...
    def end_session(self, session_id: int, end_ms: int) -> None: ...
    def record_second(
        self, session_id: int, seq: int, end_ms: int, s: SecondSummary, posture: str | None
    ) -> int: ...
    def start_episode(self, session_id: int, posture: str, start_ms: int) -> int: ...
    def end_episode(
        self, episode_id: int, end_ms: int, duration_sec: int, change_type: str | None
    ) -> None: ...
    def raise_alert(self, episode_id: int, t_ms: int, method: str) -> int: ...
    def resolve_alert(self, alert_id: int, t_ms: int) -> None: ...


class MonitorError(Exception):
    """A request that cannot be done in the current state. ``code`` is machine-readable."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class SecondResult:
    posture: str | None
    deviation_ms: int
    alert: tuple[bool, int | None, str | None] | None  # (active, since_ms, posture)
    calibration: CalibrationStatus | None
    inference: Inference | None = None  # this second's raw decision, before the majority vote


class SeatMonitor:
    def __init__(
        self,
        repo: Repository,
        seat: Grid,
        tracker: SessionTracker,
        on_change: Callable[[], None] | None = None,
        reseat_confirm_ms: int = RESEAT_CONFIRM_MS,
        layout: SensorLayout | None = None,
        classifiers: dict[str, Classifier] | None = None,
        standard_baseline: Baseline | None = None,
    ) -> None:
        self.repo = repo
        self.seat = seat
        self.layout = layout  # trained models need it for the feature row; the rules do not
        self.classifiers: dict[str, Classifier] = {RULES_ID: RulesClassifier()}
        if layout is not None:
            self.classifiers.update(classifiers or {})
        # Stands in for a sitter's own Baseline until they calibrate, so nothing needs one.
        self.standard_baseline = standard_baseline
        if standard_baseline is not None:
            for c in self.classifiers.values():
                c.info = replace(c.info, needs_baseline=False)
        # Start with the classifier chosen last time, if it is still there.
        saved = repo.get_setting(ACTIVE_MODEL_KEY)
        self.model_id = saved if saved in self.classifiers else RULES_ID
        self.sessions = tracker
        self.on_change = on_change  # hello changed: user, threshold, baseline, model
        self.session_id: int | None = None
        self.session_mode = "normal"
        self._seq = 0
        self._next_calibration_id = 1
        self.calibration: Calibration | None = None
        self._last_end_ms: int | None = None
        self.reseat_confirm_ms = reseat_confirm_ms
        self.pending = False  # waiting for the sitter to confirm the active profile
        self._last_seated_ms: int | None = None
        self._seat_confirmed = False  # someone confirmed since the server started
        self._episode_id: int | None = None
        self._alert_id: int | None = None
        closed = repo.close_dangling_sessions()
        if closed:
            log.warning("closed %d session(s) left open by a previous run", closed)
        self.user_id = repo.get_active_user_id()
        self.baseline: Baseline | None = None
        self.threshold_ms = 30_000
        self.alert_method = "dashboard"
        self.vote = MajorityVote()
        self.deviation = DeviationTracker(self.threshold_ms)
        self._load_user()

    # state for hello -------------------------------------------------------------------

    def user(self) -> Any:
        return self.repo.get_user(self.user_id)

    def _load_user(self) -> None:
        user = self.repo.get_user(self.user_id)
        self.threshold_ms = int(user.threshold_sec) * 1000 if user else 30_000
        self.alert_method = user.alert_method if user else "dashboard"
        self.deviation.threshold_ms = self.threshold_ms
        self.baseline = self.repo.get_active_baseline(self.user_id)

    def _changed(self) -> None:
        if self.on_change is not None:
            self.on_change()

    # per second ------------------------------------------------------------------------

    def on_second(self, end_ms: int, s: SecondSummary) -> SecondResult:
        self._last_end_ms = end_ms
        self._check_reseat(end_ms, s.seated)
        if self.pending:
            return SecondResult(None, 0, None, None)
        try:
            self._session_step(end_ms, s)
        except Exception:  # noqa: BLE001 - storage must never stop the live stream
            log.exception("session step failed at %d", end_ms)

        cal = self.calibration
        if cal is not None and not cal.status().finished:
            cal.feed(s)
            if cal.state == "done":
                self._finish_calibration(cal, end_ms)
            self._store_second(end_ms, s, None)
            return SecondResult(None, 0, None, cal.status())

        baseline = self.baseline or self.standard_baseline
        if baseline is None and self.classifiers[self.model_id].info.needs_baseline:
            self._store_second(end_ms, s, None)
            return SecondResult(None, 0, None, None)

        inference = None
        if s.seated:
            inference = self._infer(s, baseline)
            confirmed = self.vote.push(inference.prediction) if inference is not None else None
        else:
            self.vote.reset()
            confirmed = None
        state, events = self.deviation.update(end_ms, confirmed)
        self._apply(events)
        self._store_second(end_ms, s, confirmed)
        alert = (state.alert_active, state.alert_since_ms, state.alert_posture)
        return SecondResult(confirmed, state.deviation_ms, alert, None, inference)

    def _infer(self, s: SecondSummary, baseline: Baseline | None) -> Inference | None:
        try:
            return self.classifiers[self.model_id].infer(s, baseline, self.layout)
        except Exception:  # noqa: BLE001 - a model error must never stop the live stream
            log.exception("model %s failed on a second", self.model_id)
            return None

    def _check_reseat(self, end_ms: int, seated: bool) -> None:
        """Start waiting for confirmation when someone sits down after a long absence."""
        if not seated:
            return
        last = self._last_seated_ms
        away = last is not None and end_ms - last > self.reseat_confirm_ms
        self._last_seated_ms = end_ms
        if self.pending or self._calibrating():
            return
        if away or not self._seat_confirmed:
            self._restart_session("normal")  # an open session must not outlive the absence
            self.pending = True
            log.info("waiting for the sitter to confirm user %d", self.user_id)
            self._changed()

    def confirm(self) -> None:
        """The sitter says they are the active profile (or picked one): judging may start."""
        self._seat_confirmed = True
        if self.pending:
            self.pending = False
            self._changed()

    def _session_step(self, end_ms: int, s: SecondSummary) -> None:
        event = self.sessions.observe(end_ms, s.seated)
        if isinstance(event, SessionStarted):
            self.session_id = self.repo.start_session(
                event.start_ms,
                self.user_id,
                self.session_mode,
                self.baseline.baseline_id if self.baseline else None,
            )
            log.info("session %d started (%s)", self.session_id, self.session_mode)
        elif isinstance(event, SessionEnded):
            self._end_session(event.end_ms)

    def _end_session(self, end_ms: int) -> None:
        self._apply(self.deviation.close(end_ms))
        if self.session_id is None:
            return
        self.repo.end_session(self.session_id, end_ms)
        log.info("session %d ended", self.session_id)
        self.session_id = None

    def _restart_session(self, mode: str) -> None:
        """End the open session now so the next seated second starts one with ``mode``
        (calibration starts or ends, the user changes)."""
        self.session_mode = mode
        try:
            event = self.sessions.close()
            if event is not None:
                self._end_session(event.end_ms)
            else:
                self._apply(self.deviation.close(self._last_end_ms or 0))
        except Exception:  # noqa: BLE001
            log.exception("failed to end session")
        self.vote.reset()

    def _store_second(self, end_ms: int, s: SecondSummary, posture: str | None) -> None:
        if self.session_id is None:
            return
        try:
            self._seq += 1
            self.repo.record_second(self.session_id, self._seq, end_ms, s, posture)
        except Exception:  # noqa: BLE001
            log.exception("failed to store second %d", end_ms)

    def _apply(self, events: list[Event]) -> None:
        for e in events:
            try:
                self._apply_one(e)
            except Exception:  # noqa: BLE001
                log.exception("failed to store %s", e)

    def _apply_one(self, e: Event) -> None:
        if isinstance(e, EpisodeStarted):
            self._episode_id = (
                self.repo.start_episode(self.session_id, e.posture, e.start_ms)
                if self.session_id is not None
                else None
            )
        elif isinstance(e, EpisodeEnded):
            if self._episode_id is not None:
                self.repo.end_episode(self._episode_id, e.end_ms, e.duration_s, e.change_type)
            self._episode_id = None
        elif isinstance(e, AlertRaised):
            log.info("alert raised: %s for %d ms", e.posture, e.deviation_ms)
            if self.alert_method == "vibration":
                log.warning("vibration alerts are not wired to the firmware yet")
            if self._episode_id is not None:
                self._alert_id = self.repo.raise_alert(self._episode_id, e.t_ms, self.alert_method)
        elif isinstance(e, AlertResolved):
            if self._alert_id is not None:
                self.repo.resolve_alert(self._alert_id, e.t_ms)
            self._alert_id = None

    # requests --------------------------------------------------------------------------

    def set_active_user(self, user_id: int) -> None:
        if self.repo.get_user(user_id) is None:
            raise MonitorError("user_not_found", f"사용자 {user_id}가 없습니다")
        if self._calibrating():
            raise MonitorError(
                "calibration_running", "Calibration 중에는 사용자를 바꿀 수 없습니다"
            )
        if user_id == self.user_id:
            self.confirm()
            return
        self._restart_session("normal")
        self.user_id = user_id
        self.repo.set_active_user_id(user_id)
        self._load_user()
        self._seat_confirmed = True
        self.pending = False
        self._changed()

    def models(self) -> list[ModelInfo]:
        return [c.info for c in self.classifiers.values()]

    def model(self) -> ModelInfo:
        return self.classifiers[self.model_id].info

    def set_model(self, model_id: str) -> None:
        """Decide with another classifier from the next second on. The vote starts over so the
        old model's decisions do not count; deviation time and alerts continue."""
        if model_id not in self.classifiers:
            raise MonitorError("model_not_found", f"모델 {model_id}가 없습니다")
        if model_id == self.model_id:
            return
        self.model_id = model_id
        self.vote.reset()
        try:
            self.repo.set_setting(ACTIVE_MODEL_KEY, model_id)
        except Exception:  # noqa: BLE001 - the choice still applies until the server stops
            log.exception("failed to remember model %s", model_id)
        log.info("deciding with model %s", model_id)
        self._changed()

    def user_settings_changed(self, user_id: int) -> None:
        if user_id == self.user_id:
            self._load_user()
            self._changed()

    def baseline_changed(self, user_id: int) -> None:
        if user_id == self.user_id:
            self._load_user()
            self.vote.reset()
            self._changed()

    def start_calibration(self) -> CalibrationStatus:
        if self._calibrating():
            raise MonitorError("calibration_running", "이미 Calibration이 진행 중입니다")
        self.calibration = Calibration(self._next_calibration_id, self.user_id)
        self._next_calibration_id += 1
        self.confirm()  # starting a calibration is the sitter acting as this profile
        self._restart_session("calibration")
        return self.calibration.status()

    def cancel_calibration(self, calibration_id: int) -> CalibrationStatus:
        cal = self.calibration
        if cal is None or cal.calibration_id != calibration_id:
            raise MonitorError("calibration_not_found", f"Calibration {calibration_id}가 없습니다")
        if not cal.status().finished:
            cal.cancel()
            self._restart_session("normal")
        return cal.status()

    def calibration_status(self) -> CalibrationStatus | None:
        return self.calibration.status() if self.calibration else None

    def _calibrating(self) -> bool:
        return self.calibration is not None and not self.calibration.status().finished

    def _finish_calibration(self, cal: Calibration, end_ms: int) -> None:
        try:
            baseline = compute_baseline(cal.user_id, cal.samples, self.seat)
            stored = self.repo.insert_baseline(baseline, end_ms)
            cal.complete(stored.baseline_id or 0)
            log.info("baseline %s stored for user %d", stored.baseline_id, cal.user_id)
        except Exception:  # noqa: BLE001
            log.exception("failed to store baseline")
            cal.cancel()
        self._restart_session("normal")
        self._load_user()
        self._changed()

    def close(self) -> None:
        """Server shutdown: end the open session."""
        try:
            event = self.sessions.close()
            if event is not None:
                self._end_session(event.end_ms)
        except Exception:  # noqa: BLE001
            log.exception("failed to close session")
