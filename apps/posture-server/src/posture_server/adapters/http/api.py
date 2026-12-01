"""REST API under ``/api`` (contracts/features.md). The OpenAPI document generated from these
routes is the contract; export it with ``posture-server openapi``.

Handlers are ``async def`` so they run on the event loop thread, the same thread that closes
each second. That keeps the monitor and the SQLite connection single-threaded.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from posture_server.adapters.db.store import AlertRow, Store, User, iso
from posture_server.adapters.http import messages
from posture_server.baseline.calibration import CalibrationStatus
from posture_server.baseline.model import Baseline
from posture_server.posture.model import ModelInfo
from posture_server.sessions.monitor import MonitorError, SeatMonitor

AlertMethod = Literal["dashboard", "vibration"]


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def error_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message})


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class ErrorOut(Model):
    code: str
    message: str


class UserOut(Model):
    id: int
    name: str
    threshold_sec: int
    alert_method: AlertMethod
    created_at: str
    has_baseline: bool
    active: bool


class UserCreate(Model):
    name: str = Field(min_length=1, max_length=30)


class UserUpdate(Model):
    name: str = Field(min_length=1, max_length=30)


class ActiveUserIn(Model):
    user_id: int


class SettingsOut(Model):
    threshold_sec: int
    alert_method: AlertMethod


class SettingsUpdate(Model):
    threshold_sec: int | None = Field(default=None, ge=5, le=600)
    alert_method: AlertMethod | None = None


CalibrationState = Literal["waiting_seat", "measuring", "waiting_stand", "done", "cancelled"]


class CalibrationOut(Model):
    id: int
    user_id: int
    state: CalibrationState
    round: int
    rounds: int
    round_seconds: int
    collected: int
    warning: str | None
    baseline_id: int | None


class BaselineOut(Model):
    id: int
    user_id: int
    created_at: str
    active: bool
    sensor_mean: dict[str, float]
    sensor_std: dict[str, float]
    lr_mean: float
    lr_std: float
    fb_mean: float
    fb_std: float
    cop_x_mean: float
    cop_y_mean: float


class AlertOut(Model):
    id: int
    session_id: int
    user_id: int
    posture_id: str
    alerted_at: str
    resolved_at: str | None
    status: Literal["raised", "resolved"]
    method: AlertMethod


class EvaluationOut(Model):
    """학습에서 뺀 측정 참가자로 낸 성적. 증강 참가자는 들어가지 않는다."""

    accuracy: float
    macro_f1: float
    n_samples: int
    test_subjects: int
    recall: dict[str, float]


class ModelOut(Model):
    id: str = Field(description="`rules`(임시 규칙) 또는 모델 폴더 이름")
    kind: Literal["rules", "sklearn", "cnn"]
    name: str
    input_config: Literal["A", "B", "C"] | None
    n_features: int | None
    classes: list[str]
    n_samples: int | None
    trained_subjects: int | None
    created_at: str | None
    evaluation: EvaluationOut | None
    uses_baseline: bool = Field(
        description="기준 자세(Baseline)에 견준 값을 입력으로 쓰는가. "
        "true면 앉은 사람의 기준 자세를 재면 판단이 그 사람에게 맞춰진다"
    )
    needs_baseline: bool = Field(
        description="앉은 사람의 기준 자세가 있어야 판단하는가. 서버가 표준 기준 자세"
        "(standard-baseline.json)를 읽었으면 모두 false: 기준 자세 없이 앉자마자 판단한다"
    )
    evaluation_without_baseline: EvaluationOut | None = Field(
        description="같은 시험 참가자를 자기 기준 자세 대신 표준 기준 자세로 판단한 성적. "
        "기준 자세를 쓰지 않는 모델은 evaluation과 같다"
    )
    active: bool


class ActiveModelIn(Model):
    model_id: str = Field(min_length=1, max_length=64)


class MockStandIn(Model):
    seconds: float = Field(default=6, gt=0, le=60)


class MockLeanIn(Model):
    x: float = Field(ge=-1, le=1, description="왼쪽 -1 → 오른쪽 +1")
    y: float = Field(ge=-1, le=1, description="앞 -1 → 뒤 +1")
    seconds: float = Field(default=45, gt=0, le=600)


def _user_out(u: User, active_id: int) -> UserOut:
    return UserOut(
        id=u.user_id,
        name=u.name,
        threshold_sec=u.threshold_sec,
        alert_method=u.alert_method,  # type: ignore[arg-type]
        created_at=u.created_at,
        has_baseline=u.has_baseline,
        active=u.user_id == active_id,
    )


def _baseline_out(b: Baseline, active: bool) -> BaselineOut:
    return BaselineOut(
        id=b.baseline_id or 0,
        user_id=b.user_id,
        created_at=iso(b.created_ms or 0),
        active=active,
        sensor_mean=b.sensor_mean,
        sensor_std=b.sensor_std,
        lr_mean=b.lr_mean,
        lr_std=b.lr_std,
        fb_mean=b.fb_mean,
        fb_std=b.fb_std,
        cop_x_mean=b.cop_x_mean,
        cop_y_mean=b.cop_y_mean,
    )


def _model_out(m: ModelInfo, active_id: str) -> ModelOut:
    return ModelOut(**messages.model_body(m), active=m.id == active_id)


def _calibration_out(c: CalibrationStatus) -> CalibrationOut:
    return CalibrationOut(**messages.calibration_body(c))


def _alert_out(a: AlertRow) -> AlertOut:
    return AlertOut(
        id=a.alert_id,
        session_id=a.session_id,
        user_id=a.user_id,
        posture_id=a.posture,
        alerted_at=a.alerted_at,
        resolved_at=a.resolved_at,
        status=a.status,  # type: ignore[arg-type]
        method=a.method,  # type: ignore[arg-type]
    )


ERRORS = {
    400: {"model": ErrorOut},
    404: {"model": ErrorOut},
    409: {"model": ErrorOut},
}


def build_router(store: Store, monitor: SeatMonitor) -> APIRouter:
    router = APIRouter(prefix="/api", responses=ERRORS)

    def need_user(user_id: int) -> User:
        user = store.get_user(user_id)
        if user is None:
            raise ApiError(404, "user_not_found", f"사용자 {user_id}가 없습니다")
        return user

    def monitor_call(fn, *args):  # noqa: ANN001, ANN202
        try:
            return fn(*args)
        except MonitorError as e:
            status = 404 if e.code.endswith("not_found") else 409
            raise ApiError(status, e.code, e.message) from e

    # users (U-1, U-2) ------------------------------------------------------------------

    @router.get("/users", tags=["users"])
    async def list_users() -> list[UserOut]:
        return [_user_out(u, monitor.user_id) for u in store.list_users()]

    @router.post("/users", status_code=201, tags=["users"])
    async def create_user(body: UserCreate) -> UserOut:
        return _user_out(store.create_user(body.name.strip()), monitor.user_id)

    @router.patch("/users/{user_id}", tags=["users"])
    async def update_user(user_id: int, body: UserUpdate) -> UserOut:
        need_user(user_id)
        user = store.update_user(user_id, name=body.name.strip())
        assert user is not None
        monitor.user_settings_changed(user_id)
        return _user_out(user, monitor.user_id)

    @router.delete("/users/{user_id}", status_code=204, tags=["users"])
    async def delete_user(user_id: int) -> None:
        """Deletes the profile and every record of it (Baselines, sessions, postures, alerts).
        The active profile and the last remaining profile cannot be deleted."""
        need_user(user_id)
        if len(store.list_users()) <= 1:
            raise ApiError(409, "last_user", "마지막 프로필은 삭제할 수 없습니다")
        if user_id == monitor.user_id:
            raise ApiError(
                409,
                "user_active",
                "지금 쓰는 프로필은 삭제할 수 없습니다. 다른 프로필로 바꾼 뒤 지우세요",
            )
        store.delete_user(user_id)

    @router.get("/active-user", tags=["users"])
    async def get_active_user() -> UserOut:
        return _user_out(need_user(monitor.user_id), monitor.user_id)

    @router.put("/active-user", tags=["users"])
    async def set_active_user(body: ActiveUserIn) -> UserOut:
        monitor_call(monitor.set_active_user, body.user_id)
        return _user_out(need_user(monitor.user_id), monitor.user_id)

    @router.post("/active-user/confirm", tags=["users"])
    async def confirm_active_user() -> UserOut:
        """The sitter says they are the active profile. Judging and recording start after this."""
        monitor.confirm()
        return _user_out(need_user(monitor.user_id), monitor.user_id)

    # settings (F7-1, F8-4) -------------------------------------------------------------

    @router.get("/users/{user_id}/settings", tags=["settings"])
    async def get_settings(user_id: int) -> SettingsOut:
        u = need_user(user_id)
        return SettingsOut(threshold_sec=u.threshold_sec, alert_method=u.alert_method)  # type: ignore[arg-type]

    @router.patch("/users/{user_id}/settings", tags=["settings"])
    async def update_settings(user_id: int, body: SettingsUpdate) -> SettingsOut:
        need_user(user_id)
        u = store.update_user(
            user_id, threshold_sec=body.threshold_sec, alert_method=body.alert_method
        )
        assert u is not None
        monitor.user_settings_changed(user_id)
        return SettingsOut(threshold_sec=u.threshold_sec, alert_method=u.alert_method)  # type: ignore[arg-type]

    # calibration (F3-2~F3-4) -----------------------------------------------------------

    @router.post("/calibrations", status_code=201, tags=["calibration"])
    async def start_calibration(request: Request) -> CalibrationOut:
        """지금 앉은 사용자(active user)의 Calibration을 시작한다.
        mock 소스면 합성 착석자가 이때부터 거의 움직이지 않는다(기준 자세로 앉은 것처럼)."""
        status = monitor_call(monitor.start_calibration)
        source = request.app.state.hub.source
        if getattr(source, "name", None) == "mock":
            source.settle()
        return _calibration_out(status)

    @router.get("/calibrations/current", tags=["calibration"])
    async def current_calibration() -> CalibrationOut:
        status = monitor.calibration_status()
        if status is None:
            raise ApiError(404, "calibration_not_found", "Calibration 기록이 없습니다")
        return _calibration_out(status)

    @router.delete("/calibrations/{calibration_id}", tags=["calibration"])
    async def cancel_calibration(calibration_id: int) -> CalibrationOut:
        return _calibration_out(monitor_call(monitor.cancel_calibration, calibration_id))

    # baselines (F3-7, F3-8) ------------------------------------------------------------

    @router.get("/users/{user_id}/baselines", tags=["baselines"])
    async def list_baselines(user_id: int) -> list[BaselineOut]:
        need_user(user_id)
        return [_baseline_out(b, active) for b, active in store.list_baselines(user_id)]

    @router.get("/users/{user_id}/baselines/active", tags=["baselines"])
    async def active_baseline(user_id: int) -> BaselineOut:
        need_user(user_id)
        b = store.get_active_baseline(user_id)
        if b is None:
            raise ApiError(404, "baseline_not_found", "아직 Baseline이 없습니다")
        return _baseline_out(b, True)

    @router.post("/baselines/{baseline_id}/activate", tags=["baselines"])
    async def activate_baseline(baseline_id: int) -> BaselineOut:
        b = store.activate_baseline(baseline_id)
        if b is None:
            raise ApiError(404, "baseline_not_found", f"Baseline {baseline_id}가 없습니다")
        monitor.baseline_changed(b.user_id)
        return _baseline_out(b, True)

    # alerts (F8-7) ---------------------------------------------------------------------

    @router.get("/alerts", tags=["alerts"])
    async def list_alerts(
        user_id: Annotated[int | None, Query(alias="userId")] = None,
        from_: Annotated[str | None, Query(alias="from")] = None,
        to: str | None = None,
        limit: Annotated[int, Query(ge=1, le=500)] = 100,
    ) -> list[AlertOut]:
        return [_alert_out(a) for a in store.list_alerts(user_id, from_, to, limit)]

    # models ----------------------------------------------------------------------------

    @router.get("/models", tags=["models"])
    async def list_models() -> list[ModelOut]:
        """자세를 판단할 분류기 목록. 규칙(`rules`)과 `--models-dir`에서 읽은 학습 모델."""
        return [_model_out(m, monitor.model_id) for m in monitor.models()]

    @router.put("/active-model", tags=["models"])
    async def set_active_model(body: ActiveModelIn) -> ModelOut:
        """다음 1초부터 이 분류기로 판단한다. 다수결은 다시 모으고 `hello`를 다시 보낸다."""
        monitor_call(monitor.set_model, body.model_id)
        return _model_out(monitor.model(), monitor.model_id)

    # mock source controls ----------------------------------------------------------------

    @router.post("/mock/stand", status_code=204, tags=["mock"])
    async def mock_stand(request: Request, body: MockStandIn) -> None:
        """`--source mock`일 때만. 합성 착석자가 잠깐 일어난다."""
        _mock(request).stand(body.seconds)

    @router.post("/mock/lean", status_code=204, tags=["mock"])
    async def mock_lean(request: Request, body: MockLeanIn) -> None:
        """`--source mock`일 때만. 합성 착석자가 압력 중심을 (x, y)로 옮겨 머문다."""
        _mock(request).lean(body.x, body.y, body.seconds)

    return router


def _mock(request: Request):  # noqa: ANN202
    source = request.app.state.hub.source
    if getattr(source, "name", None) != "mock":
        raise ApiError(404, "not_mock", "mock 소스로 실행할 때만 쓸 수 있습니다")
    return source
