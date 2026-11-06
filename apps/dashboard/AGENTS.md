# dashboard 에이전트 안내

README에 없는 것만 적는다. 책임 경계와 폴더 역할은 [README.md](README.md)를 본다.

## 보고하기 전에 돌린다

이 폴더 안에서 실행한다.

```sh
npm run lint
npm run typecheck
npm run build
```

화면을 바꿨으면 `npm run dev`로 띄워 `/`를 직접 열어 본다. 기본 데이터 출처는 브라우저 안 mock이라 서버 없이 확인할 수 있다.

## 자주 틀리는 지점

- WebSocket 메시지 형식은 `apps/posture-server/contracts/ws-live.md`가 원본이다. `src/api/live/types.ts`, `wsSource.ts`, `mock/` 생성기는 그 문서를 따른다. 형식을 여기서 먼저 바꾸지 않는다. 바꿔야 하면 계약 문서를 먼저 고친다.
- `src/api/live/mock/sensorLayout.ts`는 `apps/posture-server/seeds/sensor_layout.json`의 사본이다. 다른 앱 파일을 import하지 않는다. 원본이 바뀌면 사본을 손으로 맞춘다.
- `src/api/generated/`는 손으로 고치지 않는다. OpenAPI 생성 명령이 생기면 그 명령으로 다시 만든다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
