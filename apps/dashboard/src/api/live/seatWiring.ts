import type { HelloMessage, SensorGrid } from "./types";

/**
 * 실제 ESP32 방석의 좌판 배선 순서를 의자 **정면에서 본** 모습으로 적은 것(센서 값 카드·압력 분포에 보이는 배치).
 * 위가 뒤(엉덩이 쪽), 왼쪽이 앉은 사람의 오른쪽이다.
 *
 *          뒤
 *   C9  C8  | C1  C0
 *   C11 C10 | C3  C2
 *   C13 C12 | C5  C4
 *   C15 C14 | C7  C6
 *          앞
 *
 * 아바타·무게중심·균형은 앉은 사람 기준(row 0 = 앞, col 0 = 앉은 사람의 왼쪽)이 필요해 rotateSeat180으로 돌려 쓴다.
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
 * 정면에서 본 격자 ↔ 앉은 사람 기준 격자(row 0 = 앞, col 0 = 앉은 사람의 왼쪽). 180도 돌리기라 두 번 하면 제자리다.
 */
export function rotateSeat180(grid: SensorGrid): SensorGrid {
  return { ...grid, sensors: grid.sensors.map((s) => ({ ...s, row: grid.rows - 1 - s.row, col: grid.cols - 1 - s.col })) };
}
