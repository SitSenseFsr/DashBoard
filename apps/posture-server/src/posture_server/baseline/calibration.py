"""Calibration procedure (상세설계서 3.3.1 표 4): sit in the reference posture for 30 s, stand up
and sit down again, three times. 30 s x 3 = 90 seated seconds feed the Baseline.

A round restarts when the sitter stands up in the middle of it, or when the balance moved too
much during it (설계서 3.3.1 "측정값이 지나치게 불안정하면 재측정을 안내한다"). Seconds without
frames do not count.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass
from typing import Literal

from posture_server.sensors.aggregate import SecondSummary

ROUNDS = 3
ROUND_SECONDS = 30
# Standard deviation of f1 or f2 within one round above which the round is measured again.
MAX_ROUND_STD = 0.08

CalibrationState = Literal["waiting_seat", "measuring", "waiting_stand", "done", "cancelled"]

WARN_STOOD_UP = "측정 중에 일어나서 이 회차를 처음부터 다시 잽니다. 다시 앉아 주세요."
WARN_UNSTABLE = "움직임이 커서 이 회차를 다시 잽니다. 기준 자세로 가만히 앉아 주세요."
WARN_NO_DATA = "센서 값이 들어오지 않습니다. 연결을 확인해 주세요."


@dataclass(frozen=True)
class CalibrationStatus:
    calibration_id: int
    user_id: int
    state: CalibrationState
    round: int  # 1-based
    rounds: int
    round_seconds: int
    collected: int  # seconds collected in the current round
    warning: str | None
    baseline_id: int | None = None

    @property
    def finished(self) -> bool:
        return self.state in ("done", "cancelled")


class Calibration:
    def __init__(
        self,
        calibration_id: int,
        user_id: int,
        rounds: int = ROUNDS,
        round_seconds: int = ROUND_SECONDS,
        max_round_std: float = MAX_ROUND_STD,
    ) -> None:
        self.calibration_id = calibration_id
        self.user_id = user_id
        self.rounds = rounds
        self.round_seconds = round_seconds
        self.max_round_std = max_round_std
        self.state: CalibrationState = "waiting_seat"
        self.round = 1
        self.warning: str | None = None
        self.baseline_id: int | None = None
        self.samples: list[SecondSummary] = []  # accepted rounds only
        self._current: list[SecondSummary] = []

    def status(self) -> CalibrationStatus:
        return CalibrationStatus(
            calibration_id=self.calibration_id,
            user_id=self.user_id,
            state=self.state,
            round=self.round,
            rounds=self.rounds,
            round_seconds=self.round_seconds,
            collected=len(self._current),
            warning=self.warning,
            baseline_id=self.baseline_id,
        )

    def cancel(self) -> None:
        if self.state != "done":
            self.state = "cancelled"
            self._current = []

    def complete(self, baseline_id: int) -> None:
        """Called after the Baseline from ``samples`` was stored."""
        self.baseline_id = baseline_id

    def feed(self, s: SecondSummary) -> None:
        """Feed one closed second."""
        if self.state in ("done", "cancelled"):
            return
        if s.frames == 0:
            self.warning = WARN_NO_DATA
            return
        if self.warning == WARN_NO_DATA:
            self.warning = None
        if self.state == "waiting_stand":
            if not s.seated:
                self.state = "waiting_seat"
            return
        if self.state == "waiting_seat":
            if not s.seated:
                return
            self.state = "measuring"
            if self.warning == WARN_STOOD_UP:
                self.warning = None
        # measuring
        if not s.seated:
            self._current = []
            self.state = "waiting_seat"
            self.warning = WARN_STOOD_UP
            return
        self._current.append(s)
        if len(self._current) < self.round_seconds:
            return
        if self._unstable(self._current):
            self._current = []
            self.warning = WARN_UNSTABLE
            return
        self.samples.extend(self._current)
        self._current = []
        self.warning = None
        if self.round >= self.rounds:
            self.state = "done"
        else:
            self.round += 1
            self.state = "waiting_stand"

    def _unstable(self, seconds: list[SecondSummary]) -> bool:
        lr = [s.balance[0] for s in seconds]
        fb = [s.balance[1] for s in seconds]
        return max(statistics.pstdev(lr), statistics.pstdev(fb)) > self.max_round_std
