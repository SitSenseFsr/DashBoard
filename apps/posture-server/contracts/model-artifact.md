# 모델 아티팩트

`posture-eval export`가 만들고 이 서버가 읽는 학습 모델의 형식이다. 서버가 실제로 읽는 항목만 적는다. 이슈 #61의 명세가 정해지면 이 문서를 그에 맞춘다.

## 폴더

```
<models-dir>/
  random_forest-B/      폴더 이름이 모델 id다. [A-Za-z0-9][A-Za-z0-9_.-]{0,63}
    model.joblib        scikit-learn 분류기(joblib)
    meta.json
  standard-baseline.json  표준 기준 자세(선택). 아래 "표준 기준 자세"
```

`serve --models-dir <models-dir>`로 읽는다. 하위 폴더 하나가 분류기 하나가 되고, 대시보드에서 고를 수 있다(REST `GET /api/models`, `PUT /api/active-model`). 고른 분류기는 DB(`app_setting`의 `active_model_id`)에 저장하고, 다음에 켤 때 그 폴더가 그대로 있으면 그것으로 시작한다. 없으면 규칙(`rules`)으로 시작한다. `--model <id>`를 주면 저장된 값 대신 그것으로 시작한다. `--no-db`나 재생(`--source replay`)에서는 저장하지 않는다.

`posture-eval export --model all --out <models-dir>`가 이 구성을 한 번에 만든다.

히트맵 CNN(`posture-eval seat13-cnn --export`)은 `model.joblib` 대신 `model.npz`를 둔다. 좌판 값을 히트맵으로 펼치는 연산자(`heatmap`, 픽셀 × 센서)와 가중치 배열만 들어 있고, `meta.json`의 `arch`(지금은 `heatmap-cnn-1`)가 망 구조를 정한다. 서버는 pickle 없이 numpy로 읽고 계산한다(`posture/cnn.py`). 목록의 `kind`는 `cnn`이다.

`joblib` 파일을 읽으면 그 안의 코드가 실행된다. 직접 만든 폴더만 지정한다. 모델 파일은 참가자 데이터로 학습한 것이므로 저장소에 올리지 않는다.

## meta.json

| 항목 | 서버가 쓰는 곳 |
| --- | --- |
| `feature_columns` | 입력 열 이름과 순서. [training-data.md](training-data.md)의 열 이름이다. 서버는 1초마다 같은 이름의 값을 계산해 이 순서로 넣는다. `d_`·`df` 열이 있으면 기준 자세에 견준 값을 쓰는 모델(`usesBaseline: true`)이다. 하나도 없으면 기준 자세와 상관없이 판단한다 |
| `classes` | 모델이 내는 자세 id. `P0`~`P5` 안에 있어야 하고 `model.classes_`와 같아야 한다 |
| `model`, `input_config` | 화면에 보이는 이름(`random_forest`, `B`) |
| `sklearn_version` | 서버의 scikit-learn과 다르면 경고를 남기고 읽는다 |
| `n_samples`, `trained_subjects`, `created_at` | 목록에 보여 줄 정보. `trained_subjects`는 개수만 내보낸다 |
| `evaluation` | 학습에서 뺀 측정 참가자로 낸 성적. `accuracy`, `macro_f1`, `n_samples`, `test_subjects`, `recall`(자세 id별). 없거나 모양이 다르면 `null`로 내보낸다. 증강 참가자는 여기에 들어가지 않는다 |
| `evaluation_without_baseline` | 같은 모양. 같은 시험 참가자를 자기 기준 자세 대신 표준 기준 자세로 판단한 성적(`posture-eval seat13-standard-baseline --models-dir`가 채운다). `usesBaseline: false`인 모델은 `evaluation`을 그대로 내보낸다 |

읽지 못하는 폴더는 이유를 로그에 남기고 건너뛴다. 다음 경우다.

- `feature_columns`에 이 서버가 계산하지 못하는 열이 있다. 지금은 등받이가 연결되지 않아 `x_B*`, `d_B*`, `f3`~`f5`, `df3`~`df5`를 쓰는 모델은 읽지 못한다.
- `classes`가 자세 id가 아니거나 모델과 다르다.

## 표준 기준 자세

`standard-baseline.json`은 학습에 쓴 사람들의 바른 자세(각자 `P0_upright` 처음 3초 평균)를 센서마다 중앙값으로 모은 것이다. `posture-eval seat13-standard-baseline`이 만든다.

```json
{ "schema_version": 1, "subjects": ["U03", "U04"], "sensor_mean": { "S01": 0.99, "S02": 0.91 } }
```

- `sensor_mean`: 배선된 좌판 센서 id마다 0~1 값. 하나라도 없거나 범위를 벗어나면 읽지 않고 로그를 남긴다.
- 서버는 켤 때 `--models-dir`에서 이 파일을 읽는다. 읽으면 기준 자세를 아직 재지 않은 사람도 모든 분류기(규칙 포함)가 이것을 기준 자세 삼아 앉자마자 판단하고, 목록의 `needsBaseline`이 모두 `false`가 된다. f1, f2는 이 값으로 계산하고 표준편차는 0으로 둔다(규칙은 최소 허용폭을 쓴다).
- 앉은 사람이 자기 기준 자세를 재면 그것이 늘 먼저다.
- 참가자 기록의 집계값이므로 모델 폴더처럼 저장소에 올리지 않는다.

## 판단

- 1초마다 [training-data.md](training-data.md)와 같은 코드로 특징을 만들고 `predict_proba`가 가장 큰 자세를 그 1초의 판단으로 쓴다(`predict_proba`가 없으면 `predict`).
- 그 뒤는 규칙과 같다. 최근 판단 5개의 다수결, 이탈 지속시간, 알림.
- 모델이 오류를 내면 그 1초는 판단하지 않고 로그를 남긴다. 실시간 스트림은 멈추지 않는다.
- 센서 배치(`seeds/sensor_layout.json`)가 학습 때와 다르면 `f1`, `f2`, `df1`, `df2`의 뜻이 달라진다. 배치를 바꾸면 모델을 다시 학습한다.
