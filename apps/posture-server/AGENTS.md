# AGENTS.md (posture-server)

앱의 책임 경계, 폴더 구조, 실행 방법은 [README.md](README.md)에 있다. 이 파일에는 README에 없는 것만 적는다.

## 보고하기 전에 돌린다

```bash
uv run pytest -q
uv run ruff check .
```

이 폴더에서 실행한다. 두 명령의 결과와 함께, 실제 ESP32로 `serve`를 돌려 봤는지 안 돌려 봤는지를 보고한다.

## 자주 틀리는 지점

- WebSocket 메시지 모양의 원본은 `contracts/ws-live.md`다. `adapters/http/messages.py`를 고칠 때 계약 문서도 같이 고친다. 필드를 없애거나 뜻을 바꾸면 `dashboard`의 클라이언트와 mock 생성기를 같은 PR에서 고친다.
- 도메인 폴더(`sensors/`부터 `sessions/`까지)는 FastAPI, Starlette, pyserial을 import하지 않는다. 시리얼 줄 파싱처럼 외부 입력을 검증하는 코드는 `adapters/`에 둔다.
- 시리얼 줄 형식은 `seat-firmware`가 소유한다. `adapters/serial/protocol.py`의 패턴은 `seat-firmware/bench/fsr-connection-test/monitor/monitor.py`의 `FRAME_PATTERN`과 같아야 한다.
