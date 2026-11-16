"""기상 객관분석 방식으로 센서 16개 값을 격자에 보간한다.

모든 방법은 interpolate(method, values, sensor_xy, grid_xy, **params)로 부른다.
values는 (N,) 관측값(0~1), sensor_xy는 (N, 2), grid_xy는 (M, 2) 좌표이고
결과는 (M,) 배열이며 0~1로 클리핑한다. 보간값은 시각화용 추정치다.

방법
- idw: 역거리 가중(Shepard 1968). w = 1 / d^p
- cressman: Cressman(1959) 순차 보정. 배경장(관측 평균)에서 시작해
  반경을 줄여가며 w = (R^2 - d^2) / (R^2 + d^2) (d < R)로 잔차를 더한다.
- barnes: Barnes(1964, 1973)와 Koch 외(1983). w = exp(-d^2 / kappa),
  2회 패스는 관측소 잔차를 w = exp(-d^2 / (gamma * kappa))로 더한다.
- kriging: 정규 크리깅(pykrige.ok.OrdinaryKriging).

가장자리 처리(edge)
- none: 보간 결과를 그대로 쓴다.
- fade: 센서가 놓인 사각형 바깥에서 좌판 테두리로 갈수록 0으로 줄인다.
"""
import numpy as np

METHODS = ("idw", "cressman", "barnes", "kriging")
EDGES = ("none", "fade")

# Cressman(1959) 표 2의 스캔별 반경(격자 길이 단위). 여기서는 평균 관측소 간격 단위로 쓴다.
CRESSMAN_SCANS = (4.75, 3.60, 2.20, 1.80)


def _sq_dist(a, b):
    """(len(a), len(b)) 제곱 거리 행렬."""
    diff = a[:, None, :] - b[None, :, :]
    return np.einsum("ijk,ijk->ij", diff, diff)


def mean_spacing(sensor_xy):
    """평균 관측소 간격. 각 센서에서 가장 가까운 다른 센서까지 거리의 평균."""
    d2 = _sq_dist(sensor_xy, sensor_xy)
    np.fill_diagonal(d2, np.inf)
    return float(np.sqrt(d2.min(axis=1)).mean())


def idw(values, sensor_xy, grid_xy, p=2.0, eps=1e-12):
    """역거리 가중. 격자점이 센서와 겹치면(d <= eps) 그 센서 값을 그대로 쓴다."""
    d = np.sqrt(_sq_dist(grid_xy, sensor_xy))
    hit = d <= eps
    w = 1.0 / np.maximum(d, eps) ** p
    out = (w @ values) / w.sum(axis=1)
    rows = hit.any(axis=1)
    out[rows] = values[hit[rows].argmax(axis=1)]
    return out


def _cressman_correction(residual, d2, radius):
    """반경 안 관측소 잔차의 가중 평균. 반경 안에 관측소가 없으면 보정하지 않는다(0)."""
    r2 = radius * radius
    w = np.where(d2 < r2, (r2 - d2) / (r2 + d2), 0.0)
    total = w.sum(axis=1)
    return np.divide(w @ residual, total, out=np.zeros(len(d2)), where=total > 0)


def cressman(values, sensor_xy, grid_xy, R=None, background=None):
    """Cressman 순차 보정.

    R은 영향 반경(정규화 좌표 단위)이다. 숫자 하나면 한 번만 보정하고, 여러 개면
    그 순서대로 스캔한다. None이면 평균 관측소 간격에 CRESSMAN_SCANS를 곱한 4회 스캔이다.
    background는 배경장(first guess) 상수이며 None이면 관측 평균이다.
    잔차는 Glahn 외(2009)의 type 3처럼 가중치 합으로 나눈다.
    """
    radii = np.atleast_1d(
        np.asarray(CRESSMAN_SCANS) * mean_spacing(sensor_xy) if R is None else R
    ).astype(float)
    base = float(values.mean() if background is None else background)
    d2_grid = _sq_dist(grid_xy, sensor_xy)
    d2_obs = _sq_dist(sensor_xy, sensor_xy)
    grid = np.full(len(grid_xy), base)
    at_obs = np.full(len(sensor_xy), base)
    for radius in radii:
        residual = values - at_obs
        grid = grid + _cressman_correction(residual, d2_grid, radius)
        at_obs = at_obs + _cressman_correction(residual, d2_obs, radius)
    return grid


def barnes_kappa(sensor_xy):
    """Koch 외(1983)의 kappa = 5.052 * (2 * dn / pi)^2. dn은 평균 관측소 간격."""
    return 5.052 * (2.0 * mean_spacing(sensor_xy) / np.pi) ** 2


def _gauss_mean(values, d2, kappa):
    w = np.exp(-d2 / kappa)
    return (w @ values) / w.sum(axis=1)


def barnes(values, sensor_xy, grid_xy, passes=2, kappa=None, gamma=0.3):
    """Barnes 분석. passes=1은 가우시안 가중 평균만 한다.

    passes=2는 1회 패스 값을 관측소 위치에서 직접 계산해 잔차를 구하고,
    감쇠 계수 gamma(0 < gamma <= 1)로 좁힌 가중치로 그 잔차를 더한다.
    kappa가 None이면 barnes_kappa로 정한다.
    """
    if passes not in (1, 2):
        raise ValueError("passes는 1 또는 2다")
    if not 0 < gamma <= 1:
        raise ValueError("gamma는 0보다 크고 1 이하다")
    k = barnes_kappa(sensor_xy) if kappa is None else float(kappa)
    d2_grid = _sq_dist(grid_xy, sensor_xy)
    grid = _gauss_mean(values, d2_grid, k)
    if passes == 2:
        d2_obs = _sq_dist(sensor_xy, sensor_xy)
        residual = values - _gauss_mean(values, d2_obs, k)
        grid = grid + _gauss_mean(residual, d2_grid, gamma * k)
    return grid


SILL_MODELS = ("gaussian", "spherical", "exponential", "hole-effect")
KRIGING_RANGE = 3.0  # 기본 range. 평균 관측소 간격 단위


def kriging(values, sensor_xy, grid_xy, variogram_model="spherical",
            variogram_parameters=None, nlags=4):
    """정규 크리깅(pykrige).

    variogram_parameters
    - None: sill형 모델(SILL_MODELS)은 sill = 관측값 분산, range = KRIGING_RANGE * 평균
      관측소 간격, nugget = 0으로 정한다. linear, power는 pykrige 자동 적합을 쓴다.
    - "auto": pykrige가 실험 베리오그램에 자동 적합한다(nlags개 구간).
    - dict 또는 list: pykrige 형식 그대로 넘긴다.
    점 16개로는 실험 베리오그램 구간마다 쌍이 30개에 못 미쳐 자동 적합이 불안정하다.
    적합된 nugget이 0보다 크면 센서 위치에서만 값이 튀므로 기본값은 nugget 0이다.
    """
    from pykrige.ok import OrdinaryKriging

    params = variogram_parameters
    if isinstance(params, str):
        if params != "auto":
            raise ValueError(f"variogram_parameters 문자열은 'auto'만 된다: {params}")
        params = None
    elif params is None and variogram_model in SILL_MODELS:
        params = {
            "sill": float(values.var()),
            "range": KRIGING_RANGE * mean_spacing(sensor_xy),
            "nugget": 0.0,
        }
    ok = OrdinaryKriging(
        sensor_xy[:, 0], sensor_xy[:, 1], values,
        variogram_model=variogram_model,
        variogram_parameters=params,
        nlags=nlags,
    )
    z, _ = ok.execute("points", grid_xy[:, 0], grid_xy[:, 1])
    return np.asarray(z, float)


def fade_factor(sensor_xy, grid_xy):
    """센서 사각형 안은 1, 바깥은 좌판 테두리(0 또는 1)에서 0이 되도록 코사인으로 줄인다."""
    lo, hi = sensor_xy.min(axis=0), sensor_xy.max(axis=0)
    t = np.ones_like(grid_xy)
    below = grid_xy < lo
    above = grid_xy > hi
    t = np.where(below, grid_xy / np.where(lo > 0, lo, 1.0), t)
    t = np.where(above, (1.0 - grid_xy) / np.where(hi < 1, 1.0 - hi, 1.0), t)
    t = 0.5 - 0.5 * np.cos(np.pi * np.clip(t, 0.0, 1.0))
    return t.prod(axis=1)


_FUNCS = {"idw": idw, "cressman": cressman, "barnes": barnes, "kriging": kriging}


def interpolate(method, values, sensor_xy, grid_xy, edge="none", **params):
    """method로 values를 grid_xy 위치에 보간하고 0~1로 클리핑한다."""
    if method not in _FUNCS:
        raise ValueError(f"method는 {', '.join(METHODS)} 중 하나다: {method}")
    if edge not in EDGES:
        raise ValueError(f"edge는 {', '.join(EDGES)} 중 하나다: {edge}")
    values = np.asarray(values, float)
    sensor_xy = np.asarray(sensor_xy, float)
    grid_xy = np.asarray(grid_xy, float)
    if values.shape != (len(sensor_xy),):
        raise ValueError(f"values 길이 {values.shape}가 센서 수 {len(sensor_xy)}와 다르다")
    if np.ptp(values) < 1e-12:
        # 값이 모두 같으면(빈 의자 등) 어느 방법이든 상수다. 크리깅은 이 경우 적합에 실패한다.
        out = np.full(len(grid_xy), values[0])
    else:
        out = _FUNCS[method](values, sensor_xy, grid_xy, **params)
    if edge == "fade":
        out = out * fade_factor(sensor_xy, grid_xy)
    return np.clip(out, 0.0, 1.0)


def to_grid(method, values, n=None, edge="none", **params):
    """config의 센서 배치로 n x n 격자를 만든다. 결과 [y, x], y=0이 뒤쪽이다."""
    from .config import GRID_SIZE, grid_xy, sensor_xy

    n = GRID_SIZE if n is None else n
    return interpolate(method, values, sensor_xy(), grid_xy(n), edge=edge, **params).reshape(n, n)
