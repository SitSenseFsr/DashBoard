# dashboard

Next.js 웹 대시보드. 현재 착석 상태, 압력 분포, 자세 지속시간, 알림 상태, 누적 기록을 보여 주고 Calibration과 설정 화면을 제공한다.

## 책임 경계

이 앱이 하는 일:

- `posture-server`의 REST API와 WebSocket을 호출하고 결과를 화면에 그린다.
- 요구사항 명세서 기능 10과 3.3의 화면을 구현한다.

이 앱이 하지 않는 일:

- 자세 판단, 지속시간 계산, 알림 판단. 모두 `posture-server`가 맡는다. 이 앱은 서버가 보낸 값을 표시만 한다.

## 공개 인터페이스

없다. 이 앱은 `posture-server`의 인터페이스를 쓰기만 한다.

API 타입은 `posture-server`의 OpenAPI에서 생성해 `src/api/generated/`에 둔다. 이 폴더의 파일은 손으로 고치지 않는다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `src/app/` | 라우트. `/` 실시간, `/history`, `/calibration`, `/settings` |
| `src/features/live/` | 좌판 4×4와 등받이 2×3 히트맵, CoP, 현재 자세와 지속시간, 알림 상태, 센서 원시값 |
| `src/features/history/` | 자세별 누적시간, 주요 지표 시계열 |
| `src/features/calibration/` | 기준자세 안내, 3회 측정 진행 표시 |
| `src/features/settings/` | 지속시간 Threshold, 알림 방식 |
| `src/api/generated/` | OpenAPI에서 생성한 클라이언트와 타입 |
| `src/api/live/` | WebSocket 구독(`LiveProvider`, `useLiveSeconds`, `useLiveFrames`)과 브라우저 안 mock 생성기(`mock/`) |
| `src/components/` | 여러 화면이 함께 쓰는 UI. `ui/` 카드·배지·토글, `charts/` 스파크라인·면 차트·도넛·히트맵, `layout/` 사이드바와 위쪽 바 |
| `src/lib/` | 설정 저장(`settings.ts`), 자세 라벨·색·시간 형식(`posture.ts`), 세션 누적(`accumulate.ts`), 색 토큰 사본(`theme.ts`) |
| `public/` | 정적 파일 |

## 실행 방법

이 폴더 안에서 실행한다. Node.js와 npm이 필요하다.

```sh
npm install          # 의존성 설치
npm run dev          # 개발 서버 http://localhost:3000
npm run build        # 프로덕션 빌드
npm run start        # 빌드 결과 실행
npm run lint         # ESLint
npm run typecheck    # TypeScript 타입 검사(tsc --noEmit)
```

OpenAPI 타입 생성 명령은 `posture-server`의 OpenAPI가 생기면 추가한다.

### 데이터 출처

기본값은 브라우저 안 mock 생성기다. `posture-server` 없이 모든 화면을 확인할 수 있다. 실제 서버에 붙이려면 브라우저 localStorage의 `sitsense.dataSource`를 `ws`로 바꾼다. 주소는 `sitsense.wsUrl`(기본 `ws://127.0.0.1:8000/ws/live`)이다. 빌드 기본값은 환경 변수 `NEXT_PUBLIC_DATA_SOURCE`(`mock` 또는 `ws`)와 `NEXT_PUBLIC_WS_URL`로 바꾼다. 코드에서는 `src/lib/settings.ts`의 `useSettings()`로 읽고 바꾼다.

## 디자인 토큰

색, 모서리, 그림자, 글꼴은 `src/app/globals.css`의 `@theme`에 있고 Tailwind 클래스(`bg-primary`, `text-muted`, `border-card-border` 등)로 쓴다. 차트와 canvas처럼 JS에서 색이 필요한 곳은 같은 값을 `src/lib/theme.ts`와 `src/lib/posture.ts`에서 가져온다. 글꼴은 `pretendard` 패키지의 Pretendard Variable을 앱에 포함해 쓴다.

## 열린 결정

- 배포 방식. `posture-server`와 같은 PC에서 Next.js 서버로 돌릴지, static export를 `posture-server`가 서빙할지. static export 방식에서는 Next.js 라우트 핸들러(`app/api`)를 쓰지 않는다.
- 학습 데이터 수집 화면을 이 앱에 둘지 여부.
