# 학습 데이터 형식

`posture-server collect`와 `posture-server import-raw`가 만들고 `posture-eval`이 읽는 파일의 형식이다. `posture-eval/README.md`의 "입력 파일 형식"과 같은 것을 이 앱 쪽에서 정의한다.

## 폴더 구성

```
<out>/
  manifest.yaml          세션 목록. mock 소스는 manifest.mock.yaml
  raw/<session_id>.csv   자세 하나를 한 번 유지한 구간. 행 하나가 1초
```

`<out>`은 참가자 데이터이므로 저장소에 올리지 않는다(`posture-eval/datasets/raw/`는 gitignore 대상).

## manifest

```yaml
version: 1
sessions:
  - session_id: U01-P1-2
    subject_id: U01
    label: P1
    file: raw/U01-P1-2.csv
    sha256: <CSV 파일의 sha256>
```

- `session_id`는 `<subject>-<label>-<round>`이다. 같은 폴더에 같은 id를 두 번 쓰지 않는다. 겹치면 `collect`가 시작 전에 거부한다.
- `subject_id`는 `[A-Za-z0-9_-]{1,32}`인 익명 코드(`U01`)만 쓴다. 이름은 쓰지 않는다.
- `label`은 `P0`~`P5`. 자세 이름은 `adapters/http/messages.py`의 `POSTURE_LABELS`와 같다.
- 항목은 자세 하나가 끝날 때마다 덧붙인다. 중간에 멈춰도 끝난 자세는 남는다.

## CSV

- 첫 줄은 열 이름, UTF-8, 쉼표 구분.
- 열 순서: `t_ms`, `x_<센서 ID>...`, `f1`~`f5`, `d_<센서 ID>...`, `df1`~`df5`.
- `t_ms`는 그 1초 구간이 끝나는 시각(Unix epoch 밀리초).
- `x_*`는 1초 중앙값을 0~1로 정규화한 값, `f1`~`f5`는 [features.md](features.md)의 특징값.
- `d_*`, `df*`는 `x − Baseline 평균` 변화량. Baseline은 같은 참가자의 Calibration(3회 × 30초)으로 `collect`가 먼저 만든다. 서버 DB에는 저장하지 않는다.
- 계산할 수 없는 값은 빈 칸이다. 지금은 등받이가 연결되지 않아 `x_B*`, `f3`~`f5`, `d_B*`, `df3`~`df5`가 비어 있다. `posture-eval`이 전부 빈 열을 버리므로 구성 A, B는 18차원, C는 36차원이 된다.

## 수집 순서

기준 자세(Calibration) → P0~P5를 순서대로 한 바퀴를 `--rounds`번(기본 2). 자세마다 준비 5초(저장 안 함) 후 30초를 저장한다. 자세 사이에는 일어났다 다시 앉아야 다음 자세로 넘어간다. 측정 중 일어나면 그 자세를 처음부터 다시 한다. 프레임이 한 장도 없는 초는 세지 않는다.

## mock 소스

`--source mock`은 합성 데이터이므로 `manifest.mock.yaml`에만 쓴다. 학습에 쓰지 않는다. 형식과 `posture-eval`과의 연결을 확인하는 용도다.

## 측정 CSV에서 만들기

`posture-server import-raw <out> <csv>...`는 [measured-seconds.md](measured-seconds.md) 형식의 파일을 이 형식으로 바꾼다. 값은 실시간 서버와 같은 코드로 계산한다.

- 구간(`trial_id`) 하나가 세션 하나가 된다. `session_id`의 회차는 그 참가자의 같은 자세가 파일에 나온 순서다.
- Baseline은 Calibration 대신 첫 세션의 `upright` 구간으로 만든다(measured-seconds.md "Baseline").
- 구간마다 실시간 서버와 같은 접촉 불량 처리(`sensors/dropout.py`)를 거친다. 다른 채널의 절반 이상이 눌려 있는데 0인 채널은 그 구간에서 직전에 읽힌 값을 최대 10초 이어 쓴다. 구간은 빈 의자에서 시작한 것으로 본다. 그래서 구간 처음부터 0인 채널은 0으로 남고, 앞 구간의 값은 넘어오지 않는다.
- `t_ms`는 실제 시각이 아니라 구간 안의 초 × 1000이다.
- 증강으로 만든 참가자(`AUG-`로 시작)도 같은 manifest에 들어간다. `posture-eval`은 이 참가자를 학습에만 쓰고 시험 참가자로는 쓰지 않는다.
