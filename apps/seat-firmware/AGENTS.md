# AGENTS.md (seat-firmware)

앱의 책임 경계, 배선, 시리얼 형식은 [README.md](README.md)에 있다. 이 파일에는 README에 없는 것만 적는다.

## 보고하기 전에 돌린다

```bash
pio run
```

이 폴더에서 실행한다. 빌드가 통과했는지와 함께 실제 보드 업로드를 했는지 안 했는지를 보고한다.

## 자주 틀리는 지점

- 송신 형식을 바꾸면 `bench/fsr-connection-test/monitor/monitor.py`의 `FRAME_PATTERN`과 `CHANNEL_COUNT`도 함께 바꾼다. 안 바꾸면 모니터가 프레임을 조용히 버린다.
- `platformio.ini`의 `platform`을 공식 `espressif32`로 바꾸지 않는다. Arduino 코어 2.x로 내려간다.
