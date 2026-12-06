# posture-eval

자세 분류 모델을 학습하고 평가하는 실험 앱. 요구사항 명세서 성능 4와 상세설계서 4.2, 6.2~6.4의 실험을 실행하고, 선정한 모델을 `posture-server`가 읽는 형식으로 내보낸다.

## 책임 경계

이 앱이 하는 일:

- 데이터셋 관리. 참가자, 세션, 자세 라벨을 `datasets/manifest.yaml`에 기록한다.
- 참가자 단위 분할. Leave-One-Subject-Out과 독립 참가자 홀드아웃.
- 모델 비교. SVM, KNN, Decision Tree, Random Forest, Logistic Regression을 입력 구성 A, B, C와 조합한다.
- 지표 계산. Accuracy, Macro F1, Precision, Recall, 혼동행렬, 불필요한 알림 횟수.
- Baseline 적용 전후, 지속시간 필터 적용 전후, 센서 배치별 비교.
- 측정 CSV의 몸무게 증강(`augment`). 한 사람의 측정을 다른 몸무게에서 나올 법한 값으로 바꿔 학습 데이터를 늘린다. 학습에만 쓰고 평가에는 쓰지 않는다.

이 앱이 하지 않는 일:

- 특징값 계산, 다수결 안정화, 알림 판단을 다시 구현하지 않는다. 이 값들은 `posture-server`의 `export-features`와 `replay` CLI 출력에서 얻는다. 그래야 실제로 배포되는 파이프라인을 평가한다.

## 공개 인터페이스

- 대시보드 결과 파일. `seat13-report`가 쓰는 JSON(`dashboard/src/features/model/seat13Eval.json`). 대시보드 분류 모델 화면이 읽는다. 아래 "대시보드 결과 파일" 절.
- 모델 아티팩트. `artifacts/`에 모델과 메타데이터를 둔다. 메타데이터에는 입력 구성, 특징 스키마 버전, scikit-learn 버전, 클래스 목록이 들어간다. 형식은 `posture-server/contracts/`의 명세를 따른다.

이 앱이 쓰는 외부 인터페이스는 `posture-server`의 `collect`, `import-raw` CLI가 쓰는 학습 데이터 파일(`posture-server/contracts/training-data.md`)과 측정 CSV 형식(`posture-server/contracts/measured-seconds.md`)이다. `export-features`와 `replay` CLI는 아직 없다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `datasets/` | `manifest.yaml`(익명 참가자 ID, 세션 ID, 자세 라벨, 파일 해시). 원본 export는 `datasets/raw/`에 두고 커밋하지 않는다. `datasets/raw/`는 export할 때 만든다 |
| `protocols/` | 실험 정의. model-comparison, baseline-effect, duration-filter, sensor-layout |
| `src/posture_eval/data/` | `manifest.yaml`과 특징 CSV 읽기, 입력 구성 A, B, C의 열 선택 |
| `src/posture_eval/splits/` | 참가자 단위 분할 |
| `src/posture_eval/models/` | 비교할 분류 모델 정의 |
| `src/posture_eval/augment/` | 측정 CSV의 몸무게 증강 |
| `src/posture_eval/seat13.py` | 13개 배치 좌판 녹화 읽기, 학습용 증강, 참가자별 시험 |
| `src/posture_eval/seat13_report.py` | `seat13` 결과를 대시보드용 JSON 하나로 모으기(`seat13-report`) |
| `src/posture_eval/metrics/` | 평가 지표 |
| `src/posture_eval/runner/` | 실험 실행, 모델 아티팩트 저장, CLI |
| `artifacts/` | 선정한 모델과 메타데이터 |
| `runs/` | 실행별 결과. 실험을 실행할 때 만들고, 커밋하지 않는다 |
| `tests/` | 테스트 |

## 데이터 취급

참가자 데이터는 실명 대신 익명 ID로 기록한다. 원본 측정값(`datasets/raw/`)과 실행 결과(`runs/`)는 git에 올리지 않는다.

## 입력 파일 형식

`posture-server`의 `collect`와 `import-raw`가 이 형식으로 쓴다. 서버 쪽 정의는 `posture-server/contracts/training-data.md`다.

`datasets/manifest.yaml`: 수집 세션 하나(참가자 × 자세 × 회차)마다 한 항목.

```yaml
version: 1
sessions:
  - session_id: U01-P0-1
    subject_id: U01          # 익명 ID
    label: P0                # P0~P5
    file: raw/U01-P0-1.csv   # manifest 기준 상대 경로
    sha256: <파일 해시>       # 있으면 읽을 때 검증한다
```

특징 CSV: 1초에 한 행. 이 앱은 값을 다시 계산하지 않고 열 이름으로 고르기만 한다.

| 열 | 내용 | 입력 구성 |
| --- | --- | --- |
| `t_ms` | 시각(참고용) | 사용 안 함 |
| `x_S01`~`x_S16`, `x_B01`~`x_B06` | 정규화한 센서값(0~1) | A, C |
| `f1`~`f5` | 압력 특징값 | A, C |
| `d_S01`~`d_B06` | Baseline 대비 센서 변화량 | B, C |
| `df1`~`df5` | Baseline 대비 특징 변화량 | B, C |

- 값이 전부 비어 있는 열은 자동으로 뺀다. 등받이가 없으면 `x_B*`, `d_B*`, `f3`~`f5`, `df3`~`df5`를 비워 두면 좌판 16개만으로 학습한다(A는 18차원, B는 18차원, C는 36차원).
- 일부만 비어 있는 열은 오류다.

## 실행 방법

[uv](https://docs.astral.sh/uv/)를 쓴다. 명령은 이 폴더에서 실행한다.

```bash
uv sync                                                  # 의존성 설치(.venv 생성)
uv run pytest                                            # 테스트
uv run ruff check .                                      # 린트
uv run posture-eval run protocols/model-comparison.yaml  # 입력 구성 x 모델 비교
uv run posture-eval export --input-config C --model random_forest --out artifacts/<이름>
uv run posture-eval export --input-config B --model all --out artifacts/models --exclude-subject U07   # 5종을 한 번에
```

- `run`은 `datasets/manifest.yaml`을 읽고 `runs/<시각>/`에 `results.csv`(Macro F1 순)와 `details.json`(자세별 지표, 혼동행렬, 참가자별 결과)을 쓴다. 다른 경로는 `--manifest`, `--runs-dir`로 지정한다.
- `export`는 전체 데이터로 모델 하나를 학습해 `model.joblib`과 `meta.json`(입력 열 순서, 클래스, scikit-learn 버전, 학습 참가자)을 쓴다. 평가에 쓸 참가자는 `--exclude-subject U07`로 뺀다.
- 뺀 참가자 가운데 측정한 참가자가 있으면 `export`가 그 참가자로 모델을 한 번 시험해 `meta.json`의 `evaluation`(정확도, Macro F1, 자세별 재현율, 초 수)에 적는다. `posture-server`가 이 값을 대시보드의 모델 목록에 보여 준다. 증강 참가자는 시험에 넣지 않는다.
- `--model all`은 5종을 모두 내보낸다. 이때 `--out`은 상위 폴더이고 그 아래 `<모델>-<입력 구성>` 폴더가 하나씩 생긴다. `posture-server serve --models-dir`가 읽는 구성이다.
- `protocols/model-comparison.yaml`의 `split`을 `type: holdout`, `test_subjects: [...]`로 바꾸면 독립 참가자 평가가 된다.
- 테스트의 합성 데이터는 테스트 코드 안에서만 만든다. 실제 측정 전에는 `datasets/`가 비어 있어서 `run`은 오류로 끝난다.
- `posture-server`가 읽는 항목은 `posture-server/contracts/model-artifact.md`에 있다. 이슈 #61의 명세가 정해지면 `meta.json`을 그에 맞춘다.

## 몸무게 증강

`augment`는 측정 CSV(ADC 원시값, 1초에 한 줄)를 읽어 같은 형식의 `augmented.csv`와 `augment_meta.json`(참가자별 몸무게, 쓴 설정, 원본 파일 해시)을 쓴다. 특징값은 만들지 않는다. 측정 파일과 똑같이 `posture-server import-raw`를 거쳐 학습 데이터가 된다.

```bash
uv run posture-eval augment <측정 CSV> datasets/raw/aug                      # 45~110kg, 5kg 간격, 몸무게마다 3명
cd ../posture-server
uv run posture-server import-raw ../posture-eval/datasets/raw/set1 <측정 CSV> ../posture-eval/datasets/raw/aug/augmented.csv
cd ../posture-eval
uv run posture-eval run protocols/model-comparison.yaml --manifest datasets/raw/set1/manifest.yaml
uv run posture-eval export --input-config B --model all --manifest datasets/raw/set1/manifest.yaml --out artifacts/models
```

방식(`src/posture_eval/augment/weight.py`):

1. 센서값을 회로 식으로 "부하"로 바꾼다. 회로는 `seat-firmware` README의 3V3 - FSR - 측정점 - 10kΩ - GND이고, 부하 `g = ρa / (1 − ρa)`(`a = ADC / 4095`, `ρ`는 ADC 최대 눈금 ÷ 전원 전압, 기본 0.95)는 센서가 받는 힘에 대략 비례한다.
2. 합성 참가자마다 부하에 다음을 곱한다.
   - 몸무게: `(몸무게 / 기준 몸무게) ^ β`, `β`는 0.5~1.0에서 뽑는다. 무거울수록 닿는 면적도 넓어져 압력이 몸무게에 정비례하지 않는다고 본 것이다.
   - 접촉 수준: 전체에 곱하는 로그정규 값(표준편차 0.35). 방석, 앉는 위치, 센서 접촉에 따른 차이다.
   - 체형: 4×4 격자 위의 완만한 게인, 센서별 작은 게인, 무거울수록 가장자리 센서가 조금 더 눌리는 퍼짐.
3. 구간마다 다시 앉은 차이(작은 게인), 1초마다 작은 잡음을 곱한다.
4. 부하를 다시 센서값으로 바꾸고 4095에서 자른다.

데이터로 알 수 없어 가정으로 둔 것:

- 4095는 포화라 실제 부하를 모른다. 참가자와 채널마다 포화 수준의 1~2.5배 사이에서 한 번 뽑는다.
- 0은 힘이 실리지 않았거나 접촉이 끊긴 것이다. 0은 0으로 두고, 구간과 채널마다 3% 확률로 0 구간을 더 넣는다. 한 측정의 접촉 불량을 모델이 자세 단서로 외우지 않게 하기 위해서다.
- 몸무게와 센서값의 관계(`β`)는 다른 몸무게의 사람으로 맞춰 본 적이 없다.

지켜야 할 것:

- 증강 참가자의 ID는 `AUG-`로 시작한다. `run`은 이 참가자를 시험 참가자로 쓰지 않는다. LOSO에서는 건너뛰고, holdout의 `test_subjects`에 넣으면 오류로 끝난다.
- 증강 데이터로 낸 점수를 모델 성능으로 보고하지 않는다. 성능은 측정한 참가자로만 낸다.
- 출력은 참가자 데이터에서 나온 것이므로 `datasets/raw/` 같은 git 제외 폴더에 둔다.

## 13개 배치 좌판: 증강과 참가자별 시험(`seat13`)

13개 배치 좌판(`posture-server/seeds/sensor_layout_seat13.json`)에서 `/ws/live`를 녹화한 JSONL(frame마다 `_label`)로 바로 학습·시험한다. 코드는 `src/posture_eval/seat13.py`.

```bash
uv run posture-eval seat13 --rec U03=<녹화.jsonl> --rec U04=<녹화.jsonl> ... --rec U10=<녹화.jsonl> \
  --models random_forest --out runs/seat13.json
```

- 라벨: `P0_upright`, `P1_forward`, `P2_back`, `P3_left`, `P4_right`, `cross_R`(오른다리 꼬기, XR), `cross_L`(왼다리 꼬기, XL).
- 표본: 0.5초 창(frame 10개의 중앙값). 특징은 연결된 13채널 값(`x`)과, 그 사람 바른 자세 첫 3초 평균에서 바뀐 양(`d`). 입력 구성 A = `x`, B = `d`, C = 둘 다.
- 한 명을 빼고 나머지로 학습한 뒤 뺀 사람으로 시험한다. 증강은 학습하는 사람에게만 하고, 시험은 언제나 실제 녹화로만 한다.
- `--rec`의 ID는 익명 ID를 쓴다. 녹화 파일과 `runs/`는 커밋하지 않는다.

### 녹화(`seat13-record`)

2026-11-24 녹화(U03~U10)와 같은 방법이다. 자세마다 10초 동안 posture-server `/ws/live`의 `frame`·`second`를 `_label`을 붙여 JSONL 하나에 이어 쓴다.

```bash
uv run seat13-record --subject U11                 # ~/SitSense/recordings/seat13-U11-<날짜>.jsonl
uv run seat13-record --subject U11 --only cross_L   # 한 자세만 다시 재서 같은 파일에 덧붙인다
```

- 먼저 `posture-server serve --source serial`을 켜 둔다(기본 `ws://127.0.0.1:8001/ws/live`). 녹화는 WebSocket만 읽으므로 시리얼 포트를 뺏지 않는다.
- 순서: 바른 자세 → 앞으로 숙이기 → 뒤로 기대기 → 왼쪽 → 오른쪽 → 오른다리 꼬기 → 왼다리 꼬기. 바른 자세 첫 3초가 그 사람의 기준이라 바른 자세를 먼저 잰다.
- 자세마다 Enter → 3초 동안 자세 잡기(저장 안 함) → 10초 측정 → 1초마다 앉음 여부·좌판 합·등받이 C16~C19를 보인다. 프레임이 모자라거나 앉음이 아닌 초가 있으면 알려 주고, `r`로 다시 잴 수 있다.
- 2026-12-01부터 frame은 32채널(C0~C31)이다. `seat13`은 좌판 MUX(C0~C15)만 읽고, 등받이 값은 파일에 남겨 둔다.

증강(학습 데이터에만):

| 방법 | 내용 | 끄기 |
| --- | --- | --- |
| 좌우 대칭 | 배치가 좌우 대칭이라 왼쪽·오른쪽 채널을 바꾸고 라벨도 바꾼다(P3↔P4, XR↔XL) | `--no-mirror` |
| 감도·하중 | 값을 하중으로 바꿔(`augment/weight.py`의 `to_load`) 사람 전체(몸무게·접촉, σ 0.25)와 채널마다(센서 감도·테이프 고정, σ 0.2) 곱한 뒤 다시 값으로 바꾼다. 4095로 잘린 값은 잘린 값의 1~2.5배 하중이었다고 본다. frame마다 ADC 노이즈 σ 20 | `--no-load` |
| 죽은 센서 | 복제본마다 15% 확률로 채널 하나가 내내 0(접촉 불량) | `--no-load`와 같이 꺼짐 |

복제 수는 `--copies`(기본 20, 대칭 전후 각각). 학습하는 사람 한 명의 표본이 140개에서 5,880개가 된다.

### 모델 저장과 실시간 분류(`--save`, `seat13-live`)

`--save`를 주면 시험이 끝난 뒤 `--models`의 첫 모델을 모든 참가자(증강 포함)로 다시 학습해 joblib로 저장한다. 저장 파일에는 모델과 입력 구성, 채널 목록, 창 길이, 기준 frame 수가 들어간다.

```bash
uv run posture-eval seat13 --rec U03=... --rec U10=... --save runs/seat13-rf.joblib
uv run seat13-live runs/seat13-rf.joblib          # posture-server /ws/live (기본 ws://127.0.0.1:8001/ws/live)
```

`seat13-live`(`src/posture_eval/seat13_live.py`)는 터미널에서 돌린다.

- 누가 앉으면(`second.seated`) 1초 뒤부터 3초 동안을 그 사람의 바른 자세 기준으로 잡는다. 학습 데이터와 같은 방식이라, **앉고 처음 4초는 바르게 앉아 있어야 한다.** 기준을 다시 잡으려면 일어났다가 다시 앉는다.
- 그다음 0.5초마다 자세를 판단하고, 최근 3개(1.5초)의 확률 평균이 가장 높은 자세를 보인다. 자세가 바뀔 때 새 줄로 쓴다.
- 대시보드나 서버 판단(`inference`)에는 아직 연결하지 않았다. 서버 적용은 #125.

### 서버로 내보내기(`seat13-export`)

`seat13 --save` 모델을 posture-server 모델 폴더(`model.joblib` + `meta.json`)로 바꾼다. 폴더 이름이 모델 id다.

```bash
uv run posture-eval seat13-export runs/seat13-Cu.joblib --out ~/SitSense/models/Nd-v1 --loso runs/Cu-aug.json --subjects U03,U04,U05
uv run --directory ../posture-server posture-server serve --serial-port /dev/cu.usbserial-0001 \
  --layout seeds/sensor_layout_seat13.json --port-http 8001 --models-dir ~/SitSense/models --model Nd-v3
```

- 열은 서버의 `x_<센서>`(그 1초 중앙값/4095)와 `d_<센서>`(그것 − 그 사용자의 기준 자세 평균)다. 학습의 0.5초 창·바른 자세 첫 3초 기준과 같은 양이라 채널을 센서 id로만 바꿔 붙인다. 서버는 그 사용자의 기준 자세(Calibration)가 있으면 그것을, 없으면 표준 기준 자세(아래)를 쓴다.
- 자세 목록에 다리 꼬기 `XR`·`XL`이 들어간다. 서버는 P1~P5처럼 이탈로 세고, 대시보드는 자세 대신 다리 꼬기로 보인다.
- `--loso`의 한 명 빼고 시험 결과가 `meta.json` `evaluation`(분류 모델 화면의 정확도)이 된다.

### 표준 기준 자세(`seat13-standard-baseline`)

기준 자세를 아직 재지 않은 사람도 모든 모델이 앉자마자 판단하도록, 학습한 사람들의 바른 자세(각자 `P0_upright` 처음 3초 평균)를 센서마다 중앙값으로 모아 `standard-baseline.json`을 만든다. 서버는 모델 폴더에서 이것을 읽어 그 사람의 기준 자세 대신 쓴다(posture-server `contracts/model-artifact.md` "표준 기준 자세"). 자기 기준 자세를 재면 그것이 먼저다.

```bash
uv run posture-eval seat13-standard-baseline --rec U03=<녹화.jsonl> ... --rec U15=<녹화.jsonl> \
  --out ~/SitSense/models/standard-baseline.json \
  --models-dir ~/SitSense/models --test U16=<녹화.jsonl> --test U17=<녹화.jsonl>
```

`--models-dir`를 주면 `d_` 열을 쓰는 모델마다 시험 2명을 표준 기준 자세로 판단한 성적을 `meta.json` `evaluation_without_baseline`에 채운다(대시보드 모델 메뉴의 "기준 자세 없이 %").

2026-12-01, 표준은 학습 8명(U03~U05, U11~U15), 시험은 U16·U17:

| 모델 | 자기 기준 자세 | 표준 기준 자세 |
| --- | --- | --- |
| `Nd-v3` 네오디뮴 3.0 | 94.0% | 78.2% |
| `Nd-v1` / `Nd-v2` | 73.0% / 65.9% | 69.1% / 68.6% |
| `Pu-v2` 플루토늄 2.0 | 74.6% | 57.5% |
| `Os-v1` 오스뮴 1.0 | 52.0% | 53.6% |
| `Kr-v1` 크립톤 1.0 | 70.6% | 44.8% |
| `Ir-v1` 이리듐 1.0 | 67.9% | 40.5% |
| `Xe-v1` 제논 1.0 | 50.0% | 32.1% |

- 네오디뮴 3.0은 표준 기준 자세로도 78.2%로, 처음부터 기준 자세 없이 학습한 모델(`Nd-v4` 73.8%)보다 높다.
- SVM·결정 트리·KNN은 기준 자세가 달라지면 크게 떨어진다. 이 알고리즘들은 기준 자세 없이 쓸 거면 입력 A 버전(2.0)이 낫다.
- 평균(mean) 대신 중앙값을 쓴 것은 한두 사람의 죽은 채널이 표준을 끌어내리지 않게 하려는 것이다. 평균이면 네오디뮴 3.0이 62.3%였다.

### 2026-12-06 결과: 등받이 4개를 입력에 더함

12/1 녹화에는 등받이 FSR 4개(C16~C19)도 들어 있지만, 지금까지의 `seat13`은 녹화를 읽을 때 좌판 MUX(C0~C15)만 남겨 등받이를 쓰지 않았다. 등받이 4개를 좌판 13개 뒤에 붙여 17채널로 학습하고, 같은 조건(8명 학습, U16·U17 시험, 증강 v1 42배, seed 0~4)에서 좌판만과 비교했다.

| 알고리즘 | 입력 A 좌판만 | 입력 A 등받이 포함 | 입력 C 좌판만 | 입력 C 등받이 포함 |
| --- | --- | --- | --- | --- |
| Random Forest | 73.3% | 85.6% | 89.7% | **94.6%** |
| SVM | 57.3% | 77.1% | 67.7% | 82.9% |
| Decision Tree | 56.3% | 63.0% | 72.5% | 88.1% |
| 히트맵 CNN | 47.0% | 75.3% | 71.5% | 94.4% |

- seed 0~4 다섯 번의 평균이다. 등받이 포함·입력 C의 범위는 Random Forest 89.3~97.2%, CNN 90.9~96.8%, Decision Tree 83.7~98.4%, SVM 77.8~85.7%다. 증강 없이는 Random Forest·입력 C가 92.5%다.
- 좌판만의 숫자는 아래 2026-12-01 표(seed 0 하나)와 다르다. 다섯 seed의 평균이고, CNN은 Apple GPU(`--device mps`)에서 학습했다.
- 좌우 대칭 증강은 등받이도 왼쪽과 오른쪽을 바꾼다(C16↔C19, C17↔C18). 하중·센서 감도와 죽은 센서 증강은 등받이 채널에도 똑같이 적용한다.
- CNN은 좌판 히트맵 옆에 등받이 2×2 히트맵을 한 장 더 넣었다(입력 A 2장, C 4장). 층 구성은 그대로다.
- 자세별 재현율(네 모델 합산, 입력 C): 뒤로 기대기 67% → 98%, 왼쪽 기울기 65% → 86%, 오른쪽 기울기 63% → 76%, 앞으로 숙이기 54% → 77%. 앞으로 숙이기가 여전히 가장 어렵다.
- 10명 LOSO(증강 seed 0, CNN 제외)에서도 입력 C가 Random Forest 70.0% → 85.2%, SVM 51.6% → 68.7%, Decision Tree 61.9% → 63.1%로 올랐다.
- 이 실험 코드(환경 변수 `SEAT13_BACK=1`)는 증강 v2 실험 브랜치(`feat/seat13-augment-v2`)에만 있다. 서버 모델 폴더의 모델은 아직 좌판 13채널 입력이다.

### 2026-12-01 결과: 히트맵 CNN(플루토늄 `Pu`)

`seat13-cnn`은 0.5초마다 좌판 13개 값을 5×5 좌판 위 20×20 압력 히트맵으로 펼치고(센서마다 가우시안, 대시보드 압력 지도와 같은 방식) 작은 CNN으로 자세를 가린다. 입력 A는 값 히트맵 한 장(기준 자세 없이), C는 값과 기준 자세 대비 변화 두 장이다. 학습은 PyTorch(`cnn` 의존성 그룹)로 하고, 내보낸 폴더는 `model.npz`(히트맵 연산자와 가중치 배열)와 `meta.json`이라 서버는 PyTorch 없이 numpy로 같은 계산을 한다.

```bash
uv run --group cnn posture-eval seat13-cnn --rec U03=<녹화.jsonl> ... --rec U17=<녹화.jsonl> \
  --test U16,U17 --input-config A --out runs/cnn-A.json --export ~/SitSense/models/Pu-v1
```

| 모델 | 입력 | U16 | U17 | 평균 |
| --- | --- | --- | --- | --- |
| `Pu-v1` 플루토늄 1.0 | A(기준 자세 없이) | 47.6% | 65.9% | 56.7% |
| `Pu-v2` 플루토늄 2.0 | C(기준 자세 필요) | 77.0% | 72.2% | 74.6% |

- 8명 학습(증강 포함 42,336개), 30 epoch, seed 0. 15 epoch이면 A 46.4%, C 74.2%였다.
- 같은 조건의 Random Forest(A 73.8%, C 94.0%)보다 낮다. 센서가 13개뿐이라 히트맵이 보탤 공간 정보가 적고, 사람 수(8명)도 CNN에는 적다.
- 서버로 읽은 모델이 학습 쪽과 같은 예측을 내는 것을 U16·U17로 확인했다.

### 2026-12-01 결과: 알고리즘별 모델과 기준 자세 없이 판단하는 입력

10명 중 8명으로 학습하고 U16·U17로 시험했다(전부 증강 seed 0). 입력 A는 그 순간 값 `x`만 써서 **기준 자세(Baseline) 없이** 판단하고, 입력 C는 `x`와 기준 자세 대비 변화 `d`를 함께 쓴다.

| 알고리즘 | 입력 A(기준 자세 없이) | 입력 C(기준 자세 필요) |
| --- | --- | --- |
| Random Forest | 73.8% | **94.0%** |
| SVM | 72.6% | 70.6% |
| Decision Tree | 67.5% | 67.9% |
| KNN | 51.2% | 50.0% |
| Logistic Regression | 43.7% | 52.0% |

- 기준 자세 없이 가장 나은 것은 Random Forest·입력 A(73.8%)다. 뒤로 기대기를 거의 못 맞힌다(재현율 3%). 좌판 13채널만 쓰므로 등받이 값을 넣으면 나아질 여지가 있다.
- 서버 모델 폴더 이름은 `<원소 기호>-v<버전>`이다. 원소 하나가 알고리즘 하나이고, 같은 알고리즘을 데이터나 입력만 바꿔 다시 학습하면 버전을 올린다. 대시보드는 원소 이름을 한글로 적어 보인다(`dashboard/src/features/live/elements.ts`).

| 이름 | 알고리즘 | 버전 | 학습 | 입력 | U16·U17 정확도 |
| --- | --- | --- | --- | --- | --- |
| 네오디뮴 `Nd` | Random Forest | v1 | 3명 | C | 73.0% |
| | | v2 | 6명 | C | 65.9% |
| | | v3 | 8명 | C | 94.0% (서버 기본) |
| | | v4 | 8명 | A | 73.8% |
| 크립톤 `Kr` | SVM | v1 / v2 | 8명 | C / A | 70.6% / 72.6% |
| 이리듐 `Ir` | Decision Tree | v1 / v2 | 8명 | C / A | 67.9% / 67.5% |
| 오스뮴 `Os` | Logistic Regression | v1 / v2 | 8명 | C / A | 52.0% / 43.7% |
| 제논 `Xe` | KNN | v1 / v2 | 8명 | C / A | 50.0% / 51.2% |

### 2026-12-01 결과: 10명, 데이터 양별 모델 3개를 같은 2명으로 시험

U16·U17을 더 녹화해 10명이 됐다. 마지막에 녹화한 U16·U17은 어느 모델의 학습에도 넣지 않고 시험만 한다. 서버 모델 폴더에는 데이터 양만 다른 Random Forest(입력 C, 전부 증강 seed 0) 세 개를 두고, 대시보드 실시간 화면의 모델 메뉴에서 고른다. 세 모델은 아래 "알고리즘별 모델"의 네오디뮴 v1~v3이다.

| 서버 모델 | 학습한 사람 | 학습 표본(증강 포함) | U16 | U17 | 평균 |
| --- | --- | --- | --- | --- | --- |
| `Nd-v1` | 3명(U03~U05) | 15,876 | 71% | 75% | 73.0% |
| `Nd-v2` | 6명(+U11~U13) | 31,752 | 57% | 75% | 65.9% |
| `Nd-v3` | 8명(+U14·U15) | 42,336 | 94% | 94% | **94.0%** |

- `Nd-v3`를 seed만 바꿔 다시 학습하면 평균 92.1%(seed 1), 85.7%(seed 2)이고 증강 없이는 79.4%다.
- `Nd-v3`이 틀린 것은 U16의 뒤로 기대기 일부(바른 자세로 봄)와 U17의 앞으로 숙이기 일부(뒤로 기대기로 봄)다. 다른 5자세는 두 사람 모두 맞혔다.
- `Nd-v2`가 `Nd-v1`보다 낮은 것은 6명 중 U12·U13 녹화에서 좌판 C1이 거의 내내 0이었기 때문으로 보인다.
- 세 폴더의 `meta.json` `evaluation`은 모두 U16·U17 시험 결과다(`method: holdout`). 그래서 메뉴의 시험 정확도를 나란히 비교할 수 있다.

### 2026-12-01 결과: Cu 8명, 학습 6명 · 시험 2명

U14·U15를 더 녹화해 8명이 됐다. 마지막에 녹화한 U14·U15는 학습에 넣지 않고 시험만 한다. 학습은 앞의 6명(U03~U05, U11~U13)으로 하며, 이 6명으로 학습한 모델은 위 "Cu 6명"의 저장 모델과 같다.

| 설정 | U14 | U15 | 평균 |
| --- | --- | --- | --- |
| 증강 없음 | 14% | 82% | 48.0% |
| 전부 증강 seed 0 | 14% | 75% | 44.4% |
| 전부 증강 seed 1 | 14% | 85% | 49.6% |
| 전부 증강 seed 2 | 14% | 84% | 49.2% |

- U15는 75~85%다. 바른 자세, 앞, 왼쪽, 오른쪽, 왼다리 꼬기는 다 맞혔다. 뒤로 기대기는 바른 자세로, 오른다리 꼬기는 대부분 뒤로 기대기로 본다.
- U14는 바른 자세만 맞혔다(seed와 증강에 상관없이 14%). 바른 자세를 녹화하는 동안 좌판 C7이 0이었다가 다른 자세에서 4000 근처로 돌아왔고, C6은 그 반대였다. 바른 자세 첫 3초가 기준(`d`)이므로 이 두 채널이 모든 자세의 변화량을 틀어 놓는다. 사람의 문제가 아니라 녹화 중 센서 접촉 문제로 보인다.
- 이 모델은 뒤의 10명 결과에서 서버 모델 `Nd-v2`(네오디뮴 v2)가 되었다.

### 2026-12-01 결과: Cu 6명(U03~U05 + U11~U13)

같은 날 3명(U11~U13)을 더 녹화해 6명으로 다시 학습했다. 좌판 13채널, Random Forest·입력 C, 한 명 빼고 시험.

| 설정 | U03 | U04 | U05 | U11 | U12 | U13 | 평균 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 증강 없음 | 73% | 99% | 56% | 64% | 48% | 67% | 67.6% |
| 전부 증강 seed 0 | 86% | 85% | 84% | 57% | 29% | 70% | 68.4% |
| 전부 증강 seed 1 | 87% | 84% | 89% | 57% | 50% | 71% | 73.1% |
| 전부 증강 seed 2 | 82% | 88% | 83% | 57% | 22% | 72% | 67.3% |

- 처음 3명은 학습 인원이 늘어 64~80% → 82~89%로 올랐다.
- 새 3명은 3명 Cu로 시험하면 66%·33%·83%, 6명 학습(자기 빼고 5명)으로 시험하면 57%·22~50%·70~72%로 오히려 낮다. U12·U13 녹화는 좌판 C1(과 C6)이 거의 내내 0이라 센서 접촉 문제로 보인다. 이 녹화가 학습에 섞여 새 사람 성능을 깎았을 수 있다.
- U11·U13은 다리 꼬기를 거의 못 맞힌다(seed 0 재현율 0%).
- 6명 모델(증강 포함 31,752개)은 `~/SitSense/models-staging/Cu`에만 두었다. 서버(`~/SitSense/models/Cu`)는 아직 3명 모델이다.

### 2026-12-01 결과: Cu(등받이 붙인 뒤 3명, 자세 7개 × 10초)

U03~U05가 등받이 센서를 붙인 뒤 다시 녹화했다(`/record`). 좌판 13채널만 쓴다. Random Forest·입력 C, 한 명 빼고 시험.

| 설정 | U03 | U04 | U05 | 평균 |
| --- | --- | --- | --- | --- |
| 증강 없음 | 83% | 67% | 68% | 72.8% |
| 전부 증강(seed 0) | 64% | 80% | 67% | 70.1% |

- 자세별 재현율(전부 증강, 3명 합): 바른 자세 96, 앞 70, 뒤 52, 왼쪽 35, 오른쪽 70, 오른다리 꼬기 67, 왼다리 꼬기 100%.
- 날짜를 넘어: 11/24 8명 모델은 12/1 세 명을 평균 67%, Cu는 11/24 8명을 평균 68%(U03~U05 85%, 처음 보는 U06~U10 34~100%) 맞혔다.
- 서버용 모델 `Cu`는 세 명 전부(증강 포함 15,876개)로 학습했다.

### 대시보드 결과 파일(`seat13-report`)

`seat13 --out` 결과와 적은 사람으로 학습해 저장한 모델(`--save`)을 읽어, 대시보드 분류 모델 화면(`/model`)이 그리는 JSON 하나를 쓴다. 집계는 여기서 다 하고 대시보드는 그리기만 한다.

```bash
uv run posture-eval seat13-report --noaug runs/seat13-8p-noaug.json \
  --aug runs/seat13-8p-aug.json runs/seat13-8p-s1.json runs/seat13-8p-s2.json \
  --transfer-model runs/seat13-rf-3p.joblib --trained-on U03,U04,U05 \
  --rec U03=<녹화.jsonl> ... --rec U10=<녹화.jsonl> \
  --date 2026-11-24 --out ../dashboard/src/features/model/seat13Eval.json
```

- `--aug`는 증강 seed마다 하나. 정확도는 seed마다 따로 싣고, 자세별 재현율·사람별 정확도·혼동행렬은 첫 파일의 Random Forest로 낸다(8명 합).
- `--transfer-model`은 `--trained-on` 사람들로만 학습한 모델이다. `--rec` 중 그 밖의 사람을 실제 녹화로 시험하고, 같은 사람의 8명 시험(첫 `--aug`) 정확도와 나란히 싣는다.
- 출력에는 익명 ID와 집계값만 들어가고 녹화 경로는 들어가지 않는다. 그래서 이 파일은 커밋한다.

### 2026-11-24 결과: 처음 3명(자세 7개 × 10초)

참가자 3명(U03~U05). 4번째 측정자는 다리 꼬기 녹화가 없고 왼쪽 기울기가 거의 안 변해 뺐다. 시험 표본은 사람마다 자세당 20개(10초)뿐이라 숫자 흔들림이 크다.

| 모델 | 입력 | 증강 없음 | 대칭만 | 감도·하중만 | 전부 |
| --- | --- | --- | --- | --- | --- |
| Random Forest | C | 71% (F1 65%) | 72% (67%) | 78% (74%) | **80% (77%)** |
| Random Forest | B | 74% (69%) | 80% (77%) | 76% (71%) | 79% (76%) |
| Logistic Regression | C | 62% (58%) | 69% (62%) | 65% (60%) | 72% (66%) |
| SVM | C | 54% (48%) | 62% (56%) | 66% (60%) | 65% (60%) |
| KNN | C | 69% (67%) | 68% (63%) | 68% (64%) | 65% (61%) |

- Random Forest·입력 C·전부 증강은 증강 seed 0~4에서 80% ± 1.4%로 안정적이다.
- 그 설정의 자세별 재현율(3명 합, 증강 없음 → 전부): 바른 자세 95 → 87%, 앞으로 15 → 57%, 뒤로 42 → 38%, 왼쪽 100 → 100%, 오른쪽 47 → 78%, 오른다리 꼬기 100 → 100%, 왼다리 꼬기 97 → 97%.
- 사람별: U03 67 → 86%, U04 83 → 90%, U05 62 → 63%. U05는 바른 자세에서 앞 가운데(C6)가 덜 눌려 있다가 어떤 자세에서든 0까지 빠져서, 다른 두 명으로는 뒤로 기대기·앞으로 숙이기를 배우지 못했다.
- 뒤로 기대기와 앞으로 숙이기는 좌판 변화가 작고 사람마다 달라서 가장 약하다. 증강으로 늘릴 수 없는 것은 사람 수와 반복 측정이다.

### 2026-11-24 결과: 8명(U03~U10, 자세 7개 × 10초)

같은 날 5명(U06~U10)을 더 녹화했다. 녹화 방법과 라벨은 처음 3명과 같다. Random Forest·입력 C, 한 명 빼고 시험.

| 설정 | 정확도 | macro F1 |
| --- | --- | --- |
| 증강 없음 | 74.4% | 69.6% |
| 전부 증강, seed 0 / 1 / 2 | **76.1% / 75.7% / 76.2%** | 70.5% / 70.1% / 70.6% |
| 같은 설정의 Logistic Regression / KNN(seed 0) | 65.1% / 66.1% | 56.4% / 62.0% |

- 새 사람에게 얼마나 통하는가: 처음 3명으로만 학습한 모델(#127)은 U06~U10을 평균 63% 맞혔다. 8명 시험에서 같은 5명은 평균 74%(전부 증강, seed 0)다.
- 자세별 재현율(8명 합, 증강 없음 → 전부 증강): 바른 자세 89 → 92%, 앞으로 43 → 53%, 뒤로 49 → 66%, 왼쪽 75 → 76%, 오른쪽 91 → 93%, 오른다리 꼬기 88 → 79%, 왼다리 꼬기 87 → 74%.
  - 증강하면 앞·뒤는 나아지고 다리 꼬기는 나빠진다. 다리 꼬기에서 틀린 것은 대부분 U07·U09 둘이다.
- 사람별(전부 증강, seed 0): U03 76, U04 79, U05 83, U06 86, U07 57, U08 66, U09 63, U10 99%.
  - U07: 왼쪽 기울기와 왼다리 꼬기를 앞으로 숙이기로, 오른다리 꼬기를 주로 뒤로 기대기로 본다. 증강 없이는 다리 꼬기를 다 맞히지만 앞으로 숙이기·왼쪽 기울기를 오른다리 꼬기로 본다.
  - U09: 왼다리 꼬기를 오른쪽 기울기로, 오른다리 꼬기의 절반을 왼쪽 기울기로 본다. 뒤로 기대기는 하나도 못 맞힌다.
- 처음 3명은 8명 시험에서도 평균 79%로 3명 때(80%)와 비슷하다. 전체 평균이 낮은 것은 새로 온 U07~U09가 어렵기 때문이다.
- 실시간 분류용 `runs/seat13-rf.joblib`은 이 8명 전부(증강 포함 47,040개)로 다시 학습했다.

## 열린 결정

- 자세 라벨의 원본 위치. 현재 안은 `manifest.yaml`이고, "참가자 × 자세 × 회차"마다 수집 세션 하나를 둔다.
- `artifacts/`의 모델 파일을 커밋할지, 배포할 때 복사할지.
- 비교 모델에 CNN을 넣을지. 상세설계서 표 9는 5종이고 CNN은 없다. 넣으려면 PyTorch 같은 의존성과 서버가 읽을 형식이 필요하다.
- 증강의 몸무게 지수 `β`를 실제 측정(같은 사람이 무게를 들고 앉기, 몸무게가 다른 사람)으로 맞출지.
- 설계서 4.1.1 본문은 "10가지 자세를 각각 1분"이고 표는 6자세 × 30초 × 2회다. 표를 따른다.
