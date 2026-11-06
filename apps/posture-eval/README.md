# posture-eval

자세 분류 모델을 학습하고 평가하는 실험 앱. 요구사항 명세서 성능 4와 상세설계서 4.2, 6.2~6.4의 실험을 실행하고, 선정한 모델을 `posture-server`가 읽는 형식으로 내보낸다.

## 책임 경계

이 앱이 하는 일:

- 데이터셋 관리. 참가자, 세션, 자세 라벨을 `datasets/manifest.yaml`에 기록한다.
- 참가자 단위 분할. Leave-One-Subject-Out과 독립 참가자 홀드아웃.
- 모델 비교. SVM, KNN, Decision Tree, Random Forest, Logistic Regression을 입력 구성 A, B, C와 조합한다.
- 지표 계산. Accuracy, Macro F1, Precision, Recall, 혼동행렬, 불필요한 알림 횟수.
- Baseline 적용 전후, 지속시간 필터 적용 전후, 센서 배치별 비교.

이 앱이 하지 않는 일:

- 특징값 계산, 다수결 안정화, 알림 판단을 다시 구현하지 않는다. 이 값들은 `posture-server`의 `export-features`와 `replay` CLI 출력에서 얻는다. 그래야 실제로 배포되는 파이프라인을 평가한다.

## 공개 인터페이스

- 모델 아티팩트. `artifacts/`에 모델과 메타데이터를 둔다. 메타데이터에는 입력 구성, 특징 스키마 버전, scikit-learn 버전, 클래스 목록이 들어간다. 형식은 `posture-server/contracts/`의 명세를 따른다.

이 앱이 쓰는 외부 인터페이스는 `posture-server`의 `export-features`와 `replay` CLI다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `datasets/` | `manifest.yaml`(익명 참가자 ID, 세션 ID, 자세 라벨, 파일 해시). 원본 export는 `datasets/raw/`에 두고 커밋하지 않는다. `datasets/raw/`는 export할 때 만든다 |
| `protocols/` | 실험 정의. model-comparison, baseline-effect, duration-filter, sensor-layout |
| `src/posture_eval/data/` | `manifest.yaml`과 특징 CSV 읽기, 입력 구성 A, B, C의 열 선택 |
| `src/posture_eval/splits/` | 참가자 단위 분할 |
| `src/posture_eval/models/` | 비교할 분류 모델 정의 |
| `src/posture_eval/metrics/` | 평가 지표 |
| `src/posture_eval/runner/` | 실험 실행, 모델 아티팩트 저장, CLI |
| `artifacts/` | 선정한 모델과 메타데이터 |
| `runs/` | 실행별 결과. 실험을 실행할 때 만들고, 커밋하지 않는다 |
| `tests/` | 테스트 |

## 데이터 취급

참가자 데이터는 실명 대신 익명 ID로 기록한다. 원본 측정값(`datasets/raw/`)과 실행 결과(`runs/`)는 git에 올리지 않는다.

## 입력 파일 형식 (제안)

`posture-server`의 `export-features`가 아직 없어서, 이 앱이 읽는 형식을 먼저 정했다. 서버가 이 형식으로 내보내도록 `contracts/`에 옮기기 전까지는 제안이다.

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
```

- `run`은 `datasets/manifest.yaml`을 읽고 `runs/<시각>/`에 `results.csv`(Macro F1 순)와 `details.json`(자세별 지표, 혼동행렬, 참가자별 결과)을 쓴다. 다른 경로는 `--manifest`, `--runs-dir`로 지정한다.
- `export`는 전체 데이터로 모델 하나를 학습해 `model.joblib`과 `meta.json`(입력 열 순서, 클래스, scikit-learn 버전, 학습 참가자)을 쓴다. 평가에 쓸 참가자는 `--exclude-subject U07`로 뺀다.
- `protocols/model-comparison.yaml`의 `split`을 `type: holdout`, `test_subjects: [...]`로 바꾸면 독립 참가자 평가가 된다.
- 테스트의 합성 데이터는 테스트 코드 안에서만 만든다. 실제 측정 전에는 `datasets/`가 비어 있어서 `run`은 오류로 끝난다.
- 선택한 모델을 `posture-server`가 읽는 형식(`contracts/`의 아티팩트 명세)은 아직 정해지지 않았다. `meta.json`은 최소 항목만 담은 초안이다.

## 열린 결정

- 자세 라벨의 원본 위치. 현재 안은 `manifest.yaml`이고, "참가자 × 자세 × 회차"마다 수집 세션 하나를 둔다.
- `artifacts/`의 모델 파일을 커밋할지, 배포할 때 복사할지.
- 설계서 4.1.1 본문은 "10가지 자세를 각각 1분"이고 표는 6자세 × 30초 × 2회다. 표를 따른다.
