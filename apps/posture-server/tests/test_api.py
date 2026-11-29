"""REST API and the monitor end to end, driven by synthetic seconds instead of the clock."""

import pytest
from fastapi.testclient import TestClient

from posture_server.adapters.http.app import create_app
from posture_server.adapters.mock.source import MockSource
from posture_server.sensors.aggregate import SecondSummary
from posture_server.sensors.layout import load_layout

T0 = 1_762_000_000_000


def sec(seated=True, lr=0.0, fb=0.0):
    norm = [0.4] * 16 if seated else [0.0] * 16
    return SecondSummary(
        frames=20,
        median=[int(v * 4095) for v in norm],
        norm=norm,
        total=sum(norm),
        seated=seated,
        cop=(0.0, 0.0) if seated else None,
        balance=(lr, fb),
    )


@pytest.fixture
def client():
    layout = load_layout()
    app = create_app(MockSource(layout.seat, 16, seed=1), layout, 16, 0.6)
    # No ``with``: the lifespan (and so the real 1-second clock) does not run, so only the
    # seconds a test feeds reach the monitor.
    c = TestClient(app)
    c.app_state = app.state
    yield c


class Clock:
    def __init__(self, monitor, confirmed=True):
        self.monitor = monitor
        self.t = T0
        if confirmed:  # the first seat after start asks for confirmation; most tests skip that
            monitor.confirm()

    def feed(self, s, n=1):
        result = None
        for _ in range(n):
            self.t += 1000
            result = self.monitor.on_second(self.t, s)
        return result


def test_errors_use_code_and_message(client):
    r = client.get("/api/users/99/settings")
    assert r.status_code == 404
    assert r.json() == {"code": "user_not_found", "message": "사용자 99가 없습니다"}
    r = client.post("/api/users", json={"name": ""})
    assert r.status_code == 400 and r.json()["code"] == "invalid_request"


def test_profiles_and_active_user(client):
    users = client.get("/api/users").json()
    assert users == [
        {
            "id": 1,
            "name": "기본 사용자",
            "thresholdSec": 30,
            "alertMethod": "dashboard",
            "createdAt": users[0]["createdAt"],
            "hasBaseline": False,
            "active": True,
        }
    ]
    created = client.post("/api/users", json={"name": "P01"}).json()
    assert created["id"] == 2 and created["active"] is False
    assert client.put("/api/active-user", json={"userId": 2}).json()["name"] == "P01"
    assert client.get("/api/active-user").json()["id"] == 2
    assert client.patch("/api/users/2", json={"name": "P02"}).json()["name"] == "P02"
    r = client.put("/api/active-user", json={"userId": 5})
    assert r.status_code == 404


def test_settings_update_threshold(client):
    r = client.patch("/api/users/1/settings", json={"thresholdSec": 10, "alertMethod": "vibration"})
    assert r.json() == {"thresholdSec": 10, "alertMethod": "vibration"}
    assert client.app_state.monitor.threshold_ms == 10_000
    assert client.patch("/api/users/1/settings", json={"thresholdSec": 1}).status_code == 400


def test_calibration_baseline_then_alert(client):
    monitor = client.app_state.monitor
    clock = Clock(monitor)
    client.patch("/api/users/1/settings", json={"thresholdSec": 10})

    # no Baseline yet: nothing is judged
    r = clock.feed(sec(lr=0.4), 3)
    assert r.posture is None and r.alert is None

    cal = client.post("/api/calibrations").json()
    assert cal["state"] == "waiting_seat" and cal["rounds"] == 3 and cal["roundSeconds"] == 30
    assert client.post("/api/calibrations").status_code == 409
    assert client.put("/api/active-user", json={"userId": 1}).status_code == 409
    for round_no in range(3):
        r = clock.feed(sec(lr=0.05, fb=0.1), 30)
        assert r.calibration.round == min(round_no + 2, 3)
        clock.feed(sec(False), 2)  # stand up between rounds
    status = client.get("/api/calibrations/current").json()
    assert status["state"] == "done" and status["baselineId"] == 1

    baseline = client.get("/api/users/1/baselines/active").json()
    assert abs(baseline["lrMean"] - 0.05) < 1e-9 and baseline["active"] is True
    assert client.get("/api/users").json()[0]["hasBaseline"] is True

    # sit straight: P0 after 5 votes, no alert
    r = clock.feed(sec(lr=0.05, fb=0.1), 6)
    assert r.posture == "P0" and r.alert == (False, None, None)
    # lean left long enough: alert raised once, stays active
    r = clock.feed(sec(lr=0.4, fb=0.1), 2)
    assert r.posture == "P0"  # 3 of the last 5 votes are still P0
    r = clock.feed(sec(lr=0.4, fb=0.1), 12)
    assert r.posture == "P3" and r.alert[0] is True and r.alert[2] == "P3"
    assert r.deviation_ms >= 10_000
    # back to the reference: resolved
    r = clock.feed(sec(lr=0.05, fb=0.1), 5)
    assert r.posture == "P0" and r.alert == (False, None, None)

    alerts = client.get("/api/alerts", params={"userId": 1}).json()
    assert len(alerts) == 1
    assert alerts[0]["postureId"] == "P3" and alerts[0]["status"] == "resolved"


def test_cancel_calibration(client):
    cal = client.post("/api/calibrations").json()
    r = client.delete(f"/api/calibrations/{cal['id']}")
    assert r.json()["state"] == "cancelled"
    assert client.delete("/api/calibrations/42").status_code == 404


def test_baselines_list_and_activate(client):
    monitor = client.app_state.monitor
    clock = Clock(monitor)
    for lr in (0.0, 0.1):
        client.post("/api/calibrations")
        for _ in range(3):
            clock.feed(sec(lr=lr), 30)
            clock.feed(sec(False), 1)
    listed = client.get("/api/users/1/baselines").json()
    assert [b["id"] for b in listed] == [2, 1] and [b["active"] for b in listed] == [True, False]
    assert client.post("/api/baselines/1/activate").json()["active"] is True
    assert monitor.baseline.baseline_id == 1
    assert client.post("/api/baselines/9/activate").status_code == 404


def test_mock_controls(client):
    assert client.post("/api/mock/stand", json={"seconds": 2}).status_code == 204
    assert client.post("/api/mock/lean", json={"x": -0.6, "y": 0, "seconds": 5}).status_code == 204
    assert client.post("/api/mock/lean", json={"x": 3, "y": 0}).status_code == 400


def test_openapi_lists_the_api(client):
    paths = client.get("/openapi.json").json()["paths"]
    assert {"/api/users", "/api/active-user", "/api/calibrations", "/api/alerts"} <= set(paths)


def test_delete_user(client):
    created = client.post("/api/users", json={"name": "P01"}).json()
    assert client.delete(f"/api/users/{created['id']}").status_code == 204
    assert [u["id"] for u in client.get("/api/users").json()] == [1]
    r = client.delete(f"/api/users/{created['id']}")
    assert r.status_code == 404 and r.json()["code"] == "user_not_found"


def test_delete_refuses_active_and_last_user(client):
    r = client.delete("/api/users/1")  # the only user, and active
    assert r.status_code == 409 and r.json()["code"] == "last_user"
    client.post("/api/users", json={"name": "P01"})
    r = client.delete("/api/users/1")  # active, but not the last
    assert r.status_code == 409 and r.json()["code"] == "user_active"
    assert len(client.get("/api/users").json()) == 2


def test_delete_user_removes_their_sessions(client):
    monitor = client.app_state.monitor
    client.post("/api/users", json={"name": "P01"})
    Clock(monitor).feed(sec(), 3)  # a session for user 1 is stored
    assert client.put("/api/active-user", json={"userId": 2}).status_code == 200
    assert client.delete("/api/users/1").status_code == 204
    store = client.app_state.monitor.repo
    assert store.conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == 0
    assert store.conn.execute("SELECT COUNT(*) FROM sensor_frame").fetchone()[0] == 0


def hello_of(client):
    return client.app_state.hub.hello()


CONFIRM_MS = 600_000


def test_first_seat_after_start_waits_for_confirmation(client):
    monitor = client.app_state.monitor
    clock = Clock(monitor, confirmed=False)
    assert hello_of(client)["confirm"] == {"pending": False}
    r = clock.feed(sec(), 3)
    assert monitor.pending is True and hello_of(client)["confirm"] == {"pending": True}
    assert r.posture is None and r.alert is None
    # nothing is recorded for the wrong person while waiting
    assert monitor.session_id is None
    store = client.app_state.monitor.repo
    assert store.conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == 0

    assert client.post("/api/active-user/confirm").json()["id"] == 1
    assert monitor.pending is False and hello_of(client)["confirm"] == {"pending": False}
    clock.feed(sec(), 2)
    assert monitor.session_id is not None
    assert store.conn.execute("SELECT COUNT(*) FROM session").fetchone()[0] == 1


def baseline_for_user_1(client, clock):
    client.post("/api/calibrations")
    for _ in range(3):
        clock.feed(sec(), 30)
        clock.feed(sec(False), 1)


def test_long_absence_asks_again_but_short_one_does_not(client):
    monitor = client.app_state.monitor
    clock = Clock(monitor)
    baseline_for_user_1(client, clock)
    clock.feed(sec(), 6)
    assert monitor.pending is False

    clock.feed(sec(False), 120)  # two minutes away: same person
    clock.feed(sec(), 1)
    assert monitor.pending is False

    clock.feed(sec(False), CONFIRM_MS // 1000 + 1)  # more than ten minutes
    r = clock.feed(sec(), 6)
    assert monitor.pending is True
    assert r.posture is None and r.alert is None  # not judged until confirmed
    clock.feed(sec(), 6)
    assert monitor.pending is True  # no answer: it stays

    client.post("/api/active-user/confirm")
    r = clock.feed(sec(), 6)
    assert monitor.pending is False and r.posture == "P0"


def test_choosing_a_profile_counts_as_confirmation(client):
    monitor = client.app_state.monitor
    client.post("/api/users", json={"name": "P01"})
    Clock(monitor, confirmed=False).feed(sec(), 2)
    assert monitor.pending is True
    client.put("/api/active-user", json={"userId": 2})
    assert monitor.pending is False


def test_starting_calibration_confirms_and_calibration_is_never_held(client):
    monitor = client.app_state.monitor
    clock = Clock(monitor, confirmed=False)
    clock.feed(sec(), 2)
    assert monitor.pending is True
    client.post("/api/calibrations")
    assert monitor.pending is False
    clock.feed(sec(False), CONFIRM_MS // 1000 + 1)
    clock.feed(sec(), 2)
    assert monitor.pending is False  # no prompt while a calibration runs


def test_confirm_without_pending_is_harmless(client):
    assert client.post("/api/active-user/confirm").status_code == 200
