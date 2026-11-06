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
| `src/api/live/` | WebSocket 구독 |
| `src/components/` | 여러 화면이 함께 쓰는 UI |
| `public/` | 정적 파일 |

## 실행 방법

아직 없다. `package.json`과 Next.js 설정을 이 폴더에 만든 뒤 개발 서버, 빌드, OpenAPI 타입 생성 명령을 여기에 적는다.

## 열린 결정

- 배포 방식. `posture-server`와 같은 PC에서 Next.js 서버로 돌릴지, static export를 `posture-server`가 서빙할지. static export 방식에서는 Next.js 라우트 핸들러(`app/api`)를 쓰지 않는다.
- 학습 데이터 수집 화면을 이 앱에 둘지 여부.
