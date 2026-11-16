# pressure-map 작업 계획

다른 세션에서 이어서 작업할 때 이 파일부터 읽는다. 앱의 동작과 실행 방법은 [README.md](README.md)에, 보고 전 확인 명령은 [AGENTS.md](AGENTS.md)에 있다.

## 목표

좌판 FSR 16개(4x4, ADC 0~4095, /4095로 0~1)를 일기예보의 객관분석처럼 관측소로 보고 48x48 격자 압력 지도를 만든다. 보간 값은 시각화용 추정치이며 자세 분류 모델에는 쓰지 않는다.

## 작업 원칙 (사용자 지시)

- 한 번에 한 단계만 한다. 끝나면 멈추고 만든 파일과 결과를 요약 보고한다. 다음 단계는 사용자가 지시할 때 시작한다.
- 작업 위치는 `tools/heatmap/`이다. 이 저장소는 루트에 `tools/`를 둘 수 없으므로 `apps/pressure-map/tools/heatmap/`에 둔다.
- 코드에 이모지나 장식용 특수기호를 쓰지 않는다.
- 센서 좌표는 `tools/heatmap/config.py` 한 곳에만 둔다. 실제 cm 좌표가 정해지면 그 파일만 고친다.
- 보간 값을 자세 분류 입력으로 쓰는 코드를 넣지 않는다.
- 다른 앱의 코드를 import하지 않는다(루트 ARCHITECTURE.md).
- 이슈와 PR 본문은 한국어, 커밋 메시지는 영어로 쓴다. PR은 `.github/pull_request_template.md`(Why, What, 검증) 양식을 따른다.

## 센서 배치

- S01~S16, 4x4. 1행(S01~S04)이 뒤쪽(엉덩이), 4행(S13~S16)이 앞쪽(허벅지), 1열이 사용자 기준 왼쪽이다. 인덱스는 행 * 4 + 열이다.
- 정규화 좌표의 센서 중심은 x, y 모두 0.15, 0.383, 0.617, 0.85다. 평균 센서 간격은 0.233이다.
- 격자 배열은 `[y, x]`이고 0행이 뒤쪽이다. 그림은 앞쪽이 위로 가게 그린다.

## 단계

### 1단계. 기상 보간 4종과 일기도 비교 그림 (완료)

- 이슈: https://github.com/SitSenseFsr/DashBoard/issues/21
- PR: https://github.com/SitSenseFsr/DashBoard/pull/22 (브랜치 `feat/pressure-map-weather-interp`, 머지 전)
- 만든 파일
  - `tools/heatmap/config.py`: 센서 배치, 격자 크기
  - `tools/heatmap/weather_interp.py`: `interpolate(method, values, sensor_xy, grid_xy, edge="none", **params)`. method는 `idw`, `cressman`, `barnes`, `kriging`, edge는 `none`, `fade`
  - `tools/heatmap/samples.py`: 예시 자세 4종(가상값), `load_frame(csv, index=None, time_s=None)`
  - `tools/heatmap/weather_plot.py`: `outputs/heatmap/weather_compare.png`
  - `tests/`: 30개 테스트
- 결과: `uv run pytest -q` 30 passed, `uv run ruff check .` 통과, 그림 생성 약 2초. 실측 데이터로는 돌려 보지 않았다.

1단계에서 정한 기본값과 근거:

| 방법 | 기본값 | 근거 |
| --- | --- | --- |
| IDW | p=2, 센서와 겹치면 관측값 | ArcGIS, GRASS 기본값 |
| Cressman | 배경장 = 관측 평균, 반경 = 간격 x (4.75, 3.60, 2.20, 1.80) 4회 스캔, 보정은 ΣWD/ΣW | Cressman 1959 표 2, Glahn 외 2009 type 3 |
| Barnes | kappa = 5.052(2Δn/π)^2 = 0.111, gamma = 0.3, 2회 패스 | Koch 외 NASA TM 83851, GEMPAK OABSFC |
| 크리깅 | spherical, sill = 분산, range = 3Δn, nugget = 0. `"auto"`면 pykrige 자동 적합 | PyKrige 1.7.3, Issue #112, #176 |
| fade | 센서 사각형 밖만 코사인 감쇠, 테두리에서 0 | Boisvert & Deutsch 2009 |

1단계에서 알게 된 점:

- Barnes 2회 패스의 잔차는 격자에서 역보간하지 않고 관측점에서 직접 계산한다. Franke(1984)가 "pseudo-Barnes"라고 부르는 방식이다. 원 방식(Koch, GEMPAK)은 격자에서 bilinear로 역보간한다.
- pykrige 자동 적합은 점 16개로는 불안정하다. 예시 4종에서 nugget이 전체 sill의 18~56%로 잡혀 센서 밖 값이 눌렸다. linear와 power 모델은 순수 너깃으로 수렴해 지도가 거의 평평해지기도 했다.
- 16개 값이 모두 같으면 pykrige가 오류를 낸다. `interpolate`는 이 경우 상수를 돌려준다.
- Cressman은 원 반경이 커서 4회 스캔 뒤에도 관측점 RMS가 0.07~0.10 남는다. Barnes 2회 패스는 0.04~0.05다.

### 다음 단계 후보 (사용자 확인 전)

사용자가 아직 2단계 이후 내용을 지시하지 않았다. 아래는 1단계를 하며 드러난 후보다. 사용자 지시 없이 시작하지 않는다.

1. 센서 행 방향 확정. 이 앱은 S01~S04를 뒤쪽 줄로 둔다. `apps/posture-server/seeds/sensor_layout.json`은 `row 0 = 앞`으로 반대다. 펌웨어(`apps/seat-firmware/src/main.cpp`)는 MUX 채널 C0~C15만 보내고 위치 정보가 없다. 실제 의자에서 C0이 어디인지 확인한 뒤 한쪽을 고친다.
2. 실측 CSV로 비교. `load_frame`으로 실측 프레임을 읽어 같은 비교 그림을 만든다. 필요하면 `weather_plot`에 CSV 입력 옵션을 추가한다.
3. 실제 좌표(cm) 반영. `config.py`의 `SEAT_SIZE_CM`, `SENSOR_X_CM`, `SENSOR_Y_CM`을 채운다.
4. 방법 선정과 대시보드 반영. 방법을 정하면 `apps/dashboard`가 자기 코드로 구현한다. 지금 대시보드 히트맵(`src/components/charts/PressureHeatmap.tsx`, `src/lib/heatColor.ts`)은 앞쪽이 위이고 4095 기준으로 정규화한다.

## 이어서 작업하는 방법

1단계 작업 폴더는 세션 임시 폴더라 지워질 수 있다. 새 세션에서는 저장소를 다시 받는다.

```bash
gh repo clone SitSenseFsr/DashBoard
cd DashBoard
git checkout feat/pressure-map-weather-interp   # PR #22가 머지됐으면 main
cd apps/pressure-map
uv sync
uv run pytest -q
uv run python -m tools.heatmap.weather_plot
```

조사 근거의 주요 원문:

- Cressman 1959: https://twister.caps.ou.edu/OBAN2019/Cressman1959.pdf
- Glahn 외 2009: https://www.weather.gov/media/mdl/pub/Glahn2009TheGridding.pdf
- Koch 외 1981 NASA TM 83851: https://ntrs.nasa.gov/api/citations/19820014047/downloads/19820014047.pdf
- GEMPAK OABSFC: https://unidata.github.io/gempak/man/prog/oabsfc.html
- Franke 1984: https://archive.org/download/sourcesoferrorin00fran/sourcesoferrorin00fran.pdf
- PyKrige 문서: https://geostat-framework.readthedocs.io/projects/pykrige/en/stable/generated/pykrige.ok.OrdinaryKriging.html
- Boisvert & Deutsch 2009: https://www.ccgalberta.com/ccgresources/report11/2009-310_controlled_extrapolation.pdf
