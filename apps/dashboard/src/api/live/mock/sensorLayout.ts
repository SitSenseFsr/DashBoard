import type { SensorLayout } from "../types";

/**
 * apps/posture-server/seeds/sensor_layout.json(version 1)의 사본.
 * 다른 앱의 파일을 import하지 않기 위해 복사해 둔다. mock 생성기의 hello.layout으로만 쓴다.
 * 실제 서버에 붙으면 서버가 보낸 hello.layout을 쓰므로, 원본이 바뀌면 이 사본만 맞춰 고친다.
 * row 0 = 앞(좌판)/위(등받이), col 0 = 앉은 사람의 왼쪽.
 */
export const MOCK_SENSOR_LAYOUT: SensorLayout = {
  seat: {
    rows: 4,
    cols: 4,
    sensors: [
      { id: "S01", channel: 0, row: 0, col: 0 },
      { id: "S02", channel: 1, row: 0, col: 1 },
      { id: "S03", channel: 2, row: 0, col: 2 },
      { id: "S04", channel: 3, row: 0, col: 3 },
      { id: "S05", channel: 4, row: 1, col: 0 },
      { id: "S06", channel: 5, row: 1, col: 1 },
      { id: "S07", channel: 6, row: 1, col: 2 },
      { id: "S08", channel: 7, row: 1, col: 3 },
      { id: "S09", channel: 8, row: 2, col: 0 },
      { id: "S10", channel: 9, row: 2, col: 1 },
      { id: "S11", channel: 10, row: 2, col: 2 },
      { id: "S12", channel: 11, row: 2, col: 3 },
      { id: "S13", channel: 12, row: 3, col: 0 },
      { id: "S14", channel: 13, row: 3, col: 1 },
      { id: "S15", channel: 14, row: 3, col: 2 },
      { id: "S16", channel: 15, row: 3, col: 3 },
    ],
  },
  back: {
    rows: 3,
    cols: 2,
    sensors: [
      { id: "B01", channel: null, row: 0, col: 0 },
      { id: "B02", channel: null, row: 0, col: 1 },
      { id: "B03", channel: null, row: 1, col: 0 },
      { id: "B04", channel: null, row: 1, col: 1 },
      { id: "B05", channel: null, row: 2, col: 0 },
      { id: "B06", channel: null, row: 2, col: 1 },
    ],
  },
};
