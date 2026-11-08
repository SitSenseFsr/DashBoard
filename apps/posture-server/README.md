# posture-server

FastAPI 서버. `seat-firmware`가 보낸 프레임을 받아 착석 여부와 자세를 판단하고, 지속시간과 알림을 관리하며, SQLite에 저장한다. `dashboard`에 REST와 WebSocket을 제공하고, `posture-eval`에 CLI를 제공한다.

PC에서 실행한다. `seat-firmware`가 올라간 ESP32는 USB 시리얼로 이 PC에 연결한다. 요구사항 명세서가 적은 Raspberry Pi는 쓰지 않는다.

## 책임 경계

이 앱이 하는 일:

- 프레임 수신과 검증, 1초 중앙값 집계, 0~1 정규화, 착석 판단.
- Calibration(30초씩 3회)과 개인 Baseline 생성.
- 압력 특징값 f1~f5와 Baseline 대비 변화량 계산, 입력 구성 A, B, C 생성.
- 모델 추론, 최근 5회 다수결 안정화.
- 기준 자세 이탈 지속시간 측정과 알림 판단, 진동 명령 송신.
- 자세 분류 체계의 원본 정의. 다른 앱은 이 정의를 따른다.

이 앱이 하지 않는 일:

- 모델 학습과 모델 비교. `posture-eval`이 맡는다.
- 화면 표시. `dashboard`가 맡는다.

## 공개 인터페이스

| 인터페이스 | 쓰는 앱 | 명세 위치 |
| --- | --- | --- |
| REST API(OpenAPI) | `dashboard` | 코드에서 생성 |
| WebSocket 실시간 스트림 | `dashboard` | `contracts/` |
| `export-features` CLI. 원본 프레임과 54차원 특징을 내보낸다 | `posture-eval` | `contracts/` |
| `replay` CLI. 저장된 세션을 다시 분석해 초 단위 판단과 알림을 내보낸다 | `posture-eval` | `contracts/` |
| 모델 아티팩트 형식. 이 앱이 읽을 수 있는 형식을 정의한다 | `posture-eval`이 생성 | `contracts/` |

이 앱이 쓰는 외부 인터페이스는 `seat-firmware`의 시리얼 프로토콜 하나다.

요구사항 명세서의 기능을 세부 기능으로 나누고 화면과 인터페이스에 대응시킨 표는 [contracts/features.md](contracts/features.md)에 있다. REST API는 이 표를 바탕으로 명세 초안을 정한 뒤 코드로 만든다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `contracts/` | 이 앱이 공개하는 형식의 명세 |
| `seeds/` | SensorLayout 초기값. 센서 ID, 좌판 또는 등받이, 좌우, 전후, 좌표 |
| `src/posture_server/sensors/` | 센서 ID, 프레임 타입, 1초 집계, 정규화, 착석 판단 |
| `src/posture_server/baseline/` | Calibration 절차, 센서와 특징값의 평균과 표준편차, 활성 Baseline |
| `src/posture_server/features/` | f1~f5, 변화량, 입력 구성 A, B, C |
| `src/posture_server/posture/` | 자세 분류 체계, 모델 로드와 추론, 다수결 안정화 |
| `src/posture_server/episodes/` | 이탈 지속시간과 알림 상태 머신. PostureEpisode와 AlertEvent를 만든다 |
| `src/posture_server/sessions/` | 세션 수명주기. calibration, 측정, 학습 데이터 수집 |
| `src/posture_server/adapters/serial/` | 프레임 파싱과 검증, 재연결, 진동 명령 송신, 녹화 파일 재생 |
| `src/posture_server/adapters/mock/` | 하드웨어 없이 쓰는 합성 프레임 생성기(`serve --source mock`) |
| `src/posture_server/adapters/db/` | SQLite 스키마, 마이그레이션, 조회 |
| `src/posture_server/adapters/http/` | REST 라우터, WebSocket, 요청과 응답 스키마 |
| `src/posture_server/cli/` | `serve`, `replay`, `export-features`, `simulate` |
| `tests/` | 테스트 |

도메인 폴더(`sensors/`부터 `sessions/`까지)는 FastAPI와 SQLite를 import하지 않는다. 외부 입력 검증은 `adapters/`에서만 한다.

## 실행 방법

[uv](https://docs.astral.sh/uv/)를 쓴다. 명령은 이 폴더에서 실행한다.

```bash
uv sync                                    # 의존성 설치(.venv 생성)
uv run posture-server serve --source mock  # 하드웨어 없이 합성 프레임으로 실행
uv run posture-server serve                # ESP32 시리얼 포트 자동 탐지(USB 10C4:EA60)
uv run pytest                              # 테스트
uv run ruff check .                        # 린트
```

- 서버는 `http://127.0.0.1:8000`에서 `GET /health`와 `WS /ws/live`(`contracts/ws-live.md`)를 연다.
- 포트를 직접 지정하려면 `--serial-port /dev/cu.usbserial-0001`(Windows는 `COM5`)을 붙인다. 다른 옵션은 `uv run posture-server serve --help`에 있다.
- 지금 구현된 범위는 프레임 중계, 1초 집계, 자동 세션과 1초 기록 저장까지다. `second.back`, `second.posture`, `second.alert`는 `null`이다.
- 기본으로 `data/sitsense.db`에 저장한다. `--db <파일>`로 위치를 바꾸고, `--no-db`면 저장하지 않는다. `.db` 파일은 커밋하지 않는다(`.gitignore`).

## DB

`src/posture_server/adapters/db/schema.sql`이 원본이다. 상세설계서 5.1의 9개 테이블을 만든다. 표준 라이브러리 `sqlite3`만 쓰고, 스키마 버전은 `PRAGMA user_version`으로 관리한다.

지금 채우는 테이블과 시점:

| 테이블 | 언제 |
| --- | --- |
| `user` | 처음 실행할 때 `기본 사용자`(id 1) 하나를 만든다. 사용자 관리는 다음 단계다 |
| `sensor_layout` | 실행할 때마다 `seeds/sensor_layout.json`을 그대로 옮긴다 |
| `session` | 착석하면 시작, 자리를 `--away-timeout`초(기본 30) 넘게 비우면 종료. 종료 시각은 마지막으로 앉아 있던 초의 끝이다. 서버를 끄면 열린 세션을 닫고, 비정상 종료로 남은 세션은 다음 실행 때 마지막 기록 시각으로 닫는다 |
| `sensor_frame`, `sensor_value`, `posture_record` | 세션이 열려 있는 동안 1초마다 한 묶음. 잠깐 일어난 초도 `is_seated = 0`으로 남긴다 |

`baseline`, `posture_episode`, `alert_event`는 테이블만 있고 아직 채우지 않는다.

설계서와 다르게 정한 것:

- 시간은 UTC ISO 8601 문자열(`2026-11-08T03:12:45.000Z`)로 저장한다.
- `sensor_frame.seq`는 ESP32 순번이 아니라 서버가 매기는 1초 순번이다. 20Hz 수신 누락은 새로 더한 `frame_count`(그 1초에 집계한 프레임 수)로 본다.
- `sensor_value.raw_value`는 20Hz 원시값이 아니라 1초 중앙값이다. 연결된 좌판 센서 16개만 저장한다.
- `posture_record`는 표(p26)대로 `frame_id`로 프레임에 1:1 연결한다. ERD 그림(p23)의 `session_id`, `recorded_at`은 쓰지 않는다.
- `lr_ratio`, `fb_ratio`는 `second.balance`와 같은 f1, f2(-1~1)다. `seat_back_ratio`, `posture`, `confidence`는 아직 `NULL`이다.
- `sensor_layout`에 `channel` 열을 더했다.
- `session.mode`는 `normal`(일반 측정)과 `calibration`을 쓴다. 지금은 `normal`만 만든다.
- 위 표의 `simulate`는 당분간 `serve --source mock`이 대신한다. 녹화 파일 재생은 아직 없다.

## 열린 결정

- 자세 분류 체계. 요구사항 명세서는 자리 비움을 포함해 7가지, 상세설계서 4.1은 P0~P5 6가지를 쓴다.
- `dashboard` 정적 빌드를 이 서버가 서빙할지 여부.
- 학습 데이터 수집 세션을 나타내는 `Session.mode` 값. 일반 측정은 `normal`, Calibration은 `calibration`으로 정했다.
- 세션을 끝내는 자리 비움 시간(지금 30초)과, 착석 판단 흔들림(이슈 #12) 때문에 세션이 쪼개지지 않는지.
- 사용자 구분 방식. 로그인, 지금 앉은 사람 고르기, 의자마다 한 명 중 무엇으로 할지 두 문서 모두 정하지 않았다.
- 알림 기준. 명세서 기능 7-3은 같은 자세가 이어질 때, 상세설계서 4.4.2는 P1~P5 이탈을 합친 시간을 쓴다.
- 좌우·앞뒤 값 표기. 명세서 기능 4는 0~1 비율, 상세설계서 3.4.1은 −1~1 차이(f1, f2)를 쓴다.
- 중복 알림 간격. 상세설계서 6.4가 시험 항목으로 두지만 값과 설정 위치가 없다.
- 분석을 실행하는 장치. 명세서 1.3과 상세설계서 5.1은 Raspberry Pi, 상세설계서 4.3과 6.1은 PC다.
