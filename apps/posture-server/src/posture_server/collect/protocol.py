"""Collection protocol (상세설계서 4.1.1 표): each posture P0..P5 is held for 30 s, twice.
Between two measurements the sitter stands up and sits down again.

Each step has a short preparation (the sitter takes the posture, not recorded) followed by the
measured seconds. A step restarts when the sitter stands up before it is complete. Seconds
without frames do not count.

Pure logic: no database or framework imports.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from posture_server.sensors.aggregate import SecondSummary

ROUNDS = 2
PREP_SECONDS = 5
MEASURE_SECONDS = 30

# (id, name, instruction). Ids and names follow 상세설계서 4.1 표 8.
POSTURES = (
    ("P0", "기준 자세", "몸통을 정면으로 유지하고 등을 편안하게 지지하세요."),
    ("P1", "전방 기울임", "몸통 전체를 앞쪽으로 기울이세요."),
    ("P2", "후방 기울임", "상체를 뒤로 기울여 등받이에 더 강하게 기대세요."),
    ("P3", "좌측 기울임", "몸통을 왼쪽으로 기울이세요."),
    ("P4", "우측 기울임", "몸통을 오른쪽으로 기울이세요."),
    ("P5", "구부정한 자세", "등을 둥글게 굽히고 상체를 웅크리세요."),
)

CollectState = Literal["waiting_seat", "preparing", "measuring", "waiting_stand", "done"]

WARN_STOOD_UP = "측정 중에 일어나서 이 자세를 처음부터 다시 잽니다. 다시 앉아 주세요."
WARN_NO_DATA = "센서 값이 들어오지 않습니다. 연결을 확인해 주세요."


@dataclass(frozen=True)
class Step:
    label: str  # P0..P5
    name: str
    instruction: str
    round: int  # 1-based


def build_steps(rounds: int = ROUNDS) -> list[Step]:
    """Round 1 holds P0..P5 in order, then round 2 does the same."""
    return [
        Step(label, name, instruction, rnd)
        for rnd in range(1, rounds + 1)
        for label, name, instruction in POSTURES
    ]


@dataclass(frozen=True)
class StepResult:
    step: Step
    seconds: list[tuple[int, SecondSummary]]  # (t_ms, summary) of the measured seconds


@dataclass(frozen=True)
class CollectStatus:
    state: CollectState
    step_index: int  # 0-based; the step being measured, or the next one while waiting to stand
    step_count: int
    step: Step | None  # None once done
    collected: int  # measured seconds so far in this step
    measure_seconds: int
    prepared: int  # preparation seconds so far in this step
    prep_seconds: int
    warning: str | None


class Collector:
    def __init__(
        self,
        steps: list[Step],
        prep_seconds: int = PREP_SECONDS,
        measure_seconds: int = MEASURE_SECONDS,
    ) -> None:
        if not steps:
            raise ValueError("no steps")
        self.steps = steps
        self.prep_seconds = prep_seconds
        self.measure_seconds = measure_seconds
        self.state: CollectState = "waiting_seat"
        self.index = 0
        self.warning: str | None = None
        self.results: list[StepResult] = []
        self._prepared = 0
        self._current: list[tuple[int, SecondSummary]] = []

    def status(self) -> CollectStatus:
        done = self.state == "done"
        return CollectStatus(
            state=self.state,
            step_index=self.index,
            step_count=len(self.steps),
            step=None if done else self.steps[self.index],
            collected=len(self._current),
            measure_seconds=self.measure_seconds,
            prepared=self._prepared,
            prep_seconds=self.prep_seconds,
            warning=self.warning,
        )

    def feed(self, t_ms: int, s: SecondSummary) -> StepResult | None:
        """Feed one closed second. Returns the result when this second completes a step."""
        if self.state == "done":
            return None
        if s.frames == 0:
            self.warning = WARN_NO_DATA
            return None
        if self.warning == WARN_NO_DATA:
            self.warning = None
        if self.state == "waiting_stand":
            if not s.seated:
                self.state = "waiting_seat"
            return None
        if self.state == "waiting_seat":
            if not s.seated:
                return None
            self.state = "preparing"
            self._prepared = 0
            if self.warning == WARN_STOOD_UP:
                self.warning = None
        if not s.seated:
            self._restart()
            return None
        if self.state == "preparing":
            self._prepared += 1
            if self._prepared >= self.prep_seconds:
                self.state = "measuring"
            return None
        self._current.append((t_ms, s))
        if len(self._current) < self.measure_seconds:
            return None
        result = StepResult(self.steps[self.index], self._current)
        self.results.append(result)
        self._current = []
        self._prepared = 0
        if self.index + 1 >= len(self.steps):
            self.state = "done"
        else:
            self.index += 1
            self.state = "waiting_stand"
        return result

    def _restart(self) -> None:
        self._current = []
        self._prepared = 0
        self.state = "waiting_seat"
        self.warning = WARN_STOOD_UP
