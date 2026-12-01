# WebSocket 실시간 스트림

`posture-server`가 `dashboard`에 보내는 실시간 메시지의 명세다. 이 형식의 소유자는 `posture-server`다. `dashboard`의 WebSocket 클라이언트와 브라우저 안 mock 데이터 생성기는 모두 이 형식을 따른다.

## 연결

- 경로: `ws://<host>:8000/ws/live`
- 방향: 서버 → 클라이언트만. 클라이언트가 보내는 메시지는 없다. 사용자 선택, 설정, Calibration 명령은 REST(`/api`, `contracts/openapi.json`)로 한다.
- 형식: 텍스트 프레임 하나에 JSON 객체 하나. `type` 필드로 구분한다. 클라이언트는 모르는 `type`을 무시한다.
- 연결 직후 서버는 `hello`를 보내고, 그 뒤 `status`, `frame`, `second`를 보낸다. Calibration이 진행 중이면 `calibration`도 보낸다.
- 지금 앉은 사용자, 그 사용자의 설정, 사용 중인 Baseline이 바뀌면 서버는 `hello`를 다시 보낸다. 클라이언트는 마지막 `hello`를 현재 값으로 쓴다.

## 센서 채널과 위치

현재 펌웨어(`seat-firmware/src/main.cpp`)는 MUX 1의 C0~C15(좌판)와 MUX 2의 C16~C31(등받이), 32채널을 보낸다. 서버는 배치 파일에 C16 이상인 센서가 있을 때만 32채널을 쓰고, 없으면 C0~C15만 쓴다(`hello.channelCount`). 좌판 13개 배치의 등받이 B01~B04는 C16~C19다. 채널과 센서 위치의 대응은 `seeds/sensor_layout.json`에 있고, 같은 내용이 `hello.layout`으로 전달된다.

- `C<k>` → `S<k+1>` (C0 = S01, …, C15 = S16).
- 좌판 격자는 `row` 0~3, `col` 0~3. `row` 0이 앞(무릎 쪽), `col` 0이 앉은 사람의 왼쪽이다. S01이 앞줄 왼쪽, S04가 앞줄 오른쪽, S16이 뒷줄 오른쪽이다.
- 등받이 격자는 `row` 0~2, `col` 0~1. `row` 0이 위, `col` 0이 왼쪽이다.
- ※ 좌판 격자의 방향(앞/왼쪽이 어느 채널인지)은 실제 의자에 센서를 붙인 뒤 확인한다. 다르면 `seeds/sensor_layout.json`만 고치고 이 문서의 규칙은 유지한다.

## 메시지

### `hello` — 연결 직후, 그리고 사용자·설정·Baseline이 바뀔 때

```json
{
  "type": "hello",
  "serverVersion": "0.1.0",
  "source": "serial",
  "channelCount": 16,
  "frameHz": 20,
  "layout": {
    "seat": { "rows": 4, "cols": 4, "sensors": [ { "id": "S01", "channel": 0, "row": 0, "col": 0 } ] },
    "back": { "rows": 3, "cols": 2, "sensors": [ { "id": "B01", "channel": null, "row": 0, "col": 0 } ] }
  },
  "seated": { "totalMin": 0.6, "minChannels": 1, "pressedShare": 0.25, "enterSeconds": 2, "leaveSeconds": 3 },
  "alert": { "thresholdMs": 30000, "method": "dashboard" },
  "user": { "id": 1, "name": "기본 사용자" },
  "baseline": { "id": 3, "createdAt": "2026-11-08T03:12:45.000Z" },
  "confirm": { "pending": false },
  "model": { "id": "rules", "kind": "rules", "name": "rules", "inputConfig": null, "nFeatures": null, "classes": ["P0", "P1", "P2", "P3", "P4"], "nSamples": null, "trainedSubjects": null, "createdAt": null, "evaluation": null }
}
```

- `source`: `"serial"`, `"mock"` 또는 `"replay"`(측정 CSV 재생, [measured-seconds.md](measured-seconds.md)). `"replay"`이면 재생하는 참가자가 바뀔 때마다 `user.name`이 그 참가자 ID로, `baseline`이 그 참가자의 것으로 바뀐다.
- `layout.*.sensors[].channel`: `frame.raw`의 인덱스. 연결되지 않은 센서는 `null`.
- `seated.totalMin`: 착석 판단에 쓰는 `second.total`의 최소값. 서버 설정값을 그대로 알려준다.
- `seated.minChannels`, `seated.pressedShare`: 1초 프레임 중 `pressedShare` 이상에서 50을 넘은 채널을 "눌림"으로 보고, 눌린 채널이 `minChannels`개 이상이어야 착석처럼 보인다. 한 프레임만 튀는 노이즈는 거르고, 접촉이 깜빡여 중앙값이 0인 채널도 눌림으로 센다.
- `seated.enterSeconds`, `seated.leaveSeconds`: 착석처럼 보이는 1초가 연달아 `enterSeconds`번 와야 `seated`가 true가 되고, 빈 의자처럼 보이는 1초가 연달아 `leaveSeconds`번 와야 false가 된다(앉아 있을 때 값이 잠깐 끊겨도 자리 비움이 되지 않는다).
- `alert.thresholdMs`: 기준 자세 이탈 알림 기준. 지금 앉은 사용자의 `threshold_sec`(기본 30초, 상세설계서 4.4.3).
- `alert.method`: 그 사용자의 알림 방식. `"dashboard"` 또는 `"vibration"`. 진동은 펌웨어 명령이 정해지기 전까지 실제로 보내지 않는다.
- `user`: 지금 의자에 앉은 사용자(프로필). REST `PUT /api/active-user`로 바꾼다.
- `baseline`: 그 사용자가 사용 중인 Baseline. 없으면 `null`이다. 이때 서버가 표준 기준 자세를 읽었으면 그것으로 판단하고, 아니면 `model.needsBaseline`이 `true`인 분류기는 자세와 알림을 판단하지 않는다([model-artifact.md](model-artifact.md) "표준 기준 자세").
- `confirm.pending`: 앉은 사람이 `user`가 맞는지 확인을 기다리는 중이면 `true`. 10분 넘게 비운 뒤 다시 앉았을 때와 서버를 켠 뒤 첫 착석에 켜진다. `true`인 동안 서버는 자세·알림을 판단하지 않고 세션과 1초 기록도 저장하지 않는다(`second.posture`와 `second.alert`는 `null`). REST `POST /api/active-user/confirm`(맞아요)이나 `PUT /api/active-user`(프로필 고르기), `POST /api/calibrations`가 `false`로 되돌린다. Calibration 중에는 켜지지 않는다. 필드를 더한 것이라 `serverVersion`은 그대로다.
- `model`: 지금 자세를 판단하는 분류기. `id`가 `"rules"`면 임시 규칙(`kind: "rules"`), 그 밖에는 `--models-dir`에서 읽은 학습 모델(`kind: "sklearn"`, [model-artifact.md](model-artifact.md))이다. `evaluation`은 그 모델을 학습에서 뺀 측정 참가자로 시험한 성적(`accuracy`, `macroF1`, `nSamples`, `testSubjects`, `recall`)이고, 기록이 없으면 `null`이다. `usesBaseline`은 기준 자세에 견준 값을 쓰는지(규칙, `d_` 열을 쓰는 모델)다. `needsBaseline`이 `false`면 앉은 사람의 기준 자세 없이도 앉자마자 판단한다: 입력이 그 순간 값(`x_`)뿐인 모델이거나, 서버가 표준 기준 자세를 읽은 경우다. `true`면 기준 자세를 잰 뒤에야 판단한다. `evaluationWithoutBaseline`은 기준 자세 없이(표준 기준 자세로) 판단할 때의 성적이고 모양은 `evaluation`과 같다. 목록과 바꾸기는 REST `GET /api/models`, `PUT /api/active-model`이고 필드 뜻도 같다. 바뀌면 `hello`가 다시 온다. 예전 서버에는 이 필드가 없다.

### `status` — 상태가 바뀔 때와 5초마다

```json
{
  "type": "status",
  "t": 1762430000000,
  "serial": "connected",
  "port": "/dev/cu.usbserial-0001",
  "frameHz": 19.8,
  "lastFrameAgoMs": 48
}
```

- `t`: Unix epoch 밀리초. 이후 모든 메시지의 `t`도 같다.
- `serial`: `"searching"`(포트를 찾는 중), `"connected"`, `"disconnected"`. `source`가 `"mock"`이면 항상 `"connected"`, `port`는 `"mock"`.
- `frameHz`: 최근 5초 동안 받은 프레임의 초당 개수.
- `lastFrameAgoMs`: 마지막 유효 프레임 이후 지난 시간. 프레임이 없었으면 `null`.

### `frame` — 유효한 프레임마다(약 20Hz)

```json
{ "type": "frame", "t": 1762430000050, "seq": 1204, "raw": [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500] }
```

- `raw`: ADC 원시값(0~4095). 길이는 `hello.channelCount`. 인덱스 k가 `C<k>`다.
- `seq`: 서버가 붙이는 일련번호. 서버 시작 후 1부터 증가한다.
- 형식 오류나 범위 초과 프레임은 서버가 버리고 보내지 않는다.

### `second` — 1초마다

```json
{
  "type": "second",
  "t": 1762430001000,
  "frames": 20,
  "missing": [],
  "median": [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500],
  "norm": [0.0, 0.024, 0.049, 0.073, 0.098, 0.122, 0.147, 0.171, 0.195, 0.22, 0.244, 0.269, 0.293, 0.317, 0.342, 0.366],
  "total": 2.93,
  "seated": true,
  "cop": { "x": 0.12, "y": -0.35 },
  "balance": { "leftRight": -0.08, "frontBack": 0.21 },
  "back": null,
  "posture": null,
  "alert": null,
  "inference": null,
  "replay": null
}
```

- `frames`: 이 1초 동안 집계에 쓴 유효 프레임 수. 0이면 `median`과 `norm`은 모두 `0`, `seated`는 `false`, `cop`은 `null`.
- `missing`: 이 1초 동안 FSR 접촉 불량으로 값이 없던 채널 번호(`frame.raw` 인덱스). 없으면 `[]`.
  - 다른 좌판 채널의 절반 이상이 눌려 있는데(raw > 50) 한 채널만 정확히 0이면, 그 0은 측정값이 아니라 접촉 불량으로 보고 중앙값에서 뺀다. 모든 채널이 0인 프레임(빈 의자)은 그대로 쓴다.
  - 1초 동안 유효한 값이 절반에 못 미치면 그 채널은 `missing`이고, `median`에는 직전 유효값을 최대 2초까지 넣는다. 그 뒤에는 접촉이 돌아올 때까지 0이고, 그동안에도 `missing`에는 남는다.
- `median`: 채널별 1초 중앙값(상세설계서 3.2.1). 길이와 순서는 `frame.raw`와 같다.
- `norm`: `median / 4095` (0~1).
- `total`: 좌판에 연결된 센서의 `norm` 합. 착석 판단에 쓴다. 등받이 센서와 센서가 없는 채널은 넣지 않는다.
- `seated`: 디바운스된 착석 상태(`sensors/presence.py`). 1초가 "착석처럼 보임" = 눌린 채널(`hello.seated.pressedShare` 기준)이 `minChannels`개 이상이고 `presence.load >= totalMin`. 상태는 반대 증거가 `enterSeconds`/`leaveSeconds`초 연속일 때만 바뀐다. 그래서 `seated`가 true인데 그 1초의 `total`이 작을 수 있다(값 끊김을 버티는 중).
- `presence`: 이번 1초의 착석 근거. `channels` 눌린 채널 수, `load` 그 채널들의 눌린 샘플 중앙값(0~1) 합. 옛 서버나 측정 재생 경로에서는 `null`일 수 있다.
- `cop`: 압력 중심. `norm`을 가중치로 한 격자 좌표의 평균을 `-1~1`로 바꾼 값. `x`는 왼쪽 `-1` → 오른쪽 `+1`, `y`는 앞 `-1` → 뒤 `+1`. 미착석이면 `null`.
- `balance.leftRight`: 상세설계서 f1 `(S_L − S_R) / (S_L + S_R + ε)`. 왼쪽 2열이 `S_L`, 오른쪽 2열이 `S_R`. 양수면 왼쪽이 무겁다.
- `balance.frontBack`: 상세설계서 f2 `(S_F − S_B) / (S_F + S_B + ε)`. 앞 2행이 `S_F`, 뒤 2행이 `S_B`. 양수면 앞쪽이 무겁다.
- `back`: 등받이 6채널의 `{ "median": [6], "norm": [6] }`. 등받이가 연결되기 전까지 `null`.
- `posture`: 확정된 자세. `{ "id": "P0", "label": "기준 자세", "deviationMs": 0 }`. `id`는 아래 자세 목록, `deviationMs`는 기준 자세(P0)를 벗어난 채 연속으로 유지된 시간(상세설계서 4.4.2, P1~P5 사이에서 바뀌어도 이어서 센다). P0이면 `0`. 다음 경우에는 `null`이다: 미착석, Baseline이 없음, Calibration 중, 최근 유효 판단이 5개 모이기 전(상세설계서 4.3.2).
- `alert`: 알림 상태. `{ "active": true, "sinceMs": 1762430001000, "postureId": "P1" }`. `active`는 이탈이 `hello.alert.thresholdMs` 이상 이어졌는지, `sinceMs`는 알림이 켜진 시각, `postureId`는 켜질 때의 자세. 같은 이탈이 이어지는 동안 다시 켜지지 않는다. 꺼져 있으면 `{ "active": false, "sinceMs": null, "postureId": null }`. Baseline이 없거나 Calibration 중이면 `null`.
- `inference`: 이 1초에 대한 분류기의 판단 그대로(다수결 전). `{ "modelId": "random_forest-B", "prediction": "P3", "proba": { "P0": 0.02, "P3": 0.91 } }`. `proba`는 자세별 확률이고, 그 모델이 학습한 자세만 들어 있다. 규칙(`rules`)은 확률이 없어 `null`이다. `posture`는 이 판단 5개의 다수결이라 `prediction`보다 늦게 바뀐다. 판단하지 않은 초(미착석, Baseline 없음, Calibration 중)에는 `null`이다.
- `replay`: `source`가 `"replay"`일 때만. `{ "participant": "U01", "posture": "P3" }`. 그 1초에 재생한 참가자와 측정할 때 붙인 자세(정답)다. 참가자 사이에 의자를 비우는 동안 `posture`는 `null`이다. 다른 소스에서는 `null`이다.
- 어느 분류기가 판단하는지는 `hello.model`에 있다. 기본은 Baseline 대비 f1, f2 변화량 규칙이다(`posture/rules.py`). 규칙은 P5를 내지 않는다(등받이 필요).

### `calibration` — Calibration이 진행 중일 때 1초마다, 끝날 때 1회

```json
{
  "type": "calibration",
  "t": 1762430001000,
  "id": 1,
  "userId": 1,
  "state": "measuring",
  "round": 2,
  "rounds": 3,
  "roundSeconds": 30,
  "collected": 12,
  "warning": null,
  "baselineId": null
}
```

- 절차는 상세설계서 3.3.1 표 4다. 기준자세로 30초 앉기, 일어났다 다시 앉기를 3회 한다.
- `state`: `"waiting_seat"`(앉기를 기다림), `"measuring"`(재는 중), `"waiting_stand"`(다음 회차 전에 일어나기를 기다림), `"done"`, `"cancelled"`.
- `collected`: 이번 회차에 모은 초. `roundSeconds`가 되면 회차가 끝난다.
- `warning`: 다시 재야 하는 이유. 재는 중에 일어났거나, 좌우·앞뒤 균형의 표준편차가 0.08을 넘었거나, 센서 값이 들어오지 않을 때. 없으면 `null`.
- `baselineId`: `done`이 되면 저장된 Baseline의 id. 이 Baseline이 바로 사용 중이 되고 `hello`가 다시 온다.

## 자세 목록

상세설계서 4.1 표 8을 따른다. 요구사항 명세서의 7가지 체계와의 차이는 `posture-server/README.md` "열린 결정"에 있다. 미착석은 자세가 아니라 `second.seated = false`로 나타낸다.

| id | label |
| --- | --- |
| P0 | 기준 자세 |
| P1 | 전방 기울임 |
| P2 | 후방 기울임 |
| P3 | 좌측 기울임 |
| P4 | 우측 기울임 |
| P5 | 구부정한 자세 |
| XR | 오른다리 꼬기(오른다리를 왼다리 위로). 13개 좌판 학습 모델(`posture-eval seat13-export`)만 낸다 |
| XL | 왼다리 꼬기(왼다리를 오른다리 위로). XR과 같음 |

## 바꿀 때

- 필드를 추가하는 변경은 버전을 올리지 않는다. 클라이언트는 모르는 필드를 무시한다.
- 필드를 없애거나 뜻을 바꾸면 `hello.serverVersion`의 앞자리를 올리고, `dashboard`의 클라이언트와 mock 생성기를 같은 PR에서 고친다.
