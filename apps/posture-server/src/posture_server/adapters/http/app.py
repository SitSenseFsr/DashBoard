"""FastAPI app: ``GET /health`` and ``WS /ws/live`` (contracts/ws-live.md)."""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from posture_server import __version__
from posture_server.adapters.db.recorder import Recorder
from posture_server.adapters.http.live import LiveConfig, LiveHub
from posture_server.adapters.source import FrameSource
from posture_server.sensors.layout import SensorLayout

CORS_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]


def create_app(
    source: FrameSource,
    layout: SensorLayout,
    channel_count: int = 16,
    total_min: float = 0.6,
    recorder: Recorder | None = None,
) -> FastAPI:
    """``recorder`` stores each second in SQLite; None runs without a database."""
    layout.validate_channels(channel_count)
    hub = LiveHub(
        source,
        layout,
        LiveConfig(channel_count=channel_count, total_min=total_min),
        on_second=recorder.on_second if recorder is not None else None,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        await hub.start()
        try:
            yield
        finally:
            await hub.stop()
            if recorder is not None:
                recorder.close()

    app = FastAPI(title="posture-server", version=__version__, lifespan=lifespan)
    app.state.hub = hub
    app.add_middleware(
        CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"]
    )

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
                "enabled": recorder is not None,
                "sessionId": recorder.session_id if recorder is not None else None,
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
            # Clients send nothing yet; reading is how we notice a close.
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
