<img src="assets/icon.svg" width="64" height="64" alt="">

# andante

SitSense 스마트 의자 프로젝트의 모노레포다. 의자 좌판과 등받이의 FSR 압력센서 22개로 착석 자세를 분류하고, 기준 자세에서 벗어난 상태가 일정 시간 이어지면 진동이나 웹 대시보드로 알린다.

## 영상으로 보기

<img src="assets/dashboard-live.gif" width="840" alt="대시보드 실시간 화면. 센서 값이 바뀌면 3D 아바타가 기울고 지금 자세 카드의 문구가 바뀐다">

대시보드 실시간 화면. 좌판 센서 값(오른쪽 아래)이 바뀌면 3D 아바타가 따라 기울고, "지금 자세" 카드가 자세와 고칠 방법을 알려 준다. 서버의 샘플 착석자(`--source mock`, 13개 배치)로 찍었고 실제 센서 값이 아니다.

<img src="assets/fsr-sensor-test.gif" width="360" alt="브레드보드에 연결한 FSR 센서를 손가락으로 누르자 노트북 터미널의 측정값이 바뀌는 모습">

FSR 센서 시험(2026-11-03). 센서를 손가락으로 누르면 노트북 터미널의 측정값이 바뀐다.

## 사진으로 보기

<img src="assets/chair-dashboard-live.jpg" width="410" alt="센서를 깐 의자에 다리를 꼬고 앉은 사람과, 책상 위 노트북의 대시보드에서 같은 자세로 다리를 꼰 3D 아바타"> <img src="assets/seat13-sensors.jpg" width="410" alt="의자 좌판 위 흰 폼에 붙인 정사각형 FSR 센서 13개. 뒤쪽에 3개, 왼쪽과 오른쪽에 4개씩, 가운데에 2개가 있다">

왼쪽은 실제 의자에 앉아 본 모습이다. 다리를 꼬고 앉으면 대시보드의 아바타가 같은 자세가 되고 "지금 자세" 카드가 다리 꼬기를 알린다. 오른쪽은 좌판의 FSR 센서 13개 배치다. 의자 앞에서 내려다본 모습이고 위가 등받이 쪽이다. 배치와 채널 번호는 [`apps/posture-server`](apps/posture-server/README.md)에 있다.

<img src="assets/chair-wiring-back.jpg" width="410" alt="의자 뒤 벤치에 놓인 브레드보드. 여러 색 점퍼선이 의자 좌판 쪽으로 이어진다"> <img src="assets/breadboard-wiring.jpg" width="410" alt="브레드보드 배선을 가까이에서 본 모습. ESP32 보드와 MUX 모듈, 풀다운 저항, 센서로 가는 점퍼선이 보인다">

왼쪽은 의자 뒤에 둔 측정 회로이고 좌판 센서의 선이 의자 옆으로 내려와 브레드보드에 꽂힌다. 오른쪽은 브레드보드를 가까이에서 본 모습이다. ESP32와 MUX 모듈, 센서마다 하나씩 단 풀다운 저항이 있다. 회로는 [`apps/seat-firmware`](apps/seat-firmware/README.md)에 적혀 있다.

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
