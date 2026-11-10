# dashboard

Next.js 웹 대시보드. 화면은 세 개다. 디자인 시안은 #29에 있다. 기록 화면은 아직 없다(#35).

- `/` 실시간: 왼쪽 3D 착석 뷰(의자, 자세에 따라 움직이는 아바타, 좌판 압력 지도), 오른쪽 현재 자세·알림·균형·압력 분포 패널, 아래 최근 60분 자세 기록
- `/calibration` 기준 자세: 지금 앉은 사람의 개인 Baseline 측정(30초 × 3회)과 결과·이력
- `/settings` 설정: 프로필(사용자) 관리, 알림 시간·방식, 최근 알림

모든 화면 위쪽 헤더에 화면 이동과 프로필 메뉴(지금 의자에 앉은 사람 고르기)가 있다. 서버가 알림을 켜면 어느 화면에서든 위쪽에 알림 배너가 뜬다.

## 책임 경계

이 앱이 하는 일:

- `posture-server`의 REST API와 WebSocket을 호출하고 결과를 화면에 그린다.
- 요구사항 명세서 기능 10과 3.3의 화면을 구현한다.

이 앱이 하지 않는 일:

- 자세 판단, 지속시간 계산, 알림 판단. 모두 `posture-server`가 맡는다. 이 앱은 서버가 보낸 값을 표시만 한다.

## 공개 인터페이스

없다. 이 앱은 `posture-server`의 인터페이스를 쓰기만 한다.

API 타입은 `posture-server`의 OpenAPI에서 생성해 `src/api/generated/`에 둔다. 이 폴더의 파일은 손으로 고치지 않는다.

화면마다 어떤 기능과 인터페이스를 쓰는지는 `posture-server`의 [contracts/features.md](../posture-server/contracts/features.md)에 있다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `src/app/` | 라우트. `/` 실시간, `/calibration` 기준 자세, `/settings` 설정 |
| `src/features/shell/` | 공통 헤더(`AppHeader`), 프로필 메뉴(`ProfileMenu`), 알림 배너(`AlertToast`), 카드·버튼 |
| `src/features/calibration/`, `src/features/settings/` | 기준 자세 화면, 설정 화면 |
| `src/features/live/` | 실시간 화면. `scene/`은 three.js 3D 착석 뷰(`SeatScene.tsx`)와 아바타 자세 정의(`poses.ts`), `SidePanels.tsx`는 오른쪽 패널, `TimelineCard.tsx`는 최근 60분 기록이다. 등받이는 펌웨어 연결 전이라 화면에서 뺐다 |
| `src/api/generated/` | OpenAPI에서 생성한 타입(`schema.ts`). 손으로 고치지 않는다 |
| `src/api/rest/` | REST 클라이언트(`createApi`)와 조회 훅(`useApi`, `useQuery`). 주소는 WebSocket 주소에서 만든다 |
| `src/api/live/` | WebSocket 구독(`LiveProvider`, `useLiveSeconds`, `useLiveFrames`)과 브라우저 안 mock 생성기(`mock/`) |
| `src/components/` | 여러 화면이 함께 쓰는 UI. `ui/` 카드·배지·토글, `charts/` 스파크라인·면 차트·도넛·히트맵, `layout/` 본문 틀 |
| `src/lib/` | 설정 저장(`settings.ts`), 자세 라벨·색·시간 형식(`posture.ts`), 세션 누적(`accumulate.ts`), 색 토큰 사본(`theme.ts`), 좌판 보간(`barnes.ts`) |
| `public/` | 정적 파일. `models/xbot.glb`는 아바타 모델(Mixamo 리그가 든 Xbot), `models/skeleton.glb`는 해부학 골격(BodyParts3D, CC BY-SA 2.1 JP)이다. 출처는 `models/ATTRIBUTION.md` |

## 실행 방법

이 폴더 안에서 실행한다. Node.js와 npm이 필요하다.

```sh
npm install          # 의존성 설치
npm run dev          # 개발 서버 http://localhost:3000
npm run build        # 프로덕션 빌드
npm run start        # 빌드 결과 실행
npm run lint         # ESLint
npm run typecheck    # TypeScript 타입 검사(tsc --noEmit)
npm run gen:api      # ../posture-server/contracts/openapi.json → src/api/generated/schema.ts
```

`posture-server`의 REST API가 바뀌면 그쪽에서 `uv run posture-server openapi`로 명세를 다시 만들고, 여기서 `npm run gen:api`를 실행한다.

### 데이터 출처

기본값은 브라우저 안 mock 생성기다. `posture-server` 없이 실시간 화면을 확인할 수 있다. 프로필, 기준 자세, 설정, 알림은 서버가 저장하고 판단하므로 서버에 붙어야 쓸 수 있다. mock일 때 이 화면들은 "서버에 연결" 버튼을 보인다. 실제 서버에 붙이려면 브라우저 localStorage의 `sitsense.dataSource`를 `ws`로 바꾼다. 주소는 `sitsense.wsUrl`(기본 `ws://127.0.0.1:8000/ws/live`)이다. 빌드 기본값은 환경 변수 `NEXT_PUBLIC_DATA_SOURCE`(`mock` 또는 `ws`)와 `NEXT_PUBLIC_WS_URL`로 바꾼다. 코드에서는 `src/lib/settings.ts`의 `useSettings()`로 읽고 바꾼다.

## 디자인 토큰

색, 모서리, 그림자, 글꼴은 `src/app/globals.css`의 `@theme`에 있고 Tailwind 클래스(`bg-primary`, `text-muted`, `border-card-border` 등)로 쓴다. 차트와 canvas처럼 JS에서 색이 필요한 곳은 같은 값을 `src/lib/theme.ts`와 `src/lib/posture.ts`에서 가져온다. 글꼴은 `pretendard` 패키지의 Pretendard Variable을 앱에 포함해 쓴다. 화면은 어두운 관제 화면 한 가지 톤으로 고정한다.

## 3D 착석 뷰

- three.js(0.160)로 그린다. 의자와 조명은 코드로 만들고, 아바타는 `public/models/xbot.glb`를 불러온다.
- 자세마다 척추, 목, 팔, 다리 뼈의 방향을 `scene/poses.ts`에 정해 둔다. 미착석이면 아바타를 숨긴다.
- 손이 허벅지나 좌판을 뚫고 들어가지 않게 팔을 보정한다(`scene/handContact.ts`). 다리는 아바타 메시에서 굵기를 잰 캡슐, 좌판은 상자로 보고, 손목·손바닥·손가락 마디가 표면 밖으로 나올 때까지 팔꿈치(안 되면 어깨)를 돌린다. 자세를 미리 계산할 때와 자세가 바뀌는 동안 매 프레임 적용한다. 물리 엔진이 아니고, 손과 몸통·등받이·반대쪽 손 사이는 보지 않는다.
- 동작 방식은 세 가지다(오른쪽 위 패널).
  - 실시간: 센서 16개 값에서 기준 자세(P0) 예시값을 뺀 변화량을 자세별 변화 패턴의 음이 아닌 조합으로 나누고(`lib/postureBlend.ts`의 `decompose`), 그 비율만큼 자세들을 섞어 아바타가 연속으로 움직인다. 서버가 자세(`second.posture`)를 보내면 패널에는 그 판단을 보이고, 없으면 가장 가까운 패턴을 보인다.
  - 직접 조작: 좌우·앞뒤·등 말림 슬라이더로 가상 센서값 16개를 만들어 같은 경로로 그린다. 자동 움직임이 있다.
  - 자세 선택: P0~P5 예시값과 고정 자세로 그린다. 데모 자동 재생이 있다.
- 패턴 유사도는 자세별 예시 압력값과의 거리(소프트맥스)다. 자세 분류 모델의 확률이 아니다. 예시값(`TEMPLATES`)은 디자인 시안에서 손으로 정한 값이라, 실측이나 개인 Baseline이 생기면 바꾼다.
- 좌판에는 `lib/barnes.ts`의 Barnes 24×24 지도를 텍스처로 입히고, 압력 중심을 흰 점으로 표시한다.
- **부위 부담 보기**(오른쪽 위 버튼, #33·#40): 자세에 따라 부담이 커질 수 있는 부위 10곳(목, 등 위쪽, 허리, 꼬리뼈·골반, 좌우 좌골, 좌우 고관절, 좌우 어깨)을 0~1로 추정한다(`scene/bodyRisk.ts`).
  - 몸통·목은 아바타 뼈 각도를 REBA 구간으로 점수화하고, 골반·좌골·고관절·어깨는 자세별 부담 표를 자세 비율대로 섞는다. 좌골은 좌판 뒤쪽 두 줄 압력도 반영한다. 막대·단계·로그용 점수에는 시간 가중(0.8배에서 시작해 같은 자세가 15분 이어지면 1.0배)을 곱한다(실시간은 실제 시간, 데모·리플레이는 1초 = 1분). 뼈 표시는 시간 가중을 뺀 점수를 따로 써서, 자세를 바꿀 때마다 뼈가 흐려지지 않는다.
  - 뼈 표시 점수가 0.36 이상인 부위만 그 주변 피부가 투명해지고(0.46에서 선명), 아바타 뼈대에 붙인 해부학 골격이 비쳐 보인다. 오른쪽 패널에 부위별 점수, 각도, **부담 로그**를 보인다. 로그는 부위 단계가 낮음/주의/높음 사이에서 바뀔 때와 뼈가 사라질 때 시각·부위·그때 자세를 한 줄씩 남긴다(최근 100개). 뼈가 사라진 줄에는 이유(자세 변경, 목 기울기 감소, 몸이 펴짐, 좌판 뒤쪽 압력 감소)와 점수를 붙인다. 아바타 옆에는 설명 라벨을 띄우지 않는다.
  - 실시간 모드에서 서버가 확정한 자세가 있고 부위 부담 보기가 켜져 있으면, 아바타가 압력 혼합 비율 대신 그 자세를 그대로 취한다. 혼합 자세는 덜 기울어 목·허리 각도 점수가 거의 오르지 않기 때문이다. 끄면 다시 혼합 비율로 움직인다.
  - 골격(약 1.6 MB, #52에서 경량화)은 처음 켤 때 한 번만 불러온다. 의료 진단이 아닌 자세 습관 안내용 추정치이고, 임계값은 데모용이라 실측으로 다시 맞춘다.
- **화질**(오른쪽 아래 "자동 / 고화질 / 가볍게", 브라우저에 저장): 가벼운 모드는 해상도 배율을 1로 낮추고, 그림자를 끄고, 부위 부담 피부 칠하기 간격을 0.1초에서 0.25초로 늘린다. 자동이면 2초 평균 40fps 미만이 두 번 이어질 때 가벼운 모드로 바꾸고 알려 준다(되돌리지는 않는다). 화면이 가려져 프레임이 1초 넘게 멈춘 구간은 재지 않는다. 서버의 판단·알림은 화질과 상관없다.
- 드래그로 회전한다. 확대는 Ctrl/⌘ + 스크롤이다. 그냥 스크롤하면 페이지가 내려간다.
- 서버에 지금 앉은 사람의 Baseline이 있으면, 실시간 모드의 아바타는 `TEMPLATES.P0` 대신 그 사람의 Baseline 센서 평균을 기준으로 변화량을 나눈다.
- 서버를 `--source mock`으로 띄우면 오른쪽에 "샘플 착석자 조작" 카드가 보인다. 합성 착석자를 45초 기울이거나 잠깐 일으켜 알림과 Calibration을 시험한다.
- 최근 60분 기록은 서버 기록 API가 생기기 전까지 브라우저가 연결된 동안 받은 값으로 만든다(`timelineStore.ts`). 1초마다 자세, 알림, 압력 16개, 압력 중심, 균형을 남긴다.
- 착석 리플레이: 기록 카드의 "착석 리플레이"로 이 60분을 30×, 60×, 120×로 다시 재생한다. 재생 중에는 아바타, 좌판 지도, 오른쪽 패널, 알림 카드가 그 시각의 값을 보인다. 띠를 누르거나 스크러버를 움직이면 그 시각으로 옮기고, "실시간으로"를 누르면 돌아온다. 날짜를 골라 하루·일주일을 재생하는 것은 서버 기록 API가 생긴 뒤에 한다.

## 열린 결정

- 배포 방식. `posture-server`와 같은 PC에서 Next.js 서버로 돌릴지, static export를 `posture-server`가 서빙할지. static export 방식에서는 Next.js 라우트 핸들러(`app/api`)를 쓰지 않는다.
- 학습 데이터 수집 화면을 이 앱에 둘지 여부.
