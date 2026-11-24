import json
import time

from fastapi.testclient import TestClient

from posture_server.adapters.http.app import create_app
from posture_server.adapters.http.live import ClientQueue
from posture_server.adapters.mock.source import MockSource
from posture_server.sensors.layout import load_layout


def make_client() -> TestClient:
    layout = load_layout()
    return TestClient(create_app(MockSource(layout.seat, 16, seed=1), layout, 16, 0.6))


def test_health():
    with make_client() as client:
        body = client.get("/health").json()
        assert body["status"] == "ok"
        assert body["source"] == "mock"
        assert body["serial"]["status"] == "connected"
        assert body["serial"]["port"] == "mock"


def test_cors_allows_dashboard_origin():
    with make_client() as client:
        r = client.get("/health", headers={"Origin": "http://localhost:3000"})
        assert r.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_ws_live_hello_then_second():
    with make_client() as client, client.websocket_connect("/ws/live") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello"
        assert hello["source"] == "mock"
        assert hello["channelCount"] == 16
        assert hello["frameHz"] == 20
        assert len(hello["layout"]["seat"]["sensors"]) == 16
        assert len(hello["layout"]["back"]["sensors"]) == 6
        assert hello["seated"] == {
            "totalMin": 0.6,
            "minChannels": 1,
            "pressedShare": 0.25,
            "enterSeconds": 2,
            "leaveSeconds": 3,
        }
        assert hello["alert"] == {"thresholdMs": 30000, "method": "dashboard"}
        assert hello["user"] == {"id": 1, "name": "기본 사용자"}
        assert hello["baseline"] is None

        status = ws.receive_json()
        assert status["type"] == "status"
        assert status["serial"] == "connected" and status["port"] == "mock"

        deadline = time.monotonic() + 2.5
        frames, second = [], None
        while time.monotonic() < deadline:
            msg = ws.receive_json()
            if msg["type"] == "frame":
                frames.append(msg)
            elif msg["type"] == "second":
                second = msg
                break
        assert second is not None, "no second within 2.5 s"
        assert second["t"] % 1000 == 0
        assert len(second["median"]) == 16
        assert len(second["norm"]) == 16
        assert all(isinstance(v, float) and 0 <= v <= 1 for v in second["norm"])
        assert set(second["balance"]) == {"leftRight", "frontBack"}
        assert "cop" in second
        for key in ("back", "posture", "alert"):
            assert second[key] is None
        assert frames, "expected frames before the first second"
        assert all(len(f["raw"]) == 16 for f in frames)
        seqs = [f["seq"] for f in frames]
        assert seqs == sorted(seqs)


def test_client_queue_policy():
    q = ClientQueue(maxsize=3)
    q.put(json.dumps({"type": "hello"}))
    q.put("f1", is_frame=True)
    q.put("f2", is_frame=True)
    q.put("f3", is_frame=True)  # full: drops f1
    q.put("second")  # full: drops f2, keeps control message
    items = list(q._items)
    assert [t for _, t in items] == [json.dumps({"type": "hello"}), "f3", "second"]
    q.put("status")  # full: drops f3
    q.put("f4", is_frame=True)  # full of control messages: drops the new frame
    assert [t for _, t in q._items] == [json.dumps({"type": "hello"}), "second", "status"]
    assert q.dropped == 4
