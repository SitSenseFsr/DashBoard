<img src="assets/icon.svg" width="64" height="64" alt="">

# andante

SitSense 스마트 의자 프로젝트의 모노레포다. 의자 좌판과 등받이의 FSR 압력센서 22개로 착석 자세를 분류하고, 기준 자세에서 벗어난 상태가 일정 시간 이어지면 진동이나 웹 대시보드로 알린다.

## 영상으로 보기

<table>
  <tr>
    <td align="center"><img src="assets/fsr-sensor-test.gif" width="270" alt="브레드보드에 연결한 FSR 센서를 손가락으로 누르자 노트북 터미널의 측정값이 바뀌는 모습"></td>
    <td align="center"><img src="assets/avatar-simulation.gif" width="360" alt="대시보드의 3D 아바타가 바른 자세에서 왼쪽, 오른쪽으로 기울고 앞으로 숙였다가 다리를 꼬는 모습"></td>
  </tr>
  <tr>
    <td>FSR 센서 시험(2026-11-03). 센서를 누르면 터미널의 측정값이 바뀐다.</td>
    <td>대시보드 아바타 시뮬레이션. 가상 센서로 무게를 왼쪽, 오른쪽, 앞으로 옮기고 다리를 꼬면 아바타가 따라 움직인다.</td>
  </tr>
</table>

## 앱 다섯 개로 나뉜다

| 앱 | 하는 일 | 기술 |
| --- | --- | --- |
| [`apps/seat-firmware`](apps/seat-firmware/README.md) | 센서 측정, 프레임 송신, 진동 모터 제어 | ESP32, PlatformIO |
| [`apps/posture-server`](apps/posture-server/README.md) | 프레임 수신, 착석과 자세 판단, 지속시간과 알림, 저장, API 제공 | FastAPI, SQLite |
| [`apps/dashboard`](apps/dashboard/README.md) | 실시간 상태와 기록 화면, Calibration, 설정 | Next.js |
| [`apps/posture-eval`](apps/posture-eval/README.md) | 자세 분류 모델 학습과 평가 실험, 모델 아티팩트 생성 | Python, scikit-learn |
| [`apps/pressure-map`](apps/pressure-map/README.md) | 좌판 센서 16개를 격자 압력 지도로 보간하는 시각화 실험 | Python, matplotlib, pykrige |

각 앱의 책임 경계, 공개 인터페이스, 내부 폴더, 실행 방법은 앱 README에 있다.

## 앱은 공개 인터페이스로만 연결된다

```
seat-firmware ── USB 시리얼 프레임 ──▶ posture-server ── REST, WebSocket ──▶ dashboard
              ◀──── 진동 명령 ────────       │   ▲
                                 export-features, │   │ 모델 아티팩트
                                   replay CLI     ▼   │
                                               posture-eval
```

앱은 서로의 코드를 import하지 않는다. 위 그림의 화살표가 앱 사이 연결의 전부다. 각 인터페이스의 소유 앱과 명세 위치는 앱 README의 "공개 인터페이스" 절에 있다.

## 저장소 구조

```
apps/        앱. 폴더 하나가 앱 하나다
docs/        요구사항 명세서와 상세설계서 원문(PDF)
assets/      이 README의 이미지
.github/     기여 안내, PR 양식, CI
```

폴더 역할과 경계 규칙의 원본은 [ARCHITECTURE.md](ARCHITECTURE.md)다.

## 문서는 여기에 있다

| 문서 | 내용 |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 폴더 역할, 앱 사이 경계, md 파일 위치 규칙 |
| [AGENTS.md](AGENTS.md) | 이 저장소에서 작업하는 에이전트를 위한 안내 |
| `apps/<앱>/README.md` | 앱의 책임 경계, 공개 인터페이스, 폴더, 실행 방법, 열린 결정 |
| [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) | 기여 안내 |
| `docs/` | 요구사항 명세서와 상세설계서 원문 |

## 앱 폴더의 AGENTS.md는 실행 명령이 생길 때 만든다

지금은 루트에만 `AGENTS.md`가 있다. 루트 `AGENTS.md`는 모든 에이전트 세션에 들어간다. 앱 폴더의 `AGENTS.md`는 에이전트가 그 폴더의 파일을 읽을 때나 그 폴더에서 세션을 시작할 때 들어간다.

앱에 실행 명령과 테스트 명령이 생기면 그 앱 폴더에 `AGENTS.md`를 만든다. 앱 README에 없는 내용만 적는다.

- 보고하기 전에 돌릴 테스트 명령
- `generated/` 폴더를 다시 만드는 명령
- 그 앱에서 에이전트가 자주 틀리는 지점

앱의 책임 경계와 인터페이스는 앱 README에만 둔다. 같은 규칙을 두 파일에 적지 않는다.
