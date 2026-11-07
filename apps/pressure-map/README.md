# pressure-map

좌판 FSR 16개 값을 일기예보의 객관분석처럼 촘촘한 격자 압력 지도로 바꾸는 실험 앱이다. 센서 16개를 관측소로 보고 0~1로 정규화한 좌판 위에 48x48 격자를 만든다.

보간 값은 시각화용 추정치다. 자세 분류 모델의 입력으로 쓰지 않는다.

## 책임 경계

이 앱이 하는 일:

- 보간 방법 구현. IDW, Cressman, Barnes(1회, 2회 패스), 정규 크리깅.
- 보간 결과를 일기도 형식(채운 등치선, 라벨 등치선, 관측소 점)으로 비교하는 그림 생성.

이 앱이 하지 않는 일:

- 자세 분류와 특징값 계산. `posture-server`와 `posture-eval`이 맡는다.
- 실시간 화면. `dashboard`가 맡는다. 방법을 정하면 `dashboard`가 자기 코드로 구현한다. 이 앱의 코드를 import하지 않는다.

## 공개 인터페이스

없다. 입력은 `S01`~`S16` 열이 있는 CSV(ADC 0~4095)이고, 출력은 그림 파일이다.

## 센서 배치

`tools/heatmap/config.py` 한 곳에만 둔다.

- 좌판을 0~1로 정규화한다. x는 사용자 기준 왼쪽(0)에서 오른쪽(1), y는 뒤쪽 엉덩이(0)에서 앞쪽 허벅지(1)로 간다.
- S01~S04가 1행(뒤쪽), S13~S16이 4행(앞쪽)이다. 각 행은 왼쪽부터 번호를 매긴다.
- 센서 중심은 x, y 모두 0.15, 0.383, 0.617, 0.85다. 실제 좌표(cm)가 정해지면 `SEAT_SIZE_CM`, `SENSOR_X_CM`, `SENSOR_Y_CM`을 채운다.
- 격자 결과 배열은 `[y, x]`이고 0행이 뒤쪽이다. 그림에서는 앞쪽이 위로 가게 그린다.

## 보간 방법

모두 `interpolate(method, values, sensor_xy, grid_xy, edge="none", **params)`로 부른다. 결과는 0~1로 클리핑한다. 16개 값이 모두 같으면(빈 의자 등) 방법과 상관없이 그 값으로 채운다.

| method | 가중치 | 파라미터(기본값) | 근거 |
| --- | --- | --- | --- |
| `idw` | `1 / d^p`. 격자점이 센서와 겹치면 그 값 | `p=2` | Shepard(1968). ArcGIS, GRASS 기본값 2 |
| `cressman` | `(R^2 - d^2) / (R^2 + d^2)`, d >= R이면 0 | `R=None`, `background=None` | Cressman(1959) |
| `barnes` | 1회 `exp(-d^2 / kappa)`, 2회 `exp(-d^2 / (gamma * kappa))` | `passes=2`, `kappa=None`, `gamma=0.3` | Barnes(1973), Koch 외(1983) |
| `kriging` | 정규 크리깅(pykrige `OrdinaryKriging`) | `variogram_model="spherical"`, `variogram_parameters=None`, `nlags=4` | PyKrige 1.7 |

- 평균 관측소 간격 `dn`은 각 센서에서 가장 가까운 센서까지 거리의 평균이다. 지금 배치에서 0.233이다.
- `cressman`
  - 배경장(관측 평균)에서 시작해 반경을 줄여가며 잔차를 더하는 순차 보정이다.
  - `R=None`이면 반경이 `dn`의 4.75, 3.60, 2.20, 1.80배인 4회 스캔이다(Cressman 1959 표 2의 배수).
  - `R`에 숫자 하나를 주면 1회만 보정한다.
  - 보정값은 가중치 합으로 나눈다(Glahn 외 2009의 type 3).
  - 반경 안에 센서가 없는 격자점은 이전 값을 유지한다.
- `barnes`
  - `kappa=None`이면 `5.052 * (2 * dn / pi)^2`이다. `gamma`는 0~1 사이 값이고, 작을수록 세부가 살아난다.
  - 2회 패스의 관측소 잔차는 격자에서 역보간하지 않고 관측소 위치에서 직접 계산한다. Franke(1984)가 "pseudo-Barnes"라고 부르는 방식이다.
- `kriging`
  - `variogram_parameters=None`이면 sill은 관측값 분산, range는 `3 * dn`, nugget은 0이다.
  - `"auto"`를 주면 pykrige가 자동으로 적합한다. 점이 16개뿐이라 자동 적합은 불안정하다. 적합된 nugget이 0보다 크면 센서 위치에서만 값이 튄다.
  - linear, power 모델은 sill이 없으므로 자동 적합을 쓴다.
- `edge`
  - `none`: 보간 결과를 그대로 쓴다.
  - `fade`: 센서 사각형 바깥에서 좌판 테두리로 갈수록 코사인으로 줄여 테두리에서 0이 된다.
  - `fade`가 필요한 이유: 센서 바깥 띠(0~0.15, 0.85~1)는 외삽 영역이다. 그대로 두면 IDW는 가까운 센서 값으로, 크리깅은 관측 평균으로 끌려간다. `fade`는 Boisvert & Deutsch(2009)의 통제 외삽처럼 센서 범위 안은 그대로 두고, 바깥만 목표값 0으로 부드럽게 보낸다.

## 그림

- 채운 등치선 10단계와 0.2/0.4/0.6/0.8 라벨 등치선을 그리고, 센서 위치를 점으로 표시한다. 색상 범위는 0~1로 고정한다.
- 색상표는 jet이다. matplotlib 문서는 jet의 밝기가 고르지 않아 청록과 노랑 부근에 실제로 없는 경계가 보일 수 있다고 적는다. 그래서 값은 등치선 라벨과 컬러바로 읽는다. 바꾸려면 `weather_plot.py`의 `CMAP`을 고친다(예: `turbo`).

## 실행 방법

이 폴더에서 실행한다. [uv](https://docs.astral.sh/uv/)가 필요하다.

```bash
uv sync                                        # numpy, scipy, matplotlib, pykrige 설치(.venv)
uv run python -m tools.heatmap.weather_plot    # outputs/heatmap/weather_compare.png
uv run python -m tools.heatmap.weather_plot --edge fade --out outputs/heatmap/weather_compare_fade.png
uv run pytest -q
uv run ruff check .
```

uv 없이 쓸 때는 가상환경에 `pip install numpy scipy matplotlib pykrige`로 설치하고 `python -m tools.heatmap.weather_plot`을 실행한다. pykrige 1.7.3은 Python 3.9~3.14 wheel을 제공한다.

CSV의 한 시점으로 그리려면 `tools.heatmap.samples.load_frame(path, index=None, time_s=None)`을 쓴다. `index`는 행 번호, `time_s`는 `pc_time`과 가장 가까운 행이다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `PLAN.md` | 단계별 작업 계획과 진행 상황 |
| `tools/heatmap/config.py` | 센서 배치와 격자 크기 |
| `tools/heatmap/weather_interp.py` | 보간 방법 4가지와 `interpolate` |
| `tools/heatmap/samples.py` | 예시 자세 4종(가상값)과 CSV 한 시점 읽기 |
| `tools/heatmap/weather_plot.py` | 비교 그림 |
| `outputs/` | 생성한 그림. 커밋하지 않는다 |
| `tests/` | 테스트 |

## 열린 결정

- 센서 행 방향. 이 앱은 S01~S04를 뒤쪽 줄로 둔다. `posture-server/seeds/sensor_layout.json`은 `row 0 = 앞`으로 적혀 있어 반대다. 그 파일도 실제 의자에 붙인 뒤 방향을 확인한다고 적고 있다. 실제 배선을 확인하면 둘 중 하나를 고친다.
- 예시값은 손으로 정한 가상값이다. 실측 CSV가 생기면 `load_frame`으로 바꿔 비교한다.
