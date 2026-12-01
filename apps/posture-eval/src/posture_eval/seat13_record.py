"""Record one person's labelled postures for ``seat13`` from posture-server ``/ws/live``.

The same method as the 2026-11-24 recordings (U03~U10): each posture is held for 10 s while the
``frame`` and ``second`` messages are appended to one JSONL file with a ``_label``. The upright
posture goes first, because ``seat13`` takes the first 3 s of it as the person's reference.

The recorder only listens to the WebSocket, so ``serve`` keeps the serial port. Frames carry every
channel the server sends (C0~C31 since the backrest MUX); ``seat13`` reads the seat channels.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from dataclasses import dataclass
from pathlib import Path

from posture_eval.seat13 import CLASSES

# (label, name, instruction); order of the 2026-11-24 recordings, upright first.
POSTURES = (
    ("P0_upright", "바른 자세", "등을 펴고 엉덩이를 깊숙이 넣어 바르게 앉으세요."),
    ("P1_forward", "앞으로 숙이기", "상체를 앞으로 숙이세요."),
    ("P2_back", "뒤로 기대기", "등받이에 상체를 뒤로 기대세요."),
    ("P3_left", "왼쪽으로 기울이기", "상체를 왼쪽으로 기울이세요."),
    ("P4_right", "오른쪽으로 기울이기", "상체를 오른쪽으로 기울이세요."),
    ("cross_R", "오른다리 꼬기", "오른다리를 왼다리 위에 올려 꼬세요."),
    ("cross_L", "왼다리 꼬기", "왼다리를 오른다리 위에 올려 꼬세요."),
)
assert all(label in CLASSES for label, _, _ in POSTURES)

DEFAULT_URL = "ws://127.0.0.1:8001/ws/live"
FRAME_HZ = 20
MIN_FRAME_SHARE = 0.8  # fewer frames than this share of seconds x 20 Hz is worth a redo


@dataclass(frozen=True)
class Take:
    frames: int
    seconds: int
    seated_seconds: int

    def problems(self, seconds: float) -> list[str]:
        out = []
        if self.frames < seconds * FRAME_HZ * MIN_FRAME_SHARE:
            out.append(f"프레임이 {self.frames}개뿐입니다(기대 {int(seconds * FRAME_HZ)}개).")
        if self.seconds and self.seated_seconds < self.seconds:
            out.append(
                f"{self.seconds}초 중 {self.seconds - self.seated_seconds}초는 앉음으로 "
                "판정되지 않았습니다."
            )
        return out


async def record(url: str, label: str, seconds: float, out: list[dict]) -> Take:
    """Collect ``frame`` and ``second`` messages for ``seconds`` with ``_label`` into ``out``."""
    import websockets

    frames = secs = seated = 0
    raw: list[int] = []
    async with websockets.connect(url, max_size=None) as ws:
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), min(left, 5.0)))
            except TimeoutError:
                continue
            if m.get("type") not in ("frame", "second"):
                continue
            m["_label"] = label
            out.append(m)
            if m["type"] == "frame":
                frames += 1
                raw = m["raw"]
            else:
                secs += 1
                seated += bool(m.get("seated"))
                back = " ".join(f"C{c}:{raw[c]}" for c in range(16, min(20, len(raw))))
                print(
                    f"  {secs:>2}초  앉음={'예' if m.get('seated') else '아니오'}  "
                    f"좌판합={m.get('total', 0):.2f}  {back}",
                    flush=True,
                )
    return Take(frames, secs, seated)


def ask(prompt: str) -> str:
    return input(prompt).strip().lower()


def countdown(seconds: int) -> None:
    for n in range(seconds, 0, -1):
        print(f"  자세를 잡으세요… {n}", flush=True)
        time.sleep(1)


def run(args: argparse.Namespace) -> None:
    postures = [p for p in POSTURES if not args.only or p[0] in args.only]
    args.out.parent.mkdir(parents=True, exist_ok=True)
    print(f"참가자 {args.subject}: 자세 {len(postures)}개 × {args.seconds:g}초 → {args.out}")
    print(f"서버: {args.url}  (먼저 posture-server serve를 켜 두세요)")
    for i, (label, name, instruction) in enumerate(postures, 1):
        while True:
            print(f"\n[{i}/{len(postures)}] {name} ({label})\n  {instruction}")
            ready = ask("  준비되면 Enter (s = 건너뛰기, q = 끝내기): ")
            if ready == "q":
                return
            if ready == "s":
                break
            countdown(args.prep)
            print(f"  측정 시작. {args.seconds:g}초 동안 유지하세요.", flush=True)
            messages: list[dict] = []
            take = asyncio.run(record(args.url, label, args.seconds, messages))
            problems = take.problems(args.seconds)
            for p in problems:
                print(f"  ! {p}")
            answer = ask(
                "  저장할까요? Enter = 저장, r = 다시 재기: "
                if problems
                else "  측정 끝. Enter = 저장, r = 다시 재기: "
            )
            if answer == "r":
                continue
            with args.out.open("a", encoding="utf-8") as f:
                for m in messages:
                    f.write(json.dumps(m, ensure_ascii=False) + "\n")
            print(f"  저장: 프레임 {take.frames}개")
            break
    print(f"\n완료: {args.out}")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="seat13-record", description="seat13 학습용 자세 녹화(자세마다 10초)"
    )
    parser.add_argument("--subject", required=True, help="익명 ID, 예: U11")
    parser.add_argument(
        "--out", type=Path, help="JSONL (기본: ~/SitSense/recordings/seat13-<ID>-<날짜>.jsonl)"
    )
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--seconds", type=float, default=10.0, help="자세마다 저장할 시간")
    parser.add_argument("--prep", type=int, default=3, help="Enter 뒤 자세를 잡는 시간(저장 안 함)")
    parser.add_argument(
        "--only", nargs="+", choices=[p[0] for p in POSTURES], help="이 자세만 다시 잰다"
    )
    args = parser.parse_args(argv)
    if args.out is None:
        stamp = time.strftime("%Y%m%d")
        args.out = Path.home() / "SitSense" / "recordings" / f"seat13-{args.subject}-{stamp}.jsonl"
    try:
        run(args)
    except KeyboardInterrupt:
        print("\n중단했습니다. 저장한 자세는 파일에 남아 있습니다.")


if __name__ == "__main__":
    main()
