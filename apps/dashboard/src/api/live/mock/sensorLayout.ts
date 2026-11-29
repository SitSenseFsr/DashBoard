import type { SensorLayout } from "../types";

/**
 * 좌판은 apps/posture-server/seeds/sensor_layout_seat13.json(좌판 13개, 2026-11-24)의 사본.
 * 다른 앱의 파일을 import하지 않기 위해 복사해 둔다. mock 생성기의 hello.layout으로만 쓴다.
 * 실제 서버에 붙으면 서버가 보낸 hello.layout을 쓰므로, 원본이 바뀌면 이 사본만 맞춰 고친다.
 * row 0 = 앞(좌판)/위(등받이), col 0 = 앉은 사람의 왼쪽. 5×5 격자에서 센서가 있는 칸만 적는다. C10, C13, C15는 쓰지 않는다.
 * 의자 정면에서 본 모습(위 = 뒤, 왼쪽 = 앉은 사람의 오른쪽)은 seatWiring.ts의 그림과 같다.
 * 등판은 실제 의자처럼 FSR 4개(2×2)를 C16~C19에 둔다. 샘플 화면에서 등판 값도 보이게 하려는 가상 배선이다.
 */
/** mock 프레임의 채널 수: 좌판 MUX 16채널(C0~C15) + 등판 4개(C16~C19) */
export const MOCK_CHANNEL_COUNT = 20;

export const MOCK_SENSOR_LAYOUT: SensorLayout = {
  seat: {
    rows: 5,
    cols: 5,
    sensors: [
      { id: "S01", channel: 0, row: 4, col: 1 },
      { id: "S02", channel: 1, row: 4, col: 2 },
      { id: "S03", channel: 2, row: 2, col: 0 },
      { id: "S04", channel: 3, row: 4, col: 3 },
      { id: "S05", channel: 4, row: 1, col: 0 },
      { id: "S06", channel: 5, row: 3, col: 0 },
      { id: "S07", channel: 6, row: 0, col: 2 },
      { id: "S08", channel: 7, row: 0, col: 0 },
      { id: "S09", channel: 8, row: 3, col: 4 },
      { id: "S10", channel: 9, row: 2, col: 4 },
      { id: "S12", channel: 11, row: 1, col: 4 },
      { id: "S13", channel: 12, row: 0, col: 4 },
      { id: "S15", channel: 14, row: 2, col: 2 },
    ],
  },
  back: {
    rows: 2,
    cols: 2,
    sensors: [
      { id: "B01", channel: 16, row: 0, col: 0 },
      { id: "B02", channel: 17, row: 0, col: 1 },
      { id: "B03", channel: 18, row: 1, col: 0 },
      { id: "B04", channel: 19, row: 1, col: 1 },
    ],
  },
};
