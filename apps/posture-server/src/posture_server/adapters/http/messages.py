"""JSON shapes of ``contracts/ws-live.md``. Keep this file and the contract in step."""

from __future__ import annotations

import json
from typing import Any

from posture_server import __version__
from posture_server.adapters.source import SerialSnapshot
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.frame import Frame
from posture_server.sensors.layout import SensorLayout

NOMINAL_FRAME_HZ = 20
ALERT_THRESHOLD_MS = 30_000
DECIMALS = 4


def dumps(message: dict[str, Any]) -> str:
    return json.dumps(message, ensure_ascii=False, separators=(",", ":"))


def hello(
    source: str, channel_count: int, layout: SensorLayout, total_min: float
) -> dict[str, Any]:
    return {
        "type": "hello",
        "serverVersion": __version__,
        "source": source,
        "channelCount": channel_count,
        "frameHz": NOMINAL_FRAME_HZ,
        "layout": layout.to_dict(),
        "seated": {"totalMin": total_min},
        "alert": {"thresholdMs": ALERT_THRESHOLD_MS},
    }


def status(t_ms: int, snap: SerialSnapshot) -> dict[str, Any]:
    return {
        "type": "status",
        "t": t_ms,
        "serial": snap.status,
        "port": snap.port,
        "frameHz": snap.frame_hz,
        "lastFrameAgoMs": snap.last_frame_ago_ms,
    }


def frame(f: Frame) -> dict[str, Any]:
    return {"type": "frame", "t": f.t_ms, "seq": f.seq, "raw": list(f.raw)}


def second(t_ms: int, s: SecondSummary) -> dict[str, Any]:
    return {
        "type": "second",
        "t": t_ms,
        "frames": s.frames,
        "median": s.median,
        "norm": [round(v, DECIMALS) for v in s.norm],
        "total": round(s.total, DECIMALS),
        "seated": s.seated,
        "cop": None
        if s.cop is None
        else {"x": round(s.cop[0], DECIMALS), "y": round(s.cop[1], DECIMALS)},
        "balance": {
            "leftRight": round(s.balance[0], DECIMALS),
            "frontBack": round(s.balance[1], DECIMALS),
        },
        "back": None,
        "posture": None,
        "alert": None,
    }
