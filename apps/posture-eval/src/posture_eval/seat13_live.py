"""Live posture classification on the 13-sensor seat with a model saved by ``seat13 --save``.

Reads ``frame`` and ``second`` messages from posture-server ``/ws/live``. When someone sits down
(``second.seated``), it skips ``SETTLE_SKIP_FRAMES`` and takes the next ``ref_frames`` as that
person's upright reference, as the training data did, so the sitter must sit upright for the first
few seconds. Then every 0.5 s window is classified; the shown posture is the class with the highest
probability averaged over the last ``SMOOTH`` windows. Standing up drops the reference.
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
from collections import deque
from pathlib import Path

import numpy as np

from posture_eval.seat13 import feature_columns, reference, window_features

NAMES = {
    "P0": "바른 자세",
    "P1": "앞으로 숙임",
    "P2": "뒤로 기댐",
    "P3": "왼쪽으로 기울임",
    "P4": "오른쪽으로 기울임",
    "XR": "오른다리 꼼",
    "XL": "왼다리 꼼",
}
SETTLE_SKIP_FRAMES = 20  # 1 s of sitting-down movement
SMOOTH = 3  # windows (1.5 s)


class LiveClassifier:
    def __init__(self, artifact: dict) -> None:
        self.est = artifact["estimator"]
        self.cols = feature_columns(artifact["input_config"])
        self.window = artifact["window_frames"]
        self.ref_frames = artifact["ref_frames"]
        self.classes = list(self.est.classes_)
        self.reset()

    def reset(self) -> None:
        self.seated = False
        self.skip = SETTLE_SKIP_FRAMES
        self.ref_buf: list[list[float]] = []
        self.ref: np.ndarray | None = None
        self.buf: list[list[float]] = []
        self.recent: deque[np.ndarray] = deque(maxlen=SMOOTH)

    def on_seated(self, seated: bool) -> str | None:
        if seated and not self.seated:
            self.reset()
            self.seated = True
            return "앉았어요. 기준을 잡는 동안 3초만 바르게 앉아 주세요."
        if not seated and self.seated:
            self.reset()
            return "자리 비움. 다음 사람을 기다립니다."
        return None

    def on_frame(self, raw: list[float]) -> tuple[str, float, list[tuple[str, float]]] | str | None:
        if not self.seated:
            return None
        if self.ref is None:
            if self.skip > 0:
                self.skip -= 1
                return None
            self.ref_buf.append(raw)
            if len(self.ref_buf) < self.ref_frames:
                return None
            self.ref = reference(np.asarray(self.ref_buf))
            return "기준을 잡았어요. 이제 자세를 바꿔 보세요."
        self.buf.append(raw)
        if len(self.buf) < self.window:
            return None
        x = window_features(np.asarray(self.buf), self.ref)[self.cols]
        self.buf = []
        self.recent.append(self.est.predict_proba([x])[0])
        p = np.mean(self.recent, axis=0)
        order = np.argsort(p)[::-1]
        top = [(self.classes[i], float(p[i])) for i in order[:3]]
        return top[0][0], top[0][1], top


async def run(model_path: Path, url: str) -> None:
    import joblib
    import websockets

    art = joblib.load(model_path)
    clf = LiveClassifier(art)
    info = f"{art['model']} · 학습 {art['n_subjects']}명 · 표본 {art['n_train']}개"
    print(f"모델: {info}", flush=True)
    print(f"연결: {url}\n누가 앉기를 기다립니다...", flush=True)
    shown = None
    while True:
        try:
            async with websockets.connect(url, max_size=None) as ws:
                async for msg in ws:
                    m = json.loads(msg)
                    if m.get("type") == "second":
                        note = clf.on_seated(bool(m.get("seated")))
                        if note:
                            shown = None
                            print(f"\n[{time.strftime('%H:%M:%S')}] {note}", flush=True)
                    elif m.get("type") == "frame":
                        out = clf.on_frame(m["raw"])
                        if isinstance(out, str):
                            print(f"[{time.strftime('%H:%M:%S')}] {out}", flush=True)
                        elif out:
                            cls, prob, top = out
                            others = "  ".join(f"{NAMES[c]} {q * 100:.0f}%" for c, q in top[1:])
                            line = f"{NAMES[cls]} {prob * 100:3.0f}%   (그다음: {others})"
                            if cls != shown:
                                print(f"\n[{time.strftime('%H:%M:%S')}] ▶ {line}", flush=True)
                                shown = cls
                            else:
                                print(f"\r  {line}        ", end="", flush=True)
        except (OSError, websockets.ConnectionClosed) as exc:
            print(f"\n연결이 끊겼어요({exc}). 2초 뒤 다시 연결합니다.", flush=True)
            await asyncio.sleep(2)


def main(argv: list[str] | None = None) -> None:
    import argparse

    ap = argparse.ArgumentParser(prog="seat13-live", description=__doc__.splitlines()[0])
    ap.add_argument("model", type=Path, help="joblib from `posture-eval seat13 --save`")
    ap.add_argument("--url", default="ws://127.0.0.1:8001/ws/live")
    args = ap.parse_args(argv)
    try:
        asyncio.run(run(args.model, args.url))
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
