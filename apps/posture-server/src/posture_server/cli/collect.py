"""``posture-server collect``: guide one subject through the labelled data collection.

Stop ``serve`` first: only one process can open the serial port. Frames are cut into
1-second summaries with the same code the server uses, then handed to ``collect.runner``.
"""

from __future__ import annotations

import argparse
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

from posture_server.baseline.calibration import CalibrationStatus
from posture_server.collect.protocol import (
    MEASURE_SECONDS,
    PREP_SECONDS,
    ROUNDS,
    CollectStatus,
    Step,
)
from posture_server.collect.runner import Hooks, run_collection
from posture_server.sensors.aggregate import SecondSummary, summarize_second
from posture_server.sensors.dropout import DropoutFiller
from posture_server.sensors.layout import DEFAULT_LAYOUT_PATH, SensorLayout, load_layout

SECOND_GRACE_S = 0.05  # wait this long past a second boundary for late frames
MOCK_STAND_S = 6.0
# Where the mock sitter leans for each posture (x: left -1..right 1, y: front -1..back 1).
MOCK_LEAN = {
    "P1": (0.0, -0.8),
    "P2": (0.0, 0.8),
    "P3": (-0.8, 0.0),
    "P4": (0.8, 0.0),
    "P5": (0.0, 0.5),
}


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--subject", required=True, help="anonymous subject id, e.g. U01")
    parser.add_argument(
        "--out", type=Path, required=True, help="output folder (manifest.yaml and raw/)"
    )
    parser.add_argument(
        "--source",
        choices=["serial", "mock"],
        default="serial",
        help="frame source (default: serial). mock writes manifest.mock.yaml; never train on it",
    )
    parser.add_argument("--serial-port", help="serial device. Default: autodetect a CP210x board")
    parser.add_argument("--layout", type=Path, default=DEFAULT_LAYOUT_PATH)
    parser.add_argument("--seated-total-min", type=float, default=0.6)
    parser.add_argument("--mock-seed", type=int)
    parser.add_argument("--rounds", type=int, default=ROUNDS, help="repeats per posture")
    parser.add_argument(
        "--prep-sec", type=int, default=PREP_SECONDS, help="seconds to take a posture (not saved)"
    )
    parser.add_argument(
        "--measure-sec", type=int, default=MEASURE_SECONDS, help="seconds saved per posture"
    )
    parser.add_argument(
        "--calibration-sec", type=int, default=30, help="seconds per Calibration round"
    )


class FrameBuffer:
    """Frames from the source thread, cut into 1-second windows by the main thread."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._frames: list[tuple[float, tuple[int, ...]]] = []

    def push(self, raw: tuple[int, ...]) -> None:
        now = time.monotonic()
        with self._lock:
            self._frames.append((now, raw))

    def take(self, start: float, end: float) -> list[tuple[int, ...]]:
        with self._lock:
            taken = [raw for t, raw in self._frames if start <= t < end]
            self._frames = [(t, raw) for t, raw in self._frames if t >= end]
        return taken


def realtime_seconds(
    buffer: FrameBuffer, layout: SensorLayout, total_min: float
) -> Iterator[tuple[int, SecondSummary]]:
    start = time.monotonic()
    wall_start_ms = int(time.time() * 1000)
    n = 0
    # FSR 접촉 불량(0)을 빈 값으로 다루고 직전 유효값으로 채운다(#85)
    channel_count = layout.frame_channels()
    dropouts = DropoutFiller(channel_count)
    while True:
        n += 1
        end = start + n
        time.sleep(max(0.0, end + SECOND_GRACE_S - time.monotonic()))
        raws = buffer.take(end - 1.0, end)
        summary = summarize_second(raws, layout.seat, channel_count, total_min, dropouts)
        yield wall_start_ms + n * 1000, summary


class Display:
    """One progress line, rewritten every second; a new line when the instruction changes."""

    def __init__(self) -> None:
        self._key: object = None

    def step(self, step: Step, index: int, count: int) -> None:
        self._newline()
        print(f"\n[{index}/{count}] {step.label} {step.name}: {step.instruction}")
        self._key = None

    def update(self, status: CalibrationStatus | CollectStatus) -> None:
        if isinstance(status, CalibrationStatus):
            line, key = _calibration_line(status)
        else:
            line, key = _collect_line(status)
        if key != self._key and self._key is not None:
            self._newline()
        self._key = key
        sys.stdout.write("\r" + line.ljust(78))
        sys.stdout.flush()

    def _newline(self) -> None:
        if self._key is not None:
            sys.stdout.write("\n")


def _calibration_line(s: CalibrationStatus) -> tuple[str, object]:
    texts = {
        "waiting_seat": "기준 자세로 앉아 주세요",
        "measuring": f"측정 중 {s.collected}/{s.round_seconds}초",
        "waiting_stand": "일어났다가 다시 앉아 주세요",
        "done": "기준 자세 측정 완료",
        "cancelled": "취소됨",
    }
    line = f"기준 자세 {s.round}/{s.rounds}회: {texts[s.state]}"
    if s.warning:
        line += f"  ! {s.warning}"
    return line, (s.state, s.round, s.warning)


def _collect_line(s: CollectStatus) -> tuple[str, object]:
    texts = {
        "waiting_seat": "앉아 주세요",
        "preparing": f"자세를 잡아 주세요 {s.prepared}/{s.prep_seconds}초",
        "measuring": f"유지하세요. 측정 중 {s.collected}/{s.measure_seconds}초",
        "waiting_stand": "일어났다가 다시 앉아 주세요",
        "done": "모든 측정 완료",
    }
    name = "" if s.step is None else f"{s.step.label} "
    line = f"{name}{texts[s.state]}"
    if s.warning:
        line += f"  ! {s.warning}"
    return line, (s.state, s.step_index, s.warning)


def run(args: argparse.Namespace) -> None:
    layout = load_layout(args.layout)
    mock = args.source == "mock"
    manifest_name = "manifest.mock.yaml" if mock else "manifest.yaml"

    hooks_extra = Hooks()
    if mock:
        from posture_server.adapters.mock.source import MockSource

        source = MockSource(layout.seat, layout.frame_channels(), seed=args.mock_seed)
        source.settle()
        lean_s = args.prep_sec + args.measure_sec + 3

        def on_step(step: Step) -> None:
            if step.label in MOCK_LEAN:
                x, y = MOCK_LEAN[step.label]
                source.lean(x, y, lean_s)

        hooks_extra = Hooks(on_stand=lambda: source.stand(MOCK_STAND_S), on_step=on_step)
        print("mock 소스: 합성 데이터입니다. 학습에 쓰지 마세요.", file=sys.stderr)
    else:
        from posture_server.adapters.serial.reader import SerialReader

        source = SerialReader(args.serial_port, layout.frame_channels())

    display = Display()
    total = args.rounds * 6

    def on_step(step: Step) -> None:
        if hooks_extra.on_step:
            hooks_extra.on_step(step)
        index = (step.round - 1) * 6 + int(step.label[1:]) + 1
        display.step(step, index, total)

    hooks = Hooks(on_stand=hooks_extra.on_stand, on_step=on_step, on_update=display.update)
    buffer = FrameBuffer()
    source.start(buffer.push)
    print(f"참가자 {args.subject}: 먼저 기준 자세로 앉아 주세요.")
    try:
        written = run_collection(
            realtime_seconds(buffer, layout, args.seated_total_min),
            layout,
            args.subject,
            args.out,
            manifest_name,
            rounds=args.rounds,
            prep_seconds=args.prep_sec,
            measure_seconds=args.measure_sec,
            calibration_seconds=args.calibration_sec,
            hooks=hooks,
        )
    except KeyboardInterrupt:
        raise SystemExit("\n중단했습니다. 끝난 자세는 이미 저장되어 있습니다.") from None
    except (FileExistsError, ValueError) as exc:
        raise SystemExit(f"error: {exc}") from None
    finally:
        source.stop()
    print(f"\n{len(written)}개 세션을 {args.out / manifest_name}에 기록했습니다.")
