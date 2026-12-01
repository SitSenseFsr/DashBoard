"""JSON shapes of ``contracts/ws-live.md``. Keep this file and the contract in step."""

from __future__ import annotations

import json
from typing import Any

from posture_server import __version__
from posture_server.adapters.source import SerialSnapshot
from posture_server.baseline.calibration import CalibrationStatus
from posture_server.posture.model import Evaluation, Inference, ModelInfo
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.frame import Frame
from posture_server.sensors.layout import SensorLayout
from posture_server.sensors.presence import PRESSED_SHARE, PresenceConfig, SeatLoad

NOMINAL_FRAME_HZ = 20
ALERT_THRESHOLD_MS = 30_000
DECIMALS = 4

# 상세설계서 4.1 표 8
POSTURE_LABELS = {
    "P0": "기준 자세",
    "P1": "전방 기울임",
    "P2": "후방 기울임",
    "P3": "좌측 기울임",
    "P4": "우측 기울임",
    "P5": "구부정한 자세",
    # posture-eval seat13 모델(13개 좌판)만 낸다
    "XR": "오른다리 꼬기",
    "XL": "왼다리 꼬기",
}


def dumps(message: dict[str, Any]) -> str:
    return json.dumps(message, ensure_ascii=False, separators=(",", ":"))


def seated_body(total_min: float, presence: PresenceConfig) -> dict[str, Any]:
    return {
        "totalMin": total_min,
        "minChannels": presence.min_channels,
        "pressedShare": PRESSED_SHARE,
        "enterSeconds": presence.enter_seconds,
        "leaveSeconds": presence.leave_seconds,
    }


def hello(
    source: str,
    channel_count: int,
    layout: SensorLayout,
    total_min: float,
    presence: PresenceConfig | None = None,
    user: dict[str, Any] | None = None,
    baseline: dict[str, Any] | None = None,
    threshold_ms: int = ALERT_THRESHOLD_MS,
    alert_method: str = "dashboard",
    confirm_pending: bool = False,
    model: ModelInfo | None = None,
) -> dict[str, Any]:
    return {
        "type": "hello",
        "serverVersion": __version__,
        "source": source,
        "channelCount": channel_count,
        "frameHz": NOMINAL_FRAME_HZ,
        "layout": layout.to_dict(),
        "seated": seated_body(total_min, presence or PresenceConfig()),
        "alert": {"thresholdMs": threshold_ms, "method": alert_method},
        "user": user,
        "baseline": baseline,
        "confirm": {"pending": confirm_pending},
        "model": None if model is None else model_body(model),
    }


def model_body(m: ModelInfo) -> dict[str, Any]:
    """Shared by ``hello.model`` and REST ``/api/models``."""
    return {
        "id": m.id,
        "kind": m.kind,
        "name": m.name,
        "inputConfig": m.input_config,
        "nFeatures": m.n_features,
        "classes": list(m.classes),
        "nSamples": m.n_samples,
        "trainedSubjects": m.trained_subjects,
        "createdAt": m.created_at,
        "usesBaseline": m.uses_baseline,
        "needsBaseline": m.needs_baseline,
        "evaluation": _evaluation_body(m.evaluation),
        "evaluationWithoutBaseline": _evaluation_body(m.evaluation_without_baseline),
    }


def _evaluation_body(e: Evaluation | None) -> dict[str, Any] | None:
    if e is None:
        return None
    return {
        "accuracy": e.accuracy,
        "macroF1": e.macro_f1,
        "nSamples": e.n_samples,
        "testSubjects": e.test_subjects,
        "recall": e.recall,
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


def second(
    t_ms: int,
    s: SecondSummary,
    posture: str | None = None,
    deviation_ms: int = 0,
    alert: tuple[bool, int | None, str | None] | None = None,
    inference: Inference | None = None,
    replay: dict[str, Any] | None = None,
    presence: SeatLoad | None = None,
) -> dict[str, Any]:
    return {
        "type": "second",
        "t": t_ms,
        "frames": s.frames,
        "missing": list(s.missing),
        "median": s.median,
        "norm": [round(v, DECIMALS) for v in s.norm],
        "total": round(s.total, DECIMALS),
        "seated": s.seated,
        "presence": None
        if presence is None
        else {"channels": presence.channels, "load": round(presence.load, DECIMALS)},
        "cop": None
        if s.cop is None
        else {"x": round(s.cop[0], DECIMALS), "y": round(s.cop[1], DECIMALS)},
        "balance": {
            "leftRight": round(s.balance[0], DECIMALS),
            "frontBack": round(s.balance[1], DECIMALS),
        },
        "back": None,
        "posture": None
        if posture is None
        else {"id": posture, "label": POSTURE_LABELS[posture], "deviationMs": deviation_ms},
        "alert": None
        if alert is None
        else {"active": alert[0], "sinceMs": alert[1], "postureId": alert[2]},
        "inference": None
        if inference is None
        else {
            "modelId": inference.model_id,
            "prediction": inference.prediction,
            "proba": None
            if inference.proba is None
            else {k: round(v, DECIMALS) for k, v in inference.proba.items()},
        },
        "replay": replay,
    }


def calibration(t_ms: int, c: CalibrationStatus) -> dict[str, Any]:
    return {"type": "calibration", "t": t_ms, **calibration_body(c)}


def calibration_body(c: CalibrationStatus) -> dict[str, Any]:
    """Shared by the WS message and the REST responses."""
    return {
        "id": c.calibration_id,
        "userId": c.user_id,
        "state": c.state,
        "round": c.round,
        "rounds": c.rounds,
        "roundSeconds": c.round_seconds,
        "collected": c.collected,
        "warning": c.warning,
        "baselineId": c.baseline_id,
    }
