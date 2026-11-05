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
| `src/posture_eval/splits/` | 참가자 단위 분할 |
| `src/posture_eval/models/` | 비교할 분류 모델 정의 |
| `src/posture_eval/metrics/` | 평가 지표 |
| `src/posture_eval/runner/` | 실험 실행, `posture-server` CLI 호출 |
| `artifacts/` | 선정한 모델과 메타데이터 |
| `runs/` | 실행별 결과. 실험을 실행할 때 만들고, 커밋하지 않는다 |
| `tests/` | 테스트 |

## 데이터 취급

참가자 데이터는 실명 대신 익명 ID로 기록한다. 원본 측정값(`datasets/raw/`)과 실행 결과(`runs/`)는 git에 올리지 않는다.

## 실행 방법

아직 없다. `pyproject.toml`과 `uv.lock`을 이 폴더에 만든 뒤 실험 실행 명령을 여기에 적는다.

## 열린 결정

- 자세 라벨의 원본 위치. 현재 안은 `manifest.yaml`이고, "참가자 × 자세 × 회차"마다 수집 세션 하나를 둔다.
- `artifacts/`의 모델 파일을 커밋할지, 배포할 때 복사할지.
