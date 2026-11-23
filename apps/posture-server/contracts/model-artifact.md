# 모델 아티팩트

`posture-eval export`가 만들고 이 서버가 읽는 학습 모델의 형식이다. 서버가 실제로 읽는 항목만 적는다. 이슈 #61의 명세가 정해지면 이 문서를 그에 맞춘다.

## 폴더

```
<models-dir>/
  random_forest-B/      폴더 이름이 모델 id다. [A-Za-z0-9][A-Za-z0-9_.-]{0,63}
    model.joblib        scikit-learn 분류기(joblib)
    meta.json
```

`serve --models-dir <models-dir>`로 읽는다. 하위 폴더 하나가 분류기 하나가 되고, 대시보드에서 고를 수 있다(REST `GET /api/models`, `PUT /api/active-model`). `--model <id>`는 처음에 쓸 분류기다. 지정하지 않으면 규칙(`rules`)으로 시작한다. 고른 분류기는 저장하지 않으므로 서버를 다시 켜면 처음 값으로 돌아간다.

`joblib` 파일을 읽으면 그 안의 코드가 실행된다. 직접 만든 폴더만 지정한다. 모델 파일은 참가자 데이터로 학습한 것이므로 저장소에 올리지 않는다.

## meta.json

| 항목 | 서버가 쓰는 곳 |
| --- | --- |
| `feature_columns` | 입력 열 이름과 순서. [training-data.md](training-data.md)의 열 이름이다. 서버는 1초마다 같은 이름의 값을 계산해 이 순서로 넣는다 |
| `classes` | 모델이 내는 자세 id. `P0`~`P5` 안에 있어야 하고 `model.classes_`와 같아야 한다 |
| `model`, `input_config` | 화면에 보이는 이름(`random_forest`, `B`) |
| `sklearn_version` | 서버의 scikit-learn과 다르면 경고를 남기고 읽는다 |
| `n_samples`, `trained_subjects`, `created_at` | 목록에 보여 줄 정보. `trained_subjects`는 개수만 내보낸다 |

읽지 못하는 폴더는 이유를 로그에 남기고 건너뛴다. 다음 경우다.

- `feature_columns`에 이 서버가 계산하지 못하는 열이 있다. 지금은 등받이가 연결되지 않아 `x_B*`, `d_B*`, `f3`~`f5`, `df3`~`df5`를 쓰는 모델은 읽지 못한다.
- `classes`가 자세 id가 아니거나 모델과 다르다.

## 판단

- 1초마다 [training-data.md](training-data.md)와 같은 코드로 특징을 만들고 `predict_proba`가 가장 큰 자세를 그 1초의 판단으로 쓴다(`predict_proba`가 없으면 `predict`).
- 그 뒤는 규칙과 같다. 최근 판단 5개의 다수결, 이탈 지속시간, 알림.
- 모델이 오류를 내면 그 1초는 판단하지 않고 로그를 남긴다. 실시간 스트림은 멈추지 않는다.
- 센서 배치(`seeds/sensor_layout.json`)가 학습 때와 다르면 `f1`, `f2`, `df1`, `df2`의 뜻이 달라진다. 배치를 바꾸면 모델을 다시 학습한다.
