# 측정 CSV (1초 중앙값)

자세를 정해 놓고 잰 좌판 압력을 1초에 한 줄씩 적은 파일의 형식이다. `import-raw`와 `serve --source replay`가 읽고, `posture-eval augment`가 읽고 같은 형식으로 쓴다.

참가자 데이터이므로 저장소에 올리지 않는다.

## 형식

- 첫 줄은 열 이름, UTF-8, 쉼표 구분. 아래 열 말고 다른 열이 있어도 된다(읽지 않는다).

| 열 | 내용 |
| --- | --- |
| `participant_id` | 익명 코드. `[A-Za-z0-9_-]{1,32}`. 이름을 쓰지 않는다. `AUG-`로 시작하면 증강으로 만든 참가자다 |
| `session_id` | 한 번 앉아서 잰 묶음. 문자열 순서가 가장 앞선 것을 첫 세션으로 본다 |
| `trial_id` | 자세 하나를 한 번 유지한 구간. 한 구간 안에서 `posture`는 하나다 |
| `posture` | `upright`(P0), `lean_forward`(P1), `lean_backward`(P2), `lean_left`(P3), `lean_right`(P4), `slouch`(P5). `P0`~`P5`를 그대로 써도 된다 |
| `second` | 구간 안에서 몇 번째 초인지. 이 순서로 읽는다 |
| `C0`~`C15` | 그 1초 동안 채널별 ADC 원시값의 중앙값(0~4095). `C<k>`는 `frame.raw[k]`다 |

- `sample_count`(그 1초에 모은 프레임 수) 열은 있어도 읽지 않는다.

## 값의 뜻

`seat-firmware` README의 회로(3V3 - FSR - 측정점 - 10kΩ - GND)를 따른다.

- 값이 클수록 그 센서가 받는 힘이 크다.
- `4095`는 포화다. 실제 힘이 그보다 얼마나 큰지는 알 수 없다.
- `0`은 힘이 실리지 않았거나 센서 접촉이 끊긴 것이다. 파일만으로는 둘을 구분할 수 없다. `import-raw`와 재생은 실시간 서버와 같은 규칙으로 다룬다(training-data.md "측정 CSV에서 만들기").

## Baseline

이 파일에는 Calibration이 따로 없다. `import-raw`와 재생은 참가자마다 **첫 세션의 `upright` 구간 전체**를 Calibration 대신 써서 Baseline을 만든다. `upright`가 첫 세션에 없으면 그 참가자는 처리하지 않고 오류로 끝난다.

그 구간은 P0 학습 데이터로도 쓰인다. 그래서 그 행의 Baseline 대비 변화량(`d_*`, `df*`)은 0 근처로 나온다. 기준 자세를 따로 한 번 더 재면 이 겹침이 없어진다.
