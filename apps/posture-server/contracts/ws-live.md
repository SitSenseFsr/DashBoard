# WebSocket 실시간 스트림

`posture-server`가 `dashboard`에 보내는 실시간 메시지의 명세다. 이 형식의 소유자는 `posture-server`다. `dashboard`의 WebSocket 클라이언트와 브라우저 안 mock 데이터 생성기는 모두 이 형식을 따른다.

## 연결

- 경로: `ws://<host>:8000/ws/live`
- 방향: 서버 → 클라이언트만. 클라이언트가 보내는 메시지는 아직 없다. Calibration 명령은 나중에 REST로 추가한다.
- 형식: 텍스트 프레임 하나에 JSON 객체 하나. `type` 필드로 구분한다. 클라이언트는 모르는 `type`을 무시한다.
- 연결 직후 서버는 `hello`를 1회 보내고, 그 뒤 `status`, `frame`, `second`를 보낸다.

## 센서 채널과 위치

현재 펌웨어(`seat-firmware/src/main.cpp`)는 MUX 1의 C0~C15, 즉 좌판 16채널만 보낸다. 등받이 B01~B06은 아직 연결되어 있지 않다. 채널과 센서 위치의 대응은 `seeds/sensor_layout.json`에 있고, 같은 내용이 `hello.layout`으로 전달된다.

- `C<k>` → `S<k+1>` (C0 = S01, …, C15 = S16).
- 좌판 격자는 `row` 0~3, `col` 0~3. `row` 0이 앞(무릎 쪽), `col` 0이 앉은 사람의 왼쪽이다. S01이 앞줄 왼쪽, S04가 앞줄 오른쪽, S16이 뒷줄 오른쪽이다.
- 등받이 격자는 `row` 0~2, `col` 0~1. `row` 0이 위, `col` 0이 왼쪽이다.
- ※ 좌판 격자의 방향(앞/왼쪽이 어느 채널인지)은 실제 의자에 센서를 붙인 뒤 확인한다. 다르면 `seeds/sensor_layout.json`만 고치고 이 문서의 규칙은 유지한다.

## 메시지

### `hello` — 연결 직후 1회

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
  "seated": { "totalMin": 0.6 },
  "alert": { "thresholdMs": 30000 }
}
```

- `source`: `"serial"` 또는 `"mock"`.
- `layout.*.sensors[].channel`: `frame.raw`의 인덱스. 연결되지 않은 센서는 `null`.
- `seated.totalMin`: 착석 판단에 쓰는 `second.total`의 최소값. 서버 설정값을 그대로 알려준다.
- `alert.thresholdMs`: 기준 자세 이탈 알림 기준. 상세설계서 4.4.3의 30초.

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
  "median": [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500],
  "norm": [0.0, 0.024, 0.049, 0.073, 0.098, 0.122, 0.147, 0.171, 0.195, 0.22, 0.244, 0.269, 0.293, 0.317, 0.342, 0.366],
  "total": 2.93,
  "seated": true,
  "cop": { "x": 0.12, "y": -0.35 },
  "balance": { "leftRight": -0.08, "frontBack": 0.21 },
  "back": null,
  "posture": null,
  "alert": null
}
```

- `frames`: 이 1초 동안 집계에 쓴 유효 프레임 수. 0이면 `median`과 `norm`은 모두 `0`, `seated`는 `false`, `cop`은 `null`.
- `median`: 채널별 1초 중앙값(상세설계서 3.2.1). 길이와 순서는 `frame.raw`와 같다.
- `norm`: `median / 4095` (0~1).
- `total`: `norm`의 합. 착석 판단에 쓴다.
- `seated`: `total >= hello.seated.totalMin`.
- `cop`: 압력 중심. `norm`을 가중치로 한 격자 좌표의 평균을 `-1~1`로 바꾼 값. `x`는 왼쪽 `-1` → 오른쪽 `+1`, `y`는 앞 `-1` → 뒤 `+1`. 미착석이면 `null`.
- `balance.leftRight`: 상세설계서 f1 `(S_L − S_R) / (S_L + S_R + ε)`. 왼쪽 2열이 `S_L`, 오른쪽 2열이 `S_R`. 양수면 왼쪽이 무겁다.
- `balance.frontBack`: 상세설계서 f2 `(S_F − S_B) / (S_F + S_B + ε)`. 앞 2행이 `S_F`, 뒤 2행이 `S_B`. 양수면 앞쪽이 무겁다.
- `back`: 등받이 6채널의 `{ "median": [6], "norm": [6] }`. 등받이가 연결되기 전까지 `null`.
- `posture`: 자세 분류 결과. 모델이 생기기 전까지 `null`. 생기면 `{ "id": "P0", "label": "기준 자세", "deviationMs": 0 }`. `id`는 아래 자세 목록, `deviationMs`는 기준 자세(P0)를 벗어난 채 연속으로 유지된 시간(상세설계서 4.4.2). P0이거나 미착석이면 `0`.
- `alert`: 알림 상태. 알림 판단이 생기기 전까지 `null`. 생기면 `{ "active": true, "sinceMs": 1762430001000, "postureId": "P1" }`. `active`는 이탈이 `hello.alert.thresholdMs` 이상 이어졌는지, `sinceMs`는 알림이 켜진 시각, `postureId`는 켜질 때의 자세. 꺼져 있으면 `{ "active": false, "sinceMs": null, "postureId": null }`.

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

## 바꿀 때

- 필드를 추가하는 변경은 버전을 올리지 않는다. 클라이언트는 모르는 필드를 무시한다.
- 필드를 없애거나 뜻을 바꾸면 `hello.serverVersion`의 앞자리를 올리고, `dashboard`의 클라이언트와 mock 생성기를 같은 PR에서 고친다.
