import type { CenterOfPressure, HelloMessage, SensorGrid } from "./types";

/**
 * 실제 ESP32 방석의 좌판 배선 순서. 서버의 seeds/sensor_layout.json은 C0~C15를 줄마다 차례로
 * 놓지만(C0 C1 C2 C3 / C4 …), 실제 방석에서는 아래처럼 깔려 있다. row 0 = 앞, col 0 = 앉은 사람의 왼쪽.
 *
 *   C9  C8  | C1  C0
 *   C11 C10 | C3  C2
 *   C13 C12 | C5  C4
 *   C15 C14 | C7  C6
 *
 * 화면에서만 이 배치로 그린다. 서버의 1초 집계(cop, balance, 자세 판단)는 서버 배치를 그대로 쓴다.
 */
export const SERIAL_SEAT_CHANNELS: readonly (readonly number[])[] = [
  [9, 8, 1, 0],
  [11, 10, 3, 2],
  [13, 12, 5, 4],
  [15, 14, 7, 6],
];

/** 이 hello의 좌판을 실제 방석 배선 순서로 다시 놓는가: ESP32 시리얼에서 온 4×4 좌판일 때만 */
export function usesSerialSeatWiring(hello: HelloMessage | null): boolean {
  const seat = hello?.layout.seat;
  return hello?.source === "serial" && seat?.rows === SERIAL_SEAT_CHANNELS.length && seat.cols === SERIAL_SEAT_CHANNELS[0].length;
}

/**
 * 시리얼 hello의 좌판 채널을 실제 배선 위치로 바꾼 hello. 센서 id는 채널을 따라간다(C9 자리에는 서버에서
 * C9였던 센서의 id). 기준 자세 평균처럼 서버가 id로 보내는 값이 같은 센서에 붙게 하기 위해서다.
 * 샘플(mock)·재생(replay)은 서버 배치로 값을 만들었으므로 바꾸지 않는다.
 */
export function withSerialSeatWiring(hello: HelloMessage): HelloMessage {
  if (!usesSerialSeatWiring(hello)) return hello;
  const seat = hello.layout.seat;
  const idOf = new Map(seat.sensors.flatMap((s) => (s.channel === null ? [] : [[s.channel, s.id] as const])));
  const sensors = seat.sensors.map((s) => {
    if (s.channel === null) return s;
    const channel = SERIAL_SEAT_CHANNELS[s.row][s.col];
    return { ...s, channel, id: idOf.get(channel) ?? s.id };
  });
  return { ...hello, layout: { ...hello.layout, seat: { ...seat, sensors } } };
}

/**
 * 압력 분포(히트맵)용 격자: 실제 방석에서 앞뒤·좌우가 반대로 보여 180도 돌려 그린다.
 * 센서 값 카드·3D 좌판은 그대로 둔다.
 */
export function rotateSeat180(grid: SensorGrid): SensorGrid {
  return { ...grid, sensors: grid.sensors.map((s) => ({ ...s, row: grid.rows - 1 - s.row, col: grid.cols - 1 - s.col })) };
}

/** rotateSeat180 격자에 맞춘 무게중심(좌우·앞뒤 부호를 뒤집는다) */
export function rotateCop180(cop: CenterOfPressure | null): CenterOfPressure | null {
  return cop ? { x: -cop.x, y: -cop.y } : null;
}
