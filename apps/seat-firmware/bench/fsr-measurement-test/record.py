"""Record raw FSR frames to CSV for the sensor measurement test (design doc 6.1, test 1).

Each recording is one CSV (t_ms, phase, C0..C15) plus a small JSON file with how it was taken.
Nothing is computed here; analyze.py reads the files.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

try:
    import serial
    from serial.tools import list_ports
except ImportError as exc:
    raise SystemExit("pyserial이 필요합니다. 실행: python -m pip install -r requirements.txt") from exc

BASE = Path(__file__).resolve().parent
CHANNEL_COUNT = 16
ADC_MAX = 4095
# Same line format as seat-firmware/README.md "공개 인터페이스".
# 32채널 펌웨어(MUX 2 = C16~C31)의 프레임도 읽는다. 기록은 좌판 C0~C15만 한다
FRAME_PATTERN = re.compile(
    b",".join(b"C" + str(k).encode() + rb":(\d+)" for k in range(CHANNEL_COUNT))
    + b"(?:" + b"".join(b",C" + str(k).encode() + rb":\d+" for k in range(CHANNEL_COUNT, 2 * CHANNEL_COUNT)) + b")?"
)
LABELS = ("P0", "P1", "P2", "P3", "P4", "P5")
LABEL_NAMES = {
    "P0": "기준 자세",
    "P1": "전방 기울임",
    "P2": "후방 기울임",
    "P3": "좌측 기울임",
    "P4": "우측 기울임",
    "P5": "구부정한 자세",
}
SUBJECT_PATTERN = re.compile(r"U\d{2,3}")
COUNTDOWN_SEC = 3
SILENCE_LIMIT_SEC = 2.0

Phase = tuple[str, float, str]  # name, seconds, what to tell the person


class FrameReader:
    """Reads frame lines from the board. Lines that do not parse are counted, not kept."""

    def __init__(self, port: str | None):
        device = port or self._find()
        self.conn = serial.Serial()
        self.conn.port, self.conn.baudrate, self.conn.timeout = device, 115200, 0.1
        # Leave DTR/RTS low so opening the port does not reset the board.
        self.conn.dtr, self.conn.rts = False, False
        self.conn.open()
        self.conn.reset_input_buffer()
        self.port = device
        self.invalid = 0
        self._buffer = bytearray()

    @staticmethod
    def _find() -> str:
        found = next((p for p in list_ports.comports() if p.vid == 0x10C4 and p.pid == 0xEA60), None)
        if found is None:
            raise SystemExit("ESP32 포트를 찾지 못했습니다. USB 연결을 확인하거나 --port로 지정하세요.")
        return found.device

    def poll(self) -> list[list[int]]:
        self._buffer.extend(self.conn.read(max(1, min(self.conn.in_waiting, 8192))))
        frames = []
        while b"\n" in self._buffer:
            line, _, rest = self._buffer.partition(b"\n")
            self._buffer = bytearray(rest)
            if not line.strip():
                continue
            match = FRAME_PATTERN.fullmatch(line.strip())
            values = [int(v) for v in match.groups()] if match else None
            if values is None or any(v > ADC_MAX for v in values):
                self.invalid += 1
                continue
            frames.append(values)
        return frames

    def discard(self, seconds: float) -> None:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.poll()
        self.invalid = 0

    def close(self) -> None:
        self.conn.close()


def say(text: str) -> None:
    print(text, flush=True)


def next_rep(folder: Path, stem: str) -> int:
    rep = 1
    while (folder / f"{stem}-{rep}.csv").exists():
        rep += 1
    return rep


def record(reader: FrameReader, folder: Path, stem: str, phases: list[Phase], meta: dict) -> Path:
    """Run the phases in order and write every frame with the phase it arrived in."""
    path = folder / f"{stem}-{next_rep(folder, stem)}.csv"
    for left in range(COUNTDOWN_SEC, 0, -1):
        say(f"  {left}...")
        reader.discard(1)
    started_at = datetime.now(timezone.utc)
    start = time.monotonic()
    last_frame = start
    count = 0
    try:
        with path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(["t_ms", "phase", *(f"C{k}" for k in range(CHANNEL_COUNT))])
            phase_end = start
            for name, seconds, prompt in phases:
                phase_end += seconds
                say(f"\a  ▶ {prompt} ({seconds:g}초)")
                while time.monotonic() < phase_end:
                    frames = reader.poll()
                    now = time.monotonic()
                    for values in frames:
                        writer.writerow([round((now - start) * 1000), name, *values])
                    if frames:
                        last_frame = now
                        count += len(frames)
                    elif now - last_frame > SILENCE_LIMIT_SEC:
                        raise RuntimeError(f"{SILENCE_LIMIT_SEC:g}초 넘게 데이터가 오지 않았습니다.")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    meta = {
        **meta,
        "startedAt": started_at.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "port": reader.port,
        "frames": count,
        "invalidLines": reader.invalid,
        "phases": [[name, seconds] for name, seconds, _ in phases],
    }
    path.with_suffix(".json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    say(f"\a  ■ 끝. {count}프레임 → {path.relative_to(folder.parent.parent)}")
    return path


def ask(question: str) -> str:
    """Enter = go, s = skip, q = quit."""
    try:
        return input(f"{question} [Enter=시작, s=건너뛰기, q=그만] ").strip().lower()
    except EOFError:
        return "q"


def parse_channels(text: str) -> list[int]:
    channels: list[int] = []
    for part in text.split(","):
        first, _, last = part.partition("-")
        channels.extend(range(int(first), int(last or first) + 1))
    if not channels or any(not 0 <= c < CHANNEL_COUNT for c in channels):
        raise argparse.ArgumentTypeError(f"채널은 0~{CHANNEL_COUNT - 1}입니다. 예: 0-15 또는 3,7")
    return channels


def parse_labels(text: str) -> list[str]:
    labels = [part.strip().upper() for part in text.split(",")]
    if any(label not in LABELS for label in labels):
        raise argparse.ArgumentTypeError("자세는 P0~P5입니다. 예: P0,P3,P4")
    return labels


def parse_subject(text: str) -> str:
    if not SUBJECT_PATTERN.fullmatch(text):
        raise argparse.ArgumentTypeError("참가자는 익명 ID로만 적습니다. 예: U01")
    return text


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="FSR 측정 시험 기록기. 원시 ADC 값을 CSV로 남긴다.")
    parser.add_argument("--port", help="시리얼 포트. 예: COM5, /dev/cu.usbserial-0001. 생략하면 CP210x 보드를 찾는다.")
    parser.add_argument("--run", default=date.today().isoformat(), help="기록 묶음 이름(기본: 오늘 날짜).")
    parser.add_argument("--out-dir", type=Path, default=BASE / "recordings", help="기록 폴더(기본: recordings/).")
    steps = parser.add_subparsers(dest="step", required=True)

    zero = steps.add_parser("zero", help="빈 의자. 무부하 출력과 잡음을 본다.")
    zero.add_argument("--seconds", type=float, default=30)

    press = steps.add_parser("press", help="센서마다 같은 물건을 올렸다 치운다.")
    press.add_argument("--channels", type=parse_channels, default=list(range(CHANNEL_COUNT)), help="예: 0-15, 3,7")
    press.add_argument("--load-seconds", type=float, default=5)

    posture = steps.add_parser("posture", help="한 사람이 자세별로 앉는다.")
    posture.add_argument("--subject", type=parse_subject, required=True, help="익명 ID. 예: U01")
    posture.add_argument("--labels", type=parse_labels, default=list(LABELS), help="예: P0,P3,P4")
    posture.add_argument("--seconds", type=float, default=30)

    drift = steps.add_parser("drift", help="기준 자세로 오래 앉아 값이 변하는지 본다.")
    drift.add_argument("--subject", type=parse_subject, required=True, help="익명 ID. 예: U01")
    drift.add_argument("--seconds", type=float, default=600)

    args = parser.parse_args()
    folder = args.out_dir / args.run
    folder.mkdir(parents=True, exist_ok=True)
    reader = FrameReader(args.port)
    say(f"{reader.port} 연결됨. 기록 폴더: {folder}")
    reader.discard(1)
    try:
        if args.step == "zero":
            say("의자 위에 아무것도 두지 않습니다.")
            record(reader, folder, "zero", [("rest", args.seconds, "그대로 둡니다")], {"step": "zero"})
        elif args.step == "press":
            phases = [
                ("rest", 3, "아직 올리지 않습니다"),
                ("load", args.load_seconds, "지금 올립니다"),
                ("release", 4, "지금 치웁니다"),
            ]
            for channel in args.channels:
                answer = ask(f"\nC{channel} 센서에 올릴 준비가 됐습니까?")
                if answer == "q":
                    break
                if answer == "s":
                    continue
                record(reader, folder, f"press-C{channel:02d}", phases, {"step": "press", "channel": channel})
        elif args.step == "posture":
            for label in args.labels:
                answer = ask(f"\n{label} {LABEL_NAMES[label]}: 일어났다가 다시 앉아 자세를 잡았습니까?")
                if answer == "q":
                    break
                if answer == "s":
                    continue
                record(
                    reader,
                    folder,
                    f"posture-{args.subject}-{label}",
                    [("hold", args.seconds, "자세를 유지합니다")],
                    {"step": "posture", "subject": args.subject, "label": label},
                )
        else:
            say("기준 자세(P0)로 앉아 움직이지 않습니다.")
            record(
                reader,
                folder,
                f"drift-{args.subject}",
                [("hold", args.seconds, "가만히 앉아 있습니다")],
                {"step": "drift", "subject": args.subject},
            )
    except KeyboardInterrupt:
        say("\n중단했습니다. 진행 중이던 기록은 지웠습니다.")
    except (RuntimeError, serial.SerialException, OSError) as error:
        raise SystemExit(f"기록 실패: {error} 진행 중이던 기록은 지웠습니다.") from error
    finally:
        reader.close()


if __name__ == "__main__":
    main()
