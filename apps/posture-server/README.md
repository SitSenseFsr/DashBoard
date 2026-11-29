# posture-server

FastAPI 서버. `seat-firmware`가 보낸 프레임을 받아 착석 여부와 자세를 판단하고, 지속시간과 알림을 관리하며, SQLite에 저장한다. `dashboard`에 REST와 WebSocket을 제공하고, `posture-eval`에 CLI를 제공한다.

PC에서 실행한다. `seat-firmware`가 올라간 ESP32는 USB 시리얼로 이 PC에 연결한다. 요구사항 명세서가 적은 Raspberry Pi는 쓰지 않는다.

## 책임 경계

이 앱이 하는 일:

- 프레임 수신과 검증, 1초 중앙값 집계, 0~1 정규화, 착석 판단.
- FSR 접촉 불량 처리(`sensors/dropout.py`, #85): 다른 좌판 채널의 절반 이상이 눌려 있는데 한 채널만 정확히 0이면 접촉 불량으로 보고 중앙값에서 뺀다. 1초 동안 유효값이 절반에 못 미치면 그 채널을 `second.missing`에 적고, 직전 유효값을 최대 2초 이어 쓴 뒤 0으로 둔다. 일어나지 않고 자세를 바꿔 실제로 힘이 빠진 채널도 접촉 불량과 구분되지 않아, 그 2초 동안은 이전 자세의 값으로 남는다. 모든 채널이 0인 빈 의자는 그대로다. `serve`와 `collect`에 적용되고, `import-raw`도 구간마다 같은 처리를 거친다.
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
| REST API(OpenAPI) | `dashboard` | 코드에서 생성. `uv run posture-server openapi`가 `contracts/openapi.json`을 쓴다 |
| WebSocket 실시간 스트림 | `dashboard` | [contracts/ws-live.md](contracts/ws-live.md) |
| `collect` CLI. 자세 라벨을 붙여 특징 CSV와 manifest를 쓴다 | `posture-eval` | [contracts/training-data.md](contracts/training-data.md) |
| `import-raw` CLI. 측정 CSV(1초 중앙값)를 같은 학습 데이터 형식으로 바꾼다 | `posture-eval` | [contracts/measured-seconds.md](contracts/measured-seconds.md), [contracts/training-data.md](contracts/training-data.md) |
| `export-features` CLI. 원본 프레임과 54차원 특징을 내보낸다. 아직 없다 | `posture-eval` | — |
| `replay` CLI. 저장된 세션을 다시 분석해 초 단위 판단과 알림을 내보낸다. 아직 없다 | `posture-eval` | — |
| 모델 아티팩트 형식. 이 앱이 읽을 수 있는 형식을 정의한다 | `posture-eval`이 생성 | [contracts/model-artifact.md](contracts/model-artifact.md) |

이 앱이 쓰는 외부 인터페이스는 `seat-firmware`의 시리얼 프로토콜 하나다.

요구사항 명세서의 기능을 세부 기능으로 나누고 화면과 인터페이스에 대응시킨 표는 [contracts/features.md](contracts/features.md)에 있다. REST API는 이 표를 바탕으로 명세 초안을 정한 뒤 코드로 만든다.

### REST API

경로 앞에 `/api`를 붙인다. 오류는 모두 `{ "code": "...", "message": "..." }`로 돌려준다. JSON 필드는 camelCase다.

| 경로 | 하는 일 |
| --- | --- |
| `GET/POST /api/users`, `PATCH/DELETE /api/users/{id}` | 프로필 목록, 추가, 이름 바꾸기, 삭제. 비밀번호 없는 프로필이다. 삭제하면 그 사용자의 Baseline·세션·자세·알림 기록도 모두 지우고, 지금 쓰는 프로필과 마지막 프로필은 지울 수 없다(409) |
| `GET/PUT /api/active-user` | 지금 의자에 앉은 사용자. 바꾸면 열린 세션을 닫고 `hello`를 다시 보낸다 |
| `POST /api/active-user/confirm` | 재착석 확인("맞아요"). 10분 넘게 비웠다가 앉거나 서버를 켠 뒤 처음 앉으면 `hello.confirm.pending`이 켜지고, 확인하기 전에는 판정과 기록을 하지 않는다 |
| `GET/PATCH /api/users/{id}/settings` | 지속 판단 시간(`thresholdSec`, 5~600)과 알림 방식(`alertMethod`) |
| `POST /api/calibrations`, `GET /api/calibrations/current`, `DELETE /api/calibrations/{id}` | 지금 앉은 사용자의 Calibration 시작, 상태, 취소. 진행 상황은 WS `calibration` 메시지로도 온다 |
| `GET /api/users/{id}/baselines`, `GET /api/users/{id}/baselines/active`, `POST /api/baselines/{id}/activate` | Baseline 이력, 사용 중인 것, 이전 것 다시 쓰기 |
| `GET /api/alerts?userId=&from=&to=` | 알림 이력 |
| `GET /api/models`, `PUT /api/active-model` | 자세를 판단할 분류기 목록(규칙과 `--models-dir`의 학습 모델)과 바꾸기. 바꾸면 다수결을 다시 모으고 `hello`를 다시 보낸다 |
| `POST /api/mock/stand`, `POST /api/mock/lean` | `--source mock`에서만. 합성 착석자를 일으키거나 한쪽으로 기울인다. 하드웨어 없이 Calibration과 알림을 시험할 때 쓴다. mock 소스에서 Calibration을 시작하면 그때부터 합성 착석자의 흔들림이 1/5로 줄어든다(기준 자세로 앉은 것처럼). 기울이기가 끝나면 이 자세로 돌아온다 |

## 폴더

| 경로 | 내용 |
| --- | --- |
| `contracts/` | 이 앱이 공개하는 형식의 명세 |
| `seeds/` | SensorLayout 초기값. 센서 ID, 좌판 또는 등받이, 좌우, 전후, 좌표 |
| `src/posture_server/sensors/` | 센서 ID, 프레임 타입, 1초 집계, 정규화, 착석 판단, 접촉 불량(0) 처리 |
| `src/posture_server/baseline/` | Calibration 절차, 센서와 특징값의 평균과 표준편차, 활성 Baseline |
| `src/posture_server/features/` | f1~f5, 변화량, 입력 구성 A, B, C |
| `src/posture_server/posture/` | 자세 분류 체계, 모델 로드와 추론, 다수결 안정화 |
| `src/posture_server/episodes/` | 이탈 지속시간과 알림 상태 머신. PostureEpisode와 AlertEvent를 만든다 |
| `src/posture_server/sessions/` | 세션 수명주기(`tracker.py`)와 1초마다의 작업 순서(`monitor.py`: 세션, Calibration, 자세 판단, 알림, 저장) |
| `src/posture_server/adapters/serial/` | 프레임 파싱과 검증, 재연결, 진동 명령 송신, 녹화 파일 재생 |
| `src/posture_server/adapters/mock/` | 하드웨어 없이 쓰는 합성 프레임 생성기(`serve --source mock`) |
| `src/posture_server/adapters/measured/` | 측정 CSV 읽기와 검증(`reader.py`), 그 파일을 20Hz 프레임으로 재생하는 소스(`replay.py`, `serve --source replay`) |
| `src/posture_server/adapters/db/` | SQLite 스키마, 마이그레이션, 조회 |
| `src/posture_server/adapters/http/` | REST 라우터, WebSocket, 요청과 응답 스키마 |
| `src/posture_server/collect/` | `collect` 명령의 수집 절차(`protocol.py`), 진행(`runner.py`), CSV와 manifest 쓰기(`output.py`), 측정 CSV 변환(`raw_import.py`) |
| `src/posture_server/cli/` | `serve`, `collect`, `import-raw`, `openapi`. `replay`, `export-features`, `simulate`는 아직 없다 |
| `tests/` | 테스트 |

도메인 폴더(`sensors/`부터 `sessions/`까지)는 FastAPI와 SQLite를 import하지 않는다. 외부 입력 검증은 `adapters/`에서만 한다.

## 실행 방법

[uv](https://docs.astral.sh/uv/)를 쓴다. 명령은 이 폴더에서 실행한다.

```bash
uv sync                                    # 의존성 설치(.venv 생성)
uv run posture-server serve --source mock  # 하드웨어 없이 합성 프레임으로 실행
uv run posture-server serve                # ESP32 시리얼 포트 자동 탐지(USB 10C4:EA60)
uv run posture-server serve --models-dir <모델 폴더>            # 학습 모델을 읽어 대시보드에서 고를 수 있게 한다
uv run posture-server serve --source replay --replay-file <측정 CSV> --models-dir <모델 폴더>   # 측정 CSV 재생
uv run posture-server import-raw <출력 폴더> <측정 CSV>...       # 측정 CSV를 posture-eval 학습 데이터로
uv run pytest                              # 테스트
uv run ruff check .                        # 린트
```

- 서버는 `http://127.0.0.1:8000`에서 `GET /health`, `WS /ws/live`(`contracts/ws-live.md`), REST `/api`(`contracts/openapi.json`, 실행 중에는 `/docs`)를 연다.
- 포트를 직접 지정하려면 `--serial-port /dev/cu.usbserial-0001`(Windows는 `COM5`)을 붙인다. 다른 옵션은 `uv run posture-server serve --help`에 있다.
- 지금 구현된 범위: 프레임 중계, 1초 집계, 자동 세션과 1초 기록 저장, 프로필, Calibration과 Baseline, Baseline 대비 규칙 자세 판단, 5회 다수결, 이탈 지속시간, 대시보드 알림과 알림 이력. `second.back`은 `null`이다.
- 착석 판단(`second.seated`)은 센서 노이즈를 견디게 디바운스한다(`src/posture_server/sensors/presence.py`). 1초 프레임의 25% 이상에서 50을 넘은 채널을 눌림으로 보고, 눌린 채널이 `--seated-min-channels`(기본 1)개 이상이며 그 채널들의 눌린 값 중앙값 합(0~1씩)이 `--seated-total-min`(기본 0.6) 이상이면 "앉은 것처럼 보이는 1초"다. 접촉이 깜빡여 1초 중앙값이 0이 되는 센서도 눌림으로 센다. 이런 1초가 `--seated-enter-s`(기본 2)번 이어져야 앉음, 아닌 1초가 `--seated-leave-s`(기본 3)번 이어져야 자리 비움이 된다. 빈 의자에서 한 프레임 튀는 노이즈나, 앉아 있는데 값이 잠깐 0으로 끊기는 것으로는 상태가 바뀌지 않는다.
- 첫 실제 방석은 배선 순서가 기본 배치와 달라 `--layout seeds/sensor_layout_cushion.json`으로 띄운다(앉은 사람 기준: 앞줄 `C6 C7 C14 C15` … 뒷줄 `C0 C1 C8 C9`, C0~C7이 왼쪽). 배치를 바꾸면 기준 자세(Baseline)를 다시 잰다.
- 좌판 13개 배치(2026-11-24)는 `--layout seeds/sensor_layout_seat13.json`으로 띄운다. 5×5 격자에서 센서가 있는 칸만 적었고 C10, C13, C15는 쓰지 않는다(가운데 자리는 처음에 C10이었다가 C14로 바꿨다). 의자 정면에서 본 모습(위 = 뒤, 왼쪽 = 앉은 사람의 오른쪽)은 다음과 같다.

  ```text
         C3  C1  C0
    C8              C5
    C9      C14     C2
    C11             C4
    C12     C6      C7
  ```

  - 가운데 열(C1, C14, C6)은 좌우 균형(f1)에, 가운데 줄(C9, C14, C2)은 앞뒤 균형(f2)에 넣지 않는다.
  - 학습 모델은 4×4(S01~S16)로 학습되어 이 배치에서는 쓸 수 없다. `--models-dir` 없이 띄운다.
  - 4×4로 돌아가려면 `--layout seeds/sensor_layout_cushion.json`으로 다시 띄운다. 4×4만 있던 코드는 git 태그 `layout-4x4`에 있다.
- 대시보드를 localhost:3000 밖의 주소(예: 임시 공개 터널)에서 열면 `POSTURE_SERVER_CORS_ORIGINS=https://대시보드주소`(쉼표로 여럿)를 주고 서버를 띄운다.
- 기본으로 `data/sitsense.db`에 저장한다. `--db <파일>`로 위치를 바꾸고, `--no-db`면 메모리에만 두고 끄면 사라진다. `.db` 파일은 커밋하지 않는다(`.gitignore`).
- REST API를 바꾸면 `uv run posture-server openapi`로 `contracts/openapi.json`을 다시 만들고, `dashboard`에서 타입을 다시 생성한다.

### 자세 판단과 알림

1. Baseline이 없으면 판단하지 않는다(`second.posture`, `second.alert`가 `null`). 대시보드는 Calibration을 안내한다.
2. 1초마다 Baseline 대비 f1(좌우), f2(앞뒤) 변화량을 본다(`posture/rules.py`). 허용 폭은 `max(0.15, 3 × Baseline 표준편차)`다. 둘 다 허용 폭 안이면 P0, 넘으면 더 많이 넘은 쪽으로 P1(앞), P2(뒤), P3(왼쪽), P4(오른쪽)다. P5는 등받이가 없어서 내지 않는다.
3. 최근 유효 판단 5개의 다수결로 확정한다(상세설계서 4.3.2). 동률이면 이전 확정을 유지한다.
4. P1~P5가 이어진 시간을 센다. 사용자의 `thresholdSec`(기본 30초)에 닿으면 알림을 한 번 켠다. P0으로 돌아오거나 자리를 비우면 끈다(상세설계서 4.4).
5. 같은 자세가 이어진 구간을 `posture_episode`에, 알림을 `alert_event`에 저장한다.

2번의 규칙 대신 학습 모델로 판단할 수 있다. `--models-dir`로 `posture-eval export`가 만든 폴더들을 읽고, 대시보드나 `PUT /api/active-model`로 고른다([contracts/model-artifact.md](contracts/model-artifact.md)). 3~5번은 어느 분류기든 같다. 그 1초의 판단과 자세별 확률은 `second.inference`로 나간다. 기본은 규칙이다.

`--source replay`는 측정 CSV를 20Hz 프레임으로 재생한다. 참가자마다 기준 자세부터 자세 id 순서로, 구간마다 `--replay-hold`번(기본 2) 이어서 재생하고, 참가자 사이에 4초 동안 의자를 비운다. 참가자가 바뀌면 지금 프로필 이름을 그 참가자 ID로 바꾸고 그 참가자의 Baseline을 쓴다. 프로필을 고쳐 쓰므로 재생할 때는 항상 메모리 DB를 쓴다(`--db`를 무시한다). 그 1초의 참가자와 정답 자세는 `second.replay`로 나간다.

규칙은 `posture-eval`의 학습 모델을 고르기 전까지 쓰는 임시 판단이다. 진동 알림은 펌웨어 명령 형식이 정해지지 않아 보내지 않는다. 알림 방식이 `vibration`이어도 대시보드에만 표시하고 로그를 남긴다.

## DB

`src/posture_server/adapters/db/schema.sql`이 원본이다. 상세설계서 5.1의 9개 테이블을 만든다. 표준 라이브러리 `sqlite3`만 쓰고, 스키마 버전은 `PRAGMA user_version`으로 관리한다.

지금 채우는 테이블과 시점:

| 테이블 | 언제 |
| --- | --- |
| `user` | 사용자가 하나도 없을 때만(처음 실행) `기본 사용자`(id 1)를 만든다. 지운 프로필은 다시 만들지 않는다. 프로필은 REST로 추가한다 |
| `app_setting` | 지금 앉은 사용자 id(`active_user_id`)와 고른 분류기 id(`active_model_id`). 설계서에 없는 테이블이다 |
| `baseline` | Calibration이 끝날 때 새 행. 그 사용자의 다른 Baseline은 `is_active = 0`이 된다 |
| `posture_episode` | 확정된 자세가 바뀔 때마다 한 구간. `change_type`은 지속 판단 시간 이상이면 `sustained`, 짧으면 `transient`, P0이면 `NULL` |
| `alert_event` | 알림이 켜질 때 `raised`, 꺼질 때 `resolved`와 `resolved_at` |
| `sensor_layout` | 실행할 때마다 `seeds/sensor_layout.json`을 그대로 옮긴다 |
| `session` | 착석하면 시작, 자리를 `--away-timeout`초(기본 30) 넘게 비우면 종료. 종료 시각은 마지막으로 앉아 있던 초의 끝이다. 서버를 끄면 열린 세션을 닫고, 비정상 종료로 남은 세션은 다음 실행 때 마지막 기록 시각으로 닫는다 |
| `sensor_frame`, `sensor_value`, `posture_record` | 세션이 열려 있는 동안 1초마다 한 묶음. 잠깐 일어난 초도 `is_seated = 0`으로 남긴다 |

설계서와 다르게 정한 것:

- 시간은 UTC ISO 8601 문자열(`2026-11-08T03:12:45.000Z`)로 저장한다.
- `sensor_frame.seq`는 ESP32 순번이 아니라 서버가 매기는 1초 순번이다. 20Hz 수신 누락은 새로 더한 `frame_count`(그 1초에 집계한 프레임 수)로 본다.
- `sensor_value.raw_value`는 20Hz 원시값이 아니라 1초 중앙값이다. 연결된 좌판 센서 16개만 저장한다.
- `posture_record`는 표(p26)대로 `frame_id`로 프레임에 1:1 연결한다. ERD 그림(p23)의 `session_id`, `recorded_at`은 쓰지 않는다.
- `lr_ratio`, `fb_ratio`는 `second.balance`와 같은 f1, f2(-1~1)다. `posture`는 확정된 자세이고, 확정 전이면 `NULL`이다. `seat_back_ratio`, `confidence`는 아직 `NULL`이다.
- `baseline.sensor_mean`, `sensor_std`는 0~1 정규화 값의 JSON이다. 연결된 좌판 센서 16개만 담는다. 표본 표준편차가 아니라 설계서 3.3.2 식대로 1/N이다.
- `sensor_layout`에 `channel` 열을 더했다.
- `session.mode`는 `normal`(일반 측정)과 `calibration`을 쓴다. Calibration을 시작하거나 끝내면, 사용자를 바꾸면 열린 세션을 닫고 다음 착석에서 새 세션을 연다.
- 위 표의 `simulate`는 당분간 `serve --source mock`이 대신한다. 측정 CSV 재생은 `serve --source replay`다. 시리얼 녹화 파일 재생은 아직 없다.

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
