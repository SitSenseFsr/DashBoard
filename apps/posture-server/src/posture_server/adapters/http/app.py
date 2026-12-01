"""FastAPI app: ``GET /health``, ``WS /ws/live`` (contracts/ws-live.md) and the REST API
under ``/api`` (adapters/http/api.py)."""

from __future__ import annotations

import asyncio
import contextlib
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request, WebSocket
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException

from posture_server import __version__
from posture_server.adapters.db.store import Store
from posture_server.adapters.http.api import ApiError, build_router, error_response
from posture_server.adapters.http.live import LiveConfig, LiveHub
from posture_server.adapters.source import FrameSource
from posture_server.baseline.model import Baseline
from posture_server.posture.model import Classifier
from posture_server.sensors.layout import SensorLayout
from posture_server.sensors.presence import PresenceConfig
from posture_server.sessions.monitor import SeatMonitor
from posture_server.sessions.tracker import DEFAULT_AWAY_TIMEOUT_S, SessionTracker

CORS_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
# Extra dashboard origins, comma separated (e.g. a temporary public tunnel of the dashboard).
EXTRA_ORIGINS_ENV = "POSTURE_SERVER_CORS_ORIGINS"


def cors_origins() -> list[str]:
    extra = [o.strip().rstrip("/") for o in os.environ.get(EXTRA_ORIGINS_ENV, "").split(",")]
    return CORS_ORIGINS + [o for o in extra if o and o not in CORS_ORIGINS]


def create_app(
    source: FrameSource,
    layout: SensorLayout,
    channel_count: int = 16,
    total_min: float = 0.6,
    store: Store | None = None,
    away_timeout_s: float = DEFAULT_AWAY_TIMEOUT_S,
    classifiers: dict[str, Classifier] | None = None,
    presence: PresenceConfig | None = None,
    standard_baseline: Baseline | None = None,
) -> FastAPI:
    """``store`` is the SQLite database. None keeps everything in memory (nothing is saved
    after the server stops). ``classifiers`` are trained models the user can switch to
    (posture/model.py); the rules are always there. ``standard_baseline`` stands in for a sitter
    who has not calibrated yet (baseline/standard.py)."""
    layout.validate_channels(channel_count)
    if store is None:
        store = Store(":memory:", layout)
    monitor = SeatMonitor(
        store,
        layout.seat,
        SessionTracker(away_timeout_s),
        layout=layout,
        classifiers=classifiers,
        standard_baseline=standard_baseline,
    )
    hub = LiveHub(
        source,
        layout,
        LiveConfig(
            channel_count=channel_count, total_min=total_min, presence=presence or PresenceConfig()
        ),
        monitor=monitor,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        await hub.start()
        try:
            yield
        finally:
            await hub.stop()
            monitor.close()
            store.close()

    app = FastAPI(title="posture-server", version=__version__, lifespan=lifespan)
    app.state.hub = hub
    app.state.monitor = monitor
    app.add_middleware(
        CORSMiddleware, allow_origins=cors_origins(), allow_methods=["*"], allow_headers=["*"]
    )

    # Every error body is {"code": ..., "message": ...} (contracts/features.md 공통 규칙).
    @app.exception_handler(ApiError)
    async def api_error(_: Request, e: ApiError):  # noqa: ANN202
        return error_response(e.status, e.code, e.message)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, e: RequestValidationError):  # noqa: ANN202
        first = e.errors()[0] if e.errors() else {}
        where = ".".join(str(p) for p in first.get("loc", ()))
        return error_response(400, "invalid_request", f"{where}: {first.get('msg', 'invalid')}")

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, e: HTTPException):  # noqa: ANN202
        return error_response(e.status_code, "http_error", str(e.detail))

    app.include_router(build_router(store, monitor))

    @app.get("/health")
    def health() -> dict[str, Any]:
        snap = source.state.snapshot()
        return {
            "status": "ok",
            "source": source.name,
            "serial": {
                "status": snap.status,
                "port": snap.port,
                "frameHz": snap.frame_hz,
                "lastFrameAgoMs": snap.last_frame_ago_ms,
            },
            "clients": len(hub.clients),
            "db": {
                "enabled": store.persistent,
                "sessionId": monitor.session_id,
            },
        }

    @app.websocket("/ws/live")
    async def live(websocket: WebSocket) -> None:
        await websocket.accept()
        queue = hub.connect()

        async def send() -> None:
            while True:
                await websocket.send_text(await queue.get())

        async def receive() -> None:
            # Clients send nothing; reading is how we notice a close.
            while True:
                message = await websocket.receive()
                if message["type"] == "websocket.disconnect":
                    return

        tasks = [asyncio.create_task(send()), asyncio.create_task(receive())]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            for task in tasks:
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
            hub.disconnect(queue)

    return app
